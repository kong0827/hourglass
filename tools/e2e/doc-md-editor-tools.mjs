/* 新阅读（Markdown / Vditor）编辑能力端到端验证
   覆盖：
     A 工具条补上「字号 / 文字颜色」，位置在加粗/斜体/删除线之后；
     B 选中文字改字号 → Markdown 落成 <span style="font-size:20pt">，样式芯片不显示；
     C 改文字颜色 → Markdown 落成 color:#D92D20，工具条上的字号数字与颜色条跟着变；
     D 选区浮条也有字号 / 颜色入口（Markdown 面）；
     E 回车新起空段落 → 左侧段落条「+」立刻出现（不用先打字）；
     F 图片拖拽调整大小 → 保存后正文是 <img … width="N">；
     G 预热实例切回只读时销毁图片把手，再编辑时重新绑定；
     H 阅读态查找替换也保留图片宽度与站内相对地址。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2EMarkdown工具，按前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2EMarkdown工具";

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
    /* 命令卡住就报错，别让整套用例无声挂死 */
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 超时：" + method)), 30000);
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); },
                            reject: e => { clearTimeout(timer); reject(e); } });
    });
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9520 + Math.floor(Math.random() * 200)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-md-editor-tools-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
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
  const out = "/tmp/hg-md-editor-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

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
  sql(`DELETE FROM requirement_doc WHERE id IN (${inList})`);
};

