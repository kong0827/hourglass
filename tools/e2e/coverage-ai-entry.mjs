/* 覆盖矩阵行内「✦ AI 补用例」端到端验证
   覆盖：
     A 未覆盖需求行出现 ✦ 入口（只对已关联需求且可写的行）；
     B 点击后打开 AI 生成用例弹层，来源切到「需求」且目标需求已预选；
     C 关闭弹层回到覆盖矩阵，无控制台错误。
   数据：E2Ews01 + E2Eu01，自建项目与无用例需求，按精确 ID 清理。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2EpjCovAi";
const DM = "E2EdmCovAi";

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

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9475);
const win = process.env.E2E_WIN || "1440,900";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-ai-entry-"));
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
  const out = "/tmp/hg-coverage-ai-" + name + (win === "1440,900" ? "" : "-" + win.replace(",", "x")) + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${PJ}','${DM}')`);
  sql(`DELETE FROM test_case WHERE workspace_id='${WS}' AND req_id='${PJ}'`);
  sql(`DELETE FROM demand WHERE id='${DM}'`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E覆盖补用例项目', 'active', 'standard', 'E2Eu01', 97)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', 'E2Eu01', 'write')`);
  sql(`INSERT INTO demand (id, workspace_id, req_id, demand_no, title, item_kind, priority, status)
       VALUES ('${DM}', '${WS}', '${PJ}', 9701, 'E2E覆盖补用例需求', '新功能', 'P2', 'review')`);
}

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

  console.log("覆盖矩阵行内 AI 补用例端到端验证（真实后端）\n  地址：" + BASE);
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
  /* 登录首屏「我的工作」不预拉项目列表，进入测试视图后由路由懒加载 */
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if(curWs !== WS){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
  }
  /* 清掉 Service Worker 与旧缓存，确保加载的是当前工作区的前端文件 */
  await evaluate(`Promise.all([
    navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))) : null,
    window.caches ? caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))) : null
  ])`);
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.view`, "刷新完成", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用重新初始化", 20000);
  await evaluate(`location.hash = "#/testcases"; window.dispatchEvent(new HashChangeEvent("hashchange")); true`);
  await waitFor(`document.body.dataset.view === "testcases"`, "测试视图载入", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded)`, "需求列表就绪", 20000);
  await sleep(400);
  await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcProject(${JSON.stringify(PJ)}); m.setTcMode("coverage"); return true; })`);

  console.log("\n[A] 未覆盖需求行出现 ✦ 入口");
  const row = await waitFor(`(() => {
    const r = document.querySelector('.cov-row[data-cov-demand="${DM}"]');
    if(!r) return null;
    const b = r.querySelector("[data-cov-ai]");
    return { hasBtn: !!b, text: b ? b.textContent.trim() : "", title: b ? b.getAttribute("title") : "",
      cases: r.children[1] ? r.children[1].textContent.trim() : "" };
  })()`, "覆盖矩阵行渲染", 20000);
  assert(row.cases === "0", "该需求用例数为 0：" + row.cases);
  assert(row.hasBtn, "未覆盖行出现 AI 补用例按钮");
  assert(row.text.indexOf("✦") >= 0, "按钮文案带 ✦：" + row.text);
  assert(row.title.indexOf("AI") >= 0, "按钮 title 说明用途：" + row.title);
  await shot("a-row");

  console.log("\n[B] 点击后打开生成弹层，来源=需求且目标预选");
  await click(`.cov-row[data-cov-demand="${DM}"] [data-cov-ai]`);
  await waitFor(`(() => { const d = document.getElementById("dlgAiCaseSource"); return d && d.classList.contains("open"); })()`, "AI 生成弹层打开", 10000);
  const dlg = await waitFor(`(() => {
    const seg = document.querySelector('#aiCaseSourceSeg [data-ai-src="demand"]');
    const sel = document.getElementById("aiCaseDemandSel");
    const pub = document.getElementById("aiCaseDemandField");
    if(!seg || !sel || !pub || pub.hidden) return null;
    if(sel.value !== ${JSON.stringify(DM)}) return null;
    return { demandOn: seg.getAttribute("aria-pressed") === "true",
      demandVisible: !pub.hidden,
      docHidden: !!(document.getElementById("aiCaseDocField") || {}).hidden,
      value: sel.value,
      hasOption: Array.prototype.some.call(sel.options, o => o.value === ${JSON.stringify(DM)}) };
  })()`, "需求候选与预选就绪", 10000);
  assert(dlg.demandOn, "来源已切到「需求」");
  assert(dlg.demandVisible && dlg.docHidden, "只显示需求来源字段");
  assert(dlg.hasOption, "目标需求在候选中");
  assert(dlg.value === DM, "目标需求已预选：" + dlg.value);
  await shot("b-dialog");

  console.log("\n[C] 关闭弹层回到覆盖矩阵");
  await evaluate(`import("./js/core/ui.js").then(m => { m.UI.closeModal(document.getElementById("dlgAiCaseSource")); return true; })`);
  await waitFor(`(() => { const d = document.getElementById("dlgAiCaseSource"); return d && !d.classList.contains("open"); })()`, "弹层关闭", 8000);
  const stillThere = await evaluate(`!!document.querySelector('.cov-row[data-cov-demand="${DM}"] [data-cov-ai]')`);
  assert(stillThere, "关闭后覆盖矩阵入口仍在");

  const realErrors = cdp.errors.filter(e => e.indexOf("favicon") === -1 && e.indexOf("ResizeObserver") === -1);
  assert(realErrors.length === 0, "无控制台错误" + (realErrors.length ? "：" + realErrors.join(" | ") : ""));

  console.log(failed ? `\n结果：${failed} 项失败` : "\n结果：全部通过");
}catch(e){
  console.log("\n中断：" + (e && e.message || e));
  failed++;
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.log("清理夹具失败：" + e.message); }
  process.exit(failed ? 1 : 0);
}
