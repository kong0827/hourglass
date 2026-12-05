/* 文档阅读页重设计端到端验证：
 * A 默认布局（评论收起 / 目录可调宽 / 正文加宽）
 * B 滚动吸顶紧凑态
 * C 权限说明浮层
 * D 阅读态就地编辑：点正文进入 → 标题就地输入 → 自动保存 → 完成退出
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间", 20000);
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
    const ok = await evaluate(`(() => { const p = document.querySelector("#reqDocReaderBody p"); if(!p) return false; p.click(); return true; })()`);
    if(!ok) throw new Error("找不到正文段落");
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

  console.log("\n[A] 默认布局：评论收起、正文加宽、目录可调宽");
  await openDoc(DOC);
  const layout = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const split = document.getElementById("reqDocSplit");
    const rz = document.getElementById("reqDocTreeResizer");
    const body = document.getElementById("reqDocReaderBody");
    const cs = getComputedStyle(body);
    return { withComments: rd.classList.contains("with-comments"),
      permBtn: !!rd.querySelector(".rrd-perm-btn"),
      editCta: !!rd.querySelector(".rrd-edit-cta"),
      hint: (rd.querySelector(".rrd-edit-hint") || {}).textContent || "",
      resizer: !!rz && rz.getClientRects().length > 0,
      treeW: split ? split.style.getPropertyValue("--doc-tree-w").trim() : "",
      treeWvar: getComputedStyle(split).getPropertyValue("--doc-tree-w").trim(),
      bodyMax: cs.maxWidth, bodyW: Math.round(body.getBoundingClientRect().width),
      commentBtn: !!document.getElementById("rrdCommentsBtn"),
      tocOn: !rd.classList.contains("no-toc") };
  })()`);
  assert(!layout.withComments, "评论侧栏默认收起（不再挤占正文）");
  assert(layout.bodyMax === "860px" || layout.bodyMax === "calc(860px)", "正文栏最大宽 860（实际 " + layout.bodyMax + "）");
  assert(layout.bodyW >= 600, "1440 下正文实际宽度不小于 600（实际 " + layout.bodyW + "）");
  assert(layout.resizer && layout.treeWvar === "260px", "左树分隔条存在且默认 260px");
  assert(layout.commentBtn, "评论入口仍在工具栏");
  assert(layout.permBtn && !layout.editCta, "标题旁有可见范围 chip，正文类文档不再有「编辑」主按钮");
  assert(layout.hint.indexOf("点正文即可编辑") >= 0, "说明「点正文即可编辑」");
  assert(layout.tocOn, "大纲默认显示");
  await sleep(900);
  await shot("layout-default");

  console.log("\n[B] 左树宽度：键盘、记忆与复位");
  await evaluate(`(() => { const rz = document.getElementById("reqDocTreeResizer"); rz.focus();
    rz.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); return true; })()`);
  const w1 = await evaluate(`document.getElementById("reqDocSplit").style.getPropertyValue("--doc-tree-w").trim()`);
  assert(w1 === "276px", "方向键 +16 生效（实际 " + w1 + "）");
  await evaluate(`(() => { const rz = document.getElementById("reqDocTreeResizer");
    rz.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); return true; })()`);
  assert((await evaluate(`localStorage.getItem("ds.reqDocTreeW")`)) === "292", "宽度写进本机偏好 ds.reqDocTreeW");
  await call("Page.reload");
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "刷新后初始化", 25000);
  await openDoc(DOC);
  const w2 = await evaluate(`document.getElementById("reqDocSplit").style.getPropertyValue("--doc-tree-w").trim()`);
  assert(w2 === "292px", "刷新后沿用记住的宽度（实际 " + w2 + "）");
  await evaluate(`(() => { const rz = document.getElementById("reqDocTreeResizer");
    rz.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })); return true; })()`);
  assert((await evaluate(`document.getElementById("reqDocSplit").style.getPropertyValue("--doc-tree-w").trim()`)) === "260px", "Home 复位到 260");
  await shot("tree-resized");

  console.log("\n[C] 滚动吸顶紧凑态");
  const sr = await scrollRootInfo();
  assert(!!sr && sr.max > 300, "阅读页可滚动（可滚距离 " + (sr ? sr.max : "—") + "）");
  await setScroll(0);
  await sleep(250);
  assert(!(await evaluate(`document.getElementById("reqDocReader").classList.contains("is-stuck")`)), "未滚动时不是紧凑态");
  await setScroll(600);
  await waitFor(`document.getElementById("reqDocReader").classList.contains("is-stuck")`, "滚动后进入紧凑态", 5000);
  const stuck = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const head = rd.querySelector(".rrd-head");
    let sc = rd;
    while(sc && sc !== document.body && sc !== document.documentElement){
      const cs = getComputedStyle(sc);
      if(/(auto|scroll)/.test(cs.overflowY)) break;
      sc = sc.parentElement;
    }
    const h3 = rd.querySelector(".rrd-title-row h3");
    const meta = document.getElementById("rrdMeta");
    const csSc = getComputedStyle(sc);
    return { headTop: Math.round(head.getBoundingClientRect().top),
      scTop: Math.round(sc.getBoundingClientRect().top + (parseFloat(csSc.paddingTop) || 0)),
      fs: getComputedStyle(h3).fontSize, metaH: Math.round(meta.getBoundingClientRect().height) };
  })()`);
  assert(Math.abs(stuck.headTop - stuck.scTop) <= 2, "标题区吸在滚动容器顶部（" + stuck.headTop + " vs " + stuck.scTop + "）");
  assert(stuck.fs === "18px", "紧凑态标题缩到 18px（实际 " + stuck.fs + "）");
  assert(stuck.metaH <= 2, "紧凑态收起元信息（高度 " + stuck.metaH + "）");
  await shot("sticky-compact");
  await setScroll(0);
  await waitFor(`!document.getElementById("reqDocReader").classList.contains("is-stuck")`, "回到顶部恢复常规态", 5000);

  console.log("\n[D] 权限说明浮层");
  await click(".rrd-perm-btn");
  await waitFor(`(() => { const p = document.getElementById("rrdPermPop"); return !!p && !p.hidden; })()`, "权限浮层打开", 5000);
  const perm = await evaluate(`(document.getElementById("rrdPermPop") || {}).textContent || ""`);
  assert(perm.indexOf("可见范围与权限") >= 0, "浮层标题正确");
  assert(perm.indexOf("可见范围") >= 0, "浮层包含可见范围说明");
  assert(!(await evaluate(`document.getElementById("reqDocReader").classList.contains("with-comments")`)), "打开权限说明不展开评论侧栏");
  await shot("perm-popover");
  await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
  await waitFor(`!document.getElementById("rrdPermPop")`, "Esc 关闭浮层", 5000);

  console.log("\n[E] 点正文进入就地编辑");
  await enterInline();
  const enter = await evaluate(`(() => {
    const rd = document.getElementById("reqDocReader");
    const input = document.querySelector(".rrd-inline-title");
    const acts = rd.querySelector(".rrd-acts");
    const toc = rd.querySelector(".rrd-toc");
    return { editing: rd.classList.contains("is-editing"),
      title: input ? input.value : "", actsShown: acts ? getComputedStyle(acts).display !== "none" : true,
      tocHidden: !toc || getComputedStyle(toc).display === "none",
      state: (document.getElementById("rrdInlineState") || {}).textContent || "",
      done: !!rd.querySelector('[data-rrd-inline="done"]'),
      discard: !!rd.querySelector('[data-rrd-inline="discard"]'),
      hintShown: (() => { const h = rd.querySelector(".rrd-edit-hint"); return !!h && getComputedStyle(h).display !== "none"; })() };
  })()`);
  assert(enter.editing && enter.title === T1, "编辑态标题变输入框且带原值");
  assert(!enter.actsShown && enter.done && enter.discard, "工具栏让位给「放弃 / 完成」");
  assert(enter.tocHidden, "编辑态收起大纲");
  assert(enter.state === "编辑中", "初始状态显示「编辑中」");
  assert(!enter.hintShown, "编辑态隐藏「点正文即可编辑」提示");
  await shot("inline-enter");

  console.log("\n[F] 标题修改 → 自动保存 → 完成");
  await setTitle(T2);
  assert((await inlineState()).indexOf("未保存") >= 0, "修改后提示「有未保存的修改」");
  await waitFor(`(document.getElementById("rrdInlineState") || {}).textContent === "已保存"`, "自动保存完成", 15000);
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

  console.log("\n[I] 390 窄屏");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call("Page.navigate", { url: BASE + "/" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "390 初始化", 25000);
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC)}, -1)); true`);
  await waitFor(`!!document.querySelector("#reqDocReaderBody p, #reqDocReaderBody h1")`, "390 正文", 20000);
  assert(await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`), "390 无横向溢出");
  assert(await evaluate(`(() => { const rz = document.getElementById("reqDocTreeResizer"); return !rz || rz.getClientRects().length === 0; })()`), "390 隐藏左树分隔条");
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
