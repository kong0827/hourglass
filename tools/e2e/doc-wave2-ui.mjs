/* 波 2 深度 UI 测试（隔离栈 8091/8090，E2Ews01，账号 e2eowner）
   用真实键鼠事件（CDP Input）与三视口（1440 / 1024 / 390）走查波 2 的三项改动：
     A 2-3 AI 读前速览卡：加载骨架与耗时、就绪卡版式与令牌、章节跳转高亮、收起为胶囊再展开、
       请求失败红条（文案干净、保留旧摘要）、打印隐藏
     B 2-1 Markdown 块手柄：悬停出现手柄与位置、焦点不抢、菜单版式与条目命中、Esc 关闭、
       移动鼠标后手柄消失、真实点击转换并 Cmd/Ctrl+Z 撤销
     C 2-2 图片浮条：点击图片出浮条、三个对齐按钮与激活态、题注输入与 Enter 提交、
       题注显示层、浮条/输入框可命中；保存后速览卡标过期并可重新生成
     D 1024 与 390 响应式：三项功能都不出屏、无横向溢出、按钮可命中；390 隐藏块手柄；
       速览胶囊在窄屏可点
   数据自建自清理（E2Ew2ui01），AI 能力与摘要接口在页面内 mock，不消耗模型额度。运行：
     E2E_BASE=http://127.0.0.1:8091/hourglass E2E_API_BASE=http://127.0.0.1:8090/hourglass \
     E2E_PORT=9592 node tools/e2e/doc-wave2-ui.mjs */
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
const DOC_ID = "E2Ew2ui01";
const DOC_TITLE = "波二 UI 综合样张";
const CAPTION = "图 1 综合示意";

