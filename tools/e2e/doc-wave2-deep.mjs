/* 波 2 深度测试（隔离栈 8091/8090，E2Ews01，账号 e2eowner）
   在 doc-wave2-ui / blocks / images / quick-summary 四套用例之外，补查边界与组合场景：
     A 速览收起跨刷新持久、缓存命中跨刷新不重复请求
     B 能力关闭与缓存组合：有新鲜缓存仍展示、过期缓存保留并标过期、无缓存整块隐藏
     C 摘要与章节标题注入 HTML / 事件 / javascript: 链接：全部按文本转义且不执行
     D 生成中切换文档不串篇；加载中编辑保存后响应标过期且不写入缓存
     E 300 字门槛精确边界（299 不触发 / 300 触发）
     F 块手柄与菜单：正文真实滚轮滚动后收起；表格 / 代码块 / 高亮块悬停与菜单；
       首末块禁用；真实点击复制 / 删除 / 上移并落库
     G 图片题注边界：同址两张图题注与对齐互不影响、特殊字符经 HTML 形态保存与重开回读、
       题注 Esc 还原不落库、点题注选中图片并聚焦输入、清除题注、悬停题注映射图片块手柄
   数据自建自清理（E2Ew2dp01..04），AI 能力与摘要接口在页面内 mock，不消耗模型额度。运行：
     E2E_BASE=http://127.0.0.1:8091/hourglass E2E_API_BASE=http://127.0.0.1:8090/hourglass \
     E2E_PORT=9630 node tools/e2e/doc-wave2-deep.mjs */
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

const A_ID = "E2Ew2dp01";
const A_TITLE = "深测长文甲";
const B_ID = "E2Ew2dp02";
const B_TITLE = "深测长文乙";
const C_ID = "E2Ew2dp03";
const C_TITLE = "边界三百字";
const IMG_ID = "E2Ew2dp04";
const IMG_TITLE = "深测图注样张";
const ALL_IDS = [A_ID, B_ID, C_ID, IMG_ID];

const A_MD = [
  "# " + A_TITLE,
  "",
  "深测导语段：这一段用于验证读前速览的自动生成、收起持久与块手柄交互。为了超过三百字门槛并让页面高度足够滚动，这里再补充一些说明文字，介绍读前速览会展示结论与要点，帮助读者先看结论，再决定从哪个章节开始细读。",
  "",
  "## 背景与目标",
  "",
  "背景段落：正文需要足够长，保证页面高度超过一屏，便于检查速览卡、块手柄与图片浮条在滚动后的位置与命中区域。这里继续补充说明：卡片、菜单与浮条都应当在可视区域内完整显示，不能被视口裁切，也不能造成页面横向溢出。",
  "",
  "- 列表一：准备",
  "- 列表二：执行",
  "",
  "> 引用块：用于块菜单检查。",
  "",
  "> [!TIP] 提示",
  "> 高亮块内容",
  "",
  "```js",
  "const a = 1;",
  "```",
  "",
  "| 列A | 列B |",
  "| --- | --- |",
  "| 1 | 2 |",
  "",
  "## 实现要点",
  "",
  "实现段落：这里再写一段足够长的说明，确认章节标签点击后可以滚动到对应的标题并出现高亮反馈，同时测试在窄屏视口下卡片底部按钮仍然可以滚动到并点击，按钮文字与分隔线不会互相挤压重叠。",
  "",
  "结尾段落：块菜单移动复制删除测试锚点。",
  ""
].join("\n");

const B_MD = [
  "# " + B_TITLE,
  "",
  "乙篇导语：这一篇用于验证生成中切换文档不串篇。"
    + "乙篇正文继续补充说明文字，让篇幅超过三百字门槛：读前速览按文档缓存，切换文档时上一次未完成的请求应当被丢弃，不能把甲篇的摘要写到乙篇卡片上。"
    + "再补一段闲话把字数撑够：窗外天色渐暗，文档里的段落还在继续，读者翻到第二篇时只应看到第二篇自己的结论与要点，而不是上一篇的残留内容。",
  "",
  "乙篇结尾：用于确认卡片正文里出现的是乙篇自己的标记。",
  "",
  "补充段落：为了稳定超过三百字门槛，这里再补足一段背景说明。文档阅读时最怕的不是没有摘要，而是摘要张冠李戴，把别的文档的结论贴到当前文档头上；因此在实现里每次请求都会绑定文档标识与内容签名，切换文档或内容变化都会让旧响应失效。这一段只用来凑足字数，不参与任何断言，再多写几句确保余量充足，免得字数统计口径不同导致门槛判定飘忽。",
  ""
].join("\n");

