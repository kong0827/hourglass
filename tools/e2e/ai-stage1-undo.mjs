/* 需求提交前预审 / 未读摘要 的忽略与撤销 E2E（真 Chrome + 本地栈）
   覆盖：
   1. 预审逐条建议点「忽略」后条目移除，toast 带「撤销」，点撤销原样恢复；
   2. 相似需求卡片点「忽略」后移除，toast 带「撤销」，点撤销原样恢复；
   3. 未读摘要点「今天不再提醒」后卡片清空，toast 带「撤销」，点撤销清掉偏好并重新加载摘要。
   接口在页面内用 fetch 桩替换，不触达真实预审模型与偏好数据。
   用法：E2E_BASE=http://127.0.0.1:8081/hourglass node tools/e2e/ai-stage1-undo.mjs */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";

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
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" ").slice(0, 220));
    }else if(msg.method === "Log.entryAdded" && msg.params.entry.level === "error"){
      this.errors.push("log: " + msg.params.entry.text.slice(0, 220));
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
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-stage1-chrome-"));
  const child = spawn(chrome, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"
  ], { stdio: "ignore" });
  let cdp, evaluate, waitFor, call, navigate;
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
    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    console.log("Stage1 预审/摘要 撤销 E2E\n  地址：" + BASE);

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

    /* 安装 fetch 桩：仅拦预审、摘要与 snooze，其余透传 */
    await evaluate(`(() => {
      if(window.__e2eOrigFetch) return true;
      const orig = window.__e2eOrigFetch = window.fetch.bind(window);
      window.__e2eCalls = [];
      const ok = data => Promise.resolve(new Response(JSON.stringify({ code: 0, data }), { status: 200, headers: { "Content-Type": "application/json" } }));
      const precheck = {
        verdict: "suggestions", verdictText: "有可优化建议", basis: "E2E 桩",
        suggestions: [
          { field: "title", level: "warn", title: "标题偏笼统", detail: "建议写清对象与范围。", applyMode: "replaceIfEmpty", applyValue: "反欺诈 v1.2 规则核验", actionLabel: "填入建议" },
          { field: "acceptance", level: "info", title: "补充验收标准", detail: "至少给出 2 条可验证标准。", applyMode: "appendTo", applyValue: "验收：规则生效", actionLabel: "填入建议" }
        ],
        similar: [
          { id: "sim-e2e-1", title: "相似需求 E2E 甲", score: 78, snippet: "摘要甲", diff: { shared: ["风控"], onlyInNew: ["核验"], onlyInExisting: ["报表"] }, actions: [{ key: "view", label: "查看已有需求" }, { key: "ignore", label: "忽略" }] },
          { id: "sim-e2e-2", title: "相似需求 E2E 乙", score: 66, snippet: "摘要乙", diff: { shared: ["反欺诈"], onlyInNew: ["规则"], onlyInExisting: ["配置"] }, actions: [{ key: "view", label: "查看已有需求" }, { key: "ignore", label: "忽略" }] }
        ]
      };
      const digest = {
        muted: false, totalUnread: 5, remainingCount: 2, summaryText: "E2E 摘要", basis: "E2E 依据",
        items: [{ id: "m1", title: "E2E 未读一", summary: "待处理", type: "评论", href: "#/messages" }]
      };
      window.fetch = function(url, opts){
        const u = String(url || "");
        const method = ((opts && opts.method) || "GET").toUpperCase();
        if(u.indexOf("/api/ai/demand-precheck") !== -1){
          window.__e2eCalls.push({ kind: "precheck", body: opts && opts.body ? JSON.parse(opts.body) : null });
          return ok(precheck);
        }
        if(u.indexOf("/api/ai/message-digest/snooze") !== -1){
          window.__e2eCalls.push({ kind: "snooze", body: opts && opts.body ? JSON.parse(opts.body) : null });
          return ok({ snoozed: true });
        }
        if(u.indexOf("/api/ai/message-digest") !== -1 && method === "GET"){
          window.__e2eCalls.push({ kind: "digest-get" });
          return ok(digest);
        }
        return orig(url, opts);
      };
      return true;
    })()`);

    /* ---------- A. 需求提交前 AI 预审 ---------- */
    await evaluate(`(async () => {
      const mod = await import("./js/core/ai-stage1.js");
      const dlg = document.createElement("div");
      dlg.className = "modal-layer open";
      dlg.id = "e2eAqDialog";
      dlg.innerHTML = '<div class="dq-body"><div id="dqIssueSec"></div></div>';
      document.body.appendChild(dlg);
      window.__stage1 = mod;
      mod.mountDemandPrecheck({ dialog: dlg, payload: { projectId: "p-e2e", title: "E2E 预审标题", description: "描述" }, opts: {} });
      return true;
    })()`);
    await waitFor(`document.querySelectorAll("#aqPrecheck .ai-review-item[data-aq-item]").length === 2`, "预审建议加载完成", 12000);
    const initial = await evaluate(`(() => ({
      items: document.querySelectorAll("#aqPrecheck .ai-review-item[data-aq-item]").length,
      sims: document.querySelectorAll("#aqPrecheck .ai-sim-card[data-aq-simcard]").length
    }))()`);
    assert(initial.items === 2 && initial.sims === 2, "预审初始 2 条建议 + 2 张相似需求卡");

    await evaluate(`(() => { document.querySelector('#aqPrecheck [data-aq-dismiss="0"]').click(); return true; })()`);
    await waitFor(`document.querySelectorAll("#aqPrecheck .ai-review-item[data-aq-item]").length === 1`, "忽略一条建议后仅剩 1 条", 5000);
    const toastA = await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => x.textContent.includes("已忽略这条预审建议")); return t ? { msg: t.querySelector(".tmsg").textContent, act: (t.querySelector(".tact") || {}).textContent || "" } : null; })()`);
    assert(toastA && toastA.act === "撤销", "忽略建议 toast 带「撤销」按钮");
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => x.textContent.includes("已忽略这条预审建议")); t.querySelector(".tact").click(); return true; })()`);
    await waitFor(`document.querySelectorAll("#aqPrecheck .ai-review-item[data-aq-item]").length === 2`, "撤销后建议恢复为 2 条", 5000);
    pass("撤销后预审建议恢复");

    await evaluate(`(() => { document.querySelector('#aqPrecheck [data-aq-simact="ignore"][data-aq-simid="sim-e2e-1"]').click(); return true; })()`);
    await waitFor(`document.querySelectorAll("#aqPrecheck .ai-sim-card[data-aq-simcard]").length === 1 && !document.querySelector('#aqPrecheck [data-aq-simcard="sim-e2e-1"]')`, "忽略一张相似卡后仅剩另一张", 5000);
    const toastB = await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => x.textContent.includes("已忽略这条相似提示")); return t ? { msg: t.querySelector(".tmsg").textContent, act: (t.querySelector(".tact") || {}).textContent || "" } : null; })()`);
    assert(toastB && toastB.act === "撤销", "忽略相似需求 toast 带「撤销」按钮");
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => x.textContent.includes("已忽略这条相似提示")); t.querySelector(".tact").click(); return true; })()`);
    await waitFor(`document.querySelectorAll("#aqPrecheck .ai-sim-card[data-aq-simcard]").length === 2 && !!document.querySelector('#aqPrecheck [data-aq-simcard="sim-e2e-1"]')`, "撤销后相似卡恢复", 5000);
    pass("撤销后相似需求卡恢复");
    await evaluate(`(() => { const d = document.getElementById("e2eAqDialog"); if(d) d.remove(); return true; })()`);

    /* ---------- B. 消息未读摘要「今天不再提醒」 ---------- */
    await navigate(BASE + "/index.html#/messages");
    await waitFor(`document.body.dataset.view === "messages" && !!document.querySelector("#view-messages.on #messagesBody .msg-layout")`, "进入消息中心", 25000);
    await evaluate(`(() => { window.__e2eCalls.length = 0; return true; })()`);
    await evaluate(`(() => { window.__stage1.renderMessageDigest({}); return true; })()`);
    await waitFor(`!!document.querySelector("#aiMsgDigest .ai-digest-card [data-ai-digest-snooze]")`, "未读摘要卡渲染", 8000);
    pass("未读摘要卡渲染");
    await evaluate(`(() => { document.querySelector("#aiMsgDigest [data-ai-digest-snooze]").click(); return true; })()`);
    await waitFor(`(document.querySelector("#aiMsgDigest") || {}).innerHTML === ""`, "摘要卡清空", 5000);
    const toastC = await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => x.textContent.includes("今天不再显示未读摘要")); return t ? { msg: t.querySelector(".tmsg").textContent, act: (t.querySelector(".tact") || {}).textContent || "" } : null; })()`);
    assert(toastC && toastC.act === "撤销", "不再提醒 toast 带「撤销」按钮");
    const snoozeCall = await evaluate(`window.__e2eCalls.filter(c => c.kind === "snooze").map(c => c.body)`);
    assert(snoozeCall.length === 1 && Object.keys(snoozeCall[0] || {}).length === 0, "点不再提醒发出 snooze 空体请求");
    await evaluate(`(() => { const t = [...document.querySelectorAll("#toastWrap .toast")].find(x => x.textContent.includes("今天不再显示未读摘要")); t.querySelector(".tact").click(); return true; })()`);
    await waitFor(`!!document.querySelector("#aiMsgDigest .ai-digest-card [data-ai-digest-snooze]")`, "撤销后摘要卡重新加载", 8000);
    const clearCall = await evaluate(`window.__e2eCalls.filter(c => c.kind === "snooze").map(c => c.body)`);
    assert(clearCall.length === 2 && clearCall[1] && clearCall[1].action === "clear", "撤销发出 snooze {action:'clear'} 清掉偏好");
    pass("撤销后未读摘要恢复显示");

    const errs = cdp.errors.filter(e => !/favicon/.test(e));
    assert(errs.length === 0, "控制台无异常" + (errs.length ? "：" + errs.join(" | ") : ""));
  }catch(e){
    fail(e.message || String(e));
  }finally{
    try{ child.kill(); }catch(e){ /* noop */ }
  }
  console.log(`\n结果：${passed} 通过 / ${failed} 失败`);
  process.exit(failed ? 1 : 0);
}
main();
