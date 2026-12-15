/* 2026-12-15 侧栏「通知中心」入口验收（含方案 A 命名区分）：
 *   1) 桌面侧栏「我的」组顺序：我的工作 / 通知中心 / 定时提醒 / 周回顾；
 *      「定时提醒」用时钟图标、title=定时提醒，顶栏铃铛名称为「通知中心」
 *   2) 点击进入通知中心：view=messages、导航高亮 aria-current、页标题、铃铛仍在；
 *      左栏分组「通知 / 到期」、入口「到期事项」，无「截止提醒」残留
 *   3) 未读徽标与铃铛同源：侧栏 .nav-cnt 与 #alertDot 同显同隐、99+ 封顶
 *   4) 侧栏收起（rail）时徽标不占位、入口仍可点；进入定时提醒页标题为「定时提醒」
 *   5) 移动端「更多视图」我的组含通知中心、定时提醒并可直达；无横向滚动
 *   6) 铃铛浮层页签为「通知 / 到期事项」；快速记录文案指向「定时提醒」
 * 运行前需 8081 预览 + 8080 后端在线。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "SXk01";
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-15-消息侧栏入口";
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
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.bad = [];
    ws.addEventListener("message", e => this.onMessage(e.data));
  }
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-msgnav-"));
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
      await sleep(300);
      const r = await hh.call("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, "base64"));
    },
    close() { try { child.kill("SIGKILL"); } catch { /* 忽略 */ } }
  };
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 640 });
  return hh;
}
async function loginAs(h) {
  await h.call("Page.navigate", { url: BASE + "/login.html" });
  await h.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await h.evaluate(`(() => { const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,v);el.dispatchEvent(new Event("input",{bubbles:true}));};set("uName","admin");set("uPass","admin123");document.getElementById("btnLogin").click();return true;})()`);
  await h.waitFor("location.pathname.indexOf('/login')===-1 && document.body && !!document.body.dataset.view", "登录完成");
  await h.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser)`, "初始化", 30000);
  await h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");const list=await API.get("/api/workspaces");const arr=Array.isArray(list)?list:(list&&list.list)||[];const pick=arr.find(x=>x.id===${JSON.stringify(WS)})||arr.find(x=>x.type==="shared")||arr[0];if(pick)await API.post("/api/workspaces/"+pick.id+"/select",{});return pick&&pick.id;})()`);
  await sleep(800);
  await h.evaluate(`(()=>{ try{
    localStorage.setItem("sl-tour-v1","1");
    const s=document.querySelector("[data-ai-tour-skip],[data-wc-skip]");if(s)s.click();
    localStorage.removeItem("ds.rail");
  }catch(e){} return true; })()`);
  await sleep(300);
}
let failed = 0;
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };

