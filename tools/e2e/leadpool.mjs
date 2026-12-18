/* 线索池 E2E（桌面端 1440×900）：
 * - 线索池视图、登记线索、查重提示、转需求、合并、不采纳、复制收集链接
 * - 需求详情「来源线索」chip → 线索详情 → 左下角返回来源需求
 * - 公开收集页 intake.html：匿名提线索 + 申请账号、仅申请账号、无效链接
 * - 注册申请审批（通过 → 一次性初始密码弹窗；拒绝）与成员不可见审批入口
 * - ⌘K 记一条 → 业务线索；登录页提示
 * 运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh），本地库已执行 sql/222。
 * 数据：admin/admin123 + 空间 Smw9zcftmwwnrwuon（支付业务部）+ 成员 leadtest001/JzdEgVhcxpN4。
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "Smw9zcftmwwnrwuon";
const OUT = process.env.E2E_OUT || "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-18-线索池";
const STAMP = String(Date.now()).slice(-7);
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
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.bad = [];
    ws.addEventListener("message", e => this.onMessage(e.data)); }
  onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return;
    }
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      this.errors.push((d.exception && d.exception.description) || d.text);
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    }
    if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.includes("/api/")) {
      this.bad.push(m.params.response.status + " " + m.params.response.url.replace(BASE, ""));
    }
  }
  send(method, params = {}, sid) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { resolve: res, reject: rej }));
  }
}
async function openBrowser(w, h) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-lp-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=" + w + "," + h, "about:blank"], { stdio: "ignore" });
  const pf = path.join(profile, "DevToolsActivePort");
  let port = null;
  for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(pf, "utf8").split("\n")[0]); } catch { await sleep(100); } }
  let v = null;
  for (let i = 0; i < 80 && !v; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) v = await r.json(); } catch { await sleep(200); } }
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener("open", r, { once: true }); ws.addEventListener("error", j, { once: true }); });
  const cdp = new Cdp(ws);
  const t = await cdp.send("Target.createTarget", { url: "about:blank" });
  const sid = (await cdp.send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(d + ".enable", {}, sid);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sid); } catch { /* 忽略 */ }
  const hh = {
    call: (m, p) => cdp.send(m, p, sid), errors: cdp.errors, bad: cdp.bad,
    async evaluate(expr) {
      const r = await hh.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    },
    async waitFor(expr, label, timeout = 20000) {
      const end = Date.now() + timeout; let last;
      while (Date.now() < end) {
        try { last = await hh.evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
        await sleep(150);
      }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    },
    async shot(name) {
      await sleep(300);
      const r = await hh.call("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    },
    async goto(url) {
      await hh.call("Page.navigate", { url });
      await sleep(500);
    },
    async pressEsc() {
      for (const type of ["keyDown", "keyUp"]) {
        await hh.call("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
      }
    },
    close() { try { child.kill("SIGKILL"); } catch { /* 忽略 */ } }
  };
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  return hh;
}
const SET_VAL = (sel, val) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false;
  const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(val)});
  el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`;

async function loginAs(h, user, pass) {
  await h.goto(BASE + "/login.html");
  await h.waitFor("document.readyState === 'complete' && !!document.getElementById('btnLogin')", "登录页");
  await h.evaluate(`(() => { const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));};set("uName",${JSON.stringify(user)});set("uPass",${JSON.stringify(pass)});document.getElementById("btnLogin").click();return true;})()`);
  await h.waitFor("location.pathname.indexOf('/login')===-1 && document.body && !!document.body.dataset.view", "登录完成", 25000);
  await h.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "初始化", 30000);
  await h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select",{});return true;})()`);
  await sleep(800);
  await h.evaluate(`(()=>{try{localStorage.setItem("sl-tour-v1","1");}catch(e){}const s=document.querySelector("[data-ai-tour-skip],[data-wc-skip]");if(s)s.click();return true;})()`);
  await sleep(300);
}
async function go(h, view, ready) {
  await h.evaluate(`location.hash = "#/${view}"`);
  await h.waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, "进入 " + view, 20000);
  if (ready) await h.waitFor(ready, view + " 就绪", 25000);
  await sleep(500);
}
async function api(h, code) {
  return h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");try{${code}}catch(e){return {__error:e.message,code:e.code};}})()`);
}
const LEAD_ROW = id => `document.querySelector('#lpBody .lp-row[data-lp-id="${id}"]')`;

let failed = 0;
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };

