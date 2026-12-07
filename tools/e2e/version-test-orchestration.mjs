/* 集级版本「测试」页签的覆盖项目测试编排验证
   覆盖：
     A 覆盖 2 个项目的版本在测试页签出现「测试编排」面板（逐项目范围与计划状态）；
     B 一键为缺计划的覆盖项目建空计划，逐项目返回结果；
     C 建好后每个项目显示「计划 1 个」并可打开计划；无控制台错误。
   数据：SXk01 + admin，自建版本 E2EvOrch01 与 version_project/version_task 行，按精确 ID 清理。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "admin123";
const WS = "SXk01";
const LOGIN_USER = "admin";
const VERSION = "E2EvOrch01";
const PJ1 = "Xkp01";
const PJ2 = "Xkp03";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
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
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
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

function taskIdOf(projectId){
  return sql(`SELECT id FROM task WHERE workspace_id='${WS}' AND req_id='${projectId}' AND deleted_at IS NULL ORDER BY id LIMIT 1`);
}

function wipeFixtures(){
  const planIds = sql(`SELECT id FROM test_plan WHERE workspace_id='${WS}' AND version_id='${VERSION}'`).split("\n").filter(Boolean);
  if(planIds.length){
    const list = planIds.map(id => `'${id}'`).join(",");
    sql(`DELETE FROM audit_log WHERE workspace_id='${WS}' AND target_id IN (${list})`);
    sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN (${list})`);
    sql(`DELETE FROM test_plan WHERE workspace_id='${WS}' AND id IN (${list})`);
  }
  sql(`DELETE FROM version_task WHERE workspace_id='${WS}' AND version_id='${VERSION}'`);
  sql(`DELETE FROM version_project WHERE workspace_id='${WS}' AND version_id='${VERSION}'`);
  sql(`DELETE FROM project_version WHERE workspace_id='${WS}' AND id='${VERSION}'`);
  sql(`DELETE FROM audit_log WHERE workspace_id='${WS}' AND target_id='${VERSION}'`);
}

function seedFixtures(){
  const t1 = taskIdOf(PJ1), t2 = taskIdOf(PJ2);
  if(!t1 || !t2) throw new Error("演示库缺少可绑定的工作项：" + PJ1 + "/" + PJ2);
  sql(`INSERT INTO project_version (id, workspace_id, req_id, name, status)
       VALUES ('${VERSION}', '${WS}', '${PJ1}', 'E2E测试编排版本', 'planned')`);
  sql(`INSERT INTO version_project (workspace_id, version_id, project_id)
       VALUES ('${WS}', '${VERSION}', '${PJ1}'), ('${WS}', '${VERSION}', '${PJ2}')`);
  sql(`INSERT INTO version_task (task_id, workspace_id, version_id)
       VALUES ('${t1}', '${WS}', '${VERSION}'), ('${t2}', '${WS}', '${VERSION}')`);
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9481);
const win = process.env.E2E_WIN || "1440,900";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "version-orch-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=" + win, "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-version-orch-" + name + (win === "1440,900" ? "" : "-" + win.replace(",", "x")) + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

try{
  wipeFixtures();
  seedFixtures();

  let version = null;
  for(let i = 0; i < 60 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(250); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);

  console.log("版本测试编排端到端验证（真实后端）\n  地址：" + BASE);
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await evaluate(`(() => {
    const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("uName", ${JSON.stringify(LOGIN_USER)}); set("uPass", ${JSON.stringify(PASS)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 15000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 20000);
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if(curWs !== WS){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
  }
  await evaluate(`Promise.all([
    navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))) : null,
    window.caches ? caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))) : null
  ])`);
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.view`, "刷新完成", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用重新初始化", 20000);

  await evaluate(`location.hash = "#/version?id=${VERSION}&reqId=${PJ1}"; window.dispatchEvent(new HashChangeEvent("hashchange")); true`);
  await waitFor(`document.body.dataset.view === "version"`, "版本详情载入", 20000);
  /* 首次进版本页可能弹引导层，先跳过，避免吞掉页签点击 */
  await evaluate(`(() => { const b = document.querySelector("[data-wc-skip],[data-tour-skip]"); if(b) b.click(); return true; })()`);
  await sleep(300);
  await waitFor(`!!document.querySelector('[data-vd-tab="test"]')`, "测试页签出现", 20000);
  const clicked = await click('[data-vd-tab="test"]');
  assert(clicked, "点击测试页签");
  await waitFor(`document.body.dataset.view === "version" && !!document.querySelector(".vd-orch")`, "测试编排面板", 25000);

  console.log("\n[A] 覆盖 2 个项目的版本出现测试编排");
  const panel = await evaluate(`(() => {
    const p = document.querySelector(".vd-orch");
    if(!p) return null;
    const rows = Array.from(p.querySelectorAll(".vd-orch-row")).map(r => ({
      name: (r.querySelector(".vd-orch-main b") || {}).textContent || "",
      plan: (r.querySelector(".vd-orch-plan") || {}).textContent || "",
      missing: !!(r.querySelector(".vd-orch-plan.is-missing")),
      open: !!(r.querySelector("[data-vd-test-orch-open]"))
    }));
    return { rows, btn: (p.querySelector("[data-vd-test-orch-create]") || {}).textContent || "" };
  })()`, "编排面板渲染");
  assert(panel && panel.rows.length === 2, "覆盖项目 2 行：" + (panel ? panel.rows.length : 0));
  assert(panel.rows.some(r => r.name.indexOf("资金通") >= 0), "显示主项目「资金通」");
  assert(panel.rows.some(r => r.name.indexOf("风控与合规") >= 0), "显示覆盖项目「风控与合规」");
  assert(panel.rows.every(r => r.missing && !r.open), "两行都提示还没有关联计划");
  assert(panel.btn.indexOf("2 个") >= 0, "一键建计划按钮统计缺计划数：" + panel.btn);
  await shot("a-panel");

  console.log("\n[B] 一键为缺计划的覆盖项目建计划");
  const before = Number(sql(`SELECT COUNT(*) FROM test_plan WHERE workspace_id='${WS}' AND version_id='${VERSION}'`));
  assert(before === 0, "建计划前版本下没有计划：" + before);
  await click("[data-vd-test-orch-create]");
  await waitFor(`(() => {
    const p = document.querySelector(".vd-orch");
    if(!p) return false;
    const rows = Array.from(p.querySelectorAll(".vd-orch-row"));
    return rows.length === 2 && rows.every(r => !r.querySelector(".vd-orch-plan.is-missing"));
  })()`, "建计划后刷新为已有计划", 25000);
  const after = Number(sql(`SELECT COUNT(*) FROM test_plan WHERE workspace_id='${WS}' AND version_id='${VERSION}'`));
  assert(after === 2, "版本下新建 2 个计划：" + after);
  const names = sql(`SELECT req_id, name FROM test_plan WHERE workspace_id='${WS}' AND version_id='${VERSION}' ORDER BY req_id`).split("\n");
  assert(names.some(l => l.indexOf("\t") > 0 && l.indexOf("测试") > 0), "计划名带版本名与「测试」：" + names.join(" | "));
  const cross = sql(`SELECT COUNT(*) FROM test_plan WHERE workspace_id='${WS}' AND version_id='${VERSION}' AND req_id='${PJ2}'`);
  assert(cross === "1", "覆盖项目（非主项目）也能挂到同一版本：" + cross);
  const rows2 = await evaluate(`(() => Array.from(document.querySelectorAll(".vd-orch-row")).map(r => ({
    plan: (r.querySelector(".vd-orch-plan") || {}).textContent || "",
    open: !!(r.querySelector("[data-vd-test-orch-open]"))
  })))()`);
  assert(rows2.length === 2 && rows2.every(r => r.plan.indexOf("计划 1 个") >= 0), "每行显示计划 1 个");
  assert(rows2.every(r => r.open), "每行出现「打开计划」入口");
  await shot("b-created");

  const realErrors = cdp.errors.filter(e => e.indexOf("favicon") === -1 && e.indexOf("ResizeObserver") === -1);
  assert(realErrors.length === 0, "无控制台错误" + (realErrors.length ? "：" + realErrors.join(" | ") : ""));

  console.log(failed ? `\n结果：${failed} 项失败` : "\n结果：全部通过");
}catch(e){
  console.log("\n中断：" + (e && e.message || e));
  try{
    if(evaluate){
      const diag = await evaluate(`(() => ({
        view: document.body && document.body.dataset.view,
        hash: location.hash,
        tabs: Array.from(document.querySelectorAll("[data-vd-tab]")).map(b => b.dataset.vdTab),
        hasTest: !!document.querySelector(".vd-test"),
        hasOrch: !!document.querySelector(".vd-orch"),
        html: (document.querySelector("#view-version") || {}).textContent ? document.querySelector("#view-version").textContent.slice(0, 160) : ""
      }))()`);
      console.log("诊断：" + JSON.stringify(diag));
    }
  }catch(ignore){}
  failed++;
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.log("清理夹具失败：" + e.message); }
  process.exit(failed ? 1 : 0);
}
