/* 文档导入 / 导出 E2E：Word(.docx) 往返与多格式附件
   覆盖：
     准备 造一篇含 png/jpeg/gif/webp 四张正文图的文档（上传为站内附件），
          并挂 pdf/zip/txt 三个非图片附件；
     A 阅读态：四张图都能加载，尺寸等于原图，不溢出正文；附件区列出三种文件；
     B 导出 Word（走阅读页「导出 Word」按钮）：下载的 .docx 内嵌四张图片、
       尺寸比例正确，非图片附件不影响导出；
     C 老文档（库内仍是 base64 图片）：导出 Word 同样内嵌图片；
     D 导入 Word：把 B 导出的 .docx 回导，正文含四张内嵌图；
       导入内容新建文档后图片转站内附件，阅读态正常显示；
     E 不同格式附件下载：pdf/zip/txt 的字节与类型正确。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E导入导出";
const KEEP = process.env.KEEP === "1";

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

/* 四种格式的样本图用 PIL 生成（浏览器 canvas 导不出 gif），尺寸写死便于核对 */
const IMG_SPECS = [
  { name: "sample.png", mime: "image/png", w: 320, h: 200, color: "#c0392b", mode: "RGB" },
  { name: "sample.jpg", mime: "image/jpeg", w: 240, h: 160, color: "#27ae60", mode: "RGB" },
  { name: "sample.gif", mime: "image/gif", w: 120, h: 90, color: "#8e44ad", mode: "P" },
  { name: "sample.webp", mime: "image/webp", w: 200, h: 120, color: "#2f6fed", mode: "RGB" }
];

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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-word-io-"));
const dlDir = path.join(tmp, "dl");
fs.mkdirSync(dlDir, { recursive: true });

/* 生成样本图与非图片附件（pdf/zip/txt），全部落在临时目录 */
const gen = spawnSync("python3", ["-c", `
import os, zipfile
from PIL import Image
root = ${JSON.stringify(tmp)}
specs = ${JSON.stringify(IMG_SPECS)}
for s in specs:
    im = Image.new(s["mode"], (s["w"], s["h"]), s["color"])
    if s["mode"] == "P":
        im = im.convert("P")
    im.save(os.path.join(root, s["name"]))
with zipfile.ZipFile(os.path.join(root, "attach.zip"), "w") as z:
    z.writestr("readme.txt", "包内说明")
open(os.path.join(root, "attach.pdf"), "wb").write(b"%PDF-1.4\\n1 0 obj<</Type/Catalog>>endobj\\ntrailer<</Root 1 0 R>>\\n%%EOF")
open(os.path.join(root, "attach.txt"), "w", encoding="utf-8").write("这是文本附件示例")
print("OK")
`], { encoding: "utf8" });
if(gen.status !== 0) throw new Error("样本生成失败：" + (gen.stderr || gen.stdout));
const fileB64 = f => fs.readFileSync(path.join(tmp, f)).toString("base64");

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9493);
const profile = path.join(tmp, "profile");
fs.mkdirSync(path.join(profile, "Default"), { recursive: true });
fs.writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  credentials_enable_service: false, credentials_enable_autosignin: false
}));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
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

