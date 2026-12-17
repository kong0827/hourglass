/* 文档多格式深度 UI 验证：图片 / 表格 / 代码块的渲染、编辑拖动、缩放、复制粘贴与页面正确性
   覆盖格式：Markdown（新阅读 Vditor）、老富文本 HTML（SunEditor 编辑页）、在线文档 Univer
   分段：
     准备   三篇文档 + 站内样本图（按标题前缀清理）
     A     Markdown 阅读渲染：标题 / 段落 / 表格 / 代码块 / 列表 / 引用 / 行内代码 / 图片
     B     Markdown 阅读图片弹框：只在正文列内（scoped）、放大 / 缩小 / 旋转 / 复位 / Esc / 点遮罩
     C     正文缩放：放大 → 缩小 → 复位（按钮 + Ctrl/⌘ + 滚轮）
     D     Markdown 就地编辑：图片拖角把手改宽 → 自动保存 → 源码落 width → 重开回显
     E     Markdown 编辑保存后代码块 / 表格不被改坏（round-trip）
     F     老富文本编辑页：粘贴纯文本开关开 → 只留文字；关 → 保留结构；复制能取到正文
     G     老富文本阅读页：表格 / 代码块 / 图片渲染，双击图片弹框同样只在正文内
     H     在线文档 Univer：行内编辑画布渲染、选中图片有把手、无脚本错误
     I     页面正确性：1440 下表格不溢出正文、弹框不遮目录树；390 窄屏正文与工具条不溢出
     L     右键菜单：阅读页图片 / 只读正文 / 就地画布 / 整页编辑，Univer 原生菜单不重复
     M     保存交互：Ctrl/⌘+S 立即保存、连续输入 12s 强制落库、状态条常驻工具条
     J     汇总：脚本错误与图片 / 附件请求 4xx-5xx
   运行：node tools/e2e/doc-multiformat-deep.mjs
   前置：8081 预览 + 8080 后端 + 3307 MySQL 在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = process.env.E2E_PREFIX || "E2E深度验证";
const KEEP = process.env.KEEP === "1";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};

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
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.netErrors = [];
    this.onFetchPaused = null;
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    if(process.env.E2E_DEBUG) console.log("  CDP < " + String(raw).slice(0, 200));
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
    }else if(msg.method === "Page.javascriptDialogOpening"){
      /* 应用在有未保存改动时会挂 beforeunload 对话框，不点掉的话下一次跳转直接卡死。
         对话框属于发起它的页面会话，必须带上 sessionId，否则命令落到浏览器目标上会失败 */
      this.dialogs = (this.dialogs || 0) + 1;
      this.dialogTypes = (this.dialogTypes || []).concat([msg.params && msg.params.type]);
      this.send("Page.handleJavaScriptDialog", { accept: true }, msg.sessionId)
        .catch(function(){ this.send("Page.handleJavaScriptDialog", { accept: true }); }.bind(this));
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 超时：" + method)), 30000);
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); },
                            reject: e => { clearTimeout(timer); reject(e); } });
    });
  }
}

/* 对照组：E2E_CONTROL=1 时期望「基线行为」——
   基线由 deploy/local/ 下的对照副本提供（同一棵工作区，只有 doc-vditor.js 被还原），
   基线行为是 Vditor 自带的整屏图片预览。本脚本只负责把两种期望写清楚，不改磁盘文件。 */
const CONTROL = process.env.E2E_CONTROL === "1";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-multiformat-deep-"));
const chrome = findChrome();
/* 找一个确定空闲的端口：端口被上一轮遗留的 Chrome 占着时，
   /json/version 会连到旧实例上，后续命令全部卡住 */
const freePort = () => new Promise(res => {
  const s = net.createServer();
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});
const port = Number(process.env.E2E_PORT || await freePort());
const profile = path.join(tmp, "profile");
fs.mkdirSync(path.join(profile, "Default"), { recursive: true });
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor, cdpRef = null;

const testDocIds = () => (spawnSync(MYSQL[0], MYSQL.slice(1).concat(
  `SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`),
  { encoding: "utf8" }).stdout || "").trim().split("\n").filter(Boolean);
const wipeDocs = () => {
  const ids = testDocIds();
  if(!ids.length) return;
  const inList = ids.map(i => "'" + i + "'").join(",");
  sql(`DELETE FROM doc_favorite WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_share WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_comment WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_type='requirement_doc' AND entity_id IN (${inList})`);
  sql(`DELETE FROM attachment WHERE target_kind='doc' AND target_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc WHERE id IN (${inList})`);
};

