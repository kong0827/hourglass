/* 项目集版本 / 项目版本 UI 走查与截图：
   集页列表与 KPI → 新建集级版本抽屉 → 覆盖速览 / 调整范围 → 版本详情（概览、工作项、需求、测试、发布、交付）
   → 编辑版本抽屉（真实保存一条说明）→ 管理工作项抽屉 → 更多菜单 → 操作记录 → 项目版本详情与编辑。
   数据：SXk01 + admin，自建 1 条集级版本（S1+S3）及其需求/工作项/用例/测试计划，结束时保留供人工复核。
   用法：
     E2E_BASE=http://127.0.0.1:8097/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
       E2E_SHOT_DIR=/tmp/hourglass-version-ui node tools/e2e/version-ui-shots.mjs */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-version-ui-"));
const OWNER = "Xkp02S1";
const COVERED = "Xkp02S3";
const SET_ID = "PSXkp02";
const PROJECT_VERSION = { id: "Xkv10", reqId: "Xkp02", name: "V1.2.0" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const suffix = String(Date.now()).slice(-6);
const NAME_VERSION = "UI 回归演示 " + new Date().toISOString().slice(5, 19).replace(/[-:T]/g, "");
const NAME_DEMAND = "UI 回归需求 " + suffix;

function findChrome() {
  for (const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}
class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    this.errors = []; this.bad = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw) {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      return;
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-vshot-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort");
  let port = null;
  for (let i = 0; i < 100 && !port; i++) {
    try { port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); } catch (e) { await sleep(100); }
  }
  if (!port) throw new Error("读取 DevToolsActivePort 失败");
  let version;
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
  for (const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(domain + ".enable", {}, sessionId);
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId).catch(() => {});
  await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId).catch(() => {});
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
      await sleep(400);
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
  const me = await h.evaluate(`import("./js/core/state.js").then(({rt}) => ({id:rt.currentUser.id, name:rt.currentUser.username}))`);
  await h.evaluate(`(async () => { const { API } = await import("./js/core/api.js");
    await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select", {}); return true; })()`);
  console.log("  登录 " + user + "（" + (me.name || "") + "）· 空间 " + WS);
  return me;
}

