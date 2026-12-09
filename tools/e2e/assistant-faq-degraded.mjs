/* 助手 FAQ 来源标注 E2E：拦截对话流，验证「内置说明（未调用模型）」与
   「AI 暂不可用，以下为内置说明：…」两种提示都渲染在回答气泡里。
   运行前需 8081 前端在线（登录走真实后端）；对话内容由本脚本 mock，不调模型。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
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

const DIRECT = {
  intent: "answer",
  answer: "在「工作项」看板、列表、日历或甘特视图里点「新建」，填写标题、类型、所属项目、负责人、优先级和日期后保存即可。所属项目是必填项。",
  links: [{ href: "#/board?new=1", label: "新建工作项" }],
  degraded: true,
  degradedReason: "内置说明（未调用模型）",
  sourceLabel: "帮助与站内规则"
};
const FALLBACK = {
  intent: "answer",
  answer: "提测有两条车道：把单条工作项拖进「待测试 / 测试中」是单点提测；在版本详情「测试」页签为整个版本圈定范围、生成提测单并通知测试人员是版本提测。",
  links: [],
  degraded: true,
  degradedReason: "AI 暂不可用，以下为内置说明：AI 服务调用失败（401）：API Key 无效",
  sourceLabel: "帮助与站内规则"
};

/* 用页面内 fetch 拦截对话接口：问题里带「这个版本」时返回模型不可用兜底 */
const MOCK_SOURCE = `(() => {
  const direct = ${JSON.stringify(DIRECT)};
  const fallback = ${JSON.stringify(FALLBACK)};
  const pick = init => {
    try{
      const body = JSON.parse((init && init.body) || "{}");
      const msgs = body.messages || [];
      const last = String((msgs[msgs.length - 1] || {}).content || "");
      return last.indexOf("这个版本") >= 0 ? fallback : direct;
    }catch(e){ return direct; }
  };
  const sse = payload => "event: open\\ndata: ok\\n\\n"
    + "event: final\\ndata: " + JSON.stringify(payload) + "\\n\\n";
  const orig = window.fetch;
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : ((input && input.url) || "");
    if(url.indexOf("/api/ai/assistant/chat/stream") >= 0){
      return Promise.resolve(new Response(sse(pick(init)), {
        status: 200, headers: { "Content-Type": "text/event-stream" }
      }));
    }
    if(/\\/api\\/ai\\/assistant\\/chat(\\?|$)/.test(url)){
      return Promise.resolve(new Response(JSON.stringify({ code: 0, data: pick(init) }), {
        status: 200, headers: { "Content-Type": "application/json" }
      }));
    }
    return orig.apply(this, arguments);
  };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9481);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-faq-degraded-"));
const shots = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-faq-shots-"));
const chromeProc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (condition, message) => {
  if(condition) console.log("  PASS " + message);
  else { failed++; console.log("  FAIL " + message); }
};
let call, evaluate, waitFor;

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
  const cdp = new Cdp(ws);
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
  const sendQuestion = async text => {
    await evaluate(`(() => {
      const el = document.getElementById("aiInput");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(text)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("aiSend").click();
      return true;
    })()`);
  };
  const shot = async name => {
    const result = await call("Page.captureScreenshot", { format: "png" });
    const file = path.join(shots, name + ".png");
    fs.writeFileSync(file, Buffer.from(result.data, "base64"));
    return file;
  };

  await call("Page.addScriptToEvaluateOnNewDocument", { source: MOCK_SOURCE });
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

  await waitFor(`!!document.getElementById("aiFab")`, "助手入口");
  await click("#aiFab");
  await waitFor(`!!document.getElementById("aiPanel") && !document.getElementById("aiPanel").hidden`, "助手面板打开");

  console.log("\n[1] FAQ 直答：标注内置说明");
  await sendQuestion("如何创建一个任务？");
  await waitFor(`document.querySelector(".ai-msg.bot .ai-degraded")`, "内置说明提示出现");
  const directText = await evaluate(`document.querySelector(".ai-msg.bot .ai-degraded").innerText`);
  assert(directText.indexOf("内置说明（未调用模型）") >= 0, "直答标注「内置说明（未调用模型）」");
  const directProv = await evaluate(`document.querySelector(".ai-msg.bot .ai-provenance") && document.querySelector(".ai-msg.bot .ai-provenance").innerText || ""`);
  assert(directProv.indexOf("帮助与站内规则") >= 0, "来源仍显示「帮助与站内规则」");
  const shot1440 = await shot("faq-degraded-1440");

  console.log("\n[2] 模型不可用兜底：带原因");
  await sendQuestion("这个版本的提测流程是什么？");
  await waitFor(`document.querySelectorAll(".ai-msg.bot .ai-degraded").length >= 2`, "兜底提示出现");
  const fallbackText = await evaluate(`(() => {
    const list = document.querySelectorAll(".ai-msg.bot .ai-degraded");
    return list[list.length - 1].innerText;
  })()`);
  assert(fallbackText.indexOf("AI 暂不可用，以下为内置说明") >= 0, "兜底标注「AI 暂不可用」");
  assert(fallbackText.indexOf("API Key 无效") >= 0, "兜底带出具体失败原因");
  const fallbackAnswer = await evaluate(`(() => {
    const bots = document.querySelectorAll(".ai-msg.bot");
    return bots[bots.length - 1].innerText;
  })()`);
  assert(fallbackAnswer.indexOf("提测有两条车道") >= 0, "兜底正文是内置 FAQ 答案");

  console.log("\n[3] 390 宽无横向溢出");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(400);
  const overflow = await evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
  assert(overflow <= 1, "页面无横向溢出（" + overflow + "px）");
  const noteBox = await evaluate(`(() => {
    const list = document.querySelectorAll(".ai-msg.bot .ai-degraded");
    const el = list[list.length - 1];
    if(!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, width: r.width };
  })()`);
  assert(!!noteBox && noteBox.left >= 0 && noteBox.right <= 391, "提示条不超出视口");
  await evaluate(`(() => {
    const list = document.querySelectorAll(".ai-msg.bot");
    const el = list[list.length - 1].querySelector(".ai-degraded");
    if(el) el.scrollIntoView({ block: "center" });
    return true;
  })()`);
  await sleep(300);
  const shot390 = await shot("faq-degraded-390");
  await call("Emulation.clearDeviceMetricsOverride");

  const exceptions = cdp.exceptions || [];
  assert(exceptions.length === 0, "无页面脚本异常" + (exceptions.length ? "：" + exceptions[0] : ""));

  console.log("\n截图：");
  console.log("  " + shot1440);
  console.log("  " + shot390);
}catch(error){
  failed++;
  console.log("  FAIL " + error.message);
}finally{
  try{ chromeProc.kill("SIGTERM"); }catch(error){ /* noop */ }
  await sleep(200);
  try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(error){ /* noop */ }
}

console.log(failed ? `\n${failed} 项未通过` : "\n全部通过");
process.exit(failed ? 1 : 0);