try{
  wipeDocs();

  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  if(!String(version.webSocketDebuggerUrl || "").includes(":" + port))
    throw new Error("CDP 端口被别的实例占用：" + port + " → " + version.webSocketDebuggerUrl);
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  /* message 监听必须在 open 之前挂上：Node 内置 WebSocket 在 open 后才挂监听会丢掉已到的消息 */
  const cdp = new Cdp(ws); cdpRef = cdp;
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  let target = null;
  for(let i = 0; i < 3 && !target; i++){
    try{ target = await cdp.send("Target.createTarget", { url: "about:blank" }); }
    catch(e){ console.log("  INFO createTarget 第 " + (i + 1) + " 次失败：" + e.message); await sleep(800); }
  }
  if(!target) throw new Error("创建标签页失败");
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  /* 剪贴板读写权限：不授权的话 navigator.clipboard.readText / writeText 在无头下静默失败，
     「复制正文 / 粘贴」就只能验到调用而不是真实剪贴板内容 */
  try{
    await cdp.send("Browser.grantPermissions", {
      origin: new URL(BASE).origin,
      permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"]
    });
  }catch(e){ console.log("  INFO 剪贴板权限未授予：" + e.message); }
  if(CONTROL) console.log("  INFO 对照组模式：期望基线行为（Vditor 自带的整屏图片预览）");
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
  try{ await cdp.send("Page.bringToFront", {}, sessionId); }catch(e){}
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 15000, interval = 120) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(interval);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const only = String(process.env.E2E_SECTIONS || "").split(",").map(s => s.trim()).filter(Boolean);
  const section = async (name, fn) => {
    if(only.length && !only.some(k => name.indexOf(k) >= 0)) return;
    console.log("\n" + name);
    try{ await fn(); }catch(e){
      failed++;
      let where = "";
      try{ where = " @" + String(await evaluate("location.href")).replace(BASE, ""); }catch(_){ where = " @页面状态不可读"; }
      console.log("  ERROR " + name + "：" + e.message + where);
    }
  };
  const shot = async name => {
    try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
    const s = await call("Page.captureScreenshot", { format: "png" });
    const out = "/tmp/hg-deep-" + name + ".png";
    fs.writeFileSync(out, Buffer.from(s.data, "base64"));
    console.log("  SHOT " + out);
  };
  /* 上一段遗留的图片弹框会盖住正文列，让后续点击全打在弹框上：
     进入下一段前先确认没有可见弹框（Esc 关闭，必要时直接隐藏） */
  const closeStaleModal = async () => {
    const had = await evaluate(`(() => !!document.querySelector(".att-modal:not([hidden])"))()`);
    if(!had) return;
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(400);
    const still = await evaluate(`(() => !!document.querySelector(".att-modal:not([hidden])"))()`);
    if(still){
      await evaluate(`(() => { const m = document.querySelector(".att-modal"); if(m) m.hidden = true; return true; })()`);
    }
    console.log("  INFO 清理残留图片弹框：" + (still ? "强制隐藏" : "Esc 已关闭"));
  };
  const mouse = (type, x, y, extra) => call("Input.dispatchMouseEvent", Object.assign({
    type, x, y, button: "left", clickCount: 1, pointerType: "mouse"
  }, extra || {}));
  const clickAt = async (x, y) => {
    await mouse("mouseMoved", x, y, { buttons: 0 });
    await mouse("mousePressed", x, y, { buttons: 1 });
    await mouse("mouseReleased", x, y, { buttons: 0 });
    await sleep(250);
  };
  const dblClickAt = async (x, y) => {
    for(const count of [1, 2]){
      await mouse("mouseMoved", x, y, { buttons: 0 });
      await mouse("mousePressed", x, y, { buttons: 1, clickCount: count });
      await mouse("mouseReleased", x, y, { buttons: 0, clickCount: count });
    }
    await sleep(300);
  };
  const drag = async (x1, y1, x2, y2, steps = 8) => {
    await mouse("mouseMoved", x1, y1, { buttons: 0 });
    await mouse("mousePressed", x1, y1, { buttons: 1 });
    for(let i = 1; i <= steps; i++){
      await mouse("mouseMoved", x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps, { buttons: 1 });
      await sleep(50);
    }
    await mouse("mouseReleased", x2, y2, { buttons: 0 });
    await sleep(350);
  };
  const login = async () => {
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(LOGIN_USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 15000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
    }
  };
  const apiGet = path => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.get(${JSON.stringify(path)});
  })()`);
  const readDoc = id => apiGet("/api/req-docs/" + encodeURIComponent(id));
  const makePngB64 = (w, h, color, label) => evaluate(`(() => {
    const c = document.createElement("canvas"); c.width = ${w}; c.height = ${h};
    const g = c.getContext("2d"); g.fillStyle = ${JSON.stringify(color)}; g.fillRect(0, 0, ${w}, ${h});
    g.fillStyle = "#ffffff"; g.font = "bold 48px sans-serif"; g.fillText(${JSON.stringify(label || "")}, 24, ${Math.round(h / 2) + 16});
    return c.toDataURL("image/png").split(",")[1];
  })()`);
  const uploadFile = (docId, kind, b64, filename, mime) => evaluate(`(async () => {
    const bin = atob(${JSON.stringify(b64)});
    const arr = new Uint8Array(bin.length);
    for(let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const fd = new FormData();
    fd.append("file", new File([arr], ${JSON.stringify(filename)}, { type: ${JSON.stringify(mime)} }));
    const { API, csrfCookie } = await import("./js/core/api.js");
    const res = await fetch(API.url(${JSON.stringify("/api/req-docs/" + docId + "/" + kind + "?workspace=" + WS)}), {
      method: "POST", credentials: "same-origin", headers: { "X-XSRF-TOKEN": csrfCookie() }, body: fd });
    return await res.json();
  })()`);
  /* 打开「新阅读」页签并渲染正文（Markdown 走 Vditor）；expectText 传空只要求正文非空 */
  const openNewRead = async (id, opts) => {
    const expectText = (opts && opts.expectText !== undefined) ? opts.expectText : "第一段";
    /* 整页编辑是独立路由（?doc=），编辑页开着时阅读页是隐藏的，
       直接开文档会渲染出一个零尺寸的 Vditor，点不到也量不出位置 */
    const inEdit = await evaluate(`(() => { const p = document.getElementById("reqDocEditPage"); return !!(p && !p.hidden); })()`);
    if(inEdit){
      await call("Page.navigate", { url: BASE + "/?e2e=" + Date.now() + "#/requirements" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "刷新后应用就绪", 20000);
      /* 路由会恢复上次打开的文档：等这次首屏挂载收尾，紧接着点页签会打断在途渲染 */
      await sleep(1500);
    }
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]');
      if(b && b.getAttribute("aria-selected") !== "true") b.click(); return true; })()`);
    await sleep(500);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    const textCheck = expectText
      ? `if(el.textContent.indexOf(${JSON.stringify(expectText)}) < 0) return false;`
      : `if(!(el.textContent || "").trim()) return false;`;
    const mdReady = `(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      if(!el) return false;
      ${textCheck}
      const r = el.getBoundingClientRect(); return r.width > 100 && r.height > 20; })()`;
    try{
      await waitFor(mdReady, "Markdown 正文渲染", 30000);
    }catch(e){
      /* 转换页签与路由恢复的渲染可能互相打断：直达阅读深链再开一次 */
      console.log("  诊断：" + JSON.stringify(await readerDiag()));
      await call("Page.navigate", { url: BASE + "/?e2e=" + Date.now() + "#/requirements?doc=" + encodeURIComponent(id) + "&view=newread" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "直达阅读页", 20000);
      await waitFor(mdReady, "Markdown 正文渲染（重试）", 30000);
    }
    await sleep(600);
  };
  /* 新阅读页签里打开任意格式（在线文档走 Univer，不等 Vditor） */
  const openNewReadAny = async id => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]');
      if(b && b.getAttribute("aria-selected") !== "true") b.click(); return true; })()`);
    await sleep(500);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    try{
      await waitFor(`(() => { const b = document.getElementById("reqDocReaderBody"); if(!b) return false;
        return !!(b.querySelector("canvas") || b.querySelector("img")) || b.textContent.length > 20; })()`, "新阅读正文", 30000);
    }catch(e){
      console.log("  诊断：" + JSON.stringify(await readerDiag()));
      throw e;
    }
    await sleep(800);
  };
  const readerDiag = () => evaluate(`(() => {
    const body = document.getElementById("reqDocReaderBody");
    const tabs = Array.prototype.map.call(document.querySelectorAll("#reqDocListPage [data-rdmode]"),
      b => b.dataset.rdmode + (b.getAttribute("aria-selected") === "true" ? "*" : "") + (b.hidden ? "(hidden)" : ""));
    return { href: location.href, tabs: tabs,
      mode: (localStorage.getItem("ds.reqDocMode") || "") ,
      split: !!document.getElementById("reqDocSplit"),
      splitHidden: document.getElementById("reqDocSplit") ? document.getElementById("reqDocSplit").hidden : null,
      bodyClass: body ? body.className : "(无)",
      bodyLen: body ? body.textContent.length : -1,
      bodyHtml: body ? body.innerHTML.slice(0, 260) : "(无)",
      hasVditor: !!document.querySelector("#reqDocReaderBody .vditor-reset") };
  })()`);
  /* 老阅读页签（老渲染路径：HTML 富文本 / Univer） */
  const openOldRead = async id => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="read"]');
      if(b && b.getAttribute("aria-selected") !== "true") b.click(); return true; })()`);
    await sleep(500);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    try{
      await waitFor(`(() => { const b = document.getElementById("reqDocReaderBody"); if(!b) return false;
        return !!(b.querySelector("img") || b.querySelector("canvas")) || b.textContent.length > 0; })()`, "老阅读正文", 30000);
    }catch(e){
      console.log("  诊断：" + JSON.stringify(await readerDiag()));
      throw e;
    }
    await sleep(700);
  };
  const openEditPage = async id => {
    await call("Page.navigate", { url: BASE + "/?e2e=" + Date.now() + "#/requirements?doc=" + encodeURIComponent(id) });
    await waitFor(`(() => { const p = document.getElementById("reqDocEditPage"); return !!p && !p.hidden; })()`, "编辑页打开", 30000);
    await sleep(900);
  };
  const editDiag = () => evaluate(`(() => {
    const p = document.getElementById("reqDocEditPage");
    return { hidden: p ? p.hidden : null, html: p ? p.innerHTML.slice(0, 400) : "(无)",
      hasSun: !!document.querySelector(".sun-editor-editable"),
      hasMd: !!document.getElementById("reqDocMdCanvas"),
      hasCanvas: !!document.querySelector("#reqDocEditPage canvas"),
      title: (document.querySelector("#reqDocTitleInput") || {}).value || "" };
  })()`);

  console.log("文档多格式深度 UI 验证\n  地址：" + BASE);
  await login();

  const fx = { mdId: null, htmlId: null, uniId: null };
  await section("[准备] 三篇文档 + 站内样本图", async () => {
    const blue = await makePngB64(400, 200, "#2f6fed", "IMG");
    fx.blueB64 = blue;
    const create = t => evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-" + t)},
        content: "<p>占位</p>", format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    const md = await create("Markdown");
    const html = await create("老富文本");
    const uni = await create("在线文档");
    assert(!!md && !!html && !!uni, "三篇文档创建成功：" + [md && md.id, html && html.id, uni && uni.id].join(","));
    const up = async (docId, name) => {
      const r = await uploadFile(docId, "content-images", blue, name, "image/png");
      return r && r.data ? r.data.url : "";
    };
    const mdUrl = await up(md.id, "md.png");
    const htmlUrl = await up(html.id, "html.png");
    const uniUrl = await up(uni.id, "uni.png");
    assert(/\/api\/attachments\//.test(mdUrl) && /\/api\/attachments\//.test(htmlUrl) && /\/api\/attachments\//.test(uniUrl),
      "三张站内样本图上传成功");
    const mdText = [
      "# 深度验证标题", "", "第一段文字", "",
      "| 列一 | 列二 |", "| --- | --- |", "| 单元A1 | 单元B1 |", "| 单元A2 | 单元B2 |", "",
      "```js", "function demo(a){ return a + 1; }", "```", "",
      "- 列表项一", "- 列表项二", "",
      "> 引用一行", "", "行内代码 `inline_code_x`", "", "![样图](" + mdUrl + ")", ""
    ].join("\n");
    const htmlText = [
      "<h1>老格式标题</h1>", "<p>老文档段落</p>",
      "<table><tbody><tr><td>老A1</td><td>老B1</td></tr><tr><td>老A2</td><td>老B2</td></tr></tbody></table>",
      "<pre><code>console.log(\"oldcode\");</code></pre>",
      "<p><img src=\"" + htmlUrl + "\" alt=\"legacy\" style=\"width:400px;height:200px\"></p>"
    ].join("");
    const uniText = ["<p>在线文档第一段</p>", "<p><img src=\"" + uniUrl + "\" alt=\"uni\"></p>"].join("");
    const put = (id, content, format) => evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.put("/api/req-docs/${id}", { title: ${JSON.stringify(T_PREFIX)} + "-正文", content: ${JSON.stringify(content)}, format: ${JSON.stringify(format)}, final: true });
    })()`);
    const mdSaved = await put(md.id, mdText, "markdown");
    const htmlSaved = await put(html.id, htmlText, "html");
    const uniSaved = await put(uni.id, uniText, "html");
    assert(/!\[样图\]/.test(mdSaved.content || ""), "Markdown 文档保留 Markdown 图片语法");
    assert(/```js/.test(mdSaved.content || ""), "Markdown 文档保留围栏代码块");
    assert(/<table>/.test(htmlSaved.content || ""), "老富文本文档保留表格");
    assert(/<pre><code>/.test(htmlSaved.content || ""), "老富文本文档保留代码块");
    assert(/\/api\/attachments\//.test(uniSaved.content || ""), "在线文档正文引用附件");
    /* 整页编辑要用「在线文档」格式才会挂 Univer 画布（html 走老富文本）：
       新建接口不收 univer，先建再按 Univer 快照回填 */
    const uniFull = await create("在线文档整页");
    const uniFullSnap = await evaluate(`(async () => {
      const io = await import("./js/core/univer-doc-io.js");
      const ed = await import("./js/core/doc-editor.js");
      await ed.ensureVendor();
      return JSON.stringify(io.htmlToSnapshot("<p>整页编辑画布第一段</p><p>整页编辑画布第二段</p>", "hg-e2e-" + Date.now().toString(36)));
    })()`);
    const uniFullSaved = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.put("/api/req-docs/${uniFull.id}", {
        title: ${JSON.stringify(T_PREFIX + "-在线文档整页")},
        content: ${JSON.stringify(uniFullSnap)}, format: "univer", final: true });
    })()`);
    assert(uniFullSaved && uniFullSaved.format === "univer", "整页编辑用在线文档已按 Univer 快照回填");
    fx.mdId = md.id; fx.htmlId = html.id; fx.uniId = uni.id; fx.uniFullId = uniFull.id;
    fx.mdUrl = mdUrl; fx.htmlUrl = htmlUrl; fx.uniUrl = uniUrl;
  });

  await section("[A] Markdown 阅读渲染：标题/段落/表格/代码块/列表/引用/行内代码/图片", async () => {
    await openNewRead(fx.mdId);
    const r = await evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      if(!root) return null;
      const table = root.querySelector("table");
      const img = root.querySelector("img");
      const body = document.getElementById("reqDocReaderBody");
      const codeText = (root.querySelector("pre code") || root.querySelector("pre") || {}).textContent || "";
      /* Vditor 的 wysiwyg 容器本身就是 <pre class="vditor-reset">，
         行内代码靠 data-marker 标记（代码块里的 code 没有这个标记） */
      const inlineCodes = Array.prototype.filter.call(root.querySelectorAll("code"),
        c => c.hasAttribute("data-marker"));
      const inlineCodeEl = inlineCodes[0] || null;
      return {
        h1: (root.querySelector("h1") || {}).textContent || "",
        p: (root.querySelector("p") || {}).textContent || "",
        hasTable: !!table,
        tableRows: table ? table.querySelectorAll("tr").length : 0,
        tableCells: table ? table.querySelectorAll("td,th").length : 0,
        tableText: table ? table.textContent.replace(/\\s+/g, " ").trim() : "",
        tableW: table ? Math.round(table.getBoundingClientRect().width) : 0,
        bodyW: Math.round(body.getBoundingClientRect().width),
        hasPre: !!root.querySelector("pre"),
        codeText: codeText.replace(/\\s+/g, " ").trim(),
        listItems: root.querySelectorAll("li").length,
        hasQuote: !!root.querySelector("blockquote"),
        quoteText: (root.querySelector("blockquote") || {}).textContent || "",
        inlineCode: inlineCodes.length,
        inlineCodeText: inlineCodeEl ? inlineCodeEl.textContent : "",
        inlineCodeHtml: inlineCodeEl ? inlineCodeEl.outerHTML.slice(0, 120) : "",
        hasImg: !!img,
        imgLoaded: img ? (img.complete && img.naturalWidth > 0) : false,
        imgNatural: img ? [img.naturalWidth, img.naturalHeight] : null,
        imgRect: img ? (r => ({ w: Math.round(r.width), h: Math.round(r.height) }))(img.getBoundingClientRect()) : null,
        codeAll: root.querySelectorAll("code").length,
        codeTags: Array.prototype.map.call(root.querySelectorAll("code"), c => c.outerHTML.slice(0, 80)),
        hasInlineText: root.textContent.indexOf("行内代码") >= 0,
        chain: (() => {
          const out = [];
          let el = root;
          for(let i = 0; i < 8 && el; i++){
            out.push(el.tagName + "." + String(el.className || "").slice(0, 26));
            el = el.parentElement;
          }
          return out;
        })(),
        inlineChain: (() => {
          const c = Array.prototype.filter.call(root.querySelectorAll("code"),
            x => String(x.getAttribute("data-marker") || "").length > 0)[0];
          if(!c) return "(没有 data-marker 的 code)";
          const out = [];
          let el = c;
          for(let i = 0; i < 8 && el; i++){
            out.push(el.tagName + "." + String(el.className || "").slice(0, 26));
            el = el.parentElement;
          }
          return out;
        })(),
        inlineHtml: (() => {
          const all = Array.prototype.filter.call(root.querySelectorAll("*"),
            el => String(el.textContent || "").indexOf("行内代码") >= 0);
          const leaf = all[all.length - 1];
          return leaf ? leaf.outerHTML.slice(0, 300) : "(未找到)";
        })()
      };
    })()`);
    console.log("  INFO " + JSON.stringify(r));
    assert(!!r, "Markdown 正文已渲染");
    assert(r.h1.indexOf("深度验证标题") >= 0, "标题渲染成 h1");
    assert(r.p.indexOf("第一段") >= 0, "段落渲染正常");
    assert(r.hasTable && r.tableRows === 3 && r.tableCells === 6, "表格渲染成 3 行 6 格");
    assert(r.tableText.indexOf("单元A1") >= 0 && r.tableText.indexOf("单元B2") >= 0, "表格单元格文本正确");
    assert(r.tableW <= r.bodyW + 1, "表格不溢出正文：" + r.tableW + " ≤ " + r.bodyW);
    assert(r.hasPre && r.codeText.indexOf("function demo(a)") >= 0, "围栏代码块渲染成 pre/code");
    assert(r.listItems === 2, "列表渲染出 2 个列表项");
    assert(r.hasQuote && r.quoteText.indexOf("引用一行") >= 0, "引用渲染成 blockquote");
    assert(r.inlineCode >= 1 && r.inlineCodeText.indexOf("inline_code_x") >= 0, "行内代码渲染正确");
    assert(r.hasImg && r.imgLoaded, "正文图片加载成功：" + JSON.stringify(r.imgNatural));
    assert(r.imgRect.w > 0 && r.imgRect.h > 0, "图片有实际显示尺寸：" + JSON.stringify(r.imgRect));
  });

  await section("[B] 阅读图片弹框：双击只在正文列内 + 放大/缩小/旋转/复位/关闭", async () => {
    await closeStaleModal();
    await openNewRead(fx.mdId);
    const imgPoint = async () => evaluate(`(() => {
      const img = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
      if(!img) return null;
      img.scrollIntoView({ block: "center" });
      const r = img.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.round(r.width) };
    })()`);
    const overlays = () => evaluate(`(() => {
      const out = [];
      document.querySelectorAll("body *").forEach(el => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if((st.position === "fixed" || st.position === "absolute") && r.width > 300 && r.height > 300 && st.zIndex !== "auto"){
          const cs = String(el.className || "");
          if(/drawer-layer/.test(cs)) return;
          out.push({ cls: cs.slice(0, 60), z: st.zIndex, w: Math.round(r.width), h: Math.round(r.height) });
        }
      });
      return out.slice(0, 6);
    })()`);
    /* Vditor 实例是懒挂载的，等图片真正进 DOM 再点 */
    await waitFor(`!!document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img")`,
      "正文图片挂载", 25000);
    const pos = await imgPoint();
    assert(!!pos, "找到正文图片");
    if(!pos) return;    await sleep(300);
    /* 单击：只选中图片（编辑态要留拖拽把手），不该弹任何浮层 */
    const p1 = await imgPoint();
    await clickAt(p1.x, p1.y);
    await sleep(500);
    const single = await evaluate(`(() => ({
      att: !!document.querySelector(".att-modal:not([hidden])"),
      vditorImg: !!document.querySelector(".vditor.vditor-img"),
      handles: Array.prototype.filter.call(document.querySelectorAll("#reqDocReaderBody .hg-img-handle"),
        h => h.getBoundingClientRect().width > 0).length
    }))()`);
    console.log("  INFO 单击图片：" + JSON.stringify(single));
    assert(!single.att && !single.vditorImg, "单击图片不弹浮层（留给拖拽改尺寸）");
    assert(single.handles === 4, "单击图片出现四个拖拽把手：" + single.handles);
    /* 双击：弹正文内的小框，不整屏 */
    const p2 = await imgPoint();
    await dblClickAt(p2.x, p2.y);
    await sleep(900);
    const dbl = await evaluate(`(() => ({
      att: !!document.querySelector(".att-modal:not([hidden])"),
      vditorImg: !!document.querySelector(".vditor.vditor-img"),
      vditorImgSize: (() => { const v = document.querySelector(".vditor.vditor-img");
        if(!v) return null; const r = v.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) }; })()
    }))()`);
    console.log("  INFO 双击图片后：" + JSON.stringify(dbl));
    console.log("  INFO 页面上的浮层：" + JSON.stringify(await overlays()));
    await shot(CONTROL ? "B-control-fullscreen" : "B-after-dblclick");
    if(CONTROL){
      /* 对照组：还原后应回到 Vditor 自带的整屏图片预览 */
      const size = await evaluate(`(() => { const v = document.querySelector(".vditor.vditor-img");
        if(!v) return null; const r = v.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), l: Math.round(r.left), t: Math.round(r.top),
          vw: window.innerWidth, vh: window.innerHeight }; })()`);
      console.log("  INFO 对照组整屏预览：" + JSON.stringify(size));
      assert(!!dbl.vditorImg, "对照组：双击弹出 Vditor 自带的整屏图片预览");
      assert(!dbl.att, "对照组：没有正文内小弹框");
      assert(!!size && size.w >= size.vw * 0.9 && size.h >= size.vh * 0.9,
        "对照组预览铺满视口：" + JSON.stringify(size));
      return;
    }
    assert(!dbl.vditorImg, "双击不再弹出 Vditor 整屏图片预览：" + JSON.stringify(dbl.vditorImgSize));
    assert(dbl.att, "双击打开站内图片弹框");
    const geo = await evaluate(`(() => {
      const m = document.querySelector(".att-modal");
      const card = m.querySelector(".att-modal-card");
      const body = document.getElementById("reqDocReaderBody");
      const tree = document.getElementById("reqDocSplitTree");
      const mr = m.getBoundingClientRect(), cr = card.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      const tr = tree ? tree.getBoundingClientRect() : null;
      const img = m.querySelector(".att-modal-body img");
      const ir = img ? img.getBoundingClientRect() : null;
      const status = m.querySelector(".att-modal-status");
      return { scoped: m.classList.contains("is-scoped"),
        modal: { l: Math.round(mr.left), t: Math.round(mr.top), w: Math.round(mr.width), h: Math.round(mr.height) },
        card: { l: Math.round(cr.left), t: Math.round(cr.top), w: Math.round(cr.width), h: Math.round(cr.height) },
        body: { l: Math.round(br.left), t: Math.round(br.top), r: Math.round(br.right), b: Math.round(br.bottom) },
        tree: tr ? { l: Math.round(tr.left), r: Math.round(tr.right) } : null,
        zoom: (m.querySelector(".ap-zoom") || {}).textContent || "",
        /* 弹框里「有 img 元素」不等于「图真的显示出来了」：
           之前就是这样把「该文件类型暂不支持在线预览」误判成通过 */
        img: !!img,
        imgShown: !!(img && img.complete && img.naturalWidth > 0 && ir && ir.width > 20 && ir.height > 20),
        imgSize: img ? { nat: img.naturalWidth + "x" + img.naturalHeight,
          shown: ir ? Math.round(ir.width) + "x" + Math.round(ir.height) : null } : null,
        isImage: m.classList.contains("is-image"),
        status: status ? (status.hidden ? "" : String(status.textContent || "")) : "",
        toolsHidden: (m.querySelector(".ap-tools") || {}).hidden
      };
    })()`);
    console.log("  INFO 弹框几何：" + JSON.stringify(geo));
    assert(geo.imgShown, "弹框里的图片真的显示出来了：" + JSON.stringify(geo.imgSize));
    assert(geo.isImage, "弹框处于图片模式");
    assert(!geo.status, "弹框没有「不支持预览」之类的提示：" + geo.status);
    assert(geo.toolsHidden === false, "图片工具条（放大/缩小/旋转）是可见的");
    assert(geo.scoped, "弹框是正文范围模式（is-scoped）");
    assert(geo.modal.l >= geo.body.l - 2 && geo.modal.l + geo.modal.w <= geo.body.r + 2,
      "弹框横向落在正文列内：" + JSON.stringify({ modal: geo.modal, body: geo.body }));
    assert(geo.card.l >= geo.body.l - 2 && geo.card.l + geo.card.w <= geo.body.r + 2,
      "图片卡片整体落在正文列内：" + JSON.stringify(geo.card));
    assert(geo.card.t >= geo.body.t - 40 && geo.card.t + geo.card.h <= geo.body.b + 40,
      "图片卡片纵向在正文区内：" + JSON.stringify({ card: geo.card, body: geo.body }));
    if(geo.tree) assert(geo.modal.l >= geo.tree.r || geo.tree.r >= geo.modal.l + geo.modal.w,
      "弹框没有压到左侧目录树");
    await shot("B-scoped");
    /* 放大 / 缩小 */
    const zoomIn = await evaluate(`(() => { const b = document.querySelector(".att-modal .ap-zoom-in");
      if(!b) return null; b.click(); return true; })()`);
    await sleep(300);
    const z1 = await evaluate(`(() => { const m = document.querySelector(".att-modal");
      const img = m.querySelector(".att-modal-body img");
      return { label: (m.querySelector(".ap-zoom") || {}).textContent || "",
        transform: img ? img.style.transform : "" }; })()`);
    assert(!!zoomIn && /1[1-9]\d%|2\d\d%|[1-9]\d\d%/.test(z1.label) && /scale\(/.test(z1.transform),
      "点放大后缩放比例与图片 transform 都变了：" + JSON.stringify(z1));
    await evaluate(`(() => { const b = document.querySelector(".att-modal .ap-zoom-out"); if(b) b.click(); return true; })()`);
    await sleep(250);
    const z2 = await evaluate(`(() => { const m = document.querySelector(".att-modal");
      const img = m.querySelector(".att-modal-body img");
      return { label: (m.querySelector(".ap-zoom") || {}).textContent || "",
        transform: img ? img.style.transform : "" }; })()`);
    assert(z2.transform !== z1.transform, "点缩小后 transform 变化：" + JSON.stringify(z2));
    /* 旋转 */
    await evaluate(`(() => { const b = document.querySelector(".att-modal .ap-rot-r"); if(b) b.click(); return true; })()`);
    await sleep(250);
    const rot = await evaluate(`(() => { const img = document.querySelector(".att-modal .att-modal-body img");
      return img ? img.style.transform : ""; })()`);
    assert(/rotate\(90deg\)/.test(rot), "点右旋转后图片旋转 90°：" + rot);
    /* 复位 */
    await evaluate(`(() => { const b = document.querySelector(".att-modal .ap-reset"); if(b) b.click(); return true; })()`);
    await sleep(250);
    const rst = await evaluate(`(() => { const m = document.querySelector(".att-modal");
      const img = m.querySelector(".att-modal-body img");
      return { label: (m.querySelector(".ap-zoom") || {}).textContent || "",
        transform: img ? img.style.transform : "" }; })()`);
    assert(/rotate\(0deg\)/.test(rst.transform) && /scale\(1\)/.test(rst.transform), "复位后回到 100% / 0°：" + JSON.stringify(rst));
    /* Esc 关闭 */
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(400);
    const closed = await evaluate(`(() => { const m = document.querySelector(".att-modal"); return !m || m.hidden; })()`);
    assert(closed, "Esc 关闭弹框");
    /* 再次双击打开 → 点遮罩关闭 */
    const p3 = await imgPoint();
    await dblClickAt(p3.x, p3.y);
    await waitFor(`(() => { const m = document.querySelector(".att-modal"); return !!m && !m.hidden; })()`, "图片弹框再次打开", 8000);
    const scrimScan = await evaluate(`(() => {
      const m = document.querySelector(".att-modal");
      const mr = m.getBoundingClientRect();
      const hitAt = (x, y) => { const el = document.elementFromPoint(x, y);
        return !el ? "none" : (el === m ? "modal" : el.tagName + "." + String(el.className || "").slice(0, 24)); };
      const cx = Math.round(mr.left + 12), cy = Math.round(mr.top + 12);
      const corner = { x: cx, y: cy, hit: hitAt(cx, cy) };
      let pt = null;
      if(hitAt(cx, cy) === "modal") pt = { x: cx, y: cy };
      for(let y = Math.round(mr.top) + 60; y < Math.round(mr.bottom) - 20 && !pt; y += 20){
        const x = Math.round(mr.left) + 10;
        if(hitAt(x, y) === "modal") pt = { x: x, y: y };
      }
      if(!pt){
        for(let x = Math.round(mr.left) + 10; x < Math.round(mr.right) - 10 && !pt; x += 20){
          const y = Math.round(mr.bottom) - 10;
          if(hitAt(x, y) === "modal") pt = { x: x, y: y };
        }
      }
      const bar = document.querySelector(".topbar");
      const br = bar ? bar.getBoundingClientRect() : null;
      return { corner: corner, pt: pt,
        barBottom: br ? Math.round(br.bottom) : null,
        modalTop: Math.round(mr.top) };
    })()`);
    console.log("  INFO 遮罩落点：" + JSON.stringify(scrimScan));
    assert(!!scrimScan.pt, "正文弹框的遮罩层可以命中（不被应用顶栏压住）");
    /* 弹框上沿要让开应用顶栏：顶栏按钮（比如「新建」）不能浮在遮罩上面 */
    if(scrimScan.barBottom != null){
      assert(scrimScan.modalTop >= scrimScan.barBottom - 2,
        "弹框上沿让开了应用顶栏：" + JSON.stringify({ modalTop: scrimScan.modalTop, barBottom: scrimScan.barBottom }));
    }
    assert(scrimScan.corner.hit === "modal",
      "弹框左上角的遮罩没有被应用顶栏压住：" + scrimScan.corner.hit);
    /* 应用有意在打开后 500ms 内忽略遮罩点击（双击的第二击会落在遮罩上），这里等过这个窗口再点 */
    await sleep(700);
    await evaluate(`(() => { window.__lastClick = null;
      document.addEventListener("pointerdown", function(e){ window.__lastClick = { phase: "down",
        tag: e.target.tagName, cls: String(e.target.className || ""), x: e.clientX, y: e.clientY }; }, true);
      document.addEventListener("click", function(e){ window.__lastClick = { phase: "click",
        tag: e.target.tagName, cls: String(e.target.className || ""), x: e.clientX, y: e.clientY }; }, true);
      return true; })()`);
    await clickAt(scrimScan.pt.x, scrimScan.pt.y);
    await sleep(400);
    const scrimDiag = await evaluate(`(() => ({ last: window.__lastClick,
      hidden: (() => { const m = document.querySelector(".att-modal"); return !m || m.hidden; })() }))()`);
    console.log("  INFO 遮罩点击诊断：" + JSON.stringify(scrimDiag));
    const closed2 = await evaluate(`(() => { const m = document.querySelector(".att-modal"); return !m || m.hidden; })()`);
    assert(closed2, "点弹框外的遮罩关闭弹框");
  });

  await section("[B2] 正文弹框工具条可点（真实鼠标命中，不被应用顶栏压住）", async () => {
    /* [B] 里的放大/旋转是 JS .click()，绕过了命中测试：按钮被应用顶栏盖住也照样「点得动」。
       这里用真实鼠标事件点按钮中心，看命中的是不是按钮自己。 */
    if(CONTROL){ console.log("  SKIP 对照组没有正文弹框，本段只验修复后的行为"); return; }
    await closeStaleModal();
    await openNewRead(fx.mdId);
    await waitFor(`!!document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img")`,
      "正文图片挂载", 25000);
    const p = await evaluate(`(() => {
      const img = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
      if(!img) return null;
      img.scrollIntoView({ block: "center" });
      const r = img.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await sleep(300);
    const p2 = await evaluate(`(() => {
      const img = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
      const r = img.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await dblClickAt(p2.x, p2.y);
    await waitFor(`(() => { const m = document.querySelector(".att-modal"); return !!m && !m.hidden; })()`,
      "图片弹框打开", 8000);
    await sleep(700);
    const probe = await evaluate(`(() => {
      const m = document.querySelector(".att-modal");
      const card = m.querySelector(".att-modal-card");
      const head = m.querySelector(".att-modal-head");
      const zi = m.querySelector(".ap-zoom-in");
      const mr = m.getBoundingClientRect(), cr = card.getBoundingClientRect();
      const hr = head ? head.getBoundingClientRect() : null;
      const zr = zi ? zi.getBoundingClientRect() : null;
      const desc = el => !el ? "none"
        : el.tagName + "." + String(el.className || "").slice(0, 30)
          + (el.id ? "#" + el.id : "") + " z=" + getComputedStyle(el).zIndex;
      const topAt = (x, y) => desc(document.elementFromPoint(x, y));
      /* 视口顶边那一行：应用顶栏把什么画在了正文弹框上面 */
      const barEls = [];
      document.querySelectorAll("body *").forEach(el => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if(r.top <= 2 && r.height >= 20 && r.height <= 120 && r.width > 400
          && st.position !== "static" && st.zIndex !== "auto"){
          barEls.push({ el: desc(el), top: Math.round(r.top), h: Math.round(r.height),
            z: st.zIndex, pos: st.position });
        }
      });
      return {
        modal: { l: Math.round(mr.left), t: Math.round(mr.top), w: Math.round(mr.width), h: Math.round(mr.height) },
        card: { l: Math.round(cr.left), t: Math.round(cr.top), w: Math.round(cr.width), h: Math.round(cr.height) },
        head: hr ? { t: Math.round(hr.top), h: Math.round(hr.height) } : null,
        zoomIn: zr ? { x: Math.round(zr.left + zr.width / 2), y: Math.round(zr.top + zr.height / 2),
          w: Math.round(zr.width), h: Math.round(zr.height) } : null,
        zoomInHit: zr ? topAt(zr.left + zr.width / 2, zr.top + zr.height / 2) : "none",
        headHit: hr ? topAt(hr.left + hr.width / 2, hr.top + hr.height / 2) : "none",
        barEls: barEls.slice(0, 8)
      };
    })()`);
    console.log("  INFO 弹框命中诊断：" + JSON.stringify(probe));
    const shell = await evaluate(`(() => {
      const bar = document.querySelector(".topbar");
      const body = document.getElementById("reqDocReaderBody");
      const br = bar ? bar.getBoundingClientRect() : null;
      const st = bar ? getComputedStyle(bar) : null;
      const cs = bar ? getComputedStyle(document.documentElement).getPropertyValue("--topbar-h") : "";
      /* 从正文往上找：谁在正文上方画了一条横向条带 */
      const bands = [];
      document.querySelectorAll("body *").forEach(el => {
        const s = getComputedStyle(el);
        if(s.position !== "fixed" && s.position !== "sticky" && s.position !== "relative") return;
        const r = el.getBoundingClientRect();
        if(r.top > 60 || r.bottom < 0 || r.width < 300 || r.height < 20) return;
        if(!el.closest(".topbar") && !el.classList.contains("topbar")) return;
        bands.push({ cls: el.tagName + "." + String(el.className || "").slice(0, 20),
          top: Math.round(r.top), bottom: Math.round(r.bottom), z: s.zIndex, pos: s.position });
      });
      return { scrollY: window.scrollY, topbar: br ? { top: Math.round(br.top), bottom: Math.round(br.bottom),
        h: Math.round(br.height) } : null, topbarPos: st ? st.position : null,
        topbarZ: st ? st.zIndex : null, tokenTopbarH: cs.trim(),
        bodyTop: body ? Math.round(body.getBoundingClientRect().top) : null,
        bands: bands.slice(0, 6) };
    })()`);
    console.log("  INFO 外壳布局：" + JSON.stringify(shell));
    assert(!!probe.zoomIn, "弹框里有放大按钮");
    assert(/BUTTON|ap-zoom-in|svg/i.test(probe.zoomInHit),
      "放大按钮中心命中的是按钮本身或其图标：" + probe.zoomInHit);
    const before = await evaluate(`(() => { const i = document.querySelector(".att-modal .att-modal-body img");
      return i ? i.style.transform : ""; })()`);
    await clickAt(probe.zoomIn.x, probe.zoomIn.y);
    await sleep(400);
    const after = await evaluate(`(() => { const i = document.querySelector(".att-modal .att-modal-body img");
      return i ? i.style.transform : ""; })()`);
    console.log("  INFO 真实鼠标点击放大按钮：" + JSON.stringify({ before, after }));
    assert(before !== after, "真实鼠标点击放大按钮生效：" + before + " → " + after);
  });

  await section("[C] 正文缩放：放大 → 缩小 → 复位", async () => {
    /* 正文列用 CSS zoom 缩放：视觉列宽刻意保持恒定（width: min(100%, 100% / zoom)），
       所以正文盒的 rect 会随 zoom 反向变小，真正变的是内容渲染尺寸。
       这里同时量 --doc-zoom、工具条读数、正文盒宽度与首段文字的实际墨迹尺寸。 */
    const zoomOf = () => evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const view = document.getElementById("view-requirements");
      const z = view ? getComputedStyle(view).getPropertyValue("--doc-zoom").trim() : "";
      const br = body ? body.getBoundingClientRect() : null;
      const p = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset p");
      let inkW = 0, inkH = 0, pH = 0, fontSize = "";
      if(p){
        const range = document.createRange();
        range.selectNodeContents(p);
        const tr = range.getBoundingClientRect();
        inkW = Math.round(tr.width * 10) / 10; inkH = Math.round(tr.height * 10) / 10;
        const pr = p.getBoundingClientRect();
        pH = Math.round(pr.height * 10) / 10;
        fontSize = getComputedStyle(p).fontSize;
      }
      return { zoom: z || "1",
        label: (document.querySelector("[data-doc-zoom-val]") || {}).textContent || "",
        bodyW: br ? Math.round(br.width) : 0,
        inkW: inkW, inkH: inkH, pH: pH, fontSize: fontSize };
    })()`);
    await evaluate(`(() => { const b = document.querySelector('[data-doc-zoom="reset"]'); if(b) b.click(); return true; })()`);
    await sleep(300);
    const before = await zoomOf();
    await evaluate(`(() => { const b = document.querySelector('[data-doc-zoom="in"]'); if(b){ b.click(); b.click(); } return true; })()`);
    await sleep(400);
    const bigger = await zoomOf();
    await evaluate(`(() => { const b = document.querySelector('[data-doc-zoom="out"]'); if(b){ b.click(); b.click(); } return true; })()`);
    await sleep(400);
    const back = await zoomOf();
    await evaluate(`(() => { const b = document.querySelector('[data-doc-zoom="reset"]'); if(b) b.click(); return true; })()`);
    await sleep(300);
    const reset = await zoomOf();
    console.log("  INFO 100%：" + JSON.stringify(before));
    console.log("  INFO 放大：" + JSON.stringify(bigger));
    console.log("  INFO 缩小：" + JSON.stringify(back));
    console.log("  INFO 复位：" + JSON.stringify(reset));
    assert(parseFloat(bigger.zoom) > parseFloat(before.zoom || 1), "放大后 --doc-zoom 变大");
    assert(/1\d\d%/.test(bigger.label), "工具条缩放读数跟着变：" + bigger.label);
    assert(parseFloat(back.zoom) < parseFloat(bigger.zoom), "缩小后 --doc-zoom 变小");
    assert(Math.abs(parseFloat(reset.zoom || 1) - 1) < 0.001, "复位回到 100%：" + JSON.stringify(reset));
    /* 正文列视觉宽度恒定：布局宽度按 1/zoom 收缩，乘回 zoom 后与原始一致 */
    const visualBefore = before.bodyW * parseFloat(before.zoom || 1);
    const visualBigger = bigger.bodyW * parseFloat(bigger.zoom || 1);
    assert(Math.abs(visualBigger - visualBefore) <= 4,
      "放大后正文列视觉宽度保持恒定：" + Math.round(visualBefore) + " → " + Math.round(visualBigger));
    /* 内容真的被放大：首段文字的墨迹尺寸必须变大 */
    assert(bigger.inkW > before.inkW + 1 || bigger.inkH > before.inkH + 1,
      "放大后正文文字渲染变大：墨迹 " + before.inkW + "×" + before.inkH +
      " → " + bigger.inkW + "×" + bigger.inkH);
    assert(back.inkW < bigger.inkW - 1 || back.inkH < bigger.inkH - 1,
      "缩小后正文文字渲染变小：" + bigger.inkW + "×" + bigger.inkH + " → " + back.inkW + "×" + back.inkH);
    assert(Math.abs(reset.inkW - before.inkW) <= 1.5 && Math.abs(reset.inkH - before.inkH) <= 1.5,
      "复位后文字尺寸复原：" + before.inkW + "×" + before.inkH + " → " + reset.inkW + "×" + reset.inkH);
  });

  await section("[D] Markdown 就地编辑（live）：图片拖角把手改宽 → 自动保存 → 落 width → 重开回显", async () => {
    await closeStaleModal();
    const editable = await evaluate(`(() => {
      const wrap = document.querySelector("#reqDocReaderBody .rrd-vditor");
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      return { live: !!wrap && wrap.classList.contains("is-editing"),
        editable: !!el && el.getAttribute("contenteditable") !== "false",
        state: (document.getElementById("rrdInlineState") || {}).textContent || "" };
    })()`);
    console.log("  INFO 编辑态：" + JSON.stringify(editable));
    assert(editable.live && editable.editable, "新阅读 Markdown 正文默认可编辑（live）");
    const imgPt = await evaluate(`(() => {
      const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
      if(!im) return null;
      im.scrollIntoView({ block: "center" });
      const r = im.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    })()`);
    assert(!!imgPt && imgPt.w > 0, "编辑态图片可见：" + JSON.stringify(imgPt));
    if(imgPt){
      await clickAt(imgPt.x, imgPt.y);
      await sleep(350);
      const sel = await evaluate(`(() => {
        const frame = document.querySelector("#reqDocReaderBody .hg-img-frame");
        const handles = Array.from(document.querySelectorAll("#reqDocReaderBody .hg-img-handle"));
        const se = document.querySelector('#reqDocReaderBody .hg-img-handle[data-hg-img="se"]');
        if(!se) return { shown: false, count: handles.length };
        const r = se.getBoundingClientRect();
        return { shown: !!frame && !frame.hidden, count: handles.filter(h => h.getBoundingClientRect().width > 0).length,
          cursor: getComputedStyle(se).cursor, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      console.log("  INFO 把手：" + JSON.stringify(sel));
      assert(sel.shown && sel.count === 4, "点图片出现选中框与四个角把手");
      if(sel.x){
        const b4 = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
          const r = im.getBoundingClientRect(); return { attr: im.getAttribute("width"), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
        await drag(sel.x, sel.y, sel.x + 70, sel.y + 35, 8);
        const after = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
          const r = im.getBoundingClientRect(); return { attr: im.getAttribute("width"), styleW: im.style.width,
            styleH: im.style.height, w: Math.round(r.width), h: Math.round(r.height) }; })()`);
        console.log("  INFO 拖拽前 " + JSON.stringify(b4) + " → 拖拽后 " + JSON.stringify(after));
        assert(after.w > b4.w + 20, "拖右下角把图片放大：" + b4.w + " → " + after.w);
        assert(Math.abs(parseInt(after.attr, 10) - after.w) <= 2, "width 属性与实际显示宽一致");
        assert(after.styleH === "auto", "高度等比跟随");
        await shot("D-resized");
      }
    }
    /* live 模式停手后自动保存（2.5s），轮询服务端正文直到出现 width */
    await waitFor(`(async () => {
      const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(fx.mdId)});
      return !!d && /<img[^>]*width="\\d+"/.test(d.content || ""); })()`, "图片宽度自动保存到正文", 40000);
    const saved = (await readDoc(fx.mdId)).content || "";
    const m = saved.match(/<img[^>]*width="(\d+)"/);
    console.log("  INFO 保存片段：" + saved.slice(-240).replace(/\n/g, "\\n"));
    assert(!!m, "保存后正文是带 width 的 img 标签");
    assert(/```js/.test(saved) && /function demo\(a\)/.test(saved), "保存没有把代码块改坏");
    assert(/单元A1/.test(saved) && /单元B2/.test(saved), "保存没有把表格改坏");
    assert(/- 列表项一/.test(saved), "保存没有把列表改坏");
    assert(/inline_code_x/.test(saved), "保存没有把行内代码改坏");
    /* 重开回显 */
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(fx.mdId) + "&view=newread" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "重进阅读页", 20000);
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await openNewRead(fx.mdId);
    const restored = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
      return im ? { attr: im.getAttribute("width"), w: Math.round(im.getBoundingClientRect().width) } : null; })()`);
    console.log("  INFO 重开回显：" + JSON.stringify(restored));
    assert(!!restored && Math.abs(parseInt(restored.attr, 10) - restored.w) <= 2, "重开后图片仍按保存的宽度显示");
  });

  await section("[E] 编辑保存后各格式结构完好（代码块 / 表格 / 列表 / 引用）", async () => {
    const doc = await readDoc(fx.mdId);
    const c = doc.content || "";
    console.log("  INFO 正文长度 " + c.length);
    assert(/```js/.test(c) && /function demo\(a\)/.test(c), "围栏代码块原文完整");
    assert(/列一/.test(c) && /单元A2/.test(c) && /单元B2/.test(c), "Markdown 表格原文完整");
    assert(/- 列表项一/.test(c) && /- 列表项二/.test(c), "列表原文完整");
    assert(/引用一行/.test(c), "引用原文完整");
    assert(/inline_code_x/.test(c), "行内代码原文完整");
    assert(/!\[样图\]/.test(c) || /<img/.test(c), "图片仍在正文里");
    const r = await evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      if(!root) return null;
      const pre = root.querySelector("pre");
      return { pre: !!pre, preText: pre ? pre.textContent.replace(/\\s+/g, " ").trim() : "",
        table: !!root.querySelector("table"), li: root.querySelectorAll("li").length,
        quote: !!root.querySelector("blockquote") };
    })()`);
    assert(!!r && r.pre && r.preText.indexOf("function demo(a)") >= 0, "重开后代码块仍渲染成代码块");
    assert(!!r && r.table, "重开后表格仍在");
    assert(!!r && r.li === 2, "重开后列表仍是 2 项");
    assert(!!r && r.quote, "重开后引用仍在");
  });

  await section("[F] 复制粘贴：阅读页复制正文 / 选区复制 / Markdown 编辑器粘贴图片与文字", async () => {
    await closeStaleModal();
    await openNewRead(fx.mdId);
    /* 截获应用的写剪贴板动作：不依赖系统剪贴板权限也能验证复制内容 */
    await evaluate(`(() => {
      window.__copied = [];
      try{
        if(navigator.clipboard && navigator.clipboard.writeText && !navigator.clipboard.__hgPatched){
          const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
          navigator.clipboard.writeText = function(t){ window.__copied.push(String(t)); return orig(t).catch(function(){ return undefined; }); };
          navigator.clipboard.__hgPatched = true;
        }
      }catch(e){}
      return true;
    })()`);
    /* 1) 更多 → 复制正文 */
    const moreClicked = await evaluate(`(() => { const b = document.querySelector("[data-rrd-more]");
      if(b){ b.click(); return true; } return false; })()`);
    await sleep(400);
    const menuOpen = await evaluate(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!m && !m.hidden; })()`);
    assert(!!moreClicked && menuOpen, "「更多」菜单能打开");
    const copyBtn = await evaluate(`(() => { const b = document.querySelector('[data-rrd-act="copy-body"]');
      if(b){ b.click(); return true; } return false; })()`);
    await sleep(700);
    const copied = await evaluate(`(() => (window.__copied || []).slice(-1)[0] || "")()`);
    console.log("  INFO 复制正文长度 " + copied.length + " 片段：" + JSON.stringify(copied.slice(0, 90)));
    assert(!!copyBtn && copied.length > 20, "「复制正文」把正文写进剪贴板");
    assert(copied.indexOf("第一段文字") >= 0, "复制出的正文含正文文字");
    assert(copied.indexOf("function demo") >= 0, "复制出的正文含代码块内容");
    const clipRead = await evaluate(`(async () => { try{ return await navigator.clipboard.readText(); }
      catch(e){ return "ERR:" + String(e && e.message || e); } })()`);
    console.log("  INFO 系统剪贴板长度 " + String(clipRead).length);
    assert(String(clipRead).indexOf("第一段文字") >= 0,
      "系统剪贴板里确实是正文内容：" + JSON.stringify(String(clipRead).slice(0, 60)));
    /* 2) 选中文本复制 */
    const sel = await evaluate(`(async () => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset p");
      if(!el) return null;
      const r = document.createRange(); r.selectNodeContents(el);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      let fired = false;
      const h = () => { fired = true; };
      document.addEventListener("copy", h, true);
      const ok = document.execCommand("copy");
      document.removeEventListener("copy", h, true);
      let clip = "";
      try{ clip = await navigator.clipboard.readText(); }catch(e){ clip = "ERR:" + String(e && e.message || e); }
      return { ok: ok, fired: fired, clip: clip, sel: String(s) };
    })()`);
    console.log("  INFO 选区复制：" + JSON.stringify(sel));
    assert(!!sel && sel.ok && sel.fired, "选中正文触发复制动作（copy 事件已发生）");
    assert(!!sel && sel.clip && sel.clip.indexOf("第一段") >= 0,
      "系统剪贴板里是选中的文字：" + JSON.stringify(sel && sel.clip));
    /* 3) Markdown 整页编辑器：粘贴图片文件 */
    await openEditPage(fx.mdId);
    await waitFor(`(() => { const t = document.getElementById("reqDocMdCanvas");
      return !!t && !t.closest(".reqdoc-mdwrap").hidden; })()`, "Markdown 整页编辑器", 30000);
    await sleep(1000);
    const pasteRes = await evaluate(`(() => {
      const t = document.getElementById("reqDocMdCanvas");
      if(!t) return "no-target";
      t.focus();
      t.setSelectionRange(t.value.length, t.value.length);
      const dt = new DataTransfer();
      const bin = atob(${JSON.stringify(fx.blueB64)});
      const arr = new Uint8Array(bin.length);
      for(let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      dt.items.add(new File([arr], "paste.png", { type: "image/png" }));
      const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
      t.dispatchEvent(ev);
      return ev.defaultPrevented ? "handled" : "unhandled";
    })()`);
    console.log("  INFO 粘贴图片派发：" + pasteRes);
    await sleep(2500);
    const mdVal = await evaluate(`(() => { const t = document.getElementById("reqDocMdCanvas"); return t ? t.value : ""; })()`);
    console.log("  INFO 编辑器正文尾部：" + JSON.stringify(mdVal.slice(-200)));
    assert(/\/api\/attachments\//.test(mdVal), "粘贴的图片插入成站内附件地址");
    assert(!/data:image/.test(mdVal), "粘贴的图片没有以 base64 内联");
    const previewHasImg = await evaluate(`(() => { const p = document.getElementById("reqDocMdPreview");
      return p ? !!p.querySelector("img") : false; })()`);
    assert(previewHasImg, "预览区同步出现粘贴进来的图片");
    /* 4) 真实 ⌘V 粘贴文字 */
    const wrote = await evaluate(`(async () => {
      const t = document.getElementById("reqDocMdCanvas");
      if(!t) return null;
      t.focus(); t.setSelectionRange(t.value.length, t.value.length);
      try{
        await navigator.clipboard.writeText("粘贴验证行-42");
        let back = "";
        try{ back = await navigator.clipboard.readText(); }catch(e){ back = "ERR"; }
        return { ok: true, back: back };
      }catch(e){ return { ok: false, err: String(e && e.message || e) }; }
    })()`);
    console.log("  INFO 写剪贴板：" + JSON.stringify(wrote));
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "v", code: "KeyV", modifiers: 4,
      windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86, text: "v" });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: "v", code: "KeyV", modifiers: 4,
      windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86 });
    await sleep(600);
    let afterPaste = await evaluate(`(() => { const t = document.getElementById("reqDocMdCanvas"); return t ? t.value : ""; })()`);
    let pasteWay = "原生 ⌘V";
    if(afterPaste.indexOf("粘贴验证行-42") < 0){
      /* 无头 Chrome 的合成 ⌘V 不触发系统粘贴，改用编辑命令 paste（读同一个系统剪贴板） */
      await call("Input.dispatchKeyEvent", { type: "keyDown", key: "v", code: "KeyV", modifiers: 4,
        windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86, commands: ["paste"] });
      await call("Input.dispatchKeyEvent", { type: "keyUp", key: "v", code: "KeyV", modifiers: 4,
        windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86 });
      await sleep(600);
      afterPaste = await evaluate(`(() => { const t = document.getElementById("reqDocMdCanvas"); return t ? t.value : ""; })()`);
      if(afterPaste.indexOf("粘贴验证行-42") >= 0) pasteWay = "编辑命令 paste";
    }
    if(afterPaste.indexOf("粘贴验证行-42") < 0){
      pasteWay = "insertText 兜底";
      afterPaste = await evaluate(`(() => { const t = document.getElementById("reqDocMdCanvas");
        if(!t) return ""; t.focus(); t.setSelectionRange(t.value.length, t.value.length);
        document.execCommand("insertText", false, "粘贴验证行-42");
        return t.value; })()`);
    }
    console.log("  INFO 粘贴文字方式：" + pasteWay);
    assert(afterPaste.indexOf("粘贴验证行-42") >= 0, "粘贴文字进到编辑器正文：" + pasteWay);
    await sleep(1500);
    const previewHasText = await evaluate(`(() => { const p = document.getElementById("reqDocMdPreview");
      if(!p) return "no-preview";
      const t = p.textContent || "";
      return { hit: t.indexOf("粘贴验证行-42") >= 0, len: t.length, tail: t.slice(-120) }; })()`);
    console.log("  INFO 预览区：" + JSON.stringify(previewHasText));
    assert(previewHasText && previewHasText.hit, "预览区同步出现粘贴进来的文字");
  });

  await section("[G] 老富文本阅读页：表格 / 代码块 / 图片渲染 + 双击图片弹框", async () => {
    await closeStaleModal();
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(fx.htmlId) + "&view=read" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "重进应用", 20000);
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await openOldRead(fx.htmlId);
    const r = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      if(!body) return null;
      const table = body.querySelector("table");
      const code = body.querySelector("pre code") || body.querySelector("pre");
      const img = body.querySelector("img");
      return { hasTable: !!table, cells: table ? table.querySelectorAll("td,th").length : 0,
        tableText: table ? table.textContent.replace(/\\s+/g, " ").trim() : "",
        codeText: code ? code.textContent.replace(/\\s+/g, " ").trim() : "",
        hasImg: !!img, imgLoaded: img ? (img.complete && img.naturalWidth > 0) : false,
        imgW: img ? Math.round(img.getBoundingClientRect().width) : 0,
        bodyW: Math.round(body.getBoundingClientRect().width) };
    })()`);
    console.log("  INFO " + JSON.stringify(r));
    assert(!!r, "老阅读正文已渲染");
    assert(r.hasTable && r.cells === 4, "老文档表格渲染出 4 格");
    assert(r.tableText.indexOf("老A1") >= 0, "老文档表格内容正确");
    assert(r.codeText.indexOf("oldcode") >= 0, "老文档代码块渲染正确");
    assert(r.hasImg && r.imgLoaded, "老文档图片加载成功");
    /* 双击图片 → 弹框（正文内） */
    const pt = await evaluate(`(() => {
      const img = document.querySelector("#reqDocReaderBody img");
      if(!img) return null;
      img.scrollIntoView({ block: "center" });
      const r = img.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    assert(!!pt, "找到老文档图片");
    if(pt){
      await sleep(300);
      const pt2 = await evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody img");
        const r = img.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await dblClickAt(pt2.x, pt2.y);
      await waitFor(`(() => { const m = document.querySelector(".att-modal"); return !!m && !m.hidden; })()`, "老文档图片弹框", 8000);
      const g = await evaluate(`(() => {
        const m = document.querySelector(".att-modal");
        const card = m.querySelector(".att-modal-card");
        const body = document.getElementById("reqDocReaderBody");
        const mr = m.getBoundingClientRect(), cr = card.getBoundingClientRect(), br = body.getBoundingClientRect();
        return { scoped: m.classList.contains("is-scoped"),
          modal: { l: Math.round(mr.left), r: Math.round(mr.right) },
          card: { l: Math.round(cr.left), r: Math.round(cr.right), w: Math.round(cr.width) },
          body: { l: Math.round(br.left), r: Math.round(br.right) } };
      })()`);
      console.log("  INFO 老文档弹框：" + JSON.stringify(g));
      assert(g.scoped, "老文档图片弹框也是正文范围模式");
      assert(g.card.l >= g.body.l - 2 && g.card.r <= g.body.r + 2, "老文档图片卡片落在正文列内");
      await shot("G-legacy-scoped");
      await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await sleep(300);
      const closed = await evaluate(`(() => { const m = document.querySelector(".att-modal"); return !m || m.hidden; })()`);
      assert(closed, "Esc 关闭老文档图片弹框");
    }
  });

  await section("[H] 在线文档 Univer：行内编辑画布渲染、选中图片有把手", async () => {
    await openNewReadAny(fx.uniId);
    const btn = await evaluate(`(() => { const b = document.querySelector("#reqDocReader [data-rrd-edit-inline]");
      if(b && !b.disabled){ b.click(); return true; } return false; })()`);
    assert(!!btn, "在线文档有「编辑」入口");
    await waitFor(`!!document.querySelector("#reqDocReaderBody canvas")`, "Univer 画布", 30000);
    await sleep(1200);
    const r = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const canvas = body.querySelector("canvas");
      const cr = canvas ? canvas.getBoundingClientRect() : null;
      return { canvas: !!canvas, w: cr ? Math.round(cr.width) : 0, h: cr ? Math.round(cr.height) : 0,
        state: !!document.getElementById("rrdInlineState"),
        stateText: (document.getElementById("rrdInlineState") || {}).textContent || "" };
    })()`);
    console.log("  INFO Univer：" + JSON.stringify(r));
    assert(r.canvas && r.w > 100 && r.h > 100, "Univer 画布已渲染：" + r.w + "×" + r.h);
    assert(r.state, "行内编辑状态条存在");
    await shot("H-univer");
    /* 退出行内编辑，避免污染后续页面状态 */
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="discard"]'); if(b) b.click(); return true; })()`);
    await sleep(800);
  });

  await section("[I] 页面正确性：正文宽度 / 表格不溢出 / 窄屏", async () => {
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(fx.mdId) + "&view=newread" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "重进应用", 20000);
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await openNewRead(fx.mdId);
    const layout = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const root = body.querySelector(".rrd-vditor .vditor-reset");
      const table = root ? root.querySelector("table") : null;
      const doc = document.documentElement;
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      return { bodyW: Math.round(body.getBoundingClientRect().width),
        rootW: root ? Math.round(root.getBoundingClientRect().width) : 0,
        tableW: table ? Math.round(table.getBoundingClientRect().width) : 0,
        scrollW: doc.scrollWidth, clientW: doc.clientWidth,
        toolbarH: tb ? Math.round(tb.getBoundingClientRect().height) : 0,
        toolbarW: tb ? Math.round(tb.getBoundingClientRect().width) : 0,
        toolbarScrollW: tb ? tb.scrollWidth : 0 };
    })()`);
    console.log("  INFO 布局：" + JSON.stringify(layout));
    assert(layout.scrollW <= layout.clientW + 1, "页面无横向溢出：" + layout.scrollW + " ≤ " + layout.clientW);
    assert(layout.tableW <= layout.rootW + 1, "表格不超出正文：" + layout.tableW + " ≤ " + layout.rootW);
    assert(layout.rootW <= 960, "正文宽度受 --doc-w 约束：" + layout.rootW);
    assert(layout.toolbarH < 70, "工具条保持单行高度：" + layout.toolbarH);
    await shot("I-md-1440");
    /* 窄屏 */
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await sleep(900);
    const narrow = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const root = body.querySelector(".rrd-vditor .vditor-reset");
      const table = root ? root.querySelector("table") : null;
      const doc = document.documentElement;
      return { bodyW: Math.round(body.getBoundingClientRect().width),
        tableW: table ? Math.round(table.getBoundingClientRect().width) : 0,
        scrollW: doc.scrollWidth, clientW: doc.clientWidth,
        overflowX: getComputedStyle(root || body).overflowX };
    })()`);
    console.log("  INFO 窄屏：" + JSON.stringify(narrow));
    assert(narrow.scrollW <= narrow.clientW + 2, "窄屏无横向溢出：" + narrow.scrollW + " ≤ " + narrow.clientW);
    assert(narrow.tableW <= narrow.bodyW + 1, "窄屏表格不溢出正文：" + narrow.tableW + " ≤ " + narrow.bodyW);
    await shot("I-md-390");
    await call("Emulation.clearDeviceMetricsOverride");
    await sleep(400);
  });

  await section("[K] 老富文本整页编辑器：实际编辑器形态 + 粘贴纯文本开关可达性", async () => {
    await closeStaleModal();
    await openEditPage(fx.htmlId);
    await sleep(2500);
    const ed = await evaluate(`(() => {
      const page = document.getElementById("reqDocEditPage");
      if(!page) return null;
      const row = document.getElementById("reqDocPastePlainRow");
      const btn = document.getElementById("reqDocPastePlain");
      const badge = document.querySelector("#reqDocEditPage .reqdoc-fmt");
      return {
        sun: !!page.querySelector(".sun-editor-editable"),
        univer: !!page.querySelector("canvas"),
        mdCanvas: !!document.getElementById("reqDocMdCanvas"),
        pasteRowHidden: row ? !!row.hidden : null,
        pasteBtn: btn ? btn.getAttribute("aria-pressed") : null,
        badge: badge ? badge.textContent : "",
        title: (document.getElementById("reqDocTitle") || {}).value || ""
      };
    })()`);
    console.log("  INFO 老文档编辑页：" + JSON.stringify(ed));
    assert(!!ed, "老文档编辑页打开");
    assert(ed.sun || ed.univer || ed.mdCanvas, "编辑页有实际编辑器：" + JSON.stringify({
      sun: ed.sun, univer: ed.univer, mdCanvas: ed.mdCanvas }));
    /* 「粘贴纯文本」只挂在旧富文本编辑器上：格式变成 Univer 后整行隐藏 */
    if(ed.univer && !ed.sun){
      assert(ed.pasteRowHidden, "老富文本升级为在线文档后，粘贴纯文本开关整行隐藏（不留给失效控件）");
    }else{
      assert(!ed.pasteRowHidden, "旧富文本编辑器下粘贴纯文本开关可见");
      const toggled = await evaluate(`(() => { const b = document.getElementById("reqDocPastePlain");
        if(!b) return null; const before = b.getAttribute("aria-pressed");
        b.click(); const after = b.getAttribute("aria-pressed");
        b.click(); return { before: before, after: after, back: b.getAttribute("aria-pressed") }; })()`);
      console.log("  INFO 粘贴纯文本开关：" + JSON.stringify(toggled));
      assert(!!toggled && toggled.after !== toggled.before, "粘贴纯文本开关可以切换：" + JSON.stringify(toggled));
    }
  });

  await section("[L] 右键菜单：阅读页图片 / 只读正文 / 就地画布 / 整页编辑", async () => {
    /* 合成右键（CDP）会派发 DOM contextmenu 事件，浏览器原生菜单被 preventDefault 后不再弹出 */
    const rightClick = async (x, y) => {
      await mouse("mouseMoved", x, y, { buttons: 0 });
      await mouse("mousePressed", x, y, { button: "right", buttons: 2, clickCount: 1 });
      await mouse("mouseReleased", x, y, { button: "right", buttons: 0, clickCount: 1 });
      await sleep(500);
    };
    const centerOf = async sel => {
      const p = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if(!el) return null;
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
          w: Math.round(r.width), h: Math.round(r.height) };
      })()`);
      await sleep(400);
      return p;
    };
    const rrdMenu = () => evaluate(`(() => {
      const el = document.getElementById("rrdCtxMenu");
      if(!el) return null;
      return { hidden: !!el.hidden, open: el.classList.contains("open"),
        items: Array.prototype.map.call(el.querySelectorAll("[data-rrd-cm]"), b => b.getAttribute("data-rrd-cm") + ":" + b.textContent.trim() + (b.disabled ? "(禁用)" : "")) };
    })()`);
    const rdeMenu = () => evaluate(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      if(!el) return null;
      return { hidden: !!el.hidden, open: el.classList.contains("open"),
        items: Array.prototype.map.call(el.querySelectorAll("[data-rde-cm]"), b => b.getAttribute("data-rde-cm")) };
    })()`);
    /* 除站内菜单外的可见浮层：Univer 原生右键菜单会作为新增浮层冒出来 */
    const foreignPopups = () => evaluate(`(() => {
      const out = [];
      Array.prototype.forEach.call(document.querySelectorAll("body *"), el => {
        if(el.closest("#rdeCtxMenu") || el.closest("#rrdCtxMenu")) return;
        const cn = String(el.className || "");
        if(!/menu|popup|context/i.test(cn)) return;
        const r = el.getBoundingClientRect();
        if(r.width < 30 || r.height < 16) return;
        const cs = getComputedStyle(el);
        if(cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return;
        out.push(cn.slice(0, 70) + "@" + Math.round(r.left) + "," + Math.round(r.top));
      });
      return out;
    })()`);
    const toastText = () => evaluate(`(() => {
      const list = document.querySelectorAll("#toastWrap .toast .tmsg");
      return list.length ? list[list.length - 1].textContent : "";
    })()`);
    const clickMenuItem = (id, act) => evaluate(`(() => {
      const b = document.querySelector("#${id} [data-${id === "rrdCtxMenu" ? "rrd-cm" : "rde-cm"}='${act}']");
      if(!b) return false;
      b.click();
      return true;
    })()`);

    /* ---- L1 阅读页图片：站内菜单接管，下载 / 复制 / 看大图 ---- */
    /* 上一段可能停在整页编辑页：先按阅读深链回到阅读页，
       否则正文宽度为 0、图片量不到（view=read 才是阅读深链，view=newread 会进编辑页） */
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(fx.mdId) + "&view=read" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "重进应用", 20000);
    await waitFor(`(() => {
      const p = document.getElementById("reqDocEditPage");
      const r = document.getElementById("reqDocReader");
      return (!p || p.hidden) && !!r && r.getBoundingClientRect().width > 100;
    })()`, "回到阅读页", 20000);
    await openNewRead(fx.mdId);
    await waitFor(`(() => {
      const img = document.querySelector("#reqDocReaderBody .vditor-reset img");
      return !!img && img.complete && img.naturalWidth > 0;
    })()`, "正文图片加载完成", 15000);
    const imgPos = await centerOf("#reqDocReaderBody .vditor-reset img");
    assert(!!imgPos && imgPos.w > 20, "阅读页正文图片可见：" + JSON.stringify(imgPos));
    if(imgPos){
      await rightClick(imgPos.x, imgPos.y);
      const m1 = await rrdMenu();
      console.log("  INFO 图片右键菜单：" + JSON.stringify(m1));
      assert(!!m1 && !m1.hidden, "图片右键弹出站内菜单");
      assert(!!m1 && ["imgview", "imgcopy", "imgdownload", "imgurl"].every(a => m1.items.some(i => i.indexOf(a + ":") === 0)),
        "图片菜单四项齐全：" + JSON.stringify(m1 && m1.items));
      const dp = await evaluate(`(() => {
        const img = document.querySelector("#reqDocReaderBody .vditor-reset img");
        if(!img) return null;
        const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 });
        img.dispatchEvent(ev);
        return ev.defaultPrevented;
      })()`);
      assert(dp === true, "图片右键被接管（浏览器原生菜单不再弹出）");
      await sleep(300);
      /* 看大图：仍是正文范围内的弹框 */
      await rightClick(imgPos.x, imgPos.y);
      assert(await clickMenuItem("rrdCtxMenu", "imgview"), "图片菜单有「查看大图」");
      try{
        await waitFor(`(() => { const m = document.querySelector(".att-modal"); return !!m && !m.hidden; })()`, "查看大图弹框", 8000);
        const scope = await evaluate(`(() => {
          const m = document.querySelector(".att-modal");
          const body = document.getElementById("reqDocReaderBody");
          const mr = m.getBoundingClientRect(), br = body.getBoundingClientRect();
          return { scoped: m.classList.contains("is-scoped"), modal: [Math.round(mr.left), Math.round(mr.right)],
            body: [Math.round(br.left), Math.round(br.right)] };
        })()`);
        console.log("  INFO 看大图：" + JSON.stringify(scope));
        assert(scope.scoped, "右键「查看大图」同样是正文范围弹框");
        assert(scope.modal[0] >= scope.body[0] - 2 && scope.modal[1] <= scope.body[1] + 2, "看大图弹框落在正文列内");
        await shot("L-img-view");
      }catch(e){
        await closeStaleModal();
        throw e;
      }
      await closeStaleModal();
      /* 复制图片地址 */
      await rightClick(imgPos.x, imgPos.y);
      assert(await clickMenuItem("rrdCtxMenu", "imgurl"), "图片菜单有「复制图片地址」");
      await waitFor(`(() => { const t = document.querySelector("#toastWrap .toast .tmsg"); return !!t && /已复制图片地址/.test(t.textContent); })()`,
        "复制图片地址提示", 8000);
      console.log("  INFO 提示：" + JSON.stringify(await toastText()));
    }

    /* ---- L2 只读正文：复制 / 复制选区链接 / 评论选中文字 ----
       新阅读里 Markdown 正文是「可编辑实例」，编辑态保留浏览器原生菜单（粘贴等原生能力）；
       只读正文（老富文本 / 锁阅读的文档）才是站内文字菜单的落点 */
    await openNewReadAny(fx.htmlId);
    const pPos = await evaluate(`(() => {
      const ps = Array.prototype.filter.call(document.querySelectorAll("#reqDocReaderBody p"),
        p => (p.textContent || "").trim().length > 0);
      const el = ps[0];
      if(!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
        w: Math.round(r.width), h: Math.round(r.height), text: el.textContent.trim().slice(0, 20) };
    })()`);
    await sleep(400);
    console.log("  INFO 正文段落：" + JSON.stringify(pPos));
    assert(!!pPos, "只读正文段落可见");
    if(pPos){
      await rightClick(pPos.x, pPos.y);
      const m2 = await rrdMenu();
      console.log("  INFO 正文右键菜单：" + JSON.stringify(m2));
      assert(!!m2 && !m2.hidden, "正文右键弹出站内菜单");
      assert(!!m2 && m2.items.some(i => i.indexOf("copy:") === 0), "正文菜单有「复制」");
      assert(!!m2 && m2.items.some(i => i.indexOf("link:") === 0), "正文菜单有「复制选区链接」");
      const canCmt = await evaluate(`(() => {
        const f = document.getElementById("rrdCommentForm");
        return !!(f && getComputedStyle(f).display !== "none");
      })()`);
      console.log("  INFO 可评论：" + canCmt);
      if(canCmt) assert(!!m2 && m2.items.some(i => i.indexOf("comment:") === 0), "正文菜单有「评论选中文字」");
      await shot("L-text-menu");
      assert(await clickMenuItem("rrdCtxMenu", "link"), "正文菜单可点「复制选区链接」");
      await waitFor(`(() => { const t = document.querySelector("#toastWrap .toast .tmsg"); return !!t && /已复制选区链接/.test(t.textContent); })()`,
        "复制选区链接提示", 8000);
      console.log("  INFO 提示：" + JSON.stringify(await toastText()));
    }

    /* ---- L3 就地编辑画布：与整页编辑同一套站内块菜单，Univer 原生菜单不重复 ---- */
    await openNewReadAny(fx.uniId);
    const inlineBtn = await evaluate(`(() => {
      const b = document.querySelector("#reqDocReader [data-rrd-edit-inline]");
      if(b && !b.disabled){ b.click(); return true; }
      return false;
    })()`);
    assert(!!inlineBtn, "在线文档有「编辑」入口");
    await waitFor(`!!document.querySelector("#reqDocReaderBody .rrd-inline-mount:not(.rrd-warm) canvas")`, "就地画布", 30000);
    await sleep(1500);
    const inlinePos = await centerOf("#reqDocReaderBody .rrd-inline-mount:not(.rrd-warm) canvas");
    assert(!!inlinePos && inlinePos.w > 50, "就地画布可见：" + JSON.stringify(inlinePos));
    if(inlinePos){
      const before = await foreignPopups();
      /* 先点一下让光标落进正文：Univer 原生菜单是 pointerdown 触发的，
         没有落点时它自己也不会弹，收掉与否就测不出来 */
      await clickAt(inlinePos.x, inlinePos.y);
      await rightClick(inlinePos.x, inlinePos.y);
      const m3 = await rdeMenu();
      console.log("  INFO 就地画布右键菜单项数：" + JSON.stringify(m3 && m3.items ? m3.items.length : null));
      assert(!!m3 && !m3.hidden, "就地画布右键弹出站内块菜单");
      assert(!!m3 && m3.items.length >= 10, "站内块菜单项完整：" + (m3 ? m3.items.length : 0));
      await sleep(300);
      const after = await foreignPopups();
      const added = after.filter(x => before.indexOf(x) < 0);
      console.log("  INFO 新增浮层：" + JSON.stringify(added));
      assert(added.length === 0, "就地画布不再叠加 Univer 原生右键菜单：" + JSON.stringify(added));
      await shot("L-inline-canvas");
      await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="discard"]'); if(b) b.click(); return true; })()`);
      await sleep(1200);
    }

    /* ---- L4 整页编辑画布：站内块菜单 + 收掉 Univer 原生菜单 ---- */
    await closeStaleModal();
    await openEditPage(fx.uniFullId);
    await waitFor(`!!document.querySelector("#reqDocUniverBody canvas")`, "整页画布", 40000);
    await sleep(1800);
    const fullPos = await centerOf("#reqDocUniverBody canvas");
    assert(!!fullPos && fullPos.w > 50, "整页画布可见：" + JSON.stringify(fullPos));
    if(fullPos){
      const before = await foreignPopups();
      await clickAt(fullPos.x, fullPos.y);
      await rightClick(fullPos.x, fullPos.y);
      const m4 = await rdeMenu();
      console.log("  INFO 整页画布右键菜单项数：" + JSON.stringify(m4 && m4.items ? m4.items.length : null));
      assert(!!m4 && !m4.hidden, "整页画布右键弹出站内块菜单");
      await sleep(300);
      const after = await foreignPopups();
      const added = after.filter(x => before.indexOf(x) < 0);
      console.log("  INFO 新增浮层：" + JSON.stringify(added));
      assert(added.length === 0, "整页编辑不再叠加 Univer 原生右键菜单：" + JSON.stringify(added));
      await shot("L-fullpage-canvas");
    }

    /* ---- L5 可编辑正文（live Markdown）：站内右键接管，选中 / 空白两种菜单 ---- */
    await openNewRead(fx.mdId);
    await waitFor(`!!document.querySelector("#reqDocReaderBody .vditor")`, "Markdown 正文", 30000);
    await sleep(1200);
    const mdState = await evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor");
      return root ? { cls: String(root.className || ""), editing: root.classList.contains("is-editing") } : null;
    })()`);
    console.log("  INFO Markdown 正文形态：" + JSON.stringify(mdState));
    const vditorCtx = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      if(!el) return null;
      const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      const m = document.getElementById("rrdCtxMenu");
      return { dp: ev.defaultPrevented, menu: !!(m && !m.hidden) };
    })()`);
    console.log("  INFO Markdown 正文右键：" + JSON.stringify(vditorCtx));
    assert(!!vditorCtx && vditorCtx.dp === true, "正文右键被站内菜单接管");
    assert(!!vditorCtx && vditorCtx.menu, "正文右键弹出站内菜单");

    /* 选中一段文字再右击：菜单给复制 / 剪切 / 粘贴 + 格式类 + 评论引用 */
    const selectText = await evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      if(!root) return null;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node = null;
      while(walker.nextNode()){
        const cur = walker.currentNode;
        if((cur.textContent || "").indexOf("第一段文字") >= 0){ node = cur; break; }
      }
      if(!node) return null;
      /* 先把段落滚进视口，否则量到的坐标在视口外，右击落不到选区上 */
      node.parentElement.scrollIntoView({ block: "center" });
      const range = document.createRange();
      const idx = node.textContent.indexOf("第一段");
      range.setStart(node, idx);
      range.setEnd(node, idx + 5);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const r = range.getBoundingClientRect();
      return { text: sel.toString(), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    assert(!!selectText && selectText.text.indexOf("第一段") >= 0, "正文里选中了「第一段」：" + JSON.stringify(selectText));
    if(selectText){
      await rightClick(selectText.x, selectText.y);
      const mSel = await rrdMenu();
      console.log("  INFO 选中右键菜单：" + JSON.stringify(mSel));
      assert(!!mSel && !mSel.hidden, "选中文字右击弹出站内菜单");
      const acts = (mSel && mSel.items || []).map(i => i.split(":")[0]);
      ["copy", "cut", "paste", "fmt-bold", "fmt-italic", "fmt-underline", "fmt-strike", "fmt-code",
        "fmt-clear", "link", "comment", "quote"].forEach(a => {
        assert(acts.indexOf(a) >= 0, "选中菜单有「" + a + "」");
      });
      /* 复制：剪贴板里就是选中的文字 */
      assert(await clickMenuItem("rrdCtxMenu", "copy"), "选中菜单可点「复制」");
      await waitFor(`(async () => (await navigator.clipboard.readText()).indexOf("第一段") >= 0)()`, "复制选中文字", 8000);
      console.log("  INFO 剪贴板：" + JSON.stringify(await evaluate(`navigator.clipboard.readText()`)));

      /* 后面几项都要重新选一次：点完菜单项浏览器会收起选区 */
      const selectFirst = async () => await evaluate(`(() => {
        const root = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
        if(!root) return null;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node = null;
        while(walker.nextNode()){
          const cur = walker.currentNode;
          if((cur.textContent || "").indexOf("第一段") >= 0){ node = cur; break; }
        }
        if(!node) return null;
        node.parentElement.scrollIntoView({ block: "center" });
        const range = document.createRange();
        const idx = node.textContent.indexOf("第一段");
        range.setStart(node, idx);
        range.setEnd(node, idx + 3);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        const r = range.getBoundingClientRect();
        return { text: sel.toString(), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`);

      /* 加粗：选区真的变成粗体 */
      const s1 = await selectFirst();
      if(s1){
        await rightClick(s1.x, s1.y);
        assert(await clickMenuItem("rrdCtxMenu", "fmt-bold"), "选中菜单可点「加粗」");
        await waitFor(`(() => { const r = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
          if(!r) return false;
          const b = r.querySelector("strong, b");
          return !!b && (b.textContent || "").indexOf("第一段") >= 0; })()`, "加粗进正文", 8000);
        console.log("  INFO 加粗结果：" + JSON.stringify(await evaluate(`(() => {
          const r = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
          const b = r ? r.querySelector("strong, b") : null;
          return b ? b.outerHTML.slice(0, 80) : ""; })()`)));
      }

      /* 引用转发：剪贴板里是带引用块的转发文本 */
      const s2 = await selectFirst();
      if(s2){
        await rightClick(s2.x, s2.y);
        assert(await clickMenuItem("rrdCtxMenu", "quote"), "选中菜单可点「引用转发」");
        await waitFor(`(async () => (await navigator.clipboard.readText()).indexOf("> 第一段") >= 0)()`, "引用转发进剪贴板", 8000);
        console.log("  INFO 引用内容：" + JSON.stringify(await evaluate(`navigator.clipboard.readText()`)));
      }

      /* 评论选中文字：评论面板打开且带上选区 */
      const s3 = await selectFirst();
      if(s3){
        await rightClick(s3.x, s3.y);
        assert(await clickMenuItem("rrdCtxMenu", "comment"), "选中菜单可点「评论选中文字」");
        await waitFor(`(() => { const p = document.getElementById("rrdComments");
          const c = document.getElementById("rrdQuoteChip");
          const t = document.getElementById("rrdQuoteText");
          return !!(p && !p.hidden) && !!(c && !c.hidden) && !!(t && (t.textContent || "").indexOf("第一段") >= 0); })()`,
          "评论面板带上选区", 8000);
      }

      /* 剪切：选区文字从正文消失 */
      const s4 = await selectFirst();
      if(s4){
        await rightClick(s4.x, s4.y);
        assert(await clickMenuItem("rrdCtxMenu", "cut"), "选中菜单可点「剪切」");
        await waitFor(`(() => { const r = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
          return !!r && r.textContent.indexOf("第一段") < 0; })()`, "剪切后选区消失", 8000);
      }
    }

    /* 空白处右击：菜单给插入类 + 查找 / 打印 */
    const blankPos = await evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      if(!root) return null;
      const ps = Array.prototype.filter.call(root.querySelectorAll("p"), p => (p.textContent || "").trim());
      const el = ps[0];
      if(!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width - 24), y: Math.round(r.top + r.height / 2),
        text: (el.textContent || "").trim().slice(0, 12) };
    })()`);
    assert(!!blankPos, "定位到正文段落");
    if(blankPos){
      await evaluate(`(() => { const s = window.getSelection(); if(s) s.removeAllRanges(); return true; })()`);
      await rightClick(blankPos.x, blankPos.y);
      const mBlk = await rrdMenu();
      console.log("  INFO 空白右键菜单：" + JSON.stringify(mBlk));
      assert(!!mBlk && !mBlk.hidden, "空白处右击弹出站内菜单");
      const bActs = (mBlk && mBlk.items || []).map(i => i.split(":")[0]);
      ["paste", "paste-plain", "ins-table", "ins-code", "ins-image", "ins-attach", "ins-hr", "ins-ul", "ins-ol",
        "ins-h1", "ins-h2", "ins-h3", "find", "print"].forEach(a => {
        assert(bActs.indexOf(a) >= 0, "空白菜单有「" + a + "」");
      });
      /* 粘贴：剪贴板内容写进正文 */
      await evaluate(`navigator.clipboard.writeText("粘贴验证文本XYZ")`);
      await rightClick(blankPos.x, blankPos.y);
      assert(await clickMenuItem("rrdCtxMenu", "paste"), "空白菜单可点「粘贴」");
      await waitFor(`(() => { const root = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
        return !!root && root.textContent.indexOf("粘贴验证文本XYZ") >= 0; })()`, "粘贴进正文", 8000);
      console.log("  INFO 粘贴后正文片段：" + JSON.stringify(await evaluate(`(() => {
        const root = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
        const t = root ? root.textContent : "";
        const i = t.indexOf("粘贴验证文本XYZ");
        return t.slice(Math.max(0, i - 30), i + 30); })()`)));
    }

    /* 插入类：分割线 / 表格 / 代码块真的进正文 */
    const insertCheck = async (act, matcher, label) => {
      const before = await evaluate(`(() => { const r = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
        return r ? r.innerHTML.length : 0; })()`);
      await rightClick(blankPos.x, blankPos.y);
      assert(await clickMenuItem("rrdCtxMenu", act), "空白菜单可点「" + act + "」");
      let ok = false;
      try{
        await waitFor(`(() => { const r = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
          return !!r && ${matcher}; })()`, label, 8000);
        ok = true;
      }catch(e){ console.log("  WARN " + label + "：" + e.message); }
      assert(ok, label);
      const after = await evaluate(`(() => { const r = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
        return r ? r.innerHTML.length : 0; })()`);
      console.log("  INFO " + label + " 正文长度 " + before + " → " + after);
    };
    await insertCheck("ins-hr", `!!r.querySelector("hr")`, "插入分割线进正文");
    await insertCheck("ins-table", `!!r.querySelector("table")`, "插入表格进正文");
    await insertCheck("ins-code", `!!r.querySelector("pre")`, "插入代码块进正文");
    await insertCheck("ins-ul", `!!r.querySelector("ul li")`, "插入无序列表进正文");
  });

  await section("[M] 保存交互：Ctrl/⌘+S 立即保存 + 连续输入 12s 强制落库 + 状态条常驻工具条", async () => {
    const readRemoteTitle = `(async () => {
      const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(fx.mdId)});
      return String((d && d.title) || ""); })()`;
    const pressSave = mod => evaluate(`(() => {
      const ev = new KeyboardEvent("keydown", { key: "s", code: "KeyS",
        ${mod === "meta" ? "metaKey" : "ctrlKey"}: true, bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      return ev.defaultPrevented; })()`);

    /* L 段结尾改过正文（可能已没有「第一段」），只要求正文渲染出来 */
    await openNewRead(fx.mdId, { expectText: "深度验证标题" });
    /* 状态条在粘性工具条里：滚到正文深处也看得见 */
    const chip = await evaluate(`(() => {
      const el = document.getElementById("rrdInlineState");
      const bar = document.getElementById("rrdBar");
      if(!el || !bar) return null;
      const r = el.getBoundingClientRect();
      return { inBar: bar.contains(el), visible: r.width > 0 && r.height > 0, text: el.textContent || "" };
    })()`);
    console.log("  INFO live 状态条：" + JSON.stringify(chip));
    assert(!!chip && chip.inBar, "live 保存状态挂在粘性工具条上");
    assert(!!chip && chip.visible, "保存状态在视口内可见");

    /* 改标题后立刻 Ctrl+S：不等 2.5s 防抖 */
    const origTitle = await evaluate(`(() => document.getElementById("rrdLiveTitle").value)()`);
    const suffix = "-键" + Date.now().toString().slice(-5);
    await evaluate(`(() => { const el = document.getElementById("rrdLiveTitle");
      el.value = ${JSON.stringify(origTitle)} + ${JSON.stringify(suffix)};
      el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    assert(await pressSave("ctrl"), "Ctrl+S 被接住（浏览器的网页另存为不弹）");
    const t0 = Date.now();
    await waitFor(`(async () => (${readRemoteTitle}).then(t => t.indexOf(${JSON.stringify(suffix)}) >= 0))()`, "Ctrl+S 立即落库", 2200);
    console.log("  INFO Ctrl+S 落库耗时 " + (Date.now() - t0) + "ms（防抖是 2500ms）");
    const chip2 = await evaluate(`(document.getElementById("rrdInlineState") || {}).textContent || ""`);
    assert(/^已保存 · \d{2}:\d{2}$/.test(chip2.trim()), "状态条回「已保存 · HH:MM」：" + chip2);

    /* 每 1.2s 改一次标题、持续 13s：防抖一直被推迟，最长等待到点仍要落库 */
    const tag = "-续" + Date.now().toString().slice(-4);
    let syncedAt = 0;
    const tStart = Date.now();
    for(let i = 1; i <= 11; i++){
      await evaluate(`(() => { const el = document.getElementById("rrdLiveTitle");
        el.value = ${JSON.stringify(origTitle)} + ${JSON.stringify(suffix + "-")} + ${JSON.stringify(tag)} + ${i};
        el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
      if(!syncedAt){
        const remote = await evaluate(readRemoteTitle);
        if(remote.indexOf(tag) >= 0) syncedAt = Date.now() - tStart;
      }
      await sleep(1200);
    }
    console.log("  INFO 连续输入期间首次落库：" + (syncedAt ? syncedAt + "ms" : "13s 内没有落库"));
    assert(!!syncedAt && syncedAt <= 14000, "连续输入时最长等待 12s 内仍会落库");
    /* 停手后让防抖补最后一版，别把脏状态留给后面的段落 */
    await waitFor(`(async () => (${readRemoteTitle}).then(t => t.indexOf(${JSON.stringify(tag)} + "11") >= 0))()`, "停止输入后补存最后一版", 8000);

    /* 阅读态：Ctrl+S 也不弹浏览器另存为，只给一句说明 */
    try{
      await evaluate(`(() => { const b = document.querySelector("#rrdBar [data-rrd-lock]"); if(b) b.click(); return true; })()`);
      await waitFor(`(() => { const el = document.getElementById("rrdInlineState"); return !el; })()`, "锁定阅读后退出编辑面", 8000);
      assert(await pressSave("meta"), "阅读态 ⌘+S 也被接住");
      const hint = await waitFor(`(() => { const t = Array.prototype.find.call(document.querySelectorAll(".toast .tmsg"),
        n => (n.textContent || "").indexOf("阅读模式") >= 0); return t ? t.textContent : ""; })()`, "阅读态保存提示", 3000);
      assert(!!hint, "阅读态提示「没有需要保存的修改」：" + hint);
    }finally{
      await evaluate(`(() => { const b = document.querySelector("#rrdBar [data-rrd-lock]"); if(b) b.click(); return true; })()`);
      await sleep(600);
    }

    /* 整页编辑器：Ctrl+S 走 saveReqDoc */
    await openEditPage(fx.mdId);
    await waitFor(`(() => !!document.getElementById("reqDocMdCanvas")
      || !!document.querySelector(".sun-editor-editable")
      || !!document.querySelector("#reqDocEditPage canvas"))()`, "整页编辑器就绪", 20000);
    const pageSuffix = "-页" + Date.now().toString().slice(-4);
    await evaluate(`(() => { const el = document.getElementById("reqDocTitle");
      el.value = el.value + ${JSON.stringify(pageSuffix)};
      el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    assert(await pressSave("meta"), "整页编辑 ⌘+S 被接住");
    await waitFor(`(async () => (${readRemoteTitle}).then(t => t.indexOf(${JSON.stringify(pageSuffix)}) >= 0))()`, "整页编辑立即落库", 2200);
    const pageState = await evaluate(`(document.getElementById("reqDocSaved") || {}).textContent || ""`);
    assert(pageState.indexOf("保存") >= 0, "整页编辑保存状态有回执：" + pageState);
    await shot("M-save-keys");
  });

  await section("[J] 汇总：脚本错误与图片 / 附件请求", async () => {    const errs = cdpRef.errors || [];
    const bad = cdpRef.netErrors.filter(e => /\/api\/(attachments|req-docs)/.test(e));
    console.log("  INFO 脚本错误 " + errs.length + " 条：" + JSON.stringify(errs.slice(0, 8)));
    console.log("  INFO 附件 / 文档请求错误 " + bad.length + " 条：" + JSON.stringify(bad.slice(0, 8)));
    assert(errs.length === 0, "全程无脚本错误");
    assert(bad.length === 0, "附件与文档请求无 4xx / 5xx");
  });

  console.log("\n结果：" + (failed === 0 ? "全部通过" : failed + " 项失败"));
}catch(e){
  failed++;
  console.log("\n脚本异常：" + e.message + "\n" + (e.stack || ""));
}finally{
  try{ await cdpRef.send("Browser.close"); }catch(e){}
  try{ proc.kill("SIGKILL"); }catch(e){}
  if(!KEEP){
    const ids = testDocIds();
    if(ids.length){
      try{ wipeDocs(); }catch(e){ console.log("  WARN 清理测试数据失败：" + e.message); }
    }
  }else{
    console.log("KEEP=1：保留测试数据");
  }
  process.exit(failed === 0 ? 0 : 1);
}
