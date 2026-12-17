/* 文档阅读页重设计端到端验证：
 * A 默认布局（评论收起 / 目录可调宽 / 正文加宽）
 * B 滚动吸顶紧凑态
 * C 权限说明浮层
 * D 阅读态就地编辑：点「编辑」按钮进入 → 标题就地输入 → 自动保存 → 完成退出
 * E 放弃修改（Esc + 确认）
 * F 保存冲突：他人更新后自动保存暂停，完成时加载最新
 * G 390 窄屏
 * 数据：E2Ews01 + E2Eu01，自建 1 项目 / 1 文档，按精确 ID 清理。
 * 运行前需 8081 预览 + 8080 后端在线。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJ = "E2EpjInline";
const DOC = "E2EdocInline1";
const T1 = "E2E就地编辑文档";
const T2 = "E2E就地编辑-标题已改";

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
const port = Number(process.env.E2E_PORT || 9476);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-reader-inline-"));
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
  const out = "/tmp/hg-doc-reader-inline-" + name + ".png";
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
       VALUES ('${PJ}', '${WS}', 'E2E就地编辑项目', 'active', 'standard', 'E2Eu01', 97)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJ}', 'E2Eu01', 'write')`);
  /* 正文要有足够高度，才能滚动验证吸顶 */
  const paras = Array.from({ length: 40 }, (_, i) =>
    `第 ${i + 1} 段正文：阅读态就地编辑的验证内容，用于撑高页面并检查滚动吸顶、正文宽度与评论默认收起。`).join("\n\n");
  const md = `# ${T1}\n\n${paras}`;
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, category_id, parent_id, title, doc_type, content, format,
         content_brief, status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', '${PJ}', NULL, NULL, '${T1}', 'technical',
         '${md}', 'markdown', '${T1}', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, created_at)
       VALUES ('E2EcmtReader1', '${WS}', '${DOC}', 'E2Eu01',
         'E2E 评论：完整内容应直接显示，操作按钮无需再点一次。', NOW())`);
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
  const enterInline = async () => {
    try{
      await waitFor(`!!document.querySelector("#reqDocReaderBody p")`, "正文段落就绪", 15000);
    }catch(e){
      console.log("  DEBUG body=" + JSON.stringify(await evaluate(`(() => { const b = document.getElementById("reqDocReaderBody");
        return b ? Array.prototype.map.call(b.children, c => c.tagName + "." + c.className).slice(0, 8) : null; })()`)));
      throw e;
    }
    const ok = await evaluate(`(() => { const b = document.querySelector("[data-rrd-edit-inline]"); if(!b) return false; b.click(); return true; })()`);
    if(!ok) throw new Error("找不到「编辑」按钮");
    await waitFor(`!!document.getElementById("reqDocReaderBody").classList.contains("rrd-editcanvas")`, "进入就地编辑", 15000);
    await waitFor(`!!document.querySelector("#reqDocReaderBody .univer-doc-host")`, "编辑画布挂载", 25000);
    await waitFor(`(() => { const c = document.querySelector("#reqDocReaderBody .univer-doc-host canvas"); return !!c && c.getBoundingClientRect().height > 40; })()`, "编辑画布绘制", 25000);
    await sleep(400);
  };
  const setTitle = async v => evaluate(`(() => { const el = document.querySelector(".rrd-inline-title"); if(!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(v)});
    el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  const inlineState = () => evaluate(`(document.getElementById("rrdInlineState") || {}).textContent || ""`);
  const apiDoc = () => evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/req-docs/${DOC}"))`);
  const scrollRootInfo = () => evaluate(`(() => {
    let el = document.getElementById("reqDocReader");
    while(el && el !== document.body && el !== document.documentElement){
      const cs = getComputedStyle(el);
      if(/(auto|scroll)/.test(cs.overflowY)) return { id: el.id, cls: el.className, top: el.getBoundingClientRect().top,
        max: el.scrollHeight - el.clientHeight };
      el = el.parentElement;
    }
    return null;
  })()`);
  const setScroll = y => evaluate(`(() => {
    let el = document.getElementById("reqDocReader");
    while(el && el !== document.body && el !== document.documentElement){
      const cs = getComputedStyle(el);
      if(/(auto|scroll)/.test(cs.overflowY)) break;
      el = el.parentElement;
    }
    if(!el) return false;
    el.scrollTop = ${y};
    return true;
  })()`);

  console.log("文档阅读页重设计端到端验证\n  地址：" + BASE);
  await call("Page.navigate", { url: BASE + "/login.html" });
  await login();

  console.log("\n[A] 默认布局：1440 评论收起、正文加宽、目录可调宽");
  await evaluate(`localStorage.removeItem("ds.rrdCommentsOpen"); localStorage.removeItem("ds.reqDocTreeFold"); true`);
  await openDoc(DOC);
  const layout = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const split = document.getElementById("reqDocSplit");
    const rz = document.getElementById("reqDocTreeResizer");
    const body = document.getElementById("reqDocReaderBody");
    const cs = getComputedStyle(body);
    return { withComments: rd.classList.contains("with-comments"),
      permBtn: !!rd.querySelector(".rrd-perm-btn"),
      editCta: (() => { const b = document.querySelector(".rrd-edit-cta"); return b ? b.textContent.trim() : ""; })(),
      editCtaInBar: (() => { const b = document.querySelector(".rrd-edit-cta"); return !!(b && b.closest("#rrdBar")); })(),
      editCtaInHead: (() => { const b = document.querySelector(".rrd-edit-cta"); return !!(b && b.closest(".rrd-title-row")); })(),
      resizer: !!rz && rz.getClientRects().length > 0,
      treeW: split ? split.style.getPropertyValue("--doc-tree-w").trim() : "",
      treeWvar: getComputedStyle(split).getPropertyValue("--doc-tree-w").trim(),
      bodyMax: cs.maxWidth, bodyW: Math.round(body.getBoundingClientRect().width),
      commentBtn: !!document.getElementById("rrdCommentsBtn"),
      tocInPanel: !!document.querySelector("#reqDocSplitOutline #rrdToc"),
      tocTab: (() => { const t = document.querySelector('[data-rsp-tab="toc"]'); return !!t && !t.hidden; })() };
  })()`);
  assert(!layout.withComments, "1440 评论默认收起，正文拿满阅读宽");
  /* 版心默认「自适应」= 文字列上限 1320 + 左右各 24 留白；测试用全新配置，不读本机偏好 */
  assert(Math.abs(parseFloat(layout.bodyMax) - 1368) <= 1,
    "正文版心默认自适应（1320 + 48，实际 " + layout.bodyMax + "）");
  assert(layout.bodyW >= 720, "1440 评论收起时正文不小于 720（实际 " + layout.bodyW + "）");
  assert(layout.resizer && layout.treeWvar === "260px", "左树分隔条存在且默认 260px");
  assert(layout.commentBtn, "评论入口仍在工具栏");
  assert(layout.permBtn && layout.editCta.indexOf("编辑") >= 0 && layout.editCtaInHead && !layout.editCtaInBar,
    "可见范围 chip 与「编辑」都在标题行右侧（实际「" + layout.editCta + "」在标题行：" + layout.editCtaInHead + "）");
  assert(layout.tocInPanel && layout.tocTab, "大纲在左栏「目录 / 大纲」页签里，正文不再被挤占");
  /* 评论改为按需展开：点工具栏入口后再检查并排宽度与评论内容 */
  await click("#rrdCommentsBtn");
  await waitFor(`document.getElementById("reqDocReader").classList.contains("with-comments")`, "评论侧栏展开", 8000);
  const opened = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const panel = document.getElementById("rrdComments");
    const body = document.getElementById("reqDocReaderBody");
    return { withComments: rd.classList.contains("with-comments"),
      panelShown: !!panel && !panel.hidden && panel.getClientRects().length > 0,
      bodyW: Math.round(body.getBoundingClientRect().width) };
  })()`);
  assert(opened.withComments && opened.panelShown, "点工具栏评论入口后侧栏展开");
  assert(opened.bodyW >= 480, "1440 下评论展开时正文仍不小于 480（实际 " + opened.bodyW + "）");
  await waitFor(`!!document.querySelector("#rrdComments .reqdoc-comment-body")`, "评论正文直接展示", 15000);
  const cmt = await evaluate(`(() => {
    const body = document.querySelector("#rrdComments .reqdoc-comment-body");
    const acts = document.querySelector("#rrdComments .reqdoc-comment-actions-r");
    return { text: body ? body.textContent : "",
      actions: !!acts && acts.getClientRects().length > 0,
      reply: !!document.querySelector("#rrdComments [data-rrd-reply-comment]"),
      compact: !!document.querySelector("#rrdComments .rrdc-compact-row"),
      densityBtn: !!document.getElementById("rrdDensityBtn") };
  })()`);
  assert(cmt.text.indexOf("完整内容") >= 0, "评论内容完整展示，无需再点一次");
  assert(cmt.actions && cmt.reply, "回复/解决等操作按钮默认可见");
  assert(!cmt.compact && !cmt.densityBtn, "已移除需要点开的紧凑评论模式");
  const relAlign = await evaluate(`(() => {
    const p = document.querySelector("#reqDocReaderBody p");
    const rt = document.querySelector("#rrdRel .rrd-rel-title");
    const rel = document.getElementById("rrdRel");
    if(!p || !rt) return null;
    return { pLeft: Math.round(p.getBoundingClientRect().left),
      relLeft: Math.round(rt.getBoundingClientRect().left),
      relW: Math.round(rel.getBoundingClientRect().width),
      bodyW: Math.round(document.getElementById("reqDocReaderBody").getBoundingClientRect().width) };
  })()`);
  assert(relAlign && Math.abs(relAlign.pLeft - relAlign.relLeft) <= 2,
    "文末关联需求/工作项/附件与正文左对齐（" + (relAlign ? relAlign.pLeft + " vs " + relAlign.relLeft : "—") + "）");
  /* 阅读态只读：单击正文与标题不进入编辑，必须走「编辑」按钮或双击正文 */
  await evaluate(`(() => { const p = document.querySelector("#reqDocReaderBody p"); if(p) p.click();
    const t = document.querySelector(".rrd-title-text"); if(t) t.click(); return true; })()`);
  await sleep(250);
  assert(!(await evaluate(`document.getElementById("reqDocReader").classList.contains("is-editing")`)), "阅读态单击正文/标题不进入编辑");
  await sleep(900);
  await shot("layout-default");

  console.log("\n[A2] 目录面板收起 / 展开");
  await click("[data-rsp-collapse]");
  await sleep(350);
  const collapsed = await evaluate(`(() => {
    const sp = document.getElementById("reqDocSplit"), panel = document.getElementById("reqDocTreePanel"), rail = document.getElementById("reqDocTreeRail");
    const rb = rail.getBoundingClientRect();
    return { wide: sp.classList.contains("wide"), panelShown: !!panel.getClientRects().length,
      railShown: !!rail.getClientRects().length, railW: Math.round(rb.width),
      tip: (document.querySelector("[data-rrd-wide]") || {}).getAttribute ? document.querySelector("[data-rrd-wide]").getAttribute("data-tip") : "" };
  })()`);
  assert(collapsed.wide && !collapsed.panelShown, "点面板顶部收起按钮后整个目录区隐藏");
  assert(collapsed.railShown && collapsed.railW >= 24 && collapsed.railW <= 32, "左侧留一条窄轨可随时展开（宽 " + collapsed.railW + "）");
  assert(collapsed.tip === "展开目录", "工具条宽屏按钮文案同步为「展开目录」");
  await shot("panel-collapsed");
  await click("[data-rsp-rail]");
  await sleep(350);
  assert(await evaluate(`(() => { const sp = document.getElementById("reqDocSplit"), p = document.getElementById("reqDocTreePanel");
    return !sp.classList.contains("wide") && !!p.getClientRects().length; })()`), "点窄轨恢复目录面板");

  console.log("\n[B] 左树宽度：键盘、记忆与复位");
  await evaluate(`(() => { const rz = document.getElementById("reqDocTreeResizer"); rz.focus();
    rz.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); return true; })()`);
  const w1 = await evaluate(`document.getElementById("reqDocSplit").style.getPropertyValue("--doc-tree-w").trim()`);
  assert(w1 === "276px", "方向键 +16 生效（实际 " + w1 + "）");
  await evaluate(`(() => { const rz = document.getElementById("reqDocTreeResizer");
    rz.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); return true; })()`);
  assert((await evaluate(`localStorage.getItem("ds.reqDocTreeW")`)) === "292", "宽度写进本机偏好 ds.reqDocTreeW");
  await call("Page.reload");
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "刷新后初始化", 25000);
  await openDoc(DOC);
  const w2 = await evaluate(`document.getElementById("reqDocSplit").style.getPropertyValue("--doc-tree-w").trim()`);
  assert(w2 === "292px", "刷新后沿用记住的宽度（实际 " + w2 + "）");
  await evaluate(`(() => { const rz = document.getElementById("reqDocTreeResizer");
    rz.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })); return true; })()`);
  assert((await evaluate(`document.getElementById("reqDocSplit").style.getPropertyValue("--doc-tree-w").trim()`)) === "260px", "Home 复位到 260");
  await shot("tree-resized");

  console.log("\n[C] 滚动时只有工具条吸顶，标题随正文滚出");
  const sr = await scrollRootInfo();
  assert(!!sr && sr.max > 300, "阅读页可滚动（可滚距离 " + (sr ? sr.max : "—") + "）");
  await setScroll(0);
  await sleep(250);
  const barBase = await evaluate(`(() => {
    const bar = document.getElementById("rrdBar"), rd = document.getElementById("reqDocReader");
    return { shown: !!bar && !bar.hidden, h: bar ? Math.round(bar.getBoundingClientRect().height) : 0,
      headTop: Math.round(rd.querySelector(".rrd-head").getBoundingClientRect().top) };
  })()`);
  assert(barBase.shown && barBase.h >= 40, "阅读工具条独立在正文之上（高 " + barBase.h + "）");
  await setScroll(600);
  await sleep(300);
  const stuck = await evaluate(`(() => {
    const bar = document.getElementById("rrdBar"), rd = document.getElementById("reqDocReader");
    let sc = rd;
    while(sc && sc !== document.body && sc !== document.documentElement){
      const cs = getComputedStyle(sc);
      if(/(auto|scroll)/.test(cs.overflowY)) break;
      sc = sc.parentElement;
    }
    const bb = bar.getBoundingClientRect(), pb = document.getElementById("reqDocTreePanel").getBoundingClientRect();
    const head = rd.querySelector(".rrd-head").getBoundingClientRect();
    return { barTop: Math.round(bb.top), scTop: Math.round(sc.getBoundingClientRect().top),
      barBottom: Math.round(bb.bottom), panelTop: Math.round(pb.top),
      headTop: Math.round(head.top), headBottom: Math.round(head.bottom),
      headH: Math.round(head.height),
      pTop: Math.round(document.querySelector("#reqDocReaderBody p").getBoundingClientRect().top) };
  })()`);
  assert(Math.abs(stuck.barTop - stuck.scTop) <= 2, "工具条吸在滚动容器上沿（" + stuck.barTop + " vs " + stuck.scTop + "）");
  assert(stuck.headTop < stuck.barTop - 4, "标题不吸顶，滚动后随正文滚出（标题顶 " + stuck.headTop + " < 工具条顶 " + stuck.barTop + "）");
  assert(stuck.pTop <= stuck.barBottom, "正文滚到工具条下方，不再出现在工具条上方（" + stuck.pTop + " ≤ " + stuck.barBottom + "）");
  assert(stuck.panelTop >= stuck.barBottom, "左侧页签贴在工具条下方（" + stuck.panelTop + " vs " + stuck.barBottom + "）");
  const ctaScrolled = await evaluate(`(() => {
    const b = document.querySelector("#reqDocReader .rrd-edit-cta");
    if(!b) return null;
    const r = b.getBoundingClientRect(), bar = document.getElementById("rrdBar").getBoundingClientRect();
    return { inBar: !!b.closest("#rrdBar"), top: Math.round(r.top),
      barTop: Math.round(bar.top), barBottom: Math.round(bar.bottom) };
  })()`);
  assert(ctaScrolled && !ctaScrolled.inBar && ctaScrolled.top < ctaScrolled.barTop,
    "「编辑」在标题行，随标题一起滚出工具条（按钮 " + JSON.stringify(ctaScrolled) + "）");
  await shot("sticky-bar");
  await setScroll(0);
  await sleep(200);

  console.log("\n[D] 权限说明浮层");
  await click(".rrd-perm-btn");
  await waitFor(`(() => { const p = document.getElementById("rrdPermPop"); return !!p && !p.hidden; })()`, "权限浮层打开", 5000);
  const perm = await evaluate(`(document.getElementById("rrdPermPop") || {}).textContent || ""`);
  assert(perm.indexOf("可见范围与权限") >= 0, "浮层标题正确");
  assert(perm.indexOf("可见范围") >= 0, "浮层包含可见范围说明");
  assert(await evaluate(`document.getElementById("reqDocReader").classList.contains("with-comments")`), "打开权限说明不收起评论侧栏");
  await shot("perm-popover");
  await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
  await waitFor(`!document.getElementById("rrdPermPop")`, "Esc 关闭浮层", 5000);

  console.log("\n[E0] 双击正文进入就地编辑（方案 A：纯文本进入，其他控件保留原行为）");
  const dblOn = sel => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if(!el) return false;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, view: window,
      clientX: Math.round(r.left + Math.max(2, Math.min(r.width / 2, 60))),
      clientY: Math.round(r.top + Math.max(2, Math.min(r.height / 2, 10))) }));
    return true;
  })()`);
  const editingNow = () => evaluate(`document.getElementById("reqDocReader").classList.contains("is-editing")`);
  /* 图片 / 链接 / 评论高亮 / 代码块工具：保留各自原有行为，不进入编辑 */
  await evaluate(`(() => {
    const body = document.getElementById("reqDocReaderBody");
    const host = document.createElement("p");
    host.id = "e2eDblHost";
    host.innerHTML = '<img id="e2eDblImg" width="8" height="8" alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==">'
      + '<a id="e2eDblLink" href="#e2e">链接文字</a>'
      + '<mark id="e2eDblMark" class="rrd-hl">高亮文字</mark>'
      + '<span class="code-head"><button id="e2eDblCodeBtn" type="button">代码</button></span>';
    body.appendChild(host);
    return true;
  })()`);
  for(const [sel, label] of [["#e2eDblImg", "图片"], ["#e2eDblLink", "链接"], ["#e2eDblMark", "评论高亮"], ["#e2eDblCodeBtn", "代码块工具"]]){
    assert(await dblOn(sel), "找到" + label + "用于双击");
    await sleep(200);
    assert(!(await editingNow()), "双击" + label + "不进入编辑");
  }
  await evaluate(`(() => { const n = document.getElementById("e2eDblHost"); if(n) n.remove(); return true; })()`);
  /* 纯文本段落：双击进入编辑。只读用户与按钮共用 rrdInlineCanEdit 门禁（按钮 disabled 时这里同样不进） */
  const canEditInline = await evaluate(`(() => { const b = document.querySelector("[data-rrd-edit-inline]"); return !!b && !b.disabled; })()`);
  if(canEditInline){
    const plainOk = await evaluate(`(() => {
      const ps = document.querySelectorAll("#reqDocReaderBody p");
      if(ps.length < 5) return false;
      ps[Math.min(ps.length - 1, 18)].id = "e2eDblPlain";
      return true;
    })()`);
    assert(plainOk, "正文段落可用于双击验证");
    await dblOn("#e2eDblPlain");
    await waitFor(`document.getElementById("reqDocReader").classList.contains("is-editing")`, "双击正文进入编辑", 15000);
    assert(await editingNow(), "双击纯文本段落进入就地编辑");
    await waitFor(`!!document.querySelector("#reqDocReaderBody .univer-doc-host canvas")`, "双击后编辑画布挂载", 25000);
    /* 编辑态内部双击不接：不退出、不重复进入，双击仍归画布选词 */
    await evaluate(`document.querySelector("#reqDocReaderBody").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, view: window })); true`);
    await sleep(250);
    assert(await editingNow(), "编辑态双击不打断编辑（保留画布选词）");
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
    await waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "双击进入未修改可 Esc 退出", 10000);
    await waitFor(`!!document.querySelector("#reqDocReaderBody p")`, "回到阅读态正文", 15000);
  }else{
    assert(!(await editingNow()), "只读用户双击正文不进入编辑");
  }

  console.log("\n[E] 点「编辑」按钮进入就地编辑");
  /* 与编辑态同一滚动/加载状态下取阅读态基线：文档打开时外层视图会为选中项滚动，
     若在 A 段提前取值会和 C 段复位后的编辑态错位，比较的是滚动位置而非版式。 */
  const geoRead = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const head = rd.querySelector(".rrd-head");
    const dw = rd.querySelector(".rrd-docwrap");
    const body = document.getElementById("reqDocReaderBody");
    const bodyTop = body.getBoundingClientRect().top + (parseFloat(getComputedStyle(body).paddingTop) || 0);
    return { headH: Math.round(head.getBoundingClientRect().height),
      dwTop: Math.round(dw.getBoundingClientRect().top),
      display: getComputedStyle(dw).display,
      bodyW: Math.round(body.getBoundingClientRect().width),
      contentTop: Math.round(bodyTop),
      comments: !document.getElementById("rrdComments").hidden };
  })()`);
  await enterInline();
  const enter = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const input = document.querySelector(".rrd-inline-title");
    const acts = document.querySelector("#rrdBar .rrd-acts");
    const toc = document.querySelector("#reqDocSplitOutline #rrdToc");
    return { editing: rd.classList.contains("is-editing"),
      title: input ? input.value : "", actsShown: acts ? getComputedStyle(acts).display !== "none" : false,
      tocMoved: !!toc,
      state: (document.getElementById("rrdInlineState") || {}).textContent || "",
      done: !!document.querySelector('[data-rrd-inline="done"]'),
      discard: !!document.querySelector('[data-rrd-inline="discard"]'),
      actionsInBar: (() => {
        const a = document.querySelector('[data-rrd-inline="done"]');
        return !!(a && a.closest("#rrdBar"));
      })(),
      ctaShown: (() => { const b = document.querySelector(".rrd-edit-cta"); return !!b && getComputedStyle(b).display !== "none"; })() };
  })()`);
  assert(enter.editing && enter.title === T1, "编辑态标题变输入框且带原值");
  assert(enter.actsShown && enter.done && enter.discard, "工具条保留，编辑态仍显示「放弃 / 完成」");
  assert(enter.actionsInBar, "「放弃 / 完成」挂在吸顶工具条上，与「编辑」入口同一位置");
  assert(enter.tocMoved && !enter.ctaShown, "大纲仍在左栏、编辑态隐藏「编辑」按钮");
  assert(enter.state === "编辑中", "初始状态显示「编辑中」");
  assert(await evaluate(`!document.getElementById("rrdComments").hidden`), "编辑态评论侧栏保持展开");
  const geoEdit = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const head = rd.querySelector(".rrd-head");
    const dw = rd.querySelector(".rrd-docwrap");
    const body = document.getElementById("reqDocReaderBody");
    const meta = document.getElementById("rrdMeta");
    const tb = document.querySelector('#reqDocReaderBody [data-u-comp="ribbon-toolbar"]');
    const host = document.querySelector("#reqDocReaderBody .univer-doc-host");
    const canvas = document.querySelector("#reqDocReaderBody .univer-doc-host canvas");
    const bodyTop = body.getBoundingClientRect().top + (parseFloat(getComputedStyle(body).paddingTop) || 0);
    const hb = getComputedStyle(head);
    return { headH: Math.round(head.getBoundingClientRect().height),
      headBorder: hb.borderBottomWidth, headMargin: hb.marginBottom,
      dwTop: Math.round(dw.getBoundingClientRect().top),
      display: getComputedStyle(dw).display,
      bodyW: Math.round(body.getBoundingClientRect().width),
      metaBottom: meta ? Math.round(meta.getBoundingClientRect().bottom) : null,
      toolbarTop: tb ? Math.round(tb.getBoundingClientRect().top) : null,
      toolbarH: tb ? Math.round(tb.getBoundingClientRect().height) : null,
      toolbarBottom: tb ? Math.round(tb.getBoundingClientRect().bottom) : null,
      contentTop: Math.round(canvas ? canvas.getBoundingClientRect().top : bodyTop),
      hostW: host ? Math.round(host.getBoundingClientRect().width) : 0,
      canvasW: canvas ? Math.round(canvas.getBoundingClientRect().width) : 0,
      comments: !document.getElementById("rrdComments").hidden };
  })()`);
  assert(geoEdit.headBorder === "0px" && geoEdit.headMargin === "0px", "编辑态页头去掉分割线与下间距，与工具条连成一块");
  assert(geoEdit.toolbarTop != null && geoEdit.metaBottom != null && geoEdit.toolbarTop - geoEdit.metaBottom <= 12,
    "格式工具条紧贴 meta 行（meta 底 " + geoEdit.metaBottom + " → 工具条顶 " + geoEdit.toolbarTop + "）");
  assert(geoEdit.toolbarH != null && geoEdit.toolbarH <= 40, "格式工具条收紧到 40px 以内（实际 " + geoEdit.toolbarH + "）");
  /* 2026-12-08 起编辑态正文单列吸顶（阅读态 grid、编辑态 flex），只比较列宽保持一致 */
  assert(geoRead.display === "grid" && geoEdit.display === "flex",
    "编辑态正文改为单列吸顶（阅读 " + geoRead.display + " → 编辑 " + geoEdit.display + "）");
  assert(Math.abs(geoEdit.bodyW - geoRead.bodyW) <= 2,
    "编辑正文列宽与阅读一致（" + geoRead.bodyW + " → " + geoEdit.bodyW + "）");
  /* 画布是 960 纸面，阅读正文是 908 文字列：切换时只多出两侧各 50 页边距，视觉上正文列不跳 */
  assert(geoEdit.canvasW >= geoRead.bodyW - 2 && geoEdit.canvasW - geoRead.bodyW <= 60,
    "编辑画布与阅读正文列对齐（阅读 " + geoRead.bodyW + " → 画布 " + geoEdit.canvasW + "）");
  assert(geoEdit.canvasW >= geoEdit.bodyW * 0.9,
    "编辑画布横向铺满正文列，不再挤成细条（画布 " + geoEdit.canvasW + " / 正文 " + geoEdit.bodyW + "）");
  assert(geoEdit.contentTop >= geoEdit.toolbarBottom - 2, "画布内容在工具条下方（工具条底 " + geoEdit.toolbarBottom + " / 内容顶 " + geoEdit.contentTop + "）");
  assert(geoRead.comments && geoEdit.comments, "评论侧栏阅读/编辑都常驻");
  await shot("inline-enter");

  console.log("\n[F] 标题修改 → 自动保存 → 完成");
  await setTitle(T2);
  assert((await inlineState()).indexOf("待保存") >= 0, "修改后提示「待保存…」");
  await waitFor(`/^已自动保存 · \\d{2}:\\d{2}/.test((document.getElementById("rrdInlineState") || {}).textContent || "")`, "自动保存完成", 15000);
  const saved = await apiDoc();
  assert(saved && saved.title === T2, "后端已保存新标题（" + (saved && saved.title) + "）");
  assert(saved && saved.format === "univer", "首次保存把正文升级为 univer 快照");
  assert((await evaluate(`localStorage.getItem("hg.docInlineDraft:${DOC}")`)) === null, "保存后清掉本机草稿");
  await shot("inline-saved");
  await click('[data-rrd-inline="done"]');
  await waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "完成退出编辑", 10000);
  await waitFor(`(document.querySelector(".rrd-title-text") || {}).textContent === ${JSON.stringify(T2)}`, "标题回到阅读态", 15000);
  assert(!(await evaluate(`!!document.getElementById("rrdInlineState")`)), "退出后编辑状态条移除");
  assert(!(await evaluate(`document.getElementById("reqDocReaderBody").classList.contains("rrd-editcanvas")`)), "正文恢复静态阅读态");
  await shot("inline-done");

  console.log("\n[G] 放弃修改：Esc + 确认");
  await enterInline();
  await setTitle("E2E就地编辑-这次不要");
  await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
  await waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "放弃确认框", 5000);
  assert((await evaluate(`document.getElementById("dlgConfirmOk").textContent`)).indexOf("放弃修改") >= 0, "确认按钮文案「放弃修改」");
  await click("#dlgConfirmOk");
  await waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "确认后退出编辑", 10000);
  await waitFor(`(document.querySelector(".rrd-title-text") || {}).textContent === ${JSON.stringify(T2)}`, "放弃后标题回到已保存值", 15000);
  assert((await apiDoc()).title === T2, "放弃没有改动后端");

  console.log("\n[H] 保存冲突：他人更新后暂停自动保存，完成时加载最新");
  await enterInline();
  await setTitle("E2E就地编辑-冲突稿");
  await sleep(300);
  sql(`UPDATE requirement_doc SET updated_at = DATE_ADD(updated_at, INTERVAL 8 SECOND) WHERE id='${DOC}'`);
  await waitFor(`document.getElementById("rrdInlineState").classList.contains("is-bad")`, "自动保存遇到 409", 15000);
  assert((await inlineState()).indexOf("他人修改") >= 0, "状态提示「有他人修改，已暂停自动保存」");
  await shot("inline-conflict");
  await click('[data-rrd-inline="done"]');
  await waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "冲突确认框", 5000);
  assert((await evaluate(`document.getElementById("dlgConfirmOk").textContent`)).indexOf("加载最新内容") >= 0, "确认按钮文案「加载最新内容」");
  await click("#dlgConfirmOk");
  await waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "加载最新后退出编辑", 15000);
  assert((await apiDoc()).title === T2, "冲突稿没有覆盖服务器内容");

  console.log("\n[H2] 700 宽 + 宽屏目录模式：正文不落进 26px 窄轨，编辑画布铺满");
  await call("Emulation.setDeviceMetricsOverride", { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate(`localStorage.setItem("ds.reqDocWide", "1"); true`);
  await call("Page.navigate", { url: BASE + "/" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "700 初始化", 25000);
  await openDoc(DOC);
  const narrow = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const body = document.getElementById("reqDocReaderBody");
    const split = document.getElementById("reqDocSplit");
    const panel = document.getElementById("reqDocTreePanel");
    const rail = document.getElementById("reqDocTreeRail");
    return { wide: split.classList.contains("wide"),
      panelShown: !!panel.getClientRects().length, railShown: !!rail.getClientRects().length,
      grid: getComputedStyle(split).gridTemplateColumns,
      readerW: Math.round(rd.getBoundingClientRect().width),
      bodyW: Math.round(body.getBoundingClientRect().width),
      overflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 };
  })()`);
  assert(narrow.wide && !narrow.panelShown && !narrow.railShown, "700 宽屏模式下目录面板与窄轨都收起");
  assert(narrow.readerW >= 500 && Math.abs(narrow.readerW - narrow.bodyW) <= 2,
    "正文列铺满，不再被排进 26px 窄轨（阅读器 " + narrow.readerW + " / 正文 " + narrow.bodyW + "，栅格 " + narrow.grid + "）");
  assert(narrow.overflow, "700 无横向溢出");
  await shot("narrow-wide-reader");
  await enterInline();
  const narrowEdit = await evaluate(`(() => {
    const body = document.getElementById("reqDocReaderBody");
    const host = document.querySelector("#reqDocReaderBody .univer-doc-host");
    const canvas = document.querySelector("#reqDocReaderBody .univer-doc-host canvas");
    return { bodyW: Math.round(body.getBoundingClientRect().width),
      hostW: host ? Math.round(host.getBoundingClientRect().width) : 0,
      canvasW: canvas ? Math.round(canvas.getBoundingClientRect().width) : 0 };
  })()`);
  assert(narrowEdit.hostW >= narrowEdit.bodyW * 0.9, "编辑画布容器随正文列铺开（" + narrowEdit.hostW + " / " + narrowEdit.bodyW + "）");
  assert(narrowEdit.canvasW >= narrowEdit.bodyW * 0.9,
    "700 编辑画布铺满正文列，不再是一条细缝（画布 " + narrowEdit.canvasW + " / 正文 " + narrowEdit.bodyW + "）");
  await shot("narrow-wide-inline");
  /* 收尾：退出编辑、恢复非宽屏与桌面视口，避免影响后续 390 段 */
  await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
  await sleep(250);
  if(await evaluate(`document.getElementById("dlgConfirm").classList.contains("open")`)){ await click("#dlgConfirmOk"); }
  await waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "700 退出编辑", 10000);
  await evaluate(`localStorage.setItem("ds.reqDocWide", "0"); true`);
  await call("Emulation.clearDeviceMetricsOverride");

  console.log("\n[I] 390 窄屏");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call("Page.navigate", { url: BASE + "/" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "390 初始化", 25000);
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC)}, -1)); true`);
  await waitFor(`!!document.querySelector("#reqDocReaderBody p, #reqDocReaderBody h1")`, "390 正文", 20000);
  assert(await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`), "390 无横向溢出");
  assert(await evaluate(`(() => { const rz = document.getElementById("reqDocTreeResizer"); return !rz || rz.getClientRects().length === 0; })()`), "390 隐藏左树分隔条");
  const mobCta = await evaluate(`(() => {
    const b = document.querySelector("#reqDocReader .rrd-edit-cta");
    if(!b) return null;
    const r = b.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), vw: document.documentElement.clientWidth,
      inHead: !!b.closest(".rrd-title-row") };
  })()`);
  assert(mobCta && mobCta.inHead && mobCta.left >= 0 && mobCta.right <= mobCta.vw,
    "390 「编辑」在标题行右侧且完整可见（" + JSON.stringify(mobCta) + "）");
  await shot("mobile-390-reader");
  await enterInline();
  const mob = await evaluate(`(() => {
    const body = document.getElementById("reqDocReaderBody");
    const r = body.getBoundingClientRect();
    return { h: Math.round(r.height), w: Math.round(r.width), vw: document.documentElement.clientWidth,
      overflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 };
  })()`);
  assert(mob.overflow, "390 编辑态无横向溢出");
  assert(mob.h >= 420, "390 编辑画布高度不小于 420（实际 " + mob.h + "）");
  assert(mob.w <= mob.vw, "390 画布不超出视口（" + mob.w + "/" + mob.vw + "）");
  await shot("mobile-390-inline");
  await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
  const dlg = await evaluate(`document.getElementById("dlgConfirm").classList.contains("open")`);
  if(dlg){ await click("#dlgConfirmOk"); }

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
