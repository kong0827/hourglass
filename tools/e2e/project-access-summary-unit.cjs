/* 项目可见范围摘要表与分配抽屉：纯逻辑测试，无额外依赖。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'frontend/js/views/settings.js'), 'utf8');
const flush = async () => { for(let i=0;i<16;i++) await Promise.resolve(); };
function element(){
  const listeners = {}, nodes = {}, classes = new Set();
  return { innerHTML:'', textContent:'', value:'', disabled:false, dataset:{}, attributes:{},
    classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)},
    setAttribute(k,v){this.attributes[k]=v;}, focus(){this.focused=true;},
    addEventListener(t,fn){listeners[t]=fn;}, fire(t,event){return listeners[t](event);},
    querySelector(sel){return nodes[sel] || (nodes[sel]=element());},
    querySelectorAll(sel){
      if(sel === '[data-access-project-filter]') return [this.querySelector('[data-access-project-filter="all"]'),this.querySelector('[data-access-project-filter="except"]')];
      return [];
    }, matches(){return false;}, closest(){return null;}
  };
}
function setup(){
  const elements = Object.fromEntries(['set-access','projectAccessWrap','accessSearch','accessAllCount','accessExceptCount','accessFootStats','accessSummary'].map(id=>[id,element()]));
  elements['accessSearch'].value = '';
  const requests = [], notices = [], layers = [];
  const document = { body:{appendChild(layer){layers.push(layer);}}, createElement:()=>element(), querySelectorAll:()=>[] };
  const API = {
    put(url,body){requests.push({method:'PUT',url,body});return Promise.resolve({});}
  };
  const UI = { emptyState:opts=>'<empty>'+(opts.title||'')+'</empty>', openModal(){}, closeModal(layer){if(layer.__uiOnClose)layer.__uiOnClose();} };
  const rt = { currentWs:{id:'W1'}, projectAccessCache:{
    wsId:'W1',
    members:[
      {userId:'U0',displayName:'空间主',username:'owner',role:'owner'},
      {userId:'UV',displayName:'查看者',username:'viewer',role:'viewer'},
      {userId:'U1',displayName:'默认成员',username:'one',role:'member'},
      {userId:'U2',displayName:'分配成员',username:'two',role:'member',projectAccessMode:'assigned'}
    ],
    projects:[{id:'P1',name:'项目一',code:'HG-1'},{id:'P2',name:'项目二',code:'HG-2'},{id:'P3',name:'项目三'},{id:'P4',name:'项目四'}],
    grants:[{userId:'U1',projectId:'P1',access:'read'},{userId:'U2',projectId:'P2',access:'write'},{userId:'U2',projectId:'P3',access:'test'}]
  }};
  const context = vm.createContext({document,API,UI,rt,$:id=>elements[id],
    esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),
    toast:(msg,kind)=>notices.push({msg,kind}),loadWsMemberList(){},roleLabel:r=>({owner:'空间主',admin:'管理员',member:'成员',viewer:'查看者'}[r]||r),
    encodeURIComponent,Promise,Date});
  const exception = source.slice(source.indexOf('function memberExceptionInfo('), source.indexOf('var MEMBER_CHEV'));
  const access = source.slice(source.indexOf('var ACCESS_OPTIONS'), source.indexOf('/* ---------- 档位能力矩阵'));
  vm.runInContext(exception + '\n' + access, context);
  return {context,elements,requests,notices,layers,UI,API,rt};
}
(async()=>{
  let h = setup(), c = h.context;
  c.renderProjectAccess();
  assert.match(h.elements.projectAccessWrap.innerHTML,/<th>成员<\/th><th>空间角色<\/th><th>项目权限摘要<\/th>/);
  assert.doesNotMatch(h.elements.projectAccessWrap.innerHTML,/<th[^>]*>项目一/,'项目不再生成列');
  assert.match(h.elements.projectAccessWrap.innerHTML,/可参与 3/);
  assert.match(h.elements.projectAccessWrap.innerHTML,/不可见 2/);
  assert.equal(h.elements.accessExceptCount.textContent,2);
  assert.equal((h.elements.projectAccessWrap.innerHTML.match(/data-access-assign=/g)||[]).length,2,'仅成员可分配');
  c.setAccessFilter('except');c.renderProjectAccess();
  assert.doesNotMatch(h.elements.projectAccessWrap.innerHTML,/data-access-mid="U0"/,'只看例外排除空间角色');
  c.accessQuery='two';c.renderProjectAccess();
  assert.doesNotMatch(h.elements.projectAccessWrap.innerHTML,/默认成员/,'名称与例外条件同时生效');
  c.accessFilter='all';c.accessQuery='';c.renderProjectAccess();

  h.elements['set-access'].fire('click',{target:{closest:sel=>sel==='[data-access-assign]'?{dataset:{accessAssign:'U1'}}:null}});
  let layer = h.layers.at(-1), state = c.accessDrawerState;
  assert.equal(state.userId,'U1');assert.match(layer.innerHTML,/data-access-reset/);
  assert.match(layer.querySelector('.access-assign-list').innerHTML,/项目一/);
  assert.match(layer.querySelector('[data-access-project-filter="except"]').attributes['aria-pressed'],/false/);
  layer.fire('click',{target:{closest:sel=>sel==='[data-access-project-filter]'?{dataset:{accessProjectFilter:'except'}}:null}});
  assert.match(layer.querySelector('.access-assign-list').innerHTML,/项目一/);
  assert.doesNotMatch(layer.querySelector('.access-assign-list').innerHTML,/项目二/);
  state.query='HG-2';c.renderProjectAccessDrawer();
  assert.match(layer.querySelector('.access-assign-list').innerHTML,/没有符合条件的项目/);
  state.query='';state.filter='all';c.renderProjectAccessDrawer();

  const d = c.saveProjectAccessCell(state,'P2','read');
  assert.equal(state.busy,true);assert.match(layer.querySelector('[data-access-save-state]').textContent,/正在保存/);
  await d;await flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.at(-1))),{method:'PUT',url:'/api/workspaces/W1/project-access',body:{userId:'U1',projectId:'P2',access:'read'}});
  assert.match(h.elements.projectAccessWrap.innerHTML,/只读 2/);
  assert.equal(state.busy,false);assert.match(layer.querySelector('[data-access-save-state]').textContent,/所有改动已保存/);

  h.API.put=()=>Promise.reject(new Error('服务器拒绝'));
  await c.saveProjectAccessCell(state,'P2','none');
  assert.match(layer.querySelector('[data-access-save-state]').textContent,/服务器拒绝/);
  assert.match(layer.querySelector('.access-assign-list').innerHTML,/"P2"[\s\S]*selected/,'失败后下拉恢复服务端值');
  assert.equal(h.rt.projectAccessCache.grants.find(g=>g.userId==='U1'&&g.projectId==='P2').access,'read');
  assert.equal(state.busy,false);

  c.openProjectAccessDrawer('U2');layer=h.layers.at(-1);state=c.accessDrawerState;
  h.API.put=(url,body)=>{h.requests.push({method:'PUT',url,body});return Promise.resolve({});};
  await c.resetProjectAccessDefaults();
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.at(-1))),{method:'PUT',url:'/api/workspaces/W1/members/batch-project-access',
    body:{userIds:['U2'],grants:[{projectId:'P2',access:'none'},{projectId:'P3',access:'none'}]}});
  assert.equal(h.elements.accessExceptCount.textContent,1);
  const count=h.requests.length;await c.resetProjectAccessDefaults();assert.equal(h.requests.length,count,'默认态不重复写接口');

  const pending=[];h.API.put=(url,body)=>{h.requests.push({url,body});return new Promise(resolve=>pending.push(resolve));};
  const save=c.saveProjectAccessCell(state,'P1','write');
  h.rt.currentWs.id='W2';pending.shift()({});await save;
  assert.equal(h.rt.projectAccessCache.grants.find(g=>g.userId==='U2'&&g.projectId==='P1'),undefined,'旧空间响应不污染缓存');
  h.rt.currentWs.id='W1';
  layer.fire('click',{target:{closest:sel=>sel==='[data-access-close]'?{}:null}});
  assert.equal(c.accessDrawerState,null);assert.equal(state.closed,true);

  const css=fs.readFileSync(path.join(root,'frontend/css/views-projects-settings.css'),'utf8');
  assert.match(css,/\.access-summary\{min-width:0;table-layout:fixed;/);
  assert.match(css,/@media \(max-width:760px\)[\s\S]*\.access-summary thead\{/);
  assert.match(css,/\.access-assign-row\{display:flex;/);
  console.log('项目权限摘要与抽屉：全部通过');
})().catch(e=>{console.error(e);process.exitCode=1;});
