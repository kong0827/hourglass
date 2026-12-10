/* 全链路 UI 走查取证：逐视图截图 + 运行时度量。
   用法：node tools/e2e/full-ui-audit-2026-12-09.mjs [desktop|mobile|all]
   环境：E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const OUT = process.env.AUDIT_OUT || "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-09-全链路审计";
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  for (const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    this.errors = []; this.bad = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); return;
    }
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      this.errors.push((d.exception && d.exception.description) || d.text);
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
      this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.includes("/api/"))
      this.bad.push(m.params.response.status + " " + m.params.response.url.replace(BASE, ""));
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

async function openBrowser(width, height, mobile) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-audit-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    `--window-size=${width},${height}`, "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort");
  let port = null;
  for (let i = 0; i < 100 && !port; i++) {
    try { port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); } catch { await sleep(100); }
  }
  if (!port) throw new Error("DevToolsActivePort 读取失败");
  let version;
  for (let i = 0; i < 80 && !version; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) version = await r.json(); }
    catch { await sleep(200); }
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const sessionId = (await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
  for (const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(domain + ".enable", {}, sessionId);
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId).catch(() => {});
  const h = {
    call: (m, p) => cdp.send(m, p, sessionId),
    errors: cdp.errors, bad: cdp.bad,
    async evaluate(expr) {
      const r = await h.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    },
    async waitFor(expr, label, timeout = 25000) {
      const end = Date.now() + timeout; let last;
      while (Date.now() < end) {
        try { last = await h.evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
        await sleep(150);
      }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    },
    async shot(name) {
      const r = await h.call("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    },
    close() { try { child.kill("SIGKILL"); } catch {} }
  };
  await h.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  await h.call("Emulation.setTouchEmulationEnabled", { enabled: !!mobile });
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
  await sleep(600);
  await dismissTour(h);
}
async function dismissTour(h) {
  for (let i = 0; i < 12; i++) {
    const done = await h.evaluate(`(() => {
      let hit = 0;
      document.querySelectorAll("[data-wc-skip],[data-ai-tour-skip],[data-tour-skip],.tour-close,.guided-skip").forEach(b => {
        if (b.offsetParent !== null) { b.click(); hit++; }
      });
      return hit > 0;
    })()`).catch(() => false);
    if (done) { await sleep(350); return true; }
    await sleep(250);
  }
  return false;
}

const PAGES = [
  ["mine", "我的工作"], ["reminders", "我的提醒"], ["catchup", "周五补记"], ["review", "周回顾"],
  ["board", "工作项-看板"], ["list", "工作项-列表"], ["calendar", "工作项-日历"], ["gantt", "工作项-甘特"],
  ["tree", "工作项-层级"], ["chain", "工作项-影响链"],
  ["demands", "需求池"], ["portfolio", "组合概览"], ["projects", "项目列表"],
  ["set-versions", "项目集版本"], ["phase", "版本"], ["version-guide", "版本与发布引导"], ["release", "发布计划"],
  ["plan-wizard", "新建发布计划"], ["delivery", "交付报告"],
  ["requirements", "文档"], ["dochistory", "文档历史"],
  ["testcases", "测试-工作台"], ["branches", "分支"],
  ["analysis", "运营概览"], ["report", "交付图表"], ["investment", "投入结构"],
  ["workload", "成员负载"], ["risks", "逾期与阻塞"], ["riskregister", "风险登记"],
  ["messages", "消息中心"], ["settings", "设置"], ["profile", "个人设置"]
];

const METRICS = `(() => {
  const vis = el => !!(el && el.offsetParent !== null && el.getBoundingClientRect().width > 0);
  const txt = el => el ? (el.innerText || el.getAttribute("aria-label") || el.title || "").trim().replace(/\\s+/g, " ").slice(0, 40) : "";
  const primary = [...document.querySelectorAll(".btn.primary, .btn-primary, button.primary")]
    .filter(vis).map(txt).filter(Boolean);
  const allBtns = [...document.querySelectorAll("button, [role=button], a.btn")].filter(vis);
  const smallTargets = allBtns.filter(b => {
    const r = b.getBoundingClientRect();
    return r.height > 0 && r.height < 30 && r.width < 120;
  }).map(b => txt(b) + "(" + Math.round(b.getBoundingClientRect().height) + "px)").slice(0, 6);
  const trunc = [...document.querySelectorAll("h1,h2,h3,h4,.card-title,.cell-title,.reqdoc-title,.kpi-label,.nav-sub-item")]
    .filter(vis).filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== "visible")
    .map(el => txt(el)).slice(0, 5);
  const spinners = [...document.querySelectorAll(".loading,.spinner,.skeleton,.chunk-busy,[aria-busy=true]")].filter(vis).length;
  const empty = document.querySelector(".empty,.empty-state,.hg-empty,[data-empty]");
  const err = document.querySelector(".hg-view-error");
  const main = document.querySelector(".view.on");
  return {
    view: document.body.dataset.view || "",
    title: txt(document.getElementById("viewTitle") || document.querySelector(".page-title") || document.querySelector("h1")),
    sub: txt(document.getElementById("viewSub") || document.querySelector(".page-sub") || document.querySelector(".view-sub")),
    h1: txt(document.querySelector(".view.on h1")),
    primary, btnCount: allBtns.length, smallTargets, trunc, spinners,
    empty: !!empty, emptyText: empty ? txt(empty).slice(0, 60) : "",
    viewError: err ? (err.innerText || "").slice(0, 160) : "",
    overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
    scrollH: (main ? main.scrollHeight : document.body.scrollHeight),
    textLen: (main ? main.innerText : "").length
  };
})()`;

async function walk(h, width, tag, pages) {
  const result = [];
  for (let i = 0; i < pages.length; i++) {
    const [view, label] = pages[i];
    const e0 = h.errors.length, b0 = h.bad.length;
    try {
      await h.evaluate(`(() => { location.hash = "#/${view}"; return true; })()`);
      await h.waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, label, 20000);
      await sleep(1200);
      await dismissTour(h);
      await sleep(200);
      const m = await h.evaluate(METRICS);
      const name = String(i + 1).padStart(2, "0") + "-" + view + "-" + tag + ".png";
      await h.shot(name);
      m.shot = name; m.label = label; m.hash = "#/" + view;
      m.errors = h.errors.slice(e0).slice(0, 6);
      m.bad = h.bad.slice(b0).slice(0, 6);
      result.push(m);
      console.log(`  ${name}  primary=${m.primary.length} btn=${m.btnCount} overflow=${m.overflowX} err=${m.errors.length} bad=${m.bad.length} empty=${m.empty} text=${m.textLen}`);
    } catch (e) {
      result.push({ view, label, hash: "#/" + view, fatal: e.message, errors: h.errors.slice(e0).slice(0, 6), bad: h.bad.slice(b0).slice(0, 6) });
      console.log(`  !! ${view} ${e.message}`);
    }
  }
  return result;
}

async function clickTab(h, selector, waitExpr, label) {
  await h.evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (!b) throw new Error("missing " + ${JSON.stringify(selector)}); b.click(); return true; })()`);
  await h.waitFor(waitExpr, label);
  await sleep(900);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const mode = process.argv[2] || "all";
  const report = { base: BASE, ws: WS, at: new Date().toISOString(), desktop: [], mobile: [], testcaseTabs: [], settingsTabs: [] };
  let h;
  if (mode === "desktop" || mode === "all") {
    h = await openBrowser(1440, 900, false);
    try {
      await loginAs(h, USER, PASS);
      report.desktop = await walk(h, 1440, "1440", PAGES);

      // 测试域五个页签
      await h.evaluate(`(() => { location.hash = "#/testcases"; return true; })()`);
      await h.waitFor(`document.body.dataset.view === "testcases"`, "测试页");
      await sleep(800);
      for (const [tab, lbl] of [["bench", "工作台"], ["cases", "用例"], ["plans", "测试计划"], ["report", "报告"], ["defects", "缺陷"]]) {
        const e0 = h.errors.length, b0 = h.bad.length;
        try {
          await clickTab(h, `#subNav [data-sub-tab="${tab}"]`, `document.body.dataset.view === "testcases"`, lbl);
          const m = await h.evaluate(METRICS);
          const name = `t-${tab}-1440.png`;
          await h.shot(name);
          m.shot = name; m.tab = tab; m.errors = h.errors.slice(e0).slice(0, 6); m.bad = h.bad.slice(b0).slice(0, 6);
          report.testcaseTabs.push(m);
          console.log(`  ${name} text=${m.textLen} primary=${m.primary.length}`);
        } catch (e) { console.log("  !! tab " + tab + " " + e.message); }
      }

      // 设置页签
      await h.evaluate(`(() => { location.hash = "#/settings"; return true; })()`);
      await h.waitFor(`document.body.dataset.view === "settings"`, "设置页");
      await sleep(900);
      for (const tab of ["space", "members", "notify", "integration", "platform"]) {
        const e0 = h.errors.length, b0 = h.bad.length;
        try {
          const has = await h.evaluate(`!!document.querySelector('[data-set-tab="${tab}"]')`);
          if (!has) continue;
          await clickTab(h, `[data-set-tab="${tab}"]`, `document.body.dataset.view === "settings"`, "设置-" + tab);
          const m = await h.evaluate(METRICS);
          const name = `s-${tab}-1440.png`;
          await h.shot(name);
          m.shot = name; m.tab = tab; m.errors = h.errors.slice(e0).slice(0, 6); m.bad = h.bad.slice(b0).slice(0, 6);
          report.settingsTabs.push(m);
          console.log(`  ${name} text=${m.textLen}`);
        } catch (e) { console.log("  !! set tab " + tab + " " + e.message); }
      }
    } finally { h.close(); }
  }

  if (mode === "mobile" || mode === "all") {
    const mobilePages = PAGES.filter(([v]) => ["mine", "board", "list", "demands", "portfolio", "projects", "set-versions", "phase", "release", "requirements", "testcases", "messages", "settings", "profile", "workload", "analysis", "report", "project", "calendar", "gantt"].includes(v));
    h = await openBrowser(390, 844, true);
    try {
      await loginAs(h, USER, PASS);
      report.mobile = await walk(h, 390, "390", mobilePages);
    } finally { h.close(); }
  }

  fs.writeFileSync(path.join(OUT, "audit-metrics.json"), JSON.stringify(report, null, 2));
  console.log("DONE " + path.join(OUT, "audit-metrics.json"));
}
main().catch(e => { console.error(e); process.exit(1); });
