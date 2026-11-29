/* 逾期与阻塞 → 风险登记：行尾「转风险」按钮、去重提示与入口。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

let count = 0;
for(const name of ['ok','equal','deepEqual','match','notEqual']){
  const fn = assert[name];
  assert[name] = function(){ count += 1; return fn.apply(this, arguments); };
}

function element(){
  const listeners = {};
  return {
    innerHTML:'', textContent:'', hidden:false, dataset:{},
    addEventListener(type, fn){ (listeners[type] = listeners[type] || []).push(fn); },
    fire(type, event){ (listeners[type] || []).forEach(fn => fn(event)); },
    setAttribute(){}, querySelector(){ return null; }, querySelectorAll(){ return []; },
    closest(){ return null; }, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }
  };
}

const elements = { risksBody:element(), riskMain:element(), riskRail:element(), riskScopeAll:element(), riskScopeMine:element() };
const calls = [], notices = [];
let postResult = { created:true, item:{ id:'K1' } };
const seed = {
  today:'2026-11-29',
  overdue:[{ id:'T1', reqId:'R1', title:'修复登录', reqName:'项目一', owner:'Alice', dueDate:'2026-11-20', priority:'P1' }],
  blocked:[{ id:'T2', reqId:'R1', title:'导出报表', reqName:'项目一', owner:'Bob', blockedReason:'等待财务确认' }],
  stagnant:[{ id:'T3', reqId:'R2', title:'旧接口下线', reqName:'项目二', owner:'Cara', updatedAt:'2026-11-10' },
    { id:'T4', title:'未归项目的工作项', reqName:'未归类', owner:'Dan', updatedAt:'2026-11-10' }],
  overloaded:[]
};
const context = vm.createContext({
  console,
  API:{
    get:(url, params)=>{ calls.push({ method:'GET', url, params }); return Promise.resolve(seed); },
    post:(url, body)=>{ calls.push({ method:'POST', url, body }); return Promise.resolve(postResult); }
  },
  $:id=>elements[id] || null,
  document:{ body:{ dataset:{ view:'risks' } }, getElementById:id=>elements[id] || null, createElement:()=>element(), querySelector:()=>null },
  window:{ addEventListener(){} },
  rt:{ currentUser:{ id:'U1' }, currentWs:{ myRole:'admin' } },
  showView:view=>{ calls.push({ method:'VIEW', view }); return Promise.resolve(); },
  openTaskById:id=>{ calls.push({ method:'TASK', id }); },
  UI:{ skeletonCards:()=>'<loading>', errorState:m=>'<error>' + m, emptyState:o=>'<empty>', showConfirm:()=>Promise.resolve(false) },
  esc:value=>String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
  toast:(msg, tone)=>{ notices.push({ msg, tone }); },
  avatarHTML:()=>'<i></i>', icon:()=>'', fullscreenButtonHTML:()=>'<fs></fs>',
  daysBetween:()=>5, downloadCsv:()=>{}, fmtDate:v=>String(v || '—'),
  Date, Math, Number, String, Array, Object, JSON, Promise, RegExp, Set, Map, isNaN
});
const source = read('frontend/js/views/risks.js')
  .replace(/^import\b[^;]*;\s*/gm, '')
  .replace(/^export \{[^\n]+\};\s*$/gm, '');
vm.runInContext(source, context);

function click(map){
  elements.risksBody.fire('click', { target:{ closest:sel=> (sel in map ? map[sel] : null) } });
}

(async function(){
  context.loadRisks();
  await Promise.resolve();
  assert.equal(calls[0].url, '/api/manager/risks');
  const list = elements.riskMain.innerHTML;
  assert.match(list, /data-risk-convert="T1"/);
  assert.match(list, /data-risk-kind="overdue"/);
  assert.match(list, /data-risk-kind="blocked"/);
  assert.match(list, /data-risk-kind="stagnant"/);
  assert.match(list, /data-risk-open="T1"/);
  assert.equal((list.match(/data-risk-convert=/g) || []).length, 3);
  assert.match(list, /data-risk-open="T4"/, '未归项目的工作项仍可打开');
  assert.ok(!/data-risk-convert="T4"/.test(list), '未归项目的工作项不显示转风险');
  assert.match(elements.risksBody.innerHTML, /data-risk-register/);

  /* 一键转风险：POST 到 from-task，成功后按钮变为已转风险 */
  const button = { dataset:{ riskConvert:'T1', riskKind:'overdue' }, disabled:false, innerHTML:'<svg></svg>', textContent:'' };
  click({ '[data-risk-convert]':button });
  assert.equal(button.disabled, true);
  await Promise.resolve();
  const post = calls.filter(x=>x.method === 'POST').pop();
  assert.equal(post.url, '/api/project-risks/from-task/T1?kind=overdue');
  assert.equal(button.textContent, '已转风险');
  assert.match(notices.pop().msg, /已登记为风险/);

  /* 已有未关闭风险：服务端去重返回 created=false，按钮不再可点 */
  postResult = { created:false, item:{ id:'K2' } };
  const dup = { dataset:{ riskConvert:'T2', riskKind:'blocked' }, disabled:false, innerHTML:'<svg></svg>', textContent:'' };
  click({ '[data-risk-convert]':dup });
  await Promise.resolve();
  assert.equal(calls.filter(x=>x.method === 'POST').pop().url, '/api/project-risks/from-task/T2?kind=blocked');
  assert.equal(dup.textContent, '已有风险');
  assert.equal(dup.disabled, true);
  assert.match(notices.pop().msg, /已有未关闭风险/);

  /* 工具栏入口：风险登记 */
  click({ '[data-risk-register]':{} });
  assert.ok(calls.some(x=>x.method === 'VIEW' && x.view === 'riskregister'), '打开风险登记');

  console.log('risk-convert-unit: ' + count + ' assertions passed');
})().catch(function(err){ console.error(err); process.exit(1); });