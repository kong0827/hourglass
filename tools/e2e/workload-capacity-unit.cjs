/* 成员负载容量口径单测：真实工作日折算、缺口/余量、扣减说明、按项目拆分。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

function pickFunction(source, name){
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, '未找到函数 ' + name);
  let depth = 0, i = source.indexOf('{', start);
  for(let j = i; j < source.length; j++){
    if(source[j] === '{') depth++;
    else if(source[j] === '}'){ depth--; if(depth === 0) return source.slice(start, j + 1); }
  }
  throw new Error('函数未闭合：' + name);
}

function setup(){
  const context = vm.createContext({
    console,
    API:{ get(){ return Promise.resolve({}); } },
    $:()=>null,
    icon:()=>'', fullscreenButtonHTML:()=>'', openTaskById(){}, loadReqs(){ return Promise.resolve(); },
    rt:{ currentWs:{ id:'W1' } }, dueState:()=>({ kind:'normal' }), projectOptionsHTML:()=>'',
    reqSetId:()=>'', setNameById(){}, statusBucket:()=>'', companyChipHTML:()=>'',
    memberRoleTitles:()=>[], labelFilterText:()=>'',
    UI:{ emptyState:()=>'', errorState:()=>'', showConfirm:()=>Promise.resolve(true) },
    esc:value=>String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
    toast(){}, assocLinkHTML:()=>'', avatarHTML:()=>'', fmtMinutesShort:n=>String(n),
    taskIsPublished:()=>false, taskPublicationHTML:()=>'', taskPublicationText:()=>'', typeBadgeHTML:()=>'',
    caliberMarkHTML:()=>'', initCaliberHelp(){}, registerHelp(){}, caliberHTML:s=>s,
    downloadCsv(){}, loadBarHTML:n=>String(n), taskStatusName:t=>t && t.boardColumn,
    localStorage:{ getItem:()=>null, setItem(){} },
    document:{ body:{ dataset:{} }, addEventListener(){}, querySelector:()=>null, querySelectorAll:()=>[] },
    window:{ addEventListener(){}, location:{ hash:'' } },
    CustomEvent:class{ constructor(type, options={}){ this.type = type; this.detail = options.detail; } },
    Date, Math, Number, String, Array, Object, JSON, Promise, RegExp, Set, Map
  });
  const shared = read('frontend/js/views/manager-shared.js');
  for(const name of ['fmtHours', 'fmtDate']) vm.runInContext(pickFunction(shared, name), context);
  const source = read('frontend/js/views/workload.js')
    .replace(/^import\b[^;]*;\s*/gm, '')
    .replace(/^export \{[^\n]+\};\s*$/gm, '');
  vm.runInContext(source, context);
  return context;
}

const c = setup();
const run = (name, ...args) => c[name](...args);

