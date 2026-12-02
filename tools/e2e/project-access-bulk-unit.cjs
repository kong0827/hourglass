/* 批量项目分配：逐项目草稿、整列设置与分组保存测试。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'frontend/js/views/settings.js'), 'utf8');
const flush = async () => { for(let i=0;i<24;i++) await Promise.resolve(); };
function node(){
  const listeners = {}, nodes = {};
  return { innerHTML:'', textContent:'', value:'', disabled:false, dataset:{},
    addEventListener(t,fn){listeners[t]=fn;}, fire(t,event){return listeners[t](event);}, setAttribute(){},
    querySelector(sel){return nodes[sel] || (nodes[sel]=node());},
    querySelectorAll(){return [];}, closest(){return null;}, focus(){this.focused=true;},
    remove(){this.removed=true;}
  };
}
function setup(){
  const members = [
    {userId:'U1',displayName:'默认成员',username:'one',role:'member'},
    {userId:'U2',displayName:'分配成员',username:'two',role:'member',projectAccessMode:'assigned'},
    {userId:'U3',displayName:'第三成员',username:'three',role:'member'}
  ];
  const projects = [{id:'P1',name:'项目一',code:'HG-1'},{id:'P2',name:'项目二'},{id:'P3',name:'项目三'},{id:'P4',name:'项目四'}];
  const layers = [], requests = [], notices = [];
  const document = { body:{appendChild(layer){layers.push(layer);}}, createElement:()=>node(), querySelectorAll:()=>[] };
  const API = { put(url,body){requests.push({url,body});return Promise.resolve({changed:1});} };
  const UI = { openModal(){}, closeModal(layer){layer.closed=true;if(layer.__uiOnClose)layer.__uiOnClose();} };
  const rt = { currentWs:{id:'W1'}, projectAccessCache:{wsId:'W1',members,projects,
    grants:[{userId:'U1',projectId:'P1',access:'read'},{userId:'U2',projectId:'P2',access:'write'}]} };
  const context = vm.createContext({document,API,UI,rt,
    $:()=>node(),esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),
    icon:name=>'<i>'+name+'</i>',toast:(msg,kind)=>notices.push({msg,kind}),
    selectedMembers:()=>members,withMemberAccessData:done=>done(),isLiveBulkWs:wsId=>rt.currentWs.id===wsId,
    memberGrantRawMap(userId){const raw={};rt.projectAccessCache.grants.forEach(g=>{if(g.userId===userId)raw[g.projectId]=g.access;});return raw;},
    memberGrantSelectHTML(m,raw){return '<option value="default">默认</option>'+(['write','test','read','none'].map(v=>'<option value="'+v+'"'+(v===raw?' selected':'')+'>'+v+'</option>').join(''));},
    renderMemberRows(){},fetchAccessData:()=>Promise.resolve(),encodeURIComponent,Promise,setTimeout});
  const options = source.slice(source.indexOf('var ACCESS_OPTIONS ='), source.indexOf('function accessOptions(selected)'));
  const bulk = source.slice(source.indexOf('var memberBulkSheet ='), source.indexOf('function openMemberBulkTitle('));
  vm.runInContext('var ACCESS_OPTIONS=[];function accessLabel(v){return v;}'+'\n'+options+'\n'+
    'function defaultGrantFor(m){return m&&m.projectAccessMode==="assigned"?"none":"write";}\n'+
    'function effectiveGrant(raw,m){return ["write","test","read","none"].indexOf(raw)>=0?raw:defaultGrantFor(m);}\n'+bulk, context);
  return {context,members,projects,layers,requests,notices,API,rt};
}
function target(layer, selector){return {closest(sel){return sel===selector?layer.__targets[selector]:null;}};}
(async()=>{
  let h=setup(), c=h.context;
  c.openMemberBulkProjects();
  const layer=h.layers.at(-1), state=c.memberBulkProjectState;
  assert.equal(state.members.length,3);
  const rows=()=>layer.querySelector('[data-bulk-project-rows]');
  assert.equal((rows().innerHTML.match(/data-bulk-user=/g)||[]).length,3,'只渲染当前项目成员');
  assert.match(layer.querySelector('[data-bulk-project-nav]').innerHTML,/disabled/,'首项目不能后退');
  assert.match(layer.querySelector('[data-bulk-project-heading]').innerHTML,/项目一/);
  assert.match(rows().innerHTML,/data-bulk-project="P1"/);
  assert.doesNotMatch(rows().innerHTML,/data-bulk-project="P2"/);

  const select=node();select.dataset={bulkUser:'U1',bulkProject:'P1'};select.value='none';
  layer.__targets={'[data-bulk-user][data-bulk-project]':select};
  layer.querySelector('.sheet-body').fire('change',{target:target(layer,'[data-bulk-user][data-bulk-project]')});
  assert.equal(state.draft.U1.P1,'none');
  assert.match(layer.querySelector('[data-bulk-project-summary]').innerHTML,/1 个单元格有改动/);

  const step=node();step.dataset={bulkProjectStep:'1'};layer.__targets={'[data-bulk-project-step]':step};
  layer.querySelector('.sheet-body').fire('click',{target:target(layer,'[data-bulk-project-step]')});
  assert.equal(state.projectId,'P2');
  assert.equal(state.draft.U1.P1,'none','切换项目保留草稿');
  assert.match(rows().innerHTML,/data-bulk-project="P2"/);
  assert.equal((rows().innerHTML.match(/data-bulk-user=/g)||[]).length,3);

  const all=layer.querySelector('[data-bulk-project-all]');all.value='read';
  layer.querySelector('.sheet-body').fire('click',{target:{closest:sel=>sel==='[data-bulk-project-apply]'?{}:null}});
  assert.equal(state.draft.U1.P2,'read');assert.equal(state.draft.U2.P2,'read');assert.equal(state.draft.U3.P2,'read');
  assert.match(layer.querySelector('[data-bulk-project-summary]').innerHTML,/4 个单元格有改动/);

  state.query='two';c.renderMemberBulkProjectRows(state);
  assert.equal((rows().innerHTML.match(/data-bulk-user=/g)||[]).length,1);
  assert.match(rows().innerHTML,/分配成员/);
  state.query='不存在';c.renderMemberBulkProjectRows(state);
  assert.match(rows().innerHTML,/没有匹配的成员/);
  state.query='';

  layer.querySelector('form').fire('submit',{preventDefault(){}});
  await flush();
  assert.equal(h.requests.length,2,'相同权限签名的成员合并为两次请求');
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0])),{url:'/api/workspaces/W1/members/batch-project-access',
    body:{userIds:['U1'],grants:[{projectId:'P1',access:'none'},{projectId:'P2',access:'read'}]}});
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[1])),{url:'/api/workspaces/W1/members/batch-project-access',
    body:{userIds:['U2','U3'],grants:[{projectId:'P2',access:'read'}]}});
  assert.equal(layer.closed,true);

  h=setup();c=h.context;c.openMemberBulkProjects();
  const failLayer=h.layers.at(-1), failState=c.memberBulkProjectState;
  const noChangeCount=h.requests.length;
  failLayer.querySelector('form').fire('submit',{preventDefault(){}});
  assert.equal(h.requests.length,noChangeCount,'未修改时不写接口');
  failState.draft.U1.P3='test';
  const controls=[node(),node(),node(),node()];
  failLayer.querySelectorAll=()=>controls;
  let rejectSave;
  h.API.put=()=>new Promise((resolve,reject)=>{rejectSave=reject;});
  failLayer.querySelector('form').fire('submit',{preventDefault(){}});
  await flush();
  assert(controls.every(el=>el.disabled),'保存中锁定全部表单控件');
  rejectSave(new Error('保存被拒绝'));
  await flush();
  assert(controls.every(el=>!el.disabled),'失败后恢复控件状态');
  assert.equal(failState.busy,false);
  assert.equal(failState.draft.U1.P3,'test','失败后草稿保留');
  assert.match(failLayer.querySelector('[data-bulk-error]').textContent,/保存被拒绝/);

  const css=fs.readFileSync(path.join(root,'frontend/css/views-projects-settings.css'),'utf8');
  assert.match(css,/\.member-project-list\{max-height:min\(42vh,400px\);overflow:auto;/);
  assert.match(css,/@media \(max-width:760px\)[\s\S]*\.member-project-tools\{align-items:stretch;flex-direction:column;/);
  console.log('批量项目分配：全部通过');
})().catch(e=>{console.error(e);process.exitCode=1;});
