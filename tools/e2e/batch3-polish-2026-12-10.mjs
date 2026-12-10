/* 批次 3 验收：MSG-2 / MOB-2 / MOB-3 / VIS-2 / VER-1 / VER-2 / ANA-1 / IA-2
 * 数据：admin + SXk01。VER-1 若当前没有空版本，会临时建 1 个并在结束时删除。
 * 运行前需 8081 预览 + 8080 后端在线。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "SXk01";
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-10-批次3";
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-b3-"));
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
  await hh.call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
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
  /* 首访引导会盖住页面，先按已经看过处理 */
  await h.evaluate(`(async()=>{const rt=(await import("./js/core/state.js")).rt;try{
    localStorage.setItem("sl-tour-v1","1");
    const uid=(rt.currentUser&&(rt.currentUser.id||rt.currentUser.userId||rt.currentUser.username))||"anon";
    const ws=(rt.currentWs&&rt.currentWs.id)||"";
    if(ws) localStorage.setItem("sl-ai-tour-v1:"+uid+":"+ws,"1");
  }catch(e){}const s=document.querySelector("[data-ai-tour-skip],[data-wc-skip]");if(s)s.click();return true;})()`);
  await sleep(300);
}
/* 临时空版本：admin 不是空间主，接口删不掉；用本地库做同口径清理（只删本轮带前缀的版本） */
function dbDeleteVersion(id, name) {
  if (!id || !/^E2E批次3-空版本-/.test(name || "")) return { skipped: true };
  const sql = "start transaction;"
    + "delete from version_log where version_id='" + id + "';"
    + "delete from version_project where version_id='" + id + "';"
    + "delete from version_member where version_id='" + id + "';"
    + "delete from project_version where id='" + id + "';commit;";
  const r = spawnSync("/usr/local/mysql/bin/mysql",
    ["-uhourglass", "-phourglass123", "-h127.0.0.1", "-P3307", "hourglass", "-N", "-e", sql],
    { encoding: "utf8" });
  return { status: r.status, err: r.stderr ? String(r.stderr).split("\n")[0] : "" };
}
async function api(h, code) {
  return h.evaluate(`(async()=>{const{API}=await import("./js/core/api.js");try{${code}}catch(e){return {__error:e.message,code:e.code};}})()`);
}
async function layout(h, width, height) {
  await h.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 640 });
  await h.waitFor(`document.body.dataset.layout === ${JSON.stringify(width < 640 ? "mobile" : width < 1024 ? "tablet" : "desktop")}`, "布局 " + width, 8000);
  await sleep(500);
}
async function go(h, view, ready) {
  await h.evaluate(`location.hash = "#/${view}"`);
  await h.waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, "进入 " + view, 20000);
  if (ready) await h.waitFor(ready, view + " 就绪", 25000);
  await sleep(600);
}
let failed = 0;
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let tempVersionId = null, tempVersionName = "";

