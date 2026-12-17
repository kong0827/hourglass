/* 新阅读（Markdown / Vditor）编辑能力端到端验证
   覆盖：
     A 工具条重排：下划线 / 清除格式 / 字号 / 文字颜色 + 缩进，图标换自绘；
     B 选中文字改字号 → Markdown 落成 <span style="font-size:20pt">，样式芯片不显示；
     C 改文字颜色 → Markdown 落成 color:#D92D20，工具条上的字号数字与颜色条跟着变；
     D 选区浮条也有字号 / 颜色入口（Markdown 面）；
     E 回车新起空段落 → 左侧段落条「+」立刻出现（不用先打字）；
     F 图片拖拽调整大小 → 保存后正文是 <img … width="N">；
     G 预热实例切回只读时销毁图片把手，再编辑时重新绑定；
     H 阅读态查找替换也保留图片宽度与站内相对地址；
     I/J 表格版式、拖线、合并、拆分与 390px 自适应；
     K 下划线 → <span style="text-decoration:underline">，再点一次取消；
     L 清除格式 → 粗体与内联字号一起清掉；
     M 缩进按钮只在列表里出现；
     N 表格内 + 打开结构操作，增删行列并保存，390px 菜单不溢出；
     O 四方向增删行列、内容格式与尺寸保留、撤销重做和自动保存；
     P 合并区周围增删、拆分恢复、最小行列保护与窄屏页面。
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
const T_PREFIX = process.env.E2E_PREFIX || "E2EMarkdown工具";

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
  const only = String(process.env.E2E_SECTIONS || "").split(",").map(s => s.trim()).filter(Boolean);
  const section = async (name, fn) => {
    if(only.length && !only.some(k => name.indexOf(k) >= 0)) return;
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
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
        return !!el && el.textContent.indexOf("第一段") >= 0 && el.getBoundingClientRect().width > 0; })()`, "正文渲染", 25000);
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
    const active = await evaluate(`(() => { const body = document.getElementById("reqDocReaderBody");
      return body.classList.contains("rrd-vditor-edit") || body.classList.contains("rrd-live"); })()`);
    if(!active){
      const point = await evaluate(`(() => {
        const p = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset p");
        if(!p) return null;
        const r = p.getBoundingClientRect();
        return { x: r.left + Math.min(30, r.width / 2), y: r.top + Math.min(10, r.height / 2) };
      })()`);
      if(!point) throw new Error("找不到可双击的正文段落");
      for(const count of [1, 2]){
        await call("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: count });
        await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: count });
      }
    }
    await waitFor(`(() => { const body = document.getElementById("reqDocReaderBody");
      return body.classList.contains("rrd-vditor-edit") || body.classList.contains("rrd-live"); })()`, "进入就地编辑", 20000);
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
  /* 按文字选中所在段落（正文结构变了以后不再按序号取） */
  const selectByText = async text => evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    if(!el) return false;
    const all = el.querySelectorAll("p, li");
    let target = null;
    for(const n of all){ if(n.textContent.indexOf(${JSON.stringify(text)}) >= 0){ target = n; break; } }
    if(!target) return false;
    let textNode = null;
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT, {
      acceptNode(n){
        if(n.parentNode && n.parentNode.closest('code[data-type="html-inline"]')) return NodeFilter.FILTER_REJECT;
        return n.nodeValue.indexOf(${JSON.stringify(text)}) >= 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    textNode = walker.nextNode();
    const r = document.createRange(); r.selectNodeContents(textNode || target);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    el.focus({ preventScroll: true });
    const b = target.getBoundingClientRect();
    /* 合成一次 mouseup：选区浮条靠它触发 */
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: b.left + 20, clientY: b.top + 8, button: 0 }));
    /* 再补一次 keyup：Vditor 只在 keyup 里重算工具条可用态（缩进 / 列表那组按钮） */
    el.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift", bubbles: true }));
    return true;
  })()`);
  /* 重新打开这篇文档的阅读页（换文档后工具条要重新挂）
     同一篇重开时会先销毁旧实例再挂新的，中途正文会短暂为空：要等它稳下来 */
  const waitBodyReady = async (timeout = 20000) => {
    const deadline = Date.now() + timeout;
    let ok = 0;
    while(Date.now() < deadline){
      const r = await evaluate(`(() => {
        const body = document.getElementById("reqDocReaderBody");
        const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
        if(!body || !el || el.getBoundingClientRect().width <= 0) return 0;
        if(el.textContent.indexOf("第一段") < 0) return 0;
        return (body.classList.contains("rrd-live") || body.classList.contains("rrd-vditor-edit")) ? 1 : 0;
      })()`).catch(() => 0);
      if(r){ if(++ok >= 4) return true; } else ok = 0;
      await sleep(200);
    }
    throw new Error("正文实例没稳定下来");
  };
  const reopenReader = async () => {
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docId) + "&view=read" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "重进阅读页", 20000);
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await openReader(docId);
    await waitBodyReady();
    await enterInline();
  };
  /* 可见按钮走真实鼠标；live 把工具条藏在 DOM 里，隐藏按钮直接派发同一组命令事件 */
  const clickAt = async sel => {    const pt = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return null;
      const r = el.getBoundingClientRect();
      if(!r.width && !r.height){
        ["mousedown", "mouseup", "click"].forEach(type => el.dispatchEvent(new MouseEvent(type, {
          bubbles: true, cancelable: true, button: 0, buttons: type === "mousedown" ? 1 : 0
        })));
        return { dom: true };
      }
      return { x: r.left + r.width / 2, y: r.top + r.height / 2,
        top: Math.round(r.top), left: Math.round(r.left), vw: innerWidth, vh: innerHeight }; })()`);
    if(!pt) return false;
    if(pt.dom) return true;
    if(pt.x < 0 || pt.y < 0 || pt.x > pt.vw || pt.y > pt.vh) throw new Error("目标不在视口内：" + JSON.stringify(pt));
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y });
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: pt.x, y: pt.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: pt.x, y: pt.y, button: "left", buttons: 0, clickCount: 1 });
    return true;
  };
  const pressKey = async (key, code, vk, text) => {
    await call("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  /* 等工具条把可用态算完：Vditor 收到 keyup 后 200ms 才重算，
     固定 sleep 容易踩在重算之前，这时按钮还是上一轮的禁用态 */
  const waitToolbarReady = async (type, timeout = 5000) => {
    const deadline = Date.now() + timeout;
    while(Date.now() < deadline){
      const ok = await evaluate(`(() => {
        const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
        const b = tb ? tb.querySelector('button[data-type="' + ${JSON.stringify(type)} + '"]') : null;
        return !!b && !b.classList.contains("vditor-menu--disabled"); })()`);
      if(ok) return true;
      await sleep(120);
    }
    return false;
  };

  const setTableScenario = async table => {
    const content = "# 标题\n\n第一段文字\n\n第二段文字\n\n" + table + "\n";
    const created = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      return await API.post("/api/req-docs", {
        title: ${JSON.stringify(T_PREFIX + "-表格场景-")} + Date.now(), content: ${JSON.stringify(content)},
        format: "markdown", docType: "other", status: "draft", visibility: "team"
      });
    })()`);
    docId = created.id;
    if(process.env.E2E_DEBUG){
      const written = await evaluate(`(async () => { const { API } = await import("./js/core/api.js");
        const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)}); return d && d.content || ""; })()`);
      console.log("  INFO 表格预置：" + JSON.stringify(written));
    }
    await sleep(300);
    await call("Page.navigate", { url: "about:blank" });
    await sleep(150);
    await reopenReader();
    if(process.env.E2E_DEBUG){
      console.log("  INFO 页面状态：" + JSON.stringify(await evaluate(`(() => {
        const body = document.getElementById("reqDocReaderBody");
        const md = document.getElementById("reqDocMdCanvas");
        const table = body && body.querySelector("table");
        const vis = el => !!el && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().width > 0;
        return { href: location.href, bodyClass: body && body.className, bodyVisible: vis(body),
          mdVisible: vis(md), tableVisible: vis(table),
          modes: Array.from(document.querySelectorAll("#reqDocListPage [data-rdmode]")).map(b =>
            b.dataset.rdmode + ":" + b.getAttribute("aria-selected") + ":" + vis(b)) };
      })()`)));
    }
  };
  const tableSnapshot = () => evaluate(`(() => {
    const table = document.querySelector("#reqDocReaderBody table");
    if(!table) return null;
    const rows = Array.from(table.querySelectorAll("tr"));
    const body = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    return { rows: rows.length, bodyRows: table.querySelectorAll("tbody tr").length,
      cols: rows[0] ? Array.from(rows[0].children).filter(c => /^(TD|TH)$/.test(c.tagName)).length : 0,
      colgroup: table.querySelectorAll("col").length,
      widths: Array.from(table.querySelectorAll("col"), c => Math.round(parseFloat(c.style.width) * 100) / 100),
      heights: rows.map(r => parseInt(r.style.height, 10) || 0),
      grid: rows.map(r => Array.from(r.children).filter(c => /^(TD|TH)$/.test(c.tagName)).map(c => ({
        text: c.textContent.trim(), html: c.innerHTML, covered: c.hasAttribute("data-hg-covered"),
        rowspan: Number(c.getAttribute("rowspan") || 1), colspan: Number(c.getAttribute("colspan") || 1)
      }))),
      spans: table.querySelectorAll("[rowspan],[colspan]").length,
      covered: table.querySelectorAll("[data-hg-covered]").length,
      tableWidth: table.getBoundingClientRect().width, bodyWidth: body.getBoundingClientRect().width };
  })()`);
  const tableMetaFrom = content => {
    const hit = /<!--\s*hg-table:(.*?)\s*-->/.exec(content || "");
    if(!hit) return null;
    try{ return JSON.parse(hit[1]); }catch(e){ return null; }
  };
  const docContent = () => evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
    return d && d.content || "";
  })()`);
  const waitTableShape = (rows, cols) => waitFor(`(async () => {
    const { API } = await import("./js/core/api.js");
    const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
    const content = d && d.content || "";
    const lines = content.split("\\n").filter(line => /^\\s*\\|/.test(line));
    return lines.length === ${rows + 1} && lines.every(line => line.split("|").length - 2 === ${cols}) ? content : "";
  })()`, "表格自动保存为 " + rows + "×" + cols, 20000);
  const clickTableCell = async (r, c) => {
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
    await sleep(60);
    await evaluate(`(() => { document.querySelector("#reqDocReaderBody table").scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(250);
    const point = await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const row = table.querySelectorAll("tr")[${r}];
      const cell = row && Array.from(row.children).filter(c => /^(TD|TH)$/.test(c.tagName))[${c}];
      if(!cell || cell.hasAttribute("data-hg-covered")) return null;
      const b = cell.getBoundingClientRect();
      if(!b.width || !b.height) return null;
      return { x: b.left + Math.min(30, b.width / 2), y: b.top + b.height / 2 };
    })()`);
    if(!point) throw new Error("找不到可点击单元格 " + r + ":" + c);
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 });
    await waitFor(`(() => { const m = document.querySelector("#reqDocReaderBody .hg-table-menu"); return !!m && !m.hidden; })()`, "单元格操作条", 6000);
  };
  const clickTableAction = async action => {
    await clickAt('#reqDocReaderBody .hg-table-menu [data-action="' + action + '"]');
    await sleep(300);
  };
  const dragTableCells = async (r0, c0, r1, c1) => {
    await evaluate(`(() => { document.querySelector("#reqDocReaderBody table").scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(250);
    const points = await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const at = (r, c) => {
        const row = table.querySelectorAll("tr")[r];
        const cell = Array.from(row.children).filter(n => /^(TD|TH)$/.test(n.tagName))[c];
        const b = cell.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      };
      return { a: at(${r0}, ${c0}), b: at(${r1}, ${c1}) };
    })()`);
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: points.a.x, y: points.a.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: points.b.x, y: points.b.y, button: "left", buttons: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: points.b.x, y: points.b.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(300);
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
      content: "# 标题\\n\\n第一段文字\\n\\n第二段文字\\n\\n![图](" + ${JSON.stringify(imgUrl)} + ")\\n\\n| 名称 | 负责人 | 状态 |\\n| --- | --- | --- |\\n| 登录 | 小王 | 进行中 |\\n| 文档 | 小李 | 未开始 |\\n",
      format: "markdown", docType: "other", status: "draft", visibility: "team"
    });
    return true;
  })()`);
  await sleep(500);
  /* 文档是刚建的，列表里还没有：阅读器会当成「已删除」而不渲染，先把列表拉回来 */
  await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
  await sleep(600);

  await section("[A] 工具条重排：常用项补齐、图标换自绘", async () => {
    await openReader(docId);
    await enterInline();
    await selectByText("第一段文字");
    await sleep(250);
    const tb = await evaluate(`(() => {
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      if(!tb) return null;
      const order = Array.prototype.map.call(tb.children, c => {
        const hg = c.getAttribute("data-hg-tool");
        if(hg) return hg;
        const inner = c.querySelector("[data-type]");
        return inner ? inner.getAttribute("data-type") : (c.getAttribute("data-type") || "");
      });
      /* 原生按钮的图标是否换成了产品自绘那一套（data-hg-icon 是 icons.js 的标记） */
      const native = ["headings","bold","italic","strike","list","ordered-list","check","outdent","indent",
        "quote","line","code","inline-code","link","table","upload","undo","redo"];
      const icons = {};
      native.forEach(t => {
        const el = tb.querySelector('[data-type="' + t + '"]');
        const svg = el ? el.querySelector("svg") : null;
        icons[t] = svg ? (svg.getAttribute("data-hg-icon") || "") : "";
      });
      const hg = {};
      ["hg-underline","hg-clear","hg-size","hg-color"].forEach(t => {
        const el = tb.querySelector('[data-hg-tool="' + t + '"]');
        hg[t] = !!el;
      });
      return { order: order, icons: icons, hg: hg,
        sizeText: (tb.querySelector('[data-hg-tool="hg-size"] .hg-size-text') || {}).textContent,
        colorGlyph: !!tb.querySelector('[data-hg-tool="hg-color"] .hg-color-glyph'),
        underlineIcon: !!tb.querySelector('[data-hg-tool="hg-underline"] svg'),
        clearIcon: !!tb.querySelector('[data-hg-tool="hg-clear"] svg'),
        indentShown: (() => { const b = tb.querySelector('button[data-type="indent"]');
          return b ? !b.classList.contains("vditor-menu--disabled") : false; })() };
    })()`);
    assert(!!tb, "Vditor 工具条在位");
    const at = n => tb.order.indexOf(n);
    assert(tb.hg["hg-underline"] && tb.hg["hg-clear"] && tb.hg["hg-size"] && tb.hg["hg-color"],
      "工具条补上「下划线 / 清除格式 / 字号 / 文字颜色」：" + JSON.stringify(tb.order));
    assert(at("hg-underline") === at("italic") + 1, "下划线紧跟在斜体之后");
    assert(at("hg-clear") === at("strike") + 1, "清除格式紧跟在删除线之后");
    assert(at("hg-size") === at("hg-clear") + 1, "字号紧跟在清除格式之后");
    assert(at("hg-color") === at("hg-size") + 1, "文字颜色紧跟在字号之后");
    assert(at("outdent") === at("check") + 1 && at("indent") === at("outdent") + 1,
      "减少 / 增加缩进紧跟在任务列表之后");
    assert(at("quote") > at("indent") && at("link") > at("inline-code") && at("undo") > at("upload"),
      "分组顺序：列表 → 引用 → 链接表格图片 → 撤销重做：" + JSON.stringify(tb.order));
    const noIcon = Object.keys(tb.icons).filter(k => !tb.icons[k]);
    assert(noIcon.length === 0, "原生按钮都换成了产品自绘图标：" + JSON.stringify(noIcon));
    assert(tb.icons["check"] === "todo" && tb.icons["outdent"] === "outdent" && tb.icons["indent"] === "indent",
      "新图标对得上：任务列表 / 缩进 / 反缩进");
    assert(tb.underlineIcon && tb.clearIcon, "下划线与清除格式都有图标");
    assert(tb.sizeText === "字号" && tb.colorGlyph, "字号与文字颜色保持原来的入口形态");
    assert(!tb.indentShown, "不在列表里时缩进按钮是禁用态（Vditor 原生行为）");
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
    /* 点击图片选中，拖右下角直接改变正文排版尺寸 */
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: img.x, y: img.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: img.x, y: img.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(300);
    const selected = await evaluate(`(() => {
      const frame = document.querySelector("#reqDocReaderBody .hg-img-frame");
      const handles = Array.from(document.querySelectorAll("#reqDocReaderBody .hg-img-handle"));
      const se = document.querySelector('#reqDocReaderBody .hg-img-handle[data-hg-img="se"]');
      const r = se.getBoundingClientRect();
      return { shown: !!frame && !frame.hidden, count: handles.filter(h => h.getBoundingClientRect().width > 0).length,
        x: r.left + r.width / 2, y: r.top + r.height / 2, cursor: getComputedStyle(se).cursor };
    })()`);
    assert(selected.shown && selected.count === 4 && selected.cursor === "nwse-resize",
      "点击图片出现选中框和四个角把手：" + JSON.stringify(selected));
    await shot("F-handle");
    if(selected.shown && selected.count === 4){
      const before = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
        const r = im.getBoundingClientRect(); return { attr: im.getAttribute("width"), w: r.width, h: r.height }; })()`);
      await call("Input.dispatchMouseEvent", { type: "mousePressed", x: selected.x, y: selected.y, button: "left", buttons: 1, clickCount: 1 });
      await sleep(120);
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: selected.x + 40, y: selected.y + 40, button: "left", buttons: 1 });
      await sleep(120);
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: selected.x + 80, y: selected.y + 80, button: "left", buttons: 1 });
      await sleep(120);
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: selected.x + 80, y: selected.y + 80, button: "left", buttons: 0, clickCount: 1 });
      await sleep(400);
      const after = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
        const r = im.getBoundingClientRect(); return { attr: im.getAttribute("width"), styleWidth: im.style.width,
          styleHeight: im.style.height, w: r.width, h: r.height }; })()`);
      assert(after.w > before.w + 50 && Math.abs(parseInt(after.attr, 10) - after.w) <= 1,
        "拖右下角直接放大正文图片：" + JSON.stringify({ before, after }));
      assert(after.styleHeight === "auto", "放大时高度等比跟随：" + JSON.stringify(after));
      await shot("F-resized");
      const smallerHandle = await evaluate(`(() => {
        const h = document.querySelector('#reqDocReaderBody .hg-img-handle[data-hg-img="se"]');
        const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await call("Input.dispatchMouseEvent", { type: "mousePressed", x: smallerHandle.x, y: smallerHandle.y, button: "left", buttons: 1, clickCount: 1 });
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: smallerHandle.x - 30, y: smallerHandle.y - 30, button: "left", buttons: 1 });
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: smallerHandle.x - 30, y: smallerHandle.y - 30, button: "left", buttons: 0, clickCount: 1 });
      await sleep(300);
      const smaller = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
        return { attr: im.getAttribute("width"), w: im.getBoundingClientRect().width }; })()`);
      assert(smaller.w < after.w - 20 && Math.abs(parseInt(smaller.attr, 10) - smaller.w) <= 1,
        "反向拖动直接缩小正文图片：" + JSON.stringify({ before: after, after: smaller }));
    }
    /* 完成保存：正文应写成 <img … width="N"> */
    const done = await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="done"]');
      if(!b) return "live"; b.click(); return "clicked"; })()`);
    assert(done === "live" || done === "clicked", "图片修改后进入自动保存或点击「完成」");
    if(done === "live"){
      await waitFor(`(async () => { const { API } = await import("./js/core/api.js");
        const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
        return !!d && /<img[^>]*width="\\d+"/.test(d.content || ""); })()`, "图片自动保存", 20000);
    }else{
      await waitFor(`(() => { const el = document.getElementById("rrdInlineState");
        return !el || /已保存|已自动保存/.test(el.textContent); })()`, "保存完成", 20000);
    }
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
    const savedWidth = Number((saved.match(/<img[^>]*width="(\d+)"/) || [])[1]);
    await reopenReader();
    const restoredImage = await evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset img");
      return im ? { attr: im.getAttribute("width"), w: im.getBoundingClientRect().width } : null; })()`);
    assert(restoredImage && Number(restoredImage.attr) === savedWidth && Math.abs(restoredImage.w - savedWidth) <= 1,
      "保存重开后图片仍按拖出的尺寸显示：" + JSON.stringify({ savedWidth, restoredImage }));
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
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docId) + "&view=read" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "重进阅读页", 20000);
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

  await section("[I] 表格铺满、真实拖线、跨格合并与保存", async () => {
    await enterInline();
    const layout = await evaluate(`(() => {
      const body = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const table = body.querySelector("table");
      const head = table.querySelector("thead tr");
      const tr = table.getBoundingClientRect(), br = body.getBoundingClientRect();
      const last = head.lastElementChild.getBoundingClientRect();
      return { tableWidth: tr.width, bodyWidth: br.width, rightGap: Math.abs(tr.right - last.right),
        display: getComputedStyle(table).display, columns: table.querySelectorAll("col").length };
    })()`);
    assert(layout.display === "table" && layout.columns === 3, "表格使用固定三列布局：" + JSON.stringify(layout));
    assert(Math.abs(layout.tableWidth - layout.bodyWidth) <= 2 && layout.rightGap <= 2,
      "表格与最后一列都铺满正文：" + JSON.stringify(layout));

    const edge = await evaluate(`(() => {
      const cell = document.querySelector("#reqDocReaderBody table th");
      const r = cell.getBoundingClientRect();
      return { x: r.right, y: r.top + r.height / 2, width: r.width };
    })()`);
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: edge.x, y: edge.y });
    await sleep(150);
    const hover = await evaluate(`(() => {
      const body = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const guide = document.querySelector("#reqDocReaderBody .hg-table-guide");
      return { cursor: body.style.cursor, guide: !!guide && !guide.hidden };
    })()`);
    assert(hover.cursor === "ew-resize" && hover.guide, "表线有列宽光标与可见参考线：" + JSON.stringify(hover));
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: edge.x, y: edge.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: edge.x + 65, y: edge.y, button: "left", buttons: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: edge.x + 65, y: edge.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(250);
    const resized = await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      return { cols: Array.prototype.map.call(table.querySelectorAll("col"), c => parseFloat(c.style.width)),
        widths: Array.prototype.map.call(table.querySelectorAll("th"), c => c.getBoundingClientRect().width) };
    })()`);
    assert(resized.widths[0] > edge.width + 35 && resized.cols[0] > resized.cols[1],
      "真实拖动列线改变相邻两列宽度：" + JSON.stringify(resized));

    const rowEdge = await evaluate(`(() => {
      const cell = document.querySelector("#reqDocReaderBody tbody td");
      const r = cell.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.bottom, height: r.height };
    })()`);
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: rowEdge.x, y: rowEdge.y });
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: rowEdge.x, y: rowEdge.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: rowEdge.x, y: rowEdge.y + 22, button: "left", buttons: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: rowEdge.x, y: rowEdge.y + 22, button: "left", buttons: 0, clickCount: 1 });
    await sleep(250);
    const rowHeight = await evaluate(`(() => {
      const row = document.querySelector("#reqDocReaderBody tbody tr");
      return { style: row.style.height, height: row.getBoundingClientRect().height };
    })()`);
    assert(rowHeight.height > rowEdge.height + 12 && /px/.test(rowHeight.style),
      "真实拖动横线改变行高：" + JSON.stringify({ before: rowEdge.height, after: rowHeight }));

    const cells = await evaluate(`(() => {
      const rows = document.querySelectorAll("#reqDocReaderBody tbody tr");
      const a = rows[0].children[0].getBoundingClientRect();
      const b = rows[1].children[1].getBoundingClientRect();
      return { ax: a.left + a.width / 2, ay: a.top + a.height / 2,
        bx: b.left + b.width / 2, by: b.top + b.height / 2 };
    })()`);
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: cells.ax, y: cells.ay, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: cells.bx, y: cells.by, button: "left", buttons: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: cells.bx, y: cells.by, button: "left", buttons: 0, clickCount: 1 });
    await sleep(250);
    const selection = await evaluate(`(() => {
      const menu = document.querySelector("#reqDocReaderBody .hg-table-menu");
      return { count: document.querySelectorAll("#reqDocReaderBody [data-hg-selected]").length,
        shown: !!menu && !menu.hidden, merge: menu && !menu.querySelector('[data-action="merge"]').disabled };
    })()`);
    assert(selection.count === 4 && selection.shown && selection.merge,
      "跨两列两行框选并出现合并入口：" + JSON.stringify(selection));
    await evaluate(`(() => { document.querySelector('#reqDocReaderBody .hg-table-menu [data-action="merge"]').click(); return true; })()`);
    const merged = await evaluate(`(() => {
      const cell = document.querySelector("#reqDocReaderBody tbody td");
      const menu = document.querySelector("#reqDocReaderBody .hg-table-menu");
      return { rowspan: cell.getAttribute("rowspan"), colspan: cell.getAttribute("colspan"),
        covered: document.querySelectorAll("#reqDocReaderBody [data-hg-covered]").length,
        split: !menu.querySelector('[data-action="split"]').disabled };
    })()`);
    assert(merged.rowspan === "2" && merged.colspan === "2" && merged.covered === 3 && merged.split,
      "四格合并为 2×2 且可拆分：" + JSON.stringify(merged));
    await shot("I-table-merged");
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="done"]'); if(!b) return false; b.click(); return true; })()`);
    await waitFor(`(async () => { const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
      return !!d && (d.content || "").indexOf("hg-table:") >= 0 && (d.content || "").indexOf('"merges":[{') >= 0; })()`, "表格布局保存", 20000);
    const saved = await evaluate(`(async () => { const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)}); return d && d.content || ""; })()`);
    assert(/"cols":\[[\d.]+,[\d.]+,[\d.]+\]/.test(saved) && /"rows":\[0,\d+\]/.test(saved),
      "列宽百分比与行高写入 hg-table：" + saved.slice(-500));
    assert(/"merges":\[\{"r":1,"c":0,"rs":2,"cs":2\}\]/.test(saved), "合并区域写入 hg-table");
    assert(!/rowspan|colspan|data-hg-covered|data-hg-selected/.test(saved),
      "落库仍是干净 pipe table，没有视觉合并属性");
  });

  await section("[J] 表格重开、390px 自适应、拆分与均分", async () => {
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docId) + "&view=read" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "表格文档重开", 20000);
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await openReader(docId);
    const restored = await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      const cell = table.querySelector("tbody td");
      return { rowspan: cell.getAttribute("rowspan"), colspan: cell.getAttribute("colspan"),
        covered: table.querySelectorAll("[data-hg-covered]").length, row: cell.parentElement.style.height,
        cols: Array.prototype.map.call(table.querySelectorAll("col"), c => c.style.width),
        menu: document.querySelector("#reqDocReaderBody .hg-table-menu").hidden };
    })()`);
    assert(restored.rowspan === "2" && restored.colspan === "2" && restored.covered === 3,
      "重开后合并结构恢复：" + JSON.stringify(restored));
    const editable = await evaluate(`(() => { const b = document.getElementById("reqDocReaderBody");
      return !!(b && (b.classList.contains("rrd-live") || b.classList.contains("rrd-vditor-edit"))); })()`);
    assert(/px/.test(restored.row) && restored.cols.length === 3 && (editable || restored.menu),
      "重开后行高列宽恢复" + (editable ? "（live 编辑态，操作条可见）" : "，只读没有操作条"));
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    const narrow = await evaluate(`(() => {
      const body = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const table = body.querySelector("table");
      return { body: body.getBoundingClientRect().width, table: table.getBoundingClientRect().width,
        viewport: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth };
    })()`);
    assert(narrow.viewport === 390 && Math.abs(narrow.body - narrow.table) <= 2 && !narrow.overflow,
      "390px 下表格自适应且不撑破页面：" + JSON.stringify(narrow));
    await evaluate(`(() => { document.querySelector("#reqDocReaderBody table").scrollIntoView({ block: "center" }); return true; })()`);
    await sleep(250);
    await shot("J-table-390");
    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    await enterInline();
    const anchor = await evaluate(`(() => {
      const r = document.querySelector("#reqDocReaderBody tbody td").getBoundingClientRect();
      return { x: r.left + 25, y: r.top + 20 };
    })()`);
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: anchor.x, y: anchor.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: anchor.x, y: anchor.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(200);
    const canSplit = await evaluate(`(() => {
      const menu = document.querySelector("#reqDocReaderBody .hg-table-menu");
      return !!menu && !menu.hidden && !menu.querySelector('[data-action="split"]').disabled;
    })()`);
    assert(canSplit, "点击合并格后出现可用拆分入口");
    await evaluate(`(() => { document.querySelector('#reqDocReaderBody .hg-table-menu [data-action="split"]').click();
      document.querySelector('#reqDocReaderBody .hg-table-menu [data-action="equal"]').click(); return true; })()`);
    const split = await evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      return { covered: table.querySelectorAll("[data-hg-covered]").length,
        spans: table.querySelectorAll("[rowspan],[colspan]").length,
        cols: Array.prototype.map.call(table.querySelectorAll("col"), c => parseFloat(c.style.width)) };
    })()`);
    assert(split.covered === 0 && split.spans === 0, "拆分后完整网格恢复：" + JSON.stringify(split));
    assert(split.cols.every(v => Math.abs(v - 100 / 3) < .01), "均分列宽恢复三等分：" + JSON.stringify(split.cols));
    await evaluate(`(() => { const b = document.querySelector('[data-rrd-inline="done"]'); if(!b) return false; b.click(); return true; })()`);
    let finalContent = "";
    try{
      finalContent = await waitFor(`(async () => { const { API } = await import("./js/core/api.js");
        const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
        const content = d && d.content || "";
        return content.indexOf('"cols":[],') >= 0 && /"rows":\[0,\d+\]/.test(content) && content.indexOf('"merges":[]') >= 0
          ? content : ""; })()`, "拆分与均分保存", 20000);
    }catch(e){
      finalContent = await evaluate(`(async () => { const { API } = await import("./js/core/api.js");
        const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)}); return d && d.content || ""; })()`);
    }
    assert(finalContent.indexOf('"cols":[],') >= 0 && /"rows":\[0,\d+\]/.test(finalContent) && finalContent.indexOf('"merges":[]') >= 0,
      "拆分与均分保存：" + finalContent.slice(-500));
  });

  await section("[K] 下划线：落成 <span style=\"text-decoration:underline\">", async () => {
    await reopenReader();
    await selectByText("第一段文字");
    await sleep(300);
    await clickAt('#reqDocReaderBody [data-hg-tool="hg-underline"] button');
    await sleep(500);
    const on = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const span = el.querySelector('span[data-hg-style]');
      const btn = document.querySelector('#reqDocReaderBody [data-hg-tool="hg-underline"] button');
      return { html: el.innerHTML, spanStyle: span ? span.getAttribute("style") : null,
        spanText: span ? span.textContent : null, isOn: btn ? btn.classList.contains("is-on") : null };
    })()`);
    assert(/text-decoration:underline/.test(on.spanStyle || ""), "下划线写进内联样式：" + on.spanStyle);
    assert(on.spanText === "第一段文字", "下划线只落在选中的那段：" + on.spanText);
    assert(on.isOn === true, "下划线按钮进入激活态");
    await shot("K-underline");
    /* 再点一次：取消下划线 */
    await clickAt('#reqDocReaderBody [data-hg-tool="hg-underline"] button');
    await sleep(500);
    const off = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const btn = document.querySelector('#reqDocReaderBody [data-hg-tool="hg-underline"] button');
      return { html: el.innerHTML, isOn: btn ? btn.classList.contains("is-on") : null };
    })()`);
    assert(!/text-decoration:underline/.test(off.html), "再点一次取消下划线");
    assert(off.isOn === false, "按钮回到未激活态");
  });

  await section("[L] 清除格式：粗体与内联样式一起清掉", async () => {
    await selectByText("第一段文字");
    /* 加粗按钮要先等 Vditor 算完可用态：不等就点，还是上一轮的禁用态 */
    assert(await waitToolbarReady("bold"), "选区落在正文里时加粗按钮可用");
    await clickAt('#reqDocReaderBody .vditor-toolbar button[data-type="bold"]');
    await sleep(450);
    const bolded = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const p = Array.from(el.querySelectorAll("p")).find(n => n.textContent.indexOf("第一段文字") >= 0);
      const btn = document.querySelector('#reqDocReaderBody .vditor-toolbar button[data-type="bold"]');
      return { html: p ? p.outerHTML : "", strong: p ? p.querySelectorAll('b,strong,[data-type="strong"]').length : 0,
        selection: getSelection().toString(), button: btn ? btn.outerHTML : "" };
    })()`);
    assert(bolded.strong > 0, "先加粗：" + JSON.stringify(bolded));
    await clickAt('#reqDocReaderBody [data-hg-tool="hg-clear"] button');
    await sleep(600);
    const cleared = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const p = Array.from(el.querySelectorAll("p")).find(n => n.textContent.indexOf("第一段文字") >= 0);
      const span = p && p.querySelector('span[data-hg-style]');
      return { html: p ? p.outerHTML : "", strong: p ? p.querySelectorAll('b,strong,[data-type="strong"]').length : 0,
        styled: p ? p.querySelectorAll('span[data-hg-style]').length : 0,
        style: span ? span.getAttribute("style") : null };
    })()`);
    assert(cleared.strong === 0, "粗体被清掉：" + cleared.strong);
    assert(!/font-size|text-decoration|color:/.test(cleared.html), "目标段的内联样式也没了：" + cleared.html);
    await shot("L-clear");
  });

  await section("[M] 列表里才出现「减少 / 增加缩进」", async () => {
    await selectByText("第一段文字");
    await sleep(250);
    const before = await evaluate(`(() => {
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      const ind = tb.querySelector('button[data-type="indent"]');
      const out = tb.querySelector('button[data-type="outdent"]');
      return { indent: ind ? ind.classList.contains("vditor-menu--disabled") : null,
        outdent: out ? out.classList.contains("vditor-menu--disabled") : null };
    })()`);
    assert(before.indent === true && before.outdent === true,
      "普通段落里缩进按钮是禁用的：" + JSON.stringify(before));
    /* 把这一段变成无序列表 */
    await clickAt('#reqDocReaderBody .vditor-toolbar button[data-type="list"]');
    await sleep(700);
    /* 重新选一次：Vditor 的工具条可用态跟着选区走，选区不变时按钮状态不会重算 */
    await selectByText("第一段文字");
    assert(await waitToolbarReady("indent"), "进了列表后缩进按钮可用");
    const inList = await evaluate(`(() => {
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      const ind = tb.querySelector('button[data-type="indent"]');
      const out = tb.querySelector('button[data-type="outdent"]');
      return { indent: ind ? ind.classList.contains("vditor-menu--disabled") : null,
        outdent: out ? out.classList.contains("vditor-menu--disabled") : null,
        li: document.querySelectorAll("#reqDocReaderBody .vditor-reset li").length };
    })()`);
    assert(inList.indent === false && inList.outdent === false,
      "进了列表缩进按钮可用：" + JSON.stringify(inList));
    assert(inList.li > 0, "正文里确实成了列表");
    await shot("M-indent");
  });

  await section("[N] 表格内 + 打开结构操作，增删行列并保存", async () => {
    await reopenReader();
    const counts = () => evaluate(`(() => {
      const table = document.querySelector("#reqDocReaderBody table");
      return { rows: table.querySelectorAll("tr").length, bodyRows: table.querySelectorAll("tbody tr").length,
        cols: table.querySelector("thead tr").children.length, colgroup: table.querySelectorAll("col").length };
    })()`);
    const clickFirstCell = async () => {
      await evaluate(`(() => { document.querySelector("#reqDocReaderBody table").scrollIntoView({ block: "center" }); return true; })()`);
      await sleep(250);
      const point = await evaluate(`(() => {
        const r = document.querySelector("#reqDocReaderBody tbody td").getBoundingClientRect();
        return { x: r.left + Math.min(30, r.width / 2), y: r.top + r.height / 2 };
      })()`);
      await call("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 });
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 });
      await waitFor(`(() => { const m = document.querySelector("#reqDocReaderBody .hg-table-menu"); return !!m && !m.hidden; })()`, "单元格操作条", 6000);
    };
    await clickFirstCell();
    await waitFor(`(() => { const el = document.getElementById("rdeRail"); return !!el && !el.hidden; })()`, "表格内段落 +", 6000);
    await clickAt('#rdeRail [data-rde-rail="insert"]');
    await sleep(300);
    const plus = await evaluate(`(() => {
      const menu = document.querySelector("#reqDocReaderBody .hg-table-menu");
      const slash = document.getElementById("rdeSlashMenu");
      return { tableMenu: !!menu && !menu.hidden, slash: !!slash && !slash.hidden,
        actions: Array.from(menu.querySelectorAll("button")).map(b => b.dataset.action) };
    })()`);
    assert(plus.tableMenu && !plus.slash, "表格内 + 不再打开通用格式面板：" + JSON.stringify(plus));
    ["row-above", "row-below", "col-left", "col-right", "row-delete", "col-delete"].forEach(action => {
      assert(plus.actions.indexOf(action) >= 0, "表格菜单包含 " + action);
    });
    await shot("N-table-plus");

    await clickAt('#reqDocReaderBody .hg-table-menu [data-action="row-below"]');
    await sleep(300);
    const addedRow = await counts();
    assert(addedRow.rows === 4 && addedRow.bodyRows === 3 && addedRow.cols === 3,
      "下方插入一行：" + JSON.stringify(addedRow));
    await clickAt('#reqDocReaderBody .hg-table-menu [data-action="col-right"]');
    await sleep(300);
    const addedCol = await counts();
    assert(addedCol.rows === 4 && addedCol.cols === 4 && addedCol.colgroup === 4,
      "右侧插入一列：" + JSON.stringify(addedCol));
    await shot("N-table-structure");
    const insertedContent = await waitFor(`(async () => { const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
      const content = d && d.content || "";
      const lines = content.split("\\n").filter(line => /^\\s*\\|/.test(line));
      return lines.length === 5 && lines.every(line => line.split("|").length - 2 === 4) ? content : ""; })()`, "新增行列自动保存", 20000);
    assert(!/rowspan|colspan|data-hg-covered|data-hg-selected/.test(insertedContent),
      "新增行列落库仍是干净 pipe table");

    await reopenReader();
    const restored = await counts();
    assert(restored.rows === 4 && restored.bodyRows === 3 && restored.cols === 4,
      "保存重开后新增行列仍在：" + JSON.stringify(restored));
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await clickFirstCell();
    const narrow = await evaluate(`(() => {
      const menu = document.querySelector("#reqDocReaderBody .hg-table-menu");
      const r = menu.getBoundingClientRect();
      return { left: r.left, right: r.right, viewport: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth };
    })()`);
    assert(narrow.left >= 0 && narrow.right <= 390 && !narrow.overflow,
      "390px 下表格操作菜单换行且不溢出：" + JSON.stringify(narrow));
    await shot("N-table-390");
    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await clickFirstCell();
    await clickAt('#reqDocReaderBody .hg-table-menu [data-action="row-delete"]');
    await sleep(250);
    const deletedRow = await counts();
    assert(deletedRow.rows === 3 && deletedRow.bodyRows === 2, "删除当前行：" + JSON.stringify(deletedRow));
    await clickAt('#reqDocReaderBody .hg-table-menu [data-action="col-delete"]');
    await sleep(250);
    const deletedCol = await counts();
    assert(deletedCol.rows === 3 && deletedCol.cols === 3 && deletedCol.colgroup === 3,
      "删除当前列：" + JSON.stringify(deletedCol));
    await waitFor(`(async () => { const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
      const lines = (d && d.content || "").split("\\n").filter(line => /^\\s*\\|/.test(line));
      return lines.length === 4 && lines.every(line => line.split("|").length - 2 === 3); })()`, "删除行列自动保存", 20000);
    assert(true, "删除行列后的标准 pipe table 已保存");
  });

  await section("[O] 四方向增删行列：内容、格式、尺寸、撤销重做与自动保存", async () => {
    const base = '<!-- hg-table:{"cols":[50,30,20],"rows":[0,48,0],"merges":[]} -->\n'
      + '| 名称 | 负责人 | 状态 |\n| --- | --- | --- |\n| **登录** | 小王 | 进行中 |\n| 文档 | 小李 | 未开始 |';
    const nearList = (actual, expected) => actual.length === expected.length
      && actual.every((v, i) => Math.abs(v - expected[i]) <= .02);
    await setTableScenario(base);
    if(process.env.E2E_DEBUG) await shot("O-debug-scenario");
    let snap = await tableSnapshot();
    assert(snap.rows === 3 && snap.cols === 3 && nearList(snap.widths, [50, 30, 20])
      && nearList(snap.heights, [0, 48, 0]), "初始自定义列宽和行高恢复：" + JSON.stringify(snap));
    assert(/<b|<strong/.test(snap.grid[1][0].html), "初始单元格粗体已渲染");

    await clickTableCell(1, 0);
    await clickTableAction("col-left");
    snap = await tableSnapshot();
    assert(snap.rows === 3 && snap.cols === 4 && snap.grid.every(row => row[0].text === "")
      && snap.grid[1][1].text === "登录" && /<b|<strong/.test(snap.grid[1][1].html),
      "左侧插列：新增列为空，原内容与粗体右移：" + JSON.stringify(snap.grid));
    assert(nearList(snap.widths, [25, 37.5, 22.5, 15]), "左侧插列后原列宽按比例保留：" + JSON.stringify(snap.widths));

    await clickTableCell(1, 1);
    await clickTableAction("row-above");
    snap = await tableSnapshot();
    assert(snap.rows === 4 && snap.grid[1].every(cell => cell.text === "")
      && snap.grid[2][1].text === "登录" && /<b|<strong/.test(snap.grid[2][1].html),
      "上方插行：新增行为空，原内容与粗体下移");
    assert(nearList(snap.heights, [0, 0, 48, 0]), "上方插行后原行高跟随原行：" + JSON.stringify(snap.heights));

    await clickTableCell(2, 1);
    await clickTableAction("col-right");
    snap = await tableSnapshot();
    assert(snap.rows === 4 && snap.cols === 5 && snap.grid.every(row => row[2].text === "")
      && snap.grid[2][1].text === "登录", "右侧插列：位置正确且其他单元格不变");

    await clickTableCell(2, 1);
    await clickTableAction("row-below");
    snap = await tableSnapshot();
    assert(snap.rows === 5 && snap.cols === 5 && snap.grid[3].every(cell => cell.text === "")
      && snap.grid[2][1].text === "登录", "下方插行：位置正确且其他单元格不变");
    assert(Math.abs(snap.tableWidth - snap.bodyWidth) <= 2 && Math.abs(snap.widths.reduce((a, b) => a + b, 0) - 100) <= .02,
      "五列后表格仍铺满正文且列宽总和为 100%");

    let saved = await waitTableShape(5, 5);
    let meta = tableMetaFrom(saved);
    if(process.env.E2E_DEBUG) console.log("O 自动保存正文：", JSON.stringify(saved), "元数据：", JSON.stringify(meta));
    assert(saved.indexOf("**登录**") >= 0, "四方向插入后粗体源码自动保存：" + JSON.stringify(saved));
    assert(meta && meta.cols.length === 5, "四方向插入后五列布局元数据自动保存：" + JSON.stringify(meta));
    assert(meta && nearList(meta.rows, [0, 0, 48, 0, 0]), "四方向插入后行高元数据自动保存：" + JSON.stringify(meta && meta.rows));
    assert(!/rowspan|colspan|data-hg-/.test(saved), "插入后落库无视觉属性和编辑层布局快照");
    await reopenReader();
    snap = await tableSnapshot();
    assert(snap.rows === 5 && snap.cols === 5 && snap.grid[2][1].text === "登录"
      && /<b|<strong/.test(snap.grid[2][1].html) && nearList(snap.heights, [0, 0, 48, 0, 0]),
      "保存重开后四方向插入结构、内容和行高都在");
    await shot("O-table-all-directions");

    await clickTableCell(2, 1);
    await clickTableAction("row-below");
    snap = await tableSnapshot();
    assert(snap.rows === 6, "撤销前先再插入一行");
    await clickAt('#reqDocReaderBody .vditor-toolbar button[data-type="undo"]');
    await sleep(700);
    snap = await tableSnapshot();
    assert(snap.rows === 5, "撤销可回退表格新增行：" + snap.rows);
    assert(nearList(snap.widths, [20, 30, 20, 18, 12]) && nearList(snap.heights, [0, 0, 48, 0, 0]),
      "撤销同时恢复列宽和行高元数据：" + JSON.stringify({ widths: snap.widths, heights: snap.heights }));
    await clickAt('#reqDocReaderBody .vditor-toolbar button[data-type="redo"]');
    await sleep(700);
    snap = await tableSnapshot();
    assert(snap.rows === 6, "重做可恢复表格新增行：" + snap.rows);
    assert(nearList(snap.widths, [20, 30, 20, 18, 12]) && nearList(snap.heights, [0, 0, 48, 0, 0, 0]),
      "重做同时恢复新增行后的布局元数据");
    await clickAt('#reqDocReaderBody .vditor-toolbar button[data-type="undo"]');
    await sleep(700);

    await clickTableCell(0, 0);
    await clickTableAction("col-delete");
    snap = await tableSnapshot();
    assert(snap.cols === 4 && snap.grid[2][0].text === "登录" && /<b|<strong/.test(snap.grid[2][0].html),
      "删除左侧新增列：原内容移动且粗体保留");
    await clickTableCell(2, 1);
    await clickTableAction("col-delete");
    snap = await tableSnapshot();
    assert(snap.cols === 3 && snap.grid[0].map(cell => cell.text).join("|") === "名称|负责人|状态",
      "删除右侧新增列：表头恢复原顺序");

    await clickTableCell(1, 0);
    await clickTableAction("row-delete");
    snap = await tableSnapshot();
    assert(snap.rows === 4 && snap.grid[1][0].text === "登录", "删除上方新增行：原行回到原位置");
    await clickTableCell(2, 0);
    await clickTableAction("row-delete");
    snap = await tableSnapshot();
    assert(snap.rows === 3 && snap.cols === 3 && snap.grid[1][0].text === "登录"
      && snap.grid[2][0].text === "文档", "删除下方新增行：恢复原始三行三列");

    saved = await waitTableShape(3, 3);
    meta = tableMetaFrom(saved);
    assert(saved.indexOf("**登录**") >= 0 && meta && nearList(meta.cols, [50, 30, 20])
      && nearList(meta.rows, [0, 48, 0]), "反向删除后自动保存原内容、列宽和行高");
    await reopenReader();
    snap = await tableSnapshot();
    assert(snap.rows === 3 && snap.cols === 3 && nearList(snap.widths, [50, 30, 20])
      && nearList(snap.heights, [0, 48, 0]) && /<b|<strong/.test(snap.grid[1][0].html),
      "删除重开后完整恢复初始表格：" + JSON.stringify({ widths: snap.widths, heights: snap.heights }));
  });

  await section("[P] 合并区增删、拆分恢复、最小行列保护与窄屏页面", async () => {
    const base = '<!-- hg-table:{"cols":[40,35,25],"rows":[0,52,0],"merges":[]} -->\n'
      + '| 名称 | 负责人 | 状态 |\n| --- | --- | --- |\n| **登录** | 小王 | 进行中 |\n| 文档 | 小李 | 未开始 |';
    await setTableScenario(base);
    await dragTableCells(1, 0, 2, 1);
    await clickTableAction("merge");
    let snap = await tableSnapshot();
    assert(snap.grid[1][0].rowspan === 2 && snap.grid[1][0].colspan === 2 && snap.covered === 3
      && /<b|<strong/.test(snap.grid[1][0].html), "跨两行两列合并且锚点粗体保留");

    await clickTableCell(1, 0);
    await clickTableAction("row-above");
    snap = await tableSnapshot();
    assert(snap.rows === 4 && snap.grid[2][0].rowspan === 2 && snap.grid[2][0].colspan === 2,
      "合并区上方插行：合并锚点随行下移");
    await clickTableCell(2, 0);
    await clickTableAction("row-below");
    snap = await tableSnapshot();
    assert(snap.rows === 5 && snap.grid[2][0].rowspan === 2 && snap.grid[4].every(cell => cell.text === ""),
      "合并区下方插行：合并跨度不被错误扩大");
    await clickTableCell(2, 0);
    await clickTableAction("col-left");
    snap = await tableSnapshot();
    assert(snap.cols === 4 && snap.grid[2][1].rowspan === 2 && snap.grid[2][1].colspan === 2,
      "合并区左侧插列：合并锚点随列右移");
    await clickTableCell(2, 1);
    await clickTableAction("col-right");
    snap = await tableSnapshot();
    assert(snap.cols === 5 && snap.grid[2][1].rowspan === 2 && snap.grid[2][1].colspan === 2
      && snap.covered === 3, "合并区右侧插列：合并跨度保持 2×2");

    let saved = await waitTableShape(5, 5);
    let meta = tableMetaFrom(saved);
    assert(meta && meta.merges.length === 1 && meta.merges[0].r === 2 && meta.merges[0].c === 1
      && meta.merges[0].rs === 2 && meta.merges[0].cs === 2,
      "合并区周围增删后的元数据自动保存正确：" + JSON.stringify(meta && meta.merges));
    await reopenReader();
    snap = await tableSnapshot();
    assert(snap.rows === 5 && snap.cols === 5 && snap.grid[2][1].rowspan === 2
      && snap.grid[2][1].colspan === 2 && snap.covered === 3 && /<b|<strong/.test(snap.grid[2][1].html),
      "重开后合并区位置、跨度与粗体均恢复");
    await shot("P-table-merge-structure");

    await clickTableCell(2, 0);
    await clickTableAction("col-delete");
    snap = await tableSnapshot();
    assert(snap.cols === 4 && snap.grid[2][0].colspan === 2, "删除合并区左侧新增列：锚点回到首列");
    await clickTableCell(2, 2);
    await clickTableAction("col-delete");
    snap = await tableSnapshot();
    assert(snap.cols === 3 && snap.grid[2][0].colspan === 2, "删除合并区右侧新增列：恢复原列数");
    await clickTableCell(1, 0);
    await clickTableAction("row-delete");
    snap = await tableSnapshot();
    assert(snap.rows === 4 && snap.grid[1][0].rowspan === 2, "删除合并区上方新增行：锚点回到第一正文行");
    await clickTableCell(3, 0);
    await clickTableAction("row-delete");
    snap = await tableSnapshot();
    assert(snap.rows === 3 && snap.cols === 3 && snap.grid[1][0].rowspan === 2
      && snap.grid[1][0].colspan === 2 && snap.covered === 3, "反向删除后恢复原合并结构");

    saved = await waitTableShape(3, 3);
    meta = tableMetaFrom(saved);
    assert(meta && meta.merges.length === 1 && meta.merges[0].r === 1 && meta.merges[0].c === 0
      && meta.merges[0].rs === 2 && meta.merges[0].cs === 2, "反向删除后的合并元数据已自动保存");
    await reopenReader();
    await clickTableCell(1, 0);
    await clickTableAction("split");
    snap = await tableSnapshot();
    const texts = snap.grid.flat().map(cell => cell.text);
    assert(snap.spans === 0 && snap.covered === 0 && snap.grid.every(row => row.length === 3),
      "拆分后完整三列网格恢复，无隐藏格");
    assert(["登录", "小王", "进行中", "文档", "小李", "未开始"].every(text => texts.indexOf(text) >= 0)
      && /<b|<strong/.test(snap.grid[1][0].html), "拆分后原单元格内容和粗体均未丢失");
    await waitTableShape(3, 3);
    await waitFor(`(async () => { const { API } = await import("./js/core/api.js");
      const d = await API.get("/api/req-docs/" + ${JSON.stringify(docId)});
      return (d && d.content || "").indexOf('"merges":[]') >= 0; })()`, "拆分结果自动保存", 20000);
    assert(true, "拆分结果已自动保存为空合并列表");

    await clickTableCell(2, 0);
    await clickTableAction("row-delete");
    snap = await tableSnapshot();
    assert(snap.rows === 2, "删除到只剩表头和一行正文");
    await clickTableCell(1, 0);
    let guards = await evaluate(`(() => { const m = document.querySelector("#reqDocReaderBody .hg-table-menu");
      return { row: m.querySelector('[data-action="row-delete"]').disabled,
        merge: m.querySelector('[data-action="merge"]').disabled,
        split: m.querySelector('[data-action="split"]').disabled }; })()`);
    assert(guards.row && guards.merge && guards.split, "最小行数及单格时删除行、合并、拆分均禁用");
    await clickTableAction("row-delete");
    snap = await tableSnapshot();
    assert(snap.rows === 2, "禁用态点击不会误删最后正文行");

    await clickTableCell(1, 2);
    await clickTableAction("col-delete");
    await clickTableCell(1, 1);
    await clickTableAction("col-delete");
    snap = await tableSnapshot();
    assert(snap.cols === 1 && snap.rows === 2 && snap.grid[1][0].text === "登录", "删除到最小一列且保留目标内容");
    await clickTableCell(1, 0);
    guards = await evaluate(`(() => { const m = document.querySelector("#reqDocReaderBody .hg-table-menu");
      return { row: m.querySelector('[data-action="row-delete"]').disabled,
        col: m.querySelector('[data-action="col-delete"]').disabled }; })()`);
    assert(guards.row && guards.col, "最小行列下两个删除入口都禁用");
    await clickTableAction("col-delete");
    snap = await tableSnapshot();
    assert(snap.cols === 1, "禁用态点击不会误删最后一列");
    await waitTableShape(2, 1);
    await reopenReader();
    snap = await tableSnapshot();
    assert(snap.rows === 2 && snap.cols === 1 && snap.grid[1][0].text === "登录",
      "最小表格自动保存并重开恢复");
    await shot("P-table-minimum");

    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await clickTableCell(1, 0);
    const narrow = await evaluate(`(() => {
      const menu = document.querySelector("#reqDocReaderBody .hg-table-menu");
      const r = menu.getBoundingClientRect();
      const table = document.querySelector("#reqDocReaderBody table");
      const body = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      const buttons = Array.from(menu.querySelectorAll("button")).map(b => b.getBoundingClientRect());
      return { left: r.left, right: r.right, viewport: innerWidth,
        overflow: document.documentElement.scrollWidth > innerWidth,
        buttonsInside: buttons.every(b => b.left >= 0 && b.right <= innerWidth),
        fitted: Math.abs(table.getBoundingClientRect().width - body.getBoundingClientRect().width) <= 2,
        rowDelete: menu.querySelector('[data-action="row-delete"]').disabled,
        colDelete: menu.querySelector('[data-action="col-delete"]').disabled };
    })()`);
    assert(narrow.left >= 0 && narrow.right <= 390 && narrow.buttonsInside && !narrow.overflow && narrow.fitted,
      "390px 页面表格铺满、操作按钮全部在视口内：" + JSON.stringify(narrow));
    assert(narrow.rowDelete && narrow.colDelete, "390px 下最小行列保护仍生效");
    await shot("P-table-minimum-390");
    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  });

  assert(cdp.errors.length === 0, "整轮无页面 JavaScript 错误" + (cdp.errors.length ? "：" + cdp.errors.slice(0, 3).join(" | ") : ""));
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
