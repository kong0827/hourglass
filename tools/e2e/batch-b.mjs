/* 批次 B 回归：跨项目批量改版本、添加工作项理由放宽、记录发布入口。
   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 \
       node tools/e2e/batch-b.mjs [outdir]
   产物：<outdir>/*.png（默认 tools/e2e/shots/batch-b） */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const OUT = path.resolve(process.argv[2] || "tools/e2e/shots/batch-b");
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-batchb-"));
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

  /* ---------- B3 记录发布：侧栏入口 + 无参就地选版本 ---------- */
  const navEntry = await ev(`(() => { const b = document.querySelector('.nav-sub-item[data-view="record"]');
    return b ? b.textContent.trim() : ""; })()`);
  ok(navEntry === "记录发布", "侧栏有「记录发布」入口", { navEntry });
  await nav("#/record", "record");
  await waitFor(`!!document.querySelector("[data-rec-pick]") && !document.querySelector("[data-rec-pick]").disabled`, "记录发布版本选择器", 20000);
  const picker = await ev(`(() => { const s = document.querySelector("[data-rec-pick]");
    const opts = [...s.options].map(o => ({ v:o.value, t:o.textContent.trim(), req:o.getAttribute("data-pick-req") || "" }));
    return { n:opts.length, first:opts[0] || null }; })()`);
  ok(picker.n > 0 && !!picker.first && !!picker.first.v, "无参数时可选择未收尾版本", picker);
  await shot("record-picker-1440.png");
  await ev(`document.querySelector("[data-rec-pick-go]").click(); true`);
  await waitFor(`location.hash.indexOf("versionId=") !== -1 && !!document.querySelector(".record-page .record-card")`, "记录发布表单", 20000);
  ok(true, "选定版本后直接进入记录发布表单");

  /* ---------- B2 跨项目批量改版本 ---------- */
  await ev(`import("./js/core/state.js").then(({state}) => { state.reqAll = true; state.reqIds = []; return true; })`);
  await nav("#/list", "list");
  await waitFor(`document.querySelectorAll(".list-row [data-row-check]:not([disabled])").length > 1`, "工作项列表行", 25000);
  await sleep(600);
  const picked = await ev(`(async () => {
    const { rt } = await import("./js/core/state.js");
    const byReq = {};
    document.querySelectorAll(".list-row").forEach(function(row){
      const cb = row.querySelector("[data-row-check]:not([disabled])");
      if(!cb) return;
      const t = rt.listCache[cb.dataset.rowCheck];
      if(!t || !t.reqId) return;
      (byReq[t.reqId] = byReq[t.reqId] || []).push(cb.dataset.rowCheck);
    });
    const reqIds = Object.keys(byReq);
    if(reqIds.length < 2) return { error:"列表里不足两个项目的可写工作项", reqIds };
    const a = byReq[reqIds[0]][0], b = byReq[reqIds[1]][0];
    [a, b].forEach(function(id){
      const cb = document.querySelector('[data-row-check="' + id + '"]');
      cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles:true }));
    });
    return { a, b, reqA:reqIds[0], reqB:reqIds[1] };
  })()`);
  ok(!picked.error, "选到跨项目的两个工作项", picked);
  if(!picked.error){
    const bar = await ev(`(() => { const b = document.querySelector('#listBulkBar [data-bulk="version"]');
      return { has:b ? true : false, text:document.getElementById("listBulkBar").innerText.replace(/\\s+/g, " ").trim() }; })()`);
    ok(bar.has, "跨项目选区仍提供「改版本」", bar);
    await ev(`document.querySelector('#listBulkBar [data-bulk="version"]').click(); true`);
    await waitFor(`!!document.querySelector(".ver-edit-menu")`, "批量改版本菜单", 20000);
    await sleep(900);
    const menu = await ev(`(() => { const m = document.querySelector(".ver-edit-menu");
      return { note:(m.querySelector(".menu-note") || {}).textContent || "",
        rows:m.querySelectorAll("[data-ver-pick]").length,
        gotoSets:!!m.querySelector("[data-ver-goto-sets]") }; })()`);
    ok(menu.note.indexOf("跨") !== -1, "菜单说明跨项目只列共同版本", menu);
    ok(menu.rows > 0 || menu.gotoSets, "有共同版本可勾选，或给出创建集级版本的出口", menu);
    await shot("bulk-version-cross-1440.png");
    if(menu.gotoSets){
      await ev(`document.querySelector(".ver-edit-menu [data-ver-goto-sets]").click(); true`);
      await waitFor(`document.body.dataset.view === "set-versions"`, "去项目集版本", 15000);
      ok(true, "没有共同版本时可跳到项目集版本");
      await nav("#/list", "list");
    }else{
      await ev(`(() => { const b = document.querySelector(".ver-edit-menu [data-ver-cancel]"); if(b) b.click(); return true; })()`);
    }
    await ev(`(() => { const b = document.querySelector('#listBulkBar [data-bulk="clear"]'); if(b) b.click(); return true; })()`);
  }

  /* ---------- B1 添加工作项：理由只在移出时必填 ---------- */
  const setup = await ev(`(async () => {
    const { API } = await import("./js/core/api.js");
    const marker = "E2E 链路空版本";
    const ov = await API.get("/api/versions/overview");
    const projects = (ov && ov.projects) || [];
    let ver = null;
    for(const p of projects){
      try{ const l = await API.get("/api/versions", { reqId:p.reqId });
        const hit = (l || []).filter(v => v && v.id && String(v.name || "").indexOf(marker) === 0)[0];
        if(hit){ ver = Object.assign({}, hit, { reqId:p.reqId }); break; } }catch(e){}
    }
    if(!ver && projects.length){
      const p = projects[0];
      const v = await API.post("/api/versions", { reqId:p.reqId, name:marker, status:"planned", projectIds:[p.reqId] });
      if(v && v.id) ver = Object.assign({}, v, { reqId:p.reqId });
    }
    if(!ver) return { error:"没有可用的 E2E 版本" };
    const detail = await API.get("/api/versions/" + encodeURIComponent(ver.id));
    const options = await API.get("/api/versions/task-options", { reqId:ver.reqId });
    const bound = (options || []).filter(t => (t.versionIds || []).indexOf(ver.id) !== -1).map(t => t.id);
    const free = (options || []).filter(t => t.deletedAt == null && (t.versionIds || []).indexOf(ver.id) === -1 && t.boardColumn !== "done");
    if(free.length < 2) return { error:"可用工作项不足 2 个", free:free.length };
    const seed = free[0].id, extra = free[1].id;
    /* 先挂一个任务，让版本进入「有工作项」状态，才能打开范围管理弹窗 */
    await API.put("/api/versions/" + encodeURIComponent(ver.id), {
      reqId:ver.reqId, name:detail.name, description:detail.description || null,
      startDate:detail.startDate || null, targetDate:detail.targetDate || null,
      status:detail.status === "active" ? "active" : "planned", revision:detail.revision,
      taskIds:bound.concat([seed]), taskChangeReason:"E2E 批次B 准备"
    });
    return { id:ver.id, reqId:ver.reqId, bound, seed, extra, name:detail.name };
  })()`);
  ok(!setup.error, "准备好带 1 个工作项的测试版本", setup);
  let cleanupNeeded = false;
  if(!setup.error){
    try{
      cleanupNeeded = true;
      await nav("#/version?id=" + encodeURIComponent(setup.id) + "&reqId=" + encodeURIComponent(setup.reqId) + "&tab=scope", "version");
      await waitFor(`!!document.querySelector('[data-vd-tool="tasks"]')`, "管理范围入口", 20000);
      await ev(`document.querySelector('[data-vd-tool="tasks"]').click(); true`);
      await waitFor(`!!document.querySelector(".version-task-sheet [data-version-task-check]")`, "管理工作项弹窗", 25000);
      const label = await ev(`(() => { const t = document.querySelector(".version-task-sheet .version-change-reason");
        return t ? t.textContent.replace(/\\s+/g, " ").trim() : ""; })()`);
      ok(label.indexOf("移出工作项时必填") !== -1, "理由说明改为「移出工作项时必填」", { label });
      /* 纯新增：勾上第二个任务，不填理由直接保存 */
      const checked = await ev(`(() => { const cb = document.querySelector('[data-version-task-check="${setup.extra}"]');
        if(!cb) return false; cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
      ok(checked, "在范围弹窗勾选新工作项");
      await ev(`document.querySelector("[data-version-task-save]").click(); true`);
      await waitFor(`!document.querySelector(".version-task-sheet")`, "保存后关闭弹窗", 20000);
      const afterAdd = await ev(`import("./js/core/api.js").then(({API}) => API.get("/api/versions/task-options", { reqId:${JSON.stringify(setup.reqId)} })).then(rows => rows.some(t => t.id === ${JSON.stringify(setup.extra)} && (t.versionIds || []).indexOf(${JSON.stringify(setup.id)}) !== -1))`);
      ok(!!afterAdd, "纯新增不填理由也能保存成功");
      /* 移出仍要理由：重新打开，取消刚加的任务，空理由保存应被拦下 */
      await ev(`document.querySelector('[data-vd-tool="tasks"]').click(); true`);
      await waitFor(`!!document.querySelector(".version-task-sheet [data-version-task-check]")`, "再次打开管理工作项", 25000);
      await ev(`(() => { const cb = document.querySelector('[data-version-task-check="${setup.extra}"]');
        cb.checked = false; cb.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
      await ev(`document.querySelector("[data-version-task-save]").click(); true`);
      await sleep(700);
      const guard = await ev(`(() => ({ sheet:!!document.querySelector(".version-task-sheet"),
        toast:[...document.querySelectorAll("#toastWrap .toast .tmsg")].map(x => x.textContent).join(" | ") }))()`);
      ok(guard.sheet && guard.toast.indexOf("移出工作项时请填写版本调整理由") !== -1, "移出工作项仍要求填写理由", guard);
      await shot("scope-reason-1440.png");
      await ev(`(() => { const b = document.querySelector("[data-version-task-cancel]"); if(b) b.click(); return true; })()`);
    }finally{
      /* 还原测试版本的关联，避免污染演示数据 */
      if(cleanupNeeded){
        await ev(`(async () => { const { API } = await import("./js/core/api.js");
          const d = await API.get("/api/versions/" + encodeURIComponent(${JSON.stringify(setup.id)}));
          await API.put("/api/versions/" + encodeURIComponent(${JSON.stringify(setup.id)}), {
            reqId:${JSON.stringify(setup.reqId)}, name:d.name, description:d.description || null,
            startDate:d.startDate || null, targetDate:d.targetDate || null,
            status:d.status === "active" ? "active" : "planned", revision:d.revision,
            taskIds:${JSON.stringify(setup.bound || [])}, taskChangeReason:"E2E 批次B 清理"
          });
          return true; })()`).catch(() => {});
      }
    }
  }

  ok(errors.length === 0, "无未捕获异常", errors.slice(0, 3));
}catch(ex){
  failed.push("脚本异常：" + (ex && ex.message || ex));
  console.log("  FAIL 脚本异常：" + (ex && ex.message || ex));
}finally{
  try{ child.kill("SIGKILL"); }catch(e){}
  console.log("\n通过 " + passed + " 项，失败 " + failed.length + " 项；截图目录 " + OUT);
  if(failed.length){ console.log("失败项：\n- " + failed.join("\n- ")); process.exitCode = 1; }
}