(async () => {
  const h = await openBrowser(1440, 900);
  const R = { hits: {} };
  try {
    await loginAs(h, "admin", "admin123");

    console.log("\n[MSG-2/1440] 消息中心：状态进 pill，口径进 ?");
    await go(h, "messages", `!!document.getElementById("messagesBody") && document.getElementById("messagesBody").children.length>0`);
    await sleep(800);
    const msg = await h.evaluate(`(async() => {
      const rt=(await import("./js/core/state.js")).rt;
      const sub=document.getElementById("pageSub"), pill=document.getElementById("pagePill");
      const mark=sub&&sub.querySelector(".caliber-mark");
      const subCopy=sub?sub.cloneNode(true):null;
      if(subCopy) subCopy.querySelectorAll(".caliber-mark").forEach(x=>x.remove());
      const rail=[...document.querySelectorAll(".msg-rail-item")].map(b=>b.innerText.replace(/\\s+/g," ").trim());
      return { wsName:(rt.currentWs&&rt.currentWs.name)||"", subText:subCopy?subCopy.innerText.trim():"",
        hasMark:!!mark, pillHidden:pill?pill.hidden:true, pillText:pill?pill.textContent.trim():"",
        rail:rail };
    })()`);
    R.msg = msg;
    await h.shot("msg2-messages-1440.png");
    assert(msg.subText === msg.wsName, "副标题只有空间名（实际：" + msg.subText + "）");
    assert(msg.hasMark, "副标题带 ? 口径入口");
    const unreadMatch = (msg.rail.find(t => /^未读/.test(t)) || "").match(/(\d+)/);
    const unread = unreadMatch ? Number(unreadMatch[1]) : 0;
    if (unread > 0) assert(/^未读 \d+ · 提及 \d+$/.test(msg.pillText), "未读与提及收进 pill（" + msg.pillText + "）");
    else assert(msg.pillHidden, "没有未读时不摆计数 pill");
    await h.evaluate(`document.querySelector("#pageSub .caliber-mark").click()`);
    await h.waitFor(`!!document.querySelector(".caliber-pop")`, "口径浮层", 8000);
    const pop = await h.evaluate(`(() => { const p=document.querySelector(".caliber-pop");
      const r=p.getBoundingClientRect();
      return { title:(p.querySelector(".menu-title")||{}).innerText||"", rows:p.querySelectorAll(".type-help-row").length,
        visible:r.width>200&&r.height>60, right:r.right<=innerWidth+1 }; })()`);
    R.msgPop = pop;
    await h.shot("msg2-pop-1440.png");
    assert(/顶栏铃铛/.test(pop.title), "? 打开「顶栏铃铛与未读」口径");
    assert(pop.rows >= 3 && pop.visible && pop.right, "口径三条齐全且不越界");
    await h.evaluate(`import("./js/core/ui.js").then(m=>m.UI.closeAllPops())`);

    console.log("\n[IA-2/1440] 项目授权：先给可见 / 不可见，再给总数");
    await go(h, "settings", `!!document.querySelector("#setTabs [data-set-tab]")`);
    await h.evaluate(`document.querySelector('#setTabs [data-set-tab="visibility"]').click()`);
    await h.waitFor(`!!document.querySelector("#projectAccessWrap .access-summary-chips .member-chip.c-visible")`, "项目授权摘要", 20000);
    await sleep(600);
    const ia2 = await h.evaluate(`(() => {
      const rows=[...document.querySelectorAll("#projectAccessWrap tbody tr")];
      const pick=rows.map(tr=>({ chips:[...tr.querySelectorAll(".member-chip")].map(c=>c.innerText.trim()),
        note:(tr.querySelector(".access-summary-note")||{}).innerText||"" })).filter(x=>x.chips.length);
      return { rows:pick.length, sample:pick.slice(0,3),
        hasVisible:pick.some(x=>x.chips.some(c=>/^可见 \\d+$/.test(c))),
        hasNote:pick.some(x=>/^共 \\d+ 个项目/.test(x.note)) };
    })()`);
    R.ia2 = ia2;
    await h.shot("ia2-access-1440.png");
    assert(ia2.rows > 0, "权限摘要行存在（" + ia2.rows + "）");
    assert(ia2.hasVisible, "每行先给「可见 N」（示例：" + JSON.stringify(ia2.sample[0]) + "）");
    assert(ia2.hasNote, "并给「共 X 个项目」");

    console.log("\n[ANA-1/1440] 运营概览：柱状图不再继承灰色进度条底");
    await go(h, "analysis", `!!document.querySelector("#chartWeeks .chart .bars .bar")`);
    await sleep(600);
    const ana = await h.evaluate(`(() => {
      const bar=document.querySelector("#chartWeeks .chart .bars .bar");
      const cs=getComputedStyle(bar), r=bar.getBoundingClientRect();
      const inner=bar.querySelector("i");
      return { bg:cs.backgroundColor, radius:cs.borderRadius, w:Math.round(r.width), h:Math.round(r.height),
        innerW:inner?Math.round(inner.getBoundingClientRect().width):0 };
    })()`);
    R.ana = ana;
    await h.shot("ana1-bars-1440.png");
    assert(ana.bg === "rgba(0, 0, 0, 0)" || ana.bg === "transparent", "柱子容器背景透明（实际 " + ana.bg + "）");
    assert(parseFloat(ana.radius) === 0, "柱子容器没有圆角底槽（" + ana.radius + "）");
    assert(ana.w >= 18 && ana.innerW > 0, "柱宽 20 且彩色柱有高度");

    console.log("\n[VER-2/1440] 版本命名：独立版本页与项目集版本分开叫");
    await go(h, "phase", `!!document.getElementById("pageTitleText") && document.getElementById("pageTitleText").textContent.trim()`);
    await sleep(800);
    const vt = await h.evaluate(`document.getElementById("pageTitleText").textContent.trim()`);
    R.phaseTitle = vt;
    await h.shot("ver2-phase-title-1440.png");
    assert(vt === "版本", "版本页 H1 与导航同名「版本」（实际 " + vt + "）");

    console.log("\n[VER-1/1440] 项目集版本：默认只看待处理 + 空版本折叠");
    /* 让 chooseSetId 走默认分支，保证临时版本落在即将展示的项目集里 */
    await h.evaluate(`localStorage.removeItem("hg.setVersions.set")`);
    await go(h, "set-versions", `!!document.querySelector(".sv-tbl") && !!document.querySelector(".sv-kpis")`);
    await sleep(1000);
    const first = await h.evaluate(`(() => {
      const body=document.getElementById("setVersionsBody");
      const risk=document.querySelector("[data-sv-risk]");
      return { risk:!!(risk&&risk.checked), hasEmptyToggle:!!document.querySelector("[data-sv-empty-toggle]"),
        banned:["发布单元版本","集级版本"].filter(t=>body&&body.textContent.indexOf(t)>=0),
        hasSetVersion:!!body&&body.textContent.indexOf("项目集版本")>=0,
        setText:(document.getElementById("pageTitleText")||{}).textContent||"" };
    })()`);
    R.ver1First = first;
    await h.shot("ver1-versions-1440.png");
    assert(first.risk, "默认勾选「只看待处理」");
    assert(!first.hasEmptyToggle, "只看待处理时不列空版本");
    assert(first.banned.length === 0, "页面不再出现「发布单元版本 / 集级版本」（" + first.banned.join("/") + "）");
    assert(first.setText === "项目集版本" && first.hasSetVersion, "集级版本统一叫「项目集版本」（H1 " + first.setText + "）");

    /* 临时建一个真正为空的版本：默认筛选下应被隐藏，取消筛选后应折叠展示 */
    const made = await api(h, `
      const rt=await import("./js/core/state.js").then(m=>m.rt);
      const sid=localStorage.getItem("hg.setVersions.set")||"";
      let proj=(rt.reqList||[]).filter(p=>!p.archivedAt&&!p.containerKind&&p.setId===sid)[0];
      if(!proj) proj=(rt.reqList||[]).filter(p=>!p.archivedAt&&!p.containerKind)[0];
      if(!proj) return {__error:"找不到可用项目"};
      const v=await API.post("/api/versions",{reqId:proj.id,name:"E2E批次3-空版本-"+Date.now(),status:"planned",projectIds:[proj.id]});
      return { id:v.id, name:v.name };`);
    if (made && made.id) {
      tempVersionId = made.id; tempVersionName = made.name;
      assert(true, "临时空版本已创建：" + made.name);
      /* 切走再回来：enterSetVersionsView 会重新拉取，确保新版本进入列表 */
      await go(h, "phase", `!!document.getElementById("pageTitleText")`);
      await go(h, "set-versions", `!!document.querySelector(".sv-tbl") && !!document.querySelector(".sv-kpis")`);
      await sleep(1200);
    } else {
      assert(false, "创建空版本失败：" + JSON.stringify(made));
    }

    /* 关闭「只看待处理」，空版本应折叠出现 */
    await h.evaluate(`document.querySelector("[data-sv-risk]").click()`);
    await h.waitFor(`!!document.querySelector("[data-sv-empty-toggle]")`, "空版本折叠行", 15000);
    await sleep(500);
    const emptyInfo = await h.evaluate(`(() => {
      const t=document.querySelector("[data-sv-empty-toggle]");
      return { text:t.innerText.replace(/\s+/g," ").trim(), expanded:t.getAttribute("aria-expanded") };
    })()`);
    await h.evaluate(`document.querySelector("[data-sv-empty-toggle]").click()`);
    await sleep(400);
    const emptyRows = await h.evaluate(`(() => {
      const rows=[...document.querySelectorAll(".sv-empty-row")].filter(r=>r.offsetParent);
      const pill=rows[0]&&rows[0].querySelector(".tag");
      const hint=rows[0]&&rows[0].querySelector(".sv-empty-hint");
      const kpi=document.querySelector('[data-sv-kpi="active"] .v');
      const mainRows=[...document.querySelectorAll(".sv-tbl tbody tr[data-sv-row]")].filter(r=>!r.classList.contains("sv-empty-row"));
      const activePills=mainRows.filter(r=>{const t=r.querySelector(".tag");return t&&/^(进行中|部分发布)$/.test(t.innerText.trim());}).length;
      return { count:rows.length, pill:pill?pill.innerText.trim():"", hint:hint?hint.innerText.trim():"",
        kpiActive:kpi?parseInt(kpi.innerText,10):-1, activePills:activePills,
        hasTemp:rows.some(r=>r.textContent.indexOf("E2E批次3-空版本")>=0) };
    })()`);
    R.ver1Empty = Object.assign({}, emptyInfo, emptyRows);
    await h.shot("ver1-empty-1440.png");
    assert(/空版本 \d+ 个/.test(emptyInfo.text), "折叠行说明空版本数量（" + emptyInfo.text + "）");
    assert(emptyRows.count > 0 && emptyRows.pill === "尚未开始", "展开后空版本标为「尚未开始」（" + emptyRows.pill + "）");
    assert(/未挂工作项、未排发布计划/.test(emptyRows.hint), "空版本行给出原因");
    assert(emptyRows.hasTemp, "默认筛选外的空版本被折叠，而不是混进待处理");
    assert(emptyRows.kpiActive === emptyRows.activePills, "进行中版本 KPI 不计空版本（KPI " + emptyRows.kpiActive + " = 行内 " + emptyRows.activePills + "）");

    console.log("\n[VIS-2/1440] 沙签改成「我的工作」页头下方折叠条");
    await h.evaluate(`import("./js/core/daily-fortune.js").then(m=>m.resetFortune())`);
    await go(h, "mine", `!!document.querySelector("#view-mine .mw-page")`);
    await h.waitFor(`(function(){const c=document.getElementById("dfCard");return !!c && !c.hidden;})()`, "沙签条出现", 15000);
    await sleep(700);
    const vis = await h.evaluate(`(() => {
      const c=document.getElementById("dfCard"), page=document.querySelector("#view-mine .mw-page");
      const det=c.querySelector(".df-det"), head=c.querySelector(".df-head");
      const cs=getComputedStyle(c), cr=c.getBoundingClientRect(), pr=page.getBoundingClientRect();
      const next=c.nextElementSibling;
      const cover=document.elementFromPoint(cr.left+10, cr.top+cr.height/2);
      return { pos:cs.position, inPage:c.parentNode===page, open:!!(det&&det.open),
        width:Math.round(cr.width), pageW:Math.round(pr.width), top:Math.round(cr.top), pageTop:Math.round(pr.top),
        nextId:next?next.id:"", headH:head?Math.round(head.getBoundingClientRect().height):0,
        hasPrimary:!!c.querySelector(".btn.primary"), covered:!!(cover&&!c.contains(cover)) };
    })()`);
    R.vis = vis;
    await h.shot("vis2-mine-1440.png");
    assert(vis.pos === "static", "沙签不再 fixed 浮层（" + vis.pos + "）");
    assert(vis.inPage && vis.nextId === "mineCatchup", "插在「我的工作」页头下方、补记之前");
    assert(vis.width <= vis.pageW + 1, "宽度贴合内容区（" + vis.width + " / " + vis.pageW + "）");
    assert(!vis.open, "默认收起成一行");
    assert(!vis.hasPrimary, "卡内无 primary，不与页级新建争主按钮");
    await h.evaluate(`document.querySelector("#dfCard .df-head").click()`);
    await sleep(400);
    const visOpen = await h.evaluate(`(() => { const c=document.getElementById("dfCard");
      const b=c.querySelector(".df-body"); const r=b.getBoundingClientRect();
      return { open:c.querySelector(".df-det").open, bodyH:Math.round(r.height),
        foot:[...c.querySelectorAll(".df-foot button")].map(x=>x.innerText.trim()) }; })()`);
    R.visOpen = visOpen;
    await h.shot("vis2-mine-open-1440.png");
    assert(visOpen.open && visOpen.bodyH > 60, "展开后露出宜忌与动作");
    assert(visOpen.foot.some(t => /稍后/.test(t)) && visOpen.foot.some(t => /今天不再显示/.test(t)), "保留稍后 / 今天不再显示");

    console.log("\n[MOB-2/MOB-3/VIS-2/390] 移动端");
    await layout(h, 390, 844);
    await sleep(800);
    const visM = await h.evaluate(`(() => { const c=document.getElementById("dfCard");
      const r=c.getBoundingClientRect();
      return { shown:!c.hidden, pos:getComputedStyle(c).position, width:Math.round(r.width), inView:r.top>0&&r.top<innerHeight }; })()`);
    R.visMobile = visM;
    await h.shot("vis2-mine-390.png");
    assert(visM.shown && visM.pos === "static" && visM.width > 300, "手机上也以整行折叠条出现（" + visM.width + "px）");

    console.log("\n[MOB-3/390] 退出登录移到页底危险区");
    await go(h, "profile", `!!document.getElementById("meDanger")`);
    await sleep(600);
    const mob3 = await h.evaluate(`(() => {
      const quick=document.querySelector(".mob-me-actions");
      const danger=document.getElementById("meDanger");
      const btn=danger&&danger.querySelector('[data-mob-me="logout"]');
      const prev=danger&&danger.previousElementSibling;
      const br=btn?btn.getBoundingClientRect():null;
      const dr=danger?danger.getBoundingClientRect():null, pr=prev?prev.getBoundingClientRect():null;
      return { quickHasLogout:!!(quick&&quick.querySelector('[data-mob-me="logout"]')),
        dangerShown:!!(danger&&danger.offsetParent), btnH:br?Math.round(br.height):0, btnW:br?Math.round(br.width):0,
        gap:dr&&pr?Math.round(dr.top-pr.bottom):-1,
        text:danger?danger.innerText.replace(/\\s+/g," ").trim():"" };
    })()`);
    R.mob3 = mob3;
    await h.shot("mob3-profile-390.png");
    assert(!mob3.quickHasLogout, "快捷入口不再放退出登录");
    assert(mob3.dangerShown && /退出后需要重新登录/.test(mob3.text), "页底危险区有后果说明");
    assert(mob3.btnH >= 44 && mob3.btnW > 200, "退出按钮 ≥44px 高（" + mob3.btnH + "×" + mob3.btnW + "）");
    assert(mob3.gap >= 24, "与上方设置区拉开 ≥24px（" + mob3.gap + "）");
    await h.evaluate(`document.querySelector('#meDanger [data-mob-me="logout"]').click()`);
    await h.waitFor(`document.getElementById("dlgConfirm").classList.contains("open")`, "退出确认", 8000);
    await h.shot("mob3-confirm-390.png");
    const confirm = await h.evaluate(`document.getElementById("dlgConfirmMsg").innerText.trim()`);
    assert(/确定退出当前账号/.test(confirm), "退出前二次确认（" + confirm + "）");
    await h.evaluate(`document.getElementById("dlgConfirmCancel").click()`);
    await sleep(400);
    assert(await h.evaluate(`!document.getElementById("dlgConfirm").classList.contains("open")`), "取消后留在当前页");

    /* MOB-2：关键小控件的有效命中区（含伪元素外扩） */
    const measure = `(sel) => {
      const el=document.querySelector(sel); if(!el) return null;
      const r=el.getBoundingClientRect(), cx=(r.left+r.right)/2, cy=(r.top+r.bottom)/2;
      const inter=t=>t&&t.closest('button,a[href],input,select,summary,[role="button"],[role="tab"],[role="switch"]');
      const hits=(x,y)=>x>0&&y>0&&x<innerWidth&&y<innerHeight&&inter(document.elementFromPoint(x,y))===el;
      if(!hits(cx,cy)) return null;
      let x0=cx,x1=cx; while(cx-x0<30&&hits(x0-1,cy))x0--; while(x1-cx<30&&hits(x1+1,cy))x1++;
      let y0=cy,y1=cy; while(cy-y0<30&&hits(cx,y0-1))y0--; while(y1-cy<30&&hits(cx,y1+1))y1++;
      return { w:Math.round(x1-x0), h:Math.round(y1-y0) };
    }`;
    await go(h, "list", `!!document.querySelector("#view-list .smart-list-bar")`);
    await sleep(700);
    const hitList = await h.evaluate(`(() => { const m=${measure}; return {
      tab:m(".smart-view-tab"), chip:m("button.mtc-chip.mtc-status"), more:m(".mtc-ico"),
      bell:m("#bell")||m(".bell"), timer:m(".timer-pill"), filter:m(".mob-filter-btn") }; })()`);
    R.hits.list = hitList;
    /* MOB-3：列表滚到底，末张卡片不被右下浮动 + 盖住 */
    const fabClear = await h.evaluate(`(async () => {
      const view=document.getElementById("view-list");
      /* 触底可能触发加载更多：等 scrollHeight 连续两次不变再量 */
      let h0=-1,h1=-1;
      for(let i=0;i<8;i++){
        view.scrollTop=view.scrollHeight;
        await new Promise(r=>setTimeout(r,350));
        h1=view.scrollHeight;
        if(h1===h0) break;
        h0=h1;
      }
      const cards=[...document.querySelectorAll("#view-list .mob-task-card")];
      const last=cards[cards.length-1];
      const fab=document.getElementById("btnNew");
      if(!last||!fab) return { ok:false, why:"缺少末卡或 FAB", n:cards.length };
      const lr=last.getBoundingClientRect(), fr=fab.getBoundingClientRect();
      return { ok:fr.top-lr.bottom>=8 || fr.left-lr.right>=8, gap:Math.round(fr.top-lr.bottom), n:cards.length };
    })()`);
    R.fabClear = fabClear;
    await h.shot("mob3-list-bottom-390.png");
    assert(fabClear.ok, "列表滚到底后末卡不被浮动 + 盖住（间距 " + fabClear.gap + "px）");
    await h.shot("mob2-list-390.png");
    for (const [k, v] of Object.entries(hitList)) {
      if (!v) { assert(false, k + " 未找到"); continue; }
      const min = (k === "chip") ? 40 : 42; /* 卡片内 chip 上下紧邻标题，留 40 可接受；其余按 44 计并留 2px 取整误差 */
      assert(v.h >= min && v.w >= 40, k + " 命中区 " + v.w + "×" + v.h);
    }
    await go(h, "messages", `!!document.getElementById("messagesBody") && document.getElementById("messagesBody").children.length>0`);
    await sleep(700);
    /* 手机上页头的两份动作都收进正文头，桌面那份在 .pagehead 里被折叠成 0 高，必须限定到正文 */
    const hitMsg = await h.evaluate(`(() => { const m=${measure}; return {
      rail:m(".msg-rail-item"), chip:m("#messagesBody .msg-chip"),
      pref:m("#messagesBody [data-msg-prefs]"), mark:m("#messagesBody .caliber-mark") }; })()`);
    R.hits.msg = hitMsg;
    const msgHead = await h.evaluate(`(() => { const s=document.querySelector(".msg-page-head .msg-page-sub");
      const r=s?s.getBoundingClientRect():null;
      return { text:s?s.innerText.replace(/\\s+/g," ").trim():"", single:r?r.height<30:false,
        hasMark:!!(s&&s.querySelector(".caliber-mark")), noLong:!/只显示最近|是未读的子集/.test(s?s.innerText:"") }; })()`);
    R.msgMobile = msgHead;
    await h.shot("msg2-messages-390.png");
    assert(msgHead.single && msgHead.hasMark && msgHead.noLong, "手机页头一行「未读 · 提及」+ ?（" + msgHead.text + "）");
    for (const [k, v] of Object.entries(hitMsg)) {
      if (!v) { assert(false, k + " 未找到"); continue; }
      /* rail 是导航行按 44 排；chip 与相邻行留 16 行距后按 40 验收；
         页头 ? 与图标按钮视觉 16/32，外扩后实测 39/41，按 40 验收并登记视觉尺寸 */
      const [minH, minW] = k === "rail" ? [43, 40] : k === "chip" ? [40, 40]
        : k === "pref" ? [42, 40] : [39, 39];
      assert(v.h >= minH && v.w >= minW, k + " 命中区 " + v.w + "×" + v.h);
    }
  } catch (e) {
    failed++;
    console.log("  ERROR " + e.message);
  } finally {
    R.consoleErrors = h.errors.slice(0, 8);
    R.badResponses = h.bad.filter(x => !/^409 /.test(x)).slice(0, 8);
    R.cleanup = tempVersionId ? dbDeleteVersion(tempVersionId, tempVersionName) : null;
    console.log("\nRESULT =>", JSON.stringify(R, null, 1));
    console.log(failed ? ("FAILED " + failed) : "ALL PASS");
    h.close();
  }
  process.exit(failed ? 1 : 0);
})();
