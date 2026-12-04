/* 助手自然语言记忆 + 偏好管理 E2E（真实后端，不调模型：「记住…」走确定性分支）
   覆盖：对话记住→落偏好、敏感信息拒存、个人设置查看/编辑/删除偏好。
   运行前需 8080 后端 + 8081 预览在线：bash deploy/local/stack.sh start */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const stamp = Date.now().toString(36);
const memoryText = "回答先给结论 " + stamp;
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

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9476);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ai-memory-prefs-"));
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
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  /* 页面内直连真实后端：沿用登录态与 CSRF cookie，不经过助手面板的可用性门禁 */
  const apiFetch = (method, apiPath, body) => evaluate(`(async () => {
    const csrf = decodeURIComponent(((document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]+)/) || [])[1]) || "");
    const res = await fetch(${JSON.stringify("/hourglass" + apiPath + (apiPath.indexOf("?") >= 0 ? "&" : "?") + "workspace=" + encodeURIComponent(WS))}, {
      method: ${JSON.stringify(method)},
      credentials: "same-origin",
      headers: Object.assign({ "content-type": "application/json" }, csrf ? { "X-XSRF-TOKEN": csrf } : {}),
      body: ${body === undefined ? "undefined" : JSON.stringify(JSON.stringify(body))}
    });
    const text = await res.text();
    let json = null;
    try{ json = JSON.parse(text); }catch(error){ json = { raw: text }; }
    return { status: res.status, json };
  })()`);
  const prefs = async () => {
    const res = await apiFetch("GET", "/api/ai/assistant/governance");
    assert(res.status === 200 && res.json && res.json.code === 0, "读取 AI 治理偏好");
    return (res.json && res.json.data && res.json.data.preferences) || {};
  };
  const chat = content => apiFetch("POST", "/api/ai/assistant/chat", {
    messages: [{ role: "user", content }],
    context: { view: "profile" }
  });

  let memoryKey = null;
  try{
    console.log("助手自然语言记忆与偏好管理（真实后端，不调模型）\n  地址：" + BASE + "  空间：" + WS);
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

    /* 登录后应用会恢复该账号上次的空间；本用例固定空间，避免个人设置读错空间 */
    if(await evaluate(`window.CURRENT_WORKSPACE !== ${JSON.stringify(WS)}`)){
      const sel = await apiFetch("POST", "/api/workspaces/" + encodeURIComponent(WS) + "/select");
      assert(sel.status === 200 && sel.json && sel.json.code === 0, "切换到测试空间");
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`window.CURRENT_WORKSPACE === ${JSON.stringify(WS)} && !!document.body.dataset.view`, "空间就绪", 20000);
    }

    console.log("\n[1] 对话「记住…」：确定性写入显式偏好");
    const before = await prefs();
    const chatRes = await chat("记住：" + memoryText);
    assert(chatRes.status === 200 && chatRes.json && chatRes.json.code === 0, "记忆对话返回成功");
    const chatData = (chatRes.json && chatRes.json.data) || {};
    assert(String(chatData.answer || "").includes("已记住"), "回答确认已记住");
    assert(Array.isArray(chatData.links) && chatData.links.some(l => l.href === "#/profile"), "回答给出个人设置入口");
    const after = await prefs();
    const entry = Object.keys(after).map(k => [k, after[k]]).find(([, v]) => v === memoryText);
    assert(!!entry, "偏好里出现刚记住的内容");
    memoryKey = entry ? entry[0] : null;
    assert(!!memoryKey && memoryKey.indexOf("记忆") === 0, "记忆使用「记忆N」键");
    assert(Object.keys(after).length === Object.keys(before).length + 1, "只新增一条偏好");

    console.log("\n[2] 敏感信息不落库，也不转交模型");
    const secret = await chat("记住我的密码是 abc123");
    const secretData = (secret.json && secret.json.data) || {};
    assert(String(secretData.answer || "").includes("敏感"), "密码类内容明确拒存");
    const afterSecret = await prefs();
    assert(!Object.keys(afterSecret).some(k => Object.values(afterSecret).includes("我的密码是 abc123")), "敏感内容没有写入偏好");

    console.log("\n[3] 个人设置：查看 / 编辑 / 删除");
    await evaluate(`location.hash = "#/profile"; true`);
    await waitFor(`!!document.getElementById("meAiPreferenceList")
      && document.getElementById("meAiPreferenceList").innerText.indexOf("加载中") === -1`, "偏好列表加载", 15000);
    await waitFor(`!!document.querySelector('[data-ai-pref-del="' + ${JSON.stringify(memoryKey || "")} + '"]')`, "记忆行出现");
    const rowText = await evaluate(`document.querySelector('[data-ai-pref-del="' + ${JSON.stringify(memoryKey || "")} + '"]').closest(".ai-governance-row").innerText`);
    assert(rowText.includes(memoryText), "偏好行展示记住的内容");

    await click(`[data-ai-pref-edit="${memoryKey || ""}"]`);
    const filled = await evaluate(`({
      key: (document.getElementById("meAiPreferenceKey") || {}).value,
      value: (document.getElementById("meAiPreferenceValue") || {}).value
    })`);
    assert(filled.key === memoryKey && filled.value === memoryText, "编辑按钮回填键与值");

    await setValue("#meAiPreferenceValue", memoryText + "·改");
    await click("#meAiPreferenceSave");
    await waitFor(`import("./js/core/state.js").then(() => true)`, "等待保存");
    await waitFor(`(async () => {
      const csrf = decodeURIComponent(((document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]+)/) || [])[1]) || "");
      const res = await fetch("/hourglass/api/ai/assistant/governance?workspace=" + encodeURIComponent(${JSON.stringify(WS)}), { credentials: "same-origin" });
      const json = await res.json();
      return json.data && json.data.preferences && json.data.preferences[${JSON.stringify(memoryKey || "")}] === ${JSON.stringify(memoryText + "·改")};
    })()`, "保存后偏好值已更新", 15000);

    await click(`[data-ai-pref-del="${memoryKey || ""}"]`);
    /* 保存后会整表重渲染，按钮可能刚被替换：重新定位再点一次 */
    await sleep(200);
    if(await evaluate(`!document.getElementById("dlgConfirm") || !document.getElementById("dlgConfirm").classList.contains("open")`)){
      await waitFor(`!!document.querySelector('[data-ai-pref-del="${memoryKey || ""}"]')`, "删除按钮重新出现");
      await click(`[data-ai-pref-del="${memoryKey || ""}"]`);
    }
    await waitFor(`!!document.getElementById("dlgConfirm") && document.getElementById("dlgConfirm").classList.contains("open")`, "删除确认框");
    await click("#dlgConfirmOk");
    await waitFor(`!document.querySelector('[data-ai-pref-del="${memoryKey || ""}"]')`, "偏好行移除", 15000);
    const afterDelete = await prefs();
    assert(!Object.prototype.hasOwnProperty.call(afterDelete, memoryKey || ""), "删除后偏好不再存在");
    memoryKey = null;

    console.log("\n[4] 页面无未捕获异常");
    assert(cdp.exceptions.length === 0, "无未捕获页面异常" + (cdp.exceptions.length ? "：" + cdp.exceptions.join(" | ") : ""));
  }finally{
    /* 失败中断也要清掉本轮写入的记忆，避免污染演示空间 */
    if(memoryKey){
      try{ await apiFetch("DELETE", "/api/ai/assistant/governance/preferences?key=" + encodeURIComponent(memoryKey)); }
      catch(error){ console.log("  清理记忆失败：" + error.message); }
    }
  }
}catch(error){
  failed++;
  console.error("\nFAILED: " + error.message);
}finally{
  try{ chromeProc.kill(); }catch(error){ /* noop */ }
  try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(error){ /* noop */ }
}

console.log(failed ? `\n${failed} 项未通过` : "\n全部通过");
process.exit(failed ? 1 : 0);
