/* 用例评审（可选启用）+ 用例有效性 E2E · 真 Chrome + 本地栈
   用法：E2E_BASE=http://127.0.0.1:8097/hourglass node tools/e2e/case-review.mjs
   覆盖：项目开关评审 → 新建用例为草稿 → 列表/抽屉展示 → 提交评审 → 待评审筛选 → 行内「通过 / 驳回」
        → 批量通过评审（pending 生效、其余跳过报原因）→ 通过 / 驳回（必填原因）
        → 编辑后回到草稿 → 测试报告「用例有效性」卡 → 关闭评审后新建用例不再带评审状态。
   视为浏览器验收：自建用例，结束时删除、关闭评审并还原历史评审状态，不污染演示数据。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const OUT_DIR = path.resolve(process.env.E2E_OUT || "docs/audit/prototypes/case-review-2026-11-30");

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
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.httpFails = []; this.netFails = []; this.reqUrls = new Map();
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
    }else if(msg.method === "Network.requestWillBeSent"){
      this.reqUrls.set(msg.params.requestId, msg.params.request && msg.params.request.url || "");
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response;
      if(r && r.status >= 400 && /\/api\//.test(r.url)) this.httpFails.push(r.status + " " + r.url.split("?")[0]);
    }else if(msg.method === "Network.loadingFailed"){
      const p = msg.params;
      const url = this.reqUrls.get(p.requestId) || "";
      if(/\/api\//.test(url) && p.errorText && p.errorText !== "net::ERR_ABORTED") this.netFails.push(p.errorText + " " + url.split("?")[0]);
      this.reqUrls.delete(p.requestId);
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
const port = 9247;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "case-review-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
let evaluateRef = null;
const seeded = [];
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
  const cdp = new Cdp(ws);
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
    await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("cases"); return true; })`);
    await waitFor("!!document.getElementById('tcReq')", "用例模式就绪", 10000);
  };
  const setProject = async reqId => {
    await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcProject(${JSON.stringify(reqId)}); return true; })`);
    await sleep(500);
  };
  const api = (fnBody) => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return (async () => { ${fnBody} })();
  })()`);

  console.log("用例评审 + 用例有效性 E2E\n  地址：" + BASE + "\n  截图：" + OUT_DIR);
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await login(USER);
  await openCases();

  /* 选第一个能管理的项目 */
  const project = await evaluate(`(async () => {
    const sel = document.getElementById('tcReq');
    const opt = [...sel.options].find(o => o.value && !/^__/.test(o.value));
    return opt ? { id: opt.value, name: opt.textContent.trim() } : null;
  })()`);
  assert(!!project, "选择用例项目" + (project ? "：" + project.name : ""));
  if(!project) throw new Error("没有可用的用例项目");
  const reqId = project.id;

  /* 基线：先确保未启用，避免上一轮残留 */
  await api(`await API.put("/api/projects/" + ${JSON.stringify(reqId)} + "/case-review?enabled=false"); return true;`);
  const st0 = await api(`return await API.get("/api/projects/" + ${JSON.stringify(reqId)} + "/case-review");`);
  assert(st0 && st0.enabled === false, "初始评审未启用");
  assert(st0 && st0.canManage === true, "当前账号可管理评审（admin）");

  /* A 开启评审 → 新建用例默认草稿 */
  const stOn = await api(`return await API.put("/api/projects/" + ${JSON.stringify(reqId)} + "/case-review?enabled=true");`);
  assert(stOn && stOn.enabled === true, "开启项目用例评审");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const caseA = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 评审通过 " + ${JSON.stringify(stamp)}, priority: "P2", steps: [{ action: "操作一", expected: "结果一" }] });`);
  const caseB = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 评审驳回 " + ${JSON.stringify(stamp)}, priority: "P2", steps: [{ action: "操作二", expected: "结果二" }] });`);
  seeded.push(caseA.id, caseB.id);
  assert(caseA.reviewStatus === "draft", "启用后新建用例为草稿（A）");
  assert(caseB.reviewStatus === "draft", "启用后新建用例为草稿（B）");

  /* B 列表与工具栏：待评审开关 + 计数 + 行内草稿标签 */
  await setProject(reqId);
  await waitFor(`!!document.getElementById('tcReviewCtl') && !document.getElementById('tcReviewCtl').hidden`, "评审工具栏可见", 10000);
  const ctl = await evaluate(`(() => {
    const box = document.getElementById('tcReviewCtl');
    return { toggle: !!box.querySelector('[data-tc-review-filter]'), enableBtn: !!box.querySelector('[data-tc-review-enable]'), count: (box.querySelector('.n') || {}).textContent || '' };
  })()`);
  assert(ctl.toggle, "工具栏出现「待评审」筛选");
  assert(!ctl.enableBtn, "已启用时不再显示「启用评审」");
  const chipA = await waitFor(`document.querySelector('[data-tc-open="${caseA.id}"] .tc-rev-chip') ? document.querySelector('[data-tc-open="${caseA.id}"] .tc-rev-chip').textContent.trim() : ""`, "行内评审标签", 12000).catch(() => "");
  assert(chipA === "待提交评审", "列表行显示「待提交评审」（实际：" + chipA + "）");
  await shot("01-review-enabled-list.png");

  /* C 打开抽屉 → 提交评审 */
  await evaluate(`import("./js/views/testcases.js").then(m => { m.openCaseInProject(${JSON.stringify(reqId)}, ${JSON.stringify(caseA.id)}); return true; })`);
  await waitFor(`(() => {
    const d = document.getElementById('dlgCase'), v = document.getElementById('caseDetailView');
    return !!d && d.classList.contains('open') && !!v && !v.hidden && !!v.querySelector('[data-case-review="submit"]');
  })()`, "抽屉提交评审按钮", 15000);
  await evaluate(`(() => { document.querySelector('#caseDetailView [data-case-review="submit"]').click(); return true; })()`);
  const chipPending = await waitFor(`(() => {
    const c = document.querySelector('#caseDetailView .case-detail-titleline .tc-rev-chip');
    return c && c.textContent.trim() === "评审中" ? "评审中" : "";
  })()`, "提交后评审中标签", 10000).catch(() => "");
  assert(chipPending === "评审中", "提交评审后状态为「评审中」（实际：" + chipPending + "）");
  const cnt1 = await waitFor(`(() => {
    const n = document.querySelector('#tcReviewCtl .n');
    return n && !n.hidden && Number(n.textContent) > 0 ? n.textContent.trim() : "";
  })()`, "待评审计数刷新", 10000).catch(() => "");
  assert(Number(cnt1) >= 1, "提交后待评审计数增加（" + cnt1 + "）");
  const decideBtns = await waitFor(`(() => {
    const v = document.getElementById('caseDetailView');
    return v.querySelector('[data-case-review="approve"]') && v.querySelector('[data-case-review="reject"]')
      ? { approve: true, reject: true } : null;
  })()`, "通过 / 驳回按钮", 8000).catch(() => null);
  assert(!!(decideBtns && decideBtns.approve && decideBtns.reject), "评审中且有管理权时出现「通过评审 / 驳回」");
  await shot("02-review-pending-drawer.png");

  /* 提交 B 评审（API），保留给驳回用例 */
  const bSubmitted = await api(`return await API.post("/api/test-cases/" + ${JSON.stringify(caseB.id)} + "/review-submit", {});`);
  assert(bSubmitted && bSubmitted.reviewStatus === "pending", "B 提交评审成功");

  /* D 只看待评审筛选 */
  await evaluate(`(() => { const b = document.querySelector('#tcReviewCtl [data-tc-review-filter]'); if(b) b.click(); return true; })()`);
  await sleep(600);
  const filterOn = await evaluate(`(() => { const b = document.querySelector('#tcReviewCtl [data-tc-review-filter]'); return b ? b.getAttribute('aria-pressed') : null; })()`);
  assert(filterOn === "true", "「待评审」筛选已激活");
  const filtered = await evaluate(`(() => ({ a: !!document.querySelector('[data-tc-open="${caseA.id}"]'), b: !!document.querySelector('[data-tc-open="${caseB.id}"]') }))()`);
  assert(filtered.a && filtered.b, "待评审筛选下两条评审中用例都在");
  await shot("03-review-pending-filter.png");

  /* D2 行内「通过 / 驳回」：队列里直接操作，不开抽屉。先关掉 C 步留下的详情抽屉再断言 */
  await evaluate(`(() => { const b = document.querySelector('#dlgCase [data-case-close]'); if(b) b.click(); return true; })()`);
  await waitFor(`!document.getElementById('dlgCase').classList.contains('open')`, "关闭 C 步详情抽屉", 8000);
  const rowBtns = await evaluate(`(() => {
    const row = document.querySelector('[data-tc-open="${caseA.id}"]');
    if(!row) return null;
    return { approve: !!row.querySelector('[data-tc-review="approve"]'), reject: !!row.querySelector('[data-tc-review="reject"]') };
  })()`);
  assert(!!(rowBtns && rowBtns.approve && rowBtns.reject), "待评审行内出现「通过 / 驳回」按钮");
  await evaluate(`(() => { document.querySelector('[data-tc-open="${caseB.id}"] [data-tc-review="reject"]').click(); return true; })()`);
  const promptTitle = await waitFor(`(() => {
    const hs = [...document.querySelectorAll('.modal-layer h2')].map(h => h.textContent.trim());
    return hs.indexOf("驳回用例评审") >= 0 ? "驳回用例评审" : "";
  })()`, "行内驳回弹出原因框", 8000).catch(() => "");
  assert(promptTitle === "驳回用例评审", "行内「驳回」复用必填原因弹框（实际：" + promptTitle + "）");
  await evaluate(`(() => { const c = [...document.querySelectorAll('.modal-layer [data-prompt-cancel]')].pop(); if(c) c.click(); return true; })()`);
  await sleep(300);
  assert(await evaluate(`!document.getElementById('dlgCase').classList.contains('open')`), "点击行内评审按钮不打开用例抽屉");
  await evaluate(`(() => { document.querySelector('[data-tc-open="${caseA.id}"] [data-tc-review="approve"]').click(); return true; })()`);
  const rowToast = await waitFor(`(() => {
    const t = [...document.querySelectorAll('#toastWrap .toast .tmsg')].map(x => x.textContent).join("|");
    return /已通过评审/.test(t) ? t : "";
  })()`, "行内通过 toast", 8000).catch(() => "");
  assert(/已通过评审/.test(rowToast), "行内「通过」toast 提示（实际：" + rowToast + "）");
  const rowGone = await waitFor(`!document.querySelector('[data-tc-open="${caseA.id}"]')`, "通过后该行离开待评审队列", 12000).catch(() => false);
  assert(!!rowGone, "通过后该行从待评审队列消失");
  /* 操作列是 hover 才显形的设计：截一张悬停待评审行、按钮可见的图作对照 */
  const hoverB = await evaluate(`(() => {
    const b = document.querySelector('[data-tc-open="${caseB.id}"] [data-tc-review="reject"]');
    if(!b) return null;
    const r = b.getBoundingClientRect();
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  })()`);
  if(hoverB){
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: hoverB.x, y: hoverB.y });
    await sleep(450);
  }
  await shot("06-row-review-actions.png");
  /* 恢复 A 为评审中，后续「抽屉通过 A」链路照常走 */
  const backPending = await api(`try {
    await API.put("/api/test-cases/" + ${JSON.stringify(caseA.id)}, { reqId: ${JSON.stringify(reqId)}, title: ${JSON.stringify(caseA.title)}, priority: "P2", steps: [{ action: "操作一", expected: "结果一" }] });
    const r = await API.post("/api/test-cases/" + ${JSON.stringify(caseA.id)} + "/review-submit", {});
    return r.reviewStatus;
  } catch (e) { return "err:" + e.message; }`);
  assert(backPending === "pending", "A 已恢复为评审中（实际：" + backPending + "）");

  await evaluate(`(() => { const b = document.querySelector('#tcReviewCtl [data-tc-review-filter]'); if(b) b.click(); return true; })()`);
  await sleep(400);

  /* D3 批量通过评审：pending 生效、非 pending 跳过并报原因 */
  const caseX = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 批量通过甲 " + ${JSON.stringify(stamp)}, priority: "P2", steps: [{ action: "操作四", expected: "结果四" }] });`);
  const caseY = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 批量通过乙 " + ${JSON.stringify(stamp)}, priority: "P2", steps: [{ action: "操作五", expected: "结果五" }] });`);
  const caseZ = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 批量跳过草稿 " + ${JSON.stringify(stamp)}, priority: "P2", steps: [{ action: "操作六", expected: "结果六" }] });`);
  seeded.push(caseX.id, caseY.id, caseZ.id);
  await api(`await API.post("/api/test-cases/" + ${JSON.stringify(caseX.id)} + "/review-submit", {});`);
  await api(`await API.post("/api/test-cases/" + ${JSON.stringify(caseY.id)} + "/review-submit", {});`);
  assert(caseZ.reviewStatus === "draft", "跳过样本 Z 保持草稿（不提交评审）");
  /* X/Y/Z 是 API 建的，列表还没加载过：重取一次再勾选 */
  await setProject(reqId);
  await waitFor(`!!document.querySelector('[data-tc-pick="${caseX.id}"]') && !!document.querySelector('[data-tc-pick="${caseY.id}"]') && !!document.querySelector('[data-tc-pick="${caseZ.id}"]')`, "三条样本行已加载", 15000);
  await evaluate(`(() => {
    ["${caseX.id}", "${caseY.id}", "${caseZ.id}"].forEach(id => {
      const box = document.querySelector('[data-tc-pick="' + id + '"]');
      if(box && !box.checked) box.click();
    });
    return true;
  })()`);
  const bulk = await waitFor(`(() => {
    const b = document.getElementById('btnTcBatchReview');
    if(!b || b.hidden || b.disabled) return null;
    return { label: b.textContent.trim() };
  })()`, "批量条出现「批量通过评审」", 10000).catch(() => null);
  assert(!!bulk && /批量通过评审/.test(bulk.label), "勾选后批量条出现「批量通过评审」（实际：" + (bulk && bulk.label) + "）");
  await shot("07-batch-review-bar.png");
  await evaluate(`(() => { document.getElementById('btnTcBatchReview').click(); return true; })()`);
  await waitFor(`(() => {
    const t = document.getElementById('dlgConfirmTitle');
    return t && t.textContent.trim() === "批量通过评审" ? t.textContent.trim() : "";
  })()`, "批量通过确认框", 8000);
  await evaluate(`(() => { document.getElementById('dlgConfirmOk').click(); return true; })()`);
  const batchToast = await waitFor(`(() => {
    const t = [...document.querySelectorAll('#toastWrap .toast .tmsg')].map(x => x.textContent).join("|");
    return /已通过评审 2 条/.test(t) && /跳过 1 条/.test(t) ? t : "";
  })()`, "批量通过 toast", 10000).catch(() => "");
  assert(/已通过评审 2 条/.test(batchToast) && /跳过 1 条/.test(batchToast),
    "批量结果 toast 报通过与跳过（实际：" + batchToast + "）");
  /* 批量通过后列表重拉是异步的：首拍可能还是旧标签，等到两次读数都到位再断言 */
  const chipsAfter = await waitFor(`(() => {
    const cx = document.querySelector('[data-tc-open="${caseX.id}"] .tc-rev-chip');
    const cz = document.querySelector('[data-tc-open="${caseZ.id}"] .tc-rev-chip');
    if(!cx || !cz) return null;
    const x = cx.textContent.trim(), z = cz.textContent.trim();
    return x === "评审通过" && z === "待提交评审" ? { x, z } : null;
  })()`, "批量后行内标签刷新", 12000).catch(() => null);
  assert(!!(chipsAfter && chipsAfter.x === "评审通过" && chipsAfter.z === "待提交评审"),
    "批量通过后 X 标签「评审通过」、草稿 Z 保持「待提交评审」（实际：" + JSON.stringify(chipsAfter) + "）");
  const stBatch = await api(`return await API.get("/api/projects/" + ${JSON.stringify(reqId)} + "/case-review");`);
  assert(stBatch && Number(stBatch.pendingCount) === 2, "待评审计数只剩 A、B（" + (stBatch && stBatch.pendingCount) + "）");

  /* E 通过 A（重新打开抽屉点通过） */
  await evaluate(`import("./js/views/testcases.js").then(m => { m.openCaseInProject(${JSON.stringify(reqId)}, ${JSON.stringify(caseA.id)}); return true; })`);
  await waitFor(`!!document.querySelector('#caseDetailView [data-case-review="approve"]')`, "抽屉通过按钮", 12000);
  await evaluate(`(() => { document.querySelector('#caseDetailView [data-case-review="approve"]').click(); return true; })()`);
  const chipApproved = await waitFor(`(() => {
    const c = document.querySelector('#caseDetailView .case-detail-titleline .tc-rev-chip');
    return c && c.textContent.trim() === "评审通过" ? "评审通过" : "";
  })()`, "通过后标签", 10000).catch(() => "");
  assert(chipApproved === "评审通过", "通过评审后状态为「评审通过」（实际：" + chipApproved + "）");

  /* F 驳回 B：无原因 400 → 有原因成功 */
  const noNote = await api(`try { await API.post("/api/test-cases/" + ${JSON.stringify(caseB.id)} + "/review-decision", { action: "reject", note: "" }); return { ok: true }; } catch (e) { return { ok: false, msg: e.message || String(e) }; }`);
  assert(noNote && noNote.ok === false && /驳回|原因/.test(noNote.msg || ""), "驳回不填原因被拒绝（" + (noNote && noNote.msg) + "）");
  const rejected = await api(`return await API.post("/api/test-cases/" + ${JSON.stringify(caseB.id)} + "/review-decision", { action: "reject", note: "步骤缺少预期结果，请补充" });`);
  assert(rejected && rejected.reviewStatus === "rejected", "B 驳回成功");
  assert(rejected && rejected.reviewNote === "步骤缺少预期结果，请补充", "驳回原因写回用例（" + (rejected && rejected.reviewNote) + "）");

  /* G 编辑已通过用例 → 退回草稿 */
  const edited = await api(`return await API.put("/api/test-cases/" + ${JSON.stringify(caseA.id)}, { reqId: ${JSON.stringify(reqId)}, title: ${JSON.stringify(caseA.title)} + "·改", priority: "P2", steps: [{ action: "操作一", expected: "结果一改" }] });`);
  assert(edited && edited.reviewStatus === "draft", "编辑后已通过用例退回草稿（实际：" + (edited && edited.reviewStatus) + "）");

  /* H 用例有效性接口与报告卡 */
  const eff = await api(`return await API.get("/api/test-cases/effectiveness", { reqId: ${JSON.stringify(reqId)} });`);
  assert(eff && Number(eff.total) > 0, "有效性接口返回用例总数（" + (eff && eff.total) + "）");
  assert(eff && eff.executed === (eff.passed + eff.failed + eff.blocked + eff.skipped), "执行数 = 通过+失败+阻塞+跳过");
  assert(eff && Number(eff.caseWithBug) <= eff.executed, "转缺陷用例数不超过已执行");
  /* 关闭用例抽屉，转到测试报告看「用例有效性」 */
  await evaluate(`(() => { const b = document.querySelector('#dlgCase [data-case-close]'); if(b) b.click(); return true; })()`);
  await waitFor(`!document.getElementById('dlgCase').classList.contains('open')`, "关闭用例抽屉", 8000);
  await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("report"); return true; })`);
  await waitFor(`!!document.querySelector('#repEffectiveness')`, "报告用例有效性卡", 15000);
  assert(await evaluate(`document.getElementById('tcReviewCtl').hidden === true`), "报告模式不显示评审控件");
  const effCards = await evaluate(`document.querySelectorAll('#repEffectiveness .rep-eff-card').length`);
  assert(effCards === 4, "报告「用例有效性」四张指标卡（实际：" + effCards + "）");
  await shot("04-report-effectiveness.png");

  /* I 回到用例列表，从评审设置菜单关闭（走真实 UI + 确认框） */
  await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("cases"); return true; })`);
  await setProject(reqId);
  await waitFor(`!!document.querySelector('#tcReviewCtl [data-tc-review-settings]')`, "评审设置入口", 12000);
  await evaluate(`(() => { window.confirm = () => true; document.querySelector('#tcReviewCtl [data-tc-review-settings]').click(); return true; })()`);
  await waitFor(`!!document.querySelector('[data-tc-review-disable]')`, "关闭评审菜单项", 8000);
  await evaluate(`(() => { document.querySelector('[data-tc-review-disable]').click(); return true; })()`);
  const ctlOff = await waitFor(`(() => {
    const box = document.getElementById('tcReviewCtl');
    if(box.hidden || !box.querySelector('[data-tc-review-enable]')) return null;
    return { hidden: box.hidden, enableBtn: true, toggle: !!box.querySelector('[data-tc-review-filter]') };
  })()`, "关闭后工具栏", 12000).catch(() => null);
  assert(!!ctlOff && ctlOff.enableBtn && !ctlOff.toggle, "设置菜单关闭后工具栏显示「启用评审」、隐藏待评审");
  const caseC = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 关闭评审后新建 " + ${JSON.stringify(stamp)}, priority: "P2", steps: [{ action: "操作三", expected: "结果三" }] });`);
  seeded.push(caseC.id);
  assert(caseC.reviewStatus === "none", "关闭评审后新建用例无评审状态（none）");
  await setProject(reqId);
  await shot("05-review-disabled-toolbar.png");

  /* J 数据一致性：再查一次状态，pending 归零 */
  const stEnd = await api(`return await API.get("/api/projects/" + ${JSON.stringify(reqId)} + "/case-review");`);
  assert(stEnd && stEnd.enabled === false && Number(stEnd.pendingCount) === 0, "关闭后待评审归零");

  /* 运行期统计 */
  if(cdp.errors.length){ failed++; console.log("  FAIL 运行期错误：" + cdp.errors.slice(0, 5).join(" | ")); }
  else pass("无运行期异常 / console.error");
  const apiFails = cdp.httpFails.filter(u => !/review-decision/.test(u));
  if(apiFails.length){ failed++; console.log("  FAIL 非预期 API 失败：" + apiFails.slice(0, 5).join(" | ")); }
  else pass("无非预期 API 4xx/5xx");
  if(cdp.netFails.length) console.log("  NOTE 网络层失败：" + [...new Set(cdp.netFails)].slice(0, 5).join(" | "));

  console.log("\n结果：" + (failed ? failed + " 项失败" : "全部通过") + " · 截图 " + OUT_DIR);
}catch(e){
  failed++;
  console.log("  ERROR " + (e && e.message || e));
  if(failed) console.log("\n结果：异常中断");
}finally{
  /* 清理：删除本轮用例（评审状态随删除消失） */
  try{
    if(evaluateRef){
      for(const id of seeded){
        await evaluateRef(`(async () => { const { API } = await import("./js/core/api.js"); try { await API.del("/api/test-cases/" + ${JSON.stringify(id)}); } catch (e) {} return true; })()`).catch(() => {});
      }
    }
  }catch(e){}
  try{ proc.kill("SIGKILL"); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
  process.exit(failed ? 1 : 0);
}
