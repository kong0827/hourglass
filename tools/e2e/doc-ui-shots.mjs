/* 文档编辑器界面截图（用于与飞书/企微文档做视觉核对）
   产出：
     01-editor-overview.png  编辑态整页：页面内标题、单行工具栏、连续纸面、右侧大纲
     02-toolbar.png          工具栏近景
     03-selection-bubble.png 选区浮条（评论 / 复制链接 / 引用转发）
     04-comments-panel.png   编辑页评论面板（含引用）
     05-reader.png           阅读页（含评论高亮）
     06-slash-menu.png       空段落「/」快捷插入菜单
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "Smwe91xlnhw7730pj";
const LOGIN_USER = process.env.E2E_USER || "admin";
const T_PREFIX = "E2E界面截图";
const OUT = path.resolve(process.cwd(), "tools/e2e/shots/doc-wysiwyg-ui");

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
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id; const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9460);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-ui-shots-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
fs.writeFileSync(path.join(tmp, "Default", "Preferences"), JSON.stringify({
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  credentials_enable_service: false, credentials_enable_autosignin: false
}));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,960", "--force-device-scale-factor=1",
  "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let call, evaluate, waitFor;
const cleanupDocs = () => {
  const ids = (spawnSync(MYSQL[0], MYSQL.slice(1).concat(
    `SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`),
    { encoding: "utf8" }).stdout || "").trim().split("\n").filter(Boolean);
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

try{
  if(!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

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
  for(const d of ["Page", "Runtime", "Log"]) await cdp.send(`${d}.enable`, {}, sessionId);
  /* headless 的 window-size 含窗口装饰，实际视口更矮；固定视口保证 960 高截图与弹层完整 */
  await cdp.send("Emulation.setDeviceMetricsOverride",
    { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false }, sessionId);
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
  const selectWs = async () => {
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs === WS) return;
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
    await call("Page.navigate", { url: BASE + "/" });
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间后初始化", 20000);
  };
  const login = async (user, pw) => {
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pw)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成 " + user, 12000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    await selectWs();
  };
  const openEditor = async id => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocAndJump(${JSON.stringify(id)}))`);
    await waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.getElementById("reqDocTitle")
      && document.getElementById("reqDocTitle").value !== ""`, "编辑页与标题框就绪", 25000);
    await waitFor(`!!document.querySelector("#reqDocUniverBody canvas")`, "Univer 画布已挂载", 30000);
    await sleep(1200);
  };
  const closeEditor = async () => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.tryCloseReqDocEditor()); true`);
    await sleep(400);
    await evaluate(`(() => {
      const discard = document.getElementById("dlgReqDocCloseDiscard");
      if(discard && !discard.hidden && discard.style.display !== "none"){ discard.click(); return "discard"; }
      const leave = document.getElementById("dlgReqDocCloseCancel");
      if(leave && leave.textContent === "留在草稿"){ leave.click(); return "leave"; }
      return "none";
    })()`);
    await waitFor(`document.getElementById("reqDocEditPage").hidden`, "编辑页已关闭", 10000);
  };
  const shot = async (file, sel) => {
    /* 保存提示、轻提示会压住界面，截图前统一清掉（不触发业务回调） */
    await evaluate(`(() => { document.querySelectorAll("#toastWrap .toast").forEach(e => e.remove()); return true; })()`);
    const params = { format: "png", captureBeyondViewport: false };
    if(sel){
      const rect = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
        if(!el) return null; const r = el.getBoundingClientRect();
        return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()`);
      if(rect && rect.width > 0 && rect.height > 0) params.clip = Object.assign(rect, { scale: 1 });
    }
    const data = await call("Page.captureScreenshot", params);
    fs.writeFileSync(path.join(OUT, file), Buffer.from(data.data, "base64"));
    console.log("SHOT " + file + (params.clip ? " (" + params.clip.width + "x" + params.clip.height + ")" : ""));
  };
  const clickCanvas = async (dx = 140, dy = 160) => {
    const r = await evaluate(`(() => { const c = document.querySelector("#reqDocUniverBody canvas");
      const b = c.getBoundingClientRect(); return { x: b.left + ${dx}, y: b.top + ${dy} }; })()`);
    for(const type of ["mousePressed", "mouseReleased"]){
      await call("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
    }
    await sleep(350);
  };
  const key = async (ch, code, vk, modifiers = 0) => {
    await call("Input.dispatchKeyEvent", { type: "keyDown", modifiers, key: ch, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await call("Input.dispatchKeyEvent", { type: "keyUp", modifiers, key: ch, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };

  cleanupDocs();
  await login(LOGIN_USER, PASS);

  /* 带配图与评论的富内容样本（Markdown 写入，打开时按统一文档升级） */
  const doc = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const saved = await API.post("/api/req-docs", { title: "${T_PREFIX}-编辑体验", content: "占位",
      format: "markdown", docType: "other", status: "draft", visibility: "team" });

    const canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = 300;
    const ctx = canvas.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, 640, 300);
    g.addColorStop(0, "#EEF4FF"); g.addColorStop(1, "#DCE7FF");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 640, 300);
    ctx.fillStyle = "#2563EB"; ctx.font = "600 34px -apple-system, PingFang SC, sans-serif";
    ctx.fillText("沙漏 · 文档编辑体验", 48, 132);
    ctx.fillStyle = "#667085"; ctx.font = "18px -apple-system, PingFang SC, sans-serif";
    ctx.fillText("统一文档形态 · 所见即所得", 48, 182);
    ctx.strokeStyle = "#B9CDFB"; ctx.lineWidth = 2; ctx.strokeRect(20, 20, 600, 260);
    const blob = await new Promise(r => canvas.toBlob(r, "image/png"));
    const fd = new FormData();
    fd.append("file", new File([blob], "doc-ui.png", { type: "image/png" }));
    const csrf = (document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]*)/) || [])[1] || "";
    const res = await fetch("/hourglass/api/req-docs/" + encodeURIComponent(saved.id) + "/content-images",
      { method: "POST", credentials: "same-origin", headers: { "X-XSRF-TOKEN": decodeURIComponent(csrf) }, body: fd });
    const json = await res.json();
    const img = json && json.data && json.data.url;
    const fence = String.fromCharCode(96, 96, 96);
    const md = [
      "# 沙漏 · 文档编辑体验", "",
      "过去文档区分 Markdown 与富文本，编辑与阅读样式割裂。**现在统一为一种文档形态**，历史数据打开时自动升级，首次保存原文进入历史版本。", "",
      "- 标题、列表、表格直接编辑",
      "- 支持评论、引用与划线",
      "- 粘贴 Markdown / 富文本均保留格式", "",
      "## 背景", "",
      "需求文档承担方案沉淀与协作评审，正文要能直接改，而不是先选「源码 / 富文本」。", "",
      "## 方案", "",
      "| 能力 | 飞书 / 企微 | 沙漏现状 |",
      "| --- | --- | --- |",
      "| 连续纸面 | 支持 | 支持 |",
      "| 页面内标题 | 支持 | 支持 |",
      "| 选区浮条 | 支持 | 支持 |", "",
      "> 文档不应该让用户关心「格式」，只管写。", "",
      "### 示例代码", "",
      fence + "js",
      "const doc = await openDocView({ container, snapshot });",
      "doc.getText();",
      fence, "",
      "### 验收标准", "",
      "1. 打开旧 Markdown 不报错，样式接近原渲染",
      "2. 保存后格式统一为文档快照",
      "3. 导入 / 粘贴不丢标题、列表、表格、图片", "",
      "![界面截图](" + img + ")"
    ].join("\\n");
    await API.put("/api/req-docs/" + encodeURIComponent(saved.id), {
      reqId: null, title: saved.title, content: md, status: "draft", format: "markdown",
      docType: "other", parentId: null, categoryId: "", updatedAt: saved.updatedAt || null
    });
    await API.post("/api/req-docs/" + encodeURIComponent(saved.id) + "/comments",
      { content: "这里的「统一为一种文档形态」建议补一句历史数据兼容说明。", quoteText: "现在统一为一种文档形态" });
    return saved;
  })()`);
  if(!doc || !doc.id) throw new Error("创建样本文档失败");

  await openEditor(doc.id);
  /* 保存一次：升级为统一文档快照，隐藏升级提示，截图是最终形态 */
  await evaluate(`document.getElementById("reqDocSave").click(); true`);
  await waitFor(`(() => { const el = document.getElementById("reqDocSaved");
      return !!el && el.textContent.indexOf("未保存") === -1 && !el.classList.contains("is-saving"); })()`, "保存完成", 20000);
  await sleep(1200);

  await shot("01-editor-overview.png");
  await shot("02-toolbar.png", '#reqDocUniverBody [data-u-comp="ribbon-toolbar"]');

  /* 选区浮条：Univer 第一次 ⌘A 选当前块，第二次扩到全文 */
  await clickCanvas();
  for(let n = 0; n < 2; n++){
    await key("a", "KeyA", 65, process.platform === "darwin" ? 4 : 2);
    await sleep(220);
  }
  await evaluate(`(() => { const c = document.querySelector("#reqDocUniverBody canvas");
    const b = c.getBoundingClientRect();
    c.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: b.left + b.width / 2,
      clientY: b.top + b.height / 2, button: 0 })); return true; })()`);
  await waitFor(`(() => { const el = document.getElementById("rdeSelbar"); return !!el && !el.hidden; })()`, "选区浮条出现", 6000);
  await shot("03-selection-bubble.png");

  /* 评论面板：先取消选区（否则协作浮条会压住评论内容），再滚到编辑页评论区 */
  await clickCanvas();
  await sleep(300);
  await evaluate(`document.getElementById("reqDocCommentsPanel").scrollIntoView({ block: "center" }); true`);
  await sleep(700);
  await shot("04-comments-panel.png");

  await closeEditor();

  /* 阅读页：评论引用的正文高亮 */
  await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocComments(${JSON.stringify(doc.id)}))`);
  await waitFor(`!!document.querySelector("#reqDocReaderBody")`, "阅读页渲染", 20000);
  await sleep(1000);
  await shot("05-reader.png");

  /* 空文档 + 「/」快捷插入：先回应用根页，避免停留在阅读页导致编辑器入口不可用 */
  await call("Page.navigate", { url: BASE + "/" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`,
    "回到应用根页", 20000);
  await sleep(600);

  const blank = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    return await API.post("/api/req-docs", { title: "${T_PREFIX}-快捷插入", content: "", format: "univer",
      docType: "other", status: "draft", visibility: "team" });
  })()`);
  await openEditor(blank.id);
  await sleep(1200);
  /* 点得稍高一些，菜单下方留出空间，避免底部条目被视口裁掉 */
  await clickCanvas(140, 120);
  /* 快捷插入由 keydown 捕获触发，insertText 不会分发键盘事件 */
  await key("/", "Slash", 191);
  await waitFor(`(() => { const el = document.querySelector(".rde-slash"); return !!el && !el.hidden; })()`, "斜杠菜单出现", 6000);
  await sleep(400);
  await shot("06-slash-menu.png");
  await key("Escape", "Escape", 27);
  await closeEditor();

  const errs = cdp.errors.filter(e => !/favicon|ResizeObserver/.test(e));
  if(errs.length) console.log("页面错误：" + errs.slice(0, 3).join(" | "));
  console.log("DONE");
}catch(e){
  console.log("截图失败：" + e.message);
  process.exitCode = 1;
}finally{
  try{ proc.kill(); }catch(e){}
  try{ cleanupDocs(); }catch(e){}
  try{ console.log("OUT " + OUT); }catch(e){}
}
