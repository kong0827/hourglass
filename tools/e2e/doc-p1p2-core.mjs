/* P1/P2 文档优化回归探针（隔离栈 8091/8090，E2Ews01）
   A 存量文档与懒加载：Markdown(live)/HTML/Univer/Sheet；新 Markdown 不加载 Univer 与表格模块
   B 编辑占用租约：申请/占用横幅/接管/切文档释放/SSE 他人修改提示（脏与干净）
   C 文档级角色：comment 角色可评论不可改正文；view 角色只读不可评论；锚点回补给编辑角色
   运行前需 8091 预览 + 8090 后端在线；脚本自建并清理自己的文档/用户/评论。 */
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
const U2 = "e2eu2";
const U2_ID = "Ue2eu01";
const MD_ID = "E2Ep1md01";
const MD_TITLE = "E2Ep1 Markdown 样张";
const HTML_ID = "E2Ep1html01";
const HTML_TITLE = "E2Ep1 富文样张";
const SHEET_ID = "E2Ep1sheet01";
const SHEET_TITLE = "E2Ep1 表格样张";
const ROLE_C_ID = "E2Ep1rolec01";
const ROLE_C_TITLE = "E2Ep1 角色-可评论";
const ROLE_V_ID = "E2Ep1rolev01";
const ROLE_V_TITLE = "E2Ep1 角色-仅查看";
const UNIVER_ID = "Dmxlkzelyeb61fjpo";
const CMT_ID = "E2Ep1cmt01";
const QUOTE_TEXT = "连续错误 5 次锁定 10 分钟";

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
    const res = await req("POST", "/api/auth/login",
      "username=" + encodeURIComponent(user) + "&password=" + encodeURIComponent(pass),
      { form: true, label: "登录 " + user });
    return res;
  }
  return { req, login, cookieHeader };
}

const commentsMd = [
  "# 历史样张标题",
  "",
  "开篇段落，用来验证正文渲染与评论锚点。",
  "",
  "## 小标题",
  "",
  "- 列表一",
  "- 列表二",
  "  - 嵌套项",
  "- [ ] 待办一",
  "- [x] 待办二",
  "",
  "```js",
  "const x = 1;",
  "```",
  "",
  "| 名称 | 状态 |",
  "| --- | --- |",
  "| 登录 | 完成 |",
  "",
  "> 引用块内容",
  "",
  "网关超时 3 秒返回 504，连续错误 5 次锁定 10 分钟。",
  ""
].join("\n");

const htmlContent = [
  "<h1>富文标题</h1>",
  "<p><span style=\"color:#c0362c\">红色文字</span> 与 <span style=\"background-color:#fff3b0\">黄色底纹</span> 与 <strong>加粗</strong></p>",
  "<table><tbody><tr><td>字段</td><td>说明</td></tr></tbody></table>",
  "<p><img src=\"/hourglass/images/foot-board.png\" alt=\"示意图\"></p>"
].join("");

const sheetSnap = {
  id: "wb-e2ep1", sheetOrder: ["s1"], name: "工作簿", appVersion: "1.3.0", locale: "zhCN", styles: {},
  sheets: {
    s1: {
      id: "s1", name: "Sheet1", rowCount: 30, columnCount: 8, defaultRowHeight: 24, defaultColumnWidth: 88,
      cellData: {
        "0": { "0": { v: "季度收入" }, "1": { v: "金额" } },
        "1": { "0": { v: "Q1" }, "1": { v: 1200 } },
        "2": { "0": { v: "Q2" }, "1": { v: 1500 } }
      },
      tabColor: "", hidden: 0, zoomRatio: 1,
      freeze: { xSplit: 0, ySplit: 0, startRow: -1, startColumn: -1 },
      scrollTop: 0, scrollLeft: 0, mergeData: [], rowData: {}, columnData: {},
      showGridlines: 1, rowHeader: { width: 46, hidden: 0 }, columnHeader: { height: 20, hidden: 0 }, rightToLeft: 0
    }
  },
  resources: [],
  calculationSettings: { iterativeCalculation: false, maxIterations: 100, maxChange: 0.001 }
};

const DOC_IDS = [MD_ID, HTML_ID, SHEET_ID, ROLE_C_ID, ROLE_V_ID];
const CMT_IDS = [CMT_ID, "E2Ep1cmtC01"];

