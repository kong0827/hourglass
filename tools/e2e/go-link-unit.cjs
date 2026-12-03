/* 邮件/通知统一深链单测：无浏览器、无服务端，只验证 #/go 解析后的分发结果。
   重点锁住「测试计划详情是 {plan,...} 包装体」这一层级，防止再读错 res.reqId 导致打不开。
   依赖仅 node:vm + 一个最小 DOM/API 桩。 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../..");
let source = fs.readFileSync(path.join(root, "frontend/js/core/notifications.js"), "utf8");
/* 去掉静态 import（本单测自行注入依赖）与末尾 export 清单 */
source = source.replace(/^import\s[^;]*;\s*$/gm, "");
source = source.replace(/^export \{[\s\S]*?\};\s*$/m, "");
/* 动态 import 换成可注入的桩，避免触发真实模块解析 */
source = source.replace(/import\(\s*(['"])(.*?)\1\s*\)/g, (_m, _q, spec) => "__imp(" + JSON.stringify(spec) + ")");

function makeHarness(opts) {
  opts = opts || {};
  const opened = [];       // 记录 openPlanInProject / openCaseInProject 等调用
  const notices = [];      // toast 文案
  const landed = [];       // showView 目标
  const loc = { hash: opts.hash || "" };

  const viewModule = {
    openPlanInProject(reqId, planId) { opened.push({ kind: "test_plan", reqId, planId }); },
    openCaseInProject(reqId, caseId, tab) { opened.push({ kind: "case", reqId, caseId, tab }); },
    openDemandDetailById(id) { opened.push({ kind: "demand", id }); },
    openBranchById(id) { opened.push({ kind: "branch", id }); },
    showReleaseNote(id) { opened.push({ kind: "release_note", id }); }
  };

  const imp = (spec) => {
    if (spec === "./router.js") {
      return Promise.resolve({
        showView(view) { landed.push(view); return Promise.resolve(); }
      });
    }
    if (spec === "./view-loader.js") {
      return Promise.resolve({ loadView() { return Promise.resolve(viewModule); } });
    }
    /* 其余视图（delivery/version/release）在本次覆盖的分支里只是承载，不需要真正执行 */
    return Promise.resolve({});
  };

  const API = {
    get(url) {
      if (typeof opts.get === "function") return opts.get(url);
      return Promise.resolve({});
    }
  };

  const context = vm.createContext({
    console,
    window: { location: loc, addEventListener() {}, dispatchEvent() {} },
    document: {
      addEventListener() {},
      body: { dataset: {} },
      getElementById() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement() { return {}; }
    },
    history: { replaceState(_s, _t, url) { if (typeof url === "string") loc.hash = url; } },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    URLSearchParams,
    setTimeout,
    clearTimeout,
    __imp: imp,
    API,
    $: () => null,
    taskDrawer: () => null,
    icon: () => "",
    dueText: () => "",
    state: {},
    taskCacheExtra: {},
    openTaskById(id) { opened.push({ kind: "task", id }); },
    UI: { openPop() {}, closePop() {}, popOpen() { return false; } },
    esc: (v) => String(v == null ? "" : v),
    toast: (msg) => notices.push(msg),
    askSwitchWorkspace: (wsId, name, copy) =>
      (opts.switchDecision ? opts.switchDecision(wsId, name, copy) : Promise.resolve(false)),
    wsNameById: () => "",
    priTagHTML: () => "",
    rt: {
      currentWs: { id: "W1", name: "空间一" },
      allWorkspaces: opts.workspaces || [{ id: "W1", name: "空间一" }],
      alertTab: "notice"
    }
  });
  vm.runInContext(source, context, { filename: "notifications.js" });
  return { context, opened, notices, landed, loc };
}

/* 通知条目的深链属性：评论类通知与任务评论共用 task_comment 类型，只能按 refTaskId 有无区分 */
function itemHTML(context, n) {
  return context.noticeItemHTML({ lead: n, items: [n] });
}

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

(async function run() {
  // 1) 测试计划：详情是 {plan, passRate, assigneeStats}，必须解出内层 plan.reqId 再打开
  {
    const h = makeHarness({
      hash: "#/go?kind=test_plan&id=TP1&ws=W1&type=test_plan_assigned",
      get: () => Promise.resolve({ plan: { id: "TP1", reqId: "R1" }, passRate: 80, assigneeStats: [] })
    });
    h.context.handleGoLink();
    await flush();
    assert.deepEqual(h.opened, [{ kind: "test_plan", reqId: "R1", planId: "TP1" }],
      "测试计划应从 res.plan.reqId 取项目并打开");
    assert.equal(h.notices.length, 0, "成功路径不应有告警");
  }

  // 2) 未识别 kind：回退「我的工作」并提示
  {
    const h = makeHarness({ hash: "#/go?kind=bogus&id=X&ws=W1" });
    h.context.handleGoLink();
    await flush();
    assert.deepEqual(h.landed, ["mine"], "无效链接应回退到我的工作");
    assert.ok(h.notices.some((m) => /失效/.test(m)), "无效链接应给出失效提示");
    assert.equal(h.opened.length, 0);
  }

  // 3) 跨空间但无权限：不切换，回退我的工作
  {
    const h = makeHarness({
      hash: "#/go?kind=demand&id=R1&ws=W9",
      workspaces: [{ id: "W1", name: "空间一" }]
    });
    h.context.handleGoLink();
    await flush();
    assert.deepEqual(h.landed, ["mine"], "无目标空间权限应回退");
    assert.ok(h.notices.some((m) => /权限|空间/.test(m)), "应提示没有该空间访问权限");
    assert.equal(h.opened.length, 0);
  }

  // 4) 需求评论通知：type=task_comment 但没有 refTaskId，必须挂 demand 深链，点击后进需求详情
  {
    const h = makeHarness({});
    const n = {
      id: 1, type: "task_comment", refTaskId: null, refKind: "demand", refId: "DMD1",
      workspaceId: "W1", title: "需求「登录改造」有新评论", body: "张三：补充一下",
      readAt: "2026-12-03 10:00:00", createdAt: "2026-12-03 10:00:00"
    };
    const html = itemHTML(h.context, n);
    assert.ok(html.indexOf('data-apn-kind="demand"') >= 0, "需求评论通知应带 demand 深链");
    assert.ok(html.indexOf('data-apn-ref="DMD1"') >= 0, "需求评论通知应带需求 ID");
    assert.ok(html.indexOf("data-apn-task=") < 0, "需求评论通知不应误挂任务深链");

    h.context.notifyState.items = [n];
    h.context.openFromNotification({ apn: "1", apnIds: "1", apnKind: "demand", apnRef: "DMD1", apnWs: "W1" });
    await flush();
    assert.deepEqual(h.landed, ["demands"], "点击需求评论通知应进入需求池视图");
    assert.deepEqual(h.opened, [{ kind: "demand", id: "DMD1" }], "应打开对应需求详情");
    assert.equal(h.notices.length, 0, "正常跳转不应有告警");
  }

  // 5) 任务评论通知仍是任务深链，不能改走 refKind 分支
  {
    const h = makeHarness({});
    const n = {
      id: 2, type: "task_comment", refTaskId: "T1", refKind: null, refId: null,
      workspaceId: "W1", title: "「修复登录」有新评论", body: "李四：收到",
      readAt: "2026-12-03 10:00:00", createdAt: "2026-12-03 10:00:00"
    };
    const html = itemHTML(h.context, n);
    assert.ok(html.indexOf('data-apn-task="T1"') >= 0, "任务评论应保留任务深链");
    assert.ok(html.indexOf("data-apn-kind=") < 0, "任务评论不应带对象类型深链");
  }

  console.log("OK：邮件深链单测通过（测试计划解包 / 失效回退 / 跨空间无权限 / 评论通知深链）");
})().catch((e) => {
  console.error("FAIL: " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
