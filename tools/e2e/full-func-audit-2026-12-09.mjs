/* 全链路功能与交互审计（2026-12-09）：核心流程实测 + 边缘状态取证。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const OUT = process.env.AUDIT_OUT || "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-09-全链路审计";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TAG = "UI审计" + String(Date.now()).slice(-6);

function findChrome() {
  for (const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean)) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.bad = []; ws.addEventListener("message", e => this.onMessage(e.data)); }
  onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
    if (m.method === "Runtime.exceptionThrown") { const d = m.params.exceptionDetails; this.errors.push((d.exception && d.exception.description) || d.text); }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
    if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && m.params.response.url.includes("/api/")) this.bad.push(m.params.response.status + " " + m.params.response.url.replace(BASE, ""));
  }
  send(method, params = {}, sid) { const id = ++this.id; this.ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params })); return new Promise((res, rej) => this.pending.set(id, { resolve: res, reject: rej })); }
}
async function openBrowser(w, h) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-func-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=" + w + "," + h, "about:blank"], { stdio: "ignore" });
  const pf = path.join(profile, "DevToolsActivePort"); let port = null;
  for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(pf, "utf8").split("\n")[0]); } catch { await sleep(100); } }
  let v; for (let i = 0; i < 80 && !v; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) v = await r.json(); } catch { await sleep(200); } }
  const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener("open", r, { once: true }); ws.addEventListener("error", j, { once: true }); });
  const cdp = new Cdp(ws); const t = await cdp.send("Target.createTarget", { url: "about:blank" });
  const sid = (await cdp.send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(d + ".enable", {}, sid);
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sid).catch(() => {});
  const hh = {
    call: (m, p) => cdp.send(m, p, sid), errors: cdp.errors, bad: cdp.bad,
    async evaluate(expr) { const r = await hh.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text); return r.result ? r.result.value : undefined; },
    async waitFor(expr, label, timeout = 20000) { const end = Date.now() + timeout; let last; while (Date.now() < end) { try { last = await hh.evaluate(expr); if (last) return last; } catch (e) { last = e.message; } await sleep(150); } throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）"); },
    async shot(name) { await sleep(300); const r = await hh.call("Page.captureScreenshot", { format: "png", fromSurface: true }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64")); },
    close() { try { child.kill("SIGKILL"); } catch {} }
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
  await sleep(700);
}
async function go(h, view, waitView) {
  await h.evaluate(`(() => { location.hash = ${JSON.stringify("#/" + view)}; return true; })()`);
  await h.waitFor(`document.body.dataset.view === ${JSON.stringify(waitView || view)}`, view, 20000);
  await sleep(900);
}
async function api(h, code) {
  return h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");try{${code}}catch(e){return {__error:e.message, code:e.code};}})()`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const R = { at: new Date().toISOString(), tag: TAG, checks: {}, created: {} };
  const h = await openBrowser(1440, 900);
  const rec = (k, v) => { R.checks[k] = v; console.log(k + " => " + JSON.stringify(v).slice(0, 500)); };
  try {
    await loginAs(h, USER, PASS);
    await go(h, "mine", "mine");

    /* 1. AI 引导条：关闭是否记住 */
    const before = await h.evaluate(`(() => { const b=document.querySelector("[data-ai-onb-dismiss]"); const bar=b&&b.closest(".ai-onb,.onb-bar,.ai-tour-bar")||b; return {visible:!!(b&&b.offsetParent!==null), barText:(bar?bar.innerText:"").slice(0,60), barH: bar?Math.round(bar.getBoundingClientRect().height):0}; })()`);
    if (before.visible) {
      await h.evaluate(`(() => { document.querySelector("[data-ai-onb-dismiss]").click(); return true; })()`);
      await sleep(500);
    }
    const after = await h.evaluate(`!!document.querySelector("[data-ai-onb-dismiss]") && document.querySelector("[data-ai-onb-dismiss]").offsetParent !== null`);
    await h.call("Page.reload"); await sleep(1500);
    await h.waitFor(`document.body && document.body.dataset.view`, "刷新后", 20000); await sleep(1200);
    const afterReload = await h.evaluate(`!!document.querySelector("[data-ai-onb-dismiss]") && document.querySelector("[data-ai-onb-dismiss]").offsetParent !== null`);
    rec("aiTour", { before, visibleAfterDismiss: after, visibleAfterReload: afterReload });

    /* 2. 全局搜索 */
    await h.evaluate(`(() => { document.getElementById("btnGlobalSearch").click(); return true; })()`);
    await h.waitFor(`!document.getElementById("dlgSearch").hidden`, "搜索面板");
    await h.evaluate(`(() => { const el=document.getElementById("paletteInput"); el.value="流程引擎"; el.dispatchEvent(new Event("input",{bubbles:true})); return true; })()`);
    await sleep(1400);
    const search = await h.evaluate(`(() => { const d=document.getElementById("dlgSearch"); const items=[...d.querySelectorAll(".palette-item")].filter(x=>x.offsetParent!==null); return {count:items.length, first:items.slice(0,4).map(x=>x.innerText.replace(/\\s+/g," ").slice(0,50)), hasEmpty:/没有|未找到/.test(d.innerText)}; })()`);
    await h.shot("f-global-search.png");
    rec("globalSearch", search);
    await h.evaluate(`(() => { document.getElementById("paletteInput").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); return true; })()`);
    await sleep(300);

    /* 3. 设置只读状态：管理员非空间主 */
    await go(h, "settings", "settings");
    await sleep(700);
    const setState = await h.evaluate(`(() => {
      const top=document.querySelector('[data-set-act="save-space"]'); const inner=document.getElementById("btnWsSave");
      const name=document.getElementById("wsNameInput");
      const st=el=>el?{h:Math.round(el.getBoundingClientRect().height),disabled:!!el.disabled,opacity:getComputedStyle(el).opacity,bg:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}:null;
      return {top:st(top), inner:st(inner), nameDisabled:name?name.disabled:null, nameReadOnly:name?name.readOnly:null, note:document.querySelector(".set-actions-pagehead .foot-note")?.innerText||""};
    })()`);
    rec("adminSpaceSettings", setState);

    /* 4. 工作项：新建 → 编辑 → 脏关闭拦截 → 删除 */
    await go(h, "board", "board");
    await h.evaluate(`(() => { document.getElementById("btnNew").click(); return true; })()`);
    await h.waitFor(`!document.getElementById("newMenu").hidden`, "新建菜单");
    await h.evaluate(`(() => { document.querySelector('#newMenu [data-new="task"]').click(); return true; })()`);
    await h.waitFor(`document.getElementById("taskDrawer").classList.contains("on") && !!document.getElementById("iTitle")`, "工作项抽屉");
    await sleep(500);
    const taskTitle = TAG + "-工作项";
    await h.evaluate(`(() => { const el=document.getElementById("iTitle"); el.value=${JSON.stringify(taskTitle)}; el.dispatchEvent(new Event("input",{bubbles:true})); return true; })()`);
    const projSet = await h.evaluate(`(() => { const s=document.getElementById("iReq"); const opts=[...s.options].map(o=>({v:o.value,t:o.text})); const cand=opts.find(o=>/外接/.test(o.t))||opts.find(o=>o.v); if(cand){s.value=cand.v;s.dispatchEvent(new Event("change",{bubbles:true}));} return cand||null; })()`);
    await sleep(300);
    await h.evaluate(`(() => { document.getElementById("btnSaveTask").click(); return true; })()`);
    await h.waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "保存后关闭", 15000);
    const toastText = await h.evaluate(`(() => { const t=[...document.querySelectorAll(".toast")].filter(x=>x.offsetParent!==null); return t.map(x=>x.innerText.replace(/\\s+/g," ")).slice(-2); })()`);
    const found = await api(h, `const p=await API.get("/api/tasks/list",{q:${JSON.stringify(taskTitle)},limit:10});return (p.items||[]).filter(t=>t.title===${JSON.stringify(taskTitle)}).map(t=>({id:t.id,title:t.title,reqId:t.reqId,status:t.boardColumn}));`);
    R.created.task = (found && found[0] && found[0].id) || "";
    rec("taskCreate", { projSet, toastText, found });

    if (R.created.task) {
      await h.evaluate(`import("./js/core/task-actions.js").then(m=>m.openTaskById(${JSON.stringify(R.created.task)}))`);
      await h.waitFor(`document.getElementById("taskDrawer").classList.contains("on")`, "打开工作项");
      await sleep(500);
      const readMode = await h.evaluate(`(() => ({title:document.getElementById("taskDrawerTitle")?.innerText||"", readVisible:!document.getElementById("drawerReadOverview").hidden, editVisible:!document.getElementById("drawerEditOverview").hidden, primary:[...document.querySelectorAll("#taskDrawer .btn.primary")].filter(b=>b.offsetParent!==null).map(b=>b.innerText.trim())}))()`);
      await h.evaluate(`(() => { document.getElementById("btnDrawerEdit").click(); return true; })()`);
      await sleep(400);
      await h.evaluate(`(() => { const el=document.getElementById("iTitle"); el.value=${JSON.stringify(taskTitle + "改")}; el.dispatchEvent(new Event("input",{bubbles:true})); return true; })()`);
      await h.evaluate(`(() => { document.getElementById("btnCloseTask").click(); return true; })()`);
      await sleep(500);
      const guard = await h.evaluate(`(() => {
        const layer=[...document.querySelectorAll(".modal-layer,.dlg-layer,.confirm-layer")].find(x=>x.offsetParent!==null);
        const d=document.querySelector("#taskDrawer");
        return {stillOpen:d.classList.contains("on"), modal: layer?layer.innerText.replace(/\\s+/g," ").slice(0,160):"", modalVisible:!!layer};
      })()`);
      await h.shot("f-task-dirty-guard.png");
      /* 取消离开，继续保存改名 */
      await h.evaluate(`(() => { const b=[...document.querySelectorAll("button")].find(x=>x.offsetParent!==null && /取消|继续编辑|留在/.test(x.innerText) && !x.closest("#taskDrawer")); if(b) b.click(); return true; })()`);
      await sleep(300);
      await h.evaluate(`(() => { document.getElementById("btnSaveTask").click(); return true; })()`);
      await h.waitFor(`!document.getElementById("taskDrawer").classList.contains("on")`, "保存改动", 15000);
      const afterEdit = await api(h, `const t=await API.get("/api/tasks/"+${JSON.stringify(R.created.task)});return {title:t.title,revision:t.revision};`);
      rec("taskEdit", { readMode, guard, afterEdit });
    }

    /* 5. 列表筛选无结果 + 批量条 */
    await go(h, "list", "list");
    await sleep(600);
    await h.evaluate(`(() => { const el=document.getElementById("searchInput"); el.value="zzz-no-result-"+Date.now(); el.dispatchEvent(new Event("input",{bubbles:true})); return true; })()`);
    await sleep(1800);
    const emptySearch = await h.evaluate(`(() => { const box=document.querySelector("#view-list .empty,.empty-state,.hg-empty,.list-empty,[data-empty]"); return {text:box?box.innerText.replace(/\\s+/g," ").slice(0,120):"", rows:document.querySelectorAll("#view-list tbody tr").length}; })()`);
    await h.shot("f-list-no-result.png");
    await h.evaluate(`(() => { const b=document.getElementById("searchClear"); if(b) b.click(); return true; })()`);
    await sleep(1200);
    /* 勾选两行看批量条 */
    const sel = await h.evaluate(`(() => { const boxes=[...document.querySelectorAll("#view-list tbody tr input[type=checkbox]")].filter(x=>x.offsetParent!==null); boxes.slice(0,2).forEach(b=>b.click()); return boxes.length; })()`);
    await sleep(600);
    const bulk = await h.evaluate(`(() => { const bar=document.querySelector("[data-bulk-bar], .bulk-bar, .list-bulk"); const btns=[...document.querySelectorAll("[data-bulk]")].filter(b=>b.offsetParent!==null).map(b=>b.innerText.trim()); return {barText:bar?bar.innerText.replace(/\\s+/g," ").slice(0,220):"", btns, count:btns.length}; })()`);
    await h.shot("f-list-bulk.png");
    rec("listFilterBulk", { emptySearch, checkboxes: sel, bulk });
    await h.evaluate(`(() => { document.querySelector("[data-bulk=clear]")?.click(); document.getElementById("searchClear")?.click(); return true; })()`);

    /* 6. 文档：新建 → 阅读 → 编辑 → 保存 */
    const proj = await api(h, `const p=await API.get("/api/projects"); return (p.items||[]).slice(0,1).map(x=>({id:x.id,name:x.name}));`);
    const projId = proj && proj[0] ? proj[0].id : "";
    const doc = await api(h, `return await API.post("/api/req-docs",{reqId:${JSON.stringify(projId)},title:${JSON.stringify(TAG + "-文档")},docType:"requirement"});`);
    R.created.doc = doc && doc.id;
    if (R.created.doc) {
      await h.call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(R.created.doc) + "&view=read" });
      await h.waitFor(`document.body.dataset.view === "requirements"`, "文档页", 20000);
      await h.waitFor(`!!document.querySelector("[data-rrd-edit-inline]")`, "阅读页", 20000);
      await sleep(800);
      const readDoc = await h.evaluate(`(() => { const b=document.querySelector("[data-rrd-edit-inline]"); return {editText:b?b.innerText.trim():"", title:document.body.innerText.split("\\n").filter(x=>x.trim()).slice(0,6)}; })()`);
      await h.evaluate(`(() => { document.querySelector("[data-rrd-edit-inline]").click(); return true; })()`);
      await h.waitFor(`!document.getElementById("reqDocEditPage").hidden && !!document.querySelector("#reqDocEditPage .sun-editor-editable")`, "编辑页", 30000);
      await sleep(1500);
      const editable = await h.evaluate(`(() => { const ed=document.querySelector("#reqDocEditPage .sun-editor-editable"); if(!ed) return null; ed.focus(); const sel=window.getSelection(); const r=document.createRange(); r.selectNodeContents(ed); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); document.execCommand("insertText",false,"\\n审计写入：验证阅读页进入编辑、输入与保存。" ); return {html:ed.innerHTML.slice(0,200)}; })()`);
      await sleep(500);
      const saveBtn = await h.evaluate(`(() => { const b=document.getElementById("reqDocSave"); return {visible:!!(b&&b.offsetParent!==null), disabled:b?b.disabled:null, text:b?b.innerText.trim():""}; })()`);
      await h.shot("f-doc-edit.png");
      let saved = null;
      if (saveBtn.visible && !saveBtn.disabled) {
        await h.evaluate(`(() => { document.getElementById("reqDocSave").click(); return true; })()`);
        await sleep(2500);
        saved = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(R.created.doc)});return {revision:d.revision,hasText:(d.content||d.body||"").includes("审计写入"),contentLen:(d.content||d.body||"").length};`);
      }
      rec("docFlow", { readDoc, editable, saveBtn, saved });
    }

    /* 7. 版本详情 + 发布计划详情（打开既有数据） */
    const versions = await api(h, `const p=await API.get("/api/versions",{reqId:${JSON.stringify(projId)},includeCovering:1});return (p.items||[]).slice(0,2).map(v=>({id:v.id,name:v.name,status:v.status}));`);
    if (versions && versions[0]) {
      await h.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(versions[0].id) });
      await h.waitFor(`document.body.dataset.view === "version"`, "版本详情", 20000);
      await sleep(1500);
      const vd = await h.evaluate(`(() => ({title:document.getElementById("pageTitleText")?.innerText||"", tabs:[...document.querySelectorAll("#view-version .tab,.set-tab,.vt-tab,[role=tab]")].filter(x=>x.offsetParent!==null).map(x=>x.innerText.trim()).slice(0,10), textLen:document.getElementById("view-version").innerText.length, primary:[...document.querySelectorAll("#view-version .btn.primary")].filter(x=>x.offsetParent!==null).map(x=>x.innerText.trim())}))()`);
      await h.shot("f-version-detail.png");
      rec("versionDetail", vd);
    }

    /* 8. 通知铃铛 / 消息已读交互（只开面板不写） */
    await h.evaluate(`(() => { const b=document.getElementById("btnGlobalSearch"); if(b) return true; return false; })()`);
    await h.evaluate(`(() => { document.getElementById("btnAlert").click(); return true; })()`);
    await h.waitFor(`!document.getElementById("alertPanel").hidden`, "通知面板");
    await sleep(600);
    const alert = await h.evaluate(`(() => { const p=document.getElementById("alertPanel"); return {text:p.innerText.replace(/\\s+/g," ").slice(0,200), h:Math.round(p.getBoundingClientRect().height), items:[...p.querySelectorAll("button")].filter(x=>x.offsetParent!==null).length}; })()`);
    await h.shot("f-alert-panel.png");
    rec("alertPanel", alert);
    await h.evaluate(`(() => { document.getElementById("btnAlert").click(); return true; })()`);

    /* 9. 清理工作项（删除临时项） */
    if (R.created.task) await api(h, `await API.del("/api/tasks/"+${JSON.stringify(R.created.task)}).catch(()=>{});return true;`);
    if (R.created.doc) await api(h, `await API.del("/api/req-docs/"+${JSON.stringify(R.created.doc)}).catch(()=>{});return true;`);

    /* 10. 控制台错误汇总 */
    rec("errorsDuringRun", { console: h.errors.slice(-10), http: h.bad.slice(-10) });
    await h.shot("f-final.png");
  } finally {
    h.close();
  }
  fs.writeFileSync(path.join(OUT, "functional-audit.json"), JSON.stringify(R, null, 2));
  console.log("DONE");
}
main().catch(e => { console.error(e); process.exit(1); });
