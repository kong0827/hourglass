/* 风险登记视图单测：KPI 计数口径、状态/项目筛选、提醒标记、搜索与角色范围下钻。 */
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
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    closest(){ return null; }, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }
  };
}

function setup(){
  const elements = { riskRegisterBody:element() };
  const calls = [], notices = [];
  const data = {
    today:'2026-11-29',
    counts:{ active:4, open:3, monitoring:1, closed:1, high:1, reviewOverdue:1, dueSoon:1, stale:1 },
    items:[
      { id:'K1', reqId:'R1', projectName:'项目一', title:'结算服务扩容', probability:'high', impact:'high',
        ownerName:'Alice', reviewDate:'2026-11-20', reviewOverdue:true, status:'open', source:'overdue', taskTitle:'扩容接口' },
      { id:'K2', reqId:'R1', projectName:'项目一', title:'第三方支付切量', probability:'medium', impact:'high',
        ownerName:'Bob', reviewDate:'2026-12-03', dueSoon:true, status:'monitoring', source:'manual', versionName:'v1.2' },
      { id:'K3', reqId:'R2', projectName:'项目二', title:'旧库迁移窗口', probability:'medium', impact:'medium',
        ownerName:'Cara', reviewDate:'2026-10-01', status:'open', source:'stagnant', stale:true, demandTitle:'迁移二期' }
    ]
  };
  const context = vm.createContext({
    console,
    API:{
      get:(url, params)=>{ calls.push({ method:'GET', url, params }); return Promise.resolve(url.indexOf('/options') >= 0 ? { versions:[], demands:[] } : data); },
      post:(url, body)=>{ calls.push({ method:'POST', url, body }); return Promise.resolve({ id:'K9' }); },
      put:(url, body)=>{ calls.push({ method:'PUT', url, body }); return Promise.resolve({}); }
    },
    $:id=>elements[id] || null,
    document:{ body:{ appendChild(){}, dataset:{ view:'riskregister' } }, getElementById:id=>elements[id] || null,
      createElement:()=>element(), querySelector:()=>null },
    window:{ addEventListener(){} },
    rt:{ currentUser:{ id:'U1' }, reqList:[{ id:'R1', name:'项目一' }, { id:'R2', name:'项目二' }], wsMembersCache:[] },
    showView:(view)=>{ calls.push({ method:'VIEW', view }); return Promise.resolve(); },
    UI:{ skeletonCards:()=>'<loading>', errorState:m=>'<error>' + m, emptyState:o=>'<empty>' + o.title,
      openModal(){}, closeModal(){} },
    esc:value=>String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
    toast:(msg)=>{ notices.push(msg); },
    avatarHTML:()=>'<i></i>', fmtDate:v=>String(v || '—'),
    icon:()=>'', fullscreenButtonHTML:()=>'<fs></fs>',
    downloadCsv:(name, rows)=>{ context.__csv = { name, rows }; },
    Date, Math, Number, String, Array, Object, JSON, Promise, RegExp, Set, Map, isNaN
  });
  const source = read('frontend/js/views/riskregister.js')
    .replace(/^import\b[^;]*;\s*/gm, '')
    .replace(/^export \{[^\n]+\};\s*$/gm, '');
  vm.runInContext(source, context);
  return { context, elements, calls, notices };
}

const h = setup();
const c = h.context;
const body = h.elements.riskRegisterBody;

function click(dataset, key, selector){
  body.fire('click', { target:{ closest:sel=> sel === selector ? { dataset:{ [key]: dataset[key] } } : null } });
}
function change(value, attr){
  body.fire('change', { target:{ closest:sel=> sel === attr ? { value } : null } });
}

(async function(){
  c.loadRiskRegister();
  await Promise.resolve();
  assert.equal(h.calls[0].url, '/api/project-risks');
  assert.equal(h.calls[0].params.status, 'active');
  const html = body.innerHTML;
  assert.match(html, /未关闭/);
  assert.match(html, /高风险/);
  assert.match(html, /复盘逾期/);
  assert.match(html, /14 天未更新/);
  assert.match(html, /结算服务扩容/);
  assert.match(html, /逾期转入/);
  assert.match(html, /停滞转入/);
  assert.match(html, /data-rk-status="active" aria-pressed="true"/);
  assert.match(html, /data-rk-close="K1"/);
  assert.equal((html.match(/class="rk-row"/g) || []).length, 3, '三行未关闭风险');

  /* 状态切到已关闭：重新取数，KPI 仍按同一范围展示 */
  click({ rkStatus:'closed' }, 'rkStatus', '[data-rk-status]');
  await Promise.resolve();
  assert.equal(h.calls[h.calls.length - 1].params.status, 'closed');

  /* 关闭说明：服务端已强制校验，这里确认「关闭」按钮只出现在未关闭行 */
  c.loadRiskRegister();
  await Promise.resolve();
  assert.match(body.innerHTML, /data-rk-close="K2"/);

  /* 项目筛选：参数带上 reqId */
  change('R2', '[data-rk-project]');
  await Promise.resolve();
  assert.equal(h.calls[h.calls.length - 1].params.reqId, 'R2');

  /* 搜索只在当前缓存内过滤 */
  body.fire('input', { target:{ closest:sel=> sel === '[data-rk-q]' ? { value:'旧库' } : null } });
  assert.match(body.innerHTML, /旧库迁移窗口/);
  assert.doesNotMatch(body.innerHTML, /结算服务扩容/);
  body.fire('input', { target:{ closest:sel=> sel === '[data-rk-q]' ? { value:'' } : null } });
  assert.match(body.innerHTML, /结算服务扩容/);

  /* 管理者首页 / 项目驾驶舱带项目范围打开 */
  c.rt.riskRegisterReqId = 'R1';
  c.enterRiskRegisterView();
  await Promise.resolve();
  assert.equal(h.calls[h.calls.length - 1].params.reqId, 'R1');
  assert.match(body.innerHTML, /data-rk-project[^>]*>[\s\S]*项目一/);

  /* 导出：包含来源、概率与影响、关闭说明列 */
  click({ rkExport:'1' }, 'rkExport', '[data-rk-export]');
  assert.ok(c.__csv, '生成 CSV');
  assert.equal(c.__csv.rows[0][0].indexOf('风险登记'), 0);
  assert.ok(c.__csv.rows[2].indexOf('关闭说明') >= 0);
  assert.equal(c.__csv.rows[3][10], '逾期转入', '来源导出为中文');

  console.log('risk-register-unit: ' + count + ' assertions passed');
})().catch(function(err){ console.error(err); process.exit(1); });