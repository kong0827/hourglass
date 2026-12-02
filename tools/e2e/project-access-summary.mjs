/* 项目权限摘要表与分配抽屉浏览器验收（本地隔离栈）。 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE=(process.env.E2E_BASE||'http://127.0.0.1:8081/hourglass').replace(/\/+$/,'');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const chrome=['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium'].find(p=>fs.existsSync(p));
const proc=spawn(chrome,['--headless=new','--remote-debugging-port=9334','--user-data-dir='+fs.mkdtempSync(path.join(os.tmpdir(),'hg-access-')),'--no-first-run','--window-size=1440,900'],{stdio:'ignore'});
let failed=0;const assert=(c,m)=>{console.log((c?'  PASS ':'  FAIL ')+m);if(!c)failed++;};
try{
  let ver;for(let i=0;i<60&&!ver;i++){try{ver=await(await fetch('http://127.0.0.1:9334/json/version')).json();}catch(e){await sleep(200);}}
  const ws=new WebSocket(ver.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let id=0;const pending=new Map(),errors=[];
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const {resolve,reject}=pending.get(m.id);pending.delete(m.id);m.error?reject(new Error(m.error.message)):resolve(m.result);}
    else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);};
  const send=(method,params={},sessionId)=>{const n=++id;ws.send(JSON.stringify({id:n,method,params,sessionId}));return new Promise((resolve,reject)=>pending.set(n,{resolve,reject}));};
  const target=await send('Target.createTarget',{url:'about:blank'});const {sessionId}=await send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
  for(const d of ['Page','Runtime'])await send(d+'.enable',{},sessionId);
  const call=(m,p={})=>send(m,p,sessionId);
  const ev=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;};
  const wait=async(expr,label)=>{for(let i=0;i<120;i++){try{if(await ev(expr))return;}catch(e){}await sleep(150);}throw new Error('超时：'+label);};
  const shot=async name=>{await ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,80))))');const r=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/hg-access-'+name+'.png',Buffer.from(r.data,'base64'));console.log('  SHOT /tmp/hg-access-'+name+'.png');};
  await call('Page.navigate',{url:BASE+'/login.html'});await wait("!!document.getElementById('loginForm')",'登录页');
  await ev(`(()=>{const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};set('uName','admin');set('uPass','admin123');document.getElementById('btnLogin').click();return true;})()`);
  await wait("location.pathname.indexOf('/login')===-1&&document.body.dataset.view",'登录完成');
  await wait("import('./js/core/state.js').then(({rt})=>!!rt.currentUser&&!!rt.currentWs&&rt.reqsLoaded)",'应用初始化');
  const wsId=await ev(`import('./js/core/api.js').then(({API})=>API.get('/api/workspaces')).then(rows=>{const w=(rows||[]).find(w=>w.type!=='personal'&&(w.myRole==='owner'||w.myRole==='admin'));return w?w.id:null;})`);
  if(!wsId)throw new Error('没有可管理的共享空间');
  console.log('  空间：'+wsId);
  await ev(`import('./js/core/api.js').then(({API})=>API.post('/api/workspaces/${wsId}/select',{}))`);
  await call('Page.navigate',{url:BASE+'/'});await wait(`import('./js/core/state.js').then(({rt})=>rt.currentWs&&rt.currentWs.id==='${wsId}'&&rt.reqsLoaded)`,'切换空间');
  await ev(`import('./js/core/router.js').then(m=>m.showView('settings')).then(()=>import('./js/views/settings.js')).then(m=>m.setSettingsTab('visibility'))`);
  await wait("!!document.querySelector('#projectAccessWrap [data-access-assign]')",'权限摘要');
  const summary=await ev(`(()=>{const t=document.querySelector('.access-summary');return {cols:t.querySelectorAll('thead th').length,projects:t.querySelectorAll('thead th').length-3,wrap:document.getElementById('projectAccessWrap'),overflow:document.documentElement.scrollWidth-innerWidth};})()`);
  assert(summary.cols===4&&summary.projects===1,'摘要表固定四列（实测 '+summary.cols+' 列）');
  assert(summary.overflow<=1,'1440 页面无横向溢出（'+summary.overflow+'px）');
  await shot('summary-1440');
  await ev(`document.querySelector('#projectAccessWrap [data-access-assign]').click()`);
  await wait("!!document.querySelector('.access-assign-layer.open')",'分配抽屉');
  const drawer=await ev(`(()=>{const s=document.querySelector('.access-assign-sheet'),r=s.getBoundingClientRect();return {width:Math.round(r.width),right:Math.round(r.right),vw:innerWidth,rows:s.querySelectorAll('.access-assign-row').length,overflow:s.scrollWidth-s.clientWidth};})()`);
  assert(drawer.width>=500&&drawer.width<=600&&drawer.right>=drawer.vw-2,'桌面抽屉宽 '+drawer.width+' 且贴右');
  assert(drawer.rows>=3&&drawer.overflow<=1,'抽屉逐行展示项目且无横向溢出（'+drawer.rows+' 行）');
  await shot('drawer-1440');
  const targetRow=await ev(`(()=>{const s=document.querySelector('.access-assign-row select');return {user:s.dataset.accessUser,project:s.dataset.accessProject,value:s.value};})()`);
  await ev(`(()=>{const s=document.querySelector('.access-assign-row select');s.value='read';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
  await wait("document.querySelector('[data-access-save-state]').textContent==='所有改动已保存'",'保存完成');
  assert(await ev(`import('./js/core/state.js').then(({rt})=>rt.projectAccessCache.grants.some(g=>g.userId==='${targetRow.user}'&&g.projectId==='${targetRow.project}'&&g.access==='read'))`),'保存后摘要缓存同步');
  await ev(`(()=>{const s=document.querySelector('.access-assign-row select');s.value=${JSON.stringify(targetRow.value)};s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
  await wait("document.querySelector('[data-access-save-state]').textContent==='所有改动已保存'",'还原完成');
  await ev(`(()=>{const s=document.querySelector('[data-access-project-search]');s.value='绝对不存在的项目';s.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  assert(await ev("document.querySelector('.access-assign-list').textContent.includes('没有符合条件的项目')"),'项目搜索无结果空态');
  await ev(`document.querySelector('.access-assign-layer [data-access-close]').click()`);await sleep(300);
  assert(await ev("document.querySelectorAll('.access-assign-layer.open').length===0"),'关闭后无抽屉残留');
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});await sleep(300);
  const mobile=await ev(`({overflow:document.documentElement.scrollWidth-innerWidth,card:getComputedStyle(document.querySelector('.access-summary')).display})`);
  assert(mobile.overflow<=1&&mobile.card==='block','390 摘要切卡片且无横向溢出（'+mobile.overflow+'px）');
  await ev(`document.querySelector('#projectAccessWrap [data-access-assign]').click()`);await sleep(300);
  const mobDrawer=await ev(`(()=>{const s=document.querySelector('.access-assign-sheet'),r=s.getBoundingClientRect();return {width:Math.round(r.width),left:Math.round(r.left),overflow:s.scrollWidth-s.clientWidth};})()`);
  assert(mobDrawer.width<=390&&mobDrawer.left>=0&&mobDrawer.overflow<=1,'390 抽屉铺满且无横向溢出');
  await shot('drawer-390');
  assert(!errors.length,'页面零运行异常'+(errors.length?'：'+errors.join(' | '):''));
  console.log(failed?'结果：'+failed+' 项失败':'结果：全部通过');
}catch(e){failed++;console.log('  ERROR '+(e.message||e));}
finally{proc.kill();process.exit(failed?1:0);}
