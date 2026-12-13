/* 助手写操作卡片 E2E：版本范围 / 需求补齐 / 发布计划 / 测试执行 / 项目治理
   AI 对话、确认接口全部在页面内 mock，不消耗模型额度，也不写业务数据。
   运行前需 8080 后端 + 8081 预览在线：bash deploy/local/stack.sh start */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function findChrome(){
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for(const bin of candidates){
    const result = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!result.error && result.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}

class Cdp {
  constructor(ws){
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.exceptions = [];
    ws.addEventListener("message", event => this.onMessage(event.data));
  }
  onMessage(raw){
    let message;
    try{ message = JSON.parse(raw); }catch(error){ return; }
    if(message.id && this.pending.has(message.id)){
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    }else if(message.method === "Runtime.exceptionThrown"){
      const details = message.params.exceptionDetails;
      this.exceptions.push((details.exception || {}).description || details.text || "unknown exception");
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
  window.__aiCards = { queue: [], chats: [], confirms: [] };
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    const method = String((init && init.method) || "GET").toUpperCase();
    if(u.pathname === "/hourglass/api/ai/capabilities"){
      return Promise.resolve(json({ aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team",
        aiSourceName: "团队 AI", role: "owner", canWriteAnyProject: true, capabilities: [] }));
    }
    if(u.pathname === "/hourglass/api/ai/config"){
      return Promise.resolve(json({ enabled: true, source: "team", provider: "openai",
        model: "mock-model", hasKey: true, status: "团队 AI 已配置" }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/bootstrap"){
      return Promise.resolve(json({ role: "owner", aiReady: true, aiSource: "team",
        aiSourceName: "团队 AI", canCreate: true, aiStatus: "团队 AI 已配置", suggestions: [] }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/chat/stream" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiCards.chats.push(body);
      const next = window.__aiCards.queue.shift();
      const payload = next || { intent: "query", answer: "没有更多模拟草稿。" };
      const sse = "event: final\\ndata: " + JSON.stringify(payload) + "\\n\\n";
      return Promise.resolve(new Response(sse, { status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" } }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/tasks/confirm" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiCards.confirms.push(body);
      return Promise.resolve(json({ message: "模拟执行完成", verified: true }));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const fixtures = () => ({
  scope: { intent: "update_version_scope", requestId: "mock-scope", draft: {
    action: "update_version_scope", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionAction: "add", versionChangeReason: "",
    versionTaskIds: ["T1"], versionTaskTitles: ["支付回调重试"],
    versionTaskCandidates: [{ value: "T2", label: "对账导出" }], versionUnmatchedQueries: [] } },
  backfill: { intent: "backfill_version_demands", requestId: "mock-backfill", draft: {
    action: "backfill_version_demands", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", backfillTaskIds: ["T3", "T4"],
    backfillTaskTitles: ["退款对账", "账单导出"] } },
  release: { intent: "save_release_plan", requestId: "mock-release", draft: {
    action: "save_release_plan", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", releasePlanName: "1.0 生产发布", releasePlanStatus: "ready",
    releasePlanEnvironment: "production", releasePlanCoverage: "full",
    releasePlanPlannedAt: "2026-12-05T20:00", releasePlanOwnerUserId: "",
    ownerUserId: "U1", ownerName: "孔祥金", ownerOptions: [{ value: "U1", label: "孔祥金（admin）" }],
    releasePlanTargets: ["api"], releasePlanTaskIds: ["T1"], releasePlanTaskTitles: ["支付回调重试"],
    releasePlanNotes: "首发", releasePlanRisks: "回滚需切流", releasePlanReason: "",
    releasePlanUnmatchedQueries: [], releasePlanCandidates: [] } },
  releaseCompleted: { intent: "save_release_plan", requestId: "mock-release-done", draft: {
    action: "save_release_plan", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", releasePlanName: "1.0 生产发布", releasePlanStatus: "completed",
    releasePlanEnvironment: "production", releasePlanCoverage: "full",
    releasePlanPlannedAt: "2026-12-05T20:00", ownerUserId: "U1",
    ownerOptions: [{ value: "U1", label: "孔祥金（admin）" }],
    releasePlanTaskIds: ["T1"], releasePlanTaskTitles: ["支付回调重试"],
    releasePlanUnmatchedQueries: [], releasePlanCandidates: [] } },
  runCase: { intent: "run_test_case", requestId: "mock-run", draft: {
    action: "run_test_case", reqId: "P1", projectName: "支付平台", caseId: "C1",
    caseTitle: "支付回调幂等", caseCandidates: [], runStatus: "passed",
    runEnvironment: "Chrome 120", runNote: "首轮通过",
    runSteps: [{ action: "打开支付回调页", expected: "显示待支付订单" },
      { action: "重复发送回调", expected: "只入账一次" }] } },
  defect: { intent: "file_case_defect", requestId: "mock-defect", draft: {
    action: "file_case_defect", reqId: "P1", projectName: "支付平台", caseId: "C1",
    caseTitle: "支付回调幂等", caseCandidates: [], defectSeverity: "major",
    defectDescription: "回调重复入账", runEnvironment: "预发" } },
  batch: { intent: "batch_run_test_plan", requestId: "mock-batch", draft: {
    action: "batch_run_test_plan", reqId: "P1", projectName: "支付平台", planId: "TP1",
    planTitle: "1.0 回归", batchRunKey: "batch-mock", runStatus: "passed",
    runEnvironment: "回归环境", runNote: "全量回归" } },
  review: { intent: "review_test_cases", requestId: "mock-review", draft: {
    action: "review_test_cases", reqId: "P1", projectName: "支付平台",
    reviewCaseIds: ["C1", "C2"], reviewCaseTitles: ["支付回调幂等", "退款对账"],
    reviewMissingQueries: [], reviewDecision: "approve", reviewNote: "" } },
  milestone: { intent: "save_milestone", requestId: "mock-ms", draft: {
    action: "save_milestone", reqId: "P1", projectName: "支付平台", milestoneId: "",
    milestoneName: "1.0 封板", milestoneKind: "manual", milestoneTargetDate: "2026-12-10",
    milestoneTaskIds: [], milestoneTaskTitles: [], milestoneCandidates: [],
    ownerUserId: "", ownerOptions: [{ value: "U1", label: "孔祥金（admin）" }], note: "" } },
  category: { intent: "save_category", requestId: "mock-cat", draft: {
    action: "save_category", reqId: "P1", projectName: "支付平台", categoryAction: "save",
    categoryNameValue: "用户中心", categoryTargetId: "", categoryParentId: "",
    categoryTargetOptions: [{ value: "CAT1", label: "基础能力" }] } },
  grant: { intent: "grant_project_access", requestId: "mock-grant", draft: {
    action: "grant_project_access", reqId: "P1", projectName: "支付平台",
    ownerUserId: "", ownerOptions: [{ value: "U2", label: "李四（lisi）" }],
    grantAccess: "", grantProjectOptions: [{ value: "P1", label: "支付平台" }] } },
  doc: { intent: "create_doc", requestId: "mock-doc", draft: {
    action: "create_doc", reqId: "P1", projectName: "支付平台", title: "支付回调说明",
    docType: "technical", docVisibility: "team", docCategoryId: "",
    docCategoryOptions: [{ value: "CAT1", label: "基础能力" }],
    docMemberIds: [], docMemberOptions: [{ value: "U2", label: "李四（lisi）" }] } },
  caseGate: { intent: "create_test_case", requestId: "mock-case-gate",
    missing: [{ field: "reqId", label: "所属项目",
      options: [{ value: "P1", label: "支付平台" }] }], draft: {
      action: "create_test_case", reqId: "", projectName: "", title: "退款幂等校验",
      precondition: "", testData: "", priority: "", caseType: "", stage: "",
      caseModuleId: "", caseModuleName: "", caseModuleQuery: "", caseModuleOptions: [], steps: [] } },
  caseCreate: { intent: "create_test_case", requestId: "mock-case-create", draft: {
      action: "create_test_case", reqId: "P1", projectName: "支付平台", title: "退款幂等校验",
      precondition: "已登录且订单已支付", testData: "订单号 A1001", priority: "P1",
      caseType: "functional", stage: "regress", caseModuleId: "", caseModuleName: "",
      caseModuleQuery: "", caseModuleOptions: [{ value: "M1", label: "退款" }],
      steps: [{ action: "调用退款接口", expected: "退款成功且只入账一次" }] } },
  riskCreate: { intent: "save_risk", requestId: "mock-risk-create", draft: {
    action: "save_risk", reqId: "P1", projectName: "支付平台", riskId: "", riskQuery: "",
    riskTitle: "第三方支付渠道灰度延期", riskDescription: "渠道扩容未完成",
    riskProbability: "medium", riskImpact: "high", riskResponse: "提前锁定机器",
    riskReviewDate: "2026-12-08", riskStatus: "open", riskCurrentStatus: "",
    riskCloseNote: "", riskRevision: null, riskCandidates: [] } },
  riskClose: { intent: "save_risk", requestId: "mock-risk-close", draft: {
    action: "save_risk", reqId: "P1", projectName: "支付平台", riskId: "R1", riskQuery: "",
    riskTitle: "对账任务偶发超时", riskDescription: "", riskProbability: "low",
    riskImpact: "medium", riskResponse: "", riskReviewDate: "", riskStatus: "monitoring",
    riskCurrentStatus: "monitoring", riskCloseNote: "", riskRevision: 3, riskCandidates: [] } },
  versionStart: { intent: "version_action", requestId: "mock-vstart", draft: {
    action: "version_action", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionQuery: "", versionCandidates: [],
    versionCurrentStatus: "planned", lifecycleAction: "", versionLifecycleReason: "" } },
  versionClose: { intent: "version_action", requestId: "mock-vclose", draft: {
    action: "version_action", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionQuery: "", versionCandidates: [],
    versionCurrentStatus: "active", lifecycleAction: "close", versionLifecycleReason: "" } },
  branch: { intent: "set_branch_status", requestId: "mock-branch", draft: {
    action: "set_branch_status", reqId: "P1", projectName: "支付平台", branchId: "B1",
    branchQuery: "", branchTitle: "feature/login", branchCandidates: [],
    branchCurrentStatus: "dev", branchStatus: "testing", branchNote: "" } }
});

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9474);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ai-write-cards-"));
const chromeProc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (condition, message) => {
  if(condition) console.log("  PASS " + message);
  else { failed++; console.log("  FAIL " + message); }
};
let call, evaluate, waitFor, cdp;
const shot = async name => {
  await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(error){} }); return true; })()`);
  const screenshot = await call("Page.captureScreenshot", { format: "png" });
  const output = "/tmp/hg-ai-write-" + name + ".png";
  fs.writeFileSync(output, Buffer.from(screenshot.data, "base64"));
  console.log("  SHOT " + output);
};

try{
  let version = null;
  for(let i = 0; i < 60 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(error){ await sleep(250); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const domain of ["Page", "Runtime", "Network"]) await cdp.send(`${domain}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(error){}
  call = (method, params) => cdp.send(method, params, sessionId);
  evaluate = async expression => {
    const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if(result.exceptionDetails){
      throw new Error("执行失败：" + ((result.exceptionDetails.exception || {}).description || result.exceptionDetails.text));
    }
    return result.result ? result.result.value : undefined;
  };
  waitFor = async (expression, label, timeout = 20000) => {
    const deadline = Date.now() + timeout;
    let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expression); if(last) return last; }catch(error){ last = error.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const click = selector => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if(!el) return false; el.click(); return true; })()`);
  const setValue = (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return false;
    if(el.readOnly) el.readOnly = false;
    const proto = Object.getPrototypeOf(el);
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, ${JSON.stringify(value)});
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
  const selectIndex = (selector, index) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return false;
    el.selectedIndex = ${JSON.stringify(index)};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  const cardText = () => evaluate(`(document.querySelector(".ai-draft-card") || {}).innerText || ""`);
  const confirmText = () => evaluate(`(document.querySelector("[data-ai-confirm]") || {}).textContent || ""`);
  const confirmDisabled = () => evaluate(`!(document.querySelector("[data-ai-confirm]") || {}).disabled === false || !!(document.querySelector("[data-ai-confirm]") || {}).disabled`);
  const lastConfirm = () => evaluate(`window.__aiCards.confirms[window.__aiCards.confirms.length - 1] || null`);
  const sendDraft = async fixture => {
    await evaluate(`window.__aiCards.queue.push(${JSON.stringify(fixture)}); true`);
    await setValue("#aiInput", "请执行：" + fixture.draft.action);
    await evaluate(`document.getElementById("aiForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); true`);
    const selector = JSON.stringify(".ai-draft-card[data-ai-action-kind='" + fixture.draft.action + "']");
    await waitFor(`!!document.querySelector(${selector})`, "卡片 " + fixture.draft.action);
  };

  console.log("助手写操作卡片端到端验证（AI mock，不写业务数据）\n  地址：" + BASE);
  await call("Page.addScriptToEvaluateOnNewDocument", { source: AI_MOCK });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor(`document.readyState === "complete" && !!document.getElementById("loginForm")`, "登录页");
  await evaluate(`(() => {
    const set = (id, value) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await waitFor(`location.pathname.indexOf("/login") === -1 && document.body && document.body.dataset.view`, "登录完成", 15000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
  await waitFor(`!!document.getElementById("aiFab")`, "AI 悬浮入口");
  await click("#aiFab");
  await waitFor(`!document.getElementById("aiPanel").hidden`, "AI 面板打开");

  const F = fixtures();

  console.log("\n[1] 版本范围：加入 / 移出 / 候选与原因");
  await sendDraft(F.scope);
  assert((await cardText()).includes("待确认的版本范围调整"), "卡片标题为版本范围调整");
  assert((await confirmText()).includes("确认加入版本"), "默认为加入版本");
  assert((await cardText()).includes("支付回调重试"), "展示已解析工作项");
  await selectValue("[data-ai-version-action]", "remove");
  await waitFor(`(document.querySelector("[data-ai-confirm]") || {}).textContent.includes("确认移出版本")`, "切换为移出");
  await selectIndex("[data-ai-vs-task]", 0);
  await setValue("[data-ai-version-reason]", "需求延期到下一版");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 1`, "范围确认提交");
  let payload = await lastConfirm();
  assert(payload.versionId === "V1" && payload.versionAction === "remove", "确认载荷带版本与移出动作");
  assert(Array.isArray(payload.versionTaskIds) && payload.versionTaskIds.indexOf("T1") >= 0
    && payload.versionTaskIds.indexOf("T2") >= 0, "候选选择写入确认载荷");
  assert(payload.note === "需求延期到下一版", "调整原因写入载荷");

  console.log("\n[2] 需求补齐：默认全选、取消勾选生效");
  await sendDraft(F.backfill);
  assert((await cardText()).includes("待确认的需求补齐"), "卡片标题为需求补齐");
  assert((await cardText()).includes("退款对账") && (await cardText()).includes("账单导出"), "列出待补齐工作项");
  await evaluate(`(() => { const rows = document.querySelectorAll("[data-ai-backfill]");
    const el = rows[1]; el.checked = false;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 2`, "补齐确认提交");
  payload = await lastConfirm();
  assert(payload.backfillTaskIds.length === 1 && payload.backfillTaskIds[0] === "T3", "取消勾选的工作项不提交");

  console.log("\n[3] 发布计划：就绪必填、修改字段、已完成不可手工");
  await sendDraft(F.release);
  assert((await cardText()).includes("待确认的发布计划"), "卡片标题为发布计划");
  assert(await evaluate(`[...document.querySelectorAll("[data-ai-rp-status] option")].every(o => o.value !== "completed")`), "状态下拉不提供已完成");
  await setValue("[data-ai-rp-name]", "1.0 灰度发布");
  await selectValue("[data-ai-rp-status]", "draft");
  await selectValue("[data-ai-rp-env]", "staging");
  await selectValue("[data-ai-rp-coverage]", "partial");
  await setValue("[data-ai-rp-at]", "2026-12-06T09:30");
  await setValue("[data-ai-rp-notes]", "先灰度 10%");
  await setValue("[data-ai-rp-risks]", "灰度观察指标");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 3`, "发布计划确认提交");
  payload = await lastConfirm();
  assert(payload.title === "1.0 灰度发布" && payload.releasePlanStatus === "draft", "改过的名称与状态进入载荷");
  assert(payload.environment === "staging" && payload.coverage === "partial", "环境与覆盖率进入载荷");
  assert(payload.plannedAt === "2026-12-06T09:30", "计划发布时间进入载荷");
  assert(payload.notes === "先灰度 10%" && payload.risks === "灰度观察指标", "发布说明与风险进入载荷");
  assert(payload.plannedTaskIds.length === 1 && payload.plannedTaskIds[0] === "T1", "计划任务范围进入载荷");

  await sendDraft(F.releaseCompleted);
  assert((await cardText()).includes("不能手工设置"), "已完成被本地拦截并提示");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "已完成的确认按钮禁用");
  await selectValue("[data-ai-rp-status]", "draft");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "改为草稿后确认可用");
  await click("[data-ai-discard]");
  await waitFor(`!document.querySelector(".ai-draft-card")`, "放弃已完成草稿");

  console.log("\n[4] 测试执行：单条结果 / 转缺陷 / 批量执行");
  await sendDraft(F.runCase);
  assert((await cardText()).includes("待确认的执行结果"), "卡片标题为执行结果");
  assert((await cardText()).includes("逐步结果"), "有步骤的用例展示逐步结果");
  await selectValue("[data-ai-run-status]", "failed");
  await setValue("[data-ai-run-env]", "iOS 18");
  await setValue("[data-ai-run-note]", "验证失败：重复入账");
  await selectValue('[data-ai-step-status][data-ai-step-idx="1"]', "passed");
  await selectValue('[data-ai-step-status][data-ai-step-idx="2"]', "failed");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 4`, "执行结果确认提交");
  payload = await lastConfirm();
  assert(payload.caseId === "C1" && payload.runStatus === "failed", "用例与失败结果进入载荷");
  assert(payload.environment === "iOS 18" && payload.runNote === "验证失败：重复入账", "执行环境与备注进入载荷");
  assert((payload.stepResults || []).length === 2, "逐步结果进入载荷");
  assert(payload.stepResults[1].idx === 2 && payload.stepResults[1].status === "failed", "失败步骤下标与结果进入载荷");
  assert(payload.runStatus === "failed", "逐步结果推导出的总结果为失败");

  await sendDraft(F.defect);
  assert((await cardText()).includes("待确认的缺陷"), "卡片标题为缺陷");
  await setValue("[data-ai-defect-desc]", "重复回调导致两次入账");
  await selectValue("[data-ai-defect-sev]", "critical");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 5`, "缺陷确认提交");
  payload = await lastConfirm();
  assert(payload.caseId === "C1" && payload.severity === "critical", "缺陷严重度进入载荷");
  assert(payload.description === "重复回调导致两次入账", "缺陷描述进入载荷");

  await sendDraft(F.batch);
  assert((await cardText()).includes("待确认的批量执行"), "卡片标题为批量执行");
  await selectValue("[data-ai-run-status]", "blocked");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 6`, "批量执行确认提交");
  payload = await lastConfirm();
  assert(payload.planId === "TP1" && payload.runStatus === "blocked", "计划与阻塞结果进入载荷");
  assert(payload.batchRunKey === "batch-mock", "批量执行凭据进入载荷");

  console.log("\n[5] 用例评审：通过 / 驳回必填意见");
  await sendDraft(F.review);
  assert((await cardText()).includes("待确认的用例评审"), "卡片标题为用例评审");
  await selectValue("[data-ai-review-decision]", "reject");
  await waitFor(`!!document.querySelector("[data-ai-confirm]").disabled`, "驳回未填意见时禁用");
  await setValue("[data-ai-review-note]", "前置条件不完整");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写意见后可提交");
  assert((await confirmText()).includes("确认驳回"), "按钮文案切换为驳回");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 7`, "评审确认提交");
  payload = await lastConfirm();
  assert(payload.reviewDecision === "reject" && payload.note === "前置条件不完整", "结论与意见进入载荷");
  assert(payload.caseIds.length === 2, "批量用例 ID 进入载荷");

  console.log("\n[6] 项目治理：里程碑 / 分类 / 成员授权");
  await sendDraft(F.milestone);
  assert((await cardText()).includes("待确认的里程碑"), "卡片标题为里程碑");
  await setValue("[data-ai-ms-name]", "1.0 封板验收");
  await setValue("[data-ai-ms-date]", "2026-12-12");
  await selectValue("[data-ai-owner]", "U1");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 8`, "里程碑确认提交");
  payload = await lastConfirm();
  assert(payload.reqId === "P1" && payload.title === "1.0 封板验收", "里程碑名称进入载荷");
  assert(payload.targetDate === "2026-12-12" && payload.ownerUserId === "U1", "目标日期与负责人进入载荷");

  await sendDraft(F.category);
  assert((await cardText()).includes("待确认的分类"), "卡片标题为分类");
  await setValue("[data-ai-cat-name]", "交易核心");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 9`, "分类确认提交");
  payload = await lastConfirm();
  assert(payload.title === "交易核心" && payload.reqId === "P1", "分类名称进入载荷");

  await sendDraft(F.grant);
  assert((await cardText()).includes("待确认的项目授权"), "卡片标题为项目授权");
  await selectValue("[data-ai-owner]", "U2");
  await selectValue("[data-ai-grant-access]", "read");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 10`, "授权确认提交");
  payload = await lastConfirm();
  assert(payload.ownerUserId === "U2" && payload.grantAccess === "read", "成员与权限进入载荷");

  console.log("\n[7] 新建文档：类型 / 可见范围 / 指定成员");
  await sendDraft(F.doc);
  assert((await cardText()).includes("待确认的文档"), "卡片标题为文档");
  await selectValue("[data-ai-visibility]", "members");
  await waitFor(`!!document.querySelector('[data-ai-people-multi="doc-members"]')`, "切到指定成员后出现成员按钮");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选成员时禁用");
  await click('[data-ai-people-multi="doc-members"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "指定成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  assert((await evaluate(`(document.querySelector(".people-picker.is-multi [data-pp-count]") || {}).textContent`)) === "已选 1 人", "勾选后浮层计数为 1 人");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择成员后可提交");
  assert((await evaluate(`(document.querySelector('[data-ai-people-multi="doc-members"] .pf-name') || {}).textContent || ""`)).indexOf("李四") >= 0, "成员按钮回显所选姓名");
  await setValue("[data-ai-title]", "支付回调设计");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 11`, "文档确认提交");
  payload = await lastConfirm();
  assert(payload.visibility === "members" && payload.memberIds.length === 1, "可见范围与成员进入载荷");
  assert(payload.title === "支付回调设计" && payload.docType === "technical", "标题与文档类型进入载荷");
  await shot("doc-card");

  console.log("\n[8] 新建测试用例：项目必选 / 字段与步骤");
  await sendDraft(F.caseGate);
  assert((await cardText()).includes("待确认的测试用例"), "卡片标题为测试用例");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选项目时禁用");
  await click("[data-ai-discard]");
  await waitFor(`!document.querySelector(".ai-draft-card")`, "放弃未选项目的草稿");

  await sendDraft(F.caseCreate);
  await selectValue("[data-ai-case-priority]", "P0");
  await selectValue("[data-ai-case-module]", "M1");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 12`, "用例确认提交");
  payload = await lastConfirm();
  assert(payload.reqId === "P1" && payload.title === "退款幂等校验", "项目与标题进入载荷");
  assert(payload.priority === "P0" && payload.caseType === "functional" && payload.stage === "regress", "优先级/类型/阶段进入载荷");
  assert(payload.moduleId === "M1" && Array.isArray(payload.steps) && payload.steps.length === 1, "目录与步骤进入载荷");
  await shot("case-create-card");

  console.log("\n[9] 风险登记：新建 / 关闭必填说明 / 更新回填");
  await sendDraft(F.riskCreate);
  assert((await cardText()).includes("待确认的风险登记"), "卡片标题为风险登记");
  assert((await confirmText()).includes("确认登记风险"), "新建时按钮为登记");
  await setValue("[data-ai-risk-title]", "第三方支付渠道灰度延期（新增）");
  await selectValue("[data-ai-risk-prob]", "high");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 13`, "风险登记确认提交");
  payload = await lastConfirm();
  assert(payload.reqId === "P1" && payload.riskTitle === "第三方支付渠道灰度延期（新增）", "风险标题进入载荷");
  assert(payload.riskProbability === "high" && payload.riskImpact === "high" && payload.riskStatus === "open", "概率/影响/状态进入载荷");
  assert(payload.riskCloseNote === undefined, "未关闭时不带关闭说明");

  await sendDraft(F.riskClose);
  assert((await confirmText()).includes("确认更新风险"), "已有风险时按钮为更新");
  await selectValue("[data-ai-risk-status]", "closed");
  await waitFor(`!!document.querySelector("[data-ai-risk-close-note]")`, "关闭后出现关闭说明");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "关闭未写说明时禁用");
  await setValue("[data-ai-risk-close-note]", "渠道已扩容完成");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写关闭说明后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 14`, "风险关闭确认提交");
  payload = await lastConfirm();
  assert(payload.riskId === "R1" && payload.riskRevision === 3, "风险 ID 与版本号进入载荷");
  assert(payload.riskStatus === "closed" && payload.riskCloseNote === "渠道已扩容完成", "关闭状态与说明进入载荷");
  await shot("risk-card");

  console.log("\n[10] 版本状态流转：开始无需原因 / 关闭必填原因");
  await sendDraft(F.versionStart);
  assert((await cardText()).includes("待确认的版本状态流转"), "卡片标题为版本状态流转");
  assert((await cardText()).includes("计划中"), "展示版本当前状态");
  await selectValue("[data-ai-lifecycle-action]", "start");
  await waitFor(`(document.querySelector("[data-ai-confirm]") || {}).textContent.includes("确认开始")`, "按钮切换为确认开始");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 15`, "版本开始确认提交");
  payload = await lastConfirm();
  assert(payload.versionId === "V1" && payload.lifecycleAction === "start", "版本与开始动作进入载荷");
  assert(payload.versionLifecycleReason === undefined, "开始不需要原因");
  await waitFor(`!document.querySelector(".ai-draft-card")`, "版本卡片收起");

  await sendDraft(F.versionClose);
  assert(await evaluate(`!!document.querySelector("[data-ai-version-lifecycle-reason]")`), "关闭时出现原因输入");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "关闭未填原因时禁用");
  await setValue("[data-ai-version-lifecycle-reason]", "已合并到主线，提前收尾");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写关闭原因后可提交");
  await shot("version-action-card");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 16`, "版本关闭确认提交");
  payload = await lastConfirm();
  assert(payload.lifecycleAction === "close" && payload.versionLifecycleReason === "已合并到主线，提前收尾", "关闭动作与原因进入载荷");

  console.log("\n[11] 分支状态流转：目标状态与说明");
  await sendDraft(F.branch);
  assert((await cardText()).includes("待确认的分支状态流转"), "卡片标题为分支状态流转");
  assert((await cardText()).includes("开发中"), "展示分支当前状态");
  await selectValue("[data-ai-branch-status]", "merging");
  await setValue("[data-ai-branch-note]", "已合并到预发");
  await shot("branch-status-card");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 17`, "分支流转确认提交");
  payload = await lastConfirm();
  assert(payload.branchId === "B1" && payload.branchStatus === "merging", "分支与目标状态进入载荷");
  assert(payload.branchNote === "已合并到预发", "状态说明进入载荷");

  assert(cdp.exceptions.length === 0, "无未捕获页面异常" + (cdp.exceptions.length ? "：" + cdp.exceptions.join(" | ") : ""));
  console.log(failed ? `\n失败 ${failed} 项` : "\n全部通过");
} catch(error) {
  if(cdp.exceptions.length) console.error("页面异常：\n" + cdp.exceptions.join("\n"));
  try{
    console.error("当前 DOM：" + JSON.stringify(await evaluate(`(() => ({
      view: document.body && document.body.dataset.view,
      panel: document.getElementById("aiPanel") && document.getElementById("aiPanel").hidden,
      card: (document.querySelector(".ai-draft-card") || {}).innerText || "",
      confirms: window.__aiCards && window.__aiCards.confirms.length,
      queue: window.__aiCards && window.__aiCards.queue.length
    }))()`)));
  }catch(domError){ console.error("DOM 诊断失败：" + domError.message); }
  throw error;
} finally {
  try{ chromeProc.kill("SIGTERM"); }catch(error){}
  try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(error){}
}
process.exitCode = failed ? 1 : 0;
