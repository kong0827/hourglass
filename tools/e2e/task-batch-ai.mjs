/* 列表多选「用一句话调整」批量 AI 端到端验证
   覆盖：
     A 勾选 2 个工作项后出现「✦ 用一句话调整」入口；
     B 一句话解析 → 预览逐条列出负责人/优先级/截止日前后对照，可取消勾选；
     C 只提交勾选子集到确认接口，成功后清理选择并刷新列表；
     D 确认结果里逐条列出失败项与原因，单项失败不影响已更新项。
   数据：E2Ews01 + E2Eu01，自建项目与工作项，按精确 ID 清理。
   AI 预览/确认接口在页面内 mock，不消耗模型额度。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2EpjBatchAi";
const T1 = "E2Ebt01";
const T2 = "E2Ebt02";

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

const AI_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__batchPreviewReq = null;
  window.__batchConfirmReq = null;
  let previewCalls = 0, confirmCalls = 0;
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    if(u.pathname.endsWith("/api/ai/tasks/batch/preview")){
      try{ window.__batchPreviewReq = JSON.parse((init && init.body) || "{}"); }catch(e){ window.__batchPreviewReq = {}; }
      previewCalls++;
      return Promise.resolve(json({
        requestId: "E2Erq" + previewCalls,
        answer: "这 2 项会统一负责人和优先级",
        warnings: [],
        items: [
          { taskId: "${T1}", itemNo: "910", title: "E2E批量调整-A", projectId: "${PJ}",
            projectName: "E2E批量调整项目", columnName: "处理中", applicable: true,
            changes: [
              { field: "owner", label: "负责人", before: "张三", after: "李四" },
              { field: "priority", label: "优先级", before: "P2", after: "P1" }
            ] },
          { taskId: "${T2}", itemNo: "911", title: "E2E批量调整-B", projectId: "${PJ}",
            projectName: "E2E批量调整项目", columnName: "处理中", applicable: true,
            changes: [
              { field: "dueDate", label: "截止日", before: "未设置", after: "2026-12-10" }
            ] }
        ]
      }));
    }
    if(u.pathname.endsWith("/api/ai/tasks/batch/confirm")){
      try{ window.__batchConfirmReq = JSON.parse((init && init.body) || "{}"); }catch(e){ window.__batchConfirmReq = {}; }
      confirmCalls++;
      if(confirmCalls === 1){
        return Promise.resolve(json({ updated: 1, failed: [], message: "已更新 1 个工作项" }));
      }
      return Promise.resolve(json({
        updated: 1,
        failed: [{ taskId: "${T1}", title: "E2E批量调整-A", reason: "状态已变化，请刷新后重试" }],
        message: "已更新 1 个，1 个未更新"
      }));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9473);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "task-batch-ai-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-task-batch-ai-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${T1}','${T2}','${PJ}')`);
  sql(`DELETE FROM task WHERE id IN ('${T1}','${T2}')`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E批量调整项目', 'active', 'standard', 'E2Eu01', 98)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', 'E2Eu01', 'write')`);
  sql(`INSERT INTO task (id, workspace_id, title, item_type, item_no, owner, owner_user_id, req_id,
         category_id, board_column, created_at, updated_at)
       VALUES
        ('${T1}','${WS}','E2E批量调整-A','task',910,'e2eowner','E2Eu01','${PJ}','','doing',NOW(),NOW()),
        ('${T2}','${WS}','E2E批量调整-B','task',911,'e2eowner','E2Eu01','${PJ}','','doing',NOW(),NOW())`);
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

  console.log("列表多选一句话调整端到端验证（真实后端，AI 接口 mock）\n  地址：" + BASE);
  await call("Page.addScriptToEvaluateOnNewDocument", { source: AI_MOCK });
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
  await waitFor(`document.body.dataset.view === "list" && !!document.querySelector("[data-row-check='${T1}']")`, "列表载入夹具", 25000);

  console.log("\n[A] 多选后出现一句话调整入口");
  await click(`[data-row-check="${T1}"]`);
  await click(`[data-row-check="${T2}"]`);
  const bar = await waitFor(`(() => {
    const b = document.querySelector('#listBulkBar [data-bulk="ai"]');
    return b ? { text: b.textContent.trim(), count: document.querySelector("#listBulkBar .bk-n").textContent.trim() } : null;
  })()`, "批量条出现 AI 入口");
  assert(bar.count.indexOf("已选 2 项") >= 0, "批量条显示已选 2 项：" + bar.count);
  assert(bar.text.indexOf("用一句话调整") >= 0 && bar.text.indexOf("✦") >= 0, "入口文案带 ✦：" + bar.text);

  console.log("\n[B] 解析成逐条预览并可取消勾选");
  await click('#listBulkBar [data-bulk="ai"]');
  await waitFor(`!!document.querySelector("#aiBatchCmd")`, "打开一句话调整弹窗");
  const dlgTitle = await evaluate(`document.querySelector(".ai-batch-sheet h3").textContent.trim()`);
  assert(dlgTitle.indexOf("2 项") >= 0, "弹窗标题带选中数量：" + dlgTitle);
  await evaluate(`(() => {
    const el = document.querySelector("#aiBatchCmd");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "都交给李四，优先级 P1");
    el.dispatchEvent(new Event("input", { bubbles: true })); return true;
  })()`);
  await click("[data-ai-batch-parse]");
  await waitFor(`!!document.querySelector('[data-ai-batch-row="${T1}"]')`, "预览行出现");
  const previewReq = await evaluate(`window.__batchPreviewReq`);
  assert(previewReq && previewReq.taskIds && previewReq.taskIds.length === 2
    && previewReq.taskIds.indexOf(T1) >= 0 && previewReq.taskIds.indexOf(T2) >= 0,
    "解析提交选中的 2 个工作项：" + JSON.stringify(previewReq && previewReq.taskIds));
  assert(previewReq && previewReq.command === "都交给李四，优先级 P1", "解析提交原始一句话");
  const rows = await evaluate(`(() => Array.prototype.map.call(document.querySelectorAll("[data-ai-batch-row]"), cb => {
    const row = cb.closest(".ai-batch-row");
    return { id: cb.dataset.aiBatchRow, checked: cb.checked,
      text: row.textContent.replace(/\\s+/g, " ").trim() };
  }))()`);
  assert(rows.length === 2 && rows.every(r => r.checked), "两条预览默认都勾选");
  assert(rows[0].text.indexOf("负责人") >= 0 && rows[0].text.indexOf("张三") >= 0
    && rows[0].text.indexOf("李四") >= 0 && rows[0].text.indexOf("优先级") >= 0,
    "预览展示负责人/优先级前后对照：" + rows[0].text);
  assert(rows[1].text.indexOf("截止日") >= 0 && rows[1].text.indexOf("2026-12-10") >= 0,
    "预览展示截止日变更：" + rows[1].text);
  await shot("preview");
  await click(`[data-ai-batch-row="${T2}"]`);
  const n1 = await evaluate(`document.querySelector("[data-ai-batch-apply]").textContent.trim()`);
  assert(n1 === "应用 1 项变更", "取消一行后按钮改为 1 项：" + n1);

  console.log("\n[C] 只写入勾选子集并刷新列表");
  await click("[data-ai-batch-apply]");
  await waitFor(`!!document.querySelector(".ai-batch-fails") || !!document.querySelector("[data-ai-batch-done]")`, "确认结果");
  const confirmReq = await evaluate(`window.__batchConfirmReq`);
  assert(confirmReq && confirmReq.requestId === "E2Erq1", "确认携带预览 requestId");
  assert(confirmReq && confirmReq.taskIds && confirmReq.taskIds.length === 1
    && confirmReq.taskIds[0] === T1, "只提交勾选的 1 项：" + JSON.stringify(confirmReq && confirmReq.taskIds));
  const result1 = await evaluate(`document.querySelector(".ai-batch-answer").textContent.trim()`);
  assert(result1.indexOf("已更新 1 个工作项") >= 0, "结果提示更新数量：" + result1);
  await click("[data-ai-batch-done]");
  await waitFor(`!document.querySelector(".ai-batch-sheet")`, "完成后关闭弹窗");
  const cleared = await evaluate(`import("./js/core/state.js").then(({rt}) => Object.keys(rt.listSelected).length === 0)`);
  assert(cleared, "写入后清空列表选择");

  console.log("\n[D] 失败项逐条列出且不影响其他");
  await waitFor(`!!document.querySelector("[data-row-check='${T1}']")`, "列表刷新完成");
  await click(`[data-row-check="${T1}"]`);
  await click(`[data-row-check="${T2}"]`);
  await waitFor(`!!document.querySelector('#listBulkBar [data-bulk="ai"]')`, "批量条再次出现");
  await click('#listBulkBar [data-bulk="ai"]');
  await waitFor(`!!document.querySelector("#aiBatchCmd")`, "再次打开弹窗");
  await evaluate(`(() => {
    const el = document.querySelector("#aiBatchCmd");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "都交给李四，优先级 P1");
    el.dispatchEvent(new Event("input", { bubbles: true })); return true;
  })()`);
  await click("[data-ai-batch-parse]");
  await waitFor(`!!document.querySelector('[data-ai-batch-row="${T1}"]')`, "第二次预览");
  await click("[data-ai-batch-apply]");
  await waitFor(`!!document.querySelector(".ai-batch-fails")`, "失败明细出现");
  const result2 = await evaluate(`(() => ({
    message: document.querySelector(".ai-batch-answer").textContent.trim(),
    fails: Array.prototype.map.call(document.querySelectorAll(".ai-batch-fails li"), li => li.textContent.replace(/\\s+/g, " ").trim())
  }))()`);
  assert(result2.message.indexOf("1 个未更新") >= 0, "结果提示有 1 个未更新：" + result2.message);
  assert(result2.fails.length === 1 && result2.fails[0].indexOf("E2E批量调整-A") >= 0
    && result2.fails[0].indexOf("状态已变化") >= 0, "失败项带标题与原因：" + result2.fails.join(" / "));
  await shot("result");
  await click("[data-ai-batch-done]");
  await waitFor(`!document.querySelector(".ai-batch-sheet")`, "关闭结果弹窗");

  await sleep(300);
  const errors = cdp.errors.filter(e => !/favicon/.test(e));
  assert(errors.length === 0, "无页面异常/控制台错误" + (errors.length ? "：" + errors.join(" | ") : ""));

  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
}catch(e){
  failed++;
  console.error("E2E 异常：" + (e && e.message));
  try{ await shot("failure"); }catch(_){}
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.error("清理失败：" + e.message); }
  process.exitCode = failed ? 1 : 0;
}
