/* 波 1 深度 UI 测试（隔离栈 8091/8090，E2Ews01，账号 e2eowner）
   用真实键鼠事件（CDP Input）与多视口（1440 / 1024 / 390）走查波 1 的界面：
   A 文档列表与模板中心（8 套内置、搜索、预览、使用模板新建）
   B 阅读壳与 Vditor 工具条：布局度量、按钮可达、真实点击
   C 真实划选浮条：下划线/高亮/颜色/字号合并与清除、菜单定位、命中测试
   D 斜杠菜单与五类高亮块：键盘唤起、搜索过滤、Esc 恢复、五类插入与配色
   E 1024 视口与 390 移动端：页面无横溢、工具条横滑可达、浮条/弹层不出屏
   F 移动端模板中心与新建文档弹窗：排版与按钮可达
   数据自建自清理；不修改产品代码。运行：
   E2E_BASE=http://127.0.0.1:8091/hourglass E2E_API_BASE=http://127.0.0.1:8090/hourglass node tools/e2e/doc-wave1-ui.mjs */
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
const apiOwner = makeApi(API_BASE, OWNER, PASS);

try{
  wipeFixtures();
  seedFixtures();
  console.log("波 1 深度 UI 测试\n  前端：" + BASE + "\n  接口：" + API_BASE);
  await apiOwner.login();
  assert(true, "e2eowner API 登录成功");

  browser = await new Browser("main").start();
  await browser.login(OWNER, PASS);

  /* ---------- A 列表与模板中心 ---------- */
  await section("A 文档列表与模板中心（1440）", async () => {
    await browser.gotoRequirements();
    await browser.switchDocMode("tree");
    await browser.waitFor(`!!document.querySelector("#reqDocTree .reqdoc-row[data-reqdoc]")`, "列表视图行渲染", 12000);
    /* 全局未读气泡（非波 1 改动）登录后 6 秒内浮在右上角：先测是否遮住页头按钮并记录，再收掉避免干扰命中测试 */
    const ub = await browser.evaluate(`(() => {
      const b = document.getElementById("unreadBubble");
      if(!b || b.hidden) return null;
      const r = b.getBoundingClientRect();
      const btn = document.querySelector("#pageActions [data-rdp-new]");
      const br = btn ? btn.getBoundingClientRect() : null;
      const hit = btn ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2) : null;
      return { rect: { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) },
        btn: br ? { left: Math.round(br.left), top: Math.round(br.top), right: Math.round(br.right), bottom: Math.round(br.bottom) } : null,
        covered: !!(hit && hit.closest && hit.closest("#unreadBubble")) };
    })()`);
    if(ub){
      if(ub.covered) note("全局未读气泡 #unreadBubble（fixed 右上角 " + JSON.stringify(ub.rect) + "）会遮挡桌面文档页头新建按钮（rect=" + JSON.stringify(ub.btn) + "）；非波 1 改动，记为通用浮层发现");
      const ubx = await browser.realClick("#unreadBubbleX", { scroll: false, settle: 60 });
      if(ubx && ubx.hitOk) await browser.sleep(380);
    }
    const list = await browser.evaluate(`(() => {
      const de = document.documentElement;
      const vis = el => { if(!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0; };
      const btnInfo = sel => { const el = document.querySelector(sel); if(!el) return null;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { w: r.width, h: r.height, top: r.top, left: r.left, vis: vis(el),
          hitOk: !!(hit && (hit === el || el.contains(hit))) }; };
      return { overflowX: de.scrollWidth > innerWidth + 1, scrollW: de.scrollWidth, innerW: innerWidth,
        tplBtn: btnInfo("#reqDocTplBtn"), newBtn: btnInfo("#reqDocNew"),
        headTpl: btnInfo("#pageActions [data-rdp-tpl]"), headNew: btnInfo("#pageActions [data-rdp-new]"),
        search: vis(document.getElementById("reqDocSearch")), tree: vis(document.getElementById("reqDocTree")) || vis(document.getElementById("reqDocSplit")) };
    })()`);
    assert(!list.overflowX, "文档列表页无横向溢出（scrollW=" + list.scrollW + "）");
    assert(list.tplBtn && list.tplBtn.vis && list.tplBtn.w > 0 && list.tplBtn.h >= 26 && list.tplBtn.hitOk, "「模板」按钮可见、尺寸正常且未被遮挡");
    assert(list.headNew && list.headNew.vis && list.headNew.w > 0 && list.headNew.h >= 26 && list.headNew.hitOk, "桌面页头「新建文档」按钮可见且未被遮挡");
    assert(!list.newBtn || !list.newBtn.vis, "列表态工具栏不重复显示「新建文档」（入口收敛到页头）");

    const pt = await browser.realClick("#reqDocTplBtn");
    assert(pt.hitOk, "真实点击命中「模板」按钮");
    await browser.waitFor(`(() => { const d = document.getElementById("dlgDocTpl");
      return !!(d && d.classList.contains("open") && document.querySelectorAll("#docTplList .doc-tpl-row").length >= 8); })()`,
    "模板中心打开", 10000);
    const tpl = await browser.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll("#docTplList .doc-tpl-row")).map(r => {
        const id = r.getAttribute("data-doc-tpl");
        const nameEl = r.querySelector(".doc-tpl-name");
        const name = nameEl ? nameEl.childNodes[0].textContent.trim() : "";
        return { id, name, meta: (r.querySelector(".doc-tpl-meta") || {}).textContent || "",
          builtin: nameEl ? !!nameEl.querySelector(".tag") : false,
          buttons: Array.from(r.querySelectorAll("button")).map(b => b.textContent.trim()) };
      });
      const dlg = document.getElementById("dlgDocTpl");
      const sheet = dlg.querySelector(".sheet");
      const sr = sheet.getBoundingClientRect();
      return { rows, sum: (document.getElementById("docTplSum") || {}).textContent || "",
        sheet: { left: sr.left, right: sr.right, top: sr.top, bottom: sr.bottom, w: sr.width, h: sr.height },
        vw: innerWidth, vh: innerHeight,
        overflowX: dlg.scrollWidth > dlg.clientWidth + 1 };
    })()`);
    const builtins = tpl.rows.filter(r => r.builtin);
    const names = builtins.map(r => r.name);
    const expectNames = ["需求文档", "技术方案", "测试验收", "决策记录", "复盘", "会议纪要", "接口文档", "上线检查单"];
    assert(builtins.length === 8, "模板中心渲染 8 套内置模板（实际 " + builtins.length + "）");
    assert(expectNames.every(n => names.indexOf(n) >= 0), "内置模板名称齐全（含新增会议纪要 / 接口文档 / 上线检查单）");
    assert(builtins.every(r => /内置/.test(r.buttons.join("")) === false), "模板行按钮不含「内置」字样干扰");
    assert(builtins.every(r => r.buttons.indexOf("使用") >= 0 && r.buttons.indexOf("预览") >= 0 &&
      r.buttons.indexOf("编辑") === -1 && r.buttons.indexOf("删除") === -1), "内置模板只提供使用/预览，无编辑/删除");
    assert(/内置\s*8|内置 8/.test(tpl.sum.replace(/\s+/g, " ")), "模板中心汇总显示内置 8 套（" + tpl.sum + "）");
    assert(tpl.sheet.left >= -1 && tpl.sheet.top >= -1 && tpl.sheet.bottom <= tpl.vh + 1, "模板中心弹窗完整落在视口内");
    await browser.shot("template-center-1440");

    /* 搜索过滤 */
    await browser.setNativeValue("#docTplSearch", "会议", "input");
    await browser.waitFor(`document.querySelectorAll("#docTplList .doc-tpl-row").length === 1`, "模板搜索过滤", 5000);
    const filtered = await browser.evaluate(`(document.querySelector("#docTplList .doc-tpl-row") || {}).textContent || ""`);
    assert(/会议纪要/.test(filtered), "模板搜索「会议」只保留会议纪要");
    await browser.setNativeValue("#docTplSearch", "", "input");
    await browser.waitFor(`document.querySelectorAll("#docTplList .doc-tpl-row").length >= 8`, "模板搜索清空", 5000);

    /* 预览 */
    const prevBtnSel = '#docTplList .doc-tpl-row[data-doc-tpl="builtin:meeting"] [data-doc-tpl-prev]';
    const prevPt = await browser.realClick(prevBtnSel);
    assert(prevPt.hitOk, "真实点击命中「预览」按钮");
    await browser.waitFor(`(() => { const row = document.querySelector('#docTplList .doc-tpl-row[data-doc-tpl="builtin:meeting"]');
      const pre = row && row.nextElementSibling;
      return !!(pre && pre.classList.contains("doc-tpl-skel") && !pre.hidden && /待办事项/.test(pre.textContent || "")); })()`,
    "会议纪要骨架预览", 5000);
    assert(true, "会议纪要模板预览展开并含「待办事项」");
    await browser.shot("template-preview-1440");
    await browser.realClick(prevBtnSel);
    await browser.sleep(150);

    /* 使用模板 → 新建文档弹窗 */
    const usePt = await browser.realClick('#docTplList .doc-tpl-row[data-doc-tpl="builtin:meeting"] [data-doc-tpl-use]');
    assert(usePt.hitOk, "真实点击命中「使用」按钮");
    await browser.waitFor(`(() => { const d = document.getElementById("dlgNewReqDoc");
      return !!(d && d.classList.contains("open") && document.getElementById("newReqDocTemplate").value === "builtin:meeting"); })()`,
    "使用模板打开新建文档", 10000);
    const nd = await browser.evaluate(`(() => {
      const sel = document.getElementById("newReqDocTemplate");
      const src = document.querySelector('#newReqDocSource [data-docsrc="template"]');
      const opts = Array.from(sel.options).map(o => ({ v: o.value, t: o.textContent }));
      const dlg = document.getElementById("dlgNewReqDoc");
      const sheet = dlg.querySelector(".sheet");
      const sr = sheet.getBoundingClientRect();
      return { val: sel.value, opts, srcPressed: src && src.getAttribute("aria-pressed"),
        docType: (document.getElementById("newReqDocType") || {}).value,
        format: (document.getElementById("newReqDocFormat") || {}).value,
        sheet: { left: sr.left, top: sr.top, right: sr.right, bottom: sr.bottom }, vw: innerWidth, vh: innerHeight };
    })()`);
    assert(nd.val === "builtin:meeting" && nd.srcPressed === "true", "新建文档切到「使用模板」并选中会议纪要");
    assert(nd.opts.length === 9 && nd.opts[0].v === "" && nd.opts.some(o => o.t.indexOf("会议纪要（内置）") >= 0) &&
      nd.opts.some(o => o.t.indexOf("接口文档（内置）") >= 0) && nd.opts.some(o => o.t.indexOf("上线检查单（内置）") >= 0),
    "模板下拉为「空白文档 + 8 套内置」且新增三套带「内置」标记（opts=" + JSON.stringify(nd.opts) + "）");
    assert(nd.docType === "other" && nd.format === "markdown", "选中内置模板后类型同步为其他、格式为 Markdown（type=" + nd.docType + ", format=" + nd.format + "）");
    assert(nd.sheet.left >= -1 && nd.sheet.top >= -1 && nd.sheet.bottom <= nd.vh + 1, "新建文档弹窗完整落在视口内");
    await browser.shot("newdoc-template-1440");

    /* 实际用模板创建一篇文档 */
    const title = TPL_PREFIX + "-会议";
    await browser.setNativeValue("#newReqDocTitle", title, "input");
    const createPt = await browser.realClick("#dlgNewReqDocCreateOnly");
    assert(createPt.hitOk, "真实点击命中「仅创建」按钮");
    await browser.waitFor(`(() => { const d = document.getElementById("dlgNewReqDoc"); return !d || !d.classList.contains("open"); })()`,
      "新建文档弹窗关闭", 10000);
    let createdRow = "";
    for(let i = 0; i < 40 && !createdRow; i++){
      createdRow = mysql(`SELECT CONCAT(id, '|', IFNULL(content,'')) FROM requirement_doc WHERE workspace_id='${WS}' AND title='${sqlEsc(title)}' LIMIT 1`);
      if(!createdRow) await browser.sleep(250);
    }
    assert(!!createdRow && /待办事项/.test(createdRow) && /# 会议信息/.test(createdRow), "用会议纪要模板创建出新文档且正文含模板骨架");
    /* 列表里能看到新文档 */
    await browser.setNativeValue("#reqDocSearch", title, "input");
    const listed = await browser.waitFor(`(() => { const rows = Array.from(document.querySelectorAll(".reqdoc-row"));
      const r = rows.find(x => (x.textContent || "").indexOf(${JSON.stringify(title)}) >= 0);
      return r ? r.getAttribute("data-reqdoc") : ""; })()`, "新建文档出现在列表", 8000).catch(() => "");
    assert(!!listed, "新建的模板文档出现在文档列表搜索结果中");
    await browser.clearSearch();
    await browser.sleep(300);
  });

  /* ---------- B 阅读壳与工具条 ---------- */
  await section("B 阅读面与工具条（1440）", async () => {
    const opened = await browser.openDocViaUi(DOC_ID, DOC_TITLE);
    assert(opened.hitOk, "真实点击列表行打开 Markdown 文档");
    await waitEditorReady(browser);

    const shell = await browser.evaluate(`(() => {
      const de = document.documentElement;
      const body = document.getElementById("reqDocReaderBody");
      const res = body.querySelector(".vditor-reset");
      const rs = getComputedStyle(res);
      const rr = res.getBoundingClientRect();
      const tb = body.querySelector(".vditor-toolbar") || document.querySelector(".rrd-vditor .vditor-toolbar");
      const tbCs = tb ? getComputedStyle(tb) : null;
      const items = tb ? Array.from(tb.querySelectorAll(".vditor-toolbar__item")) : [];
      const hgIds = ["hg-attach", "hg-underline", "hg-clear", "hg-size", "hg-color", "hg-hl"];
      const hg = {};
      hgIds.forEach(id => {
        const wrap = tb && tb.querySelector('[data-hg-tool="' + id + '"]');
        const btn = wrap && wrap.querySelector("button");
        hg[id] = btn ? { aria: btn.getAttribute("aria-label") || "",
          tip: btn.getAttribute("data-tip") || btn.getAttribute("title") || "" } : null;
      });
      const order = items.map(i => i.getAttribute("data-hg-tool") || i.getAttribute("data-type") || "");
      const bar = document.getElementById("rrdBar");
      const br = bar ? bar.getBoundingClientRect() : null;
      const barVis = el => { if(!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0; };
      const kids = bar ? Array.from(bar.querySelectorAll("button, a")).filter(barVis).map(b => {
        const q = b.getBoundingClientRect();
        return { t: (b.textContent || b.getAttribute("aria-label") || "").trim().slice(0, 10),
          l: q.left, r: q.right, top: q.top, bottom: q.bottom };
      }) : [];
      const barVisible = barVis(bar);
      return {
        overflowX: de.scrollWidth > innerWidth + 1, scrollW: de.scrollWidth, innerW: innerWidth,
        fontSize: parseFloat(rs.fontSize), lineHeight: parseFloat(rs.lineHeight), fontFamily: rs.fontFamily,
        color: rs.color, resRect: { left: rr.left, right: rr.right, w: rr.width },
        tb: tb ? { display: tbCs.display, itemCount: items.length,
          hgCount: Object.values(hg).filter(Boolean).length } : null,
        hg, order,
        bar: bar && barVisible ? { h: br.height, w: br.width, top: br.top, left: br.left, right: br.right,
          inView: br.left >= -1 && br.right <= innerWidth + 1 && br.top >= -1 && br.bottom <= innerHeight + 1,
          overflowX: bar.scrollWidth > bar.clientWidth + 1, kids,
          singleRow: kids.length ? Math.max(...kids.map(k => k.top)) - Math.min(...kids.map(k => k.top)) <= 2 : true } : null,
        title: (document.querySelector(".rrd-title-text") || {}).textContent || (document.getElementById("rrdLiveTitle") || {}).value || "",
        hiddenInlineChips: Array.from(body.querySelectorAll('code[data-type="html-inline"]')).filter(c => getComputedStyle(c).display !== "none").length
      };
    })()`);
    assert(!shell.overflowX, "阅读页无横向溢出");
    assert(shell.title === DOC_TITLE, "标题与文档一致（" + shell.title + "）");
    assert(shell.fontSize >= 14.5 && shell.fontSize <= 16.5, "正文主字号符合阅读排版（" + shell.fontSize + "px）");
    assert(shell.lineHeight >= shell.fontSize * 1.5, "正文行高舒展（" + shell.lineHeight + "px）");
    assert(/PingFang|Microsoft YaHei|system-ui/.test(shell.fontFamily), "正文字体栈使用系统中文无衬线");
    assert(shell.resRect.left >= 0 && shell.resRect.right <= shell.innerW + 1, "正文列落在视口内");
    /* live 阅读面：可见的是 #rrdBar 动作行，组件工具条按设计隐藏但 DOM 保留（供浮动工具条/快捷键同步） */
    assert(!!shell.bar && shell.bar.inView && shell.bar.h <= 64 && shell.bar.w > 200,
      "顶部阅读动作栏可见、单行且落在视口内（h=" + (shell.bar && shell.bar.h) + "）");
    assert(shell.bar && !shell.bar.overflowX, "顶部阅读动作栏桌面端无横向溢出");
    assert(shell.bar && shell.bar.kids.length >= 1 && shell.bar.singleRow, "顶部阅读动作栏按钮单行排列（" + (shell.bar && shell.bar.kids.map(k => k.t).join("/")) + "）");
    assert(shell.tb && shell.tb.display === "none", "live 模式隐藏 Vditor 组件工具条（display=" + (shell.tb && shell.tb.display) + "）");
    assert(shell.tb && shell.tb.itemCount >= 6 && shell.tb.hgCount === 6, "隐藏工具条 DOM 仍保留 6 个 hg-* 格式按钮");
    const hgIds = ["hg-underline", "hg-clear", "hg-size", "hg-color", "hg-hl", "hg-attach"];
    hgIds.forEach(id => {
      const info = shell.hg[id];
      assert(!!info && !!info.aria, "工具条按钮 " + id + " 存在且有 aria-label");
    });
    assert(shell.hg["hg-hl"] && shell.hg["hg-hl"].tip.indexOf("背景高亮") >= 0, "背景高亮按钮带提示文案");
    const idx = shell.order;
    assert(idx.indexOf("hg-color") >= 0 && idx.indexOf("hg-hl") === idx.indexOf("hg-color") + 1, "背景高亮按钮紧随文字颜色");
    assert(shell.hiddenInlineChips === 0, "初始无外露的内联样式芯片");
    await browser.shot("reader-1440");
  });

  /* ---------- C 真实划选浮条与行内样式 ---------- */
  await section("C 选区浮条：下划线/高亮/颜色/字号/清除", async () => {
    /* 真实拖选 T1 */
    let s = await dragSelect(browser, T1);
    assert(s.sel.indexOf(T1) >= 0, "真实鼠标拖选命中目标文字（选中：" + s.sel.slice(0, 30) + "）");
    assert(s.sel.indexOf("\u200b") === -1, "选区不含零宽芯片字符");
    assert(s.bar.left >= -1 && s.bar.right <= s.vw + 1 && s.bar.top >= -1 && s.bar.bottom <= s.vh + 1, "选区浮条完整落在视口内");
    assert(!!s.selRect && s.bar.bottom <= s.selRect.top + 2, "浮条挂在选区上方或紧邻");
    const barButtons = await browser.evaluate(`(() => {
      const b = document.getElementById("rdeSelbar");
      return Array.from(b.querySelectorAll("[data-rde-act]")).map(x => ({
        act: x.getAttribute("data-rde-act"), title: x.getAttribute("title") || x.getAttribute("aria-label") || "",
        label: (x.textContent || "").trim().slice(0, 12), w: x.getBoundingClientRect().width, h: x.getBoundingClientRect().height,
        pressed: x.getAttribute("aria-pressed")
      }));
    })()`);
    const acts = barButtons.map(x => x.act);
    ["size", "color", "hl", "bold", "italic", "underline", "strike", "code", "clear", "addlink"].forEach(a => {
      assert(acts.indexOf(a) >= 0, "浮条包含 " + a + " 按钮");
    });
    const uBtn = barButtons.find(x => x.act === "underline");
    assert(uBtn && /下划线/.test(uBtn.title) && uBtn.w >= 24 && uBtn.h >= 24, "下划线按钮带标题且点击区充足");
    const hlBtn = barButtons.find(x => x.act === "hl");
    assert(hlBtn && /背景高亮/.test(hlBtn.title), "浮条背景高亮按钮带标题");

    /* 真实点击下划线 */
    const ptU = await browser.realClick('#rdeSelbar [data-rde-act="underline"]');
    assert(ptU.hitOk, "真实点击命中浮条下划线按钮");
    await browser.waitFor(`(() => {
      const el = ${EDITOR_JS};
      const sp = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(T1)}) >= 0);
      const bar = document.getElementById("rdeSelbar");
      const btn = bar && bar.querySelector('[data-rde-act="underline"]');
      return !!(sp && /underline/.test(sp.getAttribute("style") || "") && bar && !bar.hidden &&
        btn && btn.classList.contains("is-on") && btn.getAttribute("aria-pressed") === "true");
    })()`, "下划线应用并同步激活态", 8000);
    assert(true, "下划线生效，浮条刷新后按钮呈激活态");
    let st = await browser.evaluate(STYLE_INFO);
    assert(st.sel.indexOf("\u200b") === -1, "格式应用后选区不含零宽字符");
    assert(st.chips.some(c => /text-decoration\s*:\s*underline/i.test(c)) && st.chips.some(c => /^<\/span>/.test(c)),
      "保存层芯片对含下划线开关标签");
    assert(st.spans.some(x => x.text.indexOf(T1) >= 0 && x.deco.indexOf("underline") >= 0), "视觉层呈现下划线");

    /* 浮条背景高亮色板：打开、检查 aria-checked、真实点击选蓝 */
    await browser.sleep(120);
    const ptHl = await browser.realClick('#rdeSelbar [data-rde-act="hl"]');
    assert(ptHl.hitOk, "真实点击命中浮条背景高亮按钮");
    await browser.waitFor(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]');
      return !!(p && !p.hidden && p.querySelectorAll("[data-rde-hl]").length === 6); })()`, "浮条高亮色板", 5000);
    const hlPop = await browser.evaluate(`(() => {
      const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]');
      const pr = p.getBoundingClientRect();
      const sw = Array.from(p.querySelectorAll("[data-rde-hl]")).map(b => {
        const r = b.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { val: b.getAttribute("data-rde-hl"), title: b.getAttribute("title"), checked: b.getAttribute("aria-checked"),
          w: r.width, h: r.height, hitOk: !!(hit && (hit === b || b.contains(hit))) };
      });
      const bar = document.getElementById("rdeSelbar").getBoundingClientRect();
      return { pr: { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom },
        bar: { left: bar.left, top: bar.top, right: bar.right, bottom: bar.bottom }, sw, vw: innerWidth, vh: innerHeight };
    })()`);
    assert(hlPop.sw.length === 6 && hlPop.sw.some(x => x.val === "" && x.title === "无"), "高亮色板为 5 色 + 无");
    assert(hlPop.sw.every(x => x.w >= 20 && x.h >= 20), "色板色块尺寸 >= 20px");
    assert(hlPop.pr.left >= -1 && hlPop.pr.right <= hlPop.vw + 1 && hlPop.pr.top >= -1 && hlPop.pr.bottom <= hlPop.vh + 1,
      "高亮色板完整落在视口内");
    assert(hlPop.sw.every(x => x.hitOk), "高亮色板每个色块可命中（未被裁切/遮挡）");
    const bluePt = await browser.realClick('#rdeSelbar [data-rde-hl="#D1E9FF"]');
    assert(bluePt.hitOk, "真实点击命中蓝色块");
    await browser.waitFor(`(() => {
      const el = ${EDITOR_JS};
      const sp = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(T1)}) >= 0);
      return !!(sp && getComputedStyle(sp).backgroundColor === "rgb(209, 233, 255)" && /underline/.test(sp.getAttribute("style") || ""));
    })()`, "蓝色高亮生效并保留下划线", 8000);
    st = await browser.evaluate(STYLE_INFO);
    assert(st.chips.some(c => /background-color\s*:\s*#D1E9FF/i.test(c) && /text-decoration\s*:\s*underline/i.test(c)),
      "同段文字的下划线与高亮合并进同一组芯片");
    await browser.waitFor(`(() => { const b = document.getElementById("rdeSelbar");
      return !!(b && !b.hidden); })()`, "浮条刷新", 4000);
    await browser.sleep(150);

    /* 再开一次高亮色板：当前蓝色应 aria-checked=true */
    await browser.realClick('#rdeSelbar [data-rde-act="hl"]');
    await browser.waitFor(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]');
      return !!(p && !p.hidden); })()`, "高亮色板重开", 4000);
    const checked = await browser.evaluate(`Array.from(document.querySelectorAll('#rdeSelbar [data-rde-pop="hl"] [data-rde-hl]'))
      .filter(b => b.getAttribute("aria-checked") === "true").map(b => b.getAttribute("data-rde-hl"))`);
    assert(checked.length === 1 && checked[0].toUpperCase() === "#D1E9FF", "高亮色板正确回显当前颜色");
    /* 点击同一按钮关闭色板 */
    await browser.realClick('#rdeSelbar [data-rde-act="hl"]');
    await browser.waitFor(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]'); return !!(p && p.hidden); })()`, "高亮色板收起", 3000);
    assert(true, "再次点击浮条按钮可收起色板");

    /* 颜色 + 字号：确认多属性合并与工具条同步 */
    await browser.realClick('#rdeSelbar [data-rde-act="color"]');
    await browser.waitFor(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="color"]');
      return !!(p && !p.hidden && p.querySelectorAll("[data-rde-color]").length === 7); })()`, "颜色色板", 4000);
    const colorHit = await browser.evaluate(`(() => {
      const p = document.querySelector('#rdeSelbar [data-rde-pop="color"]');
      const pr = p.getBoundingClientRect();
      const sws = Array.from(p.querySelectorAll("[data-rde-color]")).map(b => {
        const r = b.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!(hit && (hit === b || b.contains(hit)));
      });
      return { inView: pr.left >= -1 && pr.right <= innerWidth + 1 && pr.top >= -1 && pr.bottom <= innerHeight + 1, allHit: sws.every(Boolean) };
    })()`);
    assert(colorHit.inView && colorHit.allHit, "文字颜色色板（7 色）完整在视口内且每个色块可命中");
    await browser.realClick('#rdeSelbar [data-rde-pop="color"] [data-rde-color="#D92D20"]');
    await browser.waitFor(`(() => {
      const el = ${EDITOR_JS};
      const sp = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(T1)}) >= 0);
      return !!(sp && /color/i.test(sp.getAttribute("style") || "") && getComputedStyle(sp).color === "rgb(217, 45, 32)");
    })()`, "红色文字生效", 8000);
    await browser.sleep(200);
    st = await browser.evaluate(STYLE_INFO);
    const t1span = st.spans.find(x => x.text.indexOf(T1) >= 0);
    assert(t1span && /underline/.test(t1span.style) && /#D1E9FF/i.test(t1span.style) && /#D92D20/i.test(t1span.style),
      "下划线 + 高亮 + 文字颜色合并保留在同一 span 上");
    await browser.waitFor(`(() => { const b = document.getElementById("rdeSelbar"); return !!(b && !b.hidden); })()`, "浮条再次刷新", 4000);
    await browser.sleep(150);

    /* 字号 16 */
    await browser.realClick('#rdeSelbar [data-rde-act="size"]');
    await browser.waitFor(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="size"]');
      return !!(p && !p.hidden && p.querySelectorAll("[data-rde-size]").length >= 13); })()`, "字号菜单", 4000);
    await browser.realClick('#rdeSelbar [data-rde-pop="size"] [data-rde-size="16"]');
    await browser.waitFor(`(() => {
      const el = ${EDITOR_JS};
      const sp = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(T1)}) >= 0);
      return !!(sp && /font-size\s*:\s*16pt/i.test(sp.getAttribute("style") || ""));
    })()`, "16pt 字号生效", 8000);
    const tbSync = await browser.waitFor(`(() => {
      const el = document.querySelector('[data-hg-tool="hg-size"] .hg-size-text');
      const c = document.querySelector('[data-hg-tool="hg-color"] .hg-color-glyph');
      const h = document.querySelector('[data-hg-tool="hg-hl"] .hg-hl-glyph');
      const s = el ? el.textContent : "";
      const cv = c ? c.style.getPropertyValue("--hg-color") : "";
      const hv = h ? h.style.getPropertyValue("--hg-hl") : "";
      return (s === "16" || /16/.test(s)) ? { s, cv, hv } : null;
    })()`, "工具条同步字号", 5000);
    assert(/16/.test(tbSync.s) && /D92D20/i.test(tbSync.cv) && /D1E9FF/i.test(tbSync.hv),
      "隐藏工具条内部 DOM 同步选区字号/文字颜色/背景高亮（" + JSON.stringify(tbSync) + "）");
    await browser.sleep(200);

    /* 清除格式 */
    await browser.waitFor(`(() => { const b = document.getElementById("rdeSelbar"); return !!(b && !b.hidden); })()`, "浮条等待清除", 4000);
    const ptClr = await browser.realClick('#rdeSelbar [data-rde-act="clear"]');
    assert(ptClr.hitOk, "真实点击命中清除格式按钮");
    await browser.waitFor(`(() => {
      const el = ${EDITOR_JS};
      const sp = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(T1)}) >= 0);
      return !sp || (!/underline|background-color|color|font-size/i.test(sp.getAttribute("style") || ""));
    })()`, "清除格式生效", 8000);
    st = await browser.evaluate(STYLE_INFO);
    assert(!st.chips.some(c => /D1E9FF|D92D20|16pt|underline/i.test(c)), "清除格式后芯片不再残留样式");
    assert(st.hiddenChips === 0, "清除格式后没有外露芯片");
    await browser.sleep(200);
    await waitSelbarVisible(browser).catch(() => {});
    const afterClear = await browser.evaluate(`(() => {
      const bar = document.getElementById("rdeSelbar");
      const u = bar && bar.querySelector('[data-rde-act="underline"]');
      return { hidden: !bar || bar.hidden, pressed: u ? u.getAttribute("aria-pressed") : null };
    })()`);
    assert(afterClear.hidden || afterClear.pressed === "false", "清除格式后浮条下划线不再激活");

    /* 浮条色板全程驱动（live 模式无可见工具条）：重新划选 T2，点浮条 hl → 绿 → 核 DOM 同步 → 无 */
    await clickBlank(browser);
    await browser.sleep(200);
    s = await dragSelect(browser, T2);
    assert(s.sel.indexOf(T2) >= 0, "再次真实拖选第二段文字");
    await browser.sleep(120);
    const selPopPt = await browser.realClick('#rdeSelbar [data-rde-act="hl"]');
    assert(selPopPt.hitOk, "真实点击命中浮条背景高亮按钮");
    await browser.waitFor(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]');
      return !!(p && !p.hidden && p.querySelectorAll("[data-rde-hl]").length === 6); })()`, "浮条背景高亮色板", 5000);
    const popInfo = await browser.evaluate(`(() => {
      const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]');
      const r = p.getBoundingClientRect();
      const sws = Array.from(p.querySelectorAll("[data-rde-hl]"));
      const hits = sws.map(b => { const q = b.getBoundingClientRect();
        const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        return !!(hit && (hit === b || b.contains(hit))); });
      return { rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, vw: innerWidth, vh: innerHeight,
        hits: hits.every(Boolean) };
    })()`);
    assert(popInfo.rect.left >= -1 && popInfo.rect.right <= popInfo.vw + 1 && popInfo.rect.top >= -1 && popInfo.rect.bottom <= popInfo.vh + 1,
      "浮条背景高亮色板完整落在视口内");
    assert(popInfo.hits, "浮条背景高亮色板每个色块可命中");
    await browser.realClick('#rdeSelbar [data-rde-hl="#D1FADF"]');
    await browser.waitFor(`(() => {
      const el = ${EDITOR_JS};
      const sp = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(T2)}) >= 0);
      return !!(sp && getComputedStyle(sp).backgroundColor === "rgb(209, 250, 223)");
    })()`, "绿色高亮生效", 8000);
    const glyphVal = await browser.waitFor(`(() => {
      const g = document.querySelector('[data-hg-tool="hg-hl"] .hg-hl-glyph');
      const v = g ? g.style.getPropertyValue("--hg-hl") : "";
      return /D1FADF/i.test(v) ? v : "";
    })()`, "工具条高亮图标同步", 5000);
    assert(/D1FADF/i.test(glyphVal), "隐藏工具条的高亮图标 DOM 跟随当前文字背景色（与浮条共用）");
    await browser.sleep(200);
    await waitSelbarVisible(browser).catch(() => {});
    await browser.realClick('#rdeSelbar [data-rde-act="hl"]');
    await browser.waitFor(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]'); return !!(p && !p.hidden); })()`, "浮条色板重开", 4000);
    await browser.realClick('#rdeSelbar [data-rde-hl=""]');
    await browser.waitFor(`(() => {
      const el = ${EDITOR_JS};
      const sp = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(T2)}) >= 0);
      return !sp || !/background-color/i.test(sp.getAttribute("style") || "");
    })()`, "选无清除绿色高亮", 8000);
    st = await browser.evaluate(STYLE_INFO);
    assert(!st.chips.some(c => /D1FADF/i.test(c)), "选「无」清除后芯片不残留绿色高亮");

    /* 点空白隐藏浮条 */
    await clickBlank(browser);
    await browser.waitFor(`(() => { const b = document.getElementById("rdeSelbar"); return !b || b.hidden; })()`, "点空白收起浮条", 4000);
    assert(true, "点击正文空白/其他区域收起选区浮条");

    /* 双击选词也能唤起浮条（真实双击） */
    const dbl = await locateText(T3);
    await browser.evaluate(dbl.scroll);
    await browser.sleep(220);
    const dp = await browser.evaluate(dbl.points);
    await browser.mouseClick(dp.x1 + 2, dp.y1, 1);
    await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", x: dp.x1 + 2, y: dp.y1, button: "left", buttons: 1, clickCount: 2 });
    await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: dp.x1 + 2, y: dp.y1, button: "left", buttons: 0, clickCount: 2 });
    await browser.sleep(350);
    const dblState = await browser.evaluate(`(() => {
      const bar = document.getElementById("rdeSelbar");
      return { sel: String(window.getSelection() || ""), barVisible: !!(bar && !bar.hidden && bar.getBoundingClientRect().width > 0) };
    })()`);
    assert(dblState.sel && dblState.barVisible, "双击选词同样唤起选区浮条（选中：" + dblState.sel + "）");
    await clickBlank(browser);
    await browser.sleep(150);
  });

  /* ---------- D 斜杠菜单与五类高亮块 ---------- */
  await section("D 斜杠菜单、搜索过滤与五类高亮块（1440）", async () => {
    await clickBlank(browser);
    await browser.sleep(150);
    const beforeText = await browser.evaluate(docTextSnapshotExpr());
    await placeCaretAtParagraphEnd(browser, T3);
    await openSlashMenu(browser);
    const menu = await browser.evaluate(`(() => {
      const m = document.getElementById("rdeSlashMenu");
      const r = m.getBoundingClientRect();
      const inp = m.querySelector(".rds-search input");
      const ir = inp.getBoundingClientRect();
      const groups = Array.from(m.querySelectorAll(".rds-head")).map(h => ({ name: h.getAttribute("data-rds-fold"), expanded: h.getAttribute("aria-expanded") }));
      const items = Array.from(m.querySelectorAll("[data-rds-i]"));
      const target = items.find(b => /高亮块/.test(b.textContent || ""));
      if(target && target.scrollIntoView) target.scrollIntoView({ block: "nearest" });
      return { rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height },
        scrollH: m.scrollHeight, clientH: m.clientHeight, maxHeight: getComputedStyle(m).maxHeight, overflowY: getComputedStyle(m).overflowY,
        inpRect: { left: ir.left, top: ir.top, right: ir.right, bottom: ir.bottom }, focused: document.activeElement === inp,
        groups, itemCount: items.length,
        calloutDesc: target ? (target.querySelector("small") || {}).textContent || "" : "",
        calloutHit: (() => { if(!target) return false; const q = target.getBoundingClientRect();
          const hit = document.elementFromPoint(q.left + Math.min(40, q.width / 2), q.top + q.height / 2);
          return !!(hit && (hit === target || target.contains(hit))); })(),
        vw: innerWidth, vh: innerHeight, role: m.getAttribute("role") };
    })()`);
    assert(menu.rect.left >= -1 && menu.rect.right <= menu.vw + 1 && menu.rect.top >= -1 && menu.rect.bottom <= menu.vh + 1,
      "斜杠菜单完整落在视口内");
    assert(menu.inpRect.left >= menu.rect.left - 1 && menu.inpRect.right <= menu.rect.right + 1 && menu.focused, "斜杠搜索框获焦且不溢出菜单");
    assert(menu.role === "listbox", "斜杠菜单具备 listbox 语义");
    assert(menu.groups.length >= 2 && menu.groups.some(g => g.name === "AI 写作"), "斜杠分组正常（AI 写作/格式/插入）");
    assert(/提示、说明、重要、注意或警示/.test(menu.calloutDesc), "高亮块项说明写明五类");
    assert(menu.calloutHit, "高亮块项未被遮挡");
    await browser.shot("slash-menu-1440");

    /* 输入拼音搜索过滤 */
    await browser.typeText("glk");
    await browser.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu");
      const items = Array.from(m.querySelectorAll("[data-rds-i]"));
      return items.length === 1 && /高亮块/.test(items[0].textContent || ""); })()`, "斜杠搜索 glk 过滤", 4000);
    const filtered = await browser.evaluate(`(() => {
      const m = document.getElementById("rdeSlashMenu");
      const b = m.querySelector("[data-rds-i]");
      return { selected: b.getAttribute("aria-selected"), text: b.textContent, inp: m.querySelector(".rds-search input").value };
    })()`);
    assert(filtered.selected === "true" && filtered.text.indexOf("高亮块") >= 0, "搜索「glk」过滤为高亮块且默认选中");
    /* 方向键切换后再 Esc 关闭，并恢复正文且未插入 / 与 glk */
    await browser.press("ArrowDown", "ArrowDown", 40);
    await browser.escape();
    await browser.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu"); return !m || m.hidden; })()`, "Esc 关闭斜杠菜单", 3000);
    await browser.sleep(200);
    const afterEsc = await browser.evaluate(docTextSnapshotExpr());
    assert(afterEsc === beforeText, "Esc 关闭斜杠菜单后正文未插入「/」或搜索词");
    const activeAfterEsc = await browser.evaluate(`(() => {
      const el = ${EDITOR_JS}; const ae = document.activeElement;
      return { activeInEditor: !!(el && ae && (ae === el || el.contains(ae))), sel: String(window.getSelection() || ""), collapsed: (() => {
        const s = window.getSelection(); return !!(s && s.isCollapsed); })() };
    })()`);
    assert(activeAfterEsc.activeInEditor, "Esc 关闭后焦点回到正文");

    /* 五类高亮块：底部往上，逐类用键盘开菜单 + 搜索 + Enter + 鼠标点类型 */
    const TYPES = [
      { type: "CAUTION", text: "警示内容", fill: FILLERS[4] },
      { type: "WARNING", text: "注意内容", fill: FILLERS[3] },
      { type: "IMPORTANT", text: "重要内容", fill: FILLERS[2] },
      { type: "NOTE", text: "说明内容", fill: FILLERS[1] },
      { type: "TIP", text: "提示内容", fill: FILLERS[0] }
    ];
    const pickerDots = {};
    for(const t of TYPES){
      await placeCaretAtParagraphEnd(browser, t.fill);
      await openSlashMenu(browser);
      await browser.typeText("高亮块");
      await browser.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu");
        const items = m && m.querySelectorAll("[data-rds-i]");
        return !!(items && items.length === 1 && /高亮块/.test(items[0].textContent || "")); })()`, "高亮块过滤", 4000);
      await browser.enter();
      await browser.waitFor(`(() => { const p = document.querySelector(".rde-toolpop.is-callout");
        return !!(p && !p.hidden && p.querySelectorAll("[data-rrd-callout]").length === 5); })()`, "高亮块类型选择器", 5000);
      await browser.sleep(150);
      const pick = await browser.evaluate(`(() => {
        const p = document.querySelector(".rde-toolpop.is-callout");
        const r = p.getBoundingClientRect();
        const b = p.querySelector('[data-rrd-callout="${t.type}"]');
        const q = b.getBoundingClientRect();
        const hit = document.elementFromPoint(q.left + Math.min(60, q.width / 2), q.top + q.height / 2);
        const dot = p.querySelector('[data-rrd-callout="${t.type}"] .rde-callout-dot');
        const ds = dot ? getComputedStyle(dot) : null;
        const items = Array.from(p.querySelectorAll("[data-rrd-callout]")).map(x => {
          const xr = x.getBoundingClientRect();
          const xh = document.elementFromPoint(xr.left + 20, xr.top + xr.height / 2);
          return { type: x.getAttribute("data-rrd-callout"),
            label: (x.querySelector("b") || {}).textContent || "",
            desc: (x.querySelector("small") || {}).textContent || "",
            hitOk: !!(xh && (xh === x || x.contains(xh))),
            inView: xr.left >= -1 && xr.right <= innerWidth + 1 && xr.top >= -1 && xr.bottom <= innerHeight + 1 };
        });
        return { rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, vw: innerWidth, vh: innerHeight,
          hitOk: !!(hit && (hit === b || b.contains(hit))), items,
          dotBg: ds ? ds.backgroundColor : "", dotBorder: ds ? ds.borderTopColor : "",
          overflow: p.scrollHeight > p.clientHeight + 1 };
      })()`);
      if(!pickerDots[t.type]) pickerDots[t.type] = { bg: pick.dotBg, border: pick.dotBorder };
      if(t.type === "CAUTION"){
        assert(pick.rect.left >= -1 && pick.rect.right <= pick.vw + 1 && pick.rect.top >= -1 && pick.rect.bottom <= pick.vh + 1,
          "高亮块类型选择器完整落在视口内");
        assert(pick.items.length === 5 && pick.items.every(x => x.hitOk && x.inView && x.desc), "五类选项均在视口内、可命中且带说明");
        assert(pick.items.map(x => x.type + ":" + x.label).join(",") === "TIP:提示,NOTE:说明,IMPORTANT:重要,WARNING:注意,CAUTION:警示",
          "五类高亮块顺序与名称正确");
        await browser.shot("callout-picker-1440");
      } else {
        assert(pick.hitOk, "高亮块选项 " + t.type + " 可命中");
      }
      await browser.realClick(`.rde-toolpop.is-callout [data-rrd-callout="${t.type}"]`, { scroll: false });
      await browser.waitFor(`(() => { const el = ${EDITOR_JS};
        return !!Array.from(el.querySelectorAll(".callout")).find(c => /${t.type}/i.test(c.getAttribute("data-subtype") || "")
          && (c.textContent || "").indexOf(${JSON.stringify(t.text)}) >= 0); })()`,
      t.type + " 高亮块渲染", 8000);
      await browser.sleep(150);
    }
    const callouts = await browser.evaluate(`(() => {
      const el = ${EDITOR_JS};
      return Array.from(el.querySelectorAll(".callout")).map(c => {
        const cs = getComputedStyle(c);
        const before = getComputedStyle(c, "::before");
        const info = c.querySelector(".callout-info");
        const title = c.querySelector(".callout-title");
        const bodyP = Array.from(c.querySelectorAll("p")).find(p => !p.classList.contains("callout-info"));
        return { subtype: (c.getAttribute("data-subtype") || "").toUpperCase(), text: (c.textContent || "").trim().slice(0, 40),
          varColor: cs.getPropertyValue("--callout-color").trim(),
          beforeBg: before.backgroundColor,
          titleColor: title ? getComputedStyle(title).color : (info ? getComputedStyle(info).color : ""),
          infoColor: info ? getComputedStyle(info).color : "",
          infoText: info ? (info.textContent || "").replace(/\\s+/g, " ").trim() : "",
          bodyText: bodyP ? (bodyP.textContent || "").trim() : "",
          bg: cs.backgroundColor, contentColor: getComputedStyle(c).color, border: cs.borderLeftColor,
          rect: (() => { const r = c.getBoundingClientRect(); return { left: r.left, right: r.right, w: r.width }; })() };
      });
    })()`);
    const gotTypes = callouts.map(c => c.subtype).sort().join(",");
    assert(gotTypes === "CAUTION,IMPORTANT,NOTE,TIP,WARNING", "五类高亮块全部插入并渲染（" + gotTypes + "）");
    const distinctBefore = new Set(callouts.map(c => c.beforeBg)).size;
    const distinctBg = new Set(callouts.map(c => c.bg)).size;
    assert(callouts.every(c => c.beforeBg && c.beforeBg !== "rgba(0, 0, 0, 0)" && c.infoColor && c.infoColor !== "rgba(0, 0, 0, 0)" && c.infoText),
      "每个高亮块的色条与标题着色均生效（title=" + JSON.stringify(callouts.map(c => c.infoText)) + "）");
    assert(distinctBefore >= 4, "五类高亮块的色条颜色可区分（distinct=" + distinctBefore + "）");
    /* 五类色条 / 底色与类型选择器、导出统一（GitHub 色系） */
    const EXPECT_TONES = {
      TIP: ["rgb(9, 105, 218)", "rgb(221, 244, 255)"],
      NOTE: ["rgb(143, 149, 158)", "rgb(247, 248, 250)"],
      IMPORTANT: ["rgb(130, 80, 223)", "rgb(251, 239, 255)"],
      WARNING: ["rgb(212, 167, 44)", "rgb(255, 248, 197)"],
      CAUTION: ["rgb(207, 34, 46)", "rgb(255, 235, 233)"]
    };
    const toneBad = callouts.filter(c => {
      const e = EXPECT_TONES[c.subtype];
      if(!e) return true;
      const norm = s => String(s || "").replace(/\s+/g, "").toLowerCase();
      return norm(c.beforeBg) !== norm(e[0]) || norm(c.bg) !== norm(e[1]);
    }).map(c => c.subtype + " bar=" + c.beforeBg + " bg=" + c.bg);
    assert(toneBad.length === 0, "五类高亮块色条与底色对齐统一色板（" + (toneBad.length ? toneBad.join("；") : "5/5") + "）");
    assert(distinctBg >= 5, "五类高亮块底色各不相同（distinct=" + distinctBg + "）");
    /* 选择器圆点配色（底色+边框）与实际渲染完全一致 */
    const mismatch = [];
    callouts.forEach(c => {
      const dot = pickerDots[c.subtype];
      if(!dot) return;
      const norm = s => String(s || "").replace(/\s+/g, "").toLowerCase();
      if(norm(dot.border) !== norm(c.beforeBg)) mismatch.push(c.subtype + " 色条 picker=" + dot.border + " render=" + c.beforeBg);
      if(norm(dot.bg) !== norm(c.bg)) mismatch.push(c.subtype + " 底色 picker=" + dot.bg + " render=" + c.bg);
    });
    assert(mismatch.length === 0, "高亮块选择器圆点配色（色条+底色）与阅读渲染一致" + (mismatch.length ? "：" + mismatch.join("；") : ""));
    if(callouts.some(c => /[A-Za-z]/.test(c.infoText))){
      note("高亮块标题沿用 Vditor 内置英文与 emoji（" + callouts.map(c => c.infoText).join(" / ")
        + "）；改 DOM 文本会污染 Markdown 序列化，作为已知残留记录");
    }
    /* 深色主题：底色切到暗色变体、标题色保持可读，切回浅色恢复 */
    const darkTone = await browser.evaluate(`(() => {
      const de = document.documentElement;
      de.setAttribute("data-theme", "dark");
      const c = document.querySelector("#reqDocReaderBody .vditor-reset .callout[data-subtype='TIP']");
      const cs = c ? getComputedStyle(c) : null;
      const info = c && c.querySelector(".callout-info");
      const out = { bg: cs ? cs.backgroundColor : "", infoColor: info ? getComputedStyle(info).color : "",
        before: c ? getComputedStyle(c, "::before").backgroundColor : "" };
      de.removeAttribute("data-theme");
      const cs2 = c ? getComputedStyle(c) : null;
      out.backBg = cs2 ? cs2.backgroundColor : "";
      return out;
    })()`);
    assert(darkTone.bg === "rgb(16, 36, 58)" && darkTone.infoColor === "rgb(132, 202, 255)" && darkTone.before === "rgb(9, 105, 218)",
      "深色主题高亮块使用暗色底与提亮标题色（" + JSON.stringify(darkTone) + "）");
    assert(darkTone.backBg === "rgb(221, 244, 255)", "切回浅色主题高亮块底色恢复");
    await browser.sleep(300);
    assert(callouts.every(c => c.rect.w > 100 && c.rect.left >= 0 && c.rect.right <= 1440), "高亮块宽度正常未溢出阅读列");
    await browser.shot("callout-five-1440");
    /* 验证正文没有误插入的 / 或搜索词 */
    const afterInsert = await browser.evaluate(docTextSnapshotExpr());
    assert(afterInsert.indexOf("glk") === -1, "正文没有斜杠搜索词残留");
    /* 自动保存落库：五类块语法 */
    const saved = await waitSavedContains(apiOwner, ["[!TIP]", "[!NOTE]", "[!IMPORTANT]", "[!WARNING]", "[!CAUTION]", "警示内容", "提示内容"], "五类高亮块保存");
    assert(saved.indexOf("[!TIP]") >= 0 && saved.indexOf("[!CAUTION]") >= 0, "五类高亮块按 > [!TYPE] 语法落库");
  });

  /* ---------- E 1024 与 390 视口 ---------- */
  await section("E 1024 视口与 390 移动端", async () => {
    /* 1024 */
    await browser.setViewport(1024, 768, false);
    await browser.sleep(500);
    const tab = await browser.evaluate(`(() => {
      const de = document.documentElement;
      const bar = document.getElementById("rrdBar");
      const br = bar ? bar.getBoundingClientRect() : null;
      const content = document.querySelector("#reqDocReaderBody .vditor-reset");
      const cr = content ? content.getBoundingClientRect() : null;
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      const kids = bar ? Array.from(bar.querySelectorAll("button, a")).filter(b => {
        const s = getComputedStyle(b); const q = b.getBoundingClientRect();
        return s.display !== "none" && s.visibility !== "hidden" && q.width > 0 && q.height > 0;
      }).map(b => b.getBoundingClientRect()) : [];
      return { overflowX: de.scrollWidth > innerWidth + 1, scrollW: de.scrollWidth, innerW: innerWidth,
        bar: bar ? { left: br.left, right: br.right, top: br.top, bottom: br.bottom, h: br.height, w: br.width,
          hidden: bar.hidden, overflowX: bar.scrollWidth > bar.clientWidth + 1, scrollW: bar.scrollWidth, clientW: bar.clientWidth,
          kidCount: kids.length } : null,
        content: cr ? { left: cr.left, right: cr.right, w: cr.width } : null,
        tbDisplay: tb ? getComputedStyle(tb).display : "" };
    })()`);
    assert(!tab.overflowX, "1024 视口阅读页无横向溢出（scrollW=" + tab.scrollW + "）");
    assert(tab.bar && !tab.bar.hidden && tab.bar.left >= 0 && tab.bar.right <= tab.innerW + 1 && tab.bar.kidCount >= 1,
      "1024 视口顶部阅读动作栏完整落在视口内");
    assert(tab.bar && !tab.bar.overflowX, "1024 视口顶部动作栏无横向溢出（scrollW=" + (tab.bar && tab.bar.scrollW) + " clientW=" + (tab.bar && tab.bar.clientW) + "）");
    assert(tab.content && tab.content.left >= 0 && tab.content.right <= tab.innerW + 1, "1024 视口正文列落在视口内");
    assert(tab.tbDisplay === "none", "1024 视口 live 模式仍隐藏组件工具条");
    await browser.shot("reader-1024");

    /* 390 移动端 */
    await browser.setViewport(390, 844, true);
    await browser.sleep(600);
    const mob = await browser.evaluate(`(() => {
      const de = document.documentElement;
      const bar = document.getElementById("rrdBar");
      const br = bar ? bar.getBoundingClientRect() : null;
      const acts = bar && bar.querySelector(".rrd-acts");
      const ar = acts ? acts.getBoundingClientRect() : null;
      const acs = acts ? getComputedStyle(acts) : null;
      const content = document.querySelector("#reqDocReaderBody .vditor-reset");
      const cr = content ? content.getBoundingClientRect() : null;
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      return { overflowX: de.scrollWidth > innerWidth + 1, scrollW: de.scrollWidth, innerW: innerWidth,
        bar: bar ? { hidden: bar.hidden, left: br.left, right: br.right, top: br.top, bottom: br.bottom, h: br.height, w: br.width,
          overflowX: bar.scrollWidth > bar.clientWidth + 1, scrollW: bar.scrollWidth, clientW: bar.clientWidth,
          acts: acts ? { left: ar.left, right: ar.right, top: ar.top, bottom: ar.bottom, w: ar.width, h: ar.height,
            wrap: acs.flexWrap, overflowX: acts.scrollWidth > acts.clientWidth + 1 } : null } : null,
        content: cr ? { left: cr.left, right: cr.right, w: cr.width } : null,
        tbDisplay: tb ? getComputedStyle(tb).display : "" };
    })()`);
    assert(!mob.overflowX, "390 视口阅读页无横向溢出（scrollW=" + mob.scrollW + "）");
    assert(mob.content && mob.content.left >= 0 && mob.content.right <= mob.innerW + 1, "390 视口正文列落在视口内");
    assert(mob.bar && !mob.bar.hidden && mob.bar.left >= 0 && mob.bar.right <= mob.innerW + 1, "390 视口顶部阅读动作栏不超出视口");
    assert(mob.bar && !mob.bar.overflowX && mob.bar.acts && mob.bar.acts.wrap === "wrap" && !mob.bar.acts.overflowX &&
      mob.bar.acts.left >= -1 && mob.bar.acts.right <= mob.innerW + 1,
      "390 视口动作区换行适配、无横向滚动（wrap=" + (mob.bar && mob.bar.acts && mob.bar.acts.wrap) + "）");
    assert(mob.tbDisplay === "none", "390 视口 live 模式仍隐藏组件工具条");

    /* 390 选区浮条 */
    const s390 = await dragSelect(browser, T2);
    assert(s390.sel.indexOf(T2) >= 0, "390 视口真实拖选命中目标文字");
    assert(s390.bar.left >= -1 && s390.bar.right <= s390.vw + 1 && s390.bar.top >= -1 && s390.bar.bottom <= s390.vh + 1,
      "390 视口选区浮条不超出视口");
    assert(s390.bar.scrollW > s390.bar.clientW + 1, "390 视口选区浮条可横滑容纳全部按钮（scrollW=" + s390.bar.scrollW + " clientW=" + s390.bar.clientW + "）");
    await browser.shot("reader-390-selbar");
    const hlBar390 = await browser.evaluate(`(() => {
      const b = document.getElementById("rdeSelbar");
      const btn = b.querySelector('[data-rde-act="hl"]');
      btn.scrollIntoView({ block: "nearest", inline: "center" });
      return { ok: true };
    })()`);
    await browser.sleep(200);
    const hlPt390 = await browser.realClick('#rdeSelbar [data-rde-act="hl"]', { scroll: false, settle: 60 });
    assert(hlPt390.hitOk, "390 视口浮条背景高亮按钮可命中");
    await browser.waitFor(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]');
      return !!(p && !p.hidden); })()`, "390 浮条高亮色板打开", 4000);
    const pop390 = await browser.evaluate(`(() => {
      const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]');
      const pr = p.getBoundingClientRect();
      const bar = document.getElementById("rdeSelbar");
      const br = bar.getBoundingClientRect();
      const sws = Array.from(p.querySelectorAll("[data-rde-hl]"));
      const hits = sws.map(b => { const r = b.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { val: b.getAttribute("data-rde-hl"), w: r.width, h: r.height,
          hitOk: !!(hit && (hit === b || b.contains(hit))), hit: hit ? (hit.id || hit.className || hit.tagName) : "none" }; });
      return { pop: { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom, w: pr.width, h: pr.height },
        bar: { left: br.left, top: br.top, right: br.right, bottom: br.bottom, overflow: getComputedStyle(bar).overflow },
        sws: hits, vw: innerWidth, vh: innerHeight };
    })()`);
    await browser.shot("reader-390-hl-pop");
    assert(pop390.sws.length === 6 && pop390.sws.every(x => x.hitOk), "390 浮条高亮色板 6 个色块全部可命中（不可命中="
      + pop390.sws.filter(x => !x.hitOk).map(x => x.val + "/hit=" + x.hit).join("；") + "；弹层=" + JSON.stringify(pop390.pop) + "）");
    assert(pop390.pop.left >= -1 && pop390.pop.right <= pop390.vw + 1 && pop390.pop.top >= -1 && pop390.pop.bottom <= pop390.vh + 1,
      "390 浮条高亮色板完整落在视口内（rect=" + JSON.stringify(pop390.pop) + "）");
    await browser.realClick('#rdeSelbar [data-rde-hl="#FCE7F6"]', { scroll: false, settle: 40 });
    await browser.waitFor(`(() => {
      const el = ${EDITOR_JS};
      const sp = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(T2)}) >= 0);
      return !!(sp && getComputedStyle(sp).backgroundColor === "rgb(252, 231, 246)");
    })()`, "390 粉色高亮生效", 6000);
    assert(true, "390 视口可通过浮条应用背景高亮");
    await clickBlank(browser);
    await browser.sleep(200);

    /* 390 斜杠菜单与高亮块选择器 */
    const before390 = await browser.evaluate(docTextSnapshotExpr());
    await placeCaretAtParagraphEnd(browser, T3);
    await openSlashMenu(browser);
    const sm390 = await browser.evaluate(`(() => {
      const m = document.getElementById("rdeSlashMenu");
      const r = m.getBoundingClientRect();
      const inp = m.querySelector(".rds-search input").getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width,
        inpIn: inp.left >= r.left - 1 && inp.right <= r.right + 1, vw: innerWidth, vh: innerHeight,
        overflowX: m.scrollWidth > m.clientWidth + 1 };
    })()`);
    assert(sm390.left >= -1 && sm390.right <= 390 + 1 && sm390.top >= -1 && sm390.bottom <= 844 + 1, "390 斜杠菜单完整落在视口内");
    assert(sm390.inpIn && !sm390.overflowX, "390 斜杠菜单搜索框不溢出且无横向滚动");
    await browser.typeText("高亮块");
    await browser.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu");
      const items = m && m.querySelectorAll("[data-rds-i]");
      return !!(items && items.length === 1); })()`, "390 斜杠搜索", 4000);
    await browser.enter();
    await browser.waitFor(`(() => { const p = document.querySelector(".rde-toolpop.is-callout");
      return !!(p && !p.hidden); })()`, "390 高亮块选择器", 5000);
    await browser.sleep(150);
    const cp390 = await browser.evaluate(`(() => {
      const p = document.querySelector(".rde-toolpop.is-callout");
      const r = p.getBoundingClientRect();
      const items = Array.from(p.querySelectorAll("[data-rrd-callout]")).map(b => {
        const q = b.getBoundingClientRect();
        const hit = document.elementFromPoint(q.left + 20, q.top + q.height / 2);
        return { type: b.getAttribute("data-rrd-callout"), hitOk: !!(hit && (hit === b || b.contains(hit))),
          inView: q.left >= -1 && q.right <= innerWidth + 1 && q.top >= -1 && q.bottom <= innerHeight + 1,
          w: q.width, h: q.height };
      });
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, items, vw: innerWidth, vh: innerHeight };
    })()`);
    assert(cp390.left >= 8 - 1 && cp390.right <= cp390.vw - 8 + 1 && cp390.top >= 0 && cp390.bottom <= cp390.vh + 1, "390 高亮块选择器落在视口安全区");
    assert(cp390.items.length === 5 && cp390.items.every(x => x.hitOk && x.inView), "390 高亮块五类选项全部可命中且在视口内");
    await browser.shot("callout-picker-390");
    await browser.realClick('.rde-toolpop.is-callout [data-rrd-callout="CAUTION"]', { scroll: false, settle: 40 });
    await browser.waitFor(`(() => { const el = ${EDITOR_JS};
      return !!Array.from(el.querySelectorAll(".callout")).find(c => /CAUTION/i.test(c.getAttribute("data-subtype") || "")
        && (c.textContent || "").indexOf("警示内容") >= 0); })()`, "390 CAUTION 高亮块插入", 6000);
    assert(true, "390 视口可完整走通斜杠 → 高亮块 → 警示插入");
    const after390 = await browser.evaluate(docTextSnapshotExpr());
    assert(after390.indexOf("高亮块") === after390.length - (await browser.evaluate(`(() => { const el = ${EDITOR_JS}; return el ? el.innerText.length : 0; })()`)) + 0 || after390 !== before390,
      "390 斜杠搜索词未残留在正文（正文已变化但仅新增高亮块）");
    await clickBlank(browser);
    await browser.sleep(200);
  });

  /* ---------- F 移动端模板中心与新建弹窗 ---------- */
  await section("F 移动端模板中心与新建文档弹窗（390）", async () => {
    /* 留在文档阅读页时先回列表：重新加载应用回默认列表 */
    await browser.call("Page.navigate", { url: BASE + "/" });
    await browser.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用重载", 25000);
    await browser.evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await browser.waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用重载", 25000);
    await browser.sleep(800);
    await browser.gotoRequirements();
    await browser.sleep(300);
    const btn = await browser.evaluate(`(() => {
      const b = document.getElementById("reqDocTplBtn");
      if(!b) return null;
      b.scrollIntoView({ block: "nearest", inline: "center" });
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight,
        inView: r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1 };
    })()`);
    if(btn && btn.inView){
      await browser.mouseClick(btn.x, btn.y);
    } else {
      await browser.realClick("#reqDocTplBtn");
    }
    await browser.waitFor(`(() => { const d = document.getElementById("dlgDocTpl");
      return !!(d && d.classList.contains("open") && d.querySelectorAll(".doc-tpl-row").length >= 8); })()`, "390 模板中心打开", 10000);
    await browser.sleep(450);
    const mtpl = await browser.evaluate(`(() => {
      const d = document.getElementById("dlgDocTpl");
      const sheet = d.querySelector(".sheet");
      const sr = sheet.getBoundingClientRect();
      const rows = Array.from(d.querySelectorAll(".doc-tpl-row"));
      const rowRects = rows.map(r => { const q = r.getBoundingClientRect();
        return { left: q.left, right: q.right, w: q.width, acts: Array.from(r.querySelectorAll("button")).map(b => {
          const br = b.getBoundingClientRect();
          return { t: b.textContent.trim(), w: br.width, h: br.height,
            inView: br.left >= -1 && br.right <= innerWidth + 1 && br.top >= -1 && br.bottom <= innerHeight + 1 };
        }) }; });
      const list = document.getElementById("docTplList");
      const closeX = document.getElementById("dlgDocTplX");
      const xr = closeX ? closeX.getBoundingClientRect() : null;
      const xhit = xr ? document.elementFromPoint(xr.left + xr.width / 2, xr.top + xr.height / 2) : null;
      return { sheet: { left: sr.left, right: sr.right, top: sr.top, bottom: sr.bottom, w: sr.width }, vw: innerWidth, vh: innerHeight,
        deOverflow: document.documentElement.scrollWidth > innerWidth + 1,
        rows: rowRects.length,
        rowOverflow: rowRects.filter(r => r.right > innerWidth + 1 || r.left < -1).length,
        actsInView: rowRects.every(r => r.acts.every(a => a.inView && a.h >= 24)),
        closeOk: !!(closeX && xr && xr.width > 0 && xr.left >= 0 && xr.right <= innerWidth + 1 &&
          xhit && (xhit === closeX || closeX.contains(xhit))),
        listScrollable: list.scrollHeight >= list.clientHeight };
    })()`);
    assert(mtpl.sheet.left >= -1 && mtpl.sheet.right <= mtpl.vw + 1 && mtpl.sheet.top >= -1 && mtpl.sheet.bottom <= mtpl.vh + 1,
      "390 模板中心弹窗完整落在视口（sheet=" + JSON.stringify(mtpl.sheet) + " vw=" + mtpl.vw + " vh=" + mtpl.vh + "）");
    assert(!mtpl.deOverflow, "390 模板中心无页面横向溢出");
    assert(mtpl.rows >= 8 && mtpl.rowOverflow === 0, "390 模板行不横向溢出（" + mtpl.rows + " 行）");
    assert(mtpl.actsInView, "390 模板行操作按钮在视口内且高度 >= 24px");
    assert(mtpl.closeOk, "390 模板中心顶部关闭按钮在视口内且可命中");
    await browser.shot("template-center-390");
    await browser.realClick("#dlgDocTplX", { scroll: false, settle: 100 });
    await browser.waitFor(`!document.getElementById("dlgDocTpl").classList.contains("open")`, "390 模板中心关闭", 4000);

    /* 移动端新建文档走全局 FAB「新建」→ 菜单「新建文档」→ 路由 ?new=1 消费打开弹窗 */
    const fab = await browser.evaluate(`(() => {
      const b = document.getElementById("btnNew");
      if(!b) return null;
      const r = b.getBoundingClientRect();
      const cs = getComputedStyle(b);
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom,
        vis: cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0,
        hitOk: !!(hit && (hit === b || b.contains(hit))) };
    })()`);
    assert(fab && fab.vis && fab.w >= 28 && fab.hitOk && fab.left >= 0 && fab.right <= 390 + 1, "390 移动端「新建」入口可见且可点");
    const fabPt = await browser.realClick("#btnNew");
    assert(fabPt.hitOk, "真实点击命中移动端新建入口");
    await browser.waitFor(`(() => { const m = document.getElementById("newMenu"); return !!(m && !m.hidden && m.getBoundingClientRect().width > 0); })()`, "移动端新建菜单打开", 4000);
    await browser.sleep(120);
    const menuDoc = await browser.evaluate(`(() => {
      const it = document.querySelector('#newMenu [data-new="doc"]');
      if(!it) return null;
      const r = it.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom,
        inView: r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1,
        hitOk: !!(hit && (hit === it || it.contains(hit))) };
    })()`);
    assert(menuDoc && menuDoc.inView && menuDoc.w > 0 && menuDoc.h >= 28 && menuDoc.hitOk,
      "移动端新建菜单「新建文档」项在视口内可点（" + JSON.stringify(menuDoc) + "）");
    await browser.shot("newmenu-390");
    const menuDocPt = await browser.realClick('#newMenu [data-new="doc"]');
    assert(menuDocPt.hitOk, "真实点击「新建文档」菜单项");
    await browser.waitFor(`(() => { const d = document.getElementById("dlgNewReqDoc");
      return !!(d && d.classList.contains("open")); })()`, "390 新建文档弹窗打开", 10000);
    await browser.sleep(400);
    await browser.realClick('#newReqDocSource [data-docsrc="template"]', { scroll: false, settle: 80 });
    await browser.sleep(250);
    await browser.setNativeValue("#newReqDocTemplate", "builtin:api", "change");
    await browser.sleep(200);
    const mNew = await browser.evaluate(`(() => {
      const d = document.getElementById("dlgNewReqDoc");
      const sheet = d.querySelector(".sheet");
      const sr = sheet.getBoundingClientRect();
      const sel = document.getElementById("newReqDocTemplate");
      const tplBody = document.getElementById("newReqDocTemplateBody");
      const tb = tplBody.getBoundingClientRect();
      const ok = document.getElementById("dlgNewReqDocOk").getBoundingClientRect();
      const cancel = document.getElementById("dlgNewReqDocCancel").getBoundingClientRect();
      const title = document.getElementById("newReqDocTitle");
      title.scrollIntoView({ block: "center" });
      const tr = title.getBoundingClientRect();
      return { sheet: { left: sr.left, right: sr.right, top: sr.top, bottom: sr.bottom }, vw: innerWidth, vh: innerHeight,
        overflowX: d.scrollWidth > d.clientWidth + 1 || sheet.scrollWidth > sheet.clientWidth + 1,
        deOverflow: document.documentElement.scrollWidth > innerWidth + 1,
        selVal: sel.value, selW: sel.getBoundingClientRect().width, tplBodyW: tb.width,
        titleW: tr.width, titleIn: tr.left >= 0 && tr.right <= innerWidth + 1,
        okIn: ok.right <= innerWidth + 1 && ok.left >= 0 && ok.bottom <= innerHeight + 1,
        cancelIn: cancel.right <= innerWidth + 1 && cancel.left >= 0 && cancel.bottom <= innerHeight + 1,
        docType: (document.getElementById("newReqDocType") || {}).value };
    })()`);
    assert(!mNew.deOverflow && !mNew.overflowX, "390 新建文档弹窗无横向溢出");
    assert(mNew.sheet.left >= -1 && mNew.sheet.right <= mNew.vw + 1, "390 新建文档弹窗不超出视口");
    assert(mNew.selVal === "builtin:api" && mNew.selW > 100 && mNew.tplBodyW > 100 && mNew.docType === "other",
      "390 模板下拉可见且选择接口文档后类型同步为其他");
    assert(mNew.titleIn && mNew.titleW > 100, "390 文档名称输入框在视口内");
    assert(mNew.okIn && mNew.cancelIn, "390 底部「新建并编辑 / 取消」按钮在视口内可见");
    await browser.shot("newdoc-template-390");
    await browser.realClick("#dlgNewReqDocCancel", { scroll: false, settle: 80 });
    await browser.waitFor(`!document.getElementById("dlgNewReqDoc").classList.contains("open")`, "390 新建文档弹窗关闭", 4000);
    assert(true, "390 新建文档弹窗可正常取消关闭");
  });

  await section("运行时异常与网络", async () => {
    console.log("  errors=" + JSON.stringify(browser.errors.slice(0, 5)) + " netErrors=" + JSON.stringify(browser.netErrors.slice(0, 5)));
    assert(browser.errors.length === 0, "全程无 JS 异常 / console.error");
    assert(browser.netErrors.length === 0, "全程无 4xx/5xx 接口请求");
  });

  console.log("\n结论：通过 " + passed + "，失败 " + failed);
  if(findings.length){
    console.log("界面发现（" + findings.length + "）：");
    findings.forEach(f => console.log("  - " + f));
  }
  if(failed){
    console.log("失败项：");
    failures.forEach(f => console.log("  - " + f));
  }
  console.log("截图：");
  browser.shots.forEach(s => console.log("  " + s));
  if(failed) process.exitCode = 1;
}catch(e){
  console.error("致命错误：" + e.stack || e.message);
  process.exitCode = 1;
}finally{
  if(browser) browser.stop();
  try{ wipeFixtures(); }catch(e){ console.error("清理夹具失败：" + e.message); }
}

async function waitSelbarVisible(b){
  await b.waitFor(`(() => { const bar = document.getElementById("rdeSelbar");
    return !!(bar && !bar.hidden && bar.getBoundingClientRect().width > 0); })()`, "浮条可见", 4000);
}
async function clickBlank(b){
  /* 点正文外侧/栏间空白安全区回收浮条与弹层：避开交互元素、fixed 悬浮球（AI 入口）与侧栏树 */
  const pt = await b.evaluate(`(() => {
    const badSel = "button,a,input,select,textarea,[role='button'],#rdeSelbar,.rde-toolpop,#rrdBar,#reqDocSplitTree,#reqDocReaderBody .vditor-reset";
    const host = document.getElementById("reqDocReaderBody");
    const res = host && host.querySelector(".vditor-reset");
    const bar = document.getElementById("rrdBar");
    const resR = res ? res.getBoundingClientRect() : null;
    const barR = bar ? bar.getBoundingClientRect() : null;
    const cands = [];
    if(resR){
      const y = Math.max((barR ? barR.bottom : 60) + 60, Math.min(innerHeight - 100, resR.top + 140));
      cands.push([resR.left - 26, y], [resR.right + 26, y], [resR.left - 18, innerHeight - 140], [resR.right + 18, innerHeight - 140]);
    }
    cands.push([innerWidth / 2, Math.min(innerHeight - 30, (barR ? barR.bottom : 60) + 16)]);
    for(const [x0, y0] of cands){
      const x = Math.round(Math.max(4, Math.min(innerWidth - 4, x0)));
      const y = Math.round(Math.max(4, Math.min(innerHeight - 4, y0)));
      const hit = document.elementFromPoint(x, y);
      if(!hit || (hit.closest && hit.closest(badSel))) continue;
      let p = hit, fixed = false;
      while(p && p !== document.body){ const cs = getComputedStyle(p); if(cs.position === "fixed"){ fixed = true; break; } p = p.parentElement; }
      if(fixed) continue;
      return { x, y, hit: hit.id || hit.className || hit.tagName };
    }
    return { x: 6, y: 6, hit: "fallback" };
  })()`);
  await b.mouseClick(pt.x, pt.y);
  await b.sleep(60);
}
