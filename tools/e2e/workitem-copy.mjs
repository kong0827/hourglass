/* 工作项整改批次 2：复制工作项
   覆盖：
     A 看板卡片菜单「复制工作项」→ 创建副本并打开抽屉；
     B 副本字段/标签沿用，流转状态回待处理，评论/工时/循环/阻塞不复制；
     C 列表行菜单同样有入口；
     D 抽屉更多菜单同样有入口，且可再次复制。
   数据：E2Ews01 + E2Ecpy1 / E2Ecp01，按精确 ID 清理。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2Ecpy1";
const SRC = "E2Ecp01";
const OWNER_NAME = "E2E负责人";
const OWNER_ID = "E2Eu01";
const TAG_ID = "E2Etagcp";
const TAG_NAME = "E2E副本标签";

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
  const rows = sql(`SELECT id FROM task WHERE workspace_id='${WS}' AND req_id='${PJ}'`).split("\n").filter(Boolean);
  const ids = rows.length ? rows.map(id => `'${id}'`).join(",") : `'${SRC}'`;
  sql(`DELETE FROM task_tag WHERE task_id IN (${ids})`);
  sql(`DELETE FROM task_log WHERE task_id IN (${ids})`);
  sql(`DELETE FROM task_comment WHERE task_id IN (${ids})`);
  sql(`DELETE FROM time_log WHERE task_id IN (${ids})`);
  sql(`DELETE FROM subtask WHERE task_id IN (${ids})`);
  sql(`DELETE FROM attachment WHERE workspace_id='${WS}' AND target_kind='task' AND target_id IN (${ids})`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN (${ids},'${PJ}')`);
  sql(`DELETE FROM task WHERE id IN (${ids})`);
  sql(`DELETE FROM tag WHERE id='${TAG_ID}' OR (workspace_id='${WS}' AND name='${TAG_NAME}')`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E复制批次项目', 'active', 'standard', '${OWNER_ID}', 98)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', '${OWNER_ID}', 'write')`);
  sql(`INSERT INTO tag (id, workspace_id, name) VALUES ('${TAG_ID}', '${WS}', '${TAG_NAME}')`);
  sql(`INSERT INTO task (id, workspace_id, title, item_type, item_no, owner, owner_user_id, req_id,
         category_id, board_column, priority, start_date, due_date, estimate_minutes, progress,
         recur_type, is_blocked, blocked_reason, created_at, updated_at)
       VALUES ('${SRC}','${WS}','E2E待复制任务','task',920,'${OWNER_NAME}','${OWNER_ID}','${PJ}',
         '','testing','P1','2026-12-01','2026-12-08',90,80,
         'weekly',1,'等待上游接口',NOW(),NOW())`);
  sql(`INSERT INTO task_tag (task_id, tag_id, workspace_id) VALUES ('${SRC}', '${TAG_ID}', '${WS}')`);
  sql(`INSERT INTO task_comment (task_id, workspace_id, author_id, author_name, content)
       VALUES ('${SRC}', '${WS}', '${OWNER_ID}', '${OWNER_NAME}', '源评论不随复制带走')`);
  sql(`INSERT INTO time_log (task_id, workspace_id, user_id, started_at, ended_at, minutes, origin)
       VALUES ('${SRC}', '${WS}', '${OWNER_ID}', DATE_SUB(NOW(), INTERVAL 30 MINUTE), NOW(), 30, 'manual')`);
}

const copies = () => sql(`SELECT id FROM task WHERE workspace_id='${WS}' AND req_id='${PJ}' AND id<>'${SRC}' ORDER BY created_at, id`)
  .split("\n").filter(Boolean);

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9482);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "workitem-copy-"));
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
  const escape = () => evaluate(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);

  console.log("工作项复制 端到端验证\n  地址：" + BASE);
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

  console.log("\n[A] 看板卡片菜单：复制工作项");
  await call("Page.navigate", { url: BASE + "/#/board" });
  await waitFor(`document.body.dataset.view === "board" && !!document.querySelector('[data-card-menu="${SRC}"]')`, "看板载入夹具", 30000);
  await click(`[data-card-menu="${SRC}"]`);
  await waitFor(`!!document.querySelector('[data-cm="clone"]')`, "卡片菜单出现复制入口", 10000);
  const cardLabel = await evaluate(`document.querySelector('[data-cm="clone"]').textContent.trim()`);
  assert(cardLabel.indexOf("复制工作项") >= 0, "卡片菜单入口文案：" + cardLabel);
  await click('[data-cm="clone"]');
  const drawerTitle = await waitFor(`(() => {
    const d = document.getElementById("taskDrawer");
    const h = document.getElementById("taskDrawerTitle");
    return d && d.classList.contains("on") && h && h.textContent.trim() === "E2E待复制任务（副本）" ? h.textContent.trim() : null;
  })()`, "副本抽屉打开", 20000);
  assert(drawerTitle === "E2E待复制任务（副本）", "复制后直接打开副本：" + drawerTitle);

  console.log("\n[B] 副本沿用字段与标签，重置流转，不带走子记录");
  await sleep(600);
  const list = copies();
  assert(list.length === 1, "服务端只新增 1 条副本：" + JSON.stringify(list));
  const copyId = list[0];
  const row = sql(`SELECT title, board_column, priority, owner_user_id, progress, recur_type, is_blocked,
      start_date, due_date, estimate_minutes, item_no FROM task WHERE id='${copyId}'`).split("\t");
  assert(row[0] === "E2E待复制任务（副本）", "标题追加（副本）：" + row[0]);
  assert(row[1] === "backlog", "流转状态回到待处理：" + row[1]);
  assert(row[2] === "P1" && row[3] === OWNER_ID, "优先级与负责人沿用：" + row[2] + "/" + row[3]);
  assert(row[4] === "0", "进度重置为 0：" + row[4]);
  assert(row[5] === "NULL" || row[5] === "", "循环不复制：" + row[5]);
  assert(row[6] === "0", "阻塞不复制：" + row[6]);
  assert(row[7] === "2026-12-01" && row[8] === "2026-12-08", "起止日期沿用：" + row[7] + "~" + row[8]);
  assert(row[9] === "90", "预估沿用：" + row[9]);
  assert(row[10] !== "920", "编号重新生成：" + row[10]);
  const tagCount = sql(`SELECT COUNT(*) FROM task_tag WHERE task_id='${copyId}' AND tag_id='${TAG_ID}'`);
  assert(tagCount === "1", "标签沿用");
  const commentCount = sql(`SELECT COUNT(*) FROM task_comment WHERE task_id='${copyId}'`);
  const logCount = sql(`SELECT COUNT(*) FROM time_log WHERE task_id='${copyId}'`);
  assert(commentCount === "0" && logCount === "0", "评论与工时未复制：" + commentCount + "/" + logCount);
  const auditCount = sql(`SELECT COUNT(*) FROM task_log WHERE task_id='${copyId}' AND action='copy' AND detail LIKE '复制自%'`);
  assert(auditCount === "1", "记录复制来源审计");
  await escape();
  await sleep(400);

  console.log("\n[C] 列表行菜单：复制工作项");
  await call("Page.navigate", { url: BASE + "/#/list" });
  await waitFor(`document.body.dataset.view === "list" && !!document.querySelector('[data-row-menu="${SRC}"]')`, "列表载入夹具", 30000);
  await click(`[data-row-menu="${SRC}"]`);
  await waitFor(`!!document.querySelector('[data-row-act="clone"]')`, "行菜单出现复制入口", 10000);
  const rowLabel = await evaluate(`document.querySelector('[data-row-act="clone"]').textContent.trim()`);
  assert(rowLabel.indexOf("复制工作项") >= 0, "行菜单入口文案：" + rowLabel);
  await evaluate(`(() => { document.body.click(); return true; })()`);

  console.log("\n[D] 抽屉更多菜单：复制工作项");
  await click(`[data-row-menu="${SRC}"]`);
  await waitFor(`!!document.querySelector('[data-row-act="edit"]')`, "再次打开行菜单");
  await click('[data-row-act="edit"]');
  await waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "打开源工作项抽屉", 15000);
  await click("#btnTaskMore");
  await waitFor(`!!document.querySelector('[data-task-more="clone"]')`, "抽屉菜单出现复制入口", 10000);
  const drawerLabel = await evaluate(`document.querySelector('[data-task-more="clone"]').textContent.trim()`);
  assert(drawerLabel.indexOf("复制工作项") >= 0, "抽屉菜单入口文案：" + drawerLabel);
  await click('[data-task-more="clone"]');
  let count = 0;
  for(let i = 0; i < 40; i++){
    count = Number(sql(`SELECT COUNT(*) FROM task WHERE workspace_id='${WS}' AND req_id='${PJ}' AND id<>'${SRC}'`));
    if(count >= 2) break;
    await sleep(250);
  }
  assert(count === 2, "抽屉再次复制后共 2 条副本：" + count);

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
