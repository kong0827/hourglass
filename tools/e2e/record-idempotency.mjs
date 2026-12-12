/* 记录发布页幂等键（P2-2）负向走查：保存重试必须复用同一幂等键，编辑表单后才换新键；
   成功落库后清键。全程拦截 POST /release（永不透传），后端零写入，演示库不被污染。

   用法：
     E2E_BASE=http://127.0.0.1:8082/hourglass E2E_WS=Smw9zctt2grh4x4j1 \
       node tools/e2e/record-idempotency.mjs
   需要本机 Chrome / Chromium，也可用 CHROME_BIN 指定。 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-idem-"));
const DEV = "E2E 幂等键验证（自动用例，未发生真实发布）";

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"
  ].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg;
    try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if(msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    }else if(msg.method) this.events.push(msg);
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  takeExceptions(){
    const bad = this.events.filter(e =>
      e.method === "Runtime.exceptionThrown" ||
      (e.method === "Log.entryAdded" && e.params.entry.level === "error"));
    this.events = [];
    return bad;
  }
}

async function connect(port){
  const deadline = Date.now() + 15000;
  let version;
  while(Date.now() < deadline){
    try{
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if(res.ok){ version = await res.json(); break; }
    }catch(e){ /* Chrome 还没起来 */ }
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

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-idem-"));
  const child = spawn(chrome, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"
  ], { stdio: "ignore" });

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
    /* Fetch 只在需要拦 /release 时启用：域循环里若带 Fetch.enable（无 patterns = 拦全部），
       主文档请求会被暂停，Page.navigate 永远不返回 */
    for(const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${domain}.enable`, {}, sessionId);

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
    const fulfill = async (requestId, status, payload) => {
      const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
      await call("Fetch.fulfillRequest", {
        requestId, responseCode: status,
        responseHeaders: [{ name: "Content-Type", value: "application/json;charset=UTF-8" }],
        body
      });
    };
    const shot = async name => {
      const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from(res.data, "base64"));
    };
    const pass = msg => console.log("  PASS " + msg);

    console.log("记录发布幂等键走查\n  浏览器：" + chrome + "\n  地址：" + BASE + "\n  截图：" + SHOTS);

    /* 1. 登录 + 空间 */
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

    /* 2. 挑一个有就绪计划的版本，并记下发布记录基线（收尾比对，证明零写入） */
    const picked = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const rows = await API.get("/api/versions/cross-project");
      const sorted = (rows || []).slice().sort((a, b) => (b.taskCount || 0) - (a.taskCount || 0));
      for(const row of sorted){
        if(!row.taskCount) continue;
        try{
          const plans = await API.get("/api/versions/" + row.versionId + "/release-plans");
          const plan = (plans || []).find(p => p.status === "ready");
          if(!plan) continue;
          const records = await API.get("/api/versions/" + row.versionId + "/release-records");
          return {
            versionId: row.versionId, versionName: row.versionName,
            planId: plan.id, planEnv: plan.environment || "production",
            baseline: (records || []).length
          };
        }catch(e){ /* 下一行 */ }
      }
      return null;
    })()`);
    assert(picked && picked.versionId && picked.planId, "演示空间没有「就绪计划 + 有工作项」的版本，无法走查");
    const V = picked.versionId, P = picked.planId;
    pass(`选定 ${picked.versionName} · 计划 ${P}（基线记录 ${picked.baseline} 条）`);

    /* 3. 拦截 POST /release：永不透传，按次数回 422 / 422 / 成功。
       api.js 的 withWorkspace 会给 URL 加 ?workspace=，正则必须容忍 query */
    const confirmUrl = /\/hourglass\/api\/versions\/[^/?]+\/release(\?|$)/;
    let attempts = [];
    const keys = [];
    call("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    cdp.ws.addEventListener("message", raw => {
      let msg; try{ msg = JSON.parse(raw.data); }catch(e){ return; }
      if(msg.method !== "Fetch.requestPaused") return;
      const p = msg.params;
      (async () => {
        try{
          const url = p.request.url, method = p.request.method;
          if(method === "POST" && confirmUrl.test(url)){
            let body = {};
            try{ body = JSON.parse(p.request.postData || "{}"); }catch(e){ /* 容错 */ }
            const n = keys.push(body.idempotencyKey);
            attempts.push(n);
            if(n <= 2) await fulfill(p.requestId, 200, { code: 422, message: "E2E 模拟失败：第 " + n + " 次提交被中断（幂等键应保留）" });
            else await fulfill(p.requestId, 200, { code: 0, message: "ok", data: {
              id: "RLFKE0000000000000000000000E2", versionId: V, reqId: picked.reqId || "",
              releaseNo: 99, environment: body.environment || "test", result: "success",
              operation: body.operation || "deploy", occurredAt: body.occurredAt || "",
              recordedAt: new Date().toISOString(), items: [], releaseProjectIds: []
            } });
            return;
          }
          await call("Fetch.continueRequest", { requestId: p.requestId });
        }catch(e){
          try{ await call("Fetch.continueRequest", { requestId: p.requestId }); }catch(e2){ /* noop */ }
        }
      })();
    });

    /* 4. 打开记录页；切到测试环境避开生产守卫（重复制品 / 先前生产事件） */
    await navigate(`${BASE}/index.html#/record?versionId=${V}&planId=${P}`);
    await waitFor(`document.body.dataset.view === "record" && !!document.querySelector('[data-rec-save]')`, "记录页表单", 25000);
    await waitFor(`!document.querySelector('[data-rec-save]').disabled`, "保存按钮可用", 20000);
    await evaluate(`(() => { const b = document.querySelector('[data-rec-env-val="test"]'); if(b) b.click(); return true; })()`);
    await evaluate(`(() => {
      const ta = document.querySelector("[data-rec-deviation]");
      if(!ta) return false;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), "value").set.call(ta, ${JSON.stringify(DEV)});
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    pass("记录页就绪（测试环境 + 偏差理由已填）");

    const clickSave = async () => {
      await evaluate(`(() => { const b = document.querySelector("[data-rec-save]"); b.click(); return !b.disabled; })()`);
    };
    const waitKeys = async (n, label, timeout = 25000) => {
      const deadline = Date.now() + timeout;
      while(Date.now() < deadline){
        if(keys.length >= n) return;
        await sleep(150);
      }
      throw new Error(`等待超时：${label}（已有 ${keys.length} 次确认请求）`);
    };

    /* 5. 第 1 次保存：被 422 拦下，页面停留，错误框可见 */
    await clickSave();
    await waitKeys(1, "第 1 次确认请求");
    await waitFor(`document.querySelector("#recError") && !document.querySelector("#recError").hidden`, "错误框显示", 15000);
    pass("第 1 次保存被模拟失败拦下，页面停留");
    await shot("01-首次失败");

    /* 6. 编辑发布时间后再保存：内容变了必须换新幂等键。
       datetime-local 的 valueAsNumber 按 UTC 解析，本地时区下会变成未来时间被校验拦下；
       这里按字符串分量用本地 Date 纯运算，全程不碰 UTC */
    await evaluate(`(() => {
      const el = document.querySelector("[data-rec-time]");
      const m = String(el.value || "").match(/^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})$/);
      if(!m) return false;
      const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
      d.setMinutes(d.getMinutes() - 1);
      const pad = n => (n < 10 ? "0" : "") + n;
      const v = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
        + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return v;
    })()`);
    await clickSave();
    await waitKeys(2, "第 2 次确认请求");
    assert(keys[1] && keys[0] && keys[1] !== keys[0],
      "编辑表单后幂等键未更换（重放会污染不同内容）：" + keys[0] + " vs " + keys[1]);
    pass("编辑后保存：幂等键已更换");

    /* 7. 不改任何内容再保存：同一内容必须复用同一键（网络抖动重试的核心保障） */
    await clickSave();
    await waitKeys(3, "第 3 次确认请求");
    assert(keys[2] === keys[1],
      "内容未变重试时幂等键被更换，重试会产生重复记录：" + keys[1] + " vs " + keys[2]);
    pass("未编辑重试：幂等键复用（服务端可幂等重放）");
    await shot("02-重试复用同键");

    /* 8. 第 3 次返回伪造成功：页面应提示成功并离开记录页 */
    await waitFor(`!document.querySelector('[data-rec-save]') || document.body.dataset.view !== "record"`, "成功后离开记录页", 20000);
    pass("伪造成功后正常收尾（toast + 离开）");

    /* 9. 零写入证明：记录数与基线一致，且没有 E2E 偏差文案入库 */
    const after = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const records = await API.get("/api/versions/${V}/release-records");
      return { count: (records || []).length,
        dev: (records || []).some(r => (r.deviationReason || "").indexOf("E2E 幂等键验证") >= 0
          || (r.items || []).some(it => (it.reason || "").indexOf("E2E 幂等键验证") >= 0)) };
    })()`);
    assert(after.count === picked.baseline,
      "发布记录数变化：" + picked.baseline + " → " + after.count + "（拦截失败，有真实写入）");
    assert(!after.dev, "发现 E2E 偏差文案入库（拦截失败）");
    pass("后端零写入：记录数 " + after.count + " 与基线一致，无 E2E 文案入库");

    /* 10. 控制台干净（422 是页面内消化，不产生 4xx 噪声） */
    const badReqs = cdp.events
      .filter(e => e.method === "Network.responseReceived" && e.params.response.status >= 400)
      .map(e => e.params.response.url);
    assert(!badReqs.length, "本页出现 4xx/5xx：" + JSON.stringify(badReqs.slice(0, 4)));
    const bad = cdp.takeExceptions();
    assert(!bad.length, "出现脚本异常：" + JSON.stringify(bad.slice(0, 2)));
    pass("接口无 4xx/5xx、无脚本异常");

    console.log("\n全部通过：10 断言 · 截图目录 " + SHOTS);
  }catch(err){
    try{
      const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      fs.writeFileSync(path.join(SHOTS, "FAIL-idem.png"), Buffer.from(res.data, "base64"));
    }catch(e2){ /* 截图失败不掩盖原始错误 */ }
    console.error("FAIL " + err.message);
    process.exitCode = 1;
  }finally{
    try{ if(child && child.pid) child.kill("SIGKILL"); }catch(e){ /* noop */ }
    try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(e){ /* noop */ }
  }
}

main();
