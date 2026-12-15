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
(async () => {
  const h = await openBrowser(390, 844);
  try {
    await loginAs(h);
    await sleep(1200);
    const s0 = await snap(h);
    const m0 = await h.evaluate(`(() => { const tb = document.getElementById("tabBar"); const bv = document.getElementById("btnMobViews"); return { layout: document.body.dataset.layout, tabHidden: tb ? tb.hidden : null, tabH: tb ? tb.getBoundingClientRect().height : 0, tabs: [...document.querySelectorAll("#tabBar .tab")].filter(x => x.getBoundingClientRect().width > 0).map(x => x.innerText.trim()), mobViewsBtn: bv ? bv.getBoundingClientRect().width > 0 : false }; })()`);
    check("M0", "390 手机布局：底部 tab 栏与「更多视图」按钮可见", m0.layout === "mobile" && m0.tabH > 0 && m0.tabs.length >= 3 && m0.mobViewsBtn, { s0, m0 });
    for (const tab of ["board", "projects", "mine"]) {
      const clicked = await h.evaluate(`(() => { const b = document.querySelector('#tabBar .tab[data-tab="${tab}"]'); if (!b) return false; b.click(); return true; })()`);
      await sleep(1400); await idle(h, 12000).catch(() => {});
      const s = await snap(h);
      check("M-tab-" + tab, "手机底部 tab「" + tab + "」切换", clicked && s.view !== "", { view: s.view, hash: s.hash, title: s.title, err: s.toast });
    }
    await sleep(400);
    await h.evaluate(`(() => { const b = document.getElementById("btnMobViews"); if (b) b.click(); return !!b; })()`);
    await sleep(600);
    const menu = await h.evaluate(`(() => { const m = document.getElementById("mobMoreMenu"); if (!m) return { open: false, items: [] }; const r = m.getBoundingClientRect(); return { open: r.width > 0 && r.height > 0, items: [...m.querySelectorAll(".menu-item")].map(x => ({ t: (x.innerText || "").trim(), k: x.dataset.navKey || ("sub:" + (x.dataset.subView || "")) })) }; })()`);
    R.notes = { menu };
    await h.shot("M-more-views.png");
    const mv = await h.evaluate(`(() => { const b = document.querySelector("#mobMoreMenu [data-nav-key='messages']"); if (!b) return null; const o = { t: (b.innerText || "").trim(), v: b.dataset.navKey }; b.click(); return o; })()`);
    await sleep(1600); await idle(h, 12000).catch(() => {});
    const sMsgs = await snap(h);
    check("M-msg", "手机「更多视图」→ 通知中心可达", !!mv && sMsgs.view === "messages", { mv, sMsgs });
    await h.shot("M-messages.png");
  } catch (e) {
    console.log("FATAL", e.message);
  } finally {
    R.consoleErrors = h.errors.slice(0, 15); R.badApis = h.bad.slice(0, 15);
    console.log("RESULT => mobile failed:", failed, "consoleErr:", h.errors.length, "badApi:", h.bad.length);
    fs.writeFileSync(path.join(OUT, "stage4-mobile.json"), JSON.stringify(R, null, 1));
    h.close(); process.exit(0);
  }
})();
