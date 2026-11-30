/* 组合概览（portfolio）单测：结论条、关注清单、8 周交付时间线、滚动 7 天口径、下钻与导出。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

let count = 0;
for(const name of ['ok','equal','deepEqual','match','notEqual','doesNotMatch']){
  const fn = assert[name];
  assert[name] = function(){ count += 1; return fn.apply(this, arguments); };
}

function element(){
  const listeners = {};
  return {
    innerHTML:'', textContent:'', hidden:false, dataset:{}, isConnected:true,
    listeners,
    setAttribute(){}, remove(){},
    addEventListener(type, fn){ listeners[type] = fn; },
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    closest(){ return null; }, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }
  };
}

function setup(){
  const elements = { portfolioBody:element(), pageActions:element(), pageTitleText:element(), pagePill:element(), pageSub:element() };
  const layers = [], notices = [], opened = [];
  const context = vm.createContext({
    console,
    API:{ get:(url, params)=>{
      context.__lastGet = { url, params };
      const hit = String(url).match(/\/api\/milestones\/([^/?#]+)/);
      return Promise.resolve(hit ? { id:decodeURIComponent(hit[1]) } : {});
    } },
    $:id=>elements[id] || null,
    document:{ body:{ dataset:{ view:'portfolio' }, appendChild:el=>layers.push(el) },
      getElementById:id=>elements[id] || null,
      createElement:()=>element(), querySelector:()=>null },
    window:{ addEventListener(){}, CURRENT_WORKSPACE:'' },
    listPrefs:{ load:()=>Promise.resolve(), viewMode:()=>'card', setViewMode:()=>Promise.resolve(),
      columns:()=>['name'], labels:()=>({ name:'项目' }), openColumnSettings(){} },
    showView:(view)=>{ opened.push(view); return Promise.resolve(); },
    loadView:(name)=>Promise.resolve({ openVersionDetail:(reqId, id)=>{ opened.push('version:' + reqId + '/' + id); } }),
    dueState:t=>({ kind:t && t.overdue ? 'over' : 'normal' }),
    roleReadOnly:()=>false,
    roleTitle:()=>'', rt:{
      currentUser:{ id:'U1' },
      reqList:[
        { id:'R1', name:'项目一', ownerUserId:'U1', setId:'S1' },
        { id:'R2', name:'项目二', ownerUserId:'U2', setId:'S1' },
        { id:'R3', name:'项目三', ownerUserId:'U1', setId:'S2' }
      ],
      projectSets:[{ id:'S1', name:'产品线' }, { id:'S2', name:'平台线' }],
      wsMembersCache:[], reqsLoaded:true
    },
    setNameById:id=>({ S1:'产品线', S2:'平台线' }[id] || ''),
    setSortOf:()=>0, statusBucket:t=>t.boardColumn,
    updateBrand(){},
    UI:{ emptyState:()=>'<empty>', errorState:m=>'<error>' + m, skeletonCards:()=>'<loading>',
      skeletonRows:()=>'<rows>', openModal(){}, closeModal(){} },
    esc:value=>String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
    toast(msg){ notices.push(msg); },
    avatarHTML:()=>'', fmtShortMD:v=>String(v || '').substring(5).replaceAll('-','/'),
    parseDate:v=>v, openMilestoneDetail:ms=>opened.push('milestone:' + ms.id),
    icon:()=>'', fullscreenButtonHTML:()=>'', downloadCsv:(name, rows)=>{ context.__csv = { name, rows }; },
    fmtHours:n=>String(Math.round((Number(n) || 0) / 60)) + 'h', openTaskTable:(title, rows)=>{ opened.push('tasks:' + rows.length); },
    copyToClipboard(){},
    Date, Math, Number, String, Array, Object, JSON, Promise, RegExp, Set, Map, isNaN
  });
  const source = read('frontend/js/views/portfolio.js')
    .replace(/^import\b[^;]*;\s*/gm, '')
    .replace(/^export \{[^\n]+\};\s*$/gm, '');
  vm.runInContext(source, context);
  return { context, elements, notices, opened, layers };
}

