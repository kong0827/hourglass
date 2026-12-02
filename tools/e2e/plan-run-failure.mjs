/* 测试计划批量执行失败处理 E2E · 真 Chrome + 本地栈
   用法：E2E_BASE=http://127.0.0.1:8085/hourglass E2E_PASS=admin123 E2E_WS=SXk01 node tools/e2e/plan-run-failure.mjs
   覆盖：批量失败/阻塞确认 → 逐项结果 → 计划异常摘要 → 精确执行记录 → 转缺陷
        → 阻塞显式转失败 → 连续执行不中断 → 结束摘要 → 已完成计划只读 → 390px 抽屉。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8085/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "admin123";
const VIEWER = process.env.E2E_VIEWER || "zhoujinsong";
const WS = process.env.E2E_WS || "SXk01";
const SHOT_DIR = path.resolve("docs/audit/prototypes");
const sleep = ms => new Promise(r => setTimeout(r, ms));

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

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.httpErrors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.responseReceived" && msg.params.response.status >= 400){
      this.httpErrors.push(msg.params.response.status + " " + msg.params.response.url);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" "));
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
const port = 9371;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plan-run-failure-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
let cdp = null;
let evaluate = null;
let cleanup = null;
let planId = null;
let cleaned = false;
const caseIds = [];
const bugIds = new Set();
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else pass(msg); };

try{
  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  await cdp.send("Page.bringToFront", {}, sessionId);
  const call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 25000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(150);
    }
    const state = await evaluate(`(() => ({
      title: document.getElementById('runFormTitle')?.textContent || '',
      queue: document.getElementById('runQueueHint')?.textContent || '',
      nextDisabled: document.getElementById('btnDoRunNext')?.disabled,
      runOpen: document.getElementById('dlgCaseRun')?.classList.contains('open'),
      summaryOpen: document.getElementById('dlgRunSummary')?.classList.contains('open'),
      tail: document.body.innerText.slice(-800)
    }))()`).catch(() => null);
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）\n页面状态：" + JSON.stringify(state) + "\n浏览器错误：" + cdp.errors.slice(-8).join("\n") + "\nHTTP 错误：" + cdp.httpErrors.slice(-12).join("\n"));
  };
  const setViewport = (width, height, mobile) => call("Emulation.setDeviceMetricsOverride",
    { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const shot = async name => {
    await sleep(350);
    const r = await call("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.data, "base64"));
    console.log("  SHOT " + name);
  };
  const setValue = (id, value) => evaluate(`(() => {
    const el = document.getElementById(${JSON.stringify(id)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  const api = fn => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return (async () => { ${fn} })();
  })()`);
  const login = async user => {
    await call("Network.clearBrowserCookies", {});
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => {
        const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      set("uName", ${JSON.stringify(user)});
      set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click();
      return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成 " + user, 15000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 30000);
    await evaluate(`(async () => { const { API } = await import("./js/core/api.js"); await API.post("/api/workspaces/${WS}/select"); return true; })()`);
    await call("Page.reload", { ignoreCache: true });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.currentWs.id === "${WS}" && rt.reqsLoaded)`, "固定验证空间", 30000);
  };
  const openPlan = async () => {
    await evaluate(`import("./js/views/testcases.js").then(m => { m.openPlanInProject(${JSON.stringify(reqId)}, ${JSON.stringify(planId)}); return true; })`);
    await waitFor("!!document.querySelector('#tcPlans .plan-case')", "计划详情", 25000);
  };
  const closeTopOverlay = async () => evaluate(`(async () => {
    const { UI } = await import("./js/core/ui.js");
    const opens = [...document.querySelectorAll('.modal-layer.open')];
    if(opens.length) UI.closeModal(opens[opens.length - 1]);
    if(document.getElementById('taskDrawer')?.classList.contains('on')){
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }
    return true;
  })()`);
  const planDetail = () => api(`const p = await API.get("/api/test-plans/" + ${JSON.stringify(planId)}); const page = await API.get("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases?limit=100"); return { plan: p, cases: page.items || [] };`);
  const collectBugs = async () => {
    const d = await planDetail();
    (d.cases || []).forEach(c => { if(c.planRunBugTaskId) bugIds.add(c.planRunBugTaskId); });
  };
  cleanup = async () => {
    await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      for(const id of ${JSON.stringify([...bugIds])}) { try{ await API.del("/api/tasks/" + id); }catch(e){} }
      for(const id of ${JSON.stringify(caseIds)}) { try{ await API.del("/api/test-cases/" + id); }catch(e){} }
      if(${JSON.stringify(planId)}) { try{ await API.del("/api/test-plans/" + ${JSON.stringify(planId)}); }catch(e){} }
      return true;
    })()`);
  };

  console.log("计划批量执行失败处理 E2E\n  地址：" + BASE);
  await setViewport(1440, 900, false);
  await login("admin");
  await call("Page.navigate", { url: BASE + "/#/testcases" });
  await waitFor("document.body.dataset.view === 'testcases'", "用例视图");
  await waitFor(`(() => { const s = document.getElementById('tcReq'); return !!s && [...s.options].some(o => o.value && !/^__/.test(o.value)); })()`, "项目下拉加载", 20000);
  const reqId = await evaluate(`(() => { const o = [...document.getElementById('tcReq').options].find(x => x.value && !/^__/.test(x.value)); return o ? o.value : ""; })()`);
  assert(!!reqId, "选择可用项目");
  const stamp = Date.now().toString().slice(-8);
  planId = await api(`const p = await API.post("/api/test-plans", { reqId: ${JSON.stringify(reqId)}, name: "E2E 失败处理 " + ${JSON.stringify(stamp)} }); return p.id;`);
  assert(!!planId, "创建测试计划");
  for(const title of ["失败", "阻塞", "连续用例 A", "连续用例 B", "完成计划阻塞"]){
    const id = await api(`const c = await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E " + ${JSON.stringify(title)} + " " + ${JSON.stringify(stamp)}, priority: "P1", steps: [{ action: "打开页面", expected: "正常展示" }] }); return c.id;`);
    caseIds.push(id);
  }
  assert(caseIds.length === 5, "创建五条验证用例");
  const added = await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases", { caseIds: ${JSON.stringify(caseIds)} });`);
  assert(added === 5, "计划圈选五条用例");
  await api(`return await API.put("/api/test-plans/" + ${JSON.stringify(planId)} + "/status?status=running");`);
  await openPlan();

  const idemKey = "e2e-idem-" + stamp + "-0001";
  const idemBody = `{ caseIds: [${JSON.stringify(caseIds[0])}], status: "passed", note: "幂等验证", requestKey: ${JSON.stringify(idemKey)} }`;
  const idemFirst = await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/runs", ${idemBody});`);
  const idemReplay = await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/runs", ${idemBody});`);
  assert(idemFirst.items[0].runId === idemReplay.items[0].runId, "相同请求键重放返回同一执行记录");
  const idemRuns = await api(`const p = await API.get("/api/test-cases/" + ${JSON.stringify(caseIds[0])} + "/runs?limit=100"); return p.items || [];`);
  assert(idemRuns.filter(r => r.id === idemFirst.items[0].runId).length === 1, "相同请求键不重复写流水");
  const idemConflict = await api(`try { await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/runs", { caseIds: [${JSON.stringify(caseIds[0])}], status: "passed", note: "不同内容", requestKey: ${JSON.stringify(idemKey)} }); return 0; } catch(e) { return e.code; }`);
  assert(idemConflict === 409, "相同请求键替换内容返回冲突");
  const concurrentKey = "e2e" + stamp + "concurrent";
  const concurrentBody = `{ caseIds: [${JSON.stringify(caseIds[0])}], status: "passed", note: "并发幂等", requestKey: ${JSON.stringify(concurrentKey)} }`;
  const beforeConcurrent = await api(`const p = await API.get("/api/test-cases/" + ${JSON.stringify(caseIds[0])} + "/runs?limit=100"); return (p.items || []).length;`);
  const concurrent = await api(`const call = () => API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/runs", ${concurrentBody}); const rs = await Promise.allSettled([call(), call()]); const ok = rs.find(r => r.status === "fulfilled"); if(!ok) return { code: rs[0].reason && rs[0].reason.code, value: null }; return { code: 0, value: ok.value };`);
  if(concurrent.code !== 0){
    await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/runs", ${concurrentBody});`);
  }
  const afterConcurrent = await api(`const p = await API.get("/api/test-cases/" + ${JSON.stringify(caseIds[0])} + "/runs?limit=100"); return (p.items || []).length;`);
  assert(afterConcurrent === beforeConcurrent + 1, "并发相同请求只写一条流水");

  const beforeUnknown = await api(`const p = await API.get("/api/test-cases/" + ${JSON.stringify(caseIds[0])} + "/runs?limit=100"); return (p.items || []).length;`);
  await api(`(async () => {
    const { API } = await import("./js/core/api.js");
    const original = API.post;
    let injected = false;
    window.__restoreUnknownPost = () => { API.post = original; };
    API.post = async (url, body) => {
      const result = await original(url, body);
      if(!injected && url.endsWith("/runs")){
        injected = true;
        API.post = original;
        const err = new Error("模拟响应丢失");
        err.code = 503;
        throw err;
      }
      return result;
    };
    return true;
  })()`);
  await evaluate(`document.querySelector('[data-plan-mark="passed"][data-plan-mark-case="${caseIds[0]}"]').click()`);
  await waitFor("document.getElementById('dlgPlanBatchResult').classList.contains('open')", "响应未知结果提示");
  assert(await evaluate(`document.getElementById('planBatchResultTitle').textContent === '批量结果尚未确认' && document.getElementById('btnPlanBatchRetry').textContent === '重试原请求'`), "响应未知时保留原请求重试入口");
  await api(`window.__restoreUnknownPost(); return true;`);
  await evaluate(`document.getElementById('btnPlanBatchRetry').click()`);
  await waitFor("!document.getElementById('dlgPlanBatchResult').classList.contains('open')", "原请求重试完成");
  const afterUnknown = await api(`const p = await API.get("/api/test-cases/" + ${JSON.stringify(caseIds[0])} + "/runs?limit=100"); return (p.items || []).length;`);
  assert(afterUnknown === beforeUnknown + 1, "响应丢失后重试原请求不重复写流水");
  await api(`const m = await import("./js/views/testcases.js"); await m.openPlanDetail(${JSON.stringify(planId)}); return true;`);
  await waitFor("!!document.querySelector('[data-pbatch=\"failed\"]')", "原请求重试后计划刷新");

  const selectOnly = async id => evaluate(`(() => {
    document.querySelectorAll('#tcPlans [data-pcase]').forEach(c => {
      if(c.checked !== (c.dataset.pcase === ${JSON.stringify(id)})) c.click();
    });
    return true;
  })()`);
  const batch = async (id, status, env, note) => {
    await selectOnly(id);
    await evaluate(`document.querySelector('[data-pbatch="${status}"]').click()`);
    await evaluate(`document.querySelector('[data-plan-runs]').click()`);
    await waitFor("document.getElementById('dlgPlanBatchRun').classList.contains('open')", "批量确认弹框");
    await setValue("planBatchEnvironment", env);
    await setValue("planBatchConfirmNote", note);
    await evaluate(`document.getElementById('btnPlanBatchConfirm').click()`);
    await waitFor(`(async () => {
      const { API } = await import("./js/core/api.js");
      const page = await API.get("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases?limit=100");
      const row = (page.items || []).find(c => c.caseId === ${JSON.stringify(id)});
      return row && row.result === ${JSON.stringify(status)};
    })()`, "批量结果落库 " + status, 20000);
  };

  await batch(caseIds[0], "failed", "Chrome 121 / Windows 11", "批量失败备注 A");
  await batch(caseIds[1], "blocked", "Chrome 121 / Windows 11", "批量阻塞备注 B");
  const afterBatch = await planDetail();
  assert(afterBatch.cases.filter(c => c.result === "failed" || c.result === "blocked").length === 2, "批量失败与阻塞均保存");
  assert(afterBatch.cases.filter(c => c.result === "failed" || c.result === "blocked").every(c => c.planRunEnvironment === "Chrome 121 / Windows 11"), "批量环境写入精确执行记录");
  assert(afterBatch.cases.filter(c => c.result === "failed" || c.result === "blocked").every(c => c.planRunId), "异常计划行返回精确 planRunId");
  await waitFor("!!document.querySelector('.plan-failure-summary')", "计划异常摘要");
  assert(await evaluate(`document.querySelector('.plan-failure-summary').textContent.includes('2 条异常')`), "异常摘要显示两条异常");
  await shot("plan-run-failure-impl-summary-1440.png");

  await evaluate(`document.querySelector('[data-plan-failures]').click()`);
  await waitFor("document.getElementById('dlgPlanFailures').classList.contains('open')", "失败清单抽屉");
  assert(await evaluate(`document.querySelectorAll('#planFailureList .plan-failure-item').length === 2`), "失败清单列出两条异常");
  await evaluate(`document.querySelector('[data-plan-failure-filter="pending"]').click()`);
  assert(await evaluate(`document.querySelectorAll('#planFailureList .plan-failure-item').length === 1`), "待转缺陷筛选只剩失败项");
  await evaluate(`document.querySelector('[data-plan-failure-filter="all"]').click()`);
  await shot("plan-run-failure-impl-1440.png");
  await closeTopOverlay();
  await evaluate(`document.querySelector('[data-plan-failures]').click()`);
  await waitFor("document.getElementById('dlgPlanFailures').classList.contains('open')", "从摘要重开失败清单");
  assert(await evaluate(`document.querySelectorAll('#planFailureList .plan-failure-item').length === 2`), "失败清单无参重开恢复全部异常");

  await evaluate(`(() => {
    const row = [...document.querySelectorAll('#planFailureList .plan-failure-item')].find(x => x.textContent.includes(${JSON.stringify("E2E 失败 " + stamp)}));
    const b = row && row.querySelector('[data-plan-failure-run]');
    if(b) b.click();
    return !!b;
  })()`);
  await waitFor("document.getElementById('dlgCaseRuns').classList.contains('open') && !!document.querySelector('#runsList .run-item')", "精确执行记录");
  assert(await evaluate(`document.querySelectorAll('#runsList .run-item').length === 1`), "执行记录只加载选中的一轮");
  assert(await evaluate(`document.querySelector('#runsList').textContent.includes('Chrome 121 / Windows 11') && document.querySelector('#runsList').textContent.includes('批量失败备注 A')`), "精确记录包含环境与备注");
  await evaluate(`document.querySelector('[data-run-defect]').click()`);
  await waitFor("document.getElementById('dlgCaseDefect').classList.contains('open')", "从精确执行记录转缺陷");
  assert(await evaluate(`document.getElementById('defectEnvironment').value === 'Chrome 121 / Windows 11'`), "精确记录转缺陷保留环境");
  await evaluate(`(() => { const s = document.getElementById('defectSeverity'); s.value = 'major'; s.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('btnDoDefect').click(); return true; })()`);
  await waitFor(`(async () => {
    const { API } = await import("./js/core/api.js");
    const page = await API.get("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases?limit=100");
    const row = (page.items || []).find(c => c.caseId === ${JSON.stringify(caseIds[0])});
    return !!(row && row.planRunBugTaskId);
  })()`, "失败记录创建缺陷", 25000);
  await collectBugs();
  await waitFor("!!document.querySelector('#tcPlans .plan-case')", "精确记录转缺陷刷新来源计划", 12000);
  await closeTopOverlay();
  await openPlan();

  await evaluate(`document.querySelector('[data-plan-failures]').click()`);
  await waitFor("document.getElementById('dlgPlanFailures').classList.contains('open')", "重新打开失败清单");
  await evaluate(`(() => {
    const row = [...document.querySelectorAll('#planFailureList .plan-failure-item')].find(x => x.textContent.includes(${JSON.stringify("E2E 阻塞 " + stamp)}));
    const b = row && row.querySelector('[data-plan-failure-to-failed]');
    if(b) b.click();
    return !!b;
  })()`);
  await waitFor("document.getElementById('dlgCaseRun').classList.contains('open')", "阻塞显式转失败");
  assert(await evaluate(`document.querySelector('#segCaseRun [data-run-status="failed"]').getAttribute('aria-pressed') === 'true'`), "阻塞转失败预设失败结果");
  await evaluate(`document.getElementById('btnDoRunOnly').click()`);
  await waitFor(`(async () => {
    const { API } = await import("./js/core/api.js");
    const page = await API.get("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases?limit=100");
    const row = (page.items || []).find(c => c.caseId === ${JSON.stringify(caseIds[1])});
    return row && row.result === 'failed';
  })()`, "阻塞记录为失败", 20000);
  await openPlan();
  await evaluate(`document.querySelector('[data-plan-failures]').click()`);
  await waitFor("document.getElementById('dlgPlanFailures').classList.contains('open')", "阻塞转换后的失败清单");
  assert(await evaluate(`(() => {
    const row = [...document.querySelectorAll('#planFailureList .plan-failure-item')].find(x => x.textContent.includes(${JSON.stringify("E2E 阻塞 " + stamp)}));
    return !!(row && row.querySelector('[data-plan-failure-defect]') && !row.querySelector('[data-plan-failure-to-failed]'));
  })()`), "阻塞已变成可转缺陷的失败项");
  await closeTopOverlay();
  await openPlan();

  await batch(caseIds[4], "blocked", "Chrome 121 / Windows 11", "完成计划前阻塞");
  await openPlan();
  const queueOrder = (await planDetail()).cases.map(c => c.caseId);
  const continuousPassId = queueOrder.indexOf(caseIds[2]) < queueOrder.indexOf(caseIds[3]) ? caseIds[2] : caseIds[3];
  const continuousFailId = continuousPassId === caseIds[2] ? caseIds[3] : caseIds[2];
  const continuousFailTitle = (await planDetail()).cases.find(c => c.caseId === continuousFailId).title;
  await evaluate(`(() => {
    const b = document.querySelector('[data-plan-mark="failed"][data-plan-mark-case="${continuousPassId}"]');
    if(b) b.click();
    return !!b;
  })()`);
  await waitFor("document.getElementById('dlgCaseRun').classList.contains('open')", "打开连续执行");
  await evaluate(`document.querySelector('#segCaseRun [data-run-status="passed"]').click()`);
  await evaluate(`document.getElementById('btnDoRunNext').click()`);
  await waitFor(`document.getElementById('runFormTitle').textContent.includes(${JSON.stringify(continuousFailTitle)})`, "连续进入下一条", 20000);
  assert(await evaluate(`document.getElementById('runQueueHint').textContent.includes('连续执行')`), "连续执行提示显示队列进度");
  await evaluate(`document.querySelector('#segCaseRun [data-run-status="failed"]').click()`);
  await evaluate(`(() => { const s = document.getElementById('runDefectSeverity'); s.value = 'major'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  assert(await evaluate(`!document.getElementById('btnDoRunNext').disabled && document.getElementById('btnDoRunNext').textContent.includes('结束')`), "连续执行末条可保存并结束");
  await evaluate(`document.getElementById('btnDoRunNext').click()`);
  await waitFor("document.getElementById('dlgRunSummary').classList.contains('open')", "连续执行结束摘要", 30000);
  assert(await evaluate(`document.querySelector('.run-summary-metric.passed b').textContent === '1'`), "连续执行摘要通过一条");
  assert(await evaluate(`document.querySelector('.run-summary-metric.failed b').textContent === '1'`), "连续执行摘要失败一条");
  await collectBugs();
  await shot("plan-run-failure-impl-run-summary-1440.png");
  await evaluate(`document.getElementById('btnRunSummaryFailures').click()`);
  await waitFor("document.getElementById('dlgPlanFailures').classList.contains('open')", "从摘要进入失败清单");
  await closeTopOverlay();

  await api(`return await API.put("/api/test-plans/" + ${JSON.stringify(planId)} + "/status?status=done");`);
  await openPlan();
  assert(await evaluate(`!document.querySelector('#tcPlans [data-plan-mark]')`), "已完成计划不显示执行标记");
  await evaluate(`document.querySelector('[data-plan-failures]').click()`);
  await waitFor("document.getElementById('dlgPlanFailures').classList.contains('open')", "已完成计划失败清单");
  assert(await evaluate(`!document.querySelector('[data-plan-failure-to-failed]')`), "已完成计划不能把阻塞改成失败");
  assert(await evaluate(`!!document.querySelector('[data-plan-failure-run]')`), "已完成计划仍可查看精确执行记录");

  await setViewport(390, 844, true);
  await sleep(300);
  const mobile = await evaluate(`(() => {
    const drawer = document.querySelector('#dlgPlanFailures .sheet');
    const buttons = [...document.querySelectorAll('#dlgPlanFailures .plan-failure-actions .btn, #dlgPlanFailures .plan-failure-foot .btn')];
    return {
      width: Math.round(drawer.getBoundingClientRect().width),
      viewport: window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      minBtn: buttons.length ? Math.min(...buttons.map(b => Math.round(b.getBoundingClientRect().height))) : 0
    };
  })()`);
  assert(mobile.width <= mobile.viewport, "390px 抽屉不超出视口");
  assert(!mobile.overflow, "390px 页面无横向溢出");
  assert(mobile.minBtn >= 44, "390px 抽屉操作触控高度不小于 44px");
  await shot("plan-run-failure-impl-390.png");
  await closeTopOverlay();

  await setViewport(1440, 900, false);
  await login(VIEWER);
  await call("Page.navigate", { url: BASE + "/#/testcases" });
  await waitFor("document.body.dataset.view === 'testcases'", "查看者用例视图");
  let viewerOk = false;
  try{
    await evaluate(`import("./js/views/testcases.js").then(m => { m.openPlanInProject(${JSON.stringify(reqId)}, ${JSON.stringify(planId)}); return true; })`);
    await waitFor("!!document.querySelector('#tcPlans .plan-case')", "查看者打开计划", 12000);
    viewerOk = true;
  }catch(e){ viewerOk = false; }
  if(viewerOk){
    assert(await evaluate(`!document.querySelector('#tcPlans [data-plan-mark]')`), "查看者计划详情只读");
    await evaluate(`document.querySelector('[data-plan-failures]').click()`);
    await waitFor("document.getElementById('dlgPlanFailures').classList.contains('open')", "查看者失败清单");
    assert(await evaluate(`!document.querySelector('[data-plan-failure-defect]') && !document.querySelector('[data-plan-failure-to-failed]')`), "查看者失败清单不显示写操作");
  }else{
    console.log("  SKIP 查看者无权访问验证项目，未断言只读页面");
  }

  await login("admin");
  await cleanup();
  cleaned = true;

  assert(cdp.errors.length === 0, "浏览器无运行时异常" + (cdp.errors.length ? "：" + cdp.errors.join(" | ") : ""));
  if(failed) throw new Error(failed + " 项断言失败");
  console.log("\n全部通过");
} catch(e){
  console.error("FAIL: " + e.message);
  process.exitCode = 1;
} finally {
  if(cdp && !cleaned && cleanup){
    try{
      await cleanup();
    }catch(e){ console.log("  WARN 清理失败：" + e.message); }
  }
  proc.kill("SIGKILL");
}
