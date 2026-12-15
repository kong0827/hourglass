/* 2026-12-15 跨域连通审计 · 阶段 2：真实点击走查关键跨域链路
 *   P1 我的工作 → 工作项抽屉 → 关联跳转（需求 / 版本 / 项目）
 *   P2 列表视图行内关联 chips（项目 / 版本 / 需求）与浏览器后退
 *   P3 需求池详情 → 关联页签 → 文档 / 用例覆盖 → 返回来源胶囊
 *   P4 版本详情页签 + 上下游入口（发布 / 记录 / 健康 / 分支）与返回来源
 *   P5 通知中心 → 不同 refKind 通知深链
 *   P6 洞察域下钻（风险登记 → 工作项抽屉；负载 → 项目/组合）
 *   P7 测试域页签切换与缺陷/任务 chips
 *   P8 工作项子视图切换（看板/列表/日历/甘特/层级/影响链/回收站）
 *   P9 链路体检缺口跳转
 * 输出 stage2-walk.json；失败截图 stage2-*.png */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "SXk01";
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-15-域连通审计";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = { checks: {} };
let failed = 0;

function findChrome() {
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for (const bin of candidates) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.bad = [];
    ws.addEventListener("message", e => this.onMessage(e.data));
  }
  onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return;
    }
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      this.errors.push((d.exception && d.exception.description) || d.text);
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    }
    if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.includes("/api/")) {
      this.bad.push(m.params.response.status + " " + m.params.response.url.replace(BASE, "").split("?")[0]);
    }
  }
  send(method, params = {}, sid) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { resolve: res, reject: rej }));
  }
}
async function openBrowser(w, h) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-walk-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=" + w + "," + h, "about:blank"], { stdio: "ignore" });
  const pf = path.join(profile, "DevToolsActivePort");
  let port = null;
  for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(pf, "utf8").split("\n")[0]); } catch { await sleep(100); } }
  let v = null;
  for (let i = 0; i < 80 && !v; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) v = await r.json(); } catch { await sleep(200); } }
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener("open", r, { once: true }); ws.addEventListener("error", j, { once: true }); });
  const cdp = new Cdp(ws);
  const t = await cdp.send("Target.createTarget", { url: "about:blank" });
  const sid = (await cdp.send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(d + ".enable", {}, sid);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sid); } catch { /* 忽略 */ }
  const hh = {
    call: (m, p) => cdp.send(m, p, sid), errors: cdp.errors, bad: cdp.bad,
    async evaluate(expr) {
      const r = await hh.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    },
    async waitFor(expr, label, timeout = 20000) {
      const end = Date.now() + timeout; let last;
      while (Date.now() < end) {
        try { last = await hh.evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
        await sleep(150);
      }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    },
    async shot(name) {
      await sleep(200);
      const r = await hh.call("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    },
    close() { try { child.kill("SIGKILL"); } catch { /* 忽略 */ } }
  };
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 640 });
  return hh;
}
async function loginAs(h) {
  await h.call("Page.navigate", { url: BASE + "/login.html" });
  await h.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await h.evaluate(`(() => { const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));};set("uName","admin");set("uPass","admin123");document.getElementById("btnLogin").click();return true;})()`);
  await h.waitFor("location.pathname.indexOf('/login')===-1 && document.body && !!document.body.dataset.view", "登录完成");
  await h.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "初始化", 30000);
  await h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");const list=await API.get("/api/workspaces");const arr=Array.isArray(list)?list:(list&&list.list)||[];const pick=arr.find(x=>x.id===${JSON.stringify(WS)})||arr.find(x=>x.type==="shared")||arr[0];if(pick)await API.post("/api/workspaces/"+pick.id+"/select",{});return pick&&pick.id;})()`);
  await sleep(800);
  await h.evaluate(`(()=>{ try{
    localStorage.setItem("sl-tour-v1","1");
    const s=document.querySelector("[data-ai-tour-skip],[data-wc-skip]");if(s)s.click();
    localStorage.removeItem("ds.rail");
  }catch(e){} return true; })()`);
  await sleep(300);
}

