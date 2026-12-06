/* 批 1.5：R1 项目集版本记录发布→交付说明；R2 记录发布空态→补记；R3 导出→分享；R5 导出等待在途保存。
   除登录外不改业务数据：release / snapshot / delivery-note 的写接口全部用页面内 stub 返回。
   用法：
     E2E_BASE=http://127.0.0.1:8081/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
       node tools/e2e/handoff-b15.mjs
   演示库缺「待发布项目」「可分享的交付说明」时对应段 SKIP；SKIP 默认非零退出，E2E_ALLOW_SKIP=1 放行。 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const ALLOW_SKIP = process.env.E2E_ALLOW_SKIP === "1";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-b15-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome(){
  for(const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium", "google-chrome", "chromium"].filter(Boolean)){
    const r = spawnSync(bin, ["--version"], { encoding:"utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}

class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener("message", ev => this.on(ev.data)); }
  on(raw){ let m; try{ m = JSON.parse(raw); }catch(e){ return; }
    if(m.id && this.pending.has(m.id)){ const p = this.pending.get(m.id); this.pending.delete(m.id);
      if(m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); return; }
    if(m.method === "Runtime.exceptionThrown") this.errors.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
    if(m.method === "Runtime.consoleAPICalled" && m.params.type === "error") this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
  }
  send(method, params = {}, sessionId){ const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); }
}

let passed = 0, failed = 0, skipped = 0;
const ok = (cond, msg) => { if(cond){ passed++; console.log("  PASS " + msg); } else { failed++; console.log("  FAIL " + msg); } };
const skip = msg => { skipped++; console.log("  SKIP " + msg); };

async function main(){
  fs.mkdirSync(SHOTS, { recursive:true });
  console.log("批 1.5 手递手 E2E\n  地址：" + BASE + "\n  空间：" + WS + "\n  截图：" + SHOTS);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-b15-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1440,900", "about:blank"], { stdio:"ignore" });
  try{
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for(let i = 0; i < 100 && !port; i++){ try{ port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); }catch(e){ await sleep(100); } }
    let version;
    for(let i = 0; i < 80 && !version; i++){ try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok) version = await r.json(); }catch(e){ await sleep(200); } }
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); });
    const cdp = new Cdp(ws);
    const target = await cdp.send("Target.createTarget", { url:"about:blank" });
    const sid = (await cdp.send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
    for(const d of ["Page", "Runtime", "Log"]) await cdp.send(d + ".enable", {}, sid);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled:true }, sid).catch(() => {});
    const call = (m, p) => cdp.send(m, p, sid);
    const ev = async expr => { const r = await call("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true });
      if(r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined; };
    const api = body => ev(`(async () => { const { API } = await import("./js/core/api.js"); ${body} })()`);
    const waitFor = async (expr, label, timeout = 25000) => { const end = Date.now() + timeout; let last;
      while(Date.now() < end){ try{ last = await ev(expr); if(last) return last; }catch(e){ last = e.message; } await sleep(150); }
      throw new Error("timeout " + label + " " + JSON.stringify(last)); };
    const shot = async name => { await sleep(300); const r = await call("Page.captureScreenshot", { format:"png", fromSurface:true });
      fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, "base64")); console.log("  SHOT " + name); };
    const toastWith = label => waitFor(`(() => {
      const ts = [...document.querySelectorAll(".toast")].filter(t => !t.classList.contains("out"));
      const t = ts[ts.length - 1];
      if(!t) return false;
      const acts = [...t.querySelectorAll(".tact")].map(b => b.textContent.trim());
      return { text:t.innerText.replace(/\\s+/g, " "), acts:acts, hit:acts.indexOf(${JSON.stringify(label)}) >= 0 } ;
    })()`, "toast " + label, 12000);

    await call("Emulation.setDeviceMetricsOverride", { width:1440, height:900, deviceScaleFactor:1, mobile:false });
    await call("Page.navigate", { url:BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await ev(`(() => { const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles:true })); };
      set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true; })()`);
    await waitFor("!location.pathname.endsWith('login.html')", "登录完成", 30000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 30000);
    await api(`await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select", {}); return true;`);
    await call("Page.reload");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "固定空间", 30000);

    /* ---------- R2：记录发布没有待记录版本时，空态指向项目集版本「补记发布」 ---------- */
    console.log("R2 记录发布空态");
    await ev(`(async () => {
      const { API } = await import("./js/core/api.js");
      const b = window.__b15 = window.__b15 || {};
      b.origGet = API.get;
      API.get = function(url){
        if(String(url).indexOf("/api/versions/cross-project") === 0){
          return Promise.resolve([{ versionId:"V-B15-CLOSED", reqId:"P-B15", versionName:"已发布版本",
            versionStatus:"released", releasedAt:"2026-01-01" }]);
        }
        return b.origGet.apply(API, arguments);
      };
      location.hash = "#/record";
      return true;
    })()`);
    await waitFor(`document.body.dataset.view === "record" && !!document.getElementById("recPickVer")`, "记录发布选择器");
    const r2 = await waitFor(`(() => {
      const sel = document.getElementById("recPickVer");
      if(!sel || !sel.options.length) return false;
      const hint = document.querySelector("#recordBody .hint");
      const setBtn = document.querySelector("[data-rec-pick-set]");
      return { option:sel.options[0] ? sel.options[0].textContent : "", hint:hint ? hint.textContent : "",
        btn:setBtn && !setBtn.hidden ? setBtn.textContent.trim() : "" };
    })()`, "空态", 12000);
    ok(/没有可记录发布的版本/.test(r2.option) && /项目集版本/.test(r2.hint) && /补记/.test(r2.hint),
      "空态说明已发布版本去项目集版本补记");
    ok(r2.btn === "去项目集版本补记", "空态提供「去项目集版本补记」按钮");
    await ev(`(async () => { const { API } = await import("./js/core/api.js"); API.get = window.__b15.origGet; return true; })()`);
    await shot("b15-record-empty-1440.png");

    /* ---------- R1：项目集版本记录发布，全量生产→交付说明；部分发布→提示剩余 ---------- */
    console.log("R1 项目集版本记录发布");
    /* 合成一条覆盖 2 个项目的活动版本：只 stub 读接口，写入仍走 preview/release stub，不落库 */
    const synth = await ev(`(async () => {
      const { API } = await import("./js/core/api.js");
      const { rt, canEditReq } = await import("./js/core/state.js");
      const b = window.__b15 = window.__b15 || {};
      b.origGet = b.origGet || API.get;
      var pick = null;
      var setList = (rt.projectSets || []).filter(function(s){ return !s.archivedAt; });
      for(var i = 0; i < setList.length && !pick; i++){
        var ps = (rt.reqList || []).filter(function(r){
          return r.setId === setList[i].id && !r.archivedAt && !r.containerKind && canEditReq(r.id);
        });
        if(ps.length >= 2) pick = { setId:setList[i].id, p1:ps[0].id, p2:ps[1].id };
      }
      if(!pick) return null;
      var V = "V-B15-SYN";
      b.synthId = V;
      API.get = function(url){
        var u = String(url);
        if(u.indexOf("/api/project-sets/" + encodeURIComponent(pick.setId) + "/version-release") === 0){
          return Promise.resolve({ projects:[], plans:[], versions:[{
            versionId:V, versionName:"批 1.5 合成版本", versionStatus:"active",
            reqId:pick.p1, targetDate:"2026-12-31",
            coverageProjects:[
              { projectId:pick.p1, released:false, taskCount:2, doneCount:2, blockedCount:0, demandCount:1 },
              { projectId:pick.p2, released:false, taskCount:1, doneCount:1, blockedCount:0, demandCount:1 }
            ]
          }]});
        }
        if(u.indexOf("/api/versions/" + V + "/release-records") === 0) return Promise.resolve([]);
        if(u.indexOf("/api/release-plan-tasks") === 0){
          return Promise.resolve([
            { id:"T-B15-1", reqId:pick.p1, boardColumn:"done" },
            { id:"T-B15-2", reqId:pick.p2, boardColumn:"done" }
          ]);
        }
        return b.origGet.apply(API, arguments);
      };
      return pick;
    })()`);
    if(!synth){
      skip("空间内没有同属一个项目集、可写的两个项目，跳过 R1");
    }else{
      console.log("  INFO 合成版本 V-B15-SYN：" + synth.p1 + " / " + synth.p2);
      try{
        await ev(`(window.location.hash = "#/set-versions?set=" + encodeURIComponent(${JSON.stringify(synth.setId)}))`);
        await waitFor(`document.body.dataset.view === "set-versions" && !!document.querySelector('[data-sv-tab="versions"]')`, "项目集版本页", 30000);
        await ev(`(() => { const t = document.querySelector('[data-sv-tab="versions"]');
          if(t && !t.classList.contains("on")) t.click(); return true; })()`);
        await waitFor(`!!document.querySelector('[data-sv-release="V-B15-SYN"]')`, "合成版本行记录发布", 30000);
        await ev(`(async () => {
          const { API } = await import("./js/core/api.js");
          const b = window.__b15 = window.__b15 || {};
          b.origPost = b.origPost || API.post;
          b.record = { id:"REL-B15", versionId:"V-B15-SYN", reqId:"P-B15",
            environment:"production", result:"success", operation:"deploy" };
          b.preview = { scopeToken:"tok-b15", canPublish:true, planRevision:null, warnings:[], notices:[] };
          API.post = function(url){
            const u = String(url);
            if(u.indexOf("/release-preview") >= 0) return Promise.resolve(b.preview);
            if(/\\/release$/.test(u)) return Promise.resolve(b.record);
            return b.origPost.apply(API, arguments);
          };
          return true; })()`);
        const fillDev = `(() => { const el = document.getElementById("svRelDev");
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, "E2E 批 1.5 偏差说明");
          el.dispatchEvent(new Event("input", { bubbles:true })); return true; })()`;

        /* 部分发布：只留 1 个项目，不应出现交付入口 */
        await ev(`document.querySelector('[data-sv-release="V-B15-SYN"]').click(); true`);
        await waitFor(`!!document.querySelector("#setVerLayer #svRelTime")`, "记录发布抽屉", 20000);
        await ev(`(() => {
          const boxes = [...document.querySelectorAll("#setVerLayer [data-sv-rel-cov]")].filter(x => !x.disabled);
          boxes.forEach((x, i) => { if(i > 0 && x.checked) x.click(); });
          return true; })()`);
        await ev(fillDev);
        await waitFor(`!document.querySelector("[data-sv-rel-save]").disabled`, "部分发布可保存", 8000);
        await ev(`document.querySelector("[data-sv-rel-save]").click(); true`);
        const tp = await waitFor(`(() => { const ts = [...document.querySelectorAll(".toast")].filter(t => !t.classList.contains("out"));
          const t = ts[ts.length - 1]; if(!t || !/发布已记录/.test(t.innerText)) return false;
          return { text:t.innerText.replace(/\\s+/g, " "), acts:[...t.querySelectorAll(".tact")].map(b => b.textContent.trim()) }; })()`,
          "部分发布 toast", 12000);
        ok(tp.acts.length === 0 && /还剩 \d+ 个项目未发布/.test(tp.text), "部分发布只提示剩余项目，不给交付入口（" + tp.text + "）");
        await waitFor(`!document.querySelector("#setVerLayer").classList.contains("open")`, "抽屉关闭", 8000);
        await shot("b15-set-partial-toast-1440.png");

        /* 全量生产发布：出现「去确认交付说明」 */
        await waitFor(`!!document.querySelector('[data-sv-release="V-B15-SYN"]')`, "版本行刷新", 20000);
        await ev(`document.querySelector('[data-sv-release="V-B15-SYN"]').click(); true`);
        await waitFor(`!!document.querySelector("#setVerLayer #svRelTime")`, "记录发布抽屉", 20000);
        await ev(fillDev);
        const checked = await ev(`[...document.querySelectorAll("#setVerLayer [data-sv-rel-cov]")].filter(x => x.checked && !x.disabled).length`);
        ok(checked === 2, "重开抽屉后默认勾选全部待发布项目");
        await waitFor(`!document.querySelector("[data-sv-rel-save]").disabled`, "全量发布可保存", 8000);
        await ev(`document.querySelector("[data-sv-rel-save]").click(); true`);
        const tf = await waitFor(`(() => { const ts = [...document.querySelectorAll(".toast")].filter(t => !t.classList.contains("out"));
          const t = ts[ts.length - 1]; if(!t || !/发布已记录/.test(t.innerText)) return false;
          return { text:t.innerText.replace(/\\s+/g, " "), acts:[...t.querySelectorAll(".tact")].map(b => b.textContent.trim()) }; })()`,
          "全量发布 toast", 12000);
        ok(tf.acts.indexOf("去确认交付说明") >= 0, "全量生产发布后提供「去确认交付说明」");
        await shot("b15-set-full-toast-1440.png");
      }catch(e){
        const dbg = await ev(`(() => ({ hash:location.hash, view:document.body.dataset.view,
          rows:[...document.querySelectorAll("tr[data-sv-row]")].map(r => ({ id:r.dataset.svRow,
            name:(r.querySelector(".sv-vname")||{}).textContent,
            acts:[...r.querySelectorAll("[data-sv-release],[data-sv-open-version]")].map(b => b.textContent.trim()) })),
          sets:[...document.querySelectorAll("[data-sv-set]")].map(s => s.value) }))()`).catch(() => null);
        console.log("  DEBUG " + JSON.stringify(dbg));
        throw e;
      }finally{
        await ev(`(async () => { const { API } = await import("./js/core/api.js");
          if(window.__b15 && window.__b15.origGet) API.get = window.__b15.origGet;
          if(window.__b15 && window.__b15.origPost) API.post = window.__b15.origPost;
          return true; })()`).catch(() => {});
      }
    }

    /* ---------- R3 / R5：交付导出后去分享；冻结等待在途保存 ---------- */
    console.log("R3/R5 交付导出");
    let dCands = [];
    for(let i = 0; i < 20 && !dCands.length; i++){
      dCands = await api(`const rows = await API.get("/api/versions/cross-project");
        window.__b15Raw = rows;
        return (rows || []).filter(r => Number(r.productionSuccessCount) > 0)
          .map(r => ({ id:r.versionId, name:r.versionName }));`);
      if(!dCands || !dCands.length){ dCands = []; await sleep(300); }
    }
    console.log("  INFO 跨项目版本 " + (await ev("(window.__b15Raw||[]).length")) + " 条，生产发布过的 " + dCands.length + " 条");
    let dTarget = null, aggregate = null;
    for(const v of (dCands || [])){
      await call("Page.navigate", { url: BASE + "/#/delivery?versionId=" + encodeURIComponent(v.id) });
      try{
        await waitFor(`document.body.dataset.view === "delivery" && !!document.querySelector(".dl-banner")`, "交付说明", 20000);
        const agg = await api(`return await API.get("/api/versions/" + encodeURIComponent(${JSON.stringify(v.id)}) + "/delivery-note");`);
        const pending = await ev(`!!document.querySelector('[data-dl-act="accept-all"]')`);
        const unconfirm = await ev(`!!document.querySelector('[data-dl-act="unconfirm"]')`);
        if(agg && agg.canShare && (pending || unconfirm)){ dTarget = v; aggregate = agg; break; }
      }catch(e){ /* 换下一个候选 */ }
    }
    if(!dTarget){
      skip("演示库没有可分享且可确认的交付说明，跳过 R3/R5");
    }else{
      console.log("  INFO 交付说明：" + dTarget.name);
      const installStubs = (delay) => ev(`(() => {
        window.__b15.payload = ${JSON.stringify(aggregate)};
        window.__b15.locked = Object.assign({}, window.__b15.payload,
          { locked:true, canEdit:false, canSnapshot:false, snapshotId:"SNP-B15", docNo:"DL-B15-001" });
        window.__b15.delay = ${delay};
        const { API } = window.__b15_API_NS;
        API.put = function(url){
          if(String(url).indexOf("/delivery-note") >= 0){
            const pay = Object.assign({}, window.__b15.payload, { canEdit:true });
            const d = window.__b15.delay; window.__b15.delay = 0;
            if(d) return new Promise(function(res){ setTimeout(function(){ res(pay); }, d); });
            return Promise.resolve(pay);
          }
          return window.__b15.origPut.apply(API, arguments);
        };
        API.post = function(url){
          if(String(url).indexOf("/snapshots") >= 0) return Promise.resolve(window.__b15.locked);
          return window.__b15.origPost.apply(API, arguments);
        };
        return true; })()`);
      /* 先把 API 命名空间挂到 window，stub 里复用同一对象 */
      await ev(`(async () => { const { API } = await import("./js/core/api.js");
        const b = window.__b15 = window.__b15 || {};
        b.origPut = b.origPut || API.put; b.origPost = b.origPost || API.post;
        window.__b15_API_NS = { API: API }; return true; })()`);

      /* R3：确认全部 → 导出 md → toast 去分享 → 打开分享弹窗 */
      await installStubs(0);
      if(!await ev(`!!document.querySelector('[data-dl-act="accept-all"]')`)){
        await ev(`document.querySelector('[data-dl-act="unconfirm"]').click(); true`);
        await waitFor(`!!document.querySelector('[data-dl-act="accept-all"]')`, "撤回后可全部确认", 8000);
      }
      await ev(`document.querySelector('[data-dl-act="accept-all"]').click(); true`);
      await ev(`document.querySelector('[data-dl-act="export"]').click(); true`);
      await waitFor(`(() => { const b = document.getElementById("dlExportBody"); return !!b && !!b.offsetParent; })()`, "导出弹窗", 8000);
      await ev(`(() => { const t = document.querySelector('[data-dl-fmt="md"]'); if(t) t.click(); return true; })()`);
      await ev(`document.getElementById("dlExportGo").click(); true`);
      const t3 = await waitFor(`(() => {
        const ts = [...document.querySelectorAll(".toast")].filter(x => !x.classList.contains("out"));
        for(let i = ts.length - 1; i >= 0; i--){
          const acts = [...ts[i].querySelectorAll(".tact")].map(b => b.textContent.trim());
          if(acts.indexOf("去分享") >= 0) return { text:ts[i].innerText.replace(/\\s+/g, " "), acts:acts };
        }
        return false; })()`, "导出后 toast 去分享", 15000);
      ok(t3.acts.indexOf("去分享") >= 0, "Markdown 导出后 toast 提供「去分享」");
      await shot("b15-export-share-toast-1440.png");
      await ev(`(() => { const ts = [...document.querySelectorAll(".toast")];
        for(let i = ts.length - 1; i >= 0; i--){ const b = [...ts[i].querySelectorAll(".tact")].find(x => x.textContent.trim() === "去分享"); if(b){ b.click(); return true; } }
        return false; })()`);
      const shareOpen = await waitFor(`(() => { const b = document.getElementById("dlShareBody"); return !!b && !!b.offsetParent; })()`, "分享弹窗", 8000);
      ok(shareOpen, "点「去分享」打开分享弹窗");
      await shot("b15-share-dialog-1440.png");
      await ev(`(() => { const ms = [...document.querySelectorAll(".modal-layer")]; const m = ms[ms.length - 1];
        const c = m && m.querySelector("[data-dl-close]"); if(c) c.click(); return true; })()`);

      /* R5：自动保存在途时点导出，冻结必须等保存完成后锁定，不能被在途响应解锁 */
      await call("Page.reload");
      await waitFor(`document.body.dataset.view === "delivery"`, "交付报告视图", 25000);
      /* 重载后可能落在选择页：走同一入口函数回到该版本工作台 */
      await ev(`import("./js/views/delivery.js").then(function(m){
        m.openDeliveryNote(${JSON.stringify(dTarget.id)}, ""); return true; })`);
      await waitFor(`!!document.querySelector(".dl-banner")`, "交付说明重载", 25000);
      await ev(`(async () => { const { API } = await import("./js/core/api.js");
        const b = window.__b15 = window.__b15 || {};
        b.origPut = b.origPut || API.put; b.origPost = b.origPost || API.post;
        window.__b15_API_NS = { API: API }; return true; })()`);
      const fresh = await api(`return await API.get("/api/versions/" + encodeURIComponent(${JSON.stringify(dTarget.id)}) + "/delivery-note");`);
      aggregate = fresh || aggregate;
      await installStubs(1400);
      if(!await ev(`!!document.querySelector('[data-dl-act="accept-all"]')`)){
        if(await ev(`!!document.querySelector('[data-dl-act="unconfirm"]')`)){
          await ev(`document.querySelector('[data-dl-act="unconfirm"]').click(); true`);
          await waitFor(`!!document.querySelector('[data-dl-act="accept-all"]')`, "撤回后可全部确认", 8000);
        }
      }
      if(!await ev(`!!document.querySelector('[data-dl-act="accept-all"]')`)){
        skip("重载后没有可确认段落，跳过 R5 竞态断言");
      }else{
        await ev(`document.querySelector('[data-dl-act="accept-all"]').click(); true`);
        /* 900ms 后自动保存发起，PUT 被 stub 拖 1400ms；此时点导出制造竞态 */
        await sleep(1050);
        await ev(`document.querySelector('[data-dl-act="export"]').click(); true`);
        await waitFor(`(() => { const b = document.getElementById("dlExportBody"); return !!b && !!b.offsetParent; })()`, "导出弹窗", 8000);
        await ev(`(() => { const t = document.querySelector('[data-dl-fmt="html"]'); if(t) t.click(); return true; })()`);
        await ev(`document.getElementById("dlExportGo").click(); true`);
        const locked1 = await waitFor(`(() => { const r = document.querySelector(".dl-rail");
          return !!r && r.classList.contains("locked"); })()`, "冻结后锁定态", 12000);
        ok(locked1, "在途保存未完成时导出，冻结结束后仍是锁定态");
        await sleep(1200);
        /* 锁定态写在渲染结果里：在途响应若把 data 解锁，要等下一次重绘才看得出。
           点一个语气选项触发重绘（锁定时应为空操作） */
        await ev(`(() => { const b = document.querySelector('[data-dl-act="tone"][data-dl-val="internal"]');
          if(b) b.click(); return true; })()`);
        await sleep(300);
        const locked2 = await ev(`(() => { const r = document.querySelector(".dl-rail");
          return !!r && r.classList.contains("locked"); })()`);
        ok(locked2, "在途保存响应到达后未把锁定态覆盖回可编辑");
        await shot("b15-freeze-race-1440.png");
      }
      await ev(`(async () => { const { API } = await import("./js/core/api.js"); API.put = window.__b15.origPut; API.post = window.__b15.origPost; return true; })()`);
    }

    if(cdp.errors.length) console.log("  INFO console 错误：" + JSON.stringify(cdp.errors.slice(0, 5)));
    console.log("结果：PASS " + passed + " / FAIL " + failed + " / SKIP " + skipped
      + (skipped && !ALLOW_SKIP ? "（SKIP 视为未通过；E2E_ALLOW_SKIP=1 可放行）" : ""));
    if(failed || (skipped && !ALLOW_SKIP)) process.exitCode = 1;
  }finally{
    try{ child.kill(); }catch(e){}
  }
}
main().catch(e => { console.error("FAIL " + e.message); process.exitCode = 1; });
