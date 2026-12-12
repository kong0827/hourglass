/* 批A P1-2 负向 E2E：发布记录拉取失败不得反转为「全量已发布」。
   夹具：DB 直插 legacy 已发布集级版本（有覆盖行、无逐项目发布记录行），跑完即删。
   用 Fetch 域把夹具版本的 /release-records 拦截成 500，验证：
   行内错误标记+重试、legacy 兜底禁用、记录页签缺口提示、抽屉错误横幅、重试恢复。
   用法：E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 \
     E2E_WS=Smw9zctt2grh4x4j1 node tools/e2e/set-versions-rec-error.mjs */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "Smw9zctt2grh4x4j1";
const SET = process.env.E2E_SET || "PSxkfu0bwxkmbskmgew9n6";
const VID = "VAUDITLEGACY0000000000000000001";
const CONTROL_VID = "V0jge1tenhq8c44pyugo2"; /* 未拦截的已发布版本：成功路径不受影响 */
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-sv-recerr-"));
const MYSQL = ["/usr/local/mysql/bin/mysql", "-h127.0.0.1", "-P3307", "-uhourglass", "-phourglass123",
  "hourglass", "--default-character-set=utf8mb4"];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium");
}
class Cdp {
  constructor(ws, onRequestPaused){
    this.ws = ws; this.id = 0; this.pending = new Map();
    this.errors = []; this.bad = []; this.onRequestPaused = onRequestPaused;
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
    if(m.method === "Fetch.requestPaused" && this.onRequestPaused){ this.onRequestPaused(m.params); return; }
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

function cleanupFixture(){
  const sql = `DELETE FROM version_release WHERE id='RAUDITLEGACY0000000000000000001';
    DELETE FROM version_project WHERE version_id='${VID}';
    DELETE FROM project_version WHERE id='${VID}';`;
  const r = spawnSync(MYSQL[0], [...MYSQL.slice(1), "-e", sql], { encoding: "utf8" });
  if(r.status !== 0) console.error("  夹具清理失败：", r.stderr);
  else console.log("  CLEANUP 夹具已删除");
}
/* 夹具：legacy 已发布集级版本（覆盖 2 项目、无逐项目发布记录行），脚本自灌自删 */
function seedFixture(){
  cleanupFixture();
  const sql = `INSERT INTO project_version (id, workspace_id, req_id, name, description, status, start_date, target_date, released_at, revision)
    VALUES ('${VID}','Smw9zctt2grh4x4j1','R14hvwhq114nsp67tgmm7','审计夹具·legacy已发布','批A负向E2E临时夹具，跑完即删','released','2026-12-01','2026-12-10',NOW(),0);
    INSERT INTO version_project (workspace_id, version_id, project_id) VALUES
     ('Smw9zctt2grh4x4j1','${VID}','R14hvwhq114nsp67tgmm7'),
     ('Smw9zctt2grh4x4j1','${VID}','R94zxfcp5ygabmdbpwsce');
    INSERT INTO version_release (id, workspace_id, req_id, release_no, version_id, occurred_at, environment, target_keys, coverage, operation, executor_user_id, executor_name, result, released_by, released_by_name, version_name, project_name, idempotency_key, request_hash, plan_snapshot)
    VALUES ('RAUDITLEGACY0000000000000000001','Smw9zctt2grh4x4j1','R14hvwhq114nsp67tgmm7',9901,'${VID}',NOW(6),'production','[]','full','deploy','Umw9ukb1heumvotrd','平台管理员','success','Umw9ukb1heumvotrd','平台管理员','审计夹具·legacy已发布','订单履约中台','auditlegacy0001','auditlegacy','{}');`;
  const r = spawnSync(MYSQL[0], [...MYSQL.slice(1), "-e", sql], { encoding: "utf8" });
  if(r.status !== 0) throw new Error("夹具写入失败：" + r.stderr);
  console.log("  FIXTURE 夹具已写入");
}

async function main(){
  fs.mkdirSync(SHOTS, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-sv-recerr-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
    "--window-size=1440,900", "about:blank"], { stdio:"ignore" });
  let cdp, call, evaluate, waitFor, shot, passed = 0, stubOn = false;
  const ok = (cond, msg) => { if(!cond) throw new Error("断言失败：" + msg); passed++; console.log("  PASS " + msg); };

  try{
    seedFixture();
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
    let sessionId = null;
    cdp = new Cdp(ws, params => {
      /* 只拦截夹具版本的发布记录；其余请求放行 */
      if(stubOn && params.request.url.indexOf("/api/versions/" + VID + "/release-records") !== -1){
        cdp.send("Fetch.fulfillRequest", {
          requestId: params.requestId, responseCode: 500,
          responseHeaders: [{ name: "Content-Type", value: "application/json" }],
          body: Buffer.from(JSON.stringify({ message: "E2E stub：发布记录服务暂不可用" })).toString("base64")
        }, sessionId).catch(() => {});
      }else{
        cdp.send("Fetch.continueRequest", { requestId: params.requestId }, sessionId).catch(() => {});
      }
    });
    const target = await cdp.send("Target.createTarget", { url:"about:blank" });
    sessionId = (await cdp.send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
    for(const domain of ["Page", "Runtime", "Log", "Network"]) await cdp.send(domain + ".enable", {}, sessionId);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled:true }, sessionId).catch(() => {});
    await cdp.send("Network.setBypassServiceWorker", { bypass:true }, sessionId).catch(() => {});
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] }, sessionId);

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
    const rowText = vid => evaluate(`(() => {
      const tr = document.querySelector('#setVersionsBody tr[data-sv-row="${vid}"]');
      return tr ? tr.innerText.replace(/\\s+/g, " ").trim() : null;
    })()`);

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
    stubOn = true; /* 登录后开始拦截夹具版本的发布记录 */
    await api(`await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select", {}); return true;`);
    console.log("  登录 " + USER + " · 空间 " + WS + " · 拦截 " + VID + "/release-records → 500");

    /* 2. 直达项目集版本页 */
    await call("Page.navigate", { url:BASE + "/#/set-versions?set=" + SET });
    await waitFor(`document.body.dataset.view === "set-versions" && !!document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"]')`, "夹具版本行");
    await sleep(1200); /* 等逐版本记录拉取全部落定 */

    /* 3. 失败行：错误标记 + 重试，不显示全量已发布 */
    const failText = await rowText(VID);
    ok(failText && failText.indexOf("发布记录暂不可用") !== -1, "失败行显示「发布记录暂不可用」");
    ok(await evaluate(`!!document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"] [data-sv-rec-retry]')`), "失败行有重试按钮");
    ok(failText.indexOf("2/2 项目已发布") === -1, "失败行不显示「2/2 项目已发布」（legacy 兜底禁用）");
    ok(failText.indexOf("已发范围待记录恢复后确认") !== -1, "就绪列改为「已发范围待记录恢复后确认」");
    ok(!(await evaluate(`(() => {
      const tr = document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"]');
      const acts = tr && tr.querySelector("td:last-child");
      return acts && /记录发布|补发/.test(acts.innerText);
    })()`)), "失败行操作列不给「记录发布/补发」主操作（避免误写）");
    await evaluate(`(() => { document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"]').scrollIntoView({ block: "center" }); return true; })()`);
    await shot("01-row-error-1440.png");

    /* 4. 对照：未拦截的已发布版本成功路径不变 */
    const ctrlText = await rowText(CONTROL_VID);
    ok(ctrlText && ctrlText.indexOf("生产成功") !== -1, "对照版本仍显示「生产成功」（成功路径无回归）");
    ok(ctrlText.indexOf("发布记录暂不可用") === -1, "对照版本无错误标记");

    /* 5. 发布记录页签：缺口提示 + 逐版本重试 */
    await evaluate(`(() => { document.querySelector('#setVersionsBody [data-sv-tab="records"]').click(); return true; })()`);
    await waitFor(`!!document.querySelector("#setVersionsBody .sv-rec-err")`, "记录页签缺口提示");
    const notice = await evaluate(`document.querySelector("#setVersionsBody .sv-rec-err").innerText.replace(/\\s+/g," ").trim()`);
    ok(notice.indexOf("1 个版本的发布记录拉取失败") !== -1, "缺口提示计数正确：" + notice.slice(0, 40));
    ok(await evaluate(`!!document.querySelector('#setVersionsBody .sv-rec-err [data-sv-rec-retry="${VID}"]')`), "缺口提示带该版本重试入口");
    await shot("02-records-notice-1440.png");

    /* 6. 覆盖抽屉：错误横幅，不给「已发布/整体就绪」结论 */
    await evaluate(`(() => { document.querySelector('#setVersionsBody [data-sv-tab="versions"]').click(); return true; })()`);
    await waitFor(`!!document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"]')`, "回到版本页签");
    await evaluate(`(() => { document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"] [data-sv-detail]').click(); return true; })()`);
    await waitFor(`!!document.querySelector(".sv-sheet .sheet-body") && /覆盖项目/.test(document.querySelector(".sv-sheet .sheet-body").innerText)`, "覆盖抽屉");
    await sleep(800);
    const sheetText = await evaluate(`document.querySelector(".sv-sheet .sheet-body").innerText.replace(/\\s+/g," ").trim()`);
    ok(sheetText.indexOf("发布记录暂不可用") !== -1, "抽屉显示错误横幅");
    ok(sheetText.indexOf("个覆盖项目均已随发布记录上线") === -1, "抽屉不给「均已上线」结论");
    ok(await evaluate(`!!document.querySelector('.sv-sheet [data-sv-rec-retry="${VID}"]')`), "抽屉横幅带重试");
    await shot("03-drawer-error-1440.png");
    await evaluate(`(() => { document.querySelector(".sv-sheet [data-sv-close]").click(); return true; })()`);
    await sleep(400);

    /* 7. 解除拦截 → 行内重试 → 恢复 legacy 全量已发布口径 */
    stubOn = false;
    await evaluate(`(() => { document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"] [data-sv-rec-retry]').click(); return true; })()`);
    await waitFor(`(() => {
      const tr = document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"]');
      return tr && tr.innerText.indexOf("发布记录暂不可用") === -1 && tr.innerText.indexOf("生产成功") !== -1;
    })()`, "重试后记录恢复");
    const healed = await rowText(VID);
    ok(healed.indexOf("2/2 项目已发布") !== -1, "重试成功后 legacy 口径恢复：2/2 项目已发布");
    ok(!(await evaluate(`!!document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"] [data-sv-rec-retry]')`)), "恢复后重试按钮消失");
    await evaluate(`(() => { document.querySelector('#setVersionsBody tr[data-sv-row="${VID}"]').scrollIntoView({ block: "center" }); return true; })()`);
    await shot("04-row-healed-1440.png");

    /* 8. 390 布局：错误行不溢出不遮挡 */
    await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:2, mobile:true });
    await evaluate(`(() => { document.querySelector('[data-sv-refresh]').click(); return true; })()`);
    await sleep(1500);
    const overflow = await evaluate(`document.documentElement.scrollWidth > window.innerWidth + 1`);
    ok(!overflow, "390 视口无横向溢出");
    await shot("05-mobile-390.png");

    /* 9. 控制台与接口：除被拦截的 500 外不允许其他错误 */
    const badOther = cdp.bad.filter(b => b.indexOf("/api/versions/" + VID + "/release-records") === -1);
    ok(badOther.length === 0, "无其他 4xx/5xx 接口（实得 " + JSON.stringify(badOther) + "）");
    const errOther = cdp.errors.filter(e => String(e).indexOf("500") === -1 && String(e).indexOf("E2E stub") === -1);
    ok(errOther.length === 0, "无控制台错误（实得 " + JSON.stringify(errOther.slice(0, 3)) + "）");

    console.log("\n全部通过：" + passed + " 断言 · 截图目录 " + SHOTS);
  }finally{
    try{ child.kill(); }catch(e){}
    cleanupFixture();
  }
}
main().catch(e => { console.error("\nE2E 失败：", e.message); process.exitCode = 1; });