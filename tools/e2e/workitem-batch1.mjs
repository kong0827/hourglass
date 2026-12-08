/* 工作项整改批次 1：未分配语义 / 并发保护 / 流转规则标记
   覆盖：
     A 列表行「移动到」与状态 chip 同口径，标出「需原因」；
     B 行内负责人菜单可清除负责人，服务端保持未分配（不再回落操作者）；
     C 批量改优先级时，一项被他人先改 → 409 不覆盖，弹窗逐项列出失败原因；
     D 新建时未指定负责人仍默认由创建人负责（与编辑清空区分）。
   数据：E2Ews01 + E2Ert01/02/03，按精确 ID 清理。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2Erect1";
const T1 = "E2Ert01";
const T2 = "E2Ert02";
/* 新建用一次性 ID：任务行删掉后 task_log/attachment 等子记录仍会占住 ID，导致复用被 409 拒绝 */
const T3 = "E2Ert" + Date.now().toString(36).slice(-6);
const OWNER_NAME = "E2E负责人";
const OWNER_ID = "E2Eu01";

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

const SSE_MOCK = `(() => {
  window.EventSource = class { constructor(){ this.readyState = 1; }
    addEventListener(){} removeEventListener(){} close(){ this.readyState = 2; } };
})();`;

function wipeFixtures(){
  const ids = `'${T1}','${T2}','${T3}','E2Ert03'`;
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN (${ids},'${PJ}')`);
  sql(`DELETE FROM attachment WHERE workspace_id='${WS}' AND target_kind='task' AND target_id IN (${ids})`);
  sql(`DELETE FROM task_log WHERE task_id IN (${ids})`);
  sql(`DELETE FROM subtask WHERE task_id IN (${ids})`);
  sql(`DELETE FROM time_log WHERE task_id IN (${ids})`);
  sql(`DELETE FROM task_tag WHERE task_id IN (${ids})`);
  sql(`DELETE FROM task_comment WHERE task_id IN (${ids})`);
  sql(`DELETE FROM version_release_item WHERE task_id IN (${ids})`);
  sql(`DELETE FROM task WHERE id IN (${ids})`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E整改批次1项目', 'active', 'standard', '${OWNER_ID}', 99)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', '${OWNER_ID}', 'write')`);
  sql(`INSERT INTO task (id, workspace_id, title, item_type, item_no, owner, owner_user_id, req_id,
         category_id, board_column, priority, created_at, updated_at)
       VALUES
        ('${T1}','${WS}','E2E规则-测试中','task',910,'${OWNER_NAME}','${OWNER_ID}','${PJ}','','testing','P2',NOW(),NOW()),
        ('${T2}','${WS}','E2E并发-回队列','task',911,'${OWNER_NAME}','${OWNER_ID}','${PJ}','','backlog','P2',NOW(),NOW())`);
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9481);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "workitem-batch1-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;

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
  try{ await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId); }catch(e){}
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

  console.log("工作项整改批次 1 端到端验证\n  地址：" + BASE);
  await call("Page.addScriptToEvaluateOnNewDocument", { source: SSE_MOCK });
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
  await call("Page.navigate", { url: BASE + "/#/list" });
  await waitFor(`document.body.dataset.view === "list" && !!document.querySelector("[data-row-check='${T1}']")`, "列表载入夹具", 30000);

  console.log("\n[A] 行菜单与状态 chip 同口径标注流转规则");
  await click(`[data-row-menu="${T1}"]`);
  await waitFor(`!!document.querySelector("[data-row-moves]")`, "打开更多菜单");
  const backlogLabel = await waitFor(`(() => {
    const b = document.querySelector('[data-row-moves] [data-row-move="backlog"]');
    return b ? b.textContent.trim() : null;
  })()`, "读取待处理目标", 10000);
  assert(backlogLabel.indexOf("需原因") >= 0, "testing → backlog 标出「需原因」：" + backlogLabel);
  const doingLabel = await evaluate(`document.querySelector('[data-row-moves] [data-row-move="doing"]').textContent.trim()`);
  assert(doingLabel.indexOf("需原因") >= 0, "testing → doing 标出「需原因」：" + doingLabel);
  const doneLabel = await evaluate(`document.querySelector('[data-row-moves] [data-row-move="done"]').textContent.trim()`);
  assert(doneLabel.indexOf("需原因") === -1 && doneLabel.indexOf("受限") === -1, "testing → done 未误标：" + doneLabel);
  await evaluate(`(() => { document.body.click(); return true; })()`);

  console.log("\n[A2] 看板卡片菜单同样标注流转规则");
  await call("Page.navigate", { url: BASE + "/#/board" });
  await waitFor(`document.body.dataset.view === "board" && !!document.querySelector('[data-card-menu="${T1}"]')`, "看板载入夹具", 30000);
  await click(`[data-card-menu="${T1}"]`);
  await waitFor(`!!document.querySelector("[data-card-moves]")`, "打开卡片更多菜单");
  const cardBacklog = await waitFor(`(() => {
    const b = document.querySelector('[data-card-moves] [data-cm-move="backlog"]');
    return b ? b.textContent.trim() : null;
  })()`, "读取卡片待处理目标", 10000);
  assert(cardBacklog.indexOf("需原因") >= 0, "卡片 testing → backlog 标出「需原因」：" + cardBacklog);
  const cardDone = await evaluate(`document.querySelector('[data-card-moves] [data-cm-move="done"]').textContent.trim()`);
  assert(cardDone.indexOf("需原因") === -1 && cardDone.indexOf("受限") === -1, "卡片 testing → done 未误标：" + cardDone);
  await evaluate(`(() => { document.body.click(); return true; })()`);
  await call("Page.navigate", { url: BASE + "/#/list" });
  await waitFor(`document.body.dataset.view === "list" && !!document.querySelector("[data-row-check='${T1}']")`, "回到列表", 30000);

  console.log("\n[B] 行内清除负责人 → 服务端保持未分配");
  await click(`[data-row-owner="${T1}"]`);
  await waitFor(`!!document.querySelector("[data-owner-clear]")`, "负责人菜单出现清除项", 15000);
  await click("[data-owner-clear]");
  const ownerAfter = await waitFor(`fetch("/hourglass/api/task/${T1}", {cache:"no-store"})
    .then(r => r.json()).then(j => j.data && j.data.owner === "" && j.data.ownerUserId === null)`, "服务端负责人清空", 15000);
  assert(ownerAfter === true, "清空负责人后 owner 为空且无账号绑定");
  const ownerCell = await waitFor(`(() => {
    const el = document.querySelector('[data-row-owner="${T1}"] .row-inline-edit-t');
    return el && el.textContent.trim() === "—" ? el.textContent.trim() : null;
  })()`, "行内负责人显示未指派", 15000);
  assert(ownerCell === "—", "行内负责人显示 —");

  console.log("\n[C] 批量改优先级：他人先改的条目不被覆盖，逐项报因");
  await click(`[data-row-check="${T1}"]`);
  await click(`[data-row-check="${T2}"]`);
  await waitFor(`!!document.querySelector('#listBulkBar [data-bulk="pri"]')`, "批量条出现");
  const bumped = await evaluate(`(async () => {
    const mod = await import("./js/core/shortcuts.js");
    const token = (document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/) || [])[1] || "";
    const r = await fetch("/hourglass/api/task/${T2}", {cache:"no-store"});
    const j = await r.json(); const t = j.data;
    const res = await fetch("/hourglass/api/tasks/${T2}", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": decodeURIComponent(token) },
      body: JSON.stringify(mod.taskPayloadWith(t, { title: t.title + "·并发" }))
    });
    return (await res.json()).code;
  })()`);
  assert(bumped === 0, "夹具 T2 已被另一路修改（模拟他人先保存）");
  await click('#listBulkBar [data-bulk="pri"]');
  await waitFor(`!!document.querySelector('[data-bv="pri"][data-v="P1"]')`, "优先级菜单出现");
  await click('[data-bv="pri"][data-v="P1"]');
  const dialog = await waitFor(`(() => {
    const d = document.getElementById("dlgConfirm");
    if(!d || !d.classList.contains("open")) return null;
    return { title: document.getElementById("dlgConfirmTitle").textContent.trim(),
             msg: document.getElementById("dlgConfirmMsg").textContent };
  })()`, "批量失败明细弹窗", 20000);
  assert(dialog.title.indexOf("未全部完成") >= 0, "弹窗标题说明未全部完成：" + dialog.title);
  assert(dialog.msg.indexOf("已成功 1 项") >= 0, "弹窗给出成功项数：" + dialog.msg);
  assert(dialog.msg.indexOf("E2E并发-回队列") >= 0, "弹窗列出失败条目标题");
  assert(dialog.msg.indexOf("已被其他人修改") >= 0, "弹窗列出失败原因（并发冲突）");
  await click("#dlgConfirmOk");
  const priAfter = await evaluate(`fetch("/hourglass/api/task/${T1}", {cache:"no-store"}).then(r => r.json()).then(j => j.data.priority)`);
  assert(priAfter === "P1", "未冲突的 T1 已成功改为 P1");

  console.log("\n[D] 新建未指定负责人仍默认由创建人负责");
  const created = await evaluate(`(async () => {
    const token = (document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/) || [])[1] || "";
    const res = await fetch("/hourglass/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": decodeURIComponent(token) },
      body: JSON.stringify({ id: "${T3}", title: "E2E新建默认负责人", reqId: "${PJ}", boardColumn: "backlog" })
    });
    const j = await res.json();
    return j.code === 0 ? { owner: j.data.owner, ownerUserId: j.data.ownerUserId } : { error: j.message };
  })()`);
  assert(created.owner === OWNER_NAME && created.ownerUserId === OWNER_ID,
    "新建未指定负责人 = 创建人：" + JSON.stringify(created));

  if(cdp.errors.length){ failed++; console.log("  FAIL 控制台错误：" + cdp.errors.slice(0, 3).join(" | ")); }
}catch(e){
  failed++;
  console.log("  FAIL " + (e && e.message ? e.message : e));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.log("  清理失败：" + e.message); }
  console.log("\n结果：" + (failed ? ("失败 " + failed + " 项") : "全部通过"));
  process.exit(failed ? 1 : 0);
}
