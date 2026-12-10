/* 收口取证：消息页头精确尺寸、移动列表勾选、文档整页深链编辑保存/放弃、清理临时任务。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-09-全链路审计";
const WS = "SXk01";
const sleep = ms => new Promise(r => setTimeout(r, ms));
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
async function openBrowser(w, h, mobile) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-p3-"));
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
    async waitFor(expr, label, timeout = 20000) { const end = Date.now() + timeout; let last; while (Date.now() < end) { try { last = await hh.evaluate(expr); if (last) return last; } catch (e) { last = e.message; } await sleep(150); } throw new Error("等待超时：" + label + "（" + JSON.stringify(last) + "）"); },
    async shot(name) { await sleep(300); const r = await hh.call("Page.captureScreenshot", { format: "png", fromSurface: true }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64")); },
    close() { try { child.kill("SIGKILL"); } catch {} }
  };
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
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
async function api(h, code) { return h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");try{${code}}catch(e){return {__error:e.message,code:e.code};}})()`); }
async function go(h, hash, view) {
  await h.evaluate(`(() => { location.hash = ${JSON.stringify(hash)}; return true; })()`);
  await h.waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, view, 20000);
  await sleep(1000);
}

async function desktopDocs() {
  const h = await openBrowser(1440, 900, false);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    // 清理受限用户探针任务
    R.cleanup = await api(h, `
      const r = await API.get("/api/tasks/list", { q: "权限探针-应失败", pageSize: 50 });
      const rows = (r.items || r.list || r.rows || r.data || []).filter(x => String(x.title||"").indexOf("权限探针-应失败") === 0);
      const out = [];
      for (const t of rows) { try { await API.del("/api/tasks/" + t.id); out.push({id:t.id, ok:true}); } catch(e) { out.push({id:t.id, ok:false, err:e.message, code:e.code}); } }
      return { found: rows.map(x=>({id:x.id,title:x.title})), deleted: out };
    `);
    // 取文档列表
    const docs = await api(h, `const r = await API.getAllPages("/api/req-docs"); return (r||[]).map(d=>({id:d.id,title:d.title,format:d.format,chars:(d.content||"").length,projectId:d.projectId||d.reqId}));`);
    R.docs = (docs || []).slice(0, 12);
    const target = (docs || []).find(d => d.title && !/^UI审计/.test(d.title) && (d.format === "markdown" || d.format === "univer") && d.chars > 80) || (docs || []).find(d => d.title && !/^UI审计/.test(d.title));
    R.target = target;
    if (target) {
      // 整页导航到目标文档阅读态
      await h.call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(target.id) + "&view=read" });
      await h.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 25000);
      await h.waitFor(`(() => { const b=document.getElementById("reqDocReader"); return b && /./.test(b.innerText||"") && !/加载中/.test(b.innerText||""); })()`, "阅读正文", 25000);
      await sleep(1200);
      R.reader = await h.evaluate(`(() => { const r=document.getElementById('reqDocReader'); const t=document.querySelector('.rrd-title-text'); const e=document.querySelector('[data-rrd-edit-inline]'); return {hash:location.hash, title:t?t.innerText.trim():'', edit:!!e, len:(r?r.innerText:'').length}; })()`);
      await h.shot("p3-doc-reader.png");
      // 进入编辑
      await h.evaluate(`document.querySelector('[data-rrd-edit-inline]').click(); true`);
      await h.waitFor(`!!document.querySelector('.rrd-inline-title')`, "编辑态", 20000);
      await sleep(1800);
      R.edit = await h.evaluate(`(() => { const i=document.querySelector('.rrd-inline-title'); const r=i?i.getBoundingClientRect():null; const bar=document.querySelector('.rrd-inline-actions'); return {value:i?i.value:'', rect:r?{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}:null, inView:r? (r.top>=0&&r.bottom<=innerHeight):null, bar:bar?bar.innerText.replace(/\\s+/g,' ').trim():null, scrollY:Math.round(document.getElementById('view-requirements').scrollTop)}; })()`);
      await h.shot("p3-doc-edit.png");
      // 改标题并完成保存
      const newTitle = target.title + "·审";
      await h.evaluate(`(() => { const i=document.querySelector('.rrd-inline-title'); const s=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set; s.call(i, ${JSON.stringify(newTitle)}); i.dispatchEvent(new Event('input',{bubbles:true})); return i.value; })()`);
      await sleep(400);
      await h.evaluate(`document.querySelector('[data-rrd-inline="done"]').click(); true`);
      let saved = null;
      for (let i = 0; i < 40; i++) {
        saved = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(target.id)});return {title:d.title,updatedAt:d.updatedAt};`);
        if (saved && saved.title === newTitle) break;
        await sleep(400);
      }
      R.save = { attempted: newTitle, server: saved, ui: await h.evaluate(`(() => { const t=document.querySelector('.rrd-title-text'); return {title:t?t.innerText.trim():'', editing:!!document.querySelector('.rrd-inline-title'), toast:[...document.querySelectorAll('.toast,.toast-item')].map(x=>x.innerText.trim()).filter(Boolean).slice(-2)}; })()`) };
      await h.shot("p3-doc-saved.png");
      // 恢复标题
      R.restore = await api(h, `const d=await API.put("/api/req-docs/"+${JSON.stringify(target.id)}+"/title",{title:${JSON.stringify(target.title)}});return {title:d.title};`);
      // 放弃流程：整页重进
      await h.call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(target.id) + "&view=read" });
      await h.waitFor(`document.body.dataset.view === "requirements"`, "文档视图2", 25000);
      await h.waitFor(`(() => { const b=document.getElementById("reqDocReader"); return b && /./.test(b.innerText||"") && !/加载中/.test(b.innerText||""); })()`, "阅读正文2", 25000);
      await sleep(1000);
      await h.evaluate(`document.querySelector('[data-rrd-edit-inline]').click(); true`);
      await h.waitFor(`!!document.querySelector('.rrd-inline-title')`, "编辑态2", 20000);
      await sleep(1200);
      await h.evaluate(`(() => { const i=document.querySelector('.rrd-inline-title'); const s=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set; s.call(i, ${JSON.stringify(target.title + "·放弃")}); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
      await sleep(300);
      await h.evaluate(`document.querySelector('[data-rrd-inline="discard"]').click(); true`);
      await sleep(600);
      R.discardDialog = await h.evaluate(`(() => { const layers=[...document.querySelectorAll('.modal-layer')].filter(x=>x.offsetParent!==null); const l=layers[layers.length-1]; if(!l) return null; return {text:l.innerText.replace(/\\s+/g,' ').trim().slice(0,160), buttons:[...l.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean)}; })()`);
      await h.shot("p3-doc-discard.png");
      // 点「放弃修改」
      await h.evaluate(`(() => { const layers=[...document.querySelectorAll('.modal-layer')].filter(x=>x.offsetParent!==null); const l=layers[layers.length-1]; if(!l) return false; const b=[...l.querySelectorAll('button')].find(x=>/放弃修改/.test(x.innerText)); if(b){b.click();return true;} return false; })()`);
      await sleep(1500);
      const after = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(target.id)});return {title:d.title};`);
      R.discard = { server: after, ui: await h.evaluate(`(() => { const t=document.querySelector('.rrd-title-text'); return {title:t?t.innerText.trim():'', editing:!!document.querySelector('.rrd-inline-title')}; })()`) };
      await h.shot("p3-doc-discarded.png");
    }
    R.errors = h.errors.slice(0, 8); R.bad = h.bad.slice(0, 8);
    console.log("DOCS =>", JSON.stringify(R, null, 1));
  } finally { h.close(); }
}

async function mobileRects() {
  const h = await openBrowser(390, 844, true);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    await go(h, "#/messages", "messages");
    await sleep(1200);
    R.messages = await h.evaluate(`(() => {
      const rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};};
      const sub=document.getElementById('pageSub');
      const acts=document.getElementById('pageActions');
      const head=document.querySelector('#view-messages .view-head, #view-messages .page-head, .page-head');
      return {subText:sub?sub.innerText.replace(/\\s+/g,' ').trim():null, subRect:rect(sub), subStyle:sub?{ws:getComputedStyle(sub).whiteSpace,w:getComputedStyle(sub).width,fs:getComputedStyle(sub).fontSize,lh:getComputedStyle(sub).lineHeight}:null, actsText:acts?acts.innerText.replace(/\\s+/g,' ').trim():null, actsRect:rect(acts), headRect:rect(head), vw:innerWidth, overflowX:document.documentElement.scrollWidth>innerWidth+1};
    })()`);
    // 页面头部第一屏截图（含页头）
    await h.call("Page.captureScreenshot", { format: "png", fromSurface: true, clip: { x: 0, y: 0, width: 390, height: 260, scale: 2 } }).then(r => fs.writeFileSync(path.join(OUT, "m3-messages-head.png"), Buffer.from(r.data, "base64")));
    // 列表勾选
    await go(h, "#/list", "list");
    await sleep(1500);
    R.listBefore = await h.evaluate(`(() => { const rows=document.querySelectorAll('[data-row-check]'); const r0=rows[0]; return {rows:rows.length, firstRect:r0?(()=>{const b=r0.getBoundingClientRect();return{x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}})():null, firstVisible:r0?r0.offsetParent!==null:null, bulk:!!document.querySelector('.bulk-bar'), overflowX:document.documentElement.scrollWidth>innerWidth+1}; })()`);
    await h.evaluate(`(() => { const c=document.querySelector('[data-row-check]'); if(!c) return false; c.click(); return true; })()`);
    await sleep(900);
    R.listAfter = await h.evaluate(`(() => { const c=document.querySelector('[data-row-check]'); const bar=document.querySelector('.bulk-bar'); return {checked:c?c.checked:null, aria:c?c.getAttribute('aria-checked'):null, bulk:!!bar, bulkText:bar?bar.innerText.replace(/\\s+/g,' ').trim().slice(0,80):null}; })()`);
    await h.shot("m3-list-check.png");
    // 小触控目标统计（列表）
    R.taps = await h.evaluate(`(() => { const vis=el=>el.offsetParent!==null&&getComputedStyle(el).visibility!=='hidden'; const els=[...document.querySelectorAll('#view-list button, #view-list a, #view-list [role="button"], #view-list input, #view-list select')].filter(vis); const small=els.filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&(r.height<44||r.width<44);}); return {total:els.length, small:small.length, sample:small.slice(0,10).map(el=>({t:(el.innerText||el.getAttribute('aria-label')||el.getAttribute('title')||el.type||'').replace(/\\s+/g,' ').trim().slice(0,18), w:Math.round(el.getBoundingClientRect().width), h:Math.round(el.getBoundingClientRect().height)}))}; })()`);
    // 版本页
    await go(h, "#/set-versions", "set-versions");
    await sleep(1200);
    R.setVersions = await h.evaluate(`(() => { const tabs=document.querySelector('.tabs,.seg,.seg-tabs'); return {bodyView:document.body.dataset.view, overflowX:document.documentElement.scrollWidth>innerWidth+1, tabs:tabs?{sw:tabs.scrollWidth,cw:tabs.clientWidth}:null, text:document.querySelector('#view-set-versions')?document.querySelector('#view-set-versions').innerText.replace(/\\s+/g,' ').slice(0,120):''}; })()`);
    await h.shot("m3-set-versions.png");
    R.errors = h.errors.slice(0, 6); R.bad = h.bad.slice(0, 6);
    console.log("MOBILE =>", JSON.stringify(R, null, 1));
  } finally { h.close(); }
}

async function mobileDeep() {
  const h = await openBrowser(390, 844, true);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    await go(h, "#/messages", "messages");
    await sleep(1500);
    R.msg = await h.evaluate(`(() => {
      const rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}};
      const walker=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let chain=[]; const hits=[];
      while(walker.nextNode()){ const t=walker.currentNode.nodeValue||""; if(t.indexOf("顶栏铃铛")>=0){ const p=walker.currentNode.parentElement; if(p){ const r=p.getBoundingClientRect(); hits.push({tag:p.tagName,cls:(p.className||"").toString(),id:p.id,rect:rect(p),text:t.trim().slice(0,60),ws:getComputedStyle(p).whiteSpace,vis:p.offsetParent!==null}); } } }
      const vis=hits.find(x=>x.vis)||hits[0];
      let el=vis?document.getElementById(vis.id)||document.querySelector('.'+String(vis.cls).split(' ')[0]):null;
      el=vis?document.getElementById(vis.id):null;
      if(!vis||!vis.vis){ // 用可见文本重新定位
        const all=[...document.querySelectorAll('#view-messages *')].filter(x=>x.offsetParent!==null&&(x.innerText||'').indexOf('顶栏铃铛')>=0&&x.children.length===0);
        el=all[0]||null;
      }
      let cur=el; let depth=0;
      while(cur && cur!==document.body && depth++<8){ chain.push({tag:cur.tagName, cls:(cur.className||"").toString().slice(0,60), id:cur.id, text:(cur.innerText||"").replace(/\\s+/g," ").slice(0,70), rect:rect(cur), ws:getComputedStyle(cur).whiteSpace, display:getComputedStyle(cur).display, flex:getComputedStyle(cur).flex}); cur=cur.parentElement; }
      const subs=[...document.querySelectorAll('.view-sub,.page-sub,#pageSub,.pagehead-sub,.view-head-sub')].map(x=>({sel:x.id||x.className, text:(x.innerText||"").replace(/\\s+/g," ").slice(0,60), rect:rect(x), vis:x.offsetParent!==null}));
      return {hits, chain, subs, vw:innerWidth, scrollW:document.documentElement.scrollWidth};
    })()`);
    await h.call("Page.captureScreenshot", { format: "png", fromSurface: true, clip: { x: 0, y: 0, width: 390, height: 300, scale: 2 } }).then(r => fs.writeFileSync(path.join(OUT, "m4-messages-head.png"), Buffer.from(r.data, "base64")));
    // 列表
    await go(h, "#/list", "list");
    await sleep(2500);
    R.list = await h.evaluate(`(() => {
      const root=document.getElementById('view-list');
      const rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}};
      const checks=[...document.querySelectorAll('[data-row-check]')];
      const inputs=[...document.querySelectorAll('#view-list input[type=checkbox]')];
      const rows=[...document.querySelectorAll('#view-list .lrow, #view-list [data-row], #view-list .row')];
      return {text:(root?root.innerText:"").replace(/\\s+/g," ").slice(0,180), checks:checks.length, inputs:inputs.length, rows:rows.length, firstRow:rows[0]?{cls:rows[0].className,rect:rect(rows[0]),text:(rows[0].innerText||"").replace(/\\s+/g," ").slice(0,50)}:null, html:(root?root.innerHTML:"").slice(0,400)};
    })()`);
    await h.shot("m4-list.png");
    R.errors=h.errors.slice(0,5); R.bad=h.bad.slice(0,5);
    console.log("MOBILE2 =>", JSON.stringify(R, null, 1));
  } finally { h.close(); }
}

/* 放弃确认：标题改动 → 放弃 → 取消 → 再放弃并确认 */
async function desktopDiscard() {
  const h = await openBrowser(1440, 900, false);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    const id = "Dmxg20ub4nzocicwq";
    const before = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(id)});return {title:d.title};`);
    R.before = before;
    await h.call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(id) + "&view=read" });
    await h.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 25000);
    await h.waitFor(`(() => { const b=document.getElementById("reqDocReader"); return b && /./.test(b.innerText||"") && !/加载中/.test(b.innerText||""); })()`, "阅读正文", 25000);
    await sleep(1000);
    await h.evaluate(`document.querySelector('[data-rrd-edit-inline]').click(); true`);
    await h.waitFor(`!!document.querySelector('.rrd-inline-title')`, "编辑态", 20000);
    await sleep(900);
    await h.evaluate(`(() => { const i=document.querySelector('.rrd-inline-title'); const s=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set; s.call(i, ${JSON.stringify(before.title + "·放弃")}); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
    await sleep(250);
    R.dirty = await h.evaluate(`(() => { const s=document.getElementById('rrdInlineState'); return s?s.innerText.trim():null; })()`);
    await h.evaluate(`document.querySelector('[data-rrd-inline="discard"]').click(); true`);
    await sleep(700);
    R.dialog = await h.evaluate(`(() => { const d=document.getElementById('dlgConfirm'); if(!d) return null; const r=d.getBoundingClientRect(); return {open:d.classList.contains('open'), rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}, text:d.innerText.replace(/\\s+/g,' ').trim().slice(0,160), buttons:[...d.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean)}; })()`);
    await h.shot("p4-discard-confirm.png");
    // 先点「继续编辑」
    R.cancel = await h.evaluate(`(() => { const d=document.getElementById('dlgConfirm'); const b=[...d.querySelectorAll('button')].find(x=>/继续编辑/.test(x.innerText)); if(b){b.click();return true;} return false; })()`);
    await sleep(600);
    R.afterCancel = await h.evaluate(`(() => ({editing:!!document.querySelector('.rrd-inline-title'), value:(document.querySelector('.rrd-inline-title')||{}).value||'', open:document.getElementById('dlgConfirm').classList.contains('open')}))()`);
    // 再放弃并确认
    R.discardAgain = await h.evaluate(`(() => { const b=document.querySelector('[data-rrd-inline="discard"]'); if(!b)return false; b.click(); return true; })()`);
    await sleep(600);
    R.confirm = await h.evaluate(`(() => { const d=document.getElementById('dlgConfirm'); const b=[...d.querySelectorAll('button')].find(x=>/放弃修改/.test(x.innerText)); if(b){b.click();return true;} return false; })()`);
    await sleep(1600);
    R.after = await h.evaluate(`(() => { const t=document.querySelector('.rrd-title-text'); return {editing:!!document.querySelector('.rrd-inline-title'), title:t?t.innerText.trim():'', hash:location.hash}; })()`);
    R.server = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(id)});return {title:d.title};`);
    await h.shot("p4-discarded.png");
    R.errors=h.errors.slice(0,5); R.bad=h.bad.slice(0,5);
    console.log("DISCARD =>", JSON.stringify(R, null, 1));
  } finally { h.close(); }
}

async function restoreTitle() {
  const h = await openBrowser(1440, 900, false);
  try {
    await loginAs(h, "admin", "admin123");
    const r = await api(h, `const d=await API.put("/api/req-docs/Dmxg20ub4nzocicwq/title",{title:"深度链路方案 20261209113759"});return {title:d.title};`);
    console.log("RESTORE =>", JSON.stringify(r));
  } finally { h.close(); }
}

async function mobileHead() {
  const h = await openBrowser(390, 844, true);
  try {
    await loginAs(h, "admin", "admin123");
    await go(h, "#/messages", "messages");
    await sleep(1500);
    const r = await h.evaluate(`(() => {
      const rect=el=>{if(!el)return null;const b=el.getBoundingClientRect();return{x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}};
      const chip=document.querySelector('.msg-unread'); const head=document.querySelector('.msg-page-head'); const txt=document.querySelector('.msg-page-txt'); const acts=document.querySelector('.msg-page-head .manager-actions');
      return {chip:rect(chip), chipText:chip?chip.innerText:null, chipStyle:chip?{ws:getComputedStyle(chip).whiteSpace,flex:getComputedStyle(chip).flex,pad:getComputedStyle(chip).padding}:null, head:rect(head), txt:rect(txt), acts:rect(acts), actsText:acts?acts.innerText.replace(/\\s+/g,' ').trim():null};
    })()`);
    console.log("MOBILE_HEAD =>", JSON.stringify(r, null, 1));
  } finally { h.close(); }
}

async function deepLinkRepro() {
  const h = await openBrowser(1440, 900, false);
  const R = {};
  let docId = null;
  try {
    await loginAs(h, "admin", "admin123");
    await go(h, "#/requirements", "requirements");
    await sleep(2000);
    R.before = await h.evaluate(`(() => ({hash:location.hash, docs:document.querySelectorAll('[data-rs-doc]').length, reader:(document.getElementById('reqDocReader')||{}).innerText||''}))()`);
    const made = await api(h, `const p=await API.get("/api/reqs",{limit:5});const proj=(p.items||p)[0];const d=await API.post("/api/req-docs",{reqId:proj.id,title:"UI审计-深链复现-"+Date.now(),docType:"requirement"});return {id:d.id,title:d.title,reqId:d.reqId};`);
    R.made = made; docId = made.id;
    // 同页改 hash（应用内深链）
    await h.evaluate(`(() => { location.hash = "#/requirements?doc=" + ${JSON.stringify(made.id)} + "&view=read"; return true; })()`);
    await sleep(6000);
    R.samePage = await h.evaluate(`(() => { const r=document.getElementById('reqDocReader'); const rows=[...document.querySelectorAll('[data-rs-doc]')]; const sel=rows.find(x=>x.classList.contains('on')||x.getAttribute('aria-selected')==='true'); return {hash:location.hash, reader:(r?r.innerText:'').replace(/\\s+/g,' ').slice(0,120), loading:/加载中/.test(r?r.innerText:''), rows:rows.length, selected:sel?sel.getAttribute('data-rs-doc'):null, listHas:[...rows].some(x=>x.getAttribute('data-rs-doc')===${JSON.stringify(made.id)})}; })()`);
    await h.shot("p5-deeplink-samepage.png");
    // 整页导航（先离开再进入，确保真正重载）
    await h.call("Page.navigate", { url: "about:blank" });
    await sleep(600);
    await h.call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(made.id) + "&view=read" });
    await h.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 25000);
    await sleep(6000);
    R.fullPage = await h.evaluate(`(() => { const r=document.getElementById('reqDocReader'); const t=document.querySelector('.rrd-title-text'); const rows=[...document.querySelectorAll('[data-rs-doc]')]; return {hash:location.hash, reader:(r?r.innerText:'').replace(/\\s+/g,' ').slice(0,120), loading:/加载中/.test(r?r.innerText:''), title:t?t.innerText.trim():'', rows:rows.length, listHas:rows.some(x=>x.getAttribute('data-rs-doc')===${JSON.stringify(made.id)})}; })()`);
    await h.shot("p5-deeplink-fullpage.png");
  } finally {
    if (docId) {
      R.cleanup = await api(h, `try{await API.del("/api/req-docs/"+${JSON.stringify(docId)});return {ok:true}}catch(e){return {err:e.message}}`);
    }
    console.log("DEEPLINK =>", JSON.stringify(R, null, 1));
    h.close();
  }
}

async function docDebug() {
  const h = await openBrowser(1440, 900, false);
  let id = null;
  try {
    await loginAs(h, "admin", "admin123");
    const r = await api(h, `
      const p=await API.get("/api/reqs",{limit:5});const proj=(p.items||p)[0];
      const title="UI审计-最小载荷-"+Date.now();
      const d=await API.post("/api/req-docs",{reqId:proj.id,title:title,docType:"requirement"});
      const detail=await API.get("/api/req-docs/"+d.id);
      const list=await API.getAllPages("/api/req-docs");
      return {made:{id:d.id,title:d.title,status:d.status,docType:d.docType,format:d.format,visibility:d.visibility,memberIds:d.memberIds,categoryId:d.categoryId}, detail:{id:detail.id,visibility:detail.visibility}, inList:(list||[]).filter(x=>x.id===d.id).length, listTotal:(list||[]).length};
    `);
    id = r.made && r.made.id;
    console.log("DOCDEBUG_MIN =>", JSON.stringify(r, null, 1));
  } finally {
    if (id) await api(h, `try{await API.del("/api/req-docs/"+${JSON.stringify(id)});return 1}catch(e){return e.message}`);
    h.close();
  }
}

async function discardAfterAutoSave() {
  const h = await openBrowser(1440, 900, false);
  const R = {};
  const id = "Dmxg20ub4nzocicwq";
  try {
    await loginAs(h, "admin", "admin123");
    R.before = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(id)});return {title:d.title};`);
    await h.call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(id) + "&view=read" });
    await h.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 25000);
    await h.waitFor(`(() => { const b=document.getElementById("reqDocReader"); return b && /./.test(b.innerText||"") && !/加载中/.test(b.innerText||""); })()`, "阅读正文", 25000);
    await sleep(1000);
    await h.evaluate(`document.querySelector('[data-rrd-edit-inline]').click(); true`);
    await h.waitFor(`!!document.querySelector('.rrd-inline-title')`, "编辑态", 20000);
    await sleep(800);
    const title2 = R.before.title + "·自动保存后放弃";
    await h.evaluate(`(() => { const i=document.querySelector('.rrd-inline-title'); const s=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i),'value').set; s.call(i, ${JSON.stringify(title2)}); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
    await sleep(4200); // 等 2.5s 自动保存完成
    R.state = await h.evaluate(`(() => { const s=document.getElementById('rrdInlineState'); return s?s.innerText.trim():null; })()`);
    R.autoSaved = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(id)});return {title:d.title};`);
    await h.evaluate(`document.querySelector('[data-rrd-inline="discard"]').click(); true`);
    await sleep(900);
    R.dialog = await h.evaluate(`(() => { const d=document.getElementById('dlgConfirm'); return {open:!!(d&&d.classList.contains('open')), text:d?d.innerText.replace(/\\s+/g,' ').slice(0,80):null}; })()`);
    R.afterClick = await h.evaluate(`(() => { const t=document.querySelector('.rrd-title-text'); return {editing:!!document.querySelector('.rrd-inline-title'), title:t?t.innerText.trim():''}; })()`);
    await h.shot("p6-discard-after-autosave.png");
    R.serverAfter = await api(h, `const d=await API.get("/api/req-docs/"+${JSON.stringify(id)});return {title:d.title};`);
    R.restore = await api(h, `const d=await API.put("/api/req-docs/"+${JSON.stringify(id)}+"/title",{title:${JSON.stringify(R.before.title)}});return {title:d.title};`);
    console.log("DISCARD_AUTO =>", JSON.stringify(R, null, 1));
  } finally { h.close(); }
}

