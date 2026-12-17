/* 文档页生成测试用例批次 E2E
   覆盖：
     A 阅读页 AI 菜单出现「生成测试用例」，点击后带文档 ID 调生成接口；
     B 进度层 → 草稿勾选（改标题/优先级/分类）→ 创建，请求体来源与项目归属正确；
     C 编辑页 AI 菜单同样可发起；
     D 空间级文档（不归属项目）不显示该入口。
   数据：E2Ews01 + E2Eu01，自建项目与文档，按精确 ID 清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh start）。
   AI 生成/创建与能力注册表接口在页面内 mock，不消耗模型额度；能力列表另用真实后端核对结构。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2EpjAiCase";
const DOC_AI = "E2EdocAiCase";
const DOC_SPACE = "E2EdocAiSpace";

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
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const AI_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__aiGenReq = null;
  window.__aiApplyReq = null;
  window.__aiAuditCalled = false;
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const CASES = [
    { title: "登录成功返回有效期 token", precondition: "已注册账号", module: "登录",
      priority: "P1", reason: "对应方案：成功后返回 token，有效期 2 小时",
      steps: [{ action: "以正确账号密码调用 POST /api/login", expected: "返回 token 且有效期 2 小时" }] },
    { title: "连续 5 次密码错误锁定 10 分钟", precondition: "已注册账号", module: "登录",
      priority: "P1", reason: "对应方案：连续错误 5 次锁定",
      steps: [{ action: "连续 5 次输入错误密码", expected: "第 5 次后提示锁定" },
        { action: "锁定期间再次登录", expected: "提示 10 分钟内禁止登录" }] },
    { title: "网关超时返回 504", precondition: "上游服务不可用", module: "登录",
      priority: "P2", reason: "对应方案：网关超时 3 秒返回 504",
      steps: [{ action: "模拟上游 3 秒未响应时登录", expected: "返回 504" }] }
  ];
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    const method = String((init && init.method) || "GET").toUpperCase();
    if(u.pathname.indexOf("/api/ai/reqdoc/") >= 0 && u.pathname.indexOf("/audit") >= 0){
      window.__aiAuditCalled = true;
    }
    if(u.pathname === "/hourglass/api/ai/capabilities"){
      /* 能力注册表：用例可用、拆工作项可用、检查完成度配额用完（验证置灰与点击拦截） */
      return Promise.resolve(json({
        aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team", aiSourceName: "团队 AI",
        role: "owner", canWriteAnyProject: true,
        capabilities: [
          { id: "reqdoc.split", name: "拆成工作项", summary: "把文档拆成工作项草稿",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: false,
            longRunning: true, resultKind: "task_draft", available: true },
          { id: "reqdoc.audit", name: "检查完成度", summary: "检查功能点覆盖",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
            longRunning: true, resultKind: "audit", available: false,
            dailyLimit: 3, usedToday: 3, remainingToday: 0,
            unavailableReason: "今日 AI 次数已用完（3 次），明天再试或联系管理员调整额度" },
          { id: "reqdoc.testcases", name: "生成测试用例", summary: "从文档生成测试用例草稿",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: true,
            longRunning: true, resultKind: "testcase_draft", available: true }
        ]
      }));
    }
    if(u.pathname === "/hourglass/api/ai/testcases/generate"){
      try{ window.__aiGenReq = JSON.parse(init && init.body || "{}"); }catch(e){ window.__aiGenReq = {}; }
      return new Promise(resolve => setTimeout(() => resolve(json({
        reqId: window.__aiGenReq.sourceId, source: "doc", sourceId: window.__aiGenReq.sourceId,
        sourceTitle: "E2E-登录接口技术方案", sourceChars: 320, truncated: false,
        cases: CASES, usage: { totalTokens: 1234, promptTokens: 1000, completionTokens: 234, model: "mock-model", sourceLabel: "团队 AI" }
      })), 700));
    }
    if(u.pathname === "/hourglass/api/ai/testcases/apply"){
      try{ window.__aiApplyReq = JSON.parse(init && init.body || "{}"); }catch(e){ window.__aiApplyReq = {}; }
      return Promise.resolve(json({ created: (window.__aiApplyReq.cases || []).length, skipped: 0, failed: [] }));
    }
    /* 拆分确认弹窗：需求/版本候选与拆分、创建接口都在页面内 mock，避免依赖演示数据 */
    if(u.pathname === "/hourglass/api/demands" && method === "GET"){
      return Promise.resolve(json({ total:3, offset:0, limit:100, hasMore:false, items:[
        { id:"E2Edm1", title:"登录改造", demandNo:1042, status:"pass" },
        { id:"E2Edm2", title:"限流策略", demandNo:1043, status:"plan", versionId:"E2Ev1" },
        { id:"E2Edm3", title:"已完成需求", demandNo:1044, status:"done" }
      ] }));
    }
    if(u.pathname === "/hourglass/api/versions" && method === "GET"){
      return Promise.resolve(json([
        { id:"E2Ev1", name:"v2.3", status:"plan" },
        { id:"E2Ev2", name:"v2.2", status:"released", releasedAt:"2026-11-01T00:00:00" },
        { id:"E2Ev3", name:"v2.1", status:"closed" }
      ]));
    }
    if(u.pathname.indexOf("/api/ai/reqdoc/") >= 0 && /\\/split$/.test(u.pathname)){
      window.__aiSplitCalled = true;
      return new Promise(resolve => setTimeout(() => resolve(json({
        reqDocId:"E2EdocAiCase", reqDocTitle:"E2E-登录接口技术方案", docChars:1200,
        tasks:[
          { title:"登录限流策略", description:"按 IP + 账号限流", priority:"P1", reason:"独立可交付", dependsOnIndex:-1, draftIndex:0 },
          { title:"登录审计日志", priority:"P2", reason:"共用审计字段", dependsOnIndex:0, draftIndex:1 }
        ],
        usage:{ totalTokens:100, promptTokens:80, completionTokens:20, model:"mock-model" }
      })), 300));
    }
    if(u.pathname.indexOf("/api/ai/reqdoc/") >= 0 && /\\/tasks$/.test(u.pathname)){
      try{ window.__aiSplitApplyReq = JSON.parse(init && init.body || "{}"); }catch(e){ window.__aiSplitApplyReq = {}; }
      return Promise.resolve(json({ created:2, skipped:0, linked:0, failed:[] }));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9472);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-ai-case-"));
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
  const out = "/tmp/hg-doc-ai-case-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM doc_favorite WHERE doc_id IN ('${DOC_AI}','${DOC_SPACE}')`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id IN ('${DOC_AI}','${DOC_SPACE}')`);
  sql(`DELETE FROM req_doc_share WHERE doc_id IN ('${DOC_AI}','${DOC_SPACE}')`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id IN ('${DOC_AI}','${DOC_SPACE}')`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${DOC_AI}','${DOC_SPACE}','${PJ}')`);
  sql(`DELETE FROM requirement_doc WHERE id IN ('${DOC_AI}','${DOC_SPACE}')`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E文档生成用例项目', 'active', 'standard', 'E2Eu01', 99)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', 'E2Eu01', 'write')`);
  const content = [
    "# 登录接口技术方案",
    "",
    "- 接口：POST /api/login",
    "- 参数：username、password",
    "- 成功后返回 token，有效期 2 小时",
    "- 连续错误 5 次锁定 10 分钟",
    "- 网关超时 3 秒返回 504"
  ].join("\n");
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
         status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC_AI}', '${WS}', '${PJ}', 'E2E-登录接口技术方案', 'technical', '${content}', 'markdown',
         '登录接口技术方案', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
         status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC_SPACE}', '${WS}', NULL, 'E2E-空间级文档', 'requirement', '# 空间级文档', 'markdown',
         '空间级文档', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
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

  console.log("文档页生成测试用例端到端验证（真实后端，AI 接口 mock）\n  地址：" + BASE);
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
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if(curWs !== WS){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
  }

  console.log("\n[0] 能力注册表真实接口");
  const capsRes = await evaluate(`window.__realFetch("/hourglass/api/ai/capabilities?workspace=${WS}").then(r => r.json())`);
  assert(capsRes && capsRes.code === 0, "能力接口返回成功");
  const capsView = (capsRes && capsRes.data) || {};
  const caps = capsView.capabilities || [];
  assert(caps.length >= 13, "注册表至少登记 13 项能力（实际 " + caps.length + "）");
  assert(typeof capsView.aiReady === "boolean" && typeof capsView.canWriteAnyProject === "boolean"
    && !!capsView.role, "注册表下发 AI 就绪 / 写权限 / 角色");
  const caseCap = caps.filter(c => c.id === "reqdoc.testcases")[0];
  assert(!!caseCap, "注册表包含 reqdoc.testcases");
  assert(caseCap && caseCap.generateEndpoint === "/api/ai/testcases/generate"
    && caseCap.applyEndpoint === "/api/ai/testcases/apply", "生成用例登记生成与创建端点");
  assert(caseCap && (caseCap.contexts || []).indexOf("reqdoc.reader") >= 0
    && (caseCap.contexts || []).indexOf("reqdoc.editor") >= 0, "生成用例同时登记阅读页与编辑页");
  assert(caseCap && caseCap.usageIntent === "feature:testcase_gen", "生成用例沿用既有用量口径");
  const ids = caps.map(c => c.id);
  assert(new Set(ids).size === ids.length, "能力 id 无重复");
  assert(ids.indexOf("assistant.chat") >= 0
    && caps.filter(c => c.id === "assistant.chat")[0].usageIntent == null, "助手能力不计能力额度");

  console.log("\n[A] 阅读页入口");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC_AI)}, -1)); true`);
  await waitFor(`!!document.querySelector("#reqDocReader") && (document.querySelector(".rrd-title-text")||{}).textContent === "E2E-登录接口技术方案"`, "打开技术方案文档", 20000);
  await click("#rrdBar [data-rrd-ai]");
  await waitFor(`document.getElementById("rrdAiMenu") && !document.getElementById("rrdAiMenu").hidden`, "AI 菜单打开");
  await waitFor(`!!document.querySelector('#rrdAiMenu [data-rrd-ai-act="cases"]')`, "AI 菜单出现生成用例");
  const menuText = await evaluate(`document.querySelector('#rrdAiMenu [data-rrd-ai-act="cases"]').textContent.trim()`);
  assert(menuText.indexOf("生成测试用例") >= 0, "菜单项文案正确：" + menuText);

  const auditState = await evaluate(`(() => {
    const el = document.querySelector('#rrdAiMenu [data-rrd-ai-act="audit"]');
    return el ? { cap: el.getAttribute("data-ai-cap"), off: el.getAttribute("data-ai-off") || "",
      aria: el.getAttribute("aria-disabled"), isOff: el.classList.contains("is-off") } : null;
  })()`);
  assert(auditState && auditState.cap === "reqdoc.audit", "检查完成度来自能力注册表");
  assert(auditState && auditState.aria === "true" && auditState.isOff, "配额用完的检查完成度置灰");
  assert(auditState && /次数/.test(auditState.off), "置灰项带额度原因：" + (auditState ? auditState.off : ""));
  await shot("ai-menu");

  await click('#rrdAiMenu [data-rrd-ai-act="audit"]');
  await sleep(200);
  const offToast = await evaluate(`(document.getElementById("toastWrap")||{}).textContent || ""`);
  assert(/次数/.test(offToast), "点击置灰项给出额度提示");
  assert((await evaluate("window.__aiAuditCalled")) === false, "置灰项被前端拦截，未发出后端请求");
  assert(await evaluate(`document.getElementById("rrdAiMenu").hidden !== true`), "拦截后菜单保持打开");

  console.log("\n[B] 生成 → 勾选 → 创建");
  await click('#rrdAiMenu [data-rrd-ai-act="cases"]');
  await waitFor(`document.getElementById("dlgAiProgress").classList.contains("open")`, "进度层打开", 8000);
  await shot("ai-progress");
  await waitFor(`document.getElementById("dlgRdAiCase").classList.contains("open")`, "草稿弹窗打开", 12000);
  const items = await evaluate(`document.querySelectorAll("#rdAiCaseList .aib-item").length`);
  assert(items === 3, "渲染 3 条草稿（实际 " + items + "）");
  const genReq = await evaluate(`window.__aiGenReq`);
  assert(genReq && genReq.source === "doc", "生成来源为 doc");
  assert(genReq && genReq.sourceId === DOC_AI, "生成来源是当前文档");
  assert(genReq && Number(genReq.maxCases) === 8, "默认生成 8 条（服务端收口）");
  const msg = await evaluate(`document.getElementById("rdAiCaseMsg").textContent`);
  assert(msg.indexOf("技术方案") >= 0 && msg.indexOf("3 条草稿") >= 0, "弹窗说明带文档类型与条数");
  assert(msg.indexOf("E2E文档生成用例项目") >= 0, "弹窗说明带归属项目");
  await click("#rdAiCaseList .aib-item .aib-more");
  await waitFor(`document.querySelectorAll("#rdAiCaseList .aib-step").length === 1`, "展开步骤编辑器", 5000);
  const draft = await evaluate(`(() => {
    const el = document.querySelector('#rdAiCaseList .aib-item');
    return { title: el.querySelector(".aib-title").value,
      pri: el.querySelector('[data-k="priority"]').value,
      module: el.querySelector('[data-k="module"]').value,
      steps: el.querySelectorAll(".aib-step").length };
  })()`);
  assert(draft.title.indexOf("token") >= 0 && draft.pri === "P1" && draft.module === "登录" && draft.steps === 1, "草稿字段完整（标题/优先级/分类/步骤）");
  await shot("ai-result");

  await click("#rdAiCaseList .aib-item input[type=checkbox]");
  const off = await evaluate(`document.querySelector("#rdAiCaseList .aib-item").classList.contains("on")`);
  assert(off === false, "取消勾选后卡片失活");
  await evaluate(`(() => {
    const el = document.querySelectorAll("#rdAiCaseList .aib-item")[1].querySelector(".aib-title");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, "E2E 改过的用例标题");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  await click("#dlgRdAiCaseOk");
  await waitFor(`!document.getElementById("dlgRdAiCase").classList.contains("open")`, "创建后关闭弹窗", 8000);
  const applyReq = await evaluate(`window.__aiApplyReq`);
  assert(applyReq && applyReq.reqId === PJ, "创建归属文档所在项目");
  assert(applyReq && applyReq.demandId == null, "文档来源不关联需求池条目");
  assert(applyReq && applyReq.cases && applyReq.cases.length === 2, "只提交勾选的 2 条");
  assert(applyReq && applyReq.cases[0].title === "E2E 改过的用例标题", "标题编辑进入创建请求");
  const toastText = await evaluate(`(document.getElementById("toastWrap")||{}).textContent || ""`);
  assert(toastText.indexOf("已创建 2 条用例") >= 0, "创建成功提示：" + toastText.trim().slice(0, 60));

  console.log("\n[C] 编辑页入口");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(DOC_AI)})); true`);
  await waitFor(`!!document.getElementById("reqDocEditPage") && !document.getElementById("reqDocEditPage").hidden`, "编辑页打开", 25000);
  const editorAudit = await waitFor(`(() => {
    const el = document.getElementById("reqDocAiAudit");
    return el && el.getAttribute("aria-disabled") === "true"
      ? { cap: el.getAttribute("data-ai-cap"), off: el.getAttribute("data-ai-off") || "" } : null;
  })()`, "编辑页不可用项置灰", 8000);
  assert(editorAudit.cap === "reqdoc.audit" && /次数/.test(editorAudit.off), "编辑页检查完成度同样置灰并带原因");
  assert((await evaluate(`document.getElementById("reqDocAiCases").getAttribute("data-ai-cap")`)) === "reqdoc.testcases", "编辑页生成用例挂能力 ID");
  await click("#reqDocAiBtn");
  await waitFor(`!!document.getElementById("reqDocAiCases")`, "编辑页 AI 菜单出现生成用例");
  await shot("editor-menu");
  await click("#reqDocAiCases");
  await waitFor(`document.getElementById("dlgRdAiCase").classList.contains("open")`, "编辑页也能出草稿", 12000);
  const editGen = await evaluate(`window.__aiGenReq`);
  assert(editGen && editGen.sourceId === DOC_AI, "编辑页以同一文档发起生成");
  await click("#dlgRdAiCaseCancel");
  await waitFor(`!document.getElementById("dlgRdAiCase").classList.contains("open")`, "取消关闭弹窗", 8000);

  console.log("\n[D] 空间级文档不显示入口");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC_SPACE)}, -1)); true`);
  await waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === "E2E-空间级文档"`, "打开空间级文档", 20000);
  await click("#rrdBar [data-rrd-ai]");
  await waitFor(`document.getElementById("rrdAiMenu") && !document.getElementById("rrdAiMenu").hidden`, "AI 菜单打开", 8000);
  await shot("space-menu");
  const hasCases = await evaluate(`!!document.querySelector('#rrdAiMenu [data-rrd-ai-act="cases"]')`);
  assert(hasCases === false, "空间级文档没有生成用例入口");
  assert(await evaluate(`!!document.querySelector('#rrdAiMenu [data-rrd-ai-act="split"]')`), "空间级文档仍可拆工作项");
  assert(await evaluate(`!!document.querySelector('#rrdAiMenu [data-rrd-ai-act="audit"]')`), "空间级文档仍可查完成度");
  await click("#rrdBar [data-rrd-ai]");

  console.log("\n[E] 拆分确认可改类型 / 关联需求 / 版本");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC_AI)}, -1)); true`);
  await waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === "E2E-登录接口技术方案"`, "回到技术方案文档", 20000);
  await click("#rrdBar [data-rrd-ai]");
  await waitFor(`document.getElementById("rrdAiMenu") && !document.getElementById("rrdAiMenu").hidden`, "AI 菜单打开（拆分）", 8000);
  await click('#rrdAiMenu [data-rrd-ai-act="split"]');
  await waitFor(`document.getElementById("dlgAiSplit").classList.contains("open")`, "拆分草稿弹窗打开", 12000);
  const splitItems = await evaluate(`document.querySelectorAll("#aiSplitList .aib-item").length`);
  assert(splitItems === 2, "拆分草稿渲染 2 条（实际 " + splitItems + "）");
  await click("#aiSplitList .aib-item .aib-more");
  await waitFor(`document.querySelector("#aiSplitList [data-k='demandId']") && document.querySelector("#aiSplitList [data-k='demandId']").options.length > 1`, "需求候选回填", 8000);
  await waitFor(`document.querySelector("#aiSplitList [data-k='versionId']") && document.querySelector("#aiSplitList [data-k='versionId']").options.length >= 1`, "版本候选就位", 8000);
  const splitInit = await evaluate(`(() => {
    const row = document.querySelector("#aiSplitList .aib-item");
    const dem = row.querySelector('[data-k="demandId"]');
    const ver = row.querySelector('[data-k="versionId"]');
    return { type: row.querySelector('[data-k="itemType"]').value, demand: dem.value,
      noSev: !row.querySelector('[data-k="severity"]'),
      demOpts: Array.prototype.map.call(dem.options, o => o.textContent),
      verOpts: Array.prototype.map.call(ver.options, o => o.textContent) };
  })()`);
  assert(splitInit.type === "task" && splitInit.demand === "" && splitInit.noSev,
    "默认类型任务、不关联需求、不显示严重度");
  assert(splitInit.demOpts.length === 3 && splitInit.demOpts[1].indexOf("登录改造") >= 0
    && splitInit.demOpts[1].indexOf("DM-1042") >= 0
    && splitInit.demOpts.indexOf("已完成需求 · DM-1044") < 0, "需求候选带标题与编号，排除已完成：" + splitInit.demOpts.join(" / "));
  assert(splitInit.verOpts.length === 2 && splitInit.verOpts.indexOf("v2.2") < 0
    && splitInit.verOpts.indexOf("v2.1") < 0, "版本候选排除已发布/已关闭版本：" + splitInit.verOpts.join(" / "));
  await evaluate(`(() => {
    const row = document.querySelector("#aiSplitList .aib-item");
    const type = row.querySelector('[data-k="itemType"]');
    type.value = "bug"; type.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  const sevAfterBug = await waitFor(`(() => {
    const row = document.querySelector("#aiSplitList .aib-item");
    const sev = row.querySelector('[data-k="severity"]');
    return sev ? { value: sev.value } : null;
  })()`, "切到缺陷后出现严重度", 4000);
  assert(sevAfterBug.value === "major", "类型切到缺陷后出现严重度，默认一般");
  await evaluate(`(() => {
    const row = document.querySelector("#aiSplitList .aib-item");
    const pick = (sel, val) => { const el = row.querySelector(sel); el.value = val; el.dispatchEvent(new Event("change", { bubbles:true })); };
    pick('[data-k="severity"]', "critical"); pick('[data-k="demandId"]', "E2Edm1"); pick('[data-k="versionId"]', "E2Ev1");
    return true;
  })()`);
  await click("#dlgAiSplitOk");
  await waitFor(`!document.getElementById("dlgAiSplit").classList.contains("open")`, "创建后关闭拆分弹窗", 8000);
  const splitReq = await evaluate(`window.__aiSplitApplyReq`);
  assert(splitReq && splitReq.tasks && splitReq.tasks.length === 2, "只提交勾选的 2 条拆分草稿");
  assert(splitReq && splitReq.tasks[0].itemType === "bug" && splitReq.tasks[0].severity === "critical"
    && splitReq.tasks[0].demandId === "E2Edm1" && splitReq.tasks[0].versionId === "E2Ev1",
    "首条类型/严重度/需求/版本随创建提交");
  assert(splitReq && splitReq.tasks[1].itemType === "task" && splitReq.tasks[1].severity == null
    && splitReq.tasks[1].demandId == null && splitReq.tasks[1].versionId == null,
    "未改的条目保持默认，不臆造关联");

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
