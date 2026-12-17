/* 文档所见即所得（单文档形态）E2E
   覆盖：
     A 新建入口收敛：正文格式只留「文档 / 表格」，默认文档；
     B 新建空白文档：直接落 univer 快照并进入新编辑器，徽标为「文档」；
     C 存量 Markdown 读时升级：不写库、提示条出现、保存后格式转 univer 并自动留原文；
     D 格式保真：标题 / 加粗 / 列表 / 表格 / 图片进入快照后仍可导出为对应 HTML；
     E 评论不丢：升级前后评论与引用文字都在，阅读页高亮仍能定位；
     F 图片正常显示：升级后阅读页 <img> 可加载（naturalWidth > 0）；
     G 编辑器内粘贴 / 复制图片：粘贴走附件上传，复制回到剪贴板仍指向站内附件。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2E所见即所得，按前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E所见即所得";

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
const port = Number(process.env.E2E_PORT || 9488);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-wysiwyg-"));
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

  await login(LOGIN_USER, PASS);

  await section("[A] 新建入口：只保留 文档 / 表格，默认文档", async () => {
    await evaluate(`import("./js/core/router.js").then(m => m.showView("requirements"))`);
    await waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 12000);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openNewReqDocDialog())`);
    await waitFor(`(() => { const d = document.getElementById("dlgNewReqDoc"); return !!d && !d.hidden && !!document.getElementById("newReqDocFormat"); })()`, "新建弹窗", 8000);
    const info = await evaluate(`(() => {
      const sel = document.getElementById("newReqDocFormat");
      return { values: Array.from(sel.options).map(o => o.value), labels: Array.from(sel.options).map(o => o.textContent),
        def: sel.value, hint: (document.getElementById("newReqDocFormatHint") || {}).textContent || "" };
    })()`);
    assert(JSON.stringify(info.values) === JSON.stringify(["univer", "sheet"]), "格式选项只剩 文档/表格：" + JSON.stringify(info.values));
    assert(info.def === "univer", "默认选中「文档」：" + info.def);
    assert(/文档/.test(info.hint) && !/Markdown/.test(info.hint), "说明文案不再提 Markdown：" + info.hint);
  });

  await section("[B] 新建空白文档：直接以 Univer 打开，徽标为「文档」", async () => {
    await evaluate(`(() => {
      const t = document.getElementById("newReqDocTitle");
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(t), "value").set;
      set.call(t, "${T_PREFIX}-空白");
      t.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("dlgNewReqDocOk").click();
      return true;
    })()`);
    await waitFor(`!document.getElementById("reqDocEditPage").hidden && !document.getElementById("reqDocUniverBody").hidden`, "新文档进入编辑器", 30000);
    await waitFor(`!!document.querySelector("#reqDocUniverBody canvas")`, "Univer 画布已挂载", 25000);
    const ui = await evaluate(`(() => ({
      badge: (document.getElementById("reqDocFormat") || {}).textContent || "",
      mdHidden: document.getElementById("reqDocMdBody").hidden,
      noteHidden: document.getElementById("reqDocUpgradeNote").hidden,
      toolbar: !!document.querySelector('#reqDocUniverBody [data-u-comp="ribbon-toolbar"], #reqDocUniverBody [data-u-comp="workbench-skeleton-toolbar"]'),
      toolbarBtns: document.querySelectorAll("#reqDocUniverBody [data-u-comp] button").length
    }))()`);
    assert(ui.badge === "文档", "徽标为「文档」：" + ui.badge);
    assert(ui.mdHidden === true, "Markdown 源码区不再出现");
    assert(ui.noteHidden === true, "新建文档不显示升级提示");
    assert(ui.toolbar === true || ui.toolbarBtns >= 8, "新编辑器工具栏已渲染（按钮 " + ui.toolbarBtns + " 个）");
    const list = await apiGet("/api/req-docs?keyword=" + encodeURIComponent(T_PREFIX + "-空白"));
    const row = ((list && list.items) || []).filter(d => d.title === T_PREFIX + "-空白")[0];
    assert(!!row && row.format === "univer", "新建文档落库格式为 univer：" + (row && row.format));
    if(row) assert(String(row.content || "").length < 2000, "空白文档正文不是 HTML/快照大块：" + String(row.content || "").length + " 字符");
    await closeEditor();
  });

  await section("[C-F] 存量 Markdown：读时升级 → 保存转快照，格式/评论/图片不丢", async () => {
    const setup = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const doc = await API.post("/api/req-docs", { title: "${T_PREFIX}-存量Markdown", content: "占位",
        format: "markdown", docType: "other", status: "draft", visibility: "team" });
      /* 生成一张 40x30 的 PNG 作为正文图片，走文档附件上传（与粘贴截图同一通道） */
      const canvas = document.createElement("canvas"); canvas.width = 40; canvas.height = 30;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = "#2f6fed"; ctx.fillRect(0, 0, 40, 30);
      const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
      const fd = new FormData();
      fd.append("file", new File([blob], "e2e-shot.png", { type: "image/png" }));
      const csrf = (document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]*)/) || [])[1] || "";
      const res = await fetch("/hourglass/api/req-docs/" + encodeURIComponent(doc.id) + "/content-images",
        { method: "POST", credentials: "same-origin", headers: { "X-XSRF-TOKEN": decodeURIComponent(csrf) }, body: fd });
      const json = await res.json();
      const imgUrl = json && json.data && json.data.url;
      const md = [
        "## 目标",
        "",
        "这是 **加粗** 和 \`行内代码\`，还有 [站内链接](hgdoc://demo)。",
        "",
        "### 子节",
        "",
        "- 第一项",
        "- 第二项",
        "",
        "| 列A | 列B |",
        "| --- | --- |",
        "| 1 | 2 |",
        "",
        "![截图](" + imgUrl + ")"
      ].join("\\n");
      await API.put("/api/req-docs/" + encodeURIComponent(doc.id), {
        reqId: doc.reqId || null, title: doc.title, content: md, status: "draft", format: "markdown",
        docType: "other", parentId: null, categoryId: "", updatedAt: doc.updatedAt || null
      });
      const c = await API.post("/api/req-docs/" + encodeURIComponent(doc.id) + "/comments",
        { content: "这里需要补数据", quoteText: "目标" });
      return { id: doc.id, imgUrl: imgUrl, commentId: c.id };
    })()`);
    assert(!!setup.imgUrl && !!setup.commentId, "样本：图片上传与评论创建成功");

    const before = await apiGet("/api/req-docs/" + encodeURIComponent(setup.id));
    const beforeHist = await apiGet("/api/req-docs/" + encodeURIComponent(setup.id) + "/history");

    await openEditor(setup.id);
    await waitFor(`!!document.querySelector("#reqDocUniverBody canvas")`, "存量文档升级并挂载 Univer", 35000);
    const note = await evaluate(`(() => {
      const n = document.getElementById("reqDocUpgradeNote");
      return { hidden: n.hidden, text: (document.getElementById("reqDocUpgradeText") || {}).textContent || "",
        badge: (document.getElementById("reqDocFormat") || {}).textContent || "" };
    })()`);
    assert(note.hidden === false, "升级提示条出现");
    assert(/Markdown/.test(note.text) && /历史版本/.test(note.text), "提示条说明原文进历史版本：" + note.text);
    assert(note.badge === "文档", "编辑页徽标为「文档」：" + note.badge);

    /* 只读打开不写库：格式与正文仍是原 Markdown，历史条数不变 */
    const during = await apiGet("/api/req-docs/" + encodeURIComponent(setup.id));
    const duringHist = await apiGet("/api/req-docs/" + encodeURIComponent(setup.id) + "/history");
    assert(during.format === "markdown" && during.content === before.content, "升级只在内存，未保存前库内仍是 Markdown");
    assert(((duringHist && duringHist.items) || []).length === ((beforeHist && beforeHist.items) || []).length, "只读打开不产生历史版本");

    /* 保存：转成快照落库，原文进入历史 */
    await evaluate(`document.getElementById("reqDocSave").click(); true`);
    await waitFor(`(() => { const el = document.getElementById("reqDocSaved");
      return !!el && el.textContent.indexOf("未保存") === -1 && !el.classList.contains("is-saving"); })()`, "保存完成", 20000);
    await sleep(600);
    const after = await apiGet("/api/req-docs/" + encodeURIComponent(setup.id));
    assert(after.format === "univer", "保存后格式为 univer：" + after.format);
    const noteAfter = await evaluate(`document.getElementById("reqDocUpgradeNote").hidden`);
    assert(noteAfter === true, "保存后升级提示自动收起");

    const rendered = await evaluate(`(async () => {
      const io = await import("./js/core/univer-doc-io.js");
      const snap = io.parseSnapshot(${JSON.stringify(after.content)});
      const html = io.snapshotToHtml(snap);
      const text = io.snapshotToText(snap);
      const tpl = document.createElement("template"); tpl.innerHTML = html;
      const count = sel => tpl.content.querySelectorAll(sel).length;
      return {
        ok: !!snap, text: text,
        headings: count("p.UniverHeading, h1, h2, h3, h4, h5, h6"),
        bold: count("strong, b"),
        lists: count("li"),
        tables: count("table"),
        images: count("img"),
        imgSrc: (tpl.content.querySelector("img") || {}).getAttribute ? tpl.content.querySelector("img").getAttribute("src") : ""
      };
    })()`);
    assert(rendered.ok, "快照可解析");
    assert(/目标/.test(rendered.text) && /子节/.test(rendered.text), "标题文字保留");
    assert(/加粗/.test(rendered.text) && /行内代码/.test(rendered.text), "加粗与行内代码文字保留");
    assert(rendered.headings >= 2, "标题结构保留：" + rendered.headings);
    assert(rendered.bold >= 1, "加粗样式保留：" + rendered.bold);
    assert(rendered.lists >= 2, "列表项保留：" + rendered.lists);
    assert(rendered.tables >= 1, "表格保留：" + rendered.tables);
    assert(rendered.images >= 1 && String(rendered.imgSrc).indexOf("/api/attachments/") !== -1, "图片进入快照：" + rendered.imgSrc);

    const hist = await apiGet("/api/req-docs/" + encodeURIComponent(setup.id) + "/history");
    const histItems = (hist && hist.items) || [];
    const oldMeta = histItems.filter(h => h.format === "markdown")[0];
    assert(!!oldMeta, "原文自动进入历史版本（列表 format=markdown）：" + JSON.stringify(histItems.map(h => h.format)));
    let oldBody = null;
    if(oldMeta){
      oldBody = await apiGet("/api/req-docs/" + encodeURIComponent(setup.id) + "/history/" + encodeURIComponent(oldMeta.id));
    }
    assert(!!oldBody && String(oldBody.content || "").indexOf("## 目标") !== -1, "历史版本正文是原 Markdown 原文");

    const comments = await apiGet("/api/req-docs/" + encodeURIComponent(setup.id) + "/comments");
    const kept = ((comments && comments.items) || []).filter(c => c.id === setup.commentId && String(c.quoteText || "").indexOf("目标") !== -1)[0];
    assert(!!kept, "评论与引用文字在升级保存后仍然存在");

    await closeEditor();

    /* 阅读页：图片真实加载 + 评论高亮重新定位 */
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocComments(${JSON.stringify(setup.id)}))`);
    await waitFor(`!!document.querySelector("#reqDocReaderBody") && document.getElementById("reqDocReaderBody").textContent.indexOf("目标") !== -1`, "阅读页渲染升级后正文", 20000);
    await sleep(800);
    const reader = await evaluate(`(async () => {
      const body = document.getElementById("reqDocReaderBody");
      const img = body.querySelector("img");
      if(img && !img.complete) await new Promise(r => { img.onload = img.onerror = r; setTimeout(r, 4000); });
      return {
        html: body.innerHTML.length,
        img: !!img, imgW: img ? img.naturalWidth : 0, imgSrc: img ? img.getAttribute("src") : "",
        marks: Array.from(body.querySelectorAll("mark.rrd-hl")).map(m => m.textContent),
        hasTable: !!body.querySelector("table")
      };
    })()`);
    assert(reader.img === true && reader.imgW > 0, "阅读页图片正常加载：" + reader.imgSrc + " 宽 " + reader.imgW);
    assert(reader.hasTable === true, "阅读页表格保留");
    assert(reader.marks.some(t => String(t).indexOf("目标") !== -1), "评论高亮在升级后重新定位：" + JSON.stringify(reader.marks));
  });

  await section("[G] 编辑器内粘贴 / 复制图片：粘贴走附件上传，复制带回站内图片", async () => {
    const doc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: "${T_PREFIX}-粘贴图片", content: "",
        format: "univer", docType: "other", status: "draft", visibility: "team" });
    })()`);
    await openEditor(doc.id);
    await waitFor(`!!document.querySelector("#reqDocUniverBody canvas")`, "粘贴样本画布就绪", 30000);
    /* 点击画布取焦点。图片会画到画布上，点在图上是「选中图片」而不是正文光标，
       全选/复制会走绘图选择；这里按调用方给的落点避开图片区域。 */
    const clickCanvas = async (where) => {
      const r = await evaluate(`(() => { const c = document.querySelector("#reqDocUniverBody canvas");
        const b = c.getBoundingClientRect();
        return { x: b.left + 120, y: b.top + ${where === "bottom" ? "b.height - 40" : "120"} }; })()`);
      for(const type of ["mousePressed", "mouseReleased"]){
        await call("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
      }
      await sleep(400);
    };
    await clickCanvas();
    let perm = "";
    try{
      await cdp.send("Browser.grantPermissions", { origin: BASE.replace(/\/hourglass$/, ""),
        permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
      perm = "ok";
    }catch(e){ perm = String(e.message || e); }
    /* 截图粘贴：clipboardData.files 带一张 PNG（与用户复制截图一致），走编辑器自己的 paste 链路 */
    const dispatched = await evaluate(`(async () => {
      const inp = document.querySelector('#reqDocUniverBody [id^="univer-doc-selection-container-"] [contenteditable]')
        || document.querySelector("#reqDocUniverBody [contenteditable]");
      if(!inp) return "no-input";
      inp.focus();
      const c = document.createElement("canvas"); c.width = 48; c.height = 32;
      const g = c.getContext("2d"); g.fillStyle = "#2f6fed"; g.fillRect(0, 0, 48, 32);
      const blob = await new Promise(r => c.toBlob(r, "image/png"));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], "shot.png", { type: "image/png" }));
      const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
      inp.dispatchEvent(ev);
      return { handled: ev.defaultPrevented, files: dt.files.length };
    })()`);
    assert(dispatched.handled === true, "粘贴事件被编辑器接管（文件 " + dispatched.files + " 个）");
    /* 上传是异步的：先上传到附件，再插入快照；置脏说明插入已完成 */
    await waitFor(`/未保存的修改/.test((document.getElementById("reqDocSaved") || {}).textContent || "")`,
      "粘贴图片进入正文", 15000);
    await sleep(800);
    const readDoc = () => evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const io = await import("./js/core/univer-doc-io.js");
      const d = await API.get("/api/req-docs/" + encodeURIComponent(${JSON.stringify(doc.id)}));
      const snap = io.parseSnapshot(d.content);
      const html = io.snapshotToHtml(snap);
      const tpl = document.createElement("template"); tpl.innerHTML = html;
      return { format: d.format, imgs: Array.from(tpl.content.querySelectorAll("img")).map(i => i.getAttribute("src") || ""),
        saved: (document.getElementById("reqDocSaved") || {}).textContent || "" };
    })()`);
    let pasted = await (async () => {
      await evaluate(`document.getElementById("reqDocSave").click(); true`);
      await sleep(2500);
      return await readDoc();
    })();
    if(!pasted.imgs.length){
      console.log("  INFO 首次保存未带上粘贴图，重试一次：" + pasted.saved);
      await evaluate(`document.getElementById("reqDocSave").click(); true`);
      await sleep(2500);
      pasted = await readDoc();
    }
    assert(!/保存中/.test(pasted.saved), "保存动作已结束：" + pasted.saved);
    assert(pasted.format === "univer", "粘贴后文档仍是 univer：" + pasted.format);
    assert(pasted.imgs.length >= 1, "粘贴的图片进入正文：" + pasted.imgs.length);
    assert(pasted.imgs.every(src => /\/api\/attachments\//.test(src)),
      "图片以站内附件 URL 保存（非 base64）：" + JSON.stringify(pasted.imgs));

    /* 复制：⌘/Ctrl+A 全选、⌘/Ctrl+C 复制，读剪贴板 HTML（应含图片与站内 URL） */
    await clickCanvas("bottom");
    const mods = process.platform === "darwin" ? 4 : 2;
    for(const [ch, code, vk] of [["a", "KeyA", 65], ["c", "KeyC", 67]]){
      await call("Input.dispatchKeyEvent", { type: "keyDown", modifiers: mods, key: ch, code: code,
        windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await call("Input.dispatchKeyEvent", { type: "keyUp", modifiers: mods, key: ch, code: code,
        windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await sleep(700);
    }
    const copied = await evaluate(`(async () => {
      try{
        const items = await navigator.clipboard.read();
        for(const it of items){
          if(it.types.indexOf("text/html") !== -1){
            return { ok: true, html: await (await it.getType("text/html")).text() };
          }
        }
        return { ok: false, types: items.map(i => i.types) };
      }catch(e){ return { ok: false, err: String((e && e.message) || e) }; }
    })()`);
    if(copied.ok){
      assert(/<img/i.test(copied.html), "复制的 HTML 里包含图片");
      assert(/\/api\/attachments\//.test(copied.html), "复制的图片仍指向站内附件");
    }else{
      console.log("  INFO 剪贴板权限 " + perm + "，读取失败：" + (copied.err || JSON.stringify(copied.types)));
      assert(false, "复制后剪贴板可读（HTML 含图片）");
    }
    await closeEditor();
  });

  const errs = cdp.errors.filter(e => !/favicon|ResizeObserver/.test(e));
  if(errs.length){ failed++; console.log("\n页面错误：" + errs.slice(0, 5).join(" | ")); }
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASSED"));
}catch(e){
  failed++;
  console.log("\n致命错误：" + (e && e.stack || e));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
}
process.exit(failed ? 1 : 0);
