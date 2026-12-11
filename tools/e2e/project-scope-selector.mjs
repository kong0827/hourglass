/* 统一项目范围选择器真实浏览器验收：范围单选 / 多选 / 归属单选与移动端提交。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "zhoujinsong";
const PASS = process.env.E2E_PASS || "admin123";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-scope-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (v, msg) => { if(!v) throw new Error(msg); };

function chrome(){
  const bins = [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for(const bin of bins){ const r = spawnSync(bin, ["--version"], { encoding:"utf8" }); if(!r.error && r.status === 0) return bin; }
  throw new Error("找不到 Chrome");
}
class Cdp {
  constructor(ws){ this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; ws.addEventListener("message", e => this.onMessage(e.data)); }
  onMessage(raw){
    let m; try{ m = JSON.parse(raw); }catch(e){ return; }
    if(m.id && this.pending.has(m.id)){ const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if(m.method) this.events.push(m);
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  errors(){ const e = this.events.filter(x => x.method === "Runtime.exceptionThrown" || (x.method === "Log.entryAdded" && x.params.entry.level === "error")); this.events = []; return e; }
}
async function connect(port){
  const end = Date.now() + 15000;
  while(Date.now() < end){
    try{ const r = await fetch(`http://127.0.0.1:${port}/json/version`); if(r.ok){ const v = await r.json(); const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener("open", res, { once:true }); ws.addEventListener("error", rej, { once:true }); }); return new Cdp(ws); } }catch(e){}
    await sleep(150);
  }
  throw new Error("CDP 未就绪");
}

async function main(){
  fs.mkdirSync(SHOTS, { recursive:true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-scope-profile-"));
  const child = spawn(chrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1440,900", "about:blank"], { stdio:"ignore" });
  let cdp;
  try{
    let port = 0;
    for(let i = 0; i < 100; i++){ try{ port = Number(fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]); if(port) break; }catch(e){} await sleep(100); }
    assert(port, "Chrome 调试端口");
    cdp = await connect(port);
    const target = await cdp.send("Target.createTarget", { url:"about:blank" });
    const sessionId = (await cdp.send("Target.attachToTarget", { targetId:target.targetId, flatten:true })).sessionId;
    for(const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
    await cdp.send("Network.setBypassServiceWorker", { bypass:true }, sessionId);
    const call = (m, p) => cdp.send(m, p, sessionId);
    const ev = async expression => {
      const r = await call("Runtime.evaluate", { expression, awaitPromise:true, returnByValue:true, userGesture:true });
      if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result?.value;
    };
    const wait = async (expression, label, timeout = 25000) => {
      const end = Date.now() + timeout; let last;
      while(Date.now() < end){ try{ last = await ev(expression); if(last) return last; }catch(e){ last = e.message; } await sleep(150); }
      const bad = cdp.errors().filter(x => x.method === "Runtime.exceptionThrown" || (x.method === "Log.entryAdded" && x.params.entry.source !== "network"));
      if(bad.length) console.log("DEBUG errors", JSON.stringify(bad.slice(0, 2)));
      if(label === "demand board trigger") console.log("DEBUG demand", await ev(`JSON.stringify({view:document.body.dataset.view,req:document.querySelector('#demandReq')?.outerHTML,body:document.body.innerText.slice(-1500)})`).catch(e => e.message));
      if(label.startsWith("analysis scope trigger")) console.log("DEBUG analysis", await ev(`import('./js/core/state.js').then(({rt})=>JSON.stringify({view:document.body.dataset.view,loaded:rt.reqsLoaded,reqs:(rt.reqList||[]).length,ws:rt.currentWs&&rt.currentWs.id,sample:(rt.reqList||[])[0],html:document.querySelector('#reviewReq')?.parentElement?.outerHTML}))`).catch(e => e.message));
      if(label === "portfolio trigger") console.log("DEBUG portfolio", await ev(`JSON.stringify({view:document.body.dataset.view,body:document.body.innerText.slice(-800)})`).catch(e => e.message));
      if(label === "case set rendered") console.log("DEBUG case", await ev(`import('./js/views/testcases.js').then((m)=>JSON.stringify({meta:document.querySelector('#tcMeta')?.textContent,value:document.querySelector('#tcReq')?.__scopeMulti?.getValue(),mode:m.currentTcMode(),list:document.querySelector('#tcList')?.innerText.slice(0,500)}))`).catch(e => e.message));
      if(label === "navigation") console.log("DEBUG navigation", await ev(`import('./js/core/state.js').then(({rt})=>JSON.stringify({href:location.href,view:document.body.dataset.view,ready:document.readyState,loaded:rt.reqsLoaded,loading:rt.reqsLoading,error:rt.reqsError,ws:rt.currentWs&&rt.currentWs.id,text:document.body.innerText.slice(0,300)}))`).catch(e => e.message));
      throw new Error(`超时 ${label}: ${JSON.stringify(last)}`);
    };
    const nav = async hash => { await call("Page.navigate", { url:"about:blank" }); await wait("document.readyState === 'complete'", "clear page"); await call("Page.navigate", { url:BASE + "/index.html" + hash }); await wait("document.readyState === 'complete' && document.body.dataset.view && import('./js/core/state.js').then(({rt})=>!!rt.currentWs && rt.reqsLoaded).catch(()=>false)", "navigation", 60000); };
    const shot = async name => { const r = await call("Page.captureScreenshot", { format:"png", captureBeyondViewport:true }); fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from(r.data, "base64")); };
    const clean = label => { const bad = cdp.errors().filter(x => x.method === "Runtime.exceptionThrown" || (x.method === "Log.entryAdded" && x.params.entry.level === "error" && x.params.entry.source !== "network")); assert(!bad.length, label + ": " + JSON.stringify(bad.slice(0, 2))); };
    const pass = msg => console.log("PASS " + msg);

    await call("Page.navigate", { url:BASE + "/login.html" });
    await wait("!!document.getElementById('loginForm')", "login form");
    await ev(`(() => { const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};set('uName',${JSON.stringify(USER)});set('uPass',${JSON.stringify(PASS)});document.getElementById('btnLogin').click(); })()`);
    await wait("location.pathname.indexOf('/login') === -1 && document.body.dataset.view", "login");
    await wait("import('./js/core/state.js').then(({rt})=>!!rt.currentWs && rt.reqsLoaded)", "runtime");
    pass("登录与应用初始化");

    const setInfo = await wait(`import('./js/core/state.js').then(({rt})=>{const s=(rt.projectSets||[]).find(s=>(rt.reqList||[]).some(r=>r.setId===s.id&&!r.archivedAt));return s?{id:s.id,name:s.name}:null;})`, "project set");
    assert(setInfo, "演示空间需要至少一个项目集");
    const projectInfo = await ev(`import('./js/core/state.js').then(({rt})=>{const p=rt.reqList.find(r=>!r.archivedAt);return {id:p.id,name:p.name};})`);
    await nav("#/board");
    await wait("!!document.querySelector('[data-dim-open=\"reqs\"]')", "board project dimension");
    await ev(`document.querySelector('[data-dim-open="reqs"]').click()`);
    await wait("!!document.querySelector('.scope-picker')", "multi picker");
    assert(await ev(`document.querySelectorAll('.scope-picker [data-scope-setgroup]').length > 0`), "multi set checkboxes");
    await ev(`document.querySelector('[data-scope-setgroup="${setInfo.id}"]').click()`);
    await wait(`import('./js/core/state.js').then(({state})=>state.reqSets.includes(${JSON.stringify(setInfo.id)}))`, "atomic set apply");
    assert(await ev(`document.querySelectorAll('.scope-picker [data-scope-project]:disabled').length > 0`), "included children disabled");
    await shot("multi-set-1440");
    await ev(`document.querySelector('[data-scope-setgroup="${setInfo.id}"]').click()`);
    await wait(`import('./js/core/state.js').then(({state})=>state.reqSets.length===0)`, "set cancel");
    await ev(`(() => {const i=document.querySelector('[data-scope-search]');i.value='__no_such_project__';i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    assert(await ev(`document.activeElement.matches('[data-scope-search]') && !!document.querySelector('[data-scope-clear-search]')`), "search focus and empty state");
    await ev(`document.querySelector('[data-scope-clear-search]').click()`);
    await ev(`document.querySelector('[data-scope-project="${projectInfo.id}"]').click()`);
    await wait(`import('./js/core/state.js').then(({state})=>state.reqs.length===1 && state.reqs[0]===${JSON.stringify(projectInfo.id)})`, "single project in multi");
    await ev(`document.querySelector('[data-scope-all]').click()`);
    await wait(`import('./js/core/state.js').then(({state})=>state.reqAll && state.reqs.length===0)`, "all projects");
    await ev(`document.querySelector('[data-scope-all]').click()`);
    await wait(`import('./js/core/state.js').then(({state})=>!state.reqAll && state.reqs.length===0)`, "leave all");
    await ev(`document.querySelector('[data-scope-project="${projectInfo.id}"]').click()`);
    await ev(`document.querySelector('.scope-picker [data-scope-close]').click()`);
    pass("范围多选：原子项目集、已包含、搜索焦点、全部互斥");

    await nav("#/phase");
    await wait("!!document.querySelector('#phaseReq + [data-scope-trigger]')", "version scope trigger");
    await ev(`document.querySelector('#phaseReq + [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker')", "single picker");
    assert(await ev(`document.querySelectorAll('.scope-picker [data-scope-setgroup][role="radio"]').length > 0`), "single set radios");
    await ev(`(() => {const b=document.querySelector('[data-scope-setgroup="${setInfo.id}"]');b.click();})()`);
    await wait(`document.querySelector('#phaseReq').value === ${JSON.stringify("__set:" + setInfo.id)}`, "version set native value");
    await ev(`document.querySelector('#phaseReq + [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker')", "single reopen");
    await ev(`document.querySelector('[data-scope-project="${projectInfo.id}"]').click()`);
    await wait(`document.querySelector('#phaseReq').value === ${JSON.stringify(projectInfo.id)}`, "version project native value");
    pass("版本范围单选：全部 / 项目集 / 项目值兼容");

    await nav("#/portfolio");
    await wait("!!document.querySelector('#portfolioBody [data-scope-trigger]')", "portfolio trigger");
    await ev(`document.querySelector('#portfolioBody [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker')", "portfolio picker");
    await ev(`document.querySelector('[data-scope-setgroup="${setInfo.id}"]').click()`);
    await wait(`document.querySelector('#portfolioBody [data-pf-set]').value === ${JSON.stringify("set:" + setInfo.id)}`, "portfolio set native value");
    await ev(`document.querySelector('#portfolioBody [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker')", "portfolio project picker");
    await ev(`document.querySelector('[data-scope-project="${projectInfo.id}"]').click()`);
    await wait(`document.querySelector('#pageTitleText').textContent === ${JSON.stringify(projectInfo.name)}`, "portfolio project title");
    pass("组合概览：单选项目并更新页头范围");

    const analysisScopes = [
      ["#/review", "#reviewReq"],
      ["#/investment", "#invProjectSelect"],
      ["#/report", "#reportProjectSelect"],
      ["#/workload", '[data-workload-filter="reqId"]'],
      ["#/branches", "#branchProjectFilter"]
    ];
    for(const [hash, selector] of analysisScopes){
      await nav(hash);
      await wait(`!!document.querySelector(${JSON.stringify(selector + " + [data-scope-trigger]")})`, "analysis scope trigger " + selector);
      await ev(`document.querySelector(${JSON.stringify(selector + " + [data-scope-trigger]")}).click()`);
      await wait(`!!document.querySelector('[data-scope-setgroup="${setInfo.id}"]')`, "analysis set option " + selector);
      if(hash === "#/report") await ev(`(() => { const select = document.querySelector('#reportProjectSelect'); select.replaceWith(select.cloneNode(true)); })()`);
      await ev(`document.querySelector('[data-scope-setgroup="${setInfo.id}"]').click()`);
      await wait(`document.querySelector(${JSON.stringify(selector)}).value === ${JSON.stringify("set:" + setInfo.id)}`, "analysis set native " + selector, 25000).catch(async ex => { throw new Error(ex.message + " " + await ev(`JSON.stringify({value:document.querySelector(${JSON.stringify(selector)}).value,options:document.querySelector(${JSON.stringify(selector)}).innerHTML,trigger:document.querySelector(${JSON.stringify(selector + " + [data-scope-trigger]")})?.textContent,text:document.body.innerText.slice(-1800)})`)); });
      clean("分析模块 " + selector);
      pass("分析/分支范围单选：" + selector);
    }

    await nav("#/testcases");
    await wait("!!document.querySelector('#tcModeSeg [data-tc-mode=\"cases\"]')", "case mode tab");
    await ev(`document.querySelector('#tcModeSeg [data-tc-mode="cases"]').click()`);
    await wait("!!document.querySelector('#tcReq + [data-scope-trigger]')", "case scope trigger");
    await ev(`document.querySelector('#tcReq + [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker [data-scope-setgroup]')", "case multi picker");
    assert(await ev(`document.querySelectorAll('.scope-picker [data-scope-setgroup][role="checkbox"]').length > 0`), "case range is multi-select");
    await ev(`document.querySelector('.scope-picker [data-scope-all]').click()`);
    await ev(`document.querySelector('[data-scope-setgroup="${setInfo.id}"]').click()`);
    await wait(`document.querySelector('#tcReq + [data-scope-trigger]').textContent.includes(${JSON.stringify(setInfo.name)})`, "case set applied");
    await wait(`document.querySelector('#tcMeta').textContent.includes('个项目')`, "case set rendered", 60000);
    assert(await ev(`document.querySelector('#tcMeta').textContent.includes(${JSON.stringify(setInfo.name)})`), "case meta shows selected set: " + await ev(`(async()=>{const m=await import('./js/views/testcases.js');return JSON.stringify({meta:document.querySelector('#tcMeta').textContent,value:document.querySelector('#tcReq').__scopeMulti.getValue(),mode:m.currentTcMode()});})()`));
    await shot("case-multi-set-1440");
    await ev(`document.querySelector('#tcReq + [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker')", "case picker reopen");
    await ev(`document.querySelector('.scope-picker [data-scope-close]').click()`);
    await ev(`document.querySelector('#tcModeSeg [data-tc-mode="coverage"]').click()`);
    await wait("!!document.querySelector('#tcReq + [data-scope-trigger]') && document.querySelector('#view-testcases').classList.contains('cov-mode')", "coverage single mode");
    await ev(`document.querySelector('#tcReq + [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker')", "coverage picker");
    assert(await ev(`!document.querySelector('.scope-picker [data-scope-all],.scope-picker [data-scope-setgroup]') && document.querySelectorAll('.scope-picker [role="radio"]').length > 0`), "coverage remains owner-like single project range");
    await ev(`document.querySelector('[data-scope-project="${projectInfo.id}"]').click()`);
    await wait(`document.querySelector('#tcReq').value === ${JSON.stringify(projectInfo.id)}`, "coverage project selected");
    await ev(`document.querySelector('#tcModeSeg [data-tc-mode="defects"]').click()`);
    await wait("!!document.querySelector('#tcDefReq + [data-scope-trigger]') && !document.querySelector('#tcDefReq + [data-scope-trigger]').hidden", "defect trigger");
    await ev(`document.querySelector('#tcDefReq + [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker [data-scope-setgroup]')", "defect multi picker");
    await ev(`document.querySelector('.scope-picker [data-scope-all]').click()`);
    await ev(`document.querySelector('[data-scope-setgroup="${setInfo.id}"]').click()`);
    await wait(`document.querySelector('#tcDefReq + [data-scope-trigger]').textContent.includes(${JSON.stringify(setInfo.name)})`, "defect set applied");
    pass("测试域：用例 / 缺陷范围多选，覆盖矩阵保持单选");

    await nav("#/demands?view=board");
    await wait("!!document.querySelector('#demandReq + [data-scope-trigger]')", "demand board trigger");
    cdp.events = [];
    await ev(`document.querySelector('#demandReq + [data-scope-trigger]').click()`);
    await wait("!!document.querySelector('.scope-picker [data-scope-setgroup]')", "demand single picker");
    await ev(`document.querySelector('[data-scope-setgroup="${setInfo.id}"]').click()`);
    await wait(`document.querySelector('#demandReq').value === ${JSON.stringify("set:" + setInfo.id)}`, "demand set selected");
    await wait("document.querySelector('#demandBody [data-dem-card]') || document.querySelector('#demandBody .empty-state')", "demand board loaded");
    const setProjectIds = await ev(`import('./js/core/state.js').then(({rt})=>rt.reqList.filter(r=>r.setId===${JSON.stringify(setInfo.id)}&&!r.archivedAt).map(r=>r.id))`);
    const demandRequest = await (async () => {
      const end = Date.now() + 15000;
      while(Date.now() < end){
        const requests = cdp.events.filter(x => x.method === "Network.requestWillBeSent").map(x => x.params).filter(p => p.request.url.includes("/api/demands/board"));
        const hit = requests.find(p => { const u = new URL(p.request.url); const reqs = (u.searchParams.get("reqs") || "").split(","); return !u.searchParams.has("reqId") && setProjectIds.length > 0 && setProjectIds.every(id => reqs.includes(id)); });
        if(hit) return hit;
        await sleep(150);
      }
      throw new Error("demand UI request expands set into reqs without set reqId: " + JSON.stringify(cdp.events.filter(x => x.method === "Network.requestWillBeSent").map(x => x.params.request.url).filter(u => u.includes("/api/demands"))));
    })();
    assert(demandRequest, "demand UI request expands set into reqs without set reqId");
    await (async () => {
      const end = Date.now() + 25000;
      while(Date.now() < end){
        if(cdp.events.some(x => x.method === "Network.loadingFinished" && x.params.requestId === demandRequest.requestId)) return;
        await sleep(150);
      }
      throw new Error("demand board request did not finish");
    })();
    const response = await call("Network.getResponseBody", { requestId:demandRequest.requestId });
    const payload = JSON.parse(response.body);
    assert(payload.code === 0, "demand board request succeeded");
    const setDemandTitles = Object.values(payload.data.columns || {}).flatMap(c => c.items || []).map(d => d.title);
    await wait(`Array.from(document.querySelectorAll('#demandBody [data-dem-card] .link-title')).every(el => ${JSON.stringify(setDemandTitles)}.includes(el.textContent))`, "demand cards rendered from scoped response");
    const renderedTitles = await ev(`Array.from(document.querySelectorAll('#demandBody [data-dem-card] .link-title')).map(el=>el.textContent)`);
    assert(renderedTitles.every(title => setDemandTitles.includes(title)), "rendered demand cards belong to selected project set");
    await shot("demand-set-board-1440");
    await ev(`document.querySelector('[data-dem-open="review"]').click()`);
    await wait("!!document.querySelector('.dem-work-page [data-dem-work-filter=\"reqId\"] + [data-scope-trigger]')", "demand workpage scope trigger");
    const workScope = await ev(`JSON.stringify({value:document.querySelector('[data-dem-work-filter="reqId"]').value,req:document.querySelector('.dem-work-scope')?.textContent,hash:location.hash,storage:localStorage.getItem('ds.demandView.v2')})`);
    assert(await ev(`document.querySelector('[data-dem-work-filter="reqId"]').value === ${JSON.stringify("set:" + setInfo.id)}`), "demand workpage retains set scope: " + workScope);
    await shot("demand-set-workpage-1440");
    pass("需求看板：项目集按展开项目过滤，旧接口值保持兼容");

    const pickerStates = await ev(`(async () => {
      const { openProjectScope } = await import('./js/core/project-scope-selector.js');
      const { UI } = await import('./js/core/ui.js');
      const a = document.createElement('button'); a.id='pickerStateAnchor'; a.textContent='状态'; document.body.appendChild(a);
      const states = [];
      for(const dataState of ['loading','error','empty']){
        let retried = false;
        openProjectScope(a, { mode:'multi', value:{}, projects:[], dataState, onRetry:()=>{retried=true;} });
        states.push({dataState, text:document.querySelector('.scope-picker-body').textContent, aria:document.querySelector('.scope-picker').getAttribute('aria-modal')});
        const retry = document.querySelector('[data-scope-retry]');
        if(retry) retry.click();
        if(dataState === 'error' && !retried) throw new Error('retry handler not called');
        UI.closeAllPops();
      }
      a.remove();
      return states;
    })()`);
    assert(pickerStates[0].text.includes('加载中') && !pickerStates[0].text.includes('还没有可选项目'), "loading state is distinct from empty");
    assert(pickerStates[1].text.includes('加载失败') && pickerStates[1].text.includes('重试'), "error state offers retry");
    assert(pickerStates[2].text.includes('还没有可选项目') && !pickerStates[2].text.includes('加载失败'), "empty state only after successful load");
    assert(pickerStates.every(s => s.aria === null), "desktop popover is not a modal");
    pass("选择器状态：加载 / 错误重试 / 真空态区分");

    const ownerResult = await ev(`(async () => {
      const { openProjectScope } = await import('./js/core/project-scope-selector.js');
      const a = document.createElement('button'); a.id='ownerTestAnchor'; a.textContent='归属'; document.body.appendChild(a);
      let picked = null;
      openProjectScope(a, { mode:'owner', value:'p1', projects:[
        {id:'p1',name:'可写项目',setId:'s1',access:'write'},
        {id:'p2',name:'只读项目',setId:'s1',access:'read'},
        {id:'p3',name:'归档项目',setId:'s1',access:'write',archivedAt:'2026-01-01'}
      ], onChange:v=>{picked=v;} });
      const noScope = !document.querySelector('.scope-picker [data-scope-all],[data-scope-setgroup]');
      const readDisabled = document.querySelector('[data-scope-owner="p2"]').disabled;
      const archivedDisabled = document.querySelector('[data-scope-owner="p3"]').disabled;
      document.querySelector('[data-scope-owner="p1"]').click();
      return {noScope,readDisabled,archivedDisabled,picked,closed:!document.querySelector('.scope-picker')};
    })()`);
    assert(ownerResult.noScope && ownerResult.readDisabled && ownerResult.archivedDisabled && ownerResult.picked === 'p1' && ownerResult.closed, "归属单选权限与返回项目 ID");
    await ev(`document.querySelector('#ownerTestAnchor')?.remove()`);
    assert(await ev(`import('./js/core/project-scope-selector.js').then(({singleToNative,singleFromNative})=>singleToNative({kind:'all'},{allValue:''})==='' && singleFromNative('',{allValue:''}).kind==='all')`), "空字符串全部值兼容");
    pass("归属单选：只返回项目 ID，只读与归档禁选");

    await nav("#/board");
    await wait("!!document.querySelector('[data-dim-open=\"reqs\"]')", "board mobile");
    await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:1, mobile:true });
    await sleep(300);
    await ev(`import('./js/core/state.js').then(({state})=>{state.reqSets=[];state.reqAll=false;state.reqs=[];return true;})`);
    await ev(`document.querySelector('[data-dim-open="reqs"]').click()`);
    await wait("!!document.querySelector('.scope-picker.as-sheet')", "mobile sheet");
    assert(await ev(`document.querySelector('.scope-picker').getAttribute('aria-modal') === 'true'`), "mobile sheet exposes modal semantics");
    assert(await ev(`document.querySelector('.scope-done').offsetParent !== null`), "mobile multi sheet exposes done action");
    assert(await ev(`(() => { const last = document.querySelector('.scope-picker [data-scope-done]'); last.focus(); return document.activeElement === last; })()`), "mobile sheet focuses last action");
    await call("Input.dispatchKeyEvent", { type:"keyDown", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
    await call("Input.dispatchKeyEvent", { type:"keyUp", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
    assert(await ev(`document.activeElement.matches('.scope-picker [data-scope-close]')`), "mobile Tab wraps focus inside sheet");
    await ev(`document.querySelector('[data-scope-project="${projectInfo.id}"]').click()`);
    assert(await ev(`import('./js/core/state.js').then(({state})=>state.reqs.length===0)`), "mobile draft not applied");
    await shot("multi-draft-390");
    await ev(`document.querySelector('.scope-picker-foot [data-scope-done]').click()`);
    await wait(`import('./js/core/state.js').then(({state})=>state.reqs.length===1 && state.reqs[0]===${JSON.stringify(projectInfo.id)})`, "mobile done apply");
    pass("移动端底部面板：完成前是草稿，完成后生效");
    await ev(`document.querySelector('[data-dim-open="reqs"]').click()`);
    await wait("!!document.querySelector('.scope-picker.as-sheet')", "mobile reopen");
    await ev(`document.querySelector('[data-scope-project="${projectInfo.id}"]').click()`);
    await ev(`document.querySelector('.scope-picker-head [data-scope-close]').click()`);
    await wait("!document.querySelector('.scope-picker')", "mobile cancel close");
    assert(await ev(`import('./js/core/state.js').then(({state})=>state.reqs.length===1 && state.reqs[0]===${JSON.stringify(projectInfo.id)})`), "mobile cancel keeps applied scope");
    pass("移动端底部面板：关闭按钮取消未提交草稿");
    clean("运行期");
    console.log("全部通过，截图：" + SHOTS);
  }finally{
    try{ cdp?.send("Browser.close"); }catch(e){}
    child.kill();
  }
}
main().catch(e => { console.error("FAIL " + e.message); process.exitCode = 1; });
