/* 工作项模块深度测评 · 实机截图与接口取样
   前置：8081 预览 + 8080 后端在线。
   产物：../shots/*.png、../logs/metrics.json */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "Smw9zctt2grh4x4j1";
const USER = process.env.E2E_USER || "admin";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "shots");
const LOGS = path.join(ROOT, "logs");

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
const port = Number(process.env.E2E_PORT || 9473);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wi-shots-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
fs.writeFileSync(path.join(tmp, "Default", "Preferences"), JSON.stringify({
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  credentials_enable_service: false, credentials_enable_autosignin: false
}));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,960", "--force-device-scale-factor=1",
  "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let call, evaluate, waitFor;
try{
  for(const d of [OUT, LOGS]) if(!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });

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
  for(const d of ["Page", "Runtime", "Log"]) await cdp.send(`${d}.enable`, {}, sessionId);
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
  const viewport = async (width, height, mobile) => {
    await call("Emulation.setDeviceMetricsOverride",
      { width, height, deviceScaleFactor: 1, mobile: !!mobile }, sessionId);
    await sleep(250);
  };
  const setValue = async (sel, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if(!el) return false;
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  const shot = async (file, sel) => {
    await evaluate(`(() => {
      document.querySelectorAll("#toastWrap .toast").forEach(e => e.remove());
      const bubble = document.getElementById("unreadBubble");
      if(bubble) bubble.remove();
      return true;
    })()`);
    const params = { format: "png", captureBeyondViewport: false };
    if(sel){
      const rect = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
        if(!el) return null; const r = el.getBoundingClientRect();
        return { x: Math.max(0, Math.floor(r.x)), y: Math.max(0, Math.floor(r.y)), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()`);
      if(rect && rect.width > 0 && rect.height > 0) params.clip = Object.assign(rect, { scale: 1 });
    }
    const data = await call("Page.captureScreenshot", params);
    fs.writeFileSync(path.join(OUT, file), Buffer.from(data.data, "base64"));
    console.log("SHOT " + file + (params.clip ? " (" + params.clip.width + "x" + params.clip.height + ")" : ""));
  };
  const selectWs = async () => {
    const cur = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(cur === WS) return;
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间后初始化", 20000);
  };
  const login = async () => {
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 12000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 20000);
    await selectWs();
  };

  const metrics = await (async () => {
    await login();
    /* 清掉历史失败运行留在回收站的样本，保证取样与截图基线干净 */
    await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const rows = await API.getAllPages("/api/trash");
      for(const t of (rows || [])){
        if(/^E2E工作项测评/.test(t.title)){
          try{ await API.del("/api/tasks/" + encodeURIComponent(t.id) + "/purge"); }catch(e){ /* noop */ }
        }
      }
      return true;
    })()`);
    await viewport(1440, 960, false);
    return evaluate(`(async () => {
      const one = async (name, url, init) => {
        const t0 = performance.now();
        const res = await fetch(url, Object.assign({ credentials: "same-origin", headers: { "Accept": "application/json" } }, init || {}));
        const text = await res.text();
        return { name, status: res.status, ms: Math.round(performance.now() - t0), bytes: new Blob([text]).size,
          rows: (() => { try{ const j = JSON.parse(text); return j && j.data ? (Array.isArray(j.data) ? j.data.length : (j.data.items ? j.data.items.length : (j.data.total != null ? j.data.total : null))) : null; }catch(e){ return null; } })() };
      };
      const out = [];
      out.push(await one("board", "/hourglass/api/board"));
      out.push(await one("list100", "/hourglass/api/tasks/list?limit=100&offset=0&sort=updated"));
      out.push(await one("listQ", "/hourglass/api/tasks/list?limit=100&offset=0&q=" + encodeURIComponent("测试")));
      out.push(await one("paletteQ", "/hourglass/api/search?q=" + encodeURIComponent("测试") + "&limit=6"));
      out.push(await one("trash", "/hourglass/api/trash"));
      out.push(await one("calendar", "/hourglass/api/calendar?from=2026-11-01&to=2027-01-31"));
      return out;
    })()`);
  })();

  /* 1. 看板 1440 */
  await call("Page.navigate", { url: BASE + "/#/board" });
  await waitFor(`import("./js/core/state.js").then(s => !!(s.state && s.state.board))`, "看板数据", 20000);
  await sleep(700);
  await shot("01-board-1440.png");

  /* 2. 卡片更多菜单 */
  await evaluate(`(() => { const b = document.querySelector("[data-card-menu]"); if(b) b.click(); return !!b; })()`);
  await sleep(350);
  await shot("02-board-card-menu-1440.png");
  await evaluate(`import("./js/core/ui.js").then(m => { m.UI.closeAllPops && m.UI.closeAllPops(); return true; })`);

  /* 3. 列表 1440 */
  await call("Page.navigate", { url: BASE + "/#/list" });
  await waitFor(`document.querySelectorAll("[data-row-check]").length > 0`, "列表行", 20000);
  await sleep(500);
  await shot("03-list-1440.png");

  /* 4. 列表内搜索（无命中高亮） */
  await evaluate(`(() => { const el = document.getElementById("searchInput");
    el.readOnly = false; el.focus(); el.value = ""; return true; })()`);
  await call("Input.insertText", { text: "测试" });
  await waitFor(`import("./js/core/state.js").then(s => s.state.q === "测试")`, "搜索词生效", 10000);
  await sleep(900);
  await shot("04-list-search-1440.png");

  /* 5. 批量选择条 */
  await evaluate(`(() => { const boxes = Array.from(document.querySelectorAll("[data-row-check]")); boxes.slice(0,2).forEach(b => b.click()); return boxes.length; })()`);
  await sleep(400);
  await shot("05-list-bulk-1440.png");
  await evaluate(`(() => { const b = document.querySelector("[data-bulk=clear]"); if(b) b.click(); return true; })()`);

  /* 6. 详情抽屉（取列表第一行） */
  await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const page = await API.get("/api/tasks/list", { limit: 30, offset: 0, sort: "updated" });
    const t = (page.items || []).find(x => !/^E2E/.test(x.title)) || page.items[0];
    if(!t) throw new Error("没有可打开的工作项");
    const { openTaskById } = await import("./js/core/task-actions.js");
    await openTaskById(t.id);
    return t.id;
  })()`);
  await waitFor(`!!document.querySelector("#taskDrawer, .task-drawer, .drawer")`, "详情抽屉", 12000);
  await sleep(700);
  await shot("06-drawer-1440.png");

  /* 7. 删除确认（先关闭抽屉，用样本项，确认框只截屏不执行） */
  await evaluate(`import("./js/core/task-drawer.js").then(m => { m.tryCloseTaskDrawer(); return true; })`);
  await sleep(300);
  const sampleIds = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    /* 清掉上一次失败运行留下的样本 */
    const stale = await API.getAllPages("/api/tasks/list", { q: "E2E工作项测评-回收站样本" });
    for(const t of (stale || [])){
      try{ await API.del("/api/tasks/" + encodeURIComponent(t.id) + "/purge"); }catch(e){ /* 可能不在回收站 */ }
      try{ await API.del("/api/tasks/" + encodeURIComponent(t.id)); }catch(e){ /* noop */ }
      try{ await API.del("/api/tasks/" + encodeURIComponent(t.id) + "/purge"); }catch(e){ /* noop */ }
    }
    const ids = [];
    for(const title of ["E2E工作项测评-回收站样本A", "E2E工作项测评-回收站样本B"]){
      const t = await API.post("/api/tasks", { title, boardColumn: "backlog", priority: "P2", itemType: "task" });
      ids.push(t.id);
    }
    const { openTaskById } = await import("./js/core/task-actions.js");
    const { deleteTask } = await import("./js/core/task-drawer.js");
    await openTaskById(ids[0]);
    deleteTask(ids[0]);
    return ids;
  })()`);
  await waitFor(`document.getElementById("dlgConfirm") && document.getElementById("dlgConfirm").classList.contains("open")`, "删除确认", 8000);
  await sleep(300);
  await shot("07-delete-confirm-1440.png", "#dlgConfirm .sheet, #dlgConfirm");
  await evaluate(`(() => { const b = document.getElementById("dlgConfirmCancel"); if(b) b.click(); return true; })()`);
  await sleep(250);

  /* 8. 回收站：把两个样本移到回收站后打开设置-数据与审计 */
  await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    for(const id of ${JSON.stringify(sampleIds)}) await API.del("/api/tasks/" + encodeURIComponent(id));
    return true;
  })()`);
  await call("Page.navigate", { url: BASE + "/#/settings" });
  await waitFor(`!!document.getElementById("setTabs")`, "设置页", 15000);
  await evaluate(`import("./js/views/settings.js").then(m => { m.setSettingsTab("data"); return true; })`);
  await waitFor(`document.querySelectorAll("#trashList .trash-item").length >= 2`, "回收站行", 15000);
  const scrollInfo = await evaluate(`(() => {
    const el = document.getElementById("set-trash");
    const v = document.getElementById("view-settings");
    const before = v.scrollTop;
    v.scrollTop = el.getBoundingClientRect().top - v.getBoundingClientRect().top + v.scrollTop - 12;
    return { container: v.className, before, after: v.scrollTop, scrollHeight: v.scrollHeight, clientHeight: v.clientHeight,
      trashTop: el.getBoundingClientRect().top };
  })()`);
  await sleep(500);
  await shot("08-trash-1440.png");
  console.log("TRASH SCROLL " + JSON.stringify(scrollInfo));
  const trashRows = await evaluate(`document.querySelectorAll("#trashList .trash-item").length`);

  /* 9. 全局搜索 */
  await evaluate(`import("./js/core/search-palette.js").then(m => { m.openSearchPalette(); return true; })`);
  await waitFor(`!!document.getElementById("paletteInput") && !document.getElementById("paletteInput").closest("[hidden]")`, "搜索面板", 8000);
  await setValue("#paletteInput", "测试");
  await waitFor(`document.querySelectorAll("#paletteResults .palette-item").length > 0`, "搜索结果", 12000);
  await sleep(600);
  await shot("09-palette-1440.png", "#paletteDialog, .palette");

  /* 10. 移动端 390 */
  await evaluate(`(async () => {
    const { UI } = await import("./js/core/ui.js");
    const dlg = document.getElementById("dlgSearch");
    if(dlg) UI.closeModal(dlg);
    const { setFilterValue } = await import("./js/core/filters.js");
    if((await import("./js/core/state.js")).state.q) setFilterValue("q", "测试");
    const { showView } = await import("./js/core/router.js");
    showView("board");
    return true;
  })()`);
  await sleep(500);
  await viewport(390, 844, true);
  await waitFor(`document.querySelectorAll(".card").length > 0`, "移动看板", 20000);
  await sleep(650);
  await shot("10-mobile-board-390.png");

  await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const page = await API.get("/api/tasks/list", { limit: 1, offset: 0, sort: "updated" });
    const t = page && page.items && page.items[0];
    const { openTaskDrawer } = await import("./js/core/task-drawer.js");
    openTaskDrawer(null, t);
    return true;
  })()`);
  await waitFor(`!!document.querySelector("#taskDrawer, .task-drawer, .drawer")`, "移动抽屉", 12000);
  await sleep(650);
  await shot("11-mobile-drawer-390.png");

  /* 清理样本：从回收站彻底删除 */
  await evaluate(`import("./js/core/task-drawer.js").then(m => { m.tryCloseTaskDrawer(); return true; })`);
  const cleanup = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const out = [];
    for(const id of ${JSON.stringify(sampleIds)}){
      try{ await API.del("/api/tasks/" + encodeURIComponent(id) + "/purge"); out.push({ id, ok: true }); }
      catch(e){ out.push({ id, ok: false, err: e.message }); }
    }
    return out;
  })()`);

  fs.writeFileSync(path.join(LOGS, "metrics.json"), JSON.stringify({ at: new Date().toISOString(), ws: WS, metrics, trashRows, cleanup }, null, 2));
  console.log(JSON.stringify({ metrics, trashRows, cleanup }, null, 2));
  console.log("CDP errors: " + JSON.stringify(cdp.errors.slice(0, 5)));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){ /* noop */ }
}
