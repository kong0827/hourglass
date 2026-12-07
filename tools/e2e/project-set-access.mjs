/* 项目集级授权：按项目集分组的「分配项目」抽屉验收（本地隔离栈）。
   BASE 默认 8092 预览 → 8091 后端；也可用 E2E_BASE 覆盖。
   用干净成员（默认无任何授权行）跑完整闭环，结束后恢复默认，不残留数据。 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE=(process.env.E2E_BASE||'http://127.0.0.1:8092/hourglass').replace(/\/+$/,'');
const CDP=Number(process.env.E2E_CDP||9471);
const WS_ID=process.env.E2E_WS||'SXk01';
const MEMBER=process.env.E2E_MEMBER||'Xku06'; // 张亮：member/all，干净无授权
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const chrome=['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium'].find(p=>fs.existsSync(p));
const proc=spawn(chrome,['--headless=new','--remote-debugging-port='+CDP,'--user-data-dir='+fs.mkdtempSync(path.join(os.tmpdir(),'hg-psa-')),'--no-first-run','--window-size=1440,960'],{stdio:'ignore'});
let failed=0;const assert=(c,m)=>{console.log((c?'  PASS ':'  FAIL ')+m);if(!c)failed++;};
try{
  let ver;for(let i=0;i<60&&!ver;i++){try{ver=await(await fetch('http://127.0.0.1:'+CDP+'/json/version')).json();}catch(e){await sleep(200);}}
  const ws=new WebSocket(ver.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let id=0;const pending=new Map(),errors=[];
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const {resolve,reject}=pending.get(m.id);pending.delete(m.id);m.error?reject(new Error(m.error.message)):resolve(m.result);}
    else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text||'exception');};
  const send=(method,params={},sessionId)=>{const n=++id;ws.send(JSON.stringify({id:n,method,params,sessionId}));return new Promise((resolve,reject)=>pending.set(n,{resolve,reject}));};
  const target=await send('Target.createTarget',{url:'about:blank'});const {sessionId}=await send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
  for(const d of ['Page','Runtime','Network'])await send(d+'.enable',{},sessionId);
  await send('Network.setCacheDisabled',{cacheDisabled:true},sessionId);
  const call=(m,p={})=>send(m,p,sessionId);
  const ev=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const wait=async(expr,label)=>{for(let i=0;i<160;i++){try{if(await ev(expr))return;}catch(e){}await sleep(150);}throw new Error('超时：'+label);};
  const shot=async name=>{await ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,120))))');const r=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/hg-psa-'+name+'.png',Buffer.from(r.data,'base64'));console.log('  SHOT /tmp/hg-psa-'+name+'.png');};
  /* 等抽屉保存完成并且缓存满足条件 */
  const saved=async cacheExpr=>{await wait("(document.querySelector('[data-access-save-state]')||{}).getAttribute&&document.querySelector('[data-access-save-state]').getAttribute('data-kind')==='saved'",'保存态 saved');if(cacheExpr)await wait(cacheExpr,'缓存同步');};
  const inDrawer=fn=>`(()=>{const S=document.querySelector('.access-assign-layer.open .access-assign-sheet');if(!S)return null;${fn}})()`;

  await call('Page.navigate',{url:BASE+'/login.html'});await wait("!!document.getElementById('loginForm')",'登录页');
  await ev(`(()=>{const set=(id,v)=>{const el=document.getElementById(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};set('uName','admin');set('uPass','admin123');document.getElementById('btnLogin').click();return true;})()`);
  await wait("location.pathname.indexOf('/login')===-1&&document.body.dataset.view",'登录完成');
  await wait("import('./js/core/state.js').then(({rt})=>!!rt.currentUser&&!!rt.currentWs&&rt.reqsLoaded)",'应用初始化');
  await ev(`import('./js/core/api.js').then(({API})=>API.post('/api/workspaces/${WS_ID}/select',{}))`);
  await call('Page.navigate',{url:BASE+'/'});await wait(`import('./js/core/state.js').then(({rt})=>rt.currentWs&&rt.currentWs.id==='${WS_ID}'&&rt.reqsLoaded)`,'切换空间 '+WS_ID);
  await ev(`import('./js/core/router.js').then(m=>m.showView('settings')).then(()=>import('./js/views/settings.js')).then(m=>m.setSettingsTab('visibility'))`);
  await wait(`!!document.querySelector('#projectAccessWrap [data-access-assign="${MEMBER}"]')`,'权限摘要与目标成员');

  /* 摘要表仍是四列且无横向溢出 */
  const summary=await ev(`(()=>{const t=document.querySelector('.access-summary');return {cols:t?t.querySelectorAll('thead th').length:0,overflow:document.documentElement.scrollWidth-innerWidth};})()`);
  assert(summary.cols===4,'摘要表固定四列（实测 '+summary.cols+'）');
  assert(summary.overflow<=1,'1440 摘要页无横向溢出（'+summary.overflow+'px）');

  /* 打开分组抽屉 */
  await ev(`document.querySelector('#projectAccessWrap [data-access-assign="${MEMBER}"]').click()`);
  await wait("!!document.querySelector('.access-assign-layer.open')",'分配抽屉打开');
  await wait("!!document.querySelector('.access-assign-list .set-group')",'分组渲染');
  const groups=await ev(inDrawer(`
    const heads=[...S.querySelectorAll('.set-group .set-title b')].map(b=>b.textContent.trim());
    const named=S.querySelectorAll('.set-group:not(.neutral)').length;
    const neutral=S.querySelectorAll('.set-group.neutral').length;
    const rows=S.querySelectorAll('.project-row').length;
    const setSel=S.querySelectorAll('[data-access-set-grant]').length;
    return {heads,named,neutral,rows,setSel};`));
  assert(groups.setSel>=2,'至少两个项目集带默认下拉（实测 '+groups.setSel+'）');
  assert(groups.heads.some(h=>h.indexOf('流程引擎')>=0)&&groups.heads.some(h=>h.indexOf('其他项目')>=0),'按项目集分组显示（'+groups.heads.join(' / ')+'）');
  assert(groups.neutral>=1,'未分组项目单独成组');
  assert(groups.rows>=15,'项目行完整（实测 '+groups.rows+'）');
  await shot('drawer-1440');

  /* 初始：全部跟随默认，无覆盖徽标，摘要可参与=全部 */
  const init=await ev(inDrawer(`
    const sels=[...S.querySelectorAll('.project-row select')];
    const allInherit=sels.every(s=>s.options[s.selectedIndex].value==='__inherit');
    const firstLabel=sels[0]?sels[0].options[sels[0].selectedIndex].textContent:'';
    const tags=S.querySelectorAll('.override-tag').length;
    const sum=(S.querySelector('[data-access-summary]')||{}).textContent||'';
    return {count:sels.length,allInherit,firstLabel,tags,sum};`));
  assert(init.allInherit,'初始全部项目跟随继承');
  assert(/跟随默认：可参与/.test(init.firstLabel),'继承标签显示成员默认（'+init.firstLabel+'）');
  assert(init.tags===0,'初始无项目级覆盖徽标');
  assert(/可参与\s*29/.test(init.sum),'摘要可参与=全部项目（'+(init.sum.match(/可参与\s*\d+/)||[''])[0]+'）');

  /* 设置「流程引擎」项目集默认 = 只读 */
  await ev(inDrawer(`const g=[...S.querySelectorAll('.set-group')].find(x=>(x.querySelector('.set-title b')||{}).textContent==='流程引擎');const sel=g.querySelector('[data-access-set-grant]');sel.value='read';sel.dispatchEvent(new Event('change',{bubbles:true}));return true;`));
  await saved(`import('./js/core/state.js').then(({rt})=>((rt.projectAccessCache.setGrants||[]).some(g=>g.setId==='PSXkp02'&&g.userId==='${MEMBER}'&&g.access==='read')))`);
  const afterSet=await ev(inDrawer(`
    const g=[...S.querySelectorAll('.set-group')].find(x=>(x.querySelector('.set-title b')||{}).textContent==='流程引擎');
    const sels=[...g.querySelectorAll('.project-row select')];
    const allInherit=sels.every(s=>s.options[s.selectedIndex].value==='__inherit');
    const firstLabel=sels[0].options[sels[0].selectedIndex].textContent;
    const setSel=g.querySelector('[data-access-set-grant]');
    const sum=(S.querySelector('[data-access-summary]')||{}).textContent||'';
    return {n:sels.length,allInherit,firstLabel,setVal:setSel.value,tags:S.querySelectorAll('.override-tag').length,sum};`));
  assert(afterSet.setVal==='read','项目集默认已设为只读');
  assert(afterSet.allInherit,'集内项目全部跟随（无项目级覆盖）');
  assert(/跟随项目集：只读/.test(afterSet.firstLabel),'集内继承标签改为「跟随项目集：只读」（'+afterSet.firstLabel+'）');
  assert(afterSet.tags===0,'设集默认不产生覆盖徽标');
  assert(/只读\s*8/.test(afterSet.sum),'摘要只读=集内项目数（'+(afterSet.sum.match(/只读\s*\d+/)||[''])[0]+'）');

  /* 单独覆盖一个项目为可测试 */
  await ev(inDrawer(`
    const g=[...S.querySelectorAll('.set-group')].find(x=>(x.querySelector('.set-title b')||{}).textContent==='流程引擎');
    const sel=g.querySelector('.project-row select');sel.value='test';sel.dispatchEvent(new Event('change',{bubbles:true}));return true;`));
  await saved(`import('./js/core/state.js').then(({rt})=>(rt.projectAccessCache.grants||[]).some(g=>g.userId==='${MEMBER}'&&g.origin==='project'&&g.access==='test'))`);
  const afterOverride=await ev(inDrawer(`
    const g=[...S.querySelectorAll('.set-group')].find(x=>(x.querySelector('.set-title b')||{}).textContent==='流程引擎');
    const row=[...g.querySelectorAll('.project-row')].find(r=>r.querySelector('.override-tag'));
    const sum=(S.querySelector('[data-access-summary]')||{}).textContent||'';
    return {badge:!!row,sub:row?row.querySelector('small').textContent:'',note:!!g.querySelector('.set-note'),noteBtn:g.querySelector('[data-access-clear-set]')?g.querySelector('[data-access-clear-set]').textContent:'',sum};`));
  assert(afterOverride.badge,'单独设置产生「覆盖」徽标');
  assert(/项目级覆盖/.test(afterOverride.sub),'覆盖行说明优先于项目集（'+afterOverride.sub+'）');
  assert(afterOverride.note&&/全部改为跟随/.test(afterOverride.noteBtn),'集头出现「全部改为跟随」');
  assert(/项目级覆盖\s*1/.test(afterOverride.sum),'摘要项目级覆盖=1');

  /* 只看例外 */
  await ev(inDrawer(`const b=S.querySelector('[data-access-project-filter="except"]');b.click();return true;`));
  await sleep(200);
  const except=await ev(inDrawer(`return {rows:S.querySelectorAll('.project-row').length,tags:S.querySelectorAll('.override-tag').length};`));
  assert(except.rows===1&&except.tags===1,'只看例外仅显示 1 个覆盖项目（'+except.rows+'）');
  await shot('drawer-except');
  await ev(inDrawer(`S.querySelector('[data-access-project-filter="all"]').click();return true;`));
  await sleep(150);

  /* 全部改为跟随：清掉该集覆盖，保留集默认 */
  await ev(inDrawer(`
    const g=[...S.querySelectorAll('.set-group')].find(x=>(x.querySelector('.set-title b')||{}).textContent==='流程引擎');
    g.querySelector('[data-access-clear-set]').click();return true;`));
  await wait("!!document.querySelector('#dlgConfirm.open')",'确认框');
  await ev(`(()=>{document.querySelector('#dlgConfirmOk').click();return true;})()`);
  await saved(`import('./js/core/state.js').then(({rt})=>!(rt.projectAccessCache.grants||[]).some(g=>g.userId==='${MEMBER}'&&g.origin==='project'))`);
  const cleared=await ev(inDrawer(`
    const g=[...S.querySelectorAll('.set-group')].find(x=>(x.querySelector('.set-title b')||{}).textContent==='流程引擎');
    const sels=[...g.querySelectorAll('.project-row select')];
    return {tags:S.querySelectorAll('.override-tag').length,setVal:g.querySelector('[data-access-set-grant]').value,firstLabel:sels[0].options[sels[0].selectedIndex].textContent};`));
  assert(cleared.tags===0,'清除后无覆盖徽标');
  assert(cleared.setVal==='read'&&/跟随项目集：只读/.test(cleared.firstLabel),'清除覆盖但保留集默认只读');

  /* 恢复默认：清掉集默认与覆盖 */
  await ev(inDrawer(`S.querySelector('[data-access-reset]').click();return true;`));
  await wait("!!document.querySelector('#dlgConfirm.open')",'确认框-恢复默认');
  await ev(`(()=>{document.querySelector('#dlgConfirmOk').click();return true;})()`);
  await saved(`import('./js/core/state.js').then(({rt})=>!((rt.projectAccessCache.setGrants||[]).some(g=>g.userId==='${MEMBER}'))&&!((rt.projectAccessCache.grants||[]).some(g=>g.userId==='${MEMBER}'&&g.origin==='project')))`);
  const reset=await ev(inDrawer(`
    const sels=[...S.querySelectorAll('.project-row select')];
    const allInherit=sels.every(s=>s.options[s.selectedIndex].value==='__inherit');
    const setVals=[...S.querySelectorAll('[data-access-set-grant]')].map(s=>s.value);
    return {allInherit,setVals,firstLabel:sels[0].options[sels[0].selectedIndex].textContent,tags:S.querySelectorAll('.override-tag').length};`));
  assert(reset.allInherit&&reset.tags===0,'恢复默认后全部跟随、无覆盖');
  assert(reset.setVals.every(v=>v==='__unset'),'恢复默认清空项目集默认（'+reset.setVals.join(',')+'）');
  assert(/跟随默认：可参与/.test(reset.firstLabel),'恢复默认回到成员默认口径');

  /* 搜索空态 */
  await ev(inDrawer(`const q=S.querySelector('[data-access-project-search]');q.value='绝对不存在的项目名';q.dispatchEvent(new Event('input',{bubbles:true}));return true;`));
  await sleep(200);
  assert(await ev(inDrawer(`return S.querySelector('.access-assign-list').textContent.includes('没有匹配的项目');`)),'搜索无结果空态');
  await ev(inDrawer(`const q=S.querySelector('[data-access-project-search]');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}));return true;`));
  await sleep(150);

  /* 关闭抽屉 */
  await ev(`(()=>{document.querySelector('.access-assign-layer [data-access-close]').click();return true;})()`);await sleep(300);
  assert(await ev("document.querySelectorAll('.access-assign-layer.open').length===0"),'关闭后无抽屉残留');

  /* 390 宽度抽屉铺满且无横向溢出 */
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});await sleep(300);
  await ev(`document.querySelector('#projectAccessWrap [data-access-assign="${MEMBER}"]').click()`);
  await wait("!!document.querySelector('.access-assign-layer.open')",'390 抽屉');
  await sleep(450);
  const mob=await ev(`(()=>{const s=document.querySelector('.access-assign-layer.open .access-assign-sheet'),r=s.getBoundingClientRect();return {width:Math.round(r.width),left:Math.round(r.left),overflow:s.scrollWidth-s.clientWidth,doc:document.documentElement.scrollWidth-innerWidth};})()`);
  assert(mob.width>=360&&mob.width<=390&&mob.left>=0,'390 抽屉铺满（宽 '+mob.width+'，左 '+mob.left+'）');
  assert(mob.overflow<=1&&mob.doc<=1,'390 无横向溢出（内 '+mob.overflow+' / 页 '+mob.doc+'）');
  await shot('drawer-390');
  await ev(`(()=>{document.querySelector('.access-assign-layer [data-access-close]').click();return true;})()`);await sleep(200);

  assert(!errors.length,'页面零运行异常'+(errors.length?'：'+errors.join(' | '):''));
  console.log(failed?'结果：'+failed+' 项失败':'结果：全部通过');
}catch(e){failed++;console.log('  ERROR '+(e.message||e));}
finally{proc.kill();process.exit(failed?1:0);}
