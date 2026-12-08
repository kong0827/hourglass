/* 清理重复演示数据后，重拍集页列表与关键详情页，确保截图与当前数据一致。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const SHOTS = process.env.E2E_SHOT_DIR || "/tmp/hourglass-version-ui";
const SET_ID = "PSXkp02";
const V = "Vmxdy5u4r0dvb8rm3";
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  for (const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium");
}
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.bad = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); return;
    }
    if (m.method === "Runtime.exceptionThrown")
      this.errors.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
      this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.indexOf("/api/") !== -1)
      this.bad.push(m.params.response.status + " " + m.params.response.url);
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}
async function openBrowser() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-vnow-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort");
  let port = null;
  for (let i = 0; i < 100 && !port; i++) {
    try { port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); } catch (e) { await sleep(100); }
  }
  if (!port) throw new Error("DevToolsActivePort 读取失败");
  let version = null;
  for (let i = 0; i < 80 && !version; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) version = await r.json(); }
    catch (e) { await sleep(200); }
  }
  if (!version) throw new Error("Chrome DevTools 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const sessionId = (await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(d + ".enable", {}, sessionId);
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId).catch(() => {});
  await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId).catch(() => {});
  const h = {
    call: (m, p) => cdp.send(m, p, sessionId), errors: cdp.errors, bad: cdp.bad,
    async evaluate(expr) {
      const r = await h.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    },
    async waitFor(expr, label, timeout = 25000) {
      const end = Date.now() + timeout; let last;
      while (Date.now() < end) { try { last = await h.evaluate(expr); if (last) return last; } catch (e) { last = e.message; } await sleep(150); }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    },
    async shot(name) {
      await sleep(450);
      const r = await h.call("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, "base64"));
      console.log("  SHOT " + name);
    },
    close() { try { child.kill("SIGKILL"); } catch (e) { /* noop */ } }
  };
  await h.call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  return h;
}
async function loginAs(h, user, pass) {
  await h.call("Page.navigate", { url: BASE + "/login.html" });
  await h.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await h.evaluate(`(() => {
    const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pass)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await h.waitFor("location.pathname.indexOf('/login') === -1 && document.body && !!document.body.dataset.view", "登录完成");
  await h.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "应用初始化", 30000);
  await h.evaluate(`(async () => { const { API } = await import("./js/core/api.js");
    await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select", {}); return true; })()`);
}
async function dismissTour(h) {
  for (let i = 0; i < 10; i++) {
    const done = await h.evaluate(`(() => {
      let hit = 0;
      document.querySelectorAll("[data-wc-skip],[data-ai-tour-skip]").forEach(b => { if (b.offsetParent !== null) { b.click(); hit++; } });
      return hit > 0;
    })()`).catch(() => false);
    if (done) { await sleep(400); return true; }
    await sleep(300);
  }
}
async function dismissVersionTour(h) {
  for (let i = 0; i < 10; i++) {
    const hit = await h.evaluate(`(() => {
      const bs = [...document.querySelectorAll("button")].filter(b => b.offsetParent !== null && /跳过/.test(b.textContent || ""));
      if (bs.length) { bs[bs.length - 1].click(); return true; }
      return false;
    })()`).catch(() => false);
    if (hit) { await sleep(500); return true; }
    await sleep(300);
  }
}
async function main() {
  let h = null, passed = 0;
  const ok = (cond, msg) => { if (!cond) throw new Error("断言失败：" + msg); passed++; console.log("  PASS " + msg); };
  try {
    h = await openBrowser();
    await loginAs(h, USER, PASS);
    await dismissTour(h); await sleep(400);

    await h.call("Page.navigate", { url: BASE + "/#/set-versions?set=" + SET_ID });
    await h.waitFor(`document.body.dataset.view === "set-versions" && !!document.querySelector('#setVersionsBody tr[data-sv-row="' + ${JSON.stringify(V)} + '"]')`, "项目集版本页");
    await dismissTour(h);
    const listInfo = await h.evaluate(`(() => {
      const body = document.getElementById("setVersionsBody");
      const rows = [...body.querySelectorAll("tr[data-sv-row]")];
      const demo = rows.filter(r => /UI 回归演示/.test(r.innerText));
      const row = body.querySelector('tr[data-sv-row="' + ${JSON.stringify(V)} + '"]');
      return { rows: rows.length, demo: demo.length, text: row ? row.innerText : "" };
    })()`);
    ok(listInfo.demo === 1, "集页列表只剩 1 条演示版本（总 " + listInfo.rows + " 行，演示 " + listInfo.demo + " 行）");
    ok(/3 工作项/.test(listInfo.text), "集页行显示 3 工作项");
    await h.shot("02-set-versions-list-1440.png");

    await h.evaluate(`(() => { document.querySelector("#setVersionsBody [data-sv-new]").click(); return true; })()`);
    await h.waitFor(`!!document.querySelector("#setVerLayer #svNvName")`, "新建版本抽屉");
    await h.shot("01-new-set-version-drawer-1440.png");
    await h.evaluate(`(() => { const x = document.querySelector("#setVerLayer [data-sv-close]"); x && x.click(); return true; })()`);
    await h.waitFor(`!(document.getElementById("setVerLayer") || {}).classList || !document.getElementById("setVerLayer").classList.contains("open")`, "抽屉关闭");

    await h.evaluate(`(() => { const b = document.querySelector('tr[data-sv-row="' + ${JSON.stringify(V)} + '"] [data-sv-open-version]');
      b.click(); return true; })()`);
    await h.waitFor(`document.body.dataset.view === "version" && /版本信息/.test(document.body.innerText)`, "版本详情页", 30000);
    await dismissVersionTour(h);
    await h.shot("05-version-home-1440.png");

    await h.evaluate(`(() => { document.querySelector('[data-vd-tab="scope"]').click(); return true; })()`);
    await h.waitFor(`document.querySelectorAll("tr[data-open-task]").length >= 3`, "工作项页 3 行");
    await h.shot("06-version-scope-1440.png");

    await h.evaluate(`(() => { document.querySelector("tr[data-open-task]").click(); return true; })()`);
    await h.waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "工作项抽屉");
    await h.shot("07-version-workitem-detail-1440.png");
    await h.evaluate(`(() => { document.getElementById("btnCloseTask").click(); return true; })()`);
    await h.waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "工作项抽屉关闭");

    await h.evaluate(`(() => { document.querySelector('[data-vd-tab="demands"]').click(); return true; })()`);
    await h.waitFor(`document.querySelectorAll("tr[data-vd-demand]").length >= 1`, "需求页 1 行");
    await h.shot("08-version-demands-1440.png");
    await h.evaluate(`(() => { document.querySelector("tr[data-vd-demand]").click(); return true; })()`);
    await h.waitFor(`!!document.querySelector("[data-dem-x]")`, "需求抽屉");
    await h.shot("09-version-demand-detail-1440.png");
    await h.evaluate(`(() => { document.querySelector("[data-dem-x]").click(); return true; })()`);
    await h.waitFor(`!document.querySelector("[data-dem-x]")`, "需求抽屉关闭");

    await h.evaluate(`(() => { document.querySelector('[data-vd-tab="test"]').click(); return true; })()`);
    await sleep(600);
    await h.shot("10-version-test-1440.png");
    await h.evaluate(`(() => { document.querySelector('[data-vd-tab="releases"]').click(); return true; })()`);
    await sleep(600);
    await h.shot("11-version-releases-1440.png");

    await h.evaluate(`(() => { document.querySelector('[data-vd-tool="edit"]').click(); return true; })()`);
    await h.waitFor(`!!document.querySelector("#dlgVersion #vName")`, "编辑抽屉");
    await h.shot("13-version-edit-drawer-1440.png");
    await h.evaluate(`(() => { document.querySelector("#dlgVersion [data-close], #dlgVersionX").click(); return true; })()`);
    await h.waitFor(`!(document.querySelector("#dlgVersion") || {}).classList || !document.querySelector("#dlgVersion").classList.contains("open")`, "编辑抽屉关闭");

    await h.evaluate(`(() => { document.querySelector('[data-vd-tool="tasks"]').click(); return true; })()`);
    await h.waitFor(`!!document.querySelector(".version-task-sheet")`, "管理工作项");
    const sel = await h.evaluate(`(() => {
      const l = document.querySelector(".version-task-sheet");
      return { checked: l.querySelectorAll(".version-task-row input[type=checkbox]:checked").length,
        count: (l.querySelector(".version-task-count") || {}).textContent || "" };
    })()`);
    ok(sel.checked === 3, "管理工作项预勾选 3 项（" + sel.count.trim() + "）");
    await h.shot("15-version-manage-scope-1440.png");
    await h.evaluate(`(() => { const x = document.querySelector("[data-version-task-x]"); x && x.click(); return true; })()`);
    await sleep(400);

    ok(h.bad.length === 0, "无 4xx/5xx 接口" + (h.bad.length ? "：" + h.bad.join(" | ") : ""));
    ok(h.errors.length === 0, "无 JS 异常" + (h.errors.length ? "：" + h.errors.join(" | ") : ""));
    console.log("DONE passed=" + passed);
  } finally {
    if (h) h.close();
  }
}
main().catch(e => { console.error("FAIL " + e.message); process.exitCode = 1; });