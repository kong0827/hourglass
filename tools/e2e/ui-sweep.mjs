/* 全站逐页截图走查（桌面 1440 + 移动 390，只读不点击写操作）。
   每个路由等待视图渲染后截图，并记录：控制台异常 / 横向溢出 / 可见控件数 / 空态文案。
   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 \
       node tools/e2e/ui-sweep.mjs [outdir]
   产物：<outdir>/shots/*.png + ui-sweep.json（默认 tools/e2e/shots/ui-sweep） */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = (process.env.E2E_USER || "admin").trim();
const PASS = (process.env.E2E_PASS || "admin123").trim();
const OUT = path.resolve(process.argv[2] || "tools/e2e/shots/ui-sweep");
const SHOTS = path.join(OUT, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
  ].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method){ this.events.push(msg); }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  take(){
    const out = this.events.flatMap(e => {
      if(e.method === "Runtime.exceptionThrown"){
        const d = e.params.exceptionDetails;
        return [{ kind:"exception", msg:((d.exception && d.exception.description) || d.text || "").split("\n")[0] }];
      }
      if(e.method === "Log.entryAdded" && e.params.entry.level === "error") return [{ kind:"console", msg:e.params.entry.text }];
      if(e.method === "Network.responseReceived" && e.params.response.status >= 400)
        return [{ kind:"http", msg:e.params.response.status + " " + (e.params.response.url || "").replace(BASE, "") }];
      return [];
    });
    this.events = [];
    return out;
  }
}
async function connect(port){
  const deadline = Date.now() + 15000;
  let version;
  while(Date.now() < deadline){
    try{ const res = await fetch(`http://127.0.0.1:${port}/json/version`); if(res.ok){ version = await res.json(); break; } }
    catch(e){ /* 等 Chrome */ }
    await sleep(200);
  }
  if(!version) throw new Error("Chrome DevTools 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); });
  return new Cdp(ws);
}

/* 路由清单：与侧栏/子导航一一对应；pre 用于测试页签形态 */
const ROUTES = [
  { k:"mine", hash:"#/mine", view:"mine" },
  { k:"catchup", hash:"#/catchup", view:"catchup" },
  { k:"review", hash:"#/review", view:"review" },
  { k:"demands", hash:"#/demands", view:"demands" },
  { k:"portfolio", hash:"#/portfolio", view:"portfolio", settle:1200 },
  { k:"projects", hash:"#/projects", view:"projects" },
  { k:"project", via:"#/projects", click:'[data-open-project]', view:"project", settle:1200 },
  { k:"phase", hash:"#/phase", view:"phase", settle:1200 },
  { k:"set-versions", hash:"#/set-versions", view:"set-versions", settle:1200 },
  { k:"version-guide", hash:"#/version-guide", view:"version-guide" },
  { k:"version", via:"#/phase", click:'[data-ver-open]', view:"version", settle:1400 },
  { k:"release", hash:"#/release", view:"release", settle:1000 },
  { k:"delivery", hash:"#/delivery", view:"delivery" },
  { k:"board", hash:"#/board", view:"board" },
  { k:"list", hash:"#/list", view:"list" },
  { k:"calendar", hash:"#/calendar", view:"calendar" },
  { k:"gantt", hash:"#/gantt", view:"gantt", settle:1200 },
  { k:"tree", hash:"#/tree", view:"tree" },
  { k:"chain", hash:"#/chain", view:"chain" },
  { k:"workcolumn", hash:"#/workcolumn?col=doing", view:"workcolumn" },
  { k:"canceled", hash:"#/canceled", view:"canceled" },
  { k:"requirements", hash:"#/requirements", view:"requirements" },
  { k:"testcases-bench", hash:"#/testcases", view:"testcases" },
  { k:"testcases-cases", hash:"#/testcases", view:"testcases", pre:'#subNav [data-sub-tab="cases"]', settle:900 },
  { k:"testcases-plans", hash:"#/testcases", view:"testcases", pre:'#subNav [data-sub-tab="plans"]', settle:900 },
  { k:"testcases-report", hash:"#/testcases", view:"testcases", pre:'#subNav [data-sub-tab="report"]', settle:1000 },
  { k:"testcases-defects", hash:"#/testcases", view:"testcases", pre:'#subNav [data-sub-tab="defects"]', settle:900 },
  { k:"branches", hash:"#/branches", view:"branches", settle:900 },
  { k:"analysis", hash:"#/analysis", view:"analysis", settle:1200 },
  { k:"analysis-completions", hash:"#/analysis", view:"analysis", pre:'#analysisTabs [data-analysis-tab="completions"]', settle:1000 },
  { k:"analysis-flow", hash:"#/analysis", view:"analysis", pre:'#analysisTabs [data-analysis-tab="flow"]', settle:1000 },
  { k:"report", hash:"#/report", view:"report", settle:900 },
  { k:"investment", hash:"#/investment", view:"investment" },
  { k:"workload", hash:"#/workload", view:"workload" },
  { k:"risks", hash:"#/risks", view:"risks" },
  { k:"riskregister", hash:"#/riskregister", view:"riskregister" },
  { k:"messages", hash:"#/messages", view:"messages" },
  { k:"settings-space", hash:"#/settings", view:"settings", settle:900 },
  { k:"settings-members", hash:"#/settings", view:"settings", pre:'#setTabs [data-set-tab="members"], [data-set-tab="members"]', settle:900 },
  { k:"settings-visibility", hash:"#/settings", view:"settings", pre:'#setTabs [data-set-tab="visibility"], [data-set-tab="visibility"]', settle:900 },
  { k:"settings-workflow", hash:"#/settings", view:"settings", pre:'#setTabs [data-set-tab="workflow"], [data-set-tab="workflow"]', settle:900 },
  { k:"settings-integration", hash:"#/settings", view:"settings", pre:'#setTabs [data-set-tab="integration"], [data-set-tab="integration"]', settle:900 },
  { k:"settings-data", hash:"#/settings", view:"settings", pre:'#setTabs [data-set-tab="data"], [data-set-tab="data"]', settle:900 },
  { k:"settings-platform", hash:"#/settings", view:"settings", pre:'#setTabs [data-set-tab="platform"], [data-set-tab="platform"]', settle:900 },
  { k:"profile", hash:"#/profile", view:"profile" }
];

async function main(){
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-sweep-"));
  const child = spawn(chrome, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1440,900", "about:blank"
  ], { stdio:"ignore" });

  let cdp, sid, failures = [];
  const report = { base:BASE, time:new Date().toISOString(), pages:[] };
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }catch(e){ await sleep(100); }
    }
    cdp = await connect(port);
    const t = await cdp.send("Target.createTarget", { url:"about:blank" });
    sid = (await cdp.send("Target.attachToTarget", { targetId:t.targetId, flatten:true })).sessionId;
    for(const d of ["Page", "Runtime", "Log", "Network"]) { try{ await cdp.send(d + ".enable", {}, sid); }catch(e){} }
    const call = (m, p) => cdp.send(m, p, sid);
    const ev = async expr => {
      const r = await call("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true });
      if(r.exceptionDetails) throw new Error(((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text || "").split("\n")[0]);
      return r.result ? r.result.value : undefined;
    };
    const waitFor = async (expr, label, timeout = 15000) => {
      const end = Date.now() + timeout;
      while(Date.now() < end){ try{ if(await ev(expr)) return true; }catch(e){} await sleep(150); }
      throw new Error("等待超时：" + label);
    };

    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页", 20000);
    await ev(`(() => {
      const set = (id, v) => { const el = document.getElementById(id); const proto = Object.getPrototypeOf(el);
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles:true })); };
      set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true; })()`);
    await waitFor(`location.pathname.indexOf("/login") === -1 && !!document.body.dataset.view`, "登录", 25000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "初始化", 25000);
    console.log("登录 " + USER + " @ " + BASE);

    /* 首访遮罩（版本 3 分钟指引 / AI 已就绪横幅）会挡住截图：标记已读并关掉当前浮层 */
    await ev(`(() => {
      try{
        localStorage.setItem("sl-tour-v1", "1");
        for(let i = 0; i < localStorage.length; i++){
          const k = localStorage.key(i);
          if(k && k.indexOf("sl-ai-tour-v1:") === 0) localStorage.setItem(k, "1");
        }
      }catch(e){}
      const click = sel => { const b = document.querySelector(sel); if(b){ b.click(); return true; } return false; };
      click("[data-ai-onb-dismiss]"); click("[data-wc-skip]"); click("[data-ai-tour-skip]");
      if(window.closeWelcome) try{ window.closeWelcome(true); }catch(e){}
      return true;
    })()`);
    await sleep(400);
    await ev(`(() => { ["aiOnbMask", "welcomeMask", "aiBanner"].forEach(id => { const el = document.getElementById(id); if(el) el.hidden = true; }); return true; })()`);

    const curWs = await ev(`import("./js/core/state.js").then(({rt}) => rt.currentWs && rt.currentWs.id)`);
    if(curWs !== "SXk01"){
      await ev(`(() => { const b = document.querySelector("#wsSwitch"); if(b) b.click(); return true; })()`);
      await sleep(400);
      await ev(`(() => { const b = document.querySelector('[data-ws="SXk01"]'); if(b) b.click(); return true; })()`);
      await sleep(500);
      await ev(`(() => { const b = document.getElementById("dlgConfirmOk"); if(b) b.click(); return true; })()`);
      await sleep(800);
      await waitFor(`import("./js/core/state.js").then(({rt}) => rt.currentWs && rt.currentWs.id === "SXk01" && rt.reqsLoaded)`, "切换演示空间", 35000).catch(() => {});
    }

    const collect = `(() => {
      const view = document.body.dataset.view;
      const root = document.getElementById("view-" + view);
      const de = document.documentElement;
      const overflow = Math.max(0, de.scrollWidth - de.clientWidth);
      const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
      const ctrls = root ? Array.from(root.querySelectorAll("button,a[href],[role=button],select,input:not([type=hidden])")).filter(vis) : [];
      const wide = root ? Array.from(root.querySelectorAll(":scope > * , .table-wrap, .board, .gantt-scroll, .dc-body, .main-inner")).filter(el => {
        const r = el.getBoundingClientRect(); return r.right > innerWidth + 2 && vis(el);
      }).slice(0, 5).map(el => (el.className && String(el.className).slice(0, 50)) || el.tagName) : [];
      const empty = root ? (root.innerText || "").match(/暂无[^\\n]{0,30}|没有[^\\n]{0,24}|空空如也[^\\n]{0,20}/g) : null;
      return {
        view: view,
        title: (document.getElementById("viewTitle") || {}).textContent || "",
        hash: location.hash,
        ctrlCount: ctrls.length,
        overflow: overflow,
        wide: wide,
        empty: empty ? empty.slice(0, 3) : [],
        bodyText: root ? (root.innerText || "").replace(/\\s+/g, " ").slice(0, 120) : ""
      };
    })()`;

    const shoot = async (file) => {
      const r = await call("Page.captureScreenshot", { format:"png", fromSurface:true });
      fs.writeFileSync(path.join(SHOTS, file), Buffer.from(r.data, "base64"));
    };

    for(const size of [{ tag:"1440", width:1440, height:900, mobile:false }, { tag:"390", width:390, height:844, mobile:true }]){
      await call("Emulation.setDeviceMetricsOverride", { width:size.width, height:size.height, deviceScaleFactor:1, mobile:size.mobile });
      await sleep(400);
      let i = 0;
      for(const r of ROUTES){
        i++;
        const rec = { key:r.k, size:size.tag, optional:!!r.optional };
        try{
          cdp.take();
          if(r.via){
            await ev(`location.hash = ${JSON.stringify(r.via)}`);
            const viaView = r.via.replace(/^#\//, "").split("?")[0];
            await waitFor(`document.body.dataset.view === ${JSON.stringify(viaView)}`, "来源页 " + viaView, 15000);
            await waitFor(`!!document.querySelector(${JSON.stringify(r.click)})`, "入口 " + r.click, 12000);
            await ev(`(() => { const b = document.querySelector(${JSON.stringify(r.click)}); b.scrollIntoView({block:"center"}); b.click(); return true; })()`);
            await waitFor(`document.body.dataset.view === ${JSON.stringify(r.view)}`, "视图 " + r.k, 15000);
          }else{
            await ev(`location.hash = ${JSON.stringify(r.hash)}`);
            await waitFor(`document.body.dataset.view === ${JSON.stringify(r.view)}`, "视图 " + r.k, 15000);
          }
          if(r.pre){
            const clicked = await ev(`(() => { const b = document.querySelector(${JSON.stringify(r.pre)}); if(!b) return false; b.click(); return true; })()`);
            await sleep(700);
            if(!clicked){ rec.note = "页签入口未找到"; }
          }
          await sleep(r.settle || 700);
          /* 个别视图切换会重启首访提示：截图前再收一次 */
          await ev(`(() => { ["aiOnbMask", "welcomeMask", "aiBanner"].forEach(id => { const el = document.getElementById(id); if(el) el.hidden = true; }); return true; })()`);
          await ev(`window.scrollTo(0, 0); true`);
          await sleep(200);
          const info = await ev(collect);
          Object.assign(rec, info);
          const probs = cdp.take();
          if(probs.length) rec.problems = probs.slice(0, 5);
          /* 视图内的加载失败提示与未捕获异常都算失败：静默白屏最容易漏 */
          const errBox = await ev(`!!document.querySelector("#view-" + document.body.dataset.view + " .hg-view-error")`);
          const hard = probs.filter(p => p.kind === "exception");
          if(errBox) rec.error = "视图出现加载失败提示";
          if(!rec.error && hard.length) rec.error = "未捕获异常：" + hard[0].msg.slice(0, 140);
          if(rec.error){
            failures.push(rec);
            console.log("  FAIL " + r.k + " @" + size.tag + " " + rec.error);
          }
          const file = String(i).padStart(2, "0") + "-" + r.k + "-" + size.tag + ".png";
          await shoot(file);
          rec.shot = file;
          if(rec.overflow > 2) console.log("  WARN " + r.k + " @" + size.tag + " 横向溢出 " + rec.overflow + "px " + JSON.stringify(rec.wide));
          else if(!rec.error) console.log("  ok   " + r.k + " @" + size.tag + " 控件 " + rec.ctrlCount);
        }catch(e){
          rec.error = e.message.slice(0, 200);
          failures.push(rec);
          console.log("  FAIL " + r.k + " @" + size.tag + " " + rec.error);
        }
        report.pages.push(rec);
      }
    }
  }finally{
    report.failures = failures;
    fs.writeFileSync(path.join(OUT, "ui-sweep.json"), JSON.stringify(report, null, 2));
    console.log("\n页面 " + report.pages.length + " 个，失败 " + failures.length + " 个");
    console.log("报告：" + path.join(OUT, "ui-sweep.json"));
    try{ cdp && cdp.ws.close(); }catch(e){}
    try{ process.kill(-child.pid, "SIGKILL"); }catch(e){ try{ child.kill("SIGKILL"); }catch(e2){} }
    try{ fs.rmSync(profile, { recursive:true, force:true }); }catch(e){}
  }
}
main().catch(e => { console.error("运行失败：" + (e.stack || e.message)); process.exit(1); });