async function dismissTour(h) {
  for (let i = 0; i < 10; i++) {
    const done = await h.evaluate(`(() => {
      let hit = 0;
      document.querySelectorAll("[data-wc-skip],[data-ai-tour-skip]").forEach(b => {
        if (b.offsetParent !== null) { b.click(); hit++; }
      });
      return hit > 0;
    })()`).catch(() => false);
    if (done) { await sleep(400); return true; }
    await sleep(300);
  }
  return false;
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  let h = null, passed = 0;
  const ok = (cond, msg) => { if (!cond) throw new Error("断言失败：" + msg); passed++; console.log("  PASS " + msg); };
  const apiOf = h => body => h.evaluate(`(async () => { const { API } = await import("./js/core/api.js");
    try { ${body} } catch (e) { throw new Error("[code:" + (e.code == null ? "" : e.code) + "]" + e.message); } })()`);
  const today = new Date();
  const day = offset => new Date(today.getTime() + offset * 86400000).toISOString().slice(0, 10);
  const ids = { tasks: [] };
  let V = "", D = "", P = "", T1 = "", T2 = "", BUG = "";

  try {
    h = await openBrowser();
    const api = apiOf(h);
    const me = await loginAs(h, USER, PASS);
    await dismissTour(h); await sleep(400);

    /* ---------- 1. 准备数据：需求 → 集级版本（UI 新建）→ 排期 / 工作项 / 用例 / 计划 ---------- */
    const demand = await api(`return await API.post("/api/demands", {
      reqId: ${JSON.stringify(OWNER)}, title: ${JSON.stringify(NAME_DEMAND)},
      description: "UI 回归：集级版本详情与编辑变更页走查。", itemKind: "新功能", priority: "P1",
      proposedDate: ${JSON.stringify(day(-1))}, acceptText: "详情、工作项、需求、编辑与调整范围均可操作。" });`);
    D = demand.id;
    await api(`return await API.post("/api/demands/" + ${JSON.stringify(D)} + "/pass",
      { revision: ${Number(demand.revision) || 0}, note: "UI 回归评审通过" });`);

    await h.call("Page.navigate", { url: BASE + "/#/set-versions?set=" + SET_ID });
    await h.waitFor(`document.body.dataset.view === "set-versions" && !!document.querySelector("#setVersionsBody [data-sv-new]")`, "项目集版本页");
    await dismissTour(h);
    await h.evaluate(`(() => { document.querySelector("#setVersionsBody [data-sv-new]").click(); return true; })()`);
    await h.waitFor(`!!document.querySelector("#setVerLayer #svNvName")`, "新建版本抽屉");
    await h.evaluate(`(() => {
      const l = document.getElementById("setVerLayer");
      const owner = l.querySelector("#svNvOwner");
      owner.value = ${JSON.stringify(OWNER)};
      owner.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    await h.waitFor(`document.querySelector("#setVerLayer #svNvOwner").value === ${JSON.stringify(OWNER)}`, "归属选到 S1");
    await h.evaluate(`(() => {
      const l = document.getElementById("setVerLayer");
      const set = (sel, v) => { const el = l.querySelector(sel);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("#svNvName", ${JSON.stringify(NAME_VERSION)});
      set("#svNvStart", ${JSON.stringify(day(0))});
      set("#svNvTarget", ${JSON.stringify(day(14))});
      set("#svNvDesc", "UI 回归演示：覆盖 S1 + S3，用于详情与编辑变更页截图。");
      const want = ${JSON.stringify([OWNER, COVERED])};
      const boxes = [...l.querySelectorAll("[data-sv-nv-cov]")];
      boxes.forEach(b => { if (want.indexOf(b.dataset.svNvCov) < 0 && b.checked) b.click(); });
      boxes.forEach(b => { if (want.indexOf(b.dataset.svNvCov) >= 0 && !b.checked) b.click(); });
      return { checked: boxes.filter(b => b.checked).map(b => b.dataset.svNvCov), count: (l.querySelector("[data-sv-nv-count]") || {}).textContent };
    })()`).then(r => ok(r.checked.length === 2 && String(r.count).trim() === "2", "新建集级版本抽屉：覆盖 S1+S3，计数 2"));
    await h.shot("01-new-set-version-drawer-1440.png");
    await h.evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-nv-save]").click(); return true; })()`);
    await h.waitFor(`!document.getElementById("setVerLayer").classList.contains("open")`, "版本创建完成", 30000);

    const list = await api(`return await API.get("/api/versions", { reqId: ${JSON.stringify(OWNER)}, includeCovering: 1 });`);
    V = ((list || []).find(v => v.name === NAME_VERSION) || {}).id;
    ok(!!V, "新建版本出现在主项目版本列表");

    const dFresh = await api(`return await API.get("/api/demands/" + ${JSON.stringify(D)});`);
    await api(`return await API.post("/api/demands/" + ${JSON.stringify(D)} + "/plan", {
      revision: ${Number(dFresh.revision) || 0}, versionId: ${JSON.stringify(V)},
      plannedStart: ${JSON.stringify(day(0))}, plannedEnd: ${JSON.stringify(day(14))}, note: "UI 回归排期" });`);
    const t1 = await api(`return await API.post("/api/tasks", {
      title: "UI 回归工作项A ${suffix}", reqId: ${JSON.stringify(OWNER)}, demandId: ${JSON.stringify(D)},
      versionIds: [${JSON.stringify(V)}], itemType: "story", priority: "P1", estimateMinutes: 180,
      boardColumn: "backlog", ownerUserId: ${JSON.stringify(me.id)}, startDate: ${JSON.stringify(day(0))}, dueDate: ${JSON.stringify(day(6))} });`);
    T1 = t1.id; ids.tasks.push(T1);
    const t2 = await api(`return await API.post("/api/tasks", {
      title: "UI 回归工作项B ${suffix}", reqId: ${JSON.stringify(COVERED)},
      versionIds: [${JSON.stringify(V)}], itemType: "task", priority: "P2", estimateMinutes: 240,
      boardColumn: "backlog", ownerUserId: ${JSON.stringify(me.id)}, startDate: ${JSON.stringify(day(1))}, dueDate: ${JSON.stringify(day(8))} });`);
    T2 = t2.id; ids.tasks.push(T2);
    const bug = await api(`return await API.post("/api/tasks", {
      title: "UI 回归缺陷 ${suffix}", reqId: ${JSON.stringify(OWNER)}, demandId: ${JSON.stringify(D)},
      versionIds: [${JSON.stringify(V)}], itemType: "bug", severity: "major", foundVersionId: ${JSON.stringify(V)},
      environment: "测试环境", reproduceSteps: "1. 打开集级版本\\n2. 查看工作项与需求", priority: "P1",
      boardColumn: "backlog", ownerUserId: ${JSON.stringify(me.id)} });`);
    BUG = bug.id; ids.tasks.push(BUG);
    await api(`return await API.put("/api/tasks/" + ${JSON.stringify(T1)} + "", {
      title: "UI 回归工作项A ${suffix}", reqId: ${JSON.stringify(OWNER)}, boardColumn: "done",
      progress: 100, priority: "P1", ownerUserId: ${JSON.stringify(me.id)}, estimateMinutes: 180 });`);
    await api(`return await API.put("/api/tasks/" + ${JSON.stringify(T2)} + "", {
      title: "UI 回归工作项B ${suffix}", reqId: ${JSON.stringify(COVERED)}, boardColumn: "done",
      progress: 100, priority: "P2", ownerUserId: ${JSON.stringify(me.id)}, estimateMinutes: 240 });`);

    const c = await api(`return await API.post("/api/test-cases", {
      reqId: ${JSON.stringify(OWNER)}, demandId: ${JSON.stringify(D)}, title: "UI 回归用例 ${suffix}",
      priority: "P1", caseType: "functional", stage: "regress",
      steps: [{ action: "打开集级版本详情", expected: "覆盖项目与工作项可见" },
              { action: "打开编辑抽屉", expected: "可修改并保存说明" }],
      taskIds: [${JSON.stringify(T1)}] });`);
    const p = await api(`return await API.post("/api/test-plans", {
      reqId: ${JSON.stringify(OWNER)}, name: "UI 回归测试计划 ${suffix}", versionId: ${JSON.stringify(V)},
      plannedStart: ${JSON.stringify(day(0))}, plannedEnd: ${JSON.stringify(day(7))}, status: "draft", note: "UI 回归" });`);
    P = p.id;
    await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(P)} + "/cases", { caseIds: [${JSON.stringify(c.id)}], required: true });`);
    await api(`return await API.put("/api/test-plans/" + ${JSON.stringify(P)} + "/status?status=running");`);
    await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(P)} + "/runs", {
      caseIds: [${JSON.stringify(c.id)}], status: "passed", environment: "测试环境", note: "UI 回归执行",
      requestKey: "ui-shot-run-${suffix}" });`);

    /* ---------- 2. 集页：KPI / 行 / 覆盖速览 / 调整范围 ---------- */
    /* 版本、需求排期与工作项都是接口直写，点集页「刷新」重新拉取（顺带回归刷新按钮） */
    await h.waitFor(`document.body.dataset.view === "set-versions" && !!document.querySelector("#setVersionsBody [data-sv-refresh]")`, "项目集版本页");
    await h.evaluate(`(() => { document.querySelector("#setVersionsBody [data-sv-refresh]").click(); return true; })()`);
    await h.waitFor(`(() => { const r = document.querySelector('#setVersionsBody tr[data-sv-row="' + ${JSON.stringify(V)} + '"]'); return r && /3 工作项/.test(r.innerText); })()`, "集页刷新后 3 工作项", 30000);
    await dismissTour(h);
    await h.evaluate(`(() => {
      const el = document.querySelector("#setVersionsBody [data-sv-q]");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(NAME_VERSION)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await h.waitFor(`(() => { const r = document.querySelector('#setVersionsBody tr[data-sv-row="' + ${JSON.stringify(V)} + '"]'); return !!r; })()`, "筛选出本次版本", 15000);
    const setRowText = await h.evaluate(`document.querySelector('#setVersionsBody tr[data-sv-row="' + ${JSON.stringify(V)} + '"]').innerText.replace(/\\s+/g, " ").trim()`);
    ok(/发布单元版本/.test(setRowText) && /3 工作项/.test(setRowText) && /1 需求/.test(setRowText),
      "集页行：发布单元版本 · 3 工作项 · 1 需求（实际：" + setRowText.slice(0, 120) + "）");
    const kpiText = await h.evaluate(`document.getElementById("setVersionsBody").innerText.replace(/\\s+/g, " ").slice(0, 160)`);
    ok(/待完成工作项/.test(kpiText), "集页 KPI 卡完整（" + kpiText.slice(0, 60) + "…）");
    await h.shot("02-set-versions-list-1440.png");

    await h.evaluate(`(() => { document.querySelector('#setVersionsBody [data-sv-detail="' + ${JSON.stringify(V)} + '"]').click(); return true; })()`);
    await h.waitFor(`!!document.querySelector("#setVerLayer .sv-meta-grid")`, "覆盖速览抽屉", 20000);
    const covText = await h.evaluate(`document.getElementById("setVerLayer").innerText.replace(/\\s+/g, " ")`);
    ok(/2 个/.test(covText) && /3 工作项 · 1 需求/.test(covText), "覆盖速览：2 个覆盖项目 · 3 工作项 · 1 需求");
    ok(/流程引擎|程序化报备/.test(covText), "覆盖速览列出覆盖项目名（实际：" + covText.slice(0, 160) + "…）");
    await h.shot("03-set-version-coverage-1440.png");

    await h.evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-cov-edit]").click(); return true; })()`);
    await h.waitFor(`document.querySelectorAll("#setVerLayer [data-sv-cov-toggle]").length > 0`, "调整范围编辑态", 15000);
    const covEdit = await h.evaluate(`(() => {
      const l = document.getElementById("setVerLayer");
      return { toggles: l.querySelectorAll("[data-sv-cov-toggle]").length,
        tags: [...l.querySelectorAll(".sv-cov-row.edit .tag")].map(t => t.textContent.trim()).filter(Boolean).slice(0, 8),
        hint: (l.querySelector(".sheet-foot .hint") || {}).textContent || "" };
    })()`);
    ok(covEdit.toggles >= 2 && covEdit.tags.some(t => /将加入|不包含|只读|已发布/.test(t)),
      "调整范围列出集内项目与将加入/不包含标记（" + covEdit.tags.join("/") + "）");
    ok(/只调整覆盖范围，不删除工作项/.test(covEdit.hint), "调整范围提示不删除工作项");
    await h.shot("04-set-version-adjust-range-1440.png");
    await h.evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-cov-cancel]").click(); return true; })()`);
    await sleep(300);
    await h.evaluate(`(() => { const b = document.querySelector("#setVerLayer [data-sv-close]"); if (b) b.click(); return true; })()`);
    await sleep(300);

    /* ---------- 3. 版本详情：概览 / 工作项 / 需求 / 测试 / 发布 / 交付 ---------- */
    await h.evaluate(`(() => { document.querySelector('#setVersionsBody [data-sv-open-version="' + ${JSON.stringify(V)} + '"]').click(); return true; })()`);
    await h.waitFor(`document.body.dataset.view === "version" && !!document.getElementById("versionBody")`, "版本详情页", 30000);
    await h.waitFor(`document.getElementById("versionBody").innerText.indexOf(${JSON.stringify(NAME_VERSION)}) >= 0`, "版本名渲染", 20000);
    await dismissTour(h);
    await h.waitFor(`/版本信息/.test(document.getElementById("versionBody").innerText)`, "版本概览内容渲染", 20000);
    const homeText = await h.evaluate(`document.getElementById("versionBody").innerText.replace(/\\s+/g, " ")`);
    ok(/版本信息/.test(homeText) && /所属项目/.test(homeText) && /外接/.test(homeText), "版本概览：版本信息面板显示所属项目（实际：" + homeText.slice(0, 200) + "…）");
    ok(/需求用例覆盖|完成|进度/.test(homeText), "版本概览：KPI 面板渲染");
    await h.shot("05-version-home-1440.png");

    await h.evaluate(`(() => { document.querySelector('#versionBody [data-vd-tab="scope"]').click(); return true; })()`);
    await h.waitFor(`(() => { const t = document.getElementById("versionBody").innerText; return /UI 回归工作项A/.test(t); })()`, "工作项页签", 20000);
    const scopeText = await h.evaluate(`document.getElementById("versionBody").innerText.replace(/\\s+/g, " ")`);
    ok(/UI 回归工作项A/.test(scopeText) && /UI 回归工作项B/.test(scopeText) && /UI 回归缺陷/.test(scopeText), "工作项页签列出 S1/S3 工作项与缺陷");
    ok(/2\s*\/\s*3\s*项/.test(scopeText) || /已完成/.test(scopeText), "工作项页签显示完成进度");
    await h.shot("06-version-scope-1440.png");

    await h.evaluate(`(() => { const r = document.querySelector('#versionBody tr[data-open-task="' + ${JSON.stringify(T1)} + '"]'); if (r) r.click(); return true; })()`);
    await h.waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "工作项详情抽屉", 15000).catch(() => null);
    await sleep(600);
    await h.shot("07-version-workitem-detail-1440.png");
    await h.evaluate(`(() => { const b = document.getElementById("btnCloseTask"); if (b) b.click(); return true; })()`);
    await h.waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "工作项抽屉关闭", 15000);

    await h.evaluate(`(() => { document.querySelector('#versionBody [data-vd-tab="demands"]').click(); return true; })()`);
    await h.waitFor(`document.getElementById("versionBody").innerText.indexOf(${JSON.stringify(NAME_DEMAND)}) >= 0`, "需求页签", 20000);
    const demandsText = await h.evaluate(`document.getElementById("versionBody").innerText.replace(/\\s+/g, " ")`);
    ok(/已排需求/.test(demandsText) && /已排期/.test(demandsText), "需求页签：已排需求 + 已排期状态");
    await h.shot("08-version-demands-1440.png");

    await h.evaluate(`(() => { const r = document.querySelector('#versionBody tr[data-vd-demand="' + ${JSON.stringify(D)} + '"]'); if (r) r.click(); return true; })()`);
    await h.waitFor(`!!document.querySelector("[data-dem-x]")`, "需求详情", 15000);
    await sleep(700);
    await h.shot("09-version-demand-detail-1440.png");
    await h.evaluate(`(() => { const b = document.querySelector("[data-dem-x]"); if (b) b.click(); return true; })()`);
    await h.waitFor(`!document.querySelector("[data-dem-x]")`, "需求详情关闭", 15000).catch(() => null);

    await h.evaluate(`(() => { document.querySelector('#versionBody [data-vd-tab="test"]').click(); return true; })()`);
    await h.waitFor(`(() => { const t = document.getElementById("versionBody").innerText; return /测试编排/.test(t) && /UI 回归测试计划/.test(t); })()`, "测试页签", 20000);
    const testText = await h.evaluate(`document.getElementById("versionBody").innerText.replace(/\\s+/g, " ")`);
    ok(/已完成/.test(testText) && !/已测完/.test(testText), "测试页签用「已完成」表述工作项状态");
    await h.shot("10-version-test-1440.png");

    await h.evaluate(`(() => { document.querySelector('#versionBody [data-vd-tab="releases"]').click(); return true; })()`);
    await h.waitFor(`document.body.dataset.view === "version" && !!document.querySelector("#versionBody")`, "发布页签", 15000);
    await sleep(800);
    const relText = await h.evaluate(`document.getElementById("versionBody").innerText.replace(/\\s+/g, " ")`);
    ok(/发布计划|记录发布|尚未|还没有/.test(relText), "发布页签有计划/记录区域或空态");
    await h.shot("11-version-releases-1440.png");

    await h.call("Page.navigate", { url: BASE + "/#/delivery?versionId=" + encodeURIComponent(V) });
    await h.waitFor(`document.body.dataset.view === "delivery"`, "交付报告页", 30000);
    await dismissTour(h);
    await h.waitFor(`/UI 回归需求|UI 回归工作项A|加载失败/.test(document.body.innerText)`, "交付报告内容", 30000).catch(() => null);
    await sleep(600);
    const dlText = await h.evaluate(`document.body.innerText.replace(/\\s+/g, " ")`);
    ok(/UI 回归需求|UI 回归工作项A/.test(dlText) && !/加载失败/.test(dlText), "交付报告渲染需求与工作项（实际：" + dlText.slice(0, 240) + "…）");
    await h.shot("12-version-delivery-1440.png");

    /* ---------- 4. 编辑 / 变更页面 ---------- */
    await h.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(V) + "&reqId=" + OWNER + "&tab=home" });
    await h.waitFor(`document.body.dataset.view === "version" && !!document.querySelector("#versionBody [data-vd-tool='edit']")`, "版本详情编辑入口", 30000);
    await dismissTour(h);
    await h.evaluate(`(() => { document.querySelector("#versionBody [data-vd-tool='edit']").click(); return true; })()`);
    await h.waitFor(`document.getElementById("dlgVersion").classList.contains("open")`, "编辑版本抽屉", 20000);
    const editText = await h.evaluate(`document.getElementById("dlgVersion").innerText.replace(/\\s+/g, " ")`);
    ok(/编辑版本/.test(editText), "编辑抽屉标题为「编辑版本」");
    await h.shot("13-version-edit-drawer-1440.png");
    const newDesc = "UI 回归已编辑：" + new Date().toISOString().slice(11, 16) + " 更新范围说明，覆盖 S1 + S3。";
    await h.evaluate(`(() => {
      const el = document.getElementById("vDesc");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(newDesc)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("btnSaveVer").click();
      return true;
    })()`);
    await h.waitFor(`!document.getElementById("dlgVersion").classList.contains("open")`, "编辑保存完成", 20000);
    await h.waitFor(`document.getElementById("versionBody").innerText.indexOf(${JSON.stringify("UI 回归已编辑")}) >= 0`, "版本说明已更新", 20000);
    ok(true, "编辑版本说明保存后详情立即生效");
    await h.shot("14-version-after-edit-1440.png");

    await h.evaluate(`(() => { document.querySelector("#versionBody [data-vd-tool='tasks']").click(); return true; })()`);
    await h.waitFor(`!!document.querySelector(".version-task-sheet")`, "管理工作项抽屉", 25000);
    const scopeDrawerText = await h.evaluate(`document.querySelector(".version-task-sheet").innerText.replace(/\\s+/g, " ")`);
    ok(/管理工作项/.test(scopeDrawerText) && /UI 回归工作项A/.test(scopeDrawerText), "管理工作项抽屉列出已挂工作项");
    const manageSel = await h.evaluate(`(() => {
      const l = document.querySelector(".version-task-sheet");
      return { checked: l.querySelectorAll(".version-task-row input[type=checkbox]:checked").length,
        count: (l.querySelector(".version-task-count") || {}).textContent || "" };
    })()`);
    ok(manageSel.checked === 3 && /已选\s*3\s*\/\s*共/.test(manageSel.count),
      "管理工作项按覆盖项目预勾选 3 项（勾选 " + manageSel.checked + " · " + manageSel.count.trim() + "）");
    await h.shot("15-version-manage-scope-1440.png");
    await h.evaluate(`(() => { const b = document.querySelector(".version-task-sheet [data-version-task-x]"); if (b) b.click(); return true; })()`);
    await sleep(400);

    await h.evaluate(`(() => { document.querySelector("#versionBody [data-vd-more]").click(); return true; })()`);
    await h.waitFor(`(() => { const m = document.querySelector("#versionBody .vd-more-menu"); return m && !m.hidden; })()`, "更多菜单", 10000);
    const moreText = await h.evaluate(`document.querySelector("#versionBody .vd-more-menu").innerText.replace(/\\s+/g, " ")`);
    ok(/计划与历史/.test(moreText) && /关闭|取消|删除/.test(moreText), "更多菜单包含计划与历史、关闭/取消/删除");
    await h.shot("16-version-more-menu-1440.png");
    const feedText = await h.evaluate(`document.getElementById("versionBody").innerText.replace(/\\s+/g, " ")`);
    ok(/编辑版本/.test(feedText) && /创建版本/.test(feedText), "最近动态记录创建/编辑版本事件");

    /* 更多 → 计划与历史：进入发布计划页（计划存意图，记录存事实） */
    await h.evaluate(`(() => { const b = document.querySelector('#versionBody .vd-more-menu [data-vd-tool="plan"]'); if (b) b.click(); return true; })()`);
    await h.waitFor(`document.body.dataset.view === "release"`, "计划与历史页", 30000);
    await dismissTour(h);
    await sleep(1200);
    const planText = await h.evaluate(`document.body.innerText.replace(/\\s+/g, " ")`);
    ok(/发布计划|计划/.test(planText) && !/加载失败/.test(planText), "计划与历史页渲染发布计划（实际：" + planText.slice(-200) + "…）");
    await h.shot("17-version-plan-history-1440.png");

    /* ---------- 5. 项目版本：详情 + 编辑 ---------- */
    await h.call("Page.navigate", { url: BASE + "/#/version?id=" + PROJECT_VERSION.id + "&reqId=" + PROJECT_VERSION.reqId + "&tab=home" });
    await h.waitFor(`document.body.dataset.view === "version" && document.getElementById("versionBody").innerText.indexOf(${JSON.stringify(PROJECT_VERSION.name)}) >= 0`, "项目版本详情", 30000);
    await dismissTour(h);
    const pvText = await h.evaluate(`document.getElementById("versionBody").innerText.replace(/\\s+/g, " ")`);
    ok(/项目版本|单项目/.test(pvText) || /覆盖/.test(pvText), "项目版本详情页正常渲染");
    await h.shot("18-project-version-detail-1440.png");
    await h.evaluate(`(() => { const b = document.querySelector("#versionBody [data-vd-tool='edit']"); if (b) b.click(); return true; })()`);
    await h.waitFor(`document.getElementById("dlgVersion").classList.contains("open")`, "项目版本编辑抽屉", 20000);
    await h.shot("19-project-version-edit-1440.png");
    await h.evaluate(`(() => { const b = document.getElementById("dlgVersionX"); if (b) b.click(); return true; })()`);
    await sleep(300);

    ok(h.bad.length === 0, "页面无 4xx/5xx 接口" + (h.bad.length ? "：" + h.bad[0] : ""));
    ok(h.errors.length === 0, "无 JS 异常" + (h.errors.length ? "：" + h.errors[0] : ""));

    console.log("\n  回归功能点：集页 KPI/筛选/行操作、新建集级版本、覆盖速览、调整范围、概览、工作项/需求详情、测试编排、发布页签、交付报告、编辑版本、管理工作项、更多菜单、操作记录、项目版本详情与编辑。");
    console.log("  数据留痕（保留供复核）：version=" + V + " demand=" + D + " plan=" + P + " tasks=" + ids.tasks.join(","));
    console.log("完成：" + passed + " 项断言，截图在 " + SHOTS);
  } finally {
    try { if (h) h.close(); } catch (e) { /* noop */ }
  }
}

main().catch(e => { console.error("FAIL " + (e && e.stack || e)); process.exit(1); });