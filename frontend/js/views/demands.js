/* views/demands · 需求池：五态看板、主状态工作页与交付证据派生阶段 */

import { API } from "../core/api.js";
import { apply as aiApplyCapabilities, get as aiCapability } from "../core/ai-actions.js";
import { runPageCapability } from "../core/ai-field.js";
import { AIProgress, aiApplyFailText, aiErrorText as aiErrMsg, aiUsageText } from "../core/ai-progress.js";
import { mountDraftBoard } from "../core/ai-draft-board.js";
import { openPrdPreview } from "../core/ai-prd.js";
import { mountCommentAi } from "../core/comment-ai.js";
import { attachContinuation } from "../core/ai-continue.js";
import { loadCategories } from "../core/app.js";
import { openAttPreview, previewable, kindOf, localPreviewable, openImageElementPreview } from "../core/att-preview.js";
import { bindFileDrop, createAttachKit, uploadAttachment, validateFiles, reportRejected, openAttachment } from "../core/attach-kit.js";
import { createDescImageUploader } from "../core/desc-image.js";
import { fitInsertedImage, notifyResizeHint } from "../core/img-fit.js";
import { loadSunEditor, createSunEditor, bindEditorEvents, loadPurify, editorFallbackText } from "../core/sun-editor.js";
import { attachmentAccept, maxSizeLabel } from "../core/app-limits.js";
import { $ } from "../core/dom.js";
import { openDateAt } from "../core/date-picker.js";
import { loadViews, pruneUnknownCats, savedViewsFor } from "../core/filters-ui.js";
import { mountDemandGovernance } from "../core/governance.js";
import { icon } from "../core/icons.js";
import { isMobile } from "../core/layout.js";
import { listDensitySegHTML } from "../core/list-density.js";
import { demLogMergeMinutes } from "../lib/dem-log-prefs.js";
import { versionSetChipHTML, versionSetTextSuffix } from "../lib/version-chips.js";
import { nextVersionBase, suggestVersionName, versionDateToken, versionNamesOf } from "../lib/version-name.js";
import { buildUnitIndex, loadRepos } from "../lib/release-units.js";
import { createMentionPicker } from "../core/mention-picker.js";
import { MOBILE_APPROVALS } from "../core/mobile-rules.js";
import { mountSingleScope, openProjectScope } from "../core/project-scope-selector.js";
import { decorateSelect as decorateOptionSelect, options as dictOptions, promptAdd as promptAddOption } from "../core/option-dict.js";
import * as listPrefs from "../core/list-preferences.js";
import { aiMentionAsk, openReminderModal, offerReminderSuggestion } from "../core/reminders.js";
import { activeView, setReturnOrigin, showView } from "../core/router.js";
import { openTaskById } from "../core/task-actions.js";
import { openTaskDrawer, syncAssocRead, syncAssocViewBtns, syncDemandLabelFromCache } from "../core/task-drawer.js";
import { canEditReq, canManageCase, canTestProject, catNameById, catTag, memberNameById, projectGroups, projectOptionsHTML, reqNameById, reqSetId, rt, setNameById } from "../core/state.js";
import { UI, esc, toast, toastAction, copyToClipboard } from "../core/ui.js";
import { bindRetry } from "../core/utils.js";
import { selectionInside } from "../core/selection-remind.js";
import { PRIORITIES, isHtml, assocLinkHTML, taskDescText, taskVersionIds, taskVersionLinksHTML, taskVersionsText, taskPublicationHTML, fmtReleaseTime, colName, demandGanttInfoHTML, docTypeName, fmtMinutesShort, fmtSize, fmtTs, iso, priColor, priName, priTagHTML, typeBadgeHTML, demandNoText, versionStatusName, versionStatusTagHTML } from "../lib/format.js";
import { GS } from "../lib/gantt-shared.js";
import { STAGE_META } from "../lib/stage-hours.js";
import { registerHelp, caliberMarkHTML, initCaliberHelp } from "../lib/caliber-help.js";
import { loadProjectMembers } from "../lib/member-labels.js";
import { defaultDraftOwnerOptions, draftOwnerFieldHTML, draftOwnerOptionsHTML, fillDraftOwnerSelects, loadDraftOwnerOptions, memberToOption, openDraftOwnerPicker, openPeoplePicker, peopleFieldHTML, readDraftOwner } from "../lib/people-picker.js";
import { loadReqs } from "./board.js";
import { ensureCss } from "../core/view-css.js";

/* 只读渲染与编辑器共用 DOMPurify；加载失败时只读路径降级为纯文本 */
loadPurify().catch(function(){ /* 降级路径已兜底 */ });

var demandReq = $("demandReq"), demandsMeta = $("demandsMeta"), demandBody = $("demandBody"),
    demandGanttBar = $("demandGanttBar"), demandGanttHelp = $("demandGanttHelp"), demandsPage = $("demandsPage"),
    dReq = $("dReq"), dTitle = $("dTitle"), dDesc = $("dDesc"), dAccept = $("dAccept"),
    dSource = $("dSource"), dKind = $("dKind"), dCategory = $("dCategory"), dExpect = $("dExpect"), dReviewer = $("dReviewer"),
    dProposed = $("dProposed"),
    dWsjfB = $("dWsjfB"), dWsjfU = $("dWsjfU"), dWsjfR = $("dWsjfR"), dWsjfE = $("dWsjfE"),
    fDemandTitle = $("fDemandTitle"), btnSaveDemand = $("btnSaveDemand"), demandFormTitle = $("demandFormTitle"),
    dpVersion = $("dpVersion"), dpVersionBtn = $("dpVersionBtn"), dpVersionTxt = $("dpVersionTxt"),
    dpNote = $("dpNote"), fDemandPlanVer = $("fDemandPlanVer"), btnDoPlan = $("btnDoPlan"),
    dpPlannedStart = $("dpPlannedStart"), dpPlannedEnd = $("dpPlannedEnd"), dpPriority = $("dpPriority"),
    dpPlanConflict = $("dpPlanConflict"),
    dpTaskBlock = $("fDemandPlanTasks"), dpTaskToggle = $("dpTaskToggle"), dpTaskSummary = $("dpTaskSummary"),
    dpTaskPicker = $("dpTaskPicker"), dpTaskExpandBtn = $("dpTaskExpandBtn"), dpTaskSearch = $("dpTaskSearch"),
    dpTaskCount = $("dpTaskCount"), dpTaskList = $("dpTaskList"), dpTaskEmpty = $("dpTaskEmpty");

var COLS = [
  ["review", "待评审", "var(--text-3)"],
  ["pass", "已通过", "var(--info)"],
  ["plan", "已排期", "var(--success)"],
  ["done", "已完成", "var(--plum)"],
  ["closed", "已关闭", "var(--text-3)"]
];
var STATUS_HINTS = {
  review: "评审工作台：通过进入排期准备，不通过进入关闭归档",
  pass: "排期准备页：只处理评审通过、尚未排期的需求",
  plan: "交付执行页：交付阶段由工作项开工事实派生",
  done: "完成工作台：工作项全部完成且用例通过后自动进入，交付另行判定",
  closed: "关闭归档：保留关闭原因与关闭前阶段，可恢复到原流程"
};
var DELIVERY_STAGES = [
  ["waiting", "待开工"],
  ["active", "推进中"],
  ["donePending", "待发布"],
  ["delivered", "已交付"]
];
var CLOSE_REASONS = { rej:"评审不通过", cancel:"中途取消", dup:"重复需求", defer:"暂缓待复核" };
/* 类型只在待评审可改，之后由流转锁定；新建 / 列表行内 / 详情事实三处共用空间候选，自定义值以原文本落库 */
if(dKind) decorateOptionSelect(dKind, "demand_kind", { value: dKind.value || "新功能" });
var CLOSE_STAGES = { review:"待评审", pass:"已通过", plan:"已排期", done:"已完成" };
/* 页面级「!」：状态与流转、交付阶段派生边界，口径与 DemandService / DemandMapper 一致 */
var DEMAND_FLOW_HELP = {
  title: "需求状态与流转",
  rows: [
    ["待评审", "新建需求默认进入。评审通过进入「已通过」；不通过会直接关闭并记录原因，之后只能重新打开回「待评审」。", "mute"],
    ["已通过", "等待排期。可撤回评审回到待评审，也可以直接关闭；历史已交付的需求可直接做人工交付判定（仅可判已交付，不改主状态）。", "ok"],
    ["已排期", "已绑定目标版本与计划日期。调期仍停留在已排期；撤销排期回到已通过，并清空版本与计划日期。交付阶段在这里只读派生。", "ok"],
    ["已完成", "至少 1 个工作项全部完成，且关联用例最新执行全部通过（0 条用例视为通过）时自动进入；有成功生产发布或人工交付判定也直接完成。工作项重开、用例执行失败或发布回滚会自动退回「已排期」，版本与计划日期不变。完成 ≠ 交付。", "type-story"],
    ["交付阶段", "只读派生：已排期上为待开工 → 推进中（工作项真实开工）；已完成上为待发布 → 已交付（成功生产发布或人工交付判定）；已通过未排期仅在人工判定或真实发布后显示已交付。阶段不能手工改。", "mute"],
    ["已关闭", "保留关闭原因与关闭前阶段。评审不通过的只能重新打开回「待评审」；其他关闭恢复后回到「已通过」，需要重新排期。已完成需求不能直接关闭；需先撤回完成证据（工作项重开、用例失败或发布回滚）让需求退回已排期。", "mute"],
    ["约束", "排期不能选已发布、已关闭或已取消的版本；人工交付判定可补录已通过（未排期）或已完成需求，绑定当前目标版本，换版本即失效。", "warn"]
  ],
  note: "每次流转都会写需求日志并通知相关人；关闭与撤销排期都不会修改关联工作项的日期或版本。",
  image: "diagrams/demand-main-state.png",
  imageAlt: "沙漏·需求主状态机：待评审 → 已通过 → 已排期 → 已完成 → 已关闭，关闭后可重新打开回到原流程",
  imageCaption: "需求主状态机（点击图放大）：实线是主链推进，虚线是关闭 / 重新打开。"
};
/* 交付阶段「?」：在已排期 / 已完成内出现，已通过未排期仅在人工判定或真实发布后显示已交付 */
var DEMAND_STAGE_HELP = {
  title: "交付阶段怎么变",
  rows: [
    ["待开工", "排期完成后的默认阶段，还没有任何开工证据。", "mute"],
    ["推进中", "任一关联工作项移出「待处理」即触发：看板拖动、开始计时 / 补记工时，或创建时就不在「待处理」。开工是历史事实，之后拖回「待处理」也不会退回。", "type-story"],
    ["待发布", "需求进入「已完成」后，还没有成功生产发布或人工交付判定。", "warn"],
    ["已交付", "发布记录里有该需求，且是成功的正式生产发布、未回滚；或人工判定为已交付。已通过未排期需求也可直接人工判定为已交付。", "ok"],
    ["回退", "工作项重开或用例失败 → 需求退回「已排期」，阶段回到推进中 / 待开工；发布回滚 → 回到「待发布」。", "mute"],
    ["人工判定", "只能补「待发布 / 已交付」；已通过未排期仅可判「已交付」且不改主状态。绑定当前目标版本，排期到版本、换版本或检测到真实生产发布后，人工判定不再生效。", "warn"]
  ],
  note: "阶段实时计算、不落库；已排期显示待开工 / 推进中，已完成显示待发布 / 已交付，已通过未排期仅在判为已交付或有真实生产发布时显示已交付。优先级：真实发布 > 人工已交付 > 待发布；开工证据只决定已排期内的推进中。"
};
/* 待确认「?」：被动队列的判定口径与边界 */
var DEMAND_CONFIRM_HELP = {
  title: "待确认怎么判定",
  rows: [
    ["用例未通过", "关联工作项全部完成，但用例还没全部通过（0 条用例按通过处理）。补齐用例执行后需求会自动完成，不需要手动改需求状态。", "warn"],
    ["缺目标版本", "需求已完成（或满足完成条件），但没有关联目标版本。交付阶段只能停在「待发布」，关联同项目未发布版本后才能进入发布流程。", "mute"],
    ["缺发布证据", "目标版本已标记发布，但发布记录里没有该需求，也没有人工交付判定。补录真实生产发布，或对历史条目做人工交付判定。", "warn"],
    ["不进入队列", "工作项进行中、待测试、测试中属于正常执行；已交付、已关闭或已有成功生产发布/人工交付的需求也不再提示。", "mute"],
    ["稍后提醒", "按人记录 7 天，只影响自己的队列；需求状态、证据与其他人看到的结果都不变。到期后重新进入队列。", "mute"]
  ],
  note: "队列只做被动提示：改工作项状态不会弹窗询问是否调整需求状态；完成与退回仍由系统按工作项、用例与发布证据自动判定。"
};
registerHelp({
  "demands.flow": DEMAND_FLOW_HELP,
  "demands.stage": DEMAND_STAGE_HELP,
  "demands.confirm": DEMAND_CONFIRM_HELP
});
initCaliberHelp();
var PRI_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 };
var STATUS_ORDER = { review: 0, pass: 1, plan: 2, done: 3, closed: 4, rej: 4, canceled: 4 };
/* P0 的排序值是 0，不能用 || 兜底，否则会被当成最低优先级 */
function priRank(p){ return PRI_ORDER[p] === undefined ? 9 : PRI_ORDER[p]; }
var demands = [];
var demandBoard = null;        /* 看板：{status: {items, matched, hasMore}, counts, stageCounts, doneStageCounts, totalAll} */
var demandFacets = null;       /* 列表/甘特：筛选项计数（优先级/类型/分类/提出人） */
var demandStageCounts = null;  /* 列表/甘特：交付阶段计数（忽略阶段条件本身，保留状态与其他筛选） */
var demandTook = 0;            /* 最近一次分页查询耗时（毫秒），搜索时显示 */
var demandColExtra = {};       /* 看板列已滚动加载的追加条目 */
/* 三种形态查询口径不同，切回来时先用上次结果顶上，再静默补差，避免闪骨架 */
var demandViewCache = { board: null, table: null, gantt: null };
var demBoardStage = "all";
var demBoardBar = null, demBoardInput = null, demBoardTimer = null;
/* 工作页两种形态：卡片保留上下文，列表一屏扫完一个批次。只记本机，不占用服务端列表偏好
   DEM_WORK_LAYOUTS 必须先于 demWork 初始化，否则 demWorkLayoutPref() 读到 undefined 直接抛错 */
var DEM_SORT_DEFAULT_DIR = { rank:"asc", priority:"asc", expect:"asc", wsjf:"desc", created:"desc", updated:"desc" };
function demDefaultSortDir(sort){ return DEM_SORT_DEFAULT_DIR[sort] || "asc"; }
function demFlipSortDir(dir){ return dir === "desc" ? "asc" : "desc"; }
var DEM_WORK_LAYOUTS = ["card", "list"];
var demWork = {
  active:false, status:"plan", stage:"all", reqId:null, q:"", pris:[],
  versionId:"all", closeReason:"all", closeStage:"all", focus:"all",
  group:"version", sort:"expect", sortDir:"asc", layout:demWorkLayoutPref(),
  items:[], total:0, hasMore:false,
  response:null, seq:0, timer:null
};
/* 待确认队列：按需求聚合的被动提示，不改需求主状态，也不在工作项流转时弹窗询问 */
var DEM_CONFIRM_REASONS = {
  cases:{ label:"用例未全部通过", cls:"tag-warning" },
  version:{ label:"缺目标版本", cls:"tag-info" },
  evidence:{ label:"缺发布证据", cls:"tag-plum" }
};
var demConfirm = {
  filter:"all", q:"", mine:false, items:[], total:0, hasMore:false,
  summary:null, loaded:false, seq:0, selected:{}, timer:null
};
/* 回收站：独立子视图，渲染在 #demandBody，不单独占路由；返回时回到原来的看板/列表/甘特 */
var demRecycle = {
  active:false, q:"", reqId:"", deletedBy:"", days:30,
  items:[], total:0, hasMore:false, loading:false, seq:0, timer:null
};
function demWorkLayoutPref(){
  var v = "";
  try{ v = localStorage.getItem("ds.demWork.layout"); }catch(e){ return "card"; }
  return DEM_WORK_LAYOUTS.indexOf(v) >= 0 ? v : "card";
}
function setDemWorkLayout(v){
  if(DEM_WORK_LAYOUTS.indexOf(v) === -1 || demWork.layout === v) return;
  demWork.layout = v;
  try{ localStorage.setItem("ds.demWork.layout", v); }catch(e){ /* 受限环境忽略 */ }
  render();
}
function demWorkLayoutSegHTML(){
  var names = { card:"卡片", list:"列表" };
  return '<div class="seg mini dem-work-layout" role="group" aria-label="工作页展示形态">' + DEM_WORK_LAYOUTS.map(function(k){
    return '<button type="button" data-dem-work-layout="' + k + '" aria-pressed="' + (demWork.layout === k) + '">' + names[k] + '</button>';
  }).join("") + '</div>';
}
var demandTotal = 0;           /* 列表模式：当前筛选下的总数 */
var demandHasMore = false;
var demandServerFiltered = false;
var DEMAND_BOARD_PAGE = 50;
var DEMAND_TABLE_PAGE = 100;
var DEMAND_GANTT_PAGE = 100;
var DEMAND_GANTT_MAX_DAYS = 730;
/* 与服务端 DemandSaveRequest.source 的 @Size(max=40) 对齐 */
var DEMAND_SOURCE_MAX = 40;
/* 条内要放下「开发 12天+」这类文字所需的最小宽度 */
var DEMG_SEG_LABEL_MIN_W = 68;
var DEM_STAGE_ORDER = ["review", "plan", "design", "dev", "test", "complete", "release"];
var DEM_STAGE_NAMES = { review:"评审", plan:"排期", design:"设计", dev:"开发", test:"测试", complete:"完成", release:"发布", close:"关闭" };
/* 历史导入/旧接口写过英文类型（requirement 等），展示层统一映射成现行字典名，
   避免列表、卡片、详情出现一个不在筛选候选里的「requirement」标签。 */
var DEM_KIND_ALIASES = { requirement:"新功能", feature:"新功能", story:"新功能", bug:"缺陷", defect:"缺陷", optimization:"体验优化", ui:"体验优化" };
function demandKindName(v){
  var s = String(v == null ? "" : v).trim();
  return s ? (DEM_KIND_ALIASES[s.toLowerCase()] || s) : "其他";
}
var DEM_STAGE_COLORS = { review:"var(--text-3)", plan:"var(--info)", design:"var(--plum)", dev:"var(--primary)", test:"var(--warning)", complete:"var(--success)", release:"var(--success)", close:"var(--text-2)" };
var demGantt = { scale:"day", zoomDayW:28, rangeMode:"auto", anchorMonth:null, range:null, dayW:28, scrollLeft:0, scrolled:false, notice:"" };
var versions = [];           /* 当前项目的版本（目标版本展示/排期选择） */
var planVersions = null;     /* 排期弹窗可选版本：null=加载中，[]=无可用版本 */
var planVersionNamesAll = []; /* 该项目全部版本名（含已发布），只用于新建版本时推算推荐名 */
var planVersionsError = "";  /* 排期弹窗版本加载失败原因，空串表示正常 */
var versionNames = {};       /* 列表模式：全空间 versionId → 名称 */
var editingDemandId = null;
var planDemandId = null;
var planDemandReqId = null;  /* 排期弹窗所属项目：集级版本候选的覆盖/宿主判定用 */
var demandDetailLayer = null;  /* 当前打开的需求详情，供动作成功后一并关闭 */
var demandCommentReplyTo = null;   /* 当前回复的顶层评论 ID（一层回复） */
var demandCommentCtx = null;       /* 正在渲染的评论所属需求：给每条评论铺「提醒我」入口 */
var demandCommentMention = null;   /* 详情内发表评论的 @ 提及选择器 */
var demandOverviewMention = null;  /* 概览「评论」里快速记录的 @ 提及选择器 */
var editingDemandRevision = null, editingPlannedStart = null, editingPlannedEnd = null, editingDemandStatus = null;
var editingDemandReqId = null;  /* 打开编辑时的所属项目，保存成功据此判断是否发生了迁移 */
var planDemandRevision = null, planAction = "plan";
/* 排期弹窗内联带入：候选按所选版本懒加载，提交时先排期再补关联 */
var planTaskState = { seq:0, versionId:"", loaded:false, loading:false, items:[], selected:{}, query:"", total:0 };
var formPri = "P2";
var dragSrc = null;           /* 拖动中的卡片 { id, status, canSchedule } */
var dragOverCol = null;       /* 最近悬停的列：drop 未触发时用 dragend 兜底提示 */
/* 项目页「查看需求池」的跨视图定位参数；enterDemandsView 应用后清空 */
var pendingFocusReq = null;

function isOwner(){ return !!(rt.currentWs && rt.currentWs.myRole === "owner"); }
/* 需求写权限跟随所属项目：成员在只读项目下不显示/不放行任何写入口 */
function canWriteDemand(d){ return !!d && canEditReq(d.reqId); }
/* 评审流转与服务端一致，按所属项目写权限；删除仍仅空间主，排期另按 canSchedule */
function canReviewDemand(d){ return canWriteDemand(d); }
/* 可认领 = 待评审 + 未指派 + 我可写 + 非本人提交；服务端还会做同一组校验 */
function canClaimDemandReview(d){
  return !!d && d.status === "review" && !d.reviewerUserId && canReviewDemand(d) &&
    (!rt.currentUser || d.createdBy !== rt.currentUser.id);
}
function canScheduleDemand(d){ return !!d && d.canSchedule === true; }
function denySchedule(){ toast("仅空间主、管理员或可写项目负责人可管理需求排期", "warn"); }
function plannedText(d){
  if(!d || (!d.plannedStart && !d.plannedEnd)) return "";
  return (d.plannedStart || "未定") + " → " + (d.plannedEnd || "未定");
}
function denyDemandReadOnly(){ toast("你对该项目只有查看权限", "warn"); }
function writableReqs(){ return rt.reqList.filter(function(r){ return canEditReq(r.id); }); }
function statusName(st){
  if(st === "rej") return "已关闭 · 评审不通过";
  if(st === "canceled" || st === "cancelled") return "已关闭 · 中途取消";
  for(var i = 0; i < COLS.length; i++) if(COLS[i][0] === st) return COLS[i][1];
  return st;
}
function deliveryStageName(stage){
  for(var i = 0; i < DELIVERY_STAGES.length; i++) if(DELIVERY_STAGES[i][0] === stage) return DELIVERY_STAGES[i][1];
  return stage || "";
}
/* 派生阶段按主状态分组：已排期只看开工前后，已完成只看待发布/已交付 */
var DEM_STAGE_GROUPS = { plan:["waiting", "active"], done:["donePending", "delivered"] };
function demStageKeys(status){ return DEM_STAGE_GROUPS[status] || []; }
function demStageCounts(status){
  var src = status === "done" ? (demandBoard && demandBoard.doneStageCounts)
    : status === "plan" ? (demandBoard && demandBoard.stageCounts) : null;
  return src || {};
}
function closeReasonName(reason){ return CLOSE_REASONS[reason] || reason || "未记录原因"; }
function closeStageName(stage){ return CLOSE_STAGES[stage] || "待评审"; }
function restoreTargetName(d){ return d && d.closeStage === "review" ? "待评审" : "已通过"; }
function isClosedDemand(d){ return !!d && (d.status === "closed" || d.status === "rej" || d.status === "canceled" || d.status === "cancelled"); }
function versionName(id){
  if(!id) return "";
  for(var i = 0; i < versions.length; i++) if(versions[i].id === id) return versions[i].name;
  return versionNames[id] || "";
}
function demandVersionName(d){
  return d && (d.versionName || versionName(d.versionId)) || "";
}
/* 目标版本卡的点击语义：已排期直接换版本；已通过去排期；其余状态只说明由哪一步决定。
   卡片长相一致，点击行为必须可预期，避免已定版本却像坏字段一样点不动。 */
function demandVersionCardState(d, canEditText){
  var hasVersion = !!demandVersionName(d);
  var planned = !!plannedText(d);
  var clickable = !!(d && canEditText);
  var entry = "", title = "";
  if(clickable){
    if(d.status === "plan"){
      if(canScheduleDemand(d)){ entry = "version"; title = "点击调整目标版本"; }
      else { entry = "deny"; title = "没有排期权限"; }
    }else if(d.status === "pass"){
      if(canScheduleDemand(d)){ entry = "schedule"; title = "点击安排排期并确认目标版本"; }
      else { entry = "deny"; title = "没有排期权限"; }
    }else if(d.status === "review"){
      entry = "notice"; title = "评审通过后才能安排排期";
    }else if(d.status === "done"){
      entry = "notice"; title = "已完成的需求不再调整目标版本";
    }else{
      entry = "notice"; title = "当前状态不能调整目标版本";
    }
  }
  var sub = planned
    ? "计划 " + demandShortDay(d.plannedStart) + " → " + demandShortDay(d.plannedEnd)
    : (hasVersion && d.status === "pass" ? "已定版本 · 待排期" : "尚未进入版本计划");
  return { clickable:clickable, entry:entry, title:title, sub:sub };
}
/* 期望交付相对今天的天数：正数未到期，0 今天，负数已逾期 */
function demandExpectDelta(d){  if(!d || !d.expectDate) return null;
  var t = new Date(String(d.expectDate).substring(0, 10) + "T00:00:00");
  if(isNaN(t.getTime())) return null;
  var now = new Date();
  return Math.round((t - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
function demandExpectNote(d){
  if(!d || !d.expectDate) return "尚未评估";
  if(isClosedDemand(d)) return "已关闭";
  var delta = demandExpectDelta(d);
  if(delta === null) return "日期待确认";
  if(delta > 1) return delta + " 天后交付";
  if(delta === 1) return "明天交付";
  if(delta === 0) return "今天交付";
  return "已逾期 " + (-delta) + " 天";
}
function demandShortDay(s){ return s ? String(s).substring(5, 10) : "未定"; }
function wsjfText(d){
  if(d.wsjfScore === null || d.wsjfScore === undefined) return "";
  return "WSJF " + (Math.round(d.wsjfScore * 10) / 10);
}

/* ---------- 加载 ---------- */

var DEMAND_SET_PREFIX = "set:";
function syncReqSel(){
  if(!demandReq) return;
  var list = rt.reqList.filter(function(r){ return !r.archivedAt || r.id === rt.demandReqId; });
  /* 原生 select 对统一选择器保持空值=全部、项目 ID=单项目；项目集值仅用于交接，
     随后的 change 立即展开，绝不把 set: 交给旧接口。 */
  var setOptions = projectGroups(rt.reqList).filter(function(g){ return !!g.set; }).map(function(g){
    return '<option value="' + esc(DEMAND_SET_PREFIX + g.set.id) + '">' + esc(g.set.name) + '（项目集）</option>';
  }).join("");
  demandReq.innerHTML = '<option value="">全部项目</option>' + projectOptionsHTML(list, rt.demandReqId) + setOptions;
  demandReq.value = rt.demandReqId || demSmart.boardReq || "";
  if(demandReq.__scopeSelector) demandReq.__scopeSelector.sync();
  else demandReq.__scopeSelector = mountSingleScope(demandReq, {
    mode:"single", allValue:"", setPrefix:DEMAND_SET_PREFIX, title:"看板项目范围",
    projects:function(){ return rt.reqList || []; }
  });
}
function demandBoardScopeFromNative(raw){
  if(raw.indexOf(DEMAND_SET_PREFIX) !== 0) return { reqId:raw || null, reqs:[] };
  var setId = raw.slice(DEMAND_SET_PREFIX.length);
  var reqs = (rt.reqList || []).filter(function(r){ return r.setId === setId && !r.archivedAt; }).map(function(r){ return r.id; });
  if(reqs.length === 1) return { reqId:reqs[0], reqs:[] };
  if(!reqs.length) toast("项目集没有可筛选项目，看板保持全部项目", "warn");
  return { reqId:null, reqs:reqs };
}
var demandLoadSeq = 0;
function readDemandRoute(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var q = raw.indexOf("?");
  var name = q >= 0 ? raw.substring(0, q) : raw;
  var params = new URLSearchParams(q >= 0 ? raw.substring(q + 1) : "");
  var status = params.get("status");
  var isConfirm = status === "confirm";
  var valid = isConfirm || COLS.some(function(c){ return c[0] === status; });
  if(name !== "demands" || !valid){
    if(demWork.active){ demWork.active = false; demWork.seq++; }
    return false;
  }
  if(!demWork.active || demWork.status !== status){
    demWork.reqId = rt.demandReqId || null;
    demWork.q = demSmart.q || "";
    demWork.pris = demSmart.pris.slice();
    demWork.versionId = "all";
    demWork.closeReason = "all";
    demWork.closeStage = "all";
    demWork.focus = "all";
    demWork.group = status === "plan" || status === "done" ? "version" : (status === "closed" ? "reason" : "project");
    demWork.sort = status === "pass" ? "wsjf" : (status === "closed" ? "created" : "expect");
    demWork.sortDir = demDefaultSortDir(demWork.sort);
    if(isConfirm){
      demWork.group = "project";
      demWork.sort = "updated";
      demWork.sortDir = demDefaultSortDir("updated");
      demConfirm.filter = "all";
      demConfirm.q = "";
      demConfirm.mine = false;
      demConfirm.selected = {};
      demConfirm.items = [];
      demConfirm.total = 0;
      demConfirm.hasMore = false;
      demConfirm.summary = null;
      demConfirm.loaded = false;
      demConfirm.seq++;
    }
  }
  demWork.active = true;
  demWork.status = status;
  var stage = params.get("stage") || "all";
  demWork.stage = demStageKeys(status).indexOf(stage) >= 0 ? stage : "all";
  demWork.items = [];
  demWork.response = null;
  return true;
}
function demandWorkHash(status, stage){
  var keepStage = demStageKeys(status).indexOf(stage) >= 0;
  return "#/demands?status=" + encodeURIComponent(status) + (keepStage ? "&stage=" + encodeURIComponent(stage) : "");
}
/* 视图 = 同一批需求的展示形态（看板/列表/甘特），走地址栏而不是二级菜单：
   ?view= 可分享，也避免「子导航高亮」和「分段选中」两套状态各说各话 */
var DEM_MODES = ["board", "table", "gantt"];
function readDemandViewParam(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var q = raw.indexOf("?");
  var name = q >= 0 ? raw.substring(0, q) : raw;
  if(name !== "demands" || q < 0) return null;
  var view = new URLSearchParams(raw.substring(q + 1)).get("view");
  return DEM_MODES.indexOf(view) !== -1 ? view : null;
}
function demandViewHash(mode){ return "#/demands?view=" + encodeURIComponent(mode); }
/* 看板只有「全部 / 单个项目」，列表与甘特用多项目筛选。
   以 demSmart.reqs 为准对齐看板聚焦：0 个或 2 个以上都回到全部，1 个则聚焦该项目。 */
function syncBoardScopeFromReqs(){
  if(demSmart.boardReq){
    var saved = demandBoardScopeFromNative(demSmart.boardReq);
    if(saved.reqs.length && saved.reqs.slice().sort().join(",") === demSmart.reqs.slice().sort().join(",")){
      rt.demandReqId = demSmart.boardReq;
      return rt.demandReqId;
    }
    demSmart.boardReq = "";
  }
  rt.demandReqId = demSmart.reqs.length === 1 ? demSmart.reqs[0] : null;
  return rt.demandReqId;
}
function switchDemandMode(m){
  if(DEM_MODES.indexOf(m) === -1 || m === listPrefs.viewMode("demand-pool")) return;
  if(demRecycle.active){ demRecycle.active = false; demRecycle.seq++; }
  if(m === "board" && !demWork.active){
    syncBoardScopeFromReqs();
    if(rt.reqsLoaded) syncReqSel();
    if(demSmart.reqs.length > 1){
      toast("看板只能看全部或单个项目，已回到「全部项目」；列表与甘特的项目筛选仍保留", "warn");
    }
  }
  /* 先本机生效再后台保存：网络慢或保存失败时，视图切换不应卡住或回退 */
  listPrefs.setViewModeLocal("demand-pool", m);
  try{ history.replaceState(null, "", demandViewHash(m)); }
  catch(e){ /* 受限环境保留原 hash，视图仍可切换 */ }
  if(applyDemandCache(m)) loadDemands({ silent: true });
  else loadDemands();
  listPrefs.setViewMode("demand-pool", m).catch(function(ex){
    toast("视图偏好未保存，本次切换仍生效：" + (ex.message || "网络异常"), "warn");
  });
}
function openDemandWorkpage(status, stage){
  if(!COLS.some(function(c){ return c[0] === status; })) return;
  var fromWork = demWork.active;
  var reqId = fromWork ? demWork.reqId : (rt.demandReqId || demSmart.boardReq || null);
  var q = fromWork ? demWork.q : (demSmart.q || "");
  var pris = fromWork ? demWork.pris.slice() : demSmart.pris.slice();
  demWork.active = false;
  demWork.status = status;
  demWork.reqId = reqId;
  demWork.q = q;
  demWork.pris = pris;
  demWork.versionId = "all";
  demWork.closeReason = "all";
  demWork.closeStage = "all";
  demWork.focus = "all";
  demWork.group = status === "plan" || status === "done" ? "version" : (status === "closed" ? "reason" : "project");
  demWork.sort = status === "pass" ? "wsjf" : (status === "closed" ? "created" : "expect");
  demWork.sortDir = demDefaultSortDir(demWork.sort);
  demWork.active = true;
  demWork.stage = demStageKeys(status).indexOf(stage) >= 0 ? stage : "all";
  demWork.items = [];
  demWork.response = null;
  try{ history.pushState(null, "", demandWorkHash(status, demWork.stage)); }
  catch(e){ window.location.hash = demandWorkHash(status, demWork.stage); }
  loadDemands();
}
/* 待确认是独立聚合视图：沿用工作页的外壳与项目范围，但排序固定按最近更新 */
function openDemandConfirm(){
  var fromConfirm = demWork.active && demWork.status === "confirm";
  var reqId = demWork.active ? demWork.reqId : (rt.demandReqId || demSmart.boardReq || null);
  var q = demWork.active ? demWork.q : (demSmart.q || "");
  var pris = demWork.active ? demWork.pris.slice() : demSmart.pris.slice();
  demWork.active = false;
  demWork.status = "confirm";
  demWork.reqId = reqId;
  demWork.q = q;
  demWork.pris = pris;
  demWork.stage = "all";
  demWork.items = [];
  demWork.response = null;
  if(!fromConfirm){
    demConfirm.filter = "all";
    demConfirm.q = "";
    demConfirm.mine = false;
    demConfirm.selected = {};
    demConfirm.items = [];
    demConfirm.total = 0;
    demConfirm.hasMore = false;
    demConfirm.summary = null;
    demConfirm.loaded = false;
  }
  demConfirm.seq++;
  demWork.active = true;
  try{ history.pushState(null, "", "#/demands?status=confirm"); }
  catch(e){ window.location.hash = "#/demands?status=confirm"; }
  loadDemands();
}
function returnDemandBoard(){  demWork.active = false;
  demWork.seq++;
  demConfirm.seq++;
  var h = demandViewHash(listPrefs.viewMode("demand-pool"));
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  refreshDemandConfirmBadge();
  loadDemands();
}
function loadDemands(opts){
  if(demFilterTimer){ clearTimeout(demFilterTimer); demFilterTimer = null; }
  var silent = !!(opts && opts.silent);
  var seq = ++demandLoadSeq;
  var mode = listPrefs.viewMode("demand-pool");
  syncModeUI(mode);
  if(demRecycle.active) return;
  if(demWork.active){ loadDemandWorkpage(silent); return; }
  if(mode === "gantt"){ loadDemandGantt(silent); return; }
  if(mode === "table"){ loadAllDemands(silent); return; }
  if(!rt.reqList.length){
    demandBody.innerHTML = UI.emptyState({
      icon:"folder", title:"还没有项目",
      text:"先在「项目」里创建项目，需求池按项目收纳需求。"
    });
    if(demandsMeta) demandsMeta.textContent = "";
    return;
  }
  var rawReqId = rt.demandReqId || demSmart.boardReq || "";
  var boardScope = demandBoardScopeFromNative(rawReqId);
  var reqs = boardScope.reqs.join(",");
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!silent) demandBody.innerHTML = UI.skeletonRows(2);
  /* 「全部项目」没有版本清单可拉：卡片版本名由列表行自带，排期对话框按需求所属项目现查 */
  Promise.all([
    API.get("/api/demands/board", {
      reqId: boardScope.reqId, reqs: reqs, limit: DEMAND_BOARD_PAGE,
      sort: demBoardServerSort(),
      sortDir: demSmart.sort === "default" ? null : demSmart.sortDir,
      q: demSmart.q || null,
      pris: demSmart.pris.join(","),
      kinds: demSmart.kinds.join(","),
      cats: demSmart.cats.join(","),
      creators: demSmart.creators.join(","),
      deliveryStage: demBoardStage === "all" ? null : demBoardStage,
      watching: demSmart.watching ? 1 : null
    }),
    boardScope.reqId ? API.getAllPages("/api/versions", { reqId: boardScope.reqId, includeCovering: 1 }) : Promise.resolve([])
  ]).then(function(rs){
    if(seq !== demandLoadSeq || (rt.demandReqId || demSmart.boardReq || "") !== rawReqId) return;
    if(wsId && (!rt.currentWs || rt.currentWs.id !== wsId)) return;
    if(listPrefs.viewMode("demand-pool") !== "board") return;
    demandBoard = rs[0].columns || {};
    /* 计数附在列映射上，供元信息与紧凑搜索条共用；列遍历只按 COLS 取键 */
    demandBoard.counts = rs[0].counts || {};
    demandBoard.stageCounts = rs[0].stageCounts || {};
    demandBoard.doneStageCounts = rs[0].doneStageCounts || {};
    demandBoard.totalAll = rs[0].totalAll || 0;
    demandBoard.facets = rs[0].facets || null;
    demandServerFiltered = false;
    demandColExtra = {};
    demands = [];
    COLS.forEach(function(c){
      var col = demandBoard[c[0]];
      if(col) demands = demands.concat(col.items || []);
    });
    versions = rs[1];
    saveDemandCache("board");
    render();
  }).catch(function(ex){
    if(seq !== demandLoadSeq) return;
    demandBody.innerHTML = UI.emptyState({
      icon:"alert", title:"加载失败", text: ex.message || "网络异常，请稍后重试"
    });
  });
}
/* 视图缓存：签名一致才复用，筛选、项目或项目空间一变就重新拉 */
function demandCacheSig(mode){
  return JSON.stringify([
    mode,
    (rt.currentWs && rt.currentWs.id) || "",
    rt.demandReqId || "",
    demSmart.preset, demSmart.q || "", demSmart.statuses.join(","), demSmart.pris.join(","),
    demSmart.kinds.join(","), demSmart.cats.join(","), demSmart.creators.join(","), demSmart.reqs.join(","),
    demSmart.sort, demSmart.sortDir,
    demSmart.watching ? "watch" : "",
    mode === "board" ? demBoardStage : demSmart.stage
  ]);
}
function saveDemandCache(mode){
  demandViewCache[mode] = {
    sig: demandCacheSig(mode),
    board: demandBoard,
    facets: demandFacets,
    demands: demands.slice(),
    versions: versions.slice(),
    versionNames: versionNames,
    colExtra: demandColExtra,
    total: demandTotal,
    statusCounts: demStatusCounts,
    stageCounts: demandStageCounts,
    hasMore: demandHasMore,
    serverFiltered: demandServerFiltered
  };
}
function applyDemandCache(mode){
  var c = demandViewCache[mode];
  if(!c || c.sig !== demandCacheSig(mode)) return false;
  demandBoard = c.board;
  demandFacets = c.facets || null;
  demandTook = c.took == null ? demandTook : c.took;
  demands = c.demands.slice();
  versions = c.versions.slice();
  versionNames = c.versionNames;
  demandColExtra = c.colExtra;
  demandTotal = c.total;
  demStatusCounts = c.statusCounts || null;
  demandStageCounts = c.stageCounts || null;
  demandHasMore = c.hasMore;
  demandServerFiltered = c.serverFiltered;
  demandLoadSeq++;   /* 切换前还没回来的请求不再覆盖当前形态 */
  render();
  return true;
}
/* 供项目页等外部视图跳转：进入需求池并定位到指定项目（看板模式选项目、列表模式带项目筛选） */
function openDemandsForReq(reqId){
  pendingFocusReq = reqId || null;
}
function enterDemandsView(){
  var flowMark = $("demandFlowHelp");
  if(flowMark && !flowMark.firstChild) flowMark.innerHTML = caliberMarkHTML("demands.flow", false, "查看需求状态与流转说明");
  initDemSmartBar();
  restoreDemState();
  demRecycle.active = false;
  demRecycle.seq++;
  syncBoardScopeFromReqs();
  readDemandRoute();
  /* 项目页「查看需求池」携带的项目定位：恢复本地视图状态后应用，避免被快照覆盖 */
  if(pendingFocusReq){
    rt.demandReqId = pendingFocusReq;
    demSmart.reqs = [pendingFocusReq];
    saveDemState();
    pendingFocusReq = null;
  }
  /* ?view= 只覆盖本次会话，在 listPrefs.load 之后应用，免得被服务端偏好盖回去 */
  var routeMode = readDemandViewParam();
  syncDemControls();
  syncDemandsPageHead();
  refreshDemandConfirmBadge();
  /* 浏览器可能无视 autocomplete，把上次搜索词直接写回输入框；以 demSmart.q 为准清理 */
  [0, 300, 1000, 2000, 4000].forEach(function(ms){ setTimeout(reconcileDemSearchInputs, ms); });
  loadViews().then(renderDemTabs);
  /* 全局「新建」菜单 / 首屏引导的跨视图创建：#/demands?new=1 进入即开提需求弹窗 */
  if(/[?&]new=1(&|$)/.test(String(window.location.hash || ""))){
    try{ window.history.replaceState(null, "", window.location.pathname + window.location.search + "#/demands"); }catch(e){ /* noop */ }
    loadViews().then(function(){ if(activeView === "demands") openDemandDialog(null); });
  }
  /* 分类字典平时由看板加载；直接进需求池时这里补一次，否则分类列与分类筛选都拿不到候选 */
  var catSig = JSON.stringify(rt.categoriesCache || []);
  loadCategories().then(function(){
    if(activeView !== "demands" || !demands.length) return;
    if(JSON.stringify(rt.categoriesCache || []) !== catSig) render();
  });
  /* 视图偏好返回之前先铺骨架：慢网下否则会留一整块空白等 /api/list-preferences */
  if(demandBody && !demandBody.firstElementChild) demandBody.innerHTML = UI.skeletonRows(2);
  listPrefs.load("demand-pool").then(function(){
    if(routeMode) listPrefs.setViewModeLocal("demand-pool", routeMode);
    if(rt.reqsLoaded){
      syncReqSel();
      loadDemands();
    }else{
      demandBody.innerHTML = UI.skeletonRows(2);
      loadReqs().then(function(){
        syncReqSel();
        refreshDemandConfirmBadge();
        loadDemands();
      });
    }
  });
}
/* 列表模式：跨项目分页展示，筛选/排序/分组在服务端完成，前端只渲染已加载页 */
function demandPageParams(offset, limit){
  return {
    status: demSmart.preset === "all" ? null : demSmart.preset,
    statuses: demSmart.preset === "all" ? demSmart.statuses.join(",") : "",
    q: demSmart.q || null,
    pris: demSmart.pris.join(","),
    kinds: demSmart.kinds.join(","),
    cats: demSmart.cats.join(","),
    creators: demSmart.creators.join(","),
    reqs: demSmart.reqs.join(","),
    deliveryStage: demSmart.stage === "all" ? null : demSmart.stage,
    sort: demSmart.sort,
    watching: demSmart.watching ? 1 : null,
    sortDir: demSmart.sort === "default" ? null : demSmart.sortDir,
    offset: offset,
    limit: limit
  };
}
function mergeLoadedDemands(items){
  var known = {};
  demands.forEach(function(d){ known[d.id] = 1; });
  (items || []).forEach(function(d){ if(!known[d.id]) demands.push(d); });
}
function loadAllDemands(silent){
  if(!rt.reqList.length){
    demandBody.innerHTML = UI.emptyState({
      icon:"folder", title:"还没有项目",
      text:"先在「项目」里创建项目，需求池按项目收纳需求。"
    });
    if(demandsMeta) demandsMeta.textContent = "";
    return;
  }
  var seq = ++demandLoadSeq;
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!silent) demandBody.innerHTML = UI.skeletonRows(2);
  API.get("/api/demands/page", demandPageParams(0, DEMAND_TABLE_PAGE)).then(function(page){
    if(seq !== demandLoadSeq) return;
    if(wsId && (!rt.currentWs || rt.currentWs.id !== wsId)) return;
    demandServerFiltered = true;
    demandBoard = null;
    demands = (page.items || []).slice();
    demandTotal = page.total || 0;
    demStatusCounts = page.counts || null;
    demandStageCounts = page.stageCounts || null;
    demandFacets = page.facets || null;
    demandTook = page.took == null ? demandTook : page.took;
    demandHasMore = !!page.hasMore;
    versions = [];
    if(listPrefs.viewMode("demand-pool") !== "table") return;
    saveDemandCache("table");
    render();
  }).catch(function(ex){
    if(seq !== demandLoadSeq) return;
    demandBody.innerHTML = UI.emptyState({
      icon:"alert", title:"加载失败", text: ex.message || "网络异常，请稍后重试"
    });
  });
}
/* 行内编辑与行内动作（评审、排期、关闭等）成功后的刷新：不闪骨架、不回到顶部，
   并还原滚动位置。服务端单页上限 100，加载超过一页时要继续取，否则改一个字段就把列表塌回第一页。 */
function notifyMineHome(){
  try{ window.dispatchEvent(new CustomEvent("ds:refresh-mine")); }catch(e){ /* noop */ }
}
function refreshDemandsInline(){
  /* 需求状态变更也影响「我的工作」首页（待我评审 / 我发起的 / 我关注的），显式通知它重取 */
  notifyMineHome();
  if(demWork.active || listPrefs.viewMode("demand-pool") !== "table"){ loadDemands({ silent:true }); return; }
  var depth = Math.max(DEMAND_TABLE_PAGE, demands.length);
  var view = demandBody.closest(".view");
  var wrap = demandBody.querySelector(".tbl-wrap");
  var top = view ? view.scrollTop : 0;
  var left = wrap ? wrap.scrollLeft : 0;
  var seq = ++demandLoadSeq;
  var wsId = rt.currentWs && rt.currentWs.id;
  var acc = [];
  function step(){
    return API.get("/api/demands/page", demandPageParams(acc.length, DEMAND_TABLE_PAGE)).then(function(page){
      if(seq !== demandLoadSeq) return;
      if(wsId && (!rt.currentWs || rt.currentWs.id !== wsId)) return;
      acc = acc.concat(page.items || []);
      demandTotal = page.total || 0;
      demStatusCounts = page.counts || demStatusCounts;
      demandStageCounts = page.stageCounts || demandStageCounts;
      demandFacets = page.facets || demandFacets;
      demandTook = page.took == null ? demandTook : page.took;
      demandHasMore = !!page.hasMore;
      if(demandHasMore && acc.length < depth) return step();
      if(listPrefs.viewMode("demand-pool") !== "table") return;
      demandServerFiltered = true;
      demandBoard = null;
      demands = acc;
      versions = [];
      saveDemandCache("table");
      render();
      var v = demandBody.closest(".view");
      if(v) v.scrollTop = top;
      var w = demandBody.querySelector(".tbl-wrap");
      if(w) w.scrollLeft = left;
    });
  }
  step().catch(function(){ loadDemands({ silent:true }); });
}
/* 列表「加载更多」：按当前筛选条件追加下一页 */
function loadMoreDemandTable(){
  if(!demandHasMore) return Promise.resolve(false);
  var seq = demandLoadSeq;
  var btn = demandBody.querySelector("[data-dem-more]");
  if(btn){ btn.disabled = true; btn.textContent = "加载中…"; }
  return API.get("/api/demands/page", demandPageParams(demands.length, DEMAND_TABLE_PAGE)).then(function(page){
    if(seq !== demandLoadSeq) return false;
    mergeLoadedDemands(page.items);
    demandTotal = page.total || demandTotal;
    demStatusCounts = page.counts || demStatusCounts;
    demandStageCounts = page.stageCounts || demandStageCounts;
    demandFacets = page.facets || demandFacets;
    demandTook = page.took == null ? demandTook : page.took;
    demandHasMore = !!page.hasMore;
    render();
    return true;
  }).catch(function(ex){
    toast("加载更多失败：" + (ex.message || "网络异常"), "bad");
    return false;
  });
}
/* 看板单列「加载更多」 */
function loadMoreDemandColumn(status){
  var col = demandBoard && demandBoard[status];
  if(!col || !col.hasMore) return Promise.resolve(false);
  var extra = demandColExtra[status] = demandColExtra[status] || [];
  var seq = demandLoadSeq;
  var rawReqId = rt.demandReqId || demSmart.boardReq || "";
  var scope = demandBoardScopeFromNative(rawReqId);
  return API.get("/api/demands/page", {
    reqId: scope.reqId, status: status, offset: col.items.length + extra.length,
    reqs: scope.reqs.join(","),
    limit: DEMAND_BOARD_PAGE,
    sort: demBoardServerSort(),
    sortDir: demSmart.sort === "default" ? null : demSmart.sortDir,
    q: demSmart.q || null,
    pris: demSmart.pris.join(","),
    kinds: demSmart.kinds.join(","),
    cats: demSmart.cats.join(","),
    creators: demSmart.creators.join(","),
    deliveryStage: demStageKeys(status).indexOf(demBoardStage) >= 0 ? demBoardStage : null
  }).then(function(page){
    if(seq !== demandLoadSeq || (rt.demandReqId || demSmart.boardReq || "") !== rawReqId) return false;
    var known = {};
    col.items.concat(extra).forEach(function(d){ known[d.id] = 1; });
    (page.items || []).forEach(function(d){
      if(!known[d.id]){ extra.push(d); demands.push(d); }
    });
    col.hasMore = (col.items.length + extra.length) < page.total;
    render();
    return true;
  }).catch(function(ex){
    toast("加载更多失败：" + (ex.message || "网络异常"), "bad");
    return false;
  });
}
function reloadDemands(){
  /* 需求排期会改变版本的「待规划需求」统计，这里只重拉需求与版本名；
     写完数据后三种形态的缓存都可能过期，一并作废 */
  demandViewCache = { board: null, table: null, gantt: null };
  loadDemands();
}

/* ---------- 甘特：加载（跨项目，筛选/排序在服务端） ---------- */

function mergeGanttItems(items){
  var known = {};
  demands.forEach(function(d){ known[d.id] = 1; });
  (items || []).forEach(function(it){
    if(!it || !it.demand || known[it.demand.id]) return;
    it.demand.__timeline = it.timeline || null;
    demands.push(it.demand);
    known[it.demand.id] = 1;
  });
}
function loadDemandGantt(silent){
  if(!rt.reqList.length){
    demandBody.innerHTML = UI.emptyState({
      icon:"folder", title:"还没有项目",
      text:"先在「项目」里创建项目，需求池按项目收纳需求。"
    });
    if(demandsMeta) demandsMeta.textContent = "";
    return;
  }
  var seq = ++demandLoadSeq;
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!silent) demandBody.innerHTML = UI.skeletonRows(3);
  API.get("/api/demands/gantt", demandPageParams(0, DEMAND_GANTT_PAGE)).then(function(page){
    if(seq !== demandLoadSeq) return;
    if(wsId && (!rt.currentWs || rt.currentWs.id !== wsId)) return;
    demandServerFiltered = true;
    demandBoard = null;
    demands = [];
    mergeGanttItems(page.items);
    demandTotal = page.total || 0;
    demStatusCounts = page.counts || null;
    demandStageCounts = page.stageCounts || null;
    demandFacets = page.facets || null;
    demandTook = page.took == null ? demandTook : page.took;
    demandHasMore = !!page.hasMore;
    if(listPrefs.viewMode("demand-pool") !== "gantt") return;
    saveDemandCache("gantt");
    render();
  }).catch(function(ex){
    if(seq !== demandLoadSeq) return;
    demandBody.innerHTML = UI.emptyState({
      icon:"alert", title:"加载失败", text: ex.message || "网络异常，请稍后重试"
    });
  });
}
function loadMoreDemandGantt(){
  if(!demandHasMore) return Promise.resolve(false);
  var seq = demandLoadSeq;
  var btn = demandBody.querySelector('[data-dem-more="gantt"]');
  if(btn){ btn.disabled = true; btn.textContent = "加载中…"; }
  return API.get("/api/demands/gantt", demandPageParams(demands.length, DEMAND_GANTT_PAGE)).then(function(page){
    if(seq !== demandLoadSeq) return false;
    mergeGanttItems(page.items);
    demandTotal = page.total || demandTotal;
    demStatusCounts = page.counts || demStatusCounts;
    demandStageCounts = page.stageCounts || demandStageCounts;
    demandFacets = page.facets || demandFacets;
    demandTook = page.took == null ? demandTook : page.took;
    demandHasMore = !!page.hasMore;
    render();
    return true;
  }).catch(function(ex){
    toast("加载更多失败：" + (ex.message || "网络异常"), "bad");
    render();
    return false;
  });
}

/* ---------- 看板渲染 ---------- */

function syncModeUI(mode){
  var rec = !!demRecycle.active;
  document.querySelectorAll("[data-dem-mode]").forEach(function(b){
    var on = b.dataset.demMode === mode;
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  var seg = $("demandModeSeg");
  if(seg) seg.hidden = rec;
  if(demandReq) demandReq.hidden = rec || demWork.active || mode !== "board";
  var bc = $("btnDemandColumns");
  if(bc) bc.hidden = rec || demWork.active || mode !== "table";
  var dc = $("btnDemandConfirm");
  if(dc){
    var confirmOn = demWork.active && demWork.status === "confirm";
    dc.hidden = rec || (demWork.active && !confirmOn);
    dc.classList.toggle("on", confirmOn);
    dc.setAttribute("aria-pressed", confirmOn ? "true" : "false");
  }
  var rc = $("btnDemandRecycle");
  if(rc) rc.hidden = rec || demWork.active;
  /* 工作页自带筛选与分组，不叠加看板/列表工具条 */
  if(demSmartBar) demSmartBar.hidden = rec || demWork.active || mode === "board";
  if(demBoardBar) demBoardBar.hidden = rec || demWork.active || mode !== "board";
  if(demandGanttBar) demandGanttBar.hidden = rec || demWork.active || mode !== "gantt";
  if(demandGanttHelp) demandGanttHelp.hidden = rec || demWork.active || mode !== "gantt";
  if(demandsPage){
    demandsPage.classList.toggle("dem-work-active", demWork.active);
    demandsPage.classList.toggle("dem-recycle-active", rec);
    demandsPage.classList.toggle("dem-gantt", !rec && !demWork.active && mode === "gantt");
    var vw = demandsPage.closest(".view");
    if(vw) vw.classList.toggle("is-dem-gantt", !rec && !demWork.active && mode === "gantt");
  }
  if(demandBody) demandBody.classList.toggle("demg-body", !rec && !demWork.active && mode === "gantt");
  /* 只读项目不显示「提需求」；列表/甘特为全空间，只要有一个可写项目即可；
     看板「全部项目」同全空间口径，聚焦到只读项目时维持隐藏 */
  var bn = $("btnDemandNew");
  if(bn) bn.style.display = (!rec && !demWork.active && writableReqs().length
    && (mode !== "board" || (!rt.demandReqId || canEditReq(rt.demandReqId)))) ? "" : "none";
  syncDemGanttControls();
  syncDemBoard();
  renderDemActiveBar();
}
function deliveryStageTag(stage, source){
  if(!stage) return "";
  var manual = source === "manual";
  var tip = manual ? "人工判定；真实发布证据优先"
    : source === "release" ? "由真实生产发布记录派生"
    : "由工作项、用例与发布记录自动派生";
  return '<span class="tag dem-stage-tag st-' + esc(stage) + (manual ? " manual" : "") + '" title="'
    + esc(tip) + '">' + esc(deliveryStageName(stage)) + (manual ? " · 人工" : "") + '</span>';
}
/* 列内阶段胶囊：已排期只放待开工/推进中，已完成只放待发布/已交付；点击进入对应工作页 */
function demandBoardDistHTML(status){
  var counts = demStageCounts(status);
  var keys = demStageKeys(status);
  var total = keys.reduce(function(n, k){ return n + (Number(counts[k]) || 0); }, 0);
  if(!total) return "";
  var target = status === "done" ? "完成工作台" : "交付工作台";
  return '<div class="demb-dist-row"><span class="demb-dist-label">交付阶段</span>'
    + '<div class="demb-dist" role="group" aria-label="' + esc(status === "done" ? "已完成交付阶段" : "已排期交付阶段") + '">' + keys.map(function(k){
    var n = Number(counts[k]) || 0;
    if(!n) return "";
    return '<button type="button" class="demb-dist-seg st-' + k + (demBoardStage !== "all" && demBoardStage !== k ? " dim" : "")
      + '" style="flex:' + n + ' 1 0" data-dem-open="' + status + '" data-dem-stage="' + k + '" title="' + esc(deliveryStageName(k)) + ' ' + n + ' 条，点击进入' + target + '" aria-label="' + esc(deliveryStageName(k)) + ' ' + n + ' 条"></button>';
  }).join("") + '</div></div>';
}
function demBoardStageOptionsHTML(){
  return '<option value="all"' + (demBoardStage === "all" ? " selected" : "") + '>全部阶段</option>'
    + [["plan", "已排期"], ["done", "已完成"]].map(function(g){
      return '<optgroup label="' + g[1] + '">' + demStageKeys(g[0]).map(function(k){
        return '<option value="' + k + '"' + (demBoardStage === k ? " selected" : "") + '>'
          + esc(deliveryStageName(k)) + ' ' + (Number(demStageCounts(g[0])[k]) || 0) + '</option>';
      }).join("") + '</optgroup>';
    }).join("");
}
function demBoardStageFilterHTML(){
  return '<select class="mini-select demb-stage-filter' + (demBoardStage !== "all" ? " active" : "") + '" data-demb-stage aria-label="按交付阶段筛选已排期或已完成列">'
    + demBoardStageOptionsHTML() + '</select>';
}
function render(){
  var mode = listPrefs.viewMode("demand-pool");
  syncModeUI(mode);
  syncDemBatchBar();
  syncOpenDemFilterFoot();
  syncDemandsPageHead();
  if(demRecycle.active){ renderDemRecycle(); return; }
  if(demWork.active){ renderDemandWorkpage(); return; }
  if(mode === "gantt"){ renderDemandGantt(); return; }
  if(mode === "table"){ renderDemandTable(); return; }
  if(demandsMeta){
    /* 条数只放页头胶囊；这里不再重复「共 N 条」 */
    demandsMeta.textContent = "";
  }
  if(!demands.length && !versions.length && !demandBoard){
    demandBody.innerHTML = UI.emptyState({
      icon:"inbox", title:"需求池还是空的",
      text:"点右上角「新建需求」录入第一条；评审通过后排期到版本。"
    });
    return;
  }
  demandBody.innerHTML = '<div class="bkl">' + COLS.map(function(c){
    var status = c[0], col = (demandBoard && demandBoard[status]) || {items:[], matched:0, hasMore:false};
    var extra = demandColExtra[status] || [];
    var items = (col.items || []).concat(extra);
    /* 阶段筛选只落在阶段所属的列：待开工/推进中筛已排期，待发布/已交付筛已完成 */
    var filtered = demStageKeys(status).indexOf(demBoardStage) >= 0;
    var more = col.hasMore
      ? '<button class="bkl-more" type="button" data-dem-more="' + esc(status) + '">加载更多（还有 '
        + Math.max((col.matched || 0) - items.length, 0) + ' 条）</button>'
      : "";
    return '<div class="bkl-col" data-col="' + status + '"><div class="bkl-head">'
      + '<button class="bkl-title bkl-title-link" type="button" data-dem-open="' + status + '" style="--c:' + c[2] + '" title="' + esc(STATUS_HINTS[status] || "") + '">'
      + '<i class="bkl-dot" style="background:' + c[2] + '" aria-hidden="true"></i><span>' + c[1] + '</span><span class="bkl-open" aria-hidden="true">↗</span></button>'
      + (status === "plan" || status === "done" ? caliberMarkHTML("demands.stage", false, "查看交付阶段如何变化") : "")
      + '<span class="bkl-count">' + (filtered ? (col.matched || 0) + " / " + ((demandBoard.counts || {})[status] || 0) : (col.matched || 0)) + '</span></div>'
      + (status === "plan" || status === "done" ? demandBoardDistHTML(status) : "")
      + (demBoardCardsHTML(items) || '<div class="foot-note demb-col-empty">'
        + (filtered ? '该阶段暂无需求<br><button type="button" class="link-btn" data-demb-stage-clear>显示全部阶段</button>' : (demBoardHasCond() ? "没有匹配需求" : "暂无需求")) + '</div>')
      + more
      + '</div>';
  }).join("") + '</div>';
}
/* 列内始终按所选维度归堆（BOARD-5）；默认按类型，项目归属由卡片标签承担，
   选「不分组」时直接平铺。 */
function demBoardCardsHTML(items){
  if(!items.length) return "";
  /* 默认/手动排序直接用服务端的 rank 顺序；其余排序在列内即时排，不改写手动顺序 */
  if(demSmart.sort !== "default" && demSmart.sort !== "rank") items = demSorted(items);
  if(demSmart.group !== "none") return demDimLanesHTML(items);
  return items.map(cardHTML).join("");
}
function demDimLanesHTML(items){
  var dim = demSmart.group, subDim = demSubDim();
  var groups = [], byKey = {};
  items.forEach(function(d){
    var info = demGroupInfoBy(d, dim), g = byKey[info.key];
    if(!g){ g = {key:info.key, label:info.label, rows:[], subs:[], subByKey:{}}; byKey[info.key] = g; groups.push(g); }
    g.rows.push(d);
    if(subDim !== "none"){
      var si = demGroupInfoBy(d, subDim), s = g.subByKey[si.key];
      if(!s){ s = {key:si.key, label:si.label, rows:[]}; g.subByKey[si.key] = s; g.subs.push(s); }
      s.rows.push(d);
    }
  });
  groups.sort(demGroupCompare(dim));
  groups.forEach(function(g){ g.subs.sort(demGroupCompare(subDim)); });
  return groups.map(function(g){
    var body = subDim === "none"
      ? g.rows.map(function(d){ return cardHTML(d); }).join("")
      : g.subs.map(function(s){
          return '<div class="bkl-lane is-dim is-sub"><div class="bkl-lane-head"><span class="bkl-lane-name">' + esc(s.label) + '</span>'
            + '<span class="bkl-lane-count">' + s.rows.length + ' 条</span></div>'
            + s.rows.map(function(d){ return cardHTML(d); }).join("") + '</div>';
        }).join("");
    return '<div class="bkl-lane is-dim"><div class="bkl-lane-head"><span class="bkl-lane-name">' + esc(g.label) + '</span>'
      + '<span class="bkl-lane-count">' + g.rows.length + ' 条</span></div>' + body + '</div>';
  }).join("");
}
/* 冻结是正交标记：不改主状态与列位置；暂缓是关闭的一种原因 */
function canHoldDemand(d){
  return !!d && canScheduleDemand(d) && !isClosedDemand(d) && d.status !== "done";
}
function canDeferDemand(d){
  return !!d && canScheduleDemand(d) && !d.held
    && (d.status === "review" || d.status === "pass" || d.status === "plan");
}
function demHoldDay(d){ return d && d.holdUntil ? String(d.holdUntil).substring(5, 10) : ""; }
function demandFrozenStrip(d){
  if(!d || !d.held) return "";
  return esc(d.holdReason || "已冻结")
    + (d.holdUntil ? " · 预计 " + esc(demHoldDay(d)) + " 解冻" : " · 长期冻结");
}
function demandFrozenBannerHTML(d){
  if(!d || !d.held) return "";
  var until = d.holdUntil ? "预计 " + d.holdUntil + " 恢复" : "未设置预计恢复日期";
  return '<div class="dem-freeze-banner" role="status">'
    + '<div class="dem-freeze-main">' + icon("clock", 16)
    + '<div class="dem-freeze-text"><b>已冻结 · 暂停编辑、排期与自动完成</b>'
    + '<span>关联任务全部完成也不会自动进入已完成，需先解除冻结。</span>'
    + '<div class="dem-freeze-meta">' + esc(d.holdReason || "未填写原因")
    + ' · ' + esc(d.heldBy || "—") + ' · ' + esc(d.heldAt ? fmtTs(d.heldAt) : "") + ' · ' + esc(until) + '</div></div></div>'
    + '<div class="dem-freeze-acts">'
    + (canScheduleDemand(d) ? '<button class="btn sm soft" type="button" data-dem-unhold="' + esc(d.id) + '">解除冻结</button>' : "")
    + (canScheduleDemand(d) && d.status !== "done" ? '<button class="btn sm ghost danger-text" type="button" data-dem-force-close="' + esc(d.id) + '">强制终止</button>' : "")
    + '</div></div>';
}
/* 行内只保留当前状态的主操作，其余动作收进“更多”，删除仍走危险色与确认 */
function demandMenuItems(d, opts){
  if(!d) return [];
  var out = [];
  /* 详情页桌面不显示底栏，认领放在「更多」里；列表行已有直连按钮，不再重复 */
  if(opts && opts.detail && canClaimDemandReview(d)){
    out.push({ act: "claim", label: "认领评审" });
  }
  if(canWriteDemand(d) && d.status === "review" && canReviewDemand(d)){
    out.push({ act: "rej", label: "评审不通过" });
  }
  /* 已进入流转也能编辑，服务端只放开说明类字段（标题、类型、优先级与日期另有口径）；
     冻结期间编辑与流转都暂停，只保留解冻入口 */
  if(canWriteDemand(d) && !isClosedDemand(d) && !d.held){
    out.push({ act: "edit", label: "编辑" });
  }
  if(d.held){
    if(canScheduleDemand(d)) out.push({ act: "unhold", label: "解除冻结" });
  }else if(canHoldDemand(d)){
    out.push({ act: "hold", label: "冻结需求…" });
  }
  if(canDeferDemand(d)) out.push({ act: "defer", label: "暂缓待复核…" });
  /* 需求池清单/看板行（opts.list）的 AI 入口：详情页有专用按钮，这里只给行菜单；
     按注册表置灰给原因，点击仍走详情页同一套流程（先开详情再自动发起） */
  if(opts && opts.list && canWriteDemand(d) && !d.held){
    if(!isClosedDemand(d) && d.status !== "done"){
      var splitCap = aiCapability("demand.split");
      out.push({ act: "ai-split", label: "AI 拆工作项", cap: "demand.split",
        off: !!splitCap && splitCap.available === false,
        reason: (splitCap && splitCap.unavailableReason) || "" });
    }
    var prdCap = aiCapability("demand.prd");
    out.push({ act: "ai-prd", label: "生成需求文档", cap: "demand.prd",
      off: !!prdCap && prdCap.available === false,
      reason: (prdCap && prdCap.unavailableReason) || "" });
  }
  if(canReviewDemand(d) && !d.held){
    if(d.status === "pass") out.push({ act: "unpass", label: "撤回评审" });
  }
  if(demandCanDelete(d)){
    out.push({ act: "del", label: "移入回收站…", danger: true });
  }
  if(canScheduleDemand(d) && !d.held){
    if(d.status === "plan"){
      out.push({ act: "replan", label: "调整排期" });
      out.push({ act: "unplan", label: "撤销排期" });
    }
    /* 已完成由完成判定自动进入，不能直接关闭；确需终止交付由项目负责人另行处理 */
    if(!isClosedDemand(d) && d.status !== "done") out.push({ act: "cancel", label: "关闭需求", danger: true });
  }
  return out;
}
function demandActs(d, opts){
  /* 列表行里主按钮只保留页头「提需求」一个；行内动作降为主色浅底，避免整屏都是主色 */
  var cls = (opts && opts.subtle) ? "btn sm soft" : "btn sm primary";
  var acts = "";
  /* 冻结期间流转与评审全部暂停，行内只留解冻；其余动作在「更多」里 */
  if(d.held){
    if(canScheduleDemand(d)) acts += '<button class="btn sm soft" type="button" data-dem-unhold="' + esc(d.id) + '">解除冻结</button>';
    acts += '<button class="btn sm ghost" type="button" data-dem-menu-btn="' + esc(d.id) +
      '" aria-haspopup="true" aria-expanded="false" title="更多操作">更多</button>';
    return acts;
  }
  if(canClaimDemandReview(d)){
    acts += '<button class="btn sm soft" type="button" data-dem-claim="' + esc(d.id) + '" title="认领后由你评审，不会自动通过">认领评审</button>';
  }
  if(canReviewDemand(d)){
    if(d.status === "review"){
      acts += '<button class="' + cls + '" type="button" data-dem-pass="' + esc(d.id) + '">通过</button>';
    }
    if(isClosedDemand(d) && (d.closeReason === "rej" || d.status === "rej")){
      acts += '<button class="btn sm" type="button" data-dem-reopen="' + esc(d.id) + '">重新打开</button>';
    }
  }
  if(canScheduleDemand(d)){
    if(d.status === "pass") acts += '<button class="' + cls + '" type="button" data-dem-plan="' + esc(d.id) + '">排期进入版本</button>';
    if(isClosedDemand(d) && d.closeReason !== "rej" && d.status !== "rej") acts += '<button class="btn sm" type="button" data-dem-restore="' + esc(d.id) + '">恢复至' + esc(restoreTargetName(d)) + '</button>';
  }
  if(demandMenuItems(d, { list:true }).length){
    acts += '<button class="btn sm ghost" type="button" data-dem-menu-btn="' + esc(d.id) +
      '" aria-haspopup="true" aria-expanded="false" title="更多操作">更多</button>';
  }
  return acts;
}
function openDemandRowMenu(anchor, d){
  if(!anchor || !d) return;
  var items = demandMenuItems(d, { list:true });
  if(!items.length) return;
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "140px";
  menu.innerHTML = items.map(function(it){
    var off = !!it.off;
    return '<button class="menu-item' + (it.danger ? " danger" : "") + (off ? " is-off" : "") + '" type="button" data-dem-menu="' + it.act + '"'
      + (it.cap ? ' data-ai-cap="' + esc(it.cap) + '"' : "")
      + (off ? ' data-ai-off="' + esc(it.reason || "当前不可用") + '" aria-disabled="true"' : "")
      + '>' + esc(it.label) + '</button>';
  }).join("");
  UI.openPop(menu, anchor, { onClose: function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-dem-menu]");
    if(!b) return;
    UI.closeAllPops();
    if(b.dataset.demMenu === "rej") rejectDemand(d.id);
    else if(b.dataset.demMenu === "unpass") unpassDemand(d.id);
    else if(b.dataset.demMenu === "unplan") unplanDemand(d.id);
    else if(b.dataset.demMenu === "replan") openPlanDialog(d.id, true);
    else if(b.dataset.demMenu === "cancel") cancelDemand(d.id);
    else if(b.dataset.demMenu === "edit") openDemandDialog(d);
    else if(b.dataset.demMenu === "del") deleteDemand(d.id);
    else if(b.dataset.demMenu === "hold") holdDemand(d.id);
    else if(b.dataset.demMenu === "unhold") unholdDemand(d.id);
    else if(b.dataset.demMenu === "defer") deferDemand(d.id);
    else if(b.dataset.demMenu === "ai-split") openDemandSplitById(d.id);
    else if(b.dataset.demMenu === "ai-prd") aiPrdById(d.id);
  });
  var first = menu.querySelector(".menu-item");
  if(first){ try{ first.focus(); }catch(e){ /* noop */ } }
}
function dragHint(status, canSchedule){
  if(status === "review") return "可拖到「已通过」，或拖到「已关闭」记录评审不通过";
  if(status === "pass") return canSchedule
    ? "可拖到「已排期」选择目标版本，或拖回「待评审」撤回"
    : "可拖回「待评审」撤回；排期由空间主、管理员或可写项目负责人操作";
  if(status === "plan") return "可拖回「已通过」撤销排期";
  if(status === "done") return "已完成由完成判定自动进出，只可修正文、归档信息与优先级；版本与计划日期不再调整";
  return "关闭归档请使用卡片上的恢复动作";
}
/* 状态语义跟着卡片走：底部总注离卡片太远，窄屏与长列里都看不到 */
function demandStateNote(d){
  if(!d || !isClosedDemand(d)) return "";
  var reason = d.closeReason || (d.status === "rej" ? "rej" : "cancel");
  /* 暂缓=关闭的一种原因，但保留复核日期：不自动恢复，到期在需求池提示复核 */
  if(reason === "defer"){
    var due = d.decisionDueDate ? String(d.decisionDueDate).substring(0, 10) : "";
    return "暂缓待复核" + (due ? " · " + due + " 复核" : "") + " · 到期后在需求池提示，需手动恢复";
  }
  var note = closeReasonName(reason) + " · 关闭前 " + closeStageName(d.closeStage || (d.status === "rej" ? "review" : "pass"));
  return note + (reason === "rej" ? " · 可重新打开" : " · 恢复至" + restoreTargetName(d));
}
function demandEvidenceHTML(d){
  if(!d || (d.status !== "plan" && d.status !== "done" && !(d.status === "pass" && d.deliveryStage))) return "";
  var total = Number(d.taskCount) || 0, done = Number(d.taskDone) || 0;
  var cases = Number(d.caseCount) || 0, passed = Number(d.casePassed) || 0;
  var html = "";
  if(total){
    var pct = Math.max(0, Math.min(100, Math.round(done / total * 100)));
    html += '<div class="dem-evidence-row"><span>工作项 ' + done + '/' + total + '</span><span class="dem-progress' + (done === total ? " ok" : "") + '"><i style="width:' + pct + '%"></i></span></div>';
  }else if(d.status === "done" || d.deliveryStage === "delivered"){
    html += '<div class="dem-evidence-meta">无关联工作项 · 交付以发布或人工判定为准</div>';
  }else{
    html += '<div class="bkl-tags"><span class="tag tag-warning">未拆工作项</span><span class="tag ghost">待补充交付证据</span></div>';
  }
  if(cases) html += '<div class="dem-evidence-meta">用例 ' + passed + '/' + cases + ' 通过</div>';
  if(d.deliveredAt){
    var deliveredLabel = d.deliveryStageSource === "manual" ? "人工交付 " : "生产发布 ";
    html += '<div class="dem-evidence-meta">' + deliveredLabel + esc(String(d.deliveredAt).substring(0, 10)) + '</div>';
  }
  if(d.deliveryStageSource === "manual" && d.manualDeliveryStage !== "delivered"){
    html += '<div class="dem-evidence-meta">人工判定 ' + esc(deliveryStageName(d.manualDeliveryStage))
      + (d.manualDeliveryEffectiveOn ? " · " + esc(String(d.manualDeliveryEffectiveOn).substring(0, 10)) : "")
      + (d.manualDeliveryReason ? " · " + esc(d.manualDeliveryReason) : "") + '</div>';
  }
  if(d.deliveryEvidenceMissing) html += '<div class="dem-evidence-missing">已发布版本缺少有效发布记录，请人工补录</div>';
  return html;
}
/* 全文搜索：命中字段标签 + 关键词高亮（只处理展示，排序与过滤在服务端） */
var DEM_MATCH_LABELS = { title:"标题", description:"描述", source:"来源", no:"编号" };
function demSearchTerms(q){
  return String(q == null ? "" : q).trim().split(/\s+/).filter(Boolean);
}
function demMarkHTML(text, q){
  var s = text == null ? "" : String(text);
  var terms = demSearchTerms(q);
  if(!terms.length) return esc(s);
  var re = new RegExp("(" + terms.map(function(t){
    return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("|") + ")", "gi");
  return s.split(re).map(function(part, i){
    return i % 2 ? "<mark>" + esc(part) + "</mark>" : esc(part);
  }).join("");
}
function demMatchTag(d){
  if(!d || !d.matchFields) return "";
  var labels = String(d.matchFields).split(",").filter(Boolean).map(function(k){
    return DEM_MATCH_LABELS[k] || k;
  });
  return labels.length ? '<span class="tag ghost dem-match-tag" title="全文索引命中字段">匹配：' + esc(labels.join("、")) + '</span>' : "";
}
function cardHTML(d, opts){
  var acts = opts && opts.readOnly ? "" : demandActs(d, { subtle: true });
  /* 手机列表没有拖拽落点，卡片不挂 draggable，避免长按误触发拖动；
     已完成只由完成判定进出；冻结期间拖拽也暂停，不参与拖动 */
  var drag = (canReviewDemand(d) && !isClosedDemand(d) && d.status !== "done" && !d.held && (d.status !== "plan" || canScheduleDemand(d)) && !(opts && opts.noDrag))
    ? ' draggable="true" data-card-id="' + esc(d.id) + '" data-card-status="' + esc(d.status) + '" title="' + esc(dragHint(d.status, canScheduleDemand(d))) + '"'
    : "";
  var reason = d.closeReason || (d.status === "rej" ? "rej" : (isClosedDemand(d) ? "cancel" : ""));
  var descText = demandDescText(d.description);
  /* 只读项目不出现勾选框：批量写操作对没有写权限的人没有意义（P1-2） */
  var pick = (opts && opts.batch && canWriteDemand(d))
    ? '<label class="dem-card-pick" title="选择该需求"><input type="checkbox" data-dem-check="' + esc(d.id) + '" aria-label="选择「' + esc(d.title) + '」"></label>'
    : "";
  return '<div class="bkl-card' + (demSelected[d.id] ? " is-picked" : "") + (d.held ? " is-frozen" : "") + (d.closeReason === "defer" || (isClosedDemand(d) && reason === "defer") ? " is-deferred" : "") + '" data-dem-card="' + esc(d.id) + '" tabindex="0" aria-label="需求：' + esc(d.title) + '，回车查看详情"' + drag + '>'
    + '<div class="bkl-tags">'
    + pick
    + (d.held ? '<span class="tag dem-frozen-tag">' + icon("lock", 12) + '已冻结</span>' : "")
    + catTag(d.categoryId)
    + priTagHTML(d.priority || "P2")
    + (d.status === "plan" || d.status === "done" || (d.status === "pass" && d.deliveryStage) ? deliveryStageTag(d.deliveryStage, d.deliveryStageSource) : '')
    + (isClosedDemand(d) ? '<span class="tag ghost">' + esc(closeReasonName(reason)) + '</span>' : '') + demStarHTML(d) + '</div>'
    + '<button class="link-title" type="button" data-dem-detail="' + esc(d.id) + '" title="查看需求详情">' + demMarkHTML(d.title, demSmart.q) + '</button>'
    + (descText ? '<p class="bkl-desc">' + demMarkHTML(descText, demSmart.q) + '</p>' : '')
    + '<div class="bkl-tags">'
    /* 全部项目口径下按类型归堆，卡片自己补项目，避免丢掉归属（原先是项目泳道头承担） */
    + (!rt.demandReqId && d.reqId ? '<span class="tag ghost">' + esc(reqNameById(d.reqId) || "未归类") + '</span>' : '')
    + (demandVersionName(d) ? (d.versionId ? assocLinkHTML("version", d.versionId, demandVersionName(d), { req:d.reqId, cls:"tag ghost" }) : '<span class="tag ghost">' + esc(demandVersionName(d)) + '</span>') : '')
    + (d.expectDate ? '<span class="tag tag-info">期望 ' + esc(String(d.expectDate).substring(5, 10)) + '</span>' : '')
    + (plannedText(d) ? '<span class="tag ghost">计划 ' + esc(plannedText(d)) + '</span>' : '')
    + (wsjfText(d) ? '<span class="tag tag-plum">' + esc(wsjfText(d)) + '</span>' : '')
    + demMatchTag(d)
    + '</div>'
    + (d.held ? '<div class="dem-frozen-strip">' + icon("lock", 12) + '<span>' + esc(demandFrozenStrip(d)) + '</span></div>' : '')
    + (d.source ? '<div class="bkl-src">来源：' + esc(d.source) + '</div>' : '')
    + (d.proposedDate ? '<div class="bkl-src">业务提出：' + esc(String(d.proposedDate).substring(0, 10)) + '</div>' : '')
    + (demCreatorName(d) ? '<div class="bkl-src dem-creator">提交人：' + esc(demCreatorName(d)) + '</div>' : '')
    + demandEvidenceHTML(d)
    + (demandStateNote(d) ? '<div class="bkl-state">' + esc(demandStateNote(d)) + '</div>' : '')
    + (isClosedDemand(d) && d.reviewNote ? '<div class="bkl-why' + (reason !== "rej" ? " is-canceled" : "") + '">' + esc(d.reviewNote) + '</div>' : '')
    + (acts ? '<div class="bkl-acts">' + acts + '</div>' : '')
    + '</div>';
}

/* ---------- 主状态工作页：全局页签 + 筛选指标 + 分页泳道卡片 ---------- */

function demWorkParams(offset, limit){
  var scope = demandBoardScopeFromNative(demWork.reqId || "");
  return {
    status:demWork.status,
    reqId:scope.reqId || null,
    reqs:scope.reqs.join(","),
    q:demWork.q || null,
    pris:demWork.pris.join(","),
    deliveryStage:demStageKeys(demWork.status).indexOf(demWork.stage) >= 0 ? demWork.stage : null,
    versionId:demStageKeys(demWork.status).length && demWork.versionId !== "all" ? demWork.versionId : null,
    closeReason:demWork.status === "closed" && demWork.closeReason !== "all" ? demWork.closeReason : null,
    closeStage:demWork.status === "closed" && demWork.closeStage !== "all" ? demWork.closeStage : null,
    focus:demWork.focus !== "all" ? demWork.focus : null,
    watching: demSmart.watching ? 1 : null,
    sort:demWork.sort,
    sortDir: demWork.sortDir,
    offset:offset,
    limit:Math.min(100, limit)
  };
}
function loadDemandWorkpage(silent){
  if(demWork.status === "confirm"){ loadDemandConfirm(silent); return; }
  var seq = ++demWork.seq;
  var status = demWork.status, stage = demWork.stage;
  var wsId = rt.currentWs && rt.currentWs.id;
  /* 行内动作后的静默刷新不铺骨架：骨架会把滚动容器撑塌，视觉上等同于回到顶部 */
  if(!silent) demandBody.innerHTML = UI.skeletonRows(3);
  API.get("/api/demands/workpage", demWorkParams(0, 50)).then(function(res){
    if(seq !== demWork.seq || !demWork.active || demWork.status !== status || demWork.stage !== stage) return;
    if(wsId && (!rt.currentWs || rt.currentWs.id !== wsId)) return;
    demWork.response = res || {};
    var page = res && res.page || {};
    demWork.items = page.items || [];
    demWork.total = page.total || 0;
    demWork.hasMore = !!page.hasMore;
    demands = demWork.items.slice();
    ((res && res.versions) || []).forEach(function(v){ if(v.versionId && v.versionId !== "__none") versionNames[v.versionId] = v.versionName; });
    render();
  }).catch(function(ex){
    if(seq !== demWork.seq) return;
    demandBody.innerHTML = UI.emptyState({ icon:"alert", title:"工作页加载失败", text:ex.message || "网络异常，请稍后重试" });
  });
}
function loadMoreDemandWorkpage(){
  if(!demWork.hasMore) return Promise.resolve(false);
  var seq = demWork.seq;
  var btn = demandBody.querySelector("[data-dem-work-more]");
  if(btn){ btn.disabled = true; btn.textContent = "加载中…"; }
  return API.get("/api/demands/workpage", demWorkParams(demWork.items.length, 50)).then(function(res){
    if(seq !== demWork.seq || !demWork.active) return false;
    var page = res && res.page || {};
    var known = {};
    demWork.items.forEach(function(d){ known[d.id] = true; });
    (page.items || []).forEach(function(d){ if(!known[d.id]) demWork.items.push(d); });
    demWork.total = page.total || demWork.total;
    demWork.hasMore = !!page.hasMore;
    demands = demWork.items.slice();
    render();
    return true;
  }).catch(function(ex){
    toast("加载更多失败：" + (ex.message || "网络异常"), "bad");
    return false;
  });
}
/* ---------- 待确认队列：按需求聚合的被动提示 ---------- */

function demConfirmScope(){ return demandBoardScopeFromNative(demWork.reqId || ""); }
function demConfirmParams(offset, limit){
  var scope = demConfirmScope();
  return {
    reqId: scope.reqId || null,
    reqs: scope.reqs.join(","),
    q: demConfirm.q || null,
    focus: "confirm",
    confirmReason: ["cases", "version", "evidence"].indexOf(demConfirm.filter) >= 0 ? demConfirm.filter : null,
    confirmView: demConfirm.filter === "snoozed" ? "snoozed" : null,
    owner: demConfirm.mine && rt.currentUser ? rt.currentUser.id : null,
    sort: "updated",
    offset: offset,
    limit: Math.min(100, limit)
  };
}
function demConfirmScopeParams(){
  var scope = demConfirmScope();
  return {
    reqId: scope.reqId || null,
    reqs: scope.reqs.join(","),
    q: demConfirm.q || null,
    owner: demConfirm.mine && rt.currentUser ? rt.currentUser.id : null
  };
}
function loadDemandConfirm(silent){
  var seq = ++demConfirm.seq;
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!silent) demandBody.innerHTML = UI.skeletonRows(3);
  Promise.all([
    API.get("/api/demands", demConfirmParams(0, 50)),
    API.get("/api/demands/confirm/summary", demConfirmScopeParams())
  ]).then(function(rs){
    if(seq !== demConfirm.seq || !demWork.active || demWork.status !== "confirm") return;
    if(wsId && (!rt.currentWs || rt.currentWs.id !== wsId)) return;
    var page = rs[0] || {};
    demConfirm.items = page.items || [];
    demConfirm.total = page.total || 0;
    demConfirm.hasMore = !!page.hasMore;
    demConfirm.summary = rs[1] || {};
    demConfirm.loaded = true;
    var selected = {};
    demConfirm.items.forEach(function(d){ if(demConfirm.selected[d.id]) selected[d.id] = true; });
    demConfirm.selected = selected;
    render();
  }).catch(function(ex){
    if(seq !== demConfirm.seq || !demWork.active || demWork.status !== "confirm") return;
    demandBody.innerHTML = UI.emptyState({ icon:"alert", title:"待确认加载失败", text:ex.message || "网络异常，请稍后重试" });
  });
}
function loadMoreDemandConfirm(){
  if(!demConfirm.hasMore) return Promise.resolve(false);
  var seq = demConfirm.seq;
  var btn = demandBody.querySelector("[data-dec-more]");
  if(btn){ btn.disabled = true; btn.textContent = "加载中…"; }
  return API.get("/api/demands", demConfirmParams(demConfirm.items.length, 50)).then(function(page){
    if(seq !== demConfirm.seq || !demWork.active || demWork.status !== "confirm") return false;
    var known = {};
    demConfirm.items.forEach(function(d){ known[d.id] = true; });
    (page.items || []).forEach(function(d){ if(!known[d.id]) demConfirm.items.push(d); });
    demConfirm.total = page.total || demConfirm.total;
    demConfirm.hasMore = !!page.hasMore;
    render();
    return true;
  }).catch(function(ex){
    toast("加载更多失败：" + (ex.message || "网络异常"), "bad");
    return false;
  });
}
function demConfirmReasons(d){
  var out = [];
  if(!d || (d.status !== "plan" && d.status !== "done")) return out;
  if(d.deliveredAt || d.manualDeliveryStage === "delivered") return out;
  var taskTotal = Number(d.taskCount) || 0, taskDone = Number(d.taskDone) || 0;
  var cases = Number(d.caseCount) || 0, passed = Number(d.casePassed) || 0;
  if(taskTotal > 0 && taskDone >= taskTotal && passed < cases) out.push("cases");
  if(d.status === "done" && !d.versionId) out.push("version");
  if(d.versionId && d.versionStatus === "released") out.push("evidence");
  return out;
}
/* 抽屉概览的被动提示：与待确认队列同一套原因判定，只解释差哪一步，不阻断操作 */
function demandConfirmHintHTML(d){
  var reasons = demConfirmReasons(d);
  if(!reasons.length) return "";
  function has(k){ return reasons.indexOf(k) >= 0; }
  var title = "", desc = "", acts = "";
  if(has("cases")){
    title = "工作项已全部完成，但用例还没有全部通过";
    desc = "用例 " + (Number(d.casePassed) || 0) + "/" + (Number(d.caseCount) || 0)
      + " 通过。补齐后需求会自动完成，不需要手动改需求状态。";
    acts += '<button class="btn sm soft" type="button" data-dem-cases>查看未通过用例</button>';
  }else if(has("version")){
    title = "需求已完成，但还没有目标版本";
    desc = "没有目标版本时，交付阶段只能停在「已完成 · 待发布」。关联同项目、未发布的版本后才能进入发布流程。";
    acts += '<button class="btn sm soft" type="button" data-demand-goto="delivery">查看交付证据</button>';
  }else if(has("evidence")){
    title = "版本已发布，但没有找到该需求的发布记录";
    desc = "目标版本「" + (demandVersionName(d) || "—") + "」已标记发布，但发布记录里没有该需求。补录发布记录，或对历史条目做人工交付判定。";
    acts += '<button class="btn sm soft" type="button" data-demand-goto="delivery">补发布记录</button>'
      + '<button class="btn sm ghost" type="button" data-demand-goto="delivery">人工判定</button>';
  }
  acts += '<button class="btn sm ghost" type="button" data-dem-hint-snooze>稍后 7 天</button>';
  return '<section class="dem-confirm-hint" data-dem-confirm-hint>'
    + '<span class="dch-ico" aria-hidden="true">' + icon("alert", 14) + '</span>'
    + '<div class="dch-main"><h4>' + esc(title) + '</h4><p>' + esc(desc) + '</p>'
    +   '<div class="dch-acts">' + acts + '</div></div>'
    + '</section>';
}
function demConfirmEvidenceText(d){
  var taskTotal = Number(d.taskCount) || 0, taskDone = Number(d.taskDone) || 0;
  var cases = Number(d.caseCount) || 0, passed = Number(d.casePassed) || 0;
  var parts = ["工作项 " + taskDone + "/" + taskTotal];
  if(cases) parts.push("用例 " + passed + "/" + cases + " 通过");
  else parts.push("尚未登记用例");
  return parts.join(" · ");
}
function demConfirmCount(key){
  var s = demConfirm.summary || {};
  if(key === "all") return Number(s.total) || 0;
  return Number(s[key]) || 0;
}
function demConfirmRowHTML(d){
  var reasons = demConfirmReasons(d);
  var tags = reasons.map(function(k){
    var r = DEM_CONFIRM_REASONS[k];
    return '<span class="tag ' + r.cls + '">' + r.label + '</span>';
  }).join(" ");
  if(demConfirm.filter === "snoozed") tags += ' <span class="tag ghost">已稍后</span>';
  var checked = demConfirm.selected[d.id] ? " checked" : "";
  var actions = demConfirm.filter === "snoozed"
    ? '<button class="btn sm soft" type="button" data-dec-unsnooze="' + esc(d.id) + '">恢复提醒</button>'
      + '<button class="btn sm ghost" type="button" data-dec-open="' + esc(d.id) + '">打开</button>'
    : '<button class="btn sm soft" type="button" data-dec-open="' + esc(d.id) + '">处理</button>'
      + '<button class="btn sm ghost" type="button" data-dec-snooze="' + esc(d.id) + '">稍后 7 天</button>';
  var no = demandNoText(d.demandNo);
  var extra = [];
  if(rt.reqList.length > 1 || !d.reqId) extra.push(reqNameById(d.reqId) || "未归类");
  var submitter = demCreatorName(d) || demReviewerName(d);
  if(submitter) extra.push("提交 " + submitter);
  if(d.priority) extra.push(d.priority);
  extra.push(demandVersionName(d) || "未关联版本");
  return '<article class="dem-confirm-row" data-dec-row="' + esc(d.id) + '">'
    + '<label class="dec-check"><input type="checkbox" data-dec-check="' + esc(d.id) + '"' + checked
    + ' aria-label="选择 ' + esc(d.title) + '"></label>'
    + '<div class="dec-main"><div class="dec-title-line">'
    +   '<button class="link-title" type="button" data-dec-open="' + esc(d.id) + '" title="查看需求详情">' + esc(d.title) + '</button>'
    +   statusTag(d.status)
    +   (no ? '<span class="dem-no">' + esc(no) + '</span>' : '')
    + '</div><div class="dec-meta">' + esc(extra.join(" · ")) + '</div></div>'
    + '<div class="dec-reason">' + tags + '<div class="dec-evidence">' + esc(demConfirmEvidenceText(d)) + '</div></div>'
    + '<div class="dec-updated"><span>更新于</span><b>' + esc(d.updatedAt ? String(d.updatedAt).substring(5, 10) : "—") + '</b></div>'
    + '<div class="dec-acts">' + actions + '</div>'
    + '</article>';
}
function demConfirmKpisHTML(){
  var s = demConfirm.summary || {};
  var oldest = Number(s.oldestDays) || 0;
  return '<section class="dem-work-metrics" aria-label="待确认指标">'
    + demWorkMetric("待确认需求", demConfirmCount("all") + " 条", "按需求聚合，不按工作项")
    + demWorkMetric("涉及项目", (Number(s.projects) || 0) + " 个", "去重项目数")
    + demWorkMetric("最久未处理", oldest ? oldest + " 天" : "—", "按需求最近更新时间", oldest >= 3)
    + demWorkMetric("卡在用例", demConfirmCount("cases") + " 条", "工作项已完成但用例未全部通过")
    + '</section>';
}
function demConfirmTabsHTML(){
  var tabs = [["all", "全部"], ["cases", "用例未通过"], ["version", "缺版本"], ["evidence", "缺发布证据"], ["snoozed", "已稍后"]];
  return '<nav class="dem-work-tabs" aria-label="按原因筛选待确认需求">' + tabs.map(function(t){
    var on = demConfirm.filter === t[0];
    return '<button type="button" class="dem-work-tab' + (on ? " on" : "") + '" data-dec-filter="' + t[0] + '"'
      + (on ? ' aria-current="page"' : '') + '>' + esc(t[1]) + '<b>' + demConfirmCount(t[0]) + '</b></button>';
  }).join("") + caliberMarkHTML("demands.confirm", false, "查看待确认口径") + '</nav>';
}
function demConfirmFiltersHTML(){
  var sets = projectGroups(rt.reqList).filter(function(g){ return !!g.set; }).map(function(g){
    return '<option value="' + esc(DEMAND_SET_PREFIX + g.set.id) + '">' + esc(g.set.name) + '（项目集）</option>';
  }).join("");
  return '<div class="dem-work-filters dem-confirm-filters">'
    + '<input class="input dem-work-search" type="search" data-dec-q value="' + esc(demConfirm.q) + '" placeholder="搜索需求标题、编号、项目…" aria-label="搜索待确认需求">'
    + '<select class="mini-select" data-dec-project aria-label="按项目筛选"><option value="all">全部项目</option>'
    + projectOptionsHTML(rt.reqList, demWork.reqId) + sets + '</select>'
    + '<label class="dec-mine"><input type="checkbox" data-dec-mine' + (demConfirm.mine ? " checked" : "") + '> 只看我相关</label>'
    + '<span class="dec-tip">评审人或提交人是我</span>'
    + '</div>';
}
function demConfirmBatchBarHTML(){
  var ids = Object.keys(demConfirm.selected).filter(function(id){ return demConfirm.selected[id]; });
  return '<div class="dec-batch"' + (ids.length ? "" : " hidden") + '><span data-dec-batch-text>已选 ' + ids.length + ' 项</span>'
    + '<button class="btn xs soft" type="button" data-dec-batch-snooze>稍后 7 天</button>'
    + '<button class="btn xs ghost" type="button" data-dec-batch-clear>取消选择</button></div>';
}
function demConfirmEmptyText(){
  if(demConfirm.filter === "snoozed") return "没有稍后的提醒。";
  if(demConfirm.q) return "没有匹配「" + demConfirm.q + "」的需求。";
  return "当前筛选下没有待确认需求。";
}
function renderDemandConfirm(){
  if(!demConfirm.loaded) return;
  if(demandsMeta) demandsMeta.textContent = demandScopeLabel(demWork.reqId);
  var rows = demConfirm.items.map(demConfirmRowHTML).join("");
  var html = '<div class="dem-work-page dem-confirm-page">'
    + '<header class="dem-work-head">'
    +   '<div class="dem-work-head-top"><button class="btn sm" type="button" data-dem-work-back>' + icon("left", 13) + ' 返回需求看板</button>'
    +     '<span class="dem-work-scope">' + esc(demandScopeLabel(demWork.reqId)) + '</span></div>'
    +   '<div class="dem-work-title"><div><h1>待确认 <span class="dem-work-total">' + demConfirmCount("all") + '</span></h1>'
    +     '<p>按需求聚合的系统提示：跨过完成或交付边界，但证据还差一步。不打断工作项操作，也不要求执行人改需求状态。</p></div></div>'
    + '</header>'
    + demConfirmKpisHTML()
    + demConfirmTabsHTML()
    + demConfirmFiltersHTML()
    + demConfirmBatchBarHTML()
    + (rows ? '<div class="dem-confirm-list">' + rows + '</div>'
      : '<div class="dem-work-empty">' + UI.emptyState({ icon:"filterOff", title:demConfirmEmptyText(), text:"完成条件仍由系统自动判定；这里只做被动提醒。" }) + '</div>')
    + (demConfirm.hasMore ? '<button class="bkl-more dem-work-more" type="button" data-dec-more>加载更多（已加载 ' + demConfirm.items.length + ' / 共 ' + demConfirm.total + ' 条）</button>' : '')
    + '<p class="list-foot">口径：只提示「跨过边界但还差证据」的需求；工作项进行中、待测试、测试中属于正常执行，不进入待确认。需求完成与退回仍由系统自动判定，不要求手工改需求状态。</p>'
    + '</div>';
  demandBody.innerHTML = html;
  var projectFilter = demandBody.querySelector("[data-dec-project]");
  if(projectFilter){
    projectFilter.value = demWork.reqId || "all";
    if(projectFilter.__scopeSelector) projectFilter.__scopeSelector.sync();
    else projectFilter.__scopeSelector = mountSingleScope(projectFilter, {
      allValue:"all", setPrefix:DEMAND_SET_PREFIX, title:"待确认项目范围",
      projects:function(){ return rt.reqList || []; }
    });
  }
  syncDemConfirmBatch();
}
function syncDemConfirmBatch(){
  var bar = demandBody && demandBody.querySelector(".dec-batch");
  if(!bar) return;
  var ids = Object.keys(demConfirm.selected).filter(function(id){ return demConfirm.selected[id]; });
  bar.hidden = ids.length === 0;
  var text = bar.querySelector("[data-dec-batch-text]");
  if(text) text.textContent = "已选 " + ids.length + " 项";
}
function refreshDemandConfirmBadge(){
  var el = $("demandConfirmCount");
  if(!el) return;
  var raw = demWork.active ? (demWork.reqId || "") : (rt.demandReqId || demSmart.boardReq || "");
  /* 项目集范围要展开成项目 ID；项目清单未加载时先不请求，避免误报「项目集没有可筛选项目」 */
  if(raw.indexOf(DEMAND_SET_PREFIX) === 0 && !(rt.reqList || []).length) return;
  var scope = demandBoardScopeFromNative(raw);
  API.get("/api/demands/confirm/summary", { reqId:scope.reqId || null, reqs:scope.reqs.join(",") }).then(function(s){
    var n = Number(s && s.total) || 0;
    el.textContent = n > 99 ? "99+" : String(n);
    el.hidden = n <= 0;
  }).catch(function(){ /* 角标失败不打扰 */ });
}
function demConfirmSnooze(ids){
  if(!ids.length) return;
  var single = ids.length === 1;
  var req = single
    ? API.post("/api/demands/" + encodeURIComponent(ids[0]) + "/confirm-snooze", { days:7 })
    : API.post("/api/demands/confirm/snooze", { days:7, ids:ids });
  req.then(function(){
    demConfirm.selected = {};
    toastAction(single ? "已稍后 7 天，期间不再出现在待确认" : "已稍后 " + ids.length + " 条需求", "撤销", function(){
      var back = single
        ? API.del("/api/demands/" + encodeURIComponent(ids[0]) + "/confirm-snooze")
        : API.post("/api/demands/confirm/unsnooze", { ids:ids });
      back.then(function(){
        if(demWork.active && demWork.status === "confirm") loadDemandConfirm();
        refreshDemandConfirmBadge();
      }).catch(function(ex){ toast("撤销失败：" + (ex.message || "网络异常"), "bad"); });
    });
    if(demWork.active && demWork.status === "confirm") loadDemandConfirm(true);
    refreshDemandConfirmBadge();
  }).catch(function(ex){
    toast("稍后提醒失败：" + (ex.message || "网络异常"), "bad");
  });
}
function demConfirmUnsnooze(id){
  API.del("/api/demands/" + encodeURIComponent(id) + "/confirm-snooze").then(function(){
    if(demWork.active && demWork.status === "confirm") loadDemandConfirm(true);
    refreshDemandConfirmBadge();
    toast("已恢复提醒");
  }).catch(function(ex){
    toast("恢复提醒失败：" + (ex.message || "网络异常"), "bad");
  });
}

function demWorkMetric(label, value, note, warn){  return '<div class="dem-work-metric"><span>' + esc(label) + '</span><b' + (warn ? ' class="warn"' : '') + '>' + esc(value) + '</b><small>' + esc(note) + '</small></div>';
}
function demWorkMetricsHTML(){
  var m = demWork.response && demWork.response.metrics || {};
  var total = Number(m.total) || 0;
  if(demWork.status === "plan"){
    var tasks = Number(m.taskCount) || 0, taskDone = Number(m.taskDone) || 0;
    var cases = Number(m.caseCount) || 0, casePassed = Number(m.casePassed) || 0;
    var risk = Number(m.risk) || 0, missing = Number(m.evidenceMissing) || 0;
    var dateLabel = demWork.stage === "delivered" ? "最近生产发布" : "下一期望交付";
    var date = demWork.stage === "delivered" ? m.lastDelivered : (m.nextPendingExpect || m.nextExpect);
    return demWorkMetric("需求数", total, "当前筛选结果")
      + demWorkMetric("工作项完成", tasks ? Math.round(taskDone / tasks * 100) + "%" : "—", taskDone + " / " + tasks + " 已关闭")
      + demWorkMetric("用例通过", cases ? Math.round(casePassed / cases * 100) + "%" : "—", cases ? casePassed + " / " + cases + " 通过" : "当前结果未登记用例")
      + demWorkMetric("需关注需求", risk + " 条", missing ? missing + " 条缺发布证据" : "未拆解 / 用例 / 日期", risk > 0)
      + demWorkMetric(dateLabel, date ? String(date).substring(0, 10) : "—", "按真实证据与期望日期");
  }
  if(demWork.status === "done"){
    var dTasks = Number(m.taskCount) || 0, dTaskDone = Number(m.taskDone) || 0;
    var dCases = Number(m.caseCount) || 0, dCasePassed = Number(m.casePassed) || 0;
    var sc = demWork.response && demWork.response.stageCounts || {};
    var pending = Number(sc.donePending) || 0, delivered = Number(sc.delivered) || 0;
    return demWorkMetric("需求数", total, "当前筛选结果")
      + demWorkMetric("工作项完成", dTasks ? Math.round(dTaskDone / dTasks * 100) + "%" : "—", dTaskDone + " / " + dTasks + " 已关闭")
      + demWorkMetric("用例通过", dCases ? Math.round(dCasePassed / dCases * 100) + "%" : "—", dCases ? dCasePassed + " / " + dCases + " 通过" : "当前结果未登记用例")
      + demWorkMetric("已交付", delivered + " 条", pending ? "另有 " + pending + " 条待发布" : "成功生产发布或人工判定", pending > 0)
      + demWorkMetric("最近交付", m.lastDelivered ? String(m.lastDelivered).substring(0, 10) : "—", "按成功生产发布或人工判定");
  }
  if(demWork.status === "review"){
    return demWorkMetric("待评审", total, "当前筛选结果")
      + demWorkMetric("高优先级", (Number(m.high) || 0) + " 条", "P0 / P1")
      + demWorkMetric("信息就绪", (Number(m.ready) || 0) + " 条", "已填描述与期望日期")
      + demWorkMetric("期望已过", (Number(m.overdue) || 0) + " 条", "需重新评估", Number(m.overdue) > 0)
      + demWorkMetric("最长等待", (Number(m.longestWait) || 0) + " 天", "按提交日期计算");
  }
  if(demWork.status === "pass"){
    var avg = Number(m.avgWsjf);
    return demWorkMetric("待排期", total, "尚未进入交付阶段")
      + demWorkMetric("高优先级", (Number(m.high) || 0) + " 条", "P0 / P1")
      + demWorkMetric("30 天内期望", (Number(m.dueSoon) || 0) + " 条", "包含已过期日期", Number(m.dueSoon) > 0)
      + demWorkMetric("平均 WSJF", isFinite(avg) && avg > 0 ? (Math.round(avg * 10) / 10) : "—", "只统计四项评分完整的需求")
      + demWorkMetric("最近期望", m.nextExpect ? String(m.nextExpect).substring(0, 10) : "—", "用于安排排期顺序");
  }
  return demWorkMetric("已关闭", total, "历史需求归档")
    + demWorkMetric("评审不通过", (Number(m.rej) || 0) + " 条", "可重新打开")
    + demWorkMetric("中途取消", (Number(m.cancel) || 0) + " 条", "保留取消原因")
    + demWorkMetric("重复需求", (Number(m.dup) || 0) + " 条", "保留查重结论")
    + demWorkMetric("恢复至已通过", (Number(m.restorePass) || 0) + " 条", "由关闭前阶段决定");
}
function demWorkTitle(){
  if(demWork.status === "review") return "待评审 · 评审工作台";
  if(demWork.status === "pass") return "已通过 · 排期准备";
  if(demWork.status === "closed") return "已关闭 · 关闭归档";
  if(demWork.status === "done"){
    return demWork.stage === "all" ? "已完成 · 完成与交付" : deliveryStageName(demWork.stage) + " · 完成与交付";
  }
  return demWork.stage === "all" ? "已排期 · 交付驾驶舱" : deliveryStageName(demWork.stage) + " · 交付驾驶舱";
}
function demWorkRule(){
  if(demWork.status === "review") return "只处理评审决策；通过后进入排期准备，不通过进入关闭归档并保留原因。";
  if(demWork.status === "pass") return "这里处理评审通过、尚未排期的需求；历史已交付的可直接人工判定为已交付，判定不改主状态，也不会自动排期。";
  if(demWork.status === "closed") return "按关闭原因和关闭前阶段回看；恢复去向由关闭前阶段决定，交付证据与关闭原因继续保留。";
  if(demWork.status === "done") return "工作项全部完成且用例全部通过后自动进入；完成不等于交付，交付以成功生产发布或人工判定为准，版本与计划日期不再调整。";
  return "待开工、推进中、待发布与已交付均为派生只读；缺口应补工作项、用例或生产发布记录，不能手工改阶段。";
}
function demWorkStatusTabsHTML(){
  var counts = demWork.response && demWork.response.statusCounts || {};
  return '<nav class="dem-work-tabs" aria-label="切换主状态工作页">' + COLS.map(function(c){
    var on = demWork.status === c[0];
    return '<button type="button" class="dem-work-tab' + (on ? " on" : "") + '" data-dem-work-status="' + c[0] + '"' + (on ? ' aria-current="page"' : '') + '>' + c[1] + '<b>' + (Number(counts[c[0]]) || 0) + '</b></button>';
  }).join("") + '</nav>';
}
function demWorkStageTabsHTML(){
  var stages = demStageKeys(demWork.status);
  if(!stages.length) return "";
  var counts = demWork.response && demWork.response.stageCounts || {};
  var all = stages.reduce(function(n, k){ return n + (Number(counts[k]) || 0); }, 0);
  var tabs = [["all", "全部阶段", all]].concat(stages.map(function(k){ return [k, deliveryStageName(k), Number(counts[k]) || 0]; }));
  return '<nav class="dem-work-tabs dem-derived-tabs" aria-label="切换交付阶段">' + tabs.map(function(t){
    var on = demWork.stage === t[0];
    return '<button type="button" class="dem-work-tab' + (on ? " on" : "") + '" data-dem-work-stage="' + t[0] + '"' + (on ? ' aria-current="page"' : '') + '>' + esc(t[1]) + '<b>' + t[2] + '</b></button>';
  }).join("") + caliberMarkHTML("demands.stage", false, "查看交付阶段如何变化") + '</nav>';
}
function demandScopeLabel(raw){
  if(!raw) return "全空间";
  if(raw.indexOf(DEMAND_SET_PREFIX) !== 0) return reqNameById(raw) || raw;
  var set = (rt.projectSets || []).filter(function(s){ return s.id === raw.slice(DEMAND_SET_PREFIX.length); })[0];
  return set ? set.name : "项目集";
}
function demWorkProjectOptions(){
  var sets = projectGroups(rt.reqList).filter(function(g){ return !!g.set; }).map(function(g){
    return '<option value="' + esc(DEMAND_SET_PREFIX + g.set.id) + '">' + esc(g.set.name) + '（项目集）</option>';
  }).join("");
  return '<option value="all">全部项目</option>' + projectOptionsHTML(rt.reqList, demWork.reqId) + sets;
}
function demWorkPriorityOptions(){
  return '<option value="all">全部优先级</option>' + PRIORITIES.map(function(p){
    return '<option value="' + p + '"' + (demWork.pris.length === 1 && demWork.pris[0] === p ? " selected" : "") + '>' + esc(priName(p)) + '</option>';
  }).join("");
}
function demWorkFiltersHTML(){
  var html = '<div class="dem-work-filters"><input class="input dem-work-search" type="search" data-dem-work-q value="' + esc(demWork.q) + '" placeholder="搜索标题、描述、来源或编号…" aria-label="搜索当前工作页需求（含需求编号）">'
    + '<select class="mini-select" data-dem-work-filter="reqId" aria-label="筛选项目">' + demWorkProjectOptions() + '</select>'
    + '<select class="mini-select" data-dem-work-filter="priority" aria-label="筛选优先级">' + demWorkPriorityOptions() + '</select>';
  if(demWork.status === "plan" || demWork.status === "done"){
    var versions = demWork.response && demWork.response.versions || [];
    html += '<select class="mini-select" data-dem-work-filter="versionId" aria-label="筛选目标版本"><option value="all">全部版本</option>' + versions.map(function(v){
      return '<option value="' + esc(v.versionId) + '"' + (demWork.versionId === v.versionId ? " selected" : "") + '>' + esc(v.versionName) + ' · ' + (Number(v.cnt) || 0) + '</option>';
    }).join("") + '</select>'
      + '<select class="mini-select" data-dem-work-filter="focus" aria-label="筛选需关注需求"><option value="all">全部需求</option><option value="risk"' + (demWork.focus === "risk" ? " selected" : "") + '>只看需关注</option></select>'
      + '<select class="mini-select" data-dem-work-filter="group" aria-label="泳道分组"><option value="version"' + (demWork.group === "version" ? " selected" : "") + '>按版本分组</option><option value="project"' + (demWork.group === "project" ? " selected" : "") + '>按项目分组</option></select>';
  }else if(demWork.status === "closed"){
    html += '<select class="mini-select" data-dem-work-filter="closeReason" aria-label="筛选关闭原因"><option value="all">全部关闭原因</option>' + Object.keys(CLOSE_REASONS).map(function(r){
      return '<option value="' + r + '"' + (demWork.closeReason === r ? " selected" : "") + '>' + esc(CLOSE_REASONS[r]) + '</option>';
    }).join("") + '</select><select class="mini-select" data-dem-work-filter="closeStage" aria-label="筛选关闭前阶段"><option value="all">全部关闭前阶段</option>' + Object.keys(CLOSE_STAGES).map(function(s){
      return '<option value="' + s + '"' + (demWork.closeStage === s ? " selected" : "") + '>' + esc(CLOSE_STAGES[s]) + '</option>';
    }).join("") + '</select><select class="mini-select" data-dem-work-filter="group" aria-label="泳道分组"><option value="reason"' + (demWork.group === "reason" ? " selected" : "") + '>按关闭原因分组</option><option value="project"' + (demWork.group === "project" ? " selected" : "") + '>按项目分组</option></select>';
  }else{
    var focus = demWork.status === "review" ? "high" : "dueSoon";
    html += '<select class="mini-select" data-dem-work-filter="focus" aria-label="筛选重点关注"><option value="all">全部需求</option><option value="' + focus + '"' + (demWork.focus === focus ? " selected" : "") + '>' + (focus === "high" ? "只看高优先级" : "30 天内期望") + '</option></select>'
      + '<select class="mini-select" data-dem-work-filter="group" aria-label="泳道分组"><option value="project"' + (demWork.group === "project" ? " selected" : "") + '>按项目分组</option><option value="priority"' + (demWork.group === "priority" ? " selected" : "") + '>按优先级分组</option></select>'
      + '<select class="mini-select" data-dem-work-filter="sort" aria-label="需求排序"><option value="expect"' + (demWork.sort === "expect" ? " selected" : "") + '>按期望交付</option><option value="wsjf"' + (demWork.sort === "wsjf" ? " selected" : "") + '>按 WSJF</option><option value="priority"' + (demWork.sort === "priority" ? " selected" : "") + '>按优先级</option></select>'
      + '<button class="btn sm ghost smart-sort-dir" type="button" data-dem-work-sortdir aria-label="切换排序方向" title="' + (demWork.sortDir === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序") + '">' + (demWork.sortDir === "desc" ? "↓" : "↑") + '</button>';
  }
  return html + '<button class="chip' + (demSmart.watching ? " is-on" : "") + '" type="button" data-dem-work-watching aria-pressed="' + (demSmart.watching ? "true" : "false") + '" title="只看我关注的需求">' + icon("star", 12) + ' 我关注的</button>'
    + '<button class="btn sm" type="button" data-dem-work-reset>清除筛选</button></div>';
}
function demWorkGroupKey(d){
  if(demWork.group === "version") return d.versionId || "__none";
  if(demWork.group === "priority") return d.priority || "P2";
  if(demWork.group === "reason") return d.closeReason || (d.status === "rej" ? "rej" : "cancel");
  return d.reqId || "__none";
}
function demWorkGroupLabel(key){
  if(demWork.group === "version") return key === "__none" ? "未指定版本" : (versionName(key) || "未命名版本");
  if(demWork.group === "priority") return priName(key);
  if(demWork.group === "reason") return closeReasonName(key);
  return key === "__none" ? "未归类" : (reqNameById(key) || "未命名项目");
}
function demWorkGroups(){
  var groups = {}, order = [];
  demWork.items.forEach(function(d){
    var key = demWorkGroupKey(d);
    if(!groups[key]){ groups[key] = []; order.push(key); }
    groups[key].push(d);
  });
  if(demWork.group === "version"){
    var versionOrder = {};
    ((demWork.response && demWork.response.versions) || []).forEach(function(v, i){ versionOrder[v.versionId] = i; });
    order.sort(function(a, b){
      var ai = versionOrder[a] === undefined ? 9999 : versionOrder[a], bi = versionOrder[b] === undefined ? 9999 : versionOrder[b];
      return ai - bi || demWorkGroupLabel(a).localeCompare(demWorkGroupLabel(b), "zh-CN", {numeric:true});
    });
  }else if(demWork.group === "priority"){
    order.sort(function(a, b){ return priRank(a) - priRank(b); });
  }else{
    order.sort(function(a, b){ return demWorkGroupLabel(a).localeCompare(demWorkGroupLabel(b), "zh-CN"); });
  }
  return order.map(function(key){ return { key:key, label:demWorkGroupLabel(key), rows:groups[key] }; });
}
function demWorkListMode(){
  /* 手机上列表要横向滚动才能放下列宽，形态切换只在桌面端提供 */
  return demWork.layout === "list" && !isMobile();
}
function demWorkLanesHTML(){
  var gs = demWorkGroups();
  if(demWorkListMode()) return demWorkListHTML(gs);
  return gs.map(function(g){
    return '<section class="dem-work-lane"><div class="dem-work-lane-head"><h2>' + esc(g.label) + '</h2><span>' + g.rows.length + ' 条</span></div><div class="dem-work-grid">'
      + g.rows.map(function(d){ return cardHTML(d, {noDrag:true, readOnly:true}); }).join("") + '</div></section>';
  }).join("");
}
/* 列表形态：字段与卡片同源，只是把标签行压成列；表头只在整表上方出现一次，泳道以内嵌分组行区分 */
var DEM_WORK_COL_DEFS = {
  title:{ label:"需求", w:"minmax(180px,2.2fr)", min:180 },
  kind:{ label:"类型", w:"76px", min:76 },
  category:{ label:"分类", w:"104px", min:104 },
  priority:{ label:"优先级", w:"72px", min:72, sort:"priority" },
  stage:{ label:"交付阶段", w:"112px", min:112 },
  wsjf:{ label:"WSJF", w:"72px", min:72, sort:"wsjf", align:"right" },
  close:{ label:"关闭情况", w:"184px", min:184 },
  evidence:{ label:"交付证据", w:"minmax(140px,1.5fr)", min:140 },
  version:{ label:"目标版本", w:"96px", min:96 },
  planned:{ label:"计划区间", w:"140px", min:140 },
  expect:{ label:"期望交付", w:"76px", min:76, sort:"expect", align:"right" },
  source:{ label:"来源", w:"80px", min:80 },
  proposed:{ label:"业务提出", w:"84px", min:84 },
  created:{ label:"提交时间", w:"104px", min:104, align:"right" }
};
/* 可排序列与筛选行的排序下拉同一套词表；默认方向按列区分（WSJF 倒序，其余正序），表头与方向按钮都可翻转 */
var DEM_WORK_STATUS_COLS = {
  plan:["title","kind","category","priority","stage","evidence","version","planned","expect","source","proposed"],
  done:["title","kind","category","priority","stage","evidence","version","planned","expect","source","proposed"],
  review:["title","kind","category","priority","wsjf","expect","source","proposed","created"],
  pass:["title","kind","category","priority","wsjf","expect","source","proposed","created"],
  closed:["title","kind","category","priority","close","version","expect","source","proposed","created"]
};
function demWorkCols(){
  var keys = (DEM_WORK_STATUS_COLS[demWork.status] || DEM_WORK_STATUS_COLS.plan).slice();
  /* 按版本分组时泳道标题就是版本名，行内不再重复一列 */
  if(demWork.group === "version") keys = keys.filter(function(k){ return k !== "version"; });
  return keys.map(function(k){
    var def = DEM_WORK_COL_DEFS[k];
    return { key:k, label:def.label, w:def.w, align:def.align || "", sort:def.sort || "" };
  });
}
function demWorkListMinW(cols){
  return cols.reduce(function(n, c){ return n + DEM_WORK_COL_DEFS[c.key].min; }, 0) + (cols.length - 1) * 8;
}
function demWorkHeadCellHTML(c){
  var cls = c.align === "right" ? ' class="ta-r"' : '';
  if(!c.sort) return '<span' + cls + '>' + esc(c.label) + '</span>';
  var active = demWork.sort === c.sort;
  var desc = active && demWork.sortDir === "desc";
  return '<span aria-sort="' + (active ? (desc ? "descending" : "ascending") : "none") + '"' + cls + '>' +
    '<button class="lh-sort' + (active ? " on" : "") + '" type="button" data-dem-work-sort="' + c.sort + '"' +
      ' title="按「' + esc(c.label) + '」' + (active ? (desc ? "降序，点击切换升序" : "升序，点击切换降序") : "排序") + '">' + esc(c.label) +
      '<i class="lh-ind" aria-hidden="true">' + (active ? (desc ? "↓" : "↑") : "") + '</i></button></span>';
}
function demWorkListHTML(gs){
  var cols = demWorkCols();
  return '<div class="dem-work-list" style="--dem-work-cols:' + cols.map(function(c){ return c.w; }).join(" ")
    + ';--dem-work-min:' + demWorkListMinW(cols) + 'px"><div class="list-head">'
    + cols.map(function(c){ return demWorkHeadCellHTML(c); }).join("") + '</div>'
    + gs.map(function(g){
      return '<section class="dem-work-lane dem-work-lane-list"><div class="dem-work-lane-head"><h2>' + esc(g.label) + '</h2><span>' + g.rows.length + ' 条</span></div>'
        + '<div class="dem-work-rows" role="list">'
        + g.rows.map(function(d){ return demWorkRowHTML(d, cols); }).join("") + '</div></section>';
    }).join("") + '</div>';
}
function demWorkRowHTML(d, cols){
  return '<div class="list-row dem-work-row" data-dem-card="' + esc(d.id) + '" tabindex="0" role="listitem">'
    + cols.map(function(c){
      return '<span class="cell dwl-' + c.key + (c.align === "right" ? " ta-r" : "") + '">' + demWorkCell(d, c.key) + '</span>';
    }).join("")
    + '</div>';
}
function demWorkCell(d, key){
  var none = '<span class="dwl-none">—</span>';
  if(key === "title"){
    return '<div class="dwl-main">' + demStarHTML(d) + '<div class="dwl-main-txt"><button class="link-title" type="button" data-dem-detail="' + esc(d.id) + '" title="查看需求详情">' + esc(d.title) + '</button>'
      + (demCreatorName(d) ? '<div class="dem-title-sub">由 ' + esc(demCreatorName(d)) + ' 提交</div>' : '')
      + (d.description ? '<p class="dwl-desc">' + esc(demandDescText(d.description)) + '</p>' : '') + '</div></div>';
  }
  if(key === "kind"){
    var kindTag = '<span class="tag ghost">' + esc(demandKindName(d.itemKind)) + '</span>';
    if(!demInlineWritable(d) || d.status !== "review") return kindTag;
    return demInlineTrigger("kind", d, kindTag, "修改需求类型", "dem-inline-kind");
  }
  if(key === "category") return catTag(d.categoryId) || none;
  if(key === "priority") return priTagHTML(d.priority || "P2");
  if(key === "stage") return (d.status === "plan" || d.status === "done" || d.status === "pass") ? (deliveryStageTag(d.deliveryStage, d.deliveryStageSource) || none) : none;
  if(key === "wsjf"){
    var score = d.wsjfScore === null || d.wsjfScore === undefined ? "" : String(Math.round(d.wsjfScore * 10) / 10);
    if(!demInlineWritable(d)) return score ? esc(score) : none;
    return demInlineTrigger("wsjf", d,
      '<span class="dem-inline-txt' + (score ? "" : " is-empty") + '">' + esc(score || "评分") + '</span>',
      "调整 WSJF 评分", "dem-inline-wsjf");
  }
  if(key === "close") return '<span class="dwl-close" title="' + esc(demandStateNote(d)) + '"><span class="tag ghost">'
    + esc(closeReasonName(d.closeReason || (d.status === "rej" ? "rej" : "cancel"))) + '</span><i>关闭前 '
    + esc(closeStageName(d.closeStage || (d.status === "rej" ? "review" : "pass"))) + '</i></span>';
  if(key === "evidence") return demWorkEvidenceCell(d);
  if(key === "version") return demandVersionName(d) ? (d.versionId ? assocLinkHTML("version", d.versionId, demandVersionName(d), { req:d.reqId }) : esc(demandVersionName(d))) : none;
  if(key === "planned") return plannedText(d) ? esc(plannedText(d)) : none;
  if(key === "expect") return d.expectDate ? esc(String(d.expectDate).substring(5, 10)) : none;
  if(key === "source") return d.source ? esc(d.source) : none;
  if(key === "proposed") return d.proposedDate ? esc(String(d.proposedDate).substring(0, 10)) : none;
  if(key === "created") return fmtTs(d.createdAt) ? esc(fmtTs(d.createdAt)) : none;
  return none;
}
function demWorkEvidenceCell(d){
  if(d.status !== "plan" && d.status !== "done") return '<span class="dwl-none">—</span>';
  var total = Number(d.taskCount) || 0, done = Number(d.taskDone) || 0;
  var cases = Number(d.caseCount) || 0, passed = Number(d.casePassed) || 0;
  var html = [], text = [];
  function push(h, t){ html.push(h); text.push(t); }
  if(total) push('<span>工作项 ' + done + '/' + total + '</span>', '工作项 ' + done + '/' + total);
  else if(d.status === "done") push('<span>无关联工作项</span>', '无关联工作项 · 完成与交付以发布或人工判定为准');
  else push('<span class="tag tag-warning">未拆工作项</span><span class="tag ghost">待补充交付证据</span>', '未拆工作项 · 待补充交付证据');
  if(cases) push('<span>用例 ' + passed + '/' + cases + ' 通过</span>', '用例 ' + passed + '/' + cases + ' 通过');
  if(d.deliveredAt){
    var label = d.deliveryStageSource === "manual" ? "人工交付 " : "生产发布 ";
    push('<span>' + label + esc(String(d.deliveredAt).substring(0, 10)) + '</span>', label + String(d.deliveredAt).substring(0, 10));
  }
  if(d.deliveryEvidenceMissing) push('<span class="dwl-warn">已发布版本缺少有效发布记录，请人工补录</span>', '已发布版本缺少有效发布记录，请人工补录');
  return '<span class="dwl-ev" title="' + esc(text.join(" · ")) + '">' + html.join('<i class="dwl-sep">·</i>') + '</span>';
}
function renderDemandWorkpage(){
  if(demWork.status === "confirm"){ renderDemandConfirm(); return; }
  if(!demWork.response) return;
  if(demandsMeta) demandsMeta.textContent = demandScopeLabel(demWork.reqId);
  var scope = demandScopeLabel(demWork.reqId);
  var html = '<div class="dem-work-page"><header class="dem-work-head"><div class="dem-work-head-top"><button class="btn sm" type="button" data-dem-work-back>' + icon("left", 13) + ' 返回需求看板</button><span class="dem-work-scope">' + esc(scope) + '</span></div>'
    + '<div class="dem-work-title"><div><h1>' + esc(demWorkTitle()) + '</h1><p>' + esc(demWorkRule()) + '</p></div><span class="tag ghost">显示 ' + demWork.items.length + ' / ' + demWork.total + ' 条</span></div>'
    + demWorkStatusTabsHTML() + demWorkStageTabsHTML() + '</header>'
    + '<section class="dem-work-metrics" aria-label="当前筛选指标">' + demWorkMetricsHTML() + '</section>'
    + demWorkFiltersHTML();
  if(demWork.items.length){
    html += '<div class="dem-work-result"><b>当前筛选 ' + demWork.total + ' 条</b><span>分组与指标基于服务端聚合；点击'
      + (demWorkListMode() ? "行" : "卡片") + '可查看需求详情</span>' + (isMobile() ? "" : demWorkLayoutSegHTML() + (demWorkListMode() ? listDensitySegHTML() : "")) + '</div>' + demWorkLanesHTML();
  }else{
    html += '<div class="dem-work-empty">' + UI.emptyState({icon:"filterOff", title:"当前筛选下没有需求", text:"调整项目、阶段或搜索词，也可以清除全部筛选。"}) + '<button class="btn sm primary" type="button" data-dem-work-reset>清除筛选</button></div>';
  }
  if(demWork.hasMore) html += '<button class="bkl-more dem-work-more" type="button" data-dem-work-more>加载更多（已加载 ' + demWork.items.length + ' / 共 ' + demWork.total + ' 条）</button>';
  demandBody.innerHTML = html + '</div>';
  var projectFilter = demandBody.querySelector('[data-dem-work-filter="reqId"]');
  if(projectFilter){
    projectFilter.value = demWork.reqId || "all";
    if(projectFilter.__scopeSelector) projectFilter.__scopeSelector.sync();
    else projectFilter.__scopeSelector = mountSingleScope(projectFilter, {
      allValue:"all", setPrefix:DEMAND_SET_PREFIX, title:"工作页项目范围",
      projects:function(){ return rt.reqList || []; }
    });
  }
}
function resetDemWorkFilters(){
  demWork.reqId = null;
  demWork.q = "";
  demWork.pris = [];
  demWork.versionId = "all";
  demWork.closeReason = "all";
  demWork.closeStage = "all";
  demWork.focus = "all";
  demSmart.watching = false;
  loadDemands();
}

/* ---------- 列表渲染（全空间，跨项目） ---------- */

function statusTag(st){
  if(st === "plan") return '<span class="tag tag-success">已排期</span>';
  if(st === "done") return '<span class="tag tag-plum">已完成</span>';
  if(st === "pass") return '<span class="tag tag-info">已通过</span>';
  if(st === "closed" || st === "rej" || st === "canceled" || st === "cancelled") return '<span class="tag ghost">已关闭</span>';
  return '<span class="tag ghost">待评审</span>';
}
/* 提交人只取服务端按 createdBy 回填的显示名；缺失显示占位，不按账号 ID 猜名字 */
function demCreatorName(d){
  return d && d.createdByName ? String(d.createdByName) : "";
}
function demReviewerName(d){
  return d && d.reviewerName ? String(d.reviewerName) : "";
}
function demCreatorLine(d){
  var name = demCreatorName(d);
  return name ? '<span class="dem-title-sub">由 ' + esc(name) + ' 提交</span>' : "";
}
/* 空值占位统一淡一档：与工作项列表的 .cell.muted 同色，扫读时能看出「没填」而不是「是短横线」 */
function demEmptyCell(){ return '<span class="muted">—</span>'; }
function demandCell(d, key){
  if(key === "title") return '<span class="dem-title-wrap">' + demStarHTML(d) + '<button class="link-title dem-link-title" type="button" data-dem-detail="' + esc(d.id) + '" title="查看需求详情">' + demMarkHTML(d.title, demSmart.q) + demCreatorLine(d) + '</button>' + demMatchTag(d) + '</span>';
  if(key === "no"){
    var dNo = demandNoText(d.demandNo);
    return dNo ? '<span class="dem-no" title="' + esc("项目内编号" + (d.reqId ? " · " + (reqNameById(d.reqId) || "") : "") + "；不同项目可能重复") + '">' + esc(dNo) + '</span>' : demEmptyCell();
  }
  if(key === "kind"){
    /* 类型只在待评审可改（与详情/整单编辑同一口径），流转后保持只读标签 */
    var kindTag = '<span class="tag ghost">' + esc(demandKindName(d.itemKind)) + '</span>';
    if(!demInlineWritable(d) || d.status !== "review") return kindTag;
    return demInlineTrigger("kind", d, kindTag, "修改需求类型", "dem-inline-kind");
  }
  if(key === "category") return demCategoryCell(d);
  if(key === "priority") return demPriorityCell(d);
  if(key === "status") return demStatusCell(d);
  if(key === "stage") return (d.status === "plan" || d.status === "done" || d.status === "pass") ? (deliveryStageTag(d.deliveryStage, d.deliveryStageSource) || demEmptyCell()) : demEmptyCell();
  if(key === "project") return demProjectCell(d);
  if(key === "version") return demVersionCell(d);
  if(key === "expectDate") return demExpectCell(d);
  if(key === "proposedDate") return demProposedCell(d);
  if(key === "wsjf"){
    var score = d.wsjfScore === null || d.wsjfScore === undefined ? "" : String(Math.round(d.wsjfScore * 10) / 10);
    if(!demInlineWritable(d)) return score || demEmptyCell();
    return demInlineTrigger("wsjf", d,
      '<span class="dem-inline-txt' + (score ? "" : " is-empty") + '">' + esc(score || "评分") + '</span>',
      "调整 WSJF 评分", "dem-inline-wsjf");
  }
  if(key === "source") return demSourceCell(d);
  if(key === "reviewer"){
    var revName = demReviewerName(d);
    if(!demInlineWritable(d)) return revName ? esc(revName) : '<span class="dim">未指派</span>';
    return demInlineTrigger("reviewer", d,
      '<span class="dem-inline-txt' + (revName ? "" : " is-empty") + '">' + esc(revName || "未指派") + '</span>', "更换评审人");
  }
  if(key === "createdAt") return esc(fmtTs(d.createdAt) || "—");
  return demEmptyCell();
}

/* ---------- 列表行内编辑：优先级 / 状态 / 所属项目 / 期望交付 / 业务提出日期 / 目标版本 / 分类 / 来源 ----------
   只改列表表格；看板卡片继续用拖拽与行内主按钮。状态沿用原状态机动作，
   需要原因或版本的仍打开原弹窗，避免绕过流转规则。
   分类、来源与业务提出日期没有专用端点，走整单 PUT：列表行已含 description/acceptText/wsjf 等全部字段，
   按 demandSaveBody 回填后只覆盖目标字段，不会把说明类内容清空。 */
function demInlineWritable(d){
  return !!d && !isClosedDemand(d) && canWriteDemand(d);
}
/* 换项目：待评审 / 已通过 / 已排期整单迁移（含已排版本的，原排期随迁移撤销）。
   发布记录、冻结版本成员关系与跨项目 Epic 子项仍由服务端最终校验 */
function demandProjectMovable(d){
  if(!d || !canWriteDemand(d)) return false;
  return d.status === "review" || d.status === "pass" || d.status === "plan";
}
/* 候选与层级同口径：保留当前项目（可能已归档）以便标出「当前」，其余只列未归档且可写的项目 */
function demandMoveTargets(reqId){
  var list = rt.reqList.filter(function(r){
    return r.id === reqId || (!r.archivedAt && canEditReq(r.id));
  });
  /* 项目清单尚未加载到当前项目时补一条，避免下拉回落到第一个项目把归属悄悄改掉 */
  if(reqId && !list.some(function(r){ return r.id === reqId; })){
    list.unshift({ id:reqId, name:reqNameById(reqId) || reqId });
  }
  return list;
}
function demInlineProjectEditable(d){
  return demandProjectMovable(d) && demandMoveTargets(d.reqId).length > 1;
}
function demInlineVersionEditable(d){
  return !!d && d.status === "plan" && canScheduleDemand(d);
}
function demPriorityCell(d){
  if(!demInlineWritable(d)) return priTagHTML(d.priority || "P2");
  return demInlineTrigger("priority", d, priTagHTML(d.priority || "P2"), "修改优先级", "dem-inline-pri");
}
function demStatusCell(d){
  /* 已关闭的行保持只读：恢复入口在「更多」菜单里，避免关闭行看起来还能直接流转。
     关闭原因直接写在徽标上，列表不用展开就能区分被否、撤回与重复单 */
  if(isClosedDemand(d)){
    var reason = d.closeReason || (d.status === "rej" ? "rej" : "cancel");
    var stage = closeStageName(d.closeStage || (d.status === "rej" ? "review" : "pass"));
    /* 暂缓带复核日期：列表徽标放不下，hover 直接给完整口径 */
    var closeTip = reason === "defer"
      ? demandStateNote(d)
      : "已关闭 · 关闭前 " + stage;
    return '<span class="tag ghost" title="' + esc(closeTip) + '">' + esc(closeReasonName(reason)) + '</span>';
  }
  if(!demandStatusMenuItems(d).length) return statusTag(d.status);
  return demInlineTrigger("status", d, statusTag(d.status), "修改状态");
}
function demProjectCell(d){
  var projName = reqNameById(d.reqId);
  if(!demInlineProjectEditable(d)) return projName ? esc(projName) : demEmptyCell();
  /* 项目名在列宽受限时会省略，title 保留全名供悬停确认 */
  return demInlineTrigger("project", d,
    '<span class="dem-inline-txt" title="' + esc(projName || "") + '">' + esc(projName || "—") + '</span>', "更换所属项目");
}
function demExpectCell(d){
  var text = d.expectDate ? String(d.expectDate).substring(0, 10) : "";
  /* 已完成不再调整交付承诺，期望日期保持只读 */
  if(!demInlineWritable(d) || d.status === "done") return text ? esc(text) : demEmptyCell();
  return demInlineTrigger("expectDate", d,
    '<span class="dem-inline-date-t' + (text ? "" : " is-empty") + '">' + esc(text || "待评估") + '</span>',
    "修改期望交付");
}
/* 业务提出日期属于留痕字段：进入流转、完成后仍可补录（与来源同口径），已关闭需先恢复 */
function demProposedCell(d){
  var text = d.proposedDate ? String(d.proposedDate).substring(0, 10) : "";
  if(!demInlineWritable(d)) return text ? esc(text) : demEmptyCell();
  return demInlineTrigger("proposedDate", d,
    '<span class="dem-inline-date-t' + (text ? "" : " is-empty") + '">' + esc(text || "未记录") + '</span>',
    "修改业务提出日期");
}
/* 分类候选按需求所属项目过滤；缓存未加载时保留原值，避免一次保存把分类悄悄改掉 */
function demCategoryCell(d){
  if(!demInlineWritable(d)) return catTag(d.categoryId) || demEmptyCell();
  var cats = (rt.categoriesCache || []).filter(function(c){ return c.projectId === d.reqId; });
  if(!cats.length) return catTag(d.categoryId) || demEmptyCell();
  return demInlineTrigger("category", d,
    catTag(d.categoryId) || '<span class="dem-inline-date-t is-empty">未分类</span>', "修改分类");
}
/* 单元格统一触发器：读态就是普通文本或标签，悬停/聚焦才露出箭头与底色，点开才出现选项 */
function demInlineTrigger(kind, d, inner, title, extraCls){
  return '<button class="dem-inline-menu' + (extraCls ? " " + extraCls : "") + '" type="button"'
    + ' data-dem-inline-menu="' + kind + '" data-dem-id="' + esc(d.id) + '"'
    + ' aria-haspopup="' + (kind === "expectDate" || kind === "proposedDate" ? "dialog" : "menu") + '" aria-expanded="false" title="' + esc(title) + '">'
    + inner + icon("caretDown", 11) + '</button>';
}
/* 来源是纯文本，点单元格就地编辑：回车或失焦保存，Esc 取消，不做弹层 */
function demSourceCell(d){
  var text = d.source || "";
  if(!demInlineWritable(d)) return text ? esc(text) : demEmptyCell();
  return '<button class="dem-inline-text' + (text ? "" : " is-empty") + '" type="button" data-dem-source-btn="' +
    esc(d.id) + '" title="点击修改来源" aria-label="来源：' + esc(text || "未填写") + '">' + esc(text || "未填写") + '</button>';
}
function startDemSourceEdit(btn){
  var d = findDemand(btn.dataset.demSourceBtn);
  if(!d) return;
  if(!demInlineWritable(d)){ denyDemandReadOnly(); return; }
  var cur = d.source || "";
  var td = btn.parentNode;
  var el = document.createElement("span");
  el.className = "dem-inline-text inline-edit-field";
  el.setAttribute("contenteditable", "true");
  el.setAttribute("role", "textbox");
  el.setAttribute("aria-multiline", "false");
  el.setAttribute("aria-label", "来源");
  el.textContent = cur;
  btn.replaceWith(el);
  try{ el.focus(); }catch(e){ /* noop */ }
  demandFocusEnd(el);
  var done = false, over = false;
  function finish(save){
    if(done) return;
    done = true;
    var val = String(el.innerText || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
    over = val.length > DEMAND_SOURCE_MAX;
    if(over) val = val.slice(0, DEMAND_SOURCE_MAX);
    td.innerHTML = demSourceCell(d);
    if(!save || val === cur) return;
    if(over) toast("来源最多 " + DEMAND_SOURCE_MAX + " 字，已截断保存", "warn");
    demPutRow(d, { source: val || null }, val ? "来源已更新" : "已清空来源");
  }
  el.addEventListener("keydown", function(e){
    if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); finish(false); return; }
    if(e.key === "Enter"){ e.preventDefault(); e.stopPropagation(); finish(true); return; }
    /* 输入到上限后挡掉继续输入，避免靠提交时截断 */
    if(e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey
      && (el.innerText || "").length >= DEMAND_SOURCE_MAX && window.getSelection().isCollapsed){
      e.preventDefault();
    }
  });
  el.addEventListener("blur", function(){ finish(true); });
}
function demVersionCell(d){
  /* 版本名与计划区间都按单行省略：列宽固定，日期串按连字符折断会读不出区间。
     名称本身是通往版本详情的入口，调版本另给箭头，避免「点名字只能开菜单、看不到版本」 */
  var verName = demandVersionName(d);
  var planned = plannedText(d);
  var note = planned ? '<span class="foot-note dem-ver-plan" title="计划 ' + esc(planned) + '">计划 ' + esc(planned) + '</span>' : '';
  var head;
  if(verName && d.versionId){
    var stName = d.versionStatus ? versionStatusName(d.versionStatus) : "";
    var dotCls = d.versionStatus === "active" ? "is-info" : d.versionStatus === "released" ? "is-success" : "is-mute";
    head = '<span class="dem-ver-head">'
      + '<i class="dem-ver-dot ' + dotCls + '" title="版本状态：' + esc(stName || "未知") + '"></i>'
      + assocLinkHTML("version", d.versionId, verName, {
          req:d.reqId, cls:"dem-ver-link",
          title:"打开版本详情：" + verName + (stName ? "（" + stName + "）" : "")
        })
      + (demInlineVersionEditable(d)
        ? '<button class="dem-inline-menu dem-ver-edit" type="button" data-dem-inline-menu="version" data-dem-id="' + esc(d.id) +
          '" aria-haspopup="menu" aria-expanded="false" title="调整目标版本" aria-label="调整目标版本">' + icon("caretDown", 11) + '</button>'
        : "")
      + '</span>';
  }else if(verName){
    /* 拆分迁移留下的历史版本名没有可跳转的在册版本，按原值只读展示 */
    head = '<span class="dem-ver-head"><i class="dem-ver-dot is-mute" aria-hidden="true"></i><span class="dem-ver-name" title="' + esc(verName) + '">' + esc(verName) + '</span></span>';
  }else if(demInlineVersionEditable(d)){
    head = demInlineTrigger("version", d, '<span class="dem-inline-txt is-empty">未指定</span>', "调整目标版本");
  }else{
    head = '<span class="dem-ver-name muted">—</span>';
  }
  return '<span class="dem-ver-cell">' + head + note + '</span>';
}
/* 点开才出现选项：菜单项统一带「当前」标记，选中即保存；需要原因或版本的仍交给原弹窗 */
function demInlineMenu(anchor, title, items, onPick){
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "196px";
  menu.innerHTML = '<div class="menu-title">' + esc(title) + '</div>'
    + items.map(function(it){
        if(it.header) return '<div class="menu-sec fact-sec">' + it.header + '</div>';
        return '<button class="menu-item' + (it.sub ? " fact-sub" : "") + '" type="button" data-dem-inline-pick="' + esc(it.value) + '">'
          + it.html + (it.current ? '<span class="k">当前</span>' : '') + '</button>';
      }).join("");
  UI.openPop(menu, anchor, { align:"left", width:210, onClose:function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-dem-inline-pick]");
    if(!b) return;
    UI.closeAllPops();
    onPick(b.dataset.demInlinePick);
  });
  var first = menu.querySelector(".menu-item");
  if(first){ try{ first.focus({ preventScroll:true }); }catch(err){ /* noop */ } }
}
function openDemInlineMenu(btn){
  var d = findDemand(btn.dataset.demId);
  if(!d) return;
  var kind = btn.dataset.demInlineMenu;
  if(kind === "status") return openDemandStatusMenu(btn, d);
  if(kind === "version") return openDemandVersionMenu(btn, d);
  if(kind === "expectDate"){
    var cur = d.expectDate ? String(d.expectDate).substring(0, 10) : "";
    var r = btn.getBoundingClientRect();
    openDateAt({ left:r.left, top:r.bottom, bottom:r.bottom }, {
      value:cur,
      onPick:function(v){
        if((v || "") === cur) return;
        demQuickUpdate(btn, d, "expect-date", { expectDate:v || null },
          v ? ("期望交付已设为 " + v) : "已清空期望交付");
      }
    });
    return;
  }
  if(kind === "proposedDate"){
    var pcur = d.proposedDate ? String(d.proposedDate).substring(0, 10) : "";
    var pr = btn.getBoundingClientRect();
    openDateAt({ left:pr.left, top:pr.bottom, bottom:pr.bottom }, {
      value:pcur, max:iso(new Date()),
      onPick:function(v){
        if((v || "") === pcur) return;
        demPutRow(d, { proposedDate:v || null }, v ? ("业务提出日期已设为 " + v) : "已清空业务提出日期", btn);
      }
    });
    return;
  }
  if(kind === "priority"){
    var pri = d.priority || "P2";
    demInlineMenu(btn, "优先级", PRIORITIES.map(function(p){
      return { value:p, current:p === pri,
        html:'<span class="pdot ' + esc(p) + '" style="--p-c:' + esc(priColor(p)) + '"><i></i>' + esc(priName(p)) + '</span>' };
    }), function(p){
      if(p === pri) return;
      demQuickUpdate(btn, d, "priority", { priority:p }, "优先级已调整为 " + p);
    });
    return;
  }
  if(kind === "project"){
    /* 层级与筛选栏同口径：项目集标题 + 二级项目；当前项目可能已归档，保留在组内 */
    var items = [];
    projectGroups(demandMoveTargets(d.reqId)).forEach(function(g){
      items.push({ header: esc(g.set ? g.set.name : "未分组") });
      g.rows.forEach(function(req){
        items.push({ value:req.id, current:req.id === d.reqId, sub:true,
          html:esc(req.name) + (req.containerKind ? "（公共）" : "") + (req.archivedAt ? "（已归档）" : "") });
      });
    });
    demInlineMenu(btn, "所属项目", items, function(reqId){
      if(reqId === d.reqId) return;
      confirmDemandMove(d, reqId).then(function(ok){
        if(!ok) return;
        demQuickUpdate(btn, d, "move", { reqId:reqId }, "已移至「" + reqNameById(reqId) + "」");
      }).catch(function(ex){
        toast(ex && ex.message ? ex.message : "读取迁移范围失败", "bad");
      });
    });
    return;
  }
  if(kind === "reviewer"){
    demReviewerMenu(btn, d, function(next, name){
      demQuickUpdate(btn, d, "reviewer", { reviewerUserId:next || null },
        next ? ("评审人已指派给「" + name + "」") : "已清除评审人");
    });
    return;
  }
  if(kind === "category"){
    var curCat = d.categoryId || "";
    var cats = (rt.categoriesCache || []).filter(function(c){ return c.projectId === d.reqId; });
    demInlineMenu(btn, "分类", [{ value:"", current:!curCat, html:"未分类" }].concat(cats.map(function(c){
      return { value:c.id, current:c.id === curCat, html:esc(c.name) };
    })), function(next){
      if(next === curCat) return;
      demPutRow(d, { categoryId:next || null },
        next ? ("分类已改为「" + catNameById(next) + "」") : "已清除分类", btn);
    });
    return;
  }
  if(kind === "kind"){
    if(d.status !== "review"){ toast("已进入流转，需求类型由流转动作决定，不能再直接改", "warn"); return; }
    var curKind = demandKindName(d.itemKind);
    demInlineMenu(btn, "需求类型", dictOptions("demand_kind").map(function(o){
      return { value:o.value, current:o.value === curKind, html:esc(o.label) };
    }).concat([{ value:"__add__", html:"＋ 新增类型" }]), function(next){
      if(next === "__add__"){
        promptAddOption("demand_kind").then(function(name){
          if(name) demPutRow(d, { itemKind:name }, "需求类型已改为「" + name + "」", btn);
        }).catch(function(){ /* 失败提示已在候选模块内给出 */ });
        return;
      }
      if(next === curKind) return;
      demPutRow(d, { itemKind:next }, "需求类型已改为「" + next + "」", btn);
    });
    return;
  }
  if(kind === "wsjf"){
    openDemandWsjfEditor(btn, d, function(payload, msg){
      demQuickUpdate(btn, d, "wsjf", payload, msg);
    });
  }
}
function demVersionMenuMeta(v){
  var bits = [];
  var from = v.startDate ? String(v.startDate).substring(5, 10) : "";
  var to = v.targetDate ? String(v.targetDate).substring(5, 10) : "";
  if(from || to) bits.push("计划 " + (from || "未定") + " → " + (to || "未定"));
  var total = Number(v.taskCount) || 0;
  if(total) bits.push("工作项 " + (Number(v.doneCount) || 0) + "/" + total);
  return bits.join(" · ");
}
/* 列表里的版本菜单与排期弹窗同口径：名称之外给出状态、计划区间、进度与说明，并留一个详情出口 */
function demVersionMenuRowHTML(v, current, d){
  var meta = demVersionMenuMeta(v);
  return '<div class="plan-ver-row dem-ver-opt">'
    + '<button class="menu-item dem-ver-item" type="button" role="option" aria-selected="' + current + '" data-dem-ver="' + esc(v.id) + '">'
      + '<span class="dem-ver-opt-main">'
        + '<span class="dem-ver-opt-top"><span class="dem-ver-opt-name">' + esc(v.name) + '</span>'
          + versionStatusTagHTML(v.status) + versionSetChipHTML(v, d.reqId) + (current ? '<span class="k">当前</span>' : '') + '</span>'
        + (meta ? '<span class="dem-ver-opt-meta">' + esc(meta) + '</span>' : '')
        + (v.description ? '<span class="dem-ver-opt-desc" title="' + esc(v.description) + '">' + esc(v.description) + '</span>' : '')
      + '</span>'
    + '</button>'
    + '<button class="plan-ver-detail" type="button" data-dem-ver-detail="' + esc(v.id) + '" title="在新标签页查看版本详情" aria-label="查看版本详情">'
      + PLAN_VER_ICON_INFO + '<span>详情</span></button>'
  + '</div>';
}
/* 候选较多时才给搜索：先按名称、说明过滤，未指定始终留在列表顶部便于清除 */
function demVersionRowsHTML(d, usable, query){
  var q = (query || "").trim().toLowerCase();
  var list = q ? usable.filter(function(v){
    return String(v.name || "").toLowerCase().indexOf(q) !== -1
      || String(v.description || "").toLowerCase().indexOf(q) !== -1;
  }) : usable;
  return '<button class="menu-item" type="button" data-dem-ver="">未指定' + (!d.versionId ? '<span class="k">当前</span>' : '') + '</button>'
    + list.map(function(v){ return demVersionMenuRowHTML(v, v.id === d.versionId, d); }).join("")
    + (list.length ? "" : '<p class="foot-note dem-ver-empty" style="padding:8px 10px;margin:0">'
      + (q ? '没有匹配「' + esc(query.trim()) + '」的版本' : '该项目还没有可选版本') + '</p>');
}
/* ---------- 需求侧新建版本：支持项目集版本，并可依据现有版本推演后一键创建 ---------- */
function dvProjectById(id){
  var list = rt.reqList || [];
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i];
  return null;
}
function dvIsContainer(p){ return !!(p && p.containerKind); }
function dvCleanIso(s){
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "").trim());
  return m ? m[1] + "-" + m[2] + "-" + m[3] : "";
}
function dvIsoOf(dt){
  var m = dt.getMonth() + 1, d = dt.getDate();
  return dt.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d;
}
function dvParseDate(iso){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
function dvTodayIso(){ return dvIsoOf(new Date()); }
function dvAddDays(iso, n){
  var dt = dvParseDate(iso) || new Date();
  dt.setDate(dt.getDate() + n);
  return dvIsoOf(dt);
}
function dvSetContext(reqId){
  var setId = reqSetId(reqId);
  var projects = setId ? (rt.reqList || []).filter(function(p){
    return p && p.setId === setId && !p.archivedAt;
  }) : [];
  var deliverables = projects.filter(function(p){ return !dvIsContainer(p); });
  var writableDeliverables = deliverables.filter(function(p){ return canEditReq(p.id); });
  var selfDeliverable = deliverables.some(function(p){ return p.id === reqId; });
  return {
    reqId: reqId, setId: setId, setName: setId ? setNameById(setId) : "",
    projects: projects, deliverables: deliverables,
    writableDeliverables: writableDeliverables,
    canSet: !!setId && selfDeliverable && canEditReq(reqId) && writableDeliverables.length > 0
  };
}
function dvSetProjectOrder(ctx, id){
  for(var i = 0; i < ctx.projects.length; i++) if(ctx.projects[i].id === id) return i;
  return 999;
}
/* 版本归属推导与项目集版本页一致：可写容器优先 → 同仓库版本线主项目 → 仓库绑定项目 → 首个可交付项目 */
function dvHostCandidates(st){
  var ctx = st.ctx;
  var writable = ctx.projects.filter(function(p){ return canEditReq(p.id); });
  var byId = {}, out = [];
  writable.forEach(function(p){ byId[p.id] = p; });
  function add(id){
    var p = byId[id];
    if(!p) return;
    for(var i = 0; i < out.length; i++) if(out[i].id === p.id) return;
    out.push(p);
  }
  writable.filter(dvIsContainer).sort(function(a, b){
    return dvSetProjectOrder(ctx, a.id) - dvSetProjectOrder(ctx, b.id);
  }).forEach(function(p){ add(p.id); });
  var inSet = {};
  ctx.projects.forEach(function(p){ inSet[p.id] = 1; });
  var ids = [];
  ((st.unitIdx && st.unitIdx.units) || []).forEach(function(u){
    if((u.memberReqIds || []).some(function(id){ return inSet[id]; })) ids.push(u.mainReqId);
  });
  Object.keys((st.unitIdx && st.unitIdx.reposByReq) || {}).forEach(function(id){ ids.push(id); });
  ids.sort(function(a, b){ return dvSetProjectOrder(ctx, a) - dvSetProjectOrder(ctx, b); });
  ids.forEach(add);
  return out;
}
function dvDefaultHostId(st){
  var cands = dvHostCandidates(st);
  if(cands.length) return cands[0].id;
  if(st.ctx.writableDeliverables.length) return st.ctx.writableDeliverables[0].id;
  var wr = st.ctx.projects.filter(function(p){ return canEditReq(p.id); });
  return (wr[0] && wr[0].id) || st.ctx.reqId;
}
function dvInitCoverage(st){
  st.ctx.writableDeliverables.forEach(function(p){ st.cov[p.id] = true; });
  var owner = dvProjectById(st.hostId);
  if(owner && !dvIsContainer(owner)) st.cov[owner.id] = true;
  st.covInit = true;
}
function dvCoverageIds(st){
  var owner = dvProjectById(st.hostId);
  var ownerDeliverable = owner && !dvIsContainer(owner) ? owner.id : "";
  var out = [];
  st.ctx.writableDeliverables.forEach(function(p){
    if(st.cov[p.id] || p.id === st.d.reqId || p.id === ownerDeliverable) out.push(p.id);
  });
  return out;
}
function dvNamePool(st){
  if(st.mode === "set" && st.setNames && st.setNames.length) return st.setNames;
  return st.baseNames || [];
}
function dvApplySuggestion(st, syncDom){
  if(st.nameDirty) return;
  var next = suggestVersionName(dvNamePool(st), st.target);
  if(!next) return;
  st.names = next;
  if(syncDom && st.menu && document.body.contains(st.menu)){
    var el = st.menu.querySelector("#" + st.ns + "NewVerName");
    if(el) el.value = next;
  }
}
function dvEnsureUnits(st){
  if(st.unitIdx) return Promise.resolve(st.unitIdx);
  if(st.unitWait) return st.unitWait;
  st.unitWait = loadRepos().then(function(list){
    st.unitIdx = buildUnitIndex(rt.reqList || [], list || []);
  }).catch(function(){
    st.unitIdx = buildUnitIndex(rt.reqList || [], []);
  }).then(function(){
    st.unitWait = null;
    if(st.mode === "set"){
      var next = dvDefaultHostId(st);
      var hostChanged = next !== st.hostId && !st.hostPicked;
      if(hostChanged){
        st.hostId = next;
        var owner = dvProjectById(next);
        if(owner && !dvIsContainer(owner)) st.cov[owner.id] = true;
      }
      var shownCands = dvHostCandidates(st).length;
      if(hostChanged || shownCands !== st.hostShown) dvRenderFormIfOpen(st);
    }
    return st.unitIdx;
  });
  return st.unitWait;
}
function dvEnsureSetVersions(st){
  if(st.setVersions) return Promise.resolve(st.setVersions);
  if(st.setVersionsWait) return st.setVersionsWait;
  st.setVersionsWait = Promise.all(st.ctx.projects.map(function(p){
    return API.getAllPages("/api/versions", { reqId: p.id, includeCovering: 1 }).catch(function(){ return []; });
  })).then(function(lists){
    var seen = {}, out = [];
    lists.forEach(function(list){
      (list || []).forEach(function(v){
        if(!v || !v.id) return;
        if(seen[v.id]){
          if((!seen[v.id].coverageProjects || !seen[v.id].coverageProjects.length) && v.coverageProjects) seen[v.id].coverageProjects = v.coverageProjects;
          return;
        }
        seen[v.id] = v;
        out.push(v);
      });
    });
    var names = (st.baseNames || []).slice();
    out.forEach(function(v){
      if(v.name && names.indexOf(v.name) === -1) names.push(String(v.name));
    });
    st.setVersions = out;
    st.setNames = names;
    st.setVersionsWait = null;
    return out;
  }).catch(function(){
    st.setVersionsWait = null;
    st.setVersions = [];
    st.setNames = (st.baseNames || []).slice();
    return [];
  });
  return st.setVersionsWait;
}
function dvRenderFormIfOpen(st){
  if(!st || !st.menu || !document.body.contains(st.menu)) return;
  if(!st.menu.querySelector("#" + st.ns + "NewVerName")) return;
  dvRenderForm(st);
}
function dvFormHTML(st){
  var ns = st.ns, d = st.d, ctx = st.ctx;
  var html = '<div class="menu-title">新建版本</div>';
  if(ctx.canSet){
    html += '<div class="menu-field ver-new-range"><label class="menu-label">版本范围</label>'
      + '<div class="seg mini" role="group" aria-label="版本范围">'
        + '<button type="button" data-' + ns + '-new-mode="single" aria-pressed="' + (st.mode === "single" ? "true" : "false") + '"' + (st.busy || st.aiBusy ? " disabled" : "") + '>仅本项目</button>'
        + '<button type="button" data-' + ns + '-new-mode="set" aria-pressed="' + (st.mode === "set" ? "true" : "false") + '"' + (st.busy || st.aiBusy ? " disabled" : "") + '>项目集版本</button>'
      + '</div>'
      + '<p class="ver-new-hint">' + (st.mode === "set"
        ? "项目集版本：创建 1 条版本，可同时覆盖「" + esc(ctx.setName) + "」内多个项目；需求所在项目自动包含。"
        : "仅本项目：版本只属于「" + esc(reqNameById(d.reqId) || "当前项目") + "」。") + '</p>'
      + '</div>';
  }
  if(!ctx.canSet || st.mode === "single"){
    st.hostShown = 0;
    html += '<p class="ver-new-owner-line">所属项目：<b>' + esc(reqNameById(d.reqId) || "当前项目") + '</b></p>';
  } else {
    var owner = dvProjectById(st.hostId);
    var cands = dvHostCandidates(st);
    st.hostShown = cands.length;
    if(cands.length > 1){
      html += '<div class="menu-field"><label class="menu-label" for="' + ns + 'NewVerOwner">版本归属项目</label>'
        + '<select id="' + ns + 'NewVerOwner" class="mini-select ver-new-owner" data-' + ns + '-new-owner' + (st.busy || st.aiBusy ? " disabled" : "") + '>'
        + cands.map(function(p){
          return '<option value="' + esc(p.id) + '"' + (p.id === st.hostId ? " selected" : "") + '>' + esc(p.name) + (dvIsContainer(p) ? "（公共容器）" : "") + '</option>';
        }).join("")
        + '</select>'
        + '<p class="ver-new-hint">版本编号与发布记录记在归属项目名下，建好后不可更改。</p></div>';
    } else {
      html += '<p class="ver-new-owner-line">版本归属：<b>' + esc(owner ? owner.name : "—") + '</b>'
        + (owner ? ' <span class="tag ghost">' + (dvIsContainer(owner) ? "公共容器" : "主项目") + '</span>' : '')
        + ' · 建好后不可更改</p>';
    }
    html += dvCoverageHTML(st);
    html += '<div class="menu-field ver-new-ai-field">'
      + '<button class="btn sm soft ver-new-ai-btn" type="button" data-' + ns + '-new-ai' + (st.busy || st.aiBusy ? " disabled" : "") + ' title="依据集内现有版本的命名、目标日期与覆盖关系推演，创建失败时可在表单中调整">'
        + '<span aria-hidden="true">✦</span> ' + (st.aiBusy ? "正在推演并创建…" : "AI 一键推演创建") + '</button>'
      + '<p class="ver-new-hint">按「' + esc(ctx.setName) + '」现有版本的命名与目标日期节奏，自动推演归属、覆盖项目、名称与目标日期并直接创建。</p></div>';
  }
  html += '<div class="menu-field"><label class="menu-label" for="' + ns + 'NewVerName">版本名称（必填）</label>'
    + '<input class="input" id="' + ns + 'NewVerName" maxlength="40" placeholder="例如：1.4.0-r20261230" autocomplete="off" value="' + esc(st.names || "") + '" /></div>'
    + '<p class="menu-note">推荐按「版本号-r日期」命名，如 1.4.0-r20261230；r = Release，日期取目标日期。</p>'
    + '<div class="menu-field"><label class="menu-label" for="' + ns + 'NewVerTarget">目标日期（选填）</label>'
    + '<input class="input" id="' + ns + 'NewVerTarget" type="date" value="' + esc(st.target || "") + '" /></div>'
    + '<p class="menu-note plan-ver-err ver-new-err" data-' + ns + '-new-err' + (st.err ? "" : " hidden") + '>' + esc(st.err || "") + '</p>'
    + '<div class="menu-foot"><button class="btn sm" type="button" data-' + ns + '-new-back' + (st.busy || st.aiBusy ? " disabled" : "") + '>返回</button>'
    + '<button class="btn sm primary" type="button" data-' + ns + '-new-save' + (st.busy || st.aiBusy ? " disabled" : "") + '>' + (st.busy ? "创建中…" : "创建并选中") + '</button></div>';
  return html;
}
function dvCoverageHTML(st){
  var ns = st.ns, owner = dvProjectById(st.hostId);
  var ownerIsContainer = !owner || dvIsContainer(owner);
  var rows = st.ctx.deliverables.map(function(p){
    if(!canEditReq(p.id)){
      return '<label class="ver-new-cov-row is-readonly" title="你对该项目没有编辑权限，不能纳入覆盖范围">'
        + '<input type="checkbox" disabled />'
        + '<span class="ver-new-cov-name">' + esc(p.name) + '</span>'
        + '<span class="tag ghost">只读</span></label>';
    }
    var isSelf = p.id === st.d.reqId;
    var isMain = !ownerIsContainer && owner && p.id === owner.id;
    var locked = isSelf || isMain;
    var checked = locked || !!st.cov[p.id];
    return '<label class="ver-new-cov-row' + (locked ? " is-locked" : "") + '" title="' + esc(p.name) + '">'
      + '<input type="checkbox" data-' + ns + '-new-cov="' + esc(p.id) + '"' + (checked ? " checked" : "") + (locked || st.busy || st.aiBusy ? " disabled" : "") + ' />'
      + '<span class="ver-new-cov-name">' + esc(p.name) + '</span>'
      + (isMain ? '<span class="tag ghost">主项目</span>' : '')
      + (isSelf ? '<span class="tag ghost">需求所在项目</span>' : '')
      + '</label>';
  }).join("");
  var optional = st.ctx.writableDeliverables.some(function(p){
    return p.id !== st.d.reqId && (ownerIsContainer || !owner || p.id !== owner.id);
  });
  return '<div class="menu-field ver-new-cov-field">'
    + '<div class="ver-new-cov-head">'
      + '<label class="menu-label" style="margin:0">覆盖项目 <span class="ver-new-count" data-' + ns + '-new-count>' + dvCoverageIds(st).length + '</span></label>'
      + '<span class="ver-new-cov-acts">'
        + '<button class="link-btn" type="button" data-' + ns + '-new-all' + (st.busy || st.aiBusy ? " disabled" : "") + '>全选</button>'
        + (optional ? '<button class="link-btn" type="button" data-' + ns + '-new-none' + (st.busy || st.aiBusy ? " disabled" : "") + '>仅保留必选</button>' : '')
      + '</span>'
    + '</div>'
    + '<div class="ver-new-cov">' + (rows || '<div class="ver-new-cov-empty">项目集内没有可交付项目</div>') + '</div>'
    + '<p class="ver-new-hint">' + (ownerIsContainer ? "公共容器只承接版本，不作为交付项目；" : "主项目与需求所在项目自动包含；")
      + '其余默认全选，可取消不参与本次发布的项目。</p>'
    + '</div>';
}
function dvCreateForm(menu, ns, d, opts){
  opts = opts || {};
  var ctx = dvSetContext(d.reqId);
  var st = {
    menu: menu, ns: ns, d: d, ctx: ctx,
    mode: ctx.canSet ? "set" : "single",
    hostId: d.reqId,
    hostPicked: false,
    cov: {},
    covInit: false,
    names: "",
    nameDirty: false,
    target: "",
    err: "",
    busy: false,
    aiBusy: false,
    baseNames: (opts.allNames || []).slice(),
    setNames: null,
    setVersions: null,
    setVersionsWait: null,
    unitIdx: null,
    unitWait: null,
    preferredDate: opts.preferredDate || function(){ return d.plannedEnd || d.expectDate || ""; },
    onCreated: opts.onCreated || function(){},
    onBack: opts.onBack || function(){}
  };
  if(ctx.canSet){
    st.hostId = dvDefaultHostId(st);
    dvInitCoverage(st);
  }
  dvApplySuggestion(st, false);
  return st;
}
function dvBindSetData(st){
  if(!st || !st.ctx.canSet || st.mode !== "set") return;
  dvEnsureUnits(st);
  dvEnsureSetVersions(st).then(function(){
    if(st.mode === "set" && !st.nameDirty) dvApplySuggestion(st, true);
  });
}
function dvRenderForm(st){
  if(!st || !st.menu || !document.body.contains(st.menu)) return;
  st.menu.innerHTML = dvFormHTML(st);
}
function dvShowErr(st, msg, focusName){
  st.err = msg || "";
  var el = st.menu && st.menu.querySelector("[data-" + st.ns + "-new-err]");
  if(el){ el.hidden = !msg; el.textContent = msg || ""; }
  if(focusName){
    var nameEl = st.menu && st.menu.querySelector("#" + st.ns + "NewVerName");
    if(nameEl){ try{ nameEl.focus(); }catch(e){ /* noop */ } }
  }
}
function dvFormInput(st, e){
  if(!st || !st.menu) return;
  var t = e.target;
  if(!t) return;
  if(t.id === st.ns + "NewVerName"){
    st.names = t.value;
    st.nameDirty = true;
    return;
  }
  if(t.id === st.ns + "NewVerTarget"){
    st.target = t.value;
    if(!st.nameDirty){
      var next = suggestVersionName(dvNamePool(st), st.target);
      if(next){
        st.names = next;
        var nameEl = st.menu.querySelector("#" + st.ns + "NewVerName");
        if(nameEl) nameEl.value = next;
      }
    }
  }
}
function dvFormChange(st, e){
  if(!st || !st.menu) return;
  var ownerSel = e.target.closest("[data-" + st.ns + "-new-owner]");
  if(ownerSel){
    if(st.mode !== "set" || st.busy || st.aiBusy) return;
    st.hostId = ownerSel.value;
    st.hostPicked = true;
    var owner = dvProjectById(st.hostId);
    if(owner && !dvIsContainer(owner)) st.cov[owner.id] = true;
    st.err = "";
    dvRenderForm(st);
    return;
  }
  var covEl = e.target.closest("[data-" + st.ns + "-new-cov]");
  if(covEl){
    if(st.mode !== "set" || covEl.disabled || st.busy || st.aiBusy) return;
    st.cov[covEl.getAttribute("data-" + st.ns + "-new-cov")] = covEl.checked;
    var cnt = st.menu.querySelector("[data-" + st.ns + "-new-count]");
    if(cnt) cnt.textContent = String(dvCoverageIds(st).length);
  }
}
function dvHandleFormClick(st, e){
  if(!st) return false;
  var ns = st.ns;
  if(e.target.closest("[data-" + ns + "-new-back]")){
    if(!st.busy && !st.aiBusy) st.onBack();
    return true;
  }
  var modeBtn = e.target.closest("[data-" + ns + "-new-mode]");
  if(modeBtn){
    if(st.busy || st.aiBusy) return true;
    var next = modeBtn.getAttribute("data-" + ns + "-new-mode");
    if((next !== "single" && next !== "set") || next === st.mode) return true;
    st.mode = next;
    st.err = "";
    if(next === "set"){
      if(!st.covInit) dvInitCoverage(st);
      st.hostPicked = false;
      st.hostId = dvDefaultHostId(st);
      var owner = dvProjectById(st.hostId);
      if(owner && !dvIsContainer(owner)) st.cov[owner.id] = true;
      dvBindSetData(st);
    }
    dvApplySuggestion(st, false);
    dvRenderForm(st);
    return true;
  }
  if(e.target.closest("[data-" + ns + "-new-all]")){
    if(st.mode !== "set" || st.busy || st.aiBusy) return true;
    st.ctx.writableDeliverables.forEach(function(p){ st.cov[p.id] = true; });
    dvRenderForm(st);
    return true;
  }
  if(e.target.closest("[data-" + ns + "-new-none]")){
    if(st.mode !== "set" || st.busy || st.aiBusy) return true;
    st.ctx.writableDeliverables.forEach(function(p){ st.cov[p.id] = false; });
    var ownP = dvProjectById(st.hostId);
    if(ownP && !dvIsContainer(ownP)) st.cov[ownP.id] = true;
    dvRenderForm(st);
    return true;
  }
  if(e.target.closest("[data-" + ns + "-new-ai]")){
    if(!st.busy && !st.aiBusy) dvAiCreate(st);
    return true;
  }
  if(e.target.closest("[data-" + ns + "-new-save]")){
    if(!st.busy && !st.aiBusy) dvSubmitForm(st);
    return true;
  }
  return false;
}
function dvSubmitForm(st, aiDraft){
  if(!st || st.busy || st.aiBusy) return;
  var ns = st.ns, d = st.d, ctx = st.ctx;
  if(st.menu){
    var nameEl = st.menu.querySelector("#" + ns + "NewVerName");
    var targetEl = st.menu.querySelector("#" + ns + "NewVerTarget");
    if(nameEl) st.names = nameEl.value;
    if(targetEl) st.target = targetEl.value;
  }
  var name = String(st.names || "").trim();
  if(!name){ dvShowErr(st, "请填写版本名称", true); return; }
  var mode = ctx.canSet ? st.mode : "single";
  var hostId = mode === "set" ? st.hostId : d.reqId;
  if(mode === "set" && !hostId){ dvShowErr(st, "版本归属项目缺失，请返回后重试"); return; }
  var coverage = mode === "set" ? dvCoverageIds(st) : null;
  if(mode === "set" && !coverage.length){ dvShowErr(st, "请至少保留 1 个覆盖项目"); return; }
  st.err = "";
  st.busy = true;
  st.aiBusy = !!aiDraft;
  if(st.menu){
    st.menu.querySelectorAll("[data-" + ns + "-new-save], [data-" + ns + "-new-back], [data-" + ns + "-new-ai], [data-" + ns + "-new-mode], [data-" + ns + "-new-owner], [data-" + ns + "-new-cov]").forEach(function(el){
      el.disabled = true;
    });
    var saveBtn = st.menu.querySelector("[data-" + ns + "-new-save]");
    if(saveBtn) saveBtn.textContent = aiDraft ? "推演创建中…" : "创建中…";
    var aiBtn = st.menu.querySelector("[data-" + ns + "-new-ai]");
    if(aiBtn && aiDraft) aiBtn.innerHTML = '<span aria-hidden="true">✦</span> 正在推演并创建…';
  }
  var payload = {
    reqId: hostId, name: name, status: "planned",
    startDate: null, targetDate: st.target || null, description: null
  };
  if(mode === "set") payload.projectIds = coverage;
  API.post("/api/versions", payload).then(function(v){
    st.busy = false;
    st.aiBusy = false;
    v = v || {};
    if(!v.name) v.name = name;
    if(!v.reqId) v.reqId = hostId;
    if(st.onCreated) st.onCreated(v, {
      mode: mode, hostId: hostId, coverage: coverage || [],
      name: v.name, targetDate: st.target || null, ai: !!aiDraft, draft: aiDraft || null
    });
  }).catch(function(ex){
    st.busy = false;
    st.aiBusy = false;
    st.err = (ex && ex.message) || "新建版本失败";
    dvRenderForm(st);
    if(!String(st.names || "").trim()) dvShowErr(st, st.err, true);
  });
}
function dvAiCreate(st){
  if(!st || st.busy || st.aiBusy || st.mode !== "set" || !st.ctx.canSet) return;
  st.aiBusy = true;
  st.err = "";
  dvRenderForm(st);
  Promise.all([dvEnsureSetVersions(st), dvEnsureUnits(st)]).then(function(){
    if(!st.menu || !document.body.contains(st.menu)){
      st.aiBusy = false;
      return;
    }
    var draft = dvInferSetDraft(st);
    st.hostId = draft.hostId;
    st.hostPicked = true;
    st.cov = {};
    st.ctx.writableDeliverables.forEach(function(p){ st.cov[p.id] = false; });
    draft.coverage.forEach(function(id){ st.cov[id] = true; });
    st.covInit = true;
    st.names = draft.name;
    st.nameDirty = true;
    st.target = draft.targetDate || "";
    st.aiBusy = false;
    dvRenderForm(st);
    dvSubmitForm(st, draft);
  }).catch(function(ex){
    st.aiBusy = false;
    st.err = (ex && ex.message) || "AI 推演失败，请手动填写";
    dvRenderForm(st);
  });
}
function dvVersionTargetDates(versions){
  var seen = {}, out = [];
  (versions || []).forEach(function(v){
    if(!v || v.status === "closed" || v.status === "canceled") return;
    var dt = dvCleanIso(v.targetDate);
    if(dt && !seen[dt]){ seen[dt] = 1; out.push(dt); }
  });
  return out.sort();
}
function dvInferCadence(dates){
  var arr = dates || [], diffs = [];
  for(var i = Math.max(1, arr.length - 4); i < arr.length; i++){
    var a = dvParseDate(arr[i - 1]), b = dvParseDate(arr[i]);
    if(!a || !b) continue;
    var gap = Math.round((b - a) / 86400000);
    if(gap >= 3 && gap <= 90) diffs.push(gap);
  }
  if(!diffs.length) return 14;
  diffs.sort(function(x, y){ return x - y; });
  var med = diffs[Math.floor(diffs.length / 2)];
  return Math.max(7, Math.min(60, med));
}
function dvUniqueVersionName(names, base, token){
  var parts = String(base || "1.0.0").split(".");
  var major = Number(parts[0]) || 1, minor = Number(parts[1]) || 0, patch = Number(parts[2]) || 0;
  for(var i = 0; i < 100; i++){
    var cand = major + "." + (minor + i) + "." + patch + (token ? "-r" + token : "");
    if(names.indexOf(cand) === -1) return cand;
  }
  return major + "." + minor + ".0" + (token ? "-r" + token : "");
}
function dvInferSetDraft(st){
  var ctx = st.ctx, versions = st.setVersions || [];
  var names = st.setNames || (st.baseNames || []);
  var today = dvTodayIso();
  var pref = dvCleanIso(st.preferredDate());
  var target = "";
  if(pref && pref >= today){
    target = pref;
  } else {
    var dates = dvVersionTargetDates(versions);
    var cadence = dvInferCadence(dates);
    var upcoming = dates.filter(function(x){ return x >= today; });
    if(upcoming.length) target = dvAddDays(upcoming[upcoming.length - 1], cadence);
    else if(dates.length) target = dvAddDays(dates[dates.length - 1], cadence);
    else target = dvAddDays(today, 14);
  }
  var base = nextVersionBase(names);
  var token = versionDateToken(target);
  var name = dvUniqueVersionName(names, base, token);
  var hostId = dvDefaultHostId(st);
  var owner = dvProjectById(hostId);
  var writable = ctx.writableDeliverables.map(function(p){ return p.id; });
  var cov = writable.slice();
  var match = null;
  versions.forEach(function(v){
    if(!v || v.status === "released" || v.status === "closed" || v.status === "canceled") return;
    if(dvCleanIso(v.targetDate) !== target) return;
    var list = (v.coverageProjects || []).map(function(c){ return c.projectId; }).filter(function(id){
      return writable.indexOf(id) !== -1;
    });
    if(!list.length) return;
    if(!match || String(v.updatedAt || v.createdAt || "") > String(match.v.updatedAt || match.v.createdAt || "")) match = { v: v, list: list };
  });
  if(match) cov = match.list.slice();
  function add(id){
    if(id && writable.indexOf(id) !== -1 && cov.indexOf(id) === -1) cov.push(id);
  }
  add(st.d.reqId);
  if(owner && !dvIsContainer(owner)) add(owner.id);
  var ordered = [];
  ctx.writableDeliverables.forEach(function(p){
    if(cov.indexOf(p.id) !== -1) ordered.push(p.id);
  });
  return {
    name: name, targetDate: target, hostId: hostId, coverage: ordered,
    basis: {
      name: base ? "沿用集内版本号规则" : "集内没有可解析版本号，按 1.0.0 起编",
      date: pref && pref >= today ? "取自需求排期/期望日期" : "按集内现有版本的目标日期节奏推演",
      coverage: match ? "沿用同目标日期版本「" + match.v.name + "」的覆盖项目" : "默认覆盖集内可写项目"
    }
  };
}
function demVersionMenuListHTML(d, usable, query){
  var canNew = canEditReq(d.reqId);
  return '<div class="menu-title">目标版本</div>'
    + '<p class="menu-note">调整后需填写调期原因；关联任务的版本与日期保持不变。</p>'
    + (usable.length > 8 ? '<div class="menu-field dem-ver-search">' + icon("search", 13)
      + '<input class="input" type="search" data-dem-ver-search aria-label="搜索版本" placeholder="搜索版本名称或说明"'
      + ' value="' + esc(query || "") + '" autocomplete="off" /></div>' : '')
    + '<div data-dem-ver-list>' + demVersionRowsHTML(d, usable, query) + '</div>'
    + '<div class="menu-foot">'
      + (canNew ? '<button class="btn sm" type="button" data-dem-ver-new>' + icon("plus", 13) + '新建版本</button>' : '')
      + '<button class="btn sm" type="button" data-dem-ver-cancel>取消</button>'
    + '</div>';
}
/* 换 / 清目标版本与调期同规则：原因必填并写入需求时间线 */
function demSetTargetVersion(d, vid, onSaved, queue){
  UI.showPrompt({
    title:"调整目标版本",
    desc:(vid ? "目标版本将改为「" + versionName(vid) + "」" : "将清除目标版本") +
      "，关联任务的版本与日期保持不变。",
    label:"调期原因（必填）",
    required:true,
    maxLength:500,
    okText:"保存"
  }).then(function(note){
    if(note === null) return;
    if(!note.trim()){ toast("请填写调期原因", "warn"); return; }
    var save = function(){ return API.post("/api/demands/" + encodeURIComponent(d.id) + "/version", {
      revision: d.revision, versionId: vid, note: note.trim()
    }); };
    (queue || function(work){ return work(); })(save).then(function(res){
      toast(vid ? "目标版本已调整为「" + versionName(vid) + "」" : "已清除目标版本", "fs");
      refreshDemandsInline();
      if(onSaved) onSaved(res);
    }).catch(function(ex){
      toast(ex.message || "调整目标版本失败", "bad");
      if(ex.code === 409) refreshDemandsInline();
    });
  });
}
function openDemandVersionMenu(anchor, d, onSaved, queue){
  if(!anchor || !d) return;
  if(!demInlineVersionEditable(d)){ denySchedule(); return; }
  var menu = document.createElement("div");
  menu.className = "menu dem-ver-menu";
  menu.style.minWidth = "260px";
  menu.innerHTML = '<div class="menu-title">目标版本</div><div class="menu-field"><p class="foot-note" style="margin:0">加载中…</p></div>';
  UI.openPop(menu, anchor, { align:"left", width:320, onClose:function(){ menu.remove(); } });
  var usable = [], query = "", allNames = [], newForm = null;
  function showList(focusSearch){
    menu.innerHTML = demVersionMenuListHTML(d, usable, query);
    if(focusSearch){
      var searchEl = menu.querySelector("[data-dem-ver-search]");
      if(searchEl) searchEl.focus();
    }
  }
  function showLoadError(msg){
    var canNew = canEditReq(d.reqId);
    /* 加载失败不能只剩一行字：给重试与新建两个出口 */
    menu.innerHTML = '<div class="menu-title">目标版本</div>'
      + '<p class="foot-note" style="padding:8px 10px;margin:0;color:var(--danger-fg)">' + esc(msg || "版本加载失败") + '</p>'
      + '<div class="menu-foot">'
        + '<button class="btn sm" type="button" data-dem-ver-retry>重试</button>'
        + '<span style="flex:1 1 auto"></span>'
        + (canNew ? '<button class="btn sm" type="button" data-dem-ver-new>' + icon("plus", 13) + '新建版本</button>' : '')
        + '<button class="btn sm" type="button" data-dem-ver-cancel>取消</button>'
      + '</div>';
  }
  function loadMenu(){
    newForm = null;
    menu.innerHTML = '<div class="menu-title">目标版本</div><div class="menu-field"><p class="foot-note" style="margin:0">加载中…</p></div>';
    /* 包含覆盖该项目的集级版本：需求可排到跨项目的集级版本 */
    API.getAllPages("/api/versions", { reqId: d.reqId, includeCovering: 1 }).then(function(list){
      if(!document.body.contains(menu)) return;
      allNames = versionNamesOf(list || []);
      usable = (list || []).filter(function(v){
        return (v.status !== "released" && v.status !== "closed" && v.status !== "canceled") || v.id === d.versionId;
      });
      usable.forEach(function(v){ versionNames[v.id] = v.name; });
      menu.__versions = usable;
      showList(false);
    }).catch(function(ex){
      if(document.body.contains(menu)) showLoadError(ex.message);
    });
  }
  function openForm(){
    newForm = dvCreateForm(menu, "dem", d, {
      allNames: allNames,
      preferredDate: function(){ return d.plannedEnd || d.expectDate || ""; },
      onBack: function(){ newForm = null; showList(true); },
      onCreated: function(v, meta){
        versionNames[v.id] = v.name;
        if(usable && !usable.some(function(x){ return x.id === v.id; })) usable.push(v);
        UI.closeAllPops();
        var isSet = meta && meta.mode === "set";
        var label = isSet ? "项目集版本「" + v.name + "」（覆盖 " + (meta.coverage || []).length + " 个项目）" : "版本「" + v.name + "」";
        toast((meta && meta.ai ? "AI 已推演并创建" : "已新建") + label + "，填写调期原因后写入目标版本", "fs");
        demSetTargetVersion(d, v.id, onSaved, queue);
      }
    });
    menu.innerHTML = dvFormHTML(newForm);
    dvBindSetData(newForm);
    var nameInput = menu.querySelector("#demNewVerName");
    if(nameInput) nameInput.focus();
  }
  loadMenu();
  menu.addEventListener("input", function(e){
    if(newForm){ dvFormInput(newForm, e); return; }
    if(!e.target.closest("[data-dem-ver-search]")) return;
    query = e.target.value || "";
    var list = menu.querySelector("[data-dem-ver-list]");
    if(list) list.innerHTML = demVersionRowsHTML(d, usable, query);
  });
  menu.addEventListener("change", function(e){
    if(newForm) dvFormChange(newForm, e);
  });
  menu.addEventListener("click", function(e){
    if(newForm && dvHandleFormClick(newForm, e)) return;
    if(e.target.closest("[data-dem-ver-cancel]")){ UI.closeAllPops(); return; }
    if(e.target.closest("[data-dem-ver-retry]")){ loadMenu(); return; }
    var detail = e.target.closest("[data-dem-ver-detail]");
    if(detail){ openPlanVersionDetail(detail.getAttribute("data-dem-ver-detail")); return; }
    if(e.target.closest("[data-dem-ver-new]")){ openForm(); return; }
    var b = e.target.closest("[data-dem-ver]");
    if(!b) return;
    var vid = b.dataset.demVer || null;
    UI.closeAllPops();
    if(vid === (d.versionId || null)) return;
    demSetTargetVersion(d, vid, onSaved, queue);
  });
  menu.addEventListener("keydown", function(e){
    if(e.key !== "Enter") return;
    if(!e.target.closest("#demNewVerName, #demNewVerTarget")) return;
    if(!newForm || newForm.busy || newForm.aiBusy) return;
    e.preventDefault();
    dvSubmitForm(newForm);
  });
}
function demQuickUpdate(el, d, action, payload, okMsg, revert){
  el.disabled = true;
  payload.revision = d.revision;
  API.post("/api/demands/" + encodeURIComponent(d.id) + "/" + action, payload).then(function(){
    toast(okMsg, "fs");
    refreshDemandsInline();
  }).catch(function(ex){
    el.disabled = false;
    if(revert) revert();
    toast(ex.message || "修改失败", "bad");
    if(ex.code === 409) refreshDemandsInline();
  });
}
/* 分类 / 来源 / 业务提出日期走整单 PUT：列表行字段齐全，回填后只覆盖目标字段 */
function demPutRow(d, patch, okMsg, el, revert){
  if(el) el.disabled = true;
  var body = demandSaveBody(d);
  Object.keys(patch).forEach(function(k){ body[k] = patch[k]; });
  API.put("/api/demands/" + encodeURIComponent(d.id), body).then(function(){
    toast(okMsg, "fs");
    refreshDemandsInline();
  }).catch(function(ex){
    if(el) el.disabled = false;
    if(revert) revert();
    toast(ex.message || "修改失败", "bad");
    if(ex.code === 409) refreshDemandsInline();
  });
}
/* 换项目是整单迁移：先取服务端预览（随迁范围与不可回退的阻断项），再连续两道确认。
   第一道讲清权限、分类与统计口径的后果；第二道列出随迁和解除的关系。只有两道都确认才返回 true。 */
function confirmDemandMove(d, reqId){
  var targetName = reqNameById(reqId) || reqId;
  var srcName = reqNameById(d.reqId) || "原项目";
  return API.get("/api/demands/" + encodeURIComponent(d.id) + "/move-preview", { reqId:reqId }).then(function(pv){
    pv = pv || {};
    var blockers = (pv.blockers || []).filter(Boolean);
    if(blockers.length){
      return UI.showConfirm({
        title:"不能更换所属项目",
        msg:'「' + esc(d.title) + '」还有不能随迁的内容：<br>'
          + blockers.map(function(b){ return "· " + esc(b); }).join("<br>"),
        okText:"知道了", cancelText:"关闭", danger:true
      }).then(function(){ return false; });
    }
    return UI.showConfirm({
      title:"更换所属项目？",
      msg:'把「' + esc(d.title) + '」从「' + esc(srcName) + '」移到「' + esc(targetName) + '」。<br>'
        + '项目决定成员权限、分类与统计口径：迁移后没有目标项目权限的成员将看不到这条需求，'
        + '工作项与用例也会跟着换项目并重新取号。',
      okText:"继续", cancelText:"再想想", danger:false
    }).then(function(ok){
      if(!ok) return false;
      return UI.showConfirm({
        title:"确认级联迁移",
        msg:demandMoveDetailHTML(pv, d, targetName),
        okText:"确认迁移", cancelText:"取消", danger:true
      });
    });
  });
}
function demandMoveDetailHTML(pv, d, targetName){
  var rows = [];
  var tasks = Number(pv.tasks) || 0;
  if(tasks){
    var extra = [];
    if(pv.startedTasks) extra.push("已开工 " + pv.startedTasks + " 项");
    if(pv.trashedTasks) extra.push("回收站 " + pv.trashedTasks + " 项");
    rows.push("工作项 " + tasks + " 项" + (extra.length ? "（" + extra.join("、") + "）" : "")
      + "：按目标项目重新取号；版本绑定、原项目用例关联与不属于目标项目的分类会解除");
  }
  if(pv.cases){
    rows.push("用例 " + pv.cases + " 条：按目标项目重新取号"
      + (pv.planLinks ? "，并从原项目测试计划移出 " + pv.planLinks + " 处圈选" : ""));
  }
  if(pv.versionName){
    rows.push("原排期（版本「" + pv.versionName + "」）不属于目标项目，将一并撤销");
  }
  var stays = [];
  if(pv.docLinks) stays.push("关联文档 " + pv.docLinks + " 份");
  if(pv.releases) stays.push("历史发布记录 " + pv.releases + " 条");
  return '将要迁移到「' + esc(targetName) + '」：<br>'
    + (rows.length ? rows.map(function(r){ return "· " + esc(r); }).join("<br>") : "· 没有工作项或用例随迁")
    + (stays.length ? "<br><br>留在原项目（只解除引用）：" + esc(stays.join("、")) : "")
    + "<br><br>迁移立即生效，不能一键撤回。";
}
/* ---------- 列表智能视图（预置 Tab + 自定义视图，参考任务列表） ---------- */

var DEM_PRESETS = [["all","全部需求"],["review","待评审"],["pass","已通过"],["plan","已排期"],["done","已完成"],["closed","已关闭"]];
var DEM_GROUPS = ["none","status","priority","set","project","kind"];
var DEM_SORTS = ["default","rank","priority","expect","wsjf","created"];
var DEM_GROUP_LABELS = { none:"不分组", status:"按状态", priority:"按优先级", set:"按项目集", project:"按项目", kind:"按类型" };
var DEM_SORT_LABELS = { default:"默认排序", rank:"手动排序", priority:"按优先级", expect:"按期望交付", wsjf:"按 WSJF", created:"按提交时间" };
/* 看板默认排序等价于手动顺序（sort_rank 未排过时回落优先级/创建时间），整列排序下推服务端 */
function demBoardServerSort(){
  return demSmart.sort === "default" ? "rank" : demSmart.sort;
}
var DEM_STATE_KEY = "ds.demandView.v2";
var demSmart = { current:"all", preset:"all", group:"kind", subgroup:"none", sort:"default", sortDir:"asc", stage:"all", statuses:[], pris:[], kinds:[], cats:[], creators:[], reqs:[], boardReq:"", q:"", watching:false, collapsed:{} };
/* 各状态条数由服务端聚合（忽略状态条件，其余筛选生效），列表/甘特首屏与翻页时更新 */
var demStatusCounts = null;
function normalizeDemPreset(value){
  return value === "rej" || value === "canceled" || value === "cancelled" ? "closed" : value;
}
function normalizeDemStage(value){
  if(value === "all") return "all";
  return DELIVERY_STAGES.some(function(s){ return s[0] === value; }) ? value : "all";
}
function demStatusKeys(){
  return COLS.map(function(c){ return c[0]; });
}
/* 多状态与页签互斥：页签是单状态视图，选中多状态后页签回到「全部需求」 */
function demEffectiveStatuses(){
  if(demSmart.preset !== "all") return [demSmart.preset];
  return demSmart.statuses;
}
function normalizeDemStatuses(list){
  var keys = demStatusKeys(), out = [];
  (list || []).forEach(function(s){
    s = normalizeDemPreset(String(s));
    if(keys.indexOf(s) !== -1 && out.indexOf(s) === -1) out.push(s);
  });
  return out.length >= keys.length ? [] : out;
}
/* 面板里勾/取消状态：页签是单状态视图，一旦改成多选就回到「全部需求」 */
function toggleDemStatusFilter(key){
  if(demStatusKeys().indexOf(key) === -1) return;
  var sel = demEffectiveStatuses().slice();
  var i = sel.indexOf(key);
  if(i === -1) sel.push(key); else sel.splice(i, 1);
  var wasPreset = demSmart.preset;
  if(wasPreset !== "all"){
    demSmart.preset = "all";
    if(demSmart.current === wasPreset) demSmart.current = "all";
  }
  demSmart.statuses = normalizeDemStatuses(sel);
}
var demSmartBar = null, demTabsBox = null, demSearchInput = null, demQTimer = null;
var demFilterTimer = null, demFilterPopEl = null;

function demBaseRows(){
  /* 列表模式的筛选已下推服务端：本地只渲染已加载页，避免分页后二次过滤导致条数对不上 */
  if(demandServerFiltered) return demands;
  var statuses = demEffectiveStatuses();
  return demands.filter(function(d){
    if(statuses.length && statuses.indexOf(d.status) === -1) return false;
    if(demSmart.stage !== "all"){
      var stage = (d.status === "plan" || d.status === "done" || d.status === "pass") ? (d.deliveryStage || "") : "";
      if(stage !== demSmart.stage) return false;
    }
    if(demSmart.pris.length && demSmart.pris.indexOf(d.priority || "P2") === -1) return false;
    if(demSmart.kinds.length && demSmart.kinds.indexOf(demandKindName(d.itemKind)) === -1) return false;
    if(demSmart.cats.length && demSmart.cats.indexOf(d.categoryId || "") === -1) return false;
    if(demSmart.creators.length && !demCreatorFilterHit(d)) return false;
    if(demSmart.reqs.length && demSmart.reqs.indexOf(d.reqId) === -1) return false;
    if(demSmart.q){
      var hay = ((d.title || "") + "\n" + (d.description || "") + "\n" + (d.source || "") + "\n" + catNameById(d.categoryId)).toLowerCase();
      if(hay.indexOf(demSmart.q.toLowerCase()) === -1) return false;
    }
    return true;
  });
}
function demCompare(a, b){
  var dir = demSmart.sortDir === "desc" ? "desc" : "asc";
  /* 手动顺序：已排过序（>0）在前，其余回落到默认顺序；倒序只翻转已排序项 */
  if(demSmart.sort === "rank"){
    var ra = Number(a.sortRank) || 0, rb = Number(b.sortRank) || 0;
    if(ra && rb) return dir === "desc" ? rb - ra : ra - rb;
    if(ra) return -1;
    if(rb) return 1;
    return demCompareDefault(a, b);
  }
  if(demSmart.sort === "priority"){
    var pr = priRank(a.priority) - priRank(b.priority);
    return (dir === "desc" ? -pr : pr) || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  }
  if(demSmart.sort === "expect") return demSortValCmp(a.expectDate, b.expectDate, dir);
  if(demSmart.sort === "wsjf") return demSortValCmp(a.wsjfScore, b.wsjfScore, dir);
  if(demSmart.sort === "created") return demSortValCmp(a.createdAt, b.createdAt, dir);
  return demCompareDefault(a, b);
}
/* 空值任何方向都排最后；数字按大小、其余按本地化字符串比较 */
function demSortValCmp(x, y, dir){
  var xe = x === null || x === undefined || x === "", ye = y === null || y === undefined || y === "";
  if(xe || ye) return xe && ye ? 0 : (xe ? 1 : -1);
  var r = (typeof x === "number" && typeof y === "number")
    ? x - y : String(x).localeCompare(String(y));
  return dir === "desc" ? -r : r;
}
function demCompareDefault(a, b){
  return (STATUS_ORDER[a.status] === undefined ? 9 : STATUS_ORDER[a.status]) - (STATUS_ORDER[b.status] === undefined ? 9 : STATUS_ORDER[b.status])
    || priRank(a.priority) - priRank(b.priority)
    || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
}
function demSorted(rows){
  /* 服务端已按所选排序返回，翻页追加后仍保持全局顺序 */
  if(demandServerFiltered) return rows.slice();
  return rows.slice().sort(demCompare);
}
function demSetIdOfReq(reqId){
  for(var i = 0; i < rt.reqList.length; i++) if(rt.reqList[i].id === reqId) return rt.reqList[i].setId || "";
  return "";
}
function demGroupInfoBy(d, dim){
  if(dim === "status") return {key:d.status, label:statusName(d.status)};
  if(dim === "priority") return {key:d.priority || "P2", label:priName(d.priority || "P2")};
  if(dim === "set"){
    var setId = demSetIdOfReq(d.reqId);
    return {key:setId || "__none", label:setNameById(setId) || "未归组"};
  }
  if(dim === "project") return {key:d.reqId || "__none", label:d.reqId ? (reqNameById(d.reqId) || "未归类") : "未归类"};
  if(dim === "kind") return {key:demandKindName(d.itemKind), label:demandKindName(d.itemKind)};
  return null;
}
/* 二级维度不能与一级重复；一级不分组时二级无意义 */
function demSubDim(){
  return (demSmart.group === "none" || demSmart.subgroup === "none" || demSmart.subgroup === demSmart.group)
    ? "none" : demSmart.subgroup;
}
function demGroupCompare(dim){
  if(dim === "status")
    return function(a, b){
      return (STATUS_ORDER[a.key] === undefined ? 9 : STATUS_ORDER[a.key]) - (STATUS_ORDER[b.key] === undefined ? 9 : STATUS_ORDER[b.key]);
    };
  if(dim === "priority") return function(a, b){ return priRank(a.key) - priRank(b.key); };
  if(dim === "set"){
    return function(a, b){
      var order = {};
      (rt.projectSets || []).forEach(function(s, i){ order[s.id] = Number(s.sortOrder) || i; });
      var ai = order[a.key] === undefined ? 9999 : order[a.key];
      var bi = order[b.key] === undefined ? 9999 : order[b.key];
      return ai - bi || a.label.localeCompare(b.label, "zh-CN");
    };
  }
  return function(a, b){ return a.label.localeCompare(b.label, "zh-CN"); };
}
function demGroups(rowsSource){
  if(demSmart.group === "none") return [];
  var subDim = demSubDim();
  var groups = [];
  (rowsSource || demBaseRows()).forEach(function(d){
    var info = demGroupInfoBy(d, demSmart.group), group = null;
    for(var i = 0; i < groups.length; i++) if(groups[i].key === info.key){ group = groups[i]; break; }
    if(!group){ group = {key:info.key, label:info.label, rows:[], subs:[]}; groups.push(group); }
    group.rows.push(d);
    if(subDim !== "none"){
      var sinfo = demGroupInfoBy(d, subDim), sub = null;
      for(var j = 0; j < group.subs.length; j++) if(group.subs[j].key === sinfo.key){ sub = group.subs[j]; break; }
      if(!sub){ sub = {key:sinfo.key, label:sinfo.label, rows:[]}; group.subs.push(sub); }
      sub.rows.push(d);
    }
  });
  groups.forEach(function(g){
    g.rows = demSorted(g.rows);
    g.subs.forEach(function(s){ s.rows = demSorted(s.rows); });
    g.subs.sort(demGroupCompare(subDim));
  });
  groups.sort(demGroupCompare(demSmart.group));
  return groups;
}
function demViewRows(rowsSource){
  var base = rowsSource || demBaseRows();
  if(demSmart.group === "none") return demSorted(base);
  return demGroups(base).reduce(function(all, g){ return all.concat(g.rows); }, []);
}
function demFilterCount(){
  return demSmart.statuses.length + demSmart.pris.length + demSmart.kinds.length + demSmart.cats.length + demSmart.creators.length + demSmart.reqs.length + (demSmart.stage !== "all" ? 1 : 0) + (demSmart.q ? 1 : 0);
}
/* ---------- 看板紧凑搜索/筛选（聚焦项目搜该项目，「全部项目」搜整个空间；条件与列表共用） ---------- */
function demBoardFilterCount(){
  return demSmart.pris.length + demSmart.kinds.length + demSmart.cats.length + demSmart.creators.length;
}
function demBoardHasCond(){
  return demBoardFilterCount() > 0 || !!demSmart.q || !!demSmart.watching;
}
/* 页头按原型 p-demands 收敛：计数进 H1 胶囊（全页只一处），副标题写定位，
   主操作固定为「导出 + 新建需求」；工作页有自己的标题与返回，不叠加页头动作 */
function syncDemandsPageHead(){
  if(activeView !== "demands") return;
  var pill = $("pagePill");
  var total = demandBoard ? Number(demandBoard.totalAll || 0) : Number(demandTotal || 0);
  var matched = demandBoard && demandBoard.counts ? Number(demandBoard.counts.all || 0) : total;
  if(pill){
    if(demRecycle.active){
      pill.hidden = !demRecycle.total;
      pill.textContent = demRecycle.total + " 条";
    }else if(!demWork.active && total){
      pill.hidden = false;
      pill.textContent = (demBoardHasCond() || demandServerFiltered) && matched !== total
        ? "匹配 " + matched + " / " + total
        : total + " 条";
    }else{
      pill.hidden = true;
      pill.textContent = "";
    }
  }
  var sub = $("pageSub");
  if(sub){
    sub.textContent = ((rt.currentWs && rt.currentWs.name) ? rt.currentWs.name + " / " : "")
      + (demRecycle.active ? "需求池 · 回收站" : "需求池");
  }
  var acts = $("pageActions");
  if(acts){
    /* 手机档位 pagehead 折叠为零高，页级按钮会从标题下方溢出被工具条裁切；
       创建入口继续走右下 FAB（#btnNew），与全站手机口径一致；回收站页内自带返回 */
    if(demRecycle.active || demWork.active || isMobile()){
      acts.hidden = true;
      acts.innerHTML = "";
      acts.__demActs = "";
    }else{
      var mode = listPrefs.viewMode("demand-pool");
      /* 看板聚焦到只读项目时不显示新建；列表/甘特为全空间，只要有一个可写项目即可 */
      var canNew = writableReqs().length > 0
        && (mode !== "board" || (!rt.demandReqId || canEditReq(rt.demandReqId)));
      var html = '<button class="btn" type="button" data-dem-head-export>' + icon("download", 14) + '导出</button>'
        + (canNew ? '<button class="btn primary" type="button" data-dem-head-new>' + icon("plus", 15) + '新建需求</button>' : "");
      /* 路由切走会清空 innerHTML 但保留 dataset：这里用 firstChild 兜底重写 */
      if(acts.__demActs !== html || !acts.firstChild){
        acts.__demActs = html;
        acts.innerHTML = html;
      }
      acts.hidden = false;
    }
  }
  var nw = $("newWrap");
  /* 看板/列表/甘特桌面用页头「新建需求」；手机保留右下 FAB；
     工作页没有页级动作，桌面继续挂通用「新建」菜单，避免整页没有创建入口 */
  if(nw) nw.hidden = demRecycle.active || (!isMobile() && !demWork.active);
}
function syncDemBoard(){
  if(!demBoardBar) return;
  var mode = listPrefs.viewMode("demand-pool");
  demBoardBar.hidden = demWork.active || mode !== "board";
  if(demBoardInput){
    demBoardInput.placeholder = rt.demandReqId ? "搜索本项目需求…" : "搜索全部项目需求…";
    if(demBoardInput.value !== demSmart.q) demBoardInput.value = demSmart.q;
  }
  var fc = demBoardBar.querySelector("[data-demb-fcount]");
  if(fc){ var n = demBoardFilterCount(); fc.hidden = n === 0; fc.textContent = n; }
  var clr = demBoardBar.querySelector("[data-demb-clear]");
  if(clr) clr.hidden = !demBoardHasCond();
  var stageSel = demBoardBar.querySelector("[data-demb-stage]");
  if(stageSel){
    stageSel.innerHTML = demBoardStageOptionsHTML();
    stageSel.value = demBoardStage;
    stageSel.classList.toggle("active", demBoardStage !== "all");
  }
  /* 作用范围只在项目下拉表达，工具条里不再重复；条数由页头 meta 给 */
}
function renderDemTabs(){
  if(!demTabsBox) return;
  var html = DEM_PRESETS.map(function(p){
    var on = demSmart.current === p[0];
    return '<button class="smart-view-tab' + (on ? ' on' : '') + '" type="button" role="tab" aria-selected="' + on + '" data-dem-preset="' + p[0] + '">' + p[1] + '</button>';
  }).join("");
  html += savedViewsFor("demand").map(function(v){
    var id = String(v.id), on = demSmart.current === id;
    return '<span class="smart-view-custom">' +
      '<button class="smart-view-tab' + (on ? ' on' : '') + '" type="button" role="tab" aria-selected="' + on + '" data-dem-view="' + esc(id) + '" title="应用视图：' + esc(v.name) + '">' + esc(v.name) + '</button>' +
      '<button class="smart-view-del" type="button" data-dem-view-del="' + esc(id) + '" title="删除视图" aria-label="删除视图：' + esc(v.name) + '">' + icon("close", 11) + '</button></span>';
  }).join("");
  /* 保存视图属于「视图」本身，跟页签同排右对齐；工具行只留筛选、显示与导出 */
  html += '<span class="smart-view-spacer"></span>' +
    '<button class="btn sm ghost smart-view-save" type="button" data-dem-save>＋ 保存视图</button>';
  demTabsBox.innerHTML = html;
}
/* 输入框里的值必须与应用状态一致：没有搜索词时清掉浏览器回填的残留 */
function reconcileDemSearchInputs(){
  if(demSmart.q) return;
  [demSearchInput, demBoardInput].forEach(function(el){
    if(el && el.value && el !== document.activeElement) el.value = "";
  });
}
window.addEventListener("pageshow", reconcileDemSearchInputs);
window.addEventListener("focus", reconcileDemSearchInputs);
var demSearchWatch = setInterval(reconcileDemSearchInputs, 1000);
setTimeout(function(){ clearInterval(demSearchWatch); }, 30000);
function syncDemControls(){
  if(demSmartBar){
    var g = demSmartBar.querySelector("[data-dem-group]");
    if(g) g.value = demSmart.group;
    var sg = demSmartBar.querySelector("[data-dem-subgroup]");
    if(sg){ sg.value = demSmart.subgroup; sg.disabled = demSmart.group === "none"; }
    var s = demSmartBar.querySelector("[data-dem-sort]");
    if(s) s.value = demSmart.sort;
    var sd = demSmartBar.querySelector("[data-dem-sortdir]");
    if(sd){
      sd.hidden = demSmart.sort === "default";
      sd.textContent = demSmart.sortDir === "desc" ? "↓" : "↑";
      sd.title = demSmart.sortDir === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序";
    }
    if(demSearchInput) demSearchInput.value = demSmart.q;
    var fc = demSmartBar.querySelector("[data-dem-fcount]");
    if(fc){ var n = demFilterCount(); fc.hidden = n === 0; fc.textContent = n; }
    var wf = demSmartBar.querySelector("[data-dem-watching]");
    if(wf){ wf.classList.toggle("is-on", !!demSmart.watching); wf.setAttribute("aria-pressed", demSmart.watching ? "true" : "false"); }
  }
  if(demBoardBar){
    var bg = demBoardBar.querySelector("[data-demb-group]");
    if(bg) bg.value = demSmart.group;
    var bsg = demBoardBar.querySelector("[data-demb-subgroup]");
    if(bsg){ bsg.value = demSmart.subgroup; bsg.disabled = demSmart.group === "none"; }
    var bs = demBoardBar.querySelector("[data-demb-sort]");
    if(bs) bs.value = demSmart.sort;
    var bsd = demBoardBar.querySelector("[data-demb-sortdir]");
    if(bsd){
      bsd.hidden = demSmart.sort === "default";
      bsd.textContent = demSmart.sortDir === "desc" ? "↓" : "↑";
      bsd.title = demSmart.sortDir === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序";
    }
    var echo = demBoardBar.querySelector("[data-demb-echo]");
    if(echo) echo.textContent = DEM_GROUP_LABELS[demSmart.group] || "不分组";
    var bfc = demBoardBar.querySelector("[data-demb-fcount]");
    if(bfc){ var bn = demBoardFilterCount(); bfc.hidden = bn === 0; bfc.textContent = bn; }
    var bwf = demBoardBar.querySelector("[data-dem-watching]");
    if(bwf){ bwf.classList.toggle("is-on", !!demSmart.watching); bwf.setAttribute("aria-pressed", demSmart.watching ? "true" : "false"); }
  }
  renderDemTabs();
  renderDemActiveBar();
}
function clearDemSearchInputs(){
  if(demSearchInput) demSearchInput.value = "";
  if(demBoardInput) demBoardInput.value = "";
}
function demActiveChipHTML(dim, value, text, label){
  return '<span class="chip chip-split dem-af-chip" aria-pressed="true">'
    + '<button class="chip-main" type="button" data-dem-af-edit title="修改筛选">' + esc(text) + '</button>'
    + '<button class="chip-x" type="button" data-dem-af-remove="' + dim + '"'
    + (value ? ' data-dem-afv="' + esc(value) + '"' : "")
    + ' title="移除该条件" aria-label="移除' + esc(label) + '">' + icon("close", 11) + '</button></span>';
}
/* 工具条常驻「已选条件」：关掉筛选面板后仍能看到并逐条移除 */
function renderDemActiveBar(){
  if(!demSmartBar) return;
  var box = demSmartBar.querySelector("[data-dem-active-filters]");
  if(!box) return;
  var chips = [];
  demSmart.statuses.forEach(function(s){ chips.push(demActiveChipHTML("statuses", s, "状态 " + statusName(s), "状态" + statusName(s))); });
  if(demSmart.stage !== "all") chips.push(demActiveChipHTML("stage", demSmart.stage, "交付阶段 " + deliveryStageName(demSmart.stage), "交付阶段" + deliveryStageName(demSmart.stage)));
  demSmart.pris.forEach(function(p){ chips.push(demActiveChipHTML("pris", p, "优先级 " + priName(p), "优先级" + priName(p))); });
  demSmart.kinds.forEach(function(k){ chips.push(demActiveChipHTML("kinds", k, "类型 " + k, "类型" + k)); });
  demSmart.reqs.forEach(function(id){
    var n = reqNameById(id) || id;
    chips.push(demActiveChipHTML("reqs", id, "项目 " + n, "项目" + n));
  });
  demSmart.cats.forEach(function(id){
    var n = catNameById(id) || "未命名分类";
    chips.push(demActiveChipHTML("cats", id, "分类 " + n, "分类" + n));
  });
  var creatorLabels = demCreatorLabelsFromRows();
  demSmart.creators.forEach(function(id){
    var n = demFilterCreatorName(id, creatorLabels);
    chips.push(demActiveChipHTML("creators", id, "提出人 " + n, "提出人" + n));
  });
  if(demSmart.q) chips.push(demActiveChipHTML("q", "", "搜索 “" + demSmart.q + "”", "搜索条件"));
  if(demSmart.watching) chips.push(demActiveChipHTML("watching", "1", "我关注的", "关注筛选"));
  box.querySelector(".dem-af-chips").innerHTML = chips.join("");
  box.hidden = !chips.length || demWork.active || listPrefs.viewMode("demand-pool") === "board";
}
function removeDemActiveCondition(dim, value){
  if(dim === "q"){
    demSmart.q = "";
    clearDemSearchInputs();
  }else if(dim === "watching"){
    demSmart.watching = false;
  }else if(dim === "stage"){
    demSmart.stage = "all";
  }else{
    var arr = demSmart[dim];
    if(!arr) return;
    var i = arr.indexOf(value);
    if(i === -1) return;
    arr.splice(i, 1);
    if(dim === "statuses") demSmart.statuses = normalizeDemStatuses(demSmart.statuses);
    /* 分类依赖单个项目：移除项目后不再唯一就一并清掉 */
    if(dim === "reqs" && demSmart.cats.length && demSmart.reqs.length !== 1) demSmart.cats = [];
  }
  demStateChanged();
}
function saveDemState(){
  var ws = rt.currentWs && rt.currentWs.id;
  var user = rt.currentUser && rt.currentUser.id;
  if(!ws || !user) return;
  try{
    localStorage.setItem(DEM_STATE_KEY, JSON.stringify({
      userId: user,
      wsId: ws,
      view: {
        current: demSmart.current, preset: demSmart.preset, group: demSmart.group, subgroup: demSmart.subgroup, sort: demSmart.sort, sortDir: demSmart.sortDir,
        /* 关键词属于临时查询上下文，不跨会话恢复 */
        stage: demSmart.stage,
        statuses: demSmart.statuses.slice(),
        pris: demSmart.pris.slice(), kinds: demSmart.kinds.slice(),
        cats: demSmart.cats.slice(), creators: demSmart.creators.slice(), reqs: demSmart.reqs.slice(), boardReq: demSmart.boardReq || "", boardStage: demBoardStage,
        watching: !!demSmart.watching,
        gantt: { scale: demGantt.scale, rangeMode: demGantt.rangeMode, zoomDayW: demGantt.zoomDayW }
      }
    }));
  }catch(e){ /* 隐私模式/受限环境忽略 */ }
}
function demStrArr(v){
  if(!Array.isArray(v)) return [];
  return v.filter(function(x){ return typeof x === "string"; });
}
function restoreDemState(){
  /* 工作区切换后旧区间的像素位置/锚点月份不可复用 */
  function resetGanttTransient(){
    demGantt.anchorMonth = null;
    demGantt.range = null;
    demGantt.scrolled = false;
    demGantt.scrollLeft = 0;
    demGantt.notice = "";
  }
  if(!rt.currentWs || !rt.currentUser){ resetGanttTransient(); return; }
  /* v1 只按空间存，可能混入其他账号的筛选；升级后直接清掉，不再恢复 */
  try{ localStorage.removeItem("ds.demandView.v1"); }catch(e){ /* 受限环境忽略 */ }
  var snap;
  try{ snap = JSON.parse(localStorage.getItem(DEM_STATE_KEY) || "null"); }
  catch(e){ resetGanttTransient(); return; }
  if(!snap || snap.userId !== rt.currentUser.id || snap.wsId !== rt.currentWs.id || !snap.view){
    resetGanttTransient();
    return;
  }
  var v = snap.view;
  var preset = normalizeDemPreset(v.preset);
  demSmart.current = typeof v.current === "string" ? v.current : "all";
  demSmart.preset = DEM_PRESETS.some(function(p){ return p[0] === preset; }) ? preset : "all";
  demSmart.group = DEM_GROUPS.indexOf(v.group) !== -1 ? v.group : "none";
  demSmart.subgroup = (demSmart.group !== "none" && DEM_GROUPS.indexOf(v.subgroup) !== -1 && v.subgroup !== demSmart.group) ? v.subgroup : "none";
  demSmart.sort = DEM_SORTS.indexOf(v.sort) !== -1 ? v.sort : "default";
  demSmart.sortDir = v.sortDir === "desc" ? "desc" : (v.sortDir === "asc" ? "asc" : demDefaultSortDir(demSmart.sort));
  demSmart.stage = normalizeDemStage(v.stage);
  demSmart.statuses = demSmart.preset === "all" ? normalizeDemStatuses(demStrArr(v.statuses)) : [];
  demSmart.pris = demStrArr(v.pris);
  demSmart.kinds = demStrArr(v.kinds);
  demSmart.cats = demStrArr(v.cats);
  demSmart.creators = demStrArr(v.creators);
  demSmart.reqs = demStrArr(v.reqs);
  demSmart.boardReq = typeof v.boardReq === "string" ? v.boardReq : "";
  demSmart.watching = !!v.watching;
  /* 旧快照里的关键词不再恢复，避免登录/刷新后搜索框自动出现上次的词 */
  demSmart.q = "";
  demBoardStage = v.boardStage === "all" || DELIVERY_STAGES.some(function(s){ return s[0] === v.boardStage; }) ? (v.boardStage || "all") : "all";
  if(v.gantt && typeof v.gantt === "object"){
    if(["day", "week", "month"].indexOf(v.gantt.scale) !== -1) demGantt.scale = v.gantt.scale;
    if(["auto", "month"].indexOf(v.gantt.rangeMode) !== -1) demGantt.rangeMode = v.gantt.rangeMode;
    if([20, 28, 40].indexOf(v.gantt.zoomDayW) !== -1) demGantt.zoomDayW = v.gantt.zoomDayW;
  }
  resetGanttTransient();
}
function toggleDemWatchFilter(){
  demSmart.watching = !demSmart.watching;
  demStateChanged();
}
function demStateChanged(opts){
  /* 筛选面板内的防抖请求尚未发出时，这里立即重载并取消它，避免重复请求 */
  if(demFilterTimer){ clearTimeout(demFilterTimer); demFilterTimer = null; }
  syncDemControls();
  /* 三种模式的搜索/筛选/排序都下推服务端：看板也要重新取每一列的首屏与匹配数。
     搜索是边走边查：静默重载保留旧行，避免骨架把滚动位置撑塌。 */
  loadDemands({ silent: !!(opts && opts.silent) });
  saveDemState();
}
function toggleDemSortDir(){
  if(demSmart.sort === "default") return;
  demSmart.sortDir = demFlipSortDir(demSmart.sortDir);
  demStateChanged();
}
function activateDemPreset(id){
  var ok = false;
  DEM_PRESETS.forEach(function(p){ if(p[0] === id) ok = true; });
  if(!ok) return;
  UI.closeAllPops();
  demSmart.current = id;
  demSmart.preset = id;
  demSmart.group = "none";
  demSmart.subgroup = "none";
  demSmart.sort = "default";
  demSmart.sortDir = "asc";
  demSmart.stage = "all";
  demSmart.statuses = [];
  demSmart.pris = []; demSmart.kinds = []; demSmart.cats = []; demSmart.creators = []; demSmart.reqs = []; demSmart.q = "";
  demSmart.watching = false;
  demSmart.collapsed = {};
  demStateChanged();
}
function applyDemView(v){
  var p;
  try{ p = JSON.parse(v.params); }
  catch(e){ toast("视图参数损坏，无法应用", "bad"); return; }
  if(!p || p.scope !== "demand"){ toast("视图参数不合法，无法应用（可删除后重新保存）", "bad"); return; }
  UI.closeAllPops();
  var preset = normalizeDemPreset(p.preset);
  demSmart.current = String(v.id);
  demSmart.preset = DEM_PRESETS.some(function(x){ return x[0] === preset; }) ? preset : "all";
  demSmart.group = DEM_GROUPS.indexOf(p.group) !== -1 ? p.group : "none";
  demSmart.subgroup = (demSmart.group !== "none" && DEM_GROUPS.indexOf(p.subgroup) !== -1 && p.subgroup !== demSmart.group) ? p.subgroup : "none";
  demSmart.sort = DEM_SORTS.indexOf(p.sort) !== -1 ? p.sort : "default";
  demSmart.sortDir = p.sortDir === "desc" ? "desc" : (p.sortDir === "asc" ? "asc" : demDefaultSortDir(demSmart.sort));
  demSmart.stage = normalizeDemStage(p.stage);
  demSmart.statuses = demSmart.preset === "all" ? normalizeDemStatuses(demStrArr(p.statuses)) : [];
  demSmart.pris = demStrArr(p.pris);
  demSmart.kinds = demStrArr(p.kinds);
  demSmart.cats = pruneUnknownCats(demStrArr(p.cats));
  demSmart.creators = demStrArr(p.creators);
  demSmart.reqs = demStrArr(p.reqs);
  demSmart.boardReq = typeof p.boardReq === "string" ? p.boardReq : "";
  demSmart.q = typeof p.q === "string" ? p.q : "";
  demSmart.watching = !!p.watching;
  demSmart.collapsed = {};
  syncBoardScopeFromReqs();
  demStateChanged();
  toast("已应用视图「" + v.name + "」", "fs");
}
function demPresetName(id){
  for(var i = 0; i < DEM_PRESETS.length; i++) if(DEM_PRESETS[i][0] === id) return DEM_PRESETS[i][1];
  return "";
}
function currentDemViewName(){
  var id = String(demSmart.current);
  var views = savedViewsFor("demand");
  for(var i = 0; i < views.length; i++) if(String(views[i].id) === id) return views[i].name;
  return "";
}
function saveDemView(){
  UI.showPrompt({
    title:"保存自定义视图",
    desc:"保存需求池当前的筛选、分组与排序；同名保存将覆盖原视图",
    label:"视图名称（≤20 字）",
    maxLength:20,
    okText:"保存"
  }).then(function(name){
    if(name === null) return;
    name = String(name).trim().slice(0, 20);
    if(!name){ toast("请填写视图名称", "warn"); return; }
    var overwrite = savedViewsFor("demand").some(function(v){ return v.name === name; });
    var params = JSON.stringify({
      scope:"demand",
      preset:demSmart.preset, group:demSmart.group, subgroup:demSmart.subgroup, sort:demSmart.sort, sortDir:demSmart.sortDir,
      q:demSmart.q, stage:demSmart.stage, statuses:demSmart.statuses.slice(), pris:demSmart.pris.slice(), kinds:demSmart.kinds.slice(),
      cats:demSmart.cats.slice(), creators:demSmart.creators.slice(), reqs:demSmart.reqs.slice(), watching:!!demSmart.watching
    });
    API.post("/api/views", { name:name, params:params }).then(function(saved){
      toast((overwrite ? "已覆盖视图「" : "已保存视图「") + name + "」", "fs");
      loadViews().then(function(){
        if(saved) demSmart.current = String(saved.id);
        renderDemTabs();
        saveDemState();
      });
    }).catch(function(ex){ toast(ex.message || "保存失败", "bad"); });
  });
}
function deleteDemView(id){
  UI.showConfirm({ title:"删除视图", msg:"确定删除该视图？不影响需求数据。", okText:"删除视图" }).then(function(ok){
    if(!ok) return;
    API.del("/api/views/" + encodeURIComponent(id)).then(function(){
      toast("视图已删除", "fs");
      if(demSmart.current === String(id)) activateDemPreset("all");
      loadViews().then(renderDemTabs);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
function demFilterCounts(boardOnly){
  var counts = { pris:{}, kinds:{}, reqs:{}, cats:{}, creators:{} };
  var facets = boardOnly ? (demandBoard && demandBoard.facets) : demandFacets;
  var effStatuses = demEffectiveStatuses();
  var base = demands.filter(function(d){ return boardOnly || !effStatuses.length || effStatuses.indexOf(d.status) !== -1; });
  base.forEach(function(d){
    var r = d.reqId || "__none";
    counts.reqs[r] = (counts.reqs[r] || 0) + 1;
  });
  if(facets){
    /* 服务端 facet 保留项目范围与搜索词、忽略其余筛选，选项计数即「再加这个条件会剩多少」 */
    counts.pris = facets.pris || {};
    counts.kinds = facets.kinds || {};
    counts.cats = facets.cats || {};
    counts.creators = facets.creators || {};
  }else{
    base.forEach(function(d){
      var p = d.priority || "P2", k = d.itemKind || "其他", c = d.categoryId || "", cr = d.createdBy || "";
      counts.pris[p] = (counts.pris[p] || 0) + 1;
      counts.kinds[k] = (counts.kinds[k] || 0) + 1;
      counts.cats[c] = (counts.cats[c] || 0) + 1;
      counts.creators[cr] = (counts.creators[cr] || 0) + 1;
    });
  }
  return counts;
}
/* 提出人筛选取账号ID；__none = 未记录提交人的历史需求 */
function demCreatorFilterHit(d){
  var id = d && d.createdBy ? String(d.createdBy) : "";
  return demSmart.creators.indexOf(id || "__none") !== -1;
}
function demFilterCreatorName(id, labels){
  if(id === "__none") return "未记录";
  var hit = labels && labels[id];
  if(hit) return String(hit);
  return memberNameById(id) || id;
}
function demCreatorLabelsFromRows(){
  var map = {};
  demands.forEach(function(d){
    if(d.createdBy && d.createdByName) map[d.createdBy] = d.createdByName;
  });
  return map;
}
function demFilterCreatorInner(counts, labels){
  var byId = counts.creators || {};
  var items = [];
  Object.keys(byId).forEach(function(key){ items.push({ id:key === "" ? "__none" : key, count:Number(byId[key] || 0) }); });
  demSmart.creators.forEach(function(id){
    for(var i = 0; i < items.length; i++) if(items[i].id === id) return;
    items.push({ id:id, count:0 });
  });
  items = items.filter(function(o){ return o.count > 0 || demSmart.creators.indexOf(o.id) !== -1; });
  items.forEach(function(o){ o.name = demFilterCreatorName(o.id, labels); });
  items.sort(function(a, b){
    if(a.id === "__none") return 1;
    if(b.id === "__none") return -1;
    return a.name.localeCompare(b.name, "zh-Hans-CN");
  });
  return items.map(function(o){
    var on = demSmart.creators.indexOf(o.id) !== -1;
    return '<button class="chip" type="button" data-dem-f="creators" data-dem-fv="' + esc(o.id) + '" aria-pressed="' + on + '">' +
      esc(o.name) + ' <span class="n">' + o.count + '</span></button>';
  }).join("");
}
function demFilterResultTotal(boardOnly){
  if(boardOnly) return demandBoard && demandBoard.counts ? Number(demandBoard.counts.all || 0) : 0;
  return demandServerFiltered ? Number(demandTotal || 0) : 0;
}
function demFilterChipSection(title, inner){
  if(!inner) return "";
  return '<div class="menu-field"><div class="group-label" style="margin-bottom:6px">' + title + '</div>' +
    '<div class="row row-gap" style="flex-wrap:wrap;gap:6px">' + inner + '</div></div>';
}
/* 项目内嵌在筛选面板里，按项目集分组；勾选即生效，不再打开二级范围弹层 */
function demFilterProjListHTML(counts, ui){
  var q = String(ui.projQ || "").trim().toLowerCase();
  var groups = projectGroups(rt.reqList || []);
  var html = "", shown = 0;
  groups.forEach(function(g){
    var setName = g.set ? g.set.name : "未分组";
    var setHit = !!q && String(setName).toLowerCase().indexOf(q) !== -1;
    var rows = g.rows.filter(function(p){
      return !q || setHit || String(p.name || "").toLowerCase().indexOf(q) !== -1;
    });
    if(!rows.length) return;
    shown += rows.length;
    var key = g.set ? g.set.id : "__loose";
    var open = !!q || !ui.folded[key];
    var color = g.set && /^#[0-9a-f]{6}$/i.test(String(g.set.color || "")) ? g.set.color : "#98a2b3";
    html += '<div class="demf-set">'
      + '<div class="demf-set-head">'
      + '<button class="demf-fold' + (open ? " open" : "") + '" type="button" data-demf-fold="' + esc(key) + '" aria-expanded="' + open + '" aria-label="' + (open ? "折叠" : "展开") + esc(setName) + '">' + icon("down", 12) + '</button>'
      + (g.set ? '<i class="demf-dot" style="background:' + esc(color) + '"></i>' : "")
      + '<span class="demf-set-name">' + esc(setName) + '</span>'
      + '<span class="demf-set-count">' + g.rows.length + ' 个项目</span>'
      + '</div>';
    if(open){
      html += '<div class="demf-set-body">' + rows.map(function(p){
        var on = demSmart.reqs.indexOf(p.id) !== -1;
        var n = Number(counts.reqs[p.id] || 0);
        return '<label class="demf-opt' + (on ? " on" : "") + '">'
          + '<input type="checkbox" data-demf-proj="' + esc(p.id) + '"' + (on ? " checked" : "") + '>'
          + '<span class="demf-opt-name">' + esc(p.name) + '</span>'
          + (n ? '<span class="n">' + n + '</span>' : "")
          + '</label>';
      }).join("") + '</div>';
    }
    html += '</div>';
  });
  return shown ? html : '<div class="demf-empty">没有匹配的项目</div>';
}
function demFilterCatNoteHTML(ui){
  return ui.catNote ? '<p class="demf-note" data-demf-cat-note>' + esc(ui.catNote) + '</p>' : "";
}
function demFilterCatHTML(counts, ui, catScopeReq){
  /* 分类只在单项目范围内有意义：跨项目会把不同项目的同名分类混在一起筛 */
  if(!catScopeReq){
    var hint = demSmart.reqs.length > 1
      ? "分类属于单个项目，先在「项目」中只选一个项目，再按分类筛选。"
      : "选择单个项目后，可按该项目的分类筛选。";
    return demFilterChipSection("分类", '<p class="demf-hint">' + esc(hint) + '</p>' + demFilterCatNoteHTML(ui));
  }
  var catOptions = (rt.categoriesCache || []).filter(function(c){ return c.projectId === catScopeReq; });
  /* 空分类只用于分组呈现，不放进筛选项：服务端筛选按分类ID传参，空值无法与"未传"区分 */
  var inner = catOptions.filter(function(o){ return o.id !== ""; }).map(function(o){
    var on = demSmart.cats.indexOf(o.id) !== -1;
    if(!(counts.cats[o.id] > 0) && !on) return "";
    return '<button class="chip" type="button" data-dem-f="cats" data-dem-fv="' + esc(o.id) + '" aria-pressed="' + on + '">' +
      esc(o.name) + ' <span class="n">' + (counts.cats[o.id] || 0) + '</span></button>';
  }).join("");
  if(!inner) return demFilterChipSection("分类", '<p class="demf-hint">当前条件下没有可用的分类。</p>' + demFilterCatNoteHTML(ui));
  return demFilterChipSection("分类", inner + demFilterCatNoteHTML(ui));
}
function demFilterMenuHTML(boardOnly, ui){
  ui = ui || { projQ:"", folded:{}, catNote:"" };
  var counts = demFilterCounts(boardOnly);
  var priInner = Object.keys(PRI_ORDER).map(function(p){
    var on = demSmart.pris.indexOf(p) !== -1;
    if(!(counts.pris[p] > 0) && !on) return "";
    return '<button class="chip" type="button" data-dem-f="pris" data-dem-fv="' + esc(p) + '" aria-pressed="' + on + '">' +
      esc(priName(p)) + ' <span class="n">' + (counts.pris[p] || 0) + '</span></button>';
  }).join("");
  var kindNames = ["新功能","体验优化","缺陷","其他"];
  Object.keys(counts.kinds).forEach(function(k){ if(kindNames.indexOf(k) === -1) kindNames.push(k); });
  var kindInner = kindNames.map(function(k){
    var on = demSmart.kinds.indexOf(k) !== -1;
    if(!(counts.kinds[k] > 0) && !on) return "";
    return '<button class="chip" type="button" data-dem-f="kinds" data-dem-fv="' + esc(k) + '" aria-pressed="' + on + '">' +
      esc(k) + ' <span class="n">' + (counts.kinds[k] || 0) + '</span></button>';
  }).join("");
  var catScopeReq = boardOnly
    ? (rt.demandReqId || "")
    : (demSmart.reqs.length === 1 ? demSmart.reqs[0] : "");
  var creatorInner = demFilterCreatorInner(counts, demCreatorLabelsFromRows());
  /* 状态多选只在列表/甘特出现：看板每一列就是一个状态，再筛状态没有意义 */
  var statusInner = "";
  var stageInner = "";
  if(!boardOnly){
    var selected = demEffectiveStatuses();
    statusInner = COLS.map(function(c){
      var on = selected.indexOf(c[0]) !== -1;
      var n = demStatusCounts ? Number(demStatusCounts[c[0]] || 0) : null;
      if(n === 0 && !on) return "";
      return '<button class="chip" type="button" data-dem-status="' + esc(c[0]) + '" aria-pressed="' + on + '">'
        + esc(c[1]) + (n === null ? "" : ' <span class="n">' + n + '</span>') + '</button>';
    }).join("");
    stageInner = DELIVERY_STAGES.map(function(s){
      var on = demSmart.stage === s[0];
      var n = demandStageCounts ? Number(demandStageCounts[s[0]] || 0) : null;
      if(n === 0 && !on) return "";
      return '<button class="chip" type="button" data-dem-fstage="' + esc(s[0]) + '" aria-pressed="' + on + '">'
        + esc(s[1]) + (n === null ? "" : ' <span class="n">' + n + '</span>') + '</button>';
    }).join("");
  }
  var html = '<div class="menu-title">筛选需求</div>'
    + demFilterChipSection("状态", statusInner)
    + demFilterChipSection("交付阶段", stageInner)
    + demFilterChipSection("优先级", priInner)
    + demFilterChipSection("类型", kindInner)
    + demFilterChipSection("提出人", creatorInner);
  if(!boardOnly){
    html += '<div class="menu-field demf-proj-field">'
      + '<div class="demf-field-head"><span class="group-label">项目</span>'
      + (demSmart.reqs.length ? '<button class="link-btn demf-clear" type="button" data-demf-proj-clear>清空</button>' : "")
      + '</div>'
      + '<label class="demf-search">' + icon("search", 13)
      + '<input class="input" type="search" data-demf-q value="' + esc(ui.projQ || "") + '" placeholder="搜索项目或项目集" autocomplete="off" aria-label="搜索项目"></label>'
      + '<div class="demf-list" data-demf-proj-list>' + demFilterProjListHTML(counts, ui) + '</div>'
      + '</div>';
  }
  html += demFilterCatHTML(counts, ui, catScopeReq);
  if(!priInner && !kindInner && (boardOnly || !(rt.reqList || []).length)){
    html += '<div class="menu-field"><p class="foot-note" style="margin:0">当前条件下没有可筛选的选项。</p></div>';
  }
  html += '<div class="menu-foot demf-foot"><span class="demf-foot-total" data-demf-total>当前结果 ' + demFilterResultTotal(boardOnly) + ' 条</span>'
    + '<button class="btn sm" type="button" data-dem-f-reset>清空筛选</button></div>';
  return html;
}
/* 筛选条件即时生效：面板不关，列表稍作防抖再拉取，连续勾选只发一次请求 */
function scheduleDemFilterApply(){
  syncDemControls();
  if(demFilterTimer) clearTimeout(demFilterTimer);
  demFilterTimer = setTimeout(function(){
    demFilterTimer = null;
    loadDemands({ silent:true });
    saveDemState();
  }, 180);
}
function openDemFilterPop(anchor, boardOnly){
  var ui = { projQ:"", folded:{}, catNote:"" };
  var catNoteTimer = null;
  var el = document.createElement("div");
  el.className = "menu popover filter-dd dem-filter-pop";
  el.dataset.boardOnly = boardOnly ? "1" : "0";
  function armCatNote(){
    if(catNoteTimer) clearTimeout(catNoteTimer);
    catNoteTimer = setTimeout(function(){
      catNoteTimer = null;
      ui.catNote = "";
      var note = el.querySelector("[data-demf-cat-note]");
      if(note) note.remove();
    }, 3200);
  }
  function focusBy(attr, value){
    var nodes = el.querySelectorAll("[" + attr + "]");
    for(var i = 0; i < nodes.length; i++){
      if(nodes[i].getAttribute(attr) === value){
        try{ nodes[i].focus({ preventScroll:true }); }catch(e){ nodes[i].focus(); }
        return;
      }
    }
  }
  function paintAll(focusAttr, focusValue){
    var top = el.scrollTop;
    var list = el.querySelector("[data-demf-proj-list]");
    var listTop = list ? list.scrollTop : 0;
    el.innerHTML = demFilterMenuHTML(boardOnly, ui);
    el.scrollTop = top;
    var next = el.querySelector("[data-demf-proj-list]");
    if(next) next.scrollTop = listTop;
    if(focusAttr) focusBy(focusAttr, focusValue);
  }
  function paintProjList(foldKey){
    var box = el.querySelector("[data-demf-proj-list]");
    if(!box) return;
    var top = box.scrollTop;
    box.innerHTML = demFilterProjListHTML(demFilterCounts(boardOnly), ui);
    box.scrollTop = top;
    if(foldKey) focusBy("data-demf-fold", foldKey);
  }
  function clearCategoryIfScopeChanged(prevScope){
    var nextScope = demSmart.reqs.length === 1 ? demSmart.reqs[0] : "";
    if(nextScope === prevScope || !demSmart.cats.length) return;
    demSmart.cats = [];
    ui.catNote = "项目范围变化，已清空分类筛选（分类依赖单个项目）";
    armCatNote();
  }
  el.addEventListener("click", function(e){
    var fold = e.target.closest("[data-demf-fold]");
    if(fold){
      var key = fold.dataset.demfFold;
      ui.folded[key] = !ui.folded[key];
      paintProjList(key);
      return;
    }
    if(e.target.closest("[data-demf-proj-clear]")){
      var prev = demSmart.reqs.length === 1 ? demSmart.reqs[0] : "";
      demSmart.reqs = [];
      clearCategoryIfScopeChanged(prev);
      paintAll();
      scheduleDemFilterApply();
      return;
    }
    if(e.target.closest("[data-dem-f-reset]")){
      demSmart.statuses = []; demSmart.pris = []; demSmart.kinds = []; demSmart.cats = []; demSmart.creators = []; demSmart.reqs = [];
      demSmart.stage = "all";
      demSmart.q = "";
      clearDemSearchInputs();
      ui.catNote = "";
      paintAll();
      scheduleDemFilterApply();
      return;
    }
    var st = e.target.closest("[data-dem-status]");
    if(st){
      toggleDemStatusFilter(st.dataset.demStatus);
      paintAll();
      scheduleDemFilterApply();
      return;
    }
    var fstage = e.target.closest("[data-dem-fstage]");
    if(fstage){
      var sk = fstage.dataset.demFstage;
      demSmart.stage = demSmart.stage === sk ? "all" : sk;
      paintAll();
      scheduleDemFilterApply();
      return;
    }
    var b = e.target.closest("[data-dem-f]");
    if(!b) return;
    var arr = demSmart[b.dataset.demF];
    if(!arr) return;
    var i = arr.indexOf(b.dataset.demFv);
    if(i === -1) arr.push(b.dataset.demFv); else arr.splice(i, 1);
    b.setAttribute("aria-pressed", i === -1 ? "true" : "false");
    scheduleDemFilterApply();
  });
  el.addEventListener("change", function(e){
    var cb = e.target.closest("[data-demf-proj]");
    if(!cb) return;
    var pid = cb.dataset.demfProj;
    var prev = demSmart.reqs.length === 1 ? demSmart.reqs[0] : "";
    var i = demSmart.reqs.indexOf(pid);
    if(cb.checked){ if(i === -1) demSmart.reqs.push(pid); }
    else if(i !== -1) demSmart.reqs.splice(i, 1);
    clearCategoryIfScopeChanged(prev);
    paintAll("data-demf-proj", pid);
    scheduleDemFilterApply();
  });
  el.addEventListener("input", function(e){
    if(!e.target.matches("[data-demf-q]")) return;
    ui.projQ = e.target.value;
    if(e.isComposing) return;
    paintProjList();
  });
  el.addEventListener("compositionend", function(e){
    if(!e.target.matches("[data-demf-q]")) return;
    ui.projQ = e.target.value;
    paintProjList();
  });
  el.innerHTML = demFilterMenuHTML(boardOnly, ui);
  demFilterPopEl = el;
  UI.openPop(el, anchor, { align:"left", width:380, sheet:true, onClose:function(){
    if(catNoteTimer) clearTimeout(catNoteTimer);
    if(demFilterPopEl === el) demFilterPopEl = null;
    el.remove();
  }});
}
function syncOpenDemFilterFoot(){
  if(!demFilterPopEl || !demFilterPopEl.__popOpen) return;
  var total = demFilterPopEl.querySelector("[data-demf-total]");
  if(total) total.textContent = "当前结果 " + demFilterResultTotal(demFilterPopEl.dataset.boardOnly === "1") + " 条";
}
/* ---------- 异步导出（P1-6）：条件快照落库，后台生成文件，前台只看进度卡 ---------- */
function demExportQueryBody(){
  var base = {
    q: demSmart.q || null,
    pris: demSmart.pris.slice(),
    kinds: demSmart.kinds.slice(),
    cats: demSmart.cats.slice(),
    creators: demSmart.creators.slice(),
    watchingOnly: !!demSmart.watching,
    sort: ["default", "priority", "expect", "wsjf", "created"].indexOf(demSmart.sort) !== -1 ? demSmart.sort : "default",
    sortDir: demSmart.sort === "default" ? null : demSmart.sortDir
  };
  /* 看板按当前项目范围导出；列表/甘特用服务端同一套筛选条件 */
  if(!demWork.active && listPrefs.viewMode("demand-pool") === "board"){
    var scope = demandBoardScopeFromNative(rt.demandReqId || demSmart.boardReq || "");
    base.reqId = scope.reqId || null;
    base.reqs = scope.reqs;
    base.deliveryStage = demBoardStage === "all" ? null : demBoardStage;
  }else{
    base.status = demSmart.preset === "all" ? null : demSmart.preset;
    base.statuses = demSmart.preset === "all" ? demSmart.statuses.slice() : [];
    base.reqs = demSmart.reqs.slice();
    base.deliveryStage = demSmart.stage === "all" ? null : demSmart.stage;
  }
  return base;
}
var demExportTask = null;      /* 当前导出任务快照 */
var demExportTimer = null;     /* 轮询定时器 */
var demExportMin = false;      /* 进度卡是否收起为胶囊 */
var demExportDoneNotified = false;

function demExportPercent(t){
  var total = Number(t && t.total) || 0, done = Number(t && t.processed) || 0;
  if(t && t.status === "success") return 100;
  if(!total) return t && t.status === "running" ? 2 : 0;
  return Math.max(2, Math.min(100, Math.round(done / total * 100)));
}
function demExportCardHTML(){
  var t = demExportTask;
  if(!t) return "";
  var pct = demExportPercent(t);
  var running = t.status === "queued" || t.status === "running";
  var statusText = running ? "正在导出" : t.status === "success" ? "导出完成" : t.status === "failed" ? "导出失败" : "导出已取消";
  var meta = (Number(t.processed) || 0) + " / " + (Number(t.total) || 0) + " 条 · " + pct + "%";
  if(demExportMin && running){
    return '<button class="dem-exp-pill" type="button" data-dem-exp-expand title="展开导出进度">'
      + icon("download", 13) + '导出 ' + pct + '%</button>';
  }
  var acts = "";
  if(running){
    acts = '<button class="btn sm" type="button" data-dem-exp-min>后台运行</button>'
      + '<button class="btn sm ghost danger-text" type="button" data-dem-exp-cancel>取消导出</button>';
  }else if(t.status === "success"){
    acts = '<button class="btn sm primary" type="button" data-dem-exp-download>' + icon("download", 13) + '下载文件</button>'
      + '<button class="btn sm ghost" type="button" data-dem-exp-close>关闭</button>';
  }else{
    acts = '<button class="btn sm" type="button" data-dem-exp-retry>重新导出</button>'
      + '<button class="btn sm ghost" type="button" data-dem-exp-close>关闭</button>';
  }
  return '<div class="dem-exp-card' + (t.status === "failed" ? " is-failed" : t.status === "success" ? " is-done" : "") + '" role="status" aria-live="polite">'
    + '<div class="dem-exp-head"><span class="dem-exp-ico">' + icon("download", 15) + '</span>'
    +   '<div class="dem-exp-title"><b>' + esc(statusText) + '</b><span>' + esc(t.queryLabel || "需求池") + '</span></div>'
    +   (running ? '<button class="icon-btn sm" type="button" data-dem-exp-min aria-label="收起">' + icon("caretDown", 14) + '</button>' : '')
    + '</div>'
    + '<div class="dem-exp-body">'
    +   '<div class="dem-exp-meta"><span>' + esc(meta) + '</span><span>' + esc(t.status === "failed" ? (t.error || "请稍后重试") : running ? "后台生成 CSV" : "") + '</span></div>'
    +   '<div class="dem-exp-bar"><i style="width:' + pct + '%"></i></div>'
    +   '<div class="dem-exp-note">' + esc(running ? "导出在后台进行，完成后会在通知中心通知你。" : t.status === "success" ? "文件保留 30 天，可在任务卡重复下载。" : "可以重新发起导出。") + '</div>'
    +   '<div class="dem-exp-acts">' + acts + '</div>'
    + '</div></div>';
}
function demExportRender(){
  var host = $("demExportCard");
  if(!host){
    host = document.createElement("div");
    host.id = "demExportCard";
    host.className = "dem-exp-host";
    host.addEventListener("click", function(e){
      if(e.target.closest("[data-dem-exp-expand]")){ demExportMin = false; demExportRender(); return; }
      if(e.target.closest("[data-dem-exp-min]")){ demExportMin = true; demExportRender(); return; }
      if(e.target.closest("[data-dem-exp-cancel]")){ demExportCancel(); return; }
      if(e.target.closest("[data-dem-exp-download]")){ demExportDownload(); return; }
      if(e.target.closest("[data-dem-exp-retry]")){ demExportStart(); return; }
      if(e.target.closest("[data-dem-exp-close]")){ demExportClose(); return; }
    });
    document.body.appendChild(host);
  }
  host.innerHTML = demExportTask ? demExportCardHTML() : "";
  host.hidden = !demExportTask;
}
function demExportStopPoll(){
  if(demExportTimer){ clearTimeout(demExportTimer); demExportTimer = null; }
}
function demExportPoll(taskId){
  demExportStopPoll();
  demExportTimer = setTimeout(function(){
    API.get("/api/demands/export/" + encodeURIComponent(taskId)).then(function(t){
      if(!t || !demExportTask || demExportTask.id !== taskId) return;
      demExportTask = t;
      demExportRender();
      if(t.status === "queued" || t.status === "running"){
        demExportPoll(taskId);
        return;
      }
      if(t.status === "success" && !demExportDoneNotified){
        demExportDoneNotified = true;
        demExportMin = false;
        toast("需求导出已完成，可下载文件", "fs");
      }else if(t.status === "failed"){
        toast(t.error || "导出失败", "bad");
      }
    }).catch(function(){
      /* 轮询偶发失败不终止任务：下一轮继续，避免网络抖动把卡片卡死 */
      if(demExportTask && demExportTask.id === taskId){
        demExportTimer = setTimeout(function(){ demExportPoll(taskId); }, 3000);
      }
    });
  }, 1200);
}
function demExportStart(){
  if(demExportTask && (demExportTask.status === "queued" || demExportTask.status === "running")){
    demExportMin = false;
    demExportRender();
    toast("已有导出任务在运行，可在进度卡查看", "warn");
    return;
  }
  demExportDoneNotified = false;
  demExportMin = false;
  API.post("/api/demands/export", demExportQueryBody()).then(function(task){
    demExportTask = task;
    demExportRender();
    demExportPoll(task.id);
  }).catch(function(ex){
    toast(ex.message || "发起导出失败", "bad");
  });
}
function demExportCancel(){
  var t = demExportTask;
  if(!t) return;
  API.post("/api/demands/export/" + encodeURIComponent(t.id) + "/cancel", {}).then(function(){
    demExportTask = Object.assign({}, t, { status:"canceled" });
    demExportRender();
    demExportStopPoll();
    toast("已取消导出", "fs");
  }).catch(function(ex){
    toast(ex.message || "取消失败", "bad");
  });
}
function demExportDownload(){
  var t = demExportTask;
  if(!t || t.status !== "success") return;
  API.download("/api/demands/export/" + encodeURIComponent(t.id) + "/download", null, t.fileName || "需求池导出.csv")
    .then(function(){ toast("已开始下载", "fs"); })
    .catch(function(ex){ toast(ex.message || "下载失败", "bad"); });
}
function demExportClose(){
  demExportStopPoll();
  demExportTask = null;
  demExportRender();
}

function initDemSmartBar(){
  if(demSmartBar) return;
  var page = $("demandsPage");
  if(!page || !demandBody) return;
  demSmartBar = document.createElement("div");
  demSmartBar.className = "smart-list-bar";
  demSmartBar.hidden = true;
  demSmartBar.innerHTML =
    '<div class="smart-view-tabs" role="tablist" aria-label="需求视图"></div>' +
    '<div class="smart-view-tools">' +
      '<span class="sv-seg-label">筛选</span>' +
      '<input class="input dem-search" type="search" data-dem-q placeholder="搜索全部需求…" title="在当前空间需求池中搜索需求 / 描述 / 来源 / 分类 / 编号" aria-label="搜索当前空间全部需求" />' +
      '<button class="chip ghost" type="button" data-dem-filter aria-haspopup="true" aria-expanded="false" title="筛选需求（状态 / 交付阶段 / 优先级 / 类型 / 提出人 / 分类 / 项目）">更多筛选 <span class="n" data-dem-fcount hidden>0</span>' + icon("caretDown", 12) + '</button>' +
      '<button class="chip ghost dem-watch-filter" type="button" data-dem-watching aria-pressed="false" title="只看我关注的需求">' + icon("star", 12) + ' 我关注的</button>' +
      '<span class="sv-seg-label sv-seg-end">显示</span>' +
      '<label class="smart-view-control"><span>分组</span><select class="mini-select" data-dem-group aria-label="分组方式">' +
        '<option value="none">不分组</option><option value="status">按状态</option><option value="priority">按优先级</option>' +
        '<option value="set">按项目集</option><option value="project">按项目</option><option value="kind">按类型</option></select></label>' +
      '<details class="gantt-more dem-display" id="demListDisplay">' +
        '<summary class="btn sm ghost mine-display-summary" title="二级分组与排序">' +
          icon("settings", 13) + ' 二级/排序' + icon("caretDown", 12) +
        '</summary>' +
        '<div class="menu popover board-display-menu">' +
          '<div class="mine-display-head">显示设置<span>需求池</span></div>' +
          '<label class="gantt-more-row"><span class="gantt-more-label">二级</span><select class="mini-select" data-dem-subgroup aria-label="二级分组方式">' +
            '<option value="none">不分组</option><option value="status">按状态</option><option value="priority">按优先级</option>' +
            '<option value="set">按项目集</option><option value="project">按项目</option><option value="kind">按类型</option></select></label>' +
          '<div class="gantt-more-row"><span class="gantt-more-label">排序</span><select class="mini-select" data-dem-sort aria-label="排序方式">' +
            '<option value="default">默认排序</option><option value="rank">手动排序</option><option value="priority">按优先级</option>' +
            '<option value="expect">按期望交付</option><option value="wsjf">按 WSJF</option><option value="created">按提交时间</option></select>' +
            '<button class="btn sm ghost smart-sort-dir" type="button" data-dem-sortdir aria-label="切换排序方向" hidden>↑</button></div>' +
          '<div class="mine-display-note">二级分组只在分组之后生效；排序决定同一组内的先后。</div>' +
        '</div>' +
      '</details>' +
      '<span class="smart-view-spacer"></span>' +
    '</div>' +
    '<div class="dem-active-filters" data-dem-active-filters hidden>' +
      '<span class="dem-af-label">已选</span>' +
      '<div class="dem-af-chips"></div>' +
      '<button class="link-btn dem-af-clear" type="button" data-dem-af-clear>清空筛选</button>' +
    '</div>';
  page.insertBefore(demSmartBar, demandBody);
  if(demandGanttBar) page.insertBefore(demandGanttBar, demandBody);
  demBoardBar = document.createElement("div");
  demBoardBar.className = "dem-board-bar";
  demBoardBar.hidden = true;
  demBoardBar.innerHTML =
    '<input class="input demb-search" type="search" data-demb-q placeholder="搜索本项目需求…" title="在当前项目需求中搜索标题 / 描述 / 来源 / 分类 / 编号" aria-label="搜索当前项目需求" />' +
    '<button class="chip ghost" type="button" data-demb-filter aria-haspopup="true" aria-expanded="false" title="筛选当前项目需求（优先级 / 类型 / 提出人 / 分类）">筛选 <span class="n" data-demb-fcount hidden>0</span>' + icon("caretDown", 12) + '</button>' +
    '<button class="chip ghost dem-watch-filter" type="button" data-dem-watching aria-pressed="false" title="只看我关注的需求">' + icon("star", 12) + ' 我关注的</button>' +
    '<button class="chip ghost demb-clear" type="button" data-demb-clear hidden>清除</button>' +
    demBoardStageFilterHTML() +
    '<span class="demb-spacer"></span>' +
    '<details class="gantt-more demb-display" id="demBoardDisplay">' +
      '<summary class="btn sm ghost mine-display-summary" title="列内分组、二级分组与排序">' +
        icon("filter", 14) + '显示 · <span data-demb-echo>不分组</span>' + icon("caretDown", 12) +
      '</summary>' +
      '<div class="menu popover board-display-menu">' +
        '<div class="mine-display-head">显示设置<span>需求池</span></div>' +
        '<label class="gantt-more-row"><span class="gantt-more-label">分组</span><select class="mini-select" data-demb-group aria-label="列内一级分组方式">' +
          DEM_GROUPS.map(function(g){ return '<option value="' + g + '">' + DEM_GROUP_LABELS[g] + '</option>'; }).join("") + '</select></label>' +
        '<label class="gantt-more-row"><span class="gantt-more-label">二级</span><select class="mini-select" data-demb-subgroup aria-label="列内二级分组方式">' +
          DEM_GROUPS.map(function(g){ return '<option value="' + g + '">' + DEM_GROUP_LABELS[g] + '</option>'; }).join("") + '</select></label>' +
        '<div class="gantt-more-row"><span class="gantt-more-label">排序</span><select class="mini-select" data-demb-sort aria-label="列内排序方式">' +
          DEM_SORTS.map(function(s){ return '<option value="' + s + '">' + DEM_SORT_LABELS[s] + '</option>'; }).join("") + '</select>' +
          '<button class="btn sm ghost smart-sort-dir" type="button" data-demb-sortdir aria-label="切换列内排序方向" hidden>↑</button></div>' +
        '<div class="mine-display-note">列始终是需求状态；分组只决定卡片在列内如何归堆，不改变拖拽流转。</div>' +
      '</div>' +
    '</details>';
  page.insertBefore(demBoardBar, demandBody);
  demBoardInput = demBoardBar.querySelector("[data-demb-q]");
  demBoardBar.addEventListener("change", function(e){
    var g = e.target.closest("[data-demb-group]");
    if(g){
      if(DEM_GROUPS.indexOf(g.value) === -1) return;
      demSmart.group = g.value;
      if(demSmart.group === "none" || demSmart.group === demSmart.subgroup) demSmart.subgroup = "none";
      demSmart.collapsed = {};
      demStateChanged();
      return;
    }
    var sg = e.target.closest("[data-demb-subgroup]");
    if(sg){
      if(DEM_GROUPS.indexOf(sg.value) === -1) return;
      demSmart.subgroup = sg.value;
      demSmart.collapsed = {};
      demStateChanged();
      return;
    }
    var so = e.target.closest("[data-demb-sort]");
    if(so){
      if(DEM_SORTS.indexOf(so.value) === -1) return;
      demSmart.sort = so.value;
      demSmart.sortDir = demDefaultSortDir(so.value);
      demStateChanged();
      return;
    }
    var sel = e.target.closest("[data-demb-stage]");
    if(!sel) return;
    demBoardStage = sel.value === "all" || DELIVERY_STAGES.some(function(s){ return s[0] === sel.value; }) ? sel.value : "all";
    saveDemState();
    loadDemands();
  });
  demBoardBar.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-watching]")){ toggleDemWatchFilter(); return; }
    if(e.target.closest("[data-demb-sortdir]")){ toggleDemSortDir(); return; }
    if(e.target.closest("[data-demb-clear]")){
      demSmart.q = "";
      demSmart.pris = []; demSmart.kinds = []; demSmart.cats = []; demSmart.creators = [];
      demSmart.watching = false;
      if(demBoardInput) demBoardInput.value = "";
      demStateChanged();
      return;
    }
    var fb = e.target.closest("[data-demb-filter]");
    if(fb){ openDemFilterPop(fb, true); return; }
  });
  if(demBoardInput) demBoardInput.addEventListener("input", function(){
    if(demBoardTimer) clearTimeout(demBoardTimer);
    demBoardTimer = setTimeout(function(){
      demBoardTimer = null;
      demSmart.q = demBoardInput.value.trim();
      demStateChanged({ silent:true });
    }, 300);
  });
  demTabsBox = demSmartBar.querySelector(".smart-view-tabs");
  demSearchInput = demSmartBar.querySelector("[data-dem-q]");
  demSmartBar.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-watching]")){ toggleDemWatchFilter(); return; }
    if(e.target.closest("[data-dem-sortdir]")){ toggleDemSortDir(); return; }
    var afx = e.target.closest("[data-dem-af-remove]");
    if(afx){ removeDemActiveCondition(afx.dataset.demAfRemove, afx.dataset.demAfv || ""); return; }
    if(e.target.closest("[data-dem-af-clear]")){
      demSmart.statuses = []; demSmart.pris = []; demSmart.kinds = []; demSmart.cats = []; demSmart.creators = []; demSmart.reqs = [];
      demSmart.stage = "all";
      demSmart.watching = false;
      demSmart.q = "";
      clearDemSearchInputs();
      demStateChanged();
      return;
    }
    if(e.target.closest("[data-dem-af-edit]")){
      var editAnchor = demSmartBar.querySelector("[data-dem-filter]");
      if(editAnchor) openDemFilterPop(editAnchor);
      return;
    }
    var del = e.target.closest("[data-dem-view-del]");
    if(del){ deleteDemView(del.dataset.demViewDel); return; }
    var preset = e.target.closest("[data-dem-preset]");
    if(preset){ activateDemPreset(preset.dataset.demPreset); return; }
    var sv = e.target.closest("[data-dem-view]");
    if(sv){
      var views = savedViewsFor("demand");
      for(var i = 0; i < views.length; i++){
        if(String(views[i].id) === sv.dataset.demView){ applyDemView(views[i]); return; }
      }
      return;
    }
    if(e.target.closest("[data-dem-save]")){ saveDemView(); return; }
    if(e.target.closest("[data-dem-export]")){ demExportStart(); return; }
    var fb = e.target.closest("[data-dem-filter]");
    if(fb){ openDemFilterPop(fb); return; }
  });
  demSmartBar.addEventListener("change", function(e){
    var g = e.target.closest("[data-dem-group]");
    if(g){
      if(DEM_GROUPS.indexOf(g.value) === -1) return;
      demSmart.group = g.value;
      if(demSmart.group === "none" || demSmart.group === demSmart.subgroup) demSmart.subgroup = "none";
      demSmart.collapsed = {};
      /* 分组只在客户端展开，不改变服务端结果集 */
      if(listPrefs.viewMode("demand-pool") === "gantt"){
        syncDemControls();
        render();
        saveDemState();
      }else{
        demStateChanged();
      }
      return;
    }
    var sg = e.target.closest("[data-dem-subgroup]");
    if(sg){
      if(DEM_GROUPS.indexOf(sg.value) === -1) return;
      demSmart.subgroup = sg.value;
      demSmart.collapsed = {};
      if(listPrefs.viewMode("demand-pool") === "gantt"){
        syncDemControls();
        render();
        saveDemState();
      }else{
        demStateChanged();
      }
      return;
    }
    var s = e.target.closest("[data-dem-sort]");
    if(s){
      if(DEM_SORTS.indexOf(s.value) === -1) return;
      demSmart.sort = s.value;
      demSmart.sortDir = demDefaultSortDir(s.value);
      demStateChanged();
    }
  });
  if(demSearchInput) demSearchInput.addEventListener("input", function(){
    if(demQTimer) clearTimeout(demQTimer);
    demQTimer = setTimeout(function(){
      demQTimer = null;
      demSmart.q = demSearchInput.value.trim();
      demStateChanged({ silent:true });
    }, 300);
  });
  syncDemControls();
  /* 原生 details 点空白不会自己收起 */
  document.addEventListener("click", function(e){
    [demSmartBar && demSmartBar.querySelector(".dem-display"), demBoardBar && demBoardBar.querySelector(".demb-display")]
      .forEach(function(d){ if(d && d.open && !d.contains(e.target)) d.open = false; });
  });
}

function demandMobileList(rows, groups){
  function cards(list){
    return list.map(function(d){ return cardHTML(d, { noDrag: true, batch: true }); }).join("");
  }
  var body;
  if(demSmart.group === "none"){
    body = '<div class="dem-mob-cards">' + cards(rows) + '</div>';
  }else{
    body = groups.map(function(g){
      var collapsed = !!demSmart.collapsed["$" + g.key];
      var inner;
      if(collapsed){
        inner = "";
      }else if(!g.subs.length){
        inner = '<div class="dem-mob-cards">' + cards(g.rows) + '</div>';
      }else{
        inner = g.subs.map(function(s){
          var sc = !!demSmart.collapsed["$sub:" + g.key + "/" + s.key];
          return '<section class="dem-mob-subgroup">'
            + '<button type="button" class="dem-group-toggle dem-mob-subgroup-head" data-dem-subgroup-toggle="' + esc(g.key + "/" + s.key) + '" aria-expanded="' + (!sc) + '">'
            + '<span class="dem-group-caret' + (sc ? '' : ' open') + '">' + icon("chevronRight", 12) + '</span>'
            + '<span class="dem-group-name">' + esc(s.label) + '</span>'
            + '<span class="dem-group-count">' + s.rows.length + ' 条</span></button>'
            + (sc ? '' : '<div class="dem-mob-cards">' + cards(s.rows) + '</div>')
            + '</section>';
        }).join("");
      }
      return '<section class="dem-mob-group">'
        + '<button type="button" class="dem-group-toggle dem-mob-group-head" data-dem-group-toggle="' + esc(g.key) + '" aria-expanded="' + (!collapsed) + '">'
        + '<span class="dem-group-caret' + (collapsed ? '' : ' open') + '">' + icon("chevronRight", 12) + '</span>'
        + '<span class="dem-group-name">' + esc(g.label) + '</span>'
        + '<span class="dem-group-count">' + g.rows.length + ' 条</span></button>'
        + inner
        + '</section>';
    }).join("");
  }
  var more = demandHasMore
    ? '<button class="bkl-more" type="button" data-dem-more="table">加载更多（已加载 ' + demands.length + ' / 共 ' + demandTotal + ' 条）</button>'
    : "";
  return '<div class="dem-mob-list">' + body + more + '</div>';
}
/* ---------- 列表批量操作：勾选后统一通过 / 驳回 / 调优先级 / 换评审人 / 换项目 ---------- */
var demSelected = {};
var demBatchEl = null;
function demSelectedIds(){
  return Object.keys(demSelected);
}
function demSelectedItems(){
  return demSelectedIds().map(findDemand).filter(Boolean);
}
function clearDemSelected(){
  demSelected = {};
  syncDemCheckboxes();
}
function pruneDemSelection(){
  var known = {};
  demands.forEach(function(d){ known[d.id] = 1; });
  Object.keys(demSelected).forEach(function(id){ if(!known[id]) delete demSelected[id]; });
}
function demBatchBarHTML(){
  return '<span class="dem-batch-count" data-dem-batch-count></span>'
    + '<button class="btn sm" type="button" data-dem-batch-rej>驳回</button>'
    + '<button class="btn sm primary" type="button" data-dem-batch-pass>通过</button>'
    + '<button class="btn sm" type="button" data-dem-batch-pri>优先级</button>'
    + '<button class="btn sm ghost" type="button" data-dem-batch-ai data-ai-cap="demand.split"'
    + ' title="逐条调用 AI 拆解所选需求（每条计 1 次用量），汇总到一个确认台勾选创建；不可用时置灰">✦ AI 拆解</button>'
    + '<button class="btn sm" type="button" data-dem-batch-more aria-haspopup="true" aria-expanded="false">更多</button>'
    + '<button class="icon-btn sm dem-batch-x" type="button" data-dem-batch-clear aria-label="取消选择" title="取消选择">' + icon("close", 14) + '</button>';
}
function ensureDemBatchBar(){
  if(demBatchEl && demBatchEl.isConnected) return demBatchEl;
  var page = $("demandsPage");
  if(!page) return null;
  demBatchEl = document.createElement("div");
  demBatchEl.className = "dem-batch";
  demBatchEl.hidden = true;
  demBatchEl.innerHTML = demBatchBarHTML();
  demBatchEl.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-batch-clear]")){ clearDemSelected(); return; }
    if(e.target.closest("[data-dem-batch-pass]")){ demBatchPass(); return; }
    if(e.target.closest("[data-dem-batch-rej]")){ demBatchReject(); return; }
    if(e.target.closest("[data-dem-batch-pri]")){ demBatchPriority(e.target.closest("[data-dem-batch-pri]")); return; }
    if(e.target.closest("[data-dem-batch-ai]")){ demBatchAiSplit(); return; }
    if(e.target.closest("[data-dem-batch-more]")){ demBatchMore(e.target.closest("[data-dem-batch-more]")); return; }
  });
  /* AI 按钮跟注册表对齐：不可用时置灰，点击由全局拦截给原因；注册表缺失保持原样 */
  aiApplyCapabilities(demBatchEl);
  page.appendChild(demBatchEl);
  return demBatchEl;
}
function syncDemBatchBar(){
  var n = demSelectedIds().length;
  var bar = n ? ensureDemBatchBar() : demBatchEl;
  if(!bar) return;
  var show = n > 0 && !demWork.active && listPrefs.viewMode("demand-pool") === "table";
  bar.hidden = !show;
  var count = bar.querySelector("[data-dem-batch-count]");
  if(count) count.innerHTML = "已选 <b>" + n + "</b> 条";
}
function syncDemCheckboxes(){
  if(demandBody){
    var boxes = demandBody.querySelectorAll("[data-dem-check]");
    var all = boxes.length > 0, any = false;
    Array.prototype.forEach.call(boxes, function(b){
      var on = !!demSelected[b.dataset.demCheck];
      b.checked = on;
      var card = b.closest(".bkl-card");
      if(card) card.classList.toggle("is-picked", on);
      if(on) any = true; else all = false;
    });
    var head = demandBody.querySelector("[data-dem-check-all]");
    if(head){ head.checked = all; head.indeterminate = !all && any; }
  }
  syncDemBatchBar();
}
function demBatchResults(rs){
  var done = 0, errs = [];
  (rs || []).forEach(function(r){ if(r && r.ok) done++; else if(r) errs.push(r.error || "网络异常"); });
  return { done:done, failed:errs.length, err:errs[0] || "" };
}
function demBatchFinish(rs){
  var s = demBatchResults(rs);
  if(!s.done && s.failed) toast("批量操作失败：" + s.err, "bad");
  else if(s.failed) toast("已完成 " + s.done + " 条，" + s.failed + " 条失败：" + s.err, "warn");
  else toast("已完成 " + s.done + " 条", "fs");
  clearDemSelected();
  refreshDemandsInline();
  refreshDemandConfirmBadge();
}
function demBatchPost(items, path, body){
  return Promise.all(items.map(function(d){
    return API.post(path(d), body(d)).then(function(){ return { ok:true }; })
      .catch(function(ex){ return { ok:false, error:(ex && ex.message) || "网络异常" }; });
  }));
}
function demBatchSeqPost(items, path, body){
  var out = [];
  return items.reduce(function(p, d){
    return p.then(function(){
      return API.post(path(d), body(d)).then(function(){ out.push({ ok:true }); })
        .catch(function(ex){ out.push({ ok:false, error:(ex && ex.message) || "网络异常" }); });
    });
  }, Promise.resolve()).then(function(){ return out; });
}
function demBatchPass(){
  var all = demSelectedItems();
  var list = all.filter(function(d){ return d.status === "review" && canReviewDemand(d); });
  if(!list.length){ toast("所选需求当前不是「待评审」，无法通过评审", "warn"); return; }
  var skip = all.length - list.length;
  UI.showConfirm({
    title:"批量通过评审？",
    msg:"将把 " + list.length + " 条待评审需求标记为「已通过」，并通知提交人。"
      + (skip ? "<br>其余 " + skip + " 条状态或权限不符，会跳过。" : ""),
    okText:"通过 " + list.length + " 条"
  }).then(function(ok){
    if(!ok) return;
    demBatchPost(list,
      function(d){ return "/api/demands/" + encodeURIComponent(d.id) + "/pass"; },
      function(d){ return { revision:d.revision }; })
      .then(demBatchFinish);
  });
}
function demBatchReject(){
  var all = demSelectedItems();
  var list = all.filter(function(d){ return d.status === "review" && canReviewDemand(d); });
  if(!list.length){ toast("所选需求当前不是「待评审」，无法驳回", "warn"); return; }
  var skip = all.length - list.length;
  UI.showPrompt({
    title:"批量驳回 " + list.length + " 条需求",
    desc:"将写入同一条拒绝原因并关闭这些需求。" + (skip ? "其余 " + skip + " 条状态或权限不符，会跳过。" : ""),
    label:"拒绝原因（必填）", required:true, multiline:true, maxLength:500,
    okText:"驳回 " + list.length + " 条"
  }).then(function(note){
    if(note == null) return;
    demBatchPost(list,
      function(d){ return "/api/demands/" + encodeURIComponent(d.id) + "/rej"; },
      function(d){ return { revision:d.revision, note:note }; })
      .then(demBatchFinish);
  });
}
function demBatchPriority(anchor){
  var all = demSelectedItems();
  var list = all.filter(demInlineWritable);
  if(!list.length){ toast("所选需求里没有可调整优先级的需求", "warn"); return; }
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "168px";
  menu.innerHTML = '<div class="menu-title">批量设置优先级</div>' + PRIORITIES.map(function(p){
    return '<button class="menu-item" type="button" data-dem-batch-pri-opt="' + p + '">'
      + '<span style="width:8px;height:8px;border-radius:50%;background:' + esc(priColor(p)) + '"></span>'
      + p + ' · ' + esc(priName(p)) + '</button>';
  }).join("");
  UI.openPop(menu, anchor, { align:"left", width:190, onClose:function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-dem-batch-pri-opt]");
    if(!b) return;
    UI.closeAllPops();
    var pri = b.dataset.demBatchPriOpt;
    demBatchPost(list,
      function(d){ return "/api/demands/" + encodeURIComponent(d.id) + "/priority"; },
      function(d){ return { revision:d.revision, priority:pri }; })
      .then(demBatchFinish);
  });
  var first = menu.querySelector(".menu-item");
  if(first){ try{ first.focus(); }catch(e){ /* noop */ } }
}
function demBatchOneProject(list, action){
  var reqId = list[0] && list[0].reqId;
  if(reqId && list.every(function(d){ return d.reqId === reqId; })) return reqId;
  toast("批量" + action + "时，请只选择同一项目的需求", "warn");
  return null;
}
/* 批量 AI 拆解：行菜单同权限口径（可写、未关闭、未完成）+ 同项目约束（合并确认台的候选/版本按项目算）；
   每条需求单独调用一次拆解（各计 1 次用量），草稿合并进同一个确认台按来源勾选创建 */
function demBatchAiSplit(){
  if(demandAiBusy) return;
  var all = demSelectedItems();
  var list = all.filter(function(d){
    return canWriteDemand(d) && !isClosedDemand(d) && d.status !== "done";
  });
  if(!list.length){ toast("所选需求里没有可拆解的需求（需可写、未关闭且未完成）", "warn"); return; }
  var reqId = demBatchOneProject(list, "拆解");
  if(!reqId) return;
  var todo = list.filter(function(d){ return d.description || d.acceptText; });
  var emptyN = list.length - todo.length;
  if(!todo.length){ toast("所选需求的描述和验收标准都是空的，先补充内容再拆", "warn"); return; }
  UI.showConfirm({
    title:"AI 批量拆解 " + todo.length + " 条需求？",
    msg:"将逐条调用 AI 拆解（每条计 1 次用量），草稿汇总到一个确认台里勾选创建。"
      + (emptyN ? "<br>另有 " + emptyN + " 条描述与验收都是空的，会跳过。" : ""),
    okText:"开始拆解"
  }).then(function(ok){
    if(ok) runDemBatchAiSplit(todo);
  });
}
function runDemBatchAiSplit(todo){
  demandAiBusy = true;
  var quotaHit = false;
  AIProgress.run({
    title: "AI 批量拆解工作项",
    desc: "正在逐条拆解 " + todo.length + " 条需求（每条计 1 次用量）…",
    hint: "每条 20–60 秒，可以随时取消；已拆完的草稿会保留",
    errorText: aiErrMsg,
    request: function(signal){
      var items = [], errs = [];
      return todo.reduce(function(p, d){
        return p.then(function(){
          if(quotaHit) return null;
          if(signal && signal.aborted){
            var ae = new Error("已取消"); ae.aborted = true; throw ae;
          }
          return API.postWithSignal("/api/ai/demands/" + encodeURIComponent(d.id) + "/split", {}, signal)
            .then(function(res){
              items.push({ demand: d, res: res });
            })
            .catch(function(ex){
              if(ex && ex.aborted) throw ex;
              var m = String((ex && ex.message) || "");
              errs.push({ demand: d, error: m });
              /* 额度类失败后面的大概率也会失败：停下保留已拆完的草稿 */
              if(m.indexOf("次数已用完") >= 0 || m.indexOf("额度") >= 0) quotaHit = true;
            });
        });
      }, Promise.resolve()).then(function(){
        if(!items.length){
          throw new Error(errs.length ? errs[0].error : "没有可拆解的需求");
        }
        return { items: items, errs: errs, quotaHit: quotaHit };
      });
    },
    onSuccess: function(out){ openDemBatchAiSplit(out); }
  }).then(function(){
    demandAiBusy = false;
  });
}
/* 批量草稿并入单条确认台：草稿补 demandId/demandTitle 作来源标记，确认台按来源排序、
   创建时按需求分组提交（服务端依赖按 draftIndex 匹配，未选中的前置自动丢线，不用重排） */
function openDemBatchAiSplit(out){
  var drafts = [];
  var usages = [];
  out.items.forEach(function(it){
    (it.res.tasks || []).forEach(function(t){
      var copy = {};
      for(var k in t){ if(Object.prototype.hasOwnProperty.call(t, k)) copy[k] = t[k]; }
      copy.demandId = it.demand.id;
      copy.demandTitle = it.demand.title || "";
      drafts.push(copy);
    });
    if(it.res.usage) usages.push(it.res.usage);
  });
  demandAiDrafts = drafts;
  demandAiCtx = {
    batch: true,
    demand: out.items[0].demand,
    layer: null,
    batchDemands: out.items.map(function(it){ return it.demand; }),
    batchErrors: out.errs || [],
    batchQuotaHit: !!out.quotaHit,
    batchUsages: usages
  };
  renderDemandAiSplit({ usage: usages[0] || null });
  UI.openModal($("dlgDemandAiSplit"));
}
function demBatchMore(anchor){
  var all = demSelectedItems();
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "180px";
  menu.innerHTML = '<div class="menu-title">更多批量操作</div>'
    + '<button class="menu-item" type="button" data-dem-batch-reviewer>更换评审人</button>'
    + '<button class="menu-item" type="button" data-dem-batch-move>移动到项目</button>';
  UI.openPop(menu, anchor, { align:"right", width:200, onClose:function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-batch-reviewer]")){
      UI.closeAllPops();
      var list = all.filter(demInlineWritable);
      if(!list.length){ toast("所选需求里没有可更换评审人的需求", "warn"); return; }
      var reqId = demBatchOneProject(list, "更换评审人");
      if(!reqId) return;
      demReviewerMenu(anchor, { reqId:reqId, reviewerUserId:"", reviewerName:"" }, function(next, name){
        demBatchPost(list,
          function(d){ return "/api/demands/" + encodeURIComponent(d.id) + "/reviewer"; },
          function(d){ return { revision:d.revision, reviewerUserId:next || null }; })
          .then(demBatchFinish);
      });
      return;
    }
    if(e.target.closest("[data-dem-batch-move]")){
      UI.closeAllPops();
      var list2 = all.filter(demandProjectMovable);
      if(!list2.length){ toast("所选需求里没有可更换所属项目的需求", "warn"); return; }
      var reqId2 = demBatchOneProject(list2, "移动项目");
      if(!reqId2) return;
      openProjectScope(anchor, {
        mode:"owner", value:reqId2, title:"批量移动到项目",
        projects:demandMoveTargets(reqId2),
        isProjectDisabled:function(req){ return !canEditReq(req.id); },
        onChange:function(targetReqId){
          if(targetReqId === reqId2) return;
          demBatchMove(list2, targetReqId);
        }
      });
    }
  });
}
function demBatchMove(list, targetReqId){
  var targetName = reqNameById(targetReqId) || targetReqId;
  Promise.all(list.map(function(d){
    return API.get("/api/demands/" + encodeURIComponent(d.id) + "/move-preview", { reqId:targetReqId })
      .then(function(pv){ return { d:d, pv:pv || {} }; })
      .catch(function(ex){ return { d:d, error:(ex && ex.message) || "读取迁移范围失败" }; });
  })).then(function(rs){
    var bad = rs.filter(function(r){ return r.error || (r.pv.blockers || []).filter(Boolean).length; });
    if(bad.length){
      var lines = bad.map(function(r){
        var why = r.error || (r.pv.blockers || []).filter(Boolean).join("；");
        return "· " + esc(r.d.title) + "：" + esc(why);
      });
      UI.showConfirm({
        title:"有需求不能迁移",
        msg:"以下 " + bad.length + " 条需求存在阻断项，本次不会移动任何条目：<br>" + lines.join("<br>"),
        okText:"知道了", cancelText:"关闭", danger:true
      });
      return;
    }
    var tasks = 0, cases = 0, versioned = 0;
    rs.forEach(function(r){
      tasks += Number(r.pv.tasks) || 0;
      cases += Number(r.pv.cases) || 0;
      if(r.pv.versionName) versioned += 1;
    });
    UI.showConfirm({
      title:"移动 " + list.length + " 条需求？",
      msg:"将把这些需求移到「" + esc(targetName) + "」："
        + (tasks ? "工作项 " + tasks + " 项" : "没有工作项随迁")
        + (cases ? "、用例 " + cases + " 条" : "")
        + " 会一起换项目并重新取号"
        + (versioned ? "；" + versioned + " 条已排期需求的原排期会撤销" : "")
        + "。<br>迁移立即生效，不能一键撤回。",
      okText:"确认迁移", danger:true
    }).then(function(ok){
      if(!ok) return;
      demBatchSeqPost(list,
        function(d){ return "/api/demands/" + encodeURIComponent(d.id) + "/move"; },
        function(d){ return { reqId:targetReqId, revision:d.revision }; })
        .then(demBatchFinish);
    });
  }).catch(function(ex){
    toast("读取迁移范围失败：" + (ex.message || "网络异常"), "bad");
  });
}
/* 搜索结果摘要：条数、服务端查询耗时与已应用筛选数；无搜索词时不占一行 */
function demResultMetaHTML(){
  if(!demSmart.q || !demandServerFiltered || demWork.active) return "";
  var f = demFilterCount();
  return '<div class="dem-result-meta"><b>找到 ' + (Number(demandTotal) || 0) + ' 条</b>'
    + '<span class="sep">·</span><span>用时 <b>' + (Number(demandTook) || 0) + ' ms</b></span>'
    + (f ? '<span class="sep">·</span><span>已应用 ' + f + ' 个筛选</span>' : '') + '</div>';
}
function renderDemandTable(){
  var rows = demViewRows(), groups = demGroups();
  pruneDemSelection();
  var hasCond = demFilterCount() > 0 || demSmart.preset !== "all" || !!demSmart.watching;
  if(demandsMeta){
    /* 条数统一由页头胶囊承担；工具条不再重复 */
    demandsMeta.textContent = "";
  }
  if(!demands.length){
    demandBody.innerHTML = UI.emptyState({
      icon: hasCond ? "filterOff" : "inbox",
      title: hasCond ? "没有符合当前视图条件的需求" : "需求池还是空的",
      text: hasCond ? "切换视图，或调整、清空筛选条件后重试。" : "点右上角「新建需求」录入第一条；评审通过后排期到版本。"
    });
    if(hasCond) bindRetry(demandBody, function(){ activateDemPreset("all"); });
    return;
  }
  /* 手机没有横向空间容纳 8 列表格：列表模式改用看板同款需求卡，字段按卡片的标签行折叠 */
  var metaHTML = demResultMetaHTML();
  if(isMobile()){
    demandBody.innerHTML = metaHTML + demandMobileList(rows, groups);
    syncDemCheckboxes();
    return;
  }
  var cols = listPrefs.columns("demand-pool"), labels = listPrefs.labels("demand-pool");
  var anyWritable = rows.some(canWriteDemand);
  var numCols = { expectDate:1, proposedDate:1, wsjf:1, createdAt:1 };
  function pickCell(d){
    /* 只读行不给勾选框，避免选中后被服务端拒绝（P1-2） */
    if(!canWriteDemand(d)) return '<td class="dem-pick-col"></td>';
    return '<td class="dem-pick-col"><input type="checkbox" data-dem-check="' + esc(d.id) + '" aria-label="选择「' + esc(d.title) + '」"></td>';
  }
  function rowHTML(d, grouped){
    return '<tr' + (grouped ? ' class="dem-group-item-row"' : '') + '>' + pickCell(d) + cols.map(function(k){
      return '<td class="dem-col-' + esc(k) + (numCols[k] ? ' num' : '') + '">' + demandCell(d, k) + '</td>';
    }).join("")
      + '<td class="dem-acts-col"><span class="demand-row-acts">' + demandActs(d, { subtle: true }) + '</span></td></tr>';
  }
  var colspan = cols.length + 2;
  function groupHead(g){
    var collapsed = !!demSmart.collapsed["$" + g.key];
    return '<tr class="dem-group-row"><td colspan="' + colspan + '"><button type="button" class="dem-group-toggle" data-dem-group-toggle="' + esc(g.key) + '" aria-expanded="' + (!collapsed) + '">' +
      '<span class="dem-group-caret' + (collapsed ? '' : ' open') + '">' + icon("chevronRight", 12) + '</span>' +
      '<span class="dem-group-name">' + esc(g.label) + '</span>' +
      '<span class="dem-group-count">' + g.rows.length + ' 条</span></button></td></tr>';
  }
  function subGroupHead(g, s){
    var collapsed = !!demSmart.collapsed["$sub:" + g.key + "/" + s.key];
    return '<tr class="dem-subgroup-row"><td colspan="' + colspan + '"><button type="button" class="dem-group-toggle" data-dem-subgroup-toggle="' + esc(g.key + "/" + s.key) + '" aria-expanded="' + (!collapsed) + '">' +
      '<span class="dem-group-caret' + (collapsed ? '' : ' open') + '">' + icon("chevronRight", 12) + '</span>' +
      '<span class="dem-group-name">' + esc(s.label) + '</span>' +
      '<span class="dem-group-count">' + s.rows.length + ' 条</span></button></td></tr>';
  }
  var body = "";
  if(demSmart.group === "none"){
    /* 不直接传 rowHTML：map 的 index 会漏进 grouped 参数，让第 2 行起误带分组缩进 */
    body = rows.map(function(d){ return rowHTML(d, false); }).join("");
  }else{
    body = groups.map(function(g){
      var head = groupHead(g);
      if(demSmart.collapsed["$" + g.key]) return head;
      if(!g.subs.length) return head + g.rows.map(function(d){
        return rowHTML(d, true);
      }).join("");
      return head + g.subs.map(function(s){
        var sc = !!demSmart.collapsed["$sub:" + g.key + "/" + s.key];
        return subGroupHead(g, s) + (sc ? "" : s.rows.map(function(d){
          return rowHTML(d, true);
        }).join(""));
      }).join("");
    }).join("");
  }
  if(demandHasMore){
    body += '<tr class="dem-more-row"><td colspan="' + colspan + '">' +
      '<button class="btn sm" type="button" data-dem-more="table">加载更多（已加载 ' +
      demands.length + ' / 共 ' + demandTotal + ' 条）</button></td></tr>';
  }
  demandBody.innerHTML = metaHTML + '<section class="manager-panel"><div class="tbl-wrap dem-pool-wrap"><table class="manager-tbl dem-pool-table">'
    + '<thead><tr><th class="dem-pick-col">' + (anyWritable ? '<input type="checkbox" data-dem-check-all aria-label="全选当前视图">' : '') + '</th>'
    + cols.map(function(k){
      var label = esc(labels[k] || k);
      if(k === "no") label = '<span title="项目内编号，不同项目可能重复">' + label + '</span>';
      return '<th class="dem-col-' + esc(k) + (numCols[k] ? ' num' : '') + '">' + label + '</th>';
    }).join("") + '<th class="dem-acts-col">操作</th></tr></thead>'
    + '<tbody>' + body + '</tbody></table></div></section>';
  syncDemTableHint();
  syncDemCheckboxes();
}
/* 表格横向有隐藏列时给一句滚动提示：否则用户只看到被裁的半列，以为没有更多 */
function syncDemTableHint(){
  var wrap = demandBody && demandBody.querySelector(".dem-pool-wrap");
  if(!wrap) return;
  var old = wrap.parentNode && wrap.parentNode.querySelector(".dem-tbl-hint");
  var need = wrap.scrollWidth > wrap.clientWidth + 2;
  if(!need){ if(old) old.parentNode.removeChild(old); return; }
  if(old) return;
  var hint = document.createElement("div");
  hint.className = "dem-tbl-hint";
  hint.textContent = "表格可左右滑动，操作列固定在右侧";
  wrap.parentNode.insertBefore(hint, wrap.nextSibling);
}
/* 窗口变窄/侧栏收起时表格才溢出：渲染时算一次不够，resize 后要重新判断提示 */
var demTblHintTimer = null;
window.addEventListener("resize", function(){
  clearTimeout(demTblHintTimer);
  /* 侧栏收起/展开有 240ms 宽度过渡：等布局稳定后再量，否则会把过渡中的宽度当成已溢出 */
  demTblHintTimer = setTimeout(syncDemTableHint, 360);
});

/* ---------- 回收站（P0-1）：软删除记录 30 天，独立子视图 ---------- */
var DEM_REC_REASONS = ["重复创建", "不再需要", "误建", "其他"];
function isPrivilegedRole(){
  var r = rt.currentWs && rt.currentWs.myRole;
  return r === "owner" || r === "admin";
}
function demandIsMine(d){ return !!(rt.currentUser && d && d.createdBy && String(d.createdBy) === String(rt.currentUser.id)); }
function demandCanDelete(d){ return !!d && (demandIsMine(d) || canWriteDemand(d) || isPrivilegedRole()); }
function demRecycleParams(offset, limit){
  return {
    q: demRecycle.q || null,
    reqId: demRecycle.reqId || null,
    deletedBy: demRecycle.deletedBy || null,
    days: demRecycle.days || null,
    offset: offset,
    limit: limit
  };
}
function demRecycleHasCond(){
  return !!(demRecycle.q || demRecycle.reqId || demRecycle.deletedBy || demRecycle.days !== 30);
}
function openDemRecycle(){
  if(rt.currentWs && rt.currentWs.myRole === "viewer"){ toast("只读成员不能查看回收站", "warn"); return; }
  demRecycle.active = true;
  demRecycle.items = [];
  demRecycle.total = 0;
  demRecycle.hasMore = false;
  demRecycle.loading = false;
  demRecycle.seq++;
  demWork.active = false;
  demWork.seq++;
  demConfirm.seq++;
  loadDemRecycle();
}
function closeDemRecycle(){
  if(!demRecycle.active) return;
  demRecycle.active = false;
  demRecycle.seq++;
  render();
  loadDemands({ silent:true });
}
function loadDemRecycle(silent){
  var seq = ++demRecycle.seq;
  demRecycle.loading = true;
  if(!silent) demandBody.innerHTML = UI.skeletonRows(3);
  API.get("/api/demands/recycle", demRecycleParams(0, 20)).then(function(page){
    if(seq !== demRecycle.seq || !demRecycle.active) return;
    demRecycle.items = (page && page.items) || [];
    demRecycle.total = (page && page.total) || 0;
    demRecycle.hasMore = !!(page && page.hasMore);
    demRecycle.loading = false;
    render();
  }).catch(function(ex){
    if(seq !== demRecycle.seq) return;
    demRecycle.loading = false;
    demandBody.innerHTML = UI.emptyState({ icon:"alert", title:"回收站加载失败", text:ex.message || "网络异常，请稍后重试" });
  });
}
function loadMoreDemRecycle(){
  if(!demRecycle.hasMore) return Promise.resolve(false);
  var seq = demRecycle.seq;
  var btn = demandBody.querySelector("[data-dem-rec-more]");
  if(btn){ btn.disabled = true; btn.textContent = "加载中…"; }
  return API.get("/api/demands/recycle", demRecycleParams(demRecycle.items.length, 20)).then(function(page){
    if(seq !== demRecycle.seq || !demRecycle.active) return false;
    var known = {};
    demRecycle.items.forEach(function(r){ known[r.id] = true; });
    ((page && page.items) || []).forEach(function(r){ if(!known[r.id]) demRecycle.items.push(r); });
    demRecycle.total = (page && page.total) || demRecycle.total;
    demRecycle.hasMore = !!(page && page.hasMore);
    render();
    return true;
  }).catch(function(ex){
    toast("加载更多失败：" + (ex.message || "网络异常"), "bad");
    return false;
  });
}
function demRecycleStatusHTML(r){
  var closed = r.status === "closed" || r.status === "rej" || r.status === "canceled" || r.status === "cancelled";
  var text = closed ? ("已关闭" + (r.closeReason ? " · " + closeReasonName(r.closeReason) : "")) : statusName(r.status);
  return '<span class="tag ghost">' + esc(text) + '</span>';
}
function demRecycleRemainHTML(r){
  var n = Number(r.remainDays);
  if(isNaN(n)) return '<span class="muted">—</span>';
  return '<span class="dem-rec-remain' + (n <= 3 ? " is-soon" : "") + '">' + n + ' 天</span>';
}
function demRecycleActs(r){
  var out = '<button class="btn sm soft" type="button" data-dem-rec-restore="' + esc(r.id) + '">恢复</button>';
  if(isPrivilegedRole()) out += '<button class="btn sm ghost danger-text" type="button" data-dem-rec-purge="' + esc(r.id) + '">彻底删除</button>';
  return out;
}
function demRecycleCardHTML(r){
  return '<div class="dem-rec-card">'
    + '<div class="dem-rec-card-top"><span class="dem-rec-name">' + esc(r.title) + '</span>' + demRecycleRemainHTML(r) + '</div>'
    + '<div class="bkl-tags">' + demRecycleStatusHTML(r)
      + (r.projectName ? '<span class="tag ghost">' + esc(r.projectName) + '</span>' : '')
      + (r.priority ? '<span class="tag ghost">' + esc(r.priority) + '</span>' : '') + '</div>'
    + (r.demandNo ? '<div class="dem-rec-sub">' + esc(demandNoText(r.demandNo)) + '</div>' : '')
    + (r.deleteReason ? '<div class="dem-rec-sub">删除原因：' + esc(r.deleteReason) + '</div>' : '')
    + '<div class="dem-rec-meta">' + esc(r.deletedBy || "未知") + ' · ' + esc(r.deletedAt ? fmtTs(r.deletedAt) : "") + '</div>'
    + '<div class="dem-rec-acts">' + demRecycleActs(r) + '</div></div>';
}
function renderDemRecycle(){
  syncModeUI(listPrefs.viewMode("demand-pool"));
  syncDemandsPageHead();
  var projOpts = '<option value="">全部项目</option>' + projectOptionsHTML(rt.reqList || [], demRecycle.reqId);
  var head = '<div class="dem-rec-head">'
    + '<button class="btn sm ghost dem-rec-back" type="button" data-dem-rec-back>← 返回需求池</button>'
    + '<div class="dem-rec-title"><h2>回收站</h2>'
    + '<p>已删除的需求保留 30 天，期间可由创建人或项目管理员恢复；到期后自动彻底删除。</p></div>'
    + '</div>'
    + '<div class="dem-rec-banner">' + icon("infoCircle", 14)
    + '<span>回收站中的需求不会出现在看板、列表和报表中；恢复后回到删除前的状态与归属，关联工作项、用例和文档原样保留。</span></div>'
    + '<div class="dem-rec-tools">'
    + '<input class="input dem-rec-q" type="search" data-dem-rec-q placeholder="搜索标题 / 删除原因 / 编号" aria-label="搜索回收站" value="' + esc(demRecycle.q) + '">'
    + '<select class="mini-select" data-dem-rec-project aria-label="按原项目筛选">' + projOpts + '</select>'
    + '<select class="mini-select" data-dem-rec-by aria-label="按删除人筛选"><option value="">全部删除人</option>'
      + (rt.currentUser ? '<option value="' + esc(rt.currentUser.id) + '"' + (demRecycle.deletedBy === rt.currentUser.id ? " selected" : "") + '>我删除的</option>' : '')
      + '</select>'
    + '<select class="mini-select" data-dem-rec-days aria-label="按删除时间筛选">'
      + [[30, "最近 30 天"], [7, "最近 7 天"], [1, "今天"]].map(function(o){
          return '<option value="' + o[0] + '"' + (demRecycle.days === o[0] ? " selected" : "") + '>' + o[1] + '</option>';
        }).join("")
      + '</select>'
    + (demRecycleHasCond() ? '<button class="link-btn" type="button" data-dem-rec-clear>清空筛选</button>' : '')
    + '</div>';
  var body;
  if(!demRecycle.items.length){
    body = UI.emptyState({
      icon: demRecycleHasCond() ? "filterOff" : "trash",
      title: demRecycleHasCond() ? "没有符合条件的已删除需求" : "回收站还是空的",
      text: demRecycleHasCond() ? "调整或清空筛选后再看。" : "删除需求时会先移入这里，保留 30 天。"
    });
  }else if(isMobile()){
    body = '<div class="dem-rec-list">' + demRecycle.items.map(demRecycleCardHTML).join("")
      + (demRecycle.hasMore ? '<button class="btn sm dem-rec-morecard" type="button" data-dem-rec-more>加载更多</button>' : '') + '</div>';
  }else{
    body = '<section class="manager-panel dem-rec-panel"><div class="tbl-wrap"><table class="manager-tbl dem-rec-tbl">'
      + '<thead><tr><th>需求</th><th>原项目</th><th>删除前状态</th><th>删除人 · 时间</th><th class="num">剩余</th><th>操作</th></tr></thead><tbody>'
      + demRecycle.items.map(function(r){
          return '<tr><td><div class="dem-rec-name">' + esc(r.title) + '</div>'
            + (r.demandNo ? '<div class="dem-rec-sub">' + esc(demandNoText(r.demandNo)) + '</div>' : '')
            + (r.deleteReason ? '<div class="dem-rec-sub">删除原因：' + esc(r.deleteReason) + '</div>' : '') + '</td>'
            + '<td>' + (r.projectName ? esc(r.projectName) : '<span class="muted">—</span>') + '</td>'
            + '<td>' + demRecycleStatusHTML(r) + '</td>'
            + '<td><div>' + esc(r.deletedBy || "未知") + '</div><div class="dem-rec-sub">' + esc(r.deletedAt ? fmtTs(r.deletedAt) : "") + '</div></td>'
            + '<td class="num">' + demRecycleRemainHTML(r) + '</td>'
            + '<td><div class="dem-rec-rowacts">' + demRecycleActs(r) + '</div></td></tr>';
        }).join("")
      + '</tbody></table></div>'
      + (demRecycle.hasMore ? '<div class="dem-rec-more"><button class="btn sm" type="button" data-dem-rec-more>加载更多（已加载 '
        + demRecycle.items.length + ' / 共 ' + demRecycle.total + ' 条）</button></div>' : "")
      + '</section>';
  }
  demandBody.innerHTML = head + body;
}
function recycleRowById(id){
  for(var i = 0; i < demRecycle.items.length; i++) if(demRecycle.items[i].id === id) return demRecycle.items[i];
  return null;
}
function restoreRecycleDemand(id){
  var row = recycleRowById(id);
  API.post("/api/demands/" + encodeURIComponent(id) + "/undelete", {}).then(function(){
    toast("已恢复「" + ((row && row.title) || "需求") + "」到需求池", "fs");
    demandViewCache = { board:null, table:null, gantt:null };
    demRecycle.items = demRecycle.items.filter(function(r){ return r.id !== id; });
    demRecycle.total = Math.max(0, demRecycle.total - 1);
    render();
  }).catch(function(ex){
    toast(ex.message || "恢复失败", "bad");
    if(ex.code === 404 || ex.code === 409) loadDemRecycle(true);
  });
}
function purgeRecycleDemand(id){
  var row = recycleRowById(id);
  UI.showConfirm({
    title:"彻底删除需求",
    msg:"彻底删除「" + esc((row && row.title) || "该需求") + "」？关联工作项、用例、文档、评论与关注都会一并清理，且无法恢复。",
    okText:"彻底删除",
    danger:true
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/demands/" + encodeURIComponent(id) + "/purge").then(function(){
      toast("已彻底删除", "fs");
      demRecycle.items = demRecycle.items.filter(function(r){ return r.id !== id; });
      demRecycle.total = Math.max(0, demRecycle.total - 1);
      render();
    }).catch(function(ex){
      toast(ex.message || "彻底删除失败", "bad");
      if(ex.code === 404 || ex.code === 409) loadDemRecycle(true);
    });
  });
}

/* ---------- 甘特渲染（阶段区间；并行阶段分 lane，缺口用虚线） ---------- */

function demStageName(st){ return DEM_STAGE_NAMES[st] || st; }
function demStageColor(st){ return DEM_STAGE_COLORS[st] || "var(--text-3)"; }
function demGanttLabelW(){ return window.innerWidth <= 900 ? 190 : 320; }
function demgMonthStart(d){ return new Date(d.getFullYear(), d.getMonth(), 1); }
function demgMonthRange(anchor){
  var start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  var end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  return { start:start, end:end, days:GS.dayDiff(end, start) + 1 };
}
function demgStages(d){
  return (d && d.__timeline && d.__timeline.stages) || [];
}
/* 甘特按时间轴起点阅读更直观：组内按 timeline.start 升序，缺时间排最后 */
function demgStartMs(d){
  var s = GS.parseDate(d && d.__timeline && d.__timeline.start);
  return s ? s.getTime() : Number.MAX_SAFE_INTEGER;
}
function demgSortRows(rows){
  return rows.slice().sort(function(a, b){
    return demgStartMs(a) - demgStartMs(b) || String(a.id).localeCompare(String(b.id));
  });
}
function demgAutoRange(rows){
  var min = null, max = null;
  rows.forEach(function(d){
    demgStages(d).forEach(function(s){
      var a = GS.parseDate(s.start), b = GS.parseDate(s.end);
      if(a && (!min || a < min)) min = a;
      if(b && (!max || b > max)) max = b;
    });
  });
  var today = GS.startOfDay(rt.TODAY);
  if(!min) min = today;
  if(!max) max = today;
  if(today < min) min = today;
  if(today > max) max = today;
  var start = GS.addDays(min, -3), end = GS.addDays(max, 3);
  return { start:start, end:end, days:GS.dayDiff(end, start) + 1 };
}
function demgRange(rows){
  demGantt.notice = "";
  if(demGantt.rangeMode === "month"){
    if(!demGantt.anchorMonth) demGantt.anchorMonth = demgMonthStart(rt.TODAY);
    return demgMonthRange(demGantt.anchorMonth);
  }
  var range = demgAutoRange(rows);
  if(range.days > DEMAND_GANTT_MAX_DAYS){
    demGantt.rangeMode = "month";
    demGantt.anchorMonth = demgMonthStart(rt.TODAY);
    demGantt.notice = "时间跨度超过 2 年，已切换到月视图；可用上一月/下一月查看其他区间。";
    return demgMonthRange(demGantt.anchorMonth);
  }
  return range;
}
/* 区间端点靠得近的阶段上下错层，避免同一天交接时叠在一起；泳道数按实际并发自动增长 */
function demgPlace(stages){
  var laneEnd = [], placed = [];
  stages.slice().sort(function(a, b){
    var as = GS.parseDate(a.start), bs = GS.parseDate(b.start);
    var av = as ? as.getTime() : Number.MAX_SAFE_INTEGER;
    var bv = bs ? bs.getTime() : Number.MAX_SAFE_INTEGER;
    return av - bv
      || DEM_STAGE_ORDER.indexOf(a.stage) - DEM_STAGE_ORDER.indexOf(b.stage);
  }).forEach(function(s){
    var start = GS.parseDate(s.start), end = GS.parseDate(s.end);
    if(!start) return;
    if(!end || end < start) end = start;
    var lane = 0;
    while(laneEnd[lane] && start <= laneEnd[lane]) lane++;
    laneEnd[lane] = end;
    placed.push({ stage:s, start:start, end:end, lane:lane });
  });
  return placed;
}
function demgGapSegment(from, to, lane, range, dayW, label){
  if(from > to || to < range.start || from > range.end) return "";
  var s = from < range.start ? range.start : from;
  var e = to > range.end ? range.end : to;
  var off = GS.dayDiff(s, range.start);
  var width = Math.max(2, (GS.dayDiff(e, s) + 1) * dayW - 2);
  var text = (label ? label : "缺口") + " " + GS.fmtShortMonthDay(s) + " → " + GS.fmtShortMonthDay(e);
  return '<span class="demg-gap" style="left:' + (off * dayW + 1) + 'px;width:' + width +
    'px;top:' + (9 + lane * 15) + 'px" title="' + esc(text) + '"></span>';
}
function demgGapsHTML(placed, d, range, dayW){
  var bars = placed.filter(function(p){ return !p.stage.point; })
    .sort(function(a, b){ return a.start - b.start; });
  var html = "";
  for(var i = 1; i < bars.length; i++){
    var prev = bars[i - 1], next = bars[i];
    if(next.start > GS.addDays(prev.end, 1)){
      html += demgGapSegment(GS.addDays(prev.end, 1), GS.addDays(next.start, -1), prev.lane, range, dayW);
    }
  }
  /* 尾部缺口：最后一段结束到今天仍缺记录，按当前卡点补虚线 */
  var tl = d.__timeline || {};
  var stages = demgStages(d);
  var hasDev = stages.some(function(s){ return s.stage === "dev"; });
  var hasTest = stages.some(function(s){ return s.stage === "test"; });
  var released = stages.some(function(s){ return s.stage === "release"; });
  var maxEnd = null;
  placed.forEach(function(p){ if(!maxEnd || p.end > maxEnd) maxEnd = p.end; });
  if(!maxEnd || released || isClosedDemand(d)) return html;
  var today = GS.startOfDay(rt.TODAY);
  var tail = GS.addDays(maxEnd, 1);
  if(tail > today) return html;
  var label = "";
  if(d.status === "plan" && !hasDev) label = "已排期未开工";
  else if(hasDev && (tl.caseCount || 0) > 0 && !hasTest) label = "未执行用例";
  else if(hasDev && (tl.taskCount || 0) > 0 && (tl.taskDone || 0) >= tl.taskCount) label = "待发布";
  if(!label) return html;
  return html + demgGapSegment(tail, today, 1, range, dayW, label);
}
function demgStageTitle(s){
  var start = GS.parseDate(s.start), end = GS.parseDate(s.end);
  var days = start && end ? (GS.dayDiff(end, start) + 1) : 1;
  var span = s.point ? GS.fmtFullDate(start) : (GS.fmtFullDate(start) + " → " + GS.fmtFullDate(end));
  var tail = s.point ? "" : (s.open ? "（已 " + days + " 天，进行中）" : "（" + days + " 天）");
  return demStageName(s.stage) + "：" + span + tail;
}
function demgLabelHTML(d, tl){
  var meta = '<span class="demg-status st-' + esc(d.status) + '"><i></i>' + esc(statusName(d.status)) + '</span>';
  meta += priTagHTML(d.priority || "P2");
  var rn = reqNameById(d.reqId) || "";
  if(rn) meta += '<span class="ellipsis shrink">' + esc(rn) + '</span>';
  var ver = demandVersionName(d);
  if(ver) meta += '<span class="tag ghost">' + esc(ver) + '</span>';
  if(d.categoryId) meta += catTag(d.categoryId);
  if(d.expectDate) meta += '<span>期望 ' + esc(String(d.expectDate).substring(5, 10)) + '</span>';
  if(plannedText(d)) meta += '<span>计划 ' + esc(plannedText(d)) + '</span>';
  var info = [];
  if(tl.taskCount) info.push("工作项 " + (tl.taskDone || 0) + "/" + tl.taskCount);
  if(tl.docCount) info.push("文档 " + tl.docCount);
  if(tl.caseCount){
    /* 未执行与未通过分开报：混成「待通过」会让人以为用例跑过了却没通过 */
    var pend = [];
    if(tl.caseUntested) pend.push("未执行 " + tl.caseUntested);
    if(tl.caseFailed) pend.push("未通过 " + tl.caseFailed);
    info.push("用例 " + tl.caseCount + (pend.length ? "（" + pend.join(" · ") + "）" : ""));
  }
  if(tl.days) info.push("跨度 " + tl.days + " 天");
  return '<button class="gantt-label" type="button" data-dem-detail="' + esc(d.id) + '" title="查看需求详情">' +
    '<span class="gantt-title">' + esc(d.title) + '</span>' +
    '<span class="gantt-meta">' + meta + '</span>' +
    (info.length ? '<span class="gantt-info">' + esc(info.join(" · ")) + '</span>' : '') +
  '</button>';
}
function demgRowHTML(d, range, dayW, totalW){
  var tl = d.__timeline || {};
  var placed = demgPlace(demgStages(d));
  var laneCount = 0;
  placed.forEach(function(p){ if(p.lane + 1 > laneCount) laneCount = p.lane + 1; });
  var rowH = Math.max(56, (laneCount - 1) * 15 + 25);
  var segs = "";
  placed.forEach(function(p){
    var s = p.stage;
    if(p.end < range.start || p.start > range.end) return;
    var s2 = p.start < range.start ? range.start : p.start;
    var e2 = p.end > range.end ? range.end : p.end;
    var off = GS.dayDiff(s2, range.start);
    var span = Math.max(1, GS.dayDiff(e2, s2) + 1);
    var top = 6 + p.lane * 15;
    var title = demgStageTitle(s);
    if(s.point){
      var left = off * dayW + Math.max(0, (dayW - 10) / 2);
      segs += '<button class="demg-point st-' + esc(s.stage) + '" type="button" data-dem-detail="' +
        esc(d.id) + '" style="left:' + left + 'px;top:' + (top + 1) + 'px;--dem-stage-color:' +
        demStageColor(s.stage) + '" title="' + esc(title) + '"></button>';
      return;
    }
    var width = Math.max(4, span * dayW - 1);
    /* 天数取阶段真实区间，不按可视范围裁剪；进行中带 + 表示仍在延续 */
    var segDays = GS.dayDiff(p.end, p.start) + 1;
    var label = width >= DEMG_SEG_LABEL_MIN_W
      ? '<span class="demg-seg-label">' + esc(demStageName(s.stage) + " " + segDays + "天" + (s.open ? "+" : "")) + '</span>'
      : "";
    segs += '<button class="demg-seg st-' + esc(s.stage) + (s.open ? " is-open" : "") +
      '" type="button" data-dem-detail="' + esc(d.id) + '" style="left:' + (off * dayW) +
      'px;width:' + width + 'px;top:' + top + 'px;--dem-stage-color:' + demStageColor(s.stage) +
      '" title="' + esc(title) + '">' + label + '</button>';
  });
  segs += demgGapsHTML(placed, d, range, dayW);
  var expect = GS.parseDate(d.expectDate);
  if(expect && expect >= range.start && expect <= range.end){
    var exOff = GS.dayDiff(expect, range.start);
    segs += '<span class="demg-expect" style="left:' + (exOff * dayW + dayW / 2) +
      'px" title="期望交付 ' + esc(GS.fmtFullDate(expect)) + '"></span>';
  }
  return '<div class="gantt-row demg-row" data-dem-row="' + esc(d.id) +
    '" style="--gantt-row-h:' + rowH + 'px">' +
    demgLabelHTML(d, tl) +
    '<div class="gantt-track demg-track" style="width:' + totalW + 'px">' + segs + '</div>' +
  '</div>';
}
function demgGroupHeadHTML(g){
  var collapsed = !!demSmart.collapsed["$" + g.key];
  return '<div class="gantt-group"><button class="gantt-group-head" type="button" data-dem-group-toggle="' +
    esc(g.key) + '" aria-expanded="' + (!collapsed) + '">' +
    '<span class="gantt-group-caret' + (collapsed ? "" : " open") + '" aria-hidden="true">' + icon("chevronRight", 12) + '</span>' +
    '<span class="gantt-group-name">' + esc(g.label) + '</span>' +
    '<span class="gantt-group-cnt">' + g.rows.length + ' 条</span>' +
  '</button></div>';
}
function demgSubGroupHeadHTML(g, s){
  var collapsed = !!demSmart.collapsed["$sub:" + g.key + "/" + s.key];
  return '<div class="gantt-group"><button class="gantt-group-head depth-2" type="button" data-dem-subgroup-toggle="' +
    esc(g.key + "/" + s.key) + '" aria-expanded="' + (!collapsed) + '">' +
    '<span class="gantt-group-caret' + (collapsed ? "" : " open") + '" aria-hidden="true">' + icon("chevronRight", 12) + '</span>' +
    '<span class="gantt-group-name">' + esc(s.label) + '</span>' +
    '<span class="gantt-group-cnt">' + s.rows.length + ' 条</span>' +
  '</button></div>';
}
function demgLegendHTML(){
  return DEM_STAGE_ORDER.map(function(st){
    return '<span class="gl-item"><i class="demg-legend-dot st-' + st + '"></i>' + demStageName(st) + '</span>';
  }).join("") +
  '<span class="gl-item"><i class="demg-legend-gap"></i>缺口</span>' +
  '<span class="gl-item"><i class="demg-legend-expect"></i>期望交付</span>' +
  '<span class="gantt-legend-hint">阶段取自真实记录，缺失不补 0 天；测试段按开始/结束测试窗口</span>' +
  '<button class="label-help demg-help-btn" type="button" data-demg-help aria-label="查看各阶段统计方法" title="各阶段怎么算">' +
    icon("helpCircle", 13) +
  '</button>';
}
function syncDemGanttControls(){
  if(!demandGanttBar) return;
  var sc = demandGanttBar.querySelector("[data-demg-scale]");
  if(sc) sc.value = demGantt.scale;
  var rg = demandGanttBar.querySelector("[data-demg-range]");
  if(rg) rg.value = demGantt.rangeMode;
  var zm = demandGanttBar.querySelector("[data-demg-zoom]");
  if(zm) zm.value = String(demGantt.zoomDayW);
  var lb = demandGanttBar.querySelector("[data-demg-range-label]");
  if(lb){
    if(demGantt.rangeMode === "month"){
      var anchor = (demGantt.range && demGantt.range.start) || demGantt.anchorMonth || demgMonthStart(rt.TODAY);
      lb.textContent = anchor.getFullYear() + "年" + (anchor.getMonth() + 1) + "月";
    }else{
      lb.textContent = "自动范围";
    }
  }
}
function renderDemandGantt(){
  if(!demandBody) return;
  var rows = demgSortRows(demViewRows());
  var groups = demSmart.group === "none"
    ? [{ key:"", label:"", rows:rows }]
    : demGroups().map(function(g){
        return { key:g.key, label:g.label, rows:demgSortRows(g.rows),
          subs:g.subs.map(function(s){
            return { key:s.key, label:s.label, rows:demgSortRows(s.rows) };
          }) };
      });
  var hasCond = demFilterCount() > 0 || demSmart.preset !== "all" || !!demSmart.watching;
  if(demandsMeta){
    /* 同表格视图：条数由页头胶囊承担 */
    demandsMeta.textContent = "";
  }
  if(!demands.length){
    demGantt.range = null;
    demandBody.innerHTML = UI.emptyState({
      icon: hasCond ? "filterOff" : "calendar",
      title: hasCond ? "没有符合当前视图条件的需求" : "需求池还是空的",
      text: hasCond ? "切换视图，或调整、清空筛选条件后重试。"
        : "点右上角「新建需求」录入第一条；评审通过后排期到版本。"
    });
    if(hasCond) bindRetry(demandBody, function(){ activateDemPreset("all"); });
    syncDemGanttControls();
    return;
  }

  var prevScroll = demandBody.querySelector(".demg-scroll");
  if(prevScroll) demGantt.scrollLeft = prevScroll.scrollLeft;

  var scale = demGantt.scale;
  var dayW = GS.scaleDayW(scale, demGantt.zoomDayW);
  var monthMode = demGantt.rangeMode === "month";
  var range = GS.adjustRange(demgRange(rows), scale);
  var labelW = demGanttLabelW();
  /* 自动范围比视口窄时向右补齐，避免时间轴右侧留一大块空白 */
  var avail = (demandBody.clientWidth || 0) - labelW;
  if(!monthMode && avail > 0 && range.days * dayW < avail){
    var need = Math.ceil((avail - range.days * dayW) / dayW);
    range.end = GS.addDays(range.end, need);
    range.days = GS.dayDiff(range.end, range.start) + 1;
  }
  /* 月视图范围固定是整月，不能再向外扩；改为把每天宽度拉伸到视口宽度，
     否则 31 天 × 28px 只占半屏，右侧留一大块空白（P1-1） */
  if(monthMode && avail > 0 && range.days * dayW < avail){
    dayW = Math.floor((avail / range.days) * 100) / 100;
  }
  var totalW = range.days * dayW;
  demGantt.range = range;
  demGantt.dayW = dayW;

  var todayOff = GS.dayDiff(rt.TODAY, range.start);
  var todayIn = todayOff >= 0 && todayOff < range.days;
  var bodyHTML = "";
  groups.forEach(function(g){
    if(demSmart.group !== "none") bodyHTML += demgGroupHeadHTML(g);
    if(demSmart.group !== "none" && demSmart.collapsed["$" + g.key]) return;
    if(g.subs && g.subs.length){
      g.subs.forEach(function(s){
        bodyHTML += demgSubGroupHeadHTML(g, s);
        if(demSmart.collapsed["$sub:" + g.key + "/" + s.key]) return;
        s.rows.forEach(function(d){ bodyHTML += demgRowHTML(d, range, dayW, totalW); });
      });
    }else{
      g.rows.forEach(function(d){ bodyHTML += demgRowHTML(d, range, dayW, totalW); });
    }
  });

  demandBody.innerHTML =
    (demGantt.notice ? '<p class="gantt-notice">' + esc(demGantt.notice) + '</p>' : "") +
    '<div class="gantt-legend demg-legend">' + demgLegendHTML() + '</div>' +
    '<div class="gantt-scroll demg-scroll">' +
      '<div class="gantt-grid demg-grid is-scale-' + esc(scale) + '" style="--gantt-label-w:' + labelW +
        'px;--gantt-day-w:' + dayW + 'px;--gantt-row-h:56px;--gantt-group-h:32px;">' +
        '<div class="gantt-head">' +
          '<div class="gantt-corner">需求 <span class="gantt-corner-meta">' + rows.length + '</span></div>' +
          '<div class="gantt-axis" style="width:' + totalW + 'px">' +
            GS.headHTML(range, dayW, scale, rt.TODAY_ISO) +
          '</div>' +
        '</div>' +
        '<div class="gantt-body">' + bodyHTML + '</div>' +
        (todayIn
          ? '<div class="gantt-today-col" style="left:calc(var(--gantt-label-w) + ' + (todayOff * dayW) +
              'px);width:' + dayW + 'px"></div>' +
            '<div class="gantt-today" style="left:calc(var(--gantt-label-w) + ' + (todayOff * dayW) + 'px)"></div>'
          : "") +
      '</div>' +
    '</div>' +
    '<div class="demg-foot">' +
      (demandHasMore
        ? '<button class="btn sm" type="button" data-dem-more="gantt">加载更多（已加载 ' +
            demands.length + ' / 共 ' + demandTotal + ' 条）</button>'
        : "") +
    '</div>';

  var sc = demandBody.querySelector(".demg-scroll");
  if(sc){
    var left = demGantt.scrolled ? demGantt.scrollLeft : Math.max(0, todayOff * dayW - 200);
    sc.scrollLeft = left;
    demGantt.scrollLeft = left;
    sc.addEventListener("scroll", function(){ demGantt.scrollLeft = sc.scrollLeft; });
  }
  demGantt.scrolled = true;
  syncDemGanttControls();
}
function demgShiftMonth(delta){
  var base = demGantt.anchorMonth || demgMonthStart(rt.TODAY);
  demGantt.rangeMode = "month";
  demGantt.anchorMonth = new Date(base.getFullYear(), base.getMonth() + delta, 1);
  demGantt.scrollLeft = 0;
  render();
}
function demgScrollToToday(){
  var sc = demandBody && demandBody.querySelector(".demg-scroll");
  if(!sc || !demGantt.range) return;
  var off = Math.max(0, GS.dayDiff(rt.TODAY, demGantt.range.start));
  sc.scrollLeft = Math.max(0, off * demGantt.dayW - 200);
  demGantt.scrollLeft = sc.scrollLeft;
}

/* ---------- 需求弹窗 ---------- */

function syncPriSeg(){
  var seg = $("segDemandPri");
  if(seg) seg.querySelectorAll("[data-dpri]").forEach(function(b){
    var code = b.dataset.dpri;
    b.className = code.toLowerCase();
    b.style.setProperty("--" + code.toLowerCase(), priColor(code));
    b.textContent = priName(code);
    b.setAttribute("aria-pressed", code === formPri);
  });
}
/* WSJF 就地计分：截断口径与保存端一致（前三项 0-10、工作量 1-10）；
   四项齐全才显示得分，摘要行同步示值，留空回落「未评分」 */
function syncWsjfLive(){
  var vals = [dWsjfB.value, dWsjfU.value, dWsjfR.value, dWsjfE.value].map(function(v){
    return String(v == null ? "" : v).trim();
  });
  var complete = vals.every(function(v){ return v !== ""; });
  var score = null;
  if(complete){
    var nums = vals.map(function(v, i){
      return Math.max(i === 3 ? 1 : 0, Math.min(10, Number(v) || 0));
    });
    score = Math.round((nums[0] + nums[1] + nums[2]) * 10 / nums[3]) / 10;
  }
  var live = $("wsjfLive"), meta = $("wsjfMeta");
  if(live){
    live.hidden = score == null;
    if(score != null) live.textContent = "四项齐全：WSJF = " + score;
  }
  if(meta) meta.textContent = score == null ? "未评分 · 选填" : "已评 " + score;
}
function findDemand(id){
  for(var i = 0; i < demands.length; i++) if(demands[i].id === id) return demands[i];
  return null;
}
/* 关注星标可能出现在看板/工作页/待确认等不同缓存里，判断当前状态要跨缓存找 */
function findDemandAnywhere(id){
  var d = findDemand(id);
  if(d) return d;
  var pools = [demWork.items, demConfirm.items];
  for(var p = 0; p < pools.length; p++){
    var list = pools[p] || [];
    for(var i = 0; i < list.length; i++) if(list[i] && list[i].id === id) return list[i];
  }
  if(demandBoard){
    var keys = Object.keys(demandBoard);
    for(var k = 0; k < keys.length; k++){
      var col = demandBoard[keys[k]];
      var items = col && col.items || [];
      for(var j = 0; j < items.length; j++) if(items[j] && items[j].id === id) return items[j];
    }
  }
  return null;
}
/* 分类候选按所选项目过滤。新建/换项目时不再静默替用户选中第一个分类：
   分类是业务判断，默认保持「未分类」，由用户自己决定；
   编辑已有需求时保留原值，分类缓存过期找不到原分类时也保留原 id，
   避免一次普通保存把分类改掉。 */
function syncDemandCatOptions(reqId, selectedId, fallbackFirst, unknownName){
  var cats = (rt.categoriesCache || []).filter(function(c){ return c.projectId === reqId; });
  var known = !!selectedId && cats.some(function(c){ return c.id === selectedId; });
  var keepUnknown = !fallbackFirst && !!selectedId && !known;
  dCategory.innerHTML = '<option value="">未分类</option>' + cats.map(function(c){
    return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
  }).join("") + (keepUnknown ? '<option value="' + esc(selectedId) + '">' + esc(unknownName || "当前分类（列表未加载）") + '</option>' : "");
  var val = (known || keepUnknown) ? selectedId : "";
  dCategory.value = val;
  return val;
}
/* 弹窗一次打开对应一个序号：关掉 A 再打开 B 后，A 迟到的保存响应不能关闭/改写 B */
var demandFormSeq = 0, demandFormBaseline = null, demandAttKit = null;
/* 外部（工作项抽屉 / 治理归因 / AI 按工作项起草）带着预填字段打开新建：
   只预填，用户仍需自己确认提交；onCreated 在写库成功后回调一次 */
var demandPrefill = null, demandCreatedHook = null;
function demandFormAttFiles(){
  return demandAttKit ? demandAttKit.files() : [];
}
function demandFormSnapshot(){
  return JSON.stringify([dReq.value, dTitle.value, demandGetDescContent(), dAccept.value, dSource.value, dProposed.value, dKind.value,
    dCategory.value, dExpect.value, formPri, dWsjfB.value, dWsjfU.value, dWsjfR.value, dWsjfE.value,
    dReviewer ? demReviewerSel.id : "", demandWatchPick.map(function(w){ return w.userId; }),
    demandFormAttFiles().map(function(f){ return f.name + ":" + f.size; })]);
}
function demandFormDirty(){
  return !!demandFormBaseline && demandFormSnapshot() !== demandFormBaseline;
}
/* ---------- 创建时的提醒人 ----------
   只在新建生效：编辑态的名单在详情「提醒人」浮层里维护，表单不重复承载。
   候选取项目花名册（已排除查看者自己），提交人默认接收通知，无需添加。 */
var demandWatchPick = [];
function demandWatchBox(){ var dlg = $("dlgDemand"); return dlg ? dlg.querySelector("[data-dem-form-watch]") : null; }
function renderDemandWatchChips(){
  var box = demandWatchBox();
  if(!box) return;
  var chips = box.querySelector("[data-dem-form-watch-chips]");
  if(!chips) return;
  chips.innerHTML = demandWatchPick.map(function(w){
    return '<span class="dem-watch-chip">' + esc(w.name)
      + '<button type="button" class="dem-watch-chip-x" data-dem-form-watch-remove="' + esc(w.userId)
      + '" aria-label="移除提醒人 ' + esc(w.name) + '">' + icon("close", 10) + '</button></span>';
  }).join("");
}
function syncDemandWatchPicker(){
  var box = demandWatchBox();
  if(!box) return;
  var add = box.querySelector("[data-dem-form-watch-add]");
  if(!add) return;
  var projectId = dReq.value;
  add.disabled = !projectId;
  add.title = projectId ? "从项目成员中选择提醒人" : "先选择所属项目";
}
/* 提醒人也走统一人员浮层：候选仍是项目花名册排除自己和已在名单的人，选中后追加为 chip */
function openDemandWatchPicker(anchor){
  var projectId = dReq.value;
  if(!projectId){ toast("先选择所属项目", "warn"); return; }
  var picked = Object.create(null);
  demandWatchPick.forEach(function(w){ picked[w.userId] = 1; });
  var picker = null;
  function load(){
    if(!picker || !UI.popOpen(picker.el)) return;
    picker.refresh({ loading:true, error:"" });
    loadProjectMembers(rt.currentWs.id, projectId).then(function(roster){
      if(!UI.popOpen(picker.el) || dReq.value !== projectId) return;
      var me = rt.currentUser && rt.currentUser.id;
      var opts = ((roster && roster.members) || []).filter(function(m){
        return m && m.userId && m.userId !== me && !picked[m.userId];
      }).map(memberToOption).filter(function(o){ return !!o.id; });
      picker.refresh({ options:opts, loading:false, error:"", emptyText:"没有可添加的成员（可能已在名单里，或只剩你自己）" });
    }).catch(function(ex){
      if(UI.popOpen(picker.el)) picker.refresh({ loading:false, options:[], error:(ex && ex.message) || "网络异常" });
    });
  }
  picker = openPeoplePicker({
    anchor:anchor, title:"添加提醒人", options:[], loading:true, allowClear:false,
    rec:{ params:{ role:"watcher", title:dTitle.value || "", projectId:projectId, categoryId:dCategory.value || "" } },
    foot:"提醒人只接收这条需求的站内与邮件通知；提交人默认接收，无需重复添加。",
    onRetry:load,
    onPick:function(o){
      if(!o) return;
      demandWatchPick.push({ userId:o.id, name:o.name });
      renderDemandWatchChips();
      syncDemandWatchPicker();
    }
  });
  load();
}
function resetDemandWatchPick(){ demandWatchPick = []; renderDemandWatchChips(); }
/* 评审人候选：项目花名册里可写的人；查看者与只读成员不能通过/拒绝需求，不列入。
   表单用统一人员浮层展示公司 / 部门 / 岗位，候选口径与服务端保持一致。 */
var demReviewerSel = { id:"", name:"" };
var demReviewerCtx = { reqId:"", options:[], loading:false, error:"" };
var demReviewerSeq = 0;
function demandReviewerOptions(projectId){
  return loadProjectMembers(rt.currentWs.id, projectId).then(function(roster){
    var me = rt.currentUser && rt.currentUser.id;
    return ((roster && roster.members) || []).filter(function(m){
      return m && m.userId && m.userId !== me && m.access !== "read";
    }).map(memberToOption).filter(function(o){ return !!o.id; });
  });
}
function demReviewerOption(id, name){
  if(!id) return null;
  var hit = demReviewerCtx.options.filter(function(o){ return o.id === id; })[0];
  return hit || { id:id, name:name || id, subText:"当前评审人 · 已不在候选范围" };
}
function renderDemandReviewerField(){
  if(!dReviewer) return;
  var opt = demReviewerOption(demReviewerSel.id, demReviewerSel.name);
  var projectId = dReq.value;
  var emptySub = !projectId ? "先选择所属项目"
    : demReviewerCtx.loading ? "正在加载项目成员…"
    : demReviewerCtx.error ? "成员加载失败，点击重试"
    : "项目可写成员都可以认领";
  dReviewer.innerHTML = peopleFieldHTML(opt, "未指派", emptySub);
  dReviewer.classList.toggle("is-empty", !opt);
  dReviewer.setAttribute("aria-label", opt ? ("评审人：" + opt.name + "，点击修改") : ("评审人：未指派，" + emptySub));
}
function syncDemandReviewerSelect(selectedId, selectedName){
  if(!dReviewer) return;
  demReviewerSel = { id:selectedId || "", name:selectedName || "" };
  var projectId = dReq.value, seq = ++demReviewerSeq;
  demReviewerCtx = { reqId:projectId, options:[], loading:!!projectId, error:"" };
  if(!projectId || !rt.currentWs){ demReviewerCtx.loading = false; renderDemandReviewerField(); return; }
  renderDemandReviewerField();
  demandReviewerOptions(projectId).then(function(opts){
    if(seq !== demReviewerSeq || dReq.value !== projectId || !dReviewer.isConnected) return;
    demReviewerCtx.options = opts;
    demReviewerCtx.loading = false;
    renderDemandReviewerField();
  }).catch(function(ex){
    if(seq !== demReviewerSeq || !dReviewer.isConnected) return;
    demReviewerCtx.loading = false;
    demReviewerCtx.error = (ex && ex.message) || "网络异常";
    renderDemandReviewerField();
  });
}
function openDemandFormReviewerPicker(anchor){
  if(!anchor || dReviewer.disabled) return;
  var projectId = dReq.value;
  if(!projectId){ toast("先选择所属项目", "warn"); return; }
  var sameProject = demReviewerCtx.reqId === projectId;
  var retain = demReviewerSel.id && !demReviewerCtx.options.some(function(o){ return o.id === demReviewerSel.id; })
    ? { id:demReviewerSel.id, name:demReviewerSel.name || demReviewerSel.id } : null;
  var picker = null;
  function load(){
    if(!picker || !UI.popOpen(picker.el)) return;
    picker.refresh({ loading:true, error:"" });
    demandReviewerOptions(projectId).then(function(opts){
      if(!UI.popOpen(picker.el) || dReq.value !== projectId) return;
      demReviewerCtx = { reqId:projectId, options:opts, loading:false, error:"" };
      var unavailable = demReviewerSel.id && !opts.some(function(o){ return o.id === demReviewerSel.id; })
        ? { id:demReviewerSel.id, name:demReviewerSel.name || demReviewerSel.id } : null;
      picker.refresh({ options:opts, loading:false, error:"", currentId:demReviewerSel.id, currentName:demReviewerSel.name, unavailable:unavailable });
      renderDemandReviewerField();
    }).catch(function(ex){
      if(!UI.popOpen(picker.el)) return;
      demReviewerCtx = { reqId:projectId, options:[], loading:false, error:(ex && ex.message) || "网络异常" };
      picker.refresh({ options:[], loading:false, error:demReviewerCtx.error, currentId:demReviewerSel.id, currentName:demReviewerSel.name, unavailable:retain });
      renderDemandReviewerField();
    });
  }
  picker = openPeoplePicker({
    anchor:anchor, title:"评审人",
    options:sameProject ? demReviewerCtx.options : [],
    loading:!sameProject || demReviewerCtx.loading,
    error:sameProject ? demReviewerCtx.error : "",
    currentId:demReviewerSel.id, currentName:demReviewerSel.name,
    unavailable:retain,
    allowClear:true, clearLabel:"未指派 · 项目可写成员都可以认领",
    rec:{ params:{ role:"reviewer", title:dTitle.value || "", projectId:projectId, categoryId:dCategory.value || "" } },
    foot:"评审人只决定待办归属：指派后进入对方「待我评审」；未指派时项目可写成员可以认领。公司 / 部门 / 岗位仅展示，不改变候选范围。",
    onRetry:load,
    onPick:function(o){
      demReviewerSel = { id:o ? o.id : "", name:o ? o.name : "" };
      renderDemandReviewerField();
    }
  });
  if(!sameProject || demReviewerCtx.loading) load();
}
function closeDemandDialog(){
  demandFormSeq++;
  demandFormBaseline = null;
  demandPrefill = null;
  demandCreatedHook = null;
  if(demandAttKit) demandAttKit.clear();
  editingDemandId = null;
  editingDemandStatus = null;
  editingDemandReqId = null;
  btnSaveDemand.disabled = false;
  UI.closeModal($("dlgDemand"));
}
/* X、Esc、遮罩与路由切换都走这里，避免误关闭丢失填写内容 */
function tryCloseDemandDialog(afterClose){
  function finish(){
    closeDemandDialog();
    if(afterClose) afterClose();
  }
  if(!demandFormDirty()){ finish(); return; }
  UI.showConfirm({
    title: "放弃未保存的修改？",
    msg: "需求内容还没有保存，关闭后填写的内容会丢失。",
    okText: "放弃修改",
    cancelText: "继续编辑"
  }).then(function(ok){ if(ok) finish(); });
}
function openDemandDialog(d){
  if(d && !canWriteDemand(d)){ denyDemandReadOnly(); return; }
  if(!rt.reqList.length){ toast("先在「项目」里创建项目", "warn"); return; }
  var opts = writableReqs();
  if(!opts.length){ toast("你在当前空间没有可写项目，无法提需求", "warn"); return; }
  /* 预填只在新建态生效且用一次；编辑态不带外部回调 */
  var prefill = d ? null : demandPrefill;
  demandPrefill = null;
  if(d) demandCreatedHook = null;
  editingDemandId = d ? d.id : null;
  editingDemandRevision = d ? d.revision : null;
  editingDemandStatus = d ? d.status : "review";
  editingDemandReqId = d ? d.reqId : null;
  editingPlannedStart = d ? d.plannedStart : null;
  editingPlannedEnd = d ? d.plannedEnd : null;
  /* 编辑态候选与列表行内切换同口径：当前项目 + 其他未归档且可写的项目 */
  dReq.innerHTML = projectOptionsHTML(d ? demandMoveTargets(d.reqId) : opts);
  var presetReq = prefill && prefill.reqId && canEditReq(prefill.reqId) ? prefill.reqId : "";
  dReq.value = d ? d.reqId : (presetReq || (rt.demandReqId && canEditReq(rt.demandReqId) ? rt.demandReqId : opts[0].id));
  /* 编辑态可换项目：仅在还有第二个可写项目时放开；迁移范围在提交前二次确认 */
  var canMove = !!d && demandProjectMovable(d) && demandMoveTargets(d.reqId).length > 1;
  dReq.disabled = !!d && !canMove;
  if(dReq.__scopeSelector) dReq.__scopeSelector.sync();
  else dReq.__scopeSelector = mountSingleScope(dReq, {
    mode:"owner",
    title:"所属项目",
    projects:function(){ return editingDemandId ? demandMoveTargets(editingDemandReqId) : writableReqs(); },
    isProjectDisabled:function(r){ return !canEditReq(r.id); }
  });
  var reqHint = $("dReqHint");
  if(reqHint){
    reqHint.hidden = true;
    if(d && canMove){
      reqHint.hidden = false;
      reqHint.textContent = "更换后按目标项目重排编号：工作项与用例一并迁移并重新取号，原排期、版本绑定与测试计划圈选自动解除；关联文档与历史发布记录留在原项目，保存前会再次确认迁移范围";
    }else if(d && d.status !== "done" && !isClosedDemand(d) && !canMove){
      reqHint.hidden = false;
      reqHint.textContent = "没有其他可写项目可迁移";
    }
  }
  dTitle.value = d ? d.title : (prefill && prefill.title ? prefill.title : "");
  var presetDesc = d ? d.description : (prefill && prefill.description ? prefill.description : "");
  ensureDemandDescEditor().then(function(){
    dDesc.style.display = "none";
    demandSetDescContent(presetDesc);
  }).catch(function(){
    /* 编辑器加载失败：降级为可见的纯文本 textarea，描述不能变成看不见也改不了 */
    var raw = presetDesc;
    dDesc.style.display = "";
    dDesc.value = isHtml(raw) ? editorFallbackText(raw) : demandDescText(raw);
    demandUpdateDescCount();
    toast("富文本编辑器加载失败，已降级为纯文本编辑，请检查网络后重试", "warn");
  });
  /* 附件只在新建时在这里收集；编辑态的已有附件在详情「关联」页维护 */
  if(demandAttKit) demandAttKit.clear();
  var attField = $("fDemandAtts");
  if(attField) attField.hidden = !!d;
  dAccept.value = d ? (d.acceptText || "") : (prefill && prefill.acceptText ? prefill.acceptText : "");
  /* 来源联想：候选来自当前已加载需求的来源原值，只提示不代入 */
  var dlSource = $("dlDemandSource");
  if(dlSource){
    var seen = {};
    dlSource.innerHTML = demands.reduce(function(html, x){
      var s = (x.source || "").trim();
      if(!s || seen[s]) return html;
      seen[s] = 1;
      return html + '<option value="' + esc(s) + '"></option>';
    }, "");
  }
  dSource.value = d ? (d.source || "") : "";
  /* 业务提出是过去发生的事实：前端挡掉未来日期，服务端仍会再校验一遍 */
  dProposed.value = d ? (d.proposedDate || "") : "";
  dProposed.max = iso(new Date());
  var presetKind = prefill && prefill.itemKind ? demandKindName(prefill.itemKind) : "";
  var kindOk = !!presetKind && Array.prototype.some.call(dKind.options, function(o){ return o.value === presetKind; });
  dKind.value = d ? demandKindName(d.itemKind) : (kindOk ? presetKind : "新功能");
  /* 分类按所选项目过滤：候选只列该项目下的分类 */
  var presetCatId = prefill && prefill.categoryId ? prefill.categoryId : "";
  syncDemandCatOptions(dReq.value, d ? (d.categoryId || "") : presetCatId, !d && !presetCatId,
    prefill && prefill.categoryName ? prefill.categoryName : "");
  /* 提醒人只在新建时可选；编辑态名单在详情浮层维护，避免表单与浮层两头改。
     第 04 段标题在编辑态改成「谁来评审」，段的其余内容（评审人）仍保留 */
  resetDemandWatchPick();
  var watchField = $("fDemandWatch"), watchTitle = $("demandWatchSecTitle");
  if(watchField) watchField.hidden = !!d;
  if(watchTitle) watchTitle.textContent = d ? "谁来评审" : "谁来评审、提醒谁";
  if(!d) syncDemandWatchPicker();
  /* 评审人：新建与待评审编辑可指派；已进入流转后由流转动作决定，表单不再改 */
  if(dReviewer) dReviewer.disabled = !!d && d.status !== "review";
  syncDemandReviewerSelect(d ? (d.reviewerUserId || "") : "", d ? demReviewerName(d) : "");
  dExpect.value = d ? (d.expectDate || "") : "";
  formPri = d ? (d.priority || "P2")
    : (/^P[0-3]$/.test((prefill && prefill.priority) || "") ? prefill.priority : "P2");
  dWsjfB.value = d && d.wsjfBusiness != null ? d.wsjfBusiness : "";
  dWsjfU.value = d && d.wsjfUrgency != null ? d.wsjfUrgency : "";
  dWsjfR.value = d && d.wsjfRisk != null ? d.wsjfRisk : "";
  dWsjfE.value = d && d.wsjfEffort != null ? d.wsjfEffort : "";
  syncWsjfLive();
  fDemandTitle.classList.remove("invalid");
  demandFormTitle.textContent = d ? "编辑需求" : "新建需求";
  btnSaveDemand.textContent = d ? "保存" : "提交评审";
  var headSub = $("demandHeadSub"), headTag = $("demandHeadTag");
  var aiFrom = prefill && (prefill.aiFrom || (prefill.aiFromTask ? "task" : ""));
  var aiSourceName = aiFrom === "case" ? "测试用例" : (aiFrom === "task" ? "工作项" : "");
  if(headSub) headSub.textContent = d ? "保存后只更新内容，不改变当前状态"
    : (aiSourceName ? "已按当前" + aiSourceName + "由 AI 起草，请核对后提交评审" : "提交后进入待评审，通过后才进入已通过");
  if(headTag) headTag.textContent = d ? statusName(d.status) : "待评审";
  /* 编辑态验收行已挂 AI 生成入口，不再保留「建议填写」提示，避免两个小胶囊并排 */
  var acceptOpt = $("dAcceptOpt");
  if(acceptOpt) acceptOpt.hidden = !!d;
  var footNote = $("demandFootNote");
  if(footNote){
    footNote.hidden = false;
    footNote.textContent = d
      ? "保存后只更新内容，不改变当前状态。"
      : (aiSourceName
        ? (prefill.aiNote ? "AI 说明：" + prefill.aiNote + "；" : "")
          + "已根据当前" + aiSourceName + "起草标题、描述与验收标准，确认或修改后提交；提交成功自动关联到当前" + aiSourceName + "。"
        : "提交后进入待评审。缺验收标准、描述过短或相似需求只做提醒，仍会继续提交。");
  }
  demandUpdateTitleCount();
  demandUpdateAcceptCount();
  btnSaveDemand.disabled = false;
  demandFormSeq++;
  syncPriSeg();
  setDemandFormLocked(!!d && d.status !== "review");
  var lockNote = $("demandLockNote");
  if(lockNote) lockNote.textContent = d && d.status === "done"
    ? "已完成：标题与优先级在详情里改；所属项目、版本与计划日期不再调整。"
    : "已进入流转：标题与类型锁定；来源与业务提出日期可补录，优先级在列表改，交付日期用「调整排期」。";
  demandFormBaseline = demandFormSnapshot();
  updateDemandCheckResume();
  var demandDialog = $("dlgDemand");
  if(demandDialog){
    demandDialog.dataset.aiMode = d ? "edit" : "create";
    /* 表单里也带上目标 id，助手在编辑态同样能定位到这条需求 */
    if(d){ demandDialog.dataset.aiDemand = d.id; } else { delete demandDialog.dataset.aiDemand; }
  }
  UI.openModal(demandDialog, "input");
}
/* 已进入流转的需求只放开说明类字段；标题与类型锁住而不是提交后静默丢弃。
   优先级与期望交付服务端 PUT 同样不落库，改它们要走列表行内或详情事实条的专用端点。 */
function setDemandFormLocked(locked){
  [dTitle, dKind, dExpect, dReviewer].forEach(function(el){ if(el) el.disabled = locked; });
  var seg = $("segDemandPri");
  if(seg){
    seg.classList.toggle("disabled", locked);
    seg.querySelectorAll("[data-dpri]").forEach(function(b){ b.disabled = locked; });
  }
  var note = $("demandLockNote");
  if(note) note.hidden = !locked;
}
function saveDemand(){
  var title = dTitle.value.trim();
  if(!title){
    fDemandTitle.classList.add("invalid");
    try{ dTitle.focus(); }catch(e){ /* noop */ }
    return;
  }
  if(!canEditReq(dReq.value)){ denyDemandReadOnly(); return; }
  var descText = demandGetDescContent();
  if(demandDescText(descText).length > DEM_DESC_MAX){
    toast("需求描述最多 " + DEM_DESC_MAX + " 字，请精简后再提交", "warn");
    try{ dDesc.focus(); }catch(e){ /* noop */ }
    return;
  }
  /* WSJF 可选：留空发 null，服务端只在四项都填时才计分 */
  function wsNum(el, min){
    var raw = String(el.value == null ? "" : el.value).trim();
    if(raw === "") return null;
    var v = Number(raw);
    if(isNaN(v)) v = min;
    return Math.max(min, Math.min(10, v));
  }
  var body = {
    reqId: dReq.value,
    title: title,
    description: descText || null,
    acceptText: dAccept.value.trim() || null,
    source: dSource.value.trim() || null,
    proposedDate: dProposed.value || null,
    itemKind: dKind.value,
    categoryId: dCategory.value || null,
    priority: formPri,
    expectDate: dExpect.value || null,
    plannedStart: editingPlannedStart || null,
    plannedEnd: editingPlannedEnd || null,
    revision: editingDemandRevision,
    wsjfBusiness: wsNum(dWsjfB, 0),
    wsjfUrgency: wsNum(dWsjfU, 0),
    wsjfRisk: wsNum(dWsjfR, 0),
    wsjfEffort: wsNum(dWsjfE, 1)
  };
  /* 名单只在创建时提交；编辑走详情浮层，避免保存时覆盖别人刚调整的名单 */
  if(!editingDemandId) body.watcherIds = demandWatchPick.map(function(w){ return w.userId; });
  /* 评审人只在新建或待评审整单编辑时提交；其他状态服务端也不会改 */
  if(!editingDemandId || editingDemandStatus === "review"){
    body.reviewerUserId = demReviewerSel.id || null;
  }
  /* 只在新建或待评审编辑时体检；已经流转的需求编辑描述时不打断保存 */
  var checkable = !editingDemandId || editingDemandStatus === "review";
  if(checkable && !demandCheckOff()){
    runDemandCheck(body);
    return;
  }
  doSaveDemand(body);
}
function doSaveDemand(body, checkTip){
  var title = body.title;
  btnSaveDemand.disabled = true;
  var seq = demandFormSeq, wasEdit = !!editingDemandId;
  /* 外部入口（工作项抽屉 / 治理归因）只关心“新建成功一次”，失败时保留以便重试 */
  var createdHook = !wasEdit && typeof demandCreatedHook === "function" ? demandCreatedHook : null;
  var moved = wasEdit && !!editingDemandReqId && body.reqId !== editingDemandReqId;
  var fail = function(ex){
    if(seq === demandFormSeq) btnSaveDemand.disabled = false;
    toast(ex && ex.message ? ex.message : "保存失败", "bad");
  };
  /* 描述图片已在新建时上传为草稿，保存时由后端认领 */
  var editId = editingDemandId;
  var savedId = null, savedItemNo = "";
  var attFiles = demandFormAttFiles();
  var done = function(attText){
    toast((!wasEdit ? "已提交评审「" + title + "」"
      : moved ? "已移至「" + reqNameById(body.reqId) + "」并保存"
      : "已更新需求「" + title + "」") + (attText ? "，" + attText : ""), "fs");
    if(checkTip) toast(checkTip, "warn");
    /* 弹窗已被关闭或换成了另一条需求：只刷新列表，不动当前表单 */
    if(seq === demandFormSeq){
      closeDemandDialog();
      if(wasEdit) closeDemandDetailIfOpen();
      /* 新建保存成功：通知主动推荐模块挂出「下一步」条（只读预填，不直接写入） */
      if(!wasEdit && savedId){
        try{
          window.dispatchEvent(new CustomEvent("ds:demand-saved", {
            detail: { id: savedId, title: title, reqId: body.reqId, itemNo: savedItemNo }
          }));
        }catch(e){ /* 无监听方不影响保存 */ }
      }
      /* 聚焦项目时跳到新建需求所在项目；「全部项目」本来就能看到，不切范围。
         编辑迁移则保持原筛选，让这条需求从当前列表里消失即可 */
      if(!wasEdit && rt.demandReqId && body.reqId !== rt.demandReqId){
        rt.demandReqId = body.reqId;
        if(demandReq) demandReq.value = body.reqId;
      }
    }
    /* 编辑是行内动作的延伸：原位刷新，别让整页回到顶部；新建（可能顺带切项目范围）仍从顶部重新加载 */
    if(wasEdit) refreshDemandsInline();
    else loadDemands();
  };
  /* 附件接口要求需求已存在，所以统一在写库成功后再传；返回追加到成功提示的文案 */
  var attach = function(demandId){
    if(!attFiles.length || !demandId) return Promise.resolve("");
    var path = "/api/demands/" + encodeURIComponent(demandId) + "/attachments";
    var ok = 0, failed = 0;
    var chain = Promise.resolve();
    attFiles.forEach(function(f){
      chain = chain.then(function(){
        return uploadAttachment(path, f).then(function(){ ok++; }, function(){ failed++; });
      });
    });
    return chain.then(function(){
      if(failed) toast("附件上传：" + ok + " 个成功，" + failed + " 个失败", "warn");
      return ok ? (ok > 1 ? "附件已上传 " + ok + " 个" : "附件已上传") : "";
    });
  };
  var attachThenDone = function(demandId){
    return attach(demandId).then(function(attText){ done(attText); });
  };
  var attachMissing = function(){
    if(attFiles.length) toast("需求已保存，但附件没有上传，请打开需求在「关联 - 附件」里补传", "warn");
    done();
  };
  var write = function(){
    return editId
      ? API.put("/api/demands/" + encodeURIComponent(editId), body)
      : API.post("/api/demands", body);
  };
  var afterWrite = function(created){
    var targetId = wasEdit ? editId : (created && created.id);
    if(!targetId) return attachMissing();
    if(!wasEdit){
      savedId = targetId;
      savedItemNo = (created && created.itemNo) || "";
      /* 新建保存成功：让推荐关联条把用户勾选的关联随本次保存写入 */
      try{
        window.dispatchEvent(new CustomEvent("ds:demand-created", {
          detail: { id: targetId, title: title, reqId: body.reqId, itemNo: savedItemNo }
        }));
      }catch(e){ /* 无监听方不影响保存 */ }
    }
    if(createdHook && !wasEdit){
      demandCreatedHook = null;
      try{
        createdHook(targetId, { title:title, reqId:body.reqId, itemNo:(created && created.itemNo) || "" });
      }catch(e){ /* 调用方异常不影响需求已保存的事实 */ }
    }
    return attachThenDone(targetId);
  };
  /* 编辑态 409：读最新版本、列出表单差异，由用户决定重新加载还是整单覆盖 */
  var saveConflict = function(){
    return API.get("/api/demands/" + encodeURIComponent(editId)).then(function(fresh){
      if(seq !== demandFormSeq) return null;
      if(!fresh){ toast("保存冲突，且无法读取最新版本；请重新打开需求后重试", "bad"); return null; }
      var labels = demandConflictLabels(body, fresh);
      var diffText = labels.length
        ? "你的表单与最新版本在这些字段不同：" + demandConflictSummary(labels) + "。"
        : "服务器上的内容已变化。";
      return UI.showConfirm({
        title: "需求已被他人修改",
        msg: esc(diffText) + "重新加载会放弃你当前的修改；也可以选择用当前表单覆盖最新版本。",
        okText: "重新加载最新版本",
        cancelText: "用我的修改覆盖"
      }).then(function(reload){
        if(seq !== demandFormSeq) return null;
        if(reload){
          toast("已加载最新版本，表单内容已更新", "warn");
          openDemandDialog(fresh);
          return null;
        }
        return UI.showConfirm({
          title: "覆盖服务器最新版本？",
          msg: "这会用当前表单内容覆盖他人刚刚保存的内容，请确认已核对差异。",
          okText: "覆盖保存",
          cancelText: "继续编辑"
        }).then(function(force){
          if(seq !== demandFormSeq) return null;
          if(!force){
            if(seq === demandFormSeq) btnSaveDemand.disabled = false;
            toast("已取消覆盖保存，表单内容保持不变", "warn");
            return null;
          }
          body.revision = fresh.revision;
          return API.put("/api/demands/" + encodeURIComponent(editId), body).then(afterWrite, function(ex){
            if(seq === demandFormSeq) btnSaveDemand.disabled = false;
            if(ex && ex.code === 409){
              toast("仍与其他修改冲突，请重新加载最新版本后再保存", "warn");
              return null;
            }
            throw ex;
          });
        });
      });
    });
  };
  var save = function(){
    return write().then(afterWrite, function(ex){
      if(!wasEdit || !ex || ex.code !== 409) throw ex;
      return saveConflict();
    });
  };
  /* 换了项目先走两道确认；取消时恢复保存按钮，表单内容保持原样 */
  var gate = moved
    ? confirmDemandMove({ id:editingDemandId, reqId:editingDemandReqId, title:title }, body.reqId).then(function(ok){
        if(!ok){
          if(seq === demandFormSeq) btnSaveDemand.disabled = false;
          return null;
        }
        return save();
      })
    : save();
  return gate.catch(fail);
}

/* ---------- 提交前体检 ----------
   只读检查，不调用 AI、不改内容：缺验收标准、描述过短、P0/P1 缺期望交付、同项目相似需求。
   全部只做提示，不拦截提交；提示随保存结果一起以 toast 展示。 */
var DEMAND_CHECK_OFF_KEY = "hg.demandCheckOff";
var demandCheckCtx = null;
function demandCheckOff(){
  try{ return localStorage.getItem(DEMAND_CHECK_OFF_KEY) === "1"; }catch(e){ return false; }
}
function updateDemandCheckResume(){
  var btn = $("demandCheckResume");
  if(btn) btn.hidden = !demandCheckOff();
}
function setDemandCheckOff(on){
  try{
    if(on) localStorage.setItem(DEMAND_CHECK_OFF_KEY, "1");
    else localStorage.removeItem(DEMAND_CHECK_OFF_KEY);
  }catch(e){ /* 隐私模式写不了就只影响本次会话 */ }
  updateDemandCheckResume();
}
function demandCheckTip(res){
  var issues = (res && res.issues) || [], similar = (res && res.similar) || [];
  var parts = [];
  if(issues.length){
    parts.push(issues.slice(0, 3).map(function(it){ return String(it.title || "有可补充项"); }).join("、")
      + (issues.length > 3 ? " 等 " + issues.length + " 项" : ""));
  }
  if(similar.length) parts.push("发现 " + similar.length + " 条相似需求");
  return parts.length ? "提交前体检提醒：" + parts.join("；") : "";
}
function runDemandCheck(body){
  var seq = demandFormSeq;
  var excludeId = editingDemandId;
  btnSaveDemand.disabled = true;
  API.post("/api/demands/quality-check", {
    reqId: body.reqId,
    title: body.title,
    /* 体检只读文案：内嵌图片的标记片段（含未上传的 pending）不计入描述内容 */
    description: body.description ? demandDescText(body.description) : null,
    acceptText: body.acceptText,
    priority: body.priority,
    expectDate: body.expectDate,
    excludeId: excludeId
  }).then(function(res){
    if(seq !== demandFormSeq) return;
    btnSaveDemand.disabled = false;
    doSaveDemand(body, demandCheckTip(res));
  }).catch(function(ex){
    if(seq !== demandFormSeq) return;
    btnSaveDemand.disabled = false;
    /* 体检是只读增强，失败不拦提交；无权限是真正的写前错误，直接提示 */
    if(ex && ex.code === 403){ toast(ex.message || "没有该项目的访问权限", "bad"); return; }
    toast("提交前体检没跑成，已直接提交", "warn");
    doSaveDemand(body);
  });
}
function openDemandCheck(res, body){
  demandCheckCtx = { res: res, body: body };
  var issues = res.issues || [], similar = res.similar || [];
  var bits = [];
  if(issues.length) bits.push("可以再补 " + issues.length + " 处");
  if(similar.length) bits.push("发现 " + similar.length + " 条相似需求");
  $("dqSummary").textContent = "「" + body.title + "」" + (bits.length ? bits.join("，") + "。" : "没有发现需要提醒的问题。");
  $("dqIssueSec").hidden = !issues.length;
  $("dqIssueCount").textContent = issues.length ? String(issues.length) : "";
  $("dqIssueList").innerHTML = issues.map(function(it){
    return '<div class="dq-item ' + (it.level === "warn" ? "warn" : "info") + '">'
      + '<span class="dq-dot" aria-hidden="true"></span>'
      + '<div class="dq-item-tx"><b>' + esc(it.title) + '</b><p>' + esc(it.detail) + '</p></div>'
      + '<button class="dq-fix" type="button" data-dq-fix="' + esc(it.field) + '">去填写</button>'
      + '</div>';
  }).join("");
  $("dqSimSec").hidden = !similar.length;
  $("dqSimCount").textContent = similar.length ? String(similar.length) : "";
  $("dqSimList").innerHTML = similar.map(function(s){
    var cls = s.status === "plan" ? "plum" : s.status === "done" ? "green" : s.status === "pass" ? "blue" : "";
    var no = demandNoText(s.demandNo);
    return '<div class="dq-sim"><div class="dq-sim-tx">'
      + '<div class="dq-sim-t1">' + (no ? '<span class="dq-sim-no">' + esc(no) + '</span>' : '')
      +   '<b>' + esc(s.title) + '</b></div>'
      + '<div class="dq-sim-meta"><span class="tag ' + cls + '">' + esc(statusName(s.status)) + '</span>'
      +   (s.priority ? '<span class="tag">' + esc(s.priority) + '</span>' : '')
      +   (s.versionName ? '<span>' + esc(s.versionName) + '</span>' : '')
      + '</div>'
      + '<div class="dq-sim-why">标题关键词重合 ' + (Number(s.score) || 0)
      +   '%；如果确认是同一件事，建议取消本次新建，到已有需求里补充，避免重复排期。</div>'
      + '</div><button class="dq-go" type="button" data-dq-view="' + esc(s.id) + '">查看</button></div>';
  }).join("");
  $("dqSkip").checked = false;
  UI.openModal($("dlgDemandCheck"), "#dqBack");
  mountStage1DemandPrecheck(body);
}
function mountStage1DemandPrecheck(body){
  ensureCss(["css/ai-stage1.css", "css/ai-stage2.css"]).then(function(){
    return import("../core/ai-stage1.js");
  }).then(function(m){
    if(!m || !m.mountDemandPrecheck) return;
    m.mountDemandPrecheck({
      dialog: $("dlgDemandCheck"),
      payload: {
        reqId: body.reqId || "",
        title: body.title || "",
        description: body.description ? demandDescText(body.description) : "",
        acceptText: body.acceptText || "",
        priority: body.priority || "",
        expectDate: body.expectDate || "",
        excludeId: editingDemandId || ""
      },
      onApply: function(sug){
        demandCheckCtx = null;
        UI.closeModal($("dlgDemandCheck"));
        applyDemandPrecheckSuggestion(sug);
      },
      onViewSimilar: function(id){
        demandCheckCtx = null;
        UI.closeModal($("dlgDemandCheck"));
        showDemandDetail(id);
      }
    });
  }).catch(function(){ /* 预审增强失败不拦截提交 */ });
}
function applyDemandPrecheckSuggestion(sug){
  if(!sug) return;
  var field = sug.field;
  var val = sug.applyValue == null ? "" : String(sug.applyValue);
  var replaceIfEmpty = sug.applyMode === "replaceIfEmpty";
  if(field === "acceptText"){
    if(!dAccept) return;
    if(replaceIfEmpty && String(dAccept.value || "").trim()){
      toast("验收标准已有内容，已保留原文，可参考预审建议手动补充", "warn");
      focusDemandCheckField("acceptText");
      return;
    }
    dAccept.value = val;
    dAccept.dispatchEvent(new Event("input", { bubbles: true }));
    dAccept.dispatchEvent(new Event("change", { bubbles: true }));
    toast("已填入验收标准建议，可继续修改后提交", "fs");
    return;
  }
  if(field === "description"){
    var curHtml = demandGetDescContent ? demandGetDescContent() : "";
    var curText = curHtml ? String(demandDescText(curHtml) || "").trim() : "";
    if(replaceIfEmpty && curText){
      toast("需求说明已有内容，已保留原文，可参考预审建议手动补充", "warn");
      focusDemandCheckField("description");
      return;
    }
    var html = val.split(/\r?\n/).map(function(line){ return "<p>" + esc(line) + "</p>"; }).join("");
    if(demandSetDescContent) demandSetDescContent(html);
    toast("已填入需求说明结构建议，可继续修改后提交", "fs");
    return;
  }
  if(field === "expectDate"){
    if(!dExpect) return;
    if(replaceIfEmpty && String(dExpect.value || "").trim()){
      toast("期望日期已有值，已保留原值，可参考预审建议手动调整", "warn");
      focusDemandCheckField("expectDate");
      return;
    }
    dExpect.value = val;
    dExpect.dispatchEvent(new Event("input", { bubbles: true }));
    dExpect.dispatchEvent(new Event("change", { bubbles: true }));
    toast("已填入期望日期建议，可继续修改后提交", "fs");
    return;
  }
  focusDemandCheckField(field);
}
function focusDemandCheckField(field){
  var el = field === "acceptText" ? dAccept : field === "description" ? dDesc : field === "expectDate" ? dExpect : null;
  if(!el || el.disabled) return;
  setTimeout(function(){
    try{ el.focus(); }catch(e){ /* noop */ }
    if(el.scrollIntoView) el.scrollIntoView({ block:"center" });
  }, 60);
}
function closeDemandCheck(focusField){
  var ctx = demandCheckCtx;
  demandCheckCtx = null;
  var dlg = $("dlgDemandCheck");
  if(dlg) UI.closeModal(dlg);
  if(focusField && ctx && ctx.res && ctx.res.issues && ctx.res.issues.length){
    focusDemandCheckField(ctx.res.issues[0].field);
  }
}
function bindDemandCheckDialog(){
  var dlg = $("dlgDemandCheck");
  if(!dlg) return;
  /* Esc / 遮罩关闭也清掉上下文，避免下一次打开复用旧的提交内容 */
  dlg.__uiOnClose = function(){ demandCheckCtx = null; };
  if($("dqX")) $("dqX").addEventListener("click", function(){ closeDemandCheck(false); });
  if($("dqBack")) $("dqBack").addEventListener("click", function(){ closeDemandCheck(true); });
  if($("dqStill")) $("dqStill").addEventListener("click", function(){
    if($("dqSkip") && $("dqSkip").checked) setDemandCheckOff(true);
    var ctx = demandCheckCtx;
    demandCheckCtx = null;
    UI.closeModal(dlg);
    if(ctx && ctx.body) doSaveDemand(ctx.body);
  });
  if($("dqIssueList")) $("dqIssueList").addEventListener("click", function(e){
    var btn = e.target.closest("[data-dq-fix]");
    if(!btn) return;
    demandCheckCtx = null;
    UI.closeModal(dlg);
    focusDemandCheckField(btn.dataset.dqFix);
  });
  if($("dqSimList")) $("dqSimList").addEventListener("click", function(e){
    var btn = e.target.closest("[data-dq-view]");
    if(!btn) return;
    var id = btn.dataset.dqView;
    demandCheckCtx = null;
    UI.closeModal(dlg);
    showDemandDetail(id);
  });
  updateDemandCheckResume();
}
function doDemandDelete(d, reason){
  return API.del("/api/demands/" + encodeURIComponent(d.id), { reason: reason || "其他" }).then(function(){
    toast("已移入回收站，30 天内可恢复", "fs");
    demandViewCache = { board:null, table:null, gantt:null };
    demandColExtra = {};
    closeDemandDetailIfOpen();
    if(demRecycle.active) loadDemRecycle(true);
    else refreshDemandsInline();
    return true;
  }).catch(function(ex){
    toast(ex.message || "删除失败", "bad");
    if(ex.code === 409){ closeDemandDetailIfOpen(); refreshDemandsInline(); }
    return false;
  });
}
function openDemandDeleteConfirm(d, info){
  info = info || {};
  var counts = [];
  if(Number(info.taskCount)) counts.push("工作项 " + Number(info.taskCount) + " 项");
  if(Number(info.caseCount)) counts.push("用例 " + Number(info.caseCount) + " 条");
  if(Number(info.docCount)) counts.push("文档 " + Number(info.docCount) + " 篇");
  var countLine = counts.length
    ? "关联 " + counts.join("、") + " 会原样保留，恢复需求后自动回来；彻底删除时才一并清理。"
    : "没有关联工作项、用例或文档，删除只影响这条需求本身。";
  var watchers = Number(info.watcherCount) || 0;
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<form class="sheet xs dem-del-sheet" novalidate>'
    + '<div class="sheet-head"><div style="flex:1 1 auto;min-width:0"><h2>移入回收站？</h2>'
    + '<div class="desc">「' + esc(d.title) + '」将从需求池移除，30 天内可以恢复。</div></div>'
    + '<button class="icon-btn sm" type="button" data-dem-del-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">'
    + '<div class="dem-del-summary">' + icon("infoCircle", 14) + '<span>' + esc(countLine) + '</span></div>'
    + (watchers ? '<div class="dem-del-watch">' + icon("bell", 13) + '<span>有 ' + watchers + ' 位关注人，删除后会收到通知。</span></div>' : '')
    + '<label class="field"><span>删除原因</span><select class="input" data-dem-del-reason>'
      + DEM_REC_REASONS.map(function(r, i){
          return '<option value="' + esc(r) + '"' + (i === 0 ? " selected" : "") + '>' + esc(r) + '</option>';
        }).join("")
      + '</select></label>'
    + '<label class="field"><span>补充说明（选填）</span><input class="input" type="text" data-dem-del-note maxlength="120" placeholder="例如：与 DEM-102 重复，已合并" /></label>'
    + '<p class="foot-note dem-del-note">仅创建人、项目可写成员或空间管理员可恢复；彻底删除仅空间主 / 管理员可操作。到期（30 天）后系统自动彻底删除。</p>'
    + '</div>'
    + '<div class="sheet-foot"><span class="hint"></span>'
    + '<button class="btn" type="button" data-dem-del-x>取消</button>'
    + '<button class="btn danger-solid" type="submit">移入回收站</button></div></form>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  var form = layer.querySelector("form");
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-del-x]")) UI.closeModal(layer);
  });
  form.addEventListener("submit", function(e){
    e.preventDefault();
    var sel = layer.querySelector("[data-dem-del-reason]");
    var note = layer.querySelector("[data-dem-del-note]");
    var reason = (sel ? sel.value : "其他") + (note && note.value.trim() ? "：" + note.value.trim() : "");
    var btn = layer.querySelector('button[type="submit"]');
    if(btn) btn.disabled = true;
    doDemandDelete(d, reason).then(function(ok){
      if(ok){
        UI.closeModal(layer);
        setTimeout(function(){ layer.remove(); }, 220);
      }else if(btn){ btn.disabled = false; }
    });
  });
  UI.openModal(layer, "select");
}
function deleteDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!demandCanDelete(d)){ toast("仅创建人、项目可写成员或空间管理员可删除需求", "warn"); return; }
  API.get("/api/demands/" + encodeURIComponent(id) + "/delete-preview").then(function(info){
    openDemandDeleteConfirm(d, info || {});
  }).catch(function(ex){
    /* 预览失败不堵死入口：退化为简单确认，删除语义仍是移入回收站 */
    UI.showConfirm({
      title:"移入回收站",
      msg:"读取关联影响失败（" + esc(ex.message || "网络异常") + "）。仍要将「" + esc(d.title) + "」移入回收站？",
      okText:"移入回收站",
      danger:true
    }).then(function(ok){ if(ok) doDemandDelete(d, "其他"); });
  });
}

/* ---------- 状态流转 ---------- */

function claimDemandReview(id, btn){
  var d = findDemand(id);
  if(!d) return;
  if(!canWriteDemand(d)){ denyDemandReadOnly(); return; }
  if(btn) btn.disabled = true;
  API.post("/api/demands/" + encodeURIComponent(id) + "/claim-review", {}).then(function(){
    toast("已认领「" + d.title + "」，由你评审", "fs");
    refreshDemandDetailIfOpen(id);
    refreshDemandsInline();
  }).catch(function(ex){
    if(btn) btn.disabled = false;
    toast(ex.message || "认领失败", "bad");
    if(ex.code === 409){ closeDemandDetailIfOpen(); refreshDemandsInline(); }
  });
}
function passDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!canWriteDemand(d)){ denyDemandReadOnly(); return; }
  function doPass(){
    API.post("/api/demands/" + encodeURIComponent(id) + "/pass", { revision: d.revision }).then(function(){
      toast("已通过「" + d.title + "」，可排期进入版本", "fs");
      refreshDemandDetailIfOpen(id);
      refreshDemandsInline();
    }).catch(function(ex){
      toast(ex.message || "操作失败", "bad");
      if(ex.code === 409) refreshDemandDetailIfOpen(id);
    });
  }
  /* 手机端评审通过需二次确认；桌面端保持原有一键通过 */
  if(isMobile() && MOBILE_APPROVALS.review.confirmOnApprove){
    UI.showConfirm({
      title:"确认通过需求",
      msg:"通过后「" + esc(d.title) + "」将进入已通过，可排期进入版本。确定继续？",
      okText:"通过",
      cancelText:"取消"
    }).then(function(ok){ if(ok) doPass(); });
    return;
  }
  doPass();
}
function rejectDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!canWriteDemand(d)){ denyDemandReadOnly(); return; }
  UI.showPrompt({
    title:"评审不通过",
    desc:"原因会记录在需求时间线，需求进入「已关闭 · 评审不通过」，可重新打开再评审。",
    label:"拒绝原因（必填）",
    required:true
  }).then(function(note){
    if(note === null) return;
    if(!note.trim()){ toast("请填写拒绝原因", "warn"); return; }
    API.post("/api/demands/" + encodeURIComponent(id) + "/rej", { note: note.trim(), revision: d.revision }).then(function(){
      toast("已记录评审不通过「" + d.title + "」", "fs");
      refreshDemandDetailIfOpen(id);
      refreshDemandsInline();
    }).catch(function(ex){
      toast(ex.message || "操作失败", "bad");
      if(ex.code === 409) refreshDemandDetailIfOpen(id);
    });
  });
}
function reopenDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!canWriteDemand(d)){ denyDemandReadOnly(); return; }
  API.post("/api/demands/" + encodeURIComponent(id) + "/reopen", { revision: d.revision }).then(function(){
    toast("已重新打开「" + d.title + "」，回到待评审", "fs");
    refreshDemandDetailIfOpen(id);
    refreshDemandsInline();
  }).catch(function(ex){
    toast(ex.message || "操作失败", "bad");
    if(ex.code === 409) refreshDemandDetailIfOpen(id);
  });
}
function unpassDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!canWriteDemand(d)){ denyDemandReadOnly(); return; }
  API.post("/api/demands/" + encodeURIComponent(id) + "/unpass", { revision: d.revision }).then(function(){
    toast("已撤回「" + d.title + "」，回到待评审", "fs");
    refreshDemandDetailIfOpen(id);
    refreshDemandsInline();
  }).catch(function(ex){
    toast(ex.message || "操作失败", "bad");
    if(ex.code === 409) refreshDemandDetailIfOpen(id);
  });
}
function reasonAction(id, action, title, desc){
  var d = findDemand(id);
  if(!d) return;
  if(!canScheduleDemand(d)){ denySchedule(); return; }
  var revision = d.revision;
  UI.showPrompt({ title:title, desc:desc, label:"原因（必填）", required:true, maxLength:500, okText:title }).then(function(note){
    if(note === null) return;
    if(!note.trim()){ toast("请填写原因", "warn"); return; }
    API.post("/api/demands/" + encodeURIComponent(id) + "/" + action, { note:note.trim(), revision:revision }).then(function(){
      toast(title + "成功，关联任务未改变", "fs");
      refreshDemandDetailIfOpen(id);
      drawerDemandOpts.reqId = null;
      refreshDemandsInline();
    }).catch(function(ex){
      toast(ex.message || "操作失败", "bad");
      if(ex.code === 409){ refreshDemandDetailIfOpen(id); refreshDemandsInline(); }
    });
  });
}
function unplanDemand(id){
  reasonAction(id, "unplan", "撤销排期", "退回已通过，清除需求目标版本和计划时间；关联任务的版本与日期保持不变。");
}
function cancelDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!canScheduleDemand(d)){ denySchedule(); return; }
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<div class="sheet xs"><div class="sheet-body"><div class="panel"><div class="panel-head"><h3>关闭需求</h3>'
    + '<button class="icon-btn sm" type="button" data-dem-close-x aria-label="关闭">' + icon("close", 14) + '</button></div>'
    + '<div class="stack"><p class="foot-note">关闭后不能新拆工作项；已有任务不自动取消或改期。关闭原因与关闭前阶段会保留。</p>'
    + '<label class="field"><span>关闭原因</span><select class="input" id="demCloseReason"><option value="cancel">中途取消</option><option value="dup">重复需求</option></select></label>'
    + '<label class="field"><span>原因说明（必填）</span><textarea class="input" id="demCloseNote" rows="4" maxlength="500"></textarea></label>'
    + '<div class="row row-gap"><button class="btn primary" type="button" data-dem-close-ok>确认关闭</button><button class="btn" type="button" data-dem-close-x>取消</button></div>'
    + '</div></div></div></div>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-close-x]")){ UI.closeModal(layer); return; }
    var ok = e.target.closest("[data-dem-close-ok]");
    if(!ok) return;
    var note = layer.querySelector("#demCloseNote").value.trim();
    if(!note){ toast("请填写原因说明", "warn"); layer.querySelector("#demCloseNote").focus(); return; }
    ok.disabled = true;
    API.post("/api/demands/" + encodeURIComponent(id) + "/cancel", {
      note:note, revision:d.revision, closeReason:layer.querySelector("#demCloseReason").value
    }).then(function(){
      UI.closeModal(layer);
      refreshDemandDetailIfOpen(id);
      drawerDemandOpts.reqId = null;
      toast("需求已关闭，关联任务未改变", "fs");
      refreshDemandsInline();
    }).catch(function(ex){
      ok.disabled = false;
      toast(ex.message || "关闭失败", "bad");
      if(ex.code === 409){ UI.closeModal(layer); refreshDemandDetailIfOpen(id); refreshDemandsInline(); }
    });
  });
  UI.openModal(layer, "select");
}
function restoreDemand(id){
  var d = findDemand(id);
  if(!d) return;
  var target = restoreTargetName(d);
  reasonAction(id, "restore", "恢复需求", "恢复至「" + target + "」" + (target === "已通过" ? "，清除原目标版本和计划时间，需要重新排期" : "") + "；已有任务保持不变。");
}

/* ---------- 冻结 / 解冻 / 暂缓（P1-1）：冻结是正交标记，暂缓是关闭原因 ---------- */

function demandFreezeDone(id, msg){
  toast(msg, "fs");
  demandViewCache = { board:null, table:null, gantt:null };
  demandColExtra = {};
  refreshDemandDetailIfOpen(id);
  if(demRecycle.active) loadDemRecycle(true);
  else refreshDemandsInline();
  return id;
}
function demDatePlus(days){
  var dt = new Date();
  dt.setDate(dt.getDate() + (days || 0));
  var m = dt.getMonth() + 1, d = dt.getDate();
  return dt.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d;
}
function lockSheetFrame(title, desc, bodyHTML, okHTML, okCls){
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<form class="sheet xs dem-freeze-sheet" novalidate>'
    + '<div class="sheet-head"><div style="flex:1 1 auto;min-width:0"><h2>' + esc(title) + '</h2>'
    + '<div class="desc">' + desc + '</div></div>'
    + '<button class="icon-btn sm" type="button" data-dem-freeze-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">' + bodyHTML + '</div>'
    + '<div class="sheet-foot"><span class="hint"></span>'
    + '<button class="btn" type="button" data-dem-freeze-x>取消</button>'
    + '<button class="' + (okCls || "btn primary") + '" type="submit">' + okHTML + '</button></div></form>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-freeze-x]")) UI.closeModal(layer);
  });
  UI.openModal(layer, "select");
  return layer;
}
function holdDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!canHoldDemand(d)){ denySchedule(); return; }
  var layer = lockSheetFrame("冻结需求",
    "「" + esc(d.title) + "」留在当前列，暂停编辑、排期与自动完成，已有任务不受影响。",
    '<label class="field"><span>冻结原因（必填）</span>'
      + '<input class="input" type="text" data-dem-hold-reason maxlength="200" placeholder="例如：等待业务方确认口径" /></label>'
    + '<label class="field"><span>预计恢复日期（选填）</span>'
      + '<input class="input" type="date" data-dem-hold-until min="' + esc(demDatePlus(0)) + '" /></label>'
    + '<p class="foot-note">不填恢复日期表示长期冻结；到期只用于提醒，不会自动解冻。</p>',
    icon("lock", 14) + '冻结', "btn primary");
  var form = layer.querySelector("form");
  form.addEventListener("submit", function(e){
    e.preventDefault();
    var reasonEl = layer.querySelector("[data-dem-hold-reason]");
    var untilEl = layer.querySelector("[data-dem-hold-until]");
    var reason = reasonEl ? reasonEl.value.trim() : "";
    if(!reason){ toast("请填写冻结原因", "warn"); if(reasonEl) reasonEl.focus(); return; }
    var until = untilEl && untilEl.value ? untilEl.value : null;
    var btn = form.querySelector('button[type="submit"]');
    if(btn) btn.disabled = true;
    API.post("/api/demands/" + encodeURIComponent(id) + "/hold", {
      revision: d.revision, note: reason, holdUntil: until
    }).then(function(){
      UI.closeModal(layer);
      setTimeout(function(){ layer.remove(); }, 220);
      demandFreezeDone(id, "已冻结「" + d.title + "」" + (until ? "，预计 " + until + " 恢复" : ""));
    }).catch(function(ex){
      if(btn) btn.disabled = false;
      toast(ex.message || "冻结失败", "bad");
      if(ex.code === 409){ UI.closeModal(layer); setTimeout(function(){ layer.remove(); }, 220); demandFreezeDone(id, "需求已被他人修改，已刷新"); }
    });
  });
  var r = layer.querySelector("[data-dem-hold-reason]");
  if(r) setTimeout(function(){ try{ r.focus(); }catch(e){} }, 30);
}
function unholdDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!canScheduleDemand(d)){ denySchedule(); return; }
  UI.showConfirm({
    title:"解除冻结",
    msg:"「" + esc(d.title) + "」将回到原状态，编辑、排期与自动完成恢复；不会自动改期或拆任务。",
    okText:"解除冻结"
  }).then(function(ok){
    if(!ok) return;
    API.post("/api/demands/" + encodeURIComponent(id) + "/unhold", { revision: d.revision }).then(function(){
      demandFreezeDone(id, "已解除冻结「" + d.title + "」");
    }).catch(function(ex){
      toast(ex.message || "解除冻结失败", "bad");
      if(ex.code === 409) demandFreezeDone(id, "需求已被他人修改，已刷新");
    });
  });
}
function deferDemand(id){
  var d = findDemand(id);
  if(!d) return;
  if(!canDeferDemand(d)){ denySchedule(); return; }
  var layer = lockSheetFrame("暂缓待复核",
    "「" + esc(d.title) + "」进入「已关闭 · 暂缓待复核」，到期后在需求池提示复核，需手动恢复。",
    '<label class="field"><span>复核日期（必填）</span>'
      + '<input class="input" type="date" data-dem-defer-date value="' + esc(demDatePlus(7)) + '" min="' + esc(demDatePlus(1)) + '" /></label>'
    + '<label class="field"><span>暂缓原因（必填）</span>'
      + '<textarea class="input" rows="3" data-dem-defer-reason maxlength="500" placeholder="例如：依赖方排期未定，下季度再评估"></textarea></label>'
    + '<p class="foot-note">暂缓不清空关联与排期信息；恢复时回到关闭前阶段。</p>',
    '暂缓', "btn primary");
  var form = layer.querySelector("form");
  form.addEventListener("submit", function(e){
    e.preventDefault();
    var dateEl = layer.querySelector("[data-dem-defer-date]");
    var reasonEl = layer.querySelector("[data-dem-defer-reason]");
    var due = dateEl ? dateEl.value : "";
    var reason = reasonEl ? reasonEl.value.trim() : "";
    if(!due){ toast("请选择复核日期", "warn"); if(dateEl) dateEl.focus(); return; }
    if(!reason){ toast("请填写暂缓原因", "warn"); if(reasonEl) reasonEl.focus(); return; }
    var btn = form.querySelector('button[type="submit"]');
    if(btn) btn.disabled = true;
    API.post("/api/demands/" + encodeURIComponent(id) + "/defer", {
      revision: d.revision, note: reason, decisionDueDate: due
    }).then(function(){
      UI.closeModal(layer);
      setTimeout(function(){ layer.remove(); }, 220);
      demandFreezeDone(id, "已暂缓「" + d.title + "」，" + due + " 复核");
    }).catch(function(ex){
      if(btn) btn.disabled = false;
      toast(ex.message || "暂缓失败", "bad");
      if(ex.code === 409){ UI.closeModal(layer); setTimeout(function(){ layer.remove(); }, 220); demandFreezeDone(id, "需求已被他人修改，已刷新"); }
    });
  });
  var r = layer.querySelector("[data-dem-defer-reason]");
  if(r) setTimeout(function(){ try{ r.focus(); }catch(e){} }, 30);
}
/* 优先级档位固定 P0-P3，显示名随空间优先级配置变化，开弹窗时刷新 */
function syncPlanPriOptions(){
  if(!dpPriority) return;
  dpPriority.innerHTML = PRIORITIES.map(function(p){
    return '<option value="' + p + '">' + p + ' · ' + esc(priName(p)) + '</option>';
  }).join("");
}
function openPlanDialog(id, replan){
  var d = findDemand(id);
  if(!d) return;
  if(!canScheduleDemand(d)){ denySchedule(); return; }
  planDemandId = id;
  planDemandReqId = d.reqId;
  planDemandRevision = d.revision;
  planAction = replan ? "replan" : "plan";
  syncPlanPriOptions();
  if($("demandPlanTitle")) $("demandPlanTitle").textContent = replan ? "调整需求排期" : "安排需求排期";
  btnDoPlan.textContent = replan ? "保存调期" : "排期";
  fDemandPlanVer.classList.remove("invalid");
  dpNote.value = "";
  dpNote.required = !!replan;
  dpNote.placeholder = replan ? "必填：调期原因（不修改关联任务）" : "选填：排期说明";
  dpNote.setAttribute("aria-label", replan ? "调期原因（必填）" : "排期备注（选填）");
  if(dpPlannedStart) dpPlannedStart.value = d.plannedStart || "";
  if(dpPlannedEnd) dpPlannedEnd.value = d.plannedEnd || "";
  if(dpPriority) dpPriority.value = d.priority || "P2";
  resetPlanTasks();
  UI.openModal($("dlgDemandPlan"), "select");
  planVersions = null;
  planVersionsError = "";
  dpVersion.value = "";
  syncPlanVersionTrigger();
  loadPlanVersions(d, id);
}
/* 版本按需求所属项目取（列表模式跨项目，不能复用当前项目的 versions），
   并纳入覆盖该项目的集级版本 */
function loadPlanVersions(d, id){
  id = id || planDemandId;
  planVersionNamesAll = [];
  API.getAllPages("/api/versions", { reqId: d.reqId, includeCovering: 1 }).then(function(list){
    if(planDemandId !== id) return;
    (list || []).forEach(function(v){ versionNames[v.id] = v.name; });
    planVersionNamesAll = versionNamesOf(list || []);
    if(listPrefs.viewMode("demand-pool") === "board") versions = list || [];
    /* 与服务端排期校验同口径：已发布 / 已关闭 / 已取消的版本不能作为目标版本 */
    planVersions = (list || []).filter(function(v){
      return v.status !== "released" && v.status !== "closed" && v.status !== "canceled";
    });
    planVersionsError = "";
    dpVersion.value = d.versionId && planVersions.some(function(v){ return v.id === d.versionId; }) ? d.versionId : "";
    syncPlanVersionTrigger();
    loadPlanTaskCandidates();
  }).catch(function(ex){
    if(planDemandId !== id) return;
    planVersions = [];
    planVersionsError = ex.message || "版本加载失败";
    syncPlanVersionTrigger();
    toast(planVersionsError, "bad");
  });
}
function planVersionLabel(v){
  /* 触发器/选项行都是纯文本：集级身份只能用文字后缀表达，覆盖名单在菜单里看 chip 的 title */
  return v.name + versionSetTextSuffix(v, planDemandReqId) + (v.targetDate ? (" · 目标 " + String(v.targetDate).substring(5, 10)) : "");
}
function syncPlanVersionTrigger(){
  if(!dpVersionBtn) return;
  syncPlanConflictHint();
  var loading = planVersions === null;
  dpVersionBtn.setAttribute("aria-disabled", loading ? "true" : "false");
  dpVersionBtn.setAttribute("aria-label", loading ? "目标版本加载中" : "选择目标版本");
  if(!dpVersionTxt) return;
  var cur = null;
  (planVersions || []).forEach(function(v){ if(v.id === dpVersion.value) cur = v; });
  if(loading){
    dpVersionTxt.textContent = "加载中…";
    dpVersionTxt.classList.add("is-empty");
    return;
  }
  if(planVersionsError){
    dpVersionTxt.textContent = "版本加载失败 · 可先不指定";
    dpVersionTxt.classList.add("is-empty");
    return;
  }
  dpVersionTxt.textContent = cur ? planVersionLabel(cur) : "暂不指定目标版本";
  dpVersionTxt.classList.toggle("is-empty", !cur);
}
/* 计划结束晚于版本目标日期只提示不拦截：排期仍允许先落在晚于目标日的日期上 */
function syncPlanConflictHint(){
  if(!dpPlanConflict) return;
  var end = dpPlannedEnd ? dpPlannedEnd.value : "";
  var cur = null;
  (planVersions || []).forEach(function(v){ if(v.id === dpVersion.value) cur = v; });
  var target = cur && cur.targetDate ? String(cur.targetDate) : "";
  if(!end || !target || end <= target){
    dpPlanConflict.hidden = true;
    dpPlanConflict.textContent = "";
    return;
  }
  dpPlanConflict.textContent = "计划结束 " + end + " 晚于版本「" + cur.name + "」的目标日期 " + target + "，排期后会显示为超期风险。";
  dpPlanConflict.hidden = false;
}
var PLAN_VER_ICON_INFO = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v4M8 4.9v.2"/></svg>';
function planVersionMenuHTML(d){
  var cur = dpVersion.value, canNew = canEditReq(d.reqId);
  var rows = (planVersions || []).map(function(v){
    return '<div class="plan-ver-row">'
      + '<button class="menu-item" type="button" data-plan-ver-pick="' + esc(v.id) + '">'
        + '<span class="plan-ver-txt">' + esc(planVersionLabel(v)) + '</span>'
        + (v.id === cur ? '<span class="k">当前</span>' : '')
      + '</button>'
      + '<button class="plan-ver-detail" type="button" data-plan-ver-detail="' + esc(v.id) + '" title="在新标签页查看版本详情" aria-label="查看版本详情">'
        + PLAN_VER_ICON_INFO + '<span>详情</span></button>'
      + '</div>';
  }).join("");
  var empty = !planVersions || !planVersions.length
    ? '<p class="menu-note">' + (planVersionsError ? "版本加载失败：" + esc(planVersionsError) : "该项目还没有可排期的版本") + '</p>' : "";
  var foot = (planVersionsError ? '<button class="btn sm" type="button" data-plan-ver-retry>重试</button>' : "")
    + (canNew ? '<button class="btn sm" type="button" data-plan-ver-new>' + icon("plus", 13) + '新建版本</button>' : "");
  return '<div class="menu-title">目标版本</div>'
    + '<button class="menu-item" type="button" data-plan-ver-pick="">暂不指定目标版本'
      + (!cur ? '<span class="k">当前</span>' : '') + '</button>'
    + rows + empty
    + (foot ? '<div class="menu-foot">' + foot + '</div>' : "");
}
function openPlanVersionPicker(){
  if(!dpVersionBtn) return;
  var d = findDemand(planDemandId);
  if(!d || planVersions === null) return;
  var opened = document.querySelector(".plan-ver-menu");
  if(opened && opened.__popOpen){ UI.closeAllPops(); return; }
  var menu = document.createElement("div");
  menu.className = "menu plan-ver-menu";
  menu.innerHTML = planVersionMenuHTML(d);
  UI.openPop(menu, dpVersionBtn, { align:"left", width:300, onClose:function(){ menu.remove(); } });
  var newForm = null;
  function openNewForm(){
    newForm = dvCreateForm(menu, "plan", d, {
      allNames: planVersionNamesAll,
      preferredDate: function(){ return (dpPlannedEnd && dpPlannedEnd.value) || d.plannedEnd || d.expectDate || ""; },
      onBack: function(){
        newForm = null;
        menu.innerHTML = planVersionMenuHTML(d);
        var backFirst = menu.querySelector(".menu-item");
        if(backFirst){ try{ backFirst.focus({ preventScroll:true }); }catch(err){ /* noop */ } }
      },
      onCreated: function(v, meta){
        planVersions = (planVersions || []).filter(function(x){ return x.id !== v.id; }).concat([v]);
        if(v.name && planVersionNamesAll.indexOf(v.name) === -1) planVersionNamesAll.push(v.name);
        versionNames[v.id] = v.name;
        dpVersion.value = v.id;
        syncPlanVersionTrigger();
        UI.closeAllPops();
        loadPlanTaskCandidates();
        var isSet = meta && meta.mode === "set";
        var label = isSet ? "项目集版本「" + v.name + "」（覆盖 " + (meta.coverage || []).length + " 个项目）" : "版本「" + v.name + "」";
        toast((meta && meta.ai ? "AI 已推演并创建" : "已新建") + label + "并选为目标版本", "fs");
      }
    });
    menu.innerHTML = dvFormHTML(newForm);
    dvBindSetData(newForm);
    var input = menu.querySelector("#planNewVerName");
    if(input){ try{ input.focus({ preventScroll:true }); }catch(err){ /* noop */ } }
  }
  menu.addEventListener("input", function(e){
    if(newForm) dvFormInput(newForm, e);
  });
  menu.addEventListener("change", function(e){
    if(newForm) dvFormChange(newForm, e);
  });
  menu.addEventListener("click", function(e){
    if(newForm && dvHandleFormClick(newForm, e)) return;
    var nw = e.target.closest("[data-plan-ver-new]");
    if(nw){ openNewForm(); return; }
    var retry = e.target.closest("[data-plan-ver-retry]");
    if(retry){
      planVersions = null;
      planVersionsError = "";
      dpVersion.value = "";
      syncPlanVersionTrigger();
      UI.closeAllPops();
      loadPlanVersions(d);
      return;
    }
    var detail = e.target.closest("[data-plan-ver-detail]");
    if(detail){ openPlanVersionDetail(detail.getAttribute("data-plan-ver-detail")); return; }
    var pick = e.target.closest("[data-plan-ver-pick]");
    if(!pick) return;
    var vid = pick.getAttribute("data-plan-ver-pick") || "";
    UI.closeAllPops();
    if(vid === dpVersion.value) return;
    dpVersion.value = vid;
    syncPlanVersionTrigger();
    loadPlanTaskCandidates();
  });
  menu.addEventListener("keydown", function(e){
    if(e.key !== "Enter") return;
    if(!e.target.closest("#planNewVerName, #planNewVerTarget, #planNewVerOwner")) return;
    if(!newForm || newForm.busy || newForm.aiBusy) return;
    e.preventDefault();
    dvSubmitForm(newForm);
  });
  var first = menu.querySelector(".menu-item");
  if(first){ try{ first.focus({ preventScroll:true }); }catch(err2){ /* noop */ } }
}
/* 版本详情是独立页面：新标签页打开，排期弹窗里已填的内容不被丢弃 */
function openPlanVersionDetail(versionId){
  if(!versionId) return;
  /* 不传项目：覆盖本项目的集级版本宿主在别处，交给版本页反查 */
  var base = String(window.location.href).split("#")[0];
  window.open(base + "#/version?id=" + encodeURIComponent(versionId), "_blank", "noopener");
}
/* ---------- 排期内联带入工作项 ---------- */

function resetPlanTasks(){
  /* 保留 seq：关窗后再开同一需求，旧请求不能覆盖新一轮候选 */
  var seq = planTaskState.seq;
  planTaskState = { seq:seq, versionId:"", loaded:false, loading:false, items:[], selected:{}, query:"", total:0 };
  if(!dpTaskBlock) return;
  dpTaskBlock.hidden = true;
  if(dpTaskPicker) dpTaskPicker.hidden = true;
  if(dpTaskExpandBtn){ dpTaskExpandBtn.hidden = false; dpTaskExpandBtn.setAttribute("aria-expanded", "false"); dpTaskExpandBtn.textContent = "展开选择"; }
  if(dpTaskToggle){ dpTaskToggle.checked = true; dpTaskToggle.disabled = false; }
  if(dpTaskList) dpTaskList.innerHTML = "";
  if(dpTaskSearch) dpTaskSearch.value = "";
  if(dpTaskSummary) dpTaskSummary.textContent = "";
  if(dpTaskEmpty) dpTaskEmpty.hidden = true;
}
function planTaskIds(){
  return planTaskState.items.filter(function(t){ return planTaskState.selected[t.id]; }).map(function(t){ return t.id; });
}
/* 勾选与否只影响本次提交；没有候选或未加载成功时一律不提交 */
function planTasksToAdd(){
  if(!dpTaskBlock || dpTaskBlock.hidden || !planTaskState.loaded) return [];
  if(dpTaskToggle && !dpTaskToggle.checked) return [];
  return planTaskIds();
}
function planTaskSummaryText(){
  if(!planTaskState.loaded) return planTaskState.loading ? "正在查找需求名下的工作项…" : "";
  var total = planTaskState.total || planTaskState.items.length;
  if(dpTaskToggle && !dpTaskToggle.checked) return "本次不加入工作项（共 " + total + " 项候选）";
  var n = planTaskIds().length;
  var cap = planTaskState.total > planTaskState.items.length
    ? "，仅列出前 " + planTaskState.items.length + " 项" : "";
  return "将加入 " + n + " 项（共 " + total + " 项候选，默认勾选未完成" + cap + "）";
}
function hiddenPlanTaskSelected(){
  if(!planTaskState.query.trim() || !dpTaskList) return 0;
  var n = 0;
  dpTaskList.querySelectorAll("[data-dp-task-row]").forEach(function(row){
    if(!row.hidden) return;
    var cb = row.querySelector("[data-dp-task-check]");
    if(cb && cb.checked) n++;
  });
  return n;
}
function syncPlanTaskUI(){
  if(dpTaskSummary) dpTaskSummary.textContent = planTaskSummaryText();
  if(!dpTaskCount) return;
  var total = planTaskState.total || planTaskState.items.length;
  var hidden = hiddenPlanTaskSelected();
  dpTaskCount.textContent = "已选 " + planTaskIds().length + " / 共 " + total + " 项"
    + (hidden ? "（筛选外 " + hidden + " 项也会加入）" : "");
}
function filterPlanTaskRows(){
  if(!dpTaskList) return;
  var q = planTaskState.query.trim().toLowerCase(), shown = 0;
  dpTaskList.querySelectorAll("[data-dp-task-row]").forEach(function(row){
    var match = !q || (row.getAttribute("data-task-title") || "").indexOf(q) !== -1;
    row.hidden = !match;
    if(match) shown++;
  });
  if(dpTaskEmpty) dpTaskEmpty.hidden = shown !== 0;
}
function renderPlanTasks(){
  if(!dpTaskList) return;
  var versionId = planTaskState.versionId;
  dpTaskList.innerHTML = planTaskState.items.map(function(t){
    var bits = [];
    var typeTag = typeBadgeHTML(t.itemType);
    if(typeTag) bits.push(typeTag);
    bits.push(esc(t.owner || "未指派"));
    bits.push(t.boardColumn === "done" ? '<span class="tag tag-success">已完成</span>'
      : '<span class="tag tag-info">' + esc(colName(t.boardColumn)) + '</span>');
    /* 与「补录工作项」弹窗同口径：工作项可同时属于多个版本，列出其他归属避免只看到本版本 */
    var ids = taskVersionIds(t);
    var others = ids.filter(function(vid){ return vid !== versionId; });
    if(others.length){
      bits.push("其他关联：" + esc(others.map(function(vid){
        var name = t.versionNames && t.versionNames[ids.indexOf(vid)];
        return name || vid;
      }).join("、")));
    }
    return '<label class="version-task-row" data-dp-task-row data-task-title="' + esc(String((t.title || "") + " " + (t.owner || "")).toLowerCase()) + '">'
      + '<input type="checkbox" data-dp-task-check="' + esc(t.id) + '"' + (planTaskState.selected[t.id] ? " checked" : "") + ' />'
      + '<span class="version-task-main"><span class="version-task-title"><b>' + esc(t.title) + '</b></span>'
      + '<small>' + bits.join(" · ") + '</small></span></label>';
  }).join("");
  filterPlanTaskRows();
}
/* 候选口径与「补录工作项」一致：只列需求名下尚未绑定该版本的工作项；pass 需求在排期前也能预览 */
function loadPlanTaskCandidates(){
  if(!dpTaskBlock) return;
  var demandId = planDemandId, verId = dpVersion && dpVersion.value;
  if(planAction === "replan" || !demandId || !verId){
    dpTaskBlock.hidden = true;
    return;
  }
  var seq = ++planTaskState.seq;
  planTaskState.versionId = verId;
  planTaskState.loading = true;
  planTaskState.loaded = false;
  planTaskState.items = [];
  planTaskState.selected = {};
  planTaskState.query = "";
  planTaskState.total = 0;
  dpTaskBlock.hidden = false;
  /* 换版本只重置候选与勾选，保留用户已做的「不加工作项」选择 */
  if(dpTaskToggle) dpTaskToggle.disabled = false;
  if(dpTaskExpandBtn){ dpTaskExpandBtn.hidden = false; dpTaskExpandBtn.setAttribute("aria-expanded", "false"); dpTaskExpandBtn.textContent = "展开选择"; }
  if(dpTaskPicker) dpTaskPicker.hidden = true;
  if(dpTaskList) dpTaskList.innerHTML = "";
  if(dpTaskSearch) dpTaskSearch.value = "";
  if(dpTaskEmpty) dpTaskEmpty.hidden = true;
  if(dpTaskSummary) dpTaskSummary.textContent = "正在查找需求名下的工作项…";
  API.getAllPages("/api/demands/" + encodeURIComponent(demandId) + "/version-task-candidates", {
    versionId: verId
  }).then(function(list){
    if(seq !== planTaskState.seq || planDemandId !== demandId) return;
    var items = list || [];
    planTaskState.items = items;
    planTaskState.total = items.length;
    planTaskState.selected = {};
    /* 已完成工作项通常已随历史版本交付，默认不勾，由用户自己决定是否回填 */
    items.forEach(function(t){ if(t.boardColumn !== "done") planTaskState.selected[t.id] = true; });
    planTaskState.loading = false;
    planTaskState.loaded = true;
    if(!items.length){ dpTaskBlock.hidden = true; return; }
    renderPlanTasks();
    syncPlanTaskUI();
  }).catch(function(ex){
    if(seq !== planTaskState.seq) return;
    planTaskState.loading = false;
    planTaskState.loaded = true;
    /* 读候选失败不阻断排期：如实说明，之后仍可在版本页「管理工作项」补录 */
    dpTaskBlock.hidden = false;
    if(dpTaskToggle) dpTaskToggle.disabled = true;
    if(dpTaskExpandBtn) dpTaskExpandBtn.hidden = true;
    if(dpTaskSummary) dpTaskSummary.textContent = "候选工作项加载失败：" + (ex.message || "稍后可在版本页补录");
  });
}
function doPlan(){
  if(!planDemandId) return;
  if(!canScheduleDemand(findDemand(planDemandId))){ denySchedule(); return; }
  var verId = dpVersion.value, start = dpPlannedStart && dpPlannedStart.value, end = dpPlannedEnd && dpPlannedEnd.value;
  if(start && end && start > end){ toast("计划开始日期不能晚于计划结束日期", "warn"); return; }
  if(planAction === "replan" && !dpNote.value.trim()){ toast("请填写调期原因", "warn"); dpNote.focus(); return; }
  /* 候选还在路上时提交会静默丢掉勾选：等一拍再排期 */
  if(dpTaskBlock && !dpTaskBlock.hidden && planTaskState.loading){ toast("正在加载需求名下的工作项，请稍候再提交", "warn"); return; }
  /* 先定下本次要带入的工作项：排期成功后弹窗即关，不能再读勾选状态 */
  var demandId = planDemandId, action = planAction;
  var taskIds = action === "plan" ? planTasksToAdd() : [];
  btnDoPlan.disabled = true;
  API.post("/api/demands/" + encodeURIComponent(demandId) + "/" + action, {
    versionId: verId || null,
    plannedStart: start || null,
    plannedEnd: end || null,
    priority: dpPriority ? dpPriority.value : findDemand(demandId).priority,
    revision: planDemandRevision,
    note: dpNote.value.trim() || null
  }).then(function(){
    finishPlan(demandId, action, verId, taskIds);
  }).catch(function(ex){
    btnDoPlan.disabled = false;
    toast(ex.message || "排期失败", "bad");
    if(ex.code === 409){ UI.closeModal($("dlgDemandPlan")); planDemandId = null; refreshDemandDetailIfOpen(demandId); refreshDemandsInline(); }
  });
}
/* 排期已落库：补关联失败只能单独提示补录入口，不能当成排期失败让用户重试 */
function finishPlan(demandId, action, verId, taskIds){
  btnDoPlan.disabled = false;
  UI.closeModal($("dlgDemandPlan"));
  refreshDemandDetailIfOpen(demandId);
  var dest = verId ? "到「" + versionName(verId) + "」" : "，暂不指定目标版本";
  var label = action === "replan" ? "已调期" : "已排期";
  planDemandId = null;
  drawerDemandOpts.reqId = null;
  refreshDemandsInline();
  if(taskIds && taskIds.length){
    API.post("/api/demands/" + encodeURIComponent(demandId) + "/version-tasks", {
      versionId: verId, taskIds: taskIds
    }).then(function(res){
      var added = Number(res && res.added) || 0, skipped = Number(res && res.skipped) || 0;
      toast(added
        ? label + dest + "，已加入 " + added + " 项工作项" + (skipped ? "，" + skipped + " 项已存在跳过" : "")
        : label + dest + "，所选工作项均已在该版本中", "fs");
    }).catch(function(ex){
      toast(label + dest + "，但工作项带入失败：" + (ex.message || "未知原因") + "；可在版本页「管理工作项」补录", "warn");
    });
    return;
  }
  toast(label + dest + "，关联任务不变", "fs");
}

/* 补录工作项：只新增目标版本关联，不改工作项计划日期；版本页「补录工作项」与已排需求抽屉共用 */
function openDemandVersionBackfill(demandId, versionId, label, opts){
  opts = opts || {};
  var versionLabel = label || versionName(versionId) || versionId;
  function refreshHost(){
    if(opts.onDone){ opts.onDone({}); return; }
    refreshDemandDetailIfOpen(demandId);
    refreshDemandsInline();
  }
  API.getAllPages("/api/demands/" + encodeURIComponent(demandId) + "/version-task-candidates", {
    versionId: versionId
  }).then(function(list){
    var items = list || [], total = items.length;
    if(!total){
      toast(opts.emptyText || "没有可带入的工作项（可能已全部在版本中）", "fs");
      return;
    }
    renderBackfill(items, total);
  }).catch(function(ex){
    toast(ex.message || "候选工作项加载失败", "bad");
    /* 候选端 400/409 表示需求排期或版本前提已过期：刷新宿主，避免继续操作旧数据 */
    if(ex.code === 409 || ex.code === 400) refreshHost();
  });

  function renderBackfill(items, total){
    var selected = {}, query = "", busy = false;
    /* 默认勾选未完成项：已完成工作项通常已随历史版本交付，由用户自己决定是否回填 */
    items.forEach(function(t){ if(t.boardColumn !== "done") selected[t.id] = true; });
    var layer = document.createElement("div");
    layer.className = "modal-layer";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
    UI.setModalCloseGuard(layer, function(){ if(!busy) UI.closeModal(layer); });
    layer.innerHTML = '<div class="sheet version-task-sheet"><div class="sheet-head"><div style="flex:1;min-width:0">'
      + '<h2>把工作项带入「' + esc(versionLabel) + '」？</h2>'
      + '<div class="desc">需求已排期到此版本，关联任务默认不变。勾选后只新增版本关联，不改工作项的计划日期；默认勾选未完成项。</div></div>'
      + '<button class="icon-btn sm" type="button" data-backfill-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
      + '<div class="sheet-body"><div class="version-task-tools">'
      + '<input type="search" placeholder="搜索工作项标题或负责人…" aria-label="搜索候选工作项" data-backfill-search autocomplete="off" />'
      + '<span class="version-task-count" role="status"></span></div>'
      + '<div class="version-task-list"></div>'
      + '<p class="hint" data-backfill-empty hidden>没有匹配的工作项</p>'
      + '<p class="foot-note" data-backfill-cap' + (total > items.length ? "" : " hidden") + '>共 ' + total + ' 项，此处列出前 ' + items.length + ' 项；其余可在版本页「管理工作项」中补录。</p></div>'
      + '<div class="sheet-foot"><button class="btn" type="button" data-backfill-later>稍后再说</button>'
      + '<span style="flex:1"></span><button class="btn primary" type="button" data-backfill-save></button></div></div>';
    var list = layer.querySelector(".version-task-list");
    var countEl = layer.querySelector(".version-task-count");
    var saveBtn = layer.querySelector("[data-backfill-save]");
    function selectedIds(){
      return items.filter(function(t){ return selected[t.id]; }).map(function(t){ return t.id; });
    }
    /* 搜索只隐藏行、不改勾选：明确提示筛选外仍会一并加入，避免误以为只提交可见项 */
    function hiddenSelectedCount(){
      if(!query.trim()) return 0;
      var n = 0;
      list.querySelectorAll("[data-backfill-row]").forEach(function(row){
        if(!row.hidden) return;
        var cb = row.querySelector("[data-backfill-check]");
        if(cb && cb.checked) n++;
      });
      return n;
    }
    function syncCount(){
      var n = selectedIds().length, hidden = hiddenSelectedCount();
      countEl.textContent = "已选 " + n + " / 共 " + total + " 项"
        + (hidden ? "（筛选外 " + hidden + " 项也会加入）" : "");
      saveBtn.disabled = n === 0 || busy;
      saveBtn.textContent = n ? "加入版本（" + n + "）" : "加入版本";
    }
    function rowHTML(t){
      var ids = taskVersionIds(t);
      var others = ids.filter(function(vid){ return vid !== versionId; });
      var bits = [];
      var typeTag = typeBadgeHTML(t.itemType);
      if(typeTag) bits.push(typeTag);
      bits.push(esc(t.owner || "未指派"));
      bits.push(t.boardColumn === "done" ? '<span class="tag tag-success">已完成</span>'
        : '<span class="tag tag-info">' + esc(colName(t.boardColumn)) + '</span>');
      if(others.length){
        bits.push("其他关联：" + esc(others.map(function(vid){
          var name = t.versionNames && t.versionNames[ids.indexOf(vid)];
          return name || vid;
        }).join("、")));
      }
      return '<label class="version-task-row" data-backfill-row data-task-title="' + esc(String((t.title || "") + " " + (t.owner || "")).toLowerCase()) + '">'
        + '<input type="checkbox" data-backfill-check="' + esc(t.id) + '"' + (selected[t.id] ? " checked" : "") + ' />'
        + '<span class="version-task-main"><span class="version-task-title"><b>' + esc(t.title) + '</b></span>'
        + '<small>' + bits.join(" · ") + '</small></span></label>';
    }
    function filterRows(){
      var q = query.trim().toLowerCase(), shown = 0;
      list.querySelectorAll("[data-backfill-row]").forEach(function(row){
        var match = !q || (row.getAttribute("data-task-title") || "").indexOf(q) !== -1;
        row.hidden = !match;
        if(match) shown++;
      });
      layer.querySelector("[data-backfill-empty]").hidden = shown !== 0;
    }
    list.innerHTML = items.map(rowHTML).join("");
    document.body.appendChild(layer);
    filterRows();
    syncCount();
    layer.addEventListener("input", function(e){
      if(busy || !e.target.closest("[data-backfill-search]")) return;
      query = e.target.value;
      filterRows();
      syncCount();
    });
    layer.addEventListener("change", function(e){
      if(busy) return;
      var check = e.target.closest("[data-backfill-check]");
      if(!check) return;
      selected[check.getAttribute("data-backfill-check")] = check.checked;
      syncCount();
    });
    layer.addEventListener("click", function(e){
      if(e.target.closest("[data-backfill-x], [data-backfill-later]")){
        if(busy) return;
        UI.closeModal(layer);
        return;
      }
      var save = e.target.closest("[data-backfill-save]");
      if(!save || save.disabled || busy) return;
      var taskIds = selectedIds();
      if(!taskIds.length) return;
      busy = true;
      syncCount();
      API.post("/api/demands/" + encodeURIComponent(demandId) + "/version-tasks", {
        versionId: versionId, taskIds: taskIds
      }).then(function(res){
        UI.closeModal(layer);
        var added = Number(res && res.added) || 0, skipped = Number(res && res.skipped) || 0;
        toast(added
          ? "已把 " + added + " 项工作项加入「" + versionLabel + "」" + (skipped ? "，" + skipped + " 项已存在跳过" : "")
          : "所选工作项均已在「" + versionLabel + "」中", "fs");
        if(opts.onDone) opts.onDone(res || {});
        else refreshHost();
      }).catch(function(ex){
        busy = false;
        syncCount();
        /* 该端点的 400/409 都是前提已变化（版本冻结、排期变更、任务被删/移走）：关窗并刷新宿主 */
        if(ex.code === 409 || ex.code === 400){
          UI.closeModal(layer);
          toast(ex.message || "带入工作项失败", "bad");
          refreshHost();
          return;
        }
        toast(ex.message || "带入工作项失败", "bad");
      });
    });
    UI.openModal(layer);
  }
}

/* ---------- 添加工作项：新建 / 关联已有 合并为一个下拉入口 ---------- */
function canSplitDemand(d){
  return !!d && canWriteDemand(d) && !isClosedDemand(d) && !d.held && d.status !== "done";
}
function openDemandNewTask(d, layer, id){
  if(!canSplitDemand(d)){ toast("已关闭或已完成的需求不能新拆工作项", "warn"); return; }
  /* 标题与描述先按需求预填（描述取纯文本 + 验收标准），用户可照常改写 */
  var prefillDesc = demandDescText(d.description || "");
  var acceptText = String(d.acceptText || "").trim();
  if(acceptText) prefillDesc += (prefillDesc ? "\n\n" : "") + "验收标准：\n" + acceptText;
  /* 抽屉叠在需求详情之上；关闭抽屉回到详情，关联列表随之刷新 */
  openTaskDrawer("backlog", null, {
    reqId: d.reqId, demandId: d.id, versionIds: d.status === "plan" && d.versionId ? [d.versionId] : [],
    startDate: d.plannedStart, dueDate: d.plannedEnd || d.expectDate,
    categoryId: d.categoryId || null,
    title: d.title || "", description: prefillDesc,
    onClose: function(){ refreshDemandWork(layer, id, d.versionId); }
  });
}
function openDemandAddTaskMenu(anchor, d, layer, id){
  if(!anchor || !d) return;
  if(!canSplitDemand(d)){ toast("已关闭或已完成的需求不能新拆工作项", "warn"); return; }
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "200px";
  menu.innerHTML = '<button class="menu-item" type="button" data-dem-addtask-act="new">' + icon("plus", 14) + '<span>新建工作项</span></button>'
    + '<button class="menu-item" type="button" data-dem-addtask-act="link">' + icon("link", 14) + '<span>关联已有工作项</span></button>'
    + '<div class="menu-note">关联时按标题与描述的字面相似度优先推荐，仅供参考</div>';
  UI.openPop(menu, anchor, { align: "right", width: 220, onClose: function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-dem-addtask-act]");
    if(!b) return;
    UI.closeAllPops();
    if(b.dataset.demAddtaskAct === "new") openDemandNewTask(d, layer, id);
    else openDemandExistingTaskPicker(d, layer, id);
  });
  var first = menu.querySelector(".menu-item");
  if(first){ try{ first.focus(); }catch(e){ /* noop */ } }
}
/* 关联已有工作项：同项目候选按字面相似度优先推荐，多选后批量绑定当前需求。
   推荐只排序提示、不自动勾选；改绑到其他需求的工作项需二次确认。 */
function openDemandExistingTaskPicker(d, layer, id){
  if(!d || !id) return;
  if(!canSplitDemand(d)){ toast("已关闭或已完成的需求不能新建关联任务", "warn"); return; }
  var items = [], selected = {}, busy = false, query = "", reqSeq = 0, searchTimer = null;
  var projectLabel = reqNameById(d.reqId) || "当前项目";
  var modal = document.createElement("div");
  modal.className = "modal-layer";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.__uiOnClose = function(){ setTimeout(function(){ modal.remove(); }, 0); };
  UI.setModalCloseGuard(modal, function(){ if(!busy) UI.closeModal(modal); });
  modal.innerHTML = '<div class="sheet version-task-sheet"><div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2>关联已有工作项</h2>'
    + '<div class="desc">从「' + esc(projectLabel) + '」选择已有工作项关联到本需求。按需求与工作项标题、描述的字面相似度优先推荐，仅供参考，不会自动勾选。</div></div>'
    + '<button class="icon-btn sm" type="button" data-linktask-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="version-task-tools">'
    + '<input type="search" placeholder="搜索工作项标题或负责人…" aria-label="搜索候选工作项" data-linktask-search autocomplete="off" />'
    + '<label class="phase-filter"><span>状态</span><select class="mini-select" data-linktask-state aria-label="按状态筛选">'
    + '<option value="open">未完成</option><option value="">全部状态</option></select></label>'
    + '<span class="version-task-count" role="status"></span></div>'
    + '<div class="version-task-list" data-linktask-list><div class="attach-empty">加载候选工作项…</div></div>'
    + '<p class="hint" data-linktask-empty hidden>没有匹配的工作项</p>'
    + '<p class="foot-note" data-linktask-more hidden>最多显示 100 项，可用搜索缩小范围。</p></div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-linktask-new>' + icon("plus", 13) + ' 新建工作项</button>'
    + '<span style="flex:1"></span><button class="btn" type="button" data-linktask-cancel>取消</button>'
    + '<button class="btn primary" type="button" data-linktask-save></button></div></div>';
  document.body.appendChild(modal);
  UI.openModal(modal, "select");
  var list = modal.querySelector("[data-linktask-list]");
  var countEl = modal.querySelector(".version-task-count");
  var emptyEl = modal.querySelector("[data-linktask-empty]");
  var moreEl = modal.querySelector("[data-linktask-more]");
  var stateSel = modal.querySelector("[data-linktask-state]");
  var saveBtn = modal.querySelector("[data-linktask-save]");

  function visibleIdSet(){
    var vis = {};
    list.querySelectorAll("[data-linktask-row]").forEach(function(row){
      if(row.hidden) return;
      var cb = row.querySelector("[data-linktask-check]");
      if(cb) vis[cb.getAttribute("data-linktask-check")] = true;
    });
    return vis;
  }
  function hiddenSelectedCount(){
    var vis = visibleIdSet();
    return Object.keys(selected).filter(function(tid){ return !vis[tid]; }).length;
  }
  function syncCount(){
    var n = Object.keys(selected).length, hidden = hiddenSelectedCount();
    countEl.textContent = "已选 " + n + " 项" + (hidden ? "（筛选外 " + hidden + " 项也会关联）" : "");
    saveBtn.disabled = n === 0 || busy;
    saveBtn.textContent = n ? "关联选中（" + n + "）" : "关联选中";
  }
  function rowHTML(t){
    var recTag = t.recommended ? '<span class="ver-rec-tag">推荐 · ' + Math.round(Number(t.score) * 100) + '%</span>' : '';
    var meta = [];
    if(t.itemNo) meta.push(esc(t.itemNo));
    var tb = typeBadgeHTML(t.itemType);
    if(tb) meta.push(tb);
    meta.push(esc(t.owner || "未指派"));
    meta.push(t.status === "done"
      ? '<span class="tag tag-success">' + esc(t.statusName || "已完成") + '</span>'
      : '<span class="tag tag-info">' + esc(t.statusName || t.status || "") + '</span>');
    if(t.dueDate) meta.push("截止 " + esc(String(t.dueDate).slice(0, 10)));
    if(t.demandId && t.demandId !== id){
      meta.push('<span class="tag tag-warning" title="当前关联其他需求，确认后会改绑到本需求">现关联：' + esc(t.demandTitle || "其他需求") + '</span>');
    }
    var why = t.recommended
      ? '<small class="version-task-rec-why"><span class="sp-why">' + esc(t.reason || "") + '</span>'
        + (t.lowConfidence ? '<span class="sp-weak">建议核对</span>' : '') + '</small>'
      : (t.snippet ? '<small>' + esc(t.snippet) + '</small>' : "");
    return '<label class="version-task-row' + (t.recommended ? ' is-rec' : '') + '" data-linktask-row data-task-col="' + esc(t.status || "") + '">'
      + '<input type="checkbox" data-linktask-check="' + esc(t.id) + '"' + (selected[t.id] ? " checked" : "") + ' />'
      + '<span class="version-task-main"><span class="version-task-title"><b>' + esc(t.title) + '</b>' + recTag + '</span>'
      + '<small>' + meta.join(" · ") + '</small>' + why + '</span></label>';
  }
  function applyFilters(){
    var state = stateSel.value, shown = 0;
    list.querySelectorAll("[data-linktask-row]").forEach(function(row){
      var col = row.getAttribute("data-task-col") || "";
      var match = !state || (state === "open" ? col !== "done" : true);
      row.hidden = !match;
      if(match) shown++;
    });
    if(!items.length){
      emptyEl.textContent = query ? "没有匹配的工作项" : "暂无可关联的工作项（同项目工作项可能都已关联或不在可见范围）";
      emptyEl.hidden = false;
    } else {
      emptyEl.textContent = "没有匹配的工作项";
      emptyEl.hidden = shown !== 0;
    }
    syncCount();
  }
  function render(){
    list.innerHTML = items.length ? items.map(rowHTML).join("") : "";
    moreEl.hidden = items.length < 100;
    applyFilters();
  }
  function load(q){
    var seq = ++reqSeq;
    if(!items.length) list.innerHTML = '<div class="attach-empty">加载候选工作项…</div>';
    API.get("/api/demands/" + encodeURIComponent(id) + "/task-candidates", { q: q || undefined }).then(function(res){
      if(seq !== reqSeq || !modal.isConnected) return;
      items = ((res && res.items) || []).filter(function(it){ return it && it.id; });
      render();
    }).catch(function(ex){
      if(seq !== reqSeq || !modal.isConnected) return;
      if(!items.length) list.innerHTML = '<div class="attach-empty">' + esc(ex.message || "候选工作项加载失败") + '</div>';
      emptyEl.hidden = true;
      toast(ex.message || "候选工作项加载失败", "bad");
    });
  }
  function submit(){
    var ids = Object.keys(selected);
    if(!ids.length || busy) return;
    busy = true;
    syncCount();
    var refreshHost = function(){
      refreshDemandWork(layer, id, d.versionId);
      refreshDemandsInline();
    };
    API.post("/api/demands/" + encodeURIComponent(id) + "/tasks/bind", { taskIds: ids }).then(function(res){
      UI.closeModal(modal);
      var added = Number(res && res.added) || 0, skipped = Number(res && res.skipped) || 0;
      toast(added
        ? "已关联 " + added + " 项工作项" + (skipped ? "，" + skipped + " 项原本已关联" : "")
        : "所选工作项均已关联本需求", "fs");
      refreshHost();
    }).catch(function(ex){
      busy = false;
      syncCount();
      toast(ex.message || "关联工作项失败", "bad");
      if(ex.code === 400 || ex.code === 404 || ex.code === 409){
        UI.closeModal(modal);
        refreshHost();
      }
    });
  }
  modal.addEventListener("input", function(e){
    if(!e.target.closest("[data-linktask-search]")) return;
    query = String(e.target.value || "").trim();
    if(searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(function(){
      searchTimer = null;
      if(!modal.isConnected) return;
      load(query);
    }, 250);
  });
  modal.addEventListener("change", function(e){
    if(busy) return;
    var check = e.target.closest("[data-linktask-check]");
    if(check){
      var tid = check.getAttribute("data-linktask-check");
      if(check.checked){
        var item = items.filter(function(it){ return it.id === tid; })[0];
        if(item) selected[tid] = item;
      } else {
        delete selected[tid];
      }
      syncCount();
      return;
    }
    if(e.target.closest("[data-linktask-state]")) applyFilters();
  });
  modal.addEventListener("click", function(e){
    if(e.target.closest("[data-linktask-x], [data-linktask-cancel]")){
      if(busy) return;
      UI.closeModal(modal);
      return;
    }
    if(e.target.closest("[data-linktask-new]")){
      if(busy) return;
      UI.closeModal(modal);
      setTimeout(function(){ openDemandNewTask(d, layer, id); }, 0);
      return;
    }
    var save = e.target.closest("[data-linktask-save]");
    if(!save || save.disabled || busy) return;
    var ids = Object.keys(selected);
    if(!ids.length) return;
    var rebind = ids.map(function(tid){ return selected[tid]; })
      .filter(function(it){ return it && it.demandId && it.demandId !== id; });
    if(rebind.length){
      UI.showConfirm({
        title: "改绑所选工作项？",
        msg: "有 " + rebind.length + " 个工作项目前关联了其他需求，确认后会改绑到「" + esc(d.title || "当前需求")
          + "」，原需求的完成状态会重新计算。",
        okText: "确认改绑",
        cancelText: "再看看",
        danger: false
      }).then(function(ok){ if(ok) submit(); });
      return;
    }
    submit();
  });
  load("");
}

/* ---------- 详情（动态弹窗） ---------- */

function attUrl(id){
  return API.url("/api/attachments/" + encodeURIComponent(id) + "/download" +
    (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
}
function attThumbUrl(id){
  return API.url("/api/attachments/" + encodeURIComponent(id) + "/thumb" +
    (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
}
function extOfName(filename){
  var idx = String(filename || "").lastIndexOf(".");
  return idx >= 0 ? String(filename).substring(idx + 1) : "";
}
/* 交付表只展示一个生产发布结论；历史发布压成一行小字，避免 5 列里塞两枚胶囊把表格撑宽 */
/* 有发布事实即算已发布：正式记录的当前生效/部分/回滚/覆盖未知，或人工补录 */
function demandTaskPublished(task){
  return !!(task.publishedAt || task.everPublished === true || task.manualPublished === true
    || (task.publicationState && task.publicationState !== "unpublished")
    || (Array.isArray(task.publicationTargets) && task.publicationTargets.length));
}
function demandPublicationCell(task){
  if(!task) return '<span class="tag ghost">未发布</span>';
  var state = task.publicationState || "unpublished";
  var meta = {
    effective: ["生产生效", "tag-success"],
    partial: ["生产部分生效", "tag-neutral"],
    rolled_back: ["生产已回滚", "tag-neutral"],
    unknown: ["生产覆盖未知", "tag-neutral"]
  }[state];
  var html = meta
    ? '<span class="tag ' + meta[1] + '" title="仅来自正式生产发布记录">' + meta[0] + '</span>'
    : (task.manualPublished === true
      ? '<span class="tag tag-neutral" title="人工补录的历史发布事实，不代表当前生产生效">已发布（人工）</span>'
      : '<span class="tag ghost">未发布</span>');
  if(task.everPublished === true && state !== "effective"){
    html += '<span class="t-sub">曾生产发布</span>';
  }
  return html;
}
function loadDemandTasks(layer, id, targetVersionId){
  var box = layer.querySelector("#demTasks");
  var overview = layer.querySelector("#demandOverviewTasks");
  var relBox = layer.querySelector("#demandRelTasks");
  var count = layer.querySelector("#tabDeliveryCount");
  var progress = layer.querySelector("#demandProgressCount");
  if(!box && !overview && !relBox && !count && !progress) return;
  API.getAllPages("/api/demands/" + encodeURIComponent(id) + "/tasks").then(function(tasks){
    return Promise.all([
      Promise.resolve(tasks),
      API.getAllPages("/api/test-cases/task-coverage", { demandId: id }).catch(function(){ return []; })
    ]);
  }).then(function(results){
    if(!layer.isConnected) return;
    var tasks = results[0] || [];
    var covByTask = {};
    (results[1] || []).forEach(function(r){ covByTask[r.taskId] = r; });
    tasks = tasks || [];
    if(!tasks.length){
      if(count) count.textContent = "0/0";
      if(progress) progress.textContent = "0 / 0 完成";
      if(overview) overview.innerHTML = '<li class="read-empty">尚未添加工作项；点上方「添加工作项」新建或关联已有工作项</li>';
      if(relBox) relBox.innerHTML = '<li class="read-empty">尚未添加工作项；在概览点「添加工作项」可新建或关联已有工作项。</li>';
      if(box) box.innerHTML = '<div class="attach-empty">还没有关联工作项；在概览点「添加工作项」新建，或关联已有工作项。</div>';
      return;
    }
    var published = tasks.filter(function(t){ return t.publicationState === "effective"; }).length;
    var partial = tasks.filter(function(t){ return t.publicationState === "partial"; }).length;
    var historical = tasks.filter(function(t){ return t.everPublished === true; }).length;
    var done = tasks.filter(function(t){ return t.boardColumn === "done"; }).length;
    var delivery = "当前生产全量生效 " + published + " 项，部分生效 " + partial + " 项；曾生产发布 " + historical + " 项";
    if(count) count.textContent = done + "/" + tasks.length;
    if(progress) progress.textContent = done + " / " + tasks.length + " 完成";
    if(overview){
      overview.innerHTML = tasks.slice(0, 3).map(function(t){
        var isDone = t.boardColumn === "done";
        return '<li data-open-task="' + esc(t.id) + '" title="打开工作项详情">'
          + '<span class="ra-time">' + (isDone ? "已完成" : esc(colName(t.boardColumn))) + '</span>'
          + '<span class="ra-txt">' + esc(t.title) + taskPublicationHTML(t)
          + (t.owner ? ' <span class="ra-owner">' + esc(t.owner) + '</span>' : '') + '</span></li>';
      }).join("") + (tasks.length > 3 ? '<li class="read-empty">另有 ' + (tasks.length - 3) + ' 项，可在「交付」页签查看</li>' : "");
    }
    if(relBox){
      relBox.innerHTML = tasks.map(function(t){
        var isDone = t.boardColumn === "done";
        return '<li data-open-task="' + esc(t.id) + '" title="打开工作项详情">'
          + '<span class="ra-time">' + (isDone ? "已完成" : esc(colName(t.boardColumn))) + '</span>'
          + '<span class="ra-txt">' + esc(t.title) + taskPublicationHTML(t)
          + (t.owner ? ' <span class="ra-owner">' + esc(t.owner) + '</span>' : '') + '</span></li>';
      }).join("") + '<li class="read-empty"><button class="link-btn" type="button" data-demand-goto="delivery">在「交付」页签查看用例覆盖与发布证据</button></li>';
    }
    if(!box) return;
    box.innerHTML = '<p class="foot-note">' + esc(delivery) + '（' + published + '/' + tasks.length
      + '）。任务发布不等于需求业务验收；版本为当前计划，实际交付以工作项详情中的版本发布记录为准。</p>'
      + '<div class="dem-evidence-tools"><label class="phase-filter"><span>发布</span>'
      + '<select class="mini-select" data-dem-task-pub aria-label="按发布状态筛选">'
      + '<option value="">全部发布状态</option><option value="published">已发布</option><option value="unpublished">未发布</option>'
      + '</select></label></div>'
      + '<div class="tbl-wrap phase-tbl-wrap"><table class="phase-tbl dem-evidence-tbl"><thead><tr>'
      + '<th>工作项</th><th>项目</th><th>类型</th><th>负责人</th><th>状态</th><th>验证用例</th><th>生产发布</th></tr></thead><tbody>'
      + tasks.map(function(t){
        var isDone = t.boardColumn === "done";
        var verText = taskVersionsText(t) || "未绑版本";
        var verHTML = taskVersionIds(t).length ? taskVersionLinksHTML(t, t.reqId) : esc(verText);
        var mismatch = targetVersionId && taskVersionIds(t).indexOf(targetVersionId) === -1;
        /* 存量跨项目关联时，本表可能出现其他项目的工作项，按工作项自身项目展示 */
        var reqName = reqNameById(t.reqId);
        var reqLinked = !!(t.reqId && reqName !== "无");
        var reqCell = reqLinked
          ? assocLinkHTML("project", t.reqId, reqName)
          : '<span class="muted">—</span>';
        var cov = covByTask[t.id];
        var covCell = !cov || !(cov.caseTotal > 0)
          ? '<span class="tag tag-warning" title="该工作项还没有用例验证；用例可只关联需求，因此不等于需求整体未覆盖">未覆盖</span>'
          : '<span class="tag ' + (cov.failed > 0 ? "tag-danger" : "tag-success") + '" title="工作项级覆盖：' + cov.caseTotal + ' 条用例">'
            + cov.caseTotal + ' 条' + (cov.failed > 0 ? " · " + cov.failed + " 失败" : "")
            + (cov.untested > 0 ? " · " + cov.untested + " 未执行" : "") + '</span>';
        return '<tr data-open-task="' + esc(t.id) + '" data-published="' + (demandTaskPublished(t) ? "1" : "0") + '" title="打开工作项详情">'
          + '<td class="t-title-cell"><div class="t-title">' + esc(t.title) + '</div>'
            + '<div class="t-sub">' + (t.estimateMinutes ? esc(fmtMinutesShort(t.estimateMinutes)) + " · " : "") + verHTML
            + (mismatch ? ' · <span class="tag ghost">未关联目标版本</span>' : '') + '</div></td>'
          + '<td class="t-proj-cell" title="' + esc(reqLinked ? reqName : "未归属项目") + '">' + reqCell + '</td>'
          + '<td>' + typeBadgeHTML(t.itemType) + '</td>'
          + '<td>' + esc(t.owner || "—") + '</td>'
          + '<td>' + (isDone ? '<span class="tag tag-success">已完成</span>'
            : '<span class="tag tag-info">' + esc(colName(t.boardColumn)) + '</span>') + '</td>'
          + '<td>' + covCell + '</td>'
          + '<td>' + demandPublicationCell(t) + '</td>'
          + '</tr>';
      }).join("")
      + '</tbody></table></div>';
    var pubSel = box.querySelector("[data-dem-task-pub]");
    if(pubSel) pubSel.addEventListener("change", function(){
      var v = pubSel.value;
      box.querySelectorAll("tbody tr[data-open-task]").forEach(function(tr){
        var isPub = tr.getAttribute("data-published") === "1";
        tr.hidden = !!v && (v === "published" ? !isPub : isPub);
      });
    });
  }).catch(function(){
    if(!layer.isConnected) return;
    if(box) box.innerHTML = '<div class="attach-empty">关联工作项加载失败</div>';
    if(overview) overview.innerHTML = '<li class="read-empty">关联工作项加载失败</li>';
    if(relBox) relBox.innerHTML = '<li class="read-empty">关联工作项加载失败</li>';
  });
}
/* 需求工时：只读展示产品 / 设计、开发、测试三段。
   口径与版本页阶段工时一致：测试窗口内先归测试，需求类剩余归产品，任务 / 缺陷剩余归开发。 */
function demHoursValue(m){
  var n = Number(m) || 0;
  return n > 0 ? fmtMinutesShort(n) : "—";
}
function demHoursPct(part, total){
  if(!total) return "—";
  return Math.round((Number(part) || 0) * 100 / total) + "%";
}
function demHoursDelta(act, est){
  if(!est) return "—";
  var d = Math.round((act - est) * 100 / est);
  return (d > 0 ? "+" : "") + d + "%";
}
function demHoursDeltaTone(act, est){
  if(!est) return "";
  var d = (act - est) * 100 / est;
  if(d < 0) return Math.abs(d) <= 15 ? "ok" : "";
  return Math.abs(d) <= 15 ? "ok" : (Math.abs(d) <= 40 ? "warn-text" : "bad-text");
}
function loadDemandHours(layer, id){
  var box = layer.querySelector("#demandHoursBody");
  var meta = layer.querySelector("#demandHoursMeta");
  if(!box) return;
  API.get("/api/demands/" + encodeURIComponent(id) + "/hours").then(function(h){
    if(!layer.isConnected || !box.isConnected) return;
    h = h || {};
    var count = Number(h.taskCount) || 0;
    var est = Number(h.estimateMinutes) || 0;
    var act = Number(h.actualMinutes) || 0;
    if(meta) meta.textContent = count
      ? count + " 个工作项 · " + (h.estimatedCount || 0) + " 项已估"
        + (Number(h.openTestTasks) ? " · " + h.openTestTasks + " 项测试中" : "")
      : "";
    if(!count){
      box.innerHTML = '<p class="read-empty">还没有关联工作项；拆分后才能统计阶段工时。</p>';
      return;
    }
    var delta = demHoursDelta(act, est), tone = demHoursDeltaTone(act, est);
    var kpis = '<div class="dem-hours-kpis">'
      + '<div class="dem-hours-kpi"><span>预计</span><b>' + demHoursValue(est) + '</b></div>'
      + '<div class="dem-hours-kpi"><span>实际</span><b>' + demHoursValue(act) + '</b></div>'
      + '<div class="dem-hours-kpi"><span>偏差</span><b class="' + tone + '">' + delta + '</b></div>'
      + '</div>';
    var bar = '';
    if(act > 0){
      bar = '<div class="dem-hours-bar" role="img" aria-label="' + esc(STAGE_META.map(function(m){
        return m.name + " " + demHoursValue(h[m.key + "ActualMinutes"]) + " " + demHoursPct(h[m.key + "ActualMinutes"], act);
      }).join("，")) + '">'
        + STAGE_META.map(function(m){
          var w = Math.round((Number(h[m.key + "ActualMinutes"]) || 0) * 10000 / act) / 100;
          return w > 0 ? '<i style="width:' + w + '%;background:' + m.color + '"></i>' : "";
        }).join("") + '</div>';
    }
    var rows = STAGE_META.map(function(m){
      var se = Number(h[m.key + "EstimateMinutes"]) || 0;
      var sa = Number(h[m.key + "ActualMinutes"]) || 0;
      var pending = m.key === "test" && !sa && Number(h.openTestTasks) > 0;
      return '<tr>'
        + '<td><span class="dem-hours-name"><i style="background:' + m.color + '"></i>' + esc(m.name)
        + '<small>' + esc(m.note) + '</small></span></td>'
        + '<td class="num">' + demHoursValue(se) + '</td>'
        + '<td class="num">' + (pending ? '<b class="warn-text">测试中</b>' : '<b>' + demHoursValue(sa) + '</b>') + '</td>'
        + '<td class="num">' + (pending ? '<span class="muted">暂不结算</span>' : demHoursPct(sa, act)) + '</td>'
        + '<td class="num ' + demHoursDeltaTone(sa, se) + '">' + (pending ? "—" : demHoursDelta(sa, se)) + '</td></tr>';
    }).join("");
    var table = '<div class="tbl-wrap"><table class="dem-hours-tbl"><thead><tr>'
      + '<th>阶段</th><th class="num">预计</th><th class="num">实际</th><th class="num">实际占比</th><th class="num">偏差</th>'
      + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    var notes = [];
    if(!act) notes.push("还没有已结束的计时，拆分要等第一条计时产生。");
    if(Number(h.openTestTasks))
      notes.push(h.openTestTasks + " 个工作项的测试轮次还在进行，暂不结算；结束测试后按计时日期回填。");
    if(Number(h.unestimatedCount))
      notes.push(h.unestimatedCount + " 项没有预估，未按 0 计入偏差；补齐预计后偏差才完整。");
    notes.push("产品 / 设计按需求类工作项的计时近似；测试按「开始测试 → 测试结束」的自然日窗口；史诗只做分组，不计入工时。");
    box.innerHTML = kpis + bar + table + '<p class="foot-note">' + notes.map(esc).join(" ") + '</p>';
  }).catch(function(){
    if(!layer.isConnected || !box.isConnected) return;
    box.innerHTML = '<p class="read-empty">工时加载失败</p>';
  });
}
/* 需求详情生命周期：阶段口径与需求池甘特一致，首次切到页签时懒加载 */
var DEM_LIFE_STAGES = [
  { key:"review",   name:"评审", note:"创建 → 最后一次评审通过" },
  { key:"plan",     name:"排期", note:"评审通过 → 最后一次排期或调期" },
  { key:"design",   name:"设计", note:"关联文档最早创建 → 最晚发布" },
  { key:"dev",      name:"开发", note:"工作项首次开工 → 全部完成" },
  { key:"test",     name:"测试", note:"开始测试 → 测试结束，与阶段工时同口径" },
  { key:"complete", name:"完成", note:"工作项与用例都通过" },
  { key:"release",  name:"发布", note:"成功生产发布中的需求快照" },
  { key:"close",    name:"关闭", note:"关闭需求的时间点；关闭原因见流转记录" }
];
function demLifeDays(a, b){
  var da = a ? new Date(a + "T00:00:00") : null;
  var db = b ? new Date(b + "T00:00:00") : null;
  if(!da || !db || isNaN(da) || isNaN(db)) return 0;
  return Math.max(1, Math.round((db - da) / 86400000) + 1);
}
function demLifeStageRows(timeline, d){
  var byStage = {};
  (timeline.stages || []).forEach(function(s){ byStage[s.stage] = s; });
  return DEM_LIFE_STAGES.map(function(meta){
    var s = byStage[meta.key];
    /* 关闭节点只在已关闭或确有记录时出现，未关闭的需求不画一行「无记录」 */
    if(meta.key === "close" && !s && !(d && isClosedDemand(d))) return "";
    var dot = '<i style="background:' + demStageColor(meta.key) + '"></i>';
    if(!s){
      /* 旧版时间线没有关闭段时，也要把关闭事实和原因留在生命周期里，
         不能因为缺日期就把已关闭的需求画成「无记录」 */
      if(meta.key === "close"){
        return '<li class="dem-life-row is-closed"><span class="dem-life-dot">' + dot + '</span>'
          + '<span class="dem-life-name">' + esc(meta.name) + '</span>'
          + '<span class="dem-life-range">已关闭 · 日期见流转记录</span>'
          + '<span class="dem-life-days">单点</span><span class="dem-life-badge">单点</span>'
          + '<small>' + esc(d && d.closeReason ? "关闭原因：" + closeReasonName(d.closeReason) : meta.note) + '</small></li>';
      }
      return '<li class="dem-life-row is-empty"><span class="dem-life-dot">' + dot + '</span>'
        + '<span class="dem-life-name">' + esc(meta.name) + '</span>'
        + '<span class="dem-life-range">无记录</span></li>';
    }
    var days = s.point ? "单点" : (demLifeDays(s.start, s.end) + " 天" + (s.open ? "+" : ""));
    var badge = s.open ? '<span class="dem-life-badge is-open">进行中</span>'
      : (s.point ? '<span class="dem-life-badge">单点</span>' : "");
    var note = meta.note;
    if(meta.key === "close" && d && d.closeReason) note = "关闭原因：" + closeReasonName(d.closeReason);
    return '<li class="dem-life-row' + (s.open ? ' is-open' : '') + '">'
      + '<span class="dem-life-dot">' + dot + '</span>'
      + '<span class="dem-life-name">' + esc(meta.name) + '</span>'
      + '<span class="dem-life-range">' + esc(s.start) + ' → ' + esc(s.end) + '</span>'
      + '<span class="dem-life-days">' + days + '</span>' + badge
      + '<small>' + esc(note) + '</small></li>';
  }).join("");
}
function loadDemandLifecycle(layer, id, d){
  var box = layer.querySelector("#demandLifeBody");
  var span = layer.querySelector("#demLifeSpan");
  if(!box || layer.__demLifeLoaded || layer.__demLifeLoading) return;
  layer.__demLifeLoading = true;
  API.get("/api/demands/" + encodeURIComponent(id) + "/timeline").then(function(t){
    layer.__demLifeLoading = false;
    if(!layer.isConnected || !box.isConnected) return;
    layer.__demLifeLoaded = true;
    t = t || {};
    if(span && t.start && t.end) span.textContent = t.start + " → " + t.end + " · " + (Number(t.days) || demLifeDays(t.start, t.end)) + " 天";
    var docCount = Number(t.docCount) || 0, docPublished = Number(t.docPublished) || 0;
    var taskCount = Number(t.taskCount) || 0, taskDone = Number(t.taskDone) || 0;
    var caseCount = Number(t.caseCount) || 0, casePending = Number(t.casePending) || 0;
    var releases = Number(t.releaseRecordTotal || 0) || 0;
    var chips = [
      ["文档", docCount ? docPublished + " / " + docCount + " 已发布" : "未关联"],
      ["工作项", taskCount ? taskDone + " / " + taskCount + " 完成" : "未拆分"],
      ["用例", caseCount ? (caseCount - casePending) + " / " + caseCount + " 可用" : "未关联"],
      ["发布", releases ? releases + " 条发布记录" : "暂无"]
    ].map(function(c){
      return '<div class="dem-life-chip"><span>' + c[0] + '</span><b>' + esc(c[1]) + '</b></div>';
    }).join("");
    var rowsHtml = demLifeStageRows(t, d);
    box.innerHTML = '<div class="dem-life-chips">' + chips + '</div>'
      + '<ul class="dem-life-list">' + rowsHtml + '</ul>'
      + '<p class="foot-note">阶段取自真实记录，没有记录就不画，也不补 0 天；进行中的阶段画到今天。测试段与阶段工时同口径，进行中的测试轮次在工时里暂不结算，结束测试后按计时日期回填。</p>';
  }).catch(function(){
    layer.__demLifeLoading = false;
    if(!layer.isConnected || !box.isConnected) return;
    box.innerHTML = '<p class="read-empty">生命周期加载失败</p>';
  });
}
/* 需求详情里工作项数量或计时变化后，交付表与工时卡一起刷新 */
function refreshDemandWork(layer, id, versionId){
  loadDemandTasks(layer, id, versionId);
  loadDemandHours(layer, id);
}
/* 概览属性条「文档/附件」计数：0 显示暂无（与工作项附件一致），未加载显示 … */
function demandRelCountHTML(kind, n){
  if(n == null) return "…";
  if(!n) return '<span class="rf-empty">暂无</span>';
  return esc(n + (kind === "docs" ? " 篇" : " 个"));
}
/* 加载完成后就地刷新计数，不整组重建事实条，避免丢掉键盘焦点 */
function setDemandRelCount(layer, kind, n){
  layer.__relCounts = layer.__relCounts || {};
  layer.__relCounts[kind] = n;
  var v = layer.querySelector('[data-dem-rel-jump="' + kind + '"] .rf-v');
  if(v) v.innerHTML = demandRelCountHTML(kind, n);
}
function loadDemandAttachments(layer, id, writable){
  var box = layer.querySelector("#demAtts");
  if(!box) return;
  API.getAllPages("/api/demands/" + encodeURIComponent(id) + "/attachments").then(function(list){
    if(!layer.isConnected) return;
    box.__attList = list || [];
    setDemandRelCount(layer, "atts", box.__attList.length);
    if(!box.__attList.length){
      box.innerHTML = '<div class="attach-empty">暂无附件（图片、PDF、Office、txt、md、压缩包，单个 ≤' + maxSizeLabel() + '）</div>';
      return;
    }
    box.innerHTML = box.__attList.map(function(a){
      var isImg = a.contentType && a.contentType.indexOf("image/") === 0;
      var isSheet = /\.(xlsx|xls)$/i.test(a.filename || "");
      var canPrev = previewable(a.filename);
      /* 与任务抽屉一致：可预览的缩略图/文件名直接开弹框，表格开 Univer，其余（zip、ppt）走新标签 */
      var openKey = canPrev ? ' data-att-prev="' + esc(a.id) + '"'
        : (isSheet ? ' data-att-sheet="' + esc(a.id) + '"' : "");
      var openTitle = canPrev ? "在线预览" : (isSheet ? "打开表格" : "预览 / 下载");
      var isOpen = canPrev || isSheet;
      var openCls = isOpen ? ' class="att-open"' : "";
      var url = attUrl(a.id);
      var head = isImg
        ? '<img class="att-thumb' + (isOpen ? " is-open" : "") + '" src="' + attThumbUrl(a.id) + '" alt="" loading="lazy"' + openKey + ' />'
        : '<span class="att-icon' + (isOpen ? " is-open" : "") + '"' + openKey + '>' + esc(extOfName(a.filename).toUpperCase().slice(0, 4) || "FILE") + '</span>';
      return '<div class="attach-item">' + head +
        '<span class="att-name"><a' + openCls + ' href="' + url + '" target="_blank" rel="noopener" title="' + openTitle + '"' + openKey + '>' + esc(a.filename) + '</a></span>' +
        '<span class="att-size">' + fmtSize(a.size) + '</span>' +
        '<span class="att-acts">' +
          (canPrev ? '<button class="icon-btn sm" type="button" data-att-prev="' + esc(a.id) + '" title="在线预览" aria-label="在线预览">' + icon("eye", 14) + '</button>' : '') +
          (isSheet ? '<button class="icon-btn sm" type="button" data-att-sheet="' + esc(a.id) + '" title="打开表格" aria-label="打开表格">' + icon("table", 14) + '</button>' : '') +
          '<a class="icon-btn sm" href="' + url + '" download title="下载" aria-label="下载附件">' + icon("download", 14) + '</a>' +
          (writable ? '<button class="icon-btn sm danger" type="button" data-att-del="' + esc(a.id) + '" title="删除附件" aria-label="删除附件">' + icon("trash", 14) + '</button>' : '') +
        '</span>' +
      '</div>';
    }).join("");
  }).catch(function(){
    if(layer.isConnected) box.innerHTML = '<div class="attach-empty">附件加载失败</div>';
  });
}

function loadDemandDocs(layer, id, reqId, writable){
  var box = layer.querySelector("#demDocs");
  var pick = layer.querySelector("#demDocPick");
  if(!box) return;
  Promise.all([
    API.getAllPages("/api/demands/" + encodeURIComponent(id) + "/docs"),
    API.getAllPages("/api/req-docs")
  ]).then(function(res){
    if(!layer.isConnected) return;
    var linked = res[0] || [];
    setDemandRelCount(layer, "docs", linked.length);
    var all = (res[1] || []).filter(function(r){ return r.reqId === reqId; });
    var linkedIds = {};
    linked.forEach(function(doc){ linkedIds[doc.id] = true; });
    box.innerHTML = linked.length ? linked.map(function(doc){
      var md = doc.format === "markdown";
      var iconText = md ? "MD" : (doc.format === "sheet" ? "XLS" : "HTML");
      return '<div class="attach-item dem-doc-item">'
        + '<span class="att-icon">' + iconText + '</span>'
        + '<span class="att-name"><button class="link-cell" type="button" data-dem-doc-open="' + esc(doc.id) + '">' + esc(doc.title) + '</button></span>'
        + '<span class="att-size">' + esc(docTypeName(doc.docType)) + '</span>'
        + '<span class="att-acts">' + (writable
          ? '<button class="icon-btn sm danger" type="button" data-dem-doc-unlink="' + esc(doc.id) + '" title="取消关联" aria-label="取消关联">' + icon("close", 13) + '</button>'
          : '') + '</span>'
        + '</div>';
    }).join("") : '<div class="attach-empty">' + (writable ? "还没有关联文档；从下方选择当前项目的文档。" : "还没有关联文档。") + '</div>';
    if(!pick) return;
    var opts = all.filter(function(r){ return !linkedIds[r.id]; });
    if(!all.length){
      pick.innerHTML = '<option value="">当前项目还没有文档</option>';
      pick.disabled = true;
    }else if(!opts.length){
      pick.innerHTML = '<option value="">当前项目的文档都已关联</option>';
      pick.disabled = true;
    }else{
      pick.disabled = false;
      pick.innerHTML = '<option value="">选择要关联的文档…</option>' + opts.map(function(r){
        return '<option value="' + esc(r.id) + '">' + esc(docTypeName(r.docType)) + ' · ' + esc(r.title) + '</option>';
      }).join("");
    }
  }).catch(function(ex){
    if(layer.isConnected) box.innerHTML = '<div class="attach-empty">' + esc(ex.message || "关联文档加载失败") + '</div>';
  });
}

/* 生成文档保存后刷新关联文档卡片与治理块；弹窗与抽屉分离，按需求对象找回打开中的抽屉 */
function refreshDemandDocs(demand){
  if(!demand || !demand.id) return;
  var layer = document.querySelector(".modal-layer.demand-detail.open");
  if(!layer) return;
  loadDemandDocs(layer, demand.id, demand.reqId, true);
  mountDemandGovernance(layer, demand, { writable: true });
}

/* ---------- 需求评论：一层回复、解决、@提及、附件、转工作项 ---------- */

/* 评论附件与需求附件走同一张表（target_kind=demand_comment）：
   图片按正文平铺给固定比例缩略图，点开进灯箱；其它类型给扩展名 + 文件名，统一走预览/表格/下载 */
function demandCommentAttIsImg(a){
  return kindOf(a && a.filename) === "image";
}
function demandCommentAttFilesHTML(files){
  if(!files || !files.length) return "";
  var imgs = files.filter(demandCommentAttIsImg);
  var docs = files.filter(function(a){ return !demandCommentAttIsImg(a); });
  var out = "";
  if(imgs.length){
    out += '<div class="dem-comment-imgs">' + imgs.map(function(a){
      var name = a.filename || "图片";
      return '<a class="dem-comment-img" href="' + attUrl(a.id) + '" target="_blank" rel="noopener"'
        + ' data-att-prev="' + esc(a.id) + '" title="' + esc(name) + ' · 点击查看大图">'
        + '<img src="' + attThumbUrl(a.id) + '" alt="' + esc(name) + '" loading="lazy"></a>';
    }).join("") + '</div>';
  }
  if(docs.length){
    out += '<div class="dem-comment-atts">' + docs.map(function(a){
      var canPrev = previewable(a.filename);
      var isSheet = /\.(xlsx|xls)$/i.test(a.filename || "");
      var key = canPrev ? ' data-att-prev="' + esc(a.id) + '"' : (isSheet ? ' data-att-sheet="' + esc(a.id) + '"' : "");
      var tip = canPrev ? "在线查看" : (isSheet ? "打开表格" : "下载");
      return '<a class="dem-comment-att" href="' + attUrl(a.id) + '" target="_blank" rel="noopener"'
        + ' title="' + esc(a.filename || "附件") + ' · ' + tip + '"' + key + '>'
        + '<span class="dem-att-ext">' + esc(extOfName(a.filename).toUpperCase().slice(0, 4) || "FILE") + '</span>'
        + '<span class="dem-att-meta"><span class="dem-att-name">' + esc(a.filename || "附件") + '</span>'
        + '<span class="dem-att-size">' + esc(fmtSize(a.size)) + '</span></span></a>';
    }).join("") + '</div>';
  }
  return out;
}
/* 评论附件按 id 找回对象：预览/表格弹层需要文件名与大小 */
function findDemandCommentAtt(layer, attId){
  var idx = (layer && layer.__attIndex) || {};
  return idx[attId] || null;
}
function registerDemandCommentAtts(layer, rows){
  var idx = layer.__attIndex = layer.__attIndex || {};
  function put(c){
    (c && c.attachments || []).forEach(function(a){ if(a && a.id) idx[a.id] = a; });
  }
  (rows || []).forEach(function(c){
    put(c);
    (c && c.replies || []).forEach(put);
  });
}

function demandCommentThreadHTML(c, compact, ai){
  var html = demandCommentItemHTML(c, false, compact, ai);
  if(c.replies && c.replies.length){
    html += '<div class="reqdoc-comment-replies">';
    c.replies.forEach(function(r){ html += demandCommentItemHTML(r, true, compact); });
    html += '</div>';
  }
  return html;
}

function demandCommentItemHTML(c, isReply, compact, ai){
  var resolvedBadge = c.resolved ? '<span class="reqdoc-resolved-badge">已解决</span>' : '';
  var taskLink = c.taskId
    ? '<a class="reqdoc-comment-tasklink" href="#" data-open-task="' + esc(c.taskId) + '">已转工作项</a>'
    : '';
  var actions = '';
  /* compact：概览里的评论只读展示，操作统一去「评论」页签做，避免两个入口各有一半按钮 */
  if(!compact){
    actions = '<div class="reqdoc-comment-actions-r">';
    if(demandCommentCtx) actions += '<button class="btn sm soft" type="button" data-dem-comment-remind="' + esc(c.id) + '" title="到点提醒你看这条评论">提醒我</button>';
    if(c.deletable){
      if(!isReply) actions += '<button class="btn sm soft" type="button" data-dem-comment-reply="' + esc(c.id) + '" data-dem-comment-user="' + esc(c.userName || "") + '">回复</button>';
      if(!isReply) actions += '<button class="btn sm soft" type="button" data-dem-comment-resolve="' + esc(c.id) + '" data-dem-comment-resolved="' + (c.resolved ? "1" : "0") + '">' + (c.resolved ? "重新打开" : "解决") + '</button>';
      if(!c.taskId) actions += '<button class="btn sm soft" type="button" data-dem-comment-totask="' + esc(c.id) + '">转工作项</button>';
      actions += '<button class="btn sm danger" type="button" data-dem-comment-del="' + esc(c.id) + '">删除</button>';
    }
    actions += '</div>';
  }
  var commentScope = demandCommentCtx
    ? ' data-remind-scope data-obj-type="demand" data-obj-id="' + esc(demandCommentCtx.id)
      + '" data-obj-title="' + esc(demandCommentCtx.title || "需求")
      + '" data-scope-label="评论" data-anchor-kind="comment" data-anchor-ref="' + esc(c.id) + '"'
    : '';
  return '<div class="reqdoc-comment-item' + (isReply ? ' is-reply' : '') + (c.resolved ? ' is-resolved' : '') + '" data-dem-comment-id="' + esc(c.id) + '">'
    + '<div class="reqdoc-comment-head">'
    +   '<span class="reqdoc-comment-user">' + esc(c.userName || "—") + '</span>'
    +   resolvedBadge + taskLink
    +   '<span class="reqdoc-comment-time">' + esc(fmtTs(c.createdAt) || "—") + '</span>'
    + '</div>'
    + '<div class="reqdoc-comment-body"' + commentScope + '>' + esc(c.content) + '</div>'
    + demandCommentAttFilesHTML(c.attachments)
    + (ai && !compact ? ai.suggestionHtml(c) : "")
    + actions
    + '</div>';
}

function loadDemandComments(layer, id){
  var list = layer.querySelector("#demCommentList");
  if(!list) return;
  var unresolved = layer.querySelector("#demCommentUnresolved");
  var params = unresolved && unresolved.checked ? { unresolved: true } : {};
  Promise.all([
    API.getAllPages("/api/demands/" + encodeURIComponent(id) + "/comments", params),
    API.get("/api/demands/" + encodeURIComponent(id) + "/comments/counts")
  ]).then(function(res){
    if(!layer.isConnected) return;
    var rows = res[0] || [];
    layer.__demComments = rows;
    var counts = res[1] || {};
    var tab = layer.querySelector("#tabCommentCount");
    if(tab) tab.textContent = counts.total ? String(counts.total) : "";
    if(!rows.length){
      list.innerHTML = '<div class="reqdoc-comment-empty">' + (params.unresolved ? "没有未解决的评论" : "还没有评论") + '</div>';
      return;
    }
    registerDemandCommentAtts(layer, rows);
    var titleEl = layer.querySelector("#demandDetailTitle");
    demandCommentCtx = { id: id, title: (titleEl && titleEl.textContent) || "需求" };
    list.innerHTML = rows.map(function(c){ return demandCommentThreadHTML(c, false, layer.__demCommentAi); }).join("");
    demandCommentCtx = null;
  }).catch(function(ex){
    if(layer.isConnected) list.innerHTML = '<div class="reqdoc-comment-empty">' + esc(ex.message || "评论加载失败") + '</div>';
  });
}

function setDemandCommentReply(layer, commentId, userName){
  demandCommentReplyTo = commentId || null;
  var chip = layer.querySelector("#demCommentReplyChip");
  var txt = layer.querySelector("#demCommentReplyText");
  var ta = layer.querySelector("#demCommentInput");
  if(chip) chip.hidden = !demandCommentReplyTo;
  if(txt) txt.textContent = userName || "";
  if(demandCommentReplyTo && ta) ta.focus();
}

/* ---------- 评论附件：先发评论，再把待传文件挂到评论上 ----------
   需求详情里有评论页签和概览评论两个入口，共用一个待传清单结构（scope: tab / ov） */
function demandPendingFiles(layer, scope){
  return scope === "ov" ? (layer.__demOvFiles = layer.__demOvFiles || []) : (layer.__demFiles = layer.__demFiles || []);
}
/* 待发送截图先给本地缩略图：粘贴后立刻能确认是哪张，移除 / 清空 / 关闭详情时释放 objectURL */
function demPendingIsImg(f){
  return /^image\//.test((f && f.type) || "")
    || /\.(jpe?g|png|gif|webp|bmp|svg)$/i.test((f && f.name) || "");
}
function demPendingThumb(f){
  if(!demPendingIsImg(f)) return "";
  if(!f.__thumbUrl){
    try{ f.__thumbUrl = window.URL.createObjectURL(f); }catch(e){ return ""; }
  }
  return f.__thumbUrl;
}
function demRevokeThumb(f){
  if(f && f.__thumbUrl){
    try{ window.URL.revokeObjectURL(f.__thumbUrl); }catch(e){ /* 已释放或浏览器不支持 */ }
    f.__thumbUrl = null;
  }
}
function demRevokeThumbs(list){
  (list || []).forEach(demRevokeThumb);
}
function renderDemandPendingFiles(layer, scope){
  var box = layer.querySelector(scope === "ov" ? "#demOvCommentFiles" : "#demCommentFiles");
  var tip = layer.querySelector(scope === "ov" ? "#demOvAttachTip" : "#demAttachTip");
  var list = demandPendingFiles(layer, scope);
  if(box){
    box.hidden = !list.length;
    box.innerHTML = list.map(function(f, i){
      var thumb = demPendingThumb(f);
      var canPrev = localPreviewable(f.name);
      var prevKey = canPrev ? ' data-dem-pending-prev="' + i + '" data-dem-pending-scope="' + scope + '"' : "";
      return '<span class="comment-attach-chip' + (thumb ? " is-img" : "") + '">'
        + (thumb ? '<img class="ca-thumb" src="' + esc(thumb) + '" alt=""' + prevKey + '>' : '')
        + '<span class="ca-name' + (canPrev ? " is-prev" : "") + '" title="' + esc(f.name) + (canPrev ? " · 点击预览" : "") + '"' + prevKey + '>' + esc(f.name) + '</span>'
        + '<span class="ca-size">' + esc(fmtSize(f.size)) + '</span>'
        + '<button type="button" data-dem-pending-rm="' + i + '" data-dem-pending-scope="' + scope + '" title="移除" aria-label="移除附件">×</button>'
        + '</span>';
    }).join("");
  }
  if(tip) tip.textContent = list.length ? ("待上传 " + list.length + " 个") : "";
}
function addDemandPendingFiles(layer, scope, files){
  var list = demandPendingFiles(layer, scope);
  var res = validateFiles(files, list.length);
  reportRejected(res.rejected);
  res.ok.forEach(function(f){ list.push(f); });
  if(res.ok.length) renderDemandPendingFiles(layer, scope);
}
function clearDemandPendingFiles(layer, scope){
  var list = demandPendingFiles(layer, scope);
  demRevokeThumbs(list);
  list.length = 0;
  var input = layer.querySelector(scope === "ov" ? "#demOvCommentFile" : "#demCommentFile");
  if(input) input.value = "";
  renderDemandPendingFiles(layer, scope);
}
function uploadDemandCommentFiles(commentId, files){
  var failed = 0;
  var chain = Promise.resolve();
  files.forEach(function(f){
    chain = chain.then(function(){
      return uploadAttachment("/api/demand-comments/" + encodeURIComponent(commentId) + "/attachments", f)
        .catch(function(){ failed++; });
    });
  });
  return chain.then(function(){ return failed; });
}

function submitDemandComment(layer, id, scope){
  scope = scope || "tab";
  var ov = scope === "ov";
  var ta = layer.querySelector(ov ? "#demOvCommentInput" : "#demCommentInput");
  var content = (ta && ta.value || "").trim();
  var pending = demandPendingFiles(layer, scope).slice();
  /* 对齐工作项评论：粘贴截图后可以直接发，不必再补一句文字 */
  if(!content && !pending.length){ toast("评论内容不能为空", "warn"); if(ta) ta.focus(); return; }
  /* 评论里写「@AI助手 …」不落评论：交给助手按同一套写动作识别并确认，避免误发 */
  if(!pending.length && content.indexOf("@") >= 0){
    var ask = aiMentionAsk(content);
    if(ask !== null){
      if(!ask){ toast("在 @AI助手 后面写下要它做的事，例如「两小时后提醒我」", "warn"); if(ta) ta.focus(); return; }
      import("../core/assistant.js").then(function(a){
        if(!a.isAssistantEnabled()){ postDemandComment(layer, id, scope, content, pending); return; }
        if(a.isAssistantBusy()){ toast("问沙漏正在处理上一条，稍后再发；内容已保留", "warn"); return; }
        a.openAssistantWith(ask, { send: true });
        if(ta) ta.value = "";
        if(!ov) setDemandCommentReply(layer, null, "");
        toast("已交给问沙漏，请在面板里确认", "fs");
      }).catch(function(){ postDemandComment(layer, id, scope, content, pending); });
      return;
    }
  }
  postDemandComment(layer, id, scope, content, pending);
}
function postDemandComment(layer, id, scope, content, pending){
  var ov = scope === "ov";
  var ta = layer.querySelector(ov ? "#demOvCommentInput" : "#demCommentInput");
  var btn = layer.querySelector(ov ? "#demOvCommentSend" : "#demCommentSend");
  if(btn && btn.disabled) return;
  if(btn) btn.disabled = true;
  /* 正文必填：只有附件时用占位文案，附件随后挂到这条评论上 */
  var body = { content: content || "上传了附件" };
  if(!ov && demandCommentReplyTo) body.parentId = demandCommentReplyTo;
  var picker = ov ? demandOverviewMention : demandCommentMention;
  var mentionIds = picker ? picker.idsInText(content) : [];
  if(mentionIds.length) body.mentionUserIds = mentionIds;
  API.post("/api/demands/" + encodeURIComponent(id) + "/comments", body).then(function(created){
    var uploads = (created && created.id && pending.length)
      ? uploadDemandCommentFiles(created.id, pending)
      : Promise.resolve(0);
    return uploads.then(function(failed){
      if(ta) ta.value = "";
      clearDemandPendingFiles(layer, scope);
      if(picker){ picker.close(); picker.clearPicked(); }
      if(!ov) setDemandCommentReply(layer, null, "");
      if(failed) toast("评论已发表，" + failed + " 个附件上传失败", "warn");
      else if(pending.length) toast("评论已发表，附件已上传", "fs");
      else toast("评论已发表", "fs");
      loadDemandComments(layer, id);
      loadDemandOverviewComments(layer, id);
    });
  }).catch(function(ex){ toast(ex.message || "评论发表失败", "bad"); })
  .then(function(){ if(btn) btn.disabled = false; });
}

/* 概览底部的「评论」：只放最近 3 条，完整列表与操作去评论页签 */
function loadDemandOverviewComments(layer, id){
  var box = layer.querySelector("#demOverviewComments");
  if(!box) return;
  var url = "/api/demands/" + encodeURIComponent(id) + "/comments";
  API.get(url, { offset: 0, limit: 3 }).then(function(first){
    var total = (first && first.total) || 0;
    if(total <= 3) return first;
    return API.get(url, { offset: total - 3, limit: 3 });
  }).then(function(page){
    if(!layer.isConnected) return;
    var rows = (page && page.items) || [];
    var cnt = layer.querySelector("#demOverviewCommentCount");
    if(cnt) cnt.textContent = page && page.total ? ("共 " + page.total + " 条评论") : "";
    if(!rows.length){
      box.innerHTML = '<div class="read-empty">还没有评论；有问题、结论或卡点可以直接在下面记一条。</div>';
      return;
    }
    registerDemandCommentAtts(layer, rows);
    var ovTitleEl = layer.querySelector("#demandDetailTitle");
    demandCommentCtx = { id: id, title: (ovTitleEl && ovTitleEl.textContent) || "需求" };
    box.innerHTML = rows.map(function(c){ return demandCommentThreadHTML(c, true); }).join("");
    demandCommentCtx = null;
  }).catch(function(){
    if(layer.isConnected) box.innerHTML = '<div class="read-empty">评论加载失败</div>';
  });
}


function resolveDemandComment(layer, id, commentId, resolved){
  API.put("/api/demands/" + encodeURIComponent(id) + "/comments/" + encodeURIComponent(commentId) + "/resolve",
    { resolved: !resolved }).then(function(){
    loadDemandComments(layer, id);
    loadDemandOverviewComments(layer, id);
    toast(resolved ? "已重新打开" : "已标记为解决", "fs");
  }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
}

function demandCommentToTask(layer, id, commentId){
  UI.showConfirm({ title: "转为工作项", msg: "将这条评论转为待办工作项？", okText: "转为工作项" }).then(function(ok){
    if(!ok) return;
    API.post("/api/demands/" + encodeURIComponent(id) + "/comments/" + encodeURIComponent(commentId) + "/to-task")
      .then(function(task){
        loadDemandComments(layer, id);
        loadDemandOverviewComments(layer, id);
        if(task && task.id){
          toastAction("已创建工作项「" + (task.title || "") + "」", "查看任务", function(){ openTaskById(task.id); }, "fs", 10000);
        }else{
          toast("已创建工作项「" + ((task && task.title) || "") + "」", "fs");
        }
      }).catch(function(ex){ toast(ex.message || "转工作项失败", "bad"); });
  });
}

/* 需求评论可能藏在回复层里：按 id 找完整对象，删除前判断是否已转工作项 */
function demandCommentById(layer, commentId){
  var found = null;
  function walk(c){
    if(found) return;
    if(String(c.id) === String(commentId)){ found = c; return; }
    (c.replies || []).forEach(walk);
  }
  ((layer && layer.__demComments) || []).forEach(walk);
  return found;
}
function deleteDemandComment(layer, id, commentId){
  var c = demandCommentById(layer, commentId);
  var msg = c && c.taskId
    ? "这条评论已转为工作项，删除后不可恢复，与工作项的转项记录也将丢失。"
    : "删除后不可恢复；顶层评论会连同回复一起删除。";
  UI.showConfirm({ title: "删除评论", msg: msg, okText: "删除评论", danger: true }).then(function(ok){
    if(!ok) return;
    API.del("/api/demands/" + encodeURIComponent(id) + "/comments/" + encodeURIComponent(commentId)).then(function(){
      loadDemandComments(layer, id);
      loadDemandOverviewComments(layer, id);
      toast("评论已删除", "fs");
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}

function showDemandDetail(id, opts){
  var wsId = rt.currentWs && rt.currentWs.id;
  return API.get("/api/demands/" + encodeURIComponent(id)).then(function(d){
    if(wsId && (!rt.currentWs || wsId !== rt.currentWs.id)) return false;
    var cached = findDemand(id);
    if(cached) Object.assign(cached, d); else demands.push(d);
    renderDemandDetail(d, opts);
    return true;
  }).catch(function(ex){ toast(ex.message || "需求不存在或无权查看", "warn"); return false; });
}
/* 跳去文档 / 用例页时记下来源，返回后重开这条需求并停在「关联」页签；
   非需求池视图（如「我的工作」洞察抽屉）打开时，返回仍落回原视图 */
function setDemandReturnOrigin(d, id){
  setReturnOrigin({
    view: (activeView && activeView !== "demands") ? activeView : "demands",
    label: "需求 " + (demandNoText(d.demandNo) || d.title),
    restore: function(){ showDemandDetail(id, { tab: "rel" }); }
  });
}
function closeDemandDetailIfOpen(){
  var layer = demandDetailLayer;
  if(!layer) return;
  if(demandInlineDesc && demandInlineDesc.ctx.layer === layer) demandEndInlineDesc(false);
  demandDetailLayer = null;
  UI.closeModal(layer);
}
/* 流转成功后原地刷新详情：保留当前页签与滚动位置，不再把用户踢回列表（P2-10）。
   抽屉没打开时什么都不做，由调用方照常刷新列表。 */
function refreshDemandDetailIfOpen(id){
  var layer = demandDetailLayer;
  if(!layer || !id) return false;
  var tabEl = layer.querySelector("[data-dem-tab][aria-selected='true']");
  var tab = tabEl ? tabEl.getAttribute("data-dem-tab") : "overview";
  var body = layer.querySelector("#demandDetailBody");
  var top = body ? body.scrollTop : 0;
  closeDemandDetailIfOpen();
  showDemandDetail(id, { tab: tab }).then(function(ok){
    if(!ok) return;
    var next = demandDetailLayer && demandDetailLayer.querySelector("#demandDetailBody");
    if(next) next.scrollTop = top;
  });
  return true;
}
function demandJudgementSectionHTML(d){
  if(d.status !== "done" && d.status !== "pass") return "";
  var html = '<div class="detail-section dem-judgement"><span class="section-title">人工交付判定</span>';
  if(d.manualDeliveryStage){
    html += '<div class="dem-judgement-current">'
      + '<span class="tag dem-stage-tag st-' + esc(d.manualDeliveryStage) + ' manual">' + esc(deliveryStageName(d.manualDeliveryStage)) + '</span>'
      + '<span class="dem-evidence-meta">生效 ' + esc(d.manualDeliveryEffectiveOn || "—")
      + ' · ' + esc(d.manualDeliveryJudgedBy || "—") + ' · ' + esc(fmtTs(d.manualDeliveryJudgedAt) || "—") + '</span>'
      + (d.manualDeliveryReason ? '<p class="dem-evidence-meta">原因：' + esc(d.manualDeliveryReason) + '</p>' : '')
      + (d.deliveryStageSource === "release" ? '<p class="foot-note">已有真实生产发布，交付阶段以真实发布为准。</p>' : '')
      + '</div>';
  }
  if(d.canJudgeDelivery){
    html += '<div class="row row-gap">'
      + '<button class="btn sm soft" type="button" data-dem-judge>'
      + (d.manualDeliveryStage ? icon("edit", 13) + ' 修改判定' : icon("plus", 13) + ' 人工判定') + '</button>'
      + (d.manualDeliveryStage
        ? '<button class="btn sm" type="button" data-dem-judge-revoke>' + icon("undo", 13) + ' 撤销判定</button>'
        : '')
      + '</div>';
  }
  html += '<ul class="dem-logs" id="demJudgementLogs"><li class="foot-note">加载中…</li></ul></div>';
  return html;
}
function loadDemandJudgements(layer, id){
  var ul = layer.querySelector("#demJudgementLogs");
  if(!ul) return;
  API.getAllPages("/api/demands/" + encodeURIComponent(id) + "/delivery-judgements").then(function(rows){
    var list = rows || [];
    if(!ul.isConnected) return;
    ul.innerHTML = list.length ? list.map(function(j){
      var revoked = !!j.revokedAt;
      return '<li' + (revoked ? ' class="is-revoked"' : '') + '>'
        + '<span class="dem-log-ts">' + esc(j.effectiveOn || "—") + '</span>'
        + '<b>' + esc(deliveryStageName(j.judgedStage)) + '</b>'
        + '<span>' + esc(j.judgedByName || "—") + '</span>'
        + '<span class="dem-log-ts">' + esc(fmtTs(j.judgedAt) || "—") + '</span>'
        + (j.judgeReason ? '<span class="dem-log-note">' + esc(j.judgeReason) + '</span>' : '')
        + (revoked
          ? '<span class="tag ghost">已撤销</span><span class="dem-log-note">'
            + esc(fmtTs(j.revokedAt) || "") + ' · ' + esc(j.revokedByName || "—")
            + (j.revokeReason ? ' · ' + esc(j.revokeReason) : "") + '</span>'
          : '<span class="tag tag-success">当前生效</span>')
        + '</li>';
    }).join("") : '<li class="foot-note">暂无人工判定记录</li>';
  }).catch(function(){
    if(ul.isConnected) ul.innerHTML = '<li class="foot-note">人工判定记录加载失败</li>';
  });
}
/* 权限以详情接口对象为准：列表行不携带 canJudgeDelivery，实时刷新换掉缓存后会误判 */
function openJudgementDialog(id, detail){
  var d = detail || findDemand(id);
  if(!d) return;
  if(!d.canJudgeDelivery){ toast("仅空间主、管理员或项目负责人可以维护人工判定", "warn"); return; }
  var passOnly = d.status === "pass";
  var stage = d.manualDeliveryStage || (passOnly || d.deliveryStage === "delivered" ? "delivered" : "donePending");
  var effectiveOn = d.manualDeliveryEffectiveOn || iso(new Date());
  var hint = passOnly
    ? "已通过未排期需求只能判定为已交付，用于补录历史交付，不改变需求主状态；真实生产发布记录始终优先。判定绑定当前目标版本，排期到版本后旧判定不再生效，需重新判定。"
    : "人工判定只用于补录缺失证据；真实生产发布记录始终优先。判定绑定当前目标版本，换版本后旧判定不再生效。";
  var stageOptions = passOnly
    ? '<option value="delivered" selected>已交付</option>'
    : '<option value="donePending"' + (stage === "donePending" ? " selected" : "") + '>已完成 · 待发布</option>'
      + '<option value="delivered"' + (stage === "delivered" ? " selected" : "") + '>已交付</option>';
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<div class="sheet xs"><div class="sheet-body"><div class="panel"><div class="panel-head"><h3>'
    + (d.manualDeliveryStage ? "修改人工交付判定" : "人工交付判定") + '</h3>'
    + '<button class="icon-btn sm" type="button" data-dem-judge-x aria-label="关闭">' + icon("close", 14) + '</button></div>'
    + '<div class="stack"><p class="foot-note">' + hint + '</p>'
    + '<label class="field"><span>判定阶段</span><select class="input" id="demJudgeStage">'
    + stageOptions + '</select></label>'
    + '<label class="field"><span>生效日期</span><input class="input" type="date" id="demJudgeDate" value="' + esc(effectiveOn) + '" max="' + esc(iso(new Date())) + '"></label>'
    + '<label class="field"><span>判定原因（必填）</span><textarea class="input" id="demJudgeNote" rows="4" maxlength="500">' + esc(d.manualDeliveryReason || "") + '</textarea></label>'
    + '<div class="row row-gap"><button class="btn primary" type="button" data-dem-judge-ok>保存判定</button>'
    + '<button class="btn" type="button" data-dem-judge-x>取消</button></div>'
    + '</div></div></div></div>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-judge-x]")){ UI.closeModal(layer); return; }
    var ok = e.target.closest("[data-dem-judge-ok]");
    if(!ok) return;
    var note = layer.querySelector("#demJudgeNote").value.trim();
    var date = layer.querySelector("#demJudgeDate").value;
    var stageVal = layer.querySelector("#demJudgeStage").value;
    if(!date){ toast("请选择判定生效日期", "warn"); layer.querySelector("#demJudgeDate").focus(); return; }
    if(!note){ toast("请填写判定原因", "warn"); layer.querySelector("#demJudgeNote").focus(); return; }
    ok.disabled = true;
    API.post("/api/demands/" + encodeURIComponent(id) + "/delivery-judgement", {
      stage:stageVal,
      effectiveOn:date, note:note, revision:d.revision
    }).then(function(saved){
      UI.closeModal(layer);
      refreshDemandDetailIfOpen(id);
      toast("人工判定已保存，真实发布证据仍然优先", "fs");
      drawerDemandOpts.reqId = null;
      refreshDemandsInline();
      if(stageVal === "delivered") offerPublicationFollowUp(saved || d);
    }).catch(function(ex){
      ok.disabled = false;
      toast(ex.message || "保存判定失败", "bad");
      if(ex.code === 409){ UI.closeModal(layer); refreshDemandDetailIfOpen(id); refreshDemandsInline(); }
    });
  });
  UI.openModal(layer, "select");
}
/* 人工判定为「已交付」保存成功后，拉一次关联工作项交给 AI 助手给出「补录已发布（人工）」提示；
   只读提示、不自动写库，拉取失败或没有可提示项时静默结束，不影响判定保存结果。 */
function offerPublicationFollowUp(d){
  if(!d || !d.id) return;
  API.getAllPages("/api/demands/" + encodeURIComponent(d.id) + "/tasks").then(function(tasks){
    var list = tasks || [];
    if(!list.length) return;
    return import("../core/assistant.js").then(function(a){
      if(!a || typeof a.openPublicationFollowUp !== "function") return;
      a.openPublicationFollowUp({
        demandId: d.id,
        demandTitle: d.title || "",
        reqId: d.reqId || "",
        versionId: d.versionId || "",
        source: d.deliveryStageSource === "release" ? "release" : "manual",
        tasks: list.map(function(t){
          return {
            id: t.id,
            title: t.title || "",
            boardColumn: t.boardColumn || "",
            deletedAt: t.deletedAt || null,
            publicationState: t.publicationState || "unpublished",
            manualPublished: t.manualPublished === true,
            canJudgePublication: t.canJudgePublication === true
          };
        })
      });
    });
  }).catch(function(){ /* 补录提示失败不影响人工判定保存 */ });
}
function revokeJudgement(id, detail){
  var d = detail || findDemand(id);
  if(!d) return;
  if(!d.canJudgeDelivery){ toast("仅空间主、管理员或项目负责人可以维护人工判定", "warn"); return; }
  UI.showPrompt({ title:"撤销人工判定", desc:"撤销后恢复自动派生结果，历史记录保留。", label:"撤销原因（必填）",
    required:true, maxLength:500, okText:"撤销判定" }).then(function(note){
    if(note === null) return;
    if(!note.trim()){ toast("请填写撤销原因", "warn"); return; }
    API.post("/api/demands/" + encodeURIComponent(id) + "/delivery-judgement/revoke", {
      note:note.trim(), revision:d.revision
    }).then(function(){
      refreshDemandDetailIfOpen(id);
      toast("人工判定已撤销，恢复自动派生结果", "fs");
      drawerDemandOpts.reqId = null;
      refreshDemandsInline();
    }).catch(function(ex){
      toast(ex.message || "撤销失败", "bad");
      if(ex.code === 409){ refreshDemandDetailIfOpen(id); refreshDemandsInline(); }
    });
  });
}
/* 流转记录存的是后端事件码，直接展示会露出 pass/rej 这类英文，统一翻成人话 */
var DEM_LOG_ACTIONS = {
  create:"新建需求", update:"编辑需求", priority:"调整优先级", expect:"调整期望交付", wsjf:"调整 WSJF 评分",
  version:"调整目标版本", move:"变更所属项目", reviewer:"更换评审人", claim:"认领评审", pass:"评审通过", rej:"评审不通过",
  plan:"排期", replan:"调期", unpass:"撤回评审", unplan:"撤销排期",
  candidate:"列入版本候选", uncandidate:"移出版本候选",
  cancel:"取消需求", restore:"恢复需求", reopen:"重新打开",
  complete:"自动完成", auto_reopen:"自动退回已排期",
  judge_delivery:"人工判定交付阶段", revoke_delivery_judgement:"撤销人工判定"
};
function demandLogItemHTML(l, compact){
  /* 单字段动作（优先级/期望交付/目标版本）的 note 与结构化差异是同一句话：逐条去重，避免重复显示 */
  var note = l.note || "";
  var change = demandLogChange(l).split("；").filter(function(part){
    return part && note.indexOf(part) === -1;
  }).join("；");
  var notes = (note ? '<span class="dem-log-note">' + esc(note) + '</span>' : '')
    + (change ? '<span class="dem-log-note">' + esc(change) + '</span>' : '');
  var merged = l.count > 1
    ? '<span class="dem-log-merged" title="同一人相邻保存间隔不超过 ' + demLogMergeMinutes() + ' 分钟的连续编辑已合并">连续编辑 ' + l.count + ' 次</span>'
    : "";
  /* 正文（标题/描述/验收）改动在概览里只留摘要，展开差异交给详情时间轴 */
  var diff = compact ? "" : demandLogTextDiff(l);
  var toggle = diff
    ? '<button class="link-btn tl-diff-toggle dem-log-diff-toggle" type="button" data-dem-log-diff aria-expanded="false">查看变更</button>'
      + '<div class="tl-diff-wrap" hidden>' + diff + '</div>'
    : "";
  return '<li><span class="dem-log-ts">' + esc(fmtTs(l.createdAt) || "—") + '</span>'
    + '<span class="dem-log-main"><b>' + esc(DEM_LOG_ACTIONS[l.action] || l.action || "") + '</b>'
    + (l.operatorName || l.operator ? '<span class="dem-log-op">' + esc(l.operatorName || l.operator) + '</span>' : '')
    + merged + notes + toggle + '</span></li>';
}
/* 同一人在合并窗口内的连续保存合并成一条：描述、验收常分几次改完，
   逐次落一行会把时间轴淹掉（11:21–11:27 连出 6 条「编辑需求」）。
   窗口在「个人设置 → 外观 → 需求记录」调整，默认 1 分钟，0 表示不合并；
   按相邻两次保存的间隔判断，日志按 id 倒序，只并相邻的 update；
   通过/撤回评审等其他动作天然打断合并。 */
function demLogMs(log){
  var t = new Date(log && log.createdAt).getTime();
  return isNaN(t) ? 0 : t;
}
function demLogChangeData(log){
  if(!log || !log.changeData) return null;
  if(typeof log.changeData !== "string") return log.changeData;
  try{ return JSON.parse(log.changeData); }catch(e){ return null; }
}
function demandGroupLogs(logs){
  var windowMs = demLogMergeMinutes() * 60 * 1000;
  var out = [];
  (logs || []).forEach(function(l){
    var g = out.length ? out[out.length - 1] : null;
    var t = demLogMs(l);
    if(windowMs > 0 && g && g.action === "update" && l.action === "update"
        && g.operator && g.operator === l.operator
        && (g.oldestMs - t) <= windowMs){
      g.count++;
      g.oldestMs = t || g.oldestMs;
      if(l.note) g.notes.push(l.note);
      /* 净变化取最早一次保存前、最后一次保存后；纯附件记录没有快照，跳过 */
      var data = demLogChangeData(l);
      if(data){
        g.before = data.before || g.before;
        g.after = g.after || data.after;
      }
      return;
    }
    var d = demLogChangeData(l);
    out.push({
      action:l.action, operator:l.operator, operatorName:l.operatorName, createdAt:l.createdAt,
      newestMs:t, oldestMs:t, count:1, notes:l.note ? [l.note] : [],
      before:d ? d.before : null, after:d ? d.after : null
    });
  });
  out.forEach(function(g){
    g.note = g.notes.join("；");
    g.changeData = (g.before || g.after) ? JSON.stringify({ before:g.before, after:g.after }) : null;
  });
  return out;
}
/* ---------- 需求详情：与工作项共用「右侧抽屉 + 四页签 + 单一状态入口」 ---------- */
function demandStatusDot(status){
  if(status === "review") return "var(--info)";
  if(status === "pass") return "var(--success)";
  if(status === "plan") return "var(--primary)";
  if(status === "done") return "var(--plum)";
  if(status === "closed" || status === "rej" || status === "canceled" || status === "cancelled") return "var(--danger)";
  return "var(--text-3)";
}
function demandStatusLabel(d){
  /* 胶囊只表示评审/排期状态；交付阶段在「交付」页签按事实展示 */
  return statusName(d.status);
}
function demandFootActs(d){
  var acts = "";
  /* 冻结期间流转暂停：底栏只留解冻，评审/排期/恢复都从「更多」里暂时隐藏 */
  if(d.held){
    if(canScheduleDemand(d)) acts += '<button class="btn sm soft" type="button" data-dem-unhold="' + esc(d.id) + '">解除冻结</button>';
    return acts;
  }
  if(canClaimDemandReview(d)){
    acts += '<button class="btn sm" type="button" data-dem-claim="' + esc(d.id) + '" title="认领后由你评审，不会自动通过">认领评审</button>';
  }
  if(canReviewDemand(d) && d.status === "review"){
    /* 卡内主操作降为浅蓝底：实心蓝只留给页头 CTA，避免满屏蓝块 */
    acts += '<button class="btn sm" type="button" data-dem-rej="' + esc(d.id) + '">不通过</button>'
      + '<button class="btn sm soft" type="button" data-dem-pass="' + esc(d.id) + '">通过</button>';
  }else if(canScheduleDemand(d) && d.status === "pass"){
    acts += '<button class="btn sm soft" type="button" data-dem-plan="' + esc(d.id) + '">排期进入版本</button>';
  }else if(canReviewDemand(d) && isClosedDemand(d) && (d.closeReason === "rej" || d.status === "rej")){
    acts += '<button class="btn sm" type="button" data-dem-reopen="' + esc(d.id) + '">重新打开</button>';
  }else if(canScheduleDemand(d) && isClosedDemand(d) && d.closeReason !== "rej" && d.status !== "rej"){
    acts += '<button class="btn sm" type="button" data-dem-restore="' + esc(d.id) + '">恢复至' + esc(restoreTargetName(d)) + '</button>';
  }
  return acts;
}
function demandStatusMenuItems(d){
  var out = [];
  if(d.held){
    if(canScheduleDemand(d)) out.push({ act: "unhold", label: "解除冻结" });
    return out;
  }
  if(canReviewDemand(d)){
    if(d.status === "review"){
      out.push({ act: "pass", label: "通过，可排期" });
      out.push({ act: "rej", label: "评审不通过…", danger: true });
    }
    if(d.status === "pass") out.push({ act: "unpass", label: "撤回评审" });
    if(isClosedDemand(d) && (d.closeReason === "rej" || d.status === "rej")){
      out.push({ act: "reopen", label: "重新打开（回到待评审）" });
    }
  }
  if(canScheduleDemand(d)){
    if(d.status === "pass") out.push({ act: "plan", label: "排期进入版本…" });
    if(d.status === "plan"){
      out.push({ act: "replan", label: "调整排期…" });
      out.push({ act: "unplan", label: "撤销排期…" });
    }
    if(isClosedDemand(d) && d.closeReason !== "rej" && d.status !== "rej"){
      out.push({ act: "restore", label: "恢复至" + restoreTargetName(d) });
    }
    if(!isClosedDemand(d) && d.status !== "done") out.push({ act: "cancel", label: "关闭需求…", danger: true });
  }
  return out;
}
function runDemandStatusAction(d, act){
  if(!d || !act) return;
  if(act === "pass") return passDemand(d.id);
  if(act === "rej") return rejectDemand(d.id);
  if(act === "plan") return openPlanDialog(d.id);
  if(act === "unpass") return unpassDemand(d.id);
  if(act === "unplan") return unplanDemand(d.id);
  if(act === "replan") return openPlanDialog(d.id, true);
  if(act === "cancel") return cancelDemand(d.id);
  if(act === "reopen") return reopenDemand(d.id);
  if(act === "restore") return restoreDemand(d.id);
  if(act === "unhold") return unholdDemand(d.id);
  if(act === "hold") return holdDemand(d.id);
  if(act === "defer") return deferDemand(d.id);
}
function openDemandStatusMenu(anchor, d){
  var items = demandStatusMenuItems(d);
  if(!items.length){ toast("当前状态没有可执行的动作", "warn"); return; }
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "198px";
  menu.innerHTML = '<div class="menu-title">需求状态</div>' + items.map(function(it){
    return '<button class="menu-item' + (it.danger ? " danger" : "") + '" type="button" data-dem-status-act="' + it.act + '">'
      + esc(it.label) + '</button>';
  }).join("");
  UI.openPop(menu, anchor, { onClose: function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-dem-status-act]");
    if(!b) return;
    UI.closeAllPops();
    runDemandStatusAction(d, b.dataset.demStatusAct);
  });
}
function openDemandDetailMore(anchor, d){
  var items = demandMenuItems(d, { detail:true }).filter(function(it){
    return it.act === "edit" || it.act === "del" || it.act === "claim"
      || it.act === "hold" || it.act === "unhold" || it.act === "defer";
  });
  if(!items.length) return;
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "140px";
  menu.innerHTML = items.map(function(it){
    return '<button class="menu-item' + (it.danger ? " danger" : "") + '" type="button" data-dem-detail-more="' + it.act + '">' + esc(it.label) + '</button>';
  }).join("");
  UI.openPop(menu, anchor, { onClose: function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-dem-detail-more]");
    if(!b) return;
    UI.closeAllPops();
    if(b.dataset.demDetailMore === "edit"){
      /* 完整字段仍在编辑面板；先关详情，避免两层叠加 */
      closeDemandDetailIfOpen();
      setTimeout(function(){ openDemandDialog(d); }, 40);
    }else if(b.dataset.demDetailMore === "del"){
      deleteDemand(d.id);
    }else if(b.dataset.demDetailMore === "claim"){
      claimDemandReview(d.id);
    }else if(b.dataset.demDetailMore === "hold"){
      holdDemand(d.id);
    }else if(b.dataset.demDetailMore === "unhold"){
      unholdDemand(d.id);
    }else if(b.dataset.demDetailMore === "defer"){
      deferDemand(d.id);
    }
  });
}
function demandDetailPlain(text){
  var value = text == null ? "" : String(text);
  return value ? esc(value) : '<span class="muted">未填写</span>';
}
/* 历史描述中的 att: 图片标记仍在读取时转换为 HTML；新描述直接保存清洗后的富文本。 */
var DEM_DESC_IMG_RE = /!\[([^\]\n]{0,80})\]\(att:([A-Za-z0-9_-]+)(?:\|(\d{1,4}))?\)/g;
var DEM_DESC_PENDING_RE = /!\[([^\]\n]{0,80})\]\(pending:([A-Za-z0-9_-]+)(?:\|(\d{1,4}))?\)/g;
var DEM_DESC_MAX = 2000;
var DEM_INLINE_MIN_W = 80;
var DEM_INLINE_MAX_W = 1600;

function demandInlineWidth(width){
  var n = parseInt(width, 10);
  if(!n || n < DEM_INLINE_MIN_W) return 0;
  return Math.min(DEM_INLINE_MAX_W, n);
}
function demandInlineImgHTML(id, name, width){
  var w = demandInlineWidth(width);
  return '<img class="dem-inline-img" data-dem-inline-img="' + esc(id) + '"'
    + (w ? ' data-dem-inline-w="' + w + '" style="width:' + w + 'px"' : "")
    + ' data-dem-inline-name="' + esc(name || "图片") + '"'
    + ' src="' + attUrl(id) + '" alt="' + esc(name || "图片") + '" title="点击查看大图">';
}
/* 描述渲染：旧文本先转义，新 HTML 必须经 DOMPurify；库未就绪时降级为文本，绝不直插 */
function demandDetailHTML(text, blank){
  var value = text == null ? "" : String(text);
  if(!value) return blank === false ? "" : '<span class="muted">未填写</span>';
  var html = demandEditorHTML(value);
  html = html.split('src="/api/attachments/').join('src="' + API.base + '/api/attachments/');
  if(isHtml(value) && !window.DOMPurify) return esc(value);
  return window.DOMPurify ? window.DOMPurify.sanitize(html) : html;
}
function demandDescText(text){
  if(isHtml(text)){
    var box = document.createElement("div");
    box.innerHTML = demandDetailHTML(text, false);
    return (box.textContent || "").replace(/\s+/g, " ").trim();
  }
  return String(text == null ? "" : text)
    .replace(DEM_DESC_IMG_RE, "")
    .replace(DEM_DESC_PENDING_RE, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\s+|\s+$/g, "");
}
var demandDescEditor = null, demandDescEditorPromise = null, demandDescSuppress = false;
var demandDescImages = createDescImageUploader({
  readOnly: function(){ return false; },
  readOnlyHint: "当前不可编辑",
  targetId: function(){ return editingDemandId; },
  uploadPath: function(id){ return "/api/demands/" + encodeURIComponent(id) + "/description-images"; },
  draftPath: "/api/draft-images"
});
function ensureDemandDescEditor(){
  if(demandDescEditorPromise) return demandDescEditorPromise;
  demandDescEditorPromise = loadSunEditor().then(function(){
    demandDescEditor = createSunEditor(dDesc, {
      lang: window.SUNEDITOR_LANG.zh_cn,
      width: "100%", height: "auto", minHeight: "150px",
      placeholder: "背景、场景、要解决什么问题…",
      /* 单行工具栏：常用格式与插图直接露出，颜色/对齐/表格等次要动作收进「更多」；
         撤销/重做仍可用 Ctrl/⌘+Z、⇧+Ctrl/⌘+Z */
      buttonList: [
        ["formatBlock"],
        ["bold","underline","italic","strike"],
        ["list","link","image"],
        [":更多-更多","undo","redo","fontColor","hiliteColor","align","table","horizontalRule","removeFormat"]
      ],
      formats: ["p","blockquote","pre"], mode: "classic", resizingBar: false,
      showPathLabel: false, charCounter: false, imageUploadSizeLimit: 3 * 1024 * 1024
    });
    bindEditorEvents(demandDescEditor, {
      onImageUploadBefore: demandDescImages.handleBefore,
      onImageUpload: function(img){
        if(fitInsertedImage(img, demandDescEditable())) notifyResizeHint();
        demandUpdateDescCount();
      },
      onChange: function(){ if(!demandDescSuppress) demandUpdateDescCount(); }
    });
    return demandDescEditor;
  }).catch(function(e){ demandDescEditorPromise = null; throw e; });
  return demandDescEditorPromise;
}
function demandDescEditable(){
  if(!demandDescEditor || !dDesc) return null;
  var box = dDesc.nextElementSibling;
  return box && box.classList.contains("sun-editor") ? box.querySelector(".sun-editor-editable") : null;
}
function demandSetDescContent(html){
  demandDescSuppress = true;
  try{
    if(demandDescEditor) demandDescEditor.setContents(demandHtmlForEditor(html), false);
    else dDesc.value = isHtml(html) ? editorFallbackText(html) : (html || "");
  }finally{ demandDescSuppress = false; }
  demandUpdateDescCount();
}
function demandGetDescContent(){
  return demandDescEditor ? demandHtmlForSave(demandDescEditor.getContents(true)) : (dDesc.value || "");
}
function demandUpdateDescCount(){
  var el = $("dDescCount");
  if(!el) return 0;
  var n = demandDescText(demandGetDescContent()).length;
  el.textContent = n + "/" + DEM_DESC_MAX;
  el.classList.toggle("is-over", n > DEM_DESC_MAX);
  return n;
}
var DEM_TITLE_MAX = 80, DEM_ACCEPT_MAX = 2000;
function demandUpdateTitleCount(){
  var el = $("dTitleCount");
  if(!el || !dTitle) return 0;
  var n = (dTitle.value || "").length;
  el.textContent = n + "/" + DEM_TITLE_MAX;
  return n;
}
function demandUpdateAcceptCount(){
  var el = $("dAcceptCount");
  if(!el || !dAccept) return 0;
  var n = (dAccept.value || "").length;
  el.textContent = n + "/" + DEM_ACCEPT_MAX;
  el.classList.toggle("is-over", n > DEM_ACCEPT_MAX);
  return n;
}
/* 旧纯文本 / att: 图片标记转为编辑器 HTML；新 HTML 原样进入统一适配层 */
function demandEditorHTML(text){
  var value = text == null ? "" : String(text);
  if(isHtml(value)) return value;
  var out = "", last = 0, m;
  value = value.replace(/\r\n/g, "\n");
  DEM_DESC_IMG_RE.lastIndex = 0;
  while((m = DEM_DESC_IMG_RE.exec(value))){
    out += esc(value.slice(last, m.index)).replace(/\n/g, "<br>");
    out += demandInlineImgHTML(m[2], m[1], m[3]);
    last = m.index + m[0].length;
  }
  out += esc(value.slice(last)).replace(/\n/g, "<br>");
  return out;
}
function demandHtmlForEditor(html){
  return demandEditorHTML(html).split('src="/api/attachments/').join('src="' + API.base + '/api/attachments/');
}
function demandHtmlForSave(html){
  var out = String(html || "").split('src="' + API.base + '/api/attachments/').join('src="/api/attachments/');
  var doc = new DOMParser().parseFromString(out, "text/html");
  var nodes = doc.body.childNodes;
  if(nodes.length === 1 && nodes[0].nodeType === 1 && nodes[0].classList.contains("sun-editor-editable")){
    out = nodes[0].innerHTML;
  }
  return out;
}
function demandDescEditorHTML(html){
  var value = demandHtmlForSave(html || "");
  return /<img\b/i.test(value) ? value : (isHtml(value) ? value : demandEditorHTML(value));
}
/* ---------- 需求详情就地编辑 ----------

   文案（标题/描述/验收）点开即改，失焦或 ⌘/Ctrl+Enter 保存、Esc 还原；
   属性（优先级/期望交付/业务提出日期/目标版本/所属项目/分类/来源/评审人）点开弹层选择后直接保存；
   目标版本在已通过状态转去排期弹窗（版本预填），其余状态点击只说明由哪一步决定；
   类型只在待评审点开弹层，进入流转后由状态动作决定，点击给出原因；评审人进入流转后仍可更换。
   保存后只刷新当前详情，不再关闭重开；同一详情内的写操作串行，避免 revision 互相覆盖。 */
function demandSaveQueued(layer, work){
  var prev = layer.__demSaveQueue || Promise.resolve();
  var next = prev.then(work, work);
  layer.__demSaveQueue = next.then(function(){}, function(){});
  return next;
}
function demandApplyServer(d, res){
  if(!res) return;
  Object.assign(d, res);
  var cached = findDemand(d.id);
  if(cached && cached !== d) Object.assign(cached, res);
}
function demandSaveBody(d){
  return {
    reqId: d.reqId,
    title: d.title || "",
    description: d.description || null,
    acceptText: d.acceptText || null,
    source: d.source || null,
    proposedDate: d.proposedDate || null,
    itemKind: d.itemKind || "其他",
    categoryId: d.categoryId || null,
    priority: d.priority || "P2",
    expectDate: d.expectDate || null,
    plannedStart: d.plannedStart || null,
    plannedEnd: d.plannedEnd || null,
    /* 整单 PUT 在待评审会整组覆盖字段：带回当前评审人，避免改分类/来源时把人清掉 */
    reviewerUserId: d.reviewerUserId || null,
    revision: d.revision,
    wsjfBusiness: d.wsjfBusiness == null ? null : d.wsjfBusiness,
    wsjfUrgency: d.wsjfUrgency == null ? null : d.wsjfUrgency,
    wsjfRisk: d.wsjfRisk == null ? null : d.wsjfRisk,
    wsjfEffort: d.wsjfEffort == null ? null : d.wsjfEffort
  };
}
function demandReloadInPlace(ctx){
  return API.get("/api/demands/" + encodeURIComponent(ctx.d.id)).then(function(res){
    demandApplyServer(ctx.d, res);
    ctx.sync();
  }).catch(function(){});
}
/* 409 冲突：列出相对本地基线已变化的字段，供用户选择重新加载或覆盖 */
var DEMAND_CONFLICT_FIELDS = [
  ["title", "标题"], ["description", "描述"], ["acceptText", "验收标准"], ["source", "来源"],
  ["proposedDate", "业务提出日期"], ["priority", "优先级"], ["expectDate", "期望交付日期"],
  ["categoryId", "分类"], ["itemKind", "类型"], ["reqId", "所属项目"],
  ["plannedStart", "计划开始"], ["plannedEnd", "计划完成"], ["reviewerUserId", "评审人"],
  ["wsjfBusiness", "WSJF 业务价值"], ["wsjfUrgency", "WSJF 紧迫度"],
  ["wsjfRisk", "WSJF 风险降低"], ["wsjfEffort", "WSJF 工作量"]
];
function demandConflictValue(field, v){
  if(field === "description") return demandDescText(v || "");
  if(v === null || v === undefined) return "";
  return String(v).trim();
}
function demandConflictLabels(a, b){
  var labels = [];
  DEMAND_CONFLICT_FIELDS.forEach(function(pair){
    if(demandConflictValue(pair[0], a && a[pair[0]]) !== demandConflictValue(pair[0], b && b[pair[0]])) labels.push(pair[1]);
  });
  return labels;
}
function demandConflictSummary(labels){
  return labels.slice(0, 6).join("、") + (labels.length > 6 ? " 等字段" : "");
}
function demandSaveFailed(ex, ctx, opts){
  if(!ex || ex.code !== 409){
    toast((ex && ex.message) || "保存失败", "bad");
    return;
  }
  /* 快速动作没有可重放的整单内容：只刷新并提示重新操作 */
  if(!opts || !opts.patch){
    toast("需求已被他人修改，已刷新为最新内容，请重新操作", "warn");
    demandReloadInPlace(ctx);
    loadDemands({ silent:true });
    return;
  }
  API.get("/api/demands/" + encodeURIComponent(ctx.d.id)).then(function(fresh){
    if(!fresh){ toast("保存冲突，且无法读取最新版本；请稍后重试", "bad"); return; }
    var labels = demandConflictLabels(ctx.d, fresh);
    var diffText = labels.length ? "服务器上已更新：" + demandConflictSummary(labels) + "。" : "服务器上的内容已变化。";
    UI.showConfirm({
      title: "需求已被他人修改",
      msg: esc(diffText) + "重新加载会放弃你当前的修改；也可以选择用你的修改覆盖最新版本。",
      okText: "重新加载最新版本",
      cancelText: "用我的修改覆盖"
    }).then(function(reload){
      if(reload){
        demandApplyServer(ctx.d, fresh);
        ctx.sync();
        loadDemands({ silent:true });
        toast("已加载最新版本，刚才的修改未保存", "warn");
        return;
      }
      return UI.showConfirm({
        title: "覆盖服务器最新版本？",
        msg: "只会把你刚刚修改的字段写成你输入的内容，其他字段采用服务器最新版本。",
        okText: "覆盖保存",
        cancelText: "继续编辑"
      }).then(function(force){
        if(!force){
          demandApplyServer(ctx.d, fresh);
          ctx.sync();
          toast("已取消覆盖，详情已还原为最新内容", "warn");
          return;
        }
        /* 以最新版本为底，只重放本次改动的字段，避免把别人刚改的其它字段覆盖回去 */
        var body = demandSaveBody(fresh);
        Object.keys(opts.patch).forEach(function(k){ body[k] = opts.patch[k]; });
        return API.put("/api/demands/" + encodeURIComponent(ctx.d.id), body).then(function(res){
          demandApplyServer(ctx.d, res);
          ctx.sync();
          toast(opts.okMsg || "已保存", "fs");
          loadDemands({ silent:true });
        }, function(retryEx){
          if(retryEx && retryEx.code === 409){
            toast("仍与其他修改冲突，已刷新为最新内容，请重新编辑", "warn");
            demandReloadInPlace(ctx);
          }else{
            toast((retryEx && retryEx.message) || "保存失败", "bad");
          }
        });
      });
    });
  }).catch(function(){
    toast("保存冲突，且无法读取最新版本；请稍后重试", "bad");
  });
}
function demandQuickSave(ctx, action, payload, okMsg){
  return demandSaveQueued(ctx.layer, function(){
    payload.revision = ctx.d.revision;
    return API.post("/api/demands/" + encodeURIComponent(ctx.d.id) + "/" + action, payload).then(function(res){
      demandApplyServer(ctx.d, res);
      ctx.sync();
      toast(okMsg, "fs");
      loadDemands({ silent:true });
      return res;
    }, function(ex){
      demandSaveFailed(ex, ctx);
      throw ex;
    });
  }).catch(function(){});
}
/* 保存成功后的 8 秒撤销：重新读最新版本，仅当该字段仍是刚保存的值时才用最新 revision 写回旧值 */
function demandOfferUndo(ctx, patch, undo, okMsg, saved){
  toastAction(okMsg, "撤销", function(){
    /* 与内联保存同队列：点击撤销若顺带触发了失焦保存，先等它落库再读最新版本 */
    demandSaveQueued(ctx.layer, function(){
      return API.get("/api/demands/" + encodeURIComponent(ctx.d.id)).then(function(fresh){
        if(!fresh){ toast("撤销失败：读不到最新版本，请刷新后重试", "warn"); return; }
        var stale = Object.keys(patch).some(function(k){
          var savedVal = saved && saved[k] !== undefined ? saved[k] : patch[k];
          return demandConflictValue(k, fresh[k]) !== demandConflictValue(k, savedVal);
        });
        if(stale){ toast("撤销失败：该字段已被再次修改", "warn"); return; }
        var body = demandSaveBody(fresh);
        Object.keys(undo).forEach(function(k){ body[k] = undo[k]; });
        return API.put("/api/demands/" + encodeURIComponent(ctx.d.id), body).then(function(res){
          demandApplyServer(ctx.d, res);
          ctx.sync();
          toast("已撤销，恢复为修改前的内容", "fs");
          loadDemands({ silent:true });
        }, function(ex){
          if(ex && ex.code === 409){
            toast("撤销失败：需求又被修改过，已刷新为最新内容", "warn");
            demandReloadInPlace(ctx);
          }else{
            toast((ex && ex.message) || "撤销失败", "bad");
          }
        });
      }, function(){
        toast("撤销失败：读不到最新版本，请刷新后重试", "warn");
      });
    }).catch(function(){});
  });
}
function demandPutField(ctx, patch, okMsg, undo){
  return demandSaveQueued(ctx.layer, function(){
    var body = demandSaveBody(ctx.d);
    Object.keys(patch).forEach(function(k){ body[k] = patch[k]; });
    return API.put("/api/demands/" + encodeURIComponent(ctx.d.id), body).then(function(res){
      demandApplyServer(ctx.d, res);
      ctx.sync();
      if(undo && typeof toastAction === "function") demandOfferUndo(ctx, patch, undo, okMsg, res);
      else toast(okMsg, "fs");
      loadDemands({ silent:true });
      return res;
    }, function(ex){
      demandSaveFailed(ex, ctx, { patch: patch, okMsg: okMsg });
      throw ex;
    });
  }).catch(function(){});
}
function demandFieldValue(d, field){
  if(field === "title") return d.title || "";
  if(field === "desc") return d.description || "";
  if(field === "source") return d.source || "";
  return d.acceptText || "";
}
function demandRenderField(el, ctx, field){
  if(field === "title") el.textContent = ctx.d.title || "";
  else if(field === "source"){
    el.textContent = ctx.d.source || "未填写";
    el.title = ctx.d.source || "";
  }
  else if(field === "desc") el.innerHTML = demandDetailHTML(ctx.d.description);
  else el.innerHTML = demandDetailPlain(ctx.d.acceptText);
}
function demandFocusEnd(el){
  try{
    if(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")){
      var end = el.value.length;
      el.setSelectionRange(end, end);
      return;
    }
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
    var last = null, node;
    while((node = walker.nextNode())) last = node;
    var range = document.createRange();
    if(last){
      range.setStart(last, last.textContent.length);
      range.collapse(true);
    }else{
      range.selectNodeContents(el);
      range.collapse(false);
    }
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }catch(e){ try{ el.focus(); }catch(err){ /* noop */ } }
}
var demandInlineDesc = null;
/* 零模型模板补全：验收标准里已有的句子直接作为 chip，点一下插入光标处（不调模型） */
function demandContinueTemplates(d){
  return String((d && d.acceptText) || "").split(/\r?\n/).map(function(line){
    return line.replace(/^\s*[-*·•\d.、)）]+\s*/, "").trim();
  }).filter(Boolean).slice(0, 4).map(function(text){
    return { label: "验收：" + (text.length > 16 ? text.slice(0, 16) + "…" : text), text: text };
  });
}
function demandStartInlineDesc(el, ctx){
  if(!el || demandInlineDesc) return;
  var host = document.createElement("div");
  host.className = "read-desc-edit";
  host.style.minHeight = "100px";
  el.hidden = true;
  el.parentElement.insertBefore(host, el.nextSibling);
  var st = demandInlineDesc = { el:el, host:host, ctx:ctx, before:demandFieldValue(ctx.d, "desc"), ed:null, box:null };
  var images = createDescImageUploader({
    targetId: function(){ return ctx.d.id; },
    uploadPath: "/api/demands/" + encodeURIComponent(ctx.d.id) + "/description-images",
    readOnly: function(){ return !canWriteDemand(ctx.d) || isClosedDemand(ctx.d); }
  });
  loadSunEditor().then(function(){
    if(demandInlineDesc !== st || !host.isConnected) return;
    var ed = createSunEditor(host, {
      lang: window.SUNEDITOR_LANG.zh_cn, width: "100%", height: "auto", minHeight: "100px",
      placeholder: "需求描述，可直接粘贴或拖入图片", buttonList: [], mode: "classic",
      resizingBar: false, showPathLabel: false, charCounter: false, imageUploadSizeLimit: 3 * 1024 * 1024
    });
    if(demandInlineDesc !== st){ ed.destroy(); return; }
    st.ed = ed;
    st.box = host.nextElementSibling;
    if(st.box) st.box.classList.add("inline-desc-editor");
    bindEditorEvents(ed, {
      onImageUploadBefore: images.handleBefore,
      onImageUpload: function(img){ fitInsertedImage(img, st.box && st.box.querySelector(".sun-editor-editable")); }
    });
    ed.setContents(demandHtmlForEditor(st.before), false);
    var area = st.box && st.box.querySelector(".sun-editor-editable");
    if(!area){ demandEndInlineDesc(false); return; }
    area.addEventListener("focusout", function(e){
      setTimeout(function(){
        if(demandInlineDesc !== st) return;
        var active = document.activeElement;
        if(active && (st.box.contains(active) || active.closest(".se-modal-area"))) return;
        if(!e.relatedTarget && (!active || active === document.body)) return;
        demandEndInlineDesc(true);
      }, 0);
    });
    st.onPointerDown = function(e){
      if(demandInlineDesc !== st) return;
      if(st.box.contains(e.target) || (e.target.closest && e.target.closest(".se-modal-area"))) return;
      demandEndInlineDesc(true);
    };
    document.addEventListener("pointerdown", st.onPointerDown, true);
    if(st.box) st.box.addEventListener("keydown", function(e){
      if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); demandEndInlineDesc(false); }
      else if(e.key === "Enter" && (e.metaKey || e.ctrlKey)){ e.preventDefault(); e.stopPropagation(); demandEndInlineDesc(true); }
    }, true);
    area.focus();
    demandFocusEnd(area);
    /* 屏7 描述续写：停顿 1.2s 或 Ctrl/⌘+Space 出灰字草稿，只插入不自动保存 */
    st.detachAi = attachContinuation({
      area: area, mount: st.box, kind: "demand", id: st.ctx.d.id, field: "description",
      templates: demandContinueTemplates(st.ctx.d)
    });
  }).catch(function(){
    if(demandInlineDesc === st) demandEndInlineDesc(false);
    toast("富文本编辑器加载失败，请检查网络后重试", "warn");
  });
}
function demandEndInlineDesc(save){
  var st = demandInlineDesc;
  if(!st) return;
  /* 先摘掉灰字与续写条，否则草稿会被 getContents 一起读进正文 */
  if(st.detachAi) st.detachAi();
  var val = "";
  if(st.ed){
    try{ val = demandHtmlForSave(st.ed.getContents(true)); }catch(e){ val = ""; }
  }
  /* 与表单提交同口径的字数上限：超限时保持编辑态，不能销毁编辑器把用户内容丢掉 */
  if(save && demandDescText(val).length > DEM_DESC_MAX){
    toast("需求描述最多 " + DEM_DESC_MAX + " 字，请精简后再保存", "warn");
    var area = st.box && st.box.querySelector(".sun-editor-editable");
    if(area) area.focus();
    return;
  }
  demandInlineDesc = null;
  if(st.onPointerDown) document.removeEventListener("pointerdown", st.onPointerDown, true);
  if(st.ed){
    try{ st.ed.destroy(); }catch(e){ /* noop */ }
  }
  if(st.box && st.box.parentElement) st.box.remove();
  if(st.host && st.host.parentElement) st.host.remove();
  st.el.hidden = false;
  if(!save){ demandRenderField(st.el, st.ctx, "desc"); return; }
  var beforeText = demandDescText(st.before);
  if(demandDescText(val) === beforeText && val === demandFieldValue(st.ctx.d, "desc")){
    demandRenderField(st.el, st.ctx, "desc");
    return;
  }
  var proceed = function(){
    demandPutField(st.ctx, { description:val || null }, "需求描述已保存", { description: st.before || null });
  };
  /* 编辑器已收起再确认：取消时把读态还原为原描述，不写库 */
  if(!demandDescText(val) && beforeText){
    UI.showConfirm({
      title: "清空需求描述？",
      msg: "保存后描述会变为空，原内容不再展示；保存后 8 秒内可以撤销。",
      okText: "清空并保存",
      cancelText: "保留原描述"
    }).then(function(ok){
      if(!ok){ demandRenderField(st.el, st.ctx, "desc"); return; }
      proceed();
    });
    return;
  }
  proceed();
}
function demandStartTextEdit(el, ctx, field){
  if(!el || el.isContentEditable) return;
  if(!canWriteDemand(ctx.d)){ denyDemandReadOnly(); return; }
  if(isClosedDemand(ctx.d)){ toast("已关闭的需求不能直接编辑", "warn"); return; }
  if(field === "title" && ctx.d.status !== "review") return;
  if(field === "desc"){ demandStartInlineDesc(el, ctx); return; }
  el.textContent = demandFieldValue(ctx.d, field);
  el.setAttribute("contenteditable", "true");
  el.setAttribute("role", "textbox");
  el.setAttribute("aria-multiline", field === "title" || field === "source" ? "false" : "true");
  el.classList.add("inline-edit-field");
  /* 窄屏概览是两列网格：编辑时让这一行独占整行，输入框才不会被压成窄条 */
  var metaRow = el.closest ? el.closest(".rf-meta") : null;
  if(metaRow) metaRow.classList.add("is-editing");
  try{ el.focus(); }catch(e){ /* noop */ }
  demandFocusEnd(el);
}
function demandCancelTextEdit(el, ctx, field){
  if(!el || !el.isContentEditable) return;
  el.removeAttribute("contenteditable");
  el.removeAttribute("aria-multiline");
  /* 来源的值本身不可聚焦，键盘入口是外层 data-dem-fact 行 */
  if(field === "source") el.removeAttribute("role");
  else el.setAttribute("role", "button");
  el.classList.remove("inline-edit-field");
  var metaRow = el.closest ? el.closest(".rf-meta") : null;
  if(metaRow) metaRow.classList.remove("is-editing");
  demandRenderField(el, ctx, field);
}
function demandFinishTextEdit(el, ctx, field, save){
  if(!el || !el.isContentEditable) return;
  if(field === "desc") return;
  var val = String(el.innerText || "").replace(/\u00a0/g, " ");
  if(field === "title" || field === "source") val = val.replace(/[\r\n]+/g, " ").replace(/^\s+|\s+$/g, "");
  else val = val.replace(/^\s+|\s+$/g, "");
  if(save && field === "title" && !val){
    toast("需求标题不能为空", "warn");
    try{ el.focus(); }catch(e){ /* noop */ }
    return;
  }
  var over = field === "source" && val.length > DEMAND_SOURCE_MAX;
  if(over) val = val.slice(0, DEMAND_SOURCE_MAX);
  el.removeAttribute("contenteditable");
  if(field === "source") el.removeAttribute("role");
  else el.setAttribute("role", "button");
  el.removeAttribute("aria-multiline");
  el.classList.remove("inline-edit-field");
  var metaRow = el.closest ? el.closest(".rf-meta") : null;
  if(metaRow) metaRow.classList.remove("is-editing");
  if(!save || val === demandFieldValue(ctx.d, field)){
    demandRenderField(el, ctx, field);
    return;
  }
  if(over) toast("来源最多 " + DEMAND_SOURCE_MAX + " 字，已截断保存", "warn");
  var patch = {};
  if(field === "title") patch.title = val || null;
  else if(field === "desc") patch.description = val || null;
  else if(field === "source") patch.source = val || null;
  else patch.acceptText = val || null;
  var okMsg = field === "title" ? "标题已保存"
    : field === "desc" ? "需求描述已保存"
      : field === "source" ? (val ? "来源已更新" : "已清空来源")
        : "验收标准已保存";
  var prevAccept = ctx.d.acceptText || null;
  var proceed = function(){
    demandPutField(ctx, patch, okMsg, field === "accept" ? { acceptText: prevAccept } : null);
  };
  /* 验收标准从有到空要二次确认；取消时还原读态，不写库 */
  if(field === "accept" && !val && String(prevAccept || "").trim()){
    UI.showConfirm({
      title: "清空验收标准？",
      msg: "保存后该需求的验收标准会变为空，原内容不再展示；保存后 8 秒内可以撤销。",
      okText: "清空并保存",
      cancelText: "保留原内容"
    }).then(function(ok){
      if(!ok){ demandRenderField(el, ctx, field); return; }
      proceed();
    });
    return;
  }
  proceed();
}
function openDemandPriorityFact(anchor, ctx){
  var cur = ctx.d.priority || "P2";
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "168px";
  menu.innerHTML = '<div class="menu-title">优先级</div>' + PRIORITIES.map(function(p){
    return '<button class="menu-item" type="button" data-dem-fact-pri="' + p + '">'
      + '<span style="width:8px;height:8px;border-radius:50%;background:' + esc(priColor(p)) + '"></span>'
      + p + ' · ' + esc(priName(p)) + (p === cur ? '<span class="k">当前</span>' : '') + '</button>';
  }).join("");
  UI.openPop(menu, anchor, { align:"left", width:190, onClose:function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-dem-fact-pri]");
    if(!b) return;
    UI.closeAllPops();
    var p = b.dataset.demFactPri;
    if(p === cur) return;
    demandQuickSave(ctx, "priority", { priority:p }, "优先级已调整为 " + p);
  });
  var first = menu.querySelector(".menu-item");
  if(first){ try{ first.focus(); }catch(e){ /* noop */ } }
}
function openDemandExpectFact(anchor, ctx){
  var cur = ctx.d.expectDate ? String(ctx.d.expectDate).substring(0, 10) : "";
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.innerHTML = '<div class="menu-title">期望交付</div>'
    + '<div class="menu-field"><input class="input" type="date" id="demFactExpect" value="' + esc(cur) + '" aria-label="期望交付日期"></div>'
    + '<div class="menu-foot"><button class="btn sm" type="button" data-dem-exp-clear>清除</button>'
    + '<button class="btn sm primary" type="button" data-dem-exp-save>保存</button></div>';
  UI.openPop(menu, anchor, { align:"left", width:250, onClose:function(){ menu.remove(); } });
  var input = menu.querySelector("#demFactExpect");
  function commit(clear){
    var next = clear ? "" : (input ? input.value : "");
    UI.closeAllPops();
    if((next || "") === cur) return;
    demandQuickSave(ctx, "expect-date", { expectDate:next || null },
      next ? ("期望交付已设为 " + next) : "已清空期望交付");
  }
  menu.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-exp-clear]")) commit(true);
    else if(e.target.closest("[data-dem-exp-save]")) commit(false);
  });
  if(input){
    input.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); commit(false); }
    });
    setTimeout(function(){ try{ input.focus(); }catch(e){ /* noop */ } }, 30);
  }
}
function openDemandProposedFact(anchor, ctx){
  var cur = ctx.d.proposedDate ? String(ctx.d.proposedDate).substring(0, 10) : "";
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.innerHTML = '<div class="menu-title">业务提出日期</div>'
    + '<div class="menu-field"><input class="input" type="date" id="demFactProposed" value="' + esc(cur) + '" max="' + esc(iso(new Date())) + '" aria-label="业务提出日期"></div>'
    + '<div class="menu-foot"><button class="btn sm" type="button" data-dem-prop-clear>清除</button>'
    + '<button class="btn sm primary" type="button" data-dem-prop-save>保存</button></div>';
  UI.openPop(menu, anchor, { align:"left", width:250, onClose:function(){ menu.remove(); } });
  var input = menu.querySelector("#demFactProposed");
  function commit(clear){
    var next = clear ? "" : (input ? input.value : "");
    if(next && next > iso(new Date())){
      toast("业务提出时间不能晚于今天", "warn");
      return;
    }
    UI.closeAllPops();
    if((next || "") === cur) return;
    demandPutField(ctx, { proposedDate:next || null },
      next ? ("业务提出日期已设为 " + next) : "已清空业务提出日期");
  }
  menu.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-prop-clear]")) commit(true);
    else if(e.target.closest("[data-dem-prop-save]")) commit(false);
  });
  if(input){
    input.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); commit(false); }
    });
    setTimeout(function(){ try{ input.focus(); }catch(e){ /* noop */ } }, 30);
  }
}
/* WSJF 四项分值就地编辑：列表、工作页与详情共用一套弹层；
   单项 0–10，工作量至少 1，四项齐全才计分（口径与整单编辑弹窗一致）。 */
function demandWsjfInt(el, min){
  var raw = String(el && el.value != null ? el.value : "").trim();
  if(raw === "") return null;
  var v = Math.round(Number(raw));
  if(isNaN(v)) v = min;
  return Math.max(min, Math.min(10, v));
}
function openDemandWsjfEditor(anchor, d, save){
  var cur = {
    b: d.wsjfBusiness == null ? null : d.wsjfBusiness,
    u: d.wsjfUrgency == null ? null : d.wsjfUrgency,
    r: d.wsjfRisk == null ? null : d.wsjfRisk,
    e: d.wsjfEffort == null ? null : d.wsjfEffort
  };
  function val(v){ return v == null ? "" : String(v); }
  var menu = document.createElement("div");
  menu.className = "menu dem-wsjf-pop";
  menu.innerHTML = '<div class="menu-title">WSJF 评分</div>'
    + '<div class="dem-wsjf-fields">'
    +   '<label>业务价值<input class="input" type="number" inputmode="numeric" min="0" max="10" step="1" data-wsjf="b" value="' + val(cur.b) + '" aria-label="业务价值"></label>'
    +   '<label>紧迫度<input class="input" type="number" inputmode="numeric" min="0" max="10" step="1" data-wsjf="u" value="' + val(cur.u) + '" aria-label="紧迫度"></label>'
    +   '<label>风险<input class="input" type="number" inputmode="numeric" min="0" max="10" step="1" data-wsjf="r" value="' + val(cur.r) + '" aria-label="风险"></label>'
    +   '<label>工作量<input class="input" type="number" inputmode="numeric" min="1" max="10" step="1" data-wsjf="e" value="' + val(cur.e) + '" aria-label="工作量"></label>'
    + '</div>'
    + '<p class="foot-note dem-wsjf-tip">单项 0–10；四项都填才计分，工作量至少 1。</p>'
    + '<div class="menu-foot"><button class="btn sm" type="button" data-wsjf-clear>清除评分</button>'
    + '<button class="btn sm primary" type="button" data-wsjf-save>保存</button></div>';
  UI.openPop(menu, anchor, { align:"left", width:270, onClose:function(){ menu.remove(); } });
  function field(kind){
    return menu.querySelector('[data-wsjf="' + kind + '"]');
  }
  function commit(clear){
    var curEmpty = cur.b == null && cur.u == null && cur.r == null && cur.e == null;
    var payload = clear
      ? { wsjfBusiness:null, wsjfUrgency:null, wsjfRisk:null, wsjfEffort:null }
      : {
          wsjfBusiness:demandWsjfInt(field("b"), 0),
          wsjfUrgency:demandWsjfInt(field("u"), 0),
          wsjfRisk:demandWsjfInt(field("r"), 0),
          wsjfEffort:demandWsjfInt(field("e"), 1)
        };
    UI.closeAllPops();
    if(clear ? curEmpty : (payload.wsjfBusiness === cur.b && payload.wsjfUrgency === cur.u
        && payload.wsjfRisk === cur.r && payload.wsjfEffort === cur.e)) return;
    var empty = payload.wsjfBusiness == null && payload.wsjfUrgency == null
      && payload.wsjfRisk == null && payload.wsjfEffort == null;
    save(payload, empty ? "已清除 WSJF 评分" : "WSJF 评分已更新");
  }
  menu.addEventListener("click", function(e){
    if(e.target.closest("[data-wsjf-save]")) commit(false);
    else if(e.target.closest("[data-wsjf-clear]")) commit(true);
  });
  Array.prototype.forEach.call(menu.querySelectorAll("[data-wsjf]"), function(input){
    input.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); commit(false); }
      else if(e.key === "Escape"){ e.preventDefault(); UI.closeAllPops(); }
    });
  });
  setTimeout(function(){
    var first = field("b");
    if(first){ try{ first.focus(); first.select(); }catch(e){ /* noop */ } }
  }, 30);
}
function openDemandModuleFact(anchor, ctx){
  var cur = ctx.d.categoryId || "";
  var cats = (rt.categoriesCache || []).filter(function(c){ return c.projectId === ctx.d.reqId; });
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "200px";
  menu.innerHTML = '<div class="menu-title">分类</div>'
    + '<button class="menu-item" type="button" data-dem-fact-cat="">未分类'
    + (!cur ? '<span class="k">当前</span>' : '') + '</button>'
    + cats.map(function(c){
        return '<button class="menu-item" type="button" data-dem-fact-cat="' + esc(c.id) + '">' + esc(c.name)
          + (c.id === cur ? '<span class="k">当前</span>' : '') + '</button>';
      }).join("")
    + (cats.length ? "" : '<p class="foot-note" style="padding:8px 10px;margin:0">该项目还没有分类</p>');
  UI.openPop(menu, anchor, { align:"left", width:220, onClose:function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-dem-fact-cat]");
    if(!b) return;
    UI.closeAllPops();
    var next = b.dataset.demFactCat || "";
    if(next === cur) return;
    demandPutField(ctx, { categoryId:next || null },
      next ? ("分类已改为「" + catNameById(next) + "」") : "已清除分类");
  });
  var first = menu.querySelector(".menu-item");
  if(first){ try{ first.focus(); }catch(e){ /* noop */ } }
}
/* 所属项目就地迁移：候选与列表行内同口径（当前项目保留，其余只列未归档且可写），
   选中后先预览随迁范围并双重确认，确认后才调用迁移端点 */
function openDemandProjectFact(anchor, ctx){
  var d = ctx.d;
  if(!demandProjectMovable(d)){ toast("当前状态不能更换所属项目", "warn"); return; }
  openProjectScope(anchor, {
    mode:"owner",
    value:d.reqId,
    title:"所属项目",
    projects:demandMoveTargets(d.reqId),
    isProjectDisabled:function(req){ return !canEditReq(req.id); },
    onChange:function(reqId){
      if(reqId === d.reqId) return;
      confirmDemandMove(d, reqId).then(function(ok){
        if(!ok) return;
        demandQuickSave(ctx, "move", { reqId:reqId }, "已移至「" + reqNameById(reqId) + "」");
      }).catch(function(ex){
        toast(ex && ex.message ? ex.message : "读取迁移范围失败", "bad");
      });
    }
  });
}
function openDemandTypeFact(anchor, ctx){
  var cur = ctx.d.itemKind || "其他";
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "168px";
  menu.innerHTML = '<div class="menu-title">需求类型</div>' + dictOptions("demand_kind").map(function(o){
    return '<button class="menu-item" type="button" data-dem-fact-kind="' + esc(o.value) + '">' + esc(o.label)
      + (o.value === cur ? '<span class="k">当前</span>' : '') + '</button>';
  }).join("")
    + '<button class="menu-item" type="button" data-dem-fact-kind-add="1">＋ 新增类型</button>';
  UI.openPop(menu, anchor, { align:"left", width:190, onClose:function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-fact-kind-add]")){
      UI.closeAllPops();
      promptAddOption("demand_kind").then(function(name){
        if(name) demandPutField(ctx, { itemKind:name }, "需求类型已改为「" + name + "」");
      }).catch(function(){ /* 失败提示已在候选模块内给出 */ });
      return;
    }
    var b = e.target.closest("[data-dem-fact-kind]");
    if(!b) return;
    UI.closeAllPops();
    var next = b.dataset.demFactKind;
    if(next === cur) return;
    demandPutField(ctx, { itemKind:next }, "需求类型已改为「" + next + "」");
  });
  var first = menu.querySelector(".menu-item");
  if(first){ try{ first.focus(); }catch(e){ /* noop */ } }
}
/* 评审人候选与新建/编辑表单同口径：项目花名册里可写的人，排除自己和只读成员。
   进入流转后也可更换，调用方各自决定保存入口（详情就地 / 列表行内） */
function demReviewerMenu(anchor, d, apply){
  var cur = d.reviewerUserId || "";
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "220px";
  menu.innerHTML = '<div class="menu-title">评审人</div><p class="foot-note" style="padding:8px 10px;margin:0">加载成员…</p>';
  UI.openPop(menu, anchor, { align:"left", width:240, onClose:function(){ menu.remove(); } });
  loadProjectMembers(rt.currentWs.id, d.reqId).then(function(roster){
    if(!menu.isConnected) return;
    var me = rt.currentUser && rt.currentUser.id;
    var opts = ((roster && roster.members) || []).filter(function(m){
      return m && m.userId && m.userId !== me && m.access !== "read";
    });
    var names = {};
    opts.forEach(function(m){ names[m.userId] = m.displayName || m.username || m.userId; });
    /* 当前评审人可能已不在可写名单（换项目或降权），仍保留一行，避免看起来像被清空 */
    if(cur && !names[cur]){
      names[cur] = demReviewerName(d) || cur;
      opts = [{ userId:cur }].concat(opts);
    }
    return API.get("/api/people/suggestions", {
      role:"reviewer", title:d.title || "", projectId:d.reqId || "", categoryId:d.categoryId || ""
    }).catch(function(){ return []; }).then(function(recList){
      if(!menu.isConnected) return;
      var recIds = {};
      var recHTML = "";
      (Array.isArray(recList) ? recList : []).forEach(function(c){
        if(!c || !c.userId || !names[c.userId] || recIds[c.userId]) return;
        recIds[c.userId] = true;
        var reason = c.reason || "";
        recHTML += '<button class="menu-item dem-rev-rec" type="button" data-dem-fact-rev="' + esc(c.userId) + '">' +
          '<span class="dem-rev-main"><b>' + esc(names[c.userId]) + '</b>' +
          '<small>' + (c.lowConfidence ? '<span class="sp-weak">建议核对</span>' : '') +
          (reason ? '<span title="' + esc(reason) + '">' + esc(reason) + '</span>' : '') + '</small></span>' +
          (c.userId === cur ? '<span class="k">当前</span>' : '') + '</button>';
      });
      var normal = opts.filter(function(m){ return !recIds[m.userId]; });
      menu.innerHTML = '<div class="menu-title">评审人</div>'
        + (recHTML ? '<div class="menu-title dem-rev-sub">推荐</div>' + recHTML : '')
        + (recHTML ? '<div class="menu-title dem-rev-sub">全部成员</div>' : '')
        + '<button class="menu-item" type="button" data-dem-fact-rev="">未指派'
        + (!cur ? '<span class="k">当前</span>' : '') + '</button>'
        + normal.map(function(m){
            return '<button class="menu-item" type="button" data-dem-fact-rev="' + esc(m.userId) + '">' + esc(names[m.userId])
              + (m.userId === cur ? '<span class="k">当前</span>' : '') + '</button>';
          }).join("")
        + (opts.length ? "" : '<p class="foot-note" style="padding:8px 10px;margin:0">项目里没有其他可写成员可指派</p>');
      menu.onclick = function(e){
        var b = e.target.closest("[data-dem-fact-rev]");
        if(!b) return;
        UI.closeAllPops();
        var next = b.dataset.demFactRev || "";
        if(next === cur) return;
        apply(next, names[next] || "");
      };
      var first = menu.querySelector(".menu-item");
      if(first){ try{ first.focus(); }catch(e){ /* noop */ } }
    });
  }).catch(function(){
    if(menu.isConnected){
      menu.innerHTML = '<div class="menu-title">评审人</div><p class="foot-note" style="padding:8px 10px;margin:0">成员加载失败，请稍后重试</p>';
    }
  });
}
/* 详情抽屉用统一人员浮层：展示公司 / 部门 / 岗位；候选与表单、列表行内同一口径 */
function openDemandReviewerPicker(anchor, d, apply){
  var curId = d.reviewerUserId || "", curName = demReviewerName(d);
  var picker = null;
  function load(){
    if(!picker || !UI.popOpen(picker.el)) return;
    picker.refresh({ loading:true, error:"" });
    demandReviewerOptions(d.reqId).then(function(opts){
      if(!UI.popOpen(picker.el)) return;
      var unavailable = curId && !opts.some(function(o){ return o.id === curId; })
        ? { id:curId, name:curName || curId } : null;
      picker.refresh({ options:opts, loading:false, error:"", unavailable:unavailable });
    }).catch(function(ex){
      if(UI.popOpen(picker.el)) picker.refresh({ loading:false, options:[], error:(ex && ex.message) || "网络异常" });
    });
  }
  picker = openPeoplePicker({
    anchor:anchor, title:"评审人", options:[], loading:true,
    currentId:curId, currentName:curName,
    allowClear:true, clearLabel:"未指派 · 项目可写成员都可以认领",
    rec:{ params:{ role:"reviewer", title:d.title || "", projectId:d.reqId || "", categoryId:d.categoryId || "" } },
    foot:"评审人只决定待办归属：指派后进入对方「待我评审」；未指派时项目可写成员可以认领。公司 / 部门 / 岗位仅展示，不改变候选范围。",
    onRetry:load,
    onPick:function(o){ apply(o ? o.id : "", o ? o.name : ""); }
  });
  load();
}
function openDemandReviewerFact(anchor, ctx){
  openDemandReviewerPicker(anchor, ctx.d, function(next, name){
    var reviewing = ctx.d.status === "review";
    demandQuickSave(ctx, "reviewer", { reviewerUserId:next || null },
      next ? ("评审人已指派给「" + name + "」")
        : (reviewing ? "已改为未指派，项目可写成员可以认领" : "已清除评审人"));
  });
}
function openDemandFactEditor(kind, anchor, ctx){
  if(!ctx || !ctx.d) return;
  if(!canWriteDemand(ctx.d)){ denyDemandReadOnly(); return; }
  if(isClosedDemand(ctx.d)){ toast("已关闭的需求不能直接编辑", "warn"); return; }
  if(kind === "priority") return openDemandPriorityFact(anchor, ctx);
  if(kind === "expect") return openDemandExpectFact(anchor, ctx);
  if(kind === "proposed") return openDemandProposedFact(anchor, ctx);
  if(kind === "version"){
    /* 目标版本只在已排期可直接换；其余状态给出去处，避免点卡片毫无反应 */
    if(ctx.d.status === "plan"){
      if(!canScheduleDemand(ctx.d)){ denySchedule(); return; }
      return openDemandVersionMenu(anchor, ctx.d, function(res){
        demandApplyServer(ctx.d, res);
        ctx.sync();
      }, function(work){ return demandSaveQueued(ctx.layer, work); });
    }
    if(ctx.d.status === "pass"){
      if(!canScheduleDemand(ctx.d)){ denySchedule(); return; }
      openPlanDialog(ctx.d.id);
      return;
    }
    if(ctx.d.status === "review"){ toast("评审通过后才能安排排期，届时选择目标版本", "warn"); return; }
    if(ctx.d.status === "done"){ toast("已完成的需求不再调整目标版本", "warn"); return; }
    toast("当前状态不能调整目标版本", "warn");
    return;
  }
  if(kind === "module") return openDemandModuleFact(anchor, ctx);
  if(kind === "project") return openDemandProjectFact(anchor, ctx);
  if(kind === "type"){
    /* 需求类型只在待评审开放，进入流转后由状态动作决定，和整单编辑表单同一口径 */
    if(ctx.d.status !== "review"){
      toast("已进入流转，需求类型由流转动作决定，不能再直接改", "warn");
      return;
    }
    return openDemandTypeFact(anchor, ctx);
  }
  if(kind === "wsjf"){
    return openDemandWsjfEditor(anchor, ctx.d, function(payload, msg){
      demandQuickSave(ctx, "wsjf", payload, msg);
    });
  }
  /* 评审人进入流转后仍可更换：只是后续评审/认领的归属人，不改变状态 */
  if(kind === "reviewer") return openDemandReviewerFact(anchor, ctx);
  /* 来源是纯文本，与标题/描述一样就地编辑，不再弹输入框 */
  if(kind === "source"){
    var textEl = anchor ? anchor.querySelector('[data-dem-text="source"]') : null;
    if(textEl) demandStartTextEdit(textEl, ctx, "source");
  }
}
/* ---------- 提醒人（关注） ----------
   一个人一份名单：提交人默认接收，不占名单；项目可写者可代他人添加/移除，任何可见成员可自我关注。
   关注后走 demand_watch 个人偏好，与提交人的 demand_status 分开，避免两边重复打扰。 */
function updateDemandWatchButton(layer, res){
  var toggle = layer.querySelector("[data-dem-watch-toggle]");
  var caret = layer.querySelector("[data-dem-watch-btn]");
  var isCreator = !!(rt.currentUser && res && res.creatorId && rt.currentUser.id === res.creatorId);
  var on = !isCreator && !!(res && res.watching);
  if(toggle){
    toggle.classList.toggle("is-on", on);
    toggle.setAttribute("aria-pressed", on ? "true" : "false");
    toggle.title = isCreator ? "你是提交人，默认接收通知；点开查看提醒人名单"
      : (on ? "已关注：需求状态流转、内容编辑与新评论都会通知你；点击取消" : "关注这个需求：状态流转、内容编辑与新评论都会通知你");
    var label = toggle.querySelector("[data-dem-watch-label]");
    if(label) label.textContent = isCreator ? "提醒人" : (on ? "已关注" : "关注");
  }
  if(caret){
    caret.setAttribute("aria-expanded", "false");
    caret.title = "查看提醒人名单";
  }
  var cnt = layer.querySelector("[data-dem-watch-count]");
  if(cnt){
    var n = res ? Number(res.count) || 0 : 0;
    cnt.textContent = n ? String(n) : "";
    cnt.hidden = !n;
  }
}
/* 列表星标：watching 未回填（旧缓存）时不出按钮，避免把「未知」画成未关注 */
function demStarHTML(d){
  if(!d || d.watching === undefined || d.watching === null) return "";
  var on = !!d.watching;
  var title = on ? "已关注：需求变更会通知你；点击取消" : "关注这个需求：状态流转、内容编辑与新评论都会通知你";
  return '<button class="dem-star' + (on ? ' is-on' : '') + '" type="button" data-dem-star="' + esc(d.id)
    + '" aria-pressed="' + on + '" title="' + title + '" aria-label="' + (on ? "取消关注" : "关注") + '「' + esc(d.title) + '」">'
    + icon("star", 13) + '</button>';
}
/* 同一需求可能同时出现在看板列、列表行与工作页缓存里，状态一次性同步，避免局部渲染后星标不一致 */
function demApplyWatchState(id, on){
  function apply(list){
    (list || []).forEach(function(d){ if(d && d.id === id) d.watching = !!on; });
  }
  apply(demands);
  apply(demWork.items);
  apply(demConfirm.items);
  if(demandBoard){
    Object.keys(demandBoard).forEach(function(key){
      var col = demandBoard[key];
      if(col && col.items) apply(col.items);
    });
  }
  var btns = document.querySelectorAll('[data-dem-star="' + id + '"]');
  Array.prototype.forEach.call(btns, function(b){
    b.classList.toggle("is-on", !!on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.title = on ? "已关注：需求变更会通知你；点击取消" : "关注这个需求：状态流转、内容编辑与新评论都会通知你";
  });
}
/* 列表/卡片星标：点一下关注，再点取消；取消后给 8 秒撤销，避免误点丢失通知 */
function toggleDemandWatch(id, btn){
  var d = findDemandAnywhere(id);
  var on = d ? !!d.watching : (btn ? btn.getAttribute("aria-pressed") === "true" : false);
  if(btn) btn.disabled = true;
  (on ? API.del("/api/demands/" + encodeURIComponent(id) + "/watch")
      : API.post("/api/demands/" + encodeURIComponent(id) + "/watch", {}))
    .then(function(res){
      var next = !!(res && res.watching);
      if(btn) btn.disabled = false;
      demApplyWatchState(id, next);
      notifyMineHome();
      /* 「我关注的」筛选下取消关注要立刻让卡片消失，撤销时再回来 */
      if(demSmart.watching && !next) loadDemands();
      if(on){
        toastAction("已取消关注", "撤销", function(){
          API.post("/api/demands/" + encodeURIComponent(id) + "/watch", {}).then(function(n){
            demApplyWatchState(id, !!(n && n.watching));
            notifyMineHome();
            if(demSmart.watching) loadDemands();
            toast("已恢复关注", "fs");
          }).catch(function(ex){ toast(ex.message || "恢复失败", "bad"); });
        }, "fs", 8000);
      }else{
        toast("已关注，需求变更会通知你", "fs");
      }
    })
    .catch(function(ex){ if(btn) btn.disabled = false; toast(ex.message || "操作失败", "bad"); });
}
/* 详情页头直切：提交人默认接收通知，点击只打开名单；其他人一键关注/取消 */
function toggleDemandWatchFromHeader(btn, layer, id, demand){
  var res = layer.__demWatch;
  function run(state){
    var isCreator = !!(rt.currentUser && state && state.creatorId && rt.currentUser.id === state.creatorId);
    if(isCreator){ openDemandWatchPop(btn, layer, id, demand); return; }
    var on = !!state.watching;
    btn.disabled = true;
    (on ? API.del("/api/demands/" + encodeURIComponent(id) + "/watch")
        : API.post("/api/demands/" + encodeURIComponent(id) + "/watch", {}))
      .then(function(next){
        btn.disabled = false;
        layer.__demWatch = next;
        updateDemandWatchButton(layer, next);
        demApplyWatchState(id, !!(next && next.watching));
        notifyMineHome();
        if(on){
          toastAction("已取消关注", "撤销", function(){
            API.post("/api/demands/" + encodeURIComponent(id) + "/watch", {}).then(function(n){
              layer.__demWatch = n;
              if(layer.isConnected) updateDemandWatchButton(layer, n);
              demApplyWatchState(id, !!(n && n.watching));
              notifyMineHome();
              toast("已恢复关注", "fs");
            }).catch(function(ex){ toast(ex.message || "恢复失败", "bad"); });
          }, "fs", 8000);
        }else{
          toast("已关注，需求变更会通知你", "fs");
        }
      })
      .catch(function(ex){ btn.disabled = false; toast(ex.message || "操作失败", "bad"); });
  }
  if(res) run(res);
  else API.get("/api/demands/" + encodeURIComponent(id) + "/watch").then(function(next){
    layer.__demWatch = next;
    updateDemandWatchButton(layer, next);
    run(next);
  }).catch(function(ex){ toast(ex.message || "关注状态加载失败", "bad"); });
}
function loadDemandWatch(layer, id){
  /* 同一个抽屉元素会复用于不同需求，先清掉上一条的名单，避免浮层闪出别人的关注人 */
  layer.__demWatch = null;
  return API.get("/api/demands/" + encodeURIComponent(id) + "/watch").then(function(res){
    if(!layer.isConnected) return;
    layer.__demWatch = res;
    updateDemandWatchButton(layer, res);
  }).catch(function(){ /* 名单加载失败不影响详情主体 */ });
}
function openDemandWatchPop(anchor, layer, id, demand){
  function show(res){
    var menu = document.createElement("div");
    menu.className = "menu dem-watch-pop";
    menu.style.minWidth = "300px";
    function rowsHTML(){
      var out = [];
      if(res.creatorId){
        out.push('<div class="dem-watch-row is-owner"><span class="dem-watch-name">' + esc(res.creatorName || res.creatorId)
          + '</span><span class="dem-watch-sub">提交人 · 默认接收通知</span></div>');
      }
      (res.watchers || []).forEach(function(w){
        var self = rt.currentUser && rt.currentUser.id === w.userId;
        var canRemove = self || res.canManage;
        out.push('<div class="dem-watch-row">'
          + '<span class="dem-watch-name">' + esc(w.userName || w.userId) + (self ? '<span class="k">我</span>' : '') + '</span>'
          + '<span class="dem-watch-sub">' + (w.addedByName && w.addedBy !== w.userId ? "由 " + esc(w.addedByName) + " 添加" : "已关注") + '</span>'
          + (canRemove
            ? '<button class="icon-btn xs" type="button" data-dem-watch-remove="' + esc(w.userId) + '" title="'
              + (self ? "取消关注" : "移除提醒人") + '" aria-label="' + (self ? "取消关注" : "移除提醒人") + '">'
              + icon("close", 12) + '</button>'
            : '')
          + '</div>');
      });
      if(!res.watchers || !res.watchers.length){
        out.push('<p class="foot-note dem-watch-empty">除了提交人，还没有其他提醒人。</p>');
      }
      return out.join("");
    }
    function render(){
      /* 提交人默认就收通知，不进名单，也不提供「关注 / 取消关注」以免名单出现两条自己 */
      var isCreator = !!(rt.currentUser && res.creatorId && rt.currentUser.id === res.creatorId);
      menu.innerHTML = '<div class="menu-title">提醒人</div>'
        + '<div class="dem-watch-list">' + rowsHTML() + '</div>'
        + (res.canManage
          ? '<div class="dem-watch-add"><button type="button" class="people-field is-empty" data-dem-watch-pick aria-haspopup="dialog" aria-expanded="false">'
            + peopleFieldHTML(null, "添加提醒人", "从项目成员里选择") + '</button></div>'
          : '')
        + '<div class="menu-foot">'
        + (isCreator
          ? '<span class="foot-note">你是提交人，默认接收通知</span>'
          : '<button class="btn sm ' + (res.watching ? '' : 'primary') + '" type="button" data-dem-watch-toggle>'
            + (res.watching ? '取消关注' : '关注这个需求') + '</button>'
            + '<span class="foot-note">关注后状态流转、内容编辑、行内优先级/期望交付调整与新评论都会通知你</span>')
        + '</div>';
    }
    /* 添加提醒人走全站统一人员浮层（公司分组 + 主岗位 / 兼岗）；选中即加入名单。
       打开浮层会先收起本菜单，添加成功后按最新名单重开。 */
    function openAddPicker(){
      var taken = {};
      (res.watchers || []).forEach(function(w){ taken[w.userId] = 1; });
      if(res.creatorId) taken[res.creatorId] = 1;
      API.getAllPages("/api/demands/" + encodeURIComponent(id) + "/mention-candidates").then(function(members){
        var opts = (members || []).filter(function(m){ return m.userId && !taken[m.userId]; }).map(memberToOption);
        openPeoplePicker({
          anchor:anchor, title:"添加提醒人", options:opts,
          rec:{ params:{ role:"watcher", title:(demand && demand.title) || "", projectId:(demand && demand.reqId) || "", categoryId:(demand && demand.categoryId) || "" } },
          emptyText:"没有可添加的成员",
          foot:"<b>岗位</b> = 空间默认岗位；选中后立即加入提醒名单。",
          onPick:function(o){
            if(!o) return;
            API.post("/api/demands/" + encodeURIComponent(id) + "/watchers", { userId:o.id }).then(function(next){
              toast("已添加提醒人", "fs");
              apply(next);
              if(layer.isConnected) openDemandWatchPop(anchor, layer, id, demand);
            }).catch(function(ex){ toast(ex.message || "添加失败", "bad"); });
          }
        });
      }).catch(function(ex){ toast(ex.message || "成员加载失败", "warn"); });
    }
    function apply(next){
      if(!next) return;
      res = next;
      layer.__demWatch = next;
      updateDemandWatchButton(layer, next);
      render();
      notifyMineHome();
    }
    menu.addEventListener("click", function(e){
      var toggle = e.target.closest("[data-dem-watch-toggle]");
      if(toggle){
        var wasWatching = !!res.watching;
        toggle.disabled = true;
        var req = wasWatching
          ? API.del("/api/demands/" + encodeURIComponent(id) + "/watch")
          : API.post("/api/demands/" + encodeURIComponent(id) + "/watch", {});
        req.then(function(next){ apply(next); toast(wasWatching ? "已取消关注" : "已关注，需求变更会通知你", "fs"); })
          .catch(function(ex){ toggle.disabled = false; toast(ex.message || "操作失败", "bad"); });
        return;
      }
      var rm = e.target.closest("[data-dem-watch-remove]");
      if(rm){
        rm.disabled = true;
        API.del("/api/demands/" + encodeURIComponent(id) + "/watchers/" + encodeURIComponent(rm.dataset.demWatchRemove))
          .then(function(next){ apply(next); toast("已移除提醒人", "fs"); })
          .catch(function(ex){ rm.disabled = false; toast(ex.message || "移除失败", "bad"); });
        return;
      }
      if(e.target.closest("[data-dem-watch-pick]")){ openAddPicker(); return; }
    });
    UI.openPop(menu, anchor, { align:"right", width:320, onClose:function(){ menu.remove(); } });
    render();
  }
  if(layer.__demWatch){ show(layer.__demWatch); return; }
  API.get("/api/demands/" + encodeURIComponent(id) + "/watch").then(function(res){
    if(!layer.isConnected) return;
    layer.__demWatch = res;
    updateDemandWatchButton(layer, res);
    show(res);
  }).catch(function(ex){ toast(ex.message || "提醒人加载失败", "bad"); });
}
var demandAiDrafts = [];
/* 确认台实例：重开/换需求时先销毁旧实例，避免迟到响应改到新草稿 */
var demandAiBoard = null;
/* 候选加载序号：丢弃上一轮迟到的分类/版本响应，避免跨项目串数据 */
var demandAiOptSeq = 0;
var demandAiCtx = null;
var demandAiBusy = false;
/* 需求详情里的 AI 一键拆分：只出草稿，勾选确认后才创建；创建口径与手动「新建工作项」一致 */
function runDemandAiSplit(d, layer){
  if(demandAiBusy) return;
  if(!d.description && !d.acceptText){
    toast("需求描述和验收标准都是空的，先补充内容再拆", "warn");
    return;
  }
  var btn = layer.querySelector("[data-dem-ai-split]");
  demandAiBusy = true;
  if(btn) btn.disabled = true;
  AIProgress.run({
    title: "AI 拆需求工作项",
    desc: "正在读「" + d.title + "」，结合描述、验收标准和已有工作项拆成可执行工作项…",
    hint: "通常需要 20–60 秒，可以随时取消",
    errorText: aiErrMsg,
    request: function(signal){
      return API.postWithSignal("/api/ai/demands/" + encodeURIComponent(d.id) + "/split", {}, signal);
    },
    onSuccess: function(res){
      demandAiDrafts = res.tasks || [];
      demandAiCtx = { demand: d, layer: layer };
      renderDemandAiSplit(res);
      UI.openModal($("dlgDemandAiSplit"));
    }
  }).then(function(){
    demandAiBusy = false;
    if(btn) btn.disabled = false;
  });
}
/* 批量拆解的用量行：跨多次调用合并 tokens，模型/来源取首条 */
function demBatchUsageText(us){
  if(!us || !us.length) return "";
  var t = 0, p = 0, c = 0;
  us.forEach(function(u){
    t += Number(u && u.totalTokens) || 0;
    p += Number(u && u.promptTokens) || 0;
    c += Number(u && u.completionTokens) || 0;
  });
  return "共 " + us.length + " 次调用 · 合计 " + t + " tokens（输入 " + p + " / 输出 " + c
    + "）· 模型 " + ((us[0] && us[0].model) || "—")
    + " · " + ((us[0] && us[0].sourceLabel) || "我的额度");
}
function renderDemandAiSplit(res){
  var d = (demandAiCtx && demandAiCtx.demand) || {};
  var proj = d.reqId ? reqNameById(d.reqId) : "";
  var hasDep = demandAiDrafts.some(function(t){ return t.dependsOnIndex >= 0; });
  var dup = demandAiDrafts.filter(function(t){ return t.duplicate; }).length;
  var batch = !!(demandAiCtx && demandAiCtx.batch);
  /* 工时和日期由 AI 按需求计划给默认值，这里汇总成一句，逐条仍可改 */
  var est = 0, starts = [], dues = [];
  demandAiDrafts.forEach(function(t){
    var n = Number(t.estimateDays);
    if(n > 0) est += n;
    if(t.startDate) starts.push(t.startDate);
    if(t.dueDate) dues.push(t.dueDate);
  });
  starts.sort(); dues.sort();
  var estText = est > 0 ? "，预计共 " + (Math.round(est * 2) / 2) + " 天" : "";
  var rangeText = (starts.length && dues.length)
    ? "，计划 " + starts[0].slice(5) + " 至 " + dues[dues.length - 1].slice(5)
    : "";
  var msg;
  if(batch){
    var errs = demandAiCtx.batchErrors || [];
    msg = "已逐条拆解 " + (demandAiCtx.batchDemands || []).length + " 条需求，共拆出 "
      + demandAiDrafts.length + " 条草稿" + estText
      + (dup ? "，其中 " + dup + " 条已有同名工作项（默认不勾选）" : "")
      + (errs.length ? "；" + errs.length + " 条拆解失败：" + (errs[0].error || "") : "")
      + (demandAiCtx.batchQuotaHit ? "；额度已用完，剩余需求下次再拆" : "")
      + "。草稿按来源需求排序，标题前标了来源；勾选的会创建到各自需求下，"
      + "工时、日期已按需求计划给出默认值，标题、描述、类型、优先级、处理人、分类、版本和测试负责人都能直接改；没勾的不会创建"
      + (hasDep ? "；同一条需求里有依赖的两条都勾选时会自动连上依赖" : "") + "。";
  }else{
    msg = "「" + (res.demandTitle || d.title || "") + "」描述与验收共 " + (res.demandChars || 0)
      + " 字，AI 拆出 " + demandAiDrafts.length + " 条" + estText + rangeText
      + (dup ? "，其中 " + dup + " 条已有同名工作项（默认不勾选）" : "")
      + "。勾选的会创建到" + (proj ? "「" + proj + "」" : "本项目") + "的待处理列并关联本需求，"
      + "工时、日期已按需求计划给出默认值，标题、描述、类型、优先级、处理人、分类、版本和测试负责人"
      + "都能直接改；没勾的不会创建"
      + (hasDep ? "；有依赖的两条都勾选时会自动连上依赖" : "") + "。";
    if(res.summary) msg += " " + res.summary;
  }
  $("dlgDemandAiSplitMsg").textContent = msg;
  $("demandAiSplitUsage").textContent = batch
    ? demBatchUsageText(demandAiCtx.batchUsages)
    : aiUsageText(res.usage);

  /* 处理人默认是自己，沿用旧口径；草稿里已指定则保留 */
  var seedOpts = defaultDraftOwnerOptions();
  var me = seedOpts.length ? seedOpts[0] : null;
  var drafts = demandAiDrafts.map(function(t){
    if(t.ownerUserId || t.owner || !me) return t;
    var copy = {};
    for(var k in t){ if(Object.prototype.hasOwnProperty.call(t, k)) copy[k] = t[k]; }
    copy.ownerUserId = me.id;
    copy.owner = me.name;
    return copy;
  });

  if(demandAiBoard){ demandAiBoard.destroy(); demandAiBoard = null; }
  demandAiBoard = mountDraftBoard({
    kind: "task",
    root: $("demandAiSplitList"),
    drafts: drafts,
    context: {
      sourceTitle: res.demandTitle || d.title || "",
      sourceLabel: "需求描述",
      showDemand: false
    },
    options: {
      owners: seedOpts,
      testOwners: seedOpts,
      categories: demandCatOptions(d.reqId),
      versions: []
    },
    onSelectionChange: syncDemandAiFoot
  });
  syncDemandAiFoot(demandAiBoard ? demandAiBoard.selectedCount() : 0);
  loadDemandAiOptions(d.reqId);
}
/* 分类候选按需求所属项目过滤，缓存未加载时先给空表，等候选回来再补 */
function demandCatOptions(reqId){
  return (rt.categoriesCache || []).filter(function(c){ return c.projectId === reqId; })
    .map(function(c){ return { id: c.id, name: c.name }; });
}
/* 处理人、分类、版本候选晚到也没关系：到了就补进确认台，已改的值保留 */
function loadDemandAiOptions(reqId){
  var seq = ++demandAiOptSeq;
  loadDraftOwnerOptions(reqId).then(function(opts){
    if(seq !== demandAiOptSeq || !opts || !opts.length || !demandAiBoard) return;
    demandAiBoard.setOptions({ owners: opts, testOwners: opts });
  }).catch(function(){ /* 候选失败不挡创建 */ });
  if(!rt.categoriesCache || !rt.categoriesCache.length){
    loadCategories().then(function(){
      if(seq !== demandAiOptSeq || !demandAiBoard) return;
      demandAiBoard.setOptions({ categories: demandCatOptions(reqId) });
    }).catch(function(){ /* 同上 */ });
  }
  if(!reqId) return;
  API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(list){
    if(seq !== demandAiOptSeq || !demandAiBoard) return;
    var versions = (list || []).filter(function(v){
      return !v.releasedAt && ["released", "closed", "canceled"].indexOf(v.status) < 0;
    }).map(function(v){ return { id: v.id, name: v.name }; });
    demandAiBoard.setOptions({ versions: versions });
  }).catch(function(){ /* 版本候选失败不挡创建 */ });
}
/* 底部按钮跟随勾选数：0 条时禁用，避免提交空草稿 */
function syncDemandAiFoot(n){
  var btn = $("dlgDemandAiSplitOk");
  if(!btn) return;
  var count = Number(n) || 0;
  btn.disabled = count === 0;
  btn.textContent = count ? "新建选中 " + count + " 个工作项" : "新建选中工作项";
}
function applyDemandAiSplit(){
  var ctx = demandAiCtx;
  if(!ctx || !ctx.demand || !demandAiBoard) return;
  if(ctx.batch){ applyDemBatchAiSplit(ctx); return; }
  var picked = [];
  demandAiBoard.getSelected().forEach(function(it){
    var title = String(it.title || "").trim();
    if(!title) return;
    picked.push({
      title: title,
      description: it.description || "",
      priority: it.priority || "P2",
      itemType: it.itemType || "task",
      severity: it.itemType === "bug" ? (it.severity || "major") : null,
      owner: it.owner || null,
      ownerUserId: it.ownerUserId || null,
      estimateDays: it.estimateDays === "" || it.estimateDays == null ? null : Number(it.estimateDays),
      startDate: it.startDate || null,
      dueDate: it.dueDate || null,
      categoryId: it.categoryId || null,
      testOwner: it.testOwner || null,
      testOwnerUserId: it.testOwnerUserId || null,
      versionId: it.versionId || null,
      dependsOnIndex: it.dependsOnIndex == null ? -1 : it.dependsOnIndex,
      draftIndex: it.index
    });
  });
  if(!picked.length){ toast("至少选一条要创建的工作项", "warn"); return; }

  var btn = $("dlgDemandAiSplitOk");
  btn.disabled = true;
  API.post("/api/ai/demands/" + encodeURIComponent(ctx.demand.id) + "/tasks", { tasks: picked }).then(function(r){
    btn.disabled = false;
    UI.closeModal($("dlgDemandAiSplit"));
    if(demandAiBoard){ demandAiBoard.destroy(); demandAiBoard = null; }
    var msg = "已创建 " + r.created + " 个工作项";
    if(r.linked) msg += "，连上 " + r.linked + " 条依赖";
    if(r.skipped) msg += "，跳过 " + r.skipped + " 个已有的同名项";
    msg += aiApplyFailText(r.failed, "个");
    toast(msg, r.failed && r.failed.length ? "warn" : "fs");
    refreshDemandWork(ctx.layer, ctx.demand.id, ctx.demand.versionId);
  }).catch(function(ex){
    btn.disabled = false;
    syncDemandAiFoot(demandAiBoard ? demandAiBoard.selectedCount() : 0);
    toast(aiErrMsg(ex && ex.message), "bad");
  });
}

/* 批量拆解确认：按来源需求分组逐条提交。
   服务端按 draftIndex 匹配依赖（dependsOnIndex），未勾选的前置项会被自动丢弃，
   所以每条请求直接带原始 draftIndex，不需要重排 */
function applyDemBatchAiSplit(ctx){
  var byDemand = [];
  var indexOf = {};
  demandAiBoard.getSelected().forEach(function(it){
    var title = String(it.title || "").trim();
    if(!title || !it.demandId) return;
    var gi = indexOf[it.demandId];
    if(gi == null){
      gi = byDemand.length;
      indexOf[it.demandId] = gi;
      byDemand.push({ demandId: it.demandId, tasks: [] });
    }
    byDemand[gi].tasks.push({
      title: title,
      description: it.description || "",
      priority: it.priority || "P2",
      itemType: it.itemType || "task",
      severity: it.itemType === "bug" ? (it.severity || "major") : null,
      owner: it.owner || null,
      ownerUserId: it.ownerUserId || null,
      estimateDays: it.estimateDays === "" || it.estimateDays == null ? null : Number(it.estimateDays),
      startDate: it.startDate || null,
      dueDate: it.dueDate || null,
      categoryId: it.categoryId || null,
      testOwner: it.testOwner || null,
      testOwnerUserId: it.testOwnerUserId || null,
      versionId: it.versionId || null,
      dependsOnIndex: it.dependsOnIndex == null ? -1 : it.dependsOnIndex,
      draftIndex: it.index
    });
  });
  if(!byDemand.length){ toast("至少选一条要创建的工作项", "warn"); return; }
  /* 来源需求名从批次上下文里找回，用于失败提示 */
  var nameOf = {};
  (ctx.batchDemands || []).forEach(function(d){ nameOf[d.id] = d.title || d.id; });

  var btn = $("dlgDemandAiSplitOk");
  btn.disabled = true;
  var created = 0, linked = 0, skipped = 0, failed = [];
  var demandErrs = [];
  var seq = byDemand.reduce(function(p, g){
    return p.then(function(){
      return API.post("/api/ai/demands/" + encodeURIComponent(g.demandId) + "/tasks", { tasks: g.tasks })
        .then(function(r){
          created += r.created || 0;
          linked += r.linked || 0;
          skipped += r.skipped || 0;
          if(r.failed && r.failed.length) failed = failed.concat(r.failed);
        })
        .catch(function(ex){
          demandErrs.push({ title: nameOf[g.demandId] || g.demandId, reason: (ex && ex.message) || "创建失败" });
        });
    });
  }, Promise.resolve());
  seq.then(function(){
    btn.disabled = false;
    UI.closeModal($("dlgDemandAiSplit"));
    if(demandAiBoard){ demandAiBoard.destroy(); demandAiBoard = null; }
    demandAiDrafts = null;
    demandAiCtx = null;
    clearDemSelected();
    var msg = "已创建 " + created + " 个工作项";
    if(linked) msg += "，连上 " + linked + " 条依赖";
    if(skipped) msg += "，跳过 " + skipped + " 个已有的同名项";
    msg += aiApplyFailText(failed, "个");
    if(demandErrs.length) msg += "，" + demandErrs.length + " 条需求整体失败（「"
      + demandErrs[0].title + "」：" + demandErrs[0].reason + (demandErrs.length > 1 ? " 等" : "") + "）";
    toast(msg, (failed.length || demandErrs.length) ? "warn" : "fs");
    refreshDemandsInline();
  }).catch(function(){
    /* 逐条捕获后不会走到这，兜底别把按钮锁死 */
    btn.disabled = false;
    syncDemandAiFoot(demandAiBoard ? demandAiBoard.selectedCount() : 0);
  });
}

function renderDemandDetail(d, opts){
  var id = d.id;
  /* 详情同时只保留一层：从列表、返回来源或 AI 再次打开时先收起旧层，
     否则两层 .modal-layer.demand-detail 会叠在一起（Esc 一次只关一层） */
  if(demandDetailLayer) closeDemandDetailIfOpen();
  var writable = canWriteDemand(d), canEditText = writable && !isClosedDemand(d) && !d.held;
  /* 评论与附件上传对「可测试及以上」也开放；编辑需求本身仍按 writable */
  var canInteract = writable || canTestProject(d.reqId);
  var canEditTitle = canEditText && (d.status === "review" || d.status === "done");
  /* 已完成不再拆分新工作项；已有工作项仍可正常推进与重开（会触发自动退回） */
  var canSplit = canEditText && d.status !== "done";
  /* 写用例：需要项目用例写权限；已完成需求不再接收新用例（与服务端同口径） */
  var canWriteCases = !!d.reqId && canManageCase(d.reqId) && d.status !== "done";
  var total = Number(d.taskCount) || 0, done = Number(d.taskDone) || 0;
  var cases = Number(d.caseCount) || 0, passed = Number(d.casePassed) || 0;
  var statusLabel = demandStatusLabel(d);
  /* 项目内需求编号：存量未取号时不出胶囊，不编造编号 */
  var demandNo = demandNoText(d.demandNo);
  var statusDot = demandStatusDot(d.status);
  function headMetaText(){
    var created = "提交于 " + (fmtTs(d.createdAt) || "—");
    var creator = demCreatorName(d);
    return [
      reqNameById(d.reqId) || "未归属项目",
      catNameById(d.categoryId) || null,
      d.expectDate ? "期望交付 " + d.expectDate : null,
      creator ? "由 " + creator + " " + created : created
    ].filter(Boolean).join(" · ");
  }
  var meta = headMetaText();
  /* 计划与归属：与概览事实条同口径，能改的字段直接就地改（目标版本 / 所属项目 / 分类 / 来源 / 业务提出 / 评审人） */
  function relFactRow(label, value, kind, editable, empty, tip){
    var text = value || empty;
    if(!editable) return '<dt>' + esc(label) + '</dt><dd title="' + esc(text) + '">' + esc(text) + '</dd>';
    tip = tip || "点击修改" + label;
    return '<dt>' + esc(label) + '</dt><dd class="ev-assoc">'
      + '<button class="ev-link' + (value ? "" : " is-empty") + '" type="button" data-dem-fact="' + kind + '"'
      + ' title="' + esc(tip) + '">' + esc(text) + '</button>'
      + '<button class="assoc-edit" type="button" data-dem-fact="' + kind + '" aria-label="修改' + esc(label) + '" title="' + esc(tip) + '">'
      + icon("edit", 13) + '</button></dd>';
  }
  function demandRelFactsHTML(){
    /* 与概览的目标版本卡同口径：已排期换版本、已通过去排期，其余状态点开说明 */
    var verState = demandVersionCardState(d, canEditText);
    var sourceCell = canEditText
      ? '<dd class="ev-assoc"><span class="dem-inline-text' + (d.source ? "" : " is-empty") + '" data-dem-text="source"'
        + ' role="button" tabindex="0" title="点击修改来源">' + esc(d.source || "—") + '</span></dd>'
      : '<dd title="' + esc(d.source || "—") + '">' + esc(d.source || "—") + '</dd>';
    return '<dl class="read-evidence" id="demandRelFacts">'
      + relFactRow("目标版本", demandVersionName(d), "version", verState.clickable, "待规划", verState.title)
      + relFactRow("所属项目", reqNameById(d.reqId), "project", demInlineProjectEditable(d), "未归属项目")
      + relFactRow("分类", catNameById(d.categoryId), "module", canEditText, "未分类")
      + '<dt>来源</dt>' + sourceCell
      + relFactRow("业务提出", d.proposedDate, "proposed", canEditText, "—")
      + relFactRow("评审人", demReviewerName(d), "reviewer", canEditText, "未指派")
      + '</dl>';
  }
  function demandWsjfFactHTML(){
    var edit = canEditText;
    function num(v){ return v == null ? "—" : v; }
    if(d.wsjfBusiness != null){
      return '<div class="wsjf-break' + (edit ? ' wsjf-edit' : '') + '"'
        + (edit ? ' data-dem-fact="wsjf" role="button" tabindex="0" title="点击调整 WSJF 评分"' : '') + '>'
        + '<span>WSJF</span><span>业务 ' + num(d.wsjfBusiness) + '</span><span>紧迫 ' + num(d.wsjfUrgency)
        + '</span><span>风险 ' + num(d.wsjfRisk) + '</span><span>工作量 ' + num(d.wsjfEffort)
        + '</span><b>' + (wsjfText(d) || "未计分") + '</b><span class="muted">四项都填才计分</span>'
        + (edit ? '<span class="wsjf-edit-ico" aria-hidden="true">' + icon("edit", 12) + '</span>' : '')
        + '</div>';
    }
    return '<p class="foot-note" style="margin:8px 0 0">'
      + (edit
          ? '<button class="link-btn" type="button" data-dem-fact="wsjf" title="填写四项分值，四项齐全才计分">未评分 · 去评分</button>'
          : '未评分')
      + '</p>';
  }
  var stageLine = d.deliveryStage
    ? '<p class="dem-evidence-line">当前交付阶段 <span class="tag dem-stage-tag st-' + esc(d.deliveryStage)
      + (d.deliveryStageSource === "manual" ? " manual" : "") + '">' + esc(deliveryStageName(d.deliveryStage))
      + '</span><span class="foot-note">' + (d.deliveryStageSource === "manual" ? "人工判定" : d.deliveryStageSource === "release" ? "由真实生产发布记录派生" : "由工作项、用例与发布记录派生")
      + '</span>' + caliberMarkHTML("demands.stage", false, "查看交付阶段如何变化") + '</p>'
    : '';
  function demandFactsHTML(){
    var pri = d.priority || "P2";
    var ver = demandVersionName(d) || "待规划";
    var expectDelta = demandExpectDelta(d);
    var expectOverdue = !isClosedDemand(d) && expectDelta !== null && expectDelta < 0;
    var donePct = total ? Math.round(done / total * 100) : 0;
    var passPct = cases ? Math.round(passed / cases * 100) : 0;
    var pub = (d.deliveryStageSource === "manual" && d.manualDeliveryStage === "delivered")
      ? { label:"人工交付", sub:"人工判定", cls:" is-manual" }
      : d.deliveredAt
        ? { label:"已发布", sub:String(d.deliveredAt).substring(0, 10), cls:" is-done" }
        : { label:"未发布", sub:"以发布记录为准", cls:"" };
    /* 类型进入流转后不再可改，但保留点击入口：点开说明由哪个流转动作决定，避免看起来像坏掉了 */
    var kindTitle = d.status === "review" ? "点击修改需求类型" : "需求类型由流转动作决定";
    var metaItems = [
      ["type", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 8.6V4.4a.8.8 0 0 1 .8-.8h4.2l7.8 7.8-5 5Z"/><circle cx="6.8" cy="6.8" r="1.1" fill="currentColor" stroke="none"/></svg>',
        "需求类型", demandKindName(d.itemKind), canEditText],
      ["module", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="3.2" width="5.8" height="5.8" rx="1.3"/><rect x="11" y="3.2" width="5.8" height="5.8" rx="1.3"/><rect x="3.2" y="11" width="5.8" height="5.8" rx="1.3"/><rect x="11" y="11" width="5.8" height="5.8" rx="1.3"/></svg>',
        "分类", catNameById(d.categoryId) || "未分类", true],
      ["source", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.4 11.2 5 4.6h10l1.6 6.6v4.2a1.6 1.6 0 0 1-1.6 1.6H5a1.6 1.6 0 0 1-1.6-1.6Z"/><path d="M3.6 11.4h3.6l.9 1.7h3.8l.9-1.7h3.6"/></svg>',
        "来源", d.source || "未填写", true],
      ["proposed", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="4.6" width="13.6" height="12.2" rx="1.6"/><path d="M3.2 8.4h13.6M6.8 3v3M13.2 3v3"/></svg>',
        "业务提出", d.proposedDate || "未记录", true],
      ["creator", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="6.6" r="2.8"/><path d="M4.4 16.2a5.6 5.6 0 0 1 11.2 0"/></svg>',
        "提交人", demCreatorName(d) || "—", false],
      ["reviewer", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="6.6" r="2.8"/><path d="M4.4 16.2a5.6 5.6 0 0 1 11.2 0"/><path d="m12.4 15.2 1.3 1.3 2.4-2.5"/></svg>',
        "评审人", demReviewerName(d) || "未指派", canEditText]
    ];
    if(isClosedDemand(d)){
      metaItems.push(["close", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="6.6"/><path d="M5.4 14.6 14.6 5.4"/></svg>',
        "关闭原因", closeReasonName(d.closeReason || (d.status === "rej" ? "rej" : "cancel"))]);
      metaItems.push(["stage", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.2 3.4v13.2"/><path d="M5.2 4.4h9.4l-2 3.2 2 3.2H5.2z"/></svg>',
        "关闭前阶段", closeStageName(d.closeStage || (d.status === "rej" ? "review" : "pass"))]);
      if(d.closeReason === "defer" && d.decisionDueDate){
        metaItems.push(["decision", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="6.4"/><path d="M10 6.4V10l2.5 1.6"/></svg>',
          "复核日期", String(d.decisionDueDate).substring(0, 10)]);
      }
    }
    var factEdit = canEditText ? ' rf-edit' : '';
    /* 期望交付在已完成后不再调整，优先级等文本类属性仍可修正 */
    var expectEdit = canEditText && d.status !== "done" ? ' rf-edit' : '';
    var verState = demandVersionCardState(d, canEditText);
    var rc = layer.__relCounts || {};
    function relChip(kind, ico, label){
      var tip = kind === "docs" ? "查看关联文档" : "查看附件";
      return '<div class="rf rf-meta rf-jump" data-meta="' + kind + '" data-dem-rel-jump="' + kind + '" role="button" tabindex="0" title="' + tip + '">'
        + '<span class="rf-k"><span class="rf-meta-ico" aria-hidden="true">' + ico + '</span>' + label + '</span>'
        + '<b class="rf-v">' + demandRelCountHTML(kind, rc[kind]) + '</b></div>';
    }
    return '<div class="read-facts wi-facts demand-facts" id="demandFacts" aria-label="需求概览">'
      + '<div class="wi-row wi-row-main">'
      +   '<div class="rf wi-card' + factEdit + '"' + (canEditText ? ' data-dem-fact="priority" role="button" tabindex="0" title="点击修改优先级"' : '') + '><span class="rf-k">优先级</span>'
      +     '<b class="rf-v rf-v-lg" title="优先级 ' + esc(pri) + '"><span class="rf-dot" style="background:' + esc(priColor(pri)) + '"></span>' + esc(pri + " · " + priName(pri)) + '</b></div>'
      +   '<div class="rf wi-card' + (verState.clickable ? ' rf-edit' : '') + '"' + (verState.clickable ? ' data-dem-fact="version" role="button" tabindex="0" title="' + esc(verState.title) + '"' : '') + '><span class="rf-k">目标版本</span>'
      +     '<b class="rf-v rf-v-lg" title="' + esc(ver) + '">' + esc(ver) + '</b>'
      +     '<span class="rf-sub">' + esc(verState.sub) + '</span></div>'
      +   '<div class="rf wi-card rf-date' + (expectOverdue ? " overdue" : "") + expectEdit + '"' + (expectEdit ? ' data-dem-fact="expect" role="button" tabindex="0" title="点击修改期望交付"' : '') + '><span class="rf-k">期望交付</span>'
      +     '<b class="rf-v rf-v-lg" title="' + esc(d.expectDate || "待评估") + '">' + esc(d.expectDate || "待评估") + '</b>'
      +     '<span class="rf-sub">' + esc(demandExpectNote(d)) + '</span></div>'
      + '</div>'
      + '<div class="wi-card wi-delivery demand-band">'
      +   '<div class="rf wi-delivery-cell dem-band-cell is-goto" data-demand-goto="delivery" role="button" tabindex="0" title="查看交付证据与关联工作项"><span class="rf-k">关联工作项</span>'
      +     '<span class="rf-sub">' + (total ? (total - done) + " 个未完成" : "尚未拆分") + '</span>'
      +     '<div class="rf-v dem-band-figure"><b class="rf-stat-num">' + done + '</b>'
      +       '<span class="dem-band-unit">/ ' + total + ' 完成</span>'
      +       '<span class="rf-prog dem-band-bar" role="progressbar" aria-label="工作项完成度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + donePct + '"><i style="width:' + donePct + '%"></i></span>'
      +     '</div></div>'
      +   '<div class="rf wi-delivery-cell dem-band-cell is-goto" data-dem-cases role="button" tabindex="0" title="查看该需求的用例覆盖"><span class="rf-k">测试用例</span>'
      +     '<span class="rf-sub">' + (cases ? passPct + "% 通过" : "尚未关联用例") + '</span>'
      +     '<div class="rf-v dem-band-figure"><b class="rf-stat-num">' + passed + '</b>'
      +       '<span class="dem-band-unit">/ ' + cases + ' 通过</span>'
      +       '<span class="rf-prog dem-band-bar" role="progressbar" aria-label="测试用例通过率" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + passPct + '"><i style="width:' + passPct + '%"></i></span>'
      +     '</div></div>'
      +   '<div class="rf wi-delivery-cell dem-band-cell is-goto" data-demand-goto="delivery" role="button" tabindex="0" title="查看生产发布证据"><span class="rf-k">生产发布</span>'
      +     '<span class="rf-sub">' + esc(pub.sub) + '</span>'
      +     '<div class="rf-v dem-band-figure"><span class="dem-band-state' + pub.cls + '"><i></i>' + esc(pub.label) + '</span></div>'
      +   '</div>'
      + '</div>'
      + '<div class="wi-card wi-meta-card demand-meta-card">'
      +   metaItems.map(function(m){
            var editable = !!m[4] && canEditText;
            var editTitle = m[0] === "type" ? kindTitle : "点击修改" + m[2];
            return '<div class="rf rf-meta' + (editable ? ' rf-edit' : '') + '" data-meta="' + m[0] + '"'
              + (editable ? ' data-dem-fact="' + m[0] + '" role="button" tabindex="0" title="' + esc(editTitle) + '"' : '') + '>'
              + '<span class="rf-k"><span class="rf-meta-ico" aria-hidden="true">' + m[1] + '</span>' + esc(m[2]) + '</span>'
              + '<b class="rf-v"' + (m[0] === "source" && editable ? ' data-dem-text="source"' : '') + ' title="' + esc(m[3]) + '">' + esc(m[3]) + '</b></div>';
          }).join("")
      +   relChip("docs", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3.5h6l4 4v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z"/><path d="M11 3.5v4h4"/></svg>', "文档")
      +   relChip("atts", '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 9.5l-5 5a3 3 0 0 1-4.2-4.2l6-6a2 2 0 0 1 2.8 2.8l-6 6"/></svg>', "附件")
      +   '<div class="rf rf-meta lp-src-slot" id="demandSourceLeadSlot" hidden></div>'
      + '</div>'
      + '</div>';
  }
  var layer = document.createElement("div");
  layer.className = "modal-layer demand-detail";
  demandCommentReplyTo = null;
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "demandDetailTitle");
  layer.setAttribute("data-ai-demand", id);
  demandDetailLayer = layer;
  layer.__uiOnClose = function(){
    if(demandDetailLayer === layer) demandDetailLayer = null;
    if(layer.__commentMention){
      layer.__commentMention.close();
      if(demandCommentMention === layer.__commentMention) demandCommentMention = null;
    }
    if(layer.__ovMention){
      layer.__ovMention.close();
      if(demandOverviewMention === layer.__ovMention) demandOverviewMention = null;
    }
    /* 未发送的截图持有 objectURL：关闭详情时一并释放 */
    demRevokeThumbs(layer.__demFiles);
    demRevokeThumbs(layer.__demOvFiles);
    demandCommentReplyTo = null;
    setTimeout(function(){ layer.remove(); }, 0);
  };
  layer.innerHTML =
    '<div class="sheet demand-sheet">'
    + '<div class="drawer-head demand-head">'
    +   '<span class="head-icon t-demand" aria-hidden="true">' + icon("demand", 17) + '</span>'
    +   '<div class="head-txt">'
    +     '<div class="head-title-line">'
    +       '<h2 id="demandDetailTitle"' + (canEditTitle ? ' class="demand-title-edit" data-dem-text="title" tabindex="0" role="button" title="点击修改标题"' : '') + '>' + esc(d.title) + '</h2>'
    +       (d.held ? '<span class="tag dem-frozen-tag">' + icon("lock", 12) + '已冻结</span>' : '')
    +       ((d.closeReason === "defer" || (isClosedDemand(d) && d.status !== "rej" && d.closeReason === "defer")) ? '<span class="tag tag-plum">暂缓待复核' + (d.decisionDueDate ? " · " + esc(String(d.decisionDueDate).substring(5, 10).replace("-", "/")) + " 复核" : "") + '</span>' : '')
    +       '<button class="ds-status" type="button" id="demandStatusPill" aria-haspopup="menu" title="切换需求状态"' + (demandStatusMenuItems(d).length ? '' : ' disabled') + '>'
    +         '<i id="demandStatusDot" style="background:' + statusDot + '"></i><span id="demandStatusName">' + esc(statusLabel) + '</span>'
    +         '<svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8l4 4 4-4"/></svg>'
    +       '</button>'
    +       (demandNo ? '<button class="drawer-no" type="button" data-dem-copy-no data-dem-no-title="' + esc(d.title) + '" title="项目内编号，不同项目可能重复；点击复制">' + esc(demandNo) + '</button>' : '')
    +     '</div>'
    +     '<div class="head-sub">' + esc(meta) + '</div>'
    +   '</div>'
    +   '<div class="head-tools">'
    +     '<button class="btn sm ghost" type="button" data-dem-remind title="到点提醒你看整个需求">' + icon("bell", 14) + ' 提醒</button>'
    +     '<button class="btn sm ghost dem-watch-btn" type="button" data-dem-watch-toggle aria-pressed="false" title="关注后需求状态流转、内容编辑与新评论都会通知你">'
    +       icon("eye", 14) + ' <span data-dem-watch-label>关注</span></button>'
    +     '<button class="btn sm ghost dem-watch-btn dem-watch-caret" type="button" data-dem-watch-btn aria-haspopup="menu" aria-expanded="false" title="查看提醒人名单">'
    +       '<span class="dem-watch-count" data-dem-watch-count hidden></span>' + icon("caretDown", 11) + '</button>'
    +     (demandMenuItems(d).length ? '<button class="btn sm ghost" type="button" data-dem-detail-more-btn aria-haspopup="menu" aria-expanded="false" title="更多操作">' + icon("more", 14) + ' 更多</button>' : '')
    +     '<button class="icon-btn sm" type="button" data-dem-x aria-label="关闭">' + icon("close", 15) + '</button>'
    +   '</div>'
    + '</div>'
    + '<div class="remind-suggest" id="demandRemindSuggest" hidden></div>'
    + '<div class="drawer-tabs demand-tabs" role="tablist">'
    +   '<button class="drawer-tab" type="button" role="tab" data-dem-tab="overview" aria-selected="true">概览</button>'
    +   '<button class="drawer-tab" type="button" role="tab" data-dem-tab="life" aria-selected="false">生命周期</button>'
    +   '<button class="drawer-tab" type="button" role="tab" data-dem-tab="delivery" aria-selected="false">交付 <span class="tab-cnt" id="tabDeliveryCount"></span></button>'
    +   '<button class="drawer-tab" type="button" role="tab" data-dem-tab="rel" aria-selected="false">关联</button>'
    +   '<button class="drawer-tab" type="button" role="tab" data-dem-tab="comments" aria-selected="false">评论 <span class="tab-cnt" id="tabCommentCount"></span></button>'
    +   '<button class="drawer-tab" type="button" role="tab" data-dem-tab="records" aria-selected="false">记录 <span class="tab-cnt" id="tabRecordCount"></span></button>'
    + '</div>'
    + '<div class="drawer-body demand-body" id="demandDetailBody">'
    +   '<div class="drawer-pane" data-dem-pane="overview">'
    +     demandFrozenBannerHTML(d)
    +     demandFactsHTML()
    +     demandConfirmHintHTML(d)
    +     (isClosedDemand(d) ? '<p class="foot-note">历史保留；' + esc((d.closeReason === "rej" || d.status === "rej") ? "可重新打开回到「待评审」。" : "可恢复至「" + restoreTargetName(d) + "」。") + '</p>' : '')
    +     (d.deliveryEvidenceMissing ? '<p class="foot-note">目标版本已发布，但没有有效生产发布记录；请人工补录真实交付证据。</p>' : '')
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>需求描述</h3>'
    +         (canEditText ? '<span class="dem-desc-tools">'
    +           '<input type="file" id="demDescImgFile" class="dem-comment-file" accept="image/*" multiple>'
    +           '<button class="btn sm ghost" type="button" data-dem-desc-img title="插入图片：也可以直接在描述里粘贴或拖入；选中图片后拖动右下角调整大小">'
    +             '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.2" width="14" height="11.6" rx="2"/><circle cx="7.4" cy="8" r="1.4"/><path d="m3.6 13.4 3.8-3.4 3 2.6 2.4-2.2 3.6 3.4"/></svg>'
    +             ' 插入图片</button></span>' : '')
    +       '</div>'
    +       '<div class="read-desc demand-copy' + (canEditText ? ' is-editable' : '') + '" id="demandDescView"'
    +         ' data-remind-scope data-obj-type="demand" data-obj-id="' + esc(d.id) + '" data-obj-title="' + esc(d.title || "需求") + '" data-scope-label="需求描述"'
    +         (canEditText ? ' data-dem-text="desc" tabindex="0" role="button" aria-label="需求描述，点击编辑" title="点击编辑；可直接粘贴或拖入图片；失焦或 ⌘/Ctrl+Enter 保存，Esc 取消"' : '')
    +       '>' + demandDetailHTML(d.description) + '</div>'
    +     '</section>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>验收标准</h3></div>'
    +       '<div class="read-desc demand-copy' + (canEditText ? ' is-editable' : '') + '" id="demandAcceptView"'
    +         ' data-remind-scope data-obj-type="demand" data-obj-id="' + esc(d.id) + '" data-obj-title="' + esc(d.title || "需求") + '" data-scope-label="需求描述"'
    +         (canEditText ? ' data-dem-text="accept" tabindex="0" role="button" aria-label="验收标准，点击编辑" title="点击编辑；失焦或 ⌘/Ctrl+Enter 保存，Esc 取消"' : '')
    +       '>' + demandDetailPlain(d.acceptText) + '</div>'
    +       '<div id="demWsjfFact">' + demandWsjfFactHTML() + '</div>'
    +     '</section>'
    +     '<section class="read-card">'
    +         '<div class="read-card-head dem-progress-head"><h3>交付进度</h3>'
    +         '<span class="read-cnt" id="demandProgressCount">' + done + ' / ' + total + ' 完成</span>'
    +         '<span class="dem-split-actions">'
    +           (canSplit ? '<button class="btn sm soft ai-action" type="button" data-dem-ai-split title="用 AI 读需求描述和验收标准，拆成工作项草稿；勾选确认后才会创建">' + icon("ai", 13) + ' AI 拆工作项</button>' : '')
    +           (canSplit ? '<button class="btn sm soft" type="button" data-dem-addtask-menu aria-haspopup="menu" aria-expanded="false" title="新建工作项，或关联已有工作项">' + icon("plus", 13) + ' 添加工作项' + icon("caretDown", 11) + '</button>' : '')
    +           (canWriteCases ? '<button class="btn sm soft" type="button" data-dem-writecase title="新建一条测试用例，自动关联到本需求">' + icon("checklist", 13) + ' 写用例</button>' : '')
    +         '</span>'
    +         '<button class="link-btn" type="button" data-demand-goto="delivery">查看交付证据</button></div>'
    +       '<ul class="read-activity demand-overview-tasks" id="demandOverviewTasks"><li class="read-empty">加载关联工作项…</li></ul>'
    +     '</section>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>工时</h3><span class="read-cnt" id="demandHoursMeta"></span>'
    +         '<button class="link-btn" type="button" data-demand-goto="delivery">按工作项查看</button></div>'
    +       '<div class="dem-hours" id="demandHoursBody"><p class="read-empty">加载中…</p></div>'
    +     '</section>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>最近记录</h3><button class="link-btn" type="button" data-demand-goto="records">查看全部</button></div>'
    +       '<ul class="read-activity dem-logs" id="demandRecentLogs"><li class="read-empty">加载中…</li></ul>'
    +     '</section>'
    +     '<section class="read-card dem-discuss-card">'
    +       '<div class="read-card-head"><h3>评论</h3><span class="read-cnt" id="demOverviewCommentCount"></span>'
    +         '<button class="link-btn" type="button" data-demand-goto="comments">查看全部评论</button></div>'
    +       '<div class="reqdoc-comment-list dem-discuss-list" id="demOverviewComments"><div class="read-empty">加载中…</div></div>'
    +       (canInteract
        ? '<div class="dem-discuss-form" id="demOverviewCommentForm">'
          + '<textarea id="demOvCommentInput" rows="2" maxlength="1000" placeholder="在概览里直接记一条评论，输入 @ 可提及成员；截图可直接粘贴，Ctrl/⌘ + Enter 发表"></textarea>'
          + '<div class="comment-attach-chips" id="demOvCommentFiles" hidden></div>'
          + '<div class="reqdoc-comment-actions">'
          +   '<span class="dem-comment-actions-l">'
          +     '<input type="file" id="demOvCommentFile" class="dem-comment-file" multiple accept="' + attachmentAccept() + '">'
          +     '<button class="btn sm soft" type="button" data-dem-attach="ov" title="添加附件；截图也可以直接粘贴">'
          +       '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.6 6.4 7.2 11.8a2.2 2.2 0 0 0 3.1 3.1l5.4-5.4a3.8 3.8 0 0 0-5.4-5.4L4.8 9.6a5.4 5.4 0 0 0 7.6 7.6l3.4-3.4"/></svg>'
          +       ' 附件 / 截图</button>'
          +     '<span class="foot-note" id="demOvAttachTip"></span>'
          +   '</span>'
          +   '<button class="btn sm primary" type="button" id="demOvCommentSend">发表</button>'
          + '</div>'
          + '</div>'
        : '<p class="foot-note">当前为只读：只有项目可写或可测试成员可以参与评论。</p>')
    +     '</section>'
    +   '</div>'
    +   '<div class="drawer-pane" data-dem-pane="life" hidden>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>生命周期</h3><span class="read-cnt" id="demLifeSpan"></span></div>'
    +       '<div class="dem-life" id="demandLifeBody"><p class="read-empty">加载中…</p></div>'
    +     '</section>'
    +   '</div>'
    +   '<div class="drawer-pane" data-dem-pane="delivery" hidden>'
    +     (d.status === "done" || d.status === "pass" ? '<section class="read-card">' + demandJudgementSectionHTML(d) + '</section>' : '')
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>交付证据</h3></div>'
    +       (d.deliveryStage ? stageLine : '')
    +       '<div id="demTasks"><div class="attach-empty">加载中…</div></div>'
    +     '</section>'
    +   '</div>'
    +   '<div class="drawer-pane" data-dem-pane="rel" hidden>'
    +     '<section class="read-card" id="demGovernance" hidden></section>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>关联工作项</h3>'
    +         '<button class="link-btn" type="button" data-demand-goto="delivery">查看交付证据</button></div>'
    +       '<ul class="read-activity dem-rel-tasks" id="demandRelTasks"><li class="read-empty">加载关联工作项…</li></ul>'
    +     '</section>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>关联文档</h3>'
    +         (writable ? '<button class="btn sm soft ai-action dem-ai-prd" type="button" data-dem-ai-prd title="用 AI 读需求字段、关联工作项与用例，先生成预览；确认后才落成草稿文档">' + icon("ai", 13) + ' 生成需求文档</button>' : '')
    +       '</div>'
    +       '<div class="attach-list" id="demDocs"><div class="attach-empty">加载中…</div></div>'
    +       (writable ? '<div class="dem-doc-add"><select id="demDocPick" aria-label="选择要关联的文档"></select>'
    +         '<button class="btn sm add" type="button" data-dem-doc-link>' + icon("plus", 13) + ' 关联文档</button></div>' : '')
    +     '</section>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>附件</h3><span class="foot-note">≤' + maxSizeLabel() + '</span></div>'
    +       '<div class="attach-list" id="demAtts"><div class="attach-empty">加载中…</div></div>'
    +       (canInteract ? '<div class="att-kit compact" style="margin-top:8px">'
    +         '<div class="att-drop" tabindex="0" role="button" aria-label="选择或拖入文件" data-dem-attdrop>'
    +         '<span class="att-drop-ico">' + icon("upload", 16) + '</span>'
    +         '<span class="att-drop-text"><b>点击选择</b>，或将文件拖到这里，也可粘贴截图</span>'
    +         '<input type="file" id="demAttFile" class="att-drop-input" multiple accept="' + attachmentAccept() + '" tabindex="-1" aria-hidden="true">'
    +         '</div></div>' : '')
    +     '</section>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>计划与归属</h3></div>'
    +       demandRelFactsHTML()
    +     '</section>'
    +   '</div>'
    +   '<div class="drawer-pane" data-dem-pane="comments" hidden>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>评论</h3>'
    +         '<span class="dem-comment-head-acts">'
    +           '<label class="reqdoc-unresolved-toggle"><input type="checkbox" id="demCommentUnresolved"> 只看未解决</label>'
    +           '<button class="cmtai-summary-btn" type="button" id="demCommentAiBtn" data-ca-act="summary" data-tip="AI 总结评论" aria-label="AI 总结评论" hidden>' + icon("ai", 14) + '</button>'
    +         '</span></div>'
    +       '<div class="cmtai-slot" id="demCommentAiCard" hidden></div>'
    +       '<div class="reqdoc-comment-list" id="demCommentList"><div class="reqdoc-comment-empty">加载中…</div></div>'
    +     '</section>'
    +     (canInteract
      ? '<section class="read-card">'
        + '<div class="reqdoc-comment-form" id="demCommentForm">'
        +   '<div class="reqdoc-comment-quotechip" id="demCommentReplyChip" hidden>'
        +     '<span>回复</span><span class="qc-text" id="demCommentReplyText"></span>'
        +     '<button class="qc-x" type="button" data-dem-comment-reply-clear title="取消回复" aria-label="取消回复">×</button>'
        +   '</div>'
        +   '<textarea id="demCommentInput" rows="3" maxlength="1000" placeholder="写下评论，输入 @ 可提及成员或 @AI助手 设提醒；截图可直接粘贴"></textarea>'
        +   '<div class="comment-attach-chips" id="demCommentFiles" hidden></div>'
        +   '<div class="reqdoc-comment-actions">'
        +     '<span class="dem-comment-actions-l">'
        +       '<input type="file" id="demCommentFile" class="dem-comment-file" multiple accept="' + attachmentAccept() + '">'
        +       '<button class="btn sm soft" type="button" data-dem-attach="tab" title="添加附件；截图也可以直接粘贴">'
        +         '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.6 6.4 7.2 11.8a2.2 2.2 0 0 0 3.1 3.1l5.4-5.4a3.8 3.8 0 0 0-5.4-5.4L4.8 9.6a5.4 5.4 0 0 0 7.6 7.6l3.4-3.4"/></svg>'
        +         ' 附件 / 截图</button>'
        +       '<span class="foot-note" id="demAttachTip"></span>'
        +     '</span>'
        +     '<button class="btn sm primary" type="button" id="demCommentSend">发表评论</button>'
        +   '</div>'
        + '</div>'
        + '</section>'
      : '<p class="foot-note">当前为只读：只有项目可写或可测试成员可以发表评论。</p>')
    +   '</div>'
    +   '<div class="drawer-pane" data-dem-pane="records" hidden>'
    +     '<section class="read-card">'
    +       '<div class="read-card-head"><h3>流转记录</h3></div>'
    +       '<ul class="read-activity dem-logs" id="demLogs"><li class="foot-note">加载中…</li></ul>'
    +     '</section>'
    +   '</div>'
    + '</div>'
    + (demandFootActs(d) ? '<div class="drawer-foot demand-foot">'
            + '<span class="demand-foot-acts">' + demandFootActs(d) + '</span></div>' : '')
    + '</div>';
  document.body.appendChild(layer);
  /* 临期建议：打开快到期/逾期的需求时问一句要不要设提醒；已关闭需求不打扰 */
  if(!isClosedDemand(d)){
    offerReminderSuggestion(layer.querySelector("#demandRemindSuggest"), {
      objectType: "demand", objectId: d.id,
      dueDate: d.plannedEnd || null, expectDate: d.expectDate || null
    });
  }
  /* 评论 AI 总结：只读总结当前需求的评论；建议可填入回复框，待办带评论 id 时可直接转工作项 */
  layer.__demCommentAi = mountCommentAi(layer, {
    btn: "#demCommentAiBtn",
    card: "#demCommentAiCard",
    capId: "demand.comment_summary",
    target: function(){ return id; },
    url: function(demandId){ return "/api/ai/demands/" + encodeURIComponent(demandId) + "/comments/summary"; },
    title: function(){ return d.title || ""; },
    canWrite: function(){ return canInteract; },
    commentName: function(commentId){
      var name = "";
      function walk(rows){
        (rows || []).forEach(function(c){
          if(name) return;
          if(String(c.id) === String(commentId)){ name = c.userName || ""; return; }
          walk(c.replies);
        });
      }
      walk((layer.__demComments || []));
      return name;
    },
    fillReply: function(commentId, text, userName){
      var ta = layer.querySelector("#demCommentInput");
      if(!ta) return;
      setDemandCommentReply(layer, commentId, userName);
      ta.value = text || "";
      try{ ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }catch(e){ /* 不可聚焦时忽略 */ }
    },
    onTask: function(commentId, text){ demandCommentToTask(layer, id, commentId); },
    onRerender: function(){ loadDemandComments(layer, id); }
  });
  /* 来源线索反向入口：线索转入/关联到本需求后，在属性条尾部回链线索池（数据按需异步拉取，缓存在 layer 上） */
  function fillDemandSourceLeads(){
    var info = layer.__sourceLeads;
    var list = (info && info.items) || [];
    var slots = layer.querySelectorAll("#demandSourceLeadSlot");
    if(!slots.length) return;
    slots.forEach(function(slot){
      if(!list.length){ slot.hidden = true; slot.innerHTML = ""; return; }
      var html = list.slice(0, 3).map(function(l){
        var code = l.leadCode || ("XS-" + String(l.leadNo || "").padStart(3, "0"));
        return '<button type="button" class="lp-src-chip" data-demand-lead="' + esc(l.id) + '" title="查看来源线索：' + esc(l.title || "") + '">'
          + '<span class="lp-src-k">来源线索</span><b>' + esc(code) + '</b><span class="lp-src-t">' + esc(l.title || "") + '</span></button>';
      }).join("");
      var totalCnt = (info && info.total) || list.length;
      if(totalCnt > 3) html += '<span class="lp-src-more">共 ' + totalCnt + ' 条</span>';
      slot.innerHTML = html;
      slot.hidden = false;
    });
  }
  function syncReadViews(){
    var titleEl = layer.querySelector("#demandDetailTitle");
    if(titleEl && !titleEl.isContentEditable) titleEl.textContent = d.title || "";
    var descEl = layer.querySelector("#demandDescView");
    if(descEl && !descEl.isContentEditable && !(demandInlineDesc && demandInlineDesc.el === descEl)) descEl.innerHTML = demandDetailHTML(d.description);
    var acceptEl = layer.querySelector("#demandAcceptView");
    if(acceptEl && !acceptEl.isContentEditable) acceptEl.innerHTML = demandDetailPlain(d.acceptText);
    var facts = layer.querySelector("#demandFacts");
    if(facts){
      /* 键盘选择属性后整组重建，焦点要落回同一项，否则会跳回页首 */
      var focused = document.activeElement;
      var focusedKind = focused && facts.contains(focused) ? focused.dataset.demFact : null;
      var tmp = document.createElement("div");
      tmp.innerHTML = demandFactsHTML();
      var next = tmp.firstElementChild;
      if(next){
        facts.replaceWith(next);
        if(focusedKind){
          var again = next.querySelector('[data-dem-fact="' + focusedKind + '"]');
          if(again){ try{ again.focus({ preventScroll:true }); }catch(err){ try{ again.focus(); }catch(e2){ /* noop */ } } }
        }
      }
      fillDemandSourceLeads();
    }
    var sub = layer.querySelector(".demand-head .head-sub");
    if(sub) sub.textContent = headMetaText();
    var relDl = layer.querySelector("#demandRelFacts");
    if(relDl && !(document.activeElement && relDl.contains(document.activeElement) && document.activeElement.isContentEditable)){
      /* 与概览事实条同一套焦点处理：保存后重建行，焦点落回刚改过的字段 */
      var relFocus = document.activeElement;
      var relKind = relFocus && relDl.contains(relFocus) ? relFocus.dataset.demFact : null;
      var relTmp = document.createElement("div");
      relTmp.innerHTML = demandRelFactsHTML();
      var relNext = relTmp.firstElementChild;
      if(relNext){
        relDl.replaceWith(relNext);
        if(relKind){
          var relAgain = relNext.querySelector('[data-dem-fact="' + relKind + '"]');
          if(relAgain){ try{ relAgain.focus({ preventScroll:true }); }catch(err){ try{ relAgain.focus(); }catch(e3){ /* noop */ } } }
        }
      }
    }
    var wsjfBox = layer.querySelector("#demWsjfFact");
    if(wsjfBox) wsjfBox.innerHTML = demandWsjfFactHTML();
  }
  var detailCtx = { layer:layer, d:d, sync:syncReadViews };
  layer.addEventListener("click", function(e){
    var btn = e.target && e.target.closest ? e.target.closest("[data-dem-log-diff]") : null;
    if(!btn) return;
    var wrap = btn.nextElementSibling;
    if(!wrap || !wrap.classList.contains("tl-diff-wrap")) return;
    var open = btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-expanded", open ? "false" : "true");
    wrap.hidden = open;
  });
  layer.addEventListener("focusout", function(e){
    var textEl = e.target && e.target.closest ? e.target.closest("[data-dem-text]") : null;
    if(!textEl || !textEl.isContentEditable) return;
    /* 缩放手柄/移除按钮在编辑框内部，焦点落到它们身上不算离开正文 */
    if(e.relatedTarget && textEl.contains(e.relatedTarget)) return;
    demandFinishTextEdit(textEl, detailCtx, textEl.dataset.demText, true);
  });
  layer.addEventListener("keydown", function(e){
    var textEl = e.target.closest ? e.target.closest("[data-dem-text]") : null;
    if(textEl && textEl.isContentEditable){
      if(e.key === "Escape"){
        e.preventDefault(); e.stopPropagation();
        demandCancelTextEdit(textEl, detailCtx, textEl.dataset.demText);
        return;
      }
      var single = textEl.dataset.demText === "title" || textEl.dataset.demText === "source";
      var sel = window.getSelection();
      if(textEl.dataset.demText === "source" && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey
        && String(textEl.innerText || "").replace(/\n+$/, "").length >= DEMAND_SOURCE_MAX
        && sel && sel.isCollapsed){
        e.preventDefault();
        return;
      }
      if(e.key === "Enter" && (single || e.metaKey || e.ctrlKey)){
        e.preventDefault();
        demandFinishTextEdit(textEl, detailCtx, textEl.dataset.demText, true);
      }
      return;
    }
    if(e.key !== "Enter" && e.key !== " ") return;
    var navEl = e.target.closest ? e.target.closest("[data-demand-goto],[data-dem-cases],[data-dem-rel-jump]") : null;
    if(navEl){
      e.preventDefault();
      navEl.click();
      return;
    }
    var factEl = e.target.closest ? e.target.closest("[data-dem-fact]") : null;
    if(factEl){
      e.preventDefault();
      openDemandFactEditor(factEl.dataset.demFact, factEl, detailCtx);
      return;
    }
    if(textEl){
      e.preventDefault();
      demandStartTextEdit(textEl, detailCtx, textEl.dataset.demText);
    }
  });
  function setDemandTab(name){
    layer.querySelectorAll("[data-dem-tab]").forEach(function(b){
      b.setAttribute("aria-selected", b.dataset.demTab === name ? "true" : "false");
    });
    layer.querySelectorAll("[data-dem-pane]").forEach(function(p){ p.hidden = p.dataset.demPane !== name; });
    var body = layer.querySelector("#demandDetailBody");
    if(body) body.scrollTop = 0;
    if(name === "life") loadDemandLifecycle(layer, id, d);
  }
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-dem-x]")){ if(demandInlineDesc) demandEndInlineDesc(false); UI.closeModal(layer); return; }
    var inlineImg = e.target.closest("#demandDescView img");
    if(inlineImg && !demandInlineDesc && openImageElementPreview(inlineImg)){
      e.preventDefault();
      return;
    }
    var copyNo = e.target.closest("[data-dem-copy-no]");
    if(copyNo){
      /* 编号只在项目内唯一：复制时带上项目，避免跨项目两个 DM-013 分不清 */
      var noText = (reqNameById(d.reqId) ? reqNameById(d.reqId) + " " : "") + copyNo.textContent;
      copyToClipboard(noText, "已复制：" + noText);
      return;
    }
    var tab = e.target.closest("[data-dem-tab]");
    if(tab){ setDemandTab(tab.dataset.demTab); return; }
    var replyClear = e.target.closest("[data-dem-comment-reply-clear]");
    if(replyClear){ setDemandCommentReply(layer, null, ""); return; }
    var pendingPv = e.target.closest("[data-dem-pending-prev]");
    if(pendingPv){
      var pvScope = pendingPv.dataset.demPendingScope === "ov" ? "ov" : "tab";
      var pvFile = demandPendingFiles(layer, pvScope)[Number(pendingPv.dataset.demPendingPrev)];
      if(pvFile) openAttPreview({ file: pvFile });
      return;
    }
    var pendingRm = e.target.closest("[data-dem-pending-rm]");
    if(pendingRm){
      var scopeRm = pendingRm.dataset.demPendingScope === "ov" ? "ov" : "tab";
      var rmList = demandPendingFiles(layer, scopeRm);
      var rmAt = Number(pendingRm.dataset.demPendingRm);
      demRevokeThumb(rmList[rmAt]);
      rmList.splice(rmAt, 1);
      renderDemandPendingFiles(layer, scopeRm);
      return;
    }
    var attachBtn = e.target.closest("[data-dem-attach]");
    if(attachBtn){
      if(!canInteract){ denyDemandReadOnly(); return; }
      var scopePick = attachBtn.dataset.demAttach === "ov" ? "ov" : "tab";
      var pickFile = layer.querySelector(scopePick === "ov" ? "#demOvCommentFile" : "#demCommentFile");
      if(pickFile) pickFile.click();
      return;
    }
    var descImgBtn = e.target.closest("[data-dem-desc-img]");
    if(descImgBtn){
      if(!canEditText){ denyDemandReadOnly(); return; }
      if(isClosedDemand(d)){ toast("已关闭的需求不能直接编辑", "warn"); return; }
      var descFile = layer.querySelector("#demDescImgFile");
      if(descFile) descFile.click();
      return;
    }
    var cReply = e.target.closest("[data-dem-comment-reply]");
    if(cReply){ setDemandCommentReply(layer, cReply.dataset.demCommentReply, cReply.dataset.demCommentUser); return; }
    var cRemind = e.target.closest("[data-dem-comment-remind]");
    if(cRemind){
      var remItem = cRemind.closest(".reqdoc-comment-item");
      var remBody = remItem && remItem.querySelector(".reqdoc-comment-body");
      var remQuote = remBody ? String(remBody.textContent || "").replace(/[\s\u00a0\u3000]+/g, " ").trim().slice(0, 500) : "";
      openReminderModal({ objectType: "demand", objectId: d.id,
        objectTitle: d.title || "需求", dueDate: d.plannedEnd || null, expectDate: d.expectDate || null,
        anchor: { kind: "comment", ref: cRemind.dataset.demCommentRemind, label: "评论", quote: remQuote } });
      return;
    }
    var cResolve = e.target.closest("[data-dem-comment-resolve]");
    if(cResolve){ resolveDemandComment(layer, id, cResolve.dataset.demCommentResolve, cResolve.dataset.demCommentResolved === "1"); return; }
    var cToTask = e.target.closest("[data-dem-comment-totask]");
    if(cToTask){ demandCommentToTask(layer, id, cToTask.dataset.demCommentTotask); return; }
    var cDel = e.target.closest("[data-dem-comment-del]");
    if(cDel){ deleteDemandComment(layer, id, cDel.dataset.demCommentDel); return; }
    if(e.target.closest("#demCommentSend")){ submitDemandComment(layer, id, "tab"); return; }
    if(e.target.closest("#demOvCommentSend")){ submitDemandComment(layer, id, "ov"); return; }
    var hintSnooze = e.target.closest("[data-dem-hint-snooze]");
    if(hintSnooze && !hintSnooze.disabled){
      hintSnooze.disabled = true;
      API.post("/api/demands/" + encodeURIComponent(id) + "/confirm-snooze", { days:7 }).then(function(){
        hintSnooze.textContent = "已稍后 7 天";
        refreshDemandConfirmBadge();
        if(demWork.active && demWork.status === "confirm") loadDemandConfirm(true);
        toastAction("已稍后 7 天，期间不再出现在待确认", "撤销", function(){
          API.del("/api/demands/" + encodeURIComponent(id) + "/confirm-snooze").then(function(){
            hintSnooze.disabled = false;
            hintSnooze.textContent = "稍后 7 天";
            refreshDemandConfirmBadge();
            if(demWork.active && demWork.status === "confirm") loadDemandConfirm(true);
          }).catch(function(ex){ toast("撤销失败：" + (ex.message || "网络异常"), "bad"); });
        });
      }).catch(function(ex){
        hintSnooze.disabled = false;
        toast("稍后提醒失败：" + (ex.message || "网络异常"), "bad");
      });
      return;
    }
    var go = e.target.closest("[data-demand-goto]");
    if(go){ setDemandTab(go.dataset.demandGoto); return; }
    var srcLead = e.target.closest("[data-demand-lead]");
    if(srcLead){
      var srcLeadId = srcLead.getAttribute("data-demand-lead");
      /* 记下来源：在线索池左下角留「返回 需求 DM-xxx」，点返回可重开本需求详情 */
      setReturnOrigin({
        view: "demands",
        label: "需求 " + (demandNoText(d.demandNo) || d.title),
        restore: function(){ showDemandDetail(id, opts); }
      });
      showView("leadpool").then(function(m){
        if(m && m.openLeadById) m.openLeadById(srcLeadId);
        else return import("./leadpool.js").then(function(mm){ mm.openLeadById(srcLeadId); });
      }).catch(function(){ toast("无法打开线索详情，请稍后重试", "bad"); });
      return;
    }
    var relJump = e.target.closest("[data-dem-rel-jump]");
    if(relJump){
      setDemandTab("rel");
      var relBox = layer.querySelector(relJump.dataset.demRelJump === "docs" ? "#demDocs" : "#demAtts");
      setTimeout(function(){
        var card = relBox && relBox.closest ? relBox.closest(".read-card") : null;
        if(card){ try{ card.scrollIntoView({ block: "start" }); }catch(err){} }
      }, 60);
      return;
    }
    var casesGo = e.target.closest("[data-dem-cases]");
    if(casesGo){
      setDemandReturnOrigin(d, id);
      UI.closeModal(layer);
      import("./testcases.js").then(function(m){ m.openDemandCoverage(d.reqId, d.id); });
      return;
    }
    var statusPill = e.target.closest("#demandStatusPill");
    if(statusPill){ openDemandStatusMenu(statusPill, d); return; }
    var textEl = e.target.closest("[data-dem-text]");
    if(textEl && !textEl.isContentEditable){
      /* 拖选描述文字时不要顺带进入编辑态 */
      if(selectionInside(textEl)) return;
      demandStartTextEdit(textEl, detailCtx, textEl.dataset.demText);
      return;
    }
    var factEl = e.target.closest("[data-dem-fact]");
    if(factEl){ openDemandFactEditor(factEl.dataset.demFact, factEl, detailCtx); return; }
    var watchBtn = e.target.closest("[data-dem-watch-btn]");
    if(watchBtn){ openDemandWatchPop(watchBtn, layer, id, d); return; }
    var watchToggle = e.target.closest("[data-dem-watch-toggle]");
    if(watchToggle){ toggleDemandWatchFromHeader(watchToggle, layer, id, d); return; }
    var remindBtn = e.target.closest("[data-dem-remind]");
    if(remindBtn){
      openReminderModal({ objectType: "demand", objectId: d.id, objectTitle: d.title,
        dueDate: d.plannedEnd || null, expectDate: d.expectDate || null });
      return;
    }
    var moreBtn = e.target.closest("[data-dem-detail-more-btn]");
    if(moreBtn){ openDemandDetailMore(moreBtn, d); return; }
    /* 状态动作的子层叠在详情之上：取消回到详情，成功后由动作关闭详情 */
    var cl = e.target.closest("[data-dem-claim]"); if(cl){ claimDemandReview(cl.dataset.demClaim, cl); return; }
    var p = e.target.closest("[data-dem-pass]"); if(p){ passDemand(p.dataset.demPass); return; }
    var r = e.target.closest("[data-dem-rej]"); if(r){ rejectDemand(r.dataset.demRej); return; }
    var pl = e.target.closest("[data-dem-plan]"); if(pl){ openPlanDialog(pl.dataset.demPlan); return; }
    var ro = e.target.closest("[data-dem-reopen]"); if(ro){ reopenDemand(ro.dataset.demReopen); return; }
    var restore = e.target.closest("[data-dem-restore]"); if(restore){ restoreDemand(restore.dataset.demRestore); return; }
    var unhold = e.target.closest("[data-dem-unhold]"); if(unhold){ unholdDemand(unhold.dataset.demUnhold); return; }
    var hold = e.target.closest("[data-dem-hold]"); if(hold){ holdDemand(hold.dataset.demHold); return; }
    var defer = e.target.closest("[data-dem-defer]"); if(defer){ deferDemand(defer.dataset.demDefer); return; }
    var forceClose = e.target.closest("[data-dem-force-close]"); if(forceClose){ cancelDemand(forceClose.dataset.demForceClose); return; }
    var menuBtn = e.target.closest("[data-dem-menu-btn]"); if(menuBtn){ openDemandRowMenu(menuBtn, d); return; }
    var ed = e.target.closest("[data-dem-edit]");
    if(ed){ closeDemandDetailIfOpen(); setTimeout(function(){ openDemandDialog(d); }, 40); return; }
    var judge = e.target.closest("[data-dem-judge]"); if(judge){ openJudgementDialog(id, d); return; }
    var judgeRevoke = e.target.closest("[data-dem-judge-revoke]"); if(judgeRevoke){ revokeJudgement(id, d); return; }
    var aiSplit = e.target.closest("[data-dem-ai-split]");
    if(aiSplit){ runDemandAiSplit(d, layer); return; }
    var addMenuBtn = e.target.closest("[data-dem-addtask-menu]");
    if(addMenuBtn){ openDemandAddTaskMenu(addMenuBtn, d, layer, id); return; }
    var wc = e.target.closest("[data-dem-writecase]");
    if(wc){
      if(!canWriteCases){ toast("当前项目不可写用例", "warn"); return; }
      /* 用例抽屉叠在本详情之上；关掉回到需求，保住已填内容 */
      import("./testcases.js").then(function(m){
        m.openCaseCreateForDemand(d.reqId, d);
      }).catch(function(){ toast("打不开用例编辑，请到用例页新建", "warn"); });
      return;
    }
    var up = e.target.closest("[data-dem-attdrop]");
    if(up){ if(!canInteract){ denyDemandReadOnly(); return; } var fi = layer.querySelector("#demAttFile"); if(fi) fi.click(); return; }
    var prdBtn = e.target.closest("[data-dem-ai-prd]");
    if(prdBtn){ openPrdPreview(d); return; }
    var dl = e.target.closest("[data-dem-doc-link]");
    if(dl){
      if(!writable){ denyDemandReadOnly(); return; }
      var pick = layer.querySelector("#demDocPick");
      var docId = pick && pick.value;
      if(!docId){ toast("先选择要关联的文档", "warn"); return; }
      dl.disabled = true;
      API.post("/api/demands/" + encodeURIComponent(id) + "/docs", { docId: docId }).then(function(){
        toast("已关联文档", "fs");
        loadDemandDocs(layer, id, d.reqId, writable);
      }).catch(function(ex){ dl.disabled = false; toast(ex.message || "关联失败", "bad"); });
      return;
    }
    var du = e.target.closest("[data-dem-doc-unlink]");
    if(du){
      if(!writable){ denyDemandReadOnly(); return; }
      du.disabled = true;
      API.del("/api/demands/" + encodeURIComponent(id) + "/docs/" + encodeURIComponent(du.dataset.demDocUnlink)).then(function(){
        toast("已取消关联", "fs");
        loadDemandDocs(layer, id, d.reqId, writable);
      }).catch(function(ex){ du.disabled = false; toast(ex.message || "取消失败", "bad"); });
      return;
    }
    var dop = e.target.closest("[data-dem-doc-open]");
    if(dop){
      var docIdOpen = dop.dataset.demDocOpen;
      setDemandReturnOrigin(d, id);
      UI.closeModal(layer);
      import("./requirements.js").then(function(m){ m.openReqDocAndJump(docIdOpen); });
      return;
    }
    var ot = e.target.closest("[data-open-task]");
    if(ot){
      openTaskById(ot.dataset.openTask, { onClose: function(){ refreshDemandWork(layer, id, d.versionId); } });
      return;
    }
    var pv = e.target.closest("[data-att-prev]");
    if(pv){
      e.preventDefault();
      var boxP = layer.querySelector("#demAtts");
      var attP = ((boxP && boxP.__attList) || []).find(function(a){ return a.id === pv.dataset.attPrev; })
        || findDemandCommentAtt(layer, pv.dataset.attPrev);
      if(attP) openAttPreview({ attachment: attP });
      return;
    }
    var sh = e.target.closest("[data-att-sheet]");
    if(sh){
      e.preventDefault();
      var boxS = layer.querySelector("#demAtts");
      var attS = ((boxS && boxS.__attList) || []).find(function(a){ return a.id === sh.dataset.attSheet; })
        || findDemandCommentAtt(layer, sh.dataset.attSheet);
      if(!attS) return;
      /* xls 由 SheetJS 只读解析（保存回写只支持 xlsx） */
      import("../core/sheet-viewer.js").then(function(m){
        m.openSheet({
          attachment: attS,
          canEdit: writable && /\.xlsx$/i.test(attS.filename || ""),
          onSaved: function(){ loadDemandAttachments(layer, id, writable); }
        });
      }).catch(function(ex){ toast(ex && ex.message ? ex.message : "打开表格失败", "bad"); });
      return;
    }
    var ad = e.target.closest("[data-att-del]");
    if(ad){
      if(!writable){ denyDemandReadOnly(); return; }
      UI.showConfirm({
        title: "删除附件",
        msg: "附件删除后不可恢复，确定删除？",
        okText: "删除附件"
      }).then(function(yes){
        if(!yes) return;
        ad.disabled = true;
        API.del("/api/attachments/" + encodeURIComponent(ad.dataset.attDel)).then(function(){
          toast("附件已删除", "fs");
          loadDemandAttachments(layer, id, writable);
        }).catch(function(ex){ ad.disabled = false; toast(ex.message || "删除失败", "bad"); });
      });
      return;
    }
  });
  layer.addEventListener("change", function(e){
    if(e.target && e.target.id === "demCommentUnresolved") loadDemandComments(layer, id);
  });
  if(canInteract){
    var mentionOpts = {
      canOpen: function(){ return layer.isConnected; },
      excludeUserId: function(){ return rt.currentUser && rt.currentUser.id; },
      loadMembers: function(){
        return API.getAllPages("/api/demands/" + encodeURIComponent(id) + "/mention-candidates");
      }
    };
    var commentInput = layer.querySelector("#demCommentInput");
    if(commentInput){
      demandCommentMention = createMentionPicker(commentInput, mentionOpts);
      layer.__commentMention = demandCommentMention;
      commentInput.addEventListener("keydown", function(e){
        if(e.key === "Enter" && (e.ctrlKey || e.metaKey)){ e.preventDefault(); submitDemandComment(layer, id, "tab"); }
      });
      bindFileDrop(commentInput, function(files){ addDemandPendingFiles(layer, "tab", files); },
        { paste: true, pasteTarget: commentInput });
    }
    var ovInput = layer.querySelector("#demOvCommentInput");
    if(ovInput){
      demandOverviewMention = createMentionPicker(ovInput, mentionOpts);
      layer.__ovMention = demandOverviewMention;
      ovInput.addEventListener("keydown", function(e){
        if(e.key === "Enter" && (e.ctrlKey || e.metaKey)){ e.preventDefault(); submitDemandComment(layer, id, "ov"); }
      });
      bindFileDrop(ovInput, function(files){ addDemandPendingFiles(layer, "ov", files); },
        { paste: true, pasteTarget: ovInput });
    }
    var cmtFile = layer.querySelector("#demCommentFile");
    if(cmtFile) cmtFile.addEventListener("change", function(){
      var files = cmtFile.files ? Array.prototype.slice.call(cmtFile.files) : [];
      cmtFile.value = "";
      if(files.length) addDemandPendingFiles(layer, "tab", files);
    });
    var ovFile = layer.querySelector("#demOvCommentFile");
    if(ovFile) ovFile.addEventListener("change", function(){
      var files = ovFile.files ? Array.prototype.slice.call(ovFile.files) : [];
      ovFile.value = "";
      if(files.length) addDemandPendingFiles(layer, "ov", files);
    });

  }
  function uploadDemandFiles(files){
    if(!canInteract){ denyDemandReadOnly(); return; }
    var box = layer.querySelector("#demAtts");
    var current = box && box.__attList ? box.__attList.length : 0;
    var res = validateFiles(files, current);
    reportRejected(res.rejected);
    if(!res.ok.length) return;
    var path = "/api/demands/" + encodeURIComponent(id) + "/attachments";
    var done = 0, failed = 0;
    var chain = Promise.resolve();
    res.ok.forEach(function(f){
      chain = chain.then(function(){
        return uploadAttachment(path, f).then(function(){ done++; }, function(){ failed++; });
      });
    });
    chain.then(function(){
      if(!layer.isConnected) return;
      if(failed) toast("上传完成：" + done + " 成功，" + failed + " 失败", "warn");
      else toast(done > 1 ? "已上传 " + done + " 个附件" : "附件已上传", "fs");
      loadDemandAttachments(layer, id, writable);
    });
  }
  var fi = layer.querySelector("#demAttFile");
  var drop = layer.querySelector("[data-dem-attdrop]");
  if(fi) fi.addEventListener("change", function(){
    var files = fi.files ? Array.prototype.slice.call(fi.files) : [];
    fi.value = "";
    if(files.length) uploadDemandFiles(files);
  });
  if(drop){
    drop.addEventListener("keydown", function(e){
      if(e.key === "Enter" || e.key === " "){
        e.preventDefault();
        if(!canInteract){ denyDemandReadOnly(); return; }
        if(fi) fi.click();
      }
    });
    bindFileDrop(drop, uploadDemandFiles);
  }
  UI.openModal(layer, "[data-dem-x]");
  if(opts && opts.tab && layer.querySelector('[data-dem-tab="' + opts.tab + '"]')) setDemandTab(opts.tab);
  /* 版本页「添加工作项 → 从需求拆解」直达：先开详情，再自动发起同一套 AI 拆解 */
  if(opts && opts.autoSplit){
    if(!canSplit) toast("已关闭或已完成的需求不能新拆工作项", "warn");
    else setTimeout(function(){ if(layer.isConnected) runDemandAiSplit(d, layer); }, 120);
  }
  refreshDemandWork(layer, id, d.versionId);
  mountDemandGovernance(layer, d, {
    writable: writable,
    onApplied: function(){
      refreshDemandWork(layer, id, d.versionId);
      loadDemandDocs(layer, id, d.reqId, writable);
    }
  });
  loadDemandDocs(layer, id, d.reqId, writable);
  loadDemandAttachments(layer, id, writable);
  /* 来源线索：线索池转入/关联过本需求的线索，用于属性条上的反向跳转入口 */
  API.get("/api/leads", { demandId: id, limit: 5 }).then(function(page){
    layer.__sourceLeads = { items: (page && page.items) || [], total: (page && page.total) || 0 };
    fillDemandSourceLeads();
  }).catch(function(){ /* 线索池不可用时静默隐藏入口 */ });
  loadDemandJudgements(layer, id);
  loadDemandComments(layer, id);
  loadDemandOverviewComments(layer, id);
  loadDemandWatch(layer, id);
  API.getAllPages("/api/demands/" + encodeURIComponent(id) + "/logs").then(function(logs){
    var grouped = demandGroupLogs(logs);
    var ul = layer.querySelector("#demLogs");
    var recent = layer.querySelector("#demandRecentLogs");
    var count = layer.querySelector("#tabRecordCount");
    if(count) count.textContent = grouped.length ? String(grouped.length) : "";
    if(ul) ul.innerHTML = grouped.length ? grouped.map(function(l){ return demandLogItemHTML(l); }).join("") : '<li class="foot-note">暂无流转记录</li>';
    if(recent) recent.innerHTML = grouped.length ? grouped.slice(0, 2).map(function(l){ return demandLogItemHTML(l, true); }).join("") : '<li class="read-empty">暂无记录</li>';
  }).catch(function(){
    var ul = layer.querySelector("#demLogs");
    if(ul) ul.innerHTML = '<li class="foot-note">时间线加载失败</li>';
    var recent = layer.querySelector("#demandRecentLogs");
    if(recent) recent.innerHTML = '<li class="read-empty">最近记录加载失败</li>';
  });
}

function demandLogChange(log){
  if(!log.changeData) return "";
  try{
    var data = typeof log.changeData === "string" ? JSON.parse(log.changeData) : log.changeData;
    var before = data.before || {}, after = data.after || {}, parts = [];
    /* 快照里同一空值可能是 null / undefined / 空串，直接比较会渲染出「未设置 → 未设置」这种假变更 */
    var norm = function(v){ return (v === null || v === undefined || v === "") ? "" : String(v); };
    [["reqId", "所属项目"], ["categoryId", "分类"], ["versionName", "目标版本"], ["plannedStart", "计划开始"],
      ["plannedEnd", "计划结束"], ["expectDate", "期望交付"], ["proposedDate", "业务提出"], ["priority", "优先级"], ["status", "状态"]].forEach(function(field){
      var key = field[0], a = norm(before[key]), b = norm(after[key]);
      if(a === b) return;
      if(key === "status"){ a = a ? statusName(a) : "未设置"; b = b ? statusName(b) : "未设置"; }
      else if(key === "reqId"){ a = a ? reqNameById(a) : "未设置"; b = b ? reqNameById(b) : "未设置"; }
      else if(key === "categoryId"){ a = a ? (catNameById(a) || a) : "未设置"; b = b ? (catNameById(b) || b) : "未设置"; }
      parts.push(field[1] + "：" + (a || "未设置") + " → " + (b || "未设置"));
    });
    /* 正文留痕：概览只给标题新旧值和长文本字数变化，具体差异走“查看变更” */
    [["title", "标题"], ["description", "描述"], ["acceptText", "验收标准"]].forEach(function(field){
      var key = field[0], a = demLogTextOf(key, before[key]), b = demLogTextOf(key, after[key]);
      if(a === b) return;
      if(key === "title") parts.push(field[1] + "：" + (demLogClip(a, 16) || "未填写") + " → " + (demLogClip(b, 16) || "未填写"));
      else parts.push(field[1] + "：已修改（" + a.length + " 字 → " + b.length + " 字）");
    });
    return parts.join("；");
  }catch(e){ return ""; }
}

/* 正文差异：描述是富文本，先转纯文本再比对，避免标签包裹差异被当成内容变化 */
function demLogTextOf(key, value){
  var text = value == null ? "" : String(value);
  if(key === "description") return demandDescText(text);
  return text.replace(/\s+/g, " ").trim();
}
function demLogClip(text, max){
  var value = text == null ? "" : String(text);
  return value.length > max ? value.slice(0, max) + "…" : value;
}
function demandLogTextDiff(log){
  var data = demLogChangeData(log);
  if(!data) return "";
  var before = data.before || {}, after = data.after || {}, rows = [];
  [["title", "标题"], ["description", "描述"], ["acceptText", "验收标准"]].forEach(function(field){
    var key = field[0], a = demLogTextOf(key, before[key]), b = demLogTextOf(key, after[key]);
    if(a === b) return;
    var clip = function(v){ return v.length > 4000 ? (v.slice(0, 4000) + "…（共 " + v.length + " 字）") : v; };
    rows.push('<div class="tl-diff-row"><span class="tl-diff-k">' + field[1] + '</span>'
      + '<div class="tl-diff-v"><span class="tl-diff-old">' + esc(clip(a) || "未填写") + '</span>'
      + '<span class="tl-diff-arrow" aria-hidden="true">→</span>'
      + '<span class="tl-diff-new">' + esc(clip(b) || "未填写") + '</span></div></div>');
  });
  return rows.length ? '<div class="tl-diff">' + rows.join("") + '</div>' : "";
}

/* ---------- 事件 ---------- */

if(demandReq) demandReq.addEventListener("change", function(){
  var scope = demandBoardScopeFromNative(demandReq.value || "");
  var nextReq = scope.reqId;
  if(nextReq !== rt.demandReqId) demSmart.cats = [];
  rt.demandReqId = nextReq;
  /* 看板选中的项目同步进列表/甘特的项目筛选；项目集值在选择器中保留，接口按展开项目查询 */
  demSmart.reqs = scope.reqs.length ? scope.reqs.slice() : (nextReq ? [nextReq] : []);
  demSmart.boardReq = scope.reqs.length ? demandReq.value : "";
  if(demandReq.__scopeSelector) demandReq.__scopeSelector.sync();
  saveDemState();
  loadDemands();
});
if($("btnDemandNew")) $("btnDemandNew").addEventListener("click", function(){
  if(!rt.reqList.length){ toast("先在「项目」里创建项目", "warn"); return; }
  openDemandDialog(null);
});
if($("btnDemandConfirm")) $("btnDemandConfirm").addEventListener("click", function(){
  if(demWork.active && demWork.status === "confirm") return;
  openDemandConfirm();
});
if($("btnDemandRecycle")) $("btnDemandRecycle").addEventListener("click", function(){
  if(demRecycle.active) return;
  openDemRecycle();
});
/* 需求池页头专属动作（与项目页共用 #pageActions，按各自 data-* 分发） */
if($("pageActions")) $("pageActions").addEventListener("click", function(e){
  if(e.target.closest("[data-dem-head-export]")){ demExportStart(); return; }
  if(e.target.closest("[data-dem-head-new]")){
    if(!rt.reqList.length){ toast("先在「项目」里创建项目", "warn"); return; }
    openDemandDialog(null);
  }
});
if($("dlgDemandX")) $("dlgDemandX").addEventListener("click", function(){ tryCloseDemandDialog(); });
if($("dlgDemand")) UI.setModalCloseGuard($("dlgDemand"), function(){ tryCloseDemandDialog(); });
/* 跨断点重排：窄屏回落卡片形态并收起形态/密度切换器，回到宽屏再恢复上次的选择 */
window.addEventListener("ds:layout", function(){
  if(!demWork.active) return;
  if(demWork.items.length) renderDemandWorkpage();
  else loadDemands();
});
window.addEventListener("ds:before-route", function(e){
  var dlg = $("dlgDemand");
  if(!dlg || !dlg.classList.contains("open")) return;
  e.preventDefault();
  var to = e.detail && e.detail.to;
  tryCloseDemandDialog(function(){
    if(to) window.dispatchEvent(new CustomEvent("ds:route-go", { detail: { view: to } }));
  });
});
if(btnSaveDemand) btnSaveDemand.addEventListener("click", saveDemand);
if($("demandCheckResume")) $("demandCheckResume").addEventListener("click", function(){
  setDemandCheckOff(false);
  toast("已恢复提交前体检", "fs");
});
bindDemandCheckDialog();
if(dReq) dReq.addEventListener("change", function(){
  if(editingDemandId){
    /* 编辑态换项目：原分类属于旧项目，直接回到「未分类」，由用户按新项目重选 */
    syncDemandCatOptions(dReq.value, "", false);
    /* 评审人同样按新项目重选，旧项目的人可能对新项目没有写权限 */
    syncDemandReviewerSelect("");
    return;
  }
  /* 换项目后原分类不再可选，回落到新项目第一个分类或「未分类」 */
  syncDemandCatOptions(dReq.value, dCategory.value, true);
  /* 提醒人候选取自项目花名册：换项目后旧选择可能已不可见，直接清空重选 */
  resetDemandWatchPick();
  syncDemandWatchPicker();
  syncDemandReviewerSelect("");
});
if($("dlgDemand")) $("dlgDemand").addEventListener("click", function(e){
  var rm = e.target.closest("[data-dem-form-watch-remove]");
  if(rm){
    var uid = rm.dataset.demFormWatchRemove;
    demandWatchPick = demandWatchPick.filter(function(w){ return w.userId !== uid; });
    renderDemandWatchChips();
    syncDemandWatchPicker();
    return;
  }
  var add = e.target.closest("[data-dem-form-watch-add]");
  if(add){
    if(add.disabled) return;
    openDemandWatchPicker(add);
  }
});
if(dReviewer) dReviewer.addEventListener("click", function(){ openDemandFormReviewerPicker(dReviewer); });
if(dTitle) dTitle.addEventListener("input", function(){
  fDemandTitle.classList.remove("invalid");
  demandUpdateTitleCount();
});
if(dAccept) dAccept.addEventListener("input", demandUpdateAcceptCount);
if($("btnCancelDemand")) $("btnCancelDemand").addEventListener("click", function(){ tryCloseDemandDialog(); });
/* 表单附件：只收集待传文件，提交成功后再挂到需求上 */
if($("fDemandAttsMount")){
  demandAttKit = createAttachKit({
    mount: $("fDemandAttsMount"),
    compact: true,
    label: "点击选择附件"
  });
}
if($("segDemandPri")) $("segDemandPri").addEventListener("click", function(e){
  var b = e.target.closest("[data-dpri]");
  if(!b) return;
  formPri = b.dataset.dpri;
  syncPriSeg();
});
[dWsjfB, dWsjfU, dWsjfR, dWsjfE].forEach(function(el){
  if(el) el.addEventListener("input", syncWsjfLive);
});
if($("dlgDemandPlanX")) $("dlgDemandPlanX").addEventListener("click", function(){ UI.closeModal($("dlgDemandPlan")); });
if(btnDoPlan) btnDoPlan.addEventListener("click", doPlan);
if(dpVersionBtn) dpVersionBtn.addEventListener("click", openPlanVersionPicker);
if(dpPlannedEnd){
  dpPlannedEnd.addEventListener("input", syncPlanConflictHint);
  dpPlannedEnd.addEventListener("change", syncPlanConflictHint);
}
if(dpTaskToggle) dpTaskToggle.addEventListener("change", syncPlanTaskUI);
if(dpTaskExpandBtn) dpTaskExpandBtn.addEventListener("click", function(){
  if(!dpTaskPicker) return;
  var open = dpTaskPicker.hidden;
  dpTaskPicker.hidden = !open;
  dpTaskExpandBtn.setAttribute("aria-expanded", open ? "true" : "false");
  dpTaskExpandBtn.textContent = open ? "收起" : "展开选择";
  if(open && dpTaskSearch) dpTaskSearch.focus();
});
if(dpTaskSearch) dpTaskSearch.addEventListener("input", function(){
  planTaskState.query = dpTaskSearch.value;
  filterPlanTaskRows();
  syncPlanTaskUI();
});
if(dpTaskList) dpTaskList.addEventListener("change", function(e){
  var cb = e.target.closest("[data-dp-task-check]");
  if(!cb) return;
  planTaskState.selected[cb.getAttribute("data-dp-task-check")] = cb.checked;
  syncPlanTaskUI();
});
if($("demandModeSeg")) $("demandModeSeg").addEventListener("click", function(e){
  var b = e.target.closest("[data-dem-mode]");
  if(!b) return;
  switchDemandMode(b.dataset.demMode);
});
/* 甘特「?」：解释七个阶段的口径、缺口与时间范围；工具条与图例两个入口共用 */
var demandGanttHelpPop = null;
function openDemandGanttHelp(anchor){
  if(!anchor) return;
  if(UI.popOpen(demandGanttHelpPop)){ UI.closeAllPops(); return; }
  var el = document.createElement("div");
  el.className = "menu popover type-help-pop demg-help-pop";
  el.innerHTML = demandGanttInfoHTML();
  demandGanttHelpPop = el;
  UI.openPop(el, anchor, { align:"right", width:Math.max(300, Math.min(460, window.innerWidth - 16)), onClose:function(){ el.remove(); demandGanttHelpPop = null; } });
}
if(demandGanttHelp){
  demandGanttHelp.innerHTML = icon("helpCircle", 13);
  demandGanttHelp.addEventListener("click", function(){ openDemandGanttHelp(demandGanttHelp); });
}
if($("btnDemandColumns")) $("btnDemandColumns").addEventListener("click", function(){
  listPrefs.openColumnSettings("demand-pool", function(){ render(); });
});
if(demandGanttBar){
  demandGanttBar.addEventListener("change", function(e){
    var sc = e.target.closest("[data-demg-scale]");
    if(sc){
      if(["day", "week", "month"].indexOf(sc.value) === -1) return;
      demGantt.scale = sc.value;
      render();
      saveDemState();
      return;
    }
    var zm = e.target.closest("[data-demg-zoom]");
    if(zm){
      var zoom = Number(zm.value);
      if([20, 28, 40].indexOf(zoom) === -1) return;
      demGantt.zoomDayW = zoom;
      demGantt.scrolled = false;
      render();
      saveDemState();
      return;
    }
    var rg = e.target.closest("[data-demg-range]");
    if(rg){
      if(["auto", "month"].indexOf(rg.value) === -1) return;
      demGantt.rangeMode = rg.value;
      if(rg.value === "month"){
        if(!demGantt.anchorMonth) demGantt.anchorMonth = demgMonthStart(rt.TODAY);
        demGantt.scrollLeft = 0;
      }else{
        demGantt.scrolled = false;
      }
      render();
      saveDemState();
    }
  });
  demandGanttBar.addEventListener("click", function(e){
    if(e.target.closest("[data-demg-prev]")){ demgShiftMonth(-1); saveDemState(); return; }
    if(e.target.closest("[data-demg-next]")){ demgShiftMonth(1); saveDemState(); return; }
    if(e.target.closest("[data-demg-today]")){
      demGantt.anchorMonth = demgMonthStart(rt.TODAY);
      if(demGantt.rangeMode === "month") render();
      else demgScrollToToday();
    }
  });
}
if(demandBody) demandBody.addEventListener("click", function(e){
  var back = e.target.closest("[data-dem-work-back]");
  if(back){ returnDemandBoard(); return; }
  /* 回收站视图内的动作优先于需求池卡片/菜单 */
  if(e.target.closest("[data-dem-rec-back]")){ closeDemRecycle(); return; }
  if(e.target.closest("[data-dem-rec-clear]")){
    demRecycle.q = ""; demRecycle.reqId = ""; demRecycle.deletedBy = ""; demRecycle.days = 30;
    loadDemRecycle();
    return;
  }
  var recRestore = e.target.closest("[data-dem-rec-restore]");
  if(recRestore){ restoreRecycleDemand(recRestore.dataset.demRecRestore); return; }
  var recPurge = e.target.closest("[data-dem-rec-purge]");
  if(recPurge){ purgeRecycleDemand(recPurge.dataset.demRecPurge); return; }
  if(e.target.closest("[data-dem-rec-more]")){ loadMoreDemRecycle(); return; }
  var decFilter = e.target.closest("[data-dec-filter]");
  if(decFilter){
    if(demConfirm.filter === decFilter.dataset.decFilter) return;
    demConfirm.filter = decFilter.dataset.decFilter;
    demConfirm.selected = {};
    loadDemandConfirm();
    return;
  }
  var decOpen = e.target.closest("[data-dec-open]");
  if(decOpen){ showDemandDetail(decOpen.dataset.decOpen); return; }
  var decSnooze = e.target.closest("[data-dec-snooze]");
  if(decSnooze){ demConfirmSnooze([decSnooze.dataset.decSnooze]); return; }
  var decUnsnooze = e.target.closest("[data-dec-unsnooze]");
  if(decUnsnooze){ demConfirmUnsnooze(decUnsnooze.dataset.decUnsnooze); return; }
  var decBatchSnooze = e.target.closest("[data-dec-batch-snooze]");
  if(decBatchSnooze){
    var selectedIds = Object.keys(demConfirm.selected).filter(function(id){ return demConfirm.selected[id]; });
    if(selectedIds.length) demConfirmSnooze(selectedIds);
    return;
  }
  var decBatchClear = e.target.closest("[data-dec-batch-clear]");
  if(decBatchClear){ demConfirm.selected = {}; render(); return; }
  var decMore = e.target.closest("[data-dec-more]");
  if(decMore){ loadMoreDemandConfirm(); return; }
  var ws = e.target.closest("[data-dem-work-status]");
  if(ws){ openDemandWorkpage(ws.dataset.demWorkStatus, "all"); return; }
  var wst = e.target.closest("[data-dem-work-stage]");
  if(wst){
    demWork.stage = wst.dataset.demWorkStage;
    try{ history.pushState(null, "", demandWorkHash(demWork.status, demWork.stage)); }
    catch(ex){ window.location.hash = demandWorkHash(demWork.status, demWork.stage); }
    loadDemands();
    return;
  }
  var wr = e.target.closest("[data-dem-work-reset]");
  if(wr){ resetDemWorkFilters(); return; }
  if(e.target.closest("[data-dem-work-watching]")){
    demSmart.watching = !demSmart.watching;
    loadDemands();
    return;
  }
  var wl = e.target.closest("[data-dem-work-layout]");
  if(wl){ setDemWorkLayout(wl.dataset.demWorkLayout); return; }
  var ws = e.target.closest("[data-dem-work-sort]");
  if(ws){
    if(!demWork.active) return;
    var wkey = ws.dataset.demWorkSort;
    if(demWork.sort === wkey){
      demWork.sortDir = demFlipSortDir(demWork.sortDir || demDefaultSortDir(wkey));
    }else{
      demWork.sort = wkey;
      demWork.sortDir = demDefaultSortDir(wkey);
    }
    loadDemands();
    return;
  }
  if(e.target.closest("[data-dem-work-sortdir]")){
    if(!demWork.active) return;
    demWork.sortDir = demFlipSortDir(demWork.sortDir || demDefaultSortDir(demWork.sort));
    loadDemands();
    return;
  }
  var wm = e.target.closest("[data-dem-work-more]");
  if(wm){ loadMoreDemandWorkpage(); return; }
  var open = e.target.closest("[data-dem-open]");
  if(open){ openDemandWorkpage(open.dataset.demOpen, open.dataset.demStage || "all"); return; }
  if(e.target.closest("[data-demb-stage-clear]")){
    demBoardStage = "all";
    saveDemState();
    loadDemands();
    return;
  }
  var dh = e.target.closest("[data-demg-help]");
  if(dh){ openDemandGanttHelp(dh); return; }
  var dm = e.target.closest("[data-dem-more]");
  if(dm){
    if(dm.dataset.demMore === "table") loadMoreDemandTable();
    else if(dm.dataset.demMore === "gantt") loadMoreDemandGantt();
    else loadMoreDemandColumn(dm.dataset.demMore);
    return;
  }
  var st = e.target.closest("[data-dem-subgroup-toggle]");
  if(st){
    var skey = "$sub:" + st.dataset.demSubgroupToggle;
    demSmart.collapsed[skey] = !demSmart.collapsed[skey];
    render();
    return;
  }
  var gt = e.target.closest("[data-dem-group-toggle]");
  if(gt){
    var gkey = "$" + gt.dataset.demGroupToggle;
    demSmart.collapsed[gkey] = !demSmart.collapsed[gkey];
    render();
    return;
  }
  var im = e.target.closest("[data-dem-inline-menu]");
  if(im){ openDemInlineMenu(im); return; }
  var sb = e.target.closest("[data-dem-source-btn]");
  if(sb){ startDemSourceEdit(sb); return; }
  var dt = e.target.closest("[data-dem-detail]");
  if(dt){ showDemandDetail(dt.dataset.demDetail); return; }
  var star = e.target.closest("[data-dem-star]");
  if(star){ toggleDemandWatch(star.dataset.demStar, star); return; }
  var restore = e.target.closest("[data-dem-restore]");
  if(restore){ restoreDemand(restore.dataset.demRestore); return; }
  var unhold = e.target.closest("[data-dem-unhold]");
  if(unhold){ unholdDemand(unhold.dataset.demUnhold); return; }
  var mb = e.target.closest("[data-dem-menu-btn]");
  if(mb){ openDemandRowMenu(mb, findDemand(mb.dataset.demMenuBtn)); return; }
  var cl = e.target.closest("[data-dem-claim]");
  if(cl){ claimDemandReview(cl.dataset.demClaim, cl); return; }
  var p = e.target.closest("[data-dem-pass]");
  if(p){ passDemand(p.dataset.demPass); return; }
  var r = e.target.closest("[data-dem-rej]");
  if(r){ rejectDemand(r.dataset.demRej); return; }
  var pl = e.target.closest("[data-dem-plan]");
  if(pl){ openPlanDialog(pl.dataset.demPlan); return; }
  var ro = e.target.closest("[data-dem-reopen]");
  if(ro){ reopenDemand(ro.dataset.demReopen); return; }
  var ed = e.target.closest("[data-dem-edit]");
  if(ed){ openDemandDialog(findDemand(ed.dataset.demEdit)); return; }
  var dl = e.target.closest("[data-dem-del]");
  if(dl){ deleteDemand(dl.dataset.demDel); return; }
  /* 整卡可点开详情；卡片上的按钮/菜单/输入仍走各自的处理 */
  var card = e.target.closest("[data-dem-card]");
  if(card && !e.target.closest("button,a,input,select,textarea,label,[contenteditable='true']")){
    showDemandDetail(card.dataset.demCard);
  }
});
if(demandBody) demandBody.addEventListener("change", function(e){
  var recProject = e.target.closest("[data-dem-rec-project]");
  if(recProject){ demRecycle.reqId = recProject.value; loadDemRecycle(); return; }
  var recBy = e.target.closest("[data-dem-rec-by]");
  if(recBy){ demRecycle.deletedBy = recBy.value; loadDemRecycle(); return; }
  var recDays = e.target.closest("[data-dem-rec-days]");
  if(recDays){ demRecycle.days = Number(recDays.value) || 30; loadDemRecycle(); return; }
  var head = e.target.closest("[data-dem-check-all]");
  if(head){
    var on = !!head.checked;
    var boxes = demandBody.querySelectorAll("[data-dem-check]");
    Array.prototype.forEach.call(boxes, function(b){
      if(on) demSelected[b.dataset.demCheck] = true;
      else delete demSelected[b.dataset.demCheck];
    });
    syncDemCheckboxes();
    return;
  }
  var cb = e.target.closest("[data-dem-check]");
  if(!cb) return;
  if(cb.checked) demSelected[cb.dataset.demCheck] = true;
  else delete demSelected[cb.dataset.demCheck];
  syncDemCheckboxes();
});
/* 列表形态的行可键盘打开，与鼠标点击同一入口 */
if(demandBody){
  demandBody.addEventListener("keydown", function(e){
    if(e.key !== "Enter" && e.key !== " ") return;
    var row = e.target.closest(".dem-work-row[data-dem-card]");
    /* 看板卡片本身也可聚焦：焦点在卡片上时回车打开；焦点在卡内按钮/输入时交给控件自己 */
    var card = e.target.closest("[data-dem-card]");
    var target = row || (card && e.target === card ? card : null);
    if(!target || e.target.closest("button,a,input,select,textarea")) return;
    e.preventDefault();
    showDemandDetail(target.dataset.demCard);
  });
}
if(demandBody){
  demandBody.addEventListener("change", function(e){
    var boardStage = e.target.closest("[data-demb-stage]");
    if(boardStage){
      demBoardStage = boardStage.value === "all" || DELIVERY_STAGES.some(function(s){ return s[0] === boardStage.value; }) ? boardStage.value : "all";
      saveDemState();
      loadDemands();
      return;
    }
    var decCheck = e.target.closest("[data-dec-check]");
    if(decCheck){
      var decId = decCheck.dataset.decCheck;
      if(decCheck.checked) demConfirm.selected[decId] = true;
      else delete demConfirm.selected[decId];
      syncDemConfirmBatch();
      return;
    }
    var decMine = e.target.closest("[data-dec-mine]");
    if(decMine && demWork.status === "confirm"){
      demConfirm.mine = !!decMine.checked;
      demConfirm.selected = {};
      loadDemandConfirm();
      return;
    }
    var decProject = e.target.closest("[data-dec-project]");
    if(decProject && demWork.status === "confirm"){
      demWork.reqId = decProject.value === "all" ? null : decProject.value;
      demConfirm.selected = {};
      loadDemandConfirm();
      return;
    }
    var filter = e.target.closest("[data-dem-work-filter]");
    if(!filter || !demWork.active) return;
    var key = filter.dataset.demWorkFilter, value = filter.value;
    if(key === "reqId") demWork.reqId = value === "all" ? null : value;
    else if(key === "priority") demWork.pris = value === "all" ? [] : [value];
    else if(key === "group") demWork.group = value;
    else if(key === "sort"){ demWork.sort = value; demWork.sortDir = demDefaultSortDir(value); }
    else if(key === "versionId" || key === "closeReason" || key === "closeStage" || key === "focus") demWork[key] = value;
    else return;
    if(key === "group") render(); else loadDemands();
  });
  demandBody.addEventListener("input", function(e){
    var recQ = e.target.closest("[data-dem-rec-q]");
    if(recQ){
      if(demRecycle.timer) clearTimeout(demRecycle.timer);
      demRecycle.timer = setTimeout(function(){
        demRecycle.timer = null;
        demRecycle.q = recQ.value.trim();
        loadDemRecycle();
      }, 300);
      return;
    }
    var decQ = e.target.closest("[data-dec-q]");
    if(decQ && demWork.status === "confirm"){
      if(demConfirm.timer) clearTimeout(demConfirm.timer);
      demConfirm.timer = setTimeout(function(){
        demConfirm.timer = null;
        demConfirm.q = decQ.value.trim();
        loadDemandConfirm();
      }, 300);
      return;
    }
    var q = e.target.closest("[data-dem-work-q]");
    if(!q || !demWork.active) return;
    if(demWork.timer) clearTimeout(demWork.timer);
    demWork.timer = setTimeout(function(){
      demWork.timer = null;
      demWork.q = q.value.trim();
      loadDemands();
    }, 300);
  });
}

/* ---------- 卡片拖动：跨列状态流转（项目写权限；状态机同按钮） ---------- */

function allowedDrop(from, to, canSchedule){
  /* 同列落点 = 手动排序，始终允许（写权限在 dragstart 已校验） */
  if(from === to) return true;
  if(from === "review") return to === "pass" || to === "closed";
  if(from === "pass") return (to === "plan" && canSchedule) || to === "review";
  if(from === "plan") return to === "pass" && canSchedule;
  return false;
}
/* 同列拖拽：在悬停卡片所在分组（无分组则整列）内计算新位置，再把需求挪到全局顺序的对应位置 */
function demReorderIds(status, dragId, hoverCard, after, laneEl){
  var col = demandBody.querySelector('.bkl-col[data-col="' + status + '"]');
  if(!col) return null;
  var lane = laneEl || (hoverCard ? hoverCard.closest(".bkl-lane") : null);
  var cards = Array.prototype.slice.call(col.querySelectorAll(".bkl-card"));
  if(lane) cards = cards.filter(function(c){ return c.closest(".bkl-lane") === lane; });
  var laneIds = cards.map(function(c){ return c.dataset.cardId; });
  var from = laneIds.indexOf(dragId);
  if(from !== -1) laneIds.splice(from, 1);
  if(hoverCard && hoverCard.dataset.cardId === dragId) return null;
  var beforeId = null;
  if(hoverCard){
    var hi = laneIds.indexOf(hoverCard.dataset.cardId);
    if(hi !== -1) beforeId = after ? (laneIds[hi + 1] || null) : laneIds[hi];
  }
  var full = demLoadedIds(status).filter(function(id){ return id !== dragId; });
  var at = beforeId ? full.indexOf(beforeId) : -1;
  if(at === -1){
    /* 落在分组空白处或分组末尾：插到该组最后一张卡之后 */
    at = full.length;
    for(var i = laneIds.length - 1; i >= 0; i--){
      var pi = full.indexOf(laneIds[i]);
      if(pi !== -1){ at = pi + 1; break; }
    }
  }
  if(at < 0) at = full.length;
  full.splice(at, 0, dragId);
  return full;
}
function demLoadedIds(status){
  var col = demandBoard && demandBoard[status];
  if(!col) return [];
  return (col.items || []).concat(demandColExtra[status] || []).map(function(d){ return d.id; });
}
function applyDemBoardOrder(status, ids){
  var col = demandBoard && demandBoard[status];
  if(!col) return;
  var byId = {};
  (col.items || []).concat(demandColExtra[status] || []).forEach(function(d){ byId[d.id] = d; });
  var ordered = ids.map(function(id){ return byId[id]; }).filter(Boolean);
  if(ordered.length !== ids.length) return;
  col.items = ordered;
  demandColExtra[status] = [];
  demands = [];
  COLS.forEach(function(c){
    var x = demandBoard[c[0]];
    if(x) demands = demands.concat(x.items || [], demandColExtra[c[0]] || []);
  });
  saveDemandCache("board");
  render();
}
function demSubmitReorder(status, ids){
  if(!ids || ids.length < 2) return;
  applyDemBoardOrder(status, ids);
  API.post("/api/demands/reorder", { status: status, ids: ids }).catch(function(ex){
    toast("排序保存失败：" + (ex.message || "网络异常"), "bad");
    reloadDemands();
  });
}
function clearDemDropMarks(){
  demandBody.querySelectorAll(".bkl-card.is-drop-before,.bkl-card.is-drop-after").forEach(function(c){
    c.classList.remove("is-drop-before");
    c.classList.remove("is-drop-after");
  });
}
function clearColOver(){
  demandBody.querySelectorAll(".bkl-col").forEach(function(c){
    c.classList.remove("bkl-col-over");
    c.classList.remove("bkl-col-can");
    c.classList.remove("bkl-col-no");
  });
}
/* 拖动一开始就把所有合法目标列点亮，避免长距离拖动时误以为不支持 */
function markCanDrop(from, canSchedule){
  demandBody.querySelectorAll(".bkl-col").forEach(function(c){
    if(allowedDrop(from, c.dataset.col, canSchedule)) c.classList.add("bkl-col-can");
  });
}
/* 不合法落点给出明确文案，而不是静默吞掉 */
function dropDenied(status, to, canSchedule){
  if(to === "done"){
    toast("「已完成」由工作项全部完成与用例全部通过自动判定，不能手动拖入；请补齐工作项与用例", "warn");
  }else if((status === "plan" || status === "pass") && to === "closed"){
    toast("请先使用「更多 → 关闭需求」选择中途取消或重复需求并填写原因", "warn");
  }else if(to){
    toast("「" + statusName(status) + "」不能拖到「" + statusName(to) + "」：" + (dragHint(status, canSchedule) || "请按状态流转规则操作"), "warn");
  }else{
    toast(dragHint(status, canSchedule), "warn");
  }
}
function applyDrop(src, to){
  if(src.status === "review" && to === "closed"){ rejectDemand(src.id); }
  else if(src.status === "review" && to === "pass"){ passDemand(src.id); }
  else if(src.status === "pass" && to === "plan"){ openPlanDialog(src.id); }
  else if(src.status === "pass" && to === "review"){ unpassDemand(src.id); }
  else if(src.status === "plan" && to === "pass"){ unplanDemand(src.id); }
}
if(demandBody){
  demandBody.addEventListener("dragstart", function(e){
    var card = e.target.closest(".bkl-card");
    var d = card ? findDemand(card.dataset.cardId) : null;
    if(!canReviewDemand(d)) return;
    dragSrc = { id: card.dataset.cardId, status: card.dataset.cardStatus, canSchedule: canScheduleDemand(d) };
    dragOverCol = null;
    e.dataTransfer.setData("text/plain", dragSrc.id);
    e.dataTransfer.effectAllowed = "move";
    card.classList.add("bkl-dragging");
    markCanDrop(dragSrc.status, dragSrc.canSchedule);
  });
  demandBody.addEventListener("dragover", function(e){
    if(!dragSrc) return;
    var col = e.target.closest(".bkl-col");
    demandBody.querySelectorAll(".bkl-col-over,.bkl-col-no").forEach(function(c){
      c.classList.remove("bkl-col-over");
      c.classList.remove("bkl-col-no");
    });
    clearDemDropMarks();
    dragOverCol = col ? col.dataset.col : null;
    if(!col) return;
    /* 非法列也要 preventDefault：否则 drop 不触发，用户得不到“为什么不让我放”的提示 */
    e.preventDefault();
    if(!allowedDrop(dragSrc.status, col.dataset.col, dragSrc.canSchedule)){
      col.classList.add("bkl-col-no");
      e.dataTransfer.dropEffect = "none";
      return;
    }
    e.dataTransfer.dropEffect = "move";
    col.classList.add("bkl-col-over");
    /* 同列拖动：在目标卡片上给出插入位置线 */
    if(dragSrc.status === col.dataset.col){
      var card = e.target.closest(".bkl-card");
      if(card && card.dataset.cardId !== dragSrc.id){
        var lane = card.closest(".bkl-lane");
        var dragCard = Array.prototype.slice.call(col.querySelectorAll(".bkl-card")).filter(function(c){ return c.dataset.cardId === dragSrc.id; })[0];
        var sameLane = (dragCard ? dragCard.closest(".bkl-lane") : null) === lane;
        if(sameLane){
          var r = card.getBoundingClientRect();
          card.classList.add(e.clientY > r.top + r.height / 2 ? "is-drop-after" : "is-drop-before");
        }
      }
    }
  });
  demandBody.addEventListener("drop", function(e){
    var col = e.target.closest(".bkl-col");
    clearColOver();
    clearDemDropMarks();
    if(!dragSrc || !col) return;
    var src = dragSrc;
    dragSrc = null;
    dragOverCol = null;
    if(!allowedDrop(src.status, col.dataset.col, src.canSchedule)){ dropDenied(src.status, col.dataset.col, src.canSchedule); return; }
    e.preventDefault();
    if(src.status === col.dataset.col){
      if(demSmart.sort !== "default" && demSmart.sort !== "rank"){
        toast("当前按「" + (DEM_SORT_LABELS[demSmart.sort] || demSmart.sort) + "」排序，拖拽只调整手动顺序；请先在「显示 → 排序」选择默认排序或手动排序", "warn");
        return;
      }
      var card = e.target.closest(".bkl-card");
      if(card && card.dataset.cardId === src.id) return;
      var after = false;
      if(card){
        var r = card.getBoundingClientRect();
        after = e.clientY > r.top + r.height / 2;
      }
      var ids = demReorderIds(src.status, src.id, card, after, e.target.closest(".bkl-lane"));
      if(ids) demSubmitReorder(src.status, ids);
      return;
    }
    applyDrop(src, col.dataset.col);
  });
  demandBody.addEventListener("dragend", function(e){
    clearColOver();
    clearDemDropMarks();
    var card = e.target.closest(".bkl-card");
    if(card) card.classList.remove("bkl-dragging");
    /* 某些浏览器在非法落点不派发 drop：dragend 兜底，保证用户始终拿到原因 */
    if(dragSrc && dragOverCol && !allowedDrop(dragSrc.status, dragOverCol, dragSrc.canSchedule)){
      dropDenied(dragSrc.status, dragOverCol, dragSrc.canSchedule);
    }
    dragSrc = null;
    dragOverCol = null;
  });
}

function openDemandById(id){
  return API.get("/api/demands/" + encodeURIComponent(id)).then(function(d){
    openDemandDialog(d);
    return true;
  }).catch(function(ex){
    toast(ex.message || "需求不存在或无权查看", "warn");
    return false;
  });
}

/* 助手页能力桥：从详情回到可编辑表单，再交给字段级验收标准草稿（生成与采纳仍由用户确认） */
function aiAcceptanceById(id){
  if(!id) return;
  var dlg = $("dlgDemand");
  if(dlg && dlg.classList.contains("open") && editingDemandId === id){
    runPageCapability("field.acceptance");
    return;
  }
  closeDemandDetailIfOpen();
  openDemandById(id).then(function(ok){
    if(!ok) return;
    setTimeout(function(){ runPageCapability("field.acceptance"); }, 220);
  });
}

/* 助手页能力桥：按当前需求生成需求文档草稿，预览里人工确认后才落文档 */
function aiPrdById(id){
  if(!id) return;
  var d = findDemand(id);
  if(d){ openPrdPreview(d); return; }
  API.get("/api/demands/" + encodeURIComponent(id)).then(function(row){
    openPrdPreview(row);
  }).catch(function(ex){
    toast(ex.message || "需求不存在或无权查看", "warn");
  });
}

/* 助手页能力桥：打开需求评论页签并触发评论总结 */
function openDemandCommentSummary(id){
  if(!id) return;
  var open = demandDetailLayer;
  if(open && open.getAttribute("data-ai-demand") === String(id)){
    var tab = open.querySelector('[data-dem-tab="comments"]');
    if(tab) tab.click();
    var btn = open.querySelector("#demCommentAiBtn");
    if(btn && !btn.hidden && !btn.disabled) btn.click();
    return;
  }
  closeDemandDetailIfOpen();
  showDemandDetail(id, { tab: "comments" }).then(function(ok){
    if(!ok) return;
    setTimeout(function(){
      var layer = demandDetailLayer;
      var btn = layer && layer.querySelector("#demCommentAiBtn");
      if(btn && !btn.hidden && !btn.disabled) btn.click();
    }, 220);
  });
}

/* 只读详情入口：供用例覆盖矩阵等外部视图与提醒深链跳转，查看者 / 无写权限也能打开 */
function openDemandDetailById(id, anchor){
  var hasAnchor = !!(anchor && anchor.kind);
  var opts = hasAnchor ? { tab: anchor.kind === "comment" ? "comments" : "overview" } : undefined;
  /* 从「我的工作」等非需求池视图就地打开抽屉时，项目列表可能还没拉过；先补齐再渲染详情 */
  var ready = rt.reqsLoaded ? Promise.resolve() : loadReqs().catch(function(){});
  return ready.then(function(){
    return showDemandDetail(id, opts);
  }).then(function(ok){
    if(!ok || !hasAnchor) return ok;
    return import("../core/anchor-locate.js").then(function(m){
      return m.locateAnchor("demand", anchor).then(function(){ return ok; });
    }).catch(function(){ return ok; });
  });
}

/* ---------------------------------------------------------------------------
 * 任务抽屉「关联需求」下拉（iDemand）
 * 层次口径与后端 applyRequest 一致：需求必须属于任务所选项目；
 * 未选项目时可从全空间挑选，选中后由抽屉自动带出需求所属项目。
 * --------------------------------------------------------------------------- */
var drawerDemandOpts = { reqId: null, list: [], total: 0, error: null };
/* 关联需求候选排序：越接近可执行越靠前；已关闭只保留原关联 */
var DEMAND_OPTION_RANK = { plan: 0, pass: 1, review: 2, done: 3, closed: 4, rej: 5, canceled: 5 };
function demandOptionRank(st){
  var r = DEMAND_OPTION_RANK[st];
  return r === undefined ? 9 : r;
}
function drawerDemandStatusLabel(st){
  for(var i = 0; i < COLS.length; i++){
    if(COLS[i][0] === st) return COLS[i][1];
  }
  return "";
}
function fillDrawerDemandSelect(reqId, keep){
  var sel = $("iDemand");
  if(!sel || sel.dataset.demandReq !== reqId) return;
  if(($("iReq") ? $("iReq").value : "") !== reqId) return;
  if(drawerDemandOpts.error){
    if(keep){
      sel.innerHTML = '<option value="' + esc(keep) + '">原关联需求（列表加载失败，已保留）</option>';
      sel.value = keep;
    }else{
      sel.innerHTML = '<option value="">需求列表加载失败，暂无法选择（可重试）</option>';
      sel.value = "";
    }
    sel.setAttribute("data-ready", "1");
    syncAssocViewBtns();
    syncAssocRead();
    return;
  }
  var html = '<option value="">不关联</option>';
  var matched = false;
  var list = (drawerDemandOpts.list || []).slice().sort(function(a, b){
    return demandOptionRank(a.status) - demandOptionRank(b.status);
  });
  list.forEach(function(d){
    var on = d.id === keep;
    // 已有关联可保留；已关闭、已完成需求不再作为新工作项的候选
    if((isClosedDemand(d) || d.status === "done") && !on) return;
    if(on) matched = true;
    var tag = drawerDemandStatusLabel(d.status);
    if((d.status === "plan" || d.status === "done") && d.versionStatus === "released") tag = tag ? tag + " · 已发布" : "已发布";
    html += '<option value="' + esc(d.id) + '" data-req="' + esc(d.reqId || "") + '" data-status="' + esc(d.status || "") + '">'
      + esc(d.title) + (tag ? "（" + esc(tag) + "）" : "") + '</option>';
  });
  /* 编辑时原关联可能不在本项目候选里（已删除 / 跨项目存量关联 / 超出候选页）：
     保留原值展示，保存时按原关联提交。跨项目存量关联后端已放宽，不再静默解绑。
     这里不能伪造 data-req，否则切换项目会自动跟随一个并不存在的归属。 */
  if(keep && !matched){
    html += '<option value="' + esc(keep) + '">原关联需求（未在当前候选列表，保留原关联）</option>';
    matched = true;
  }
  if(drawerDemandOpts.total > drawerDemandOpts.list.length){
    html += '<option value="" disabled>仅显示前 ' + drawerDemandOpts.list.length + ' 条，共 ' + drawerDemandOpts.total + ' 条</option>';
  }
  sel.innerHTML = html;
  sel.value = keep || "";
  sel.setAttribute("data-ready", "1");
  /* 需求目标常先于本列表返回：就绪后补一次真实标题，替换占位选项 */
  syncDemandLabelFromCache();
  syncAssocViewBtns();
  syncAssocRead();
}
function ensureDemandOptions(keep, reqId){
  var sel = $("iDemand");
  if(!sel) return;
  var want = reqId || "";
  sel.dataset.demandReq = want;
  if(drawerDemandOpts.reqId === want && (drawerDemandOpts.list.length || drawerDemandOpts.error)){
    fillDrawerDemandSelect(want, keep);
    return;
  }
  if(drawerDemandOpts.reqId === want && drawerDemandOpts.loading){
    drawerDemandOpts.keep = keep;
    drawerDemandOpts.formSeq = rt.taskFormSeq;
    return;
  }
  var request = {reqId:want, list:[], total:0, error:null, keep:keep, formSeq:rt.taskFormSeq};
  drawerDemandOpts = request;
  sel.removeAttribute("data-ready");
  sel.innerHTML = '<option value="">需求加载中…</option>';
  sel.value = "";
  syncAssocViewBtns();
  request.loading = API.get("/api/demands/page", {
    reqId: want || null, offset: 0, limit: DEMAND_TABLE_PAGE, sort: "created"
  }).then(function(page){
    if(drawerDemandOpts !== request) return;
    request.list = page.items || [];
    request.total = page.total || 0;
    request.loading = null;
    if(request.formSeq === rt.taskFormSeq) fillDrawerDemandSelect(want, request.keep);
  }).catch(function(ex){
    if(drawerDemandOpts !== request) return;
    request.error = ex || new Error("需求候选加载失败");
    request.loading = null;
    if(request.formSeq === rt.taskFormSeq) fillDrawerDemandSelect(want, request.keep);
  });
}

/* 外部入口（工作项抽屉「新建需求」/「AI 建需求并关联」、治理归因空态）带预填打开新建：
   支持 reqId / title / description / acceptText / itemKind / priority / categoryId，
   只预填，用户仍需自己确认提交；onCreated 在写库成功后回调一次 */
function openNewDemand(prefill){
  var reqId = prefill && prefill.reqId;
  if(reqId && !canEditReq(reqId)){ toast("你对这个项目没有写权限，无法新建需求", "warn"); return; }
  demandPrefill = prefill || null;
  demandCreatedHook = prefill && typeof prefill.onCreated === "function" ? prefill.onCreated : null;
  openDemandDialog(null);
  if(!$("dlgDemand").classList.contains("open")){ demandPrefill = null; demandCreatedHook = null; }
}

/* AI 拆需求：弹窗是常驻骨架，按钮只绑一次 */
function bindDemandAiDialog(){
  var dlg = $("dlgDemandAiSplit");
  if(!dlg) return;
  $("dlgDemandAiSplitX").addEventListener("click", function(){ UI.closeModal(dlg); });
  $("dlgDemandAiSplitCancel").addEventListener("click", function(){ UI.closeModal(dlg); });
  $("dlgDemandAiSplitOk").addEventListener("click", applyDemandAiSplit);
}
bindDemandAiDialog();

function openDemandSplitById(id){
  return showDemandDetail(id, { autoSplit:true });
}

export { enterDemandsView, ensureDemandOptions, loadDemands, openDemandById, openDemandDetailById, openDemandSplitById, openDemandVersionBackfill, openDemandsForReq, openNewDemand, openPlanDialog, refreshDemandDetailIfOpen, refreshDemandDocs, refreshDemandsInline, render, aiAcceptanceById, aiPrdById, openDemandCommentSummary };
