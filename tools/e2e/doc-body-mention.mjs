/* Markdown 正文 @ 提及端到端验证：
 * A 正文输入 @ / 全角 ＠ 弹候选、过滤、排除自己；方向键 + Enter 选择；Esc 关闭且不立刻重弹；
 * B 代码块 / 行内代码里输入 @ 不弹候选；
 * C 保存后 Markdown 落库为纯文本「@显示名 」；已发布文档给被提及人各发 1 条通知，操作者不通知；
 *   再次保存（未新增提及）不重复通知；
 * D 重新打开正文 @ 文本回显；
 * E 草稿里 @ 人不通知；发布时补投 1 条；重复发布按「收件人 + 文档」去重。
 * 数据：E2Ews01 + e2eowner，临时成员 Ue2emention01 / Ue2emention02 与文档 E2EdocMention1 / E2EdocMentionDraft，
 * 开始与结束按固定 ID 清理。
 * 运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const OWNER_ID = "Ue2eowner01";
const U1 = "Ue2emention01";
const U2 = "Ue2emention02";
const DOC = "E2EdocMention1";
const DRAFT = "E2EdocMentionDraft";
const TITLE = "E2E正文提及";
const DRAFT_TITLE = "E2E正文提及草稿";
const EDITOR = "#reqDocReaderBody .rrd-vditor .vditor-reset";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
const sqlStr = s => String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "''");
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); },
                            reject: e => { clearTimeout(timer); reject(e); } });
    });
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || (9850 + Math.floor(Math.random() * 100)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-body-mention-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor, cdp;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-doc-body-mention-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

const DOC_MD = [
  `# ${TITLE}`,
  "",
  "第一段：请在这里提及",
  "",
  "第二段：补充说明",
  "",
  "内联示例：`行内 @E2E被提及 不应触发`",
  "",
  "```js",
  'const note = "@E2E被提及";',
  "```",
  "",
  "末尾段落：结束"
].join("\n");
const DRAFT_MD = [
  `# ${DRAFT_TITLE}`,
  "",
  "草稿段落：开始写",
  "",
  "第二段：待补充"
].join("\n");

function wipeFixtures(){
  sql(`DELETE FROM app_notification WHERE user_id IN ('${U1}','${U2}') OR ref_id IN ('${DOC}','${DRAFT}')`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${DOC}','${DRAFT}')`);
  sql(`DELETE FROM mention_record_recipient WHERE recipient_id IN ('${U1}','${U2}','${OWNER_ID}')
    OR mention_id IN (SELECT id FROM mention_record WHERE ref_id IN ('${DOC}','${DRAFT}') OR actor_id IN ('${OWNER_ID}','${U1}','${U2}'))`);
  sql(`DELETE FROM mention_record WHERE ref_id IN ('${DOC}','${DRAFT}') OR actor_id IN ('${OWNER_ID}','${U1}','${U2}')`);
  sql(`DELETE FROM requirement_doc_history WHERE doc_id IN ('${DOC}','${DRAFT}')`);
  sql(`DELETE FROM doc_section WHERE doc_id IN ('${DOC}','${DRAFT}')`);
  sql(`DELETE FROM requirement_doc WHERE id IN ('${DOC}','${DRAFT}')`);
  sql(`DELETE FROM workspace_member WHERE workspace_id='${WS}' AND user_id IN ('${U1}','${U2}')`);
  sql(`DELETE FROM app_user WHERE id IN ('${U1}','${U2}')`);
}
function seedFixtures(){
  sql(`INSERT INTO app_user (id, username, password_hash, display_name, email, role, disabled, session_version)
       SELECT '${U1}','e2emention',password_hash,'E2E被提及','e2emention01@e2e.local','user',0,1 FROM app_user WHERE id='${OWNER_ID}'`);
  sql(`INSERT INTO app_user (id, username, password_hash, display_name, email, role, disabled, session_version)
       SELECT '${U2}','e2eobserver',password_hash,'E2E同事甲','e2emention02@e2e.local','user',0,1 FROM app_user WHERE id='${OWNER_ID}'`);
  sql(`INSERT INTO workspace_member (workspace_id,user_id,role,project_access_mode,company_name,job_title,department)
       VALUES ('${WS}','${U1}','member','all','沙漏验证公司','测试工程师','质量部'),
              ('${WS}','${U2}','member','all','沙漏验证公司','产品经理','产品部')`);
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, category_id, parent_id, title, doc_type, content, format,
         content_brief, status, published_at, visibility, owner, owner_user_id)
       VALUES ('${DOC}', '${WS}', NULL, NULL, NULL, '${TITLE}', 'technical', '${sqlStr(DOC_MD)}', 'markdown',
         '${TITLE}', 'active', NOW(), 'team', 'e2eowner', '${OWNER_ID}'),
              ('${DRAFT}', '${WS}', NULL, NULL, NULL, '${DRAFT_TITLE}', 'technical', '${sqlStr(DRAFT_MD)}', 'markdown',
         '${DRAFT_TITLE}', 'draft', NULL, 'team', 'e2eowner', '${OWNER_ID}')`);
}

try{
  wipeFixtures();
  seedFixtures();

  let version = null;
  for(let i = 0; i < 60 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(e){ await sleep(250); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
  try{ await cdp.send("Page.bringToFront", {}, sessionId); }catch(e){}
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
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const clickAt = async (x, y) => {
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  };
  const typeText = async text => { await call("Input.insertText", { text }); };
  const KEY = { Escape: 27, Enter: 13, Backspace: 8, Tab: 9, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 };
  const pressKey = async key => {
    const vk = KEY[key] || 0;
    await call("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs)`, "切换空间", 20000);
    }
    const view = await evaluate(`document.body.dataset.view || ""`);
    if(view !== "requirements"){
      await evaluate(`import("./js/core/router.js").then(m => m.showView("requirements")); true`);
      await waitFor(`document.body.dataset.view === "requirements"`, "进入需求视图", 15000);
    }
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.reqsLoaded)`, "项目列表", 20000);
  };
  const openReader = async (id, marker) => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await waitFor(`(() => { const el = document.querySelector(${JSON.stringify(EDITOR)});
      return !!el && el.textContent.indexOf(${JSON.stringify(marker)}) >= 0 && el.getBoundingClientRect().width > 0; })()`, "正文渲染 " + id, 25000);
    await waitFor(`(() => { const b = document.getElementById("reqDocReaderBody");
      return !!(b && (b.classList.contains("rrd-live") || b.classList.contains("rrd-vditor-edit"))); })()`, "正文可编辑 " + id, 25000);
    /* 首开可能被后续异步重绘换掉编辑器：等到同一个编辑器节点连续稳定 600ms 再操作 */
    let stable = 0;
    for(let i = 0; i < 40 && stable < 2; i++){
      const ok = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(EDITOR)});
        const b = document.getElementById("reqDocReaderBody");
        const good = !!el && el.isConnected && (el.textContent || "").indexOf(${JSON.stringify(marker)}) >= 0
          && el.getBoundingClientRect().width > 0
          && !!(b && (b.classList.contains("rrd-live") || b.classList.contains("rrd-vditor-edit")));
        if(!good){ if(el) el.__e2eSeen = ""; return false; }
        if(el.__e2eSeen === "1") return true;
        el.__e2eSeen = "1";
        return false;
      })()`);
      stable = ok ? stable + 1 : 0;
      await sleep(300);
    }
    if(stable < 2) throw new Error("正文编辑器不稳定：" + id);
  };
  /* 文本出现在可见正文里（跳过内联 HTML 芯片与题注显示层），点它的右缘把光标放其后 */
  const placeCaretAfter = async (text, occ = 0, scopeSel = "") => {
    const finderSrc = `(root, text, occ, scopeSel) => {
      const scope = scopeSel ? root.querySelector(scopeSel) : root;
      if (!scope) return null;
      const skip = (el) => !el || !!el.closest("code[data-type='html-inline']") || !!el.closest("[data-hg-cap]");
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      let n, hit = 0;
      while ((n = walker.nextNode())) {
        if (!n.nodeValue || skip(n.parentElement)) continue;
        let from = 0, i;
        while ((i = n.nodeValue.indexOf(text, from)) >= 0) {
          const end = i + text.length;
          let rc = null;
          try { const r = document.createRange(); r.setStart(n, end - 1); r.setEnd(n, end); rc = r.getBoundingClientRect(); } catch (e) {}
          if (!rc || !rc.width || !rc.height) { from = i + 1; continue; }
          if (hit === occ) return { node: n, end: end };
          hit++; from = i + 1;
        }
      }
      return null;
    }`;
    const found = await evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if (!root) return "no-root";
      const finder = ${finderSrc};
      const hit = finder(root, ${JSON.stringify(text)}, ${occ}, ${JSON.stringify(scopeSel)});
      if (!hit) return "not-found";
      const host = hit.node.parentElement;
      if (host && host.scrollIntoView) host.scrollIntoView({ block: "center" });
      return "ok";
    })()`);
    if(found !== "ok") throw new Error("定位文本失败：" + text + " -> " + found);
    await sleep(260);
    const pos = await evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const finder = ${finderSrc};
      const hit = finder(root, ${JSON.stringify(text)}, ${occ}, ${JSON.stringify(scopeSel)});
      if (!hit) return { error: "not-found" };
      const r = document.createRange();
      r.setStart(hit.node, hit.end - 1); r.setEnd(hit.node, hit.end);
      const rect = r.getBoundingClientRect();
      if (!rect || !rect.width) return { error: "no-rect" };
      return { x: rect.right - Math.min(2, rect.width / 3), y: rect.top + rect.height / 2 };
    })()`);
    if(!pos || pos.error) throw new Error("定位光标失败：" + text + " -> " + JSON.stringify(pos));
    await clickAt(pos.x, pos.y);
    await sleep(240);
    return pos;
  };
  const popupState = `(() => {
    const p = document.querySelector(".mention-pop");
    if (!p || p.hidden) return null;
    const items = Array.prototype.slice.call(p.querySelectorAll(".cm-item"));
    const on = p.querySelector(".cm-item.on");
    const r = p.getBoundingClientRect();
    return { items: items.map(b => (b.querySelector(".cm-name") || {}).textContent || ""),
      on: on ? (on.querySelector(".cm-name") || {}).textContent || "" : "",
      left: r.left, top: r.top, width: r.width, height: r.height,
      empty: (p.querySelector(".cm-empty") || {}).textContent || "" };
  })()`;
  const clickPopupItem = async name => {
    const pos = await evaluate(`(() => {
      const p = document.querySelector(".mention-pop");
      if (!p || p.hidden) return null;
      const items = Array.prototype.slice.call(p.querySelectorAll(".cm-item"));
      const b = items.find(it => ((it.querySelector(".cm-name") || {}).textContent || "") === ${JSON.stringify(name)});
      if (!b) return null;
      b.scrollIntoView({ block: "nearest" });
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if(!pos) throw new Error("候选里找不到：" + name);
    await clickAt(pos.x, pos.y);
  };
  const docApi = id => evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/req-docs/" + ${JSON.stringify(id)}))`);
  const noteCount = (uid, docId, extra = "") =>
    Number(sql(`SELECT COUNT(*) FROM app_notification WHERE user_id='${uid}' AND ref_kind='doc' AND ref_id='${docId}' AND type='task_comment' AND title LIKE '%提到了你%' ${extra}`) || 0);

  console.log("Markdown 正文 @ 提及端到端验证\n  地址：" + BASE);
  await login();
  await evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true)).then(() => true)`);
  await sleep(400);
  await evaluate(`(() => { const b = document.querySelector('#reqDocListPage [data-rdmode="newread"]'); if(b) b.click(); return true; })()`);
  await sleep(250);
  await openReader(DOC, "第一段：请在这里提及");

  console.log("\n[A] 正文 @ 候选、过滤、键盘选择与全角 ＠");
  await placeCaretAfter("第一段：请在这里提及");
  await typeText("@");
  const first = await waitFor(`(() => { const s = ${popupState}; return s && s.items.length >= 2 ? s : null; })()`, "正文 @ 候选弹出", 8000);
  assert(first.items.indexOf("E2E被提及") >= 0 && first.items.indexOf("E2E同事甲") >= 0,
    "候选列出空间里可被提及的成员（" + first.items.join(" / ") + "）");
  assert(first.items.indexOf("E2E 账号") < 0, "候选排除当前登录人自己");
  assert(first.width >= 240 && first.height > 0 && first.left >= 0 && first.top >= 0,
    "候选浮层贴光标可见显示（" + Math.round(first.width) + "×" + Math.round(first.height) + "）");
  await shot("popup");

  await typeText("被提");
  const filtered = await waitFor(`(() => { const s = ${popupState}; return s && s.items.length === 1 ? s : null; })()`, "候选按输入过滤", 5000);
  assert(filtered.items[0] === "E2E被提及", "输入关键词后只剩匹配成员（" + filtered.items.join(" / ") + "）");

  await pressKey("Escape");
  await waitFor(`(() => { const p = document.querySelector(".mention-pop"); return !p || p.hidden; })()`, "Esc 关闭候选", 3000);
  await typeText("x");
  await sleep(350);
  const afterEsc = await evaluate(popupState);
  assert(!afterEsc, "Esc 关闭后同一 @ 片段继续输入不立刻重弹");
  await pressKey("Backspace");
  await sleep(120);
  await pressKey("Backspace");
  await sleep(120);
  await pressKey("Backspace");
  await sleep(120);
  await pressKey("Backspace");
  await sleep(200);

  await typeText("@E2E");
  const beforeMove = await waitFor(`(() => { const s = ${popupState}; return s && s.items.length >= 2 ? s : null; })()`, "两个同名开头候选", 5000);
  const firstOn = beforeMove.on;
  const expectSecond = beforeMove.items.find(function(n) { return n !== firstOn; });
  await pressKey("ArrowDown");
  const moved = await waitFor(`(() => { const s = ${popupState}; return s && s.on !== ${JSON.stringify('__X__')} ? s : null; })()`.replace('"__X__"', JSON.stringify(firstOn)), "方向键移动选中项", 3000);
  assert(moved.on === expectSecond, "方向键把选中项移到另一项（" + moved.on + "）");
  await pressKey("ArrowUp");
  await waitFor(`(() => { const s = ${popupState}; return s && s.on === ${JSON.stringify('__X__')} ? s : null; })()`.replace('"__X__"', JSON.stringify(firstOn)), "方向键回到首项", 3000);
  await pressKey("Enter");
  await waitFor(`(() => { const p = document.querySelector(".mention-pop"); return !p || p.hidden; })()`, "Enter 选中后关闭", 3000);
  const selText = await waitFor(`(() => {
    const el = document.querySelector(${JSON.stringify(EDITOR)});
    const p = el && Array.prototype.find.call(el.querySelectorAll("p"), x => (x.textContent || "").indexOf("第一段") >= 0);
    return p ? p.textContent : "";
  })()`, "第一段回显文字", 3000);
  assert(selText.indexOf("第一段：请在这里提及@" + firstOn) >= 0, "选中后替换成「@显示名 」（" + selText + "）");
  assert(selText.indexOf("@" + firstOn + " ") >= 0, "插入带尾随空格的纯文本");

  await placeCaretAfter("第二段：补充说明");
  await typeText("＠");
  await waitFor(`(() => { const s = ${popupState}; return s && s.items.length >= 2 ? s : null; })()`, "全角 ＠ 同样弹候选", 5000);
  await typeText("被提");
  await waitFor(`(() => { const s = ${popupState}; return s && s.items.length === 1 && s.items[0] === "E2E被提及" ? s : null; })()`, "全角过滤", 4000);
  await clickPopupItem("E2E被提及");
  await waitFor(`(() => { const p = document.querySelector(".mention-pop"); return !p || p.hidden; })()`, "鼠标点选后关闭", 3000);
  const p2Text = await waitFor(`(() => {
    const el = document.querySelector(${JSON.stringify(EDITOR)});
    const ps = Array.prototype.slice.call(el.querySelectorAll("p"));
    const p = ps.filter(x => (x.textContent || "").indexOf("第二段") >= 0).pop();
    return p && (p.textContent || "").indexOf("@E2E被提及 ") >= 0 ? p.textContent : "";
  })()`, "鼠标点选插入", 3000);
  assert(p2Text.indexOf("第二段：补充说明@E2E被提及 ") >= 0, "全角 ＠ + 鼠标点选插入「@显示名 」（" + p2Text + "）");
  assert(!/[＠]/.test(p2Text), "全角 ＠ 已被替换，不残留在正文");

  console.log("\n[B] 行内代码与代码块里输入 @ 不弹候选");
  await placeCaretAfter("行内 @E2E被提及");
  await typeText("@");
  await sleep(450);
  assert(!(await evaluate(popupState)), "行内代码里 @ 不弹候选");
  await pressKey("Backspace");
  await sleep(200);

  /* 代码块预览被高亮切成多个 span，直接点可见代码区中部把光标放进代码块 */
  const codePos = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(EDITOR)});
    const pre = el && el.querySelector(".vditor-wysiwyg__block[data-type='code-block'] .vditor-wysiwyg__preview");
    if (!pre) return null;
    const r = pre.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    return { x: r.left + Math.min(70, r.width * 0.25), y: r.top + r.height / 2 };
  })()`);
  if(!codePos) throw new Error("找不到可见代码块");
  await clickAt(codePos.x, codePos.y);
  await sleep(450);
  await typeText("@");
  await sleep(450);
  assert(!(await evaluate(popupState)), "围栏代码块里 @ 不弹候选");
  await pressKey("Backspace");
  await sleep(250);

  console.log("\n[C] 保存落库与通知（含不重复提醒）");
  const saved = await waitFor(`(async () => {
    const d = await import("./js/core/api.js").then(m => m.API.get("/api/req-docs/${DOC}"));
    const c = (d && d.content) || "";
    return (c.indexOf("@E2E被提及 ") >= 0 && c.indexOf("@E2E同事甲 ") >= 0) ? c : "";
  })()`, "正文 @ 提及自动保存", 30000);
  assert(saved.indexOf("第一段：请在这里提及@E2E同事甲 ") >= 0, "Markdown 源文里是纯文本 @ 名字（第一段）");
  assert(saved.indexOf("第二段：补充说明@E2E被提及 ") >= 0, "Markdown 源文里是纯文本 @ 名字（第二段）");
  assert(!/<[^>]*@E2E/.test(saved), "没有引入特殊的成员卡片节点或标签");
  assert(saved.indexOf("@E2E被提及 ") >= 0, "全角输入的提及保存为半角 @");
  const n1 = noteCount(U1, DOC, "AND body LIKE '%正文中 @ 了你%'");
  const n2 = noteCount(U2, DOC, "AND body LIKE '%正文中 @ 了你%'");
  assert(n1 === 1, "被提及人 U1 收到 1 条正文提及通知（实际 " + n1 + "）");
  assert(n2 === 1, "被提及人 U2 收到 1 条正文提及通知（实际 " + n2 + "）");
  const actorNote = noteCount(OWNER_ID, DOC);
  assert(actorNote === 0, "操作者自己不会收到提及通知（实际 " + actorNote + "）");
  const noteRow = sql(`SELECT CONCAT(type,'|',ref_kind,'|',ref_id,'|',title,'|',body) FROM app_notification
    WHERE user_id='${U1}' AND ref_id='${DOC}' AND title LIKE '%提到了你%' LIMIT 1`);
  assert(noteRow.indexOf("task_comment|doc|" + DOC + "|") === 0, "通知类型与引用字段口径与评论/表格一致（" + noteRow.slice(0, 60) + "）");
  assert(noteRow.indexOf("文档「" + TITLE + "」提到了你") >= 0, "通知标题带文档名与「提到了你」");
  assert(noteRow.indexOf("正文中 @ 了你，请打开查看") >= 0, "通知正文说明是正文中 @ 了你");

  await placeCaretAfter("末尾段落：结束");
  await typeText("补");
  await waitFor(`(async () => {
    const d = await import("./js/core/api.js").then(m => m.API.get("/api/req-docs/${DOC}"));
    return ((d && d.content) || "").indexOf("末尾段落：结束补") >= 0;
  })()`, "无新增提及的再次保存", 30000);
  await sleep(700);
  assert(noteCount(U1, DOC) === 1 && noteCount(U2, DOC) === 1, "再次保存（未新增被提及人）不重复通知");
  await shot("saved");

  console.log("\n[D] 重新打开正文回显");
  await call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(DOC) + "&view=read" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "重进阅读页", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.reqsLoaded)`, "重进后项目列表", 20000);
  const reopened = await waitFor(`(() => {
    const el = document.querySelector(${JSON.stringify(EDITOR)});
    const t = el ? el.textContent || "" : "";
    return (t.indexOf("@E2E被提及 ") >= 0 && t.indexOf("@E2E同事甲 ") >= 0 && t.indexOf("结束补") >= 0) ? t : "";
  })()`, "重开后正文回显 @", 25000);
  assert(reopened.indexOf("第一段：请在这里提及@E2E同事甲 ") >= 0, "重新打开第一段 @ 文本还在（纯文本可编辑）");
  assert(reopened.indexOf("第二段：补充说明@E2E被提及 ") >= 0, "重新打开第二段 @ 文本还在");
  await shot("reopened");

  console.log("\n[E] 草稿不通知；发布补投并去重");
  await openReader(DRAFT, "草稿段落：开始写");
  await placeCaretAfter("草稿段落：开始写");
  await typeText("@");
  await waitFor(`(() => { const s = ${popupState}; return s && s.items.length >= 2 ? s : null; })()`, "草稿正文 @ 候选", 6000);
  await typeText("被提");
  await waitFor(`(() => { const s = ${popupState}; return s && s.items.length === 1 ? s : null; })()`, "草稿候选过滤", 4000);
  await pressKey("Enter");
  await waitFor(`(() => { const p = document.querySelector(".mention-pop"); return !p || p.hidden; })()`, "草稿选中关闭", 3000);
  await waitFor(`(async () => {
    const d = await import("./js/core/api.js").then(m => m.API.get("/api/req-docs/${DRAFT}"));
    return ((d && d.content) || "").indexOf("草稿段落：开始写@E2E被提及 ") >= 0;
  })()`, "草稿正文保存", 30000);
  await sleep(900);
  assert(noteCount(U1, DRAFT) === 0, "草稿里 @ 人不发通知（草稿收件人打不开）");
  const published = await evaluate(`import("./js/core/api.js").then(m => m.API.put("/api/req-docs/${DRAFT}/publish", { published: true })).then(d => !!(d && d.publishedAt))`);
  assert(published === true, "草稿发布成功");
  await sleep(600);
  const nDraft = noteCount(U1, DRAFT, "AND body LIKE '%正文中 @ 了你%'");
  assert(nDraft === 1, "发布时补投 1 条正文提及通知（实际 " + nDraft + "）");
  await evaluate(`import("./js/core/api.js").then(m => m.API.put("/api/req-docs/${DRAFT}/publish", { published: true })).then(d => !!d)`);
  await sleep(600);
  assert(noteCount(U1, DRAFT) === 1, "已发布状态再次发布不重复通知");
  await evaluate(`import("./js/core/api.js").then(m => m.API.put("/api/req-docs/${DRAFT}/publish", { published: false })).then(d => !d.publishedAt)`);
  await sleep(300);
  await evaluate(`import("./js/core/api.js").then(m => m.API.put("/api/req-docs/${DRAFT}/publish", { published: true })).then(d => !!d.publishedAt)`);
  await sleep(600);
  assert(noteCount(U1, DRAFT) === 1, "收回后重新发布按「收件人 + 文档」去重，不重复通知");
  await shot("draft-published");

  console.log("\n[F] 页面无脚本报错");
  assert(cdp.errors.length === 0, "浏览器无未捕获异常 / 控制台错误" + (cdp.errors.length ? "：" + cdp.errors.slice(0, 3).join(" | ") : ""));

  console.log("\n结果：" + (failed ? failed + " 项失败" : "全部通过"));
}catch(e){
  failed++;
  console.log("  ERROR " + (e && e.stack || e));
}finally{
  try{ if(cdp && cdp.errors.length) console.log("  浏览器错误：" + cdp.errors.slice(0, 5).join(" | ")); }catch(e){}
  try{ proc.kill("SIGKILL"); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.log("  清理失败：" + e.message); }
  if(failed) process.exitCode = 1;
}
