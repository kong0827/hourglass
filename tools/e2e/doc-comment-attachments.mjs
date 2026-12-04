/* 文档评论附件 UI 回归：编辑页与阅读侧栏两个评论框的「粘贴/选择 → 待传清单 → 发表 → 附件渲染 → 灯箱」。
 *
 * 用法：E2E_WS=SXk01 E2E_DOC=<docId> node tools/e2e/doc-comment-attachments.mjs
 * 默认从文档列表里挑第一份有项目的文档；截图输出到 /tmp/doc-comment-att-ui/。
 * 脚本会创建并删除自己的测试评论，不保留数据。
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const FIXED_DOC = process.env.E2E_DOC || "";
const OUT = "/tmp/doc-comment-att-ui";
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PNG_B64 = fs.readFileSync("/tmp/comment-test.png").toString("base64");
const PDF_B64 = fs.readFileSync("/tmp/comment-test.pdf").toString("base64");

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){ let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } }
  send(method, params = {}, sessionId){ const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome"
  ].filter(Boolean);
  for(const bin of candidates) if(fs.existsSync(bin)) return bin;
  throw new Error("找不到 Chrome");
}

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };

const chrome = findChrome();
const port = 9371;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-comment-att-e2e-"));
const proc = spawn(chrome, ["--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1500,1000", "--disable-dev-shm-usage", "--hide-scrollbars"], { stdio: "ignore" });

let cdp, call, evaluate, waitFor, shot;

try{
  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 25000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  shot = async name => {
    const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const file = path.join(OUT, name + ".png");
    fs.writeFileSync(file, Buffer.from(res.data, "base64"));
    console.log("  SHOT " + file);
  };

  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor("document.readyState === 'complete'", "登录页");
  const login = await evaluate(`(async () => {
    await fetch("api/health", { credentials: "same-origin" });
    const m = document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]+)/);
    const body = "username=" + encodeURIComponent(${JSON.stringify(USER)}) + "&password=" + encodeURIComponent(${JSON.stringify(PASS)});
    const headers = { "Content-Type": "application/x-www-form-urlencoded", "X-XSRF-TOKEN": m ? decodeURIComponent(m[1]) : "" };
    const r = await fetch("api/auth/login", { method: "POST", credentials: "same-origin", headers, body });
    return r.status;
  })()`);
  assert(login === 200, "登录成功：" + login);

  let docId = FIXED_DOC;
  if(!docId){
    docId = await evaluate(`(async () => {
      const m = document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]+)/);
      const r = await fetch("api/req-docs?workspace=${WS}", { credentials: "same-origin",
        headers: { "X-XSRF-TOKEN": m ? decodeURIComponent(m[1]) : "" } });
      const j = await r.json();
      const rows = Array.isArray(j.data) ? j.data : (j.data && j.data.items) || [];
      const d = rows.find(x => x.reqId) || rows[0];
      return d ? d.id : "";
    })()`);
  }
  assert(!!docId, "拿到测试文档：" + docId);

  const injectFiles = (inputId, boxId, tipId) => evaluate(`(async () => {
    const b64s = [${JSON.stringify(PNG_B64)}, ${JSON.stringify(PDF_B64)}];
    const metas = [["截图测试.png","image/png"],["说明.pdf","application/pdf"]];
    const dt = new DataTransfer();
    for (let i = 0; i < b64s.length; i++){
      const bin = atob(b64s[i]);
      const arr = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) arr[j] = bin.charCodeAt(j);
      dt.items.add(new File([arr], metas[i][0], { type: metas[i][1] }));
    }
    const input = document.getElementById(${JSON.stringify(inputId)});
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise(r => setTimeout(r, 300));
    const box = document.getElementById(${JSON.stringify(boxId)});
    return { chips: box.querySelectorAll(".comment-attach-chip").length, hidden: box.hidden,
      tip: (document.getElementById(${JSON.stringify(tipId)}) || {}).textContent || "" };
  })()`);

  /* ---------------- 编辑页评论 ---------------- */
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + docId });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 30000);
  await waitFor("!!document.getElementById('reqDocCommentAttach') && !!document.getElementById('reqDocCommentInput') && !document.getElementById('reqDocEditPage').hidden && !!(document.getElementById('reqDocTitle') || {}).value", "编辑页评论框", 30000);
  assert(true, "编辑页评论框带附件入口");

  const inj1 = await injectFiles("reqDocCommentFileInput", "reqDocCommentFiles", "reqDocCommentAttachTip");
  assert(inj1.chips === 2 && !inj1.hidden, "编辑页待传清单 2 个（" + inj1.chips + "）");
  assert(/待上传 2 个/.test(inj1.tip), "编辑页提示：" + inj1.tip);

  await evaluate(`(() => { const img = document.querySelector('#reqDocCommentFiles [data-doc-pending-prev]'); img.click(); return true; })()`);
  await waitFor("!document.querySelector('.att-modal').hidden", "待传图片预览");
  assert(true, "待传图片可预览");
  await evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
  await waitFor("document.querySelector('.att-modal').hidden", "预览关闭");

  const editorText = "编辑页附件回归 " + Date.now();
  await evaluate(`(() => {
    const ta = document.getElementById('reqDocCommentInput');
    ta.value = ${JSON.stringify(editorText)};
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('reqDocCommentFiles').scrollIntoView({ block: 'center' });
    document.getElementById('reqDocCommentSend').click();
    return true;
  })()`);
  await waitFor(`(async () => {
    const item = [...document.querySelectorAll('#reqDocCommentList .reqdoc-comment-item')]
      .find(x => x.textContent.indexOf(${JSON.stringify(editorText)}) >= 0);
    if(!item) return false;
    return { id: item.dataset.commentId,
      imgs: item.querySelectorAll('.dem-comment-img').length,
      atts: item.querySelectorAll('.dem-comment-att').length };
  })()`, "编辑页评论附件渲染", 30000);
  const editorComment = await evaluate(`(() => {
    const item = [...document.querySelectorAll('#reqDocCommentList .reqdoc-comment-item')]
      .find(x => x.textContent.indexOf(${JSON.stringify(editorText)}) >= 0);
    return { id: item.dataset.commentId,
      imgs: item.querySelectorAll('.dem-comment-img').length,
      atts: item.querySelectorAll('.dem-comment-att').length,
      chipsHidden: document.getElementById('reqDocCommentFiles').hidden };
  })()`);
  assert(editorComment.imgs === 1 && editorComment.atts === 1, "编辑页评论渲染 1 图 + 1 文件（" + editorComment.imgs + "/" + editorComment.atts + "）");
  assert(editorComment.chipsHidden, "发表后待传清单已清空");
  await shot("01-editor-comment");

  await evaluate(`(() => {
    const item = document.querySelector('#reqDocCommentList .reqdoc-comment-item[data-comment-id="${editorComment.id}"]');
    item.querySelector('.dem-comment-img').click();
    return true;
  })()`);
  await waitFor("!document.querySelector('.att-modal').hidden", "已发表图片灯箱");
  assert(true, "评论里的图片可放大");
  await evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
  await waitFor("document.querySelector('.att-modal').hidden", "灯箱关闭");

  /* ---------------- 阅读侧栏评论 ---------------- */
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + docId + "&view=read" });
  /* 只改 hash 时导航不重建文档：等 hash 真正落到 view=read 再 reload，避免 reload 抢在 URL 提交前 */
  for(let i = 0; i < 40; i++){
    if(await evaluate(`location.hash.indexOf("view=read") !== -1`)) break;
    await sleep(100);
  }
  await call("Page.reload", { ignoreCache: false });
  for(let i = 0; i < 100; i++){
    if(await evaluate(`document.readyState === "complete"`).catch(() => false)) break;
    await sleep(150);
  }
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 30000);
  await waitFor("!!document.getElementById('rrdCommentsBtn')", "阅读模式", 30000);
  /* 侧栏在宽屏默认展开：已展开时不要再点，否则会把侧栏收起 */
  await evaluate(`(() => { const p = document.getElementById('rrdComments');
    if(p && p.hidden) document.getElementById('rrdCommentsBtn').click(); return true; })()`);
  await waitFor("!document.getElementById('rrdComments').hidden && !!document.getElementById('rrdCommentAttach')", "评论侧栏");

  await waitFor(`!!document.querySelector('#rrdCommentList [data-rrd-comment-id="${editorComment.id}"]')`, "阅读侧栏评论列表", 30000);
  const readerHasImg = await evaluate(`(() => {
    const item = document.querySelector('#rrdCommentList [data-rrd-comment-id="${editorComment.id}"]');
    return item ? item.querySelectorAll('.dem-comment-img').length : 0;
  })()`);
  assert(readerHasImg === 1, "阅读侧栏同样渲染评论图片（" + readerHasImg + "）");

  const inj2 = await injectFiles("rrdCommentFileInput", "rrdCommentFiles", "rrdAttachTip");
  assert(inj2.chips === 2 && !inj2.hidden, "阅读侧栏待传清单 2 个（" + inj2.chips + "）");
  assert(/待上传 2 个/.test(inj2.tip), "阅读侧栏提示：" + inj2.tip);

  const readerText = "阅读侧栏附件回归 " + Date.now();
  await evaluate(`(() => {
    const ta = document.getElementById('rrdCommentInput');
    ta.value = ${JSON.stringify(readerText)};
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('rrdCommentSend').click();
    return true;
  })()`);
  await waitFor(`(() => {
    const item = [...document.querySelectorAll('#rrdCommentList .reqdoc-comment-item')]
      .find(x => x.textContent.indexOf(${JSON.stringify(readerText)}) >= 0);
    if(!item) return false;
    return item.querySelectorAll('.dem-comment-img').length === 1 && item.querySelectorAll('.dem-comment-att').length === 1;
  })()`, "阅读侧栏评论附件渲染", 30000);
  const readerCommentId = await evaluate(`(() => {
    const item = [...document.querySelectorAll('#rrdCommentList .reqdoc-comment-item')]
      .find(x => x.textContent.indexOf(${JSON.stringify(readerText)}) >= 0);
    return item ? item.dataset.rrdCommentId : "";
  })()`);
  assert(!!readerCommentId, "阅读侧栏发表成功");
  await shot("02-reader-comment");

  /* ---------------- 移动端 390 ---------------- */
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + docId + "&view=read" });
  await sleep(300);
  await call("Page.reload", { ignoreCache: false });
  await waitFor("!!document.getElementById('rrdCommentsBtn')", "移动端阅读模式", 30000);
  await evaluate(`(() => { document.getElementById('rrdCommentsBtn').click(); return true; })()`);
  await waitFor("!document.getElementById('rrdComments').hidden && !!document.getElementById('rrdCommentAttach')", "移动端评论侧栏");
  const mobile = await evaluate(`(() => {
    const btn = document.getElementById('rrdCommentAttach');
    const r = btn.getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth - window.innerWidth,
      btnVisible: !!btn.offsetParent, btnX: Math.round(r.x), btnW: Math.round(r.width) };
  })()`);
  assert(mobile.btnVisible, "移动端附件按钮可见");
  assert(mobile.overflow <= 2, "移动端无横向溢出（" + mobile.overflow + "px）");
  await shot("03-mobile-composer");

  /* ---------------- 清理测试评论 ---------------- */
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const cleaned = await evaluate(`(async () => {
    const m = document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]+)/);
    const headers = { "X-XSRF-TOKEN": m ? decodeURIComponent(m[1]) : "" };
    const out = [];
    for (const id of [${JSON.stringify(editorComment.id)}, ${JSON.stringify(readerCommentId)}]){
      const r = await fetch("api/req-docs/" + encodeURIComponent(${JSON.stringify(docId)}) + "/comments/" + encodeURIComponent(id) + "?workspace=${WS}",
        { method: "DELETE", credentials: "same-origin", headers });
      out.push(r.status);
    }
    return out;
  })()`);
  assert(cleaned.every(s => s === 200), "测试评论已清理：" + cleaned.join(","));

  console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
} finally {
  try{ proc.kill("SIGKILL"); }catch(e){ /* 忽略 */ }
  process.exitCode = failed ? 1 : 0;
}
