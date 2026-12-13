/* 设置 → 工作流 → 字段候选：
   入口迁移（成员页旧按钮移除）、内置只读、自定义新增 / 删除、查看者只读、三档宽度无横向溢出。
   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 \
       node tools/e2e/workflow-fields.mjs
   只读分支用运行时角色模拟验证渲染，不改后端权限。
   产物：tools/e2e/shots/workflow-fields/*.png + workflow-fields.json */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = (process.env.E2E_USER || "admin").trim();
const PASS = (process.env.E2E_PASS || "admin123").trim();
const OUT = path.resolve("tools/e2e/shots/workflow-fields");
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const NAME = "E2E" + String(Date.now()).slice(-6);

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
  ].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}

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
    const id = ++this.id, payload = { id, method, params };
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

const results = [];
function check(name, ok, detail){
  results.push({ name, ok:!!ok, detail:detail || "" });
  console.log((ok ? "  ok   " : "  FAIL ") + name + (detail ? " · " + detail : ""));
}

async function main(){
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-wf-fields-"));
  const child = spawn(chrome, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1440,900", "about:blank"
  ], { stdio:"ignore" });

  let cdp, sid;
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
    const shoot = async file => {
      const r = await call("Page.captureScreenshot", { format:"png", fromSurface:true });
      fs.writeFileSync(path.join(OUT, file), Buffer.from(r.data, "base64"));
    };
    const login = async (user, pass) => {
      await call("Page.navigate", { url: BASE + "/login.html" });
      await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页", 20000);
      await ev(`(() => {
        const set = (id, v) => { const el = document.getElementById(id); const proto = Object.getPrototypeOf(el);
          Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles:true })); };
        set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pass)});
        document.getElementById("btnLogin").click(); return true; })()`);
      await waitFor(`location.pathname.indexOf("/login") === -1 && !!document.body.dataset.view`, "登录", 25000);
      /* 首访遮罩统一关掉，避免挡点击 */
      await ev(`(() => {
        try{ localStorage.setItem("sl-tour-v1", "1"); }catch(e){}
        ["aiOnbMask", "welcomeMask", "aiBanner"].forEach(id => { const el = document.getElementById(id); if(el) el.hidden = true; });
        return true; })()`);
    };
    const openFields = async () => {
      await ev(`location.hash = "#/settings"`);
      await waitFor(`document.body.dataset.view === "settings"`, "设置页", 15000);
      for(let i = 0; i < 20; i++){
        await ev(`(() => { const b = document.querySelector('#setTabs [data-set-tab="workflow"]'); if(b) b.click(); return true; })()`);
        await sleep(150);
        if(await ev(`!document.getElementById("set-workflow").hidden`)) break;
      }
      await waitFor(`!document.getElementById("set-workflow").hidden`, "工作流页签", 10000);
      for(let i = 0; i < 20; i++){
        await ev(`(() => { const b = document.querySelector('[data-wf-tab="fields"]'); if(b) b.click(); return true; })()`);
        await sleep(150);
        if(await ev(`!document.getElementById("set-fields").hidden`)) break;
      }
      await waitFor(`!document.getElementById("set-fields").hidden`, "字段候选页签", 10000);
      await waitFor(`!!document.querySelector("#wfDictList .dict-row")`, "候选列表", 15000);
    };

    await login(USER, PASS);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "初始化", 25000);
    const wsId = await ev(`import("./js/core/state.js").then(({rt}) => rt.currentWs && rt.currentWs.id)`);

    /* 入口迁移：成员页不再有旧按钮 */
    await ev(`(() => { const b = document.querySelector('[data-set-tab="members"]'); if(b) b.click(); return true; })()`);
    await sleep(600);
    const oldBtn = await ev(`!!document.querySelector("[data-dict-options]")`);
    check("成员与角色不再出现旧入口", !oldBtn);

    await openFields();
    const tabOn = await ev(`(() => {
      const b = document.querySelector('[data-wf-tab="fields"]');
      return !!b && b.getAttribute("aria-pressed") === "true"; })()`);
    check("工作流新增「字段候选」页签且选中", tabOn);

    const base = await ev(`(() => {
      const rows = Array.from(document.querySelectorAll("#wfDictList .dict-row"));
      const builtin = rows.filter(r => (r.textContent || "").indexOf("内置") >= 0);
      return { total:rows.length, builtin:builtin.length,
        count:document.getElementById("wfDictCount").textContent,
        addVisible:!document.getElementById("wfDictAdd").hidden }; })()`);
    check("内置预设只读展示（文档类型 4 项）", base.builtin === 4 && base.total >= 4, JSON.stringify(base));
    check("空间主可见添加输入", base.addVisible);

    await ev(`(() => {
      const el = document.getElementById("wfDictNewName");
      const proto = Object.getPrototypeOf(el);
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(NAME)});
      el.dispatchEvent(new Event("input", { bubbles:true }));
      document.getElementById("wfDictAddBtn").click(); return true; })()`);
    await waitFor(`Array.from(document.querySelectorAll("#wfDictList .dict-name")).some(el => el.textContent === ${JSON.stringify(NAME)})`, "新增候选出现", 10000);
    const afterAdd = await ev(`({ count:document.getElementById("wfDictCount").textContent,
      custom:document.querySelectorAll("#wfDictList [data-wf-dict-del]").length })`);
    check("新增自定义候选进入列表", /自定义 1 项/.test(afterAdd.count), JSON.stringify(afterAdd));

    /* 切换字段再回来，自定义项保留 */
    await ev(`(() => { const sel = document.getElementById("wfDictKind"); sel.value = "case_type";
      sel.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
    await sleep(300);
    await ev(`(() => { const sel = document.getElementById("wfDictKind"); sel.value = "doc_type";
      sel.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
    await sleep(300);
    const persisted = await ev(`Array.from(document.querySelectorAll("#wfDictList .dict-name")).some(el => el.textContent === ${JSON.stringify(NAME)})`);
    check("切换字段后自定义候选仍在", persisted);

    /* 只读分支：演示库成员口令不可知，这里切运行时角色验证渲染（后端权限逻辑未改） */
    const realRole = await ev(`import("./js/core/state.js").then(({rt}) => rt.currentWs.myRole)`);
    await ev(`import("./js/core/state.js").then(({rt}) => { rt.currentWs.myRole = "viewer"; return true; })`);
    await ev(`(() => { const b = document.querySelector('[data-wf-tab="fields"]'); if(b) b.click(); return true; })()`);
    await waitFor(`document.getElementById("wfDictAdd").hidden === true && !!document.querySelector("#wfDictList .dict-row")`, "只读渲染", 10000);
    const ro = await ev(`(() => {
      const row = Array.from(document.querySelectorAll("#wfDictList .dict-row"))
        .find(r => (r.querySelector(".dict-name") || {}).textContent === ${JSON.stringify(NAME)});
      return { addHidden:document.getElementById("wfDictAdd").hidden,
        del:row ? row.querySelectorAll("[data-wf-dict-del]").length : -1,
        lock:!!(row && row.querySelector(".dict-lock")),
        hint:document.getElementById("wfDictHint").hidden ? "" : document.getElementById("wfDictHint").textContent }; })()`);
    check("查看者只读渲染：无添加与删除", ro.addHidden && ro.del === 0 && ro.lock, JSON.stringify(ro));
    await shoot("fields-readonly-1440.png");
    await ev(`import("./js/core/state.js").then(({rt}) => { rt.currentWs.myRole = ${JSON.stringify(realRole)}; return true; })`);
    await ev(`(() => { const b = document.querySelector('[data-wf-tab="fields"]'); if(b) b.click(); return true; })()`);
    await waitFor(`document.getElementById("wfDictAdd").hidden === false && !!document.querySelector("#wfDictList .dict-row")`, "恢复管理者渲染", 10000);

    await ev(`(() => {
      const row = Array.from(document.querySelectorAll("#wfDictList .dict-row"))
        .find(r => (r.querySelector(".dict-name") || {}).textContent === ${JSON.stringify(NAME)});
      const btn = row && row.querySelector("[data-wf-dict-del]");
      if(btn) btn.click();
      return !!btn; })()`);
    await waitFor(`!Array.from(document.querySelectorAll("#wfDictList .dict-name")).some(el => el.textContent === ${JSON.stringify(NAME)})`, "删除候选", 10000);
    const afterDel = await ev(`({ count:document.getElementById("wfDictCount").textContent,
      rows:Array.from(document.querySelectorAll("#wfDictList .dict-name")).map(el => el.textContent) })`);
    check("删除自定义候选后回到内置项", /自定义 0 项/.test(afterDel.count) && afterDel.rows.indexOf(NAME) < 0, JSON.stringify(afterDel));

    /* 三档宽度截图与溢出检查 */
    for(const size of [{ tag:"1440", width:1440, height:900 }, { tag:"1100", width:1100, height:900 }, { tag:"500", width:500, height:844 }]){
      await call("Emulation.setDeviceMetricsOverride", { width:size.width, height:size.height, deviceScaleFactor:1, mobile:false });
      await sleep(400);
      const overflow = await ev(`Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)`);
      check("字段候选 @" + size.tag + " 无横向溢出", overflow <= 2, overflow + "px");
      await shoot("fields-" + size.tag + ".png");
    }
    await call("Emulation.setDeviceMetricsOverride", { width:1440, height:900, deviceScaleFactor:1, mobile:false });

    const problems = cdp.take().filter(p =>
      p.kind === "exception" || (p.kind === "http" && p.msg.indexOf("workspace-doc-tabs") < 0));
    check("无未捕获异常与失败请求", problems.length === 0, problems.slice(0, 3).map(p => p.msg).join(" | "));

    /* 清场：失败中断时也尽量移除测试候选 */
    if(wsId){
      await ev(`import("./js/core/api.js").then(({API}) =>
        API.del("/api/workspaces/" + ${JSON.stringify(wsId)} + "/options?kind=doc_type&name=" + ${JSON.stringify(NAME)})).catch(() => null)`);
    }
  }finally{
    const failed = results.filter(r => !r.ok);
    fs.writeFileSync(path.join(OUT, "workflow-fields.json"), JSON.stringify({ base:BASE, results, failed:failed.length }, null, 2));
    console.log("\n断言 " + results.length + " 条，失败 " + failed.length + " 条");
    console.log("产物：" + OUT);
    try{ cdp && cdp.ws.close(); }catch(e){}
    try{ process.kill(-child.pid, "SIGKILL"); }catch(e){ try{ child.kill("SIGKILL"); }catch(e2){} }
    try{ fs.rmSync(profile, { recursive:true, force:true }); }catch(e){}
    if(failed.length) process.exitCode = 1;
  }
}
main().catch(e => { console.error("运行失败：" + (e.stack || e.message)); process.exit(1); });
