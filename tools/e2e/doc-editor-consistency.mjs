/* 文档四格式编辑一致性 E2E（P0-2）
   覆盖：
     A Markdown：Ctrl+F 打开查找条并替换；
     B 富文本：Ctrl+F 打开同一查找条；
     C 在线文档（univer）：Ctrl+F 打开应用内查找条并替换保存；
     D 表格（sheet）：Ctrl+F 打开 Univer 原生查找面板（应用内查找条不出现）；
     E 引用能力矩阵：在线文档/表格隐藏「引用」入口，Markdown 保留且 Ctrl+K 可打开选择器；
     F 阅读渲染：代码/表格装饰、评论高亮、同版本缓存；
     G Markdown 纯编辑：轻量大纲、按需预览、保存保留选区。
   数据：E2Ews01 + e2eowner（同 doc-title-edit.mjs），按标题前缀精确清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E编辑一致";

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
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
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
const port = Number(process.env.E2E_PORT || 9476);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-consistency-"));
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

const created = { md: null, html: null, univer: null, sheet: null };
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
  const ws = new WebSocket(version.webSocketDebuggerUrl);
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
  const selectWs = async () => {
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs === WS) return;
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间后初始化", 20000);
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 20000);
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
  };
  const closeEditorDiscard = async () => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.tryCloseReqDocEditor()); true`);
    await sleep(400);
    await evaluate(`(() => {
      const discard = document.getElementById("dlgReqDocCloseDiscard");
      if(discard && !discard.hidden){ discard.click(); return "discard"; }
      const leave = document.getElementById("dlgReqDocCloseCancel");
      if(leave && leave.textContent === "留在草稿"){ leave.click(); return "leave"; }
      return "none";
    })()`);
    await waitFor(`document.getElementById("reqDocEditPage").hidden`, "编辑页已关闭", 10000);
  };
  const ctrlF = () => evaluate(`(() => {
    const t = document.getElementById("reqDocTitle");
    t.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true, cancelable: true }));
    return true;
  })()`);
  /* 表格：真实用户是在网格里按 Ctrl+F，事件目标必须落在表格容器内 */
  const ctrlFInSheet = () => evaluate(`(() => {
    const box = document.getElementById("reqDocSheetBody");
    const t = box.querySelector("canvas") || box.querySelector('[data-u-comp="workbench-layout"]') || box;
    t.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true, cancelable: true }));
    return true;
  })()`);
  const ctrlK = () => evaluate(`(() => {
    const t = document.getElementById("reqDocTitle");
    t.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }));
    return true;
  })()`);
  const typeFind = async q => evaluate(`(() => {
    const el = document.getElementById("reqFindInput");
    el.value = ${JSON.stringify(q)};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  const findCount = () => evaluate(`(document.getElementById("reqFindCount") || {}).textContent || ""`);
  const barOpen = () => evaluate(`(() => { const b = document.getElementById("reqFindBar"); return !!b && !b.hidden; })()`);

  await login(LOGIN_USER, PASS);

  await section("[准备] 创建四种格式样本文档", async () => {
    const ids = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const docEditor = await import("./js/core/doc-editor.js");
      const sheetEditor = await import("./js/core/sheet-editor.js");
      const md = await API.post("/api/req-docs", { title: "${T_PREFIX}-Markdown",
        content: "# 查找\\n\\n目标词 与 另一个目标词\\n", format: "markdown", docType: "other", status: "draft", visibility: "team" });
      const html = await API.post("/api/req-docs", { title: "${T_PREFIX}-富文本",
        content: "<p>目标词 富文本</p><p>第二段目标词</p>", format: "html", docType: "other", status: "draft", visibility: "team" });
      await docEditor.ensureVendor();
      const snap = window.UniverDocsUi.convertClipboardHtmlToDocumentData(
        "<p>目标词 在线文档第一段</p><p>在线文档目标词</p>", "e2e-consistency-doc");
      const univer = await API.post("/api/req-docs", { title: "${T_PREFIX}-在线文档",
        content: JSON.stringify(snap), format: "univer", docType: "other", status: "draft", visibility: "team" });
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;left:-9999px;top:0;width:900px;height:600px";
      document.body.appendChild(box);
      const view = await sheetEditor.openSheetView({ container: box });
      const sheetSnap = view.getSnapshot();
      view.dispose();
      box.remove();
      const sheetId = sheetSnap.sheetOrder[0];
      sheetSnap.sheets[sheetId].cellData = sheetSnap.sheets[sheetId].cellData || {};
      sheetSnap.sheets[sheetId].cellData["0"] = sheetSnap.sheets[sheetId].cellData["0"] || {};
      sheetSnap.sheets[sheetId].cellData["0"]["0"] = { v: "目标词" };
      sheetSnap.sheets[sheetId].cellData["1"] = sheetSnap.sheets[sheetId].cellData["1"] || {};
      sheetSnap.sheets[sheetId].cellData["1"]["0"] = { v: "第二个目标词" };
      const sheet = await API.post("/api/req-docs", { title: "${T_PREFIX}-表格",
        sheetContent: JSON.stringify(sheetSnap), format: "sheet", docType: "other", status: "draft", visibility: "team" });
      return { md: md.id, html: html.id, univer: univer.id, sheet: sheet.id };
    })()`);
    Object.assign(created, ids);
    assert(!!created.md && !!created.html && !!created.univer && !!created.sheet, "四种格式样本文档已创建");
  });

  await section("[A] Markdown：Ctrl+F 打开查找条并替换", async () => {
    await evaluate(`import("./js/core/router.js").then(m => m.showView("requirements")); true`);
    await waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 12000);
    await sleep(300);
    await openEditor(created.md);
    await ctrlF();
    await waitFor(`(() => { const b = document.getElementById("reqFindBar"); return !!b && !b.hidden; })()`, "查找条出现", 5000);
    await typeFind("目标词");
    await sleep(150);
    assert((await findCount()).indexOf("1 / 2") === 0, "Markdown 命中 2 处：" + (await findCount()));
    await evaluate(`(() => { document.getElementById("reqFindRepl").value = "已替换词"; return true; })()`);
    await evaluate(`(() => { const b = document.querySelector('#reqFindBar [data-req-find="replall"]'); b.click(); return true; })()`);
    await sleep(200);
    assert((await findCount()).indexOf("已替换 2 处") !== -1, "全部替换计数：" + (await findCount()));
    await evaluate(`document.getElementById("reqDocSave").click(); true`);
    await waitFor(`(document.getElementById("reqDocSaved") || {}).textContent.indexOf("未保存") === -1`, "保存完成", 15000);
    assert(sql(`SELECT content FROM requirement_doc WHERE id='${created.md}'`).indexOf("已替换词") !== -1, "Markdown 替换已落库");
    await evaluate(`(() => { const b = document.querySelector('#reqFindBar [data-req-find="close"]'); if(b) b.click(); return true; })()`);
  });

  await section("[B] 富文本：Ctrl+F 打开同一查找条", async () => {
    await closeEditorDiscard();
    await openEditor(created.html);
    /* SunEditor 异步挂载：等可编辑区出现且正文已灌入，避免查找跑在空文档上 */
    await waitFor(`(() => { const el = document.querySelector("#reqDocEditPage .sun-editor-editable"); return !!el && el.textContent.indexOf("目标词") !== -1; })()`, "富文本正文就绪", 10000);
    await ctrlF();
    await waitFor(`(() => { const b = document.getElementById("reqFindBar"); return !!b && !b.hidden; })()`, "查找条出现", 5000);
    await typeFind("目标词");
    await sleep(300);
    assert((await findCount()).indexOf("1 / 2") === 0, "富文本命中 2 处：" + (await findCount()));
    await evaluate(`(() => { const b = document.querySelector('#reqFindBar [data-req-find="close"]'); if(b) b.click(); return true; })()`);
  });

  await section("[C] 在线文档：Ctrl+F 用应用内查找条并替换保存", async () => {
    await closeEditorDiscard();
    await openEditor(created.univer);
    try{
      await waitFor(`!!document.querySelector('#reqDocUniverBody [data-u-comp="workbench-layout"]')`, "在线文档画布就绪", 30000);
    }catch(e){
      const diag = await evaluate(`(() => ({
        body: (document.getElementById("reqDocUniverBody") || {}).innerHTML ? document.getElementById("reqDocUniverBody").innerHTML.slice(0, 300) : "",
        hidden: (document.getElementById("reqDocUniverBody") || {}).hidden,
        toasts: [...document.querySelectorAll("#toastWrap .toast")].map(t => t.textContent.trim()).slice(-4)
      }))()`);
      console.log("  DIAG " + JSON.stringify(diag));
      throw e;
    }
    await sleep(600);
    await ctrlF();
    const ok = await (async () => {
      try{ await waitFor(`(() => { const b = document.getElementById("reqFindBar"); return !!b && !b.hidden; })()`, "查找条出现", 5000); return true; }
      catch(e){ return false; }
    })();
    assert(ok, "在线文档 Ctrl+F 打开应用内查找条");
    if(ok){
      await typeFind("目标词");
      await sleep(300);
      const cnt = await findCount();
      assert(cnt.indexOf("1 / 2") === 0, "在线文档命中 2 处：" + cnt);
      await evaluate(`(() => { document.getElementById("reqFindRepl").value = "线上替换词"; return true; })()`);
      await evaluate(`(() => { const b = document.querySelector('#reqFindBar [data-req-find="replall"]'); b.click(); return true; })()`);
      await sleep(400);
      await evaluate(`document.getElementById("reqDocSave").click(); true`);
      await waitFor(`(document.getElementById("reqDocSaved") || {}).textContent.indexOf("未保存") === -1`, "保存完成", 20000);
      const n = sql(`SELECT ROUND((LENGTH(content)-LENGTH(REPLACE(content,'线上替换词','')))/LENGTH('线上替换词')) FROM requirement_doc WHERE id='${created.univer}'`);
      assert(n === "2", "在线文档替换已落库（" + n + " 处）");
      await evaluate(`(() => { const b = document.querySelector('#reqFindBar [data-req-find="close"]'); if(b) b.click(); return true; })()`);
    }
  });

  await section("[D] 表格：Ctrl+F 打开 Univer 原生查找面板", async () => {
    await closeEditorDiscard();
    await openEditor(created.sheet);
    await waitFor(`!!document.querySelector('#reqDocSheetBody [data-u-comp="workbench-layout"]')`, "表格画布就绪", 30000);
    await sleep(800);
    await ctrlFInSheet();
    let native = false;
    try{
      await waitFor(`!!document.querySelector('[data-u-comp="find-replace-dialog"]')`, "原生查找面板", 6000);
      native = true;
    }catch(e){ native = false; }
    if(!native){
      const diag = await evaluate(`(() => ({
        toasts: [...document.querySelectorAll("#toastWrap .toast")].map(t => t.textContent.trim()).slice(-4),
        sheetHidden: document.getElementById("reqDocSheetBody").hidden,
        dialogs: document.querySelectorAll('[data-u-comp="find-replace-dialog"]').length
      }))()`);
      console.log("  DIAG " + JSON.stringify(diag));
    }
    assert(native, "表格 Ctrl+F 打开 Univer 原生查找面板");
    assert(!(await barOpen()), "表格不出现应用内查找条");
    await evaluate(`(() => {
      const btn = [...document.querySelectorAll('[data-u-comp="find-replace-dialog"] button')]
        .find(b => /关闭|cancel|Cancel/i.test(b.textContent || ""));
      if(btn) btn.click();
      return true;
    })()`);
  });

  await section("[E] 引用入口按格式显隐 + Ctrl+K", async () => {
    await closeEditorDiscard();
    await openEditor(created.md);
    const mdRef = await evaluate(`(() => { const b = document.getElementById("reqDocRefBtn"); return !!b && b.style.display !== "none"; })()`);
    assert(mdRef, "Markdown 显示「引用」入口");
    await ctrlK();
    await waitFor(`!!document.getElementById("dlgReqRefPick") && document.getElementById("dlgReqRefPick").classList.contains("open")`, "引用选择器打开", 5000);
    assert(true, "Markdown Ctrl+K 打开引用选择器");
    await evaluate(`(() => { const b = document.getElementById("reqRefPickCancel"); if(b) b.click(); return true; })()`);

    await closeEditorDiscard();
    await openEditor(created.html);
    await waitFor(`!!document.querySelector("#reqDocEditPage .sun-editor-editable")`, "富文本正文就绪", 10000);
    const htmlRef = await evaluate(`(() => { const b = document.getElementById("reqDocRefBtn"); return !!b && b.style.display !== "none"; })()`);
    assert(htmlRef, "富文本显示「引用」入口");
    await ctrlK();
    await waitFor(`!!document.getElementById("dlgReqRefPick") && document.getElementById("dlgReqRefPick").classList.contains("open")`, "富文本引用选择器打开", 5000);
    assert(true, "富文本 Ctrl+K 打开引用选择器");
    await evaluate(`(() => { const b = document.getElementById("reqRefPickCancel"); if(b) b.click(); return true; })()`);

    await closeEditorDiscard();
    await openEditor(created.univer);
    await waitFor(`!!document.querySelector('#reqDocUniverBody [data-u-comp="workbench-layout"]')`, "在线文档画布就绪", 30000);
    const univerRef = await evaluate(`(() => { const b = document.getElementById("reqDocRefBtn"); return !!b && b.style.display === "none"; })()`);
    assert(univerRef, "在线文档隐藏「引用」入口");

    await closeEditorDiscard();
    await openEditor(created.sheet);
    await waitFor(`!!document.querySelector('#reqDocSheetBody [data-u-comp="workbench-layout"]')`, "表格画布就绪", 30000);
    const sheetRef = await evaluate(`(() => { const b = document.getElementById("reqDocRefBtn"); return !!b && b.style.display === "none"; })()`);
    assert(sheetRef, "表格隐藏「引用」入口");
  });

  await section("[F] 阅读渲染：装饰、评论高亮与同版本缓存", async () => {
    await closeEditorDiscard();
    const markdown = [
      "# 渲染缓存正文", "", "第一段引用评论。", "", "## 性能验证标题", "",
      "| 项目 | 结果 |", "| --- | --- |", "| 渲染 | 通过 |", "",
      "```js", "console.log('ready');", "```", ""
    ].join("\n");
    await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const doc = await API.get("/api/req-docs/${created.md}");
      await API.put("/api/req-docs/${created.md}", { title: doc.title, content: ${JSON.stringify(markdown)} });
      await API.post("/api/req-docs/${created.md}/comments", { content: "第一条引用评论", quoteText: "第一段引用评论" });
      await API.post("/api/req-docs/${created.md}/comments", { content: "第二条引用评论", quoteText: "性能验证标题" });
      return true;
    })()`);
    const openReader = async id => {
      await evaluate(`(() => { const b = document.querySelector('[data-rs-doc="${id}"]'); if(!b) throw new Error("目录中未找到文档"); b.click(); return true; })()`);
      await waitFor(`!document.getElementById("reqDocReader").hidden && !!document.querySelector("#reqDocReaderBody p")`, "阅读正文挂载", 15000);
    };
    await openReader(created.md);
    await waitFor(`!!document.querySelector('#reqDocReaderBody .code-block') && !!document.querySelector('#reqDocReaderBody .table-wrap')
      && document.querySelectorAll('#reqDocReaderBody .rrd-anchor').length === 2`, "代码块、表格与标题锚点就绪", 10000);
    assert(true, "阅读正文一次性完成代码块、表格与标题锚点装饰");
    await waitFor(`document.querySelectorAll('#rrdTocBody [data-rtoc-go]').length === 2`, "阅读大纲已生成", 5000);
    assert(true, "阅读大纲包含两级标题");
    await evaluate(`document.querySelector('[data-rrd-comments="${created.md}"]').click(); true`);
    await waitFor(`document.querySelectorAll('#reqDocReaderBody mark.rrd-hl').length === 2`, "两条评论高亮", 10000);
    assert(true, "多条引用评论均正确高亮");
    await evaluate(`(() => {
      window.__sanitizeCount = 0;
      window.__origSanitize = window.DOMPurify.sanitize;
      window.DOMPurify.sanitize = function(){ window.__sanitizeCount++; return window.__origSanitize.apply(this, arguments); };
      return true;
    })()`);
    await openReader(created.md);
    assert(await evaluate("window.__sanitizeCount") === 0, "同版本重开命中缓存，不再清洗");
    await openReader(created.html);
    await openReader(created.md);
    assert(await evaluate("window.__sanitizeCount") === 1, "切换文档后返回原版本仍命中缓存");
    await evaluate(`(() => {
      window.DOMPurify.sanitize = window.__origSanitize;
      delete window.__origSanitize; delete window.__sanitizeCount;
      return true;
    })()`);
  });

  await section("[G] Markdown 纯编辑：轻量大纲与保存保留选区", async () => {
    /* 回归守卫：干净状态（无未保存修改）打开也要立即渲染预览与大纲 */
    await evaluate(`localStorage.setItem("ds.reqMdMode", "split"); true`);
    await openEditor(created.md);
    await waitFor(`document.getElementById("reqDocMdPreview").textContent.indexOf("渲染缓存正文") !== -1`, "干净状态打开即渲染预览", 10000);
    assert(true, "无未保存修改时打开 Markdown：分屏预览直接渲染");
    await waitFor(`document.getElementById("reqDocTocBody").querySelectorAll('[data-toc-go]').length >= 2`, "干净状态打开即生成大纲", 5000);
    assert(true, "无未保存修改时打开 Markdown：大纲直接生成");
    await evaluate(`localStorage.setItem("ds.reqMdMode", "edit"); true`);
    await openEditor(created.md);
    const previewBefore = await evaluate(`document.getElementById("reqDocMdPreview").innerHTML`);
    await evaluate(`(() => {
      const canvas = document.getElementById("reqDocMdCanvas");
      canvas.value = canvas.value + "\\n## 新增轻量标题\\n";
      canvas.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await waitFor(`document.getElementById("reqDocTocBody").textContent.indexOf("新增轻量标题") !== -1`, "纯编辑模式大纲更新", 5000);
    assert(await evaluate(`document.getElementById("reqDocMdPreview").innerHTML`) === previewBefore, "纯编辑模式不渲染隐藏预览");
    await evaluate(`document.querySelector('#reqDocMdSeg [data-md-mode="split"]').click(); true`);
    await waitFor(`document.getElementById("reqDocMdPreview").textContent.indexOf("新增轻量标题") !== -1`, "切回分屏后预览更新", 5000);
    assert(true, "切回分屏时按需渲染完整预览");
    await evaluate(`(() => { const c = document.getElementById("reqDocMdCanvas"); c.focus(); c.setSelectionRange(2, 2); return true; })()`);
    await evaluate(`document.getElementById("reqDocSave").click(); true`);
    await waitFor(`(document.getElementById("reqDocSaved") || {}).textContent.indexOf("未保存") === -1`, "保存完成", 15000);
    assert(await evaluate(`document.getElementById("reqDocMdCanvas").selectionStart`) === 2, "保存后正文与选区均保留");
    await evaluate(`localStorage.setItem("ds.reqMdMode", "split"); true`);
  });

  console.log("\n汇总：失败 " + failed + " 项");
  if(cdp.errors.length) console.log("页面异常：" + cdp.errors.slice(0, 5).join(" | "));
  if(cdp.netErrors.length) console.log("网络错误：" + cdp.netErrors.slice(0, 5).join(" | "));
  process.exitCode = failed ? 1 : 0;
}catch(e){
  console.error("\n运行失败：" + (e && e.stack || e));
  process.exitCode = 1;
}finally{
  try{ proc.kill("SIGKILL"); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
  try{ wipeDocs(); }catch(e){}
}
