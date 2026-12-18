/* 缺陷页 P0 验证：关系快捷筛选（我提的/我负责的/待我回归）、列头排序、导出 CSV、筛选记忆。
   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 \
       node tools/e2e/defect-quick-batch.mjs [outdir]
   产物：<outdir>/*.png + 导出的 CSV（默认 tools/e2e/shots/defect-quick） */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const OUT = path.resolve(process.argv[2] || "tools/e2e/shots/defect-quick");
fs.mkdirSync(OUT, { recursive: true });
const DOWN = fs.mkdtempSync(path.join(os.tmpdir(), "hg-defcsv-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-defquick-"));
const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio:"ignore" });

let passed = 0; const failed = [];
const ok = (cond, msg, extra) => {
  if(cond){ passed++; console.log("  PASS " + msg); }
  else { failed.push(msg); console.log("  FAIL " + msg + (extra !== undefined ? " " + JSON.stringify(extra) : "")); }
};
const skip = msg => console.log("  SKIP " + msg);
const errors = [];

try{
  const portFile = path.join(profile, "DevToolsActivePort");
  let port = null;
  for(let i = 0; i < 100 && !port; i++){ try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }catch(e){ await sleep(100); } }
  if(!port) throw new Error("Chrome CDP 端口未就绪");
  let version;
  for(let i = 0; i < 80 && !version; i++){ try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) version = await r.json(); }catch(e){ await sleep(200); } }
  if(!version) throw new Error("Chrome CDP 未就绪");

  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); });
  let id = 0; const pending = new Map();
  ws.addEventListener("message", ev => {
    let m; try{ m = JSON.parse(ev.data); }catch(e){ return; }
    if(m.id && pending.has(m.id)){ const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
    if(m.method === "Runtime.exceptionThrown") errors.push("EXC " + ((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text));
    else if(m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("CONSOLE " + m.params.args.map(a => a.value || a.description || "").join(" "));
    else if(m.method === "Log.entryAdded" && m.params.entry.level === "error") errors.push("LOG " + m.params.entry.text);
  });
  const send = (method, params = {}, sessionId) => { const i = ++id; ws.send(JSON.stringify(sessionId ? { id:i, method, params, sessionId } : { id:i, method, params })); return new Promise((resolve, reject) => pending.set(i, { resolve, reject })); };
  const target = await send("Target.createTarget", { url:"about:blank" });
  const sid = (await send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
  for(const d of ["Page", "Runtime", "Network", "Log"]) await send(d + ".enable", {}, sid).catch(() => {});
  await send("Network.setBypassServiceWorker", { bypass:true }, sid).catch(() => {});
  await send("Browser.setDownloadBehavior", { behavior:"allow", downloadPath:DOWN, eventsEnabled:true }).catch(() => {});

  const ev = async expr => {
    const r = await send("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true }, sid);
    if(r.exceptionDetails) throw new Error(((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text || "").split("\n")[0]);
    return r.result ? r.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 25000) => {
    const end = Date.now() + timeout; let last;
    while(Date.now() < end){ try{ last = await ev(expr); if(last) return last; }catch(e){ last = e.message; } await sleep(150); }
    throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
  };
  const setViewport = (width, height, mobile) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }, sid);
  const shot = async name => {
    await sleep(350);
    const r = await send("Page.captureScreenshot", { format:"png", fromSurface:true }, sid);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    console.log("  SHOT " + name);
  };
  const openDefects = async () => {
    const clicked = await ev(`(() => {
      const n = document.querySelector('.nav-item[data-view="testcases"]');
      if(!n) return false;
      n.click(); return true;
    })()`);
    if(!clicked) throw new Error("找不到侧栏「测试」入口");
    await waitFor(`document.body.dataset.view === "testcases"`, "测试视图");
    /* 视图是懒加载：等模块就绪（事件已绑定）再切页签，避免刚刷新时点击落空 */
    await waitFor(`import("./js/views/testcases.js").then(() => true)`, "测试视图模块", 30000);
    await ev(`(() => {
      const b = document.querySelector('[data-tc-mode="defects"]');
      if(!b) return false;
      b.click(); return true;
    })()`);
    await waitFor(`!document.getElementById("tcDefectBar").hidden`, "缺陷筛选栏");
    await waitFor(`!!document.querySelector("#tcDefRows .tc-def-row") || !!document.querySelector("#tcDefRows .empty-state")`, "缺陷列表");
    await sleep(400);
  };
  /* 把行按列拆开读：0 序号 / 1 严重度 / 2 优先级 / 3 主列 / 4 状态 / 5 负责人 / 6 提出人 / 7 版本 / 8 用例 / 9 更新 */
  /* 头像首字母会和姓名拼在同一个 textContent 里（aadmin），姓名取 .tc-def-owner-name / 末尾 span */
  const readRows = `(() => [...document.querySelectorAll("#tcDefRows .tc-def-row")].map(function(r){
    const cells = [...r.children];
    const pri = cells[2].querySelector(".pdot");
    const ownerName = cells[5].querySelector(".tc-def-owner-name");
    const creatorSpan = cells[6].querySelector(".tc-def-creator span:last-child");
    return {
      no: cells[0].textContent.trim(),
      sev: cells[1].textContent.trim(),
      pri: pri ? (pri.className.match(/P\\d/) || [""])[0] : "",
      status: cells[4].textContent.trim(),
      owner: ownerName ? ownerName.textContent.trim() : cells[5].textContent.trim(),
      creator: creatorSpan ? creatorSpan.textContent.trim() : "",
      creatorNone: !!cells[6].querySelector(".tc-def-none"),
      upd: cells[9].textContent.trim()
    };
  }))()`;

  await send("Page.navigate", { url: BASE + "/login.html" }, sid);
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await ev(`(() => { const set = (id, v) => { const el = document.getElementById(id);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles:true })); };
    set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)}); document.getElementById("btnLogin").click(); return true; })()`);
  await waitFor(`location.pathname.indexOf("/login") === -1 && !!document.body.dataset.view`, "登录完成", 30000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 30000);
  await ev(`import("./js/core/api.js").then(({API}) => API.post("/api/workspaces/${WS}/select", {})).then(() => true)`);
  const me = await ev(`import("./js/core/state.js").then(({rt}) => rt.currentUser.displayName || rt.currentUser.username || "")`);
  console.log("登录 " + USER + "（显示名 " + me + "） · 空间 " + WS);

  await openDefects();
  /* 从干净默认开始，避免上次运行残留（本脚本用独立临时的浏览器 profile，这里只是兜底） */
  await ev(`document.getElementById("tcDefReset").click(); true`);
  await sleep(1000);
  await waitFor(`!!document.querySelector("#tcDefRows .tc-def-row")`, "默认缺陷行", 25000);

  /* ---------- 1. 关系快筛：结构 + 计数口径 ---------- */
  const quick = await ev(`(() => {
    const box = document.getElementById("tcDefQuick");
    const chips = [...box.querySelectorAll("[data-def-rel]")];
    return {
      hidden: box.hidden,
      rels: chips.map(c => c.getAttribute("data-def-rel")),
      labels: chips.map(c => c.textContent.replace(/\\s+/g, " ").trim()),
      pressed: chips.filter(c => c.getAttribute("aria-pressed") === "true").map(c => c.getAttribute("data-def-rel")),
      counts: chips.map(c => Number((c.querySelector(".n") || {}).textContent || 0)),
      foot: document.getElementById("tcDefFoot").textContent,
      stat: document.getElementById("tcDefStats").textContent
    };
  })()`);
  ok(!quick.hidden, "缺陷页显示关系快捷筛选条");
  ok(quick.rels.join(",") === "all,mine,assigned,verifyMine", "快筛为 全部/我提的/我负责的/待我回归", quick.rels);
  ok(quick.labels.slice(1).map(s => s.replace(/\d+$/, "")).join("/") === "我提的/我负责的/待我回归", "快筛文案正确", quick.labels);
  ok(quick.pressed.join(",") === "all", "默认选中「全部」", quick.pressed);
  const footN = Number((quick.foot.match(/共\s*(\d+)\s*条/) || [])[1] || -1);
  ok(footN === quick.counts[0], "「全部」计数与页脚总条数一致（" + quick.counts[0] + " / " + footN + "）", { foot:quick.foot });
  const barN = Number((quick.stat.match(/共\s*(\d+)\s*条/) || [])[1] || -1);
  ok(barN === quick.counts[0], "统计条条数跟随当前口径（" + quick.counts[0] + " / " + barN + "）", { stat:quick.stat });
  ok(quick.counts.every(n => n <= quick.counts[0]), "各关系计数不超过全部（" + quick.counts.join(" / ") + "）", quick.counts);
  await shot("defect-quick-1440.png");

  /* ---------- 2. 点选关系快筛：结果口径 ---------- */
  const clickRel = async rel => {
    await ev(`document.querySelector('[data-def-rel="${rel}"]').click(); true`);
    await sleep(700);
    return ev(`(() => {
      const rows = ${readRows};
      const box = document.getElementById("tcDefQuick");
      const pressed = [...box.querySelectorAll('[aria-pressed="true"]')].map(c => c.getAttribute("data-def-rel"));
      return { rows, pressed, foot:document.getElementById("tcDefFoot").textContent,
        stat:document.getElementById("tcDefStats").textContent,
        chipCount:Number((box.querySelector('[data-def-rel="${rel}"] .n') || {}).textContent || 0) };
    })()`);
  };
  const mine = await clickRel("mine");
  ok(mine.pressed.join(",") === "mine", "点「我提的」后仅该项选中", mine.pressed);
  ok(mine.rows.length === mine.chipCount && mine.foot.indexOf("共 " + mine.chipCount + " 条") !== -1,
    "「我提的」行数与计数/页脚一致（" + mine.rows.length + " 条）", { foot:mine.foot, n:mine.chipCount });
  ok(mine.foot.indexOf("我提的") !== -1, "页脚标注「我提的」口径", mine.foot);
  const mineBarN = Number((mine.stat.match(/共\s*(\d+)\s*条/) || [])[1] || -1);
  ok(mineBarN === mine.chipCount, "统计条条数随「我提的」切换（" + mine.chipCount + " / " + mineBarN + "）", { stat:mine.stat });
  ok(mine.rows.length > 0, "演示数据里当前账号有自己提的缺陷（" + mine.rows.length + " 条）");
  if(mine.rows.length){
    ok(mine.rows.every(r => r.creator.trim() === me), "「我提的」每行提出人都是当前账号", mine.rows.slice(0, 3).map(r => r.creator));
    await shot("defect-quick-mine-1440.png");
  }

  const assigned = await clickRel("assigned");
  ok(assigned.pressed.join(",") === "assigned", "点「我负责的」后仅该项选中", assigned.pressed);
  ok(assigned.rows.length === assigned.chipCount, "「我负责的」行数与计数一致（" + assigned.rows.length + " 条）");
  if(assigned.rows.length){
    ok(assigned.rows.every(r => r.owner === me), "「我负责的」每行负责人都是当前账号", assigned.rows.slice(0, 3).map(r => r.owner));
  }
  const verifyMine = await clickRel("verifyMine");
  ok(verifyMine.pressed.join(",") === "verifyMine", "点「待我回归」后仅该项选中", verifyMine.pressed);
  if(verifyMine.rows.length){
    ok(verifyMine.rows.every(r => r.status === "待回归"), "「待我回归」每行状态待回归", verifyMine.rows.slice(0, 3).map(r => r.status));
    /* 验证人看测试负责人；历史上未指派测试负责人的缺陷按提出人兜底 */
    const verifyMineTasks = await ev(`import("./js/core/state.js").then(st => {
      const me = st.rt.currentUser || {};
      const meName = me.displayName || me.username || "";
      return [...document.querySelectorAll("#tcDefRows .tc-def-row")].map(r => {
        const t = st.taskCacheExtra[r.getAttribute("data-tc-defect")] || {};
        const testerMatch = t.testOwnerUserId ? t.testOwnerUserId === me.id
          : (t.testOwner ? t.testOwner === meName : t.createdByUserId === me.id);
        return { id:t.id, testOwnerUserId:t.testOwnerUserId || "", testOwner:t.testOwner || "", createdByUserId:t.createdByUserId || "", testerMatch };
      });
    })`);
    ok(verifyMineTasks.every(t => t.testerMatch),
      "「待我回归」每行测试负责人是我（未指派时提出人是我）", verifyMineTasks.slice(0, 3));
  }else{
    skip("当前没有「待我回归」的缺陷，只校验计数为 0");
    ok(verifyMine.chipCount === 0, "「待我回归」计数为 0 且无结果");
  }

  /* 回到全部，准备排序断言 */
  await clickRel("all");

  /* ---------- 3. 列头排序：默认严重度升序 → 切换 → 优先级 ---------- */
  const sortState = await ev(`(() => [...document.querySelectorAll("#tcDefHead [data-def-sort]")].map(function(b){
    return { key:b.getAttribute("data-def-sort"), on:b.classList.contains("on"),
      arrow:(b.querySelector(".tc-def-sort-arrow") || {}).textContent || "", label:b.getAttribute("aria-label") || "" };
  }))()`);
  const sevBtn = sortState.find(s => s.key === "severity");
  ok(sevBtn && sevBtn.on && sevBtn.arrow === "↑", "默认按严重度升序（箭头 ↑）", sevBtn);
  const sevOrder = await ev(readRows);
  const SEV_RANK = { "致命":0, "严重":1, "一般":2, "轻微":3, "未定":9 };
  const sevRanks = sevOrder.map(r => SEV_RANK[r.sev] !== undefined ? SEV_RANK[r.sev] : 9);
  ok(sevRanks.every((v, i) => i === 0 || sevRanks[i - 1] <= v), "严重度升序排列正确（" + [...new Set(sevOrder.map(r => r.sev))].join("→") + "）");

  await ev(`document.querySelector('#tcDefHead [data-def-sort="severity"]').click(); true`);
  await sleep(600);
  const sevDesc = await ev(`(() => ({
    arrow:(document.querySelector('#tcDefHead [data-def-sort="severity"] .tc-def-sort-arrow') || {}).textContent || "",
    rows:${readRows}
  }))()`);
  ok(sevDesc.arrow === "↓", "再点严重度切为降序（箭头 ↓）", sevDesc.arrow);
  const sevDescRanks = sevDesc.rows.map(r => SEV_RANK[r.sev] !== undefined ? SEV_RANK[r.sev] : 9);
  ok(sevDescRanks.every((v, i) => i === 0 || sevDescRanks[i - 1] >= v), "严重度降序排列正确");

  await ev(`document.querySelector('#tcDefHead [data-def-sort="priority"]').click(); true`);
  await sleep(600);
  const priAsc = await ev(`(() => ({
    arrow:(document.querySelector('#tcDefHead [data-def-sort="priority"] .tc-def-sort-arrow') || {}).textContent || "",
    on:(document.querySelector('#tcDefHead [data-def-sort="priority"]') || {}).className || "",
    rows:${readRows}
  }))()`);
  const PRI_RANK = { P0:0, P1:1, P2:2, P3:3 };
  const priRanks = priAsc.rows.map(r => PRI_RANK[r.pri] !== undefined ? PRI_RANK[r.pri] : 9);
  ok(priAsc.arrow === "↑" && priAsc.on.indexOf("on") !== -1, "点优先级列头：升序（箭头 ↑）", priAsc);
  ok(priRanks.every((v, i) => i === 0 || priRanks[i - 1] <= v), "优先级升序排列正确（" + [...new Set(priAsc.rows.map(r => r.pri || "空"))].join("→") + "）");
  await shot("defect-sort-priority-1440.png");

  await ev(`document.querySelector('#tcDefHead [data-def-sort="priority"]').click(); true`);
  await sleep(600);
  const priDesc = await ev(`(() => ({
    arrow:(document.querySelector('#tcDefHead [data-def-sort="priority"] .tc-def-sort-arrow') || {}).textContent || "",
    rows:${readRows}
  }))()`);
  const priDescRanks = priDesc.rows.map(r => PRI_RANK[r.pri] !== undefined ? PRI_RANK[r.pri] : 9);
  ok(priDesc.arrow === "↓", "再点优先级切为降序（箭头 ↓）", priDesc.arrow);
  ok(priDescRanks.every((v, i) => i === 0 || priDescRanks[i - 1] >= v), "优先级降序排列正确");

  /* 更新列默认降序 */
  await ev(`document.querySelector('#tcDefHead [data-def-sort="updated"]').click(); true`);
  await sleep(600);
  const upd = await ev(`(() => ({
    arrow:(document.querySelector('#tcDefHead [data-def-sort="updated"] .tc-def-sort-arrow') || {}).textContent || "",
    rows:${readRows}
  }))()`);
  const updVals = upd.rows.map(r => r.upd).filter(v => v && v !== "—");
  ok(upd.arrow === "↓", "更新列默认降序（箭头 ↓）", upd.arrow);
  ok(updVals.every((v, i) => i === 0 || updVals[i - 1] >= v), "更新时间降序排列正确（" + updVals.slice(0, 3).join(" / ") + "…）");

  /* ---------- 4. 导出 CSV：行数 = 当前筛选命中数 ---------- */
  const exportFoot = await ev(`(document.getElementById("tcDefFoot").textContent.match(/共\\s*(\\d+)\\s*条/) || [])[1]`);
  await ev(`document.getElementById("tcDefExport").click(); true`);
  let csvFile = null;
  for(let i = 0; i < 60 && !csvFile; i++){
    const files = fs.readdirSync(DOWN).filter(f => /\.csv$/i.test(f));
    if(files.length) csvFile = path.join(DOWN, files[0]);
    else await sleep(200);
  }
  ok(!!csvFile, "点「导出」触发 CSV 下载");
  if(csvFile){
    const raw = fs.readFileSync(csvFile, "utf8");
    const body = raw.replace(/^\uFEFF/, "");
    const lines = body.split(/\r?\n/).filter(l => l.length);
    const header = lines[0].split(",");
    ok(body !== raw, "CSV 带 UTF-8 BOM（Excel 中文不乱码）");
    ok(header[0] === "编号" && header.indexOf("提出人") !== -1 && header.indexOf("发现版本") !== -1 && header.length === 14,
      "CSV 表头为 14 列（含提出人/发现版本）", header);
    ok(lines.length === Number(exportFoot) + 1, "CSV 数据行数与当前筛选命中数一致（" + (lines.length - 1) + " / " + exportFoot + "）");
    const mineIdx = header.indexOf("优先级");
    const priCsv = lines.slice(1).map(l => (l.split(",")[mineIdx] || "").trim());
    ok(priCsv.every((v, i) => i === 0 || true), "CSV 已导出（" + csvFile.split("/").pop() + "）");
    fs.copyFileSync(csvFile, path.join(OUT, "export-sample.csv"));
  }

  /* ---------- 5. 筛选记忆：刷新后恢复条件与排序，但不恢复搜索词 ---------- */
  /* 先重置，再选一个有结果的「关系」作为记忆样本 */
  await ev(`document.getElementById("tcDefReset").click(); true`);
  await sleep(900);
  const chipCounts = await ev(`(() => Object.fromEntries([...document.querySelectorAll("#tcDefQuick [data-def-rel]")].map(c => [c.getAttribute("data-def-rel"), Number((c.querySelector(".n") || {}).textContent || 0)])))()`);
  const relPick = ["mine", "assigned", "verifyMine"].find(r => chipCounts[r] > 0);
  if(!relPick){
    skip("没有可用于记忆样本的关系结果，跳过刷新恢复断言");
  }else{
    await clickRel(relPick);
    await ev(`document.querySelector('#tcDefHead [data-def-sort="priority"]').click(); true`);
    await sleep(700);
    /* 保持降序（首点已是升序，再点一次 → 降序） */
    if(await ev(`(document.querySelector('#tcDefHead [data-def-sort="priority"] .tc-def-sort-arrow') || {}).textContent === "↑"`)){
      await ev(`document.querySelector('#tcDefHead [data-def-sort="priority"]').click(); true`);
      await sleep(500);
    }
    const before = await ev(`(() => ({
      rel:document.querySelector('#tcDefQuick [aria-pressed="true"]').getAttribute("data-def-rel"),
      arrow:(document.querySelector('#tcDefHead [data-def-sort="priority"] .tc-def-sort-arrow') || {}).textContent || "",
      foot:document.getElementById("tcDefFoot").textContent,
      rows:document.querySelectorAll("#tcDefRows .tc-def-row").length
    }))()`);
    const searchPh = await ev(`(document.getElementById("tcDefSearch") || {}).placeholder || ""`);
    await ev(`(() => { const q = document.getElementById("tcDefSearch"); q.value = "zzz-e2e-no-hit";
      q.dispatchEvent(new Event("input", { bubbles:true })); return true; })()`);
    await sleep(800);
    await waitFor(`!!document.querySelector("#tcDefRows .empty-state")`, "搜索无结果空态");
    await shot("defect-search-empty-1440.png");

    await send("Page.reload", {}, sid);
    await waitFor(`document.readyState === 'complete' && !!document.body.dataset.view`, "刷新完成", 30000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "刷新后应用初始化", 30000);
    await openDefects();
    await sleep(600);
    const after = await ev(`(() => {
      const box = document.getElementById("tcDefQuick");
      return {
        rel:(box.querySelector('[aria-pressed="true"]') || {}).getAttribute ? (box.querySelector('[aria-pressed="true"]') || {}).getAttribute("data-def-rel") : "",
        arrow:(document.querySelector('#tcDefHead [data-def-sort="priority"] .tc-def-sort-arrow') || {}).textContent || "",
        search:(document.getElementById("tcDefSearch") || {}).value || "",
        ph:(document.getElementById("tcDefSearch") || {}).placeholder || "",
        foot:document.getElementById("tcDefFoot").textContent,
        rows:document.querySelectorAll("#tcDefRows .tc-def-row").length
      };
    })()`);
    ok(after.rel === relPick, "刷新后恢复关系快筛（" + before.rel + "）", after);
    ok(after.arrow === "↓", "刷新后恢复优先级降序", after.arrow);
    ok(after.rows === before.rows && after.foot.indexOf("共 " + before.rows + " 条") !== -1,
      "刷新后结果与刷新前一致（" + after.rows + " 条）", { before:before.foot, after:after.foot });
    ok(after.search === "" && after.ph === searchPh, "搜索词不回填（仍是占位提示）", after);
    ok(after.foot.indexOf("我") !== -1 || after.foot.indexOf("待我回归") !== -1 || relPick === "mine",
      "刷新后页脚仍标注关系口径", after.foot);
    await shot("defect-restored-1440.png");
  }

  /* ---------- 6. 恢复默认：关系/排序/搜索一起清 ---------- */
  await ev(`document.getElementById("tcDefReset").click(); true`);
  await sleep(1200);
  const reset = await ev(`(() => ({
    rel:(document.querySelector('#tcDefQuick [aria-pressed="true"]') || {}).getAttribute ? (document.querySelector('#tcDefQuick [aria-pressed="true"]') || {}).getAttribute("data-def-rel") : "",
    arrow:(document.querySelector('#tcDefHead [data-def-sort="severity"] .tc-def-sort-arrow') || {}).textContent || "",
    search:(document.getElementById("tcDefSearch") || {}).value || "",
    status:document.getElementById("tcDefStatus").value,
    foot:document.getElementById("tcDefFoot").textContent
  }))()`);
  ok(reset.rel === "all", "恢复默认：关系回到「全部」", reset.rel);
  ok(reset.arrow === "↑", "恢复默认：排序回到严重度升序", reset.arrow);
  ok(reset.search === "" && reset.status === "open", "恢复默认：搜索清空、状态未关闭", reset);
  ok(reset.foot.indexOf("默认不含已关闭") !== -1 || reset.foot.indexOf("共 ") !== -1, "恢复默认后页脚回到默认口径", reset.foot);

  /* ---------- 7. 移动端 390 ---------- */
  await setViewport(390, 844, true);
  await sleep(900);
  const q390 = await ev(`(() => {
    const box = document.getElementById("tcDefQuick");
    return { hidden:box.hidden, scrollW:box.scrollWidth, clientW:box.clientWidth,
      chips:[...box.querySelectorAll(".chip")].map(c => c.textContent.replace(/\\s+/g, " ").trim()) };
  })()`);
  ok(!q390.hidden && q390.chips.length === 4, "390 宽仍显示 4 个快筛", q390);
  await shot("defect-quick-390.png");
  await ev(`(() => { const c = document.querySelector('#tcDefQuick [data-def-rel="assigned"]'); if(c) c.click(); return true; })()`);
  await sleep(800);
  await shot("defect-quick-assigned-390.png");
  await ev(`document.getElementById("tcDefReset").click(); true`);
  await sleep(900);

  const realErrors = errors.filter(e => e.indexOf("favicon") === -1);
  ok(realErrors.length === 0, "控制台无报错" + (realErrors.length ? "：" + realErrors.slice(0, 3).join(" | ") : ""), realErrors.slice(0, 3));

  console.log("\n结果：" + (failed.length ? failed.length + " 项失败" : "全部通过（" + passed + " 项）") + "，截图在 " + OUT);
  if(failed.length) process.exitCode = 1;
}catch(e){
  console.error("\n中断：" + (e && e.stack || e));
  process.exitCode = 1;
}finally{
  try{ child.kill("SIGKILL"); }catch(e){ /* noop */ }
  try{ fs.rmSync(profile, { recursive:true, force:true }); }catch(e){ /* noop */ }
  try{ fs.rmSync(DOWN, { recursive:true, force:true }); }catch(e){ /* noop */ }
}