function seed(h){
  const c = h.context;
  c.cache = {
    today:'2026-11-25',
    kpis:{ weekCompleted:9, weekCompletedPrev:8, weekWorkMinutes:777 },
    projects:[
      { reqId:'R1', setId:'S1', name:'项目一', status:'active', health:'orange', total:5, done:2, doing:2, backlog:1, ended:0,
        overdue:2, blocked:1, progressPct:40, members:['Alice'], overloadedMembers:1, weekCompleted:1, weekWorkMinutes:600,
        estimateMinutes:600, actualMinutes:300, stagnantDays:0,
        memberLoad:[{ key:'u:U1', name:'Alice', loadPct:130, remainingMinutes:360, taskCount:2, overloaded:true }] },
      { reqId:'R2', setId:'S1', name:'项目二', status:'active', health:'green', total:3, done:2, doing:1, backlog:0, ended:0,
        overdue:0, blocked:0, progressPct:66, members:['Bob'], overloadedMembers:0, weekCompleted:2, weekWorkMinutes:300,
        estimateMinutes:300, actualMinutes:120, stagnantDays:0,
        memberLoad:[{ key:'u:U2', name:'Bob', loadPct:60, remainingMinutes:120, taskCount:1, overloaded:false }] },
      { reqId:'R3', setId:'S2', name:'项目三', status:'active', health:'green', total:2, done:1, doing:1, backlog:0, ended:0,
        overdue:0, blocked:0, progressPct:50, members:['Alice'], overloadedMembers:0, weekCompleted:1, weekWorkMinutes:120,
        estimateMinutes:200, actualMinutes:60, stagnantDays:0, memberLoad:[] }
    ],
    tasks:[
      { id:'T1', reqId:'R1', title:'修复登录', boardColumn:'doing', blocked:true, overdue:true, dueDate:'2026-11-20' },
      { id:'T2', reqId:'R1', title:'导出报表', boardColumn:'backlog', overdue:true, dueDate:'2026-11-22' },
      { id:'T3', reqId:'R2', title:'补充用例', boardColumn:'doing' },
      { id:'T4', reqId:'R1', title:'联调完成', boardColumn:'done', completedAt:'2026-11-24' },
      { id:'T5', reqId:'R1', title:'上周完成', boardColumn:'done', completedAt:'2026-11-15' },
      { id:'T6', reqId:'R3', title:'更早完成', boardColumn:'done', completedAt:'2026-11-10' }
    ],
    weekWorkByTask:{ T1:600, T3:120, T4:60 }
  };
  c.roadmapCache = {
    today:'2026-11-25', from:'2026-11-25', to:'2027-01-20', weeks:8,
    entries:[
      { type:'version', id:'V1', reqId:'R1', projectName:'项目一', title:'v1.2', status:'active', targetDate:'2026-11-27', startDate:'2026-11-20', progressPct:40, overdue:false },
      { type:'milestone', id:'M1', reqId:'R2', projectName:'项目二', title:'封版', status:'pending', targetDate:'2026-12-10', keyMilestone:true, overdue:false },
      { type:'milestone', id:'M2', reqId:'R2', projectName:'项目二', title:'验收', status:'overdue', targetDate:'2026-11-10', keyMilestone:false, overdue:true },
      { type:'version', id:'V2', reqId:'R1', projectName:'项目一', title:'v1.3', status:'active', targetDate:'2026-12-18', progressPct:100, overdue:false },
      { type:'version', id:'V3', reqId:'R3', projectName:'项目三', title:'v0.9', status:'done', targetDate:'2026-11-15', progressPct:100, overdue:true }
    ]
  };
  c.riskCache = { counts:{ active:3 }, items:[
    { id:'K1', reqId:'R1', projectName:'项目一', title:'结算扩容风险', probability:'high', impact:'high', high:true,
      ownerName:'Alice', reviewDate:'2026-11-20', reviewOverdue:true, status:'open' },
    { id:'K2', reqId:'R2', projectName:'项目二', title:'范围外风险', probability:'low', impact:'low', status:'monitoring' },
    { id:'K3', reqId:'R1', projectName:'项目一', title:'接口联调风险', probability:'medium', impact:'medium', status:'open' }
  ] };
}

const h = setup();
seed(h);
const c = h.context;

/* 1. 范围：项目集 / 我负责的 */
assert.deepEqual(Array.from(c.pfSetProjects(), p=>p.reqId), ['R1','R2','R3']);
c.pfMineOnly = true;
assert.deepEqual(Array.from(c.pfSetProjects(), p=>p.reqId), ['R1','R3']);
c.pfMineOnly = false;
c.pfSetId = 'S1';
assert.deepEqual(Array.from(c.pfSetProjects(), p=>p.reqId), ['R1','R2']);
c.pfSetId = '';

