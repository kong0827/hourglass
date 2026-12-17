/* 文档代码块标题栏（Vditor 新阅读）端到端验证
   覆盖：
     A 阅读态：每个代码块带一条标题栏（折叠 + 代码块 + 语言 + 复制 + 更多），贴块顶；
     B 编辑态：右键「插入代码块」后新块同样有标题栏，语言入口可用；
     C 点语言出语言表：全量语言 + 顶部搜索过滤；
     D 选语言写回 <code class="language-xx">，Markdown 往返保留语言；
     E 折叠 / 展开；
     F 「更多」= 代码块样式：字号 / 缩进宽度 / 自动换行 / 恢复默认，文档级并本机留存；
     G 自动保存后落库带 ```js；
     H 老阅读（html 文档）的语言标签不受影响；
     I 窄屏 390 标题栏可见且不出屏。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2E代码语言，按前缀清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = process.env.E2E_PREFIX || "E2E代码语言";
const OUT = path.join(process.cwd(), "docs/audit/probes/code-lang-e2e");

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if (r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};

function findChrome() {
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for (const bin of candidates) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw) {
    let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method === "Runtime.exceptionThrown") {
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 超时：" + method)), 30000);
      this.pending.set(id, {
        resolve: v => { clearTimeout(timer); resolve(v); },
        reject: e => { clearTimeout(timer); reject(e); }
      });
    });
  }
}

fs.mkdirSync(OUT, { recursive: true });
const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9700 + Math.floor(Math.random() * 200)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-code-lang-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg, extra) => {
  if (!cond) { failed++; console.log("  FAIL " + msg + (extra ? "  => " + extra : "")); }
  else console.log("  PASS " + msg + (extra ? "  => " + extra : ""));
};
let call, evaluate, waitFor;
const shot = async name => {
  try { await evaluate(`(() => { document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { } }); return true; })()`); } catch (e) { }
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = path.join(OUT, name + ".png");
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};
/* 真实鼠标点击：走命中测试，才算真的点得到 */
const clickAt = async (x, y) => {
  await call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
};

const testDocIds = () => (spawnSync(MYSQL[0], MYSQL.slice(1).concat(
  `SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`),
  { encoding: "utf8" }).stdout || "").trim().split("\n").filter(Boolean);
const wipeDocs = () => {
  const ids = testDocIds();
  if (!ids.length) return;
  const inList = ids.map(i => "'" + i + "'").join(",");
  sql(`DELETE FROM doc_favorite WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_share WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM req_doc_comment WHERE doc_id IN (${inList})`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_type='requirement_doc' AND entity_id IN (${inList})`);
  sql(`DELETE FROM requirement_doc WHERE id IN (${inList})`);
};
const docContent = id => sql(`SELECT content FROM requirement_doc WHERE id='${id}'`);

const seed = (format, title, content) => {
  const id = "E2Eclang" + Math.random().toString(36).slice(2, 12);
  sql(`INSERT INTO requirement_doc (id, workspace_id, title, doc_type, content, format, status, visibility, owner_user_id, created_at, updated_at)
    VALUES ('${id}', '${WS}', '${title}', 'other', '${content.replace(/'/g, "''")}', '${format}', 'draft', 'team', '${LOGIN_USER}', NOW(), NOW())`);
  return id;
};

let docId = null;
let htmlId = null;

