/* 浏览器冒烟测试（可移植：Node 18+ 内置 WebSocket / fetch，无需 puppeteer）
   覆盖：登录、侧栏一级入口与版本组二级菜单、项目驾驶舱交付卡片跳转、通知中心「查看全部消息」、
   导航使用记录本机写入与设置页导出入口。
   自建数据：脚本用 API 创建唯一项目，结束时按名称确认删除；不改动其他数据。

   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 \
       node tools/e2e/smoke.mjs
   需要本机安装 Chrome / Chromium；也可用 CHROME_BIN 指定可执行文件。 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";

function findChrome(){
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"
  ].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws){
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw){
    let msg;
    try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if(msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }else if(msg.method){
      this.events.push(msg);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  takeExceptions(){
    const bad = this.events.filter(e =>
      e.method === "Runtime.exceptionThrown" ||
      (e.method === "Log.entryAdded" && e.params.entry.level === "error"));
    this.events = [];
    return bad;
  }
}

async function connect(port){
  const deadline = Date.now() + 15000;
  let version;
  while(Date.now() < deadline){
    try{
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if(res.ok){ version = await res.json(); break; }
    }catch(e){ /* Chrome 还没起来 */ }
    await sleep(200);
  }
  if(!version) throw new Error("Chrome DevTools 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return new Cdp(ws);
}

function assert(cond, msg){
  if(!cond) throw new Error(msg);
}