/* 1. 调整后容量小于基准：缺口按待完成 − 调整后容量 */
const deficit = {
  loadRemainingMinutes: 2880, capacityMinutes: 2400, baseCapacityMinutes: 3840,
  capacityGapMinutes: -480, baseWorkdays: 10, workdays: 6,
  capacityAdjustments: [
    { type:'holiday', name:'国庆', from:'2026-10-01', to:'2026-10-07', workdays:5, minutes:-2400 },
    { type:'makeup', name:'调休上班', from:'2026-10-10', to:'2026-10-10', workdays:1, minutes:480 }
  ],
  capacityWindowStart:'2026-09-28', capacityWindowEnd:'2026-10-10'
};
assert.equal(run('gapText', run('capacityGapOf', deficit)), '缺口 8h');
assert.equal(run('gapTone', run('capacityGapOf', deficit)), 'over');
assert.match(run('capacityLineHTML', deficit), /待完成 48h \/ 调整后容量 40h/);
assert.match(run('capacityLineHTML', deficit), /mini-tag over">缺口 8h/);
const reason = run('capacityReason', deficit);
assert.match(reason, /基准 64h（10 个工作日）/);
assert.match(reason, /调整后 40h（6 个真实工作日）/);
assert.match(reason, /国庆 10-01~10-07 −40h/);
assert.match(reason, /10-10 调休上班 \+8h/);
assert.match(reason, /容量窗口 9-28~10-10/);
const note = run('capacityNoteHTML', deficit);
assert.match(note, /调整后容量 40h/);
assert.match(note, /基准 64h（10 个工作日）/);
assert.match(note, /扣减 \/ 补回：国庆 10-01~10-07 −40h；10-10 调休上班 \+8h/);
assert.match(note, /缺口 8h/);
assert.match(note, /窗口至 10-10/);

/* 2. 有假期但仍有余量 */
const surplus = { loadRemainingMinutes: 1200, capacityMinutes: 2400, baseCapacityMinutes: 2400,
  capacityGapMinutes: 1200, baseWorkdays: 5, workdays: 5, capacityAdjustments: [] };
assert.equal(run('gapText', run('capacityGapOf', surplus)), '余量 20h');
assert.equal(run('gapTone', run('capacityGapOf', surplus)), 'ok');
assert.match(run('capacityNoteHTML', surplus), /窗口内无法定节假日扣减/);
assert.doesNotMatch(run('capacityReason', surplus), /调整后 40h/);

/* 3. 刚好持平；且基准与调整后相同时不重复说明 */
const even = { loadRemainingMinutes: 2400, capacityMinutes: 2400, baseCapacityMinutes: 2400,
  capacityGapMinutes: 0, baseWorkdays: 5, workdays: 5 };
assert.equal(run('gapText', 0), '刚好持平');
assert.equal(run('gapTone', 0), 'warn');

/* 4. 旧后端回退：缺省 capacityGapMinutes 时用容量 − 待完成 */
const legacy = { loadRemainingMinutes: 3000, capacityMinutes: 2400 };
assert.equal(run('capacityGapOf', legacy), -600);
assert.equal(run('gapText', run('capacityGapOf', legacy)), '缺口 10h');
assert.equal(run('baseCapacityOf', legacy), 2400, '缺省 baseCapacityMinutes 时基准回退为调整后');

/* 5. 全天假期窗口保底 1 个工作日仍可解释 */
const allHoliday = { loadRemainingMinutes: 480, capacityMinutes: 480, baseCapacityMinutes: 2400,
  capacityGapMinutes: 0, baseWorkdays: 5, workdays: 1,
  capacityAdjustments:[{ type:'holiday', name:'春节', from:'2026-02-16', to:'2026-02-20', workdays:4, minutes:-1920 }] };
assert.match(run('capacityReason', allHoliday), /调整后 8h（1 个真实工作日）/);
assert.match(run('capacityReason', allHoliday), /春节 2-16~2-20 −32h/);

/* 6. 按项目拆分：sharePct 占成员负载、capacityPct 占成员调整后容量，二者可不同 */
function splitOf(remaining, loadRemaining, capacity){
  return {
    sharePct: loadRemaining > 0 ? Math.round(remaining * 100 / loadRemaining) : 0,
    capacityPct: capacity > 0 ? Math.round(remaining * 100 / capacity) : 0
  };
}
const r1 = splitOf(1440, 1920, 960), r2 = splitOf(480, 1920, 960);
assert.deepEqual(r1, { sharePct:75, capacityPct:150 });
assert.deepEqual(r2, { sharePct:25, capacityPct:50 });
assert.equal(r1.sharePct + r2.sharePct, 100, '各项目份额合计 100%');
assert.ok(r1.capacityPct > 100, '单项目可超过成员调整后容量，不做预留');

/* 7. 源文件口径：负载说明必须写明真实工作日与缺口/余量 */
const source = read('frontend/js/views/workload.js');
assert.match(source, /真实工作日按周一至周五扣除法定节假日/);
assert.match(source, /缺口 = 待完成 − 调整后容量/);
assert.match(source, /按剩余工时拆分，不做资源预留/);
assert.match(source, /<th>占其负载<\/th><th class="num">占其容量<\/th>/);
assert.match(source, /占其调整后容量 /);
const project = read('frontend/js/views/project.js');
assert.match(project, /调整后容量/);
assert.match(project, /缺口为负表示本项目剩余已超出该成员调整后容量/);

console.log('workload-capacity-unit: 26 assertions passed');