function wipeFixtures(){
  for(const id of DOC_IDS){
    mysql(`DELETE FROM req_doc_comment WHERE doc_id='${id}'`);
    mysql(`DELETE FROM requirement_doc_history WHERE doc_id='${id}'`);
    mysql(`DELETE FROM work_activity WHERE entity_id='${id}'`);
    mysql(`DELETE FROM doc_visibility_member WHERE doc_id='${id}'`);
    mysql(`DELETE FROM requirement_doc WHERE id='${id}'`);
  }
  for(const id of CMT_IDS){
    mysql(`DELETE FROM work_activity WHERE entity_id='${id}'`);
  }
  mysql(`DELETE FROM workspace_member WHERE workspace_id='${WS}' AND user_id='${U2_ID}'`);
  mysql(`DELETE FROM app_user WHERE id='${U2_ID}'`);
}

function seedFixtures(){
  mysql(`INSERT INTO app_user (id, username, password_hash, display_name, role, disabled, session_version,
      work_start_hour, work_end_hour, work_max_hours, ai_enabled, last_workspace_id)
      SELECT '${U2_ID}', '${U2}', password_hash, 'E2E 协作者', 'user', 0, 1, 9, 18, 8, 1, '${WS}'
      FROM app_user WHERE username='${OWNER}'`);
  mysql(`INSERT INTO workspace_member (workspace_id, user_id, role, project_access_mode)
      VALUES ('${WS}', '${U2_ID}', 'member', 'all')`);

  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${MD_ID}', '${WS}', NULL, '${sqlEsc(MD_TITLE)}', 'requirement', '${sqlEsc(commentsMd)}', 'markdown',
      'P1P2 回归样张', 'active', NOW(), 'team', '${OWNER}', '${OWNER_ID}')`);
  mysql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
      VALUES ('${CMT_ID}', '${WS}', '${MD_ID}', '${OWNER_ID}', '旧评论：锁定 10 分钟是否够用？',
      '${sqlEsc(QUOTE_TEXT)}', NOW() - INTERVAL 10 MINUTE)`);

  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${HTML_ID}', '${WS}', NULL, '${sqlEsc(HTML_TITLE)}', 'other', '${sqlEsc(htmlContent)}', 'html',
      'P1P2 富文样张', 'active', NOW(), 'team', '${OWNER}', '${OWNER_ID}')`);

  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, sheet_content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${SHEET_ID}', '${WS}', NULL, '${sqlEsc(SHEET_TITLE)}', 'other', '${sqlEsc(JSON.stringify(sheetSnap))}', 'sheet',
      'P1P2 表格样张', 'active', NOW(), 'team', '${OWNER}', '${OWNER_ID}')`);

  for(const [id, title, role] of [[ROLE_C_ID, ROLE_C_TITLE, "comment"], [ROLE_V_ID, ROLE_V_TITLE, "view"]]){
    mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
        status, published_at, visibility, owner, owner_user_id)
        VALUES ('${id}', '${WS}', NULL, '${sqlEsc(title)}', 'other', '${sqlEsc("# " + title + "\\n\\n正文段落，含 ${QUOTE_TEXT}。")}',
        'markdown', 'P1P2 角色样张', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
    mysql(`INSERT INTO doc_visibility_member (doc_id, user_id, workspace_id, role)
        VALUES ('${id}', '${OWNER_ID}', '${WS}', 'edit'), ('${id}', '${U2_ID}', '${WS}', '${role}')`);
  }
  mysql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
      VALUES ('E2Ep1cmtC01', '${WS}', '${ROLE_C_ID}', '${OWNER_ID}', '角色样张旧评论', '${sqlEsc(QUOTE_TEXT)}', NOW())`);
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
    this.port = Number(process.env.E2E_PORT || 9488) + (Browser.seq++);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-p1p2-" + name + "-"));
    this.proc = spawn(findChrome(), [
      "--headless=new", "--remote-debugging-port=" + this.port, "--user-data-dir=" + this.tmp,
      "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
    ], { stdio: "ignore" });
    this.errors = [];
    this.netErrors = [];
    this.reqUrls = [];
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
    for(const d of ["Page", "Runtime", "Log", "Network"]) await this.send(`${d}.enable`, {}, this.sid);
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
      /* 存量 Univer 样张引用的历史附件在隔离环境无实体文件，属既有样例噪声 */
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1 &&
        String(r.url).indexOf("/api/attachments/Amxlkzg9rdrb4xr2l/") === -1) this.netErrors.push(r.status + " " + r.url);
    }else if(msg.method === "Network.requestWillBeSent"){
      const u = (msg.params.request || {}).url;
      if(u) this.reqUrls.push(u);
    }else if(msg.method === "Page.javascriptDialogOpening"){
      this.send("Page.handleJavaScriptDialog", { accept: true }, msg.sessionId).catch(() => {});
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      /* 存量 Univer 依赖自身插件版本提示（1.3.1 vs 1.3.0）与产品代码无关 */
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
      /* 新账号登录时默认工作空间尚不存在产生的 404 属环境预置噪声，切换后清掉 */
      this.netErrors.length = 0;
    }
    await this.evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded; })`, "应用初始化", 25000)
      .catch(async e => {
        const st = await this.evaluate(`import("./js/core/state.js").then(s => ({u:!!s.rt.currentUser, ws:s.rt.currentWs && s.rt.currentWs.id, loaded:s.rt.reqsLoaded, loading:s.rt.reqsLoading, err:s.rt.reqsError, path:location.pathname, view:document.body.dataset.view}))`).catch(() => null);
        console.log("  [login] 状态=" + JSON.stringify(st) + " from=" + curWs);
        throw e;
      });
    /* 等 SSE 建连，避免刚打开页面就发他人修改/租约事件收不到 */
    await this.sleep(900);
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
  }
  async openDoc(id, title){
    await this.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await this.waitFor(`(() => { const t = document.querySelector(".rrd-title-text");
      const i = document.getElementById("rrdLiveTitle");
      return (t && t.textContent === ${JSON.stringify(title)}) || (i && i.value === ${JSON.stringify(title)}); })()`, "打开文档 " + title, 25000);
    await this.waitFor(`!!document.getElementById("reqDocReaderBody")`, "正文容器");
    await this.sleep(600);
  }
  async resources(){
    const perf = await this.evaluate(`performance.getEntriesByType("resource").map(r => r.name)`);
    return perf.concat(this.reqUrls);
  }
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}
Browser.seq = 0;

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };

