/* 文档阅读页左侧目录：打开文档自动折叠到当前路径 + 底部「全部展开 / 全部收起」。
 * 数据：E2Ews01 + E2Eu01，自建 2 个项目 / 3 个分类 / 5 篇文档，按精确 ID 清理。
 * 运行前需 8081 预览 + 8080 后端在线。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const PJA = "E2EpjFoldA";
const PJB = "E2EpjFoldB";
const CAT1 = "E2EcatFold1";
const CAT2 = "E2EcatFold2";
const CAT3 = "E2EcatFold3";
const D1 = "E2EdocFold1";
const D1K = "E2EdocFold1kid";
const D2 = "E2EdocFold2";
const D3 = "E2EdocFold3";
const D4 = "E2EdocFoldB1";
const DS = "E2EdocFoldSpace";
const LONG = Array.from({ length: 20 }, (_, i) => "E2EdocFoldL" + String(i + 1).padStart(2, "0"));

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
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" "));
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

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9474);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-tree-fold-"));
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
  const out = "/tmp/hg-doc-tree-fold-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};

function wipeFixtures(){
  sql(`DELETE FROM requirement_doc WHERE id IN ('${D1}','${D1K}','${D2}','${D3}','${D4}','${DS}') OR id LIKE 'E2EdocFoldL%'`);
  sql(`DELETE FROM doc_category WHERE id IN ('${CAT1}','${CAT2}','${CAT3}')`);
  sql(`DELETE FROM project_member WHERE project_id IN ('${PJA}','${PJB}')`);
  sql(`DELETE FROM work_activity WHERE workspace_id='${WS}' AND entity_id IN ('${D1}','${D1K}','${D2}','${D3}','${D4}','${DS}','${PJA}','${PJB}')`);
  sql(`DELETE FROM requirement WHERE id IN ('${PJA}','${PJB}')`);
}

function seedFixtures(){
  sql(`INSERT INTO requirement (id, workspace_id, name, status, release_check_policy, owner_user_id, sort_order)
       VALUES ('${PJA}', '${WS}', 'E2E折叠项目A', 'active', 'standard', 'E2Eu01', 98),
              ('${PJB}', '${WS}', 'E2E折叠项目B', 'active', 'standard', 'E2Eu01', 99)`);
  sql(`INSERT INTO project_member (workspace_id, project_id, user_id, access)
       VALUES ('${WS}', '${PJA}', 'E2Eu01', 'write'), ('${WS}', '${PJB}', 'E2Eu01', 'write')`);
  sql(`INSERT INTO doc_category (id, workspace_id, req_id, parent_id, name, sort_order)
       VALUES ('${CAT1}', '${WS}', '${PJA}', '', 'E2E规划', 0),
              ('${CAT2}', '${WS}', '${PJA}', '${CAT1}', 'E2E细节', 0),
              ('${CAT3}', '${WS}', '${PJA}', '', 'E2E其它', 1)`);
  const doc = (id, reqId, catId, title, parentId) => {
    const reqSql = reqId ? `'${reqId}'` : "NULL";
    sql(`INSERT INTO requirement_doc (id, workspace_id, req_id, category_id, parent_id, title, doc_type, content, format,
           content_brief, status, published_at, visibility, owner, owner_user_id)
         VALUES ('${id}', '${WS}', ${reqSql}, ${catId ? `'${catId}'` : "NULL"}, ${parentId ? `'${parentId}'` : "NULL"},
           '${title}', 'technical', '# ${title}\n\n正文。', 'markdown', '${title}', 'active', NOW(), 'team', 'e2eowner', 'E2Eu01')`);
  };
  doc(D1, PJA, CAT1, "E2E父文档", null);
  doc(D1K, PJA, CAT1, "E2E子文档", D1);
  doc(D2, PJA, CAT2, "E2E细节文档", null);
  doc(D3, PJA, CAT3, "E2E其它文档", null);
  doc(D4, PJB, null, "E2E项目B文档", null);
  doc(DS, null, null, "E2E空间文档", null);
  /* 长列表：验证目录滚动时底部工具条吸附 */
  LONG.forEach(function(id, i){ doc(id, PJA, CAT3, "E2E长列表" + String(i + 1).padStart(2, "0"), null); });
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
  const openDoc = async id => {
    await evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await waitFor(`(() => { const n = document.querySelector('#reqDocSplitTree .rs-node.active'); return !!n && n.textContent.indexOf("E2E") >= 0; })()`, "左树选中文档", 25000);
    await waitFor(`!!document.querySelector('#reqDocTreeFoot')`, "目录底部工具条", 10000);
  };
  const treeState = () => evaluate(`(() => {
    const box = document.getElementById("reqDocSplitTree");
    const vis = el => !!el && el.getClientRects().length > 0;
    const groups = Array.prototype.map.call(box.querySelectorAll(".rs-proj"), p => ({
      name: p.querySelector(".rp-name").textContent.trim(),
      collapsed: p.classList.contains("collapsed"),
      visible: vis(p)
    }));
    /* 折叠只靠 CSS 隐藏，DOM 里仍在；统计一律按可见行 */
    const cats = Array.prototype.filter.call(box.querySelectorAll(".rs-cat"), vis).map(c => c.textContent.trim());
    const docs = Array.prototype.filter.call(box.querySelectorAll(".rs-node"), vis)
      .map(n => n.querySelector(".rs-title").textContent.trim());
    /* 底部控制条已挪出滚动容器，作为面板的兄弟节点，不再随列表滚走或压行 */
    const foot = document.getElementById("reqDocTreeFoot");
    return { groups, cats, docs, foot: vis(foot),
      footButtons: foot ? Array.prototype.map.call(foot.querySelectorAll("button"), b => b.textContent.trim()) : [] };
  })()`);
  const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);

  console.log("文档左树折叠端到端验证\n  地址：" + BASE);
  await call("Page.navigate", { url: BASE + "/login.html" });
  await login();

  console.log("\n[A] 打开文档自动折叠到当前路径");
  await openDoc(D1K);
  const auto = await treeState();
  const gA = auto.groups.find(g => g.name === "E2E折叠项目A");
  const gB = auto.groups.find(g => g.name === "E2E折叠项目B");
  const gS = auto.groups.find(g => g.name === "空间文档");
  assert(!!gA && !gA.collapsed, "当前项目保持展开");
  assert(!!gB && gB.collapsed && !!gS && gS.collapsed, "其它项目与空间文档自动收起");
  assert(auto.cats.some(t => t.indexOf("E2E规划") >= 0), "当前文档的分类链展开");
  assert(auto.cats.some(t => t.indexOf("E2E细节") >= 0) && auto.cats.some(t => t.indexOf("E2E其它") >= 0), "其它分类保留收起行（可再展开）");
  assert(auto.docs.some(t => t.indexOf("E2E父文档") >= 0) && auto.docs.some(t => t.indexOf("E2E子文档") >= 0), "当前文档与上级文档可见");
  assert(!auto.docs.some(t => t.indexOf("E2E细节文档") >= 0) && !auto.docs.some(t => t.indexOf("E2E其它文档") >= 0), "非当前路径文档收起");
  assert(auto.foot && auto.footButtons.join("|") === "全部展开|全部收起", "目录底部有「全部展开 / 全部收起」");
  await shot("auto-focus");

  console.log("\n[B] 全部展开");
  await click("[data-rs-expand-all]");
  await waitFor(`(() => { const f = document.getElementById("reqDocTreeFoot");
    return document.querySelectorAll(".rs-tree-foot").length === 1 && !!f && f.getClientRects().length > 0
      && [...document.querySelectorAll('#reqDocSplitTree .rs-node')].filter(n => n.getClientRects().length).length >= 5; })()`, "全部文档行展开", 5000);
  const all = await treeState();
  const FIXTURES = ["E2E父文档", "E2E子文档", "E2E细节文档", "E2E其它文档", "E2E项目B文档"];
  assert(all.groups.every(g => !g.collapsed), "所有项目分组展开");
  assert(all.cats.some(t => t.indexOf("E2E规划") >= 0) && all.cats.some(t => t.indexOf("E2E细节") >= 0)
    && all.cats.some(t => t.indexOf("E2E其它") >= 0), "所有分类展开");
  assert(FIXTURES.every(t => all.docs.some(d => d.indexOf(t) >= 0)), "5 篇测试文档全部可见（可见 " + all.docs.length + "）");
  await shot("expand-all");

  console.log("\n[C] 全部收起");
  await click("[data-rs-collapse-all]");
  await waitFor(`[...document.querySelectorAll('#reqDocSplitTree .rs-node')].every(n => !n.getClientRects().length)`, "收起到项目层", 5000);
  const collapsed = await treeState();
  /* 工作区里可能还有其它 E2E 遗留项目分组，只要求当前渲染出的分组全部收起 */
  assert(collapsed.groups.every(g => g.collapsed)
    && ["E2E折叠项目A", "E2E折叠项目B", "空间文档"].every(n => collapsed.groups.some(g => g.name === n)),
    "所有项目分组收起（" + JSON.stringify(collapsed.groups) + "）");
  assert(collapsed.cats.length === 0 && collapsed.docs.length === 0, "分类与文档行全部隐藏");
  assert(collapsed.foot, "收起后底部工具条仍可见");
  await shot("collapse-all");

  console.log("\n[D] 切换到其它项目的文档，再次自动折叠到新路径");
  await click("[data-rs-expand-all]");
  await waitFor(`[...document.querySelectorAll('#reqDocSplitTree .rs-node')].filter(n => n.getClientRects().length).length >= 5`, "再次全部展开", 5000);
  await click(`[data-rs-doc="${D4}"]`);
  await waitFor(`(() => { const n = document.querySelector('#reqDocSplitTree .rs-node.active'); return !!n && n.textContent.indexOf("E2E项目B文档") >= 0; })()`, "切换文档", 20000);
  const switched = await treeState();
  const sA = switched.groups.find(g => g.name === "E2E折叠项目A");
  const sB = switched.groups.find(g => g.name === "E2E折叠项目B");
  assert(!!sB && !sB.collapsed && !!sA && sA.collapsed, "切换到项目 B 后只展开 B");
  assert(switched.docs.length === 1 && switched.docs[0].indexOf("E2E项目B文档") >= 0, "只留下项目 B 的当前文档");
  assert(switched.cats.length === 0, "项目 A 的分类全部收起");
  await shot("switch-doc");

  console.log("\n[F] 长目录滚动时底部工具条不遮挡列表");
  await click("[data-rs-expand-all]");
  await waitFor(`[...document.querySelectorAll('#reqDocSplitTree .rs-node')].filter(n => n.getClientRects().length).length >= 20`, "长目录展开", 5000);
  const footLayout = await evaluate(`(async () => {
    const box = document.getElementById("reqDocSplitTree");
    const foot = document.getElementById("reqDocTreeFoot");
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const rowEdges = () => {
      const rows = [...box.querySelectorAll(".rs-node")].filter(n => n.getClientRects().length);
      if (!rows.length) return { firstTop: 1e9, firstBottom: 1e9, lastBottom: 0 };
      const first = rows[0].getBoundingClientRect();
      const last = rows[rows.length - 1].getBoundingClientRect();
      return { firstTop: first.top, firstBottom: first.bottom, lastBottom: last.bottom };
    };
    box.scrollTop = 0; await frame();
    const b0 = box.getBoundingClientRect(), f0 = foot.getBoundingClientRect();
    const topEdges = rowEdges();
    box.scrollTop = box.scrollHeight; await frame();
    const b1 = box.getBoundingClientRect(), f1 = foot.getBoundingClientRect();
    const bottomEdges = rowEdges();
    return {
      overflows: box.scrollHeight > box.clientHeight + 20,
      outsideBox: !box.contains(foot),
      siblingOfTree: foot.previousElementSibling === box,
      footVisible: f0.height > 0 && f1.height > 0,
      belowBoxTop: f0.top >= b0.bottom - 1 && f1.top >= b1.bottom - 1,
      rowNotUnderFoot: bottomEdges.lastBottom <= b1.bottom + 1,
      topRowInside: topEdges.firstTop >= b0.top - 1 && topEdges.firstBottom <= b0.bottom + 1
    };
  })()`);
  assert(footLayout.overflows, "目录内容超过可视高度");
  assert(footLayout.outsideBox && footLayout.siblingOfTree, "底部工具条已移出滚动容器（作为列表的兄弟节点）");
  assert(footLayout.footVisible && footLayout.belowBoxTop, "滚到顶部/底部时工具条都在列表下方完整可见");
  assert(footLayout.topRowInside && footLayout.rowNotUnderFoot, "列表行不被工具条遮挡：" + JSON.stringify(footLayout));
  await shot("sticky-scroll");

  console.log("\n[G] 空间级文档不被同组误收");
  await click("[data-rs-expand-all]");
  await waitFor(`[...document.querySelectorAll('#reqDocSplitTree .rs-node')].filter(n => n.getClientRects().length).length >= 20`, "再次全部展开", 5000);
  await click(`[data-rs-doc="${DS}"]`);
  await waitFor(`(() => { const n = document.querySelector('#reqDocSplitTree .rs-node.active'); return !!n && n.textContent.indexOf("E2E空间文档") >= 0; })()`, "切换到空间文档", 20000);
  const spaceState = await treeState();
  const spA = spaceState.groups.find(g => g.name === "E2E折叠项目A");
  const spB = spaceState.groups.find(g => g.name === "E2E折叠项目B");
  const spS = spaceState.groups.find(g => g.name === "空间文档");
  assert(!!spS && !spS.collapsed, "空间文档分组保持展开");
  assert(!!spA && spA.collapsed && !!spB && spB.collapsed, "项目分组全部收起");
  assert(spaceState.docs.some(t => t.indexOf("E2E空间文档") >= 0)
    && !spaceState.docs.some(t => /E2E父文档|E2E细节文档|E2E其它文档|E2E项目B文档|E2E长列表/.test(t)), "只显示空间级文档");
  assert(spaceState.cats.length === 0, "项目分类全部收起");
  await shot("space-doc");

  console.log("\n[H] 重复点击当前文档不抢回手动展开");
  await click("[data-rs-expand-all]");
  await waitFor(`[...document.querySelectorAll('#reqDocSplitTree .rs-node')].filter(n => n.getClientRects().length).length >= 20`, "展开后准备重复点击", 5000);
  await click(`[data-rs-doc="${DS}"]`);
  await sleep(600);
  const again = await treeState();
  assert(again.groups.every(g => !g.collapsed), "重复点当前文档后分组仍保持展开");
  assert(again.docs.length >= 20, "重复点当前文档后文档行未被收起（可见 " + again.docs.length + "）");

  console.log("\n[E] 390 窄屏");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call("Page.navigate", { url: BASE + "/" });
  await waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && rt.reqsLoaded; })`, "390 初始化", 20000);
  await openDoc(D1K);
  assert(await evaluate(`(() => { const f = document.getElementById("reqDocTreeFoot"); const box = document.getElementById("reqDocSplitTree");
    return !!f && !!box && !box.contains(f); })()`), "390 底部工具条在列表之外");
  assert(await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`), "390 无横向溢出");
  await shot("mobile-390");

  await sleep(300);
  const errors = cdp.errors.filter(e => !/favicon/.test(e));
  assert(errors.length === 0, "无页面异常/控制台错误" + (errors.length ? "：" + errors.join(" | ") : ""));

  console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
}catch(e){
  failed++;
  console.error("E2E 异常：" + (e && e.message));
  try{ await shot("failure"); }catch(_){}
}finally{
  try{ proc.kill("SIGTERM"); }catch(e){}
  try{ wipeFixtures(); }catch(e){ console.error("清理失败：" + e.message); }
  process.exitCode = failed ? 1 : 0;
}