try {
  wipeDocs();
  /* Markdown 文档里放一个没有语言的代码块：新阅读此前连语言入口都没有 */
  docId = seed("markdown", T_PREFIX + "-md", "第一段 Markdown\n\n```\nconst a = 1;\n```\n\n末段。");
  htmlId = seed("html", T_PREFIX + "-html", '<p>第一段 HTML</p><pre><code class="language-js">const a = 1;</code></pre><p>末段。</p>');
  console.log("文档：" + docId + " / " + htmlId);

  let version = null;
  for (let i = 0; i < 50 && !version; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch (e) { await sleep(200); }
  }
  if (!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  let target = null;
  for (let i = 0; i < 20 && !target; i++) {
    try { target = await cdp.send("Target.createTarget", { url: "about:blank" }); }
    catch (e) { await sleep(400); }
  }
  if (!target) throw new Error("创建标签页失败");
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); } catch (e) { }
  try { await cdp.send("Page.bringToFront", {}, sessionId); } catch (e) { }
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 15000) => {
    const deadline = Date.now() + timeout; let last;
    while (Date.now() < deadline) {
      try { last = await evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };

  /* ---------- 登录 ---------- */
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
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
  const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  if (curWs !== WS) {
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "切换空间", 20000);
  }
  console.log("[环境] 登录完成，空间 " + WS);

  /* ---------- 打开新阅读并进入就地编辑 ---------- */
  const openReaderInPage = async (id, waitExpr) => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
    await sleep(600);
    await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]');
      if (b) b.click(); return true; })()`);
    await sleep(400);
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await waitFor(waitExpr || `(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
      return !!el && el.textContent.indexOf("第一段") >= 0 && el.getBoundingClientRect().width > 0; })()`, "正文渲染", 25000);
    await sleep(800);
  };
  const openReader = async (id, waitExpr) => {
    await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(id) + "&view=read" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "进入需求页", 20000);
    await openReaderInPage(id, waitExpr);
  };
  const enterInline = async () => {
    const active = await evaluate(`(() => { const body = document.getElementById("reqDocReaderBody");
      return body.classList.contains("rrd-vditor-edit") || body.classList.contains("rrd-live"); })()`);
    if (!active) {
      const point = await evaluate(`(() => {
        const p = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset p");
        if (!p) return null;
        const r = p.getBoundingClientRect();
        return { x: r.left + Math.min(30, r.width / 2), y: r.top + Math.min(10, r.height / 2) };
      })()`);
      if (!point) throw new Error("找不到可双击的正文段落");
      for (const count of [1, 2]) {
        await call("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: count });
        await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: count });
      }
    }
    await waitFor(`(() => { const body = document.getElementById("reqDocReaderBody");
      return body.classList.contains("rrd-vditor-edit") || body.classList.contains("rrd-live"); })()`, "进入就地编辑", 20000);
    await sleep(800);
  };

  /* 页面内小工具：找代码块、找对应标题栏、按文字找菜单项 */
  const installHelpers = () => evaluate(`(() => {
    window.__hg = {
      blocks: () => Array.prototype.slice.call(document.querySelectorAll("#reqDocReaderBody .vditor-wysiwyg__block[data-type='code-block']")),
      barOf: (block) => {
        if (!block) return null;
        const r = block.getBoundingClientRect();
        const bars = Array.prototype.slice.call(document.querySelectorAll(".hg-vd-cbar"));
        let best = null, bd = 1e9;
        bars.forEach(x => { const xr = x.getBoundingClientRect();
          const d = Math.abs(xr.top - r.top) * 10 + Math.abs(xr.left - r.left);
          if (d < bd) { bd = d; best = x; } });
        return best;
      },
      rect: (el) => { if (!el) return null; const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height,
                 left: r.left, right: r.right, top: r.top, bottom: r.bottom }; },
      byText: (sel, txt) => {
        const els = Array.prototype.slice.call(document.querySelectorAll(sel));
        const el = els.filter(e => String(e.textContent || "").trim().indexOf(txt) >= 0)[0];
        return el ? window.__hg.rect(el) : null;
      },
      blockByText: (txt) => window.__hg.blocks().filter(b => String(b.textContent || "").indexOf(txt) >= 0)[0] || null
    };
    return true;
  })()`);
  await installHelpers();

  await openReader(docId);
  await installHelpers();

  /* ---------- A：阅读态标题栏 ---------- */
  const readBars = await evaluate(`(() => {
    const blocks = window.__hg.blocks();
    const bars = Array.prototype.slice.call(document.querySelectorAll(".hg-vd-cbar"));
    const first = blocks[0];
    const bar = window.__hg.barOf(first);
    if (!first || !bar) return { blocks: blocks.length, bars: bars.length };
    const br = first.getBoundingClientRect(), rr = bar.getBoundingClientRect();
    const langBtn = bar.querySelector(".hg-vd-cbar-lang");
    const more = bar.querySelector('[data-cb-act="more"]');
    return { blocks: blocks.length, bars: bars.length, hidden: bar.hidden,
      langText: bar.querySelector(".hg-vd-cbar-lang-name").textContent,
      langStatic: !!langBtn.classList.contains("is-static"), langDisabled: !!langBtn.disabled,
      moreHidden: !!(more && more.hidden),
      dTop: Math.round(rr.top - br.top), dLeft: Math.round(rr.left - br.left),
      dW: Math.round(rr.width - br.width), barH: Math.round(rr.height),
      hasFold: !!bar.querySelector(".hg-vd-cbar-fold"), hasCopy: !!bar.querySelector('[data-cb-act="copy"]') };
  })()`);
  assert(readBars.blocks === 1, "A1 找到代码块", JSON.stringify(readBars));
  assert(readBars.bars === readBars.blocks, "A2 每个代码块一条标题栏", JSON.stringify(readBars));
  assert(readBars.hidden === false, "A3 标题栏可见", JSON.stringify(readBars));
  assert(Math.abs(readBars.dTop) <= 2 && Math.abs(readBars.dLeft) <= 2 && Math.abs(readBars.dW) <= 2,
    "A4 标题栏与代码块对齐", JSON.stringify(readBars));
  assert(readBars.langText === "纯文本", "A5 标题栏写当前语言（纯文本）", String(readBars.langText));
  assert(readBars.hasFold && readBars.hasCopy, "A6 标题栏带折叠与复制", JSON.stringify(readBars));
  await shot("01-read-bar");

  /* ---------- B：编辑态 + 右键插入代码块 ---------- */
  await enterInline();
  const editState = await evaluate(`(() => {
    const bar = window.__hg.barOf(window.__hg.blocks()[0]);
    const langBtn = bar.querySelector(".hg-vd-cbar-lang");
    const more = bar.querySelector('[data-cb-act="more"]');
    return { static: langBtn.classList.contains("is-static"), disabled: !!langBtn.disabled, moreHidden: !!more.hidden };
  })()`);
  assert(editState.static === false && editState.disabled === false, "B1 编辑态语言入口可点", JSON.stringify(editState));
  assert(editState.moreHidden === false, "B2 编辑态显示「更多」", JSON.stringify(editState));

  const before = await evaluate(`window.__hg.blocks().length`);
  await evaluate(`(() => {
    const p = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset p");
    const r = p.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 6 }));
    return true;
  })()`);
  await sleep(400);
  const hasInsCode = await evaluate(`!!document.querySelector('#rrdCtxMenu [data-rrd-cm="ins-code"]')`);
  assert(hasInsCode, "B3 右键菜单有「插入代码块」");
  await evaluate(`(() => { const b = document.querySelector('#rrdCtxMenu [data-rrd-cm="ins-code"]'); if (b) b.click(); return true; })()`);
  await sleep(1000);
  const after = await evaluate(`window.__hg.blocks().length`);
  assert(after === before + 1, "B4 插入后多了一个代码块", before + " → " + after);
  const newBar = await evaluate(`(() => {
    const blocks = window.__hg.blocks();
    const bars = Array.prototype.slice.call(document.querySelectorAll(".hg-vd-cbar"));
    return { bars: bars.length, blocks: blocks.length };
  })()`);
  assert(newBar.bars === newBar.blocks, "B5 新块同样自带标题栏", JSON.stringify(newBar));
  await shot("03-after-insert");

  /* ---------- C：点语言出语言表 ---------- */
  const langBtnRect = await evaluate(`(() => {
    const block = window.__hg.blockByText("const a = 1;");
    const bar = window.__hg.barOf(block);
    if (!bar) return null;
    return window.__hg.rect(bar.querySelector(".hg-vd-cbar-lang"));
  })()`);
  assert(!!langBtnRect, "C1 语言按钮可点", JSON.stringify(langBtnRect));
  await clickAt(langBtnRect.x, langBtnRect.y);
  await sleep(600);
  const menuInfo = await evaluate(`(() => {
    const m = document.querySelector(".hg-vd-code-menu");
    if (!m) return null;
    const r = m.getBoundingClientRect();
    return { items: m.querySelectorAll(".req-code-list .menu-item").length,
      title: (m.querySelector(".menu-title") || {}).textContent || "",
      hasSearch: !!m.querySelector(".req-code-search input"),
      on: (m.querySelector(".menu-item.on") || {}).textContent || "",
      left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  })()`);
  assert(!!menuInfo, "C2 点语言出语言表");
  assert(menuInfo && menuInfo.hasSearch, "C3 语言表带搜索框");
  assert(menuInfo && menuInfo.items >= 100, "C4 语言表是全量目录", menuInfo ? menuInfo.items + " 项" : "");
  assert(menuInfo && menuInfo.title === "代码块语言", "C5 语言表标题", menuInfo ? menuInfo.title : "");
  await shot("04-lang-menu");

  /* ---------- C6：搜索过滤 ---------- */
  const filtered = await evaluate(`(() => {
    const m = document.querySelector(".hg-vd-code-menu");
    const input = m.querySelector(".req-code-search input");
    input.value = "java";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return Array.prototype.map.call(m.querySelectorAll(".req-code-list .menu-item"), b => b.textContent.trim());
  })()`);
  assert(Array.isArray(filtered) && filtered.length > 0 && filtered.length < 10, "C6 搜索过滤生效", JSON.stringify(filtered));

  /* ---------- D：选语言写回 class ---------- */
  const jsRect = await evaluate(`(() => {
    const m = document.querySelector(".hg-vd-code-menu");
    const items = Array.prototype.slice.call(m.querySelectorAll(".req-code-list .menu-item"));
    const target = items.filter(b => b.textContent.trim().indexOf("JavaScript") >= 0)[0];
    return target ? window.__hg.rect(target) : null;
  })()`);
  assert(!!jsRect, "D0 搜索结果里有 JavaScript", JSON.stringify(jsRect));
  if (jsRect) await clickAt(jsRect.x, jsRect.y);
  await sleep(800);
  const applied = await evaluate(`(() => {
    const block = window.__hg.blockByText("const a = 1;");
    const code = block.querySelector("pre.vditor-wysiwyg__pre > code");
    const prev = block.querySelector("pre.vditor-wysiwyg__preview > code");
    const bar = window.__hg.barOf(block);
    return { codeClass: code ? code.className : "",
      previewClass: prev ? prev.className : "",
      langText: bar ? bar.querySelector(".hg-vd-cbar-lang-name").textContent : "",
      menuGone: !document.querySelector(".hg-vd-code-menu"),
      hljs: !!window.hljs };
  })()`);
  assert(applied.codeClass.indexOf("language-js") >= 0, "D1 代码块写回 language-js", JSON.stringify(applied));
  assert(applied.langText === "JavaScript", "D2 标题栏显示新语言", String(applied.langText));
  assert(applied.previewClass.indexOf("language-js") >= 0, "D3 预览同步到新语言", String(applied.previewClass));
  assert(applied.menuGone === true, "D4 选完语言表自动收起", JSON.stringify(applied));
  console.log("  hljs 可用：" + applied.hljs);
  await shot("05-applied");

  /* ---------- E：折叠 / 展开 ---------- */
  const foldRect = await evaluate(`(() => {
    const block = window.__hg.blockByText("const a = 1;");
    const bar = window.__hg.barOf(block);
    return window.__hg.rect(bar.querySelector(".hg-vd-cbar-fold"));
  })()`);
  assert(!!foldRect, "E1 折叠按钮可点");
  await clickAt(foldRect.x, foldRect.y);
  await sleep(500);
  const collapsed = await evaluate(`(() => {
    const block = window.__hg.blockByText("const a = 1;");
    const pres = Array.prototype.slice.call(block.querySelectorAll("pre")).map(p => getComputedStyle(p).display);
    const bar = window.__hg.barOf(block);
    return { pres, h: Math.round(block.getBoundingClientRect().height),
      cls: block.className, barCollapsed: bar.classList.contains("is-collapsed") };
  })()`);
  assert(collapsed.pres.length === 2 && collapsed.pres.every(d => d === "none"), "E2 折叠后代码隐藏", JSON.stringify(collapsed));
  assert(collapsed.h <= 40, "E3 折叠后只剩一条标题栏", JSON.stringify(collapsed));
  assert(collapsed.barCollapsed === true, "E4 折叠按钮状态同步", JSON.stringify(collapsed));
  await shot("06-collapsed");
  await clickAt(foldRect.x, foldRect.y);
  await sleep(500);
  const expanded = await evaluate(`(() => {
    const block = window.__hg.blockByText("const a = 1;");
    const pres = Array.prototype.slice.call(block.querySelectorAll("pre")).map(p => getComputedStyle(p).display);
    return { pres, h: Math.round(block.getBoundingClientRect().height) };
  })()`);
  assert(expanded.pres.some(d => d !== "none") && expanded.h > 40, "E5 展开恢复", JSON.stringify(expanded));

  /* ---------- F：「更多」= 代码块样式 ---------- */
  const moreBtnRect = await evaluate(`(() => {
    const block = window.__hg.blockByText("const a = 1;");
    const bar = window.__hg.barOf(block);
    return window.__hg.rect(bar.querySelector('[data-cb-act="more"]'));
  })()`);
  assert(!!moreBtnRect, "F1 「更多」按钮在标题栏上", JSON.stringify(moreBtnRect));
  await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: moreBtnRect.x, y: moreBtnRect.y });
  await sleep(300);
  await clickAt(moreBtnRect.x, moreBtnRect.y);
  await sleep(600);
  const moreInfo = await evaluate(`(() => {
    const m = document.querySelector(".hg-vd-cbar-more");
    if (!m) return null;
    const rows = Array.prototype.slice.call(m.querySelectorAll(".hg-vd-cbar-row")).map(r => r.textContent.trim());
    return { title: (m.querySelector(".menu-title") || {}).textContent || "", rows,
      note: (m.querySelector(".menu-note") || {}).textContent || "",
      langGone: !document.querySelector(".hg-vd-code-menu") };
  })()`);
  assert(!!moreInfo, "F2 点「更多」出代码块样式菜单");
  assert(moreInfo && moreInfo.title === "代码块样式", "F3 菜单标题", moreInfo ? moreInfo.title : "");
  assert(moreInfo && moreInfo.rows.length >= 4, "F4 菜单有字号/缩进宽度/自动换行/恢复默认", JSON.stringify(moreInfo && moreInfo.rows));
  assert(moreInfo && moreInfo.note.indexOf("所有代码块") >= 0, "F5 注明作用范围", moreInfo ? moreInfo.note : "");
  assert(moreInfo && moreInfo.langGone === true, "F6 「更多」与语言表互斥", JSON.stringify(moreInfo));
  await shot("08-more-menu");

  /* 字号：字号 ▸ 大 */
  const sizeRow = await evaluate(`window.__hg.byText(".hg-vd-cbar-more .hg-vd-cbar-row", "字号")`);
  assert(!!sizeRow, "F7 「字号」行可点", JSON.stringify(sizeRow));
  if (sizeRow) await clickAt(sizeRow.x, sizeRow.y);
  await sleep(500);
  const subInfo = await evaluate(`(() => {
    const s = document.querySelector(".hg-vd-cbar-sub");
    if (!s) return null;
    const items = Array.prototype.slice.call(s.querySelectorAll(".menu-item")).map(i => i.textContent.trim());
    return { items, lg: window.__hg.byText(".hg-vd-cbar-sub .menu-item", "大") };
  })()`);
  assert(subInfo && subInfo.items.length === 3, "F8 字号子菜单三项", JSON.stringify(subInfo && subInfo.items));
  if (subInfo && subInfo.lg) await clickAt(subInfo.lg.x, subInfo.lg.y);
  await sleep(600);
  const sizeState = await evaluate(`(() => {
    const root = document.querySelector("#reqDocReaderBody .rrd-vditor");
    return { size: root ? root.getAttribute("data-hg-code-size") : null,
      tab: root ? root.getAttribute("data-hg-code-tab") : null,
      wrap: root ? root.getAttribute("data-hg-code-wrap") : null,
      stored: localStorage.getItem("hg.docCodeStyle.v1.${docId}") };
  })()`);
  assert(sizeState.size === "lg", "F9 字号切到「大」", JSON.stringify(sizeState));
  assert(sizeState.tab === "4" && sizeState.wrap === "1", "F10 默认缩进/换行不变", JSON.stringify(sizeState));
  assert(sizeState.stored && sizeState.stored.indexOf('"size":"lg"') >= 0, "F11 样式本机留存", String(sizeState.stored));

  /* 自动换行开关 */
  const moreBtnRect2 = await evaluate(`(() => {
    const block = window.__hg.blockByText("const a = 1;");
    const bar = window.__hg.barOf(block);
    return window.__hg.rect(bar.querySelector('[data-cb-act="more"]'));
  })()`);
  await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: moreBtnRect2.x, y: moreBtnRect2.y });
  await sleep(200);
  await clickAt(moreBtnRect2.x, moreBtnRect2.y);
  await sleep(500);
  const wrapRow = await evaluate(`window.__hg.byText(".hg-vd-cbar-more .hg-vd-cbar-row", "自动换行")`);
  assert(!!wrapRow, "F12 「自动换行」行可点", JSON.stringify(wrapRow));
  if (wrapRow) await clickAt(wrapRow.x, wrapRow.y);
  await sleep(500);
  const wrapState = await evaluate(`(() => {
    const root = document.querySelector("#reqDocReaderBody .rrd-vditor");
    return { wrap: root ? root.getAttribute("data-hg-code-wrap") : null,
      stored: localStorage.getItem("hg.docCodeStyle.v1.${docId}") };
  })()`);
  assert(wrapState.wrap === "0", "F13 自动换行关掉", JSON.stringify(wrapState));
  assert(wrapState.stored && wrapState.stored.indexOf('"wrap":false') >= 0, "F14 开关本机留存", String(wrapState.stored));
  /* 恢复默认 */
  const resetRow = await evaluate(`window.__hg.byText(".hg-vd-cbar-more .hg-vd-cbar-row", "恢复默认")`);
  if (resetRow) await clickAt(resetRow.x, resetRow.y);
  await sleep(500);
  const resetState = await evaluate(`(() => {
    const root = document.querySelector("#reqDocReaderBody .rrd-vditor");
    return { size: root ? root.getAttribute("data-hg-code-size") : null,
      wrap: root ? root.getAttribute("data-hg-code-wrap") : null };
  })()`);
  assert(resetState.size === "md" && resetState.wrap === "1", "F15 恢复默认", JSON.stringify(resetState));
  await shot("08-more-menu");

  /* ---------- G：Markdown 往返 + 自动保存落库 ---------- */
  const md = await evaluate(`(() => window.__hg.blocks().map(b => {
    const code = b.querySelector("pre.vditor-wysiwyg__pre > code");
    return (code ? code.className : "") + "::" + String(code ? code.textContent : "").trim().slice(0, 20);
  }).join(" || "))()`);
  console.log("  块状态：" + md);

  let saved = "";
  for (let i = 0; i < 60; i++) {
    saved = docContent(docId);
    if (saved.indexOf("```js") >= 0) break;
    await sleep(500);
  }
  assert(saved.indexOf("```js") >= 0, "G1 自动保存后落库带 ```js", saved.replace(/\n/g, "\\n").slice(0, 160));

  /* ---------- H：老阅读（html 文档）不受影响 ---------- */
  await openReader(htmlId, `(() => { const el = document.querySelector("#reqDocReaderBody");
    return !!el && el.textContent.indexOf("第一段") >= 0 && el.getBoundingClientRect().width > 0; })()`);
  const htmlLabel = await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody");
    const lab = el.querySelector(".code-lang");
    return { has: !!lab, text: lab ? lab.textContent.trim() : "" };
  })()`);
  assert(htmlLabel && htmlLabel.has && htmlLabel.text === "JavaScript", "H1 老阅读语言标签不受影响", JSON.stringify(htmlLabel));

  /* ---------- 窄屏 ---------- */
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await openReader(docId);
  await installHelpers();
  await enterInline();
  await sleep(600);
  const mBar = await evaluate(`(() => {
    const block = window.__hg.blockByText("const a = 1;");
    const bar = window.__hg.barOf(block);
    if (!bar) return null;
    const r = bar.getBoundingClientRect();
    return { hidden: bar.hidden, text: bar.querySelector(".hg-vd-cbar-lang-name").textContent,
      left: r.left, right: r.right, top: r.top, w: r.width };
  })()`);
  assert(mBar && mBar.hidden === false, "I1 窄屏标题栏可见", JSON.stringify(mBar));
  assert(mBar && mBar.left >= -1 && mBar.right <= 391, "I2 窄屏标题栏不出屏", JSON.stringify(mBar));
  await shot("09-mobile");
  await call("Emulation.clearDeviceMetricsOverride");

  /* ---------- 锁定阅读：只读形态下语言入口只读、「更多」隐藏 ---------- */
  await evaluate(`(() => { try { localStorage.setItem("ds.rrdReadLock", "1"); } catch (e) { } return true; })()`);
  await call("Page.navigate", { url: BASE + "/?rrdlock=1#/requirements?doc=" + encodeURIComponent(docId) + "&view=read" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "锁定态重载", 20000);
  await openReaderInPage(docId);
  await installHelpers();
  const lockedState = await evaluate(`(() => {
    const blocks = window.__hg.blocks();
    const bar = window.__hg.barOf(blocks[0]);
    if (!bar) return { bars: 0, blocks: blocks.length };
    const langBtn = bar.querySelector(".hg-vd-cbar-lang");
    const more = bar.querySelector('[data-cb-act="more"]');
    return { bars: document.querySelectorAll(".hg-vd-cbar").length, blocks: blocks.length,
      hidden: bar.hidden, langStatic: langBtn.classList.contains("is-static"),
      langDisabled: !!langBtn.disabled, moreHidden: !!(more && more.hidden) };
  })()`);
  assert(lockedState.bars === lockedState.blocks && lockedState.bars > 0, "J1 锁定后标题栏仍在", JSON.stringify(lockedState));
  assert(lockedState.langStatic && lockedState.langDisabled, "J2 锁定后语言入口只读", JSON.stringify(lockedState));
  assert(lockedState.moreHidden === true, "J3 锁定后隐藏「更多」", JSON.stringify(lockedState));
  await shot("10-locked");
  await evaluate(`(() => { try { localStorage.setItem("ds.rrdReadLock", "0"); } catch (e) { } return true; })()`);

  console.log("\n断言：" + (failed ? failed + " 项失败" : "全部通过"));
  if (cdp.errors.length) console.log("页面错误：" + cdp.errors.slice(0, 5).join(" | "));
} catch (e) {
  failed++;
  console.log("ERROR " + e.message);
} finally {
  /* 收尾清掉种子文档：留下的行会让别的套件「计数回基线」对不上 */
  try { wipeDocs(); } catch (e) { console.log("清理失败：" + e.message); }
  try { process.kill(-proc.pid); } catch (e) { }
  try { proc.kill("SIGKILL"); } catch (e) { }
}
process.exit(failed ? 1 : 0);
