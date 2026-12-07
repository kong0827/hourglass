/* 成员可见性与关注链路回归：
   1) 发布计划列表显示关注人数；计划工作台「关注 N 人」入口可打开名单；
   2) 名单能邀请版本相关人员关注、移出关注者、自己关注 / 取消关注；
   3) 空版本（无工作项）在「工时与构成」仍能打开相关人员名单；
   4) 集级版本详情展示相关人员。
   用法：
     E2E_BASE=http://127.0.0.1:8094/hourglass E2E_USER=admin E2E_PASS=admin123 \
       node tools/e2e/members-plan.mjs [outdir]
   产物：<outdir>/*.png（默认 tools/e2e/shots/members-plan） */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const OUT = path.resolve(process.argv[2] || "tools/e2e/shots/members-plan");
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-members-"));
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
    await waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, view + " 视图", 25000);
    /* 首次进入会弹 3 分钟引导，会盖住弹层并吞点击：走查前先跳过 */
    await ev(`(() => { const b = document.querySelector("[data-tour-skip], [data-tour-close], [data-wc-skip]");
      if(b){ b.click(); return true; } return false; })()`);
    await sleep(200);
  };
  const shot = async name => {
    await ev(`(() => { const b = document.querySelector("[data-tour-skip], [data-tour-close], [data-wc-skip]");
      if(b){ b.click(); return true; } return false; })()`);
    await sleep(300);
    const r = await send("Page.captureScreenshot", { format:"png", fromSurface:true }, sid);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    console.log("  SHOT " + name);
  };
  const api = body => ev(`(async () => { const { API } = await import("./js/core/api.js"); ${body} })()`);

  await send("Page.navigate", { url: BASE + "/login.html" }, sid);
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await ev(`(() => { const set = (id, v) => { const el = document.getElementById(id);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles:true })); };
    set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)}); document.getElementById("btnLogin").click(); return true; })()`);
  await waitFor(`location.pathname.indexOf("/login") === -1 && !!document.body.dataset.view`, "登录完成", 30000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "应用初始化", 30000);
  await ev(`import("./js/core/api.js").then(({API}) => API.post("/api/workspaces/${WS}/select", {})).then(() => true)`);
  console.log("登录 " + USER + " · 空间 " + WS);

  /* ---------- 1. 计划列表关注人数 ---------- */
  const plans = await api(`return await API.get("/api/release-plans");`);
  const withWatchers = (plans || []).filter(p => Number(p.watcherCount) > 0 && p.versionId && p.reqId)[0];
  const emptyPlan = (plans || []).filter(p => !Number(p.watcherCount) && p.versionId && p.reqId && p.status === "ready")[0];
  ok(!!withWatchers, "存在带关注者的发布计划", { count:(plans || []).length });
  ok(!!emptyPlan, "存在无关注者的就绪计划可用于邀请", { emptyPlan: emptyPlan && emptyPlan.id });
  await nav("#/release", "release");
  await waitFor(`document.querySelectorAll("[data-plan-row]").length > 0`, "发布计划列表", 25000);
  if(withWatchers){
    const rowText = await ev(`(() => { const tr = document.querySelector('[data-plan-row="${withWatchers.id}"]');
      return tr ? tr.innerText.replace(/\\s+/g, " ") : ""; })()`);
    ok(rowText.indexOf("关注 " + withWatchers.watcherCount + " 人") >= 0, "列表执行人列显示「关注 " + withWatchers.watcherCount + " 人」", rowText);
  }
  await shot("plan-list-watchers-1440.png");

  /* ---------- 2. 工作台关注名单：邀请 / 移出 / 自己关注 ---------- */
  if(emptyPlan){
    const plan = emptyPlan;
    /* 基线归零：上次运行若留下关注者（含自己）先清掉，断言才有确定起点 */
    await api(`const s = await API.get("/api/release-plans/${plan.id}/watchers");
      for(const w of (s.watchers || [])){ await API.del("/api/release-plans/${plan.id}/watchers/" + encodeURIComponent(w.userId)).catch(() => null); }
      if(s.watching) await API.del("/api/release-plans/${plan.id}/watch").catch(() => null);
      return true;`);
    await nav("#/release?id=" + encodeURIComponent(plan.versionId) + "&reqId=" + encodeURIComponent(plan.reqId) + "&plan=" + encodeURIComponent(plan.id), "release");
    await waitFor(`!!document.querySelector("[data-prep-watchers]")`, "发布准备关注入口", 25000);
    const linkText = await ev(`document.querySelector("[data-prep-watchers]").innerText.replace(/\\s+/g, " ").trim()`);
    ok(/关注\s*0\s*人/.test(linkText), "无关注者时入口显示「关注 0 人」", linkText);
    await ev(`document.querySelector("[data-prep-watchers]").click(); true`);
    await waitFor(`!!document.querySelector(".prep-watch-sheet")`, "关注名单弹层");
    await waitFor(`!!document.querySelector(".prep-watch-sheet .field-label")`, "名单加载完成", 20000);
    const opened = await ev(`(() => { const s = document.querySelector(".prep-watch-sheet");
      return { count:(s.querySelector(".field-label") || {}).textContent || "",
        rows:s.querySelectorAll(".prep-watch-row").length,
        cands:s.querySelectorAll("[data-prep-watch-pick]").length,
        self:!!s.querySelector("[data-prep-watch-self]"),
        inviteBtn:!!s.querySelector("[data-prep-watch-invite]") }; })()`);
    ok(/当前关注 · 0 人/.test(opened.count) && opened.rows === 0, "名单为空且显示 0 人", opened);
    ok(opened.self, "弹层提供「我关注这个计划」");
    ok(opened.cands > 0, "可邀请版本相关人员（" + opened.cands + " 人）", opened);
    await shot("watch-sheet-empty-1440.png");

    const firstPick = await ev(`(async () => { const { rt } = await import("./js/core/state.js");
      const me = (rt.currentUser || {}).id || "";
      const cbs = [...document.querySelectorAll(".prep-watch-sheet [data-prep-watch-pick]")];
      const cb = cbs.find(x => x.getAttribute("data-prep-watch-pick") !== me) || cbs[0];
      if(!cb) return null; const uid = cb.getAttribute("data-prep-watch-pick");
      cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles:true })); return uid; })()`);
    ok(!!firstPick, "勾选一位可邀请成员", { firstPick });
    await sleep(250);
    const inviteReady = await ev(`(() => { const b = document.querySelector(".prep-watch-sheet [data-prep-watch-invite]");
      return { text:(b || {}).textContent || "", disabled:!!(b && b.disabled) }; })()`);
    ok(!inviteReady.disabled && /邀请关注 1 人/.test(inviteReady.text), "邀请按钮计数同步且可点", inviteReady);
    await ev(`document.querySelector(".prep-watch-sheet [data-prep-watch-invite]").click(); true`);
    await waitFor(`document.querySelectorAll(".prep-watch-sheet .prep-watch-row").length === 1`, "邀请后名单出现 1 人", 15000);
    const invited = await ev(`(() => { const s = document.querySelector(".prep-watch-sheet");
      return { rows:s.querySelectorAll(".prep-watch-row").length,
        name:(s.querySelector(".prep-watch-row .nm") || {}).innerText || "",
        count:(s.querySelector(".field-label") || {}).textContent || "" }; })()`);
    ok(/当前关注 · 1 人/.test(invited.count), "邀请后名单计数为 1", invited);
    await shot("watch-sheet-invited-1440.png");

    const removed = await ev(`(() => { const b = document.querySelector(".prep-watch-sheet [data-prep-watch-remove]");
      if(!b) return null; const uid = b.getAttribute("data-prep-watch-remove"); b.click(); return uid; })()`);
    await waitFor(`document.querySelectorAll(".prep-watch-sheet .prep-watch-row").length === 0`, "移出后名单为空", 15000);
    ok(!!removed, "移出关注者按钮存在并生效", { removed });

    /* 自己关注：勾选后刷新列表；再取消，避免给演示数据留下副作用 */
    await ev(`(() => { const cb = document.querySelector(".prep-watch-sheet [data-prep-watch-self]");
      cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
    await waitFor(`document.querySelectorAll(".prep-watch-sheet .prep-watch-row").length === 1`, "自己关注后名单出现自己", 15000);
    const selfOn = await ev(`(() => { const s = document.querySelector(".prep-watch-sheet");
      return { checked:!!s.querySelector("[data-prep-watch-self]:checked"),
        row:(s.querySelector(".prep-watch-row .nm") || {}).innerText || "" }; })()`);
    ok(selfOn.checked && /你/.test(selfOn.row), "自己关注后勾选态与「你」标记正确", selfOn);
    await shot("watch-sheet-self-1440.png");
    await ev(`(() => { const cb = document.querySelector(".prep-watch-sheet [data-prep-watch-self]");
      cb.checked = false; cb.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
    await waitFor(`document.querySelectorAll(".prep-watch-sheet .prep-watch-row").length === 0`, "取消关注后名单回到空", 15000);
    ok(true, "取消关注后名单回到空");
    await ev(`(() => { const b = document.querySelector(".prep-watch-sheet [data-prep-watch-close]");
      if(b) b.click(); return true; })()`);
    await sleep(300);
  }

  /* ---------- 3. 空版本仍能打开相关人员 ---------- */
  const emptyVersion = { id:"Vmx3eqmu35g4hxmsi", reqId:"Xkp02S1" };
  await nav("#/version?id=" + emptyVersion.id + "&reqId=" + emptyVersion.reqId + "&tab=overview", "version");
  await waitFor(`!!document.querySelector(".vd-empty-guide [data-vd-members]")`, "空版本相关人员入口", 25000);
  const emptyText = await ev(`document.querySelector(".vd-empty-guide [data-vd-members]").innerText.trim()`);
  ok(/相关人员/.test(emptyText), "空版本引导卡提供「" + emptyText + "」", emptyText);
  await shot("empty-version-members-1440.png");
  await ev(`document.querySelector(".vd-empty-guide [data-vd-members]").click(); true`);
  await waitFor(`!!document.querySelector(".vd-member-sheet")`, "相关人员名单弹层");
  const vdSheet = await ev(`(() => { const s = document.querySelector(".vd-member-sheet");
    return { secs:[...s.querySelectorAll(".vd-member-sec h4")].map(h => h.textContent.replace(/\\s+/g, " ").trim()),
      remind:!!s.querySelector("[data-vd-members-remind]") }; })()`);
  ok(vdSheet.secs.length === 3 && /手动名单/.test(vdSheet.secs.join("|")), "名单分三组（手动 / 负责人 / 提测收件人）", vdSheet);
  ok(vdSheet.remind, "空版本名单可提醒相关人员");
  await shot("empty-version-members-sheet-1440.png");
  await ev(`(() => { const b = document.querySelector(".vd-member-sheet [data-vd-members-x]"); if(b) b.click(); return true; })()`);
  await sleep(300);

  /* ---------- 4. 集级版本详情展示相关人员 ---------- */
  /* 演示库里集级版本大多没有关联工作项，先手动加一位成员，确认 chip 渲染后再移出 */
  const setVersionId = "Xkv10";
  await api(`await API.post("/api/versions/${setVersionId}/members", { userIds:["Xku06"] }).catch(() => null); return true;`);
  await nav("#/set-versions?set=PSXkp02", "set-versions");
  await waitFor(`document.querySelectorAll("#setVersionsBody .sv-tbl tbody tr.data").length > 0`, "集级版本列表", 25000);
  await ev(`(() => { const row = document.querySelector('[data-sv-detail="${setVersionId}"]');
    if(!row) return false; row.click(); return true; })()`);
  await waitFor(`!!document.querySelector("#setVerLayer .sv-section")`, "集级版本详情", 20000);
  const svDetail = await ev(`(() => { const l = document.getElementById("setVerLayer");
    const secs = [...l.querySelectorAll(".sv-section-title")].map(t => t.textContent.replace(/\\s+/g, " ").trim());
    return { secs, chips:l.querySelectorAll(".sv-member-chip").length,
      chipText:[...l.querySelectorAll(".sv-member-chip")].map(c => c.textContent.replace(/\\s+/g, " ").trim()) }; })()`);
  ok(svDetail.secs.some(t => /相关人员/.test(t)), "集级版本详情含相关人员段", svDetail);
  ok(svDetail.chips > 0 && svDetail.chipText.join("|").indexOf("张亮") >= 0, "集级版本详情渲染成员 chip", svDetail);
  await shot("set-version-detail-members-1440.png");
  await api(`await API.del("/api/versions/${setVersionId}/members/Xku06").catch(() => null); return true;`);

  /* ---------- 5. 390 窄屏关注弹层 ---------- */
  if(emptyPlan){
    await send("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:2, mobile:true }, sid);
    await nav("#/release?id=" + encodeURIComponent(emptyPlan.versionId) + "&reqId=" + encodeURIComponent(emptyPlan.reqId) + "&plan=" + encodeURIComponent(emptyPlan.id), "release");
    await waitFor(`!!document.querySelector("[data-prep-watchers]")`, "窄屏发布准备入口", 25000);
    await ev(`document.querySelector("[data-prep-watchers]").click(); true`);
    await waitFor(`!!document.querySelector(".prep-watch-sheet")`, "窄屏关注弹层");
    const box = await ev(`(() => { const s = document.querySelector(".prep-watch-sheet").getBoundingClientRect();
      return { w:Math.round(s.width), h:Math.round(s.height), vw:innerWidth, vh:innerHeight }; })()`);
    ok(box.w <= box.vw && box.h <= box.vh, "窄屏弹层不溢出视口", box);
    await shot("watch-sheet-390.png");
    await send("Emulation.clearDeviceMetricsOverride", {}, sid);
  }

  const realErrors = errors.filter(e => !/favicon|ResizeObserver|ERR_ABORTED/i.test(e));
  ok(realErrors.length === 0, "无未捕获脚本异常", { errors: realErrors.slice(0, 3) });
}catch(ex){
  failed.push("执行异常：" + ex.message);
  console.log("  FAIL " + ex.message);
}finally{
  try{ child.kill("SIGTERM"); }catch(e){ /* noop */ }
}
console.log("\n结果：" + passed + " 通过，" + failed.length + " 失败");
if(failed.length){ console.log(failed.map(f => " - " + f).join("\n")); process.exitCode = 1; }