async function main(){
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-e2e-"));
  const child = spawn(chrome, [
    "--headless=new",
    "--remote-debugging-port=0",
    "--user-data-dir=" + profile,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--disable-extensions",
    "--window-size=1440,900",
    "about:blank"
  ], { stdio: "ignore" });

  let cdp, sessionId, created = null;
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){
      try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }
      catch(e){ await sleep(100); }
    }
    assert(port, "读取 DevToolsActivePort 失败");

    cdp = await connect(port);
    const target = await cdp.send("Target.createTarget", { url: "about:blank" });
    const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    sessionId = attached.sessionId;
    for(const domain of ["Page", "Runtime", "Log"]) await cdp.send(`${domain}.enable`, {}, sessionId);

    const call = (method, params) => cdp.send(method, params, sessionId);
    const evaluate = async expression => {
      const res = await call("Runtime.evaluate", {
        expression, awaitPromise: true, returnByValue: true, userGesture: true
      });
      if(res.exceptionDetails){
        const d = res.exceptionDetails;
        throw new Error("执行失败：" + ((d.exception && d.exception.description) || d.text));
      }
      return res.result ? res.result.value : undefined;
    };
    const waitFor = async (expression, label, timeout = 12000) => {
      const deadline = Date.now() + timeout;
      let last;
      while(Date.now() < deadline){
        try{
          last = await evaluate(expression);
          if(last) return last;
        }catch(e){ last = e.message; }
        await sleep(150);
      }
      throw new Error(`等待超时：${label}（最后结果：${JSON.stringify(last)}）`);
    };
    const navigate = async url => {
      await call("Page.navigate", { url });
      await waitFor("document.readyState === 'complete'", "页面加载 " + url, 20000);
    };
    const pass = msg => console.log("  PASS " + msg);

    console.log("沙漏浏览器冒烟测试\n  浏览器：" + chrome + "\n  地址：" + BASE);

    /* 1. 登录 */
    await navigate(BASE + "/login.html");
    await waitFor("!!document.getElementById('loginForm')", "登录表单");
    await evaluate(`(() => {
      const set = (id, v) => {
        const el = document.getElementById(id);
        const proto = Object.getPrototypeOf(el);
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      set("uName", ${JSON.stringify(USER)});
      set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click();
      return true;
    })()`);
    await waitFor(`location.pathname.indexOf("/login") === -1 && document.body && document.body.dataset.view`, "登录完成", 20000);
    const auth = await evaluate(`fetch(${JSON.stringify(BASE)} + "/api/auth/me", { credentials: "same-origin" }).then(r => r.status)`);
    assert(auth === 200, "登录后 /api/auth/me 返回 " + auth);
    /* 登录首屏固定落「我的工作」：项目列表按设计在离开该页时才懒加载，这里只等鉴权与空间就绪 */
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && document.body.dataset.view === "mine")`, "应用初始化", 20000);
    pass("登录 " + USER);

    /* 2. 侧栏一级入口（与当前 IA 一致：测试与洞察用域内子导航，消息 / 分支 / 负载 / 交付报告等收进域内） */
    const navs = [
      ["mine", "mine"], ["messages", "messages"], ["reminders", "reminders"], ["review", "review"], ["demands", "demands"],
      ["projects", "projects"], ["phase", "set-versions"],
      ["workitems", "board"], ["requirements", "requirements"], ["testcases", "testcases"],
      ["branches", "branches"],
      ["insight", "analysis"], ["settings", "settings"]
    ];
    const navCount = await evaluate(`document.querySelectorAll('#sideNav .nav-item[data-view]').length`);
    assert(navCount === navs.length, `侧栏入口应为 ${navs.length} 个，实际 ${navCount}`);
    for(const [entry, expected] of navs){
      await evaluate(`(() => { const b = document.querySelector('#sideNav [data-view="${entry}"]'); b && b.click(); return !!b; })()`);
      await waitFor(`document.body.dataset.view === ${JSON.stringify(expected)}`, "入口 " + entry);
      const visible = await evaluate(`(() => {
        const v = document.getElementById("view-" + document.body.dataset.view);
        return !!(v && v.classList.contains("on") && v.offsetParent !== null);
      })()`);
      assert(visible, `入口 ${entry} 对应的视图没有显示`);
      pass(`入口 ${entry} → ${expected}`);
    }

    /* 版本组二级菜单：版本总览 / 发布计划 / 发布记录 */
    const phaseSub = await evaluate(`[...document.querySelectorAll('#sideNav [data-nav-group="phase"] .nav-sub-item')].map(b => b.textContent.trim())`);
    assert(JSON.stringify(phaseSub) === JSON.stringify(["版本总览", "发布计划", "发布记录"]),
      "版本组子菜单应为 版本总览 / 发布计划 / 发布记录，实际 " + phaseSub.join(" / "));
    await evaluate(`(() => { const b = document.querySelector('#sideNav [data-nav-group="phase"] [data-view="release"]'); b && b.click(); return !!b; })()`);
    await waitFor(`document.body.dataset.view === "release"`, "版本组 → 发布计划");
    const releaseVisible = await evaluate(`(() => { const v = document.getElementById("view-release"); return !!(v && v.classList.contains("on") && v.offsetParent !== null); })()`);
    assert(releaseVisible, "发布计划视图没有显示");
    pass("版本组 → 发布计划");

    /* 可选逐模块走查：真实 ES Module 路由，桌面/平板/手机布局与子页签。
       E2E_MODULE_AUDIT_DIR 指定本地证据目录；不使用拼接预览稿。 */
    if(process.env.E2E_MODULE_AUDIT_DIR){
      const out = path.resolve(process.env.E2E_MODULE_AUDIT_DIR);
      fs.mkdirSync(out, { recursive:true });
      const checks = [];
      const modules = ["mine", "review", "demands", "projects", "portfolio", "phase",
        "board", "list", "calendar", "gantt", "requirements", "testcases", "branches",
        "analysis", "report", "workload", "risks", "messages", "settings", "profile"];
      for(const width of [1440, 800, 390]){
        await call("Emulation.setDeviceMetricsOverride", { width, height:900, deviceScaleFactor:1, mobile:false });
        for(const view of modules){
          await evaluate(`import('./js/core/router.js').then(m => m.showView(${JSON.stringify(view)}))`);
          await waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, view + " 路由");
          /* 连续三次正文相同才采样，等待异步渲染而非固定等待后宣称成功。 */
          let last = "", stable = 0;
          await waitFor(`(() => { const v=document.querySelector('.view.on');return v && v.innerText; })()`, view + " 正文");
          const deadline = Date.now() + 15000;
          while(Date.now() < deadline && stable < 3){
            const text = await evaluate("document.querySelector('.view.on').innerText");
            stable = text === last ? stable + 1 : 0; last = text;
            if(stable < 3) await sleep(180);
          }
          const layout = await evaluate(`(() => {
            const v=document.querySelector('.view.on'), rect=v.getBoundingClientRect();
            const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';};
            return { view:document.body.dataset.view, width:innerWidth,
              rootWidth:document.documentElement.scrollWidth, bodyWidth:document.body.scrollWidth,
              viewWidth:rect.width, text:v.innerText.slice(0,320),
              errors:[...v.querySelectorAll('.error-state,.load-error')].filter(visible).map(e=>e.innerText),
              subnav:[...document.querySelectorAll('#subNav button')].filter(visible).map(e=>e.innerText) };
          })()`);
          const exceptions = cdp.takeExceptions();
          const shot = await call("Page.captureScreenshot", { format:"png", captureBeyondViewport:false });
          fs.writeFileSync(path.join(out, `${view}-${width}.png`), Buffer.from(shot.data,"base64"));
          const row = { ...layout, exceptions, settled:stable>=3,
            ok:layout.rootWidth<=width+1 && layout.bodyWidth<=width+1 && !exceptions.length && !layout.errors.length };
          checks.push(row);
          fs.writeFileSync(path.join(out,"module-layout.json"), JSON.stringify(checks,null,2));
          console.log(`  ${row.ok ? "PASS" : "FAIL"} 模块 ${view} @ ${width}px`);
        }
      }
      await call("Emulation.clearDeviceMetricsOverride");
      const bad = checks.filter(c=>!c.ok);
      assert(!bad.length, "逐模块布局/脚本检查失败："+bad.map(c=>c.view+"@"+c.width).join(", "));
      pass(`逐模块三尺寸检查 ${checks.length} 项`);
    }

    /* 3. 建一个临时项目，验证驾驶舱交付卡片 */
    const projectName = "E2E 冒烟 " + new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
    created = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const p = await API.post("/api/reqs", {
        name: ${JSON.stringify(projectName)},
        description: "浏览器冒烟测试自动创建",
        objective: "验证项目驾驶舱交付卡片",
        status: "active",
        template: "blank"
      });
      return { id: p.id, name: p.name };
    })()`);
    assert(created && created.id, "创建临时项目失败");
    pass("创建临时项目 " + created.name);

    /* 整页重载：rt.reqList 是首屏缓存，不重载的话驾驶舱选不到刚建的项目 */
    await navigate(BASE + "/index.html#/portfolio");
    await waitFor(`document.body.dataset.view === "portfolio"`, "项目列表");
    await waitFor(`(() => { const row = document.querySelector('[data-open-project="${created.id}"]'); if(row) row.click(); return !!row; })()`, "临时项目行");
    await waitFor(`document.body.dataset.view === "project"`, "项目驾驶舱");
    /* 分支卡只在配置了 Git 仓库时出现：无仓库实例是 3 张（文档/测试/版本），不要写死 4 */
    await waitFor(`document.querySelectorAll(".project-delivery-card").length >= 3`, "交付卡片");
    const hasBranchCard = await evaluate(`!!document.querySelector('[data-project-open="branches"]')`);
    const cardCount = hasBranchCard ? 4 : 3;
    await waitFor(`document.querySelectorAll(".project-delivery-card").length === ${cardCount}`, "交付卡片数量");
    await waitFor(`[...document.querySelectorAll(".project-delivery-card b")].every(b => b.textContent !== "—")`, "交付卡片数据", 15000);
    const cards = await evaluate(`[...document.querySelectorAll(".project-delivery-card")].map(b => b.textContent.replace(/\\s+/g, " ").trim())`);
    assert(cards.length === cardCount, "交付卡片应为 " + cardCount + " 张");
    pass("驾驶舱交付卡片 " + cardCount + " 张：" + cards.join(" / "));

    const cardJumps = [["docs", "requirements"], ["tests", "testcases"], ["versions", "phase"]];
    if(hasBranchCard) cardJumps.push(["branches", "branches"]);
    for(const [kind, expected] of cardJumps){
      const view = await evaluate("document.body.dataset.view");
      if(view !== "project"){
        await evaluate("location.hash = '#/portfolio'");
        await waitFor(`document.body.dataset.view === "portfolio"`, "回到项目列表");
        await waitFor(`(() => { const row = document.querySelector('[data-open-project="${created.id}"]'); if(row) row.click(); return !!row; })()`, "再次打开项目");
        await waitFor(`document.body.dataset.view === "project"`, "再进驾驶舱");
      }
      await waitFor(`(() => { const card = document.querySelector('[data-project-open="${kind}"]'); if(card) card.click(); return !!card; })()`, kind + " 卡片");
      await waitFor(`document.body.dataset.view === ${JSON.stringify(expected)}`, kind + " 跳转");
      pass(`交付卡片 ${kind} → ${expected}`);
    }

    /* 4. 通知中心 → 全部消息 */
    await waitFor(`!!document.getElementById("btnAlert")`, "顶栏通知按钮");
    await evaluate(`document.getElementById("btnAlert").click()`);
    await waitFor(`!!document.querySelector("#alertPanel [data-ap-all]")`, "通知面板出口");
    await evaluate(`document.querySelector("#alertPanel [data-ap-all]").click()`);
    await waitFor(`document.body.dataset.view === "messages"`, "消息页");
    await waitFor(`!document.querySelector("#alertPanel [data-ap-all]")`, "消息页关闭通知面板", 5000);
    pass("通知中心 → 消息页");

    /* 5. 导航使用记录：只写本机 localStorage，设置页提供导出入口 */
    await navigate(BASE + "/index.html#/settings");
    await waitFor(`!!document.getElementById("btnNavTelemetryCsv")`, "导航使用记录导出按钮");
    await sleep(1300);
    /* 段落在切换视图时才落盘，模拟用户离开设置页 */
    await evaluate(`location.hash = "#/messages"`);
    await waitFor(`document.body.dataset.view === "messages"`, "切回消息页");
    await sleep(300);
    const telemetry = await evaluate(`localStorage.getItem("ds.navTelemetry.v1")`);
    assert(telemetry && telemetry.length > 2, "导航使用记录未写入 localStorage");
    pass("导航使用记录：本机写入 + 设置页导出入口");

    const exceptions = cdp.takeExceptions();
    assert(!exceptions.length, "页面出现脚本异常：" + JSON.stringify(exceptions.slice(0, 3)));
    pass("无页面脚本异常");

    console.log("\n结果：全部通过");
  }finally{
    try{
      if(cdp && sessionId && created && created.id){
        /* 删除项目要求空间主；用管理员跑冒烟时退回归档，避免测试数据留在默认视图里 */
        const res = await cdp.send("Runtime.evaluate", {
          expression: `(async () => {
            const { API } = await import("./js/core/api.js");
            const id = ${JSON.stringify(created.id)};
            try{
              await API.del("/api/reqs/" + encodeURIComponent(id) + "?confirm=" + encodeURIComponent(${JSON.stringify(created.name)}));
              return "deleted";
            }catch(e){
              await API.put("/api/reqs/" + encodeURIComponent(id) + "/archive?archived=true");
              return "archived";
            }
          })()`,
          awaitPromise: true, returnByValue: true
        }, sessionId);
        const outcome = res && res.result && res.result.value;
        console.log(outcome === "deleted" ? "  清理：临时项目已删除"
          : (outcome === "archived" ? "  清理：非空间主，临时项目已归档（未删除）" : "  清理：临时项目处理失败，请手工处理 " + created.name));
      }
    }catch(e){
      console.log("  清理失败：" + e.message + "，请手工删除 " + (created && created.name));
    }
    try{ cdp && cdp.ws.close(); }catch(e){ /* 忽略 */ }
    try{ child.kill("SIGKILL"); }catch(e){ /* 忽略 */ }
    try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(e){ /* 忽略 */ }
  }
}

main().catch(err => {
  console.error("\nFAIL：" + err.message);
  process.exitCode = 1;
});
