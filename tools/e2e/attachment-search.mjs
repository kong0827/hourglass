/* 附件搜索 E2E（P1-1）
   覆盖：
     A 文件名命中：/api/search?type=attachment 返回附件命中，归属工作项、不直接下载；
     B 正文命中：上传 md（正文含关键词）后可被搜到，摘要带关键词；
     C 前端：Ctrl/⌘+K 搜索面板出现「附件」分组，点击跳到所属工作项抽屉；
     D 越权：名单外成员（e2eout）搜同一关键词，附件命中数为 0。
   数据：E2Ews01 + e2eowner / e2eout；复用固定项目与工作项，每轮清掉旧附件后重传。
   运行前需预览 8081 + 后端 8080 在线且已执行 sql/155_attachment_text.sql；
   也可用 E2E_BASE 指向临时验证栈（如 8097→8096）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "hourglassdemo";
const WS = "E2Ews01";
const LOGIN_USER = "e2eowner";
const OUTSIDER = "e2eout";
const OUTSIDER_ID = "E2Eu03";
const PROJECT_NAME = "E2E附件搜索项目";
const TASK_TITLE = "E2E附件搜索-工作项";
const FILE_NAME_HIT = "结算接口说明附件.txt";
const FILE_CONTENT_HIT = "接口清单附件.md";
const KW_FILE = "结算接口说明附件";
const KW_CONTENT = "对账规则";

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
const port = Number(process.env.E2E_PORT || 9477);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "attachment-search-"));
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

let projectId = "";
let taskId = "";
let outRestricted = false;

try{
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.reqsLoaded)`, "切换空间后初始化", 20000);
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
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)`, "应用初始化", 20000);
    await selectWs();
  };
  const section = async (name, fn) => {
    console.log("\n" + name);
    try{ await fn(); }catch(e){
      failed++;
      let where = "";
      try{ where = " @" + String(await evaluate("location.href")).replace(BASE, ""); }catch(_){ where = " @页面状态不可读"; }
      console.log("  ERROR " + name + "：" + e.message + where);
    }
  };
  const search = q => evaluate(`(() => {
    return import("./js/core/api.js").then(({ API }) =>
      API.get("/api/search", { q: ${JSON.stringify(q)}, type: "attachment", limit: 10 }));
  })()`);
  const attachmentHits = hits => (hits || []).filter(h => h && h.type === "attachment");

  await login(LOGIN_USER, PASS);

  await section("[准备] 固定项目 + 工作项，清理旧附件后重传", async () => {
    const data = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const reqs = await API.get("/api/reqs", { limit: 200 });
      const reqList = (reqs && reqs.items) || reqs || [];
      let project = reqList.filter(r => r.name === ${JSON.stringify(PROJECT_NAME)})[0];
      if(!project){
        project = await API.post("/api/reqs", { name: ${JSON.stringify(PROJECT_NAME)}, status: "active", template: "blank" });
      }
      const tasks = await API.get("/api/tasks/list", { q: "", reqs: project.id, limit: 200 });
      let task = ((tasks && tasks.items) || []).filter(t => t.title === ${JSON.stringify(TASK_TITLE)})[0];
      if(!task){
        task = await API.post("/api/tasks", { title: ${JSON.stringify(TASK_TITLE)}, reqId: project.id, boardColumn: "backlog" });
      }
      return { projectId: project.id, taskId: task.id };
    })()`);
    projectId = data.projectId;
    taskId = data.taskId;
    assert(!!projectId && !!taskId, "项目与工作项就绪：" + projectId + " / " + taskId);

    sql(`DELETE FROM attachment WHERE workspace_id='${WS}' AND target_kind='task' AND target_id='${taskId}'`);

    const uploaded = await evaluate(`(async () => {
      const { csrfCookie } = await import("./js/core/api.js");
      const post = async (name, content, type) => {
        const fd = new FormData();
        fd.append("file", new Blob([content], { type: type }), name);
        const res = await fetch("/hourglass/api/tasks/${taskId}/attachments?workspace=${WS}", {
          method: "POST", body: fd, credentials: "same-origin",
          headers: { "X-XSRF-TOKEN": csrfCookie(), "X-Client-Id": "e2e-attachment-search" }
        });
        const json = await res.json();
        if(!res.ok || !json.data) throw new Error("上传失败：" + (json.message || res.status));
        return json.data.id;
      };
      const a = await post(${JSON.stringify(FILE_NAME_HIT)}, "普通说明内容", "text/plain");
      const b = await post(${JSON.stringify(FILE_CONTENT_HIT)}, "# 对账\\n\\n结算对账规则说明：按日汇总。", "text/markdown");
      return { a, b };
    })()`);
    assert(!!uploaded.a && !!uploaded.b, "两份附件已上传");
    await sleep(300);
    assert(sql(`SELECT COUNT(*) FROM attachment_text WHERE attachment_id IN ('${uploaded.a}','${uploaded.b}') AND status='ok'`) === "2",
      "附件正文索引行已生成（2 条 ok）");
  });

  await section("[A] 文件名命中：归属工作项、不直接下载", async () => {
    const hits = attachmentHits(await search(KW_FILE));
    assert(hits.length >= 1, "文件名命中附件（" + hits.length + " 条）");
    const hit = hits.filter(h => h.title === FILE_NAME_HIT)[0];
    assert(!!hit, "命中的是文件名对应附件");
    if(hit){
      assert(hit.targetKind === "task" && hit.id === taskId, "命中归属工作项且 id 为任务 id");
      assert(hit.targetTitle === TASK_TITLE, "携带所属工作项标题");
      assert(hit.reqName === PROJECT_NAME, "携带所属项目名");
    }
  });

  await section("[B] 正文命中：md 内容可搜到且带摘要", async () => {
    const hits = attachmentHits(await search(KW_CONTENT));
    const hit = hits.filter(h => h.title === FILE_CONTENT_HIT)[0];
    assert(!!hit, "md 正文关键词命中附件");
    if(hit){
      assert(hit.snippet && hit.snippet.indexOf(KW_CONTENT) !== -1, "摘要包含关键词：" + (hit.snippet || ""));
      assert(hit.targetKind === "task" && hit.id === taskId, "正文明中的跳转目标同样是工作项");
    }
  });

  await section("[C] 搜索面板：附件分组 + 点击跳到所属工作项", async () => {
    await evaluate(`import("./js/core/search-palette.js").then(m => { m.openSearchPalette(); return true; })`);
    await waitFor(`(() => { const d = document.getElementById("dlgSearch"); return !!d && !d.hidden; })()`, "搜索面板打开", 8000);
    await evaluate(`(() => {
      const el = document.getElementById("paletteInput");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(KW_CONTENT)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await waitFor(`(() => {
      const groups = Array.from(document.querySelectorAll("#paletteResults .palette-group"));
      return groups.some(g => g.textContent === "附件");
    })()`, "出现「附件」分组", 10000);
    const title = await waitFor(`(() => {
      const btn = Array.from(document.querySelectorAll("#paletteResults .palette-item"))
        .filter(b => (b.querySelector(".palette-title") || {}).textContent === ${JSON.stringify(FILE_CONTENT_HIT)})[0];
      return btn ? ((btn.querySelector(".palette-meta") || {}).textContent || "") : "";
    })()`, "附件结果出现", 10000);
    assert(String(title).indexOf(TASK_TITLE) !== -1, "结果 meta 标明所属工作项：" + title);
    await evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll("#paletteResults .palette-item"))
        .filter(b => (b.querySelector(".palette-title") || {}).textContent === ${JSON.stringify(FILE_CONTENT_HIT)})[0];
      btn.click(); return true;
    })()`);
    await waitFor(`(() => { const d = document.getElementById("taskDrawer"); return !!d && d.classList.contains("on"); })()`,
      "工作项抽屉打开", 12000);
    const drawerText = await evaluate(`(document.getElementById("taskDrawer") || {}).innerText || ""`);
    assert(drawerText.indexOf(TASK_TITLE) !== -1, "抽屉打开的是命中附件所属工作项");
  });

  await section("[D] 越权：名单外成员搜索不到附件", async () => {
    /* 工作区默认 all=全员参与项目，e2eout 天然能看到；临时切成 assigned（未授权即不可见），跑完在 finally 还原 */
    sql(`UPDATE workspace_member SET project_access_mode='assigned' WHERE workspace_id='${WS}' AND user_id='${OUTSIDER_ID}'`);
    sql(`DELETE FROM project_member WHERE workspace_id='${WS}' AND project_id='${projectId}' AND user_id='${OUTSIDER_ID}'`);
    outRestricted = true;
    await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/auth/logout", {}))`).catch(() => null);
    await login(OUTSIDER, PASS);
    /* 登出瞬间旧视图还有在途请求，会以 401 返回；登录完成后再清一次，避免把这段已知噪声算成异常 */
    cdp.netErrors.length = 0;
    const hits = attachmentHits(await search(KW_FILE));
    assert(hits.length === 0, "越权成员附件命中数为 0（实际 " + hits.length + "）");
    const contentHits = attachmentHits(await search(KW_CONTENT));
    assert(contentHits.length === 0, "越权成员正文命中数为 0（实际 " + contentHits.length + "）");
  });

  if(cdp.errors.length || cdp.netErrors.length){
    failed++;
    console.log("\n控制台/网络异常：");
    cdp.errors.slice(0, 8).forEach(e => console.log("  " + e));
    cdp.netErrors.slice(0, 8).forEach(e => console.log("  " + e));
  }
}catch(e){
  failed++;
  console.log("ERROR " + e.message);
}finally{
  if(outRestricted){
    try{ sql(`UPDATE workspace_member SET project_access_mode='all' WHERE workspace_id='${WS}' AND user_id='${OUTSIDER_ID}'`); }catch(e){}
  }
  try{ proc.kill("SIGKILL"); }catch(e){}
  try{ fs.rmSync(tmp, { recursive: true, force: true }); }catch(e){}
}

console.log("\n" + (failed ? "FAILED " + failed : "ALL PASS"));
process.exit(failed ? 1 : 0);
