/* 全链路「下一步」手递手（批 1）：交付说明全部确认→去导出；已完成测试计划→去报告。
   记录发布保存后的「去确认交付说明」由 record-flow.mjs 的 8b 断言覆盖（需要真写一条发布事实）。

   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
       node tools/e2e/chain-next-step.mjs
   演示库没有「待确认交付说明」或「已完成计划」时对应段记为 SKIP；SKIP>0 默认非零退出，
   确实只想冒烟时用 E2E_ALLOW_SKIP=1 放行。 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const ALLOW_SKIP = process.env.E2E_ALLOW_SKIP === "1";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-chain-next-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium", "google-chrome", "chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener("message", ev => this.on(ev.data)); }
  on(raw){ let m; try{ m = JSON.parse(raw); }catch(e){ return; }
    if(m.id && this.pending.has(m.id)){ const p = this.pending.get(m.id); this.pending.delete(m.id);
      if(m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); return; }
    if(m.method === "Runtime.exceptionThrown") this.errors.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
    if(m.method === "Runtime.consoleAPICalled" && m.params.type === "error") this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
  }
  send(method, params = {}, sessionId){ const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}

let passed = 0, failed = 0, skipped = 0;
const ok = (cond, msg) => { if(cond){ passed++; console.log("  PASS " + msg); } else { failed++; console.log("  FAIL " + msg); } };
const skip = msg => { skipped++; console.log("  SKIP " + msg); };

async function main(){
  fs.mkdirSync(SHOTS, { recursive:true });
  console.log("全链路下一步手递手 E2E\n  地址：" + BASE + "\n  截图：" + SHOTS);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-chain-next-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1440,900", "about:blank"], { stdio:"ignore" });
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){ try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }catch(e){ await sleep(100); } }
    let version;
    for(let i = 0; i < 80 && !version; i++){ try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) version = await r.json(); }catch(e){ await sleep(200); } }
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); });
    const cdp = new Cdp(ws);
    const target = await cdp.send("Target.createTarget", { url:"about:blank" });
    const sid = (await cdp.send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
    for(const d of ["Page", "Runtime", "Log"]) await cdp.send(d + ".enable", {}, sid);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled:true }, sid).catch(() => {});
    const call = (m, p) => cdp.send(m, p, sid);
    const ev = async expr => { const r = await call("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true });
      if(r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined; };
    const waitFor = async (expr, label, timeout = 25000) => { const end = Date.now() + timeout; let last;
      while(Date.now() < end){ try{ last = await ev(expr); if(last) return last; }catch(e){ last = e.message; } await sleep(150); }
      throw new Error("timeout " + label + " " + JSON.stringify(last)); };
    const shot = async name => { await sleep(300); const r = await call("Page.captureScreenshot", { format:"png", fromSurface:true });
      fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, "base64")); console.log("  SHOT " + name); };

    await call("Emulation.setDeviceMetricsOverride", { width:1440, height:900, deviceScaleFactor:1, mobile:false });
    await call("Page.navigate", { url:BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await ev(`(() => { const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles:true })); };
      set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true; })()`);
    await waitFor("!location.pathname.endsWith('login.html')", "登录完成", 30000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 30000);
    await ev(`(async () => { const { API } = await import("./js/core/api.js");
      await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select", {}); return true; })()`);
    await call("Page.reload");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "固定空间 " + WS, 30000);

    /* 1. 交付说明：待确认 → 全部确认后 toast 给「去导出」，点了能打开导出弹窗 */
    const cand = await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const rows = await API.get("/api/versions/cross-project");
      return (rows||[]).filter(r => r.productionSuccessCount > 0).map(r => ({ id:r.versionId, name:r.versionName })); })()`);
    let pendingFound = null, confirmedFound = null;
    for(const v of cand){
      await call("Page.navigate", { url: BASE + "/#/delivery?versionId=" + encodeURIComponent(v.id) });
      try{
        await waitFor(`document.body.dataset.view === "delivery" && !!document.querySelector(".dl-banner")`, "交付说明", 20000);
        await sleep(500);
        const st = await ev(`(() => ({ accept: !!document.querySelector('[data-dl-act="accept-all"]'),
          unconfirm: !!document.querySelector('[data-dl-act="unconfirm"]') }))()`);
        if(st.accept){ pendingFound = v; console.log("  INFO 待确认版本：" + v.name); break; }
        if(st.unconfirm && !confirmedFound) confirmedFound = v;
      }catch(e){ /* 换下一个候选 */ }
    }
    /* 演示库可能已全部确认：撤回一段确认再复现待确认，验证完同名段会再次确认，净状态不变 */
    if(!pendingFound && confirmedFound){
      await call("Page.navigate", { url: BASE + "/#/delivery?versionId=" + encodeURIComponent(confirmedFound.id) });
      await waitFor(`document.body.dataset.view === "delivery" && !!document.querySelector('[data-dl-act="unconfirm"]')`, "已确认交付说明", 20000);
      await ev(`document.querySelector('[data-dl-act="unconfirm"]').click(); true`);
      await waitFor(`!!document.querySelector('[data-dl-act="accept-all"]')`, "撤回后待确认", 8000);
      pendingFound = confirmedFound;
      console.log("  INFO 撤回一段确认以复现待确认：" + confirmedFound.name);
    }
    if(!pendingFound){
      skip("演示库没有待确认的交付说明，跳过「全部确认→去导出」");
    }else{
      await ev(`document.querySelector('[data-dl-act="accept-all"]').click(); true`);
      const toast = await waitFor(`(() => {
        const b = [...document.querySelectorAll(".toast button")].find(x => /去导出/.test(x.textContent));
        return b ? { label:b.textContent.trim(), text:b.closest(".toast").innerText.replace(/\\s+/g," ") } : false;
      })()`, "toast 去导出", 8000);
      ok(toast.label === "去导出", "全部确认后 toast 提供「去导出」");
      await shot("chain-delivery-confirm-1440.png");
      await ev(`(() => {
        const b = [...document.querySelectorAll(".toast button")].find(x => /去导出/.test(x.textContent));
        if(b) b.click();
        return true;
      })()`);
      const dlg = await waitFor(`(() => { const d = document.getElementById("dlExportBody"); return !!d && !!d.offsetParent; })()`, "导出弹窗", 5000);
      ok(dlg, "点「去导出」打开导出弹窗");
      await shot("chain-delivery-export-1440.png");
    }

    /* 2. 已完成测试计划：详情保留「去报告」，点了切到报告页签并落在计划所属项目 */
    await call("Page.navigate", { url: BASE + "/#/testcases?mode=plans" });
    await waitFor(`document.body.dataset.view === "testcases"`, "测试域", 30000);
    await sleep(1000);
    const donePlan = await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const reqs = await API.getAllPages("/api/reqs");
      for(const r of (reqs||[])){
        const rows = await API.getAllPages("/api/test-plans", { reqId:r.id });
        const done = (rows||[]).find(p => p.status === "done");
        if(done) return { id:done.id, name:done.name, project:r.name };
      }
      return null; })()`);
    if(!donePlan){
      skip("演示库没有已完成的测试计划，跳过「已完成计划→去报告」");
    }else{
      console.log("  INFO 已完成计划：" + donePlan.project + " / " + donePlan.name);
      await ev(`import("./js/views/testcases.js").then(m => m.openPlanDetail(${JSON.stringify(donePlan.id)}))`);
      await waitFor(`!!document.querySelector("#tcPlans [data-plan-report]")`, "去报告按钮", 15000);
      const bar = await ev(`document.querySelector("#tcPlans .plan-next").innerText.replace(/\\s+/g, " ")`);
      ok(/去报告/.test(bar), "已完成计划保留「去报告」出口");
      await shot("chain-plan-done-1440.png");
      await ev(`document.querySelector("#tcPlans [data-plan-report]").click(); true`);
      const rep = await waitFor(`(() => { const v = document.getElementById("view-testcases");
        return v && v.classList.contains("rep-mode") && !!document.querySelector("#tcReport"); })()`, "报告页签", 20000);
      ok(rep, "点「去报告」进入报告页签");
      const scope = await ev(`(() => { const s = document.getElementById("tcReq");
        return s && s.selectedIndex >= 0 ? s.options[s.selectedIndex].textContent.trim() : ""; })()`);
      ok(scope === donePlan.project, "报告范围落在计划所属项目：" + scope);
      await shot("chain-plan-report-1440.png");
    }

    if(cdp.errors.length) console.log("  INFO console 错误：" + JSON.stringify(cdp.errors.slice(0, 5)));
    console.log("结果：PASS " + passed + " / FAIL " + failed + " / SKIP " + skipped
      + (skipped && !ALLOW_SKIP ? "（SKIP 视为未通过；E2E_ALLOW_SKIP=1 可放行）" : ""));
    if(failed || (skipped && !ALLOW_SKIP)) process.exitCode = 1;
  }finally{
    try{ child.kill(); }catch(e){}
  }
}
main().catch(e => { console.error("FAIL " + e.message); process.exitCode = 1; });
