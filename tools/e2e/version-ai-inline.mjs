/* 版本详情页内 AI 写操作卡 E2E：关联需求在页签内展开、逐条勾选、一句话调整、预览、应用、撤销。
   AI 对话/预览/确认与撤销接口都在页面内 mock，不消耗模型额度、不写业务数据。
   运行前需 8080 后端 + 8081 预览在线：bash deploy/local/stack.sh start
   用法：node tools/e2e/version-ai-inline.mjs */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-ai-inline-"));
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
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map(); this.exceptions = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg;
    try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Runtime.exceptionThrown"){
      const d = msg.params.exceptionDetails;
      this.exceptions.push((d.exception || {}).description || d.text || "unknown");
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
async function connect(port){
  const deadline = Date.now() + 15000;
  let version;
  while(Date.now() < deadline){
    try{
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if(res.ok){ version = await res.json(); break; }
    }catch(e){ /* 还没起来 */ }
    await sleep(200);
  }
  if(!version) throw new Error("Chrome DevTools 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return new Cdp(ws);
}
function assert(cond, msg){ if(!cond) throw new Error(msg); }

const AI_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__vdAi = { chats: [], previews: [], confirms: [], undos: [], draft: null };
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const D = window.__vdAi;
  D.draft = {
    action: "attach_version_demands",
    attachDemandIds: ["D1", "D2", "D3"],
    attachDemandTitles: ["退款对账", "账单导出", "发票红冲"],
    attachDemandStatuses: ["pass", "review", "pass"],
    attachDemandActions: ["plan", "candidate", "plan"],
    attachDemandSkipped: ["已关闭需求「历史账单」未纳入"]
  };
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    const method = String((init && init.method) || "GET").toUpperCase();
    let body = {};
    try{ body = init && init.body ? JSON.parse(init.body) : {}; }catch(e){ body = {}; }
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
    if(u.pathname === "/hourglass/api/ai/assistant/chat" && method === "POST"){
      D.chats.push(body);
      return Promise.resolve(json({ intent: D.draft.action, requestId: "mock-inline-1",
        answer: "已整理候选", draft: D.draft }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/preview" && method === "POST"){
      D.previews.push(body);
      const ids = body.attachDemandIds || [];
      const rows = D.draft.attachDemandIds.map((id, i) => ({ id, title: D.draft.attachDemandTitles[i],
        action: D.draft.attachDemandActions[i] })).filter(r => ids.indexOf(r.id) >= 0);
      return Promise.resolve(json({ canExecute: true,
        message: "预检完成，共 " + (rows.length + 1) + " 项变化",
        changes: [{ label: "版本名称", after: "1.0 收款" }].concat(rows.map(r => ({
          label: r.title, after: r.action === "plan" ? "排期到本版本" : "列入版本候选" }))),
        warnings: [] }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/tasks/confirm" && method === "POST"){
      D.confirms.push(body);
      const n = (body.attachDemandIds || []).length;
      return Promise.resolve(json({ message: "已关联 " + n + " 条需求到本版本（其中 1 条转候选）。", verified: true }));
    }
    if(/^\\/hourglass\\/api\\/demands\\/D\\d+$/.test(u.pathname) && method === "GET"){
      return Promise.resolve(json({ id: u.pathname.split("/").pop(), revision: 1 }));
    }
    if(/^\\/hourglass\\/api\\/demands\\/D\\d+\\/(unplan|uncandidate)$/.test(u.pathname) && method === "POST"){
      D.undos.push({ path: u.pathname, body });
      return Promise.resolve(json({ ok: true }));
    }
    return window.__realFetch(url, init);
  };
})();`;

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-vdai-"));
  const child = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  let cdp, sessionId;
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }
      catch(e){ await sleep(100); }
    }
    assert(port, "读取 DevToolsActivePort 失败");
    cdp = await connect(port);
    const target = await cdp.send("Target.createTarget", { url: "about:blank" });
    sessionId = (await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
    for(const domain of ["Page", "Runtime", "Log"]) await cdp.send(`${domain}.enable`, {}, sessionId);
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: AI_MOCK }, sessionId);

    const call = (method, params) => cdp.send(method, params, sessionId);
    const evaluate = async expression => {
      const res = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if(res.exceptionDetails){
        const d = res.exceptionDetails;
        throw new Error("执行失败：" + ((d.exception && d.exception.description) || d.text));
      }
      return res.result ? res.result.value : undefined;
    };
    const waitFor = async (expression, label, timeout = 15000) => {
      const deadline = Date.now() + timeout;
      let last;
      while(Date.now() < deadline){
        try{ last = await evaluate(expression); if(last) return last; }
        catch(e){ last = e.message; }
        await sleep(150);
      }
      throw new Error(`等待超时：${label}（最后结果：${JSON.stringify(last)}）`);
    };
    const navigate = async url => {
      await call("Page.navigate", { url });
      await waitFor("document.readyState === 'complete'", "页面加载 " + url, 25000);
    };
    const coldLoad = async url => {
      await call("Page.navigate", { url: "about:blank" });
      await waitFor("document.readyState === 'complete'", "清空页面");
      await navigate(url);
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs).catch(() => false)`, "冷启动鉴权", 25000);
    };
    const shot = async name => {
      const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from(res.data, "base64"));
    };
    const size = async (width, height, mobile) => {
      await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: !!mobile });
      await sleep(450);
    };
    const noExceptions = label => {
      assert(!cdp.exceptions.length, label + " 出现脚本异常：" + JSON.stringify(cdp.exceptions.slice(0, 2)));
    };
    const pass = msg => console.log("  PASS " + msg);

    console.log("版本详情页内 AI 关联需求卡\n  地址：" + BASE + "\n  截图：" + SHOTS);
    await navigate(BASE + "/login.html");
    await waitFor("!!document.getElementById('loginForm')", "登录表单");
    await evaluate(`(() => {
      const set = (id, v) => {
        const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      set("uName", ${JSON.stringify(USER)});
      set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click();
      return true;
    })()`);
    await waitFor(`location.pathname.indexOf("/login") === -1 && document.body && document.body.dataset.view`, "登录完成", 25000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 25000);
    pass("登录 " + USER);

    const WS = process.env.E2E_WS || "";
    if(WS){
      await evaluate(`import("./js/core/api.js").then(({API}) => API.post("/api/workspaces/${WS}/select", {})).then(() => true)`);
      await navigate(BASE + "/index.html");
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded)`, "切换空间 " + WS, 25000);
      pass("切换到空间 " + WS);
    }

    const picked = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const { canEditReq } = await import("./js/core/state.js");
      const reqs = await API.getAllPages("/api/reqs");
      const writable = (reqs || []).filter(r => canEditReq(r.id));
      for(const req of writable){
        const versions = await API.get("/api/versions", { reqId: req.id });
        const free = (versions || []).filter(v => v.status !== "released" && v.status !== "closed"
          && v.status !== "canceled" && !v.contentLocked && !v.releasedAt);
        if(free.length) return { reqId: req.id, project: req.name, versionId: free[0].id, version: free[0].name };
      }
      return null;
    })()`);
    assert(picked, "没有可写的未结束版本，无法验证页内写操作卡");
    console.log("  使用版本：" + picked.project + " / " + picked.version);
    await coldLoad(BASE + "/index.html#/version?id=" + encodeURIComponent(picked.versionId)
      + "&reqId=" + encodeURIComponent(picked.reqId) + "&tab=demands");
    await waitFor(`!!document.querySelector('[data-vd-ai-inline="attachDemands"]')`, "关联需求入口", 20000);
    pass("需求页签显示页内 AI 入口");

    await evaluate(`document.querySelector('[data-vd-ai-inline="attachDemands"]').click(); true`);
    await waitFor(`!!document.querySelector("[data-vd-aicard]")`, "页内 AI 卡");
    await waitFor(`document.querySelectorAll("[data-vd-ai-row]").length === 3`, "三条候选");
    assert(await evaluate(`document.querySelector(".vd-aicard-badge svg") !== null`), "卡片缺少 AI 图标");
    assert((await evaluate(`document.querySelector("[data-vd-ai-sum]").textContent`)).indexOf("已选 3 / 3 条") >= 0, "初始计数不对");
    await size(1440, 1000);
    await shot("ai-inline-card-1440");
    await size(390, 844, true);
    await shot("ai-inline-card-390");
    const cardMobile = await evaluate(`(() => {
      const card = document.querySelector("[data-vd-aicard]");
      const view = document.getElementById("view-version");
      const b = card.getBoundingClientRect();
      return { card: Math.round(b.width), view: view.clientWidth, scroll: view.scrollWidth,
        nl: !!card.querySelector("[data-vd-ai-inline-nl]"),
        foot: [...card.querySelectorAll(".vd-aicard-foot .btn")].map(x => Math.round(x.getBoundingClientRect().width)) };
    })()`);
    assert(cardMobile.card <= cardMobile.view && cardMobile.scroll <= cardMobile.view + 1,
      "移动端候选卡横向溢出：" + JSON.stringify(cardMobile));
    assert(cardMobile.nl && cardMobile.foot.every(w => w > 0), "移动端候选卡缺少调整框或底部按钮：" + JSON.stringify(cardMobile));
    await size(1440, 1000);
    pass("卡片原位展开：3 条候选默认全选，1440 / 390 均无横向溢出");

    await evaluate(`(() => {
      const ck = document.querySelector('[data-vd-ai-row="D2"]');
      ck.click();
      return true;
    })()`);
    await waitFor(`document.querySelector("[data-vd-ai-sum]").textContent.indexOf("已选 2 / 3 条") >= 0`, "取消一条后计数");
    assert((await evaluate(`document.querySelector("[data-vd-ai-inline-apply]").textContent`)).indexOf("应用 2 条") >= 0, "应用按钮未跟随勾选");
    pass("逐条取消后计数与按钮同步");

    await evaluate(`(() => {
      const el = document.querySelector("[data-vd-ai-inline-nl]");
      el.focus();
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "只保留已通过的");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      return true;
    })()`);
    await waitFor(`!!document.querySelector(".vd-aicard-result")`, "一句话调整结果");
    const afterNl = await evaluate(`({
      note: document.querySelector(".vd-aicard-result").textContent,
      checked: [...document.querySelectorAll("[data-vd-ai-row]")].filter(c => c.checked).map(c => c.getAttribute("data-vd-ai-row")),
      sum: document.querySelector("[data-vd-ai-sum]").textContent
    })`);
    assert(afterNl.checked.length === 2 && afterNl.checked.indexOf("D2") < 0,
      "「只保留已通过的」应只留 D1/D3：" + JSON.stringify(afterNl));
    assert(afterNl.sum.indexOf("已选 2 / 3 条") >= 0, "一句话调整后计数未更新：" + afterNl.sum);
    pass("一句话调整：「只保留已通过的」→ " + afterNl.note);

    await evaluate(`document.querySelector("[data-vd-ai-inline-preview]").click(); true`);
    await waitFor(`!document.querySelector("[data-vd-ai-preview]").hidden`, "预检结果");
    const preview = await evaluate(`document.querySelector("[data-vd-ai-preview]").textContent`);
    assert(preview.indexOf("预检完成") >= 0 && preview.indexOf("退款对账") >= 0, "预检内容不完整：" + preview);
    const previewReq = await evaluate(`window.__vdAi.previews[window.__vdAi.previews.length - 1]`);
    assert((previewReq.attachDemandIds || []).length === 2
      && (previewReq.attachDemandIds || []).indexOf("D2") < 0, "预检请求未带上勾选：" + JSON.stringify(previewReq));
    pass("预览变更跟随勾选");

    await evaluate(`document.querySelector("[data-vd-ai-inline-apply]").click(); true`);
    await waitFor(`!!document.querySelector(".vd-aidone")`, "应用成功条", 20000);
    const confirmReq = await evaluate(`window.__vdAi.confirms[window.__vdAi.confirms.length - 1]`);
    assert((confirmReq.attachDemandIds || []).length === 2
      && (confirmReq.attachDemandIds || []).indexOf("D2") < 0, "确认请求未带上勾选：" + JSON.stringify(confirmReq));
    assert(await evaluate(`!!document.querySelector("[data-vd-ai-undo]")`), "需求关联成功后应有撤销入口");
    pass("应用成功，保留撤销入口");

    await evaluate(`document.querySelector("[data-vd-ai-undo]").click(); true`);
    await waitFor(`(window.__vdAi.undos || []).length === 2`, "撤销请求", 20000);
    const undos = await evaluate(`window.__vdAi.undos`);
    assert(undos.every(u => /\/unplan$/.test(u.path) && u.body && u.body.revision === 1 && u.body.note), "撤销请求不对：" + JSON.stringify(undos));
    await waitFor(`!document.querySelector("[data-vd-ai-undo]")`, "撤销按钮消失");
    await sleep(1200);
    pass("撤销恢复需求到关联前状态");

    await size(1440, 1000);
    await shot("ai-inline-1440");
    await size(390, 844, true);
    await shot("ai-inline-390");
    const mobile = await evaluate(`(() => {
      const card = document.querySelector(".vd-aicard, .vd-aidone");
      const view = document.getElementById("view-version");
      const b = card.getBoundingClientRect();
      return { card: Math.round(b.width), view: view.clientWidth, scroll: view.scrollWidth,
        buttons: [...card.querySelectorAll(".btn")].map(x => Math.round(x.getBoundingClientRect().width)) };
    })()`);
    assert(mobile.card <= mobile.view && mobile.scroll <= mobile.view + 1, "移动端页内卡横向溢出：" + JSON.stringify(mobile));
    pass("1440 / 390 截图与移动端宽度正常 " + JSON.stringify(mobile));

    noExceptions("页内 AI 卡");
    console.log("\n全部通过。截图目录：" + SHOTS);
  } finally {
    try{ await cdp && cdp.ws.close(); }catch(e){ /* 忽略 */ }
    child.kill("SIGKILL");
  }
}
main().catch(err => { console.error("\nFAIL " + err.message); process.exit(1); });