let browser = null;
try{
  wipeFixtures();
  seedFixtures();
  console.log("P1/P2 文档优化回归（核心）\n  前端：" + BASE + "\n  接口：" + API_BASE);

  const apiOwner = makeApi(API_BASE, OWNER, PASS);
  await apiOwner.login();
  const apiU2 = makeApi(API_BASE, U2, PASS);
  await apiU2.login();
  assert(true, "双账号 API 登录成功（e2eowner / e2eu2）");

  browser = await new Browser("core").start();
  await browser.login(OWNER, PASS);

  /* ==================== A 存量与懒加载 ==================== */
  console.log("\n[A] 存量文档与按需加载");
  await browser.openDoc(MD_ID, MD_TITLE);
  const liveInfo = await browser.evaluate(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    return {
      liveTitle: !!document.getElementById("rrdLiveTitle"),
      readTitle: !!document.querySelector(".rrd-title-text"),
      editable: !!b.querySelector('[contenteditable="true"]'),
      heading: !!b.querySelector("h1,h2"),
      tableRows: b.querySelectorAll("table tr").length,
      code: !!b.querySelector(".code-block pre, pre code"),
      taskBoxes: b.querySelectorAll('input[type="checkbox"]').length,
      bodyText: b.textContent.slice(0, 40)
    };
  })()`);
  console.log("  " + JSON.stringify(liveInfo));
  assert(liveInfo.liveTitle && liveInfo.editable, "新 Markdown 默认进入可编辑阅读面（Vditor live）");
  assert(liveInfo.heading && liveInfo.tableRows >= 2 && liveInfo.code, "Markdown 标题/表格/代码块渲染正常");
  assert(liveInfo.taskBoxes >= 2, "任务列表仍渲染复选框");
  const resMd = await browser.resources();
  const hasUniverVendor = resMd.some(u => /\/vendor\/univer\//.test(u));
  const hasUniverIO = resMd.some(u => /univer-doc-io\.js/.test(u));
  const hasSheetMod = resMd.some(u => /\/(sheet-editor|xlsx-fidelity|univer-doc-io)\.js/.test(u));
  const hasVditor = resMd.some(u => /vditor|Vditor/i.test(u));
  assert(hasVditor, "Markdown 阅读加载了 Vditor");
  assert(!hasUniverVendor && !hasUniverIO && !hasSheetMod,
    "新 Markdown 不加载 Univer vendor / univer-doc-io / 表格模块（vendor=" + hasUniverVendor + ", io=" + hasUniverIO + ", sheet=" + hasSheetMod + "）");
  const lease1 = await apiOwner.req("GET", "/api/req-docs/" + MD_ID + "/edit-lease?workspace=" + WS);
  assert(lease1.active && lease1.mine, "打开可编辑文档后自动持有编辑租约");
  await browser.shot("md-live");

  /* 存量评论高亮（live 用 CSS Highlight，不污染正文） */
  const hl = await browser.evaluate(`(() => {
    const body = document.getElementById("reqDocReaderBody");
    return { bodyText: body.innerText, hasMark: !!body.querySelector("mark.rrd-hl"),
      inlineMarks: body.querySelectorAll("mark").length };
  })()`);
  assert(/"|锁定/.test(hl.bodyText) && !hl.hasMark, "live 阅读不向正文注入 mark 标签（评论高亮走 CSS Highlight）");
  const leaseTxt = await browser.evaluate(`document.getElementById("reqDocReaderBody").innerText`);
  assert(leaseTxt.indexOf(QUOTE_TEXT) >= 0, "正文包含已评论引用的原文");

  /* 存量 HTML */
  await browser.openDoc(HTML_ID, HTML_TITLE);
  const htmlInfo = await browser.evaluate(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    const red = Array.from(b.querySelectorAll("span")).find(s => /c0362c/i.test(s.getAttribute("style") || ""));
    const hl = Array.from(b.querySelectorAll("span")).find(s => /fff3b0/i.test(s.getAttribute("style") || ""));
    return { readTitle: (document.querySelector(".rrd-title-text") || {}).textContent || "",
      liveTitle: !!document.getElementById("rrdLiveTitle"),
      redColor: red && getComputedStyle(red).color, hlBg: hl && getComputedStyle(hl).backgroundColor,
      rows: b.querySelectorAll("table tr").length, img: !!b.querySelector("img") };
  })()`);
  console.log("  " + JSON.stringify(htmlInfo));
  assert(htmlInfo.readTitle === HTML_TITLE && !htmlInfo.liveTitle, "存量 HTML 走只读阅读器（标题文本）");
  assert(htmlInfo.redColor === "rgb(192, 54, 44)" && htmlInfo.hlBg === "rgb(255, 243, 176)", "HTML 颜色/底纹保留");
  assert(htmlInfo.rows >= 1 && htmlInfo.img, "HTML 表格与图片保留");
  const resHtml = await browser.resources();
  assert(resHtml.some(u => /\/vendor\/univer\//.test(u) || /univer-doc-io\.js/.test(u)),
    "打开存量 HTML 才动态加载 Univer 文档模块");
  assert(lease1.active && (await apiOwner.req("GET", "/api/req-docs/" + MD_ID + "/edit-lease?workspace=" + WS)).active === false,
    "切到其他文档时释放上一篇编辑租约");

  /* 存量 Univer 快照 */
  await browser.openDoc(UNIVER_ID, "E2E所见即所得-粘贴图片");
  const uniInfo = await browser.evaluate(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    return { textLen: b.textContent.trim().length, note: !!document.querySelector(".rrd-fallback-note"),
      marks: document.querySelectorAll("#reqDocReaderBody mark.rrd-hl").length };
  })()`);
  console.log("  " + JSON.stringify(uniInfo));
  assert(uniInfo.textLen > 5, "存量 Univer 快照仍可阅读（正文 " + uniInfo.textLen + " 字）");

  /* 存量 Sheet */
  await browser.openDoc(SHEET_ID, SHEET_TITLE);
  const sheetOk = await browser.waitFor(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    return b.classList.contains("rrd-sheet") && !!b.querySelector("canvas");
  })()`, "表格阅读画布", 25000).catch(() => false);
  const resSheet = await browser.resources();
  assert(sheetOk, "存量表格以 Univer 工作簿阅读（画布挂载）");
  assert(resSheet.some(u => /sheet-editor\.js/.test(u)), "表格打开时才加载 sheet-editor");
  await browser.shot("sheet-read");

  /* ==================== B 租约与 SSE ==================== */
  console.log("\n[B] 编辑占用租约与最近编辑提示");
  await browser.openDoc(MD_ID, MD_TITLE);
  await browser.waitFor(`import("./js/views/requirements.js").then(m => m).then(() => !!document.getElementById("rrdLiveTitle"))`, "live 标题");
  const leaseA = await apiOwner.req("GET", "/api/req-docs/" + MD_ID + "/edit-lease?workspace=" + WS);
  assert(leaseA.active && leaseA.mine, "重新打开 Markdown 再次持有租约");

  await apiU2.req("POST", "/api/req-docs/" + MD_ID + "/edit-lease/takeover?workspace=" + WS, { clientId: "api-b" });
  const banner = await browser.waitFor(`(() => {
    const el = document.getElementById("docLeaseBanner");
    return el ? el.textContent : "";
  })()`, "他人占用横幅", 8000).catch(() => "");
  console.log("  banner=" + JSON.stringify(banner));
  assert(banner.indexOf("E2E 协作者") >= 0 && banner.indexOf("接管编辑") >= 0, "他人接管租约时 SSE 推送占用横幅并显示接管入口");
  await browser.shot("lease-banner");
  await browser.click("#docLeaseBanner [data-doc-lease-takeover]");
  await browser.waitFor(`!document.getElementById("docLeaseBanner")`, "接管后横幅收起", 8000);
  const leaseBack = await apiOwner.req("GET", "/api/req-docs/" + MD_ID + "/edit-lease?workspace=" + WS);
  assert(leaseBack.active && leaseBack.mine && leaseBack.holder && leaseBack.holder.userId === OWNER_ID, "点击接管后租约回到当前用户");

  /* 脏内容下他人保存 → 提示不覆盖 */
  await browser.evaluate(`(() => {
    const el = document.getElementById("rrdLiveTitle");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "E2Ep1 Markdown 本机未保存");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  const curDoc = await apiOwner.req("GET", "/api/req-docs/" + MD_ID + "?workspace=" + WS);
  await apiU2.req("PUT", "/api/req-docs/" + MD_ID + "?workspace=" + WS, {
    title: MD_TITLE, format: "markdown", content: commentsMd + "\n甲方补充一行。\n", status: "active", visibility: "team"
  });
  const dirtyToast = await browser.waitFor(`(() => {
    const el = Array.from(document.querySelectorAll(".toast")).find(n => /未保存内容基于旧版本/.test(n.textContent));
    return el ? el.textContent : "";
  })()`, "脏内容变更提示", 8000).catch(() => "");
  console.log("  toast=" + JSON.stringify(dirtyToast));
  assert(dirtyToast.indexOf("E2E 协作者") >= 0 && dirtyToast.indexOf("查看最新内容") >= 0, "有未保存修改时提示他人修改且提供查看最新内容，不静默覆盖");
  assert(curDoc && curDoc.title === MD_TITLE, "他人保存前读取文档正常");

  /* 干净状态再次被他人修改 → 轻提示 */
  await browser.reloadApp();
  await browser.openDoc(MD_ID, MD_TITLE);
  await browser.sleep(400);
  await apiU2.req("PUT", "/api/req-docs/" + MD_ID + "?workspace=" + WS, {
    title: MD_TITLE, format: "markdown", content: commentsMd + "\n甲方再补充一行。\n", status: "active", visibility: "team"
  });
  const cleanToast = await browser.waitFor(`(() => {
    const el = Array.from(document.querySelectorAll(".toast")).find(n => /文档刚被/.test(n.textContent));
    return el ? el.textContent : "";
  })()`, "干净状态变更提示", 8000).catch(() => "");
  console.log("  toast=" + JSON.stringify(cleanToast));
  assert(cleanToast.indexOf("E2E 协作者") >= 0 && cleanToast.indexOf("未保存内容") < 0, "干净状态收到文档修改轻提示（不误报未保存）");

  /* ==================== C 文档级角色与锚点 ==================== */
  console.log("\n[C] 文档级角色（评论/查看）与锚点校正");
  const roleDetail = await apiOwner.req("GET", "/api/req-docs/" + ROLE_C_ID + "?workspace=" + WS);
  console.log("  role detail myRole=" + roleDetail.myRole + " members=" + JSON.stringify(roleDetail.memberRoles));
  assert(roleDetail.myRole === "edit" && roleDetail.memberRoles && roleDetail.memberRoles[U2_ID] === "comment",
    "文档详情返回 memberRoles 与当前用户 myRole");
  /* 锚点校正：先在 owner 编辑态插入前缀并保存，再重开让唯一文本回填补齐偏移 */
  await browser.openDoc(ROLE_C_ID, ROLE_C_TITLE);
  const beforeCmt = mysql(`SELECT IFNULL(quote_start, 'NULL'), IFNULL(quote_end, 'NULL') FROM req_doc_comment WHERE id='E2Ep1cmtC01'`).split("\t");
  console.log("  before anchor=" + JSON.stringify(beforeCmt));
  await apiOwner.req("PUT", "/api/req-docs/" + ROLE_C_ID + "?workspace=" + WS, {
    title: ROLE_C_TITLE, format: "markdown",
    content: "# " + ROLE_C_TITLE + "\n\n新增开头一段文字。\n\n正文段落，含 " + QUOTE_TEXT + "。\n",
    status: "active"
  });
  await browser.reloadApp();
  await browser.openDoc(ROLE_C_ID, ROLE_C_TITLE);
  await browser.sleep(1400);
  const afterCmt = mysql(`SELECT quote_start, quote_end, quote_text FROM req_doc_comment WHERE id='E2Ep1cmtC01'`).split("\t");
  const expectedStart = await browser.evaluate(`(() => {
    const root = document.getElementById("reqDocReaderBody");
    const skip = ".rrd-anchor,.rrd-warm,.vditor-wysiwyg__pre,.vditor-toolbar,.vditor-panel,.vditor-tip,.vditor-counter,.vditor-outline,.vditor-resize,.vditor-upload";
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode(n){
      if(!n.nodeValue) return NodeFilter.FILTER_REJECT;
      if(n.parentNode && n.parentNode.closest && n.parentNode.closest(skip)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }});
    let s = "", n; while((n = w.nextNode())) s += n.nodeValue;
    return s.indexOf(${JSON.stringify(QUOTE_TEXT)});
  })()`);
  console.log("  after anchor=" + JSON.stringify(afterCmt) + " expectedStart=" + expectedStart);
  assert(Number(afterCmt[0]) === expectedStart && Number(afterCmt[1]) === expectedStart + QUOTE_TEXT.length,
    "正文插入前缀后评论锚点自动校正到新渲染位置（start=" + afterCmt[0] + ", end=" + afterCmt[1] + "，期望 " + expectedStart + "）");
  assert(afterCmt[2] === QUOTE_TEXT, "锚点回补不改变引用原文");

  browser.stop(); browser = null;

  /* 以 comment 角色登录第二浏览器 */
  browser = await new Browser("u2").start();
  await browser.login(U2, PASS);
  await browser.openDoc(ROLE_C_ID, ROLE_C_TITLE);
  const u2View = await browser.evaluate(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    const cf = document.getElementById("rrdCommentForm");
    /* Vditor 会同时创建隐藏的 ir 面板（含 contenteditable=true），只认可见编辑面 */
    const ce = Array.from(b.querySelectorAll('[contenteditable="true"]')).filter(el => el.offsetParent !== null);
    const active = b.querySelector(".vditor-wysiwyg .vditor-reset");
    return {
      readTitle: (document.querySelector(".rrd-title-text") || {}).textContent || "",
      liveTitle: !!document.getElementById("rrdLiveTitle"),
      editable: ce.length > 0,
      activeCe: active ? active.getAttribute("contenteditable") : null,
      readonlyClass: !!b.querySelector(".rrd-vditor.is-readonly"),
      commentFormShown: !!cf && getComputedStyle(cf).display !== "none",
      commentInput: !!document.getElementById("rrdCommentInput"),
      uploadAtt: !!document.getElementById("rrdRelAttFile"),
      replyBtn: !!document.querySelector("[data-rrd-reply-comment]"),
      resolveBtn: !!document.querySelector("[data-rrd-resolve-comment]"),
      toTaskBtn: !!document.querySelector("[data-rrd-totask-comment]")
    };
  })()`);
  console.log("  u2 comment role=" + JSON.stringify(u2View));
  assert(u2View.readTitle === ROLE_C_TITLE && !u2View.liveTitle && !u2View.editable &&
    u2View.activeCe === "false" && u2View.readonlyClass, "可评论角色正文只读（只读实例、编辑面禁用）");
  assert(u2View.commentFormShown && u2View.commentInput && u2View.replyBtn && u2View.uploadAtt, "可评论角色仍有评论、回复与附件上传入口");
  assert(!u2View.resolveBtn && !u2View.toTaskBtn, "可评论角色不显示解决/转工作项（需编辑角色）");

  /* 评论角色发评论成功 */
  await browser.evaluate(`(() => {
    const ta = document.getElementById("rrdCommentInput");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), "value").set.call(ta, "可评论角色的新评论");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("rrdCommentSend").click();
    return true;
  })()`);
  const u2CmtOk = await browser.waitFor(`(() => {
    const list = document.getElementById("rrdCommentList");
    return list && list.textContent.indexOf("可评论角色的新评论") >= 0;
  })()`, "评论列表出现新评论", 10000).catch(() => false);
  assert(u2CmtOk, "可评论角色可在阅读态发表评论");
  const madeCmt = mysql(`SELECT COUNT(*) FROM req_doc_comment WHERE doc_id='${ROLE_C_ID}' AND content='可评论角色的新评论'`);
  assert(Number(madeCmt) === 1, "评论已落库");

  /* 评论角色直接调编辑/评论管理接口应被拒（服务端角色门禁） */
  let editDenied = false;
  try{
    await apiU2.req("PUT", "/api/req-docs/" + ROLE_C_ID + "?workspace=" + WS, {
      title: ROLE_C_TITLE, format: "markdown", content: "越权改正文", status: "active"
    });
  }catch(e){ editDenied = /权限|角色|查看|评论/.test(e.message); }
  assert(editDenied, "可评论角色直调保存正文接口被拒");
  const ownerCmtId = "E2Ep1cmtC01";
  let resolveDenied = false;
  try{
    await apiU2.req("PUT", "/api/req-docs/" + ROLE_C_ID + "/comments/" + ownerCmtId + "/resolve?workspace=" + WS, { resolved: true });
  }catch(e){ resolveDenied = /权限|角色|查看|评论/.test(e.message); console.log("  resolve denied msg=" + e.message); }
  assert(resolveDenied, "可评论角色不能解决他人的评论");

  /* 仅查看角色 */
  await browser.openDoc(ROLE_V_ID, ROLE_V_TITLE);
  const vView = await browser.evaluate(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    const cf = document.getElementById("rrdCommentForm");
    const active = b.querySelector(".vditor-wysiwyg .vditor-reset");
    return {
      readTitle: (document.querySelector(".rrd-title-text") || {}).textContent || "",
      liveTitle: !!document.getElementById("rrdLiveTitle"),
      editable: Array.from(b.querySelectorAll('[contenteditable="true"]')).some(el => el.offsetParent !== null),
      activeCe: active ? active.getAttribute("contenteditable") : null,
      readonlyClass: !!b.querySelector(".rrd-vditor.is-readonly"),
      commentFormHidden: !cf || getComputedStyle(cf).display === "none",
      uploadAtt: !!document.getElementById("rrdRelAttFile"),
      permText: (document.querySelector(".rrd-perm-btn") || {}).textContent || ""
    };
  })()`);
  console.log("  u2 view role=" + JSON.stringify(vView));
  assert(vView.readTitle === ROLE_V_TITLE && !vView.liveTitle && !vView.editable &&
    vView.activeCe === "false" && vView.readonlyClass, "仅查看角色正文只读（只读实例、编辑面禁用）");
  assert(vView.commentFormHidden && !vView.uploadAtt, "仅查看角色隐藏评论输入与附件上传");
  await browser.shot("role-view");
  let cmtDenied = false;
  try{
    await apiU2.req("POST", "/api/req-docs/" + ROLE_V_ID + "/comments?workspace=" + WS, { content: "越权评论" });
  }catch(e){ cmtDenied = /权限|角色|查看|评论/.test(e.message); }
  assert(cmtDenied, "仅查看角色直调评论接口被拒");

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
  process.exit(failed ? 1 : 0);
}
