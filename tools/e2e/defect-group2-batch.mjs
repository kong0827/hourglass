/* 缺陷页批次 2 验证：两级分组（主分组 + 二级）、段头折叠、口径记忆、恢复默认。
   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 \
       node tools/e2e/defect-group2-batch.mjs [outdir]
   产物：<outdir>/*.png（默认 tools/e2e/shots/defect-group2） */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const OUT = path.resolve(process.argv[2] || "tools/e2e/shots/defect-group2");
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-defgrp2-"));
const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio:"ignore" });

let passed = 0; const failed = [];
const ok = (cond, msg, extra) => {
  if(cond){ passed++; console.log("  PASS " + msg); }
  else { failed.push(msg); console.log("  FAIL " + msg + (extra !== undefined ? " " + JSON.stringify(extra) : "")); }
};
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
    const clicked = await ev(`(() => { const n = document.querySelector('.nav-item[data-view="testcases"]'); if(!n) return false; n.click(); return true; })()`);
    if(!clicked) throw new Error("找不到侧栏「测试」入口");
    await waitFor(`document.body.dataset.view === "testcases"`, "测试视图");
    /* 视图是懒加载：等模块就绪（事件已绑定）再切页签，避免刚刷新时点击落空 */
    await waitFor(`import("./js/views/testcases.js").then(() => true)`, "测试视图模块", 30000);
    await ev(`(() => { const b = document.querySelector('[data-tc-mode="defects"]'); if(!b) return false; b.click(); return true; })()`);
    await waitFor(`!document.getElementById("tcDefectBar").hidden`, "缺陷筛选栏");
    await waitFor(`!!document.querySelector("#tcDefRows .tc-def-row") || !!document.querySelector("#tcDefRows .empty-state")`, "缺陷列表");
    await sleep(400);
  };
  const setSelect = (sel, value) => ev(`(() => {
    const el = document.getElementById(${JSON.stringify(sel)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  const readTree = `(() => [...document.querySelectorAll("#tcDefRows > .tc-dgrp")].map(function(p){
    const direct = function(sel){ return [...p.querySelectorAll(":scope > " + sel)]; };
    const head = p.querySelector(":scope > .tc-dgrp-head");
    return {
      label: (head.querySelector(".tc-dgrp-name") || {}).textContent || "",
      countText: (head.querySelector(".tc-dgrp-count") || {}).textContent || "",
      collapsed: p.classList.contains("is-collapsed"),
      subs: direct(".tc-dgrp-body > .tc-dgrp-sub").map(function(s){
        const sh = s.querySelector(":scope > .tc-dgrp-sub-head");
        return {
          label: (sh.querySelector(".tc-dgrp-name") || {}).textContent || "",
          countText: (sh.querySelector(".tc-dgrp-count") || {}).textContent || "",
          collapsed: s.classList.contains("is-collapsed"),
          rows: s.querySelectorAll(":scope > .tc-dgrp-body > .tc-def-row").length
        };
      })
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
  console.log("登录 " + USER + " · 空间 " + WS);

  await openDefects();
  await ev(`document.getElementById("tcDefReset").click(); true`);
  await sleep(1000);
  await waitFor(`!!document.querySelector("#tcDefRows .tc-def-row")`, "默认缺陷行", 25000);

  /* ---------- 1. 默认不分组：二级选择器隐藏 ---------- */
  const init = await ev(`(() => ({
    g1: document.getElementById("tcDefGroupBy").value,
    g2Hidden: document.getElementById("tcDefGroupBy2").hidden,
    g2Options: [...document.getElementById("tcDefGroupBy2").options].map(o => o.value),
    groups: document.querySelectorAll("#tcDefRows .tc-dgrp").length
  }))()`);
  ok(init.g1 === "" && init.groups === 0, "默认不分组：无段头", init);
  ok(init.g2Hidden === true, "未选主分组时隐藏二级选择器");
  await sleep(3200); /* 等恢复默认的 toast 退场，便于留一张中性态存证 */
  await shot("defect-group2-none-1440.png");

  /* ---------- 2. 选主分组：二级选择器出现且不含同一维度 ---------- */
  await setSelect("tcDefGroupBy", "severity");
  await waitFor(`document.querySelectorAll("#tcDefRows > .tc-dgrp").length > 1`, "主分组段头");
  const level1 = await ev(`(() => {
    const g2 = document.getElementById("tcDefGroupBy2");
    return {
      g2Hidden: g2.hidden,
      g2Value: g2.value,
      g2Options: [...g2.options].map(o => ({ v:o.value, t:o.textContent.trim() })),
      clusterActive: document.getElementById("tcDefGroups").classList.contains("is-active"),
      clusterLabel: document.querySelector("#tcDefGroups .tc-def-groups-label").textContent.trim(),
      g1Chevron: getComputedStyle(document.getElementById("tcDefGroupBy")).backgroundImage,
      tree: ${readTree},
      foot: document.getElementById("tcDefFoot").textContent
    };
  })()`);
  ok(level1.g2Hidden === false, "选主分组后显示二级选择器");
  ok(level1.clusterActive === true && level1.clusterLabel === "分组", "分组控件以胶囊高亮并带「分组」标签", level1);
  ok(level1.g1Chevron !== "none", "胶囊内的下拉仍保留下拉箭头", level1.g1Chevron);
  ok(level1.g2Options.some(o => o.v === "" && o.t === "不再分组"), "二级选择器第一项是「不再分组」", level1.g2Options[0]);
  ok(level1.g2Options.slice(1).every(o => o.v && o.v !== "severity"), "二级维度排除已用的「按严重度」", level1.g2Options.map(o => o.v));
  ok(level1.g2Options.slice(1).every(o => o.t.indexOf("再按") === 0), "二级选项文案为「再按X」", level1.g2Options.map(o => o.t));
  ok(level1.tree.every(g => g.subs.length === 0), "一级分组下没有嵌套段头");
  ok(level1.foot.indexOf("按严重度分组") !== -1, "页脚标注一级分组口径", level1.foot);

  /* ---------- 3. 加二级分组：结构与计数 ---------- */
  await setSelect("tcDefGroupBy2", "status");
  await waitFor(`document.querySelectorAll("#tcDefRows .tc-dgrp-sub").length > 0`, "二级段头");
  await sleep(400);
  const level2 = await ev(`(() => ({
    tree: ${readTree},
    foot: document.getElementById("tcDefFoot").textContent,
    rows: document.querySelectorAll("#tcDefRows .tc-def-row").length,
    g2Value: document.getElementById("tcDefGroupBy2").value,
    g2Filtered: document.getElementById("tcDefGroupBy2").classList.contains("is-filtered")
  }))()`);
  ok(level2.g2Value === "status", "二级分组切到「再按状态」");
  ok(level2.tree.length > 1 && level2.tree.every(g => g.subs.length > 0), "每个一级段下都有二级段", level2.tree.map(g => g.label + ":" + g.subs.length));
  const countNum = txt => Number((txt.match(/(\d+)\s*条/) || [])[1] || 0);
  ok(level2.tree.every(g => g.subs.reduce((n, s) => n + s.rows, 0) === countNum(g.countText)),
    "一级段条数 = 其下二级段条数之和", level2.tree.map(g => g.countText + "/" + g.subs.reduce((n, s) => n + s.rows, 0)));
  ok(level2.tree.every(g => countNum(g.countText) === g.subs.reduce((n, s) => n + s.rows, 0)), "二级段行数与段头计数一致");
  const footTotal = Number((level2.foot.match(/共\s*(\d+)\s*条/) || [])[1] || -1);
  ok(level2.rows === footTotal, "两级分组后的行数与总条数一致（" + level2.rows + "）", level2.foot);
  const segTotal = level2.tree.reduce((n, g) => n + g.subs.length, 0);
  ok(level2.foot.indexOf("两级分组") !== -1 && level2.foot.indexOf("（" + level2.tree.length + " 组 · " + segTotal + " 段）") !== -1,
    "页脚标注两级分组（" + level2.tree.length + " 组 · " + segTotal + " 段）", level2.foot);
  await sleep(3200);
  await shot("defect-group2-1440.png");

  /* ---------- 4. 折叠：一级收整段，二级只收自己 ---------- */
  const firstSubKey = await ev(`(() => {
    const sub = document.querySelector("#tcDefRows > .tc-dgrp > .tc-dgrp-body > .tc-dgrp-sub");
    return sub ? sub.querySelector(":scope > .tc-dgrp-sub-head").getAttribute("data-tc-dgrp") : "";
  })()`);
  await ev(`document.querySelector("#tcDefRows > .tc-dgrp > .tc-dgrp-head").click(); true`);
  await sleep(400);
  const collapsed1 = await ev(`(() => {
    const p = document.querySelector("#tcDefRows > .tc-dgrp");
    const body = p.querySelector(":scope > .tc-dgrp-body");
    return {
      collapsed: p.classList.contains("is-collapsed"),
      expanded: p.querySelector(":scope > .tc-dgrp-head").getAttribute("aria-expanded"),
      bodyDisplay: getComputedStyle(body).display,
      visibleSubs: [...p.querySelectorAll(":scope > .tc-dgrp-body > .tc-dgrp-sub")].filter(s => s.offsetParent !== null).length
    };
  })()`);
  ok(collapsed1.collapsed && collapsed1.expanded === "false" && collapsed1.bodyDisplay === "none" && collapsed1.visibleSubs === 0,
    "收起一级段：整段（含二级段头与行）隐藏", collapsed1);
  await shot("defect-group2-collapsed-1440.png");
  await ev(`document.querySelector("#tcDefRows > .tc-dgrp > .tc-dgrp-head").click(); true`);
  await sleep(400);

  await ev(`(() => { const s = document.querySelector('[data-tc-dgrp="${firstSubKey}"]'); if(s) s.click(); return true; })()`);
  await sleep(400);
  const collapsed2 = await ev(`(() => {
    const sub = document.querySelector('[data-tc-dgrp="${firstSubKey}"]').closest(".tc-dgrp-sub");
    const other = [...document.querySelectorAll("#tcDefRows .tc-dgrp-sub")].find(s => s !== sub && !s.classList.contains("is-collapsed"));
    return {
      selfCollapsed: sub.classList.contains("is-collapsed"),
      selfRows: sub.querySelectorAll(":scope > .tc-dgrp-body > .tc-def-row").length,
      selfRowsVisible: [...sub.querySelectorAll(":scope > .tc-dgrp-body > .tc-def-row")].filter(r => r.offsetParent !== null).length,
      otherRowsVisible: other ? other.querySelectorAll(":scope > .tc-dgrp-body > .tc-def-row").length : -1
    };
  })()`);
  ok(collapsed2.selfCollapsed && collapsed2.selfRows > 0 && collapsed2.selfRowsVisible === 0,
    "收起二级段：只隐藏自己的行", collapsed2);
  ok(collapsed2.otherRowsVisible > 0, "其他二级段仍展开", collapsed2.otherRowsVisible);
  await ev(`(() => { const s = document.querySelector('[data-tc-dgrp="${firstSubKey}"]'); if(s) s.click(); return true; })()`);
  await sleep(300);

  /* ---------- 5. 刷新后恢复两级分组与折叠外的呈现 ---------- */
  await send("Page.reload", {}, sid);
  await waitFor(`document.readyState === 'complete' && !!document.body.dataset.view`, "刷新完成", 30000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "刷新后应用初始化", 30000);
  await openDefects();
  await sleep(600);
  const restored = await ev(`(() => ({
    g1: document.getElementById("tcDefGroupBy").value,
    g2: document.getElementById("tcDefGroupBy2").value,
    g2Hidden: document.getElementById("tcDefGroupBy2").hidden,
    tree: ${readTree},
    foot: document.getElementById("tcDefFoot").textContent
  }))()`);
  ok(restored.g1 === "severity" && restored.g2 === "status" && !restored.g2Hidden,
    "刷新后恢复一级/二级分组（" + restored.g1 + " / " + restored.g2 + "）", restored);
  ok(restored.tree.length > 1 && restored.tree.every(g => g.subs.length > 0), "刷新后仍为两级结构");
  ok(restored.foot.indexOf("两级分组") !== -1, "刷新后页脚仍标注两级口径", restored.foot);

  /* ---------- 6. 恢复默认：两级分组一起清 ---------- */
  await ev(`document.getElementById("tcDefReset").click(); true`);
  await sleep(1200);
  const reset = await ev(`(() => ({
    g1: document.getElementById("tcDefGroupBy").value,
    g2: document.getElementById("tcDefGroupBy2").value,
    g2Hidden: document.getElementById("tcDefGroupBy2").hidden,
    groups: document.querySelectorAll("#tcDefRows .tc-dgrp").length,
    g2Options: document.getElementById("tcDefGroupBy2").options.length,
    clusterActive: document.getElementById("tcDefGroups").classList.contains("is-active")
  }))()`);
  ok(reset.g1 === "" && reset.groups === 0, "恢复默认：取消分组");
  ok(reset.g2 === "" && reset.g2Hidden === true && reset.g2Options === 0, "恢复默认：二级选择器清空并隐藏", reset);
  ok(reset.clusterActive === false, "恢复默认：分组胶囊回到中性态");

  /* ---------- 7. 移动端 390：两级段头不横向溢出 ---------- */
  /* 截图换用「严重度 / 优先级」，演示一组多段的嵌套形态 */
  await setSelect("tcDefGroupBy", "severity");
  await sleep(700);
  await setSelect("tcDefGroupBy2", "priority");
  await sleep(900);
  const demoTree = await ev(readTree);
  ok(demoTree.some(g => g.subs.length > 1), "二级按优先级可见一组多段", demoTree.map(g => g.label + ":" + g.subs.length));
  await sleep(2800);
  await shot("defect-group2-demo-1440.png");
  await setViewport(390, 844, true);
  await sleep(900);
  const mobile = await ev(`(() => ({
    subs: document.querySelectorAll("#tcDefRows .tc-dgrp-sub").length,
    overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
    subHead: (function(){ const h = document.querySelector(".tc-dgrp-sub-head"); if(!h) return null;
      const r = h.getBoundingClientRect(); return { w:Math.round(r.width), h:Math.round(r.height) }; })()
  }))()`);
  ok(mobile.subs > 0, "390 宽显示二级段头（" + mobile.subs + " 个）");
  ok(mobile.overflow <= 1, "390 宽无横向溢出（" + mobile.overflow + "px）", mobile);
  await shot("defect-group2-390.png");
  /* 折叠时分组控件收进筛选面板：展开后应可见且不撑破 390 */
  await ev(`document.getElementById("tcDefFilterBtn").click(); true`);
  await sleep(500);
  const expanded = await ev(`(() => {
    const box = document.getElementById("tcDefGroups");
    const r = box.getBoundingClientRect();
    return {
      display: getComputedStyle(box).display,
      visible: r.width > 0 && r.height > 0,
      overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth
    };
  })()`);
  ok(expanded.visible && expanded.display !== "none", "390 展开筛选后分组控件可见", expanded);
  ok(expanded.overflow <= 1, "390 展开筛选后无横向溢出（" + expanded.overflow + "px）", expanded);
  await ev(`document.getElementById("tcDefFilterBtn").click(); true`);
  await sleep(400);
  await ev(`document.getElementById("tcDefReset").click(); true`);
  await sleep(900);

  const realErrors = errors.filter(e => e.indexOf("favicon") === -1);
  ok(realErrors.length === 0, "控制台无报错" + (realErrors.length ? "：" + realErrors.slice(0, 3).join(" | ") : ""), realErrors.slice(0, 3));

  console.log("\n结果：" + (failed.length ? failed.length + " 项失败" : "全部通过（" + passed + " 项）") + "，截图在 " + OUT);
  if(failed.length) process.exitCode = 1;
}catch(e){
  console.error("\n中断：" + (e && e.stack || e));
  if(errors.length) console.error("页面报错：" + errors.slice(-5).join(" | "));
  process.exitCode = 1;
}finally{
  try{ child.kill("SIGKILL"); }catch(e){ /* noop */ }
  try{ fs.rmSync(profile, { recursive:true, force:true }); }catch(e){ /* noop */ }
}