const IMG_MD = [
  "# " + IMG_TITLE,
  "",
  "![图甲](/hourglass/images/foot-board.png)",
  "",
  "![图乙](/hourglass/images/foot-board.png)",
  "",
  "结尾：图片题注深测。",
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
  for(const id of ALL_IDS){
    mysql(`DELETE FROM doc_section WHERE doc_id='${id}'`);
    mysql(`DELETE FROM req_doc_comment WHERE doc_id='${id}'`);
    mysql(`DELETE FROM requirement_doc_history WHERE doc_id='${id}'`);
    mysql(`DELETE FROM work_activity WHERE entity_id='${id}'`);
    mysql(`DELETE FROM doc_visibility_member WHERE doc_id='${id}'`);
    mysql(`DELETE FROM requirement_doc WHERE id='${id}'`);
  }
}
function insertDoc(id, title, content){
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${id}', '${WS}', NULL, '${sqlEsc(title)}', 'other', '${sqlEsc(content)}',
      'markdown', '${sqlEsc(title)}', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
}
function seedFixtures(){
  insertDoc(A_ID, A_TITLE, A_MD);
  insertDoc(B_ID, B_TITLE, B_MD);
  insertDoc(C_ID, C_TITLE, "甲".repeat(299));
  insertDoc(IMG_ID, IMG_TITLE, IMG_MD);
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
  window.__quick = { calls: [], fail: false, delay: null, docDelay: {}, payload: null, seq: 0 };
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  const USAGE = { totalTokens: 512, promptTokens: 420, completionTokens: 92, model: "mock-model", sourceLabel: "团队 AI" };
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
          longRunning: false, resultKind: "answer", available: true }
      ];
      return Promise.resolve(json({
        aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team", aiSourceName: "团队 AI",
        role: "owner", canWriteAnyProject: true, capabilities: caps
      }));
    }
    const sm = u.pathname.match(/^\\/hourglass\\/api\\/ai\\/reqdoc\\/([^/]+)\\/summary$/);
    if(sm){
      const docId = decodeURIComponent(sm[1]);
      let body = {};
      try{ body = JSON.parse(init && init.body || "{}"); }catch(e){ body = {}; }
      window.__quick.calls.push({ docId: docId, body: body, t: Date.now() });
      const fail = !!window.__quick.fail;
      const dd = window.__quick.docDelay && window.__quick.docDelay[docId];
      const delay = dd != null ? dd : (window.__quick.delay != null ? window.__quick.delay : 300);
      if(fail){
        return new Promise(resolve => setTimeout(() => resolve(new Response(
          JSON.stringify({ code: 500, message: "AI 服务暂时不可用，请稍后重试" }),
          { status: 200, headers: { "content-type": "application/json; charset=utf-8" } })), delay));
      }
      return new Promise(resolve => setTimeout(() => {
        const n = ++window.__quick.seq;
        const custom = window.__quick.payload;
        resolve(json({
          reqDocId: docId, reqDocTitle: "深测样张",
          summary: custom ? custom.summary
            : "- 核心结论：这是 " + docId + " 的读前速览（第 " + n + " 次生成）。\\n"
              + "- 缓存策略：按账号与空间缓存在本机，刷新看过的文档不再消耗额度。\\n"
              + "- 失败降级：保留旧摘要并给重试入口，内容更新后缓存失效并提示可能过期。",
          sections: custom && custom.sections ? custom.sections : [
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
    this.port = Number(process.env.E2E_PORT || 9630);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-wave2-deep-" + name + "-"));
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
  async end(){ await this.key("End", "End", 35); }
  async backspace(){ await this.key("Backspace", "Backspace", 8); }
  async typeText(text){ await this.call("Input.insertText", { text }); await this.sleep(120); }
  async wheel(x, y, deltaY){
    await this.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY });
    await this.sleep(240);
  }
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
    const out = "/tmp/hg-wave2-deep-" + this.name + "-" + name + ".png";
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
  /* 先把地址栏里的 doc 查询参数去掉再刷新，避免刷新后自动恢复上次打开的文档并抢先发摘要请求 */
  async reloadClean(){
    await this.evaluate(`(() => { history.replaceState(null, "", "#/requirements"); return true; })()`);
    await this.reloadApp();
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
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}

let api = null, b = null;
let passed = 0, failed = 0;
const failures = [];
const notes = [];
const ok = (cond, msg) => {
  if(cond){ passed++; console.log("  PASS " + msg); }
  else { failed++; failures.push(msg); console.log("  FAIL " + msg); }
};
const note = msg => { notes.push(msg); console.log("  NOTE " + msg); };

const storeKey = `ds.rrdQuick.v1:${WS}:${OWNER_ID}`;
const rrect = r => r ? { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.w != null ? r.w : r.width), h: Math.round(r.h != null ? r.h : r.height) } : null;
const withinX = (r, vw) => !!r && r.left >= -1 && r.right <= vw + 1;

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
    return !!(c && c.querySelector(".rrd-quick-body") && !c.classList.contains("loading")); })()`, "速览卡正文就绪", timeout);
}
async function waitSavedDoc(docId, test, label, timeout = 20000){
  const deadline = Date.now() + timeout;
  let last = "";
  while(Date.now() < deadline){
    last = mysql(`SELECT content FROM requirement_doc WHERE id='${docId}'`);
    if(test(last)) return last;
    await sleep(260);
  }
  throw new Error("等待保存超时：" + label + "（最后：" + JSON.stringify(last.slice(-160)) + "）");
}
async function waitEditorReady(){
  await b.waitFor(`(() => { const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']")
    || document.querySelector("#reqDocReaderBody [contenteditable='true']");
    return !!(el && el.getBoundingClientRect().width > 0); })()`, "正文编辑器就绪", 20000);
  await b.sleep(400);
}
async function scrollReaderTop(){
  await b.evaluate(`(() => { let n = document.getElementById("reqDocReader");
    while(n && n !== document.body && n !== document.documentElement){
      if(/(auto|scroll)/.test(getComputedStyle(n).overflowY)){ n.scrollTop = 0; }
      n = n.parentElement; }
    window.scrollTo(0, 0);
    return true; })()`);
  await b.sleep(200);
}

const QUICK_INFO = `(() => {
  const wrap = document.getElementById("rrdQuickWrap");
  const card = wrap && wrap.querySelector(".rrd-quick-card");
  const q = s => wrap && wrap.querySelector(s);
  const hit = el => { if(!el) return false; const b = el.getBoundingClientRect();
    if(b.width < 1 || b.height < 1) return false;
    const h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!(h && (h === el || el.contains(h))); };
  const pill = q(".rrd-quick-pill");
  return {
    wrapHidden: !wrap || wrap.hidden, hasCard: !!card,
    loading: !!(card && card.classList.contains("loading")),
    error: !!(card && card.classList.contains("error")),
    stale: !!(card && card.classList.contains("stale")),
    meta: (q(".rrd-quick-meta") || {}).textContent || "",
    bodyText: (q(".rrd-quick-body") || {}).textContent || "",
    pill: !!pill, pillTitle: (pill || {}).title || "", pillHit: hit(pill),
    xHit: hit(q(".rrd-quick-x")),
    vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth,
    wrapScrollW: wrap ? wrap.scrollWidth : 0, wrapClientW: wrap ? wrap.clientWidth : 0
  };
})()`;

const HANDLE_JS = `(() => {
  const h = document.getElementById("rdeBlockHandle");
  if(!h) return { exists: false };
  const cs = getComputedStyle(h);
  const r = h.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { exists: true, hidden: h.hidden, display: cs.display, visible: !h.hidden && cs.display !== "none" && r.width > 0,
    rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height },
    hitOk: !!(hit && (hit === h || h.contains(hit))), vw: innerWidth, vh: innerHeight };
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
  return { handle: await b.evaluate(HANDLE_JS), block: pt.block, pt };
}

const MENU_INFO = `(() => {
  const m = document.getElementById("rdeBlockMenu");
  if(!m || m.hidden) return null;
  const r = m.getBoundingClientRect();
  const items = Array.from(m.querySelectorAll("[data-rde-bm]")).map(x => {
    const br = x.getBoundingClientRect();
    const hit = br.width > 0 ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2) : null;
    return { act: x.getAttribute("data-rde-bm"), label: (x.textContent || "").trim(), disabled: !!x.disabled,
      hit: !!(hit && (hit === x || x.contains(hit))) };
  });
  return { rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height },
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
async function clickMenuItem(act){
  const pt = await b.evaluate(`(() => { const x = document.querySelector('#rdeBlockMenu [data-rde-bm=${JSON.stringify(act)}]');
    if(!x) return null; const r = x.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, disabled: !!x.disabled,
      hit: !!(hit && (hit === x || x.contains(hit))) }; })()`);
  if(!pt) throw new Error("菜单项不存在：" + act);
  await b.mouseClick(pt.x, pt.y);
  await b.sleep(200);
  return pt;
}

const IMG_INFO = `(() => {
  const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
  const imgs = Array.from(document.querySelectorAll("#reqDocReaderBody img"));
  const caps = Array.from(document.querySelectorAll("#reqDocReaderBody .hg-img-cap"));
  const inp = bar && bar.querySelector(".hg-img-cap-input");
  const r = el => { if(!el) return null; const b = el.getBoundingClientRect();
    return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height }; };
  const hit = el => { if(!el) return false; const b = el.getBoundingClientRect();
    if(b.width < 1 || b.height < 1) return false;
    const h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!(h && (h === el || el.contains(h))); };
  return {
    count: imgs.length,
    imgs: imgs.map((im) => { const p = im.closest("p");
      return { title: im.getAttribute("title") || "", align: im.getAttribute("data-hg-align") || "",
        attrAlign: im.getAttribute("align") || "", width: im.getAttribute("width") || "",
        pAlign: p ? (p.style.textAlign || "") : "", rect: r(im) }; }),
    caps: caps.map(c => ({ text: c.textContent, rect: r(c), align: c.style.textAlign || "" })),
    bar: bar ? { hidden: bar.hidden, rect: r(bar), hit: hit(bar) } : null,
    input: inp ? { value: inp.value, focused: document.activeElement === inp, maxLength: inp.maxLength,
      rect: r(inp), hit: hit(inp) } : null,
    aligns: bar ? Array.from(bar.querySelectorAll("[data-hg-align]")).map(x => ({
      align: x.getAttribute("data-hg-align"), pressed: x.getAttribute("aria-pressed"), hit: hit(x) })) : []
  };
})()`;

async function clickImg(i){
  const found = await b.evaluate(`(() => { const im = document.querySelectorAll("#reqDocReaderBody img")[${i}];
    if(!im) return false; im.scrollIntoView({ block: "center", inline: "nearest" }); return true; })()`);
  if(!found) throw new Error("找不到第 " + i + " 张图片");
  await b.waitFor(`(() => { const im = document.querySelectorAll("#reqDocReaderBody img")[${i}];
    return !!(im && im.complete && im.naturalWidth > 0); })()`, "图片加载", 15000);
  await b.sleep(260);
  const pt = await b.evaluate(`(() => { const im = document.querySelectorAll("#reqDocReaderBody img")[${i}];
    const r = im.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await b.mouseClick(pt.x, pt.y);
  await b.waitFor(`(() => { const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
    return !!(bar && !bar.hidden && bar.getBoundingClientRect().width > 0); })()`, "图片浮条出现", 6000);
  await b.sleep(200);
}
async function fillCaption(text, mode){
  await b.realClick("#reqDocReaderBody .hg-img-bar .hg-img-cap-input", { scroll: false, settle: 100 });
  await b.evaluate(`(() => { const inp = document.querySelector("#reqDocReaderBody .hg-img-bar .hg-img-cap-input");
    inp.focus(); inp.select(); return true; })()`);
  if(mode === "clear") await b.backspace();
  else await b.typeText(text);
  await b.sleep(220);
}

try{
  wipeFixtures(); seedFixtures();
  api = makeApi(API_BASE, OWNER, PASS);
  await api.login();
  b = await new Browser("w2deep").start();
  await b.login(OWNER, PASS);
  await clearQuickStore();
  await b.evaluate(`(() => { window.__quick.delay = 200; window.__quick.docDelay = {}; window.__quick.payload = null;
    window.__quick.fail = false; return true; })()`);

  console.log("\n[A 速览收起跨刷新持久与缓存命中]");
  await b.openDocViaUi(A_ID, A_TITLE);
  await waitEditorReady();
  await waitCardReady();
  let qi = await b.evaluate(QUICK_INFO);
  let ci = await callsInfo();
  ok(qi.hasCard && qi.bodyText.indexOf(A_ID) >= 0 && ci.n === 1 && ci.calls[0].docId === A_ID,
    "打开甲篇自动生成速览 1 次：" + JSON.stringify({ n: ci.n, body: qi.bodyText.slice(0, 32) }));
  let store = await readStore();
  const sigA = store && store.docs && store.docs[A_ID] && store.docs[A_ID].sig;
  ok(!!sigA && store.auto.count === 1, "缓存写入且自动额度 1：" + JSON.stringify(store && store.auto));
  await b.realClick("#rrdQuickWrap .rrd-quick-x", { scroll: false, settle: 120 });
  await b.sleep(220);
  qi = await b.evaluate(QUICK_INFO);
  store = await readStore();
  ok(!qi.hasCard && qi.pill && store.dismiss && store.dismiss[A_ID] === sigA, "点 × 收起为胶囊并记入 dismiss");
  await b.shot("quick-dismiss-reload-1440");
  const callsBeforeReload = ci.n;
  await b.reloadApp();
  await b.openDocViaUi(A_ID, A_TITLE);
  await b.waitFor(`!!document.querySelector("#rrdQuickWrap .rrd-quick-pill")`, "刷新后仍为胶囊", 8000);
  await b.sleep(400);
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  store = await readStore();
  ok(qi.pill && !qi.hasCard && qi.pillHit && qi.wrapHidden === false, "刷新后收起状态保持为可点胶囊");
  ok(ci.n === 0, "刷新后不因收起状态重复请求：" + ci.n);
  ok(store && store.auto.count === 1, "刷新后不消耗自动额度：" + store.auto.count);
  ok(qi.pillTitle.indexOf("收起") >= 0, "胶囊提示收起原因：" + qi.pillTitle);
  await b.realClick("#rrdQuickWrap .rrd-quick-pill", { scroll: false, settle: 120 });
  await waitCardReady();
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  store = await readStore();
  ok(qi.hasCard && !qi.pill && qi.bodyText.indexOf(A_ID) >= 0, "点胶囊展开恢复缓存速览");
  ok(ci.n === 0, "展开命中缓存不发请求：" + ci.n);
  ok(store.dismiss && !store.dismiss[A_ID], "展开后清除收起记录");
  await b.reloadApp();
  await b.openDocViaUi(A_ID, A_TITLE);
  await waitCardReady();
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  store = await readStore();
  ok(qi.hasCard && qi.meta.indexOf("本机缓存") >= 0, "刷新后直接展示本机缓存并标明时间：" + qi.meta);
  ok(ci.n === 0 && store.auto.count === 1, "缓存跨刷新命中不发请求也不耗额度：" + JSON.stringify({ n: ci.n, auto: store.auto }));
  await b.shot("quick-cache-reload-1440");

  console.log("\n[B 能力关闭与缓存组合]");
  await b.evaluate(`(() => { localStorage.setItem("__e2eQuickCapOff", "1"); return true; })()`);
  await b.reloadApp();
  await b.openDocViaUi(A_ID, A_TITLE);
  await waitCardReady();
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  ok(qi.hasCard && qi.bodyText.indexOf(A_ID) >= 0 && ci.n === 0, "能力关闭但本机有新鲜缓存仍展示且不发请求");
  await b.evaluate(`(() => { const k = ${JSON.stringify(storeKey)};
    const s = JSON.parse(localStorage.getItem(k)); s.docs[${JSON.stringify(A_ID)}].sig = "stale-sig-old";
    localStorage.setItem(k, JSON.stringify(s)); return true; })()`);
  await b.reloadApp();
  await b.openDocViaUi(A_ID, A_TITLE);
  await waitCardReady();
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  ok(qi.hasCard && qi.stale && qi.meta.indexOf("内容已更新") >= 0 && qi.bodyText.indexOf(A_ID) >= 0,
    "能力关闭时过期缓存保留展示并标可能过期：" + qi.meta);
  ok(ci.n === 0, "能力关闭时不对过期缓存发请求：" + ci.n);
  await b.shot("quick-cap-off-stale-1440");
  await clearQuickStore();
  await b.reloadApp();
  await b.openDocViaUi(A_ID, A_TITLE);
  await b.sleep(900);
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  ok(qi.wrapHidden && !qi.hasCard && !qi.pill && ci.n === 0, "能力关闭且无缓存整块隐藏且不发请求");
  await b.evaluate(`(() => { localStorage.removeItem("__e2eQuickCapOff"); return true; })()`);
  await b.reloadApp();

  console.log("\n[C 速览注入转义安全]");
  await clearQuickStore();
  const XSS_PAYLOAD = {
    summary: "- 结论：<img src=x onerror=\"window.__xss=1\"> <script>window.__xss=2</script> [链接](javascript:window.__xss=3)\n"
      + "- 第二条：<b>粗体标签应转义</b> & <svg onload=\"window.__xss=5\">\n"
      + "- 第三条：\" onmouseover=\"window.__xss=4\" 文本",
    sections: [{ slug: "s1", heading: "<img src=x onerror=\"window.__xss=6\">背景", head: 0, quote: "" }]
  };
  await b.evaluate(`(() => { window.__quick.payload = ${JSON.stringify(XSS_PAYLOAD)}; window.__quick.delay = 150; return true; })()`);
  await b.openDocViaUi(A_ID, A_TITLE);
  await waitCardReady();
  await b.sleep(400);
  const xss = await b.evaluate(`(() => {
    const wrap = document.getElementById("rrdQuickWrap");
    const body = wrap.querySelector(".rrd-quick-body");
    const secs = wrap.querySelector(".rrd-quick-secs");
    return { xss: window.__xss, tags: wrap.querySelectorAll("script,img,svg,iframe,a").length,
      bodyHTML: body ? body.innerHTML : "", secText: secs ? secs.textContent : "",
      secHTML: secs ? secs.innerHTML : "", lis: wrap.querySelectorAll(".rrd-quick-body li").length }; })()`);
  ok(xss.xss === undefined, "摘要注入的脚本与事件处理未执行：" + xss.xss);
  ok(xss.tags === 0, "卡片内没有注入的 script/img/svg/iframe/a 元素：" + xss.tags);
  ok(xss.bodyHTML.indexOf("&lt;script&gt;") >= 0 && xss.bodyHTML.indexOf("&lt;img") >= 0
    && xss.bodyHTML.indexOf("<a") < 0 && xss.bodyHTML.indexOf("href") < 0 && xss.lis === 3,
    "摘要标签按文本转义、链接不生成可点锚点：" + xss.bodyHTML.slice(0, 140));
  ok(xss.secText.indexOf("<img") >= 0 && xss.secHTML.indexOf("<img") < 0, "章节标题按文本转义：" + xss.secText);
  await b.evaluate(`(() => { window.__quick.payload = null; return true; })()`);
  await b.shot("quick-xss-escaped-1440");

  console.log("\n[D 生成竞态与加载中保存]");
  await clearQuickStore();
  await b.reloadClean();
  await b.evaluate(`(() => { window.__quick.docDelay = {}; window.__quick.docDelay[${JSON.stringify(A_ID)}] = 9000;
    window.__quick.docDelay[${JSON.stringify(B_ID)}] = 120; window.__quick.delay = 200; return true; })()`);
  await b.openDocViaUi(A_ID, A_TITLE);
  await b.waitFor(`!!document.querySelector("#rrdQuickWrap .rrd-quick-card.loading")`, "甲篇加载中", 6000);
  await b.openDocViaUi(B_ID, B_TITLE);
  await waitCardReady();
  qi = await b.evaluate(QUICK_INFO);
  ok(qi.bodyText.indexOf(B_ID) >= 0 && qi.bodyText.indexOf(A_ID) < 0, "切换乙篇后卡片只显示乙篇摘要：" + qi.bodyText.slice(0, 36));
  await b.sleep(8800);
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  store = await readStore();
  ok(qi.bodyText.indexOf(B_ID) >= 0 && qi.bodyText.indexOf(A_ID) < 0, "甲篇迟到响应不覆盖乙篇卡片");
  ok(ci.calls.some(c => c.docId === A_ID) && ci.calls.some(c => c.docId === B_ID), "两个文档都发过摘要请求：" + ci.n);
  ok(store && store.docs && !!store.docs[B_ID] && !store.docs[A_ID], "缓存只写入乙篇，不含被切走的甲篇");
  await b.evaluate(`(() => { window.__quick.docDelay = {}; window.__quick.delay = 200; return true; })()`);

  /* 加载中编辑保存：响应回来应标过期且不写缓存 */
  await clearQuickStore();
  await b.reloadClean();
  await b.evaluate(`(() => { window.__quick.docDelay = {};
    window.__quick.docDelay[${JSON.stringify(A_ID)}] = 12000; return true; })()`);
  await b.openDocViaUi(A_ID, A_TITLE);
  await b.waitFor(`!!document.querySelector("#rrdQuickWrap .rrd-quick-card.loading")`, "甲篇加载中（保存用例）", 6000);
  const mark = "加载中保存标记";
  const para = await b.evaluate(`(() => {
    const ps = document.querySelectorAll("#reqDocReaderBody .vditor-reset p");
    const p = ps[ps.length - 1]; if(!p) return null;
    p.scrollIntoView({ block: "center" });
    const r = p.getBoundingClientRect();
    return { x: r.right - 10, y: r.top + r.height / 2 }; })()`);
  ok(!!para, "找到末尾段落用于加载中输入");
  await b.mouseClick(para.x, para.y);
  await b.sleep(200);
  await b.end();
  await b.typeText(mark);
  await waitSavedDoc(A_ID, c => c.indexOf(mark) >= 0, "加载中保存标记落库", 20000);
  await b.waitFor(`(() => { const c = document.querySelector("#rrdQuickWrap .rrd-quick-card");
    return !!(c && !c.classList.contains("loading") && c.querySelector(".rrd-quick-body")); })()`, "迟到响应渲染完成", 16000);
  await b.sleep(200);
  qi = await b.evaluate(QUICK_INFO);
  store = await readStore();
  ok(qi.stale && qi.meta.indexOf("内容已更新") >= 0, "加载中保存后迟到响应标记为过期：" + qi.meta);
  ok(store && store.docs && !store.docs[A_ID], "过期响应不写入本机缓存");
  await b.evaluate(`(() => { window.__quick.docDelay = {}; return true; })()`);
  /* 还原甲篇正文，后续块测试按固定结构走 */
  mysql(`UPDATE requirement_doc SET content='${sqlEsc(A_MD)}', updated_at=NOW() WHERE id='${A_ID}'`);
  await b.sleep(300);

  console.log("\n[E 300 字门槛精确边界]");
  await clearQuickStore();
  await b.reloadClean();
  await b.openDocViaUi(C_ID, C_TITLE);
  await b.sleep(900);
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  ok(qi.wrapHidden && !qi.hasCard && !qi.pill && ci.n === 0, "299 字：不显示卡片/胶囊且不发请求");
  mysql(`UPDATE requirement_doc SET content='${"甲".repeat(300)}', updated_at=NOW() WHERE id='${C_ID}'`);
  await b.reloadClean();
  await b.openDocViaUi(C_ID, C_TITLE);
  await waitCardReady();
  qi = await b.evaluate(QUICK_INFO);
  ci = await callsInfo();
  ok(qi.hasCard && ci.n === 1 && ci.calls[0].docId === C_ID, "300 字：达到门槛触发自动速览：" + ci.n);

  console.log("\n[F 块手柄滚动收起与真实菜单操作]");
  await clearQuickStore();
  await b.evaluate(`(() => { localStorage.setItem("__e2eQuickCapOff", "1"); return true; })()`);
  await b.reloadClean();
  await b.openDocViaUi(A_ID, A_TITLE);
  await waitEditorReady();
  await b.sleep(300);
  /* 诊断滚动容器与滚动事件命中情况 */
  await b.evaluate(`(() => { window.__scrollDiag = { vb: 0, doc: 0 };
    const vb = document.getElementById("view-requirements");
    if(vb) vb.addEventListener("scroll", () => { window.__scrollDiag.vb++; }, { passive: true });
    document.addEventListener("scroll", () => { window.__scrollDiag.doc++; }, true);
    return true; })()`);
  const hvScroll = await hoverBlock("背景与目标");
  ok(hvScroll.handle.visible && hvScroll.handle.hitOk, "悬停段落出现手柄");
  const beforeScroll = await b.evaluate(`(() => { const vb = document.getElementById("view-requirements");
    return { vbTop: vb ? vb.scrollTop : -1, y: window.scrollY }; })()`);
  await b.wheel(720, 480, 300);
  await b.sleep(240);
  const afterScroll = await b.evaluate(`(() => { const vb = document.getElementById("view-requirements");
    const d = window.__scrollDiag || {};
    let sc = document.getElementById("reqDocReader"), sid = "";
    while(sc && sc !== document.body && sc !== document.documentElement){
      if(/(auto|scroll)/.test(getComputedStyle(sc).overflowY)){ sid = sc.id || sc.className; break; }
      sc = sc.parentElement; }
    return { vbTop: vb ? vb.scrollTop : -1, y: window.scrollY, diag: d, scroller: sid }; })()`);
  note("滚动诊断：" + JSON.stringify({ before: beforeScroll, after: afterScroll }));
  ok(afterScroll.vbTop > beforeScroll.vbTop || afterScroll.y > beforeScroll.y, "真实滚轮使正文滚动");
  const hidAfterScroll = await b.evaluate(HANDLE_JS);
  ok(!hidAfterScroll.visible, "正文滚动后块手柄收起：" + JSON.stringify({ visible: hidAfterScroll.visible, hidden: hidAfterScroll.hidden }));
  const hvMenu = await openBlockMenu("背景与目标");
  ok(!!(await b.evaluate(MENU_INFO)), "滚动后重新悬停可打开块菜单");
  /* 选一个避开了块菜单、代码块悬浮条等 fixed 覆盖层且落在正文滚动区内的点滚轮 */
  const menuPt = await b.evaluate(`(() => { const m = document.getElementById("rdeBlockMenu");
    const r = m.getBoundingClientRect();
    const vb = document.getElementById("view-requirements");
    const okPt = (x, y) => { if(x < 10 || y < 10 || x > innerWidth - 10 || y > innerHeight - 10) return false;
      if(x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) return false;
      const el = document.elementFromPoint(x, y);
      if(!el || el.closest(".hg-vd-cbar") || el.closest(".rde-ctx")) return false;
      return !!el.closest("#view-requirements"); };
    let pt = null;
    for(const x of [Math.round(r.right + 120), Math.round(r.left + 80), 720, 900]){
      for(let y = 140; y <= innerHeight - 140; y += 40){ if(okPt(x, y)){ pt = { x, y }; break; } }
      if(pt) break;
    }
    return pt ? { x: pt.x, y: pt.y, before: vb.scrollTop } : null; })()`);
  ok(!!menuPt, "找到菜单外且落在正文上的滚轮点：" + JSON.stringify(menuPt));
  await b.mouseMove(menuPt.x, menuPt.y);
  await b.wheel(menuPt.x, menuPt.y, 300);
  await b.sleep(240);
  const menuAfterScroll = await b.evaluate(`(() => { const m = document.getElementById("rdeBlockMenu");
    const vb = document.getElementById("view-requirements");
    return { hidden: !m || m.hidden, scrollTop: vb ? vb.scrollTop : -1 }; })()`);
  ok(menuAfterScroll.scrollTop > menuPt.before, "菜单打开时滚轮仍能滚动正文：" + JSON.stringify(menuAfterScroll));
  ok(menuAfterScroll.hidden, "正文滚动后块菜单收起：" + JSON.stringify(menuAfterScroll));
  await b.shot("blocks-scroll-closed-1440");

  /* 表格 / 代码块 / 高亮块：悬停出手柄，菜单无「转为」但保留移动/复制/删除 */
  for(const [label, match, act] of [["表格", "列A", "table"], ["代码块", "const a = 1;", "code"], ["高亮块", "高亮块内容", "callout"]]){
    await scrollReaderTop();
    const hv = await openBlockMenu(match);
    const mi = await b.evaluate(MENU_INFO);
    ok(hv.handle.visible && !!mi && mi.items.length === 4 && !mi.items.some(x => x.act.startsWith("conv:"))
      && ["up", "down", "dup", "del"].every(a => mi.items.some(x => x.act === a && x.hit)),
      label + "悬停出现手柄，菜单无转选项且四个操作可命中：" + JSON.stringify(mi && mi.items.map(x => x.act + (x.disabled ? "(x)" : ""))));
    if(act === "callout"){
      ok(mi.items.every(x => x.hit) && mi.rect.left >= 0 && mi.rect.right <= mi.vw + 1 && mi.rect.top >= 0 && mi.rect.bottom <= mi.vh + 1,
        "高亮块菜单在视口内且条目可命中：" + JSON.stringify(rrect(mi.rect)));
      await b.shot("blocks-menu-callout-1440");
    }
    await b.escape();
    await b.sleep(160);
  }

  /* 首块上移禁用 / 末块下移禁用 */
  await scrollReaderTop();
  await openBlockMenu("深测长文甲");
  let miFirst = await b.evaluate(MENU_INFO);
  ok(miFirst && miFirst.items.find(x => x.act === "up").disabled && !miFirst.items.find(x => x.act === "down").disabled,
    "首块上移禁用、下移可用：" + JSON.stringify(miFirst && miFirst.items.map(x => x.act + (x.disabled ? "(x)" : ""))));
  await b.escape();
  await b.sleep(160);
  await openBlockMenu("结尾段落");
  let miLast = await b.evaluate(MENU_INFO);
  ok(miLast && miLast.items.find(x => x.act === "down").disabled && !miLast.items.find(x => x.act === "up").disabled,
    "末块下移禁用、上移可用");
  await b.escape();
  await b.sleep(160);

  /* 真实点击复制本块并落库 */
  await openBlockMenu("引用块：用于块菜单检查。");
  let clickPt = await clickMenuItem("dup");
  ok(clickPt.hit && !clickPt.disabled, "点击菜单「复制本块」");
  await waitSavedDoc(A_ID, c => (c.match(/引用块：用于块菜单检查。/g) || []).length === 2, "复制引用块落库");
  ok(await b.evaluate(`Array.from(document.querySelectorAll("#reqDocReaderBody blockquote")).filter(b => (b.textContent || "").indexOf("引用块：用于块菜单检查。") >= 0).length === 2`),
    "正文出现两块相同引用");
  /* 删除其中一块并落库 */
  await openBlockMenu("引用块：用于块菜单检查。");
  clickPt = await clickMenuItem("del");
  ok(clickPt.hit && !clickPt.disabled, "点击菜单「删除本块」");
  await waitSavedDoc(A_ID, c => (c.match(/引用块：用于块菜单检查。/g) || []).length === 1, "删除复制引用块落库");
  /* 末块真实上移并落库 */
  await openBlockMenu("结尾段落");
  clickPt = await clickMenuItem("up");
  ok(clickPt.hit && !clickPt.disabled, "点击菜单「上移」");
  await waitSavedDoc(A_ID, c => c.indexOf("结尾段落") < c.indexOf("实现段落"), "末块上移落库");
  ok(await b.evaluate(`(() => { const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']");
    const kids = Array.from(el.children).map(n => n.textContent || "");
    const a = kids.findIndex(t => t.indexOf("结尾段落") >= 0), bb = kids.findIndex(t => t.indexOf("实现段落") >= 0);
    return a >= 0 && bb >= 0 && a < bb; })()`), "DOM 中结尾段落排到实现段落之前");
  await b.shot("blocks-real-actions-1440");
  /* 还原甲篇正文 */
  mysql(`UPDATE requirement_doc SET content='${sqlEsc(A_MD)}', updated_at=NOW() WHERE id='${A_ID}'`);
  await b.evaluate(`(() => { localStorage.removeItem("__e2eQuickCapOff"); return true; })()`);

  console.log("\n[G 图片题注与同址多图边界]");
  await clearQuickStore();
  await b.reloadClean();
  await b.openDocViaUi(IMG_ID, IMG_TITLE);
  await waitEditorReady();
  let ii = await b.evaluate(IMG_INFO);
  ok(ii.count === 2 && ii.caps.length === 0 && ii.imgs.every(x => !x.title && !x.align && !x.pAlign),
    "同址两图初始无题注无对齐：" + JSON.stringify({ count: ii.count, caps: ii.caps.length }));
  await clickImg(0);
  ii = await b.evaluate(IMG_INFO);
  ok(ii.bar && !ii.bar.hidden && ii.input && ii.input.value === "" && ii.input.maxLength === 120,
    "点第 1 张图出现浮条，题注输入为空且限长 120");
  const CAP1 = '图一 "引号" <b>&</b> 注';
  const CAP2 = "第二张图注";
  await fillCaption(CAP1);
  ok(await b.evaluate(`(() => { const c = document.querySelectorAll("#reqDocReaderBody .hg-img-cap");
    return c.length === 1 && c[0].textContent === ${JSON.stringify(CAP1)}; })()`), "输入题注实时显示到第 1 张图下方");
  await b.enter();
  await b.sleep(220);
  await clickImg(1);
  ii = await b.evaluate(IMG_INFO);
  ok(ii.input && ii.input.value === "" && ii.aligns.every(x => x.pressed !== "true"), "切到第 2 张图题注与对齐互不影响（为空、未选中）");
  await b.realClick("#reqDocReaderBody .hg-img-bar [data-hg-align='right']", { scroll: false, settle: 80 });
  await b.sleep(180);
  await fillCaption(CAP2);
  await b.enter();
  await b.sleep(220);
  ii = await b.evaluate(IMG_INFO);
  ok(ii.imgs[0].pAlign === "" && ii.imgs[0].title === CAP1 && ii.imgs[1].pAlign === "right" && ii.imgs[1].title === CAP2,
    "两图题注与对齐各自独立：" + JSON.stringify(ii.imgs.map(x => ({ align: x.pAlign, title: x.title }))));
  ok(ii.caps.length === 2 && ii.caps[0].text === CAP1 && ii.caps[1].text === CAP2 && ii.caps[1].align === "right",
    "两条题注显示层分别挂在对应图片后：" + JSON.stringify(ii.caps.map(c => ({ t: c.text, a: c.align }))));
  const savedImg = await waitSavedDoc(IMG_ID, c => c.indexOf("title=") >= 0 && c.indexOf("align=\"right\"") >= 0,
    "两图题注与对齐保存落库");
  note("保存后的图片源码：" + savedImg.replace(/\n+/g, " ⏎ "));
  ok(savedImg.indexOf('title="图一&#32;&quot;引号&quot;&#32;&lt;b&gt;&amp;&lt;/b&gt;&#32;注"') >= 0,
    "带引号题注以 HTML 形态保存并转义（空格/引号/尖括号/和号）：" + savedImg.slice(0, 140));
  ok((savedImg.match(/<img\b/g) || []).length === 2, "两图都保存为 HTML img 标签");
  await b.shot("images-captions-1440");

  /* 重开回读 */
  await b.reloadClean();
  await b.openDocViaUi(IMG_ID, IMG_TITLE);
  await waitEditorReady();
  await b.waitFor(`(() => { const ims = Array.from(document.querySelectorAll("#reqDocReaderBody img"));
    return ims.length === 2 && ims.every(im => im.complete && im.naturalWidth > 0); })()`, "图片加载", 15000);
  await b.sleep(400);
  ii = await b.evaluate(IMG_INFO);
  ok(ii.caps.length === 2 && ii.caps[0].text === CAP1 && ii.caps[1].text === CAP2,
    "重开后题注显示层原样回读（含引号与标签字符）：" + JSON.stringify(ii.caps.map(c => c.text)));
  ok(ii.imgs[0].pAlign === "" && ii.imgs[1].pAlign === "right" && ii.imgs[0].title === CAP1 && ii.imgs[1].title === CAP2,
    "重开后两图对齐与 title 各自保留：" + JSON.stringify(ii.imgs.map(x => ({ a: x.pAlign, t: x.title }))));
  await clickImg(0);
  ii = await b.evaluate(IMG_INFO);
  ok(ii.input && ii.input.value === CAP1 && ii.aligns.every(x => x.pressed !== "true"),
    "重开后点第 1 张图浮条回显题注且未误激活对齐：" + JSON.stringify(ii.input));
  await clickImg(1);
  ii = await b.evaluate(IMG_INFO);
  ok(ii.input && ii.input.value === CAP2 && ii.aligns.find(x => x.align === "right").pressed === "true",
    "重开后点第 2 张图回显题注与右对齐激活态");

  /* Esc 还原：输入时不落库，Esc 后恢复原题注 */
  await clickImg(0);
  await b.realClick("#reqDocReaderBody .hg-img-bar .hg-img-cap-input", { scroll: false, settle: 100 });
  await b.evaluate(`(() => { const inp = document.querySelector("#reqDocReaderBody .hg-img-bar .hg-img-cap-input");
    inp.focus(); inp.select(); return true; })()`);
  await b.typeText("临时改的题注");
  await b.sleep(180);
  const liveTmp = await b.evaluate(`(() => { const c = document.querySelectorAll("#reqDocReaderBody .hg-img-cap")[0];
    return c ? c.textContent : ""; })()`);
  ok(liveTmp === "临时改的题注", "输入时显示层实时更新为临时题注");
  await b.escape();
  await b.sleep(260);
  ii = await b.evaluate(IMG_INFO);
  const afterEscDb = mysql(`SELECT content FROM requirement_doc WHERE id='${IMG_ID}'`);
  ok(ii.caps[0].text === CAP1 && ii.input.value === CAP1, "Esc 后题注与输入框还原为原题注：" + JSON.stringify(ii.caps[0].text));
  ok(afterEscDb.indexOf("临时改的题注") < 0 && afterEscDb.indexOf(CAP2) >= 0, "Esc 还原后未把临时题注落库");
  await b.sleep(900);
  ok(mysql(`SELECT content FROM requirement_doc WHERE id='${IMG_ID}'`).indexOf("临时改的题注") < 0, "等待自动保存周期后仍无临时题注");

  /* 点题注显示层：选中上面的图片并聚焦输入框 */
  await b.realClick("#reqDocReaderBody .hg-img-cap", { scroll: false, settle: 160 });
  await b.sleep(320);
  ii = await b.evaluate(IMG_INFO);
  const capClick = await b.evaluate(`(() => { const bar = document.querySelector("#reqDocReaderBody .hg-img-bar");
    const frame = document.querySelector("#reqDocReaderBody .hg-img-frame");
    const inp = document.querySelector("#reqDocReaderBody .hg-img-cap-input");
    return { focused: document.activeElement === inp, barVisible: !!(bar && !bar.hidden),
      frameVisible: !!(frame && !frame.hidden), value: inp ? inp.value : "" }; })()`);
  ok(capClick.focused && capClick.barVisible && capClick.frameVisible && capClick.value === CAP1,
    "点击题注显示层选中图片并聚焦题注输入：" + JSON.stringify(capClick));

  /* 清除第 2 张图题注：显示层移除，对齐保留 */
  await clickImg(1);
  await fillCaption("", "clear");
  await b.enter();
  await b.sleep(260);
  const savedCleared = await waitSavedDoc(IMG_ID, c => c.indexOf(CAP2) < 0 && c.indexOf("align=\"right\"") >= 0, "清除题注落库");
  ii = await b.evaluate(IMG_INFO);
  ok(ii.caps.length === 1 && ii.caps[0].text === CAP1 && ii.imgs[1].title === "" && ii.imgs[1].pAlign === "right",
    "清除第 2 张图题注后显示层消失、右对齐与第 1 张图题注保留：" + JSON.stringify({ caps: ii.caps.map(c => c.text), img1: ii.imgs[1] }));
  ok(savedCleared.indexOf("align=\"right\"") >= 0 && savedCleared.indexOf(CAP2) < 0, "清除后的源码保留对齐且无旧题注");

  /* 悬停题注显示层映射到图片块手柄 */
  const capHover = await b.evaluate(`(() => { const cap = document.querySelector("#reqDocReaderBody .hg-img-cap");
    if(!cap) return null; cap.scrollIntoView({ block: "center" }); const r = cap.getBoundingClientRect();
    const im = document.querySelector("#reqDocReaderBody img"); const ir = im.closest("p").getBoundingClientRect();
    return { x: r.left + Math.min(80, r.width / 2), y: r.top + r.height / 2,
      pRect: { left: ir.left, top: ir.top, right: ir.right, bottom: ir.bottom } }; })()`);
  ok(!!capHover, "找到题注显示层");
  await b.sleep(240);
  await b.mouseMove(capHover.x, capHover.y);
  await b.sleep(200);
  await b.mouseMove(capHover.x + 1, capHover.y + 1);
  await b.sleep(340);
  const hCap = await b.evaluate(HANDLE_JS);
  const cp = capHover.pRect;
  /* 图片段很高时块顶部可能已滚出视口：手柄左缘贴段左侧，纵向夹在视口内且不越出段范围 */
  ok(hCap.visible && hCap.hitOk && hCap.rect.right <= cp.left + 2 && cp.left - hCap.rect.right <= 14
    && hCap.rect.top >= Math.max(6, cp.top + 1) - 2 && hCap.rect.top <= cp.bottom,
    "悬停题注映射到图片段块手柄（贴近图片段左缘并夹在视口内）：" + JSON.stringify({ handle: rrect(hCap.rect), p: rrect(cp) }));
  await b.shot("images-caption-hover-handle-1440");

  console.log("\n[H 汇总]");
  ok(b.errors.length === 0, "无 JS 异常：" + JSON.stringify(b.errors.slice(0, 3)));
  ok(b.netErrors.length === 0, "无网络错误：" + JSON.stringify(b.netErrors.slice(0, 3)));
  console.log("\n结果：PASS " + passed + " / FAIL " + failed);
  if(failed) console.log("失败项：" + JSON.stringify(failures, null, 1));
  if(notes.length) console.log("备注：" + JSON.stringify(notes, null, 1));
  if(b.shots.length) console.log("截图：" + JSON.stringify(b.shots));
  try{ b.stop(); }catch(e){}
  wipeFixtures();
  process.exit(failed ? 1 : 0);
}catch(e){
  console.log("\n中断：" + e.stack);
  console.log("结果（中断）：PASS " + passed + " / FAIL " + failed);
  if(b){ console.log("JS errors:", JSON.stringify(b.errors), "netErrors:", JSON.stringify(b.netErrors));
    try{ b.stop(); }catch(_){ /* noop */ } }
  try{ wipeFixtures(); }catch(_){ /* noop */ }
  process.exit(2);
}
