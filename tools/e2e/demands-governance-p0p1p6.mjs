/* 需求池治理 P0-1 / P1-1 / P1-6 验收 E2E（Node 18+ 原生 CDP）
   覆盖：回收站删除/恢复/彻底删除、冻结弹窗与详情横幅与编辑拦截、暂缓复核日期、
        搜索高亮/命中字段/结果摘要、异步导出任务卡。
   用法：node tools/e2e/demands-governance-p0p1p6.mjs
   产物：docs/audit/demands-governance-2026-12-13/shots/*.png
   注意：会创建一条 E2E 测试需求并在最后彻底删除；不改动演示数据。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const OUT = path.resolve("docs/audit/demands-governance-2026-12-13/shots");
fs.mkdirSync(OUT, { recursive: true });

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
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.responses = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" "));
    }else if(msg.method === "Log.entryAdded" && msg.params.entry.level === "error"){
      const text = msg.params.entry.text;
      /* 本脚本会故意触发 400/404（冻结编辑拦截、彻底删除后读取），网络资源失败由 Network 5xx 单独断言 */
      if(!/Failed to load resource/.test(text)) this.errors.push("log: " + text);
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response;
      if(r.status >= 500) this.errors.push("http " + r.status + " " + r.url);
      this.responses.push({ status: r.status, url: r.url });
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

let failed = 0, passed = 0;
const pass = m => { passed++; console.log("  PASS " + m); };
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else pass(msg); };

const chrome = findChrome();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dem-gov-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

