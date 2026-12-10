/* DOC-1 放弃修改闭环验证（2026-12-10）
 * A 未自动保存时放弃：不写服务器，标题/正文/格式与打开时一致
 * B 自动保存后放弃：确认框如实说明已保存时间，确认后把打开时的标题/正文/格式回写服务器
 * C 确认框停留 > 自动保存间隔：停留期间不再落库；点「继续编辑」后自动保存恢复
 * D 他人先保存：放弃时走「加载最新内容」，不覆盖对方版本
 * 数据：admin + SXk01，自建 1 篇 markdown 文档，结束删除。
 * 运行前需 8081 预览 + 8080 后端在线。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "SXk01";
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-10-放弃回滚";
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for (const bin of candidates) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.bad = [];
    ws.addEventListener("message", e => this.onMessage(e.data)); }
  onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return;
    }
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      this.errors.push((d.exception && d.exception.description) || d.text);
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    }
    if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.includes("/api/")) {
      this.bad.push(m.params.response.status + " " + m.params.response.url.replace(BASE, ""));
    }
  }
  send(method, params = {}, sid) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { resolve: res, reject: rej }));
  }
}
async function openBrowser(w, h) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-discard-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=" + w + "," + h, "about:blank"], { stdio: "ignore" });
  const pf = path.join(profile, "DevToolsActivePort");
  let port = null;
  for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(pf, "utf8").split("\n")[0]); } catch { await sleep(100); } }
  let v = null;
  for (let i = 0; i < 80 && !v; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) v = await r.json(); } catch { await sleep(200); } }
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener("open", r, { once: true }); ws.addEventListener("error", j, { once: true }); });
  const cdp = new Cdp(ws);
  const t = await cdp.send("Target.createTarget", { url: "about:blank" });
  const sid = (await cdp.send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(d + ".enable", {}, sid);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sid); } catch { /* 忽略 */ }
  const hh = {
    call: (m, p) => cdp.send(m, p, sid), errors: cdp.errors, bad: cdp.bad,
    async evaluate(expr) {
      const r = await hh.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    },
    async waitFor(expr, label, timeout = 20000) {
      const end = Date.now() + timeout; let last;
      while (Date.now() < end) {
        try { last = await hh.evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
        await sleep(150);
      }
      throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）");
    },
    async shot(name) {
      await sleep(250);
      const r = await hh.call("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    },
    close() { try { child.kill("SIGKILL"); } catch { /* 忽略 */ } }
  };
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  return hh;
}
async function loginAs(h, user, pass) {
  await h.call("Page.navigate", { url: BASE + "/login.html" });
  await h.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await h.evaluate(`(() => { const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));};set("uName",${JSON.stringify(user)});set("uPass",${JSON.stringify(pass)});document.getElementById("btnLogin").click();return true;})()`);
  await h.waitFor("location.pathname.indexOf('/login')===-1 && document.body && !!document.body.dataset.view", "登录完成");
  await h.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "初始化", 30000);
  await h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select",{});return true;})()`);
  await sleep(800);
}
async function api(h, code) {
  return h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");try{${code}}catch(e){return {__error:e.message,code:e.code};}})()`);
}

let failed = 0;
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
const docState = h => api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(stateId)});return {title:d.title,content:d.content,format:d.format,updatedAt:d.updatedAt};`);

let stateId = null;
async function enterReader(h, title) {
  await h.call("Page.navigate", { url: BASE + "/#/requirements" });
  await h.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 25000);
  /* 新建的文档要先进列表，renderReqDocSplit 才能保住 splitDocId */
  await h.evaluate(`import("./js/views/requirements.js").then(m => m.loadReqDocs(true))`);
  await h.waitFor(`import("./js/views/requirements.js").then(m => !!m.reqDocsLoaded && (m.reqDocList||[]).some(d => d.id === ${JSON.stringify(stateId)}))`, "文档进入列表", 30000);
  await h.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(stateId)}, -1))`);
  await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(title)}`, "阅读正文标题", 30000);
  await h.waitFor(`(() => { const b=document.getElementById("reqDocReaderBody"); return b && /./.test(b.innerText||"") && !/加载中/.test(b.innerText||""); })()`, "阅读正文", 25000);
  await sleep(700);
}
async function enterEdit(h) {
  const ok = await h.evaluate(`(() => { const b=document.querySelector("[data-rrd-edit-inline]"); if(!b) return false; b.click(); return true; })()`);
  if (!ok) throw new Error("找不到「编辑」按钮");
  await h.waitFor(`!!document.querySelector(".rrd-inline-title")`, "编辑态", 20000);
  await h.waitFor(`(() => { const c = document.querySelector("#reqDocReaderBody .univer-doc-host canvas, #reqDocReaderBody canvas"); return !!c && c.getBoundingClientRect().height > 40; })()`, "画布绘制", 25000);
  await sleep(500);
}
async function setTitle(h, v) {
  return h.evaluate(`(() => { const el=document.querySelector(".rrd-inline-title"); if(!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el, ${JSON.stringify(v)});
    el.dispatchEvent(new Event("input", { bubbles: true })); return el.value; })()`);
}
const stateText = h => h.evaluate(`(document.getElementById("rrdInlineState")||{}).textContent||""`);
const dialog = h => h.evaluate(`(() => { const d=document.getElementById("dlgConfirm"); if(!d) return null;
  return { open:d.classList.contains("open"), title:(document.getElementById("dlgConfirmTitle")||{}).textContent||"",
    msg:(document.getElementById("dlgConfirmMsg")||{}).innerText||"", ok:(document.getElementById("dlgConfirmOk")||{}).innerText||"" }; })()`);
const clickDialog = (h, kind) => h.evaluate(`(() => { const b=document.getElementById("dlgConfirm${kind}"); if(!b) return false; b.click(); return true; })()`);
const clickDiscard = h => h.evaluate(`(() => { const b=document.querySelector('[data-rrd-inline="discard"]'); if(!b) return false; b.click(); return true; })()`);
const exited = h => h.evaluate(`!document.getElementById("reqDocReader").classList.contains("is-editing")`);
const readerTitle = h => h.evaluate(`(() => { const t=document.querySelector(".rrd-title-text"); return t?t.innerText.trim():""; })()`);
const toasts = h => h.evaluate(`[...document.querySelectorAll(".toast,.toast-item")].map(x=>x.innerText.trim()).filter(Boolean).slice(-3)`);

(async () => {
  const h = await openBrowser(1440, 900);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    /* 自建 markdown 文档：自动保存会把格式升级为 univer，放弃必须还原成 markdown + 原文 */
    const created = await api(h, `
      const p=await API.get("/api/reqs",{limit:5});const proj=(p.items||p)[0];
      const body="# E2E 放弃回滚\\n\\n第一段：打开编辑时的正文。\\n\\n第二段：自动保存后点放弃，必须恢复到这里。";
      const d=await API.post("/api/req-docs",{reqId:proj.id,title:"E2E放弃回滚-"+Date.now(),docType:"requirement",content:body,format:"markdown"});
      const full=await API.get("/api/req-docs/"+d.id);
      return {id:d.id,title:full.title,content:full.content,format:full.format,reqId:full.reqId};`);
    R.created = created;
    if (!created || !created.id) throw new Error("创建测试文档失败：" + JSON.stringify(created));
    stateId = created.id;
    const baseline = { title: created.title, content: created.content, format: created.format };
    assert(baseline.format === "markdown" && baseline.content.indexOf("第一段") >= 0, "基线：markdown 正文已落库");

    console.log("\n[A] 未自动保存就放弃：不写服务器");
    await enterReader(h, baseline.title);
    await enterEdit(h);
    await setTitle(h, baseline.title + "·未保存稿");
    await sleep(200);
    const dirtyA = await stateText(h);
    await clickDiscard(h);
    await h.waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "确认框", 5000);
    const dlgA = await dialog(h);
    await h.shot("a-discard-unsaved.png");
    R.dlgA = dlgA;
    assert(dlgA && dlgA.ok.indexOf("放弃修改") >= 0, "未保存时按钮文案「放弃修改」（" + (dlgA && dlgA.ok) + "）");
    assert(dlgA && /还没有提交到服务器/.test(dlgA.msg), "未保存时说明「还没有提交到服务器」");
    await clickDialog(h, "Ok");
    await h.waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "确认后退出编辑", 15000);
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(baseline.title)}`, "阅读态标题回到原值", 15000);
    const sA = await docState(h);
    R.serverA = sA;
    assert(sA.title === baseline.title && sA.content === baseline.content && sA.format === baseline.format, "服务器标题/正文/格式均未变化");
    assert((await h.evaluate(`localStorage.getItem("hg.docInlineDraft:${stateId}")`)) === null, "本机草稿已清除");

    console.log("\n[B] 自动保存后放弃：回写打开时的版本");
    await enterEdit(h);
    await setTitle(h, baseline.title + "·已自动保存稿");
    await h.waitFor(`/已自动保存 · \\d{2}:\\d{2}/.test((document.getElementById("rrdInlineState")||{}).textContent||"")`, "自动保存完成", 15000);
    const sB1 = await docState(h);
    R.serverAutoSaved = { title: sB1.title, format: sB1.format };
    assert(sB1.title === baseline.title + "·已自动保存稿", "自动保存后服务器已是新标题");
    assert(sB1.format === "univer" && sB1.content !== baseline.content, "自动保存把正文升级为 univer 快照（可验证回滚内容）");
    await clickDiscard(h);
    await h.waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "确认框2", 5000);
    const dlgB = await dialog(h);
    R.dlgB = dlgB;
    await h.shot("b-discard-saved.png");
    assert(dlgB && dlgB.ok.indexOf("恢复并退出") >= 0, "已保存时按钮文案「恢复并退出」（" + (dlgB && dlgB.ok) + "）");
    assert(dlgB && /自动保存到服务器/.test(dlgB.msg) && /\d{2}:\d{2}/.test(dlgB.msg), "说明已自动保存及时间");
    /* 停留超过自动保存间隔：不能再落一版，弹窗也不能消失 */
    await sleep(4200);
    const dlgB2 = await dialog(h);
    const sB2 = await docState(h);
    assert(dlgB2 && dlgB2.open, "停留 4.2s 后确认框仍在");
    assert(sB2.title === sB1.title && sB2.updatedAt === sB1.updatedAt, "停留期间没有再自动保存");
    await clickDialog(h, "Ok");
    await h.waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "恢复后退出编辑", 20000);
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(baseline.title)}`, "阅读态标题恢复", 20000);
    const sB3 = await docState(h);
    R.serverRestored = { title: sB3.title, format: sB3.format, contentSame: sB3.content === baseline.content };
    await h.shot("b-discarded.png");
    assert(sB3.title === baseline.title, "服务器标题恢复为打开时标题（" + sB3.title + "）");
    assert(sB3.format === baseline.format, "服务器格式恢复为 markdown（" + sB3.format + "）");
    assert(sB3.content === baseline.content, "服务器正文与打开时逐字一致");
    assert((await toasts(h)).some(t => /已恢复打开时的版本/.test(t)), "提示「已恢复打开时的版本」");

    console.log("\n[C] 确认框停留后「继续编辑」：自动保存恢复");
    await enterEdit(h);
    await setTitle(h, baseline.title + "·继续编辑稿");
    await h.waitFor(`/已自动保存 · \\d{2}:\\d{2}/.test((document.getElementById("rrdInlineState")||{}).textContent||"")`, "第一次自动保存", 15000);
    await setTitle(h, baseline.title + "·继续编辑稿2");
    await clickDiscard(h);
    await h.waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "确认框3", 5000);
    await clickDialog(h, "Cancel");
    await sleep(300);
    const c1 = await h.evaluate(`(() => ({ editing:!!document.querySelector(".rrd-inline-title"), value:(document.querySelector(".rrd-inline-title")||{}).value||"" }))()`);
    assert(c1.editing && c1.value === baseline.title + "·继续编辑稿2", "取消后仍在编辑，未保存的标题保留");
    await h.waitFor(`/已自动保存 · \\d{2}:\\d{2}/.test((document.getElementById("rrdInlineState")||{}).textContent||"")`, "取消后自动保存恢复", 15000);
    const sC = await docState(h);
    R.serverC = sC.title;
    assert(sC.title === baseline.title + "·继续编辑稿2", "自动保存已把第二个标题落库");
    /* 收尾：放弃并恢复 */
    await clickDiscard(h);
    await h.waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "确认框4", 5000);
    await clickDialog(h, "Ok");
    await h.waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "收尾恢复退出", 20000);
    await sleep(600);
    assert((await docState(h)).title === baseline.title, "收尾后服务器回到打开时标题");

    console.log("\n[D] 他人先保存：放弃走「加载最新内容」");
    await enterEdit(h);
    await setTitle(h, baseline.title + "·本机冲突稿");
    /* 用另一条 API 请求模拟他人保存：拿最新 updatedAt 后改标题 */
    const other = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(stateId)});const u=await API.put("/api/req-docs/"+${JSON.stringify(stateId)},{title:${JSON.stringify(baseline.title + "·他人版本")},content:d.content,format:d.format,updatedAt:d.updatedAt});return {title:u.title};`);
    assert(other && other.title === baseline.title + "·他人版本", "模拟他人保存成功");
    await h.waitFor(`document.getElementById("rrdInlineState").classList.contains("is-bad")`, "本机自动保存遇 409", 15000);
    const dState = await stateText(h);
    assert(/他人修改/.test(dState), "状态提示他人修改（" + dState + "）");
    await clickDiscard(h);
    await h.waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "确认框5", 5000);
    const dlgD = await dialog(h);
    R.dlgD = dlgD;
    assert(dlgD && dlgD.ok.indexOf("加载最新内容") >= 0, "冲突时按钮文案「加载最新内容」（" + (dlgD && dlgD.ok) + "）");
    await clickDialog(h, "Ok");
    await h.waitFor(`!document.getElementById("reqDocReader").classList.contains("is-editing")`, "冲突后加载最新并退出", 20000);
    await h.waitFor(`(document.querySelector(".rrd-title-text")||{}).textContent === ${JSON.stringify(baseline.title + "·他人版本")}`, "阅读态显示他人最新标题", 20000);
    const sD = await docState(h);
    assert(sD.title === baseline.title + "·他人版本", "服务器保留他人版本，未被本机覆盖");
    await h.shot("d-conflict-latest.png");
  } catch (e) {
    failed++;
    console.log("  ERROR " + e.message);
  } finally {
    R.consoleErrors = h.errors.slice(0, 8);
    R.badResponses = h.bad.filter(x => !/^409 /.test(x)).slice(0, 8);
    if (stateId) await api(h, `try{await API.del("/api/req-docs/"+${JSON.stringify(stateId)});return {ok:true}}catch(e){return {err:e.message}}`).then(r => { R.cleanup = r; });
    console.log("\nRESULT =>", JSON.stringify(R, null, 1));
    console.log(failed ? ("FAILED " + failed) : "ALL PASS");
    h.close();
  }
  process.exit(failed ? 1 : 0);
})();
