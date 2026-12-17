/* 新阅读正文附件端到端验证：
 * A 顶部工具条出现可见的「上传附件到正文」入口；
 * B 选择非图片附件后，按光标位置插入「附件：文件名」链接；
 * C 链接指向文档附件下载地址，下载内容与上传一致；
 * D 自动保存后正文存的是站内相对地址，重新打开仍可读；
 * E 文末附件区同步出现该附件；
 * G 多类型上传/下载头信息、类型与大小限额、跨空间与未登录拦截；
 * H 一次选择多个文件；
 * I 从剪贴板直接粘贴文件。
 * 数据：E2Ews01 + e2eowner，文档 ID 固定、按 ID 清理。
 * 运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const DOC = "E2EdocAttach1";
const TITLE = "E2E正文附件";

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
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 超时：" + method)), 30000);
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); },
                            reject: e => { clearTimeout(timer); reject(e); } });
    });
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9720 + Math.floor(Math.random() * 120)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-body-attachment-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
const countOcc = (text, sub) => String(text || "").split(sub).length - 1;
let call, evaluate, waitFor;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-doc-body-attachment-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM attachment WHERE workspace_id='${WS}' AND target_id='${DOC}'`);
  sql(`DELETE FROM requirement_doc WHERE id='${DOC}'`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id='${DOC}'`);
}
function seedFixtures(){
  const md = `# ${TITLE}\\n\\n第一段文字：光标放在这里插入附件。\\n\\n第二段文字：附件链接应落在上一段末尾。\\n`;
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, category_id, parent_id, title, doc_type, content, format,
         content_brief, status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', NULL, NULL, NULL, '${TITLE}', 'technical',
         '${md}', 'markdown', '${TITLE}', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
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
  try{ await cdp.send("Page.bringToFront", {}, sessionId); }catch(e){}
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
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(LOGIN_USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 15000);
    await evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && !!rt.currentUser)`, "切换空间", 20000);
      await evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
      await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
    }
  };
  const openReader = async () => {
    await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]');
      if(!b) return false; b.click(); return true; })()`);
    await sleep(300);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC)}, -1)); true`);
    await waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      return !!el && el.textContent.indexOf("第一段文字") >= 0 && el.getBoundingClientRect().width > 0; })()`, "正文渲染", 25000);
    await waitFor(`(() => { const b = document.getElementById("reqDocReaderBody");
      return !!(b && (b.classList.contains("rrd-live") || b.classList.contains("rrd-vditor-edit"))); })()`, "正文可编辑", 25000);
    await sleep(400);
  };
  const attachButtonExpr = `(() => {
    /* 阅读工具条在页面级 #rrdBar 里（mountRrdChrome 会把 .rrd-acts 搬过去） */
    const b = document.querySelector('#rrdBar .rrd-acts [data-rrd-attach-body], #reqDocReader .rrd-acts [data-rrd-attach-body]');
    if(!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2,
      visible: r.width > 0 && r.height > 0,
      label: b.getAttribute("aria-label") || b.getAttribute("data-tip") || "" };
  })()`;
  const clickAttachButton = async () => {
    const b = await evaluate(attachButtonExpr);
    if(!b || !b.visible) throw new Error("附件入口不可见");
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: b.x, y: b.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: b.x, y: b.y, button: "left", buttons: 0, clickCount: 1 });
    return b;
  };
  const apiDoc = () => evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/req-docs/${DOC}"))`);

  console.log("新阅读正文附件端到端验证\n  地址：" + BASE);
  await login();
  await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
  await sleep(500);
  await openReader();

  console.log("\n[A] 顶部可见入口与光标位置");
  const tbBtn = await waitFor(attachButtonExpr, "正文附件入口", 8000);
  assert(tbBtn.visible, "顶部工具条出现可见的「上传附件到正文」入口");
  assert(/附件/.test(tbBtn.label), "入口文案说明用途（" + tbBtn.label + "）");
  const caretOk = await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const p = el ? el.querySelector("p") : null;
    if(!p) return null;
    const r = document.createRange();
    r.selectNodeContents(p);
    const rect = r.getBoundingClientRect();
    return { x: Math.min(rect.right - 2, rect.left + rect.width - 2), y: rect.top + rect.height / 2 };
  })()`);
  assert(!!caretOk, "定位第一段文字末尾");
  /* 真实鼠标点进去：只改 Selection 不点画布，Vditor 记录的光标可能还停在别处 */
  await call("Input.dispatchMouseEvent", { type: "mousePressed", x: caretOk.x, y: caretOk.y, button: "left", buttons: 1, clickCount: 1 });
  await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: caretOk.x, y: caretOk.y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(200);
  const caretText = await evaluate(`(() => {
    const s = window.getSelection();
    if(!s || !s.rangeCount) return "";
    let n = s.anchorNode;
    if(n && n.nodeType === 3) n = n.parentElement;
    const p = n && n.closest ? n.closest("p") : null;
    return p ? (p.textContent || "").slice(0, 6) : "";
  })()`);
  assert(caretText.indexOf("第一段文字") === 0, "光标落在第一段（" + caretText + "）");

  console.log("\n[B] 非图片附件上传并插入正文");
  await clickAttachButton();
  await sleep(200);
  const picked = await evaluate(`(() => {
    const input = document.querySelector("input.rrd-attach-file");
    if(!input) return "no-input";
    const text = "e2e attachment payload 2026-12-13";
    const bytes = new TextEncoder().encode(text);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "e2e正文附件.zip", { type: "application/zip" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return "ok";
  })()`);
  assert(picked === "ok", "选中非图片附件（" + picked + "）");
  const link = await waitFor(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    if(!el) return null;
    const a = el.querySelector('a[href*="/api/attachments/"]');
    if(!a) return null;
    const p = a.closest("p");
    const prev = p && p.previousElementSibling;
    return { text: a.textContent || "", href: a.getAttribute("href") || "", blockText: p ? (p.textContent || "") : "",
      prevText: prev ? (prev.textContent || "").slice(0, 6) : "" };
  })()`, "正文附件链接", 20000);
  assert(link.text.indexOf("附件：e2e正文附件.zip") >= 0, "链接文案是附件文件名（" + link.text + "）");
  assert(/\/api\/attachments\/[^/]+\/download/.test(link.href), "链接指向附件下载地址（" + link.href + "）");
  assert(link.blockText.indexOf("第二段文字") < 0, "附件单独成段，不粘住下一段（" + link.blockText + "）");
  assert(link.prevText.indexOf("第一段文字") === 0, "附件插在光标所在段落之后（前一段：" + link.prevText + "）");
  await shot("inserted");

  console.log("\n[C] 下载内容与上传一致");
  const downloaded = await evaluate(`(async () => {
    const res = await fetch(${JSON.stringify(link.href)}, { credentials: "same-origin" });
    return { status: res.status, disposition: res.headers.get("Content-Disposition") || "", text: await res.text() };
  })()`);
  assert(downloaded.status === 200, "下载返回 200");
  assert(downloaded.text.indexOf("e2e attachment payload") >= 0, "下载内容与上传一致");

  console.log("\n[D] 自动保存后仍是站内相对地址");
  const saved = await waitFor(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/req-docs/${DOC}");
    const c = d && d.content || "";
    return c.indexOf("[附件：e2e正文附件.zip](/api/attachments/") >= 0 ? c : "";
  })()`, "正文自动保存附件链接", 25000);
  assert(saved.indexOf("/hourglass/api/attachments/") === -1, "保存的是站内相对地址，不含部署前缀");
  assert(saved.indexOf("\n\n[附件：e2e正文附件.zip](/api/attachments/") >= 0, "Markdown 里附件独立成段");
  const state = await evaluate(`(document.getElementById("rrdInlineState") || {}).textContent || ""`);
  assert(/已保存/.test(state), "保存状态回到已保存（" + state + "）");
  await shot("saved");

  console.log("\n[E] 文末附件区同步出现");
  await evaluate(`(() => { const el = document.getElementById("rrdRel"); if(el) el.scrollIntoView({ block: "end" }); return true; })()`);
  const chip = await waitFor(`(() => {
    const box = document.getElementById("rrdRelAtts");
    const chip = box ? box.querySelector(".att-chip") : null;
    return chip ? { text: chip.textContent || "", download: !!chip.querySelector("[data-att-download]") } : null;
  })()`, "文末附件 chip", 12000);
  assert(chip.text.indexOf("e2e正文附件.zip") >= 0, "文末附件区列出新附件");
  assert(chip.download, "附件带下载按钮");
  await shot("relation");

  console.log("\n[F] 重新打开仍可看到并下载");
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(DOC) + "&view=read" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "重进阅读页", 20000);
  await waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    return !!el && !!el.querySelector('a[href*="/api/attachments/"]'); })()`, "重开后附件链接", 25000);
  const reopened = await evaluate(`(() => {
    const a = document.querySelector('#reqDocReaderBody .rrd-vditor .vditor-reset a[href*="/api/attachments/"]');
    return a ? { text: a.textContent || "", href: a.getAttribute("href") || "" } : null;
  })()`);
  assert(reopened && reopened.text.indexOf("附件：") >= 0, "重新打开后附件链接仍在正文");
  await shot("reopened");

  console.log("\n[G] 多类型上传 / 下载头信息 / 限额与越界");
  const zipId = (() => { const m = /\/api\/attachments\/([^/]+)\/download/.exec(link.href); return m ? m[1] : ""; })();
  const zipText = "e2e attachment payload 2026-12-13";
  const cases = [
    { name: "e2e测试.pdf", type: "application/pdf", text: "%PDF-1.4\ne2e pdf payload\n" },
    { name: "e2e 说明.txt", type: "text/plain", text: "纯文本 e2e 2026-12-13\n第二行\n" },
    { name: "e2e页面.html", type: "text/html", text: "<!doctype html><meta charset=utf-8><script>window.__e2e=1</script>e2e html payload" }
  ];
  const apiCheck = await evaluate(`(async () => {
    const { API, csrfCookie } = await import("./js/core/api.js");
    const cases = ${JSON.stringify(cases.map(c => ({ name: c.name, type: c.type, text: c.text })))};
    const enc = new TextEncoder();
    const up = async (name, body, type) => {
      const fd = new FormData();
      fd.append("file", new File([body], name, type ? { type } : undefined));
      const res = await fetch(API.url("/api/req-docs/${DOC}/attachments?workspace=${WS}"), {
        method: "POST", credentials: "same-origin",
        headers: { "X-XSRF-TOKEN": csrfCookie() }, body: fd
      });
      let json = null; try { json = await res.json(); } catch (e) { /* 非 JSON 错误页 */ }
      return { status: res.status, code: json ? json.code : null,
        message: (json && json.message) || "", data: (json && json.data) || null };
    };
    const dl = async (url, init) => {
      const res = await fetch(url, Object.assign({ credentials: "same-origin" }, init || {}));
      const buf = await res.arrayBuffer();
      return { status: res.status, finalUrl: res.url, redirected: res.redirected,
        type: res.headers.get("content-type") || "",
        disp: res.headers.get("content-disposition") || "",
        nosniff: res.headers.get("x-content-type-options") || "",
        csp: res.headers.get("content-security-policy") || "",
        bytes: buf.byteLength, text: new TextDecoder().decode(buf) };
    };
    const out = { uploads: [], downloads: {} };
    for (const c of cases) {
      const u = await up(c.name, c.text, c.type);
      out.uploads.push({ name: c.name, status: u.status, code: u.code, message: u.message,
        id: u.data && u.data.id, filename: u.data && u.data.filename, size: u.data && u.data.size,
        expectBytes: enc.encode(c.text).length });
      if (u.data && u.data.id) {
        out.downloads[c.name] = await dl(API.url("/api/attachments/" + encodeURIComponent(u.data.id) + "/download"));
      }
    }
    out.zip = await dl(${JSON.stringify(link.href)});
    out.list = await API.get("/api/req-docs/${DOC}/attachments", { limit: 100 });
    out.badExt = await up("e2e脚本.exe", "MZ e2e", "application/octet-stream");
    out.tooBig = await up("e2e超大.zip", new Uint8Array(50 * 1024 * 1024 + 2), "application/zip");
    out.crossWs = await dl(API.url("/api/attachments/" + ${JSON.stringify(zipId)} + "/download?workspace=NoSuchWs"));
    out.anon = await dl(API.url("/api/attachments/" + ${JSON.stringify(zipId)} + "/download"), { credentials: "omit", cache: "no-store" });
    return out;
  })()`);

  const upRows = apiCheck.uploads || [];
  assert(cases.every((c, i) => upRows[i] && upRows[i].status === 200 && upRows[i].code === 0), "PDF / TXT / HTML 三个类型上传成功");
  cases.forEach((c, i) => {
    const row = upRows[i] || {}, got = (apiCheck.downloads || {})[c.name];
    assert(row.filename === c.name, "上传后文件名原样保留（" + row.filename + "）");
    assert(row.size === row.expectBytes, "上传记录大小正确（" + row.size + "B）");
    assert(got && got.status === 200 && got.text === c.text && got.bytes === row.expectBytes,
      c.name + " 下载内容与上传逐字节一致");
    assert(got && got.nosniff === "nosniff", c.name + " 下载带 nosniff");
    const wantType = c.type === "text/plain" ? "text/plain" : c.type;
    assert(got && got.type.indexOf(wantType) === 0, c.name + " 的 Content-Type 按扩展名返回（" + (got && got.type) + "）");
    assert(got && got.disp.indexOf("filename*=UTF-8''") >= 0
      && got.disp.indexOf(encodeURIComponent(c.name)) >= 0, c.name + " 下载头里的文件名为 UTF-8 原文");
  });
  const htmlDl = (apiCheck.downloads || {})["e2e页面.html"] || {};
  assert(htmlDl.disp.indexOf("attachment") === 0, "HTML 附件强制下载（" + htmlDl.disp + "）");
  assert(htmlDl.csp === "sandbox", "HTML 附件带 CSP sandbox");
  assert(!apiCheck.zip || apiCheck.zip.status === 200, "正文链接下载 zip 返回 200");
  assert(apiCheck.zip && apiCheck.zip.text === zipText, "正文链接下载的 zip 内容一致");
  assert(apiCheck.zip && apiCheck.zip.type.indexOf("application/zip") === 0, "zip 的 Content-Type 正确（" + apiCheck.zip.type + "）");
  const listRows = (apiCheck.list && apiCheck.list.items) || [];
  const names = listRows.map(r => r.filename);
  assert(listRows.length === 4, "文档附件列表返回全部 4 个文件（实际 " + listRows.length + "）");
  assert(cases.every(c => names.indexOf(c.name) >= 0) && names.indexOf("e2e正文附件.zip") >= 0, "列表包含各类附件");
  assert(apiCheck.badExt && apiCheck.badExt.code !== 0 && /不支持的文件类型/.test(apiCheck.badExt.message),
    "不支持的类型被拒（" + (apiCheck.badExt && apiCheck.badExt.message) + "）");
  assert(apiCheck.tooBig && apiCheck.tooBig.code !== 0 && /不能超过/.test(apiCheck.tooBig.message),
    "超过 50MB 被拒（" + (apiCheck.tooBig && apiCheck.tooBig.message) + "）");
  assert(apiCheck.crossWs && apiCheck.crossWs.status >= 400, "换一个空间拿不到附件（HTTP " + (apiCheck.crossWs && apiCheck.crossWs.status) + "）");
  assert(apiCheck.anon && (apiCheck.anon.status === 401 || apiCheck.anon.redirected),
    "未登录下载被拦截（HTTP " + (apiCheck.anon && apiCheck.anon.status) + (apiCheck.anon && apiCheck.anon.redirected ? " 重定向" : "") + "）");
  assert(apiCheck.anon && apiCheck.anon.text.indexOf(zipText) < 0, "未登录响应不包含附件内容");

  console.log("\n[H] 一次选择多个文件");
  const before = await evaluate(`Array.from(document.querySelectorAll('#reqDocReaderBody .rrd-vditor .vditor-reset a[href*="/api/attachments/"]'), a => a.getAttribute("href"))`);
  const multiPayload = { a: "e2e multi zip 2026-12-13", b: "e2e multi text 2026-12-13" };
  /* 先点顶部可见入口，让会话记住当前文档与落点 */
  await clickAttachButton();
  await sleep(200);
  const pickedMulti = await evaluate(`(() => {
    const input = document.querySelector("input.rrd-attach-file");
    if(!input) return "no-input";
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(multiPayload.a)}], "e2e多选一.zip", { type: "application/zip" }));
    dt.items.add(new File([${JSON.stringify(multiPayload.b)}], "e2e多选二.txt", { type: "text/plain" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return "ok";
  })()`);
  assert(pickedMulti === "ok", "选择两个附件（" + pickedMulti + "）");
  const multi = await waitFor(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const old = ${JSON.stringify(before)};
    const links = el ? Array.from(el.querySelectorAll('a[href*="/api/attachments/"]')) : [];
    const fresh = links.filter(a => old.indexOf(a.getAttribute("href")) < 0);
    if(fresh.length < 2) return null;
    return fresh.slice(0, 2).map(a => {
      const p = a.closest("p");
      return { text: a.textContent || "", href: a.getAttribute("href") || "",
        blockText: p ? (p.textContent || "") : "" };
    });
  })()`, "两个附件链接", 25000);
  assert(multi[0].text.indexOf("e2e多选一.zip") >= 0 && multi[1].text.indexOf("e2e多选二.txt") >= 0,
    "两个附件都插入了正文（" + multi.map(m => m.text).join(" / ") + "）");
  await sleep(400);
  const multiFresh = await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const old = ${JSON.stringify(before)};
    return el ? Array.from(el.querySelectorAll('a[href*="/api/attachments/"]'))
      .filter(a => old.indexOf(a.getAttribute("href")) < 0).length : 0;
  })()`);
  assert(multiFresh === 2, "多选只插入两个链接，没有重复（实际 " + multiFresh + "）");
  assert(multi.every((m, i) => m.blockText.indexOf(m.text) >= 0
    && m.blockText.indexOf(i === 0 ? "e2e多选二" : "e2e多选一") < 0), "两个附件各占一段");
  const multiDl = await evaluate(`(async () => {
    const out = [];
    for(const href of ${JSON.stringify([multi[0].href, multi[1].href])}){
      const res = await fetch(href, { credentials: "same-origin" });
      out.push({ status: res.status, text: await res.text() });
    }
    return out;
  })()`);
  assert(multiDl[0].status === 200 && multiDl[0].text === multiPayload.a, "多选第 1 个下载内容正确");
  assert(multiDl[1].status === 200 && multiDl[1].text === multiPayload.b, "多选第 2 个下载内容正确");
  const multiSaved = await waitFor(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/req-docs/${DOC}");
    const c = d && d.content || "";
    return c.indexOf("e2e多选一.zip") >= 0 && c.indexOf("e2e多选二.txt") >= 0 ? c : "";
  })()`, "多附件正文自动保存", 25000);
  assert(multiSaved.indexOf("\n\n[附件：e2e多选一.zip](/api/attachments/") >= 0, "多附件在 Markdown 里各占一段");
  assert(countOcc(multiSaved, "附件：e2e多选一.zip") === 1 && countOcc(multiSaved, "附件：e2e多选二.txt") === 1,
    "多附件在 Markdown 里各只有一份");
  await shot("multi");

  console.log("\n[I] 从剪贴板直接粘贴文件");
  const beforePaste = await evaluate(`Array.from(document.querySelectorAll('#reqDocReaderBody .rrd-vditor .vditor-reset a[href*="/api/attachments/"]'), a => a.getAttribute("href"))`);
  const beforeImgs = await evaluate(`document.querySelectorAll('#reqDocReaderBody .rrd-vditor .vditor-reset img[src*="/api/attachments/"]').length`);
  const pngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
  const pastePayload = { zip: "e2e paste zip 2026-12-13", pdf: "e2e paste pdf 2026-12-13" };
  await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const p = el.querySelectorAll("p")[1] || el.querySelector("p");
    if(p) p.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(p); r.collapse(false);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    return true;
  })()`);
  await sleep(150);
  const pasted = await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const dt = new DataTransfer();
    dt.items.add(new File(["${pastePayload.zip}"], "e2e粘贴一.zip", { type: "application/zip" }));
    dt.items.add(new File(["${pastePayload.pdf}"], "e2e粘贴二.pdf", { type: "application/pdf" }));
    const bin = Uint8Array.from(atob(${JSON.stringify(pngB64)}), c => c.charCodeAt(0));
    dt.items.add(new File([bin], "e2e粘贴图.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
    return true;
  })()`);
  assert(pasted, "派发文件粘贴事件");
  const pasteLinks = await waitFor(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const old = ${JSON.stringify(beforePaste)};
    const fresh = el ? Array.from(el.querySelectorAll('a[href*="/api/attachments/"]'))
      .filter(a => old.indexOf(a.getAttribute("href")) < 0) : [];
    if(fresh.length < 2) return null;
    return fresh.map(a => {
      const p = a.closest("p");
      return { text: a.textContent || "", href: a.getAttribute("href") || "", blockText: p ? (p.textContent || "") : "" };
    });
  })()`, "粘贴后的附件链接", 25000);
  assert(pasteLinks.some(l => l.text.indexOf("e2e粘贴一.zip") >= 0) && pasteLinks.some(l => l.text.indexOf("e2e粘贴二.pdf") >= 0),
    "粘贴的 zip / pdf 变成正文附件链接（" + pasteLinks.map(l => l.text).join(" / ") + "）");
  await sleep(400);
  const pasteFresh = await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const old = ${JSON.stringify(beforePaste)};
    return el ? Array.from(el.querySelectorAll('a[href*="/api/attachments/"]'))
      .filter(a => old.indexOf(a.getAttribute("href")) < 0).length : 0;
  })()`);
  assert(pasteFresh === 2, "粘贴只插入两个链接，没有重复（实际 " + pasteFresh + "）");
  assert(pasteLinks.every((l, i) => l.blockText.indexOf(l.text) >= 0
    && l.blockText.indexOf(i === 0 ? "e2e粘贴二" : "e2e粘贴一") < 0), "粘贴的附件各占一段");
  const pasteImgs = await evaluate(`document.querySelectorAll('#reqDocReaderBody .rrd-vditor .vditor-reset img[src*="/api/attachments/"]').length`);
  assert(pasteImgs === beforeImgs + 1, "粘贴的图片仍内联插入（" + beforeImgs + " → " + pasteImgs + "）");
  const pasteDl = await evaluate(`(async () => {
    const out = [];
    for(const href of ${JSON.stringify(pasteLinks.map(l => l.href))}){
      const res = await fetch(href, { credentials: "same-origin" });
      out.push({ text: await res.text() });
    }
    return out;
  })()`);
  assert(pasteDl.some(r => r.text === pastePayload.zip) && pasteDl.some(r => r.text === pastePayload.pdf),
    "粘贴附件下载内容与文件一致");
  const pasteSaved = await waitFor(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/req-docs/${DOC}");
    const c = d && d.content || "";
    return c.indexOf("[附件：e2e粘贴一.zip](/api/attachments/") >= 0
      && c.indexOf("![e2e粘贴图.png](/api/attachments/") >= 0 ? c : "";
  })()`, "粘贴内容自动保存", 25000);
  assert(pasteSaved.indexOf("\n\n[附件：e2e粘贴二.pdf](/api/attachments/") >= 0, "粘贴附件在 Markdown 里独立成段");
  assert(countOcc(pasteSaved, "附件：e2e粘贴一.zip") === 1 && countOcc(pasteSaved, "附件：e2e粘贴二.pdf") === 1,
    "粘贴附件在 Markdown 里各只有一份");
  assert(countOcc(pasteSaved, "![e2e粘贴图.png]") === 1, "粘贴图片只插入一次");
  /* 不支持的类型：粘贴不产生链接，也不新增附件 */
  const badHrefs = await evaluate(`Array.from(document.querySelectorAll('#reqDocReaderBody .rrd-vditor .vditor-reset a[href*="/api/attachments/"]'), a => a.getAttribute("href"))`);
  await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const dt = new DataTransfer();
    dt.items.add(new File(["MZ"], "e2e粘贴脚本.exe", { type: "application/octet-stream" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
    return true;
  })()`);
  await sleep(1200);
  const afterBad = await evaluate(`document.querySelectorAll('#reqDocReaderBody .rrd-vditor .vditor-reset a[href*="/api/attachments/"]').length`);
  assert(afterBad === badHrefs.length, "粘贴不支持的类型不会插入链接");
  await shot("paste");

  if(cdp.errors.length){
    failed++;
    console.log("  FAIL 控制台错误：" + cdp.errors.join(" | "));
  }
}catch(e){
  failed++;
  console.log("  ERROR " + e.message);
  if(typeof call === "function"){
    try{
      const s = await call("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync("/tmp/hg-doc-body-attachment-error.png", Buffer.from(s.data, "base64"));
      console.log("  SHOT /tmp/hg-doc-body-attachment-error.png");
    }catch(err){ /* 页面可能已关 */ }
  }
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){}
  process.exit(failed ? 1 : 0);
}
