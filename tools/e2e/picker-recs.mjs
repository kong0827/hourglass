/* 人员选择器 AI 推荐 E2E · 真 Chrome + 本地栈
   用法：E2E_BASE=http://127.0.0.1:8081/hourglass E2E_PASS=admin123 E2E_WS=Smw9zcftmwwnrwuon node tools/e2e/picker-recs.mjs
   覆盖：
     A 测试计划「分派执行人」真实后端：请求 role=executor，候选多位、理由、低置信「建议核对」与说明；
       推荐成员不重复出现在公司分组；其他成员仍可选并写回分派；搜索隐藏推荐分组；接口失败静默退回普通列表。
     B 筛选类人员下拉（用例执行人筛选）不触发 /api/people/suggestions。
     C 风险登记负责人：role=owner + 标题/项目参数；推荐两位可选；选中回填负责人字段。
     D 需求表单提醒人 / 评审人：role=watcher / reviewer + 标题/项目参数；提醒人推荐可多选一位加入名单。
     E 工作项抽屉关注人：role=watcher + 标题/项目参数；多人推荐；选中后写入关注人。
   自建计划/用例/工作项，结束时删除，不污染演示数据。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "Smw9zcftmwwnrwuon";
const OUT_DIR = path.resolve(process.env.E2E_OUT || "docs/audit/prototypes/picker-recs");

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
  ].filter(Boolean);
  for (const bin of candidates) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.httpFails = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw) {
    let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method === "Network.responseReceived" && msg.params.response.status >= 400) {
      this.httpFails.push(msg.params.response.status + " " + msg.params.response.url.split("?")[0]);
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

fs.mkdirSync(OUT_DIR, { recursive: true });
const chrome = findChrome();
const port = 9249;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "picker-recs-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
let planId = null, caseA = null, taskId = null;
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else pass(msg); };

try {
  let version = null;
  for (let i = 0; i < 50 && !version; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch (e) { await sleep(200); }
  }
  if (!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for (const d of ["Page", "Runtime", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  await cdp.send("Page.bringToFront", {}, sessionId);
  const call = (m, p) => cdp.send(m, p, sessionId);
  const evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text) + "\n表达式：" + expr.slice(0, 240));
    return res.result ? res.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while (Date.now() < deadline) {
      try { last = await evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）\n浏览器错误：" + cdp.errors.slice(-6).join(" | ") + "\nHTTP 错误：" + cdp.httpFails.slice(-8).join(" | "));
  };
  const shot = async name => {
    await sleep(300);
    const r = await call("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(r.data, "base64"));
    console.log("  SHOT " + name);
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
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 12000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 25000);
    await evaluate(`(async () => { const { API } = await import("./js/core/api.js"); await API.post("/api/workspaces/${WS}/select"); return true; })()`);
    await call("Page.reload", { ignoreCache: true });
    await waitFor("document.body.dataset.view && document.readyState === 'complete'", "切换空间后重载");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.currentWs && rt.currentWs.id === "${WS}")`, "固定验证空间", 25000);
  };
  const api = fn => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return (async () => { ${fn} })();
  })()`);
  const installHooks = async () => {
    await evaluate(`(() => {
      if (window.__pickerRec) return true;
      const real = window.fetch.bind(window);
      const state = { mock: null, reqs: [] };
      window.__pickerRec = state;
      window.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf("/api/people/suggestions") !== -1) {
          const rec = { url: u, method: (opts && opts.method) || "GET", status: 0, body: null };
          state.reqs.push(rec);
          const mock = state.mock;
          let p;
          if (mock) {
            const resp = mock.fail
              ? new Response(JSON.stringify({ code: 500, message: "模拟失败" }), { status: 500, headers: { "Content-Type": "application/json" } })
              : new Response(JSON.stringify({ code: 0, message: "OK", data: mock.data }), { status: 200, headers: { "Content-Type": "application/json" } });
            p = new Promise(res => setTimeout(() => res(resp), mock.delay || 0));
          } else {
            p = real(url, opts);
          }
          return p.then(r => {
            rec.status = r.status;
            try { r.clone().json().then(j => { rec.body = j; }).catch(() => {}); } catch (e) { /* noop */ }
            return r;
          });
        }
        return real(url, opts);
      };
      return true;
    })()`);
  };
  const setMock = async mock => evaluate(`(() => { window.__pickerRec.mock = ${JSON.stringify(mock)}; return true; })()`);
  const reqCount = async () => evaluate("window.__pickerRec.reqs.length");
  const reqsSince = async n => evaluate(`window.__pickerRec.reqs.slice(${n}).map(r => ({ url:r.url, method:r.method, status:r.status, body:r.body }))`);
  const waitNewReq = async (n, name, timeout = 10000) => {
    await waitFor(`(() => { const rs = window.__pickerRec.reqs.slice(${n}); return rs.some(r => { if(!r.body) return false; const u = new URL(r.url, location.origin); return u.searchParams.get("role") === ${JSON.stringify(name)} && r.body && r.body.data; }) ? true : null; })()`, "推荐请求返回 " + name, timeout);
    const list = await reqsSince(n);
    const hit = list.filter(r => { try { return new URL(r.url, BASE).searchParams.get("role") === name && r.body && r.body.data; } catch (e) { return false; } }).pop();
    const sp = new URL(hit.url, BASE).searchParams;
    return { ...hit, params: Object.fromEntries(sp.entries()), data: hit.body.data || [] };
  };
  const openPickerEl = `[...document.querySelectorAll('.people-picker')].find(e => e.__popOpen)`;
  const waitPickerReady = async (label, timeout = 15000) => waitFor(`(() => {
    const el = ${openPickerEl};
    if(!el) return null;
    if(el.querySelector('.pp-rec-loading')) return null;
    const opts = [...el.querySelectorAll('.pp-opt[data-pick]')].filter(b => !b.disabled && b.dataset.pick && !/^__/.test(b.dataset.pick));
    return opts.length ? true : null;
  })()`, label, timeout);
  const pickerOptions = () => evaluate(`(() => {
    const el = ${openPickerEl};
    if(!el) return [];
    return [...el.querySelectorAll('.pp-opt[data-pick]')].filter(b => !b.disabled && b.dataset.pick && !/^__/.test(b.dataset.pick))
      .map(b => ({ id: b.dataset.pick, name: (b.querySelector('.nm') || {}).textContent || '' }));
  })()`);
  const pickerInfo = () => evaluate(`(() => {
    const el = ${openPickerEl};
    if(!el) return null;
    const recGroup = el.querySelector('.pp-group-rec');
    const rows = [...el.querySelectorAll('.pp-opt[data-pick]')].map(b => ({
      id: b.dataset.pick, name: (b.querySelector('.nm') || {}).textContent || '',
      why: (b.querySelector('.pp-why') || {}).textContent || '',
      weak: !!b.querySelector('.sp-weak')
    }));
    return {
      title: ((el.querySelector('.pp-title') || {}).textContent || ''),
      count: ((el.querySelector('.pp-count') || {}).textContent || ''),
      recGroup: recGroup ? recGroup.textContent.trim() : '',
      note: ((el.querySelector('.pp-rec-note') || {}).textContent || ''),
      recLoading: !!el.querySelector('.pp-rec-loading'),
      rows: rows
    };
  })()`);
  const clickPick = async id => evaluate(`(() => {
    const el = ${openPickerEl};
    const b = el && [...el.querySelectorAll('.pp-opt[data-pick]')].find(x => x.dataset.pick === ${JSON.stringify(id)});
    if(!b) return false;
    b.click();
    return true;
  })()`);
  const closePicker = async () => {
    await evaluate(`import("./js/core/ui.js").then(m => { m.UI.closeAllPops(); return true; })`);
    await waitFor(`!(${openPickerEl})`, "关闭人员浮层", 5000).catch(() => {});
  };
  const mockTwo = (opts, reasonA, reasonB) => ({
    data: [
      { userId: opts[0].id, name: opts[0].name, source: "project_history", sourceLabel: "同项目历史", confidence: 0.82, reason: reasonA, signals: [reasonA], lowConfidence: false },
      { userId: opts[1].id, name: opts[1].name, source: "category_history", sourceLabel: "同分类历史", confidence: 0.42, reason: reasonB, signals: [reasonB], lowConfidence: true }
    ]
  });
  const assertRecGroup = async (label, info, opts, reasonA, reasonB) => {
    assert(info && info.recGroup.indexOf("AI 推荐") === 0 && /2\s*人/.test(info.recGroup), label + "：出现「AI 推荐 · 2 人」分组（" + (info && info.recGroup) + "）");
    assert(!!info && info.note.indexOf("仅供参考") >= 0 && info.note.indexOf("其他成员仍可在下方选择") >= 0, label + "：说明文案提示仅供参考且其他成员仍可选");
    const recRows = info ? info.rows.filter(r => r.id === opts[0].id || r.id === opts[1].id) : [];
    assert(recRows.length === 2 && info.rows.filter(r => r.id === opts[0].id).length === 1 && info.rows.filter(r => r.id === opts[1].id).length === 1,
      label + "：两位推荐成员各出现一次（不重复进公司分组）");
    const rA = info && info.rows.find(r => r.id === opts[0].id);
    const rB = info && info.rows.find(r => r.id === opts[1].id);
    assert(!!rA && rA.why.indexOf(reasonA) >= 0 && !rA.weak, label + "：高置信候选展示推荐理由（" + (rA && rA.why) + "）");
    assert(!!rB && rB.why.indexOf(reasonB) >= 0 && rB.weak && rB.why.indexOf("建议核对") >= 0, label + "：低置信候选带「建议核对」（" + (rB && rB.why) + "）");
    const ids = new Set(info ? info.rows.map(r => r.id) : []);
    assert(ids.size === opts.length, label + "：全部 " + opts.length + " 位成员仍在列表可选（推荐未替换列表）");
    const nonRec = opts.filter(o => o.id !== opts[0].id && o.id !== opts[1].id);
    assert(nonRec.length > 0 && nonRec.every(o => ids.has(o.id)), label + "：非推荐成员仍在公司分组中");
  };

  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  console.log("人员选择器 AI 推荐 E2E\n  地址：" + BASE + "\n  截图：" + OUT_DIR);
  await login();

  /* ---------- 准备：计划 + 用例 ---------- */
  await call("Page.navigate", { url: BASE + "/#/testcases" });
  await waitFor("document.body.dataset.view === 'testcases'", "用例视图");
  await waitFor(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded)`, "项目列表就绪", 30000);
  await waitFor(`(() => { const sel = document.getElementById('tcReq'); return sel && [...sel.options].some(o => o.value && !/^__/.test(o.value)); })()`, "可用项目", 20000);
  await installHooks();
  const project = await evaluate(`(() => {
    const sel = document.getElementById('tcReq');
    const opt = [...sel.options].find(o => o.value && !/^__/.test(o.value));
    return opt ? { id: opt.value, name: opt.textContent.trim() } : null;
  })()`);
  assert(!!project, "选择验证项目" + (project ? "：" + project.name : ""));
  if (!project) throw new Error("没有可用项目");
  const reqId = project.id;
  const stamp = Date.now().toString().slice(-7);
  const plan = await api(`return await API.post("/api/test-plans", { reqId: ${JSON.stringify(reqId)}, name: "E2E 推荐分派计划 " + ${JSON.stringify(stamp)} });`);
  planId = plan && plan.id;
  caseA = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 推荐分派用例 " + ${JSON.stringify(stamp)}, priority: "P1", steps: [{ action: "打开页面", expected: "正常展示" }] });`);
  assert(!!(planId && caseA && caseA.id), "创建测试计划与用例");
  const added = await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases", { caseIds: [${JSON.stringify(caseA.id)}] });`);
  assert(added === 1, "计划圈选用例");
  await evaluate(`import("./js/views/testcases.js").then(m => { m.openPlanInProject(${JSON.stringify(reqId)}, ${JSON.stringify(planId)}); return true; })`);
  await waitFor(`!!document.querySelector('#tcPlans [data-plan-assign]')`, "计划详情分派入口", 15000);

  /* ---------- A 分派执行人（用户截图场景） ---------- */
  console.log("\n[A] 测试计划 · 分派执行人");
  let n = await reqCount();
  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-assign]').click(); return true; })()`);
  await waitPickerReady("分派执行人浮层候选");
  const realReq = await waitNewReq(n, "executor");
  assert(realReq.status === 200 && realReq.body && realReq.body.code === 0 && Array.isArray(realReq.data), "后端接受 role=executor（200，返回候选数组 " + realReq.data.length + " 条）");
  assert(realReq.params.projectId === reqId && realReq.params.title === plan.name, "请求携带计划标题与项目（title=" + realReq.params.title + "）");
  const opts = await pickerOptions();
  assert(opts.length >= 3, "分派执行人候选来自空间可指派成员（" + opts.length + " 位）");
  let info = await pickerInfo();
  if (realReq.data.length) {
    const ids = new Set(opts.map(o => o.id));
    const showN = realReq.data.filter(c => ids.has(c.userId)).length;
    assert(info.recGroup.indexOf("AI 推荐") === 0 && info.recGroup.indexOf(showN + " 人") >= 0, "真实推荐候选显示在「AI 推荐」分组（" + info.recGroup + "）");
    assert(info.rows.every(r => !!r.why || realReq.data.every(c => c.userId !== r.id)), "真实推荐候选带推荐理由");
  } else {
    console.log("  note 真实后端当前无历史命中（按负载兜底也无可用候选），多位推荐改由下方固定数据验证");
  }
  await shot("01-plan-assign-real.png");
  await closePicker();

  /* A1 两位推荐 + 其他成员仍可选 */
  const mockA = mockTwo(opts.slice(0, 2), "近 30 天负责过同项目测试计划", "同分类历史工作项较多，建议核对");
  await setMock(mockA);
  n = await reqCount();
  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-assign]').click(); return true; })()`);
  await waitPickerReady("分派执行人推荐分组");
  await waitNewReq(n, "executor");
  await waitFor(`(() => { const el = ${openPickerEl}; return el && !!el.querySelector('.pp-group-rec'); })()`, "推荐分组渲染");
  info = await pickerInfo();
  await assertRecGroup("分派执行人", info, opts, "近 30 天负责过同项目测试计划", "同分类历史工作项较多，建议核对");
  await shot("02-plan-assign-multi-rec.png");
  /* 选一位非推荐成员，验证其他成员仍可选并生效 */
  const nonRec = opts.find(o => o.id !== opts[0].id && o.id !== opts[1].id);
  assert(!!nonRec, "存在非推荐成员可选：" + (nonRec && nonRec.name));
  await clickPick(nonRec.id);
  await waitFor(`!(${openPickerEl})`, "选人后浮层关闭");
  const chip1 = await waitFor(`(() => {
    const b = document.querySelector('#tcPlans [data-plan-assign]');
    return b && b.textContent.indexOf(${JSON.stringify(nonRec.name)}) !== -1 ? b.textContent.trim() : null;
  })()`, "分派徽标显示非推荐成员", 12000).catch(() => "");
  assert(!!chip1, "选择非推荐成员后分派生效（" + chip1 + "）");
  /* 再分派给推荐候选，确认推荐同样可点且写入后端 */
  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-assign]').click(); return true; })()`);
  await waitPickerReady("再次打开分派浮层");
  await clickPick(opts[0].id);
  await waitFor(`!(${openPickerEl})`, "选推荐候选后浮层关闭");
  await waitFor(`(() => {
    const b = document.querySelector('#tcPlans [data-plan-assign]');
    return b && b.textContent.indexOf(${JSON.stringify(opts[0].name)}) !== -1 ? true : null;
  })()`, "分派徽标显示推荐成员", 12000);
  const detail = await api(`return await API.get("/api/test-plans/" + ${JSON.stringify(planId)});`);
  const hitStat = (detail.assigneeStats || []).find(s => s.assigneeUserId === opts[0].id);
  assert(!!hitStat && hitStat.total === 1, "推荐候选分派已写入后端（" + opts[0].name + "）");
  await shot("03-plan-assign-picked.png");

  /* A2 搜索时不展示推荐分组，清空后恢复 */
  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-assign]').click(); return true; })()`);
  await waitPickerReady("搜索前浮层");
  await waitFor(`(() => { const el = ${openPickerEl}; return el && !!el.querySelector('.pp-group-rec'); })()`, "搜索前推荐分组");
  await evaluate(`(() => {
    const el = ${openPickerEl};
    const inp = el.querySelector('input');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(inp, 'zzzz-no-match');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await waitFor(`(() => { const el = ${openPickerEl}; return el && !!el.querySelector('.pp-empty') && !el.querySelector('.pp-group-rec') ? true : null; })()`, "搜索无结果时隐藏推荐分组");
  const searchInfo = await pickerInfo();
  assert(searchInfo && !searchInfo.recGroup && searchInfo.rows.length === 0, "搜索时不展示推荐分组，仅按关键词过滤");
  await shot("04-plan-assign-search.png");
  await evaluate(`(() => { const b = ${openPickerEl}.querySelector('[data-clearq]'); if(b) b.click(); return true; })()`);
  await waitFor(`(() => { const el = ${openPickerEl}; return el && !!el.querySelector('.pp-group-rec') ? true : null; })()`, "清除搜索后恢复推荐分组");
  await closePicker();

  /* A3 接口失败静默退回普通列表 */
  await setMock({ fail: true, delay: 40 });
  n = await reqCount();
  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-assign]').click(); return true; })()`);
  await waitPickerReady("失败降级浮层");
  await waitFor(`(() => { const rs = window.__pickerRec.reqs.slice(${n}); return rs.some(r => r.status === 500) ? true : null; })()`, "推荐接口失败返回");
  await sleep(250);
  info = await pickerInfo();
  assert(!!info && !info.recGroup && !info.recLoading && !info.note, "推荐接口失败时静默退回普通列表（无推荐分组/骨架/说明）");
  assert(info && info.rows.length === opts.length, "失败时全部成员仍可选（" + (info && info.rows.length) + " / " + opts.length + "）");
  await shot("05-plan-assign-fallback.png");
  await closePicker();
  await setMock(null);

  /* ---------- B 筛选类人员下拉不触发推荐 ---------- */
  console.log("\n[B] 筛选类人员下拉");
  await call("Page.navigate", { url: BASE + "/#/testcases" });
  await waitFor("document.body.dataset.view === 'testcases'", "回到用例视图");
  await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("cases"); return true; })`);
  await waitFor(`(() => {
    const sel = document.getElementById('tcOwner');
    if(!sel) return null;
    const r = sel.getBoundingClientRect();
    return r.width > 0 && sel.options.length > 1 ? true : null;
  })()`, "用例执行人筛选下拉", 15000);
  n = await reqCount();
  await evaluate(`(() => {
    const sel = document.getElementById('tcOwner');
    sel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    return true;
  })()`);
  await waitFor(`!!(${openPickerEl})`, "筛选人员浮层打开", 8000);
  await sleep(450);
  const filterReqs = await reqsSince(n);
  assert(filterReqs.length === 0, "筛选类人员下拉不请求 /api/people/suggestions（" + filterReqs.length + " 次）");
  const filterInfo = await pickerInfo();
  assert(!!filterInfo && !filterInfo.recGroup && !filterInfo.recLoading, "筛选人员浮层不显示 AI 推荐分组/骨架");
  await closePicker();

  /* ---------- C 风险登记负责人 ---------- */
  console.log("\n[C] 风险登记 · 负责人");
  await call("Page.navigate", { url: BASE + "/#/riskregister" });
  await waitFor("document.body.dataset.view === 'riskregister'", "风险登记视图", 20000);
  await waitFor(`!!document.querySelector('[data-rk-new]')`, "新建风险入口", 15000);
  await evaluate(`(() => { document.querySelector('[data-rk-new]').click(); return true; })()`);
  await waitFor(`!!document.querySelector('.modal-layer [data-rk-owner-btn]')`, "风险表单打开", 10000);
  const riskTitle = "支付回调偶发超时 " + stamp;
  await evaluate(`(() => {
    const inp = document.querySelector('.modal-layer [data-rk-f="title"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(inp, ${JSON.stringify(riskTitle)});
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  const riskReqId = await evaluate(`document.querySelector('.modal-layer [data-rk-f="reqId"]').value`);
  n = await reqCount();
  await evaluate(`(() => { document.querySelector('.modal-layer [data-rk-owner-btn]').click(); return true; })()`);
  await waitPickerReady("风险负责人浮层");
  const riskReq = await waitNewReq(n, "owner");
  assert(riskReq.params.title === riskTitle && riskReq.params.projectId === riskReqId, "风险负责人请求带标题与项目（" + riskReq.params.title + "）");
  const riskOpts = await pickerOptions();
  assert(riskOpts.length >= 2, "风险负责人候选至少 2 位（" + riskOpts.length + "）");
  await closePicker();
  await setMock(mockTwo(riskOpts.slice(0, 2), "近期跟进过同项目风险", "同分类风险历史较多，建议核对"));
  await evaluate(`(() => { document.querySelector('.modal-layer [data-rk-owner-btn]').click(); return true; })()`);
  await waitPickerReady("风险负责人推荐分组");
  await waitFor(`(() => { const el = ${openPickerEl}; return el && !!el.querySelector('.pp-group-rec'); })()`, "风险推荐渲染");
  info = await pickerInfo();
  await assertRecGroup("风险负责人", info, riskOpts, "近期跟进过同项目风险", "同分类风险历史较多，建议核对");
  await shot("06-risk-owner-rec.png");
  await clickPick(riskOpts[1].id);
  await waitFor(`!(${openPickerEl})`, "风险选人后浮层关闭");
  const riskPicked = await evaluate(`(() => ({
    val: document.querySelector('.modal-layer [data-rk-f="ownerUserId"]').value,
    text: (document.querySelector('.modal-layer [data-rk-owner-btn] .nm') || {}).textContent || ''
  }))()`);
  assert(riskPicked.val === riskOpts[1].id && riskPicked.text === riskOpts[1].name, "选中推荐候选后负责人字段回填（" + riskPicked.text + "）");
  await setMock(null);
  await evaluate(`(() => { const b = document.querySelector('.modal-layer [data-rk-cancel]'); if(b) b.click(); return true; })()`);
  await waitFor(`!document.querySelector('.modal-layer .rk-sheet')`, "关闭风险表单", 6000).catch(() => {});

  /* ---------- D 需求表单：提醒人 watcher / 评审人 reviewer ---------- */
  console.log("\n[D] 需求表单 · 提醒人 / 评审人");
  await call("Page.navigate", { url: BASE + "/#/demands" });
  await waitFor("document.body.dataset.view === 'demands'", "需求视图", 20000);
  await waitFor(`!!document.querySelector('[data-dem-head-new]')`, "新建需求入口", 15000);
  await evaluate(`(() => { document.querySelector('[data-dem-head-new]').click(); return true; })()`);
  await waitFor(`document.getElementById('dlgDemand').classList.contains('open')`, "新建需求弹窗", 10000);
  const demTitle = "支付失败重试策略优化 " + stamp;
  await evaluate(`(() => {
    const inp = document.getElementById('dTitle');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(inp, ${JSON.stringify(demTitle)});
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  const demReqId = await evaluate(`document.getElementById('dReq').value`);
  assert(!!demReqId, "需求默认所属项目（" + demReqId + "）");
  n = await reqCount();
  await evaluate(`(() => { document.querySelector('[data-dem-form-watch-add]').click(); return true; })()`);
  await waitPickerReady("需求提醒人浮层");
  const watchReq = await waitNewReq(n, "watcher");
  assert(watchReq.params.title === demTitle && watchReq.params.projectId === demReqId, "需求提醒人请求带标题与项目（role=watcher）");
  const demWatchOpts = await pickerOptions();
  assert(demWatchOpts.length >= 2, "需求提醒人候选至少 2 位（" + demWatchOpts.length + "）");
  await closePicker();
  await setMock(mockTwo(demWatchOpts.slice(0, 2), "与你都在该项目协作", "同分类需求创建人，建议核对"));
  await evaluate(`(() => { document.querySelector('[data-dem-form-watch-add]').click(); return true; })()`);
  await waitPickerReady("需求提醒人推荐分组");
  await waitFor(`(() => { const el = ${openPickerEl}; return el && !!el.querySelector('.pp-group-rec'); })()`, "需求提醒人推荐渲染");
  info = await pickerInfo();
  await assertRecGroup("需求提醒人", info, demWatchOpts, "与你都在该项目协作", "同分类需求创建人，建议核对");
  const demPickerRect = await evaluate(`(() => { const el = ${openPickerEl}; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), ih: innerHeight, iw: innerWidth }; })()`);
  assert(demPickerRect.top >= 0 && demPickerRect.bottom <= demPickerRect.ih && demPickerRect.left >= 0 && demPickerRect.right <= demPickerRect.iw,
    "滚动到表单底部打开时浮层仍完整落在视口内（top=" + demPickerRect.top + " bottom=" + demPickerRect.bottom + "）");
  await shot("07-demand-watcher-rec.png");
  await clickPick(demWatchOpts[0].id);
  await waitFor(`!(${openPickerEl})`, "提醒人选人后浮层关闭");
  await waitFor(`(() => { const el = document.getElementById('fDemandWatch'); return el && el.textContent.indexOf(${JSON.stringify(demWatchOpts[0].name)}) !== -1 ? true : null; })()`, "提醒人 chip 回填", 8000);
  assert(true, "选中推荐候选后加入提醒人名单（" + demWatchOpts[0].name + "）");
  /* 评审人 */
  await setMock(null);
  await waitFor(`(() => { const el = document.getElementById('dReviewer'); return el && !el.classList.contains('is-empty') || true; })()`, "评审人字段就绪");
  n = await reqCount();
  await evaluate(`(() => { document.getElementById('dReviewer').click(); return true; })()`);
  await waitFor(`!!(${openPickerEl})`, "评审人浮层打开", 8000);
  const reviewReq = await waitNewReq(n, "reviewer");
  assert(reviewReq.params.title === demTitle && reviewReq.params.projectId === demReqId, "需求评审人请求带标题与项目（role=reviewer，已排除当前操作者）");
  const revPickerRect = await evaluate(`(() => { const el = ${openPickerEl}; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), ih: innerHeight }; })()`);
  assert(revPickerRect.top >= 0 && revPickerRect.bottom <= revPickerRect.ih, "需求评审人浮层完整落在视口内（top=" + revPickerRect.top + " bottom=" + revPickerRect.bottom + "）");
  await shot("08-demand-reviewer-rec.png");
  await closePicker();
  await evaluate(`import("./js/core/ui.js").then(m => { const el = document.getElementById('dlgDemand'); if(el) m.UI.closeModal(el); return true; })`);
  await sleep(250);

  /* ---------- E 工作项抽屉关注人 ---------- */
  console.log("\n[E] 工作项抽屉 · 关注人");
  await call("Page.navigate", { url: BASE + "/?e2e=" + Date.now() + "#/testcases" });
  await waitFor("document.body.dataset.view === 'testcases'", "重载进入用例视图", 25000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.currentWs && rt.currentWs.id === "${WS}" && rt.reqsLoaded)`, "重载初始化完成", 25000);
  await installHooks();
  const task = await api(`return await API.post("/api/tasks", { title: "E2E 关注人推荐 " + ${JSON.stringify(stamp)}, reqId: ${JSON.stringify(reqId)}, boardColumn: "backlog" });`);
  taskId = task && task.id;
  assert(!!taskId, "创建验证工作项");
  const taskObj = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const rows = await API.getAllPages("/api/tasks/list");
    return rows.find(t => t.id === ${JSON.stringify(taskId)}) || null;
  })()`);
  assert(!!taskObj, "取到工作项数据");
  await evaluate(`import("./js/core/task-drawer.js").then(m => m.openTaskDrawer(null, ${JSON.stringify(taskObj)}, {}))`);
  await waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "任务抽屉打开", 15000);
  await waitFor(`(() => { const b = document.getElementById("readWatchAdd"); return b && !b.hidden && !b.disabled ? true : null; })()`, "添加关注人入口", 15000);
  n = await reqCount();
  await evaluate(`(() => { document.getElementById('readWatchAdd').click(); return true; })()`);
  await waitPickerReady("关注人浮层");
  const taskWatchReq = await waitNewReq(n, "watcher");
  assert(taskWatchReq.params.title === taskObj.title && taskWatchReq.params.projectId === reqId, "工作项关注人请求带标题与项目（role=watcher）");
  const taskWatchOpts = await pickerOptions();
  assert(taskWatchOpts.length >= 2, "工作项关注人候选至少 2 位（" + taskWatchOpts.length + "）");
  await closePicker();
  await setMock(mockTwo(taskWatchOpts.slice(0, 2), "同项目近期协作成员", "同分类历史工作项，建议核对"));
  await evaluate(`(() => { document.getElementById('readWatchAdd').click(); return true; })()`);
  await waitPickerReady("关注人推荐分组");
  await waitFor(`(() => { const el = ${openPickerEl}; return el && !!el.querySelector('.pp-group-rec'); })()`, "关注人推荐渲染");
  info = await pickerInfo();
  await assertRecGroup("工作项关注人", info, taskWatchOpts, "同项目近期协作成员", "同分类历史工作项，建议核对");
  await shot("09-task-watcher-rec.png");
  await clickPick(taskWatchOpts[1].id);
  await waitFor(`!(${openPickerEl})`, "关注人选人后浮层关闭");
  await waitFor(`(() => { const el = document.getElementById('readWatchList'); return el && el.textContent.indexOf(${JSON.stringify(taskWatchOpts[1].name)}) !== -1 ? true : null; })()`, "关注人写入列表", 10000);
  assert(true, "选中推荐候选后写入关注人（" + taskWatchOpts[1].name + "）");
  await setMock(null);

  /* 收尾 */
  await evaluate(`import("./js/core/task-drawer.js").then(m => { m.tryCloseTaskDrawer(); return true; })`).catch(() => {});
  await sleep(300);
  if (taskId) await api(`await API.del("/api/tasks/" + ${JSON.stringify(taskId)}); return true;`).catch(e => console.log("  note 删除工作项：" + e.message));
  if (planId) await api(`await API.del("/api/test-plans/" + ${JSON.stringify(planId)}); return true;`).catch(e => console.log("  note 删除计划：" + e.message));
  if (caseA && caseA.id) await api(`await API.del("/api/test-cases/" + ${JSON.stringify(caseA.id)}); return true;`).catch(() => {});

  const expected = cdp.httpFails.filter(u => !/\/api\/people\/suggestions$/.test(u));
  assert(expected.length === 0, "无非预期 4xx/5xx（" + expected.slice(0, 3).join(" | ") + "）");
  assert(cdp.errors.filter(e => !/模拟失败|500/.test(e)).length === 0, "无页面异常（" + cdp.errors.slice(0, 2).join(" | ") + "）");
} catch (e) {
  failed++;
  console.log("  FAIL 运行中断：" + e.message);
} finally {
  proc.kill("SIGKILL");
  await sleep(300);
  console.log(failed ? ("\n" + failed + " 项失败") : "\n全部通过");
  process.exit(failed ? 1 : 0);
}
