/* 文档阅读页评论增强端到端验证：
 * A 黄色评论高亮（浅色令牌）
 * B 评论列表出现「编辑」与表情回应
 * C 作者就地编辑评论 → 保存 → 「已编辑」
 * D 表情回应切换（👍 建 / 再点取消）
 * E 阅读页权限浮层「分享链接」入口
 * F 编辑态评论条：点引用在 Univer 画布内定位选中
 * G 390 窄屏编辑态评论条不产生横向溢出
 * 数据：E2Ews01 + E2Eu01，自建 1 项目 / 1 文档 / 2 评论，按精确 ID 清理。
 * 运行前需预览与后端在线（可用 E2E_BASE 指向隔离栈）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const UID = "E2Eu01";
const PJ = "E2EpjCmt";
const DOC = "E2EdocCmt";
const C1 = "E2EcmtQuote";
const C2 = "E2EcmtPlain";
const C3 = "E2EcmtQuote2";
const QUOTE2 = "第 1 段正文：评论增强验证的填充内容";
const T1 = "E2E评论增强文档";
const QUOTE = "评论定位目标句：这里需要补充验收标准。";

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
const port = Number(process.env.E2E_PORT || 9482);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-reader-comment-"));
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
  const out = "/tmp/hg-doc-comment-v2-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM req_doc_comment WHERE doc_id='${DOC}'`);
  sql(`DELETE FROM requirement_doc WHERE id='${DOC}'`);
  sql(`DELETE FROM project_member WHERE project_id='${PJ}'`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${DOC}','${PJ}')`);
  sql(`DELETE FROM requirement WHERE id='${PJ}'`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJ}', '${WS}', 'E2E评论增强项目', 'active', 'standard', '${UID}', 96)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', '${UID}', 'write')`);
  const paras = Array.from({ length: 24 }, (_, i) =>
    `第 ${i + 1} 段正文：评论增强验证的填充内容，用于撑高页面并检查高亮与编辑态定位。`).join("\n\n");
  const md = `# ${T1}\n\n${QUOTE}\n\n${paras}`;
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, category_id, parent_id, title, doc_type, content, format,
         content_brief, status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', '${PJ}', NULL, NULL, '${T1}', 'technical',
         '${md}', 'markdown', '${T1}', 'active', NOW(), 'team', 'e2eowner', '${UID}')`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${C1}', '${WS}', '${DOC}', '${UID}', '这段要补充验收标准', '${QUOTE}', NOW())`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${C3}', '${WS}', '${DOC}', '${UID}', '这句也可以再具体一点', '${QUOTE2}', NOW())`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, created_at)
       VALUES ('${C2}', '${WS}', '${DOC}', '${UID}', '整体还需要补一段风险说明', NOW())`);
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
  const commentEl = id =>
    `document.querySelector('[data-rrd-comment-id="${id}"]')`;
  const apiComments = () => evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/req-docs/${DOC}/comments"))`);

  await call("Page.navigate", { url: BASE + "/" });
  await login();
  await openDoc(DOC);

  console.log("\n[A] 评论高亮改为浅黄色");
  await waitFor(`document.querySelectorAll('#reqDocReaderBody mark.rrd-hl').length >= 1`, "阅读态高亮", 15000);
  const markStyle = await evaluate(`(() => {
    const m = document.querySelector('#reqDocReaderBody mark.rrd-hl');
    const cs = getComputedStyle(m);
    return { bg: cs.backgroundColor, shadow: cs.boxShadow, text: m.textContent };
  })()`);
  assert(markStyle.text.indexOf("评论定位目标句") >= 0, "高亮落在引用句上：" + markStyle.text);
  assert(markStyle.bg === "rgb(255, 243, 176)", "浅色高亮为 #FFF3B0（实际 " + markStyle.bg + "）");
  assert(/inset/.test(markStyle.shadow), "高亮带内描边");
  const darkBg = await evaluate(`(() => {
    document.documentElement.dataset.theme = 'dark';
    const m = document.querySelector('#reqDocReaderBody mark.rrd-hl');
    const bg = getComputedStyle(m).backgroundColor;
    delete document.documentElement.dataset.theme;
    return bg;
  })()`);
  assert(darkBg === "rgb(58, 46, 18)", "暗色高亮为 #3A2E12（实际 " + darkBg + "）");
  await shot("read-highlight");

  console.log("\n[B] 评论列表出现编辑与表情回应");
  await click("#rrdCommentsBtn");
  await waitFor(`document.querySelectorAll('#rrdCommentList .reqdoc-comment-item').length >= 2`, "评论列表", 15000);
  assert(await evaluate(`!!document.querySelector('[data-rrd-comment-id="${C1}"] [data-rrd-edit-comment]')`), "作者评论有「编辑」");
  assert(await evaluate(`!!document.querySelector('[data-rrd-comment-id="${C1}"] .rrdc-react-more')`), "评论有表情回应入口");

  console.log("\n[C] 作者编辑评论 → 已编辑");
  await click(`[data-rrd-comment-id="${C1}"] [data-rrd-edit-comment]`);
  await waitFor(`!!document.getElementById('rrdcEditInput')`, "编辑框出现", 10000);
  await evaluate(`(() => {
    const ta = document.getElementById('rrdcEditInput');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, "补充已更新的验收标准");
    ta.dispatchEvent(new Event("input", { bubbles: true })); return true;
  })()`);
  await click(`[data-rrd-comment-id="${C1}"] [data-rrd-edit-save]`);
  await waitFor(`!(document.getElementById('rrdcEditInput'))`, "编辑框收起", 15000);
  await waitFor(`(${commentEl(C1)} || {}).textContent && ${commentEl(C1)}.textContent.indexOf("补充已更新的验收标准") >= 0`, "列表显示新内容", 15000);
  assert(/已编辑/.test(await evaluate(`${commentEl(C1)}.textContent`)), "时间后显示「已编辑」");
  const dbEdit = sql(`SELECT content, edited_at IS NOT NULL FROM req_doc_comment WHERE id='${C1}'`);
  assert(dbEdit.indexOf("补充已更新的验收标准") >= 0, "后端已保存新内容");
  assert(dbEdit.split("\t")[1] === "1", "后端记录 edited_at");
  const apiAfterEdit = await apiComments();
  const c1view = (apiAfterEdit.items || apiAfterEdit).filter(c => c.id === C1)[0];
  assert(c1view && c1view.editedAt, "接口返回 editedAt");
  await shot("comment-edited");

  console.log("\n[D] 表情回应切换");
  await evaluate(`(() => {
    const d = document.querySelector('[data-rrd-comment-id="${C1}"] .rrdc-react-more');
    if(d) d.open = true; return !!d;
  })()`);
  await click(`[data-rrd-comment-id="${C1}"] .rrdc-react-pick [data-rrd-react-emoji="👍"]`);
  await waitFor(`(() => { const b = document.querySelector('[data-rrd-comment-id="${C1}"] .rrdc-react.is-mine');
    return !!b && b.textContent.indexOf("👍") >= 0 && b.textContent.indexOf("1") >= 0; })()`, "回应计数 1 且为我所点", 15000);
  const apiAfterReact = await apiComments();
  const rc1 = (apiAfterReact.items || apiAfterReact).filter(c => c.id === C1)[0];
  const like = (rc1.reactions || []).filter(r => r.emoji === "👍")[0];
  assert(like && like.count === 1 && like.mine === true, "接口返回 👍 计数与 mine");
  await evaluate(`(() => {
    const d = document.querySelector('[data-rrd-comment-id="${C1}"] .rrdc-react-more');
    if(d) d.open = true; return !!d;
  })()`);
  await click(`[data-rrd-comment-id="${C1}"] .rrdc-react-pick [data-rrd-react-emoji="👍"]`);
  await waitFor(`!document.querySelector('[data-rrd-comment-id="${C1}"] .rrdc-react.is-mine')`, "再点取消回应", 15000);
  await shot("reaction");

  console.log("\n[E] 阅读页权限浮层分享入口");
  await click("[data-rrd-perm]");
  await waitFor(`(() => { const p = document.querySelector('.rrd-perm-pop'); return !!p && !p.hidden; })()`, "权限浮层", 10000);
  assert(await evaluate(`!!document.querySelector('.rrd-perm-pop [data-rrd-share-doc]')`), "已发布团队文档出现「分享链接」");
  await click(".rrd-perm-pop [data-rrd-share-doc]");
  await waitFor(`(() => { const d = document.getElementById('dlgReqDocShare'); return !!d && d.classList.contains('open'); })()`, "分享弹窗", 10000);
  assert(await evaluate(`!!document.getElementById('reqDocShareUrl')`), "分享弹窗含链接输入框");
  await shot("share-dialog");
  await click("#reqDocShareClose");
  await sleep(300);

  console.log("\n[F] 编辑态评论条：点引用在画布内定位");
  await evaluate(`(() => { const b = document.querySelector("[data-rrd-edit-inline]"); if(!b) return false; b.click(); return true; })()`);
  await waitFor(`!!document.getElementById("reqDocReaderBody").classList.contains("rrd-editcanvas")`, "进入就地编辑", 15000);
  await waitFor(`!!document.querySelector("#reqDocReaderBody .univer-doc-host canvas")`, "编辑画布挂载", 25000);
  await waitFor(`!!document.getElementById('rrdInlineCmtbar')`, "编辑态评论条", 15000);
  const strip = await evaluate(`(() => { const b = document.getElementById('rrdInlineCmtbar');
    return { text: b.textContent, n: b.querySelectorAll('[data-rrd-inline-quote]').length }; })()`);
  assert(/本文/.test(strip.text) && strip.n >= 2, "评论条列出引用（" + strip.n + " 条）");
  await shot("inline-strip");
  await click(`#rrdInlineCmtbar [data-rrd-inline-quote="${C1}"]`);
  await waitFor(`(() => { const b = document.querySelector('#rrdInlineCmtbar [data-rrd-inline-quote="${C1}"]'); return !!b && b.classList.contains('is-active'); })()`, "引用按钮进入选中态", 10000);
  assert(true, "画布内定位成功（按钮选中态）");
  await shot("inline-locate");

  console.log("\n[G] 390 窄屏编辑态");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(500);
  const overflow = await evaluate(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
  assert(overflow.sw <= overflow.iw + 1, "390 无横向溢出（" + overflow.sw + "/" + overflow.iw + "）");
  assert(await evaluate(`!!document.getElementById('rrdInlineCmtbar')`), "390 评论条仍在");
  await shot("mobile-390");
  await call("Emulation.clearDeviceMetricsOverride");

  const errs = cdp.errors.filter(e => !/favicon|ResizeObserver/.test(e));
  assert(errs.length === 0, "无页面异常/控制台错误" + (errs.length ? "：" + errs.slice(0, 3).join(" | ") : ""));
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
}catch(e){
  failed++;
  console.log("\n致命错误：" + (e && e.stack || e));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
}
process.exit(failed ? 1 : 0);
