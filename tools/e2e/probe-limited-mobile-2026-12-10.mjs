/* 权限用户 + 390 移动端取证（2026-12-10）。 */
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-lim-"));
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

async function limited() {
  const h = await openBrowser(1440, 900, false);
  const R = {};
  try {
    await loginAs(h, "shiyabin", "admin123");
    const who = await h.evaluate(`(async()=>{const m=await import("./js/core/state.js");const u=m.rt.currentUser||{};return {id:u.id,name:u.name,role:u.role,roleName:u.roleName,platformAdmin:u.platformAdmin,wsRole:u.wsRole,wsRoleName:u.wsRoleName,spaceRole:m.rt.spaceRole,projects:(m.rt.projects||[]).length};})()`);
    R.who = who;
    R.nav = await h.evaluate(`(() => [...document.querySelectorAll('#side .nav-main a, #side .nav a, .sidebar a')].filter(x=>x.offsetParent!==null).map(x=>x.innerText.replace(/\\s+/g," ").trim()).filter(Boolean))()`);
    await go(h, "#/board", "board");
    R.board = await h.evaluate(`(() => { const b=document.getElementById('btnNew'); const vis=el=>el&&el.offsetParent!==null; return {newVisible:vis(b), newDisabled:b?b.disabled:null, newText:b?b.innerText.trim():"", menuItems:[...document.querySelectorAll('#newMenu [data-new]')].map(x=>({k:x.dataset.new,hidden:x.hidden}))}; })()`);
    R.createDenied = await api(h, `const p=await API.get("/api/reqs",{limit:3});const proj=(p.items||p)[0];const t=await API.post("/api/tasks",{title:"权限探针-应失败",reqId:proj?proj.id:null,type:"task"});return {id:t.id,title:t.title};`);
    await go(h, "#/settings", "settings");
    R.settings = await h.evaluate(`(() => { const top=document.querySelector('[data-set-act="save-space"]'); const st=el=>el?{disabled:!!el.disabled,opacity:getComputedStyle(el).opacity,text:el.innerText.trim()}:null; const tabs=[...document.querySelectorAll('[data-set-tab]')].filter(x=>x.offsetParent!==null).map(x=>x.innerText.trim()); return {save:st(top), tabs, note:document.querySelector('.set-actions-pagehead .foot-note')?.innerText||""}; })()`);
    await go(h, "#/requirements", "requirements");
    await sleep(1200);
    R.docs = await h.evaluate(`(() => { const rows=[...document.querySelectorAll('[data-reqdoc],[data-rs-doc]')].filter(x=>x.offsetParent!==null); return {count:rows.length, first:rows.slice(0,5).map(x=>({id:x.getAttribute('data-reqdoc')||x.getAttribute('data-rs-doc'),title:x.innerText.replace(/\\s+/g," ").slice(0,40)})), newBtn:[...document.querySelectorAll('#view-requirements button')].filter(x=>x.offsetParent!==null&&/新建文档/.test(x.innerText)).map(x=>({text:x.innerText.trim(),disabled:x.disabled}))}; })()`);
    if (R.docs.first && R.docs.first[0]) {
      await h.call("Page.navigate", { url: BASE + "/#/requirements?doc=" + encodeURIComponent(R.docs.first[0].id) + "&view=read" });
      await h.waitFor(`document.body.dataset.view === "requirements"`, "文档页", 20000);
      await sleep(3500);
      R.docReader = await h.evaluate(`(() => { const e=document.querySelector('[data-rrd-edit-inline]'); const r=document.getElementById('reqDocReader'); return {reader:(r?r.innerText:"")?.replace(/\\s+/g," ").slice(0,100), edit:!!e, editDisabled:e?e.disabled:null, editTitle:e?e.title:"", perm:(document.querySelector('.rrd-perm-btn')||{}).innerText||""}; })()`);
      await h.shot("l-doc-reader.png");
    }
    // 访问一个不可见项目
    R.projects = await api(h, `const p=await API.get("/api/reqs",{limit:50});return (p.items||[]).map(x=>({id:x.id,name:x.name}));`);
    await h.shot("l-board.png");
    console.log("LIMITED =>", JSON.stringify(R, null, 1));
  } finally { h.close(); }
}

