/* 成员项目权限浮层：草稿、一次保存、取消与跨空间响应隔离。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'frontend/js/views/settings.js'), 'utf8');
const flush = async () => { for(let i=0;i<24;i++) await Promise.resolve(); };

function element(){
  const listeners = {}, nodes = {}, selects = [];
  const el = {
    innerHTML:'', textContent:'', value:'', disabled:false, hidden:true,
    dataset:{}, style:{}, offsetHeight:320, attributes:{},
    classList:{add(){},remove(){},contains(){return false;}},
    setAttribute(k,v){this.attributes[k]=v;},
    addEventListener(t,fn){listeners[t]=fn;},
    fire(t,event){return listeners[t](event);},
    querySelector(sel){return nodes[sel] || (nodes[sel]=element());},
    querySelectorAll(sel){return sel === '[data-pop-project]' ? selects : [];},
    contains(){return false;},
    getBoundingClientRect(){return {left:100,right:220,top:100,bottom:130};},
    focus(){}, remove(){}
  };
  el.selects = selects;
  el.nodes = nodes;
  return el;
}
function targetFor(selector, dataset, value){
  return {value,closest(sel){return sel === selector ? {dataset:dataset || {},value} : null;}};
}
function projectData(wsId){
  return {
    wsId,
    projects:[{id:'P1',name:'项目一'},{id:'P2',name:'项目二'},{id:'P3',name:'项目三'}],
    grants:[
      {userId:'U2',projectId:'P2',access:'write',origin:'project'},
      {userId:'U2',projectId:'P3',access:'test',origin:'project'},
      {userId:'U3',projectId:'P1',access:'read',origin:'project'}
    ]
  };
}
function setup(){
  const pop = element(), anchor = element();
  const elements = {memberAccessPop:pop};
  const requests = [], gets = [], notices = [], confirms = [];
  const documentListeners = {}, windowListeners = {};
  const document = {
    body:{appendChild(){}},
    documentElement:{clientWidth:1440,clientHeight:900,scrollWidth:1440},
    createElement:()=>element(),
    querySelectorAll:()=>[],
    addEventListener(t,fn){documentListeners[t]=fn;}
  };
  const window = {
    innerWidth:1440, innerHeight:900,
    addEventListener(t,fn){windowListeners[t]=fn;}
  };
  const API = {
    put(url,body){requests.push({method:'PUT',url,body});return Promise.resolve({});},
    get(url){
      gets.push(url);
      const wsId = decodeURIComponent(url.split('/')[3]);
      return Promise.resolve(projectData(wsId));
    }
  };
  const UI = {
    showConfirm(opts){return new Promise(resolve=>confirms.push({opts,resolve}));}
  };
  const rt = {
    currentWs:{id:'W1',type:'shared',myRole:'admin'},
    wsMembersCache:[
      {userId:'U2',displayName:'分配成员',username:'two',role:'member',projectAccessMode:'assigned'},
      {userId:'U3',displayName:'另一成员',username:'three',role:'member',projectAccessMode:'assigned'}
    ],
    projectAccessCache:projectData('W1')
  };
  const context = vm.createContext({
    document,window,API,UI,rt,$:id=>elements[id],settingsTab:'members',
    wsMemberList:{ querySelector(){ return null; }, innerHTML:'' },
    esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),
    icon:()=>'',toast:(msg,kind)=>notices.push({msg,kind}),
    renderMemberRows(){},renderProjectAccess(){},encodeURIComponent,Promise,Date
  });
  const state = source.slice(source.indexOf('var memberAccessPop ='), source.indexOf('var memberBulkSession'));
  const members = source.slice(source.indexOf('function memberById('), source.indexOf('function canBulkMembers('));
  const exception = source.slice(source.indexOf('function memberExceptionInfo('), source.indexOf('var MEMBER_CHEV'));
  const access = source.slice(source.indexOf('var ACCESS_OPTIONS'), source.indexOf('function loadProjectAccess('));
  const helpers = source.slice(source.indexOf('function accessRaw('), source.indexOf('var MEMBER_CHEV'));
  const popover = source.slice(source.indexOf('/* ---------- 项目权限浮层：草稿一次保存 ---------- */'), source.indexOf('/* ---------- 批量设置'));
  vm.runInContext([state,members,exception,access,helpers,popover].join('\n'), context);
  return {context,elements,pop,anchor,requests,gets,notices,confirms,documentListeners,windowListeners,API,UI,rt};
}
function change(h, projectId, value){
  h.context.onMemberAccessPopChange({target:targetFor('[data-pop-project]',{popProject:projectId},value)});
}
(async()=>{
  let h = setup(), c = h.context;
  c.openMemberAccessPop(h.anchor,'U2');
  assert.equal(c.memberAccessPop.userId,'U2');
  assert.deepEqual(JSON.parse(JSON.stringify(c.memberAccessPop.draft)),{P1:'default',P2:'write',P3:'test'});
  assert.equal(h.pop.hidden,false);
  assert.equal(h.pop.nodes['[data-pop-save]'].disabled,true,'初始无改动不可保存');

  change(h,'P1','read');
  assert.equal(h.requests.length,0,'改下拉不发请求');
  assert.equal(c.memberAccessPop.draft.P1,'read');
  assert.equal(h.pop.nodes['[data-pop-save]'].disabled,false);

  c.saveMemberAccessPop();
  assert.equal(h.requests.length,1,'只发一次保存请求');
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0])),{
    method:'PUT',url:'/api/workspaces/W1/members/U2/project-access',
    body:{grants:[{projectId:'P1',access:'read'},{projectId:'P2',access:'write'},{projectId:'P3',access:'test'}]}
  });
  assert.equal(h.pop.nodes['[data-pop-save]'].disabled,true,'保存中禁用重复提交');
  await flush();
  assert.equal(h.gets.length,1,'保存后刷新权限缓存');
  assert.equal(c.memberAccessPop.userId,'','成功后关闭');
  assert.match(h.notices.at(-1).msg,/已一次保存 3 个项目/);

  c.openMemberAccessPop(h.anchor,'U2');
  change(h,'P1','write');
  change(h,'P3','default');
  h.API.put=(url,body)=>{h.requests.push({method:'PUT',url,body});return Promise.reject(new Error('服务器拒绝'));};
  c.saveMemberAccessPop();
  await flush();
  assert.equal(h.requests.at(-1).body.grants[2].access,'','default 映射为空字符串');
  assert.equal(c.memberAccessPop.userId,'U2','失败不关闭');
  assert.equal(c.memberAccessPop.draft.P1,'write');
  assert.equal(c.memberAccessPop.draft.P3,'default','失败保留草稿');
  assert.equal(c.memberAccessPop.busy,false);
  assert.equal(c.memberAccessPop.error,'服务器拒绝');
  assert.equal(h.pop.nodes['[data-pop-save]'].disabled,false,'失败后可重试');

  c.onMemberAccessPopClick({target:targetFor('[data-pop-cancel]')});
  assert.equal(h.confirms.length,1,'取消先确认');
  h.confirms.shift().resolve(false);
  await flush();
  assert.equal(c.memberAccessPop.userId,'U2','继续编辑不关闭');
  assert.equal(h.requests.length,2,'取消不发保存请求');

  const beforeReset = h.requests.length;
  c.onMemberAccessPopClick({target:targetFor('[data-pop-reset]')});
  assert.deepEqual(JSON.parse(JSON.stringify(c.memberAccessPop.draft)),{P1:'default',P2:'default',P3:'default'});
  assert.equal(c.memberAccessPop.original.P2,'write','恢复默认不修改原始值');
  assert.equal(h.requests.length,beforeReset,'恢复默认只改草稿');

  h.documentListeners.mousedown({target:{}});
  assert.equal(h.confirms.length,1,'点击外部触发未保存确认');
  h.confirms.shift().resolve(true);
  await flush();
  assert.equal(c.memberAccessPop.userId,'');
  assert.equal(h.pop.hidden,true);

  c.openMemberAccessPop(h.anchor,'U2');
  change(h,'P1','read');
  h.windowListeners['ds:settings-tab']({detail:'visibility'});
  assert.equal(h.confirms.length,1,'切页签触发未保存确认');
  h.confirms.shift().resolve(false);
  await flush();
  assert.equal(c.memberAccessPop.userId,'U2');

  const pending=[];
  h.API.put=(url,body)=>{h.requests.push({method:'PUT',url,body});return new Promise(resolve=>pending.push(resolve));};
  c.saveMemberAccessPop();
  c.closeMemberAccessPop();
  h.rt.currentWs={id:'W2',type:'shared',myRole:'admin'};
  h.rt.projectAccessCache=projectData('W2');
  c.openMemberAccessPop(h.anchor,'U3');
  const current = c.memberAccessPop;
  assert.equal(current.userId,'U3');
  pending.shift()({});
  await flush();
  assert.equal(c.memberAccessPop,current,'旧空间保存响应不关闭新空间浮层');
  assert.equal(h.rt.projectAccessCache.wsId,'W2','旧空间响应不污染新空间缓存');
  assert.equal(h.rt.projectAccessCache.grants.find(g=>g.userId==='U2'&&g.projectId==='P1'),undefined);

  console.log('成员项目权限一次保存：全部通过');
})().catch(e=>{console.error(e);process.exitCode=1;});
