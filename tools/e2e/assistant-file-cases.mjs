/* 助手对话上传文件转测试用例 E2E：文件选择/校验/移除 → 对话请求携带附件 base64 →
   case_draft 回答 → 确认台（项目选择/勾选/改名/取消/重开）→ /api/ai/testcases/apply。
   AI 对话与创建接口全部在页面内 mock，不消耗模型额度，也不写业务数据。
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
  window.__aiFiles = { queue: [], chats: [], applies: [], confirms: [] };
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
        aiSourceName: "团队 AI", canCreate: true, aiStatus: "团队 AI 已配置", suggestions: [],
        projects: [{ id: "P1", name: "支付平台" }, { id: "P2", name: "订单中心" }] }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/chat/stream" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiFiles.chats.push(body);
      const next = window.__aiFiles.queue.shift();
      const payload = next || { intent: "query", answer: "没有更多模拟草稿。" };
      const sse = "event: final\\ndata: " + JSON.stringify(payload) + "\\n\\n";
      return Promise.resolve(new Response(sse, { status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" } }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/tasks/confirm" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiFiles.confirms.push(body);
      return Promise.resolve(json({ message: "模拟执行完成", verified: true }));
    }
    if(u.pathname === "/hourglass/api/ai/testcases/apply" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiFiles.applies.push(body);
      const n = (body.cases || []).length;
      return Promise.resolve(json({ created: n, skipped: 0, failed: [] }));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const draftP1 = () => ({
  intent: "case_draft",
  answer: "已根据上传文件《ai用例.csv》整理出 2 条测试用例草稿，请打开确认台检查后创建到项目。",
  sourceLabel: "AI 归纳",
  caseDraft: {
    reqId: "P1",
    source: "file",
    sourceId: "",
    sourceTitle: "ai用例.csv",
    sourceChars: 180,
    truncated: false,
    cases: [
      { draftIndex: 0, title: "登录成功", precondition: "已注册账号", testData: "admin / admin123",
        priority: "P1", caseType: "functional", stage: "smoke", module: "登录",
        steps: [
          { action: "打开登录页", expected: "显示登录表单" },
          { action: "输入正确账号密码并提交", expected: "进入首页" }
        ], reason: "表格第 2 行" },
      { draftIndex: 1, title: "密码错误提示", precondition: "已注册账号", testData: "admin / wrong",
        priority: "P2", caseType: "functional", stage: "regress", module: "登录",
        steps: [{ action: "输入错误密码并提交", expected: "提示账号或密码错误" }],
        reason: "表格第 3 行" }
    ],
    usage: { model: "mock-model", promptTokens: 120, completionTokens: 80, totalTokens: 200,
      sourceLabel: "我的额度", jsonFallback: false }
  }
});

const draftTable = () => ({
  intent: "case_draft",
  answer: "已从「ai用例.csv」按表头导入 2 条测试用例草稿，准备创建到项目「支付平台」。",
  sourceLabel: "表格解析",
  caseDraft: {
    reqId: "P1",
    importMode: "table",
    source: "file",
    sourceId: "",
    sourceTitle: "ai用例.csv",
    sourceChars: 0,
    truncated: false,
    headerRow: 1,
    totalRows: 4,
    skippedRows: 2,
    ignoredColumns: ["测试结果", "缺陷ID", "Build版本", "测试人员", "测试日期", "备注", "额外列"],
    warnings: ["第 2 行没有标题，已跳过", "第 4 行没有步骤，已跳过", "分类为空", "缺少前置条件"],
    cases: [
      { draftIndex: 0, sourceRow: 2, title: "表格导入一", precondition: "已注册", testData: "",
        priority: "P1", caseType: "functional", stage: "smoke", module: "登录",
        steps: [{ action: "打开登录页", expected: "显示表单" }], reason: "表格第 2 行" },
      { draftIndex: 1, sourceRow: 3, title: "表格导入二", precondition: "", testData: "",
        priority: "P2", caseType: "api", stage: "regress", module: "登录",
        steps: [{ action: "调用接口", expected: "返回成功" }], reason: "表格第 3 行" }
    ]
  }
});

const draftNoProject = () => ({
  intent: "case_draft",
  answer: "文件内容较长，已整理出 1 条测试用例草稿。",
  sourceLabel: "AI 归纳",
  caseDraft: {
    reqId: "",
    source: "file",
    sourceId: "",
    sourceTitle: "大表格.csv",
    sourceChars: 30000,
    truncated: true,
    cases: [
      { draftIndex: 0, title: "导出订单明细", precondition: "", testData: "",
        priority: "P2", caseType: "api", stage: "regress", module: "订单",
        steps: [{ action: "调用导出接口", expected: "返回 CSV 文件" }], reason: "" }
    ],
    usage: { model: "mock-model", promptTokens: 900, completionTokens: 60, totalTokens: 960,
      sourceLabel: "团队 AI", jsonFallback: false }
  }
});

const fileDemand = () => ({
  intent: "create_demand",
  requestId: "mock-file-demand",
  answer: "已根据上传的文件整理出一条需求草稿，确认前不会写入。",
  draft: {
    action: "create_demand", reqId: "P1", projectName: "支付平台",
    title: "支持批量导入与导出", description: "来自上传文件：支持批量导入与导出。",
    itemKind: "新功能", source: "上传文件", priority: "P1", expectDate: "",
    acceptText: "可批量导入并导出", bindTask: false
  }
});

const fileDoc = () => ({
  intent: "create_doc",
  requestId: "mock-file-doc",
  answer: "已根据上传的文件整理出文档草稿，确认前不会写入。",
  draft: {
    action: "create_doc", reqId: "P1", projectName: "支付平台", title: "支付回调说明",
    docType: "technical", docVisibility: "team", docCategoryId: "",
    docCategoryOptions: [{ value: "CAT1", label: "基础能力" }],
    docMemberIds: [], docMemberOptions: [{ value: "U2", label: "李四（lisi）" }]
  }
});

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9486);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-file-cases-"));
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
  const output = "/tmp/hg-assistant-file-" + name + ".png";
  fs.writeFileSync(output, Buffer.from(screenshot.data, "base64"));
  console.log("  SHOT " + output);
};

const csvPath = path.join(os.tmpdir(), "hg-ai-case-" + process.pid + ".csv");
const csvText = "用例标题,前置条件,步骤,预期结果\n登录成功,已注册账号,输入正确账号密码并登录,进入首页\n密码错误提示,已注册账号,输入错误密码并提交,提示账号或密码错误\n";
fs.writeFileSync(csvPath, "\uFEFF" + csvText, "utf8");
const pdfPath = path.join(os.tmpdir(), "hg-ai-case-" + process.pid + ".pdf");
fs.writeFileSync(pdfPath, "%PDF-1.4\nmock\n", "utf8");
const mdPath = path.join(os.tmpdir(), "hg-ai-spec-" + process.pid + ".md");
const mdText = "# 支付回调说明\n1. 支持批量导入与导出\n2. 回调必须幂等\n";
fs.writeFileSync(mdPath, mdText, "utf8");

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
  for(const domain of ["Page", "Runtime", "Network", "DOM"]) await cdp.send(`${domain}.enable`, {}, sessionId);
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
  const attachFile = async filePath => {
    const doc = await call("DOM.getDocument", { depth: 1 });
    const node = await call("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#aiFile" });
    if(!node || !node.nodeId) throw new Error("找不到 #aiFile");
    await call("DOM.setFileInputFiles", { files: [filePath], nodeId: node.nodeId });
  };
  const attachChipText = () => evaluate(`[...document.querySelectorAll(".ai-attach-file")].map(el => el.innerText.replace(/\\s+/g, " ").trim()).join(" | ")`);
  const toastText = () => evaluate(`[...document.querySelectorAll(".toast, [class*=toast]")].map(el => el.innerText).join(" | ")`);
  const sendPrompt = async text => {
    if(text != null) await setValue("#aiInput", text);
    await evaluate(`document.getElementById("aiForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); true`);
  };
  const lastChat = () => evaluate(`window.__aiFiles.chats[window.__aiFiles.chats.length - 1] || null`);
  const lastApply = () => evaluate(`window.__aiFiles.applies[window.__aiFiles.applies.length - 1] || null`);
  const lastConfirm = () => evaluate(`window.__aiFiles.confirms[window.__aiFiles.confirms.length - 1] || null`);
  const cardText = () => evaluate(`(document.querySelector(".ai-draft-card") || {}).innerText || ""`);
  const dialogOpen = () => evaluate(`!!document.querySelector("#dlgAiCaseDraft.open")`);
  const dialogTitle = () => evaluate(`(document.querySelector("#aiCaseDraftTitle") || {}).textContent || ""`);
  const dialogMsg = () => evaluate(`(document.querySelector("#aiCaseDraftMsg") || {}).textContent || ""`);
  const applyBtn = () => evaluate(`(() => { const b = document.querySelector("[data-ai-case-apply]");
    return b ? { text: b.textContent, disabled: b.disabled } : null; })()`);

  console.log("助手上传文件转测试用例端到端验证（AI mock，不写业务数据）\n  地址：" + BASE);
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
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 0`, "初始无附件");

  console.log("\n[1] 文件选择：支持类型、拒绝不支持类型、可移除");
  await attachFile(pdfPath);
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("不支持的文件类型"))`, "不支持类型被拦截", 5000);
  assert(await evaluate(`document.querySelectorAll(".ai-attach-file").length === 0`), "不支持的 PDF 不会进入附件条");
  await attachFile(csvPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "CSV 进入待发附件");
  assert(/hg-ai-case-.*\.csv/.test(await attachChipText()) && /\d+(\.\d+)? ?(B|KB)/.test(await attachChipText()), "附件条显示文件名与大小");
  await click("[data-ai-file-remove]");
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 0`, "移除附件");
  await attachFile(csvPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "重新选择同一文件仍可加入");

  console.log("\n[2] 发送：默认提示语、附件 base64 随对话请求、用户气泡留痕");
  await evaluate(`window.__aiFiles.queue.push(${JSON.stringify(draftP1())}); true`);
  await sendPrompt("");
  await waitFor(`window.__aiFiles.chats.length === 1`, "对话请求到达");
  const chat1 = await lastChat();
  const lastMsg = chat1.messages[chat1.messages.length - 1];
  assert(chat1.messages.length === 1 && lastMsg.role === "user", "请求只带本轮用户消息");
  assert(String(lastMsg.content).indexOf("请阅读上传的文件") === 0 && String(lastMsg.content).includes(".csv"), "空输入自动补默认文件提示语");
  assert(Array.isArray(lastMsg.attachments) && lastMsg.attachments.length === 1, "请求携带 1 个文件附件");
  assert(lastMsg.attachments[0].name.includes("hg-ai-case-") && lastMsg.attachments[0].name.endsWith(".csv"), "附件带文件名");
  assert(typeof lastMsg.attachments[0].data === "string" && lastMsg.attachments[0].data.length > 20
    && !lastMsg.attachments[0].data.startsWith("data:"), "附件 data 为纯 base64（不含 data: 前缀）");
  assert(await evaluate(`(() => { try { const bin = atob(${JSON.stringify(lastMsg.attachments[0].data)}); const bytes = Uint8Array.from(bin, c => c.charCodeAt(0)); return new TextDecoder().decode(bytes).includes("登录成功"); } catch(e){ return false; } })()`), "base64 解码后与原始 CSV 内容一致");
  await waitFor(`document.querySelectorAll(".ai-msg-files .ai-msg-file").length === 1`, "用户气泡展示文件条");
  assert((await evaluate(`document.querySelector(".ai-msg-files").innerText`)).includes("hg-ai-case-"), "气泡文件条显示文件名");
  assert(await evaluate(`document.querySelectorAll(".ai-attach-file").length === 0`), "发送后待发附件清空");

  console.log("\n[3] 回答 case_draft：卡片与确认台自动打开，项目默认选中 P1，草稿可改可勾选");
  await waitFor(`!!document.querySelector(".ai-case-card [data-ai-case-open]")`, "回答里出现用例草稿卡片");
  await waitFor(`!!document.querySelector("#dlgAiCaseDraft.open") && !!document.querySelector("#aiCaseDraftList .aib[data-kind='case']")`, "确认台自动打开并渲染草稿");
  assert((await dialogTitle()).includes("AI 生成用例") && (await dialogTitle()).includes(".csv"), "确认台标题带文件名");
  assert((await dialogMsg()).includes("2 条测试用例草稿") && !(await dialogMsg()).includes("只读取了前"), "说明展示条数且未截断不提示截断");
  const proj1 = await evaluate(`(() => { const el = document.querySelector("[data-ai-case-proj]");
    return { value: el.value, options: [...el.options].map(o => o.value + ":" + o.textContent.trim()) }; })()`);
  assert(proj1.value === "P1", "草稿 reqId 对应项目自动选中");
  assert(proj1.options.length === 3 && proj1.options[1] === "P1:支付平台" && proj1.options[2] === "P2:订单中心", "项目下拉只含 bootstrap 下发的可写项目");
  assert(await evaluate(`document.querySelectorAll("#aiCaseDraftList .aib-item").length === 2`), "确认台列出 2 条草稿");
  assert((await applyBtn()).text === "创建选中 2 条用例" && (await applyBtn()).disabled === false, "默认全选可创建");
  assert((await evaluate(`document.querySelector("#aiCaseDraftUsage").textContent`)).includes("200 tokens") && (await evaluate(`document.querySelector("#aiCaseDraftUsage").textContent`)).includes("mock-model"), "展示用量信息");
  await shot("01-dialog-open");

  await evaluate(`(() => { const picks = document.querySelectorAll("#aiCaseDraftList input[data-pick]");
    const el = picks[1]; el.click(); return true; })()`);
  await waitFor(`(document.querySelector("[data-ai-case-apply]") || {}).textContent === "创建选中 1 条用例"`, "取消勾选后按钮计数");
  await evaluate(`(() => { const el = document.querySelectorAll("#aiCaseDraftList .aib-title")[0];
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
    setter.call(el, "登录成功（已改名）");
    el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await selectValue("[data-ai-case-proj]", "P2");
  await waitFor(`document.querySelector("[data-ai-case-proj]").value === "P2"`, "项目切换为 P2");

  console.log("\n[4] 创建：只提交勾选和改过的字段，成功后关闭确认台并回写记录");
  await click("[data-ai-case-apply]");
  await waitFor(`window.__aiFiles.applies.length === 1`, "apply 接口收到请求");
  const apply1 = await lastApply();
  assert(apply1.reqId === "P2" && apply1.demandId === null, "创建载荷带所选项目和空需求");
  assert(Array.isArray(apply1.cases) && apply1.cases.length === 1, "只提交勾选的 1 条用例");
  assert(apply1.cases[0].title === "登录成功（已改名）", "标题修改进入载荷");
  assert(apply1.cases[0].priority === "P1" && apply1.cases[0].caseType === "functional" && apply1.cases[0].stage === "smoke", "优先级/类型/阶段原样进入载荷");
  assert(apply1.cases[0].module === "登录" && apply1.cases[0].precondition === "已注册账号" && apply1.cases[0].testData === "admin / admin123", "分类/前置/测试数据进入载荷");
  assert(apply1.cases[0].steps.length === 2 && apply1.cases[0].steps[1].expected === "进入首页", "步骤进入载荷");
  assert(apply1.cases[0].draftIndex === 0 && apply1.cases[0].reason === "表格第 2 行", "保留草稿序号与依据");
  await waitFor(`!document.querySelector("#dlgAiCaseDraft.open")`, "创建成功后确认台关闭");
  await waitFor(`[...document.querySelectorAll("#aiMsgs .ai-msg.note")].some(el => el.textContent.includes("已创建 1 条用例"))`, "对话区回写创建结果");
  assert((await evaluate(`!!document.querySelector(".ai-case-card [data-ai-case-open]")`)), "草稿卡片仍可重新打开查看");

  console.log("\n[5] 多项目未定：自动打开时禁用创建，选项目后可取消、可重开");
  await attachFile(csvPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "再次附上 CSV");
  await evaluate(`window.__aiFiles.queue.push(${JSON.stringify(draftNoProject())}); true`);
  await sendPrompt("把上传的表格内容转成测试用例");
  await waitFor(`window.__aiFiles.chats.length === 2`, "第二次对话请求到达");
  const chat2 = await lastChat();
  assert(chat2.messages[chat2.messages.length - 1].content === "把上传的表格内容转成测试用例", "用户输入文本随请求发送");
  await waitFor(`!!document.querySelector("#dlgAiCaseDraft.open") && document.querySelector("#aiCaseDraftTitle").textContent.includes("大表格.csv")`, "第二份草稿打开确认台");
  assert((await dialogMsg()).includes("只读取了前 12000 字"), "truncated 草稿提示截断");
  assert((await evaluate(`document.querySelector("[data-ai-case-proj]").value`)) === "", "reqId 为空时不自动选项目");
  assert((await applyBtn()).disabled === true && (await applyBtn()).text === "创建选中 1 条用例", "未选项目时创建按钮禁用");
  const optCount = await evaluate(`document.querySelector("[data-ai-case-proj]").options.length`);
  assert(optCount === 3, "项目下拉仍列出全部可写项目");
  await selectValue("[data-ai-case-proj]", "P2");
  await waitFor(`!document.querySelector("[data-ai-case-apply]").disabled`, "选定项目后可创建");
  await click("[data-ai-case-cancel]");
  await waitFor(`!document.querySelector("#dlgAiCaseDraft.open")`, "取消关闭确认台");
  assert(await evaluate(`window.__aiFiles.applies.length === 1`), "取消不会触发创建请求");
  await evaluate(`(() => { const cards = document.querySelectorAll(".ai-case-card [data-ai-case-open]");
    cards[cards.length - 1].click(); return true; })()`);
  await waitFor(`!!document.querySelector("#dlgAiCaseDraft.open")`, "点草稿卡片可重新打开确认台");
  assert(await evaluate(`document.querySelectorAll("#aiCaseDraftList .aib-item").length === 1`), "重开后草稿条数保持");
  await click("[data-ai-case-close]");
  await waitFor(`!document.querySelector("#dlgAiCaseDraft.open")`, "关闭按钮关闭确认台");

  console.log("\n[6] 本机会话留存：只记文件名与大小，不存文件内容");
  const stored = await evaluate(`(() => {
    const keys = Object.keys(localStorage).filter(k => k.indexOf("hg.ai.sessions.v1:") === 0);
    let raw = "";
    keys.forEach(k => { raw += localStorage.getItem(k) || ""; });
    let hasFile = false;
    keys.forEach(k => {
      try{
        JSON.parse(localStorage.getItem(k) || "[]").forEach(s => {
          (s.messages || []).forEach(m => {
            (m.files || []).forEach(f => { if(String(f.name || "").includes("hg-ai-case-")) hasFile = true; });
          });
        });
      }catch(e){}
    });
    return { hasFile, hasBase64: raw.includes("55m75b2V5oiQ5Yqf"), hasDataKey: raw.includes("\\"attachments\\"") || raw.includes("\\"data\\":") };
  })()`);
  assert(stored.hasFile, "本机会话记录了文件名");
  assert(!stored.hasBase64 && !stored.hasDataKey, "本机会话不含文件 base64 与附件正文");

  console.log("\n[7] 上传文件生成需求：附件随请求发出，模型返回 create_demand 草稿卡并可确认");
  await attachFile(mdPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "附上 Markdown 文件");
  await evaluate(`window.__aiFiles.queue.push(${JSON.stringify(fileDemand())}); true`);
  await sendPrompt("根据上传的文件生成一条需求");
  await waitFor(`window.__aiFiles.chats.length === 3`, "第三次对话请求到达");
  const chat3 = await lastChat();
  const msg3 = chat3.messages[chat3.messages.length - 1];
  assert(msg3.content === "根据上传的文件生成一条需求", "文件生成需求的用户输入原样发送");
  assert(Array.isArray(msg3.attachments) && msg3.attachments.length === 1
    && msg3.attachments[0].name.endsWith(".md"), "需求请求携带 1 个 Markdown 附件");
  assert(await evaluate(`(() => { try { const bin = atob(${JSON.stringify(msg3.attachments[0].data)}); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))).includes("回调必须幂等"); } catch(e){ return false; } })()`), "Markdown 附件内容随请求发送");
  await waitFor(`!!document.querySelector(".ai-draft-card[data-ai-action-kind='create_demand']")`, "出现待确认的需求卡片");
  const demandCard = await cardText();
  assert(demandCard.includes("待确认的需求") && demandCard.includes("支持批量导入与导出"), "需求卡片展示提取出的标题");
  assert(demandCard.includes("来自上传文件"), "需求卡片展示提取出的说明");
  assert((await evaluate(`(document.querySelector("[data-ai-title]") || {}).value`)) === "支持批量导入与导出", "标题输入框回填草稿标题");
  assert((await evaluate(`(document.querySelector("[data-ai-req]") || {}).value`)) === "P1", "所属项目默认选中草稿项目");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiFiles.confirms.length === 1`, "需求确认提交");
  const demandConfirm = await lastConfirm();
  assert(demandConfirm.requestId === "mock-file-demand" && demandConfirm.reqId === "P1"
    && demandConfirm.title === "支持批量导入与导出" && demandConfirm.itemKind === "新功能",
    "需求确认载荷带草稿标识、项目、标题与类型");
  await waitFor(`!document.querySelector(".ai-draft-card")`, "确认后草稿卡片收起");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("需求已提交"))`, "提示需求已提交");
  await shot("03-file-demand");

  console.log("\n[8] 上传文件生成文档：模型返回 create_doc 草稿卡并可确认");
  await attachFile(mdPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "再次附上 Markdown 文件");
  await evaluate(`window.__aiFiles.queue.push(${JSON.stringify(fileDoc())}); true`);
  await sendPrompt("把上传的文件整理成一篇文档");
  await waitFor(`window.__aiFiles.chats.length === 4`, "第四次对话请求到达");
  const chat4 = await lastChat();
  const msg4 = chat4.messages[chat4.messages.length - 1];
  assert(Array.isArray(msg4.attachments) && msg4.attachments.length === 1
    && msg4.attachments[0].name.endsWith(".md"), "文档请求携带 1 个 Markdown 附件");
  await waitFor(`!!document.querySelector(".ai-draft-card[data-ai-action-kind='create_doc']")`, "出现待确认的文档卡片");
  const docCard = await cardText();
  assert(docCard.includes("待确认的文档") && docCard.includes("支付平台"), "文档卡片展示标题与所属项目");
  assert((await evaluate(`(document.querySelector("[data-ai-title]") || {}).value`)) === "支付回调说明", "文档标题输入框回填");
  assert((await evaluate(`(document.querySelector("[data-ai-doc-type]") || {}).value`)) === "technical", "文档类型回填技术方案");
  assert((await evaluate(`(document.querySelector("[data-ai-visibility]") || {}).value`)) === "team", "可见范围回填团队共享");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiFiles.confirms.length === 2`, "文档确认提交");
  const docConfirm = await lastConfirm();
  assert(docConfirm.requestId === "mock-file-doc" && docConfirm.reqId === "P1"
    && docConfirm.title === "支付回调说明" && docConfirm.docType === "technical"
    && docConfirm.visibility === "team", "文档确认载荷带草稿标识、项目、标题、类型与可见范围");
  await waitFor(`!document.querySelector(".ai-draft-card")`, "确认后文档草稿卡片收起");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已完成"))`, "提示文档操作已完成");
  await shot("04-file-doc");

  console.log("\n[9] 上传表格按表头解析：卡片/确认台展示表格统计与来源行，可直接确认创建");
  await attachFile(csvPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "再次附上 CSV 表格");
  await evaluate(`window.__aiFiles.queue.push(${JSON.stringify(draftTable())}); true`);
  await sendPrompt("把该表格里的用例导入到资金通");
  await waitFor(`window.__aiFiles.chats.length === 5`, "第五次对话请求到达");
  await waitFor(`!!document.querySelector("#dlgAiCaseDraft.open") && document.querySelector("#aiCaseDraftTitle").textContent.includes("表格导入用例")`, "表格草稿打开确认台");
  const lastCaseCard = await evaluate(`(() => { const cards = document.querySelectorAll(".ai-case-card"); return cards.length ? cards[cards.length - 1].innerText : ""; })()`);
  assert(lastCaseCard.includes("表格导入") && lastCaseCard.includes("ai用例.csv") && lastCaseCard.includes("2 条测试用例草稿"), "草稿卡片标明表格导入与条数");
  assert((await dialogTitle()) === "表格导入用例 · ai用例.csv", "确认台标题为表格导入用例");
  const tmsg = await dialogMsg();
  assert(tmsg.includes("按表头解析出 2 条测试用例草稿") && tmsg.includes("数据行 4 行") && tmsg.includes("表头在第 1 行") && tmsg.includes("跳过 2 行"), "说明展示条数/数据行/表头行/跳过行");
  assert(tmsg.includes("未导入的列：测试结果、缺陷ID、Build版本、测试人员、测试日期、备注 等 7 列"), "说明列出未导入列并截断计数");
  assert(tmsg.includes("提示：") && tmsg.includes("等 4 条"), "说明带解析提示并截断条数");
  assert(!(await evaluate(`document.querySelector("#aiCaseDraftUsage").textContent`)).includes("tokens"), "表格解析不展示模型用量");
  assert((await evaluate(`document.querySelector("#aiCaseDraftList .aib-tag.src").textContent`)).trim() === "第 2 行", "草稿卡片显示来源行号");
  assert((await applyBtn()).text === "创建选中 2 条用例" && (await applyBtn()).disabled === false, "表格模式默认全选可创建");
  await shot("05-table-dialog");
  await click("[data-ai-case-apply]");
  await waitFor(`window.__aiFiles.applies.length === 2`, "表格草稿提交 apply");
  const applyTable = await lastApply();
  assert(applyTable.reqId === "P1" && applyTable.cases.length === 2, "创建载荷带默认项目与 2 条草稿");
  assert(applyTable.cases[1].caseType === "api" && applyTable.cases[1].steps[0].action === "调用接口", "草稿字段进入载荷");
  await waitFor(`!document.querySelector("#dlgAiCaseDraft.open")`, "表格草稿创建后关闭确认台");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已创建 2 条用例"))`, "提示已创建 2 条用例");

  await shot("02-final");
  assert(cdp.exceptions.length === 0, "无未捕获页面异常" + (cdp.exceptions.length ? "：" + cdp.exceptions.join(" | ") : ""));
  console.log(failed ? `\n失败 ${failed} 项` : "\n全部通过");
} catch(error) {
  if(cdp && cdp.exceptions.length) console.error("页面异常：\n" + cdp.exceptions.join("\n"));
  try{
    console.error("当前 DOM：" + JSON.stringify(await evaluate(`(() => ({
      view: document.body && document.body.dataset.view,
      panel: document.getElementById("aiPanel") && document.getElementById("aiPanel").hidden,
      dialog: !!document.querySelector("#dlgAiCaseDraft.open"),
      chips: [...document.querySelectorAll(".ai-attach-file")].map(el => el.innerText),
      chats: window.__aiFiles && window.__aiFiles.chats.length,
      applies: window.__aiFiles && window.__aiFiles.applies.length,
      queue: window.__aiFiles && window.__aiFiles.queue.length
    }))()`)));
  }catch(domError){ console.error("DOM 诊断失败：" + domError.message); }
  throw error;
} finally {
  try{ chromeProc.kill("SIGTERM"); }catch(error){}
  try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(error){}
  try{ fs.rmSync(csvPath, { force: true }); }catch(error){}
  try{ fs.rmSync(pdfPath, { force: true }); }catch(error){}
  try{ fs.rmSync(mdPath, { force: true }); }catch(error){}
}
process.exitCode = failed ? 1 : 0;
