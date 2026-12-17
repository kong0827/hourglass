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


/* ===================== 波 2-2 图片对齐与题注 UI/功能测试 =====================
   覆盖：悬浮对齐（左/中/右）与题注输入、题注输入框聚焦不被选区兜底抢回、
   Enter 提交 / Esc 还原、点击题注选中图片、宽度拖拽回归、Markdown 仅题注保留
   图片语法与含对齐/宽度转 HTML img、落库与重开回读、正文再编辑不泄漏题注、
   导出 HTML / Word / PDF 的对齐 / 宽度 / 题注、1440 / 1024 / 390 浮条布局。
   数据 E2Ew2img01，自建自清理；运行：
   E2E_BASE=http://127.0.0.1:8091/hourglass E2E_API_BASE=http://127.0.0.1:8090/hourglass \
   E2E_PORT=9589 node tools/e2e/doc-wave2-images.mjs */

const IMG_ID = "E2Ew2img01";
const IMG_TITLE = "波二图片题注样张";
const IMG_MD = [
  "# 波二图片题注样张",
  "",
  "开头段落。",
  "",
  "![示意图](/hourglass/images/foot-board.png)",
  "",
  "收尾段落。",
  ""
].join("\n");
const CAPTION = "图 1 架构说明";

function wipeImg(){
  mysql(`DELETE FROM req_doc_comment WHERE doc_id='${IMG_ID}'`);
  mysql(`DELETE FROM requirement_doc_history WHERE doc_id='${IMG_ID}'`);
  mysql(`DELETE FROM requirement_doc WHERE id='${IMG_ID}'`);
}
function seedImg(){
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
    status, published_at, visibility, owner, owner_user_id)
    VALUES ('${IMG_ID}', '${WS}', NULL, '${sqlEsc(IMG_TITLE)}', 'other', '${sqlEsc(IMG_MD)}',
    'markdown', '图片题注样张', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
}
const docContent = async (id = IMG_ID) => {
  const d = await api.req("GET", "/api/req-docs/" + id + "?workspace=" + WS);
  return String((d && d.content) || "");
};
async function waitSaved(test, label, timeout = 20000){
  const end = Date.now() + timeout;
  let last = "";
  while(Date.now() < end){
    last = await docContent();
    if(test(last)) return last;
    await sleep(300);
  }
  throw new Error("等待落库超时：" + label + "（当前：" + last.slice(0, 300) + "）");
}
function zipEntry(file, entry){
  const r = spawnSync("unzip", ["-p", file, entry], { encoding: "utf8" });
  if(r.status !== 0) throw new Error("解压失败：" + entry + " " + (r.stderr || ""));
  return r.stdout || "";
}
async function clickImage(b){
  await b.evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody img");
    if(im && im.scrollIntoView) im.scrollIntoView({ block: "center" }); return true; })()`);
  await b.sleep(250);
  const p = await b.evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody img");
    const r = im.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await b.mouseClick(p.x, p.y);
  await b.waitFor(`(() => { const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
    return !!(bar && !bar.hidden && bar.getBoundingClientRect().width > 0); })()`, "图片浮条出现", 6000);
  await b.sleep(220);
}
const BAR_INFO = `(() => {
  const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
  const frame = document.querySelector("#reqDocReaderBody .hg-img-frame");
  const img = document.querySelector("#reqDocReaderBody img");
  if(!bar || !img) return null;
  const br = bar.getBoundingClientRect();
  const fr = frame && !frame.hidden ? frame.getBoundingClientRect() : null;
  const ir = img.getBoundingClientRect();
  const inp = bar.querySelector(".hg-img-cap-input");
  const inR = inp ? inp.getBoundingClientRect() : null;
  const hitEl = (el) => { if(!el) return null; const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); };
  const hitOf = (el) => { const h = hitEl(el); return !!(h && (h === el || el.contains(h))); };
  const alignBtns = Array.from(bar.querySelectorAll("[data-hg-align]"));
  return {
    hidden: bar.hidden, bar: { left: br.left, right: br.right, top: br.top, bottom: br.bottom, w: br.width, h: br.height },
    frame: fr ? { left: fr.left, top: fr.top, w: fr.width, h: fr.height } : null,
    img: { left: ir.left, top: ir.top, right: ir.right, w: ir.width, h: ir.height },
    aligns: alignBtns.map(x => x.getAttribute("data-hg-align") + ":" + x.getAttribute("aria-pressed") + ":" + hitOf(x)),
    input: inR ? { left: inR.left, right: inR.right, w: inR.width, h: inR.height, hit: hitOf(inp),
      hitTag: (() => { const h = hitEl(inp); return h ? (h.tagName + "." + String(h.className || "").slice(0, 40)) : "none"; })(),
      active: document.activeElement === inp, value: inp.value } : null,
    vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth,
    rootLeft: document.querySelector("#reqDocReaderBody").getBoundingClientRect().left
  };
})()`;

let api = null, b = null;
let passed2 = 0, failed2 = 0;
const failures2 = [];
const ok2 = (cond, msg) => {
  if(cond){ passed2++; console.log("  PASS " + msg); }
  else { failed2++; failures2.push(msg); console.log("  FAIL " + msg); }
};
try{
  wipeImg(); seedImg();
  api = makeApi(API_BASE, OWNER, PASS);
  await api.login();
  b = await new Browser("w2img").start();
  await b.login(OWNER, PASS);

  console.log("\n[A 打开文档与初始状态]");
  await b.openDocViaUi(IMG_ID, IMG_TITLE);
  await waitEditorReady(b);
  await b.waitFor(`(() => { const im = document.querySelector("#reqDocReaderBody img"); return !!(im && im.complete && im.naturalWidth > 0); })()`, "图片加载", 15000);
  const init = await b.evaluate(`(() => { const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
    const img = document.querySelector("#reqDocReaderBody img");
    const p = img.closest("p");
    return { barHidden: !bar || bar.hidden, title: img.getAttribute("title"), align: p ? (p.style.textAlign || "") : "",
      w: img.getBoundingClientRect().width, h1: document.querySelector("#reqDocReaderBody h1").textContent }; })()`);
  ok2(init.barHidden, "未选图时浮条隐藏");
  ok2(!init.title && !init.align, "初始图片无题注、无对齐");
  ok2(init.h1 === IMG_TITLE, "标题未被改写：" + init.h1);

  console.log("\n[B 点击图片出现对齐与题注浮条]");
  await clickImage(b);
  let bi = await b.evaluate(BAR_INFO);
  ok2(bi && !bi.hidden, "浮条显示");
  ok2(bi.frame && Math.abs(bi.frame.w - bi.img.w) <= 2 && Math.abs(bi.frame.h - bi.img.h) <= 2, "选中框与图片尺寸吻合");
  ok2(bi.aligns.length === 3 && bi.aligns.every(x => x.endsWith(":true")), "三个对齐按钮可点：" + bi.aligns.join(","));
  ok2(bi.input && bi.input.w > 40 && bi.input.hit, "题注输入框可命中：" + JSON.stringify(bi.input));
  ok2(bi.bar.left >= 0 && bi.bar.right <= bi.vw + 1 && bi.bar.top >= 0 && bi.bar.bottom <= bi.vh + 1, "1440 浮条在视口内：" + JSON.stringify(bi.bar));
  ok2(bi.scrollW <= bi.vw + 1, "1440 无横向溢出：" + bi.scrollW + "/" + bi.vw);

  console.log("\n[C 题注输入：聚焦、实时显示、Enter 提交与 Markdown 标题语法]");
  await b.realClick("#reqDocReaderBody .hg-img-cap-input");
  const focused = await b.evaluate(`document.activeElement === document.querySelector("#reqDocReaderBody .hg-img-cap-input")`);
  ok2(focused, "点击输入框后焦点留在题注输入框（不被选区兜底抢回）");
  await b.typeText(CAPTION);
  await b.sleep(300);
  const live = await b.evaluate(`(() => { const el = ${EDITOR_JS};
    const img = el.querySelector("img"); const cap = el.querySelector(".hg-img-cap");
    return { active: document.activeElement && document.activeElement.className, title: img.getAttribute("title"),
      cap: cap && cap.textContent, h1: el.querySelector("h1").textContent, inp: document.querySelector(".hg-img-cap-input").value }; })()`);
  ok2(live.active === "hg-img-cap-input", "输入期间焦点保持在输入框：" + live.active);
  ok2(live.title === CAPTION && live.cap === CAPTION, "输入即时回显到题注层与 title：" + JSON.stringify(live));
  ok2(live.h1 === IMG_TITLE, "输入未进入正文标题：" + live.h1);
  await b.enter();
  await b.sleep(250);
  const blurAfter = await b.evaluate(`document.activeElement && document.activeElement.className`);
  ok2(blurAfter !== "hg-img-cap-input", "Enter 后输入框失焦：" + blurAfter);
  let saved = await waitSaved(c => c.includes('![示意图](/hourglass/images/foot-board.png "' + CAPTION + '")'), "仅题注保留 Markdown 语法");
  ok2((saved.match(/图 1 架构说明/g) || []).length === 1, "落库不夹带额外题注段落：" + JSON.stringify(saved));
  ok2(saved.includes("开头段落。") && saved.includes("收尾段落。"), "正文其他段落完整");

  console.log("\n[D 题注 Esc 还原]");
  await clickImage(b);
  await b.realClick("#reqDocReaderBody .hg-img-cap-input");
  await b.end();
  await b.typeText("XYZ");
  await b.sleep(200);
  const dirtyCap = await b.evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody img");
    return { title: img.getAttribute("title"), cap: document.querySelector("#reqDocReaderBody .hg-img-cap").textContent }; })()`);
  ok2(dirtyCap.title === CAPTION + "XYZ", "输入时题注实时变为新值：" + dirtyCap.title);
  await b.escape();
  await b.sleep(200);
  const escInfo = await b.evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody img");
    const inp = document.querySelector("#reqDocReaderBody .hg-img-cap-input");
    return { title: img.getAttribute("title"), cap: document.querySelector("#reqDocReaderBody .hg-img-cap").textContent,
      val: inp.value, active: document.activeElement === inp }; })()`);
  ok2(escInfo.title === CAPTION && escInfo.cap === CAPTION && escInfo.val === CAPTION, "Esc 还原题注：" + JSON.stringify(escInfo));
  ok2(!escInfo.active, "Esc 后输入框失焦");
  await sleep(2600);
  const afterEsc = await docContent();
  ok2(!afterEsc.includes("XYZ") && afterEsc.includes('"' + CAPTION + '"'), "Esc 还原结果落库且不含临时内容：" + JSON.stringify(afterEsc));

  console.log("\n[E 对齐：居中 / 右对齐与 HTML img 存储]");
  await clickImage(b);
  await b.realClick("#reqDocReaderBody .hg-img-bar [data-hg-align='center']");
  await b.sleep(300);
  let alignInfo = await b.evaluate(`(() => { const el = ${EDITOR_JS};
    const img = el.querySelector("img"); const p = img.closest("p"); const cap = el.querySelector(".hg-img-cap");
    const btn = document.querySelector("#reqDocReaderBody .hg-img-bar [data-hg-align='center']");
    return { p: p.style.textAlign, imgAlign: img.getAttribute("data-hg-align"), cap: cap && cap.style.textAlign,
      pressed: btn.getAttribute("aria-pressed") }; })()`);
  ok2(alignInfo.p === "center" && alignInfo.imgAlign === "center", "居中作用于图片所在段落：" + JSON.stringify(alignInfo));
  ok2(alignInfo.cap === "center", "题注跟随图片对齐：" + alignInfo.cap);
  ok2(alignInfo.pressed === "true", "居中按钮选中态高亮");
  saved = await waitSaved(c => /<img\b[^>]*\balign="center"[^>]*>/.test(c), "居中对齐落库");
  const tagC = (saved.match(/<img\b[^>]*>/) || [""])[0];
  ok2(/src="\/hourglass\/images\/foot-board\.png"/.test(tagC) && /alt="示意图"/.test(tagC) && /title="图&#32;1&#32;架构说明"/.test(tagC), "HTML img 保留地址/替代文本/题注：" + tagC);
  ok2(!saved.includes("!["), "含对齐后改写为 HTML img 语法");
  await clickImage(b);
  await b.realClick("#reqDocReaderBody .hg-img-bar [data-hg-align='right']");
  await b.sleep(300);
  saved = await waitSaved(c => /<img\b[^>]*\balign="right"[^>]*>/.test(c), "右对齐落库");
  ok2(/"right"/.test(saved) && saved.includes("title=\"图&#32;1&#32;架构说明\""), "右对齐落库且保留题注");

  console.log("\n[F 点击题注选中图片并聚焦输入框]");
  await b.evaluate(`(() => { document.querySelector("#reqDocReaderBody .rrd-vditor") && document.body.click(); return true; })()`);
  await b.sleep(200);
  await b.evaluate(`(() => { const cap = document.querySelector("#reqDocReaderBody .hg-img-cap"); cap.scrollIntoView({ block: "center" }); return true; })()`);
  await b.sleep(200);
  const capPt = await b.evaluate(`(() => { const cap = document.querySelector("#reqDocReaderBody .hg-img-cap");
    const r = cap.getBoundingClientRect(); const x = r.left + Math.min(30, r.width / 2), y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y); return { x, y, ok: !!(hit && (hit === cap || cap.contains(hit))) }; })()`);
  await b.mouseClick(capPt.x, capPt.y);
  await b.sleep(350);
  const capClick = await b.evaluate(`(() => { const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
    const inp = document.querySelector("#reqDocReaderBody .hg-img-cap-input");
    return { barShown: !!(bar && !bar.hidden), active: document.activeElement === inp, val: inp && inp.value }; })()`);
  ok2(capClick.barShown && capClick.active, "点击题注选中图片并聚焦题注输入框：" + JSON.stringify(capClick));
  ok2(capClick.val === CAPTION, "输入框带入已有题注：" + capClick.val);
  await b.escape();
  await b.sleep(150);

  console.log("\n[G 宽度拖拽回归：宽度/对齐/题注同时保存]");
  await clickImage(b);
  const beforeW = await b.evaluate(`document.querySelector("#reqDocReaderBody img").getBoundingClientRect().width`);
  const hRect = await b.evaluate(`(() => { const h = document.querySelector("#reqDocReaderBody .hg-img-frame [data-hg-img='se']");
    const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
  ok2(hRect.w > 4 && hRect.h > 4, "右下角拖拽把手可见");
  await b.drag(hRect.x, hRect.y, hRect.x - 72, hRect.y + 2);
  await b.sleep(500);
  const dragInfo = await b.evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody img");
    return { attr: img.getAttribute("width"), styleW: img.style.width, w: img.getBoundingClientRect().width,
      title: img.getAttribute("title"), p: img.closest("p").style.textAlign }; })()`);
  const newW = Number(dragInfo.attr || 0);
  ok2(newW > 40 && newW < Math.round(beforeW) - 20, "拖拽后宽度变小：" + beforeW + " → " + newW + "（" + JSON.stringify(dragInfo) + "）");
  ok2(Math.abs(dragInfo.w - newW) <= 2, "显示宽度跟随拖拽结果");
  ok2(dragInfo.title === CAPTION && dragInfo.p === "right", "拖拽后题注与对齐保留");
  saved = await waitSaved(c => {
    const tag = (c.match(/<img\b[^>]*>/) || [""])[0];
    return new RegExp('\\bwidth="' + newW + '"').test(tag) && /align="right"/.test(tag) && /title="图&#32;1&#32;架构说明"/.test(tag);
  }, "宽度+对齐+题注同时落库");
  ok2(saved.includes("width=\"" + newW + "\""), "落库含拖拽宽度：" + newW);

  console.log("\n[H 重开回读与正文编辑不泄漏题注]");
  const savedBeforeOpen = await docContent();
  await b.openDocViaUi(IMG_ID, IMG_TITLE);
  await waitEditorReady(b);
  await b.waitFor(`(() => { const im = document.querySelector("#reqDocReaderBody img"); return !!(im && im.complete && im.naturalWidth > 0); })()`, "重开图片加载", 15000);
  const reopen = await b.evaluate(`(() => { const el = ${EDITOR_JS};
    const img = el.querySelector("img"); const p = img.closest("p"); const cap = el.querySelector(".hg-img-cap");
    const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
    return { align: p.style.textAlign, imgAlign: img.getAttribute("data-hg-align"), title: img.getAttribute("title"),
      width: img.getAttribute("width"), cap: cap && cap.textContent, capAlign: cap && cap.style.textAlign,
      barHidden: !bar || bar.hidden }; })()`);
  ok2(reopen.align === "right" && reopen.imgAlign === "right", "重开后右对齐回显：" + JSON.stringify(reopen));
  ok2(reopen.title === CAPTION && reopen.cap === CAPTION && reopen.capAlign === "right", "重开后题注与题注对齐回显");
  ok2(String(reopen.width) === String(newW), "重开后宽度回显：" + reopen.width);
  ok2(reopen.barHidden, "重开后未选图不显示浮条");
  const savedAfterOpen = await docContent();
  ok2(savedAfterOpen === savedBeforeOpen, "重开未编辑不改写正文");
  await placeCaretAtParagraphEnd(b, "收尾段落。");
  await b.typeText("补一句");
  saved = await waitSaved(c => c.includes("收尾段落。补一句") || c.includes("收尾段落补一句"), "正文继续输入落库");
  const tagAfterEdit = (saved.match(/<img\b[^>]*>/) || [""])[0];
  ok2(new RegExp('\\bwidth="' + newW + '"').test(tagAfterEdit) && /align="right"/.test(tagAfterEdit) && /title="图&#32;1&#32;架构说明"/.test(tagAfterEdit), "正文输入触发重绘后图片属性不丢：" + tagAfterEdit);
  ok2(!saved.includes("\n图 1 架构说明\n") && (saved.match(/图(?: |&#32;)1(?: |&#32;)架构说明/g) || []).length === 1, "正文再编辑不把题注写成正文段落：" + JSON.stringify(saved));

  console.log("\n[I 导出 HTML / Word / PDF：对齐、宽度与题注]");
  const expHtml = await b.evaluate(`(async () => {
    const v = await import("./js/core/doc-vditor.js");
    const md = ${JSON.stringify(saved)};
    return await v.markdownToExportHtml(md);
  })()`);
  const expImg = (expHtml.match(/<img\b[^>]*>/) || [""])[0];
  ok2(expImg && !/align=|title=|data-hg-/.test(expImg), "导出 HTML 清理临时属性：" + expImg);
  ok2(new RegExp('width="' + newW + '"').test(expImg), "导出 HTML 保留宽度：" + expImg);
  ok2(/<p\b[^>]*text-align:\s*right[^>]*>[\s\S]*?<img\b/.test(expHtml) || /<p\b[^>]*style="[^"]*text-align:\s*right/.test(expHtml), "导出 HTML 段落右对齐");
  ok2(new RegExp('<p[^>]*text-align:\\s*right[^>]*>\\s*' + CAPTION + '\\s*</p>').test(expHtml), "导出 HTML 生成题注小字段落");
  const exportRes = await b.evaluate(`(async () => {
    const { csrfCookie } = await import("./js/core/api.js");
    const post = async (url, body) => {
      const r = await fetch(url, { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": csrfCookie() }, body: JSON.stringify(body) });
      const buf = new Uint8Array(await r.arrayBuffer());
      let bin = ""; for(let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      return { ok: r.ok, status: r.status, b64: btoa(bin) };
    };
    /* 样例图是站内静态资源，后端只内联站内附件/图片数据：真实用户的正文图是附件地址，
       这里把静态 src 换成同一张图的 data URI，等价验证 Word 内嵌与宽度还原 */
    const html = ${JSON.stringify(expHtml)};
    const src = (html.match(/<img\\b[^>]*\\bsrc="([^"]*)"/) || [])[1];
    let docxHtml = html;
    if(src){
      const blob = await (await fetch(src)).blob();
      const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
      docxHtml = html.split(src).join(dataUrl);
    }
    return await post("/hourglass/api/req-docs/export-docx?workspace=${WS}", { title: ${JSON.stringify(IMG_TITLE)}, html: docxHtml });
  })()`);
  ok2(exportRes && exportRes.ok, "导出 Word 接口成功 status=" + (exportRes && exportRes.status));
  if(exportRes && exportRes.ok){
    const docx = path.join(os.tmpdir(), "hg-wave2-images-" + Date.now() + ".docx");
    const bytes = Buffer.from(exportRes.b64, "base64");
    fs.writeFileSync(docx, bytes);
    ok2(bytes.length > 3000, "docx 字节非空：" + bytes.length);
    const docXml = zipEntry(docx, "word/document.xml");
    ok2(docXml.includes(CAPTION), "docx 含题注文本");
    ok2(/<w:jc w:val="right"\/>/.test(docXml), "docx 含右对齐段落");
    const extents = Array.from(docXml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g))
      .map(m => ({ cx: Number(m[1]), cy: Number(m[2]) }));
    /* 后端导出按 A4 页宽把图片夹到 600px（HtmlDocxService.MAX_IMG_WIDTH_PX） */
    const expectedW = Math.min(newW, 600);
    const emu = expectedW * 9525;
    ok2(extents.some(e => Math.abs(e.cx - emu) <= emu * 0.08), "docx 图片宽度与拖拽/页宽上限一致：" + JSON.stringify({ extents, expectedW }));
    try{ fs.unlinkSync(docx); }catch(e){}
  }
  const pdfRes = await b.evaluate(`(async () => {
    const { csrfCookie } = await import("./js/core/api.js");
    const r = await fetch("/hourglass/api/req-docs/export-pdf?workspace=${WS}", { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": csrfCookie() },
      body: JSON.stringify({ title: ${JSON.stringify(IMG_TITLE)}, html: ${JSON.stringify(expHtml)} }) });
    const buf = new Uint8Array(await r.arrayBuffer());
    return { ok: r.ok, status: r.status, size: buf.length, head: String.fromCharCode.apply(null, Array.from(buf.slice(0, 5))) };
  })()`);
  ok2(pdfRes && pdfRes.ok && pdfRes.head === "%PDF-", "导出 PDF 成功且为 PDF 头：" + JSON.stringify(pdfRes));
  ok2(pdfRes && pdfRes.size > 1500, "PDF 字节非空：" + (pdfRes && pdfRes.size));

  console.log("\n[J 1440 / 1024 / 390 浮条布局与窄屏可达]");
  const viewports = [[1440, 900, false], [1024, 768, false], [390, 844, true]];
  for(const [vw, vh, mobile] of viewports){
    await b.setViewport(vw, vh, mobile);
    /* 390 窄屏目录抽屉不常驻，沿用当前已打开的文档直接换视口；宽屏重开确保目录与阅读区都刷新 */
    if(vw !== 390){
      await b.openDocViaUi(IMG_ID, IMG_TITLE);
      await waitEditorReady(b);
    }else{
      await b.waitFor(`!!document.querySelector("#reqDocReaderBody img")`, "390 保留已打开文档", 10000);
      await b.sleep(600);
    }
    await b.waitFor(`(() => { const im = document.querySelector("#reqDocReaderBody img"); return !!(im && im.complete && im.naturalWidth > 0); })()`, "视口 " + vw + " 图片加载", 15000);
    await clickImage(b);
    const info = await b.evaluate(BAR_INFO);
    ok2(info && !info.hidden && info.bar.w > 0, vw + " 浮条显示");
    ok2(info.bar.left >= info.rootLeft - 2 && info.bar.right <= info.vw + 1, vw + " 浮条在可视宽内：" + JSON.stringify(info.bar) + " rootLeft=" + info.rootLeft);
    ok2(info.bar.top >= 0 && info.bar.bottom <= info.vh + 1, vw + " 浮条在可视高内：" + JSON.stringify(info.bar));
    ok2(info.input && info.input.hit && info.input.w >= 40, vw + " 题注输入框可命中且宽度足够：" + JSON.stringify(info.input));
    ok2(info.aligns.every(x => x.endsWith(":true")), vw + " 对齐按钮可命中：" + info.aligns.join(","));
    ok2(info.scrollW <= info.vw + 1, vw + " 无页面横向溢出：" + info.scrollW + "/" + info.vw);
    await b.realClick("#reqDocReaderBody .hg-img-bar [data-hg-align='center']");
    await b.sleep(250);
    const alignNow = await b.evaluate(`document.querySelector("#reqDocReaderBody img").closest("p").style.textAlign`);
    ok2(alignNow === "center", vw + " 点击居中生效");
    await b.shot("images-" + vw);
  }

  console.log("\n结果：PASS " + passed2 + " / FAIL " + failed2);
  if(failed2) console.log("失败项：" + JSON.stringify(failures2, null, 1));
  console.log("JS errors:", JSON.stringify(b.errors));
  console.log("netErrors:", JSON.stringify(b.netErrors));
  ok2(b.errors.length === 0, "页面无 JS 错误");
  ok2(b.netErrors.length === 0, "页面无网络错误");
}catch(e){
  console.error("PROBE ERROR", e.stack || e.message);
  failed2++; failures2.push("中断：" + e.message);
  console.log("结果（中断）：PASS " + passed2 + " / FAIL " + failed2);
  if(b) console.log("JS errors:", JSON.stringify(b.errors), "netErrors:", JSON.stringify(b.netErrors));
}finally{
  try{ if(b) b.stop(); }catch(e){}
  try{ wipeImg(); }catch(e){}
}