const DOC_MD = [
  "# " + DOC_TITLE,
  "",
  "速览导语：这段正文用于验证 AI 读前速览卡与顶层块手柄。为了超过三百字门槛并让页面可以滚动，这里补充一段说明文字，介绍读前速览会在打开文档时自动出现在正文上方，帮助读者先看结论与要点，再决定从哪个章节开始细读，省去从头翻找的时间。",
  "",
  "![波二示意图](/hourglass/images/foot-board.png)",
  "",
  "## 背景与目标",
  "",
  "背景与目标章节：正文需要足够长，保证页面高度超过一屏，便于检查速览卡、块手柄与图片浮条在滚动后的位置与命中区域。这里继续补充说明：卡片、菜单与浮条都应当在可视区域内完整显示，不能被视口裁切，也不能造成页面横向溢出，窄屏下文字要能自然换行。",
  "",
  "## 实现要点",
  "",
  "实现要点章节：这里再写一段足够长的说明，确认章节标签点击后可以滚动到对应的标题并出现高亮反馈，同时测试在窄屏视口下卡片底部按钮仍然可以滚动到并点击，按钮文字与分隔线不会互相挤压重叠，浮条里的题注输入框也留有足够宽度。",
  "",
  "- 列表项一：准备",
  "- 列表项二：执行",
  "",
  "> 引用段落：用于验证块菜单可操作范围。",
  "",
  "结尾段落：用于验证段落块转换与撤销恢复。",
  ""
].join("\n");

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
  mysql(`DELETE FROM doc_section WHERE doc_id='${DOC_ID}'`);
  mysql(`DELETE FROM req_doc_comment WHERE doc_id='${DOC_ID}'`);
  mysql(`DELETE FROM requirement_doc_history WHERE doc_id='${DOC_ID}'`);
  mysql(`DELETE FROM work_activity WHERE entity_id='${DOC_ID}'`);
  mysql(`DELETE FROM doc_visibility_member WHERE doc_id='${DOC_ID}'`);
  mysql(`DELETE FROM requirement_doc WHERE id='${DOC_ID}'`);
}
function seedFixtures(){
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${DOC_ID}', '${WS}', NULL, '${sqlEsc(DOC_TITLE)}', 'other', '${sqlEsc(DOC_MD)}',
      'markdown', '波二 UI 综合样张', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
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
      const caps = [
        { id: "reqdoc.summary", name: "生成摘要", summary: "按章节生成摘要",
          contexts: ["reqdoc.reader", "reqdoc.editor"], requiresWrite: false, requiresProject: false,
          longRunning: true, resultKind: "markdown", available: true },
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
      const fail = !!window.__quick.fail;
      const delay = window.__quick.delay != null ? window.__quick.delay : 400;
      if(fail){
        return new Promise(resolve => setTimeout(() => resolve(new Response(
          JSON.stringify({ code: 500, message: "AI 服务暂时不可用，请稍后重试" }),
          { status: 200, headers: { "content-type": "application/json; charset=utf-8" } })), delay));
      }
      return new Promise(resolve => setTimeout(() => {
        const n = ++window.__quick.seq;
        resolve(json({
          reqDocId: decodeURIComponent(sm[1]), reqDocTitle: DOC_TITLE_MOCK,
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
})();`.replace("DOC_TITLE_MOCK", JSON.stringify(DOC_TITLE));

class Browser {
  constructor(name){
    this.name = name;
    this.port = Number(process.env.E2E_PORT || 9592);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-wave2-ui-" + name + "-"));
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
    await this.sleep(320);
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
  async escape(){ await this.key("Escape", "Escape", 27); }
  async enter(){ await this.key("Enter", "Enter", 13); }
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
    await this.sleep(opts.settle == null ? 180 : opts.settle);
    const pt = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return null;
      const r = el.getBoundingClientRect();
      if(r.width < 1 || r.height < 1) return { hidden: true, rect: { x: r.left, y: r.top, w: r.width, h: r.height } };
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, hitOk: !!(hit && (hit === el || el.contains(hit))),
        hit: hit ? (hit.id || hit.className || hit.tagName) : "none" };
    })()`);
    if(!pt || pt.hidden) throw new Error("元素不可见或零尺寸：" + sel + " " + JSON.stringify(pt));
    await this.mouseClick(pt.x, pt.y);
    return pt;
  }
  async shot(name, opts = {}){
    if(!opts.keepAnim){
      try{ await this.evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
    }
    const s = await this.call("Page.captureScreenshot", { format: "png" });
    const out = "/tmp/hg-wave2-ui-" + this.name + "-" + name + ".png";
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
      return { x: r.left + Math.min(120, r.width / 2), y: r.top + r.height / 2 };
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
  async scrollTop(){
    await this.evaluate(`(() => { let n = document.getElementById("reqDocReader");
      while(n && n !== document.body && n !== document.documentElement){
        if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)){ n.scrollTop = 0; }
        n = n.parentElement; }
      window.scrollTo(0, 0); return true; })()`);
    await this.sleep(200);
  }
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}

let api = null, b = null;
let passed = 0, failed = 0;
const failures = [];
const ok = (cond, msg) => {
  if(cond){ passed++; console.log("  PASS " + msg); }
  else { failed++; failures.push(msg); console.log("  FAIL " + msg); }
};
const note = msg => console.log("  NOTE " + msg);

const rrect = r => r ? { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.w != null ? r.w : r.width), h: Math.round(r.h != null ? r.h : r.height) } : null;
const withinX = (r, vw) => !!r && r.left >= -1 && r.right <= vw + 1;
const withinView = (r, vw, vh) => !!r && r.left >= -1 && r.right <= vw + 1 && r.top >= -1 && r.bottom <= vh + 1;

async function clearQuickStore(){
  await b.evaluate(`(() => { Object.keys(localStorage).filter(k => k.indexOf("ds.rrdQuick.v1:") === 0)
    .forEach(k => localStorage.removeItem(k)); return true; })()`);
}
async function callsInfo(){
  return b.evaluate(`(() => { const q = window.__quick || { calls: [] };
    return { n: q.calls.length, calls: q.calls.map(c => ({ docId: c.docId, body: c.body })) }; })()`);
}
async function waitQuickReady(expectText){
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card");
    if(!c || c.classList.contains("loading")) return false;
    const body = c.querySelector(".rrd-quick-body");
    if(!body) return false;
    return ${JSON.stringify(expectText || "")}.length === 0 || body.textContent.indexOf(${JSON.stringify(expectText || "")}) >= 0; })()`,
  "速览卡就绪" + (expectText ? "（" + expectText + "）" : ""), 15000);
}
async function waitEditorReady(){
  await b.waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']")
    || document.querySelector("#reqDocReaderBody [contenteditable='true']");
    return !!(el && el.getBoundingClientRect().width > 0); })()`, "正文编辑器就绪", 20000);
  await b.sleep(400);
}
async function waitSaved(test, label, timeout = 20000){
  const deadline = Date.now() + timeout;
  let last = "";
  while(Date.now() < deadline){
    last = mysql(`SELECT content FROM requirement_doc WHERE id='${DOC_ID}'`);
    if(test(last)) return last;
    await sleep(280);
  }
  throw new Error("等待保存超时：" + label + "（最后：" + JSON.stringify(last.slice(-160)) + "）");
}

const QUICK_INFO = `(() => {
  const wrap = document.getElementById("rrdQuickWrap");
  const card = wrap && wrap.querySelector(".rrd-quick-card");
  const q = s => wrap && wrap.querySelector(s);
  const r = el => { if(!el) return null; const b = el.getBoundingClientRect();
    return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height }; };
  const hit = el => { if(!el) return false; const b = el.getBoundingClientRect();
    if(b.width < 1 || b.height < 1) return false;
    const h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!(h && (h === el || el.contains(h))); };
  const docBody = document.querySelector("#reqDocReaderBody .vditor-reset") || document.getElementById("reqDocReaderBody");
  const cs = card ? getComputedStyle(card) : null;
  const bodyEl = q(".rrd-quick-body");
  const bs = bodyEl ? getComputedStyle(bodyEl) : null;
  const ts = q(".rrd-quick-title") ? getComputedStyle(q(".rrd-quick-title")) : null;
  const ico = q(".rrd-quick-ico");
  const ics = ico ? getComputedStyle(ico) : null;
  const pill = q(".rrd-quick-pill");
  const scroller = (() => { let n = document.getElementById("reqDocReader");
    while(n && n !== document.body && n !== document.documentElement){
      if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n;
      n = n.parentElement; }
    return null; })();
  return {
    wrapHidden: !wrap || wrap.hidden, hasCard: !!card, classes: card ? card.className : "",
    loading: !!(card && card.classList.contains("loading")),
    error: !!(card && card.classList.contains("error")),
    stale: !!(card && card.classList.contains("stale")),
    title: (q(".rrd-quick-title") || {}).textContent || "",
    meta: (q(".rrd-quick-meta") || {}).textContent || "",
    bodyText: bodyEl ? bodyEl.textContent : "",
    lis: wrap ? wrap.querySelectorAll(".rrd-quick-body li").length : 0,
    secs: wrap ? Array.from(wrap.querySelectorAll(".rrd-quick-sec")).map(x => x.textContent) : [],
    foot: (q(".rrd-quick-foot") || {}).textContent || "",
    errText: (q(".rrd-quick-error") || {}).textContent || "",
    loadingText: (q(".rrd-quick-loading") || {}).textContent || "",
    skCount: wrap ? wrap.querySelectorAll(".rrd-quick-sk i").length : 0,
    spinner: !!q(".rrd-quick-spin"),
    pill: !!pill, pillRect: r(pill), pillHit: hit(pill),
    cardRect: r(card), wrapRect: r(wrap),
    wrapScrollW: wrap ? wrap.scrollWidth : 0, wrapClientW: wrap ? wrap.clientWidth : 0,
    cardScrollW: card ? card.scrollWidth : 0, cardClientW: card ? card.clientWidth : 0,
    docRect: r(docBody),
    style: cs ? { borderColor: cs.borderTopColor, borderStyle: cs.borderTopStyle,
      bgImage: cs.backgroundImage, bgColor: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius),
      shadow: cs.boxShadow } : null,
    bodyMaxH: bs ? parseFloat(bs.maxHeight) : 0, bodyOvY: bs ? bs.overflowY : "",
    titleFont: ts ? ts.fontSize : "", icoW: ico ? ico.getBoundingClientRect().width : 0,
    icoBg: ics ? ics.backgroundColor : "",
    xHit: hit(q(".rrd-quick-x")), copyHit: hit(q('.rrd-quick-foot [data-rrd-quick="copy"]')),
    regenHit: hit(q('.rrd-quick-foot [data-rrd-quick="regen"]')),
    retryHit: hit(q('.rrd-quick-error [data-rrd-quick="retry"]')),
    secHit: Array.from(wrap ? wrap.querySelectorAll(".rrd-quick-sec") : []).map(hit),
    vw: innerWidth, vh: innerHeight,
    scrollW: document.documentElement.scrollWidth,
    rootScrollTop: scroller ? scroller.scrollTop : window.scrollY
  };
})()`;

async function quickScrollTop(){
  await b.evaluate(`(() => { let n = document.getElementById("reqDocReader");
    while(n && n !== document.body && n !== document.documentElement){
      if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)){ n.scrollTop = 0; }
      n = n.parentElement; }
    window.scrollTo(0, 0);
    return true; })()`);
  await b.sleep(220);
}

const HANDLE_JS = `(() => {
  const h = document.getElementById("rdeBlockHandle");
  const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']")
    || document.querySelector("#reqDocReaderBody [contenteditable='true']");
  if(!h) return { exists: false };
  const cs = getComputedStyle(h);
  const r = h.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { exists: true, hidden: h.hidden, display: cs.display, visible: !h.hidden && cs.display !== "none" && r.width > 0,
    rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height },
    hitOk: !!(hit && (hit === h || h.contains(hit))), cursor: cs.cursor,
    bg: cs.backgroundColor, borderColor: cs.borderColor, radius: parseFloat(cs.borderTopLeftRadius),
    aria: h.getAttribute("aria-label"), title: h.title, vw: innerWidth, vh: innerHeight,
    hasEditor: !!el };
})()`;

async function hoverBlock(match){
  await b.evaluate(`(() => { const s = window.getSelection(); if(s) s.removeAllRanges(); return true; })()`);
  const found = await b.evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']")
      || document.querySelector("#reqDocReaderBody [contenteditable='true']");
    if(!el) return false;
    const list = Array.from(el.children).filter(n => (n.textContent || "").includes(${JSON.stringify(match)}));
    if(!list.length) return false;
    list[0].scrollIntoView({ block: "center", inline: "nearest" });
    return true; })()`);
  if(!found) throw new Error("找不到目标块：" + match);
  await b.sleep(280);
  const pt = await b.evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']")
      || document.querySelector("#reqDocReaderBody [contenteditable='true']");
    const list = Array.from(el.children).filter(n => (n.textContent || "").includes(${JSON.stringify(match)}));
    const blk = list[0]; if(!blk) return null;
    const r = blk.getBoundingClientRect();
    return { x: r.left + Math.min(60, Math.max(12, r.width / 3)), y: r.top + Math.min(Math.max(8, r.height / 2), 16),
      block: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height } };
  })()`);
  if(!pt) throw new Error("定位目标块失败：" + match);
  await b.mouseMove(pt.x, pt.y);
  await b.sleep(180);
  await b.mouseMove(pt.x + 1, pt.y + 1);
  await b.sleep(320);
  const h = await b.evaluate(HANDLE_JS);
  return { handle: h, block: pt.block, pt };
}

