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
  if (!ok) { failed++; }
};
const curWsId = (h) => h.evaluate(`import("./js/core/state.js").then(({rt})=>(rt.currentWs||{}).id||"")`);

(async () => {
  const h = await openBrowser(1440, 900);
  try {
    await loginAs(h);
    await h.waitFor(`document.body.dataset.layout === "desktop"`, "桌面布局", 8000);
    const wsNow = await curWsId(h);

    /* ---------- 样本 ---------- */
    const samples = await h.evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const reqs = await API.get("/api/reqs", { offset: 0, limit: 10 });
      const pid = (reqs.items || [])[0] && reqs.items[0].id;
      const pname = (reqs.items || [])[0] && reqs.items[0].name;
      const vers = await API.get("/api/versions", { reqId: pid, includeCovering: 1 });
      const docs = await API.get("/api/req-docs", { offset: 0, limit: 15 });
      const doc = (docs.items || []).find(d => d.reqId) || (docs.items || [])[0];
      const tasks = await API.get("/api/tasks/list", { offset: 0, limit: 20 });
      const dems = await API.get("/api/demands/page", { offset: 0, limit: 30 });
      const arr = Array.isArray(dems) ? dems : (dems.items || []);
      let demandWithDoc = null;
      for (const d of arr.slice(0, 15)) {
        try {
          const r = await API.get("/api/demands/" + encodeURIComponent(d.id) + "/docs");
          const list = Array.isArray(r) ? r : (r && r.items) || [];
          if (list.length) { demandWithDoc = { id: d.id, title: d.title, docId: list[0].id || list[0].docId || "" }; break; }
        } catch (e) { /* 忽略 */ }
      }
      return { pid, pname, ver: (vers || []).find(v => v.status === "active") || (vers || [])[0], doc, task: (tasks.items || [])[0], demandWithDoc };
    })()`);
    R.samples = samples;
    console.log("samples:", JSON.stringify(samples).slice(0, 700));

    /* ---------- V2 铃铛面板 → 通知中心 ---------- */
    console.log("\n[V2] 铃铛面板 → 通知中心页");
    await goView(h, "board"); await idle(h); await sleep(300);
    const bellClicked = await h.evaluate(`(() => { const b = document.getElementById("btnAlert"); if (!b) return false; b.click(); return true; })()`);
    await sleep(800);
    const panelInfo = await h.evaluate(`(() => { const p = document.getElementById("alertPanel"); const all = p && p.querySelector("[data-ap-all]"); return { hidden: p ? p.hidden : null, items: p ? p.querySelectorAll("[data-apn]").length : 0, allText: all ? (all.innerText || "").trim() : "" }; })()`);
    if (panelInfo.allText) {
      await h.evaluate(`document.querySelector("#alertPanel [data-ap-all]").click()`);
      await h.waitFor(`document.body.dataset.view === "messages"`, "铃铛→通知中心", 8000).catch(() => {});
      await idle(h);
    }
    const sV2 = await snap(h);
    check("V2", "右上角铃铛面板 → 全部消息 → 通知中心页", !!bellClicked && panelInfo.items > 0 && sV2.view === "messages", { panelInfo, s: sV2 });

    /* ---------- V3 通知偏好 → 个人设置 ---------- */
    console.log("\n[V3] 通知偏好入口");
    await sleep(400);
    const prefBtn = await h.evaluate(`(() => { const b = document.querySelector("[data-msg-prefs]"); if (!b) return false; b.click(); return true; })()`);
    await sleep(900);
    const sV3 = await snap(h);
    check("V3", "通知中心「通知偏好」→ 个人设置", prefBtn && sV3.view === "profile", sV3);
    await h.shot("V3-messages-prefs-profile.png");

    /* ---------- V4 版本详情上下游 ---------- */
    console.log("\n[V4] 版本详情 → 交付报告 / 记录发布 / 项目");
    if (samples.ver) {
      const vhash = "#/version?id=" + encodeURIComponent(samples.ver.id) + "&reqId=" + encodeURIComponent(samples.ver.reqId || samples.pid);
      await goView(h, "version", vhash); await idle(h, 12000); await sleep(500);
      const delBtn = await h.evaluate(`(() => { const b = [...document.querySelectorAll("#view-version [data-vd-delivery]")].find(x => x.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; })()`);
      await sleep(1800); await idle(h, 10000).catch(() => {});
      const sD = await snap(h);
      const delState = await h.evaluate(`(() => { const v = document.querySelector(".view.on"); return { id: v ? v.id : "", txt: (v && v.innerText || "").replace(/\\s+/g, " ").slice(0, 140), len: v ? (v.innerText || "").length : 0 }; })()`);
      check("V4a", "版本详情「交付报告」入口可打开交付报告", delBtn && sD.view === "delivery", { sD, delState });
      await h.shot("V4-version-delivery.png");

      await goView(h, "version", vhash); await idle(h, 12000); await sleep(500);
      const recBtn = await h.evaluate(`(() => { const b = [...document.querySelectorAll("#view-version [data-vd-tool='actual']")].find(x => x.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; })()`);
      await sleep(1800); await idle(h, 10000).catch(() => {});
      const sR = await snap(h);
      check("V4b", "版本详情「记录发布」入口有落点（记录页或弹层）", recBtn && (sR.view === "record" || !!sR.modal), sR);

      await goView(h, "version", vhash); await idle(h, 10000); await sleep(400);
      const pjBtn = await h.evaluate(`(() => { const b = [...document.querySelectorAll("#view-version [data-vd-project]")].find(x => x.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; })()`);
      await h.waitFor(`document.body.dataset.view === "project"`, "版本→项目", 8000).catch(() => {});
      await idle(h, 10000).catch(() => {}); await sleep(400);
      const sP = await snap(h);
      check("V4c", "版本详情项目名 → 项目驾驶舱（带 ?id）", pjBtn && sP.view === "project" && /id=/.test(sP.hash), sP);
    }

    /* ---------- V5 项目驾驶舱 → 交付资源 → 返回来源 ---------- */
    console.log("\n[V5] 项目驾驶舱 → 交付资源 / 排期 → 返回项目");
    {
      const pid = samples.pid, pname = samples.pname;
      const phash = "#/project?id=" + encodeURIComponent(pid);
      await goView(h, "project", phash); await idle(h, 12000); await sleep(600);
      const cards = await h.evaluate(`(() => [...document.querySelectorAll("#view-project [data-project-open]")].filter(x => x.getBoundingClientRect().width > 0).map(x => x.dataset.projectOpen))()`);
      R.notes = R.notes || {}; R.notes.projectCards = cards;
      check("V5", "项目驾驶舱有交付资源卡片", cards.length > 0, cards);
      for (const kind of cards) {
        await goView(h, "project", phash); await idle(h, 10000).catch(() => {}); await sleep(500);
        const clicked = await h.evaluate(`(() => { const b = [...document.querySelectorAll("#view-project [data-project-open]")].find(x => x.dataset.projectOpen === ${JSON.stringify(kind)} && x.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; })()`);
        await sleep(2200); await idle(h, 10000).catch(() => {});
        const s1 = await snap(h);
        const content1 = await h.evaluate(`(() => { const v = document.querySelector(".view.on"); return (v && v.innerText || "").replace(/\\s+/g, " ").slice(0, 140); })()`);
        if (s1.pill && !s1.pill.hidden) {
          await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
          await sleep(1600); await idle(h, 10000).catch(() => {});
          const s2 = await snap(h);
          const pTitle = await h.evaluate(`(() => { const v = document.getElementById("view-project"); return { title: (document.getElementById("pageTitleText") || {}).textContent || "", hash: location.hash, txt: (v && v.innerText || "").replace(/\\s+/g, " ").slice(0, 80) }; })()`);
          const sameProject = s2.view === "project" && (String(pTitle.title).indexOf(pname) >= 0 || String(pTitle.txt).indexOf(pname) >= 0);
          check("V5-" + kind, "项目 →「" + kind + "」→ 返回项目仍停留在同一项目", clicked && s1.view !== "project" && sameProject, { landed: { view: s1.view, hash: s1.hash, pill: s1.pill, txt: content1 }, back: { view: s2.view, hash: s2.hash }, pTitle });
        } else {
          check("V5-" + kind, "项目 →「" + kind + "」→ 出现返回项目胶囊", false, { clicked, s1, content1 });
        }
        await h.shot("V5-project-" + kind + ".png");
      }
      await goView(h, "project", phash); await idle(h, 10000).catch(() => {}); await sleep(500);
      const g = await h.evaluate(`(() => { const b = [...document.querySelectorAll("#view-project [data-project-gantt]")].find(x => x.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; })()`);
      await h.waitFor(`document.body.dataset.view === "gantt"`, "项目→甘特", 8000).catch(() => {});
      await idle(h, 10000).catch(() => {}); await sleep(500);
      const sG = await snap(h);
      let backG = null;
      if (sG.pill && !sG.pill.hidden) {
        await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
        await sleep(1600); await idle(h, 10000).catch(() => {});
        backG = await snap(h);
      }
      const gTitle = await h.evaluate(`() => ({ title: (document.getElementById("pageTitleText") || {}).textContent || "", hash: location.hash })`);
      check("V5-gantt", "项目排期 → 甘特 → 返回项目保留同一项目", g && sG.view === "gantt" && sG.pill && !sG.pill.hidden && backG && backG.view === "project" && String(backG.hash).indexOf(pid) >= 0 && String(backG.title).indexOf(pname) >= 0, { sG, backG, gTitle });
    }

    /* ---------- V7 全局搜索 ---------- */
    console.log("\n[V7] 全局搜索");
    await goView(h, "board"); await idle(h); await sleep(400);
    await h.evaluate(`import("./js/core/search-palette.js").then(m => m.openSearchPalette())`);
    await sleep(600);
    await h.waitFor(`!!document.getElementById("paletteInput")`, "搜索浮层", 6000).catch(() => {});
    await sleep(500);
    const spInput = await h.evaluate(`(() => { const el = document.getElementById("paletteInput"); return el ? { ph: el.placeholder, id: el.id, cls: el.className } : null; })()`);
    const searchInfo = await h.evaluate(`(async () => {
      const el = document.getElementById("paletteInput");
      if (!el) return { input: false };
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "对账");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise(r => setTimeout(r, 2200));
      const items = [...document.querySelectorAll("#paletteResults .palette-item")].filter(x => x.getBoundingClientRect().width > 0);
      return { input: true, count: items.length, sample: items.slice(0, 6).map(x => (x.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 40)) };
    })()`);
    R.notes = R.notes || {}; R.notes.search = searchInfo;
    if (searchInfo.input && searchInfo.count > 0) {
      await h.evaluate(`(() => { const el = [...document.querySelectorAll("#paletteResults .palette-item")].find(x => x.getBoundingClientRect().width > 0); if (el) el.click(); return true; })()`);
      await sleep(2000); await idle(h, 10000).catch(() => {});
    }
    const sV7 = await snap(h);
    check("V7", "全局搜索（⌘K）可检索并点击结果直达对象", !!spInput && searchInfo.count > 0 && (sV7.view !== "board" || !!sV7.drawer || !!sV7.demandModal || !!sV7.pill), { spInput, searchInfo, s: sV7 });
    await h.shot("V7-search-result.png");

    /* ---------- V8 AI 助手面板 ---------- */
    console.log("\n[V8] AI 助手入口");
    if (samples.ver) {
      const vhash = "#/version?id=" + encodeURIComponent(samples.ver.id) + "&reqId=" + encodeURIComponent(samples.ver.reqId || samples.pid);
      await goView(h, "version", vhash); await idle(h, 10000); await sleep(400);
      const aiBtn = await h.evaluate(`(() => { const b = [...document.querySelectorAll("#view-version [data-ai-open]")].find(x => x.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; })()`);
      await sleep(1000);
      const aiOpen = await h.evaluate(`(() => { const p = document.getElementById("aiPanel"); return p ? { hidden: p.hidden, len: (p.innerText || "").length } : null; })()`);
      check("V8", "版本详情「问沙漏」→ 打开 AI 助手面板", aiBtn && aiOpen && !aiOpen.hidden, { aiBtn, aiOpen });
      await h.evaluate(`(() => { const b = document.getElementById("aiFab"); if (b) b.click(); return true; })()`);
      await sleep(250);
    }

    /* ---------- V9 文档深链 + 需求 → 文档 ---------- */
    console.log("\n[V9] 文档深链与需求→文档");
    if (samples.doc) {
      const dhash = "#/requirements?doc=" + encodeURIComponent(samples.doc.id) + "&view=read";
      await goView(h, "requirements", dhash); await idle(h, 12000); await sleep(800);
      // 关联区在正文末尾、进视口才取数（requirements.js watchRrdRel），先滚到底再等
      await h.evaluate(`(() => { const rel = document.getElementById("rrdRel"); if (rel) rel.scrollIntoView({ block: "center" }); return !!rel; })()`);
      await sleep(1800);
      const docState = await h.evaluate(`(() => { const v = document.getElementById("view-requirements"); const rel = document.getElementById("rrdRel"); return { len: (v.innerText || "").length, title: (v.innerText || "").replace(/\\s+/g, " ").slice(0, 90), relExists: !!rel, relLen: rel ? (rel.innerText || "").length : 0, relText: rel ? (rel.innerText || "").replace(/\\s+/g, " ").slice(0, 100) : "", hash: location.hash, docLinks: v.querySelectorAll("[data-jump-task],[data-jump-demand],[data-jump-doc]").length, err: !!v.querySelector(".hg-view-error") }; })()`);
      check("V9a", "文档深链 #/requirements?doc=… 直达正文并加载关联区", docState.len > 150 && !docState.err && docState.relExists && docState.relLen > 0, docState);
      await h.shot("V9-doc-deeplink.png");
    }
    if (samples.demandWithDoc) {
      await goView(h, "demands"); await idle(h); await sleep(500);
      await h.evaluate(`import("./js/views/demands.js").then(m => m.openDemandDetailById(${JSON.stringify(samples.demandWithDoc.id)}))`);
      await h.waitFor(`!!document.querySelector(".modal-layer.demand-detail.open")`, "需求弹层", 10000).catch(() => {});
      await sleep(800);
      await h.evaluate(`(() => { const t = document.querySelector(".modal-layer.demand-detail.open [data-dem-tab='rel']"); if (t) t.click(); return true; })()`);
      await sleep(1000);
      const docJump = await h.evaluate(`(() => { const b = document.querySelector(".modal-layer.demand-detail.open [data-dem-doc-open]"); if (!b) return null; const o = { id: b.dataset.demDocOpen, text: (b.innerText || "").trim().slice(0, 30) }; b.click(); return o; })()`);
      await sleep(2200); await idle(h, 12000).catch(() => {});
      const sDoc = await snap(h);
      const reqState = await h.evaluate(`(() => { const v = document.getElementById("view-requirements"); return { len: (v && v.innerText || "").length, hash: location.hash }; })()`);
      check("V9b", "需求详情 → 关联文档 → 打开文档并出现返回需求胶囊", !!docJump && sDoc.view === "requirements" && sDoc.pill && !sDoc.pill.hidden && reqState.len > 100, { docJump, s: sDoc, reqState });
      if (sDoc.pill && !sDoc.pill.hidden) {
        await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
        await sleep(1600); await idle(h, 10000).catch(() => {});
        const back = await snap(h);
        check("V9c", "文档返回来源 → 回到需求池并重开需求详情", back.view === "demands" && !!back.demandModal, back);
      }
      await h.evaluate(`(() => { const l = document.querySelector(".modal-layer.demand-detail.open"); if (!l) return; const c = l.querySelector("[data-close],.modal-x,.modal-close,button[aria-label*='关闭']"); if (c) c.click(); else l.remove(); return true; })()`);
      await sleep(300);
    } else {
      R.notes = R.notes || {}; R.notes.demandDoc = "no demand with linked doc found in first 15";
    }

    /* ---------- V10 #/go 深链（邮件/通知统一入口） ---------- */
    console.log("\n[V10] #/go 深链");
    if (samples.task) {
      await h.call("Page.navigate", { url: BASE + "/#/go?kind=task&id=" + encodeURIComponent(samples.task.id) });
      await h.waitFor(`document.readyState === 'complete' && !!document.body && !!document.body.dataset.view`, "go 深链启动", 20000).catch(() => {});
      await sleep(2500); await idle(h, 12000).catch(() => {});
      const sGo = await snap(h);
      check("V10", "#/go?kind=task 深链 → 落到看板并打开对应工作项抽屉", sGo.view === "board" && !!sGo.drawer, sGo);
      await h.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return true; })()`);
    }

    /* ---------- V12 跨空间通知确认切换并打开 ---------- */
    console.log("\n[V12] 跨空间通知 → 确认切换并打开");
    const cross = await h.evaluate(`(async () => {
      const { API } = await import("./js/core/api.js"); const { rt } = await import("./js/core/state.js");
      const cur = rt.currentWs && rt.currentWs.id;
      const n = await API.getGlobal("/api/notifications", { limit: 80, offset: 0 });
      const it = (n.items || []).find(x => x.workspaceId && x.workspaceId !== cur && x.refKind === "version" && x.refId)
        || (n.items || []).find(x => x.workspaceId && x.workspaceId !== cur && x.refKind === "demand" && x.refId)
        || (n.items || []).find(x => x.workspaceId && x.workspaceId !== cur && x.refKind && x.refId);
      return it ? { ws: cur, total: (n.items || []).length, item: { kind: it.refKind, ref: it.refId, type: it.type, title: it.title, ws: it.workspaceId, wsName: it.workspaceName } } : { ws: cur, total: (n.items || []).length, sampleWs: [...new Set((n.items || []).map(x => x.workspaceId || ""))].slice(0, 5), item: null };
    })()`);
    R.notes = R.notes || {}; R.notes.crossNotice = cross;
    if (cross.item) {
      await goView(h, "messages"); await idle(h); await sleep(500);
      const clickCross = await h.evaluate(`(() => { const rows = [...document.querySelectorAll("#messagesBody [data-apn]")]; const r = rows.find(b => (b.dataset.apnKind || "") === ${JSON.stringify(cross.item.kind)} && (b.dataset.apnRef || "") === ${JSON.stringify(cross.item.ref)} && (b.dataset.apnWs || "") === ${JSON.stringify(cross.item.ws)}); if (!r) return false; r.click(); return true; })()`);
      await sleep(800);
      const confirmBtn = await h.evaluate(`(() => { const m = document.querySelector(".modal-layer.open"); if (!m) return null; const b = [...m.querySelectorAll("button")].find(x => /切换并打开/.test(x.innerText || "")); if (!b) return { text: (m.innerText || "").slice(0, 120) }; b.click(); return { clicked: true }; })()`);
      check("V12a", "跨空间通知点击 → 先弹切换空间确认", !!clickCross && confirmBtn && confirmBtn.clicked, { clickCross, confirmBtn });
      if (confirmBtn && confirmBtn.clicked) {
        await sleep(3500);
        await h.waitFor(`document.readyState === 'complete' && !!document.body && !!document.body.dataset.view && document.body.dataset.view !== "messages"`, "切空间后重载", 20000).catch(() => {});
        await idle(h, 12000).catch(() => {}); await sleep(1500);
        const sAfter = await snap(h);
        const wsAfter = await curWsId(h);
        const opened = sAfter.view === "version" || sAfter.view === "demands" || !!sAfter.demandModal || !!sAfter.drawer || (sAfter.pill && !sAfter.pill.hidden);
        check("V12b", "确认切换空间后 → 自动打开该通知关联对象", wsAfter === cross.item.ws && opened && sAfter.view !== "messages", { target: cross.item, wsAfter, s: sAfter });
        await h.shot("V12-cross-ws-open.png");
        // 还原到测试前的空间，避免后续回归或人工查看停在别的空间
        await h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");await API.post("/api/workspaces/${cross.ws}/select",{});return 1;})()`);
        await h.call("Page.navigate", { url: BASE + "/#/board" });
        await h.waitFor(`document.readyState === 'complete' && !!document.body && !!document.body.dataset.view`, "恢复空间重载", 20000).catch(() => {});
        await sleep(800);
      }
    }

    R.consoleErrors = h.errors.slice(0, 20);
    R.badApis = h.bad.slice(0, 20);
  } catch (e) {
    failed++; R.fatal = e.message; console.log("FATAL", e.message);
    try { await h.shot("verify-fatal.png"); } catch { /* 忽略 */ }
    R.consoleErrors = h.errors.slice(0, 20); R.badApis = h.bad.slice(0, 20);
  } finally {
    console.log("\nRESULT => checks:", Object.values(R.checks).reduce((a, b) => a + b.length, 0), "failed:", failed, "consoleErr:", h.errors.length, "badApi:", h.bad.length);
    fs.writeFileSync(path.join(OUT, "stage3-verify.json"), JSON.stringify(R, null, 1));
    h.close();
    process.exit(failed ? 1 : 0);
  }
})();
