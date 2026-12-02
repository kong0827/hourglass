/* 测试计划圈选用例 · 服务端分页/筛选/跨页选择 · 真 Chrome + 本地栈
   前置：本地栈与演示数据；自建计划与 26 条用例，需求筛选复用现有分组，收尾删除自建数据。
   用法：E2E_BASE=http://127.0.0.1:8081/hourglass node tools/e2e/plan-pick-pagination.mjs */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const OUT_DIR = path.resolve(process.env.E2E_OUT || "docs/audit/prototypes/plan-pick-pagination-2026-12-01");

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
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.httpFails = []; this.netFails = []; this.reqUrls = new Map(); this.requests = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" "));
    }else if(msg.method === "Network.requestWillBeSent"){
      const url = msg.params.request && msg.params.request.url || "";
      this.reqUrls.set(msg.params.requestId, url);
      if(/\/api\/test-cases(?:\?|$)/.test(url)) this.requests.push({ url, body: msg.params.request.postData || "" });
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response;
      if(r && r.status >= 400 && /\/api\//.test(r.url)) this.httpFails.push(r.status + " " + r.url.split("?")[0]);
    }else if(msg.method === "Network.loadingFailed"){
      const p = msg.params;
      const url = this.reqUrls.get(p.requestId) || "";
      if(/\/api\//.test(url) && p.errorText && p.errorText !== "net::ERR_ABORTED") this.netFails.push(p.errorText + " " + url.split("?")[0]);
      this.reqUrls.delete(p.requestId);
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

fs.mkdirSync(OUT_DIR, { recursive: true });
const chrome = findChrome();
const port = 9251;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plan-pick-pagination-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else pass(msg); };
let planId = null;
const caseIds = [];
let api = null;

try{
  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  await cdp.send("Page.bringToFront", {}, sessionId);
  const call = (m, p) => cdp.send(m, p, sessionId);
  const evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const shot = async name => {
    const r = await call("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, "base64"));
    console.log("  SHOT " + path.join(OUT_DIR, name));
  };
  const login = async () => {
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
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
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 25000);
  };
  api = fn => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return (async () => { ${fn} })();
  })()`);

  console.log("圈选用例分页 E2E\n  地址：" + BASE + "\n  截图：" + OUT_DIR);
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await login();
  await call("Page.navigate", { url: BASE + "/#/testcases" });
  await waitFor("document.body.dataset.view === 'testcases'", "用例视图");
  await evaluate(`(() => { window.$ = id => document.getElementById(id); return true; })()`);
  await waitFor(`(() => { const s = document.getElementById('tcReq'); return !!s && [...s.options].some(o => o.value && !/^__/.test(o.value)); })()`, "项目下拉加载", 15000);
  const project = await evaluate(`(() => {
    const opt = [...document.getElementById('tcReq').options].find(o => o.value && !/^__/.test(o.value));
    return opt ? { id: opt.value, name: opt.textContent.trim() } : null;
  })()`);
  const projects = await evaluate(`[...document.getElementById('tcReq').options].filter(o => o.value && !/^__/.test(o.value)).map(o => ({ id: o.value, name: o.textContent.trim() }))`);
  if(!projects.length) throw new Error("没有可用项目");
  let reqId = null, plan = null, selectedProject = null;
  const stamp = Date.now().toString().slice(-7);
  for(const candidate of projects){
    try{
      plan = await api(`return await API.post("/api/test-plans", { reqId: ${JSON.stringify(candidate.id)}, name: "E2E 圈选计划 " + ${JSON.stringify(stamp)} });`);
      reqId = candidate.id;
      selectedProject = candidate;
      break;
    }catch(e){ /* 演示库只读项目不可写，换下一个可维护项目 */ }
  }
  planId = plan && plan.id;
  assert(!!(planId && selectedProject), "在可维护项目创建临时计划" + (selectedProject ? "：" + selectedProject.name : ""));
  if(!planId) throw new Error("没有可维护测试计划的项目");
  const created = await api(`const out = []; for(let i = 1; i <= 26; i++){
    out.push(await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 圈选用例 " + ${JSON.stringify(stamp)} + " " + String(i).padStart(2, "0"), priority: "P2", steps: [{ action: "打开页面", expected: "正常展示" }] }));
  } return out.map(c => ({ id: c.id, title: c.title }));`);
  created.forEach(c => caseIds.push(c.id));
  assert(caseIds.length === 26, "创建 26 条候选用例");
  const seedCase = created[0];
  const inPlan = await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases", { caseIds: [${JSON.stringify(seedCase.id)}] });`);
  assert(inPlan === 1, "预先加入 1 条用例，验证排除已在计划项");

  await evaluate(`import("./js/views/testcases.js").then(m => { m.openPlanInProject(${JSON.stringify(reqId)}, ${JSON.stringify(planId)}); return true; })`);
  await waitFor(`!!document.querySelector('#tcPlans [data-plan-pick]')`, "计划详情");
  const reqStart = cdp.requests.length;
  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-pick]').click(); return true; })()`);
  await waitFor(`!!document.querySelector('#dlgPlanPick.open') && document.querySelectorAll('#planPickList [data-pick-case]').length > 0`, "圈选弹窗首屏");
  const first = await waitFor(`document.querySelectorAll('#planPickList [data-pick-case]').length === 20 && !$('btnPlanPickNext').disabled && $('planPickDemand').options.length > 1`, "首屏 20 行与需求分组");
  const req0 = new URL(cdp.requests[reqStart].url);
  assert(first === true && req0.searchParams.get("limit") === "20" && req0.searchParams.get("offset") === "0", "首屏仅请求并渲染 20 条");
  assert(req0.searchParams.get("excludePlanId") === planId && !req0.searchParams.has("excludeIds"), "请求按计划排除已在计划用例，避免长 ID 列表");
  const info1 = await evaluate(`({ page: $('planPickPageInfo').textContent, rows: document.querySelectorAll('#planPickList [data-pick-case]').length, demandOptions: document.getElementById('planPickDemand').options.length })`);
  assert(info1.page.includes("1 /") && info1.demandOptions >= 2, "分页信息与需求分组已显示（" + info1.page + "）");
  assert(await evaluate(`[...document.querySelectorAll('#planPickList [data-pick-case]')].every(x => x.dataset.pickCase !== ${JSON.stringify(seedCase.id)})`), "已在计划用例不出现在候选中");
  await shot("01-plan-pick-first-page.png");

  const firstId = await evaluate(`document.querySelector('#planPickList [data-pick-case]').dataset.pickCase`);
  await evaluate(`(() => { document.querySelector('#planPickList [data-pick-case]').click(); return true; })()`);
  await evaluate(`(() => { $('btnPlanPickNext').click(); return true; })()`);
  await waitFor(`document.querySelectorAll('#planPickList [data-pick-case]').length > 0 && $('planPickPageInfo').textContent.includes('第 2 /')`, "第二页");
  const req2 = new URL(cdp.requests[cdp.requests.length - 1].url);
  assert(req2.searchParams.get("offset") === "20", "第二页请求 offset=20");
  const secondId = await evaluate(`document.querySelector('#planPickList [data-pick-case]').dataset.pickCase`);
  await evaluate(`(() => { document.querySelector('#planPickList [data-pick-case]').click(); return true; })()`);
  assert((await evaluate(`$('planPickCount').textContent`)).includes("已选 2 条"), "跨页选择累计 2 条");
  await evaluate(`(() => { $('btnPlanPickPrev').click(); return true; })()`);
  await waitFor(`$('planPickPageInfo').textContent.includes('第 1 /') && document.querySelector('#planPickList [data-pick-case="${firstId}"]')`, "返回第一页");
  assert(await evaluate(`document.querySelector('#planPickList [data-pick-case="${firstId}"]').checked`), "返回第一页保留已选状态");
  await shot("02-plan-pick-selection.png");

  const searchReqStart = cdp.requests.length;
  await evaluate(`(() => { const el = $('planPickSearch'); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(seedCase.title)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await waitFor(`$('planPickPageInfo').textContent.includes('当前筛选 0 条')`, "搜索无结果");
  const searchReq = new URL(cdp.requests[cdp.requests.length - 1].url);
  assert(cdp.requests.length > searchReqStart && searchReq.searchParams.get("q") === seedCase.title && searchReq.searchParams.get("offset") === "0", "搜索走服务端 q 并回到第一页");
  assert(await evaluate(`$('planPickList').textContent.includes('没有符合当前筛选条件')`), "筛选无结果显示可读空态");
  await evaluate(`(() => { const el = $('planPickSearch'); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify("E2E 圈选用例 " + stamp)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await waitFor(`$('planPickPageInfo').textContent.includes('当前筛选 25 条')`, "搜索命中 25 条");
  assert((await evaluate(`$('planPickCount').textContent`)).includes("已选 2 条"), "筛选后保留跨页选择");

  const demandId = await evaluate(`(() => { const el = $('planPickDemand'); return el.options.length > 1 ? el.options[1].value : ''; })()`);
  assert(!!demandId, "存在可用的需求筛选分组");
  await evaluate(`(() => { const el = $('planPickDemand'); el.value = ${JSON.stringify(demandId)}; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await waitFor(`!$('planPickDemand').disabled && document.querySelectorAll('#planPickList [data-pick-case], #planPickList .rep-empty').length > 0`, "需求筛选加载");
  const demandReq = new URL(cdp.requests[cdp.requests.length - 1].url);
  assert(demandReq.searchParams.get("demandId") === demandId, "需求筛选走服务端 demandId");
  await shot("03-plan-pick-filtered.png");

  await evaluate(`(() => { $('btnDoPlanPick').click(); return true; })()`);
  await waitFor(`!document.querySelector('#dlgPlanPick.open')`, "加入计划弹窗关闭");
  const detail = await api(`const d = await API.get("/api/test-plans/" + ${JSON.stringify(planId)}); d.cases = await API.getAllPages("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases"); return d;`);
  assert(detail.cases.length === 3 && detail.cases.some(c => c.caseId === firstId) && detail.cases.some(c => c.caseId === secondId), "跨页所选两条均加入计划（共 " + detail.cases.length + " 条）");

  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-pick]').click(); return true; })()`);
  await waitFor(`document.querySelectorAll('#planPickList [data-pick-case]').length > 0 && !$('planPickSearch').disabled`, "再次打开圈选");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(250);
  const mobile = await evaluate(`(() => {
    const box = document.querySelector('#dlgPlanPick .sheet');
    const tools = document.querySelector('#dlgPlanPick .plan-pick-tools');
    return { page: document.documentElement.scrollWidth - innerWidth, sheet: box.getBoundingClientRect().width, view: innerWidth, tools: tools.getBoundingClientRect().width, box: box.scrollWidth - box.clientWidth };
  })()`);
  assert(mobile.page === 0 && mobile.box === 0 && mobile.sheet <= mobile.view, "390 圈选弹窗无横向溢出（" + JSON.stringify(mobile) + "）");
  await shot("04-plan-pick-390.png");

  assert(cdp.errors.length === 0, "无页面异常（" + cdp.errors.slice(0, 2).join(" | ") + "）");
  assert(cdp.netFails.length === 0, "无网络失败（" + cdp.netFails.slice(0, 2).join(" | ") + "）");
  /* 本地旧库未建 AI 表，登录初始化已有两项无关 500，不纳入本功能验收。 */
  const unexpected = cdp.httpFails.filter(u => !/\/api\/ai\/(capabilities|config)$/.test(u));
  assert(unexpected.length === 0, "无非预期 4xx/5xx（" + unexpected.slice(0, 3).join(" | ") + "）");
}catch(e){
  failed++;
  console.log("  FAIL 运行中断：" + e.message);
}finally{
  if(api){
    if(planId) await api(`await API.del("/api/test-plans/" + ${JSON.stringify(planId)}); return true;`).catch(e => console.log("  note 删除计划：" + e.message));
    for(const id of caseIds) await api(`await API.del("/api/test-cases/" + ${JSON.stringify(id)}); return true;`).catch(() => {});
  }
  proc.kill("SIGKILL");
  await sleep(300);
  console.log(failed ? ("\n" + failed + " 项失败") : "\n全部通过");
  process.exit(failed ? 1 : 0);
}
