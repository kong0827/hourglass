/* 文档图片交互 E2E：不同模式下的粘贴、复制粘贴、调整大小与回显
   覆盖：
     准备 三篇文档（Univer 行内编辑 / Markdown 全量编辑 / 老 HTML 富文本），
          正文图均为站内附件；样本图 400×200 蓝底；
     A Univer 行内编辑：粘贴图片文件 → 走 /content-images 上传为附件，
       快照里两张图都是站内相对地址、无 base64；阅读态尺寸正确；
     B 行内编辑粘贴「已渲染图片」的 HTML 剪贴板 → 图片再入库，
       不落 base64，保存后仍是附件地址；
     C Univer 拖拽右下角手柄缩小（单图文档）→ docTransform.size 变小（transform 不变）→
       阅读页 width/height 按 docTransform 回显 → 导出 Word 的 extent 等于 docTransform 尺寸；
     D Markdown 源码编辑器（屏蔽 Univer 触发读时升级失败的回退）：预览宽度面板 50% →
       源码写 width → 阅读/Word 回显；存量 Markdown/HTML 正常打开会升级为 Univer；
     E 老 HTML 回退 SunEditor：拖拽缩放 → 保存行内 style → 阅读/Word 回显；
     F 汇总：页面无脚本错误、图片请求无 4xx/5xx。
   运行：E2E_BASE=http://127.0.0.1:18081/hourglass node tools/e2e/doc-image-interactions.mjs
   数据 E2Ews01 + e2eowner，按标题前缀清理。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E图片交互";
const KEEP = process.env.KEEP === "1";
const IMG_W = 400;
const IMG_H = 200;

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
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.netErrors = []; this.requests = []; this.downloads = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Browser.downloadWillBegin" || msg.method === "Browser.downloadProgress"){
      this.downloads.push({ method: msg.method, params: msg.params });
    }else if(msg.method === "Network.requestWillBeSent"){
      const r = msg.params.request || {};
      this.requests.push({ method: r.method, url: r.url, ts: Date.now() });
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-image-interactions-"));
const dlDir = path.join(tmp, "dl");
fs.mkdirSync(dlDir, { recursive: true });

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9494);
const profile = path.join(tmp, "profile");
fs.mkdirSync(path.join(profile, "Default"), { recursive: true });
fs.writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({
  profile: {
    password_manager_enabled: false, password_manager_leak_detection: false,
    /* 同一会话里连续导出多份 docx：放行「多个文件自动下载」拦截，否则第二份起会被静默拦掉 */
    default_content_setting_values: { automatic_downloads: 1 }
  },
  credentials_enable_service: false, credentials_enable_autosignin: false
}));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor, cdpRef = null;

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

