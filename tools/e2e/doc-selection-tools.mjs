/* 文档画布选区工具 E2E
   覆盖：
     A 选区浮条：选中文字后出现「评论 / 复制链接 / 引用转发」；
     B 浮条评论：引用选区 → 发表评论 → 阅读页可按引用文字重新定位高亮；
     C 复制选区链接：链接带 q 参数，阅读页打开后定位并闪烁；
     D ⌘⌥M：键盘直接对选区发起评论；
     E 右键菜单：剪切/复制/粘贴/全选/分割线/删除本段/评论/复制链接/引用转发，命令可执行。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2E选区工具，按前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E选区工具";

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
const port = Number(process.env.E2E_PORT || (9500 + Math.floor(Math.random() * 300)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-selection-tools-"));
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
  let curSession = sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
  call = (m, p) => cdp.send(m, p, curSession);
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
    await waitFor(`!!document.querySelector("#reqDocUniverBody canvas")`, "Univer 画布已挂载", 30000);
    /* 画布挂载后正文模型与选区服务还要一拍就绪，早操作会让全选/格式落空 */
    await sleep(900);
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
  /* 画布是 canvas，无法用 DOM Range 选字：键盘全选后用一次合成 mouseup 触发选区浮条 */
  const selectAllAndBubble = async () => {
    await clickCanvas();
    /* Univer/飞书是渐进式全选：第一次选当前块，第二次扩到全文 */
    for(let n = 0; n < 2; n++){
      await key("a", "KeyA", 65, process.platform === "darwin" ? 4 : 2);
      await sleep(200);
    }
    const ok = await evaluate(`(() => {
      const c = document.querySelector("#reqDocUniverBody canvas");
      const b = c.getBoundingClientRect();
      c.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: b.left + b.width / 2,
        clientY: b.top + b.height / 2, button: 0 }));
      return true;
    })()`);
    await waitFor(`(() => { const el = document.getElementById("rdeSelbar"); return !!el && !el.hidden; })()`,
      "选区浮条出现", 6000);
    return ok;
  };

  await login(LOGIN_USER, PASS);

  await section("[A] 选区浮条：评论 / 复制链接 / 引用转发", async () => {
    const doc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: "${T_PREFIX}-浮条",
        content: "## 目标\\n\\n这是加粗的文字，用于选区评论。", format: "markdown",
        docType: "other", status: "draft", visibility: "team" });
    })()`);
    await openEditor(doc.id);
    await selectAllAndBubble();
    const bar = await evaluate(`(() => {
      const el = document.getElementById("rdeSelbar");
      return { acts: Array.from(el.querySelectorAll("[data-rde-act]")).map(b => b.getAttribute("data-rde-act")),
        text: el.textContent };
    })()`);
    assert(bar.acts.indexOf("comment") !== -1, "浮条包含「评论」：" + JSON.stringify(bar.acts));
    assert(bar.acts.indexOf("link") !== -1, "浮条包含「复制链接」");
    assert(bar.acts.indexOf("quote") !== -1, "浮条包含「引用转发」");
    const fmtActs = ["bold", "italic", "underline", "strike", "code", "align-left", "align-center", "align-right", "addlink"];
    assert(fmtActs.every(a => bar.acts.indexOf(a) !== -1), "浮条包含格式/对齐/链接：" + JSON.stringify(bar.acts));
    assert(/评论/.test(bar.text) && /复制链接/.test(bar.text) && /引用转发/.test(bar.text), "浮条文案正确：" + bar.text);
    globalThis.__docId = doc.id;
  });

  await section("[A2] 浮条格式：加粗与行内代码写入正文", async () => {
    const docId = globalThis.__docId;
    await evaluate(`document.querySelector('#rdeSelbar [data-rde-act="bold"]').click(); true`);
    await sleep(300);
    await selectAllAndBubble();
    await evaluate(`document.querySelector('#rdeSelbar [data-rde-act="code"]').click(); true`);
    await sleep(500);
    /* 平时保存按钮不出现（隐藏态点击会走手动 final 链路），这里等自动保存落地 */
    await waitFor(`/已自动保存|最后保存/.test((document.getElementById("reqDocSaved") || {}).textContent || "")`,
      "格式保存完成", 15000);
    const saved = await apiGet("/api/req-docs/" + encodeURIComponent(docId));
    const content = String((saved && saved.content) || "");
    assert(/"bl":1/.test(content), "加粗已写入快照");
    assert(/F2F3F5/i.test(content) && /monospace/i.test(content), "行内代码（等宽+浅底）已写入快照");
  });

  await section("[B] 浮条评论：引用选区发表评论，阅读页重新定位高亮", async () => {
    const docId = globalThis.__docId;
    await evaluate(`document.querySelector('#rdeSelbar [data-rde-act="comment"]').click(); true`);
    const quoted = await waitFor(`(() => {
      const chip = document.getElementById("reqDocCommentQuoteChip");
      const txt = document.getElementById("reqDocCommentQuoteText");
      return !chip.hidden && txt.textContent;
    })()`, "引用进入评论框", 5000);
    assert(/目标/.test(quoted), "引用文字包含选中内容：" + String(quoted).slice(0, 40));
    /* 焦点由 setTimeout(60ms) 补上，紧跟引用出现时可能还没轮到 */
    const focused = await waitFor(`document.activeElement === document.getElementById("reqDocCommentInput")`,
      "焦点进入评论输入框", 3000);
    assert(focused === true, "焦点进入评论输入框");
    await evaluate(`(() => {
      const ta = document.getElementById("reqDocCommentInput");
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), "value").set;
      set.call(ta, "浮条选区评论");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("reqDocCommentSend").click();
      return true;
    })()`);
    await waitFor(`(document.getElementById("reqDocCommentList").textContent || "").indexOf("浮条选区评论") !== -1`,
      "评论列表出现新评论", 8000);
    const comments = await apiGet("/api/req-docs/" + encodeURIComponent(docId) + "/comments");
    const created = ((comments && comments.items) || []).filter(c => c.content === "浮条选区评论")[0];
    assert(!!created && /目标/.test(created.quoteText || ""), "评论保存了选区引用：" + (created && created.quoteText || "").slice(0, 40));
    /* 编辑态锚点：高亮是视图装饰，不应把正文置脏 */
    await sleep(300);
    const dirtyText = await evaluate(`(document.getElementById("reqDocSaved") || {}).textContent || ""`);
    assert(!/未保存/.test(dirtyText), "评论锚点不把正文置脏：" + dirtyText.trim());
    const quoteSel = `#reqDocCommentList .reqdoc-comment-quote[data-rrd-quote-comment]`;
    assert(await evaluate(`!!document.querySelector(${JSON.stringify(quoteSel)})`), "评论引用块可点击定位");
    await evaluate(`document.querySelector(${JSON.stringify(quoteSel)}).click(); true`);
    await waitFor(`(() => { const el = document.getElementById("rdeSelbar"); return !!el && !el.hidden; })()`,
      "点击引用块后正文选中对应文字", 5000);
    assert(true, "点击引用块定位到正文");
    await closeEditor();
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocComments(${JSON.stringify(docId)}))`);
    await waitFor(`!!document.getElementById("reqDocReaderBody")
      && (document.getElementById("reqDocReaderBody").textContent || "").indexOf("目标") !== -1`, "阅读页渲染正文", 20000);
    await waitFor(`document.querySelectorAll("#reqDocReaderBody mark.rrd-hl").length > 0`, "评论划线重新定位", 8000);
    const marks = await evaluate(`Array.from(document.querySelectorAll("#reqDocReaderBody mark.rrd-hl")).map(m => m.textContent)`);
    assert(marks.join("").indexOf("目标") !== -1, "高亮文字命中引用：" + JSON.stringify(marks).slice(0, 60));
    await evaluate(`import("./js/core/router.js").then(m => m.showView("requirements"))`);
    await sleep(400);
  });

  await section("[C] 复制选区链接：阅读页定位并闪烁", async () => {
    const docId = globalThis.__docId;
    await evaluate(`(() => { window.__copied = "";
      const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = function(t){ window.__copied = String(t || ""); return orig(t); };
      return true; })()`);
    await openEditor(docId);
    await selectAllAndBubble();
    await evaluate(`document.querySelector('#rdeSelbar [data-rde-act="link"]').click(); true`);
    const link = await waitFor(`window.__copied`, "复制链接写入剪贴板", 5000);
    assert(/#\/requirements\?doc=/.test(link) && /[?&]q=/.test(link) && /view=read/.test(link),
      "链接带 doc/view/q 参数：" + String(link).slice(0, 120));
    /* 新标签页打开，等同于从聊天里点链接：同一标签只改 hash 不会重走深链 */
    const t2 = await cdp.send("Target.createTarget", { url: link });
    const a2 = await cdp.send("Target.attachToTarget", { targetId: t2.targetId, flatten: true });
    const backSession = curSession;
    curSession = a2.sessionId;
    for(const d of ["Page", "Runtime"]) await cdp.send(`${d}.enable`, {}, curSession);
    await waitFor(`location.hash.indexOf("q=") !== -1 && !!document.getElementById("reqDocReaderBody")
      && (document.getElementById("reqDocReaderBody").textContent || "").indexOf("目标") !== -1`, "深链打开阅读页", 25000);
    await waitFor(`document.querySelectorAll("#reqDocReaderBody mark.rrd-sel-flash").length > 0`, "阅读页选区闪烁", 10000);
    const flash = await evaluate(`Array.from(document.querySelectorAll("#reqDocReaderBody mark.rrd-sel-flash")).map(m => m.textContent).join("")`);
    assert(flash.indexOf("目标") !== -1, "闪烁命中选区文字：" + flash.slice(0, 40));
    await cdp.send("Target.closeTarget", { targetId: t2.targetId });
    curSession = backSession;
  });

  await section("[D] ⌘⌥M 直接评论选区", async () => {
    const docId = globalThis.__docId;
    await openEditor(docId);
    await clickCanvas();
    for(let n = 0; n < 2; n++){
      await key("a", "KeyA", 65, process.platform === "darwin" ? 4 : 2);
      await sleep(200);
    }
    const mods = process.platform === "darwin" ? 5 : 3;   // meta/ctrl + alt
    await key("m", "KeyM", 77, mods);
    const quoted = await waitFor(`(() => {
      const chip = document.getElementById("reqDocCommentQuoteChip");
      return !chip.hidden && document.getElementById("reqDocCommentQuoteText").textContent;
    })()`, "快捷键评论引用进入输入框", 5000);
    assert(/目标/.test(quoted), "快捷键读到选区文字：" + String(quoted).slice(0, 40));
    await evaluate(`document.getElementById("reqDocCommentQuoteClear").click(); true`);
  });

  await section("[E] 右键菜单：命令与选区动作", async () => {
    await evaluate(`(() => {
      const c = document.querySelector("#reqDocUniverBody canvas");
      const b = c.getBoundingClientRect();
      c.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true,
        clientX: b.left + b.width / 2, clientY: b.top + b.height / 2, button: 2 }));
      return true;
    })()`);
    const menu = await waitFor(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      if(!el || el.hidden) return null;
      return { acts: Array.from(el.querySelectorAll("[data-rde-cm]")).map(b => b.getAttribute("data-rde-cm")),
        text: el.textContent };
    })()`, "右键菜单打开", 5000);
    ["cut", "copy", "paste", "selectall", "hr", "delpara", "link", "quote"].forEach(act => {
      assert(menu.acts.indexOf(act) !== -1, "右键菜单包含 " + act);
    });
    assert(/剪切/.test(menu.text) && /粘贴/.test(menu.text) && /插入分割线/.test(menu.text)
      && /删除本段/.test(menu.text), "菜单文案正确：" + menu.text.slice(0, 80));
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="hr"]').click(); true`);
    await waitFor(`/未保存的修改/.test((document.getElementById("reqDocSaved") || {}).textContent || "")`,
      "菜单命令写入正文并置脏", 8000);
    assert(true, "水平分割线命令已执行");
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
