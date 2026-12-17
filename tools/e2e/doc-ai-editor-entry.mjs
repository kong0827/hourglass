/* 文档编辑器 AI 入口 E2E
   覆盖：
     A 划词 AI：Univer 选区浮条出现「AI」→ 10 个动作 + 提要求/提为工作项；
       翻译建议卡 → 替换 → 保存，正文落库；总结建议卡只可复制、无替换/插入；
     B 斜杠 AI：空段落「/」菜单分「AI 写作 / 格式」两组；AI 续写 → 插入到当前位置；
     C 390 窄屏：顶部 AI 入口保留、划词 AI 菜单不出屏。
   AI 请求在页面内 mock（后端只跑文档接口），服务端动作口径由单测覆盖。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E文档AI入口";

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
const port = Number(process.env.E2E_PORT || (9800 + Math.floor(Math.random() * 300)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-ai-entry-"));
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
  /* 逐页对照审计用：E2E_SHOTS=1 时把关键状态截图到 docs/audit/doc-ai-entry-2026-12-06/ */
  const shotDir = process.env.E2E_SHOTS ? path.resolve("docs/audit/doc-ai-entry-2026-12-06") : null;
  const shot = async name => {
    if(!shotDir) return;
    fs.mkdirSync(shotDir, { recursive: true });
    const r = await call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(shotDir, name + ".png"), Buffer.from(r.data, "base64"));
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
    /* 干净草稿会弹「仍是草稿」确认；已发布或未改动可能直接关，两种都接受 */
    await waitFor(`(() => {
      const page = document.getElementById("reqDocEditPage");
      if(page && page.hidden) return "closed";
      const d = document.getElementById("dlgReqDocClose");
      return (d && !d.hidden && getComputedStyle(d).display !== "none") ? "dialog" : "";
    })()`, "关闭处理", 6000);
    await evaluate(`(() => {
      const page = document.getElementById("reqDocEditPage");
      if(page && page.hidden) return "closed";
      const discard = document.getElementById("dlgReqDocCloseDiscard");
      if(discard && !discard.hidden){ discard.click(); return "discard"; }
      const cancel = document.getElementById("dlgReqDocCloseCancel");
      if(cancel && cancel.textContent === "留在草稿"){ cancel.click(); return "stays-draft"; }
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
  const MOD = process.platform === "darwin" ? 4 : 2;
  const selectAllAndBubble = async () => {
    await clickCanvas();
    for(let n = 0; n < 2; n++){
      await key("a", "KeyA", 65, MOD);
      await sleep(200);
    }
    await evaluate(`(() => {
      const c = document.querySelector("#reqDocUniverBody canvas");
      const b = c.getBoundingClientRect();
      c.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: b.left + b.width / 2,
        clientY: b.top + b.height / 2, button: 0 }));
      return true;
    })()`);
    await waitFor(`(() => { const el = document.getElementById("rdeSelbar"); return !!el && !el.hidden; })()`,
      "选区浮条出现", 8000);
  };
  const mockSelection = () => evaluate(`(() => {
    if(window.__aiSelMocked) return true;
    window.__aiSelMocked = true;
    window.__aiSelReq = null;
    const real = window.fetch.bind(window);
    let capsPromise = null;
    const readCaps = () => {
      if(!capsPromise){
        capsPromise = real("/hourglass/api/ai/capabilities", { credentials: "same-origin" }).then(r => r.json()).then(j => {
          const caps = j.data || {};
          (caps.capabilities || []).forEach(c => {
            if(c.id === "reqdoc.selection"){ c.available = true; delete c.unavailableReason; }
          });
          return { code: 0, data: caps };
        });
      }
      return capsPromise;
    };
    window.fetch = function(input, init){
      const url = typeof input === "string" ? input : input.url;
      let path = "";
      try{ path = new URL(url, location.href).pathname; }catch(e){ path = String(url); }
      const method = String((init && init.method) || "GET").toUpperCase();
      if(method === "GET" && /\\/api\\/ai\\/capabilities$/.test(path)){
        return readCaps().then(j => new Response(JSON.stringify(j), { status: 200,
          headers: { "content-type": "application/json; charset=utf-8" } }));
      }
      if(method === "POST" && /\\/api\\/ai\\/reqdoc\\/[^/]+\\/selection$/.test(path)){
        let body = {};
        try{ body = JSON.parse((init && init.body) || "{}"); }catch(e){ body = {}; }
        window.__aiSelReq = body;
        const data = body.action === "translate"
          ? { action: "translate", text: "Enter production canary after the test environment passes.", notes: [],
              beforeChars: 16, afterChars: 56, usage: { totalTokens: 120, promptTokens: 90, completionTokens: 30, model: "mock-model" } }
          : body.action === "summarize"
          ? { action: "summarize", text: "- 先验证测试环境\\n- 通过后进入生产灰度", notes: [],
              beforeChars: 16, afterChars: 20, usage: { totalTokens: 80, promptTokens: 60, completionTokens: 20, model: "mock-model" } }
          : { action: body.action, text: "灰度期间每 5 分钟检查一次核心指标。", notes: ["指标阈值未在原文定义"],
              beforeChars: 16, afterChars: 18, usage: { totalTokens: 90, promptTokens: 70, completionTokens: 20, model: "mock-model" } };
        return Promise.resolve(new Response(JSON.stringify({ code: 0, data }), { status: 200,
          headers: { "content-type": "application/json; charset=utf-8" } }));
      }
      return real(input, init);
    };
    return true;
  })()`);
  /* 能力注册表里本文档域的开关默认关着：mock 后强制重载一次，让入口按“可用”渲染 */
  const reloadCaps = () => evaluate(`import("./js/core/ai-actions.js").then(m => m.load(true)).then(() => true)`);

  await login(LOGIN_USER, PASS);

  await section("[A] 划词 AI：菜单 → 翻译建议 → 替换 → 保存", async () => {
    const doc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: "${T_PREFIX}-划词",
        content: "## 发布步骤\\n\\n测试环境验证通过后进入生产灰度。", format: "markdown",
        docType: "other", status: "draft", visibility: "team" });
    })()`);
    globalThis.__docId = doc.id;
    await openEditor(doc.id);
    await mockSelection();
    await reloadCaps();
    await selectAllAndBubble();

    const acts = await evaluate(`Array.from(document.querySelectorAll("#rdeSelbar [data-rde-act]")).map(b => b.getAttribute("data-rde-act"))`);
    assert(acts.indexOf("ai") !== -1, "浮条包含「AI」：" + JSON.stringify(acts));
    assert(acts.indexOf("comment") !== -1 && acts.indexOf("link") !== -1, "原有评论/链接仍在");

    await evaluate(`document.querySelector("#rdeSelbar [data-rde-act='ai']").click(); true`);
    await waitFor(`(() => { const el = document.querySelector(".rda-ai-menu"); return !!el && !el.hidden; })()`, "AI 二级菜单打开", 6000);
    await shot("A-划词AI菜单-1440");
    const menu = await evaluate(`(() => {
      const el = document.querySelector(".rda-ai-menu");
      return { items: Array.from(el.querySelectorAll("[data-rda-ai]")).map(b => b.getAttribute("data-rda-ai")),
        text: el.textContent };
    })()`);
    for(const id of ["rewrite", "shorten", "expand", "polish", "continue", "acceptance", "explain", "summarize", "translate", "proofread"]){
      assert(menu.items.indexOf(id) !== -1, "菜单包含 " + id);
    }
    assert(menu.items.indexOf("custom") !== -1 && menu.items.indexOf("to_task") !== -1, "菜单底部有提要求/提为工作项");
    assert(/翻译/.test(menu.text) && /校对/.test(menu.text) && /总结/.test(menu.text), "菜单文案含翻译/校对/总结");

    await evaluate(`document.querySelector(".rda-ai-menu [data-rda-ai='translate']").click(); true`);
    await sleep(900);
    await waitFor(`(() => { const el = document.querySelector(".rda-card"); return !!el && !el.hidden
      && (el.querySelector(".rda-title") || {}).textContent === "翻译建议"; })()`, "翻译建议卡", 8000);
    await waitFor(`(() => { const el = document.querySelector(".rda-card .rda-sug");
      return !!el && el.textContent.indexOf("Enter production canary") >= 0; })()`, "翻译建议文本", 8000);
    await shot("B-翻译建议卡-1440");
    const req = await evaluate("window.__aiSelReq");
    assert(req && req.action === "translate", "请求 action=translate：" + JSON.stringify(req && req.action));
    assert(req && req.format === "univer", "请求 format=univer：" + JSON.stringify(req && req.format));
    assert(req && String(req.selection).indexOf("测试环境") >= 0, "请求携带真实选区文字");

    await evaluate(`document.querySelector(".rda-card [data-rda='replace']").click(); true`);
    await waitFor(`document.getElementById("reqDocSaved").textContent.indexOf("未保存") >= 0`, "替换后置脏", 6000);
    await evaluate(`document.getElementById("reqDocSave").click(); true`);
    await waitFor(`(() => { const el = document.getElementById("reqDocSaved");
      return !!el && !el.classList.contains("is-dirty") && !el.classList.contains("is-saving"); })()`, "保存完成", 12000);
    const saved = await apiGet("/api/req-docs/" + doc.id);
    assert(String(saved && saved.content).indexOf("Enter production canary") >= 0, "正文已落库翻译结果");

    /* 总结：只给要点，卡片不提供替换/插入，也不显示字数变化 */
    await selectAllAndBubble();
    await evaluate(`document.querySelector("#rdeSelbar [data-rde-act='ai']").click(); true`);
    await waitFor(`(() => { const el = document.querySelector(".rda-ai-menu"); return !!el && !el.hidden; })()`, "总结前 AI 菜单", 6000);
    await evaluate(`document.querySelector(".rda-ai-menu [data-rda-ai='summarize']").click(); true`);
    await waitFor(`(() => { const el = document.querySelector(".rda-card"); return !!el && !el.hidden
      && (el.querySelector(".rda-title") || {}).textContent === "要点总结"; })()`, "总结建议卡", 8000);
    await waitFor(`(() => { const el = document.querySelector(".rda-card .rda-sug");
      return !!el && el.textContent.indexOf("先验证测试环境") >= 0; })()`, "总结要点文本", 8000);
    const sum = await evaluate(`(() => { const el = document.querySelector(".rda-card");
      return { actions: Array.from(el.querySelectorAll("[data-rda]")).map(b => b.getAttribute("data-rda")),
        delta: !!el.querySelector(".rda-delta") }; })()`);
    assert(sum.actions.indexOf("copy") !== -1 && sum.actions.indexOf("retry") !== -1, "总结卡片可复制/重新生成：" + JSON.stringify(sum.actions));
    assert(sum.actions.indexOf("replace") === -1 && sum.actions.indexOf("insert") === -1, "总结卡片不提供替换/插入");
    assert(!sum.delta, "总结卡片不显示字数变化");
    const sumReq = await evaluate("window.__aiSelReq");
    assert(sumReq && sumReq.action === "summarize", "请求 action=summarize：" + JSON.stringify(sumReq && sumReq.action));
    await evaluate(`document.querySelector(".rda-card [data-rda='close']").click(); true`);
    await waitFor(`document.querySelector(".rda-card").hidden`, "总结卡片关闭", 6000);
    const afterSum = await apiGet("/api/req-docs/" + doc.id);
    assert(String(afterSum && afterSum.content) === String(saved && saved.content), "总结不写回正文");
  });

  await section("[B] 斜杠 AI：分组 → 续写 → 插入当前位置", async () => {
    const docId = globalThis.__docId;
    /* 全选后右移到末尾，再回车开一个空段落 */
    await selectAllAndBubble();
    await key("ArrowRight", "ArrowRight", 39);
    await sleep(200);
    await key("Enter", "Enter", 13);
    await sleep(300);
    await key("/", "Slash", 191);
    await waitFor(`(() => { const el = document.getElementById("rdeSlashMenu"); return !!el && !el.hidden; })()`,
      "斜杠菜单打开", 6000);
    await shot("C-斜杠AI菜单-1440");
    const slash = await evaluate(`(() => {
      const el = document.getElementById("rdeSlashMenu");
      return { text: el.textContent, count: el.querySelectorAll("[data-rds-i]").length };
    })()`);
    assert(/AI 写作/.test(slash.text) && /格式/.test(slash.text), "斜杠菜单分 AI 写作 / 格式两组");
    assert(/AI 续写/.test(slash.text) && /AI 翻译上一段/.test(slash.text), "AI 组包含续写/翻译上一段");
    assert(slash.count === 19, "菜单共 19 项（5 AI + 8 格式 + 6 插入）：" + slash.count);

    await evaluate(`document.querySelector("#rdeSlashMenu [data-rds-i='0']").click(); true`);
    await waitFor(`(() => { const el = document.querySelector(".rda-card"); return !!el && !el.hidden
      && (el.querySelector(".rda-title") || {}).textContent === "续写建议"; })()`, "续写建议卡", 8000);
    const req = await evaluate("window.__aiSelReq");
    assert(req && req.action === "continue", "斜杠续写请求 action=continue");
    assert(req && String(req.selection).indexOf("production canary") >= 0, "斜杠 AI 以上一段（译文）为素材");
    await waitFor(`(() => { const el = document.querySelector(".rda-card .rda-sug");
      return !!el && el.textContent.indexOf("每 5 分钟") >= 0; })()`, "续写建议文本", 8000);
    await evaluate(`document.querySelector(".rda-card [data-rda='insert']").click(); true`);
    await waitFor(`document.getElementById("reqDocSaved").textContent.indexOf("未保存") >= 0`, "插入后置脏", 6000);
    await evaluate(`document.getElementById("reqDocSave").click(); true`);
    await waitFor(`(() => { const el = document.getElementById("reqDocSaved");
      return !!el && !el.classList.contains("is-dirty") && !el.classList.contains("is-saving"); })()`, "保存完成", 12000);
    const saved = await apiGet("/api/req-docs/" + docId);
    assert(String(saved && saved.content).indexOf("灰度期间每 5 分钟检查一次核心指标") >= 0, "续写内容已落库");
  });

  await section("[C] 390 窄屏：顶部 AI 入口与划词菜单不出屏", async () => {
    await closeEditor();
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await openEditor(globalThis.__docId);
    const btn = await evaluate(`(() => {
      const el = document.getElementById("reqDocAiBtn");
      const r = el.getBoundingClientRect();
      return { display: getComputedStyle(el).display, w: r.width, h: r.height };
    })()`);
    assert(btn.display !== "none" && btn.w > 0 && btn.h > 0, "窄屏顶部 AI 入口可见：" + JSON.stringify(btn));
    const bar = await evaluate(`(() => {
      const vw = window.innerWidth;
      const ids = ["reqDocBack", "reqDocFormat", "reqDocSaved", "reqDocAiBtn", "reqDocMore", "reqDocPublish", "reqDocSave"];
      const out = {};
      ids.forEach(id => { const el = document.getElementById(id); if(!el) return;
        const r = el.getBoundingClientRect();
        out[id] = { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width),
          shown: !el.hidden && getComputedStyle(el).display !== "none" }; });
      return { vw, out };
    })()`);
    const saveBtn = bar.out.reqDocSave;
    assert(!!saveBtn && !saveBtn.shown, "平时不显示「保存」按钮，状态行负责提示：" + JSON.stringify(bar));
    await selectAllAndBubble();
    await evaluate(`document.querySelector("#rdeSelbar [data-rde-act='ai']").click(); true`);
    await waitFor(`(() => { const el = document.querySelector(".rda-ai-menu"); return !!el && !el.hidden; })()`, "窄屏 AI 菜单", 6000);
    await shot("D-划词AI菜单-390");
    const fit = await evaluate(`(() => { const r = document.querySelector(".rda-ai-menu").getBoundingClientRect();
      return { left: r.left, right: r.right, vw: window.innerWidth }; })()`);
    assert(fit.left >= 0 && fit.right <= fit.vw + 1, "AI 菜单不出屏：" + JSON.stringify(fit));
    assert(fit.right - fit.left <= 390, "AI 菜单宽度适配 390：" + Math.round(fit.right - fit.left));
    await call("Emulation.clearDeviceMetricsOverride", {});
  });

  await call("Page.navigate", { url: BASE + "/" });
}catch(e){
  failed++;
  console.log("ERROR " + e.message);
}finally{
  try{ proc.kill("SIGKILL"); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
  process.exit(failed ? 1 : 0);
}
