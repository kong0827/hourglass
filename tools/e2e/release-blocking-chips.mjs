/* 阻断缺陷内联 chip + 页签滚动提示 + 悬浮条关闭 E2E（批 D：P2-4 / P3-2 / P3-3）。
   造数：复用「E2E 集级验证 v9.9」（宿主直播电商中台、覆盖同项目集 3 项目），幂等可重跑。
   release-check 全部走 stub（不依赖真实缺陷数据），三处面板共用 lib/blocking-defects.js：
     P2-4 版本详情发布准备卡「阻断缺陷」行：内联 5 条 chip（严重度色点+编号+标题+负责人），
          点击经 data-jump-task 全局委托开任务抽屉；余量「查看全部 2 项」复用查看缺陷入口。
     P2-4 发布工作台检查面板（tab=actual）：同样 chip，「查看全部」走 data-release-defects。
     P2-4 计划向导第 4 步就绪检查：chip + 「等 N 项」纯文本（向导无缺陷列表入口）。
     P3-2 390 宽度版本详情页签溢出：右缘渐隐 .is-overflow，滚到末尾自动撤掉。
     P3-3 桌面悬浮条胶囊右上角标直接隐藏 30 天（含 localStorage 记忆）。
   用法：
     E2E_BASE=http://127.0.0.1:8082/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=Smw9zctt2grh4x4j1 \
       node tools/e2e/release-blocking-chips.mjs */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8082/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "Smw9zctt2grh4x4j1";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-bd-chips-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const HOST = process.env.E2E_SV_HOST || "R1dsz3vwfmo7wr2ki2om0";   // 直播电商中台
const COV_A = process.env.E2E_SV_COVA || "R14hvwhq114nsp67tgmm7";  // 订单履约中台
const COV_B = process.env.E2E_SV_COVB || "R5745u5715rg2qt0nq57q";  // 营销活动引擎
const VER_NAME = "E2E 集级验证 v9.9";