const unzipList = f => spawnSync("unzip", ["-l", f], { encoding: "utf8" }).stdout || "";
const unzipEntry = (f, name) => spawnSync("unzip", ["-p", f, name], { encoding: "utf8" }).stdout || "";
const unzipEntryBuf = (f, name) => spawnSync("unzip", ["-p", f, name]).stdout;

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
  const fetchBase64 = (url, init) => evaluate(`(async () => {
    const res = await fetch(${JSON.stringify(url)}, ${JSON.stringify(init || {})});
    if(!res.ok) return { ok: false, status: res.status };
    const buf = await res.arrayBuffer();
    let s = "";
    const arr = new Uint8Array(buf);
    for(let i = 0; i < arr.length; i += 8192) s += String.fromCharCode.apply(null, arr.subarray(i, i + 8192));
    return { ok: true, status: res.status, type: res.headers.get("content-type") || "", b64: btoa(s) };
  })()`);

  await login(LOGIN_USER, PASS);

  let doc = null;
  await section("[准备] 新建文档：上传四种格式正文图与 pdf/zip/txt 附件", async () => {
    doc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-四格式")},
        content: "<p>占位</p>", format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    assert(!!doc && !!doc.id, "文档创建成功：" + (doc && doc.id));
    const uploaded = [];
    for(const s of IMG_SPECS){
      const r = await uploadFile(doc.id, "content-images", fileB64(s.name), s.name, s.mime);
      assert(!!r && r.code === 0 && r.data && /\/api\/attachments\//.test(r.data.url),
        "正文图上传成功（" + s.name + "）：" + (r && r.data && r.data.url));
      uploaded.push(r.data);
    }
    const atts = [];
    for(const a of [
      { name: "attach.pdf", mime: "application/pdf" },
      { name: "attach.zip", mime: "application/zip" },
      { name: "attach.txt", mime: "text/plain" }
    ]){
      const r = await uploadFile(doc.id, "attachments", fileB64(a.name), a.name, a.mime);
      assert(!!r && r.code === 0 && r.data && r.data.id, "附件上传成功（" + a.name + "）：" + (r && r.data && r.data.filename));
      atts.push(r.data);
    }
    const html = "<p>四格式图片：</p>" + uploaded.map((u, i) =>
      "<p><img src=\"" + u.url + "\" alt=\"" + IMG_SPECS[i].name + "\"></p>").join("") + "<p>文末段落</p>";
    await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.put("/api/req-docs/${doc.id}", { title: ${JSON.stringify(T_PREFIX + "-四格式")},
        content: ${JSON.stringify(html)} });
    })()`);
    const saved = await readDoc(doc.id);
    assert(saved && (String(saved.content).match(/\/api\/attachments\//g) || []).length >= 4,
      "正文四张图片都以站内附件地址保存");
    assert((String(saved.content).match(/data:image\//g) || []).length === 0, "正文没有残留 base64 图片");
    doc.imgIds = uploaded.map(u => (String(u.url).match(/attachments\/([A-Za-z0-9_-]+)/) || [])[1]);
    doc.attIds = atts.map(a => a.id);
    doc.contentHtml = saved.content;
  });

  await section("[A] 阅读态：四张图正常显示，附件区列出 pdf/zip/txt", async () => {
    await openReader(doc.id);
    await waitFor(`(() => { const imgs = document.querySelectorAll("#reqDocReaderBody img");
      return imgs.length >= 4 && Array.from(imgs).every(i => i.complete && i.naturalWidth > 0); })()`,
      "四张正文图加载", 20000);
    const imgs = await evaluate(`(() => {
      const body = document.getElementById("reqDocReaderBody");
      return { bodyW: Math.round(body.getBoundingClientRect().width),
        imgs: Array.from(body.querySelectorAll("img")).map(i => {
          const r = i.getBoundingClientRect();
          return { src: i.getAttribute("src") || "", nw: i.naturalWidth, nh: i.naturalHeight,
            w: Math.round(r.width), h: Math.round(r.height) };
        }) };
    })()`);
    console.log("  INFO 阅读态图片：" + JSON.stringify(imgs.imgs.map(i => i.nw + "x" + i.nh + "→" + i.w + "x" + i.h)));
    assert(imgs.imgs.every(i => /\/api\/attachments\//.test(i.src)), "四张图都走站内附件地址");
    IMG_SPECS.forEach((s, i) => {
      assert(imgs.imgs[i].nw === s.w && imgs.imgs[i].nh === s.h,
        s.name + " 自然尺寸 " + s.w + "×" + s.h + "：" + imgs.imgs[i].nw + "×" + imgs.imgs[i].nh);
    });
    assert(imgs.imgs.every(i => i.w <= imgs.bodyW + 1), "图片不溢出正文（正文宽 " + imgs.bodyW + "）");
    assert(imgs.imgs.every(i => i.h > 0 && Math.abs(i.w / i.h - i.nw / i.nh) < 0.05), "图片保持原比例");

    /* 关联区懒加载：滚到可见后再等附件列表出数 */
    await evaluate(`(() => { const el = document.getElementById("rrdRel"); if(el) el.scrollIntoView(); return true; })()`);
    await waitFor(`(() => { const t = (document.getElementById("rrdRelAtts") || {}).textContent || "";
      return /attach\\.pdf/.test(t) && /attach\\.zip/.test(t) && /attach\\.txt/.test(t); })()`,
      "附件区列出 pdf/zip/txt", 15000);
    console.log("  PASS 附件区列出 pdf/zip/txt");
  });

  let exported = null;
  await section("[B] 导出 Word（阅读页按钮）：docx 内嵌四张图，尺寸比例正确", async () => {
    try{ await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dlDir }); }catch(e){}
    const before = new Set(fs.readdirSync(dlDir));
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-export-word]'); if(b) b.click(); return true; })()`);
    await waitFor(`Array.from(document.querySelectorAll(".toast .tmsg")).some(e => /已导出.*\\.docx/.test(e.textContent || ""))`,
      "导出完成提示", 30000);
    let downloaded = null;
    for(let i = 0; i < 100 && !downloaded; i++){
      downloaded = fs.readdirSync(dlDir).find(f => !before.has(f) && /\.docx$/.test(f)) || null;
      if(!downloaded) await sleep(150);
    }
    assert(!!downloaded, "下载到 .docx 文件：" + downloaded);
    if(!downloaded){
      /* 下载目录不可用时退回直接调接口，至少把导出内容验完 */
      const r = await fetchBase64(BASE + "/api/req-docs/export-docx?workspace=" + WS, {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": await evaluate(`import("./js/core/api.js").then(m => m.csrfCookie())`) },
        body: JSON.stringify({ title: doc.title || "文档", html: doc.contentHtml })
      });
      if(r && r.ok){ downloaded = "fallback.docx"; fs.writeFileSync(path.join(dlDir, downloaded), Buffer.from(r.b64, "base64")); }
    }
    assert(!!downloaded, "拿到导出文件");
    if(!downloaded) return;
    const file = path.join(dlDir, downloaded);
    assert(fs.statSync(file).size > 2000, "docx 不是空文件：" + fs.statSync(file).size + " 字节");
    const list = unzipList(file);
    console.log("  INFO docx 清单：\n" + list.split("\n").filter(l => /word\/media|Length|----/.test(l)).join("\n"));
    const media = list.split("\n").map(l => (l.match(/word\/media\/([^\s]+)/) || [])[1]).filter(Boolean);
    assert(media.length >= 4, "docx 内嵌媒体 " + media.length + " 个：" + JSON.stringify(media));
    assert(media.some(m => /\.png$/i.test(m)), "docx 含 png 图片");
    assert(media.some(m => /\.jpe?g$/i.test(m)), "docx 含 jpeg 图片");
    assert(media.some(m => /\.gif$/i.test(m)), "docx 含 gif 图片");
    assert(!media.some(m => /\.webp$/i.test(m)), "webp 已在导出前转成 PNG：" + JSON.stringify(media));
    for(const entry of media){
      assert(unzipEntryBuf(file, "word/media/" + entry).length > 100, entry + " 字节非空");
    }
    const docXml = unzipEntry(file, "word/document.xml");
    const drawings = (docXml.match(/<w:drawing>/g) || []).length;
    assert(drawings >= 4, "document.xml 里 4 个图片绘制节点：" + drawings);
    const extents = Array.from(docXml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g))
      .map(m => ({ cx: Number(m[1]), cy: Number(m[2]) }));
    console.log("  INFO 图片 extent：" + JSON.stringify(extents));
    IMG_SPECS.forEach((s, i) => {
      const e = extents[i];
      if(!e){ assert(false, s.name + " 有 extent"); return; }
      const ratio = e.cx / e.cy;
      assert(Math.abs(ratio - s.w / s.h) < 0.03, s.name + " extent 比例 " + (s.w + ":" + s.h) + " → " + ratio.toFixed(3));
    });
    exported = { file, bytes: fs.readFileSync(file) };
  });

  await section("[C] 老文档（库内 base64）导出 Word：图片仍内嵌", async () => {
    const oldDoc = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-老文档")},
        content: "<p>占位</p>", format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    const b64 = fileB64("sample.png");
    const html = '<p>老文档图片：</p><p><img src="data:image/png;base64,' + b64 + '"></p>';
    sql(`UPDATE requirement_doc SET content='${html.replace(/'/g, "''")}' WHERE id='${oldDoc.id}'`);
    const full = await readDoc(oldDoc.id);
    assert(/data:image\/png;base64,/.test(full.content), "老文档库内是 base64 内联图");
    const r = await fetchBase64(BASE + "/api/req-docs/export-docx?workspace=" + WS, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": await evaluate(`import("./js/core/api.js").then(m => m.csrfCookie())`) },
      body: JSON.stringify({ title: full.title, html: full.content })
    });
    assert(r && r.ok, "老文档导出接口成功");
    if(!r || !r.ok) return;
    const file = path.join(tmp, "old-doc.docx");
    fs.writeFileSync(file, Buffer.from(r.b64, "base64"));
    const media = unzipList(file).split("\n").map(l => (l.match(/word\/media\/([^\s]+)/) || [])[1]).filter(Boolean);
    assert(media.length >= 1 && media.some(m => /\.png$/i.test(m)), "老文档 docx 内嵌 png：" + JSON.stringify(media));
    assert((unzipEntry(file, "word/document.xml").match(/<w:drawing>/g) || []).length >= 1, "老文档 document.xml 有图片节点");
  });

  await section("[D] 导入 Word：四图回到正文，新建文档后转站内附件并正常显示", async () => {
    assert(!!exported, "有可回导的 docx");
    if(!exported) return;
    const b64 = exported.bytes.toString("base64");
    const imported = await evaluate(`(async () => {
      const bin = atob(${JSON.stringify(b64)});
      const arr = new Uint8Array(bin.length);
      for(let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const fd = new FormData();
      fd.append("file", new File([arr], "roundtrip.docx",
        { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
      const { API, csrfCookie } = await import("./js/core/api.js");
      const res = await fetch(API.url("/api/req-docs/import-word?workspace=" + ${JSON.stringify(WS)}), {
        method: "POST", credentials: "same-origin", headers: { "X-XSRF-TOKEN": csrfCookie() }, body: fd });
      return await res.json();
    })()`);
    assert(!!imported && imported.code === 0, "导入接口成功：" + (imported && (imported.message || imported.code)));
    if(!imported || imported.code !== 0) return;
    const content = (imported.data && imported.data.content) || "";
    const dataImgs = (content.match(/data:image\//g) || []).length;
    console.log("  INFO 导入正文内嵌图 " + dataImgs + " 张；" + (imported.data.warnings || "无告警"));
    assert(dataImgs >= 4, "导入正文含四张内嵌图：" + dataImgs);
    for(const mime of ["png", "jpeg", "gif"]){
      assert(new RegExp("data:image/" + mime, "i").test(content), "导入含 " + mime + " 图片");
    }
    assert(!/data:image\/webp/i.test(content), "导入正文没有 webp（导出前已转 PNG）");
    assert(/<table/i.test(content) || content.length > 0, "导入正文有内容");
    const created = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-回导")},
        content: ${JSON.stringify(content)}, format: "html", docType: "other", status: "draft", visibility: "team" });
    })()`);
    assert(!!created && !!created.id, "用导入内容新建文档：" + (created && created.id));
    const saved = await readDoc(created.id);
    assert((String(saved.content).match(/data:image\//g) || []).length === 0, "新建时内嵌图已转附件");
    assert((String(saved.content).match(/\/api\/attachments\//g) || []).length >= 4, "新建文档正文引用四个站内附件");
    await openReader(created.id);
    await waitFor(`(() => { const imgs = document.querySelectorAll("#reqDocReaderBody img");
      return imgs.length >= 4 && Array.from(imgs).every(i => i.complete && i.naturalWidth > 0); })()`,
      "回导文档四图加载", 20000);
    const imgs = await evaluate(`(() => Array.from(document.querySelectorAll("#reqDocReaderBody img")).map(i => {
      const r = i.getBoundingClientRect();
      return { nw: i.naturalWidth, nh: i.naturalHeight, w: Math.round(r.width), h: Math.round(r.height) };
    }))()`);
    console.log("  INFO 回导阅读态：" + JSON.stringify(imgs.map(i => i.nw + "x" + i.nh + "→" + i.w + "x" + i.h)));
    IMG_SPECS.forEach((s, i) => {
      assert(!!imgs[i] && imgs[i].nw === s.w && imgs[i].nh === s.h,
        "回导 " + s.name + " 尺寸保持 " + s.w + "×" + s.h + "：" + (imgs[i] && (imgs[i].nw + "×" + imgs[i].nh)));
    });
  });

  await section("[E] 不同格式附件下载：pdf/zip/txt 字节与类型正确", async () => {
    const listed = await apiGet("/api/req-docs/" + encodeURIComponent(doc.id) + "/attachments");
    const rows = (listed && listed.items) || [];
    assert(rows.length >= 3, "附件列表 " + rows.length + " 个");
    const byName = {};
    rows.forEach(r => { byName[r.filename] = r; });
    const cases = [
      { name: "attach.pdf", type: /application\/pdf/, sig: "%PDF" },
      { name: "attach.zip", type: /application\/zip/, sig: "PK" },
      { name: "attach.txt", type: /text\/plain/, sig: "这是文本" }
    ];
    for(const c of cases){
      const row = byName[c.name];
      assert(!!row, "列表含 " + c.name);
      if(!row) continue;
      const r = await fetchBase64(BASE + "/api/attachments/" + encodeURIComponent(row.id) + "/download?workspace=" + WS,
        { credentials: "same-origin" });
      assert(r && r.ok, c.name + " 下载成功");
      if(!r || !r.ok) continue;
      assert(c.type.test(r.type || ""), c.name + " Content-Type：" + r.type);
      const head = r.b64 ? Buffer.from(r.b64, "base64").subarray(0, 16).toString("utf8") : "";
      if(c.name === "attach.zip"){
        assert(head.startsWith("PK"), "zip 文件头 PK：" + JSON.stringify(head.slice(0, 2)));
      }else{
        assert(head.indexOf(c.sig) >= 0, c.name + " 内容头匹配");
      }
    }
  });

  await section("[F] 导出 HTML（阅读页按钮）：正文保留四张站内图片地址", async () => {
    const before = new Set(fs.readdirSync(dlDir));
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-export]'); if(b) b.click(); return true; })()`);
    await waitFor(`Array.from(document.querySelectorAll(".toast .tmsg")).some(e => /已导出.*\\.html/.test(e.textContent || ""))`,
      "HTML 导出完成提示", 20000);
    let downloaded = null;
    for(let i = 0; i < 60 && !downloaded; i++){
      downloaded = fs.readdirSync(dlDir).find(f => !before.has(f) && /\.html$/.test(f)) || null;
      if(!downloaded) await sleep(150);
    }
    assert(!!downloaded, "下载到 .html 文件：" + downloaded);
    if(!downloaded) return;
    const html = fs.readFileSync(path.join(dlDir, downloaded), "utf8");
    assert((html.match(/<img\b/gi) || []).length >= 4, "导出的 HTML 含四张图");
    assert((html.match(/\/api\/attachments\//g) || []).length >= 4, "HTML 里图片指向站内附件");
  });

  const errs = cdp.errors.filter(e => !/favicon|ResizeObserver/.test(e));
  if(errs.length){ failed++; console.log("\n页面错误：" + errs.slice(0, 5).join(" | ")); }
  const netErrs = cdp.netErrors.filter(e => !/favicon/.test(e));
  if(netErrs.length){ failed++; console.log("\n网络错误：" + netErrs.slice(0, 5).join(" | ")); }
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
    console.log("KEEP=1，样本与下载文件保留在 " + tmp);
  }
}
process.exit(failed ? 1 : 0);
