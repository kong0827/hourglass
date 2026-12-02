/* 批量项目分配浏览器验收：逐项目配置、草稿、保存与 390 布局。 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE=(process.env.E2E_BASE||'http://127.0.0.1:8081/hourglass').replace(/\/+$/,'');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const chrome=['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium'].find(p=>fs.existsSync(p));
const proc=spawn(chrome,['--headless=new','--remote-debugging-port=9335','--user-data-dir='+fs.mkdtempSync(path.join(os.tmpdir(),'hg-access-bulk-')),'--no-first-run','--window-size=1440,900'],{stdio:'ignore'});
let failed=0;const assert=(c,m)=>{console.log((c?'  PASS ':'  FAIL ')+m);if(!c)failed++;};
try{
  let ver;for(let i=0;i<60&&!ver;i++){try{ver=await(await fetch('http://127.0.0.1:9335/json/version')).json();}catch(e){await sleep(200);}}
  const ws=new WebSocket(ver.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let id=0;const pending=new Map(),errors=[];
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const {resolve,reject}=pending.get(m.id);pending.delete(m.id);m.error?reject(new Error(m.error.message)):resolve(m.result);}
    else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);};
  const send=(method,params={},sessionId)=>{const n=++id;ws.send(JSON.stringify({id:n,method,params,sessionId}));return new Promise((resolve,reject)=>pending.set(n,{resolve,reject}));};
  const target=await send('Target.createTarget',{url:'about:blank'});const {sessionId}=await send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
  for(const d of ['Page','Runtime','Network'])await send(d+'.enable',{},sessionId);
  await send('Network.setCacheDisabled',{cacheDisabled:true},sessionId);
  const call=(m,p={})=>send(m,p,sessionId);
  const ev=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;};
  const wait=async(expr,label)=>{for(let i=0;i<120;i++){try{if(await ev(expr))return;}catch(e){}await sleep(150);}throw new Error('超时：'+label);};
  const shot=async name=>{await ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,80))))');const r=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/hg-access-bulk-'+name+'.png',Buffer.from(r.data,'base64'));console.log('  SHOT /tmp/hg-access-bulk-'+name+'.png');};
  await call('Page.navigate',{url:BASE+'/login.html'});await wait("!!document.getElementById('loginForm')",'登录页');
  await ev(`(()=>{const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};set('uName','admin');set('uPass','admin123');document.getElementById('btnLogin').click();return true;})()`);
  await wait("location.pathname.indexOf('/login')===-1&&document.body.dataset.view",'登录完成');
  await wait("import('./js/core/state.js').then(({rt})=>!!rt.currentUser&&!!rt.currentWs&&rt.reqsLoaded)",'应用初始化');
  const wsId=await ev(`import('./js/core/api.js').then(({API})=>API.get('/api/workspaces')).then(rows=>{const w=(rows||[]).find(w=>w.type!=='personal'&&(w.myRole==='owner'||w.myRole==='admin'));return w?w.id:null;})`);
  if(!wsId)throw new Error('没有可管理的共享空间');
  console.log('  空间：'+wsId);
  await ev(`import('./js/core/api.js').then(({API})=>API.post('/api/workspaces/${wsId}/select',{}))`);
  await call('Page.navigate',{url:BASE+'/'});await wait(`import('./js/core/state.js').then(({rt})=>rt.currentWs&&rt.currentWs.id==='${wsId}'&&rt.reqsLoaded)`,'切换空间');
  await ev(`import('./js/core/router.js').then(m=>m.showView('settings')).then(()=>import('./js/views/settings.js')).then(m=>m.setSettingsTab('members'))`);
  await wait("document.querySelectorAll('[data-member-check]').length>=2",'成员列表');
  const chosen=await ev(`Array.from(document.querySelectorAll('.member-row')).filter(r=>r.querySelector('[data-member-access]')).slice(0,2).map(r=>r.dataset.mid)`);
  if(chosen.length<1)throw new Error('至少需要一位可配置成员');
  await ev(`(${JSON.stringify(chosen)}).forEach(id=>document.querySelector('[data-member-check="'+id+'"]').click())`);
  await wait("document.querySelector('[data-member-bulk=\"projects\"]')&&!document.querySelector('[data-member-bulk=\"projects\"]').disabled",'批量按钮可用');
  await ev(`document.querySelector('[data-member-bulk="projects"]').click()`);
  await wait("!!document.querySelector('[data-bulk-project-config]')",'批量分配弹层');
  const initial=await ev(`(()=>{const s=document.querySelector('[data-bulk-project-config]');return {rows:s.querySelectorAll('.member-project-row').length,projects:s.querySelectorAll('[data-bulk-project-current] option').length,overflow:s.scrollWidth-s.clientWidth,values:Array.from(s.querySelectorAll('.member-project-row select')).map(x=>x.value)};})()`);
  assert(initial.rows===chosen.length&&initial.projects>2,'当前项目仅展示所选成员，项目以下拉切换（'+initial.projects+' 个）');
  assert(initial.overflow<=1,'桌面批量配置无横向溢出');
  await shot('bulk-1440');
  await ev(`(()=>{const s=document.querySelector('.member-project-row select');s.value='test';s.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-bulk-project-step="1"]').click();return true;})()`);
  await wait("document.querySelector('[data-bulk-project-heading]').textContent.includes('2 /')",'下一个项目');
  await ev(`document.querySelector('[data-bulk-project-step="-1"]').click()`);
  assert(await ev(`document.querySelector('.member-project-row select').value==='test'`),'往返切换项目保留草稿');
  await ev(`(()=>{const s=document.querySelector('[data-bulk-project-search]');s.value='绝对不存在';s.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  assert(await ev("document.querySelector('[data-bulk-project-rows]').textContent.includes('没有匹配的成员')"),'成员搜索空态');
  await ev(`(()=>{const s=document.querySelector('[data-bulk-project-search]');s.value='';s.dispatchEvent(new Event('input',{bubbles:true}));const all=document.querySelector('[data-bulk-project-all]');all.value='test';all.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-bulk-project-apply]').click();return true;})()`);
  assert(await ev(`Array.from(document.querySelectorAll('.member-project-row select')).every(s=>s.value==='test')`),'整列设置应用到当前项目全部成员');
  await ev(`document.querySelector('[data-bulk-project-config]').closest('form').requestSubmit()`);
  await wait("!document.querySelector('[data-bulk-project-config]')",'保存并关闭');
  assert(await ev(`import('./js/core/state.js').then(({rt})=>{const p=rt.projectAccessCache.projects[0].id;return ${JSON.stringify(chosen)}.every(id=>rt.projectAccessCache.grants.some(g=>g.userId===id&&g.projectId===p&&g.access==='test'));})`),'所选成员权限已保存到首个项目');
  await ev(`document.querySelector('[data-member-bulk="projects"]').click()`);await sleep(250);
  await ev(`(()=>{const values=${JSON.stringify(initial.values)};Array.from(document.querySelectorAll('.member-project-row select')).forEach((s,i)=>{s.value=values[i];s.dispatchEvent(new Event('change',{bubbles:true}));});document.querySelector('[data-bulk-project-config]').closest('form').requestSubmit();return true;})()`);
  await wait("!document.querySelector('[data-bulk-project-config]')",'还原权限');
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});await sleep(300);
  await ev(`document.querySelector('[data-member-bulk="projects"]').click()`);await sleep(400);
  const mobile=await ev(`(()=>{const s=document.querySelector('[data-bulk-project-config]'),sheet=s.closest('.sheet'),r=sheet.getBoundingClientRect();return {overflow:document.documentElement.scrollWidth-innerWidth,body:s.scrollWidth-s.clientWidth,width:Math.round(r.width),tools:getComputedStyle(s.querySelector('.member-project-tools')).flexDirection};})()`);
  assert(mobile.overflow<=1&&mobile.body<=1&&mobile.width<=390&&mobile.tools==='column','390 批量配置单列且无横向溢出（'+JSON.stringify(mobile)+'）');
  await shot('bulk-390');
  assert(!errors.length,'页面零运行异常'+(errors.length?'：'+errors.join(' | '):''));
  console.log(failed?'结果：'+failed+' 项失败':'结果：全部通过');
}catch(e){failed++;console.log('  ERROR '+(e.message||e));}
finally{proc.kill();process.exit(failed?1:0);}