/* stub：standard 策略只含阻断/严重（与后端口径一致）。7 条全部 severe → 5 chip + 查看全部 2 项 */
const SEV = [
  ["blocker", "阻断"], ["blocker", "阻断"], ["blocker", "阻断"],
  ["critical", "严重"], ["critical", "严重"], ["critical", "严重"], ["critical", "严重"]
];
const OWNERS = ["张三", "李四", "王五", "待指派", "张三", "李四", "王五"];
const COLS = ["待修复", "待修复", "验证中", "待修复", "待修复", "验证中", "待修复"];
const DEFECTS = SEV.map((s, i) => ({
  id: "DFstub" + (i + 1), projectId: HOST, itemNo: 101 + i,
  title: "E2E 阻断缺陷样例 " + (i + 1) + "（stub，不落库）",
  severity: s[0], severityName: s[1], owner: OWNERS[i], ownerUserId: "",
  boardColumn: "todo", columnName: COLS[i], blocks: true
}));
const CHECK_CARD = {
  policy: "standard", policyName: "标准", verdict: "block",
  caseTotal: 12, casePassed: 8, caseFailed: 2, caseBlocked: 1, caseSkipped: 0, caseUntested: 1,
  requiredTotal: 6, requiredPassed: 5, requiredFailed: 1, requiredUntested: 0,
  workItemsTotal: 4, workItemsCovered: 3, demandsTotal: 3, demandsCovered: 2,
  defectOpen: 7, defectBlocking: 7,
  blockers: ["仍有 7 个阻断/严重缺陷未关闭"],
  reminders: ["需求级覆盖 2/3，仍有需求没有任何用例"],
  requiredFailures: [], requiredUnexecuted: [], caseSets: [],
  blockingDefects: DEFECTS
};
const STUB_TASK = {
  id: "DFstub1", reqId: HOST, title: "E2E 阻断缺陷样例 1（stub，不落库）",
  type: "defect", severity: "blocker", priority: "high", status: "open",
  boardColumn: "todo", owner: "张三", ownerUserId: "", itemNo: 101,
  startDate: null, dueDate: null, description: "E2E stub 缺陷：仅用于验证 chip 点击开抽屉。",
  versionIds: [], deletedAt: null, createdAt: "2026-12-11 09:00:00", updatedAt: "2026-12-11 09:00:00"
};

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}
class Cdp {
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Map();
    this.errors = []; this.bad = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  on(method, fn){ this.handlers.set(method, fn); }
  onMessage(raw){
    let m;
    try{ m = JSON.parse(raw); }catch(e){ return; }
    if(m.id && this.pending.has(m.id)){
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      if(m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      return;
    }
    if(this.handlers.has(m.method)){ try{ this.handlers.get(m.method)(m.params || {}); }catch(e){ /* 事件回调失败不阻塞 */ } }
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

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-bd-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"], { stdio:"ignore" });

  let cdp, call, evaluate, waitFor, shot, passed = 0;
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
    await evaluate(`(() => { try{ localStorage.setItem("sl-tour-v1", "1"); }catch(e){} return true; })()`);
    console.log("  登录 " + USER + " · 空间 " + WS);

    /* 2. 造数：找/建集级验证版本（幂等） */
    const fixture = await api(`
      const HOST = ${JSON.stringify(HOST)}, A = ${JSON.stringify(COV_A)}, B = ${JSON.stringify(COV_B)};
      const NAME = ${JSON.stringify(VER_NAME)};
      const covIds = v => (v.coverageProjects || []).map(c => c.projectId);
      const list = await API.get("/api/versions", { reqId: HOST, includeCovering: 1 });
      let v = (list || []).find(x => x.name === NAME);
      if(!v){
        v = await API.post("/api/versions", { reqId: HOST, name: NAME, status: "planned",
          startDate: null, targetDate: "2027-01-15", description: "E2E 造数：阻断缺陷 chip 验证", projectIds: [HOST, A, B] });
      }else if(covIds(v).length < 2){
        const detail = await API.get("/api/versions/" + encodeURIComponent(v.id), {});
        const cur = detail.coverageProjects ? detail : v;
        v = await API.put("/api/versions/" + encodeURIComponent(v.id), {
          reqId: HOST, name: NAME, status: cur.status || "planned",
          startDate: cur.startDate || null, targetDate: cur.targetDate || "2027-01-15",
          description: cur.description, projectIds: [HOST, A, B], revision: cur.revision });
      }
      return { id: v.id, name: v.name };
    `);
    ok(fixture && fixture.id, "造数版本就绪：" + fixture.name + "（" + fixture.id + "）");
    const FIXVER = fixture.id;

    /* 3. stub：release-check 与 stub 任务（真实数据不依赖；GET 其余放行） */
    await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      if(API.__bdPatched) return true;
      const origGet = API.get.bind(API);
      const CARD = ${JSON.stringify(CHECK_CARD)};
      const TASK = ${JSON.stringify(STUB_TASK)};
      const vPrefix = "/api/versions/" + ${JSON.stringify(FIXVER)} + "/release-check";
      API.get = function(path, params){
        const p = String(path);
        if(p.indexOf(vPrefix) === 0) return Promise.resolve(CARD);
        if(p === "/api/task/DFstub1") return Promise.resolve(TASK);
        return origGet(path, params);
      };
      API.__bdPatched = true;
      return true;
    })()`);

    /* 4. P3-3：桌面悬浮条胶囊直接关闭角标 + 30 天记忆 */
    await waitFor(`!!document.getElementById("desktopEntry")`, "桌面悬浮条入口");
    ok(await evaluate(`!!document.querySelector("#desktopEntry .de-x-badge")`), "胶囊右上角有关闭角标");
    await evaluate(`(() => { document.querySelector("#desktopEntry .de-x-badge").click(); return true; })()`);
    await waitFor(`!document.getElementById("desktopEntry")`, "角标点击后入口移除", 8000);
    ok(await evaluate(`(() => { const v = Number(localStorage.getItem("ds.desktopEntry.hiddenAt") || 0); return v > 0 && Date.now() - v < 86400000; })()`),
      "隐藏写入 localStorage（30 天记忆）");

    /* 5. P2-4：版本详情发布准备卡「阻断缺陷」行内联 chip */
    await call("Page.navigate", { url:BASE + "/#/version?id=" + encodeURIComponent(FIXVER) + "&tab=releases" });
    if(process.env.E2E_BD_DEBUG){
      await sleep(6000);
      const diag = await evaluate(`(async () => {
        const { API } = await import("./js/core/api.js");
        let direct = "未调用";
        try{ const rs = await API.get("/api/versions/" + ${JSON.stringify(FIXVER)} + "/release-check");
          direct = rs && rs.verdict ? "stub命中 verdict=" + rs.verdict : "未命中"; }catch(e){ direct = "err:" + e.message; }
        return { view: document.body.dataset.view, hash: location.hash, patched: !!API.__bdPatched, direct,
          readyPanel: !!document.querySelector(".vd-ready-panel"), bdChips: !!document.querySelector(".bd-chips"),
          tabOn: (document.querySelector(".vd-tab.on") || { textContent:"-" }).textContent.trim() };
      })()`);
      console.log("DIAG " + JSON.stringify(diag, null, 1));
    }
    await waitFor(`document.body.dataset.view === "version" && !!document.querySelector(".vd-ready-panel .bd-chips")`, "发布准备卡阻断缺陷 chips", 30000);
    const card = await evaluate(`(() => {
      const chips = [...document.querySelectorAll(".vd-ready-panel .bd-chip")];
      const row = document.querySelector(".vd-ready-panel .bd-chips").closest(".vd-ready-row");
      const rowTitle = row ? (row.querySelector(".vd-ready-title b") || {}).textContent || "" : "";
      const more = document.querySelector(".vd-ready-panel button.bd-more");
      const first = chips[0] || null;
      return {
        rowTitle, n: chips.length,
        first: first ? { task: first.getAttribute("data-jump-task"), cls: first.className, tip: first.getAttribute("title") || "" } : null,
        more: more ? { text: more.textContent.trim(), act: more.getAttribute("data-vd-defects") != null } : null
      };
    })()`);
    ok(card.rowTitle === "阻断缺陷", "chips 位于「阻断缺陷」行（实际 " + card.rowTitle + "）");
    ok(card.n === 5, "内联前 5 条 chip（实际 " + card.n + "）");
    ok(card.first && card.first.task === "DFstub1" && /is-bad/.test(card.first.cls), "首条 chip 指向 DFstub1 且为阻断色");
    ok(card.first && card.first.tip.indexOf("阻断") >= 0 && card.first.tip.indexOf("张三") >= 0, "chip title 含严重度与负责人");
    ok(card.more && card.more.act && card.more.text === "查看全部 2 项", "余量入口「查看全部 2 项」复用查看缺陷");
    await shot("bd-card-chips.png");
    /* 点击 chip → data-jump-task 全局委托开任务抽屉（stub 任务不落库） */
    await evaluate(`(() => { document.querySelector(".vd-ready-panel .bd-chip").click(); return true; })()`);
    await waitFor(`!!document.querySelector(".drawer-layer.on")`, "点击 chip 打开任务抽屉", 15000);
    await shot("bd-chip-task-drawer.png");
    await evaluate(`(() => {
      const layer = document.querySelector(".drawer-layer.on");
      const btn = layer && (layer.querySelector(".icon-btn[aria-label='关闭']") || layer.querySelector("[data-close]"));
      if(btn){ btn.click(); return true; }
      document.dispatchEvent(new KeyboardEvent("keydown", { key:"Escape", bubbles:true }));
      return true;
    })()`);
    await waitFor(`!document.querySelector(".drawer-layer.on")`, "抽屉已关闭", 8000);

    /* 6. P2-4：发布工作台（tab=actual）检查面板同款 chip */
    await call("Page.navigate", { url:BASE + "/#/release?id=" + encodeURIComponent(FIXVER) + "&reqId=" + encodeURIComponent(HOST) + "&tab=actual" });
    if(process.env.E2E_BD_DEBUG){
      await sleep(6000);
      const diag = await evaluate(`(() => ({
        view: document.body.dataset.view, hash: location.hash,
        host: !!document.querySelector("[data-release-check-host]"),
        section: !!document.querySelector("[data-release-check-host] .release-check"),
        chips: !!document.querySelector("[data-release-check-host] .bd-chips"),
        text: (document.querySelector("[data-release-check-host]") || { textContent:"无宿主" }).textContent.replace(/\\s+/g, " ").slice(0, 400)
      }))()`);
      console.log("DIAG6 " + JSON.stringify(diag, null, 1));
    }
    await waitFor(`document.body.dataset.view === "release" && !!document.querySelector("[data-release-check-host] .bd-chips")`, "工作台检查面板 chips", 30000);
    const wsPanel = await evaluate(`(() => {
      const chips = [...document.querySelectorAll("[data-release-check-host] .bd-chip")];
      const more = document.querySelector("[data-release-check-host] button.bd-more");
      return { n: chips.length,
        more: more ? { text: more.textContent.trim(), act: more.getAttribute("data-release-defects") != null } : null };
    })()`);
    ok(wsPanel.n === 5, "检查面板内联 5 条 chip（实际 " + wsPanel.n + "）");
    ok(wsPanel.more && wsPanel.more.act && wsPanel.more.text === "查看全部 2 项", "面板「查看全部」走 data-release-defects");
    await shot("bd-workspace-check-panel.png");

    /* 7. P2-4：计划向导第 4 步就绪检查 chip + 「等 N 项」 */
    await call("Page.navigate", { url:BASE + "/#/plan-wizard?from=plans&ids=" + encodeURIComponent(FIXVER) });
    await waitFor(`document.body.dataset.view === "plan-wizard" && !!document.getElementById("pwfName")`, "向导第 1 步", 30000);
    await evaluate(`(() => {
      const fire = (el, ev) => el.dispatchEvent(new Event(ev, { bubbles:true }));
      const name = document.getElementById("pwfName");
      name.value = "E2E 阻断缺陷 chip 验证计划";
      fire(name, "input");
      const when = document.getElementById("pwfPlannedAt");
      when.value = "2027-01-16T10:00";
      fire(when, "input");
      document.querySelector("[data-pw-next]").click();
      return true;
    })()`);
    await waitFor(`!!document.querySelector("[data-pw-next]") && !!document.querySelector(".pw-pane") && document.querySelector(".pw-step.is-on").dataset.pwStep === "2"`, "向导第 2 步", 15000);
    await evaluate(`(() => { document.querySelector("[data-pw-next]").click(); return true; })()`);
    await waitFor(`document.querySelector(".pw-step.is-on").dataset.pwStep === "3" && !!document.getElementById("pwfOwner")`, "向导第 3 步", 15000);
    await evaluate(`(() => {
      const sel = document.getElementById("pwfOwner");
      const opt = [...sel.options].find(o => o.value);
      if(!opt) throw new Error("执行人下拉没有可选项");
      sel.value = opt.value;
      sel.dispatchEvent(new Event("change", { bubbles:true }));
      return true;
    })()`);
    await waitFor(`document.querySelector(".pw-step.is-on").dataset.pwStep === "3" && document.getElementById("pwfOwner").value`, "执行人已选", 10000);
    await evaluate(`(() => { document.querySelector("[data-pw-next]").click(); return true; })()`);
    await waitFor(`document.querySelector(".pw-step.is-on").dataset.pwStep === "4"`, "向导第 4 步", 15000);
    if(process.env.E2E_BD_DEBUG){
      await sleep(3000);
      const diag = await evaluate(`(() => ({
        step: document.querySelector(".pw-step.is-on").dataset.pwStep,
        rows: document.querySelectorAll(".pw-check-row").length,
        chips: document.querySelectorAll(".pw-check-row .bd-chips").length,
        ctxHead: (document.querySelector(".pw-check-row .pw-ctx") || { textContent:"无行" }).textContent.replace(/\\s+/g, " ").slice(0, 200)
      }))()`);
      console.log("DIAG7 " + JSON.stringify(diag, null, 1));
    }
    await waitFor(`!!document.querySelector(".pw-check-row .bd-chips")`, "向导第 4 步就绪检查 chips", 20000);
    const wiz = await evaluate(`(() => {
      const chips = [...document.querySelectorAll(".pw-check-row .bd-chip")];
      const tail = document.querySelector(".pw-check-row .bd-more.is-text");
      return { n: chips.length, tail: tail ? tail.textContent.trim() : null };
    })()`);
    ok(wiz.n === 5, "向导检查行内联 5 条 chip（实际 " + wiz.n + "）");
    ok(wiz.tail === "等 2 项", "向导余量为纯文本「等 2 项」");
    await shot("bd-wizard-check-row.png");

    /* 8. P2-4 抽屉点击补充取证在 390 之前完成；P3-2：390 页签溢出渐隐，滚到末尾撤掉 */
    await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:1, mobile:true });
    await call("Page.navigate", { url:BASE + "/#/version?id=" + encodeURIComponent(FIXVER) + "&tab=releases&bd390=1" });
    await waitFor(`document.body.dataset.view === "version" && !!document.querySelector(".vd-tabs")`, "390 版本详情页签", 30000);
    await waitFor(`!!document.querySelector(".vd-tabs.is-overflow")`, "页签溢出渐隐生效", 10000);
    await shot("bd-390-tabs-fade.png");
    await evaluate(`(() => { document.querySelector(".vd-tabs").scrollLeft = 999999; return true; })()`);
    await waitFor(`!document.querySelector(".vd-tabs").classList.contains("is-overflow")`, "滚到末尾渐隐撤掉", 8000);

    /* 9. 控制台与接口干净（stub 任务抽屉内部 404 为已知噪音） */
    const noise = e => /favicon|sw\.js|同步|notify|notification|DFstub/i.test(e || "");
    const errs = cdp.errors.filter(e => !noise(e));
    const bad4xx = cdp.bad.filter(e => !noise(e));
    if(errs.length) throw new Error("控制台错误：\n" + errs.slice(0, 5).join("\n"));
    if(bad4xx.length) throw new Error("接口 4xx/5xx：\n" + bad4xx.slice(0, 5).join("\n"));
    console.log("  PASS 控制台与接口干净");

    console.log("\n全部通过：" + passed + " 项断言");
    console.log("截图目录：" + SHOTS);
  }finally{
    try{ if(cdp) await cdp.send("Browser.close").catch(() => {}); }catch(e){ /* noop */ }
    child.kill();
  }
}

main().then(() => process.exit(0)).catch(e => { console.error("FAIL " + (e.message || e)); process.exit(1); });
