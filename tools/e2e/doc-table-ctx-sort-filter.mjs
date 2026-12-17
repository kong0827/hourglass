/* 文档表格右键「排序 / 筛选」端到端验证（Markdown 阅读页就地编辑）
   覆盖：
     A 右键菜单里出现「按此列升序 / 按此列降序 / 按此列筛选…」；
     B 升序：按文字列排序，数据行换序且落库；
     C 降序：按数值列排序（数字按值比，不按字典序）；
     D 筛选面板：条件按钮 + 筛选值输入，空值不生效；
     E 筛选：等于只留命中的行并落库；无命中时表格不动。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2E表格排序筛选，按前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = process.env.E2E_PREFIX || "E2E表格排序筛选";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};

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
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
      if(!/Failed to load resource/.test(text)) this.errors.push("console.error: " + text);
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

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9600 + Math.floor(Math.random() * 150)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-table-sort-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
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
  const out = "/tmp/hg-table-sort-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

const testDocIds = () => (spawnSync(MYSQL[0], MYSQL.slice(1).concat(
  `SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`),
  { encoding: "utf8" }).stdout || "").trim().split("\n").filter(Boolean);
const wipeDocs = () => {
  const ids = testDocIds();
  if(!ids.length) return;
  const inList = ids.map(i => "'" + i + "'").join(",");
  sql(`DELETE FROM doc_favorite WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_share WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_comment WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_type='requirement_doc' AND entity_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc WHERE id IN (${inList})`);
};

let docId = null;

try{
  wipeDocs();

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
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
  try{ await cdp.send("Page.bringToFront", {}, sessionId); }catch(e){}
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 15000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };

  console.log("文档表格排序筛选端到端验证\n  地址：" + BASE);

  /* 登录 */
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
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if(curWs !== WS){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
  }

  /* 文档：三列，名称为文字列（bravo/alpha/charlie），数量为数值列（30/10/20） */
  const tableMd = "| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| bravo | 30 | 苹果 |\n| alpha | 10 | 香蕉 |\n| charlie | 20 | 橘子 |";
  const created = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-文档")},
      content: "# 标题\\n\\n第一段文字\\n\\n" + ${JSON.stringify(tableMd)} + "\\n",
      format: "markdown", docType: "other", status: "draft", visibility: "team" });
  })()`);
  docId = created.id;
  console.log("  文档已建：" + docId);
  await sleep(300);
  await call("Page.navigate", { url: "about:blank" });
  await sleep(150);
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docId) + "&view=read" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "重进阅读页", 20000);
  await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
  await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]');
    if(!b) return false; b.click(); return true; })()`);
  await sleep(400);
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(docId)}, -1)); true`);
  await waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    return !!el && el.textContent.indexOf("第一段") >= 0 && el.getBoundingClientRect().width > 0; })()`, "正文渲染", 25000);
  await sleep(600);

  /* 进入就地编辑 */
  {
    const active = await evaluate(`(() => { const body = document.getElementById("reqDocReaderBody");
      return body.classList.contains("rrd-vditor-edit") || body.classList.contains("rrd-live"); })()`);
    if(!active){
      const point = await evaluate(`(() => {
        const p = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset p");
        if(!p) return null;
        const r = p.getBoundingClientRect();
        return { x: r.left + Math.min(30, r.width / 2), y: r.top + Math.min(10, r.height / 2) };
      })()`);
      if(!point) throw new Error("找不到可双击的正文段落");
      for(const count of [1, 2]){
        await call("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: count });
        await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: count });
      }
    }
    await waitFor(`(() => { const body = document.getElementById("reqDocReaderBody");
      return body.classList.contains("rrd-vditor-edit") || body.classList.contains("rrd-live"); })()`, "进入就地编辑", 20000);
    await waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      return !!el && el.getAttribute("contenteditable") !== "false"; })()`, "正文可编辑", 25000);
    await sleep(500);
  }

  const tableSnapshot = () => evaluate(`(() => {
    const table = document.querySelector("#reqDocReaderBody table");
    if(!table) return null;
    const rows = Array.from(table.querySelectorAll("tr"));
    return { rows: rows.length, bodyRows: table.querySelectorAll("tbody tr").length,
      grid: rows.map(r => Array.from(r.children).filter(c => /^(TD|TH)$/.test(c.tagName)).map(c => c.textContent.trim())) };
  })()`);
  const tableRowsOf = content => String(content).split("\n")
    .map(l => l.trim())
    .filter(l => l.indexOf("|") === 0)
    .map(l => l.split("|").slice(1, -1).map(s => s.trim()))
    .filter(cells => !cells.every(c => /^:?-+:?$/.test(c)));
  const savedContent = () => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
    return d && d.content || "";
  })()`);
  const waitSaved = async (pred, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last = "";
    while(Date.now() < deadline){
      last = await savedContent();
      if(pred(tableRowsOf(last))) return tableRowsOf(last);
      await sleep(400);
    }
    throw new Error("等待超时：" + label + "（当前表格行：" + JSON.stringify(tableRowsOf(last)) + "）");
  };
  const rightClickCell = async (r, c) => {
    await evaluate(`(() => { document.querySelector("#reqDocReaderBody table").scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(220);
    const pt = await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const row = table.querySelectorAll("tr")[${r}];
      const cell = row && Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName))[${c}];
      if(!cell || cell.hasAttribute("data-hg-covered")) return null;
      const b = cell.getBoundingClientRect();
      return { x: Math.round(b.left + Math.min(30, b.width / 2)), y: Math.round(b.top + b.height / 2) };
    })()`);
    if(!pt) throw new Error("找不到单元格 " + r + ":" + c);
    await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const row = table.querySelectorAll("tr")[${r}];
      const cell = Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName))[${c}];
      const b = cell.getBoundingClientRect();
      const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true,
        clientX: Math.round(b.left + Math.min(30, b.width / 2)), clientY: Math.round(b.top + b.height / 2), button: 2 });
      cell.dispatchEvent(ev);
      return ev.defaultPrevented;
    })()`);
    return waitFor(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      if(!el || el.hidden) return null;
      return { acts: Array.from(el.querySelectorAll("[data-hg-tc]")).map(b => b.getAttribute("data-hg-tc")),
        labels: Array.from(el.querySelectorAll("[data-hg-tc]")).map(b => b.textContent.trim()) };
    })()`, "表格右键菜单出现", 6000);
  };
  const clickCtx = async act => {
    const ok = await evaluate(`(() => {
      const b = document.querySelector('.hg-vd-table-ctx [data-hg-tc="' + ${JSON.stringify(act)} + '"]');
      if(!b || b.disabled) return false;
      b.click(); return true;
    })()`);
    if(!ok) throw new Error("右键菜单项不可点：" + act);
    await sleep(280);
  };

  console.log("\n[A] 右键菜单含排序与筛选");
  {
    const menu = await rightClickCell(1, 0);
    assert(menu.acts.indexOf("sort-asc") >= 0 && menu.acts.indexOf("sort-desc") >= 0
      && menu.acts.indexOf("filter") >= 0, "菜单含升序/降序/筛选：" + JSON.stringify(menu.acts));
    assert(/按此列升序/.test(menu.labels.join("|")) && /按此列降序/.test(menu.labels.join("|"))
      && /按此列筛选/.test(menu.labels.join("|")), "排序与筛选文案一致：" + menu.labels.join("|"));
    await shot("A-menu");
  }

  console.log("\n[B] 升序：按名称列排序");
  {
    await rightClickCell(1, 0);
    await clickCtx("sort-asc");
    const snap = await tableSnapshot();
    const names = snap.grid.slice(1).map(r => r[0]);
    assert(names.join(",") === "alpha,bravo,charlie", "按名称升序后数据行顺序：" + names.join(","));
    const saved = await waitSaved(rows => rows.length === 4
      && rows[1][0] === "alpha" && rows[2][0] === "bravo" && rows[3][0] === "charlie",
      "排序结果已落库");
    assert(!!saved, "排序后的行序已保存到服务器：" + JSON.stringify(saved.map(r => r[0])));
  }

  console.log("\n[C] 降序：按数量列排序（数字按值比）");
  {
    await rightClickCell(1, 1);
    await clickCtx("sort-desc");
    const snap = await tableSnapshot();
    const qty = snap.grid.slice(1).map(r => r[1]);
    assert(qty.join(",") === "30,20,10", "按数量降序后是 30,20,10：" + qty.join(","));
    const saved = await waitSaved(rows => rows.length === 4
      && rows[1][1] === "30" && rows[2][1] === "20" && rows[3][1] === "10",
      "降序结果已落库");
    assert(!!saved, "数值降序已保存到服务器：" + JSON.stringify(saved.map(r => r[1])));
  }

  console.log("\n[D] 筛选面板：条件与筛选值");
  {
    await rightClickCell(1, 0);
    await clickCtx("filter");
    const panel = await evaluate(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      if(!el || el.hidden) return null;
      const input = el.querySelector('[data-hg-tc-in="value"]');
      return { head: el.querySelector(".ctx-head") ? el.querySelector(".ctx-head").textContent : "",
        ops: Array.from(el.querySelectorAll("[data-hg-tc-op]")).map(b => b.getAttribute("data-hg-tc-op")),
        opLabels: Array.from(el.querySelectorAll("[data-hg-tc-op]")).map(b => b.textContent.trim()),
        hasValue: !!input, disabled: input ? input.disabled : null,
        acts: Array.from(el.querySelectorAll("[data-hg-tc]")).map(b => b.getAttribute("data-hg-tc")) };
    })()`);
    assert(!!panel && /第 1 列/.test(panel.head), "筛选面板标明按第几列：" + JSON.stringify(panel && panel.head));
    assert(!!panel && panel.ops.join(",") === "eq,ne,contains,notcontains,empty,notempty",
      "筛选条件六个：" + JSON.stringify(panel && panel.ops));
    assert(!!panel && panel.hasValue && panel.disabled === false, "默认「等于」可填筛选值");
    assert(!!panel && panel.acts.indexOf("apply-filter") >= 0, "面板有「筛选」按钮");
    await shot("D-filter");

    /* 切到「不为空」：不需要填值，输入框应禁用 */
    await evaluate(`(() => { document.querySelector('.hg-vd-table-ctx [data-hg-tc-op="notempty"]').click(); return true; })()`);
    await sleep(150);
    const notEmpty = await evaluate(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      const input = el.querySelector('[data-hg-tc-in="value"]');
      return { disabled: input ? input.disabled : null,
        on: el.querySelector('[data-hg-tc-op="notempty"]').classList.contains("is-on") };
    })()`);
    assert(notEmpty.disabled === true && notEmpty.on, "「不为空」不需填值且高亮：" + JSON.stringify(notEmpty));
  }

  console.log("\n[E] 筛选：等于只留命中的行");
  {
    await rightClickCell(1, 0);
    await clickCtx("filter");
    await evaluate(`(() => { document.querySelector('.hg-vd-table-ctx [data-hg-tc-op="eq"]').click(); return true; })()`);
    await sleep(150);
    await evaluate(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      const input = el.querySelector('[data-hg-tc-in="value"]');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, "bravo");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await sleep(120);
    await clickCtx("apply-filter");
    const snap = await tableSnapshot();
    assert(snap.rows === 2 && snap.grid[1] && snap.grid[1][0] === "bravo",
      "筛选后只剩命中的那一行：" + JSON.stringify(snap.grid));
    const saved = await waitSaved(rows => rows.length === 2 && rows[1][0] === "bravo",
      "筛选结果已落库");
    assert(!!saved, "筛选后的表格已保存到服务器：" + JSON.stringify(saved.map(r => r[0])));
  }

  console.log("\n[F] 筛选无命中：表格不动");
  {
    await rightClickCell(1, 0);
    await clickCtx("filter");
    await evaluate(`(() => { document.querySelector('.hg-vd-table-ctx [data-hg-tc-op="eq"]').click(); return true; })()`);
    await sleep(150);
    await evaluate(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      const input = el.querySelector('[data-hg-tc-in="value"]');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, "不存在的值");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await sleep(120);
    await clickCtx("apply-filter");
    await sleep(400);
    const snap = await tableSnapshot();
    assert(snap.rows === 2, "没有命中行时表格保持不变：" + JSON.stringify(snap.rows));
  }

  assert(cdp.errors.length === 0, "无运行时异常：" + cdp.errors.join(" | "));
}catch(e){
  failed++;
  console.log("ERROR：" + e.message);
}finally{
  try{ proc.kill(); }catch(e){ /* 忽略 */ }
  try{ wipeDocs(); }catch(e){ /* 忽略 */ }
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){ /* 忽略 */ }
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
  process.exit(failed ? 1 : 0);
}
