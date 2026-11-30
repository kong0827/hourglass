/* 用例评论 / @ 协作 E2E · 真 Chrome + 本地栈
   用法：E2E_BASE=http://127.0.0.1:8081/hourglass node tools/e2e/case-comment.mjs
   覆盖：评论页签与计数 → 界面发表评论 → @ 候选浮层与选中 → 删除自己的评论 →
        通知深链 kind=case 落到评论页签。
   视为浏览器验收：自建用例，结束时删除，不污染演示数据。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const OUT_DIR = path.resolve(process.env.E2E_OUT || "docs/audit/prototypes/case-comment-2026-11-30");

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

fs.mkdirSync(OUT_DIR, { recursive: true });
const chrome = findChrome();
const port = 9246;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "case-comment-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
let cdp = null;
let evaluateRef = null;
let seededCaseId = null;
let seededReqId = null;
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else pass(msg); };

try{
  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  await cdp.send("Page.bringToFront", {}, sessionId);
  const call = (m, p) => cdp.send(m, p, sessionId);
  const evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  evaluateRef = evaluate;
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
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, "base64"));
    console.log("  SHOT " + path.join(OUT_DIR, name));
  };
  const login = async user => {
    await call("Network.clearBrowserCookies", {});
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => {
        const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      set("uName", ${JSON.stringify(user)});
      set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click();
      return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成 " + user, 12000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 25000);
  };
  const openCases = async () => {
    await call("Page.navigate", { url: BASE + "/#/testcases" });
    await waitFor("document.body.dataset.view === 'testcases'", "用例视图");
    /* 新浏览器默认落在「工作台」或「测试计划」模式，先切到用例列表 */
    await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("cases"); return true; })`);
    await waitFor(`!!document.getElementById('tcReq') || !!document.querySelector('[data-tc-open]')`, "用例模式就绪", 10000);
    await waitFor(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      for (let i = 0; i < 30; i++){ if (document.querySelector('[data-tc-open]')) return true; await wait(200); }
      const sel = document.getElementById('tcReq');
      if (sel){
        for (const opt of [...sel.options]){
          sel.value = opt.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          for (let i = 0; i < 20; i++){ if (document.querySelector('[data-tc-open]')) return true; await wait(150); }
        }
      }
      return !!document.querySelector('[data-tc-open]');
    })()`, "用例列表", 30000).catch(async err => {
      const dbg = await evaluate(`(() => {
        const sel = document.getElementById('tcReq');
        return JSON.stringify({
          ws: window.CURRENT_WORKSPACE,
          val: sel && sel.value,
          opts: sel ? sel.options.length : 0,
          modes: !!document.getElementById('tcModeSeg'),
          rows: document.querySelectorAll('[data-tc-open]').length,
          text: (document.querySelector('main') || {}).innerText ? document.querySelector('main').innerText.slice(0, 80) : ''
        });
      })()`);
      throw new Error(err.message + "；状态：" + dbg);
    });
  };
  const tabText = () => evaluate(`(() => {
    const t = document.querySelector('#caseDetailView [data-case-tab="comments"]');
    return t ? t.textContent.trim() : null;
  })()`);
  const commentCount = async () => {
    const raw = await tabText();
    const m = (raw || "").match(/([0-9]+)/);
    return m ? Number(m[1]) : -1;
  };
  const openComments = async () => {
    await evaluate(`import("./js/views/testcases.js").then(m => {
      m.openCaseInProject(${JSON.stringify(seededReqId)}, ${JSON.stringify(seededCaseId)}, "comments");
      return true;
    })`);
    await waitFor(`(() => {
      const d = document.getElementById('dlgCase'), v = document.getElementById('caseDetailView');
      return !!d && d.classList.contains('open') && !!v && !v.hidden && !!v.querySelector('.case-comments');
    })()`, "用例抽屉评论页签");
    await sleep(400);
  };

  console.log("用例评论 / @ 协作 E2E\n  地址：" + BASE + "\n  截图：" + OUT_DIR);

  /* A 登录并自建带所属项目的用例 */
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await login(USER);
  await openCases();
  const seed = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const sel = document.getElementById('tcReq');
    const opt = sel ? [...sel.options].find(o => !/^__/.test(o.value)) : null;
    if (!opt) return { error: "没有可用项目" };
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const created = await API.post("/api/test-cases", {
      reqId: opt.value, title: "E2E 评论 " + stamp, priority: "P2",
      steps: [ { action: "打开页面", expected: "页面正常" } ]
    });
    return { caseId: created.id, reqId: created.reqId || opt.value };
  })()`);
  assert(!seed.error && !!seed.caseId, "新建评论用例成功" + (seed.error ? "：" + seed.error : ""));
  seededCaseId = seed.caseId;
  seededReqId = seed.reqId;
  await openComments();

  /* B 评论页签与空态 */
  await waitFor(`(() => {
    const v = document.getElementById('caseDetailView');
    const e = v && v.querySelector('.case-comments .reqdoc-comment-empty');
    return !!e && e.textContent.indexOf('正在加载') < 0;
  })()`, "评论加载完成", 15000);
  const b = await evaluate(`(() => {
    const v = document.getElementById('caseDetailView');
    return {
      labels: [...v.querySelectorAll('[data-case-tab]')].map(t => t.textContent.trim()),
      ta: !!document.getElementById('caseCommentInput'),
      send: !!v.querySelector('[data-case-comment-send]'),
      empty: !!v.querySelector('.case-comments .reqdoc-comment-empty'),
      items: v.querySelectorAll('.reqdoc-comment-item').length
    };
  })()`);
  assert(b.labels.some(x => /^评论/.test(x)), "四个页签含评论（" + b.labels.join(" / ") + "）");
  assert(b.ta && b.send, "评论页签有输入框与发表按钮");
  assert(b.empty && b.items === 0, "新用例评论为空态");
  assert((await commentCount()) === 0, "评论计数为 0");
  await shot("comments-empty-1440.png");

  /* C 界面发表评论：Ctrl/⌘+Enter 提交 */
  const text1 = "第一条评审意见：步骤与需求一致，可以进入执行。";
  await evaluate(`(() => {
    const ta = document.getElementById('caseCommentInput');
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), "value").set;
    set.call(ta, ${JSON.stringify(text1)});
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.focus();
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    return true;
  })()`);
  await waitFor(`document.querySelectorAll('#caseDetailView .reqdoc-comment-item').length === 1`, "第一条评论渲染", 15000);
  const c = await evaluate(`(() => {
    const v = document.getElementById('caseDetailView');
    const item = v.querySelector('.reqdoc-comment-item');
    const ta = document.getElementById('caseCommentInput');
    return {
      text: item.innerText.replace(/\\n/g, " | "),
      del: !!item.querySelector('[data-case-comment-del]'),
      cleared: ta.value === ""
    };
  })()`);
  assert(c.text.indexOf(text1) >= 0, "评论正文显示");
  assert(c.text.indexOf(USER) >= 0 || c.text.indexOf("admin") >= 0, "评论带作者");
  assert(c.del, "自己的评论有删除入口");
  assert(c.cleared, "提交后输入框清空");
  assert((await commentCount()) === 1, "评论计数更新为 1");
  await shot("comments-posted-1440.png");

  /* D @ 提及：候选浮层 → 选中 → 发表 */
  await evaluate(`(() => {
    const ta = document.getElementById('caseCommentInput');
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), "value").set;
    set.call(ta, "@");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.focus();
    return true;
  })()`);
  await waitFor(`(() => {
    const pop = document.querySelector('.mention-pop');
    return !!pop && !pop.hidden && pop.querySelectorAll('[data-mp-idx]').length > 0;
  })()`, "@ 候选浮层", 15000);
  const d1 = await evaluate(`(() => {
    const pop = document.querySelector('.mention-pop');
    const rows = [...pop.querySelectorAll('[data-mp-idx]')].map(b => b.innerText.replace(/\\n/g, " · "));
    return { n: rows.length, first: rows[0] || "", self: rows.some(x => /@${USER}\\b|@admin\\b/.test(x)) };
  })()`);
  assert(d1.n > 0, "@ 候选取到空间成员（" + d1.n + " 人）");
  assert(!d1.self, "候选不含自己");
  await shot("mention-candidates-1440.png");
  await evaluate(`(() => {
    document.querySelector('.mention-pop [data-mp-idx="0"]').click();
    const ta = document.getElementById('caseCommentInput');
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), "value").set;
    set.call(ta, ta.value + "请确认执行环境");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    const v = document.getElementById('caseDetailView');
    v.querySelector('[data-case-comment-send]').click();
    return true;
  })()`);
  await waitFor(`document.querySelectorAll('#caseDetailView .reqdoc-comment-item').length === 2`, "@ 评论渲染", 15000);
  const d2 = await evaluate(`(() => {
    const items = [...document.querySelectorAll('#caseDetailView .reqdoc-comment-item')];
    return { text: items[1].innerText.replace(/\\n/g, " | "), n: items.length };
  })()`);
  assert(/@/.test(d2.text) && d2.text.indexOf("请确认执行环境") >= 0, "@ 评论带提及与正文");
  assert((await commentCount()) === 2, "评论计数更新为 2");

  /* E 删除自己的评论（页面 confirm 自动确认） */
  await evaluate(`(() => {
    window.__e2eOldConfirm = window.confirm;
    window.confirm = () => true;
    const items = [...document.querySelectorAll('#caseDetailView .reqdoc-comment-item')];
    items[1].querySelector('[data-case-comment-del]').click();
    return true;
  })()`);
  await waitFor(`document.querySelectorAll('#caseDetailView .reqdoc-comment-item').length === 1`, "删除后剩一条", 15000);
  assert((await commentCount()) === 1, "删除后计数回到 1");
  await evaluate(`(() => { window.confirm = window.__e2eOldConfirm; return true; })()`);

  /* F 通知深链：只带用例 ID，落到评论页签 */
  await evaluate(`(() => {
    const v = document.getElementById('caseDetailView');
    v.querySelector('[data-case-close]').click();
    return true;
  })()`);
  await waitFor(`getComputedStyle(document.getElementById('dlgCase')).display === 'none'`, "关闭抽屉");
  const routed = await evaluate(`import("./js/core/notifications.js")
    .then(m => String(m.routeNotificationLink("case", ${JSON.stringify(seededCaseId)}, null)))`);
  assert(routed === "true", "通知深链接受 kind=case");
  await waitFor(`(() => {
    const d = document.getElementById('dlgCase'), v = document.getElementById('caseDetailView');
    const on = v && v.querySelector('[data-case-tab].on');
    return !!d && d.classList.contains('open') && !!on && /^评论/.test(on.textContent.trim());
  })()`, "深链落到评论页签", 20000);
  pass("深链：抽屉打开并停在评论页签");
  await shot("deep-link-comments.png");

  const realErrors = cdp.errors.filter(e => !/favicon|net::|Failed to load resource/.test(e));
  assert(realErrors.length === 0, "无运行时错误" + (realErrors.length ? "：" + realErrors.join(" | ") : ""));
  console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
  process.exitCode = failed ? 1 : 0;
}catch(e){
  console.error("E2E 异常：" + (e && e.message || e));
  process.exitCode = 1;
}finally{
  if(seededCaseId && evaluateRef){
    try{
      await evaluateRef(`import("./js/core/api.js").then(({API}) => API.del("/api/test-cases/${seededCaseId}"))`);
      console.log("  CLEAN 已删除 E2E 用例 " + seededCaseId);
    }catch(e){ console.error("  清理失败：" + (e.message || e)); }
  }
  try{ if(cdp) cdp.ws.close(); }catch(e){}
  proc.kill("SIGKILL");
}
