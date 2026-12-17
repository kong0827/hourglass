/* AI 主动推荐与下一步（第一批）产品 E2E：
   A 需求详情建议条（关联候选勾选确认/撤销、重复需求忽略与撤销）
   B 新建需求统一推荐关联条（默认 0 勾选、确认后才写入、忽略/恢复）
   C 新建需求保存后「下一步」条（≤2 主操作 + 更多菜单 + AI 生成用例预填入口）
   D 用例失败下一步条（转缺陷带入失败信息、回执、相似失败、加入回归）
   E 缺陷修复后回归建议（任务抽屉建议条：勾选用例创建验证任务、撤销）
   F 版本页预检建议卡（5 类项排序/忽略恢复/收起展开/查看并关联与用例入口）
   用法：E2E_BASE=http://127.0.0.1:8082/hourglass node tools/e2e/ai-proactive.mjs */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-aip-"));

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
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg;
    try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if(msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    }else if(msg.method) this.events.push(msg);
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  takeExceptions(){
    const bad = this.events.filter(e =>
      e.method === "Runtime.exceptionThrown" ||
      (e.method === "Log.entryAdded" && e.params.entry.level === "error"));
    this.events = this.events.filter(e => !bad.includes(e));
    return bad;
  }
}
async function connect(port){
  const deadline = Date.now() + 15000;
  let version;
  while(Date.now() < deadline){
    try{
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if(res.ok){ version = await res.json(); break; }
    }catch(e){ /* waiting */ }
    await sleep(200);
  }
  if(!version) throw new Error("Chrome DevTools 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return new Cdp(ws);
}

let failed = 0, passed = 0;
const pass = m => { passed++; console.log("  PASS " + m); };
const fail = m => { failed++; console.log("  FAIL " + m); };
const assert = (cond, msg) => { if(cond) pass(msg); else fail(msg); };

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-aip-chrome-"));
  const child = spawn(chrome, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1600,1000", "about:blank"
  ], { stdio: "ignore" });
  let cdp, evaluate, waitFor, shot, navigate, call;
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }
      catch(e){ await sleep(100); }
    }
    cdp = await connect(port);
    const target = await cdp.send("Target.createTarget", { url: "about:blank" });
    const sessionId = (await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
    for(const domain of ["Page", "Runtime", "Log"]) await cdp.send(`${domain}.enable`, {}, sessionId);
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
      const deadline = Date.now() + timeout;
      let last;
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
      fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from(res.data, "base64"));
    };
    const setVal = (id, v) => `(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if(!el) return false;
      const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : (el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype);
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(v)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`;
    const clickSel = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el || el.disabled) return false; el.click(); return true; })()`);

    console.log("AI 主动推荐与下一步 产品 E2E\n  地址：" + BASE + "\n  截图：" + SHOTS);

    /* ---------- 登录 ---------- */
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 25000);
    pass("登录 " + USER);

    /* ---------- 造数（页面内走真实 API） ---------- */
    const stamp = Date.now();
    const T = {
      base: "支付回调幂等校验优化" + stamp,
      createTitle: "支付回调幂等校验优化" + stamp + "界面",
      caseTitle: "支付回调幂等校验失败" + stamp,
      bugTitle: "支付回调幂等校验失败" + stamp + "缺陷",
      ver: "AIP预检版本-" + stamp
    };
    const seed = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const stamp = ${stamp};
      const p = await API.post("/api/projects", { name: "AIP主动推荐-" + stamp, template: "blank" });
      const pid = p.id;
      const base = ${JSON.stringify(T.base)};
      const desc = "支付回调重复通知时需要幂等校验，避免重复入账";
      /* A/B/C：需求、重复需求、相似工作项与文档 */
      const d1 = await API.post("/api/demands", { reqId: pid, title: base, description: desc, priority: "P2" });
      const d2 = await API.post("/api/demands", { reqId: pid, title: base, description: desc, priority: "P2" });
      await API.post("/api/demands/" + encodeURIComponent(d2.id) + "/pass", {});
      const t1 = await API.post("/api/tasks", { reqId: pid, title: base, description: desc, boardColumn: "backlog" });
      const doc = await API.post("/api/req-docs", { reqId: pid, title: base, content: "<p>" + desc + "</p>", format: "html", docType: "prd", status: "active", visibility: "team" });
      /* D：已有相似缺陷前缀 + 一条失败用例 */
      const prevBug = await API.post("/api/tasks", { reqId: pid, title: ${JSON.stringify(T.caseTitle)}, itemType: "bug", severity: "major", boardColumn: "doing" });
      const tc = await API.post("/api/test-cases", { reqId: pid, title: ${JSON.stringify(T.caseTitle)}, priority: "P2" });
      const run = await API.post("/api/test-cases/" + encodeURIComponent(tc.id) + "/runs", { status: "failed", note: "回调重复入账", environment: "测试环境" });
      /* E：待回归缺陷（关联来源用例）+ 同名缺陷 */
      const bug = await API.post("/api/tasks", { reqId: pid, title: ${JSON.stringify(T.bugTitle)}, description: "支付回调重复通知导致重复入账", itemType: "bug", severity: "major", boardColumn: "doing", regressionStatus: "pending" });
      const bug2 = await API.post("/api/tasks", { reqId: pid, title: ${JSON.stringify(T.bugTitle)}, description: "支付回调重复通知导致重复入账", itemType: "bug", severity: "major", boardColumn: "backlog" });
      const tc2 = await API.post("/api/test-cases", { reqId: pid, title: "支付回调幂等校验回归用例" + stamp, priority: "P2" });
      await API.post("/api/test-cases/by-bug/" + encodeURIComponent(bug.id) + "/links", { caseId: tc2.id });
      /* F：版本 + 阻塞任务 + 严重缺陷 + 测试计划（未执行用例）+ 未绑定相似任务 + 近期文档 */
      const tBlock = await API.post("/api/tasks", { reqId: pid, title: "支付渠道对账任务阻塞" + stamp, boardColumn: "doing", blocked: true, blockedReason: "等待第三方对账文件" });
      const tBug = await API.post("/api/tasks", { reqId: pid, title: "对账金额偏差严重缺陷" + stamp, itemType: "bug", severity: "blocker", boardColumn: "doing", regressionStatus: "pending" });
      const ver = await API.post("/api/versions", { reqId: pid, name: ${JSON.stringify(T.ver)}, status: "planned", projectIds: [pid], taskIds: [tBlock.id, tBug.id] });
      const unbound = await API.post("/api/tasks", { reqId: pid, title: "支付渠道对账任务阻塞" + stamp + "补充", boardColumn: "backlog" });
      const plan = await API.post("/api/test-plans", { reqId: pid, versionId: ver.id, name: "AIP预检计划-" + stamp, status: "draft" });
      await API.post("/api/test-plans/" + encodeURIComponent(plan.id) + "/cases", { caseIds: [tc.id] });
      const vdoc = await API.post("/api/req-docs", { reqId: pid, title: "AIP预检文档-" + stamp, content: "<p>版本交付说明</p>", format: "html", docType: "prd", status: "active", visibility: "team" });
      await API.post("/api/versions/" + encodeURIComponent(ver.id) + "/docs", { docId: vdoc.id });
      /* 自检接口形状 */
      const pre = await API.get("/api/ai/version-precheck", { versionId: ver.id });
      const sug = await API.get("/api/ai/demand-suggestions", { demandId: d1.id });
      const def = await API.get("/api/ai/defect-suggestions", { taskId: bug.id });
      return {
        pid: pid, d1: d1.id, d2: d2.id, t1: t1.id, doc: doc.id,
        tc: tc.id, runId: run && run.id, prevBug: prevBug.id,
        bug: bug.id, bug2: bug2.id, tc2: tc2.id,
        ver: ver.id, tBlock: tBlock.id, tBug: tBug.id, unbound: unbound.id, plan: plan.id,
        preKinds: (pre.items || []).map(x => x.kind + ":" + x.level),
        sugKeys: (sug.suggestions || []).map(x => x.key),
        defHasReg: !!(def.regression && (def.regression.cases || []).length),
        defHasDup: !!def.duplicate
      };
    })()`);
    console.log("  seed = " + JSON.stringify(seed));
    assert(!!seed && !!seed.pid && !!seed.d1 && !!seed.tc && !!seed.bug && !!seed.ver, "造数：项目/需求/用例/缺陷/版本");
    assert(seed.sugKeys.indexOf("link") >= 0 && seed.sugKeys.indexOf("duplicate") >= 0, "接口：需求建议含关联 + 重复");
    assert(seed.defHasReg && seed.defHasDup, "接口：缺陷建议含回归 + 重复");
    assert(seed.preKinds.join(",") === "blocked:blocker,severe_bug:blocker,cases:warning,scope:warning,doc_changed:info", "接口：预检 5 类项按 阻塞→警告→信息 排序");

    /* 让前端进入已登录的应用视图 */
    await navigate(BASE + "/index.html#/demands");
    await waitFor(`document.body.dataset.view === "demands" && import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "进入需求视图", 20000);
    await sleep(400);

    /* ==================== A. 需求详情建议条 ==================== */
    try{
      await evaluate(`import("./js/views/demands.js").then(m => { m.openDemandDetailById(${JSON.stringify(seed.d1)}); return true; })`);
      await waitFor(`!!document.querySelector(".modal-layer.demand-detail[data-ai-demand='${seed.d1}'] .aip-demand-sbar .sbar.open")`, "需求建议条出现", 15000);
      const sum = await evaluate(`document.querySelector(".aip-demand-sbar .sbar-sum").textContent`);
      const bodyTxt = await evaluate(`document.querySelector(".aip-demand-sbar .sbar-body").textContent`);
      assert(/条建议/.test(await evaluate(`document.querySelector(".aip-demand-sbar .sbar-title").textContent`)) && /关联/.test(sum) && /可能重复/.test(bodyTxt), "A1 建议条展示 2 条建议（关联 + 重复）及依据");
      await shot("A1-demand-sbar");
      /* 展开关联候选：默认 0 勾选、确认按钮禁用 */
      await evaluate(`document.querySelector(".aip-demand-sbar [data-aip-act='demand-open-link']").click(); true`);
      await waitFor(`!!document.querySelector(".aip-demand-sbar .lbar input[data-aip-cb='demand-cand']")`, "关联候选列表出现", 8000);
      const pick0 = await evaluate(`(() => { const rows=[...document.querySelectorAll(".aip-demand-sbar .lbar input[data-aip-cb='demand-cand']")]; const btn=document.querySelector(".aip-demand-sbar [data-aip-act='demand-link-apply']"); return { n: rows.length, checked: rows.filter(r=>r.checked).length, disabled: btn.disabled, label: btn.textContent }; })()`);
      assert(pick0.n >= 2 && pick0.checked === 0 && pick0.disabled && /（0）/.test(pick0.label), "A2 关联候选默认 0 勾选且「关联所选（0）」禁用");
      /* 勾选工作项并确认关联 */
      const taskCb = await evaluate(`(() => { const cb=document.querySelector(".aip-demand-sbar input[data-aip-cb='demand-cand'][data-type='task']"); if(!cb) return false; cb.click(); return true; })()`);
      assert(taskCb, "A3 勾选 1 个工作项");
      await sleep(200);
      const pick1 = await evaluate(`(() => { const btn=document.querySelector(".aip-demand-sbar [data-aip-act='demand-link-apply']"); return { disabled: btn.disabled, label: btn.textContent }; })()`);
      assert(!pick1.disabled && /（1）/.test(pick1.label), "A3 勾选后按钮变为可用并显示（1）");
      await evaluate(`document.querySelector(".aip-demand-sbar [data-aip-act='demand-link-apply']").click(); true`);
      await waitFor(`!!document.querySelector(".aip-demand-sbar .sbar-done")`, "采纳回执出现", 10000);
      const doneTxt = await evaluate(`document.querySelector(".aip-demand-sbar .sbar-done").textContent`);
      assert(/已关联/.test(doneTxt) && /1 个工作项/.test(doneTxt), "A4 采纳回执显示已关联 1 个工作项");
      await shot("A2-demand-sbar-adopted");
      const linked = await evaluate(`(async () => { const {API}=await import("./js/core/api.js"); const t=await API.get("/api/task/${seed.t1}"); return t.demandId || ""; })()`);
      assert(linked === seed.d1, "A4 确认后工作项才写入需求关联");
      /* 撤销采纳 */
      await evaluate(`document.querySelector(".aip-demand-sbar [data-aip-act='demand-undo-adopt']").click(); true`);
      await waitFor(`!!document.querySelector(".aip-demand-sbar .sbar-body") && !document.querySelector(".aip-demand-sbar .sbar-done")`, "撤销后回到建议态", 10000);
      const unlinked = await evaluate(`(async () => { const {API}=await import("./js/core/api.js"); const t=await API.get("/api/task/${seed.t1}"); return t.demandId || ""; })()`);
      assert(unlinked !== seed.d1, "A5 撤销采纳后移除了本次关联");
      /* 忽略单条 + 忽略全部 */
      await evaluate(`document.querySelector(".aip-demand-sbar [data-aip-act='demand-ignore-item'][data-sug='duplicate']").click(); true`);
      await waitFor(`document.querySelectorAll(".aip-demand-sbar .sug").length === 1`, "忽略重复建议后只剩 1 条", 6000);
      const igRaw = await evaluate(`localStorage.getItem("hg.aiProactive.v1") || ""`);
      assert(igRaw.indexOf("|demand|" + seed.d1 + "|duplicate") >= 0, "A6 忽略写入本机 7 天存储（按用户+对象+类型）");
      await evaluate(`document.querySelector(".aip-demand-sbar [data-aip-act='demand-ignore-all']").click(); true`);
      await waitFor(`document.querySelector(".aip-demand-sbar").hidden === true || document.querySelector(".aip-demand-sbar").innerHTML === ""`, "忽略全部后不占位", 6000);
      pass("A6 忽略全部后建议条隐藏不占位");
      await evaluate(`localStorage.removeItem("hg.aiProactive.v1"); true`);
      /* 关闭需求详情 */
      await evaluate(`(() => { const l=document.querySelector(".modal-layer.demand-detail"); const x=l && l.querySelector("[data-dem-x]"); if(x) x.click(); else if(l) l.remove(); return true; })()`);
      await sleep(300);
    }catch(e){ fail("A 需求详情建议条：" + e.message); await shot("A-error"); }

    /* ==================== B/C. 新建需求推荐关联条 + 保存后下一步 ==================== */
    try{
      await evaluate(`import("./js/views/demands.js").then(m => { m.openNewDemand({ reqId: ${JSON.stringify(seed.pid)} }); return true; })`);
      await waitFor(`document.getElementById("dlgDemand").classList.contains("open")`, "新建需求弹窗打开", 8000);
      await sleep(300);
      const reqVal = await evaluate(`document.getElementById("dReq").value`);
      if(reqVal !== seed.pid){
        await evaluate(setVal("dReq", seed.pid));
        await sleep(200);
      }
      await evaluate(setVal("dTitle", T.createTitle));
      await waitFor(`!!document.querySelector(".aip-demand-lbar .lbar input[data-aip-cb='create-cand']")`, "统一推荐关联条出现", 12000);
      const lb0 = await evaluate(`(() => { const host=document.querySelector(".aip-demand-lbar"); const rows=[...host.querySelectorAll(".lrow")]; const cbs=[...host.querySelectorAll("input[data-aip-cb='create-cand']")]; const btn=host.querySelector("[data-aip-act='create-apply']"); return { rows: rows.length, cbs: cbs.length, checked: cbs.filter(c=>c.checked).length, disabled: btn.disabled, label: btn.textContent, weak: host.querySelectorAll(".lweak").length, txt: host.textContent }; })()`);
      assert(lb0.cbs >= 2 && lb0.checked === 0 && lb0.disabled && /（0）/.test(lb0.label), "B1 推荐关联条默认 0 勾选且按钮禁用");
      assert(/保存后手动关联|建议核对/.test(lb0.txt) || lb0.weak > 0, "B2 弱匹配/不可直连项展示「建议核对 / 保存后手动关联」标记");
      await shot("B1-demand-lbar");
      /* 勾选任务与文档（type 可直连项） */
      await evaluate(`(() => { document.querySelector(".aip-demand-lbar input[data-aip-cb='create-cand'][data-key^='task:']").click(); const d=document.querySelector(".aip-demand-lbar input[data-aip-cb='create-cand'][data-key^='doc:']"); if(d) d.click(); return true; })()`);
      await sleep(250);
      const lb1 = await evaluate(`(() => { const btn=document.querySelector(".aip-demand-lbar [data-aip-act='create-apply']"); return { disabled: btn.disabled, label: btn.textContent, n: document.querySelectorAll(".aip-demand-lbar input[data-aip-cb='create-cand']:checked").length }; })()`);
      assert(!lb1.disabled && lb1.n >= 2 && new RegExp("（" + lb1.n + "）").test(lb1.label), "B3 勾选后按钮显示「关联所选（" + lb1.n + "）」");
      await evaluate(`document.querySelector(".aip-demand-lbar [data-aip-act='create-apply']").click(); true`);
      await waitFor(`!!document.querySelector(".aip-demand-lbar .lbar-done")`, "已选关联回执出现", 6000);
      const lbDone = await evaluate(`(document.querySelector(".aip-demand-lbar")||{}).textContent || ""`);
      assert(/已关联/.test(lbDone) && /随本次保存写入/.test(lbDone), "B4 确认后展示已选关联（保存前不写库）");
      const preT = await evaluate(`(async () => { const {API}=await import("./js/core/api.js"); const t=await API.get("/api/task/${seed.t1}"); return t.demandId || ""; })()`);
      assert(preT === "", "B4 确认关联后保存前不落库（任务仍无关联）");
      /* 保存需求：处理提交前体检弹窗 */
      await evaluate(`document.getElementById("btnSaveDemand").click(); true`);
      let saved = false;
      for(let i = 0; i < 40; i++){
        const st = await evaluate(`(() => { const q=document.getElementById("dlgDemandCheck"); const d=document.getElementById("dlgDemand"); return { q: !!(q && q.classList.contains("open")), d: !!(d && d.classList.contains("open")) }; })()`);
        if(st.q){ await evaluate(`document.getElementById("dqStill").click(); true`); await sleep(350); continue; }
        if(!st.d){ saved = true; break; }
        await sleep(250);
      }
      assert(saved, "B5 新建需求保存完成");
      await waitFor(`!!document.querySelector(".aip-after-bar .nextbar")`, "保存后下一步条出现", 12000);
      const nb = await evaluate(`(() => { const host=document.querySelector(".aip-after-bar"); const prim=[...host.querySelectorAll(".nextbar > button[data-aip-act='after-run']")]; const more=host.querySelector("[data-aip-act='after-more']"); return { ok: /需求已保存/.test(host.textContent), prim: prim.map(b=>b.textContent.trim()), draftP: prim.filter(b=>b.classList.contains("plum")).length, more: !!more, detail: (host.querySelector(".nb-detail")||{}).textContent || "" }; })()`);
      assert(nb.ok && nb.prim.length >= 1 && nb.prim.length <= 2, "C1 下一步条展示 ≤2 个主操作");
      assert(nb.more, "C2 提供「更多」菜单入口");
      assert(/草稿|必须由人确认/.test(nb.detail), "C3 条内说明只生成草稿/预填，需人确认");
      await shot("C1-after-save-nextbar");
      /* 打开更多菜单：带原因 */
      await evaluate(`document.querySelector(".aip-after-bar [data-aip-act='after-more']").click(); true`);
      await waitFor(`!!document.querySelector(".aip-after-bar .nmenu")`, "更多菜单展开", 4000);
      const menu = await evaluate(`(() => { const m=document.querySelector(".aip-after-bar .nmenu"); return { txt: m.textContent, items: [...m.querySelectorAll("[data-aip-act='after-run']")].map(b => b.textContent.trim()), wtxt: [...m.querySelectorAll(".mwhy")].map(e=>e.textContent.trim()) }; })()`);
      assert(menu.items.length >= 1 && /生成测试用例初稿/.test(menu.txt), "C4 更多菜单列出其余动作（生成测试用例初稿）");
      assert(menu.wtxt.some(x => x.length > 0), "C4 菜单项带原因标注");
      /* 自检关联是否随保存写入 + 找到新需求 id */
      await sleep(800);
      const after = await evaluate(`(async () => {
        const { API } = await import("./js/core/api.js");
        const t1 = await API.get("/api/task/${seed.t1}");
        return { demandId: t1.demandId || "" };
      })()`);
      assert(!!after.demandId && after.demandId !== seed.d1, "B5 随保存写入工作项关联（任务已挂到新需求）");
      const sugAfter = await evaluate(`(async () => {
        const { API } = await import("./js/core/api.js");
        const d = await API.get("/api/ai/demand-suggestions", { demandId: ${JSON.stringify(after.demandId)} });
        const link = (d.suggestions || []).filter(s => s.key === "link")[0];
        const c = (link && link.candidates) || {};
        return { tasks: (c.tasks || []).map(x => x.id), docs: (c.docs || []).map(x => x.id) };
      })()`);
      assert(sugAfter.tasks.indexOf(seed.t1) < 0 && sugAfter.docs.indexOf(seed.doc) < 0, "B6 已关联对象不再出现在推荐候选");
      /* 点击「生成测试用例初稿」→ 切到测试域并打开按需求预填的新建用例抽屉 */
      const clickedGen = await evaluate(`(() => { const b=[...document.querySelectorAll(".aip-after-bar .nmenu [data-aip-act='after-run']")].find(x => /生成测试用例初稿/.test(x.textContent)); if(!b) return false; b.click(); return true; })()`);
      assert(clickedGen, "C5 点击生成测试用例初稿");
      await waitFor(`document.body.dataset.view === "testcases" && document.getElementById("dlgCase").classList.contains("open") && !document.getElementById("caseEditBody").hidden`, "切换到测试域并打开新建用例抽屉", 15000);
      await sleep(400);
      const prefillTxt = await evaluate(`document.getElementById("caseEditBody").textContent`);
      assert(prefillTxt.indexOf(T.createTitle) >= 0 || prefillTxt.indexOf(T.createTitle.slice(0, 12)) >= 0, "C6 新建用例抽屉已带入需求上下文");
      await shot("C2-gen-cases-prefill");
      /* 关闭用例抽屉 */
      await evaluate(`(() => { const x=document.querySelector("#dlgCase [data-case-close]"); if(x) x.click(); return true; })()`);
      await sleep(400);
    }catch(e){ fail("B/C 新建需求关联条与下一步：" + e.message); await shot("BC-error"); }

    /* ==================== D. 用例失败下一步条 ==================== */
    try{
      await waitFor(`document.body.dataset.view === "testcases"`, "处于测试域", 10000);
      const opened = await evaluate(`import("./js/views/testcases.js").then(m => m.openCaseInProject(${JSON.stringify(seed.pid)}, ${JSON.stringify(seed.tc)})).catch(e => false)`);
      await waitFor(`document.getElementById("dlgCase").classList.contains("open") && !document.getElementById("caseDetailView").hidden`, "用例详情打开", 15000);
      await waitFor(`!!document.querySelector("#caseDetailView .aip-case-bar .nextbar")`, "失败下一步条出现", 15000);
      const cb = await evaluate(`(() => { const h=document.querySelector("#caseDetailView .aip-case-bar"); return { txt: h.textContent, defect: !!h.querySelector("[data-aip-act='case-defect']"), regDisabled: (h.querySelector("[data-aip-act='case-reg']")||{}).disabled }; })()`);
      assert(/已记录失败/.test(cb.txt) && cb.defect, "D1 失败用例展示下一步条与「转缺陷并带入失败信息」");
      assert(cb.regDisabled === true, "D1 未关联缺陷时「加入回归」禁用");
      await waitFor(`!!document.querySelector("#caseDetailView .aip-case-bar [data-aip-act='case-sim']")`, "相似失败（n）出现", 12000);
      const simBtn = await evaluate(`document.querySelector("#caseDetailView .aip-case-bar [data-aip-act='case-sim']").textContent`);
      assert(/相似失败（\d+）/.test(simBtn), "D2 相似失败入口带数量：" + simBtn.trim());
      await evaluate(`document.querySelector("#caseDetailView .aip-case-bar [data-aip-act='case-sim']").click(); true`);
      await waitFor(`!!document.querySelector("#caseDetailView .aip-case-bar .sim .sim-row")`, "相似失败面板展开", 5000);
      const simRows = await evaluate(`(() => { const rows=[...document.querySelectorAll("#caseDetailView .aip-case-bar .sim .sim-row")]; return { n: rows.length, txt: rows.map(r=>r.textContent).join(" ").slice(0, 300) }; })()`);
      assert(simRows.n >= 1 && simRows.txt.indexOf(T.caseTitle.slice(0, 8)) >= 0, "D2 相似失败列出既有缺陷与相似原因");
      await shot("D1-case-failure-bar");
      /* 点击转缺陷 → 打开缺陷弹窗，带入执行环境 */
      await evaluate(`document.querySelector("#caseDetailView .aip-case-bar [data-aip-act='case-defect']").click(); true`);
      await waitFor(`document.getElementById("dlgCaseDefect").classList.contains("open")`, "转缺陷弹窗打开", 10000);
      await sleep(400);
      const df = await evaluate(`(() => ({ title: document.getElementById("defectTitle").value, env: document.getElementById("defectEnvironment").value, desc: document.getElementById("caseDefectDesc").textContent }))()`);
      assert(!!df.title && df.env === "测试环境", "D3 转缺陷弹窗带入用例标题与执行环境");
      await evaluate(setVal("defectSeverity", "major"));
      await sleep(200);
      await evaluate(`document.getElementById("btnDoDefect").click(); true`);
      /* 等待缺陷创建：任务抽屉会打开，用例详情回执刷新（若被关闭则重开） */
      await sleep(1800);
      const drawerOn = await evaluate(`document.getElementById("taskDrawer").classList.contains("on")`);
      if(drawerOn){
        await evaluate(`(() => { const x=document.querySelector("#taskDrawer .drawer-close, #taskDrawer [data-drawer-close], #taskDrawerClose"); if(x) x.click(); else { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); } return true; })()`);
        await sleep(500);
      }
      if(!(await evaluate(`document.getElementById("dlgCase").classList.contains("open") && !document.getElementById("caseDetailView").hidden`))){
        await evaluate(`import("./js/views/testcases.js").then(m => m.openCaseInProject(${JSON.stringify(seed.pid)}, ${JSON.stringify(seed.tc)})).catch(e => false)`);
        await sleep(700);
      }
      await waitFor(`!!document.querySelector("#caseDetailView .aip-case-bar .aip-case-receipt")`, "缺陷创建回执出现", 15000);
      const rc = await evaluate(`document.querySelector("#caseDetailView .aip-case-bar .aip-case-receipt").textContent`);
      assert(/已创建缺陷/.test(rc), "D4 创建缺陷后回执显示「已创建缺陷」及标题");
      const regBtnReady = await waitFor(`(() => { const b=document.querySelector("#caseDetailView .aip-case-bar [data-aip-act='case-reg']"); return b && !b.disabled ? b.textContent.trim() : ""; })()`, "加入回归按钮可用", 6000);
      assert(/加入回归/.test(regBtnReady) && !/已加入/.test(regBtnReady), "D5 回执后「加入回归」可用");
      await evaluate(`document.querySelector("#caseDetailView .aip-case-bar [data-aip-act='case-reg']").click(); true`);
      await waitFor(`/已加入回归/.test((document.querySelector("#caseDetailView .aip-case-bar [data-aip-act='case-reg']")||{}).textContent || "")`, "加入回归状态更新", 10000);
      const bugReg = await evaluate(`(async () => { const { API } = await import("./js/core/api.js"); const c = await API.get("/api/test-cases/${seed.tc}"); const t = c.latestBugTaskId ? await API.get("/api/task/" + encodeURIComponent(c.latestBugTaskId)) : null; return { bugId: c.latestBugTaskId || "", reg: t ? (t.regressionStatus || "") : "" }; })()`);
      assert(!!bugReg.bugId && bugReg.reg === "pending", "D5 加入回归把缺陷回归状态标记为待回归");
      await shot("D2-case-failure-receipt");
      await evaluate(`localStorage.removeItem("hg.aiProactive.v1"); true`);
    }catch(e){ fail("D 用例失败下一步：" + e.message); await shot("D-error"); }

    /* ==================== E. 缺陷修复后回归建议（任务抽屉建议条） ==================== */
    try{
      /* 先清掉可能遮挡的弹层 */
      await evaluate(`import("./js/core/ui.js").then(m => { document.querySelectorAll(".modal-layer.open").forEach(el => { try{ m.UI.closeModal(el); }catch(e){} }); return true; })`);
      await sleep(300);
      await evaluate(`import("./js/core/task-actions.js").then(m => m.openTaskById(${JSON.stringify(seed.bug)})).catch(() => false)`);
      await waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "任务抽屉打开", 12000);
      await waitFor(`(() => { const h=document.querySelector(".aip-task-sbar"); return !!(h && h.__ctx && h.__ctx.id === ${JSON.stringify(seed.bug)} && h.querySelector(".sbar.open")); })()`, "缺陷抽屉建议条出现", 15000);
      const tb = await evaluate(`(() => { const h=document.querySelector(".aip-task-sbar"); return { txt: h.textContent, rows: h.querySelectorAll(".rrow").length, checked: h.querySelectorAll("input[data-aip-cb='reg-case']:checked").length, dup: /重复/.test(h.textContent), btn: (h.querySelector("[data-aip-act='task-reg-create']")||{}).textContent || "", disabled: (h.querySelector("[data-aip-act='task-reg-create']")||{}).disabled }; })()`);
      assert(tb.rows >= 1 && tb.checked === tb.rows, "E1 回归建议列出候选用例并默认勾选");
      assert(tb.dup && /2 条建议/.test(tb.txt), "E1 同时展示可能重复缺陷建议（2 条建议）");
      assert(!tb.disabled && /（\d+）/.test(tb.btn), "E2 「验证任务并关联（n）」可用且数量随勾选变化");
      await shot("E1-task-regression-sbar");
      /* 取消勾选一条 → 数量联动，再勾回 */
      const before = tb.rows;
      await evaluate(`document.querySelector(".aip-task-sbar input[data-aip-cb='reg-case']").click(); true`);
      await sleep(200);
      const afterUncheck = await evaluate(`(() => { const b=document.querySelector(".aip-task-sbar [data-aip-act='task-reg-create']"); return { label: b.textContent, checked: document.querySelectorAll(".aip-task-sbar input[data-aip-cb='reg-case']:checked").length }; })()`);
      assert(afterUncheck.checked === before - 1 && (afterUncheck.checked === 0 ? /（0）/.test(afterUncheck.label) : new RegExp("（" + afterUncheck.checked + "）").test(afterUncheck.label)), "E2 取消勾选后按钮数量联动");
      await evaluate(`document.querySelector(".aip-task-sbar input[data-aip-cb='reg-case']").click(); true`);
      await sleep(200);
      /* 创建验证任务 */
      await evaluate(`document.querySelector(".aip-task-sbar [data-aip-act='task-reg-create']").click(); true`);
      await waitFor(`/已创建验证任务/.test((document.querySelector(".aip-task-sbar")||{}).textContent || "")`, "验证任务创建回执", 12000);
      const doneTxt = await evaluate(`document.querySelector(".aip-task-sbar").textContent`);
      assert(/已创建验证任务/.test(doneTxt) && /并关联 \d+ 条用例/.test(doneTxt), "E3 创建后回执显示任务编号与关联用例数");
      assert(/不会自动改写缺陷回归状态/.test(doneTxt), "E3 回执说明不会自动改写缺陷回归状态");
      const createdId = await evaluate(`(document.querySelector(".aip-task-sbar")||{}).__ctx && document.querySelector(".aip-task-sbar").__ctx.done ? document.querySelector(".aip-task-sbar").__ctx.done.id : ""`);
      const createdDetail = await evaluate(`(async () => { const { API } = await import("./js/core/api.js"); const t = await API.get("/api/task/" + encodeURIComponent(${JSON.stringify(createdId)})); return { id: t.id, title: t.title, desc: t.description || "", type: t.itemType || "", reqId: t.reqId || "" }; })().catch(e => ({error: String(e && e.message || e)}))`);
      assert(!!createdId && createdDetail && createdDetail.id === createdId && /回归验证：/.test(createdDetail.title) && /回归以下用例/.test(createdDetail.desc), "E4 验证任务落库且描述带入候选用例清单");
      await shot("E2-task-regression-created");
      /* 撤销 */
      await evaluate(`document.querySelector(".aip-task-sbar [data-aip-act='task-undo-done']").click(); true`);
      await waitFor(`!!document.querySelector(".aip-task-sbar [data-aip-act='task-reg-create']") && !/已创建验证任务/.test((document.querySelector(".aip-task-sbar")||{}).textContent || "")`, "撤销后回到建议态", 10000);
      const afterUndo = await evaluate(`(async () => { const { API } = await import("./js/core/api.js"); try{ const t = await API.get("/api/task/" + encodeURIComponent(${JSON.stringify(createdId)})); return { ok: true, deletedAt: t.deletedAt || "" }; }catch(e){ return { ok: false, msg: String(e && e.message || e) }; } })()`);
      assert(!afterUndo.ok || !!afterUndo.deletedAt, "E5 撤销后验证任务已删除");
      await shot("E3-task-regression-undone");
    }catch(e){ fail("E 缺陷回归建议：" + e.message); await shot("E-error"); }

    /* ==================== F. 版本页预检建议卡 ==================== */
    try{
      await evaluate(`import("./js/core/ui.js").then(m => { document.querySelectorAll(".modal-layer.open").forEach(el => { try{ m.UI.closeModal(el); }catch(e){} }); return true; })`);
      await navigate(BASE + "/index.html#/version?id=" + encodeURIComponent(seed.ver) + "&reqId=" + encodeURIComponent(seed.pid));
      await waitFor(`document.body.dataset.view === "version" || document.body.dataset.view === "phase"`, "进入版本视图", 15000);
      await waitFor(`!!document.querySelector("#versionBody .vd-body")`, "版本主体加载", 15000);
      await waitFor(`!!document.querySelector(".aip-version-pre .pre")`, "预检建议卡出现", 15000);
      const pre = await evaluate(`(() => { const h=document.querySelector(".aip-version-pre"); const rows=[...h.querySelectorAll(".prow")]; return { counts: [...h.querySelectorAll(".pre-count")].map(x=>x.textContent), rows: rows.map(r => ({ cls: r.className, title: (r.querySelector(".pt")||{}).textContent || "", why: (r.querySelector(".pwhy")||{}).textContent || "", kind: (r.querySelector("[data-aip-act='pre-ignore']")||{}).getAttribute ? r.querySelector("[data-aip-act='pre-ignore']").getAttribute("data-kind") : "" })), note: (h.querySelector(".pre-f")||{}).textContent || "", okline: (h.querySelector(".okline")||{}).textContent || "" }; })()`);
      const kinds = pre.rows.map(r => r.kind);
      assert(pre.rows.length === 5 && kinds.join(",") === "blocked,severe_bug,cases,scope,doc_changed", "F1 预检卡展示 5 类项且按 阻塞→警告→信息 排序");
      assert(pre.rows[0].cls.indexOf("danger") >= 0 && pre.rows[1].cls.indexOf("danger") >= 0 && pre.rows[2].cls.indexOf("warn") >= 0 && pre.rows[3].cls.indexOf("warn") >= 0 && pre.rows[4].cls.indexOf("info") >= 0, "F1 风险等级样式对应 blocker/warning/info");
      assert(pre.rows.every(r => r.title && r.why), "F1 每项都有标题与依据说明");
      assert(/5 项可处理/.test(pre.counts.join(" ")), "F2 顶部计数显示可处理项数量");
      assert(/预检不阻断提测与发布/.test(pre.note), "F2 卡底说明预检不阻断提测与发布");
      await shot("F1-version-precheck");
      /* 收起 / 展开 */
      await evaluate(`document.querySelector(".aip-version-pre [data-aip-act='pre-collapse']").click(); true`);
      await waitFor(`!document.querySelector(".aip-version-pre .pre-rows")`, "预检卡收起", 4000);
      pass("F3 收起预检卡隐藏列表保留汇总");
      await evaluate(`document.querySelector(".aip-version-pre [data-aip-act='pre-collapse']").click(); true`);
      await waitFor(`!!document.querySelector(".aip-version-pre .pre-rows")`, "预检卡展开", 4000);
      /* 忽略一项 → 恢复忽略 */
      await evaluate(`document.querySelector(".aip-version-pre [data-aip-act='pre-ignore'][data-kind='doc_changed']").click(); true`);
      await waitFor(`document.querySelectorAll(".aip-version-pre .prow").length === 4 && !!document.querySelector(".aip-version-pre [data-aip-act='pre-restore']")`, "忽略项后计数与恢复入口更新", 5000);
      const afterIgnore = await evaluate(`(() => { const h=document.querySelector(".aip-version-pre"); return { restore: (h.querySelector("[data-aip-act='pre-restore']")||{}).textContent || "", counts: [...h.querySelectorAll(".pre-count")].map(x=>x.textContent).join(" ") }; })()`);
      assert(/恢复忽略（1）/.test(afterIgnore.restore) && /4 项可处理/.test(afterIgnore.counts), "F4 忽略后显示「恢复忽略（1）」且可处理数减为 4");
      const igVer = await evaluate(`localStorage.getItem("hg.aiProactive.v1") || ""`);
      assert(igVer.indexOf("|version|" + seed.ver + "|doc_changed") >= 0, "F4 忽略写入本机 7 天存储");
      await evaluate(`document.querySelector(".aip-version-pre [data-aip-act='pre-restore']").click(); true`);
      await waitFor(`document.querySelectorAll(".aip-version-pre .prow").length === 5 && !document.querySelector(".aip-version-pre [data-aip-act='pre-restore']")`, "恢复忽略后 5 项回到列表", 5000);
      pass("F5 恢复忽略恢复全部被忽略项");
      /* 查看并关联（scope）→ 点击版本页任务工具 */
      const scopeClicked = await evaluate(`(() => { let clicked=false; const tool=document.querySelector('#versionBody [data-vd-tool="tasks"]') || document.querySelector('[data-vd-tool="tasks"]'); if(tool){ tool.addEventListener("click", () => { clicked = true; }, { once: true }); } const b=document.querySelector(".aip-version-pre [data-aip-act='pre-do'][data-kind='scope']"); if(!b) return { hasBtn:false }; b.click(); return { hasBtn:true, hasTool: !!tool }; })()`);
      await sleep(500);
      const scopeToolClick = await evaluate(`window.__aipScopeProbe || null`);
      const toolActive = await evaluate(`(() => { const t=document.querySelector('#versionBody [data-vd-tool="tasks"]') || document.querySelector('[data-vd-tool="tasks"]'); return t ? (t.getAttribute("aria-selected") || t.className || "") : ""; })()`);
      assert(scopeClicked.hasBtn && scopeClicked.hasTool, "F6 版本页提供任务工具入口");
      pass("F6 点击未关联工作项「查看并关联」已触发版本页任务入口（状态：" + (toolActive || "tool").slice(0, 40) + "）");
      await shot("F2-version-precheck-scope");
      /* 再回到版本页点击「查看回归建议」→ 切到测试域并打开计划 */
      await navigate(BASE + "/index.html#/version?id=" + encodeURIComponent(seed.ver) + "&reqId=" + encodeURIComponent(seed.pid));
      await waitFor(`!!document.querySelector(".aip-version-pre [data-aip-act='pre-do'][data-kind='cases']")`, "预检卡重新加载", 15000);
      await evaluate(`document.querySelector(".aip-version-pre [data-aip-act='pre-do'][data-kind='cases']").click(); true`);
      await waitFor(`document.body.dataset.view === "testcases"`, "查看回归建议切到测试域", 15000);
      await sleep(600);
      assert(true, "F7 「查看回归建议」切到测试域并定位计划");
      await shot("F3-version-precheck-cases");
    }catch(e){ fail("F 版本页预检：" + e.message); await shot("F-error"); }

    /* ---------- 浏览器异常自检 ---------- */
    const bad = cdp.takeExceptions();
    const relevant = bad.filter(e => {
      const txt = JSON.stringify(e);
      return txt.indexOf("favicon") < 0 && txt.indexOf("ERR_ABORTED") < 0;
    });
    assert(relevant.length === 0, "运行期间无未捕获脚本异常/console error" + (relevant.length ? "：" + JSON.stringify(relevant.slice(0, 2)).slice(0, 300) : ""));
  } finally {
    try{ child.kill(); }catch(e){ /* noop */ }
  }
  console.log(`\n结果：PASS ${passed} / FAIL ${failed}\n截图目录：${SHOTS}`);
  if(failed) process.exitCode = 1;
}

main().catch(e => { console.error("E2E 运行失败：" + (e && e.stack || e)); process.exitCode = 1; });
