/* 测试计划「全部项目」跨项目版本筛选回归（纯前端，无 SQL）
   用法：node tools/e2e/plans-version-filter.mjs
   环境变量：E2E_BASE（默认本地 8081）、E2E_USER / E2E_PASS（默认 admin / admin123）
   断言：全部项目下版本候选来自 /api/versions/options（含尚无计划关联的版本库版本）；
   选中后跨项目筛出行；与状态、搜索组合取交集；清空恢复全量；单项目下仍走本项目版本库。 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){ let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method){
      this.events.push(msg);
    } }
  send(method, params = {}, sessionId){ const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome"
  ].filter(Boolean);
  for(const bin of candidates){
    if(fs.existsSync(bin)) return bin;
  }
  throw new Error("找不到 Chrome");
}

let failed = 0;
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg, extra) => {
  if(!cond){ failed++; console.log("  FAIL " + msg + (extra === undefined ? "" : " :: " + JSON.stringify(extra))); }
  else pass(msg);
};

const chrome = findChrome();
const port = 9369;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plans-version-e2e-"));
const proc = spawn(chrome, ["--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1600,1100", "--disable-dev-shm-usage", "--hide-scrollbars"], { stdio: "ignore" });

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
  const call = (m, p) => cdp.send(m, p, sessionId);
  const evaluate = async expr => {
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
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const rowsExpr = `[...document.querySelectorAll("#tcPlans .plan-row")]`;

  await call("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor("document.readyState === 'complete'", "登录页");
  /* 本地 SW 缓存会复用旧前端文件：清掉再进 */
  await evaluate(`(async () => { try { const rs = await navigator.serviceWorker.getRegistrations(); for (const r of rs) await r.unregister(); } catch (e) {}
    if (window.caches) { const ks = await caches.keys(); for (const k of ks) await caches.delete(k); } return true; })()`);
  await call("Network.setCacheDisabled", { cacheDisabled: true });

  const login = await evaluate(`(async () => {
    await fetch("api/health", { credentials: "same-origin" });
    const m = document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]+)/);
    const body = "username=" + encodeURIComponent(${JSON.stringify(USER)}) + "&password=" + encodeURIComponent(${JSON.stringify(PASS)});
    const headers = { "Content-Type": "application/x-www-form-urlencoded", "X-XSRF-TOKEN": m ? decodeURIComponent(m[1]) : "" };
    let r = await fetch("api/auth/login", { method: "POST", credentials: "same-origin", headers, body });
    if(r.status === 401){
      r = await fetch("api/auth/login", { method: "POST", credentials: "same-origin",
        headers: Object.assign({}, headers, { Authorization: "Basic " + btoa(${JSON.stringify(USER)} + ":" + ${JSON.stringify(PASS)}) }), body });
    }
    return r.status + " " + (await r.text());
  })()`);
  assert(/^200/.test(login), "登录成功：" + login);

  await call("Page.navigate", { url: BASE + "/#/testcases" });
  await waitFor("document.body.dataset.view === 'testcases'", "用例视图");
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 30000);
  /* 路由恢复与首次渲染可能晚于 reqsLoaded：等一拍再强制进入计划页签，
     已停在计划页签时先切走再切回，避免 setTcMode 的同页签短路跳过加载 */
  await sleep(1200);
  if(await evaluate(`import("./js/views/testcases.js").then(m => m.currentTcMode())`) === "plans"){
    await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("cases"); return true; })`);
    await sleep(400);
  }
  await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("plans"); return true; })`);
  await waitFor(`import("./js/views/testcases.js").then(m => m.currentTcMode() === "plans")`, "计划页签");
  await waitFor(`document.querySelectorAll("#tcPlans .plan-row").length > 0`, "计划列表");

  const base = await evaluate(`(() => {
    const sel = document.getElementById("tcPlanVersion");
    return {
      allScope: document.getElementById("tcReq").value === "__all__",
      rows: ${rowsExpr}.length,
      hidden: sel.hidden,
      options: [...sel.options].map(o => ({ v:o.value, t:o.textContent.trim(), d:o.disabled }))
    };
  })()`);
  assert(base.allScope, "默认全部项目");
  assert(!base.hidden, "全部项目下版本下拉可见");

  /* 候选来源：接口按可见项目返回版本库版本，不依赖计划是否已加载 */
  const serverData = await evaluate(`(async () => {
    const { rt } = await import("./js/core/state.js");
    const ids = (rt.reqList || []).filter(r => !r.archivedAt).map(r => r.id);
    const r = await fetch("api/versions/options?reqIds=" + encodeURIComponent(ids.join(",")), { credentials: "same-origin" });
    const body = await r.json();
    const planVersionIds = [];
    for(const pid of ids){
      const p = await fetch("api/test-plans?reqId=" + encodeURIComponent(pid) + "&offset=0&limit=100", { credentials: "same-origin" });
      const page = (await p.json()).data || {};
      (page.items || []).forEach(x => { if(x.versionId) planVersionIds.push(x.versionId); });
    }
    return { status: r.status, rows: body.data || [], planVersionIds };
  })()`);
  assert(serverData.status === 200 && serverData.rows.length > 0,
    "跨项目版本接口返回候选（共 " + serverData.rows.length + " 个）");
  const serverIds = serverData.rows.map(v => v.id).sort();
  await waitFor(`(() => { const got = [...document.querySelectorAll('#tcPlanVersion option[value]:not([value=""])')].map(o => o.value);
    const ids = ${JSON.stringify(serverIds)};
    return ids.every(id => got.includes(id)) && got.length === ids.length; })()`, "版本候选与接口一致", 15000);
  const loaded = await evaluate(`[...document.querySelectorAll('#tcPlanVersion option[value]:not([value=""])')].map(o => o.value).sort()`);
  assert(JSON.stringify(loaded) === JSON.stringify(serverIds), "下拉候选与接口返回一致", { server: serverIds.length, ui: loaded.length });

  const unused = serverData.rows.filter(v => serverData.planVersionIds.indexOf(v.id) === -1)[0];
  if(unused){
    assert(loaded.indexOf(unused.id) !== -1, "尚无计划关联的版本也出现在候选里", unused.name);
  }else{
    console.log("  SKIP 当前空间所有版本都已关联计划（候选来源另由接口一致性断言覆盖）");
  }

  const withPlan = serverData.rows.filter(v => serverData.planVersionIds.indexOf(v.id) !== -1);
  const versions = base.options.filter(o => o.v);
  assert(versions.length > 0, "跨项目版本选项非空（共 " + versions.length + " 个）");
  if(!versions.length) throw new Error("当前空间没有可筛选的版本");
  const pickRow = withPlan[0] || serverData.rows[0];
  const pick = versions.filter(o => o.v === pickRow.id)[0] || versions[0];
  const rawName = pick.t.split(" · ")[0];
  await evaluate(`(() => { const s = document.getElementById("tcPlanVersion");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s), "value").set.call(s, ${JSON.stringify(pick.v)});
    s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  await waitFor(`${rowsExpr}.length > 0`, "版本筛选结果");
  await sleep(600);
  const filtered = await evaluate(`(() => ({
    rows: ${rowsExpr}.length,
    allMatch: ${rowsExpr}.every(r => r.textContent.indexOf(${JSON.stringify("版本：" + rawName)}) !== -1),
    selected: document.getElementById("tcPlanVersion").value,
    clearHidden: document.getElementById("tcPlanClearFilter").hidden,
    filteredClass: document.getElementById("tcPlanVersion").classList.contains("is-filtered")
  }))()`);
  assert(filtered.selected === pick.v, "版本筛选生效");
  assert(filtered.allMatch && filtered.rows > 0, "跨项目筛出的每行都属于所选版本", filtered);
  assert(!filtered.clearHidden, "筛选后出现清空按钮");
  assert(filtered.filteredClass, "版本下拉标记为已筛选");

  await evaluate(`(() => { const s = document.getElementById("tcPlanStatus");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s), "value").set.call(s, "done");
    s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  await sleep(600);
  const combo = await evaluate(`(() => ({
    rows: ${rowsExpr}.length,
    ok: ${rowsExpr}.every(r => r.textContent.indexOf(${JSON.stringify("版本：" + rawName)}) !== -1 && r.textContent.indexOf("已完成") !== -1),
    empty: !!document.querySelector("#tcPlans .empty-state")
  }))()`);
  assert(combo.empty || combo.ok, "版本 + 状态组合筛选一致", combo);

  await evaluate(`(() => { document.getElementById("tcPlanClearFilter").click(); return true; })()`);
  await sleep(600);
  const cleared = await evaluate(`(() => ({
    rows: ${rowsExpr}.length,
    selected: document.getElementById("tcPlanVersion").value,
    status: document.getElementById("tcPlanStatus").value,
    clearHidden: document.getElementById("tcPlanClearFilter").hidden
  }))()`);
  assert(cleared.selected === "" && cleared.status === "all", "清空恢复全部版本与状态");
  assert(cleared.rows === base.rows, "清空后计划行数恢复", { before: base.rows, after: cleared.rows });
  assert(cleared.clearHidden, "清空后清空按钮隐藏");

  await evaluate(`(() => { const s = document.getElementById("tcPlanSearch");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(s), "value").set.call(s, ${JSON.stringify(rawName)});
    s.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await sleep(800);
  const searched = await evaluate(`(() => ({
    rows: ${rowsExpr}.length,
    allHit: ${rowsExpr}.every(r => r.textContent.indexOf(${JSON.stringify(rawName)}) !== -1),
    empty: !!document.querySelector("#tcPlans .empty-state")
  }))()`);
  assert(searched.empty || (searched.rows > 0 && searched.allHit), "按版本名搜索命中", searched);
  await evaluate(`(() => { document.getElementById("tcPlanClearFilter").click(); return true; })()`);
  await sleep(500);

  /* 单项目回归：弹层里取消「全部项目」再选一个项目 */
  await evaluate(`(() => { document.querySelector("#tcReq ~ .scope-trigger").click(); return true; })()`);
  await waitFor("!!document.querySelector('.scope-picker')", "范围弹层");
  await evaluate(`(() => { const a = document.querySelector('[data-scope-all]');
    if(a && a.getAttribute("aria-checked") === "true") a.click(); return true; })()`);
  await waitFor("!!document.querySelector('[data-scope-project]:not(:disabled)')", "项目可选");
  await evaluate(`(() => { document.querySelector('[data-scope-project]:not(:disabled)').click(); return true; })()`);
  await sleep(300);
  await evaluate(`(() => { const b = document.querySelector('[data-scope-done]'); if(b) b.click(); return true; })()`);
  await waitFor(`document.getElementById("tcReq").value !== "__all__"`, "切到单项目");
  await waitFor(`${rowsExpr}.length > 0`, "单项目计划");
  /* 版本候选异步取本项目版本库（含覆盖版本），冷启动可能慢于首屏 */
  await waitFor(`document.getElementById("tcPlanVersion").options.length > 1`, "单项目版本候选", 15000);
  await sleep(300);
  const single = await evaluate(`(() => ({
    hidden: document.getElementById("tcPlanVersion").hidden,
    options: [...document.getElementById("tcPlanVersion").options].map(o => o.textContent.trim())
  }))()`);
  assert(!single.hidden, "单项目下版本下拉仍可见");
  assert(single.options.length > 1, "单项目版本选项来自本项目版本库", single.options.slice(0, 5));

  const jsErrors = cdp.events.filter(e => e.method === "Runtime.exceptionThrown")
    .map(e => e.params.exceptionDetails.text);
  assert(jsErrors.length === 0, "无 JS 运行时异常", jsErrors);

  console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
  process.exitCode = failed ? 1 : 0;
}catch(err){
  console.error("\nERROR " + (err && err.message || err));
  process.exitCode = 1;
}finally{
  try{ proc.kill(); }catch(e){}
}
