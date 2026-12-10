/* 批次 1 验收：DOC-2 空文档 / IA-1+DOC-3 深链与地址栏 / MSG-1 390 消息页头
 * 数据：admin + SXk01，自建 3 篇文档（空 / A / B），结束删除。
 * 运行前需 8081 预览 + 8080 后端在线。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "SXk01";
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-10-批次1";
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.bad = [];
    ws.addEventListener("message", e => this.onMessage(e.data)); }
  onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return;
    }
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      this.errors.push((d.exception && d.exception.description) || d.text);
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    }
    if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.includes("/api/")) {
      this.bad.push(m.params.response.status + " " + m.params.response.url.replace(BASE, ""));
    }
  }
  send(method, params = {}, sid) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { resolve: res, reject: rej }));
  }
}
async function openBrowser(w, h) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-b1-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=" + w + "," + h, "about:blank"], { stdio: "ignore" });
  const pf = path.join(profile, "DevToolsActivePort");
  let port = null;
  for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(pf, "utf8").split("\n")[0]); } catch { await sleep(100); } }
  let v = null;
  for (let i = 0; i < 80 && !v; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) v = await r.json(); } catch { await sleep(200); } }
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener("open", r, { once: true }); ws.addEventListener("error", j, { once: true }); });
  const cdp = new Cdp(ws);
  const t = await cdp.send("Target.createTarget", { url: "about:blank" });
  const sid = (await cdp.send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(d + ".enable", {}, sid);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sid); } catch { /* 忽略 */ }
  const hh = {
    call: (m, p) => cdp.send(m, p, sid), errors: cdp.errors, bad: cdp.bad,
    async evaluate(expr) {
      const r = await hh.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    },
    async waitFor(expr, label, timeout = 20000) {
      const end = Date.now() + timeout; let last;
      while (Date.now() < end) {
        try { last = await hh.evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
        await sleep(150);
      }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    },
    async shot(name) {
      await sleep(250);
      const r = await hh.call("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    },
    close() { try { child.kill("SIGKILL"); } catch { /* 忽略 */ } }
  };
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  return hh;
}
async function loginAs(h, user, pass) {
  await h.call("Page.navigate", { url: BASE + "/login.html" });
  await h.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await h.evaluate(`(() => { const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));};set("uName",${JSON.stringify(user)});set("uPass",${JSON.stringify(pass)});document.getElementById("btnLogin").click();return true;})()`);
  await h.waitFor("location.pathname.indexOf('/login')===-1 && document.body && !!document.body.dataset.view", "登录完成");
  await h.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "初始化", 30000);
  await h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select",{});return true;})()`);
  await sleep(800);
}
async function api(h, code) {
  return h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");try{${code}}catch(e){return {__error:e.message,code:e.code};}})()`);
}
async function layout(h, width, height) {
  await h.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 640 });
  await h.waitFor(`document.body.dataset.layout === ${JSON.stringify(width < 640 ? "mobile" : width < 1024 ? "tablet" : "desktop")}`, "布局 " + width, 8000);
  await sleep(500);
}

let failed = 0;
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };

let ids = { empty: null, a: null, b: null };
const hash = h => h.evaluate(`window.location.hash`);
const readerTitle = h => h.evaluate(`(() => { const t=document.querySelector(".rrd-title-text"); return t?t.innerText.trim():""; })()`);

