/* 文档 AI 读前速览卡 E2E（波 2-3）
   覆盖：
     A 长文档打开自动生成速览卡：位于正文上方、解析列表、章节标签跳转与高亮、本机缓存命中、短文档跳过
     B 内容更新后缓存失效：重新打开重新请求并覆盖缓存；正文就地编辑保存后旧速览标过期、缓存清除、手动重新生成
     C 请求失败降级：错误卡片可重试，重试成功不占自动额度，不自动循环请求
     D 自动额度用完：不自动请求，给「AI 速览」胶囊，点击手动生成且不增加自动次数
     E 收起与重新展开：× 收起记入本机 dismiss 并显示胶囊，点胶囊直接展开缓存、不再请求
     F 能力不可用：能力关闭且无缓存时整块隐藏、不发请求
     G 1440 / 1024 / 390：加载态与就绪态截图、无横向溢出、卡片在视口内、按钮可命中
   数据：E2Eqk01（长文档）/ E2Eqk02（短文档），自建自清理，按精确 ID 删除。
   运行：
     E2E_BASE=http://127.0.0.1:8091/hourglass E2E_API_BASE=http://127.0.0.1:8090/hourglass \
     E2E_PORT=9589 node tools/e2e/doc-wave2-quick-summary.mjs
   AI 能力注册表与摘要接口在页面内 mock，不消耗模型额度。 */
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
const LONG_ID = "E2Eqk01";
const SHORT_ID = "E2Eqk02";
const LONG_TITLE = "读前速览样张";
const SHORT_TITLE = "读前速览短文";
const LONG_MD = [
  "# " + LONG_TITLE,
  "",
  "这是用于验证 AI 读前速览卡的正文第一段：介绍背景、目标与范围，说明为什么要在打开文档时自动给出一段简短的读前速览，帮助读者在开始细读之前先掌握全文结论与待办。",
  "",
  "为了让正文达到自动速览的字数门槛，这里再补充一段说明：速览内容来自现有摘要接口，结果缓存到本机，刷新看过的文档时不会再次消耗模型调用次数，看过的文档再次打开应当直接命中缓存。",
  "",
  "## 背景与目标",
  "",
  "背景与目标章节说明读前速览的定位：它只是只读草稿，不写正文、不改标题，读者扫一眼就能知道这篇文档讲了什么，再决定从哪个章节开始细读，也可以先看结论再回头核对原文。",
  "",
  "这一节再补充一些文字，保证正文总字数超过三百字，并且页面高度足够，点击速览里的章节标签时可以滚动到下方对应位置，同时页头与正文的间距、卡片宽度都与版心保持一致。",
  "",
  "## 实现要点",
  "",
  "实现要点章节：复用摘要接口，前端做本机缓存，内容更新后缓存失效并标记可能过期，请求失败时保留旧摘要并给出重试入口，能力不可用时隐藏整块入口，自动生成每天有次数上限。",
  "",
  "这一节位于文档下方，用来验证章节跳转与失败降级；最后再补一句收尾，让整篇文档在常见视口下可以滚动到按钮附近，便于检查交互、命中区域与窄屏换行，避免按钮被裁切或文字溢出屏幕。",
  ""
].join("\n");
const SHORT_MD = "# " + SHORT_TITLE + "\n\n这是一篇很短的文档，正文不足三百字，打开时不应出现读前速览卡，也不应发出摘要请求。\n";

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

