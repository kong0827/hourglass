/* 历史文档渲染与划线评论验证（审计探针，不属于固定回归套件）
   A 存量 Markdown：标题/加粗/斜体/删除线/行内代码/链接/有序无序嵌套列表/任务列表/引用/围栏代码/表格/分隔线/图片
   B 存量富文本（format=html）：颜色/背景高亮/对齐/表格/图片
   C 已升级的 univer 快照文档：标题/表格/图片仍可读
   D 划线评论：文本回退高亮 / 阅读态选区新建（落锚点）/ 引用跳转闪烁 / 解决后高亮 / 进入编辑后高亮是否可见
   E Markdown 首次保存升级为 univer 后，正文与评论高亮是否仍在
   数据：E2Ews01 + e2eowner，自建两篇文档与评论，运行前后按 ID 清理。
   运行前需 8081 预览 + 8080 后端在线。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const MD_ID = "E2ElegacyMd01";
const HTML_ID = "E2ElegacyHtml01";
const MD_TITLE = "E2E历史Markdown全量样张";
const HTML_TITLE = "E2E历史富文样张";
const C_TEXT = "E2EcmtFallback01";
const C_SEL = "E2EcmtSelect01";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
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
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.netErrors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data)); }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1) this.netErrors.push(r.status + " " + r.url);
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const md = [
  "# 历史 Markdown 全集",
  "",
  "段落含 **加粗**、*斜体*、~~删除线~~、`行内代码`，以及 [站外链接](https://example.com) 与 [站内引用](hgdoc:E2ElegacyMd01)。",
  "",
  "## 列表",
  "",
  "- 无序一",
  "- 无序二",
  "  - 嵌套二一",
  "- [ ] 待办未完成",
  "- [x] 待办已完成",
  "",
  "1. 有序一",
  "2. 有序二",
  "",
  "## 引用与代码",
  "",
  "> 引用一段话，包含 **强调**。",
  "",
  "```js",
  'const x = 1;',
  'console.log("代码块");',
  "```",
  "",
  "## 表格",
  "",
  "| 名称 | 负责人 | 状态 |",
  "| --- | --- | --- |",
  "| 登录 | 张伟 | 进行中 |",
  "| 支付 | 李娜 | 已完成 |",
  "",
  "---",
  "",
  "网关超时 3 秒返回 504，连续错误 5 次锁定 10 分钟。",
  "",
  "![示意图](/hourglass/images/foot-board.png)",
  ""
].join("\n").replace(/'/g, "''");

const html = [
  '<h1>历史富文样张</h1>',
  '<p>普通段落</p>',
  '<p><span style="color:#c0362c">红色文字</span> 与 <span style="background-color:#fff3b0">黄色底纹</span> 与 <strong>加粗</strong> <em>斜体</em> <u>下划线</u></p>',
  '<p style="text-align:center">居中对齐段落</p>',
  '<ul><li>富文列点一</li><li>富文列点二</li></ul>',
  '<table><thead><tr><th>字段</th><th>说明</th></tr></thead><tbody><tr><td>token</td><td>有效期 2 小时</td></tr></tbody></table>',
  '<p><img src="/hourglass/images/foot-board.png" alt="富文示意图"></p>'
].join("").replace(/'/g, "''");

function wipeFixtures(){
  for(const id of [MD_ID, HTML_ID]){
    sql(`DELETE FROM req_doc_comment WHERE doc_id='${id}'`);
    sql(`DELETE FROM requirement_doc_history WHERE doc_id='${id}'`);
    sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id='${id}'`);
    sql(`DELETE FROM requirement_doc WHERE id='${id}'`);
  }
}
function seedFixtures(){
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
         status, published_at, visibility, owner, owner_user_id)
       VALUES ('${MD_ID}', '${WS}', NULL, '${MD_TITLE}', 'other', '${md}', 'markdown',
         '历史 Markdown 全集', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
  sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
         status, published_at, visibility, owner, owner_user_id)
       VALUES ('${HTML_ID}', '${WS}', NULL, '${HTML_TITLE}', 'other', '${html}', 'html',
         '历史富文样张', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
  /* 只有引用文字、没有字符偏移：模拟旧数据，靠文本回退高亮 */
  sql(`INSERT INTO req_doc_comment (id, workspace_id, doc_id, user_id, content, quote_text, created_at)
       VALUES ('${C_TEXT}', '${WS}', '${MD_ID}', 'E2Eu01', '旧评论：锁定 10 分钟是否够用？', '连续错误 5 次锁定 10 分钟', NOW() - INTERVAL 20 MINUTE)`);
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9477);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-legacy-render-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-doc-legacy-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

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
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(e){}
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
  const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
  const openDoc = async (id, title) => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(title)}`, "打开文档 " + title, 25000);
    await waitFor(`!!document.querySelector("#reqDocReaderBody")`, "正文容器");
  };
  const scrollTop0 = () => evaluate(`(() => {
    let el = document.getElementById("reqDocReader");
    while(el && el !== document.body && el !== document.documentElement){
      const cs = getComputedStyle(el);
      if(/(auto|scroll)/.test(cs.overflowY)){ el.scrollTop = 0; return true; }
      el = el.parentElement;
    }
    window.scrollTo(0, 0); return true;
  })()`);
  const login = async () => {
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(LOGIN_USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 15000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
    }
  };

  console.log("历史文档渲染与划线评论验证\n  地址：" + BASE);
  await call("Page.navigate", { url: BASE + "/login.html" });
  await login();

  /* ---------- A 存量 Markdown ---------- */
  console.log("\n[A] 存量 Markdown 全量样张");
  await openDoc(MD_ID, MD_TITLE);
  await waitFor(`document.querySelector("#reqDocReaderBody h2")`, "正文渲染");
  const mdStats = await evaluate(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    const cs = el => el ? getComputedStyle(el) : null;
    const h1 = b.querySelector("h1");
    const strong = b.querySelector("strong");
    const em = b.querySelector("em");
    const del = b.querySelector("del, s");
    const code = b.querySelector("p code");
    const a = b.querySelector("a[href]");
    const nested = b.querySelector("ul ul");
    const tasks = b.querySelectorAll('input[type="checkbox"]');
    const bq = b.querySelector("blockquote");
    const pre = b.querySelector(".code-block pre code");
    const table = b.querySelector(".table-wrap table");
    const hr = b.querySelector("hr");
    const img = b.querySelector("img");
    return {
      titleH2: document.querySelector(".rrd-title-text").textContent,
      firstHeadingTag: h1 ? "h1" : (b.querySelector("[data-rrd-hlevel='1']") || {}).tagName || "",
      strongWeight: strong && cs(strong).fontWeight,
      emStyle: em && cs(em).fontStyle,
      delDecoration: del && (cs(del).textDecorationLine || cs(del).textDecoration),
      codeBg: code && cs(code).backgroundColor,
      linkHref: a && a.getAttribute("href"),
      nestedList: !!nested,
      taskBoxes: tasks.length,
      taskDisabled: tasks.length ? Array.from(tasks).every(t => t.disabled) : false,
      quote: !!bq,
      codeLang: pre && Array.from(pre.classList).find(c => /^language-/.test(c)),
      codeTools: !!b.querySelector(".code-block .code-tools"),
      tableWrapped: !!table,
      tableRows: table ? table.querySelectorAll("tbody tr").length : 0,
      hr: !!hr,
      imgSrc: img && img.getAttribute("src"),
      headingCount: b.querySelectorAll("h2,h3").length,
      tocCount: document.querySelectorAll("#reqDocTreePanel .rsp-toc-item, #reqDocReaderBody [data-rtoc]").length
    };
  })()`);
  console.log("  " + JSON.stringify(mdStats));
  assert(mdStats.firstHeadingTag === "H2", "首屏 H1 降级为 H2（避免与页头标题重复）");
  assert(mdStats.strongWeight === "700" || mdStats.strongWeight === "bold", "加粗生效（font-weight " + mdStats.strongWeight + "）");
  assert(mdStats.emStyle === "italic", "斜体生效");
  assert(/line-through/.test(mdStats.delDecoration || ""), "删除线生效：" + mdStats.delDecoration);
  assert(!!mdStats.codeBg && mdStats.codeBg !== "rgba(0, 0, 0, 0)", "行内代码有底色：" + mdStats.codeBg);
  assert(mdStats.linkHref === "https://example.com", "外链保留 href");
  assert(mdStats.nestedList, "嵌套无序列表渲染");
  assert(mdStats.taskBoxes === 2 && mdStats.taskDisabled, "任务列表渲染复选框（" + mdStats.taskBoxes + " 个，disabled=" + mdStats.taskDisabled + "）");
  assert(mdStats.quote, "引用块渲染");
  assert(mdStats.codeLang === "language-js" && mdStats.codeTools, "围栏代码带语言标记与复制工具条");
  assert(mdStats.tableWrapped && mdStats.tableRows === 2, "表格渲染并包在 .table-wrap（" + mdStats.tableRows + " 行）");
  assert(mdStats.hr, "分隔线渲染");
  assert(mdStats.imgSrc === "/hourglass/images/foot-board.png", "图片 src 保留");
  assert(mdStats.headingCount >= 3, "正文标题可收集（" + mdStats.headingCount + " 个 h2/h3）");
  await scrollTop0();
  await shot("md-top");
  await evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody img"); if(img) img.scrollIntoView({block:"center"}); return true; })()`);
  const imgOk = await waitFor(`(() => { const img = document.querySelector("#reqDocReaderBody img");
    return !!img && img.complete && img.naturalWidth > 0 && img.getBoundingClientRect().height > 10; })()`, "图片加载", 8000).catch(() => false);
  assert(imgOk, "图片实际加载成功（naturalWidth > 0）");
  await shot("md-img");

  /* ---------- B 存量富文本 ---------- */
  console.log("\n[B] 存量富文本（format=html）");
  await openDoc(HTML_ID, HTML_TITLE);
  const htmlStats = await evaluate(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    const red = Array.from(b.querySelectorAll("span")).find(s => /c0362c/i.test(s.getAttribute("style") || ""));
    const hl = Array.from(b.querySelectorAll("span")).find(s => /fff3b0/i.test(s.getAttribute("style") || ""));
    const center = b.querySelector("p[style*='center']");
    const table = b.querySelector(".table-wrap table");
    const img = b.querySelector("img");
    return {
      redColor: red && getComputedStyle(red).color,
      hlBg: hl && getComputedStyle(hl).backgroundColor,
      centerAlign: center && getComputedStyle(center).textAlign,
      listItems: b.querySelectorAll("ul li").length,
      tableRows: table ? table.querySelectorAll("tbody tr").length : 0,
      imgSrc: img && img.getAttribute("src"),
      strongCount: b.querySelectorAll("strong").length
    };
  })()`);
  console.log("  " + JSON.stringify(htmlStats));
  assert(htmlStats.redColor === "rgb(192, 54, 44)", "行内文字颜色保留：" + htmlStats.redColor);
  assert(htmlStats.hlBg === "rgb(255, 243, 176)", "行内高亮底色保留：" + htmlStats.hlBg);
  assert(htmlStats.centerAlign === "center", "段落对齐保留：" + htmlStats.centerAlign);
  assert(htmlStats.listItems === 2 && htmlStats.tableRows === 1, "列表与表格结构保留");
  assert(htmlStats.strongCount >= 1, "语义加粗保留");
  assert(htmlStats.imgSrc === "/hourglass/images/foot-board.png", "富文图片保留");
  const htmlImgOk = await waitFor(`(() => { const img = document.querySelector("#reqDocReaderBody img");
    return !!img && img.complete && img.naturalWidth > 0; })()`, "富文图片加载", 8000).catch(() => false);
  assert(htmlImgOk, "富文图片实际加载成功");
  await shot("html");

  /* ---------- D 划线评论（阅读态） ---------- */
  console.log("\n[D] 划线评论：旧数据文本回退 + 阅读态新建");
  await openDoc(MD_ID, MD_TITLE);
  const fb = await waitFor(`(() => { const m = document.querySelector("#reqDocReaderBody mark.rrd-hl");
    return m ? { text: m.textContent, ids: m.getAttribute("data-rrd-hl-comment"), bg: getComputedStyle(m).backgroundColor } : null; })()`, "旧评论高亮", 12000);
  console.log("  " + JSON.stringify(fb));
  assert(fb.text === "连续错误 5 次锁定 10 分钟", "无字符偏移的旧评论按文本回退高亮");
  assert((fb.ids || "").indexOf(C_TEXT) >= 0, "高亮挂在评论 " + C_TEXT);
  const chipKind = await evaluate(`(() => {
    const q = document.querySelector(".reqdoc-comment-quote[data-rrd-quote-comment]");
    return { clickable: !!q, totalQuotes: document.querySelectorAll(".reqdoc-comment-quote").length };
  })()`);
  console.log("  quote chip: " + JSON.stringify(chipKind));
  assert(chipKind.totalQuotes >= 1, "评论侧栏展示引用块");
  assert(chipKind.clickable === true, "旧评论虽无字符偏移，引用块仍可按文本回退定位");
  await evaluate(`(() => { const q = document.querySelector(".reqdoc-comment-quote[data-rrd-quote-comment]"); if(q) q.click(); return true; })()`);
  const oldFlash = await waitFor(`(() => { const m = Array.from(document.querySelectorAll("#reqDocReaderBody mark.rrd-hl")).find(x => x.textContent === "连续错误 5 次锁定 10 分钟"); return !!m && m.classList.contains("is-flash"); })()`, "旧评论定位闪烁", 3000).catch(() => false);
  assert(oldFlash, "点旧评论引用块后高亮闪烁定位");

  /* 阅读态选区 → 划线评论气泡 → 发表 */
  const selOk = await evaluate(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT, null);
    let n;
    while((n = walker.nextNode())){
      const i = n.nodeValue.indexOf("网关超时 3 秒返回 504");
      if(i >= 0){
        const r = document.createRange();
        r.setStart(n, i); r.setEnd(n, i + "网关超时 3 秒返回 504".length);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        n.parentElement.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        return true;
      }
    }
    return false;
  })()`);
  assert(selOk, "在正文中选出「网关超时 3 秒返回 504」");
  await waitFor(`(() => { const b = document.getElementById("rrdSelBubble"); return !!b && b.style.display === "block"; })()`, "划线评论气泡", 5000);
  assert(true, "选区浮条出现「划线评论」");
  await click("#rrdSelBubble");
  const quoteChip = await evaluate(`(() => { const c = document.getElementById("rrdQuoteChip");
    return { hidden: c && c.hidden, text: (document.getElementById("rrdQuoteText")||{}).textContent }; })()`);
  assert(quoteChip.hidden === false && quoteChip.text === "网关超时 3 秒返回 504", "气泡把选区带进评论框（引用 " + quoteChip.text + "）");
  await evaluate(`(() => { const ta = document.getElementById("rrdCommentInput");
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), "value").set.call(ta, "阅读态新评论：这条是划线评论验证");
    ta.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await click("#rrdCommentSend");
  await waitFor(`(() => !document.getElementById("rrdCommentSend").disabled)()`, "评论提交完成", 10000).catch(() => {});
  await sleep(600);
  const selRow = sql(`SELECT id, quote_text, quote_start, quote_end FROM req_doc_comment WHERE doc_id='${MD_ID}' AND content LIKE '阅读态新评论%' LIMIT 1`);
  console.log("  DB: " + JSON.stringify(selRow));
  const parts = selRow.split("\t");
  assert(parts.length === 4 && parts[1] === "网关超时 3 秒返回 504", "新评论落库引用文字正确");
  const anchoredOk = parts.length === 4 && Number(parts[2]) >= 0 && Number(parts[3]) > Number(parts[2]);
  assert(anchoredOk, "新评论落库字符锚点 " + parts[2] + "–" + parts[3]);
  const newMark = await waitFor(`(() => {
    const m = Array.from(document.querySelectorAll("#reqDocReaderBody mark.rrd-hl")).find(x => x.textContent === "网关超时 3 秒返回 504");
    return m ? { ids: m.getAttribute("data-rrd-hl-comment") } : null;
  })()`, "新评论高亮", 8000);
  assert(newMark.ids.indexOf(parts[0]) >= 0, "新评论高亮指向 " + parts[0]);
  const clickableChip = await evaluate(`(() => {
    const q = document.querySelector('.reqdoc-comment-quote[data-rrd-quote-comment="${parts[0]}"]');
    if(!q) return false;
    q.click();
    return true;
  })()`);
  const flashed = await waitFor(`!!document.querySelector("#reqDocReaderBody mark.rrd-hl.is-flash")`, "引用跳转闪烁", 3000).catch(() => false);
  assert(clickableChip && flashed, "有锚点的评论可点引用块定位并闪烁");
  await shot("comment-read");

  /* 解决评论后：落库 resolved_at，列表与正文高亮不报错 */
  const resolveClicked = await evaluate(`(() => {
    const btn = document.querySelector('[data-rrd-resolve-comment="${parts[0]}"]');
    if(!btn) return false;
    btn.click();
    return true;
  })()`);
  await sleep(900);
  const resolvedAt = sql(`SELECT IFNULL(resolved_at,'') FROM req_doc_comment WHERE id='${parts[0]}'`);
  assert(resolveClicked && resolvedAt !== "", "点「解决」后评论落库 resolved_at：" + resolvedAt);
  await click('[data-rrd-cfilter="all"]');
  await sleep(700);
  const afterResolve = await evaluate(`(() => ({
    marks: Array.from(document.querySelectorAll("#reqDocReaderBody mark.rrd-hl")).map(m => m.textContent),
    reopen: !!document.querySelector('[data-rrd-resolve-comment="${parts[0]}"]'),
    cardVisible: !!document.querySelector('[data-rrd-comment-id="${parts[0]}"]')
  }))()`);
  console.log("  after resolve: " + JSON.stringify(afterResolve));
  assert(afterResolve.cardVisible && afterResolve.reopen, "解决后从「未解决」移到「全部」，可重新打开");
  assert(afterResolve.marks.length >= 1, "已解决评论的正文高亮仍在（可回看）");

  /* ---------- C univer 快照文档 ---------- */
  console.log("\n[C] 已升级 univer 快照样张（存量所见即所得 E2E 文档）");
  const uniRow = sql(`SELECT id, title FROM requirement_doc WHERE workspace_id='${WS}' AND format='univer' AND title LIKE 'E2E所见即所得-存量%' LIMIT 1`);
  if(uniRow){
    const [uniId, uniTitle] = uniRow.split("\t");
    await openDoc(uniId, uniTitle);
    const uniReady = await waitFor(`(() => {
      const b = document.getElementById("reqDocReaderBody");
      return !!b && b.textContent.trim().length > 20 && !b.querySelector(".rrd-empty");
    })()`, "univer 快照正文", 30000).catch(() => false);
    if(!uniReady){
      const diag = await evaluate(`(() => { const b = document.getElementById("reqDocReaderBody");
        return { html: b ? b.innerHTML.slice(0, 400) : "", text: b ? b.textContent.slice(0, 80) : "" }; })()`);
      console.log("  诊断：" + JSON.stringify(diag));
    }
    const uniStats = await evaluate(`(() => {
      const b = document.getElementById("reqDocReaderBody");
      return { text: b.textContent.trim().length,
        headings: b.querySelectorAll("h1,h2,h3,h4,h5,h6,p.UniverHeading[aria-level]").length,
        toc: document.querySelectorAll("#reqDocReaderBody [data-rtoc]").length,
        table: b.querySelectorAll(".table-wrap table").length, img: b.querySelectorAll("img").length,
        marks: b.querySelectorAll("mark.rrd-hl").length };
    })()`);
    console.log("  " + JSON.stringify(uniStats));
    assert(uniStats.text > 20, "univer 快照正文可读（" + uniStats.text + " 字）");
    assert(uniStats.headings >= 1 && uniStats.toc >= 1, "快照标题层级保留且可进大纲（" + uniStats.headings + " 个标题）");
    assert(uniStats.marks >= 1, "快照文档里的旧评论按文本回退高亮（" + uniStats.marks + " 处）");
    await shot("univer");
  }else{
    console.log("  SKIP 未找到 univer 样张");
  }

  /* ---------- 编辑态高亮 ---------- */
  console.log("\n[E] 编辑态（Univer 画布）里划线评论高亮");
  await openDoc(MD_ID, MD_TITLE);
  await waitFor(`!!document.querySelector("[data-rrd-edit-inline]")`, "编辑按钮");
  await click("[data-rrd-edit-inline]");
  await waitFor(`!!document.querySelector("#reqDocReaderBody .univer-doc-host")`, "编辑画布挂载", 25000);
  await waitFor(`(() => { const c = document.querySelector("#reqDocReaderBody .univer-doc-host canvas"); return !!c && c.getBoundingClientRect().height > 40; })()`, "编辑画布绘制", 25000);
  const editMarks = await evaluate(`(() => ({ domMarks: document.querySelectorAll("#reqDocReaderBody mark.rrd-hl").length,
    canvases: document.querySelectorAll("#reqDocReaderBody canvas").length }))()`);
  console.log("  " + JSON.stringify(editMarks));
  assert(editMarks.domMarks === 0 && editMarks.canvases > 0, "编辑态是 canvas：正文内划线高亮不可见（与飞书/企微有差距）");
  await scrollTop0();
  await shot("edit");
  const editQuoteClicked = await evaluate(`(() => { const q = document.querySelector(".reqdoc-comment-quote[data-rrd-quote-comment]");
    if(!q) return false; q.click(); return true; })()`);
  await sleep(900);
  const editQuoteResult = await evaluate(`(() => ({
    toast: Array.from(document.querySelectorAll(".toast .tmsg")).map(x => x.textContent).join(" | "),
    hit: !!document.querySelector(".editdoc-quote-hit")
  }))()`);
  console.log("  edit-mode quote click: " + JSON.stringify(editQuoteResult));
  assert(editQuoteClicked, "编辑态仍可点评论引用块（定位依赖 Univer 文本层）");
  await shot("edit-quote");

  /* Esc 退出，避免把样张改成 univer */
  await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }, sessionId);
  await sleep(400);
  const stillMd = sql(`SELECT format FROM requirement_doc WHERE id='${MD_ID}'`);
  console.log("  退出后格式：" + stillMd);

  console.log("\n异常：" + (cdp.errors.length ? JSON.stringify(cdp.errors.slice(0, 5)) : "无") +
    "；网络错误：" + (cdp.netErrors.length ? JSON.stringify(cdp.netErrors.slice(0, 5)) : "无"));
  assert(cdp.errors.length === 0, "页面无 JS 异常");
  assert(cdp.netErrors.length === 0, "无 4xx/5xx 资源请求");

  console.log("\n结果：" + (failed ? failed + " 项失败" : "全部通过"));
}catch(e){
  failed++;
  console.log("\n中断：" + e.message);
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.log("清理失败：" + e.message); }
  process.exit(failed ? 1 : 0);
}
