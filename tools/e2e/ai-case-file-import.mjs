/* 用例页表格导入 + 确认台增强 E2E：
     来源段「上传文件」→ 文件类型校验 → 上传表格 base64 → 表格模式结果说明 →
     分页（每页 20）、跨页勾选、批量设置用例类型/优先级/阶段、大列表一句话调整限制、
     勾选少量后一句话调整 + 查看改动回到对应页、分批 apply（50+15）与进度。
   导入/调整/创建接口全部在页面内 mock，不消耗模型额度，也不写业务用例数据；
   测试项目用 SQL 自建并按 ID 清理。
   运行前需 8080 后端 + 8081 预览在线：bash deploy/local/stack.sh start */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "admin123";
const LOGIN_USER = process.env.E2E_USER || "admin";
const PJ = "E2EpjImp";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
const WS = process.env.E2E_WS || sql(`SELECT wm.workspace_id FROM workspace_member wm
  JOIN app_user u ON u.id = wm.user_id
  WHERE u.username = '${LOGIN_USER}'
  ORDER BY (wm.workspace_id = (SELECT last_workspace_id FROM app_user WHERE username = '${LOGIN_USER}')) DESC
  LIMIT 1`);
if(!WS) throw new Error("找不到测试用户 " + LOGIN_USER + " 的空间");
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

const CASE_COUNT = 65;
const CASES = Array.from({ length: CASE_COUNT }, (_, i) => ({
  draftIndex: i,
  sourceRow: i + 2,
  title: "批量导入用例 " + (i + 1),
  precondition: "前置条件 " + (i + 1),
  testData: "测试数据 " + (i + 1),
  module: "资金通",
  priority: "P2",
  caseType: "functional",
  stage: "regress",
  steps: [
    { action: "执行步骤 " + (i + 1) + "-1", expected: "预期结果 " + (i + 1) + "-1" },
    { action: "执行步骤 " + (i + 1) + "-2", expected: "预期结果 " + (i + 1) + "-2" }
  ],
  reason: "表格第 " + (i + 2) + " 行"
}));

const AI_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__imp = { imports: [], applies: [], adjusts: [], csrfSeen: [] };
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const body = init => { try{ return JSON.parse(init && init.body || "{}"); }catch(e){ return {}; } };
  const CASES = ${JSON.stringify(CASES)};
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    const method = String((init && init.method) || "GET").toUpperCase();
    if(u.pathname === "/hourglass/api/ai/capabilities"){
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
          cap("reqdoc.audit", "检查完成度", { requiresWrite: false })
        ]
      }));
    }
    if(method === "POST" && u.pathname === "/hourglass/api/ai/testcases/import-file"){
      const b = body(init);
      window.__imp.imports.push(b);
      return new Promise(resolve => setTimeout(() => resolve(json({
        reqId: b.reqId, importMode: "table", headerRow: 1, totalRows: ${CASE_COUNT}, skippedRows: 2,
        ignoredColumns: ["测试结果", "缺陷ID", "Build版本", "测试人员", "测试日期", "备注", "额外列"],
        warnings: [
          "第 5 行没有用例标题，已跳过",
          "第 9 行没有可执行步骤，已跳过",
          "第 12 行缺少前置条件",
          "第 14 行没有用例标题，已跳过"
        ],
        source: "file", sourceId: "", sourceTitle: b.fileName || "", sourceChars: 32000, truncated: false,
        cases: CASES
      })), 150));
    }
    if(method === "POST" && u.pathname === "/hourglass/api/ai/testcases/apply"){
      const b = body(init);
      window.__imp.applies.push(b);
      return new Promise(resolve => setTimeout(() => resolve(json({
        created: (b.cases || []).length, skipped: 0, failed: []
      })), 260));
    }
    if(method === "POST" && u.pathname === "/hourglass/api/ai/drafts/adjust"){
      const b = body(init);
      window.__imp.adjusts.push(b);
      const items = b.items || [];
      const first = items[0];
      const changes = first ? [{ index: first.index, fields: { title: first.title + "（已调整）", priority: "P0" } }] : [];
      return new Promise(resolve => setTimeout(() => resolve(json({
        reply: "已改好第 1 条标题并调整为 P0",
        changes: changes,
        usage: { totalTokens: 180, promptTokens: 120, completionTokens: 60, model: "mock-model" }
      })), 120));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9487);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ai-case-file-import-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;
