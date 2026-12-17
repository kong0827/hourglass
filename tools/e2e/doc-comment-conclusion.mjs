/* 划线评论结论 → 提炼 → 预览 → 写入正文 / 撤销 端到端验证
   覆盖：
     A 入口只在「未解决且有回复」的线程出现（无回复/已解决不出现）
     B 提炼失败 → 重试 → 草稿卡（结论/参与人/依据/位置选择/脚注）
     C 依据展开、改写结论（空值拦截 + 更新）、位置切换
     D 文档更新后进入陈旧态（版本探测、禁写、重新提炼）
     E 写入预览弹窗（文末 / 引用段落下方两套预览、六项说明）
     F 引用段落下方写入：正文块、版本、历史、原句与评论状态不变、定位回评论与正文
     G 撤销写入：正文块消失、卡片回到草稿、版本继续累加
     H 编辑页：未达成一致态（分歧行/还缺/不可写）→ 重新提炼 → 文末写入
     I 能力不可用时入口置灰并带原因
     J 390 窄屏与暗色主题截图、无横向溢出
   数据：E2Ews01 + E2Eu01 自建文档与评论，按精确 ID 清理。
   运行前需 8081 预览 + 8080 后端在线；AI 提炼响应在页面内 mock，写入 / 撤销打到真实后端。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2EpjConcl";
const DOC = "E2EdocConcl";
const C1 = "E2EcmtConcl1";
const R1 = "E2EcmtConclR1";
const R2 = "E2EcmtConclR2";
const C2 = "E2EcmtConcl2";
const C3 = "E2EcmtConcl3";
const R3 = "E2EcmtConclR3";
const DOC_TITLE = "E2E-评论结论稿件";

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

const DOC_BODY = [
  "# E2E-评论结论稿件",
  "",
  "## 1. 背景",
  "",
  "登录成功后返回 token，有效期 2 小时。连续错误 5 次锁定 10 分钟。",
  "",
  "## 2. 目标",
  "",
  "减少暴力破解导致的账号风险。",
  ""
].join("\n");

const CONCL_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__conclCalls = 0;
  window.__conclMode = "ok";
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const fail = (code, message) => new Response(JSON.stringify({ code, message }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    const method = String((init && init.method) || "GET").toUpperCase();
    if(u.pathname === "/hourglass/api/ai/capabilities"){
      const off = (() => { try{ return sessionStorage.getItem("aiCapsOff") === "1"; }catch(e){ return false; } })();
      return Promise.resolve(json({
        aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team", aiSourceName: "团队 AI",
        role: "owner", canWriteAnyProject: true,
        capabilities: [
          { id: "reqdoc.comment_summary", name: "总结评论", summary: "总结评论",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
            longRunning: true, resultKind: "markdown", available: !off,
            dailyLimit: 20, usedToday: 8, remainingToday: 12,
            unavailableReason: off ? "AI 模型未配置，请联系管理员" : "" },
          { id: "reqdoc.comment_conclusion", name: "提炼评论结论", summary: "提炼单条划线讨论的一致结论",
            contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: false,
            longRunning: true, resultKind: "markdown", available: !off,
            dailyLimit: 20, usedToday: 2, remainingToday: 18,
            unavailableReason: off ? "AI 模型未配置，请联系管理员" : "" }
        ]
      }));
    }
    if(u.pathname === "/hourglass/api/ai/reqdoc/${DOC}/comments/conclusion" && method === "POST"){
      window.__conclCalls++;
      const mode = window.__conclMode || "ok";
      if(mode === "error"){
        return new Promise(resolve => setTimeout(() => resolve(fail(500, "AI 服务暂时不可用，请稍后重试")), 350));
      }
      return (async () => {
        const docRes = await window.__realFetch("/hourglass/api/req-docs/${DOC}?workspace=${WS}", { credentials: "same-origin" });
        const docJson = await docRes.json();
        const doc = docJson && docJson.data;
        const hisRes = await window.__realFetch("/hourglass/api/req-docs/${DOC}/history?workspace=${WS}&limit=100", { credentials: "same-origin" });
        const hisJson = await hisRes.json();
        const items = ((hisJson && hisJson.data) || {}).items || [];
        let maxV = 0;
        items.forEach(r => { const v = Number(r && r.versionNo) || 0; if(v > maxV) maxV = v; });
        const base = {
          docId: "${DOC}", docTitle: (doc && doc.title) || "${DOC_TITLE}", commentId: "${C1}",
          quoteText: "连续错误 5 次锁定 10 分钟", quoteAuthor: "e2eowner",
          docUpdatedAt: doc && doc.updatedAt, docVersion: maxV + 1,
          asOf: "2026-12-15 21:30",
          basis: [
            { id: "${C1}", userName: "e2eowner", content: "锁定时间 10 分钟会不会太短？", createdAt: "2026-12-15T20:50:00", resolved: false },
            { id: "${R1}", userName: "王磊", content: "安全团队要求至少 10 分钟，先按 10 分钟。", createdAt: "2026-12-15T20:55:00", resolved: false },
            { id: "${R2}", userName: "刘恬恬", content: "同意，先按 10 分钟执行，并补一条超时返回 504 的说明。", createdAt: "2026-12-15T21:00:00", resolved: false }
          ],
          replyCount: 2,
          usage: { totalTokens: 120, promptTokens: 90, completionTokens: 30, model: "mock-model" }
        };
        if(mode === "open"){
          base.consensus = false;
          base.conclusion = "";
          base.participants = [
            { name: "王磊", stance: "按安全团队基线锁定 10 分钟" },
            { name: "刘恬恬", stance: "反对：要按执行月份统计后再定" },
            { name: "陈默", stance: "" }
          ];
          base.openPositions = ["锁定阈值是否按执行月份分段", "超时返回 504 还是 503"];
          base.missing = "锁定阈值与超时状态码还没定，需要安全团队确认";
        }else{
          base.consensus = true;
          base.conclusion = "连续错误 5 次锁定 10 分钟，按安全团队基线执行；网关超时返回 504 并带 traceId。";
          base.participants = [
            { name: "王磊", stance: "赞成按 10 分钟锁定" },
            { name: "刘恬恬", stance: "赞同，补充超时返回 504" }
          ];
          base.openPositions = [];
          base.missing = "";
        }
        return new Promise(resolve => setTimeout(() => resolve(json(base)), 420));
      })();
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9481);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-concl-"));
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
  const out = "/tmp/hg-concl-" + name + ".png";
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
       VALUES ('${PJ}', '${WS}', 'E2E结论闭环项目', 'active', 'standard', 'E2Eu01', 98)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', 'E2Eu01', 'write')`);
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
         status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', '${PJ}', '${DOC_TITLE}', 'technical',
         ${JSON.stringify(DOC_BODY)}, 'markdown',
         '评论结论稿件', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${C1}', '${WS}', '${DOC}', 'E2Eu01', '锁定时间 10 分钟会不会太短？', '连续错误 5 次锁定 10 分钟', NOW() - INTERVAL 40 MINUTE)`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, parent_id, created_at)
       VALUES ('${R1}', '${WS}', '${DOC}', 'E2Eu01', '安全团队要求至少 10 分钟，先按 10 分钟。', '${C1}', NOW() - INTERVAL 35 MINUTE)`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, parent_id, created_at)
       VALUES ('${R2}', '${WS}', '${DOC}', 'E2Eu01', '同意，先按 10 分钟执行，并补一条超时返回 504 的说明。', '${C1}', NOW() - INTERVAL 30 MINUTE)`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, created_at)
       VALUES ('${C2}', '${WS}', '${DOC}', 'E2Eu01', '这条讨论还没有回复。', NOW() - INTERVAL 20 MINUTE)`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at, resolved_at, resolved_by)
       VALUES ('${C3}', '${WS}', '${DOC}', 'E2Eu01', '这条已经确认过了。', '减少暴力破解导致的账号风险', NOW() - INTERVAL 15 MINUTE, NOW(), 'E2Eu01')`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, parent_id, created_at)
       VALUES ('${R3}', '${WS}', '${DOC}', 'E2Eu01', '好的，已确认。', '${C3}', NOW() - INTERVAL 10 MINUTE)`);
}

try{
  wipeFixtures();
  seedFixtures();
  let cdp = null;

  let version = null;
  for(let i = 0; i < 60 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(250); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  cdp = new Cdp(ws);
  globalThis.__dbgErrors = cdp.errors;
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
    await waitFor(`(() => { const b = document.getElementById("reqDocReaderBody") || document.getElementById("reqDocReader");
      return !!(b && /连续错误 5 次锁定 10 分钟/.test(b.textContent || "")); })()`, "打开文档", 25000);
  };
  const openEditor = async () => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(DOC)})); true`);
    await waitFor(`!!document.getElementById("reqDocEditPage") && !document.getElementById("reqDocEditPage").hidden`, "编辑页打开", 25000);
    await waitFor(`document.querySelectorAll("#reqDocCommentList .reqdoc-comment-item").length >= 2`, "编辑页评论加载", 12000);
  };
  const docFromApi = async () => evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/req-docs/${DOC}"))`);
  const historyVersion = async () => evaluate(`import("./js/core/api.js").then(m => m.API.getAllPages("/api/req-docs/${DOC}/history")).then(rows => rows.reduce((a, r) => Math.max(a, Number(r.versionNo) || 0), 0))`);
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
    }
  };

  console.log("评论结论写入正文端到端验证（真实后端，AI 提炼响应 mock）\n  地址：" + BASE);
  await call("Page.addScriptToEvaluateOnNewDocument", { source: CONCL_MOCK });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await login();

  console.log("\n[A] 入口只在未解决且有回复的线程出现");
  await evaluate(`localStorage.removeItem("ds.rrdCommentsOpen"); true`);
  await openDoc();
  await waitFor(`document.querySelectorAll("#rrdCommentList .reqdoc-comment-item").length >= 2`, "阅读页评论加载");
  await waitFor(`!!document.querySelector("#rrdCommentList [data-hgconcl-entry]")`, "提炼结论入口出现", 8000);
  const entries = await evaluate(`(() => {
    const list = document.getElementById("rrdCommentList");
    const all = list.querySelectorAll("[data-hgconcl-entry]");
    return { n: all.length, cid: all[0] && all[0].getAttribute("data-hgconcl-comment"),
      text: all[0] && all[0].textContent.trim(), off: all[0] && all[0].classList.contains("is-off"),
      c2: !!list.querySelector('[data-hgconcl-entry][data-hgconcl-comment="${C2}"]'),
      c3: !!list.querySelector('[data-hgconcl-entry][data-hgconcl-comment="${C3}"]') };
  })()`);
  assert(entries.n === 1 && entries.cid === C1, "只有 C1（未解决且有 2 条回复）出现提炼入口");
  assert(entries.text.indexOf("提炼结论") >= 0 && entries.off === false, "入口文案「✦ 提炼结论」且可用");
  assert(entries.c2 === false, "无回复的评论 C2 不出现入口");
  assert(entries.c3 === false, "已解决的评论 C3 不出现入口");

  console.log("\n[B] 提炼失败 → 重试 → 草稿卡");
  await evaluate(`window.__conclMode = "error"; true`);
  await click(`[data-hgconcl-entry][data-hgconcl-comment="${C1}"]`);
  await waitFor(`!!document.querySelector("#rrdCommentList .hgck-card .hgck-loading")`, "加载卡");
  const loadingTxt = await evaluate(`document.querySelector("#rrdCommentList .hgck-card .hgck-loading").textContent`);
  assert(/正在阅读 2 条回复/.test(loadingTxt), "加载卡显示条数与动作：" + loadingTxt.trim());
  await waitFor(`!!document.querySelector("#rrdCommentList .hgck-card .hgck-error")`, "错误提示");
  const errTxt = await evaluate(`document.querySelector("#rrdCommentList .hgck-card .hgck-error").textContent`);
  assert(/AI 服务暂时不可用/.test(errTxt) && /重试/.test(errTxt), "失败时卡片给出错误与重试/收起");
  assert(await evaluate("window.__conclCalls") === 1, "失败只发一次提炼请求");
  await evaluate(`window.__conclMode = "ok"; true`);
  await click(`#rrdCommentList [data-hgck="retry"][data-hgck-cid="${C1}"]`);
  await waitFor(`!!document.querySelector("#rrdCommentList .hgck-card .hgck-state .pill.ok")`, "重试后形成结论", 8000);
  const draft = await evaluate(`(() => {
    const card = document.querySelector("#rrdCommentList .hgck-card");
    return { state: card.querySelector(".pill.ok").textContent.trim(),
      cons: card.querySelector(".cons").textContent,
      text: (card.querySelector(".hgck-text")||{}).textContent || "",
      locEnd: card.querySelector('[data-hgck="loc"][data-loc="end"]').getAttribute("aria-pressed"),
      locInline: !card.querySelector('[data-hgck="loc"][data-loc="inline"]').disabled,
      note: card.querySelector(".hgck-note").textContent,
      actions: Array.prototype.map.call(card.querySelectorAll(".hgck-acts button"), b => b.getAttribute("data-hgck")) };
  })()`);
  assert(draft.state === "已形成结论" && /王磊/.test(draft.cons) && /刘恬恬/.test(draft.cons), "草稿卡展示已形成结论与参与人立场");
  assert(/锁定 10 分钟/.test(draft.text), "草稿卡展示 AI 提炼的结论文字");
  assert(draft.locEnd === "true" && draft.locInline === true, "写回位置默认文末，引用段落下方可用");
  assert(/草稿不写入正文/.test(draft.note) && /保存为第 \d+ 版/.test(draft.note), "脚注说明草稿不写入并标明下一版：" + draft.note);
  assert(["copy", "rewrite", "preview"].every(a => draft.actions.indexOf(a) >= 0), "动作含复制 / 改写 / 写入正文…");
  await shot("reader-draft-1440");

  console.log("\n[C] 依据展开、改写结论、位置切换");
  await click(`#rrdCommentList [data-hgck="basis"]`);
  const basis = await evaluate(`(() => {
    const b = document.querySelector("#rrdCommentList .hgck-basis");
    return { hidden: b.hidden, n: b.querySelectorAll(".bi").length, first: (b.querySelector(".bi b")||{}).textContent || "",
      label: document.querySelector("#rrdCommentList .hgck-more").textContent };
  })()`);
  assert(basis.hidden === false && basis.n === 2, "依据展开显示 2 条回复（不含主评论）");
  assert(/王磊 · 20:55/.test(basis.first) && /依据 2 条回复/.test(basis.label), "依据行带姓名与时间，按钮显示条数");
  await click(`#rrdCommentList [data-hgck="rewrite"]`);
  await waitFor(`!!document.querySelector("#rrdCommentList .hgck-edit")`, "改写编辑框");
  await evaluate(`(() => { const ta = document.querySelector("#rrdCommentList .hgck-edit");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, "   ");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector('#rrdCommentList [data-hgck="rw-save"]').click(); return true; })()`);
  await waitFor(`/结论不能为空/.test((document.querySelector(".toast")||{}).textContent || "")`, "空结论拦截", 3000);
  assert(await evaluate(`!!document.querySelector("#rrdCommentList .hgck-edit")`), "空结论不会保存，编辑框保留");
  const customText = "连续错误 5 次锁定 10 分钟（安全基线）；网关超时返回 504 并带 traceId。";
  await evaluate(`(() => { const ta = document.querySelector("#rrdCommentList .hgck-edit");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, ${JSON.stringify(customText)});
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector('#rrdCommentList [data-hgck="rw-save"]').click(); return true; })()`);
  await waitFor(`!!document.querySelector("#rrdCommentList .hgck-text")`, "改写保存");
  const rewritten = await evaluate(`({ text: document.querySelector("#rrdCommentList .hgck-text").textContent,
    basisRows: document.querySelectorAll("#rrdCommentList .hgck-basis .bi").length })`);
  assert(rewritten.text === customText, "改写后结论文字更新");
  assert(rewritten.basisRows === 2, "改写不影响依据列表");
  await click(`#rrdCommentList [data-hgck="loc"][data-loc="inline"]`);
  const locInline = await evaluate(`({ pressed: document.querySelector('#rrdCommentList [data-hgck="loc"][data-loc="inline"]').getAttribute("aria-pressed"),
    hint: document.querySelector("#rrdCommentList .hgck-loc-hint").textContent })`);
  assert(locInline.pressed === "true" && /原句保留不动/.test(locInline.hint), "切到引用段落下方，提示说明原句不动与偏移重算");
  await click(`#rrdCommentList [data-hgck="loc"][data-loc="end"]`);
  const locEnd = await evaluate(`document.querySelector("#rrdCommentList .hgck-loc-hint").textContent`);
  assert(/结论与决策/.test(locEnd), "切回文末，提示说明追加到「结论与决策」小节");

  console.log("\n[D] 文档更新 → 写入被拒（409）→ 陈旧态 → 重新提炼");
  await evaluate(`(async () => {
    const api = await import("./js/core/api.js");
    const doc = await api.API.get("/api/req-docs/${DOC}");
    await api.API.put("/api/req-docs/${DOC}", {
      reqId: doc.reqId, title: doc.title, content: doc.content + "\\n\\n## 3. 背景补充\\n\\n补充一段说明。\\n",
      status: doc.status || "active", format: doc.format || "markdown", docType: doc.docType,
      parentId: doc.parentId, categoryId: doc.categoryId, updatedAt: doc.updatedAt, final: true
    });
    return true;
  })()`);
  /* 页面里仍是旧正文：点写入进预览并确认，服务端按 baseUpdatedAt 拒绝（409），卡片应转入陈旧态 */
  await click(`#rrdCommentList [data-hgck="preview"]`);
  await waitFor(`!!document.querySelector("#hgConclPvLayer.open .hgcpv")`, "更新后预览仍可打开", 5000);
  await click(`#hgConclPvLayer [data-hgcpv="confirm"]`);
  await waitFor(`!!document.querySelector("#rrdCommentList .hgck-card .hgck-warn")`, "陈旧提示出现", 10000);
  await waitFor(`!document.querySelector("#hgConclPvLayer.open")`, "写入被拒后预览关闭", 5000);
  await waitFor(`/第 [0-9]+ 版 → 第 [0-9]+ 版/.test(document.querySelector("#rrdCommentList .hgck-warn").textContent)`, "陈旧提示带版本变化", 6000);
  const stale = await evaluate(`(() => {
    const card = document.querySelector("#rrdCommentList .hgck-card");
    const pv = card.querySelector('.hgck-acts [data-hgck="preview"]');
    return { warn: card.querySelector(".hgck-warn").textContent, disabled: pv && pv.disabled,
      hasRe: !!card.querySelector('[data-hgck="re-extract"]'), hasSee: !!card.querySelector('[data-hgck="see-change"]') };
  })()`);
  assert(/文档在提炼后已更新/.test(stale.warn) && stale.hasSee && stale.hasRe, "陈旧态说明原因并提供查看变更 / 重新提炼");
  assert(stale.disabled === true, "陈旧态禁写（写入正文按钮禁用）");
  await shot("reader-stale-1440");
  await click(`#rrdCommentList [data-hgck="re-extract"]`);
  await waitFor(`!document.querySelector("#rrdCommentList .hgck-card .hgck-warn") && !!document.querySelector("#rrdCommentList .hgck-card .pill.ok")`, "重新提炼回草稿", 8000);
  const freshText = await evaluate(`document.querySelector("#rrdCommentList .hgck-text").textContent`);
  assert(/按安全团队基线执行/.test(freshText), "重新提炼按最新正文返回新的草稿");

  console.log("\n[E] 写入预览弹窗");
  await click(`#rrdCommentList [data-hgck="preview"]`);
  await waitFor(`!!document.querySelector("#hgConclPvLayer.open .hgcpv")`, "预览弹窗打开", 5000);
  const pv = await evaluate(`(() => {
    const box = document.querySelector("#hgConclPvLayer .hgcpv");
    return { title: box.querySelector(".hgcpv-title").textContent,
      sub: box.querySelector(".hgcpv-sub").textContent,
      segs: box.querySelectorAll(".hgcpv-seg2 button").length,
      endPressed: box.querySelector('[data-hgcpv-loc="end"]').getAttribute("aria-pressed"),
      inlineDisabled: box.querySelector('[data-hgcpv-loc="inline"]').disabled,
      facts: box.querySelectorAll(".hgcpv-facts .fact").length,
      factTxt: box.querySelector(".hgcpv-facts").textContent,
      pvdh: (box.querySelector(".hgcpv-pvdh")||{}).textContent || "",
      ins: (box.querySelector(".hgcpv-ins .hgcpv-it")||{}).textContent || "",
      note: box.querySelector(".hgcpv-note").textContent };
  })()`);
  assert(pv.title.indexOf("写入正文") >= 0 && pv.title.indexOf(C1) >= 0, "弹窗标题标明评论线程");
  assert(pv.sub.indexOf(DOC_TITLE) >= 0 && /当前第 \d+ 版/.test(pv.sub) && /2 条讨论/.test(pv.sub), "弹窗副标题显示目标文档、版本与讨论数");
  assert(pv.segs === 2 && pv.endPressed === "true" && pv.inlineDisabled === false, "写回位置二选一，默认文末（引用段落下方可用）");
  assert(pv.facts === 6 && /原句/.test(pv.factTxt) && new RegExp(C1).test(pv.factTxt), "六项写入说明齐全");
  assert(/文末新增二级标题「4\. 结论与决策」/.test(pv.pvdh), "文末预览标出新加「4. 结论与决策」标题：" + pv.pvdh);
  assert(pv.ins === freshText, "预览块文字与草稿结论一致");
  assert(/确认后保存为新版本/.test(pv.note), "脚注说明保存新版本可撤销");
  await shot("reader-preview-end-1440");
  await click(`#hgConclPvLayer [data-hgcpv-loc="inline"]`);
  await waitFor(`!!document.querySelector("#hgConclPvLayer .hgcpv-hl")`, "引用位置预览", 3000);
  const pvInline = await evaluate(`(() => {
    const box = document.querySelector("#hgConclPvLayer .hgcpv");
    const p = box.querySelector(".hgcpv-pvd p");
    const ins = box.querySelector(".hgcpv-ins");
    return { hl: box.querySelector(".hgcpv-hl").textContent,
      before: p && p.firstChild ? p.firstChild.textContent : "",
      after: p && p.lastChild ? p.lastChild.textContent : "",
      arrow: (box.querySelector(".hgcpv-arrow")||{}).textContent || "",
      pressed: box.querySelector('[data-hgcpv-loc="inline"]').getAttribute("aria-pressed"),
      insPrev: ins && ins.previousElementSibling ? ins.previousElementSibling.className : "",
      set: !!box.querySelector(".hgcpv-ins .hgc-badge"),
      badge: (box.querySelector(".hgcpv-ins .hgc-badge")||{}).textContent || "",
      meta: (box.querySelector(".hgcpv-ins .hgcpv-im")||{}).textContent || "" };
  })()`);
  assert(pvInline.hl === "连续错误 5 次锁定 10 分钟" && pvInline.pressed === "true", "引用段落下方预览高亮原句");
  assert(/在引用段落下方插入/.test(pvInline.arrow) && /hgcpv-arrow/.test(pvInline.insPrev), "箭头说明在原句段落下方插入，预览块紧随箭头");
  assert(/登录成功后返回 token/.test(pvInline.before) && /。/.test(pvInline.after), "原句前后文保留在预览段落中");
  assert(pvInline.set === true && /AI 提炼结论/.test(pvInline.badge), "预览块徽标明确标示「AI 提炼结论」：" + pvInline.badge);
  assert(/由 AI 基于评论 #.*提炼，经 .+确认写入/.test(pvInline.meta), "预览块脚注明示 AI 提炼 + 人工确认：" + pvInline.meta);
  await shot("reader-preview-inline-1440");
  await click(`#hgConclPvLayer .hgcpv-foot [data-hgcpv="close"]`);
  await waitFor(`!document.getElementById("hgConclPvLayer").classList.contains("open")`, "关闭预览");

  console.log("\n[F] 引用段落下方写入正文");
  const edBefore = await docFromApi();
  await click(`#rrdCommentList [data-hgck="preview"]`);
  await waitFor(`!!document.querySelector("#hgConclPvLayer.open .hgcpv")`, "再次打开预览");
  const rePressed = await evaluate(`document.querySelector('#hgConclPvLayer [data-hgcpv-loc="inline"]').getAttribute("aria-pressed")`);
  assert(rePressed === "true", "重开预览沿用上次选择的位置（引用段落下方）");
  await click(`#hgConclPvLayer [data-hgcpv="confirm"]`);
  await waitFor(`!!document.querySelector('#rrdCommentList .hgck-card [data-hgck="undo"]')`, "写入成功后卡片显示撤销", 15000);
  await sleep(600);
  const applied = await evaluate(`(() => {
    const card = document.querySelector("#rrdCommentList .hgck-card");
    const body = document.getElementById("reqDocReaderBody") || document.getElementById("reqDocReader");
    const blk = body.querySelector(".hg-conclusion");
    /* Vditor 可编辑态可能把 HTML 块包一层容器：向上找到块级锚点，再看它前面的段落 */
    let anchor = blk, p = null;
    while(anchor && !p){
      let s = anchor.previousElementSibling;
      while(s){
        if(s.tagName === "P" && (s.textContent || "").indexOf("连续错误 5 次锁定 10 分钟") >= 0){ p = s; break; }
        s = s.previousElementSibling;
      }
      anchor = anchor.parentElement;
    }
    return { state: card.querySelector(".pill.ok").textContent.trim(),
      cons: card.querySelector(".cons").textContent,
      where: (card.querySelector(".hgck-where")||{}).textContent || "",
      text: (card.querySelector(".hgck-text")||{}).textContent || "",
      undo: !!card.querySelector('[data-hgck="undo"]'),
      cls: blk ? blk.className : "",
      btext: blk ? blk.querySelector(".hgc-text").textContent : "",
      from: blk ? (blk.querySelector(".hgc-from")||{}).textContent : "",
      badge: blk ? (blk.querySelector(".hgc-badge")||{}).textContent : "",
      foot: blk ? (blk.querySelector(".hgc-foot")||{}).textContent : "",
      ver: blk ? (blk.querySelector(".hgc-ver")||{}).textContent : "",
      lnk: blk ? (blk.querySelector(".hgc-lnk")||{}).textContent : "",
      prevTag: p ? p.tagName : "", prevTxt: p ? p.textContent : "" };
  })()`);
  assert(applied.state === "已写入正文" && /第 \d+ 版/.test(applied.cons) && /操作人/.test(applied.cons), "卡片切换为已写入正文并显示版本与操作人");
  assert(/引用段落下方/.test(applied.where) && applied.undo === true, "卡片显示写入位置并可撤销");
  assert(/hg-conclusion/.test(applied.cls) && /hgcc-/.test(applied.cls) && /hgl-inline/.test(applied.cls), "正文渲染出结论块且保留块/评论/位置类名：" + applied.cls);
  assert(applied.btext === freshText && /来自评论 #/.test(applied.from) && /第 \d+ 版/.test(applied.ver), "结论块内容、来源与版本正确");
  assert(/AI 提炼结论/.test(applied.badge) && /由 AI 基于评论 #.*的讨论提炼，经 .+确认写入/.test(applied.foot), "正文结论块标明由 AI 提炼、经人确认写入：" + applied.badge + " / " + applied.foot);
  assert(applied.lnk === "查看讨论", "结论块带「查看讨论」链接");
  assert(applied.prevTag === "P" && applied.prevTxt.indexOf("连续错误 5 次锁定 10 分钟") >= 0, "结论块紧跟在引用段落下方（" + applied.prevTag + "：" + String(applied.prevTxt || "").slice(0, 30) + "），原句未改");
  const afterApply = await docFromApi();
  const stored = String(afterApply.content || "");
  const idxQuote = stored.indexOf("连续错误 5 次锁定 10 分钟");
  const idxBlock = stored.indexOf('<div class="hg-conclusion');
  assert(idxBlock > idxQuote && idxQuote >= 0, "落库正文：结论块插在引用段落之后");
  assert(/hgl-inline/.test(stored) && stored.indexOf(freshText.replace(/[<>]/g, "")) >= 0, "落库正文保留完整结论块 HTML");
  assert(stored.indexOf("登录成功后返回 token，有效期 2 小时。") >= 0, "落库正文原有段落完整保留");
  const vAfterApply = await historyVersion();
  assert(vAfterApply >= 2, "写入后历史版本递增到第 " + vAfterApply + " 版");
  const commentsAfter = sql(`SELECT CONCAT(SUM(resolved_at IS NULL), '/', SUM(resolved_at IS NOT NULL)) FROM req_doc_comment WHERE doc_id='${DOC}'`);
  assert(commentsAfter === "5/1", "写入不改评论数量与解决状态：" + commentsAfter);
  const origQuoteGone = String(edBefore.content || "").indexOf("hg-conclusion") < 0;
  assert(origQuoteGone, "写入前正文没有结论块");
  await shot("reader-applied-1440");
  await evaluate(`(() => { const lnk = document.querySelector(".hg-conclusion .hgc-lnk"); if(lnk) lnk.click(); return true; })()`);
  await waitFor(`(document.querySelector("#rrdCommentList [data-rrd-comment-id='${C1}']")||{classList:{contains:()=>false}}).classList.contains("flash")`, "点查看讨论定位并高亮原评论", 5000);
  assert(true, "结论块「查看讨论」回到评论侧栏并高亮原线程");
  await click(`#rrdCommentList [data-hgck="locate"]`);
  await waitFor(`!!document.querySelector("#reqDocReader .hg-conclusion.flash")`, "卡片定位正文结论块", 4000);
  assert(true, "卡片「定位到正文」滚动并高亮正文结论块");

  console.log("\n[G] 撤销写入");
  await click(`#rrdCommentList .hgck-card [data-hgck="undo"]`);
  await waitFor(`!document.querySelector('#rrdCommentList .hgck-card [data-hgck="undo"]') && !!document.querySelector("#rrdCommentList .hgck-card .hgck-text")`, "撤销后回到草稿", 15000);
  await sleep(500);
  const undone = await evaluate(`(() => {
    const card = document.querySelector("#rrdCommentList .hgck-card");
    const body = document.getElementById("reqDocReaderBody") || document.getElementById("reqDocReader");
    return { pill: card.querySelector(".pill").textContent.trim(),
      preview: !!card.querySelector('[data-hgck="preview"]'), block: !!body.querySelector(".hg-conclusion"),
      text: card.querySelector(".hgck-text").textContent };
  })()`);
  assert(undone.pill === "已形成结论" && undone.preview === true && undone.block === false, "撤销后正文块消失、卡片回到可再次写入的草稿");
  assert(undone.text === freshText, "撤销后草稿文字保留");
  const afterUndo = await docFromApi();
  const storedAfterUndo = String(afterUndo.content || "");
  assert(storedAfterUndo.indexOf("hg-conclusion") < 0 && storedAfterUndo.indexOf("连续错误 5 次锁定 10 分钟。") >= 0, "撤销后落库正文移除结论块且原句仍在");
  const vAfterUndo = await historyVersion();
  assert(vAfterUndo === vAfterApply + 1, "撤销同样留历史版本（" + vAfterApply + " → " + vAfterUndo + "）");
  assert(sql(`SELECT COUNT(*) FROM req_doc_comment WHERE doc_id='${DOC}'`) === "6", "撤销不改动评论与回复");
  await shot("reader-undone-1440");

  console.log("\n[H] 编辑页：未达成一致 → 重新提炼 → 文末写入");
  await openEditor();
  await waitFor(`!!document.querySelector("#reqDocCommentList [data-hgconcl-entry]")`, "编辑页提炼入口", 8000);
  assert(await evaluate(`document.querySelectorAll("#reqDocCommentList [data-hgconcl-entry]").length === 1`), "编辑页同样只对未解决且有回复的线程显示入口");
  await evaluate(`window.__conclMode = "open"; true`);
  await click(`#reqDocCommentList [data-hgconcl-entry][data-hgconcl-comment="${C1}"]`);
  await waitFor(`!!document.querySelector("#reqDocCommentList .hgck-card .pill.warn")`, "未达成一致态", 8000);
  const openState = await evaluate(`(() => {
    const card = document.querySelector("#reqDocCommentList .hgck-card");
    return { pill: card.querySelector(".pill.warn").textContent.trim(),
      cons: card.querySelector(".cons").textContent,
      gaps: card.querySelectorAll(".hgck-gap .gp").length,
      hint: (card.querySelector(".hgck-hint2")||{}).textContent || "",
      preview: !!card.querySelector('[data-hgck="preview"]'),
      acts: Array.prototype.map.call(card.querySelectorAll(".hgck-acts button"), b => b.getAttribute("data-hgck")),
      note: card.querySelector(".hgck-note").textContent };
  })()`);
  assert(openState.pill === "尚未形成结论" && /持不同意见/.test(openState.cons), "未达成一致时展示警示与分歧参与人");
  assert(openState.gaps >= 2 && /还缺：/.test(openState.hint), "列出各方立场与还缺什么");
  assert(openState.preview === false && /未达成一致，暂不可写入/.test(openState.note), "未达成一致不出现写入入口");
  assert(["copy-gap", "discuss", "re-extract"].every(a => openState.acts.indexOf(a) >= 0), "提供复制分歧 / 继续讨论 / 重新提炼");
  await shot("editor-open-1440");
  await evaluate(`window.__conclMode = "ok"; true`);
  await click(`#reqDocCommentList [data-hgck="re-extract"]`);
  await waitFor(`!!document.querySelector("#reqDocCommentList .hgck-card .pill.ok")`, "编辑页重新提炼回草稿", 8000);
  await click(`#reqDocCommentList [data-hgck="preview"]`);
  await waitFor(`!!document.querySelector("#hgConclPvLayer.open .hgcpv")`, "编辑页预览弹窗");
  const edPvdh = await evaluate(`document.querySelector("#hgConclPvLayer .hgcpv-pvdh").textContent`);
  assert(/文末新增二级标题「4\. 结论与决策」/.test(edPvdh), "文末预览标出新增二级标题：" + edPvdh);
  await click(`#hgConclPvLayer [data-hgcpv="confirm"]`);
  await waitFor(`!!document.querySelector('#reqDocCommentList .hgck-card [data-hgck="undo"]')`, "编辑页写入成功", 15000);
  await sleep(700);
  const edApplied = await evaluate(`(() => {
    const card = document.querySelector("#reqDocCommentList .hgck-card");
    return { state: card.querySelector(".pill.ok").textContent.trim(),
      where: (card.querySelector(".hgck-where")||{}).textContent || "",
      preview: (() => { const p = document.getElementById("reqDocMdPreview"); return p && !p.hidden ? !!p.querySelector(".hg-conclusion") : null; })(),
      textareaHas: (() => { const t = document.getElementById("reqDocMdCanvas"); return t && !t.hidden ? t.value.indexOf("hg-conclusion") >= 0 : null; })() };
  })()`);
  assert(edApplied.state === "已写入正文" && /文末/.test(edApplied.where), "编辑页写入后卡片显示已写入正文（文末位置）");
  assert(edApplied.preview !== false || edApplied.textareaHas === true, "编辑页正文区可见结论块（预览 " + edApplied.preview + " / 源码 " + edApplied.textareaHas + "）");
  const edAfter = await docFromApi();
  const edStored = String(edAfter.content || "");
  assert(/## 4\. 结论与决策/.test(edStored) && /hgl-end/.test(edStored) && /<div class="hg-conclusion/.test(edStored), "落库正文新增「4. 结论与决策」并追加结论块");
  const hPos = edStored.indexOf("## 4. 结论与决策");
  const bPos = edStored.indexOf('<div class="hg-conclusion');
  assert(hPos >= 0 && bPos > hPos, "结论块位于「结论与决策」标题之下、文末");
  const vEd = await historyVersion();
  assert(vEd === vAfterUndo + 1, "编辑页写入版本继续递增（" + vAfterUndo + " → " + vEd + "）");
  await shot("editor-applied-1440");
  await click(`#reqDocCommentList .hgck-card [data-hgck="undo"]`);
  await waitFor(`!document.querySelector('#reqDocCommentList .hgck-card [data-hgck="undo"]') && !!document.querySelector("#reqDocCommentList .hgck-card .hgck-text")`, "编辑页撤销回草稿", 15000);
  await sleep(600);
  const edUndo = await docFromApi();
  const edUndoStored = String(edUndo.content || "");
  assert(edUndoStored.indexOf("hg-conclusion") < 0 && edUndoStored.indexOf("结论与决策") < 0, "编辑页撤销移除结论块与自动追加的小节标题");
  const vEdUndo = await historyVersion();
  assert(vEdUndo === vEd + 1, "编辑页撤销留历史版本（" + vEd + " → " + vEdUndo + "）");

  console.log("\n[I] 能力不可用时入口置灰");
  await evaluate(`sessionStorage.setItem("aiCapsOff", "1"); true`);
  await call("Page.navigate", { url: BASE + "/" });
  await sleep(600);
  await waitFor(`document.readyState === "complete" && !!document.body && !!document.body.dataset.view`, "刷新后页面就绪", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "刷新后初始化", 25000);
  await openDoc();
  await waitFor(`!!document.querySelector("#rrdCommentList [data-hgconcl-entry]")`, "置灰入口出现", 8000);
  const offEntry = await evaluate(`(() => { const b = document.querySelector("#rrdCommentList [data-hgconcl-entry]");
    return { disabled: b.disabled, off: b.classList.contains("is-off"), title: b.title }; })()`);
  assert(offEntry.disabled === true && offEntry.off === true, "模型未配置时提炼入口置灰");
  assert(/未配置/.test(offEntry.title), "置灰带原因：" + offEntry.title);
  await evaluate(`sessionStorage.removeItem("aiCapsOff"); true`);

  console.log("\n[J] 390 窄屏与暗色主题");
  await evaluate(`localStorage.removeItem("ds.rrdCommentsOpen"); true`);
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call("Page.navigate", { url: BASE + "/" });
  await sleep(600);
  await waitFor(`document.readyState === "complete" && !!document.body && !!document.body.dataset.view`, "390 页面就绪", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "390 初始化", 25000);
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocComments(${JSON.stringify(DOC)})); true`);
  await waitFor(`!!document.querySelector("#rrdCommentList [data-hgconcl-entry]")`, "390 评论面板入口", 12000);
  await evaluate(`window.__conclMode = "ok"; true`);
  await click(`[data-hgconcl-entry][data-hgconcl-comment="${C1}"]`);
  await waitFor(`!!document.querySelector("#rrdCommentList .hgck-card .pill.ok")`, "390 草稿卡", 8000);
  assert(await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`), "390 无横向溢出");
  await shot("reader-390");
  await evaluate(`document.documentElement.setAttribute("data-theme", "dark"); true`);
  await sleep(200);
  await shot("reader-390-dark");
  await evaluate(`document.documentElement.setAttribute("data-theme", "light"); true`);
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: BASE + "/" });
  await sleep(600);
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "1440 初始化", 25000);
  await openDoc();
  await waitFor(`!!document.querySelector("#rrdCommentList [data-hgconcl-entry]")`, "1440 入口", 8000);
  await evaluate(`window.__conclMode = "ok"; true`);
  await click(`[data-hgconcl-entry][data-hgconcl-comment="${C1}"]`);
  await waitFor(`!!document.querySelector("#rrdCommentList .hgck-card .pill.ok")`, "1440 草稿卡", 8000);
  await evaluate(`document.documentElement.setAttribute("data-theme", "dark"); true`);
  await sleep(200);
  await click(`#rrdCommentList [data-hgck="preview"]`);
  await waitFor(`!!document.querySelector("#hgConclPvLayer.open .hgcpv")`, "暗色预览弹窗");
  await shot("reader-dark-preview-1440");
  await click(`#hgConclPvLayer .hgcpv-foot [data-hgcpv="close"]`);

  await sleep(300);
  const errors = cdp.errors.filter(e => !/favicon/.test(e));
  assert(errors.length === 0, "无页面异常/控制台错误" + (errors.length ? "：" + errors.join(" | ") : ""));

  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
}catch(e){
  failed++;
  console.error("E2E 异常：" + (e && e.message));
  try{ if(globalThis.__dbgErrors && globalThis.__dbgErrors.length) console.error("  页面错误：" + globalThis.__dbgErrors.join(" | ")); }catch(_){}
  try{ const dbg = await evaluate(`(() => ({ hash: location.hash, path: location.pathname,
    hasList: !!document.getElementById("rrdCommentList"),
    listHtml: (document.getElementById("rrdCommentList")||{}).innerHTML?.slice(0, 300) || "",
    card: (document.querySelector("#rrdCommentList .hgck-card")||{}).outerHTML?.slice(0, 500) || "",
    warn: (document.querySelector("#rrdCommentList .hgck-warn")||{}).textContent || "",
    cardTail: (document.querySelector("#rrdCommentList .hgck-card")||{}).textContent?.slice(-160) || "",
    aside: (() => { const a = document.getElementById("rrdComments"); return a ? a.className + " hidden=" + a.hidden : "none"; })(),
    items: document.querySelectorAll("#rrdCommentList .reqdoc-comment-item").length,
    toast: (document.querySelector(".toast")||{}).textContent || "" }))()`);
    console.error("  页面状态：" + JSON.stringify(dbg)); }catch(_){}
  try{
    const d2 = await evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/req-docs/${DOC}")).then(d => ({ updatedAt: d.updatedAt, len: (d.content||"").length, tail: (d.content||"").slice(-40) }))`);
    console.error("  文档当前：" + JSON.stringify(d2));
    const h2 = await evaluate(`import("./js/core/api.js").then(m => m.API.getAllPages("/api/req-docs/${DOC}/history")).then(rows => rows.map(r => r.versionNo))`);
    console.error("  历史版本：" + JSON.stringify(h2));
  }catch(_){}
  try{ await shot("failure"); }catch(_){}
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.error("清理失败：" + e.message); }
  process.exitCode = failed ? 1 : 0;
}
