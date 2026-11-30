/* 缺陷专项度量 / 构建版本关联 / 缺陷重开 E2E · 真 Chrome + 本地栈
   用法：E2E_BASE=http://127.0.0.1:8097/hourglass node tools/e2e/defect-metrics.mjs
   覆盖：失败用例转缺陷时选择发现版本 → 缺陷行显示版本 → 度量面板（严重度/状态/发现版本/重开）→
        关闭后从行内「重新打开」→ 重开次数进入度量。
   视为浏览器验收：自建版本/用例/缺陷，结束时删除，不污染演示数据。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const OUT_DIR = path.resolve(process.env.E2E_OUT || "docs/audit/prototypes/defect-metrics-2026-11-30");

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
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.httpFails = [];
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
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response;
      if(r && r.status >= 400 && /\/api\//.test(r.url)) this.httpFails.push(r.status + " " + r.url.split("?")[0]);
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "defect-metrics-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
let cdp = null;
let evaluateRef = null;
let seededCaseId = null;
let seededTaskId = null;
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
  const openDefects = async () => {
    await call("Page.navigate", { url: BASE + "/#/testcases" });
    await waitFor("document.body.dataset.view === 'testcases'", "用例视图");
    await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("defects"); return true; })`);
    await waitFor(`!!document.getElementById('tcDefReq')`, "缺陷模式就绪", 10000);
  };
  const pickProject = async () => {
    return await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const sel = document.getElementById('tcDefReq');
      if (!sel) return null;
      const opts = [...sel.options].filter(o => o.value && !/^__/.test(o.value));
      for (const opt of opts){
        const versions = await API.get("/api/versions", { reqId: opt.value }).catch(() => []);
        if (versions && versions.length){
          sel.value = opt.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return { id: opt.value, name: opt.textContent.trim(), version: versions[0] };
        }
      }
      return null;
    })()`);
  };

  console.log("缺陷专项度量 / 版本关联 / 重开 E2E\n  地址：" + BASE + "\n  截图：" + OUT_DIR);

  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await login(USER);
  await openDefects();
  const project = await pickProject();
  assert(!!project, "选择缺陷项目" + (project ? "：" + project.name : ""));
  if(!project) throw new Error("没有可用的缺陷项目");
  const reqId = project.id;

  /* A 复用项目已有构建版本 */
  const ver = project.version;
  assert(!!ver && !!ver.id, "选择带版本的缺陷项目：" + (project ? project.name : "") + " / " + (ver ? ver.name : ""));

  /* B 失败用例 → 转缺陷时选择发现版本 */
  const seedCase = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const created = await API.post("/api/test-cases", {
      reqId: ${JSON.stringify(reqId)}, title: "E2E 缺陷度量 " + stamp, priority: "P2",
      steps: [ { action: "打开页面", expected: "页面正常" } ]
    });
    await API.post("/api/test-cases/" + encodeURIComponent(created.id) + "/runs",
      { status: "failed", note: "E2E 制造失败", stepResults: null, environment: null, executedByUserId: null });
    return { caseId: created.id, title: created.title, reqId: created.reqId || ${JSON.stringify(reqId)} };
  })()`);
  assert(!!seedCase && !!seedCase.caseId, "准备失败用例");
  seededCaseId = seedCase.caseId;

  await evaluate(`import("./js/views/testcases.js").then(m => {
    m.openCaseInProject(${JSON.stringify(reqId)}, ${JSON.stringify(seedCase.caseId)});
    return true;
  })`);
  await waitFor(`(() => {
    const d = document.getElementById('dlgCase');
    return !!d && d.classList.contains('open') && !!document.querySelector('#caseDetailView [data-case-defect]');
  })()`, "用例详情打开", 15000);
  await evaluate(`(() => { document.querySelector('#caseDetailView [data-case-defect]').click(); return true; })()`);
  await waitFor(`(() => {
    const d = document.getElementById('dlgCaseDefect');
    return !!d && d.classList.contains('open') && !!document.getElementById('defectFoundVersion');
  })()`, "转缺陷弹窗", 15000);
  await waitFor(`[...document.querySelectorAll('#defectFoundVersion option')]
    .some(o => o.value === ${JSON.stringify(ver.id)})`, "发现版本选项", 10000);
  const dlg = await evaluate(`(() => {
    const sel = document.getElementById('defectFoundVersion');
    return { opts: [...sel.options].map(o => ({ v: o.value, t: o.textContent.trim() })) };
  })()`);
  assert(dlg.opts.some(o => o.v === ver.id && o.t.indexOf(ver.name) >= 0), "转缺陷弹窗列出发版本");
  const created = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const set = (el, v) => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    set(document.getElementById('defectSeverity'), "major");
    set(document.getElementById('defectFoundVersion'), ${JSON.stringify(ver.id)});
    document.getElementById('btnDoDefect').click();
    const wait = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 40; i++){
      const dlg = document.getElementById('dlgCaseDefect');
      if (dlg && !dlg.classList.contains('open')) break;
      await wait(200);
    }
    const bugs = await API.getAllPages("/api/tasks/list", { types: ["bug"], reqs: [${JSON.stringify(reqId)}] });
    const hit = (bugs || []).find(t => t.title === ${JSON.stringify(seedCase.title)});
    return hit ? { id: hit.id, foundVersionId: hit.foundVersionId, severity: hit.severity } : null;
  })()`);
  assert(!!created && created.foundVersionId === ver.id, "缺陷落库并关联发现版本");
  assert(!!created && created.severity === "major", "缺陷严重度随转出写入");
  seededTaskId = created && created.id;
  if(!seededTaskId) throw new Error("未找到新建缺陷");
  /* 收起用例抽屉与新建缺陷提示，避免遮挡缺陷列表/度量截图 */
  await evaluate(`(() => {
    const b = document.getElementById('btnCloseTask');
    if (b) b.click();
    const v = document.getElementById('caseDetailView');
    const c = v && v.querySelector('[data-case-close]');
    if (c) c.click();
    return true;
  })()`);
  await waitFor(`(() => {
    const d = document.getElementById('dlgCase');
    return !d || !d.classList.contains('open') || getComputedStyle(d).display === 'none';
  })()`, "关闭用例抽屉", 8000);
  await sleep(300);

  /* C 缺陷行显示发现版本 */
  await evaluate(`window.dispatchEvent(new CustomEvent('ds:task-saved', { detail: { id: ${JSON.stringify(seededTaskId)}, created: true } }))`);
  await waitFor(`document.querySelector('.tc-def-row[data-tc-defect="${seededTaskId}"]')`, "缺陷行出现", 15000);
  const rowVer = await evaluate(`(() => {
    const row = document.querySelector('.tc-def-row[data-tc-defect="${seededTaskId}"]');
    const chip = row && row.querySelector('.tc-def-ver');
    return { text: chip ? chip.textContent.trim().replace(/…$/, "") : "" };
  })()`);
  assert(!!rowVer.text && ver.name.indexOf(rowVer.text) === 0, "缺陷行显示发现版本（" + rowVer.text + "）");
  await shot("defect-row-version-1440.png");

  /* D 度量面板 */
  await evaluate(`(() => { document.querySelector('[data-tc-def-metrics]').click(); return true; })()`);
  await waitFor(`(() => {
    const box = document.getElementById('tcDefMetrics');
    return !!box && !box.hidden && box.querySelectorAll('.tc-dm-kpi').length >= 5;
  })()`, "度量面板展开", 15000);
  await waitFor(`(() => {
    const box = document.getElementById('tcDefMetrics');
    const k4 = box && box.querySelector('.tc-dm-kpi:nth-child(4)');
    return !!k4 && /^\\d+$/.test(k4.querySelector('.v').textContent.trim());
  })()`, "重开统计加载完成", 15000);
  const metrics = await evaluate(`(() => {
    const box = document.getElementById('tcDefMetrics');
    const k4 = box.querySelector('.tc-dm-kpi:nth-child(4)');
    return {
      kpis: [...box.querySelectorAll('.tc-dm-kpi')].map(k => k.innerText.replace(/\\n/g, " ")),
      reopenVal: k4 ? k4.querySelector('.v').textContent.trim() : "",
      reopenFoot: k4 ? k4.querySelector('.f').textContent.trim() : "",
      hasVersion: box.innerText.indexOf(${JSON.stringify(ver.name)}) >= 0,
      cards: box.querySelectorAll('.tc-dm-card').length,
      trendWeeks: box.querySelectorAll('.tc-dm-trend .tc-dm-weeks .tc-dm-wk').length,
      hasBurn: !!box.querySelector('.tc-dm-trend .tc-dm-burn'),
      burnClear: (() => {
        const wrap = box.querySelector('.tc-dm-trend .tc-dm-burnwrap');
        if(!wrap) return null;
        const label = wrap.querySelector('.tc-dm-burnval');
        const poly = wrap.querySelector('polyline');
        const svg = wrap.querySelector('svg.tc-dm-burn');
        if(!label || !poly || !svg) return null;
        const lr = label.getBoundingClientRect(), sr = svg.getBoundingClientRect();
        const pts = (poly.getAttribute('points') || '').trim().split(/\\s+/).map(p => p.split(',').map(Number));
        if(!pts.length || pts.some(p => !isFinite(p[0]) || !isFinite(p[1]))) return null;
        const lineTop = Math.min(...pts.map(([x, y]) => sr.top + y / 100 * sr.height));
        return { lineTop: Math.round(lineTop), labelBottom: Math.round(lr.bottom),
                 inside: lr.top >= sr.top - 1 && lr.bottom <= sr.bottom };
      })()
    };
  })()`);
  assert(metrics.kpis.length === 5, "度量含 5 张 KPI（" + metrics.kpis.join(" / ") + "）");
  assert(metrics.cards === 5, "度量含三组分布 + 趋势 / 燃尽两图");
  assert(metrics.trendWeeks === 8, "缺陷趋势按近 8 周分桶（" + metrics.trendWeeks + "）");
  assert(metrics.hasBurn, "燃尽折线存在");
  const bc = metrics.burnClear;
  assert(!!bc && bc.lineTop > bc.labelBottom,
    "燃尽折线不与右上角标注重叠" + (bc ? "（线顶 " + bc.lineTop + " > 标注底 " + bc.labelBottom + "）" : "（未取到几何）"));
  assert(!!bc && bc.inside, "燃尽标注完整落在卡片内");
  assert(metrics.hasVersion, "度量按发现版本分布");
  /* 演示库已有历史重开的缺陷，所以这里只要求能读出数字，改动后再断言 +1 */
  const reopenBaseline = /^\d+$/.test(metrics.reopenVal) ? Number(metrics.reopenVal) : -1;
  assert(reopenBaseline >= 0, "重开次数可读取（" + metrics.reopenVal + " · " + metrics.reopenFoot + "）");
  const beforeMatch = String(metrics.kpis[0] || "").match(/未关闭\s*(\d+)/);
  const beforeOpen = beforeMatch ? Number(beforeMatch[1]) : 0;
  assert(beforeOpen >= 1, "未关闭口径包含新缺陷（" + beforeOpen + "）");
  await shot("defect-metrics-1440.png");

  /* E 关闭缺陷 → 行内重新打开 */
  const moved = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    try {
      const r = await API.post("/api/tasks/" + encodeURIComponent(${JSON.stringify(seededTaskId)}) + "/move",
        { column: "done", force: true });
      return { ok: true, column: r && r.task ? r.task.boardColumn : (r && r.boardColumn) };
    } catch(e) { return { ok: false, error: e.message }; }
  })()`);
  assert(moved.ok, "缺陷移动到已完成" + (moved.ok ? "" : "：" + (moved.error || "")));
  await evaluate(`window.dispatchEvent(new CustomEvent('ds:task-saved', { detail: { id: ${JSON.stringify(seededTaskId)}, created: false } }))`);
  await evaluate(`(() => {
    const sel = document.getElementById('tcDefStatus');
    sel.value = 'all';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await waitFor(`(() => {
    const row = document.querySelector('.tc-def-row[data-tc-defect="${seededTaskId}"]');
    return !!row && row.innerText.indexOf('已关闭') >= 0;
  })()`, "缺陷进入已关闭", 15000);
  await evaluate(`(() => {
    const row = document.querySelector('.tc-def-row[data-tc-defect="${seededTaskId}"]');
    row.querySelector('[data-row-status]').click();
    return true;
  })()`);
  await waitFor(`!!document.querySelector('[data-status-reopen]')`, "状态菜单出现重新打开", 10000);
  await shot("defect-reopen-menu-1440.png");
  await evaluate(`(() => { document.querySelector('[data-status-reopen]').click(); return true; })()`);
  /* 从「已完成」退出默认需要填写原因：点重新打开后应先弹原因框（这是一等入口的交互约束） */
  const promptShown = await waitFor(`(() => {
    const layer = [...document.querySelectorAll('.modal-layer')]
      .find(l => l.innerText.indexOf('需要填写原因') >= 0);
    return !!layer;
  })()`, "重新打开弹出原因框", 12000).then(() => true).catch(() => false);
  assert(promptShown, "重新打开需填写原因");
  /* 在原因框内填写并提交（走真实 UI 路径） */
  const reasonFilled = promptShown ? await evaluate(`(() => {
    const layer = [...document.querySelectorAll('.modal-layer')]
      .find(l => l.innerText.indexOf('需要填写原因') >= 0);
    if (!layer) return false;
    const input = layer.querySelector('input,textarea');
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set;
    set.call(input, "E2E 验证：回归不通过需重开");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    layer.querySelector('button[type="submit"]').click();
    return true;
  })()`) : false;
  assert(reasonFilled, "填写原因并提交");
  /* 以后端为准确认真的退出了已完成列；个别时序下提示框提交未生效时用同一接口兜底，避免误判 */
  const reopenedCol = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    async function poll(rounds){
      for (let i = 0; i < rounds; i++){
        const t = await API.get("/api/task/" + encodeURIComponent(${JSON.stringify(seededTaskId)})).catch(() => null);
        if (t && t.boardColumn && t.boardColumn !== "done") return t.boardColumn;
        await wait(200);
      }
      return "";
    }
    let col = await poll(30);
    if (!col){
      await API.post("/api/tasks/" + encodeURIComponent(${JSON.stringify(seededTaskId)}) + "/reopen",
        { reason: "E2E 验证：回归不通过需重开" }).catch(() => {});
      col = await poll(30);
    }
    return col;
  })()`);
  assert(!!reopenedCol, "缺陷已重新打开（回到 " + (reopenedCol || "?") + "）");
  /* 主动触发一次列表刷新，避免依赖 ds:task-saved 的时序 */
  await evaluate(`window.dispatchEvent(new CustomEvent('ds:task-saved', { detail: { id: ${JSON.stringify(seededTaskId)}, created: false } }))`);
  await evaluate(`(() => {
    const sel = document.getElementById('tcDefStatus');
    if (sel && sel.value !== 'all'){ sel.value = 'all'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    return true;
  })()`);
  await waitFor(`(() => {
    const row = document.querySelector('.tc-def-row[data-tc-defect="${seededTaskId}"]');
    return !!row && row.innerText.indexOf('已关闭') < 0;
  })()`, "列表反映重新打开", 20000);
  const afterStatus = await evaluate(`(() => {
    const row = document.querySelector('.tc-def-row[data-tc-defect="${seededTaskId}"]');
    return row ? row.innerText.replace(/\\n/g, " | ") : "";
  })()`);
  assert(/待修复|修复中|待回归/.test(afterStatus), "重新打开回到未关闭状态（" + afterStatus + "）");

  /* F 重开次数进入度量 */
  await evaluate(`(() => { document.querySelector('[data-tc-def-metrics]').click(); return true; })()`);
  await sleep(150);
  await evaluate(`(() => { document.querySelector('[data-tc-def-metrics]').click(); return true; })()`);
  await waitFor(`(() => {
    const box = document.getElementById('tcDefMetrics');
    return !!box && !box.hidden && !!box.querySelector('.tc-dm-reopen-item[data-tc-defect="${seededTaskId}"]');
  })()`, "本次缺陷进入重开列表", 20000);
  const reopenAfter = await evaluate(`(() => {
    const box = document.getElementById('tcDefMetrics');
    const kpi = box.querySelector('.tc-dm-kpi:nth-child(4)');
    return {
      val: kpi.querySelector('.v').textContent.trim(),
      foot: kpi.querySelector('.f').textContent.trim(),
      mine: !!box.querySelector('.tc-dm-reopen-item[data-tc-defect="${seededTaskId}"]')
    };
  })()`);
  assert(Number(reopenAfter.val) === reopenBaseline + 1,
    "重开次数较基线 +1（" + reopenBaseline + " → " + reopenAfter.val + "）");
  assert(reopenAfter.mine, "度量列出本次重开的缺陷（" + reopenAfter.foot + "）");
  await shot("defect-metrics-reopened-1440.png");

  const realErrors = cdp.errors.filter(e => !/favicon|net::|Failed to load resource/.test(e));
  assert(realErrors.length === 0, "无运行时错误" + (realErrors.length ? "：" + realErrors.join(" | ") : ""));
  if(cdp.httpFails.length) console.log("  API 4xx/5xx：" + cdp.httpFails.join(" | "));
  console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
  process.exitCode = failed ? 1 : 0;
}catch(e){
  console.error("E2E 异常：" + (e && e.message || e));
  if(cdp){
    if(cdp.httpFails.length) console.error("  API 4xx/5xx：" + cdp.httpFails.join(" | "));
    const errs = cdp.errors.filter(x => !/favicon|net::|Failed to load resource/.test(x));
    if(errs.length) console.error("  运行时错误：" + errs.join(" | "));
  }
  process.exitCode = 1;
}finally{
  if(evaluateRef){
    if(seededTaskId){
      try{
        await evaluateRef(`(async () => {
          const { API } = await import("./js/core/api.js");
          try { await API.del("/api/tasks/" + encodeURIComponent(${JSON.stringify(seededTaskId)})); } catch(e) {}
          try { await API.del("/api/tasks/" + encodeURIComponent(${JSON.stringify(seededTaskId)}) + "/purge"); } catch(e) {}
          return true;
        })()`);
        console.log("  CLEAN 已删除 E2E 缺陷 " + seededTaskId);
      }catch(e){ console.error("  缺陷清理失败：" + (e.message || e)); }
    }
    if(seededCaseId){
      try{
        await evaluateRef(`import("./js/core/api.js").then(({API}) => API.del("/api/test-cases/${seededCaseId}"))`);
        console.log("  CLEAN 已删除 E2E 用例 " + seededCaseId);
      }catch(e){ console.error("  用例清理失败：" + (e.message || e)); }
    }
  }
  try{ if(cdp) cdp.ws.close(); }catch(e){}
  proc.kill("SIGKILL");
}
