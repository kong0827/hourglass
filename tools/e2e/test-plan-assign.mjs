/* 计划内用例分派 + 我的待执行用例 E2E · 真 Chrome + 本地栈
   用法：E2E_BASE=http://127.0.0.1:8097/hourglass node tools/e2e/test-plan-assign.mjs
   覆盖：计划详情行内分派 / 批量分派（人员浮层）→ 按执行人进度 → 我的待执行接口与工作台「待我执行」卡
        → 取消分派 → 已完成计划锁定 → 工作台用例行跳回计划。
   视为浏览器验收：自建计划与用例，结束时删除，不污染演示数据。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8097/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const OUT_DIR = path.resolve(process.env.E2E_OUT || "docs/audit/prototypes/test-plan-assign-2026-12-01");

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plan-assign-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else pass(msg); };

let planId = null, caseA = null, caseB = null;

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
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 25000);
  };
  const api = fn => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return (async () => { ${fn} })();
  })()`);
  const openPlans = async () => {
    await call("Page.navigate", { url: BASE + "/#/testcases" });
    await waitFor("document.body.dataset.view === 'testcases'", "用例视图");
  };

  console.log("计划内用例分派 + 我的待执行 E2E\n  地址：" + BASE + "\n  截图：" + OUT_DIR);
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await login();
  await openPlans();

  const me = await evaluate(`(async () => {
    const { rt } = await import("./js/core/state.js");
    return { id: rt.currentUser.id || rt.currentUser.userId, name: rt.currentUser.displayName };
  })()`);
  assert(!!(me && me.id), "当前登录用户：" + (me && me.name));
  await waitFor(`(() => { const s = document.getElementById('tcReq'); return !!s && [...s.options].some(o => o.value && !/^__/.test(o.value)); })()`, "项目下拉加载", 15000);

  const project = await evaluate(`(async () => {
    const sel = document.getElementById('tcReq');
    const opt = [...sel.options].find(o => o.value && !/^__/.test(o.value));
    return opt ? { id: opt.value, name: opt.textContent.trim() } : null;
  })()`);
  assert(!!project, "选择计划所属项目" + (project ? "：" + project.name : ""));
  if(!project) throw new Error("没有可用项目");
  const reqId = project.id;

  /* 准备：计划 + 两条用例 + 圈选；先记下「我的待执行」基线，避免其他计划分派干扰 */
  const myBase = await api(`const p = await API.get("/api/test-plans/my-cases?pendingOnly=false"); return p.total;`);
  const stamp = Date.now().toString().slice(-7);
  const plan = await api(`return await API.post("/api/test-plans", { reqId: ${JSON.stringify(reqId)}, name: "E2E 分派计划 " + ${JSON.stringify(stamp)} });`);
  planId = plan && plan.id;
  assert(!!planId, "创建测试计划");
  caseA = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 分派用例 A " + ${JSON.stringify(stamp)}, priority: "P1", steps: [{ action: "打开页面", expected: "正常展示" }] });`);
  caseB = await api(`return await API.post("/api/test-cases", { reqId: ${JSON.stringify(reqId)}, title: "E2E 分派用例 B " + ${JSON.stringify(stamp)}, priority: "P2", steps: [{ action: "提交表单", expected: "保存成功" }] });`);
  assert(!!(caseA && caseB), "创建两条用例");
  const added = await api(`return await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases", { caseIds: [${JSON.stringify(caseA.id)}, ${JSON.stringify(caseB.id)}] });`);
  assert(added === 2, "计划圈选 2 条用例（" + added + "）");
  await api(`return await API.put("/api/test-plans/" + ${JSON.stringify(planId)} + "/status?status=running");`);

  /* A 打开计划详情：行内分派入口 */
  await evaluate(`import("./js/views/testcases.js").then(m => { m.openPlanInProject(${JSON.stringify(reqId)}, ${JSON.stringify(planId)}); return true; })`);
  await waitFor(`!!document.querySelector('#tcPlans [data-plan-assign]')`, "计划详情分派入口", 15000);
  const chips = await evaluate(`(() => {
    const list = [...document.querySelectorAll('#tcPlans [data-plan-assign]')];
    return { n: list.length, text: list.map(b => b.textContent.trim()), stats: [...document.querySelectorAll('#tcPlans .plan-assigner')].map(s => s.textContent.trim()) };
  })()`);
  assert(chips.n === 2, "每条用例都有分派徽标（" + chips.n + "）");
  assert(chips.text.every(t => t.indexOf("未分配") === 0), "未分派时徽标显示「未分配」（" + chips.text.join(" / ") + "）");
  assert(chips.stats.some(s => s.indexOf("未分配") === 0), "进度条出现「未分配」分组");
  await shot("01-plan-assignee-empty.png");

  /* B 行内分派给本人 */
  const firstCaseId = await evaluate(`document.querySelector('#tcPlans [data-plan-assign]').dataset.planAssign`);
  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-assign]').click(); return true; })()`);
  await waitFor(`!!document.querySelector('.people-picker [data-pick="${me.id}"]')`, "人员浮层候选", 8000);
  await shot("02-plan-assign-picker.png");
  await evaluate(`(() => { document.querySelector('.people-picker [data-pick="${me.id}"]').click(); return true; })()`);
  const chipSelf = await waitFor(`(() => {
    const b = [...document.querySelectorAll('#tcPlans [data-plan-assign]')].find(x => x.dataset.planAssign === ${JSON.stringify(firstCaseId)});
    return b && b.textContent.trim() && b.textContent.trim().indexOf("未分配") !== 0 ? b.textContent.trim() : "";
  })()`, "分派后徽标显示执行人", 10000).catch(() => "");
  assert(!!chipSelf, "行内分派后徽标显示执行人（" + chipSelf + "）");

  const detail1 = await api(`return await API.get("/api/test-plans/" + ${JSON.stringify(planId)});`);
  const statSelf1 = (detail1.assigneeStats || []).find(s => s.assigneeUserId === me.id);
  assert(!!statSelf1 && statSelf1.total === 1, "分派进度按人聚合（" + (statSelf1 ? statSelf1.executed + "/" + statSelf1.total : "无") + "）");
  const my1 = await api(`return await API.get("/api/test-plans/my-cases");`);
  assert(my1 && my1.total === myBase + 1 && my1.items.some(it => it.caseId === firstCaseId), "我的待执行新增刚分派的用例（" + (my1 && my1.total) + "）");
  assert(my1 && my1.items[0].planName === plan.name, "待执行行带计划名（" + (my1 && my1.items[0].planName) + "）");
  await shot("03-plan-assignee-self.png");

  /* C 批量分派：勾选两条 → 分派选中 */
  await evaluate(`(() => { document.querySelectorAll('#tcPlans [data-pcase]').forEach(c => { if(!c.checked) c.click(); }); return true; })()`);
  await waitFor(`(() => { const b = document.querySelector('#tcPlans [data-plan-assign-sel]'); return b && !b.disabled; })()`, "分派选中按钮可用", 5000);
  await evaluate(`(() => { document.querySelector('#tcPlans [data-plan-assign-sel]').click(); return true; })()`);
  await waitFor(`!!document.querySelector('.people-picker [data-pick="${me.id}"]')`, "批量分派浮层", 8000);
  await evaluate(`(() => { document.querySelector('.people-picker [data-pick="${me.id}"]').click(); return true; })()`);
  await sleep(800);
  const detail2 = await api(`return await API.get("/api/test-plans/" + ${JSON.stringify(planId)});`);
  const statSelf2 = (detail2.assigneeStats || []).find(s => s.assigneeUserId === me.id);
  assert(!!statSelf2 && statSelf2.total === 2, "批量分派后本人 2 条（" + (statSelf2 && statSelf2.total) + "）");
  const my2 = await api(`return await API.get("/api/test-plans/my-cases?pendingOnly=false");`);
  assert(my2 && my2.total === myBase + 2, "批量后我的待执行 +2（" + (my2 && my2.total) + "）");
  await shot("04-plan-batch-assign.png");

  /* D 工作台「待我执行」卡：分派给我的用例分组与跳转 */
  await evaluate(`import("./js/views/testcases.js").then(m => { m.setTcMode("bench"); return true; })`);
  const bench = await waitFor(`(() => {
    const cards = [...document.querySelectorAll('#tcBench .tb-card')];
    const card = cards.find(c => c.querySelector('h3') && c.querySelector('h3').textContent.includes('待我执行'));
    if(!card) return null;
    const heads = [...card.querySelectorAll('.tb-phead')].map(h => h.textContent.trim());
    const rows = [...card.querySelectorAll('[data-bench-plan]')].map(b => ({ plan: b.dataset.benchPlan, text: b.textContent.trim() }));
    return { heads, rows };
  })()`, "工作台待我执行卡", 12000);
  assert(bench.heads.some(h => h.indexOf("分派给我的用例") === 0), "工作台出现「分派给我的用例」（" + bench.heads.join(" / ") + "）");
  assert(bench.rows.filter(r => r.plan === planId).length === 2, "卡片里两条用例都在（" + bench.rows.length + "）");  await shot("05-bench-my-cases.png");
  await evaluate(`(() => { const b = [...document.querySelectorAll('#tcBench [data-bench-plan]')].find(x => x.dataset.benchPlan === ${JSON.stringify(planId)}); if(b) b.click(); return true; })()`);
  const jumped = await waitFor(`(() => {
    const box = document.getElementById('tcPlans');
    const on = document.body.dataset.view === 'testcases' && box && box.textContent.indexOf(${JSON.stringify(plan.name)}) !== -1;
    return on ? true : null;
  })()`, "点用例行跳回计划详情", 12000).catch(() => false);
  assert(!!jumped, "工作台用例行跳回所属计划");

  /* E 取消分派 */
  await waitFor(`!!document.querySelector('#tcPlans [data-plan-assign]')`, "回到计划详情", 10000);
  await evaluate(`(() => {
    const b = [...document.querySelectorAll('#tcPlans [data-plan-assign]')].find(x => x.dataset.planAssign === ${JSON.stringify(firstCaseId)});
    if(b) b.click(); return true;
  })()`);
  await waitFor(`!!document.querySelector('.people-picker [data-pick=""]')`, "取消分派选项", 8000);
  await evaluate(`(() => { document.querySelector('.people-picker [data-pick=""]').click(); return true; })()`);
  await sleep(800);
  const my3 = await api(`return await API.get("/api/test-plans/my-cases?pendingOnly=false");`);
  assert(my3 && my3.total === myBase + 1, "取消一条后我的待执行 -1（" + (my3 && my3.total) + "）");
  await shot("06-plan-assignee-cleared.png");

  /* F 已完成计划锁定分派 */
  await api(`return await API.put("/api/test-plans/" + ${JSON.stringify(planId)} + "/status?status=done");`);
  const locked = await api(`try { await API.post("/api/test-plans/" + ${JSON.stringify(planId)} + "/cases/assign", { caseIds: [${JSON.stringify(caseB.id)}], assigneeUserId: ${JSON.stringify(me.id)} }); return { ok: true }; } catch (e) { return { ok: false, msg: e.message || String(e) }; }`);
  assert(locked && locked.ok === false && /已完成/.test(locked.msg || ""), "已完成计划拒绝再分派（" + (locked && locked.msg) + "）");
  await evaluate(`import("./js/views/testcases.js").then(m => { m.openPlanDetail(${JSON.stringify(planId)}); return true; })`);
  const roChip = await waitFor(`(() => {
    const box = document.getElementById('tcPlans');
    if(!box || box.textContent.indexOf(${JSON.stringify(plan.name)}) === -1) return null;
    return { editable: !!box.querySelector('[data-plan-assign]'), ro: box.querySelectorAll('.plan-assignee.ro').length };
  })()`, "已完成计划只读徽标", 12000).catch(() => null);
  assert(roChip && roChip.editable === false && roChip.ro >= 1, "已完成计划分派徽标只读");
  await shot("07-plan-done-readonly.png");

  /* 收尾：回退状态后删除计划与用例（自建数据） */
  await api(`return await API.put("/api/test-plans/" + ${JSON.stringify(planId)} + "/status?status=running&reason=" + encodeURIComponent("E2E 收尾"));`).catch(() => {});
  await api(`await API.del("/api/test-plans/" + ${JSON.stringify(planId)}); return true;`).catch(e => console.log("  note 删除计划：" + e.message));
  await api(`await API.del("/api/test-cases/" + ${JSON.stringify(caseA.id)}); return true;`).catch(() => {});
  await api(`await API.del("/api/test-cases/" + ${JSON.stringify(caseB.id)}); return true;`).catch(() => {});

  const apiErrs = cdp.httpFails.filter(u => !/\/api\/test-plans\/[^/]+\/cases\/assign$/.test(u));
  assert(cdp.errors.length === 0, "无页面异常（" + cdp.errors.slice(0, 2).join(" | ") + "）");
  assert(cdp.netFails.length === 0, "无网络失败（" + cdp.netFails.slice(0, 2).join(" | ") + "）");
  assert(apiErrs.length === 0, "无非预期 4xx/5xx（" + apiErrs.slice(0, 3).join(" | ") + "）");
}catch(e){
  failed++;
  console.log("  FAIL 运行中断：" + e.message);
}finally{
  proc.kill("SIGKILL");
  await sleep(300);
  console.log(failed ? ("\n" + failed + " 项失败") : "\n全部通过");
  process.exit(failed ? 1 : 0);
}