let cdpRef = null;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-case-import-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id='${PJ}'`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}
function seedFixtures(){
  const owner = sql(`SELECT id FROM app_user WHERE username='${LOGIN_USER}' LIMIT 1`);
  if(!owner) throw new Error("找不到测试用户 " + LOGIN_USER);
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E表格导入项目', 'active', 'standard', '${owner}', 97)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', '${owner}', 'write')`);
}

const setValue = (selector, value) => evaluate(`(() => {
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
const pagerText = () => evaluate(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent || ""`);
const countText = () => evaluate(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent || ""`);
const footText = () => evaluate(`(document.getElementById("dlgAiCaseResultOk") || {}).textContent || ""`);
const footDisabled = () => evaluate(`!!(document.getElementById("dlgAiCaseResultOk") || {}).disabled`);
const toastText = () => evaluate(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].map(el => el.textContent).join(" | ")`);
const firstCard = () => evaluate(`(() => {
  const el = document.querySelector("#aiCaseList .aib-item");
  if(!el) return null;
  const val = k => { const f = el.querySelector('[data-k="' + k + '"]'); return f ? f.value : null; };
  return {
    title: val("title"), priority: val("priority"), caseType: val("caseType"), stage: val("stage"),
    src: (el.querySelector(".aib-tag.src") || {}).textContent || "",
    checked: !!el.querySelector("input[data-pick]") && el.querySelector("input[data-pick]").checked,
    chg: !!el.querySelector(".aib-tag.chg"),
    flash: el.classList.contains("is-flash")
  };
})()`);
const attachFile = async filePath => {
  const doc = await call("DOM.getDocument", { depth: 1 });
  const node = await call("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#aiCaseFileInput" });
  if(!node || !node.nodeId) throw new Error("找不到 #aiCaseFileInput");
  await call("DOM.setFileInputFiles", { files: [filePath], nodeId: node.nodeId });
};