/* 2. 关注数据：逾期 2、阻塞 1、超载按人去重 1、节点已过期 1 / 7 天内 1、风险 3 */
assert.equal(c.pfOverdue().length, 2);
assert.equal(c.pfBlocked().length, 1);
assert.equal(c.pfOverloads().length, 1, '同一人在多个项目超载只算 1 人');
assert.equal(c.pfOverloads()[0].name, 'Alice');
const nodes = c.pfNodes();
assert.equal(nodes.filter(n=>n.past).length, 1, 'V3 进度 100% 视为已交付，不算过期');
assert.equal(nodes.filter(n=>n.dueSoon).length, 1, '2026-11-27 在 7 天内');
assert.equal(c.pfRisks().length, 3);
assert.equal(c.pfRisks()[0].id, 'K1', '高风险 + 复盘逾期排最前');

/* 3. 结论条：滚动 7 天、前 7 天对照、六个可点指标 */
const verdict = c.verdictHTML();
assert.match(verdict, /近 7 天完成 <b>9 项<\/b>/);
assert.match(verdict, /前 7 天 8 项/);
assert.match(verdict, /2 项逾期/);
assert.match(verdict, /data-pf-drill="overdue"/);
assert.match(verdict, /data-pf-drill="node-past"/);
assert.match(verdict, /data-pf-drill="workload"/);
assert.match(verdict, /data-pf-drill="blocked"/);
assert.match(verdict, /data-pf-drill="risk"/);
assert.match(verdict, /data-pf-drill="week"/);
assert.match(verdict, /高风险 1 · 复盘逾期 1/);
assert.match(verdict, /data-pf-ai/);

/* 4. 关注清单：六类行 + 筛选片 */
const sums = c.attRows().reduce((m, r)=>{ m[r.kind] = r.count; return m; }, {});
assert.deepEqual(sums, { overdue:2, 'node-past':1, 'node-due':1, workload:1, blocked:1, risk:3 });
const att = c.attentionHTML();
assert.match(att, /关注清单/);
assert.match(att, /共 9 项关注/);
assert.match(att, /data-pf-filter="risk"/);
assert.match(att, /data-pf-drill="node-due"/);
assert.match(att, /7 天内要交付/);
c.pfFilter = 'risk';
const riskOnly = c.attentionHTML();
assert.doesNotMatch(riskOnly, /逾期工作项/, '筛选后只留风险行');
assert.match(riskOnly, /未关闭风险/);
c.pfFilter = 'all';

/* 5. 交付时间线：8 周 + 历史带、时间轴 / 周列、只看关键节点 */
const tl = c.timelineHTML();
assert.match(tl, /交付时间线/);
assert.match(tl, /未来 8 周/);
assert.match(tl, /近 2 周/, '最早逾期节点回推 2 周');
assert.match(tl, /pf-tl-today/);
assert.match(tl, /data-rm-id="V1"/);
assert.match(tl, /data-rm-id="M2"/);
assert.match(tl, /pf-tl-ms key/);
assert.match(tl, /pf-tl-ms over/);
c.pfRmMode = 'weeks';
const wk = c.timelineHTML();
assert.match(wk, /已过期 · 1/);
assert.match(wk, /repeat\(9,minmax\(150px,1fr\)\)/, '已过期列 + 8 周列');
c.pfRmMode = 'timeline';
c.pfKeyOnly = true;
assert.doesNotMatch(c.timelineHTML(), /data-rm-id="M2"/, '只看关键节点时去掉普通里程碑');
c.pfKeyOnly = false;

/* 6. 整页顺序：结论 → 关注 → 时间线 → 项目区 */
c.renderPortfolio();
const body = h.elements.portfolioBody.innerHTML;
assert.ok(body.indexOf('pfVerdict') >= 0 && body.indexOf('pfAttention') >= 0 && body.indexOf('pfTimeline') >= 0);
assert.ok(body.indexOf('pfVerdict') < body.indexOf('pfAttention'));
assert.ok(body.indexOf('pfAttention') < body.indexOf('pfTimeline'));
assert.ok(body.indexOf('pfTimeline') < body.indexOf('pf-viewbar'));
assert.match(body, /data-pf-mine="mine"/);
assert.match(h.elements.pageSub.textContent, /5 个交付节点（已过期 1 · 7 天内 1）/);

/* 7. 滚动 7 天口径：无筛选用后端 kpis，收窄范围按任务回算 */
assert.equal(c.pfWeekDone(), 9);
assert.equal(c.pfWeekDonePrev(), 8);
assert.equal(c.pfWeekMinutes(), 777);
c.pfMineOnly = true;
assert.equal(c.pfWeekDone(), 1);
assert.equal(c.pfWeekDonePrev(), 1);
assert.equal(c.pfWeekMinutes(), 660, '我负责范围内只累加 R1 / R3 的工作项工时');
assert.equal(c.pfOverdue().length, 2);
c.pfSetId = 'S2';
assert.equal(c.pfOverdue().length, 0);
c.pfSetId = '';
c.pfMineOnly = false;
assert.equal(c.tasksFor('R1', 'weekDone').length, 1);
assert.equal(c.tasksFor('R1', 'done').length, 2);

