/* 文档划线评论「引用失效 / 多处同文 / 历史版本评论」端到端验证
 * A 当前版本：被删原句的评论不消失，收进「引用已失效」折叠组，卡片带失效徽标
 * B 当前版本：同一句出现两次不猜位置，点引用弹候选，选择后正文闪烁定位
 * C 当前版本：唯一命中仍按文本兜底高亮，点引用能滚到正文
 * D 历史阅读态：只显示该版本时间点已存在的评论，引用在快照正文里按文本高亮
 * E 历史阅读态：快照里已删掉的引用标失效；评论面板可收起
 * F 恢复旧版本后，失效引用自动复活（状态是渲染时算的，不写库）
 * 数据：E2Ews01 + E2Eu01，自建 1 项目 / 1 文档 / 4 评论 / 2 快照，按精确 ID 清理。
 * 运行前需预览与后端在线（E2E_BASE 可指向隔离栈）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const UID = "E2Eu01";
const PJ = "E2EpjDgl";
const DOC = "E2EdocDgl";
const C_DEL = "E2EcmtDel";
const C_DUP = "E2EcmtDup";
const C_UNI = "E2EcmtUni";
const C_PLAIN = "E2EcmtPla";
const C_NEW = "E2EcmtNew";
const H1 = "E2EhistDgl1";
const H2 = "E2EhistDgl2";
const T1 = "E2E失效引用文档";
const Q_DEL = "待删除句：这句将在新版本里被删掉，评论仍应保留。";
const Q_DUP = "重复句：这条会被评论引用，并且正文里出现两次。";
const Q_UNI = "唯一句：这段只出现一次，用来验证文本兜底高亮。";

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

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9484);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-comment-dangling-"));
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
  const out = "/tmp/hg-doc-dangling-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM requirement_doc_history WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM req_doc_comment WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM requirement_doc WHERE id='${DOC}'`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${DOC}','${PJ}')`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function docContent(withDeleted){
  return [
    "# " + T1,
    "",
    Q_DUP,
    "",
    "中间段落：用来把两次相同文字隔开。",
    "",
    Q_DUP,
    "",
    withDeleted ? Q_DEL : "（这一版删掉了上面那句待删除的话）",
    "",
    Q_UNI,
    "",
    "结尾段落。"
  ].join("\n");
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E失效引用项目', 'active', 'standard', '${UID}', 94)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', '${UID}', 'write')`);
  const cur = docContent(false).replace(/'/g, "''");
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, category_id, parent_id, title, doc_type, content, format,
         content_brief, status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', '${PJ}', NULL, NULL, '${T1}', 'technical',
         '${cur}', 'markdown', '${T1}', 'active', NOW(), 'team', 'e2eowner', '${UID}')`);
  /* 两个快照：第 1 版还含「待删除句」，第 2 版已删；当前正文与第 2 版一致 */
  const full = docContent(true).replace(/'/g, "''");
  const deleted = docContent(false).replace(/'/g, "''");
  sql(`INSERT INTO requirement_doc_history (id, doc_id, workspace_id, version_no, title, content, format,
         saved_by, saved_by_user_id, created_at)
       VALUES ('${H1}', '${DOC}', '${WS}', 1, '${T1}', '${full}', 'markdown', 'e2eowner', '${UID}',
         DATE_SUB(NOW(), INTERVAL 1 HOUR))`);
  sql(`INSERT INTO requirement_doc_history (id, doc_id, workspace_id, version_no, title, content, format,
         saved_by, saved_by_user_id, created_at)
       VALUES ('${H2}', '${DOC}', '${WS}', 2, '${T1}', '${deleted}', 'markdown', 'e2eowner', '${UID}',
         DATE_SUB(NOW(), INTERVAL 30 MINUTE))`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${C_DEL}', '${WS}', '${DOC}', '${UID}', '这句删掉后评论还得留着', '${Q_DEL}', DATE_SUB(NOW(), INTERVAL 2 HOUR))`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${C_DUP}', '${WS}', '${DOC}', '${UID}', '同样的话出现两次，不要猜位置', '${Q_DUP}', DATE_SUB(NOW(), INTERVAL 2 HOUR))`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${C_UNI}', '${WS}', '${DOC}', '${UID}', '唯一命中按文本定位', '${Q_UNI}', DATE_SUB(NOW(), INTERVAL 2 HOUR))`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, created_at)
       VALUES ('${C_PLAIN}', '${WS}', '${DOC}', '${UID}', '文档级评论，没有引用', DATE_SUB(NOW(), INTERVAL 3 HOUR))`);
  /* 第 2 版之后才出现的评论：历史阅读态里不应出现 */
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, created_at)
       VALUES ('${C_NEW}', '${WS}', '${DOC}', '${UID}', '这条评论比快照更新，历史里看不见', DATE_SUB(NOW(), INTERVAL 5 MINUTE))`);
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
  const openDoc = async id => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await waitFor(`(() => { const n = document.querySelector('#reqDocSplitTree .rs-node.active'); return !!n && n.textContent.indexOf("E2E") >= 0; })()`, "左树选中文档", 25000);
    await waitFor(`!!document.querySelector('#reqDocReaderBody p, #reqDocReaderBody h1')`, "正文渲染", 15000);
    await sleep(300);
  };
  const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
  const openComments = async () => {
    await click("#rrdCommentsBtn");
    await waitFor(`document.querySelectorAll('#rrdCommentList .reqdoc-comment-item').length >= 4`, "评论列表", 15000);
  };
  const gotoHistoryRead = async ver => {
    await evaluate(`location.hash = ${JSON.stringify("#/dochistory?doc=" + DOC + "&version=" + ver + "&mode=read&view=unified")}; true`);
    await waitFor(`!!document.getElementById('reqDocHistoryReadBody') && document.querySelectorAll('#reqDocHistoryComments .rhc-item').length > 0`, "历史阅读态评论", 20000);
    await sleep(300);
  };

  await call("Page.navigate", { url: BASE + "/" });
  await login();
  await openDoc(DOC);

  console.log("\n[A] 当前版本：被删原句的评论不消失，收进失效组");
  await openComments();
  assert(await evaluate(`!!document.querySelector('[data-rrd-comment-id="${C_DEL}"]')`), "被删原句的评论仍在列表里");
  assert(await evaluate(`!!document.querySelector('[data-rrd-comment-id="${C_DEL}"] .qc-stale')`), "评论卡引用块带「引用已失效」徽标");
  assert(await evaluate(`(() => { const h = document.querySelector('[data-rrd-stale-toggle]'); return !!h && h.textContent.indexOf("引用已失效") >= 0; })()`), "未解决筛选下有「引用已失效」折叠组");
  assert(await evaluate(`(() => { const h = document.querySelector('[data-rrd-stale-toggle]'); return !!h && h.textContent.indexOf("1") >= 0; })()`), "失效组计数为 1");
  const filterTip = await evaluate(`(() => { const b = document.querySelector('#rrdcFilter [data-rrd-cfilter="unresolved"]'); return b ? b.title : ""; })()`);
  assert(/引用已失效/.test(filterTip), "未解决按钮提示失效条数（" + filterTip + "）");
  assert(await evaluate(`!document.querySelector('#reqDocReaderBody mark.rrd-hl') || ![...document.querySelectorAll('#reqDocReaderBody mark.rrd-hl')].some(m => m.textContent.indexOf("待删除句") >= 0)`), "失效引用不会再在正文乱标");
  await shot("current-stale");

  console.log("\n[B] 多处同文：不猜位置，候选列表让用户选");
  assert(await evaluate(`!!document.querySelector('[data-rrd-comment-id="${C_DUP}"] .reqdoc-comment-quote.is-multi')`), "多处同文的引用块标为需选择");
  await click(`[data-rrd-comment-id="${C_DUP}"] .reqdoc-comment-quote.is-multi`);
  await waitFor(`!!document.querySelector('.rrd-quote-pick')`, "候选浮层", 10000);
  const pickN = await evaluate(`document.querySelectorAll('.rrd-quote-pick .qp-item').length`);
  assert(pickN === 2, "候选数为 2（实际 " + pickN + "）");
  await click(".rrd-quote-pick .qp-item");
  await waitFor(`!!document.querySelector('#reqDocReaderBody mark.rrd-quote-flash')`, "选中后正文闪烁", 10000);
  assert(true, "选择候选后正文定位闪烁");
  await shot("multi-picker");

  console.log("\n[C] 唯一命中：文本兜底高亮，点引用可滚到正文");
  const uniMark = await evaluate(`(() => {
    const ms = [...document.querySelectorAll('#reqDocReaderBody mark.rrd-hl')];
    const m = ms.filter(x => x.textContent.indexOf("唯一句") >= 0)[0];
    if(!m) return null;
    const cs = getComputedStyle(m);
    return { cls: m.className, text: m.textContent, border: cs.borderBottomStyle, bg: cs.backgroundColor };
  })()`);
  assert(!!uniMark, "唯一引用在正文里有高亮");
  assert(uniMark && /rrd-hl--text/.test(uniMark.cls), "文本兜底高亮带虚线样式类");
  assert(uniMark && uniMark.border === "dashed", "文本兜底高亮实际渲染为虚线下划线（" + (uniMark && uniMark.border) + "）");
  assert(uniMark && uniMark.bg === "rgb(255, 243, 176)", "文本兜底仍用浅黄底色，不改变原有观感（" + (uniMark && uniMark.bg) + "）");
  await click(`[data-rrd-comment-id="${C_UNI}"] .reqdoc-comment-quote`);
  await waitFor(`!!document.querySelector('#reqDocReaderBody mark.rrd-hl.is-flash')`, "点击引用后正文闪烁", 10000);
  assert(true, "点击引用能定位回正文");
  await shot("unique-locate");

  console.log("\n[D] 历史阅读态：评论按版本时间点过滤，引用在快照里高亮");
  await gotoHistoryRead(H1);
  const d = await evaluate(`(() => {
    const items = [...document.querySelectorAll('#reqDocHistoryComments .rhc-item')];
    return {
      n: items.length,
      text: document.querySelector('#reqDocHistoryComments').textContent,
      marks: [...document.querySelectorAll('#reqDocHistoryReadBody mark.rh-cmt')].map(m => m.textContent),
      delQuote: (() => { const el = document.querySelector('[data-rh-cmt-id="${C_DEL}"] .reqdoc-comment-quote'); return el ? el.className : ""; })(),
      dupQuote: (() => { const el = document.querySelector('[data-rh-cmt-id="${C_DUP}"] .reqdoc-comment-quote'); return el ? el.className : ""; })()
    };
  })()`);
  assert(d.n === 4, "第 1 版时已存在 4 条评论（实际 " + d.n + "）");
  assert(d.text.indexOf("这条评论比快照更新") < 0, "晚于快照的评论不出现在历史里");
  assert(d.marks.some(t => t.indexOf("待删除句") >= 0), "第 1 版快照里被引用的原句仍有高亮");
  assert(/is-text/.test(d.delQuote), "快照里能找到的引用标为文本匹配");
  assert(/is-multi/.test(d.dupQuote), "多处同文在历史里同样需要选择");
  await shot("history-v1");
  await click(`[data-rh-cmt-id="${C_DUP}"] .reqdoc-comment-quote.is-multi`);
  await waitFor(`!!document.querySelector('.rrd-quote-pick') && document.querySelectorAll('.rrd-quote-pick .qp-item').length === 2`, "历史候选浮层", 10000);
  await click(".rrd-quote-pick .qp-item");
  await waitFor(`!!document.querySelector('#reqDocHistoryReadBody mark.rrd-quote-flash')`, "历史选中后闪烁", 10000);
  assert(true, "历史快照里选择候选后正文闪烁");

  console.log("\n[E] 历史阅读态：快照里已删的引用标失效；面板可收起");
  await gotoHistoryRead(H2);
  const e = await evaluate(`(() => {
    const el = document.querySelector('[data-rh-cmt-id="${C_DEL}"] .reqdoc-comment-quote');
    return {
      done: !!document.getElementById('reqDocHistoryComments'),
      cls: el ? el.className : "",
      badge: el ? el.textContent : "",
      hasMark: [...document.querySelectorAll('#reqDocHistoryReadBody mark.rh-cmt')].some(m => m.textContent.indexOf("待删除句") >= 0)
    };
  })()`);
  assert(e.done, "第 2 版阅读态评论面板仍在");
  assert(/is-stale/.test(e.cls) && /引用已失效/.test(e.badge), "第 2 版里被删原句的引用标失效");
  assert(!e.hasMark, "失效引用不在快照正文里乱标");
  await click("#reqDocHistoryCommentsBtn");
  assert(await evaluate(`document.getElementById('reqDocHistoryComments').hidden === false`), "评论面板可展开");
  await shot("history-v2-stale");
  await click("#reqDocHistoryCommentsBtn");
  assert(await evaluate(`document.getElementById('reqDocHistoryComments').hidden === true`), "评论面板可再次收起");

  console.log("\n[F] 390 窄屏：历史阅读态评论面板堆叠，不横向溢出");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await gotoHistoryRead(H1);
  await sleep(400);
  const mob = await evaluate(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, panel: !!document.getElementById('reqDocHistoryComments') })`);
  assert(mob.sw <= mob.iw + 1, "390 无横向溢出（" + mob.sw + "/" + mob.iw + "）");
  assert(mob.panel, "390 评论面板仍在");
  await shot("history-390");
  await call("Emulation.clearDeviceMetricsOverride");

  console.log("\n[G] 恢复旧版本后，失效引用自动复活");
  const restored = await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/req-docs/${DOC}/restore", { historyId: "${H1}" })).then(() => true).catch(e => e.message)`);
  assert(restored === true, "恢复第 1 版成功" + (restored === true ? "" : "：" + restored));
  await call("Page.navigate", { url: BASE + "/#/requirements" });
  await waitFor("document.readyState === 'complete' && document.body && document.body.dataset.view", "恢复后重载", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "恢复后初始化", 20000);
  await openDoc(DOC);
  await openComments();
  const f = await evaluate(`(() => {
    const ms = [...document.querySelectorAll('#reqDocReaderBody mark.rrd-hl')];
    return {
      delMark: ms.some(m => m.textContent.indexOf("待删除句") >= 0),
      staleBadge: !!document.querySelector('[data-rrd-comment-id="${C_DEL}"] .qc-stale'),
      staleGroup: !!document.querySelector('[data-rrd-stale-toggle]')
    };
  })()`);
  assert(f.delMark, "恢复后原句重新出现并带高亮");
  assert(!f.staleBadge, "评论不再标「引用已失效」");
  assert(!f.staleGroup, "失效折叠组消失");
  await shot("after-restore");

  const errs = cdp.errors.filter(e => !/favicon|ResizeObserver/.test(e));
  assert(errs.length === 0, "无页面异常/控制台错误" + (errs.length ? "：" + errs.slice(0, 3).join(" | ") : ""));
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
}catch(e){
  failed++;
  console.log("\n致命错误：" + (e && e.stack || e));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){}
}
process.exit(failed ? 1 : 0);
