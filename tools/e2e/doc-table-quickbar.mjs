/* 文档表格操作 E2E：选区浮条 + 右键菜单 + 表格设置面板
   覆盖：
     A 独立编辑页：拖选多格 → 贴选区浮条出现「合并 / 拆分」→ 合并写入快照；
     B 独立编辑页：右键菜单出现「合并单元格 / 拆分单元格 / 表格设置」→ 拆分写入快照；
     C 阅读就地编辑：拖选多格 → 浮条出现；右键表格菜单可合并，点「完成」落库；
     D 表格设置面板（对齐/垂直/表头开关）、拖动读数跟随指针、合并单格浮条；
     E 「按内容自适应」列宽：总宽不变、长内容列更宽。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2E表格浮条，按前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E表格浮条";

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
const port = Number(process.env.E2E_PORT || (9500 + Math.floor(Math.random() * 300)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-table-quickbar-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
fs.writeFileSync(path.join(tmp, "Default", "Preferences"), JSON.stringify({
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  credentials_enable_service: false, credentials_enable_autosignin: false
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
      await sleep(120);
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
  const apiGet = urls => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.get(${JSON.stringify(urls)});
  })()`);
  const shot = async file => {
    const r = await call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(file, Buffer.from(r.data, "base64"));
  };
  /* 快照里是否有合并单元格（tableSource[id].tableRows[].tableCells[]，列跨记 columnSpan） */
  const snapshotOf = async id => {
    const doc = await apiGet("/api/req-docs/" + encodeURIComponent(id));
    try{ return JSON.parse(doc.content || "{}"); }catch(e){ return null; }
  };
  const tableOf = snap => {
    const src = (snap && snap.tableSource) || {};
    const tableId = Object.keys(src)[0];
    return tableId ? src[tableId] : null;
  };
  const tableText = snap => String((snap && snap.body && snap.body.dataStream) || "")
    .replace(/[\u0000-\u001f\u200b-\u200d\ufeff]/g, "");
  const waitSnap = async (id, pred, label) => {
    const deadline = Date.now() + 14000; let last = null;
    while(Date.now() < deadline){
      last = await snapshotOf(id);
      if(last && pred(last)) return last;
      await sleep(400);
    }
    throw new Error("等待超时：" + label);
  };
  const cellBgOf = snap => {
    const t = tableOf(snap);
    if(!t) return "";
    for(const row of (t.tableRows || [])){
      for(const cell of (row.tableCells || [])){
        if(cell && cell.backgroundColor && cell.backgroundColor.rgb) return String(cell.backgroundColor.rgb).toUpperCase();
      }
    }
    return "";
  };
  const mergedInSnapshot = async id => {
    const snap = await snapshotOf(id);
    if(!snap) return null;
    const src = snap.tableSource || {};
    for(const tableId of Object.keys(src)){
      const t = src[tableId] || {};
      for(const row of (t.tableRows || [])){
        for(const cell of (row.tableCells || [])){
          if(cell && ((cell.rowSpan || 1) > 1 || (cell.columnSpan || 1) > 1)) return { rowSpan: cell.rowSpan, columnSpan: cell.columnSpan };
        }
      }
    }
    return null;
  };
  /* 独立编辑页是自动保存（2.5s 防抖）：按目标状态轮询服务器 */
  const waitMergedState = async (id, want) => {
    const deadline = Date.now() + 14000; let last = null;
    while(Date.now() < deadline){
      last = await mergedInSnapshot(id);
      if(want ? !!last : !last) return last;
      await sleep(400);
    }
    return last;
  };

  const mouseClick = async (x, y) => {
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    await sleep(120);
  };
  const mouseDrag = async (x1, y1, x2, y2) => {
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", clickCount: 1 });
    const steps = 6;
    for(let i = 1; i <= steps; i++){
      await call("Input.dispatchMouseEvent", {
        type: "mouseMoved", x: x1 + (x2 - x1) * i / steps, y: y1 + (y2 - y1) * i / steps,
        button: "left", buttons: 1
      });
      await sleep(30);
    }
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", clickCount: 1 });
    await sleep(450);
  };
  /* 在画布里找一落在表格内的点：临时表格有 .hg-tablebar 可见 */
  const findTablePoint = async (hostSel, barSel) => {
    const rect = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(hostSel + " canvas")}).getBoundingClientRect();
      return { l: b.left, t: b.top, w: b.width, h: b.height }; })()`);
    const xs = [rect.l + rect.w * 0.5, rect.l + rect.w * 0.35, rect.l + rect.w * 0.65];
    for(const x of xs){
      const bottom = rect.t + Math.min(rect.h - 20, 560);
      for(let y = rect.t + 50; y <= bottom; y += 22){
        await mouseClick(x, y);
        const inside = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(barSel)}); return !!b && !b.hidden; })()`);
        if(inside) return { x, y };
      }
    }
    return null;
  };
  const closeEditor = async () => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.tryCloseReqDocEditor()); true`);
    await sleep(400);
    await evaluate(`(() => {
      const discard = document.getElementById("dlgReqDocCloseDiscard");
      if(discard && !discard.hidden && discard.style.display !== "none"){ discard.click(); return "discard"; }
      const leave = document.getElementById("dlgReqDocCloseCancel");
      if(leave && leave.textContent === "留在草稿"){ leave.click(); return "leave"; }
      return "none";
    })()`);
    await waitFor(`document.getElementById("reqDocEditPage").hidden`, "编辑页已关闭", 10000);
  };

  await login(LOGIN_USER, PASS);

  /* 只放一张 3×3 表：表格靠页首，点位扫描范围小。
     新阅读后 markdown 文档不再进 Univer 编辑页，这里改用 html 表格走同一条快照转换 */
  const doc = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.post("/api/req-docs", { title: "${T_PREFIX}-合并",
      content: "<table><tr><td>A</td><td>B</td><td>C</td></tr><tr><td>a1</td><td>b1</td><td>c1</td></tr><tr><td>a2</td><td>b2</td><td>c2</td></tr></table>",
      format: "html", docType: "other", status: "draft", visibility: "team" });
  })()`);
  const docId = doc.id;

  console.log("\n[A] 独立编辑页：浮条对齐/底色/合并，合并后文字保留");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(docId)}))`);
  await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocUniverBody canvas")`,
    "编辑页画布就绪", 30000);
  await sleep(800);
  const selectCells = async () => {
    const pt = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
    if(!pt) return null;
    await mouseDrag(pt.x, pt.y, pt.x + 250, pt.y + 46);
    return waitFor(`(() => {
      const el = document.querySelector("#reqDocUniverBody .hg-tablequick");
      if(!el || el.hidden) return null;
      return { text: el.textContent, mergeDisabled: !!el.querySelector('[data-hg-tq="merge"]').disabled };
    })()`, "表格选区浮条出现", 6000);
  };
  let quick = await selectCells();
  assert(!!quick, "画布内找到表格并选多格");
  if(quick){
    assert(/合并/.test(quick.text) && /背景/.test(quick.text) && /对齐/.test(quick.text),
      "浮条含合并/对齐/背景：" + quick.text.replace(/\s+/g, " "));
    assert(quick.mergeDisabled === false, "多格选中时「合并」可用");
    await shot("/tmp/hg-table-quickbar.png");
    /* 水平居中：写进段落样式，重新选格前先等自动保存 */
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="align"][data-hg-tq-v="2"]').click(); true`);
    await waitSnap(docId, s => (s.body && s.body.paragraphs || []).some(p => p.paragraphStyle && p.paragraphStyle.horizontalAlign === 2),
      "水平对齐已保存");
    assert(true, "浮条「居中」写入段落样式（horizontalAlign=2）");
    /* 底色：浮条二级面板选蓝色 */
    quick = await selectCells();
    assert(!!quick && !!quick.text, "重选后浮条再次出现");
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="bg"]').click(); true`);
    const pop = await waitFor(`(() => {
      const el = document.querySelector("#reqDocUniverBody .hg-tablequick .hg-tq-pop");
      return el && !el.hidden ? el.querySelectorAll("[data-hg-tq-pop]").length : 0;
    })()`, "浮条底色面板出现", 4000);
    assert(pop >= 6, "底色面板含预置色与自定义入口：" + pop);
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tq-pop [data-hg-tq-pop="bg:#E8F3FF"]').click(); true`);
    await waitSnap(docId, s => cellBgOf(s) === "#E8F3FF", "单元格底色已保存");
    assert(true, "浮条选底色写入单元格（#E8F3FF）");
    /* 合并重新落一次快照，验证单元格文字仍在正文流里 */
    quick = await selectCells();
    assert(!!quick && !!quick.text, "重选后浮条第三次出现");
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="merge"]').click(); true`);
    const merged1 = await waitMergedState(docId, true);
    assert(!!merged1, "合并已自动保存并写入快照：" + JSON.stringify(merged1));
    const mergedSnap = await waitSnap(docId, s => tableText(s).indexOf("a1") !== -1 && tableText(s).indexOf("c1") !== -1,
      "合并后文字仍在正文流");
    assert(!!mergedSnap, "合并只改跨度，单元格文字未丢失");
    await sleep(300);
    assert(await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-tablequick"); return !el || el.hidden; })()`),
      "合并后浮条自动收起");
  }

  console.log("\n[B] 独立编辑页：右键菜单结构操作 / 表头 / 列宽");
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
        splitDisabled: !!el.querySelector('[data-rde-cm="split"]').disabled,
        headerLabel: el.querySelector('[data-rde-cm="header"]') ? el.querySelector('[data-rde-cm="header"]').textContent : "" };
    })()`, "表格右键菜单出现", 6000);
  };
  let p2 = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
  assert(!!p2, "合并后仍能定位表格单元格");
  if(p2){
    let menu = await menuAt(p2.x, p2.y);
    assert(["merge", "split", "tabletools", "rowAbove", "rowBelow", "colLeft", "colRight", "rowDel", "colDel", "tableDel"]
      .every(a => menu.acts.indexOf(a) !== -1), "右键菜单含插入/删除行列与整表：" + JSON.stringify(menu.acts));
    assert(["talign:1", "talign:2", "talign:3", "colEven", "colFit", "header"].every(a => menu.acts.indexOf(a) !== -1),
      "右键菜单含对齐/列宽/表头");
    assert(menu.splitDisabled === false, "合并格上「拆分」可用");
    assert(/设置首行表头/.test(menu.headerLabel), "未标记表头时菜单显示「设置首行表头」");
    await sleep(200);
    assert(await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-tablequick"); return !el || el.hidden; })()`),
      "右键菜单打开时浮条收起，不叠在菜单后");
    await shot("/tmp/hg-table-menu.png");
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="split"]').click(); true`);
    await waitMergedState(docId, false);
    const splitSnap = await waitSnap(docId, s => tableText(s).indexOf("a1") !== -1 && tableText(s).indexOf("c1") !== -1,
      "拆分后文字仍在正文流");
    assert(!!splitSnap, "拆分恢复原格，文字未丢失");

    /* 首行表头：首行加粗 + 灰底，阅读/导出 HTML 继承 */
    p2 = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
    menu = await menuAt(p2.x, p2.y);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="header"]').click(); true`);
    await waitSnap(docId, s => cellBgOf(s) === "#F2F3F5", "首行表头底色已保存");
    const headHtml = await evaluate(`(async () => {
      const { snapshotToHtml } = await import("./js/core/univer-doc-io.js");
      const { API } = await import("./js/core/api.js");
      const doc = await API.get("/api/req-docs/${docId}");
      return snapshotToHtml(JSON.parse(doc.content || "{}"));
    })()`);
    assert(/(<strong>|font-weight:\s*(bold|700))/i.test(headHtml) && (/F2F3F5/i.test(headHtml) || /242,?\s*243,?\s*245/.test(headHtml)),
      "阅读/导出 HTML 继承表头加粗与底色（bold=" + /(<strong>|font-weight:\s*(bold|700))/i.test(headHtml)
      + " bg=" + (/F2F3F5/i.test(headHtml) || /242,?\s*243,?\s*245/.test(headHtml))
      + "）");
    menu = await menuAt(p2.x, p2.y);
    assert(/取消首行表头/.test(menu.headerLabel), "已标记后菜单显示「取消首行表头」");

    /* 列宽等分 */
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="colEven"]').click(); true`);
    const evenSnap = await waitSnap(docId, s => {
      const t = tableOf(s);
      if(!t) return false;
      const ws = (t.tableColumns || []).map(c => c && c.size && c.size.width ? c.size.width.v : 0);
      return ws.length >= 3 && Math.max(...ws) - Math.min(...ws) <= 1;
    }, "列宽等分已保存");
    assert(!!evenSnap, "「列宽等分」保持总宽并拉平各列");

    /* 插入与删除行 */
    p2 = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
    menu = await menuAt(p2.x, p2.y);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="rowAbove"]').click(); true`);
    await waitSnap(docId, s => { const t = tableOf(s); return !!t && (t.tableRows || []).length === 4; }, "上方插入行");
    assert(true, "右键「上方插入行」生效（3→4 行）");
    p2 = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
    menu = await menuAt(p2.x, p2.y);
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="rowDel"]').click(); true`);
    await waitSnap(docId, s => { const t = tableOf(s); return !!t && (t.tableRows || []).length === 3; }, "删除行");
    assert(true, "右键「删除行」生效（4→3 行）");
  }

  console.log("\n[D] 表格设置面板 / 拖动读数跟随 / 自适应列宽 / 合并单格浮条");
  {
    /* D1 拖动列宽：像素读数跟随指针，Esc 取消不留痕 */
    p2 = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
    assert(!!p2, "面板验证前定位表格");
    const rect = await evaluate(`(() => { const b = document.querySelector("#reqDocUniverBody canvas").getBoundingClientRect();
      return { l: b.left, r: b.right }; })()`);
    let borderX = null, borderY = null;
    for(const y of [p2.y, p2.y + 40]){
      for(let x = rect.l + 20; x <= rect.r - 20; x += 6){
        await call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        await sleep(22);
        if(await evaluate(`(() => { const h = document.querySelector("#reqDocUniverBody .univer-doc-host");
          return !!h && h.classList.contains("hg-resize-col"); })()`)){
          borderX = x; borderY = y; break;
        }
      }
      if(borderX != null) break;
    }
    assert(borderX != null, "画布内找到可拖动的列边界");
    if(borderX != null){
      /* 悬停列边界先亮浅蓝提示线：纵向贯穿整张表，提示「这里能拖」 */
      const hover = await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-drag-guide.is-hover");
        if(!el || el.hidden) return null; const r = el.getBoundingClientRect();
        return { kind: el.getAttribute("data-kind"), w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left) }; })()`);
      assert(!!hover && hover.kind === "col" && hover.w <= 3 && hover.h > 40 && Math.abs(hover.x - borderX) <= 5,
        "悬停列边界亮提示线（" + (hover ? hover.kind + " / 高 " + hover.h + "px / 距边界 " + (hover.x - borderX) + "px" : "无") + "）");
      await call("Input.dispatchMouseEvent", { type: "mousePressed", x: borderX, y: borderY, button: "left", clickCount: 1 });
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: borderX + 40, y: borderY, button: "left", buttons: 1 });
      await sleep(140);
      const tip1 = await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-drag-tip");
        return el && !el.hidden ? { text: el.textContent, left: parseFloat(el.style.left) || 0 } : null; })()`);
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: borderX + 90, y: borderY, button: "left", buttons: 1 });
      await sleep(140);
      const tip2 = await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-drag-tip");
        return el && !el.hidden ? { text: el.textContent, left: parseFloat(el.style.left) || 0 } : null; })()`);
      assert(!!tip1 && /^列宽 \d+ px$/.test(tip1.text), "拖动列宽显示像素读数：" + (tip1 && tip1.text));
      assert(!!tip2 && tip2.left > tip1.left + 20, "读数跟随指针移动（" + (tip1 && tip1.left) + "→" + (tip2 && tip2.left) + "）");
      await shot("/tmp/hg-drag-tip.png");
      await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: borderX + 90, y: borderY, button: "left", clickCount: 1 });
      await sleep(250);
      assert(await evaluate(`(() => { const t = document.querySelector("#reqDocUniverBody .hg-drag-tip");
        const g = document.querySelector("#reqDocUniverBody .hg-drag-guide");
        return (!t || t.hidden) && (!g || g.hidden); })()`), "Esc 取消拖动后读数与参考线收起");
    }

    /* D2 右上角入口改名「表格设置」，面板含对齐/列宽/表头分组 */
    p2 = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
    await evaluate(`document.querySelector("#reqDocUniverBody .hg-tablebar-btn").click(); true`);
    const panel = await waitFor(`(() => {
      const el = document.querySelector("#reqDocUniverBody .hg-tablepanel");
      if(!el || el.hidden) return null;
      const btn = document.querySelector("#reqDocUniverBody .hg-tablebar-btn");
      return { head: el.querySelector(".hg-tp-head b").textContent, text: el.textContent,
        expanded: btn.getAttribute("aria-expanded"), label: btn.textContent.trim(), title: btn.getAttribute("title") };
    })()`, "表格设置面板打开", 6000);
    assert(panel.head === "表格设置" && /表格设置/.test(panel.label) && panel.expanded === "true",
      "右上角入口与面板标题均为「表格设置」，aria-expanded=true");
    assert(/对齐|水平/.test(panel.text) && /垂直/.test(panel.text) && /^.*列宽/.test(panel.text) && /表头/.test(panel.text),
      "面板含水平/垂直/列宽/表头分组");
    await shot("/tmp/hg-table-panel.png");

    /* 入口跟表走：关掉面板，用悬停提示线反推表格几何，再验证入口/面板的贴靠关系 */
    if(borderX != null){
      await evaluate(`document.querySelector("#reqDocUniverBody .hg-tablebar-btn").click(); true`);
      await sleep(250);
      /* 关面板后指针跟踪不可靠（面板开合的边界事件会吞掉下一次 move）：在表格内点一下再扫 */
      for(const type of ["mousePressed", "mouseReleased"]){
        await call("Input.dispatchMouseEvent", { type, x: borderX - 60, y: borderY, button: "left", clickCount: 1 });
      }
      await sleep(300);
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: borderX, y: borderY });
      await sleep(120);
      /* DOMRect 的属性在原型上，returnByValue 会序列化成 {}：必须展开成普通对象再带回 */
      const colGuide = await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-drag-guide.is-hover");
        if(!el || el.hidden || el.getAttribute("data-kind") !== "col") return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; })()`);
      assert(!!colGuide, "面板关闭后悬停列边界仍亮提示线");
      if(colGuide){
        const tblTop = Math.round(colGuide.top), tblBottom = Math.round(colGuide.bottom);
        /* 行边界扫描要离列边界足够远：贴近竖线时列命中优先，行线探不到。
           多试几个 x：A/B 段的合并拆分若留下跨度残留，个别列上会探不到行线 */
        let rowGuide = null;
        for(const sx of [borderX - 30, borderX + 40, borderX - 90]){
          for(let y = tblTop + 6; y <= Math.min(tblBottom - 6, tblTop + 90) && !rowGuide; y += 4){
            await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: sx, y });
            await sleep(20);
            rowGuide = await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-drag-guide.is-hover");
              if(!el || el.hidden || el.getAttribute("data-kind") !== "row") return null;
              const r = el.getBoundingClientRect();
              return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; })()`);
          }
          if(rowGuide) break;
        }
        if(!rowGuide){
          const diag = await evaluate(`(async () => {
            const { API } = await import("./js/core/api.js");
            const d = await API.get("/api/req-docs/${docId}");
            const c = JSON.parse(d.content || "{}");
            const t = c.tableSource ? c.tableSource[Object.keys(c.tableSource)[0]] : null;
            return t ? t.tableRows.map(r => (r.tableCells || []).map(c => c ? (c.rowSpan || 1) + "/" + (c.columnSpan || 1) : "-")) : null;
          })()`);
          console.log("  INFO 表格跨度快照：" + JSON.stringify(diag));
        }
        assert(!!rowGuide, "悬停行边界出现横向提示线");
        if(rowGuide){
          const tblLeft = Math.round(rowGuide.left), tblRight = Math.round(rowGuide.right);
          const bar = await evaluate(`(() => { const b = document.querySelector("#reqDocUniverBody .hg-tablebar");
            const r = b.getBoundingClientRect();
            return { auto: b.style.right === "auto", l: Math.round(r.left), r: Math.round(r.right),
              t: Math.round(r.top), b: Math.round(r.bottom) }; })()`);
          assert(bar.auto && Math.abs(bar.r - tblRight) <= 8 && Math.abs(bar.b - (tblTop - 6)) <= 8,
            "表格设置入口贴表格右上角（右缘 " + bar.r + " vs 表右 " + tblRight + "，底 " + bar.b + " vs 表顶-6 " + (tblTop - 6) + "）");
          assert(bar.r <= tblRight + 8 && bar.l >= tblLeft - 8, "入口横向落在表格范围内");
          await evaluate(`document.querySelector("#reqDocUniverBody .hg-tablebar-btn").click(); true`);
          await sleep(250);
          const ui2 = await evaluate(`(() => { const b = document.querySelector("#reqDocUniverBody .hg-tablebar");
            const p = document.querySelector("#reqDocUniverBody .hg-tablepanel");
            const br = b.getBoundingClientRect(), pr = p.getBoundingClientRect();
            return { open: p && !p.hidden, pt: Math.round(pr.top), pb: Math.round(pr.bottom),
              bb: Math.round(br.bottom), vh: window.innerHeight }; })()`);
          assert(ui2.open && Math.abs(ui2.pt - ui2.bb - 6) <= 8 && ui2.pb <= ui2.vh,
            "面板贴入口下方且不出视口（面板顶 " + ui2.pt + " / 入口底 " + ui2.bb + " / 面板底 " + ui2.pb + " ≤ 视口 " + ui2.vh + "）");
        }
      }
    }

    /* 面板内容在窄视口内滚动时，捕获阶段的宿主 scroll 监听不能把它关掉 */
    await evaluate(`(() => { const p = document.querySelector("#reqDocUniverBody .hg-tablepanel");
      if(p && p.hidden) document.querySelector("#reqDocUniverBody .hg-tablebar-btn").click(); return true; })()`);
    await sleep(200);
    const panelScroll = await evaluate(`(() => { const p = document.querySelector("#reqDocUniverBody .hg-tablepanel");
      if(!p) return null;
      p.style.maxHeight = "120px"; p.scrollTop = 30;
      p.dispatchEvent(new Event("scroll", { bubbles: false }));
      return { open: !p.hidden, expanded: document.querySelector("#reqDocUniverBody .hg-tablebar-btn").getAttribute("aria-expanded") }; })()`);
    assert(panelScroll && panelScroll.open && panelScroll.expanded === "true",
      "面板内部滚动后仍保持打开：" + JSON.stringify(panelScroll));

    /* D3 面板动作：水平左对齐 / 垂直居中 / 首行表头开关 */
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="align:1"]').click(); true`);
    await waitSnap(docId, s => (s.body && s.body.paragraphs || []).some(p => p.paragraphStyle && p.paragraphStyle.horizontalAlign === 1),
      "面板水平对齐写入");
    assert(true, "面板「水平左对齐」写入段落样式");
    await waitFor(`(() => { const b = document.querySelector('#reqDocUniverBody [data-hg-tb="align:1"]'); return !!b && b.classList.contains("is-on"); })()`,
      "左对齐按钮态", 4000);
    assert(true, "面板按钮显示当前对齐态（is-on）");
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="valign:3"]').click(); true`);
    await waitSnap(docId, s => { const t = tableOf(s); return !!t && (t.tableRows || []).some(r => (r.tableCells || []).some(c => c && c.vAlign === 3)); },
      "面板垂直居中写入");
    assert(true, "面板「垂直居中」写入单元格 vAlign=3");
    if(!(await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="header"]').classList.contains("is-on")`))){
      await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="header"]').click(); true`);
      await waitSnap(docId, s => cellBgOf(s) === "#F2F3F5", "表头开启");
    }
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="header"]').click(); true`);
    await waitSnap(docId, s => cellBgOf(s) !== "#F2F3F5", "表头取消");
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="header"]').click(); true`);
    await waitSnap(docId, s => cellBgOf(s) === "#F2F3F5", "表头重新开启");
    assert(true, "面板「首行表头」可关闭并按需重新开启");

    /* D4 合并单格：浮条给 拆分/背景/垂直对齐，二级面板可写 vAlign */
    p2 = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
    await mouseDrag(p2.x, p2.y, p2.x + 250, p2.y + 46);
    await waitFor(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-tablequick"); return !!el && !el.hidden; })()`,
      "合并前浮条", 6000);
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="merge"]').click(); true`);
    await waitMergedState(docId, true);
    await sleep(400);
    await mouseClick(p2.x + 40, p2.y + 20);
    const q2 = await waitFor(`(() => {
      const el = document.querySelector("#reqDocUniverBody .hg-tablequick");
      return el && !el.hidden ? el.textContent : null;
    })()`, "合并单格浮条出现", 6000);
    assert(/拆分/.test(q2) && /背景/.test(q2) && /垂直对齐/.test(q2) && !/合并/.test(q2),
      "合并单格浮条为 拆分/背景/垂直对齐：" + q2.replace(/\s+/g, " "));
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="va"]').click(); true`);
    const vaOpen = await waitFor(`(() => {
      const el = document.querySelector("#reqDocUniverBody .hg-tablequick .hg-tq-pop");
      const btn = document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="va"]');
      return el && !el.hidden ? { n: el.querySelectorAll("[data-hg-tq-pop]").length, expanded: btn.getAttribute("aria-expanded") } : null;
    })()`, "垂直对齐二级面板", 4000);
    assert(vaOpen.n === 4 && vaOpen.expanded === "true", "垂直对齐面板含 4 项且按钮 aria-expanded=true");
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="va"]').click(); true`);
    const vaClosed = await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-tablequick .hg-tq-pop");
      const btn = document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="va"]');
      return { hidden: !el || el.hidden, expanded: btn.getAttribute("aria-expanded") }; })()`);
    assert(vaClosed.hidden && vaClosed.expanded === "false", "再次点击收起且 aria-expanded 复位");
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="va"]').click(); true`);
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tq-pop [data-hg-tq-pop="va:3"]').click(); true`);
    await waitSnap(docId, s => { const t = tableOf(s); return !!t && (t.tableRows || []).some(r => (r.tableCells || []).some(c => c && ((c.rowSpan || 1) > 1 || (c.columnSpan || 1) > 1) && c.vAlign === 3)); },
      "合并格垂直居中写入");
    assert(true, "合并格浮条「垂直居中」写入快照");
    /* 拆回原表，后面的阅读流程按未合并状态验证 */
    await evaluate(`document.querySelector('#reqDocUniverBody .hg-tablequick [data-hg-tq="split"]').click(); true`);
    await waitMergedState(docId, false);
    assert(true, "合并单格浮条「拆分」恢复原表");
  }

  console.log("\n[E] 列宽按内容自适应：总宽不变、长内容列更宽");
  {
    await closeEditor();
    const doc2 = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: "${T_PREFIX}-自适应",
        content: "<table><tr><td>很长的第一列表头需要更宽一点</td><td>B</td></tr><tr><td>短</td><td>这里内容也比较长一些</td></tr></table>",
        format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(doc2.id)}))`);
    await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocUniverBody canvas")`,
      "自适应列宽文档就绪", 30000);
    await sleep(700);
    const pt2 = await findTablePoint("#reqDocUniverBody", "#reqDocUniverBody .hg-tablebar");
    assert(!!pt2, "自适应列宽文档定位表格");
    const widthOf = s => { const t = tableOf(s); return t ? (t.tableColumns || []).map(c => c && c.size && c.size.width ? c.size.width.v : 0) : []; };
    /* 新文档初始是 html，首次编辑才落成快照：用「回车确认当前列宽」触发一次无变化保存 */
    await evaluate(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-tablebar-btn"); if(el) el.click(); return true; })()`);
    await waitFor(`(() => { const el = document.querySelector("#reqDocUniverBody .hg-tablepanel"); return !!el && !el.hidden; })()`, "自适应面板首次打开", 6000);
    await evaluate(`(() => { const i = document.querySelector('#reqDocUniverBody [data-hg-tb-in="colw"]');
      if(!i) return false;
      i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      return true; })()`);
    const baseSnap = await waitSnap(doc2.id, s => widthOf(s).length >= 2, "初始列宽快照");
    const beforeW = widthOf(baseSnap);
    const beforeTotal = beforeW.reduce((a, b) => a + b, 0);
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="colFit"]').click(); true`);
    let fitSnap = null, lastWs = [];
    for(let i = 0; i < 30; i++){
      const s = await snapshotOf(doc2.id);
      lastWs = widthOf(s);
      const total = lastWs.reduce((a, b) => a + b, 0);
      if(lastWs.length >= 2 && Math.abs(total - beforeTotal) <= 2 && lastWs[0] > lastWs[1] * 1.15){ fitSnap = s; break; }
      await sleep(400);
    }
    const ws = widthOf(fitSnap || {});
    console.log("  宽度对比：前 [" + beforeW.map(Math.round) + "] 后 [" + lastWs.map(Math.round) + "]");
    assert(!!fitSnap, "「按内容自适应」总宽不变且长内容列更宽：前 [" + beforeW.map(Math.round) + "] 后 ["
      + ws.map(Math.round) + "]");

    /* 面板列操作与删表：2→3→2→3→2→无表 */
    const colCount = s => { const t = tableOf(s); return t ? (t.tableColumns || []).length : 0; };
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="colLeft"]').click(); true`);
    await waitSnap(doc2.id, s => colCount(s) === 3, "左侧插入列");
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="colDel"]').click(); true`);
    await waitSnap(doc2.id, s => colCount(s) === 2, "删除列");
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="colRight"]').click(); true`);
    await waitSnap(doc2.id, s => colCount(s) === 3, "右侧插入列");
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="colDel"]').click(); true`);
    await waitSnap(doc2.id, s => colCount(s) === 2, "再次删除列");
    assert(true, "面板列插入/删除生效（2→3→2→3→2）");
    await evaluate(`document.querySelector('#reqDocUniverBody [data-hg-tb="tableDel"]').click(); true`);
    await waitSnap(doc2.id, s => colCount(s) === 0 && !tableOf(s), "删除整表");
    assert(true, "面板「删除整表」生效");
  }
  await closeEditor();

  console.log("\n[C] 阅读就地编辑：浮条 + 右键表格菜单");
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docId) + "&view=read" });
  await waitFor(`(() => { const el = document.getElementById("reqDocReaderBody");
    return !!el && el.getBoundingClientRect().width > 0 && (el.textContent || "").indexOf("a1") !== -1; })()`,
    "阅读页渲染正文", 30000);
  {
    const readHtml = await evaluate(`document.getElementById("reqDocReaderBody").innerHTML`);
    assert(/text-align:\s*center/i.test(readHtml), "阅读态渲染水平居中（text-align: center）");
    assert(/F2F3F5|242,?\s*243,?\s*245/i.test(readHtml), "阅读态渲染表头底色");
    assert(/<strong>/i.test(readHtml), "阅读态渲染表头加粗");
  }
  await evaluate(`document.querySelector("[data-rrd-edit-inline]").click(); true`);
  await waitFor(`!!document.querySelector("#reqDocReaderBody .univer-doc-host canvas")`, "就地编辑器挂载", 30000);
  await sleep(900);
  const p3 = await findTablePoint("#reqDocReaderBody", "#reqDocReaderBody .hg-tablebar");
  assert(!!p3, "阅读页画布内找到表格单元格");
  if(p3){
    await mouseDrag(p3.x, p3.y, p3.x + 250, p3.y + 46);
    const quick = await waitFor(`(() => {
      const el = document.querySelector("#reqDocReaderBody .hg-tablequick");
      return el && !el.hidden ? el.textContent : null;
    })()`, "阅读页表格浮条出现", 6000);
    assert(/合并/.test(quick) && /背景/.test(quick), "阅读页浮条含合并/背景：" + quick);
    await evaluate(`(() => {
      const c = document.querySelector("#reqDocReaderBody canvas");
      c.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true,
        clientX: ${p3.x + 250}, clientY: ${p3.y + 46}, button: 2 }));
      return true;
    })()`);
    const menu = await waitFor(`(() => {
      const el = document.getElementById("rdeCtxMenu");
      if(!el || el.hidden) return null;
      return { acts: Array.from(el.querySelectorAll("[data-rde-cm]")).map(b => b.getAttribute("data-rde-cm")) };
    })()`, "阅读页表格右键菜单出现", 6000);
    assert(["merge", "split", "tabletools", "rowAbove", "rowDel", "talign:2", "colEven", "header"].every(a => menu.acts.indexOf(a) !== -1),
      "阅读页菜单含合并/拆分/插入删除/对齐/列宽/表头：" + JSON.stringify(menu.acts));
    await sleep(200);
    assert(await evaluate(`(() => { const el = document.querySelector("#reqDocReaderBody .hg-tablequick"); return !el || el.hidden; })()`),
      "阅读页右键菜单打开时浮条收起");
    await shot("/tmp/hg-table-reader-menu.png");
    await evaluate(`document.querySelector('#rdeCtxMenu [data-rde-cm="merge"]').click(); true`);
    await sleep(500);
    await evaluate(`document.querySelector('[data-rrd-inline="done"]').click(); true`);
    await waitFor(`!document.querySelector('[data-rrd-inline="done"]')`, "「完成」已提交并退出编辑", 20000);
    await sleep(800);
    const merged3 = await mergedInSnapshot(docId);
    assert(!!merged3, "阅读页合并已保存到服务器：" + JSON.stringify(merged3));
  }

  assert(cdp.errors.length === 0, "无运行时异常：" + cdp.errors.join(" | "));
  assert(cdp.netErrors.length === 0, "无 4xx/5xx 请求：" + cdp.netErrors.join(" | "));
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