(async () => {
  const R = {};
  const h = await openBrowser(1440, 900);
  try {
    await loginAs(h);

    console.log("\n[D1] 桌面侧栏「我的」组入口顺序");
    await h.waitFor(`document.body.dataset.layout === "desktop"`, "桌面布局", 8000);
    await sleep(500);
    const nav = await h.evaluate(`(() => {
      const items=[...document.querySelectorAll("#sideNav .nav-item")];
      const myTitle=items.map(b=>(b.querySelector(".nl")||{}).textContent||"");
      const m=document.getElementById("navMessages");
      const rm=document.querySelector('#sideNav .nav-item[data-view="reminders"]');
      const rmSvg=rm?rm.querySelector("svg"):null;
      const bell=document.getElementById("btnAlert");
      const r=m?m.getBoundingClientRect():null;
      const side=document.querySelector(".sidebar").getBoundingClientRect();
      return { first4:myTitle.slice(0,4), has:!!m, label:m?m.innerText.trim():"",
        rmTitle:rm?rm.getAttribute("title"):"", rmLabel:rm?rm.innerText.trim():"",
        rmIcon:rmSvg?(rmSvg.querySelector("circle")?"clock":(rmSvg.querySelector("path")||[]).length? "bell":"other"):"",
        bellTitle:bell?bell.title:"", bellAria:bell?bell.getAttribute("aria-label"):"",
        visible:!!(r&&r.width>0&&r.height>0&&r.left>=side.left-1&&r.right<=side.right+1),
        cntHidden:document.getElementById("navMsgCnt")?document.getElementById("navMsgCnt").hidden:null };
    })()`);
    R.nav = nav;
    assert(nav.has && nav.visible, "侧栏出现「通知中心」入口");
    assert(JSON.stringify(nav.first4) === JSON.stringify(["我的工作","通知中心","定时提醒","周回顾"]),
      "「我的」组顺序 我的工作 / 通知中心 / 定时提醒 / 周回顾（" + nav.first4.join(" / ") + "）");
    assert(nav.rmLabel === "定时提醒" && nav.rmTitle === "定时提醒", "「定时提醒」入口文案与 title 统一（" + nav.rmLabel + " / " + nav.rmTitle + "）");
    assert(nav.rmIcon === "clock", "「定时提醒」使用时钟图标，与顶栏铃铛区分（" + nav.rmIcon + "）");
    assert(nav.bellTitle.indexOf("通知中心") === 0 && nav.bellAria.indexOf("通知中心") === 0,
      "顶栏铃铛名称为「通知中心」（" + nav.bellTitle + "）");
    await h.shot("1-desktop-sidebar-mine-1440.png");

    console.log("\n[D2] 点击侧栏入口进入通知中心");
    await h.evaluate(`document.getElementById("navMessages").click()`);
    await h.waitFor(`document.body.dataset.view === "messages"`, "进入通知中心", 15000);
    await h.waitFor(`!!document.getElementById("messagesBody") && document.getElementById("messagesBody").children.length > 0`, "消息正文", 20000);
    await sleep(600);
    const enter = await h.evaluate(`(() => {
      const m=document.getElementById("navMessages");
      const on=[...document.querySelectorAll("#sideNav .nav-item.on")].map(b=>(b.querySelector(".nl")||{}).textContent||"");
      const bell=document.getElementById("btnAlert"), br=bell?bell.getBoundingClientRect():null;
      return { view:document.body.dataset.view, title:document.getElementById("pageTitleText").textContent.trim(),
        on:on, aria:m.getAttribute("aria-current"), bellVisible:!!(br&&br.width>0&&br.height>0) };
    })()`);
    R.enter = enter;
    await h.shot("2-desktop-messages-from-nav-1440.png");
    assert(enter.view === "messages" && enter.title === "通知中心", "进入通知中心页（标题 " + enter.title + "）");
    assert(enter.on.length === 1 && enter.on[0] === "通知中心" && enter.aria === "page", "仅「通知中心」高亮且 aria-current=page");
    assert(enter.bellVisible, "顶栏铃铛仍保留");
    const railTxt = await h.evaluate(`(() => {
      const b=document.getElementById("messagesBody");
      const titles=[...b.querySelectorAll(".msg-rail-title")].map(x=>x.textContent.trim());
      const due=b.querySelector("[data-msg-due]");
      return { titles: titles, dueLabel: due?due.innerText.replace(/\\s+/g," ").trim():"", all:b.innerText };
    })()`);
    R.msgRail = railTxt.titles;
    assert(JSON.stringify(railTxt.titles) === JSON.stringify(["通知","到期"]),
      "通知中心左栏分组为「通知 / 到期」（" + railTxt.titles.join(" / ") + "）");
    assert(/到期事项/.test(railTxt.dueLabel) && !/截止提醒/.test(railTxt.all),
      "左栏入口为「到期事项」，页面无「截止提醒」残留（" + railTxt.dueLabel + "）");

    console.log("\n[D3] 未读徽标与铃铛同源");
    const sync = await h.evaluate(`(async () => {
      const { notifyState, renderBellBadge } = await import("./js/core/notifications.js");
      const orig = notifyState.unread, out = {};
      const snap = () => {
        const c=document.getElementById("navMsgCnt"), d=document.getElementById("alertDot"), m=document.getElementById("navMessages");
        return { cntHidden:c.hidden, cntText:c.textContent, dotHidden:d.hidden, dotText:d.textContent, hasUnread:m.classList.contains("has-unread") };
      };
      try {
        notifyState.unread = 5; renderBellBadge(); out.five = snap();
        notifyState.unread = 120; renderBellBadge(); out.many = snap();
        notifyState.unread = 0; renderBellBadge(); out.zero = snap();
      } finally { notifyState.unread = orig; renderBellBadge(); }
      return out;
    })()`);
    R.sync = sync;
    assert(!sync.five.cntHidden && sync.five.cntText === "5" && sync.five.dotText === "5" && sync.five.hasUnread, "5 条未读：侧栏与铃铛都显示 5");
    assert(sync.many.cntText === "99+" && sync.many.dotText === "99+", "超 99 封顶显示 99+");
    assert(sync.zero.cntHidden && sync.zero.dotHidden && !sync.zero.hasUnread, "0 条未读：两处都隐藏、无 has-unread");

    console.log("\n[D4] 收起态（rail）徽标不占位，入口仍可点");
    await h.evaluate(`document.getElementById("btnRail").click()`);
    await h.waitFor(`document.body.classList.contains("side-rail")`, "进入 rail", 5000);
    await sleep(400);
    const rail = await h.evaluate(`(() => {
      const c=document.getElementById("navMsgCnt"), m=document.getElementById("navMessages");
      const cs=getComputedStyle(c), mr=m.getBoundingClientRect(), sr=document.querySelector(".sidebar").getBoundingClientRect();
      return { cntDisplay:cs.display, itemVisible:mr.width>0&&mr.height>0&&mr.left>=sr.left-1&&mr.right<=sr.right+1,
        overflowX:document.documentElement.scrollWidth>innerWidth+1 };
    })()`);
    R.rail = rail;
    await h.shot("3-desktop-sidebar-rail-1440.png");
    assert(rail.cntDisplay === "none", "rail 态侧栏角标隐藏（display:none）");
    assert(rail.itemVisible && !rail.overflowX, "rail 态入口可见且无横向溢出");
    await h.evaluate(`document.querySelector('#sideNav .nav-item[data-view="reminders"]').click()`);
    await h.waitFor(`document.body.dataset.view === "reminders"`, "rail 点击定时提醒", 15000);
    await sleep(600);
    const rmPage = await h.evaluate(`(() => ({
      view:document.body.dataset.view,
      title:document.getElementById("pageTitleText").textContent.trim(),
      aria:document.getElementById("view-reminders").getAttribute("aria-label"),
      on:[...document.querySelectorAll("#sideNav .nav-item.on .nl")].map(x=>x.textContent.trim())
    }))()`);
    R.rmPage = rmPage;
    assert(rmPage.view === "reminders" && rmPage.title === "定时提醒" && rmPage.aria === "定时提醒",
      "进入定时提醒页（标题 " + rmPage.title + " / aria-label " + rmPage.aria + "）");
    assert(rmPage.on.length === 1 && rmPage.on[0] === "定时提醒", "仅「定时提醒」高亮");
    await h.shot("6-desktop-reminders-1440.png");
    await h.evaluate(`document.getElementById("navMessages").click()`);
    await h.waitFor(`document.body.dataset.view === "messages"`, "rail 点击消息", 15000);
    assert(true, "rail 态可经侧栏在消息与其他入口间切换");
    await h.evaluate(`document.getElementById("btnRail").click()`);
    await h.waitFor(`!document.body.classList.contains("side-rail")`, "退出 rail", 5000);

    console.log("\n[D5] 铃铛浮层与「查看全部」不受影响");
    await sleep(400);
    await h.evaluate(`document.getElementById("btnAlert").click()`);
    await h.waitFor(`!document.getElementById("alertPanel").hidden`, "铃铛浮层打开", 8000);
    const panel = await h.evaluate(`(() => {
      const p=document.getElementById("alertPanel");
      const bell=document.getElementById("btnAlert");
      return { open:!p.hidden, hasAll:!!p.querySelector("[data-ap-all]"), view:document.body.dataset.view,
        bellTitle:bell.title,
        tabs:[...p.querySelectorAll(".ap-tab")].map(b=>b.innerText.replace(/\\s+/g," ").trim()) };
    })()`);
    R.panel = panel;
    assert(panel.open && panel.tabs.length === 2, "铃铛浮层正常打开（" + panel.tabs.join(" / ") + "）");
    assert(panel.tabs.length === 2 && panel.tabs[0].indexOf("通知") === 0 && panel.tabs[1] === "到期事项",
      "铃铛浮层页签为「通知 / 到期事项」（" + panel.tabs.join(" / ") + "）");
    assert(panel.bellTitle.indexOf("通知中心") === 0, "铃铛 tooltip 指向「通知中心」（" + panel.bellTitle + "）");
    await h.evaluate(`document.body.click()`);
    await sleep(200);

    console.log("\n[D6] 快速记录文案指向「定时提醒」");
    await h.evaluate(`document.getElementById("btnQuickCapture").click()`);
    await h.waitFor(`document.getElementById("dlgSearch").classList.contains("open") && !document.getElementById("paletteCapture").hidden`, "打开记一条", 8000);
    const capHint = await h.evaluate(`document.getElementById("capPreview").innerText.replace(/\\s+/g," ").trim()`);
    R.capHint = capHint;
    assert(/「定时提醒」/.test(capHint) && !/我的提醒/.test(capHint), "快速记录提示为「定时提醒」（" + capHint + "）");
    await h.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); true`);
    await h.waitFor(`!document.getElementById("dlgSearch").classList.contains("open")`, "关闭记一条", 6000);

    R.desktopErrors = h.errors.slice(0, 5);
    R.desktopBad = h.bad.filter(x => !/^404 /.test(x)).slice(0, 5);
    assert(R.desktopErrors.length === 0, "桌面无控制台错误");
    assert(R.desktopBad.length === 0, "桌面无失败 API 请求");
  } catch (e) {
    failed++;
    console.log("  ERROR " + e.message);
    R.desktopErrors = h.errors.slice(0, 5);
    R.desktopBad = h.bad.slice(0, 5);
  } finally {
    h.close();
  }

  const m = await openBrowser(390, 844);
  try {
    await loginAs(m);
    console.log("\n[M1] 移动端「更多视图」我的组");
    await m.waitFor(`document.body.dataset.layout === "mobile"`, "移动布局", 8000);
    await sleep(500);
    const navHidden = await m.evaluate(`(() => { const s=document.querySelector(".sidebar"); const r=s.getBoundingClientRect(); return getComputedStyle(s).display==="none"||r.width===0; })()`);
    assert(navHidden, "手机档侧栏整体隐藏（沿用既有行为）");
    await m.evaluate(`document.getElementById("btnMobViews").click()`);
    await m.waitFor(`!!document.getElementById("mobMoreMenu")`, "更多视图菜单", 8000);
    await sleep(300);
    const menu = await m.evaluate(`(() => {
      const box=document.getElementById("mobMoreMenu");
      const keys=[...box.querySelectorAll("[data-nav-key]")].map(b=>[b.dataset.navKey, b.innerText.trim()]);
      const mySec=[...box.children].find(x=>x.classList.contains("menu-sec")&&x.innerText.trim()==="我的");
      const after=mySec?[...box.children].slice([...box.children].indexOf(mySec)+1, [...box.children].indexOf(mySec)+5).map(b=>b.dataset.navKey):[];
      return { myGroup:after, msgBtn:keys.find(k=>k[0]==="messages"), rmBtn:keys.find(k=>k[0]==="reminders"), total:keys.length };
    })()`);
    R.mobileMenu = menu;
    await m.shot("4-mobile-more-views-390.png");
    assert(menu.msgBtn && menu.msgBtn[1] === "通知中心", "更多视图出现「通知中心」入口");
    assert(menu.rmBtn && menu.rmBtn[1] === "定时提醒", "更多视图「我的提醒」已更名「定时提醒」（" + (menu.rmBtn && menu.rmBtn[1]) + "）");
    assert(JSON.stringify(menu.myGroup) === JSON.stringify(["mine","messages","reminders","review"]),
      "移动端「我的」组顺序与侧栏一致（" + menu.myGroup.join(" / ") + "）");
    await m.evaluate(`document.querySelector('#mobMoreMenu [data-nav-key="messages"]').click()`);
    await m.waitFor(`document.body.dataset.view === "messages"`, "移动端进入通知中心", 15000);
    await m.waitFor(`!!document.getElementById("messagesBody") && document.getElementById("messagesBody").children.length > 0`, "移动端消息正文", 20000);
    await sleep(600);
    const mPage = await m.evaluate(`(() => ({
      view:document.body.dataset.view, title:document.getElementById("pageTitleText").textContent.trim(),
      overflowX:document.documentElement.scrollWidth>innerWidth+1,
      bodyH:document.getElementById("messagesBody").getBoundingClientRect().height
    }))()`);
    R.mobilePage = mPage;
    await m.shot("5-mobile-messages-390.png");
    assert(mPage.view === "messages" && mPage.title === "通知中心", "移动端直达通知中心");
    assert(!mPage.overflowX && mPage.bodyH > 100, "移动端消息页无横向溢出且有正文");
    R.mobileErrors = m.errors.slice(0, 5);
    R.mobileBad = m.bad.slice(0, 5);
    assert(R.mobileErrors.length === 0, "移动端无控制台错误");
    assert(R.mobileBad.length === 0, "移动端无失败 API 请求");
  } catch (e) {
    failed++;
    console.log("  ERROR " + e.message);
    R.mobileErrors = m.errors.slice(0, 5);
    R.mobileBad = m.bad.slice(0, 5);
  } finally {
    m.close();
  }

  console.log("\nRESULT =>", JSON.stringify(R, null, 1));
  console.log(failed ? ("FAILED " + failed) : "ALL PASS");
  process.exit(failed ? 1 : 0);
})();
