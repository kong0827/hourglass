/* 文档编辑体验批次（统一所见即所得编辑器版）：升级 + 打印 + 标题/图片 + 查找条 E2E
   覆盖：
     A 存量 HTML / Markdown 读时升级：不再进入 SunEditor / Markdown 源码编辑器，
       统一挂载 Univer 画布，显示「已用新编辑器打开」提示，格式徽标统一为「文档」。
     B 打印：正文里的划线评论高亮（mark.rrd-hl）不进入打印件；打印样式含标题避孤儿/换行保护/外链补 URL。
     C 标签页标题跟随文档（阅读/编辑/关闭三态还原）、阅读图片 loading="lazy" 且能真实加载。
     D 统一编辑器 Ctrl+F 应用内查找条（HTML 存量文档升级后）。
   说明：旧「粘贴纯文本开关」「Markdown Ctrl+B/I 包裹记号」属于已下线的分格式编辑器，随统一编辑器一并退役。
   数据：E2Ews01 + E2Eu01（本批自建账号体系，见 doc-favorite-dup-section.mjs），按 doc_id 精确清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";   // app_user.username；E2Eu01 是 id
const T_PREFIX = "E2E编辑舒适";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
const sqlRaw = q => spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });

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

const KNOWN_GAP_APIS = ["/api/branches/options", "/api/branches/board", "/api/repos"];
const isKnownGap = url => KNOWN_GAP_APIS.some(p => String(url).indexOf(p) !== -1);

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.netErrors = [];
    this.resourceErrors = []; this.knownGaps = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1){
        if(isKnownGap(r.url)) this.knownGaps.push(r.status + " " + r.url);
        else this.netErrors.push(r.status + " " + r.url);
      }
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(/Failed to load resource/.test(text)){
        if(!isKnownGap(text)) this.resourceErrors.push("console.error: " + text);
      }
      else this.errors.push("console.error: " + text);
    }else if(msg.method === "Log.entryAdded" && msg.params.entry.level === "error"){
      const e = msg.params.entry;
      if(/Failed to load resource/.test(e.text || "")){
        if(!isKnownGap(e.url || e.text)) this.resourceErrors.push("resource: " + (e.url || "") + " " + e.text);
      }
      else this.errors.push("log: " + e.text);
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
const port = Number(process.env.E2E_PORT || 9471);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-comfort-"));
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
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else pass(msg); };
const SHOTS = [];
const BAD_TOASTS = [];
let call, evaluate, waitFor;
const shot = async name => {
  try{ await evaluate(`(() => { const w = document.getElementById("toastWrap"); if(w) w.innerHTML = ""; return true; })()`); }catch(e){}
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await Promise.race([call("Page.captureScreenshot", { format: "png" }), sleep(9000).then(() => null)]);
  if(!s){ console.log("  WARN 截图超时，跳过 " + name); return; }
  const out = "/tmp/hg-doccomfort-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  SHOTS.push(out);
  console.log("  SHOT " + out);
};

const created = { html: null, md: null };
const testDocIds = () => {
  const rows = sqlRaw(`SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`);
  return (rows.stdout || "").trim().split("\n").filter(Boolean);
};
const cleanupArtifacts = ids => {
  if(!ids.length) return;
  const inList = ids.map(i => "'" + i + "'").join(",");
  sql(`DELETE FROM doc_favorite WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_share WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_type='requirement_doc' AND entity_id IN (${inList})`);
};
const wipeDocs = () => {
  const ids = testDocIds();
  cleanupArtifacts(ids);
  if(ids.length) sql(`DELETE FROM requirement_doc WHERE id IN (${ids.map(i => "'" + i + "'").join(",")})`);
};

try{
  wipeDocs();
  const preDocs = sql(`SELECT COUNT(*) FROM requirement_doc WHERE workspace_id='${WS}'`);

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
  const watchToasts = () => evaluate(`(() => {
    window.__badToasts = [];
    const w = document.getElementById("toastWrap"); if(!w) return false;
    new MutationObserver(muts => muts.forEach(mu => mu.addedNodes.forEach(n => {
      if(n.nodeType === 1 && /(^|\\s)bad(\\s|$)/.test(n.className)) window.__badToasts.push((n.textContent||"").trim().slice(0,140));
    }))).observe(w, { childList:true });
    return true;
  })()`);
  const drainBad = async () => {
    try{ const b = await evaluate(`(() => { const x = window.__badToasts||[]; window.__badToasts=[]; return x; })()`); BAD_TOASTS.push(...b); }catch(e){}
  };
  const selectWs = async () => {
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs === WS) return;
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间后初始化", 20000);
  };
  const login = async (user, pw) => {
    await drainBad();
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pw)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    try{ await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成 " + user, 12000); }
    catch(e){ const errMsg = await evaluate(`(document.getElementById("loginErrMsg") || {}).textContent || "(无错误提示)"`); throw new Error("登录未完成：" + errMsg); }
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    await selectWs();
    await watchToasts();
  };
  const showRequirements = async () => {
    await evaluate(`import("./js/core/router.js").then(m => m.showView("requirements")); true`);
    await waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 12000);
    await sleep(350);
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

  await login(LOGIN_USER, PASS);
  await section("[准备] 创建样本文档", async () => {
    const ids = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const h = await API.post("/api/req-docs", { title: "${T_PREFIX}-粘贴样本",
        content: "<p>E2E 粘贴样本正文</p>", format: "html", docType: "other", status: "draft", visibility: "team" });
      const m = await API.post("/api/req-docs", { title: "${T_PREFIX}-升级样本",
        content: "# 标题\\n\\n升级样本正文\\n", format: "markdown", docType: "other", status: "draft", visibility: "team" });
      /* 正文图片走站内附件：data URI 会被阅读页 DOMPurify 清洗掉，懒加载/真实加载都要真图片 */
      const c = document.createElement("canvas"); c.width = 8; c.height = 8;
      const g = c.getContext("2d"); g.fillStyle = "#356"; g.fillRect(0, 0, 8, 8);
      const blob = await new Promise(r => c.toBlob(r, "image/png"));
      const fd = new FormData();
      fd.append("file", new File([blob], "lazy.png", { type: "image/png" }));
      const csrf = (document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]*)/) || [])[1] || "";
      const resp = await fetch(API.base + "/api/req-docs/" + m.id + "/content-images", {
        method: "POST", credentials: "same-origin",
        headers: { "X-XSRF-TOKEN": decodeURIComponent(csrf), "X-Client-Id": window.DS_CLIENT_ID || "" },
        body: fd
      });
      const j = await resp.json();
      const url = j && j.data && j.data.url;
      if(!url) throw new Error("正文图片上传失败：" + JSON.stringify(j));
      await API.put("/api/req-docs/" + m.id, { title: "${T_PREFIX}-升级样本", format: "markdown",
        content: "# 标题\\n\\n升级样本正文\\n\\n![示意图](" + url + ")\\n" });
      /* 发布两篇样本：干净状态关闭时不再弹「仍是草稿」确认，关闭链更好走（不影响格式与升级提示） */
      await API.put("/api/req-docs/" + h.id + "/publish", { published: true });
      await API.put("/api/req-docs/" + m.id + "/publish", { published: true });
      return { html: h.id, md: m.id };
    })()`);
    created.html = ids.html;
    created.md = ids.md;
    assert(!!created.html && !!created.md, "两篇样本文档已创建");
  });

  const openEditor = async id => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(id || created.html)}))`);
    await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocUniverBody canvas")`, "统一编辑器就绪", 30000);
  };
  const closeEditorDiscard = async () => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.tryCloseReqDocEditor()); true`);
    await sleep(400);
    await evaluate(`(() => { const b = document.getElementById("dlgReqDocCloseDiscard"); if(b && !b.hidden) b.click(); return true; })()`);
    await waitFor(`document.getElementById("reqDocEditPage").hidden`, "编辑页已关闭", 10000);
  };
  const editorState = () => evaluate(`(() => ({
    sun: !!document.querySelector("#reqDocEditPage .sun-editor-editable"),
    md: (() => { const b = document.getElementById("reqDocMdBody"); return !!b && b.offsetParent !== null; })(),
    canvas: !!document.querySelector("#reqDocUniverBody canvas"),
    noteShown: !document.getElementById("reqDocUpgradeNote").hidden,
    noteText: (document.getElementById("reqDocUpgradeText") || {}).textContent || "",
    badge: (document.getElementById("reqDocFormat") || {}).textContent || "",
    saved: (document.getElementById("reqDocSaved") || {}).textContent || ""
  }))()`);

  await section("[A] 存量 HTML / Markdown 统一升级到所见即所得编辑器", async () => {
    await showRequirements();
    await openEditor(created.html);
    const h = await editorState();
    assert(!h.sun, "HTML 文档不再进入 SunEditor");
    assert(h.canvas, "HTML 文档挂载统一编辑器画布");
    assert(h.noteShown && h.noteText.indexOf("HTML") !== -1, "显示升级提示并注明 HTML（" + h.noteText + "）");
    assert(h.badge === "文档", "格式徽标统一为「文档」");
    assert(h.saved.indexOf("未保存") === -1, "读时升级不把文档标成未保存（" + h.saved + "）");
    await shot("unified-html");
    await closeEditorDiscard();

    await openEditor(created.md);
    const m = await editorState();
    assert(!m.md && !m.sun, "Markdown 源码编辑器不再出现");
    assert(m.canvas, "Markdown 文档同样挂载统一编辑器画布");
    assert(m.noteShown && m.noteText.indexOf("Markdown") !== -1, "升级提示注明 Markdown（" + m.noteText + "）");
    assert(m.badge === "文档", "Markdown 格式徽标同样为「文档」");
    assert(m.saved.indexOf("未保存") === -1, "Markdown 读时升级同样不置脏（" + m.saved + "）");
    await shot("unified-markdown");
    await closeEditorDiscard();
  });

  await section("[B] 打印剥离划线高亮与版式", async () => {
    /* 在阅读正文里塞一个划线高亮 mark，验证打印剥离；同时拦 window.open 抓打印 HTML */
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(created.html)}, -1)); true`);
    await waitFor(`!!document.querySelector("#reqDocReaderBody") && (document.getElementById("reqDocReaderBody").textContent||"").indexOf("E2E 粘贴样本正文") !== -1`, "阅读器正文就绪", 15000);
    await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      const p = body.querySelector("p");
      const mark = document.createElement("mark");
      mark.className = "rrd-hl";
      mark.textContent = "粘贴样本";
      p.firstChild ? p.insertBefore(mark, p.firstChild.nextSibling) : p.appendChild(mark);
      window.__printHtml = null;
      const origOpen = window.open;
      window.open = function(){
        return { document: { write: h => { window.__printHtml = String(h); }, close(){} }, print(){}, closed: false };
      };
      window.__restoreOpen = () => { window.open = origOpen; };
      return true;
    })()`);
    /* 走阅读器「更多 → 打印」真实入口（工具条已搬到页面级横条 #rrdBar） */
    const more = await evaluate(`(() => { const b = document.querySelector("#rrdBar [data-rrd-more]"); if(b) b.click(); return { found: !!b }; })()`);
    assert(more && more.found, "阅读器「更多」入口在顶部横条上");
    await sleep(200);
    const pr = await evaluate(`(() => { const b = document.querySelector('#rrdBar [data-rrd-act="print"]'); if(b) b.click(); return { found: !!b }; })()`);
    assert(pr && pr.found, "「打印 / 导出 PDF」菜单项存在");
    await waitFor(`!!window.__printHtml`, "打印 HTML 已生成", 10000);
    const html = await evaluate(`(() => { const h = window.__printHtml; window.__restoreOpen(); return h; })()`);
    assert(html.indexOf("rrd-hl") === -1, "划线评论高亮不进入打印件");
    assert(html.indexOf("粘贴样本") !== -1, "高亮包裹的文字保留");
    assert(html.indexOf("break-after:avoid") !== -1, "打印样式含标题避孤儿");
    assert(html.indexOf("break-inside:avoid") !== -1, "打印样式含 pre/tr 换行保护");
    assert(html.indexOf('a[href^="http"]::after') !== -1, "打印样式含外链补 URL");
    assert(html.indexOf("E2E 粘贴样本正文") !== -1, "正文进入打印件");
  });

  await section("[C] 标签页标题 / 阅读图片懒加载与真实加载", async () => {
    const titleNow = () => evaluate(`document.title.replace(/^\\(\\d+\\+?\\)\\s*/, "")`);
    /* 阅读态：标题跟随文档名 */
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(created.md)}, -1)); true`);
    await waitFor(`!!document.querySelector("#reqDocReaderBody img")`, "阅读器正文（含图）就绪", 15000);
    assert((await titleNow()).indexOf("升级样本 · 沙漏") !== -1, "阅读态标题跟随文档名");
    /* 懒加载：正文图片带 loading="lazy"，并确实能从站内附件加载出来 */
    const lazy = await evaluate(`(() => {
      const imgs = document.querySelectorAll("#reqDocReaderBody img");
      return { total: imgs.length, lazy: document.querySelectorAll('#reqDocReaderBody img[loading="lazy"]').length };
    })()`);
    assert(lazy.total >= 1 && lazy.lazy === lazy.total, "阅读正文图片全部 loading=lazy（" + lazy.lazy + "/" + lazy.total + "）");
    await waitFor(`(() => { const i = document.querySelector("#reqDocReaderBody img"); return !!i && i.complete && i.naturalWidth > 0; })()`, "阅读正文图片真实加载", 12000);
    const loaded = await evaluate(`(() => { const i = document.querySelector("#reqDocReaderBody img");
      return { w: i.naturalWidth, src: i.getAttribute("src") || "" }; })()`);
    assert(loaded.w > 0, "阅读正文图片正常显示（宽 " + loaded.w + "）");
    assert(loaded.src.indexOf("/api/attachments/") !== -1, "图片来自站内附件：" + loaded.src);

    /* 切回目录态：标题还原为视图标题 */
    await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="tree"]'); if(b) b.click(); return true; })()`);
    await sleep(400);
    assert((await titleNow()) === "文档 · 沙漏", "离开阅读态标题还原视图标题");

    /* 编辑态：标题跟随；Markdown 源码编辑器已下线，统一走画布 */
    await openEditor(created.md);
    assert((await titleNow()).indexOf("升级样本 · 沙漏") !== -1, "编辑态标题跟随文档名");
    const inEditor = await editorState();
    assert(inEditor.canvas && !inEditor.md && !inEditor.sun, "Markdown 编辑态为统一编辑器画布");
    await shot("unified-md-edit");

    /* 关闭编辑页后标题还原视图标题 */
    await closeEditorDiscard();
    assert((await titleNow()) === "文档 · 沙漏", "关闭编辑页后标题还原视图标题");
  });

  await section("[D] 统一编辑器查找条（HTML 存量升级后）", async () => {
    await openEditor(created.html);
    await evaluate(`(() => {
      const t = document.getElementById("reqDocTitle");
      t.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true, cancelable: true }));
      return true;
    })()`);
    await waitFor(`(() => { const b = document.getElementById("reqFindBar"); return !!b && !b.hidden; })()`, "查找条打开", 5000);
    await evaluate(`(() => {
      const fi = document.getElementById("reqFindInput");
      fi.value = "粘贴样本";
      fi.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await sleep(300);
    const cnt = await evaluate(`document.getElementById("reqFindCount").textContent`);
    assert(cnt.indexOf("1 / 1") === 0, "统一编辑器查找命中 1 处（" + cnt + "）");
    await evaluate(`document.querySelector('#reqFindBar [data-req-find="close"]').click(); true`);
    await sleep(200);
    assert(await evaluate(`document.getElementById("reqFindBar").hidden`), "关闭查找条");
    await closeEditorDiscard();
  });

  /* 收尾：删样本文档并回读基线 */
  await section("[收尾] 清理与基线", async () => {
    const ids = testDocIds();
    cleanupArtifacts(ids);
    if(ids.length) sql(`DELETE FROM requirement_doc WHERE id IN (${ids.map(i => "'" + i + "'").join(",")})`);
    assert(sql(`SELECT COUNT(*) FROM requirement_doc WHERE workspace_id='${WS}'`) === preDocs, "requirement_doc 计数回基线");
    assert(sql(`SELECT COUNT(*) FROM requirement_doc_history h JOIN requirement_doc d ON d.id=h.doc_id WHERE d.workspace_id='${WS}' AND d.title LIKE '${T_PREFIX}%'`) === "0", "历史行无残留");
    assert(sql(`SELECT COUNT(*) FROM work_activity WHERE workspace_id='${WS}' AND entity_type='requirement_doc' AND detail LIKE '%${T_PREFIX}%'`) === "0", "活动行无残留");
  });

  await drainBad();
  console.log("\n========== 汇总 ==========");
  if(BAD_TOASTS.length){ failed += BAD_TOASTS.length; console.log("红色 toast："); BAD_TOASTS.forEach(t => console.log("  " + t)); }
  if(cdp.errors.length){ failed += cdp.errors.length; console.log("页面错误："); cdp.errors.forEach(t => console.log("  " + t)); }
  if(cdp.netErrors.length){ failed += cdp.netErrors.length; console.log("HTTP 错误："); cdp.netErrors.forEach(t => console.log("  " + t)); }
  if(cdp.resourceErrors.length){ failed += cdp.resourceErrors.length; console.log("资源错误："); cdp.resourceErrors.forEach(t => console.log("  " + t)); }
  if(cdp.knownGaps.length) console.log("已知缺口接口（不计失败）：\n  " + cdp.knownGaps.join("\n  "));
  console.log(failed ? `共 ${failed} 项失败` : "全部通过");
  console.log("截图：\n  " + SHOTS.join("\n  "));
  process.exitCode = failed ? 1 : 0;
}catch(e){
  console.error("E2E 异常：" + (e && e.message));
  process.exitCode = 1;
}finally{
  try{ proc.kill("SIGKILL"); }catch(e){}
}
