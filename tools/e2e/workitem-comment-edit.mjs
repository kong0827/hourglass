/* 工作项整改批次 3：评论可编辑
   覆盖：
     A 只有作者本人能看到「编辑」，别人的评论没有入口；
     B 就地编辑保存：正文落库、显示「已编辑」、时间线留痕；
     C 取消不保存；空正文被拦截；
     D Ctrl/⌘ + Enter 保存；
     E 超过 2000 字的接口请求被拒绝（与创建契约一致）。
   数据：E2Ews01 + E2Ecmt1 / E2Ecm01，评论 900001/900002，按 ID 清理。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2Ecmt1";
const TASK = "E2Ecm01";
const OWNER_ID = "E2Eu01";
const OWNER_NAME = "E2E负责人";
const OTHER_ID = "E2Eu02";
const MY_COMMENT = 900001;
const OTHER_COMMENT = 900002;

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
  sql(`DELETE FROM task_tag WHERE task_id='${TASK}'`);
  sql(`DELETE FROM task_log WHERE task_id='${TASK}'`);
  sql(`DELETE FROM task_comment WHERE task_id='${TASK}' OR id IN (${MY_COMMENT},${OTHER_COMMENT})`);
  sql(`DELETE FROM time_log WHERE task_id='${TASK}'`);
  sql(`DELETE FROM attachment WHERE workspace_id='${WS}' AND target_kind='task' AND target_id='${TASK}'`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${TASK}','${PJ}')`);
  sql(`DELETE FROM task WHERE id='${TASK}'`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E评论批次项目', 'active', 'standard', '${OWNER_ID}', 99)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', '${OWNER_ID}', 'write')`);
  sql(`INSERT INTO task (id, workspace_id, title, item_type, item_no, owner, owner_user_id, req_id,
         board_column, priority, created_at, updated_at)
       VALUES ('${TASK}','${WS}','E2E评论编辑任务','task',921,'${OWNER_NAME}','${OWNER_ID}','${PJ}',
         'backlog','P2',NOW(),NOW())`);
  sql(`INSERT INTO task_comment (id, task_id, workspace_id, author_id, author_name, content)
       VALUES (${MY_COMMENT}, '${TASK}', '${WS}', '${OWNER_ID}', '${OWNER_NAME}', '原始评论内容'),
              (${OTHER_COMMENT}, '${TASK}', '${WS}', '${OTHER_ID}', '其他成员', '别人的评论')`);
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9483);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "workitem-comment-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;

const bodyText = id => `(() => { const el = document.querySelector('.comment-item[data-cid="${id}"] .ci-body'); return el ? el.textContent : null; })()`;
const commentRow = id => sql(`SELECT content, edited_at FROM task_comment WHERE id=${id}`).split("\t");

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
  const setText = (sel, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if(!el) return false;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);

  console.log("工作项评论编辑 端到端验证\n  地址：" + BASE);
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

  console.log("\n[A] 只有作者本人有编辑入口");
  await call("Page.navigate", { url: BASE + "/#/list" });
  await waitFor(`document.body.dataset.view === "list" && !!document.querySelector('[data-row-menu="${TASK}"]')`, "列表载入夹具", 30000);
  await click(`[data-row-menu="${TASK}"]`);
  await waitFor(`!!document.querySelector('[data-row-act="edit"]')`, "行菜单出现编辑入口", 10000);
  await click('[data-row-act="edit"]');
  await waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "打开工作项抽屉", 15000);
  await waitFor(`!!document.querySelector('.comment-item[data-cid="${MY_COMMENT}"]')`, "评论加载完成", 15000);
  const mineHasEdit = await evaluate(`!!document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit]')`);
  const otherHasEdit = await evaluate(`!!document.querySelector('.comment-item[data-cid="${OTHER_COMMENT}"] [data-comment-edit]')`);
  assert(mineHasEdit === true, "自己的评论有「编辑」入口");
  assert(otherHasEdit === false, "别人的评论没有「编辑」入口");

  console.log("\n[B] 就地编辑保存：正文落库 + 已编辑 + 时间线留痕");
  await click(`.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit]`);
  const opened = await waitFor(`(() => {
    const ta = document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input');
    return ta ? { value: ta.value, max: ta.maxLength } : null;
  })()`, "编辑框出现");
  assert(opened.value === "原始评论内容", "编辑框带入原正文");
  assert(opened.max === 2000, "编辑框上限 2000：" + opened.max);
  await setText(`.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input`, "修订后的评论 <b>不是标签</b>");
  await click(`.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit-save]`);
  await waitFor(`(() => { const el = document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-time'); return el && el.textContent.indexOf("已编辑") >= 0; })()`, "列表出现已编辑", 15000);
  const savedText = await evaluate(bodyText(MY_COMMENT));
  assert(savedText === "修订后的评论 <b>不是标签</b>", "正文按纯文本展示：" + savedText);
  const escaped = await evaluate(`(document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-body').innerHTML.indexOf("&lt;b&gt;") >= 0)`);
  assert(escaped === true, "编辑内容经 HTML 转义");
  const savedRow = commentRow(MY_COMMENT);
  assert(savedRow[0] === "修订后的评论 <b>不是标签</b>", "数据库正文已更新：" + savedRow[0]);
  assert(!!savedRow[1] && savedRow[1] !== "NULL", "edited_at 已写入：" + savedRow[1]);
  const logCount = sql(`SELECT COUNT(*) FROM task_log WHERE task_id='${TASK}' AND detail='编辑了一条评论'`);
  assert(logCount === "1", "时间线记录编辑动作：" + logCount);

  console.log("\n[C] 取消不保存；空正文被拦截");
  await click(`.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit]`);
  await waitFor(`!!document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input')`, "再次打开编辑框");
  await setText(`.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input`, "这段不应保存");
  await click(`.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit-cancel]`);
  await sleep(300);
  assert(commentRow(MY_COMMENT)[0] === "修订后的评论 <b>不是标签</b>", "取消后数据库正文不变");
  assert(await evaluate(`!document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input')`), "取消后编辑框收起");
  await click(`.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit]`);
  await waitFor(`!!document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input')`, "第三次打开编辑框");
  await setText(`.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input`, "   ");
  await click(`.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit-save]`);
  await sleep(500);
  assert(await evaluate(`!!document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input')`), "空正文保存被拦截，编辑框保留");
  assert(commentRow(MY_COMMENT)[0] === "修订后的评论 <b>不是标签</b>", "空正文未写库");
  await click(`.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit-cancel]`);

  console.log("\n[D] Ctrl/⌘ + Enter 保存");
  await click(`.comment-item[data-cid="${MY_COMMENT}"] [data-comment-edit]`);
  await waitFor(`!!document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input')`, "打开编辑框");
  await setText(`.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input`, "快捷键保存的评论");
  await evaluate(`(() => {
    const ta = document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-edit-input');
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    return true;
  })()`);
  await waitFor(`(() => { const el = document.querySelector('.comment-item[data-cid="${MY_COMMENT}"] .ci-body'); return el && el.textContent === "快捷键保存的评论"; })()`, "快捷键保存生效", 15000);
  assert(commentRow(MY_COMMENT)[0] === "快捷键保存的评论", "快捷键保存已写库");

  console.log("\n[E] 超过 2000 字的编辑请求被拒绝");
  const tooLong = await evaluate(`(async () => {
    const token = (document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/) || [])[1] || "";
    const res = await fetch("/hourglass/api/comments/${MY_COMMENT}?workspace=${WS}", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": decodeURIComponent(token) },
      body: JSON.stringify({ content: "错".repeat(2001) })
    });
    return await res.json();
  })()`);
  assert(tooLong && tooLong.code !== 0, "超长请求返回业务错误：" + (tooLong && tooLong.code));
  assert(String(tooLong.message || "").indexOf("2000") >= 0, "错误提示说明 2000 字上限：" + tooLong.message);
  assert(commentRow(MY_COMMENT)[0] === "快捷键保存的评论", "超长请求未改动正文");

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
