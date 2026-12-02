/* 项目集聚合回归：速度均值、分位数口径与跨项目下钻分页。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const report = read('frontend/js/views/report.js');
const investment = read('frontend/js/views/investment.js');
const review = read('frontend/js/views/review.js');
function aggregationContext(){
  const context = vm.createContext({ Promise });
  vm.runInContext(report.slice(report.indexOf('function sumReportSeries'), report.indexOf('function fetchReport')), context);
  return context;
}

function pagingApi(rows){
  const calls = [];
  return {
    calls,
    get(url, query){
      calls.push({ url, query });
      const own = rows.filter(row => row.reqId === query.reqId).sort((a, b) => {
        if(a.totalMinutes != null || b.totalMinutes != null) return (b.totalMinutes || 0) - (a.totalMinutes || 0) || String(a.title || '').localeCompare(String(b.title || ''));
        return String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(a.id).localeCompare(String(b.id));
      });
      const offset = query.offset || 0;
      return Promise.resolve({
        items:own.slice(offset, offset + 100),
        total:own.length,
        totalMinutes:own.length,
        hasMore:offset + 100 < own.length
      });
    }
  };
}

(async () => {
  const context = aggregationContext();
  const merged = context.mergeReportData([
    { velocity:{ averageMinutes:120, weeks:[{ start:'2026-11-02', completedMinutes:120 }] },
      burndown:{ remainingMinutes:60, points:[{ date:'2026-11-02', remainingMinutes:60 }] },
      delivery:{ averageDays:2, p50Days:2, p85Days:3, buckets:[{ label:'0–3 天', count:2 }] } },
    { velocity:{ averageMinutes:180, weeks:[{ start:'2026-11-02', completedMinutes:180 }] },
      burndown:{ remainingMinutes:90, points:[{ date:'2026-11-02', remainingMinutes:90 }] },
      delivery:{ averageDays:4, p50Days:4, p85Days:5, buckets:[{ label:'0–3 天', count:1 }, { label:'4–7 天', count:1 }] } }
  ]);
  assert.equal(merged.velocity.averageMinutes, 300, '项目集速度均值是各项目周均值之和');
  assert.equal(merged.velocity.weeks[0].completedMinutes, 300, '同周完成工时按项目相加');
  assert.equal(merged.burndown.points[0].remainingMinutes, 150, '同日剩余工时按项目相加');
  assert.equal(merged.delivery.averageDays, 3, '交付周期按完成数量加权');
  assert.equal(merged.delivery.p50Days, null, '不能由项目分位数伪造项目集分位数');
  assert.equal(merged.delivery.p85Days, null, '不能由项目分位数伪造项目集分位数');

  const rows = [
    ...Array.from({ length:105 }, (_, i) => ({ id:'a' + String(i).padStart(3, '0'), reqId:'a', createdAt:'2026-11-02' })),
    ...Array.from({ length:205 }, (_, i) => ({ id:'b' + String(i).padStart(3, '0'), reqId:'b', createdAt:'2026-11-01' }))
  ];
  const expected = rows.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || String(a.id).localeCompare(String(b.id))).map(row => row.id);

  const invRows = rows.map((row, i) => ({ ...row, totalMinutes:i + 1, estimateMinutes:0, title:row.id }));
  const invApi = pagingApi(invRows);
  const invContext = vm.createContext({ API:invApi, investmentTaskIds:() => ['a', 'b'], Promise });
  vm.runInContext(investment.slice(investment.indexOf('function fetchInvestmentTasks'), investment.indexOf('function fetchAllInvestmentTasks')), invContext);
  const invPages = [];
  for(const offset of [0, 100, 200, 300]) invPages.push(await invContext.fetchInvestmentTasks({}, offset, ''));
  const invExpected = invRows.slice().sort((a, b) => b.totalMinutes - a.totalMinutes).map(row => row.id);
  assert.deepEqual(invPages.flatMap(page => page.items.map(row => row.id)), invExpected, '投入下钻按全局实际工时排序且逐源分页不跳页');
  assert.equal(invPages[3].items.length, 10);
  assert.equal(invPages[3].hasMore, false);
  assert.ok(invApi.calls.some(call => call.query.reqId === 'a' && call.query.offset === 100), '单项目超过一页后继续取第二页');
  assert.ok(invApi.calls.some(call => call.query.reqId === 'b' && call.query.offset === 100), '后续项目高排名数据进入当前页前须加载足够候选');

  const reportApi = pagingApi(rows);
  const reportContext = vm.createContext({ API:reportApi, ids:['a', 'b'], base:{ limit:100 }, Promise });
  const reportStart = report.indexOf('  var sources = ids.map', report.indexOf('function openReportTasks'));
  const reportEnd = report.indexOf('  pageAt(0, "")', reportStart);
  vm.runInContext(report.slice(reportStart, reportEnd), reportContext);
  const reportPages = [];
  for(const offset of [0, 100, 200, 300]) reportPages.push(await reportContext.pageAt(offset, ''));
  assert.deepEqual(reportPages.flatMap(page => page.items.map(row => row.id)), expected, '报表下钻分页保持全局顺序且不重复');
  assert.equal(reportPages[3].items.length, 10);
  assert.equal(reportPages[3].hasMore, false);

  const reviewApi = pagingApi(rows);
  const reviewContext = vm.createContext({ API:reviewApi, ids:['a', 'b'], params:{}, Promise });
  const reviewStart = review.indexOf('  function logsPage(offset)');
  const reviewEnd = review.indexOf('  logsPage(0).then', reviewStart);
  vm.runInContext(review.slice(reviewStart, reviewEnd), reviewContext);
  const reviewPages = [];
  for(const offset of [0, 100, 200, 300]) reviewPages.push(await reviewContext.logsPage(offset));
  assert.deepEqual(reviewPages.flatMap(page => page.items.map(row => row.id)), expected, '周回顾计时明细逐源分页不跳页');
  assert.equal(reviewPages[3].items.length, 10);
  assert.equal(reviewPages[3].hasMore, false);

  console.log('项目集聚合与跨项目分页：全部通过');
})().catch(error => { console.error(error); process.exitCode = 1; });
