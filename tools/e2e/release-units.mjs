/* 发布单元只读聚合走查：版本列表按同仓库项目分组、项目列表仓库列、项目集行发布单元数。
   只读走查：不写业务数据；/api/repos 用页面内 fetch mock 注入同仓绑定，
   绑定对象在运行时从真实项目列表里挑，不依赖演示库固定项目 ID。

   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=zhoujinsong E2E_PASS=admin123 \
       E2E_SHOT_DIR=/tmp/hourglass-release-units node tools/e2e/release-units.mjs
   本地演示库用 zhoujinsong/admin123；默认账号 admin/123456。需要本机 Chrome / Chromium。 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "123456";
const WS = process.env.E2E_WS || "SXk01";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-release-units-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function assert(cond, msg){ if(!cond) throw new Error(msg); }
function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium", "google-chrome", "chromium"].filter(Boolean)){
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

/* 页面内 mock：/api/repos 返回运行时合成的同仓绑定。
   优先找带拆分容器的项目集：只给容器绑定仓库，成员项目靠同集推导并入；
   另挑两个集外项目共用一个仓库；其余项目保持未绑定。 */
const MOCK_SOURCE = `
(function(){
  var orig = window.fetch;
  function ok(data){
    return new Response(JSON.stringify({ code:0, message:"ok", data:data }),
      { status:200, headers:{ "Content-Type":"application/json" } });
  }
  function repo(p, ref, name){
    return { id:"mock-" + p.id, reqId:p.id, repoUrl:"https://git.example.com", projectRef:ref,
      name:name, provider:"gitlab" };
  }
  window.fetch = function(input, init){
    var url = typeof input === "string" ? input : ((input && input.url) || "");
    var method = (init && init.method) || "GET";
    if(method === "PUT" && url.indexOf("/api/list-preferences/") !== -1){
      var body = {};
      try{ body = JSON.parse((init && init.body) || "{}"); }catch(e){}
      return Promise.resolve(ok(body));
    }
    if(method !== "GET" || url.indexOf("/api/repos") === -1) return orig.apply(this, arguments);
    var reqUrl = url.replace(/\\/api\\/repos(\\?|$)/, "/api/reqs$1");
    reqUrl += (reqUrl.indexOf("?") === -1 ? "?" : "&") + "limit=100";
    return orig.call(this, reqUrl).then(function(r){ return r.json(); }).then(function(j){
      var page = (j && j.data) || {};
      var list = (Array.isArray(page) ? page : (page.items || []))
        .filter(function(p){ return p && p.id && !p.archivedAt; });
      var bySet = {}, sets = [];
      list.forEach(function(p){ if(p.setId) (bySet[p.setId] = bySet[p.setId] || []).push(p); });
      Object.keys(bySet).sort(function(a, b){ return bySet[b].length - bySet[a].length; })
        .forEach(function(id){ sets.push({ id:id, rows:bySet[id] }); });
      var out = [], unitSet = null;
      var set = sets.filter(function(s){
        return s.rows.some(function(p){ return p.containerKind === "split_container"; });
      })[0] || sets[0];
      if(set){
        unitSet = set;
        var container = set.rows.filter(function(p){ return p.containerKind === "split_container"; })[0] || set.rows[0];
        out.push(repo(container, "ops/flow-engine", "flow-engine"));
      }
      var rest = list.filter(function(p){ return !unitSet || p.setId !== unitSet.id; }).slice(0, 2);
      rest.forEach(function(p){ out.push(repo(p, "payment/pay-core", "pay-core")); });
      return ok(out);
    });
  };
})();`;

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-ru-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"], { stdio:"ignore" });

  let cdp, sessionId;
  let passed = 0;
  const ok = (cond, msg) => { assert(cond, msg); passed++; console.log("  PASS " + msg); };

  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }catch(e){ await sleep(100); }
    }
    assert(port, "读取 DevToolsActivePort 失败");
    let version;
    for(let i = 0; i < 80 && !version; i++){
      try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) version = await r.json(); }
      catch(e){ await sleep(200); }
    }
    assert(version, "Chrome DevTools 未就绪");
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); });
    cdp = new Cdp(ws);
    const target = await cdp.send("Target.createTarget", { url:"about:blank" });
    sessionId = (await cdp.send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
    for(const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(domain + ".enable", {}, sessionId);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled:true }, sessionId).catch(() => {});

    const call = (m, p) => cdp.send(m, p, sessionId);
    const evaluate = async expr => {
      const r = await call("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true });
      if(r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    };
    const waitFor = async (expr, label, timeout = 25000) => {
      const end = Date.now() + timeout; let last;
      while(Date.now() < end){
        try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
        await sleep(150);
      }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    };
    const shot = async name => {
      await evaluate(`(() => { const s = document.querySelector("[data-wc-skip], [data-tour-skip]"); if(s) s.click(); return true; })()`).catch(() => {});
      await sleep(350);
      const r = await call("Page.captureScreenshot", { format:"png", fromSurface:true });
      fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, "base64"));
      console.log("  SHOT " + name);
    };
    const api = body => evaluate(`(async () => { const { API } = await import("./js/core/api.js"); ${body} })()`);

    await call("Emulation.setDeviceMetricsOverride", { width:1440, height:900, deviceScaleFactor:1, mobile:false });
    await call("Page.addScriptToEvaluateOnNewDocument", { source:MOCK_SOURCE });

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

    /* 2. 版本列表：切「全部项目」后应出现发布单元分组带 */
    await call("Page.navigate", { url:BASE + "/#/phase" });
    await waitFor(`document.body.dataset.view === "phase" && !!document.querySelector(".vlist-tbl")`, "版本列表");
    await evaluate(`(() => { const b = document.getElementById("vlistScopeBtn"); if(b) b.click(); return !!b; })()`);
    await waitFor(`!!document.querySelector('[data-vlist-scope="all"]')`, "范围菜单");
    await evaluate(`(() => { document.querySelector('[data-vlist-scope="all"]').click(); return true; })()`);
    await waitFor(`document.querySelectorAll(".vlist-unit-row").length > 0`, "发布单元分组带");

    const verInfo = await evaluate(`(() => {
      const units = [...document.querySelectorAll(".vlist-unit-row")].map(tr => ({
        plain: tr.classList.contains("is-loose"),
        text: tr.innerText.replace(/\\s+/g, " ").trim(),
        chips: [...tr.querySelectorAll(".vlist-uchip")].map(c => c.textContent.trim()),
        main: (tr.querySelector(".vlist-uchip.is-main") || {}).textContent || ""
      }));
      return { units, head: (document.getElementById("pageInlineMeta") || {}).textContent || "",
        note: (document.querySelector(".vlist-foot") || {}).textContent || "" };
    })()`);
    const grouped = verInfo.units.filter(u => !u.plain);
    const looseBand = verInfo.units.some(u => u.plain && u.text.indexOf("其他项目") !== -1);
    ok(grouped.length >= 2, "至少两个发布单元分组带（实得 " + grouped.length + "）");
    ok(grouped.some(u => u.chips.length >= 3 && /项目共用/.test(u.text)), "容器单元聚合 3 个以上项目");
    ok(grouped.some(u => u.main && u.main.indexOf("主") !== -1), "分组带标出主项目");
    ok(/发布单元/.test(verInfo.head), "页头口径含发布单元数");
    ok(/发布单元/.test(verInfo.note), "页脚说明合并口径");
    if(looseBand) ok(true, "未共用仓库的版本收在「其他项目」");
    await shot("version-units-1440.png");

    /* 3. 项目集范围：仍可按单元分组 */
    const setScope = await evaluate(`(() => { document.getElementById("vlistScopeBtn").click();
      const o = document.querySelector('[data-vlist-scope="set"]'); if(!o) return false; o.click(); return true; })()`);
    if(setScope){
      await sleep(900);
      const setInfo = await evaluate(`({ units: document.querySelectorAll(".vlist-unit-row").length,
        head: (document.getElementById("pageInlineMeta") || {}).textContent || "" })`);
      ok(setInfo.units >= 1 && /发布单元/.test(setInfo.head), "项目集范围：发布单元分组与口径正常");
      await evaluate(`(() => { document.getElementById("vlistScopeBtn").click();
        document.querySelector('[data-vlist-scope="all"]').click(); return true; })()`);
      await sleep(700);
    }else{
      console.log("  跳过：没有项目集选项");
    }

    /* 4. 项目页表格：仓库列、共用数、集行汇总、排序、显示字段 */
    await call("Page.navigate", { url:BASE + "/#/projects" });
    await waitFor(`document.body.dataset.view === "projects" && !!document.querySelector(".req-list")`, "项目页");
    await evaluate(`(() => { const b = document.querySelector('[data-project-mode="table"]'); if(b) b.click(); return !!b; })()`);
    await evaluate(`import("./js/core/list-preferences.js").then(m => m.setViewMode("project-list", "table")).catch(() => {})`);
    await sleep(1200);
    await waitFor(`!!document.querySelector(".project-table-row .proj-repo-cell")`, "仓库列", 20000);

    const projInfo = await evaluate(`(() => {
      const rows = [...document.querySelectorAll(".project-table-row[data-req-id]")].map(r => ({
        repo: (r.querySelector(".proj-repo-chip") || {}).textContent || "",
        share: (r.querySelector(".proj-unit-share") || {}).textContent || ""
      }));
      const setRows = [...document.querySelectorAll(".project-set-row")].map(r =>
        (r.querySelector(".proj-unit-count") || {}).textContent || "");
      const wrap = document.querySelector(".project-table-wrap");
      return { rows, setRows, sw: wrap ? wrap.scrollWidth : 0, cw: wrap ? wrap.clientWidth : 0 };
    })()`);
    ok(projInfo.rows.some(r => r.repo.trim()), "项目行显示代码仓库");
    ok(projInfo.rows.some(r => /个项目共用/.test(r.share)), "同仓项目显示共用数");
    ok(projInfo.setRows.some(t => /个发布单元/.test(t)), "项目集行汇总发布单元数");
    ok(projInfo.sw <= projInfo.cw + 1, "1440 项目表格不横向滚动（" + projInfo.sw + "/" + projInfo.cw + "）");
    await shot("projects-repo-1440.png");

    const sortInfo = await evaluate(`(async () => {
      const btn = document.querySelector('[data-project-sort="repo"]');
      if(!btn) return { ok:false };
      btn.click();
      await new Promise(r => setTimeout(r, 200));
      const again = document.querySelector('[data-project-sort="repo"]');
      const span = again && again.closest("span[aria-sort]");
      return { ok:true, aria: span && span.getAttribute("aria-sort") };
    })()`);
    ok(sortInfo.ok && sortInfo.aria === "ascending", "代码仓库列可排序（aria-sort=" + (sortInfo && sortInfo.aria) + "）");
    await evaluate(`(() => { const b = document.querySelector('[data-project-sort="repo"]'); if(b) b.click(); return true; })()`);
    await sleep(200);

    await evaluate(`(() => { const b = document.getElementById("btnProjectColumns"); if(b) b.click(); return !!b; })()`);
    await waitFor(`!!document.querySelector(".column-pref-list")`, "显示字段弹窗");
    const prefText = await evaluate(`document.querySelector(".column-pref-list").innerText`);
    ok(/代码仓库/.test(prefText || ""), "显示字段含「代码仓库」");
    await evaluate(`(() => { const b = document.querySelector("[data-pref-close]"); if(b) b.click(); return true; })()`);
    await sleep(300);

    /* 5. 窄屏：版本分组带与项目列表都不溢出 */
    await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:2, mobile:true });
    await call("Page.navigate", { url:BASE + "/#/phase" });
    await waitFor(`document.body.dataset.view === "phase" && !!document.querySelector(".vlist-tbl")`, "窄屏版本列表");
    await sleep(800);
    const mobVer = await evaluate(`(() => ({ sw:document.documentElement.scrollWidth, cw:document.documentElement.clientWidth,
      unit:(document.querySelector(".vlist-unit-row .vlist-unit") || {}).clientWidth || 0 }))()`);
    ok(mobVer.sw <= mobVer.cw + 1 && (!mobVer.unit || mobVer.unit > 300), "窄屏版本页无横向溢出（" + JSON.stringify(mobVer) + "）");
    await shot("version-units-390.png");

    await call("Page.navigate", { url:BASE + "/#/projects" });
    await waitFor(`document.body.dataset.view === "projects" && !!document.querySelector(".req-list")`, "窄屏项目页");
    await sleep(800);
    const mobProj = await evaluate(`({ sw:document.documentElement.scrollWidth, cw:document.documentElement.clientWidth })`);
    ok(mobProj.sw <= mobProj.cw + 1, "窄屏项目页无横向溢出（" + JSON.stringify(mobProj) + "）");
    await shot("projects-390.png");

    const realBad = cdp.bad.filter(u => u.indexOf("/api/ai/") === -1);
    console.log("  控制台错误：" + (cdp.errors.length ? JSON.stringify(cdp.errors.slice(0, 3)) : "无"));
    console.log("  非 AI 4xx/5xx：" + (realBad.length ? JSON.stringify(realBad) : "无"));
    ok(!cdp.errors.length, "无控制台脚本错误");
    ok(!realBad.length, "无非 AI 接口错误");

    console.log("\n  PASS " + passed + " / FAIL 0　截图：" + SHOTS);
  } finally {
    child.kill("SIGKILL");
    if(cdp) try{ cdp.ws.close(); }catch(e){ /* ignore */ }
    fs.rmSync(profile, { recursive:true, force:true });
  }
}

main().catch(err => {
  console.error("\n  FAIL " + (err && err.message || err));
  process.exit(1);
});
