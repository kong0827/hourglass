/* AI 草稿确认台 E2E：需求拆分 / 文档拆分 / 两处用例生成 / 自然语言调整
   覆盖：
     A 需求拆分：主要字段就地可改、批量条、勾选计数、自然语言调整 + 撤销、创建请求字段；
     B 文档拆分：关联需求/版本候选、分类、描述、依赖，创建请求；
     C 阅读页用例：步骤增改、类型/阶段/测试数据、创建请求；
     D 用例页生成：同一确认台在用例列表入口可用；
     E 390 宽单列不横向溢出。
   AI 拆分/生成/调整/创建接口全部在页面内 mock，不消耗模型额度，也不写业务数据；
   业务数据（项目/需求/文档）用 SQL 自建并按 ID 清理。
   运行前需 8080 后端 + 8081 预览在线：bash deploy/local/stack.sh start */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2EpjBoard";
const DM = "E2EdmBoard";
const DOC = "E2EdocBoard";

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

const TASK_DRAFTS = [
  { title: "企业微信免登回调处理", description: "接收企微回调并校验签名，换发登录态", priority: "P1",
    estimateDays: 1.5, startDate: "2026-12-14", dueDate: "2026-12-15",
    reason: "独立可交付：回调与校验", dependsOnIndex: -1, draftIndex: 0 },
  { title: "账号绑定关系维护", description: "维护企微 userid 与站内账号绑定", priority: "P2",
    estimateDays: 1, startDate: "2026-12-21", dueDate: "2026-12-21",
    reason: "依赖回调拿到的 userid", dependsOnIndex: 0, draftIndex: 1 }
];
/* 15 条（后端单次上限）：验证结果板内部滚动、页头与底栏固定 */
const TASK_DRAFTS_MANY = Array.from({ length: 15 }, (_, i) => ({
  title: "批量草稿 " + (i + 1) + " · 免登链路拆解",
  description: "第 " + (i + 1) + " 条：拆分后的独立交付单元",
  priority: "P" + (i % 3), reason: "批量验证滚动",
  estimateDays: 1, startDate: "2026-12-14", dueDate: "2026-12-14",
  dependsOnIndex: -1, draftIndex: i
}));
const CASE_DRAFTS = [
  { title: "企微扫码登录成功进入工作台", precondition: "账号已绑定企微", testData: "企微测试租户 T1",
    module: "登录", priority: "P1", caseType: "functional", stage: "smoke",
    reason: "对应方案：扫码后免密登录",
    steps: [{ action: "用已绑定企微扫码", expected: "进入工作台并显示本人姓名" }] },
  { title: "未绑定企微扫码提示先绑定", precondition: "账号未绑定企微", testData: "未绑定账号 U2",
    module: "登录", priority: "P1", caseType: "functional", stage: "regress",
    reason: "对应方案：未绑定时引导绑定",
    steps: [{ action: "用未绑定账号扫码", expected: "提示先绑定企微" },
      { action: "点击去绑定", expected: "跳到绑定页并带回跳地址" }] },
  { title: "企微回调签名错误被拒绝", precondition: "回调地址已配置", testData: "错误签名 sig=demo",
    module: "登录", priority: "P2", caseType: "api", stage: "system",
    reason: "对应方案：校验签名失败返回 403",
    steps: [{ action: "POST 回调并带错误签名", expected: "返回 403 且不建登录态" }] }
];

