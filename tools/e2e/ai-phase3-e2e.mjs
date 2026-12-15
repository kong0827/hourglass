/* 阶段 3 语义检索入口 / 自动化规则 / 质量看板 UI 端到端验证（Native CDP）
 * 前置：8081 预览 + 8080 后端在线；本地库已应用 sql/211。
 * 数据：E2Ews01 + e2eowner（知识索引与规则）；admin 空间 Smw9zctt2grh4x4j1（AI 质量看板与 CI 回传）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const ADMIN_USER = process.env.E2E_ADMIN_USER || "admin";
const ADMIN_PASS = process.env.E2E_ADMIN_PASS || "admin123";
const ADMIN_WS = "Smw9zctt2grh4x4j1";
const VER = "V1ub3xb7f4f1tqy00siqy";
const REQ = "R14hvwhq114nsp67tgmm7";

const sleep = ms => new Promise(r => setTimeout(r, ms));
function findChrome(){
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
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
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 超时：" + method)), 30000);
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); },
                            reject: e => { clearTimeout(timer); reject(e); } });
    });
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9880 + Math.floor(Math.random() * 100)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ai-phase3-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-ai-phase3-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

async function login(user, pass, wsId){
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await evaluate(`(() => {
    const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pass)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 15000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 25000);
  if(wsId){
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${wsId}/select", {})).catch(() => null)`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间", 25000);
  }
}

try{
  let version = null;
  for(let i = 0; i < 60 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(250); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };

  console.log("AI 阶段 3 UI 验证\n  地址：" + BASE);
  await login(LOGIN_USER, PASS, WS);

  /* 保证知识索引是最新 */
  const reindex = await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/ai/knowledge/reindex", {}))`);
  assert(reindex && Number(reindex.sourceCount) > 0, "重建知识索引成功（" + (reindex && reindex.sourceCount) + " 个对象）");

  console.log("\n[A] 全局搜索 ⌘K：AI 语义检索与引用（1440）");
  await evaluate(`import("./js/core/search-palette.js").then(m => { m.openSearchPalette(); return true; })`);
  await waitFor(`(() => { const d = document.getElementById("dlgSearch"); return !!d && d.classList.contains("open"); })()`, "搜索面板打开");
  await evaluate(`(() => {
    const el = document.getElementById("paletteInput");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "测试流程是什么");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  await waitFor(`!!document.querySelector("[data-rag-ask]")`, "AI 语义检索按钮");
  await evaluate(`document.querySelector("[data-rag-ask]").click(); true`);
  await waitFor(`(() => { const box = document.querySelector(".palette-rag"); return box && !/正在检索/.test(box.textContent) && document.querySelectorAll(".palette-cite").length > 0; })()`, "RAG 回答与引用", 25000);
  const rag = await evaluate(`(() => {
    const box = document.querySelector(".palette-rag");
    const ans = box.querySelector(".palette-rag-answer");
    return { text: box.textContent, answer: ans ? ans.textContent : "", cites: box.querySelectorAll(".palette-cite").length,
      foot: (box.querySelector(".palette-rag-foot") || {}).textContent || "" };
  })()`);
  assert(rag.answer.length > 10, "展示基于资料的回答（" + rag.answer.slice(0, 30) + "…）");
  assert(rag.cites >= 1, "展示可点击引用（" + rag.cites + " 条）");
  assert(/权限查看|核对/.test(rag.foot), "底部标明权限与核对提示");
  assert(/本地检索|模型/.test(rag.text), "标明回答来源模式");
  await shot("rag-1440");

  /* 点引用跳转并关闭面板 */
  const firstCite = await evaluate(`(() => { const b = document.querySelector(".palette-cite");
    b.scrollIntoView({ block: "center" });
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: b.textContent.slice(0, 40), vh: window.innerHeight, vw: window.innerWidth }; })()`);
  assert(firstCite.x > 0 && firstCite.y > 0 && firstCite.y < firstCite.vh && firstCite.x < firstCite.vw, "引用按钮可见可点（" + firstCite.text + "）");
  await sleep(200);
  const citePos = await evaluate(`(() => { const b = document.querySelector(".palette-cite"); const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await call("Input.dispatchMouseEvent", { type: "mousePressed", x: citePos.x, y: citePos.y, button: "left", buttons: 1, clickCount: 1 });
  await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: citePos.x, y: citePos.y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(1200);
  const afterCite = await evaluate(`(() => { const d = document.getElementById("dlgSearch"); return { open: !!(d && d.classList.contains("open")), hash: location.hash, view: document.body.dataset.view }; })()`);
  await waitFor(`(() => { const d = document.getElementById("dlgSearch"); return d && !d.classList.contains("open") && (location.hash.indexOf("doc=") > 0 || /requirements/.test(location.hash)); })()`, "引用跳转到文档", 10000).catch(() => null);
  assert(afterCite.hash.indexOf("doc=") > 0 || /requirements/.test(afterCite.hash), "点击引用关闭面板并跳转到原文（" + afterCite.hash + " / " + afterCite.view + "）");

  console.log("\n[B] 设置 · 通知与集成：AI 自动化规则（1440）");
  await evaluate(`import("./js/core/router.js").then(m => { m.showView("settings"); return true; })`);
  await evaluate(`import("./js/views/settings.js").then(m => { m.setSettingsTab("integration"); return true; })`);
  await waitFor(`(() => { const p = document.getElementById("set-ai-automation"); return p && !p.hidden; })()`, "自动化规则面板");
  await waitFor(`document.querySelectorAll("#aiAutoTemplate option").length >= 5`, "规则模板选项", 15000);
  const tplCount = await evaluate(`document.querySelectorAll("#aiAutoTemplate option").length`);
  assert(tplCount === 5, "提供 5 个内置规则模板（" + tplCount + "）");
  assert(await evaluate(`!!document.getElementById("aiAutoNl") && !!document.getElementById("aiAutoParse") && !document.getElementById("aiAutoSave").disabled`), "空间主可填写与保存规则");
  const qHidden = await evaluate(`(() => { const q = document.getElementById("set-ai-quality"); return !q || q.hidden; })()`);
  assert(qHidden, "非平台管理员看不到 AI 质量看板");

  await evaluate(`(() => {
    const el = document.getElementById("aiAutoNl");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "工作项逾期超过 4 天还没完成时提醒负责人");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("aiAutoParse").click(); return true;
  })()`);
  await waitFor(`document.getElementById("aiAutoTemplate").value === "overdue_nudge" && document.getElementById("aiAutoParseHint").textContent.indexOf("已识别") >= 0`, "自然语言识别规则", 10000);
  const parsedDays = await evaluate(`(document.getElementById("aiAutoParam_days") || {}).value`);
  assert(parsedDays === "4", "自然语言识别出天数参数（" + parsedDays + "）");
  await evaluate(`document.getElementById("aiAutoSave").click(); true`);
  await waitFor(`document.querySelectorAll("#aiAutoRules [data-ai-auto-rule]").length >= 1`, "规则保存后出现在列表", 12000);
  const rule = await evaluate(`(() => { const r = document.querySelector("#aiAutoRules [data-ai-auto-rule]");
    return { id: r.getAttribute("data-ai-auto-rule"), text: r.textContent }; })()`);
  assert(/未启用/.test(rule.text) && /逾期升级提醒/.test(rule.text), "新规则默认未启用且显示模板信息");
  assert(/试运行/.test(rule.text) && /启用/.test(rule.text), "规则卡片提供试运行与启用入口");

  await evaluate(`document.querySelector('[data-ai-auto-act="enable"][data-ai-auto-id="${rule.id}"]').click(); true`);
  await sleep(600);
  const afterEnable = await evaluate(`document.querySelector('[data-ai-auto-rule="${rule.id}"]').textContent`);
  assert(/未启用/.test(afterEnable), "未试运行直接启用被拦截，规则仍未启用");

  await evaluate(`document.querySelector('[data-ai-auto-act="dry"][data-ai-auto-id="${rule.id}"]').click(); true`);
  await waitFor(`(() => { const p = document.getElementById("aiAutoPreview"); return p && !p.hidden && /试运行：/.test(p.textContent); })()`, "试运行预览", 12000);
  const preview = await evaluate(`document.getElementById("aiAutoPreview").textContent`);
  assert(/不会改动|只通知|不会发送任何通知|站内通知/.test(preview) && /试运行不发送任何通知/.test(preview), "试运行预览说明通知范围且不改业务数据");
  await evaluate(`document.getElementById("set-ai-automation").scrollIntoView({ block: "start" }); true`);
  await sleep(300);
  await shot("automation-1440");

  await evaluate(`document.querySelector('[data-ai-auto-act="enable"][data-ai-auto-id="${rule.id}"]').click(); true`);
  await waitFor(`/已启用/.test(document.querySelector('[data-ai-auto-rule="${rule.id}"]').textContent)`, "规则启用", 12000);
  assert(true, "试运行后可启用规则");

  /* 编辑后需重新试运行：停用状态回到未启用 */
  await evaluate(`document.querySelector('[data-ai-auto-act="edit"][data-ai-auto-id="${rule.id}"]').click(); true`);
  await sleep(300);
  await evaluate(`(() => {
    const el = document.getElementById("aiAutoParam_days");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "6");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("aiAutoSave").click(); return true;
  })()`);
  await waitFor(`/未启用/.test(document.querySelector('[data-ai-auto-rule="${rule.id}"]').textContent)`, "编辑后规则需重新试运行与启用", 12000);
  assert(true, "编辑已启用规则后回到未启用，需重新试运行");

  /* 删除清理 */
  await evaluate(`window.confirm = () => true; document.querySelector('[data-ai-auto-act="del"][data-ai-auto-id="${rule.id}"]').click(); true`);
  await waitFor(`!document.querySelector('[data-ai-auto-rule="${rule.id}"]')`, "规则删除", 12000);
  assert(true, "删除规则后从列表移除");

  console.log("\n[C] 390 窄屏：搜索 RAG 与自动化规则面板");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call("Page.navigate", { url: BASE + "/" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "窄屏初始化", 25000);
  await evaluate(`import("./js/core/search-palette.js").then(m => { m.openSearchPalette(); return true; })`);
  await waitFor(`(() => { const d = document.getElementById("dlgSearch"); return !!d && d.classList.contains("open"); })()`, "窄屏搜索面板打开");
  await evaluate(`(() => {
    const el = document.getElementById("paletteInput");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "测试流程是什么");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  await waitFor(`!!document.querySelector("[data-rag-ask]")`, "窄屏 AI 按钮");
  await evaluate(`document.querySelector("[data-rag-ask]").click(); true`);
  await waitFor(`(() => { const box = document.querySelector(".palette-rag"); return box && !/正在检索/.test(box.textContent) && document.querySelectorAll(".palette-cite").length > 0; })()`, "窄屏 RAG 回答", 25000);
  const mobileRag = await evaluate(`(() => {
    const dlg = document.getElementById("dlgSearch");
    const box = dlg.querySelector(".palette-rag");
    const r = dlg.getBoundingClientRect(), b = box.getBoundingClientRect();
    return { dlgW: Math.round(r.width), dlgRight: Math.round(r.right), boxW: Math.round(b.width), boxRight: Math.round(b.right),
      overflow: dlg.scrollWidth > dlg.clientWidth + 1, vw: window.innerWidth };
  })()`);
  assert(mobileRag.dlgRight <= mobileRag.vw + 1 && mobileRag.boxRight <= mobileRag.dlgRight + 1 && !mobileRag.overflow, "窄屏 RAG 面板不溢出（" + JSON.stringify(mobileRag) + "）");
  await shot("rag-390");
  await evaluate(`import("./js/core/ui.js").then(m => { m.UI.closeModal(document.getElementById("dlgSearch")); return true; })`);

  await evaluate(`import("./js/core/router.js").then(m => { m.showView("settings"); return true; })`);
  await evaluate(`import("./js/views/settings.js").then(m => { m.setSettingsTab("integration"); return true; })`);
  await waitFor(`(() => { const p = document.getElementById("set-ai-automation"); return p && !p.hidden && !!document.getElementById("aiAutoSave"); })()`, "窄屏自动化面板", 15000);
  const mobileAuto = await evaluate(`(() => {
    const p = document.getElementById("set-ai-automation");
    const r = p.getBoundingClientRect();
    const btn = document.getElementById("aiAutoSave").getBoundingClientRect();
    return { right: Math.round(r.right), left: Math.round(r.left), vw: window.innerWidth,
      overflow: document.getElementById("view-settings").scrollWidth > document.getElementById("view-settings").clientWidth + 1,
      btnW: Math.round(btn.width) };
  })()`);
  assert(mobileAuto.left >= 0 && mobileAuto.right <= mobileAuto.vw + 1 && mobileAuto.btnW > 0, "窄屏自动化面板可用（" + JSON.stringify(mobileAuto) + "）");
  await evaluate(`document.getElementById("set-ai-automation").scrollIntoView({ block: "start" }); true`);
  await sleep(300);
  await shot("automation-390");
  await call("Emulation.clearDeviceMetricsOverride", {});

  console.log("\n[D] 平台管理员：AI 质量看板与发布检查 CI 证据（1440）");
  await call("Network.clearBrowserCookies", {});
  await login(ADMIN_USER, ADMIN_PASS, ADMIN_WS);
  await evaluate(`import("./js/core/router.js").then(m => { m.showView("settings"); return true; })`);
  await evaluate(`import("./js/views/settings.js").then(m => { m.setSettingsTab("integration"); return true; })`);
  await waitFor(`(() => { const q = document.getElementById("set-ai-quality"); return !!q && !q.hidden && q.querySelectorAll(".ai-usage-kpi").length >= 8; })()`, "AI 质量看板卡片", 20000).catch(() => null);
  const quality = await evaluate(`(() => {
    const q = document.getElementById("set-ai-quality");
    if(!q) return null;
    const text = q.textContent || "";
    return { hidden: q.hidden, text: text.slice(0, 400), kpis: q.querySelectorAll(".ai-usage-kpi").length,
      state: (document.getElementById("aiQualityState") || {}).textContent || "" };
  })()`);
  assert(!!quality && quality.hidden === false, "平台管理员可见 AI 质量看板");
  assert(!!quality && /采纳率/.test(quality.text) && /点踩/.test(quality.text) && /写操作/.test(quality.text), "质量看板展示采纳率/点踩/写操作等指标");
  assert(!!quality && /最近 14 天/.test(quality.text), "质量看板标明统计窗口");
  await evaluate(`document.getElementById("set-ai-quality").scrollIntoView({ block: "start" }); true`);
  await sleep(300);
  await shot("quality-1440");

  /* 发布检查：CI 回传作为只读证据展示 */
  await call("Page.navigate", { url: BASE + "/#/release?id=" + VER + "&reqId=" + REQ + "&tab=actual" });
  await waitFor(`document.body.dataset.view === "release"`, "发布工作台打开", 15000);
  await sleep(1200);
  await evaluate(`(() => { const b = document.querySelector("[data-release-step='actual']"); if(b) b.click(); return true; })()`);
  await waitFor(`!!document.querySelector("[data-release-check-host] .release-check")`, "发布检查渲染", 20000).catch(() => null);
  const checkText = await evaluate(`(() => { const h = document.querySelector("[data-release-check-host]") || document.getElementById("view-release"); return h ? h.textContent : ""; })()`);
  assert(/自动化测试回传（1 个套件）：共 13 条 · 通过 13 · 失败 0/.test(checkText), "发布检查展示 CI 回传摘要（只读参考）");
  assert(/来自 CI 推送的各套件最近一次结果，只读参考，不参与阻断判定/.test(checkText), "CI 证据标明只读不参与阻断");
  await evaluate(`(() => { const h = document.querySelector("[data-release-check-host]"); if(h) h.scrollIntoView({ block: "start" }); return true; })()`);
  await sleep(300);
  await shot("release-ci-1440");

  const errs = cdp.errors.filter(e => !/Failed to load resource/.test(e));
  assert(errs.length === 0, "浏览器无未捕获脚本错误" + (errs.length ? "：" + errs.slice(0, 3).join(" | ") : ""));
}catch(e){
  failed++;
  console.log("  FAIL " + (e && e.message ? e.message : e));
  if(e && e.stack) console.log(e.stack.split("\n").slice(1, 4).join("\n"));
}finally{
  try{ proc.kill(); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
}
console.log("\n结果：" + (failed ? failed + " 项失败" : "全部通过"));
process.exit(failed ? 1 : 0);
