/* 真实链路走查（模拟用户）：
   提需求 → 评审通过 → 在项目集页新建集级版本（覆盖 S1+S3）→ 需求排入版本 →
   S1/S3 各建工作项 → 用例/测试计划/执行 → 缺陷 → 调整覆盖范围（加/减 S5）→
   发布计划 → 部分发布（只发 S1）→ 交付说明 → 发布后不可编辑 →
   受限成员（只看得到 S1）的读权限与页面表现。
   数据写在演示库，结束时按 ID 清理。
   用法：
     E2E_BASE=http://127.0.0.1:8097/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
       E2E_LIMITED_USER=shiyabin E2E_LIMITED_PASS=admin123 \
       E2E_SHOT_DIR=/tmp/hourglass-chain-user node tools/e2e/chain-user-scenario.mjs */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const LIMITED_USER = process.env.E2E_LIMITED_USER || "shiyabin";
const LIMITED_PASS = process.env.E2E_LIMITED_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-chain-user-"));
const MYSQL = process.env.MYSQL_BIN || "/usr/local/mysql/bin/mysql";
const DB = { host: "127.0.0.1", port: process.env.DB_PORT || "3307", user: "hourglass", pass: process.env.DB_PASSWORD || "hourglass123", name: "hourglass" };
const OWNER = "Xkp02S1";        // 版本归属；受限成员 shiyabin 对它可写
const COVERED = "Xkp02S3";      // 被覆盖项目；shiyabin 不可见
const EXTRA = "Xkp02S5";        // 调整范围时临时加入；shiyabin 不可见
const SET_ID = "PSXkp02";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const suffix = String(Date.now());
const NAME_VERSION = "E2E 集级版本 " + suffix;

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

async function openBrowser(tag) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-cu-" + tag + "-"));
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

function sql(statements) {
  const r = spawnSync(MYSQL, ["-h" + DB.host, "-P" + DB.port, "-u" + DB.user, "-p" + DB.pass,
    "--default-character-set=utf8mb4", DB.name, "-e", statements], { encoding: "utf8" });
  if (r.status !== 0) throw new Error((r.stderr || "").trim());
}

