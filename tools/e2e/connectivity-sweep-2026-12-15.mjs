/* 2026-12-15 跨域连通审计 · 阶段 1：全视图直达巡检 + 样本数据探测
 *   1) 逐个 showView() 进入 router.VIEWS 里的每个视图，记录：正文长度、错误态、
 *      标题/副标题、导航高亮、子导航高亮、hash、耗时、控制台错误与失败 API
 *   2) 探测各域样本数据（项目/工作项/需求/文档/版本/发布计划/发布记录/测试计划/用例/分支/通知），
 *      供阶段 2 真实跨域点击链路使用
 * 运行前需 8081 预览（代理 8080 后端）在线；登录 admin/admin123 或 E2E_WS 指定共享空间。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "SXk01";
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-15-域连通审计";
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-conn-"));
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
      await sleep(250);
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

(async () => {
  const h = await openBrowser(1440, 900);
  const report = { ws: WS, views: {}, data: {}, consoleErrors: [], badApis: [] };
  try {
    await loginAs(h);
    await h.waitFor(`document.body.dataset.layout === "desktop"`, "桌面布局", 8000);

    console.log("\n[A] 全视图直达巡检");
    const keys = await h.evaluate(`import("./js/core/router.js").then(m => Object.keys(m.VIEWS))`);
    console.log("  views:", keys.length, keys.join(","));
    for (const name of keys) {
      const err0 = h.errors.length, bad0 = h.bad.length;
      const t0 = Date.now();
      let enterOk = true, enterErr = "";
      try {
        await h.evaluate(`(async()=>{ const r = await import("./js/core/router.js"); await r.showView(${JSON.stringify(name)}); return document.body.dataset.view; })()`);
      } catch (e) { enterOk = false; enterErr = e.message; }
      /* 等内容真正就绪：无骨架屏、无「加载中」、正文连续两次采样稳定（最多 10s） */
      const waitEnd = Date.now() + 10000;
      let snap = null, lastLen = -1, stable = 0;
      while (Date.now() < waitEnd) {
        snap = await h.evaluate(`(() => {
          const active = document.querySelector(".view.on");
          const txt = active ? (active.innerText || "").trim() : "";
          const errBox = active ? active.querySelector(".hg-view-error") : null;
          const navOn = [...document.querySelectorAll("#sideNav .nav-item.on")].map(b => (b.querySelector(".nl")||{}).textContent || b.getAttribute("title") || "").filter(Boolean);
          const subOn = [...document.querySelectorAll("#subNav .subnav-item.on")].map(b => b.textContent.trim());
          const loading = active ? (active.querySelectorAll(".skel,.skeleton,.skeleton-card,.skeleton-row").length > 0 || /加载中/.test(txt)) : false;
          return {
            view: document.body.dataset.view, hash: location.hash,
            title: (document.getElementById("pageTitleText")||{}).textContent || "",
            sub: (document.getElementById("pageSub")||{}).textContent || "",
            docTitle: document.title,
            txtLen: txt.length, htmlLen: active ? active.innerHTML.length : 0,
            errBox: errBox ? errBox.innerText.replace(/\\s+/g," ").trim().slice(0,120) : "",
            navOn, subOn, loading,
            sample: txt.replace(/\\s+/g, " ").slice(0, 160)
          };
        })()`);
        if (snap && snap.errBox) break;
        const settled = snap && snap.view === name && !snap.loading && snap.txtLen > 0;
        if (settled && snap.txtLen === lastLen) stable++; else stable = 0;
        lastLen = snap ? snap.txtLen : -1;
        if (stable >= 2) break;
        await sleep(300);
      }
      await sleep(200);
      const dur = Date.now() - t0;
      const errs = h.errors.slice(err0).map(s => String(s).slice(0, 200));
      const bads = h.bad.slice(bad0);
      report.views[name] = { ...snap, dur, enterOk, enterErr, errs, bads };
      const flag = (snap && snap.errBox) ? "ERRBOX" : (!enterOk ? "ENTERFAIL" : (snap && snap.txtLen < 20 ? "EMPTY" : "ok"));
      console.log(`  [${flag}] ${name} (${dur}ms) txt=${snap ? snap.txtLen : "-"} nav=${snap ? snap.navOn.join("/") : "-"} sub=${snap ? snap.subOn.join("/") : "-"} hash=${snap ? snap.hash : "-"}${errs.length ? " consoleErr=" + errs.length : ""}${bads.length ? " badApi=" + bads.join(",") : ""}`);
      if (flag !== "ok") await h.shot("sweep-" + name + ".png").catch(() => {});
    }

    console.log("\n[B] 样本数据探测");
    const data = await h.evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const out = {};
      const tryGet = async (key, url, params) => {
        try { const r = await API.get(url, params || undefined); out[key] = r; }
        catch (e) { out[key] = { __error: String(e && e.message || e) }; }
      };
      await tryGet("workspaces", "/api/workspaces");
      await tryGet("reqs", "/api/reqs", { offset: 0, limit: 100 });
      await tryGet("projectSets", "/api/project-sets");
      await tryGet("tasks", "/api/tasks/list", { offset: 0, limit: 20 });
      await tryGet("demands", "/api/demands/page", { offset: 0, limit: 10 });
      await tryGet("docs", "/api/req-docs", { offset: 0, limit: 10 });
      await tryGet("cases", "/api/test-cases", { offset: 0, limit: 10 });
      await tryGet("plans", "/api/test-plans", { offset: 0, limit: 10 });
      await tryGet("notifs", "/api/notifications", { limit: 10 });
      await tryGet("branches", "/api/branches/page", { offset: 0, limit: 10 });
      // 版本 / 发布计划 / 发布记录依赖项目
      const reqs = out.reqs && (Array.isArray(out.reqs) ? out.reqs : (out.reqs.list || out.reqs.items || []));
      const pid = reqs && reqs[0] && reqs[0].id;
      out.__firstProject = pid || "";
      if (pid) {
        await tryGet("versions", "/api/versions", { reqId: pid, includeCovering: 1 });
        await tryGet("releasePlans", "/api/reqs/" + encodeURIComponent(pid) + "/release-plans");
        await tryGet("releaseRecords", "/api/reqs/" + encodeURIComponent(pid) + "/release-records", { limit: 20 });
      }
      return out;
    })()`);
    report.data = data;
    const brief = v => {
      if (!v || v.__error) return v;
      if (Array.isArray(v)) return { len: v.length, firstKeys: v[0] ? Object.keys(v[0]).slice(0, 24) : [] };
      const arrKey = Object.keys(v).find(k => Array.isArray(v[k]));
      return { keys: Object.keys(v).slice(0, 24), arrKey, arrLen: arrKey ? v[arrKey].length : undefined,
        firstKeys: arrKey && v[arrKey][0] ? Object.keys(v[arrKey][0]).slice(0, 26) : undefined };
    };
    for (const k of Object.keys(data)) console.log("  " + k + ":", JSON.stringify(brief(data[k])).slice(0, 420));
    report.consoleErrors = h.errors.slice(0, 20);
    report.badApis = h.bad.slice(0, 20);
  } catch (e) {
    console.log("ERROR", e.message);
    report.fatal = e.message;
    report.consoleErrors = h.errors.slice(0, 20);
    report.badApis = h.bad.slice(0, 20);
  } finally {
    h.close();
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "stage1-sweep.json"), JSON.stringify(report, null, 1));
  console.log("\nwritten", path.join(OUT, "stage1-sweep.json"));
})();