(async () => {
  const h = await openBrowser(1440, 900);
  const m = await openBrowser(1440, 900);
  const R = {};
  try {
    /* ---------- 准备数据（admin 身份） ---------- */
    await loginAs(h, "admin", "admin123");
    console.log("== 准备线索数据");
    const prep = await api(h, `
      const a = await API.post("/api/leads", { title: "E2E线索-批量打印验收单", description: "客户导出验收单后要逐张打印，希望批量选中一次打印", scene: "报表导出", sourceType: "客服", sourceName: "客服小周", customer: "E2E物流", submitterName: "客服小安", submitterEmail: "customer-a@example.com" });
      const dup = await API.post("/api/leads", { title: "E2E线索-批量打印验收单", description: "重复反馈：批量打印验收单", sourceType: "销售", customer: "E2E物流", submitterName: "销售小李" });
      return { a: a.id, aCode: a.leadCode, dup: dup.id, dupCode: dup.leadCode };
    `);
    R.prep = prep;
    assert(prep && prep.a && prep.dup, "准备 2 条待梳理线索（含重复）");
    const reg1Email = "e2e.approve." + STAMP + "@example.com";
    const reg2Email = "e2e.reject." + STAMP + "@example.com";
    const leadPublicTitle = "E2E线索-公开页提交并申请账号 " + STAMP;

    /* ---------- 1. 线索池视图 ---------- */
    console.log("\n[1] 线索池视图：侧栏入口 / 页签 / 工具条");
    await go(h, "leadpool", `!!document.querySelector("#lpBody .lp-row")`);
    const info = await h.evaluate(`(() => {
      const title = (document.getElementById("pageTitleText") || {}).textContent || "";
      const tabs = [...document.querySelectorAll("#lpTabs .lp-tab")].map(b => ({ key: b.dataset.lpTab, t: b.textContent.replace(/\\s+/g, " ").trim(), on: b.classList.contains("on") }));
      const navOn = !!document.querySelector('.nav-item[data-view="leadpool"].on');
      const vis = document.getElementById("view-leadpool");
      const rect = vis ? vis.getBoundingClientRect() : null;
      return { title: title.trim(), tabs, navOn, visible: !!(vis && vis.classList.contains("on") && rect.width > 300),
        copyBtn: !!document.getElementById("lpCopyLink"), newBtn: !!document.getElementById("lpNew"),
        searchPh: (document.getElementById("lpSearch") || {}).placeholder || "",
        sourceOpts: [...document.querySelectorAll("#lpSource option")].map(o => o.textContent),
        srcFiltered: document.getElementById("lpSource").classList.contains("is-filtered"),
        rows: document.querySelectorAll("#lpBody .lp-row").length, today: (document.getElementById("lpToday") || {}).textContent || "" };
    })()`);
    R.info = info;
    await h.shot("01-leadpool-list.png");
    assert(info.title === "线索池", "页标题为「线索池」（" + info.title + "）");
    assert(info.navOn && info.visible, "侧栏「线索池」高亮且视图可见");
    assert(info.tabs.length === 7 && info.tabs.some(t => t.key === "registrations"), "管理员可见 7 个页签（含注册申请）");
    assert(info.copyBtn && info.newBtn, "工具条含「复制收集链接」「登记线索」");
    assert(info.sourceOpts.includes("公开提交"), "来源筛选含「公开提交」");
    assert(!info.srcFiltered, "未选来源时筛选控件处于默认态（无 is-filtered）");
    const srcToggle = await h.evaluate(`(async () => {
      const el = document.getElementById("lpSource");
      el.value = "客服"; el.dispatchEvent(new Event("change", { bubbles: true }));
      const on = el.classList.contains("is-filtered");
      el.value = ""; el.dispatchEvent(new Event("change", { bubbles: true }));
      const off = !el.classList.contains("is-filtered");
      return { on, off };
    })()`);
    assert(srcToggle.on && srcToggle.off, "选择来源后筛选控件进入筛选态，清空后恢复默认态");
    await sleep(500);
    assert(info.rows > 0, "待梳理列表已载入（" + info.rows + " 行）");

    /* ---------- 2. 登记线索弹窗 ---------- */
    console.log("\n[2] 登记线索弹窗：必填校验 + 提交");
    await h.evaluate(`document.getElementById("lpNew").click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #lpNewTitle")`, "登记线索弹窗");
    await sleep(300);
    await h.shot("02-lead-create-modal.png");
    await h.evaluate(`document.getElementById("lpNewOk").click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #lpNewErr") && !document.querySelector(".modal-layer.open #lpNewErr").hidden`, "空标题校验提示", 5000);
    const newErr = await h.evaluate(`(() => { const l = document.querySelector(".modal-layer.open"); return { msg: l.querySelector("#lpNewErr").textContent.trim(), invalid: !!l.querySelector(".field.invalid") }; })()`);
    assert(newErr.msg === "请填写线索标题" && newErr.invalid, "空标题校验提示「请填写线索标题」并标红字段");
    const newTitle = "E2E线索-登记弹窗新建 " + STAMP;
    await h.evaluate(SET_VAL("#lpNewTitle", newTitle));
    await h.evaluate(SET_VAL("#lpNewEmail", "not-an-email"));
    await h.evaluate(`document.getElementById("lpNewOk").click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open #lpNewErr").hidden`, "邮箱格式校验提示", 5000);
    const emailErr = await h.evaluate(`(() => { const l = document.querySelector(".modal-layer.open"); return { msg: l.querySelector("#lpNewErr").textContent.trim(), invalid: l.querySelector("#lpNewEmail").closest(".field").classList.contains("invalid"), aria: l.querySelector("#lpNewEmail").getAttribute("aria-invalid") }; })()`);
    assert(emailErr.msg === "邮箱格式不正确" && emailErr.invalid && emailErr.aria === "true", "邮箱格式错误时提示并标红字段");
    await h.evaluate(SET_VAL("#lpNewEmail", ""));
    const emailCleared = await h.evaluate(`(() => { const l = document.querySelector(".modal-layer.open"); return !l.querySelector("#lpNewEmail").closest(".field").classList.contains("invalid") && l.querySelector("#lpNewErr").hidden; })()`);
    assert(emailCleared, "修改邮箱后清除校验态");
    await h.evaluate(SET_VAL("#lpNewDesc", "弹窗里填写的补充说明"));
    await h.evaluate(SET_VAL("#lpNewCustomer", "E2E客户"));
    await h.evaluate(SET_VAL("#lpNewSource", "销售"));
    await h.evaluate(SET_VAL("#lpNewSubmitter", "产品小赵"));
    await h.evaluate(`document.getElementById("lpNewOk").click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open #lpNewOk") && !!document.querySelector(".lp-detail-layer.open #lpDetailTitle")`, "登记成功后打开线索详情", 15000);
    const createdTitle = await h.evaluate(`document.querySelector(".lp-detail-layer.open #lpDetailTitle").textContent.trim()`);
    assert(createdTitle === newTitle, "登记成功后直接打开线索详情（" + createdTitle + "）");
    await h.evaluate(`document.querySelector(".lp-detail-layer.open [data-lp-detail-x]").click()`);
    await h.waitFor(`!document.querySelector(".lp-detail-layer.open") && [...document.querySelectorAll("#lpBody .lp-title")].some(b => b.textContent === ${JSON.stringify(newTitle)})`, "新线索出现在列表", 12000);
    const newRow = await h.evaluate(`(() => { const rows = [...document.querySelectorAll("#lpBody .lp-row")]; const r = rows.find(x => (x.querySelector(".lp-title") || {}).textContent === ${JSON.stringify(newTitle)}); return r ? { code: r.querySelector(".lp-code").textContent.trim(), acts: r.querySelector(".lp-acts").innerText.replace(/\\s+/g, " ") } : null; })()`);
    assert(newRow && /^XS-\d+$/.test(newRow.code), "新线索进入待梳理首位（" + (newRow && newRow.code) + "）");
    assert(newRow && /转需求/.test(newRow.acts) && /不采纳/.test(newRow.acts), "待梳理行提供「转需求」「不采纳」");

    /* ---------- 3. 线索详情与查重提示 ---------- */
    console.log("\n[3] 线索详情抽屉：查重提示 / 处理记录");
    await h.evaluate(`document.getElementById("lpRefresh").click()`);
    await h.waitFor(`!!${LEAD_ROW(prep.dup)}`, "刷新后列表含重复线索");
    const dupRowChip = await h.evaluate(`(() => { const r = ${LEAD_ROW(prep.dup)}; return (r.querySelector(".lp-links") || {}).innerText || ""; })()`);
    assert(/疑似相似/.test(dupRowChip), "重复线索行出现「疑似相似」提示（" + dupRowChip.replace(/\s+/g, " ").trim() + "）");
    await h.evaluate(`${LEAD_ROW(prep.dup)}.querySelector(".lp-title").click()`);
    await h.waitFor(`!!document.querySelector(".lp-detail-layer.open #lpDetailTitle")`, "线索详情抽屉");
    await h.waitFor(`document.querySelectorAll("#lpLogs .lp-log").length > 0`, "处理记录加载", 10000);
    await sleep(300);
    const detail = await h.evaluate(`(() => {
      const l = document.querySelector(".lp-detail-layer.open");
      return { title: l.querySelector("#lpDetailTitle").textContent.trim(),
        secs: [...l.querySelectorAll(".lp-sec-t")].map(x => x.textContent.trim()),
        simRows: l.querySelectorAll(".lp-sim-row").length,
        simText: (l.querySelector(".lp-sim-row") || {}).innerText || "",
        logs: l.querySelectorAll("#lpLogs .lp-log").length,
        footActs: [...l.querySelectorAll("[data-lp-detail-act]")].map(b => b.textContent.trim()) };
    })()`);
    R.detail = detail;
    await h.shot("03-lead-detail-similar.png");
    assert(detail.title === "E2E线索-批量打印验收单", "详情标题正确");
    assert(detail.secs.includes("查重提示") && detail.simRows >= 1, "待梳理详情含查重提示（" + detail.simRows + " 条相似）");
    assert(/XS-\d+/.test(detail.simText), "相似项带线索编号");
    assert(detail.logs >= 1 && detail.footActs.includes("转为需求") && detail.footActs.includes("关联已有需求"), "处理记录与底部操作齐全");

    /* ---------- 4. 转需求（新建） ---------- */
    console.log("\n[4] 转需求：新建需求并双向可跳转");
    await h.evaluate(`document.querySelector(".lp-detail-layer.open [data-lp-detail-x]").click()`);
    await h.waitFor(`!document.querySelector(".lp-detail-layer.open")`, "关闭线索详情");
    await h.evaluate(`${LEAD_ROW(prep.dup)}.querySelector('[data-lp-act="convert"]').click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #lpConvOk")`, "转需求弹窗");
    const convModal = await h.evaluate(`(() => {
      const l = document.querySelector(".modal-layer.open");
      return { titleVal: l.querySelector("#lpConvTitle").value, projOpts: [...l.querySelectorAll("#lpConvReq option")].map(o => ({ v: o.value, t: o.textContent.trim() })),
        modes: [...l.querySelectorAll("[data-conv-mode]")].map(b => b.textContent.trim()) };
    })()`);
    assert(convModal.titleVal === "E2E线索-批量打印验收单", "转需求弹窗预填线索标题");
    assert(convModal.modes.join("|") === "转为新需求|关联已有需求", "提供「转为新需求 / 关联已有需求」两种模式");
    await h.waitFor(`!!document.querySelector(".modal-layer.open #lpConvReq")`, "所属项目下拉就绪", 10000);
    /* 切到关联已有需求：搜索选择器可用，再切回新建 */
    await h.evaluate(`document.querySelector('.modal-layer.open [data-conv-mode="link"]').click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open [data-conv-pane='link']:not([hidden]) #lpConvDemQ")`, "关联已有需求面板");
    const linkMode = await h.evaluate(`(() => { const l = document.querySelector(".modal-layer.open"); return new Promise(res => { const check = () => { const picks = l.querySelectorAll("#lpConvDemResults .lp-pick").length; const more = !!l.querySelector("#lpConvDemMore"); const note = (l.querySelector("#lpConvDemResults .lp-dem-note") || {}).textContent || ""; if (picks > 0 || /没有找到|加载失败/.test(note)) res({ okText: l.querySelector("#lpConvOk").textContent.trim(), picks, more }); else setTimeout(check, 150); }; check(); }); })()`);
    assert(linkMode.okText === "关联需求" && linkMode.picks > 0, "关联模式加载可选需求并切换主按钮文案（" + linkMode.picks + " 条）");
    await h.shot("04a-convert-link.png");
    await h.evaluate(`document.querySelector('.modal-layer.open [data-conv-mode="new"]').click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open [data-conv-pane='new']:not([hidden]) #lpConvTitle")`, "切回转为新需求");
    const newModeOk = await h.evaluate(`document.querySelector(".modal-layer.open #lpConvOk").textContent.trim()`);
    assert(newModeOk === "转为需求", "切回新建模式主按钮恢复「转为需求」");
    await h.shot("04b-convert-new.png");
    const convTitle = "E2E线索转需求-批量打印 " + STAMP;
    await h.evaluate(SET_VAL("#lpConvTitle", convTitle));
    await h.evaluate(SET_VAL("#lpConvAccept", "可按筛选结果批量打印验收单"));
    await h.evaluate(`(() => { const sel = document.querySelector(".modal-layer.open #lpConvReq"); const opt = [...sel.options].find(o => o.value); if(opt) sel.value = opt.value; sel.dispatchEvent(new Event("change", { bubbles: true })); return sel.value; })()`);
    await h.evaluate(`document.getElementById("lpConvOk").click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open #lpConvOk") && !${LEAD_ROW(prep.dup)}`, "转需求成功并移出待梳理", 15000);
    await h.evaluate(`document.querySelector('#lpTabs [data-lp-tab="converted"]').click()`);
    await h.waitFor(`!!${LEAD_ROW(prep.dup)}`, "已转需求页签出现该线索", 10000);
    await sleep(400);
    const convRow = await h.evaluate(`(() => { const r = ${LEAD_ROW(prep.dup)}; return { links: (r.querySelector(".lp-links") || {}).innerText.replace(/\\s+/g, " ").trim(), chip: !!r.querySelector('[data-lp-act="demand"]') }; })()`);
    R.convRow = convRow;
    assert(/→ DM-\d+/.test(convRow.links) && convRow.chip, "已转需求行带需求跳转 chip（" + convRow.links + "）");
    await h.shot("04-lead-converted-tab.png");

    /* ---------- 5. 线索 → 需求 → 来源线索 → 返回 ---------- */
    console.log("\n[5] 需求详情「来源线索」chip 与返回入口");
    await h.evaluate(`${LEAD_ROW(prep.dup)}.querySelector('[data-lp-act="demand"]').click()`);
    await h.waitFor(`document.body.dataset.view === "demands" && !!document.querySelector(".modal-layer.demand-detail.open #demandDetailTitle")`, "跳转到需求详情", 25000);
    /* 线索 → 需求：左下角返回入口应能回到来源线索并重开详情 */
    await h.waitFor(`(() => { const p = document.getElementById("returnOrigin"); return !!(p && !p.hidden); })()`, "线索→需求的返回入口", 8000);
    const fwdPill = await h.evaluate(`document.getElementById("returnOrigin").innerText.replace(/\\s+/g, " ").trim()`);
    R.fwdPill = fwdPill;
    assert(/返回/.test(fwdPill) && fwdPill.indexOf("线索 " + prep.dupCode) >= 0, "线索→需求后返回入口显示「返回 线索 " + prep.dupCode + "」（" + fwdPill + "）");
    await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
    await h.waitFor(`document.body.dataset.view === "leadpool" && !!document.querySelector(".lp-detail-layer.open #lpDetailTitle")`, "返回来源线索并重开详情", 25000);
    const retPillGone = await h.evaluate(`(() => { const p = document.getElementById("returnOrigin"); return !p || p.hidden; })()`);
    assert(retPillGone, "回到线索池后返回入口自动收起");
    await h.evaluate(`document.querySelector(".lp-detail-layer.open [data-lp-open-demand]").click()`);
    await h.waitFor(`document.body.dataset.view === "demands" && !!document.querySelector(".modal-layer.demand-detail.open #demandDetailTitle")`, "从线索详情再次打开需求", 25000);
    await h.waitFor(`(() => { const s = document.querySelector(".modal-layer.demand-detail.open #demandSourceLeadSlot"); return !!(s && !s.hidden && s.querySelector(".lp-src-chip")); })()`, "需求属性条来源线索 chip", 15000);
    await sleep(500);
    const demandSide = await h.evaluate(`(() => {
      const l = document.querySelector(".modal-layer.demand-detail.open");
      const slot = l.querySelector("#demandSourceLeadSlot");
      const chip = slot.querySelector(".lp-src-chip");
      const cr = chip.getBoundingClientRect(), r = slot.getBoundingClientRect();
      const cs = getComputedStyle(chip);
      return { demandTitle: l.querySelector("#demandDetailTitle").textContent.trim(),
        chipText: chip.innerText.replace(/\\s+/g, " ").trim(), chipW: Math.round(cr.width), chipH: Math.round(cr.height),
        cursor: cs.cursor, radius: cs.borderRadius, inBar: r.width > 0 && cr.width > 0 && Math.abs(r.top - cr.top) < 60 };
    })()`);
    R.demandSide = demandSide;
    await h.shot("05-demand-source-chip.png");
    assert(demandSide.chipText.indexOf("来源线索") === 0 && new RegExp(prep.dupCode).test(demandSide.chipText), "需求属性条显示「来源线索 " + prep.dupCode + "」（" + demandSide.chipText + "）");
    assert(demandSide.cursor === "pointer" && demandSide.chipH >= 18 && demandSide.chipH <= 34, "来源线索 chip 可点击、尺寸正常（高 " + demandSide.chipH + "px）");
    await h.evaluate(`document.querySelector(".modal-layer.demand-detail.open .lp-src-chip").click()`);
    await h.waitFor(`document.body.dataset.view === "leadpool" && !!document.querySelector(".lp-detail-layer.open #lpDetailTitle")`, "从需求跳到线索详情", 25000);
    await h.waitFor(`(() => { const p = document.getElementById("returnOrigin"); return !!(p && !p.hidden); })()`, "左下角返回入口", 8000);
    await sleep(400);
    const backPill = await h.evaluate(`(() => { const p = document.getElementById("returnOrigin"); const r = p.getBoundingClientRect(); return { text: p.innerText.replace(/\\s+/g, " ").trim(), visible: !p.hidden && r.width > 100 && r.bottom <= innerHeight + 1 && r.left >= 0 }; })()`);
    R.backPill = backPill;
    await h.shot("06-lead-from-demand-return.png");
    assert(/返回/.test(backPill.text) && /需求 DM-\d+/.test(backPill.text) && backPill.visible, "返回入口显示「返回 需求 DM-xxx」且在视口内（" + backPill.text + "）");
    await h.evaluate(`document.querySelector("#returnOrigin .return-origin-go").click()`);
    await h.waitFor(`document.body.dataset.view === "demands" && !!document.querySelector(".modal-layer.demand-detail.open #demandSourceLeadSlot .lp-src-chip")`, "返回需求详情并恢复", 25000);
    const pillGone = await h.evaluate(`(() => { const p = document.getElementById("returnOrigin"); return !p || p.hidden; })()`);
    assert(pillGone, "回到来源视图后返回入口自动收起");
    await h.evaluate(`(() => { const l = document.querySelector(".modal-layer.demand-detail.open"); const x = l && l.querySelector("[data-demand-close], .drawer-head [data-close], .drawer-close, [aria-label='关闭']"); if (x) x.click(); return true; })()`);
    await sleep(400);

    /* ---------- 6. 合并重复线索 ---------- */
    console.log("\n[6] 批量合并重复线索");
    await go(h, "leadpool", `!!document.getElementById("lpTabs")`);
    const mergePrep = await api(h, `
      const m1 = await API.post("/api/leads", { title: "E2E线索-待合并一 " + ${JSON.stringify(STAMP)}, sourceType: "内部" });
      const m2 = await API.post("/api/leads", { title: "E2E线索-待合并二 " + ${JSON.stringify(STAMP)}, sourceType: "内部" });
      return { m1: m1.id, m2: m2.id };
    `);
    await h.evaluate(`(() => { const b = document.querySelector('#lpTabs [data-lp-tab="triage"]'); if(b && !b.classList.contains("on")) b.click(); return true; })()`);
    await h.evaluate(`document.getElementById("lpRefresh").click()`);
    await h.waitFor(`!!${LEAD_ROW(mergePrep.m1)} && !!${LEAD_ROW(mergePrep.m2)}`, "合并测试线索出现在待梳理", 10000);
    await h.evaluate(`${LEAD_ROW(mergePrep.m1)}.querySelector('[data-lp-check]').click()`);
    await h.evaluate(`${LEAD_ROW(mergePrep.m2)}.querySelector('[data-lp-check]').click()`);
    await h.waitFor(`!document.getElementById("lpBulk").hidden`, "批量操作条");
    const bulk = await h.evaluate(`(() => ({ count: document.getElementById("lpSelCount").textContent.replace(/\\s+/g, " ").trim(), disabled: document.getElementById("lpBulkMerge").disabled }))()`);
    assert(/2/.test(bulk.count) && !bulk.disabled, "勾选 2 条出现批量条且可合并（" + bulk.count + "）");
    await h.evaluate(`document.getElementById("lpBulkMerge").click()`);
    await h.waitFor(`!!document.querySelector('.modal-layer.open input[name="lpMergeTarget"]')`, "合并弹窗");
    const mergeInfo = await h.evaluate(`(() => { const l = document.querySelector(".modal-layer.open"); return { radios: [...l.querySelectorAll('input[name="lpMergeTarget"]')].map(r => r.value), note: l.querySelector("#lpMergeNote").textContent.trim() }; })()`);
    assert(mergeInfo.radios.length === 2 && /1 条/.test(mergeInfo.note), "合并弹窗列出 2 条待合并线索并提示合并 1 条");
    await h.evaluate(`(() => { const r = document.querySelector('.modal-layer.open input[name="lpMergeTarget"][value="${mergePrep.m1}"]'); r.click(); return r.checked; })()`);
    await h.evaluate(`document.getElementById("lpMergeOk").click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open") && !${LEAD_ROW(mergePrep.m2)} && !!${LEAD_ROW(mergePrep.m1)}`, "合并完成：保留目标并移出被合并项", 15000);
    const mergedApi = await api(h, `const l = await API.get("/api/leads/" + ${JSON.stringify(mergePrep.m2)}); return { status: l.status, mergedIntoId: l.mergedIntoId, target: l.mergedInto && l.mergedInto.code };`);
    assert(mergedApi && mergedApi.status === "merged" && mergedApi.mergedIntoId === mergePrep.m1, "被合并线索状态为已合并并指向目标（" + (mergedApi && mergedApi.mergedIntoId) + "）");
    const bulkAfter = await h.evaluate(`(() => ({ count: document.getElementById("lpSelCount").textContent.replace(/\\s+/g, " ").trim(), mergeDisabled: document.getElementById("lpBulkMerge").disabled, clearDisabled: document.getElementById("lpBulkClear").disabled, checked: document.querySelectorAll("#lpBody input[data-lp-check]:checked").length }))()`);
    assert(/0/.test(bulkAfter.count) && bulkAfter.mergeDisabled && bulkAfter.clearDisabled && bulkAfter.checked === 0, "合并后选择清空、合并按钮禁用（" + bulkAfter.count + "）");

    /* ---------- 7. 不采纳 ---------- */
    console.log("\n[7] 不采纳线索");
    const rejPrep = await api(h, `const r = await API.post("/api/leads", { title: "E2E线索-不采纳测试 " + ${JSON.stringify(STAMP)}, sourceType: "内部", submitterName: "内部小王" }); return { rj: r.id };`);
    await h.evaluate(`document.getElementById("lpRefresh").click()`);
    await h.waitFor(`!!${LEAD_ROW(rejPrep.rj)}`, "不采纳测试线索出现在待梳理", 10000);
    await h.evaluate(`${LEAD_ROW(rejPrep.rj)}.querySelector('[data-lp-act="reject"]').click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #lpRejOk")`, "不采纳弹窗");
    const rejOtherInit = await h.evaluate(`(() => { const f = document.querySelector(".modal-layer.open #lpRejOtherField"); return { hidden: f.hidden, display: getComputedStyle(f).display }; })()`);
    assert(rejOtherInit.hidden && rejOtherInit.display === "none", "不采纳弹窗默认隐藏「补充原因」");
    await h.evaluate(`(() => { const s = document.querySelector(".modal-layer.open #lpRejReason"); s.value = "其他"; s.dispatchEvent(new Event("change", { bubbles: true })); return s.value; })()`);
    const rejOtherShown = await h.evaluate(`(() => { const f = document.querySelector(".modal-layer.open #lpRejOtherField"); return !f.hidden && !!f.querySelector("#lpRejOther") && document.activeElement === f.querySelector("#lpRejOther"); })()`);
    assert(rejOtherShown, "选择「其他」时显示补充原因并聚焦输入框");
    await h.evaluate(`(() => { const s = document.querySelector(".modal-layer.open #lpRejReason"); s.value = "与已有需求重复"; s.dispatchEvent(new Event("change", { bubbles: true })); return s.value; })()`);
    const rejOtherHidden = await h.evaluate(`document.querySelector(".modal-layer.open #lpRejOtherField").hidden`);
    assert(rejOtherHidden, "改回预设原因后再次隐藏「补充原因」");
    await h.evaluate(SET_VAL("#lpRejNote", "已有同类需求在评审"));
    await h.evaluate(`document.getElementById("lpRejOk").click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open") && !${LEAD_ROW(rejPrep.rj)}`, "不采纳成功并移出待梳理", 15000);
    await h.evaluate(`document.querySelector('#lpTabs [data-lp-tab="rejected"]').click()`);
    await h.waitFor(`!!${LEAD_ROW(rejPrep.rj)}`, "不采纳页签出现该线索", 10000);
    const rejRow = await h.evaluate(`(function(){ const r = ${LEAD_ROW(rejPrep.rj)}; return r ? r.innerText.replace(/\\s+/g, " ").trim().slice(0, 160) : ""; })()`);
    assert(/不采纳/.test(rejRow), "线索进入不采纳页签");
    await h.evaluate(`document.querySelector('#lpTabs [data-lp-tab="triage"]').click()`);
    await h.waitFor(`!!document.getElementById("lpBody")`, "回到待梳理页签");

    /* ---------- 8. 复制收集链接 ---------- */
    console.log("\n[8] 公开收集链接弹窗");
    await h.evaluate(`document.getElementById("lpCopyLink").click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #lpIntakeUrl")`, "收集链接弹窗");
    const linkUrl = await h.evaluate(`document.querySelector(".modal-layer.open #lpIntakeUrl").value`);
    R.linkUrl = linkUrl;
    await h.shot("07-intake-link-modal.png");
    assert(linkUrl === BASE + "/intake.html?ws=" + WS, "收集链接为 .../intake.html?ws=当前空间（" + linkUrl + "）");
    await h.evaluate(`document.querySelector(".modal-layer.open [data-lp-x]").click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open")`, "关闭收集链接弹窗");

    /* ---------- 9. 公开收集页 ---------- */
    console.log("\n[9] 公开收集页 intake.html：匿名提线索 + 申请账号 / 仅申请账号 / 无效链接");
    await h.goto(BASE + "/intake.html?ws=" + WS);
    await h.waitFor(`document.readyState === "complete" && !!document.getElementById("ikMain") && !document.getElementById("ikMain").hidden`, "收集页加载", 15000);
    const ikInfo = await h.evaluate(`(() => ({ wsName: document.getElementById("ikWsName").textContent.trim(), tabs: [...document.querySelectorAll(".ik-tabs button")].map(b => b.textContent.trim()), vw: innerWidth, cardW: Math.round(document.querySelector(".ik-card").getBoundingClientRect().width) }))()`);
    R.ikInfo = ikInfo;
    await h.shot("08-intake-lead.png");
    assert(ikInfo.wsName.length > 1 && ikInfo.wsName !== "—", "公开页显示提交目标空间名（" + ikInfo.wsName + "）");
    assert(ikInfo.tabs.join("|") === "提交线索|仅申请账号" && ikInfo.cardW <= 700, "公开页含两种模式且卡片宽度合适（" + ikInfo.cardW + "px）");
    /* 校验：勾选申请账号但未填邮箱 */
    await h.evaluate(SET_VAL("#ikTitle", leadPublicTitle));
    await h.evaluate(SET_VAL("#ikSubmitter", "E2E外部访客"));
    await h.evaluate(`document.getElementById("ikReqAccountWrap").click()`);
    await h.waitFor(`document.getElementById("ikReqAccount").checked`, "勾选同时申请账号");
    const reqTick = await h.evaluate(`(() => ({ mark: !document.getElementById("ikEmailReq").hidden, on: document.getElementById("ikReqAccountWrap").classList.contains("is-on") }))()`);
    assert(reqTick.mark && reqTick.on, "勾选申请账号后邮箱标星并高亮选项");
    await h.evaluate(`document.getElementById("ikLeadSubmit").click()`);
    await h.waitFor(`!document.getElementById("leadErr").hidden`, "申请账号缺邮箱提示", 5000);
    const leadErr = await h.evaluate(`document.getElementById("leadErrMsg").textContent.trim()`);
    assert(leadErr === "申请账号需要填写邮箱，审批通过后账号信息将发送到该邮箱", "未填邮箱时给出明确提示（" + leadErr + "）");
    const emailInvalid = await h.evaluate(`(() => { const f = document.getElementById("fIkEmail"), i = document.getElementById("ikEmail"); return f.classList.contains("invalid") && i.getAttribute("aria-invalid") === "true"; })()`);
    assert(emailInvalid, "缺邮箱时标红邮箱字段并标记 aria-invalid");
    await h.evaluate(SET_VAL("#ikEmail", reg1Email));
    const ikEmailCleared = await h.evaluate(`(() => { const f = document.getElementById("fIkEmail"), i = document.getElementById("ikEmail"); return !f.classList.contains("invalid") && !i.hasAttribute("aria-invalid") && document.getElementById("leadErr").hidden; })()`);
    assert(ikEmailCleared, "填写邮箱后移除校验态与错误提示");
    await h.evaluate(SET_VAL("#ikDesc", "公开页提交的补充说明"));
    await h.evaluate(SET_VAL("#ikCustomer", "外部客户"));
    await h.evaluate(`document.getElementById("ikLeadSubmit").click()`);
    await h.waitFor(`!document.getElementById("leadDone").hidden`, "线索提交成功面板", 12000);
    const leadDone = await h.evaluate(`(() => ({ code: document.getElementById("leadDoneCode").textContent.trim(), note: document.getElementById("leadDoneNote").innerText.replace(/\\s+/g, " ").trim(), noteHidden: document.getElementById("leadDoneNote").hidden, formHidden: document.getElementById("fLead").hidden, focus: document.activeElement && document.activeElement.id }))()`);
    R.leadDone = leadDone;
    await h.shot("09-intake-lead-done.png");
    assert(/^XS-\d+$/.test(leadDone.code) && leadDone.formHidden, "提交成功显示线索编号 " + leadDone.code);
    assert(leadDone.note.indexOf("账号申请已提交") === 0 && leadDone.note.indexOf(reg1Email) > 0 && leadDone.note.indexOf("初始密码") > 0, "成功提示说明账号申请与邮箱（" + leadDone.note + "）");
    assert(leadDone.focus === "leadDoneTitle", "提交成功后将焦点移到结果标题（" + leadDone.focus + "）");
    /* 再提交一条 → 校验态已清空 */
    await h.evaluate(`document.getElementById("leadAgain").click()`);
    await h.waitFor(`!document.getElementById("fLead").hidden`, "返回表单");
    const resetOk = await h.evaluate(`(() => ({ title: document.getElementById("ikTitle").value, invalid: document.querySelectorAll("#fLead .field.invalid").length, reqHidden: document.getElementById("ikEmailReq").hidden, checked: document.getElementById("ikReqAccount").checked }))()`);
    assert(resetOk.title === "" && resetOk.invalid === 0 && resetOk.reqHidden && !resetOk.checked, "「再提交一条」后表单、申请账号勾选与校验态已清空");
    /* 页签键盘切换 */
    await h.evaluate(`(() => { document.getElementById("ikTabLead").focus(); document.querySelector(".ik-tabs").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); return true; })()`);
    const tabK = await h.evaluate(`(() => ({ regOn: document.getElementById("ikTabReg").classList.contains("on"), focus: document.activeElement && document.activeElement.id, leadIdx: document.getElementById("ikTabLead").tabIndex, regIdx: document.getElementById("ikTabReg").tabIndex }))()`);
    assert(tabK.regOn && tabK.focus === "ikTabReg" && tabK.leadIdx === -1 && tabK.regIdx === 0, "页签支持左右方向键切换并同步 tabindex");
    /* 仅申请账号 */
    await h.evaluate(`document.getElementById("ikTabReg").click()`);
    await h.waitFor(`!document.getElementById("fReg").hidden`, "仅申请账号表单");
    await h.evaluate(SET_VAL("#ikRegName", "E2E外部注册"));
    await h.evaluate(SET_VAL("#ikRegEmail", reg2Email));
    await h.evaluate(SET_VAL("#ikRegNote", "来自合作方"));
    await h.shot("10-intake-reg.png");
    await h.evaluate(`document.getElementById("ikRegSubmit").click()`);
    await h.waitFor(`!document.getElementById("regDone").hidden`, "注册申请成功面板", 12000);
    const regDone = await h.evaluate(`(() => ({ email: document.getElementById("regDoneEmail").textContent.trim(), focus: document.activeElement && document.activeElement.id }))()`);
    await h.shot("11-intake-reg-done.png");
    assert(regDone.email === reg2Email, "注册申请成功显示邮箱（" + regDone.email + "）");
    assert(regDone.focus === "regDoneTitle", "注册申请成功后将焦点移到结果标题（" + regDone.focus + "）");
    /* 无效链接 */
    await h.goto(BASE + "/intake.html?ws=not-exist-ws");
    await h.waitFor(`!!document.getElementById("ikError") && !document.getElementById("ikError").hidden`, "无效链接错误态", 10000);
    const errView = await h.evaluate(`(() => ({ title: document.getElementById("ikErrTitle").textContent.trim(), mainHidden: document.getElementById("ikMain").hidden }))()`);
    await h.shot("12-intake-invalid.png");
    assert(errView.mainHidden && /无效/.test(errView.title), "无效链接显示错误态（" + errView.title + "）");

    /* ---------- 10. 注册申请审批 ---------- */
    console.log("\n[10] 注册申请审批：通过显示一次性初始密码 / 拒绝");
    await h.goto(BASE + "/#/leadpool");
    await h.waitFor(`document.body && document.body.dataset.view === "leadpool" && !!document.querySelector("#lpTabs .lp-tab[data-lp-tab=\\"registrations\\"]")`, "回到线索池", 25000);
    await h.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "初始化", 30000);
    const regs = await api(h, `const p = await API.get("/api/leads/registrations", { status: "pending", limit: 50 }); return (p.items || []).map(x => ({ id: x.id, email: x.email, name: x.name, leadId: x.leadId, leadCode: x.leadCode, createdAt: x.createdAt }));`);
    const reg1 = (regs || []).find(x => x.email === reg1Email);
    const reg2 = (regs || []).find(x => x.email === reg2Email);
    R.regs = { count: (regs || []).length, reg1: !!reg1, reg2: !!reg2 };
    assert(reg1 && reg1.leadCode, "公开页提交的申请进入待审批并关联线索（" + (reg1 && reg1.leadCode) + "）");
    assert(reg2 && !reg2.leadId, "仅申请账号的申请无关联线索");
    const summary = await api(h, `return await API.get("/api/leads/summary");`);
    assert(summary && summary.pendingRegistrations >= 2, "顶部待审批计数包含新申请（" + (summary && summary.pendingRegistrations) + "）");
    await h.evaluate(`document.querySelector('#lpTabs [data-lp-tab="registrations"]').click()`);
    await h.waitFor(`!!document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg1.id}"]')`, "注册申请列表加载");
    await sleep(300);
    await h.shot("13-reg-list.png");
    const regRowMeta = await h.evaluate(`(() => { const r = document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg1.id}"]'); return { text: r.innerText.replace(/\\s+/g, " ").trim().slice(0, 200), hasLeadBtn: !!r.querySelector("[data-reg-lead]") }; })()`);
    assert(regRowMeta.hasLeadBtn && /关联线索 XS-\d+/.test(regRowMeta.text), "申请行显示关联线索入口");
    const regTabHiddenSrc = await h.evaluate(`(() => ({ srcHidden: getComputedStyle(document.getElementById("lpSource")).display === "none", searchHidden: getComputedStyle(document.querySelector(".lp-search")).display === "none", newHidden: getComputedStyle(document.getElementById("lpNew")).display === "none", regBarShown: !document.getElementById("lpRegBar").hidden }))()`);
    assert(regTabHiddenSrc.srcHidden && regTabHiddenSrc.searchHidden && regTabHiddenSrc.newHidden && regTabHiddenSrc.regBarShown, "注册申请页签隐藏线索筛选、搜索与登记按钮，显示申请状态页签");
    await h.evaluate(`document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg1.id}"] [data-reg-approve]').click()`);
    await h.waitFor(`!!document.querySelector("#dlgConfirm.open")`, "审批确认框");
    const confirmMsg = await h.evaluate(`document.getElementById("dlgConfirmMsg").innerText`);
    assert(confirmMsg.indexOf("初始密码") >= 0, "确认框说明会生成初始密码并发送邮箱");
    await h.evaluate(`document.getElementById("dlgConfirmOk").click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #lpInitPwd")`, "审批结果弹窗（初始密码）", 15000);
    await sleep(300);
    const approveRes = await h.evaluate(`(() => { const l = document.querySelector(".modal-layer.open"); const pwd = l.querySelector("#lpInitPwd").textContent.trim(); return { pwd, hasPwd: pwd.length >= 8, text: l.innerText.replace(/\\s+/g, " ").trim(), warn: !!l.querySelector(".lp-result-note.is-warn"), copyBtn: !!l.querySelector("#lpInitPwdCopy") }; })()`);
    R.approveRes = { pwdLen: approveRes.pwd.length, warn: approveRes.warn };
    await h.shot("14-reg-approve-result.png");
    assert(approveRes.hasPwd && approveRes.copyBtn, "审批结果展示一次性初始密码与复制按钮（长度 " + approveRes.pwd.length + "）");
    assert(/账号已开通/.test(approveRes.text) && approveRes.warn, "未配置 SMTP 时提示密码仅本次展示、需另行告知");
    await h.pressEsc();
    await sleep(250);
    const stillOpen = await h.evaluate(`!!document.querySelector(".modal-layer.open #lpInitPwd")`);
    assert(stillOpen, "初始密码弹窗按 Esc 不会误关（需点「知道了」或关闭）");
    await h.evaluate(`document.querySelector(".modal-layer.open [data-lp-x]").click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open")`, "关闭审批结果");
    await h.evaluate(`document.querySelector('#lpRegBar [data-lp-reg-status="approved"]').click()`);
    await h.waitFor(`!!document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg1.id}"]')`, "已通过页签出现该申请", 10000);
    const approvedRow = await h.evaluate(`document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg1.id}"]').innerText.replace(/\\s+/g, " ").trim()`);
    assert(/已通过/.test(approvedRow) && /登录名/.test(approvedRow) && /邮件未发送/.test(approvedRow), "已通过行显示登录名与邮件未发送（" + approvedRow.slice(0, 120) + "）");
    /* 拒绝另一条 */
    await h.evaluate(`document.querySelector('#lpRegBar [data-lp-reg-status="pending"]').click()`);
    await h.waitFor(`!!document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg2.id}"]')`, "待审批页签含第二条申请", 10000);
    await h.evaluate(`document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg2.id}"] [data-reg-reject]').click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #lpRegRejOk")`, "拒绝申请弹窗");
    await h.evaluate(SET_VAL("#lpRegRejNote", "暂不对接外部账号，可通过收集页继续反馈"));
    await h.evaluate(`document.getElementById("lpRegRejOk").click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open") && !document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg2.id}"]')`, "拒绝成功并移出待审批", 15000);
    await h.evaluate(`document.querySelector('#lpRegBar [data-lp-reg-status="rejected"]').click()`);
    await h.waitFor(`!!document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg2.id}"]')`, "已拒绝页签出现该申请", 10000);
    const rejectedRow = await h.evaluate(`document.querySelector('#lpBody .lp-reg-row[data-reg-row="${reg2.id}"]').innerText.replace(/\\s+/g, " ").trim()`);
    assert(/已拒绝/.test(rejectedRow) && /暂不对接外部账号/.test(rejectedRow), "已拒绝行显示申请与处理说明");

    /* ---------- 11. ⌘K 记一条 → 业务线索 ---------- */
    console.log("\n[11] ⌘K 记一条：切换到业务线索");
    await go(h, "leadpool", `!!document.getElementById("btnQuickCapture")`);
    await h.evaluate(`document.getElementById("btnQuickCapture").click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #paletteCapture") && !document.getElementById("paletteCapture").hidden`, "快速记录面板", 10000);
    const capTargets = await h.evaluate(`(() => ({ targets: [...document.querySelectorAll("#capTarget [data-cap-target]")].map(b => ({ k: b.dataset.capTarget, t: b.textContent.trim(), on: b.getAttribute("aria-pressed") })), hidden: document.getElementById("capTarget").hidden, ph: document.getElementById("paletteInput").placeholder }))()`);
    assert(capTargets.targets.length === 2 && capTargets.targets[0].on === "true" && !/线索/.test(capTargets.ph), "记一条默认仍为定时提醒（" + capTargets.ph + "）");
    await h.evaluate(`document.querySelector('#capTarget [data-cap-target="lead"]').click()`);
    await h.waitFor(`document.querySelector('#capTarget [data-cap-target="lead"]').getAttribute("aria-pressed") === "true"`, "切换到业务线索");
    const capLead = await h.evaluate(`(() => ({ ph: document.getElementById("paletteInput").placeholder, ex: document.getElementById("capExamples").innerText.replace(/\\s+/g, " ").trim() }))()`);
    assert(/线索/.test(capLead.ph), "切到业务线索后占位符提示线索（" + capLead.ph + "）");
    const longText = ("E2E快捷长线索-" + STAMP + " 客户希望列表支持冻结首列并记住列宽与排序，").padEnd(140, "补");
    await h.evaluate(SET_VAL("#paletteInput", longText));
    await h.waitFor(`document.getElementById("capPreview").innerText.indexOf("将登记为线索") >= 0`, "线索预览", 5000);
    const capPrev = await h.evaluate(`(() => ({ bar: document.getElementById("parseBar").innerText.replace(/\\s+/g, " ").trim(), prev: document.getElementById("capPreview").innerText.replace(/\\s+/g, " ").trim() }))()`);
    assert(/业务线索/.test(capPrev.bar) && /待梳理/.test(capPrev.bar) && /将登记为线索/.test(capPrev.prev) && /补充说明/.test(capPrev.prev), "预览标明登记为线索（" + capPrev.bar + "）且超长内容提示进补充说明");
    await h.shot("15-capture-lead.png");
    await h.evaluate(`document.getElementById("capSave").click()`);
    await h.waitFor(`!!document.querySelector("#capSuccess") && !document.getElementById("capSuccess").hidden`, "线索保存成功卡片", 12000);
    const capDone = await h.evaluate(`(() => { const s = document.getElementById("capSuccess"); return { text: s.innerText.replace(/\\s+/g, " ").trim(), targetHidden: document.getElementById("capTarget").hidden, go: !!s.querySelector('[data-cap-go="leadpool"]') }; })()`);
    await h.shot("16-capture-lead-done.png");
    assert(/记下线索 XS-\d+/.test(capDone.text) && capDone.go && capDone.targetHidden, "成功卡片显示线索编号与「去线索池」");
    await h.evaluate(`document.querySelector('#capSuccess [data-cap-go="leadpool"]').click()`);
    await h.waitFor(`!document.querySelector(".modal-layer.open") && document.body.dataset.view === "leadpool" && !!document.querySelector('#lpTabs [data-lp-tab="triage"].on')`, "从成功卡片进入线索池待梳理页签", 10000);
    await h.waitFor(`[...document.querySelectorAll("#lpBody .lp-title")].some(b => b.textContent.indexOf(${JSON.stringify("E2E快捷长线索-" + STAMP)}) === 0)`, "快捷线索出现在待梳理", 15000);
    const quickDetail = await api(h, `const p = await API.get("/api/leads", { status: "triage", q: ${JSON.stringify("E2E快捷长线索-" + STAMP)}, limit: 5 }); const it = (p.items || [])[0]; return it ? { title: it.title, desc: it.description, sourceType: it.sourceType } : null;`);
    R.quickDetail = quickDetail;
    assert(quickDetail && quickDetail.title === longText.slice(0, 120) && quickDetail.desc === longText && quickDetail.sourceType === "内部", "快捷线索标题截取 120 字、完整原文进补充说明");
    /* 提醒路径回归：切回定时提醒，预览仍按提醒解析 */
    await h.evaluate(`document.getElementById("btnQuickCapture").click()`);
    await h.waitFor(`!!document.querySelector(".modal-layer.open #paletteCapture") && !document.getElementById("paletteCapture").hidden`, "快速记录面板（回归）", 10000);
    const prevTarget = await h.evaluate(`document.querySelector('#capTarget [data-cap-target="reminder"]').getAttribute("aria-pressed")`);
    await h.evaluate(`document.querySelector('#capTarget [data-cap-target="reminder"]').click()`);
    await h.evaluate(SET_VAL("#paletteInput", "明天下午三点提醒我开评审会"));
    await h.waitFor(`document.getElementById("capPreview").innerText.replace(/\\s+/g, " ").trim().length > 0`, "提醒预览", 5000);
    const remPrev = await h.evaluate(`(() => ({ bar: document.getElementById("parseBar").innerText.replace(/\\s+/g, " ").trim(), prev: document.getElementById("capPreview").innerText.replace(/\\s+/g, " ").trim() }))()`);
    assert(/个人提醒/.test(remPrev.bar) && /开评审会/.test(remPrev.prev) && !/将登记为线索/.test(remPrev.prev), "切回定时提醒后仍按提醒解析（" + remPrev.bar + " / " + remPrev.prev.slice(0, 30) + "）");
    await h.pressEsc();
    await h.waitFor(`!document.querySelector(".modal-layer.open #paletteCapture") || document.getElementById("paletteCapture").hidden`, "关闭快速记录面板", 6000);

    /* ---------- 12. 成员视角 + 登录页提示 ---------- */
    console.log("\n[12] 成员视角：不可见注册申请审批；登录页提示");
    await m.goto(BASE + "/login.html");
    await m.waitFor(`document.readyState === "complete" && !!document.getElementById("btnLogin")`, "登录页");
    const loginHint = await m.evaluate(`document.body.innerText.indexOf("线索收集链接") >= 0 && document.body.innerText.indexOf("无需登录") >= 0`);
    assert(loginHint, "登录页展示线索收集链接提示");
    await loginAs(m, "leadtest001", "JzdEgVhcxpN4");
    await go(m, "leadpool", `!!document.getElementById("lpTabs")`);
    try {
      await m.waitFor(`!!document.querySelector("#lpBody .lp-row")`, "成员线索列表", 15000);
    } catch (e) {
      console.log("  [debug] 成员列表状态：" + JSON.stringify(await m.evaluate(`({ view: document.body.dataset.view, hash: location.hash, body: document.getElementById("lpBody") ? document.getElementById("lpBody").innerText.replace(/\\s+/g, " ").slice(0, 200) : "no #lpBody", err: (document.querySelector(".hg-view-error") || {}).innerText || "", tabs: [...document.querySelectorAll("#lpTabs .lp-tab")].map(b => b.textContent.trim()) })`)));
      console.log("  [debug] 成员控制台错误：" + JSON.stringify(m.errors.slice(0, 5)) + " 4xx:" + JSON.stringify(m.bad.slice(0, 5)));
      throw e;
    }
    const mView = await m.evaluate(`(() => ({
      tabs: [...document.querySelectorAll("#lpTabs .lp-tab")].map(b => b.dataset.lpTab),
      regRows: document.querySelectorAll(".lp-reg-row").length,
      approveBtns: document.querySelectorAll("[data-reg-approve],[data-reg-reject]").length,
      hasNew: !!document.getElementById("lpNew"), hasCopy: !!document.getElementById("lpCopyLink"),
      navOn: !!document.querySelector('.nav-item[data-view="leadpool"].on')
    }))()`);
    R.mView = mView;
    await m.shot("17-member-leadpool.png");
    assert(!mView.tabs.includes("registrations") && mView.regRows === 0 && mView.approveBtns === 0, "普通成员看不到「注册申请」页签与审批按钮");
    assert(mView.hasNew && mView.hasCopy && mView.navOn, "普通成员可登记线索、复制收集链接");

    console.log("\n== 结果：" + (failed === 0 ? "全部通过" : failed + " 项失败"));
    if (h.errors.length) console.log("控制台错误（admin）:", JSON.stringify(h.errors.slice(0, 10)));
    if (m.errors.length) console.log("控制台错误（member）:", JSON.stringify(m.errors.slice(0, 10)));
    if (h.bad.length) console.log("4xx/5xx API（admin）:", JSON.stringify(h.bad.slice(0, 10)));
    if (m.bad.length) console.log("4xx/5xx API（member）:", JSON.stringify(m.bad.slice(0, 10)));
    console.log("R=" + JSON.stringify(R));
    if (h.errors.length || m.errors.length) failed++;
    process.exitCode = failed === 0 ? 0 : 1;
  } catch (e) {
    console.log("E2E 异常：" + (e && e.stack || e));
    if (h.errors.length) console.log("控制台错误（admin）:", JSON.stringify(h.errors.slice(0, 10)));
    if (h.bad.length) console.log("4xx/5xx API（admin）:", JSON.stringify(h.bad.slice(0, 10)));
    console.log("R=" + JSON.stringify(R));
    process.exitCode = 2;
  } finally {
    h.close(); m.close();
  }
})();
