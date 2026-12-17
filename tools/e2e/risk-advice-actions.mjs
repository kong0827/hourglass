/* 风险登记页 · AI 风险建议动作反馈 E2E（真 Chrome + 本地栈）
   覆盖：
   1. 忽略建议后在 toast 上直接撤销，建议卡原位恢复；
   2. 收起本次建议可撤销恢复；
   3. 登记风险后可一键「查看风险」打开刚登记的风险详情。
   用法：E2E_BASE=http://127.0.0.1:8081/hourglass node tools/e2e/risk-advice-actions.mjs
   运行后自动 restore 忽略状态并删除本次登记的风险。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-risk-advice-"));
const STAMP = Date.now().toString().slice(-7);

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
  ].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.httpErrors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" ").slice(0, 220));
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url || "").indexOf("favicon") < 0){
        this.httpErrors.push(r.status + " " + msg.params.type + " " + r.url);
      }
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

let failed = 0, passed = 0;
const pass = m => { passed++; console.log("  PASS " + m); };
const fail = m => { failed++; console.log("  FAIL " + m); };
const assert = (cond, msg) => { if(cond) pass(msg); else fail(msg); };

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-risk-chrome-"));
  const child = spawn(chrome, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"
  ], { stdio: "ignore" });
  let cdp, evaluate, waitFor, shot, navigate, call;
  const cleanup = { insightKeys: [], riskIds: [] };
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 120 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }
      catch(e){ await sleep(100); }
    }
    if(!port) throw new Error("Chrome 调试端口未就绪");
    const version = await (async () => {
      const deadline = Date.now() + 15000;
      while(Date.now() < deadline){
        try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) return r.json(); }catch(e){ /* wait */ }
        await sleep(200);
      }
      throw new Error("Chrome DevTools 未就绪");
    })();
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
    cdp = new Cdp(ws);
    const target = await cdp.send("Target.createTarget", { url: "about:blank" });
    const sessionId = (await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
    for(const domain of ["Page", "Runtime", "Network"]) await cdp.send(`${domain}.enable`, {}, sessionId);
    call = (method, params) => cdp.send(method, params, sessionId);
    evaluate = async expression => {
      const res = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if(res.exceptionDetails){
        const d = res.exceptionDetails;
        throw new Error("执行失败：" + ((d.exception && d.exception.description) || d.text));
      }
      return res.result ? res.result.value : undefined;
    };
    waitFor = async (expression, label, timeout = 20000) => {
      const deadline = Date.now() + timeout; let last;
      while(Date.now() < deadline){
        try{ last = await evaluate(expression); if(last) return last; }catch(e){ last = e.message; }
        await sleep(150);
      }
      throw new Error(`等待超时：${label}（最后：${JSON.stringify(last)}）`);
    };
    navigate = async url => {
      await call("Page.navigate", { url });
      await waitFor("document.readyState === 'complete'", "加载 " + url, 25000);
    };
    shot = async name => {
      const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      fs.writeFileSync(path.join(SHOTS, /\.png$/i.test(name) ? name : name + ".png"), Buffer.from(res.data, "base64"));
    };
    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    console.log("风险建议动作反馈 E2E\n  地址：" + BASE + "\n  截图：" + SHOTS);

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
    await navigate(BASE + "/index.html#/riskregister");
    await waitFor(`document.body.dataset.view === "riskregister" && document.querySelectorAll("#riskAiAdvice .ai-advice-item").length >= 1`, "风险建议卡加载", 25000);
    await sleep(300);

    const key = await evaluate(`document.querySelector("#riskAiAdvice .ai-advice-item").getAttribute("data-rk-ai-item")`);
    assert(!!key, "拿到第一条风险建议：" + key);

    /* ---------- 1. 忽略 → toast 撤销 ---------- */
    await evaluate(`(() => { document.querySelector("#riskAiAdvice [data-rk-ai-ignore=" + JSON.stringify(${JSON.stringify(key)}) + "]").click(); return true; })()`);
    await waitFor(`!document.querySelector("#riskAiAdvice [data-rk-ai-item=" + JSON.stringify(${JSON.stringify(key)}) + "]")`, "忽略后建议卡移除", 12000);
    const igToast = await waitFor(`(() => {
      const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => ((x.querySelector(".tmsg") || {}).textContent || "").indexOf("已忽略这条建议") >= 0);
      return t ? { msg: t.querySelector(".tmsg").textContent, act: (t.querySelector(".tact") || {}).textContent || "" } : null;
    })()`, "忽略 toast", 8000);
    assert(igToast.act === "撤销", "忽略 toast 带「撤销」入口：" + JSON.stringify(igToast));
    await shot("R1-ignore-toast.png");
    cleanup.insightKeys.push(key);
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => ((x.querySelector(".tmsg") || {}).textContent || "").indexOf("已忽略这条建议") >= 0); t.querySelector(".tact").click(); return true; })()`);
    await waitFor(`!!document.querySelector("#riskAiAdvice [data-rk-ai-item=" + JSON.stringify(${JSON.stringify(key)}) + "]")`, "撤销后建议卡原位恢复", 12000);
    pass("忽略后可在 toast 直接撤销并恢复建议卡");

    /* ---------- 2. 收起本次建议 → 撤销 ---------- */
    await evaluate(`(() => { document.querySelector("#riskAiAdvice [data-rk-ai-dismiss]").click(); return true; })()`);
    await waitFor(`!document.querySelector("#riskAiAdvice [data-rk-ai-item]")`, "收起后建议卡隐藏", 8000);
    const dsToast = await waitFor(`(() => {
      const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => ((x.querySelector(".tmsg") || {}).textContent || "").indexOf("已收起本次风险建议") >= 0);
      return t ? { msg: t.querySelector(".tmsg").textContent, act: (t.querySelector(".tact") || {}).textContent || "" } : null;
    })()`, "收起 toast", 8000);
    assert(dsToast.act === "撤销", "收起 toast 带「撤销」入口");
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => ((x.querySelector(".tmsg") || {}).textContent || "").indexOf("已收起本次风险建议") >= 0); t.querySelector(".tact").click(); return true; })()`);
    await waitFor(`!!document.querySelector("#riskAiAdvice [data-rk-ai-item=" + JSON.stringify(${JSON.stringify(key)}) + "]")`, "撤销收起后建议卡恢复", 8000);
    pass("收起建议可撤销并恢复");

    /* ---------- 3. 登记风险 → 查看风险 ---------- */
    const riskTitle = "E2E风险登记-" + STAMP;
    await evaluate(`(() => { document.querySelector("#riskAiAdvice [data-rk-ai-register=" + JSON.stringify(${JSON.stringify(key)}) + "]").click(); return true; })()`);
    await waitFor(`!!document.querySelector(".rk-form [data-rk-f='title']")`, "风险预填表单打开", 8000);
    await evaluate(`(() => {
      const el = document.querySelector(".rk-form [data-rk-f='title']");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(riskTitle)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await evaluate(`(() => { document.querySelector(".rk-sheet [data-rk-save]").click(); return true; })()`);
    const saveToast = await waitFor(`(() => {
      const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => ((x.querySelector(".tmsg") || {}).textContent || "").indexOf("风险已登记") >= 0);
      return t ? { msg: t.querySelector(".tmsg").textContent, act: (t.querySelector(".tact") || {}).textContent || "" } : null;
    })()`, "登记成功 toast", 12000);
    assert(saveToast.act === "查看风险", "登记成功 toast 带「查看风险」入口：" + JSON.stringify(saveToast));
    await shot("R2-register-toast.png");
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => ((x.querySelector(".tmsg") || {}).textContent || "").indexOf("风险已登记") >= 0); t.querySelector(".tact").click(); return true; })()`);
    await waitFor(`(() => { const el = document.querySelector(".rk-sheet [data-rk-f='title']"); return !!(el && el.value === ${JSON.stringify(riskTitle)}); })()`, "查看风险打开新登记的风险详情", 10000);
    pass("登记后可一键查看刚登记的风险详情");
    const createdId = await evaluate(`(() => { const m = String(location.hash || "").match(/risk=([^&]+)/); return m ? decodeURIComponent(m[1]) : ""; })()`);
    if(createdId) cleanup.riskIds.push(createdId);
    assert(!!createdId, "能定位到新登记风险 ID：" + createdId);
    await shot("R3-created-risk-open.png");
    await evaluate(`(() => { const b = document.querySelector(".rk-sheet [data-rk-cancel]"); if(b) b.click(); return true; })()`);

    if(cdp.errors.length || cdp.httpErrors.length){
      failed++;
      console.log("  FAIL 控制台/网络错误 " + (cdp.errors.length + cdp.httpErrors.length) + " 条");
      cdp.errors.slice(0, 6).forEach(e => console.log("    " + e.slice(0, 220)));
      cdp.httpErrors.slice(0, 6).forEach(e => console.log("    HTTP " + e));
    }else pass("无控制台/网络错误");
  }catch(err){
    failed++;
    console.log("  ERROR " + (err && err.stack || err));
  }finally{
    try{
      if(cleanup.insightKeys.length || cleanup.riskIds.length){
        for(const key of cleanup.insightKeys){
          await evaluate(`import("./js/core/api.js").then(({API}) => API.post("/api/ai/insights/action/restore", { insightKey: ${JSON.stringify(key)} })).catch(() => null)`);
        }
        for(const id of cleanup.riskIds){
          await evaluate(`import("./js/core/api.js").then(({API}) => API.del("/api/project-risks/" + encodeURIComponent(${JSON.stringify(id)})).catch(() => null))`);
        }
        console.log("  已清理洞察状态与本次登记的风险");
      }
    }catch(e){ console.log("  WARN 清理异常：" + e.message); }
    try{ cdp && cdp.ws.close(); }catch(e){ /* noop */ }
    try{ child && child.kill("SIGKILL"); }catch(e){ /* noop */ }
    try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(e){ /* noop */ }
  }
}
await main();
console.log(failed ? ("\n失败 " + failed + " 项") : ("\n全部通过（" + passed + " 条断言）"));
process.exit(failed ? 1 : 0);
