/* 项目可见范围：摘要表 + 项目集分组的分配抽屉，纯逻辑测试（无浏览器依赖）。
   覆盖：继承链（项目级覆盖 > 项目集默认 > 成员默认）、摘要计数、抽屉保存请求体。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'frontend/js/views/settings.js'), 'utf8');

function element(){
  const listeners = {}, nodes = {};
  return {
    innerHTML:'', textContent:'', value:'', disabled:false, dataset:{}, attributes:{},
    classList:{add(){},remove(){},contains(){return false;}},
    setAttribute(k,v){this.attributes[k]=v;}, focus(){this.focused=true;},
    addEventListener(t,fn){listeners[t]=fn;}, fire(t,event){return listeners[t](event);},
    querySelector(sel){return nodes[sel] || (nodes[sel]=element());},
    querySelectorAll(){return [];}, matches(){return false;}, closest(){return null;},
    contains(){return false;}, remove(){}
  };
}
function cache(wsId){
  return {
    wsId,
    members:[
      {userId:'U0',displayName:'空间主',username:'owner',role:'owner'},
      {userId:'UV',displayName:'查看者',username:'viewer',role:'viewer'},
      {userId:'U1',displayName:'默认成员',username:'one',role:'member'},
      {userId:'U2',displayName:'分配成员',username:'two',role:'member',projectAccessMode:'assigned'},
      {userId:'U3',displayName:'集默认成员',username:'three',role:'member'}
    ],
    sets:[{id:'S1',name:'集一',color:'#8a8578'}],
    projects:[
      {id:'P1',name:'项目一',code:'HG-1',setId:'S1'},
      {id:'P2',name:'项目二',code:'HG-2',setId:'S1'},
      {id:'P3',name:'项目三',code:'HG-3'},
      {id:'P4',name:'项目四',code:'HG-4'}
    ],
    /* project_member 行：origin 决定是否算「项目级覆盖」 */
    grants:[
      {userId:'U2',projectId:'P1',access:'read',origin:'set'},
      {userId:'U2',projectId:'P2',access:'write',origin:'project'},
      {userId:'U2',projectId:'P4',access:'none',origin:'seed'},
      {userId:'U3',projectId:'P3',access:'read',origin:'project'}
    ],
    setGrants:[
      {userId:'U2',setId:'S1',access:'read'},
      {userId:'U3',setId:'S1',access:'test'}
    ]
  };
}
function setup(){
  const elements = Object.fromEntries(['set-access','projectAccessWrap','accessSearch','accessAllCount','accessExceptCount','accessFootStats','accessSummary'].map(id=>[id,element()]));
  elements['accessSearch'].value = '';
  const requests = [], notices = [], layers = [];
  const document = { body:{appendChild(layer){layers.push(layer);}}, createElement:()=>element(), querySelectorAll:()=>[] };
  const API = {
    put(url,body){requests.push({method:'PUT',url,body});return Promise.resolve({});},
    get(url){const wsId=decodeURIComponent(url.split('/')[3]);return Promise.resolve(cache(wsId));}
  };
  const UI = { emptyState:opts=>'<empty>'+(opts.title||'')+'</empty>', openModal(){}, closeModal(layer){if(layer.__uiOnClose)layer.__uiOnClose();},
    showConfirm(){return Promise.resolve(true);} };
  const rt = { currentWs:{id:'W1'}, projectAccessCache:cache('W1') };
  const context = vm.createContext({document,API,UI,rt,$:id=>elements[id],
    esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),
    toast:(msg,kind)=>notices.push({msg,kind}),loadWsMemberList(){},
    roleLabel:r=>({owner:'空间主',admin:'管理员',member:'成员',viewer:'查看者'}[r]||r),
    encodeURIComponent,Promise,Date});
  const helpers = source.slice(source.indexOf('function accessRaw('), source.indexOf('var MEMBER_CHEV'));
  const rawMap = source.slice(source.indexOf('function memberGrantRawMap('), source.indexOf('function memberAccessPopEl('));
  const access = source.slice(source.indexOf('var ACCESS_OPTIONS'), source.indexOf('/* ---------- 档位能力矩阵'));
  vm.runInContext(helpers + '\n' + rawMap + '\n' + access, context);
  return {context,elements,requests,notices,layers,UI,API,rt};
}
(async()=>{
  const h = setup(), c = h.context;

  /* 继承链：仅 origin=project 的行算覆盖 */
  assert.deepEqual(JSON.parse(JSON.stringify(c.accessOverrideMap('U2'))),{P2:'write'},'只把 project 来源计为覆盖');
  assert.deepEqual(JSON.parse(JSON.stringify(c.accessSetGrantMap('U2'))),{S1:'read'},'项目集默认单独成表');
  const infoU2 = c.memberExceptionInfo({userId:'U2',role:'member',projectAccessMode:'assigned'});
  assert.deepEqual({w:infoU2.write,t:infoU2.test,r:infoU2.read,n:infoU2.none,e:infoU2.exceptions},{w:1,t:0,r:1,n:2,e:1},'U2 有效权限：覆盖/集默认/成员默认逐级回落');
  const infoU3 = c.memberExceptionInfo({userId:'U3',role:'member'});
  assert.deepEqual({w:infoU3.write,t:infoU3.test,r:infoU3.read,n:infoU3.none,e:infoU3.exceptions},{w:1,t:2,r:1,n:0,e:1},'U3 集默认=可测试，项目级覆盖优先');
  assert.deepEqual(JSON.parse(JSON.stringify(c.memberGrantRawMap('U2'))),{P2:'write'},'批量保存只回传项目级覆盖，不冻结继承值');

  /* 摘要表 */
  c.renderProjectAccess();
  const html = h.elements.projectAccessWrap.innerHTML;
  assert.match(html,/<th>成员<\/th><th>空间角色<\/th><th>项目权限摘要<\/th>/);
  assert.doesNotMatch(html,/<th[^>]*>项目一/,'项目不再生成列');
  assert.match(html,/可参与 4/,'U1 全项目可参与');
  assert.match(html,/不可见 2/,'U2 两个项目不可见');
  assert.match(html,/1 处项目级覆盖/,'U2 一处项目级覆盖');
  assert.match(html,/可测试 2/,'U3 两处可测试');
  assert.equal(h.elements.accessExceptCount.textContent,2,'例外成员=有项目级覆盖的成员');
  assert.equal((html.match(/data-access-assign=/g)||[]).length,3,'仅普通成员可分配（3 人）');
  c.setAccessFilter('except');c.renderProjectAccess();
  assert.doesNotMatch(h.elements.projectAccessWrap.innerHTML,/data-access-mid="U0"/,'只看例外排除空间角色');
  c.accessQuery='two';c.renderProjectAccess();
  assert.doesNotMatch(h.elements.projectAccessWrap.innerHTML,/默认成员/,'名称与例外条件同时生效');
  c.accessFilter='all';c.accessQuery='';c.renderProjectAccess();

  /* 打开抽屉并验证分组渲染不抛错 */
  c.openProjectAccessDrawer('U2');
  const state = c.accessDrawerState;
  assert.equal(state.userId,'U2');
  assert.match(h.layers.at(-1).querySelector('.access-assign-list').innerHTML,/集一/,'抽屉按项目集分组渲染');

  /* 保存项目集默认 */
  await c.saveSetAccess(state,'S1','test');
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.at(-1))),{method:'PUT',
    url:'/api/workspaces/W1/members/U2/set-access',body:{setId:'S1',access:'test'}},'保存项目集默认');

  /* 保存项目级覆盖 vs 继承 */
  await c.saveProjectAccessInDrawer(state,'P2','test');
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.at(-1).body)),{userId:'U2',projectId:'P2',access:'test'},'偏离继承值=项目级覆盖');
  var cnt=h.requests.length;
  await c.saveProjectAccessInDrawer(state,'P1','__inherit');
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.at(-1).body)),{userId:'U2',projectId:'P1',access:''},'选择「跟随」清空覆盖');
  assert.equal(h.requests.length,cnt+1);

  /* 清除某集覆盖 */
  await c.applyClearSetOverrides(state,['P2']);
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.at(-1))),{method:'PUT',
    url:'/api/workspaces/W1/members/batch-project-access',body:{userIds:['U2'],grants:[{projectId:'P2',access:''}]}},'批量清除项目级覆盖');

  /* 恢复默认：先清集默认，再清项目级覆盖 */
  var base=h.requests.length;
  await c.resetAllAccess(state);
  const tail=h.requests.slice(base);
  assert.deepEqual(JSON.parse(JSON.stringify(tail)),[
    {method:'PUT',url:'/api/workspaces/W1/members/U2/set-access',body:{setId:'S1',access:''}},
    {method:'PUT',url:'/api/workspaces/W1/members/batch-project-access',body:{userIds:['U2'],grants:[{projectId:'P2',access:''}]}}
  ],'恢复默认按「集默认→覆盖」顺序清空');

  /* 关闭抽屉清理状态 */
  state.layer.fire('click',{target:{closest:sel=>sel==='[data-access-close]'?{}:null}});
  assert.equal(c.accessDrawerState,null);

  /* 样式：分组抽屉关键选择器 */
  const css=fs.readFileSync(path.join(root,'frontend/css/views-projects-settings.css'),'utf8');
  assert.match(css,/\.access-drawer-summary\{/,'摘要卡样式');
  assert.match(css,/\.set-group\{/,'项目集分组样式');
  assert.match(css,/\.override-tag\{/,'覆盖徽标样式');
  assert.match(css,/@media \(max-width:639px\)[\s\S]*\.access-assign-row\{/,'390 断点样式');
  assert.match(css,/\.access-summary\{min-width:0;table-layout:fixed;/,'摘要表固定布局');
  console.log('项目权限摘要与项目集抽屉：全部通过');
})().catch(e=>{console.error(e);process.exitCode=1;});