async function loginAs(h, user, pass) {
  await h.call("Page.navigate", { url: BASE + "/login.html" });
  await h.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await h.evaluate(`(() => {
    const dismiss = () => { const b = document.querySelector('[data-wc-skip],[data-tour-skip]'); if(b) b.click(); };
    dismiss();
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
  /* 首次访问的引导是延迟出现的；页面里同时存在版本欢迎卡与 AI 引导的同名「跳过」，只点可见的那个 */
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
  let h = null, hLimited = null, passed = 0;
  const ok = (cond, msg) => { if (!cond) throw new Error("断言失败：" + msg); passed++; console.log("  PASS " + msg); };
  const apiOf = h => body => h.evaluate(`(async () => { const { API } = await import("./js/core/api.js");
    try { ${body} } catch (e) { throw new Error("[code:" + (e.code == null ? "" : e.code) + "]" + e.message); } })()`);
  const expectError = async (h, fn, code, label) => {
    try { await fn(); } catch (e) {
      const raw = String((e && e.message) || "");
      const hit = raw.match(/\[code:(\d*)\]/);
      const got = e && e.code != null ? e.code : (hit && hit[1] ? Number(hit[1]) : undefined);
      ok(got === code, label + "（HTTP " + got + "：" + raw.replace(/\[code:\d*\]/, "") + "）");
      return e;
    }
    throw new Error("断言失败：" + label + "（预期报错 " + code + "，实际成功）");
  };

  const today = new Date();
  const day = offset => new Date(today.getTime() + offset * 86400000).toISOString().slice(0, 10);
  const at = (offsetDays, hh) => new Date(today.getTime() + offsetDays * 86400000).toISOString().slice(0, 10) + "T" + hh + ":00:00";
  const offsetIso = () => new Date(Date.now() - 180000).toISOString();

  const ids = { tasks: [], releases: [] };
  let V = "", D = "", C = "", P = "", RP = "", T1 = "", T2 = "", T3 = "", BUG = "";
  let adminBadBefore = 0;

  try {
    h = await openBrowser("admin");
    const api = apiOf(h);
    const me = await loginAs(h, USER, PASS);

    /* ---------- 1. 提需求 → 评审通过 ---------- */
    const demand = await api(`return await API.post("/api/demands", {
      reqId: ${JSON.stringify(OWNER)}, title: "E2E 集级需求 ${suffix}",
      description: "模拟用户走查：集级版本端到端。", itemKind: "新功能", priority: "P1",
      proposedDate: ${JSON.stringify(day(-2))}, acceptText: "页面能创建、能看到版本与发布结果。" });`);
    D = demand.id; ids.demand = D;
    ok(demand.status === "review", "新建需求进入待评审（" + demand.status + "）");
    const passedDemand = await api(`return await API.post("/api/demands/" + ${JSON.stringify(D)} + "/pass",
      { revision: ${Number(demand.revision) || 0}, note: "E2E 评审通过" });`);
    ok(passedDemand.status === "pass", "评审通过进入已通过（" + passedDemand.status + "）");

    /* ---------- 2. 项目集页 UI 新建集级版本（覆盖 S1+S3） ---------- */
    await h.call("Page.navigate", { url: BASE + "/#/set-versions?set=" + SET_ID });
    await h.waitFor(`document.body.dataset.view === "set-versions" && !!document.querySelector("#setVersionsBody [data-sv-new]")`, "项目集版本页");
    await h.evaluate(`(() => { const b = document.querySelector('[data-wc-skip],[data-tour-skip]'); if(b) b.click(); return true; })()`);
    await h.evaluate(`(() => { document.querySelector("#setVersionsBody [data-sv-new]").click(); return true; })()`);
    await h.waitFor(`!!document.querySelector("#setVerLayer #svNvName")`, "新建版本抽屉");
    await h.evaluate(`(() => {
      const l = document.getElementById("setVerLayer");
      const owner = l.querySelector("#svNvOwner");
      owner.value = ${JSON.stringify(OWNER)};
      owner.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    await h.waitFor(`document.querySelector("#setVerLayer #svNvOwner").value === ${JSON.stringify(OWNER)}`, "版本归属选到 S1");
    await h.evaluate(`(() => {
      const l = document.getElementById("setVerLayer");
      const set = (sel, v) => { const el = l.querySelector(sel);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("#svNvName", ${JSON.stringify(NAME_VERSION)});
      set("#svNvStart", ${JSON.stringify(day(0))});
      set("#svNvTarget", ${JSON.stringify(day(14))});
      set("#svNvDesc", "E2E 模拟用户：集级版本覆盖两个项目。");
      return true;
    })()`);
    const covState = await h.evaluate(`(() => {
      const l = document.getElementById("setVerLayer");
      const want = ${JSON.stringify([OWNER, COVERED])};
      const boxes = [...l.querySelectorAll("[data-sv-nv-cov]")];
      boxes.forEach(b => { if (want.indexOf(b.dataset.svNvCov) < 0 && b.checked) b.click(); });
      boxes.forEach(b => { if (want.indexOf(b.dataset.svNvCov) >= 0 && !b.checked) b.click(); });
      return { boxes: boxes.length, checked: boxes.filter(b => b.checked).map(b => b.dataset.svNvCov),
        count: (l.querySelector("[data-sv-nv-count]") || {}).textContent || "",
        saveDisabled: !!l.querySelector("[data-sv-nv-save]").disabled };
    })()`);
    ok(covState.checked.length === 2 && covState.checked.indexOf(OWNER) >= 0 && covState.checked.indexOf(COVERED) >= 0,
      "覆盖项目勾选为主项目 + S3（" + covState.checked.join(",") + "）");
    ok(String(covState.count).trim() === "2" && !covState.saveDisabled, "抽屉底部计数为 2 且可保存");
    await h.shot("01-new-set-version-drawer.png");
    await h.evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-nv-save]").click(); return true; })()`);
    await h.waitFor(`!document.getElementById("setVerLayer").classList.contains("open")`, "版本创建完成关闭抽屉", 30000);

    const listS1 = await api(`return await API.get("/api/versions", { reqId: ${JSON.stringify(OWNER)}, includeCovering: 1 });`);
    const created = (listS1 || []).filter(v => v.name === NAME_VERSION);
    ok(created.length === 1, "新建版本出现在主项目版本列表（" + created.length + " 条）");
    V = created[0].id; ids.version = V;
    const vDetail = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)});`);
    ok((vDetail.coverageProjects || []).map(p => p.projectId).sort().join(",") === [OWNER, COVERED].sort().join(","),
      "版本详情覆盖项目 = S1+S3（" + (vDetail.coverageProjects || []).map(p => p.projectId).join(",") + "）");
    ok(vDetail.releaseScopeVisible === true, "管理员可见全部覆盖项目，发布范围可见标记为 true");
    const listS3No = await api(`return await API.get("/api/versions", { reqId: ${JSON.stringify(COVERED)} });`);
    ok(!(listS3No || []).some(v => v.id === V), "被覆盖项目默认列表不混入集级版本（需 includeCovering=1）");
    const listS3Yes = await api(`return await API.get("/api/versions", { reqId: ${JSON.stringify(COVERED)}, includeCovering: 1 });`);
    ok((listS3Yes || []).some(v => v.id === V), "被覆盖项目按 includeCovering=1 能读到集级版本");
    const statsS3 = await api(`return await API.get("/api/versions/stats", { reqId: ${JSON.stringify(COVERED)}, includeCovering: 1 });`);
    ok((statsS3.versions || []).some(v => v.id === V), "被覆盖项目版本统计包含集级版本");

    /* ---------- 3. 需求排入版本 ---------- */
    const dFresh = await api(`return await API.get("/api/demands/" + ${JSON.stringify(D)});`);
    const plannedDemand = await api(`return await API.post("/api/demands/" + ${JSON.stringify(D)} + "/plan", {
      revision: ${Number(dFresh.revision) || 0}, versionId: ${JSON.stringify(V)},
      plannedStart: ${JSON.stringify(day(0))}, plannedEnd: ${JSON.stringify(day(14))},
      note: "E2E 排入集级版本" });`);
    ok(plannedDemand.status === "plan" && plannedDemand.versionId === V,
      "需求排入集级版本（" + plannedDemand.status + " / " + plannedDemand.versionName + "）");

    /* ---------- 4. 工作项：S1 两个（含缺陷）、S3 一个 ---------- */
    const t1 = await api(`return await API.post("/api/tasks", {
      title: "E2E 工作项A ${suffix}", reqId: ${JSON.stringify(OWNER)},
      demandId: ${JSON.stringify(D)}, versionIds: [${JSON.stringify(V)}],
      itemType: "story", priority: "P1", estimateMinutes: 120, boardColumn: "backlog",
      ownerUserId: ${JSON.stringify(me.id)}, startDate: ${JSON.stringify(day(0))}, dueDate: ${JSON.stringify(day(7))} });`);
    T1 = t1.id; ids.tasks.push(T1);
    ok((t1.versionIds || []).indexOf(V) >= 0, "S1 工作项绑定集级版本");
    const t2 = await api(`return await API.post("/api/tasks", {
      title: "E2E 工作项B ${suffix}", reqId: ${JSON.stringify(COVERED)},
      versionIds: [${JSON.stringify(V)}], itemType: "task", priority: "P2",
      estimateMinutes: 240, boardColumn: "backlog", ownerUserId: ${JSON.stringify(me.id)},
      startDate: ${JSON.stringify(day(0))}, dueDate: ${JSON.stringify(day(10))} });`);
    T2 = t2.id; ids.tasks.push(T2);
    ok((t2.versionIds || []).indexOf(V) >= 0, "S3 工作项也能绑定集级版本");
    const bug = await api(`return await API.post("/api/tasks", {
      title: "E2E 缺陷 ${suffix}", reqId: ${JSON.stringify(OWNER)},
      demandId: ${JSON.stringify(D)}, versionIds: [${JSON.stringify(V)}],
      itemType: "bug", severity: "major", foundVersionId: ${JSON.stringify(V)}, environment: "测试环境",
      reproduceSteps: "1. 打开集级版本\\n2. 记录部分发布", priority: "P1",
      boardColumn: "backlog", ownerUserId: ${JSON.stringify(me.id)} });`);
    BUG = bug.id; ids.tasks.push(BUG);
    ok(bug.itemType === "bug" && bug.severity === "major" && bug.foundVersionId === V,
      "缺陷记录发现版本与严重度（" + bug.severity + "）");

    const stats0 = await api(`return await API.get("/api/versions/stats", { reqId: ${JSON.stringify(OWNER)}, includeCovering: 1 });`);
    const stat0 = (stats0.versions || []).find(v => v.id === V) || {};
    ok(stat0.taskCount === 3 && stat0.doneCount === 0, "版本统计汇总 3 个工作项（" + stat0.taskCount + "）");
    const opts = await api(`return await API.get("/api/versions/task-options", { reqId: ${JSON.stringify(OWNER)}, projectIds: ${JSON.stringify([OWNER, COVERED])} });`);
    ok((opts || []).some(t => t.id === T1) && (opts || []).some(t => t.id === T2), "版本范围候选同时含两个项目的工作项");

    /* ---------- 5. 调整范围：S5 未覆盖时不能绑定；加入后可绑定，再收回 ---------- */
    const t3 = await api(`return await API.post("/api/tasks", {
      title: "E2E 工作项C ${suffix}", reqId: ${JSON.stringify(EXTRA)},
      itemType: "task", priority: "P3", estimateMinutes: 60, boardColumn: "backlog",
      ownerUserId: ${JSON.stringify(me.id)} });`);
    T3 = t3.id; ids.tasks.push(T3);
    await expectError(h, () => api(`return await API.put("/api/tasks/" + ${JSON.stringify(T3)} + "", {
      title: "E2E 工作项C ${suffix}", reqId: ${JSON.stringify(EXTRA)}, versionIds: [${JSON.stringify(V)}] });`),
      400, "未覆盖项目的工作项不能直接挂入集级版本");

    const vNow = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)});`);
    const upd1 = await api(`return await API.put("/api/versions/" + ${JSON.stringify(V)} + "", {
      reqId: ${JSON.stringify(OWNER)}, name: ${JSON.stringify(NAME_VERSION)}, status: ${JSON.stringify(vNow.status)},
      startDate: ${JSON.stringify(day(0))}, targetDate: ${JSON.stringify(day(14))},
      revision: ${Number(vNow.revision) || 0},
      projectIds: ${JSON.stringify([OWNER, COVERED, EXTRA])},
      taskIds: ${JSON.stringify([T1, T2, BUG, T3])},
      taskChangeReason: "E2E 调整范围：加入 S5 工作项" });`);
    const upd1Detail = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)});`);
    ok((upd1Detail.coverageProjects || []).map(p => p.projectId).sort().join(",") === [OWNER, COVERED, EXTRA].sort().join(","),
      "调整覆盖后包含 S5（" + (upd1Detail.coverageProjects || []).map(p => p.projectId).join(",") + "）");
    const s5list = await api(`return await API.get("/api/versions", { reqId: ${JSON.stringify(EXTRA)}, includeCovering: 1 });`);
    ok((s5list || []).some(v => v.id === V), "S5 覆盖后能在自己的版本列表读到集级版本");
    const stats1 = await api(`return await API.get("/api/versions/stats", { reqId: ${JSON.stringify(OWNER)}, includeCovering: 1 });`);
    ok(((stats1.versions || []).find(v => v.id === V) || {}).taskCount === 4, "加入 S5 工作项后统计为 4 项");

    const upd2 = await api(`return await API.put("/api/versions/" + ${JSON.stringify(V)} + "", {
      reqId: ${JSON.stringify(OWNER)}, name: ${JSON.stringify(NAME_VERSION)}, status: ${JSON.stringify(upd1.status)},
      startDate: ${JSON.stringify(day(0))}, targetDate: ${JSON.stringify(day(14))},
      revision: ${Number(upd1.revision) || 0},
      projectIds: ${JSON.stringify([OWNER, COVERED])},
      taskIds: ${JSON.stringify([T1, T2, BUG])},
      taskChangeReason: "E2E 收回 S5：本批不参与" });`);
    const upd2Detail = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)});`);
    ok((upd2Detail.coverageProjects || []).map(p => p.projectId).sort().join(",") === [OWNER, COVERED].sort().join(","),
      "收回范围后覆盖恢复 S1+S3");
    const s5list2 = await api(`return await API.get("/api/versions", { reqId: ${JSON.stringify(EXTRA)}, includeCovering: 1 });`);
    ok(!(s5list2 || []).some(v => v.id === V), "S5 收回后不再看到该集级版本");
    const stats2 = await api(`return await API.get("/api/versions/stats", { reqId: ${JSON.stringify(OWNER)}, includeCovering: 1 });`);
    ok(((stats2.versions || []).find(v => v.id === V) || {}).taskCount === 3, "收回后统计回到 3 项");

    /* ---------- 6. 用例 / 测试计划 / 执行 ---------- */
    const c = await api(`return await API.post("/api/test-cases", {
      reqId: ${JSON.stringify(OWNER)}, demandId: ${JSON.stringify(D)}, title: "E2E 用例 ${suffix}",
      priority: "P1", caseType: "functional", stage: "regress",
      precondition: "已登录，版本已创建",
      steps: [{ action: "打开集级版本详情", expected: "显示覆盖项目与工作项" },
              { action: "记录部分发布", expected: "只统计已发布项目" }],
      taskIds: [${JSON.stringify(T1)}] });`);
    C = c.id; ids.case = C;
    const cList = await api(`return await API.get("/api/test-cases", { reqId: ${JSON.stringify(OWNER)}, q: ${JSON.stringify(suffix)}, limit: 50 });`);
    const cRow = ((cList && cList.items) || []).find(x => x.id === C) || {};
    ok(cRow.id === C && (cRow.tasks || []).some(t => t.taskId === T1), "用例创建并关联工作项");
    ok((c.tasks || []).some(t => t.taskId === T1), "用例创建响应直接带工作项关联（无需二次 GET）");
    const p = await api(`return await API.post("/api/test-plans", {
      reqId: ${JSON.stringify(OWNER)}, name: "E2E 测试计划 ${suffix}", versionId: ${JSON.stringify(V)},
      plannedStart: ${JSON.stringify(day(0))}, plannedEnd: ${JSON.stringify(day(7))}, status: "draft",
      note: "E2E 链路" });`);
    P = p.id; ids.plan = P;
    ok(p.versionId === V, "测试计划关联集级版本");
    const added = await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(P)} + "/cases",
      { caseIds: [${JSON.stringify(C)}], required: true });`);
    ok(added === 1, "用例加入计划并标记发布必测");
    await api(`return await API.put("/api/test-plans/" + ${JSON.stringify(P)} + "/status?status=running");`);
    const run = await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(P)} + "/runs",
      { caseIds: [${JSON.stringify(C)}], status: "passed", environment: "测试环境", note: "E2E 执行",
        requestKey: "e2e-run-${suffix}" });`);
    ok(JSON.stringify(run).indexOf("passed") >= 0, "计划内用例执行通过");
    const planCases = await api(`return await API.get("/api/test-plans/" + ${JSON.stringify(P)} + "/cases");`);
    const rows = Array.isArray(planCases) ? planCases : (planCases.items || planCases.rows || []);
    ok(rows.some(r => r.caseId === C && r.result === "passed"), "计划用例列表显示执行结果 passed");
    const caseVersions = await api(`return await API.get("/api/test-cases/" + ${JSON.stringify(C)} + "/versions");`);
    ok((caseVersions || []).some(v => v.versionId === V), "用例反查到集级版本（覆盖版本 chip）");
    const testOv = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/test-overview");`);
    ok((testOv.plans || []).some(x => x.id === P), "版本测试概览包含该计划");
    ok((testOv.projects || []).length === 2, "测试编排按 2 个覆盖项目汇总");

    /* ---------- 7. 完成两个交付工作项（缺陷保留为未完成，观察版本风险） ---------- */
    await api(`return await API.put("/api/tasks/" + ${JSON.stringify(T1)} + "", {
      title: "E2E 工作项A ${suffix}", reqId: ${JSON.stringify(OWNER)}, boardColumn: "done",
      progress: 100, priority: "P1", ownerUserId: ${JSON.stringify(me.id)}, estimateMinutes: 120 });`);
    await api(`return await API.put("/api/tasks/" + ${JSON.stringify(T2)} + "", {
      title: "E2E 工作项B ${suffix}", reqId: ${JSON.stringify(COVERED)}, boardColumn: "done",
      progress: 100, priority: "P2", ownerUserId: ${JSON.stringify(me.id)}, estimateMinutes: 240 });`);
    const statsDone = await api(`return await API.get("/api/versions/stats", { reqId: ${JSON.stringify(OWNER)}, includeCovering: 1 });`);
    const statDone = (statsDone.versions || []).find(v => v.id === V) || {};
    ok(statDone.taskCount === 3 && statDone.doneCount === 2, "完成后统计 2/3 已完成");

    /* ---------- 8. 发布计划 + 发布检查 ---------- */
    const rp = await api(`return await API.post("/api/versions/" + ${JSON.stringify(V)} + "/release-plans", {
      name: "E2E 发布计划 ${suffix}", versionIds: [${JSON.stringify(V)}],
      plannedTaskIds: [${JSON.stringify(T1)}, ${JSON.stringify(T2)}],
      environment: "production", targetKeys: ["hourglass-web"], coverage: "full",
      status: "ready", plannedAt: ${JSON.stringify(at(2, "10"))},
      ownerUserId: ${JSON.stringify(me.id)}, notes: "E2E 计划", risks: "S3 视联调结果决定是否同批" });`);
    RP = rp.id; ids.releasePlan = RP;
    ok(rp.status === "ready" && rp.ownerUserId === me.id, "发布计划保存为就绪");
    const rpList = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/release-plans");`);
    ok((rpList || []).some(x => x.id === RP), "版本发布计划列表包含计划");
    const check = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/release-check?planId=" + ${JSON.stringify(RP)});`);
    ok(check.verdict !== "block", "发布检查无阻断（" + check.verdict + "；必测通过 " + (check.requiredPassed || 0) + "/" + (check.requiredTotal || 0) + "）");

    /* ---------- 9. 部分发布：只发 S1 的 T1 ---------- */
    const occurredAt = offsetIso();
    const preview = await api(`return await API.post("/api/versions/" + ${JSON.stringify(V)} + "/release-preview", {
      planId: ${JSON.stringify(RP)}, occurredAt: ${JSON.stringify(occurredAt)},
      environment: "production", targetKeys: ["hourglass-web"], coverage: "partial",
      operation: "deploy", actualTaskIds: [${JSON.stringify(T1)}],
      executorUserId: ${JSON.stringify(me.id)}, releaseProjectIds: [${JSON.stringify(OWNER)}],
      deviationReason: "E2E 部分发布：S3 延后一批" });`);
    ok(preview.partialRelease === true && (preview.releaseProjectIds || []).join(",") === OWNER,
      "预览识别为部分发布（仅 S1）");
    ok(preview.requiresDeviationReason === true, "部分发布要求填写偏差原因");
    const rel = await api(`return await API.post("/api/versions/" + ${JSON.stringify(V)} + "/release", {
      planId: ${JSON.stringify(RP)}, occurredAt: ${JSON.stringify(occurredAt)},
      environment: "production", targetKeys: ["hourglass-web"], coverage: "partial",
      operation: "deploy", actualTaskIds: [${JSON.stringify(T1)}],
      executorUserId: ${JSON.stringify(me.id)}, releaseProjectIds: [${JSON.stringify(OWNER)}],
      deviationReason: "E2E 部分发布：S3 延后一批", result: "success", notes: "E2E 生产发布",
      planRevision: ${Number(rp.revision) || 0}, scopeToken: ${JSON.stringify(preview.scopeToken)},
      idempotencyKey: "e2e-rel-${suffix}" });`);
    ids.releases.push(rel.id);
    ok(rel.result === "success" && (rel.releaseProjectIds || []).join(",") === OWNER,
      "发布记录只标记实际发布项目 S1（" + (rel.releaseProjectIds || []).join(",") + "）");
    const relItems = rel.items || [];
    ok(relItems.some(i => i.taskId === T1 && i.disposition === "published") &&
      relItems.some(i => i.taskId === T2 && i.disposition !== "published"),
      "发布条目：T1 已发布，T2 未发布留痕");
    const vRel = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)});`);
    ok(vRel.status === "released", "生产成功发布后版本收口为已发布（" + vRel.status + "）");
    const statRel = ((await api(`return await API.get("/api/versions/stats", { reqId: ${JSON.stringify(OWNER)}, includeCovering: 1 });`)).versions || [])
      .find(v => v.id === V) || {};
    ok(statRel.contentLocked === true && statRel.publishedTaskCount === 1,
      "版本统计标记内容只读，已发布 1 项（" + statRel.publishedTaskCount + "）");
    const note = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/release-note");`);
    ok(note.evidenceKind === "release_snapshot" && (note.tasks || []).map(t => t.id).join(",") === T1,
      "发布说明取发布快照，只含实际发布工作项");
    const records = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/release-records");`);
    ok((records || []).length === 1 && (records[0].releaseProjectIds || []).join(",") === OWNER,
      "发布记录列表返回 1 条且归属 S1");

    const dnote = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/delivery-note");`);
    const scope = dnote.scope || [];
    const rowT1 = scope.find(r => r.id === T1) || {};
    const rowT2 = scope.find(r => r.id === T2) || {};
    ok(rowT1.state === "released", "交付说明把 T1 标为已发布");
    ok(rowT2.state === "pending" && /未纳入本次发布/.test(rowT2.reason || ""),
      "交付说明把未发布的 T2 标为待安排并写明原因");
    const projS1 = (dnote.projects || []).find(p => p.id === OWNER) || {};
    const projS3 = (dnote.projects || []).find(p => p.id === COVERED) || {};
    ok(projS1.releasedCount >= 1 && projS3.releasedCount === 0,
      "交付说明按项目区分：S1 有已发布、S3 无已发布（" + (projS1.releasedCount || 0) + "/" + (projS3.releasedCount || 0) + "）");
    ok((dnote.demands || []).some(d => d.id === D) || JSON.stringify(dnote).indexOf("E2E 集级需求 " + suffix) >= 0,
      "交付说明包含需求信息");

    /* ---------- 10. 发布后调整版本应被拒绝 ---------- */
    const vLocked = await api(`return await API.get("/api/versions/" + ${JSON.stringify(V)});`);
    const lockErr = await expectError(h, () => api(`return await API.put("/api/versions/" + ${JSON.stringify(V)} + "", {
      reqId: ${JSON.stringify(OWNER)}, name: ${JSON.stringify(NAME_VERSION)}, status: "released",
      startDate: ${JSON.stringify(day(0))}, targetDate: ${JSON.stringify(day(20))},
      revision: ${Number(vLocked.revision) || 0} });`), 400, "已发布版本不能再编辑");
    ok(/已发布的版本不能编辑/.test(String((lockErr && lockErr.message) || "")),
      "发布后编辑返回只读原因而非「版本状态不合法」");

    /* ---------- 11. 管理端页面走查 ---------- */
    adminBadBefore = h.bad.length;
    await h.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(V) + "&reqId=" + OWNER + "&tab=home" });
    await h.waitFor(`document.body.dataset.view === "version" && !!document.querySelector("#versionBody")`, "版本详情页", 30000);
    await h.waitFor(`(() => { const b = document.getElementById("versionBody"); return b && b.innerText.indexOf(${JSON.stringify(NAME_VERSION)}) >= 0; })()`, "版本详情渲染版本名");
    const vHome = await h.evaluate(`(() => {
      const b = document.getElementById("versionBody");
      return { text: b.innerText };
    })()`);
    ok(/已发布/.test(vHome.text), "版本详情页显示已发布状态");
    await h.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(V) + "&reqId=" + OWNER + "&tab=scope" });
    await h.waitFor(`document.body.dataset.view === "version" && !!document.querySelector("#versionBody")`, "版本工作项页签", 30000);
    const vScope = await h.waitFor(`(() => { const t = document.getElementById("versionBody").innerText;
      return /E2E 工作项A ${suffix}/.test(t) ? t : ""; })()`, "版本工作项内容", 20000);
    ok(/E2E 工作项A/.test(vScope) && /E2E 缺陷/.test(vScope), "版本工作项页签展示本版工作项与缺陷");
    await h.shot("02-version-scope-1440.png");

    await h.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(V) + "&reqId=" + OWNER + "&tab=test" });
    await h.waitFor(`document.body.dataset.view === "version" && !!document.querySelector("#versionBody .vd-test-scope")`, "版本测试页签", 30000);
    const vTest = await h.evaluate(`(() => {
      const b = document.getElementById("versionBody");
      const scope = b.querySelector(".vd-test-scope");
      return { text: b.innerText,
        ths: scope ? [...scope.querySelectorAll("thead th")].map(t => t.innerText.trim()) : [],
        plans: [...b.querySelectorAll(".vd-test-plan")].map(x => x.innerText.replace(/\\s+/g, " ").trim()) };
    })()`);
    ok(vTest.plans.some(t => t.indexOf("E2E 测试计划 " + suffix) >= 0), "测试页签显示关联测试计划");
    ok(vTest.ths[0] === "项目", "测试编排按项目列示覆盖范围（" + vTest.ths.join("/") + "）");
    ok(/已完成/.test(vTest.text) && !/已测完/.test(vTest.text), "测试页签用「已完成」表述工作项状态，不冒充用例通过数");
    await h.shot("03-version-test-1440.png");

    await h.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(V) + "&reqId=" + OWNER + "&tab=releases" });
    await h.waitFor(`document.body.dataset.view === "version" && !!document.querySelector("#versionBody")`, "版本发布页签", 30000);
    const vRelUi = await h.waitFor(`(() => {
      const b = document.getElementById("versionBody");
      return /E2E 生产发布|hourglass-web|部分发布|生产/.test(b.innerText) ? b.innerText : "";
    })()`, "发布页签记录", 15000);
    ok(/hourglass-web/.test(vRelUi) || /生产/.test(vRelUi), "发布页签展示发布记录");
    const localStamp = (() => { const d = new Date(occurredAt); const p = n => String(n).padStart(2, "0");
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); })();
    ok(vRelUi.indexOf(localStamp.slice(5)) >= 0, "发布页按本地时区显示实际发生时间（" + localStamp + "）");
    await h.shot("04-version-releases-1440.png");

    await h.call("Page.navigate", { url: BASE + "/#/delivery?versionId=" + encodeURIComponent(V) });
    await h.waitFor(`document.body.dataset.view === "delivery"`, "交付报告页", 30000);
    const dl = await h.waitFor(`(() => {
      const t = document.body.innerText;
      return /E2E 集级需求 ${suffix}/.test(t) && /E2E 工作项A ${suffix}/.test(t) ? t : "";
    })()`, "交付报告内容", 30000);
    await h.shot("05-delivery-1440.png");
    ok(dl.indexOf("E2E 工作项B " + suffix) >= 0, "交付报告同时列出未发布的 T2 并标注状态");
    ok(/未纳入本次发布/.test(dl), "交付报告写明 T2 未纳入本次发布");
    ok(dl.indexOf(localStamp) >= 0, "交付文档与发布页同一时区口径（" + localStamp + "）");

    await h.call("Page.navigate", { url: BASE + "/#/demands" });
    await h.waitFor(`document.body.dataset.view === "demands"`, "需求池页", 30000);
    const demandsText = await h.waitFor(`(() => {
      const t = document.body.innerText;
      return /E2E 集级需求 ${suffix}/.test(t) ? t : "";
    })()`, "需求行", 20000);
    ok(demandsText.indexOf(NAME_VERSION) >= 0, "需求池行显示目标集级版本");
    await h.shot("06-demands-1440.png");

    await h.call("Page.navigate", { url: BASE + "/#/set-versions?set=" + SET_ID });
    await h.waitFor(`document.body.dataset.view === "set-versions" && document.querySelectorAll("#setVersionsBody .sv-tbl tbody tr.data").length > 0`, "项目集版本页", 30000);
    const setRow = await h.evaluate(`(() => {
      const b = document.getElementById("setVersionsBody");
      const row = [...b.querySelectorAll(".sv-tbl tbody tr[data-sv-row]")].find(r => r.innerText.indexOf(${JSON.stringify(NAME_VERSION)}) >= 0);
      return row ? { text: row.innerText.replace(/\\s+/g, " ").trim(), rows: b.querySelectorAll(".sv-tbl tbody tr.data").length } : null;
    })()`);
    ok(!!setRow, "项目集版本页列出新建版本");
    ok(/已发布/.test(setRow.text), "项目集版本行状态为已发布");
    ok(/部分发布/.test(setRow.text) && /待补发 1 个/.test(setRow.text), "项目集版本行标明部分发布与待补发项目");
    const svPending = await h.evaluate(`(() => {
      const el = document.querySelector('#setVersionsBody [data-sv-kpi="pending"]');
      return el ? el.innerText.replace(/\\s+/g, " ") : "";
    })()`);
    const svPendingNum = Number((svPending.match(/\d+/) || ["0"])[0]);
    ok(svPendingNum >= 1, "集版本「待完成工作项」计入部分发布待补发，不再归零（" + svPending.trim() + "）");
    await h.shot("07-set-versions-1440.png");

    const badAdmin = h.bad.slice(adminBadBefore);
    ok(badAdmin.length === 0, "管理端页面无 4xx/5xx 接口" + (badAdmin.length ? "：" + badAdmin[0] : ""));

    /* ---------- 12. 受限成员（只看得到 S1） ---------- */
    h.close(); h = null;
    hLimited = await openBrowser("limited");
    const apiL = apiOf(hLimited);
    await loginAs(hLimited, LIMITED_USER, LIMITED_PASS);
    await sleep(800); await dismissTour(hLimited); await sleep(400);

    const lV = await apiL(`return await API.get("/api/versions/" + ${JSON.stringify(V)});`);
    ok(lV.id === V, "受限成员能打开集级版本详情（任一覆盖项目可见）");
    ok((lV.coverageProjects || []).map(p => p.projectId).join(",") === OWNER,
      "受限成员详情只返回可见覆盖项目（" + (lV.coverageProjects || []).map(p => p.projectId).join(",") + "）");
    ok(lV.releaseScopeVisible === false, "受限成员发布范围可见标记为 false");
    const lStats = await apiL(`return await API.get("/api/versions/stats", { reqId: ${JSON.stringify(OWNER)}, includeCovering: 1 });`);
    const lStat = (lStats.versions || []).find(v => v.id === V) || {};
    ok(lStat.taskCount === 2, "受限成员统计只汇总可见项目工作项（" + lStat.taskCount + "，S3 的 T2 不计）");
    const lOpts = await apiL(`return await API.get("/api/versions/task-options", { reqId: ${JSON.stringify(OWNER)}, projectIds: ${JSON.stringify([OWNER, COVERED])} });`);
    ok((lOpts || []).some(t => t.id === T1) && !(lOpts || []).some(t => t.id === T2),
      "受限成员版本范围候选不含不可见项目工作项");
    await expectError(hLimited, () => apiL(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/release-note");`),
      404, "受限成员读发布说明被拒");
    await expectError(hLimited, () => apiL(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/delivery-note");`),
      404, "受限成员读交付说明被拒");
    await expectError(hLimited, () => apiL(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/release-records");`),
      404, "受限成员读发布记录被拒");
    const lPlansErr = await expectError(hLimited, () => apiL(`return await API.get("/api/versions/" + ${JSON.stringify(V)} + "/release-plans");`),
      404, "受限成员读发布计划被拒（整版本口径）");
    console.log("    受限成员发布计划报错文案：" + (lPlansErr && lPlansErr.message));
    ok(String((lPlansErr && lPlansErr.message) || "").indexOf("仅对可见全部覆盖项目的成员开放") >= 0
      && String((lPlansErr && lPlansErr.message) || "").indexOf(COVERED) < 0,
      "受限成员权限报错不回显隐藏项目 ID，只说明范围要求");

    /* 上面 4 次受控接口是脚本主动验证权限；页面本身不应再重复发起 */
    const scopeBadAfterApi = hLimited.bad.length;

    await hLimited.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(V) + "&reqId=" + OWNER + "&tab=scope" });
    await hLimited.waitFor(`document.body.dataset.view === "version" && !!document.querySelector("#versionBody")`, "受限成员版本详情", 30000);
    await hLimited.waitFor(`(() => { const b = document.getElementById("versionBody"); return b && /E2E 工作项A/.test(b.innerText); })()`, "受限成员版本内容", 20000);
    const lHome = await hLimited.evaluate(`document.getElementById("versionBody").innerText`);
    ok(lHome.indexOf("E2E 工作项A") >= 0, "受限成员页面能看到可见项目的工作项");
    ok(lHome.indexOf("E2E 工作项B") < 0, "受限成员页面不出现不可见项目的 T2");
    await dismissTour(hLimited); await sleep(300);
    await hLimited.shot("08-limited-version-scope-1440.png");

    await hLimited.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(V) + "&reqId=" + OWNER + "&tab=releases" });
    await hLimited.waitFor(`document.body.dataset.view === "version" && !!document.getElementById("versionBody")`, "受限成员发布页签", 30000);
    await hLimited.waitFor(`document.getElementById("versionBody").innerText.indexOf("发布与交付信息不可见") >= 0`, "发布页权限引导态", 15000);
    const lRelText = await hLimited.evaluate(`document.getElementById("versionBody").innerText`);
    console.log("    受限成员发布页签文案片段：" + String(lRelText).replace(/\s+/g, " ").slice(0, 220));
    ok(/发布与交付信息不可见/.test(lRelText), "受限成员发布页显示权限引导态而非裸错误");
    ok(lRelText.indexOf(COVERED) < 0, "受限成员发布页不泄露隐藏项目 ID");
    const relTabBadge = await hLimited.evaluate(`(() => {
      const b = document.querySelector('[data-vd-tab="releases"]'), n = b && b.querySelector("b");
      return n ? n.textContent.trim() : "";
    })()`);
    ok(!relTabBadge, "受限成员发布页签不显示 0 角标（" + relTabBadge + "）");
    await dismissTour(hLimited); await sleep(300);
    await hLimited.shot("09-limited-version-releases-1440.png");

    await hLimited.call("Page.navigate", { url: BASE + "/#/delivery?versionId=" + encodeURIComponent(V) });
    await hLimited.waitFor(`document.body.dataset.view === "delivery"`, "受限成员交付报告", 30000);
    await hLimited.waitFor(`document.body.innerText.indexOf("交付报告不可见") >= 0`, "交付页权限引导态", 15000);
    const lDelivery = await hLimited.evaluate(`document.body.innerText.replace(/\\s+/g, " ").slice(0, 400)`);
    console.log("    受限成员交付报告文案片段：" + lDelivery.slice(0, 260));
    ok(!/E2E 工作项B/.test(lDelivery), "受限成员交付页不显示不可见项目内容");
    ok(/交付报告不可见/.test(lDelivery) && !/加载失败/.test(lDelivery), "受限成员交付页显示权限引导态而非整页加载失败");
    ok(lDelivery.indexOf(COVERED) < 0, "受限成员交付页不泄露隐藏项目 ID");
    await dismissTour(hLimited); await sleep(300);
    await hLimited.shot("10-limited-delivery-1440.png");

    const lBad = hLimited.bad.slice(scopeBadAfterApi).filter(u => !/release-note|delivery-note|release-records|release-plans|release-history|release-check/.test(u));
    const lScopeCalls = hLimited.bad.slice(scopeBadAfterApi).filter(u => /release-note|delivery-note|release-records|release-plans|release-history|release-check/.test(u));
    console.log("    受限成员页面 4xx 接口（页面发起）：" + (hLimited.bad.length > scopeBadAfterApi ? hLimited.bad.slice(scopeBadAfterApi).join(" | ") : "无"));
    ok(lScopeCalls.length === 0, "受限成员页面不再重复请求发布/交付受控接口（" + lScopeCalls.length + " 次）");
    ok(lBad.length === 0, "受限成员页面除受控接口外无 4xx/5xx");
    ok(hLimited.errors.length === 0, "受限成员页面无 JS 异常" + (hLimited.errors.length ? "：" + hLimited.errors[0] : ""));

    console.log("\n  数据留痕：version=" + V + " demand=" + D + " case=" + C + " plan=" + P + " releasePlan=" + RP);
  } finally {
    try { await cleanup(ids); } catch (e) { console.log("  WARN 清理失败：" + e.message); }
    try { if (h) h.close(); } catch (e) { /* noop */ }
    try { if (hLimited) hLimited.close(); } catch (e) { /* noop */ }
  }
  console.log("完成：" + passed + " 项断言，截图在 " + SHOTS);
}