const AI_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__board = { demandApply:null, docApply:null, selTasks:null, caseApply:null, adjust:null, gen:null, manyTasks:false };
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const body = init => { try{ return JSON.parse(init && init.body || "{}"); }catch(e){ return {}; } };
  const TASKS = ${JSON.stringify(TASK_DRAFTS)};
  const TASKS_MANY = ${JSON.stringify(TASK_DRAFTS_MANY)};
  const CASES = ${JSON.stringify(CASE_DRAFTS)};
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    const method = String((init && init.method) || "GET").toUpperCase();
    if(u.pathname === "/hourglass/api/ai/capabilities"){
      /* 能力注册表：确认台相关入口全部可用（真实环境未配模型会置灰，这里只验证草稿交互） */
      const cap = (id, name, extra) => Object.assign({
        id, name, summary: name, contexts: ["reqdoc.reader", "reqdoc.editor"],
        requiresWrite: true, requiresProject: false, longRunning: true, available: true
      }, extra || {});
      return Promise.resolve(json({
        aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team", aiSourceName: "团队 AI",
        role: "owner", canWriteAnyProject: true,
        capabilities: [
          cap("reqdoc.split", "拆成工作项"),
          cap("reqdoc.testcases", "生成测试用例", { requiresProject: true }),
          cap("reqdoc.audit", "检查完成度", { requiresWrite: false }),
          cap("reqdoc.summary", "生成摘要", { requiresWrite: false }),
          cap("reqdoc.ask", "提问文档", { requiresWrite: false }),
          cap("reqdoc.toc", "整理目录"),
          cap("reqdoc.comment_summary", "总结评论", { requiresWrite: false })
        ]
      }));
    }
    if(method === "POST" && /\\/api\\/ai\\/demands\\/[^/]+\\/split$/.test(u.pathname)){
      return new Promise(resolve => setTimeout(() => resolve(json({
        demandId:"${DM}", demandTitle:"账号中心支持企业微信免登", demandChars:486,
        tasks: window.__board.manyTasks ? TASKS_MANY : TASKS, summary:"先拆回调与绑定两条。",
        usage:{ totalTokens:800, promptTokens:600, completionTokens:200, model:"mock-model" }
      })), 250));
    }
    if(method === "POST" && /\\/api\\/ai\\/demands\\/[^/]+\\/tasks$/.test(u.pathname)){
      window.__board.demandApply = body(init);
      return Promise.resolve(json({ created: (window.__board.demandApply.tasks || []).length, linked:0, skipped:0, failed:[] }));
    }
    if(method === "POST" && /\\/api\\/ai\\/reqdoc\\/[^/]+\\/selection\\/tasks$/.test(u.pathname)){
      window.__board.selTasks = body(init);
      return new Promise(resolve => setTimeout(() => resolve(json({
        reqDocId:"${DOC}", reqDocTitle:"E2E-企微免登技术方案", docChars:960,
        tasks:TASKS, usage:{ totalTokens:700, promptTokens:520, completionTokens:180, model:"mock-model" }
      })), 250));
    }
    if(method === "POST" && /\\/api\\/ai\\/reqdoc\\/[^/]+\\/split$/.test(u.pathname)){
      return new Promise(resolve => setTimeout(() => resolve(json({
        reqDocId:"${DOC}", reqDocTitle:"E2E-企微免登技术方案", docChars:960,
        tasks:TASKS, usage:{ totalTokens:700, promptTokens:520, completionTokens:180, model:"mock-model" }
      })), 250));
    }
    if(method === "POST" && /\\/api\\/ai\\/reqdoc\\/[^/]+\\/tasks$/.test(u.pathname)){
      window.__board.docApply = body(init);
      return Promise.resolve(json({ created: (window.__board.docApply.tasks || []).length, linked:0, skipped:0, failed:[] }));
    }
    if(method === "POST" && u.pathname === "/hourglass/api/ai/testcases/generate"){
      window.__board.gen = body(init);
      return new Promise(resolve => setTimeout(() => resolve(json({
        reqId:"${PJ}", source:"doc", sourceId:"${DOC}", sourceTitle:"E2E-企微免登技术方案",
        sourceChars:960, truncated:false, cases:CASES,
        usage:{ totalTokens:900, promptTokens:700, completionTokens:200, model:"mock-model" }
      })), 250));
    }
    if(method === "POST" && u.pathname === "/hourglass/api/ai/testcases/apply"){
      window.__board.caseApply = body(init);
      return Promise.resolve(json({ created: (window.__board.caseApply.cases || []).length, skipped:0, failed:[] }));
    }
    if(method === "POST" && u.pathname === "/hourglass/api/ai/drafts/adjust"){
      window.__board.adjust = body(init);
      const changes = window.__board.adjust.kind === "case"
        ? [{ index:0, fields:{ priority:"P0" } }]
        : [{ index:0, fields:{ priority:"P0", dueDate:"2026-12-20" } }];
      return Promise.resolve(json({
        reply:"已把第 1 条优先级改为 P0，截止改到 12-20",
        changes: changes,
        usage:{ totalTokens:300, promptTokens:220, completionTokens:80, model:"mock-model" }
      }));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9476);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ai-draft-board-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;