async function mobile() {
  const h = await openBrowser(390, 844, true);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    // 消息中心
    await go(h, "#/messages", "messages");
    await sleep(1200);
    R.messages = await h.evaluate(`(() => {
      const root=document.getElementById('view-messages');
      const sub=document.querySelector('#view-messages .view-sub,#view-messages .page-sub,.view-sub');
      const btns=[...root.querySelectorAll('button')].filter(x=>x.offsetParent!==null&&/通知偏好|全部标为已读/.test(x.innerText));
      const sr=sub?sub.getBoundingClientRect():null;
      return {subText:(sub?sub.innerText:"").replace(/\\s+/g," ").slice(0,80), subRect:sr?{x:Math.round(sr.x),y:Math.round(sr.y),w:Math.round(sr.width),h:Math.round(sr.height)}:null, btns:btns.map(b=>({t:b.innerText.trim(),r:(x=>({x:Math.round(x.x),y:Math.round(x.y),w:Math.round(x.width),h:Math.round(x.height)}))(b.getBoundingClientRect())})), headRect:(()=>{const hd=root.querySelector('.view-head,.page-head');if(!hd)return null;const r=hd.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}})(), overflow:document.documentElement.scrollWidth>window.innerWidth+1};
    })()`);
    await h.shot("m2-messages.png");

    // 设置页签溢出
    await go(h, "#/settings", "settings");
    R.settings = await h.evaluate(`(() => {
      const tabs=document.querySelector('.set-tabs,.settings-tabs,[data-set-tabs]');
      const all=[...document.querySelectorAll('[data-set-tab]')].filter(x=>x.offsetParent!==null);
      return {tabsText:all.map(x=>x.innerText.trim()), strip: tabs?{sw:tabs.scrollWidth,cw:tabs.clientWidth,overflow:tabs.scrollWidth>tabs.clientWidth+1}:null, docOverflow:document.documentElement.scrollWidth>window.innerWidth+1};
    })()`);
    await h.shot("m2-settings.png");

    // 文档阅读：空态提示与目录位置
    await go(h, "#/requirements", "requirements");
    await sleep(1200);
    R.docPage = await h.evaluate(`(() => {
      const tree=document.getElementById('reqDocSplitTree'), reader=document.getElementById('reqDocReader');
      const tr=tree?tree.getBoundingClientRect():null, rr=reader?reader.getBoundingClientRect():null;
      return {mode:document.body.className, tree:tr?{y:Math.round(tr.y),h:Math.round(tr.height)}:null, reader:rr?{y:Math.round(rr.y),h:Math.round(rr.height)}:null, readerText:(reader?reader.innerText:"").replace(/\\s+/g," ").slice(0,120)};
    })()`);
    // 找一篇文档进入阅读
    const firstDoc = await h.evaluate(`(() => { const r=document.querySelector('[data-rs-doc]'); return r?r.getAttribute('data-rs-doc'):null; })()`);
    if (firstDoc) {
      await h.evaluate(`(() => { const r=document.querySelector('[data-rs-doc="'+${JSON.stringify(firstDoc)}+'"]'); if(r) r.click(); return true; })()`);
      await sleep(3000);
      R.docRead = await h.evaluate(`(() => {
        const tree=document.getElementById('reqDocSplitTree'), reader=document.getElementById('reqDocReader');
        const tr=tree?tree.getBoundingClientRect():null, rr=reader?reader.getBoundingClientRect():null;
        return {tree:tr?{y:Math.round(tr.y),h:Math.round(tr.height),visible:tree.offsetParent!==null}:null, reader:rr?{y:Math.round(rr.y),h:Math.round(rr.height)}:null, readerText:(reader?reader.innerText:"").replace(/\\s+/g," ").slice(0,140), hasMobileDir:document.body.innerHTML.includes('上方目录')};
      })()`);
      await h.shot("m2-doc-reader.png");
    }

    // 列表：勾选后的批量条溢出 + 触控目标
    await go(h, "#/list", "list");
    await sleep(1500);
    R.list = await h.evaluate(`(() => {
      const root=document.getElementById('view-list');
      const cb=root.querySelector('[data-row-check]'); if(cb) cb.click();
      const bar=root.querySelector('.bulk-bar');
      const small=[...root.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();return b.offsetParent!==null&&r.height>0&&r.height<44;}).map(b=>({t:(b.innerText||b.getAttribute('aria-label')||'').trim().slice(0,16),h:Math.round(b.getBoundingClientRect().height)})).slice(0,10);
      return {checked:!!cb&&cb.checked, bar:!!bar, barOverflow:bar?bar.scrollWidth>bar.clientWidth+1:null, barW:bar?Math.round(bar.getBoundingClientRect().width):null, barScrollW:bar?bar.scrollWidth:null, small, docOverflow:document.documentElement.scrollWidth>window.innerWidth+1};
    })()`);
    await sleep(800);
    await h.shot("m2-list-selected.png");

    // 版本页
    const ver = await api(h, `const p=await API.get("/api/versions",{limit:3});return (p.items||[]).slice(0,1).map(v=>v.id);`);
    if (ver && ver[0]) {
      await h.call("Page.navigate", { url: BASE + "/#/version?id=" + encodeURIComponent(ver[0]) });
      await h.waitFor(`document.body.dataset.view === "version"`, "版本页", 20000);
      await sleep(1500);
      R.version = await h.evaluate(`(() => { const root=document.getElementById('view-version'); const tabs=[...root.querySelectorAll('.tab,.vt-tab,[role=tab]')].filter(x=>x.offsetParent!==null); return {tabCount:tabs.length, tabTexts:tabs.map(x=>x.innerText.trim()).slice(0,10), overflow:document.documentElement.scrollWidth>window.innerWidth+1, text:(root.innerText||"").replace(/\\s+/g," ").slice(0,120)}; })()`);
      await h.shot("m2-version.png");
    }
    console.log("MOBILE =>", JSON.stringify(R, null, 1));
  } finally { h.close(); }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const which = process.argv[2] || "all";
  if (which === "limited" || which === "all") await limited();
  if (which === "mobile" || which === "all") await mobile();
}
main().catch(e => { console.error(e); process.exit(1); });
