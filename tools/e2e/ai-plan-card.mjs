/* AI 助手多步计划卡 E2E
   覆盖：
     A 假接口下发 intent=plan：卡片行数、依赖徽标、勾选级联禁用；
     B 行内改标题 + 取消某一步：确认请求只带改动字段与 skip；
     C 部分失败：逐行状态、失败原因、重试按钮；
     D 重试只执行未完成步骤，全部完成后按钮收口；
     E 计划过期（404）：提示重新描述并清空卡片。
   运行：node tools/e2e/ai-plan-card.mjs
   说明：不需要后端与数据库。静态预览只托管 frontend/，助手接口全部在页面内 mock；
         harness 页跑完即删。截图落 E2E_SHOT_DIR（默认 /tmp）。 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const FRONT = path.join(ROOT, "frontend");
const PORT = Number(process.env.E2E_FRONT_PORT || 8097);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9479);
const SHOT_DIR = process.env.E2E_SHOT_DIR || "/tmp";
const HARNESS = path.join(FRONT, "_ai-plan-harness.html");
const BASE = "http://127.0.0.1:" + PORT + "/hourglass";

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log((cond ? "  PASS " : "  FAIL ") + msg); if (!cond) failed++; };

const harness = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>计划卡 harness</title></head>
<body>
<script type="module">
(async function(){
  try{
  window.__aiStage = "fetch-index";
  var res = await fetch("index.html", { cache:"no-store" });
  var text = await res.text();
  var doc = new DOMParser().parseFromString(text, "text/html");
  doc.querySelectorAll('link[rel="stylesheet"]').forEach(function(l){
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = l.getAttribute("href");
    document.head.appendChild(link);
  });
  var app = doc.querySelector(".app");
  Array.prototype.forEach.call(doc.body.children, function(node){
    if(node.tagName === "SCRIPT") return;
    document.body.appendChild(document.importNode(node, true));
  });

  window.CURRENT_WORKSPACE = "E2Ews01";

  var mode = "main";
  var chatCalls = [];
  var confirmCalls = [];
  function json(data, status){
    return Promise.resolve(new Response(JSON.stringify(data), {
      status: status || 200, headers: { "Content-Type": "application/json" }
    }));
  }
  function planA(){
    return { code:0, data:{ intent:"plan", answer:"可以按下面 4 步执行，确认前不会写入。", requestId:"p-e2e-1",
      plan:{ title:"建需求并拆分", summary:"创建 1 个需求，再拆出 2 个工作项并移列", steps:[
        { index:0, action:"create_demand", label:"新建需求「登录页改版」并绑定工作项",
          draft:{ action:"create_demand", title:"登录页改版", itemKind:"新功能", expectDate:"2026-12-15",
            bindTask:true, bindTaskId:"K1", bindTaskTitle:"登录页表单缺失", reqId:"P1", projectName:"项目甲",
            taskCandidates:[{ value:"K1", label:"登录页表单缺失" }] }, missing:[] },
        { index:1, action:"create_task", label:"新建工作项「表单必填校验」（拆分自第 1 步的需求）",
          draft:{ action:"create_task", title:"表单必填校验", itemType:"task", fromDemand:true,
            demandIdFromStep:0, reqId:"P1", projectName:"项目甲", boardColumn:"backlog" }, missing:[] },
        { index:2, action:"create_task", label:"新建工作项「错误提示文案」（拆分自第 1 步的需求）",
          draft:{ action:"create_task", title:"错误提示文案", itemType:"task", fromDemand:true,
            demandIdFromStep:0, reqId:"P1", projectName:"项目甲", boardColumn:"backlog" }, missing:[] },
        { index:3, action:"move_task", label:"移列：第 2 步的工作项 → 进行中",
          draft:{ action:"move_task", taskIdFromStep:1, targetColumn:"doing", targetColumnName:"进行中",
            columns:[{ value:"backlog", label:"待处理" },{ value:"doing", label:"进行中" },{ value:"test", label:"待测试" }] }, missing:[] }
      ] } } };
  }
  function planSimple(){
    return { code:0, data:{ intent:"plan", answer:"这两步可以一起执行。", requestId:"p-e2e-expire",
      plan:{ title:"批量建任务", summary:"建两个工作项", steps:[
        { index:0, action:"create_task", label:"新建工作项「登录页埋点」",
          draft:{ action:"create_task", title:"登录页埋点", itemType:"task", reqId:"P1" }, missing:[] },
        { index:1, action:"create_task", label:"新建工作项「埋点校验」",
          draft:{ action:"create_task", title:"埋点校验", itemType:"task", reqId:"P1" }, missing:[] }
      ] } } };
  }
  function firstResult(body){
    return { code:0, data:{ planRequestId:body.requestId, failed:true,
      summary:"共 4 步：成功 2、失败 1、跳过 1", results:[
        { index:0, status:"ok", kind:"demand", id:"D9", title:"登录页改版",
          href:"#/demands?demand=D9", message:"已创建需求并绑定到工作项" },
        { index:1, status:"ok", kind:"task", id:"K7", title:"表单必填校验",
          href:"#/board?task=K7", message:"已拆分到「待处理」" },
        { index:2, status:"skipped", message:"已取消，不执行" },
        { index:3, status:"failed", message:"工作项状态已变化，请刷新后重试" }
      ] } };
  }
  function retryResult(body){
    return { code:0, data:{ planRequestId:body.requestId, failed:false,
      summary:"共 4 步：成功 3、跳过 1", results:[
        { index:0, status:"ok", kind:"demand", id:"D9", title:"登录页改版",
          href:"#/demands?demand=D9", message:"已创建需求并绑定到工作项" },
        { index:1, status:"ok", kind:"task", id:"K7", title:"表单必填校验",
          href:"#/board?task=K7", message:"已拆分到「待处理」" },
        { index:2, status:"skipped", message:"已取消，不执行" },
        { index:3, status:"ok", kind:"task", id:"K7", title:"表单必填校验",
          href:"#/board?task=K7", message:"工作项已移动到「进行中」" }
      ] } };
  }
  window.fetch = function(url, opts){
    var u = String(url);
    if(u.indexOf("/api/ai/assistant/bootstrap") >= 0){
      return json({ code:0, data:{ role:"owner", aiReady:true, aiSourceName:"模型", canCreate:true,
        aiStatus:"", privacyNotice:"", suggestions:[], projects:[{ id:"P1", name:"项目甲" }] } });
    }
    if(u.indexOf("/api/ai/assistant/chat/stream") >= 0) return json({ code:0, data:{} });
    if(u.indexOf("/api/ai/assistant/chat") >= 0){
      chatCalls.push(JSON.parse(opts.body));
      return json(chatCalls.length === 1 ? planA() : planSimple());
    }
    if(u.indexOf("/api/ai/assistant/plans/confirm") >= 0){
      var body = JSON.parse(opts.body);
      confirmCalls.push(body);
      if(mode === "expire") return json({ code:404, message:"计划已过期或不存在，请重新描述一次" });
      return json(mode === "retry" ? retryResult(body) : firstResult(body));
    }
    if(u.indexOf("/api/reqs") >= 0) return json({ code:0, data:[] });
    if(u.indexOf("/api/project-sets") >= 0) return json({ code:0, data:[] });
    if(u.indexOf("/api/board") >= 0) return json({ code:0, data:{ columns:{}, columnDefs:[], meta:{}, counts:{ over:0, today:0, soon:0 } } });
    if(u.indexOf("/api/priorities") >= 0) return json({ code:0, data:[] });
    if(u.indexOf("/api/") >= 0) return json({ code:0, data:null });
    return Promise.reject(new Error("unexpected fetch " + u));
  };
  window.__aiMock = {
    chatCalls: chatCalls,
    confirmCalls: confirmCalls,
    setMode: function(m){ mode = m; }
  };

  window.__aiStage = "templates";
  await import("./js/core/templates/index.js");
  var mod = await import("./js/core/assistant.js");
  window.__aiStage = "imported";
  mod.initAssistant();
  window.__aiStage = "inited";
  document.querySelector("#aiFab").click();
  window.__aiReady = true;
  }catch(e){ window.__aiErr = String(e && (e.stack || e)); }
})();
</script>
</body>
</html>
`;

fs.writeFileSync(HARNESS, harness);

const server = spawn(process.execPath, [path.join(ROOT, "deploy/local/preview-server.js")], {
  cwd: ROOT,
  env: Object.assign({}, process.env, { FRONTEND_PORT: String(PORT), BACKEND_PORT: "59999" }),
  stdio: "ignore"
});
const chrome = spawn(process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--remote-debugging-port=" + CDP_PORT,
   "--user-data-dir=" + fs.mkdtempSync(path.join(os.tmpdir(), "aip-e2e-")),
   "--no-first-run", "--window-size=1440,1000", "--disable-dev-shm-usage"], { stdio: "ignore" });

let ws;
try {
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try {
      const r = await fetch(BASE + "/index.html");
      up = r.ok;
    } catch (e) { await sleep(200); }
  }
  if (!up) throw new Error("静态预览未就绪：" + BASE);

  let version = null;
  for (let i = 0; i < 50 && !version; i++) {
    try { version = await (await fetch("http://127.0.0.1:" + CDP_PORT + "/json/version")).json(); } catch (e) { await sleep(200); }
  }
  if (!version) throw new Error("Chrome CDP 未就绪");
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener("message", ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      errors.push((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const i = ++id;
    const payload = { id: i, method, params };
    if (sessionId) payload.sessionId = sessionId;
    pending.set(i, { resolve, reject });
    ws.send(JSON.stringify(payload));
  });
  const target = await send("Target.createTarget", { url: "about:blank" });
  const attached = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  const call = (m, p) => send(m, p, sessionId);
  for (const d of ["Page", "Runtime", "Network"]) await call(`${d}.enable`);
  try { await call("Network.setBypassServiceWorker", { bypass: true }); } catch (e) {}
  try { await call("Network.setCacheDisabled", { cacheDisabled: true }); } catch (e) {}
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 1000 });
  try { await call("Page.bringToFront"); } catch (e) {}

  const evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while (Date.now() < deadline) {
      try { last = await evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
      await sleep(120);
    }
    let diag = "";
    try {
      diag = await evaluate(`JSON.stringify({ url: location.href, rs: document.readyState,
        stage: window.__aiStage || "", err: window.__aiErr || "", fab: !!document.querySelector("#aiFab"),
        app: !!document.querySelector(".app"), slot: !!document.querySelector("#aiDraftSlot"),
        steps: [].map.call(document.querySelectorAll(".ai-plan-step"), function(x){ return x.className + "@" + (x.querySelector("input") || {}).checked; }) })`);
    } catch (e) { diag = "diag 失败：" + e.message; }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "；页面：" + diag + "；异常："
      + (errors.join(" | ") || "无") + "）");
  };
  const shot = async name => {
    const r = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.data, "base64"));
  };

  await call("Page.navigate", { url: BASE + "/_ai-plan-harness.html" });
  await waitFor("window.__aiReady === true", "harness 初始化");
  await waitFor(`document.querySelector("#aiHeadSub") && document.querySelector("#aiHeadSub").textContent.indexOf("已就绪") >= 0`, "bootstrap 就绪");

  const sendChat = async text => {
    await evaluate(`(function(){
      var input = document.querySelector("#aiInput");
      input.value = ${JSON.stringify(text)};
      input.dispatchEvent(new Event("input", { bubbles:true }));
      document.querySelector("#aiForm").dispatchEvent(new Event("submit", { cancelable:true, bubbles:true }));
      return true;
    })()`);
  };

  const snap = () => evaluate(`(function(){
    var card = document.querySelector(".ai-plan-card");
    if(!card) return null;
    var rows = [].map.call(card.querySelectorAll(".ai-plan-step"), function(s){
      var cb = s.querySelector("[data-ai-plan-check]");
      var badge = s.querySelector(".ai-plan-badge");
      var dep = s.querySelector(".ai-plan-dep");
      var msg = s.querySelector(".ai-plan-msg");
      return {
        cls: s.className,
        label: (s.querySelector(".ai-plan-label") || {}).textContent || "",
        checked: cb ? cb.checked : null,
        disabled: cb ? cb.disabled : null,
        badge: badge ? badge.textContent : "",
        dep: dep ? dep.textContent : "",
        msg: msg ? msg.textContent : ""
      };
    });
    var foot = card.querySelector(".ai-draft-foot");
    return {
      head: (card.querySelector(".ai-draft-head span") || {}).textContent || "",
      rows: rows,
      foot: foot ? foot.textContent.replace(/\\s+/g, " ").trim() : "",
      hint: (card.querySelector("[data-ai-plan-hint]") || {}).textContent || "",
      retry: !!card.querySelector("[data-ai-plan-retry]"),
      confirm: !!card.querySelector("[data-ai-plan-confirm]")
    };
  })()`);

  // ---------- A 渲染与级联 ----------
  await sendChat("给这个工作项建一个需求并绑定，再拆两个任务并移列");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 4`, "计划卡 4 行");
  let s = await snap();
  check(s.rows.length === 4, "A1 计划卡渲染 4 行");
  check(s.head.indexOf("· 4 步") >= 0, "A2 卡片标题带步数");
  check(s.rows[0].label.indexOf("新建需求") >= 0, "A3 第 1 步是新建需求");
  check(s.rows[1].dep.indexOf("依赖第 1 步") >= 0, "A4 拆分步显示依赖徽标");
  check(s.foot.indexOf("执行 4 步") >= 0, "A5 按钮显示执行步数");
  check(s.rows.every(r => r.checked && !r.disabled), "A6 默认全部勾选且可操作");
  await shot("ai-plan-a-render.png");

  await evaluate(`document.querySelector('[data-ai-plan-check="0"]').click(); true`);
  await waitFor(`document.querySelectorAll(".ai-plan-step.off").length === 4`, "取消第 1 步后自身与依赖共 4 行 off");
  s = await snap();
  check(s.rows[0].checked === false, "A7 取消第 1 步后自身未勾选");
  check(s.rows.slice(1).every(r => r.disabled), "A8 依赖它的步骤级联禁用");
  check(s.rows[3].dep.indexOf("前序步骤已取消") >= 0, "A9 级联行注明原因");
  check(s.foot.indexOf("执行 0 步") >= 0, "A10 全部取消后按钮显示 0 步");
  await shot("ai-plan-b-cascade.png");

  await evaluate(`document.querySelector('[data-ai-plan-check="0"]').click(); true`);
  await waitFor(`document.querySelectorAll(".ai-plan-step.off").length === 0`, "恢复勾选后级联解除");
  check(true, "A11 恢复第 1 步后级联解除");

  // ---------- B 行内修改与 skip ----------
  await evaluate(`(function(){
    var el = document.querySelector('[data-ai-plan-edit="title"][data-ai-plan-index="1"]');
    el.value = "表单必填校验（含边界）";
    el.dispatchEvent(new Event("input", { bubbles:true }));
    document.querySelector('[data-ai-plan-check="2"]').click();
    return true;
  })()`);
  await waitFor(`document.querySelector('[data-ai-plan-check="2"]').checked === false`, "第 3 步取消勾选");
  await evaluate(`window.__aiMock.setMode("main"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === 1`, "第一次确认请求");
  let body = await evaluate(`window.__aiMock.confirmCalls[0]`);
  check(JSON.stringify(body.skip) === "[2]", "B1 只把取消的步骤放进 skip");
  check(body.steps.length === 1 && body.steps[0].index === 1, "B2 只提交改动过的步骤");
  check(body.steps[0].title === "表单必填校验（含边界）", "B3 行内改的标题随确认提交");

  // ---------- C 部分失败 ----------
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-failed").length === 1`, "失败行渲染");
  s = await snap();
  check(s.rows[0].badge === "已完成" && s.rows[1].badge === "已完成", "C1 成功步骤显示已完成");
  check(s.rows[2].badge === "已跳过", "C2 取消的步骤显示已跳过");
  check(s.rows[3].badge === "未完成", "C3 失败步骤显示未完成");
  check(s.rows[3].msg.indexOf("状态已变化") >= 0, "C4 失败原因来自服务端");
  check(s.retry && !s.confirm, "C5 失败后出现重试按钮、隐藏执行按钮");
  check(s.hint.indexOf("成功 2") >= 0, "C6 卡片底部如实汇总");
  await shot("ai-plan-c-failed.png");

  // ---------- D 重试 ----------
  await evaluate(`window.__aiMock.setMode("retry"); document.querySelector("[data-ai-plan-retry]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === 2`, "重试请求");
  body = await evaluate(`window.__aiMock.confirmCalls[1]`);
  check(JSON.stringify(body.skip) === "[0,1,2]", "D1 重试只执行未完成步骤");
  check(body.steps.length === 1 && body.steps[0].title === "表单必填校验（含边界）", "D2 重试保留行内修改");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 3`, "重试后 3 行完成");
  s = await snap();
  check(s.rows[3].badge === "已完成", "D3 失败步骤重试成功");
  check(s.foot.indexOf("完成") >= 0 && !s.retry, "D4 全部完成后按钮收口");
  check(s.hint.indexOf("成功 3") >= 0, "D5 汇总更新为成功 3");
  await shot("ai-plan-d-done.png");

  // ---------- E 过期 ----------
  await evaluate(`window.__aiMock.setMode("expire"); true`);
  await sendChat("再建两个任务");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "第二个计划卡");
  await evaluate(`document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`(document.querySelector(".ai-msg.error") || {}).textContent && document.querySelector(".ai-msg.error").textContent.indexOf("已过期") >= 0`, "过期提示");
  check(true, "E1 计划过期时提示重新描述");
  const hidden = await evaluate(`document.querySelector("#aiDraftSlot").hidden`);
  check(hidden === true, "E2 过期后清空计划卡");

  check(errors.length === 0, "F1 页面无 JS 异常" + (errors.length ? "：" + errors.join(" | ") : ""));
} catch (e) {
  failed++;
  if (process.env.E2E_KEEP_HARNESS !== "1") { try { fs.unlinkSync(HARNESS); } catch (err) {} }
  else console.log("  harness 保留：" + HARNESS);
  console.log("  FAIL 运行异常：" + (e && e.stack || e));
} finally {
  try { if (ws) ws.close(); } catch (e) {}
  try { chrome.kill("SIGTERM"); } catch (e) {}
  try { server.kill("SIGTERM"); } catch (e) {}
  if (process.env.E2E_KEEP_HARNESS === "1" && !failed) { try { fs.unlinkSync(HARNESS); } catch (e) {} }
}
console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
process.exit(failed ? 1 : 0);
