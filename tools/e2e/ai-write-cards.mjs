/* 助手写操作卡片 E2E：版本范围 / 需求补齐 / 发布计划 / 测试执行 / 项目治理
   AI 对话、确认接口全部在页面内 mock，不消耗模型额度，也不写业务数据。
   运行前需 8080 后端 + 8081 预览在线：bash deploy/local/stack.sh start */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function findChrome(){
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for(const bin of candidates){
    const result = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!result.error && result.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}

class Cdp {
  constructor(ws){
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.exceptions = [];
    ws.addEventListener("message", event => this.onMessage(event.data));
  }
  onMessage(raw){
    let message;
    try{ message = JSON.parse(raw); }catch(error){ return; }
    if(message.id && this.pending.has(message.id)){
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    }else if(message.method === "Runtime.exceptionThrown"){
      const details = message.params.exceptionDetails;
      this.exceptions.push((details.exception || {}).description || details.text || "unknown exception");
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const AI_MOCK = `(() => {
  window.__realFetch = window.fetch.bind(window);
  window.__aiCards = { queue: [], chats: [], confirms: [] };
  const json = data => new Response(JSON.stringify({ code: 0, data }), { status: 200,
    headers: { "content-type": "application/json; charset=utf-8" } });
  window.fetch = function(input, init){
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    const method = String((init && init.method) || "GET").toUpperCase();
    if(u.pathname === "/hourglass/api/ai/capabilities"){
      return Promise.resolve(json({ aiReady: true, aiStatus: "团队 AI 可用", aiSource: "team",
        aiSourceName: "团队 AI", role: "owner", canWriteAnyProject: true, capabilities: [] }));
    }
    if(u.pathname === "/hourglass/api/ai/config"){
      return Promise.resolve(json({ enabled: true, source: "team", provider: "openai",
        model: "mock-model", hasKey: true, status: "团队 AI 已配置" }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/bootstrap"){
      return Promise.resolve(json({ role: "owner", aiReady: true, aiSource: "team",
        aiSourceName: "团队 AI", canCreate: true, aiStatus: "团队 AI 已配置", suggestions: [] }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/chat/stream" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiCards.chats.push(body);
      const next = window.__aiCards.queue.shift();
      const payload = next || { intent: "query", answer: "没有更多模拟草稿。" };
      const sse = "event: final\\ndata: " + JSON.stringify(payload) + "\\n\\n";
      return Promise.resolve(new Response(sse, { status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" } }));
    }
    if(u.pathname === "/hourglass/api/ai/assistant/tasks/confirm" && method === "POST"){
      const body = JSON.parse(init && init.body || "{}");
      window.__aiCards.confirms.push(body);
      return Promise.resolve(json({ message: "模拟执行完成", verified: true }));
    }
    if(u.pathname === "/hourglass/api/categories" && method === "GET"){
      return Promise.resolve(json([
        { id: "C1", name: "前端", parentId: "", sortOrder: 1 },
        { id: "C2", name: "后端", parentId: "", sortOrder: 2 }
      ]));
    }
    return window.__realFetch(url, init);
  };
  window.EventSource = class { constructor(){} addEventListener(){} removeEventListener(){} close(){} };
})();`;

const fixtures = () => ({
  scope: { intent: "update_version_scope", requestId: "mock-scope", draft: {
    action: "update_version_scope", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionAction: "add", versionChangeReason: "",
    versionTaskIds: ["T1"], versionTaskTitles: ["支付回调重试"],
    versionTaskCandidates: [{ value: "T2", label: "对账导出" }], versionUnmatchedQueries: [] } },
  backfill: { intent: "backfill_version_demands", requestId: "mock-backfill", draft: {
    action: "backfill_version_demands", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", backfillTaskIds: ["T3", "T4"],
    backfillTaskTitles: ["退款对账", "账单导出"] } },
  release: { intent: "save_release_plan", requestId: "mock-release", draft: {
    action: "save_release_plan", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", releasePlanName: "1.0 生产发布", releasePlanStatus: "ready",
    releasePlanEnvironment: "production", releasePlanCoverage: "full",
    releasePlanPlannedAt: "2026-12-05T20:00", releasePlanOwnerUserId: "",
    ownerUserId: "U1", ownerName: "孔祥金", ownerOptions: [{ value: "U1", label: "孔祥金（admin）" }],
    releasePlanTargets: ["api"], releasePlanTaskIds: ["T1"], releasePlanTaskTitles: ["支付回调重试"],
    releasePlanNotes: "首发", releasePlanRisks: "回滚需切流", releasePlanReason: "",
    releasePlanUnmatchedQueries: [], releasePlanCandidates: [] } },
  releaseCompleted: { intent: "save_release_plan", requestId: "mock-release-done", draft: {
    action: "save_release_plan", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", releasePlanName: "1.0 生产发布", releasePlanStatus: "completed",
    releasePlanEnvironment: "production", releasePlanCoverage: "full",
    releasePlanPlannedAt: "2026-12-05T20:00", ownerUserId: "U1",
    ownerOptions: [{ value: "U1", label: "孔祥金（admin）" }],
    releasePlanTaskIds: ["T1"], releasePlanTaskTitles: ["支付回调重试"],
    releasePlanUnmatchedQueries: [], releasePlanCandidates: [] } },
  runCase: { intent: "run_test_case", requestId: "mock-run", draft: {
    action: "run_test_case", reqId: "P1", projectName: "支付平台", caseId: "C1",
    caseTitle: "支付回调幂等", caseCandidates: [], runStatus: "passed",
    runEnvironment: "Chrome 120", runNote: "首轮通过",
    runSteps: [{ action: "打开支付回调页", expected: "显示待支付订单" },
      { action: "重复发送回调", expected: "只入账一次" }] } },
  defect: { intent: "file_case_defect", requestId: "mock-defect", draft: {
    action: "file_case_defect", reqId: "P1", projectName: "支付平台", caseId: "C1",
    caseTitle: "支付回调幂等", caseCandidates: [], defectSeverity: "major",
    defectDescription: "回调重复入账", runEnvironment: "预发" } },
  batch: { intent: "batch_run_test_plan", requestId: "mock-batch", draft: {
    action: "batch_run_test_plan", reqId: "P1", projectName: "支付平台", planId: "TP1",
    planTitle: "1.0 回归", batchRunKey: "batch-mock", runStatus: "passed",
    runEnvironment: "回归环境", runNote: "全量回归" } },
  review: { intent: "review_test_cases", requestId: "mock-review", draft: {
    action: "review_test_cases", reqId: "P1", projectName: "支付平台",
    reviewCaseIds: ["C1", "C2"], reviewCaseTitles: ["支付回调幂等", "退款对账"],
    reviewMissingQueries: [], reviewDecision: "approve", reviewNote: "" } },
  milestone: { intent: "save_milestone", requestId: "mock-ms", draft: {
    action: "save_milestone", reqId: "P1", projectName: "支付平台", milestoneId: "",
    milestoneName: "1.0 封板", milestoneKind: "manual", milestoneTargetDate: "2026-12-10",
    milestoneTaskIds: [], milestoneTaskTitles: [], milestoneCandidates: [],
    ownerUserId: "", ownerOptions: [{ value: "U1", label: "孔祥金（admin）" }], note: "" } },
  category: { intent: "save_category", requestId: "mock-cat", draft: {
    action: "save_category", reqId: "P1", projectName: "支付平台", categoryAction: "save",
    categoryNameValue: "用户中心", categoryTargetId: "", categoryParentId: "",
    categoryTargetOptions: [{ value: "CAT1", label: "基础能力" }] } },
  grant: { intent: "grant_project_access", requestId: "mock-grant", draft: {
    action: "grant_project_access", reqId: "P1", projectName: "支付平台",
    ownerUserId: "", ownerOptions: [{ value: "U2", label: "李四（lisi）" }],
    grantAccess: "", grantProjectOptions: [{ value: "P1", label: "支付平台" }] } },
  doc: { intent: "create_doc", requestId: "mock-doc", draft: {
    action: "create_doc", reqId: "P1", projectName: "支付平台", title: "支付回调说明",
    docType: "technical", docVisibility: "team", docCategoryId: "",
    docCategoryOptions: [{ value: "CAT1", label: "基础能力" }],
    docMemberIds: [], docMemberOptions: [{ value: "U2", label: "李四（lisi）" }] } },
  caseGate: { intent: "create_test_case", requestId: "mock-case-gate",
    missing: [{ field: "reqId", label: "所属项目",
      options: [{ value: "P1", label: "支付平台" }] }], draft: {
      action: "create_test_case", reqId: "", projectName: "", title: "退款幂等校验",
      precondition: "", testData: "", priority: "", caseType: "", stage: "",
      caseModuleId: "", caseModuleName: "", caseModuleQuery: "", caseModuleOptions: [], steps: [] } },
  caseCreate: { intent: "create_test_case", requestId: "mock-case-create", draft: {
      action: "create_test_case", reqId: "P1", projectName: "支付平台", title: "退款幂等校验",
      precondition: "已登录且订单已支付", testData: "订单号 A1001", priority: "P1",
      caseType: "functional", stage: "regress", caseModuleId: "", caseModuleName: "",
      caseModuleQuery: "", caseModuleOptions: [{ value: "M1", label: "退款" }],
      steps: [{ action: "调用退款接口", expected: "退款成功且只入账一次" }] } },
  riskCreate: { intent: "save_risk", requestId: "mock-risk-create", draft: {
    action: "save_risk", reqId: "P1", projectName: "支付平台", riskId: "", riskQuery: "",
    riskTitle: "第三方支付渠道灰度延期", riskDescription: "渠道扩容未完成",
    riskProbability: "medium", riskImpact: "high", riskResponse: "提前锁定机器",
    riskReviewDate: "2026-12-08", riskStatus: "open", riskCurrentStatus: "",
    riskCloseNote: "", riskRevision: null, riskCandidates: [] } },
  riskClose: { intent: "save_risk", requestId: "mock-risk-close", draft: {
    action: "save_risk", reqId: "P1", projectName: "支付平台", riskId: "R1", riskQuery: "",
    riskTitle: "对账任务偶发超时", riskDescription: "", riskProbability: "low",
    riskImpact: "medium", riskResponse: "", riskReviewDate: "", riskStatus: "monitoring",
    riskCurrentStatus: "monitoring", riskCloseNote: "", riskRevision: 3, riskCandidates: [] } },
  versionStart: { intent: "version_action", requestId: "mock-vstart", draft: {
    action: "version_action", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionQuery: "", versionCandidates: [],
    versionCurrentStatus: "planned", lifecycleAction: "", versionLifecycleReason: "" } },
  versionClose: { intent: "version_action", requestId: "mock-vclose", draft: {
    action: "version_action", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionQuery: "", versionCandidates: [],
    versionCurrentStatus: "active", lifecycleAction: "close", versionLifecycleReason: "" } },
  branch: { intent: "set_branch_status", requestId: "mock-branch", draft: {
    action: "set_branch_status", reqId: "P1", projectName: "支付平台", branchId: "B1",
    branchQuery: "", branchTitle: "feature/login", branchCandidates: [],
    branchCurrentStatus: "dev", branchStatus: "testing", branchNote: "" } },
  taskCancel: { intent: "task_lifecycle", requestId: "mock-task-cancel", draft: {
    action: "task_lifecycle", reqId: "P1", projectName: "支付平台",
    taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [], currentColumnName: "进行中",
    taskLifecycleAction: "cancel", taskLifecycleReason: "", taskLifecycleNote: "", taskLifecycleForce: false } },
  taskPurge: { intent: "task_lifecycle", requestId: "mock-task-purge", draft: {
    action: "task_lifecycle", reqId: "P1", projectName: "支付平台",
    taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [], currentColumnName: "进行中",
    taskLifecycleAction: "purge", taskLifecycleReason: "", taskLifecycleNote: "", taskLifecycleForce: false } },
  copy: { intent: "copy_task", requestId: "mock-copy", draft: {
    action: "copy_task", reqId: "P1", projectName: "支付平台",
    taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [], currentColumnName: "进行中",
    taskCopyTitle: "" } },
  moveProject: { intent: "move_task_project", requestId: "mock-move-project", draft: {
    action: "move_task_project", reqId: "P1", projectName: "支付平台",
    taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [],
    taskMoveProjectId: "", taskMoveProjectName: "", taskMoveProjectQuery: "退款平台",
    taskMoveProjectOptions: [{ value: "P2", label: "退款平台" }] } },
  subtaskRename: { intent: "subtask_action", requestId: "mock-subtask", draft: {
    action: "subtask_action", reqId: "P1", projectName: "支付平台",
    taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [], currentColumnName: "进行中",
    subtaskAction: "rename", subtaskId: "1", subtaskQuery: "", subtaskTitle: "",
    subtaskCandidates: [{ value: "1", label: "重复回调只入账一次" },
      { value: "2", label: "回调失败自动重试" }] } },
  claimTest: { intent: "claim_test", requestId: "mock-claim", draft: {
    action: "claim_test", reqId: "P1", projectName: "支付平台",
    taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [],
    testClaimAction: "assign", testerUserId: "", testerName: "",
    testerOptions: [{ value: "U2", label: "李四（lisi）" }] } },
  timerStop: { intent: "timer_control", requestId: "mock-timer", draft: {
    action: "timer_control", reqId: "P1", projectName: "支付平台",
    taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [],
    taskTimerRunning: true, timerAction: "stop" } },
  watcherAdd: { intent: "manage_watchers", requestId: "mock-watcher", draft: {
    action: "manage_watchers", watcherTargetType: "task",
    watcherTargetId: "T1", watcherTargetName: "支付回调幂等", watcherTargetQuery: "",
    watcherTargetCandidates: [], watcherAction: "add",
    watcherUserId: "", watcherUserName: "", watcherMemberQuery: "",
    watcherUserOptions: [{ value: "U2", label: "李四（lisi）" }] } },
  taskEstimate: { intent: "update_task", requestId: "mock-estimate", draft: {
    action: "update_task", reqId: "P1", projectName: "支付平台",
    taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [],
    taskEstimateMinutes: 90, taskTestEstimateMinutes: 30 } },
  demandClaim: { intent: "demand_action", requestId: "mock-demand-claim", draft: {
    action: "demand_action", demandId: "D1", demandTitle: "登录页改版", projectName: "支付平台",
    demandStatus: "review", demandStatusName: "待评审", demandAction: "claim_review",
    allowedActions: [{ value: "pass", label: "通过" }, { value: "rej", label: "拒绝" },
      { value: "claim_review", label: "认领评审" }],
    demandHeld: false, demandReviewerName: "", demandCandidateVersionName: "", versions: [] } },
  demandCandidate: { intent: "demand_action", requestId: "mock-demand-candidate", draft: {
    action: "demand_action", demandId: "D1", demandTitle: "登录页改版", projectName: "支付平台",
    demandStatus: "review", demandStatusName: "待评审", demandAction: "candidate",
    allowedActions: [{ value: "candidate", label: "列入候选" }, { value: "uncandidate", label: "移出候选" }],
    demandHeld: false, demandReviewerName: "", demandCandidateVersionName: "v0.9",
    versionId: "V1", versions: [{ value: "V1", label: "1.0 收款" }] } },
  demandHold: { intent: "demand_action", requestId: "mock-demand-hold", draft: {
    action: "demand_action", demandId: "D1", demandTitle: "登录页改版", projectName: "支付平台",
    demandStatus: "plan", demandStatusName: "已排期", demandAction: "hold",
    allowedActions: [{ value: "replan", label: "调期" }, { value: "unplan", label: "取消排期" },
      { value: "hold", label: "冻结" }, { value: "defer", label: "暂缓" }, { value: "cancel", label: "取消" }],
    demandHeld: false, demandReviewerName: "", demandCandidateVersionName: "",
    demandHoldUntil: "", versions: [] } },
  demandDefer: { intent: "demand_action", requestId: "mock-demand-defer", draft: {
    action: "demand_action", demandId: "D1", demandTitle: "登录页改版", projectName: "支付平台",
    demandStatus: "pass", demandStatusName: "已通过", demandAction: "defer",
    allowedActions: [{ value: "unpass", label: "退回待评审" }, { value: "plan", label: "排期" },
      { value: "hold", label: "冻结" }, { value: "defer", label: "暂缓" }, { value: "cancel", label: "取消" }],
    demandHeld: false, demandReviewerName: "", demandCandidateVersionName: "",
    demandDecisionDueDate: "", versions: [] } },
  demandTrashDelete: { intent: "demand_trash", requestId: "mock-demand-trash",
    draft: { action: "demand_trash", demandId: "D1", demandTitle: "登录页改版",
      projectName: "支付平台", demandStatusName: "待评审", demandTrashAction: "delete",
      demandCandidates: [], note: "" } },
  demandTrashRestore: { intent: "demand_trash", requestId: "mock-demand-restore",
    draft: { action: "demand_trash", demandId: "D9", demandTitle: "旧版登录页",
      projectName: "支付平台", demandStatusName: "已取消", demandTrashAction: "undelete",
      demandCandidates: [], note: "" } },
  demandTrashPurge: { intent: "demand_trash", requestId: "mock-demand-purge",
    draft: { action: "demand_trash", demandId: "D9", demandTitle: "旧版登录页",
      projectName: "支付平台", demandStatusName: "已取消", demandTrashAction: "purge",
      demandCandidates: [], note: "" } },
  demandDocDetach: { intent: "manage_demand_docs", requestId: "mock-demand-doc-detach",
    draft: { action: "manage_demand_docs", demandId: "D1", demandTitle: "登录页改版",
      projectName: "支付平台", demandStatusName: "待评审", demandDocAction: "detach",
      docId: "R1", docTitle: "登录页方案", docCandidates: [], demandCandidates: [] } },
  demandDocAttach: { intent: "manage_demand_docs", requestId: "mock-demand-doc-attach",
    draft: { action: "manage_demand_docs", demandId: "D1", demandTitle: "登录页改版",
      projectName: "支付平台", demandStatusName: "待评审", demandDocAction: "attach",
      docId: "", docTitle: "", demandCandidates: [],
      docCandidates: [{ value: "R2", label: "支付回调说明" }] } },
  demandOrderLast: { intent: "reorder_demand", requestId: "mock-demand-order-last",
    draft: { action: "reorder_demand", demandId: "D1", demandTitle: "登录页改版",
      projectName: "支付平台", demandStatusName: "已排期", demandCandidates: [],
      demandOrderPosition: "last", demandOrderAnchorId: "", demandOrderAnchorTitle: "",
      demandOrderAnchorCandidates: [], demandOrderAnchorQuery: "" } },
  demandOrderBefore: { intent: "reorder_demand", requestId: "mock-demand-order-before",
    draft: { action: "reorder_demand", demandId: "D1", demandTitle: "登录页改版",
      projectName: "支付平台", demandStatusName: "已排期", demandCandidates: [],
      demandOrderPosition: "before", demandOrderAnchorId: "", demandOrderAnchorTitle: "",
      demandOrderAnchorCandidates: [{ value: "D2", label: "退款对账" }],
      demandOrderAnchorQuery: "" } },
  taskCommentEdit: { intent: "manage_comment", requestId: "mock-comment-edit",
    draft: { action: "manage_comment", commentTargetType: "task",
      taskId: "T1", taskTitle: "支付回调幂等", taskCandidates: [],
      commentAction: "edit", commentId: "501",
      commentCandidates: [{ value: "501", label: "请确认下这一版的按钮文案" }],
      commentQuery: "", commentContent: "已按意见更新按钮文案" } },
  demandCommentToTask: { intent: "manage_comment", requestId: "mock-comment-to-task",
    draft: { action: "manage_comment", commentTargetType: "demand",
      demandId: "D1", demandTitle: "登录页改版", demandCandidates: [],
      commentAction: "to_task", commentId: "CM1",
      commentCandidates: [{ value: "CM1", label: "按钮文案要改成提交" }],
      commentQuery: "", commentContent: "" } },
  docBody: { intent: "update_doc_body", requestId: "mock-doc-body", draft: {
    action: "update_doc_body", reqId: "P1", projectName: "支付平台", docId: "D1",
    docTitle: "支付回调说明", docCurrentStatus: "active", docPublished: true,
    docBodyMode: "replace", content: "## 回调重试\n最多重试 3 次" } },
  docPublish: { intent: "manage_doc", requestId: "mock-doc-publish", draft: {
    action: "manage_doc", docId: "D1", docTitle: "支付回调说明", reqId: "P1",
    projectName: "支付平台", docCurrentStatus: "draft", docPublished: false,
    docAction: "publish", docCandidates: [], docTrashed: false,
    docMoveProjectOptions: [], docHistoryCandidates: [], docOrderAnchorCandidates: [] } },
  docReorder: { intent: "manage_doc", requestId: "mock-doc-reorder", draft: {
    action: "manage_doc", docId: "D1", docTitle: "支付回调说明", reqId: "P1",
    projectName: "支付平台", docCurrentStatus: "active", docPublished: true,
    docAction: "reorder", docCandidates: [], docTrashed: false,
    docOrderPosition: "before", docOrderAnchorId: "", docOrderAnchorQuery: "",
    docOrderAnchorCandidates: [{ value: "D2", label: "接口说明" }],
    docMoveProjectOptions: [], docHistoryCandidates: [] } },
  docShareCreate: { intent: "manage_doc_share", requestId: "mock-doc-share", draft: {
    action: "manage_doc_share", docId: "D1", docTitle: "支付回调说明", reqId: "P1",
    projectName: "支付平台", docCandidates: [], shareAction: "create",
    shareDays: null, shareAllowCopy: null, shareWatermark: "", shareMaxVisits: null,
    shareNotifyScope: "", shareUserIds: [], shareUserNames: [], shareUserOptions: [],
    shareNote: "", shareActive: false } },
  docShareNotify: { intent: "manage_doc_share", requestId: "mock-doc-share-notify", draft: {
    action: "manage_doc_share", docId: "D1", docTitle: "支付回调说明", reqId: "P1",
    projectName: "支付平台", docCandidates: [], shareAction: "notify",
    shareNotifyScope: "users", shareUserIds: [], shareUserNames: [],
    shareUserOptions: [{ value: "U2", label: "李四（lisi）" }], shareNote: "", shareActive: true } },
  docCommentCreate: { intent: "manage_doc_comments", requestId: "mock-doc-comment", draft: {
    action: "manage_doc_comments", docId: "D1", docTitle: "支付回调说明", reqId: "P1",
    projectName: "支付平台", docCandidates: [], docCommentAction: "create",
    docCommentId: "", docCommentQuery: "", docCommentContent: "",
    docEmoji: "", docCommentCandidates: [], docMentionUserIds: [], docMentionNames: [],
    docMentionOptions: [{ value: "U2", label: "李四（lisi）" }] } },
  docCommentReact: { intent: "manage_doc_comments", requestId: "mock-doc-react", draft: {
    action: "manage_doc_comments", docId: "D1", docTitle: "支付回调说明", reqId: "P1",
    projectName: "支付平台", docCandidates: [], docCommentAction: "react",
    docCommentId: "C1", docCommentQuery: "",
    docCommentCandidates: [{ value: "C1", label: "李四：这里要补重试说明" }],
    docCommentContent: "", docEmoji: "", docMentionUserIds: [], docMentionNames: [],
    docMentionOptions: [] } },
  docCategoryCreate: { intent: "manage_doc_category", requestId: "mock-doc-cat", draft: {
    action: "manage_doc_category", reqId: "P1", projectName: "支付平台",
    docCategoryAction: "create", docCategoryTargetId: "", docCategoryTargetName: "",
    docCategoryNameValue: "", docCategoryParentId: "", docCategoryParentQuery: "",
    docCategoryParentOptions: [{ value: "CAT1", label: "基础能力" }],
    docCategoryVisibility: "", docCategoryMemberIds: [],
    docCategoryMemberOptions: [{ value: "U2", label: "李四（lisi）" }],
    docCategoryQuery: "", docCategoryOptions: [] } },
  docCategoryVisibility: { intent: "manage_doc_category", requestId: "mock-doc-cat-vis", draft: {
    action: "manage_doc_category", reqId: "P1", projectName: "支付平台",
    docCategoryAction: "visibility", docCategoryTargetId: "", docCategoryTargetName: "",
    docCategoryNameValue: "", docCategoryParentId: "", docCategoryParentQuery: "",
    docCategoryParentOptions: [],
    docCategoryOptions: [{ value: "CAT2", label: "接口设计" }],
    docCategoryVisibility: "", docCategoryMemberIds: [],
    docCategoryMemberOptions: [{ value: "U2", label: "李四（lisi）" }],
    docCategoryQuery: "" } },
  docTemplateSave: { intent: "manage_doc_template", requestId: "mock-doc-tpl", draft: {
    action: "manage_doc_template", docTemplateAction: "save", docTemplateId: "",
    docTemplateName: "技术方案骨架", docTemplateQuery: "", docTemplateType: "technical",
    docTemplateFormat: "markdown", docTemplateContent: "", docTemplateCandidates: [] } },
  docTemplateDelete: { intent: "manage_doc_template", requestId: "mock-doc-tpl-del", draft: {
    action: "manage_doc_template", docTemplateAction: "delete", docTemplateId: "",
    docTemplateName: "", docTemplateQuery: "",
    docTemplateCandidates: [{ value: "TP1", label: "技术方案骨架" }] } },
  caseBatchDelete: { intent: "manage_test_case", requestId: "mock-case-del", draft: {
    action: "manage_test_case", reqId: "P1", projectName: "支付平台",
    caseAction: "batch_delete", caseTargetIds: ["C1", "C2"],
    caseTargetTitles: ["登录页校验", "支付回调"],
    caseCandidates: [], caseUnmatchedQueries: [], caseModuleOptions: [] } },
  planBatchStatus: { intent: "manage_test_plan", requestId: "mock-plan-status", draft: {
    action: "manage_test_plan", reqId: "P1", projectName: "支付平台",
    planAction: "batch_status", planTargetIds: ["TP1", "TP2"],
    planTargetTitles: ["回归测试", "冒烟测试"], planCandidates: [],
    planUnmatchedQueries: [], planBatchStatus: "done", planBatchReason: "" } },
  planBatchVersion: { intent: "manage_test_plan", requestId: "mock-plan-version", draft: {
    action: "manage_test_plan", reqId: "P1", projectName: "支付平台",
    planAction: "batch_version", planTargetIds: ["TP1"], planTargetTitles: ["回归测试"],
    planCandidates: [], planUnmatchedQueries: [], planBatchVersionId: "",
    planBatchVersionQuery: "", planBatchVersionOptions: [{ value: "V1", label: "1.0 收款" }] } },
  caseSetCreate: { intent: "manage_case_set", requestId: "mock-caseset-create", draft: {
    action: "manage_case_set", reqId: "P1", projectName: "支付平台",
    caseSetAction: "create", caseSetName: "支付冒烟集", caseSetKind: "manual",
    caseSetVisibility: "members", caseSetMemberIds: [],
    caseSetMemberOptions: [{ value: "U2", label: "李四（lisi）" }],
    caseSetParentOptions: [], caseSetCandidates: [], caseSetParentId: "",
    caseSetNote: "" } },
  moduleDelete: { intent: "manage_test_module", requestId: "mock-module-del", draft: {
    action: "manage_test_module", reqId: "P1", projectName: "支付平台",
    caseModuleAction: "delete", caseModuleNodeId: "M2", caseModuleNodeName: "支付旧",
    caseModuleOptions: [{ value: "M1", label: "支付" }], caseModuleTargetId: "",
    caseModuleCandidates: [] } },
  caseCommentCreate: { intent: "manage_case_comment", requestId: "mock-case-comment", draft: {
    action: "manage_case_comment", reqId: "P1", projectName: "支付平台",
    caseId: "C1", caseTitle: "登录页校验", caseCommentAction: "create", content: "",
    mentionUserIds: [], mentionNames: [], mentionOptions: [{ value: "U2", label: "李四（lisi）" }] } },
  versionMemberAdd: { intent: "manage_version_member", requestId: "mock-vmember", draft: {
    action: "manage_version_member", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionCurrentStatus: "planned",
    versionMemberAction: "add", versionMemberIds: [], versionMemberNames: [],
    versionMemberAddOptions: [{ value: "U2", label: "李四（lisi）" }], versionMemberCurrentCount: 2 } },
  versionCommentCreate: { intent: "manage_version_comment", requestId: "mock-vcomment", draft: {
    action: "manage_version_comment", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionCommentAction: "create", content: "",
    mentionUserIds: [], mentionNames: [], mentionOptions: [{ value: "U2", label: "李四（lisi）" }] } },
  versionDocsLink: { intent: "manage_version_docs", requestId: "mock-vdocs", draft: {
    action: "manage_version_docs", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionDocAction: "link", versionDocId: "",
    versionDocQuery: "验收报告", versionDocCandidates: [{ value: "D1", label: "验收报告" }] } },
  submissionReceive: { intent: "receive_test_submission", requestId: "mock-vsub", draft: {
    action: "receive_test_submission", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", versionSubmissionId: "",
    versionSubmissionOptions: [{ value: "S1", label: "第2轮 · 王五 · 2 人待接收",
      round: 2, recipientCount: 3, receivedCount: 1 }] } },
  deliveryShare: { intent: "manage_delivery_note", requestId: "mock-dln", draft: {
    action: "manage_delivery_note", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", deliveryNoteAction: "share", deliveryNoteTone: "customer",
    deliveryNoteSnapshotOptions: [{ value: "SN1", label: "DN-001 · 客户版", docNo: "DN-001" }],
    deliveryNoteSnapshotId: "", deliveryNoteDocNo: "", deliveryShareDays: 7,
    deliveryShareAllowDownload: true, deliveryShareWatermark: "" } },
  planShare: { intent: "manage_release_plan_share", requestId: "mock-rps", draft: {
    action: "manage_release_plan_share", reqId: "P1", projectName: "支付平台", versionId: "V1",
    versionTitle: "1.0 收款", planQuery: "上线计划", planId: "",
    releasePlanCandidates: [{ value: "LP1", label: "上线计划" }], planShareAction: "create" } },
  branchCreate: { intent: "manage_branch", requestId: "mock-mb-create", draft: {
    action: "manage_branch", branchAction: "create", reqId: "", projectName: "",
    branchId: "", branchQuery: "", branchTitle: "", branchCandidates: [],
    branchName: "feature/login", branchStatus: "testing", branchTargetBranch: "main",
    branchNote: "登录改造", branchDeleteRemote: false, ownerUserId: "", ownerOptions: [] } },
  branchDelete: { intent: "manage_branch", requestId: "mock-mb-delete", draft: {
    action: "manage_branch", branchAction: "delete", reqId: "P1", projectName: "支付平台",
    branchId: "B1", branchQuery: "", branchTitle: "feature/login", branchCandidates: [],
    branchName: "feature/login", branchStatus: "", branchTargetBranch: "",
    branchNote: "", branchDeleteRemote: false, ownerUserId: "", ownerOptions: [] } },
  milestoneReschedule: { intent: "milestone_action", requestId: "mock-mla", draft: {
    action: "milestone_action", reqId: "P1", projectName: "支付平台",
    milestoneId: "M1", milestoneName: "1.2 发布", milestoneQuery: "", milestoneCandidates: [],
    milestoneCurrentStatusName: "进行中", milestoneTargetDate: "2026-12-20",
    milestoneAction: "reschedule", milestoneReason: "接口延期", note: "" } },
  deleteRisk: { intent: "delete_risk", requestId: "mock-risk-delete", draft: {
    action: "delete_risk", reqId: "P1", projectName: "支付平台",
    riskId: "R1", riskQuery: "", riskTitle: "上线窗口冲突", riskCurrentStatus: "open",
    riskCandidates: [] } },
  categoryDelete: { intent: "manage_category", requestId: "mock-mc-delete", draft: {
    action: "manage_category", reqId: "P1", projectName: "支付平台",
    categoryAction: "delete", categoryTargetId: "C1", categoryTargetName: "前端",
    categoryTargetOptions: [], categoryMoveTargetId: "C2", categoryMoveTargetName: "后端",
    categoryMoveTargetOptions: [{ value: "C2", label: "后端" }],
    categoryOrderPosition: "", categoryOrderAnchorId: "", categoryOrderAnchorOptions: [],
    categorySiblingCount: 2 } },
  categoryReorder: { intent: "manage_category", requestId: "mock-mc-order", draft: {
    action: "manage_category", reqId: "P1", projectName: "支付平台",
    categoryAction: "reorder", categoryTargetId: "C1", categoryTargetName: "前端",
    categoryTargetOptions: [], categoryMoveTargetOptions: [],
    categoryOrderPosition: "after", categoryOrderAnchorId: "C2",
    categoryOrderAnchorName: "后端", categoryOrderAnchorOptions: [{ value: "C2", label: "后端" }],
    categorySiblingCount: 2 } },
  dependencyUpdate: { intent: "manage_dependency", requestId: "mock-mdep-update", draft: {
    action: "manage_dependency", reqId: "P1", projectName: "支付平台",
    taskId: "K1", taskTitle: "支付回调重试", taskCandidates: [],
    dependsOnTaskId: "K2", dependsOnTaskTitle: "支付网关升级",
    dependencyAction: "update", dependencyId: "DEP1", dependencyType: "SS", lagDays: 3,
    dependencyCurrentType: "FS", dependencyCurrentLagDays: 0 } },
  dependencyDelete: { intent: "manage_dependency", requestId: "mock-mdep-delete", draft: {
    action: "manage_dependency", reqId: "P1", projectName: "支付平台",
    taskId: "K1", taskTitle: "支付回调重试", taskCandidates: [],
    dependsOnTaskId: "K2", dependsOnTaskTitle: "支付网关升级",
    dependencyAction: "delete", dependencyId: "DEP1",
    dependencyCurrentType: "FS", dependencyCurrentLagDays: 0 } },
  projectCreate: { intent: "manage_project", requestId: "mock-pj-create", draft: {
    action: "manage_project", projectAction: "create",
    projectId: "", projectQuery: "", projectTitle: "", projectCandidates: [],
    projectNameValue: "增长实验平台", projectDescription: "承接增长实验", projectObjective: "提升转化",
    projectOwnerUserId: "", ownerUserId: "U1", ownerName: "孔祥金",
    ownerOptions: [{ value: "U1", label: "孔祥金（admin）" }],
    projectStatus: "active", projectTemplate: "standard",
    projectSetId: "PS1", projectSetName: "增长项目集", projectSetQuery: "",
    projectSetOptions: [{ value: "PS1", label: "增长项目集" }],
    projectPlannedStart: "2027-01-05", projectPlannedEnd: "2027-02-01",
    projectArchived: false, projectDeleteConfirm: "", projectOrderPosition: "",
    projectOrderAnchorId: "", projectOrderAnchorName: "", projectOrderAnchorCandidates: [],
    projectFirstReleaseDate: "" } },
  projectDelete: { intent: "manage_project", requestId: "mock-pj-delete", draft: {
    action: "manage_project", projectAction: "delete",
    projectId: "P1", projectQuery: "", projectTitle: "支付平台", projectCandidates: [],
    projectNameValue: "", projectArchived: false, projectDeleteConfirm: "",
    projectSetOptions: [], projectOrderAnchorCandidates: [] } },
  projectArchive: { intent: "manage_project", requestId: "mock-pj-archive", draft: {
    action: "manage_project", projectAction: "archive",
    projectId: "P1", projectQuery: "", projectTitle: "支付平台", projectCandidates: [],
    projectNameValue: "", projectArchived: false, projectDeleteConfirm: "",
    projectSetOptions: [], projectOrderAnchorCandidates: [] } },
  projectReorder: { intent: "manage_project", requestId: "mock-pj-order", draft: {
    action: "manage_project", projectAction: "reorder",
    projectId: "P1", projectQuery: "", projectTitle: "支付平台", projectCandidates: [],
    projectNameValue: "", projectArchived: false, projectDeleteConfirm: "",
    projectOrderPosition: "after", projectOrderAnchorId: "P2",
    projectOrderAnchorName: "对账平台",
    projectOrderAnchorCandidates: [{ value: "P2", label: "对账平台" }],
    projectSetOptions: [] } },
  projectSetCreate: { intent: "manage_project_set", requestId: "mock-pset-create", draft: {
    action: "manage_project_set", setAction: "create", setId: "", setQuery: "", setName: "",
    setNameValue: "增长项目集", setDescription: "承接增长实验", setColor: "#336699",
    setStatus: "active", setPlannedStart: "2026-03-01", setPlannedEnd: "2026-06-30",
    setOwnerUserId: "", ownerUserId: "", ownerOptions: [], setCandidates: [],
    setOrderPosition: "", setOrderAnchorId: "", setOrderAnchorName: "",
    setOrderAnchorCandidates: [] } },
  projectSetDelete: { intent: "manage_project_set", requestId: "mock-pset-delete", draft: {
    action: "manage_project_set", setAction: "delete", setId: "PS1", setQuery: "",
    setName: "增长项目集", setNameValue: "", setColor: "", setStatus: "",
    setCandidates: [], setOrderPosition: "", setOrderAnchorId: "",
    setOrderAnchorName: "", setOrderAnchorCandidates: [], ownerOptions: [] } },
  projectSetReorder: { intent: "manage_project_set", requestId: "mock-pset-order", draft: {
    action: "manage_project_set", setAction: "reorder", setId: "PS1", setQuery: "",
    setName: "增长项目集", setNameValue: "", setStatus: "",
    setOrderPosition: "before", setOrderAnchorId: "PS2", setOrderAnchorName: "基础项目集",
    setOrderAnchorCandidates: [{ value: "PS2", label: "基础项目集" }],
    setCandidates: [], ownerOptions: [] } },
  columnCreate: { intent: "manage_column", requestId: "mock-col-create", draft: {
    action: "manage_column", columnAction: "create", columnId: "", columnQuery: "",
    columnCurrentName: "", columnCandidates: [], columnNameValue: "待验收",
    columnColor: "#112233", columnRule: "normal",
    columnOrderPosition: "", columnOrderAnchorId: "", columnOrderAnchorName: "",
    columnOrderAnchorCandidates: [] } },
  transitionSave: { intent: "manage_transition", requestId: "mock-tr-save", draft: {
    action: "manage_transition", transitionAction: "save",
    transitionFromId: "C1", transitionFromName: "待办",
    transitionToId: "C2", transitionToName: "进行中", transitionRule: "reason",
    transitionFromOptions: [{ value: "C1", label: "待办" }, { value: "C2", label: "进行中" }],
    transitionToOptions: [{ value: "C1", label: "待办" }, { value: "C2", label: "进行中" }] } },
  memberRole: { intent: "manage_member", requestId: "mock-mem-role", draft: {
    action: "manage_member", memberAction: "role", memberActionName: "调整空间角色",
    memberUserId: "U1", memberQuery: "张三", memberName: "张三", memberUsername: "zhangsan",
    memberCurrentRole: "member", memberSelf: false, memberCandidates: [], memberOptions: [],
    memberUserIds: [], memberNames: [], memberUnresolvedQueries: [], memberRole: "admin",
    memberCompany: null, memberJobTitle: null, memberDepartment: null, memberDeleteConfirm: "" } },
  memberDepartmentBatch: { intent: "manage_member", requestId: "mock-mem-dept", draft: {
    action: "manage_member", memberAction: "department", memberActionName: "修改部门",
    memberUserId: "", memberQuery: "", memberName: "", memberUsername: "",
    memberCurrentRole: "", memberSelf: false, memberCandidates: [], memberOptions: [],
    memberUserIds: ["U1", "U2"], memberNames: ["张三", "李四"], memberUnresolvedQueries: [],
    memberRole: null, memberCompany: null, memberJobTitle: null, memberDepartment: "研发",
    memberDeleteConfirm: "" } },
  memberRemove: { intent: "manage_member", requestId: "mock-mem-remove", draft: {
    action: "manage_member", memberAction: "remove", memberActionName: "移出空间",
    memberUserId: "U1", memberQuery: "张三", memberName: "张三", memberUsername: "zhangsan",
    memberCurrentRole: "member", memberSelf: false, memberCandidates: [], memberOptions: [],
    memberUserIds: [], memberNames: [], memberUnresolvedQueries: [], memberRole: null,
    memberCompany: null, memberJobTitle: null, memberDepartment: null, memberDeleteConfirm: "" } },
  inviteCreate: { intent: "manage_invite", requestId: "mock-inv-create", draft: {
    action: "manage_invite", inviteAction: "create", inviteActionName: "生成邀请链接",
    inviteEmail: "a@b.com", inviteQuery: "", inviteTargetId: "", inviteTargetName: "",
    inviteCandidates: [], inviteGrantProjectIds: ["P1", "P2"],
    inviteGrantProjectNames: ["支付", "营销"], inviteGrantAccesses: ["read", "write"],
    inviteGrantProjectOptions: [{ value: "P1", label: "支付" }, { value: "P2", label: "营销" }],
    inviteUnresolvedGrants: [] } },
  inviteRevoke: { intent: "manage_invite", requestId: "mock-inv-revoke", draft: {
    action: "manage_invite", inviteAction: "revoke", inviteActionName: "撤销邀请链接",
    inviteEmail: "", inviteQuery: "alice@", inviteTargetId: "", inviteTargetName: "",
    inviteCandidates: [{ value: "ABCD2345", label: "a***@example.com · 待加入" }],
    inviteGrantProjectIds: [], inviteGrantProjectNames: [], inviteGrantAccesses: [],
    inviteGrantProjectOptions: [], inviteUnresolvedGrants: [] } },
  spaceRename: { intent: "manage_space", requestId: "mock-space-rename", draft: {
    action: "manage_space", spaceAction: "rename", spaceActionName: "修改空间名称",
    spaceName: "支付平台", spaceCurrentName: "支付空间", spaceDeleteConfirm: "",
    spacePersonal: false, spaceSoleOwner: false } },
  spaceDelete: { intent: "manage_space", requestId: "mock-space-delete", draft: {
    action: "manage_space", spaceAction: "delete", spaceActionName: "删除空间",
    spaceName: "", spaceCurrentName: "支付空间", spaceDeleteConfirm: "",
    spacePersonal: false, spaceSoleOwner: false } },
  policyRelease: { intent: "manage_policy", requestId: "mock-pol-release", draft: {
    action: "manage_policy", policyAction: "release_access", policyActionName: "发布维护权限",
    policyScopeOptions: [
      { value: "owner", label: "空间主" },
      { value: "admin", label: "管理员" },
      { value: "project_owner", label: "项目负责人" },
      { value: "project_write", label: "项目可写成员" }
    ],
    policyScopes: ["owner", "admin"], policyCurrentScopes: ["owner"], policyUnresolvedScopes: [],
    policyTierOptions: [], policyCapOptions: [], policyWriteCaps: [], policyTestCaps: [],
    policyLabelKindOptions: [], policyLabelKind: "", policyLabelAction: "", policyLabelValues: [],
    policyLabelCurrentValues: [] } },
  policyAccess: { intent: "manage_policy", requestId: "mock-pol-access", draft: {
    action: "manage_policy", policyAction: "access_policy", policyActionName: "档位能力配置",
    policyTier: "write",
    policyTierOptions: [{ value: "write", label: "可参与" }, { value: "test", label: "可测试" }],
    policyCapOptions: [
      { value: "edit_workitem", label: "编辑工作项" },
      { value: "manage_project", label: "维护项目资料" },
      { value: "manage_case", label: "维护测试用例" },
      { value: "execute_case", label: "执行用例" },
      { value: "manage_test_plan", label: "维护测试计划" },
      { value: "file_defect", label: "提交缺陷" },
      { value: "claim_test", label: "认领测试" }
    ],
    policyWriteCaps: ["edit_workitem", "manage_project"], policyTestCaps: ["execute_case"],
    policyCurrentWriteCaps: ["edit_workitem", "manage_project"],
    policyCurrentTestCaps: ["execute_case"], policyUnresolvedCaps: [],
    policyScopeOptions: [], policyScopes: [], policyCurrentScopes: [], policyUnresolvedScopes: [],
    policyLabelKindOptions: [], policyLabelKind: "", policyLabelAction: "", policyLabelValues: [],
    policyLabelCurrentValues: [] } },
  policyLabelAdd: { intent: "manage_policy", requestId: "mock-pol-label-add", draft: {
    action: "manage_policy", policyAction: "member_labels", policyActionName: "成员标签字典",
    policyLabelKindOptions: [{ value: "role", label: "职能" }, { value: "company", label: "公司" },
      { value: "department", label: "部门" }],
    policyLabelKind: "role", policyLabelAction: "add",
    policyLabelValues: [], policyLabelCurrentValues: ["架构师", "技术总监"],
    policyScopeOptions: [], policyScopes: [], policyCurrentScopes: [], policyUnresolvedScopes: [],
    policyTierOptions: [], policyCapOptions: [], policyWriteCaps: [], policyTestCaps: [] } },
  policyLabelRemove: { intent: "manage_policy", requestId: "mock-pol-label-rm", draft: {
    action: "manage_policy", policyAction: "member_labels", policyActionName: "成员标签字典",
    policyLabelKindOptions: [{ value: "role", label: "职能" }, { value: "company", label: "公司" },
      { value: "department", label: "部门" }],
    policyLabelKind: "company", policyLabelAction: "remove",
    policyLabelValues: ["外包"], policyLabelCurrentValues: ["外包", "合作伙伴"],
    policyScopeOptions: [], policyScopes: [], policyCurrentScopes: [], policyUnresolvedScopes: [],
    policyTierOptions: [], policyCapOptions: [], policyWriteCaps: [], policyTestCaps: [] } },
  profile: { intent: "manage_profile", requestId: "mock-profile", draft: {
    action: "manage_profile", profileDisplayName: "孔祥金", profileCurrentDisplayName: "孔祥金",
    profileEmail: null, profileCurrentEmail: "kong@example.com" } },
  profileClear: { intent: "manage_profile", requestId: "mock-profile-clear", draft: {
    action: "manage_profile", profileDisplayName: "孔祥金", profileCurrentDisplayName: "孔祥金",
    profileEmail: "", profileCurrentEmail: "kong@example.com" } },
  notifyPref: { intent: "manage_notification_prefs", requestId: "mock-np", draft: {
    action: "manage_notification_prefs",
    notifyPrefEventOptions: [{ value: "task_assigned", label: "工作项指派给我" },
      { value: "daily_digest", label: "每日汇总" }],
    notifyPrefEventType: "task_assigned", notifyPrefEventName: "工作项指派给我",
    notifyPrefInApp: true, notifyPrefEmail: false, notifyPrefWecom: true,
    notifyPrefCurrentInApp: false, notifyPrefCurrentEmail: false, notifyPrefCurrentWecom: true } },
  notifyPrefScheduled: { intent: "manage_notification_prefs", requestId: "mock-np-scheduled", draft: {
    action: "manage_notification_prefs",
    notifyPrefEventOptions: [{ value: "scheduled_reminder", label: "定时提醒" }],
    notifyPrefEventType: "scheduled_reminder", notifyPrefEventName: "定时提醒",
    notifyPrefInApp: true, notifyPrefEmail: false, notifyPrefWecom: null,
    notifyPrefCurrentInApp: true, notifyPrefCurrentEmail: false, notifyPrefCurrentWecom: null } },
  workHours: { intent: "manage_work_hours", requestId: "mock-work-hours", draft: {
    action: "manage_work_hours", workStartHour: 9, workEndHour: 18, workMaxHours: 8,
    workCurrentStartHour: 9, workCurrentEndHour: 18, workCurrentMaxHours: 8 } },
  automationRules: { intent: "manage_automation", requestId: "mock-auto-rules", draft: {
    action: "manage_automation", automationAction: "rules", automationActionName: "自动化规则",
    automationRuleOptions: [{ value: "overdue_reminder", label: "逾期提醒" },
      { value: "daily_digest", label: "每日汇总" }],
    automationRules: { overdue_reminder: true, daily_digest: true },
    automationCurrentRules: { overdue_reminder: true, daily_digest: false },
    automationOverdueDays: 5, automationCurrentOverdueDays: 3 } },
  automationReport: { intent: "manage_automation", requestId: "mock-auto-report", draft: {
    action: "manage_automation", automationAction: "report", automationActionName: "报告订阅",
    reportType: "weekly", reportTypeName: "周报",
    reportTypeOptions: [{ value: "weekly", label: "周报" }, { value: "version", label: "版本报告" }],
    reportEnabled: false, reportCurrentEnabled: true,
    reportChannels: "inapp", reportCurrentChannels: "inapp",
    reportWeekday: 5, reportCurrentWeekday: 5, reportSendHour: 17, reportCurrentSendHour: 17,
    reportMailEnabled: false } },
  automationSendVersion: { intent: "manage_automation", requestId: "mock-auto-send", draft: {
    action: "manage_automation", automationAction: "report_send", automationActionName: "立即发送报告",
    reportType: "version", reportTypeName: "版本报告",
    reportTypeOptions: [{ value: "weekly", label: "周报" }, { value: "version", label: "版本报告" }],
    reportVersionId: "", reportVersionTitle: "",
    reportVersionCandidates: [{ value: "V1", label: "1.0 收款" }],
    reportMailEnabled: true } },
  nudge: { intent: "manager_nudge", requestId: "mock-nudge", draft: {
    action: "manager_nudge",
    nudgeTaskIds: ["T1"], nudgeTaskTitles: ["支付回调重试"],
    nudgeQueries: ["对账导出"], nudgeUnresolvedQueries: ["对账导出"],
    nudgeCandidates: [{ value: "T2", label: "对账导出（李四）" }],
    nudgeOverdueCount: 3, nudgeAll: false } },
  notify: { intent: "manage_notify", requestId: "mock-notify", draft: {
    action: "manage_notify",
    notifyEnabled: false, notifyCurrentEnabled: true,
    notifyInAppEnabled: true, notifyCurrentInAppEnabled: true,
    notifyChannel: "webhook", notifyCurrentChannel: "webhook",
    notifyChannelOptions: [{ value: "webhook", label: "企业微信机器人" },
      { value: "serverchan", label: "Server酱" }, { value: "pushplus", label: "PushPlus" }],
    notifyConfigured: false } },
  ganttShareCreate: { intent: "manage_gantt_share", requestId: "mock-gshare-create", draft: {
    action: "manage_gantt_share", ganttShareAction: "create", ganttShareActionName: "生成分享链接",
    ganttShareActive: false, ganttShareExpiresAt: "", ganttShareUrl: "" } },
  ganttShareRevoke: { intent: "manage_gantt_share", requestId: "mock-gshare-revoke", draft: {
    action: "manage_gantt_share", ganttShareAction: "revoke", ganttShareActionName: "停止分享",
    ganttShareActive: true, ganttShareExpiresAt: "2026-12-31T00:00",
    ganttShareUrl: "share.html?token=abc123" } },
  riskFromTask: { intent: "risk_from_task", requestId: "mock-rft", draft: {
    action: "risk_from_task", taskId: "T1", taskTitle: "支付回调重试", reqId: "P1",
    projectName: "支付平台", taskQuery: "支付回调", riskKind: "blocked", riskKindName: "阻塞" } },
  riskFromTaskPick: { intent: "risk_from_task", requestId: "mock-rft-pick", draft: {
    action: "risk_from_task", taskQuery: "对账", riskKind: "overdue", riskKindName: "逾期",
    taskCandidates: [{ value: "T2", label: "对账导出" }] } },
  ganttBaselineClear: { intent: "manage_gantt_baseline", requestId: "mock-gb-clear", draft: {
    action: "manage_gantt_baseline", baselineAction: "clear", baselineActionName: "清除基线",
    baselineCount: 0, baselineAt: "" } },
  ganttBaselineCapture: { intent: "manage_gantt_baseline", requestId: "mock-gb-capture", draft: {
    action: "manage_gantt_baseline", baselineAction: "capture", baselineActionName: "按当前计划重拍基线",
    baselineCount: 12, baselineAt: "2026-12-01T10:00" } },
  branchOutcomeCancel: { intent: "branch_outcome", requestId: "mock-bo-cancel", draft: {
    action: "branch_outcome", reqId: "P1", projectName: "支付平台",
    branchOutcome: "canceled", branchOutcomeName: "已取消",
    branchOutcomeIds: ["B1"], branchOutcomeTitles: ["feat/login"],
    branchQueries: ["feat/login"], branchUnmatchedQueries: [], branchOutcomeCandidates: [],
    branchOutcomeReason: "", branchOutcomeNote: "" } },
  releasePrepNotify: { intent: "manage_release_prep", requestId: "mock-prep-notify", draft: {
    action: "manage_release_prep", reqId: "P1", projectName: "支付平台",
    releasePlanId: "RP1", releasePlanName: "1.2 回归发布",
    prepAction: "notify", prepActionName: "推送提醒", prepScope: "all", prepOnlyUnconfirmed: false,
    prepChannels: ["in_app", "email"], prepRecipientCount: 5, prepUnconfirmedCount: 3,
    prepEmailAvailable: true, prepMineTotal: 0, prepMinePending: 0,
    prepTaskCandidates: [], prepTaskId: "", prepTaskTitle: "" } },
  releasePrepCheck: { intent: "manage_release_prep", requestId: "mock-prep-check", draft: {
    action: "manage_release_prep", reqId: "P1", projectName: "支付平台",
    releasePlanId: "RP1", releasePlanName: "1.2 回归发布",
    prepAction: "check", prepActionName: "确认工作项", prepScope: "all",
    prepOnlyUnconfirmed: false, prepChannels: [],
    prepTaskCandidates: [{ value: "T1", label: "支付回调重试" }], prepTaskId: "", prepTaskTitle: "",
    prepState: "", prepMineTotal: 3, prepMinePending: 2, prepReceiptState: "pending" } },
  priorityUpdate: { intent: "manage_priorities", requestId: "mock-pri-update", draft: {
    action: "manage_priorities", priorityAction: "update", priorityActionName: "调整显示名或颜色",
    priorityCode: "P0", priorityName: "紧急", priorityColor: "#C4453C",
    priorityCurrentName: "紧急", priorityCurrentColor: "#C4453C",
    priorityRows: [{ value: "P0", label: "P0 紧急" }, { value: "P1", label: "P1 高" }] } },
  priorityReset: { intent: "manage_priorities", requestId: "mock-pri-reset", draft: {
    action: "manage_priorities", priorityAction: "reset", priorityActionName: "恢复内置默认",
    priorityRows: [{ value: "P0", label: "P0 紧急" }] } },
  catchupDecision: { intent: "manage_catchup", requestId: "mock-cu-decision", draft: {
    action: "manage_catchup", catchupAction: "decision", catchupActionName: "处理一条工作项或风险",
    catchupWeek: "2026-12-07", catchupWeekStart: "2026-12-07", catchupWeekEnd: "2026-12-11",
    catchupStatus: "draft", catchupStatusLabel: "进行中", catchupPendingCount: 2, catchupTotalCount: 3,
    catchupDraftOptions: [{ value: "task:K1", label: "工作项 · 登录页联调" },
      { value: "risk:blocked:K1", label: "风险 · 登录页阻塞" }],
    catchupDraftKey: "", catchupKind: "", catchupDecision: "", catchupAnswer: "",
    catchupUnmatchedQueries: [], catchupTimeCells: [], catchupTimeLabels: [] } },
  catchupSubmit: { intent: "manage_catchup", requestId: "mock-cu-submit", draft: {
    action: "manage_catchup", catchupAction: "submit", catchupActionName: "提交本周补记",
    catchupWeek: "2026-12-07", catchupWeekStart: "2026-12-07", catchupWeekEnd: "2026-12-11",
    catchupStatus: "draft", catchupStatusLabel: "进行中", catchupPendingCount: 1, catchupTotalCount: 3,
    catchupDraftOptions: [] } }
});

const chrome = findChrome();
const port = Number(process.env.E2E_PORT || 9474);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ai-write-cards-"));
const chromeProc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
const assert = (condition, message) => {
  if(condition) console.log("  PASS " + message);
  else { failed++; console.log("  FAIL " + message); }
};
let call, evaluate, waitFor, cdp;
const shot = async name => {
  await evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(error){} }); return true; })()`);
  const screenshot = await call("Page.captureScreenshot", { format: "png" });
  const output = "/tmp/hg-ai-write-" + name + ".png";
  fs.writeFileSync(output, Buffer.from(screenshot.data, "base64"));
  console.log("  SHOT " + output);
};

try{
  let version = null;
  for(let i = 0; i < 60 && !version; i++){
    try{ version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch(error){ await sleep(250); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for(const domain of ["Page", "Runtime", "Network"]) await cdp.send(`${domain}.enable`, {}, sessionId);
  try{ await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); }catch(error){}
  call = (method, params) => cdp.send(method, params, sessionId);
  evaluate = async expression => {
    const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if(result.exceptionDetails){
      throw new Error("执行失败：" + ((result.exceptionDetails.exception || {}).description || result.exceptionDetails.text));
    }
    return result.result ? result.result.value : undefined;
  };
  waitFor = async (expression, label, timeout = 20000) => {
    const deadline = Date.now() + timeout;
    let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expression); if(last) return last; }catch(error){ last = error.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const click = selector => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if(!el) return false; el.click(); return true; })()`);
  const setValue = (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return false;
    if(el.readOnly) el.readOnly = false;
    const proto = Object.getPrototypeOf(el);
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  const selectValue = (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return false;
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return el.value;
  })()`);
  const selectIndex = (selector, index) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return false;
    el.selectedIndex = ${JSON.stringify(index)};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  const cardText = () => evaluate(`(document.querySelector(".ai-draft-card") || {}).innerText || ""`);
  const confirmText = () => evaluate(`(document.querySelector("[data-ai-confirm]") || {}).textContent || ""`);
  const confirmDisabled = () => evaluate(`!(document.querySelector("[data-ai-confirm]") || {}).disabled === false || !!(document.querySelector("[data-ai-confirm]") || {}).disabled`);
  const lastConfirm = () => evaluate(`window.__aiCards.confirms[window.__aiCards.confirms.length - 1] || null`);
  const sendDraft = async fixture => {
    await evaluate(`window.__aiCards.queue.push(${JSON.stringify(fixture)}); true`);
    await setValue("#aiInput", "请执行：" + fixture.draft.action);
    await evaluate(`document.getElementById("aiForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); true`);
    const selector = JSON.stringify(".ai-draft-card[data-ai-action-kind='" + fixture.draft.action + "']");
    await waitFor(`!!document.querySelector(${selector})`, "卡片 " + fixture.draft.action);
  };

  console.log("助手写操作卡片端到端验证（AI mock，不写业务数据）\n  地址：" + BASE);
  await call("Page.addScriptToEvaluateOnNewDocument", { source: AI_MOCK });
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor(`document.readyState === "complete" && !!document.getElementById("loginForm")`, "登录页");
  await evaluate(`(() => {
    const set = (id, value) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await waitFor(`location.pathname.indexOf("/login") === -1 && document.body && document.body.dataset.view`, "登录完成", 15000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
  await waitFor(`!!document.getElementById("aiFab")`, "AI 悬浮入口");
  await click("#aiFab");
  await waitFor(`!document.getElementById("aiPanel").hidden`, "AI 面板打开");

  const F = fixtures();

  console.log("\n[1] 版本范围：加入 / 移出 / 候选与原因");
  await sendDraft(F.scope);
  assert((await cardText()).includes("待确认的版本范围调整"), "卡片标题为版本范围调整");
  assert((await confirmText()).includes("确认加入版本"), "默认为加入版本");
  assert((await cardText()).includes("支付回调重试"), "展示已解析工作项");
  await selectValue("[data-ai-version-action]", "remove");
  await waitFor(`(document.querySelector("[data-ai-confirm]") || {}).textContent.includes("确认移出版本")`, "切换为移出");
  await selectIndex("[data-ai-vs-task]", 0);
  await setValue("[data-ai-version-reason]", "需求延期到下一版");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 1`, "范围确认提交");
  let payload = await lastConfirm();
  assert(payload.versionId === "V1" && payload.versionAction === "remove", "确认载荷带版本与移出动作");
  assert(Array.isArray(payload.versionTaskIds) && payload.versionTaskIds.indexOf("T1") >= 0
    && payload.versionTaskIds.indexOf("T2") >= 0, "候选选择写入确认载荷");
  assert(payload.note === "需求延期到下一版", "调整原因写入载荷");

  console.log("\n[2] 需求补齐：默认全选、取消勾选生效");
  await sendDraft(F.backfill);
  assert((await cardText()).includes("待确认的需求补齐"), "卡片标题为需求补齐");
  assert((await cardText()).includes("退款对账") && (await cardText()).includes("账单导出"), "列出待补齐工作项");
  await evaluate(`(() => { const rows = document.querySelectorAll("[data-ai-backfill]");
    const el = rows[1]; el.checked = false;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 2`, "补齐确认提交");
  payload = await lastConfirm();
  assert(payload.backfillTaskIds.length === 1 && payload.backfillTaskIds[0] === "T3", "取消勾选的工作项不提交");

  console.log("\n[3] 发布计划：就绪必填、修改字段、已完成不可手工");
  await sendDraft(F.release);
  assert((await cardText()).includes("待确认的发布计划"), "卡片标题为发布计划");
  assert(await evaluate(`[...document.querySelectorAll("[data-ai-rp-status] option")].every(o => o.value !== "completed")`), "状态下拉不提供已完成");
  await setValue("[data-ai-rp-name]", "1.0 灰度发布");
  await selectValue("[data-ai-rp-status]", "draft");
  await selectValue("[data-ai-rp-env]", "staging");
  await selectValue("[data-ai-rp-coverage]", "partial");
  await setValue("[data-ai-rp-at]", "2026-12-06T09:30");
  await setValue("[data-ai-rp-notes]", "先灰度 10%");
  await setValue("[data-ai-rp-risks]", "灰度观察指标");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 3`, "发布计划确认提交");
  payload = await lastConfirm();
  assert(payload.title === "1.0 灰度发布" && payload.releasePlanStatus === "draft", "改过的名称与状态进入载荷");
  assert(payload.environment === "staging" && payload.coverage === "partial", "环境与覆盖率进入载荷");
  assert(payload.plannedAt === "2026-12-06T09:30", "计划发布时间进入载荷");
  assert(payload.notes === "先灰度 10%" && payload.risks === "灰度观察指标", "发布说明与风险进入载荷");
  assert(payload.plannedTaskIds.length === 1 && payload.plannedTaskIds[0] === "T1", "计划任务范围进入载荷");

  await sendDraft(F.releaseCompleted);
  assert((await cardText()).includes("不能手工设置"), "已完成被本地拦截并提示");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "已完成的确认按钮禁用");
  await selectValue("[data-ai-rp-status]", "draft");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "改为草稿后确认可用");
  await click("[data-ai-discard]");
  await waitFor(`!document.querySelector(".ai-draft-card")`, "放弃已完成草稿");

  console.log("\n[4] 测试执行：单条结果 / 转缺陷 / 批量执行");
  await sendDraft(F.runCase);
  assert((await cardText()).includes("待确认的执行结果"), "卡片标题为执行结果");
  assert((await cardText()).includes("逐步结果"), "有步骤的用例展示逐步结果");
  await selectValue("[data-ai-run-status]", "failed");
  await setValue("[data-ai-run-env]", "iOS 18");
  await setValue("[data-ai-run-note]", "验证失败：重复入账");
  await selectValue('[data-ai-step-status][data-ai-step-idx="1"]', "passed");
  await selectValue('[data-ai-step-status][data-ai-step-idx="2"]', "failed");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 4`, "执行结果确认提交");
  payload = await lastConfirm();
  assert(payload.caseId === "C1" && payload.runStatus === "failed", "用例与失败结果进入载荷");
  assert(payload.environment === "iOS 18" && payload.runNote === "验证失败：重复入账", "执行环境与备注进入载荷");
  assert((payload.stepResults || []).length === 2, "逐步结果进入载荷");
  assert(payload.stepResults[1].idx === 2 && payload.stepResults[1].status === "failed", "失败步骤下标与结果进入载荷");
  assert(payload.runStatus === "failed", "逐步结果推导出的总结果为失败");

  await sendDraft(F.defect);
  assert((await cardText()).includes("待确认的缺陷"), "卡片标题为缺陷");
  await setValue("[data-ai-defect-desc]", "重复回调导致两次入账");
  await selectValue("[data-ai-defect-sev]", "critical");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 5`, "缺陷确认提交");
  payload = await lastConfirm();
  assert(payload.caseId === "C1" && payload.severity === "critical", "缺陷严重度进入载荷");
  assert(payload.description === "重复回调导致两次入账", "缺陷描述进入载荷");

  await sendDraft(F.batch);
  assert((await cardText()).includes("待确认的批量执行"), "卡片标题为批量执行");
  await selectValue("[data-ai-run-status]", "blocked");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 6`, "批量执行确认提交");
  payload = await lastConfirm();
  assert(payload.planId === "TP1" && payload.runStatus === "blocked", "计划与阻塞结果进入载荷");
  assert(payload.batchRunKey === "batch-mock", "批量执行凭据进入载荷");

  console.log("\n[5] 用例评审：通过 / 驳回必填意见");
  await sendDraft(F.review);
  assert((await cardText()).includes("待确认的用例评审"), "卡片标题为用例评审");
  await selectValue("[data-ai-review-decision]", "reject");
  await waitFor(`!!document.querySelector("[data-ai-confirm]").disabled`, "驳回未填意见时禁用");
  await setValue("[data-ai-review-note]", "前置条件不完整");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写意见后可提交");
  assert((await confirmText()).includes("确认驳回"), "按钮文案切换为驳回");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 7`, "评审确认提交");
  payload = await lastConfirm();
  assert(payload.reviewDecision === "reject" && payload.note === "前置条件不完整", "结论与意见进入载荷");
  assert(payload.caseIds.length === 2, "批量用例 ID 进入载荷");

  console.log("\n[6] 项目治理：里程碑 / 分类 / 成员授权");
  await sendDraft(F.milestone);
  assert((await cardText()).includes("待确认的里程碑"), "卡片标题为里程碑");
  await setValue("[data-ai-ms-name]", "1.0 封板验收");
  await setValue("[data-ai-ms-date]", "2026-12-12");
  await selectValue("[data-ai-owner]", "U1");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 8`, "里程碑确认提交");
  payload = await lastConfirm();
  assert(payload.reqId === "P1" && payload.title === "1.0 封板验收", "里程碑名称进入载荷");
  assert(payload.targetDate === "2026-12-12" && payload.ownerUserId === "U1", "目标日期与负责人进入载荷");

  await sendDraft(F.category);
  assert((await cardText()).includes("待确认的分类"), "卡片标题为分类");
  await setValue("[data-ai-cat-name]", "交易核心");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 9`, "分类确认提交");
  payload = await lastConfirm();
  assert(payload.title === "交易核心" && payload.reqId === "P1", "分类名称进入载荷");

  await sendDraft(F.grant);
  assert((await cardText()).includes("待确认的项目授权"), "卡片标题为项目授权");
  await selectValue("[data-ai-owner]", "U2");
  await selectValue("[data-ai-grant-access]", "read");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 10`, "授权确认提交");
  payload = await lastConfirm();
  assert(payload.ownerUserId === "U2" && payload.grantAccess === "read", "成员与权限进入载荷");

  console.log("\n[7] 新建文档：类型 / 可见范围 / 指定成员");
  await sendDraft(F.doc);
  assert((await cardText()).includes("待确认的文档"), "卡片标题为文档");
  await selectValue("[data-ai-visibility]", "members");
  await waitFor(`!!document.querySelector('[data-ai-people-multi="doc-members"]')`, "切到指定成员后出现成员按钮");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选成员时禁用");
  await click('[data-ai-people-multi="doc-members"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "指定成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  assert((await evaluate(`(document.querySelector(".people-picker.is-multi [data-pp-count]") || {}).textContent`)) === "已选 1 人", "勾选后浮层计数为 1 人");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择成员后可提交");
  assert((await evaluate(`(document.querySelector('[data-ai-people-multi="doc-members"] .pf-name') || {}).textContent || ""`)).indexOf("李四") >= 0, "成员按钮回显所选姓名");
  await setValue("[data-ai-title]", "支付回调设计");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 11`, "文档确认提交");
  payload = await lastConfirm();
  assert(payload.visibility === "members" && payload.memberIds.length === 1, "可见范围与成员进入载荷");
  assert(payload.title === "支付回调设计" && payload.docType === "technical", "标题与文档类型进入载荷");
  await shot("doc-card");

  console.log("\n[8] 新建测试用例：项目必选 / 字段与步骤");
  await sendDraft(F.caseGate);
  assert((await cardText()).includes("待确认的测试用例"), "卡片标题为测试用例");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选项目时禁用");
  await click("[data-ai-discard]");
  await waitFor(`!document.querySelector(".ai-draft-card")`, "放弃未选项目的草稿");

  await sendDraft(F.caseCreate);
  await selectValue("[data-ai-case-priority]", "P0");
  await selectValue("[data-ai-case-module]", "M1");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 12`, "用例确认提交");
  payload = await lastConfirm();
  assert(payload.reqId === "P1" && payload.title === "退款幂等校验", "项目与标题进入载荷");
  assert(payload.priority === "P0" && payload.caseType === "functional" && payload.stage === "regress", "优先级/类型/阶段进入载荷");
  assert(payload.moduleId === "M1" && Array.isArray(payload.steps) && payload.steps.length === 1, "目录与步骤进入载荷");
  await shot("case-create-card");

  console.log("\n[9] 风险登记：新建 / 关闭必填说明 / 更新回填");
  await sendDraft(F.riskCreate);
  assert((await cardText()).includes("待确认的风险登记"), "卡片标题为风险登记");
  assert((await confirmText()).includes("确认登记风险"), "新建时按钮为登记");
  await setValue("[data-ai-risk-title]", "第三方支付渠道灰度延期（新增）");
  await selectValue("[data-ai-risk-prob]", "high");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 13`, "风险登记确认提交");
  payload = await lastConfirm();
  assert(payload.reqId === "P1" && payload.riskTitle === "第三方支付渠道灰度延期（新增）", "风险标题进入载荷");
  assert(payload.riskProbability === "high" && payload.riskImpact === "high" && payload.riskStatus === "open", "概率/影响/状态进入载荷");
  assert(payload.riskCloseNote === undefined, "未关闭时不带关闭说明");

  await sendDraft(F.riskClose);
  assert((await confirmText()).includes("确认更新风险"), "已有风险时按钮为更新");
  await selectValue("[data-ai-risk-status]", "closed");
  await waitFor(`!!document.querySelector("[data-ai-risk-close-note]")`, "关闭后出现关闭说明");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "关闭未写说明时禁用");
  await setValue("[data-ai-risk-close-note]", "渠道已扩容完成");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写关闭说明后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 14`, "风险关闭确认提交");
  payload = await lastConfirm();
  assert(payload.riskId === "R1" && payload.riskRevision === 3, "风险 ID 与版本号进入载荷");
  assert(payload.riskStatus === "closed" && payload.riskCloseNote === "渠道已扩容完成", "关闭状态与说明进入载荷");
  await shot("risk-card");

  console.log("\n[10] 版本状态流转：开始无需原因 / 关闭必填原因");
  await sendDraft(F.versionStart);
  assert((await cardText()).includes("待确认的版本状态流转"), "卡片标题为版本状态流转");
  assert((await cardText()).includes("计划中"), "展示版本当前状态");
  await selectValue("[data-ai-lifecycle-action]", "start");
  await waitFor(`(document.querySelector("[data-ai-confirm]") || {}).textContent.includes("确认开始")`, "按钮切换为确认开始");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 15`, "版本开始确认提交");
  payload = await lastConfirm();
  assert(payload.versionId === "V1" && payload.lifecycleAction === "start", "版本与开始动作进入载荷");
  assert(payload.versionLifecycleReason === undefined, "开始不需要原因");
  await waitFor(`!document.querySelector(".ai-draft-card")`, "版本卡片收起");

  await sendDraft(F.versionClose);
  assert(await evaluate(`!!document.querySelector("[data-ai-version-lifecycle-reason]")`), "关闭时出现原因输入");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "关闭未填原因时禁用");
  await setValue("[data-ai-version-lifecycle-reason]", "已合并到主线，提前收尾");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写关闭原因后可提交");
  await shot("version-action-card");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 16`, "版本关闭确认提交");
  payload = await lastConfirm();
  assert(payload.lifecycleAction === "close" && payload.versionLifecycleReason === "已合并到主线，提前收尾", "关闭动作与原因进入载荷");

  console.log("\n[11] 分支状态流转：目标状态与说明");
  await sendDraft(F.branch);
  assert((await cardText()).includes("待确认的分支状态流转"), "卡片标题为分支状态流转");
  assert((await cardText()).includes("开发中"), "展示分支当前状态");
  await selectValue("[data-ai-branch-status]", "merging");
  await setValue("[data-ai-branch-note]", "已合并到预发");
  await shot("branch-status-card");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 17`, "分支流转确认提交");
  payload = await lastConfirm();
  assert(payload.branchId === "B1" && payload.branchStatus === "merging", "分支与目标状态进入载荷");
  assert(payload.branchNote === "已合并到预发", "状态说明进入载荷");

  console.log("\n[12] 工作项生命周期：取消必填原因与说明 / 彻底删除警告");
  await sendDraft(F.taskCancel);
  assert((await cardText()).includes("待确认的工作项生命周期"), "卡片标题为工作项生命周期");
  assert((await cardText()).includes("支付回调幂等") && (await cardText()).includes("进行中"), "展示工作项与当前列");
  assert((await confirmText()).includes("确认取消"), "默认为取消工作项");
  await selectValue("[data-ai-lifecycle-reason]", "deferred");
  await setValue("[data-ai-lifecycle-note]", "需求延期到下一版");
  await shot("task-lifecycle-cancel");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 18`, "生命周期取消确认提交");
  payload = await lastConfirm();
  assert(payload.taskId === "T1" && payload.taskLifecycleAction === "cancel", "工作项与取消动作进入载荷");
  assert(payload.taskLifecycleReason === "deferred", "取消原因进入载荷");
  assert(payload.taskLifecycleNote === "需求延期到下一版", "取消说明进入载荷");

  await sendDraft(F.taskPurge);
  assert((await cardText()).includes("彻底删除后无法恢复"), "彻底删除展示不可恢复警告");
  assert((await confirmText()).includes("确认彻底删除"), "彻底删除使用明确按钮文案");
  await shot("task-lifecycle-purge");

  console.log("\n[13] 复制工作项：新标题选填");
  await sendDraft(F.copy);
  assert((await cardText()).includes("待确认的工作项复制"), "卡片标题为工作项复制");
  assert((await cardText()).includes("不复制流转状态"), "说明不复制流转状态与评论");
  await setValue("[data-ai-copy-title]", "支付回调幂等（回归）");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 19`, "复制确认提交");
  payload = await lastConfirm();
  assert(payload.taskId === "T1" && payload.taskCopyTitle === "支付回调幂等（回归）", "源工作项与新标题进入载荷");

  console.log("\n[14] 换项目：候选必选、关联解除提示");
  await sendDraft(F.moveProject);
  assert((await cardText()).includes("待确认的所属项目调整"), "卡片标题为所属项目调整");
  assert((await cardText()).includes("需求、版本与分类关联会解除"), "提示换项目后的关联解除");
  await selectValue("[data-ai-move-project]", "P2");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 20`, "换项目确认提交");
  payload = await lastConfirm();
  assert(payload.taskId === "T1" && payload.targetProjectId === "P2", "工作项与目标项目进入载荷");

  console.log("\n[15] 检查项：候选、重命名必填");
  await sendDraft(F.subtaskRename);
  assert((await cardText()).includes("待确认的检查项动作"), "卡片标题为检查项动作");
  assert((await cardText()).includes("重复回调只入账一次"), "展示检查项候选");
  await setValue("[data-ai-subtask-title]", "重复回调仍然只入账一次");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 21`, "检查项确认提交");
  payload = await lastConfirm();
  assert(payload.taskId === "T1" && payload.subtaskAction === "rename", "工作项与检查项动作进入载荷");
  assert(payload.subtaskId === 1, "检查项 ID 按数字提交");
  assert(payload.subtaskTitle === "重复回调仍然只入账一次", "检查项新标题进入载荷");

  console.log("\n[16] 测试负责人：指派成员");
  await sendDraft(F.claimTest);
  assert((await cardText()).includes("待确认的测试负责人"), "卡片标题为测试负责人");
  assert((await cardText()).includes("李四（lisi）"), "展示可指派成员");
  await selectValue("[data-ai-tester]", "U2");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 22`, "测试负责人确认提交");
  payload = await lastConfirm();
  assert(payload.taskId === "T1" && payload.testClaimAction === "assign", "工作项与指派动作进入载荷");
  assert(payload.testerUserId === "U2", "测试负责人进入载荷");

  console.log("\n[17] 计时：展示在跑并停止");
  await sendDraft(F.timerStop);
  assert((await cardText()).includes("该工作项正在为你计时"), "展示计时运行状态");
  assert((await confirmText()).includes("确认停止计时"), "按钮为停止计时");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 23`, "计时确认提交");
  payload = await lastConfirm();
  assert(payload.taskId === "T1" && payload.timerAction === "stop", "工作项与计时动作进入载荷");

  console.log("\n[18] 关注人：代他人添加");
  await sendDraft(F.watcherAdd);
  assert((await cardText()).includes("关注对象 · 工作项"), "展示关注对象类型");
  assert((await cardText()).includes("支付回调幂等"), "展示关注对象标题");
  assert((await confirmText()).includes("确认添加关注人"), "默认为添加关注人");
  await selectValue("[data-ai-watcher-member]", "U2");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 24`, "关注人确认提交");
  payload = await lastConfirm();
  assert(payload.watcherAction === "add" && payload.watcherTargetType === "task", "关注动作与对象类型进入载荷");
  assert(payload.watcherTargetId === "T1" && payload.watcherUserId === "U2", "关注对象与成员进入载荷");

  console.log("\n[19] 更新工作项：预估工时按小时回填与提交");
  await sendDraft(F.taskEstimate);
  assert(await evaluate(`document.querySelector("[data-ai-update-estimate]") && document.querySelector("[data-ai-update-estimate]").value === "1.5"`), "预估耗时回填 1.5 小时");
  assert(await evaluate(`document.querySelector("[data-ai-update-test-estimate]") && document.querySelector("[data-ai-update-test-estimate]").value === "0.5"`), "测试预估回填 0.5 小时");
  await setValue("[data-ai-update-estimate]", "2.5");
  await setValue("[data-ai-update-test-estimate]", "");
  await shot("task-estimate-card");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 25`, "预估工时确认提交");
  payload = await lastConfirm();
  assert(payload.taskId === "T1" && payload.estimateMinutes === 150, "预估耗时按分钟提交");
  assert(payload.testEstimateMinutes == null, "清空的测试预估不提交");

  console.log("\n[20] 需求治理：认领评审 / 版本候选 / 冻结 / 暂缓");
  await sendDraft(F.demandClaim);
  assert((await cardText()).includes("待评审"), "展示需求当前状态");
  assert((await cardText()).includes("由你评审"), "认领评审展示权限复核说明");
  assert((await confirmText()).includes("确认认领评审"), "按钮文案为认领评审");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 26`, "认领评审确认提交");
  payload = await lastConfirm();
  assert(payload.demandId === "D1" && payload.demandAction === "claim_review", "需求与认领动作进入载荷");

  await sendDraft(F.demandCandidate);
  assert((await cardText()).includes("当前候选版本：v0.9"), "展示已有候选版本");
  assert(await evaluate(`(document.querySelector("[data-ai-version]") || {}).value === "V1"`), "候选版本预选模型给出的版本");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 27`, "候选版本确认提交");
  payload = await lastConfirm();
  assert(payload.demandAction === "candidate" && payload.versionId === "V1", "候选动作与版本进入载荷");

  await sendDraft(F.demandHold);
  assert((await cardText()).includes("预计恢复日期"), "冻结提供预计恢复日期");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未填冻结原因时禁用");
  await setValue("[data-ai-note]", "等第三方接口联调");
  await setValue("[data-ai-hold-until]", "2026-12-20");
  await shot("demand-hold-card");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 28`, "冻结确认提交");
  payload = await lastConfirm();
  assert(payload.demandAction === "hold" && payload.note === "等第三方接口联调", "冻结原因进入载荷");
  assert(payload.holdUntil === "2026-12-20", "预计恢复日期进入载荷");

  await sendDraft(F.demandDefer);
  assert((await cardText()).includes("复核日期"), "暂缓提供复核日期");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未填复核日期时禁用");
  await setValue("[data-ai-decision-due]", "2027-01-05");
  await setValue("[data-ai-note]", "等预算确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 29`, "暂缓确认提交");
  payload = await lastConfirm();
  assert(payload.demandAction === "defer" && payload.decisionDueDate === "2027-01-05", "复核日期进入载荷");
  assert(payload.note === "等预算确认", "暂缓原因进入载荷");

  console.log("\n[21] 需求缺口：回收站 / 文档关联 / 排序 / 评论管理");
  await sendDraft(F.demandTrashDelete);
  assert((await cardText()).includes("待确认的需求回收站操作"), "卡片标题为需求回收站操作");
  assert((await cardText()).includes("登录页改版"), "展示要删除的需求");
  assert((await confirmText()).includes("确认移入回收站"), "按钮为移入回收站");
  await setValue("[data-ai-note]", "与 DR-12 重复");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 30`, "需求删除确认提交");
  payload = await lastConfirm();
  assert(payload.demandId === "D1" && payload.demandTrashAction === "delete", "需求与删除动作进入载荷");
  assert(payload.note === "与 DR-12 重复", "删除原因进入载荷");

  await sendDraft(F.demandTrashRestore);
  assert((await cardText()).includes("待确认的需求回收站操作"), "恢复卡片标题为需求回收站操作");
  assert((await cardText()).includes("回收站"), "恢复时标明回收站来源");
  assert((await confirmText()).includes("确认恢复"), "按钮为确认恢复");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 31`, "需求恢复确认提交");
  payload = await lastConfirm();
  assert(payload.demandId === "D9" && payload.demandTrashAction === "undelete", "回收站需求与恢复动作进入载荷");

  await sendDraft(F.demandTrashPurge);
  assert((await cardText()).includes("彻底删除后无法恢复"), "彻底删除展示不可恢复警告");
  assert((await confirmText()).includes("确认彻底删除"), "按钮为确认彻底删除");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 32`, "需求彻底删除确认提交");
  payload = await lastConfirm();
  assert(payload.demandId === "D9" && payload.demandTrashAction === "purge", "彻底删除动作进入载荷");

  await sendDraft(F.demandDocDetach);
  assert((await cardText()).includes("待确认的需求文档关联"), "卡片标题为需求文档关联");
  assert((await cardText()).includes("登录页方案"), "展示已关联文档");
  assert((await confirmText()).includes("确认解除关联"), "按钮为确认解除关联");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 33`, "解除关联确认提交");
  payload = await lastConfirm();
  assert(payload.demandId === "D1" && payload.docId === "R1", "需求与文档进入载荷");
  assert(payload.demandDocAction === "detach", "解除关联动作进入载荷");

  await sendDraft(F.demandDocAttach);
  assert((await confirmText()).includes("确认关联文档"), "按钮为确认关联文档");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选文档时禁用");
  await selectValue("[data-ai-mdd-doc]", "R2");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择文档后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 34`, "关联文档确认提交");
  payload = await lastConfirm();
  assert(payload.demandId === "D1" && payload.docId === "R2" && payload.demandDocAction === "attach", "关联文档载荷完整");

  await sendDraft(F.demandOrderLast);
  assert((await cardText()).includes("待确认的需求排序"), "卡片标题为需求排序");
  assert((await confirmText()).includes("确认调整顺序"), "按钮为确认调整顺序");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 35`, "移到最后确认提交");
  payload = await lastConfirm();
  assert(payload.demandId === "D1" && payload.demandOrderPosition === "last", "移到最后进入载荷");
  assert(payload.demandOrderAnchorId === undefined, "移到最后不带参照需求");

  await sendDraft(F.demandOrderBefore);
  assert((await cardText()).includes("参照需求"), "前后移动展示参照需求");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选参照需求时禁用");
  await selectValue("[data-ai-rd-anchor]", "D2");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择参照需求后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 36`, "移到之前确认提交");
  payload = await lastConfirm();
  assert(payload.demandOrderPosition === "before" && payload.demandOrderAnchorId === "D2", "参照需求进入载荷");

  await sendDraft(F.taskCommentEdit);
  assert((await cardText()).includes("待确认的评论操作"), "卡片标题为评论操作");
  assert((await cardText()).includes("请确认下这一版的按钮文案"), "展示目标评论");
  assert((await confirmText()).includes("确认更新评论"), "按钮为确认更新评论");
  await setValue("[data-ai-cm-content]", "已按意见更新按钮文案（终稿）");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 37`, "评论编辑确认提交");
  payload = await lastConfirm();
  assert(payload.commentTargetType === "task" && payload.taskId === "T1", "评论所属与工作项进入载荷");
  assert(payload.commentAction === "edit" && payload.commentId === "501", "编辑动作与评论 ID 进入载荷");
  assert(payload.commentContent === "已按意见更新按钮文案（终稿）", "新评论内容进入载荷");

  await sendDraft(F.demandCommentToTask);
  assert((await cardText()).includes("按评论首句新建一条工作项"), "转工作项展示说明");
  assert((await confirmText()).includes("确认转为工作项"), "按钮为确认转为工作项");
  await shot("demand-comment-card");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 38`, "评论转工作项确认提交");
  payload = await lastConfirm();
  assert(payload.commentTargetType === "demand" && payload.demandId === "D1", "需求评论所属进入载荷");
  assert(payload.commentAction === "to_task" && payload.commentId === "CM1", "转工作项动作与评论进入载荷");

  console.log("\n[22] 文档缺口：正文 / 管理 / 分享 / 评论 / 分类 / 模板");
  await sendDraft(F.docBody);
  assert((await cardText()).includes("待确认的文档正文更新"), "卡片标题为文档正文更新");
  assert((await cardText()).includes("支付回调说明"), "展示目标文档");
  assert((await confirmText()).includes("确认覆盖正文"), "默认为覆盖正文");
  await selectValue("[data-ai-doc-body-mode]", "append");
  await setValue("[data-ai-doc-body]", "## 追加：回调失败告警");
  await waitFor(`(document.querySelector("[data-ai-confirm]") || {}).textContent.includes("确认追加正文")`, "切换为追加正文");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 39`, "正文更新确认提交");
  payload = await lastConfirm();
  assert(payload.docId === "D1" && payload.docBodyMode === "append", "文档与写入方式进入载荷");
  assert(payload.content === "## 追加：回调失败告警", "正文进入载荷");

  await sendDraft(F.docPublish);
  assert((await cardText()).includes("待确认的文档操作"), "卡片标题为文档操作");
  assert((await cardText()).includes("草稿未发布"), "展示未发布状态");
  assert((await confirmText()).includes("确认发布"), "按钮为确认发布");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 40`, "发布确认提交");
  payload = await lastConfirm();
  assert(payload.docAction === "publish" && payload.docId === "D1", "发布动作进入载荷");

  await sendDraft(F.docReorder);
  assert((await cardText()).includes("参照文档"), "前后移动展示参照文档");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选参照文档时禁用");
  await selectValue("[data-ai-md-anchor]", "D2");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择参照后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 41`, "排序确认提交");
  payload = await lastConfirm();
  assert(payload.docAction === "reorder" && payload.docOrderPosition === "before", "排序位置进入载荷");
  assert(payload.docOrderAnchorId === "D2", "参照文档进入载荷");

  await sendDraft(F.docShareCreate);
  assert((await cardText()).includes("待确认的文档分享"), "卡片标题为文档分享");
  assert((await confirmText()).includes("确认生成分享"), "按钮为确认生成分享");
  await setValue("[data-ai-ds-days]", "30");
  await setValue("[data-ai-ds-max-visits]", "200");
  await setValue("[data-ai-ds-watermark]", "仅限内部评审");
  await evaluate(`(() => { const el = document.querySelector("[data-ai-ds-allow-copy]");
    el.checked = false; el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 42`, "分享生成确认提交");
  payload = await lastConfirm();
  assert(payload.shareAction === "create" && payload.shareDays === 30, "有效天数进入载荷");
  assert(payload.shareMaxVisits === 200 && payload.shareAllowCopy === false, "访问上限与复制开关进入载荷");
  assert(payload.shareWatermark === "仅限内部评审", "水印进入载荷");

  await sendDraft(F.docShareNotify);
  assert((await confirmText()).includes("确认通知成员"), "按钮为确认通知成员");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "指定成员未选时禁用");
  await click('[data-ai-people-multi="doc-share-users"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "通知成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择成员后可提交");
  await setValue("[data-ai-ds-note]", "本周评审新版接口文档");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 43`, "通知成员确认提交");
  payload = await lastConfirm();
  assert(payload.shareAction === "notify" && payload.shareNotifyScope === "users", "通知范围进入载荷");
  assert(payload.shareUserIds.length === 1 && payload.shareUserIds[0] === "U2", "通知成员进入载荷");
  assert(payload.shareNote === "本周评审新版接口文档", "通知说明进入载荷");

  await sendDraft(F.docCommentCreate);
  assert((await cardText()).includes("待确认的文档评论"), "卡片标题为文档评论");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未填评论正文时禁用");
  await setValue("[data-ai-dc-content]", "回调失败请补重试策略");
  await click('[data-ai-people-multi="doc-mentions"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "提醒成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写正文后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 44`, "发表评论确认提交");
  payload = await lastConfirm();
  assert(payload.docCommentAction === "create", "评论动作进入载荷");
  assert(payload.docCommentContent === "回调失败请补重试策略", "评论正文进入载荷");
  assert(payload.docMentionUserIds.length === 1 && payload.docMentionUserIds[0] === "U2", "提醒成员进入载荷");
  await shot("doc-comment-card");

  await sendDraft(F.docCommentReact);
  assert((await cardText()).includes("李四：这里要补重试说明"), "展示目标评论");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未填表情时禁用");
  await setValue("[data-ai-dc-emoji]", "👍");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写表情后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 45`, "表情回应确认提交");
  payload = await lastConfirm();
  assert(payload.docCommentAction === "react" && payload.docEmoji === "👍", "表情进入载荷");
  assert(payload.docCommentId === "C1", "目标评论进入载荷");

  await sendDraft(F.docCategoryCreate);
  assert((await cardText()).includes("支付平台"), "展示所属项目");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未填分类名称时禁用");
  await setValue("[data-ai-dcat-name]", "接口规范");
  await selectValue("[data-ai-dcat-parent]", "CAT1");
  await selectValue("[data-ai-dcat-visibility]", "members");
  await waitFor(`!!document.querySelector('[data-ai-people-multi="doc-category-members"]')`, "指定成员出现成员按钮");
  await click('[data-ai-people-multi="doc-category-members"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "分类成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "分类字段齐全后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 46`, "新建分类确认提交");
  payload = await lastConfirm();
  assert(payload.reqId === "P1" && payload.docCategoryNameValue === "接口规范", "项目与分类名称进入载荷");
  assert(payload.docCategoryParentId === "CAT1", "上级分类进入载荷");
  assert(payload.docCategoryVisibility === "members" && payload.docCategoryMemberIds[0] === "U2", "可见范围与成员进入载荷");

  await sendDraft(F.docCategoryVisibility);
  assert((await confirmText()).includes("确认调整范围"), "按钮为确认调整范围");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选目标分类时禁用");
  await selectValue("[data-ai-dcat-target]", "CAT2");
  await selectValue("[data-ai-dcat-visibility]", "team");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择分类与范围后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 47`, "调整分类可见范围确认提交");
  payload = await lastConfirm();
  assert(payload.docCategoryAction === "visibility" && payload.docCategoryTargetId === "CAT2", "目标分类进入载荷");
  assert(payload.docCategoryVisibility === "team", "可见范围进入载荷");

  await sendDraft(F.docTemplateSave);
  assert((await cardText()).includes("待确认的文档模板"), "卡片标题为文档模板");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未填模板正文时禁用");
  await setValue("[data-ai-dtpl-content]", "# 背景\n# 方案\n# 风险");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写正文后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 48`, "保存模板确认提交");
  payload = await lastConfirm();
  assert(payload.docTemplateAction === "save" && payload.docTemplateName === "技术方案骨架", "模板名称进入载荷");
  assert(payload.docTemplateType === "technical" && payload.docTemplateFormat === "markdown", "类型与格式进入载荷");
  assert(payload.docTemplateContent === "# 背景\n# 方案\n# 风险", "模板正文进入载荷");

  await sendDraft(F.docTemplateDelete);
  assert((await confirmText()).includes("确认删除模板"), "按钮为确认删除模板");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选目标模板时禁用");
  await selectValue("[data-ai-dtpl-target]", "TP1");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择模板后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 49`, "删除模板确认提交");
  payload = await lastConfirm();
  assert(payload.docTemplateAction === "delete" && payload.docTemplateId === "TP1", "删除模板载荷完整");

  console.log("\n[50] 用例批量删除：目标与告警");
  await sendDraft(F.caseBatchDelete);
  assert((await cardText()).includes("待确认的用例操作"), "卡片标题为用例操作");
  assert((await cardText()).includes("将删除 2 条用例"), "展示批量删除范围");
  assert((await cardText()).includes("无法撤销"), "删除卡片带不可撤销提示");
  assert((await confirmText()).includes("确认批量删除"), "按钮为确认批量删除");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 50`, "批量删除用例确认提交");
  payload = await lastConfirm();
  assert(payload.caseAction === "batch_delete" && payload.reqId === "P1", "批量删除动作与项目进入载荷");
  assert(Array.isArray(payload.caseTargetIds) && payload.caseTargetIds.length === 2
    && payload.caseTargetIds[0] === "C1", "目标用例进入载荷");

  console.log("\n[51] 测试计划批量改状态：范围与回退原因");
  await sendDraft(F.planBatchStatus);
  assert((await cardText()).includes("待确认的测试计划操作"), "卡片标题为测试计划操作");
  assert((await cardText()).includes("将处理 2 个测试计划"), "展示批量计划范围");
  assert((await confirmText()).includes("确认流转"), "按钮为确认流转");
  await setValue("[data-ai-mtp-reason]", "执行环境未就绪");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 51`, "批量改状态确认提交");
  payload = await lastConfirm();
  assert(payload.planAction === "batch_status" && payload.planBatchStatus === "done", "目标状态进入载荷");
  assert(payload.planBatchReason === "执行环境未就绪", "回退原因进入载荷");
  assert(Array.isArray(payload.planTargetIds) && payload.planTargetIds.length === 2, "目标计划进入载荷");

  console.log("\n[52] 测试计划批量关联版本：候选版本必选");
  await sendDraft(F.planBatchVersion);
  assert((await confirmText()).includes("确认关联版本"), "按钮为确认关联版本");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选版本时禁用");
  await selectValue("[data-ai-mtp-version]", "V1");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择版本后可提交");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 52`, "批量关联版本确认提交");
  payload = await lastConfirm();
  assert(payload.planAction === "batch_version" && payload.planBatchVersionId === "V1", "关联版本进入载荷");

  console.log("\n[53] 新建用例集：指定成员浮层");
  await sendDraft(F.caseSetCreate);
  assert((await cardText()).includes("待确认的用例集操作"), "卡片标题为用例集操作");
  assert((await evaluate(`(document.querySelector("[data-ai-mcs-name]") || {}).value`)) === "支付冒烟集", "表单预填用例集名称");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "指定成员未选时禁用");
  await click('[data-ai-people-multi="case-set-members"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "用例集成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择成员后可提交");
  assert((await confirmText()).includes("确认新建用例集"), "按钮为确认新建用例集");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 53`, "新建用例集确认提交");
  payload = await lastConfirm();
  assert(payload.caseSetAction === "create" && payload.caseSetName === "支付冒烟集", "用例集名称进入载荷");
  assert(payload.caseSetKind === "manual" && payload.caseSetVisibility === "members", "手工分组与指定成员口径进入载荷");
  assert(Array.isArray(payload.caseSetMemberIds) && payload.caseSetMemberIds[0] === "U2", "指定成员进入载荷");

  console.log("\n[54] 删除用例目录：迁移目标");
  await sendDraft(F.moduleDelete);
  assert((await cardText()).includes("待确认的用例目录操作"), "卡片标题为用例目录操作");
  assert((await cardText()).includes("支付旧"), "展示目标目录");
  assert((await cardText()).includes("自动迁移"), "默认迁移目标为自动");
  await selectValue("[data-ai-mtm-target]", "M1");
  assert((await confirmText()).includes("确认删除目录"), "按钮为确认删除目录");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 54`, "删除目录确认提交");
  payload = await lastConfirm();
  assert(payload.caseModuleAction === "delete" && payload.caseModuleNodeId === "M2", "目标目录进入载荷");
  assert(payload.caseModuleTargetId === "M1", "迁移目标进入载荷");

  console.log("\n[55] 用例评论：正文必填与提醒成员");
  await sendDraft(F.caseCommentCreate);
  assert((await cardText()).includes("待确认的用例评论"), "卡片标题为用例评论");
  assert((await cardText()).includes("登录页校验"), "展示目标用例");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未填评论正文时禁用");
  await setValue("[data-ai-mcc-content]", "请补充边界场景");
  await click('[data-ai-people-multi="case-comment-mentions"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "评论提醒成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写正文后可提交");
  assert((await confirmText()).includes("确认发表评论"), "按钮为确认发表评论");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 55`, "用例评论确认提交");
  payload = await lastConfirm();
  assert(payload.caseId === "C1" && payload.caseCommentAction === "create", "目标用例与评论动作进入载荷");
  assert(payload.content === "请补充边界场景", "评论正文进入载荷");
  assert(Array.isArray(payload.mentionUserIds) && payload.mentionUserIds[0] === "U2", "提醒成员进入载荷");

  console.log("\n[56] 版本相关人员：成员浮层与载荷");
  await sendDraft(F.versionMemberAdd);
  assert((await cardText()).includes("待确认的版本相关人员"), "卡片标题为版本相关人员");
  assert((await cardText()).includes("1.0 收款"), "展示目标版本");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选成员时禁用");
  await click('[data-ai-people-multi="version-member-add"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "版本成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择成员后可提交");
  assert((await confirmText()).includes("确认添加相关人员"), "按钮为确认添加相关人员");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 56`, "版本成员确认提交");
  payload = await lastConfirm();
  assert(payload.versionMemberAction === "add" && payload.versionId === "V1", "人员动作与版本进入载荷");
  assert(Array.isArray(payload.versionMemberIds) && payload.versionMemberIds[0] === "U2", "加入成员进入载荷");

  console.log("\n[57] 版本评论：正文必填与提醒成员");
  await sendDraft(F.versionCommentCreate);
  assert((await cardText()).includes("待确认的版本评论"), "卡片标题为版本评论");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未填评论正文时禁用");
  await setValue("[data-ai-vcc-content]", "接口联调完成");
  await click('[data-ai-people-multi="version-comment-mentions"]');
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U2']")`, "版本评论成员浮层列出候选");
  await click(".people-picker.is-multi .pp-opt[data-pick='U2']");
  await click(".people-picker.is-multi [data-pp-ok]");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "填写正文后可提交");
  assert((await confirmText()).includes("确认发表评论"), "按钮为确认发表评论");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 57`, "版本评论确认提交");
  payload = await lastConfirm();
  assert(payload.versionCommentAction === "create" && payload.content === "接口联调完成", "评论动作与正文进入载荷");
  assert(Array.isArray(payload.mentionUserIds) && payload.mentionUserIds[0] === "U2", "评论提醒成员进入载荷");

  console.log("\n[58] 版本文档挂载：目标文档选择");
  await sendDraft(F.versionDocsLink);
  assert((await cardText()).includes("待确认的版本文档挂载"), "卡片标题为版本文档挂载");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选文档时禁用");
  await selectValue("[data-ai-vdc-doc]", "D1");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择文档后可提交");
  assert((await confirmText()).includes("确认挂载文档"), "按钮为确认挂载文档");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 58`, "版本文档挂载确认提交");
  payload = await lastConfirm();
  assert(payload.versionDocAction === "link" && payload.versionDocId === "D1", "文档动作与目标进入载荷");

  console.log("\n[59] 接收提测：轮次随提测单进入载荷");
  await sendDraft(F.submissionReceive);
  assert((await cardText()).includes("待确认的提测接收"), "卡片标题为提测接收");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选提测单时禁用");
  await selectValue("[data-ai-vts-submission]", "S1");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择提测单后可提交");
  assert((await confirmText()).includes("确认接收提测"), "按钮为确认接收提测");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 59`, "接收提测确认提交");
  payload = await lastConfirm();
  assert(payload.versionSubmissionId === "S1" && payload.versionSubmissionRound === 2, "提测单与轮次进入载荷");

  console.log("\n[60] 交付说明分享：天数、水印与人工设置提示");
  await sendDraft(F.deliveryShare);
  assert((await cardText()).includes("待确认的交付说明操作"), "卡片标题为交付说明操作");
  assert((await cardText()).includes("访问密码与域名白名单"), "提示密码与域名需人工设置");
  await setValue("[data-ai-dln-watermark]", "内部资料");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "分享字段齐全后可提交");
  assert((await confirmText()).includes("确认生成分享"), "按钮为确认生成分享");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 60`, "交付说明分享确认提交");
  payload = await lastConfirm();
  assert(payload.deliveryNoteAction === "share" && payload.deliveryShareDays === 7, "分享动作与有效期进入载荷");
  assert(payload.deliveryShareAllowDownload === true, "允许下载默认进入载荷");
  assert(payload.deliveryShareWatermark === "内部资料" && payload.deliveryNoteTone === "customer", "水印与语气进入载荷");

  console.log("\n[61] 发布计划分享：计划选择与动作");
  await sendDraft(F.planShare);
  assert((await cardText()).includes("待确认的发布计划分享"), "卡片标题为发布计划分享");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选计划时禁用");
  await selectValue("[data-ai-rps-plan]", "LP1");
  await waitFor(`!document.querySelector("[data-ai-confirm]").disabled`, "选择计划后可提交");
  assert((await confirmText()).includes("确认生成分享"), "按钮为确认生成分享");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 61`, "发布计划分享确认提交");
  payload = await lastConfirm();
  assert(payload.planId === "LP1" && payload.planShareAction === "create", "计划与分享动作进入载荷");

  console.log("\n[62] 分支管理 · 新建：名称 / 状态 / 目标分支与备注");
  await sendDraft(F.branchCreate);
  assert((await cardText()).includes("待确认的分支操作"), "卡片标题为分支操作");
  assert((await confirmText()).includes("确认新建分支"), "按钮为确认新建分支");
  assert(await evaluate(`document.querySelector("[data-ai-mb-name]").value === "feature/login"`), "分支名已预填");
  await setValue("[data-ai-mb-name]", "feature/login-v2");
  await setValue("[data-ai-mb-target]", "develop");
  await setValue("[data-ai-mb-note]", "登录改造一期");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 62`, "新建分支确认提交");
  payload = await lastConfirm();
  assert(payload.branchAction === "create" && payload.branchName === "feature/login-v2", "新建动作与分支名进入载荷");
  assert(payload.branchStatus === "testing" && payload.branchTargetBranch === "develop", "初始状态与目标分支进入载荷");
  assert(payload.note === "登录改造一期", "备注进入载荷");

  console.log("\n[63] 分支管理 · 删除：远程删除需显式勾选");
  await sendDraft(F.branchDelete);
  assert((await cardText()).includes("待确认的分支操作"), "卡片标题为分支操作");
  assert((await cardText()).includes("feature/login"), "展示目标分支");
  assert((await cardText()).includes("不可恢复"), "展示删除风险提示");
  assert(await evaluate(`document.querySelector("[data-ai-mb-remote]") && !document.querySelector("[data-ai-mb-remote]").checked`), "远程删除默认不勾选");
  assert((await confirmText()).includes("确认删除分支"), "按钮为确认删除分支");
  await click("[data-ai-mb-remote]");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 63`, "删除分支确认提交");
  payload = await lastConfirm();
  assert(payload.branchAction === "delete" && payload.branchId === "B1", "删除动作与分支进入载荷");
  assert(payload.branchDeleteRemote === true, "显式勾选后远程删除进入载荷");

  console.log("\n[64] 里程碑动作 · 改期：新日期与原因");
  await sendDraft(F.milestoneReschedule);
  assert((await cardText()).includes("待确认的里程碑动作"), "卡片标题为里程碑动作");
  assert((await cardText()).includes("1.2 发布"), "展示目标里程碑");
  assert(await evaluate(`document.querySelector("[data-ai-mla-action]").value === "reschedule"`), "动作为改期");
  assert(await evaluate(`document.querySelector("[data-ai-mla-date]").value === "2026-12-20"`), "新日期已预填");
  assert((await confirmText()).includes("确认改期"), "按钮为确认改期");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 64`, "里程碑改期确认提交");
  payload = await lastConfirm();
  assert(payload.milestoneId === "M1" && payload.milestoneAction === "reschedule", "里程碑与动作进入载荷");
  assert(payload.targetDate === "2026-12-20" && payload.milestoneReason === "接口延期", "新日期与原因进入载荷");

  console.log("\n[65] 风险删除：不可恢复提示与确认");
  await sendDraft(F.deleteRisk);
  assert((await cardText()).includes("待确认的风险删除"), "卡片标题为风险删除");
  assert((await cardText()).includes("上线窗口冲突"), "展示目标风险");
  assert((await cardText()).includes("删除不可恢复"), "展示不可恢复提示");
  assert((await confirmText()).includes("确认删除风险"), "按钮为确认删除风险");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 65`, "风险删除确认提交");
  payload = await lastConfirm();
  assert(payload.reqId === "P1" && payload.riskId === "R1", "项目与风险进入载荷");

  console.log("\n[66] 分类删除：迁移目标与拒绝条件提示");
  await sendDraft(F.categoryDelete);
  assert((await cardText()).includes("待确认的分类操作"), "卡片标题为分类操作");
  assert((await cardText()).includes("前端"), "展示目标分类");
  assert((await cardText()).includes("删除会把该分类下的工作项"), "展示迁移与拒绝条件提示");
  assert(await evaluate(`(document.querySelector("[data-ai-mcx-move]") || {}).value === "C2"`), "迁移目标已选中后端");
  assert((await confirmText()).includes("确认删除分类"), "按钮为确认删除分类");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 66`, "分类删除确认提交");
  payload = await lastConfirm();
  assert(payload.categoryAction === "delete" && payload.categoryId === "C1", "删除动作与分类进入载荷");
  assert(payload.categoryMoveTargetId === "C2", "迁移目标进入载荷");

  console.log("\n[67] 分类排序：同级位置与参照");
  await sendDraft(F.categoryReorder);
  assert((await cardText()).includes("待确认的分类操作"), "卡片标题为分类操作");
  assert(await evaluate(`document.querySelector("[data-ai-mcx-position]").value === "after"`), "位置为移到参照之后");
  assert((await cardText()).includes("参照分类 后端"), "展示同级参照分类");
  assert((await cardText()).includes("该分类同级共 2 个"), "提示只调整同级顺序");
  assert((await confirmText()).includes("确认调整顺序"), "按钮为确认调整顺序");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 67`, "分类排序确认提交");
  payload = await lastConfirm();
  assert(payload.categoryAction === "reorder" && payload.categoryId === "C1", "排序动作与分类进入载荷");
  assert(payload.categoryOrderPosition === "after" && payload.categoryOrderAnchorId === "C2", "位置与参照进入载荷");

  console.log("\n[68] 依赖管理 · 更新类型与滞后");
  await sendDraft(F.dependencyUpdate);
  assert((await cardText()).includes("待确认的依赖操作"), "卡片标题为依赖操作");
  assert((await cardText()).includes("当前依赖：FS · 完成后开始，无滞后"), "展示当前依赖");
  assert(await evaluate(`document.querySelector("[data-ai-dependency-type]").value === "FS"`), "类型预填为当前值 FS");
  assert(await evaluate(`document.querySelector("[data-ai-lag-days]").value === "0"`), "滞后天数预填为当前值 0");
  await selectValue("[data-ai-dependency-type]", "SS");
  await setValue("[data-ai-lag-days]", "3");
  assert((await confirmText()).includes("确认更新依赖"), "按钮为确认更新依赖");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 68`, "依赖更新确认提交");
  payload = await lastConfirm();
  assert(payload.dependencyAction === "update" && payload.dependencyId === "DEP1", "更新动作与依赖进入载荷");
  assert(payload.taskId === "K1" && payload.dependsOnTaskId === "K2", "后继与前驱进入载荷");
  assert(payload.dependencyType === "SS" && payload.lagDays === 3, "类型与滞后进入载荷");

  console.log("\n[69] 依赖管理 · 删除连线");
  await sendDraft(F.dependencyDelete);
  assert((await cardText()).includes("待确认的依赖操作"), "卡片标题为依赖操作");
  assert((await cardText()).includes("删除后甘特图上的这条连线"), "展示删除影响提示");
  assert((await confirmText()).includes("确认删除依赖"), "按钮为确认删除依赖");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 69`, "依赖删除确认提交");
  payload = await lastConfirm();
  assert(payload.dependencyAction === "delete" && payload.dependencyId === "DEP1", "删除动作与依赖进入载荷");

  console.log("\n[70] 项目管理 · 新建：字段、项目集与计划日期");
  await sendDraft(F.projectCreate);
  assert((await cardText()).includes("待确认的项目操作"), "卡片标题为项目操作");
  assert(await evaluate(`document.querySelector("[data-ai-pj-name]").value === "增长实验平台"`), "项目名称已预填");
  assert(await evaluate(`document.querySelector("[data-ai-pj-set]").value === "PS1"`), "所属项目集已选中");
  assert(await evaluate(`document.querySelector("[data-ai-pj-start]").value === "2027-01-05"`), "计划开始已预填");
  assert(await evaluate(`document.querySelector("[data-ai-pj-end]").value === "2027-02-01"`), "计划结束已预填");
  assert((await confirmText()).includes("确认新建项目"), "按钮为确认新建项目");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 70`, "新建项目确认提交");
  payload = await lastConfirm();
  assert(payload.projectAction === "create" && payload.projectName === "增长实验平台", "新建动作与项目名进入载荷");
  assert(payload.projectSetId === "PS1" && payload.projectTemplate === "standard", "项目集与模板进入载荷");
  assert(payload.plannedStart === "2027-01-05" && payload.plannedEnd === "2027-02-01", "计划日期进入载荷");

  console.log("\n[71] 项目管理 · 删除：必须输入项目全名");
  await sendDraft(F.projectDelete);
  assert((await cardText()).includes("待确认的项目操作"), "卡片标题为项目操作");
  assert((await cardText()).includes("删除项目会解绑其下工作项"), "展示删除影响提示");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未输入全名前按钮禁用");
  await setValue("[data-ai-pj-confirm]", "支付");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "名称不完整仍禁用");
  await setValue("[data-ai-pj-confirm]", "支付平台");
  assert(await evaluate(`!document.querySelector("[data-ai-confirm]").disabled`), "输入全名后按钮可用");
  assert((await confirmText()).includes("确认删除项目"), "按钮为确认删除项目");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 71`, "删除项目确认提交");
  payload = await lastConfirm();
  assert(payload.projectAction === "delete" && payload.projectId === "P1", "删除动作与项目进入载荷");
  assert(payload.projectDeleteConfirm === "支付平台", "项目全名确认进入载荷");

  console.log("\n[72] 项目管理 · 归档");
  await sendDraft(F.projectArchive);
  assert((await cardText()).includes("归档只从默认视图隐藏"), "展示归档不删数据提示");
  assert((await confirmText()).includes("确认归档"), "按钮为确认归档");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 72`, "归档项目确认提交");
  payload = await lastConfirm();
  assert(payload.projectAction === "archive" && payload.projectId === "P1", "归档动作与项目进入载荷");

  console.log("\n[73] 项目管理 · 调整顺序");
  await sendDraft(F.projectReorder);
  assert((await cardText()).includes("参照项目 对账平台"), "展示参照项目");
  assert(await evaluate(`document.querySelector("[data-ai-pj-position]").value === "after"`), "位置为移到参照之后");
  assert((await confirmText()).includes("确认调整顺序"), "按钮为确认调整顺序");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 73`, "项目排序确认提交");
  payload = await lastConfirm();
  assert(payload.projectOrderPosition === "after" && payload.projectOrderAnchorId === "P2", "位置与参照进入载荷");

  console.log("\n[74] 项目集 · 新建");
  await sendDraft(F.projectSetCreate);
  assert((await cardText()).includes("待确认的项目集操作"), "卡片标题为项目集操作");
  assert((await cardText()).includes("项目集只做归组与集级授权"), "展示项目集口径提示");
  assert(await evaluate(`document.querySelector("[data-ai-pset-color]").value === "#336699"`), "标识色已预填");
  assert((await confirmText()).includes("确认新建项目集"), "按钮为确认新建项目集");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 74`, "新建项目集确认提交");
  payload = await lastConfirm();
  assert(payload.setAction === "create" && payload.setName === "增长项目集", "新建动作与名称进入载荷");
  assert(payload.setColor === "#336699" && payload.setPlannedStart === "2026-03-01", "颜色与计划开始进入载荷");

  console.log("\n[75] 项目集 · 删除只解散归组");
  await sendDraft(F.projectSetDelete);
  assert((await cardText()).includes("删除只解散归组"), "展示归组提示");
  assert((await confirmText()).includes("确认删除项目集"), "按钮为确认删除项目集");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 75`, "删除项目集确认提交");
  payload = await lastConfirm();
  assert(payload.setAction === "delete" && payload.setId === "PS1", "删除动作与项目集进入载荷");

  console.log("\n[76] 项目集 · 调整顺序");
  await sendDraft(F.projectSetReorder);
  assert((await cardText()).includes("参照项目集 基础项目集"), "展示参照项目集");
  assert((await confirmText()).includes("确认调整顺序"), "按钮为确认调整顺序");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 76`, "项目集排序确认提交");
  payload = await lastConfirm();
  assert(payload.setOrderPosition === "before" && payload.setOrderAnchorId === "PS2", "位置与参照进入载荷");

  console.log("\n[77] 看板列 · 新建与共享提示");
  await sendDraft(F.columnCreate);
  assert((await cardText()).includes("待确认的看板列操作"), "卡片标题为看板列操作");
  assert((await cardText()).includes("看板列是空间级共享配置"), "展示共享配置提示");
  assert(await evaluate(`document.querySelector("[data-ai-col-rule]").value === "normal"`), "计时规则默认正常计时");
  assert((await confirmText()).includes("确认新建看板列"), "按钮为确认新建看板列");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 77`, "新建看板列确认提交");
  payload = await lastConfirm();
  assert(payload.columnAction === "create" && payload.columnName === "待验收", "新建动作与列名进入载荷");
  assert(payload.columnColor === "#112233" && payload.columnRule === "normal", "颜色与计时规则进入载荷");

  console.log("\n[78] 流转规则 · 保存来源到目标");
  await sendDraft(F.transitionSave);
  assert((await cardText()).includes("待确认的流转规则"), "卡片标题为流转规则");
  assert((await cardText()).includes("待办") && (await cardText()).includes("进行中"), "展示来源列与目标列");
  assert(await evaluate(`document.querySelector("[data-ai-tr-rule]").value === "reason"`), "规则为需填原因");
  assert((await confirmText()).includes("确认保存流转规则"), "按钮为确认保存流转规则");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 78`, "流转规则确认提交");
  payload = await lastConfirm();
  assert(payload.transitionAction === "save" && payload.transitionFrom === "C1", "保存动作与来源列进入载荷");
  assert(payload.transitionTo === "C2" && payload.transitionRule === "reason", "目标列与规则进入载荷");

  console.log("\n[79] 成员 · 调整空间角色");
  await sendDraft(F.memberRole);
  assert((await cardText()).includes("待确认的成员操作"), "卡片标题为成员操作");
  assert((await cardText()).includes("张三"), "展示目标成员");
  assert(await evaluate(`document.querySelector("[data-ai-mem-role]").value === "admin"`), "角色预选管理员");
  assert((await confirmText()).includes("确认调整角色"), "按钮为确认调整角色");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 79`, "成员角色确认提交");
  payload = await lastConfirm();
  assert(payload.memberAction === "role" && payload.memberUserId === "U1", "角色动作与成员进入载荷");
  assert(payload.memberRole === "admin", "新角色进入载荷");

  console.log("\n[80] 成员 · 批量设置部门");
  await sendDraft(F.memberDepartmentBatch);
  assert((await cardText()).includes("批量成员 · 2 位"), "展示批量成员数");
  assert((await cardText()).includes("张三") && (await cardText()).includes("李四"), "展示批量成员");
  assert(await evaluate(`document.querySelector("[data-ai-mem-value]").value === "研发"`), "部门已预填");
  assert((await confirmText()).includes("确认设置部门"), "按钮为确认设置部门");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 80`, "批量部门确认提交");
  payload = await lastConfirm();
  assert(payload.memberUserIds && payload.memberUserIds.length === 2, "批量成员进入载荷");
  assert(payload.memberDepartment === "研发", "部门进入载荷");

  console.log("\n[81] 成员 · 移出需输入姓名");
  await sendDraft(F.memberRemove);
  assert((await confirmText()).includes("确认移出空间"), "按钮为确认移出空间");
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未输入姓名时不可确认");
  await setValue("[data-ai-mem-confirm]", "张三");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "输入姓名后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 81`, "移出成员确认提交");
  payload = await lastConfirm();
  assert(payload.memberAction === "remove" && payload.memberDeleteConfirm === "张三", "移出动作与确认姓名进入载荷");

  console.log("\n[82] 邀请 · 生成定向邀请与项目预分配");
  await sendDraft(F.inviteCreate);
  assert((await cardText()).includes("待确认的邀请操作"), "卡片标题为邀请操作");
  assert((await cardText()).includes("支付") && (await cardText()).includes("营销"), "展示预分配项目");
  assert(await evaluate(`document.querySelectorAll("[data-ai-invite-access]").length === 2`), "每个项目一条权限选择");
  assert(await evaluate(`document.querySelector("[data-ai-invite-email]").value === "a@b.com"`), "受邀邮箱已预填");
  assert((await confirmText()).includes("确认生成邀请"), "按钮为确认生成邀请");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 82`, "邀请生成确认提交");
  payload = await lastConfirm();
  assert(payload.inviteAction === "create" && payload.inviteEmail === "a@b.com", "邀请动作与邮箱进入载荷");
  assert(payload.inviteGrantProjectIds && payload.inviteGrantProjectIds.length === 2, "预分配项目进入载荷");
  assert(payload.inviteGrantAccesses[0] === "read" && payload.inviteGrantAccesses[1] === "write", "项目权限进入载荷");

  console.log("\n[83] 邀请 · 撤销需选择目标");
  await sendDraft(F.inviteRevoke);
  assert((await cardText()).includes("待确认的邀请操作"), "卡片标题为邀请操作");
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未选择邀请时不可确认");
  assert(await evaluate(`document.querySelector("[data-ai-invite-target]").options.length === 2`), "展示候选邀请");
  assert((await cardText()).includes("a***@example.com"), "候选以打码邮箱展示");
  await selectValue("[data-ai-invite-target]", "ABCD2345");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "选择邀请后可确认");
  assert((await confirmText()).includes("确认撤销邀请"), "按钮为确认撤销邀请");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 83`, "撤销邀请确认提交");
  payload = await lastConfirm();
  assert(payload.inviteAction === "revoke" && payload.inviteQuery === "ABCD2345", "撤销动作与邀请定位进入载荷");

  console.log("\n[84] 空间 · 修改名称");
  await sendDraft(F.spaceRename);
  assert((await cardText()).includes("待确认的空间设置"), "卡片标题为空间设置");
  assert((await cardText()).includes("支付空间"), "展示当前空间名称");
  assert(await evaluate(`document.querySelector("[data-ai-space-name]").value === "支付平台"`), "新名称已预填");
  assert((await confirmText()).includes("确认改名"), "按钮为确认改名");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 84`, "空间改名确认提交");
  payload = await lastConfirm();
  assert(payload.spaceAction === "rename" && payload.spaceName === "支付平台", "改名动作与新名称进入载荷");

  console.log("\n[85] 空间 · 删除需输入名称");
  await sendDraft(F.spaceDelete);
  assert((await confirmText()).includes("确认删除空间"), "按钮为确认删除空间");
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未输入名称时不可确认");
  await setValue("[data-ai-space-confirm]", "支付空间");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "输入名称后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 85`, "删除空间确认提交");
  payload = await lastConfirm();
  assert(payload.spaceAction === "delete" && payload.spaceDeleteConfirm === "支付空间", "删除动作与确认名称进入载荷");

  console.log("\n[86] 权限策略 · 发布维护范围勾选");
  await sendDraft(F.policyRelease);
  assert((await cardText()).includes("待确认的权限策略"), "卡片标题为权限策略");
  assert(await evaluate(`document.querySelectorAll("[data-ai-policy-scope]").length === 4`), "列出四种可操作身份");
  assert(await evaluate(`document.querySelector('[data-ai-policy-scope][value="owner"]').checked === true
    && document.querySelector('[data-ai-policy-scope][value="admin"]').checked === true`), "已解析身份预勾选");
  assert((await confirmText()).includes("确认保存权限"), "按钮为确认保存权限");
  await click('[data-ai-policy-scope][value="admin"]');
  await click('[data-ai-policy-scope][value="project_write"]');
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 86`, "权限范围确认提交");
  payload = await lastConfirm();
  assert(payload.policyAction === "release_access", "策略动作进入载荷");
  assert(payload.policyScopes.length === 2 && payload.policyScopes.indexOf("owner") >= 0
    && payload.policyScopes.indexOf("project_write") >= 0, "勾选结果进入载荷");

  console.log("\n[87] 权限策略 · 档位能力勾选与档位切换");
  await sendDraft(F.policyAccess);
  assert((await cardText()).includes("档位能力配置"), "展示档位能力配置");
  assert(await evaluate(`document.querySelector('[data-ai-policy-cap][value="edit_workitem"]').checked === true
    && document.querySelector('[data-ai-policy-cap][value="edit_workitem"]').disabled === true`), "可参与锁定编辑工作项");
  assert(await evaluate(`document.querySelector('[data-ai-policy-cap][value="manage_project"]').checked === true`), "已有能力预勾选");
  await click('[data-ai-policy-cap][value="manage_project"]');
  await click('[data-ai-policy-cap][value="manage_case"]');
  await selectValue("[data-ai-policy-tier]", "test");
  await waitFor(`!!document.querySelector('[data-ai-policy-cap][value="execute_case"]')`, "切到可测试档");
  assert(await evaluate(`document.querySelector('[data-ai-policy-cap][value="execute_case"]').checked === true`), "可测试已有能力预勾选");
  await click('[data-ai-policy-cap][value="manage_test_plan"]');
  await selectValue("[data-ai-policy-tier]", "write");
  await waitFor(`!!document.querySelector('[data-ai-policy-cap][value="edit_workitem"]')`, "切回可参与档");
  assert(await evaluate(`document.querySelector('[data-ai-policy-cap][value="manage_project"]').checked === false
    && document.querySelector('[data-ai-policy-cap][value="manage_case"]').checked === true`), "切档后保留本档修改");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 87`, "档位能力确认提交");
  payload = await lastConfirm();
  assert(payload.policyAction === "access_policy", "策略动作为档位能力");
  assert(payload.policyWriteCaps.indexOf("edit_workitem") >= 0
    && payload.policyWriteCaps.indexOf("manage_case") >= 0
    && payload.policyWriteCaps.indexOf("manage_project") < 0, "可参与能力按勾选进入载荷");
  assert(payload.policyTestCaps.indexOf("execute_case") >= 0
    && payload.policyTestCaps.indexOf("manage_test_plan") >= 0, "可测试能力按勾选进入载荷");
  await shot("policy-card");

  console.log("\n[88] 权限策略 · 成员标签新增值");
  await sendDraft(F.policyLabelAdd);
  assert(await evaluate(`document.querySelector("[data-ai-policy-label-kind]").value === "role"`), "类别预选职能");
  assert((await cardText()).includes("架构师") && (await cardText()).includes("技术总监"), "展示当前自定义字典");
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未填标签值时不可确认");
  await setValue("[data-ai-policy-label-values]", "技术负责人、架构师");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "填写标签值后可确认");
  assert((await confirmText()).includes("确认保存字典"), "按钮为确认保存字典");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 88`, "标签新增确认提交");
  payload = await lastConfirm();
  assert(payload.policyLabelKind === "role" && payload.policyLabelAction === "add", "类别与新增动作进入载荷");
  assert(payload.policyLabelValues.length === 2 && payload.policyLabelValues[1] === "架构师", "顿号分隔的标签值进入载荷");

  console.log("\n[89] 权限策略 · 成员标签移除值");
  await sendDraft(F.policyLabelRemove);
  assert(await evaluate(`document.querySelector("[data-ai-policy-label-kind]").value === "company"`), "类别预选公司");
  assert(await evaluate(`document.querySelector("[data-ai-policy-label-action]").value === "remove"`), "动作预选移除");
  assert((await cardText()).includes("合作伙伴"), "展示当前公司字典");
  assert(await evaluate(`document.querySelector("[data-ai-policy-label-values]").value === "外包"`), "待移除标签已预填");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 89`, "标签移除确认提交");
  payload = await lastConfirm();
  assert(payload.policyLabelKind === "company" && payload.policyLabelAction === "remove", "类别与移除动作进入载荷");
  assert(payload.policyLabelValues.length === 1 && payload.policyLabelValues[0] === "外包", "要移除的标签进入载荷");

  console.log("\n[90] 个人资料：未改禁用 / 只改名字不误清邮箱 / 清空邮箱");
  await sendDraft(F.profile);
  assert((await cardText()).includes("待确认的个人资料"), "卡片标题为个人资料");
  assert((await cardText()).includes("kong@example.com"), "展示当前邮箱");
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "没有改动时不可确认");
  await setValue("[data-ai-profile-name]", "孔祥金（AI）");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "改显示名后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 90`, "个人资料确认提交");
  payload = await lastConfirm();
  assert(payload.profileDisplayName === "孔祥金（AI）", "新显示名进入载荷");
  assert(payload.profileEmail === undefined, "未动邮箱时不提交邮箱，避免误清");

  await sendDraft(F.profileClear);
  assert(await evaluate(`document.querySelector("[data-ai-profile-email]").value === ""`), "清空场景邮箱输入为空");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 91`, "清空邮箱确认提交");
  payload = await lastConfirm();
  assert(payload.profileEmail === "", "留空邮箱以空串提交表示清除");

  console.log("\n[91] 通知偏好：渠道开关 / 定时提醒站内必收");
  await sendDraft(F.notifyPref);
  assert((await cardText()).includes("待确认的通知偏好"), "卡片标题为通知偏好");
  assert(await evaluate(`document.querySelector("[data-ai-np-inapp]").checked === true`), "草稿站内开关为开");
  assert(await evaluate(`document.querySelector("[data-ai-np-wecom]").checked === true`), "草稿企微开关为开");
  await evaluate(`(() => { const el = document.querySelector("[data-ai-np-email]"); el.click(); return true; })()`);
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 92`, "通知偏好确认提交");
  payload = await lastConfirm();
  assert(payload.notifyPrefEventType === "task_assigned" && payload.notifyPrefEmail === true, "事件与邮件渠道进入载荷");
  assert(payload.notifyPrefInApp === true && payload.notifyPrefWecom === true, "站内与企微渠道进入载荷");

  await sendDraft(F.notifyPrefScheduled);
  assert(await evaluate(`document.querySelector("[data-ai-np-inapp]").disabled === true
    && document.querySelector("[data-ai-np-inapp]").checked === true`), "定时提醒站内锁定为必收");
  assert(!(await evaluate(`!!document.querySelector("[data-ai-np-wecom]")`)), "不支持企微的事件不显示企微开关");
  assert((await cardText()).includes("该事件暂不支持企业微信推送"), "给出企微不支持说明");
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "渠道未变时不可确认");
  await evaluate(`(() => { const el = document.querySelector("[data-ai-np-email]"); el.click(); return true; })()`);
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "改邮件渠道后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 93`, "定时提醒偏好确认提交");
  payload = await lastConfirm();
  assert(payload.notifyPrefEventType === "scheduled_reminder" && payload.notifyPrefInApp === true, "定时提醒站内强制为开");
  assert(payload.notifyPrefWecom === undefined, "不支持的企微渠道不提交");

  console.log("\n[92] 计时设置：下班必须晚于上班 / 数值进入载荷");
  await sendDraft(F.workHours);
  assert((await cardText()).includes("待确认的计时设置"), "卡片标题为计时设置");
  assert((await cardText()).includes("09:00 – 18:00") && (await cardText()).includes("每天最多 8"), "展示当前计时设置");
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未改动时不可确认");
  await selectValue("[data-ai-work-start]", "10");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "改上班时间后可确认");
  await selectValue("[data-ai-work-end]", "9");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === true`, "下班早于上班时禁用");
  assert((await cardText()).includes("晚于上班时间"), "提示下班时间必须晚于上班");
  await selectValue("[data-ai-work-end]", "19");
  await selectValue("[data-ai-work-max]", "6");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "时段合法后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 94`, "计时设置确认提交");
  payload = await lastConfirm();
  assert(payload.workStartHour === 10 && payload.workEndHour === 19 && payload.workMaxHours === 6, "时段与上限以数字进入载荷");

  console.log("\n[93] 自动化：规则与逾期天数 / 周报订阅 / 立即发送版本报告");
  await sendDraft(F.automationRules);
  assert((await cardText()).includes("待确认的自动化设置"), "卡片标题为自动化设置");
  assert(await evaluate(`document.querySelectorAll("[data-ai-auto-rule]").length === 2`), "列出两条规则开关");
  await evaluate(`(() => { const el = document.querySelector('[data-ai-auto-rule][value="daily_digest"]'); el.click(); return true; })()`);
  await setValue("[data-ai-auto-days]", "31");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === true`, "逾期天数越界时禁用");
  await setValue("[data-ai-auto-days]", "7");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "逾期天数合法后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 95`, "自动化规则确认提交");
  payload = await lastConfirm();
  assert(payload.automationAction === "rules" && payload.automationRules.daily_digest === false
    && payload.automationRules.overdue_reminder === true, "只提交发生变化的规则开关");
  assert(payload.automationOverdueDays === 7, "逾期天数进入载荷");

  await sendDraft(F.automationReport);
  assert((await cardText()).includes("SMTP 邮件未启用"), "邮件未配置时给出渠道提示");
  assert((await cardText()).includes("报告只发给你自己"), "提示报告只发给自己");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 96`, "报告订阅确认提交");
  payload = await lastConfirm();
  assert(payload.automationAction === "report" && payload.reportType === "weekly", "报告类型进入载荷");
  assert(payload.reportEnabled === false && payload.reportChannels === "inapp", "订阅开关与渠道进入载荷");
  assert(payload.reportWeekday === 5 && payload.reportSendHour === 17, "周报星期与时间以数字进入载荷");

  await sendDraft(F.automationSendVersion);
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未选版本时不可发送");
  assert(await evaluate(`!!document.querySelector("[data-ai-report-version]")`), "版本报告给出候选下拉");
  await selectValue("[data-ai-report-version]", "V1");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "选定版本后可发送");
  assert((await cardText()).includes("1.0 收款"), "选定版本回显标题");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 97`, "立即发送确认提交");
  payload = await lastConfirm();
  assert(payload.automationAction === "report_send" && payload.reportType === "version", "发送动作与版本报告进入载荷");
  assert(payload.reportVersionId === "V1", "目标版本进入载荷");

  console.log("\n[94] 管理催办：未匹配提示与补选");
  await sendDraft(F.nudge);
  assert((await cardText()).includes("待确认的催办"), "卡片标题为催办");
  assert((await cardText()).includes("已选 1 / 3"), "展示已选与逾期总数");
  assert((await cardText()).includes("没有唯一匹配到逾期工作项"), "未匹配查询给出提示");
  assert((await cardText()).includes("支付回调重试"), "已选工作项以 chip 展示");
  await selectValue("[data-ai-nudge-task]", "T2");
  await waitFor(`(document.querySelector(".ai-draft-card") || {}).innerText.includes("对账导出（李四）")`, "补选后加入催办清单");
  assert(!(await cardText()).includes("没有唯一匹配到逾期工作项"), "补选后清掉未匹配提示");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 98`, "催办确认提交");
  payload = await lastConfirm();
  assert(payload.nudgeTaskIds.length === 2 && payload.nudgeTaskIds[0] === "T1"
    && payload.nudgeTaskIds[1] === "T2", "已选与补选工作项进入载荷");

  console.log("\n[95] 空间推送：未配置提示与渠道切换");
  await sendDraft(F.notify);
  assert((await cardText()).includes("待确认的空间推送"), "卡片标题为空间推送");
  assert((await cardText()).includes("推送地址与令牌尚未配置"), "未配置时给出人工补齐提示");
  await selectValue("[data-ai-notify-channel]", "serverchan");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 99`, "空间推送确认提交");
  payload = await lastConfirm();
  assert(payload.notifyEnabled === false && payload.notifyInAppEnabled === true, "外部与站内开关进入载荷");
  assert(payload.notifyChannel === "serverchan", "切换后的推送渠道进入载荷");

  console.log("\n[96] 甘特分享：生成只读链接 / 停止分享");
  await sendDraft(F.ganttShareCreate);
  assert((await cardText()).includes("待确认的甘特分享"), "卡片标题为甘特分享");
  assert((await cardText()).includes("当前没有开启甘特分享"), "未开启时给出提示");
  assert((await cardText()).includes("只读链接"), "生成时说明只读链接");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 100`, "生成分享确认提交");
  payload = await lastConfirm();
  assert(payload.ganttShareAction === "create", "生成动作进入载荷");

  await sendDraft(F.ganttShareRevoke);
  assert((await cardText()).includes("share.html?token=abc123"), "展示当前分享链接");
  assert((await cardText()).includes("2026-12-31"), "展示分享有效期");
  assert((await cardText()).includes("旧链接立即失效"), "停止分享给出影响提示");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 101`, "停止分享确认提交");
  payload = await lastConfirm();
  assert(payload.ganttShareAction === "revoke", "停止动作进入载荷");

  console.log("\n[97] 工作项转风险：复用提示 / 候选补选");
  await sendDraft(F.riskFromTask);
  assert((await cardText()).includes("待确认的工作项转风险"), "卡片标题为工作项转风险");
  assert(await evaluate(`document.querySelector("[data-ai-rft-kind]").value === "blocked"`), "风险来源预选阻塞");
  assert((await cardText()).includes("支付回调重试"), "展示已定位工作项");
  assert((await cardText()).includes("同一工作项已有未关闭风险时直接复用"), "说明复用不重复创建");
  await selectValue("[data-ai-rft-kind]", "stagnant");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 102`, "转风险确认提交");
  payload = await lastConfirm();
  assert(payload.taskId === "T1" && payload.riskFromTaskKind === "stagnant", "工作项与风险来源进入载荷");

  await sendDraft(F.riskFromTaskPick);
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未选工作项时不可确认");
  assert(await evaluate(`document.querySelector("[data-ai-rft-task]").options.length === 2`), "展示候选工作项");
  await selectValue("[data-ai-rft-task]", "T2");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "选定工作项后可确认");

  console.log("\n[98] 甘特基线：无基线提示 / 切换操作刷新警示");
  await sendDraft(F.ganttBaselineClear);
  assert((await cardText()).includes("待确认的甘特基线"), "卡片标题为甘特基线");
  assert((await cardText()).includes("还没有拍摄基线"), "无基线时给出提示");
  assert((await cardText()).includes("仅空间主可操作"), "清除操作说明权限");
  await selectValue("[data-ai-gb-action]", "capture");
  await waitFor(`(document.querySelector(".ai-draft-card") || {}).innerText.includes("整份覆盖")`, "切到重拍展示覆盖警示");
  assert((await cardText()).includes("仅空间主/管理员可操作"), "重拍说明权限与覆盖影响");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 103`, "甘特基线确认提交");
  payload = await lastConfirm();
  assert(payload.baselineAction === "capture", "切换后的基线操作进入载荷");

  console.log("\n[99] 分支人工判定：取消必填理由 / 撤销提示");
  await sendDraft(F.branchOutcomeCancel);
  assert((await cardText()).includes("待确认的分支人工判定"), "卡片标题为分支人工判定");
  assert((await cardText()).includes("feat/login"), "展示已定位分支");
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未填理由时不可确认");
  await selectValue("[data-ai-bo-outcome]", "clear");
  await waitFor(`(document.querySelector(".ai-draft-card") || {}).innerText.includes("远程合并事实")`, "撤销判定给出重算提示");
  await selectValue("[data-ai-bo-outcome]", "canceled");
  await waitFor(`document.querySelector("[data-ai-bo-reason]") !== null`, "切回取消展示理由输入");
  await setValue("[data-ai-bo-reason]", "需求取消");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "填写理由后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 104`, "分支判定确认提交");
  payload = await lastConfirm();
  assert(payload.branchOutcome === "canceled" && payload.branchOutcomeIds[0] === "B1", "判定结果与分支进入载荷");
  assert(payload.branchOutcomeReason === "需求取消", "理由进入载荷");

  console.log("\n[100] 发布准备：提醒范围与渠道 / 确认工作项");
  await sendDraft(F.releasePrepNotify);
  assert((await cardText()).includes("待确认的发布准备"), "卡片标题为发布准备");
  assert((await cardText()).includes("1.2 回归发布"), "展示发布计划");
  assert((await cardText()).includes("当前范围匹配 5 人"), "展示匹配人数");
  assert(await evaluate(`document.querySelector('[data-ai-prep-channel][value="email"]').checked === true`), "邮件渠道预勾选");
  await selectValue("[data-ai-prep-scope]", "owners");
  await click('[data-ai-prep-channel][value="email"]');
  await click("[data-ai-prep-only-unconfirmed]");
  await setValue("[data-ai-prep-note]", "请周五前完成");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 105`, "发布准备提醒确认提交");
  payload = await lastConfirm();
  assert(payload.planId === "RP1" && payload.prepAction === "notify", "计划与提醒动作进入载荷");
  assert(payload.prepScope === "owners" && payload.prepOnlyUnconfirmed === true, "提醒范围与仅未确认进入载荷");
  assert(payload.prepChannels.length === 1 && payload.prepChannels[0] === "in_app", "渠道按勾选进入载荷");
  assert(payload.prepNote === "请周五前完成", "补充说明进入载荷");

  await sendDraft(F.releasePrepCheck);
  assert(await evaluate(`document.querySelector("[data-ai-confirm]").disabled === true`), "未选工作项与结果时不可确认");
  assert((await cardText()).includes("待确认 2 / 共 3 项"), "展示我的确认进度");
  await selectValue("[data-ai-prep-task]", "T1");
  await selectValue("[data-ai-prep-state]", "ok");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "选好工作项与结果后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 106`, "确认工作项提交");
  payload = await lastConfirm();
  assert(payload.prepTaskId === "T1" && payload.prepState === "ok", "工作项与确认结果进入载荷");

  console.log("\n[101] 优先级显示：未改动禁用 / 改名换色 / 恢复默认");
  await sendDraft(F.priorityUpdate);
  assert((await cardText()).includes("待确认的优先级设置"), "卡片标题为优先级设置");
  assert((await cardText()).includes("P0 紧急"), "展示当前显示名");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未改动时不可确认");
  await setValue("[data-ai-pri-name]", "立刻");
  await setValue("[data-ai-pri-color]", "#FF0000");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "改名换色后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 107`, "优先级更新确认提交");
  payload = await lastConfirm();
  assert(payload.priorityAction === "update" && payload.priorityCode === "P0", "更新动作与档位进入载荷");
  assert(payload.priorityName === "立刻" && payload.priorityColor === "#FF0000", "显示名与颜色进入载荷");

  await sendDraft(F.priorityReset);
  assert((await cardText()).includes("回到内置默认"), "恢复默认给出影响提示");
  assert((await confirmText()).includes("确认恢复默认"), "确认按钮为恢复默认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 108`, "恢复默认确认提交");
  payload = await lastConfirm();
  assert(payload.priorityAction === "reset", "恢复动作进入载荷");

  console.log("\n[102] 周五补记：选择对象与处理方式 / 提交警示");
  await sendDraft(F.catchupDecision);
  assert((await cardText()).includes("待确认的补记操作"), "卡片标题为补记操作");
  assert((await cardText()).includes("本周 2026-12-07 ~ 2026-12-11"), "展示本周范围与状态");
  assert((await cardText()).includes("待处理 2 / 共 3 条"), "展示待处理数量");
  assert(await evaluate(`!!document.querySelector("[data-ai-confirm]").disabled`), "未选对象时不可确认");
  await selectValue("[data-ai-cu-target]", "task:K1");
  await waitFor(`!!document.querySelector("[data-ai-cu-decision]")`, "选定对象后展示处理方式");
  await selectValue("[data-ai-cu-decision]", "accept");
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "选定处理方式后可确认");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 109`, "补记决策确认提交");
  payload = await lastConfirm();
  assert(payload.catchupAction === "decision" && payload.catchupDraftKey === "task:K1", "对象与动作进入载荷");
  assert(payload.catchupDecision === "accept" && payload.catchupKind === "work", "处理方式与类型进入载荷");

  await sendDraft(F.catchupSubmit);
  assert((await cardText()).includes("5 分钟内可撤销"), "提交给出撤销时限提示");
  await click("[data-ai-confirm]");
  await waitFor(`window.__aiCards.confirms.length === 110`, "提交补记确认提交");
  payload = await lastConfirm();
  assert(payload.catchupAction === "submit" && payload.catchupWeek === "2026-12-07", "提交动作与周进入载荷");

  assert(cdp.exceptions.length === 0, "无未捕获页面异常" + (cdp.exceptions.length ? "：" + cdp.exceptions.join(" | ") : ""));
  console.log(failed ? `\n失败 ${failed} 项` : "\n全部通过");
} catch(error) {
  if(cdp.exceptions.length) console.error("页面异常：\n" + cdp.exceptions.join("\n"));
  try{
    console.error("当前 DOM：" + JSON.stringify(await evaluate(`(() => ({
      view: document.body && document.body.dataset.view,
      panel: document.getElementById("aiPanel") && document.getElementById("aiPanel").hidden,
      card: (document.querySelector(".ai-draft-card") || {}).innerText || "",
      confirms: window.__aiCards && window.__aiCards.confirms.length,
      queue: window.__aiCards && window.__aiCards.queue.length
    }))()`)));
  }catch(domError){ console.error("DOM 诊断失败：" + domError.message); }
  throw error;
} finally {
  try{ chromeProc.kill("SIGTERM"); }catch(error){}
  try{ fs.rmSync(profile, { recursive: true, force: true }); }catch(error){}
}
process.exitCode = failed ? 1 : 0;
