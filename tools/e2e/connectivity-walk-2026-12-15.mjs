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

(async () => {
  const h = await openBrowser(1440, 900);
  try {
    await loginAs(h);
    await h.waitFor(`document.body.dataset.layout === "desktop"`, "桌面布局", 8000);

    /* ---------- 取样本对象 ---------- */
    const sample = await h.evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const out = {};
      // 找一条关联字段丰富的工作项
      for (let off = 0; off < 400; off += 100) {
        const page = await API.get("/api/tasks/list", { offset: off, limit: 100 });
        const items = (page && page.items) || [];
        const rich = items.find(t => t.demandId && Array.isArray(t.versionIds) && t.versionIds.length && t.reqDocId && t.reqId && t.branchId)
          || items.find(t => t.demandId && Array.isArray(t.versionIds) && t.versionIds.length && t.reqId);
        if (rich) { out.richTask = rich; break; }
        if (!page.hasMore) break;
      }
      const reqs = await API.get("/api/reqs", { offset: 0, limit: 20 });
      const pid = (reqs.items && reqs.items[0] && reqs.items[0].id) || "";
      out.projectId = pid;
      out.versions = await API.get("/api/versions", { reqId: pid, includeCovering: 1 });
      const n = await API.get("/api/notifications", { limit: 60 });
      out.notifs = (n && n.items) || [];
      return out;
    })()`);
    R.sample = { task: sample.richTask && { id: sample.richTask.id, title: sample.richTask.title, demandId: sample.richTask.demandId, versionIds: sample.richTask.versionIds, reqDocId: sample.richTask.reqDocId },
      projectId: sample.projectId, versions: (sample.versions || []).map(v => ({ id: v.id, name: v.name, reqId: v.reqId })),
      notifKinds: [...new Set((sample.notifs || []).map(n => (n.refTaskId ? "task:" + n.type : (n.refKind || n.type) + (n.type && n.refKind ? ":" + n.type : ""))))] };
    console.log("样本:", JSON.stringify(R.sample).slice(0, 700));

    /* ================= P1 我的工作 → 工作项抽屉 → 关联跨域 ================= */
    console.log("\n[P1] 我的工作 → 工作项抽屉 → 关联跳转");
    await goView(h, "mine"); await idle(h);
    const firstMine = await h.evaluate(`(() => {
      const b = document.querySelector('#mineBody [data-open="task"]') || document.querySelector('#view-mine [data-open="task"]');
      if (!b) return null;
      const o = { kind: b.dataset.open, id: b.dataset.id, title: (b.innerText||"").replace(/\\s+/g," ").trim().slice(0,40) };
      b.click();
      return o;
    })()`);
    await sleep(1500);
    const sMine = await snap(h);
    const mineCrossWs = !!(sMine.modal && /切换/.test(sMine.modal.text));
    check("P1", mineCrossWs ? "我的工作跨空间工作项 → 先弹切换空间确认" : "我的工作列表存在可点工作项并原地开抽屉",
      !!firstMine && (mineCrossWs || !!sMine.drawer), firstMine ? { ...firstMine, snap: sMine } : "未找到 [data-open=task]");
    if (mineCrossWs) {
      await h.evaluate(`(() => { const m=document.querySelector(".modal-layer.open"); if(!m) return; const b=[...m.querySelectorAll("button")].find(x=>/取消/.test(x.innerText||"")); if(b) b.click(); return true; })()`);
      await sleep(250);
    }
    await h.evaluate(`(()=>{ document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); return true; })()`);
    await sleep(300);
    // 关闭可能残留的抽屉
    await h.evaluate(`(()=>{ const d=document.getElementById("taskDrawer"); const c=d&&d.querySelector("[data-drawer-close],.drawer-close,.x,[data-close]"); if(c) c.click(); return true; })()`);
    await sleep(300);

    if (sample.richTask) {
      await goView(h, "board"); await idle(h);
      await h.evaluate(`import("./js/core/task-actions.js").then(m => m.openTaskById(${JSON.stringify(sample.richTask.id)}))`);
      await h.waitFor(`!!document.querySelector("#taskDrawer.on")`, "富样本工作项抽屉打开", 10000).catch(() => {});
      await sleep(500);
      const drawerInfo = await h.evaluate(`(() => {
        const d = document.getElementById("taskDrawer");
        const t = (sel) => [...d.querySelectorAll(sel)].map(x => ({ id: x.getAttribute("data-jump-version") || x.getAttribute("data-jump-project") || x.getAttribute("data-ev-demand") || x.getAttribute("data-ev-doc") || "", text: (x.innerText||"").trim().slice(0,30) }));
        return {
          open: d.classList.contains("on"),
          title: (document.getElementById("taskDrawerTitle")||{}).textContent,
          tabs: [...d.querySelectorAll("[data-drawer-tab]")].map(x => x.textContent.trim()),
          proj: t("[data-jump-project]"), ver: t("[data-jump-version]"),
          demand: t("[data-ev-demand]"), doc: t("[data-ev-doc]"), docOpen: t("[data-ev-doc-open]"),
          goto: t("[data-ev-goto]"), branch: t("[data-jump-branch]")
        };
      })()`);
      check("P1", "富样本工作项抽屉含 项目/版本/需求/文档 关联入口", drawerInfo.proj.length > 0 && drawerInfo.ver.length > 0 && drawerInfo.demand.length > 0 && drawerInfo.doc.length + drawerInfo.docOpen.length > 0, drawerInfo);

      // 需求 chip → 需求详情弹层（不离开当前视图）
      if (drawerInfo.demand.length) {
        await h.evaluate(`document.querySelector("#taskDrawer [data-ev-demand]").click()`);
        await h.waitFor(`!!document.querySelector(".modal-layer.demand-detail.open")`, "需求详情弹层", 10000).catch(() => {});
        await sleep(400);
        const s1 = await snap(h);
        check("P1", "抽屉内点需求 → 原地打开需求详情弹层", !!s1.demandModal && s1.view === "board", s1);
        // 关闭需求弹层
        await h.evaluate(`(() => { const l=document.querySelector(".modal-layer.demand-detail.open"); if(!l) return; const c=l.querySelector("[data-close],.modal-x,.modal-close,button[aria-label*='关闭']"); if(c) c.click(); else l.remove(); return true; })()`);
        await sleep(300);
        const afterClose = await snap(h);
        check("P1", "关闭需求弹层后工作项抽屉仍在", !!afterClose.drawer, afterClose);
      }

      // 版本 chip → 版本详情页 + 后退行为
      if (drawerInfo.ver.length) {
        const before = await snap(h);
        await h.evaluate(`document.querySelector("#taskDrawer [data-jump-version]").click()`);
        await h.waitFor(`document.body.dataset.view === "version"`, "跳到版本详情", 12000).catch(() => {});
        await idle(h, 10000); await sleep(400);
        const s2 = await snap(h);
        const vBody = await h.evaluate(`(() => { const b=document.getElementById("versionBody"); return { txt:(b&&b.innerText||"").replace(/\\s+/g," ").slice(0,120), len:(b&&b.innerText||"").length }; })()`);
        check("P1", "抽屉点版本 → 落到版本详情（带 id）", s2.view === "version" && /[?&]id=/.test(s2.hash) && vBody.len > 100, { s2, vBody });
        await h.shot("P1-version-from-drawer.png");
        R.notes = R.notes || {};
        R.notes.drawerToVersion = { from: before, to: s2, versionText: vBody };
        await h.evaluate(`history.back(); true`);
        await sleep(900); await idle(h, 8000).catch(() => {});
        const s3 = await snap(h);
        check("P1", "浏览器后退从版本详情回到来源视图", s3.view === "board", s3);
        const drawerBack = await h.evaluate(`(() => { const d=document.getElementById("taskDrawer"); return { open: !!(d && d.classList.contains("on")), hash: location.hash }; })()`);
        R.notes.drawerAfterBack = { s3, drawerBack };
        // 再开一次抽屉测项目 chip
        await h.evaluate(`import("./js/core/task-actions.js").then(m => m.openTaskById(${JSON.stringify(sample.richTask.id)}))`);
        await sleep(700);
        const hasProj = await h.evaluate(`!!document.querySelector("#taskDrawer [data-jump-project]")`);
        if (hasProj) {
          await h.evaluate(`document.querySelector("#taskDrawer [data-jump-project]").click()`);
          await h.waitFor(`document.body.dataset.view === "project"`, "跳到项目驾驶舱", 12000).catch(() => {});
          await idle(h, 10000); await sleep(400);
          const s4 = await snap(h);
          check("P1", "抽屉点项目 → 落到项目驾驶舱（带 ?id）", s4.view === "project" && /[?&]id=/.test(s4.hash), s4);
          await h.evaluate(`history.back(); true`); await sleep(700);
        }
      }
      // 关联 tab 内容
      await h.evaluate(`(() => { const d=document.getElementById("taskDrawer");  const t=d&&d.querySelector('[data-drawer-tab="rel"]'); if(t) t.click(); return true; })()`);
      await sleep(500);
      const relTab = await h.evaluate(`(() => {
        const d=document.getElementById("taskDrawer"); if(!d) return null;
        const rel=document.getElementById("paneRel");
        return { tabsOpen: d.innerHTML.indexOf("关联") >= 0, relLen: rel ? rel.innerText.length : 0, relText: rel ? rel.innerText.replace(/\\s+/g," ").slice(0,220) : "" };
      })()`);
      check("P1", "工作项抽屉「关联」页签有内容", !!relTab && relTab.relLen > 20, relTab);
      await h.evaluate(`(()=>{ const d=document.getElementById("taskDrawer"); const c=d&&d.querySelector("[data-drawer-close],.drawer-close,[data-close]"); if(c) c.click(); document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); return true; })()`);
      await sleep(300);
    }

    /* ================= P2 列表视图行内 chips ================= */
    console.log("\n[P2] 列表视图行内关联 chips");
    await goView(h, "list"); await idle(h); await sleep(400);
    const listChips = await h.evaluate(`(() => {
      const v=document.getElementById("view-list");
      const cnt = s => [...v.querySelectorAll(s)].filter(x=>x.getBoundingClientRect().width>0).length;
      return { proj: cnt("[data-jump-project]"), ver: cnt("[data-jump-version]"), dem: cnt("[data-jump-demand]"), rows: cnt(".lt-row,tr") };
    })()`);
    check("P2", "列表行内渲染 项目/版本/需求 跳转入口", listChips.proj > 0 && (listChips.ver > 0 || listChips.dem > 0), listChips);
    if (listChips.ver > 0) {
      await h.evaluate(`[...document.querySelectorAll("#view-list [data-jump-version]")].find(x=>x.getBoundingClientRect().width>0).click()`);
      await h.waitFor(`document.body.dataset.view === "version"`, "列表 → 版本详情", 12000).catch(() => {});
      await idle(h, 10000); await sleep(400);
      const s = await snap(h);
      check("P2", "列表版本 chip → 版本详情（带 id 且正文加载）", s.view === "version" && /[?&]id=/.test(s.hash) && await h.evaluate(`(document.getElementById("versionBody")||{}).innerText.length > 100`), s);
      R.notes = R.notes || {};
      R.notes.listToVersion = s;
      await h.shot("P2-list-to-version.png");
      await h.evaluate(`history.back(); true`); await sleep(800);
      const back = await snap(h);
      check("P2", "浏览器后退回到列表且列表仍有内容", back.view === "list" && await h.evaluate(`(document.getElementById("view-list")||{}).innerText.length > 200`), back);
    }
    if (listChips.proj > 0) {
      await h.evaluate(`[...document.querySelectorAll("#view-list [data-jump-project]")].find(x=>x.getBoundingClientRect().width>0).click()`);
      await h.waitFor(`document.body.dataset.view === "project"`, "列表 → 项目驾驶舱", 12000).catch(() => {});
      await idle(h, 10000); await sleep(400);
      const s = await snap(h);
      check("P2", "列表项目 chip → 项目驾驶舱（?id 且正文加载）", s.view === "project" && /[?&]id=/.test(s.hash) && await h.evaluate(`(document.getElementById("projectBody")||{}).innerText.length > 100`), s);
      await h.evaluate(`history.back(); true`); await sleep(700);
    }

    /* ================= P3 需求池详情 → 关联 → 返回来源 ================= */
    console.log("\n[P3] 需求池详情 → 跨模块 + 返回来源");
    await goView(h, "demands"); await idle(h); await sleep(500);
    const demOpened = await h.evaluate(`(() => {
      const b = document.querySelector("#demandsPage [data-dem-detail], #demandsPage [data-dem-card], #demandsPage [data-dem-row]");
      if(!b) return null;
      const id = b.dataset.demDetail || b.dataset.demCard || b.dataset.demRow || "";
      b.click(); return { id, attr: Object.keys(b.dataset).join(",") };
    })()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.demand-detail.open")`, "需求详情弹层", 10000).catch(() => {});
    await sleep(500);
    const demModal = await snap(h);
    check("P3", "需求池点击需求行 → 打开需求详情", !!demModal.demandModal, { demOpened, demModal });
    const demRel = await h.evaluate(`(() => {
      const l = document.querySelector(".modal-layer.demand-detail.open"); if(!l) return null;
      const tab = l.querySelector('[data-dem-tab="rel"]'); if(tab) tab.click();
      const c = s => l.querySelectorAll(s).length;
      const openTasks = [...l.querySelectorAll("[data-open-task]")].map(x=>({id:x.dataset.openTask,text:(x.innerText||"").trim().slice(0,24)}));
      const docBtns = [...l.querySelectorAll("[data-dem-doc-open]")].map(x=>({id:x.dataset.demDocOpen,text:(x.innerText||"").trim().slice(0,24)}));
      return { docs: c("[data-dem-doc-open]"), cases: c("[data-dem-cases]"), openTasks: openTasks.slice(0,3), docBtns: docBtns.slice(0,3) };
    })()`);
    await sleep(400);
    check("P3", "需求详情「关联」页签有 文档/用例/工作项 入口", !!demRel && (demRel.docs + demRel.cases + demRel.openTasks.length > 0), demRel);
    if (demRel && demRel.cases > 0) {
      await h.evaluate(`document.querySelector(".modal-layer.demand-detail.open [data-dem-cases]").click()`);
      await h.waitFor(`document.body.dataset.view === "testcases"`, "需求 → 用例覆盖", 12000).catch(() => {});
      await idle(h, 10000); await sleep(600);
      const s = await snap(h);
      check("P3", "需求 → 用例覆盖页（testcases）且出现返回来源胶囊", s.view === "testcases" && !!s.pill && !s.pill.hidden, s);
      await h.shot("P3-demand-to-coverage.png");
      R.notes = R.notes || {};
      R.notes.demandToCoverage = s;
      if (s.pill && !s.pill.hidden) {
        await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
        await h.waitFor(`document.body.dataset.view === "demands" && !!document.querySelector(".modal-layer.demand-detail.open")`, "返回需求详情", 12000).catch(() => {});
        await sleep(600);
        const back = await snap(h);
        check("P3", "点返回来源 → 回到需求池并重开该需求详情", back.view === "demands" && !!back.demandModal, back);
      }
    }
    // 文档打开：若存在
    if (demRel && demRel.docs > 0) {
      const stillOpen = await h.evaluate(`!!document.querySelector(".modal-layer.demand-detail.open")`);
      if (!stillOpen) {
        await h.evaluate(`(() => { const b=document.querySelector("#demandsPage [data-dem-detail], #demandsPage [data-dem-card]"); if(b) b.click(); return true; })()`);
        await sleep(800);
        await h.evaluate(`(() => { const t=document.querySelector(".modal-layer.demand-detail.open [data-dem-tab='rel']"); if(t) t.click(); return true; })()`);
        await sleep(500);
      }
      await h.evaluate(`(() => { const b=document.querySelector(".modal-layer.demand-detail.open [data-dem-doc-open]"); if(b) b.click(); return true; })()`);
      await h.waitFor(`document.body.dataset.view === "requirements"`, "需求 → 文档", 12000).catch(() => {});
      await idle(h, 10000); await sleep(600);
      const s = await snap(h);
      const docState = await h.evaluate(`(() => {
        const v=document.getElementById("view-requirements");
        return { txt:(v.innerText||"").replace(/\\s+/g," ").slice(0,120), len:(v.innerText||"").length, editor:!!v.querySelector(".vditor,.vditor-ir,.req-editor,.reqdoc-read,.rrd"), hash:location.hash };
      })()`);
      check("P3", "需求 → 文档（requirements）且出现返回来源胶囊", s.view === "requirements" && !!s.pill && !s.pill.hidden && docState.len > 80, { s, docState });
      if (s.pill && !s.pill.hidden) {
        await h.shot("P3-demand-to-doc.png");
        await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
        await h.waitFor(`document.body.dataset.view === "demands" && !!document.querySelector(".modal-layer.demand-detail.open")`, "返回需求详情", 12000).catch(() => {});
        await sleep(500);
        const back = await snap(h);
        check("P3", "文档点返回来源 → 回到需求池并重开需求详情", back.view === "demands" && !!back.demandModal, back);
      }
    }
    await h.evaluate(`(() => { const l=document.querySelector(".modal-layer.demand-detail.open"); if(l){ const c=l.querySelector("[data-close],.modal-x,.modal-close,button[aria-label*='关闭']"); if(c) c.click(); else l.remove(); } return true; })()`);
    await sleep(300);

    /* ================= P4 版本详情链路 ================= */
    console.log("\n[P4] 版本详情页签与上下游入口");
    const ver = (sample.versions || []).find(v => v.status === "active") || (sample.versions || [])[0];
    if (ver) {
      const vhash = "#/version?id=" + encodeURIComponent(ver.id) + "&reqId=" + encodeURIComponent(ver.reqId || sample.projectId);
      await goView(h, "version", vhash); await idle(h, 12000); await sleep(500);
      const vSnap = await h.evaluate(`(() => {
        const body = document.getElementById("versionBody");
        const tabs = [...document.querySelectorAll("#view-version [data-vd-tab]")].filter(x=>x.getBoundingClientRect().width>0).map(x=>({k:x.dataset.vdTab,l:x.innerText.trim()}));
        const tools = [...document.querySelectorAll("#view-version [data-vd-tool]")].filter(x=>x.getBoundingClientRect().width>0).map(x=>x.dataset.vdTool);
        return { hash:location.hash, title:(document.getElementById("pageTitleText")||{}).textContent, len:(body&&body.innerText||"").length,
          sample:(body&&body.innerText||"").replace(/\\s+/g," ").slice(0,120), tabs, tools,
          health:!!document.querySelector("#view-version [data-vd-health]"), branches:!!document.querySelector("#view-version [data-vd-branches]") };
      })()`);
      check("P4", "版本详情深链直达并加载正文", vSnap.len > 150 && vSnap.tabs.length > 0, vSnap);
      // 逐个页签切换
      const tabRes = [];
      for (const t of vSnap.tabs) {
        await h.evaluate(`(() => { const b=[...document.querySelectorAll("#view-version [data-vd-tab]")].find(x=>x.dataset.vdTab===${JSON.stringify(t.k)} && x.getBoundingClientRect().width>0); if(b) b.click(); return true; })()`);
        await idle(h, 8000).catch(() => {}); await sleep(450);
        const r = await h.evaluate(`(() => { const b=document.getElementById("versionBody"); return { k:${JSON.stringify(t.k)}, len:(b&&b.innerText||"").length, hash:location.hash, err:!!document.querySelector("#view-version .hg-view-error"), txt:(b&&b.innerText||"").replace(/\\s+/g," ").slice(0,90) }; })()`);
        tabRes.push(r);
      }
      check("P4", "版本详情各页签均可切换且有内容", tabRes.every(r => r.len > 40 && !r.err), tabRes);
      await h.evaluate(`(() => { history.replaceState(null,"",${JSON.stringify(vhash)}); return true; })()`);
      await h.evaluate(`(async()=>{ const m = await import("./js/views/version.js"); return true; })()`);
      await goView(h, "version", vhash); await idle(h, 10000); await sleep(400);
      // 上游入口
      const vUp = await h.evaluate(`(() => {
        const vis = el => { const r=el.getBoundingClientRect(); return r.width>0 && r.height>0; };
        const links = [...document.querySelectorAll("#view-version button, #view-version a")].filter(vis).map(b => ({ t:(b.innerText||"").replace(/\\s+/g," ").trim().slice(0,18), a:Object.keys(b.dataset).join(",") })).filter(x=>x.t && x.t.length<=14);
        return { health:!!document.querySelector("#view-version [data-vd-health]"), branches:!!document.querySelector("#view-version [data-vd-branches]"), links: links.slice(0,40) };
      })()`);
      R.notes = R.notes || {};
      R.notes.versionButtons = vUp;
      if (vUp.health) {
        await h.evaluate(`document.querySelector("#view-version [data-vd-health]").click()`);
        await h.waitFor(`document.body.dataset.view === "health"`, "版本 → 链路体检", 12000).catch(() => {});
        await idle(h, 10000); await sleep(500);
        const s = await snap(h);
        check("P4", "版本 → 链路体检，带 reqId/versionId 且返回胶囊回版本", s.view === "health" && /versionId=/.test(s.hash) && !!s.pill && !s.pill.hidden, s);
        if (s.pill && !s.pill.hidden) {
          await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
          await h.waitFor(`document.body.dataset.view === "version"`, "返回版本", 12000).catch(() => {});
          await idle(h, 8000); await sleep(500);
          const back = await snap(h);
          check("P4", "链路体检返回来源 → 回到同一版本详情", back.view === "version" && back.hash.indexOf(ver.id) >= 0, back);
        }
      }
      if (vUp.branches) {
        await h.evaluate(`document.querySelector("#view-version [data-vd-branches]").click()`);
        await h.waitFor(`document.body.dataset.view === "branches"`, "版本 → 分支", 12000).catch(() => {});
        await idle(h, 10000); await sleep(500);
        const s = await snap(h);
        check("P4", "版本 → 分支，带 project/version 且返回胶囊回版本", s.view === "branches" && /project=/.test(s.hash) && /version=/.test(s.hash) && !!s.pill && !s.pill.hidden, s);
        if (s.pill && !s.pill.hidden) {
          await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
          await h.waitFor(`document.body.dataset.view === "version"`, "返回版本", 12000).catch(() => {});
          await sleep(500);
          const back = await snap(h);
          check("P4", "分支返回来源 → 回到同一版本详情", back.view === "version" && back.hash.indexOf(ver.id) >= 0, back);
        }
      }
      // 版本页的 记录发布 / 发布 页签里的跳转：检查页面内 data-jump 链接
      const vJumps = await h.evaluate(`(() => {
        const v=document.getElementById("view-version");
        const q=s=>v.querySelectorAll(s).length;
        return { jp:q("[data-jump-project]"), jv:q("[data-jump-version]"), jd:q("[data-jump-demand]"), jdoc:q("[data-jump-doc]"), jtask:q("[data-jump-task]"), jcase:q("[data-jump-case]"), ot:q("[data-open-task]") };
      })()`);
      R.notes.versionJumps = vJumps;
    }

    /* ================= P5 通知中心跨对象深链 ================= */
    console.log("\n[P5] 通知中心 → 各类型对象深链");
    await goView(h, "messages"); await idle(h); await sleep(500);
    const msgItems = await h.evaluate(`(() => {
      const rows = [...document.querySelectorAll("#messagesBody [data-apn]")].map((b,i)=>({
        i, kind:b.dataset.apnKind||"", ref:b.dataset.apnRef||"", task:b.dataset.apnTask||"", type:b.dataset.apnType||"", sub:b.dataset.apnSub||"", ws:b.dataset.apnWs||"",
        text:(b.innerText||"").replace(/\\s+/g," ").trim().slice(0,42)
      })).filter(x => x.text.length > 2);
      return rows;
    })()`);
    R.notes = R.notes || {};
    R.notes.msgRows = msgItems.slice(0, 24);
    console.log("  通知行:", JSON.stringify(msgItems.slice(0, 12)).slice(0, 900));
    check("P5", "通知中心列表渲染可点通知项", msgItems.length > 0, { count: msgItems.length, sample: msgItems.slice(0, 3) });
    const distinct = [];
    const seen = {};
    for (const m of msgItems) {
      const key = m.task ? "task" : (m.kind || m.type || "?");
      if (!seen[key] && m.ref && m.kind !== "mywork" || (m.task && !seen.task)) { seen[key] = 1; distinct.push({ ...m, key }); }
      if (distinct.length >= 5) break;
    }
    // 若没捕获到有 ref 的，再取第一条
    if (!distinct.length && msgItems.length) distinct.push({ ...msgItems[0], key: "first" });
    for (const m of distinct) {
      await goView(h, "messages"); await idle(h); await sleep(350);
      await h.evaluate(`(() => { const rows=[...document.querySelectorAll("#messagesBody [data-apn]")]; const j=rows.find(b => (b.dataset.apnTask||"")===${JSON.stringify(m.task)} && (b.dataset.apnKind||"")===${JSON.stringify(m.kind)} && (b.dataset.apnRef||"")===${JSON.stringify(m.ref)}); (j||rows[${m.i}]||rows[0]).click(); return true; })()`);
      await sleep(2200); await idle(h, 8000).catch(() => {});
      const s = await snap(h);
      /* 跨空间通知会先弹确认框（切换并打开）：弹出即算有落点，但别真的切换（会整页重载） */
      const confirmSwitch = !!(s.modal && /切换/.test(s.modal.text));
      const targetOpened = confirmSwitch || (s.view !== "messages") || !!s.drawer || !!s.demandModal || (s.pill && !s.pill.hidden);
      check("P5", "通知项「" + m.key + "」点击后有落点" + (confirmSwitch ? "（跨空间先确认）" : ""), targetOpened, { item: m, result: s });
      if (confirmSwitch) {
        await h.evaluate(`(() => { const m=document.querySelector(".modal-layer.open"); if(!m) return; const b=[...m.querySelectorAll("button")].find(x=>/取消/.test(x.innerText||"")); if(b) b.click(); else m.remove(); return true; })()`);
        await sleep(250);
      }
      if (!targetOpened) await h.shot("P5-notif-" + m.key.replace(/[^a-z_]/gi, "") + ".png");
    }
    // 到期事项入口
    await goView(h, "messages"); await idle(h); await sleep(300);
    const dueClick = await h.evaluate(`(() => { const b=document.querySelector("#messagesBody [data-msg-due]"); if(!b) return null; b.click(); return true; })()`);
    await sleep(800);
    const dueState = await h.evaluate(`(() => ({ txt:(document.getElementById("messagesBody").innerText||"").replace(/\\s+/g," ").slice(0,140) }))()`);
    check("P5", "通知中心「到期事项」入口可切且列出待办", !!dueClick && !/无法|失败/.test(dueState.txt), dueState);

    /* ================= P6 洞察域下钻 ================= */
    console.log("\n[P6] 洞察域下钻");
    await goView(h, "risks"); await idle(h); await sleep(400);
    const riskRes = await h.evaluate(`(() => {
      const b=document.querySelector("#view-risks [data-risk-open]");
      if(!b) return null;
      const id=b.dataset.riskOpen, txt=(b.innerText||"").trim().slice(0,30);
      b.click(); return { id, txt };
    })()`);
    await sleep(1200);
    const sRisk = await snap(h);
    check("P6", "逾期与阻塞点工作项 → 原地开工作项抽屉", !!riskRes && !!sRisk.drawer && sRisk.view === "risks", { riskRes, sRisk });
    await h.evaluate(`(()=>{ document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); const d=document.getElementById("taskDrawer"); const c=d&&d.querySelector("[data-drawer-close],.drawer-close,[data-close]"); if(c) c.click(); return true; })()`);
    await sleep(300);
    await goView(h, "workload"); await idle(h); await sleep(700);
    await h.waitFor(`document.querySelectorAll("#workloadBody [data-member-open]").length > 0`, "负载成员卡", 10000).catch(() => {});
    const wlRes = await h.evaluate(`(() => {
      const q=s=>[...document.querySelectorAll(s)].filter(x=>x.getBoundingClientRect().width>0).length;
      return { jp:q("#view-workload [data-jump-project]"), portfolio:q("[data-workload-portfolio]"), members:q("#workloadBody [data-member-open]"), text:(document.getElementById("view-workload")||{}).innerText ? document.getElementById("view-workload").innerText.replace(/\\s+/g," ").slice(0,100) : "" };
    })()`);
    R.notes = R.notes || {};
    R.notes.workload = wlRes;
    check("P6", "成员负载页有成员卡与「看全周期」入口", wlRes.members > 0 && wlRes.portfolio > 0, wlRes);
    if (wlRes.members > 0) {
      await h.evaluate(`document.querySelector("#workloadBody [data-member-open]").click()`);
      await h.waitFor(`!!document.querySelector("#workloadBody [data-member-back]") || !!document.querySelector("#workloadBody [data-open-task]")`, "成员工作台", 10000).catch(() => {});
      await sleep(600);
      const memRes = await h.evaluate(`(() => {
        const q=s=>[...document.querySelectorAll("#workloadBody "+s)].filter(x=>x.getBoundingClientRect().width>0).length;
        return { tasks:q("[data-open-task]"), jp:q("[data-jump-project]"), back:q("[data-member-back]"), text:(document.getElementById("workloadBody")||{}).innerText ? document.getElementById("workloadBody").innerText.replace(/\\s+/g," ").slice(0,100) : "" };
      })()`);
      check("P6", "成员卡 → 成员工作台含工作项与项目 chip", memRes.tasks > 0 && (memRes.jp > 0 || memRes.back > 0), memRes);
      if (memRes.jp > 0) {
        await h.evaluate(`[...document.querySelectorAll("#workloadBody [data-jump-project]")].find(x=>x.getBoundingClientRect().width>0).click()`);
        await h.waitFor(`document.body.dataset.view === "project"`, "负载 → 项目驾驶舱", 10000).catch(() => {});
        await idle(h, 10000).catch(() => {}); await sleep(500);
        const s = await snap(h);
        check("P6", "成员工作台项目 chip → 项目驾驶舱", s.view === "project" && /id=/.test(s.hash), s);
      }
      await goView(h, "workload"); await idle(h); await sleep(700);
      const pf = await h.evaluate(`(() => { const b=[...document.querySelectorAll("[data-workload-portfolio]")].find(x=>x.getBoundingClientRect().width>0); if(!b) return false; b.click(); return true; })()`);
      await h.waitFor(`document.body.dataset.view === "portfolio"`, "负载 → 组合概览", 10000).catch(() => {});
      await sleep(500);
      const sp = await snap(h);
      check("P6", "成员负载页「看全周期」→ 组合概览", !!pf && sp.view === "portfolio", sp);
    }

    /* ================= P7 测试域 ================= */
    console.log("\n[P7] 测试域页签与跳转");
    await goView(h, "testcases"); await idle(h); await sleep(500);
    const tcTabs = [];
    for (const tab of ["bench", "cases", "plans", "report", "defects"]) {
      const clicked = await h.evaluate(`(() => { const b=document.querySelector('#subNav [data-sub-view="testcases"][data-sub-tab=${JSON.stringify(tab)}]'); if(!b) return false; b.click(); return true; })()`);
      await idle(h, 8000).catch(() => {}); await sleep(550);
      const r = await h.evaluate(`(() => { const v=document.getElementById("view-testcases"); const q=s=>v.querySelectorAll(s).length; return { tab:${JSON.stringify(tab)}, clicked:${JSON.stringify(clicked)}, len:(v.innerText||"").length, txt:(v.innerText||"").replace(/\\s+/g," ").slice(0,90), jt:q("[data-jump-task]"), jd:q("[data-jump-demand]"), jv:q("[data-jump-version]"), jc:q("[data-jump-case]"), err:!!v.querySelector(".hg-view-error") }; })()`);
      tcTabs.push(r);
    }
    check("P7", "测试五页签均可切换并有内容", tcTabs.every(r => r.len > 60 && !r.err), tcTabs);
    // defects tab 中的 chips 跳跃（若存在）
    await h.evaluate(`(() => { const b=document.querySelector('#subNav [data-sub-view="testcases"][data-sub-tab="defects"]'); if(b) b.click(); return true; })()`);
    await idle(h, 8000).catch(() => {}); await sleep(500);
    const defChip = await h.evaluate(`(() => {
      const v=document.getElementById("view-testcases");
      const c=v.querySelector("[data-jump-task]");
      if(!c) return null;
      const info={ id:c.getAttribute("data-jump-task"), text:(c.innerText||"").trim().slice(0,24), cls:c.className };
      c.click(); return info;
    })()`);
    if (defChip) {
      await sleep(1200);
      const s = await snap(h);
      check("P7", "缺陷页任务 chip → 原地打开工作项抽屉", !!s.drawer && s.view === "testcases", { defChip, s });
      await h.evaluate(`(()=>{ document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); const d=document.getElementById("taskDrawer"); const c=d&&d.querySelector("[data-drawer-close],.drawer-close,[data-close]"); if(c) c.click(); return true; })()`);
    } else {
      check("P7", "缺陷页存在可点的任务 chip", false, "未找到 [data-jump-task]（可能当前筛选无缺陷行）");
      await h.shot("P7-defects-no-chip.png");
    }

    /* ================= P8 工作项子视图切换 ================= */
    console.log("\n[P8] 工作项子视图切换");
    await goView(h, "board"); await idle(h); await sleep(300);
    const subRes = [];
    for (const v of ["list", "calendar", "gantt", "tree", "chain", "trash", "board"]) {
      const clicked = await h.evaluate(`(() => { const b=document.querySelector('#subNav [data-sub-view=${JSON.stringify(v)}]'); if(!b) return false; b.click(); return true; })()`);
      if (v === "chain") {
        await h.waitFor(`(() => { const m=document.getElementById("chainMeta"); const t=document.getElementById("chainBody"); return m && /已加载/.test(m.innerText||"") && t && !t.querySelector(".skel,.skeleton,.skeleton-row") && ((t.innerText||"").length>30); })()`, "影响链渲染", 12000).catch(() => {});
      }
      await idle(h, 8000).catch(() => {}); await sleep(500);
      const r = await h.evaluate(`(() => { const a=document.querySelector(".view.on"); const cm=document.getElementById("chainMeta"); return { want:${JSON.stringify(v)}, view:document.body.dataset.view, clicked:${JSON.stringify(clicked)}, len:a?(a.innerText||"").length:0, hash:location.hash, on:(document.querySelector("#subNav .subnav-item.on")||{}).innerText||"", chainMeta: cm ? (cm.innerText||"").trim() : "", txt:a?((a.innerText||"").replace(/\\s+/g," ").slice(0,80)):"" }; })()`);
      subRes.push(r);
    }
    R.notes = R.notes || {};
    R.notes.subRes = subRes;
    check("P8", "工作项子导航（列表/日历/甘特/层级/影响链/回收站/看板）均可切换", subRes.every(r => r.view === r.want && r.len > 40 && r.clicked && r.on.trim().length > 0), subRes);

    /* ================= P9 链路体检跳转 ================= */
    console.log("\n[P9] 链路体检缺口跳转");
    await goView(h, "health"); await idle(h, 12000); await sleep(500);
    const healthBtns = await h.evaluate(`(() => {
      const v=document.getElementById("healthBody") || document.getElementById("view-health");
      const q=s=>[...v.querySelectorAll(s)].length;
      return { req:q("[data-ch-open-req]"), ver:q("[data-ch-open-version]"), kase:q("[data-ch-open-case]"), jump:q("[data-jump-task],[data-jump-doc],[data-jump-demand],[data-jump-version]"), len:(v.innerText||"").length };
    })()`);
    R.notes = R.notes || {};
    R.notes.health = healthBtns;
    check("P9", "链路体检页有缺口跳转入口", (healthBtns.req + healthBtns.ver + healthBtns.kase + healthBtns.jump) > 0, healthBtns);
    if (healthBtns.jump > 0) {
      await h.evaluate(`(() => { const v=document.getElementById("healthBody") || document.getElementById("view-health"); const b=v.querySelector("[data-jump-task],[data-jump-doc],[data-jump-demand],[data-jump-version]"); if(b) b.click(); return true; })()`);
      await sleep(1500); await idle(h, 8000).catch(() => {});
      const s = await snap(h);
      check("P9", "链路体检缺口 chip 可跳到对象", s.view !== "health" || !!s.drawer || !!s.demandModal, s);
    }
    if (healthBtns.req > 0) {
      await goView(h, "health"); await idle(h, 10000); await sleep(500);
      const beforeHealth = await snap(h);
      const btnInfo = await h.evaluate(`(() => { const b=document.querySelector("[data-ch-open-req]"); if(!b) return null; const o={ text:(b.innerText||"").trim(), ver:b.hasAttribute("data-ch-open-version"), case:b.hasAttribute("data-ch-open-case") }; b.click(); return o; })()`);
      await sleep(1600); await idle(h, 8000).catch(() => {});
      const s = await snap(h);
      const landed = (s.view !== "health" && s.view !== "messages") || !!s.drawer || !!s.demandModal || (s.pill && !s.pill.hidden);
      check("P9", "链路体检缺口入口点击后有落点（版本/用例/抽屉）", landed, { btnInfo, before: beforeHealth.hash, after: s });
      if (s.pill && !s.pill.hidden) {
        await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
        await h.waitFor(`document.body.dataset.view === "health"`, "返回链路体检", 10000).catch(() => {});
        await idle(h, 10000).catch(() => {}); await sleep(500);
        const back = await snap(h);
        const sameScope = back.hash === beforeHealth.hash;
        check("P9", "链路体检「返回 链路体检」保留原查询范围（版本身份）", sameScope, { before: beforeHealth.hash, after: back.hash, s: back });
        await h.shot("P9-health-return.png");
      }
    }

    R.consoleErrors = h.errors.slice(0, 20);
    R.badApis = h.bad.slice(0, 20);
  } catch (e) {
    failed++;
    R.fatal = e.message;
    console.log("FATAL", e.message);
    try { await h.shot("stage2-fatal.png"); } catch { /* 忽略 */ }
    R.consoleErrors = h.errors.slice(0, 20);
    R.badApis = h.bad.slice(0, 20);
  } finally {
    h.close();
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "stage2-walk.json"), JSON.stringify(R, null, 1));
  console.log("\nRESULT => checks:", Object.values(R.checks).flat().length, "failed:", failed, "consoleErr:", (R.consoleErrors||[]).length, "badApi:", (R.badApis||[]).length);
  console.log("written", path.join(OUT, "stage2-walk.json"));
  process.exit(failed ? 1 : 0);
})();
