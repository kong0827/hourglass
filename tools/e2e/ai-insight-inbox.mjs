/* 我的工作 · 洞察收件箱动作反馈 E2E（真 Chrome + 本地栈）
   覆盖：
   1. 转为任务后原卡片原地变为回执（不消失、不跳滚动），含任务标题/项目/优先级/截止；
   2. toast「查看任务」与回执「查看任务详情」都直接打开任务抽屉，不离开我的工作；
   3. 连续转任务保留多条回执；关闭回执只移除该条；刷新后回执收起为顶部横幅且仍可查看任务；
   4. 忽略 / 稍后在 toast 上直接撤销，条目恢复。
   用法：E2E_BASE=http://127.0.0.1:8081/hourglass node tools/e2e/ai-insight-inbox.mjs
   运行后自动 restore 洞察状态并清理本次创建的工作项。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-inbox-"));
const STAMP = Date.now().toString().slice(-7);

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
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.httpErrors = []; this.expectNoise = false;
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(this.expectNoise){
      return;
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" ").slice(0, 220));
    }else if(msg.method === "Log.entryAdded" && msg.params.entry.level === "error"){
      this.errors.push("log: " + msg.params.entry.text.slice(0, 220));
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url || "").indexOf("favicon") < 0){
        this.httpErrors.push(r.status + " " + msg.params.type + " " + r.url);
      }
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
const fail = m => { failed++; console.log("  FAIL " + m); };
const assert = (cond, msg) => { if(cond) pass(msg); else fail(msg); };

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-inbox-chrome-"));
  const child = spawn(chrome, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"
  ], { stdio: "ignore" });
  let cdp, evaluate, waitFor, shot, navigate, call;
  const cleanup = { insightKeys: [], taskIds: [] };
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 120 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }
      catch(e){ await sleep(100); }
    }
    if(!port) throw new Error("Chrome 调试端口未就绪");
    const version = await (async () => {
      const deadline = Date.now() + 15000;
      while(Date.now() < deadline){
        try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) return r.json(); }catch(e){ /* wait */ }
        await sleep(200);
      }
      throw new Error("Chrome DevTools 未就绪");
    })();
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
    cdp = new Cdp(ws);
    const target = await cdp.send("Target.createTarget", { url: "about:blank" });
    const sessionId = (await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
    for(const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${domain}.enable`, {}, sessionId);
    call = (method, params) => cdp.send(method, params, sessionId);
    evaluate = async expression => {
      const res = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if(res.exceptionDetails){
        const d = res.exceptionDetails;
        throw new Error("执行失败：" + ((d.exception && d.exception.description) || d.text));
      }
      return res.result ? res.result.value : undefined;
    };
    waitFor = async (expression, label, timeout = 20000) => {
      const deadline = Date.now() + timeout; let last;
      while(Date.now() < deadline){
        try{ last = await evaluate(expression); if(last) return last; }catch(e){ last = e.message; }
        await sleep(150);
      }
      throw new Error(`等待超时：${label}（最后：${JSON.stringify(last)}）`);
    };
    navigate = async url => {
      await call("Page.navigate", { url });
      await waitFor("document.readyState === 'complete'", "加载 " + url, 25000);
    };
    shot = async name => {
      const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      fs.writeFileSync(path.join(SHOTS, /\.png$/i.test(name) ? name : name + ".png"), Buffer.from(res.data, "base64"));
    };
    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    console.log("洞察收件箱动作反馈 E2E\n  地址：" + BASE + "\n  截图：" + SHOTS);

    /* ---------- 登录并进入我的工作 ---------- */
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
    await navigate(BASE + "/index.html#/mine");
    await waitFor(`document.body.dataset.view === "mine" && import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "进入我的工作", 25000);
    await evaluate(`localStorage.removeItem("hg.aiInboxCollapsed.v1"); true`);
    await waitFor(`!!document.querySelector("#mineInsightInbox .ai-inbox-collapsible") && document.querySelectorAll("#mineInsightInbox .ai-inbox-item:not(.is-done)").length >= 3`, "洞察收件箱加载完成", 20000);
    if(await evaluate(`(() => { const c = document.querySelector("#mineInsightInbox .ai-inbox-collapsible"); return !!(c && c.hasAttribute("hidden")); })()`)){
      await evaluate(`(() => { const b = document.querySelector("#mineInsightInbox [data-inbox-toggle]"); if(b) b.click(); return true; })()`);
    }
    await waitFor(`(() => { const c = document.querySelector("#mineInsightInbox .ai-inbox-collapsible"); return !!(c && !c.hasAttribute("hidden") && c.getBoundingClientRect().height > 0); })()`, "洞察收件箱已展开", 8000);
    await sleep(300);

    const keys = await evaluate(`[...document.querySelectorAll("#mineInsightInbox .ai-inbox-item:not(.is-done)")].slice(0, 3).map(el => el.getAttribute("data-inbox-item"))`);
    const countsBefore = await evaluate(`(() => { const b = document.querySelector("#mineInsightInbox .ai-inbox-chip[data-inbox-kind=''] b"); return b ? Number(b.textContent) : -1; })()`);
    assert(keys.length === 3 && keys.every(Boolean), "拿到 3 条待处理洞察：" + keys.join(" / "));
    const expand = async key => {
      await evaluate(`(() => {
        const card = document.querySelector('#mineInsightInbox [data-inbox-item=' + JSON.stringify(${JSON.stringify(key)}) + ']');
        if(!card) return false;
        card.scrollIntoView({ block: "center" });
        const fold = card.querySelector("[data-inbox-fold]");
        if(fold && fold.getAttribute("aria-expanded") !== "true") fold.click();
        return true;
      })()`);
      await waitFor(`(() => { const card = document.querySelector('#mineInsightInbox [data-inbox-item=' + JSON.stringify(${JSON.stringify(key)}) + ']'); const d = card && card.querySelector(".ai-inbox-detail"); return !!(d && !d.hasAttribute("hidden") && d.querySelector("[data-inbox-convert]")); })()`, "展开洞察 " + key, 8000);
    };

    /* ==================== A. 转为任务：原地回执 + 直达任务详情 ==================== */
    const k0 = keys[0], k1 = keys[1], k2 = keys[2];
    const title0 = "E2E回执验证-" + STAMP;
    await expand(k0);
    await evaluate(`(() => { const b = document.querySelector('#mineInsightInbox [data-inbox-convert=' + JSON.stringify(${JSON.stringify(k0)}) + ']'); b.click(); return true; })()`);
    await waitFor(`!!document.querySelector("#mineInsightInbox [data-inbox-cv-confirm]")`, "转任务确认面板出现", 8000);
    await evaluate(`(() => {
      const el = document.querySelector("#mineInsightInbox [data-inbox-cv='title']");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(title0)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    const posBefore = await evaluate(`(() => { const c = document.querySelector('#mineInsightInbox [data-inbox-item=' + JSON.stringify(${JSON.stringify(k0)}) + ']'); const r = c.getBoundingClientRect(); const sc = document.querySelector(".view-mine"); return { top: r.top, y: sc ? sc.scrollTop : window.scrollY, first: document.querySelector("#mineInsightInbox .ai-inbox-list [data-inbox-item]").getAttribute("data-inbox-item") }; })()`);
    await evaluate(`(() => { document.querySelector("#mineInsightInbox [data-inbox-cv-confirm]").click(); return true; })()`);
    await waitFor(`!!document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + ']')`, "原地回执出现", 15000);
    const rc0 = await evaluate(`(() => {
      const el = document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + ']');
      const r = el.getBoundingClientRect();
      return {
        index: [...document.querySelectorAll("#mineInsightInbox .ai-inbox-list [data-inbox-item]")].indexOf(el),
        first: document.querySelector("#mineInsightInbox .ai-inbox-list [data-inbox-item]").getAttribute("data-inbox-item"),
        text: el.textContent,
        top: r.top, y: (document.querySelector(".view-mine") || {}).scrollTop || window.scrollY,
        taskId: (el.querySelector("[data-inbox-open-task]") || {}).getAttribute ? el.querySelector("[data-inbox-open-task]").getAttribute("data-inbox-open-task") : "",
        buttons: [...el.querySelectorAll(".ai-inbox-receipt-actions button")].map(b => b.textContent.trim()),
        inView: r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight
      };
    })()`);
    cleanup.taskIds.push(rc0.taskId);
    cleanup.insightKeys.push(k0);
    assert(rc0.first === k0 && rc0.index === 0, "回执原位保留，未突然消失或重排");
    assert(Math.abs(rc0.top - posBefore.top) < 16 && Math.abs(rc0.y - posBefore.y) < 16, "转任务前后卡片位置与滚动位置不跳动（top " + posBefore.top + "→" + rc0.top + "，scroll " + posBefore.y + "→" + rc0.y + "）");
    assert(rc0.inView, "回执仍在当前视口可见");
    assert(rc0.text.indexOf("已创建任务") >= 0 && rc0.text.indexOf(title0) >= 0 && rc0.text.indexOf("创建到「") >= 0 && rc0.text.indexOf("优先级") >= 0 && rc0.text.indexOf("截止") >= 0, "回执含任务标题、项目待办列、优先级与截止");
    assert(rc0.buttons.includes("查看任务详情") && rc0.buttons.includes("关闭回执"), "回执提供查看任务详情 / 关闭回执：" + rc0.buttons.join(" / "));
    assert(!!rc0.taskId, "回执携带任务 ID");
    const toast0 = await evaluate(`(() => {
      const ts = [...document.querySelectorAll("#toastWrap .toast")];
      const t = ts.find(x => (x.querySelector(".tmsg") || {}).textContent && x.querySelector(".tmsg").textContent.indexOf(${JSON.stringify(title0)}) >= 0);
      return t ? { msg: t.querySelector(".tmsg").textContent, act: (t.querySelector(".tact") || {}).textContent || "" } : null;
    })()`);
    assert(!!toast0 && /已创建任务/.test(toast0.msg) && toast0.act === "查看任务", "toast 提供「查看任务」直达入口：" + JSON.stringify(toast0));
    const countsAfter = await evaluate(`(() => { const b = document.querySelector("#mineInsightInbox .ai-inbox-chip[data-inbox-kind=''] b"); return b ? Number(b.textContent) : -1; })()`);
    assert(countsAfter === countsBefore - 1, "全部计数同步减 1：" + countsBefore + " → " + countsAfter);
    assert(await evaluate(`!document.querySelector("#mineInsightInbox .ai-inbox-banner.good")`), "回执在原位时不重复显示顶部横幅");
    await shot("A1-convert-receipt.png");
    await evaluate(`(() => { const el = document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + ']'); if(el) el.scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(250);
    await shot("A1-receipt-in-view.png");

    const waitDrawerTitle = async title => waitFor(`(() => { const d = document.getElementById("taskDrawer"); const i = document.getElementById("iTitle"); return !!(d && d.classList.contains("on") && i && i.value === ${JSON.stringify(title)}); })()`, "任务抽屉打开「" + title + "」", 12000);
    /* toast 的查看任务 */
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => (x.querySelector(".tmsg") || {}).textContent && x.querySelector(".tmsg").textContent.indexOf(${JSON.stringify(title0)}) >= 0); if(!t) return false; const b = t.querySelector(".tact"); if(!b) return false; b.click(); return true; })()`);
    await waitDrawerTitle(title0);
    assert(await evaluate(`document.body.dataset.view === "mine" && location.hash.indexOf("/mine") >= 0`), "点 toast「查看任务」不离开我的工作");
    await shot("A2-toast-open-drawer.png");
    await evaluate(`(() => { const b = document.getElementById("btnCloseTask"); if(b) b.click(); return true; })()`);
    await waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "关闭任务抽屉", 8000);
    /* 回执的查看任务详情 */
    assert(!!await evaluate(`!!document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + ']')`), "关闭抽屉后回执仍在列表");
    await evaluate(`(() => { const el = document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + '] [data-inbox-open-task]'); el.click(); return true; })()`);
    await waitDrawerTitle(title0);
    assert(await evaluate(`document.body.dataset.view === "mine"`), "点回执「查看任务详情」仍留在我的工作");
    await evaluate(`(() => { const b = document.getElementById("btnCloseTask"); if(b) b.click(); return true; })()`);
    await waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "关闭任务抽屉 2", 8000);

    /* ==================== B. 连续转任务 / 关闭回执 / 刷新后的横幅 ==================== */
    const title1 = "E2E连续回执-" + STAMP;
    await expand(k1);
    await evaluate(`(() => { document.querySelector('#mineInsightInbox [data-inbox-convert=' + JSON.stringify(${JSON.stringify(k1)}) + ']').click(); return true; })()`);
    await waitFor(`!!document.querySelector("#mineInsightInbox [data-inbox-cv-confirm]")`, "第二条转任务确认面板", 8000);
    await evaluate(`(() => {
      const el = document.querySelector("#mineInsightInbox [data-inbox-cv='title']");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(title1)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await evaluate(`(() => { document.querySelector("#mineInsightInbox [data-inbox-cv-confirm]").click(); return true; })()`);
    await waitFor(`!!document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k1)}) + ']')`, "第二条原地回执出现", 15000);
    const task1 = await evaluate(`(() => { const el = document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k1)}) + '] [data-inbox-open-task]'); return el ? el.getAttribute("data-inbox-open-task") : ""; })()`);
    cleanup.taskIds.push(task1);
    cleanup.insightKeys.push(k1);
    assert(await evaluate(`!!document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + ']') && !!document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k1)}) + ']')`), "连续转两条后两条回执都在原位");
    /* 关闭第一条回执：只移除该条，另一条与横幅状态保持 */
    await evaluate(`(() => { const el = document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + ']'); if(el) el.scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(200);
    await shot("B0-two-receipts.png");
    await evaluate(`(() => { document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + '] [data-inbox-receipt-close]').click(); return true; })()`);
    assert(await evaluate(`!document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k0)}) + ']') && !!document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k1)}) + ']')`), "关闭回执只移除当前条目");
    await evaluate(`(() => { const el = document.querySelector('#mineInsightInbox [data-inbox-receipt=' + JSON.stringify(${JSON.stringify(k1)}) + ']'); if(el) el.scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(200);
    await shot("B1-two-receipts.png");
    /* 刷新：服务端不再返回已转条目 → 回执收起为顶部回执横幅，仍可查看任务 */
    await evaluate(`(() => { document.querySelector("#mineInsightInbox [data-inbox-refresh]").click(); return true; })()`);
    await waitFor(`!!document.querySelector("#mineInsightInbox .ai-inbox-banner.good") && !document.querySelector("#mineInsightInbox [data-inbox-receipt]")`, "刷新后收起为回执横幅", 15000);
    const banner = await evaluate(`(() => {
      const b = document.querySelector("#mineInsightInbox .ai-inbox-banner.good");
      return { text: b.textContent, act: (b.querySelector("[data-inbox-open-task]") || {}).textContent || "" };
    })()`);
    assert(banner.text.indexOf(title1) >= 0 && banner.act === "查看任务", "顶部回执横幅显示最近任务与查看入口");
    assert(await evaluate(`(document.querySelector("#mineInsightInbox .ai-inbox-hidden") || {}).textContent.indexOf("已转任务") >= 0`), "已隐藏行同步统计已转任务");
    await evaluate(`(() => { const b = document.querySelector("#mineInsightInbox .ai-inbox-banner.good [data-inbox-open-task]"); b.click(); return true; })()`);
    await waitDrawerTitle(title1);
    assert(await evaluate(`document.body.dataset.view === "mine"`), "横幅「查看任务」仍在我的工作打开抽屉");
    await evaluate(`(() => { const b = document.getElementById("btnCloseTask"); if(b) b.click(); return true; })()`);
    await waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "关闭任务抽屉 3", 8000);
    await evaluate(`(() => { const b = document.querySelector("#mineInsightInbox [data-inbox-dismiss-done]"); if(b) b.click(); return true; })()`);
    assert(await evaluate(`!document.querySelector("#mineInsightInbox .ai-inbox-banner.good")`), "回执横幅可关闭");

    /* ==================== C. 忽略 / 稍后：toast 内直接撤销 ==================== */
    await waitFor(`!!document.querySelector('#mineInsightInbox [data-inbox-item=' + JSON.stringify(${JSON.stringify(k2)}) + ']:not(.is-done)')`, "第三条洞察仍在列表", 12000);
    const findToastWith = txt => `(() => {
      const ts = [...document.querySelectorAll("#toastWrap .toast")];
      const t = ts.find(x => (x.querySelector(".tmsg") || {}).textContent && x.querySelector(".tmsg").textContent.indexOf(${JSON.stringify(txt)}) >= 0);
      return t ? { msg: t.querySelector(".tmsg").textContent, act: (t.querySelector(".tact") || {}).textContent || "" } : null;
    })()`;
    await expand(k2);
    await evaluate(`(() => { document.querySelector('#mineInsightInbox [data-inbox-ignore=' + JSON.stringify(${JSON.stringify(k2)}) + ']').click(); return true; })()`);
    await waitFor(`!document.querySelector('#mineInsightInbox [data-inbox-item=' + JSON.stringify(${JSON.stringify(k2)}) + ']')`, "忽略后条目移除", 12000);
    const igToast = await waitFor(findToastWith("已忽略"), "忽略 toast");
    assert(igToast.act === "撤销", "忽略 toast 带「撤销」入口：" + JSON.stringify(igToast));
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => (x.querySelector(".tmsg") || {}).textContent && x.querySelector(".tmsg").textContent.indexOf("已忽略") >= 0); t.querySelector(".tact").click(); return true; })()`);
    await waitFor(`!!document.querySelector('#mineInsightInbox [data-inbox-item=' + JSON.stringify(${JSON.stringify(k2)}) + ']:not(.is-done)')`, "忽略撤销后条目恢复", 15000);
    pass("忽略后可在 toast 直接撤销并恢复条目");
    await sleep(200);
    await expand(k2);
    await evaluate(`(() => { document.querySelector('#mineInsightInbox [data-inbox-snooze=' + JSON.stringify(${JSON.stringify(k2)}) + ']').click(); return true; })()`);
    await waitFor(`!document.querySelector('#mineInsightInbox [data-inbox-item=' + JSON.stringify(${JSON.stringify(k2)}) + ']')`, "稍后后条目移除", 12000);
    const snToast = await waitFor(findToastWith("已稍后"), "稍后 toast");
    assert(snToast.act === "撤销", "稍后 toast 带「撤销」入口：" + JSON.stringify(snToast));
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => (x.querySelector(".tmsg") || {}).textContent && x.querySelector(".tmsg").textContent.indexOf("已稍后") >= 0); t.querySelector(".tact").click(); return true; })()`);
    await waitFor(`!!document.querySelector('#mineInsightInbox [data-inbox-item=' + JSON.stringify(${JSON.stringify(k2)}) + ']:not(.is-done)')`, "稍后撤销后条目恢复", 15000);
    pass("稍后可 toast 直接撤销并恢复条目");
    await shot("C1-after-undo.png");

    const isKnownBaseline = line => line.indexOf("/api/ai/defect-suggestions") >= 0 || line.indexOf("defect-suggestions") >= 0;
    const httpNoise = cdp.httpErrors.filter(e => isKnownBaseline(e));
    const httpReal = cdp.httpErrors.filter(e => !isKnownBaseline(e));
    const errReal = cdp.errors.filter(e => !(/Failed to load resource/.test(e)));
    if(errReal.length || httpReal.length){
      failed++;
      console.log("  FAIL 控制台错误 " + (errReal.length + httpReal.length) + " 条");
      errReal.slice(0, 8).forEach(e => console.log("    " + e.slice(0, 220)));
      httpReal.slice(0, 8).forEach(e => console.log("    HTTP " + e));
    }else pass("无控制台错误（忽略并行会话 defect-suggestions 基线 500）");
    if(httpNoise.length) console.log("  注：忽略并行会话未知名端点基线 500 " + httpNoise.length + " 次：" + httpNoise[0].slice(0, 140));
  }catch(err){
    failed++;
    console.log("  ERROR " + (err && err.stack || err));
  }finally{
    /* ---------- 清理：restore 洞察状态 + 删除本次创建的工作项 ---------- */
    try{
      if(cleanup.insightKeys.length || cleanup.taskIds.length){
        for(const key of cleanup.insightKeys){
          await evaluate(`import("./js/core/api.js").then(({API}) => API.post("/api/ai/insights/action/restore", { insightKey: ${JSON.stringify(key)} })).catch(() => null)`);
        }
        for(const id of cleanup.taskIds){
          if(!id) continue;
          await evaluate(`import("./js/core/api.js").then(({API}) => API.del("/api/tasks/" + encodeURIComponent(${JSON.stringify(id)})).catch(() => null).then(() => API.del("/api/tasks/" + encodeURIComponent(${JSON.stringify(id)}) + "/purge").catch(() => null)))`);
        }
        console.log("  已清理洞察状态与本次创建的工作项");
      }
    }catch(e){ console.log("  WARN 清理异常：" + e.message); }
    try{ cdp && cdp.ws.close(); }catch(e){ /* noop */ }
    try{ child && child.kill("SIGKILL"); }catch(e){ /* noop */ }
    try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(e){ /* noop */ }
  }
}
await main();
console.log(failed ? ("\n失败 " + failed + " 项") : ("\n全部通过（" + passed + " 条断言）"));
process.exit(failed ? 1 : 0);
