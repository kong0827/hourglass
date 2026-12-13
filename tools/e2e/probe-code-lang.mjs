/* 探针：文档「插入代码块后能否选语言」的现状取证
   只读探针，不改仓库文件。
   覆盖三套编辑形态：
     1 Vditor 新阅读（markdown 文档，就地编辑）
     2 SunEditor 老阅读（html 文档，整页编辑）
     3 Univer 整页编辑（univer 文档）
   输出：docs/audit/probes/code-lang-probe-2026-12-13/*.png + 断言结果 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = process.env.E2E_WS || "E2Ews01";
const LOGIN_USER = process.env.E2E_USER || "e2eowner";
const OUT = path.join(process.cwd(), "docs/audit/probes/code-lang-probe-2026-12-13");

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if (r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};

function findChrome() {
  for (const bin of [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)) {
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "code-lang-probe-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0, passed = 0;
const assert = (cond, msg, extra) => {
  if (!cond) { failed++; console.log("  FAIL " + msg + (extra ? "  => " + extra : "")); }
  else { passed++; console.log("  PASS " + msg + (extra ? "  => " + extra : "")); }
};
let call, evaluate, waitFor;
const shot = async name => {
  try { await evaluate(`(() => { document.getAnimations().forEach(a => { try { a.finish(); } catch (e) {} }); return true; })()`); } catch (e) { }
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = path.join(OUT, name + ".png");
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

const PREFIX = "E2E代码语言探针";
const testDocIds = () => (spawnSync(MYSQL[0], MYSQL.slice(1).concat(
  `SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${PREFIX}%'`),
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

/* 造三篇文档：markdown / html / univer 各一 */
const seedDocs = () => {
  const mk = (format, title, content) => {
    const id = "E2Elang" + Math.random().toString(36).slice(2, 12);
    sql(`INSERT INTO requirement_doc (id, workspace_id, title, doc_type, content, format, status, visibility, owner_user_id, created_at, updated_at)
      VALUES ('${id}', '${WS}', '${title}', 'other', ${sql.escape ? sql.escape(content) : "'" + content.replace(/'/g, "''") + "'"}, '${format}', 'draft', 'team', '${LOGIN_USER}', NOW(), NOW())`);
    return id;
  };
  return {
    markdown: mk("markdown", PREFIX + "-md", "第一段 Markdown\n\n```js\nconst a = 1;\n```\n\n末段。"),
    html: mk("html", PREFIX + "-html", "<p>第一段 HTML</p><pre><code class=\"language-js\">const a = 1;</code></pre><p>末段。</p>"),
    univer: mk("univer", PREFIX + "-univer", "<p>第一段 Univer</p>")
  };
};