async function openViaDeepLink(h, id) {
  await h.evaluate(`window.location.hash = ${JSON.stringify("#/requirements?doc=" + id + "&view=read")}`);
  await h.call("Page.reload");
  await h.waitFor(`document.body.dataset.view === "requirements"`, "深链落到文档视图", 25000);
  await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent || document.querySelector("#reqDocReader .rrd-empty-title")`, "阅读区就绪", 25000);
  await sleep(600);
}

(async () => {
  const h = await openBrowser(1440, 900);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    const created = await api(h, `
      const p=await API.get("/api/reqs",{limit:5}); const proj=(p.items||p)[0];
      const tag="E2E批次1-"+Date.now();
      const e=await API.post("/api/req-docs",{reqId:proj.id,title:tag+"-空文档",docType:"requirement",content:"",format:"html"});
      const a=await API.post("/api/req-docs",{reqId:proj.id,title:tag+"-A",docType:"requirement",content:"# A 文档\\n\\n甲文正文。",format:"markdown"});
      const b=await API.post("/api/req-docs",{reqId:proj.id,title:tag+"-B",docType:"requirement",content:"# B 文档\\n\\n乙文正文。",format:"markdown"});
      const fe=await API.get("/api/req-docs/"+e.id);
      return {empty:{id:e.id,title:fe.title,content:fe.content,format:fe.format},a:{id:a.id,title:a.title},b:{id:b.id,title:b.title}};`);
    R.created = { empty: created.empty && created.empty.id, a: created.a && created.a.id, b: created.b && created.b.id };
    if (!created || !created.empty || !created.empty.id) throw new Error("创建测试文档失败：" + JSON.stringify(created));
    ids = { empty: created.empty.id, a: created.a.id, b: created.b.id };
    const tEmpty = created.empty.title, tA = created.a.title, tB = created.b.title;
    assert(!!ids.empty && !!ids.a && !!ids.b, "三篇测试文档已创建");

    console.log("\n[DOC-2/1440] 空文档：单一主操作 + 编辑后标题可见可写");
    await openViaDeepLink(h, ids.empty);
    await h.waitFor(`document.getElementById("reqDocReader").classList.contains("is-empty-doc")`, "空文档标记", 15000);
    const d2 = await h.evaluate(`(() => {
      const box=document.getElementById("reqDocReader");
      const primary=[...box.querySelectorAll(".btn.primary")].filter(b=>b.offsetParent);
      const head=box.querySelector(".rrd-edit-cta");
      const cta=box.querySelector("[data-rrd-empty-edit]");
      return { primaryCount:primary.length, primaryText:primary.map(b=>b.innerText.trim()),
        headPrimary:!!(head&&head.classList.contains("primary")), headText:head?head.innerText.trim():"",
        ctaVisible:!!(cta&&cta.offsetParent), emptyTitle:(box.querySelector(".rrd-empty-title")||{}).innerText||"" };
    })()`);
    R.emptyDoc = d2;
    await h.shot("doc2-1440-empty-reader.png");
    assert(d2.primaryCount === 1, "空文档只有 1 个 primary（实际 " + d2.primaryCount + "：" + d2.primaryText.join(" / ") + "）");
    assert(d2.primaryText.length === 1 && d2.primaryText[0].indexOf("开始写正文") >= 0, "唯一 primary 是「开始写正文」");
    assert(d2.headPrimary === false, "标题行「编辑」已降为次级");
    assert(d2.ctaVisible, "空态主操作可见");
    await h.evaluate(`document.querySelector("[data-rrd-empty-edit]").click()`);
    await h.waitFor(`!!document.querySelector(".rrd-inline-title")`, "进入就地编辑", 20000);
    await h.waitFor(`(() => { const c=document.querySelector("#reqDocReaderBody canvas"); return !!c && c.getBoundingClientRect().height > 40; })()`, "画布绘制", 25000);
    await sleep(500);
    const vis = await h.evaluate(`(() => {
      const t=document.querySelector(".rrd-inline-title"); const r=t.getBoundingClientRect();
      const box=document.getElementById("reqDocReader");
      return { top:r.top, h:r.height, visible:r.top>=0 && r.bottom<=innerHeight && r.height>10, value:t.value,
        editing:box.classList.contains("is-editing") };
    })()`);
    R.emptyEdit = vis;
    await h.shot("doc2-1440-empty-editing.png");
    assert(vis.editing, "已进入编辑态");
    assert(vis.visible, "空文档进入编辑后标题在视口内（top=" + Math.round(vis.top) + ", h=" + Math.round(vis.h) + "）");
    /* 直接输入正文：点画布左上角后插入文字 */
    const rect = await h.evaluate(`(() => { const c=document.querySelector("#reqDocReaderBody canvas"); if(!c) return null;
      c.scrollIntoView({block:"center"}); const r=c.getBoundingClientRect();
      return {x:r.left+Math.min(60,r.width/2), y:r.top+Math.min(48,r.height/2)}; })()`);
    if (!rect) throw new Error("找不到画布坐标");
    await h.call("Input.dispatchMouseEvent", { type: "mousePressed", x: rect.x, y: rect.y, button: "left", clickCount: 1 });
    await h.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: rect.x, y: rect.y, button: "left", clickCount: 1 });
    await h.call("Input.insertText", { text: "空文档直接输入的正文" });
    await h.waitFor(`/已自动保存 · \\d{2}:\\d{2}/.test((document.getElementById("rrdInlineState")||{}).textContent||"")`, "输入后自动保存", 20000);
    const savedEmpty = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(ids.empty)});return {hasText:(d.content||"").indexOf("空文档直接输入的正文")>=0,format:d.format};`);
    R.emptyTyped = savedEmpty;
    assert(savedEmpty && savedEmpty.hasText, "输入正文已落库（可在 2 秒自动保存周期内直接写）");
    /* 放弃回滚到空 */
    await h.evaluate(`document.querySelector('[data-rrd-inline="discard"]').click()`);
    await h.waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "放弃确认框", 5000);
    await h.evaluate(`document.getElementById("dlgConfirmOk").click()`);
    await h.waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "退出编辑", 20000);
    await sleep(600);
    const restored = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(ids.empty)});return {content:d.content,format:d.format};`);
    assert(restored && restored.content === created.empty.content && restored.format === created.empty.format, "放弃后空文档回到打开时的空正文");

    console.log("\n[IA-1/1440] 深链、地址栏跟随、刷新与后退前进");
    await h.evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true))`);
    await h.waitFor(`import("./js/views/requirements.js").then(m => !!(m.reqDocList||[]).find(d => d.id === ${JSON.stringify(ids.a)}) && (m.reqDocList||[]).some(d => d.id === ${JSON.stringify(ids.b)}))`, "A/B 进入列表", 30000);
    const openRet = await h.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(ids.a)}, -1))`);
    assert(openRet !== false, "同页打开 A 未被编辑态拦截");
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(tA)}`, "打开 A", 25000);
    await h.waitFor(`window.location.hash.indexOf("doc=${ids.a}") >= 0 && window.location.hash.indexOf("view=read") >= 0`, "地址栏跟随 A", 10000);
    const hA = await hash(h);
    R.hashA = hA;
    assert(hA.indexOf("doc=" + ids.a) >= 0, "打开 A 后地址栏写入 doc（" + hA + "）");
    /* 同页改 hash 到 B：计时 */
    const t0 = Date.now();
    await h.evaluate(`window.location.hash = ${JSON.stringify("#/requirements?doc=" + ids.b + "&view=read")}`);
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(tB)}`, "同页切换 B 出正文", 8000);
    const dt = Date.now() - t0;
    R.switchMs = dt;
    assert(dt < 2000, "同页 hash 切到 B 正文 " + dt + "ms（<2000ms）");
    await h.waitFor(`window.location.hash.indexOf("doc=${ids.b}") >= 0`, "地址栏停在 B", 5000);
    await h.shot("ia1-1440-doc-b.png");
    /* 刷新：同一篇 */
    await h.call("Page.reload");
    await h.waitFor(`document.body.dataset.view === "requirements"`, "刷新后回到文档视图", 25000);
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(tB)}`, "刷新后仍打开 B", 25000);
    assert(true, "刷新后仍打开 B（深链生效）");
    /* 后退 → A，前进 → B */
    await h.evaluate(`history.back()`);
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(tA)}`, "后退回到 A", 25000);
    assert(true, "后退打开上一次的 A");
    await h.evaluate(`history.forward()`);
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(tB)}`, "前进回到 B", 25000);
    assert(true, "前进回到 B");

    console.log("\n[DOC-3/1440] 切目录模式清 doc；不存在文档给错误态");
    await h.evaluate(`document.querySelector('#reqDocListPage [data-rdmode="tree"]').click()`);
    await h.waitFor(`document.body.dataset.view === "requirements" && window.location.hash === "#/requirements"`, "切 tree 后移除 doc", 8000);
    assert((await hash(h)) === "#/requirements", "切到目录模式后地址栏移除 doc");
    /* 重新打开 A，走不存在文档 */
    await h.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(ids.a)}, -1))`);
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(tA)}`, "重新打开 A", 20000);
    await h.evaluate(`window.location.hash = "#/requirements?doc=99999999&view=read"`);
    await h.waitFor(`/文档不存在/.test((document.querySelector("#reqDocReader .rrd-empty-title")||{}).textContent||"")`, "不存在文档错误态", 15000);
    const miss = await h.evaluate(`(() => ({ title:(document.querySelector("#reqDocReader .rrd-empty-title")||{}).innerText||"",
      btn:!!document.querySelector("[data-rrd-back-list]") }))()`);
    R.missing = miss;
    await h.shot("ia1-1440-missing.png");
    assert(/文档不存在/.test(miss.title), "不存在文档显示「文档不存在或无权查看」");
    assert(miss.btn, "错误态带「返回文档列表」");
    await h.evaluate(`document.querySelector("[data-rrd-back-list]").click()`);
    await h.waitFor(`window.location.hash === "#/requirements"`, "返回列表清 doc", 8000);
    assert(true, "返回列表后地址栏干净");

    console.log("\n[MSG-1] 桌面/390/360 消息页头");
    await layout(h, 1440, 900);
    await h.evaluate(`import("./js/core/router.js").then(m => m.showView("messages"))`);
    await h.waitFor(`document.body.dataset.view === "messages" && !!document.querySelector("#messagesBody .msg-page-head")`, "消息视图", 20000);
    await sleep(900);
    const desktopHead = await h.evaluate(`(() => { const b=document.querySelector("#messagesBody .msg-page-head"); return getComputedStyle(b).display; })()`);
    assert(desktopHead === "none", "桌面正文重复页头已隐藏（桌面状态只在页头一处）");
    await h.shot("msg1-1440.png");
    for (const w of [390, 360]) {
      await layout(h, w, 844);
      await h.evaluate(`import("./js/core/router.js").then(m => m.showView("messages"))`);
      await h.waitFor(`document.body.dataset.view === "messages"`, "消息视图 " + w, 15000);
      await sleep(700);
      const m1 = await h.evaluate(`(() => {
        const head=document.querySelector("#messagesBody .msg-page-head");
        if(!head) return {err:"no-head"};
        const r=head.getBoundingClientRect();
        const sub=head.querySelector(".msg-sub-text");
        const badge=head.querySelector(".msg-unread");
        let synthetic=null;
        if(!badge && sub){
          const s=document.createElement("span"); s.className="msg-unread"; s.innerHTML="<i></i>未读 128";
          sub.parentNode.insertBefore(s, sub); synthetic=document.createElement("b"); synthetic.style.display="none";
          const br=s.getBoundingClientRect(), sr=getComputedStyle(s);
          synthetic.remove();
          synthetic={ w:Math.round(br.width), h:Math.round(br.height), ws:sr.whiteSpace, lines:br.height>26 };
          s.remove();
        }
        const sr=sub?getComputedStyle(sub):null;
        const btns=[...head.querySelectorAll(".manager-actions .btn")].map(b=>{const x=b.getBoundingClientRect();return {w:Math.round(x.width),h:Math.round(x.height),right:Math.round(x.right),label:(b.innerText||b.getAttribute("aria-label")||"").trim().slice(0,10)};});
        return { headH:Math.round(r.height), scrollW:document.documentElement.scrollWidth, innerW:innerWidth,
          subH:sub?Math.round(sub.getBoundingClientRect().height):0, subWS:sr?sr.whiteSpace:"", subOverflow:sr?sr.textOverflow:"",
          subTitle:sub?sub.getAttribute("title"):"", subText:sub?sub.textContent.trim():"" ,
          badge:badge?{w:Math.round(badge.getBoundingClientRect().width),h:Math.round(badge.getBoundingClientRect().height),ws:getComputedStyle(badge).whiteSpace}:null,
          synthetic, btns };
      })()`);
      R["msg" + w] = { ...m1, headH: m1.headH, actions: (m1.btns || []).length };
      assert(m1.headH <= 88, w + " 消息页头高度 " + m1.headH + "px（≤88）");
      assert(m1.scrollW <= m1.innerW + 1, w + " 无横向溢出（" + m1.scrollW + "/" + m1.innerW + "）");
      /* MSG-2 之后：有未读时副标题只留 pill，不再另起一行说明；没有未读/出错时才用 .msg-sub-text */
      if (m1.subH > 0) {
        assert(m1.subH <= 22, w + " 副标题单行（高 " + m1.subH + "px）");
        assert(m1.subWS === "nowrap" && m1.subOverflow === "ellipsis", w + " 副标题 nowrap + ellipsis");
      }
      if (m1.badge) assert(m1.badge.ws === "nowrap" && m1.badge.h <= 24, w + " 未读徽标单行（h=" + m1.badge.h + "）");
      else if (m1.synthetic) assert(m1.synthetic.ws === "nowrap" && !m1.synthetic.lines, w + " 未读徽标单行（合成元素校验 h=" + m1.synthetic.h + "）");
      assert(m1.subH > 0 || !!m1.badge, w + " 页头有状态（副标题或未读徽标）");
      assert(m1.btns.length >= 1 && m1.btns.every(b => b.w <= 40 && b.h <= 44 && b.right <= m1.innerW + 1), w + " 动作收成图标且不出界（" + m1.btns.map(b => b.w + "x" + b.h).join(",") + "）");
      await h.shot("msg1-" + w + ".png");
    }

    console.log("\n[DOC-2/390] 空文档：点「开始写正文」标题仍可见");
    await h.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(ids.empty)}, -1))`);
    await h.waitFor(`document.getElementById("reqDocReader").classList.contains("is-empty-doc")`, "390 空文档", 20000);
    await sleep(500);
    await h.shot("doc2-390-empty-reader.png");
    await h.evaluate(`document.querySelector("[data-rrd-empty-edit]").click()`);
    await h.waitFor(`!!document.querySelector(".rrd-inline-title")`, "390 进入编辑", 20000);
    await h.waitFor(`(() => { const c=document.querySelector("#reqDocReaderBody canvas"); return !!c && c.getBoundingClientRect().height > 40; })()`, "390 画布", 25000);
    await sleep(500);
    const mvis = await h.evaluate(`(() => { const t=document.querySelector(".rrd-inline-title"); const r=t.getBoundingClientRect();
      return { top:Math.round(r.top), h:Math.round(r.height), visible:r.top>=0 && r.bottom<=innerHeight && r.height>10 }; })()`);
    R.mobileEdit = mvis;
    await h.shot("doc2-390-empty-editing.png");
    assert(mvis.visible, "390 空文档进入编辑后标题可见（top=" + mvis.top + "）");
    await h.evaluate(`document.querySelector('[data-rrd-inline="discard"]').click()`);
    await h.waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "390 放弃确认", 5000);
    await h.evaluate(`document.getElementById("dlgConfirmOk").click()`);
    await h.waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "390 退出编辑", 20000);
  } catch (e) {
    failed++;
    console.log("  ERROR " + e.message);
  } finally {
    R.consoleErrors = h.errors.slice(0, 8);
    R.badResponses = h.bad.filter(x => !/^409 /.test(x)).slice(0, 8);
    const cleanup = {};
    for (const k of ["a", "b", "empty"]) {
      if (!ids[k]) continue;
      cleanup[k] = await api(h, `try{await API.del("/api/req-docs/"+${JSON.stringify(ids[k])});return {ok:true}}catch(e){return {err:e.message}}`).catch(e => ({ err: e.message }));
    }
    R.cleanup = cleanup;
    console.log("\nRESULT =>", JSON.stringify(R, null, 1));
    console.log(failed ? ("FAILED " + failed) : "ALL PASS");
    h.close();
  }
  process.exit(failed ? 1 : 0);
})();