function q(id) { return "'" + String(id).replace(/'/g, "''") + "'"; }

async function cleanup(ids) {
  const V = ids.version, D = ids.demand, C = ids.case, P = ids.plan, RP = ids.releasePlan;
  const tasks = (ids.tasks || []).map(q).join(",") || "''";
  const all = [V, D, C, P, RP].filter(Boolean).map(q).concat((ids.tasks || []).map(q)).join(",") || "''";
  const stmts = [];
  if (RP) {
    stmts.push(
      `DELETE FROM version_release_plan_push_recipient WHERE push_id IN (SELECT id FROM version_release_plan_push WHERE plan_id=${q(RP)});`,
      `DELETE FROM version_release_plan_push WHERE plan_id=${q(RP)};`,
      `DELETE FROM version_release_plan_task_check WHERE plan_id=${q(RP)};`,
      `DELETE FROM version_release_plan_task WHERE plan_id=${q(RP)};`,
      `DELETE FROM version_release_plan_milestone WHERE plan_id=${q(RP)};`,
      `DELETE FROM version_release_plan_watch WHERE plan_id=${q(RP)};`,
      `DELETE FROM version_release_plan_version WHERE plan_id=${q(RP)};`,
      `DELETE FROM release_plan_share WHERE plan_id=${q(RP)};`);
  }
  if (V) {
    stmts.push(
      `DELETE FROM version_release_item WHERE release_id IN (SELECT id FROM version_release WHERE version_id=${q(V)});`,
      `DELETE FROM version_release_project WHERE release_id IN (SELECT id FROM version_release WHERE version_id=${q(V)});`,
      `DELETE FROM version_release WHERE version_id=${q(V)};`,
      `DELETE FROM version_release_plan WHERE version_id=${q(V)};`);
  }
  if (P) {
    stmts.push(
      `DELETE FROM test_plan_batch_run_item WHERE run_id IN (SELECT id FROM test_plan_batch_run WHERE plan_id=${q(P)});`,
      `DELETE FROM test_plan_batch_run WHERE plan_id=${q(P)};`,
      `DELETE FROM test_plan_case WHERE plan_id=${q(P)};`,
      `DELETE FROM test_plan WHERE id=${q(P)};`);
  }
  if (C) {
    stmts.push(
      `DELETE FROM test_case_run WHERE case_id=${q(C)};`,
      `DELETE FROM test_case_task WHERE case_id=${q(C)};`,
      `DELETE FROM case_comment WHERE case_id=${q(C)};`,
      `DELETE FROM test_case WHERE id=${q(C)};`);
  }
  stmts.push(`DELETE FROM test_case_task WHERE task_id IN (${tasks});`);
  stmts.push(
    `DELETE FROM task_dependency WHERE from_task_id IN (${tasks}) OR to_task_id IN (${tasks});`,
    `DELETE FROM task_watch WHERE task_id IN (${tasks});`,
    `DELETE FROM task_comment WHERE task_id IN (${tasks});`,
    `DELETE FROM task_tag WHERE task_id IN (${tasks});`,
    `DELETE FROM subtask WHERE task_id IN (${tasks});`,
    `DELETE FROM task_baseline WHERE task_id IN (${tasks});`,
    `DELETE FROM task_completion_record WHERE task_id IN (${tasks});`,
    `DELETE FROM task_publication_judgement WHERE task_id IN (${tasks});`,
    `DELETE FROM project_milestone_task WHERE task_id IN (${tasks});`,
    `DELETE FROM task_log WHERE task_id IN (${tasks});`,
    `DELETE FROM app_notification WHERE ref_task_id IN (${tasks}) OR ref_id IN (${all}) OR title LIKE '%${suffix}%';`,
    `DELETE FROM work_activity WHERE entity_id IN (${all});`,
    `DELETE FROM audit_log WHERE target_id IN (${all}) OR detail LIKE '%${suffix}%';`,
    `DELETE FROM task WHERE id IN (${tasks});`);
  if (D) {
    stmts.push(
      `DELETE FROM demand_log WHERE demand_id=${q(D)};`,
      `DELETE FROM demand_watch WHERE demand_id=${q(D)};`,
      `DELETE FROM demand_comment WHERE demand_id=${q(D)};`,
      `DELETE FROM demand_delivery_judgement WHERE demand_id=${q(D)};`,
      `DELETE FROM demand_doc_link WHERE demand_id=${q(D)};`,
      `DELETE FROM demand WHERE id=${q(D)};`);
  }
  if (V) {
    stmts.push(
      `DELETE FROM version_test_submission_recipient WHERE submission_id IN (SELECT id FROM version_test_submission WHERE version_id=${q(V)});`,
      `DELETE FROM version_test_submission WHERE version_id=${q(V)};`,
      `DELETE FROM version_log WHERE version_id=${q(V)};`,
      `DELETE FROM version_member WHERE version_id=${q(V)};`,
      `DELETE FROM version_commitment_task WHERE version_id=${q(V)};`,
      `DELETE FROM version_task WHERE version_id=${q(V)};`,
      `DELETE FROM version_project WHERE version_id=${q(V)};`,
      `DELETE FROM project_version WHERE id=${q(V)};`);
  }
  sql("START TRANSACTION;" + stmts.join("") + "COMMIT;");
  console.log("  已清理本次走查数据" + (V ? "（版本 " + V + "）" : "") + "。");
}

main().catch(e => { console.error("FAIL " + (e && e.stack || e)); process.exit(1); });