try {
  wipeDocs();
  const docs = seedDocs();
  console.log("文档：" + JSON.stringify(docs));

  let version = null;
  for (let i = 0; i < 50 && !version; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch (e) { await sleep(200); }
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

  /* 登录 */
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
  if (curWs !== WS) {
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "切换空间", 20000);
  }
  console.log("\n[环境] 登录完成，空间 " + curWs);

  /* ---------- 形态 1：Vditor 新阅读（markdown） ---------- */
  console.log("\n=== 形态1 Vditor 新阅读（markdown 文档）===");
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docs.markdown) + "&view=read" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "进入需求页", 20000);
  await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
  await sleep(600);
  const tabs = await evaluate(`(() => Array.prototype.map.call(document.querySelectorAll("#reqDocListPage [data-rdmode]"),
    b => b.dataset.rdmode + (b.getAttribute("aria-selected") === "true" ? "*" : "")).join(","))()`);
  console.log("  页签：" + tabs);
  await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]'); if (b) b.click(); return true; })()`);
  await sleep(500);
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(docs.markdown)}, -1)); true`);
  await waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    return !!el && el.textContent.indexOf("第一段") >= 0; })()`, "Vditor 正文渲染", 25000);
  await shot("01-vditor-read");

  /* 代码块 DOM 形态 */
  const vdCodeDom = await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset");
    const blocks = Array.prototype.map.call(el.querySelectorAll('.vditor-wysiwyg__block[data-type="code-block"]'), b => ({
      html: b.outerHTML.slice(0, 300), text: b.textContent.slice(0, 60)
    }));
    return { blocks, hasCode: !!el.querySelector("pre"), hasLangSelect: !!el.querySelector("select"),
      preClass: (el.querySelector("pre") || {}).className || "" };
  })()`);
  console.log("  代码块 DOM：" + JSON.stringify(vdCodeDom).slice(0, 700));

  /* 双击进就地编辑 */
  const pt = await evaluate(`(() => {
    const p = document.querySelector("#reqDocReaderBody .rrd-vditor .vditor-reset p");
    if (!p) return null; const r = p.getBoundingClientRect();
    return { x: r.left + Math.min(30, r.width / 2), y: r.top + Math.min(10, r.height / 2) };
  })()`);
  for (const count of [1, 2]) {
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: pt.x, y: pt.y, button: "left", buttons: 1, clickCount: count });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: pt.x, y: pt.y, button: "left", buttons: 0, clickCount: count });
  }
  await waitFor(`(() => { const b = document.getElementById("reqDocReaderBody");
    return b.classList.contains("rrd-vditor-edit") || b.classList.contains("rrd-live"); })()`, "进入就地编辑", 20000);
  await sleep(800);
  await shot("02-vditor-edit");

  /* 工具条里的代码块按钮 */
  const vdToolbar = await evaluate(`(() => {
    const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar") ||
      document.querySelector("#reqDocReaderBody .rrd-toolbar");
    if (!tb) return { found: false };
    const code = tb.querySelector('[data-type="code"]');
    const r = code ? code.getBoundingClientRect() : null;
    return { found: true, codeBtn: !!code, rect: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width } : null,
      items: Array.prototype.map.call(tb.querySelectorAll("[data-type]"), b => b.dataset.type).join(",") };
  })()`);
  console.log("  工具条：" + JSON.stringify(vdToolbar).slice(0, 500));

  /* 点工具条代码块按钮后，看块内有没有语言入口 */
  if (vdToolbar.rect) {
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: vdToolbar.rect.x, y: vdToolbar.rect.y });
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x: vdToolbar.rect.x, y: vdToolbar.rect.y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: vdToolbar.rect.x, y: vdToolbar.rect.y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(1200);
    await shot("03-vditor-after-code-insert");
    const afterInsert = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .vditor-wysiwyg") ||
        document.querySelector("#reqDocReaderBody .vditor-reset");
      if (!el) return { err: "no root" };
      const blocks = Array.prototype.map.call(el.querySelectorAll('.vditor-wysiwyg__block[data-type="code-block"]'), b => ({
        text: b.textContent.slice(0, 40),
        codeClass: (b.querySelector("code") || {}).className || "",
        hasSelect: !!b.querySelector("select"),
        hasInput: !!b.querySelector("input")
      }));
      return { blocks, md: el.textContent.slice(0, 200) };
    })()`);
    console.log("  插入后：" + JSON.stringify(afterInsert).slice(0, 700));

    /* 点进代码块，看 Vditor 原生 popover 有没有语言输入 */
    const blk = await evaluate(`(() => {
      const el = document.querySelector("#reqDocReaderBody .vditor-wysiwyg") ||
        document.querySelector("#reqDocReaderBody .vditor-reset");
      if (!el) return null;
      const b = el.querySelector('.vditor-wysiwyg__block[data-type="code-block"]');
      if (!b) return null;
      const code = b.querySelector("code"); if (!code) return null;
      const r = code.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(code);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
      return { x: r.left + 10, y: r.top + 8 };
    })()`);
    if (blk) {
      await call("Input.dispatchMouseEvent", { type: "mousePressed", x: blk.x, y: blk.y, button: "left", buttons: 1, clickCount: 1 });
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: blk.x, y: blk.y, button: "left", buttons: 0, clickCount: 1 });
      await sleep(900);
      await shot("04-vditor-code-clicked");
      const pop = await evaluate(`(() => {
        const pop = document.querySelector(".vditor-wysiwyg__popover");
        const inputs = Array.prototype.map.call(document.querySelectorAll(".vditor-wysiwyg__popover input"), i => ({
          ph: i.placeholder, value: i.value, cls: i.className
        }));
        const hints = Array.prototype.map.call(document.querySelectorAll(".vditor-hint input"), i => ({ ph: i.placeholder }));
        return { popoverExists: !!pop, popoverDisplay: pop ? getComputedStyle(pop).display : null,
          popoverText: pop ? pop.textContent.slice(0, 120) : null, inputs, hints };
      })()`);
      console.log("  点块后浮层：" + JSON.stringify(pop).slice(0, 600));
    }
  }

  /* ---------- 形态 2：SunEditor 老阅读（html） ---------- */
  console.log("\n=== 形态2 SunEditor 老阅读（html 文档）===");
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docs.html) + "&view=read" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "进入需求页", 20000);
  await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
  await sleep(600);
  await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]'); if (b) b.click(); return true; })()`);
  await sleep(400);
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(docs.html)}, -1)); true`);
  await sleep(1500);
  await shot("05-html-read");
  const htmlRead = await evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody");
    return { cls: el.className, hasCodeBlock: !!el.querySelector(".code-block"),
      codeLang: (el.querySelector(".code-lang") || {}).textContent || null,
      preCls: (el.querySelector("pre") || {}).className || null };
  })()`);
  console.log("  HTML 文档阅读态：" + JSON.stringify(htmlRead));

  /* ---------- 形态 3：Univer 整页编辑 ---------- */
  console.log("\n=== 形态3 Univer 整页编辑（univer 文档）===");
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(docs.univer) + "&view=read" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.reqsLoaded)`, "进入需求页", 20000);
  await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
  await sleep(600);
  await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]'); if (b) b.click(); return true; })()`);
  await sleep(400);
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(docs.univer)}, -1)); true`);
  await sleep(1500);
  await shot("06-univer-read");
  const univerRead = await evaluate(`(() => {
    const el = document.getElementById("reqDocReaderBody");
    return { cls: el.className, hasCodebar: !!document.querySelector(".hg-codebar"),
      hasUniver: !!document.querySelector("#reqDocUniverBody, .univer-render-canvas") };
  })()`);
  console.log("  Univer 文档阅读态：" + JSON.stringify(univerRead));

  console.log("\n断言：" + passed + " 通过 / " + failed + " 失败");
  if (cdp.errors.length) console.log("页面错误：" + cdp.errors.slice(0, 5).join(" | "));
} catch (e) {
  failed++;
  console.log("ERROR " + e.message);
} finally {
  try { process.kill(-proc.pid); } catch (e) { }
  try { proc.kill("SIGKILL"); } catch (e) { }
}
process.exit(failed ? 1 : 0);
