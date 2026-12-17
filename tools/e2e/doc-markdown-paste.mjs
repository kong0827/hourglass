/* 文档编辑器 Markdown 粘贴 E2E
   覆盖：
     A 纯文本 Markdown 粘贴：标题 / 加粗 / 列表 / 表格按结构还原；
     B 普通纯文本粘贴：不误判成 Markdown，保持段落文字；
     C 富文本 HTML 粘贴：仍走 Univer 原管线，样式不丢；
     D 围栏代码块粘贴：按行拆段、语言入库、导出非空。
   数据：默认 E2Ews01 + e2eowner，文档标题前缀 E2E粘贴Markdown，按前缀清理；
         可用 E2E_USER / E2E_PASS / E2E_WS / E2E_TITLE_PREFIX 覆盖。
   清理走 mysql：默认 macOS 本地路径与 3307 库，可用 E2E_MYSQL_BIN / E2E_MYSQL_HOST / E2E_MYSQL_PORT /
   E2E_MYSQL_USER / E2E_MYSQL_PASS / E2E_MYSQL_DB 覆盖；mysql 不可用时只跳过清理，不阻塞用例。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = process.env.E2E_WS || "E2Ews01";
const LOGIN_USER = process.env.E2E_USER || "e2eowner";
const T_PREFIX = process.env.E2E_TITLE_PREFIX || "E2E粘贴Markdown";
/* 截图落到 frontend/.tmp-e2e（.tmp- 前缀已被 gitignore），供人工核对编辑态观感 */
const SHOT_DIR = path.resolve("frontend/.tmp-e2e");

const MYSQL = [process.env.E2E_MYSQL_BIN || (process.platform === "win32" ? "mysql" : "/usr/local/mysql/bin/mysql"),
  "-h", process.env.E2E_MYSQL_HOST || "127.0.0.1", "-P", process.env.E2E_MYSQL_PORT || "3307",
  "-u", process.env.E2E_MYSQL_USER || "hourglass", "-p" + (process.env.E2E_MYSQL_PASS || "hourglass123"),
  "--default-character-set=utf8mb4", process.env.E2E_MYSQL_DB || "hourglass", "-N"];
/* SQL 走 stdin：Windows 下命令行参数按控制台代码页转码，中文标题前缀会匹配不到 */
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1), { input: q + (q.trim().endsWith(";") ? "" : ";"), encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};

function findChrome(){
  const win = [process.env.CHROME_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].filter(Boolean);
  for(const bin of win){
    if(fs.existsSync(bin)) return bin;
  }
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}

/* Node 18 没有全局 WebSocket：优先用 Node 内置，其次加载 ws 包（E2E_WS_PKG 或 .tmp-e2e-ws） */
async function loadWebSocketCtor(){
  if(typeof WebSocket === "function") return WebSocket;
  const candidates = [process.env.E2E_WS_PKG,
    path.join(process.cwd(), ".tmp-e2e-ws/node_modules/ws/index.js"),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.tmp-e2e-ws/node_modules/ws/index.js")
  ].filter(Boolean);
  for(const entry of candidates){
    try{
      const mod = await import(pathToFileURL(entry).href);
      const Ctor = mod.WebSocket || mod.default;
      if(typeof Ctor === "function") return Ctor;
    }catch(e){ /* 换下一个候选 */ }
  }
  throw new Error("Node " + process.version + " 无全局 WebSocket：请先 npm --prefix .tmp-e2e-ws install ws");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.netErrors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    if(raw && typeof raw !== "string"){
      try{ raw = Buffer.isBuffer(raw) ? raw.toString("utf8") : Buffer.from(raw).toString("utf8"); }
      catch(e){ return; }
    }
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1) this.netErrors.push(r.status + " " + r.url);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id; const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9800 + Math.floor(Math.random() * 200)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-markdown-paste-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
fs.writeFileSync(path.join(tmp, "Default", "Preferences"), JSON.stringify({
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  credentials_enable_service: false, credentials_enable_autosignin: false
}));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;