const csvPath = path.join(os.tmpdir(), "hg-import-cases-" + process.pid + ".csv");
const csvText = "用例标题,前置条件,测试步骤,预期结果\n登录成功,已注册账号,输入正确账号密码并登录,进入首页\n";
fs.writeFileSync(csvPath, "\uFEFF" + csvText, "utf8");
const pdfPath = path.join(os.tmpdir(), "hg-import-cases-" + process.pid + ".pdf");
fs.writeFileSync(pdfPath, "%PDF-1.4\nmock\n", "utf8");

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
  for(const d of ["Page", "Runtime", "Log", "Network", "DOM"]) await cdp.send(`${d}.enable`, {}, sessionId);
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
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };

  console.log("用例页表格导入与确认台增强端到端验证（AI 接口 mock，不写业务用例）\n  地址：" + BASE);
  await call("Page.addScriptToEvaluateOnNewDocument", { source: AI_MOCK });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor(`document.readyState === "complete" && !!document.getElementById("loginForm")`, "登录页");
  await evaluate(`(() => {
    const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("uName", ${JSON.stringify(LOGIN_USER)}); set("uPass", ${JSON.stringify(PASS)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await waitFor(`location.pathname.indexOf("/login") === -1 && document.body && document.body.dataset.view`, "登录完成", 15000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading === false)`, "项目列表加载", 20000).catch(() => {});
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if(curWs !== WS){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间", 20000);
  }

  await evaluate(`import("./js/views/testcases.js").then(m => { m.enterTestCasesView(); m.setTcProject(${JSON.stringify(PJ)}); return true; })`);
  await waitFor(`!!document.getElementById("btnCaseAi") && !document.getElementById("btnCaseAi").hidden`, "用例页 AI 入口就位", 20000);
  await click("#btnCaseAi");
  await waitFor(`document.getElementById("dlgAiCaseSource").classList.contains("open")`, "生成来源弹窗打开", 8000);

  console.log("\n[1] 来源段：上传文件入口、文件类型校验");
  assert(!!(await evaluate(`document.querySelector('#aiCaseSourceSeg [data-ai-src="file"]')`)), "来源段有「上传文件」");
  await click('#aiCaseSourceSeg [data-ai-src="file"]');
  await waitFor(`!document.getElementById("aiCaseFileField").hidden`, "上传文件字段显示");
  assert(await evaluate(`document.getElementById("aiCaseDocField").hidden`), "切到上传文件后文档字段隐藏");
  assert((await evaluate(`document.getElementById("btnAiCaseGenerate").textContent`)) === "解析文件生成草稿", "按钮文案变为解析文件");
  await attachFile(pdfPath);
  await click("#btnAiCaseGenerate");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("只支持 xlsx / xls / csv"))`, "不支持类型被拦截", 5000);
  assert(await evaluate(`window.__imp.imports.length === 0`), "不支持的 PDF 不发导入请求");

  console.log("\n[2] 上传 CSV：携带文件名与纯 base64，表格模式结果说明");
  await attachFile(csvPath);
  await click("#btnAiCaseGenerate");
  await waitFor(`window.__imp.imports.length === 1`, "import-file 收到请求", 8000);
  const imp = await evaluate(`window.__imp.imports[0]`);
  assert(imp.reqId === PJ && imp.fileName === path.basename(csvPath), "请求带项目与文件名");
  assert(typeof imp.data === "string" && imp.data.length > 20 && !imp.data.startsWith("data:"), "data 为纯 base64");
  assert(await evaluate(`(() => { try { const bin = atob(${JSON.stringify(imp.data)}); const bytes = Uint8Array.from(bin, c => c.charCodeAt(0)); return new TextDecoder().decode(bytes).includes("登录成功"); } catch(e){ return false; } })()`), "base64 解码后与原 CSV 内容一致");
  await waitFor(`document.getElementById("dlgAiCaseResult").classList.contains("open")`, "结果确认台打开", 12000);
  assert((await evaluate(`document.getElementById("aiCaseResultTitle").textContent`)).includes("表格导入用例") && (await evaluate(`document.getElementById("aiCaseResultTitle").textContent`)).includes(path.basename(csvPath)), "确认台标题为表格导入并带文件名");
  const msg = await evaluate(`document.getElementById("aiCaseResultMsg").textContent`);
  assert(msg.includes("按表头解析出 65 条用例草稿") && msg.includes("数据行 65 行"), "说明展示解析条数与数据行");
  assert(msg.includes("表头在第 1 行") && msg.includes("跳过 2 行"), "说明展示表头行与跳过行");
  assert(msg.includes("未导入的列：测试结果、缺陷ID、Build版本、测试人员、测试日期、备注 等 7 列"), "说明列出未导入列并截断计数");
  assert(msg.includes("提示：") && msg.includes("等 4 条"), "说明带解析提示并截断条数");
  assert(!(await evaluate(`document.getElementById("aiCaseUsage").textContent`)).includes("tokens"), "表格解析不展示模型用量");
  await waitFor(`document.querySelectorAll("#aiCaseList .aib-item").length === 20`, "第一页渲染 20 条", 8000);
  assert((await pagerText()) === "第 1–20 条 / 共 65 条 · 1/4 页", "分页信息正确：" + (await pagerText()));
  assert((await footText()) === "导入选中 65 条用例" && !(await footDisabled()), "底部按钮按表格模式显示导入与总数");
  const card0 = await firstCard();
  assert(card0.title === "批量导入用例 1" && card0.priority === "P2" && card0.caseType === "functional", "卡片字段来自表格解析");
  assert(card0.src.trim() === "第 2 行", "卡片显示来源行号：" + card0.src);
  await shot("01-table-result");

  console.log("\n[3] 分页与跨页勾选、批量设置用例类型/优先级/阶段");
  await click("#aiCaseList [data-act=\"select-all\"]"); /* 当前 65 全选，点一下变成全不选 */
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "0"`, "全选反选为 0", 5000);
  assert((await footText()) === "导入选中用例" && (await footDisabled()), "0 条时按钮禁用");
  await click("#aiCaseList .aib-item input[data-pick]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "1"`, "勾选第 1 条", 4000);
  await click("#aiCaseList [data-act=\"select-all\"]"); /* 变回全选 65 */
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "65"`, "重新全选 65", 5000);
  await click("#aiCaseList .aib-item input[data-pick]"); /* 取消第 1 条 → 64 */
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "64"`, "取消第 1 条后 64", 4000);
  assert((await footText()) === "导入选中 64 条用例", "底部计数跟随勾选：" + (await footText()));
  await click("#aiCaseList [data-act=\"page-next\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent === "第 21–40 条 / 共 65 条 · 2/4 页"`, "翻到第 2 页", 5000);
  const card20 = await firstCard();
  assert(card20.title === "批量导入用例 21" && card20.checked, "第 2 页首条已勾选且标题正确");
  assert(card20.src.trim() === "第 22 行", "第 2 页首条显示正确来源行：" + card20.src);
  await click("#aiCaseList [data-act=\"batch-open\"]");
  await waitFor(`!!document.querySelector("#aiCaseList .aib-batch-pop")`, "批量设置面板打开", 4000);
  assert(await evaluate(`!!document.querySelector('#aiCaseList [data-bp="caseType"]')`), "批量设置含用例类型");
  assert((await evaluate(`document.querySelector('#aiCaseList .aib-batch-pop .aib-bp-head span').textContent`)) === "64 条", "批量面板显示勾选数");
  await selectValue('#aiCaseList [data-bp="priority"]', "P0");
  await selectValue('#aiCaseList [data-bp="caseType"]', "api");
  await selectValue('#aiCaseList [data-bp="stage"]', "smoke");
  await click('#aiCaseList [data-act="batch-apply"]');
  await waitFor(`!document.querySelector("#aiCaseList .aib-batch-pop")`, "批量设置应用后关闭", 4000);
  const card20b = await firstCard();
  assert(card20b.priority === "P0" && card20b.caseType === "api" && card20b.stage === "smoke", "批量设置写入当前页卡片");
  await click("#aiCaseList [data-act=\"page-next\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent === "第 41–60 条 / 共 65 条 · 3/4 页"`, "翻到第 3 页", 5000);
  await click("#aiCaseList [data-act=\"page-next\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent === "第 61–65 条 / 共 65 条 · 4/4 页"`, "翻到第 4 页", 5000);
  assert(await evaluate(`document.querySelectorAll("#aiCaseList .aib-item").length === 5`), "最后一页渲染 5 条");
  const card61 = await firstCard();
  assert(card61.caseType === "api" && card61.priority === "P0" && card61.stage === "smoke", "跨页批量设置生效到最后一页");
  assert(card61.checked, "跨页勾选状态保留");
  const lastTitle = await evaluate(`(() => { const el = document.querySelectorAll("#aiCaseList .aib-item .aib-title"); return el.length ? el[el.length - 1].value : ""; })()`);
  assert(lastTitle === "批量导入用例 65", "最后一页末条标题正确");

  console.log("\n[4] 大列表一句话调整限制与勾选少量调整");
  await click("#aiCaseList [data-act=\"page-prev\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent === "第 41–60 条 / 共 65 条 · 3/4 页"`, "回第 3 页", 5000);
  await click("#aiCaseList [data-act=\"page-prev\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent === "第 21–40 条 / 共 65 条 · 2/4 页"`, "回第 2 页", 5000);
  await click("#aiCaseList [data-act=\"page-prev\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent === "第 1–20 条 / 共 65 条 · 1/4 页"`, "回第 1 页", 5000);
  assert((await evaluate(`(document.querySelector('#aiCaseList .aib-nl-hint') || {}).textContent || ""`)).includes("最多 60 条"), "大列表提示只调整已勾选且最多 60 条");
  await setValue("#aiCaseList .aib-nl-input", "给标题都加个后缀");
  await click("#aiCaseList [data-act=\"adjust\"]");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("一次最多调整 60 条"))`, "超过 60 条被拦截", 5000);
  assert(await evaluate(`window.__imp.adjusts.length === 0`), "超过 60 条不发调整请求");

  /* 清空全选：点两次（全选 → 全不选）再勾 3 条（跨页） */
  await click("#aiCaseList [data-act=\"select-all\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "65"`, "先全选 65", 5000);
  await click("#aiCaseList [data-act=\"select-all\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "0"`, "再全不选", 5000);
  await click("#aiCaseList .aib-item input[data-pick]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "1"`, "勾第 1 条", 4000);
  await evaluate(`(() => { const picks = document.querySelectorAll("#aiCaseList .aib-item input[data-pick]"); picks[1].click(); return true; })()`);
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "2"`, "勾第 2 条", 4000);
  await click("#aiCaseList [data-act=\"page-next\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent === "第 21–40 条 / 共 65 条 · 2/4 页"`, "调整时翻到第 2 页", 5000);
  await click("#aiCaseList .aib-item input[data-pick]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "3"`, "跨页共勾 3 条", 4000);
  await setValue("#aiCaseList .aib-nl-input", "把第 1 条标题加后缀并改成 P0");
  await click("#aiCaseList [data-act=\"adjust\"]");
  await waitFor(`!!document.querySelector("#aiCaseList .aib-applied")`, "调整结果条出现", 8000);
  const adj = await evaluate(`window.__imp.adjusts[0]`);
  assert(adj && adj.kind === "case" && adj.items && adj.items.length === 3, "调整请求只带勾选的 3 条");
  assert(adj.items[0].index === 0 && adj.items[2].index === 20, "跨页勾选的 index 正确");
  await click("#aiCaseList [data-act=\"review\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-pager .aib-page-info") || {}).textContent === "第 1–20 条 / 共 65 条 · 1/4 页"`, "查看改动跳回第 1 页", 5000);
  const card0b = await firstCard();
  assert(card0b.title === "批量导入用例 1（已调整）" && card0b.priority === "P0" && card0b.chg, "补丁改到卡片并标记已调整");
  assert((await evaluate(`(document.querySelector('#aiCaseList .aib-applied') || {}).textContent || ""`)).includes("已改好第 1 条标题"), "调整说明展示模型回复");
  await shot("02-adjusted");

  console.log("\n[5] 分批创建：65 条拆成 50 + 15，带进度并汇总结果");
  await click("#aiCaseList [data-act=\"select-all\"]");
  await waitFor(`(document.querySelector("#aiCaseList .aib-count b") || {}).textContent === "65"`, "重新全选 65", 5000);
  assert((await footText()) === "导入选中 65 条用例", "创建按钮计数 65");
  await click("#dlgAiCaseResultOk");
  await waitFor(`(document.getElementById("dlgAiCaseResultOk") || {}).textContent === "导入中 50/65…"`, "第一批进度显示 50/65", 8000);
  await shot("03-progress");
  await waitFor(`!document.getElementById("dlgAiCaseResult").classList.contains("open")`, "全部分批完成后关闭确认台", 12000);
  await waitFor(`window.__imp.applies.length === 2`, "apply 分两批发出", 5000);
  const a1 = await evaluate(`window.__imp.applies[0]`);
  const a2 = await evaluate(`window.__imp.applies[1]`);
  assert(a1.reqId === PJ && a1.demandId === null && a2.reqId === PJ, "两批都带当前项目且无关联需求");
  assert(a1.cases.length === 50 && a2.cases.length === 15, "每批不超过 50 条（50 + 15）");
  assert(a1.cases[0].draftIndex === 0 && a1.cases[49].draftIndex === 49 && a2.cases[0].draftIndex === 50 && a2.cases[14].draftIndex === 64, "草稿序号跨批次连续无遗漏");
  assert(a1.cases[0].title === "批量导入用例 1（已调整）" && a1.cases[0].priority === "P0" && a1.cases[0].caseType === "functional", "第 1 条保留 AI 调整结果（未参与批量设置）");
  assert(a1.cases[1].title === "批量导入用例 2" && a1.cases[1].priority === "P0" && a1.cases[1].caseType === "api" && a1.cases[1].stage === "smoke", "未调整条目保留批量设置结果");
  assert(a2.cases[14].title === "批量导入用例 65" && a2.cases[14].caseType === "api", "第二批末条保留批量设置");
  assert(a1.cases[0].steps.length === 2 && a1.cases[0].steps[1].expected === "预期结果 1-2", "步骤进入创建载荷");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已创建 65 条用例"))`, "汇总 toast 提示 65 条", 5000);
  assert((await evaluate(`(window.__realFetch ? 1 : 0)`)) === 1, "页面 mock 生效，无真实业务写入");

  const errors = cdp.errors.filter(e =>
    e.indexOf("429") < 0 && e.indexOf("Failed to load resource") < 0 && e.indexOf("favicon") < 0);
  assert(errors.length === 0, "无未捕获异常" + (errors.length ? "：" + errors.slice(0, 3).join(" | ") : ""));
}catch(error){
  failed++;
  console.log("  ERROR " + (error && error.stack || error));
  if(cdpRef && cdpRef.errors.length) console.log("  PAGE ERRORS " + cdpRef.errors.slice(0, 6).join(" | "));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(e){}
  try{ fs.rmSync(csvPath, { force: true }); }catch(e){}
  try{ fs.rmSync(pdfPath, { force: true }); }catch(e){}
  wipeFixtures();
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
  process.exit(failed ? 1 : 0);
}