async function sweep() {
  const h = await openBrowser(1440, 900, false);
  try {
    await loginAs(h, "admin", "admin123");
    const r = await api(h, `
      const out={docs:[],tasks:[],docTitle:null};
      const dl=await API.getAllPages("/api/req-docs");
      for(const d of (dl||[])){ if(/^UI审计/.test(d.title||"")||/深链复现/.test(d.title||"")){ try{await API.del("/api/req-docs/"+d.id);out.docs.push(d.id+":"+d.title)}catch(e){out.docs.push("FAIL "+d.id+":"+e.message)} } }
      for(const q of ["权限探针","UI审计"]){ try{ const tr=await API.get("/api/tasks/list",{q:q,pageSize:100}); const rows=(tr.items||tr.list||tr.rows||[]); for(const t of rows){ if(String(t.title||"").indexOf(q)===0){ try{await API.del("/api/tasks/"+t.id);out.tasks.push(t.id+":"+t.title)}catch(e){out.tasks.push("FAIL "+t.id+":"+e.message)} } } }catch(e){out.tasks.push("QERR "+q+":"+e.message)} }
      const d=await API.get("/api/req-docs/Dmxg20ub4nzocicwq");out.docTitle=d.title;
      return out;
    `);
    console.log("SWEEP =>", JSON.stringify(r, null, 1));
  } finally { h.close(); }
}

