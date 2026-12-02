/* 新建需求 / 工作项 / 缺陷的 AI 表单草稿 E2E
   AI 接口在页面内 mock，不消耗模型额度，也不创建业务数据。
   运行前需 8081 预览 + 8080 后端在线：bash deploy/local/stack.sh start */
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
  window.__aiFormMock = {
    calls: [], failNext: false, delay: 0,
    demand: { entityType: "demand", description: "支持按项目筛选后导出对账单。",
      acceptance: "1. 可选择项目\\n2. 导出内容与筛选一致", completion: "", reproSteps: "", note: "草稿待核对" },
    task: { entityType: "task", description: "实现对账单导出接口并返回文件流。",
      acceptance: "", completion: "1. 接口返回文件流\\n2. 异常时返回明确错误", reproSteps: "", note: "草稿待核对" },
    bug: { entityType: "bug", description: "支付回调超时后订单仍显示处理中。",
      acceptance: "", completion: "1. 超时后停止处理\\n2. 订单状态可恢复",
      reproSteps: "1. 进入订单详情\\n2. 模拟支付回调超时\\n3. 期望提示失败，实际仍处理中", note: "草稿待核对" }
  };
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
    if(u.pathname === "/hourglass/api/ai/drafts/form" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiFormMock.calls.push(body);
      const respond = () => {
        if(window.__aiFormMock.failNext){
          window.__aiFormMock.failNext = false;
          return Promise.resolve(new Response(JSON.stringify({ code: 502, message: "mock 生成失败" }),
            { status: 502, headers: { "content-type": "application/json; charset=utf-8" } }));
        }
        const draft = window.__aiFormMock[body.entityType] || window.__aiFormMock.task;
        return Promise.resolve(json({ ...draft, usage: { model: "mock-model", sourceLabel: "团队 AI",
          promptTokens: 10, completionTokens: 10, totalTokens: 20 } }));
      };
      return window.__aiFormMock.delay
        ? new Promise(resolve => setTimeout(() => resolve(respond()), window.__aiFormMock.delay))
        : respond();
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9473);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ai-form-draft-"));
const chromeProc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (condition, message) => {
  if(condition) console.log("  PASS " + message);
  else { failed++; console.log("  FAIL " + message); }
};
let call, evaluate, waitFor, click, cdp;
const shot = async name => {
  await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(error){} }); return true; })()`);
  const screenshot = await call("Page.captureScreenshot", { format: "png" });
  const output = "/tmp/hg-ai-form-" + name + ".png";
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
  if(process.env.E2E_MOBILE === "1"){
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  }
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
  click = selector => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if(!el) return false; el.click(); return true; })()`);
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
  const chooseProject = selector => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return "";
    const option = [...el.options].find(item => item.value);
    if(!option) return "";
    el.value = option.value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return el.value;
  })()`);
  const formText = () => evaluate(`(document.querySelector(".ai-form-panel") || {}).innerText || ""`);
  const lastCall = () => evaluate(`window.__aiFormMock.calls[window.__aiFormMock.calls.length - 1] || null`);

  console.log("AI 新建表单草稿端到端验证（AI mock，不写业务数据）\n  地址：" + BASE);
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

  console.log("\n[A] 新建工作项：采用 / 替换 / 追加 / 空字段保护");
  await click("#btnNew");
  await click('.menu-item[data-new="task"]');
  await waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "打开新建工作项");
  await waitFor(`!!document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable")`, "描述编辑器就绪");
  const taskProject = await chooseProject("#iReq");
  await setValue("#iTitle", "自动化验收：对账单导出");
  await waitFor(`!!document.querySelector("[data-ai-form-btn]")`, "AI 补全入口出现");
  assert(await evaluate(`[...document.querySelectorAll("[data-ai-field-btn]")].every(el => el.hidden)`), "新建表单不重复显示旧字段级入口");
  await click("[data-ai-form-btn]");
  await waitFor(`(document.querySelector(".ai-form-panel") || {}).innerText.includes("AI 补全 2 项")`, "工作项草稿返回");
  let request = await lastCall();
  assert(request && request.entityType === "task" && request.projectId === taskProject && request.title === "自动化验收：对账单导出", "工作项请求带正确项目、类型与标题");
  await click('[data-ai-form-act="apply"][data-ai-form-key="description"]');
  assert(await evaluate(`document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerText.includes("实现对账单导出接口")`), "采用描述写入 SunEditor");
  await shot("task-draft");

  await click("[data-ai-form-btn]");
  await waitFor(`(document.querySelector(".ai-form-panel") || {}).innerText.includes("AI 补全 2 项")`, "工作项二次生成");
  assert(await evaluate(`!!document.querySelector('[data-ai-form-key="description"][data-ai-form-how="replace"]') && !!document.querySelector('[data-ai-form-key="description"][data-ai-form-how="append"]')`), "已有描述提供替换与追加");
  const beforeEmptyApply = await evaluate(`document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerHTML`);
  await click('[data-ai-form-act="all"]');
  assert(await evaluate(`document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerHTML === ${JSON.stringify(beforeEmptyApply)}`), "采用空字段不会覆盖或追加已有内容");
  await click('[data-ai-form-key="description"][data-ai-form-how="append"]');
  assert(await evaluate(`(document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerText.match(/实现对账单导出接口/g) || []).length === 2`), "追加保留原描述并写入草稿");
  assert(await evaluate(`document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerHTML.includes("<p><br></p>")`), "追加内容与原文分段显示");

  await click("[data-ai-form-btn]");
  await waitFor(`(document.querySelector(".ai-form-panel") || {}).innerText.includes("AI 补全 2 项")`, "工作项三次生成");
  await click('[data-ai-form-key="description"][data-ai-form-how="replace"]');
  assert(await evaluate(`(document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerText.match(/实现对账单导出接口/g) || []).length === 1`), "替换只保留草稿描述");

  await evaluate(`window.__aiFormMock.delay = 700; true`);
  await click("[data-ai-form-btn]");
  await waitFor(`(document.querySelector(".ai-form-panel") || {}).innerText.includes("正在 AI 补全表单")`, "开始慢请求");
  await setValue("#iTitle", "自动化验收：标题已变化");
  await sleep(900);
  assert(await evaluate(`!document.querySelector(".ai-form-panel") && !document.querySelector("[data-ai-form-btn]").disabled`), "标题变化后旧结果被丢弃且按钮恢复");
  await evaluate(`window.__aiFormMock.delay = 0; true`);

  await evaluate(`window.__aiFormMock.failNext = true; true`);
  await click("[data-ai-form-btn]");
  await waitFor(`(document.querySelector(".ai-form-panel") || {}).innerText.includes("生成失败")`, "失败状态出现");
  assert(await evaluate(`document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerText.includes("实现对账单导出接口")`), "生成失败不改动已有描述");

  console.log("\n[B] 新建缺陷：描述 / 复现步骤 / 完成标准");
  await evaluate(`import("./js/core/task-drawer.js").then(m => { m.resetFormBaseline(); m.tryCloseTaskDrawer(); }); true`);
  await waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "关闭工作项抽屉");
  await click("#btnNew");
  await click('.menu-item[data-new="task"]');
  await waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "再次打开新建工作项");
  await evaluate(`[...document.querySelectorAll("#taskForm button")].find(el => el.textContent.trim() === "缺陷").click(); true`);
  await waitFor(`document.querySelector("#taskDrawer h2").textContent.includes("新建缺陷")`, "切换为缺陷表单");
  await chooseProject("#iReq");
  await setValue("#iTitle", "自动化验收：支付回调超时");
  await click("[data-ai-form-btn]");
  await waitFor(`(document.querySelector(".ai-form-panel") || {}).innerText.includes("AI 补全 3 项")`, "缺陷草稿返回");
  request = await lastCall();
  assert(request && request.entityType === "bug", "缺陷请求 entityType=bug");
  await click('[data-ai-form-act="all"]');
  assert(await evaluate(`document.getElementById("iReproSteps").value.includes("模拟支付回调超时")`), "采用空字段写入复现步骤");
  assert(await evaluate(`document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerText.includes("支付回调超时后订单仍显示处理中")`), "采用空字段写入缺陷描述");
  assert(await evaluate(`document.querySelector("#iDesc").parentElement.querySelector(".sun-editor-editable").innerText.includes("完成标准")`), "空描述时同时采用完成标准");
  assert(await evaluate(`!document.querySelector(".ai-form-panel")`), "全部采用后移除草稿面板");
  await shot("bug-draft");

  console.log("\n[C] 新建需求：描述 / 验收标准");
  await evaluate(`import("./js/core/task-drawer.js").then(m => { m.resetFormBaseline(); m.tryCloseTaskDrawer(); }); true`);
  await waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "关闭缺陷抽屉");
  await click("#btnNew");
  await click('.menu-item[data-new="demand"]');
  await waitFor(`document.getElementById("dlgDemand").classList.contains("open")`, "打开新建需求");
  await waitFor(`document.getElementById("dReq").options.length > 1`, "需求项目候选就绪");
  const demandProject = await chooseProject("#dReq");
  await setValue("#dTitle", "自动化验收：对账单导出需求");
  await waitFor(`!!document.querySelector("[data-ai-form-btn]")`, "需求 AI 补全入口出现");
  await click("[data-ai-form-btn]");
  await waitFor(`(document.querySelector(".ai-form-panel") || {}).innerText.includes("AI 补全 2 项")`, "需求草稿返回");
  request = await lastCall();
  assert(request && request.entityType === "demand" && request.projectId === demandProject, "需求请求带正确项目与类型");
  await click('[data-ai-form-act="all"]');
  assert(await evaluate(`(() => {
    const host = document.getElementById("dDesc");
    const box = host && host.nextElementSibling;
    const ed = box && box.classList.contains("sun-editor") ? box.querySelector(".sun-editor-editable") : host;
    return !!ed && (ed.innerText || ed.value || "").includes("支持按项目筛选后导出对账单");
  })()`), "采用空字段写入需求描述");
  assert(await evaluate(`document.getElementById("dAccept").value.includes("导出内容与筛选一致")`), "采用空字段写入验收标准");
  await shot("demand-draft");

  assert(cdp.exceptions.length === 0, "无未捕获页面异常" + (cdp.exceptions.length ? "：" + cdp.exceptions.join(" | ") : ""));
  console.log(failed ? `\n失败 ${failed} 项` : "\n全部通过");
} catch(error) {
  if(cdp.exceptions.length) console.error("页面异常：\n" + cdp.exceptions.join("\n"));
  try{
    console.error("当前 DOM：" + JSON.stringify(await evaluate(`(() => {
      const desc = document.getElementById("iDesc");
      return { view: document.body.dataset.view,
        drawer: document.getElementById("taskDrawer") && document.getElementById("taskDrawer").className,
        descParent: desc && desc.parentElement && desc.parentElement.outerHTML.slice(0, 1200),
        editors: document.querySelectorAll(".sun-editor-editable").length };
    })()`)));
  }catch(domError){ console.error("DOM 诊断失败：" + domError.message); }
  throw error;
} finally {
  try{ chromeProc.kill("SIGTERM"); }catch(error){}
  try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(error){}
}
process.exitCode = failed ? 1 : 0;
