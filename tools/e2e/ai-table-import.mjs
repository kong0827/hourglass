/* 表格语义导入缺陷/需求/文档 E2E（AI 与 apply 接口页面内 mock，不写业务数据）：
   多次追问（目标 → 项目）快捷选项与 pendingImportId 续接 → 导入草稿卡片 →
   确认台（分页/编辑/详情/批量设置/跨页勾选/只读项目回退）→ 分批 50 条创建 →
   需求与文档两种目标的字段编辑与创建。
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
  window.__aiImport = { queue: [], chats: [], applies: [], applyDelay: 0 };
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
      window.__aiImport.chats.push(body);
      const next = window.__aiImport.queue.shift();
      const payload = next || { intent: "query", answer: "没有更多模拟草稿。" };
      const sse = "event: final\\ndata: " + JSON.stringify(payload) + "\\n\\n";
      return Promise.resolve(new Response(sse, { status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" } }));
    }
    if(u.pathname === "/hourglass/api/ai/table-import/apply" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiImport.applies.push(body);
      const n = (body.items || []).length;
      const respond = () => json({ created: n, skipped: 0, failed: [] });
      const d = window.__aiImport.applyDelay || 0;
      if(d > 0) return new Promise(resolve => setTimeout(() => resolve(respond()), d));
      return Promise.resolve(respond());
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const clarifyTarget = fileName => ({
  intent: "clarify",
  pendingImportId: "pend-1",
  sourceLabel: "表格语义解析",
  question: "这张表要导入成什么？",
  answer: "已读取「" + fileName + "」，识别到的列有：问题标题、现象描述、严重程度、优先级、发现环境、复现步骤 等，还不能确定要导入成哪类对象。请选一个目标；确认前不会写入任何数据。",
  missing: [{
    field: "importTarget", label: "导入目标",
    hint: "还没确定要导入成什么；请选择目标，或直接回复「转成缺陷」「导入成需求」「整理成文档」",
    options: [
      { value: "转成缺陷", label: "缺陷", recommended: true, hint: "问题/缺陷记录：严重度、发现环境、复现步骤" },
      { value: "转成需求", label: "需求", recommended: false, hint: "需求池条目：需求类型、来源、验收标准" },
      { value: "整理成文档", label: "文档", recommended: false, hint: "文档库正文：标题、正文、文档分类" },
      { value: "转成测试用例", label: "测试用例", recommended: false, hint: "测试用例草稿：前置条件、步骤、预期结果" }
    ]
  }]
});

const clarifyProject = () => ({
  intent: "clarify",
  pendingImportId: "pend-2",
  sourceLabel: "表格语义解析",
  question: "要导入到哪个项目？",
  answer: "「缺陷登记_外部.csv」已按「缺陷」识别，还需要确认创建到哪个项目。请选择或直接回复项目名称；确认前不会写入任何数据。",
  missing: [{
    field: "project", label: "所属项目",
    hint: "表格要导入到哪个项目？请回复项目名称，或先到对应页面选中项目后再上传",
    options: [
      { value: "支付平台", label: "支付平台", recommended: false },
      { value: "订单中心", label: "订单中心", recommended: false }
    ]
  }]
});

const defectItems = () => {
  const out = [];
  const pri = ["P0", "P1", "P2", "P3"];
  const sev = ["blocker", "critical", "major", "minor"];
  for(let i = 0; i < 65; i++){
    out.push({
      draftIndex: i, sourceRow: i + 3,
      title: "缺陷 " + (i + 1), description: "现象 " + (i + 1),
      priority: pri[i % 4], severity: sev[i % 4],
      environment: "测试环境", reproduceSteps: "1. 复现 " + (i + 1),
      owner: "王五", dueDate: "2026-12-31", module: "订单",
      itemKind: "", source: "", expectDate: "", acceptText: "", docType: "", content: ""
    });
  }
  return out;
};

const defectDraft = () => ({
  intent: "import_draft",
  sourceLabel: "表格语义解析",
  answer: "已从「缺陷登记_外部.csv」按表头语义识别出 65 条缺陷草稿，准备创建到项目「订单中心」。草稿还没有写入，请在下方确认台逐条勾选、修改或批量调整后点「创建缺陷」。已跳过 1 行。未映射的列不导入：编号、备注、处理结果。",
  importDraft: {
    reqId: "P2", reqName: "订单中心", target: "defect", fileName: "缺陷登记_外部.csv",
    headerRow: 2,
    headers: ["编号", "问题标题", "现象描述", "严重程度", "优先级", "发现环境", "复现步骤", "模块", "处理人", "计划完成", "备注", "处理结果"],
    mapping: {
      title: "问题标题", description: "现象描述", severity: "严重程度", priority: "优先级",
      environment: "发现环境", reproduceSteps: "复现步骤", module: "模块", owner: "处理人", dueDate: "计划完成"
    },
    totalRows: 66, skippedRows: 1, truncated: false,
    ignoredColumns: ["编号", "备注", "处理结果"],
    warnings: ["没有「版本」列，默认留空", "第 5 行没有标题，已跳过"],
    items: defectItems()
  }
});

const demandDraft = () => ({
  intent: "import_draft",
  sourceLabel: "表格语义解析",
  answer: "已从「需求清单.xlsx」按表头语义识别出 3 条需求草稿，准备创建到项目「支付平台」。",
  importDraft: {
    reqId: "P1", reqName: "支付平台", target: "demand", fileName: "需求清单.xlsx",
    headerRow: 1,
    headers: ["需求名称", "需求描述", "优先级", "需求类型", "模块", "来源", "期望日期", "验收标准"],
    mapping: {
      title: "需求名称", description: "需求描述", priority: "优先级", itemKind: "需求类型",
      module: "模块", source: "来源", expectDate: "期望日期", acceptText: "验收标准"
    },
    totalRows: 3, skippedRows: 0, truncated: false, ignoredColumns: [], warnings: [],
    items: [
      { draftIndex: 0, sourceRow: 2, title: "支持批量导出", description: "导出订单列表", priority: "P1",
        itemKind: "新功能", module: "订单", source: "客户反馈", expectDate: "2027-01-15",
        acceptText: "可批量导出 CSV", severity: "", environment: "", reproduceSteps: "", owner: "", dueDate: "", docType: "", content: "" },
      { draftIndex: 1, sourceRow: 3, title: "优化筛选体验", description: "筛选条记住上次条件", priority: "P2",
        itemKind: "体验优化", module: "公共", source: "内部规划", expectDate: "2027-02-01",
        acceptText: "刷新后条件仍在", severity: "", environment: "", reproduceSteps: "", owner: "", dueDate: "", docType: "", content: "" },
      { draftIndex: 2, sourceRow: 4, title: "修复金额展示", description: "千分位缺失", priority: "P3",
        itemKind: "缺陷", module: "支付", source: "线上反馈", expectDate: "", acceptText: "",
        severity: "", environment: "", reproduceSteps: "", owner: "", dueDate: "", docType: "", content: "" }
    ]
  }
});

const docDraft = () => ({
  intent: "import_draft",
  sourceLabel: "表格语义解析",
  answer: "已从「接口变更说明.csv」按表头语义识别出 2 条文档草稿，准备创建到项目「只读文档项目」。",
  importDraft: {
    reqId: "P9", reqName: "只读文档项目", target: "doc", fileName: "接口变更说明.csv",
    headerRow: 1,
    headers: ["文档标题", "正文", "文档分类", "负责人"],
    mapping: { title: "文档标题", content: "正文", docType: "文档分类", owner: "负责人" },
    totalRows: 2, skippedRows: 0, truncated: false, ignoredColumns: [], warnings: [],
    items: [
      { draftIndex: 0, sourceRow: 2, title: "支付回调变更", content: "# 变更\n- 回调增加签名",
        docType: "requirement", owner: "王五", priority: "", severity: "", environment: "",
        reproduceSteps: "", dueDate: "", module: "", itemKind: "", source: "", expectDate: "", acceptText: "", description: "" },
      { draftIndex: 1, sourceRow: 3, title: "对账接口说明", content: "## 对账\n每日 02:00 生成",
        docType: "technical", owner: "李四", priority: "", severity: "", environment: "",
        reproduceSteps: "", dueDate: "", module: "", itemKind: "", source: "", expectDate: "", acceptText: "", description: "" }
    ]
  }
});

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9491);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ai-table-import-"));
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
  const output = "/tmp/hg-ai-import-" + name + ".png";
  fs.writeFileSync(output, Buffer.from(screenshot.data, "base64"));
  console.log("  SHOT " + output);
};

const csvPath = path.join(os.tmpdir(), "缺陷登记_外部-" + process.pid + ".csv");
const csvText = "编号,问题标题,现象描述,严重程度,优先级,发现环境,复现步骤,模块,处理人,计划完成,备注,处理结果\n"
  + "1,登录后偶发白屏,点击登录后白屏,严重,P0,测试环境,1. 打开登录页,登录,王五,2026-12-31,无,待确认\n";
fs.writeFileSync(csvPath, "\uFEFF" + csvText, "utf8");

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
  const setElValue = (selector, value) => evaluate(`(() => {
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
  const selectElValue = (selector, value) => evaluate(`(() => {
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
  const sendPrompt = async text => {
    if(text != null) await setElValue("#aiInput", text);
    await evaluate(`document.getElementById("aiForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); true`);
  };
  const lastChat = () => evaluate(`window.__aiImport.chats[window.__aiImport.chats.length - 1] || null`);
  const queueResponse = payload => evaluate(`window.__aiImport.queue.push(${JSON.stringify(payload)}); true`);
  const dialogOpen = () => evaluate(`!!document.querySelector("#dlgAiImportDraft.open")`);
  const dialogTitle = () => evaluate(`(document.querySelector("#aiImportDraftTitle") || {}).textContent || ""`);
  const dialogMsg = () => evaluate(`(document.querySelector("#aiImportDraftMsg") || {}).textContent || ""`);
  const dialogInfo = () => evaluate(`(document.querySelector("#aiImportDraftInfo") || {}).innerText || ""`);
  const applyBtn = () => evaluate(`(() => { const b = document.querySelector("[data-ai-import-apply]");
    return b ? { text: b.textContent, disabled: b.disabled } : null; })()`);
  const projSelect = () => evaluate(`(() => { const el = document.querySelector("[data-ai-import-proj]");
    return el ? { value: el.value, options: [...el.options].map(o => o.value + ":" + o.textContent.trim()) } : null; })()`);
  const clickOpt = text => evaluate(`(() => {
    const b = [...document.querySelectorAll("[data-ai-import-opt]")].find(x => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled);
    if(!b) return false; b.click(); return true;
  })()`);

  console.log("表格语义导入（缺陷/需求/文档）端到端验证（mock AI 与 apply，不写业务数据）\n  地址：" + BASE);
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

  console.log("\n[1] 多轮确认：表头语义不明 → 选导入目标（推荐高亮）→ 令牌续接 → 选项目");
  await attachFile(csvPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "外部表格进入待发附件");
  await queueResponse(clarifyTarget("缺陷登记_外部.csv"));
  await sendPrompt("把这个表导入一下");
  await waitFor(`window.__aiImport.chats.length === 1`, "第一轮对话到达");
  const chat1 = await lastChat();
  assert(chat1.pendingImportId == null, "首轮不携带旧的待确认令牌");
  await waitFor(`document.querySelectorAll(".ai-opts [data-ai-import-opt]").length === 4`, "渲染 4 个导入目标选项");
  const optInfo = await evaluate(`[...document.querySelectorAll(".ai-opts [data-ai-import-opt]")].map(b => b.textContent.trim() + "|" + (b.classList.contains("rec") ? "rec" : "") + "|" + b.title)`);
  assert(optInfo[0].startsWith("缺陷|rec|") && optInfo[1].startsWith("需求||") && optInfo[2].startsWith("文档||") && optInfo[3].startsWith("测试用例||"), "选项文案/推荐态/提示与 missing.options 一致");
  assert(await evaluate(`[...document.querySelectorAll("#aiMsgs .ai-msg.note")].some(el => el.textContent.includes("这张表要导入成什么？"))`), "追问问题展示在对话区");
  await shot("01-clarify-target");

  await queueResponse(clarifyProject());
  assert(await clickOpt("缺陷"), "点击「缺陷」快捷选项");
  await waitFor(`window.__aiImport.chats.length === 2`, "第二轮对话到达");
  const chat2 = await lastChat();
  assert(chat2.pendingImportId === "pend-1", "第二轮请求携带首轮 pendingImportId");
  assert(String(chat2.messages[chat2.messages.length - 1].content).includes("转成缺陷"), "快捷选项内容作为回复发送");
  assert(await evaluate(`[...document.querySelectorAll(".ai-opts [data-ai-import-opt]")].slice(0, 4).every(b => b.disabled)`), "旧选项在下一轮置灰");
  await waitFor(`document.querySelectorAll(".ai-opts [data-ai-import-opt]:not([disabled])").length === 2`, "渲染 2 个项目选项");
  assert((await evaluate(`[...document.querySelectorAll(".ai-opts [data-ai-import-opt]:not([disabled])")].map(b => b.textContent.trim())`)).join(",") === "支付平台,订单中心", "项目选项来自服务端项目名");

  await queueResponse(defectDraft());
  assert(await clickOpt("订单中心"), "点击「订单中心」快捷选项");
  await waitFor(`window.__aiImport.chats.length === 3`, "第三轮对话到达");
  const chat3 = await lastChat();
  assert(chat3.pendingImportId === "pend-2", "第三轮请求携带第二轮 pendingImportId");
  assert(String(chat3.messages[chat3.messages.length - 1].content).includes("订单中心"), "项目选项内容作为回复发送");
  assert(await evaluate(`document.querySelectorAll(".ai-opts [data-ai-import-opt]:not([disabled])").length === 0`), "项目选项在下一轮置灰");
  await shot("02-clarify-project");

  console.log("\n[2] 缺陷确认台：卡片自动打开、说明与列映射、分页 20 条、字段与详情");
  await waitFor(`!!document.querySelector(".ai-case-card [data-ai-import-open]")`, "回答里出现导入草稿卡片");
  await waitFor(`!!document.querySelector("#dlgAiImportDraft.open") && !!document.querySelector("#aiImportDraftList .aib-import")`, "确认台自动打开");
  const cardText = await evaluate(`(() => { const cards = document.querySelectorAll(".ai-case-card"); return cards[cards.length - 1].innerText; })()`);
  assert(cardText.includes("表格导入") && cardText.includes("缺陷登记_外部.csv") && cardText.includes("65 条缺陷草稿"), "草稿卡片标明表格导入/文件名/条数");
  assert((await dialogTitle()) === "导入缺陷 · 缺陷登记_外部.csv", "确认台标题为导入缺陷");
  const dmsg = await dialogMsg();
  assert(dmsg.includes("65 条缺陷草稿") && dmsg.includes("订单中心") && dmsg.includes("数据行 66 行") && dmsg.includes("表头在第 2 行") && dmsg.includes("跳过 1 行"), "说明展示条数/项目/数据行/表头行/跳过行");
  assert(dmsg.includes("未导入的列：编号、备注、处理结果"), "说明列出未导入列");
  const dinfo = await dialogInfo();
  assert(dinfo.includes("列映射") && dinfo.includes("标题 ← 问题标题") && dinfo.includes("负责人 ← 处理人"), "信息区展示列映射");
  assert(dinfo.includes("解析提示") && dinfo.includes("第 5 行没有标题，已跳过"), "信息区展示解析提示");
  const pj = await projSelect();
  assert(pj.value === "P2" && pj.options.length === 3 && pj.options[2] === "P2:订单中心", "项目默认选中服务端解析的 P2");
  assert(await evaluate(`document.querySelectorAll("#aiImportDraftList .aib-item").length === 20`), "第一页渲染 20 条");
  assert((await evaluate(`document.querySelector("#aiImportDraftList .aib-page-info").textContent`)) === "第 1–20 条 / 共 65 条 · 1/4 页", "分页信息正确");
  assert((await evaluate(`document.querySelector("#aiImportDraftList .aib-count").textContent`)).includes("65"), "默认全选 65 条");
  assert((await applyBtn()).text === "创建选中 65 条缺陷" && (await applyBtn()).disabled === false, "默认全选可创建");
  assert((await evaluate(`document.querySelector("#aiImportDraftList .aib-item .aib-tag.src").textContent`)).trim() === "第 3 行", "草稿显示来源行号");
  const firstMeta = await evaluate(`(() => { const it = document.querySelector("#aiImportDraftList .aib-item");
    return { pri: it.querySelector("[data-field=priority]").value, sev: it.querySelector("[data-field=severity]").value,
      owner: it.querySelector("[data-field=owner]").value, due: it.querySelector("[data-field=dueDate]").value }; })()`);
  assert(firstMeta.pri === "P0" && firstMeta.sev === "blocker" && firstMeta.owner === "王五" && firstMeta.due === "2026-12-31", "草稿元字段（优先级/严重度/负责人/截止日期）正确");
  await shot("03-defect-dialog");

  console.log("\n[3] 缺陷确认台：详情编辑、勾选、批量设置、跨页生效");
  await click("#aiImportDraftList .aib-item [data-imp=toggle]");
  await waitFor(`!!document.querySelector("#aiImportDraftList .aib-detail")`, "展开详情");
  const detail = await evaluate(`(() => { const d = document.querySelector("#aiImportDraftList .aib-detail");
    return { module: d.querySelector("[data-field=module]").value, env: d.querySelector("[data-field=environment]").value,
      steps: d.querySelector("[data-field=reproduceSteps]").value, desc: d.querySelector("[data-field=description]").value }; })()`);
  assert(detail.module === "订单" && detail.env === "测试环境" && detail.steps === "1. 复现 1" && detail.desc === "现象 1", "详情字段（模块/环境/复现步骤/描述）正确");
  await setElValue("#aiImportDraftList .aib-item .aib-title", "缺陷 1（外部导入）");
  await setElValue("#aiImportDraftList .aib-detail [data-field=description]", "现象 1（已补充）");
  assert(await evaluate(`document.querySelector("#aiImportDraftList .aib-item").classList.contains("has-chg")`), "编辑后卡片标记已调整");
  await shot("04-defect-detail");
  await evaluate(`document.querySelector("#aiImportDraftList .aib-item input[data-imp=pick]").click()`);
  await waitFor(`(document.querySelector("[data-ai-import-apply]") || {}).textContent === "创建选中 64 条缺陷"`, "取消勾选后按钮计数 64");
  await evaluate(`document.querySelector("#aiImportDraftList .aib-item input[data-imp=pick]").click()`);
  await waitFor(`(document.querySelector("[data-ai-import-apply]") || {}).textContent === "创建选中 65 条缺陷"`, "重新勾选后恢复 65");

  await click("#aiImportDraftList [data-imp=batch-open]");
  await waitFor(`!!document.querySelector("#aiImportDraftList .aib-batch-pop")`, "打开批量设置");
  await setElValue("#aiImportDraftList [data-bp=priority]", "P1");
  await setElValue("#aiImportDraftList [data-bp=severity]", "critical");
  await setElValue("#aiImportDraftList [data-bp=owner]", "李四");
  await setElValue("#aiImportDraftList [data-bp=module]", "导入模块");
  await click("#aiImportDraftList [data-imp=batch-apply]");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已批量调整 65 条"))`, "批量调整提示 65 条", 5000);
  const afterBatch = await evaluate(`(() => { const it = document.querySelector("#aiImportDraftList .aib-item");
    return { title: it.querySelector(".aib-title").value, pri: it.querySelector("[data-field=priority]").value,
      sev: it.querySelector("[data-field=severity]").value, owner: it.querySelector("[data-field=owner]").value }; })()`);
  assert(afterBatch.title === "缺陷 1（外部导入）", "批量设置不改动已改标题");
  assert(afterBatch.pri === "P1" && afterBatch.sev === "critical" && afterBatch.owner === "李四", "批量设置覆盖选中条目的优先级/严重度/负责人");
  await setElValue("#aiImportDraftList .aib-item [data-field=priority]", "P0");
  await waitFor(`document.querySelector("#aiImportDraftList .aib-item [data-field=priority]").value === "P0"`, "首条优先级单独改为 P0");

  for(let i = 0; i < 3; i++) await click("#aiImportDraftList [data-imp=page-next]");
  await waitFor(`document.querySelector("#aiImportDraftList .aib-page-info").textContent === "第 61–65 条 / 共 65 条 · 4/4 页"`, "翻到第 4 页");
  assert(await evaluate(`document.querySelectorAll("#aiImportDraftList .aib-item").length === 5`), "第 4 页 5 条");
  const lastItem = await evaluate(`(() => { const items = document.querySelectorAll("#aiImportDraftList .aib-item");
    const it = items[items.length - 1];
    return { title: it.querySelector(".aib-title").value, pri: it.querySelector("[data-field=priority]").value,
      sev: it.querySelector("[data-field=severity]").value, owner: it.querySelector("[data-field=owner]").value }; })()`);
  assert(lastItem.title === "缺陷 65" && lastItem.pri === "P1" && lastItem.sev === "critical" && lastItem.owner === "李四", "跨页条目也应用批量设置");
  await shot("05-defect-page4");
  await evaluate(`(() => { const items = document.querySelectorAll("#aiImportDraftList .aib-item");
    items[items.length - 1].querySelector("input[data-imp=pick]").click(); return true; })()`);
  await waitFor(`(document.querySelector("[data-ai-import-apply]") || {}).textContent === "创建选中 64 条缺陷"`, "取消第 65 条后为 64 条");
  for(let i = 0; i < 3; i++) await click("#aiImportDraftList [data-imp=page-prev]");
  await waitFor(`document.querySelector("#aiImportDraftList .aib-page-info").textContent === "第 1–20 条 / 共 65 条 · 1/4 页"`, "翻回第 1 页");
  assert((await applyBtn()).text === "创建选中 64 条缺陷", "跨页勾选结果保持");

  console.log("\n[4] 缺陷创建：分批 50+14、进度提示、编辑与批量值进入载荷、关闭后回写");
  await evaluate(`window.__aiImport.applyDelay = 180; true`);
  await click("[data-ai-import-apply]");
  await waitFor(`!!document.querySelector("[data-ai-import-apply]") && document.querySelector("[data-ai-import-apply]").textContent.includes("创建中 50/64")`, "显示分批进度 50/64", 5000);
  await waitFor(`!document.querySelector("#dlgAiImportDraft.open")`, "创建完成后确认台关闭", 10000);
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已创建 64 条缺陷"))`, "提示已创建 64 条缺陷", 5000);
  const applies1 = await evaluate(`window.__aiImport.applies`);
  assert(applies1.length === 2, "64 条按 50+14 分两批提交");
  assert(applies1.every(a => a.reqId === "P2" && a.target === "defect"), "两批均带项目 P2 与目标 defect");
  assert(applies1[0].items.length === 50 && applies1[1].items.length === 14, "两批条数分别为 50 与 14");
  const a0 = applies1[0].items[0];
  assert(a0.title === "缺陷 1（外部导入）" && a0.priority === "P0", "首条保留单独修改的标题与优先级");
  assert(a0.description === "现象 1（已补充）" && a0.module === "导入模块" && a0.severity === "critical" && a0.owner === "李四", "首条合并了详情编辑与批量设置");
  assert(a0.draftIndex === 0 && a0.environment === "测试环境" && a0.reproduceSteps === "1. 复现 1" && a0.dueDate === "2026-12-31", "首条未改动字段原样提交");
  const allIdx = applies1.flatMap(a => a.items.map(it => it.draftIndex));
  assert(allIdx.length === 64 && allIdx[0] === 0 && allIdx[49] === 49 && allIdx[50] === 50 && allIdx[63] === 63, "两批 draftIndex 连续 0..63");
  assert(!applies1[1].items.some(it => it.title === "缺陷 65"), "取消勾选的第 65 条未提交");
  await waitFor(`[...document.querySelectorAll("#aiMsgs .ai-msg.note")].some(el => el.textContent.includes("已创建 64 条缺陷"))`, "对话区回写创建结果");
  assert(await evaluate(`!!document.querySelector(".ai-case-card [data-ai-import-open]")`), "草稿卡片仍可重新打开");
  await click(".ai-case-card [data-ai-import-open]");
  await waitFor(`!!document.querySelector("#dlgAiImportDraft.open") && document.querySelector("#aiImportDraftTitle").textContent === "导入缺陷 · 缺陷登记_外部.csv"`, "卡片可重新打开确认台");
  assert(await evaluate(`document.querySelectorAll("#aiImportDraftList .aib-item").length === 20`), "重新打开仍分页渲染");
  await click("[data-ai-import-cancel]");
  await waitFor(`!document.querySelector("#dlgAiImportDraft.open")`, "取消关闭确认台");
  await evaluate(`window.__aiImport.applyDelay = 0; true`);

  console.log("\n[5] 导入需求：字段与批量设置、单批创建");
  await attachFile(csvPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "再次附上表格");
  await queueResponse(demandDraft());
  await sendPrompt("把这些整理成需求");
  await waitFor(`window.__aiImport.chats.length === 4`, "第四次对话到达");
  await waitFor(`!!document.querySelector("#dlgAiImportDraft.open") && document.querySelector("#aiImportDraftTitle").textContent === "导入需求 · 需求清单.xlsx"`, "需求确认台自动打开");
  assert((await dialogMsg()).includes("3 条需求草稿") && (await dialogMsg()).includes("支付平台"), "需求说明展示条数与项目");
  assert((await projSelect()).value === "P1", "需求草稿项目默认 P1");
  assert(await evaluate(`document.querySelectorAll("#aiImportDraftList .aib-item").length === 3`), "需求确认台列出 3 条");
  const dmeta = await evaluate(`(() => { const it = document.querySelector("#aiImportDraftList .aib-item");
    return { pri: it.querySelector("[data-field=priority]").value, kind: it.querySelector("[data-field=itemKind]").value,
      date: it.querySelector("[data-field=expectDate]").value }; })()`);
  assert(dmeta.pri === "P1" && dmeta.kind === "新功能" && dmeta.date === "2027-01-15", "需求元字段（优先级/需求类型/期望日期）正确");
  await click("#aiImportDraftList .aib-item [data-imp=toggle]");
  await waitFor(`!!document.querySelector("#aiImportDraftList .aib-detail")`, "展开需求详情");
  const ddet = await evaluate(`(() => { const d = document.querySelector("#aiImportDraftList .aib-detail");
    return { module: d.querySelector("[data-field=module]").value, source: d.querySelector("[data-field=source]").value,
      accept: d.querySelector("[data-field=acceptText]").value, desc: d.querySelector("[data-field=description]").value }; })()`);
  assert(ddet.module === "订单" && ddet.source === "客户反馈" && ddet.accept === "可批量导出 CSV" && ddet.desc === "导出订单列表", "需求详情（模块/来源/验收标准/描述）正确");
  await setElValue("#aiImportDraftList .aib-detail [data-field=acceptText]", "可批量导出 CSV 与 XLSX");
  await shot("06-demand-dialog");
  await click("#aiImportDraftList [data-imp=batch-open]");
  await waitFor(`!!document.querySelector("#aiImportDraftList .aib-batch-pop")`, "打开需求批量设置");
  const demandBp = await evaluate(`[...document.querySelectorAll("#aiImportDraftList [data-bp]")].map(el => el.getAttribute("data-bp"))`);
  assert(demandBp.join(",") === "priority,itemKind,module", "需求批量设置字段为优先级/需求类型/模块");
  await setElValue("#aiImportDraftList [data-bp=priority]", "P0");
  await setElValue("#aiImportDraftList [data-bp=itemKind]", "体验优化");
  await click("#aiImportDraftList [data-imp=batch-apply]");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已批量调整 3 条"))`, "需求批量调整提示", 5000);
  await selectElValue("[data-ai-import-proj]", "P2");
  await click("[data-ai-import-apply]");
  await waitFor(`window.__aiImport.applies.length === 3`, "需求 apply 到达");
  await waitFor(`!document.querySelector("#dlgAiImportDraft.open")`, "需求创建后关闭");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已创建 3 条需求"))`, "提示已创建 3 条需求", 5000);
  const appD = (await evaluate(`window.__aiImport.applies`))[2];
  assert(appD.reqId === "P2" && appD.target === "demand" && appD.items.length === 3, "需求载荷带切换后的项目与目标 demand");
  assert(appD.items[0].acceptText === "可批量导出 CSV 与 XLSX" && appD.items[0].priority === "P0" && appD.items[0].itemKind === "体验优化", "需求编辑与批量值进入载荷");
  assert(appD.items[0].source === "客户反馈" && appD.items[0].expectDate === "2027-01-15" && appD.items[0].module === "订单", "需求未改动字段原样提交");
  assert(appD.items[2].title === "修复金额展示" && appD.items[2].draftIndex === 2, "需求顺序与 draftIndex 保持");

  console.log("\n[6] 导入文档：只读项目回退选项、正文编辑与创建");
  await attachFile(csvPath);
  await waitFor(`document.querySelectorAll(".ai-attach-file").length === 1`, "第三次附上表格");
  await queueResponse(docDraft());
  await sendPrompt("整理成文档");
  await waitFor(`window.__aiImport.chats.length === 5`, "第五次对话到达");
  await waitFor(`!!document.querySelector("#dlgAiImportDraft.open") && document.querySelector("#aiImportDraftTitle").textContent === "导入文档 · 接口变更说明.csv"`, "文档确认台自动打开");
  const pjDoc = await projSelect();
  assert(pjDoc.value === "P9" && pjDoc.options.length === 4 && pjDoc.options[3] === "P9:只读文档项目", "不在可写列表的只读项目作为回退选项并默认选中");
  assert((await dialogMsg()).includes("2 条文档草稿") && (await dialogMsg()).includes("只读文档项目"), "文档说明展示条数与只读项目名");
  assert((await applyBtn()).text === "创建选中 2 条文档" && (await applyBtn()).disabled === false, "只读项目回退选项默认可创建");
  await click("#aiImportDraftList .aib-item [data-imp=toggle]");
  await waitFor(`!!document.querySelector("#aiImportDraftList .aib-imp-content")`, "展开文档正文");
  assert((await evaluate(`document.querySelector("#aiImportDraftList .aib-imp-content").value`)) === "# 变更\n- 回调增加签名", "文档正文原样展示");
  await setElValue("#aiImportDraftList .aib-imp-content", "# 变更\n- 回调增加签名\n- 增加时间戳校验");
  await click("#aiImportDraftList [data-imp=batch-open]");
  await waitFor(`!!document.querySelector("#aiImportDraftList .aib-batch-pop")`, "打开文档批量设置");
  const docBp = await evaluate(`[...document.querySelectorAll("#aiImportDraftList [data-bp]")].map(el => el.getAttribute("data-bp"))`);
  assert(docBp.join(",") === "docType,owner", "文档批量设置字段为文档分类/负责人");
  await setElValue("#aiImportDraftList [data-bp=docType]", "technical");
  await setElValue("#aiImportDraftList [data-bp=owner]", "张三");
  await click("#aiImportDraftList [data-imp=batch-apply]");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已批量调整 2 条"))`, "文档批量调整提示", 5000);
  await shot("07-doc-dialog");
  await click("[data-ai-import-apply]");
  await waitFor(`window.__aiImport.applies.length === 4`, "文档 apply 到达");
  await waitFor(`!document.querySelector("#dlgAiImportDraft.open")`, "文档创建后关闭");
  await waitFor(`[...document.querySelectorAll("#toastWrap .toast .tmsg")].some(el => el.textContent.includes("已创建 2 条文档"))`, "提示已创建 2 条文档", 5000);
  const appDoc = (await evaluate(`window.__aiImport.applies`))[3];
  assert(appDoc.reqId === "P9" && appDoc.target === "doc" && appDoc.items.length === 2, "文档载荷带只读项目与目标 doc");
  assert(appDoc.items[0].content === "# 变更\n- 回调增加签名\n- 增加时间戳校验" && appDoc.items[0].docType === "technical" && appDoc.items[0].owner === "张三", "文档编辑正文与批量分类/负责人进入载荷");
  assert(appDoc.items[0].title === "支付回调变更" && appDoc.items[1].title === "对账接口说明" && appDoc.items[1].draftIndex === 1, "文档标题与顺序保持");
  await waitFor(`[...document.querySelectorAll("#aiMsgs .ai-msg.note")].some(el => el.textContent.includes("已创建 2 条文档"))`, "对话区回写文档创建结果");

  await shot("08-final");
  assert(cdp.exceptions.length === 0, "无未捕获页面异常" + (cdp.exceptions.length ? "：" + cdp.exceptions.join(" | ") : ""));
  console.log(failed ? `\n失败 ${failed} 项` : "\n全部通过");
} catch(error) {
  if(cdp && cdp.exceptions.length) console.error("页面异常：\n" + cdp.exceptions.join("\n"));
  try{
    console.error("当前 DOM：" + JSON.stringify(await evaluate(`(() => ({
      view: document.body && document.body.dataset.view,
      panel: document.getElementById("aiPanel") && document.getElementById("aiPanel").hidden,
      dialog: !!document.querySelector("#dlgAiImportDraft.open"),
      title: (document.querySelector("#aiImportDraftTitle") || {}).textContent,
      chats: window.__aiImport && window.__aiImport.chats.length,
      applies: window.__aiImport && window.__aiImport.applies.length,
      queue: window.__aiImport && window.__aiImport.queue.length
    }))()`)));
  }catch(domError){ console.error("DOM 诊断失败：" + domError.message); }
  throw error;
} finally {
  try{ chromeProc.kill("SIGTERM"); }catch(error){}
  try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(error){}
  try{ fs.rmSync(csvPath, { force: true }); }catch(error){}
}
if(failed) process.exitCode = 1;
