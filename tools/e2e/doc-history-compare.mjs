/* 文档历史与对比 E2E
   覆盖：
     A 历史快照：快照存的是「改前正文」，版本号连续递增；
     A1 默认阅读态：不带 mode 进入时展示排版后的正文，对比区不出现；
     B 同格式对比：真实正文改动能被识别，行号与差异计数正确；
     C 跨格式对比：Markdown 文档升级成在线文档后，排版记号变化不算正文改动
       （统一摊平成纯文字再比），并给出「正文格式不同」提示；
     D 恢复版本：恢复前当前正文先留档，恢复后正文回到所选版本。
   数据：E2Ews01 + e2eowner（同 doc-editor-consistency.mjs），按标题前缀精确清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E历史对比";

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
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
  ].filter(Boolean);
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-history-"));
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs)`, "切换空间后初始化", 20000);
    await evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
    await evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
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
  /* 打开历史与对比页并等差异渲染完成（默认阅读态，对比用例显式带 mode=compare） */
  const openHistory = async (docId, params = "&mode=compare") => {
    await call("Page.navigate", { url: BASE + "/#/dochistory?doc=" + encodeURIComponent(docId) + params });
    await waitFor(`document.body.dataset.view === "dochistory"`, "历史页打开", 20000);
    await waitFor(`(() => {
      const stats = document.getElementById("reqDocHistoryStats");
      const ident = document.getElementById("reqDocHistoryIdentical");
      const shell = document.getElementById("reqDocHistoryDiffShell");
      if(!stats || !stats.textContent.trim().length) return false;
      return (ident && !ident.hidden) || (shell && !shell.hidden);
    })()`, "差异统计渲染", 20000);
    await sleep(300);
  };
  const stats = () => evaluate(`(document.getElementById("reqDocHistoryStats") || {}).textContent || ""`);
  const footStat = () => evaluate(`(document.getElementById("reqDocHistoryFootStat") || {}).textContent || ""`);
  const fmtNote = () => evaluate(`(() => {
    const el = document.getElementById("reqDocHistoryFmtNote");
    if(!el) return { missing: true };
    return { hidden: el.hidden, text: el.textContent.trim() };
  })()`);

  await login(LOGIN_USER, PASS);

  const ids = { same: null, cross: null };

  await section("[准备] 建两个样本文档：同格式改动 + 跨格式升级", async () => {
    const r = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const docEditor = await import("./js/core/doc-editor.js");
      /* 同格式：先存一版，再改正文，产生一版历史快照 */
      const same = await API.post("/api/req-docs", { title: "${T_PREFIX}-同格式",
        content: "# 标题\\n\\n原始段落。\\n", format: "markdown", docType: "other", status: "draft", visibility: "team" });
      await API.put("/api/req-docs/" + same.id, { title: "${T_PREFIX}-同格式",
        content: "# 标题\\n\\n改过的段落。\\n", format: "markdown", docType: "other" });
      /* 跨格式：Markdown 正文不变，另存一版改成在线文档格式 */
      const cross = await API.post("/api/req-docs", { title: "${T_PREFIX}-跨格式",
        content: "# 跨格式标题\\n\\n跨格式正文段落。\\n", format: "markdown", docType: "other", status: "draft", visibility: "team" });
      await docEditor.ensureVendor();
      const snap = window.UniverDocsUi.convertClipboardHtmlToDocumentData(
        "<h1>跨格式标题</h1><p>跨格式正文段落。</p>", "e2e-history-cross");
      await API.put("/api/req-docs/" + cross.id, { title: "${T_PREFIX}-跨格式",
        content: JSON.stringify(snap), format: "univer", docType: "other" });
      return { same: same.id, cross: cross.id };
    })()`);
    ids.same = r.same; ids.cross = r.cross;
    assert(!!ids.same && !!ids.cross, "两个样本文档已创建");
  });

  await section("[A] 历史快照存的是改前正文，版本号连续", async () => {
    const rows = sql(`SELECT version_no, format, content FROM requirement_doc_history WHERE doc_id='${ids.same}' ORDER BY version_no`);
    const lines = rows.split("\n").filter(Boolean);
    assert(lines.length === 1, "同格式文档有 1 版快照（实际 " + lines.length + "）");
    assert(lines[0].indexOf("原始段落") !== -1 && lines[0].indexOf("改过的段落") === -1,
      "快照内容是改前正文：" + lines[0].slice(0, 60));
    const crossRows = sql(`SELECT version_no, format, content FROM requirement_doc_history WHERE doc_id='${ids.cross}' ORDER BY version_no`);
    const crossLines = crossRows.split("\n").filter(Boolean);
    assert(crossLines.length === 1, "跨格式文档有 1 版快照（实际 " + crossLines.length + "）");
    assert(crossLines[0].indexOf("\tmarkdown\t") !== -1, "跨格式文档的快照仍是升级前的 Markdown：" + crossLines[0].slice(0, 60));
  });

  await section("[A1] 默认以阅读态打开", async () => {
    await call("Page.navigate", { url: BASE + "/#/dochistory?doc=" + encodeURIComponent(ids.same) });
    await waitFor(`document.body.dataset.view === "dochistory"`, "历史页打开", 20000);
    await waitFor(`(() => {
      const read = document.getElementById("reqDocHistoryRead");
      return read && !read.hidden && !!document.querySelector("#reqDocHistoryReadBody h1");
    })()`, "默认阅读态渲染", 20000);
    const mode = await evaluate(`[...document.querySelectorAll("#reqDocHistoryModeSeg button")]
      .map(b => b.dataset.rhMode + ":" + b.getAttribute("aria-pressed")).join(",")`);
    assert(mode === "read:true,compare:false", "默认选中阅读：" + mode);
    const heading = await evaluate(`(document.querySelector("#reqDocHistoryReadBody h1") || {}).textContent || ""`);
    assert(heading === "标题", "阅读态按 Markdown 渲染标题：" + heading);
    const diffHidden = await evaluate(`(document.getElementById("reqDocHistoryDiffShell") || {}).hidden`);
    assert(diffHidden === true, "默认不展示源码对比区");
    const hashMode = await evaluate(`location.hash.indexOf("mode=compare") === -1`);
    assert(hashMode === true, "默认地址不写 mode=compare");
  });

  await section("[B] 同格式对比：真实改动能被识别", async () => {
    await openHistory(ids.same);
    const st = (await stats()).replace(/\s+/g, "");
    assert(st.indexOf("+1") !== -1 && st.indexOf("−1") !== -1, "差异计数为 +1 −1：" + st);
    assert((await footStat()).replace(/\s+/g, "") === "+1−1", "页脚差异计数一致：" + (await footStat()));
    const note = await fmtNote();
    assert(note.hidden === true, "同格式不显示格式提示");
    const rows = await evaluate(`document.querySelectorAll("#reqDocHistoryDiff .rh-drow.changed").length`);
    assert(rows === 1, "有 1 行被标记为改动（实际 " + rows + "）");
  });

  await section("[C] 跨格式对比：排版差异不算正文改动", async () => {
    await openHistory(ids.cross);
    const st = (await stats()).replace(/\s+/g, "");
    assert(st.indexOf("无差异") !== -1, "跨格式同文字应显示无差异：" + st);
    assert(st.indexOf("+0") !== -1 && st.indexOf("−0") !== -1, "跨格式差异计数为 +0 −0：" + st);
    const note = await fmtNote();
    assert(note.hidden === false, "跨格式显示格式提示");
    assert(note.text.indexOf("正文格式不同") !== -1, "提示文案：" + note.text);
    assert(note.text.indexOf("Markdown") !== -1 && note.text.indexOf("在线文档") !== -1, "提示标出两侧格式：" + note.text);
  });

  await section("[D] 恢复版本：先留档再回填", async () => {
    await openHistory(ids.same);
    const before = sql(`SELECT COUNT(*) FROM requirement_doc_history WHERE doc_id='${ids.same}'`);
    const cur = sql(`SELECT content FROM requirement_doc WHERE id='${ids.same}'`);
    assert(cur.indexOf("改过的段落") !== -1, "恢复前正文是改后的内容");
    await evaluate(`(() => { document.getElementById("reqDocHistoryRestore").click(); return true; })()`);
    await waitFor(`(() => {
      const dlg = document.getElementById("dlgConfirm");
      return !!dlg && dlg.classList.contains("open");
    })()`, "恢复确认框", 8000).catch(() => null);
    await evaluate(`(() => { document.getElementById("dlgConfirmOk").click(); return true; })()`);
    await sleep(1200);
    const after = sql(`SELECT content FROM requirement_doc WHERE id='${ids.same}'`);
    assert(after.indexOf("原始段落") !== -1 && after.indexOf("改过的段落") === -1, "恢复后正文回到所选版本：" + after.slice(0, 60));
    const afterN = sql(`SELECT COUNT(*) FROM requirement_doc_history WHERE doc_id='${ids.same}'`);
    assert(Number(afterN) === Number(before) + 1, "恢复前当前正文已留档（" + before + " → " + afterN + "）");
  });

  await section("[E] 收尾：清掉测试数据", async () => {
    wipeDocs();
    const left = testDocIds();
    assert(left.length === 0, "测试文档无残留");
  });

  const realErrors = cdp.errors.filter(e => !/ResizeObserver/.test(e));
  console.log("\n页面错误：" + (realErrors.length ? "\n  " + realErrors.join("\n  ") : "无"));
  console.log("HTTP 错误：" + (cdp.netErrors.length ? "\n  " + cdp.netErrors.slice(0, 8).join("\n  ") : "无"));
  if(realErrors.length) failed += realErrors.length;
}catch(e){
  failed++;
  console.log("\n套件异常：" + e.message);
}finally{
  try{ proc.kill(); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
}

console.log(failed ? `\ndoc-history-compare: FAIL（${failed}）` : "\ndoc-history-compare: ok");
process.exit(failed ? 1 : 0);
