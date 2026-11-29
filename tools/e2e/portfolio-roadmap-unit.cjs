/* 组合概览（portfolio）单测：本周关注、未来 8 周路线图、我负责的范围切换与导出口径。 */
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
    addEventListener(type, fn){ listeners[type] = fn; },
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    closest(){ return null; }, classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } }
  };
}

function setup(){
  const elements = { portfolioBody:element(), pageActions:element(), pageTitleText:element(), pagePill:element(), pageSub:element() };
  const notices = [], opened = [];
  const context = vm.createContext({
    console,
    API:{ get:(url, params)=>{
      context.__lastGet = { url, params };
      const hit = String(url).match(/\/api\/milestones\/([^/?#]+)/);
      return Promise.resolve(hit ? { id:decodeURIComponent(hit[1]) } : {});
    } },
    $:id=>elements[id] || null,
    document:{ body:{ dataset:{ view:'portfolio' } }, getElementById:id=>elements[id] || null,
      createElement:()=>element(), querySelector:()=>null },
    window:{ addEventListener(){} },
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
    updateBrand(){}, UI:{ emptyState:()=>'<empty>', errorState:m=>'<error>' + m, skeletonCards:()=>'<loading>' },
    esc:value=>String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
    toast(msg){ notices.push(msg); },
    avatarHTML:()=>'', fmtShortMD:v=>String(v || '').substring(5).replaceAll('-','/'),
    parseDate:v=>v, openMilestoneDetail:ms=>opened.push('milestone:' + ms.id),
    icon:()=>'', fullscreenButtonHTML:()=>'', downloadCsv:(name, rows)=>{ context.__csv = { name, rows }; },
    fmtHours:n=>String(Math.round((Number(n) || 0) / 60)) + 'h', openTaskTable:(title, rows)=>{ opened.push('tasks:' + rows.length); },
    Date, Math, Number, String, Array, Object, JSON, Promise, RegExp, Set, Map, isNaN
  });
  const source = read('frontend/js/views/portfolio.js')
    .replace(/^import\b[^;]*;\s*/gm, '')
    .replace(/^export \{[^\n]+\};\s*$/gm, '');
  vm.runInContext(source, context);
  return { context, elements, notices, opened };
}

function seed(h){
  const c = h.context;
  c.cache = {
    today:'2026-11-25',
    projects:[
      { reqId:'R1', setId:'S1', name:'项目一', status:'active', health:'orange', total:5, done:2, doing:2, backlog:1,
        overdue:2, blocked:1, progressPct:40, members:['Alice'], overloadedMembers:1, weekCompleted:1, weekWorkMinutes:600 },
      { reqId:'R2', setId:'S1', name:'项目二', status:'active', health:'green', total:3, done:2, doing:1, backlog:0,
        overdue:0, blocked:0, progressPct:66, members:['Bob'], overloadedMembers:0, weekCompleted:2, weekWorkMinutes:300 },
      { reqId:'R3', setId:'S2', name:'项目三', status:'active', health:'green', total:2, done:1, doing:1, backlog:0,
        overdue:0, blocked:0, progressPct:50, members:['Alice'], overloadedMembers:0, weekCompleted:1, weekWorkMinutes:120 }
    ],
    tasks:[
      { id:'T1', reqId:'R1', title:'修复登录', boardColumn:'doing', blocked:true, overdue:true, dueDate:'2026-11-20' },
      { id:'T2', reqId:'R1', title:'导出报表', boardColumn:'backlog', overdue:true, dueDate:'2026-11-22' },
      { id:'T3', reqId:'R2', title:'补充用例', boardColumn:'doing' }
    ],
    weekWorkByTask:{ T1:600 }
  };
  c.roadmapCache = {
    today:'2026-11-25', from:'2026-11-25', to:'2027-01-20', weeks:8,
    entries:[
      { type:'version', id:'V1', reqId:'R1', projectName:'项目一', title:'v1.2', status:'active', targetDate:'2026-11-27', progressPct:40, overdue:false },
      { type:'milestone', id:'M1', reqId:'R2', projectName:'项目二', title:'封版', status:'pending', targetDate:'2026-12-10', keyMilestone:true, overdue:false },
      { type:'milestone', id:'M2', reqId:'R2', projectName:'项目二', title:'验收', status:'overdue', targetDate:'2026-11-10', keyMilestone:false, overdue:true }
    ]
  };
}

const h = setup();
seed(h);
const c = h.context;

/* 1. 我负责的范围：只保留 R1 / R3 */
c.pfMineOnly = true;
assert.deepEqual(Array.from(c.pfSetProjects(), p=>p.reqId), ['R1','R3']);
c.pfMineOnly = false;
assert.deepEqual(Array.from(c.pfSetProjects(), p=>p.reqId), ['R1','R2','R3']);
c.pfSetId = 'S1';
assert.deepEqual(Array.from(c.pfSetProjects(), p=>p.reqId), ['R1','R2']);
c.pfSetId = '';

/* 2. 本周关注：逾期 2、阻塞 1、超载 1、7 天内到期 1 个版本、逾期节点 1 个 */
const d = c.attentionData();
assert.equal(d.overdue.length, 2);
assert.equal(d.blocked.length, 1);
assert.equal(d.overloaded, 1);
assert.equal(d.dueSoon.length, 1, '2026-11-27 在 7 天内');
assert.equal(d.roadmapOverdue.length, 1, '2026-11-10 已逾期');
const att = c.attentionHTML();
assert.match(att, /本周关注/);
assert.match(att, /逾期工作项/);
assert.match(att, /超载成员/);
assert.match(att, /7 天内到期/);
assert.match(att, /data-att-view="workload"/);
assert.match(att, /data-att-task="T1"/);
assert.match(att, /data-rm-id="V1"/);
assert.match(att, /含已逾期 1 个交付节点/);

/* 3. 路线图：8 列、本周列合并逾期、条目带项目与目标日 */
const rm = c.roadmapHTML();
assert.match(rm, /未来 8 周组合路线图/);
assert.equal((rm.match(/class="pf-rm-week(?:\s|")/g) || []).length, 8, '固定 8 周列');
assert.match(rm, /本周/);
assert.match(rm, /pf-rm-open is-version/);
assert.match(rm, /pf-rm-open is-milestone/);
assert.match(rm, /data-rm-type="milestone" data-rm-id="M2"/);
assert.match(rm, /is-overdue/);
assert.match(rm, /is-key/);
const firstWeek = rm.slice(rm.indexOf('pf-rm-week is-current'), rm.indexOf('pf-rm-week"', rm.indexOf('pf-rm-week is-current')));
assert.ok(firstWeek.indexOf('data-rm-id="M2"') >= 0, '逾期节点落在本周列');

/* 4. 路线图未加载时的提示 */
c.roadmapCache = null;
assert.match(c.roadmapHTML(), /正在汇总版本与里程碑/);
seed(h);

/* 5. 整页渲染：关注与路线图都在 KPI 之后、项目列表之前 */
c.renderPortfolio();
const body = h.elements.portfolioBody.innerHTML;
assert.ok(body.indexOf('pfAttention') >= 0 && body.indexOf('pfRoadmap') >= 0);
assert.ok(body.indexOf('pfAttention') < body.indexOf('pf-viewbar'));
assert.match(body, /data-pf-mine="mine"/);
assert.match(body, /data-pf-mine="all"/);

/* 6. 导出周报：附本周关注与路线图 */
c.exportPortfolio();
assert.ok(h.context.__csv, '应生成 CSV');
const csv = h.context.__csv.rows;
assert.ok(csv.some(r=>r[0] === '本周关注'), '包含本周关注段');
assert.ok(csv.some(r=>r[0] === '未来 8 周路线图'), '包含路线图段');
assert.ok(csv.some(r=>r[0] === '里程碑' && r[1] === '封版'), '里程碑行');

/* 7. 点击事件：版本走 loadView，里程碑先取详情；关注任务打开明细；超载跳成员负载 */
const click = dataset => c.onClick({ target:{ closest:sel=>{
  const key = Object.keys(dataset)[0];
  const attr = { rmType:'[data-rm-type]', attTask:'[data-att-task]', attView:'[data-att-view]', attRisk:'[data-att-risk]', pfMine:'[data-pf-mine]' }[key];
  return sel === attr ? { dataset } : null;
} } });

(async function(){
  click({ rmType:'version', rmId:'V1', rmReq:'R1' });
  await Promise.resolve();
  assert.ok(h.opened.indexOf('version:R1/V1') >= 0, '版本条目打开版本详情');

  click({ rmType:'milestone', rmId:'M1', rmReq:'R2' });
  await Promise.resolve();
  assert.equal(c.__lastGet.url, '/api/milestones/M1', '里程碑通过 API 取详情');
  assert.ok(h.opened.indexOf('milestone:M1') >= 0, '里程碑打开详情');

  click({ attTask:'T1' });
  assert.ok(h.opened.indexOf('tasks:1') >= 0, '关注条目打开单条工作项明细');

  click({ attView:'workload' });
  assert.ok(h.opened.indexOf('workload') >= 0, '超载卡片跳到成员负载');

  /* 8. 范围切换：状态翻转并重绘 */
  c.pfMineOnly = false;
  click({ pfMine:'mine' });
  assert.equal(c.pfMineOnly, true);
  assert.match(h.elements.portfolioBody.innerHTML, /没有你负责的项目|项目一/, '重绘后仍显示我负责的内容');

  /* 9. 风险登记进入本周关注：按当前范围收窄，点条目带项目打开登记 */
  c.riskCache = { counts:{ active:2 }, items:[
    { id:'K1', reqId:'R1', projectName:'项目一', title:'结算扩容风险', probability:'high', impact:'high', high:true,
      ownerName:'Alice', reviewDate:'2026-11-20', reviewOverdue:true, status:'open' },
    { id:'K2', reqId:'R2', projectName:'项目二', title:'范围外风险', probability:'low', impact:'low', status:'open' }
  ] };
  c.renderPortfolio();
  const withRisk = h.elements.portfolioBody.innerHTML;
  assert.match(withRisk, /未关闭风险/);
  assert.match(withRisk, /结算扩容风险/);
  assert.match(withRisk, /高风险 1 · 复盘逾期 1/);
  assert.match(withRisk, /data-att-risk="K1"/);
  assert.doesNotMatch(withRisk, /范围外风险/, '我负责的范围外风险不进入关注卡');
  click({ attRisk:'K1', attReq:'R1' });
  assert.equal(c.rt.riskRegisterReqId, 'R1');
  assert.equal(c.rt.riskOpenRiskId, 'K1', '风险条目带上要打开的 id');
  assert.ok(h.opened.indexOf('riskregister') >= 0, '风险条目打开风险登记');

  c.exportPortfolio();
  assert.ok(h.context.__csv.rows.some(r=>r[0] === '风险登记'), '导出包含风险登记段');
  assert.ok(h.context.__csv.rows.some(r=>r[0] === '结算扩容风险'), '导出包含风险行');

  console.log('portfolio-roadmap-unit: ' + count + ' assertions passed');
})().catch(function(err){ console.error(err); process.exit(1); });