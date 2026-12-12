/* 集级版本标识与进度 E2E（批 C：P2-5/6/7）。
   造数：在电商事业部空间里找/建「E2E 集级验证 v9.9」——宿主直播电商中台、覆盖同项目集 3 项目，幂等可重跑。
   断言：
     P2-7 阶段页版本模式：切到被覆盖项目也能看到集级版本行 + 「集级 · 覆盖 N 项目」chip，
          行菜单按宿主权限给出「编辑版本」，弹窗归属宿主项目（不再误判只读）。
     P2-6 需求池：plan 需求的目标版本菜单里，集级版本行带同样 chip。
     P2-5 发布计划清单：stub 注入 部分发布 / 全部已发 / 单版本 三行，
          「已发 x/y」badge 只在 多版本 + 部分已发 时出现。
   用法：
     E2E_BASE=http://127.0.0.1:8082/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=Smw9zctt2grh4x4j1 \
       node tools/e2e/version-set-chips.mjs */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8082/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "Smw9zctt2grh4x4j1";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-ver-chips-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 电商事业部固定项目：宿主 + 两个被覆盖项目，同一项目集（覆盖必须同集） */
const HOST = process.env.E2E_SV_HOST || "R1dsz3vwfmo7wr2ki2om0";   // 直播电商中台
const COV_A = process.env.E2E_SV_COVA || "R14hvwhq114nsp67tgmm7";  // 订单履约中台
const COV_B = process.env.E2E_SV_COVB || "R5745u5715rg2qt0nq57q";  // 营销活动引擎
const VER_NAME = "E2E 集级验证 v9.9";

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-vc-"));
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
    /* 版本页首访欢迎卡会盖住行与 chip（吞点击），预置已读标记 */
    await evaluate(`(() => { try{ localStorage.setItem("sl-tour-v1", "1"); }catch(e){} return true; })()`);
    console.log("  登录 " + USER + " · 空间 " + WS);

    /* 2. 造数：找/建覆盖 3 项目的集级版本（幂等；覆盖不足时补齐） */
    const fixture = await api(`
      const HOST = ${JSON.stringify(HOST)}, A = ${JSON.stringify(COV_A)}, B = ${JSON.stringify(COV_B)};
      const NAME = ${JSON.stringify(VER_NAME)};
      const covIds = v => (v.coverageProjects || []).map(c => c.projectId);
      const list = await API.get("/api/versions", { reqId: HOST, includeCovering: 1 });
      let v = (list || []).find(x => x.name === NAME);
      if(!v){
        v = await API.post("/api/versions", { reqId: HOST, name: NAME, status: "planned",
          startDate: null, targetDate: "2027-01-15", description: "E2E 造数：集级 chip / 覆盖过滤验证", projectIds: [HOST, A, B] });
      }else if(covIds(v).length < 2){
        const detail = await API.get("/api/versions/" + encodeURIComponent(v.id), {});
        const cur = detail.coverageProjects ? detail : v;
        v = await API.put("/api/versions/" + encodeURIComponent(v.id), {
          reqId: HOST, name: NAME, status: cur.status || "planned",
          startDate: cur.startDate || null, targetDate: cur.targetDate || "2027-01-15",
          description: cur.description, projectIds: [HOST, A, B], revision: cur.revision
        });
      }
      return { id: v.id, name: v.name, reqId: v.reqId, status: v.status,
        cov: covIds(v), covNames: (v.coverageProjects || []).map(c => c.projectName || c.projectId),
        canManage: v.canManageReleasePlan === true, canPublish: v.canPublish === true };
    `);
    ok(fixture && fixture.id, "造数版本就绪：" + fixture.name + "（" + fixture.id + "）");
    ok(fixture.cov.length >= 2, "覆盖 " + fixture.cov.length + " 项目（" + fixture.covNames.join("、") + "）");
    ok(fixture.canManage, "宿主 canManageReleasePlan=true（管理员可编辑）");
    const expectChip = "集级 · 覆盖 " + fixture.cov.length + " 项目";
    const expectHost = fixture.covNames.indexOf("直播电商中台") >= 0 ? "直播电商中台" : fixture.covNames[0];

    /* 3. P2-7：阶段页版本模式，切到被覆盖项目 COV_A，覆盖行 + chip + 编辑入口 + 弹窗归属 */
    await call("Page.navigate", { url:BASE + "/#/phase?pmode=version" });
    await waitFor(`document.body.dataset.view === "phase" && !!document.getElementById("phaseReq")`, "阶段页");
    await evaluate(`(() => {
      const sel = document.getElementById("phaseReq");
      sel.value = ${JSON.stringify(COV_A)};
      sel.dispatchEvent(new Event("change", { bubbles:true }));
      return true;
    })()`);
    await waitFor(`!!document.querySelector('.vl-row[data-ver-row="${fixture.id}"]')`, "覆盖项目看到集级版本行");
    /* 行在首屏下方：滚进视口让截图可见 */
    await evaluate(`(() => {
      const row = document.querySelector('.vl-row[data-ver-row="${fixture.id}"]');
      if(row && row.scrollIntoView) row.scrollIntoView({ block:"center" });
      return true;
    })()`);
    await sleep(300);
    const chip = await evaluate(`(() => {
      const row = document.querySelector('.vl-row[data-ver-row="${fixture.id}"]');
      const c = row && row.querySelector(".ver-set-chip");
      return c ? { text: c.textContent.trim(), title: c.getAttribute("title") || "" } : null;
    })()`);
    ok(chip && chip.text === expectChip, "覆盖行 chip：『" + (chip ? chip.text : "无") + "』（期望 " + expectChip + "）");
    ok(chip && chip.title.indexOf(expectHost) >= 0, "chip title 带覆盖名单（含 " + expectHost + "）");
    await shot("p27-covering-row.png");
    /* 行菜单：覆盖行按宿主权限给「编辑版本」，点开弹窗归属宿主 */
    await evaluate(`(() => {
      document.querySelector('.vl-row[data-ver-row="${fixture.id}"] [data-ver-menu="${fixture.id}"]').click();
      return true;
    })()`);
    await waitFor(`!!document.querySelector(".ver-row-menu")`, "行菜单");
    const menuItems = await evaluate(`[...document.querySelectorAll(".ver-row-menu [data-ver-menu-act]")].map(b => b.dataset.verMenuAct)`);
    ok(menuItems.indexOf("edit") >= 0, "覆盖行菜单有「编辑版本」（写权限按宿主）");
    await evaluate(`(() => {
      document.querySelector('.ver-row-menu [data-ver-menu-act="edit"]').click();
      return true;
    })()`);
    await waitFor(`document.getElementById("dlgVersion").classList.contains("open")
      && document.getElementById("vProjectName").textContent !== "—"`, "编辑版本弹窗");
    const projName = await evaluate(`document.getElementById("vProjectName").textContent.trim()`);
    ok(projName === expectHost, "弹窗归属宿主项目：" + projName);
    const denyToast = await evaluate(`[...document.querySelectorAll(".toast, .toast-item")].some(t => /只有查看权限|版本已不可见/.test(t.textContent))`);
    ok(!denyToast, "无「只有查看权限 / 版本已不可见」误判 toast");
    await shot("p27-edit-dialog-host.png");
    await evaluate(`(() => {
      const dlg = document.getElementById("dlgVersion");
      const btn = document.getElementById("dlgVersionX");
      if(btn) btn.click();
      else if(dlg) dlg.dispatchEvent(new KeyboardEvent("keydown", { key:"Escape", bubbles:true }));
      return true;
    })()`);
    await waitFor(`!document.getElementById("dlgVersion").classList.contains("open")`, "弹窗已关闭", 8000);

    /* 4. P2-6：需求池（表格模式）plan 需求的目标版本菜单，集级版本带 chip */
    const dem = await api(`
      const page = await API.get("/api/demands", { reqId: ${JSON.stringify(COV_A)}, status: "plan", offset: 0, limit: 20 });
      const d = (page.items || page || []).find(x => x.canSchedule === true) || null;
      return d ? { id: d.id, title: d.title, versionId: d.versionId || "" } : null;
    `);
    ok(dem && dem.id, "找到可排期需求：" + (dem ? dem.title : "无"));
    await call("Page.navigate", { url:BASE + "/#/demands" });
    await waitFor(`document.body.dataset.view === "demands" && !!document.querySelector("[data-dem-q]")`, "需求池", 30000);
    /* 默认看板模式没有版本列：切到表格（会话内记忆，不写服务端偏好） */
    await evaluate(`(() => {
      const seg = document.querySelector('[data-dem-mode="table"]');
      if(seg) seg.click();
      return true;
    })()`);
    await waitFor(`!!document.querySelector(".dem-pool-table")`, "表格模式", 15000);
    /* 表格默认第一页就含目标需求（~100 行深处）：滚进行内再点，不依赖搜索过滤 */
    await waitFor(`!!document.querySelector('.dem-pool-table input[data-dem-check="${dem.id}"]')`, "需求行渲染", 20000);
    await evaluate(`(() => {
      const box = document.querySelector('.dem-pool-table input[data-dem-check="${dem.id}"]');
      const tr = box.closest("tr");
      tr.scrollIntoView({ block:"center" });
      return true;
    })()`);
    await sleep(300);
    await evaluate(`(() => {
      const box = document.querySelector('.dem-pool-table input[data-dem-check="${dem.id}"]');
      const tr = box.closest("tr");
      const btn = tr.querySelector('[data-dem-inline-menu="version"]');
      if(!btn) throw new Error("行内没有版本调整入口");
      btn.click(); return true;
    })()`);
    await waitFor(`!!document.querySelector(".dem-ver-menu .dem-ver-item[data-dem-ver='${fixture.id}']")`, "目标版本菜单含集级版本");
    await shot("p26-demand-version-menu.png");
    const demChip = await evaluate(`(() => {
      const item = document.querySelector(".dem-ver-menu .dem-ver-item[data-dem-ver='${fixture.id}']");
      const c = item && item.querySelector(".ver-set-chip");
      return c ? { text: c.textContent.trim(), title: c.getAttribute("title") || "" } : null;
    })()`);
    ok(demChip && demChip.text === expectChip, "需求版本菜单 chip：『" + (demChip ? demChip.text : "无") + "』");
    ok(demChip && demChip.title.indexOf(expectHost) >= 0, "菜单 chip title 带覆盖名单");
    await evaluate(`(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key:"Escape", bubbles:true })); return true; })()`);
    await sleep(200);

    /* 5. P2-5：发布计划清单 stub——「已发 x/y」badge 只在多版本且部分已发时出现 */
    await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      if(API.__vcPatched) return true;
      const origGet = API.get.bind(API);
      const rows = [
        { id: "RLstubP", name: "E2E 部分发布计划", status: "ready", reqId: ${JSON.stringify(HOST)},
          versionId: "Vstub1", environment: "production", planNo: "RP-E2E-001",
          updatedAt: "2026-12-11 10:00:00", plannedAt: "2027-01-16 00:00:00",
          versionCount: 3, releasedVersionCount: 1,
          versionNames: "集级A / 集级B / 集级C",
          versionReqIds: ${JSON.stringify(HOST + "," + COV_A + "," + COV_B)},
          versionProjectNames: "直播电商中台 / 订单履约中台 / 营销活动引擎" },
        { id: "RLstubF", name: "E2E 全部已发计划", status: "ready", reqId: ${JSON.stringify(HOST)},
          versionId: "Vstub2", environment: "production", planNo: "RP-E2E-002",
          updatedAt: "2026-12-11 10:00:00", plannedAt: "2027-01-16 00:00:00",
          versionCount: 2, releasedVersionCount: 2,
          versionNames: "全发A / 全发B",
          versionReqIds: ${JSON.stringify(HOST + "," + COV_A)},
          versionProjectNames: "直播电商中台 / 订单履约中台" },
        { id: "RLstubS", name: "E2E 单版本计划", status: "ready", reqId: ${JSON.stringify(HOST)},
          versionId: "Vstub3", environment: "production", planNo: "RP-E2E-003",
          updatedAt: "2026-12-11 10:00:00", plannedAt: "2027-01-16 00:00:00",
          versionCount: 1, releasedVersionCount: 0,
          versionNames: "单版本A",
          versionReqIds: ${JSON.stringify(HOST)},
          versionProjectNames: "直播电商中台" }
      ];
      API.get = function(path, params){
        if(String(path).indexOf("/api/release-plans") === 0) return Promise.resolve(rows);
        return origGet(path, params);
      };
      API.__vcPatched = true;
      return true;
    })()`);
    await call("Page.navigate", { url:BASE + "/#/release" });
    await waitFor(`document.body.dataset.view === "release" && !!document.querySelector('tr[data-plan-row="RLstubP"]')`, "发布计划清单（stub 行）", 30000);
    const badges = await evaluate(`(() => {
      const grab = id => {
        const tr = document.querySelector('tr[data-plan-row="' + id + '"]');
        const b = tr && tr.querySelector(".rel-partial-badge");
        return b ? { text: b.textContent.trim(), cls: b.className, title: b.getAttribute("title") || "" } : null;
      };
      return { partial: grab("RLstubP"), full: grab("RLstubF"), single: grab("RLstubS") };
    })()`);
    ok(badges.partial && badges.partial.text === "已发 1/3" && /tag-warning/.test(badges.partial.cls),
      "部分发布行 badge：『" + (badges.partial ? badges.partial.text : "无") + "』且为 warning");
    ok(badges.partial && /自动收口/.test(badges.partial.title), "badge title 说明收口口径");
    ok(!badges.full, "全部已发行不出现 badge");
    ok(!badges.single, "单版本行不出现 badge");
    await shot("p25-released-badge.png");

    /* 6. 控制台与接口干净（已知噪音豁免） */
    const noise = e => /favicon|sw\.js|同步|notify|notification/i.test(e || "");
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
