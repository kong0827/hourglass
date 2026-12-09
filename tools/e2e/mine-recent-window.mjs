/* 「我的工作」近 30 天窗口 / 待接收提测 / 文档收藏 / 7 天提醒摘要 回归
   用法：E2E_PASS=admin123 node tools/e2e/mine-recent-window.mjs
   覆盖：
   - 我发起 / 我关注 默认近 30 天，可按页签切 7/14/30/60/90 天或全部，偏好存本机；
   - 徽标只算进行中，列表口径由服务端 recent 参数控制（总数子集断言）；
   - counts 接口按 createdRecent / watchedRecent 返回窗口内已结束数（0=全部）；
   - 待我接收的提测：接口形状 + 有数据时渲染五列区块，无数据时整段隐藏；
   - 文档收藏进入「我关注」，行内「取消收藏」可撤回；
   - 待我处理页签“未来 7 天提醒”摘要可跳到提醒页；
   - 提醒页「已提醒」默认近 30 天，可切预设天数或「全部」。
   写操作：只写一条文档收藏与一条个人提醒，结束后都清掉（提醒另走 SQL 精确删除）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const MYSQL = process.env.HG_MYSQL || "/usr/local/mysql/bin/mysql";
const SOCK = process.env.HG_MYSQL_SOCK || path.resolve("deploy/local/db/mysql.sock");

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
const day = n => {
  const d = new Date(Date.now() + n * 86400000);
  const p = v => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T10:00`;
};

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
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
      this.errors.push("log: " + msg.params.entry.text);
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

const chrome = findChrome();
const port = 9229;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mine-recent-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage",
  "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else pass(msg); };

let createdReminder = "";
let favoredDoc = "";

try{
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
  for(const d of ["Page", "Runtime", "Log"]) await cdp.send(`${d}.enable`, {}, sessionId);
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
  const setViewport = (width, height, mobile) => call("Emulation.setDeviceMetricsOverride",
    { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const openView = async view => {
    const ok = await evaluate(`(() => {
      const n = document.querySelector('.nav-item[data-view=${JSON.stringify(view)}]');
      if(!n) return false;
      n.click();
      return true;
    })()`);
    if(!ok) throw new Error("找不到侧栏入口：" + view);
    await waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, "切换到 " + view);
  };
  const login = async () => {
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 25000);
  };
  /* 页面在 /hourglass/ 下，接口用 ./api/… 相对解析，不能用站点根 /api/… */
  const urlOf = p => (p.charAt(0) === "/" ? "." + p : p);
  const api = p => evaluate(`(async () => {
    const r = await fetch(${JSON.stringify(urlOf(p))}, { credentials: "same-origin" });
    return await r.json();
  })()`);
  const send = (method, p, body) => evaluate(`(async () => {
    const tok = (document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]*)/) || [])[1] || "";
    const r = await fetch(${JSON.stringify(urlOf(p))}, {
      method: ${JSON.stringify(method)}, credentials: "same-origin",
      headers: { "X-XSRF-TOKEN": decodeURIComponent(tok), "Content-Type": "application/json" },
      body: ${body === undefined ? "null" : JSON.stringify(JSON.stringify(body))}
    });
    let data = null; try{ data = await r.json(); }catch(e){ data = null; }
    return { status: r.status, data };
  })()`);
  const tab = async key => {
    await evaluate(`document.querySelector('#mineTabs [data-tab=${JSON.stringify(key)}]').click()`);
    await waitFor(`document.querySelector('#mineTabs [data-tab=${JSON.stringify(key)}]').getAttribute("aria-selected") === "true"`, "页签 " + key);
    await sleep(600);
  };
  const rangeState = () => evaluate(`(() => {
    const box = document.getElementById("mineRange");
    const sel = box ? box.querySelector("select") : null;
    return {
      hidden: !box || box.hidden,
      value: sel ? sel.value : "",
      options: sel ? [...sel.options].map(o => o.value) : [],
      brief: (document.getElementById("mineBrief") || {}).textContent || ""
    };
  })()`);
  const setRange = v => evaluate(`(() => {
    const sel = document.querySelector("#mineRange select");
    sel.value = ${JSON.stringify(v)};
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return sel.value;
  })()`);

  console.log("「我的工作」近 30 天窗口回归\n  地址：" + BASE);
  await setViewport(1440, 900, false);
  await login();
  await openView("mine");
  await waitFor(`document.querySelectorAll("#mineTabs .mw-tab").length >= 3`, "页签渲染");
  await waitFor(`!!document.querySelector("#mineBody .mw-bigstate") || document.querySelectorAll("#mineBody .mw-sec").length > 0`, "列表或状态", 25000);

  /* ---------- 服务端口径：计数键与 recent 子集 ---------- */
  const counts = await api("/api/my-work/counts");
  assert(counts.code === 0 && counts.data, "counts 接口可用");
  const cd = (counts && counts.data) || {};
  const numKeys = ["createdRecentClosed", "createdTasksRecentClosed", "watchedRecentClosed", "watchedDocs"];
  assert(numKeys.every(k => typeof cd[k] === "number"), "counts 暴露近 30 天收口新增键：" + numKeys.join("/"));
  assert(cd.pending && typeof cd.pending.testSubmissions === "number", "counts.pending 含 testSubmissions");

  /* 计数窗口：缺省=30 天；0=全部；7 天应 ≤ 30 天 ≤ 全部 */
  const c7 = (await api("/api/my-work/counts?createdRecent=7&watchedRecent=7")).data || {};
  const c30 = (await api("/api/my-work/counts?createdRecent=30&watchedRecent=30")).data || {};
  const cAll = (await api("/api/my-work/counts?createdRecent=0&watchedRecent=0")).data || {};
  assert(cd.createdRecentClosed === c30.createdRecentClosed && cd.watchedRecentClosed === c30.watchedRecentClosed,
    "counts 缺省口径与 recent=30 一致");
  assert((c7.createdRecentClosed || 0) <= (c30.createdRecentClosed || 0)
      && (c30.createdRecentClosed || 0) <= (cAll.createdRecentClosed || 0),
    "我发起已结束数：7 天 ≤ 30 天 ≤ 全部（" + (c7.createdRecentClosed || 0) + " ≤ " +
      (c30.createdRecentClosed || 0) + " ≤ " + (cAll.createdRecentClosed || 0) + "）");
  assert((c7.watchedRecentClosed || 0) <= (c30.watchedRecentClosed || 0)
      && (c30.watchedRecentClosed || 0) <= (cAll.watchedRecentClosed || 0),
    "我关注已结束数：7 天 ≤ 30 天 ≤ 全部（" + (c7.watchedRecentClosed || 0) + " ≤ " +
      (c30.watchedRecentClosed || 0) + " ≤ " + (cAll.watchedRecentClosed || 0) + "）");

  const sub = await api("/api/my-work/test-submissions?offset=0&limit=20");
  assert(sub.code === 0 && sub.data && Array.isArray(sub.data.items), "待接收提测接口返回 items 数组");
  if(sub.code === 0 && sub.data){
    assert(typeof sub.data.total === "number" && typeof sub.data.hasMore === "boolean", "提测分页字段 total/hasMore");
    assert(sub.data.items.length <= sub.data.total, "提测 items 不超过 total");
    if(sub.data.items.length){
      const r0 = sub.data.items[0];
      assert(!!r0.submissionId && !!r0.versionId && !!r0.reqId, "提测行含 submissionId/versionId/reqId");
    }
  }

  const tCreatedAll = await api("/api/my-tasks?view=created&scope=all&recent=0&offset=0&limit=1");
  const tCreated30 = await api("/api/my-tasks?view=created&scope=all&recent=30&offset=0&limit=1");
  assert(tCreated30.code === 0 && tCreatedAll.code === 0 && tCreated30.data.total <= tCreatedAll.data.total,
    "我发起的工作项：近 30 天 total ≤ 全部（" + (tCreated30.data || {}).total + " ≤ " + (tCreatedAll.data || {}).total + "）");
  const tWatchAll = await api("/api/my-tasks?view=watch&recent=0&offset=0&limit=1");
  const tWatch30 = await api("/api/my-tasks?view=watch&recent=30&offset=0&limit=1");
  assert(tWatch30.code === 0 && tWatchAll.code === 0 && tWatch30.data.total <= tWatchAll.data.total,
    "我关注的工作项：近 30 天 total ≤ 全部（" + (tWatch30.data || {}).total + " ≤ " + (tWatchAll.data || {}).total + "）");
  const dCreatedAll = await api("/api/my-demands?view=created&recent=0&offset=0&limit=1");
  const dCreated30 = await api("/api/my-demands?view=created&recent=30&offset=0&limit=1");
  assert(dCreated30.code === 0 && dCreatedAll.code === 0 && dCreated30.data.total <= dCreatedAll.data.total,
    "我发起的需求：近 30 天 total ≤ 全部（" + (dCreated30.data || {}).total + " ≤ " + (dCreatedAll.data || {}).total + "）");
  const dWatchAll = await api("/api/my-demands?view=watch&recent=0&offset=0&limit=1");
  const dWatch30 = await api("/api/my-demands?view=watch&recent=30&offset=0&limit=1");
  assert(dWatch30.code === 0 && dWatchAll.code === 0 && dWatch30.data.total <= dWatchAll.data.total,
    "我关注的需求：近 30 天 total ≤ 全部（" + (dWatch30.data || {}).total + " ≤ " + (dWatchAll.data || {}).total + "）");

  /* ---------- 我发起的：默认近 30 天 → 7 天 → 全部 → 还原 ---------- */
  await tab("created");
  let rs = await rangeState();
  assert(!rs.hidden, "我发起的显示时间范围切换");
  assert(rs.options.join("/") === "7/14/30/60/90/all", "时间窗预设为 7/14/30/60/90/全部");
  assert(rs.value === "30", "默认选中「近 30 天」");
  assert(/近 30 天/.test(rs.brief), "结论条写明近 30 天口径");

  await setRange("7");
  await waitFor(`/近 7 天/.test(document.getElementById("mineBrief").textContent)`, "切到近 7 天");
  let stored = await evaluate(`(() => { try { return JSON.parse(localStorage.getItem("ds.mineRecent.v1") || "{}"); } catch (e) { return {}; } })()`);
  assert(stored && stored.created === 7, "近 7 天写入本机偏好 ds.mineRecent.v1");
  assert(stored && stored.watched === 30, "按页签记忆：我关注仍为 30 天");

  await setRange("all");
  await waitFor(`/全部历史/.test(document.getElementById("mineBrief").textContent)`, "切到全部历史");
  stored = await evaluate(`(() => { try { return JSON.parse(localStorage.getItem("ds.mineRecent.v1") || "{}"); } catch (e) { return {}; } })()`);
  assert(stored && stored.created === "all", "「全部」写入本机偏好 ds.mineRecent.v1");

  await setRange("30");
  await waitFor(`/近 30 天/.test(document.getElementById("mineBrief").textContent)`, "切回近 30 天");

  /* ---------- 我关注：文档收藏进入列表 ---------- */
  const docs = await api("/api/req-docs?limit=1");
  const doc = docs && docs.code === 0 && docs.data && docs.data.items && docs.data.items[0];
  if(doc){
    const fav = await send("PUT", "/api/req-docs/" + encodeURIComponent(doc.id) + "/favorite", {});
    assert(fav.data && fav.data.code === 0 && fav.data.data.favored, "写入一条文档收藏");
    favoredDoc = doc.id;
    await tab("watched");
    await waitFor(`[...document.querySelectorAll("#mineBody .mw-row.mw-g-watch .vtag")].some(v => v.textContent.trim() === "文档")`, "关注列表出现文档行", 15000);
    const docRow = await evaluate(`(() => {
      const rows = [...document.querySelectorAll("#mineBody .mw-row.mw-g-watch")];
      const r = rows.find(x => [...x.querySelectorAll(".vtag")].some(v => v.textContent.trim() === "文档"));
      return r ? { cols: r.children.length, unwatch: (r.querySelector("[data-unwatch]") || {}).textContent || "" } : null;
    })()`);
    assert(docRow && docRow.cols === 5, "文档关注行五列");
    assert(docRow && docRow.unwatch === "取消收藏", "文档行按钮文案为「取消收藏」");
    const favCount = await api("/api/req-docs/favorites?limit=1");
    assert(favCount.code === 0 && favCount.data.total >= 1, "收藏接口计数 ≥1");
    await evaluate(`(() => {
      const rows = [...document.querySelectorAll("#mineBody .mw-row.mw-g-watch")];
      const r = rows.find(x => [...x.querySelectorAll(".vtag")].some(v => v.textContent.trim() === "文档"));
      r.querySelector("[data-unwatch]").click();
      return true;
    })()`);
    await waitFor(`![...document.querySelectorAll("#mineBody .mw-row.mw-g-watch .vtag")].some(v => v.textContent.trim() === "文档")`, "取消收藏后文档行消失", 15000);
    pass("行内「取消收藏」生效");
    const left = await api("/api/req-docs/favorites?limit=1");
    assert(left.code === 0 && left.data.total === 0, "取消后收藏清空");
    favoredDoc = "";
  }else{
    console.log("  SKIP 没有可收藏的文档，跳过文档收藏断言");
  }

  /* ---------- 待我处理：提测区块与 7 天提醒摘要 ---------- */
  createdReminder = "";
  const mk = await send("POST", "/api/reminders", {
    objectType: "personal", title: "E2E 回归提醒", fireAt: day(1), note: "e2e"
  });
  if(mk.data && mk.data.code === 0 && mk.data.data){
    createdReminder = mk.data.data.id;
  }
  await tab("pending");
  if(createdReminder){
    await waitFor(`!!document.querySelector("#mineBody .mw-remindline")`, "未来 7 天提醒摘要", 15000);
    const line = await evaluate(`(document.querySelector("#mineBody .mw-remindline") || {}).textContent || ""`);
    assert(/未来 7 天有/.test(line), "摘要文案：「" + line.replace(/\s+/g, " ").trim().slice(0, 40) + "…」");
    await evaluate(`document.querySelector("#mineBody .mw-remindline [data-go=reminders]").click()`);
    await waitFor(`document.body.dataset.view === "reminders"`, "点击摘要跳到提醒页");
    pass("摘要可跳转到提醒页");
    await openView("mine");
    await tab("pending");
  }else{
    console.log("  SKIP 个人提醒创建失败，跳过 7 天摘要断言");
  }
  const hasSubs = cd.pending && cd.pending.testSubmissions > 0;
  const subSec = await evaluate(`[...document.querySelectorAll("#mineBody .mw-sec")].some(s => ((s.querySelector(".mw-stitle") || {}).textContent || "").indexOf("待我接收的提测") === 0)`);
  if(hasSubs){
    assert(subSec, "有待接收提测时渲染区块");
    const cols = await evaluate(`(() => {
      const s = [...document.querySelectorAll("#mineBody .mw-sec")].find(x => ((x.querySelector(".mw-stitle") || {}).textContent || "").indexOf("待我接收的提测") === 0);
      const r = s && s.querySelector(".mw-row");
      return r ? { n: r.children.length, grid: r.className.indexOf("mw-g-submit") >= 0 } : null;
    })()`);
    assert(cols && cols.n === 5 && cols.grid, "提测行五列且使用 mw-g-submit 栅格");
  }else{
    assert(!subSec, "没有待接收提测时整段隐藏");
  }

  /* ---------- 提醒页：已提醒默认近 30 天 ---------- */
  await openView("reminders");
  await waitFor(`!!document.querySelector("#view-reminders [data-rm-status=sent]")`, "提醒页渲染");
  await evaluate(`document.querySelector("#view-reminders [data-rm-status=sent]").click()`);
  await waitFor(`!document.querySelector("#view-reminders .reminder-recent").hidden`, "已提醒显示时间范围");
  const rmState = await evaluate(`(() => {
    const sel = document.querySelector("#view-reminders .reminder-recent [data-rm-recent]");
    return { value: sel ? sel.value : "", options: sel ? [...sel.options].map(o => o.value) : [] };
  })()`);
  assert(rmState.options.join("/") === "7/14/30/60/90/all", "提醒时间窗预设为 7/14/30/60/90/全部");
  assert(rmState.value === "30", "已提醒默认近 30 天");
  const setRmRange = v => evaluate(`(() => {
    const sel = document.querySelector("#view-reminders .reminder-recent [data-rm-recent]");
    sel.value = ${JSON.stringify(v)};
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return sel.value;
  })()`);
  await setRmRange("all");
  await waitFor(`localStorage.getItem("ds.reminderRecent") === "all"`, "切到全部并写入偏好");
  assert(await evaluate(`document.querySelector("#view-reminders .reminder-recent [data-rm-recent]").value`) === "all", "「全部」选中");
  await setRmRange("7");
  await waitFor(`localStorage.getItem("ds.reminderRecent") === "7"`, "切到近 7 天并写入偏好");
  await setRmRange("30");
  await sleep(300);
  await evaluate(`document.querySelector("#view-reminders [data-rm-status=scheduled]").click()`);
  await waitFor(`document.querySelector("#view-reminders .reminder-recent").hidden`, "待提醒隐藏时间范围");

  /* ---------- 390：范围切换不溢出、触控可用 ---------- */
  /* 先切回「我的工作」再重载：移动端整页重载后保持当前视图，避免在提醒页上点侧栏 */
  await openView("mine");
  await setViewport(390, 844, true);
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.layout === "mobile"`, "移动端布局", 25000);
  await waitFor(`document.body.dataset.view === "mine"`, "重载后仍在我的工作", 25000);
  await waitFor(`document.querySelectorAll("#mineTabs .mw-tab").length >= 3`, "移动端页签", 25000);
  await tab("created");
  await waitFor(`!document.getElementById("mineToolbar").hidden`, "移动端工具条可见", 25000);
  const mobile = await evaluate(`(() => {
    const box = document.getElementById("mineRange");
    const sel = box ? box.querySelector("select") : null;
    if (!box || !sel) return { hidden: true, h: 0, w: 0, overflow: 0 };
    const r = sel.getBoundingClientRect();
    return {
      hidden: box.hidden, h: Math.round(r.height), w: Math.round(r.width),
      overflow: document.documentElement.scrollWidth - window.innerWidth
    };
  })()`);
  assert(!mobile.hidden && mobile.h >= 44, "390 时间窗下拉触控高度 ≥44（" + mobile.h + "）");
  assert(mobile.w > 80, "390 时间窗下拉横向铺开（" + mobile.w + "）");
  assert(mobile.overflow <= 1, "390 无横向溢出（" + mobile.overflow + "px）");

  if(cdp.errors.length){
    failed++;
    console.log("  FAIL 控制台错误 " + cdp.errors.length + " 条");
    cdp.errors.slice(0, 8).forEach(e => console.log("    " + e.slice(0, 220)));
  }else pass("无控制台错误");
}catch(err){
  failed++;
  console.log("  ERROR " + (err && err.stack || err));
}finally{
  try{ proc.kill("SIGKILL"); }catch(e){ /* noop */ }
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){ /* noop */ }
  if(createdReminder){
    try{
      const r = spawnSync(MYSQL, ["--socket=" + SOCK, "-uhourglass", "-phourglass123", "hourglass",
        "-e", "DELETE FROM reminder_recipient WHERE reminder_id='" + createdReminder + "'; "
            + "DELETE FROM reminder WHERE id='" + createdReminder + "';"], { encoding: "utf8" });
      console.log(r.status === 0 ? "  已清理测试提醒" : "  WARN 清理提醒失败：" + (r.stderr || "").trim());
    }catch(e){ console.log("  WARN 清理提醒失败：" + e.message); }
  }
  if(favoredDoc){
    console.log("  WARN 文档收藏未清理：" + favoredDoc);
  }
}
console.log(failed ? ("\n失败 " + failed + " 项") : "\n全部通过");
process.exit(failed ? 1 : 0);