const MENU_INFO = `(() => {
  const m = document.getElementById("rdeBlockMenu");
  if(!m || m.hidden) return null;
  const r = m.getBoundingClientRect();
  const cs = getComputedStyle(m);
  const items = Array.from(m.querySelectorAll("[data-rde-bm]")).map(x => {
    const br = x.getBoundingClientRect();
    const hit = br.width > 0 ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2) : null;
    return { act: x.getAttribute("data-rde-bm"), label: (x.textContent || "").trim(), disabled: !!x.disabled,
      on: x.classList.contains("is-on"), w: br.width, h: br.height,
      hit: !!(hit && (hit === x || x.contains(hit))) };
  });
  return { rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height },
    scrollW: m.scrollWidth, clientW: m.clientWidth, scrollH: m.scrollHeight, clientH: m.clientHeight,
    bg: cs.backgroundColor, borderColor: cs.borderTopColor, radius: parseFloat(cs.borderTopLeftRadius),
    shadow: cs.boxShadow, role: m.getAttribute("role"), label: m.getAttribute("aria-label"),
    items, vw: innerWidth, vh: innerHeight };
})()`;

async function openBlockMenu(match){
  const hv = await hoverBlock(match);
  if(!hv.handle.visible) throw new Error("悬停未出现手柄：" + match + " " + JSON.stringify(hv.handle));
  await b.mouseClick(hv.handle.rect.left + hv.handle.rect.w / 2, hv.handle.rect.top + hv.handle.rect.h / 2);
  await b.waitFor(`(() => { const m = document.getElementById("rdeBlockMenu");
    return !!(m && !m.hidden && m.getBoundingClientRect().width > 0); })()`, "块菜单打开", 6000);
  await b.sleep(180);
  return hv;
}

const IMG_BAR_INFO = `(() => {
  const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
  const img = document.querySelector("#reqDocReaderBody img");
  const frame = document.querySelector("#reqDocReaderBody .hg-img-frame");
  const cap = document.querySelector("#reqDocReaderBody .hg-img-cap");
  if(!bar || !img) return null;
  const r = el => { if(!el) return null; const b = el.getBoundingClientRect();
    return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height }; };
  const hit = el => { if(!el) return false; const b = el.getBoundingClientRect();
    if(b.width < 1 || b.height < 1) return false;
    const h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!(h && (h === el || el.contains(h))); };
  const br = bar.getBoundingClientRect();
  const inp = bar.querySelector(".hg-img-cap-input");
  const aligns = Array.from(bar.querySelectorAll("[data-hg-align]")).map(x => ({
    align: x.getAttribute("data-hg-align"), pressed: x.getAttribute("aria-pressed"), hit: hit(x),
    w: x.getBoundingClientRect().width, h: x.getBoundingClientRect().height,
    bg: getComputedStyle(x).backgroundColor
  }));
  const cs = getComputedStyle(bar);
  const root = document.getElementById("reqDocReaderBody").getBoundingClientRect();
  const p = img.closest("p");
  return { hidden: bar.hidden, rect: r(bar),
    insideDocLeft: br.left >= root.left - 2, insideDocRight: br.right <= root.right + 2,
    scrollW: bar.scrollWidth, clientW: bar.clientWidth, radius: parseFloat(cs.borderTopLeftRadius),
    bg: cs.backgroundColor, shadow: cs.boxShadow, aligns,
    input: inp ? Object.assign(r(inp), { hit: hit(inp), value: inp.value,
      focused: document.activeElement === inp }) : null,
    frame: frame && !frame.hidden ? r(frame) : null, img: r(img),
    pAlign: p ? (p.style.textAlign || "") : "", capText: cap ? cap.textContent : "",
    capRect: r(cap), capVisible: !!(cap && cap.getBoundingClientRect().height > 0),
    docOverflow: root.width < 1, vw: innerWidth, vh: innerHeight,
    scrollWPage: document.documentElement.scrollWidth };
})()`;