let cdpRef = null;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-ai-board-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM doc_favorite WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM req_doc_share WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${DOC}','${PJ}','${DM}')`);
  sql(`DELETE FROM requirement_doc WHERE id='${DOC}'`);
  sql(`DELETE FROM demand WHERE id='${DM}'`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E草稿确认台项目', 'active', 'standard', 'E2Eu01', 98)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', 'E2Eu01', 'write')`);
  sql(`INSERT INTO demand (id, workspace_id, req_id, title, description, accept_text, status, item_kind, priority, created_by)
       VALUES ('${DM}', '${WS}', '${PJ}', '账号中心支持企业微信免登',
         '账号中心接入企业微信，扫码或回调免登进入沙漏，未绑定的账号先走绑定。',
         '1) 已绑定企微可免密进入；2) 未绑定给出绑定引导；3) 回调签名错误被拒绝。',
         'pass', '新功能', 'P1', 'E2Eu01')`);
  const content = [
    "# 企微免登技术方案",
    "",
    "- 回调：/api/wecom/callback，校验签名",
    "- 已绑定：直接换发登录态",
    "- 未绑定：引导绑定后回跳",
    "- 签名错误：403"
  ].join("\\n");
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
         status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', '${PJ}', 'E2E-企微免登技术方案', 'technical', '${content}', 'markdown',
         '企微免登技术方案', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
}

/* ---------- 页面小工具 ---------- */
const setInput = (selector, value) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if(!el) return false;
  const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
})()`);
const selectValue = (selector, value) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if(!el) return false;
  el.value = ${JSON.stringify(value)};
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return el.value;
})()`);
const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
const cardField = (root, i, key) => evaluate(`(() => {
  const el = document.querySelectorAll(${JSON.stringify(root + " .aib-item")})[${i}];
  if(!el) return null;
  const f = el.querySelector('[data-k="${key}"]');
  return f ? f.value : null;
})()`);
const footText = sel => evaluate(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ""`);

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
  cdpRef = cdp;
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

  console.log("AI 草稿确认台端到端验证（真实后端，AI 接口 mock）\n  地址：" + BASE);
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
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 20000);
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if(curWs !== WS){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间", 20000);
  }

  /* ---------------- A 需求拆分 ---------------- */
  console.log("\n[A] 需求拆分确认台");
  await evaluate(`import("./js/views/demands.js").then(m => m.openDemandDetailById(${JSON.stringify(DM)})); true`);
  await waitFor(`!!document.querySelector("[data-dem-ai-split]")`, "需求详情出现 AI 拆工作项", 20000);
  await click("[data-dem-ai-split]");
  await waitFor(`document.getElementById("dlgDemandAiSplit").classList.contains("open")`, "需求拆分弹窗打开", 15000);
  await waitFor(`document.querySelectorAll("#demandAiSplitList .aib-item").length === 2`, "渲染 2 条草稿", 8000);
  assert(await evaluate(`!!document.querySelector("#demandAiSplitList .aib-nl-input")`), "确认台带自然语言输入框");
  assert(await evaluate(`!!document.querySelector("#demandAiSplitList .aib-batch")`), "确认台带批量条（全选/批量设置/删除）");
  assert(!!(await cardField("#demandAiSplitList", 0, "itemType")), "卡片可就地改类型");
  assert(await evaluate(`!!document.querySelector('#demandAiSplitList .aib-item [data-k="estimateDays"]')`), "卡片可就地改预计工时");
  assert(await evaluate(`!!document.querySelector('#demandAiSplitList .aib-item [data-k="dueDate"]')`), "卡片可就地改截止日期");
  assert(await evaluate(`!!document.querySelector('#demandAiSplitList .aib-item .aib-meta [data-k="startDate"]')`), "卡片顶部直接显示计划开始");
  assert((await cardField("#demandAiSplitList", 0, "estimateDays")) === "1.5", "预计工时默认值来自 AI");
  assert((await cardField("#demandAiSplitList", 0, "startDate")) === "2026-12-14", "计划开始默认值来自 AI");
  assert((await cardField("#demandAiSplitList", 0, "dueDate")) === "2026-12-15", "截止默认值来自 AI");
  const splitMsg = await evaluate(`(document.getElementById("dlgDemandAiSplitMsg")||{}).textContent || ""`);
  assert(splitMsg.indexOf("预计共 2.5 天") >= 0, "说明汇总预计工时：" + splitMsg);
  assert(splitMsg.indexOf("计划 12-14 至 12-21") >= 0, "说明汇总计划区间：" + splitMsg);
  assert((await footText("#dlgDemandAiSplitOk")).indexOf("新建选中 2 个工作项") >= 0, "底部按钮带勾选数：" + (await footText("#dlgDemandAiSplitOk")));

  await click("#demandAiSplitList .aib-item .aib-more");
  await waitFor(`!!document.querySelector('#demandAiSplitList [data-k="description"]')`, "展开更多字段", 5000);
  assert(!!(await evaluate(`!!document.querySelector('#demandAiSplitList [data-k="categoryId"]')`)), "更多字段含分类");
  assert(!!(await evaluate(`!!document.querySelector('#demandAiSplitList [data-k="versionId"]')`)), "更多字段含目标版本");
  assert(!!(await evaluate(`!!document.querySelector('#demandAiSplitList [data-k="testOwnerUserId"]')`)), "更多字段含测试负责人");
  assert(!!(await evaluate(`!!document.querySelector('#demandAiSplitList [data-k="dependsOnIndex"]')`)), "更多字段含依赖");
  assert(!(await evaluate(`!!document.querySelector('#demandAiSplitList [data-k="demandId"]')`)), "需求拆分不再重复选关联需求");
  await shot("demand-detail");

  await click("#demandAiSplitList .aib-item input[type=checkbox]");
  await waitFor(`document.querySelectorAll("#demandAiSplitList .aib-item.on").length === 1`, "取消首条勾选", 4000);
  assert((await footText("#dlgDemandAiSplitOk")).indexOf("新建选中 1 个工作项") >= 0, "取消勾选后按钮计数跟随");
  await click("#demandAiSplitList .aib-item input[type=checkbox]");
  await waitFor(`document.querySelectorAll("#demandAiSplitList .aib-item.on").length === 2`, "重新勾选首条", 4000);

  await setInput('#demandAiSplitList .aib-item [data-k="title"]', "E2E 改过的免登回调");
  await selectValue('#demandAiSplitList .aib-item [data-k="priority"]', "P1");

  console.log("\n[A2] 一句话调整 + 撤销");
  await setInput("#demandAiSplitList .aib-nl-input", "第 1 条优先级改成 P0，截止 12-20");
  await click('#demandAiSplitList [data-act="adjust"]');
  await waitFor(`!!document.querySelector("#demandAiSplitList .aib-applied")`, "调整结果条出现", 8000);
  const adjustReq = await evaluate(`window.__board.adjust`);
  assert(adjustReq && adjustReq.kind === "task", "调整请求 kind=task");
  assert(adjustReq && adjustReq.items && adjustReq.items.length === 2, "调整请求带当前 2 条草稿");
  assert(adjustReq && adjustReq.items[0].title === "E2E 改过的免登回调", "调整请求带改过的标题");
  assert(adjustReq && adjustReq.options && Array.isArray(adjustReq.options.modules), "调整请求带候选选项");
  assert((await cardField("#demandAiSplitList", 0, "priority")) === "P0", "补丁把优先级改成 P0");
  assert((await cardField("#demandAiSplitList", 0, "dueDate")) === "2026-12-20", "补丁把截止改成 12-20");
  assert(await evaluate(`!!document.querySelector("#demandAiSplitList .aib-item .aib-tag.chg")`), "被调整的卡片标出「已调整」");
  await shot("demand-adjusted");
  await click('#demandAiSplitList [data-act="undo"]');
  await waitFor(`!document.querySelector("#demandAiSplitList .aib-applied")`, "撤销结果条", 5000);
  assert((await cardField("#demandAiSplitList", 0, "priority")) === "P1", "撤销恢复优先级 P1");
  assert((await cardField("#demandAiSplitList", 0, "dueDate")) === "2026-12-15", "撤销恢复截止为 AI 默认值");

  await click("#dlgDemandAiSplitOk");
  await waitFor(`!document.getElementById("dlgDemandAiSplit").classList.contains("open")`, "需求拆分创建后关闭", 10000);
  const demandApply = await evaluate(`window.__board.demandApply`);
  const task0 = demandApply && demandApply.tasks && demandApply.tasks[0];
  assert(!!task0, "需求拆分提交了工作项");
  assert(task0 && task0.title === "E2E 改过的免登回调", "标题编辑进入创建请求");
  assert(task0 && task0.priority === "P1", "优先级进入创建请求");
  assert(task0 && task0.itemType === "task", "类型进入创建请求");
  assert(task0 && task0.description && task0.description.indexOf("回调") >= 0, "描述进入创建请求");
  assert(task0 && task0.estimateDays === 1.5, "预计工时进入创建请求");
  assert(task0 && task0.startDate === "2026-12-14" && task0.dueDate === "2026-12-15", "计划日期进入创建请求");
  assert(task0 && task0.draftIndex === 0, "回传 draftIndex 用于解析依赖");
  assert(demandApply.tasks.length === 2, "只提交勾选的草稿");

  /* ---------------- B 文档拆分 ---------------- */
  console.log("\n[B] 文档拆分确认台");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC)}, -1)); true`);
  await waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === "E2E-企微免登技术方案"`, "打开技术方案文档", 20000);
  await click("#rrdBar [data-rrd-ai]");
  await waitFor(`document.getElementById("rrdAiMenu") && !document.getElementById("rrdAiMenu").hidden`, "AI 菜单打开", 8000);
  await click('#rrdAiMenu [data-rrd-ai-act="split"]');
  await waitFor(`document.getElementById("dlgAiSplit").classList.contains("open")`, "文档拆分弹窗打开", 15000);
  await waitFor(`document.querySelectorAll("#aiSplitList .aib-item").length === 2`, "文档拆分渲染 2 条", 8000);
  await click("#aiSplitList .aib-item .aib-more");
  await waitFor(`!!document.querySelector('#aiSplitList [data-k="demandId"]')`, "文档拆分更多字段", 5000);
  await waitFor(`document.querySelector('#aiSplitList [data-k="demandId"]').options.length > 1`, "关联需求候选回填", 8000);
  await waitFor(`document.querySelector('#aiSplitList [data-k="versionId"]').options.length >= 1`, "版本候选就位", 8000);
  const demandOpts = await evaluate(`Array.prototype.map.call(document.querySelector('#aiSplitList [data-k="demandId"]').options, o => o.textContent)`);
  assert(demandOpts.some(t => t.indexOf("账号中心支持企业微信免登") >= 0), "关联需求候选带标题：" + demandOpts.join(" / "));
  const docDemandId = await evaluate(`document.querySelector('#aiSplitList [data-k="demandId"]').options[1].value`);
  await selectValue('#aiSplitList [data-k="demandId"]', docDemandId);
  await setInput('#aiSplitList .aib-item [data-k="description"]', "E2E 文档拆出的描述");
  await shot("doc-split");

  await click("#dlgAiSplitOk");
  await waitFor(`!document.getElementById("dlgAiSplit").classList.contains("open")`, "文档拆分创建后关闭", 10000);
  const docApply = await evaluate(`window.__board.docApply`);
  const docTask0 = docApply && docApply.tasks && docApply.tasks[0];
  assert(!!docTask0, "文档拆分提交了工作项");
  assert(docTask0 && docTask0.demandId === docDemandId, "关联需求进入创建请求");
  assert(docTask0 && docTask0.description === "E2E 文档拆出的描述", "描述编辑进入创建请求");
  assert(docTask0 && docTask0.draftIndex === 0 && docApply.tasks[1].dependsOnIndex === 0, "依赖与下标原样回传");

  /* ---------------- B2 阅读态选区提工作项 ---------------- */
  console.log("\n[B2] 阅读态选区提工作项");
  const selText = await evaluate(`(() => {
    const body = document.getElementById("reqDocReaderBody");
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, null);
    let n, node = null, off = 0, len = 0;
    while((n = walker.nextNode())){
      const v = n.nodeValue || "";
      const m = v.replace(/^\\s+/, "");
      if(m.length >= 6){ node = n; off = v.length - m.length; len = Math.min(m.length, 10); break; }
    }
    if(!node) return "";
    const range = document.createRange();
    range.setStart(node, off); range.setEnd(node, off + len);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    body.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    return node.nodeValue.slice(off, off + len);
  })()`);
  assert(!!selText, "在只读正文划选一段文字：" + selText);
  await waitFor(`document.getElementById("rrdSelBubble") && document.getElementById("rrdSelBubble").style.display === "flex"`, "选区气泡出现", 5000);
  assert(await evaluate(`!!document.querySelector('#rrdSelBubble [data-rrd-sel-act="task"]')`), "气泡带「提为工作项」");
  assert(await evaluate(`!!document.querySelector('#rrdSelBubble [data-rrd-sel-act="comment"]')`), "可写成员仍有「划线评论」");
  await shot("reader-selection");
  await click('#rrdSelBubble [data-rrd-sel-act="task"]');
  await waitFor(`document.getElementById("dlgAiSplit").classList.contains("open")`, "选区提工作项确认台打开", 15000);
  await waitFor(`document.querySelectorAll("#aiSplitList .aib-item").length === 2`, "选区拆出 2 条草稿", 8000);
  const selReq = await evaluate(`window.__board.selTasks`);
  assert(selReq && selReq.action === "to_task", "请求 action=to_task");
  assert(selReq && selReq.selection === selText, "请求带选中的原文");
  assert(selReq && selReq.format === "html", "阅读态按 html 提交");
  assert(selReq && typeof selReq.before === "string" && typeof selReq.after === "string", "请求带选区前后文");
  assert(selReq && selReq.section && selReq.section.indexOf("企微免登技术方案") >= 0, "请求带所在章节：" + (selReq && selReq.section));
  assert((await evaluate(`document.getElementById("dlgAiSplitMsg").textContent`)).indexOf("E2E-企微免登技术方案") >= 0, "确认台说明指向来源文档");
  await click("#dlgAiSplitCancel");
  await waitFor(`!document.getElementById("dlgAiSplit").classList.contains("open")`, "关闭选区确认台", 8000);

  /* ---------------- C 阅读页用例 ---------------- */
  console.log("\n[C] 阅读页用例确认台");
  await click("#rrdBar [data-rrd-ai]");
  await waitFor(`document.getElementById("rrdAiMenu") && !document.getElementById("rrdAiMenu").hidden`, "AI 菜单再次打开", 8000);
  await click('#rrdAiMenu [data-rrd-ai-act="cases"]');
  await waitFor(`document.getElementById("dlgRdAiCase").classList.contains("open")`, "阅读页用例弹窗打开", 15000);
  await waitFor(`document.querySelectorAll("#rdAiCaseList .aib-item").length === 3`, "渲染 3 条用例草稿", 8000);
  assert(!!(await cardField("#rdAiCaseList", 0, "caseType")), "用例可就地改类型");
  assert(!!(await cardField("#rdAiCaseList", 0, "stage")), "用例可就地改适用阶段");
  assert(!!(await cardField("#rdAiCaseList", 0, "module")), "用例可就地改分类");
  await click("#rdAiCaseList .aib-item .aib-more");
  await waitFor(`document.querySelectorAll("#rdAiCaseList .aib-step").length === 1`, "展开步骤编辑器", 5000);
  assert(!!(await evaluate(`!!document.querySelector('#rdAiCaseList [data-k="testData"]')`)), "步骤区含测试数据");
  await setInput('#rdAiCaseList .aib-step [data-step="action"]', "E2E 改过的扫码步骤");
  await click('#rdAiCaseList [data-act="add-step"]');
  await waitFor(`document.querySelectorAll("#rdAiCaseList .aib-step").length === 2`, "添加步骤", 4000);
  await setInput('#rdAiCaseList .aib-step + .aib-step [data-step="action"]', "E2E 补的第二步");
  await selectValue('#rdAiCaseList .aib-item [data-k="caseType"]', "api");
  await selectValue('#rdAiCaseList .aib-item [data-k="stage"]', "smoke");
  await shot("reader-case");

  await click("#dlgRdAiCaseOk");
  await waitFor(`!document.getElementById("dlgRdAiCase").classList.contains("open")`, "阅读页用例创建后关闭", 10000);
  const caseApply = await evaluate(`window.__board.caseApply`);
  const case0 = caseApply && caseApply.cases && caseApply.cases[0];
  assert(!!case0, "用例创建请求已发出");
  assert(caseApply && caseApply.reqId === PJ, "创建归属文档所在项目");
  assert(case0 && case0.caseType === "api" && case0.stage === "smoke", "用例类型/阶段进入创建请求");
  assert(case0 && case0.steps.length === 2 && case0.steps[0].action === "E2E 改过的扫码步骤", "步骤编辑进入创建请求");
  assert(case0 && case0.testData === "企微测试租户 T1", "测试数据进入创建请求");

  /* ---------------- D 用例页生成 ---------------- */
  console.log("\n[D] 用例列表入口");
  await evaluate(`import("./js/views/testcases.js").then(m => { m.enterTestCasesView(); m.setTcProject(${JSON.stringify(PJ)}); return true; })`);
  await waitFor(`!!document.getElementById("btnCaseAi") && !document.getElementById("btnCaseAi").hidden`, "用例页 AI 入口就位", 20000);
  await click("#btnCaseAi");
  await waitFor(`document.getElementById("dlgAiCaseSource").classList.contains("open")`, "生成来源弹窗打开", 8000);
  await waitFor(`document.querySelectorAll("#aiCaseDocSel option").length > 1`, "文档候选加载", 8000);
  const docSel = await evaluate(`document.getElementById("aiCaseDocSel").value`);
  if(!docSel) await selectValue("#aiCaseDocSel", DOC);
  await click("#btnAiCaseGenerate");
  await waitFor(`document.getElementById("dlgAiCaseResult").classList.contains("open")`, "用例页草稿弹窗打开", 15000);
  await waitFor(`document.querySelectorAll("#aiCaseList .aib-item").length === 3`, "用例页渲染 3 条草稿", 8000);
  await setInput('#aiCaseList .aib-item [data-k="title"]', "E2E 用例页改过的标题");
  await shot("case-page");
  await click("#dlgAiCaseResultOk");
  await waitFor(`!document.getElementById("dlgAiCaseResult").classList.contains("open")`, "用例页创建后关闭", 10000);
  const caseApply2 = await evaluate(`window.__board.caseApply`);
  assert(caseApply2 && caseApply2.reqId === PJ, "用例页创建归属当前项目");
  assert(caseApply2 && caseApply2.cases[0].title === "E2E 用例页改过的标题", "用例页标题编辑进入请求");

  /* ---------------- F 15 条草稿的滚动 ---------------- */
  console.log("\n[F] 15 条草稿滚动");
  await evaluate(`window.__board.manyTasks = true; true`);
  await evaluate(`import("./js/views/demands.js").then(m => m.openDemandDetailById(${JSON.stringify(DM)})); true`);
  await waitFor(`!!document.querySelector("[data-dem-ai-split]")`, "回到需求详情", 15000);
  await click("[data-dem-ai-split]");
  await waitFor(`document.querySelectorAll("#demandAiSplitList .aib-item").length === 15`, "渲染 15 条草稿", 15000);
  const scrollState = await evaluate(`(() => {
    const list = document.getElementById("demandAiSplitList");
    const head = document.querySelector("#dlgDemandAiSplit .panel-head").getBoundingClientRect();
    const foot = document.querySelector("#dlgDemandAiSplit .reqdoc-dlg-foot").getBoundingClientRect();
    return { listH: list.clientHeight, listScroll: list.scrollHeight,
      headTop: Math.round(head.top), footBottom: Math.round(foot.bottom), vh: innerHeight };
  })()`);
  assert(scrollState.listScroll > scrollState.listH + 20, "列表内部可滚动（" + scrollState.listScroll + " > " + scrollState.listH + "）");
  assert(scrollState.headTop >= 0, "页头固定在视口内");
  assert(scrollState.footBottom <= scrollState.vh + 1, "底部按钮固定在视口内（" + scrollState.footBottom + " ≤ " + scrollState.vh + "）");
  await shot("many-top");
  await evaluate(`(() => { const el = document.getElementById("demandAiSplitList"); el.scrollTop = el.scrollHeight; return el.scrollTop; })()`);
  await sleep(200);
  const atBottom = await evaluate(`(() => {
    const list = document.getElementById("demandAiSplitList");
    const last = list.querySelectorAll(".aib-item");
    const r = last[last.length - 1].getBoundingClientRect();
    return { top: list.scrollTop, lastBottom: Math.round(r.bottom), sheetBottom: Math.round(document.querySelector("#dlgDemandAiSplit .reqdoc-dlg-foot").getBoundingClientRect().top) };
  })()`);
  assert(atBottom.top > 0 && atBottom.lastBottom <= atBottom.sheetBottom + 2, "滚到底能看到最后一条且不压住底栏");
  await shot("many-bottom");
  await click("#dlgDemandAiSplitCancel");
  await waitFor(`!document.getElementById("dlgDemandAiSplit").classList.contains("open")`, "关闭 15 条草稿", 8000);
  await evaluate(`window.__board.manyTasks = false; true`);

  /* ---------------- E 390 宽 ---------------- */
  console.log("\n[E] 390 宽单列");
  await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:2, mobile:true }, sessionId);
  await evaluate(`import("./js/views/demands.js").then(m => m.openDemandDetailById(${JSON.stringify(DM)})); true`);
  await waitFor(`!!document.querySelector("[data-dem-ai-split]")`, "窄屏需求详情就位", 15000);
  await click("[data-dem-ai-split]");
  await waitFor(`document.getElementById("dlgDemandAiSplit").classList.contains("open")`, "窄屏确认台打开", 15000);
  await waitFor(`document.querySelectorAll("#demandAiSplitList .aib-item").length === 2`, "窄屏草稿就位", 8000);
  const overflow = await evaluate(`(() => {
    const sheet = document.querySelector("#dlgDemandAiSplit .sheet");
    return sheet ? sheet.scrollWidth - window.innerWidth : 0;
  })()`);
  assert(overflow <= 2, "390 宽无横向溢出（" + overflow + "px）");
  await shot("mobile-demand");
  await call("Emulation.clearDeviceMetricsOverride", {}, sessionId);

  const errors = cdp.errors.filter(e =>
    e.indexOf("429") < 0 && e.indexOf("Failed to load resource") < 0 && e.indexOf("favicon") < 0);
  assert(errors.length === 0, "无未捕获异常" + (errors.length ? "：" + errors.slice(0, 3).join(" | ") : ""));
}catch(error){
  failed++;
  console.log("  ERROR " + (error && error.stack || error));
  if(cdpRef && cdpRef.errors.length) console.log("  PAGE ERRORS " + cdpRef.errors.slice(0, 6).join(" | "));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ fs.rmSync(tmp, { recursive:true, force:true }); }catch(e){}
  wipeFixtures();
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
  process.exit(failed ? 1 : 0);
}
