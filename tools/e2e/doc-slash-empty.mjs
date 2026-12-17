/* 文档编辑器骨架 / 快捷插入 E2E
   覆盖：
     A 空文档占位 + 页面内标题 + 无 Univer 工具条（格式走选区浮条与「/」、块操作走段落条）；
     B 空段落按 / 打开快捷插入（AI 写作 / 格式两组），下移到标题 1 回车，输入文字后占位消失且置脏；
     C 非空段落按 / 同样唤起（6807e029 起任意光标位置唤起），Esc 关闭且「/」不落进正文；
     D 保存后快照写入标题 1 命名样式。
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
    await key("a", "KeyA", 65, process.platform === "darwin" ? 4 : 2);
    await sleep(200);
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


  const insertText = async t => call("Input.insertText", { text: t });
  const slashHidden = () => evaluate(`(() => { const el = document.querySelector(".rde-slash"); return !el || el.hidden; })()`);
  const docIdRef = {};

  await login(LOGIN_USER, PASS);

  await section("[A] 空文档占位 + 页面内标题 + 无 Univer 工具条", async () => {
    const doc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: "${T_PREFIX}-空文档", content: "", format: "univer",
        docType: "other", status: "draft", visibility: "team" });
    })()`);
    docIdRef.id = doc.id;
    await openEditor(doc.id);
    await sleep(1200);

    const sk = await evaluate(`(() => {
      const title = document.getElementById("reqDocTitle");
      const t = title.getBoundingClientRect();
      const comps = Array.from(document.querySelectorAll("#reqDocUniverBody [data-u-comp]"))
        .map(el => el.getAttribute("data-u-comp"));
      const toolbar = document.querySelector("#reqDocUniverBody [data-u-comp='ribbon-toolbar']");      const hm = document.querySelector("#reqDocUniverBody [data-u-comp='ribbon-header-menu']");
      const hmStyle = hm ? getComputedStyle(hm) : null;
      const hmRect = hm ? (() => { const r = hm.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null;
      const hmShown = !!hm && hmRect.w > 0 && hmRect.h > 0 && hmStyle.display !== "none" && hmStyle.visibility !== "hidden";
      const overflow = Array.from(document.querySelectorAll("#reqDocUniverBody *"))
        .filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(el).overflowX))
        .slice(0, 3)
        .map(el => ({ c: String(el.className || "").slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth }));
      return { editing: document.body.classList.contains("reqdoc-editing"),
        fontSize: getComputedStyle(title).fontSize,
        meta: !!document.querySelector(".reqdoc-docmeta"),
        comps: comps, hmShown: hmShown, hmRect: hmRect, hmStyle: hmStyle ? { d: hmStyle.display, v: hmStyle.visibility, p: hmStyle.position } : null, overflow: overflow,
        toolbarHidden: !toolbar || getComputedStyle(toolbar).display === "none" };
    })()`);
    assert(sk.editing === true, "编辑态 body.reqdoc-editing");
    assert(sk.fontSize === "30px", "页面内标题 30px：" + sk.fontSize);
    assert(sk.meta === true, "标题下属性行存在");
    console.log("  INFO header-menu " + JSON.stringify({ shown: sk.hmShown, rect: sk.hmRect, style: sk.hmStyle }));
    assert(sk.hmShown === false, "「开始/插入/视图」页签行不可见");
    assert(sk.toolbarHidden, "Univer 自带工具条不上屏（display:none，格式走选区浮条与段落条）");
    assert(sk.overflow.length === 0, "画布无横向滚动：" + JSON.stringify(sk.overflow));
    const shot = await call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync("/tmp/e2e-editor-empty.png", Buffer.from(shot.data, "base64"));
    console.log("SHOT /tmp/e2e-editor-empty.png");
  });

  await section("[B] 空段落 / 快捷插入：AI 组默认收起、组头可点记忆、搜索全展开", async () => {
    await clickCanvas();
    await key("/", "Slash", 191);
    const menu = await waitFor(`(() => {
      const el = document.querySelector(".rde-slash");
      if(!el || el.hidden) return null;
      return {
        items: Array.from(el.querySelectorAll("[data-rds-i]")).map(b => b.textContent.replace(/\\s+/g, " ").trim()),
        heads: Array.from(el.querySelectorAll(".rds-head")).map(h => ({
          name: h.getAttribute("data-rds-fold"),
          fold: h.classList.contains("is-fold"),
          expanded: h.getAttribute("aria-expanded"),
          count: (h.querySelector(".rds-fold-n") || {}).textContent || "",
          hasList: !!(h.nextElementSibling && h.nextElementSibling.classList.contains("rds-list"))
        }))
      };
    })()`, "快捷插入菜单打开", 5000);
    /* 默认态：AI 写作收成一行组头，格式/插入展开，别把后面的组挤到屏外 */
    assert(menu.items.length === 14, "默认 14 项可见（AI 5 项收起不计）：" + menu.items.length);
    assert(menu.heads.length === 3, "三个组头都在 → " + JSON.stringify(menu.heads.map(h => h.name)));
    assert(menu.heads[0].name === "AI 写作" && menu.heads[0].fold && menu.heads[0].expanded === "false"
      && menu.heads[0].count === "5" && !menu.heads[0].hasList, "AI 写作默认收起（组头计数 5，头后无列表）");
    assert(menu.heads[1].name === "格式" && !menu.heads[1].fold && menu.heads[1].count === "8" && menu.heads[1].hasList,
      "格式组默认展开 8 项");
    assert(menu.heads[2].name === "插入" && !menu.heads[2].fold && menu.heads[2].count === "6" && menu.heads[2].hasList,
      "插入组默认展开 6 项");
    /* 点组头展开 AI 组：条目全见、记忆落 localStorage */
    await evaluate(`document.querySelector('.rde-slash [data-rds-fold="AI 写作"]').click(); true`);
    await sleep(150);
    const expanded = await evaluate(`(() => {
      const el = document.querySelector(".rde-slash");
      const head = el.querySelector('[data-rds-fold="AI 写作"]');
      return { items: el.querySelectorAll("[data-rds-i]").length, expanded: head.getAttribute("aria-expanded"),
        fold: head.classList.contains("is-fold"), storage: localStorage.getItem("ds.rdeSlashGrp.v1") };
    })()`);
    assert(expanded.items === 19 && expanded.expanded === "true" && !expanded.fold,
      "点组头展开 AI 组（19 项全见）");
    assert(/"AI 写作":false/.test(expanded.storage || ""), "本机记忆已写 ds.rdeSlashGrp.v1：" + expanded.storage);
    assert(/AI 续写/.test(menu.items[0]) === false, "收起态首条不是 AI 项（上面 14 项从格式组起）");
    /* 展开后的条目顺序与旧口径一致 */
    const items2 = await evaluate(`(() => Array.from(document.querySelectorAll(".rde-slash [data-rds-i]"))
      .map(b => b.textContent.replace(/\\s+/g, " ").trim()))()`);
    assert(/AI 续写/.test(items2[0]) && /表格/.test(items2[12]), "展开后菜单内容：" + items2.join(" | "));
    assert(/引用块/.test(items2[13]) && /引用文档/.test(items2[18]), "插入分组 6 项：" + items2.slice(13).join(" | "));
    const off = await evaluate(`(() => {
      const el = document.querySelector(".rde-slash");
      const ai = Array.from(el.querySelectorAll("[data-rds-i]")).slice(0, 5);
      return { off: ai.map(b => b.classList.contains("is-off")),
        aria: ai.map(b => b.getAttribute("aria-disabled")),
        foot: (el.querySelector(".rds-foot") || {}).textContent || "" };
    })()`);
    assert(off.off.every(Boolean) && off.aria.every(v => v === "true"), "空文档里 AI 写作 5 项置灰：" + JSON.stringify(off));
    assert(/先写一段内容/.test(off.foot), "空文档给出素材提示：" + off.foot);
    const shot = await call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync("/tmp/e2e-editor-slash.png", Buffer.from(shot.data, "base64"));
    console.log("SHOT /tmp/e2e-editor-slash.png");
    /* 关掉再开：本机记忆仍生效（AI 组保持展开） */
    await key("Escape", "Escape", 27);
    await sleep(250);
    assert(await slashHidden(), "Esc 关闭菜单");
    await clickCanvas();
    await key("/", "Slash", 191);
    const reopen = await waitFor(`(() => { const el = document.querySelector(".rde-slash");
      return el && !el.hidden ? { items: el.querySelectorAll("[data-rds-i]").length,
        fold: el.querySelector('[data-rds-fold="AI 写作"]').classList.contains("is-fold") } : null; })()`,
      "菜单重开", 5000);
    assert(reopen.items === 19 && !reopen.fold, "重开菜单记住展开态（19 项）");
    /* 搜索时忽略收起状态全展开：命中「表格」1 项且没有收起的组头 */
    await evaluate(`(() => { const i = document.querySelector(".rde-slash .rds-search input");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i), "value").set.call(i, "表格");
      i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await sleep(150);
    const searched = await evaluate(`(() => { const el = document.querySelector(".rde-slash");
      return { foldHeads: el.querySelectorAll(".rds-head.is-fold").length,
        items: Array.from(el.querySelectorAll("[data-rds-i] b")).map(b => b.textContent) }; })()`);
    assert(searched.foldHeads === 0 && searched.items.length === 1 && searched.items[0] === "表格",
      "搜索时全展开并命中 1 项：" + JSON.stringify(searched.items));
    await evaluate(`(() => { const i = document.querySelector(".rde-slash .rds-search input");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i), "value").set.call(i, "");
      i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await sleep(150);
    /* 键盘只在可见条目间移动：下移 5 次到「标题 1」再回车 */
    for(let i = 0; i < 5; i++) await key("ArrowDown", "ArrowDown", 40);
    await sleep(150);
    const picked = await evaluate(`(() => { const b = document.querySelector('.rde-slash [data-rds-i][aria-selected="true"]');
      return b ? b.querySelector("b").textContent : null; })()`);
    assert(picked === "标题 1", "键盘下移 5 次落在「标题 1」：" + picked);
    await key("Enter", "Enter", 13);
    await sleep(300);
    assert(await slashHidden(), "Enter 后菜单关闭");
    await insertText("标题文字");
    await waitFor(`/未保存的修改/.test((document.getElementById("reqDocSaved") || {}).textContent || "")`,
      "插入标题并输入文字后置脏", 8000);
    assert(true, "插入标题并输入文字后正文置脏");
  });

  await section("[C] 非空段落按 / 同样唤起，「/」不落进正文", async () => {
    await clickCanvas();
    await key("/", "Slash", 191);
    const opened = await waitFor(`(() => { const el = document.querySelector(".rde-slash"); return !!el && !el.hidden; })()`,
      "非空段落菜单打开", 5000).then(() => true).catch(() => false);
    assert(opened, "非空段落按 / 同样唤起快捷插入");
    await key("Escape", "Escape", 27);
    await sleep(300);
    assert(await slashHidden(), "Esc 关闭，回普通输入");
  });

  await section("[D] 保存后快照写入标题 1 命名样式", async () => {
    await evaluate(`document.getElementById("reqDocSave").click()`);
    await waitFor(`/已自动保存|最后保存/.test((document.getElementById("reqDocSaved") || {}).textContent || "")`,
      "保存完成", 15000);
    const saved = await apiGet("/api/req-docs/" + encodeURIComponent(docIdRef.id));
    const content = String((saved && saved.content) || "");
    assert(content.indexOf('"namedStyleType":4') !== -1, "快照保存了标题 1 样式");
    assert(content.indexOf("标题文字") !== -1, "快照保存了标题文字");
    assert(content.indexOf("标题文字/") === -1 && content.indexOf("/标题文字") === -1, "「/」没有落进正文");
    await closeEditor();
  });

  const openSlash = async () => {
    await clickCanvas();
    await key("/", "Slash", 191);
    return waitFor(`(() => { const el = document.querySelector(".rde-slash"); return !!el && !el.hidden; })()`,
      "快捷插入菜单打开", 5000);
  };
  const clickSlashItem = async label => evaluate(`(() => {
    const el = document.querySelector(".rde-slash");
    if(!el || el.hidden) return false;
    const b = Array.from(el.querySelectorAll("[data-rds-i]"))
      .find(x => ((x.querySelector("b") || {}).textContent || "").trim() === ${JSON.stringify(label)});
    if(!b) return false;
    b.click(); return true;
  })()`);

  await section("[E] 插入分组：引用块写入 Univer 块类型", async () => {
    const doc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: "${T_PREFIX}-块", content: "", format: "univer",
        docType: "other", status: "draft", visibility: "team" });
    })()`);
    docIdRef.block = doc.id;
    await openEditor(doc.id);
    await sleep(900);
    await openSlash();
    assert(await clickSlashItem("引用块"), "点击「引用块」插入");
    await sleep(800);
    await evaluate(`document.getElementById("reqDocSave").click()`);
    await waitFor(`/已自动保存|最后保存/.test((document.getElementById("reqDocSaved") || {}).textContent || "")`,
      "块保存完成", 15000);
    const saved = await apiGet("/api/req-docs/" + encodeURIComponent(docIdRef.block));
    const content = String((saved && saved.content) || "");
    assert(/"blockType":"quote"/.test(content), "引用块写入快照");
    await closeEditor();
  });

  await section("[F] 斜杠插入站内引用：出链与反链", async () => {
    const targetTitle = `${T_PREFIX}-引用目标`;
    const ids = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const target = await API.post("/api/req-docs", { title: ${JSON.stringify(targetTitle)}, content: "", format: "univer",
        docType: "other", status: "draft", visibility: "team" });
      const source = await API.post("/api/req-docs", { title: "${T_PREFIX}-引用来源", content: "", format: "univer",
        docType: "other", status: "draft", visibility: "team" });
      return { target: target.id, source: source.id };
    })()`);
    docIdRef.refTarget = ids.target;
    docIdRef.refSource = ids.source;
    await openEditor(ids.source);
    await sleep(900);
    await openSlash();
    assert(await clickSlashItem("引用文档"), "点击「引用文档」打开选择器");
    await waitFor(`(() => { const d = document.getElementById("dlgReqRefPick"); return !!d && d.classList.contains("open"); })()`,
      "引用文档选择器打开", 5000);
    /* 列表是异步拉取的：按标题过滤后再等目标行出现，避免「加载中…」阶段空点 */
    await evaluate(`(() => {
      const input = document.getElementById("reqRefPickQuery");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, ${JSON.stringify(targetTitle)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    const picked = await waitFor(`(() => {
      const row = Array.from(document.querySelectorAll("#reqRefPickList [data-ref-pick]"))
        .find(b => b.dataset.refTitle === ${JSON.stringify(targetTitle)});
      if(!row) return false;
      row.click(); return true;
    })()`, "列表出现目标文档", 8000);
    assert(picked, "选择目标文档");
    await waitFor(`!document.querySelector("#dlgReqRefPick.open")`, "选择器关闭", 5000);
    await sleep(800);
    await evaluate(`document.getElementById("reqDocSave").click()`);
    await waitFor(`/已自动保存|最后保存/.test((document.getElementById("reqDocSaved") || {}).textContent || "")`,
      "站内引用保存完成", 15000);
    const saved = await apiGet("/api/req-docs/" + encodeURIComponent(ids.source));
    const content = String((saved && saved.content) || "");
    assert(content.indexOf("#/requirements?doc=" + ids.target) !== -1, "正文写入站内深链");
    const links = await apiGet("/api/req-docs/" + encodeURIComponent(ids.source) + "/links");
    assert(((links && links.visible) || []).some(d => d.docId === ids.target), "出链包含目标文档");
    const back = await apiGet("/api/req-docs/" + encodeURIComponent(ids.target) + "/backlinks");
    assert(((back && back.visible) || []).some(d => d.docId === ids.source), "目标文档反链包含来源");
    /* 编辑态点击引用：保存后没有未保存修改，应收起编辑器并打开目标阅读页 */
    const cv = await evaluate(`(() => { const c = document.querySelector("#reqDocUniverBody canvas");
      const b = c.getBoundingClientRect(); return { x: b.left, y: b.top }; })()`);
    let spot = null;
    outer:
    for(let dy = 48; dy <= 120; dy += 8){
      for(let dx = 60; dx <= 440; dx += 16){
        await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: cv.x + dx, y: cv.y + dy });
        await sleep(30);
        const cur = await evaluate(`getComputedStyle(document.querySelector("#reqDocUniverBody canvas")).cursor`);
        if(cur === "pointer"){ spot = { dx, dy }; break outer; }
      }
    }
    assert(spot, "悬停站内引用显示手型");
    if(spot){
      for(const type of ["mousePressed", "mouseReleased"]){
        await call("Input.dispatchMouseEvent", { type, x: cv.x + spot.dx, y: cv.y + spot.dy, button: "left", clickCount: 1 });
      }
      const opened = await waitFor(`(() => { const t = document.querySelector("#reqDocReader .rrd-title-text");
        return document.getElementById("reqDocEditPage").hidden && !!t && t.textContent.trim() === ${JSON.stringify(targetTitle)}; })()`,
      "点击引用打开目标文档", 15000).then(() => true).catch(() => false);
      assert(opened, "编辑态点击站内引用打开目标阅读页");
    }
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(ids.source)}))`);
    await sleep(300);
    await closeEditor();
  });

  await section("[G] 含 ZWJ 的段落可直接接收 AI 替换", async () => {
    const res = await evaluate(`(async () => {
      const m = await import("./js/core/doc-editor.js");
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:-2000px;top:0;width:700px;height:420px;";
      document.body.appendChild(host);
      const view = await m.openDocView({ container: host, html: "<p>👨‍👩‍👧‍👧</p><p><br></p>", readOnly: false });
      const snap = view.getSnapshot();
      const src = view.getParagraphBefore(snap.body.dataStream.length);
      const replaced = src ? await view.replaceRange(src.start, src.end, src.text, "替换成功") : false;
      const after = view.getText();
      try{ view.dispose(); }catch(e){}
      host.remove();
      return { source: src && src.text, replaced: replaced, after: after };
    })()`);
    assert(res && res.source === "👨‍👩‍👧‍👧", "素材保留 ZWJ 与原始偏移：" + JSON.stringify(res));
    assert(res && res.replaced === true && /替换成功/.test(res.after || ""),
      "AI 原文校验通过并替换成功：" + JSON.stringify(res));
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