function wipeFixtures(){
  for(const id of [LONG_ID, SHORT_ID]){
    mysql(`DELETE FROM doc_section WHERE doc_id='${id}'`);
    mysql(`DELETE FROM req_doc_comment WHERE doc_id='${id}'`);
    mysql(`DELETE FROM requirement_doc_history WHERE doc_id='${id}'`);
    mysql(`DELETE FROM work_activity WHERE entity_id='${id}'`);
    mysql(`DELETE FROM doc_visibility_member WHERE doc_id='${id}'`);
    mysql(`DELETE FROM requirement_doc WHERE id='${id}'`);
  }
}
function seedFixtures(){
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${LONG_ID}', '${WS}', NULL, '${sqlEsc(LONG_TITLE)}', 'other', '${sqlEsc(LONG_MD)}',
      'markdown', '读前速览', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${SHORT_ID}', '${WS}', NULL, '${sqlEsc(SHORT_TITLE)}', 'other', '${sqlEsc(SHORT_MD)}',
      'markdown', '短文', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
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

const QUICK_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__quick = { calls: [], fail: false, delay: null, seq: 0 };
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const USAGE = { totalTokens: 812, promptTokens: 620, completionTokens: 192, model: "mock-model", sourceLabel: "团队 AI" };
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    if(u.pathname === "/hourglass/api/ai/capabilities"){
      const capOff = localStorage.getItem("__e2eQuickCapOff") === "1";
      const caps = [
        { id: "reqdoc.summary", name: "生成摘要", summary: "按章节生成摘要",
          contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
          longRunning: true, resultKind: "markdown", available: !capOff,
          unavailableReason: capOff ? "「文档智能」能力已在本空间关闭，联系空间管理员开启" : null },
        { id: "reqdoc.ask", name: "提问文档", summary: "带引用回答",
          contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
          longRunning: false, resultKind: "answer", available: true },
        { id: "reqdoc.split", name: "拆成工作项", summary: "把文档拆成工作项草稿",
          contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: false,
          longRunning: true, resultKind: "task_draft", available: true },
        { id: "reqdoc.audit", name: "检查完成度", summary: "检查功能点覆盖",
          contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
          longRunning: true, resultKind: "audit", available: true },
        { id: "reqdoc.testcases", name: "生成测试用例", summary: "从文档生成测试用例草稿",
          contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: true,
          longRunning: true, resultKind: "testcase_draft", available: true },
        { id: "reqdoc.toc", name: "整理目录", summary: "读标题树提出移动建议",
          contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: true, requiresProject: false,
          longRunning: true, resultKind: "toc_plan", available: true },
        { id: "reqdoc.comment_summary", name: "总结评论", summary: "总结评论的结论与待办",
          contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
          longRunning: true, resultKind: "markdown", available: true }
      ];
      return Promise.resolve(json({
        aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team", aiSourceName: "团队 AI",
        role: "owner", canWriteAnyProject: true, capabilities: caps
      }));
    }
    const sm = u.pathname.match(/^\\/hourglass\\/api\\/ai\\/reqdoc\\/([^/]+)\\/summary$/);
    if(sm){
      let body = {};
      try{ body = JSON.parse(init && init.body || "{}"); }catch(e){ body = {}; }
      window.__quick.calls.push({ docId: decodeURIComponent(sm[1]), body: body, t: Date.now() });
      const fail = !!window.__quick.fail || localStorage.getItem("__e2eQuickFail") === "1";
      const delay = window.__quick.delay != null ? window.__quick.delay
        : (Number(localStorage.getItem("__e2eQuickDelay")) || 400);
      if(fail){
        return new Promise(resolve => setTimeout(() => resolve(new Response(
          JSON.stringify({ code: 500, message: "AI 服务暂时不可用，请稍后重试" }),
          { status: 200, headers: { "content-type": "application/json; charset=utf-8" } })), delay));
      }
      return new Promise(resolve => setTimeout(() => {
        const n = ++window.__quick.seq;
        resolve(json({
          reqDocId: decodeURIComponent(sm[1]), reqDocTitle: "读前速览样张",
          summary: "- 核心结论：读前速览复用现有摘要接口，自动展示在正文上方（第 " + n + " 次生成）。\\n"
            + "- 缓存策略：按账号与空间缓存在本机，刷新看过的文档不再消耗额度。\\n"
            + "- 失败降级：保留旧摘要并给重试入口，内容更新后缓存失效并提示可能过期。",
          sections: [
            { slug: "s1", heading: "背景与目标", head: 1, quote: "" },
            { slug: "s2", heading: "实现要点", head: 2, quote: "" }
          ],
          truncated: false, usage: USAGE
        }));
      }, delay));
    }
    return window.__realFetch(url, init);
  };
})();`;

class Browser {
  constructor(name){
    this.name = name;
    this.port = Number(process.env.E2E_PORT || 9589);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-wave2-quick-" + name + "-"));
    this.proc = spawn(findChrome(), [
      "--headless=new", "--remote-debugging-port=" + this.port, "--user-data-dir=" + this.tmp,
      "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
    ], { stdio: "ignore" });
    this.errors = [];
    this.netErrors = [];
    this.id = 0;
    this.pending = new Map();
    this.shots = [];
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
    await this.call("Page.addScriptToEvaluateOnNewDocument", { source: QUICK_MOCK });
    await this.setViewport(1440, 900, false);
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
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1 &&
        String(r.url).indexOf("/api/attachments/") === -1) this.netErrors.push(r.status + " " + r.url);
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
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 超时：" + method)), 30000);
      this.pending.set(id, {
        resolve: v => { clearTimeout(timer); resolve(v); },
        reject: e => { clearTimeout(timer); reject(e); }
      });
    });
  }
  sleep(ms){ return sleep(ms); }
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
  async setViewport(width, height, mobile){
    await this.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: !!mobile });
    try{ await this.call("Emulation.setTouchEmulationEnabled", { enabled: !!mobile }); }catch(e){ /* noop */ }
    await this.sleep(300);
  }
  async mouseMove(x, y){
    await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.sleep(15);
  }
  async mouseClick(x, y, count = 1){
    await this.mouseMove(x, y);
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: count });
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: count });
    await this.sleep(50);
  }
  async key(key, code, vk, text, modifiers = 0){
    const base = { key, code, windowsVirtualKeyCode: vk || 0, nativeVirtualKeyCode: vk || 0, modifiers };
    if(text) base.text = text;
    await this.call("Input.dispatchKeyEvent", Object.assign({ type: "keyDown" }, base));
    await this.call("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, base, text ? {} : { text: undefined }));
    await this.sleep(60);
  }
  async end(){ await this.key("End", "End", 35); }
  async typeText(text){ await this.call("Input.insertText", { text }); await this.sleep(120); }
  async setNativeValue(sel, value, event = "input"){
    return this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return false;
      const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
      desc && desc.set ? desc.set.call(el, ${JSON.stringify(value)}) : (el.value = ${JSON.stringify(value)});
      el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
      return true; })()`);
  }
  async realClick(sel, opts = {}){
    const info = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return { missing: true };
      if(${opts.scroll !== false}) el.scrollIntoView({ block: "center", inline: "nearest" });
      return { found: true };
    })()`);
    if(!info || info.missing) throw new Error("找不到元素：" + sel);
    await this.sleep(opts.settle == null ? 160 : opts.settle);
    const pt = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return null;
      const r = el.getBoundingClientRect();
      if(r.width < 1 || r.height < 1) return { hidden: true, rect: { x: r.left, y: r.top, w: r.width, h: r.height } };
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height },
        hitOk: !!(hit && (hit === el || el.contains(hit))),
        hit: hit ? (hit.id || hit.className || hit.tagName) : "none" };
    })()`);
    if(!pt || pt.hidden) throw new Error("元素不可见或零尺寸：" + sel + " " + JSON.stringify(pt));
    await this.mouseClick(pt.x, pt.y);
    return pt;
  }
  async shot(name){
    try{ await this.evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
    const s = await this.call("Page.captureScreenshot", { format: "png" });
    const out = "/tmp/hg-wave2-quick-" + this.name + "-" + name + ".png";
    fs.writeFileSync(out, Buffer.from(s.data, "base64"));
    this.shots.push(out);
    console.log("  SHOT " + out);
  }
  async waitApp(){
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
    await this.sleep(700);
  }
  async login(user, pass){
    await this.call("Page.navigate", { url: BASE + "/login.html" });
    await this.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await this.evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pass)});
      return true; })()`);
    await this.realClick("#btnLogin");
    await this.waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成");
    await this.waitApp();
  }
  async reloadApp(){
    await this.call("Page.reload", { ignoreCache: true });
    await this.waitFor("document.readyState === 'complete' && document.body && document.body.dataset.view", "刷新完成", 25000);
    await this.waitApp();
  }
  async gotoRequirements(){
    await this.evaluate(`(() => { if(location.hash !== "#/requirements") location.hash = "#/requirements"; return true; })()`);
    await this.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 20000);
    await this.waitFor(`!!document.getElementById("reqDocSearch")`, "文档工具栏", 15000);
    await this.sleep(500);
  }
  async switchDocMode(mode){
    const sel = `#reqDocListPage [data-rdmode="${mode}"]`;
    await this.evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)});
      if(b) b.scrollIntoView({ block: "nearest", inline: "center" }); return true; })()`);
    await this.sleep(150);
    await this.realClick(sel, { scroll: false, settle: 120 });
    await this.waitFor(`(() => { const b = document.querySelector(${JSON.stringify(sel)});
      return !!(b && b.getAttribute("aria-selected") === "true"); })()`, "切换文档页签 " + mode, 6000);
    await this.sleep(450);
  }
  async openDocViaUi(id, title){
    await this.gotoRequirements();
    await this.switchDocMode("newread");
    await this.waitFor(`!!document.getElementById("reqDocSplitTree")`, "阅读目录就绪", 10000);
    await this.setNativeValue("#reqDocTreeSearch", title, "input");
    await this.waitFor(`(() => { const n = document.querySelector('#reqDocSplitTree [data-rs-doc=${JSON.stringify(id)}]');
      return !!(n && n.getBoundingClientRect().width > 0 && n.getBoundingClientRect().height > 0); })()`, "目录搜索到文档 " + title, 15000);
    await this.sleep(250);
    const pt = await this.evaluate(`(() => {
      const n = document.querySelector('#reqDocSplitTree [data-rs-doc=${JSON.stringify(id)}]');
      n.scrollIntoView({ block: "center" });
      const r = n.getBoundingClientRect();
      const x = r.left + Math.min(120, r.width / 2), y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, hitOk: !!(hit && (hit === n || n.contains(hit))), hit: hit ? (hit.className || hit.tagName) : "none" };
    })()`);
    await this.sleep(180);
    await this.mouseClick(pt.x, pt.y);
    await this.waitFor(`(() => { const t = document.querySelector(".rrd-title-text");
      const i = document.getElementById("rrdLiveTitle");
      return (t && t.textContent === ${JSON.stringify(title)}) || (i && i.value === ${JSON.stringify(title)}); })()`, "打开文档 " + title, 25000);
    await this.waitFor(`!!document.getElementById("reqDocReaderBody")`, "正文容器");
    await this.waitFor(`!!document.querySelector("#reqDocReaderBody [contenteditable='true']")`, "可编辑正文", 15000);
    await this.sleep(500);
  }
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}

let api = null, b = null;
let passed = 0, failed = 0;
const failures = [];
const ok2 = (cond, msg) => {
  if(cond){ passed++; console.log("  PASS " + msg); }
  else { failed++; failures.push(msg); console.log("  FAIL " + msg); }
};
const storeKey = `ds.rrdQuick.v1:${WS}:${OWNER_ID}`;
async function clearQuickStore(){
  await b.evaluate(`(() => { Object.keys(localStorage).filter(k => k.indexOf("ds.rrdQuick.v1:") === 0)
    .forEach(k => localStorage.removeItem(k)); return true; })()`);
}
async function readStore(){
  return b.evaluate(`(() => { try{ return JSON.parse(localStorage.getItem(${JSON.stringify(storeKey)}) || "null"); }
    catch(e){ return null; } })()`);
}
async function callsInfo(){
  return b.evaluate(`(() => { const q = window.__quick || { calls: [] };
    return { n: q.calls.length, calls: q.calls.map(c => ({ docId: c.docId, body: c.body })) }; })()`);
}
async function waitCardReady(timeout = 12000){
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card");
    return !!(c && c.querySelector(".rrd-quick-body")); })()`, "速览卡正文就绪", timeout);
}
async function waitSavedContent(needle, timeout = 20000){
  const deadline = Date.now() + timeout;
  let last = "";
  while(Date.now() < deadline){
    last = mysql(`SELECT content FROM requirement_doc WHERE id='${LONG_ID}'`);
    if(last.indexOf(needle) >= 0) return last;
    await sleep(250);
  }
  throw new Error("等待保存超时：" + needle + " 最后=" + last.slice(-80));
}
const quickDom = `(() => {
  const wrap = document.getElementById("rrdQuickWrap");
  const card = wrap && wrap.querySelector(".rrd-quick-card");
  const body = document.getElementById("reqDocReaderBody");
  const cr = card && card.getBoundingClientRect();
  const br = body && body.getBoundingClientRect();
  const hitOf = el => { if(!el) return false; const r = el.getBoundingClientRect();
    if(r.width < 1 || r.height < 1) return false;
    const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!(h && (h === el || el.contains(h))); };
  const q = el => wrap && wrap.querySelector(el);
  return {
    wrapHidden: !wrap || wrap.hidden,
    hasCard: !!card, loading: !!(card && card.classList.contains("loading")),
    error: !!(card && card.classList.contains("error")), stale: !!(card && card.classList.contains("stale")),
    bodyText: (q(".rrd-quick-body") || {}).textContent || "",
    lis: wrap ? wrap.querySelectorAll(".rrd-quick-body li").length : 0,
    secs: wrap ? Array.from(wrap.querySelectorAll(".rrd-quick-sec")).map(x => x.textContent) : [],
    meta: (q(".rrd-quick-meta") || {}).textContent || "",
    foot: (q(".rrd-quick-foot") || {}).textContent || "",
    errText: (q(".rrd-quick-error") || {}).textContent || "",
    pill: !!q(".rrd-quick-pill"), pillTitle: (q(".rrd-quick-pill") || {}).title || "",
    cardRect: cr ? { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, w: cr.width, h: cr.height } : null,
    bodyTop: br ? br.top : null,
    vw: innerWidth, vh: innerHeight,
    scrollW: document.documentElement.scrollWidth,
    xHit: hitOf(q(".rrd-quick-x")),
    regenHit: hitOf(q('.rrd-quick-foot [data-rrd-quick="regen"]')),
    copyHit: hitOf(q('.rrd-quick-foot [data-rrd-quick="copy"]')),
    pillHit: hitOf(q(".rrd-quick-pill")),
    retryHit: hitOf(q('.rrd-quick-error [data-rrd-quick="retry"]'))
  };
})()`;

