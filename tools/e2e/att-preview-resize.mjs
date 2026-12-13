/* 附件图片预览弹框尺寸 UI 回归：默认铺满可用区域、右下角拖拽调整、双击恢复自适应、尺寸本机记忆、正文范围模式。
   用法：node tools/e2e/att-preview-resize.mjs
   前置：8081 预览 + 8080 后端在线（已登录账号 admin/admin123）。
   直接调用 core/att-preview.js 的 openAttPreview，不依赖业务数据；截图输出到 /tmp/att-preview-resize/。 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const OUT = "/tmp/att-preview-resize";
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){ let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } }
  send(method, params = {}, sessionId){ const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome"
  ].filter(Boolean);
  for(const bin of candidates) if(fs.existsSync(bin)) return bin;
  throw new Error("找不到 Chrome");
}

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
const near = (a, b, tol = 12) => Math.abs(a - b) <= tol;

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9381);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "att-preview-resize-"));
const proc = spawn(chrome, ["--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"], { stdio: "ignore" });

let cdp, call, evaluate, waitFor, shot, mouse;

try{
  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  /* 预览环境的 SW 是缓存优先、CACHE_NAME 未随源码变：测试必须直连磁盘上的最新前端 */
  await cdp.send("Page.setBypassServiceWorker", { bypass: true }, sessionId).catch(() => {});
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId).catch(() => {});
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
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  shot = async name => {
    const res = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const file = path.join(OUT, name + ".png");
    fs.writeFileSync(file, Buffer.from(res.data, "base64"));
    console.log("  SHOT " + file);
  };
  mouse = async (type, x, y, extra) => call("Input.dispatchMouseEvent",
    Object.assign({ type: type, x: x, y: y, button: "left", clickCount: 1 }, extra || {}));

  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor("document.readyState === 'complete'", "登录页");
  const login = await evaluate(`(async () => {
    await fetch("api/health", { credentials: "same-origin" });
    const m = document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]+)/);
    const body = "username=" + encodeURIComponent(${JSON.stringify(USER)}) + "&password=" + encodeURIComponent(${JSON.stringify(PASS)});
    const headers = { "Content-Type": "application/x-www-form-urlencoded", "X-XSRF-TOKEN": m ? decodeURIComponent(m[1]) : "" };
    const r = await fetch("api/auth/login", { method: "POST", credentials: "same-origin", headers, body });
    return r.status;
  })()`);
  assert(login === 200, "登录成功：" + login);

  await call("Page.navigate", { url: BASE + "/" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "应用初始化", 30000);

  /* 准备一张 1600×900 的大图：接口不需要后端附件，直接 dataURL */
  const bigSrc = await evaluate(`(() => {
    const c = document.createElement("canvas"); c.width = 1600; c.height = 900;
    const g = c.getContext("2d");
    g.fillStyle = "#0f1b2d"; g.fillRect(0, 0, 1600, 900);
    g.fillStyle = "#e8f0ff"; g.font = "bold 72px sans-serif";
    g.fillText("E2E 1600x900", 120, 220);
    g.strokeStyle = "#3b82f6"; g.lineWidth = 8; g.strokeRect(80, 80, 1440, 740);
    return c.toDataURL("image/png");
  })()`);
  assert(/^data:image\/png/.test(bigSrc), "生成 1600×900 测试图");

  const openFull = async () => evaluate(`(async () => {
    const m = await import("./js/core/att-preview.js");
    m.closeAttPreview();
    m.openAttPreview({ src: ${JSON.stringify(bigSrc)}, filename: "e2e-big.png", kind: "image" });
    return true;
  })()`);
  const openScoped = async () => evaluate(`(async () => {
    let box = document.getElementById("e2eScopeBox");
    if(!box){
      box = document.createElement("div"); box.id = "e2eScopeBox";
      box.style.cssText = "position:fixed;left:100px;top:100px;width:900px;height:600px;z-index:1;";
      document.body.appendChild(box);
    }
    const m = await import("./js/core/att-preview.js");
    m.closeAttPreview();
    m.openAttPreview({ src: ${JSON.stringify(bigSrc)}, filename: "e2e-big.png", kind: "image", scope: box });
    return true;
  })()`);
  const waitImg = () => waitFor(`(() => {
    const m = document.querySelector(".att-modal");
    if(!m || m.hidden) return false;
    const img = m.querySelector(".att-img-stage img");
    return !!(img && img.complete && img.naturalWidth > 0 && !m.classList.contains("is-loading"));
  })()`, "图片渲染完成", 15000).then(() => sleep(360)); /* 等卡片入场动画结束再量尺寸 */
  const geo = () => evaluate(`(() => {
    const m = document.querySelector(".att-modal");
    const card = m.querySelector(".att-modal-card");
    const modal = m.getBoundingClientRect(), c = card.getBoundingClientRect();
    const img = m.querySelector(".att-img-stage img");
    const ir = img ? img.getBoundingClientRect() : null;
    const grip = m.querySelector(".att-resize-grip");
    const gr = grip ? grip.getBoundingClientRect() : null;
    const st = getComputedStyle(grip || m);
    return { scoped: m.classList.contains("is-scoped"),
      modal: { l: Math.round(modal.left), t: Math.round(modal.top), w: Math.round(modal.width), h: Math.round(modal.height) },
      card: { w: Math.round(c.width), h: Math.round(c.height) },
      img: ir ? { w: Math.round(ir.width), h: Math.round(ir.height) } : null,
      grip: gr ? { x: Math.round(gr.left + gr.width / 2), y: Math.round(gr.top + gr.height / 2),
        w: Math.round(gr.width), h: Math.round(gr.height), display: st.display } : null,
      toolsHidden: (m.querySelector(".ap-tools") || {}).hidden,
      stored: window.localStorage.getItem("hg.attImgSize.v1") || "" };
  })()`);
  const close = async () => {
    await evaluate(`(async () => { (await import("./js/core/att-preview.js")).closeAttPreview(); return true; })()`);
    await waitFor(`(() => { const m = document.querySelector(".att-modal"); return !m || m.hidden; })()`, "弹框关闭");
  };
  const dragGrip = async (dx, dy) => {
    const g = await geo();
    if(!g.grip) throw new Error("没有拖拽把手");
    await mouse("mousePressed", g.grip.x, g.grip.y, { buttons: 1 });
    await mouse("mouseMoved", g.grip.x + dx, g.grip.y + dy, { buttons: 1 });
    await sleep(80);
    await mouse("mouseReleased", g.grip.x + dx, g.grip.y + dy, { buttons: 0 });
    await sleep(160);
  };

  await evaluate(`(() => { window.localStorage.removeItem("hg.attImgSize.v1"); return true; })()`);

  /* ---------------- A 全屏弹框：默认铺满可用区 ---------------- */
  console.log("[A] 全屏图片弹框默认尺寸");
  await openFull();
  await waitImg();
  const a = await geo();
  console.log("  INFO " + JSON.stringify(a));
  assert(!a.scoped, "全屏图片弹框不是正文范围模式");
  assert(a.grip && a.grip.display !== "none", "右下角拖拽把手可见");
  assert(a.card.w >= 1200, "卡片默认宽度足够大（≥1200）：" + a.card.w);
  assert(a.card.h >= 700, "卡片默认高度足够大（≥700）：" + a.card.h);
  assert(a.card.w <= a.modal.w && a.card.h <= a.modal.h, "卡片不超过弹框可用区");
  assert(a.img && a.img.w >= 1200 && a.img.h >= 600, "图片按可用区放大展示：" + JSON.stringify(a.img));
  assert(a.toolsHidden === false, "图片工具条可见");
  await shot("01-full-default");

  /* ---------------- B 拖拽把手缩小 / 放大 ---------------- */
  console.log("[B] 拖拽右下角缩小 / 放大");
  await dragGrip(-260, -140);
  const b1 = await geo();
  console.log("  INFO " + JSON.stringify({ card: b1.card, stored: b1.stored }));
  assert(near(b1.card.w, a.card.w - 260) && near(b1.card.h, a.card.h - 140), "拖拽后卡片按位移缩小：" + JSON.stringify(b1.card));
  assert(/"w":\d+/.test(b1.stored), "缩小后写入本机记忆：" + b1.stored);
  assert(b1.img && b1.img.w <= b1.card.w - 20, "图片跟着卡片变小");
  await shot("02-drag-smaller");
  await dragGrip(80, 60);
  const b2 = await geo();
  assert(near(b2.card.w, b1.card.w + 80) && near(b2.card.h, b1.card.h + 60), "再拖拽可放大：" + JSON.stringify(b2.card));
  const savedSize = b2.card;

  /* ---------------- C 双击把手恢复自适应 ---------------- */
  console.log("[C] 双击把手恢复自适应");
  await evaluate(`(() => { document.querySelector(".att-modal .att-resize-grip")
    .dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); return true; })()`);
  await sleep(200);
  const c = await geo();
  assert(near(c.card.w, a.card.w, 4) && near(c.card.h, a.card.h, 4), "双击后回到默认适配尺寸：" + JSON.stringify(c.card));
  assert(!c.stored, "双击恢复自适应后清除了本机记忆");

  /* ---------------- D 关闭重开沿用记忆尺寸 ---------------- */
  console.log("[D] 尺寸本机记忆");
  await dragGrip(-120, -80);
  const d0 = await geo();
  await close();
  await openFull();
  await waitImg();
  const d = await geo();
  console.log("  INFO " + JSON.stringify({ saved: d0.card, reopened: d.card }));
  assert(near(d.card.w, d0.card.w, 4) && near(d.card.h, d0.card.h, 4), "重开后沿用上次拖拽尺寸");
  await shot("03-reopen-memory");

  /* ---------------- E 正文范围模式 ---------------- */
  console.log("[E] 正文范围（scoped）图片弹框");
  await evaluate(`(() => { window.localStorage.removeItem("hg.attImgSize.v1"); return true; })()`);
  await close();
  await openScoped();
  await waitImg();
  const e = await geo();
  console.log("  INFO " + JSON.stringify(e));
  assert(e.scoped, "正文图片弹框处于正文范围模式");
  assert(e.modal.l >= 100 - 2 && e.modal.t >= 100 - 2 &&
    e.modal.l + e.modal.w <= 1000 + 2 && e.modal.t + e.modal.h <= 700 + 2,
    "遮罩与弹框落在正文区域内：" + JSON.stringify(e.modal));
  assert(e.card.w >= 700 && e.card.h >= 450, "正文弹框默认把可用区用满：" + JSON.stringify(e.card));
  await shot("04-scoped-default");

  /* ---------------- F 缩放 / 旋转 / 复位仍可用 ---------------- */
  console.log("[F] 缩放 / 旋转 / 复位");
  /* 双击图片：适配尺寸与「实际像素」之间切换（图片是 contain 显示，换算不能拿舞台宽度当图片宽度） */
  const center = await evaluate(`(() => { const r = document.querySelector(".att-modal .att-img-stage").getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  for(const cc of [1, 2]){
    await mouse("mousePressed", center.x, center.y, { buttons: 1, clickCount: cc });
    await mouse("mouseReleased", center.x, center.y, { buttons: 0, clickCount: cc });
    await sleep(60);
  }
  await sleep(260);
  const toggle1 = await evaluate(`(() => { const m = document.querySelector(".att-modal");
    const img = m.querySelector(".att-img-stage img");
    return { label: (m.querySelector(".ap-zoom") || {}).textContent || "", t: img.style.transform }; })()`);
  console.log("  INFO 双击图片：" + JSON.stringify(toggle1));
  assert(/scale\((?!1\))/.test(toggle1.t) && !/100%/.test(toggle1.label), "双击图片切到实际像素倍率：" + toggle1.label);
  for(const cc of [1, 2]){
    await mouse("mousePressed", center.x, center.y, { buttons: 1, clickCount: cc });
    await mouse("mouseReleased", center.x, center.y, { buttons: 0, clickCount: cc });
    await sleep(60);
  }
  await sleep(260);
  const toggle2 = await evaluate(`(() => { const m = document.querySelector(".att-modal");
    const img = m.querySelector(".att-img-stage img");
    return { label: (m.querySelector(".ap-zoom") || {}).textContent || "", t: img.style.transform }; })()`);
  assert(/100%/.test(toggle2.label) && /scale\(1\)/.test(toggle2.t), "再次双击回到适配 100%：" + JSON.stringify(toggle2));
  await evaluate(`(() => { document.querySelector(".att-modal .ap-zoom-in").click(); return true; })()`);
  await sleep(220);
  const f1 = await evaluate(`(() => { const m = document.querySelector(".att-modal");
    const img = m.querySelector(".att-img-stage img");
    return { label: (m.querySelector(".ap-zoom") || {}).textContent || "", t: img.style.transform }; })()`);
  assert(/125%/.test(f1.label) && /scale\(1.25\)/.test(f1.t), "放大后 125%：" + JSON.stringify(f1));
  await evaluate(`(() => { document.querySelector(".att-modal .ap-reset").click(); return true; })()`);
  await sleep(220);
  const f2 = await evaluate(`(() => { const m = document.querySelector(".att-modal");
    const img = m.querySelector(".att-img-stage img");
    return { label: (m.querySelector(".ap-zoom") || {}).textContent || "", t: img.style.transform }; })()`);
  assert(/100%/.test(f2.label) && /scale\(1\)/.test(f2.t), "复位回 100%：" + JSON.stringify(f2));
  await close();
  const after = await evaluate(`(() => ({
    bodyOverflow: document.body.style.overflow,
    modalHidden: (() => { const m = document.querySelector(".att-modal"); return !m || m.hidden; })()
  }))()`);
  assert(after.modalHidden && !after.bodyOverflow, "关闭后弹框隐藏、页面滚动恢复");

  console.log(failed ? "\n" + failed + " 项失败" : "\n全部通过");
}catch(e){
  failed++;
  console.error("  ERROR " + e.message);
}finally{
  try{ proc.kill("SIGKILL"); }catch(e){ /* noop */ }
  process.exit(failed ? 1 : 0);
}
