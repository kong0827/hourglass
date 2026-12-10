/* 全链路功能与交互审计 第二批（2026-12-09/10）：列表批量、搜索空态、文档编辑保存、深链一致性、暗色、键盘。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-09-全链路审计";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TASK_ID = "Kmxgaxi313iixpmyi";
let DOC_ID = "";
const DOC_TITLE = "UI审计文档-" + String(Date.now()).slice(-6);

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-func2-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=" + w + "," + h, "about:blank"], { stdio: "ignore" });
  const pf = path.join(profile, "DevToolsActivePort"); let port = null;
  for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(pf, "utf8").split("\n")[0]); } catch { await sleep(100); } }
  let v; for (let i = 0; i < 80 && !v; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) v = await r.json(); } catch { await sleep(200); } }
  const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener("open", r, { once: true }); ws.addEventListener("error", j, { once: true }); });
  const cdp = new Cdp(ws); const t = await cdp.send("Target.createTarget", { url: "about:blank" });
  const sid = (await cdp.send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(d + ".enable", {}, sid);
  const hh = {
    call: (m, p) => cdp.send(m, p, sid), errors: cdp.errors, bad: cdp.bad,
    async evaluate(expr) { const r = await hh.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text); return r.result ? r.result.value : undefined; },
    async waitFor(expr, label, timeout = 30000) { const end = Date.now() + timeout; let last; while (Date.now() < end) { try { last = await hh.evaluate(expr); if (last) return last; } catch (e) { last = e.message; } await sleep(150); } throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）"); },
    async shot(name) { await sleep(300); const r = await hh.call("Page.captureScreenshot", { format: "png", fromSurface: true }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64")); },
    close() { try { child.kill("SIGKILL"); } catch {} }
  };
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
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
async function go(h, view, waitView) {
  await h.evaluate(`(() => { location.hash = ${JSON.stringify("#/" + view)}; return true; })()`);
  await h.waitFor(`document.body.dataset.view === ${JSON.stringify(waitView || view)}`, view, 20000);
  await sleep(900);
}
async function api(h, code) { return h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");try{${code}}catch(e){return {__error:e.message,code:e.code};}})()`); }

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const R = { at: new Date().toISOString(), checks: {} };
  const h = await openBrowser(1440, 900);
  const rec = (k, v) => { R.checks[k] = v; console.log(k + " => " + JSON.stringify(v).slice(0, 900)); };
  try {
    await loginAs(h, USER, PASS);
    // 清理上轮临时数据
    const cleaned = await api(h, `const out={removed:[]};try{await API.del("/api/tasks/${TASK_ID}");out.task=true}catch(e){out.task=e.message}
      try{for(const id of ["Dmxgaxos1ykgzldlf","Dmxgbi4bn2lwm773v"]){try{await API.del("/api/req-docs/"+id);out.removed.push(id)}catch(e){}}}catch(e){}
      try{const p=await API.get("/api/req-docs",{keyword:"UI审计文档-",limit:50});for(const d of (p.items||[])){try{await API.del("/api/req-docs/"+d.id);out.removed.push(d.id)}catch(e){}}}catch(e){out.listErr=e.message}
      return out;`);
    rec("cleanup", cleaned);

    // 新建一篇测试文档（挂在第一个可见项目下）
    const made = await api(h, `const p=await API.get("/api/reqs",{limit:5});const proj=(p.items||p)[0];if(!proj) return {err:"no project"};const d=await API.post("/api/req-docs",{reqId:proj.id,title:${JSON.stringify(DOC_TITLE)},docType:"requirement"});return {id:d.id,title:d.title,reqId:d.reqId,format:d.format,project:proj.name};`);
    DOC_ID = made && made.id || "";
    rec("docCreate", made);
    if (!DOC_ID) throw new Error("文档创建失败，无法继续文档流程");

    /* 1. 列表：单行勾选 → 批量条 → 取消；全选当前页 */
    await go(h, "list", "list");
    await h.waitFor(`!!document.querySelector('#view-list [data-row-check]')`, "列表行", 30000);
    await sleep(600);
    const base = await h.evaluate(`(() => {
      const cbs=[...document.querySelectorAll('#view-list [data-row-check]')];
      return {rows:cbs.length, loaded:(document.getElementById('view-list').innerText.match(/已载入\\s*\\d+/)||[])[0]||"", total:(document.getElementById('view-list').innerText.match(/共\\s*\\d+\\s*项/)||[])[0]||""};
    })()`);
    await h.evaluate(`(() => { document.querySelector('#view-list [data-row-check]').click(); return true; })()`);
    await h.waitFor(`(document.querySelector('#view-list').innerText||"").includes("已选 1 项")`, "批量条", 8000);
    const bulk1 = await h.evaluate(`(() => {
      const bar=document.querySelector('#view-list .bulk-bar'); const r=bar?bar.getBoundingClientRect():null;
      return {text:(bar?bar.innerText:"").replace(/\\s+/g," ").slice(0,160), buttons:bar?[...bar.querySelectorAll("button")].map(b=>b.innerText.trim()).filter(Boolean):[], rect:r?{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}:null, overflowX:bar?bar.scrollWidth>bar.clientWidth+1:null};
    })()`);
    await h.shot("f2-bulk-1.png");
    await h.evaluate(`(() => { const b=document.querySelector('#view-list [data-bulk="clear"]'); if(b) b.click(); return true; })()`);
    await sleep(600);
    const cleared = await h.evaluate(`(() => ({bar:!!document.querySelector('#view-list .bulk-bar'), checked:document.querySelectorAll('#view-list [data-row-check]:checked').length}))()`);
    await h.evaluate(`(() => { const a=document.querySelector('#view-list [data-list-select-all]'); a.click(); return true; })()`);
    await sleep(900);
    const bulkAll = await h.evaluate(`(() => {
      const bar=document.querySelector('#view-list .bulk-bar');
      const n=(bar?bar.innerText:"").match(/已选\\s*(\\d+)\\s*项/);
      return {text:(bar?bar.innerText:"").replace(/\\s+/g," ").slice(0,80), n:n?Number(n[1]):0, checked:document.querySelectorAll('#view-list [data-row-check]:checked').length, hasSelectAll:!!document.querySelector('#view-list [data-bulk="all"]')};
    })()`);
    await h.shot("f2-bulk-all.png");
    await h.evaluate(`(() => { const b=document.querySelector('#view-list [data-bulk="clear"]'); if(b) b.click(); return true; })()`);
    rec("listBulk", { base, bulk1, cleared, bulkAll });

    /* 2. 列表：搜索无结果 → 清空入口 */
    await h.evaluate(`(() => { const el=document.getElementById("searchInput"); el.focus(); el.value=""; return true; })()`);
    await h.call("Input.insertText", { text: "zzz-no-such-task-2026" });
    await sleep(2200);
    const emptySearch = await h.evaluate(`(() => {
      const root=document.getElementById('view-list');
      const clear=document.getElementById('searchClear');
      const empty=[...root.querySelectorAll('.empty,.empty-state,.hg-empty,[data-empty]')].filter(x=>x.offsetParent!==null)[0];
      return {rows:root.querySelectorAll('[data-row-check]').length, emptyText:empty?empty.innerText.replace(/\\s+/g," ").slice(0,120):"", clearVisible:!!(clear&&clear.offsetParent!==null), clearLabel:clear?clear.getAttribute("aria-label"):"", inputValue:document.getElementById('searchInput').value, filterBarText:document.getElementById('searchWrap')?.className||""};
    })()`);
    await h.shot("f2-list-empty-search.png");
    await h.evaluate(`(() => { const c=document.getElementById('searchClear'); if(c) c.click(); return true; })()`);
    await sleep(1400);
    const afterClear = await h.evaluate(`(() => ({q:document.getElementById('searchInput').value, rows:document.querySelectorAll('#view-list [data-row-check]').length}))()`);
    rec("listSearch", { emptySearch, afterClear });

    /* 3a. 新建文档深链（已知风险：正文停在加载中） */
    const newDocInfo = await api(h, `const d=await API.get("/api/req-docs/${DOC_ID}");return {id:d.id,title:d.title,format:d.format,reqId:d.reqId};`);
    await h.evaluate(`(() => { location.hash = "#/requirements?doc=${DOC_ID}&view=read"; return true; })()`);
    await sleep(7000);
    const newDocDeep = await h.evaluate(`(() => ({
      hash:location.hash, title:document.title,
      reader:(document.getElementById('reqDocReader')||{}).innerText?.replace(/\s+/g," ").slice(0,120)||"",
      loading:!!document.querySelector('#reqDocReader .rrd-empty') && (document.getElementById('reqDocReader')||{}).innerText.indexOf("加载中")>=0,
      edit:!!document.querySelector('[data-rrd-edit-inline]')
    }))()`);
    await h.shot("f2-doc-new-deeplink.png");
    rec("docNewDeepLink", { newDocInfo, newDocDeep });

    /* 3b. 使用既有文档验证阅读 → 编辑 → 保存 → 放弃拦截 */
    const docs = await api(h, `const p=await API.get("/api/req-docs",{limit:30});return (p.items||p).map(d=>({id:d.id,title:d.title,format:d.format}));`);
    const docA = (docs||[]).find(d=>/深度链路方案/.test(d.title)) || (docs||[])[0];
    if (docA) {
      await h.evaluate(`(() => { location.reload(); return true; })()`);
      await sleep(5000);
      await h.waitFor(`document.body && !!document.body.dataset.view`, "刷新后", 30000);
      await h.evaluate(`(() => { location.hash = "#/requirements?doc=" + ${JSON.stringify(docA.id)} + "&view=read"; return true; })()`);
      await h.waitFor(`!!document.querySelector('[data-rrd-edit-inline]') && (document.getElementById('reqDocReader')||{}).innerText.length>50`, "既有文档阅读页", 30000);
      await sleep(1200);
      const reader = await h.evaluate(`(() => {
        const b=document.querySelector('[data-rrd-edit-inline]');
        return {title:(document.querySelector('#reqDocReader .rrd-title-text')||{}).innerText||"", editBtn:{text:b.innerText.trim(),disabled:b.disabled}, hash:location.hash};
      })()`);
      await h.shot("f2-doc-reader.png");
      await h.evaluate(`(() => { document.querySelector('[data-rrd-edit-inline]').click(); return true; })()`);
      await h.waitFor(`!!document.querySelector('.rrd-inline-actions [data-rrd-inline="done"]')`, "文档编辑态", 30000);
      await sleep(1200);
      const editState = await h.evaluate(`(() => {
        const input=document.querySelector('.rrd-inline-title');
        const done=document.querySelector('.rrd-inline-actions [data-rrd-inline="done"]');
        return {hasTitleInput:!!input, title:input?input.value:"", doneVisible:!!(done&&done.offsetParent!==null), state:(document.getElementById('rrdInlineState')||{}).innerText||"", canvas:!!document.querySelector('#reqDocReaderBody canvas,.rrd-editcanvas canvas')};
      })()`);
      await h.shot("f2-doc-edit.png");
      const originalTitle = docA.title;
      const newTitle = originalTitle + "-已编辑";
      await h.evaluate(`(() => { const el=document.querySelector('.rrd-inline-title'); el.value=${JSON.stringify(newTitle)}; el.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
      await sleep(700);
      await h.evaluate(`(() => { const b=document.querySelector('.rrd-inline-actions [data-rrd-inline="done"]'); b.click(); return true; })()`);
      await sleep(2500);
      const saved = await api(h, `const d=await API.get("/api/req-docs/${docA.id}");return {title:d.title,updatedAt:d.updatedAt};`);
      const afterSaveUi = await h.evaluate(`(() => ({toast:[...document.querySelectorAll('.toast,.hg-toast')].map(x=>x.innerText.trim()).filter(Boolean).slice(-2), editing:!!document.querySelector('.rrd-inline-actions'), titleText:(document.querySelector('#reqDocReader .rrd-title-text')||{}).innerText||""}))()`);
      // 再进编辑改标题后点放弃，验证确认框
      await h.evaluate(`(() => { document.querySelector('[data-rrd-edit-inline]').click(); return true; })()`);
      await h.waitFor(`!!document.querySelector('.rrd-inline-actions [data-rrd-inline="done"]')`, "再次编辑", 30000);
      await sleep(900);
      await h.evaluate(`(() => { const el=document.querySelector('.rrd-inline-title'); el.value=${JSON.stringify(newTitle + "-放弃")}; el.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
      await sleep(500);
      await h.evaluate(`(() => { document.querySelector('.rrd-inline-actions [data-rrd-inline="discard"]').click(); return true; })()`);
      await sleep(700);
      const discardModal = await h.evaluate(`(() => { const m=document.querySelector('.modal-layer'); return m?{text:m.innerText.replace(/\s+/g," ").slice(0,140), buttons:[...m.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean)}:null; })()`);
      await h.shot("f2-doc-discard-confirm.png");
      if (discardModal) {
        await h.evaluate(`(() => { const m=document.querySelector('.modal-layer'); const b=[...m.querySelectorAll('button')].find(x=>/继续编辑/.test(x.innerText)); if(b) b.click(); return true; })()`);
        await sleep(500);
      }
      const discardResult = await h.evaluate(`(() => ({editing:!!document.querySelector('.rrd-inline-actions'), title:(document.querySelector('.rrd-inline-title')||{}).value||""}))()`);
      // 还原标题
      await h.evaluate(`(() => { const el=document.querySelector('.rrd-inline-title'); if(!el) return false; el.value=${JSON.stringify(originalTitle)}; el.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
      await sleep(500);
      await h.evaluate(`(() => { const b=document.querySelector('.rrd-inline-actions [data-rrd-inline="done"]'); if(b) b.click(); return true; })()`);
      await sleep(2200);
      const restored = await api(h, `const d=await API.get("/api/req-docs/${docA.id}");return {title:d.title};`);
      rec("docFlow", { docA, reader, editState, newTitle, saved, afterSaveUi, discardModal, discardResult, restored });
    }

    /* 4. 文档间切换：正文更新但地址栏不变 */
    let switchInfo = null;
    if (docA) {
      const beforeHash = await h.evaluate(`location.hash`);
      const target = (docs||[]).find(d => d.id !== docA.id);
      if (target) {
        await h.evaluate(`(() => { const row=[...document.querySelectorAll('[data-rs-doc]')].find(x=>x.getAttribute('data-rs-doc')===${JSON.stringify(target.id)}); if(row){row.click(); return true;} return false; })()`);
        await sleep(3500);
        const afterClick = await h.evaluate(`(() => ({hash:location.hash, title:document.title, readerTitle:(document.querySelector('#reqDocReader .rrd-title-text')||{}).innerText||""}))()`);
        await h.evaluate(`(() => { history.back(); return true; })()`);
        await sleep(1800);
        const afterBack = await h.evaluate(`(() => ({hash:location.hash, view:document.body.dataset.view, title:document.title}))()`);
        switchInfo = { beforeHash, target, afterClick, afterBack };
        await h.shot("f2-doc-switch.png");
      }
    }
    rec("docSwitch", switchInfo);

    /* 5. 暗色模式：颜色与表面检查 */
    await go(h, "list", "list");
    await h.evaluate(`(() => { const b=document.getElementById('btnTheme'); if(b) b.click(); return true; })()`);
    await sleep(1000);
    const dark = await h.evaluate(`(() => {
      const parse=c=>{const m=c.match(/rgba?\\(([^)]+)\\)/); if(!m) return null; const a=m[1].split(',').map(Number); return {r:a[0],g:a[1],b:a[2],a:a[3]===undefined?1:a[3]};};
      const lum=c=>{const s=[c.r,c.g,c.b].map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*s[0]+0.7152*s[1]+0.0722*s[2]};
      const ratio=(a,b)=>{const l1=lum(a),l2=lum(b);return ((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)).toFixed(2)};
      const el=document.querySelector('#view-list .view-page')||document.getElementById('view-list');
      const table=document.querySelector('#view-list table, #view-list .list-grid');
      const bodyBg=parse(getComputedStyle(document.body).backgroundColor);
      const viewBg=parse(getComputedStyle(el).backgroundColor);
      const text=parse(getComputedStyle(el).color);
      const card=document.querySelector('#view-list .card, #view-list .panel, #view-list table');
      const cardBg=card?parse(getComputedStyle(card).backgroundColor):null;
      const input=document.getElementById('searchInput');
      const inputBg=input?parse(getComputedStyle(input).backgroundColor):null;
      return {theme:document.documentElement.getAttribute('data-theme'), bodyBg:getComputedStyle(document.body).backgroundColor, viewBg:getComputedStyle(el).backgroundColor, textColor:getComputedStyle(el).color, cardBg:card?getComputedStyle(card).backgroundColor:null, inputBg:input?getComputedStyle(input).backgroundColor:null, contrastText:viewBg&&text?ratio(viewBg,text):null, contrastCard:cardBg&&text?ratio(cardBg,text):null, tableHeadBg:table?getComputedStyle(table).backgroundColor:null};
    })()`);
    await h.shot("f2-dark-list.png");
    await go(h, "messages", "messages");
    await h.shot("f2-dark-messages.png");
    const darkMsg = await h.evaluate(`(() => { const el=document.getElementById('view-messages'); const p=getComputedStyle(el); const n=(document.querySelector('#view-messages .msg-item,#view-messages .m-item')||el); return {bg:p.backgroundColor, color:p.color, itemBg:getComputedStyle(n).backgroundColor, itemColor:getComputedStyle(n).color}; })()`);
    rec("darkMode", { list: dark, messages: darkMsg });
    await h.evaluate(`(() => { const b=document.getElementById('btnTheme'); if(b) b.click(); return true; })()`);
    await sleep(600);

    /* 6. 键盘：⌘K 记一条、/ 聚焦搜索、Esc 关闭 */
    await go(h, "list", "list");
    await h.evaluate(`(() => { document.body.focus(); const e=new KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}); document.dispatchEvent(e); return true; })()`);
    await sleep(700);
    const cmdK = await h.evaluate(`(() => {
      const dlg=[...document.querySelectorAll('.modal-layer, dialog, [role=dialog]')].filter(x=>x.offsetParent!==null);
      const t=document.activeElement;
      return {dialogs:dlg.map(x=>({text:x.innerText.replace(/\\s+/g," ").slice(0,80)})).slice(0,3), active:{tag:t.tagName,id:t.id,placeholder:t.getAttribute('placeholder')||''}, paletteOpen:!!document.getElementById('dlgQuickCapture')&&!document.getElementById('dlgQuickCapture').hidden};
    })()`);
    await h.shot("f2-key-cmdk.png");
    await h.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); document.body.click(); return true; })()`);
    await sleep(500);
    await h.evaluate(`(() => { document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'/',bubbles:true})); return true; })()`);
    await sleep(500);
    const slash = await h.evaluate(`(() => ({active:{tag:document.activeElement.tagName,id:document.activeElement.id}, value:document.activeElement.value}))()`);
    rec("keyboard", { cmdK, slash });

    /* 7. 清理本轮临时文档 */
    const cleaned2 = await api(h, `const out={};try{await API.del("/api/req-docs/${DOC_ID}");out.doc=true}catch(e){out.doc=e.message}return out;`);
    rec("cleanup2", cleaned2);
    rec("errorsDuringRun", { console: h.errors.slice(-8), http: h.bad.slice(-8) });
  } finally { h.close(); }
  fs.writeFileSync(path.join(OUT, "functional-audit-2.json"), JSON.stringify(R, null, 2));
  console.log("DONE");
}
main().catch(e => { console.error(e); process.exit(1); });
