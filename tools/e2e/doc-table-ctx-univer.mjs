/* 画布（Univer）表格右键菜单 E2E：数量面板 / 多选删除 / 清空内容 / 排序 / 筛选
   覆盖：
     A 右键表格：菜单含「插入多行…/插入多列…/清空内容」，单格时删除项写「删除行」；
     B 插入多行：菜单内填数量，一次插 N 行并落库；
     C 插入多列：菜单内填数量，一次插 N 列；
     D 多选右键：菜单写「删除所选 N 行 / N 列」，删除后整段行都没了；
     E 清空内容：选中格的文字清空，表格结构还在；
     F 排序：按所在列升序 / 降序，表头行留在原位并落库；
     G 筛选：菜单内选条件与筛选值，只留命中的行并落库。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2E画布表格右键，按前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = process.env.E2E_PREFIX || "E2E画布表格右键";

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
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.netErrors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1) this.netErrors.push(r.status + " " + r.url);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id; const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9800 + Math.floor(Math.random() * 150)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-table-ctx-univer-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
fs.writeFileSync(path.join(tmp, "Default", "Preferences"), JSON.stringify({
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  credentials_enable_service_worker: false, credentials_enable_autosignin: false
}));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let cdp, call, evaluate, waitFor;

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
  cdp = new Cdp(ws);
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
  waitFor = async (expr, label, timeout = 15000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(140);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };

  const selectWs = async () => {
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs === WS) return;
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间后初始化", 20000);
  };
  const login = async (user, pw) => {
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pw)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成 " + user, 12000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    await selectWs();
  };
  const shot = async name => {
    try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
    const s = await call("Page.captureScreenshot", { format: "png" });
    const out = "/tmp/hg-univer-ctx-" + name + ".png";
    fs.writeFileSync(out, Buffer.from(s.data, "base64"));
    console.log("  SHOT " + out);
  };
  const snapshotOf = async id => {
    const doc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(id)});
      return d && d.content || "";
    })()`);
    try{ return JSON.parse(doc || "{}"); }catch(e){ return null; }
  };
  const tableOf = snap => {
    const src = (snap && snap.tableSource) || {};
    const tableId = Object.keys(src)[0];
    return tableId ? src[tableId] : null;
  };
  const tableText = snap => String((snap && snap.body && snap.body.dataStream) || "")
    .replace(/[\u0000-\u001f\u200b-\u200d\ufeff]/g, "");
  const rowCount = snap => { const t = tableOf(snap); return t ? (t.tableRows || []).length : 0; };
  const colCount = snap => { const t = tableOf(snap); return t ? (t.tableColumns || []).length : 0; };
  const waitSnap = async (id, pred, label) => {
    const deadline = Date.now() + 16000; let last = null;
    while(Date.now() < deadline){
      last = await snapshotOf(id);
      if(last && pred(last)) return last;
      await sleep(400);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last && rowCount(last)) + "）");
  };
  const mouseClick = async (x, y) => {
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    await sleep(140);
  };
  const mouseDrag = async (x1, y1, x2, y2) => {
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", clickCount: 1 });
    const steps = 8;
    for(let i = 1; i <= steps; i++){
      await call("Input.dispatchMouseEvent", {
        type: "mouseMoved", x: x1 + (x2 - x1) * i / steps, y: y1 + (y2 - y1) * i / steps,
        button: "left", buttons: 1
      });
      await sleep(30);
    }
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", clickCount: 1 });
    await sleep(500);
  };
  /* 画布里找一落在表格内的点：光标进表格后右上角出现表格入口 */
  const findTablePoint = async () => {
    const rect = await evaluate(`(() => { const b = document.querySelector("#reqDocUniverBody canvas").getBoundingClientRect();
      return { l: b.left, t: b.top, w: b.width, h: b.height }; })()`);
    const xs = [rect.l + rect.w * 0.5, rect.l + rect.w * 0.35, rect.l + rect.w * 0.65];
    for(const x of xs){
      const bottom = rect.t + Math.min(rect.h - 20, 560);
      for(let y = rect.t + 50; y <= bottom; y += 22){
        await mouseClick(x, y);
        const inside = await evaluate(`(() => { const b = document.querySelector("#reqDocUniverBody .hg-tablebar");
          return !!b && !b.hidden; })()`);
        if(inside) return { x, y };
      }
    }
    return null;
  };
  /* 表格最左一列里的点：先定位表格所在行，再从画布左边往右扫到第一个表格单元 */
  const findLeftmostTablePoint = async () => {
    const row = await findTablePoint();
    if(!row) return null;
    const rect = await evaluate(`(() => { const b = document.querySelector("#reqDocUniverBody canvas").getBoundingClientRect();
      return { l: b.left, w: b.width }; })()`);
    for(let x = rect.l + 4; x < rect.l + rect.w * 0.5; x += 6){
      await mouseClick(x, row.y);
      const inside = await evaluate(`(() => { const b = document.querySelector("#reqDocUniverBody .hg-tablebar");
        return !!b && !b.hidden; })()`);
      if(inside) return { x, y: row.y };
    }
    return null;
  };
  /* 快照里的表格单元格文字：按行/格令牌扫出二维数组 */
  const tableCells = snap => {
    const src = (snap && snap.tableSource) || {};
    const tableId = Object.keys(src)[0];
    if(!tableId) return [];
    const meta = ((snap.body && snap.body.tables) || []).find(t => t && t.tableId === tableId);
    if(!meta) return [];
    const stream = (snap.body && snap.body.dataStream) || "";
    const end = Math.min(meta.endIndex, stream.length);
    const rows = [];
    let row = null, cell = null;
    for(let p = meta.startIndex; p < end; p++){
      const ch = stream.charAt(p);
      if(ch === "\u001b"){ row = []; rows.push(row); cell = null; }
      else if(ch === "\u001c"){ cell = ""; }
      else if(ch === "\u001d"){ if(row && cell !== null) row.push(cell); cell = null; }
      else if(ch === "\u000e"){ /* 行尾 */ }
      else if(cell !== null){ cell += ch; }
    }
    return rows.map(r => r.map(t => String(t).replace(/[\r\n]+/g, " ").trim()));
  };
  const menuAt = async (x, y) => {
    await evaluate(`(() => {
      const c = document.querySelector("#reqDocUniverBody canvas");
      c.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true,
        clientX: ${x}, clientY: ${y}, button: 2 }));
      return true;
    })()`);
    return waitFor(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      if(!el || el.hidden) return null;
      return { acts: Array.from(el.querySelectorAll("[data-rde-cm]")).map(b => b.getAttribute("data-rde-cm")),
        labels: Array.from(el.querySelectorAll("[data-rde-cm]")).map(b => b.textContent.trim()),
        open: !!el.classList.contains("open") };
    })()`, "表格右键菜单出现", 8000);
  };
  const closeMenu = async () => {
    await evaluate(`(() => { const el = document.getElementById("rdeCtxMenu");
      if(el){ el.classList.remove("open"); el.hidden = true; } return true; })()`);
  };

  console.log("画布表格右键菜单端到端验证\n  地址：" + BASE);
  await login(LOGIN_USER, PASS);

  const doc = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-文档")},
      content: "<table><tr><td>字段</td><td>说明</td><td>备注</td></tr><tr><td>a1</td><td>b1</td><td>c1</td></tr><tr><td>a2</td><td>b2</td><td>c2</td></tr></table>",
      format: "html", docType: "other", status: "draft", visibility: "team" });
  })()`);
  docId = doc.id;
  console.log("  文档已建：" + docId);

  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(docId)}))`);
  await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocUniverBody canvas")`,
    "编辑页画布就绪", 30000);
  await sleep(900);

  console.log("\n[A] 右键表格：菜单含数量面板与清空内容");
  let pt = await findTablePoint();
  assert(!!pt, "画布里定位到表格单元格");
  if(pt){
    const menu = await menuAt(pt.x, pt.y);
    assert(["rowsMore", "colsMore", "clearCells", "rowDel", "colDel", "tableDel",
      "sortAsc", "sortDesc", "filter"]
      .every(a => menu.acts.indexOf(a) !== -1), "菜单含插入多行/多列与清空内容：" + JSON.stringify(menu.acts));
    assert(menu.labels.some(t => /删除行/.test(t)), "单格时删除项写「删除行」：" + menu.labels.join("|"));
    assert(menu.labels.some(t => /按此列升序/.test(t)) && menu.labels.some(t => /按此列筛选/.test(t)),
      "菜单含排序与筛选：" + menu.labels.join("|"));
    await shot("A-menu");

    console.log("\n[B] 插入多行：菜单内填数量");
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="rowsMore"]').click(); true`);
    const panel = await waitFor(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      if(!el || el.hidden) return null;
      const input = el.querySelector('[data-rde-tc-in="count"]');
      if(!input) return null;
      return { open: !!el.classList.contains("open"), value: input.value,
        sides: Array.from(el.querySelectorAll("[data-rde-tc-side]")).map(b => b.getAttribute("data-rde-tc-side")) };
    })()`, "插入多行面板出现", 6000);
    assert(panel && panel.open && panel.value === "3", "数量面板打开且默认 3 行：" + JSON.stringify(panel));
    assert(panel && panel.sides.join(",") === "above,below", "可选插入位置：" + (panel && panel.sides.join(",")));
    await shot("B-panel");
    await evaluate(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      el.querySelector('[data-rde-tc-in="count"]').value = "3";
      el.querySelector('[data-rde-tc-side="below"]').click();
      return true;
    })()`);
    await sleep(200);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-tc="insert"]').click(); true`);
    const grew = await waitSnap(docId, s => rowCount(s) === 6, "插入 3 行已落库");
    assert(!!grew, "一次插入 3 行（3→6 行）");

    console.log("\n[C] 插入多列：菜单内填数量");
    pt = await findTablePoint();
    await menuAt(pt.x, pt.y);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="colsMore"]').click(); true`);
    await waitFor(`(() => { const el = document.getElementById("rdeCtxMenu");
      return !!el.querySelector('[data-rde-tc-in="count"]'); })()`, "插入多列面板出现", 6000);
    await evaluate(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      el.querySelector('[data-rde-tc-in="count"]').value = "2";
      el.querySelector('[data-rde-tc-side="right"]').click();
      return true;
    })()`);
    await sleep(200);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-tc="insert"]').click(); true`);
    const wider = await waitSnap(docId, s => colCount(s) === 5, "插入 2 列已落库");
    assert(!!wider, "一次插入 2 列（3→5 列）");

    console.log("\n[D] 多选右键：删除所选 N 行");
    pt = await findTablePoint();
    await mouseDrag(pt.x, pt.y, pt.x + 250, pt.y + 60);
    const multi = await menuAt(pt.x + 250, pt.y + 60);
    const rowLabel = (multi.labels || []).find(t => /删除所选.*行/.test(t)) || "";
    const colLabel = (multi.labels || []).find(t => /删除所选.*列/.test(t)) || "";
    assert(/删除所选\s*\d+\s*行/.test(rowLabel), "多选后菜单写「删除所选 N 行」：" + (multi.labels || []).join("|"));
    assert(/删除所选\s*\d+\s*列/.test(colLabel), "多选后菜单写「删除所选 N 列」：" + (multi.labels || []).join("|"));
    await shot("D-multi");
    const before = rowCount(await snapshotOf(docId));
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="rowDel"]').click(); true`);
    const after = await waitSnap(docId, s => rowCount(s) < before, "删除所选行已落库");
    assert(!!after, "删除所选行生效（" + before + "→" + rowCount(after) + " 行）");

    console.log("\n[E] 清空内容");
    /* 单独建一张只有一格的表：点击必落在有字的格子里，结果才可断言 */
    const doc2 = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-清空")},
        content: "<table><tr><td>clearme</td></tr></table>",
        format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(doc2.id)}))`);
    await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocUniverBody canvas")`,
      "清空用例画布就绪", 30000);
    await sleep(900);
    pt = await findTablePoint();
    assert(!!pt, "清空用例定位到表格单元格");
    await menuAt(pt.x, pt.y);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="clearCells"]').click(); true`);
    const cleared = await waitSnap(doc2.id, s => !!s && !/clearme/.test(tableText(s)), "清空内容已落库");
    assert(!!cleared, "选中格文字已清空（正文：" + JSON.stringify(tableText(cleared)) + "）");
    assert(rowCount(cleared) === 1 && colCount(cleared) === 1,
      "表格结构保留（" + rowCount(cleared) + " 行 / " + colCount(cleared) + " 列）");
  }

  console.log("\n[F] 排序：按所在列升序 / 降序");
  {
    /* 单独一张两列表：名称列与数量列排序结果不同，能看出排的是哪一列 */
    const doc3 = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-排序")},
        content: "<table><tr><td>名称</td><td>数量</td></tr>"
          + "<tr><td>bravo</td><td>30</td></tr><tr><td>alpha</td><td>10</td></tr>"
          + "<tr><td>charlie</td><td>20</td></tr></table>",
        format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(doc3.id)}))`);
    await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocUniverBody canvas")`,
      "排序用例画布就绪", 30000);
    await sleep(900);

    const left = await findLeftmostTablePoint();
    assert(!!left, "定位到表格最左一列");
    const menu = await menuAt(left.x, left.y);
    assert(menu.acts.indexOf("sortAsc") >= 0 && menu.acts.indexOf("sortDesc") >= 0
      && menu.acts.indexOf("filter") >= 0, "表格右键菜单含排序与筛选：" + JSON.stringify(menu.acts));
    await shot("F-menu");

    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="sortAsc"]').click(); true`);
    const asc = await waitSnap(doc3.id, s => {
      const c = tableCells(s);
      return c.length === 4 && c[1][0] === "alpha" && c[2][0] === "bravo" && c[3][0] === "charlie";
    }, "按名称列升序已落库");
    const ascCells = tableCells(asc);
    assert(ascCells[1][0] === "alpha" && ascCells[3][0] === "charlie",
      "升序后名称列有序：" + JSON.stringify(ascCells.map(r => r[0])));
    assert(ascCells[0][0] === "名称", "表头行留在原位：" + JSON.stringify(ascCells[0]));

    /* 再降序：同一列 */
    const left2 = await findLeftmostTablePoint();
    await menuAt(left2.x, left2.y);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="sortDesc"]').click(); true`);
    const desc = await waitSnap(doc3.id, s => {
      const c = tableCells(s);
      return c.length === 4 && c[1][0] === "charlie" && c[3][0] === "alpha";
    }, "按名称列降序已落库");
    const descCells = tableCells(desc);
    assert(descCells[1][0] === "charlie" && descCells[3][0] === "alpha",
      "降序后名称列倒序：" + JSON.stringify(descCells.map(r => r[0])));
  }

  console.log("\n[G] 筛选：按所在列只留命中的行");
  {
    const doc4 = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-筛选")},
        content: "<table><tr><td>名称</td><td>数量</td></tr>"
          + "<tr><td>bravo</td><td>30</td></tr><tr><td>alpha</td><td>10</td></tr>"
          + "<tr><td>charlie</td><td>20</td></tr></table>",
        format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(doc4.id)}))`);
    await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocUniverBody canvas")`,
      "筛选用例画布就绪", 30000);
    await sleep(900);

    const left = await findLeftmostTablePoint();
    assert(!!left, "定位到表格最左一列");
    await menuAt(left.x, left.y);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="filter"]').click(); true`);
    const panel = await waitFor(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      if(!el || el.hidden) return null;
      const input = el.querySelector('[data-rde-tc-in="value"]');
      return { ops: Array.from(el.querySelectorAll("[data-rde-tc-op]")).map(b => b.getAttribute("data-rde-tc-op")),
        hasValue: !!input, disabled: input ? input.disabled : null,
        acts: Array.from(el.querySelectorAll("[data-rde-tc]")).map(b => b.getAttribute("data-rde-tc")) };
    })()`, "筛选面板出现", 6000);
    assert(!!panel && panel.ops.join(",") === "eq,ne,contains,notcontains,empty,notempty",
      "筛选条件六个：" + JSON.stringify(panel && panel.ops));
    assert(!!panel && panel.hasValue && panel.disabled === false, "默认「等于」可填筛选值");
    assert(!!panel && panel.acts.indexOf("filter-apply") >= 0, "面板有「筛选」按钮");
    await shot("G-filter");

    await evaluate(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      const input = el.querySelector('[data-rde-tc-in="value"]');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, "bravo");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await sleep(150);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-tc="filter-apply"]').click(); true`);
    const filtered = await waitSnap(doc4.id, s => tableCells(s).length === 2, "筛选后只剩一行已落库");
    const cells = tableCells(filtered);
    assert(cells.length === 2 && cells[0][0] === "名称" && cells[1][0] === "bravo",
      "筛选后表头保留且只剩命中的行：" + JSON.stringify(cells));
  }

  assert(cdp.errors.length === 0, "无运行时异常：" + cdp.errors.join(" | "));
}catch(e){
  failed++;
  console.log("ERROR：" + e.message);
  if(cdp && cdp.errors.length) console.log("  页面错误：" + cdp.errors.join(" | "));
}finally{
  try{ proc.kill(); }catch(e){ /* 忽略 */ }
  try{ wipeDocs(); }catch(e){ /* 忽略 */ }
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){ /* 忽略 */ }
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
  process.exit(failed ? 1 : 0);
}