async function tableAudit() {
  const h = await openBrowser(1440, 900, false);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    const pages = [["list","#/list"],["tree","#/tree"],["demands","#/demands"],["testcases","#/testcases"],["release","#/release"],["set-versions","#/set-versions"],["messages","#/messages"]];
    for (const [view, hash] of pages) {
      await go(h, hash, view);
      await sleep(1200);
      R[view] = await h.evaluate(`(() => {
        const vis=el=>el&&el.offsetParent!==null&&el.getBoundingClientRect().width>0;
        const wraps=[...document.querySelectorAll('.table-wrap,.tbl-wrap,.table-scroll,[class*="table"]')].filter(vis);
        const over=wraps.map(w=>({cls:w.className, sw:w.scrollWidth, cw:w.clientWidth, diff:w.scrollWidth-w.clientWidth})).filter(x=>x.diff>2).slice(0,4);
        const ctrls=[...document.querySelectorAll('.view.on button, .view.on select, .view.on input[type=search]')].filter(vis);
        const bar=[...document.querySelectorAll('.view.on .toolbar, .view.on .smart-list-bar, .view.on .filters, .view.on .list-tools')].filter(vis);
        const top=bar.map(b=>({cls:b.className, h:Math.round(b.getBoundingClientRect().height), ctrls:[...b.querySelectorAll('button,select,input')].filter(vis).length}));
        return {over, ctrls:ctrls.length, bars:top};
      })()`);
    }
    console.log("TABLES =>", JSON.stringify(R, null, 1));
  } finally { h.close(); }
}

const which = process.argv[2] || "all";
if (which === "docs" ) await desktopDocs();
else if (which === "mobile") await mobileRects();
else if (which === "mobile2") await mobileDeep();
else if (which === "discard") await desktopDiscard();
else if (which === "discard2") await discardAfterAutoSave();
else if (which === "restore") await restoreTitle();
else if (which === "mhead") await mobileHead();
else if (which === "deeplink") await deepLinkRepro();
else if (which === "docdebug") await docDebug();
else if (which === "sweep") await sweep();
else if (which === "tables") await tableAudit();
else { await desktopDocs(); await mobileRects(); }
