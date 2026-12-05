/* 文档评论 AI 批次 E2E
   覆盖：
     A 阅读页侧栏默认展开（1440），关闭后记住偏好，390 默认收起；
     B 一键总结：加载卡 → 结论/未决/待办与风险 → 关闭；
     C 逐条建议：填入回复（带回复目标与草稿标记）、忽略；
     D 编辑页评论区同款总结卡与逐条建议；
     E 能力不可用时按钮置灰并说明原因。
   数据：E2Ews01 + E2Eu01，自建文档与评论，按精确 ID 清理。
   运行前需 8081 预览 + 8080 后端在线；AI 能力与总结接口在页面内 mock，不消耗模型额度。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2EpjCmtAi";
const DOC = "E2EdocCmtAi";
const C1 = "E2EcmtAi1";
const C2 = "E2EcmtAi2";
const C3 = "E2EcmtAi3";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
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

const SUMMARY = {
  docId: DOC, docTitle: "E2E-登录接口评论稿", commentCount: 3, unresolvedCount: 2, truncated: false,
  decisions: ["登录成功返回 token，有效期沿用 2 小时", "连续错误 5 次锁定 10 分钟"],
  openIssues: [{ text: "token 有效期 2 小时是否过长？", people: ["e2eowner"] }],
  todos: [{ text: "补充网关超时的错误码", owner: "e2eowner", commentId: C1 }],
  risks: ["锁定阈值还没跟安全团队确认"],
  suggestions: [
    { commentId: C1, text: "网关超时建议返回 504 并带 traceId，我补到方案里。" },
    { commentId: C2, text: "锁定时间先按 10 分钟，安全团队确认后再调。" },
    { commentId: C3, text: "这条已解决，不应出现建议。" }
  ],
  asOf: "2026-12-04 21:10",
  usage: { totalTokens: 120, promptTokens: 90, completionTokens: 30, model: "mock-model" }
};
const AI_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__summaryCalls = 0;
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const capsOff = () => { try{ return sessionStorage.getItem("aiCapsOff") === "1"; }catch(e){ return false; } };
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    if(u.pathname === "/hourglass/api/ai/capabilities"){
      return Promise.resolve(json({
        aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team", aiSourceName: "团队 AI",
        role: "owner", canWriteAnyProject: true,
        capabilities: [
          { id: "reqdoc.comment_summary", name: "总结评论",
            summary: "总结文档评论的结论、未决问题、待办与风险，并给逐条处理建议",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
            longRunning: true, resultKind: "markdown", available: !capsOff(),
            dailyLimit: 20, usedToday: 8, remainingToday: 12,
            unavailableReason: capsOff() ? "AI 模型未配置，请联系管理员" : "" }
        ]
      }));
    }
    if(u.pathname === "/hourglass/api/ai/reqdoc/${DOC}/comments/summary" && String(init && init.method || "POST").toUpperCase() === "POST"){
      window.__summaryCalls++;
      return new Promise(resolve => setTimeout(() => resolve(json(${JSON.stringify(SUMMARY)})), 650));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9473);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "comment-ai-"));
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
  const out = "/tmp/hg-comment-ai-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM req_doc_comment WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM doc_favorite WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM req_doc_share WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${DOC}','${PJ}')`);
  sql(`DELETE FROM requirement_doc WHERE id='${DOC}'`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E评论AI项目', 'active', 'standard', 'E2Eu01', 99)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', 'E2Eu01', 'write')`);
  const content = "# 登录接口评论稿\n\n- 成功后返回 token，有效期 2 小时\n- 连续错误 5 次锁定 10 分钟\n- 网关超时 3 秒返回 504\n";
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
         status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', '${PJ}', 'E2E-登录接口评论稿', 'technical', '${content}', 'markdown',
         '登录接口评论稿', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${C1}', '${WS}', '${DOC}', 'E2Eu01', '网关超时建议返回 504 并带上 traceId。', '网关超时 3 秒返回 504', NOW() - INTERVAL 30 MINUTE)`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, created_at)
       VALUES ('${C2}', '${WS}', '${DOC}', 'E2Eu01', '锁定 10 分钟是不是太短了？要不要改成 30 分钟。', NOW() - INTERVAL 20 MINUTE)`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, created_at, resolved_at, resolved_by)
       VALUES ('${C3}', '${WS}', '${DOC}', 'E2Eu01', '这条已经确认过了。', NOW() - INTERVAL 10 MINUTE, NOW(), 'E2Eu01')`);
}

try{
  wipeFixtures();
  seedFixtures();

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
  const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
  const openDoc = async () => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC)}, -1)); true`);
    await waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === "E2E-登录接口评论稿"`, "打开文档", 25000);
  };
  const login = async () => {
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(LOGIN_USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 15000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间", 20000);
    }
  };

  console.log("文档评论 AI 端到端验证（真实后端，AI 接口 mock）\n  地址：" + BASE);
  await call("Page.addScriptToEvaluateOnNewDocument", { source: AI_MOCK });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await login();

  console.log("\n[A] 阅读侧栏默认收起、手动展开与偏好记忆");
  await evaluate(`localStorage.removeItem("ds.rrdCommentsOpen"); true`);
  await openDoc();
  await waitFor(`!!document.querySelector("#rrdComments")`, "侧栏渲染");
  const collapsed = await evaluate(`(() => { const a = document.getElementById("rrdComments");
    return { hidden: a.hidden, withComments: document.getElementById("reqDocReader").classList.contains("with-comments") }; })()`);
  assert(collapsed.hidden === true, "1440 打开文档时评论侧栏默认收起（正文优先）");
  assert(collapsed.withComments === false, "默认不进入 with-comments 挤压布局");
  await click("#rrdCommentsBtn");
  await waitFor(`!document.getElementById("rrdComments").hidden`, "手动展开侧栏", 5000);
  const opened = await evaluate(`(() => { const a = document.getElementById("rrdComments");
    return { hidden: a.hidden, withComments: document.getElementById("reqDocReader").classList.contains("with-comments"),
      width: a.getBoundingClientRect().width }; })()`);
  assert(opened.withComments === true && opened.width >= 300, "侧栏默认 340px 且有 with-comments 布局");
  assert(await evaluate(`(() => { const f = document.getElementById("aiFab"); return !!f && getComputedStyle(f).display === "none"; })()`), "侧栏展开时收起右下 AI 助手入口（避免压住发表评论）");
  await waitFor(`document.querySelectorAll("#rrdCommentList .reqdoc-comment-item").length >= 2`, "评论加载");
  await shot("reader-default-open");

  await click("#rrdCommentsX");
  const closedPref = await evaluate(`({ hidden: document.getElementById("rrdComments").hidden,
    pref: localStorage.getItem("ds.rrdCommentsOpen") })`);
  assert(closedPref.hidden === true, "关闭按钮收起侧栏");
  assert(closedPref.pref === "0", "关闭后记住偏好 0");
  assert(await evaluate(`(() => { const f = document.getElementById("aiFab"); return !!f && getComputedStyle(f).display !== "none"; })()`), "收起侧栏后 AI 助手入口恢复");
  await call("Page.navigate", { url: BASE + "/" });
  await sleep(700);
  await waitFor(`document.readyState === "complete" && !!document.body && !!document.body.dataset.view`, "刷新后页面就绪", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "刷新后应用初始化", 25000);
  await openDoc();
  await sleep(600);
  assert(await evaluate(`document.getElementById("rrdComments").hidden === true`), "刷新后按偏好保持收起");
  await evaluate(`localStorage.removeItem("ds.rrdCommentsOpen"); true`);
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call("Page.navigate", { url: BASE + "/" });
  await sleep(700);
  await waitFor(`document.readyState === "complete" && !!document.body && !!document.body.dataset.view`, "390 页面就绪", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "390 初始化", 25000);
  await openDoc();
  await sleep(600);
  assert(await evaluate(`document.getElementById("rrdComments").hidden === true`), "390 默认收起侧栏");
  assert(await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`), "390 无横向溢出");
  await shot("reader-390");

  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: BASE + "/" });
  await sleep(700);
  await waitFor(`document.readyState === "complete" && !!document.body && !!document.body.dataset.view`, "1440 页面就绪", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "1440 初始化", 25000);
  await openDoc();
  await click("#rrdCommentsBtn");
  await waitFor(`!document.getElementById("rrdComments").hidden`, "重新展开评论侧栏", 5000);
  await waitFor(`document.querySelectorAll("#rrdCommentList .reqdoc-comment-item").length >= 2`, "评论重新加载");

  console.log("\n[B] 一键总结");
  const summaryBtn = await waitFor(`(() => { const b = document.getElementById("rrdAiSummaryBtn");
    return b && !b.hidden ? { text: b.textContent.trim(), title: b.title, disabled: b.disabled } : null; })()`, "总结按钮", 8000);
  assert(summaryBtn.text.indexOf("总结") >= 0, "筛选行出现「✦ AI 总结」按钮");
  assert(summaryBtn.disabled === false && /今日剩余 12 次/.test(summaryBtn.title), "按钮可用并带剩余次数：" + summaryBtn.title);
  await click("#rrdAiSummaryBtn");
  await waitFor(`document.getElementById("rrdAiCard").querySelector(".cmtai-card.loading")`, "加载卡出现", 5000);
  const loadingTxt = await evaluate(`document.getElementById("rrdAiCard").textContent`);
  assert(/正在阅读.*评论/.test(loadingTxt) && /10–30 秒/.test(loadingTxt), "加载卡说明条数与耗时提示");
  await shot("summary-loading");
  await waitFor(`document.getElementById("rrdAiCard").querySelector(".cmtai-sec")`, "总结卡返回", 8000);
  const card = await evaluate(`(() => {
    const c = document.getElementById("rrdAiCard");
    return { secs: Array.prototype.map.call(c.querySelectorAll(".cmtai-sec h5"), h => h.textContent.trim()),
      todos: c.querySelectorAll(".cmtai-todo").length, risks: c.querySelectorAll(".cmtai-todo .risk").length,
      src: (c.querySelector(".cmtai-foot .src")||{}).textContent || "",
      draft: !!c.querySelector("[data-cmtai-draft]"), copy: !!c.querySelector("[data-cmtai-copy]") };
  })()`);
  assert(card.secs.join("|") === "结论|未决与分歧|待办与风险", "总结卡三节齐全：" + card.secs.join(" / "));
  assert(card.todos === 2 && card.risks === 1, "待办 1 条 + 风险 1 条");
  assert(/只读，不改文档与评论/.test(card.src) && card.copy, "脚注说明只读并提供复制");
  assert(card.draft === true, "可写成员可转为评论草稿");
  assert((await evaluate("window.__summaryCalls")) === 1, "总结只发一次请求");
  await shot("summary-card");

  console.log("\n[C] 逐条建议");
  const sug = await evaluate(`(() => {
    const list = document.getElementById("rrdCommentList");
    return { n: list.querySelectorAll(".cmtai-sug").length,
      fill: list.querySelectorAll("[data-cmtai-sug-fill]").length,
      texts: Array.prototype.map.call(list.querySelectorAll(".cmtai-sug .tx"), e => e.textContent) };
  })()`);
  assert(sug.n === 2, "未解决的两条评论各出现一条建议（已解决的不出现）");
  assert(sug.fill === 2 && sug.texts[0].indexOf("traceId") >= 0, "建议文案与操作按钮正确");
  await click(`[data-cmtai-sug-fill="${C1}"]`);
  const filled = await evaluate(`({ v: document.getElementById("rrdCommentInput").value,
    tag: document.getElementById("rrdDraftTag").hidden,
    chip: document.getElementById("rrdReplyChip").hidden,
    who: document.getElementById("rrdReplyText").textContent,
    focus: document.activeElement && document.activeElement.id })`);
  assert(filled.v.indexOf("traceId") >= 0, "填入回复把建议写进评论框");
  assert(filled.tag === false, "评论框显示「AI 草稿」标记");
  assert(filled.chip === false && filled.who.indexOf("回复") === 0, "自动挂上回复目标");
  assert(filled.focus === "rrdCommentInput", "焦点落在评论框");
  await evaluate(`(() => { const ta = document.getElementById("rrdCommentInput");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, "");
    ta.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  assert(await evaluate(`document.getElementById("rrdDraftTag").hidden === true`), "清空输入后草稿标记消失");
  const before = await evaluate(`document.querySelectorAll(".cmtai-sug").length`);
  await click(`[data-cmtai-sug-ignore="${C1}"]`);
  const after = await evaluate(`document.querySelectorAll(".cmtai-sug").length`);
  assert(after === before - 1, "忽略后该条建议消失");
  assert(await evaluate(`document.querySelectorAll('[data-cmtai-reply]').length === 0`), "评论动作区不再出现单条 AI 回复按钮");
  await shot("suggestions");

  console.log("\n[D] 收起源码与编辑页对齐");
  await click(".cmtai-card [data-cmtai-close]");
  assert(await evaluate(`document.getElementById("rrdAiCard").hidden === true`), "关闭总结只收起卡片");
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(DOC)})); true`);
  await waitFor(`!!document.getElementById("reqDocEditPage") && !document.getElementById("reqDocEditPage").hidden`, "编辑页打开", 25000);
  await waitFor(`!!document.querySelector("#reqDocAiSummaryBtn") && !document.getElementById("reqDocAiSummaryBtn").hidden`, "编辑页总结按钮", 8000);
  await waitFor(`document.querySelectorAll("#reqDocCommentList .reqdoc-comment-item").length >= 2`, "编辑页评论加载");
  await click("#reqDocAiSummaryBtn");
  await waitFor(`document.getElementById("reqDocAiCommentCard").querySelector(".cmtai-sec")`, "编辑页总结卡", 8000);
  const edCard = await evaluate(`(() => {
    const c = document.getElementById("reqDocAiCommentCard");
    return { secs: c.querySelectorAll(".cmtai-sec").length, sugg: document.querySelectorAll("#reqDocCommentList .cmtai-sug").length,
      draft: !!c.querySelector("[data-cmtai-draft]") };
  })()`);
  assert(edCard.secs === 3 && edCard.sugg === 2, "编辑页同款三节总结与逐条建议");
  assert(edCard.draft === true, "编辑页也可转为评论草稿");
  assert(await evaluate(`document.querySelectorAll('#reqDocCommentList [data-cmtai-reply]').length === 0`), "编辑页评论动作区同样不再出现 AI 回复按钮");
  await shot("editor-ai");

  console.log("\n[E] 能力不可用置灰");
  await evaluate(`sessionStorage.setItem("aiCapsOff", "1"); true`);
  await call("Page.navigate", { url: BASE + "/" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "刷新后初始化", 20000);
  await openDoc();
  const offState = await waitFor(`(() => { const b = document.getElementById("rrdAiSummaryBtn");
    return b && !b.hidden ? { disabled: b.disabled, title: b.title, off: b.classList.contains("is-off") } : null; })()`, "置灰按钮", 8000);
  assert(offState.disabled === true && offState.off, "模型未配置时总结按钮置灰");
  assert(/未配置/.test(offState.title), "置灰带原因：" + offState.title);
  await evaluate(`sessionStorage.removeItem("aiCapsOff"); true`);

  await sleep(300);
  const errors = cdp.errors.filter(e => !/favicon/.test(e));
  assert(errors.length === 0, "无页面异常/控制台错误" + (errors.length ? "：" + errors.join(" | ") : ""));

  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
}catch(e){
  failed++;
  console.error("E2E 异常：" + (e && e.message));
  try{ await shot("failure"); }catch(_){}
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.error("清理失败：" + e.message); }
  process.exitCode = failed ? 1 : 0;
}
