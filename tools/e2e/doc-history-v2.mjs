/* 文档历史 v2「阅读 + 显示更改」E2E
   覆盖：
     A 列表摘要：每版写清「本次改了什么」，delta 徽标 / 发布变化 / 可见范围旧→新，首版为创建文档；
     B 阅读态「本次更新」摘要条与正文高亮（新增 / 修改 / 删除），相对上一版，变更跳转；
     C 「显示更改」开关：关闭后正文恢复干净，删除标注隐藏，跳转禁用，再开恢复；
     D 滚动正文时「变更 i / M」同步当前位置；
     E 首版快照：无摘要条，提示没有更早版本可对比，正文不标变更；
     F 存量快照（summary/visibility/published 为空）：列表降级文案，阅读态仍按正文算出变更；
     G 对比模式与恢复留档：对比仍可用；恢复前留档的摘要带「恢复前留档」；
     H 390 窄屏：工具条 / 摘要条 / 正文不横向溢出，高亮仍在。
   数据：E2Ews01 + e2eowner，按标题前缀精确清理。
   运行前需 8081 预览 + 8080 后端在线（deploy/local/stack.sh）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const T_PREFIX = "E2E历史V2";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", "3307", "-u", "hourglass", "-phourglass123",
  "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};

const STABLE = Array.from({ length: 24 }, (_, i) => "稳定段落 " + String(i + 1).padStart(2, "0") + "。");
const TAIL = Array.from({ length: 24 }, (_, i) => "结尾段落 " + String(i + 1).padStart(2, "0") + "。");
const withBlanks = lines => lines.reduce((o, s) => o.concat(s, ""), []);
const V0 = [
  "# 第一标题", "",
  "第一段原文。", "",
  "待修改段落。", "",
  "这行会被整段删掉", "",
  ...withBlanks(STABLE),
  "| 列A | 列B |", "| --- | --- |", "| 甲 | 乙 |", "",
  ...withBlanks(TAIL)
].join("\n").replace(/\n+$/, "");
const V1 = [
  "# 第一标题", "",
  "第一段原文。", "",
  "已经修改的段落。", "",
  "Brand New Line", "",
  "新增的独立段落。", "",
  ...withBlanks(STABLE),
  "| 列A | 列B |", "| --- | --- |", "| 甲 | 乙已改 |", "",
  ...withBlanks(TAIL)
].join("\n").replace(/\n+$/, "");
const V2 = V1 + "\n\n第二版新增段落。\n";
const V3 = V2 + "\n第三版新增段落。\n";
const T0 = T_PREFIX + "-原标题";
const T1 = T_PREFIX + "-新标题";

function findChrome(){
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
  ].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
    const id = ++this.id; const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9489);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-history-v2-"));
fs.mkdirSync(path.join(tmp, "Default"), { recursive: true });
fs.writeFileSync(path.join(tmp, "Default", "Preferences"), JSON.stringify({
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  credentials_enable_service: false, credentials_enable_autosignin: false
}));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;

const testDocIds = () => (spawnSync(MYSQL[0], MYSQL.slice(1).concat(
  `SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`),
  { encoding: "utf8" }).stdout || "").trim().split("\n").filter(Boolean);
const wipeDocs = () => {
  const ids = testDocIds();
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
const shot = async name => {
  try{ await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-doc-history-v2-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

try{
  wipeDocs();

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
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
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
    await evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用初始化", 20000);
    const curWs = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await call("Page.navigate", { url: BASE + "/" });
      await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs)`, "切换空间", 20000);
      await evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
      await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.reqsLoaded; })`, "切换空间", 20000);
    }
  };
  const openRead = async (docId, historyId) => {
    const ver = historyId ? "&version=" + encodeURIComponent(historyId) : "";
    await call("Page.navigate", { url: BASE + "/#/dochistory?doc=" + encodeURIComponent(docId) + ver });
    await waitFor(`document.body.dataset.view === "dochistory" && document.querySelectorAll("#reqDocHistoryList .rh-vrow").length > 0`, "历史页列表", 20000);
    await waitFor(`!!document.querySelector("#reqDocHistoryReadBody .chg-note, #reqDocHistoryReadBody .rh-empty")`, "阅读态正文就绪", 20000);
    await sleep(250);
  };

  await login();

  const created = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const doc = await API.post("/api/req-docs", { title: ${JSON.stringify(T0)}, content: ${JSON.stringify(V0)},
      format: "markdown", docType: "other", status: "draft", visibility: "team" });
    const id = doc.id;
    const base = { format: "markdown", docType: "other", forceVersion: true };
    await API.put("/api/req-docs/" + id, Object.assign({ title: ${JSON.stringify(T1)}, content: ${JSON.stringify(V1)} }, base));
    await API.put("/api/req-docs/" + id + "/publish", { published: true });
    await API.put("/api/req-docs/" + id, Object.assign({ title: ${JSON.stringify(T1)}, content: ${JSON.stringify(V2)} }, base));
    await API.put("/api/req-docs/" + id + "/visibility", { visibility: "personal", memberIds: [] });
    await API.put("/api/req-docs/" + id, Object.assign({ title: ${JSON.stringify(T1)}, content: ${JSON.stringify(V3)} }, base));
    return id;
  })()`);
  const DOC = created;
  assert(!!DOC, "样本文档已创建：" + DOC);

  const histRows = () => sql(`SELECT CONCAT(id, '|', version_no) FROM requirement_doc_history WHERE doc_id='${DOC}' ORDER BY version_no`).split("\n").filter(Boolean);
  let hrows = histRows();
  assert(hrows.length === 3, "3 次更新生成 3 个改前快照（实际 " + hrows.length + "）");
  const H = {};
  hrows.forEach(l => { const [id, no] = l.split("|"); H[no] = id; });

  console.log("\n[接口] 快照摘要按「相对上一版」落库");
  const s1 = sql(`SELECT COALESCE(summary,'NULL') FROM requirement_doc_history WHERE id='${H[1]}'`);
  const s2 = sql(`SELECT summary FROM requirement_doc_history WHERE id='${H[2]}'`);
  const s3 = sql(`SELECT summary FROM requirement_doc_history WHERE id='${H[3]}'`);
  assert(/"initial":true/.test(s1), "第 1 版摘要为 initial：" + s1);
  assert(/"title":\{"old":"E2E历史V2-原标题","new":"E2E历史V2-新标题"\}/.test(s2), "第 2 版摘要记录标题旧→新：" + s2.slice(0, 80));
  assert(/"body":\{"add":2,"mod":2,"del":1\}/.test(s2), "第 2 版正文计数 新增2 / 修改2 / 删除1：" + s2);
  assert(/"published":\{"old":false,"new":true\}/.test(s2), "第 2 版记录发布 草稿→已发布：" + s2);
  assert(/"body":\{"add":1,"mod":0,"del":0\}/.test(s3), "第 3 版正文计数 新增1：" + s3);
  assert(/"visibility":\{"old":"team","new":"personal"\}/.test(s3), "第 3 版记录可见范围 团队→仅自己：" + s3);

  console.log("\n[A] 列表：每版写清改了什么，首版是创建文档");
  await openRead(DOC);
  const listInfo = await evaluate(`(() => {
    const rows = {};
    [...document.querySelectorAll("#reqDocHistoryList .rh-vrow")].forEach(r => {
      rows[r.dataset.historyId] = {
        text: r.textContent.replace(/\\s+/g, " ").trim(),
        sum: (r.querySelector(".rh-vsum .t") || {}).textContent || "",
        add: (r.querySelector(".vdelta.add") || {}).textContent || "",
        mod: (r.querySelector(".vdelta.mod") || {}).textContent || "",
        del: (r.querySelector(".vdelta.del") || {}).textContent || "",
        pub: (r.querySelector(".vdelta.pub") || {}).textContent || "",
        meta: (r.querySelector(".rh-vmeta") || {}).textContent || "",
        hasMeta: !!r.querySelector(".rh-vmeta")
      };
    });
    return {
      rows,
      foot: (document.querySelector(".rh-vlist-foot") || {}).textContent || "",
      count: (document.getElementById("reqDocHistoryCount") || {}).textContent || ""
    };
  })()`);
  const r1 = listInfo.rows[H[1]] || {};
  const r2 = listInfo.rows[H[2]] || {};
  const r3 = listInfo.rows[H[3]] || {};
  assert(listInfo.count.indexOf("共 3 版") >= 0, "版本计数：共 3 版（实际 " + listInfo.count + "）");
  assert(listInfo.foot.indexOf("快照记录的是「保存前」的正文") >= 0, "底部说明快照存的是保存前正文");
  assert(r1.sum === "创建文档", "第 1 版摘要：创建文档（实际 " + r1.sum + "）");
  assert(!r1.add && !r1.mod && !r1.del && !r1.hasMeta, "创建文档不显示差异徽标");
  assert(r2.sum === "修改标题、正文", "第 2 版摘要：修改标题、正文，发布由独立徽标表达（实际 " + r2.sum + "）");
  assert(r2.add === "+2 段" && r2.mod === "~2 段" && r2.del === "−1 段", "第 2 版正文 delta：+2 ~2 −1（实际 " + [r2.add, r2.mod, r2.del].join(" / ") + "）");
  assert(r2.pub === "草稿 → 已发布", "第 2 版发布变化：草稿 → 已发布（实际 " + r2.pub + "）");
  assert(!r2.hasMeta, "第 2 版可见范围没变时不显示范围行");
  assert(r3.sum === "修改正文", "第 3 版摘要：修改正文，可见范围走独立旧→新行（实际 " + r3.sum + "）");
  assert(r3.add === "+1 段" && !r3.mod && !r3.del, "第 3 版正文 delta：+1 段");
  assert(r3.meta.indexOf("可见范围") >= 0 && r3.meta.indexOf("团队共享") >= 0 && r3.meta.indexOf("仅自己") >= 0,
    "第 3 版显示可见范围旧→新：" + r3.meta);
  await shot("list-1440");

  console.log("\n[B] 阅读态：本次更新摘要条 + 正文高亮");
  assert(await evaluate(`!!document.getElementById("reqDocHistoryUpd")`), "默认最新快照有「本次更新」摘要条");
  const upd3 = await evaluate(`(document.getElementById("reqDocHistoryUpd") || {}).textContent || ""`);
  assert(upd3.indexOf("本次更新") >= 0 && upd3.indexOf("新增 1 段") >= 0 && upd3.indexOf("仅自己") >= 0,
    "第 3 版摘要条含 正文新增1段 / 可见范围：" + upd3.replace(/\s+/g, " "));
  await evaluate(`(() => { document.querySelector('#reqDocHistoryList .rh-vrow[data-history-id="${H[2]}"]').click(); return true; })()`);
  await waitFor(`(() => { const n = document.querySelector("#reqDocHistoryReadBody .chg-note"); return !!n && n.textContent.indexOf("第 2 版") >= 0; })()`, "切到第 2 版阅读态", 15000);
  await sleep(300);
  const read2 = await evaluate(`(() => {
    const body = document.getElementById("reqDocHistoryReadBody");
    const upd = document.getElementById("reqDocHistoryUpd");
    const tool = document.getElementById("reqDocHistoryRTool");
    const legend = document.getElementById("reqDocHistoryLegend");
    const marks = sel => [...body.querySelectorAll(sel)].map(m => m.textContent);
    const note = (body.querySelector(".chg-note") || {}).textContent || "";
    return {
      upd: upd ? upd.textContent.replace(/\\s+/g, " ").trim() : "",
      tool: tool ? tool.innerHTML.length : 0,
      switchPressed: (document.getElementById("reqDocHistoryShowChg") || {}).getAttribute ? document.getElementById("reqDocHistoryShowChg").getAttribute("aria-pressed") : "",
      legend: legend ? legend.textContent : "",
      legends: [...document.querySelectorAll("#reqDocHistoryRTool .legend")].map(e => e.textContent.trim()),
      add: marks("mark.mk-add"),
      mod: marks("mark.mk-mod"),
      del: marks("del.mk-del"),
      delBlocks: body.querySelectorAll(".mk-del-block, tr.row-del").length,
      chgNow: (document.getElementById("reqDocHistoryChgNow") || {}).textContent || "",
      chgAll: (document.getElementById("reqDocHistoryChgAll") || {}).textContent || "",
      chgHidden: (document.querySelector("#reqDocHistoryRTool .rh-chg") || {}).hidden,
      note
    };
  })()`);
  assert(read2.upd.indexOf("标题") >= 0 && read2.upd.indexOf("E2E历史V2-原标题") >= 0 && read2.upd.indexOf("E2E历史V2-新标题") >= 0,
    "摘要条展示标题旧→新：" + read2.upd);
  assert(read2.upd.indexOf("新增 2 段") >= 0 && read2.upd.indexOf("修改 2 段") >= 0 && read2.upd.indexOf("删除 1 段") >= 0,
    "摘要条展示正文增/改/删：");
  assert(read2.upd.indexOf("草稿") >= 0 && read2.upd.indexOf("已发布") >= 0, "摘要条展示发布 草稿→已发布");
  assert(read2.switchPressed === "true", "「显示更改」默认打开");
  assert(read2.legend.indexOf("相对第 1 版") >= 0, "图例标明对比基准：相对第 1 版（实际 " + read2.legend + "）");
  assert(read2.legends.some(t => t.indexOf("新增") >= 0) && read2.legends.some(t => t.indexOf("修改") >= 0) && read2.legends.some(t => t.indexOf("删除") >= 0),
    "图例含 新增 / 修改 / 删除");
  assert(read2.add.some(t => t.indexOf("新增的独立段落") >= 0), "新增段落带 mk-add 高亮：" + read2.add.slice(0, 3).join(" | "));
  assert(read2.mod.some(t => t.indexOf("Brand New Line") >= 0) || read2.mod.length > 0, "修改内容带 mk-mod 高亮（" + read2.mod.length + " 处）");
  assert(read2.del.some(t => t.indexOf("这行会被整段删掉") >= 0) || read2.delBlocks > 0, "删除内容以删除样式标出：" + read2.del.join(" | "));
  assert([].concat(read2.mod, read2.add).some(t => t.indexOf("已改") >= 0), "表格改动单元格带高亮：" + [].concat(read2.mod, read2.add).filter(t => t.indexOf("已改") >= 0).join(" | "));
  assert(read2.chgHidden === false && Number(read2.chgAll) > 0, "变更计数显示：" + read2.chgNow + " / " + read2.chgAll);
  assert(read2.chgNow === "1", "初始变更序号为 1（实际 " + read2.chgNow + "）");
  assert(read2.note.indexOf("正在查看第 2 版") >= 0 && read2.note.indexOf("相对第 1 版共 " + read2.chgAll + " 处变更") >= 0,
    "页脚变更说明与计数一致：" + read2.note);
  await shot("read-1440-v2");

  console.log("\n[C] 显示更改开关");
  await evaluate(`(() => { document.getElementById("reqDocHistoryShowChg").click(); return true; })()`);
  await sleep(200);
  const offState = await evaluate(`(() => {
    const body = document.getElementById("reqDocHistoryReadBody");
    const mark = body.querySelector("mark.mk-add");
    const del = body.querySelector("del.mk-del");
    return {
      off: body.classList.contains("rh-chg-off"),
      pressed: document.getElementById("reqDocHistoryShowChg").getAttribute("aria-pressed"),
      markBg: mark ? getComputedStyle(mark).backgroundColor : "none",
      markShadow: mark ? getComputedStyle(mark).boxShadow : "none",
      delDisplay: del ? getComputedStyle(del).display : "none",
      prevDisabled: document.getElementById("reqDocHistoryChgPrev").disabled,
      nextDisabled: document.getElementById("reqDocHistoryChgNext").disabled
    };
  })()`);
  assert(offState.off, "关闭后正文加 rh-chg-off");
  assert(offState.pressed === "false", "开关 aria-pressed=false");
  assert(offState.markBg === "rgba(0, 0, 0, 0)" && offState.markShadow === "none", "关闭后新增/修改高亮底色去掉（" + offState.markBg + " / " + offState.markShadow + "）");
  assert(offState.delDisplay === "none", "关闭后删除片段隐藏（" + offState.delDisplay + "）");
  assert(offState.prevDisabled && offState.nextDisabled, "关闭后变更跳转按钮禁用");
  await shot("read-1440-off");
  await evaluate(`(() => { document.getElementById("reqDocHistoryShowChg").click(); return true; })()`);
  await sleep(200);
  const onState = await evaluate(`(() => {
    const body = document.getElementById("reqDocHistoryReadBody");
    const mark = body.querySelector("mark.mk-add");
    return {
      off: body.classList.contains("rh-chg-off"),
      pressed: document.getElementById("reqDocHistoryShowChg").getAttribute("aria-pressed"),
      markBg: mark ? getComputedStyle(mark).backgroundColor : "none",
      nextDisabled: document.getElementById("reqDocHistoryChgNext").disabled
    };
  })()`);
  assert(!onState.off && onState.pressed === "true", "再次打开后恢复显示更改");
  assert(onState.markBg !== "rgba(0, 0, 0, 0)", "再次打开后高亮底色恢复（" + onState.markBg + "）");
  assert(!onState.nextDisabled, "再次打开后下一处按钮可用");

  console.log("\n[D] 变更跳转与滚动同步");
  await evaluate(`(() => { document.getElementById("reqDocHistoryChgNext").click(); return true; })()`);
  await sleep(450);
  const afterNext = await evaluate(`(document.getElementById("reqDocHistoryChgNow") || {}).textContent || ""`);
  assert(afterNext === "2", "点下一处：1 → 2（实际 " + afterNext + "）");
  await evaluate(`(() => { document.getElementById("reqDocHistoryChgPrev").click(); return true; })()`);
  await sleep(450);
  const afterPrev = await evaluate(`(document.getElementById("reqDocHistoryChgNow") || {}).textContent || ""`);
  assert(afterPrev === "1", "点上一处：2 → 1（实际 " + afterPrev + "）");
  await sleep(800);
  await evaluate(`(() => { const sc = document.querySelector(".rh-read-main"); sc.scrollTop = 0; return true; })()`);
  await sleep(350);
  const atTop = await evaluate(`(document.getElementById("reqDocHistoryChgNow") || {}).textContent || ""`);
  assert(atTop === "1", "滚回顶部时序号同步回第一处（实际 " + atTop + "）");
  await evaluate(`(() => {
    const sc = document.querySelector(".rh-read-main");
    const second = document.querySelector('#reqDocHistoryReadBody [data-rh-chg="1"]');
    if(second){
      const r = second.getBoundingClientRect(), sr = sc.getBoundingClientRect();
      sc.scrollTop += r.top - sr.top - 40;
    }
    return true;
  })()`);
  await waitFor(`(document.getElementById("reqDocHistoryChgNow") || {}).textContent === document.getElementById("reqDocHistoryChgAll").textContent`, "滚动到第二处变更同步序号", 5000).catch(() => null);
  const afterScroll = await evaluate(`({ now: (document.getElementById("reqDocHistoryChgNow") || {}).textContent, all: (document.getElementById("reqDocHistoryChgAll") || {}).textContent })`);
  assert(afterScroll.all === "2" && afterScroll.now === afterScroll.all, "滚动到第二处时序号同步到最后一处（" + afterScroll.now + "/" + afterScroll.all + "）");

  console.log("\n[E] 首版快照：没有更早版本可对比");
  await openRead(DOC, H[1]);
  const v1 = await evaluate(`(() => ({
    hasUpd: !!document.getElementById("reqDocHistoryUpd"),
    diffHidden: (document.querySelector(".rtool-diff") || {}).hidden,
    hint: (document.querySelector(".rtool-hint") || {}).textContent || "",
    marks: document.querySelectorAll("#reqDocHistoryReadBody mark.mk-add, #reqDocHistoryReadBody mark.mk-mod, #reqDocHistoryReadBody del.mk-del").length,
    chgHidden: (document.querySelector("#reqDocHistoryRTool .rh-chg") || {}).hidden,
    note: (document.querySelector("#reqDocHistoryReadBody .chg-note") || {}).textContent || "",
    h1: (document.querySelector("#reqDocHistoryReadBody h1") || {}).textContent || ""
  }))()`);
  assert(!v1.hasUpd, "首版不显示本次更新摘要条");
  assert(v1.diffHidden === true, "首版不显示显示更改开关与图例");
  assert(v1.hint.indexOf("最初快照") >= 0 && v1.hint.indexOf("没有更早版本") >= 0, "首版提示没有更早版本：" + v1.hint);
  assert(v1.marks === 0, "首版正文不标变更（实际 " + v1.marks + "）");
  assert(v1.chgHidden === true, "首版不显示变更跳转");
  assert(v1.note.indexOf("文档创建时的快照") >= 0, "首版页脚说明创建时快照：" + v1.note);
  assert(v1.h1 === "第一标题", "首版正文正常渲染标题");
  await shot("read-1440-v1");

  console.log("\n[G] 对比模式仍可用；恢复留档带原因");
  await evaluate(`(() => { document.querySelector('#reqDocHistoryModeSeg button[data-rh-mode="compare"]').click(); return true; })()`);
  await waitFor(`(() => { const s = document.getElementById("reqDocHistoryDiffShell"); return s && !s.hidden && document.querySelectorAll("#reqDocHistoryDiff .rh-drow").length > 0; })()`, "对比模式渲染", 15000);
  const cmp = await evaluate(`({ readHidden: document.getElementById("reqDocHistoryRead").hidden, rows: document.querySelectorAll("#reqDocHistoryDiff .rh-drow").length, stats: (document.getElementById("reqDocHistoryStats") || {}).textContent || "" })`);
  assert(cmp.readHidden === true && cmp.rows > 0, "切到对比模式仍渲染逐行差异（" + cmp.rows + " 行）");
  assert(cmp.stats.replace(/\s+/g, "").length > 0, "对比统计有内容：" + cmp.stats);
  const restored = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    await API.post("/api/req-docs/${DOC}/restore", { historyId: "${H[1]}" });
    return true;
  })()`);
  assert(restored === true, "恢复第 1 版成功");
  const s4 = sql(`SELECT summary FROM requirement_doc_history WHERE doc_id='${DOC}' ORDER BY version_no DESC LIMIT 1`);
  assert(/"reason":"restore"/.test(s4), "恢复前的当前正文留档并带恢复原因：" + s4);
  await call("Page.navigate", { url: BASE + "/#/requirements" });
  await waitFor(`document.body.dataset.view !== "dochistory"`, "离开历史页", 15000);
  await openRead(DOC);
  const newest = await evaluate(`(() => {
    const r = document.querySelector("#reqDocHistoryList .rh-vrow");
    return r ? r.textContent.replace(/\\s+/g, " ").trim() : "";
  })()`);
  assert(newest.indexOf("第 4 版") >= 0 && newest.indexOf("恢复前留档") >= 0, "列表最新行标出恢复前留档：" + newest);
  assert(await evaluate(`!!document.querySelector("#reqDocHistoryList .rh-vrow .dim")`), "恢复留档行带原因说明");

  console.log("\n[F] 存量快照降级：无摘要仍可看正文变更");
  const L = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const c0 = "# 旧文档标题\\n\\n保留段落。\\n\\n旧的第二段。\\n";
    const c1 = "# 旧文档标题\\n\\n保留段落。\\n\\n新的第二段内容。\\n";
    const c2 = c1 + "\\n再加一段。\\n";
    const doc = await API.post("/api/req-docs", { title: "${T_PREFIX}-存量", content: c0,
      format: "markdown", docType: "other", status: "draft", visibility: "team" });
    const base = { format: "markdown", docType: "other", forceVersion: true };
    await API.put("/api/req-docs/" + doc.id, Object.assign({ title: "${T_PREFIX}-存量", content: c1 }, base));
    await API.put("/api/req-docs/" + doc.id, Object.assign({ title: "${T_PREFIX}-存量", content: c2 }, base));
    return doc.id;
  })()`);
  assert(!!L, "存量样本文档已创建");
  sql(`UPDATE requirement_doc_history SET summary=NULL, visibility=NULL, published=NULL WHERE doc_id='${L}'`);
  const lrows = sql(`SELECT CONCAT(id, '|', version_no) FROM requirement_doc_history WHERE doc_id='${L}' ORDER BY version_no`).split("\n").filter(Boolean);
  const lh = {};
  lrows.forEach(l => { const [id, no] = l.split("|"); lh[no] = id; });
  await openRead(L, lh[2]);
  const leg = await evaluate(`(() => ({
    list: [...document.querySelectorAll("#reqDocHistoryList .rh-vsum")].map(e => e.textContent.replace(/\\s+/g, " ").trim()),
    hasUpd: !!document.getElementById("reqDocHistoryUpd"),
    marks: document.querySelectorAll("#reqDocHistoryReadBody mark.mk-add, #reqDocHistoryReadBody mark.mk-mod, #reqDocHistoryReadBody del.mk-del").length,
    chgAll: (document.getElementById("reqDocHistoryChgAll") || {}).textContent || "",
    chgHidden: (document.querySelector("#reqDocHistoryRTool .rh-chg") || {}).hidden,
    toolVisible: !document.querySelector(".rtool-diff").hidden
  }))()`);
  assert(leg.list.some(t => t.indexOf("正文更新") >= 0 && t.indexOf("未记录摘要") >= 0), "无摘要快照降级为「正文更新 · 未记录摘要」：" + leg.list.join(" | "));
  assert(!leg.hasUpd, "无摘要快照不显示摘要条");
  assert(leg.toolVisible && leg.marks > 0 && !leg.chgHidden, "无摘要仍按相邻快照正文标出变更（" + leg.marks + " 处标记，" + leg.chgAll + " 处变更）");

  console.log("\n[H] 390 窄屏：不横向溢出");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await openRead(DOC, H[2]);
  await sleep(350);
  const mob = await evaluate(`(() => {
    const body = document.getElementById("reqDocHistoryReadBody");
    const rtool = document.getElementById("reqDocHistoryRTool");
    const upd = document.getElementById("reqDocHistoryUpd");
    return {
      sw: document.documentElement.scrollWidth, iw: window.innerWidth,
      rtool: !!rtool && rtool.getBoundingClientRect().width <= window.innerWidth,
      upd: !!upd && upd.getBoundingClientRect().width <= window.innerWidth,
      marks: body ? body.querySelectorAll("mark.mk-add, mark.mk-mod, del.mk-del").length : 0,
      rtoolW: rtool ? Math.round(rtool.getBoundingClientRect().width) : 0,
      docW: body ? Math.round(body.getBoundingClientRect().width) : 0
    };
  })()`);
  assert(mob.sw <= mob.iw + 1, "390 无横向溢出（" + mob.sw + "/" + mob.iw + "）");
  assert(mob.rtool, "390 工具条不超出视口（" + mob.rtoolW + "px）");
  assert(mob.upd, "390 摘要条不超出视口");
  assert(mob.marks > 0, "390 正文高亮仍在（" + mob.marks + " 处）");
  await shot("read-390");
  await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  console.log("\n[I] 收尾：清掉测试数据");
  wipeDocs();
  assert(testDocIds().length === 0, "测试文档无残留");

  const realErrors = cdp.errors.filter(e => !/ResizeObserver/.test(e));
  console.log("\n页面错误：" + (realErrors.length ? "\n  " + realErrors.join("\n  ") : "无"));
  console.log("HTTP 错误：" + (cdp.netErrors.length ? "\n  " + cdp.netErrors.slice(0, 8).join("\n  ") : "无"));
  if(realErrors.length) failed += realErrors.length;
}catch(e){
  failed++;
  console.log("\n套件异常：" + e.message);
}finally{
  try{ proc.kill(); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
}

console.log(failed ? `\ndoc-history-v2: FAIL（${failed}）` : "\ndoc-history-v2: ok");
process.exit(failed ? 1 : 0);
