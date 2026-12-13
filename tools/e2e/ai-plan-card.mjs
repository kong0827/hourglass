/* AI 助手多步计划卡 E2E
   覆盖：
     A 假接口下发 intent=plan：卡片行数、依赖徽标、勾选级联禁用；
     B 行内改标题 + 取消某一步：确认请求只带改动字段与 skip；
     C 部分失败：逐行状态、失败原因、重试按钮；
     D 重试只执行未完成步骤，全部完成后按钮收口；
     G 目标补选：未定需求 / 工作项 / 项目行内选择后随确认提交，预选项目不丢；
     E 计划过期（404）：提示重新描述并清空卡片；
     Q/R 五类日常动作（更新需求/子任务/依赖/评论/工时）：渲染、编辑、确认载荷、
         多步创建→依赖注入目标禁用、dep: 候选剥离、未解决与未来工时状态；
    S–W 空字段 touched、执行错误恢复、SSE error、重置取消、会话计划恢复轮询。
    Z1–Z5 测试计划四类卡片：新建计划回填与确认载荷、状态流转、已完成回退原因、
         多候选计划补选与详情补齐、执行人必填与分派载荷。
    AD–AE 批次1 更新卡：文档改名/移目录/移根级、用例字段与步骤整体替换、版本字段清空，
         以及 update_task 标题/类型/严重度/分类与 update_demand 已完成态字段限制。
   运行：node tools/e2e/ai-plan-card.mjs（E2E_MOBILE=1 时 390 视口）
   说明：不需要后端与数据库。静态预览只托管 frontend/，助手接口全部在页面内 mock；
         harness 页跑完即删。截图落 E2E_SHOT_DIR（默认 /tmp）。 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const FRONT = path.join(ROOT, "frontend");
const PORT = Number(process.env.E2E_FRONT_PORT || 8097);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9479);
const SHOT_DIR = process.env.E2E_SHOT_DIR || "/tmp";
const HARNESS = path.join(FRONT, "_ai-plan-harness.html");
const BASE = "http://127.0.0.1:" + PORT + "/hourglass";

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log((cond ? "  PASS " : "  FAIL ") + msg); if (!cond) failed++; };

const harness = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>计划卡 harness</title></head>
<body>
<script type="module">
(async function(){
  try{
  window.__aiStage = "fetch-index";
  var res = await fetch("index.html", { cache:"no-store" });
  var text = await res.text();
  var doc = new DOMParser().parseFromString(text, "text/html");
  doc.querySelectorAll('link[rel="stylesheet"]').forEach(function(l){
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = l.getAttribute("href");
    document.head.appendChild(link);
  });
  var app = doc.querySelector(".app");
  Array.prototype.forEach.call(doc.body.children, function(node){
    if(node.tagName === "SCRIPT") return;
    document.body.appendChild(document.importNode(node, true));
  });

  window.CURRENT_WORKSPACE = "E2Ews01";

  var mode = "main";
  var chatCalls = [];
  var chatStreamCalls = [];
  var deferred = [];
  function later(){
    var resolve, reject;
    var promise = new Promise(function(res, rej){ resolve = res; reject = rej; });
    deferred.push({ resolve:resolve, reject:reject });
    return promise;
  }
  var confirmCalls = [];
  var streamCalls = [];
  var queueCalls = [];
  var cancelCalls = [];
  var reviseCalls = [];
  var taskConfirmCalls = [];
  var statusCalls = 0;
  var planRequests = [];
  var previewCalls = [];
  function json(data, status){
    return Promise.resolve(new Response(JSON.stringify(data), {
      status: status || 200, headers: { "Content-Type": "application/json" }
    }));
  }
  function planA(){
    return { code:0, data:{ intent:"plan", answer:"可以按下面 4 步执行，确认前不会写入。", requestId:"p-e2e-1",
      plan:{ title:"建需求并拆分", summary:"创建 1 个需求，再拆出 2 个工作项并移列", steps:[
        { index:0, action:"create_demand", label:"新建需求「登录页改版」并绑定工作项",
          draft:{ action:"create_demand", title:"登录页改版", itemKind:"新功能", expectDate:"2026-12-15",
            bindTask:true, bindTaskId:"K1", bindTaskTitle:"登录页表单缺失", reqId:"P1", projectName:"项目甲",
            taskCandidates:[{ value:"K1", label:"登录页表单缺失" }] }, missing:[] },
        { index:1, action:"create_task", label:"新建工作项「表单必填校验」（拆分自第 1 步的需求）",
          draft:{ action:"create_task", title:"表单必填校验", itemType:"task", fromDemand:true,
            demandIdFromStep:0, reqId:"P1", projectName:"项目甲", boardColumn:"backlog" }, missing:[] },
        { index:2, action:"create_task", label:"新建工作项「错误提示文案」（拆分自第 1 步的需求）",
          draft:{ action:"create_task", title:"错误提示文案", itemType:"task", fromDemand:true,
            demandIdFromStep:0, reqId:"P1", projectName:"项目甲", boardColumn:"backlog" }, missing:[] },
        { index:3, action:"move_task", label:"移列：第 2 步的工作项 → 进行中",
          draft:{ action:"move_task", taskIdFromStep:1, targetColumn:"doing", targetColumnName:"进行中",
            columns:[{ value:"backlog", label:"待处理" },{ value:"doing", label:"进行中" },{ value:"test", label:"待测试" }] }, missing:[] }
      ] } } };
  }
  function owners(){ return [
    { value:"U2", label:"张三（zhangsan）" },{ value:"U3", label:"李四（lisi）" }
  ]; }
  function agentPlan(){
    return { code:0, data:{ intent:"plan", answer:"建任务、移列并换负责人。", requestId:"p-e2e-agent",
      plan:{ title:"建任务并流转", steps:[
        { index:0, action:"create_task", label:"新建工作项「登录页改版」",
          draft:{ action:"create_task", title:"登录页改版", reqId:"P1", ownerUserId:"U2", ownerName:"张三", ownerOptions:owners() }, missing:[] },
        { index:1, action:"move_task", label:"移到进行中", draft:{ action:"move_task", taskIdFromStep:0, targetColumn:"doing", columns:[] }, missing:[] },
        { index:2, action:"update_task", label:"改负责人为李四", draft:{ action:"update_task", taskIdFromStep:0, ownerUserId:"U3", ownerOptions:owners() }, missing:[] }
      ] } } };
  }
  function createOwnerDraft(auto){
    return { code:0, data:auto
      ? { intent:"answer", answer:"工作项已创建并分配给张三。", executed:{ kind:"task", taskId:"K9", title:"登录页改版", message:"工作项已创建并分配给张三。" } }
      : { intent:"create_task", answer:"建任务并分配给张三。", requestId:"d-e2e-owner",
          draft:{ action:"create_task", title:"登录页改版", reqId:"P1", ownerUserId:"U2", ownerName:"张三", ownerOptions:owners() }, missing:[] } };
  }
  function planUpdate(){
    return { code:0, data:{ intent:"plan", answer:"更新字段后再查询。", requestId:"p-e2e-update",
      plan:{ title:"字段更新", summary:"更新工作项并查询待办", steps:[
        { index:0, action:"update_task", label:"更新工作项「登录页改版」",
          draft:{ action:"update_task", taskId:"K1", taskTitle:"登录页改版", priority:"P2", description:"新描述",
            originalUpdate:{ priority:"P2", description:"新描述" } }, missing:[] },
        { index:1, action:"query", label:"查询我的待办", draft:{ action:"query", queryTool:"open" }, missing:[] }
      ] } } };
  }
  function planClear(){
    return { code:0, data:{ intent:"plan", answer:"只更新指定字段，空值不代表清空。", requestId:"p-e2e-clear",
      plan:{ title:"空字段更新", steps:[
        { index:0, action:"update_task", label:"更新工作项空字段",
          draft:{ action:"update_task", taskId:"K1", priority:"P2", description:"", startDate:"", dueDate:"" }, missing:[] },
        { index:1, action:"update_demand", label:"更新需求空字段",
          draft:{ action:"update_demand", demandId:"D1", priority:"P2", description:"", expectDate:"", plannedStart:"", plannedEnd:"" }, missing:[] }
      ] } } };
  }
  function planClearOnly(){
    return { code:0, data:{ intent:"plan", answer:"仅清空描述。", requestId:"p-e2e-clear-only",
      plan:{ title:"仅清空描述", steps:[
        { index:0, action:"update_task", label:"清空工作项描述",
          draft:{ action:"update_task", taskId:"K1", description:"", clearFields:["description"] }, missing:[] },
        { index:1, action:"update_demand", label:"清空需求描述",
          draft:{ action:"update_demand", demandId:"D1", title:"", itemKind:"", description:"", clearFields:["description"] }, missing:[] }
      ] } } };
  }
  function planSimple(){
    return { code:0, data:{ intent:"plan", answer:"这两步可以一起执行。", requestId:"p-e2e-expire",
      plan:{ title:"批量建任务", summary:"建两个工作项", steps:[
        { index:0, action:"create_task", label:"新建工作项「登录页埋点」",
          draft:{ action:"create_task", title:"登录页埋点", itemType:"task", reqId:"P1" }, missing:[] },
        { index:1, action:"create_task", label:"新建工作项「埋点校验」",
          draft:{ action:"create_task", title:"埋点校验", itemType:"task", reqId:"P1" }, missing:[] }
      ] } } };
  }
  function planReleaseChain(){
    return { code:0, data:{ intent:"plan", answer:"先建版本，再给它建发布计划。", requestId:"p-e2e-release",
      plan:{ title:"建版本并制定发布计划", summary:"新建版本后创建发布计划", steps:[
        { index:0, action:"create_version", label:"新建版本「1.2.0」",
          draft:{ action:"create_version", title:"1.2.0", reqId:"P1", projectName:"项目甲", targetDate:"2026-12-30" }, missing:[] },
        { index:1, action:"save_release_plan", label:"创建发布计划（第 1 步新建的版本）",
          draft:{ action:"save_release_plan", versionIdFromStep:0, releasePlanName:"", releasePlanStatus:"",
            releasePlanEnvironment:"", releasePlanCoverage:"", releasePlanNotes:"", releasePlanRisks:"",
            releasePlanReason:"", releasePlanTaskIds:[], releasePlanTaskQueries:[], releasePlanUnmatchedQueries:[],
            ownerOptions:owners() }, missing:[] }
      ] } } };
  }
  function planTargets(){
    var cols = [{ value:"backlog", label:"待处理" },{ value:"doing", label:"进行中" },{ value:"test", label:"待测试" }];
    return { code:0, data:{ intent:"plan", answer:"目标还没定，先补选再执行。", requestId:"p-e2e-target",
      plan:{ title:"补选目标", summary:"流转需求、移列工作项并新建", steps:[
        { index:0, action:"demand_action", label:"需求流转：需求 → 通过",
          draft:{ action:"demand_action", demandAction:"pass", allowedActions:[], versions:[], demandCandidates:[
            { value:"D1", label:"对账需求" },{ value:"D2", label:"结算需求" }] },
          missing:[{ field:"demandId", label:"目标需求", hint:"命中多条需求，选一条", options:[
            { value:"D1", label:"对账需求" },{ value:"D2", label:"结算需求" }] }] },
        { index:1, action:"move_task", label:"移列：工作项（待选目标列）→ 进行中",
          draft:{ action:"move_task", targetColumn:"doing", targetColumnName:"进行中", columns:cols, taskCandidates:[
            { value:"K2", label:"登录页表单缺失" },{ value:"K3", label:"登录页埋点" }] },
          missing:[{ field:"taskId", label:"目标工作项", options:[
            { value:"K2", label:"登录页表单缺失" },{ value:"K3", label:"登录页埋点" }] }] },
        { index:2, action:"create_task", label:"新建工作项「收尾」",
          draft:{ action:"create_task", title:"收尾", itemType:"task" },
          missing:[{ field:"reqId", label:"所属项目", hint:"已按上下文预选，可改", options:[
            { value:"P1", label:"项目甲", recommended:true, hint:"当前空间唯一可写的项目" },
            { value:"P2", label:"项目乙" }] }] },
        { index:3, action:"create_task", label:"新建工作项「跟进」（拆分自第 1 步的需求）",
          draft:{ action:"create_task", title:"跟进", itemType:"task", fromDemand:true, demandIdFromStep:0 }, missing:[] }
      ] } } };
  }
  function planDaily(){
    return { code:0, data:{ intent:"plan", answer:"已整理日常操作，请核对。", requestId:"p-e2e-daily",
      plan:{ title:"日常操作", summary:"创建任务后补齐需求、依赖、评论与工时", steps:[
        { index:0, action:"create_task", label:"新建工作项「表单校验」",
          draft:{ action:"create_task", title:"表单校验", reqId:"P1" }, missing:[] },
        { index:1, action:"update_demand", label:"更新需求「登录页改版」",
          draft:{ action:"update_demand", demandId:"D1", demandTitle:"登录页改版", priority:"P2", acceptText:"支持手机号登录" }, missing:[] },
        { index:2, action:"add_subtask", label:"新增子任务",
          draft:{ action:"add_subtask", taskId:"K1", taskTitle:"登录页表单缺失", title:"补充错误提示" }, missing:[] },
        { index:3, action:"add_dependency", label:"新增依赖：表单校验 → 登录页表单缺失",
          draft:{ action:"add_dependency", taskCandidates:[
            { value:"K1", label:"登录页表单缺失" },{ value:"dep:K2", label:"表单校验" },{ value:"dep:K3", label:"接口联调" }],
            dependsOnTaskIdFromStep:0, dependencyType:"FS", lagDays:0 }, missing:[] },
        { index:4, action:"add_comment", label:"评论刚新建的工作项并提醒成员",
          draft:{ action:"add_comment", commentTargetType:"task", taskIdFromStep:0, content:"请核对", mentionUserIds:["U2"], mentionOptions:owners() }, missing:[] },
        { index:5, action:"log_time", label:"补记工时",
          draft:{ action:"log_time", taskId:"K1", taskTitle:"登录页表单缺失", timeDate:"", minutes:null, mentionOptions:owners() },
          missing:[{ field:"timeDate", label:"实际工作日期" },{ field:"minutes", label:"工时分钟数" }] }
      ] } } };
  }
  function dailyDraft(action){
    var base = { action:action }, missing = [];
    if(action === "update_task") Object.assign(base, { taskId:"K1", taskTitle:"登录页表单缺失", description:"", clearFields:["description"] });
    if(action === "update_demand") Object.assign(base, { demandCandidates:[{ value:"D1", label:"登录页改版" },{ value:"D2", label:"结算需求" }], priority:"P2", acceptText:"支持手机号登录" });
    if(action === "add_subtask") Object.assign(base, { taskCandidates:[{ value:"K1", label:"登录页表单缺失" },{ value:"K2", label:"表单校验" }], title:"补充错误提示" });
    if(action === "add_dependency") Object.assign(base, { taskCandidates:[{ value:"K1", label:"登录页表单缺失" },{ value:"dep:K2", label:"表单校验" },{ value:"dep:K3", label:"接口联调" }], dependencyType:"FS", lagDays:0 });
    if(action === "add_comment") Object.assign(base, { commentTargetType:"task", taskCandidates:[{ value:"K1", label:"登录页表单缺失" }], demandCandidates:[{ value:"D1", label:"登录页改版" }], content:"请核对", mentionUserIds:["U2"], mentionOptions:owners() });
    if(action === "log_time") Object.assign(base, { taskId:"K1", taskTitle:"登录页表单缺失", timeDate:"2099-01-01", minutes:90, forUserId:"U2", mentionOptions:owners() });
    if(action === "update_demand" || action === "add_subtask" || action === "add_dependency") missing.push({ field:action === "update_demand" ? "demandId" : action === "add_dependency" ? "taskId" : "taskId", label:"目标", options:[] });
    if(action === "add_dependency") missing.push({ field:"dependsOnTaskId", label:"前驱工作项", options:[] });
    if(action === "log_time") missing.push({ field:"timeDate", label:"实际工作日期", hint:"补记日期不能晚于今天" });
    return { code:0, data:{ intent:action, answer:"请核对草稿。", requestId:"d-e2e-" + action, draft:base, missing:missing } };
  }
  function tpOwners(){ return [
    { value:"U2", label:"张三（zhangsan）" },{ value:"U3", label:"李四（lisi）" }
  ]; }
  function tpCreateChat(){
    return { code:0, data:{ intent:"create_test_plan", answer:"请核对计划信息。", requestId:"tp-create",
      draft:{ action:"create_test_plan", reqId:"P1", projectName:"项目甲", title:"回归测试",
        plannedStart:"2026-12-05", plannedEnd:"2026-12-06", note:"范围：登录与支付",
        versions:[{ value:"V1", label:"V1.0" },{ value:"V2", label:"V2.0" }],
        versionId:"V1", versionName:"V1.0",
        ownerOptions:tpOwners(), ownerUserId:"U2", ownerName:"张三" }, missing:[] } };
  }
  function tpStatusChat(){
    return { code:0, data:{ intent:"set_test_plan_status", answer:"请核对状态流转。", requestId:"tp-status",
      draft:{ action:"set_test_plan_status", reqId:"P1", projectName:"项目甲", planId:"TP1", planTitle:"回归测试",
        planCurrentStatus:"running", planCurrentStatusName:"进行中", planCaseCount:5,
        versionId:"V1", versionName:"V1.0", planStatus:"done" }, missing:[] } };
  }
  function tpRollbackChat(){
    return { code:0, data:{ intent:"set_test_plan_status", answer:"从已完成回退需要填写原因。", requestId:"tp-rollback",
      draft:{ action:"set_test_plan_status", reqId:"P1", projectName:"项目甲", planId:"TP1", planTitle:"回归测试",
        planCurrentStatus:"done", planCurrentStatusName:"已完成", planCaseCount:5,
        versionId:"V1", versionName:"V1.0", planStatus:"draft" },
      missing:[{ field:"note", label:"从已完成回退的原因" }] } };
  }
  function tpAddCasesChat(){
    return { code:0, data:{ intent:"add_test_plan_cases", answer:"命中多条测试计划，请先选一条。", requestId:"tp-add",
      draft:{ action:"add_test_plan_cases", reqId:"P1", projectName:"项目甲", planQuery:"回归",
        planCandidates:[{ value:"TP1", label:"回归测试" },{ value:"TP2", label:"回归冒烟" }] },
      missing:[{ field:"planId", label:"测试计划", hint:"匹配到多条测试计划，请选择一条",
        options:[{ value:"TP1", label:"回归测试" },{ value:"TP2", label:"回归冒烟" }] }] } };
  }
  function tpAssignChat(){
    return { code:0, data:{ intent:"assign_test_plan_cases", answer:"请确认执行人。", requestId:"tp-assign",
      draft:{ action:"assign_test_plan_cases", reqId:"P1", projectName:"项目甲", planId:"TP1", planTitle:"回归测试",
        planCurrentStatus:"running", planCurrentStatusName:"进行中", planCaseCount:4,
        versionId:"V1", versionName:"V1.0", ownerOptions:tpOwners(), ownerUserId:"U2", ownerName:"张三" },
      missing:[] } };
  }
  function tpPlanDetail(id){
    var smoke = id === "TP2";
    return { code:0, data:{ plan:{ id:id, reqId:"P1", name:smoke ? "回归冒烟" : "回归测试",
        status:smoke ? "running" : "done", versionId:smoke ? "V2" : "V1",
        versionName:smoke ? "V2.0" : "V1.0", caseCount:smoke ? 2 : 5 },
      passRate:null, assigneeStats:[] } };
  }
  function linkDemandDraft(){    return { code:0, data:{ intent:"update_task", answer:"已按同项目需求整理。", requestId:"d-e2e-link",
      draft:{ action:"update_task", taskId:"K1", taskTitle:"登录页表单缺失",
        linkDemandId:"D1", linkDemandTitle:"对账需求", linkDemandQuery:"对账",
        demandCandidates:[{ value:"D1", label:"对账需求 · DM-012" },{ value:"D2", label:"结算需求 · DM-013" }] }, missing:[] } };
  }
  function linkDemandMissDraft(){
    return { code:0, data:{ intent:"update_task", answer:"没有匹配到可关联的需求。", requestId:"d-e2e-link-miss",
      draft:{ action:"update_task", taskId:"K1", taskTitle:"登录页表单缺失", linkDemandQuery:"对账" }, missing:[] } };
  }
  function docDraft(){
    return { code:0, data:{ intent:"update_doc", answer:"匹配到两篇文档，选中后再改。", requestId:"d-e2e-doc",
      draft:{ action:"update_doc", docQuery:"登录页", docCandidates:[
        { value:"R1", label:"登录页文档" },{ value:"R2", label:"登录页改版说明" }] }, missing:[] } };
  }
  function docEditDraft(){
    return { code:0, data:{ intent:"update_doc", answer:"请核对要更新的文档字段。", requestId:"d-e2e-doc-edit",
      draft:{ action:"update_doc", docId:"R1", docTitle:"登录页文档", reqId:"P1", projectName:"项目甲",
        title:"登录页文档", docCategoryId:"C11", docCategoryName:"登录",
        docCategoryOptions:[{ value:"C10", label:"产品文档" },{ value:"C11", label:"登录" }],
        docParentId:"R3", docParentCandidates:[{ value:"R3", label:"登录页接口" }] }, missing:[] } };
  }
  function caseDraft(){
    return { code:0, data:{ intent:"update_case", answer:"匹配到两条用例，选中后再改。", requestId:"d-e2e-case",
      draft:{ action:"update_case", caseQuery:"登录校验", caseCandidates:[
        { value:"TC1", label:"登录校验-正常" },{ value:"TC2", label:"登录校验-失败" }] }, missing:[] } };
  }
  function caseEditDraft(){
    return { code:0, data:{ intent:"update_case", answer:"请核对要更新的用例字段。", requestId:"d-e2e-case-edit",
      draft:{ action:"update_case", caseId:"TC1", caseTitle:"登录校验-正常", reqId:"P1", projectName:"项目甲",
        title:"登录校验-正常（改）", precondition:"已登录", testData:"账号 A", priority:"P1",
        caseType:"api", stage:"regress", caseModuleId:"M2",
        caseModuleOptions:[{ value:"M1", label:"登录" },{ value:"M2", label:"鉴权" }],
        steps:[{ action:"输入账号密码", expected:"登录成功" },{ action:"刷新页面", expected:"保持登录" }] }, missing:[] } };
  }
  function versionDraft(){
    return { code:0, data:{ intent:"update_version", answer:"匹配到两个版本，选中后再改。", requestId:"d-e2e-version",
      draft:{ action:"update_version", versionQuery:"V1", versionCandidates:[
        { value:"V1", label:"V1.0" },{ value:"V2", label:"V2.0" }] }, missing:[] } };
  }
  function versionEditDraft(){
    return { code:0, data:{ intent:"update_version", answer:"请核对要更新的版本字段。", requestId:"d-e2e-version-edit",
      draft:{ action:"update_version", versionId:"V1", versionTitle:"V1.0", reqId:"P1", projectName:"项目甲",
        title:"V1.0", description:"首个正式版本", startDate:"2026-12-01", targetDate:"2026-12-20" }, missing:[] } };
  }
  function taskExtendDraft(){
    return { code:0, data:{ intent:"update_task", answer:"请核对要更新的工作项字段。", requestId:"d-e2e-task-extend",
      draft:{ action:"update_task", taskId:"K1", taskTitle:"登录页表单缺失", reqId:"P1", projectName:"项目甲",
        title:"登录页表单必填校验", itemType:"task", priority:"P2",
        taskCategoryId:"C1", taskCategoryName:"登录",
        taskCategoryOptions:[{ value:"C1", label:"登录" },{ value:"C2", label:"支付" }] }, missing:[] } };
  }
  function demandExtendDraft(){
    return { code:0, data:{ intent:"update_demand", answer:"请核对需求更新字段。", requestId:"d-e2e-demand-extend",
      draft:{ action:"update_demand", demandCandidates:[
        { value:"D1", label:"登录页改版" },{ value:"D3", label:"结算需求" }],
        priority:"P2", acceptText:"支持手机号登录" }, missing:[] } };
  }
  function planQuery(){
    return { code:0, data:{ intent:"plan", answer:"先查询再汇总。", requestId:"p-e2e-query",
      plan:{ title:"只读查询", summary:"检查当前项目", steps:[
        { index:0, action:"query", label:"查询项目健康度",
          draft:{ action:"query", title:"项目健康度", queryTool:"project.health" }, missing:[] }
      ] } } };
  }
  function sse(events){
    var text = events.map(function(ev){ return "event: " + ev.event + "\\ndata: " +
      (typeof ev.data === "string" ? ev.data : JSON.stringify(ev.data)) + "\\n\\n"; }).join("");
    return new Response(text, { status:200, headers:{ "Content-Type":"text/event-stream" } });
  }
  function targetResult(body){
    var results = [0, 1, 2, 3].map(function(i){
      return { index:i, status:"ok", kind:i === 0 ? "demand" : "task",
        id:"X" + i, title:"", href:"", message:"已完成" };
    });
    return { code:0, data:{ planRequestId:body.requestId, failed:false,
      summary:"共 4 步：成功 4", results:results } };
  }
  function firstResult(body){
    return { code:0, data:{ planRequestId:body.requestId, failed:true,
      summary:"共 4 步：成功 2、失败 1、跳过 1", results:[
        { index:0, status:"ok", kind:"demand", id:"D9", title:"登录页改版",
          href:"#/demands?demand=D9", message:"已创建需求并绑定到工作项" },
        { index:1, status:"ok", kind:"task", id:"K7", title:"表单必填校验",
          href:"#/board?task=K7", message:"已拆分到「待处理」" },
        { index:2, status:"skipped", message:"已取消，不执行" },
        { index:3, status:"failed", message:"工作项状态已变化，请刷新后重试" }
      ] } };
  }
  function retryResult(body){
    return { code:0, data:{ planRequestId:body.requestId, failed:false,
      summary:"共 4 步：成功 3、跳过 1", results:[
        { index:0, status:"ok", kind:"demand", id:"D9", title:"登录页改版",
          href:"#/demands?demand=D9", message:"已创建需求并绑定到工作项" },
        { index:1, status:"ok", kind:"task", id:"K7", title:"表单必填校验",
          href:"#/board?task=K7", message:"已拆分到「待处理」" },
        { index:2, status:"skipped", message:"已取消，不执行" },
        { index:3, status:"ok", kind:"task", id:"K7", title:"表单必填校验",
          href:"#/board?task=K7", message:"工作项已移动到「进行中」" }
      ] } };
  }
  window.fetch = function(url, opts){
    var u = String(url);
    if(u.indexOf("/api/ai/assistant/plans/") >= 0) planRequests.push({ method:opts.method || "GET", url:u, mode:mode });
    if(u.indexOf("/api/ai/assistant/bootstrap") >= 0){
      return json({ code:0, data:{ role:"owner", aiReady:true, aiSourceName:"模型", canCreate:true,
        aiStatus:"", privacyNotice:"", suggestions:[], projects:[{ id:"P1", name:"项目甲" }] } });
    }
    if(u.indexOf("/api/ai/assistant/chat/stream") >= 0){
      chatStreamCalls.push(JSON.parse(opts.body));
      if(mode === "chatStream500") return json({ code:500, message:"流式服务失败" }, 500);
      if(mode === "chatStream409") return json({ code:409, message:"请求冲突" }, 409);
      if(mode === "chatStream429") return json({ code:429, message:"请求过于频繁" }, 429);
      if(mode === "chatStream200") return json({ code:0, data:{} });
      if(mode === "chatStreamNetwork") return Promise.reject(new TypeError("Failed to fetch"));
      if(mode === "chatStreamTimeout") return new Promise(function(resolve, reject){
        if(opts.signal) opts.signal.addEventListener("abort", function(){
          var timeoutErr = new Error("The operation was aborted"); timeoutErr.name = "AbortError";
          reject(timeoutErr);
        });
      });
      if(mode === "chatStream404") return json({ code:404, message:"not found" }, 404);
      if(mode === "chatStream405") return json({ code:405, message:"not allowed" }, 405);
      return json({ code:404, message:"stream unavailable" }, 404);
    }
    if(u.indexOf("/api/ai/assistant/chat") >= 0){
      chatCalls.push(JSON.parse(opts.body));
      var last = chatCalls[chatCalls.length - 1].messages;
      var asked = last.length ? last[last.length - 1].content : "";
      if(asked.indexOf("建回归测试计划") >= 0) return json(tpCreateChat());
      if(asked.indexOf("把回归计划标记完成") >= 0) return json(tpStatusChat());
      if(asked.indexOf("改回草稿") >= 0) return json(tpRollbackChat());
      if(asked.indexOf("带入版本用例") >= 0 || asked.indexOf("版本用例") >= 0) return json(tpAddCasesChat());
      if(asked.indexOf("分派给张三") >= 0) return json(tpAssignChat());
      if(asked.indexOf("改文档已选") >= 0) return json(docEditDraft());
      if(asked.indexOf("改文档") >= 0) return json(docDraft());
      if(asked.indexOf("改用例已选") >= 0) return json(caseEditDraft());
      if(asked.indexOf("改用例") >= 0) return json(caseDraft());
      if(asked.indexOf("改版本已选") >= 0) return json(versionEditDraft());
      if(asked.indexOf("改版本") >= 0) return json(versionDraft());
      if(asked.indexOf("扩展字段：工作项") >= 0) return json(taskExtendDraft());
      if(asked.indexOf("扩展字段：需求") >= 0) return json(demandExtendDraft());
      if(asked.indexOf("只读查询") >= 0) return json(planQuery());
      if(asked.indexOf("自动授权") >= 0) return json(createOwnerDraft(true));
      if(asked.indexOf("交给张三") >= 0) return json(createOwnerDraft(false));
      if(asked.indexOf("建任务移列换人") >= 0) return json(agentPlan());
      if(asked.indexOf("更新字段") >= 0) return json(planUpdate());
      if(asked.indexOf("日常操作") >= 0) return json(planDaily());
      if(asked.indexOf("发布计划链") >= 0) return json(planReleaseChain());
      if(asked.indexOf("回归") >= 0) return json(planClear());
      if(asked.indexOf("仅清空描述") >= 0) return json(planClearOnly());
      if(asked.indexOf("关联需求未命中") >= 0) return json(linkDemandMissDraft());
      if(asked.indexOf("关联需求") >= 0) return json(linkDemandDraft());
      var daily = ["update_task", "update_demand", "add_subtask", "add_dependency", "add_comment", "log_time"].filter(function(a){ return asked.indexOf(a) >= 0; })[0];
      if(daily) return json(dailyDraft(daily));
      return json(chatCalls.length === 1 ? planA() : chatCalls.length === 2 ? planTargets() : planSimple());
    }
    if(u.indexOf("/api/ai/assistant/preview") >= 0){
      var pvBody = JSON.parse(opts.body);
      previewCalls.push(pvBody);
      if(mode === "previewBlocked") return json({ code:0, data:{ requestId:pvBody.requestId, action:"update_demand",
        kind:"demand", title:"登录页改版", canExecute:false, message:"预检发现无法执行",
        warnings:["你对该项目只有查看权限"], changes:[] } });
      return json({ code:0, data:{ requestId:pvBody.requestId, action:"update_demand",
        kind:"demand", title:"登录页改版", canExecute:true, message:"预检完成，共 1 项变化",
        warnings:[], changes:[{ field:"acceptText", label:"验收标准", before:"原验收", after:pvBody.acceptText || "" }] } });
    }
    if(u.indexOf("/api/ai/assistant/tasks/confirm") >= 0){
      var taskConfirmBody = JSON.parse(opts.body);
      taskConfirmCalls.push(taskConfirmBody);
      if(String(taskConfirmBody.requestId || "").indexOf("tp-") === 0){
        return json({ code:0, data:{ kind:"test_plan", title:"回归测试", href:"#/testcases",
          statusName:"草稿", message:"测试计划已处理。" } });
      }
      if(taskConfirmBody.requestId === "d-e2e-doc") return json({ code:0, data:{ kind:"doc", title:"登录页文档",
        href:"#/requirements?doc=R1&view=read", message:"文档已更新。" } });
      if(taskConfirmBody.requestId === "d-e2e-doc-edit") return json({ code:0, data:{ kind:"doc", title:"登录页文档（新）",
        href:"#/requirements?doc=R1&view=read", message:"文档已更新。" } });
      if(taskConfirmBody.requestId === "d-e2e-case-edit") return json({ code:0, data:{ kind:"case",
        title:"登录校验-正常（改）", href:"#/testcases", message:"用例已更新。" } });
      if(taskConfirmBody.requestId === "d-e2e-version-edit") return json({ code:0, data:{ kind:"version",
        title:"V1.1", href:"#/version?id=V1&reqId=P1", message:"版本已更新。" } });
      if(mode === "confirmHoldSuccess") return later().then(function(){ return { code:0, data:{ kind:"task", taskId:"K9", title:"旧草稿", message:"旧确认完成。" } }; });
      if(mode === "confirmHold403") return later().then(function(){ throw { code:403, message:"旧确认无权" }; });
      if(mode === "confirmHold404") return later().then(function(){ throw { code:404, message:"旧确认不存在" }; });
      return json({ code:0, data:{ kind:"task", taskId:"K9", title:"登录页改版", message:"工作项已更新。" } });
    }
    if(u.indexOf("/api/ai/assistant/plans/") >= 0 && u.indexOf("/stream") >= 0){
      var streamBody = JSON.parse(opts.body);
      streamCalls.push(streamBody);
      if(mode === "recover500" || mode === "recoverMissing") return json({ code:500, message:"执行中断" }, 500);
      if(mode === "recover200") return json({ code:0, data:{ status:"running" } });
      if(mode === "streamHold") return later().then(function(){ return sse([]); });
      if(mode === "streamStepHold") return Promise.resolve(new Response(new ReadableStream({ start:function(controller){
        controller.enqueue(new TextEncoder().encode('event: open\\ndata: ok\\n\\nevent: step\\ndata: {"stepNo":0,"status":"ok","message":"第一步完成"}\\n\\n'));
      } }), { status:200, headers:{ "Content-Type":"text/event-stream" } }));
      if(mode === "recover409") return json({ code:409, message:"计划状态冲突" }, 409);
      if(mode === "streamError") return Promise.resolve(sse([
        { event:"open", data:"ok" },
        { event:"error", data:{ code:409, message:"服务端已中止该计划" } }
      ]));
      if(mode !== "stream") return json({ code:404, message:"stream unavailable" }, 404);
      return Promise.resolve(sse([
        { event:"open", data:"ok" },
        { event:"step", data:{ stepNo:0, status:"ok", message:"第一步完成", resultJson:JSON.stringify({ kind:"task", id:"S1", href:"#/board?task=S1" }) } },
        { event:"final", data:{ runId:streamBody.requestId, status:"completed", failed:false,
          summary:"共 2 步：成功 2", results:[
            { index:0, status:"ok", kind:"task", id:"S1", href:"#/board?task=S1", message:"第一步完成" },
            { index:1, status:"ok", kind:"task", id:"S2", href:"#/board?task=S2", message:"第二步完成" }
          ] } }
      ]));
    }
    if(u.indexOf("/api/ai/assistant/plans/") >= 0 && u.indexOf("/queue") >= 0){
      var queueBody = JSON.parse(opts.body);
      queueCalls.push(queueBody);
      if(mode === "hold") return json({ code:0, data:{ runId:queueBody.requestId, status:"running", failed:false,
        summary:"计划正在执行", results:[] } });
      if(mode === "queueHold") return later().then(function(){ return { code:0, data:{ runId:queueBody.requestId, status:"queued", failed:false, results:[] } }; });
      return json({ code:0, data:{ runId:queueBody.requestId, status:"queued", failed:false,
        summary:"共 2 步：成功 0、失败 0、跳过 0", results:[
          { index:0, status:"pending", message:"" },{ index:1, status:"pending", message:"" }
        ] } });
    }
    if(u.indexOf("/api/ai/assistant/plans/") >= 0 && opts.method === "GET"){
      statusCalls++;
      if(mode === "holdPoll") return later().then(function(){ return { code:0, data:{ runId:"p-e2e-clear", status:"completed", failed:false, results:[] } }; });
      if(mode === "recover404" || mode === "recoverMissing" || mode === "expire") return json({ code:404, message:"计划已过期或不存在" }, 404);
      if(mode === "recoverDraft" || mode === "recover500" || mode === "recover409" || mode === "recover200" || mode === "streamError") return json({ code:0, data:{ runId:"p-e2e-clear", status:"draft", failed:false,
        summary:"尚未执行", results:[] } });
      if(mode === "hold") return json({ code:0, data:{ runId:"p-e2e-clear", status:"running", failed:false,
        summary:"计划正在执行", results:[] } });
      return json({ code:0, data:{ runId:"p-e2e-1", status:statusCalls > 1 ? "completed" : "running", failed:false,
        summary:"共 2 步：成功 2", results:[
          { index:0, status:"ok", kind:"task", id:"K7", href:"#/board?task=K7", message:"已创建" },
          { index:1, status:"ok", kind:"task", id:"K7", href:"#/board?task=K7", message:"已移动" }
        ] } });
    }
    if(u.indexOf("/api/ai/assistant/plans/") >= 0 && u.indexOf("/cancel") >= 0){
      cancelCalls.push(u);
      return json({ code:0, data:{ runId:"p-e2e-1", status:"canceled", cancelRequested:true, failed:false,
        summary:"已取消", results:[] } });
    }
    if(u.indexOf("/api/ai/assistant/plans/") >= 0 && u.indexOf("/revise") >= 0){
      reviseCalls.push(JSON.parse(opts.body));
      return json({ code:0, data:{ intent:"plan", answer:"已整理修正计划，请复核后再次确认。", requestId:"p-e2e-1", plan:planSimple().data.plan } });
    }
    if(u.indexOf("/api/ai/assistant/plans/confirm") >= 0){
      var body = JSON.parse(opts.body);
      confirmCalls.push(body);
      if(mode === "expire" || mode === "recover404") return json({ code:404, message:"计划已过期或不存在，请重新描述一次" });
      if(mode === "target") return json(targetResult(body));
      if(mode === "query") return json({ code:0, data:{ runId:body.requestId, status:"completed", failed:false,
        summary:"共 1 步：成功 1", results:[
          { index:0, status:"ok", kind:"query", message:"项目健康度：正常\\n暂无阻塞风险。" }
        ] } });
      if(mode === "update") return json({ code:0, data:{ runId:body.requestId, status:"completed", failed:false,
        summary:"共 2 步：成功 2", results:[
          { index:0, status:"ok", kind:"task", id:"K1", href:"#/board?task=K1", message:"工作项已更新" },
          { index:1, status:"ok", kind:"query", message:"你有 1 项待办" }
        ] } });
      if(mode === "daily") return json({ code:0, data:{ runId:body.requestId, status:"completed", failed:false,
        summary:"共 6 步：成功 6", results:[0,1,2,3,4,5].map(function(i){ return { index:i, status:"ok", kind:i === 1 || i === 4 ? "demand" : "task", id:"R" + i, message:"已完成" }; }) } });
      if(mode === "reviseFail") return json({ code:0, data:{ runId:body.requestId, status:"failed", failed:true,
        summary:"共 2 步：成功 1、失败 1", results:[
          { index:0, status:"ok", kind:"task", id:"K1", href:"#/board?task=K1", message:"已创建" },
          { index:1, status:"failed", message:"标题重复，请换一个名称" }
        ] } });
      if(mode === "streamFail") return json({ code:0, data:{ runId:body.requestId, status:"failed", failed:true,
        summary:"共 2 步：成功 1、失败 1", results:[
          { index:0, status:"ok", kind:"task", id:"K1", href:"#/board?task=K1", message:"已创建" },
          { index:1, status:"failed", message:"工作项状态已变化，请刷新后重试" }
        ] } });
      return json(mode === "retry" ? retryResult(body) : firstResult(body));
    }
    if(u.indexOf("/api/test-plans/") >= 0 && (opts.method || "GET") === "GET"){
      var tpId = u.split("/api/test-plans/")[1].split("?")[0];
      return json(tpPlanDetail(tpId));
    }
    if(u.indexOf("/api/test-plans") >= 0){
      return json({ code:0, data:{ total:0, offset:0, limit:100, hasMore:false, items:[] } });
    }
    if(u.indexOf("/api/req-docs/") >= 0 && (opts.method || "GET") === "GET"){
      var docId = u.split("/api/req-docs/")[1].split("?")[0];
      var docTitles = { R1:"登录页文档", R2:"登录页改版说明" };
      return json({ code:0, data:{ id:docId, reqId:"P1", title:docTitles[docId] || "文档" } });
    }
    if(u.indexOf("/api/req-docs") >= 0 && (opts.method || "GET") === "GET"){
      return json({ code:0, data:{ total:3, offset:0, limit:500, hasMore:false, items:[
        { id:"R1", reqId:"P1", title:"登录页文档" },
        { id:"R3", reqId:"P1", title:"登录页接口" },
        { id:"R9", reqId:"P2", title:"别的项目文档" }
      ] } });
    }
    if(u.indexOf("/api/doc-categories") >= 0){
      return json({ code:0, data:[
        { id:"C10", reqId:"P1", name:"产品文档", children:[{ id:"C11", reqId:"P1", name:"登录" }] },
        { id:"C20", reqId:"P2", name:"其他项目目录" }
      ] });
    }
    if(u.indexOf("/api/demands/D1") >= 0){
      return json({ code:0, data:{ id:"D1", title:"登录页改版", status:"done", reqId:"P1",
        revision:2, canSchedule:true, plannedStart:"2026-12-01", plannedEnd:"2026-12-10" } });
    }
    if(u.indexOf("/api/demands/D3") >= 0){
      return json({ code:0, data:{ id:"D3", title:"结算需求", status:"review", reqId:"P1",
        revision:1, canSchedule:true } });
    }
    if(u.indexOf("/api/categories") >= 0){
      return json({ code:0, data:[{ id:"DC1", name:"登录" },{ id:"DC2", name:"支付" }] });
    }
    if(u.indexOf("/api/versions") >= 0){
      return json({ code:0, data:[{ id:"V1", name:"V1.0", status:"plan" },{ id:"V2", name:"V2.0", status:"plan" }] });
    }
    if(u.indexOf("/api/demands/D2") >= 0){
      return json({ code:0, data:{ id:"D2", title:"结算需求", status:"review", reqId:"P1",
        revision:1, canSchedule:false, versionName:"" } });
    }
    if(u.indexOf("/api/reqs") >= 0) return json({ code:0, data:[] });
    if(u.indexOf("/api/project-sets") >= 0) return json({ code:0, data:[] });
    if(u.indexOf("/api/board") >= 0) return json({ code:0, data:{ columns:{}, columnDefs:[], meta:{}, counts:{ over:0, today:0, soon:0 } } });
    if(u.indexOf("/api/priorities") >= 0) return json({ code:0, data:[] });
    if(u.indexOf("/api/") >= 0) return json({ code:0, data:null });
    return Promise.reject(new Error("unexpected fetch " + u));
  };
  window.__aiDeferred = deferred;
  window.__aiMock = {
    chatCalls: chatCalls,
    chatStreamCalls: chatStreamCalls,
    confirmCalls: confirmCalls,
    streamCalls: streamCalls,
    queueCalls: queueCalls,
    cancelCalls: cancelCalls,
    reviseCalls: reviseCalls,
    taskConfirmCalls: taskConfirmCalls,
    statusCalls: function(){ return statusCalls; },
    planRequests: planRequests,
    previewCalls: previewCalls,
    setMode: function(m){ mode = m; }
  };

  window.__aiStage = "templates";
  await import("./js/core/templates/index.js");
  var mod = await import("./js/core/assistant.js");
  var state = await import("./js/core/state.js");
  state.rt.currentUser = { id:"U1", name:"回归用户" };
  state.rt.currentWs = { id:"E2Ews01", myRole:"owner" };
  window.__aiStage = "imported";
  mod.initAssistant();
  window.__aiStage = "inited";
  document.querySelector("#aiFab").click();
  window.__aiReady = true;
  }catch(e){ window.__aiErr = String(e && (e.stack || e)); }
})();
</script>
</body>
</html>
`;

fs.writeFileSync(HARNESS, harness);

const server = spawn(process.execPath, [path.join(ROOT, "deploy/local/preview-server.js")], {
  cwd: ROOT,
  env: Object.assign({}, process.env, { FRONTEND_PORT: String(PORT), BACKEND_PORT: "59999" }),
  stdio: "ignore"
});
const chrome = spawn(process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--remote-debugging-port=" + CDP_PORT,
   "--user-data-dir=" + fs.mkdtempSync(path.join(os.tmpdir(), "aip-e2e-")),
   "--no-first-run", "--window-size=1440,1000", "--disable-dev-shm-usage"], { stdio: "ignore" });

let ws;
try {
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try {
      const r = await fetch(BASE + "/index.html");
      up = r.ok;
    } catch (e) { await sleep(200); }
  }
  if (!up) throw new Error("静态预览未就绪：" + BASE);

  let version = null;
  for (let i = 0; i < 50 && !version; i++) {
    try { version = await (await fetch("http://127.0.0.1:" + CDP_PORT + "/json/version")).json(); } catch (e) { await sleep(200); }
  }
  if (!version) throw new Error("Chrome CDP 未就绪");
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener("message", ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
      return;
    }
    if (msg.method === "Debugger.scriptFailedToParse") {
      errors.push("parse " + JSON.stringify(msg.params));
    }
    if (msg.method === "Runtime.exceptionThrown") {
      errors.push((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text);
    }
    if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error" && (msg.params.entry.url || "").indexOf("favicon.ico") < 0) {
      errors.push(msg.params.entry.text + " @ " + (msg.params.entry.url || ""));
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const i = ++id;
    const payload = { id: i, method, params };
    if (sessionId) payload.sessionId = sessionId;
    pending.set(i, { resolve, reject });
    ws.send(JSON.stringify(payload));
  });
  const target = await send("Target.createTarget", { url: "about:blank" });
  const attached = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  const call = (m, p) => send(m, p, sessionId);
  for (const d of ["Page", "Runtime", "Network", "Log", "Debugger"]) await call(`${d}.enable`);
  try { await call("Network.setBypassServiceWorker", { bypass: true }); } catch (e) {}
  try { await call("Network.setCacheDisabled", { cacheDisabled: true }); } catch (e) {}
  await call("Emulation.setDeviceMetricsOverride", process.env.E2E_MOBILE === "1"
    ? { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 }
    : { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 1000 });
  try { await call("Page.bringToFront"); } catch (e) {}

  const evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while (Date.now() < deadline) {
      try { last = await evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
      await sleep(120);
    }
    let diag = "";
    try {
      diag = await evaluate(`JSON.stringify({ url: location.href, rs: document.readyState,
        stage: window.__aiStage || "", err: window.__aiErr || "", fab: !!document.querySelector("#aiFab"),
        app: !!document.querySelector(".app"), slot: !!document.querySelector("#aiDraftSlot"),
        streamCalls: window.__aiMock && window.__aiMock.streamCalls.length,
        confirmCalls: window.__aiMock && window.__aiMock.confirmCalls.length,
        planRequests: window.__aiMock && window.__aiMock.planRequests,
        steps: [].map.call(document.querySelectorAll(".ai-plan-step"), function(x){ return x.className + "@" + (x.querySelector("input") || {}).checked; }) })`);
    } catch (e) { diag = "diag 失败：" + e.message; }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "；页面：" + diag + "；异常："
      + (errors.join(" | ") || "无") + "）");
  };
  const shot = async name => {
    const r = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.data, "base64"));
  };

  await call("Page.navigate", { url: BASE + "/_ai-plan-harness.html" });
  await waitFor("window.__aiReady === true", "harness 初始化");
  await waitFor(`document.querySelector("#aiHeadSub") && document.querySelector("#aiHeadSub").textContent.indexOf("已就绪") >= 0`, "bootstrap 就绪");

  const sendChat = async text => {
    await evaluate(`(function(){
      var input = document.querySelector("#aiInput");
      input.value = ${JSON.stringify(text)};
      input.dispatchEvent(new Event("input", { bubbles:true }));
      document.querySelector("#aiForm").dispatchEvent(new Event("submit", { cancelable:true, bubbles:true }));
      return true;
    })()`);
  };

  const snap = () => evaluate(`(function(){
    var card = document.querySelector(".ai-plan-card");
    if(!card) return null;
    var rows = [].map.call(card.querySelectorAll(".ai-plan-step"), function(s){
      var cb = s.querySelector("[data-ai-plan-check]");
      var badge = s.querySelector(".ai-plan-badge");
      var dep = s.querySelector(".ai-plan-dep");
      var msg = s.querySelector(".ai-plan-msg");
      return {
        cls: s.className,
        label: (s.querySelector(".ai-plan-label") || {}).textContent || "",
        checked: cb ? cb.checked : null,
        disabled: cb ? cb.disabled : null,
        badge: badge ? badge.textContent : "",
        dep: dep ? dep.textContent : "",
        msg: msg ? msg.textContent : ""
      };
    });
    var foot = card.querySelector(".ai-draft-foot");
    return {
      head: (card.querySelector(".ai-draft-head span") || {}).textContent || "",
      rows: rows,
      foot: foot ? foot.textContent.replace(/\\s+/g, " ").trim() : "",
      hint: (card.querySelector("[data-ai-plan-hint]") || {}).textContent || "",
      retry: !!card.querySelector("[data-ai-plan-retry]"),
      confirm: !!card.querySelector("[data-ai-plan-confirm]")
    };
  })()`);

  // ---------- A 渲染与级联 ----------
  await sendChat("给这个工作项建一个需求并绑定，再拆两个任务并移列");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 4`, "计划卡 4 行");
  let s = await snap();
  check(s.rows.length === 4, "A1 计划卡渲染 4 行");
  check(s.head.indexOf("· 4 步") >= 0, "A2 卡片标题带步数");
  check(s.rows[0].label.indexOf("新建需求") >= 0, "A3 第 1 步是新建需求");
  check(s.rows[1].dep.indexOf("依赖第 1 步") >= 0, "A4 拆分步显示依赖徽标");
  check(s.foot.indexOf("执行 4 步") >= 0, "A5 按钮显示执行步数");
  check(s.rows.every(r => r.checked && !r.disabled), "A6 默认全部勾选且可操作");
  await shot("ai-plan-a-render.png");

  await evaluate(`document.querySelector('[data-ai-plan-check="0"]').click(); true`);
  await waitFor(`document.querySelectorAll(".ai-plan-step.off").length === 4`, "取消第 1 步后自身与依赖共 4 行 off");
  s = await snap();
  check(s.rows[0].checked === false, "A7 取消第 1 步后自身未勾选");
  check(s.rows.slice(1).every(r => r.disabled), "A8 依赖它的步骤级联禁用");
  check(s.rows[3].dep.indexOf("前序步骤已取消") >= 0, "A9 级联行注明原因");
  check(s.foot.indexOf("执行 0 步") >= 0, "A10 全部取消后按钮显示 0 步");
  await shot("ai-plan-b-cascade.png");

  await evaluate(`document.querySelector('[data-ai-plan-check="0"]').click(); true`);
  await waitFor(`document.querySelectorAll(".ai-plan-step.off").length === 0`, "恢复勾选后级联解除");
  check(true, "A11 恢复第 1 步后级联解除");

  // ---------- B 行内修改与 skip ----------
  await evaluate(`(function(){
    var el = document.querySelector('[data-ai-plan-edit="title"][data-ai-plan-index="1"]');
    el.value = "表单必填校验（含边界）";
    el.dispatchEvent(new Event("input", { bubbles:true }));
    document.querySelector('[data-ai-plan-check="2"]').click();
    return true;
  })()`);
  await waitFor(`document.querySelector('[data-ai-plan-check="2"]').checked === false`, "第 3 步取消勾选");
  await evaluate(`window.__aiMock.setMode("main"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === 1`, "第一次确认请求");
  let body = await evaluate(`window.__aiMock.confirmCalls[0]`);
  check(JSON.stringify(body.skip) === "[2]", "B1 只把取消的步骤放进 skip");
  check(body.steps.length === 1 && body.steps[0].index === 1, "B2 只提交改动过的步骤");
  check(body.steps[0].title === "表单必填校验（含边界）", "B3 行内改的标题随确认提交");

  // ---------- C 部分失败 ----------
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-failed").length === 1`, "失败行渲染");
  s = await snap();
  check(s.rows[0].badge === "已完成" && s.rows[1].badge === "已完成", "C1 成功步骤显示已完成");
  check(s.rows[2].badge === "已跳过", "C2 取消的步骤显示已跳过");
  check(s.rows[3].badge === "未完成", "C3 失败步骤显示未完成");
  check(s.rows[3].msg.indexOf("状态已变化") >= 0, "C4 失败原因来自服务端");
  check(s.retry && !s.confirm, "C5 失败后出现重试按钮、隐藏执行按钮");
  check(s.hint.indexOf("成功 2") >= 0, "C6 卡片底部如实汇总");
  await shot("ai-plan-c-failed.png");

  // ---------- D 重试 ----------
  await evaluate(`window.__aiMock.setMode("retry"); document.querySelector("[data-ai-plan-retry]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === 2`, "重试请求");
  body = await evaluate(`window.__aiMock.confirmCalls[1]`);
  check(JSON.stringify(body.skip) === "[0,1,2]", "D1 重试只执行未完成步骤");
  check(body.steps.length === 1 && body.steps[0].title === "表单必填校验（含边界）", "D2 重试保留行内修改");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 3`, "重试后 3 行完成");
  s = await snap();
  check(s.rows[3].badge === "已完成", "D3 失败步骤重试成功");
  check(s.foot.indexOf("完成") >= 0 && !s.retry, "D4 全部完成后按钮收口");
  check(s.hint.indexOf("成功 3") >= 0, "D5 汇总更新为成功 3");
  await shot("ai-plan-d-done.png");

  // ---------- G 目标补选 ----------
  await evaluate(`window.__aiMock.setMode("target"); true`);
  await sendChat("把结算需求评审通过，移列登录页埋点，再建个收尾任务");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 4`, "目标补选计划卡");
  const picks = await evaluate(`(function(){
    return {
      demand: !!document.querySelector('[data-ai-plan-edit="demandId"]'),
      task: !!document.querySelector('[data-ai-plan-edit="taskId"]'),
      project: (document.querySelector('[data-ai-plan-edit="reqId"]') || {}).value || "",
      depTask: !!document.querySelector('[data-ai-plan-edit="taskId"][data-ai-plan-index="3"]'),
      depProject: !!document.querySelector('[data-ai-plan-edit="reqId"][data-ai-plan-index="3"]')
    };
  })()`);
  check(picks.demand && picks.task, "G1 未定需求与工作项各给一个下拉");
  check(picks.project === "P1", "G2 推荐项目已预选");
  check(!picks.depTask && !picks.depProject, "G3 依赖前序步骤的行不出现目标下拉");
  await shot("ai-plan-g-targets.png");

  await evaluate(`(function(){
    var el = document.querySelector('.ai-plan-step[data-ai-plan-step="2"] select[data-ai-plan-edit="reqId"]');
    el.value = "P2"; el.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`(document.querySelector('.ai-plan-step[data-ai-plan-step="2"] select[data-ai-plan-edit="reqId"]') || {}).value === "P2"`, "改选项目后仍保留下拉");
  check(true, "G3b 改选项目后下拉仍在且值更新");

  await evaluate(`(function(){
    var el = document.querySelector('[data-ai-plan-edit="demandId"]');
    el.value = "D2"; el.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`(document.querySelector('.ai-plan-step[data-ai-plan-step="0"] .ai-target-title') || {}).textContent && document.querySelector('.ai-plan-step[data-ai-plan-step="0"] .ai-target-title').textContent.indexOf("结算需求") >= 0`, "补选需求后显示目标");
  const demandPicked = await evaluate(`(function(){
    var row = document.querySelector('.ai-plan-step[data-ai-plan-step="0"]');
    var act = row.querySelector('[data-ai-plan-edit="demandAction"]');
    return {
      swap: !!row.querySelector('[data-ai-plan-rebind="demandId"]'),
      action: act ? act.value : ""
    };
  })()`);
  check(demandPicked.action === "pass", "G4 补选需求后按权限带出可执行动作");
  check(demandPicked.swap, "G5 已选需求可以换一个");

  await evaluate(`document.querySelector('.ai-plan-step[data-ai-plan-step="0"] [data-ai-plan-rebind="demandId"]').click(); true`);
  await waitFor(`document.querySelector('[data-ai-plan-edit="demandId"]') && !document.querySelector('[data-ai-plan-edit="demandAction"]')`, "换一个后回到需求下拉");
  check(true, "G6 换一个回到未选状态并清掉旧动作");
  await evaluate(`(function(){
    var el = document.querySelector('[data-ai-plan-edit="demandId"]');
    el.value = "D2"; el.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`(document.querySelector('.ai-plan-step[data-ai-plan-step="0"] .ai-target-title') || {}).textContent && document.querySelector('.ai-plan-step[data-ai-plan-step="0"] .ai-target-title').textContent.indexOf("结算需求") >= 0`, "重选需求");
  await evaluate(`(function(){
    var el = document.querySelector('[data-ai-plan-edit="demandAction"]');
    el.value = "pass"; el.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`(document.querySelector('[data-ai-plan-edit="demandAction"]') || {}).value === "pass"`, "重选动作");

  await evaluate(`(function(){
    var el = document.querySelector('[data-ai-plan-edit="taskId"]');
    el.value = "K3"; el.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`(document.querySelector('.ai-plan-step[data-ai-plan-step="1"] .ai-target-title') || {}).textContent && document.querySelector('.ai-plan-step[data-ai-plan-step="1"] .ai-target-title').textContent.indexOf("登录页埋点") >= 0`, "补选工作项后显示目标");
  check(true, "G7 补选工作项后显示目标名称");

  await evaluate(`document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === 3`, "目标补选确认请求");
  body = await evaluate(`window.__aiMock.confirmCalls[2]`);
  const byIndex = {};
  (body.steps || []).forEach(function(st){ byIndex[st.index] = st; });
  check(byIndex[0] && byIndex[0].demandId === "D2", "G8 选中的需求随确认提交");
  check(byIndex[1] && byIndex[1].taskId === "K3", "G9 选中的工作项随确认提交");
  check(byIndex[2] && byIndex[2].reqId === "P2", "G10 改选后的项目随确认提交");
  check(!byIndex[3], "G11 依赖步骤不提交目标改动");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 4`, "目标补选执行完成");

  // ---------- H SSE 逐步执行 ----------
  const streamBase = await evaluate(`window.__aiMock.streamCalls.length`);
  await evaluate(`window.__aiMock.setMode("stream"); true`);
  await sendChat("流式执行两个任务");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "流式计划卡");
  await evaluate(`document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.streamCalls.length === ${streamBase + 1}`, "优先请求计划 SSE");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 2`, "SSE final 渲染两步完成");
  s = await snap();
  check(s.foot.indexOf("完成") >= 0, "H1 SSE 完成后按钮收口");
  check(await evaluate(`window.__aiMock.streamCalls[${streamBase}].requestId === "p-e2e-expire"`), "H2 SSE 使用计划 id");

  // ---------- I SSE 失败回退旧 confirm ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("流式失败后回退");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "回退计划卡");
  await evaluate(`window.__aiMock.setMode("streamFail"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === 4`, "SSE 不可用时回退 confirm");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-failed").length === 1`, "回退结果渲染");
  check(true, "I1 流式失败仍可通过原接口完成并渲染结果");

  // ---------- J 后台队列与取消 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("提交后台执行");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "后台计划卡");
  await evaluate(`document.querySelector("[data-ai-plan-queue]").click(); true`);
  await waitFor(`window.__aiMock.queueCalls.length === 1`, "后台队列请求");
  await waitFor(`(document.querySelector(".ai-draft-foot") || {}).textContent.indexOf("后台等待执行") >= 0`, "后台等待状态");
  check(await evaluate(`window.__aiMock.queueCalls[0].background === true`), "J1 后台请求标记 background");
  await evaluate(`document.querySelector("[data-ai-plan-cancel]").click(); true`);
  await waitFor(`window.__aiMock.cancelCalls.length === 1`, "取消请求");
  await waitFor(`(document.querySelector(".ai-draft-foot") || {}).textContent.indexOf("已取消执行") >= 0`, "取消完成状态");
  check(true, "J2 后台执行可取消");

  // ---------- K 失败行修正计划 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("执行一个会失败的计划");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "待修正计划卡");
  await evaluate(`window.__aiMock.setMode("reviseFail"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-failed").length === 1`, "待修正失败行");
  await evaluate(`document.querySelector("[data-ai-plan-revise]").click(); true`);
  await waitFor(`document.querySelector(".modal-layer.open textarea")`, "修正输入框");
  await evaluate(`(function(){ var t = document.querySelector(".modal-layer.open textarea"); t.value = "把第二步改名"; t.closest("form").dispatchEvent(new Event("submit", { cancelable:true, bubbles:true })); return true; })()`);
  await waitFor(`window.__aiMock.reviseCalls.length === 1`, "修正计划请求");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2 && document.querySelector('.ai-plan-step[data-ai-plan-step="0"]').className.indexOf("st-ok") >= 0`, "修正计划保留已成功步骤");
  check(await evaluate(`window.__aiMock.reviseCalls[0].feedback === "把第二步改名"`), "K1 修正反馈随请求提交");
  check(await evaluate(`!!document.querySelector("[data-ai-plan-confirm]")`), "K2 修正后的计划可重新复核执行");

  // ---------- L 只读查询步骤 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("只读查询项目健康度");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 1`, "查询计划卡");
  await evaluate(`window.__aiMock.setMode("query"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 1`, "查询步骤完成");
  check(await evaluate(`(document.querySelector(".ai-plan-msg") || {}).textContent.indexOf("暂无阻塞风险") >= 0`), "L1 查询步骤结果显示回答文本");

  // ---------- M 字段更新步骤 ----------
  const updateBase = await evaluate(`window.__aiMock.confirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("更新字段后再查我的待办");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "字段更新计划卡");
  await evaluate(`(function(){
    var priority = document.querySelector('[data-ai-plan-edit="priority"][data-ai-plan-index="0"]');
    priority.value = "P1"; priority.dispatchEvent(new Event("change", { bubbles:true }));
    var desc = document.querySelector('[data-ai-plan-edit="description"][data-ai-plan-index="0"]');
    desc.value = "补充验收说明"; desc.dispatchEvent(new Event("input", { bubbles:true }));
    return true;
  })()`);
  await evaluate(`window.__aiMock.setMode("update"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === ${updateBase + 1}`, "字段更新确认请求");
  body = await evaluate(`window.__aiMock.confirmCalls[${updateBase}]`);
  const updateStep = (body.steps || []).filter(function(st){ return st.index === 0; })[0] || {};
  check(updateStep.priority === "P1" && updateStep.description === "补充验收说明", "M1 更新字段随确认提交");
  check(!("taskId" in updateStep), "M2 未修改的目标不重复提交");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 2`, "字段更新与查询完成");

  // ---------- N 后台执行状态轮询 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("提交后台执行");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "后台轮询计划卡");
  await evaluate(`document.querySelector("[data-ai-plan-queue]").click(); true`);
  await waitFor(`window.__aiMock.statusCalls() >= 2`, "后台状态轮询到终态");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 2`, "后台轮询结果渲染");
  check(true, "N1 后台计划轮询后更新完成状态");

  // ---------- O 一句话建任务、移列、换负责人 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("建任务移列换人");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 3`, "任务操作计划卡");
  const ownerPicks = await evaluate(`(function(){
    var create = document.querySelector('[data-ai-plan-edit="ownerUserId"][data-ai-plan-index="0"]');
    var update = document.querySelector('[data-ai-plan-edit="ownerUserId"][data-ai-plan-index="2"]');
    return { create: create ? create.value : "", update: update ? update.value : "",
      dep: !!document.querySelector('.ai-plan-step[data-ai-plan-step="2"] [data-ai-plan-rebind="taskId"]') };
  })()`);
  check(ownerPicks.create === "U2" && ownerPicks.update === "U3", "O1 新建与改负责人步骤显示成员下拉");
  check(!ownerPicks.dep, "O2 改负责人步骤依赖刚新建任务");
  await shot("ai-plan-o-agent-owner.png");
  const agentBase = await evaluate(`window.__aiMock.confirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === ${agentBase + 1}`, "任务操作计划确认");
  const agentEdit = await evaluate(`window.__aiMock.confirmCalls[${agentBase}]`);
  check(agentEdit.steps.length === 0, "O3 未修改的负责人与目标不重复提交");

  // ---------- P 单步负责人选择与自动执行 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("建任务交给张三");
  await waitFor(`!!document.querySelector("[data-ai-owner]")`, "单步负责人下拉");
  check(await evaluate(`document.querySelector("[data-ai-owner]").value === "U2"`), "P1 姓名解析后预选负责人");
  await evaluate(`(function(){ var el = document.querySelector("[data-ai-owner]"); el.value = "U3"; el.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === 1`, "单步确认请求");
  check(await evaluate(`window.__aiMock.taskConfirmCalls[0].ownerUserId === "U3"`), "P2 改选负责人随确认提交");
  await waitFor(`!document.querySelector("[data-ai-owner]")`, "确认后草稿卡收起");
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("自动授权建任务交给张三");
  await waitFor(`document.querySelector("#aiDraftSlot").hidden && document.querySelector("#aiMsgs").textContent.indexOf("工作项已创建并分配给张三") >= 0`, "自动执行结果");
  check(await evaluate(`!document.querySelector("[data-ai-confirm]")`), "P3 auto 授权后直接执行且不显示确认卡");

  // ---------- Q 五类日常动作：计划渲染、编辑与确认 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("日常操作：建任务后补全需求依赖评论工时");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 6`, "日常动作计划卡");
  const dailyRender = await evaluate(`(function(){
    function row(i){ return document.querySelector('.ai-plan-step[data-ai-plan-step="' + i + '"]'); }
    var dep = row(3), comment = row(4), time = row(5);
    return {
      demandFields: !!row(1).querySelector('[data-ai-plan-edit="acceptText"]') && !!row(1).querySelector('[data-ai-plan-edit="plannedStart"]'),
      subtask: !!row(2).querySelector('[data-ai-plan-edit="title"]'),
      successor: [].map.call(dep.querySelectorAll('[data-ai-plan-edit="taskId"] option'), function(o){ return o.value; }),
      injected: dep.querySelector('[data-ai-plan-injected="dependsOnTaskId"]'),
      injectedDisabled: dep.querySelector('[data-ai-plan-injected="dependsOnTaskId"]').disabled,
      types: [].map.call(dep.querySelectorAll('[data-ai-plan-edit="dependencyType"] option'), function(o){ return o.value; }),
      mentionMulti: comment.querySelector('[data-ai-plan-edit="mentionUserIds"]').multiple,
      mentionSelected: [].map.call(comment.querySelectorAll('[data-ai-plan-edit="mentionUserIds"] option:checked'), function(o){ return o.value; }),
      mentionButton: (comment.querySelector('[data-ai-plan-people="mentionUserIds"] .pf-name') || {}).textContent || "",
      commentTargetLocked: comment.querySelector('[data-ai-plan-edit="commentTargetType"]').disabled,
      commentTargetInjected: !!comment.querySelector('[data-ai-plan-injected="taskId"]'),
      timeBlocked: !!time.querySelector('[data-ai-plan-edit="timeDate"]') && document.querySelector('[data-ai-plan-confirm]').disabled
    };
  })()`);
  check(dailyRender.demandFields, "Q1 更新需求渲染验收标准与计划日期");
  check(dailyRender.subtask, "Q2 新增子任务渲染标题字段");
  check(JSON.stringify(dailyRender.successor) === '["","K1"]', "Q3 后继候选移除 dep: 前缀候选");
  check(dailyRender.injected && dailyRender.injectedDisabled, "Q4 前驱注入目标可见且禁用编辑");
  check(JSON.stringify(dailyRender.types) === '["","FS","SS","FF","SF"]', "Q5 依赖类型提供 FS/SS/FF/SF");
  check(dailyRender.mentionMulti && JSON.stringify(dailyRender.mentionSelected) === '["U2"]', "Q6 评论成员多选回显服务端选项");
  check(dailyRender.mentionButton.indexOf("张三") >= 0, "Q6c 评论成员按钮回显已选成员");
  check(dailyRender.commentTargetLocked && dailyRender.commentTargetInjected, "Q6b 前序注入的评论目标锁定类型且不可改");
  check(dailyRender.timeBlocked, "Q7 工时未填写时计划不可执行");
  await evaluate(`(function(){ var el = document.querySelector('[data-ai-plan-edit="timeDate"][data-ai-plan-index="5"]'); el.value = "2099-01-01"; el.dispatchEvent(new Event("input", { bubbles:true })); return true; })()`);
  check(await evaluate(`document.querySelector('[data-ai-plan-confirm]').disabled && document.querySelector('.ai-plan-step[data-ai-plan-step="5"]').textContent.indexOf("不能晚于今天") >= 0`), "Q7b 计划未来工时日期禁用执行并提示");
  await evaluate(`(function(){ document.querySelector("#toastWrap").innerHTML = ""; document.querySelector("#aiMsgs").innerHTML = ""; return true; })()`);
  await shot("ai-plan-q-daily-actions.png");
  await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:1, mobile:true });
  await shot("ai-plan-q-daily-actions-390.png");
  await call("Emulation.clearDeviceMetricsOverride");
  await evaluate(`(function(){
    function edit(i, f, v, event){ var el = document.querySelector('[data-ai-plan-edit="' + f + '"][data-ai-plan-index="' + i + '"]'); el.value = v; el.dispatchEvent(new Event(event || "input", { bubbles:true })); }
    edit(1, "title", "登录页改版（含验收）");
    edit(1, "acceptText", "支持手机号与邮箱登录");
    edit(1, "priority", "P1", "change");
    edit(1, "plannedStart", "2026-12-01", "change");
    edit(2, "title", "补充错误提示文案");
    edit(3, "taskId", "K1", "change");
    edit(3, "dependencyType", "SS", "change");
    edit(3, "lagDays", "2", "input");
    var mention = document.querySelector('[data-ai-plan-edit="mentionUserIds"][data-ai-plan-index="4"]');
    mention.options[2].selected = true; mention.dispatchEvent(new Event("change", { bubbles:true }));
    edit(5, "timeDate", "2026-11-30", "change");
    edit(5, "minutes", "120", "input");
    edit(5, "timeNote", "联调验证", "input");
    return true;
  })()`);
  await waitFor(`!document.querySelector('[data-ai-plan-confirm]').disabled`, "日常动作补齐后可执行");
  const dailyBase = await evaluate(`window.__aiMock.confirmCalls.length`);
  await evaluate(`window.__aiMock.setMode("daily"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === ${dailyBase + 1}`, "日常动作确认请求");
  const dailyBody = await evaluate(`window.__aiMock.confirmCalls[${dailyBase}]`);
  const dailySteps = {}; dailyBody.steps.forEach(function(st){ dailySteps[st.index] = st; });
  check(dailySteps[1].title === "登录页改版（含验收）" && dailySteps[1].acceptText === "支持手机号与邮箱登录" && dailySteps[1].priority === "P1" && dailySteps[1].plannedStart === "2026-12-01", "Q8 需求更新仅提交改动字段");
  check(!("demandId" in dailySteps[1]) && !("expectDate" in dailySteps[1]), "Q9 未修改的需求目标与日期不提交");
  check(dailySteps[2].title === "补充错误提示文案" && !("taskId" in dailySteps[2]), "Q10 子任务只提交改动标题");
  check(dailySteps[3].taskId === "K1" && dailySteps[3].dependencyType === "SS" && dailySteps[3].lagDays === 2 && !("dependsOnTaskId" in dailySteps[3]), "Q11 依赖提交后继与类型间隔，不提交注入前驱");
  check(JSON.stringify(dailySteps[4].mentionUserIds) === '["U2","U3"]' && !("content" in dailySteps[4]), "Q12 评论多选改动提交且不重复正文");
  check(dailySteps[5].timeDate === "2026-11-30" && dailySteps[5].minutes === 120 && dailySteps[5].timeNote === "联调验证" && !("taskId" in dailySteps[5]), "Q13 工时提交日期分钟数与说明");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 6`, "日常动作计划执行完成");

  // ---------- R 单步五类动作与未来工时 ----------
  const singleBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("update_demand 更新需求");
  await waitFor(`!!document.querySelector("[data-ai-demand-update]")`, "更新需求单步目标下拉");
  await evaluate(`(function(){ var el = document.querySelector("[data-ai-demand-update]"); el.value = "D1"; el.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
  await waitFor(`!!document.querySelector('[data-ai-demand-update-field="acceptText"]')`, "更新需求字段渲染");
  await evaluate(`(function(){ var el = document.querySelector('[data-ai-demand-update-field="acceptText"]'); el.value = "邮箱登录可验收"; el.dispatchEvent(new Event("input", { bubbles:true })); document.querySelector("[data-ai-confirm]").click(); return true; })()`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${singleBase + 1}`, "更新需求单步确认");
  let single = await evaluate(`window.__aiMock.taskConfirmCalls[${singleBase}]`);
  check(single.demandId === "D1" && single.acceptText === "邮箱登录可验收" && !("title" in single), "R1 单步需求更新只提交填写字段");
  await waitFor(`(document.querySelector("#toastWrap .toast:last-child .tmsg") || {}).textContent === "需求已更新"`, "需求更新成功提示");
  check(true, "R1b 需求更新提示不误报为新建工作项");

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("add_subtask 新增子任务");
  await waitFor(`!!document.querySelector("[data-ai-relation-task]")`, "子任务目标下拉");
  await evaluate(`(function(){ var el = document.querySelector("[data-ai-relation-task]"); el.value = "K2"; el.dispatchEvent(new Event("change", { bubbles:true })); document.querySelector("[data-ai-confirm]").click(); return true; })()`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${singleBase + 2}`, "子任务单步确认");
  single = await evaluate(`window.__aiMock.taskConfirmCalls[${singleBase + 1}]`);
  check(single.taskId === "K2" && single.title === "补充错误提示", "R2 单步子任务目标与标题正确");
  await waitFor(`(document.querySelector("#toastWrap .toast:last-child .tmsg") || {}).textContent === "子任务已新增"`, "子任务成功提示");
  check(true, "R2b 子任务提示不误报为新建工作项");

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("add_dependency 新增依赖");
  await waitFor(`!!document.querySelector("[data-ai-depends-on]")`, "依赖前驱下拉");
  const depOptions = await evaluate(`[].map.call(document.querySelectorAll("[data-ai-relation-task] option, [data-ai-depends-on] option"), function(o){ return o.value; })`);
  check(JSON.stringify(depOptions) === '["","K1","","K2","K3"]', "R3 单步依赖候选前后继均剥离 dep:");
  await evaluate(`(function(){ function set(sel, val){ var el = document.querySelector(sel); el.value = val; el.dispatchEvent(new Event("change", { bubbles:true })); } set("[data-ai-relation-task]", "K1"); set("[data-ai-depends-on]", "K2"); set("[data-ai-dependency-type]", "SF"); var lag = document.querySelector("[data-ai-lag-days]"); lag.value = "3"; lag.dispatchEvent(new Event("input", { bubbles:true })); document.querySelector("[data-ai-confirm]").click(); return true; })()`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${singleBase + 3}`, "依赖单步确认");
  single = await evaluate(`window.__aiMock.taskConfirmCalls[${singleBase + 2}]`);
  check(single.taskId === "K1" && single.dependsOnTaskId === "K2" && single.dependencyType === "SF" && single.lagDays === 3, "R4 单步依赖确认字段完整");
  await waitFor(`(document.querySelector("#toastWrap .toast:last-child .tmsg") || {}).textContent === "依赖已新增"`, "依赖成功提示");
  check(true, "R4b 依赖提示不误报为新建工作项");

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("add_comment 添加评论");
  await waitFor(`!!document.querySelector("[data-ai-comment-target-type]")`, "评论目标类型下拉");
  check(await evaluate(`document.querySelector('[data-ai-people-multi="comment-mentions"] .pf-name').textContent.indexOf("张三") >= 0 && document.querySelector("[data-ai-mention-chips]").textContent.indexOf("张三") >= 0`), "R5a 单步评论回显已有 @ 成员与 chips");
  await evaluate(`(function(){ var type = document.querySelector("[data-ai-comment-target-type]"); type.value = "demand"; type.dispatchEvent(new Event("change", { bubbles:true })); var target = document.querySelector("[data-ai-comment-demand]"); target.value = "D1"; target.dispatchEvent(new Event("change", { bubbles:true })); document.querySelector('[data-ai-people-multi="comment-mentions"]').click(); return true; })()`);
  await waitFor(`!!document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U3']")`, "提醒成员统一浮层");
  await evaluate(`(function(){ document.querySelector(".people-picker.is-multi .pp-opt[data-pick='U3']").click(); document.querySelector(".people-picker.is-multi [data-pp-ok]").click(); return true; })()`);
  await waitFor(`document.querySelector('[data-ai-people-multi="comment-mentions"] .pf-name').textContent.indexOf("等 2 人") >= 0`, "浮层确定后按钮回显新增成员与人数");
  check(await evaluate(`document.querySelector("[data-ai-mention-chips]").textContent.indexOf("张三") >= 0 && document.querySelector("[data-ai-mention-chips]").textContent.indexOf("李四") >= 0`), "R5b 改选 @ 成员后 chips 同步更新");
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${singleBase + 4}`, "评论单步确认");
  single = await evaluate(`window.__aiMock.taskConfirmCalls[${singleBase + 3}]`);
  check(single.commentTargetType === "demand" && single.demandId === "D1" && single.content === "请核对" && JSON.stringify(single.mentionUserIds) === '["U2","U3"]' && !("taskId" in single), "R5 单步评论目标正文与多选成员正确");
  await waitFor(`(document.querySelector("#toastWrap .toast:last-child .tmsg") || {}).textContent === "评论已发表"`, "评论成功提示");
  check(true, "R5c 评论提示不误报为新建工作项");

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("log_time 补记工时");
  await waitFor(`!!document.querySelector("[data-ai-time-date]")`, "工时单步卡片");
  check(await evaluate(`document.querySelector("[data-ai-confirm]").disabled && document.querySelector("#aiDraftSlot").textContent.indexOf("不能晚于今天") >= 0`), "R6 未来工时日期禁用确认并说明原因");
  await evaluate(`(function(){ var date = document.querySelector("[data-ai-time-date]"); date.value = "2026-11-30"; date.dispatchEvent(new Event("input", { bubbles:true })); document.querySelector("[data-ai-confirm]").click(); return true; })()`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${singleBase + 5}`, "工时单步确认");
  single = await evaluate(`window.__aiMock.taskConfirmCalls[${singleBase + 4}]`);
  check(single.timeDate === "2026-11-30" && single.minutes === 90 && single.forUserId === "U2", "R7 单步工时日期分钟数与记录人正确");
  await waitFor(`(document.querySelector("#toastWrap .toast:last-child .tmsg") || {}).textContent === "工时已记录"`, "工时成功提示");
  check(true, "R7b 工时提示不误报为新建工作项");

  // ---------- R8 执行前预检 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("update_demand 更新需求");
  await waitFor(`!!document.querySelector("[data-ai-demand-update]")`, "预检需求目标下拉");
  await evaluate(`(function(){ var el = document.querySelector("[data-ai-demand-update]"); el.value = "D1"; el.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
  await waitFor(`!!document.querySelector('[data-ai-demand-update-field="acceptText"]')`, "预检字段渲染");
  await evaluate(`(function(){ var el = document.querySelector('[data-ai-demand-update-field="acceptText"]'); el.value = "邮箱登录可验收"; el.dispatchEvent(new Event("input", { bubbles:true })); return true; })()`);
  const previewBase = await evaluate(`window.__aiMock.previewCalls.length`);
  await evaluate(`document.querySelector("[data-ai-preview]").click(); true`);
  await waitFor(`window.__aiMock.previewCalls.length === ${previewBase + 1}`, "预检请求");
  await waitFor(`!document.querySelector("[data-ai-preview-slot]").hidden`, "预检结果渲染");
  const previewText = await evaluate(`document.querySelector("[data-ai-preview-slot]").textContent`);
  check(previewText.indexOf("共 1 项变化") >= 0 && previewText.indexOf("验收标准") >= 0 && previewText.indexOf("邮箱登录可验收") >= 0, "R8 预览展示字段差异");
  check(await evaluate(`!document.querySelector("[data-ai-confirm]").disabled`), "R8b 预检后可继续确认");
  await evaluate(`(function(){ var el = document.querySelector('[data-ai-demand-update-field="acceptText"]'); el.value = "再改一下"; el.dispatchEvent(new Event("input", { bubbles:true })); return true; })()`);
  check(await evaluate(`document.querySelector("[data-ai-preview-slot]").hidden`), "R8c 修改输入后清空旧预览");

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("update_demand 更新需求");
  await waitFor(`!!document.querySelector("[data-ai-demand-update]")`, "预检受限目标下拉");
  await evaluate(`(function(){ var el = document.querySelector("[data-ai-demand-update]"); el.value = "D1"; el.dispatchEvent(new Event("change", { bubbles:true })); return true; })()`);
  await waitFor(`!!document.querySelector('[data-ai-demand-update-field="acceptText"]')`, "预检受限字段渲染");
  await evaluate(`window.__aiMock.setMode("previewBlocked"); document.querySelector("[data-ai-preview]").click(); true`);
  await waitFor(`(document.querySelector("[data-ai-preview-slot]") || {}).textContent && document.querySelector("[data-ai-preview-slot]").textContent.indexOf("无法执行") >= 0`, "预检受限提示");
  check(await evaluate(`document.querySelector("[data-ai-preview-slot]").textContent.indexOf("查看权限") >= 0`), "R8d 预检失败给出权限原因");
  await evaluate(`window.__aiMock.setMode("main"); true`);

  // ---------- E 过期 ----------
  await evaluate(`window.__aiMock.setMode("expire"); true`);
  await sendChat("再建两个任务");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "第二个计划卡");
  await evaluate(`document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`(document.querySelector(".ai-msg.error") || {}).textContent && document.querySelector(".ai-msg.error").textContent.indexOf("已过期") >= 0`, "过期提示");
  check(true, "E1 计划过期时提示重新描述");
  const hidden = await evaluate(`document.querySelector("#aiDraftSlot").hidden`);
  check(hidden === true, "E2 过期后清空计划卡");

  // ---------- S 空更新字段：未 touched 不清空，touched 后空值才清空 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("空字段回归：更新工作项和需求");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "空字段更新计划卡");
  await evaluate(`(function(){
    [0, 1].forEach(function(i){
      var el = document.querySelector('[data-ai-plan-edit="priority"][data-ai-plan-index="' + i + '"]');
      el.value = "P1"; el.dispatchEvent(new Event("change", { bubbles:true }));
    }); return true;
  })()`);
  const clearBase = await evaluate(`window.__aiMock.confirmCalls.length`);
  await evaluate(`window.__aiMock.setMode("update"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === ${clearBase + 1}`, "未 touched 空字段确认");
  body = await evaluate(`window.__aiMock.confirmCalls[${clearBase}]`);
  const untouchedClearSteps = {}; body.steps.forEach(function(st){ untouchedClearSteps[st.index] = st; });
  check(body.steps.length === 2 && untouchedClearSteps[0].priority === "P1" && untouchedClearSteps[1].priority === "P1" && JSON.stringify(untouchedClearSteps[0].clearFields) === "[]" && JSON.stringify(untouchedClearSteps[1].clearFields) === "[]", "S1 未 touched 的空描述与日期不进入 clearFields");

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("空字段回归：清空已编辑字段");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "touched 空字段计划卡");
  await evaluate(`(function(){
    function touch(i, f, v){
      var el = document.querySelector('[data-ai-plan-edit="' + f + '"][data-ai-plan-index="' + i + '"]');
      el.value = v; el.dispatchEvent(new Event("input", { bubbles:true }));
      el.value = ""; el.dispatchEvent(new Event("input", { bubbles:true }));
    }
    touch(0, "description", "临时描述"); touch(0, "startDate", "2026-12-01"); touch(0, "dueDate", "2026-12-02");
    touch(1, "description", "临时说明"); touch(1, "expectDate", "2026-12-03");
    touch(1, "plannedStart", "2026-12-04"); touch(1, "plannedEnd", "2026-12-05");
    return true;
  })()`);
  await evaluate(`window.__aiMock.setMode("update"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === ${clearBase + 2}`, "touched 空字段确认");
  body = await evaluate(`window.__aiMock.confirmCalls[${clearBase + 1}]`);
  const clearSteps = {}; body.steps.forEach(function(st){ clearSteps[st.index] = st; });
  check(JSON.stringify(clearSteps[0].clearFields) === '["description","startDate","dueDate"]', "S2 touched 后工作项空描述与日期进入 clearFields");
  check(JSON.stringify(clearSteps[1].clearFields) === '["description","expectDate","plannedStart","plannedEnd"]', "S3 touched 后需求空描述与日期进入 clearFields");
  check(!("description" in clearSteps[0]) && !("startDate" in clearSteps[0]) && !("expectDate" in clearSteps[1]), "S4 清空字段不传空串");
  await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 2`, "空字段更新执行完成");

  // ---------- T 执行错误先查服务端：draft 可重试，404 清卡 ----------
  for(const recoverMode of ["recover500", "recover409", "recover200"]){
    await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
    await sendChat("执行错误恢复回归 " + recoverMode);
    await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "执行错误恢复计划卡");
    const reqBase = await evaluate(`window.__aiMock.planRequests.length`);
    const confirmBase = await evaluate(`window.__aiMock.confirmCalls.length`);
    const statusBase = await evaluate(`window.__aiMock.statusCalls()`);
    await evaluate(`window.__aiMock.setMode("${recoverMode}"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
    await waitFor(`window.__aiMock.statusCalls() === ${statusBase + 1}`, recoverMode + " 先 GET 服务端状态");
    const recovery = await evaluate(`(function(){
      return { reqs: window.__aiMock.planRequests.slice(${reqBase}), confirms: window.__aiMock.confirmCalls.length,
        running: document.querySelectorAll(".ai-plan-step.st-running").length,
        confirm: !!document.querySelector("[data-ai-plan-confirm]"), hint: (document.querySelector("[data-ai-plan-hint]") || {}).textContent || "" };
    })()`);
    check(recovery.reqs.length === 2 && /\/stream(\?|$)/.test(recovery.reqs[0].url) && /\/p-e2e-clear(\?|$)/.test(recovery.reqs[1].url) && recovery.reqs[1].method === "GET", "T1 " + recoverMode + " 失败后先 GET 计划状态");
    check(recovery.confirms === confirmBase && recovery.running === 0 && recovery.confirm, "T2 " + recoverMode + " 不盲目重试，draft 清 running 行并可重试");
    check(recovery.hint.indexOf("执行中断") >= 0 || recovery.hint.indexOf("状态冲突") >= 0 || await evaluate(`!!document.querySelector(".ai-msg.error")`), "T3 " + recoverMode + " 保留错误提示");
    await evaluate(`window.__aiMock.setMode("update"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
    await waitFor(`window.__aiMock.confirmCalls.length === ${confirmBase + 1}`, recoverMode + " 用户主动重试");
    await waitFor(`document.querySelectorAll(".ai-plan-step.st-ok").length === 2`, recoverMode + " 重试完成");
  }

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("执行错误恢复回归 404");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "404 恢复计划卡");
  const missingReqBase = await evaluate(`window.__aiMock.planRequests.length`);
  const missingConfirmBase = await evaluate(`window.__aiMock.confirmCalls.length`);
  await evaluate(`window.__aiMock.setMode("recoverMissing"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`document.querySelector("#aiDraftSlot").hidden && (document.querySelector(".ai-msg.error") || {}).textContent.indexOf("已过期") >= 0`, "GET 404 后清除卡片");
  const missingRecovery = await evaluate(`window.__aiMock.planRequests.slice(${missingReqBase})`);
  check(missingRecovery.length === 2 && missingRecovery[1].method === "GET" && await evaluate(`window.__aiMock.confirmCalls.length === ${missingConfirmBase}`), "T4 GET 404 清卡且不回退 confirm");

  // ---------- U SSE 服务端 error 不回退 confirm ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("SSE 服务端错误回归");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "SSE 错误计划卡");
  const sseErrorReqBase = await evaluate(`window.__aiMock.planRequests.length`);
  const sseErrorConfirmBase = await evaluate(`window.__aiMock.confirmCalls.length`);
  const sseErrorStatusBase = await evaluate(`window.__aiMock.statusCalls()`);
  await evaluate(`window.__aiMock.setMode("streamError"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`document.querySelector(".ai-msg.error") && document.querySelector(".ai-msg.error").textContent.indexOf("服务端已中止") >= 0`, "SSE error 事件提示");
  await waitFor(`window.__aiMock.statusCalls() === ${sseErrorStatusBase + 1}`, "SSE error 后查询状态");
  const sseErrorReqs = await evaluate(`window.__aiMock.planRequests.slice(${sseErrorReqBase})`);
  check(sseErrorReqs.length === 2 && /\/stream(\?|$)/.test(sseErrorReqs[0].url) && sseErrorReqs[1].method === "GET" && await evaluate(`window.__aiMock.confirmCalls.length === ${sseErrorConfirmBase}`), "U1 SSE 服务端 error 只恢复状态，不 fallback confirm");

  // ---------- V resetChat / discardPlan 取消运行中计划 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("运行中取消回归 resetChat");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "resetChat 运行计划卡");
  await evaluate(`window.__aiMock.setMode("hold"); document.querySelector("[data-ai-plan-queue]").click(); true`);
  await waitFor(`(document.querySelector(".ai-draft-foot") || {}).textContent.indexOf("执行中") >= 0`, "resetChat 计划运行中");
  const cancelResetBase = await evaluate(`window.__aiMock.cancelCalls.length`);
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await waitFor(`window.__aiMock.cancelCalls.length === ${cancelResetBase + 1}`, "resetChat 调用 cancel");
  check(await evaluate(`window.__aiMock.cancelCalls[${cancelResetBase}].indexOf("/plans/p-e2e-clear/cancel") >= 0`), "V1 resetChat 对运行中计划调用 cancel");

  await sendChat("运行中取消回归 discardPlan");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "discardPlan 运行计划卡");
  await evaluate(`document.querySelector("[data-ai-plan-queue]").click(); true`);
  await waitFor(`(document.querySelector(".ai-draft-foot") || {}).textContent.indexOf("执行中") >= 0`, "discardPlan 计划运行中");
  const cancelDiscardBase = await evaluate(`window.__aiMock.cancelCalls.length`);
  await evaluate(`document.querySelector("[data-ai-plan-discard]").click(); true`);
  await waitFor(`window.__aiMock.cancelCalls.length === ${cancelDiscardBase + 1}`, "discardPlan 调用 cancel");
  check(await evaluate(`window.__aiMock.cancelCalls[${cancelDiscardBase}].indexOf("/plans/p-e2e-clear/cancel") >= 0`), "V2 discardPlan 对运行中计划调用 cancel");

  // ---------- W 会话保存 plan，restoreHistory / openSession 恢复 running 并轮询 ----------
  await sendChat("运行中会话恢复回归");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "会话恢复运行计划卡");
  await evaluate(`document.querySelector("[data-ai-plan-queue]").click(); true`);
  await waitFor(`(document.querySelector(".ai-draft-foot") || {}).textContent.indexOf("执行中") >= 0`, "会话计划运行中");
  const savedPlan = await evaluate(`(function(){
    var key = Object.keys(localStorage).filter(function(k){ return k.indexOf("hg.ai.sessions.v1:") === 0; })[0];
    var list = JSON.parse(localStorage.getItem(key) || "[]");
    var entry = list.filter(function(s){ return s.plan && s.plan.requestId === "p-e2e-clear"; })[0];
    return entry ? { runId:entry.plan.runId, runStatus:entry.plan.runStatus, steps:entry.plan.state.steps.length, messages:entry.messages.length } : null;
  })()`);
  check(savedPlan && savedPlan.runId === "p-e2e-clear" && savedPlan.runStatus === "running" && savedPlan.steps === 2, "W1 persistSession 保存 running plan");

  await call("Page.navigate", { url: BASE + "/_ai-plan-harness.html" });
  await waitFor("window.__aiReady === true", "会话恢复 harness 初始化");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "restoreHistory 恢复计划卡");
  await waitFor(`window.__aiMock.statusCalls() >= 1`, "restoreHistory 恢复后开始轮询");
  check(await evaluate(`(document.querySelector(".ai-draft-foot") || {}).textContent.indexOf("执行中") >= 0 && document.querySelectorAll(".ai-plan-step.st-running").length === 0`), "W2 restoreHistory 恢复 running plan 并开始轮询");

  await evaluate(`window.__aiMock.setMode("hold"); document.querySelector("[data-ai-reset]").click(); true`);
  await evaluate(`(function(){
    var key = Object.keys(localStorage).filter(function(k){ return k.indexOf("hg.ai.sessions.v1:") === 0; })[0];
    var list = JSON.parse(localStorage.getItem(key) || "[]");
    var source = list.filter(function(s){ return s.plan && s.plan.requestId === "p-e2e-clear"; })[0];
    var target = JSON.parse(JSON.stringify(source));
    target.id = "s-open-running"; target.title = "打开运行中会话"; target.updatedAt = Date.now() + 1;
    target.plan.runId = "p-e2e-clear"; target.plan.runStatus = "running"; target.plan.cancelRequested = false;
    list = list.filter(function(s){ return s.id !== target.id; }); list.unshift(target);
    localStorage.setItem(key, JSON.stringify(list)); return true;
  })()`);
  const openStatusBase = await evaluate(`window.__aiMock.statusCalls()`);
  await evaluate(`document.querySelector("[data-ai-history]").click(); document.querySelector('[data-ai-session="s-open-running"]').click(); true`);
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "openSession 恢复计划卡");
  await waitFor(`window.__aiMock.statusCalls() > ${openStatusBase}`, "openSession 恢复后开始轮询");
  const openSessionState = await evaluate(`({ foot:(document.querySelector(".ai-draft-foot") || {}).textContent || "", item:!!document.querySelector('[data-ai-session="s-open-running"]'), running:document.querySelectorAll(".ai-plan-step.st-running").length, status:window.__aiMock.statusCalls() })`);
  check(openSessionState.foot.indexOf("执行中") >= 0 && openSessionState.item, "W3 openSession 恢复 running plan 并开始轮询" + (openSessionState.foot.indexOf("执行中") < 0 || !openSessionState.item ? "：" + JSON.stringify(openSessionState) : ""));
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);

  // ---------- X 聊天 SSE 失败不自动重放写请求，仅保留主动重试 ----------
  for(const entry of [
    ["chatStream500", "HTTP 500"], ["chatStream409", "HTTP 409"], ["chatStream429", "HTTP 429"],
    ["chatStream200", "HTTP 200"], ["chatStreamNetwork", "网络异常"], ["chatStreamTimeout", "请求超时"]
  ]){
    await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
    const chatBase = await evaluate(`window.__aiMock.chatCalls.length`);
    const streamBaseX = await evaluate(`window.__aiMock.chatStreamCalls.length`);
    await evaluate(`window.__aiMock.setMode("${entry[0]}"); true`);
    if(entry[0] === "chatStreamTimeout") await evaluate(`window.__aiSetTimeout = window.setTimeout; window.setTimeout = function(fn, ms){ return window.__aiSetTimeout(fn, ms === 180000 ? 30 : ms); }; true`);
    await sendChat("聊天流式失败回归 " + entry[0]);
    await waitFor(`document.querySelector("[data-ai-retry-answer]") && document.querySelector(".ai-msg.error").textContent.indexOf("${entry[1]}") >= 0`, entry[0] + " 错误与重试入口");
    if(entry[0] === "chatStreamTimeout") await evaluate(`window.setTimeout = window.__aiSetTimeout; true`);
    const noReplay = await evaluate(`({ chats:window.__aiMock.chatCalls.length, streams:window.__aiMock.chatStreamCalls.length })`);
    check(noReplay.chats === chatBase && noReplay.streams === streamBaseX + 1, "X1 " + entry[0] + " 不二次请求 /chat");
    await evaluate(`window.__aiMock.setMode("main"); document.querySelector("[data-ai-retry-answer]").click(); true`);
    await waitFor(`window.__aiMock.chatCalls.length === ${chatBase + 1} && document.querySelectorAll(".ai-plan-step").length >= 2`, entry[0] + " 用户主动重试");
    check(true, "X2 " + entry[0] + " 主动重试可用");
  }
  for(const status of [404, 405]){
    await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
    const fallbackBase = await evaluate(`window.__aiMock.chatCalls.length`);
    await evaluate(`window.__aiMock.setMode("chatStream${status}"); true`);
    await sendChat("聊天流式端点不支持 " + status);
    await waitFor(`window.__aiMock.chatCalls.length === ${fallbackBase + 1} && document.querySelectorAll(".ai-plan-step").length >= 2`, "HTTP " + status + " 回退");
    check(true, "X3 HTTP " + status + " 明确不支持时允许回退");
  }

  // ---------- Y 旧确认响应不能清掉新草稿或写当前消息 ----------
  for(const confirmMode of ["confirmHoldSuccess", "confirmHold403", "confirmHold404"]){
    await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
    await sendChat("建任务交给张三");
    await waitFor(`!!document.querySelector("[data-ai-owner]")`, "旧确认草稿");
    await evaluate(`window.__aiMock.setMode("${confirmMode}"); document.querySelector("[data-ai-confirm]").click(); true`);
    await waitFor(`document.querySelector("[data-ai-confirm]").disabled`, "旧确认按钮禁用");
    const oldDeferred = await evaluate(`window.__aiMock.taskConfirmCalls.length - 1`);
    const callIndex = await evaluate(`window.__aiDeferred.length - 1`);
    await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
    await sendChat("建任务交给张三");
    await waitFor(`!!document.querySelector("[data-ai-owner]") && !document.querySelector("[data-ai-confirm]").disabled`, "重置后的新草稿");
    await evaluate(`window.__aiDeferred[${callIndex}].resolve(); true`);
    await sleep(250);
    const afterOld = await evaluate(`({ owner:!!document.querySelector("[data-ai-owner]"), stale:document.querySelector("#aiMsgs").textContent.indexOf("旧确认") >= 0, error:document.querySelector("#aiMsgs").textContent.indexOf("旧确认无") >= 0 })`);
    check(afterOld.owner && !afterOld.stale && !afterOld.error, "Y1 " + confirmMode + " 迟到响应不清新 draft、不写旧结果/错误");
    check(await evaluate(`window.__aiMock.taskConfirmCalls[${oldDeferred}].requestId === "d-e2e-owner"`), "Y2 " + confirmMode + " 旧确认只请求一次");
    await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  }

  // ---------- Z running/queued 首事件前落盘，step 更新立即保存 ----------
  const snapshotExpr = `(function(){
    var key = Object.keys(localStorage).filter(function(k){ return k.indexOf("hg.ai.sessions.v1:") === 0; })[0];
    var list = key ? JSON.parse(localStorage.getItem(key) || "[]") : [];
    var entry = list[0];
    return entry && entry.plan ? { id:entry.id, runStatus:entry.plan.runStatus, steps:entry.plan.state.steps } : null;
  })()`;
  for(const entry of [["streamHold", "running"], ["queueHold", "queued"]]){
    await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
    await sendChat("首事件前快照 " + entry[0]);
    await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "快照计划卡");
    if(entry[0] === "queueHold") await evaluate(`window.__aiMock.setMode("queueHold"); document.querySelector("[data-ai-plan-queue]").click(); true`);
    else await evaluate(`window.__aiMock.setMode("streamHold"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
    const early = await evaluate(snapshotExpr);
    check(early && early.runStatus === entry[1], "Z1 " + entry[1] + " 首事件前快照已保存");
    await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  }
  await sendChat("逐步执行快照回归");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "逐步快照计划卡");
  await evaluate(`window.__aiMock.setMode("streamStepHold"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`document.querySelector('.ai-plan-step[data-ai-plan-step="0"]').className.indexOf("st-ok") >= 0`, "首个 step 事件");
  const stepSnap = await evaluate(snapshotExpr);
  check(stepSnap && stepSnap.runStatus === "running" && stepSnap.steps[0].status === "ok", "Z2 每个 step 更新后立即保存");
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);

  // ---------- AA 清空历史作废迟到确认/轮询，新空白会话仍可正常留存 ----------
  await sendChat("建任务交给张三");
  await waitFor(`!!document.querySelector("[data-ai-owner]")`, "清空历史前确认草稿");
  await evaluate(`window.__aiMock.setMode("confirmHold404"); document.querySelector("[data-ai-confirm]").click(); true`);
  const clearDeferred = await evaluate(`window.__aiDeferred.length - 1`);
  await evaluate(`window.confirm = function(){ return true; }; document.querySelector("[data-ai-history]").click(); document.querySelector("[data-ai-clear-history]").click(); true`);
  await evaluate(`window.__aiDeferred[${clearDeferred}].reject({ code:404, message:"迟到确认 404" }); true`);
  await sleep(1700);
  const cleared = await evaluate(`(function(){
    var keys = Object.keys(localStorage).filter(function(k){ return k.indexOf("hg.ai.sessions.v1:") === 0; });
    return { keys:keys.length, draft:!!document.querySelector("[data-ai-owner]"), plan:!!document.querySelector(".ai-plan-card"),
      welcome:!document.querySelector("#aiWelcome").hidden, stale:document.querySelector("#aiMsgs").textContent.indexOf("迟到确认") >= 0 };
  })()`);
  check(cleared.keys === 0 && !cleared.draft && !cleared.plan && cleared.welcome && !cleared.stale, "AA1 清空历史立即清 UI/存储且迟到确认不复活");

  await sendChat("清空后的新计划");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "清空后新计划卡");
  await evaluate(`window.__aiMock.setMode("hold"); document.querySelector("[data-ai-plan-queue]").click(); true`);
  await waitFor(`(document.querySelector(".ai-draft-foot") || {}).textContent.indexOf("执行中") >= 0`, "清空后运行计划");
  await evaluate(`window.__aiMock.setMode("holdPoll"); true`);
  const pollBase = await evaluate(`window.__aiMock.statusCalls()`);
  await waitFor(`window.__aiMock.statusCalls() > ${pollBase}`, "迟到轮询发起");
  const pollDeferred = await evaluate(`window.__aiDeferred.length - 1`);
  const cancelBase = await evaluate(`window.__aiMock.cancelCalls.length`);
  await evaluate(`document.querySelector("[data-ai-history]").click(); document.querySelector("[data-ai-clear-history]").click(); true`);
  await waitFor(`window.__aiMock.cancelCalls.length === ${cancelBase + 1}`, "清空历史请求取消运行计划");
  await evaluate(`window.__aiDeferred[${pollDeferred}].resolve(); true`);
  await sleep(1800);
  const afterPoll = await evaluate(`(function(){
    var key = Object.keys(localStorage).filter(function(k){ return k.indexOf("hg.ai.sessions.v1:") === 0; })[0];
    return { stored:!!key, draft:!!document.querySelector(".ai-plan-card"), welcome:!document.querySelector("#aiWelcome").hidden };
  })()`);
  check(!afterPoll.stored && !afterPoll.draft && afterPoll.welcome, "AA2 清空历史后迟到轮询不写回存储或 UI");
  await sendChat("清空后再次新建会话");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "新空白会话继续使用");
  const fresh = await evaluate(snapshotExpr);
  check(fresh && fresh.steps.length === 2, "AA3 新空白会话后续正常使用并持久化");

  // ---------- AB 服务端仅 clearFields 描述时单步与计划均可确认 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("仅清空描述计划检查");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "仅清空描述计划卡");
  check(await evaluate(`!document.querySelector("[data-ai-plan-confirm]").disabled`), "AB1 计划仅 clearFields 描述可确认");
  const clearOnlyBase = await evaluate(`window.__aiMock.confirmCalls.length`);
  await evaluate(`window.__aiMock.setMode("update"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === ${clearOnlyBase + 1}`, "仅清空描述计划确认");
  const clearOnlyBody = await evaluate(`window.__aiMock.confirmCalls[${clearOnlyBase}]`);
  check(clearOnlyBody.requestId === "p-e2e-clear-only" && clearOnlyBody.steps.length === 0, "AB2 计划仅清空描述无需重复提交原草稿字段");
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("update_task 描述清理检查");
  await waitFor(`!!document.querySelector("[data-ai-confirm]") && !document.querySelector("[data-ai-confirm]").disabled`, "单步仅清空描述可确认");
  check(true, "AB3 单步仅 clearFields 描述可确认");
  const taskClearBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${taskClearBase + 1}`, "单步仅清空描述确认");
  const taskClear = await evaluate(`window.__aiMock.taskConfirmCalls[${taskClearBase}]`);
  check(JSON.stringify(taskClear.clearFields) === '["description"]' && !("description" in taskClear), "AB4 单步 clearFields 描述随确认提交");

  // ---------- AC 更新工作项卡片可改关联需求（仅同项目候选） ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("关联需求卡片检查");
  await waitFor(`!!document.querySelector("[data-ai-update-demand]")`, "AC0 关联需求下拉渲染");
  const linkSel = await evaluate(`(function(){
    var s = document.querySelector("[data-ai-update-demand]");
    return { value:s.value, n:s.options.length, first:s.options[0].textContent };
  })()`);
  check(linkSel.value === "D1" && linkSel.n === 3 && linkSel.first.indexOf("不修改") >= 0,
    "AC1 关联需求默认选中服务端解析值，并可改回不修改");
  await evaluate(`(function(){
    var s = document.querySelector("[data-ai-update-demand]");
    s.value = "D2";
    s.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`document.querySelector("[data-ai-update-demand]").value === "D2"`, "AC2 改选另一条需求");
  const linkBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${linkBase + 1}`, "AC3 关联需求随确认提交");
  const linkBody = await evaluate(`window.__aiMock.taskConfirmCalls[${linkBase}]`);
  check(linkBody.linkDemandId === "D2", "AC4 确认载荷带用户改选的需求，而不是模型原值");

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("关联需求未命中检查");
  await waitFor(`(document.querySelector(".ai-target-meta") || {}).textContent && document.querySelector(".ai-target-meta").textContent.indexOf("没有匹配到") >= 0`, "AC5 未命中给出重选提示");
  check(await evaluate(`document.querySelector("[data-ai-confirm]").disabled`), "AC6 未解析到需求时确认禁用，需重选");

  // ---------- AD 批次1：文档 / 用例 / 版本更新卡 ----------
  const resetAi = () => evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  const setField = (selector, value, eventName) => evaluate(`(function(){
    var el = document.querySelector(${JSON.stringify(selector)});
    if(!el) return false;
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event(${JSON.stringify(eventName || "change")}, { bubbles:true }));
    return true;
  })()`);

  await resetAi();
  await sendChat("改文档：登录页文档");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="update_doc"] [data-ai-doc]')`, "AD1 文档候选卡");
  const docCardHead = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="update_doc"]');
    return { head:(c.querySelector(".ai-draft-head") || {}).textContent || "",
      options:c.querySelector("[data-ai-doc]").options.length };
  })()`);
  check(docCardHead.head.indexOf("待确认的文档更新") >= 0 && docCardHead.options === 3, "AD1 文档候选下拉与卡片标题");
  await setField("[data-ai-doc]", "R1");
  await waitFor(`!!document.querySelector("[data-ai-doc-category]") && !!document.querySelector("[data-ai-doc-parent]")`, "AD2 选中后补分类与父文档");
  const docOpts = await evaluate(`(function(){
    var cat = document.querySelector("[data-ai-doc-category]");
    var par = document.querySelector("[data-ai-doc-parent]");
    return { cat:[].map.call(cat.options, function(o){ return o.value; }),
      par:[].map.call(par.options, function(o){ return o.value; }),
      target:(document.querySelector('[data-ai-action-kind="update_doc"] .ai-target-title') || {}).textContent || "" };
  })()`);
  check(docOpts.target.indexOf("登录页文档") >= 0, "AD2 选中文档显示标题");
  check(docOpts.cat.length === 4 && docOpts.cat.indexOf("C11") >= 0 && docOpts.cat.indexOf("__none__") >= 0, "AD3 分类只列同项目并含移出");
  check(docOpts.par.length === 3 && docOpts.par.indexOf("R3") >= 0 && docOpts.par.indexOf("R9") < 0 && docOpts.par.indexOf("__root__") >= 0, "AD4 父文档只列同项目并含根级");
  await setField("[data-ai-doc-category]", "C11");
  await waitFor(`document.querySelector("[data-ai-doc-category]").value === "C11"`, "AD5 选择分类");
  await setField("[data-ai-doc-parent]", "__root__");
  await waitFor(`document.querySelector("[data-ai-doc-parent]").value === "__root__"`, "AD5 选择根级");
  await shot("ai-update-doc-card.png");
  await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:1, mobile:true });
  await shot("ai-update-doc-card-390.png");
  await call("Emulation.setDeviceMetricsOverride", process.env.E2E_MOBILE === "1"
    ? { width:390, height:844, deviceScaleFactor:1, mobile:true, screenWidth:390, screenHeight:844 }
    : { width:1440, height:1000, deviceScaleFactor:1, mobile:false, screenWidth:1440, screenHeight:1000 });
  let adBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${adBase + 1}`, "AD6 文档确认");
  let adBody = await evaluate(`window.__aiMock.taskConfirmCalls[${adBase}]`);
  check(adBody.docId === "R1" && adBody.docCategoryId === "C11" && adBody.docParentId === "" && !("docTitle" in adBody), "AD6 文档确认载荷：分类、根级、未改标题不传");
  await waitFor(`Array.prototype.slice.call(document.querySelectorAll(".ai-msg [data-ai-href]")).some(function(b){
    return b.getAttribute("data-ai-href").indexOf("#/requirements?doc=R1") === 0 && b.textContent.indexOf("打开文档") >= 0; })`, "AD7 文档回执入口");
  check(true, "AD7 文档成功回执给出打开文档");

  await sendChat("改文档已选");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="update_doc"] [data-ai-doc-category]')`, "AD8 已选文档卡");
  await setField("[data-ai-doc-title]", "登录页文档（新）", "input");
  await setField("[data-ai-doc-category]", "__none__");
  await waitFor(`document.querySelector("[data-ai-doc-category]").value === "__none__"`, "AD8 移出分类保持可见");
  adBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${adBase + 1}`, "AD8 文档二次确认");
  adBody = await evaluate(`window.__aiMock.taskConfirmCalls[${adBase}]`);
  check(adBody.docId === "R1" && adBody.docTitle === "登录页文档（新）" && adBody.docCategoryId === "" && adBody.docParentId === "R3", "AD8 文档标题/移出分类/保留父文档随确认提交");

  await resetAi();
  await sendChat("改用例：登录校验");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="update_case"] [data-ai-case]')`, "AD9 用例候选卡");
  await setField("[data-ai-case]", "TC1");
  await waitFor(`(document.querySelector('[data-ai-action-kind="update_case"] .ai-target-title') || {}).textContent && document.querySelector('[data-ai-action-kind="update_case"] .ai-target-title').textContent.indexOf("登录校验-正常") >= 0`, "AD9 选中用例");
  check(true, "AD9 选中用例后显示目标");

  await sendChat("改用例已选");
  await waitFor(`!!document.querySelector("[data-ai-case-module]") && !!document.querySelector("[data-ai-case-type]")`, "AD10 用例字段卡");
  const caseCard = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="update_case"]');
    var val = function(sel){ var el = c.querySelector(sel); return el ? el.value : "(none)"; };
    return { title:val("[data-ai-case-title]"), pre:val("[data-ai-case-pre]"), data:val("[data-ai-case-data]"),
      prio:val("[data-ai-case-priority]"), type:val("[data-ai-case-type]"), stage:val("[data-ai-case-stage]"),
      module:val("[data-ai-case-module]"), text:c.textContent };
  })()`);
  check(caseCard.title === "登录校验-正常（改）" && caseCard.pre === "已登录" && caseCard.data === "账号 A", "AD10 用例标题/前置/数据回填");
  check(caseCard.prio === "P1" && caseCard.type === "api" && caseCard.stage === "regress" && caseCard.module === "M2", "AD11 用例优先级/类型/阶段/目录回填");
  check(caseCard.text.indexOf("共 2 步") >= 0 && caseCard.text.indexOf("输入账号密码") >= 0, "AD12 步骤只读展示并提示整体替换");
  await setField("[data-ai-case-pre]", "", "input");
  await setField("[data-ai-case-stage]", "accept");
  await waitFor(`document.querySelector("[data-ai-case-stage]").value === "accept"`, "AD12 改阶段");
  const casePreviewBase = await evaluate(`window.__aiMock.previewCalls.length`);
  await evaluate(`document.querySelector("[data-ai-preview]").click(); true`);
  await waitFor(`window.__aiMock.previewCalls.length === ${casePreviewBase + 1}`, "AD13 用例预检请求");
  const casePreview = await evaluate(`window.__aiMock.previewCalls[${casePreviewBase}]`);
  check(casePreview.caseId === "TC1" && casePreview.precondition === "" && casePreview.stage === "accept"
    && Array.isArray(casePreview.steps) && casePreview.steps.length === 2, "AD13 预检载荷应用清空与阶段修改");
  adBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${adBase + 1}`, "AD13 用例确认");
  adBody = await evaluate(`window.__aiMock.taskConfirmCalls[${adBase}]`);
  check(adBody.caseId === "TC1" && adBody.caseTitle === "登录校验-正常（改）" && adBody.precondition === ""
    && adBody.testData === "账号 A" && adBody.priority === "P1" && adBody.caseType === "api"
    && adBody.stage === "accept" && adBody.moduleId === "M2", "AD14 用例确认载荷带清空/字段/目录");
  check(adBody.steps.length === 2 && adBody.steps[0].action === "输入账号密码" && adBody.steps[0].expected === "登录成功", "AD15 用例步骤随确认整体提交");
  await waitFor(`Array.prototype.slice.call(document.querySelectorAll(".ai-msg [data-ai-href]")).some(function(b){
    return b.getAttribute("data-ai-href") === "#/testcases" && b.textContent.indexOf("打开用例") >= 0; })`, "AD16 用例回执入口");
  check(true, "AD16 用例成功回执给出打开用例");

  await resetAi();
  await sendChat("改版本：V1.0");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="update_version"] [data-ai-version-update]')`, "AD17 版本候选卡");
  await setField("[data-ai-version-update]", "V1");
  await waitFor(`(document.querySelector('[data-ai-action-kind="update_version"] .ai-target-title') || {}).textContent && document.querySelector('[data-ai-action-kind="update_version"] .ai-target-title').textContent.indexOf("V1.0") >= 0`, "AD17 选中版本");
  check(true, "AD17 选中版本后显示目标");

  await sendChat("改版本已选");
  await waitFor(`!!document.querySelector("[data-ai-version-name]") && !!document.querySelector("[data-ai-version-target]")`, "AD18 版本字段卡");
  const verCard = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="update_version"]');
    return { name:(c.querySelector("[data-ai-version-name]") || {}).value || "",
      desc:(c.querySelector("[data-ai-version-desc]") || {}).value || "",
      start:(c.querySelector("[data-ai-version-start]") || {}).value || "",
      target:(c.querySelector("[data-ai-version-target]") || {}).value || "" };
  })()`);
  check(verCard.name === "V1.0" && verCard.desc === "首个正式版本" && verCard.start === "2026-12-01" && verCard.target === "2026-12-20", "AD18 版本名称/说明/日期回填");
  await setField("[data-ai-version-name]", "V1.1", "input");
  await setField("[data-ai-version-desc]", "", "input");
  await setField("[data-ai-version-target]", "", "input");
  await shot("ai-update-version-card.png");
  adBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${adBase + 1}`, "AD19 版本确认");
  adBody = await evaluate(`window.__aiMock.taskConfirmCalls[${adBase}]`);
  check(adBody.versionId === "V1" && adBody.reqId === "P1" && adBody.title === "V1.1" && adBody.startDate === "2026-12-01", "AD19 版本名称与开始日期随确认提交");
  check(!("description" in adBody) && !("targetDate" in adBody)
    && JSON.stringify(adBody.clearFields) === '["description","targetDate"]', "AD20 版本清空说明与目标日期写入 clearFields");
  await waitFor(`Array.prototype.slice.call(document.querySelectorAll(".ai-msg [data-ai-href]")).some(function(b){
    return b.getAttribute("data-ai-href").indexOf("#/version?id=V1") === 0 && b.textContent.indexOf("打开版本") >= 0; })`, "AD21 版本回执入口");
  check(true, "AD21 版本成功回执给出打开版本");

  // ---------- AE 批次1：扩展 update_task / update_demand 字段 ----------
  await resetAi();
  await sendChat("扩展字段：工作项");
  await waitFor(`!!document.querySelector("[data-ai-update-title]") && !!document.querySelector("[data-ai-update-category]")`, "AE1 工作项扩展字段卡");
  const taskCard = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="update_task"]');
    return { title:(c.querySelector("[data-ai-update-title]") || {}).value || "",
      type:(c.querySelector("[data-ai-update-type]") || {}).value || "",
      cat:(c.querySelector("[data-ai-update-category]") || {}).value || "",
      sev:!!c.querySelector("[data-ai-update-sev]") };
  })()`);
  check(taskCard.title === "登录页表单必填校验" && taskCard.type === "task" && taskCard.cat === "C1", "AE1 工作项标题/类型/分类回填");
  check(taskCard.sev === false, "AE2 非缺陷不显示严重度");
  await setField("[data-ai-update-type]", "bug");
  await waitFor(`!!document.querySelector("[data-ai-update-sev]")`, "AE2 切换缺陷后出现严重度");
  check(true, "AE3 切换为缺陷后出现严重度");
  await setField("[data-ai-update-sev]", "critical");
  await setField("[data-ai-update-category]", "C2");
  await waitFor(`document.querySelector("[data-ai-update-category]").value === "C2"`, "AE3 改分类");
  adBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${adBase + 1}`, "AE4 工作项确认");
  adBody = await evaluate(`window.__aiMock.taskConfirmCalls[${adBase}]`);
  check(adBody.taskId === "K1" && adBody.title === "登录页表单必填校验" && adBody.itemType === "bug"
    && adBody.severity === "critical" && adBody.categoryId === "C2" && adBody.priority === "P2", "AE4 工作项确认载荷带标题/类型/严重度/分类");

  await resetAi();
  await sendChat("扩展字段：需求");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="update_demand"] [data-ai-demand-update]')`, "AE5 需求目标候选");
  await setField("[data-ai-demand-update]", "D1");
  await waitFor(`(document.querySelector('[data-ai-action-kind="update_demand"] .ai-draft-note') || {}).textContent.indexOf("已完成") >= 0`, "AE5 选中已完成需求");
  const demandCard = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="update_demand"]');
    return { hasTitle:!!c.querySelector('[data-ai-demand-update-field="title"]'),
      hasExpect:!!c.querySelector('[data-ai-demand-update-field="expectDate"]'),
      hasStart:!!c.querySelector('[data-ai-demand-update-field="plannedStart"]'),
      hasKind:!!c.querySelector('[data-ai-demand-update-field="itemKind"]'),
      cat:(c.querySelector('[data-ai-demand-update-field="categoryId"]') || {}).value || "",
      note:(c.querySelector(".ai-draft-note") || {}).textContent || "" };
  })()`);
  check(demandCard.hasTitle && !demandCard.hasExpect && !demandCard.hasStart && !demandCard.hasKind, "AE6 已完成需求隐藏期望日期/计划/类型");
  check(demandCard.note.indexOf("只能修改内容字段") >= 0 && demandCard.cat === "", "AE7 已完成需求给出字段限制说明");
  await waitFor(`!!document.querySelector('[data-ai-demand-update-field="categoryId"]') && document.querySelector('[data-ai-demand-update-field="categoryId"]').options.length === 4`, "AE7 分类候选加载");
  await setField('[data-ai-demand-update-field="title"]', "登录页改版（完成）", "input");
  await setField('[data-ai-demand-update-field="categoryId"]', "DC2");
  await setField('[data-ai-demand-update-field="proposedDate"]', "2026-12-02", "input");
  await setField('[data-ai-demand-update-field="wsjfBusiness"]', "5", "input");
  adBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector("[data-ai-confirm]").click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${adBase + 1}`, "AE8 需求确认");
  adBody = await evaluate(`window.__aiMock.taskConfirmCalls[${adBase}]`);
  check(adBody.demandId === "D1" && adBody.title === "登录页改版（完成）" && adBody.categoryId === "DC2"
    && adBody.proposedDate === "2026-12-02" && adBody.wsjfBusiness === 5 && adBody.acceptText === "支持手机号登录", "AE8 需求确认载荷带标题/分类/提出日期/WSJF");
  check(!("expectDate" in adBody) && !("plannedStart" in adBody) && !("itemKind" in adBody)
    && JSON.stringify(adBody.clearFields) === "[]", "AE9 已完成需求不提交被限制字段也不误清空");

  // ---------- Z1–Z5 测试计划四类卡片 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("给项目甲建回归测试计划");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="create_test_plan"]')`, "Z1 创建测试计划卡");
  let tp = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="create_test_plan"]');
    return {
      title: (c.querySelector("[data-ai-title]") || {}).value || "",
      start: (c.querySelector("[data-ai-tp-start]") || {}).value || "",
      end: (c.querySelector("[data-ai-tp-end]") || {}).value || "",
      version: (c.querySelector("[data-ai-version]") || {}).value || "",
      versionOptions: c.querySelector("[data-ai-version]") ? c.querySelector("[data-ai-version]").options.length : 0,
      owner: (c.querySelector("[data-ai-owner]") || {}).value || "",
      note: (c.querySelector("[data-ai-note]") || {}).value || "",
      project: (c.querySelector(".ai-target-title") || {}).textContent || "",
      confirmDisabled: (c.querySelector("[data-ai-confirm]") || {}).disabled
    };
  })()`);
  check(tp.title === "回归测试", "Z1.1 计划名称回填");
  check(tp.start === "2026-12-05" && tp.end === "2026-12-06", "Z1.2 计划起止日期回填");
  check(tp.version === "V1" && tp.versionOptions === 3, "Z1.3 版本候选含「不关联」并可预选");
  check(tp.owner === "U2" && tp.note.indexOf("登录与支付") >= 0, "Z1.4 执行人与说明回填");
  check(tp.project.indexOf("项目甲") >= 0, "Z1.5 项目按可见范围展示");
  check(tp.confirmDisabled === false, "Z1.6 信息齐全可直接确认");
  var tpBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector('[data-ai-confirm]').click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${tpBase + 1}`, "Z1.7 创建计划确认");
  var tpBody = await evaluate(`window.__aiMock.taskConfirmCalls[${tpBase}]`);
  check(tpBody.reqId === "P1" && tpBody.title === "回归测试", "Z1.8 确认载荷带项目与名称");
  check(tpBody.versionId === "V1" && tpBody.plannedStart === "2026-12-05" && tpBody.plannedEnd === "2026-12-06", "Z1.9 版本与日期随确认提交");
  check(tpBody.ownerUserId === "U2" && tpBody.note.indexOf("登录与支付") >= 0, "Z1.10 执行人与说明随确认提交");
  await waitFor(`Array.prototype.slice.call(document.querySelectorAll(".ai-msg [data-ai-href]")).some(function(b){
    return b.getAttribute("data-ai-href") === "#/testcases" && b.textContent.indexOf("打开测试计划") >= 0; })`, "Z1.11 成功回执给出测试计划入口");

  await sendChat("把回归计划标记完成");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="set_test_plan_status"]')`, "Z2 状态流转卡");
  tp = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="set_test_plan_status"]');
    return {
      text: c.textContent || "",
      status: (c.querySelector("[data-ai-tp-status]") || {}).value || "",
      confirmDisabled: (c.querySelector("[data-ai-confirm]") || {}).disabled
    };
  })()`);
  check(tp.text.indexOf("回归测试") >= 0 && tp.text.indexOf("进行中") >= 0, "Z2.1 已解析计划显示名称与当前状态");
  check(tp.status === "done" && tp.confirmDisabled === false, "Z2.2 目标状态预选且可确认");
  tpBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector('[data-ai-confirm]').click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${tpBase + 1}`, "Z2.3 状态流转确认");
  tpBody = await evaluate(`window.__aiMock.taskConfirmCalls[${tpBase}]`);
  check(tpBody.planId === "TP1" && tpBody.planStatus === "done" && !("note" in tpBody), "Z2.4 确认载荷带计划与目标状态");

  await sendChat("把已完成计划改回草稿");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="set_test_plan_status"]')`, "Z3 回退卡");
  tp = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="set_test_plan_status"]');
    return {
      status: (c.querySelector("[data-ai-tp-status]") || {}).value || "",
      disabled: (c.querySelector("[data-ai-confirm]") || {}).disabled,
      hint: (c.querySelector("[data-ai-hint]") || {}).textContent || ""
    };
  })()`);
  check(tp.status === "draft" && tp.disabled === true, "Z3.1 已完成回退到草稿需先填原因");
  check(tp.hint.indexOf("回退") >= 0, "Z3.2 提示说明缺回退原因");
  await evaluate(`(function(){
    var el = document.querySelector("[data-ai-note]");
    el.value = "需求变更，重新打开"; el.dispatchEvent(new Event("input", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "Z3.3 填写原因后可确认");
  check(true, "Z3.3 填写原因后解除限制");
  tpBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector('[data-ai-confirm]').click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${tpBase + 1}`, "Z3.4 回退确认");
  tpBody = await evaluate(`window.__aiMock.taskConfirmCalls[${tpBase}]`);
  check(tpBody.note === "需求变更，重新打开", "Z3.5 回退原因随确认提交");

  await sendChat("把回归计划的版本用例带入");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="add_test_plan_cases"]')`, "Z4 带入用例卡");
  tp = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="add_test_plan_cases"]');
    var s = c.querySelector("[data-ai-tp-plan]");
    return { hasSelect: !!s, options: s ? s.options.length : 0,
      disabled: (c.querySelector("[data-ai-confirm]") || {}).disabled };
  })()`);
  check(tp.hasSelect && tp.options === 3 && tp.disabled === true, "Z4.1 多条计划给下拉且未选时禁用确认");
  await evaluate(`(function(){
    var s = document.querySelector("[data-ai-tp-plan]");
    s.value = "TP2"; s.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`(function(){
    var c = document.querySelector('[data-ai-action-kind="add_test_plan_cases"]');
    return !!c && c.textContent.indexOf("回归冒烟") >= 0 && c.textContent.indexOf("V2.0") >= 0;
  })()`, "Z4.2 选中计划后补详情");
  check(await evaluate(`!document.querySelector("[data-ai-tp-plan]")`), "Z4.2 选中后改为静态目标");
  tpBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await evaluate(`document.querySelector('[data-ai-confirm]').click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${tpBase + 1}`, "Z4.3 带入用例确认");
  tpBody = await evaluate(`window.__aiMock.taskConfirmCalls[${tpBase}]`);
  check(tpBody.planId === "TP2", "Z4.4 确认载荷带卡片补选的计划");

  await sendChat("把回归计划的版本用例带入");
  await waitFor(`!!document.querySelector('[data-ai-tp-plan]')`, "Z4.5 再次带入用例");
  await evaluate(`(function(){
    var s = document.querySelector("[data-ai-tp-plan]");
    s.value = "TP1"; s.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`(function(){
    var c = document.querySelector('[data-ai-action-kind="add_test_plan_cases"]');
    return !!c && c.textContent.indexOf("计划已完成") >= 0;
  })()`, "Z4.6 已完成计划给出警告");
  check(true, "Z4.6 已完成计划给出警告");

  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("把回归计划分派给张三");
  await waitFor(`!!document.querySelector('[data-ai-action-kind="assign_test_plan_cases"]')`, "Z5 分派卡");
  tp = await evaluate(`(function(){
    var c = document.querySelector('[data-ai-action-kind="assign_test_plan_cases"]');
    return { owner: (c.querySelector("[data-ai-owner]") || {}).value || "",
      disabled: (c.querySelector("[data-ai-confirm]") || {}).disabled,
      chips: c.textContent };
  })()`);
  check(tp.owner === "U2" && tp.disabled === false, "Z5.1 执行人预选且可确认");
  check(tp.chips.indexOf("4 条用例") >= 0, "Z5.2 展示将分派的用例数");
  await evaluate(`(function(){
    var s = document.querySelector("[data-ai-owner]");
    s.value = ""; s.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === true`, "Z5.3 清空执行人后禁用");
  check(true, "Z5.3 清空执行人后禁用");
  await evaluate(`(function(){
    var s = document.querySelector("[data-ai-owner]");
    s.value = "U2"; s.dispatchEvent(new Event("change", { bubbles:true }));
    return true;
  })()`);
  tpBase = await evaluate(`window.__aiMock.taskConfirmCalls.length`);
  await waitFor(`document.querySelector("[data-ai-confirm]").disabled === false`, "Z5.4 重新选择后可确认");
  await evaluate(`document.querySelector('[data-ai-confirm]').click(); true`);
  await waitFor(`window.__aiMock.taskConfirmCalls.length === ${tpBase + 1}`, "Z5.5 分派确认");
  tpBody = await evaluate(`window.__aiMock.taskConfirmCalls[${tpBase}]`);
  check(tpBody.planId === "TP1" && tpBody.ownerUserId === "U2", "Z5.6 确认载荷带计划与执行人");

  // ---------- AL 一句话建版本并制定发布计划：版本由前一步注入，名称/原因落到通用字段 ----------
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);
  await sendChat("发布计划链：建 1.2.0 并制定发布计划");
  await waitFor(`document.querySelectorAll(".ai-plan-step").length === 2`, "AL0 发布计划链计划卡");
  const releaseInfo = await evaluate(`(function(){
    var s = document.querySelector('.ai-plan-step[data-ai-plan-step="1"]');
    return { text:s ? s.textContent : "", injected:!!(s && s.querySelector('[data-ai-plan-injected]')),
      queue:!!document.querySelector("[data-ai-plan-queue]"),
      disabled:!!(document.querySelector("[data-ai-plan-confirm]") || {}).disabled };
  })()`);
  check(releaseInfo.text.indexOf("来自第 1 步") >= 0 && releaseInfo.injected, "AL1 发布计划步骤显示版本来自第 1 步");
  check(!releaseInfo.queue, "AL2 含发布计划的计划不展示后台执行入口");
  check(!releaseInfo.disabled, "AL3 版本注入后无需再补项目与版本即可确认");
  await evaluate(`(function(){
    var name = document.querySelector('[data-ai-plan-edit="releasePlanName"]');
    name.value = "1.2.0 上线计划"; name.dispatchEvent(new Event("input", { bubbles:true }));
    var reason = document.querySelector('[data-ai-plan-edit="releasePlanReason"]');
    reason.value = "客户要求本月上线"; reason.dispatchEvent(new Event("input", { bubbles:true }));
    return true;
  })()`);
  const releaseBase = await evaluate(`window.__aiMock.confirmCalls.length`);
  await evaluate(`window.__aiMock.setMode("update"); document.querySelector("[data-ai-plan-confirm]").click(); true`);
  await waitFor(`window.__aiMock.confirmCalls.length === ${releaseBase + 1}`, "AL4 发布计划链确认请求");
  const releaseBody = await evaluate(`window.__aiMock.confirmCalls[${releaseBase}]`);
  const releaseStep = (releaseBody.steps || []).filter(function(s){ return s.index === 1; })[0] || {};
  check(releaseStep.title === "1.2.0 上线计划" && releaseStep.note === "客户要求本月上线",
    "AL5 计划名称与调整原因落到 title / note" + (releaseStep.title === "1.2.0 上线计划" ? "" : "：" + JSON.stringify(releaseBody.steps)));
  check(!("releasePlanName" in releaseStep) && !("versionId" in releaseStep), "AL6 不提交前端专名字段，版本由服务端注入");
  await evaluate(`document.querySelector("[data-ai-reset]").click(); true`);

  check(errors.length === 0, "F1 页面无 JS 异常" + (errors.length ? "：" + errors.join(" | ") : ""));
} catch (e) {
  failed++;
  if (process.env.E2E_KEEP_HARNESS !== "1") { try { fs.unlinkSync(HARNESS); } catch (err) {} }
  else console.log("  harness 保留：" + HARNESS);
  console.log("  FAIL 运行异常：" + (e && e.stack || e));
} finally {
  try { if (ws) ws.close(); } catch (e) {}
  try { chrome.kill("SIGTERM"); } catch (e) {}
  try { server.kill("SIGTERM"); } catch (e) {}
  /* 成功和失败都要清掉临时页；只有显式要求保留时才留下 */
  if (process.env.E2E_KEEP_HARNESS !== "1") { try { fs.unlinkSync(HARNESS); } catch (e) {} }
}
console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
process.exit(failed ? 1 : 0);
