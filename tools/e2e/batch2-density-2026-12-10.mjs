/* 批次 2 验收：WL-1 负载口径 / TOOL-1 列表工具行 / TABLE-1 需求池表格 / VIS-1 唯一主操作 / READ-1 阅读态工具条
 * 数据：admin + SXk01，临时建 1 篇长文档，结束删除。
 * 运行前需 8081 预览 + 8080 后端在线。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = process.env.E2E_WS || "SXk01";
const OUT = "/Users/kongxiangjin/Documents/沙漏/截图/2026-12-10-批次2";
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-b2-"));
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
async function layout(h, width, height) {
  await h.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 640 });
  await h.waitFor(`document.body.dataset.layout === ${JSON.stringify(width < 640 ? "mobile" : width < 1024 ? "tablet" : "desktop")}`, "布局 " + width, 8000);
  await sleep(500);
}
async function go(h, view, ready) {
  await h.evaluate(`location.hash = "#/${view}"`);
  await h.waitFor(`document.body.dataset.view === ${JSON.stringify(view)}`, "进入 " + view, 20000);
  if (ready) await h.waitFor(ready, view + " 就绪", 25000);
  await sleep(500);
}
let failed = 0;
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let docId = null;

(async () => {
  const h = await openBrowser(1440, 900);
  const R = {};
  try {
    await loginAs(h, "admin", "admin123");
    const created = await api(h, `
      const p=await API.get("/api/reqs",{limit:5}); const proj=(p.items||p)[0];
      const body=["# READ-1 长文",""].concat(Array.from({length:24},(_,i)=>"## 段落 "+(i+1)+"\\n\\n这是用于阅读态工具条验收的正文段落，需要足够长以撑出首屏与滚动。"));
      const d=await API.post("/api/req-docs",{reqId:proj.id,title:"E2E批次2-阅读长文-"+Date.now(),docType:"requirement",content:body.join("\\n\\n"),format:"markdown"});
      return {id:d.id,title:d.title};`);
    if (!created || !created.id) throw new Error("创建测试文档失败：" + JSON.stringify(created));
    docId = created.id;
    assert(!!docId, "测试长文档已创建");

    console.log("\n[WL-1/1440] 组合概览：全周期口径 + 去成员负载入口");
    await go(h, "portfolio", `!!document.getElementById("pfVerdictBox")`);
    const pf = await h.evaluate(`(() => {
      const box=document.getElementById("pfVerdictBox");
      const stat=[...box.querySelectorAll(".pf-vstat")].map(b=>({label:b.querySelector("span").innerText.trim(),foot:(b.querySelector("small")||{}).innerText||""}));
      const workload=stat.find(s=>s.label.indexOf("超载")>=0);
      const note=box.querySelector(".pf-v-note");
      const btn=box.querySelector("[data-pf-week]");
      const rows=[...document.querySelectorAll("#pfAttentionBox .pf-at-title")].map(x=>x.innerText.trim());
      return { stats:stat, workload:workload, note:note?note.innerText.trim():"", weekBtn:!!(btn&&btn.offsetParent),
        attTitles:rows, primaries:[...document.querySelectorAll(".btn.primary")].filter(b=>{
          if(!b.offsetParent || b.closest(".modal-layer,[hidden]") || b.closest(".drawer-layer:not(.open)")) return false;
          const r=b.getBoundingClientRect();
          return r.width>0 && r.top>=0 && r.bottom<=innerHeight;
        }).map(b=>b.innerText.trim()) };
    })()`);
    R.portfolio = pf;
    await h.shot("wl1-portfolio-1440.png");
    assert(pf.workload && pf.workload.label === "全周期超载", "结论卡用「全周期超载」（实际：" + (pf.workload && pf.workload.label) + "）");
    assert(/全周期/.test(pf.note) && /未完成工时/.test(pf.note) && /最晚截止日/.test(pf.note), "结论条写明全周期口径");
    assert(pf.weekBtn, "结论条有「按本周查看」入口");
    assert(pf.attTitles.some(t => t.indexOf("全周期超载") >= 0), "关注清单同步标注全周期");
    assert(pf.primaries.length <= 1, "组合概览可见 primary≤1（实际 " + pf.primaries.length + "：" + pf.primaries.join(" / ") + "）");

    await h.evaluate(`document.querySelector("[data-pf-week]").click()`);
    await h.waitFor(`document.body.dataset.view === "workload"`, "跳到成员负载", 20000);

    console.log("\n[WL-1/1440] 成员负载：页头窗口 + 看全周期入口 + 阈值一致");
    await h.waitFor(`!!document.querySelector("#workloadBody .wl-tools") || !!document.getElementById("workloadBody").children.length`, "负载工具条", 20000);
    await sleep(1200);
    const wl = await h.evaluate(`(() => {
      const sub=document.getElementById("pageSub");
      const acts=document.getElementById("pageActions");
      const period=[...document.querySelectorAll("[data-wl-period]")].filter(b=>b.offsetParent).map(b=>({k:b.dataset.wlPeriod,on:b.getAttribute("aria-pressed")}));
      return { sub:sub?sub.innerText.trim():"", portfolioBtn:!!(acts&&acts.querySelector("[data-workload-portfolio]")&&acts.querySelector("[data-workload-portfolio]").offsetParent),
        period:period, primaries:[...document.querySelectorAll("#view-workload .btn.primary")].filter(b=>b.offsetParent).map(b=>b.innerText.trim()) };
    })()`);
    R.workload = wl;
    await h.shot("wl1-workload-1440.png");
    assert(/工时 本周/.test(wl.sub) && /\d{2}-\d{2}–\d{2}-\d{2}/.test(wl.sub), "页头写明本周与日期区间（" + wl.sub + "）");
    assert(/全周期/.test(wl.sub), "页头同时说明负载是全周期口径");
    assert(wl.portfolioBtn, "页头有「看全周期」入口");
    assert(wl.period.filter(p => p.on === "true").length === 1, "工时区间只有一个选中项");
    assert(wl.primaries.length === 0, "成员负载页无 primary 争主操作（实际 " + wl.primaries.length + "）");

    /* 切换工时区间后页头区间跟着变：证明副标题不是静态文案 */
    await h.evaluate(`document.querySelector('[data-wl-period="last"]').click()`);
    await h.waitFor(`/工时 上周/.test(document.getElementById("pageSub").innerText)`, "切换上周", 15000);
    const wlLast = await h.evaluate(`document.getElementById("pageSub").innerText.trim()`);
    R.workloadLast = wlLast;
    assert(/工时 上周/.test(wlLast), "切换上周后页头窗口随之更新");

    await h.evaluate(`document.querySelector("#pageActions [data-workload-portfolio]").click()`);
    await h.waitFor(`document.body.dataset.view === "portfolio"`, "回到组合概览", 20000);
    assert(true, "「看全周期」可回到组合概览");

    console.log("\n[TOOL-1/1440] 工作项列表：工具行收敛 + 显示弹层");
    await go(h, "list", `!!document.querySelector("#view-list .smart-list-bar") && !!document.querySelector("#view-list .smart-view-tools")`);
    await sleep(800);
    const lt = await h.evaluate(`(() => {
      const tools=document.querySelector("#view-list .smart-view-tools");
      const tr=tools.getBoundingClientRect();
      const vis=[...tools.querySelectorAll("button,select,input,summary")].filter(el=>{
        if(!el.offsetParent) return false;
        const r=el.getBoundingClientRect();
        /* 只看落在工具行这一行内的控件：闭合弹层与隐藏浮层里的控件不参与计数 */
        return r.width>0 && r.top>=tr.top-2 && r.bottom<=tr.bottom+8;
      });
      const exportBtn=tools.querySelector("[data-list-export]");
      const details=tools.querySelector(".smart-display");
      const summary=details&&details.querySelector("summary");
      return { count:vis.length, labels:vis.map(el=>(el.innerText||el.getAttribute("aria-label")||el.value||"").trim()).filter(Boolean),
        exportText:exportBtn?exportBtn.innerText.trim():"", exportTitle:exportBtn?exportBtn.title:"",
        hasDetails:!!details, summary:summary?summary.innerText.trim():"",
        subgroupInMore:!!(details&&details.querySelector("[data-list-subgroup]")),
        hideDoneInMore:!!(details&&details.querySelector("[data-list-hide-done]")),
        saveInMore:!!(details&&details.querySelector("[data-list-save]")) };
    })()`);
    R.listTools = lt;
    await h.shot("tool1-list-1440.png");
    assert(lt.count <= 6, "工具行可见控件 ≤6（实际 " + lt.count + "：" + lt.labels.join(" / ") + "）");
    assert(lt.exportText === "" && /导出/.test(lt.exportTitle), "导出收成图标 + tooltip");
    assert(lt.hasDetails && lt.subgroupInMore && lt.hideDoneInMore && lt.saveInMore, "二级 / 隐藏已完成 / 保存视图已进「显示」弹层");
    await h.evaluate(`document.querySelector("#view-list .smart-display summary").click()`);
    await sleep(300);
    const ltOpen = await h.evaluate(`(() => { const d=document.querySelector("#view-list .smart-display");
      const m=d.querySelector(".smart-display-menu"); const r=m.getBoundingClientRect();
      return { open:d.open, visible:r.width>100 && r.height>60, right:r.right<=innerWidth+1,
        items:[...m.querySelectorAll("select,button")].filter(el=>el.offsetParent).map(el=>(el.innerText||el.value||"").trim()).filter(Boolean) }; })()`);
    R.listMoreOpen = ltOpen;
    await h.shot("tool1-list-display-menu-1440.png");
    assert(ltOpen.open && ltOpen.visible && ltOpen.right, "「显示」弹层打开且不越右界");
    assert(ltOpen.items.length >= 3, "弹层内三个低频动作可见（" + ltOpen.items.join(" / ") + "）");
    await h.evaluate(`document.querySelector("#view-list .smart-display summary").click()`);

    console.log("\n[TABLE-1/1440] 需求池：操作列 sticky、无半列、滚动提示");
    await go(h, "demands", `!!document.querySelector("#demandBody .dem-pool-table")`);
    await sleep(800);
    const t1440 = await h.evaluate(`(() => {
      const wrap=document.querySelector("#demandBody .dem-pool-wrap");
      if(!wrap) return null;
      const th=wrap.querySelector("thead th:last-child");
      const td=wrap.querySelector("tbody tr:not(.dem-group-row) td:last-child");
      const cs=td?getComputedStyle(td):null;
      const wr=wrap.getBoundingClientRect();
      const rr=td?td.getBoundingClientRect():null;
      const hint=wrap.parentNode.querySelector(".dem-tbl-hint");
      return { overflow:wrap.scrollWidth-wrap.clientWidth, sticky:cs?cs.position:"",
        cellVisible:rr?Math.round(rr.left):-1, cellRight:rr?Math.round(rr.right):-1, wrapRight:Math.round(wr.right),
        cellW:rr?Math.round(rr.width):0, hint:hint?hint.innerText.trim():"",
        primaries:[...document.querySelectorAll("#view-demands .btn.primary")].filter(b=>b.offsetParent).map(b=>b.innerText.trim()) };
    })()`);
    R.table1440 = t1440;
    await h.shot("table1-demands-1440.png");
    if (t1440) {
      assert(t1440.sticky === "sticky", "操作列 position:sticky（实际 " + t1440.sticky + "）");
      assert(t1440.cellRight <= t1440.wrapRight + 1 && t1440.cellW >= 60, "操作列完整贴右可见（" + t1440.cellW + "px，右缘 " + t1440.cellRight + "≤" + t1440.wrapRight + "）");
      if (t1440.overflow > 2) assert(/滑动|滚动/.test(t1440.hint), "横向溢出时给滚动提示（" + t1440.hint + "）");
      else assert(true, "1440 下无横向溢出");
    } else assert(false, "找不到需求池表格");

    await layout(h, 1100, 900);
    await sleep(600);
    const t1100 = await h.evaluate(`(() => { const wrap=document.querySelector("#demandBody .dem-pool-wrap");
      const td=wrap&&wrap.querySelector("tbody tr:not(.dem-group-row) td:last-child");
      const hint=wrap&&wrap.parentNode.querySelector(".dem-tbl-hint");
      const wr=wrap?wrap.getBoundingClientRect():null, rr=td?td.getBoundingClientRect():null;
      return wrap?{ overflow:wrap.scrollWidth-wrap.clientWidth, cellRight:rr?Math.round(rr.right):-1,
        wrapRight:Math.round(wr.right), cellW:rr?Math.round(rr.width):0, hint:hint?hint.innerText.trim():"" }:null; })()`);
    R.table1100 = t1100;
    await h.shot("table1-demands-1100.png");
    if (t1100) {
      assert(t1100.cellRight <= t1100.wrapRight + 1 && t1100.cellW >= 60, "1100 下操作列仍贴右可达");
      if (t1100.overflow > 2) assert(!!t1100.hint, "1100 横向溢出有提示");
    }
    await layout(h, 1440, 900);

    console.log("\n[VIS-1/1440] 我的工作 / 提醒页：可见 primary=1");
    await go(h, "mine", `!!document.querySelector("#view-mine")`);
    await sleep(900);
    const minePrim = await h.evaluate(`(() => {
      const list=[...document.querySelectorAll(".btn.primary")].filter(b=>{
        if(!b.offsetParent || b.closest(".modal-layer,[hidden]") || b.closest(".drawer-layer:not(.open)")) return false;
        const r=b.getBoundingClientRect();
        return r.width>0 && r.top>=0 && r.bottom<=innerHeight;
      });
      const df=document.getElementById("dfCard");
      return { all:list.map(b=>b.innerText.trim()), cardPrimary:!!(df&&df.offsetParent&&df.querySelector(".btn.primary")),
        cardShown:!!(df&&df.offsetParent) };
    })()`);
    R.mine = minePrim;
    await h.shot("vis1-mine-1440.png");
    assert(minePrim.all.length === 1, "我的工作可见 primary=1（实际 " + minePrim.all.length + "：" + minePrim.all.join(" / ") + "）");
    assert(!minePrim.cardPrimary, "沙签卡内无 primary（卡显示：" + minePrim.cardShown + "）");

    await go(h, "reminders", `!!document.querySelector("#view-reminders") || !!document.querySelector("#remindersBody")`);
    await sleep(700);
    const rem = await h.evaluate(`(() => {
      const root=document.getElementById("view-reminders")||document;
      const list=[...root.querySelectorAll(".btn.primary")].filter(b=>b.offsetParent);
      const nw=document.getElementById("newWrap");
      return { all:list.map(b=>b.innerText.trim()), newWrapHidden:!!(nw&&nw.hidden) }; })()`);
    R.reminders = rem;
    await h.shot("vis1-reminders-1440.png");
    assert(rem.all.length === 1, "提醒页可见 primary=1（实际 " + rem.all.length + "：" + rem.all.join(" / ") + "）");
    assert(rem.newWrapHidden, "页头通用「新建」已隐藏，避免双主操作");

    console.log("\n[READ-1/1440] 阅读态工具条压成一行 + 更多入口");
    await h.evaluate(`location.hash = ${JSON.stringify("#/requirements?doc=" + docId + "&view=read")}`);
    await h.call("Page.reload");
    await h.waitFor(`document.body.dataset.view === "requirements"`, "深链进文档视图", 25000);
    await h.waitFor(`document.body.classList.contains("doc-reader-open")`, "阅读态标记", 25000);
    await h.waitFor(`!!document.querySelector(".rrd-title-text")`, "阅读标题", 25000);
    await sleep(900);
    const rd = await h.evaluate(`(() => {
      const bar=document.querySelector("#reqDocListPage > .page-toolbar");
      const br=bar.getBoundingClientRect();
      const vis=[...bar.querySelectorAll("button,input,select")].filter(el=>{
        if(!el.offsetParent) return false;
        const r=el.getBoundingClientRect();
        return r.width>0 && r.bottom>br.top && r.top<br.bottom;
      });
      const rows=new Set(vis.map(el=>Math.round(el.getBoundingClientRect().top/10)*10));
      const more=bar.querySelector(".rd-toolbar-more");
      const ids=["reqDocTplBtn","reqDocBatchBtn","reqDocTrashBtn"];
      return { barH:Math.round(br.height), rowTops:[...rows].sort((a,b)=>a-b), rows:rows.size,
        more:!!more, moreVisible:!!(more&&more.offsetParent), inMore:ids.map(id=>{const el=document.getElementById(id);return !!el&&!!el.closest(".rd-toolbar-more");}),
        fullscreenInMore:!!(more&&more.querySelector("[data-view-fullscreen]")),
        labelsShown:[...bar.querySelectorAll(".sv-seg-label")].filter(el=>el.offsetParent).length,
        headDisplay:getComputedStyle(document.querySelector(".pagehead")).display,
        bodyStart:Math.round(document.querySelector("#reqDocReader .rrd-head").getBoundingClientRect().top) };
    })()`);
    R.reader = rd;
    await h.shot("read1-reader-1440.png");
    /* 按钮 32px、搜索框 30px，顶边本来差 1–2px；以整条高度判定单行（两行会 ≥88px） */
    assert(rd.barH <= 56, "阅读态工具条只有 1 行（高 " + rd.barH + "，控件顶 " + rd.rowTops.join(",") + "）");
    assert(rd.more && rd.moreVisible, "出现「更多」入口");
    assert(rd.inMore.every(Boolean), "模板 / 批量导出 / 回收站已搬进更多");
    assert(rd.fullscreenInMore, "全屏已搬进更多");
    assert(rd.labelsShown === 0, "阅读态隐藏段标签，减少视觉噪声");
    assert(rd.headDisplay === "none", "页头隐藏，正文整体上移");
    await h.evaluate(`document.querySelector(".rd-toolbar-more summary").click()`);
    await sleep(300);
    const rdMore = await h.evaluate(`(() => { const m=document.querySelector(".rd-toolbar-more .rd-toolbar-more-menu");
      const r=m.getBoundingClientRect();
      return { visible:r.width>120&&r.height>80, right:r.right<=innerWidth+1,
        items:[...m.querySelectorAll(".btn")].filter(b=>b.offsetParent).map(b=>b.innerText.trim()) }; })()`);
    R.readerMore = rdMore;
    await h.shot("read1-reader-more-1440.png");
    assert(rdMore.visible && rdMore.right, "更多弹层可见且不越界");
    assert(rdMore.items.length >= 4, "更多内低频动作齐全（" + rdMore.items.join(" / ") + "）");
    /* 点击「模板」应打开模板弹窗；关掉后退出阅读态，验证按钮回到原位 */
    await h.evaluate(`document.getElementById("reqDocTplBtn").click()`);
    await sleep(600);
    const tplOpen = await h.evaluate(`!!(document.getElementById("dlgDocTpl") && document.getElementById("dlgDocTpl").classList.contains("open"))`);
    assert(tplOpen, "更多里的模板动作仍可打开弹窗");
    await h.evaluate(`document.getElementById("dlgDocTplClose").click()`);
    await sleep(400);
    await h.evaluate(`document.querySelector(".rrd-bar-back").click()`);
    await h.waitFor(`!document.body.classList.contains("doc-reader-open")`, "退出阅读态", 15000);
    await sleep(500);
    const restored = await h.evaluate(`(() => {
      const bar=document.querySelector("#reqDocListPage > .page-toolbar");
      const btn=document.getElementById("reqDocTplBtn");
      return { moreGone:!bar.querySelector(".rd-toolbar-more"), backHome:!!btn&&!!btn.closest(".toolbar-right"),
        labels:[...bar.querySelectorAll(".sv-seg-label")].filter(el=>el.offsetParent).length }; })()`);
    R.readerRestored = restored;
    await h.shot("read1-list-restored-1440.png");
    assert(restored.moreGone, "退出阅读后「更多」移除");
    assert(restored.backHome, "模板等按钮回到工具条原位");
    assert(restored.labels >= 2, "列表态段标签恢复显示");

    console.log("\n[TOOL-1/390] 移动端筛选面板：显示弹层内联展开");
    await layout(h, 390, 844);
    await go(h, "list", `!!document.querySelector("#view-list .smart-list-bar")`);
    await sleep(600);
    await h.evaluate(`document.getElementById("listMobSettings") && document.getElementById("listMobSettings").click()`);
    await sleep(700);
    const mob = await h.evaluate(`(() => {
      const sheet=document.getElementById("mobFilterSheet");
      /* 面板打开后工具行被搬到面板里，不能再从 #view-list 里找 */
      const tools=document.querySelector(".mob-sheet .smart-view-tools")||document.querySelector("#view-list .smart-view-tools");
      const d=tools&&tools.querySelector(".smart-display");
      const menu=d&&d.querySelector(".smart-display-menu");
      const sub=d&&d.querySelector("[data-list-subgroup]");
      const exp=tools&&tools.querySelector("[data-list-export] .smart-export-label");
      const r=sub?sub.getBoundingClientRect():null;
      return { sheetOpen:!!(sheet&&sheet.classList.contains("open")&&!sheet.hidden),
        exportLabel:!!(exp&&exp.offsetParent),
        inSheet:!!(tools&&tools.closest(".mob-sheet")), inlineShown:!!(menu&&menu.offsetParent),
        subVisible:!!(sub&&sub.offsetParent&&r&&r.width>0&&r.height>0), subW:r?Math.round(r.width):0, subRight:r?Math.round(r.right):-1, innerW:window.innerWidth };
    })()`);
    R.mobileTools = mob;
    await h.shot("tool1-list-sheet-390.png");
    assert(mob.sheetOpen && mob.inSheet, "手机筛选面板打开且工具行已搬入");
    assert(mob.inlineShown && mob.subVisible, "「显示」内容在面板内直接展开");
    assert(mob.subRight <= mob.innerW + 1 && mob.subW >= 100, "二级下拉在面板内完整可达");
    assert(mob.exportLabel, "导出在触屏下有文字标签");
  } catch (e) {
    failed++;
    console.log("  ERROR " + e.message);
  } finally {
    R.consoleErrors = h.errors.slice(0, 8);
    R.badResponses = h.bad.filter(x => !/^409 /.test(x)).slice(0, 8);
    R.cleanup = docId ? await api(h, `try{await API.del("/api/req-docs/"+${JSON.stringify(docId)});return {ok:true}}catch(e){return {err:e.message}}`).catch(e => ({ err: e.message })) : null;
    console.log("\nRESULT =>", JSON.stringify(R, null, 1));
    console.log(failed ? ("FAILED " + failed) : "ALL PASS");
    h.close();
  }
  process.exit(failed ? 1 : 0);
})();