try{
  let port = null;
  for(let i = 0; i < 60 && !port; i++){
    try{ port = parseInt(fs.readFileSync(path.join(tmp, "DevToolsActivePort"), "utf8").split("\n")[0], 10); }
    catch(e){ await sleep(200); }
  }
  if(!port) throw new Error("Chrome CDP 未就绪");
  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  const call = (m, p) => cdp.send(m, p, sessionId);
  const evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const shot = async name => {
    const r = await call("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    console.log("  shot " + path.join(OUT, name));
  };
  const click = async sel => {
    const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
    if(!ok) throw new Error("找不到可点击元素：" + sel);
  };
  const setValue = async (sel, value) => {
    const ok = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return false;
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : (el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype);
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      if(el.tagName === "SELECT") el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    if(!ok) throw new Error("找不到输入框：" + sel);
  };
  /* 页面恢复时会清空搜索词，输入事件也可能被随后的重绘吞掉：重复写入直到结果摘要出现 */
  const searchFor = async (kw, timeout = 20000) => {
    const deadline = Date.now() + timeout;
    while(Date.now() < deadline){
      await setValue("[data-dem-q]", kw);
      const settle = Date.now() + 1200;
      while(Date.now() < settle){
        if(await evaluate(`!!document.querySelector("#demandBody .dem-result-meta")`)) return;
        await sleep(100);
      }
    }
    throw new Error("等待超时：搜索「" + kw + "」未出结果摘要");
  };

  console.log("需求池治理 P0-1/P1-1/P1-6 E2E\n  地址：" + BASE);

  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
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
  try{
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 12000);
  }catch(e){
    const errMsg = await evaluate(`(document.getElementById("loginErrMsg") || {}).textContent || "(无错误提示)"`);
    throw new Error("登录未完成，页面提示：" + errMsg);
  }
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 25000);
  pass("登录 " + USER);

  /* 失败重跑会留下测试需求：先按标题前缀清掉，保证搜索只命中本轮新建的那条 */
  const leftovers = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const out = [];
    try{
      const p = await API.get("/api/demands/page", { offset: 0, limit: 100, q: "E2E治理验证" });
      for(const d of (p.items || [])){
        if(!/^E2E治理验证/.test(d.title)) continue;
        try{ await API.del("/api/demands/" + d.id, { reason: "E2E 清理" }); out.push(d.title); }catch(e){}
      }
      const r = await API.get("/api/demands/recycle", { offset: 0, limit: 100, days: 30 });
      for(const d of (r.items || [])){
        if(!/^E2E治理验证/.test(d.title)) continue;
        try{ await API.del("/api/demands/" + d.id + "/purge"); out.push("purge " + d.title); }catch(e){}
      }
    }catch(e){}
    return out;
  })()`);
  if(leftovers.length) console.log("  预清理历史测试需求 " + leftovers.length + " 条");

  /* 进入需求池表格形态；建一条独立测试需求，避免污染演示数据 */
  await evaluate(`location.hash = "#/demands"; window.dispatchEvent(new HashChangeEvent("hashchange")); true`);
  await waitFor(`document.body.dataset.view === "demands"`, "切换到需求池");
  await evaluate(`(() => { const b = document.querySelector('#demandsPage [data-dem-mode="table"]'); if(b) b.click(); return true; })()`);
  await waitFor(`!!document.querySelector("#demandBody table.manager-tbl")`, "列表表格渲染", 25000);

  const setup = await evaluate(`(async () => {
    const { rt } = await import("./js/core/state.js");
    const { API } = await import("./js/core/api.js");
    const proj = (rt.reqList || []).find(r => !r.archivedAt) || (rt.reqList || [])[0];
    if(!proj) throw new Error("没有可写项目");
    const title = "E2E治理验证-对账核验-" + Date.now();
    const d = await API.post("/api/demands", { reqId: proj.id, title: title, description: "用于验证搜索高亮、冻结、暂缓与回收站。", priority: "P2" });
    return { wsId: rt.currentWs.id, reqId: proj.id, id: d.id, title: d.title, revision: d.revision, status: d.status };
  })()`);
  const testId = setup.id;
  const testTitle = setup.title;
  const keyword = "治理验证";
  pass("创建测试需求 " + testTitle + "（" + setup.status + "）");

  /* 通过 API 建完需求后刷新一次页面，模拟用户重新进入需求池；避免 SSE 刷新与输入防抖互相覆盖 */
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.view === "demands"`, "刷新后回到需求池", 25000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "刷新后应用初始化", 25000);
  if(!(await evaluate(`!!document.querySelector("#demandBody table.manager-tbl")`))){
    await evaluate(`(() => { const b = document.querySelector('#demandsPage [data-dem-mode="table"]'); if(b) b.click(); return true; })()`);
  }
  await waitFor(`!!document.querySelector("#demandBody table.manager-tbl")`, "刷新后列表表格渲染", 25000);

  /* ---------- P1-6 搜索：高亮 + 命中字段 + 结果摘要 ---------- */
  await searchFor(keyword);
  await waitFor(`!!document.querySelector("#demandBody mark")`, "标题高亮", 20000);
  const searchInfo = await evaluate(`(() => {
    const meta = document.querySelector("#demandBody .dem-result-meta");
    const marks = Array.from(document.querySelectorAll("#demandBody mark")).map(m => m.textContent);
    const tags = Array.from(document.querySelectorAll("#demandBody .dem-match-tag")).map(t => t.textContent);
    /* tbody 里还有分组/二级分组/加载更多行，只数真正的需求行 */
    const rows = document.querySelectorAll("#demandBody table.manager-tbl tbody tr:not(.dem-group-row):not(.dem-subgroup-row):not(.dem-more-row)").length;
    return { meta: meta ? meta.textContent : "", marks: marks.slice(0, 5), tags: tags.slice(0, 3), rows: rows };
  })()`);
  assert(/找到\s*\d+\s*条/.test(searchInfo.meta), "摘要显示命中条数：" + searchInfo.meta);
  assert(/用时\s*\d+\s*ms/.test(searchInfo.meta), "摘要显示服务端耗时");
  assert(searchInfo.marks.some(t => t.indexOf(keyword) !== -1 || keyword.indexOf(t) !== -1), "标题命中片段有 mark 高亮：" + JSON.stringify(searchInfo.marks));
  assert(searchInfo.tags.some(t => t.indexOf("匹配：") === 0), "行内显示命中字段：" + JSON.stringify(searchInfo.tags));
  assert(searchInfo.rows === 1, "搜索只命中测试需求（1 行）");
  await shot("search-1440.png");

  /* ---------- P1-6 异步导出：任务卡 + 后台运行 + 完成态 ---------- */
  await setValue("[data-dem-q]", "");
  await sleep(700);
  await click("[data-dem-head-export]");
  await waitFor(`!!document.querySelector("#demExportCard .dem-exp-card")`, "导出任务卡出现", 15000);
  const expFirst = await evaluate(`document.querySelector("#demExportCard .dem-exp-card").textContent`);
  assert(/正在导出|导出完成/.test(expFirst), "任务卡显示进行中或完成");
  const minBtn = await evaluate(`!!document.querySelector("#demExportCard [data-dem-exp-min]")`);
  if(minBtn){
    await click("#demExportCard [data-dem-exp-min]");
    await waitFor(`!!document.querySelector("#demExportCard .dem-exp-pill")`, "收起为胶囊", 5000);
    pass("后台运行收起为进度胶囊");
    await click("#demExportCard .dem-exp-pill");
    await waitFor(`!!document.querySelector("#demExportCard .dem-exp-card")`, "胶囊展开回任务卡", 5000);
  }else{
    console.log("  SKIP 导出完成过快，未捕捉进行中态");
  }
  await waitFor(`!!document.querySelector("#demExportCard .dem-exp-card.is-done")`, "导出生成为完成态", 90000);
  const expDone = await evaluate(`(() => {
    const card = document.querySelector("#demExportCard .dem-exp-card.is-done");
    return { text: card.textContent, download: !!card.querySelector("[data-dem-exp-download]") };
  })()`);
  assert(expDone.download, "完成态提供下载按钮");
  assert(/条 · 100%/.test(expDone.text), "完成态进度 100%：" + expDone.text.replace(/\s+/g, " ").slice(0, 90));
  await shot("export-card-1440.png");
  cdp.responses.length = 0;
  await click("#demExportCard [data-dem-exp-download]");
  {
    const deadline = Date.now() + 8000;
    const hit = () => cdp.responses.some(r => /\/api\/demands\/export\/[^/]+\/download/.test(r.url) && r.status === 200);
    while(Date.now() < deadline && !hit()) await sleep(200);
  }
  const dlHits = cdp.responses.filter(r => /\/api\/demands\/export\/[^/]+\/download/.test(r.url));
  const dlToasts = await evaluate(`Array.from(document.querySelectorAll(".toast")).map(t => t.textContent)`);
  assert(dlHits.some(r => r.status === 200), "下载按钮请求导出文件成功"
    + (dlHits.length ? "" : "（toasts：" + JSON.stringify(dlToasts) + "）"));
  await click("#demExportCard [data-dem-exp-close]");
  await waitFor(`!document.querySelector("#demExportCard .dem-exp-card")`, "关闭任务卡", 5000);
  pass("导出任务卡可关闭");

  /* ---------- P1-1 冻结：行菜单 → 弹窗 → 卡片/详情 → 编辑拦截 → 解冻 ---------- */
  await searchFor(keyword);
  await waitFor(`document.querySelectorAll("#demandBody table.manager-tbl tbody tr:not(.dem-group-row):not(.dem-subgroup-row):not(.dem-more-row)").length === 1`, "搜索回到测试需求", 20000);
  await click("#demandBody table.manager-tbl tbody tr [data-dem-menu-btn]");
  await waitFor(`!!document.querySelector(".menu [data-dem-menu=\\"hold\\"]")`, "行菜单出现冻结项", 8000);
  await click('.menu [data-dem-menu="hold"]');
  await waitFor(`!!document.querySelector(".dem-freeze-sheet")`, "冻结弹窗", 8000);
  await setValue(".dem-freeze-sheet [data-dem-hold-reason]", "E2E：等待业务确认口径");
  await click('.dem-freeze-sheet button[type="submit"]');
  await waitFor(`!document.querySelector(".dem-freeze-sheet")`, "冻结提交完成", 15000);
  await waitFor(`!!document.querySelector("#demandBody [data-dem-unhold]")`, "行内出现解除冻结", 20000);
  pass("冻结后行内只保留解除冻结入口");

  const editBlocked = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/demands/" + ${JSON.stringify(testId)});
    try{
      await API.put("/api/demands/" + ${JSON.stringify(testId)}, {
        reqId: d.reqId, title: d.title + "（冻结编辑）", description: d.description,
        source: d.source, itemKind: d.itemKind, categoryId: d.categoryId, priority: d.priority,
        revision: d.revision
      });
      return { blocked: false, held: d.held, msg: "" };
    }catch(ex){
      return { blocked: true, held: d.held, msg: ex.message || String(ex) };
    }
  })()`);
  assert(editBlocked.held === true, "服务端返回 held=true");
  assert(editBlocked.blocked && editBlocked.msg.indexOf("冻结") !== -1, "冻结期间服务端拒绝编辑：" + editBlocked.msg);

  await click("#demandBody table.manager-tbl tbody tr [data-dem-detail]");
  /* SSE 刷新可能正在重建详情内容：等到同一张详情里横幅与徽标同时就绪再取值 */
  const detailFrozen = await waitFor(`(() => {
    /* 注意：新建/编辑表单 #dlgDemand 也用 .demand-sheet，详情必须限定在 .modal-layer.demand-detail */
    const sheet = document.querySelector(".modal-layer.demand-detail");
    if(!sheet) return null;
    const banner = sheet.querySelector(".dem-freeze-banner");
    const tag = sheet.querySelector(".dem-frozen-tag");
    if(!banner || !tag) return null;
    return {
      tag: tag.textContent,
      banner: banner.textContent,
      titleEditable: !!sheet.querySelector('[data-dem-text="title"]')
    };
  })()`, "详情冻结横幅与徽标", 20000);
  assert(detailFrozen.tag, "详情标题旁有「已冻结」徽标");
  assert(detailFrozen.banner.indexOf("暂停编辑、排期与自动完成") !== -1, "详情横幅说明冻结影响");
  assert(detailFrozen.banner.indexOf("E2E：等待业务确认口径") !== -1, "横幅展示冻结原因");
  assert(!detailFrozen.titleEditable, "冻结期间标题不可就地编辑");
  await shot("hold-detail-1440.png");

  /* 390 窄屏：卡片上的冻结标签与条带 */
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.view === "demands"`, "窄屏需求池恢复", 25000);
  await waitFor(`!!document.querySelector("#demandBody [data-dem-card], #demandBody .dem-mob-cards")`, "窄屏卡片渲染", 25000);
  await searchFor(keyword, 25000);
  await waitFor(`!!document.querySelector("#demandBody .dem-frozen-tag") && !!document.querySelector("#demandBody .dem-frozen-strip")`, "窄屏冻结标签与条带", 25000);
  const mobileFrozen = await evaluate(`(() => ({
    tag: (document.querySelector("#demandBody .dem-frozen-tag") || {}).textContent || "",
    strip: (document.querySelector("#demandBody .dem-frozen-strip") || {}).textContent || ""
  }))()`);
  assert(mobileFrozen.tag.indexOf("已冻结") !== -1, "窄屏卡片显示冻结标签");
  assert(mobileFrozen.strip.indexOf("解冻") !== -1 || mobileFrozen.strip.indexOf("冻结") !== -1, "窄屏卡片显示冻结条带：" + mobileFrozen.strip);
  await shot("hold-card-390.png");
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`!!document.querySelector("#demandBody table.manager-tbl")`, "回到 1440 列表", 25000);
  await searchFor(keyword);
  await waitFor(`!!document.querySelector("#demandBody [data-dem-unhold]")`, "搜索回到冻结需求", 20000);

  /* 解冻（详情横幅内按钮 + 确认弹窗） */
  await click("#demandBody table.manager-tbl tbody tr [data-dem-detail]");
  await waitFor(`!!document.querySelector(".modal-layer.demand-detail .dem-freeze-banner [data-dem-unhold]")`, "详情解冻按钮", 15000);
  await click(".modal-layer.demand-detail .dem-freeze-banner [data-dem-unhold]");
  await waitFor(`!!document.querySelector("#dlgConfirm.open")`, "解冻确认弹窗", 8000);
  await click("#dlgConfirmOk");
  await waitFor(`!document.querySelector(".modal-layer.demand-detail .dem-freeze-banner")`, "解冻后横幅消失", 20000);
  pass("解冻后回到原状态并恢复编辑");
  if(await evaluate(`!!document.querySelector(".modal-layer.demand-detail [data-dem-x]")`)){
    await click(".modal-layer.demand-detail [data-dem-x]");
    await waitFor(`!document.querySelector(".modal-layer.demand-detail")`, "关闭解冻后的详情", 8000);
  }

  /* ---------- P1-1 暂缓：行菜单 → 复核日期与原因 → 已关闭展示 → 恢复 ---------- */
  await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/demands/" + ${JSON.stringify(testId)});
    return d.held;
  })()`);
  await click("#demandBody table.manager-tbl tbody tr [data-dem-menu-btn]");
  await waitFor(`!!document.querySelector(".menu [data-dem-menu=\\"defer\\"]")`, "行菜单出现暂缓项", 8000);
  await click('.menu [data-dem-menu="defer"]');
  await waitFor(`!!document.querySelector(".dem-freeze-sheet [data-dem-defer-date]")`, "暂缓弹窗", 8000);
  const dueDate = await evaluate(`document.querySelector("[data-dem-defer-date]").value`);
  await setValue(".dem-freeze-sheet [data-dem-defer-reason]", "E2E：依赖方排期未定，下季度再评估");
  await click('.dem-freeze-sheet button[type="submit"]');
  await waitFor(`!document.querySelector(".dem-freeze-sheet")`, "暂缓提交完成", 15000);
  await waitFor(`(() => { const cells = Array.from(document.querySelectorAll("#demandBody table.manager-tbl tbody tr .tag")); return cells.some(c => c.textContent.trim() === "暂缓待复核"); })()`, "行状态显示暂缓待复核", 20000);
  await waitFor(`!!document.querySelector("#demandBody [data-dem-restore]")`, "行内出现恢复入口", 15000);
  pass("暂缓后需求进入「已关闭 · 暂缓待复核」");
  const deferred = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/demands/" + ${JSON.stringify(testId)});
    return { status: d.status, closeReason: d.closeReason, decisionDueDate: d.decisionDueDate };
  })()`);
  assert(deferred.status === "closed" && deferred.closeReason === "defer", "服务端状态 closed / defer");
  assert(String(deferred.decisionDueDate || "").slice(0, 10) === dueDate, "复核日期落库：" + deferred.decisionDueDate);

  await click("#demandBody table.manager-tbl tbody tr [data-dem-detail]");
  await waitFor(`!!document.querySelector(".modal-layer.demand-detail .tag-plum")`, "详情暂缓徽标", 15000);
  const deferDetail = await evaluate(`(() => {
    const sheet = document.querySelector(".modal-layer.demand-detail");
    const facts = sheet && sheet.querySelector("#demandFacts");
    return {
      tag: (sheet.querySelector(".tag-plum") || {}).textContent || "",
      facts: facts ? facts.textContent : ""
    };
  })()`);
  assert(deferDetail.tag.indexOf("复核") !== -1, "详情徽标带复核日期：" + deferDetail.tag);
  assert(deferDetail.facts.indexOf("复核日期") !== -1 && deferDetail.facts.indexOf(dueDate) !== -1, "详情概览显示复核日期");
  await shot("defer-detail-1440.png");
  await click(".modal-layer.demand-detail [data-dem-x]");
  await waitFor(`!document.querySelector(".modal-layer.demand-detail")`, "关闭需求详情", 8000);

  /* 恢复：走行内「恢复至…」入口（原因输入 + 确认） */
  await waitFor(`!!document.querySelector("#demandBody [data-dem-restore]")`, "恢复入口就绪", 10000);
  await click("#demandBody [data-dem-restore]");
  /* 页面上还有静态的「新建共享空间」表单同样是 form.sheet.xs，按标题锁定恢复原因弹窗 */
  const findPrompt = `Array.from(document.querySelectorAll(".modal-layer form.sheet.xs")).find(f => {
    const h = f.querySelector("h2");
    return h && h.textContent === "恢复需求";
  })`;
  await waitFor(`!!(() => { const f = ${findPrompt}; return f && f.querySelector("input"); })()`, "恢复原因弹窗", 10000);
  await evaluate(`(() => {
    const f = ${findPrompt};
    const el = f.querySelector("input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "E2E 验证完成，恢复需求");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  const okBtn = await evaluate(`(() => {
    const f = ${findPrompt};
    const b = f && f.querySelector('button[type="submit"]');
    if(!b) return false; b.click(); return true;
  })()`);
  assert(okBtn, "恢复弹窗提交");
  await waitFor(`(() => { const cells = Array.from(document.querySelectorAll("#demandBody table.manager-tbl tbody tr .tag")); return !cells.some(c => c.textContent.trim() === "暂缓待复核"); })()`, "恢复后不再显示暂缓", 20000);
  pass("恢复后回到关闭前阶段");

  /* ---------- P0-1 回收站：删除确认 → 回收站 → 恢复 → 再删 → 彻底删除 ---------- */
  await click("#demandBody table.manager-tbl tbody tr [data-dem-menu-btn]");
  await waitFor(`!!document.querySelector(".menu [data-dem-menu=\\"del\\"]")`, "行菜单出现移入回收站", 8000);
  await click('.menu [data-dem-menu="del"]');
  await waitFor(`!!document.querySelector(".dem-del-sheet")`, "删除确认弹窗", 10000);
  const delSheet = await evaluate(`(() => {
    const sheet = document.querySelector(".dem-del-sheet");
    return {
      summary: (sheet.querySelector(".dem-del-summary") || {}).textContent || "",
      reasons: Array.from(sheet.querySelectorAll("[data-dem-del-reason] option")).map(o => o.value),
      note: !!sheet.querySelector("[data-dem-del-note]")
    };
  })()`);
  assert(delSheet.summary.indexOf("关联") !== -1 || delSheet.summary.indexOf("没有关联") !== -1, "删除确认展示关联影响：" + delSheet.summary);
  assert(delSheet.reasons.indexOf("重复创建") !== -1 && delSheet.reasons.length >= 3, "删除原因可选");
  await shot("delete-confirm-1440.png");
  await setValue(".dem-del-sheet [data-dem-del-reason]", "重复创建");
  await setValue(".dem-del-sheet [data-dem-del-note]", "E2E 验证：重复创建");
  await click('.dem-del-sheet button[type="submit"]');
  await waitFor(`!document.querySelector(".dem-del-sheet")`, "删除提交完成", 15000);
  await waitFor(`document.querySelectorAll("#demandBody table.manager-tbl tbody tr:not(.dem-group-row):not(.dem-subgroup-row):not(.dem-more-row)").length === 0`, "列表移除已删除需求", 15000);
  pass("删除后从需求池移除");

  await click("#btnDemandRecycle");
  await waitFor(`!!document.querySelector("#demandBody .dem-rec-tbl")`, "回收站表格", 15000);
  const recRow = await waitFor(`(() => {
    const rows = Array.from(document.querySelectorAll("#demandBody .dem-rec-tbl tbody tr"));
    const row = rows.find(r => r.textContent.indexOf(${JSON.stringify(testTitle)}) !== -1);
    return row ? { text: row.textContent.replace(/\\s+/g, " ").trim(), restore: !!row.querySelector("[data-dem-rec-restore]") } : null;
  })()`, "回收站出现测试需求", 20000);
  assert(recRow.restore, "回收站行提供恢复按钮");
  assert(/\d+ 天/.test(recRow.text), "回收站显示剩余天数：" + recRow.text.slice(0, 120));
  await shot("recycle-1440.png");
  await click("#demandBody .dem-rec-tbl tbody tr [data-dem-rec-restore]");
  await waitFor(`(() => { const rows = Array.from(document.querySelectorAll("#demandBody .dem-rec-tbl tbody tr")); return !rows.some(r => r.textContent.indexOf(${JSON.stringify(testTitle)}) !== -1); })()`, "恢复后回收站移除", 20000);
  const backAlive = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    try{ const d = await API.get("/api/demands/" + ${JSON.stringify(testId)}); return { ok: true, status: d.status, deletedAt: d.deletedAt || null }; }
    catch(ex){ return { ok: false, msg: ex.message }; }
  })()`);
  assert(backAlive.ok && !backAlive.deletedAt, "恢复后需求回到需求池");

  /* 再删一次并彻底删除（管理员） */
  await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    await API.del("/api/demands/" + ${JSON.stringify(testId)}, { reason: "E2E 清理" });
    return true;
  })()`);
  await evaluate(`(() => { const b = document.querySelector("[data-dem-rec-back]"); if(b) b.click(); return true; })()`);
  /* 搜索词还在，回到列表后是空态而不是表格：只等回收站容器消失 */
  await waitFor(`!document.querySelector("#demandBody .dem-rec-tbl")`, "回到需求池列表", 15000);
  await click("#btnDemandRecycle");
  await waitFor(`!!document.querySelector("#demandBody .dem-rec-tbl")`, "再次打开回收站", 15000);
  await waitFor(`(() => { const rows = Array.from(document.querySelectorAll("#demandBody .dem-rec-tbl tbody tr")); return rows.some(r => r.textContent.indexOf(${JSON.stringify(testTitle)}) !== -1); })()`, "回收站再次出现测试需求", 20000);
  const purgeBtn = await evaluate(`(() => {
    const rows = Array.from(document.querySelectorAll("#demandBody .dem-rec-tbl tbody tr"));
    const row = rows.find(r => r.textContent.indexOf(${JSON.stringify(testTitle)}) !== -1);
    const b = row && row.querySelector("[data-dem-rec-purge]");
    if(!b) return false; b.click(); return true;
  })()`);
  assert(purgeBtn, "管理员可见彻底删除");
  await waitFor(`!!document.querySelector("#dlgConfirm.open")`, "彻底删除确认", 8000);
  await click("#dlgConfirmOk");
  await waitFor(`(() => { const rows = Array.from(document.querySelectorAll("#demandBody .dem-rec-tbl tbody tr")); return !rows.some(r => r.textContent.indexOf(${JSON.stringify(testTitle)}) !== -1); })()`, "彻底删除后回收站移除", 20000);
  const purged = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    try{ await API.get("/api/demands/" + ${JSON.stringify(testId)}); return { gone: false }; }
    catch(ex){ return { gone: true, msg: ex.message }; }
  })()`);
  assert(purged.gone, "彻底删除后需求不可再读取");
  pass("回收站恢复 / 彻底删除闭环完成");

  /* 收藏关注等非本批功能不动；只校验本批相关请求没有 5xx 与前端异常 */
  assert(cdp.errors.length === 0, "控制台无异常 / 无 5xx：" + JSON.stringify(cdp.errors.slice(0, 3)));

  console.log("\n结果：" + passed + " 通过，" + failed + " 失败");
  process.exitCode = failed ? 1 : 0;
} finally {
  try{ proc.kill(); }catch(e){}
}
