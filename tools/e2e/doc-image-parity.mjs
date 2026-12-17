/* 新老文档图片存储 / 展示一致性 E2E
   覆盖：
     A 新文档：创建即把内联图转成附件，阅读页图片正常加载，尺寸与自然尺寸一致；
     B 老文档（库内仍是 base64）：阅读页正常显示，尺寸与自然尺寸一致，与新文档一致；
     C 老文档阅读态「更多 → 优化图片存储」：正文转成附件地址，图片仍正常、尺寸不变；
     D 老文档阅读态「编辑 → 完成」：转换成功时给轻提示，退出后图片照常显示；
     E 编辑态（Univer 画布）：新老文档都能把图片画出来，画布上的图片尺寸一致；
     F 窄屏 390：新老文档按同一规则等比缩放，不溢出。
   样本图 900×600；数据 E2Ews01 + e2eowner，按标题前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E图片存储对比";
const IMG_W = 900;
const IMG_H = 600;

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};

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
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.netErrors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1) this.netErrors.push(r.status + " " + r.url);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id; const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9490);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-image-parity-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
fs.writeFileSync(path.join(tmp, "Default", "Preferences"), JSON.stringify({
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  credentials_enable_service: false, credentials_enable_autosignin: false
}));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;

const testDocIds = () => (spawnSync(MYSQL[0], MYSQL.slice(1).concat(
  `SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`),
  { encoding: "utf8" }).stdout || "").trim().split("\n").filter(Boolean);
const wipeDocs = () => {
  const ids = testDocIds();
  if(!ids.length) return;
  const inList = ids.map(i => "'" + i + "'").join(",");
  sql(`DELETE FROM doc_favorite WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_share WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_comment WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_type='requirement_doc' AND entity_id IN (${inList})`);
  sql(`DELETE FROM attachment WHERE target_kind='doc' AND target_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc WHERE id IN (${inList})`);
};

try{
  wipeDocs();

  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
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
  waitFor = async (expr, label, timeout = 15000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const selectWs = async () => {
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs === WS) return;
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间后初始化", 20000);
  };
  const login = async (user, pw) => {
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pw)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成 " + user, 12000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    await selectWs();
  };
  const section = async (name, fn) => {
    console.log("\n" + name);
    try{ await fn(); }catch(e){
      failed++;
      let where = "";
      try{ where = " @" + String(await evaluate("location.href")).replace(BASE, ""); }catch(_){ where = " @页面状态不可读"; }
      console.log("  ERROR " + name + "：" + e.message + where);
    }
  };
  const apiGet = urls => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.get(${JSON.stringify(urls)});
  })()`);
  const openReader = async id => {
    await evaluate(`import("./js/core/router.js").then(m => m.showView("requirements"))`);
    await waitFor(`!!document.getElementById("reqDocReader")`, "文档视图容器", 20000);
    const open = () => evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocComments(${JSON.stringify(id)}))`);
    const ready = `(() => { const b = document.getElementById("reqDocReaderBody"); if(!b) return false;
      return !!(b.querySelector("img") || b.querySelector("canvas")) || b.textContent.length > 0; })()`;
    await open();
    try{ await waitFor(ready, "阅读页正文", 8000); }
    catch(e){ await open(); await waitFor(ready, "阅读页正文（重试）", 15000); }
  };
  const measureImg = async label => {
    await waitFor(`(() => { const i = document.querySelector("#reqDocReaderBody img");
      return !!i && i.complete && i.naturalWidth > 0; })()`, label + " 图片加载", 15000);
    const m = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const img = body.querySelector("img");
      const r = img.getBoundingClientRect();
      return { naturalW: img.naturalWidth, naturalH: img.naturalHeight,
        w: Math.round(r.width), h: Math.round(r.height),
        src: img.getAttribute("src") || "",
        bodyW: Math.round(body.getBoundingClientRect().width) };
    })()`);
    console.log("  INFO " + label + "：" + JSON.stringify({ src: m.src.slice(0, 60), natural: m.naturalW + "x" + m.naturalH,
      rendered: m.w + "x" + m.h, bodyW: m.bodyW }));
    return m;
  };
  const readDoc = id => apiGet("/api/req-docs/" + encodeURIComponent(id));
  const inlineImages = s => { const m = String(s || "").match(/data:image\//g); return m ? m.length : 0; };
  /* 画布描色：截取正文画布区域，在页面里重绘到 2D 画布，找蓝色（#2f6fed）像素包围盒。
     不直接 getImageData(Univer 画布)：它的上下文类型随渲染引擎版本变化，截图更稳。 */
  let scanSeq = 0;
  const scanCanvas = async label => {
    const rect = await evaluate(`(() => {
      const c = document.querySelector("#reqDocReaderBody canvas");
      if(!c) return null;
      const r = c.getBoundingClientRect();
      return { x: r.x + window.scrollX, y: r.y + window.scrollY, w: r.width, h: r.height };
    })()`);
    if(!rect || rect.w < 20 || rect.h < 20){
      console.log("  INFO " + label + " 画布：未找到有效画布 " + JSON.stringify(rect));
      return { blue: 0, w: 0, h: 0, screenshot: false };
    }
    let lastShot = null;
    for(let i = 0; i < 8; i++){
      const shot = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true,
        clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 } });
      lastShot = shot.data;
      const r = await evaluate(`(async () => {
        const img = new Image();
        img.src = "data:image/png;base64,${shot.data}";
        await img.decode();
        const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext("2d"); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, count = 0;
        for(let y = 0; y < c.height; y++){
          for(let x = 0; x < c.width; x++){
            const idx = (y * c.width + x) * 4;
            const r = d[idx], g2 = d[idx + 1], b = d[idx + 2], a = d[idx + 3];
            if(a > 200 && b > 180 && (b - r) > 60 && (b - g2) > 30){
              count++;
              if(x < minX) minX = x; if(x > maxX) maxX = x;
              if(y < minY) minY = y; if(y > maxY) maxY = y;
            }
          }
        }
        return { blue: count, w: maxX - minX + 1, h: maxY - minY + 1, shotW: c.width, shotH: c.height };
      })()`);
      if(r.blue > 0){ console.log("  INFO " + label + " 画布：" + JSON.stringify(r)); return r; }
      await sleep(500);
    }
    console.log("  INFO " + label + " 画布：未描到图片色 " + JSON.stringify(rect));
    if(process.env.DUMP_SCAN && lastShot){
      const f = path.join(os.tmpdir(), "docscan-" + (++scanSeq) + ".png");
      fs.writeFileSync(f, Buffer.from(lastShot, "base64"));
      console.log("  INFO 画布截图已保存：" + f);
      try{
        const full = await call("Page.captureScreenshot", { format: "png" });
        const ff = path.join(os.tmpdir(), "docscan-" + scanSeq + "-full.png");
        fs.writeFileSync(ff, Buffer.from(full.data, "base64"));
        const info = await evaluate(`(() => ({ href: location.href, y: window.scrollY,
          bodyTop: document.getElementById("reqDocReaderBody").getBoundingClientRect().top,
          bodyH: document.getElementById("reqDocReaderBody").getBoundingClientRect().height,
          canvases: Array.from(document.querySelectorAll("#reqDocReaderBody canvas")).map(c => {
            const r = c.getBoundingClientRect(); return { w: r.width, h: r.height, top: r.top, left: r.left }; }) }))()`);
        console.log("  INFO 全屏截图已保存：" + ff + " " + JSON.stringify(info));
      }catch(e){ /* 调试失败忽略 */ }
    }
    return { blue: 0, w: 0, h: 0, screenshot: true };
  };

  await login(LOGIN_USER, PASS);

  let setup = null;
  await section("[准备] 造一篇新文档（创建即转附件）与两篇老文档（库内保留 base64）", async () => {
    setup = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const c = document.createElement("canvas"); c.width = ${IMG_W}; c.height = ${IMG_H};
      const g = c.getContext("2d"); g.fillStyle = "#2f6fed"; g.fillRect(0, 0, ${IMG_W}, ${IMG_H});
      g.fillStyle = "#ffffff"; g.font = "bold 120px sans-serif"; g.fillText("E2E", 320, 340);
      const dataUrl = c.toDataURL("image/png");
      const html = '<p>正文第一段</p><p><img src="' + dataUrl + '"></p>';
      const mk = t => API.post("/api/req-docs", { title: t, content: "<p>占位</p>", format: "html",
        docType: "other", status: "draft", visibility: "team" });
      const fresh = await API.post("/api/req-docs", { title: "${T_PREFIX}-新文档", content: html, format: "html",
        docType: "other", status: "draft", visibility: "team" });
      const oldA = await mk("${T_PREFIX}-老文档-优化");
      const oldB = await mk("${T_PREFIX}-老文档-完成");
      const oldC = await mk("${T_PREFIX}-老文档-编辑");
      return { newId: fresh.id, newContent: fresh.content || "", oldA: oldA.id, oldB: oldB.id, oldC: oldC.id, html: html };
    })()`);
    assert(inlineImages(setup.newContent) === 0, "新文档创建后正文不再含 base64 内联图");
    assert(/\/api\/attachments\//.test(setup.newContent), "新文档图片以站内附件地址保存");
    for(const id of [setup.oldA, setup.oldB, setup.oldC]){
      const esc = setup.html.replace(/'/g, "''");
      sql(`UPDATE requirement_doc SET content='${esc}' WHERE id='${id}'`);
    }
    const oldNow = await readDoc(setup.oldA);
    assert(inlineImages(oldNow.content) === 1 && /data:image\/png;base64,/.test(oldNow.content),
      "老文档库内确实是 base64 内联图（模拟历史数据）");
  });

  let newRead = null, oldRead = null;
  await section("[A] 新文档阅读态：图片正常加载，尺寸等于自然尺寸", async () => {
    await openReader(setup.newId);
    newRead = await measureImg("新文档/阅读");
    assert(newRead.naturalW === IMG_W && newRead.naturalH === IMG_H,
      "自然尺寸 900×600：" + newRead.naturalW + "×" + newRead.naturalH);
    assert(newRead.w > 0 && newRead.w <= newRead.bodyW + 1 && newRead.w <= IMG_W,
      "阅读态不溢出、不放大：" + newRead.w + "×" + newRead.h + "（正文宽 " + newRead.bodyW + "）");
    const ratioNew = newRead.h > 0 ? newRead.w / newRead.h : 0;
    assert(Math.abs(ratioNew - IMG_W / IMG_H) < 0.02, "阅读态保持 3:2：" + ratioNew.toFixed(3));
    assert(/\/api\/attachments\//.test(newRead.src), "图片地址是站内附件：" + newRead.src);
  });

  await section("[B] 老文档阅读态：base64 正常显示，与新文档尺寸一致", async () => {
    await openReader(setup.oldA);
    oldRead = await measureImg("老文档/阅读");
    assert(/^data:image\/png;base64,/.test(oldRead.src), "老文档仍走 base64 地址");
    assert(oldRead.naturalW === IMG_W && oldRead.naturalH === IMG_H,
      "老文档自然尺寸 900×600：" + oldRead.naturalW + "×" + oldRead.naturalH);
    assert(Math.abs(oldRead.w - newRead.w) <= 1 && Math.abs(oldRead.h - newRead.h) <= 1,
      "新老文档阅读态尺寸一致：新 " + newRead.w + "×" + newRead.h + "，老 " + oldRead.w + "×" + oldRead.h);
  });

  await section("[C] 老文档「更多 → 优化图片存储」：转附件后图片照常、尺寸不变", async () => {
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-more]'); if(b) b.click(); return true; })()`);
    await waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!m && !m.hidden; })()`, "更多菜单展开");
    const hasItem = await evaluate(`!!document.querySelector('#rrdMoreMenu [data-rrd-act="optimize-images"]')`);
    assert(hasItem, "更多菜单出现「优化图片存储」");
    if(!hasItem) return;
    await evaluate(`document.querySelector('#rrdMoreMenu [data-rrd-act="optimize-images"]').click(); true`);
    await waitFor(`Array.from(document.querySelectorAll(".toast .tmsg")).some(e => /转为附件/.test(e.textContent || ""))`,
      "优化成功提示", 15000);
    await waitFor(`(() => { const i = document.querySelector("#reqDocReaderBody img");
      return !!i && /\\/api\\/attachments\\//.test(i.getAttribute("src") || "") && i.complete && i.naturalWidth > 0; })()`,
      "阅读页换成附件地址并加载", 15000);
    const doc = await readDoc(setup.oldA);
    assert(inlineImages(doc.content) === 0, "优化后正文不再含 base64");
    assert(/\/api\/attachments\//.test(doc.content), "优化后正文引用站内附件");
    const optimized = await measureImg("老文档/优化后阅读");
    assert(optimized.naturalW === IMG_W && optimized.naturalH === IMG_H, "优化后自然尺寸不变：" + optimized.naturalW + "×" + optimized.naturalH);
    assert(Math.abs(optimized.w - newRead.w) <= 1 && Math.abs(optimized.h - newRead.h) <= 1,
      "优化后展示尺寸与新文档一致：" + optimized.w + "×" + optimized.h);
  });

  await section("[D] 老文档「编辑 → 完成」：转换成功给轻提示，退出后图片照常显示", async () => {
    await openReader(setup.oldB);
    await evaluate(`(() => { const b = document.querySelector("[data-rrd-edit-inline]"); if(b) b.click(); return true; })()`);
    await waitFor(`!!document.querySelector("#reqDocReaderBody canvas")`, "阅读态进入编辑器（Univer 画布）", 30000);
    /* 敲几个字，让「完成」走一次真正的最终保存（而不是无改动直接退出） */
    const typed = await evaluate(`(() => {
      const inp = document.querySelector('#reqDocReaderBody [contenteditable]');
      if(!inp) return "no-editable";
      inp.focus();
      const dt = new DataTransfer();
      dt.setData("text/plain", "补充一句");
      const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
      inp.dispatchEvent(ev);
      return ev.defaultPrevented ? "pasted" : "unhandled";
    })()`);
    const isDirty = () => evaluate(`(() => { const el = document.getElementById("rrdInlineState");
      return !!el && (el.classList.contains("is-dirty") || el.classList.contains("is-saving")); })()`);
    await sleep(600);
    /* 合成的 ClipboardEvent 会被 Univer 拦截（defaultPrevented=true）但未必真正落字，
       此时补一次可信输入，确保「完成」走的是有改动的最终保存 */
    if(typed !== "pasted" || !(await isDirty())){
      await call("Input.insertText", { text: "补充一句" });
      await sleep(600);
    }
    const dirty = await isDirty();
    assert(dirty, "编辑后进入可保存状态（" + typed + "）");
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="done"]'); if(b) b.click(); return true; })()`);
    await waitFor(`Array.from(document.querySelectorAll(".toast .tmsg")).some(e => /内联图片/.test(e.textContent || ""))`,
      "完成保存后的转换提示", 25000);
    await waitFor(`(() => { const box = document.getElementById("reqDocReader");
      return !!box && !box.classList.contains("is-editing"); })()`, "退出编辑态", 15000);
    await sleep(800);
    const doc = await readDoc(setup.oldB);
    assert(inlineImages(doc.content) === 0, "「完成」后正文不再含 base64");
    assert(/\/api\/attachments\//.test(doc.content), "「完成」后正文引用站内附件");
    if(doc.format === "univer"){
      /* 行内保存把正文落成 Univer 快照；阅读态仍是快照转 HTML，图片要补前缀后才能加载 */
      assert(!/DOC_DRAWING_PLUGIN/.test(doc.content || ""),
        "快照不重复存图纸资源（载入时再拼，避免正文翻倍）");
      const snapHtml = await evaluate(`(async () => {
        const io = await import("./js/core/univer-doc-io.js");
        const snap = io.parseSnapshot(${JSON.stringify(doc.content)});
        return snap ? io.snapshotToHtml(snap) : "";
      })()`);
      assert(/\/api\/attachments\//.test(snapHtml) && !/data:image\//.test(snapHtml),
        "快照里图片是站内附件地址、没有残留 base64");
    }
    const after = await measureImg("老文档/完成后阅读");
    assert(/\/api\/attachments\//.test(after.src), "完成后阅读页图片走站内附件：" + after.src);
    assert(after.naturalW === IMG_W && after.naturalH === IMG_H, "完成后自然尺寸不变：" + after.naturalW + "×" + after.naturalH);
    assert(Math.abs(after.w - newRead.w) <= 1 && Math.abs(after.h - newRead.h) <= 1,
      "完成后展示尺寸与新文档一致：" + after.w + "×" + after.h);
  });

  /* 画布描色：找出画布上蓝色（#2f6fed）像素的包围盒，判断图片是否真的画出来了、多大 */
  const enterEdit = async id => {
    await openReader(id);
    await evaluate(`(() => { const b = document.querySelector("[data-rrd-edit-inline]"); if(b) b.click(); return true; })()`);
    await waitFor(`!!document.querySelector("#reqDocReaderBody canvas")`, "进入编辑器", 30000);
    await sleep(1200);
  };
  const leaveEdit = async () => {
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="discard"]'); if(b) b.click(); return true; })()`);
    await sleep(300);
    await evaluate(`(() => {
      const d = document.querySelector(".modal-layer.open [data-ok], .modal-layer.open .btn.primary");
      if(d) d.click();
      return true;
    })()`);
    await waitFor(`(() => { const box = document.getElementById("reqDocReader"); return !!box && !box.classList.contains("is-editing"); })()`,
      "退出编辑态", 10000);
  };

  let editNew = null, editOld = null;
  await section("[E] 编辑态：新老文档都能把图片画到画布上，尺寸一致", async () => {
    await enterEdit(setup.newId);
    editNew = await scanCanvas("新文档/编辑");
    await leaveEdit();
    await enterEdit(setup.oldC);
    editOld = await scanCanvas("老文档/编辑");
    await leaveEdit();
    assert(editNew.blue > 0 && editOld.blue > 0, "新老文档编辑画布都画出了图片（蓝像素 " + editNew.blue + " / " + editOld.blue + "）");
    if(editNew.blue > 0 && editOld.blue > 0){
      const dw = Math.abs(editNew.w - editOld.w);
      const dh = Math.abs(editNew.h - editOld.h);
      assert(dw <= Math.max(2, editNew.w * 0.02) && dh <= Math.max(2, editNew.h * 0.02),
        "编辑画布上图片尺寸一致：新 " + editNew.w + "×" + editNew.h + "，老 " + editOld.w + "×" + editOld.h);
      const ratio = editNew.h > 0 ? editNew.w / editNew.h : 0;
      assert(Math.abs(ratio - IMG_W / IMG_H) < 0.05, "编辑画布上图片保持 3:2：" + ratio.toFixed(3));
    }
  });

  await section("[F] 窄屏 390：新老文档按同一规则缩放，不溢出", async () => {
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(600);
    await openReader(setup.newId);
    const mNew = await measureImg("新文档/窄屏阅读");
    await openReader(setup.oldC);
    const mOld = await measureImg("老文档/base64/窄屏阅读");
    await call("Emulation.clearDeviceMetricsOverride");
    assert(Math.abs(mNew.w - mOld.w) <= 1 && Math.abs(mNew.h - mOld.h) <= 1,
      "窄屏新老文档缩放一致：新 " + mNew.w + "×" + mNew.h + "，老 " + mOld.w + "×" + mOld.h);
    assert(mNew.w <= mNew.bodyW + 1 && mOld.w <= mOld.bodyW + 1, "图片不超出正文宽度（正文 " + mNew.bodyW + "px）");
    const ratio = mNew.h > 0 ? Math.abs(mNew.w / mNew.h - IMG_W / IMG_H) : 1;
    assert(ratio < 0.03, "窄屏保持 3:2 比例");
  });

  const errs = cdp.errors.filter(e => !/favicon|ResizeObserver/.test(e));
  if(errs.length){ failed++; console.log("\n页面错误：" + errs.slice(0, 5).join(" | ")); }
  const badNet = cdp.netErrors.filter(e => /\/api\/(attachments|share\/docs\/image)/.test(e));
  if(badNet.length){ failed++; console.log("\n图片请求错误：" + badNet.slice(0, 5).join(" | ")); }
  else console.log("\n图片请求无 4xx/5xx");
  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASSED"));
}catch(e){
  failed++;
  console.log("\n致命错误：" + (e && e.stack || e));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ if(!process.env.KEEP) wipeDocs(); }catch(e){}
}
process.exit(failed ? 1 : 0);
