/* 版本详情 hash 切页签（P2-1）负向走查：前进/后退或外链把 tab 换掉时，router 不会重进视图，
   refreshFromHash 必须像 setTab 一样补拉懒加载页签数据；否则页签永远停在骨架屏。
   只读走查：不写业务数据。

   用法：
     E2E_BASE=http://127.0.0.1:8082/hourglass E2E_WS=Smw9zctt2grh4x4j1 \
       node tools/e2e/version-tab-deeplink.mjs
   需要本机 Chrome / Chromium，也可用 CHROME_BIN 指定。 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-tabhash-"));

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"
  ].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg;
    try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if(msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    }else if(msg.method) this.events.push(msg);
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  takeExceptions(){
    const bad = this.events.filter(e =>
      e.method === "Runtime.exceptionThrown" ||
      (e.method === "Log.entryAdded" && e.params.entry.level === "error"));
    this.events = [];
    return bad;
  }
}

async function connect(port){
  const deadline = Date.now() + 15000;
  let version;
  while(Date.now() < deadline){
    try{
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if(res.ok){ version = await res.json(); break; }
    }catch(e){ /* Chrome 还没起来 */ }
    await sleep(200);
  }
  if(!version) throw new Error("Chrome DevTools 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return new Cdp(ws);
}