const unzipList = f => spawnSync("unzip", ["-l", f], { encoding: "utf8" }).stdout || "";
const unzipEntry = (f, name) => spawnSync("unzip", ["-p", f, name], { encoding: "utf8" }).stdout || "";
const EMU = px => Math.round(px * 0.75 * 12700);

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
  const cdp = new Cdp(ws); cdpRef = cdp;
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
  waitFor = async (expr, label, timeout = 15000, interval = 120) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(interval);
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
  const readDoc = id => apiGet("/api/req-docs/" + encodeURIComponent(id));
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
  const openEditor = async id => {
    /* 深链只在进入视图时消费：整页重载（带缓存穿透参数），否则仅改 hash 不会重开编辑页 */
    await call("Page.navigate", { url: BASE + "/?e2e=" + Date.now() + "#/requirements?doc=" + encodeURIComponent(id) });
    await waitFor(`(() => { const p = document.getElementById("reqDocEditPage"); return !!p && !p.hidden; })()`, "编辑页打开", 30000);
  };
  const enterInline = async id => {
    await openReader(id);
    const btn = await evaluate(`(() => { const b = document.querySelector("[data-rrd-edit-inline]"); if(b){ b.click(); return true; } return false; })()`);
    if(!btn) throw new Error("阅读页没有「编辑」入口");
    await waitFor(`!!document.querySelector("#reqDocReaderBody canvas")`, "行内编辑器画布", 30000);
    await waitFor(`!!document.getElementById("rrdInlineState")`, "行内编辑状态条", 10000);
    await sleep(1200);
  };
  const finishInline = async () => {
    /* 就地编辑停顿即自动保存：等自动保存落地或本机草稿，再点完成走 final 保存 */
    await waitFor(`(() => { const el = document.getElementById("rrdInlineState");
      return !!el && /已自动保存|编辑中|本机暂存|待保存/.test(el.textContent || ""); })()`, "行内自动保存完成", 30000);
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="done"]'); if(b) b.click(); return true; })()`);
    await waitFor(`(() => { const box = document.getElementById("reqDocReader");
      return !!box && !box.classList.contains("is-editing"); })()`, "退出行内编辑", 20000);
    await sleep(600);
  };
  const uploadFile = (docId, kind, b64, filename, mime) => evaluate(`(async () => {
    const bin = atob(${JSON.stringify(b64)});
    const arr = new Uint8Array(bin.length);
    for(let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const fd = new FormData();
    fd.append("file", new File([arr], ${JSON.stringify(filename)}, { type: ${JSON.stringify(mime)} }));
    const { API, csrfCookie } = await import("./js/core/api.js");
    const res = await fetch(API.url(${JSON.stringify("/api/req-docs/" + docId + "/" + kind + "?workspace=" + WS)}), {
      method: "POST", credentials: "same-origin", headers: { "X-XSRF-TOKEN": csrfCookie() }, body: fd });
    return await res.json();
  })()`);
  /* 页面内用 canvas 造样本图，避免依赖 PIL */
  const makePngB64 = (w, h, color, label) => evaluate(`(() => {
    const c = document.createElement("canvas"); c.width = ${w}; c.height = ${h};
    const g = c.getContext("2d"); g.fillStyle = ${JSON.stringify(color)}; g.fillRect(0, 0, ${w}, ${h});
    g.fillStyle = "#ffffff"; g.font = "bold 48px sans-serif"; g.fillText(${JSON.stringify(label || "")}, 24, ${Math.round(h / 2) + 16});
    return c.toDataURL("image/png").split(",")[1];
  })()`);
  const pasteFiles = (selector, files) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return "no-target";
    el.focus && el.focus();
    const dt = new DataTransfer();
    ${JSON.stringify(files)}.forEach(f => {
      const bin = atob(f.b64);
      const arr = new Uint8Array(bin.length);
      for(let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      dt.items.add(new File([arr], f.name, { type: f.mime }));
    });
    const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
    el.dispatchEvent(ev);
    return ev.defaultPrevented ? "handled" : "unhandled";
  })()`);
  const pasteHtml = (selector, html) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return "no-target";
    el.focus && el.focus();
    const dt = new DataTransfer();
    dt.setData("text/html", ${JSON.stringify(html)});
    dt.setData("text/plain", "");
    const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
    el.dispatchEvent(ev);
    return ev.defaultPrevented ? "handled" : "unhandled";
  })()`);
  const countUploads = () => cdp.requests.filter(r => r.method === "POST" && /\/content-images/.test(r.url)).length;
  const mouse = (type, x, y, extra) => call("Input.dispatchMouseEvent", Object.assign({
    type, x, y, button: "left", clickCount: 1, pointerType: "mouse"
  }, extra || {}));
  const clickAt = async (x, y) => {
    await mouse("mouseMoved", x, y, { buttons: 0 });
    await mouse("mousePressed", x, y, { buttons: 1 });
    await mouse("mouseReleased", x, y, { buttons: 0 });
    await sleep(300);
  };
  const drag = async (x1, y1, x2, y2) => {
    await mouse("mouseMoved", x1, y1, { buttons: 0 });
    await mouse("mousePressed", x1, y1, { buttons: 1 });
    for(let i = 1; i <= 8; i++){
      const x = x1 + (x2 - x1) * i / 8, y = y1 + (y2 - y1) * i / 8;
      await mouse("mouseMoved", x, y, { buttons: 1 });
      await sleep(60);
    }
    await mouse("mouseReleased", x2, y2, { buttons: 0 });
    await sleep(500);
  };
  /* 画布上蓝色（#2f6fed）像素包围盒：返回画布视口矩形与图片盒中心/右下角。
     选中态下旋转手柄（下方中点的小圆）会撑大包围盒，这里再按行/列密度算出
     真正的右下缩放手柄点 hsX/hsY（窄的旋转手柄行/列被密度阈值滤掉）。 */
  const scanCanvas = async label => {
    await evaluate(`(() => { const b = document.getElementById("reqDocReaderBody");
      const c = b && b.querySelector("canvas"); if(c) c.scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(500);
    const rect = await evaluate(`(() => {
      const c = document.querySelector("#reqDocReaderBody canvas");
      if(!c) return null;
      const r = c.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, scrollX: window.scrollX, scrollY: window.scrollY };
    })()`);
    if(!rect || rect.w < 20 || rect.h < 20){
      console.log("  INFO " + label + "：未找到有效画布 " + JSON.stringify(rect));
      return null;
    }
    for(let i = 0; i < 10; i++){
      const shot = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: true,
        clip: { x: rect.x + rect.scrollX, y: rect.y + rect.scrollY, width: rect.w, height: rect.h, scale: 1 } });
      const r = await evaluate(`(async () => {
        const img = new Image();
        img.src = "data:image/png;base64,${shot.data}";
        await img.decode();
        const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext("2d"); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const rowCnt = new Array(c.height).fill(0), colCnt = new Array(c.width).fill(0);
        let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, count = 0;
        for(let y = 0; y < c.height; y++){
          for(let x = 0; x < c.width; x++){
            const idx = (y * c.width + x) * 4;
            const r = d[idx], g2 = d[idx + 1], b = d[idx + 2], a = d[idx + 3];
            if(a > 200 && b > 170 && (b - r) > 60 && (b - g2) > 30){
              count++; rowCnt[y]++; colCnt[x]++;
              if(x < minX) minX = x; if(x > maxX) maxX = x;
              if(y < minY) minY = y; if(y > maxY) maxY = y;
            }
          }
        }
        /* 行/列密度过滤：整行/整列大部分是蓝色才算图片本体或选框边，
           旋转手柄小圆（半径约 6px）行/列计数远低于阈值被排除 */
        const bw = Math.max(1, maxX - minX + 1), bh = Math.max(1, maxY - minY + 1);
        let bMaxX = -1, bMaxY = -1;
        for(let y = 0; y < c.height; y++) if(rowCnt[y] > bw * 0.55 && y > bMaxY) bMaxY = y;
        for(let x = 0; x < c.width; x++) if(colCnt[x] > bh * 0.55 && x > bMaxX) bMaxX = x;
        return { blue: count, minX, minY, maxX, maxY, bMaxX, bMaxY, shotW: c.width, shotH: c.height };
      })()`);
      if(r.blue > 0){
        const box = { blue: r.blue, w: r.maxX - r.minX + 1, h: r.maxY - r.minY + 1,
          cx: rect.x + (r.minX + r.maxX) / 2, cy: rect.y + (r.minY + r.maxY) / 2,
          brX: rect.x + r.maxX - 1, brY: rect.y + r.maxY - 1,
          hsX: r.bMaxX >= 0 ? rect.x + r.bMaxX : null, hsY: r.bMaxY >= 0 ? rect.y + r.bMaxY : null };
        console.log("  INFO " + label + " 画布图：" + JSON.stringify({ blue: box.blue, w: box.w, h: box.h, hs: [box.hsX, box.hsY] }));
        return box;
      }
      await sleep(400);
    }
    console.log("  INFO " + label + "：画布未描到图片色");
    return null;
  };
  const snapshotOf = doc => {
    try{ return JSON.parse(doc.content || "{}"); }catch(e){ return null; }
  };
  const drawingList = snap => {
    if(!snap){ return []; }
    const drawings = (snap.drawings || (snap.body && snap.body.drawings)) || {};
    const order = (snap.drawingsOrder || Object.keys(drawings));
    return order.map(id => drawings[id]).filter(Boolean);
  };
  /* 自动保存约 2.2s 落一次；等快照里图片数量增长作为「粘贴成功且已保存」的可靠信号 */
  const pollDrawingCount = async (id, min, label, timeout = 25000) => {
    const deadline = Date.now() + timeout; let n = 0;
    while(Date.now() < deadline){
      n = drawingList(snapshotOf(await readDoc(id))).length;
      if(n >= min) return n;
      await sleep(500);
    }
    throw new Error("等待超时：" + label + "（当前 " + n + " 张）");
  };
  /* 行内编辑里 Escape = 放弃编辑（requirements.js 全局键处理），不要用它清选区 */
  const attIdOf = s => (String(s || "").match(/attachments\/([A-Za-z0-9_-]+)/) || [])[1] || "";
  const exportWordAndExtents = async label => {
    try{ await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dlDir, eventsEnabled: true }); }catch(e){}
    const before = new Set(fs.readdirSync(dlDir));
    const dlMark = cdp.downloads.length;
    /* 编辑页用工具栏菜单项 #reqDocExportWord；阅读页用 data-rrd-export-word。
       两边都点隐藏元素也能触发已绑定的点击处理 */
    const clicked = await evaluate(`(() => {
      const page = document.getElementById("reqDocEditPage");
      const editOpen = !!page && !page.hidden;
      const editBtn = editOpen ? document.querySelector("#reqDocExportWord") : null;
      const readerBtn = document.querySelector("[data-rrd-export-word]");
      const b = editBtn || readerBtn;
      if(!b) return "none";
      b.click();
      return editBtn ? "edit" : "reader";
    })()`);
    console.log("  INFO " + label + " 导出按钮：" + clicked);
    await waitFor(`Array.from(document.querySelectorAll(".toast .tmsg")).some(e => /已导出.*\\.docx/.test(e.textContent || ""))`,
      label + " 导出完成提示", 30000);
    let downloaded = null;
    const finished = () => cdp.downloads.slice(dlMark).some(d => d.method === "Browser.downloadProgress" && d.params.state === "completed");
    for(let i = 0; i < 120 && !downloaded; i++){
      const cand = fs.readdirSync(dlDir).find(f => !before.has(f) && /\.docx$/.test(f)) || null;
      if(cand && finished()) downloaded = cand;   /* 等下载完成事件，避免读到写了一半的 zip */
      if(!downloaded) await sleep(250);
    }
    if(!downloaded){
      console.log("  INFO " + label + " dlDir=" + JSON.stringify(fs.readdirSync(dlDir))
        + " downloads=" + JSON.stringify(cdp.downloads.slice(dlMark).map(d => ({ m: d.method, s: d.params.state, f: d.params.suggestedFilename, url: String(d.params.url || "").slice(0, 30) }))));
      throw new Error(label + " 没有下载到 docx");
    }
    const file = path.join(dlDir, downloaded);
    const xml = unzipEntry(file, "word/document.xml");
    const extents = Array.from(xml.matchAll(/<(?:[\w]+:)?extent\s+cx="(\d+)" cy="(\d+)"/g))
      .map(m => ({ cx: Number(m[1]), cy: Number(m[2]) }));
    const media = unzipList(file).split("\n").map(l => (l.match(/word\/media\/([^\s]+)/) || [])[1]).filter(Boolean);
    console.log("  INFO " + label + " docx extent：" + JSON.stringify(extents) + " media " + media.length);
    /* 文件名都取自文档标题，各段可能同名；headless 的 setDownloadBehavior=allow 会覆盖同名文件
       而不是加 (1) 后缀，读完后删掉，下一段才会落成「新文件」 */
    try{ fs.rmSync(file); }catch(e){}
    return { file, extents, media };
  };

  await login(LOGIN_USER, PASS);

  const setup = {};
  await section("[准备] 造三篇文档：Univer 行内 / Markdown / 老 HTML", async () => {
    const blue = await makePngB64(IMG_W, IMG_H, "#2f6fed", "E2E");
    setup.pngB64 = blue;
    const create = t => evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-" + t)},
        content: "<p>占位</p>", format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    const uni = await create("行内");
    const md = await create("Markdown");
    const legacy = await create("老HTML");
    const resize = await create("行内缩放");
    for(const id of [uni.id, md.id, legacy.id, resize.id]){
      assert(!!id, "文档创建成功：" + id);
      if(!id) throw new Error("文档创建失败");
    }
    const up = async (docId, name) => {
      const r = await uploadFile(docId, "content-images", blue, name, "image/png");
      assert(!!r && r.code === 0 && /\/api\/attachments\//.test(r.data.url), "正文图上传成功：" + (r && r.data && r.data.url));
      return r.data.url;
    };
    setup.uniUrl = await up(uni.id, "uni.png");
    setup.mdUrl = await up(md.id, "md.png");
    setup.legacyUrl = await up(legacy.id, "legacy.png");
    setup.resizeUrl = await up(resize.id, "resize.png");
    const uniHtml = "<p>第一段</p><p><img src=\"" + setup.uniUrl + "\" alt=\"base\"></p><p>末段</p>";
    const mdText = "# Markdown 图\n\n![图](" + setup.mdUrl + ")\n\n末尾";
    /* 老 HTML 的真实形态：历史上保存过的图带显式 px 尺寸（SunEditor 以 px 单位缩放）；
       裸图会走 SunEditor 的百分比自适应，Word 导出只认 px，属于既有边界 */
    const legacyHtml = "<p>老文档</p><p><img src=\"" + setup.legacyUrl + "\" alt=\"legacy\" style=\"width:400px;height:200px\"></p>";
    const resizeHtml = "<p>缩放测试</p><p><img src=\"" + setup.resizeUrl + "\" alt=\"resize\"></p>";
    const put = (id, content, format) => evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.put("/api/req-docs/${id}", { title: ${JSON.stringify(T_PREFIX)} + "-正文", content: ${JSON.stringify(content)}, format: ${JSON.stringify(format)}, final: true });
    })()`);
    const uniSaved = await put(uni.id, uniHtml, "html");
    const mdSaved = await put(md.id, mdText, "markdown");
    const legacySaved = await put(legacy.id, legacyHtml, "html");
    const resizeSaved = await put(resize.id, resizeHtml, "html");
    setup.uniId = uni.id; setup.mdId = md.id; setup.legacyId = legacy.id; setup.resizeId = resize.id;
    assert(/\/api\/attachments\//.test(uniSaved.content || "") && !/data:image\//.test(uniSaved.content || ""),
      "Univer 文档正文只有附件地址、无 base64");
    assert(/!\[图\]\(/.test(mdSaved.content || ""), "Markdown 文档保留 md 图片语法");
    assert(/\/api\/attachments\//.test(legacySaved.content || ""), "老 HTML 文档正文引用附件");
    assert(/\/api\/attachments\//.test(resizeSaved.content || ""), "缩放测试文档正文引用附件");
  });

  let uniSnap = null;
  await section("[A] Univer 行内编辑：粘贴图片文件上传为附件，回读无 base64", async () => {
    await enterInline(setup.uniId);
    const target = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const el = body.querySelector('[id^="univer-doc-selection-container-"] [contenteditable]')
        || body.querySelector("[contenteditable]");
      if(!el) return "";
      return el.id ? ("#" + CSS.escape(el.id)) : (el.className ? "." + String(el.className).trim().split(/\\s+/).map(CSS.escape).join(".") : "");
    })()`);
    console.log("  INFO 粘贴目标：" + target);
    const green = await makePngB64(320, 160, "#27ae60", "PASTE");
    const res = await pasteFiles(target || "#reqDocReaderBody [contenteditable]",
      [{ b64: green, name: "image.png", mime: "image/png" }]);
    console.log("  INFO 粘贴派发：" + res);
    /* 网络计数不可靠（同批请求可能复用），以快照自动保存落地为准 */
    try{ await pollDrawingCount(setup.uniId, 2, "粘贴图片进入快照"); }
    catch(e){ console.log("  WARN " + e.message); }
    await finishInline();
    const doc = await readDoc(setup.uniId);
    assert(doc.format === "univer", "行内保存后文档格式为 univer：" + doc.format);
    assert(!/data:image\//.test(doc.content || ""), "快照里没有 base64 内联图");
    uniSnap = snapshotOf(doc);
    const list = drawingList(uniSnap);
    assert(list.length >= 2, "快照里有 2 张图：" + list.length);
    const srcs = list.map(d => String(d.source || ""));
    assert(srcs.every(s => /^\/api\/attachments\//.test(s)), "所有图片以站内相对地址保存：" + JSON.stringify(srcs));
    uniSnap.__countAfterPaste = list.length;
  });

  await section("[A2] 阅读态回显：粘贴的图片正常显示，尺寸与快照显示尺寸一致", async () => {
    await openReader(setup.uniId);
    await waitFor(`(() => { const imgs = document.querySelectorAll("#reqDocReaderBody img");
      return imgs.length >= 2 && Array.from(imgs).every(i => i.complete && i.naturalWidth > 0); })()`, "两图加载", 20000);
    const m = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      return { bodyW: Math.round(body.getBoundingClientRect().width),
        imgs: Array.from(body.querySelectorAll("img")).map(i => {
          const r = i.getBoundingClientRect();
          return { src: i.getAttribute("src") || "", attrW: parseInt(i.getAttribute("width"), 10) || 0,
            attrH: parseInt(i.getAttribute("height"), 10) || 0, nw: i.naturalWidth, nh: i.naturalHeight,
            w: Math.round(r.width), h: Math.round(r.height) };
        }) };
    })()`);
    console.log("  INFO 阅读态：" + JSON.stringify(m.imgs.map(i => i.nw + "x" + i.nh + "→" + i.w + "x" + i.h + " attr " + i.attrW + "x" + i.attrH)));
    const list = drawingList(uniSnap);
    assert(m.imgs.every(i => /\/api\/attachments\//.test(i.src)), "阅读页图片都走附件地址");
    assert(m.imgs.some(i => i.nw === 320 && i.nh === 160), "存在粘贴的 320×160 图片");
    assert(m.imgs.every(i => i.w <= m.bodyW + 1), "图片不溢出正文");
    /* 阅读态图片顺序与快照 drawingsOrder 不一定一致（粘贴插在开头）：按附件 id 配对 */
    const byId = {};
    list.forEach(d => { byId[attIdOf(d.source)] = d; });
    m.imgs.forEach(i => {
      const d = byId[attIdOf(i.src)];
      const tr = (d && d.transform) || {};
      const dt = (d && d.docTransform && d.docTransform.size) || {};
      /* 未缩放时 docTransform.size 与 transform 一致；缩放后阅读按 docTransform 回显 */
      const tw = Math.round(dt.width || tr.width || 0);
      assert(!!d, "阅读图片能在快照里找到同源 drawing：" + attIdOf(i.src));
      assert(!tw || i.attrW === tw, "阅读 img width 等于快照显示宽（" + attIdOf(i.src) + "）：" + i.attrW + " vs " + tw);
    });
    assert(m.imgs.every(i => i.h > 0 && Math.abs(i.w / i.h - i.nw / i.nh) < 0.04), "阅读图片保持原比例");
  });

  await section("[B] 粘贴已渲染图片的 HTML（跨文档复制）→ 再入库，不落 base64", async () => {
    await enterInline(setup.uniId);
    const beforeCount = drawingList(snapshotOf(await readDoc(setup.uniId))).length;
    const beforeUp = countUploads();
    const target = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const el = body.querySelector('[id^="univer-doc-selection-container-"] [contenteditable]')
        || body.querySelector("[contenteditable]");
      return el && el.id ? ("#" + CSS.escape(el.id)) : "#reqDocReaderBody [contenteditable]";
    })()`);
    const abs = BASE + setup.uniUrl;
    const res = await pasteHtml(target, '<img src="' + abs + '" alt="copy">');
    console.log("  INFO HTML 粘贴派发：" + res);
    /* HTML 里的图片若走 vendor 再上传会看到 content-images；直接引用也算通过
       （要求是正文仍为附件地址、不出现 base64），两种路径都以快照增长为准 */
    try{ await pollDrawingCount(setup.uniId, beforeCount + 1, "HTML 粘贴图片进入快照", 20000); }
    catch(e){ console.log("  WARN " + e.message); }
    await finishInline();
    const doc = await readDoc(setup.uniId);
    assert(!/data:image\//.test(doc.content || ""), "快照仍无 base64");
    const list = drawingList(snapshotOf(doc));
    assert(list.length >= beforeCount + 1, "粘贴后图片数量增加：" + beforeCount + " → " + list.length);
    assert(list.every(d => /^\/api\/attachments\//.test(String(d.source || ""))),
      "所有图片仍是站内相对地址：" + JSON.stringify(list.map(d => String(d.source || "").slice(0, 40))));
    console.log("  INFO 粘贴期间新增 content-images 上传 " + (countUploads() - beforeUp) + " 次");
    uniSnap = snapshotOf(doc);
  });

  await section("[C] Univer 拖拽右下角手柄缩小 → docTransform 变小 → 阅读/Word 回显", async () => {
    /* 独立单图文档：画布蓝色包围盒即这张图，避免多图时拖到别的图。
       Univer 的拖拽缩放写在 docTransform.size（实际显示尺寸），transform 是声明尺寸保持不变 */
    await enterInline(setup.resizeId);
    /* 文档首次保存前库里还是 html，快照没有 drawings；「拖拽前」只能看画面。
       拖拽后的快照会带上 transform（声明尺寸=原图 400）与 docTransform（实际显示尺寸） */
    const box = await scanCanvas("拖拽前");
    assert(!!box && box.blue > 0, "画布上找到图片");
    if(!box) return;
    await clickAt(box.cx, box.cy);
    await sleep(800);
    /* 选中后重扫：右下角手柄点由行/列密度算出，避开下方中点的旋转手柄 */
    const sel = (await scanCanvas("选中后")) || box;
    console.log("  INFO 图片/选框：" + JSON.stringify({ img: { w: box.w, h: box.h }, sel: { w: sel.w, h: sel.h }, hs: [sel.hsX, sel.hsY] }));
    let hit = null;
    if(sel.hsX != null && sel.hsY != null){
      for(const [dx, dy] of [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2], [-3, -3]]){
        await mouse("mouseMoved", sel.hsX + dx, sel.hsY + dy, { buttons: 0 });
        await sleep(110);
        const cur = await evaluate(`document.querySelector("#reqDocReaderBody canvas").style.cursor`);
        if(/resize/i.test(cur || "")){
          hit = { x: sel.hsX + dx, y: sel.hsY + dy };
          console.log("  INFO 缩放手柄命中 " + cur + " @" + hit.x + "," + hit.y);
          break;
        }
      }
      if(!hit){ hit = { x: sel.hsX, y: sel.hsY }; console.log("  WARN 未确认 se-resize 光标，按几何点拖拽"); }
    }
    assert(!!hit, "找到右下角缩放手柄");
    if(!hit) return;
    /* 拖到期望新右下角（约原尺寸 65%），保持比例 */
    await drag(hit.x, hit.y, box.cx + box.w * 0.65 / 2, box.cy + box.h * 0.65 / 2);
    await sleep(400);
    /* 等自动保存把新尺寸写进快照（不要按 Escape：那是放弃编辑） */
    let afterDw = 0, afterDh = 0;
    const deadline = Date.now() + 15000;
    while(Date.now() < deadline){
      const cur = drawingList(snapshotOf(await readDoc(setup.resizeId)))[0];
      const s = cur && cur.docTransform && cur.docTransform.size;
      afterDw = Math.round((s && s.width) || 0);
      afterDh = Math.round((s && s.height) || 0);
      if(afterDw > 0 && afterDw < IMG_W - 10) break;
      await sleep(500);
    }
    await finishInline();
    const doc = await readDoc(setup.resizeId);
    uniSnap = snapshotOf(doc);
    const list = drawingList(uniSnap);
    const first = list[0];
    const afterTw = Math.round((first && first.transform && first.transform.width) || 0);
    const s1 = first && first.docTransform && first.docTransform.size;
    afterDw = Math.round((s1 && s1.width) || 0);
    afterDh = Math.round((s1 && s1.height) || 0);
    console.log("  INFO 快照尺寸：transform " + afterTw + "，docTransform " + afterDw + "×" + afterDh);
    assert(afterDw > 0 && afterDw < IMG_W - 10, "拖拽后实际显示宽度确实变小：" + IMG_W + " → " + afterDw);
    assert(afterTw === IMG_W, "声明尺寸 transform 保持原图宽：" + afterTw + " vs " + IMG_W);
    assert(afterDh > 0 && Math.abs(afterDw / afterDh - 2) < 0.08, "拖拽保持 2:1 比例：" + (afterDw / Math.max(1, afterDh)).toFixed(3));
    /* 阅读回显：按 docTransform 的实际尺寸渲染 */
    await openReader(setup.resizeId);
    await waitFor(`(() => { const i = document.querySelector("#reqDocReaderBody img");
      return !!i && i.complete && i.naturalWidth > 0; })()`, "阅读图片加载", 15000);
    const info = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const img = body.querySelector("img");
      const r = img.getBoundingClientRect();
      return { bodyW: Math.round(body.getBoundingClientRect().width), attrW: parseInt(img.getAttribute("width"), 10) || 0,
        attrH: parseInt(img.getAttribute("height"), 10) || 0, w: Math.round(r.width), h: Math.round(r.height),
        nw: img.naturalWidth, nh: img.naturalHeight };
    })()`);
    console.log("  INFO 阅读回显：" + JSON.stringify(info) + " 期望 " + afterDw + "×" + afterDh);
    assert(info.attrW === afterDw && info.attrH === afterDh, "阅读 img width/height 等于 docTransform 尺寸：" + info.attrW + "×" + info.attrH);
    assert(Math.abs(info.w / info.h - info.nw / info.nh) < 0.04, "阅读图片不变形");
    /* Word 导出 */
    const word = await exportWordAndExtents("[C]");
    const e0 = word.extents[0];
    assert(!!e0, "docx 有图片 extent");
    if(e0){
      assert(Math.abs(e0.cx - EMU(afterDw)) <= 20000 && Math.abs(e0.cy - EMU(afterDh)) <= 20000,
        "Word extent 等于 docTransform 尺寸：" + JSON.stringify(e0) + " 期望 " + EMU(afterDw) + "×" + EMU(afterDh));
    }
  });

  await section("[D] Markdown 源码编辑（新编辑器加载失败回退）：预览宽度面板 50% → 源码 width → 阅读/Word 回显", async () => {
    /* 当前产品里 Markdown/HTML 存量文档打开即升级 Univer；源码编辑器与宽度面板只在升级失败的回退链路出现。
       这里显式屏蔽 Univer 资源，走真实回退路径验证宽度面板与 markdown 尺寸回显。 */
    await call("Network.setBlockedURLs", { urls: ["*vendor/univer/*"] });
    await openEditor(setup.mdId);
    await waitFor(`(() => { const b = document.getElementById("reqDocMdBody");
      return !!b && !b.hidden && (document.getElementById("reqDocMdCanvas") || {}).value; })()`,
      "Markdown 源码编辑器出现", 25000);
    await evaluate(`(() => { try{ localStorage.setItem("ds.reqMdMode", "split"); }catch(e){} return true; })()`);
    await evaluate(`(() => { const b = document.querySelector('#reqDocMdSeg [data-md-mode="split"]'); if(b) b.click(); return true; })()`);
    await waitFor(`(() => { const p = document.getElementById("reqDocMdPreview");
      const i = p && p.querySelector("img"); return !!i && i.complete && i.naturalWidth > 0; })()`, "Markdown 预览图片加载", 20000);
    const clicked = await evaluate(`(() => { const img = document.querySelector("#reqDocMdPreview img");
      if(!img) return false;
      img.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      return true; })()`);
    assert(clicked, "点击预览图片");
    await waitFor(`(() => { const p = document.querySelector(".reqdoc-imgsize"); return !!p && !p.hidden; })()`, "宽度面板展开", 8000);
    await evaluate(`(() => { const b = document.querySelector('.reqdoc-imgsize [data-pct="50"]'); if(b) b.click(); return true; })()`);
    const text = await evaluate(`document.getElementById("reqDocMdCanvas").value`);
    const m = /<img[^>]*\bwidth="(\d+)"/i.exec(String(text || ""));
    assert(!!m, "源码里写入 <img width>：" + JSON.stringify(String(text || "").slice(0, 120)));
    const width = m ? Number(m[1]) : 0;
    assert(width >= 40 && width <= 400, "50% 宽度合理：" + width);
    await evaluate(`(() => { const b = document.getElementById("reqDocSave"); if(b) b.click(); return true; })()`);
    await waitFor(`Array.from(document.querySelectorAll(".toast .tmsg")).some(e => /已保存/.test(e.textContent || ""))`, "Markdown 保存完成", 20000);
    const doc = await readDoc(setup.mdId);
    assert(new RegExp('width="' + width + '"').test(doc.content || ""), "库内正文保留 width=" + width);
    await openReader(setup.mdId);
    await waitFor(`(() => { const i = document.querySelector("#reqDocReaderBody img");
      return !!i && i.complete && i.naturalWidth > 0; })()`, "Markdown 阅读图片加载", 15000);
    const info = await evaluate(`(() => { const i = document.querySelector("#reqDocReaderBody img");
      const r = i.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), nw: i.naturalWidth, nh: i.naturalHeight }; })()`);
    console.log("  INFO Markdown 阅读：" + JSON.stringify(info) + " 期望宽 " + width);
    assert(Math.abs(info.w - width) <= 1, "阅读页按 width 渲染：" + info.w + " vs " + width);
    assert(Math.abs(info.w / info.h - info.nw / info.nh) < 0.04, "阅读图片不变形");
    const word = await exportWordAndExtents("[D]");
    const e0 = word.extents[0];
    assert(!!e0, "Markdown docx 有图片 extent");
    if(e0){
      assert(Math.abs(e0.cx - EMU(width)) <= 20000, "Word extent 宽等于设定宽：" + e0.cx + " 期望 " + EMU(width));
      assert(Math.abs(e0.cx / e0.cy - 2) < 0.05, "Word 图片保持 2:1");
    }
  });

  let legacySavedW = 0;
  await section("[E] 老 HTML 富文本（回退 SunEditor）：拖拽缩放 → 行内 style → 阅读/Word 回显", async () => {
    /* 仍处于 Univer 屏蔽状态：HTML 存量文档同样回退到 SunEditor（新编辑器可用时不会出现这个界面） */
    await openEditor(setup.legacyId);
    await waitFor(`(() => { const img = document.querySelector("#reqDocEditPage .sun-editor-editable img");
      return !!img && img.complete && img.naturalWidth > 0; })()`, "富文本编辑器图片加载", 30000);
    const box = await evaluate(`(() => {
      const img = document.querySelector("#reqDocEditPage .sun-editor-editable img");
      img.scrollIntoView({ block: "center" });
      const r = img.getBoundingClientRect();
      return { x: r.x, y: r.y, w: Math.round(r.width), h: Math.round(r.height) };
    })()`);
    console.log("  INFO 老编辑器图片：" + JSON.stringify(box));
    await sleep(300);
    await clickAt(box.x + box.w / 2, box.y + box.h / 2);
    await waitFor(`(() => { const c = document.querySelector("#reqDocEditPage .se-controller.se-resizing-container");
      return !!c && c.style.display !== "none"; })()`, "图片选中出现缩放框", 8000).catch(() => null);
    const handle = await evaluate(`(() => {
      const dot = document.querySelector("#reqDocEditPage .se-resizing-container .se-resize-dot span.br");
      if(!dot){ const all = document.querySelectorAll("#reqDocEditPage .se-resizing-container .se-resize-dot span");
        return { found: false, count: all.length }; }
      const r = dot.getBoundingClientRect();
      return { found: true, x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    console.log("  INFO 缩放手柄：" + JSON.stringify(handle));
    assert(handle.found, "富文本图片选中后出现右下角缩放手柄");
    if(handle.found){
      await drag(handle.x, handle.y, handle.x - box.w * 0.25, handle.y - box.h * 0.25);
      await sleep(600);
    }
    const state = await evaluate(`(() => { const img = document.querySelector("#reqDocEditPage .sun-editor-editable img");
      return { dataSize: img.getAttribute("data-size") || "", seSize: img.getAttribute("data-se-size") || "",
        wAttr: img.getAttribute("width") || "", style: img.getAttribute("style") || "",
        w: Math.round(img.getBoundingClientRect().width), h: Math.round(img.getBoundingClientRect().height) }; })()`);
    console.log("  INFO 拖拽后：" + JSON.stringify(state));
    const shown = state.w || 0;
    assert(state.w > 0 && state.w < box.w - 10, "编辑器里图片宽度变小：" + box.w + " → " + shown);
    await evaluate(`(() => { const b = document.getElementById("reqDocSave"); if(b) b.click(); return true; })()`);
    await waitFor(`Array.from(document.querySelectorAll(".toast .tmsg")).some(e => /已保存/.test(e.textContent || ""))`, "富文本保存完成", 20000);
    const doc = await readDoc(setup.legacyId);
    assert(doc.format === "html", "老文档仍是 html 格式：" + doc.format);
    const imgTag = (String(doc.content || "").match(/<img\b[^>]*>/i) || [""])[0];
    const sm = /width:\s*(\d+(?:\.\d+)?)px/.exec(imgTag) || /width="(\d+)"/.exec(imgTag);
    console.log("  INFO 落库正文：" + JSON.stringify(String(doc.content || "").slice(0, 400)));
    assert(!!sm, "库内正文保留显式宽度 style");
    if(!sm) return;
    legacySavedW = Math.round(Number(sm[1]));
    assert(legacySavedW > 0 && legacySavedW < 400, "保存宽度小于原图：" + legacySavedW);
    /* 回显到编辑器：重新打开后渲染宽度等于保存宽度 */
    await openEditor(setup.legacyId);
    await waitFor(`(() => { const img = document.querySelector("#reqDocEditPage .sun-editor-editable img");
      return !!img && img.complete && img.naturalWidth > 0; })()`, "重开编辑器图片加载", 25000);
    const echo = await evaluate(`(() => { const img = document.querySelector("#reqDocEditPage .sun-editor-editable img");
      const r = img.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()`);
    console.log("  INFO 重开编辑器：" + JSON.stringify(echo) + " 库内宽 " + legacySavedW);
    assert(Math.abs(echo.w - legacySavedW) <= 2, "重开编辑器宽度等于保存宽：" + echo.w + " vs " + legacySavedW);
    await openReader(setup.legacyId);
    await waitFor(`(() => { const i = document.querySelector("#reqDocReaderBody img");
      return !!i && i.complete && i.naturalWidth > 0; })()`, "老文档阅读图片加载", 15000);
    const info = await evaluate(`(() => { const i = document.querySelector("#reqDocReaderBody img");
      const r = i.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height),
        nw: i.naturalWidth, nh: i.naturalHeight }; })()`);
    console.log("  INFO 老文档阅读：" + JSON.stringify(info) + " 库内宽 " + legacySavedW);
    assert(Math.abs(info.w - legacySavedW) <= 1, "阅读页按保存宽度渲染：" + info.w + " vs " + legacySavedW);
    assert(Math.abs(info.w / info.h - 2) < 0.06, "阅读图片保持 2:1");
    const word = await exportWordAndExtents("[E]");
    const e0 = word.extents[0];
    assert(!!e0, "老文档 docx 有图片 extent");
    if(e0){
      assert(Math.abs(e0.cx - EMU(legacySavedW)) <= 20000, "Word extent 宽等于保存宽：" + e0.cx + " 期望 " + EMU(legacySavedW));
    }
  });

  await section("[F] 汇总：无脚本错误、图片请求无 4xx/5xx", async () => {
    try{ await call("Network.setBlockedURLs", { urls: [] }); }catch(e){}
    const errs = cdp.errors.filter(e => !/favicon|ResizeObserver|ERR_BLOCKED_BY_CLIENT|Failed to load resource/.test(e));
    assert(errs.length === 0, "页面无脚本错误" + (errs.length ? "：" + errs.slice(0, 3).join(" | ") : ""));
    const bad = cdp.netErrors.filter(e => /\/api\/(attachments|req-docs)/.test(e));
    assert(bad.length === 0, "图片/文档请求无 4xx/5xx" + (bad.length ? "：" + bad.slice(0, 3).join(" | ") : ""));
  });

  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASSED"));
}catch(e){
  failed++;
  console.log("\n致命错误：" + (e && e.stack || e));
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  if(!KEEP){
    try{ wipeDocs(); }catch(e){}
    try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
  }else{
    console.log("KEEP=1，临时文件保留在 " + tmp);
  }
}
process.exit(failed ? 1 : 0);
