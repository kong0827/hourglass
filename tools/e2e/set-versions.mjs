/* 项目集版本页只读走查：入口、三页签、KPI、覆盖项目抽屉、记录发布抽屉、390 布局。
   只读：只打开抽屉/弹层，不点保存，不写业务数据。
   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
       E2E_SHOT_DIR=/tmp/hourglass-set-versions node tools/e2e/set-versions.mjs */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-set-versions-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}
class Cdp {
  constructor(ws){
    this.ws = ws; this.id = 0; this.pending = new Map();
    this.errors = []; this.bad = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let m;
    try{ m = JSON.parse(raw); }catch(e){ return; }
    if(m.id && this.pending.has(m.id)){
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      if(m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      return;
    }
    if(m.method === "Runtime.exceptionThrown")
      this.errors.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
    if(m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
      this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    if(m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.indexOf("/api/") !== -1)
      this.bad.push(m.params.response.status + " " + m.params.response.url);
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-sv-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"], { stdio:"ignore" });

  let cdp, call, evaluate, waitFor, shot, passed = 0;
  const ok = (cond, msg) => { if(!cond) throw new Error("断言失败：" + msg); passed++; console.log("  PASS " + msg); };

  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }catch(e){ await sleep(100); }
    }
    if(!port) throw new Error("读取 DevToolsActivePort 失败");
    let version;
    for(let i = 0; i < 80 && !version; i++){
      try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) version = await r.json(); }
      catch(e){ await sleep(200); }
    }
    if(!version) throw new Error("Chrome DevTools 未就绪");
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); });
    cdp = new Cdp(ws);
    const target = await cdp.send("Target.createTarget", { url:"about:blank" });
    const sessionId = (await cdp.send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
    for(const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(domain + ".enable", {}, sessionId);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled:true }, sessionId).catch(() => {});
    await cdp.send("Network.setBypassServiceWorker", { bypass:true }, sessionId).catch(() => {});

    call = (m, p) => cdp.send(m, p, sessionId);
    evaluate = async expr => {
      const r = await call("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true });
      if(r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    };
    waitFor = async (expr, label, timeout = 25000) => {
      const end = Date.now() + timeout; let last;
      while(Date.now() < end){
        try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
        await sleep(150);
      }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    };
    shot = async name => {
      await sleep(400);
      const r = await call("Page.captureScreenshot", { format:"png", fromSurface:true });
      fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, "base64"));
      console.log("  SHOT " + name);
    };
    const api = body => evaluate(`(async () => { const { API } = await import("./js/core/api.js"); ${body} })()`);

    await call("Emulation.setDeviceMetricsOverride", { width:1440, height:900, deviceScaleFactor:1, mobile:false });

    /* 1. 登录并固定空间 */
    await call("Page.navigate", { url:BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles:true })); };
      set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && !!document.body.dataset.view", "登录完成");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "应用初始化", 30000);
    await api(`await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select", {}); return true;`);
    console.log("  登录 " + USER + " · 空间 " + WS);

    /* 2. 从项目页项目集头进入 */
    await call("Page.navigate", { url:BASE + "/#/projects" });
    await waitFor(`document.body.dataset.view === "projects" && !!document.querySelector(".req-list")`, "项目页");
    /* 只切本会话视图（不写服务端偏好），再借分组切换触发重渲染 */
    await evaluate(`(async () => {
      const m = await import("./js/core/list-preferences.js");
      m.setViewModeLocal("project-list", "card");
      const g = document.querySelector('[data-proj-group="flat"]');
      if(g) g.click();
      const s = document.querySelector('[data-proj-group="set"]');
      if(s) s.click();
      return true;
    })()`);
    await waitFor(`document.body.dataset.view === "projects" && !!document.querySelector(".proj-set-head [data-set-versions]")`, "项目集头入口", 25000);
    await evaluate(`(() => { document.querySelector(".proj-set-head [data-set-versions]").click(); return true; })()`);
    await waitFor(`document.body.dataset.view === "set-versions" && !!document.querySelector("#setVersionsBody .sv-page-toolbar")`, "项目集版本页");
    ok((await evaluate(`location.hash`)).indexOf("/set-versions?set=") >= 0, "入口跳到 #/set-versions?set=");
    await waitFor(`document.querySelectorAll("#setVersionsBody .sv-tbl tbody tr.data").length > 0`, "版本表格行");

    const page = await evaluate(`(() => {
      const b = document.getElementById("setVersionsBody");
      return {
        setText: (b.querySelector("[data-sv-set]") || {}).value || "",
        setOptions: b.querySelectorAll("[data-sv-set] option").length,
        kpis: [...b.querySelectorAll(".sv-kpi")].map(k => k.innerText.replace(/\\s+/g," ").trim()),
        tabs: [...b.querySelectorAll(".sv-tab")].map(t => t.innerText.replace(/\\s+/g," ").trim()),
        rows: b.querySelectorAll(".sv-tbl tbody tr.data").length,
        chips: b.querySelectorAll(".sv-chip").length,
        hasCallout: /版本跟着项目集走/.test(b.innerText),
        whyBtn: !!b.querySelector("[data-sv-why]"),
        aiSummary: !!b.querySelector("[data-sv-ai-summary]")
      };
    })()`);
    console.log("  AI 总结入口：" + (page.aiSummary ? "显示（助手已启用）" : "隐藏（助手关闭）"));
    ok(page.setOptions >= 1 && page.setText, "项目集下拉有可选项且已选中");
    ok(page.kpis.length === 4, "KPI 4 格（实得 " + page.kpis.length + "）");
    ok(page.tabs.length === 3 && /版本/.test(page.tabs[0]) && /发布计划/.test(page.tabs[1]) && /发布记录/.test(page.tabs[2]), "三页签：" + page.tabs.join(" | "));
    ok(page.hasCallout && page.whyBtn, "集级版本说明条与「差别」入口");
    ok(page.rows > 0, "版本行渲染（" + page.rows + " 行）");
    await shot("set-versions-1440.png");

    /* 3. 为什么弹层 */
    await evaluate(`(() => { document.querySelector("[data-sv-why]").click(); return true; })()`);
    await waitFor(`!!document.querySelector("#setVerLayer .sv-why")`, "差别弹层");
    const whyText = await evaluate(`document.querySelector("#setVerLayer .sv-why").innerText`);
    ok(/现状 · 每项目各建版本/.test(whyText) && /1 条版本、1 条发布记录/.test(whyText), "差别弹层含现状/建议对照");
    await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-close]").click(); return true; })()`);
    await waitFor(`!document.getElementById("setVerLayer").classList.contains("open")`, "关闭差别弹层");

    /* 4. 新建版本抽屉（只打开，不保存） */
    await evaluate(`(() => { document.querySelector("[data-sv-new]").click(); return true; })()`);
    await waitFor(`!!document.querySelector("#setVerLayer #svNvName")`, "新建版本抽屉");
    const nv = await evaluate(`(() => {
      const l = document.getElementById("setVerLayer");
      return { picks: l.querySelectorAll("[data-sv-nv-cov]").length,
        checked: l.querySelectorAll("[data-sv-nv-cov]:checked").length,
        owner: (l.querySelector("#svNvOwner") || {}).value || "",
        ownerText: (l.querySelector("#svNvOwner") || {}).selectedOptions ? l.querySelector("#svNvOwner").selectedOptions[0].textContent : "",
        count: (l.querySelector("[data-sv-nv-count]") || {}).textContent || "",
        locked: !!l.querySelector(".sv-pick-row.is-locked"),
        allBtn: !!l.querySelector("[data-sv-nv-all]"),
        noneBtn: !!l.querySelector("[data-sv-nv-none]"),
        mainBtn: !!l.querySelector("[data-sv-nv-main]") };
    })()`);
    ok(nv.picks > 0 && nv.checked > 0, "覆盖项目可勾选且默认全选（" + nv.checked + "/" + nv.picks + "）");
    ok(!!nv.owner && (nv.locked || /公共容器/.test(nv.ownerText)), "默认归属为主项目或公共容器");
    ok(Number(nv.count) === nv.checked, "底部计数与勾选一致");
    ok(nv.allBtn, "覆盖项目组带全选入口");
    ok(nv.noneBtn, "覆盖项目组带全不选入口");
    await shot("set-versions-new-1440.png");
    /* 全不选 → 主项目仍锁定；再全选恢复 */
    if(nv.noneBtn){
      await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-nv-none]").click(); return true; })()`);
      await sleep(250);
      const none = await evaluate(`(() => { const l=document.getElementById("setVerLayer");
        return { checked:l.querySelectorAll("[data-sv-nv-cov]:checked").length,
          count:(l.querySelector("[data-sv-nv-count]")||{}).textContent||"",
          saveDisabled:(l.querySelector("[data-sv-nv-save]")||{}).disabled }; })()`);
      ok(none.checked < nv.checked, "全不选减少勾选（" + none.checked + "）");
      ok(Number(none.count) === none.checked, "全不选后计数同步");
      await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-nv-all]").click(); return true; })()`);
      await sleep(250);
      const restored = await evaluate(`document.querySelectorAll("#setVerLayer [data-sv-nv-cov]:checked").length`);
      ok(restored === nv.picks, "全选恢复全部项目（" + restored + "/" + nv.picks + "）");
    }
    await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-close]").click(); return true; })()`);
    await waitFor(`!document.getElementById("setVerLayer").classList.contains("open")`, "关闭新建抽屉");

    /* 5. 版本详情：覆盖项目与就绪口径 */
    await evaluate(`(() => { document.querySelector("[data-sv-detail]").click(); return true; })()`);
    await waitFor(`!!document.querySelector("#setVerLayer .sv-meta-grid") && document.querySelectorAll("#setVerLayer .sv-cov-row").length > 0`, "版本详情抽屉");
    const detail = await evaluate(`(() => {
      const l = document.getElementById("setVerLayer");
      return { meta: [...l.querySelectorAll(".sv-meta-k")].map(k => k.textContent),
        cov: l.querySelectorAll(".sv-cov-row").length,
        title: (l.querySelector(".sheet-head h2") || {}).textContent || "",
        note: (l.querySelector(".sv-note") || {}).textContent || "",
        editBtn: !!l.querySelector("[data-sv-cov-edit]"),
        releaseBtn: !!l.querySelector("[data-sv-release]") };
    })()`);
    ok(detail.cov > 0, "详情列出覆盖项目（" + detail.cov + " 个）");
    ok(detail.meta.join(",").indexOf("覆盖项目") >= 0 && detail.meta.indexOf("就绪") >= 0, "详情口径含覆盖项目与就绪");
    ok(detail.meta.indexOf("归属") >= 0 && detail.meta.indexOf("发布记录") >= 0, "详情含归属与发布记录");
    ok(/已发布|版本只算一次|只读|补记/.test(detail.note), "详情底部说明符合发布规则");
    await shot("set-versions-detail-1440.png");

    /* 5b. 调整范围：列出集内全部可交付项目，勾选未覆盖项目改变计数 */
    const canEdit = await evaluate(`(() => { const b=document.querySelector("#setVerLayer [data-sv-cov-edit]");
      if(!b) return false; b.click(); return true; })()`);
    if(canEdit){
      await waitFor(`!!document.querySelector("#setVerLayer [data-sv-cov-toggle]")`, "范围编辑态");
      const before = await evaluate(`(() => { const l=document.getElementById("setVerLayer");
        return { rows:l.querySelectorAll(".sv-cov-row").length,
          checked:l.querySelectorAll("[data-sv-cov-toggle]:checked").length,
          foot:(l.querySelector(".sheet-foot .hint")||{}).innerText||"" }; })()`);
      ok(before.rows >= detail.cov, "调整范围列出集内可交付项目（" + before.rows + " 个）");
      const toggled = await evaluate(`(() => { const l=document.getElementById("setVerLayer");
        const cb=[...l.querySelectorAll("[data-sv-cov-toggle]")].find(x=>!x.checked && !x.disabled);
        if(!cb) return false; cb.click(); return true; })()`);
      if(toggled){
        await sleep(350);
        const after = await evaluate(`(() => { const l=document.getElementById("setVerLayer");
          return { checked:l.querySelectorAll("[data-sv-cov-toggle]:checked").length,
            foot:(l.querySelector(".sheet-foot .hint")||{}).innerText||"" }; })()`);
        ok(after.checked === before.checked + 1, "勾选未覆盖项目后计数增加");
        ok(new RegExp("覆盖 " + after.checked + " 个项目").test(after.foot), "底部覆盖计数跟随勾选");
      }else{
        console.log("  跳过：集内没有可追加项目");
      }
      await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-cov-cancel]").click(); return true; })()`);
      await waitFor(`!!document.querySelector("#setVerLayer [data-sv-cov-edit]") || !document.querySelector("#setVerLayer [data-sv-cov-save]")`, "退出编辑态");
      await sleep(300);
    }
    await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-close]").click(); return true; })()`);
    await waitFor(`!document.getElementById("setVerLayer").classList.contains("open")`, "关闭详情抽屉");

    /* 5c. 整行点击打开详情 */
    const rowClick = await evaluate(`(() => { const td=document.querySelector("#setVersionsBody .sv-tbl tbody tr[data-sv-row] td:nth-child(2)");
      if(!td) return false; td.click(); return true; })()`);
    if(rowClick){
      await waitFor(`document.getElementById("setVerLayer").classList.contains("open") && !!document.querySelector("#setVerLayer .sv-meta-grid")`, "整行打开详情");
      ok(true, "版本行整行可点开详情");
      await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-close]").click(); return true; })()`);
      await waitFor(`!document.getElementById("setVerLayer").classList.contains("open")`, "关闭整行详情");
    }

    /* 6. 记录发布抽屉（只打开，不确认） */
    const releaseBtn = await evaluate(`(() => {
      const b = document.querySelector("[data-sv-release]");
      if(!b) return "";
      b.click(); return b.textContent.trim();
    })()`);
    if(releaseBtn){
      await waitFor(`!!document.querySelector("#setVerLayer #svRelTime")`, "记录发布抽屉");
      const rel = await evaluate(`(() => {
        const l = document.getElementById("setVerLayer");
        return { text: l.innerText,
          rows: l.querySelectorAll("[data-sv-rel-cov]").length,
          checked: l.querySelectorAll("[data-sv-rel-cov]:checked").length,
          env: (l.querySelector("#svRelEnv") || {}).value || "",
          hasDev: !!l.querySelector("#svRelDev"),
          relAll: !!l.querySelector("[data-sv-rel-all]"),
          relReady: !!l.querySelector("[data-sv-rel-ready]"),
          aiDev: !!l.querySelector('[data-sv-ai="rel-dev"]'),
          saveDisabled: (l.querySelector("[data-sv-rel-save]") || {}).disabled };
      })()`);
      ok(rel.rows > 0, "发布抽屉列出待发布项目（" + rel.rows + " 个）");
      ok(/1 条生产/.test(rel.text) || /1 条发布记录/.test(rel.text), "发布抽屉声明只写 1 条记录");
      ok(rel.env === "production" && rel.hasDev, "默认生产环境且带偏差说明字段");
      ok(rel.relAll && rel.relReady, "发布抽屉带全选待发布/只选就绪快捷");
      if(rel.aiDev) console.log("  偏差说明带 AI 起草入口");
      await shot("set-versions-release-1440.png");
      await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-close]").click(); return true; })()`);
      await waitFor(`!document.getElementById("setVerLayer").classList.contains("open")`, "关闭发布抽屉");
    }else{
      console.log("  跳过：当前没有可记录发布的版本");
    }

    /* 7. 发布计划 / 发布记录页签 */
    await evaluate(`(() => { document.querySelector('[data-sv-tab="plans"]').click(); return true; })()`);
    await waitFor(`location.hash.indexOf("tab=plans") >= 0`, "计划页签写入 hash");
    const plans = await evaluate(`(() => { const b = document.getElementById("setVersionsBody");
      return { rows: b.querySelectorAll(".sv-tbl tbody tr.data").length, empty: !!b.querySelector(".sv-empty"),
        head: [...b.querySelectorAll(".sv-tbl thead th")].map(t => t.textContent).join(",") }; })()`);
    ok(plans.rows > 0 || plans.empty, "计划页签有行或空态（" + plans.rows + " 行）");
    if(plans.rows) ok(/发布窗口/.test(plans.head) && /检查/.test(plans.head), "计划表含发布窗口与检查列");
    await shot("set-versions-plans-1440.png");

    await evaluate(`(() => { document.querySelector('[data-sv-tab="records"]').click(); return true; })()`);
    await waitFor(`location.hash.indexOf("tab=records") >= 0`, "记录页签写入 hash");
    const recs = await evaluate(`(() => { const b = document.getElementById("setVersionsBody");
      return { rows: b.querySelectorAll(".sv-tbl tbody tr.data").length, empty: !!b.querySelector(".sv-empty"),
        head: [...b.querySelectorAll(".sv-tbl thead th")].map(t => t.textContent).join(","),
        firstView: !!b.querySelector("[data-sv-record]") }; })()`);
    ok(recs.rows > 0 || recs.empty, "记录页签有行或空态（" + recs.rows + " 行）");
    if(recs.rows) ok(/执行人/.test(recs.head) && !/环境,/.test(recs.head + ","), "记录表含执行人且不再重复环境列");
    if(recs.firstView){
      await evaluate(`(() => { document.querySelector("[data-sv-record]").click(); return true; })()`);
      await waitFor(`!!document.querySelector("#setVerLayer .sv-meta-grid")`, "发布记录详情");
      ok(/覆盖项目/.test(await evaluate(`document.getElementById("setVerLayer").innerText`)), "记录详情展示覆盖项目");
      await evaluate(`(() => { document.querySelector("#setVerLayer [data-sv-close]").click(); return true; })()`);
      await waitFor(`!document.getElementById("setVerLayer").classList.contains("open")`, "关闭记录详情");
    }else{
      console.log("  跳过：当前项目集没有发布记录");
    }
    await shot("set-versions-records-1440.png");

    /* 8. 侧栏入口 & 直接刷新带 set 参数 */
    await evaluate(`(() => { const b = document.querySelector('.nav-sub-item[data-view="set-versions"]');
      if(b) b.click(); return !!b; })()`);
    await sleep(800);
    const setId = await evaluate(`(() => { const el = document.querySelector("[data-sv-set]"); return el ? el.value : ""; })()`);
    ok(!!setId, "侧栏「项目集版本」入口可进入");
    await call("Page.navigate", { url:BASE + "/#/set-versions?set=" + encodeURIComponent(setId) });
    await waitFor(`document.body.dataset.view === "set-versions" && document.querySelectorAll("#setVersionsBody .sv-kpi").length === 4`, "带 set 直接刷新");

    /* 9. 390 布局：页面不横向溢出，表格在容器内滚动 */
    await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:2, mobile:true });
    await sleep(900);
    const mobile = await evaluate(`(() => {
      const b = document.getElementById("setVersionsBody");
      const wrap = b.querySelector(".sv-tbl-wrap");
      return { bodyW: document.documentElement.scrollWidth, winW: window.innerWidth,
        kpiCols: getComputedStyle(b.querySelector(".sv-kpis")).gridTemplateColumns.split(" ").length,
        wrapOverflow: wrap ? wrap.scrollWidth - wrap.clientWidth : -1,
        tabsWrap: b.querySelector(".sv-tabs") ? b.querySelector(".sv-tabs").getBoundingClientRect().height : 0 };
    })()`);
    ok(mobile.bodyW <= mobile.winW + 1, "390 页面无横向溢出（" + mobile.bodyW + " ≤ " + mobile.winW + "）");
    ok(mobile.kpiCols === 2, "390 KPI 两列");
    await shot("set-versions-390.png");
    await call("Emulation.setDeviceMetricsOverride", { width:1440, height:900, deviceScaleFactor:1, mobile:false });

    /* 10. 控制台与接口（通知迁移 179 未应用到本机演示库属既有环境项，单独豁免） */
    const errs = cdp.errors.filter(e => !/favicon/.test(e));
    const bad = cdp.bad.filter(u => u.indexOf("/api/notifications") === -1);
    const noise = cdp.bad.filter(u => u.indexOf("/api/notifications") !== -1);
    if(noise.length) console.log("  NOISE 既有环境项（迁移 179 未应用）：" + noise[0]);
    ok(errs.length === 0, "无控制台异常" + (errs.length ? "：" + errs.slice(0, 3).join(" | ") : ""));
    ok(bad.length === 0, "本页接口无 4xx/5xx" + (bad.length ? "：" + bad.slice(0, 3).join(" | ") : ""));

    console.log("\n通过 " + passed + " 项断言，截图目录：" + SHOTS);
  }finally{
    try{ child.kill("SIGKILL"); }catch(e){ /* 忽略 */ }
  }
}

main().catch(ex => {
  console.error("\nFAIL " + (ex && ex.message || ex));
  process.exitCode = 1;
});