try{
  wipeFixtures(); seedFixtures();
  api = makeApi(API_BASE, OWNER, PASS);
  await api.login();
  b = await new Browser("w2quick").start();
  await b.login(OWNER, PASS);
  const keyInfo = await b.evaluate(`import("./js/core/state.js").then(s => ({ uid: s.rt.currentUser && s.rt.currentUser.id,
    ws: window.CURRENT_WORKSPACE }))`);
  ok2(keyInfo && keyInfo.uid === OWNER_ID && keyInfo.ws === WS, "账号与空间就绪：" + JSON.stringify(keyInfo));

  console.log("\n[A 长文档自动生成、章节跳转、缓存命中与短文档跳过]");
  await clearQuickStore();
  await b.openDocViaUi(LONG_ID, LONG_TITLE);
  await waitCardReady();
  let dom = await b.evaluate(quickDom);
  let ci = await callsInfo();
  ok2(!dom.wrapHidden && dom.hasCard && !dom.loading && !dom.error, "打开长文档自动展示速览卡");
  ok2(ci.n === 1 && ci.calls[0].docId === LONG_ID, "自动发出 1 次摘要请求：" + JSON.stringify(ci.calls));
  ok2(ci.calls[0].body && Object.keys(ci.calls[0].body).length === 0, "自动请求不带额外要求：" + JSON.stringify(ci.calls[0].body));
  ok2(dom.bodyText.indexOf("核心结论") >= 0 && dom.lis === 3, "列表正文解析为 3 条：" + dom.lis);
  ok2(dom.secs.length === 2 && dom.secs[0] === "背景与目标" && dom.secs[1] === "实现要点", "章节标签渲染：" + JSON.stringify(dom.secs));
  ok2(dom.meta.indexOf("生成于") >= 0 && dom.foot.indexOf("不写正文") >= 0, "显示生成时间与只读说明：" + dom.meta);
  ok2(dom.cardRect && dom.bodyTop != null && dom.cardRect.bottom <= dom.bodyTop + 2, "速览卡位于正文上方：" + JSON.stringify({ cardBottom: dom.cardRect && dom.cardRect.bottom, bodyTop: dom.bodyTop }));
  ok2(dom.cardRect && Math.abs(dom.cardRect.left - 24) > 0 && dom.cardRect.left >= 0 && dom.cardRect.right <= dom.vw + 1, "卡片在视口内：" + JSON.stringify(dom.cardRect));
  ok2(dom.xHit && dom.regenHit && dom.copyHit, "关闭 / 重新生成 / 复制按钮可命中：" + JSON.stringify({ x: dom.xHit, regen: dom.regenHit, copy: dom.copyHit }));
  let store = await readStore();
  ok2(store && store.docs && store.docs[LONG_ID] && store.docs[LONG_ID].sig, "速览写入本机缓存");
  const sigA = store.docs[LONG_ID].sig;
  ok2(store.auto && store.auto.count === 1 && store.auto.day === store.auto.day && /^\d{4}-\d{2}-\d{2}$/.test(store.auto.day), "自动额度计数 1：" + JSON.stringify(store.auto));

  /* 章节标签跳转：给目标标题加闪烁并滚动 */
  const beforeScroll = await b.evaluate(`(() => { const el = document.getElementById("reqDocReader"); let n = el;
    while(n && n !== document.body){ if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n.scrollTop; n = n.parentElement; }
    return window.scrollY; })()`);
  await b.realClick("#rrdQuickWrap .rrd-quick-sec[data-rrd-quick-jump='2']", { scroll: false, settle: 80 });
  await b.sleep(200);
  const jump = await b.evaluate(`(() => { const f = document.querySelector("#reqDocReaderBody .rrd-flash");
    return { flash: f ? f.textContent : "", root: (() => { let n = document.getElementById("reqDocReader");
      while(n && n !== document.body){ if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n.scrollTop; n = n.parentElement; }
      return window.scrollY; })() }; })()`);
  ok2(jump.flash === "实现要点", "点击章节标签定位并高亮目标标题：" + JSON.stringify(jump));
  ok2(jump.root > beforeScroll, "点击章节标签后阅读位置下移：" + beforeScroll + "→" + jump.root);
  await b.evaluate(`(() => { let n = document.getElementById("reqDocReader");
    while(n && n !== document.body){ if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)){ n.scrollTop = 0; return true; } n = n.parentElement; }
    window.scrollTo(0, 0); return true; })()`);
  await b.sleep(150);

  await b.openDocViaUi(SHORT_ID, SHORT_TITLE);
  await b.sleep(900);
  dom = await b.evaluate(quickDom);
  ci = await callsInfo();
  ok2(dom.wrapHidden && !dom.hasCard && !dom.pill, "短文档不显示速览卡与胶囊");
  ok2(ci.n === 1, "短文档不发摘要请求：" + ci.n);

  await b.openDocViaUi(LONG_ID, LONG_TITLE);
  await waitCardReady();
  dom = await b.evaluate(quickDom);
  ci = await callsInfo();
  store = await readStore();
  ok2(ci.n === 1, "再次打开命中缓存不重复请求：" + ci.n);
  ok2(dom.meta.indexOf("本机缓存") >= 0, "缓存命中显示本机缓存时间：" + dom.meta);
  ok2(store.auto.count === 1, "缓存命中不消耗自动额度：" + store.auto.count);
  await b.shot("1440-ready");

  console.log("\n[B 内容更新缓存失效：重新打开重取 + 就地保存标过期]");
  mysql(`UPDATE requirement_doc SET content=CONCAT(content, '\\n\\n补充：内容更新后旧速览应失效并在重新打开时自动刷新。'), updated_at=NOW() WHERE id='${LONG_ID}'`);
  await b.reloadApp();
  await b.openDocViaUi(LONG_ID, LONG_TITLE);
  await waitCardReady();
  dom = await b.evaluate(quickDom);
  ci = await callsInfo();
  store = await readStore();
  ok2(ci.n === 1 && ci.calls[0].docId === LONG_ID, "内容更新后重新打开重新请求：" + ci.n);
  ok2(dom.bodyText.indexOf("第 1 次生成") >= 0, "展示新生成的速览：" + dom.bodyText.slice(0, 36));
  ok2(store && store.docs[LONG_ID] && store.docs[LONG_ID].sig !== sigA, "缓存签名已更新并覆盖");
  ok2(store.auto.count === 2, "本次自动刷新计入额度：" + store.auto.count);
  ok2(dom.error === false && !dom.stale, "新速览无错误无过期标记");

  /* 就地编辑保存：旧速览标过期、缓存清除、手动重新生成 */
  const typed = "补充改写一句话验证缓存失效。";
  const para = await b.evaluate(`(() => { const ps = document.querySelectorAll("#reqDocReaderBody .vditor-reset p");
    const p = ps[ps.length - 1]; if(!p) return null; p.scrollIntoView({ block: "center" });
    const r = p.getBoundingClientRect(); return { x: r.right - 8, y: r.top + r.height / 2 }; })()`);
  ok2(!!para, "找到可编辑正文末尾段落");
  await b.mouseClick(para.x, para.y);
  await b.sleep(200);
  await b.end();
  await b.typeText(typed);
  await waitSavedContent(typed, 22000);
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card");
    return !!(c && c.classList.contains("stale") && c.querySelector(".rrd-quick-stale-tag")); })()`, "保存后速览标过期", 8000);
  dom = await b.evaluate(quickDom);
  store = await readStore();
  ok2(dom.stale && dom.meta.indexOf("内容已更新") >= 0, "就地保存后标记速览可能已过期：" + dom.meta);
  ok2(dom.bodyText.indexOf("第 1 次生成") >= 0, "过期时保留旧摘要内容");
  ok2(!store.docs[LONG_ID], "内容变化后旧缓存条目已清除");
  const callsBeforeRegen = (await callsInfo()).n;
  await b.realClick("#rrdQuickWrap .rrd-quick-foot [data-rrd-quick='regen']");
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card");
    return !!(c && !c.classList.contains("stale") && c.querySelector(".rrd-quick-body") && c.querySelector(".rrd-quick-body").textContent.indexOf("第 2 次生成") >= 0); })()`, "手动重新生成完成", 12000);
  ci = await callsInfo();
  store = await readStore();
  ok2(ci.n === callsBeforeRegen + 1, "重新生成发出 1 次请求：" + ci.n);
  ok2(store.auto.count === 2, "手动重新生成不占自动额度：" + store.auto.count);
  ok2(!!store.docs[LONG_ID] && !!store.docs[LONG_ID].sig, "重新生成后写回缓存");

  console.log("\n[C 请求失败降级与重试]");
  await clearQuickStore();
  await b.evaluate(`(() => { window.__quick.fail = true; window.__quick.delay = 150; return true; })()`);
  await b.openDocViaUi(SHORT_ID, SHORT_TITLE);
  await b.openDocViaUi(LONG_ID, LONG_TITLE);
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card.error"); return !!(c && c.querySelector(".rrd-quick-error")); })()`, "失败错误卡", 10000);
  dom = await b.evaluate(quickDom);
  ci = await callsInfo();
  ok2(dom.hasCard && dom.error && dom.errText.indexOf("AI 服务暂时不可用") >= 0, "失败展示紧凑错误卡：" + dom.errText);
  ok2(!dom.bodyText && dom.lis === 0, "失败时不显示伪造摘要");
  ok2(dom.retryHit, "失败卡重试按钮可命中");
  store = await readStore();
  ok2(store && store.auto && store.auto.count === 1, "自动失败尝试计入 1 次：" + JSON.stringify(store && store.auto));
  const callsBeforeRetry = ci.n;
  await b.shot("1440-error");
  await b.evaluate(`(() => { window.__quick.fail = false; return true; })()`);
  await b.realClick("#rrdQuickWrap .rrd-quick-error [data-rrd-quick='retry']");
  await waitCardReady();
  dom = await b.evaluate(quickDom);
  ci = await callsInfo();
  store = await readStore();
  ok2(ci.n === callsBeforeRetry + 1 && dom.error === false && dom.bodyText.indexOf("核心结论") >= 0, "重试成功渲染摘要");
  ok2(store.auto.count === 1, "手动重试不增加自动次数：" + store.auto.count);
  await b.sleep(700);
  ok2((await callsInfo()).n === callsBeforeRetry + 1, "失败不自动循环重试");

  console.log("\n[D 自动额度用完：胶囊手动生成]");
  await clearQuickStore();
  const dayNow = await b.evaluate(`(() => { const d = new Date(), p = n => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); })()`);
  await b.evaluate(`(() => { localStorage.setItem(${JSON.stringify(storeKey)}, JSON.stringify(
    { docs: {}, auto: { day: ${JSON.stringify(dayNow)}, count: 3 }, dismiss: {} })); return true; })()`);
  await b.openDocViaUi(SHORT_ID, SHORT_TITLE);
  const callsBeforeD = (await callsInfo()).n;
  await b.openDocViaUi(LONG_ID, LONG_TITLE);
  await b.waitFor(`!!document.querySelector("#rrdQuickWrap .rrd-quick-pill")`, "额度用完显示胶囊", 8000);
  await b.sleep(500);
  dom = await b.evaluate(quickDom);
  ci = await callsInfo();
  ok2(dom.pill && !dom.hasCard, "额度用完不自动展开卡片，只给胶囊");
  ok2(dom.pillTitle.indexOf("每天 3 次") >= 0, "胶囊提示额度原因：" + dom.pillTitle);
  ok2(ci.n === callsBeforeD, "额度用完不自动发请求：" + ci.n);
  await b.realClick("#rrdQuickWrap .rrd-quick-pill");
  await waitCardReady();
  dom = await b.evaluate(quickDom);
  store = await readStore();
  ci = await callsInfo();
  ok2(dom.hasCard && dom.bodyText.indexOf("核心结论") >= 0, "点胶囊手动生成速览");
  ok2(ci.n === callsBeforeD + 1, "手动生成发出 1 次请求");
  ok2(store.auto.count === 3, "手动生成不占自动额度：" + store.auto.count);

  console.log("\n[E 收起与重新展开]");
  const callsBeforeClose = ci.n;
  await b.realClick("#rrdQuickWrap .rrd-quick-x", { scroll: false });
  await b.waitFor(`!!document.querySelector("#rrdQuickWrap .rrd-quick-pill")`, "收起后显示胶囊", 6000);
  dom = await b.evaluate(quickDom);
  store = await readStore();
  ok2(!dom.hasCard && dom.pill, "点 × 收起卡片并显示胶囊");
  ok2(store.dismiss && store.dismiss[LONG_ID] === store.docs[LONG_ID].sig, "收起记录写入本机 dismiss");
  ok2((await callsInfo()).n === callsBeforeClose, "收起不触发新请求");
  await b.realClick("#rrdQuickWrap .rrd-quick-pill", { scroll: false });
  await b.sleep(300);
  dom = await b.evaluate(quickDom);
  store = await readStore();
  ci = await callsInfo();
  ok2(dom.hasCard && !dom.loading && dom.bodyText.indexOf("核心结论") >= 0, "点胶囊直接展开已有速览");
  ok2(ci.n === callsBeforeClose, "展开缓存不重复请求：" + ci.n);
  ok2(store.dismiss && !store.dismiss[LONG_ID], "展开后清除收起记录");

  console.log("\n[F 能力不可用整块隐藏]");
  await clearQuickStore();
  await b.evaluate(`(() => { localStorage.setItem("__e2eQuickCapOff", "1"); return true; })()`);
  await b.reloadApp();
  await b.openDocViaUi(LONG_ID, LONG_TITLE);
  await b.sleep(1200);
  dom = await b.evaluate(quickDom);
  ci = await callsInfo();
  ok2(dom.wrapHidden && !dom.hasCard && !dom.pill, "能力不可用且无缓存时整块隐藏");
  ok2(ci.n === 0, "能力不可用时不发摘要请求：" + ci.n);
  await b.evaluate(`(() => { localStorage.removeItem("__e2eQuickCapOff"); return true; })()`);

  console.log("\n[G 1440 / 1024 / 390 加载态与就绪态、溢出与可达]");
  await clearQuickStore();
  await b.evaluate(`(() => { localStorage.setItem("__e2eQuickDelay", "1400"); return true; })()`);
  await b.reloadApp();
  await b.openDocViaUi(LONG_ID, LONG_TITLE);
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card.loading"); return !!c; })()`, "加载态速览卡", 6000);
  const loadDom = await b.evaluate(quickDom);
  ok2(loadDom.loading && !!loadDom.meta && loadDom.meta.indexOf("正在生成") >= 0, "加载态提示正在生成：" + loadDom.meta);
  ok2(loadDom.cardRect && loadDom.cardRect.left >= 0 && loadDom.cardRect.right <= loadDom.vw + 1, "1440 加载态卡片在视口内");
  ok2(loadDom.scrollW <= loadDom.vw + 1, "1440 加载态无横向溢出：" + loadDom.scrollW + "/" + loadDom.vw);
  await b.shot("1440-loading");
  await waitCardReady(12000);
  await b.evaluate(`(() => { localStorage.removeItem("__e2eQuickDelay"); const el = document.getElementById("reqDocReader");
    let n = el; while(n && n !== document.body){ if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)){ n.scrollTop = 0; break; } n = n.parentElement; }
    window.scrollTo(0, 0); return true; })()`);
  await b.sleep(200);
  dom = await b.evaluate(quickDom);
  ok2(!dom.wrapHidden && dom.hasCard && dom.bodyText.indexOf("核心结论") >= 0, "加载完成展示摘要");
  ok2(dom.cardRect && dom.cardRect.left >= 0 && dom.cardRect.right <= 1440, "1440 就绪卡片在视口内：" + JSON.stringify(dom.cardRect));

  for(const [vw, vh, mobile] of [[1024, 768, false], [390, 844, true]]){
    await b.setViewport(vw, vh, mobile);
    await b.sleep(500);
    await b.evaluate(`(() => { const el = document.getElementById("reqDocReader"); let n = el;
      while(n && n !== document.body){ if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)){ n.scrollTop = 0; break; } n = n.parentElement; }
      window.scrollTo(0, 0); return true; })()`);
    await b.sleep(200);
    const info = await b.evaluate(quickDom);
    ok2(info.hasCard && !info.wrapHidden, vw + " 速览卡仍显示");
    ok2(info.scrollW <= info.vw + 1, vw + " 无页面横向溢出：" + info.scrollW + "/" + info.vw);
    ok2(info.cardRect && info.cardRect.left >= -1 && info.cardRect.right <= info.vw + 1, vw + " 卡片不出屏：" + JSON.stringify(info.cardRect));
    if(vw === 390){
      /* 窄屏卡片底部按钮可能在首屏下方：滚入视口后再核对命中 */
      await b.evaluate(`(() => { const f = document.querySelector("#rrdQuickWrap .rrd-quick-foot");
        f.scrollIntoView({ block: "center" }); return true; })()`);
      await b.sleep(250);
      const hit = await b.evaluate(quickDom);
      ok2(hit.scrollW <= hit.vw + 1, vw + " 滚动后仍无横向溢出：" + hit.scrollW + "/" + hit.vw);
      ok2(hit.xHit && hit.regenHit && hit.copyHit, vw + " 收起/重新生成/复制可命中：" + JSON.stringify({ x: hit.xHit, regen: hit.regenHit, copy: hit.copyHit }));
    }else{
      ok2(info.xHit && info.regenHit && info.copyHit, vw + " 收起/重新生成/复制可命中：" + JSON.stringify({ x: info.xHit, regen: info.regenHit, copy: info.copyHit }));
    }
    await b.shot(vw + "-ready");
  }

  console.log("\n结果：PASS " + passed + " / FAIL " + failed);
  if(failed) console.log("失败项：" + JSON.stringify(failures, null, 1));
  console.log("JS errors:", JSON.stringify(b.errors));
  console.log("netErrors:", JSON.stringify(b.netErrors));
  ok2(b.errors.length === 0, "页面无 JS 错误");
  ok2(b.netErrors.length === 0, "页面无网络错误");
}catch(e){
  console.error("PROBE ERROR", e.stack || e.message);
  failed++; failures.push("中断：" + e.message);
  console.log("结果（中断）：PASS " + passed + " / FAIL " + failed);
  if(b) console.log("JS errors:", JSON.stringify(b.errors), "netErrors:", JSON.stringify(b.netErrors));
}finally{
  try{ if(b) b.stop(); }catch(e){}
  try{ wipeFixtures(); }catch(e){}
}