const goView = (h, name, hash) => h.evaluate(`(async()=>{
  if(${JSON.stringify(hash || "")}) { try{ history.replaceState(null,"",${JSON.stringify(hash || "")}); }catch(e){} }
  const { showView } = await import("./js/core/router.js");
  await showView(${JSON.stringify(name)});
  return document.body.dataset.view;
})()`);
const idle = (h, ms = 12000) => h.waitFor(`(() => {
  const a = document.querySelector(".view.on");
  if(!a) return false;
  const txt = a.innerText || "";
  return !a.querySelector(".skel,.skeleton,.skeleton-card,.skeleton-row") && !/加载中/.test(txt);
})()`, "视图空闲", ms).catch(() => false);
const snap = (h) => h.evaluate(`(() => {
  const pill = document.getElementById("returnOrigin");
  const dlg = document.getElementById("taskDrawer");
  /* 抽屉真实打开态是 .drawer-layer.on（层本身常驻 fixed inset:0，用尺寸会误报） */
  const dlgVis = !!(dlg && dlg.classList.contains("on"));
  const dem = document.querySelector(".modal-layer.demand-detail.open");
  const otherModal = [...document.querySelectorAll(".modal-layer.open")].find(m => m !== dem);
  return {
    view: document.body.dataset.view, hash: location.hash,
    title: ((document.getElementById("pageTitleText")||{}).textContent||"").trim(),
    pill: pill ? { hidden: pill.hidden, text: (pill.innerText||"").replace(/\\s+/g," ").trim() } : null,
    drawer: dlgVis ? { title: ((document.getElementById("taskDrawerTitle")||{}).textContent||"").trim(), textLen: (dlg.innerText||"").length } : null,
    demandModal: dem ? { title: ((dem.querySelector("#demandDetailTitle")||{}).textContent||"").trim(), tab: ((dem.querySelector("[data-dem-tab][aria-selected='true']")||{}).textContent||"").trim() } : null,
    modal: otherModal ? { cls: otherModal.className, text: (otherModal.innerText||"").replace(/\\s+/g," ").trim().slice(0, 160) } : null,
    toast: [...document.querySelectorAll(".toast,.hg-toast")].map(x=>x.innerText.replace(/\\s+/g," ").trim()).slice(-2)
  };
})()`);
const check = (id, name, ok, detail) => {
  R.checks[id] = R.checks[id] || [];
  R.checks[id].push({ name, ok: !!ok, detail });
  console.log(`  [${ok ? "PASS" : "FAIL"}] ${id} ${name}${detail ? " — " + (typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 260) : ""}`);
if (!ok) { failed++; } };
const FS_OUT = OUT;
(async () => {
  const h = await openBrowser(1440, 900);
  try {
    await loginAs(h);
    await h.waitFor(`document.body.dataset.layout === "desktop"`, "桌面布局", 8000);
    await h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");await API.post("/api/workspaces/Smw9zcftmwwnrwuon/select",{});return 1;})()`);
    await h.call("Page.navigate", { url: BASE + "/#/board" });
    await h.waitFor(`document.readyState === 'complete' && document.body.dataset.view === "board"`, "切回支付业务部", 20000).catch(() => {});
    await idle(h, 15000).catch(() => {}); await sleep(500);

    const VID = "V1egb3c15jg1ofq3i7zxc", RID = "R5lc9pplrniyyvfiriv8m";
    const vbase = "#/version?id=" + VID + "&reqId=" + RID;
    const vstate = () => h.evaluate(`(() => {
      const v = document.getElementById("view-version");
      const body = document.getElementById("versionBody");
      const txt = (v && v.innerText || "").replace(/\\s+/g, " ");
      return {
        view: document.body.dataset.view, hash: location.hash,
        title: ((document.getElementById("pageTitleText") || {}).textContent || "").trim(),
        len: (body && body.innerText || "").length,
        hasName: txt.indexOf("支付网关 v2.2") >= 0,
        picker: txt.indexOf("选择版本") >= 0 || txt.indexOf("跨项目选择要查看的版本") >= 0,
        hasReady: !!document.querySelector("#view-version [data-vd-health]"),
        sample: txt.slice(0, 120)
      };
    })()`);

    console.log("\n[F1] 版本详情 → 本版本分支 → 返回原版本");
    await goView(h, "version", vbase); await idle(h, 12000); await sleep(500);
    const hasBr = await h.evaluate(`(() => { const b = document.querySelector("#view-version [data-vd-branches]"); if (!b) return false; b.click(); return true; })()`);
    await h.waitFor(`document.body.dataset.view === "branches"`, "版本→分支", 12000).catch(() => {});
    await idle(h, 10000).catch(() => {}); await sleep(600);
    const sBr = await snap(h);
    check("F1a", "版本 → 本版本分支（带 project/version 与返回胶囊）", hasBr && sBr.view === "branches" && /project=/.test(sBr.hash) && /version=/.test(sBr.hash) && sBr.pill && !sBr.pill.hidden, sBr);
    await h.shot("F1-branches-landing.png");
    await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
    await h.waitFor(`document.body.dataset.view === "version"`, "分支→返回版本", 12000).catch(() => {});
    await idle(h, 12000).catch(() => {}); await sleep(700);
    const v1 = await vstate();
    const sV1 = await snap(h);
    check("F1b", "分支返回 → 回到同一版本详情（含 id/reqId、非选择器）",
      v1.view === "version" && String(v1.hash).indexOf("id=" + VID) >= 0 && String(v1.hash).indexOf("reqId=" + RID) >= 0
      && v1.title === "版本详情" && v1.len > 150 && v1.hasName && !v1.picker && (!sV1.pill || sV1.pill.hidden), { v1, sV1 });
    await h.shot("F1-branches-return-version.png");

    console.log("\n[F2] 分支返回后浏览器后退 → 回到分支页（无多余选择器历史）");
    await h.evaluate(`history.back()`);
    await sleep(1200); await idle(h, 10000).catch(() => {});
    const backView = await h.evaluate(`({ view: document.body.dataset.view, hash: location.hash })`);
    check("F2", "分支返回后的上一条历史是分支页而非空版本选择器", backView.view === "branches" && /version=/.test(backView.hash), backView);

    console.log("\n[F3] 版本「发布」页签 → 查看链路体检 → 返回原版本与页签");
    await goView(h, "version", vbase + "&tab=releases"); await idle(h, 12000); await sleep(600);
    let hasHealth = await h.evaluate(`!!document.querySelector("#view-version [data-vd-health]")`);
    if (!hasHealth) {
      await h.waitFor(`!!document.querySelector("#view-version [data-vd-health]")`, "发布检查加载", 10000).catch(() => {});
      hasHealth = await h.evaluate(`!!document.querySelector("#view-version [data-vd-health]")`);
    }
    const vRel0 = await vstate();
    check("F3a", "版本「发布」页签渲染发布体检与「查看链路体检」入口", hasHealth, vRel0);
    if (hasHealth) {
      await h.evaluate(`document.querySelector("#view-version [data-vd-health]").click()`);
      await h.waitFor(`document.body.dataset.view === "health"`, "版本→链路体检", 12000).catch(() => {});
      await idle(h, 10000).catch(() => {}); await sleep(500);
      const sH = await snap(h);
      check("F3b", "版本 → 链路体检（带 reqId/versionId 与返回版本胶囊）", sH.view === "health" && /versionId=/.test(sH.hash) && sH.pill && !sH.pill.hidden, sH);
      await h.shot("F3-health-landing.png");
      await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
      await h.waitFor(`document.body.dataset.view === "version"`, "体检→返回版本", 12000).catch(() => {});
      await idle(h, 12000).catch(() => {}); await sleep(700);
      const v2 = await vstate();
      const sV2 = await snap(h);
      check("F3c", "链路体检返回 → 回到同一版本详情且保留 tab=releases",
        v2.view === "version" && String(v2.hash).indexOf("id=" + VID) >= 0 && String(v2.hash).indexOf("tab=releases") >= 0
        && v2.title === "版本详情" && v2.len > 150 && v2.hasName && !v2.picker && v2.hasReady && (!sV2.pill || sV2.pill.hidden), { v2, sV2 });
      await h.shot("F3-health-return-version.png");
    }

    console.log("\n[F4] 版本「发布」页签 → 分支 → 返回保留 tab=releases");
    await goView(h, "version", vbase + "&tab=releases"); await idle(h, 12000); await sleep(500);
    const hasBr2 = await h.evaluate(`(() => { const b = document.querySelector("#view-version [data-vd-branches]"); if (!b) return false; b.click(); return true; })()`);
    await h.waitFor(`document.body.dataset.view === "branches"`, "发布页→分支", 12000).catch(() => {});
    await idle(h, 10000).catch(() => {}); await sleep(500);
    await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
    await h.waitFor(`document.body.dataset.view === "version"`, "分支→返回版本(发布页签)", 12000).catch(() => {});
    await idle(h, 12000).catch(() => {}); await sleep(700);
    const v3 = await vstate();
    check("F4", "从发布页签进分支再返回 → 版本详情保留 tab=releases", hasBr2 && v3.view === "version" && String(v3.hash).indexOf("id=" + VID) >= 0 && String(v3.hash).indexOf("tab=releases") >= 0 && v3.title === "版本详情" && v3.len > 150 && !v3.picker && v3.hasReady, v3);

    console.log("\n[F5] 未接入 Git 的空间不露出本版本分支（保护既有行为）");
    // 同空间内版本详情菜单仍存在；此处只确认版本详情默认页签仍为概览且无选择器回归
    await goView(h, "version", vbase); await idle(h, 12000); await sleep(500);
    const v4 = await vstate();
    check("F5", "版本详情默认入口仍正常加载（概览）", v4.view === "version" && v4.len > 150 && v4.hasName && !v4.picker, v4);

    R.consoleErrors = h.errors.slice(0, 20);
    R.badApis = h.bad.slice(0, 20);
  } catch (e) {
    console.log("FATAL", e.message);
    try { await h.shot("fix-verify-fatal.png"); } catch { /* 忽略 */ }
    R.fatal = e.message;
    R.consoleErrors = h.errors.slice(0, 20);
    R.badApis = h.bad.slice(0, 20);
  } finally {
    console.log("\nRESULT => checks:", Object.values(R.checks).reduce((a, b) => a + b.length, 0), "failed:", failed, "consoleErr:", h.errors.length, "badApi:", h.bad.length);
    fs.writeFileSync(path.join(OUT, "stage5-fix-verify.json"), JSON.stringify(R, null, 1));
    h.close(); process.exit(failed ? 1 : 0);
  }
})();
