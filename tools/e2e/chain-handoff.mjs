/* 全链路交接回归：需求→工作项预填、空版本添加工作项、版本→发布计划保留上下文、集级计划页签新建。
   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 \
       node tools/e2e/chain-handoff.mjs [outdir]
   产物：<outdir>/*.png（默认 tools/e2e/shots/chain-handoff） */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const OUT = path.resolve(process.argv[2] || "tools/e2e/shots/chain-handoff");
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-chain-"));
const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio:"ignore" });

let passed = 0, failed = [];
const ok = (cond, msg, extra) => {
  if(cond){ passed++; console.log("  PASS " + msg); }
  else { failed.push(msg); console.log("  FAIL " + msg + (extra ? " " + JSON.stringify(extra) : "")); }
};
let cdp, sid, errors = [];
try{
  const portFile = path.join(profile, "DevToolsActivePort");
  let port = null;
  for(let i = 0; i < 100 && !port; i++){ try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }catch(e){ await sleep(100); } }
  let version;
  for(let i = 0; i < 80 && !version; i++){ try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) version = await r.json(); }catch(e){ await sleep(200); } }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); });
  let id = 0; const pending = new Map();
  ws.addEventListener("message", ev => {
    const m = JSON.parse(ev.data);
    if(m.id && pending.has(m.id)){ const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
    if(m.method === "Runtime.exceptionThrown") errors.push("EXC " + ((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text));
  });
  const send = (method, params = {}, sessionId) => { const i = ++id; ws.send(JSON.stringify(sessionId ? { id:i, method, params, sessionId } : { id:i, method, params })); return new Promise((resolve, reject) => pending.set(i, { resolve, reject })); };
  const target = await send("Target.createTarget", { url:"about:blank" });
  sid = (await send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
  for(const d of ["Page", "Runtime", "Network"]) await send(d + ".enable", {}, sid).catch(() => {});
  await send("Network.setBypassServiceWorker", { bypass:true }, sid).catch(() => {});
  const ev = async expr => {
    const r = await send("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true }, sid);
    if(r.exceptionDetails) throw new Error(((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text || "").split("\n")[0]);
    return r.result ? r.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 20000) => {
    const end = Date.now() + timeout; let last;
    while(Date.now() < end){ try{ last = await ev(expr); if(last) return last; }catch(e){ last = e.message; } await sleep(150); }
    throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
  };
  const nav = async (hash, view) => {
    await ev(`(window.location.hash = ${JSON.stringify(hash)})`);
    await waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, view + " 视图");
  };
  const shot = async name => {
    await sleep(300);
    const r = await send("Page.captureScreenshot", { format:"png", fromSurface:true }, sid);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    console.log("  SHOT " + name);
  };

  await send("Page.navigate", { url: BASE + "/login.html" }, sid);
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await ev(`(() => { const set = (id, v) => { const el = document.getElementById(id);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles:true })); };
    set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)}); document.getElementById("btnLogin").click(); return true; })()`);
  await waitFor(`location.pathname.indexOf("/login") === -1 && !!document.body.dataset.view`, "登录完成", 30000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "应用初始化", 30000);
  await ev(`import("./js/core/api.js").then(({API}) => API.post("/api/workspaces/${WS}/select", {})).then(() => true)`);
  console.log("登录 " + USER + " · 空间 " + WS);

  /* ---------- A1 需求详情 → 新建工作项：标题/描述预填 ---------- */
  await nav("#/demands", "demands");
  await waitFor(`!!document.querySelector("[data-dem-detail]")`, "需求行", 25000);
  const demandId = await ev(`document.querySelector("[data-dem-detail]").getAttribute("data-dem-detail")`);
  const demand = await ev(`import("./js/core/api.js").then(({API}) => API.get("/api/demands/" + ${JSON.stringify(demandId)}))`);
  await ev(`document.querySelector("[data-dem-detail]").click(); true`);
  await waitFor(`!!document.querySelector(".modal-layer.demand-detail.open")`, "需求详情", 15000);
  const detailInfo = await ev(`(() => { const l = document.querySelector(".modal-layer.demand-detail.open");
    const h = l.querySelector("h2, [id$='Title']"); return { title:h ? h.textContent.trim() : "" }; })()`);
  await ev(`(() => { const b = document.querySelector(".modal-layer.demand-detail.open [data-dem-addtask]"); if(b) b.click(); return !!b; })()`);
  await waitFor(`!!document.getElementById("taskDrawer") && document.getElementById("taskDrawer").classList.contains("on")`, "新建工作项抽屉", 15000);
  await sleep(900);
  const prefill = await ev(`(() => {
    const t = document.getElementById("iTitle"), d = document.getElementById("iDesc");
    const dText = d ? ((d.querySelector(".sun-editor-editable") || d).innerText || "") : "";
    return { title:t ? t.value : "", descLen:dText.trim().length, descHead:dText.trim().slice(0, 40) }; })()`);
  await shot("demand-to-task-1440.png");
  ok(!!demand && prefill.title === (demand.title || "").trim(), "需求→工作项：标题已按需求预填", { got:prefill.title, want:demand && demand.title });
  const hasDemandText = !!(demand && ((demand.description && String(demand.description).trim()) || (demand.acceptText && String(demand.acceptText).trim())));
  ok(!hasDemandText || prefill.descLen > 0, "需求→工作项：描述已带入需求描述/验收标准", { descLen:prefill.descLen });
  ok(!!detailInfo.title, "需求详情标题可读", detailInfo);
  await ev(`(() => { const b = document.getElementById("btnCloseTask"); if(b) b.click(); return true; })()`);
  await sleep(400);

  /* ---------- A2 空版本：添加工作项入口可用、默认直接新建 ---------- */
  const candidates = await ev(`(async () => {
    const { API } = await import("./js/core/api.js");
    const ov = await API.get("/api/versions/overview");
    const projects = (ov && ov.projects) || [];
    let all = [];
    for(const p of projects){
      try{ const l = await API.get("/api/versions", { reqId:p.reqId });
        (l || []).forEach(v => all.push(Object.assign({}, v, { reqId:p.reqId }))); }catch(e){}
    }
    const open = all.filter(v => v && v.id && !v.contentLocked && !v.releasedAt && !/released|closed|canceled/i.test(String(v.status || "")));
    /* 演示库里的版本大多已有内容；按固定名称复用（没有就新建）一个专用空版本，保证空态场景稳定可测 */
    const marker = "E2E 链路空版本";
    let mark = open.filter(v => String(v.name || "").indexOf(marker) === 0)[0];
    if(!mark && projects.length){
      const p = projects[0];
      try{
        const v = await API.post("/api/versions", { reqId:p.reqId, name:marker, status:"planned", projectIds:[p.reqId] });
        if(v && v.id) mark = Object.assign({}, v, { reqId:p.reqId });
      }catch(e){}
    }
    const rank = v => String(v.status) === "planned" ? 0 : (String(v.status) === "active" ? 1 : 2);
    const rest = open.filter(v => v !== mark).sort((a, b) => rank(a) - rank(b));
    return [mark].concat(rest).filter(Boolean).slice(0, 12)
      .map(v => ({ id:v.id, reqId:v.reqId, name:v.name || v.title || "", status:v.status || "" }));
  })()`);
  ok(candidates && candidates.length > 0, "找到可写且未发布的版本候选", { n:candidates && candidates.length });
  let pick = null, home = null, fallback = null;
  const diag = [];
  for(const c of (candidates || []).slice(0, 10)){
    await nav("#/version?id=" + encodeURIComponent(c.id) + "&reqId=" + encodeURIComponent(c.reqId) + "&tab=home", "version");
    /* 首页数据异步加载：先等引导卡或正式首页出现，骨架屏里没有按钮 */
    await waitFor(`!!document.querySelector("#versionBody .vd-start, #versionBody .vd-home")`, "版本首页内容", 9000).catch(() => {});
    const h = await ev(`(() => { const body = document.getElementById("versionBody");
      const add = document.querySelector("[data-vd-add-items]");
      const m = (body ? body.innerText : "").match(/当前\\s*(\\d+)\\s*个/);
      return { hasAdd:!!add, addText:add ? add.textContent.trim() : "", demandCount:m ? Number(m[1]) : null,
        locked:/需要先有需求/.test(body ? body.innerText : ""),
        kind:document.querySelector("#versionBody .vd-start") ? "start" : (document.querySelector("#versionBody .vd-home") ? "home" : "skeleton") }; })()`);
    diag.push({ id:c.id, name:c.name, status:c.status, kind:h.kind, hasAdd:h.hasAdd, demandCount:h.demandCount });
    if(h.hasAdd && !fallback) fallback = { c, h };
    /* 优先找「0 个需求」的空版本：空态首页才是本轮修复的直接场景 */
    if(h.hasAdd && h.demandCount === 0){ pick = c; home = h; break; }
  }
  if(!pick) console.log("  A2 候选诊断", JSON.stringify(diag));
  if(!pick && fallback){ pick = fallback.c; home = fallback.h; }
  ok(!!pick, "选中可添加工作项的版本", pick);
  if(pick){
    ok(home && home.hasAdd, "空/无需求版本：首页「添加工作项」可用", home);
    ok(home && !home.locked, "不再提示「需要先有需求」才能添加", home);
    if(home && home.hasAdd){
      await ev(`document.querySelector("[data-vd-add-items]").click(); true`);
      await waitFor(`!!document.querySelector(".vd-add-sheet")`, "添加工作项抽屉", 15000);
      const ways = await ev(`(() => { const s = document.querySelector(".vd-add-sheet");
        const on = s.querySelector(".vd-way.is-on");
        return { active:on ? on.getAttribute("data-add-way") : "", headings:[...s.querySelectorAll(".vd-way-t")].map(x => x.textContent.replace(/\\s+/g, " ").trim()) }; })()`);
      if(home.demandCount === 0) ok(ways.active === "2", "没有需求时默认落在「直接新建」", ways);
      else console.log("  跳过默认方式断言（该版本已有需求：" + home.demandCount + "）");
      await shot("version-add-items-1440.png");
      await ev(`(() => { const b = document.querySelector(".vd-add-sheet [data-add-x]"); if(b) b.click(); return true; })()`);
      await sleep(300);
    }
  }

  /* ---------- A3 版本 → 全部发布计划：保留版本过滤 ---------- */
  if(pick && pick.id){
    await ev(`(() => { const b = document.querySelector('[data-vd-tab="releases"]'); if(b) b.click(); return !!b; })()`);
    await sleep(600);
    await waitFor(`!!document.querySelector("[data-vd-all-plans]")`, "全部发布计划入口", 15000);
    await ev(`document.querySelector("[data-vd-all-plans]").click(); true`);
    await waitFor(`document.body.dataset.view === "release" && location.hash.indexOf("versionId=") !== -1`, "发布计划页保留版本参数", 20000);
    await waitFor(`!!document.querySelector("[data-rel-list-ver-clear]")`, "版本筛选胶囊", 15000);
    await sleep(500);
    const rel = await ev(`(() => {
      const chip = document.querySelector(".phase-tbl-tools");
      return { hash:location.hash, chip:chip ? chip.innerText.replace(/\\s+/g, " ").trim() : "",
        rows:document.querySelectorAll("[data-plan-row]").length,
        count:(document.querySelector(".phase-tbl-count") || {}).textContent || "" };
    })()`);
    ok(rel.chip.indexOf(pick.name) !== -1 || rel.chip.indexOf("版本") !== -1, "发布计划页显示版本筛选胶囊", rel);
    ok(rel.rows > 0 || rel.count.indexOf("0 /") === 0, "版本过滤后行数与计数一致（0 行时不显示旧数据）", rel);
    await shot("release-version-filter-1440.png");
    await ev(`document.querySelector("[data-rel-list-ver-clear]").click(); true`);
    await waitFor(`location.hash === "#/release" && !document.querySelector("[data-rel-list-ver-clear]")`, "清除版本筛选后回到全部计划", 15000);
    ok(true, "清除版本筛选后回到跨项目计划列表");
  }

  /* ---------- A4 集级版本「发布计划」页签可新建 ---------- */
  const setId = await ev(`import("./js/core/api.js").then(({API}) => API.get("/api/project-sets")).then(l => { const s = (l || []).filter(x => !x.archivedAt)[0]; return s ? s.id : ""; })`);
  ok(!!setId, "取到项目集", { setId });
  if(setId){
    await nav("#/set-versions?set=" + encodeURIComponent(setId), "set-versions");
    await waitFor(`!!document.querySelector('#setVersionsBody [data-sv-tab="plans"]')`, "集级版本页", 30000);
    await ev(`document.querySelector('#setVersionsBody [data-sv-tab="plans"]').click(); true`);
    await sleep(700);
    const hasNew = await ev(`!!document.querySelector("#setVersionsBody [data-sv-new-plan]")`);
    ok(hasNew, "集级「发布计划」页签有「新建计划」入口");
    await shot("set-versions-plans-tab-1440.png");
    if(hasNew){
      await ev(`document.querySelector("#setVersionsBody [data-sv-new-plan]").click(); true`);
      await waitFor(`document.body.dataset.view === "plan-wizard"`, "计划向导", 20000);
      ok(true, "计划页签可直接打开新建计划向导");
      const canCancel = await ev(`!!document.querySelector("[data-pw-cancel]")`);
      if(canCancel){
        await ev(`document.querySelector("[data-pw-cancel]").click(); true`);
        await waitFor(`document.body.dataset.view === "set-versions"`, "取消后回到集级版本", 20000);
        ok(true, "取消计划向导回到项目集版本页");
      }
    }
  }

  /* 全局：不应出现视图加载失败提示 */
  const errBox = await ev(`!!document.querySelector(".hg-view-error")`);
  ok(!errBox, "全流程无视图加载失败提示");
  ok(errors.length === 0, "无未捕获异常", errors.slice(0, 3));
}catch(ex){
  failed.push(ex.message);
  console.error("FAIL " + (ex.stack || ex.message));
}finally{
  try{ cdp && cdp.ws.close(); }catch(e){}
  try{ process.kill(-child.pid, "SIGKILL"); }catch(e){ try{ child.kill("SIGKILL"); }catch(e2){} }
  try{ fs.rmSync(profile, { recursive:true, force:true }); }catch(e){}
}
console.log("\n通过 " + passed + " 项，失败 " + failed.length + " 项；截图目录 " + OUT);
if(failed.length){ console.log("失败项：\n- " + failed.join("\n- ")); process.exit(1); }
