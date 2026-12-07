/* 集级版本 → 测试计划/用例 链路走查：
   P0 范围项目列、按计划项目收窄的「工作项暂无关联用例」、计划卡项目名与带入权限
   P1 提测单卡片的关联计划/用例/执行进度摘要
   P2 测试编排一键补齐计划与用例；用例详情「覆盖版本」派生展示
   会在演示库建一个临时集级版本并在结束时清理（计划、版本绑定、版本本体）。
   用法：
     E2E_BASE=http://127.0.0.1:8097/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
       E2E_SHOT_DIR=/tmp/hourglass-version-chain node tools/e2e/version-chain.mjs */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-version-chain-"));
const MYSQL = process.env.MYSQL_BIN || "/usr/local/mysql/bin/mysql";
const DB = { host:"127.0.0.1", port:process.env.DB_PORT || "3307", user:"hourglass", pass:process.env.DB_PASSWORD || "hourglass123", name:"hourglass" };
/* 覆盖两个项目：S4 有一个已关联用例的工作项 + 一个无关联用例的工作项，S3 有一个无关联用例的工作项 */
const OWNER = "Xkp02S4";
const COVERED = ["Xkp02S4", "Xkp02S3"];
const TASKS = ["Xkt0269", "Xkt0013", "Xkt2006"];
const CASE_WITH_VERSION = "Cmwkh0ofgkis1gx0m";
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}
class Cdp {
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map();
    this.errors = []; this.bad = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let m;
    try{ m = JSON.parse(raw); }catch(e){ return; }
    if(m.id && this.pending.has(m.id)){
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      if(m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      return;
    }
    if(m.method === "Runtime.exceptionThrown")
      this.errors.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
    if(m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
      this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    if(m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.indexOf("/api/") !== -1)
      this.bad.push(m.params.response.status + " " + m.params.response.url);
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}
function sql(query){
  const args = ["-h" + DB.host, "-P" + DB.port, "-u" + DB.user, "-p" + DB.pass, "--default-character-set=utf8mb4", DB.name, "-e", query];
  const r = spawnSync(MYSQL, args, { encoding:"utf8" });
  if(r.error) throw new Error("清理失败，找不到 mysql：" + r.error.message);
  if(r.status !== 0) throw new Error("清理 SQL 失败：" + (r.stderr || "").trim());
}
async function cleanup(versionId, planIds){
  const ids = (planIds || []).map(id => "'" + id + "'").join(",");
  const planRows = ids ? "DELETE FROM test_plan_case WHERE plan_id IN (" + ids + ");" : "";
  const auditTargets = [versionId].concat(planIds || []).map(id => "'" + id + "'").join(",");
  sql(planRows
    + "DELETE FROM test_plan WHERE version_id='" + versionId + "';"
    + "DELETE FROM audit_log WHERE workspace_id='" + WS + "' AND target_id IN (" + auditTargets + ");"
    + "DELETE FROM audit_log WHERE workspace_id='" + WS + "' AND target_id IN (SELECT id FROM version_test_submission WHERE version_id='" + versionId + "');"
    + "DELETE FROM version_test_submission_recipient WHERE submission_id IN (SELECT id FROM version_test_submission WHERE version_id='" + versionId + "');"
    + "DELETE FROM version_test_submission WHERE version_id='" + versionId + "';"
    + "DELETE FROM version_task WHERE workspace_id='" + WS + "' AND version_id='" + versionId + "';"
    + "DELETE FROM version_project WHERE workspace_id='" + WS + "' AND version_id='" + versionId + "';"
    + "DELETE FROM project_version WHERE workspace_id='" + WS + "' AND id='" + versionId + "';");
}

async function main(){
  fs.mkdirSync(SHOTS, { recursive:true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-vc-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"], { stdio:"ignore" });

  let cdp, call, evaluate, waitFor, shot, passed = 0, versionId = "", planIds = [];
  const ok = (cond, msg) => { if(!cond) throw new Error("断言失败：" + msg); passed++; console.log("  PASS " + msg); };

  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }catch(e){ await sleep(100); }
    }
    if(!port) throw new Error("读取 DevToolsActivePort 失败");
    let version;
    for(let i = 0; i < 80 && !version; i++){
      try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) version = await r.json(); }
      catch(e){ await sleep(200); }
    }
    if(!version) throw new Error("Chrome DevTools 未就绪");
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); });
    cdp = new Cdp(ws);
    const target = await cdp.send("Target.createTarget", { url:"about:blank" });
    const sessionId = (await cdp.send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
    for(const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(domain + ".enable", {}, sessionId);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled:true }, sessionId).catch(() => {});
    await cdp.send("Network.setBypassServiceWorker", { bypass:true }, sessionId).catch(() => {});

    call = (m, p) => cdp.send(m, p, sessionId);
    evaluate = async expr => {
      const r = await call("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true });
      if(r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    };
    waitFor = async (expr, label, timeout = 25000) => {
      const end = Date.now() + timeout; let last;
      while(Date.now() < end){
        try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
        await sleep(150);
      }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    };
    shot = async name => {
      await sleep(400);
      const r = await call("Page.captureScreenshot", { format:"png", fromSurface:true });
      fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, "base64"));
      console.log("  SHOT " + name);
    };
    const api = body => evaluate(`(async () => { const { API } = await import("./js/core/api.js"); ${body} })()`);

    await call("Emulation.setDeviceMetricsOverride", { width:1440, height:900, deviceScaleFactor:1, mobile:false });

    /* 1. 登录并固定空间 */
    await call("Page.navigate", { url:BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles:true })); };
      set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && !!document.body.dataset.view", "登录完成");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "应用初始化", 30000);
    await api(`await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select", {}); return true;`);
    console.log("  登录 " + USER + " · 空间 " + WS);

    /* 2. 造一个覆盖两项目的临时版本（S4 有复用主项目，S3 为被覆盖项目） */
    const created = await api(`return await API.post("/api/versions", {
      reqId:${JSON.stringify(OWNER)}, name:"E2E 集级链路 " + Date.now(), status:"planned",
      projectIds:${JSON.stringify(COVERED)}, taskIds:${JSON.stringify(TASKS)} });`);
    versionId = created && created.id;
    ok(!!versionId, "临时集级版本创建成功 " + versionId);

    const ov0 = await api(`return await API.get("/api/versions/" + ${JSON.stringify(versionId)} + "/test-overview");`);
    ok(ov0.projects.length === 2, "编排按覆盖项目汇总（" + ov0.projects.length + " 个项目）");
    ok(ov0.tasks.some(t => t.reqId === "Xkp02S3") && ov0.tasks.some(t => t.reqId === "Xkp02S4"),
      "范围同时包含主项目与被覆盖项目的工作项");
    ok((ov0.plans || []).length === 0, "新版本还没有关联测试计划");

    /* 3. 版本详情「测试」页签 */
    await call("Page.navigate", { url:BASE + "/#/version?id=" + encodeURIComponent(versionId)
      + "&reqId=" + OWNER + "&tab=test" });
    await waitFor("document.body.dataset.view === 'version' && !!document.querySelector('#versionBody .vd-test-scope')", "测试页签", 30000);
    await waitFor("!!document.querySelector('[data-vd-test-orch-create]')", "测试编排卡片");

    const ui0 = await evaluate(`(() => {
      const b = document.getElementById("versionBody");
      const scope = b.querySelector(".vd-test-scope");
      const ths = [...scope.querySelectorAll("thead th")].map(t => t.innerText.trim());
      const rows = [...scope.querySelectorAll("tbody tr")].map(r => (r.children[0] || {}).innerText || "");
      const orch = b.querySelector("[data-vd-test-orch-create]");
      const subCard = [...b.querySelectorAll(".vd-test-side")].find(s => /版本提测单/.test(s.innerText));
      const empty = subCard ? subCard.querySelector(".vd-test-mini-empty") : null;
      return { ths, rows, orchText: orch ? orch.innerText.trim() : "",
        emptySubmission: empty ? empty.innerText : "" };
    })()`);
    ok(ui0.ths[0] === "项目", "多项目版本的范围表第一列是「项目」");
    ok(ui0.rows.some(x => /资金通|流程引擎/.test(x)) && ui0.rows.some(x => /程序化报备|主机托管/.test(x)),
      "范围行标出所属项目（" + ui0.rows.join(" / ") + "）");
    ok(/2 个项目/.test(ui0.orchText), "一键补齐按钮按 2 个项目计数：" + ui0.orchText);
    ok(/还没有提测单/.test(ui0.emptySubmission), "提测卡片在无提测单时给出空态");
    await shot("version-chain-before-1440.png");

    /* 4. 一键补齐：两个项目各建计划，并把版本工作项已关联用例带入 */
    await evaluate(`(() => { document.querySelector("[data-vd-test-orch-create]").click(); return true; })()`);
    await waitFor("document.querySelectorAll('#versionBody .vd-test-plan').length >= 2", "计划卡出现", 30000);
    const ov1 = await api(`return await API.get("/api/versions/" + ${JSON.stringify(versionId)} + "/test-overview");`);
    planIds = (ov1.plans || []).map(p => p.id);
    ok(planIds.length === 2, "一键补齐建出 2 个计划");
    const s4Plan = (ov1.plans || []).find(p => p.reqId === OWNER);
    const s3Plan = (ov1.plans || []).find(p => p.reqId === "Xkp02S3");
    ok(!!s4Plan && !!s3Plan, "计划分别落在两个覆盖项目");
    ok(s4Plan.caseCount === 2, "主项目计划带入了关联用例（" + s4Plan.caseCount + " 条）");
    ok(s3Plan.caseCount === 0, "无关联用例的项目建了空计划");

    /* 发起一轮不发送通知的提测，验证提测单摘要里的计划执行进度 */
    const me = await evaluate(`import("./js/core/state.js").then(({rt}) => rt.currentUser.id)`);
    await api(`return await API.post("/api/versions/" + ${JSON.stringify(versionId)} + "/test-submissions",
      { taskIds:["Xkt0269"], userIds:[${JSON.stringify(me)}], inApp:false, email:false, wecom:false, note:"E2E 链路验证" });`);
    await call("Page.reload", { ignoreCache:true });
    await waitFor("document.body.dataset.view === 'version' && !!document.querySelector('#versionBody .vd-test-slip-plan')", "提测单摘要", 30000);
    const ui1 = await evaluate(`(() => {
      const b = document.getElementById("versionBody");
      const cards = [...b.querySelectorAll(".vd-test-plan")].map(c => ({
        meta: (c.querySelector(".vd-plan-meta") || {}).innerText || "",
        importBtn: !!c.querySelector("[data-vd-test-import]") }));
      return { cards, slip: (b.querySelector(".vd-test-slip-plan") || {}).innerText || "" };
    })()`);
    ok(ui1.cards.length === 2 && ui1.cards.every(c => /项目 /.test(c.meta)),
      "计划卡标出所属项目：" + ui1.cards.map(c => c.meta.split(" · ")[0]).join(" / "));
    ok(/当前版本计划 2 个 · 用例 2 条 · 已执行 0 条（0%）/.test(ui1.slip),
      "提测卡片摘要显示计划/用例/执行进度：" + ui1.slip);
    const orchAfter = await evaluate(`(() => {
      const b = document.getElementById("versionBody");
      const rows = [...b.querySelectorAll(".vd-orch-row")].map(r => r.innerText.replace(/\\s+/g, " ").trim());
      return { hasCreate: !!b.querySelector("[data-vd-test-orch-create]"),
        hasFill: !!b.querySelector("[data-vd-test-orch-fill]"), rows };
    })()`);
    ok(!orchAfter.hasCreate && !orchAfter.hasFill, "没有可带入内容后不再显示补齐/带入入口");
    ok(orchAfter.rows.some(r => /版本内暂无关联用例/.test(r)), "无用例项目在编排行给出说明");
    await shot("version-chain-after-1440.png");

    /* 5. 带入弹窗的「工作项暂无关联用例」按计划所属项目收窄 */
    const preview = await api(`return await API.get("/api/test-plans/" + ${JSON.stringify(s4Plan.id)} + "/version-cases");`);
    const missingTitles = (preview.missingTasks || []).map(t => t.taskTitle);
    ok(missingTitles.some(t => /流程修复工具相关功能开发/.test(t)), "主项目自己的无用例工作项仍被提示");
    ok(!missingTitles.some(t => /基础与数据准备/.test(t)), "被覆盖项目的工作项不串进主项目计划");
    await evaluate(`(() => {
      const btn = document.querySelector('#versionBody [data-vd-test-import="' + ${JSON.stringify(s4Plan.id)} + '"]');
      if(!btn) throw new Error("主项目计划卡没有带入入口");
      btn.click(); return true;
    })()`);
    await waitFor("!!document.querySelector('#dlgVersionCases.open #vcNotes')", "带入用例弹窗", 25000);
    const notes = await evaluate(`document.getElementById("vcNotes").textContent`);
    ok(/工作项暂无关联用例/.test(notes) && /流程修复工具相关功能开发/.test(notes), "弹窗列出主项目缺用例工作项");
    ok(!/基础与数据准备/.test(notes), "弹窗不漏出其他项目的缺用例工作项");
    await shot("version-chain-import-1440.png");
    await evaluate(`(() => { document.getElementById("dlgVersionCasesX").click(); return true; })()`);
    await waitFor("!document.getElementById('dlgVersionCases').classList.contains('open')", "关闭带入弹窗");

    /* 6. 用例详情「覆盖版本」派生展示 */
    const versions = await api(`return await API.get("/api/test-cases/" + ${JSON.stringify(CASE_WITH_VERSION)} + "/versions");`);
    ok(Array.isArray(versions) && versions.some(v => v.versionId === versionId),
      "用例覆盖版本接口反查到临时版本");
    await call("Page.navigate", { url:BASE + "/#/testcases" });
    await waitFor("document.body.dataset.view === 'testcases' && !!document.getElementById('tcDomain')", "用例页", 30000);
    await evaluate(`(async () => {
      const m = await import("./js/views/testcases.js");
      await m.openCaseInProject(${JSON.stringify(OWNER)}, ${JSON.stringify(CASE_WITH_VERSION)});
      return true;
    })()`);
    await waitFor("!!document.querySelector('#caseVersionChips')", "用例详情覆盖版本", 25000);
    const chips = await waitFor(`(() => {
      const el = document.getElementById("caseVersionChips");
      return el && /集级链路/.test(el.innerText) ? el.innerText : "";
    })()`, "覆盖版本 chip", 15000);
    ok(/集级链路/.test(chips), "用例详情显示派生覆盖版本：" + chips);
    await shot("version-chain-case-1440.png");

    ok(cdp.errors.length === 0, "页面无 JS 异常" + (cdp.errors.length ? "：" + cdp.errors[0] : ""));
    ok(cdp.bad.length === 0, "页面无 4xx/5xx 接口" + (cdp.bad.length ? "：" + cdp.bad[0] : ""));
  } finally {
    try{ if(versionId) await cleanup(versionId, planIds); }catch(e){ console.log("  WARN 清理失败：" + e.message); }
    try{ child.kill("SIGKILL"); }catch(e){ /* noop */ }
  }
  console.log("完成：" + passed + " 项断言，截图在 " + SHOTS);
}
main().catch(e => { console.error("FAIL " + e.message); process.exit(1); });