/* mysql -N 在 Windows 输出 \r\n；按 "\n" 切会让 id 尾部带 \r，IN ('id\r') 静默删 0 行 */
const testDocIds = () => sql(
  `SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`
).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
const wipeDocs = () => {
  try{
    const ids = testDocIds();
    if(!ids.length) return;
    const inList = ids.map(i => "'" + i + "'").join(",");
    sql(`DELETE FROM doc_favorite WHERE doc_id IN (${inList})`);
    sql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${inList})`);
    sql(`DELETE FROM req_doc_share WHERE doc_id IN (${inList})`);
    sql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${inList})`);
    sql(`DELETE FROM req_doc_comment WHERE doc_id IN (${inList})`);
    sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_type='requirement_doc' AND entity_id IN (${inList})`);
    sql(`DELETE FROM requirement_doc WHERE id IN (${inList})`);
  }catch(e){
    console.log("  SKIP 样本数据清理（" + String(e.message || e).split("\n")[0] + "）");
  }
};

try{
  wipeDocs();

  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const WebSocketCtor = await loadWebSocketCtor();
  const ws = new WebSocketCtor(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 15000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const screenshot = async name => {
    try{
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      const r = await call("Page.captureScreenshot", { format: "png" });
      const file = path.join(SHOT_DIR, name + ".png");
      fs.writeFileSync(file, Buffer.from(r.data, "base64"));
      console.log("  SHOT " + file);
    }catch(e){ console.log("  INFO 截图失败：" + e.message); }
  };
  const selectWs = async () => {
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs === WS) return;
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间后初始化", 20000);
  };
  const login = async (user, pw) => {
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pw)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成 " + user, 12000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    await selectWs();
  };
  const section = async (name, fn) => {
    console.log("\n" + name);
    try{ await fn(); }catch(e){
      failed++;
      let where = "";
      try{ where = " @" + String(await evaluate("location.href")).replace(BASE, ""); }catch(_){ where = " @页面状态不可读"; }
      console.log("  ERROR " + name + "：" + e.message + where);
    }
  };
  const openEditor = async id => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(id)}))`);
    await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.getElementById("reqDocTitle")
      && document.getElementById("reqDocTitle").value !== ""`, "编辑页与标题框就绪", 25000);
    await waitFor(`!!document.querySelector("#reqDocUniverBody canvas")`, "Univer 画布已挂载", 30000);
  };
  const closeEditor = async () => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.tryCloseReqDocEditor()); true`);
    await sleep(400);
    await evaluate(`(() => {
      const discard = document.getElementById("dlgReqDocCloseDiscard");
      if(discard && !discard.hidden && discard.style.display !== "none"){ discard.click(); return "discard"; }
      const leave = document.getElementById("dlgReqDocCloseCancel");
      if(leave && leave.textContent === "留在草稿"){ leave.click(); return "leave"; }
      return "none";
    })()`);
    await waitFor(`document.getElementById("reqDocEditPage").hidden`, "编辑页已关闭", 10000);
  };
  const apiGet = urls => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.get(${JSON.stringify(urls)});
  })()`);
  const clickCanvas = async () => {
    const r = await evaluate(`(() => { const c = document.querySelector("#reqDocUniverBody canvas");
      const b = c.getBoundingClientRect(); return { x: b.left + 120, y: b.top + 120 }; })()`);
    for(const type of ["mousePressed", "mouseReleased"]){
      await call("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
    }
    await sleep(350);
  };
  const key = async (ch, code, vk, modifiers = 0) => {
    await call("Input.dispatchKeyEvent", { type: "keyDown", modifiers, key: ch, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await call("Input.dispatchKeyEvent", { type: "keyUp", modifiers, key: ch, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  /* 画布无法用 DOM Range 选择：⌘A 两次覆盖全文，粘贴时整体替换，断言不受光标位置影响 */
  const selectAll = async () => {
    await clickCanvas();
    for(let n = 0; n < 2; n++){
      await key("a", "KeyA", 65, process.platform === "darwin" ? 4 : 2);
      await sleep(200);
    }
  };
  /* headless 下系统剪贴板为空，用带 DataTransfer 的合成 paste 事件覆盖编辑器真实粘贴入口。
     真实目标在 Univer 离屏选区容器（#univer-doc-selection-container-<unitId>）里。 */
  const dispatchPaste = (data) => evaluate(`(() => {
    const input = document.querySelector('[id^="univer-doc-selection-container-"] [contenteditable="true"]')
      || document.querySelector('[id^="univer-doc-selection-container-"] input, [id^="univer-doc-selection-container-"] textarea');
    if(!input) return { ok: false, why: "no-input" };
    const dt = new DataTransfer();
    if(${JSON.stringify(data.html || "")}) dt.setData("text/html", ${JSON.stringify(data.html || "")});
    dt.setData("text/plain", ${JSON.stringify(data.text || "")});
    const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
    if(!ev.clipboardData || ev.clipboardData.getData("text/plain") !== dt.getData("text/plain")){
      try{ Object.defineProperty(ev, "clipboardData", { value: dt }); }catch(e){}
    }
    input.dispatchEvent(ev);
    const root = document.getElementById("reqDocUniverBody");
    return { ok: true, target: input.tagName, prevented: ev.defaultPrevented,
      insideHost: !!(root && root.contains(input)) };
  })()`);
  const saveAndRead = async id => {
    await evaluate(`document.getElementById("reqDocSave").click(); true`);
    await waitFor(`(() => { const el = document.getElementById("reqDocSaved");
      return !!el && el.textContent.indexOf("未保存") === -1 && !el.classList.contains("is-saving"); })()`, "保存完成", 20000);
    await sleep(500);
    return evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const doc = await API.get("/api/req-docs/" + ${JSON.stringify(id)});
      const io = await import("./js/core/univer-doc-io.js");
      const snap = io.parseSnapshot(doc.content);
      const html = io.snapshotToHtml(snap);
      const text = io.snapshotToText(snap);
      const headings = io.snapshotHeadings(snap);
      const tpl = document.createElement("template"); tpl.innerHTML = html;
      const count = sel => tpl.content.querySelectorAll(sel).length;
      const codeRanges = (((snap && snap.body && snap.body.blockRanges) || [])).filter(r => r && r.blockType === "code");
      /* 块内 LF 是分节符（画布断行+空行的来源）；段落数按块内 \r 计，多出来的空段落会露出 4 */
      const stream = String((snap && snap.body && snap.body.dataStream) || "");
      const codeMeta = codeRanges.map(r => {
        const inner = stream.slice(r.startIndex + 1, r.endIndex);
        return { lang: r.codeLang || "", rawLf: inner.indexOf("\\n") >= 0, lines: (inner.match(/\\r/g) || []).length };
      });
      return { format: doc.format, text: text, headings: headings, html: html,
        bold: count("strong, b"), lists: count("li"), tables: count("table"),
        codes: count("pre"), codeBlocks: codeRanges.length, codeMeta: codeMeta };
    })()`);
  };

  await login(LOGIN_USER, PASS);

  /* 每个用例独立开一篇新文档：点过保存按钮后画布焦点/选区会丢，连续粘贴不可靠；
     opts.beforeSave 在保存前执行（截图核对编辑态观感用）；opts.content 覆盖初始正文
     （纯文本用例用无标题的初始段，避免原管线粘贴落到标题段时把旧标题带进断言） */
  const runCase = async (title, data, check, opts = {}) => {
    const content = opts.content || "# 初始标题\\n\\n初始正文";
    const doc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-" + title)},
        content: ${JSON.stringify(content)}, format: "markdown", docType: "other", status: "draft", visibility: "team" });
    })()`);
    assert(!!doc && !!doc.id, "创建样本文档");
    await openEditor(doc.id);
    await selectAll();
    const evt = await dispatchPaste(data);
    return { evt: evt, check: async () => {
      await sleep(800);
      if(opts.beforeSave) await opts.beforeSave();
      const res = await saveAndRead(doc.id);
      check(res);
      await closeEditor();
    } };
  };

  await section("[A] 纯文本 Markdown 粘贴：标题 / 加粗 / 列表 / 表格按结构还原", async () => {
    const md = [
      "# 粘贴标题", "",
      "这是 **加粗** 内容，参考 [站内链接](hgdoc://demo)。", "",
      "- 列表一", "- 列表二", "",
      "| 列A | 列B |", "| --- | --- |", "| 1 | 2 |"
    ].join("\n");
    const run = await runCase("Markdown", { text: md }, res => {
      assert(res.format === "univer", "保存后为统一文档快照：" + res.format);
      assert(/粘贴标题/.test(res.text) && /加粗/.test(res.text) && /列表一/.test(res.text), "文字内容完整：" + res.text.slice(0, 60));
      assert(res.headings.some(h => /粘贴标题/.test(h.text)), "标题结构保留：" + JSON.stringify(res.headings));
      assert(res.bold >= 1, "加粗样式保留：" + res.bold);
      assert(res.lists >= 2, "列表项保留：" + res.lists);
      assert(res.tables >= 1, "表格保留：" + res.tables);
    });
    assert(run.evt.ok, "粘贴事件已投递到编辑器：" + JSON.stringify(run.evt));
    await run.check();
  });

  await section("[B] 普通纯文本粘贴：不误判为 Markdown", async () => {
    const plain = "这是一段普通文本，没有 Markdown 结构。\n第二行仍然只是普通文字。";
    /* 无标题初始正文：合成粘贴未能替换全选时，旧标题会被带进断言 */
    const run = await runCase("纯文本", { text: plain }, res => {
      assert(/普通文本/.test(res.text) && /第二行/.test(res.text), "普通文本按原样插入：" + res.text.slice(0, 60));
      assert(res.headings.length === 0, "不产生标题：" + JSON.stringify(res.headings));
      assert(res.lists === 0 && res.tables === 0, "不产生列表/表格：" + res.lists + "/" + res.tables);
    }, { content: "初始正文段落" });
    assert(run.evt.ok, "粘贴事件已投递到编辑器：" + JSON.stringify(run.evt));
    await run.check();
  });

  await section("[C] 富文本 HTML 粘贴：走原管线，样式不丢", async () => {
    const html = '<p><strong>富文本加粗</strong></p><ul><li>甲</li><li>乙</li></ul>';
    const run = await runCase("富文本", { html: html, text: "富文本加粗\n甲\n乙" }, res => {
      assert(/富文本加粗/.test(res.text) && /甲/.test(res.text), "富文本文字插入");
      assert(res.bold >= 1, "富文本加粗保留：" + res.bold);
      assert(res.lists >= 2, "富文本列表保留：" + res.lists);
    });
    assert(run.evt.ok, "粘贴事件已投递到编辑器：" + JSON.stringify(run.evt));
    await run.check();
  });

  await section("[D] 围栏代码块粘贴：按行拆段、语言入库、导出非空", async () => {
    const md = [
      "## 代码块标题", "",
      "```js",
      "const sum = (a, b) => a + b;",
      "console.log(sum(1, 2));",
      "```", "",
      "- 代码块后的列表"
    ].join("\n");
    const run = await runCase("代码块", { text: md }, res => {
      assert(res.format === "univer", "保存后为统一文档快照：" + res.format);
      assert(res.headings.some(h => /代码块标题/.test(h.text)), "标题结构保留：" + JSON.stringify(res.headings));
      assert(res.codeBlocks === 1, "围栏代码块落为 1 个代码块：" + res.codeBlocks);
      const meta = res.codeMeta[0] || {};
      assert(meta.lang === "js", "围栏语言写入 codeLang：" + JSON.stringify(res.codeMeta));
      assert(meta.lines === 2, "块内按源码拆成 2 段（无多余空段落）：" + meta.lines);
      assert(meta.rawLf === false, "块内不再残留裸 LF（分节符）");
      assert(res.codes >= 1, "导出 HTML 含代码块：" + res.codes);
      const a = res.text.indexOf("const sum"), b = res.text.indexOf("console.log");
      assert(a >= 0 && b > a, "代码两行内容完整：" + JSON.stringify(res.text.slice(0, 120)));
      assert(a >= 0 && b > a && res.text.slice(a, b).indexOf("\n") > -1, "代码两行未合并成一行");
      assert(res.lists >= 1, "代码块后的列表保留：" + res.lists);
      /* 导出 HTML 可能用 span 切分文字，按 pre 去标签后的文本核对两行源码 */
      const preRuns = res.html.match(/<pre[\s\S]*?<\/pre>/g) || [];
      const preText = preRuns.join("\n").replace(/<[^>]+>/g, "")
        .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
      assert(preRuns.length >= 1 && /const sum/.test(preText) && /console\.log/.test(preText),
        "导出 HTML 的 pre 含两行源码：" + JSON.stringify(preText.slice(0, 100)));
    }, async () => {
      await sleep(600);
      await screenshot("doc-md-paste-code");
    });
    assert(run.evt.ok, "粘贴事件已投递到编辑器：" + JSON.stringify(run.evt));
    await run.check();
  });

  const errs = cdp.errors.filter(e => !/favicon|ResizeObserver/.test(e));
  if(errs.length) console.log("\n页面错误：" + errs.slice(0, 3).join(" | "));
  assert(errs.length === 0, "无页面 JS 错误");
  console.log(failed ? `\n失败 ${failed} 项` : "\n全部通过");
}catch(e){
  failed++;
  console.log("\nE2E 异常：" + e.message);
}finally{
  try{ proc.kill(); }catch(e){}
  try{ wipeDocs(); }catch(e){}
  process.exitCode = failed ? 1 : 0;
}