function assert(cond, msg){ if(!cond) throw new Error(msg); }

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-tabhash-"));
  const child = spawn(chrome, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"
  ], { stdio: "ignore" });

  let cdp, sessionId;
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }
      catch(e){ await sleep(100); }
    }
    assert(port, "读取 DevToolsActivePort 失败");

    cdp = await connect(port);
    const target = await cdp.send("Target.createTarget", { url: "about:blank" });
    sessionId = (await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
    for(const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${domain}.enable`, {}, sessionId);

    const call = (method, params) => cdp.send(method, params, sessionId);
    const evaluate = async expression => {
      const res = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if(res.exceptionDetails){
        const d = res.exceptionDetails;
        throw new Error("执行失败：" + ((d.exception && d.exception.description) || d.text));
      }
      return res.result ? res.result.value : undefined;
    };
    const waitFor = async (expression, label, timeout = 15000) => {
      const deadline = Date.now() + timeout;
      let last;
      while(Date.now() < deadline){
        try{ last = await evaluate(expression); if(last) return last; }
        catch(e){ last = e.message; }
        await sleep(150);
      }
      throw new Error(`等待超时：${label}（最后结果：${JSON.stringify(last)}）`);
    };
    const navigate = async url => {
      await call("Page.navigate", { url });
      await waitFor("document.readyState === 'complete'", "页面加载 " + url, 25000);
    };
    /* Network.requestWillBeSent 是最干净的探针：请求发起即记，不等响应 */
    const requests = [];
    cdp.ws.addEventListener("message", raw => {
      let msg; try{ msg = JSON.parse(raw.data); }catch(e){ return; }
      if(msg.method === "Network.requestWillBeSent") requests.push(msg.params.request.url);
    });
    const reqsSince = mark => requests.slice(mark);
    const waitReq = async (test, label, timeout = 12000) => {
      const deadline = Date.now() + timeout;
      while(Date.now() < deadline){
        const hit = requests.find(test);
        if(hit) return hit;
        await sleep(150);
      }
      throw new Error(`等待超时：${label}`);
    };
    /* 演示库缺 project_repo / 分支看板数据导致的 500（2026-11-15 08:39 前已存在），与本页无关 */
    const BASELINE_FAIL = /\/api\/(branches\/options|branches\/board|repos)/;
    const badReqs = () => cdp.events
      .filter(e => e.method === "Network.responseReceived" && e.params.response.status >= 400)
      .map(e => e.params.response.url).filter(u => !BASELINE_FAIL.test(u));
    const noExceptions = label => {
      const bad = cdp.takeExceptions().filter(e => !BASELINE_FAIL.test(JSON.stringify(e)));
      assert(!bad.length, label + " 出现脚本异常：" + JSON.stringify(bad.slice(0, 2)));
    };
    const shot = async name => {
      const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from(res.data, "base64"));
    };
    const pass = msg => console.log("  PASS " + msg);

    console.log("版本详情 hash 切页签走查\n  浏览器：" + chrome + "\n  地址：" + BASE + "\n  截图：" + SHOTS);

    /* 1. 登录 */
    await navigate(BASE + "/login.html");
    await waitFor("!!document.getElementById('loginForm')", "登录表单");
    await evaluate(`(() => {
      const set = (id, v) => {
        const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      set("uName", ${JSON.stringify(USER)});
      set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click();
      return true;
    })()`);
    await waitFor(`location.pathname.indexOf("/login") === -1 && document.body && document.body.dataset.view`, "登录完成", 25000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 25000);
    pass("登录 " + USER);

    const WS = process.env.E2E_WS || "";
    if(WS){
      await evaluate(`import("./js/core/api.js").then(({API}) => API.post("/api/workspaces/${WS}/select", {})).then(() => true)`);
      await navigate(BASE + "/index.html");
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded)`, "切换空间 " + WS, 25000);
      pass("切换到空间 " + WS);
    }

    /* 2. 挑一个带覆盖项目且工作项最多的版本：懒加载三件套（测试/文档/覆盖）才有数据可等 */
    const pick = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const rows = await API.get("/api/versions/cross-project");
      const sorted = (rows || []).slice().sort((a, b) => (b.taskCount || 0) - (a.taskCount || 0));
      let fallback = null;
      for(const row of sorted){
        try{
          const v = await API.get("/api/versions/" + row.versionId);
          if(!v) continue;
          const cov = (v.coverageProjects || []).length;
          if(cov && !fallback) return { versionId: v.id, versionName: v.name, reqId: v.reqId, cov };
          if(!fallback) fallback = { versionId: v.id, versionName: v.name, reqId: v.reqId, cov };
        }catch(e){ /* 下一行 */ }
      }
      return fallback;
    })()`);
    assert(pick && pick.versionId, "跨项目版本清单为空，无法走查");
    const V = pick.versionId, R = pick.reqId;
    pass(`选定版本 ${pick.versionName}（覆盖项目 ${pick.cov} 个）`);

    /* hash 必须带 reqId：与 routeHash() 的规范形态一致，sameTarget 才成立（refreshFromHash 走页签补拉而非整页 load） */
    const vh = tab => `${BASE}/index.html#/version?id=${V}&reqId=${R}` + (tab ? `&tab=${tab}` : "");
    /* 整页 load() 的请求签名：页签补拉不该出现这些 */
    const RELOAD_SIG = [/\/release-plans/, /\/release-records/, /\/release-history/, /\/release-check/, /\/delivery-note/, /\/api\/demands/];

    /* 3. 冷加载落在概览（默认 tab=home）：深链入口本身是通的 */
    await navigate(vh(""));
    await waitFor(`document.body.dataset.view === "version" && !!document.querySelector('#view-version .vd-home')`, "概览渲染", 25000);
    /* 等空闲预取跑完（test-overview 属概览冷载预取），避免它混进后面「hash 切页签」的新增请求 */
    await waitReq(u => u.indexOf(`/api/versions/${V}/test-overview`) >= 0, "冷载空闲预取 test-overview");
    await waitFor(`!document.querySelector('#view-version .skel.skel-row')`, "概览数据到位", 25000);
    pass("冷加载落概览且空闲预取完成");

    /* 4. 核心负向：hash 把 tab 换成 docs —— 修复前 refreshFromHash 不补拉，骨架屏永远在；
       同时必须是页签补拉而不是整页 reload（reload 会重拉计划/记录/需求） */
    let mark = requests.length;
    await evaluate(`(() => { location.hash = "#/version?id=${V}&reqId=${R}&tab=docs"; return true; })()`);
    const docsFired = await waitReq(u => u.indexOf(`/api/versions/${V}/docs`) >= 0 && requests.indexOf(u) >= mark, "docs 请求发起（hash 后）");
    assert(docsFired, "hash 切 docs 页签没有发起版本文档请求");
    const urls = requests.slice(mark);
    const pickFired = urls.some(u => u.indexOf("/api/req-docs") >= 0);
    assert(pickFired || !pick.cov, "hash 切 docs 页签没有发起挂载候选请求");
    const reloaded = urls.filter(u => RELOAD_SIG.some(re => re.test(u)));
    assert(!reloaded.length, "hash 切页签触发了整页 reload（应走页签补拉）：" + JSON.stringify(reloaded.slice(0, 3)));
    await waitFor(`document.querySelector('#view-version .vd-tabs [data-vd-tab="docs"].on') && !document.querySelector('#view-version .skel.skel-row')`, "文档页签数据到位", 20000);
    pass("hash 切 docs：文档与候选都补拉" + (pickFired ? "（含候选）" : "（无覆盖项目，候选豁免）") + "，未整页 reload");
    await shot("01-docs-经hash切换");

    /* 5. hash 切 demands：覆盖数据按覆盖项目补拉（另一条未预取的懒加载） */
    mark = requests.length;
    await evaluate(`(() => { location.hash = "#/version?id=${V}&reqId=${R}&tab=demands"; return true; })()`);
    await waitFor(`document.querySelector('#view-version .vd-tabs [data-vd-tab="demands"].on')`, "需求页签激活", 15000);
    if(pick.cov){
      const covFired = await waitReq(u => u.indexOf("/api/test-cases/coverage") >= 0 && requests.indexOf(u) >= mark, "coverage 请求发起（hash 后）");
      assert(covFired, "hash 切 demands 页签没有发起覆盖请求");
      const reloaded2 = requests.slice(mark).filter(u => RELOAD_SIG.some(re => re.test(u)));
      assert(!reloaded2.length, "hash 切 demands 触发了整页 reload：" + JSON.stringify(reloaded2.slice(0, 3)));
      pass("hash 切 demands：覆盖请求按覆盖项目发起，未整页 reload");
    }else{
      pass("hash 切 demands：无覆盖项目，覆盖请求豁免");
    }

    /* 6. hash 切 test：数据已随概览预取，hash 路径必须命中缓存、不再发请求 */
    mark = requests.length;
    await evaluate(`(() => { location.hash = "#/version?id=${V}&reqId=${R}&tab=test"; return true; })()`);
    await waitFor(`document.querySelector('#view-version .vd-tabs [data-vd-tab="test"].on') && !document.querySelector('#view-version .skel.skel-row')`, "测试页签数据到位", 20000);
    const testRefetch = requests.slice(mark).filter(u => u.indexOf(`/api/versions/${V}/test-overview`) >= 0).length;
    assert(testRefetch === 0, "hash 切 test 重复请求 test-overview：" + testRefetch + " 次");
    pass("hash 切 test：预取缓存命中，无重复请求");

    /* 7. 回默认概览（home）：评论只随 home 预取一次，回来不得重复请求 */
    mark = requests.length;
    await evaluate(`(() => { location.hash = "#/version?id=${V}&reqId=${R}"; return true; })()`);
    await waitFor(`document.body.dataset.view === "version" && !!document.querySelector('#view-version .vd-home')`, "回到概览", 15000);
    const cmtRefetch = requests.slice(mark).filter(u => u.indexOf(`/api/versions/${V}/comments`) >= 0).length;
    assert(cmtRefetch === 0, "回概览重复拉评论：" + cmtRefetch + " 次");
    pass("回概览：评论缓存复用，不重复请求");

    /* 8. 回归：setTab 正常点击路径不破坏 —— 点击 docs 页签，缓存命中不重拉 */
    mark = requests.length;
    await evaluate(`(() => { const b = document.querySelector('#view-version .vd-tabs [data-vd-tab="docs"]'); b.click(); return true; })()`);
    await waitFor(`document.querySelector('#view-version .vd-tabs [data-vd-tab="docs"].on')`, "点击切 docs", 15000);
    const clickRefetch = requests.slice(mark).filter(u => u.indexOf(`/api/versions/${V}/docs`) >= 0).length;
    assert(clickRefetch === 0, "点击已加载过的 docs 页签重复请求：" + clickRefetch + " 次");
    assert(await evaluate(`!document.querySelector('#view-version .skel.skel-row')`), "点击切 docs 出现骨架屏（缓存丢失）");
    pass("点击切页签：缓存命中，无重复请求");

    /* 9. 接口与控制台干净 */
    const bad = badReqs();
    assert(!bad.length, "本页出现 4xx/5xx：" + JSON.stringify(bad.slice(0, 4)));
    noExceptions("全程");
    pass("接口无 4xx/5xx、无脚本异常");

    console.log("\n全部通过：8 断言 · 截图目录 " + SHOTS);
  }catch(err){
    try{
      const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      fs.writeFileSync(path.join(SHOTS, "FAIL-tabhash.png"), Buffer.from(res.data, "base64"));
    }catch(e2){ /* 截图失败不掩盖原始错误 */ }
    console.error("FAIL " + err.message);
    process.exitCode = 1;
  }finally{
    try{ if(child && child.pid) child.kill("SIGKILL"); }catch(e){ /* noop */ }
    try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(e){ /* noop */ }
  }
}

main();
