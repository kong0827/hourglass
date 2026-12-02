/* 圈选用例：服务端分页、筛选与跨页选择测试。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'frontend/js/views/testcases.js'), 'utf8');
const flush = async () => { for(let i=0;i<24;i++) await Promise.resolve(); };
function element(){
  return {innerHTML:'',textContent:'',value:'',disabled:false,selectedIndex:0};
}
function setup(){
  const ids=['set-access'];
  const elements=Object.fromEntries(ids.map(id=>[id,element()]));
  for(const id of ['planPickList','planPickCount','planPickPageInfo','planPickSub','planPickSearch','planPickDemand',
    'btnPlanPickPrev','btnPlanPickNext','btnPlanPickAll','btnPlanPickDemandAll','btnDoPlanPick','dlgPlanPick']) elements[id]=element();
  const cases=Array.from({length:45},(_,i)=>({id:'C'+i,title:'用例 '+i,demandId:i%2?'D1':'D2',demandTitle:i%2?'需求一':'需求二',module:'模块',priority:'P1',latestStatus:null}));
  const requests=[],posts=[],notices=[];
  const API={
    get(url,query){requests.push({url,query});if(url.endsWith('/groups'))return Promise.resolve([
      {key:'D1',label:'需求一',total:22},{key:'D2',label:'需求二',total:22}]);const start=query.offset||0;return Promise.resolve({items:cases.slice(start+1,start+1+(query.limit||20)),total:44,offset:start,limit:query.limit,hasMore:start+20<44});},
    post(url,body){posts.push({url,body});return Promise.resolve(body.caseIds.length);}
  };
  const context=vm.createContext({API,$:id=>elements[id],planDetail:{plan:{id:'PLAN1',name:'回归计划',reqId:'R1'},cases:[{caseId:'C0'}]},
    UI:{skeletonRows:n=>'<skeleton>'+n+'</skeleton>',errorState:msg=>'<error>'+msg+'</error>',openModal(){},closeModal(){}},
    esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),statusBadgeHTML:()=>'<tag/>',
    setCaseBusy(){},toast:(msg,kind)=>notices.push({msg,kind}),openPlanDetail(){},clearTimeout,setTimeout,Promise});
  const vars=source.slice(source.indexOf('var PLAN_PICK_PAGE_SIZE ='),source.indexOf('var planGroupErrors ='));
  const funcs=source.slice(source.indexOf('/* 圈选用例弹窗：'),source.indexOf('/* ---------- 按版本带入用例'));
  vm.runInContext(vars+'\n'+funcs,context);
  return {context,elements,cases,requests,posts,notices,API};
}
(async()=>{
  let h=setup(),c=h.context;
  c.openPlanPick();await flush();
  assert.equal(h.requests.length,2,'首屏只发一次分页查询和一次分组计数');
  const pageReq=h.requests.find(r=>r.url==='/api/test-cases');
  assert.deepEqual(JSON.parse(JSON.stringify(pageReq.query)),{reqId:'R1',excludePlanId:'PLAN1',demandId:null,q:null,offset:0,limit:20,sort:'created',sortDir:'desc'});
  assert.equal((h.elements.planPickList.innerHTML.match(/data-pick-case=/g)||[]).length,20,'只渲染当前页 20 条');
  assert.match(h.elements.planPickPageInfo.textContent,/第 1 \/ 3 页 · 当前筛选 44 条/);
  assert.match(h.elements.planPickDemand.innerHTML,/全部需求（44）/);
  assert.match(h.elements.planPickDemand.innerHTML,/需求一（22）/);
  assert.equal(h.elements.btnDoPlanPick.disabled,true);

  c.planPickSel.C1=true;c.planPickPage=1;c.loadPlanPickPage();await flush();
  assert.equal(h.requests.at(-1).query.offset,20);
  assert.equal((h.elements.planPickList.innerHTML.match(/data-pick-case=/g)||[]).length,20);
  assert.equal(c.planPickSel.C1,true,'翻页保留选择');
  assert.match(h.elements.planPickCount.textContent,/已选 1 条/);
  c.planPickSel.C21=true;

  c.planPickDemand='D1';c.planPickPage=0;c.loadPlanPickPage();await flush();
  assert.equal(h.requests.at(-1).query.demandId,'D1');
  assert.equal(c.planPickSel.C1,true,'需求筛选保留选择');
  c.planPickQuery='登录';c.planPickPage=0;c.loadPlanPickPage();await flush();
  assert.equal(h.requests.at(-1).query.q,'登录');
  assert.equal(c.planPickSel.C21,true,'搜索保留选择');

  c.doPlanPick();await flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.posts.at(-1))),{url:'/api/test-plans/PLAN1/cases',body:{caseIds:['C1','C21']}});

  h=setup();c=h.context;
  const pending=[];h.API.get=(url,query)=>{h.requests.push({url,query});return new Promise(resolve=>pending.push({url,resolve}));};
  c.openPlanPick();
  const first=pending.find(p=>p.url==='/api/test-cases');c.planPickPage=1;c.loadPlanPickPage();
  const second=pending.filter(p=>p.url==='/api/test-cases')[1];
  second.resolve({items:[{id:'NEW',title:'新页'}],total:40});await flush();
  first.resolve({items:[{id:'OLD',title:'旧页'}],total:40});await flush();
  assert.match(h.elements.planPickList.innerHTML,/新页/);
  assert.doesNotMatch(h.elements.planPickList.innerHTML,/旧页/,'旧请求不覆盖新页');

  const css=fs.readFileSync(path.join(root,'frontend/css/views-testcases.css'),'utf8');
  assert.match(css,/\.plan-pick-tools\{display:flex;/);
  assert.match(css,/@media \(max-width:760px\)[\s\S]*\.plan-pick-search\{flex-basis:100%;\}/);
  console.log('圈选用例分页与筛选：全部通过');
})().catch(e=>{console.error(e);process.exitCode=1;});