/* 8. 导出：关注汇总、风险、交付时间线三段 */
h.elements.pageActions.listeners.click({ target:{ closest:sel=>sel === '[data-portfolio-export]' ? {} : null } });
assert.ok(c.__csv || h.context.__csv, '应生成 CSV');
const csv = h.context.__csv.rows;
assert.ok(csv.some(r=>r[0] === '关注汇总'), '包含关注汇总段');
assert.ok(csv.some(r=>r[0] === '逾期工作项' && r[1] === 2));
assert.ok(csv.some(r=>r[0] === '未关闭风险' && r[1] === 3));
assert.ok(csv.some(r=>r[0] === '近 7 天完成' && r[1] === 9));
assert.ok(csv.some(r=>r[0] === '风险登记'), '包含风险登记段');
assert.ok(csv.some(r=>r[0] === '交付时间线'), '包含交付时间线段');
assert.ok(csv.some(r=>r[0] === '版本' && r[1] === 'v1.2'), '版本行');

/* 9. 点击下钻：任务表、节点详情、超载跳成员负载、风险带范围打开登记 */
const click = dataset => c.onClick({ target:{ closest:sel=>{
  const key = Object.keys(dataset)[0];
  const attr = { pfDrill:'[data-pf-drill]', pfFilter:'[data-pf-filter]', pfMine:'[data-pf-mine]', pfSet:'[data-pf-set]' }[key];
  return sel === attr ? { dataset } : null;
} } });
click({ pfDrill:'overdue' });
assert.ok(h.opened.indexOf('tasks:2') >= 0, '逾期下钻 2 条');
click({ pfDrill:'blocked' });
assert.ok(h.opened.indexOf('tasks:1') >= 0, '阻塞下钻 1 条');
click({ pfDrill:'week' });
assert.ok(h.opened.indexOf('tasks:1') >= 0, '近 7 天完成下钻');

c.openDrill('node-past');
const nodeLayer = h.layers[h.layers.length - 1];
nodeLayer.listeners.click({ target:{ closest:sel=>sel === '[data-node-idx]'
  ? { dataset:{ nodeIdx:'milestone|M2|R2' } } : null } });

(async function(){
  await Promise.resolve();
  assert.equal(c.__lastGet.url, '/api/milestones/M2', '里程碑通过 API 取详情');
  assert.ok(h.opened.indexOf('milestone:M2') >= 0, '节点行打开里程碑详情');

  c.openDrill('workload');
  const overLayer = h.layers[h.layers.length - 1];
  overLayer.listeners.click({ target:{ closest:sel=>sel === '[data-pf-goto-workload]' ? {} : null } });
  assert.ok(h.opened.indexOf('workload') >= 0, '超载抽屉进入成员负载');

  c.openDrill('risk');
  const riskLayer = h.layers[h.layers.length - 1];
  riskLayer.listeners.click({ target:{ closest:sel=>sel === '[data-risk-id]'
    ? { dataset:{ riskId:'K1', riskReq:'R1' } } : null } });
  assert.equal(c.rt.riskRegisterReqId, 'R1');
  assert.equal(c.rt.riskOpenRiskId, 'K1', '风险行带上要打开的 id');
  assert.ok(h.opened.indexOf('riskregister') >= 0, '风险行打开风险登记');

  /* 10. 筛选与范围切换 */
  click({ pfFilter:'overdue' });
  assert.equal(c.pfFilter, 'overdue');
  click({ pfFilter:'all' });
  click({ pfMine:'mine' });
  assert.equal(c.pfMineOnly, true);
  assert.match(h.elements.portfolioBody.innerHTML, /没有你负责的项目|项目一/);
  click({ pfMine:'all' });
  h.elements.portfolioBody.listeners.change({ target:{ closest:sel=>sel === '[data-pf-set]' ? { value:'S1' } : null } });
  assert.equal(c.pfSetId, 'S1');
  assert.match(h.elements.portfolioBody.innerHTML, /项目一/);
  assert.doesNotMatch(h.elements.portfolioBody.innerHTML, /项目三/, '项目集范围外不渲染');

  console.log('portfolio-roadmap-unit: ' + count + ' assertions passed');
})().catch(function(err){ console.error(err); process.exit(1); });