/* 探针：文档阅读态 DOM、列表行/批量条 DOM（2026-12-09）。 */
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-probe-"));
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
async function api(h, code) { return h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");try{${code}}catch(e){return {__error:e.message,code:e.code};}})()`); }

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const h = await openBrowser(1440, 900);
  try {
    await loginAs(h, USER, PASS);
    const A="Dmxg20ub4nzocicwq";
    await h.call("Page.navigate",{url:BASE+"/#/requirements?doc="+A+"&view=read"});
    await h.waitFor(`!!document.querySelector('[data-rrd-edit-inline]') && (document.getElementById('reqDocReader')||{}).innerText.length>50`,"阅读页",30000);
    await sleep(1200);
    await h.evaluate(`(() => { document.querySelector('[data-rrd-edit-inline]').click(); return true; })()`);
    await h.waitFor(`!!document.querySelector('.rrd-inline-title')`,"编辑态",30000);
    await sleep(1200);
    const st = await h.evaluate(`(() => {
      const el=document.querySelector('.rrd-inline-title'); const r=el.getBoundingClientRect(); const cs=getComputedStyle(el);
      const tt=document.querySelector('.rrd-title-text'); const rt=tt?tt.getBoundingClientRect():null;
      return {value:el.value, rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}, color:cs.color, bg:cs.backgroundColor, border:cs.border, fontSize:cs.fontSize, opacity:cs.opacity, visibility:cs.visibility, display:cs.display, zIndex:cs.zIndex, titleTextRect:rt?{x:Math.round(rt.x),y:Math.round(rt.y),w:Math.round(rt.width),h:Math.round(rt.height)}:null};
    })()`);
    console.log("titleInput =>", JSON.stringify(st,null,1));
    await h.shot("probe-doc-title-input.png");
    // 滚到顶部，看标题
    await h.evaluate(`(() => { const v=document.getElementById('view-requirements'); if(v) v.scrollTop=0; return true; })()`);
    await sleep(600);
    await h.shot("probe-doc-title-input-top.png");
  } finally { h.close(); }
}
main().catch(e => { console.error(e); process.exit(1); });
