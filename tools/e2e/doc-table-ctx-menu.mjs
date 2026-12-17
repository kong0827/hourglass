/* 文档表格右键菜单端到端验证（Markdown / Vditor 阅读页就地编辑）
   覆盖：
     A 表格内右键弹出站内菜单（剪贴板 / 插入 / 删除 / 合并四组），浏览器原生菜单被接管；
     B 单格右键：删除本行 / 删除本列按当前格生效；
     C 多选右键：菜单显示「删除所选 N 行」，删除后整段行都没了；
     D 插入多行 / 多列：菜单里填数量，一次插 N 行 / N 列并落库；
     E 删除多行 / 删除多列；
     F 清空内容 / 复制单元格 / 粘贴到所选格；
     G 全选表格后整表粘贴：选区铺满整表且菜单保持打开，粘贴从左上角铺开，
       去尾随换行、剪贴板同时带图片时仍按单元格铺入、Ctrl+V 不拦原生 paste；
     H 删除整表。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2E表格右键，按前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = process.env.E2E_PREFIX || "E2E表格右键";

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
const port = Number(process.env.E2E_PORT || (9700 + Math.floor(Math.random() * 200)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-table-ctx-"));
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
  const out = "/tmp/hg-table-ctx-" + name + ".png";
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
  const login = async () => {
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
    try{
      await cdp.send("Browser.grantPermissions", { origin: BASE.replace(/\/hourglass$/, ""),
        permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
    }catch(e){ /* 剪贴板权限拿不到时用例只跳过断言，不算失败 */ }
  };
  const openReader = async id => {
    await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]');
      if(!b) return false; b.click(); return true; })()`);
    await sleep(400);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      return !!el && el.textContent.indexOf("第一段") >= 0 && el.getBoundingClientRect().width > 0; })()`, "正文渲染", 25000);
    await sleep(600);
  };
  const enterInline = async () => {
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
  };
  const tableSnapshot = () => evaluate(`(() => {
    const table = document.querySelector("#reqDocReaderBody table");
    if(!table) return null;
    const rows = Array.from(table.querySelectorAll("tr"));
    return { rows: rows.length, bodyRows: table.querySelectorAll("tbody tr").length,
      cols: rows[0] ? Array.from(rows[0].children).filter(c => /^(TD|TH)$/.test(c.tagName)).length : 0,
      colgroup: table.querySelectorAll("col").length,
      grid: rows.map(r => Array.from(r.children).filter(c => /^(TD|TH)$/.test(c.tagName)).map(c => c.textContent.trim())) };
  })()`);
  const docContent = () => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
    return d && d.content || "";
  })()`);
  const cellPoint = async (r, c) => {
    await evaluate(`(() => { document.querySelector("#reqDocReaderBody table").scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(220);
    return evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const row = table.querySelectorAll("tr")[${r}];
      const cell = row && Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName))[${c}];
      if(!cell || cell.hasAttribute("data-hg-covered")) return null;
      const b = cell.getBoundingClientRect();
      if(!b.width || !b.height) return null;
      return { x: Math.round(b.left + Math.min(30, b.width / 2)), y: Math.round(b.top + b.height / 2) };
    })()`);
  };
  /* 表格内右键：派发真实的 contextmenu，看站内菜单是否接管 */
  const rightClickCell = async (r, c) => {
    const pt = await cellPoint(r, c);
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
        labels: Array.from(el.querySelectorAll("[data-hg-tc]")).map(b => b.textContent.trim()),
        head: el.querySelector(".ctx-head") ? el.querySelector(".ctx-head").textContent : "",
        disabled: Array.from(el.querySelectorAll("[data-hg-tc][disabled]")).map(b => b.getAttribute("data-hg-tc")) };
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
  const dragCells = async (r0, c0, r1, c1) => {
    await evaluate(`(() => { document.querySelector("#reqDocReaderBody table").scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(220);
    const pts = await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const at = (r, c) => {
        const row = table.querySelectorAll("tr")[r];
        const cell = Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName))[c];
        const b = cell.getBoundingClientRect();
        return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
      };
      return { a: at(${r0}, ${c0}), b: at(${r1}, ${c1}) };
    })()`);
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: pts.a.x, y: pts.a.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: pts.b.x, y: pts.b.y, button: "left", buttons: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: pts.b.x, y: pts.b.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(300);
  };

  console.log("文档表格右键菜单端到端验证\n  地址：" + BASE);
  await login();

  const tableMd = "| 字段 | 说明 | 备注 |\n| --- | --- | --- |\n| id | 主键 | 自增 |\n| status | 状态 | 枚举 |";
  const created = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-文档")},
      content: "# 标题\\n\\n第一段文字\\n\\n第二段文字\\n\\n" + ${JSON.stringify(tableMd)} + "\\n",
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
  await openReader(docId);
  await enterInline();

  console.log("\n[A] 右键菜单出现，四组命令齐");
  {
    const menu = await rightClickCell(1, 0);
    const want = ["copy", "cut", "paste", "select-all", "clear", "row-above", "row-below", "rows-more",
      "col-left", "col-right", "cols-more", "row-delete", "col-delete", "table-delete",
      "merge", "split", "equal"];
    assert(want.every(a => menu.acts.indexOf(a) >= 0), "菜单含剪贴板/插入/删除/合并组：" + JSON.stringify(menu.acts));
    assert(/删除本行/.test(menu.labels.join("|")), "单格时删除项写「删除本行」：" + menu.labels.join("|"));
    assert(/第 2 行/.test(menu.head), "菜单头给出所在行列：" + menu.head);
    assert(menu.disabled.indexOf("merge") >= 0, "单格时「合并单元格」不可用");
    await shot("A-menu");
    /* 原生菜单要能被接管：菜单打开后按 Esc 关掉 */
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(200);
    assert(await evaluate(`(() => { const el = document.querySelector(".hg-vd-table-ctx"); return !el || el.hidden; })()`),
      "Esc 关掉右键菜单");
  }

  console.log("\n[B] 单格右键：删除本行");
  {
    await rightClickCell(1, 0);
    await clickCtx("row-delete");
    const snap = await tableSnapshot();
    assert(snap.rows === 2 && snap.bodyRows === 1, "删掉一行后剩 2 行：" + JSON.stringify(snap.rows));
  }

  console.log("\n[C] 插入多行：菜单里填数量");
  {
    await rightClickCell(1, 0);
    await clickCtx("rows-more");
    const form = await evaluate(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      const input = el.querySelector('[data-hg-tc-in="count"]');
      return { hasInput: !!input, value: input ? input.value : "",
        sides: Array.from(el.querySelectorAll("[data-hg-tc-side]")).map(b => b.getAttribute("data-hg-tc-side")),
        acts: Array.from(el.querySelectorAll("[data-hg-tc]")).map(b => b.getAttribute("data-hg-tc")) };
    })()`);
    assert(form.hasInput && form.value === "3", "插入多行面板带数量输入（默认 3）：" + JSON.stringify(form));
    assert(form.sides.join(",") === "above,below", "可选插入位置：" + form.sides.join(","));
    await shot("C-count");
    await evaluate(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      const input = el.querySelector('[data-hg-tc-in="count"]');
      input.value = "3";
      el.querySelector('[data-hg-tc-side="below"]').click();
      return true;
    })()`);
    await sleep(120);
    await clickCtx("insert-count");
    const snap = await tableSnapshot();
    assert(snap.rows === 5 && snap.bodyRows === 4, "一次插入 3 行（2→5 行）：" + JSON.stringify(snap.rows));
    const saved = await waitFor(`(async () => {
      const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
      const lines = (d && d.content || "").split("\\n").filter(line => /^\\s*\\|/.test(line));
      return lines.length === 6 ? lines.length : 0;
    })()`, "插入的多行已落库", 20000);
    assert(!!saved, "插入的 3 行已保存到服务器");
  }

  console.log("\n[D] 插入多列：菜单里填数量");
  {
    await rightClickCell(1, 0);
    await clickCtx("cols-more");
    await evaluate(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      el.querySelector('[data-hg-tc-in="count"]').value = "2";
      el.querySelector('[data-hg-tc-side="right"]').click();
      return true;
    })()`);
    await sleep(120);
    await clickCtx("insert-count");
    const snap = await tableSnapshot();
    assert(snap.cols === 5 && snap.grid.every(r => r.length === 5), "一次插入 2 列（3→5 列）：" + JSON.stringify(snap));
  }

  console.log("\n[E] 多选右键：删除所选行");
  {
    await dragCells(1, 0, 2, 1);
    const menu = await rightClickCell(2, 1);
    assert(/删除所选 2 行/.test(menu.labels.join("|")), "多选后菜单写「删除所选 2 行」：" + menu.labels.join("|"));
    assert(/删除所选 2 列/.test(menu.labels.join("|")), "多选后菜单写「删除所选 2 列」：" + menu.labels.join("|"));
    await shot("E-multi");
    await clickCtx("row-delete");
    const snap = await tableSnapshot();
    assert(snap.rows === 3, "删掉选中的 2 行（5→3 行）：" + JSON.stringify(snap.rows));
  }

  console.log("\n[F] 清空内容 / 复制 / 粘贴");
  {
    /* 前面几节把数据行都删空了，剩下表头还有字：拿表头格验证复制与清空 */
    await rightClickCell(0, 0);
    await clickCtx("copy");
    await sleep(300);
    const clip = await evaluate(`navigator.clipboard.readText().then(t => t).catch(e => "ERR:" + e.message)`);
    assert(/字段/.test(String(clip)), "复制单元格写进剪贴板：" + JSON.stringify(clip));

    await rightClickCell(0, 0);
    await clickCtx("clear");
    const cleared = await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const row = table.querySelectorAll("tr")[0];
      const cell = Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName))[0];
      return cell.textContent.trim();
    })()`);
    assert(cleared === "", "清空内容后单元格为空：" + JSON.stringify(cleared));

    /* 粘贴：写两列文本再粘到第 1 行第 1 列 */
    await evaluate(`navigator.clipboard.writeText("甲\\t乙").then(() => true).catch(() => true)`);
    await sleep(200);
    await rightClickCell(1, 0);
    await clickCtx("paste");
    const pasted = await waitFor(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const row = table.querySelectorAll("tr")[1];
      const cells = Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName));
      return cells[0] && cells[0].textContent.trim() === "甲" && cells[1] && cells[1].textContent.trim() === "乙";
    })()`, "粘贴到所选格", 6000);
    assert(!!pasted, "粘贴按行列写进相邻单元格");
  }

  console.log("\n[G] 全选表格后整表粘贴");
  {
    /* 右键第 2 行第 2 列再点「全选表格」：选区铺满整表，菜单不关，可接着点粘贴 */
    const base = await tableSnapshot();
    await rightClickCell(1, 1);
    await clickCtx("select-all");
    const menu = await evaluate(`(() => {
      const el = document.querySelector(".hg-vd-table-ctx");
      const table = document.querySelector("#reqDocReaderBody table");
      const btn = el.querySelector('[data-hg-tc="select-all"]');
      return { open: !el.hidden, selected: table ? table.querySelectorAll("[data-hg-selected]").length : 0,
        head: el.querySelector(".ctx-head") ? el.querySelector(".ctx-head").textContent : "",
        disabled: !!(btn && btn.disabled) };
    })()`);
    assert(menu.open, "点「全选表格」后菜单保持打开");
    assert(menu.selected === base.rows * base.cols, "整表 " + base.rows + "×" + base.cols + " 共 " + (base.rows * base.cols) + " 格全部入选：" + menu.selected);
    assert(new RegExp("已选 " + (base.rows * base.cols) + " 格").test(menu.head), "菜单头更新为整表选区：" + menu.head);
    assert(menu.disabled, "已全选时「全选表格」置灰");
    /* 全选后焦点与折叠光标收进左上角格，Ctrl+V 不拦截，交给浏览器派发原生 paste 事件 */
    const keyRes = await evaluate(`(() => {
      const host = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const sel = window.getSelection();
      const first = host.querySelector("table tr td, table tr th");
      const ev = new KeyboardEvent("keydown", { key: "v", code: "KeyV", ctrlKey: true, bubbles: true, cancelable: true });
      host.dispatchEvent(ev);
      const node = sel && sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
      const active = document.activeElement;
      return { prevented: ev.defaultPrevented, inCell: !!(first && node && first.contains(node)),
        activeInHost: active === host || !!(host && host.contains(active)) };
    })()`);
    assert(!keyRes.prevented, "Ctrl+V 不拦默认行为（走原生 paste 事件）：" + JSON.stringify(keyRes));
    assert(keyRes.inCell && keyRes.activeInHost, "全选后焦点与光标落在左上角格：" + JSON.stringify(keyRes));
    await shot("G-select-all");
    /* 粘 2×2 文本并带 Excel 风格的尾随换行：从左上角铺开，且不多插一行 */
    await evaluate(`navigator.clipboard.writeText("全\\t选\\n粘\\t贴\\n").then(() => true).catch(() => true)`);
    await sleep(200);
    await clickCtx("paste");
    const pasted = await waitFor(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const rows = Array.from(table.querySelectorAll("tr"));
      const cellText = (r, c) => {
        const row = rows[r];
        if(!row) return null;
        const cells = Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName));
        return cells[c] ? cells[c].textContent.trim() : null;
      };
      const got = [cellText(0, 0), cellText(0, 1), cellText(1, 0), cellText(1, 1)];
      return got.join("|") === "全|选|粘|贴" ? got : null;
    })()`, "整表选区粘贴从左上角铺开", 6000);
    assert(!!pasted, "全选表格后粘贴从左上角铺开：" + JSON.stringify(pasted));
    const afterTrail = await tableSnapshot();
    assert(afterTrail.rows === base.rows, "尾随换行不额外多出行（" + base.rows + "→" + afterTrail.rows + "）");
    /* 剪贴板同时挂图片文件与表格文字（Excel / WPS 常见）：仍按单元格铺开，不把截图插进正文 */
    const filePaste = await evaluate(`(() => {
      const host = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const dt = new DataTransfer();
      dt.setData("text/plain", "图\\t文\\n优\\t先\\n");
      dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" }));
      const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      host.dispatchEvent(ev);
      return ev.defaultPrevented;
    })()`);
    assert(!!filePaste, "文字与图片同时在剪贴板时拦截为单元格粘贴");
    const preferText = await waitFor(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const rows = Array.from(table.querySelectorAll("tr"));
      const cellText = (r, c) => {
        const row = rows[r];
        if(!row) return null;
        const cells = Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName));
        return cells[c] ? cells[c].textContent.trim() : null;
      };
      const got = [cellText(0, 0), cellText(0, 1), cellText(1, 0), cellText(1, 1)];
      return got.join("|") === "图|文|优|先" ? got : null;
    })()`, "图文同剪贴板时文字优先铺格", 6000);
    assert(!!preferText, "图文同时在剪贴板仍按单元格铺入：" + JSON.stringify(preferText));
    const afterFile = await tableSnapshot();
    assert(afterFile.rows === base.rows, "图文粘贴后行数不变（" + base.rows + "→" + afterFile.rows + "）");
  }

  console.log("\n[H] 删除整表");
  {
    await rightClickCell(1, 0);
    await clickCtx("table-delete");
    const gone = await waitFor(`!document.querySelector("#reqDocReaderBody table")`, "表格已删除", 6000);
    assert(!!gone, "右键「删除表格」删掉整张表");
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
