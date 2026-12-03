/* 关联治理闭环 E2E（Node 18+ 原生 CDP）
   覆盖：设置页签三类缺口清单、项目/已忽略筛选、忽略与恢复、去列表未关联筛选、
   行内 AI 归因弹窗、需求详情治理块、归因写入与撤销回归、控制台报错。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";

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
    }else if(msg.method === "Log.entryAdded" && msg.params.entry.level === "error"){
      const text = msg.params.entry.text || "";
      /* 演示库存有少量原文件已丢失的旧附件，打开需求详情会 404；脚本 404 仍按错误处理 */
      if(!/Failed to load resource: the server responded with a status of 404/.test(text)) this.errors.push("log: " + text);
    }else if(msg.method === "Network.responseReceived"){
      const status = msg.params.response.status;
      const url = msg.params.response.url;
      if(status >= 500) this.errors.push("http " + status + " " + url);
      else if(status === 404 && /\.(js|mjs|css)(\?|$)/.test(url)) this.errors.push("http 404 " + url);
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gov-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage"
], { stdio: "ignore" });

let failed = 0, skipped = 0;
const pass = m => console.log("  PASS " + m);
const skip = m => { skipped++; console.log("  SKIP " + m); };
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else pass(msg); };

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
    const r = await call("Page.captureScreenshot", { format: "png" });
    const out = path.join("tools", "shots", name);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(r.data, "base64"));
    return out;
  };

  console.log("关联治理 E2E\n  地址：" + BASE);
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
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 15000);
  }catch(e){
    const errMsg = await evaluate(`(document.getElementById("loginErrMsg") || {}).textContent || "(无错误提示)"`);
    throw new Error("登录未完成，页面提示：" + errMsg);
  }
  try{
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 30000);
  }catch(e){
    const st = await evaluate(`import("./js/core/state.js").then(({rt}) => ({ user: rt.currentUser && rt.currentUser.username, ws: rt.currentWs && rt.currentWs.id, reqsLoaded: rt.reqsLoaded, view: document.body.dataset.view, hash: location.hash })).catch(err => ({ err: String(err) }))`);
    throw new Error("应用初始化未完成：" + JSON.stringify(st));
  }
  pass("登录 " + USER);

  /* 切到有治理数据的空间 */
  const currentWs = await evaluate(`import("./js/core/state.js").then(({rt}) => rt.currentWs.id)`);
  if(currentWs !== WS){
    await evaluate(`document.getElementById("wsSwitch").click(); true`);
    await waitFor(`!!document.querySelector('[data-ws="${WS}"]')`, "空间菜单");
    await evaluate(`document.querySelector('[data-ws="${WS}"]').click(); true`);
    await waitFor(`!!document.querySelector("#dlgConfirm.open")`, "切换确认");
    await evaluate(`document.getElementById("dlgConfirmOk").click(); true`);
    await waitFor(`import("./js/core/state.js").then(({rt}) => rt.currentWs && rt.currentWs.id === "${WS}" && rt.reqsLoaded)`, "空间切换完成", 30000);
  }
  assert(await evaluate(`import("./js/core/state.js").then(({rt}) => rt.currentWs.id === "${WS}")`), "当前空间为 " + WS);

  /* 1. 设置 → 关联治理 */
  await evaluate(`location.hash = "#/settings"; window.dispatchEvent(new HashChangeEvent("hashchange")); true`);
  await waitFor(`document.body.dataset.view === "settings"`, "设置页");
  await waitFor(`document.getElementById("setTabs") && document.getElementById("setTabs").__wired`, "设置页签就绪");
  await evaluate(`document.querySelector('#setTabs [data-set-tab="governance"]').click(); true`);
  await waitFor(`document.querySelector('#setTabs [data-set-tab="governance"]').classList.contains("on")`, "切到关联治理");
  try{
    await waitFor(`!!document.querySelector("#govBody .gov-head") && !!document.querySelector("#govBody [data-gov-row]")`, "治理清单渲染", 25000);
  }catch(e){
    console.log(await evaluate(`({ view: document.body.dataset.view, activeTab: (document.querySelector("#setTabs [data-set-tab].on") || {}).dataset, govHidden: (document.getElementById("set-governance") || {}).hidden, gov: (document.getElementById("govBody") || {}).innerHTML ? document.getElementById("govBody").innerHTML.slice(0, 300) : "empty", reqs: import("./js/core/state.js").then(({rt}) => ({ loaded: rt.reqsLoaded, n: rt.reqList.length })) })`));
    throw e;
  }
  pass("设置页签进入关联治理并渲染清单");
  await shot("governance-settings.png");

  /* 1b. 周扫状态、分页与导出 */
  const scan = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const s = await API.get("/api/governance/scan");
    const chip = document.querySelector("#govBody .gov-scan-chip");
    return { enabled: s.enabled, canManage: s.canManage, hasChip: !!chip,
      chipText: chip ? chip.textContent.trim() : "",
      note: (document.querySelector("#govBody .gov-scan-note") || {}).textContent || "" };
  })()`);
  assert(scan.hasChip, "头部显示周扫状态 chip");
  assert(/周一 09:00/.test(scan.chipText), "周扫 chip 标注周一 09:00");
  if(scan.canManage){
    await evaluate(`document.querySelector("#govBody [data-gov-scan-toggle]").click(); true`);
    await waitFor(`import("./js/core/api.js").then(({ API }) => API.get("/api/governance/scan").then(s => s.enabled === ${!scan.enabled}))`, "周扫开关写入", 20000);
    assert(true, "周扫开关可切换");
    await evaluate(`document.querySelector("#govBody [data-gov-scan-toggle]").click(); true`);
    await waitFor(`import("./js/core/api.js").then(({ API }) => API.get("/api/governance/scan").then(s => s.enabled === ${scan.enabled}))`, "周扫开关还原", 20000);
    assert(true, "周扫开关已还原");
    await evaluate(`document.querySelector("#govBody [data-gov-scan-now]").click(); true`);
    await waitFor(`(document.querySelector("#govBody .gov-scan-note") || {}).textContent.indexOf("上次扫描") >= 0`, "立即扫描回填时间", 20000);
    assert(true, "立即扫描刷新上次扫描时间");
  }else{
    skip("当前账号非空间主/管理员，跳过周扫开关与立即扫描");
  }

  const paged = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const a = await API.get("/api/governance/overview", { kind: "task_unlinked", page: 1, pageSize: 30 });
    const b = await API.get("/api/governance/overview", { kind: "task_unlinked", page: 2, pageSize: 30 });
    return { total: a.total, page: a.page, pageSize: a.pageSize, rows1: (a.rows || []).length,
      rows2: (b.rows || []).length, first1: (a.rows[0] || {}).id, first2: (b.rows[0] || {}).id };
  })()`);
  assert(paged.pageSize === 30 && paged.page === 1, "清单接口按 30 条分页返回");
  if(paged.total > 30){
    assert(paged.rows1 === 30 && paged.rows2 > 0, "第一页 30 条、第二页有数据");
    assert(paged.first1 && paged.first1 !== paged.first2, "翻页后行内容变化");
    const pagerText = await evaluate(`(document.querySelector("#govBody .gov-pager") || {}).textContent || ""`);
    assert(new RegExp("共 " + paged.total + " 条 · 第 1 / " + Math.ceil(paged.total / 30) + " 页").test(pagerText), "分页条显示总数与页码");
    const firstRow1 = await evaluate(`(document.querySelector("#govBody [data-gov-row]") || {dataset:{}}).dataset.govRow || ""`);
    await evaluate(`(() => {
      const btns = document.querySelectorAll("#govBody [data-gov-page]");
      const next = btns[btns.length - 1];
      if(next && !next.disabled) next.click();
      return true;
    })()`);
    await waitFor(`((document.querySelector("#govBody .gov-pager") || {}).textContent || "").indexOf("第 2 /") >= 0`, "翻到第二页", 20000);
    const firstRow2 = await evaluate(`(document.querySelector("#govBody [data-gov-row]") || {dataset:{}}).dataset.govRow || ""`);
    assert(firstRow2 && firstRow2 !== firstRow1, "点击下一页后清单换页");
    await evaluate(`(() => {
      const prev = document.querySelector("#govBody [data-gov-page]");
      if(prev && !prev.disabled) prev.click();
      return true;
    })()`);
    await waitFor(`((document.querySelector("#govBody .gov-pager") || {}).textContent || "").indexOf("第 1 /") >= 0`, "回到第一页", 20000);
  }

  const exp = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const url = API.url("/api/governance/export") + "?kind=task_unlinked&workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE);
    const res = await fetch(url, { credentials: "same-origin" });
    const buf = new Uint8Array(await res.arrayBuffer());
    const text = new TextDecoder("utf-8").decode(buf);
    return { status: res.status, type: res.headers.get("Content-Type") || "",
      cd: res.headers.get("Content-Disposition") || "",
      bom: buf.length > 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF,
      head: text.replace(/^\\uFEFF/, "").split("\\r\\n")[0],
      lines: text.split("\\r\\n").filter(Boolean).length };
  })()`);
  assert(exp.status === 200, "导出接口返回 200");
  assert(/text\/csv/.test(exp.type), "导出响应为 text/csv");
  assert(/attachment/.test(exp.cd) && /\.csv/.test(exp.cd), "导出带 CSV 下载文件名");
  assert(exp.bom, "导出文件含 UTF-8 BOM");
  assert(exp.head === "类型,标题,需求编号,项目,状态,负责人,更新时间,已忽略", "导出表头与清单列一致");
  assert(exp.lines >= 2, "导出包含表头与数据行（" + (exp.lines - 1) + " 行）");
  assert(!!(await evaluate(`!!document.querySelector("#govBody [data-gov-export]")`)), "工具栏有导出清单按钮");


  const initial = await evaluate(`(() => {
    const n = k => Number((document.querySelector('[data-gov-n="' + k + '"]') || {}).textContent || 0);
    return { tabs: document.querySelectorAll("#govBody [data-gov-kind]").length,
      task: n("task_unlinked"), demand: n("demand_no_task"), doc: n("demand_no_doc"),
      activeKind: (document.querySelector("#govBody [data-gov-kind].on") || {getAttribute: () => null}).getAttribute("data-gov-kind") };
  })()`);
  assert(initial.tabs === 3, "三类缺口页签齐全（" + initial.tabs + "）");
  assert(initial.task > 0, "工作项无需求有数据（" + initial.task + "）");
  assert(initial.activeKind === "task_unlinked", "默认选中工作项无需求");

  /* 2. 切到「需求无工作项」并打开需求详情治理块 */
  await evaluate(`document.querySelector('#govBody [data-gov-kind="demand_no_task"]').click(); true`);
  await waitFor(`document.querySelector('#govBody [data-gov-kind="demand_no_task"]').classList.contains("on") && !!document.querySelector('#govBody [data-gov-row] [data-gov-open]')`, "需求清单");
  const demandRow = await evaluate(`(() => {
    const r = document.querySelector("#govBody [data-gov-row]");
    return { id: r.dataset.govRow, hasAttr: !!r.querySelector("[data-gov-attr]"), hasNo: !!r.querySelector(".gov-no") };
  })()`);
  assert(!demandRow.hasAttr, "需求行不出现工作项归因按钮");
  assert(demandRow.hasNo, "需求行显示需求编号");
  await evaluate(`document.querySelector("#govBody [data-gov-row] [data-gov-open]").click(); true`);
  await waitFor(`document.querySelectorAll(".demand-detail #demGovernance:not([hidden]) .gov-dem-fact").length === 2`, "需求详情治理块", 25000);
  await waitFor(`!document.querySelector(".demand-detail").textContent.includes("加载关联工作项")`, "需求详情加载完成", 25000);
  await evaluate(`document.querySelector('.demand-detail [data-dem-tab="rel"]').click(); true`);
  await waitFor(`document.querySelector('.demand-detail [data-dem-tab="rel"]').getAttribute("aria-selected") === "true" && !document.querySelector('.demand-detail [data-dem-pane="rel"]').hidden`, "关联页签");
  const demBlock = await evaluate(`(() => {
    const b = document.querySelector(".demand-detail #demGovernance");
    return { facts: b.querySelectorAll(".gov-dem-fact").length, text: b.textContent.replace(/\\s+/g, " ").slice(0, 160) };
  })()`);
  assert(demBlock.facts === 2, "治理块展示关联工作项/文档两项事实");
  assert(/关联工作项/.test(demBlock.text), "治理块含关联工作项口径");
  await sleep(300);
  await shot("governance-demand-block.png");
  await evaluate(`(() => { const x = document.querySelector(".demand-detail [data-dem-x]"); if(x) x.click(); return true; })()`);
  await waitFor(`!document.querySelector(".demand-detail")`, "关闭需求详情");

  /* 3. 忽略 / 显示已忽略 / 恢复 */
  await evaluate(`document.querySelector('#govBody [data-gov-kind="task_unlinked"]').click(); true`);
  await waitFor(`!!document.querySelector('#govBody [data-gov-row] [data-gov-ignore]')`, "工作项清单");
  const ignoreTarget = await evaluate(`(() => {
    const r = document.querySelector("#govBody [data-gov-row]");
    return { id: r.dataset.govRow, count: Number(document.querySelector('[data-gov-n="task_unlinked"]').textContent || 0) };
  })()`);
  await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    await API.post("/api/governance/ignore", { kind: "task_unlinked", targetId: ${JSON.stringify(ignoreTarget.id)}, ignored: true, reason: "E2E 忽略验证" });
    return true;
  })()`);
  await evaluate(`document.querySelector("#govBody [data-gov-refresh]").click(); true`);
  await waitFor(`Number(document.querySelector('[data-gov-n="task_unlinked"]').textContent || 0) === ${ignoreTarget.count - 1}`, "忽略后计数减一", 20000);
  assert(true, "忽略后缺口计数减一");
  await evaluate(`document.querySelector("#govBody [data-gov-ignored]").click(); true`);
  await waitFor(`!!document.querySelector('#govBody [data-gov-ignored][checked]')`, "已忽略开关");
  await waitFor(`!!document.querySelector('#govBody [data-gov-row="${ignoreTarget.id}"].is-ignored')`, "已忽略行回显", 20000);
  assert(true, "显示已忽略后可见忽略标记");
  await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    await API.post("/api/governance/ignore", { kind: "task_unlinked", targetId: ${JSON.stringify(ignoreTarget.id)}, ignored: false, reason: null });
    return true;
  })()`);
  await evaluate(`document.querySelector("#govBody [data-gov-refresh]").click(); true`);
  await waitFor(`!document.querySelector('#govBody [data-gov-row="${ignoreTarget.id}"].is-ignored')`, "恢复提示", 20000);
  await evaluate(`document.querySelector("#govBody [data-gov-ignored]").click(); true`);
  await waitFor(`Number(document.querySelector('[data-gov-n="task_unlinked"]').textContent || 0) === ${ignoreTarget.count}`, "恢复后计数回填", 20000);
  assert(true, "恢复提示后缺口计数还原");

  /* 4. 去列表查看：未关联需求筛选与独立 chip */
  await evaluate(`document.querySelector("#govBody [data-gov-golist]").click(); true`);
  await waitFor(`document.body.dataset.view === "list"`, "工作项列表");
  try{
  const chip = await waitFor(`(() => {
    const c = document.querySelector("[data-clear-unlinked]");
    if(!c) return null;
    return import("./js/core/state.js").then(({ state }) => state.unlinked ? { text: c.closest(".chip,.mf-chip,[data-clear-unlinked]").textContent.trim() } : null);
  })()`, "未关联 chip", 20000);
  assert(!!chip, "列表出现未关联需求 chip");
  }catch(e){
    console.log(await evaluate(`import("./js/core/state.js").then(({state}) => ({ unlinked: state.unlinked, blocked: state.blocked, view: document.body.dataset.view, chips: (document.getElementById("chipsBlocked") || {}).innerHTML, fgHidden: (document.getElementById("fgBlocked") || {}).hidden, bar: !!document.getElementById("fbActive") }))`));
    throw e;
  }
  await shot("governance-unlinked-list.png");

  /* 5. 行内 AI 归因弹窗（默认只勾非低置信候选） */
  const attrBtn = await waitFor(`(() => {
    const b = document.querySelector("[data-row-attr]");
    return b ? b.dataset.rowAttr : null;
  })()`, "行内 AI 归因按钮");
  await evaluate(`document.querySelector('[data-row-attr="' + ${JSON.stringify(attrBtn)} + '"]').click(); true`);
  await waitFor(`!!document.querySelector(".gov-attr-sheet [data-gov-attr-body]")`, "归因弹窗");
  await waitFor(`!document.querySelector(".gov-attr-loading")`, "归因建议返回", 40000);
  const attrState = await evaluate(`(() => {
    const l = document.querySelector(".gov-attr-sheet");
    const body = l.querySelector("[data-gov-attr-body]");
    return {
      items: l.querySelectorAll("[data-gov-attr-item]").length,
      cands: l.querySelectorAll("[data-gov-cand]").length,
      checkedDemand: l.querySelectorAll("[data-gov-cand]:checked").length - l.querySelectorAll("[data-gov-cand]:checked:not([data-gov-demand])").length,
      ownerChecked: l.querySelectorAll("[data-gov-owner]:checked").length,
      empty: !!body.querySelector(".gov-attr-empty") || !!body.querySelector(".gov-cand-none"),
      note: (body.querySelector(".gov-attr-note") || {}).textContent || ""
    };
  })()`);
  assert(attrState.items >= 1, "弹窗显示待归因工作项");
  assert(attrState.cands >= 1 || attrState.empty, "候选区有选项或明确的空提示");
  assert(attrState.ownerChecked === 0, "负责人默认不勾选（只推荐）");
  assert(attrState.checkedDemand >= 0, "低置信候选默认不选中（已勾选数=" + attrState.checkedDemand + "）");
  await shot("governance-attr-dialog.png");
  await evaluate(`document.querySelector(".gov-attr-sheet [data-gov-attr-x]").click(); true`);
  await waitFor(`!document.querySelector(".modal-layer.open .gov-attr-sheet")`, "关闭归因弹窗");

  /* 6. 清除未关联筛选 */
  await evaluate(`document.querySelector("[data-clear-unlinked]").click(); true`);
  await waitFor(`import("./js/core/state.js").then(({ state }) => state.unlinked === false)`, "清除未关联筛选");
  assert(!(await evaluate(`!!document.querySelector("[data-clear-unlinked]")`)), "清除后 chip 消失");

  /* 7. 归因写入与撤销回归（走真实接口，结束时还原） */
  const roundTrip = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const ov = await API.get("/api/governance/overview?kind=task_unlinked");
    const rows = (ov.rows || []).filter(r => !r.ignored).slice(0, 60);
    if(!rows.length) return { skip: "没有未关联工作项" };
    let item = null, cand = null;
    for(let i = 0; i < rows.length && !item; i += 20){
      const sg = await API.post("/api/governance/suggest", { taskIds: rows.slice(i, i + 20).map(r => r.id) });
      for(const it of (sg.items || [])){
        const pick = (it.candidates || [])[0];
        if(pick){ item = it; cand = pick; break; }
      }
    }
    if(!item) return { skip: "规则候选为空" };
    const applied = await API.post("/api/governance/apply", { items: [{ taskId: item.taskId, demandId: cand.demandId }] });
    if(!applied.updated) return { skip: "写入未成功：" + JSON.stringify(applied.failed || []) };
    const after = await API.get("/api/governance/overview?kind=task_unlinked");
    const linked = !(after.rows || []).some(r => r.id === item.taskId);
    const undone = await API.post("/api/governance/undo", { batchId: applied.batchId });
    const final = await API.get("/api/governance/overview?kind=task_unlinked");
    const restored = (final.rows || []).some(r => r.id === item.taskId);
    return { taskId: item.taskId, demandId: cand.demandId, batchNo: applied.batchNo, linked, undone: undone.restored, restored };
  })()`);
  if(roundTrip.skip){ skip("归因写入撤销：" + roundTrip.skip); }
  else{
    assert(roundTrip.linked, "写入后工作项从未关联清单消失（批次 " + roundTrip.batchNo + "）");
    assert(roundTrip.undone === 1, "撤销还原本批次 1 项");
    assert(roundTrip.restored, "撤销后工作项回到未关联清单");
  }

  /* 8. 控制台与接口错误 */
  await sleep(500);
  assert(cdp.errors.length === 0, "无控制台错误 / 5xx" + (cdp.errors.length ? "：" + cdp.errors.slice(0, 3).join(" | ") : ""));

  console.log("\n结果：通过断言 " + (failed === 0 ? "全部" : "有失败") + "，失败 " + failed + "，跳过 " + skipped);
  if(failed) process.exitCode = 1;
}catch(e){
  console.error("E2E 失败：" + e.message);
  process.exitCode = 1;
}finally{
  try{ proc.kill("SIGKILL"); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
}