let docId = null;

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
  /* 后台标签的 requestAnimationFrame 不跑，阅读器的「首帧后再渲染」会一直等下去 */
  try{ await cdp.send("Page.bringToFront", {}, sessionId); }catch(e){}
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
  const section = async (name, fn) => {
    console.log("\n" + name);
    try{ await fn(); }catch(e){
      failed++;
      console.log("  ERROR " + name + "：" + e.message);
    }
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间", 20000);
    }
  };
  const openReader = async id => {
    /* 新阅读（Vditor）是「文档」页的一个页签，默认停在老的「阅读」页签，先切过去 */
    await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]');
      if(!b) return false; b.click(); return true; })()`);
    await sleep(400);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    try{
      await waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
        return !!el && el.textContent.indexOf("第一段") >= 0; })()`, "正文渲染", 25000);
    }catch(e){
      const d = await evaluate(`(async () => {
        const box = document.getElementById("reqDocReader");
        const body = document.getElementById("reqDocReaderBody");
        const tabs = Array.prototype.map.call(document.querySelectorAll("#reqDocListPage [data-rdmode]"),
          b => b.dataset.rdmode + (b.getAttribute("aria-selected") === "true" ? "*" : ""));
        let api = "n/a";
        try{
          const { API } = await import("./js/core/api.js");
          const r = await Promise.race([ API.get("/api/req-docs/" + ${JSON.stringify(id)}),
            new Promise(res => setTimeout(() => res("超时"), 5000)) ]);
          api = typeof r === "string" ? r : (r && r.id ? "ok " + r.id + " fmt=" + r.format : JSON.stringify(r).slice(0, 200));
        }catch(e){ api = "ERR:" + e.message; }
        return { href: location.href, tabs: tabs, api: api,
          box: box ? box.innerHTML.slice(0, 300) : "(无)",
          bodyHtml: body ? body.innerHTML.slice(0, 300) : "(无元素)",
          bodyClass: body ? body.className : "" };
      })()`);
      console.log("  诊断：" + JSON.stringify(d));
      throw e;
    }
    await sleep(600);
  };
  const enterInline = async () => {
    const ok = await evaluate(`(() => { const b = document.querySelector("[data-rrd-edit-inline]"); if(!b) return false; b.click(); return true; })()`);
    if(!ok) throw new Error("找不到「编辑」按钮");
    await waitFor(`document.getElementById("reqDocReaderBody").classList.contains("rrd-vditor-edit")`, "进入就地编辑", 20000);
    await waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      return !!el && el.getAttribute("contenteditable") !== "false"; })()`, "正文可编辑", 25000);
    await sleep(500);
  };
  /* 选中第 n 个正文段落的内容 */
  const selectPara = async (idx = 0) => evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const ps = Array.prototype.slice.call(el.querySelectorAll("p"));
    const p = ps[${idx}];
    if(!p) return false;
    const r = document.createRange();
    r.selectNodeContents(p);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    el.focus({ preventScroll: true });
    const b = p.getBoundingClientRect();
    /* 合成一次 mouseup：选区浮条靠它触发 */
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: b.left + 20, clientY: b.top + 8, button: 0 }));
    return true;
  })()`);
  const editorMarkdown = () => evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    return el ? el.textContent : null;
  })()`);
  const pressKey = async (key, code, vk, text) => {
    await call("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };

  console.log("新阅读（Markdown / Vditor）编辑能力端到端验证\n  地址：" + BASE);
  await login();

  /* 造文档：两段正文 + 一张真图片 */
  const doc = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.post("/api/req-docs", { title: ${JSON.stringify(T_PREFIX + "-文档")},
      content: "# 标题\\n\\n第一段文字\\n\\n第二段文字\\n", format: "markdown",
      docType: "other", status: "draft", visibility: "team" });
  })()`);
  docId = doc.id;
  console.log("  文档已建：" + docId + " / " + (doc.title || ""));
  const imgUrl = await evaluate(`(async () => {
    const { API, csrfCookie } = await import("./js/core/api.js");
    const bin = atob("iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAMElEQVR4nO3NQQkAAAgEsGthOVtbyBKCn8H+S/W8iFgsFovFYrFYLBaLxWKxWHxnAaJs9epSlt/cAAAAAElFTkSuQmCC");
    const arr = new Uint8Array(bin.length);
    for(let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const fd = new FormData();
    fd.append("file", new File([arr], "e2e-md.png", { type: "image/png" }));
    const res = await fetch(API.url("/api/req-docs/" + ${JSON.stringify(docId)} + "/content-images"
      + (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : "")),
      { method: "POST", credentials: "same-origin",
        headers: { "X-XSRF-TOKEN": csrfCookie(), "X-Client-Id": window.DS_CLIENT_ID || "" }, body: fd });
    const j = await res.json();
    return j && j.data && j.data.url ? j.data.url : null;
  })()`);
  if(!imgUrl) throw new Error("正文图片上传失败");
  await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    await API.put("/api/req-docs/" + ${JSON.stringify(docId)}, {
      title: ${JSON.stringify(T_PREFIX + "-文档")},
      content: "# 标题\\n\\n第一段文字\\n\\n第二段文字\\n\\n![图](" + ${JSON.stringify(imgUrl)} + ")\\n",
      format: "markdown", docType: "other", status: "draft", visibility: "team"
    });
    return true;
  })()`);
  await sleep(500);
  /* 文档是刚建的，列表里还没有：阅读器会当成「已删除」而不渲染，先把列表拉回来 */
  await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
  await sleep(600);

  await section("[A] 工具条补上「字号 / 文字颜色」", async () => {
    await openReader(docId);
    await enterInline();
    const tb = await evaluate(`(() => {
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      if(!tb) return null;
      const size = tb.querySelector('[data-hg-tool="hg-size"]');
      const color = tb.querySelector('[data-hg-tool="hg-color"]');
      const order = Array.prototype.map.call(tb.children, c => {
        const hg = c.getAttribute("data-hg-tool");
        if(hg) return hg;
        const inner = c.querySelector("[data-type]");
        return inner ? inner.getAttribute("data-type") : (c.getAttribute("data-type") || "");
      });
      return { size: !!size, color: !!color, order: order,
        sizeText: size ? (size.querySelector(".hg-size-text") || {}).textContent : null,
        sizeAfterStrike: order.indexOf("hg-size") === order.indexOf("strike") + 1,
        colorAfterSize: order.indexOf("hg-color") === order.indexOf("hg-size") + 1,
        colorGlyph: !!tb.querySelector('[data-hg-tool="hg-color"] .hg-color-glyph') };
    })()`);
    assert(!!tb, "Vditor 工具条在位");
    assert(tb.size && tb.color, "工具条有「字号」与「文字颜色」：" + JSON.stringify(tb.order));
    assert(tb.sizeAfterStrike, "字号紧跟在删除线之后");
    assert(tb.colorAfterSize && tb.colorGlyph, "颜色紧跟在字号之后，且是 A 字形");
    assert(tb.sizeText === "字号", "字号按钮初始显示「字号」：" + tb.sizeText);
    await shot("A-toolbar");
  });

  await section("[B] 选中文字改字号：落成 <span style=\"font-size:20pt\">", async () => {
    await selectPara(0);
    await sleep(200);
    const before = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      return el ? el.innerHTML : "";
    })()`);
    assert(!/font-size/.test(before), "初始正文没有字号标记");
    await evaluate(`(() => { const b = document.querySelector('#reqDocReaderBody [data-hg-tool="hg-size"] button');
      if(!b) return false; b.click(); return true; })()`);
    const pop = await waitFor(`(() => { const el = document.querySelector(".rde-toolpop");
      if(!el || el.hidden) return null;
      return { kind: el.className, items: Array.prototype.map.call(el.querySelectorAll("[data-hg-kind]"),
        b => b.getAttribute("data-hg-kind") + ":" + b.getAttribute("data-hg-val")) };
    })()`, "字号二级菜单打开", 6000);
    assert(pop.items.indexOf("size:20") >= 0, "字号菜单有 20 档：" + JSON.stringify(pop.items));
    assert(pop.items.indexOf("size:") >= 0, "字号菜单有「默认」档");
    await shot("B-sizepop");
    await evaluate(`(() => { const b = document.querySelector('.rde-toolpop [data-hg-val="20"]'); if(!b) return false; b.click(); return true; })()`);
    await sleep(500);
    const after = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const chip = el.querySelector('code[data-type="html-inline"]');
      const span = el.querySelector('span[data-hg-style]');
      return { html: el.innerHTML, text: el.textContent, visible: el.innerText,
        chipHidden: chip ? getComputedStyle(chip).display === "none" : null,
        chipVisible: chip ? chip.getBoundingClientRect().height > 0 : null,
        spanStyle: span ? span.getAttribute("style") : null,
        spanText: span ? span.textContent : null };
    })()`);
    assert(/font-size:20pt/.test(after.html), "正文出现 font-size:20pt：" + after.html.slice(0, 220));
    assert(after.spanText === "第一段文字", "只有选中的一段带样式：" + after.spanText);
    assert(after.chipHidden === true && after.chipVisible === false, "样式芯片不在画面上（display:none）");
    assert(after.visible.indexOf("font-size") < 0 && after.visible.indexOf("<span") < 0,
      "芯片源码不出现在可见文字里：" + after.visible);
  });

  await section("[C] 改文字颜色：工具条颜色条与字号数字跟着变", async () => {
    await evaluate(`(() => { const b = document.querySelector('#reqDocReaderBody [data-hg-tool="hg-color"] button');
      if(!b) return false; b.click(); return true; })()`);
    const pop = await waitFor(`(() => { const el = document.querySelector(".rde-toolpop");
      if(!el || el.hidden) return null;
      return { items: Array.prototype.map.call(el.querySelectorAll("[data-hg-kind]"),
        b => b.getAttribute("data-hg-kind") + ":" + b.getAttribute("data-hg-val")) };
    })()`, "颜色二级菜单打开", 6000);
    assert(pop.items.indexOf("color:#D92D20") >= 0, "颜色菜单有红色档");
    await shot("C-colorpop");
    await evaluate(`(() => { const b = document.querySelector('.rde-toolpop [data-hg-val="#D92D20"]'); if(!b) return false; b.click(); return true; })()`);
    await sleep(500);
    const after = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const span = el.querySelector('span[data-hg-style]');
      const sizeText = document.querySelector('#reqDocReaderBody [data-hg-tool="hg-size"] .hg-size-text');
      const glyph = document.querySelector('#reqDocReaderBody [data-hg-tool="hg-color"] .hg-color-glyph');
      return { html: el.innerHTML, spanStyle: span ? span.getAttribute("style") : null,
        sizeText: sizeText ? sizeText.textContent : null,
        colorVar: glyph ? glyph.style.getPropertyValue("--hg-color") : null };
    })()`);
    assert(/font-size:20pt/.test(after.html) && /color:#D92D20/.test(after.html),
      "字号与颜色合并进同一段样式：" + after.spanStyle);
    assert(after.sizeText === "20", "工具条字号数字显示 20：" + after.sizeText);
    assert((after.colorVar || "").toLowerCase() === "#d92d20", "工具条颜色条变红：" + after.colorVar);
  });

  await section("[D] 选区浮条也有字号 / 颜色入口", async () => {
    await selectPara(1);
    const bar = await waitFor(`(() => { const el = document.getElementById("rdeSelbar");
      if(!el || el.hidden) return null;
      return { size: !!el.querySelector('[data-rde-act="size"]'), color: !!el.querySelector('[data-rde-act="color"]'),
        sizePop: !!el.querySelector('[data-rde-pop="size"]'), colorPop: !!el.querySelector('[data-rde-pop="color"]') };
    })()`, "选区浮条出现", 6000);
    assert(bar.size && bar.color, "浮条有字号与颜色按钮：" + JSON.stringify(bar));
    assert(bar.sizePop && bar.colorPop, "浮条内挂了两个二级菜单");
    await sleep(300);
    await evaluate(`(() => { const b = document.querySelector('#rdeSelbar [data-rde-act="size"]'); if(!b) return false; b.click(); return true; })()`);
    await sleep(300);
    const popOpen = await evaluate(`(() => { const p = document.querySelector('#rdeSelbar [data-rde-pop="size"]');
      return p ? !p.hidden : false; })()`);
    assert(popOpen, "点字号弹出档位菜单");
    await evaluate(`(() => { const b = document.querySelector('#rdeSelbar [data-rde-pop="size"] [data-rde-size="16"]'); if(!b) return false; b.click(); return true; })()`);
    await sleep(500);
    const after = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const spans = Array.prototype.map.call(el.querySelectorAll('span[data-hg-style]'),
        s => s.getAttribute("style") + "|" + s.textContent);
      return { spans: spans, html: el.innerHTML };
    })()`);
    assert(after.spans.some(s => /font-size:16pt/.test(s) && /第二段文字/.test(s)),
      "浮条里改字号也落到正文：" + JSON.stringify(after.spans));
    await shot("D-selbar");
  });

  await section("[E] 回车新起空段落：左侧「+」立刻出现", async () => {
    /* 光标放到第一段末尾 */
    await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const ps = Array.prototype.slice.call(el.querySelectorAll("p"));
      const p = ps[0];
      const r = document.createRange();
      r.selectNodeContents(p); r.collapse(false);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      el.focus({ preventScroll: true });
      return true;
    })()`);
    await sleep(200);
    await pressKey("Enter", "Enter", 13, "\r");
    await sleep(600);
    const rail = await evaluate(`(() => {
      const el = document.getElementById("rdeRail");
      if(!el) return null;
      const r = el.getBoundingClientRect();
      return { hidden: el.hidden, plus: !!el.querySelector('[data-rde-rail="insert"]'),
        shown: !el.hidden && r.width > 0 && r.height > 0 };
    })()`);
    assert(!!rail, "段落条元素在位");
    assert(rail.shown && rail.plus, "回车后空段落左侧「+」立刻出现：" + JSON.stringify(rail));
    await shot("E-rail");
    /* 再输入一个字：段落条仍要跟着光标 */
    await call("Input.insertText", { text: "新" });
    await sleep(500);
    const rail2 = await evaluate(`(() => { const el = document.getElementById("rdeRail");
      return el ? { hidden: el.hidden } : null; })()`);
    assert(rail2 && !rail2.hidden, "输入后段落条仍在");
  });

  await section("[F] 图片拖拽调整大小：保存后是 <img … width>", async () => {
    const img = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const im = el.querySelector("img");
      if(!im) return null;
      const r = im.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, src: im.getAttribute("src") };
    })()`);
    assert(!!img && img.w > 0, "正文里有图片且已渲染：" + JSON.stringify(img && { w: img.w, h: img.h }));
    const imgInfo = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
      return im ? { src: im.getAttribute("src"), natural: im.naturalWidth, complete: im.complete } : null; })()`);
    console.log("  INFO 图片：" + JSON.stringify(imgInfo));
    assert(imgInfo && imgInfo.natural > 0, "图片真实加载出来了（naturalWidth > 0）：" + JSON.stringify(imgInfo));
    /* 鼠标移到图片上 → 右侧把手出现 */
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: img.x, y: img.y });
    await sleep(300);
    const handle = await evaluate(`(() => {
      const h = document.querySelector("#reqDocReaderBody .hg-img-handle");
      if(!h) return null;
      const r = h.getBoundingClientRect();
      return { hidden: h.hidden, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
    })()`);
    assert(!!handle && !handle.hidden && handle.w > 0, "图片右侧拖拽把手出现：" + JSON.stringify(handle));
    await shot("F-handle");
    if(handle && !handle.hidden){
      const before = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
        return im ? im.getAttribute("width") : null; })()`);
      await call("Input.dispatchMouseEvent", { type: "mousePressed", x: handle.x, y: handle.y, button: "left", clickCount: 1 });
      await sleep(120);
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: handle.x + 40, y: handle.y, button: "left" });
      await sleep(120);
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: handle.x + 80, y: handle.y, button: "left" });
      await sleep(120);
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: handle.x + 80, y: handle.y, button: "left", clickCount: 1 });
      await sleep(400);
      const after = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
        return im ? { attr: im.getAttribute("width"), style: im.style.width, w: im.getBoundingClientRect().width } : null; })()`);
      assert(after && after.attr && parseInt(after.attr, 10) > 0,
        "拖动后图片宽度写进 DOM：" + JSON.stringify({ before, after }));
      await shot("F-resized");
    }
    /* 完成保存：正文应写成 <img … width="N"> */
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="done"]'); if(!b) return false; b.click(); return true; })()`);
    await waitFor(`(() => { const el = document.getElementById("rrdInlineState");
      return !el || /已自动保存|编辑中/.test(el.textContent); })()`, "保存完成", 20000);
    await sleep(800);
    const saved = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
      return d && d.content ? d.content : "";
    })()`);
    assert(/<img[^>]*width="\d+"/.test(saved), "保存后正文是带 width 的 img 标签：" + saved.slice(-160));
    assert(/font-size:20pt/.test(saved), "字号样式也存进了正文");
    assert(/font-size:16pt/.test(saved), "第二段的字号也在");
    assert(/color:#D92D20/.test(saved), "文字颜色也在正文里");
  });

  await section("[G] 锁回只读要收掉图片把手（预热实例来回切换）", async () => {
    const res = await evaluate(`(async () => {
      const m = await import("./js/core/doc-vditor.js");
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;left:-2000px;top:0;width:600px;height:300px;";
      document.body.appendChild(host);
      const view = await m.openVditorDocView({ container: host, markdown: "第一段", readOnly: false, minHeight: 200 });
      const has = () => !!host.querySelector(".hg-img-handle");
      const editing = has();
      view.setReadOnly(true);
      const locked = has();
      view.setReadOnly(false);
      const again = has();
      view.setReadOnly(true);
      const lockedAgain = has();
      try{ view.dispose(); }catch(e){}
      host.remove();
      return { editing, locked, again, lockedAgain };
    })()`);
    assert(res && res.editing === true, "编辑态绑了图片把手：" + JSON.stringify(res));
    assert(res && res.locked === false, "锁回只读后把手已移除：" + JSON.stringify(res));
    assert(res && res.again === true, "再升为可写把手补回来：" + JSON.stringify(res));
    assert(res && res.lockedAgain === false, "再次锁只读仍然收掉：" + JSON.stringify(res));
  });

  await section("[H] 阅读态查找替换保留图片宽度与相对地址", async () => {
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docId) + "&view=newread" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "重进阅读页", 20000);
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await openReader(docId);
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-act="find"]'); if(!b) return false; b.click(); return true; })()`);
    await waitFor(`(() => { const b = document.getElementById("rrdFindBar"); return !!b && !b.hidden; })()`, "阅读查找条打开", 5000);
    await evaluate(`(() => { const i = document.getElementById("rrdFindInput"); i.value = "第二段文字";
      i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await waitFor(`(() => { const el = document.getElementById("rrdFindCount"); return el && /^1 \\/ 1/.test(el.textContent); })()`, "命中待替换文字", 5000);
    const replVisible = await evaluate(`(() => { const b = document.querySelector('[data-rrd-find="repl"]'); return !!b && !b.hidden && !b.disabled; })()`);
    assert(replVisible, "有权限的 Markdown 阅读页允许替换");
    await evaluate(`(() => { document.getElementById("rrdFindRepl").value = "第二段已替换";
      document.querySelector('[data-rrd-find="repl"]').click(); return true; })()`);
    await waitFor(`(async () => { const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
      return !!d && /第二段已替换/.test(d.content || ""); })()`, "替换保存完成", 20000);
    const saved = await evaluate(`(async () => { const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)}); return d && d.content || ""; })()`);
    assert(/<img[^>]*width="\d+"/.test(saved), "替换后图片 width 仍在：" + saved.slice(-180));
    assert(/<img[^>]*src="\/api\/attachments\//.test(saved) && !/<img[^>]*src="\/hourglass\//.test(saved),
      "替换后图片仍是站内相对地址，不带部署前缀");
    assert(/font-size:20pt/.test(saved) && /font-size:16pt/.test(saved) && /color:#D92D20/.test(saved),
      "替换后既有字号与颜色没有丢");
  });

  console.log("\n结果：" + (failed ? failed + " 项失败" : "全部通过"));
  if(cdp.errors.length) console.log("页面错误：" + cdp.errors.slice(0, 8).join(" | "));
}catch(e){
  failed++;
  console.log("致命：" + (e && e.stack || e));
}finally{
  try{ proc.kill(); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
  wipeDocs();
}
process.exit(failed ? 1 : 0);
