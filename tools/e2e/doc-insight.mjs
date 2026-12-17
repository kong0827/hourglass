/* 文档摘要 / 引用问答 / 写作动作 E2E（P1-2）
   覆盖：
     A 阅读页 AI 菜单出现「生成摘要 / 提问文档 / 整理目录 / 总结评论」，点击后带文档 ID 调对应接口；
     B 摘要结果板渲染摘要、章节回跳与用量，点章节关闭结果板并留在阅读页；
     C 提问带问题发出，回答与引用（含引文）渲染，点引用关闭结果板；
     D 编辑页 AI 菜单同样有摘要 / 提问入口；
     E 选中 Markdown 正文出现「续写 / 润色 / 验收」，续写结果只展示不自动写回，
       点「插入到下方」才落到正文且标记未保存。
   数据：E2Ews01 + E2Eu01，自建项目与 Markdown 文档，按精确 ID 清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh start）。
   AI 摘要 / 问答 / 选区处理与能力注册表接口在页面内 mock，不消耗模型额度。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2EpjInsight";
const DOC = "E2EdocInsight";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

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

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" "));
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id; const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const USAGE = { totalTokens: 908, promptTokens: 700, completionTokens: 208, model: "mock-model", sourceLabel: "团队 AI" };

const AI_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__aiAskReq = null;
  window.__aiSelReq = null;
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const USAGE = ${JSON.stringify(USAGE)};
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    if(u.pathname === "/hourglass/api/ai/capabilities"){
      return Promise.resolve(json({
        aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team", aiSourceName: "团队 AI",
        role: "owner", canWriteAnyProject: true,
        capabilities: [
          { id: "reqdoc.summary", name: "生成摘要", summary: "按章节生成摘要",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
            longRunning: true, resultKind: "markdown", available: true },
          { id: "reqdoc.ask", name: "提问文档", summary: "带引用回答",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
            longRunning: false, resultKind: "answer", available: true },
          { id: "reqdoc.split", name: "拆成工作项", summary: "把文档拆成工作项草稿",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: false,
            longRunning: true, resultKind: "task_draft", available: true },
          { id: "reqdoc.audit", name: "检查完成度", summary: "检查功能点覆盖",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
            longRunning: true, resultKind: "audit", available: true },
          { id: "reqdoc.testcases", name: "生成测试用例", summary: "从文档生成测试用例草稿",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: true,
            longRunning: true, resultKind: "testcase_draft", available: true },
          { id: "reqdoc.toc", name: "整理目录", summary: "读标题树提出移动建议",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: false,
            longRunning: true, resultKind: "toc_plan", available: true },
          { id: "reqdoc.comment_summary", name: "总结评论", summary: "总结评论的结论与待办",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
            longRunning: true, resultKind: "markdown", available: true }
        ]
      }));
    }
    if(u.pathname === "/hourglass/api/ai/reqdoc/${DOC}/summary"){
      return new Promise(resolve => setTimeout(() => resolve(json({
        reqDocId: "${DOC}", reqDocTitle: "E2E-登录接口技术方案",
        summary: "登录接口校验用户名密码，成功后发 2 小时 token；连续错误会锁定，网关超时返回 504。",
        sections: [
          { slug: "s1", heading: "登录接口", head: 0, quote: "" },
          { slug: "s2", heading: "错误处理", head: 1, quote: "" }
        ],
        truncated: false, usage: USAGE
      })), 500));
    }
    if(u.pathname === "/hourglass/api/ai/reqdoc/${DOC}/ask"){
      try{ window.__aiAskReq = JSON.parse(init && init.body || "{}"); }catch(e){ window.__aiAskReq = {}; }
      return new Promise(resolve => setTimeout(() => resolve(json({
        reqDocId: "${DOC}", reqDocTitle: "E2E-登录接口技术方案",
        answer: "连续错误 5 次会锁定 10 分钟，锁定期间登录会被拒绝。",
        citations: [{ slug: "s2", heading: "错误处理", head: 1,
          quote: "连续错误 5 次锁定 10 分钟" }],
        matched: 2, usage: USAGE
      })), 400));
    }
    if(u.pathname === "/hourglass/api/ai/reqdoc/${DOC}/selection"){
      try{ window.__aiSelReq = JSON.parse(init && init.body || "{}"); }catch(e){ window.__aiSelReq = {}; }
      return Promise.resolve(json({
        action: window.__aiSelReq.action, text: "补充：锁定期间返回 423。",
        notes: ["锁定阈值是 10 分钟"], beforeChars: 20, afterChars: 34, usage: USAGE
      }));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9481);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-insight-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-doc-insight-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM doc_favorite WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM req_doc_share WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM doc_section WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${DOC}','${PJ}')`);
  sql(`DELETE FROM requirement_doc WHERE id='${DOC}'`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E文档摘要问答项目', 'active', 'standard', 'E2Eu01', 99)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', 'E2Eu01', 'write')`);
  const content = [
    "# 登录接口技术方案",
    "",
    "# 登录接口",
    "",
    "接口：POST /api/login，参数 username、password；成功后返回 token，有效期 2 小时。",
    "",
    "# 错误处理",
    "",
    "连续错误 5 次锁定 10 分钟；网关超时 3 秒返回 504。"
  ].join("\n");
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
         status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', '${PJ}', 'E2E-登录接口技术方案', 'technical', '${content}', 'markdown',
         '登录接口技术方案', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
}

try{
  wipeFixtures();
  seedFixtures();

  let version = null;
  for(let i = 0; i < 60 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(250); }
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
  try{ await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId); }catch(e){}
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
  const apiGet = path => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.get(${JSON.stringify(path)});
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
  /* Markdown 文档打开即升级为 Univer：选区走画布，键盘全选后补一次合成 mouseup 触发浮条 */
  const selectAllAndBubble = async () => {
    await clickCanvas();
    for(let n = 0; n < 2; n++){ await key("a", "KeyA", 65, process.platform === "darwin" ? 4 : 2); await sleep(200); }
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

  console.log("文档摘要 / 引用问答 / 写作动作端到端验证（真实后端，AI 接口 mock）\n  地址：" + BASE);
  await call("Page.addScriptToEvaluateOnNewDocument", { source: AI_MOCK });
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
  await evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if(curWs !== WS){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && !!rt.currentUser)`, "切换空间", 20000);
    await evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
  }

  console.log("\n[A] 阅读页摘要入口与结果");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC)}, -1)); true`);
  await waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === "E2E-登录接口技术方案" || (document.querySelector("#rrdLiveTitle")||{}).value === "E2E-登录接口技术方案"`, "打开文档", 20000);
  await click("#rrdBar [data-rrd-ai]");
  await waitFor(`document.getElementById("rrdAiMenu") && !document.getElementById("rrdAiMenu").hidden`, "AI 菜单打开", 8000);
  assert(await evaluate(`!!document.querySelector('#rrdAiMenu [data-rrd-ai-act="summary"]')`), "菜单出现「生成摘要」");
  assert(await evaluate(`!!document.querySelector('#rrdAiMenu [data-rrd-ai-act="ask"]')`), "菜单出现「提问文档」");
  assert(await evaluate(`document.querySelector('#rrdAiMenu [data-rrd-ai-act="summary"]').getAttribute("data-ai-cap")`) === "reqdoc.summary",
    "摘要挂能力 ID");
  assert(await evaluate(`!!document.querySelector('#rrdAiMenu [data-rrd-ai-act="toc"]')`), "菜单出现「整理目录」");
  assert(await evaluate(`!!document.querySelector('#rrdAiMenu [data-rrd-ai-act="comment_summary"]')`), "菜单出现「总结评论」");
  await shot("reader-menu");

  await click('#rrdAiMenu [data-rrd-ai-act="summary"]');
  await waitFor(`document.getElementById("dlgAiProgress").classList.contains("open")`, "进度层打开", 8000);
  await waitFor(`document.getElementById("dlgAiInsight").classList.contains("open")`, "摘要结果板打开", 12000);
  await waitFor(`!document.getElementById("dlgAiProgress").classList.contains("open")`, "进度层关闭", 8000);
  const summaryText = await evaluate(`document.getElementById("aiInsightSummary").textContent`);
  assert(summaryText.indexOf("2 小时 token") >= 0, "摘要正文渲染：" + summaryText.slice(0, 40));
  const chips = await evaluate(`document.querySelectorAll("#aiInsightSummarySections .ai-insight-cite").length`);
  assert(chips === 2, "渲染 2 个章节引用（实际 " + chips + "）");
  const usage = await evaluate(`document.getElementById("aiInsightUsage").textContent`);
  assert(usage.indexOf("908 tokens") >= 0 && usage.indexOf("mock-model") >= 0, "用量带 token 与模型");
  assert(await evaluate(`!document.getElementById("aiInsightSummaryPane").hidden`), "默认摘要页签");
  await shot("summary");

  await click("#aiInsightSummarySections .ai-insight-cite");
  await waitFor(`!document.getElementById("dlgAiInsight").classList.contains("open")`, "点章节关闭结果板", 8000);
  await waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === "E2E-登录接口技术方案" || (document.querySelector("#rrdLiveTitle")||{}).value === "E2E-登录接口技术方案"`, "章节回跳回到阅读页", 15000);
  assert(true, "章节回跳后仍在阅读页");

  console.log("\n[B] 阅读页提问与引用");
  await click("#rrdBar [data-rrd-ai]");
  await click('#rrdAiMenu [data-rrd-ai-act="ask"]');
  await waitFor(`document.getElementById("dlgAiInsight").classList.contains("open")
    && !document.getElementById("aiInsightAskPane").hidden`, "提问结果板打开", 8000);
  await evaluate(`(() => {
    const el = document.getElementById("aiInsightQuestion");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, "连续错误几次会锁定？");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  await click("#aiInsightAskBtn");
  await waitFor(`document.getElementById("aiInsightAnswer").textContent.indexOf("锁定 10 分钟") >= 0`, "回答渲染", 12000);
  const askReq = await evaluate("window.__aiAskReq");
  assert(askReq && askReq.question === "连续错误几次会锁定？", "问题随请求发出");
  const cite = await evaluate(`(() => {
    const el = document.querySelector("#aiInsightCitations .ai-insight-cite");
    return el ? { head: el.getAttribute("data-ai-insight-jump"),
      quote: (el.querySelector(".c-quote")||{}).textContent || "" } : null;
  })()`);
  assert(cite && cite.head === "1" && cite.quote.indexOf("5 次锁定") >= 0, "引用带章节序号与引文");
  await shot("ask");
  await click("#aiInsightCitations .ai-insight-cite");
  await waitFor(`!document.getElementById("dlgAiInsight").classList.contains("open")`, "点引用关闭结果板", 8000);

  console.log("\n[C] 编辑页入口");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(DOC)})); true`);
  await waitFor(`!!document.getElementById("reqDocEditPage") && !document.getElementById("reqDocEditPage").hidden`, "编辑页打开", 25000);
  await click("#reqDocAiBtn");
  await waitFor(`!!document.getElementById("reqDocAiSummary")`, "编辑页 AI 菜单打开", 8000);
  assert(await evaluate(`document.getElementById("reqDocAiSummary").getAttribute("data-ai-cap")`) === "reqdoc.summary",
    "编辑页摘要挂能力 ID");
  assert(await evaluate(`document.getElementById("reqDocAiAsk").getAttribute("data-ai-cap")`) === "reqdoc.ask",
    "编辑页提问挂能力 ID");
  await click("#reqDocAiAsk");
  await waitFor(`document.getElementById("dlgAiInsight").classList.contains("open")
    && !document.getElementById("aiInsightAskPane").hidden`, "编辑页提问结果板打开", 8000);
  await evaluate(`(() => {
    const el = document.getElementById("aiInsightQuestion");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, "连续错误几次会锁定？");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  await click("#aiInsightAskBtn");
  await waitFor(`document.getElementById("aiInsightAnswer").textContent.indexOf("锁定 10 分钟") >= 0`,
    "编辑页回答渲染", 12000);
  await click("#aiInsightCitations .ai-insight-cite");
  await waitFor(`!document.getElementById("dlgAiInsight").classList.contains("open")`, "点引用关闭结果板", 8000);
  await waitFor(`document.getElementById("reqDocEditPage").hidden === true`, "引用回跳退出编辑页", 15000);
  await waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === "E2E-登录接口技术方案" || (document.querySelector("#rrdLiveTitle")||{}).value === "E2E-登录接口技术方案"`,
    "引用回跳打开阅读页", 15000);
  assert(true, "编辑页引用回跳落到阅读页");

  console.log("\n[D] 写作动作：续写只给建议，确认后才插入");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(DOC)})); true`);
  await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocUniverBody canvas")`,
    "重新打开编辑页（Markdown 已升级 Univer）", 25000);
  await selectAllAndBubble();
  await click("#rdeSelbar [data-rde-act='ai']");
  await waitFor(`(() => { const el = document.querySelector(".rda-ai-menu"); return !!el && !el.hidden; })()`, "划词 AI 菜单打开", 6000);
  assert(await evaluate(`!!document.querySelector(".rda-ai-menu [data-rda-ai='continue']")`), "AI 菜单含「续写」");
  assert(await evaluate(`!!document.querySelector(".rda-ai-menu [data-rda-ai='polish']")`), "AI 菜单含「润色」");
  assert(await evaluate(`!!document.querySelector(".rda-ai-menu [data-rda-ai='acceptance']")`), "AI 菜单含「补验收」");
  await shot("selection");

  await click(".rda-ai-menu [data-rda-ai='continue']");
  await waitFor(`!!document.querySelector('.rda-card [data-rda="insert"]')`, "续写建议卡片带「插入到下方」", 8000);
  const selReq = await evaluate("window.__aiSelReq");
  assert(selReq && selReq.action === "continue", "续写动作随请求发出");
  assert(selReq && selReq.selection.indexOf("POST /api/login") >= 0, "请求带选中原文");
  const beforeDoc = await apiGet("/api/req-docs/" + DOC);
  assert(String(beforeDoc && beforeDoc.content).indexOf("补充：锁定期间返回 423。") < 0, "建议未自动写回正文");
  const notes = await evaluate(`document.querySelector(".rda-card .rda-notes") ? document.querySelector(".rda-card .rda-notes").textContent : ""`);
  assert(notes.indexOf("锁定阈值") >= 0, "待确认假设只在卡片展示");
  await shot("continue-card");

  await click('.rda-card [data-rda="insert"]');
  await waitFor(`import("./js/views/requirements.js").then(m => m.reqDocDirty)`, "插入后标记未保存", 8000);
  await click("#reqDocSave");
  await waitFor(`(() => { const el = document.getElementById("reqDocSaved");
    return !!el && !el.classList.contains("is-dirty") && !el.classList.contains("is-saving"); })()`, "保存完成", 12000);
  const afterDoc = await apiGet("/api/req-docs/" + DOC);
  assert(String(afterDoc && afterDoc.content).indexOf("补充：锁定期间返回 423。") >= 0, "插入并保存后落到正文");

  await sleep(300);
  const errors = cdp.errors.filter(e => !/favicon/.test(e));
  assert(errors.length === 0, "无页面异常/控制台错误" + (errors.length ? "：" + errors.join(" | ") : ""));

  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
}catch(e){
  failed++;
  console.error("E2E 异常：" + (e && e.message));
  try{ await shot("failure"); }catch(_){}
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.error("清理失败：" + e.message); }
  process.exitCode = failed ? 1 : 0;
}