async function clickImage(){
  const found = await b.evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody img");
    if(!im) return false; im.scrollIntoView({ block: "center", inline: "nearest" }); return true; })()`);
  if(!found) throw new Error("找不到图片");
  await b.waitFor(`(() => { const im = document.querySelector("#reqDocReaderBody img");
    return !!(im && im.complete && im.naturalWidth > 0); })()`, "图片加载", 15000);
  await b.sleep(280);
  const p = await b.evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody img");
    const r = im.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await b.mouseClick(p.x, p.y);
  await b.waitFor(`(() => { const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
    return !!(bar && !bar.hidden && bar.getBoundingClientRect().width > 0); })()`, "图片浮条出现", 6000);
  await b.sleep(200);
}

try{
  wipeFixtures(); seedFixtures();
  api = makeApi(API_BASE, OWNER, PASS);
  await api.login();
  b = await new Browser("w2ui").start();
  await b.login(OWNER, PASS);
  const MOD = (await b.evaluate("navigator.platform.toUpperCase().indexOf('MAC') >= 0")) ? 4 : 2;

  console.log("\n[A 1440 读前速览卡：加载态、就绪态、章节跳转与收起展开]");
  await clearQuickStore();
  await b.evaluate(`(() => { window.__quick.delay = 1600; return true; })()`);
  await b.openDocViaUi(DOC_ID, DOC_TITLE);
  await waitEditorReady();
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card");
    return !!(c && c.classList.contains("loading") && c.querySelectorAll(".rrd-quick-sk i").length === 3); })()`, "速览加载态", 8000);
  await quickScrollTop();
  let qi = await b.evaluate(QUICK_INFO);
  ok(qi.loading && qi.hasCard && qi.skCount === 3 && qi.spinner, "加载态：卡片、3 条骨架与旋转指示器：" + JSON.stringify({ loading: qi.loading, sk: qi.skCount, sp: qi.spinner }));
  ok(qi.loadingText.indexOf("正在阅读全文") >= 0 && qi.meta.indexOf("正在生成") >= 0, "加载态文案与耗时：" + JSON.stringify({ loadingText: qi.loadingText, meta: qi.meta }));
  ok(qi.style && qi.style.borderStyle === "dashed" && qi.style.radius >= 6 && /gradient|rgb/.test(qi.style.bgImage + qi.style.bgColor), "加载态为虚线浅底卡片：" + JSON.stringify(qi.style));
  ok(withinX(qi.cardRect, qi.vw) && qi.cardRect && qi.cardRect.left >= 0, "1440 加载卡在视口内：" + JSON.stringify(rrect(qi.cardRect)));
  ok(qi.wrapScrollW <= qi.wrapClientW + 1 && qi.cardScrollW <= qi.cardClientW + 1 && qi.scrollW <= qi.vw + 1, "1440 加载态无横向溢出");
  await b.shot("quick-loading-1440");
  await waitQuickReady("第 1 次生成");
  await b.evaluate(`(() => { window.__quick.delay = 400; return true; })()`);
  await quickScrollTop();
  qi = await b.evaluate(QUICK_INFO);
  ok(qi.hasCard && !qi.loading && !qi.error && !qi.stale && qi.title === "AI 读前速览", "就绪卡标题与状态正确：" + qi.title + " / " + qi.classes);
  ok(qi.lis === 3 && qi.bodyText.indexOf("核心结论") >= 0 && qi.secs.length === 2 && qi.secs[0] === "背景与目标" && qi.secs[1] === "实现要点", "列表 3 条与 2 个章节标签：" + JSON.stringify(qi.secs));
  ok(qi.meta.indexOf("生成于") >= 0 && qi.foot.indexOf("不写正文") >= 0, "元信息显示生成时间与只读说明：" + qi.meta + " | " + qi.foot);
  ok(qi.style && qi.style.borderStyle === "solid" && qi.style.bgImage.indexOf("gradient") >= 0 && qi.style.radius >= 8 && qi.style.shadow !== "none", "卡片浅色主色底、圆角与阴影：" + JSON.stringify(qi.style));
  ok(qi.bodyMaxH === 220 && qi.bodyOvY === "auto" && qi.titleFont === "13px" && Math.round(qi.icoW) === 22 && qi.icoBg !== "rgba(0, 0, 0, 0)", "正文限高滚动、标题与图标令牌：" + JSON.stringify({ maxH: qi.bodyMaxH, ov: qi.bodyOvY, font: qi.titleFont, ico: qi.icoW, icoBg: qi.icoBg }));
  ok(qi.cardRect && qi.docRect && Math.abs(qi.cardRect.w - qi.docRect.w) <= 4, "卡片与版心同宽：" + JSON.stringify({ card: rrect(qi.cardRect), doc: rrect(qi.docRect) }));
  ok(withinX(qi.cardRect, qi.vw) && qi.cardRect.top >= 0 && qi.cardRect.bottom <= qi.vh + 1, "1440 就绪卡在视口内：" + JSON.stringify(rrect(qi.cardRect)));
  ok(qi.xHit && qi.copyHit && qi.regenHit && qi.secHit.length === 2 && qi.secHit.every(Boolean), "关闭 / 复制 / 重新生成 / 章节标签均可命中：" + JSON.stringify({ x: qi.xHit, copy: qi.copyHit, regen: qi.regenHit, secs: qi.secHit }));
  ok(qi.wrapScrollW <= qi.wrapClientW + 1 && qi.cardScrollW <= qi.cardClientW + 1 && qi.scrollW <= qi.vw + 1, "1440 无横向溢出");
  await b.shot("quick-ready-1440");

  console.log("\n[A2 章节标签跳转与打印隐藏]");
  const beforeTop = qi.rootScrollTop;
  await b.realClick("#rrdQuickWrap .rrd-quick-sec[data-rrd-quick-jump='2']", { scroll: false, settle: 80 });
  await b.sleep(200);
  const jump = await b.evaluate(`(() => {
    const f = document.querySelector("#reqDocReaderBody .rrd-flash");
    const fr = f ? f.getBoundingClientRect() : null;
    let n = document.getElementById("reqDocReader");
    while(n && n !== document.body && n !== document.documentElement){
      if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)) break;
      n = n.parentElement; }
    return { flash: f ? f.textContent.trim() : "", inView: !!(fr && fr.top >= 0 && fr.bottom <= innerHeight + 1),
      top: n && n !== document.body && n !== document.documentElement ? n.scrollTop : window.scrollY,
      bg: f ? getComputedStyle(f).backgroundColor : "" }; })()`);
  ok(jump.flash === "实现要点", "点击章节标签高亮目标标题：" + JSON.stringify(jump));
  ok(jump.top > beforeTop, "点击章节标签后正文滚动下移：" + beforeTop + "→" + jump.top);
  await b.shot("quick-jump-1440", { keepAnim: true });
  await quickScrollTop();
  await b.call("Emulation.setEmulatedMedia", { media: "print" });
  await b.sleep(200);
  const printDisp = await b.evaluate(`(() => { const w = document.getElementById("rrdQuickWrap");
    return w ? getComputedStyle(w).display : "missing"; })()`);
  await b.call("Emulation.setEmulatedMedia", { media: "" });
  await b.sleep(150);
  ok(printDisp === "none", "打印媒体下速览卡隐藏：" + printDisp);

  console.log("\n[A3 收起为胶囊、点胶囊展开命中缓存]");
  const callsBeforePill = (await callsInfo()).n;
  await b.realClick("#rrdQuickWrap .rrd-quick-x", { scroll: false, settle: 120 });
  await b.sleep(250);
  qi = await b.evaluate(QUICK_INFO);
  ok(!qi.hasCard && qi.pill && qi.pillHit, "点 × 收起后只显示可点胶囊：" + JSON.stringify({ card: qi.hasCard, pill: qi.pill, hit: qi.pillHit }));
  ok(qi.pillRect && withinX(qi.pillRect, qi.vw) && qi.pillRect.top >= 0 && qi.pillRect.bottom <= qi.vh + 1, "1440 胶囊在视口内：" + JSON.stringify(rrect(qi.pillRect)));
  await b.shot("quick-pill-1440");
  await b.realClick("#rrdQuickWrap .rrd-quick-pill", { scroll: false, settle: 120 });
  await waitQuickReady("第 1 次生成");
  const callsAfterPill = (await callsInfo()).n;
  qi = await b.evaluate(QUICK_INFO);
  ok(qi.hasCard && !qi.pill && qi.bodyText.indexOf("第 1 次生成") >= 0 && qi.meta.indexOf("生成于") >= 0, "点胶囊展开恢复速览卡：" + qi.meta);
  ok(callsAfterPill === callsBeforePill, "展开不重新请求：" + callsBeforePill + "→" + callsAfterPill);

  console.log("\n[A4 失败红条与重试]");
  await b.evaluate(`(() => { window.__quick.fail = true; window.__quick.delay = 500; return true; })()`);
  await b.realClick("#rrdQuickWrap .rrd-quick-foot [data-rrd-quick='regen']", { scroll: false, settle: 100 });
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card.error");
    return !!(c && c.querySelector(".rrd-quick-error")); })()`, "失败错误卡", 10000);
  await quickScrollTop();
  qi = await b.evaluate(QUICK_INFO);
  ok(qi.error && qi.hasCard && qi.errText.indexOf("AI 服务暂时不可用") >= 0 && qi.errText.indexOf("Error:") < 0, "失败红条文案干净：" + JSON.stringify(qi.errText));
  ok(qi.style && qi.style.borderColor !== "" && qi.style.bgImage.indexOf("gradient") >= 0 && qi.style.radius >= 8, "失败卡保留圆角并换暖色底：" + JSON.stringify(qi.style));
  ok(qi.bodyText.indexOf("第 1 次生成") >= 0 && qi.lis === 3, "失败时保留旧摘要内容");
  ok(qi.retryHit && qi.copyHit && qi.regenHit, "失败卡重试 / 复制 / 重新生成可命中：" + JSON.stringify({ retry: qi.retryHit, copy: qi.copyHit, regen: qi.regenHit }));
  ok(withinX(qi.cardRect, qi.vw) && qi.cardScrollW <= qi.cardClientW + 1 && qi.scrollW <= qi.vw + 1, "1440 失败卡在视口内且无横向溢出");
  await b.shot("quick-error-1440");
  await b.evaluate(`(() => { window.__quick.fail = false; window.__quick.delay = 250; return true; })()`);
  await b.realClick("#rrdQuickWrap .rrd-quick-error [data-rrd-quick='retry']", { scroll: false, settle: 100 });
  await waitQuickReady("第 2 次生成");
  qi = await b.evaluate(QUICK_INFO);
  ok(!qi.error && qi.bodyText.indexOf("第 2 次生成") >= 0 && qi.meta.indexOf("生成于") >= 0, "重试成功后恢复新摘要：" + qi.meta);

  console.log("\n[B 1440 块手柄：悬停、菜单版式与 Esc]");
  await quickScrollTop();
  const hvP = await hoverBlock("背景与目标");
  ok(hvP.handle.exists && hvP.handle.visible && hvP.handle.hitOk, "悬停段落出现可点手柄：" + JSON.stringify(hvP.handle.rect));
  ok(hvP.handle.rect.right <= hvP.block.left + 2 && hvP.block.left - hvP.handle.rect.right <= 24, "手柄位于块左侧留白：" + JSON.stringify({ handleRight: Math.round(hvP.handle.rect.right), blockLeft: Math.round(hvP.block.left) }));
  ok(hvP.handle.rect.top >= hvP.block.top - 2 && hvP.handle.rect.top <= hvP.block.top + 14, "手柄与块首行对齐：" + JSON.stringify({ handleTop: Math.round(hvP.handle.rect.top), blockTop: Math.round(hvP.block.top) }));
  ok(Math.round(hvP.handle.rect.w) === 24 && Math.round(hvP.handle.rect.h) === 26 && hvP.handle.aria === "块操作" && hvP.handle.title === "块操作", "手柄尺寸与无障碍名称：" + JSON.stringify({ w: hvP.handle.rect.w, h: hvP.handle.rect.h, aria: hvP.handle.aria }));
  ok(hvP.handle.rect.left >= 0 && hvP.handle.rect.right <= hvP.handle.vw, "1440 手柄在视口内：" + JSON.stringify(rrect(hvP.handle.rect)));
  await b.shot("blocks-handle-1440");
  await b.mouseMove(hvP.handle.rect.left + 12, hvP.handle.rect.top + 13);
  await b.sleep(200);
  await b.shot("blocks-handle-hover-1440");
  await b.mouseClick(hvP.handle.rect.left + 12, hvP.handle.rect.top + 13);
  await b.waitFor(`(() => { const m = document.getElementById("rdeBlockMenu");
    return !!(m && !m.hidden && m.getBoundingClientRect().width > 0); })()`, "块菜单打开", 6000);
  await b.sleep(200);
  let mi = await b.evaluate(MENU_INFO);
  ok(mi && mi.role === "menu" && mi.label === "块操作" && mi.rect.w >= 208 && mi.rect.h > 60, "块菜单结构与尺寸：" + JSON.stringify(rrect(mi && mi.rect)));
  ok(withinView(mi.rect, mi.vw, mi.vh) && mi.scrollW <= mi.clientW + 1 && mi.scrollH <= mi.clientH + 1, "1440 菜单完整在视口内且不裁切");
  ok(mi.bg !== "rgba(0, 0, 0, 0)" && mi.radius >= 6 && mi.shadow !== "none", "菜单底色 / 圆角 / 阴影：" + JSON.stringify({ bg: mi.bg, radius: mi.radius }));
  ok(mi.items.length >= 6 && mi.items.every(x => x.w > 20 && x.h >= 20 && x.hit), "菜单条目均可命中且高度足够：" + mi.items.map(x => x.act + ":" + Math.round(x.h) + (x.hit ? "" : "!")).join(","));
  ok(mi.items.some(x => x.act === "conv:h2") && mi.items.some(x => x.act === "down") && mi.items.some(x => x.act === "copy") && mi.items.some(x => x.act === "dup") && mi.items.some(x => x.act === "del"), "段落菜单含转换与块操作：" + mi.items.map(x => x.act).join(","));
  await b.shot("blocks-menu-1440");
  await b.escape();
  await b.sleep(220);
  ok(await b.evaluate(`(() => { const m = document.getElementById("rdeBlockMenu"); return !m || m.hidden; })()`), "Esc 关闭块菜单");
  await b.mouseMove(hvP.handle.vw - 20, 20);
  await b.sleep(420);
  const hid = await b.evaluate(HANDLE_JS);
  ok(!hid.visible, "鼠标移开后手柄隐藏：" + JSON.stringify({ hidden: hid.hidden, display: hid.display }));

  console.log("\n[C 1440 图片浮条：对齐、题注输入与显示层]");
  await clickImage();
  let bi = await b.evaluate(IMG_BAR_INFO);
  ok(bi && !bi.hidden, "点击图片显示浮条");
  ok(bi.rect && withinView(bi.rect, bi.vw, bi.vh) && bi.insideDocLeft && bi.insideDocRight, "1440 浮条在文档与视口内：" + JSON.stringify(rrect(bi.rect)));
  ok(bi.aligns.length === 3 && bi.aligns.every(x => x.hit && x.pressed !== "true" ) && bi.aligns.every(x => Math.round(x.w) === 28 && Math.round(x.h) === 26), "三个对齐按钮可命中且 28×26：" + JSON.stringify(bi.aligns.map(x => x.align + ":" + x.hit + ":" + x.pressed)));
  ok(bi.input && bi.input.hit && bi.input.w >= 96 && bi.input.value === "", "题注输入框可命中且留白充足：" + JSON.stringify(bi.input && rrect(bi.input)));
  ok(bi.bg !== "rgba(0, 0, 0, 0)" && bi.radius >= 6 && bi.shadow !== "none" && bi.scrollW <= bi.clientW + 1, "浮条底色 / 圆角 / 阴影与不溢出：" + JSON.stringify({ bg: bi.bg, r: bi.radius }));
  await b.realClick("#reqDocReaderBody .hg-img-bar [data-hg-align='right']", { scroll: false, settle: 100 });
  await b.sleep(260);
  bi = await b.evaluate(IMG_BAR_INFO);
  ok(bi.pAlign === "right" && bi.aligns.find(x => x.align === "right").pressed === "true" && bi.aligns.find(x => x.align === "right").bg !== "rgba(0, 0, 0, 0)", "点击右对齐生效并高亮激活态：" + JSON.stringify({ align: bi.pAlign, btn: bi.aligns.find(x => x.align === "right") }));
  const rightEdge = await b.evaluate(`(() => { const im = document.querySelector("#reqDocReaderBody img");
    const p = im.closest("p"); const ir = im.getBoundingClientRect(); const pr = p.getBoundingClientRect();
    return { imgRight: Math.round(ir.right), pRight: Math.round(pr.right), imgLeft: Math.round(ir.left), pLeft: Math.round(pr.left) }; })()`);
  ok(rightEdge.pRight - rightEdge.imgRight <= 24 && rightEdge.imgRight > rightEdge.pLeft + 40, "图片实际靠右排布：" + JSON.stringify(rightEdge));
  await b.realClick("#reqDocReaderBody .hg-img-bar .hg-img-cap-input", { scroll: false, settle: 120 });
  const focused = await b.evaluate(`document.activeElement === document.querySelector("#reqDocReaderBody .hg-img-cap-input")`);
  ok(focused, "点击题注输入框后焦点留在输入框");
  await b.typeText(CAPTION);
  await b.sleep(260);
  const liveCap = await b.evaluate(`(() => { const cap = document.querySelector("#reqDocReaderBody .hg-img-cap");
    const inp = document.querySelector("#reqDocReaderBody .hg-img-cap-input");
    return { cap: cap ? cap.textContent : "", inp: inp.value, active: document.activeElement === inp }; })()`);
  ok(liveCap.cap === CAPTION && liveCap.inp === CAPTION && liveCap.active, "输入时题注即时显示且焦点不丢：" + JSON.stringify(liveCap));
  await b.enter();
  await b.sleep(280);
  await waitSaved(c => c.indexOf(CAPTION.replace(/ /g, "&#32;")) >= 0 && c.indexOf("结尾段落") >= 0, "题注保存落库");
  const capSave = await b.evaluate(`(() => { const cap = document.querySelector("#reqDocReaderBody .hg-img-cap");
    const cs = cap ? getComputedStyle(cap) : null;
    const im = document.querySelector("#reqDocReaderBody img");
    return { cap: cap ? cap.textContent : "", visible: !!(cap && cap.getBoundingClientRect().height > 0),
      color: cs ? cs.color : "", fontSize: cs ? cs.fontSize : "",
      align: im.closest("p").style.textAlign }; })()`);
  ok(capSave.cap === CAPTION && capSave.visible && capSave.align === "right" && capSave.color !== "", "题注显示层与对齐保留：" + JSON.stringify(capSave));
  await clickImage();
  bi = await b.evaluate(IMG_BAR_INFO);
  ok(bi.input.value === CAPTION && bi.input.hit && bi.rect && withinView(bi.rect, bi.vw, bi.vh), "重开浮条回显题注并仍在视口内：" + JSON.stringify(bi.input && bi.input.value));
  await b.shot("images-1440");

  console.log("\n[C2 保存后速览标过期与重新生成]");
  await quickScrollTop();
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card");
    return !!(c && c.classList.contains("stale") && c.querySelector(".rrd-quick-stale-tag")); })()`, "保存后速览标过期", 12000);
  qi = await b.evaluate(QUICK_INFO);
  ok(qi.stale && qi.meta.indexOf("内容已更新") >= 0 && qi.meta.indexOf("可能已过期") >= 0, "保存后速览标可能已过期：" + qi.meta);
  ok(qi.style && qi.style.borderStyle === "dashed" && qi.bodyText.indexOf("第 2 次生成") >= 0, "过期卡为虚线并保留旧摘要：" + JSON.stringify({ border: qi.style && qi.style.borderStyle }));
  ok(qi.regenHit && qi.copyHit && qi.xHit && qi.wrapScrollW <= qi.wrapClientW + 1, "过期卡按钮可命中且不溢出");
  await b.shot("quick-stale-1440");
  await b.realClick("#rrdQuickWrap .rrd-quick-foot [data-rrd-quick='regen']", { scroll: false, settle: 100 });
  await waitQuickReady("第 3 次生成");
  qi = await b.evaluate(QUICK_INFO);
  ok(!qi.stale && !qi.error && qi.meta.indexOf("生成于") >= 0 && qi.style.borderStyle === "solid", "重新生成后恢复实线新摘要：" + qi.meta);

  console.log("\n[B2 真实点击块菜单转换并 Cmd/Ctrl+Z 撤销]");
  await quickScrollTop();
  await openBlockMenu("结尾段落");
  const clickPt = await b.evaluate(`(() => { const x = document.querySelector('#rdeBlockMenu [data-rde-bm="conv:h2"]');
    if(!x) return null; const r = x.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, hit: !!(hit && (hit === x || x.contains(hit))) }; })()`);
  ok(clickPt && clickPt.hit, "菜单「转为 标题 2」条目可命中");
  await b.mouseClick(clickPt.x, clickPt.y);
  await b.waitFor(`(() => { const hs = Array.from(document.querySelectorAll("#reqDocReaderBody h2"));
    return hs.some(h => (h.textContent || "").includes("结尾段落")); })()`, "转为标题 2", 6000);
  ok(await b.evaluate(`(() => { const m = document.getElementById("rdeBlockMenu"); return !m || m.hidden; })()`), "点击菜单项后菜单关闭");
  await b.key("z", "KeyZ", 90, "", MOD);
  await b.waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']")
    || document.querySelector("#reqDocReaderBody [contenteditable='true']");
    return !!(el && Array.from(el.querySelectorAll("h2")).every(h => (h.textContent || "").indexOf("结尾段落") < 0)); })()`, "撤销恢复为段落", 6000);
  await waitSaved(c => !/^## 结尾段落/m.test(c) && c.indexOf("结尾段落") >= 0, "撤销后落库恢复段落");
  await b.sleep(1200);
  qi = await b.evaluate(QUICK_INFO);
  if(qi.stale || qi.error){
    note("块转换撤销后速览进入 " + qi.classes + "，手动重新生成恢复");
    await quickScrollTop();
    await b.realClick("#rrdQuickWrap .rrd-quick-foot [data-rrd-quick='regen']", { scroll: false, settle: 100 });
    await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card");
      return !!(c && !c.classList.contains("stale") && !c.classList.contains("error") && c.querySelector(".rrd-quick-body")); })()`, "重新生成就绪", 12000);
  }

  console.log("\n[D 1024 三功能布局与命中]");
  await b.setViewport(1024, 768, false);
  await b.openDocViaUi(DOC_ID, DOC_TITLE);
  await waitEditorReady();
  await waitQuickReady();
  await quickScrollTop();
  qi = await b.evaluate(QUICK_INFO);
  ok(qi.hasCard && !qi.loading && (qi.meta.indexOf("生成于") >= 0 || qi.meta.indexOf("本机缓存") >= 0), "1024 重新打开速览卡正常展示：" + qi.meta);
  ok(qi.cardRect && qi.docRect && Math.abs(qi.cardRect.w - qi.docRect.w) <= 4, "1024 卡片与版心同宽：" + JSON.stringify({ card: rrect(qi.cardRect), doc: rrect(qi.docRect) }));
  ok(withinX(qi.cardRect, qi.vw) && qi.cardRect.top >= 0 && qi.cardRect.bottom <= qi.vh + 1, "1024 卡片在视口内：" + JSON.stringify(rrect(qi.cardRect)));
  ok(qi.xHit && qi.copyHit && qi.regenHit && qi.secHit.every(Boolean), "1024 速览按钮与章节标签可命中");
  ok(qi.wrapScrollW <= qi.wrapClientW + 1 && qi.cardScrollW <= qi.cardClientW + 1 && qi.scrollW <= qi.vw + 1, "1024 速览无横向溢出：" + qi.scrollW + "/" + qi.vw);
  await b.shot("quick-1024");
  const hvM = await hoverBlock("背景与目标");
  ok(hvM.handle.visible && hvM.handle.hitOk && hvM.handle.rect.right <= hvM.block.left + 2 && hvM.handle.rect.left >= 0 && hvM.handle.rect.right <= hvM.handle.vw, "1024 手柄在块左侧且位于视口内：" + JSON.stringify({ handle: rrect(hvM.handle.rect), blockLeft: Math.round(hvM.block.left) }));
  ok(Math.abs(hvM.handle.rect.top - hvM.block.top) <= 14, "1024 手柄与块首行对齐：" + JSON.stringify({ handleTop: Math.round(hvM.handle.rect.top), blockTop: Math.round(hvM.block.top) }));
  await b.shot("blocks-handle-1024");
  const hvM2 = await openBlockMenu("背景与目标");
  mi = await b.evaluate(MENU_INFO);
  ok(mi && withinView(mi.rect, mi.vw, mi.vh) && mi.scrollW <= mi.clientW + 1, "1024 菜单完整在视口内：" + JSON.stringify(rrect(mi && mi.rect)));
  ok(mi.items.every(x => x.hit && x.h >= 20), "1024 菜单条目均可命中");
  await b.shot("blocks-menu-1024");
  await b.escape();
  await b.sleep(180);
  await b.mouseMove(hvM2.handle.vw - 16, 16);
  await b.sleep(320);
  await clickImage();
  bi = await b.evaluate(IMG_BAR_INFO);
  ok(bi && !bi.hidden && withinView(bi.rect, bi.vw, bi.vh) && bi.insideDocLeft && bi.insideDocRight, "1024 图片浮条在视口与文档内：" + JSON.stringify(rrect(bi && bi.rect)));
  ok(bi.input && bi.input.hit && bi.input.value === CAPTION && bi.aligns.every(x => x.hit), "1024 题注输入框与对齐按钮可命中：" + JSON.stringify({ input: rrect(bi.input), aligns: bi.aligns.map(x => x.hit) }));
  ok(bi.scrollW <= bi.clientW + 1 && bi.scrollWPage <= bi.vw + 1, "1024 图片浮条与页面无横向溢出");
  await b.shot("images-1024");

  console.log("\n[E 390 移动端：卡片、胶囊、隐藏手柄与图片浮条]");
  await b.setViewport(390, 844, true);
  await b.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-reset")`, "390 保留文档", 10000);
  await b.sleep(700);
  await quickScrollTop();
  qi = await b.evaluate(QUICK_INFO);
  ok(qi.hasCard && !qi.loading, "390 速览卡仍展示");
  ok(withinX(qi.cardRect, qi.vw) && qi.cardRect.left >= 0 && qi.cardRect.right <= 390 + 1, "390 卡片在视口宽内：" + JSON.stringify(rrect(qi.cardRect)));
  ok(qi.wrapScrollW <= qi.wrapClientW + 1 && qi.cardScrollW <= qi.cardClientW + 1 && qi.scrollW <= qi.vw + 1, "390 速览无横向溢出：" + qi.scrollW + "/" + qi.vw);
  const pad390 = await b.evaluate(`(() => { const w = document.getElementById("rrdQuickWrap"); const c = w.querySelector(".rrd-quick-card");
    const wr = w.getBoundingClientRect(), cr = c.getBoundingClientRect();
    return { padLeft: Math.round(cr.left - wr.left), padRight: Math.round(wr.right - cr.right),
      fs: getComputedStyle(w.querySelector(".rrd-quick-title")).fontSize }; })()`);
  ok(pad390.padLeft >= 9 && pad390.padLeft <= 16 && pad390.padRight >= 9 && pad390.padRight <= 16, "390 卡片左右留白收紧到 12px 档：" + JSON.stringify(pad390));
  await b.evaluate(`(() => { const f = document.querySelector("#rrdQuickWrap .rrd-quick-foot");
    if(f) f.scrollIntoView({ block: "center", inline: "nearest" }); return true; })()`);
  await b.sleep(220);
  qi = await b.evaluate(QUICK_INFO);
  ok(qi.foot && qi.copyHit && qi.regenHit && qi.xHit, "390 滚动到卡片底部后按钮均可命中：" + JSON.stringify({ copy: qi.copyHit, regen: qi.regenHit, x: qi.xHit }));
  await quickScrollTop();
  await b.shot("quick-390");
  await b.realClick("#rrdQuickWrap .rrd-quick-x", { scroll: false, settle: 120 });
  await b.sleep(220);
  qi = await b.evaluate(QUICK_INFO);
  ok(!qi.hasCard && qi.pill && qi.pillHit && withinX(qi.pillRect, qi.vw), "390 收起为胶囊且可命中：" + JSON.stringify(rrect(qi.pillRect)));
  await b.shot("quick-pill-390");
  const callsBefore390 = (await callsInfo()).n;
  await b.realClick("#rrdQuickWrap .rrd-quick-pill", { scroll: false, settle: 120 });
  await waitQuickReady();
  ok((await callsInfo()).n === callsBefore390, "390 点胶囊展开不重复请求");
  const hv390 = await hoverBlock("背景与目标");
  const handle390 = await b.evaluate(`(() => { const h = document.getElementById("rdeBlockHandle");
    if(!h) return { exists: false, visible: false };
    const cs = getComputedStyle(h); const r = h.getBoundingClientRect();
    return { exists: true, hidden: h.hidden, display: cs.display, visible: !h.hidden && cs.display !== "none" && r.width > 0 }; })()`);
  ok(!handle390.visible && (!handle390.exists || handle390.display === "none"), "390 窄屏隐藏块手柄：" + JSON.stringify(handle390));
  await b.shot("blocks-390");
  await clickImage();
  bi = await b.evaluate(IMG_BAR_INFO);
  ok(bi && !bi.hidden && bi.rect && withinX(bi.rect, bi.vw) && bi.rect.top >= 0 && bi.rect.bottom <= bi.vh + 1, "390 图片浮条在视口内：" + JSON.stringify(rrect(bi && bi.rect)));
  ok(bi.input && bi.input.hit && bi.input.w >= 64 && bi.aligns.every(x => x.hit), "390 题注输入框与对齐按钮可命中：" + JSON.stringify({ input: rrect(bi.input), aligns: bi.aligns.map(x => x.hit) }));
  ok(bi.scrollW <= bi.clientW + 1 && bi.scrollWPage <= bi.vw + 1, "390 浮条与页面无横向溢出：" + bi.scrollWPage + "/" + bi.vw);
  ok(bi.img && bi.img.w <= bi.vw && bi.img.left >= 0 && bi.img.right <= bi.vw + 1, "390 图片宽度不超出视口：" + JSON.stringify(rrect(bi.img)));
  await b.shot("images-390");

  console.log("\n[F 运行时异常与网络]");
  ok(b.errors.length === 0, "页面无 JS 错误：" + JSON.stringify(b.errors));
  ok(b.netErrors.length === 0, "页面无网络错误：" + JSON.stringify(b.netErrors));

  console.log("\n结果：PASS " + passed + " / FAIL " + failed);
  if(failed) console.log("失败项：" + JSON.stringify(failures, null, 1));
  console.log("SHOTS:"); b.shots.forEach(s => console.log("  " + s));
}catch(e){
  console.error("PROBE ERROR", e.stack || e.message);
  failed++; failures.push("中断：" + e.message);
  console.log("结果（中断）：PASS " + passed + " / FAIL " + failed);
  if(failures.length) console.log("失败项：" + JSON.stringify(failures, null, 1));
  if(b) console.log("JS errors:", JSON.stringify(b.errors), "netErrors:", JSON.stringify(b.netErrors));
}finally{
  try{ if(b) b.stop(); }catch(e){}
  try{ wipeFixtures(); }catch(e){}
}
