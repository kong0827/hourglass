/* MOB-2 扫描：390 下小控件的真实可点区域（含伪元素外扩）。只输出诊断，不改数据。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "SXk01";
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
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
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
  }
  send(method, params = {}, sid) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { resolve: res, reject: rej }));
  }
}
async function openBrowser(w, h) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-mob2-"));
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
  for (const d of ["Page", "Runtime", "Network"]) await cdp.send(d + ".enable", {}, sid);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sid); } catch { /* 忽略 */ }
  const hh = {
    call: (m, p) => cdp.send(m, p, sid), errors: cdp.errors,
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
    close() { try { child.kill("SIGKILL"); } catch { /* 忽略 */ } }
  };
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  return hh;
}
async function loginAs(h) {
  await h.call("Page.navigate", { url: BASE + "/login.html" });
  await h.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await h.evaluate(`(() => { const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));};set("uName","admin");set("uPass","admin123");document.getElementById("btnLogin").click();return true;})()`);
  await h.waitFor("location.pathname.indexOf('/login')===-1 && document.body && !!document.body.dataset.view", "登录完成");
  await h.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "初始化", 30000);
  await h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select",{});return true;})()`);
  await sleep(800);
}
async function go(h, view, ready) {
  await h.evaluate(`location.hash = "#/${view}"`);
  await h.waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, "进入 " + view, 20000);
  if (ready) await h.waitFor(ready, view + " 就绪", 25000);
  await sleep(900);
}

/* 在页面里量：中心 + 四向扫描，返回真实可点尺寸；只报 <44 的 */
const SCAN = `(() => {
  const inter = el => el && el.closest('button,a[href],input,select,summary,[role="button"],[role="tab"],[role="switch"],[data-mob-me]');
  const name = el => (el.getAttribute('aria-label') || el.title || el.innerText || el.value || '').trim().replace(/\\s+/g,' ').slice(0, 24);
  const out = [];
  const all = [...document.querySelectorAll('button,a[href],input,select,summary,[role="button"],[role="tab"],[role="switch"]')];
  for (const el of all) {
    if (el.closest('[hidden]') || el.closest('.modal-layer:not(.open)') || el.closest('.drawer-layer:not(.open)') || el.closest('.mob-sheet-layer:not(.open)')) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.bottom < 0 || r.top > innerHeight) continue; /* 只量首屏可见 */
    /* 输入框被 44px 的 label 包着：点 label 的留白同样能聚焦，不重复算小目标 */
    const lab = el.closest('label');
    if (lab && el.tagName === 'INPUT') {
      const lr = lab.getBoundingClientRect();
      if (lr.height >= 44 && lr.width >= 44) continue;
    }
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    /* 命中判定：点到的元素向上找交互祖先，必须是它自己 */
    const hits = (x, y) => {
      if (x < 1 || y < 1 || x > innerWidth - 1 || y > innerHeight - 1) return false;
      const t = document.elementFromPoint(x, y);
      return inter(t) === el || t === el;
    };
    if (!hits(cx, cy)) continue;
    let x0 = cx, x1 = cx;
    while (cx - x0 < 30 && hits(x0 - 1, cy)) x0--;
    while (x1 - cx < 30 && hits(x1 + 1, cy)) x1++;
    let y0 = cy, y1 = cy;
    while (cy - y0 < 30 && hits(cx, y0 - 1)) y0--;
    while (y1 - cy < 30 && hits(cx, y1 + 1)) y1++;
    const w = Math.round(x1 - x0), hgt = Math.round(y1 - y0);
    if (w < 44 || hgt < 44) {
      const rowBtn = el.closest('.mtc-ico, .mtc-chip, .icon-btn, .btn.xs, .btn.sm, .sv-empty-toggle-btn');
      out.push({ tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 40), name: name(el),
        w, h: hgt, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
        near: !!(rowBtn && rowBtn !== el) });
    }
  }
  return out;
})()`;

(async () => {
  const h = await openBrowser(390, 844);
  try {
    await loginAs(h);
    const views = [
      ["list", `!!document.querySelector("#view-list .smart-list-bar")`],
      ["mine", `!!document.querySelector("#view-mine .mw-page")`],
      ["demands", `!!document.querySelector("#demandBody") && document.querySelector("#demandBody").children.length>0`],
      ["testcases", `!!document.querySelector("#view-testcases") && document.querySelector("#view-testcases").offsetHeight>0`],
      ["messages", `!!document.getElementById("messagesBody") && document.getElementById("messagesBody").children.length>0`],
      ["profile", `!!document.getElementById("view-profile")`]
    ];
    const R = {};
    for (const [view, ready] of views) {
      await go(h, view, ready);
      const rows = await h.evaluate(SCAN);
      R[view] = rows;
      console.log("\n== " + view + " " + rows.length + " 个 <44px");
      rows.slice(0, 20).forEach(x => console.log("   " + x.tag + " [" + x.cls + "] \"" + x.name + "\" " + x.w + "x" + x.h + " @" + x.rect.join(",")));
    }
    console.log("\nERRORS", JSON.stringify(h.errors.slice(0, 5)));
  } catch (e) {
    console.log("ERROR", e.message);
  } finally {
    h.close();
  }
  process.exit(0);
})();
