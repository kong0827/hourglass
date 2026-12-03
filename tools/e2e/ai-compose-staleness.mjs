/* 4.4 工作项半自动成文 + 3.4 文档陈旧检测 端到端验证（真实后端 + 本地 mock 模型）
   覆盖：
     A 列表勾选同项目工作项 → 批量条「✦ 整理成文档」→ 预览（按模块聚章、任务摘要、反推需求字段）；
     B 1440/390 预览布局；跨项目选区被拦截；
     C 确认保存：建文档草稿，可选建需求并把所选工作项回填到该需求；回读一致；
     D 文档关联需求后出现「内容可能过时」提示条（零模型）、变更清单可展开；
     E 「忽略本次」本机记住，重新打开不再提示；清掉记忆后再次提示；
     F 「AI 修订草稿」按节给改前/改后，勾选后应用并保存；正文保留未改章节，提示条消失；
     G 结束后删除本次文档/需求，恢复工作项关联。
   环境：E2E_BASE 指向本地前端预览（默认 8086）；E2E_USER/E2E_PASS 登录口令。
   前置：后端连本地库，平台/个人 AI 指向 mock（见 /tmp/hg-batch3/mock-ai.mjs）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8086/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "admin123";
const LOGIN_USER = process.env.E2E_USER || "admin";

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
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw) {
    let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method === "Runtime.exceptionThrown") {
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" "));
    }
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9482);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ai-compose-stale-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
let call, evaluate, waitFor;
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
const shot = async name => {
  try { await evaluate(`(() => { document.getAnimations().forEach(a => { try { a.finish(); } catch(e){} }); return true; })()`); } catch (e) {}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-ai-compose-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};
const setViewport = (w, h, mobile) => call("Emulation.setDeviceMetricsOverride", {
  width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile
});

const TS = Date.now();
const DOC_TITLE = "E2E 半自动成文 " + TS;
const DEMAND_TITLE = "E2E 反推需求 " + TS;
const STALE_DOC_TITLE = "E2E 陈旧检测 " + TS;
const STALE_DEMAND_TITLE = "E2E 陈旧需求 " + TS;
const created = { docs: [], demands: [] };
let cleanupFn = null;
let sweep = null;
let ownerDelete = null;

try {
  let version = null;
  for (let i = 0; i < 60 && !version; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch (e) { await sleep(250); }
  }
  if (!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); } catch (e) {}
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while (Date.now() < deadline) {
      try { last = await evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);

  console.log("4.4 半自动成文 + 3.4 陈旧检测端到端验证（真实后端）\n  地址：" + BASE);
  await setViewport(1440, 900, false);
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await evaluate(`(() => {
    const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("uName", ${JSON.stringify(LOGIN_USER)}); set("uPass", ${JSON.stringify(PASS)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 30000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 30000);
  const wsId = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  console.log("  当前空间：" + wsId);
  await evaluate(`Promise.all([
    navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))) : null,
    window.caches ? caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))) : null
  ])`);
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.view`, "刷新完成", 30000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用重新初始化", 30000);

  /* 需求删除仅空间主可用（@RequireRole owner），admin 会 403：
     清理时另开无痕上下文以空间主登录，文档仍用 admin 删（进回收站） */
  const OWNER_USER = process.env.E2E_OWNER_USER || "kongxiangjin";
  const withOwner = async fn => {
    const ctx = await cdp.send("Target.createBrowserContext", {});
    let targetId = null;
    try {
      const t = await cdp.send("Target.createTarget", { url: BASE + "/login.html", browserContextId: ctx.browserContextId });
      targetId = t.targetId;
      const a = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      const sid = a.sessionId;
      const ev = async expr => {
        const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }, sid);
        if (r.exceptionDetails) throw new Error("owner 执行失败：" + ((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text));
        return r.result ? r.result.value : undefined;
      };
      const waitEv = async (expr, label, timeout = 30000) => {
        const dl = Date.now() + timeout; let last;
        while (Date.now() < dl) { try { last = await ev(expr); if (last) return last; } catch (e) { last = e.message; } await sleep(200); }
        throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
      };
      await waitEv("document.readyState === 'complete' && !!document.getElementById('loginForm')", "空间主登录页");
      await ev(`(() => {
        const set = (id, v) => { const el = document.getElementById(id);
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
          el.dispatchEvent(new Event("input", { bubbles: true })); };
        set("uName", ${JSON.stringify(OWNER_USER)}); set("uPass", ${JSON.stringify(PASS)});
        document.getElementById("btnLogin").click(); return true;
      })()`);
      await waitEv("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "空间主登录完成");
      await waitEv(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "空间主初始化");
      return await fn(ev);
    } finally {
      if (targetId) { try { await cdp.send("Target.closeTarget", { targetId }); } catch (e) {} }
      try { await cdp.send("Target.disposeBrowserContext", { browserContextId: ctx.browserContextId }); } catch (e) {}
    }
  };
  ownerDelete = ids => {
    const list = (ids || []).filter(Boolean);
    if (!list.length) return Promise.resolve({ ok: 0, fail: 0 });
    return withOwner(ev => ev(`import("./js/core/api.js").then(function(m){
      var ids = ${JSON.stringify(list)};
      return Promise.all(ids.map(function(id){
        return m.API.del("/api/demands/" + id).then(function(){ return { id: id, ok: true }; })
          .catch(function(e){ return { id: id, ok: false, err: (e && e.message) || String(e) }; });
      }));
    })`));
  };
  const titlePrefixes = { docs: ["E2E 半自动成文 ", "E2E 陈旧检测 "], demands: ["E2E 反推需求 ", "E2E 陈旧需求 "] };
  const collectByTitle = async (path, prefixes, param) => {
    const out = [];
    for (const p of prefixes) {
      const q = {}; q[param] = p; q.limit = 50;
      const page = await evaluate(`import("./js/core/api.js").then(function(m){ return m.API.get(${JSON.stringify(path)}, ${JSON.stringify(q)}); })`);
      (page.items || []).forEach(x => { if (String(x.title || "").indexOf(p) === 0 && out.indexOf(x.id) < 0) out.push(x.id); });
    }
    return out;
  };
  sweep = async () => {
    const docs = await collectByTitle("/api/req-docs", titlePrefixes.docs, "keyword");
    const demands = await collectByTitle("/api/demands", titlePrefixes.demands, "q");
    if (docs.length) {
      await evaluate(`import("./js/core/api.js").then(function(m){
        var ids = ${JSON.stringify(docs)};
        return Promise.all(ids.map(function(id){ return m.API.del("/api/req-docs/" + id).catch(function(){}); }));
      })`);
    }
    const demandRes = await ownerDelete(demands);
    return { docs: docs.length, demands: demands.length, demandDelete: demandRes };
  };
  cleanupFn = async () => {
    const docs = created.docs.slice();
    const demands = created.demands.slice();
    if (docs.length) {
      await evaluate(`import("./js/core/api.js").then(function(m){
        var ids = ${JSON.stringify(docs)};
        ids.forEach(function(id){ try { window.localStorage.removeItem("hg.docStale.ack.v1." + id); } catch(e){} });
        return Promise.all(ids.map(function(id){ return m.API.del("/api/req-docs/" + id).catch(function(){}); }));
      })`);
    }
    const demandRes = await ownerDelete(demands);
    return { docs: docs.length, demands: demands.length, demandDelete: demandRes };
  };

  console.log("\n[0] 清扫上次残留的 E2E 测试数据");
  const swept = await sweep();
  console.log("  SWEEP " + JSON.stringify(swept));

  /* ---------------- A. 列表勾选与预览 ---------------- */
  console.log("\n[A] 批量条「整理成文档」与预览");
  await evaluate(`location.hash = "#/list"; window.dispatchEvent(new HashChangeEvent("hashchange")); true`);
  await waitFor(`document.body.dataset.view === "list"`, "列表视图", 20000);
  await waitFor(`document.querySelectorAll("[data-row-check]").length >= 2`, "列表行渲染", 30000);
  const cand = await evaluate(`import("./js/core/state.js").then(({rt}) => {
    var cbs = Array.prototype.slice.call(document.querySelectorAll("[data-row-check]"));
    var items = cbs.map(function(cb){ var t = rt.listCache[cb.dataset.rowCheck] || {};
      return { id: cb.dataset.rowCheck, reqId: t.reqId || null, demandId: t.demandId || null, title: t.title || "" }; });
    var groups = {};
    items.forEach(function(t){ if(!t.reqId) return; (groups[t.reqId] = groups[t.reqId] || []).push(t); });
    var pair = null, pid = null;
    Object.keys(groups).some(function(k){
      var free = groups[k].filter(function(t){ return !t.demandId; });
      if(free.length >= 2){ pair = free.slice(0, 2); pid = k; return true; }
      return false;
    });
    var other = null;
    if(pid){ Object.keys(groups).some(function(k){
      if(k !== pid && groups[k].length){ other = groups[k][0]; return true; } return false; }); }
    return { total: items.length, pid: pid, pair: pair, other: other };
  })`);
  console.log("  CAND " + JSON.stringify(cand));
  if (!cand.pair) throw new Error("列表里没有同项目且未归属需求的 2 个可见工作项，无法继续");
  assert(!!cand.pid, "找到同项目工作项对：" + cand.pid);

  const setChecked = ids => evaluate(`(() => {
    var ids = ${JSON.stringify(ids)};
    Array.prototype.forEach.call(document.querySelectorAll("[data-row-check]"), function(cb){
      if(ids.indexOf(cb.dataset.rowCheck) >= 0 && !cb.checked){ cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles: true })); }
    });
    return true;
  })()`);
  const clearSel = () => evaluate(`(() => { var b = document.querySelector('[data-bulk="clear"]'); if(b){ b.click(); return true; } return false; })()`);

  if (cand.other) {
    await setChecked([cand.pair[0].id, cand.other.id]);
    await waitFor(`!!document.querySelector('[data-bulk="doc"]')`, "批量条");
    await click('[data-bulk="doc"]');
    const warn = await waitFor(`(() => {
      var ts = Array.prototype.slice.call(document.querySelectorAll("#toastWrap .toast .tmsg"));
      var hit = ts.filter(function(x){ return /只能把同一项目下的工作项整理成一份文档/.test(x.textContent); }).pop();
      return hit ? hit.textContent : null; })()`, "跨项目提示", 8000);
    assert(!!warn, "跨项目选区被拦截：" + warn);
    await clearSel();
    await sleep(300);
  } else {
    console.log("  SKIP 列表里没有第二个项目，跳过跨项目拦截");
  }

  await setChecked(cand.pair.map(t => t.id));
  await waitFor(`!!document.querySelector('[data-bulk="doc"]')`, "批量条出现");
  await click('[data-bulk="doc"]');
  const preview = await waitFor(`(() => {
    var d = document.querySelector(".ai-doc-layer");
    if(!d) return null;
    var t = d.querySelector("#aiDocTitle");
    if(!t || !t.value) return null;
    return { title: t.value, facts: (d.querySelector("#aiDocFacts") || {}).textContent || "",
      secs: d.querySelectorAll(".ai-doc-sec").length, tasks: d.querySelectorAll(".ai-doc-task").length,
      docs: d.querySelectorAll(".ai-doc-doc").length,
      draftDemand: (d.querySelector("#aiDocDemandTitle") || {}).value || "" };
  })()`, "成文预览", 60000);
  console.log("  PREVIEW " + JSON.stringify(preview));
  assert(preview.secs >= 1, "预览按模块聚成章节：" + preview.secs + " 章");
  assert(preview.tasks >= 2, "章节里列出所选工作项：" + preview.tasks + " 项");
  assert(preview.facts.indexOf("2 个工作项") >= 0, "预览事实行含「2 个工作项」：" + preview.facts);
  assert(preview.facts.indexOf("按模块规则整理") === -1, "本次走模型润色（非规则回退）");

  await shot("44-compose-1440");

  console.log("\n[B] 390 预览布局");
  await setViewport(390, 844, true);
  await sleep(400);
  const narrow = await evaluate(`(() => {
    var s = document.querySelector(".ai-doc-sheet");
    if(!s) return null;
    var r = s.getBoundingClientRect();
    return { w: Math.round(r.width), vw: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  })()`);
  assert(!!narrow && narrow.w <= 390, "390 预览面板不超宽：" + JSON.stringify(narrow));
  await shot("44-compose-390");
  await setViewport(1440, 900, false);
  await sleep(300);

  console.log("\n[C] 确认保存：文档草稿 + 反推需求 + 回填工作项");
  const filled = await evaluate(`(() => {
    var d = document.querySelector(".ai-doc-layer");
    var set = function(sel, v){ var el = d.querySelector(sel);
      var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("#aiDocTitle", ${JSON.stringify(DOC_TITLE)});
    var cb = d.querySelector("#aiDocDemand");
    if(!cb.checked){ cb.checked = true; cb.dispatchEvent(new Event("change", { bubbles: true })); }
    set("#aiDocDemandTitle", ${JSON.stringify(DEMAND_TITLE)});
    set("#aiDocDemandDesc", "由所选工作项整理，确认后创建。");
    return { fieldsShown: d.querySelector("#aiDocDemandFields") && !d.querySelector("#aiDocDemandFields").hidden };
  })()`);
  assert(!!filled.fieldsShown, "勾选反推需求后出现标题/说明字段");
  await click(".ai-doc-layer [data-aidoc-save]");
  const saveToast = await waitFor(`(() => {
    var ts = Array.prototype.slice.call(document.querySelectorAll("#toastWrap .toast .tmsg"));
    var hit = ts.filter(function(x){ return /已保存文档/.test(x.textContent); }).pop();
    return hit ? hit.textContent : null; })()`, "保存提示", 30000);
  console.log("  TOAST " + saveToast);
  assert(saveToast.indexOf("并创建需求") >= 0, "保存同时创建需求");
  assert(/回填 2 个工作项/.test(saveToast), "保存后回填所选工作项");
  await waitFor(`!document.querySelector(".ai-doc-layer")`, "预览已关闭", 5000);

  const docFind = await evaluate(`import("./js/core/api.js").then(function(m){
    return m.API.get("/api/req-docs", { keyword: ${JSON.stringify(DOC_TITLE)} }); })
    .then(function(d){ var hit = (d.items || []).filter(function(x){ return x.title === ${JSON.stringify(DOC_TITLE)}; })[0]; return hit ? { id: hit.id, status: hit.status } : null; })`);
  assert(!!docFind && !!docFind.id, "通过接口找到新建文档：" + JSON.stringify(docFind));
  if (docFind) created.docs.push(docFind.id);
  assert(docFind && docFind.status === "draft", "新文档为草稿态：" + (docFind || {}).status);
  const docDetail = await evaluate(`import("./js/core/api.js").then(function(m){ return m.API.get("/api/req-docs/" + ${JSON.stringify(docFind.id)}); })`);
  assert(String(docDetail.content || "").indexOf("## 1 ") >= 0, "正文按模块起章（## 1 …）");
  assert(String(docDetail.content || "").indexOf(cand.pair[0].title) >= 0, "正文包含所选工作项标题");
  const docDemands = await evaluate(`import("./js/core/api.js").then(function(m){ return m.API.get("/api/req-docs/" + ${JSON.stringify(docFind.id)} + "/demands"); })`);
  assert((docDemands.items || []).length === 1, "文档关联 1 条需求");
  const demandId = docDemands.items && docDemands.items[0] && docDemands.items[0].id;
  if (demandId) created.demands.push(demandId);
  assert(docDemands.items && docDemands.items[0] && docDemands.items[0].title === DEMAND_TITLE, "需求标题一致：" + ((docDemands.items || [])[0] || {}).title);
  const t1 = await evaluate(`import("./js/core/api.js").then(function(m){ return m.API.get("/api/task/" + ${JSON.stringify(cand.pair[0].id)}); })`);
  assert(t1 && t1.demandId === demandId, "工作项已回填到新需求：" + (t1 || {}).demandId);

  /* ---------------- D. 陈旧检测 ---------------- */
  console.log("\n[D] 文档陈旧提示条（零模型）");
  const seeded = await evaluate(`import("./js/core/api.js").then(function(m){
    return m.API.post("/api/demands", { reqId: ${JSON.stringify(cand.pid)}, title: ${JSON.stringify(STALE_DEMAND_TITLE)}, description: "E2E 陈旧检测种子" });
  }).then(function(d){ return { demandId: d.id }; })`);
  const staleDoc = await evaluate(`import("./js/core/api.js").then(function(m){
    return m.API.post("/api/req-docs", { reqId: ${JSON.stringify(cand.pid)}, title: ${JSON.stringify(STALE_DOC_TITLE)},
      content: "# 背景\\n\\n原有背景说明。\\n\\n# 范围\\n\\n原有范围说明。\\n", format: "markdown",
      docType: "requirement", status: "draft" });
  })`);
  created.demands.push(seeded.demandId);
  created.docs.push(staleDoc.id);
  console.log("  种子：doc=" + staleDoc.id + " demand=" + seeded.demandId);
  await sleep(1300);
  await evaluate(`import("./js/core/api.js").then(function(m){
    return m.API.post("/api/demands/" + ${JSON.stringify(seeded.demandId)} + "/docs", { docId: ${JSON.stringify(staleDoc.id)} }); })`);
  const staleApi = await evaluate(`import("./js/core/api.js").then(function(m){ return m.API.get("/api/req-docs/" + ${JSON.stringify(staleDoc.id)} + "/staleness"); })`);
  console.log("  STALE " + JSON.stringify({ stale: staleApi.stale, summary: staleApi.summary, items: (staleApi.items || []).map(function(i){ return i.kind; }) }));
  assert(staleApi.stale === true, "接口判定文档过时");
  assert(String(staleApi.summary || "").indexOf("需求变更 1 项") >= 0, "摘要含「需求变更 1 项」：" + staleApi.summary);
  assert((staleApi.items || []).some(function(i){ return i.kind === "demand_linked"; }), "变更清单含新关联需求");

  /* 深链只在整页加载时消费一次：同文档改 hash 不会重载，必须先离开页面 */
  await call("Page.navigate", { url: "about:blank" });
  await sleep(300);
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(staleDoc.id) + "&view=read" });
  await waitFor(`document.body && document.body.dataset.view === "requirements"`, "文档阅读视图", 30000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "登录会话", 30000);
  await waitFor(`(() => { var t = document.querySelector("#reqDocReader .rrd-title-text"); return t && t.textContent === ${JSON.stringify(STALE_DOC_TITLE)}; })()`, "阅读页正文", 30000);
  await waitFor(`(() => { var b = document.getElementById("rrdStale"); return b && !b.hidden && b.getAttribute("data-doc") === ${JSON.stringify(staleDoc.id)}; })()`, "陈旧提示条", 20000);
  const banner = await evaluate(`(() => {
    var b = document.getElementById("rrdStale");
    var list = b.querySelector("[data-stale-list]");
    return { summary: (b.querySelector("[data-stale-summary]") || {}).textContent || "", listHidden: list.hidden,
      toggle: (b.querySelector("[data-stale-toggle]") || {}).textContent || "" }; })()`);
  assert(banner.summary.indexOf("需求变更 1 项") >= 0, "提示条摘要：" + banner.summary);
  assert(banner.listHidden === true, "变更清单默认收起");
  await click("#rrdStale [data-stale-toggle]");
  const items = await evaluate(`(() => {
    var list = document.querySelector("#rrdStale [data-stale-list]");
    return { hidden: list.hidden, n: list.querySelectorAll("li.rrd-stale-item").length,
      text: (list.textContent || "").replace(/\\s+/g, " ") }; })()`);
  assert(items.hidden === false && items.n === 1, "展开后列出 1 条变更");
  assert(items.text.indexOf("新关联需求") >= 0 && items.text.indexOf(STALE_DEMAND_TITLE) >= 0, "变更项含类型与需求标题");
  await shot("34-stale-1440");

  console.log("\n[E] 忽略本次与记忆");
  await click("#rrdStale [data-stale-ignore]");
  await waitFor(`document.getElementById("rrdStale").hidden === true`, "忽略后隐藏");
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.view === "requirements"`, "刷新后阅读视图", 30000);
  await waitFor(`(() => { var t = document.querySelector("#reqDocReader .rrd-title-text"); return t && t.textContent === ${JSON.stringify(STALE_DOC_TITLE)}; })()`, "刷新后自动回到正文", 30000);
  await sleep(800);
  const hiddenAgain = await evaluate(`(() => { var b = document.getElementById("rrdStale"); return b ? b.hidden : null; })()`);
  assert(hiddenAgain === true, "重新打开文档仍不提示（本机已忽略）");
  await evaluate(`import("./js/core/doc-staleness.js").then(function(m){ m.clearDocStaleAck(${JSON.stringify(staleDoc.id)}); return true; })`);
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.view === "requirements"`, "再次刷新后阅读视图", 30000);
  await waitFor(`(() => { var t = document.querySelector("#reqDocReader .rrd-title-text"); return t && t.textContent === ${JSON.stringify(STALE_DOC_TITLE)}; })()`, "再次回到正文", 30000);
  await waitFor(`(() => { var b = document.getElementById("rrdStale"); return b && !b.hidden; })()`, "清掉记忆后再次提示", 15000);
  assert(true, "清掉本机记忆后再次提示");

  /* ---------------- F. AI 修订草稿 ---------------- */
  console.log("\n[F] AI 修订草稿：按节预览 → 应用保存");
  await click("#rrdStale [data-stale-ai]");
  const diff = await waitFor(`(() => {
    var d = document.querySelector(".ai-diff-layer");
    if(!d) return null;
    var secs = d.querySelectorAll(".ai-diff-sec.changed");
    if(!secs.length) return null;
    var first = secs[0];
    return { changed: secs.length, note: (d.querySelector(".ai-diff-note") || {}).textContent || "",
      before: (first.querySelector(".col.before pre") || {}).textContent || "",
      after: (first.querySelector(".col.after pre") || {}).textContent || "",
      checked: first.querySelector("[data-diff-sec]") ? first.querySelector("[data-diff-sec]").checked : null };
  })()`, "修订预览", 60000);
  console.log("  DIFF " + JSON.stringify(diff));
  assert(diff.changed === 1, "只给变更章节（1 节）");
  assert(diff.before.indexOf("原有背景说明") >= 0, "改前展示原正文");
  assert(diff.after.indexOf("依据最新需求：后台已支持批量对账。") >= 0, "改后展示模型修订");
  assert(diff.checked === true, "变更章节默认勾选");

  await setViewport(390, 844, true);
  await sleep(400);
  const diffNarrow = await evaluate(`(() => {
    var s = document.querySelector(".ai-diff-sheet");
    if(!s) return null;
    return { w: Math.round(s.getBoundingClientRect().width), vw: window.innerWidth }; })()`);
  assert(!!diffNarrow && diffNarrow.w <= 390, "390 修订预览不超宽：" + JSON.stringify(diffNarrow));
  await shot("34-diff-390");
  await setViewport(1440, 900, false);
  await sleep(300);

  await evaluate(`window.__staleBar = document.getElementById("rrdStale"); true`);
  await click(".ai-diff-layer [data-diff-apply]");
  const appliedToast = await waitFor(`(() => {
    var ts = Array.prototype.slice.call(document.querySelectorAll("#toastWrap .toast .tmsg"));
    var hit = ts.filter(function(x){ return /已应用 1 节 AI 修订并保存/.test(x.textContent); }).pop();
    return hit ? hit.textContent : null; })()`, "应用提示", 20000);
  assert(!!appliedToast, "应用后提示已保存：" + appliedToast);
  await sleep(2500);
  const appliedDiag = await evaluate(`import("./js/core/api.js").then(function(m){
    return m.API.get("/api/req-docs/" + ${JSON.stringify(staleDoc.id)} + "/staleness").then(function(st){
      var bar = document.getElementById("rrdStale");
      return { hidden: bar ? bar.hidden : null, replaced: !(window.__staleBar && window.__staleBar.isConnected),
        apiStale: st.stale, apiSummary: st.summary || "" };
    }); })`);
  console.log("  APPLY-DIAG " + JSON.stringify(appliedDiag));
  assert(appliedDiag.replaced === true, "应用后阅读页按最新正文重绘");
  assert(appliedDiag.apiStale === false, "应用后接口不再判定过时");
  await waitFor(`document.getElementById("rrdStale").hidden === true`, "应用后提示条消失", 15000);
  await sleep(1200);
  const hiddenFinal = await evaluate(`(() => { var b = document.getElementById("rrdStale"); return b ? b.hidden : null; })()`);
  assert(hiddenFinal === true, "应用后提示条保持隐藏（非瞬时）");
  const applied = await evaluate(`import("./js/core/api.js").then(function(m){ return m.API.get("/api/req-docs/" + ${JSON.stringify(staleDoc.id)}); })`);
  assert(String(applied.content || "").indexOf("依据最新需求：后台已支持批量对账。") >= 0, "正文写入修订内容");
  assert(String(applied.content || "").indexOf("原有范围说明。") >= 0, "未勾选章节保留原文");
  assert(String(applied.content || "").indexOf("# 范围") >= 0, "章节标题保留");
  const staleAfter = await evaluate(`import("./js/core/api.js").then(function(m){ return m.API.get("/api/req-docs/" + ${JSON.stringify(staleDoc.id)} + "/staleness"); })`);
  assert(staleAfter.stale === false, "保存后不再判定过时");

  if (cdp.errors.length) console.log("  ERR " + cdp.errors.slice(0, 4).join(" | "));
  assert(cdp.errors.length === 0, "无控制台错误");

  /* ---------------- G. 清理 ---------------- */
  console.log("\n[G] 清理本次数据");
  const cleanup = await cleanupFn();
  console.log("  CLEANUP " + JSON.stringify(cleanup));
  const demandDeleted = cleanup.demandDelete || [];
  assert(demandDeleted.length === cleanup.demands && demandDeleted.every(x => x.ok), "需求以空间主身份删除：" + JSON.stringify(demandDeleted));

  console.log("\n结果：" + (failed ? failed + " 项失败" : "全部通过"));
} catch (e) {
  console.log("\nFAIL 执行中断：" + e.message);
  failed++;
  if (cleanupFn) {
    try { const c = await cleanupFn(); console.log("  中断后清理 " + JSON.stringify(c)); }
    catch (e2) { console.log("  中断后清理失败：" + e2.message); }
  }
} finally {
  try { proc.kill("SIGKILL"); } catch (e) {}
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exitCode = failed ? 1 : 0;
}
