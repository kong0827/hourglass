/* 波 1 文档增强回归（隔离栈 8091/8090，E2Ews01，账号 e2eowner）
   A 内置模板扩充：接口返回 8 套内置（含会议纪要/接口文档/上线检查单），只读且 docType 正确
   B Markdown 选区浮条与工具条：下划线、背景高亮（选中浮条 / 工具条色板 / 选「无」清除）
   C 高亮块斜杠入口：五类选择器、插入 WARNING 块、保存落库与重载后渲染
   D 完整闭环：刷新后行内样式与高亮块仍在，正文无 JS 异常与 4xx/5xx */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8091/hourglass").replace(/\/+$/, "");
const API_BASE = process.env.E2E_API_BASE || "http://127.0.0.1:8090/hourglass";
const WS = "E2Ews01";
const OWNER = "e2eowner";
const OWNER_ID = "Ue2eowner01";
const PASS = process.env.E2E_PASS || "hourglassdemo";
const DOC_ID = "E2Ew1md01";
const DOC_TITLE = "波一 Markdown 格式样张";
const TARGET1 = "下划线与背景高亮";
const TARGET2 = "高亮块插入测试";

const MYSQL = ["/usr/local/mysql/bin/mysql", "--no-defaults", "-h", "127.0.0.1", "-P", "3307",
  "-u", "hourglass", "-phourglass123", "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
function mysql(q){
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
}
const sqlEsc = s => String(s).replace(/\\/g, "\\\\").replace(/'/g, "''");
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeApi(origin, user, pass){
  const cookies = new Map();
  const cookieHeader = () => Array.from(cookies.entries()).map(([k, v]) => k + "=" + v).join("; ");
  const xsrf = () => decodeURIComponent(cookies.get("XSRF-TOKEN") || "");
  async function req(method, p, body, opts = {}){
    const headers = Object.assign({ "Accept": "application/json" }, opts.headers || {});
    if(cookies.size) headers["Cookie"] = cookieHeader();
    if(method !== "GET") headers["X-XSRF-TOKEN"] = xsrf();
    let payload;
    if(body != null){
      if(opts.form){ headers["Content-Type"] = "application/x-www-form-urlencoded"; payload = body; }
      else { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
    }
    const res = await fetch(origin + p, { method, headers, body: payload, redirect: "manual" });
    const sc = typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie() : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")] : []);
    for(const line of sc){
      const pair = String(line).split(";")[0];
      const i = pair.indexOf("=");
      if(i > 0) cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    const text = await res.text();
    let json = null;
    try{ json = JSON.parse(text); }catch(e){ /* 非 JSON */ }
    if(json && json.code !== 0 && json.code !== undefined){
      throw new Error((opts.label || (method + " " + p)) + " 失败：" + (json.message || text.slice(0, 120)));
    }
    return json && json.data !== undefined ? json.data : json;
  }
  async function login(){
    await req("GET", "/api/health");
    return req("POST", "/api/auth/login",
      "username=" + encodeURIComponent(user) + "&password=" + encodeURIComponent(pass),
      { form: true, label: "登录 " + user });
  }
  return { req, login };
}

const docMd = [
  "# 波一样张标题",
  "",
  "这是波一样张正文，用来验证" + TARGET1 + "。",
  "",
  "第二段用于" + TARGET2 + "。",
  ""
].join("\n");

function wipeFixtures(){
  mysql(`DELETE FROM req_doc_comment WHERE doc_id='${DOC_ID}'`);
  mysql(`DELETE FROM requirement_doc_history WHERE doc_id='${DOC_ID}'`);
  mysql(`DELETE FROM work_activity WHERE entity_id='${DOC_ID}'`);
  mysql(`DELETE FROM doc_visibility_member WHERE doc_id='${DOC_ID}'`);
  mysql(`DELETE FROM requirement_doc WHERE id='${DOC_ID}'`);
}

function seedFixtures(){
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${DOC_ID}', '${WS}', NULL, '${sqlEsc(DOC_TITLE)}', 'other', '${sqlEsc(docMd)}',
      'markdown', '波一样张', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
}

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

class Browser {
  constructor(name){
    this.name = name;
    this.port = Number(process.env.E2E_PORT || 9518);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-wave1-" + name + "-"));
    this.proc = spawn(findChrome(), [
      "--headless=new", "--remote-debugging-port=" + this.port, "--user-data-dir=" + this.tmp,
      "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
    ], { stdio: "ignore" });
    this.errors = [];
    this.netErrors = [];
    this.id = 0;
    this.pending = new Map();
  }
  async start(){
    let ver = null;
    for(let i = 0; i < 60 && !ver; i++){
      try{ ver = await (await fetch(`http://127.0.0.1:${this.port}/json/version`)).json(); }
      catch(e){ await sleep(250); }
    }
    if(!ver) throw new Error("Chrome CDP 未就绪");
    this.ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((res, rej) => { this.ws.addEventListener("open", res); this.ws.addEventListener("error", rej); });
    this.ws.addEventListener("message", ev => this.onMessage(ev.data));
    const target = await this.send("Target.createTarget", { url: "about:blank" });
    const attached = await this.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    this.sid = attached.sessionId;
    for(const d of ["Page", "Runtime", "Log", "Network"]) await this.send(`${d}.enable`, {}, this.sid);
    try{ await this.send("Network.setBypassServiceWorker", { bypass: true }, this.sid); }catch(e){}
    return this;
  }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1) this.netErrors.push(r.status + " " + r.url);
    }else if(msg.method === "Page.javascriptDialogOpening"){
      this.send("Page.handleJavaScriptDialog", { accept: true }, msg.sessionId).catch(() => {});
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text) && !/Plugin version mismatch/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  call(method, params = {}){ return this.send(method, params, this.sid); }
  async evaluate(expr){
    const res = await this.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  }
  async waitFor(expr, label, timeout = 20000){
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await this.evaluate(expr); if(last) return last; }
      catch(e){ last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  }
  async sleep(ms){ await new Promise(r => setTimeout(r, ms)); }
  async shot(name){
    try{ await this.evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
    const s = await this.call("Page.captureScreenshot", { format: "png" });
    const out = "/tmp/hg-wave1-" + this.name + "-" + name + ".png";
    fs.writeFileSync(out, Buffer.from(s.data, "base64"));
    console.log("  SHOT " + out);
  }
  async login(user, pass){
    await this.call("Page.navigate", { url: BASE + "/login.html" });
    await this.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await this.evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pass)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await this.waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成");
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 25000);
    const curWs = await this.evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await this.evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await this.call("Page.navigate", { url: BASE + "/" });
      await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "切换空间", 25000);
      this.netErrors.length = 0;
    }
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "应用初始化", 25000);
    await this.evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded; })`, "应用初始化", 25000);
    await this.sleep(900);
  }
  async openDoc(id, title){
    await this.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await this.waitFor(`(() => { const t = document.querySelector(".rrd-title-text");
      const i = document.getElementById("rrdLiveTitle");
      return (t && t.textContent === ${JSON.stringify(title)}) || (i && i.value === ${JSON.stringify(title)}); })()`, "打开文档 " + title, 25000);
    await this.waitFor(`!!document.getElementById("reqDocReaderBody")`, "正文容器");
    await this.sleep(700);
  }
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };

/* 在 Vditor 正文里选中某段中的指定文字，并像真实划选一样在选区上松手弹出浮条 */
function selectTextExpr(target){
  return `(() => {
    const el = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset[contenteditable='true']")
      || document.querySelector("#reqDocReaderBody [contenteditable='true']");
    if(!el){ return { ok: false, why: "no-ce" }; }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while((n = walker.nextNode())){
      const i = n.textContent.indexOf(${JSON.stringify(target)});
      if(i >= 0){
        const r = document.createRange();
        r.setStart(n, i); r.setEnd(n, i + ${JSON.stringify(target)}.length);
        const sel = window.getSelection();
        sel.removeAllRanges(); sel.addRange(r);
        const rect = r.getBoundingClientRect();
        const host = n.parentElement;
        host.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true,
          clientX: Math.round(rect.left + rect.width / 2), clientY: Math.round(rect.bottom) }));
        return { ok: true, x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width) };
      }
    }
    return { ok: false, why: "text-not-found" };
  })()`;
}

function bodyStylesExpr(){
  return `(() => {
    const el = document.querySelector("#reqDocReaderBody [contenteditable='true']") || document.getElementById("reqDocReaderBody");
    const spans = Array.from(el.querySelectorAll("span[data-hg-style]")).map(s => ({
      text: s.textContent, style: s.getAttribute("style") || "",
      bg: getComputedStyle(s).backgroundColor,
      deco: getComputedStyle(s).textDecorationLine || getComputedStyle(s).textDecoration
    }));
    const chips = Array.from(el.querySelectorAll('code[data-type="html-inline"]')).map(c => c.textContent.replace(/\\u200b/g, ""));
    return { spans: spans, chips: chips };
  })()`;
}

let browser = null;
try{
  wipeFixtures();
  seedFixtures();
  console.log("波 1 文档增强回归\n  前端：" + BASE + "\n  接口：" + API_BASE);

  const apiOwner = makeApi(API_BASE, OWNER, PASS);
  await apiOwner.login();
  assert(true, "e2eowner API 登录成功");

  /* ==================== A 内置模板扩充 ==================== */
  console.log("\n[A] 内置模板 8 套");
  const templates = await apiOwner.req("GET", "/api/doc-templates?workspace=" + WS);
  const builtins = (templates || []).filter(t => t.builtin);
  const byId = {};
  builtins.forEach(t => { byId[t.id] = t; });
  console.log("  内置：" + builtins.map(t => t.id + "=" + t.name + "/" + t.docType).join(", "));
  assert(builtins.length === 8, "内置模板为 8 套（实际 " + builtins.length + "）");
  assert(byId["builtin:meeting"] && byId["builtin:meeting"].name === "会议纪要" &&
    /待办事项/.test(byId["builtin:meeting"].content || ""), "包含「会议纪要」模板与待办骨架");
  assert(byId["builtin:api"] && byId["builtin:api"].name === "接口文档" &&
    /接口列表/.test(byId["builtin:api"].content || ""), "包含「接口文档」模板与接口列表骨架");
  assert(byId["builtin:release"] && byId["builtin:release"].name === "上线检查单" &&
    /\[ \]/.test(byId["builtin:release"].content || ""), "包含「上线检查单」模板与检查项清单");
  assert(["meeting", "api", "release"].every(k => byId["builtin:" + k].docType === "other" &&
    byId["builtin:" + k].builtin === true && byId["builtin:" + k].editable === false && byId["builtin:" + k].deletable === false),
  "新增三套模板只读、不可删改且类型为 other");

  /* ==================== B Markdown 行内样式 ==================== */
  console.log("\n[B] Markdown 选区浮条与工具条：下划线与背景高亮");
  browser = await new Browser("main").start();
  await browser.login(OWNER, PASS);
  await browser.openDoc(DOC_ID, DOC_TITLE);

  const tools = await browser.evaluate(`(() => ({
    hlBtn: !!document.querySelector('[data-hg-tool="hg-hl"]'),
    colorBtn: !!document.querySelector('[data-hg-tool="hg-color"]'),
    underlineBtn: !!document.querySelector('[data-hg-tool="hg-underline"]')
  }))()`);
  assert(tools.hlBtn && tools.colorBtn && tools.underlineBtn, "工具条含下划线、文字颜色与背景高亮按钮");

  /* 选中第一段目标文字 → 浮条出现下划线与背景高亮入口 */
  let sel = await browser.evaluate(selectTextExpr(TARGET1));
  console.log("  select1=" + JSON.stringify(sel));
  assert(sel.ok, "成功划选第一段目标文字");
  await browser.waitFor(`(() => { const b = document.getElementById("rdeSelbar");
    return b && !b.hidden && !!b.querySelector('[data-rde-act="underline"]') && !!b.querySelector('[data-rde-act="hl"]'); })()`,
  "Markdown 选区浮条出现下划线与背景高亮");
  assert(true, "Markdown 选区浮条含下划线与背景高亮按钮");

  /* 点浮条下划线 */
  await browser.evaluate(`document.querySelector('#rdeSelbar [data-rde-act="underline"]').click(); true`);
  await browser.waitFor(`(() => {
    const s = Array.from(document.querySelectorAll("#reqDocReaderBody span[data-hg-style]"))
      .find(x => x.textContent.indexOf(${JSON.stringify(TARGET1)}) >= 0);
    const b = document.getElementById("rdeSelbar");
    const u = b && b.querySelector('[data-rde-act="underline"]');
    return !!(s && /underline/.test(s.getAttribute("style") || "") && b && !b.hidden &&
      u && u.classList.contains("is-on") && u.getAttribute("aria-pressed") === "true");
  })()`, "下划线生效且浮条刷新激活态");
  assert(true, "选区浮条下划线按钮呈激活态");
  let st1 = await browser.evaluate(bodyStylesExpr());
  const ulChips = st1.chips.filter(c => /^<\//.test(c) || /text-decoration\s*:\s*underline/i.test(c));
  assert(ulChips.length >= 2 && ulChips.some(c => /^<span\b/.test(c)) && ulChips.some(c => c === "</span>"),
    "下划线走内联样式芯片对（opening + closing chip）");
  assert(st1.spans.some(s => s.text.indexOf(TARGET1) >= 0 && /underline/.test(s.style)), "视觉层 span 应用了下划线样式");
  await browser.sleep(120);

  /* 点浮条高亮入口 → 色板 → 选蓝色 */
  await browser.evaluate(`document.querySelector('#rdeSelbar [data-rde-act="hl"]').click(); true`);
  const hlPop = await browser.evaluate(`(() => {
    const p = document.querySelector('#rdeSelbar [data-rde-pop="hl"]');
    return { open: !!(p && !p.hidden), count: p ? p.querySelectorAll("[data-rde-hl]").length : 0,
      hasBlue: !!(p && p.querySelector('[data-rde-hl="#D1E9FF"]')) };
  })()`);
  assert(hlPop.open && hlPop.count === 6 && hlPop.hasBlue, "选区浮条背景高亮色板展开且含 5 色 + 无");
  await browser.evaluate(`document.querySelector('#rdeSelbar [data-rde-hl="#D1E9FF"]').click(); true`);
  await browser.waitFor(`(() => {
    const s = Array.from(document.querySelectorAll("#reqDocReaderBody span[data-hg-style]"))
      .find(x => x.textContent.indexOf(${JSON.stringify(TARGET1)}) >= 0);
    return !!(s && getComputedStyle(s).backgroundColor === "rgb(209, 233, 255)" && /underline/.test(s.getAttribute("style") || ""));
  })()`, "背景高亮生效且保留原有下划线");
  st1 = await browser.evaluate(bodyStylesExpr());
  assert(st1.chips.some(c => /background-color\s*:\s*#D1E9FF/i.test(c) && /text-decoration\s*:\s*underline/i.test(c)),
    "同一芯片对合并保存下划线与背景高亮");
  assert(st1.spans.some(s => s.text.indexOf(TARGET1) >= 0 && /underline/.test(s.style) && /background-color/i.test(s.style)),
    "视觉层同时呈现下划线与蓝色背景");

  /* 工具条高亮色板：选第二段目标文字 → 点击工具条背景高亮 → 选绿色 → 再选「无」清除 */
  sel = await browser.evaluate(selectTextExpr(TARGET2));
  assert(sel.ok, "成功划选第二段目标文字");
  await browser.sleep(150);
  await browser.evaluate(`document.querySelector('[data-hg-tool="hg-hl"] button').click(); true`);
  const toolPop = await browser.evaluate(`(() => {
    const p = document.querySelector(".rde-toolpop");
    return { open: !!(p && !p.hidden && p.classList.contains("is-color")),
      count: p ? p.querySelectorAll('[data-hg-kind="hl"]').length : 0,
      hasGreen: !!(p && p.querySelector('[data-hg-kind="hl"][data-hg-val="#D1FADF"]')) };
  })()`);
  assert(toolPop.open && toolPop.count === 6 && toolPop.hasGreen, "工具条背景高亮色板展开且含 5 色 + 无");
  await browser.evaluate(`document.querySelector('.rde-toolpop [data-hg-kind="hl"][data-hg-val="#D1FADF"]').click(); true`);
  await browser.waitFor(`(() => {
    const s = Array.from(document.querySelectorAll("#reqDocReaderBody span[data-hg-style]"))
      .find(x => x.textContent.indexOf(${JSON.stringify(TARGET2)}) >= 0);
    return !!(s && getComputedStyle(s).backgroundColor === "rgb(209, 250, 223)");
  })()`, "工具条绿色背景高亮生效");
  await browser.waitFor(`(() => {
    const g = document.querySelector('[data-hg-tool="hg-hl"] .hg-hl-glyph');
    return !!(g && /D1FADF/i.test(g.style.getPropertyValue("--hg-hl") || ""));
  })()`, "工具条高亮图标同步");
  const glyph = await browser.evaluate(`(() => {
    const g = document.querySelector('[data-hg-tool="hg-hl"] .hg-hl-glyph');
    return g ? { v: g.style.getPropertyValue("--hg-hl"), bg: getComputedStyle(g).backgroundColor } : null;
  })()`);
  assert(glyph && /D1FADF/i.test(glyph.v || ""), "工具条高亮图标跟随当前选区色值（--hg-hl=" + (glyph && glyph.v) + "）");

  await browser.sleep(150);
  await browser.evaluate(`document.querySelector('[data-hg-tool="hg-hl"] button').click(); true`);
  await browser.sleep(100);
  await browser.evaluate(`document.querySelector('.rde-toolpop [data-hg-kind="hl"][data-hg-val=""]').click(); true`);
  await browser.waitFor(`(() => {
    const el = document.querySelector("#reqDocReaderBody [contenteditable='true']") || document.getElementById("reqDocReaderBody");
    const s = Array.from(el.querySelectorAll("span[data-hg-style]")).find(x => x.textContent.indexOf(${JSON.stringify(TARGET2)}) >= 0);
    return !s || !/background-color/i.test(s.getAttribute("style") || "");
  })()`, "选「无」清除背景高亮");
  const cleared = await browser.evaluate(bodyStylesExpr());
  assert(!cleared.chips.some(c => /D1FADF/i.test(c)), "清除后芯片对未来不再残留绿色高亮");

  /* ==================== C 高亮块斜杠入口 ==================== */
  console.log("\n[C] 高亮块五类选择与插入");
  const slashInfo = await browser.evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody [contenteditable='true']");
    if(!el) return { ok: false };
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n, target = null;
    while((n = walker.nextNode())){
      if(n.textContent.indexOf("第二段用于") >= 0){ target = n; break; }
    }
    if(!target) return { ok: false, why: "para" };
    const r = document.createRange();
    r.setStart(target, target.textContent.length); r.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(r);
    el.focus();
    target.parentElement.dispatchEvent(new KeyboardEvent("keydown",
      { key: "/", code: "Slash", bubbles: true, cancelable: true }));
    return { ok: true };
  })()`);
  assert(slashInfo.ok, "在段尾按 / 唤起斜杠菜单");
  await browser.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu");
    return !!(m && !m.hidden); })()`, "斜杠菜单打开");
  const slashItem = await browser.evaluate(`(() => {
    const m = document.getElementById("rdeSlashMenu");
    const btn = Array.from(m.querySelectorAll("[data-rds-i]"))
      .find(b => /高亮块/.test(b.textContent || ""));
    if(!btn) return { ok: false, text: m.textContent.slice(0, 200) };
    const desc = (btn.querySelector("small") || {}).textContent || "";
    btn.click();
    return { ok: true, desc: desc };
  })()`);
  console.log("  斜杠项：" + JSON.stringify(slashItem));
  assert(slashItem.ok && /提示、说明、重要、注意或警示/.test(slashItem.desc), "斜杠菜单含高亮块项并写明五类说明");

  await browser.waitFor(`(() => { const p = document.querySelector(".rde-toolpop.is-callout");
    return !!(p && !p.hidden && p.querySelectorAll("[data-rrd-callout]").length === 5); })()`, "高亮块类型选择器");
  const calloutOpts = await browser.evaluate(`Array.from(document.querySelectorAll(".rde-toolpop.is-callout [data-rrd-callout]"))
    .map(b => b.getAttribute("data-rrd-callout") + ":" + (b.querySelector("b") || {}).textContent)`);
  console.log("  选项：" + calloutOpts.join(", "));
  assert(calloutOpts.join(",") === "TIP:提示,NOTE:说明,IMPORTANT:重要,WARNING:注意,CAUTION:警示",
    "高亮块选择器提供五类（提示 / 说明 / 重要 / 注意 / 警示）");
  await browser.shot("callout-picker");
  await browser.evaluate(`document.querySelector('.rde-toolpop.is-callout [data-rrd-callout="WARNING"]').click(); true`);
  await browser.waitFor(`(() => {
    const el = document.querySelector("#reqDocReaderBody [contenteditable='true']") || document.getElementById("reqDocReaderBody");
    const c = Array.from(el.querySelectorAll('.callout')).find(x => /warning/i.test(x.getAttribute("data-subtype") || ""));
    return !!(c && /注意内容/.test(c.textContent || ""));
  })()`, "WARNING 高亮块渲染");
  assert(true, "选择「注意」后正文出现 WARNING 高亮块（含占位文字）");
  await browser.shot("callout-inserted");

  /* 等待自动保存落库 */
  let saved = null;
  for(let i = 0; i < 60; i++){
    const detail = await apiOwner.req("GET", "/api/req-docs/" + DOC_ID + "?workspace=" + WS);
    const c = detail && detail.content ? String(detail.content) : "";
    if(c.indexOf("[!WARNING]") >= 0 && c.indexOf("注意内容") >= 0 &&
      /text-decoration\s*:\s*underline/i.test(c) && /background-color\s*:\s*#D1E9FF/i.test(c)){
      saved = c; break;
    }
    await browser.sleep(250);
  }
  console.log("  落库片段：" + (saved ? saved.replace(/\n/g, "\\n").slice(0, 260) : "无"));
  assert(!!saved, "正文自动保存落库：含下划线 + 蓝色高亮芯片与 WARNING 高亮块");
  assert(saved && saved.indexOf("[!WARNING]") >= 0, "Markdown 保存为 > [!WARNING] 块语法");

  /* ==================== D 重载闭环 ==================== */
  console.log("\n[D] 重载后样式与高亮块仍在");
  await browser.call("Page.navigate", { url: BASE + "/" });
  await browser.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用重载", 25000);
  await browser.evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
  await browser.waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用重载", 25000);
  await browser.sleep(700);
  await browser.openDoc(DOC_ID, DOC_TITLE);
  await browser.waitFor(`(() => {
    const el = document.querySelector("#reqDocReaderBody [contenteditable='true']") || document.getElementById("reqDocReaderBody");
    return !!(el && Array.from(el.querySelectorAll('.callout')).some(x => /warning/i.test(x.getAttribute("data-subtype") || "")));
  })()`, "重载后高亮块渲染");
  const reLoaded = await browser.evaluate(bodyStylesExpr());
  const reSpan = reLoaded.spans.find(s => s.text.indexOf(TARGET1) >= 0);
  assert(!!reSpan && /underline/.test(reSpan.style) && reSpan.bg === "rgb(209, 233, 255)",
    "重载后第一段仍保留虚线下划线与蓝色背景");
  const reCallout = await browser.evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody [contenteditable='true']") || document.getElementById("reqDocReaderBody");
    const c = Array.from(el.querySelectorAll('.callout')).find(x => /warning/i.test(x.getAttribute("data-subtype") || ""));
    return c ? { text: c.textContent.trim(), subtype: c.getAttribute("data-subtype"),
      bg: getComputedStyle(c).backgroundColor, border: getComputedStyle(c).borderLeftColor } : null;
  })()`);
  console.log("  callout=" + JSON.stringify(reCallout));
  assert(reCallout && /注意内容/.test(reCallout.text) && reCallout.bg !== "rgba(0, 0, 0, 0)",
    "重载后 WARNING 高亮块带对应底色与文字");
  await browser.shot("reload");

  console.log("\n异常：" + (browser.errors.length ? JSON.stringify(browser.errors.slice(0, 5)) : "无"));
  assert(browser.errors.length === 0, "页面无 JS 异常");
  assert(browser.netErrors.length === 0, "无 4xx/5xx 资源请求" + (browser.netErrors.length ? "：" + JSON.stringify(browser.netErrors.slice(0, 4)) : ""));
  console.log("\n结果：" + (failed ? failed + " 项失败" : "全部通过"));
}catch(e){
  failed++;
  console.log("\n中断：" + e.message);
  if(browser) console.log("  页面异常：" + JSON.stringify(browser.errors.slice(0, 5)) + " 网络：" + JSON.stringify(browser.netErrors.slice(0, 5)));
}finally{
  if(browser){ try{ await browser.shot("fail"); }catch(e){} browser.stop(); }
  try{ wipeFixtures(); }catch(e){ console.log("清理失败：" + e.message); }
  process.exit(failed ? 1 : 0);
}
