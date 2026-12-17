/* 任意选中提醒（锚点提醒）端到端验证
 * 覆盖：
 *   A 工作项描述划选 → 浮条样式（产品 .btn.sm.soft 令牌）→ 弹层锚点卡 → 落库（正文锚点）
 *   B 工作项评论划选 / 评论「提醒」→ 评论锚点落库
 *   C 需求描述划选 → 需求正文锚点；需求评论「提醒我」→ 评论锚点
 *   D 文档正文划选 → 阅读浮条「提醒」→ 文档正文锚点；文档评论「提醒我」→ 评论锚点
 *   E 文档只读表格单击单元格 → 浮条（.btn.xs.soft）→ 表格锚点落库
 *   F 版本评论「提醒我」→ 版本评论锚点
 *   G 提醒中心：锚点行展示 + 「打开定位」主按钮样式 + 点开逐类定位（正文覆盖层、评论高亮、单元格定位环）
 *   H 深链 r= / scheduled_reminder 通知 ref_sub_id 与跨空间接力
 *   I 回退：原评论删除、正文修改、表格变化
 * 数据：E2Ews01 + Ue2eowner01 下的 E2Eany* 夹具，开始/结束按固定 ID 清理。
 * 运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const OWNER_ID = "Ue2eowner01";
const OWNER_NAME = "E2E 账号";
const WS2 = "E2Eanyws2";
const PJ = "E2Eanypj1";
const TASK = "E2Eanytask1";
const DEM = "E2Eanydem1";
const DOC = "E2Eanydoc1";
const VER = "E2Eanyver1";
const TASK_CMT = 980001;
const DEM_CMT = "E2Eanydmc1";
const DOC_CMT = "E2Eanydc1";
const VER_CMT = "E2Eanyvc1";
const PJ2 = "E2Eanypj2";
const TASK2 = "E2Eanyt2";
const TASK2_CMT = 980002;
const RM2 = "RME2Eany2";

const TASK_DESC = "这是工作项描述里的一段独一无二的句子，用来验证划选提醒。";
const TASK_CMT_TEXT = "这是工作项评论正文内容，可以整段提醒。";
const DEM_DESC = "这是需求描述里的一段独一无二的句子，用来验证划选提醒。";
const DEM_CMT_TEXT = "这是需求评论正文内容，可以整条提醒。";
const DOC_PARA = "这是用于任意选中提醒的正文段落，独一无二。";
const DOC_CMT_TEXT = "这是文档评论正文内容，可以整条提醒。";
const VER_CMT_TEXT = "这是版本评论正文内容，可以整条提醒。";
const TASK2_CMT_TEXT = "这是跨空间工作项评论正文内容。";
const DOC_MD = [
  "# E2E任意选中提醒文档",
  "",
  DOC_PARA,
  "",
  "第二段：继续阅读并选择这里的一句话。",
  "",
  "| 名称 | 数值 |",
  "| --- | --- |",
  "| 甲一 | 乙二 |",
  "| 丙三 | 丁四 |",
  "",
  "结尾段落。"
].join("\n");

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
const sqlStr = s => String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "''");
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
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text) && !/Plugin version mismatch/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 超时：" + method)), 30000);
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); },
                            reject: e => { clearTimeout(timer); reject(e); } });
    });
  }
}

const SSE_MOCK = `(() => {
  try { localStorage.setItem("ds.rrdReadLock", "1"); } catch (e) {}
  window.EventSource = class { constructor(){ this.readyState = 1; }
    addEventListener(){} removeEventListener(){} close(){ this.readyState = 2; } };
})();`;

function wipeFixtures(){
  sql(`DELETE FROM reminder WHERE workspace_id IN ('${WS}','${WS2}')`);
  sql(`DELETE FROM app_notification WHERE user_id='${OWNER_ID}' AND (ref_id IN ('${TASK}','${DEM}','${DOC}','${VER}','${TASK2}') OR title LIKE '定时提醒：E2E任意%')`);
  sql(`DELETE FROM task_comment WHERE task_id IN ('${TASK}','${TASK2}') OR id IN (${TASK_CMT},${TASK2_CMT})`);
  sql(`DELETE FROM demand_comment WHERE demand_id='${DEM}'`);
  sql(`DELETE FROM req_doc_comment WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM version_comment WHERE version_id='${VER}'`);
  sql(`DELETE FROM work_activity WHERE workspace_id IN ('${WS}','${WS2}') AND entity_id IN ('${PJ}','${TASK}','${DEM}','${DOC}','${VER}','${PJ2}','${TASK2}')`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM doc_section WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM version_project WHERE version_id='${VER}'`);
  sql(`DELETE FROM project_version WHERE id='${VER}'`);
  sql(`DELETE FROM requirement_doc WHERE id='${DOC}'`);
  sql(`DELETE FROM demand WHERE id='${DEM}'`);
  sql(`DELETE FROM task WHERE id IN ('${TASK}','${TASK2}')`);
  sql(`DELETE FROM project_member WHERE project_id IN ('${PJ}','${PJ2}')`);
  sql(`DELETE FROM requirement WHERE id IN ('${PJ}','${PJ2}')`);
  sql(`DELETE FROM workspace_member WHERE workspace_id='${WS2}'`);
  sql(`DELETE FROM workspace WHERE id='${WS2}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E任意提醒项目', 'active', 'standard', '${OWNER_ID}', 98)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', '${OWNER_ID}', 'write')`);
  sql(`INSERT INTO task (id, workspace_id, title, description, item_type, item_no, owner, owner_user_id, req_id,
         board_column, priority, created_at, updated_at)
       VALUES ('${TASK}','${WS}','E2E任意提醒工作项','${sqlStr(TASK_DESC)}','task',9801,'${OWNER_NAME}','${OWNER_ID}','${PJ}',
         'backlog','P2',NOW(),NOW())`);
  sql(`INSERT INTO task_comment (id, task_id, workspace_id, author_id, author_name, content)
       VALUES (${TASK_CMT}, '${TASK}', '${WS}', '${OWNER_ID}', '${OWNER_NAME}', '${sqlStr(TASK_CMT_TEXT)}')`);
  sql(`INSERT INTO demand (id, workspace_id, req_id, demand_no, title, description, accept_text, item_kind, priority, status, created_by)
       VALUES ('${DEM}','${WS}','${PJ}',9801,'E2E任意提醒需求','${sqlStr(DEM_DESC)}','验收口径：${sqlStr(DEM_DESC)}','新功能','P2','review','${OWNER_ID}')`);
  sql(`INSERT INTO demand_comment (id, workspace_id, demand_id, user_id, content)
       VALUES ('${DEM_CMT}','${WS}','${DEM}','${OWNER_ID}','${sqlStr(DEM_CMT_TEXT)}')`);
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, category_id, parent_id, title, doc_type, content, format,
         content_brief, status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}','${WS}','${PJ}',NULL,NULL,'E2E任意提醒文档','technical','${sqlStr(DOC_MD)}','markdown',
         'E2E任意提醒文档','active',NOW(),'team','e2eowner','${OWNER_ID}')`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${DOC_CMT}','${WS}','${DOC}','${OWNER_ID}','${sqlStr(DOC_CMT_TEXT)}',NULL,NOW())`);
  sql(`INSERT INTO project_version (id, workspace_id, req_id, name, status)
       VALUES ('${VER}','${WS}','${PJ}','E2E任意提醒版本','planned')`);
  sql(`INSERT INTO version_project (workspace_id, version_id, project_id)
       VALUES ('${WS}','${VER}','${PJ}')`);
  sql(`INSERT INTO version_comment (id, workspace_id, version_id, user_id, content, resolved_at, resolved_by)
       VALUES ('${VER_CMT}','${WS}','${VER}','${OWNER_ID}','${sqlStr(VER_CMT_TEXT)}',NOW(),'${OWNER_ID}')`);
  /* 跨空间接力：第二空间 + 工作项/评论 + 一条已锚定的提醒 */
  sql(`INSERT INTO workspace (id, name, type, owner_id) VALUES ('${WS2}','E2E任意提醒空间','shared','${OWNER_ID}')`);
  sql(`INSERT INTO workspace_member (workspace_id, user_id, role, project_access_mode)
       VALUES ('${WS2}','${OWNER_ID}','owner','all')`);
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ2}', '${WS2}', 'E2E任意提醒跨空间项目', 'active', 'standard', '${OWNER_ID}', 98)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS2}', '${PJ2}', '${OWNER_ID}', 'write')`);
  sql(`INSERT INTO task (id, workspace_id, title, description, item_type, item_no, owner, owner_user_id, req_id,
         board_column, priority, created_at, updated_at)
       VALUES ('${TASK2}','${WS2}','E2E任意提醒跨空间工作项','跨空间描述','task',9802,'${OWNER_NAME}','${OWNER_ID}','${PJ2}',
         'backlog','P2',NOW(),NOW())`);
  sql(`INSERT INTO task_comment (id, task_id, workspace_id, author_id, author_name, content)
       VALUES (${TASK2_CMT}, '${TASK2}', '${WS2}', '${OWNER_ID}', '${OWNER_NAME}', '${sqlStr(TASK2_CMT_TEXT)}')`);
  sql(`INSERT INTO reminder (id, workspace_id, object_type, object_id, object_title, req_id, creator_id,
         anchor_kind, anchor_ref, anchor_quote, anchor_label, fire_at, status)
       VALUES ('${RM2}','${WS2}','task','${TASK2}','E2E任意提醒跨空间工作项','${PJ2}','${OWNER_ID}',
         'comment','${TASK2_CMT}','${sqlStr(TASK2_CMT_TEXT)}','评论 · ${OWNER_NAME}',DATE_ADD(NOW(), INTERVAL 1 DAY),'scheduled')`);
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9850 + Math.floor(Math.random() * 100)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "any-remind-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor, cdp;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-any-remind-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

const reminderRow = id => sql(`SELECT anchor_kind, IFNULL(anchor_ref,''), IFNULL(anchor_quote,''), IFNULL(anchor_label,''), status
  FROM reminder WHERE id='${sqlStr(id)}'`).split("\t");
const latestReminder = (type, obj, kind) => sql(`SELECT id, anchor_kind, IFNULL(anchor_ref,''), IFNULL(anchor_quote,''), IFNULL(anchor_label,'')
  FROM reminder WHERE workspace_id='${WS}' AND object_type='${type}' AND object_id='${obj}'${kind ? ` AND anchor_kind='${sqlStr(kind)}'` : ''}
  ORDER BY created_at DESC, id DESC LIMIT 1`).split("\t");

async function clearToasts(){
  await evaluate(`(() => { const w = document.getElementById("toastWrap"); if(w) w.innerHTML = ""; return true; })()`);
}
async function waitToast(part, timeout = 6000){
  return waitFor(`(() => { const ts = Array.from(document.querySelectorAll("#toastWrap .toast .tmsg"));
    const hit = ts.find(t => (t.textContent || "").indexOf(${JSON.stringify(part)}) >= 0);
    return hit ? hit.textContent : null; })()`, "提示「" + part + "」", timeout);
}

/* 在作用域里选中一段文字并触发 mouseup，走真实的选择事件链 */
async function selectIn(scopeSel, needle){
  return evaluate(`(async () => {
    const scope = document.querySelector(${JSON.stringify(scopeSel)});
    if(!scope) return { ok: false, why: "找不到作用域" };
    try { scope.scrollIntoView({ block: "center", inline: "nearest" }); } catch(e) {}
    await new Promise(r => setTimeout(r, 180));
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    let n; const nodes = [];
    while((n = walker.nextNode())) nodes.push(n);
    for(const node of nodes){
      const at = (node.nodeValue || "").indexOf(${JSON.stringify(needle)});
      if(at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + ${JSON.stringify(needle)}.length);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const target = node.parentElement || scope;
      target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window, button: 0, clientX: 400, clientY: 300 }));
      const rect = range.getBoundingClientRect();
      return { ok: true, text: sel.toString(), left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    }
    return { ok: false, why: "作用域内找不到文本：" + ${JSON.stringify(needle)} };
  })()`);
}

async function modalAnchor(){
  return evalOrNull(`(() => {
    const l = document.querySelector(".reminder-layer");
    if(!l) return null;
    const c = l.querySelector("[data-rm-anchor-card]");
    if(c){
      return {
        kind: c.getAttribute("data-rm-anchor-kind"),
        label: (c.querySelector(".ac-label") || {}).textContent || "",
        where: (c.querySelector(".ac-where") || {}).textContent || "",
        quote: (c.querySelector(".ac-quote") || {}).textContent || "",
        note: (c.querySelector(".ac-note") || {}).textContent || "",
        hasPin: !!c.querySelector(".ac-pin svg"),
        title: (l.querySelector("h2") || {}).textContent || "",
        objectLine: (l.querySelector(".sheet-head .desc") || {}).textContent || ""
      };
    }
    const p = l.querySelector("[data-rm-anchor-plain]");
    return { plain: true, label: p ? ((p.querySelector(".ac-label") || {}).textContent || "") : "" };
  })()`);
}
async function evalOrNull(expr){
  try{ return await evaluate(expr); }catch(e){ return null; }
}
async function submitReminder(){
  await clearToasts();
  await waitFor(`!!document.querySelector(".reminder-layer form [type=submit]")`, "提醒提交按钮", 10000);
  await evaluate(`(() => { const b = document.querySelector(".reminder-layer form [type=submit]"); b.click(); return true; })()`);
  await waitFor(`!document.querySelector(".reminder-layer")`, "提醒弹层关闭", 15000);
  return waitToast("已设置提醒");
}
async function closeReminderModal(){
  await evaluate(`(() => { const b = document.querySelector(".reminder-layer [data-rm-cancel]"); if(b) b.click(); return true; })()`);
  await waitFor(`!document.querySelector(".reminder-layer")`, "关闭提醒弹层", 10000);
}
async function clickSel(sel){
  return evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
}
async function openReminderCenter(){
  await evaluate(`(() => { try { history.replaceState(null, "", "#/reminders"); } catch(e) { location.hash = "#/reminders"; }
    window.dispatchEvent(new PopStateEvent("popstate")); return true; })()`);
  await waitFor(`document.body.dataset.view === "reminders" && !!document.querySelector('#view-reminders [data-rm-body]')`, "提醒中心", 15000);
}
async function centerRow(id){
  await openReminderCenter();
  await waitFor(`!!document.querySelector('.rm-row[data-rm-id="${id}"]')`, "提醒行 " + id, 15000);
  return evaluate(`(() => {
    const row = document.querySelector('.rm-row[data-rm-id="${id}"]');
    if(!row) return null;
    const a = row.querySelector(".rm-anchor");
    const link = row.querySelector("a.rm-open-locate");
    const cs = link ? getComputedStyle(link) : null;
    return {
      status: row.getAttribute("data-rm-status"),
      hasAnchor: !!a,
      anchorClass: a ? a.className : "",
      lab: a && a.querySelector(".lab") ? a.querySelector(".lab").textContent : "",
      quote: a && a.querySelector(".q") ? a.querySelector(".q").textContent : "",
      staleText: a && a.querySelector(".rm-anchor-stale") ? a.querySelector(".rm-anchor-stale").textContent : "",
      pinSvg: !!(a && a.querySelector(".pin svg")),
      linkText: link ? link.textContent.trim() : "",
      linkHref: link ? link.getAttribute("href") : "",
      linkClass: link ? link.className : "",
      linkStyle: cs ? { h: link.getBoundingClientRect().height, fs: cs.fontSize, radius: cs.borderRadius,
        bg: cs.backgroundColor, color: cs.color, td: cs.textDecorationLine } : null
    };
  })()`);
}
async function openLocate(id){
  await clearToasts();
  const href = await evaluate(`(() => { const row = document.querySelector('.rm-row[data-rm-id="${id}"]');
    if(!row) return null; const a = row.querySelector("a.rm-open-locate"); if(!a) return null;
    const h = a.getAttribute("href"); a.click(); return h; })()`);
  await sleep(120);
  return href;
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
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
  try{ await cdp.send("Page.bringToFront", {}, sessionId); }catch(e){}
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
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };

  console.log("任意选中提醒 端到端验证\n  地址：" + BASE);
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
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if(curWs !== WS){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === "${WS}")`, "切回工作空间", 20000);
  }
  const locked = await evaluate(`localStorage.getItem("ds.rrdReadLock")`);
  assert(locked === "1", "阅读锁定已预置（文档走只读渲染）");

  /* ===================== A 工作项描述划选 ===================== */
  console.log("\n[A] 工作项描述划选 → 浮条 → 弹层锚点卡 → 落库");
  await evaluate(`import("./js/core/task-actions.js").then(m => m.openTaskById("${TASK}"))`);
  await waitFor(`document.getElementById("taskDrawer").classList.contains("on") && !!document.querySelector("#readDesc") && document.querySelector("#readDesc").textContent.indexOf(${JSON.stringify(TASK_DESC.slice(0, 10))}) >= 0`, "工作项抽屉描述就绪", 20000);
  const selA = await selectIn("#readDesc", "工作项描述里的一段独一无二的句子");
  assert(selA && selA.ok, "描述内可划选目标文字");
  await waitFor(`(() => { const p = document.querySelector(".sel-remind-pill"); return p && !p.hidden && p.getBoundingClientRect().width > 0; })()`, "描述选区浮条出现", 8000);
  const pillStyle = await evaluate(`(() => {
    const p = document.querySelector(".sel-remind-pill");
    const cs = getComputedStyle(p);
    const ic = p.querySelector("svg");
    return { cls: p.className, text: p.textContent.trim(), h: p.getBoundingClientRect().height,
      fs: cs.fontSize, fw: cs.fontWeight, pad: cs.paddingTop + " " + cs.paddingRight, radius: cs.borderRadius,
      bg: cs.backgroundColor, border: cs.borderColor, color: cs.color, shadow: cs.boxShadow,
      icon: ic ? ic.getBoundingClientRect().width : 0, z: cs.zIndex };
  })()`);
  assert(/\bbtn\b/.test(pillStyle.cls) && /\bsm\b/.test(pillStyle.cls) && /\bsoft\b/.test(pillStyle.cls), "浮条使用产品按钮 .btn.sm.soft：" + pillStyle.cls);
  assert(pillStyle.text === "提醒", "浮条文案为「提醒」：" + pillStyle.text);
  assert(Math.abs(pillStyle.h - 28) < 0.6, "浮条高度 28px（.btn.sm）：" + pillStyle.h);
  assert(pillStyle.fs === "11.5px", "浮条字号 11.5px：" + pillStyle.fs);
  assert(pillStyle.radius === "8px", "浮条圆角 8px：" + pillStyle.radius);
  assert(pillStyle.bg === "rgb(239, 244, 255)", "浮条主色浅底 #EFF4FF：" + pillStyle.bg);
  assert(pillStyle.border === "rgb(191, 211, 254)", "浮条描边 #BFD3FE：" + pillStyle.border);
  assert(pillStyle.color === "rgb(29, 78, 216)", "浮条文字色 #1D4ED8：" + pillStyle.color);
  assert(pillStyle.pad === "0px 9px", "浮条内边距 0 9px：" + pillStyle.pad);
  assert(pillStyle.icon >= 11 && pillStyle.icon <= 14, "浮条铃铛图标 13：" + pillStyle.icon);
  await shot("01-task-desc-pill");
  await clickSel(".sel-remind-pill");
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="text"]')`, "描述提醒弹层锚点卡", 10000);
  const cardA = await modalAnchor();
  assert(cardA.kind === "text", "锚点卡类型 text：" + cardA.kind);
  assert(cardA.label === "描述 · 选中文字", "锚点卡标题为 描述 · 选中文字：" + cardA.label);
  assert(cardA.where.indexOf("文字选区") >= 0, "锚点卡说明含 文字选区：" + cardA.where);
  assert(cardA.quote.indexOf("工作项描述里的一段独一无二的句子") >= 0, "锚点卡展示引用文字：" + cardA.quote);
  assert(cardA.hasPin === true, "锚点卡有位置图标");
  await shot("02-task-desc-anchor-card");
  const toastA = await submitReminder();
  assert(/已设置提醒/.test(toastA || ""), "保存后提示已设置提醒：" + toastA);
  const rmTaskText = latestReminder("task", TASK, "text");
  assert(rmTaskText[1] === "text", "DB 锚点类型 text：" + rmTaskText[1]);
  assert(/^t:[0-9a-f]{12}$/.test(rmTaskText[2]), "DB 文字锚点 ref 为 t:+12位哈希：" + rmTaskText[2]);
  assert(rmTaskText[3].indexOf("工作项描述里的一段独一无二的句子") >= 0, "DB 锚点引用已折叠写入：" + rmTaskText[3]);
  assert(rmTaskText[4] === "描述 · 选中文字", "DB 锚点标题由服务端规范化：" + rmTaskText[4]);
  const RM_TASK_TEXT = rmTaskText[0];

  /* ===================== B 工作项评论 ===================== */
  console.log("\n[B] 工作项评论划选 / 评论「提醒」入口");
  await waitFor(`!!document.querySelector('.comment-item[data-cid="${TASK_CMT}"] .ci-body')`, "工作项评论加载", 15000);
  const selB = await selectIn(`.comment-item[data-cid="${TASK_CMT}"] .ci-body`, "工作项评论正文内容");
  assert(selB && selB.ok, "工作项评论正文可划选");
  await waitFor(`(() => { const p = document.querySelector(".sel-remind-pill"); return p && !p.hidden; })()`, "评论选区浮条出现", 8000);
  await clickSel(".sel-remind-pill");
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="comment"]')`, "工作项评论提醒弹层", 10000);
  const cardB = await modalAnchor();
  assert(cardB.kind === "comment", "评论选区锚点卡类型 comment：" + cardB.kind);
  assert(cardB.label === "评论", "评论选区锚点卡标题 评论：" + cardB.label);
  assert(cardB.quote.indexOf("工作项评论正文内容") >= 0, "评论选区锚点卡带选中引用：" + cardB.quote);
  const toastB = await submitReminder();
  assert(/已设置提醒/.test(toastB || ""), "评论提醒已保存");
  const rmTaskCmt = latestReminder("task", TASK, "comment");
  assert(rmTaskCmt[1] === "comment", "DB 评论锚点类型 comment：" + rmTaskCmt[1]);
  assert(rmTaskCmt[2] === String(TASK_CMT), "DB 评论锚点 ref 为评论 ID：" + rmTaskCmt[2]);
  assert(rmTaskCmt[3] === TASK_CMT_TEXT, "DB 评论引用为服务端整段快照：" + rmTaskCmt[3]);
  assert(rmTaskCmt[4].indexOf("评论 · ") === 0, "DB 评论锚点标题带位置与作者：" + rmTaskCmt[4]);
  const RM_TASK_COMMENT = rmTaskCmt[0];

  /* 评论下「提醒」按钮同样带评论锚点 */
  await clickSel(`.comment-item[data-cid="${TASK_CMT}"] [data-comment-remind]`);
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="comment"]')`, "评论提醒按钮弹层", 10000);
  assert((await modalAnchor()).label === "评论", "评论「提醒」按钮也带评论锚点卡");
  await closeReminderModal();

  /* ===================== C 需求描述 + 需求评论 ===================== */
  console.log("\n[C] 需求描述划选 / 需求评论「提醒我」");
  await evaluate(`import("./js/views/demands.js").then(m => m.openDemandDetailById("${DEM}"))`);
  await waitFor(`!!document.querySelector("#demandDescView") && document.querySelector("#demandDescView").textContent.indexOf(${JSON.stringify(DEM_DESC.slice(0, 10))}) >= 0`, "需求详情描述就绪", 15000);
  const selC = await selectIn("#demandDescView", "需求描述里的一段独一无二的句子");
  assert(selC && selC.ok, "需求描述可划选");
  await waitFor(`(() => { const p = document.querySelector(".sel-remind-pill"); return p && !p.hidden; })()`, "需求选区浮条出现", 8000);
  await clickSel(".sel-remind-pill");
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="text"]')`, "需求描述提醒弹层", 10000);
  const cardC = await modalAnchor();
  assert(cardC.label === "需求描述 · 选中文字", "需求描述锚点卡标题：" + cardC.label);
  assert(cardC.quote.indexOf("需求描述里的一段独一无二的句子") >= 0, "需求描述锚点卡引用：" + cardC.quote);
  await submitReminder();
  const rmDemText = latestReminder("demand", DEM, "text");
  assert(rmDemText[1] === "text" && /^t:[0-9a-f]{12}$/.test(rmDemText[2]), "需求正文锚点落库：" + rmDemText[1] + "/" + rmDemText[2]);
  assert(rmDemText[4] === "需求描述 · 选中文字", "需求正文锚点标题：" + rmDemText[4]);
  const RM_DEM_TEXT = rmDemText[0];

  /* 需求评论「提醒我」按钮（评论页签，需切到可见页签再量尺寸） */
  await waitFor(`!!document.querySelector('[data-dem-comment-remind="${DEM_CMT}"]') || !!document.querySelector('[data-dem-comment-id="${DEM_CMT}"]')`, "需求评论加载", 15000);
  const demBtnVisible = await evaluate(`(() => { const b = document.querySelector('[data-dem-comment-remind="${DEM_CMT}"]');
    return !!(b && b.getBoundingClientRect().width > 0); })()`);
  if(!demBtnVisible){
    const tabBtn = await clickSel('[data-dem-tab="comments"]');
    assert(tabBtn === true, "切到需求评论页签");
    await waitFor(`(() => { const b = document.querySelector('[data-dem-comment-remind="${DEM_CMT}"]');
      return !!(b && b.getBoundingClientRect().width > 0); })()`, "需求评论提醒我按钮", 10000);
  }
  const demBtnStyle = await evaluate(`(() => { const b = document.querySelector('[data-dem-comment-remind="${DEM_CMT}"]');
    const cs = getComputedStyle(b); return { cls: b.className, h: b.getBoundingClientRect().height, fs: cs.fontSize, radius: cs.borderRadius,
      bg: cs.backgroundColor, border: cs.borderColor, color: cs.color, text: b.textContent.trim() }; })()`);
  assert(/\bbtn\b/.test(demBtnStyle.cls) && /\bsm\b/.test(demBtnStyle.cls) && /\bsoft\b/.test(demBtnStyle.cls), "需求评论提醒按钮 .btn.sm.soft：" + demBtnStyle.cls);
  assert(Math.abs(demBtnStyle.h - 28) < 0.6 && demBtnStyle.fs === "11.5px" && demBtnStyle.radius === "8px", "需求评论提醒按钮尺寸与产品按钮一致：" + demBtnStyle.h + "/" + demBtnStyle.fs + "/" + demBtnStyle.radius);
  assert(demBtnStyle.bg === "rgb(239, 244, 255)" && demBtnStyle.color === "rgb(29, 78, 216)", "需求评论提醒按钮配色与产品一致：" + demBtnStyle.bg + "/" + demBtnStyle.color);
  await clickSel(`[data-dem-comment-remind="${DEM_CMT}"]`);
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="comment"]')`, "需求评论提醒弹层", 10000);
  const cardC2 = await modalAnchor();
  assert(cardC2.label === "评论" && cardC2.quote.indexOf(DEM_CMT_TEXT) >= 0, "需求评论锚点卡带整条评论引用：" + cardC2.label + "/" + cardC2.quote);
  await submitReminder();
  const rmDemCmt = latestReminder("demand", DEM, "comment");
  assert(rmDemCmt[1] === "comment" && rmDemCmt[2] === DEM_CMT, "需求评论锚点落库：" + rmDemCmt[1] + "/" + rmDemCmt[2]);
  assert(rmDemCmt[4].indexOf("评论 · ") === 0, "需求评论锚点标题：" + rmDemCmt[4]);
  const RM_DEM_COMMENT = rmDemCmt[0];

  /* 需求评论正文划选同样带评论锚点 */
  const selC2 = await selectIn(`#demCommentList [data-dem-comment-id="${DEM_CMT}"] .reqdoc-comment-body`, "需求评论正文内容");
  assert(selC2 && selC2.ok, "需求评论正文可划选");
  await waitFor(`(() => { const p = document.querySelector(".sel-remind-pill"); return p && !p.hidden; })()`, "需求评论选区浮条", 8000);
  await clickSel(".sel-remind-pill");
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="comment"]')`, "需求评论选区弹层", 10000);
  assert((await modalAnchor()).label === "评论", "需求评论正文划选锚定到该评论");
  await closeReminderModal();

  /* ===================== D 文档正文 + 文档评论 ===================== */
  console.log("\n[D] 文档正文划选（阅读浮条「提醒」）/ 文档评论「提醒我」");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocComments("${DOC}"))`);
  await waitFor(`!!document.querySelector("#reqDocReaderBody") && document.querySelector("#reqDocReaderBody").textContent.indexOf(${JSON.stringify(DOC_PARA.slice(0, 10))}) >= 0`, "文档阅读正文就绪", 25000);
  await waitFor(`!!document.querySelector("#rrdComments") && document.querySelector("#rrdComments").textContent.indexOf(${JSON.stringify(DOC_CMT_TEXT.slice(0, 6))}) >= 0`, "文档评论侧栏加载", 20000);
  const docReadOnly = await evaluate(`(() => {
    const body = document.querySelector("#reqDocReaderBody");
    if(!body) return false;
    if(body.querySelector(".rrd-vditor.is-editing") || body.classList.contains("rrd-live")) return false;
    var ce = body.querySelector('[contenteditable="true"]');
    if(ce && !ce.closest(".rrd-vditor.is-readonly")) return false;
    return !!body.querySelector(".rrd-vditor.is-readonly");
  })()`);
  assert(docReadOnly === true, "锁定阅读：文档正文为只读渲染（无编辑实例）");
  const selD = await selectIn("#reqDocReaderBody", "用于任意选中提醒的正文段落");
  assert(selD && selD.ok, "文档正文可划选");
  await waitFor(`(() => { const b = document.querySelector(".rrd-sel-bubble"); return b && b.style.display !== "none" && !!b.querySelector('[data-rrd-sel-act="remind"]'); })()`, "文档选区浮条含提醒动作", 8000);
  const docBubble = await evaluate(`(() => { const b = document.querySelector(".rrd-sel-bubble"); const btn = b.querySelector('[data-rrd-sel-act="remind"]');
    const cs = getComputedStyle(b); return { cls: b.className, text: btn.textContent.trim(), btnCls: btn.className,
      h: b.getBoundingClientRect().height, bg: cs.backgroundColor, radius: cs.borderRadius, z: cs.zIndex,
      btnCount: b.querySelectorAll("[data-rrd-sel-act]").length }; })()`);
  assert(docBubble.text === "提醒", "文档正文选区浮条有「提醒」动作：" + docBubble.text);
  assert(docBubble.btnCount >= 1, "文档选区浮条原有动作仍在（未另起重复浮条）");
  assert(await evaluate(`document.querySelectorAll(".sel-remind-pill:not([hidden])").length`) === 0, "文档正文不会叠出第二个选区浮条");
  await shot("03-doc-sel-bubble");
  await clickSel('.rrd-sel-bubble [data-rrd-sel-act="remind"]');
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="text"]')`, "文档正文提醒弹层", 10000);
  const cardD = await modalAnchor();
  assert(cardD.label === "文档正文 · 选中文字", "文档正文锚点卡标题：" + cardD.label);
  assert(cardD.quote.indexOf("用于任意选中提醒的正文段落") >= 0, "文档正文锚点卡引用：" + cardD.quote);
  await submitReminder();
  const rmDocText = latestReminder("doc", DOC, "text");
  assert(rmDocText[1] === "text" && /^t:[0-9a-f]{12}$/.test(rmDocText[2]), "文档正文锚点落库：" + rmDocText[1] + "/" + rmDocText[2]);
  assert(rmDocText[4] === "文档正文 · 选中文字", "文档正文锚点标题：" + rmDocText[4]);
  const RM_DOC_TEXT = rmDocText[0];

  await clickSel(`[data-rrd-remind-comment="${DOC_CMT}"]`);
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="comment"]')`, "文档评论提醒弹层", 10000);
  const cardD2 = await modalAnchor();
  assert(cardD2.label === "文档评论", "文档评论锚点卡标题：" + cardD2.label);
  assert(cardD2.quote.indexOf(DOC_CMT_TEXT) >= 0, "文档评论锚点卡引用整条评论：" + cardD2.quote);
  await submitReminder();
  const rmDocCmt = latestReminder("doc", DOC, "comment");
  assert(rmDocCmt[1] === "comment" && rmDocCmt[2] === DOC_CMT, "文档评论锚点落库：" + rmDocCmt[1] + "/" + rmDocCmt[2]);
  assert(rmDocCmt[4].indexOf("文档评论 · ") === 0, "文档评论锚点标题：" + rmDocCmt[4]);
  const RM_DOC_COMMENT = rmDocCmt[0];

  /* 文档评论正文划选 → 浮条（selection-remind）锚定评论 */
  await selectIn(`[data-rrd-comment-id="${DOC_CMT}"] .reqdoc-comment-body`, "文档评论正文内容");
  await waitFor(`(() => { const p = document.querySelector(".sel-remind-pill"); return p && !p.hidden; })()`, "文档评论选区浮条", 8000);
  await clickSel(".sel-remind-pill");
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="comment"]')`, "文档评论选区弹层", 10000);
  const cardD3 = await modalAnchor();
  assert(cardD3.label === "文档评论" && cardD3.quote === DOC_CMT_TEXT, "文档评论正文划选锚定整条评论");
  await closeReminderModal();

  /* ===================== E 文档只读表格单元格 ===================== */
  console.log("\n[E] 文档只读表格单元格 → 浮条（.btn.xs.soft）→ 表格锚点");
  await waitFor(`!!document.querySelector("#reqDocReaderBody table") && document.querySelectorAll("#reqDocReaderBody table")[0].rows.length >= 3`, "文档表格渲染", 20000);
  await evaluate(`(() => { const t = document.querySelector("#reqDocReaderBody table"); t.scrollIntoView({ block: "center" }); return true; })()`);
  await sleep(200);
  const cellClick = await evaluate(`(() => {
    const table = document.querySelectorAll("#reqDocReaderBody table")[0];
    const cell = table.rows[1].cells[1];
    if(!cell) return null;
    cell.click();
    return { text: cell.textContent.trim(), cls: cell.className };
  })()`);
  assert(cellClick && cellClick.text === "乙二", "点击表格 B2 单元格：" + (cellClick && cellClick.text));
  await waitFor(`(() => { const f = document.querySelector(".cell-remind-fab"); return f && !f.hidden && f.getBoundingClientRect().width > 0; })()`, "单元格提醒浮条出现", 8000);
  const cellSel = await evaluate(`(() => {
    const cell = document.querySelectorAll("#reqDocReaderBody table")[0].rows[1].cells[1];
    const f = document.querySelector(".cell-remind-fab");
    const cs = getComputedStyle(f);
    const ic = f.querySelector("svg");
    const ccs = getComputedStyle(cell);
    return { cellSelected: cell.classList.contains("hg-cell-sel"), cellBg: ccs.backgroundColor,
      cls: f.className, text: f.textContent.trim(), h: f.getBoundingClientRect().height,
      fs: cs.fontSize, radius: cs.borderRadius, bg: cs.backgroundColor, border: cs.borderColor, color: cs.color,
      pad: cs.paddingTop + " " + cs.paddingRight, shadow: cs.boxShadow, icon: ic ? ic.getBoundingClientRect().width : 0,
      z: cs.zIndex };
  })()`);
  assert(cellSel.cellSelected === true, "单元格有选中态 .hg-cell-sel");
  assert(cellSel.cellBg === "rgb(239, 244, 255)", "单元格选中底色 #EFF4FF：" + cellSel.cellBg);
  assert(/\bbtn\b/.test(cellSel.cls) && /\bxs\b/.test(cellSel.cls) && /\bsoft\b/.test(cellSel.cls), "单元格浮条使用 .btn.xs.soft：" + cellSel.cls);
  assert(cellSel.text === "提醒此单元格", "单元格浮条文案：" + cellSel.text);
  assert(Math.abs(cellSel.h - 24) < 0.6, "单元格浮条高度 24px（.btn.xs）：" + cellSel.h);
  assert(cellSel.fs === "11px", "单元格浮条字号 11px：" + cellSel.fs);
  assert(cellSel.radius === "6px", "单元格浮条圆角 6px：" + cellSel.radius);
  assert(cellSel.bg === "rgb(239, 244, 255)" && cellSel.border === "rgb(191, 211, 254)" && cellSel.color === "rgb(29, 78, 216)", "单元格浮条配色与产品一致：" + cellSel.bg + "/" + cellSel.border + "/" + cellSel.color);
  assert(cellSel.icon >= 10 && cellSel.icon <= 13, "单元格浮条铃铛图标 11：" + cellSel.icon);
  assert(cellSel.shadow && cellSel.shadow !== "none", "单元格浮条有悬浮阴影");
  await shot("04-doc-cell-fab");
  await clickSel(".cell-remind-fab");
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="cell"]')`, "单元格提醒弹层", 10000);
  const cardE = await modalAnchor();
  assert(cardE.kind === "cell", "单元格锚点卡类型 cell：" + cardE.kind);
  assert(cardE.label === "文档表格 · 表1!B2", "单元格锚点卡标题：" + cardE.label);
  assert(cardE.quote === "乙二", "单元格锚点卡引用单元格文字：" + cardE.quote);
  await shot("05-doc-cell-anchor-card");
  await submitReminder();
  const rmDocCell = latestReminder("doc", DOC, "cell");
  assert(rmDocCell[1] === "cell" && rmDocCell[2] === "1!B2", "表格锚点落库 1!B2：" + rmDocCell[1] + "/" + rmDocCell[2]);
  assert(rmDocCell[3] === "乙二", "表格锚点引用落库：" + rmDocCell[3]);
  assert(rmDocCell[4] === "文档表格 · 表1!B2", "表格锚点标题落库：" + rmDocCell[4]);
  const RM_DOC_CELL = rmDocCell[0];

  /* ===================== F 版本评论 ===================== */
  console.log("\n[F] 版本评论「提醒我」→ 版本评论锚点");
  await evaluate(`import("./js/views/version.js").then(m => m.openVersionDetail("${PJ}", "${VER}", "home"))`);
  await waitFor(`!!document.querySelector('[data-vd-cmt-filter="all"]')`, "版本评论区筛选", 25000);
  await clickSel('[data-vd-cmt-filter="all"]');
  await waitFor(`!!document.querySelector('[data-vd-cmt-remind="${VER_CMT}"]')`, "版本评论提醒我按钮", 15000);
  const verBtn = await evaluate(`(() => { const b = document.querySelector('[data-vd-cmt-remind="${VER_CMT}"]');
    const cs = getComputedStyle(b);
    const sib = b.parentElement && b.parentElement.querySelector('.btn:not([data-vd-cmt-remind])');
    const scs = sib ? getComputedStyle(sib) : null;
    return { cls: b.className, text: b.textContent.trim(), h: b.getBoundingClientRect().height,
      fs: cs.fontSize, radius: cs.borderRadius, bg: cs.backgroundColor, color: cs.color, border: cs.borderColor,
      sib: sib ? { h: sib.getBoundingClientRect().height, fs: scs.fontSize, radius: scs.borderRadius, bg: scs.backgroundColor, color: scs.color, border: scs.borderColor } : null }; })()`);
  assert(/\bbtn\b/.test(verBtn.cls) && /\bsm\b/.test(verBtn.cls) && /\bsoft\b/.test(verBtn.cls), "版本评论提醒按钮 .btn.sm.soft：" + verBtn.cls);
  if(verBtn.sib){
    assert(Math.abs(verBtn.h - verBtn.sib.h) < 0.6 && verBtn.fs === verBtn.sib.fs && verBtn.radius === verBtn.sib.radius
      && verBtn.bg === verBtn.sib.bg && verBtn.color === verBtn.sib.color && verBtn.border === verBtn.sib.border,
      "版本评论提醒按钮与同排操作按钮尺寸配色一致：" + verBtn.h + "/" + verBtn.bg + "/" + verBtn.color);
  }else{
    assert(Math.abs(verBtn.h - 28) < 0.6 && verBtn.fs === "11.5px" && verBtn.radius === "8px", "版本评论提醒按钮尺寸与产品按钮一致：" + verBtn.h + "/" + verBtn.fs + "/" + verBtn.radius);
    assert(verBtn.bg === "rgb(239, 244, 255)" && verBtn.color === "rgb(29, 78, 216)", "版本评论提醒按钮配色一致：" + verBtn.bg + "/" + verBtn.color);
  }
  await clickSel(`[data-vd-cmt-remind="${VER_CMT}"]`);
  await waitFor(`!!document.querySelector('.reminder-layer [data-rm-anchor-card][data-rm-anchor-kind="comment"]')`, "版本评论提醒弹层", 10000);
  const cardF = await modalAnchor();
  assert(cardF.label === "版本评论", "版本评论锚点卡标题：" + cardF.label);
  assert(cardF.quote.indexOf(VER_CMT_TEXT) >= 0, "版本评论锚点卡引用整条评论：" + cardF.quote);
  await submitReminder();
  const rmVerCmt = latestReminder("version", VER, "comment");
  assert(rmVerCmt[1] === "comment" && rmVerCmt[2] === VER_CMT, "版本评论锚点落库：" + rmVerCmt[1] + "/" + rmVerCmt[2]);
  assert(rmVerCmt[4].indexOf("版本评论 · ") === 0, "版本评论锚点标题：" + rmVerCmt[4]);
  const RM_VER_COMMENT = rmVerCmt[0];

  /* ===================== G 提醒中心 + 打开定位 ===================== */
  console.log("\n[G] 提醒中心锚点行 + 「打开定位」样式 + 逐类定位");
  const rowA = await centerRow(RM_TASK_TEXT);
  assert(rowA && rowA.hasAnchor === true && rowA.pinSvg === true, "提醒中心锚点行显示位置图标");
  assert(rowA.lab === "描述 · 选中文字", "提醒中心锚点行标题：" + rowA.lab);
  assert(rowA.quote.indexOf("工作项描述里的一段") >= 0, "提醒中心锚点行引用：" + rowA.quote);
  assert(rowA.linkText === "打开定位", "锚点行有「打开定位」主操作：" + rowA.linkText);
  assert(rowA.linkClass === "btn sm primary rm-open-locate", "「打开定位」使用 .btn.sm.primary：" + rowA.linkClass);
  assert(Math.abs(rowA.linkStyle.h - 28) < 0.6, "「打开定位」高度 28px：" + rowA.linkStyle.h);
  assert(rowA.linkStyle.fs === "11.5px" && rowA.linkStyle.radius === "8px", "「打开定位」字号/圆角与产品按钮一致");
  assert(rowA.linkStyle.bg === "rgb(37, 99, 235)" && rowA.linkStyle.color === "rgb(255, 255, 255)", "「打开定位」为产品主按钮蓝底白字：" + rowA.linkStyle.bg + "/" + rowA.linkStyle.color);
  assert(rowA.linkStyle.td === "none", "「打开定位」链接无下划线：" + rowA.linkStyle.td);
  assert(rowA.linkHref.indexOf("r=" + RM_TASK_TEXT) >= 0, "「打开定位」href 带 r=提醒ID：" + rowA.linkHref);
  await shot("06-reminder-center-rows");

  /* G1 工作项正文定位：覆盖层高亮 */
  await openLocate(RM_TASK_TEXT);
  await waitFor(`!!document.querySelector(".hg-anchor-overlay .hg-anchor-mark")`, "工作项正文锚点高亮", 15000);
  assert(await evaluate(`document.getElementById("taskDrawer").classList.contains("on")`), "定位打开工作项抽屉");
  await shot("07-locate-task-text");

  /* G2 工作项评论定位：评论元素闪一下 */
  await centerRow(RM_TASK_COMMENT);
  await openLocate(RM_TASK_COMMENT);
  await waitFor(`!!document.querySelector('.comment-item[data-cid="${TASK_CMT}"].hg-anchor-flash')`, "工作项评论锚点闪烁", 15000);
  assert(true, "工作项评论锚点定位并高亮");

  /* G3 需求正文定位 */
  await centerRow(RM_DEM_TEXT);
  await openLocate(RM_DEM_TEXT);
  await waitFor(`!!document.querySelector("#demandDescView") && !!document.querySelector(".hg-anchor-overlay .hg-anchor-mark")`, "需求正文锚点高亮", 15000);
  assert(true, "需求正文锚点定位并高亮");

  /* G4 需求评论定位 */
  await centerRow(RM_DEM_COMMENT);
  await openLocate(RM_DEM_COMMENT);
  await waitFor(`!!document.querySelector('[data-dem-comment-id="${DEM_CMT}"].hg-anchor-flash')`, "需求评论锚点闪烁", 15000);
  assert(true, "需求评论锚点定位并高亮");

  /* G5 文档正文定位 */
  await centerRow(RM_DOC_TEXT);
  await openLocate(RM_DOC_TEXT);
  await waitFor(`!!document.querySelector("#reqDocReaderBody") && !!document.querySelector(".hg-anchor-overlay .hg-anchor-mark")`, "文档正文锚点高亮", 20000);
  assert(await evaluate(`document.body.dataset.view === "requirements"`), "定位进入文档阅读视图");
  await shot("08-locate-doc-text");

  /* G6 文档评论定位：评论侧栏展开且高亮 */
  await centerRow(RM_DOC_COMMENT);
  await openLocate(RM_DOC_COMMENT);
  await waitFor(`!!document.querySelector('[data-rrd-comment-id="${DOC_CMT}"].hg-anchor-flash')`, "文档评论锚点闪烁", 20000);
  assert(await evaluate(`!!document.querySelector("#rrdComments") && !document.querySelector("#rrdComments").hidden`), "文档评论定位时侧栏已展开");
  await shot("09-locate-doc-comment");

  /* G7 文档表格单元格定位：只读渲染 + 定位环 */
  await centerRow(RM_DOC_CELL);
  await openLocate(RM_DOC_CELL);
  await waitFor(`(() => { const t = document.querySelectorAll("#reqDocReaderBody table")[0]; if(!t) return false;
    const c = t.rows[1].cells[1]; return !!(c && c.classList.contains("hg-anchor-flash") && c.classList.contains("hg-anchor-cell")); })()`, "文档单元格定位环", 20000);
  assert(await evaluate(`(() => { const body = document.querySelector("#reqDocReaderBody");
    return !!(body && body.querySelector(".rrd-vditor.is-readonly") && !body.querySelector(".rrd-vditor.is-editing") && !body.classList.contains("rrd-live")); })()`), "单元格定位停在只读阅读态");
  await shot("10-locate-doc-cell");

  /* G8 版本评论定位：已解决评论被强制切到「全部」并高亮 */
  await centerRow(RM_VER_COMMENT);
  await openLocate(RM_VER_COMMENT);
  await waitFor(`!!document.querySelector('[data-vd-cmt-id="${VER_CMT}"].hg-anchor-flash')`, "版本评论锚点闪烁", 25000);
  assert(await evaluate(`document.body.dataset.view === "version"`), "定位进入版本详情视图");
  assert(true, "已解决版本评论在锚点定位时被显示并高亮");
  await shot("11-locate-version-comment");

  /* ===================== H 深链 r= / 通知 ref_sub_id / 跨空间 ===================== */
  console.log("\n[H] 深链 r= 解析、通知 ref_sub_id、跨空间接力");
  /* 直接走 #/go?...&r=：与通知中心打开同一入口 */
  await clearToasts();
  await evaluate(`(() => {
    location.hash = "#/go?kind=task&id=${TASK}&ws=${WS}&type=scheduled_reminder&sub=${RM_TASK_COMMENT}&r=${RM_TASK_COMMENT}";
    return true;
  })()`);
  await waitFor(`!!document.querySelector('.comment-item[data-cid="${TASK_CMT}"].hg-anchor-flash')`, "深链 r= 评论定位", 15000);
  assert(true, "深链 #/go?...&r= 解析提醒锚点并定位评论");

  /* 站内 scheduled_reminder 通知：ref_sub_id 为提醒 ID，不是评论 ID */
  await clearToasts();
  await evaluate(`import("./js/core/notifications.js").then(m => m.openNotificationLink("task", "${TASK}", "scheduled_reminder", "${RM_TASK_TEXT}", "${RM_TASK_TEXT}"))`);
  await waitFor(`!!document.querySelector("#taskDrawer").classList.contains("on") && !!document.querySelector(".hg-anchor-overlay .hg-anchor-mark")`, "通知 ref_sub_id 正文定位", 15000);
  assert(true, "scheduled_reminder 通知的 ref_sub_id 按提醒 ID 解析并定位（未误当评论 ID）");

  /* 跨空间：当前在 E2Ews01，链接指向 E2Ews02 的提醒 → 确认切换 → reload 接力定位 */
  await clearToasts();
  await evaluate(`(() => { location.hash = "#/go?kind=task&id=${TASK2}&ws=${WS2}&type=scheduled_reminder&sub=${RM2}&r=${RM2}"; return true; })()`);
  await waitFor(`!!document.querySelector("#dlgConfirm.open") && document.querySelector("#dlgConfirm.open").textContent.indexOf("切换") >= 0`, "跨空间切换确认框", 10000);
  const confirmText = await evaluate(`document.querySelector("#dlgConfirm.open").textContent`);
  assert(confirmText.indexOf("E2E任意提醒空间") >= 0, "确认框说明将切换到目标空间");
  await evaluate(`(() => { const b = Array.from(document.querySelectorAll("#dlgConfirm.open button")).find(x => /切换并打开/.test(x.textContent)); if(b){ b.click(); return true; } return false; })()`);
  await waitFor(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id === "${WS2}")`, "切换空间后重载", 30000);
  await waitFor(`!!document.querySelector('.comment-item[data-cid="${TASK2_CMT}"].hg-anchor-flash')`, "跨空间接力定位评论", 25000);
  assert(true, "跨空间通知确认切换后自动接力解析锚点并定位");
  /* 切回 E2Ews01，避免影响后续与其它套件（服务端切空间后整页重载让前端状态跟上） */
  await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
  await evaluate(`(() => { location.hash = "#/mine"; location.reload(); return true; })()`);
  await waitFor(`import("./js/core/state.js").then(s => !!(s.rt.currentUser && s.rt.currentWs && s.rt.currentWs.id === "${WS}"))`, "重载回到 E2Ews01 空间", 30000);

  /* ===================== I 回退 ===================== */
  console.log("\n[I] 原评论删除 / 正文修改 / 表格变化的回退");
  /* I1 删除任务评论 → 提醒中心锚点行标记 + 打开定位提示并回到顶部 */
  sql(`DELETE FROM task_comment WHERE id=${TASK_CMT}`);
  const staleRow = await centerRow(RM_TASK_COMMENT);
  assert(staleRow.hasAnchor === true && /\bis-stale\b/.test(staleRow.anchorClass), "原评论删除后提醒中心锚点行标记 is-stale");
  assert(staleRow.staleText.indexOf("原评论已删除") >= 0, "锚点行显示原评论已删除：" + staleRow.staleText);
  await openLocate(RM_TASK_COMMENT);
  const staleToast = await waitToast("原评论已删除", 15000);
  assert(staleToast && staleToast.indexOf("原评论已删除") >= 0, "删除评论的锚点打开定位提示回退：" + staleToast);
  await waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "回退仍打开工作项本身", 15000);

  /* I2 修改工作项描述 → 原引用找不到 */
  sql(`UPDATE task SET description='描述已被改写，不再包含原来的句子。' WHERE id='${TASK}'`);
  await centerRow(RM_TASK_TEXT);
  await clearToasts();
  await openLocate(RM_TASK_TEXT);
  const textMissToast = await waitToast("原文已修改", 20000);
  assert(textMissToast && textMissToast.indexOf("原文已修改") >= 0, "正文改动后定位提示回退：" + textMissToast);

  /* I3 修改文档表格 → 单元格找不到 */
  sql(`UPDATE requirement_doc SET content='# E2E任意选中提醒文档\\n\\n正文已变化。' WHERE id='${DOC}'`);
  await centerRow(RM_DOC_CELL);
  await clearToasts();
  await openLocate(RM_DOC_CELL);
  const cellMissToast = await waitToast("表格已变化", 20000);
  assert(cellMissToast && cellMissToast.indexOf("表格已变化") >= 0, "表格变化后定位提示回退：" + cellMissToast);

  /* 控制台错误 */
  if(cdp.errors.length){ failed++; console.log("  FAIL 控制台错误：" + cdp.errors.slice(0, 5).join(" | ")); }
  else console.log("\n  控制台无异常");
}catch(e){
  failed++;
  console.log("  FAIL " + (e && e.stack ? e.stack : e));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.log("  清理失败：" + e.message); }
  console.log("\n结果：" + (failed ? ("失败 " + failed + " 项") : "全部通过"));
  process.exit(failed ? 1 : 0);
}
