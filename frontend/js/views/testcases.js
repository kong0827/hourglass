/* views/testcases · 测试用例：用例库、执行结果标记、失败一键转缺陷 */

import { API, csrfCookie } from "../core/api.js";
import { apply as aiApplyCapabilities, get as aiCap, ready as aiReady } from "../core/ai-actions.js";
import { openAssistantLazy, readAiPref } from "../core/ai-entry.js";
import { runPageCapability } from "../core/ai-field.js";
import { attachmentAccept } from "../core/app-limits.js";
import { AIProgress, aiApplyFailText, aiErrorText, aiUsageText } from "../core/ai-progress.js";
import { applyCaseDraftsChunked } from "../core/ai-case-apply.js";
import { mountDraftBoard } from "../core/ai-draft-board.js";
import { previewable } from "../core/att-preview.js";
import { createAttachKit, bindFileDrop, uploadAttachment, openAttachment, attachmentChipHTML, validateFiles, reportRejected } from "../core/attach-kit.js";
import { $ } from "../core/dom.js";
import { attachEnvDict, recordEnv } from "../core/env-dict.js";
import { decorateSelect as decorateOptionSelect, options as dictOptions, pairs as dictPairs, promptAdd as promptAddOption } from "../core/option-dict.js";
import { icon } from "../core/icons.js";
import { openOwnerMenu, openPriorityMenu, openStatusMenu, openTaskById, taskLink } from "../core/task-actions.js";
import { openTaskDrawer } from "../core/task-drawer.js";
import { canonicalMulti, expandedProjects, mountMultiScope, multiLabel, openProjectScope, singleLabel } from "../core/project-scope-selector.js";
import { scopeBarHTML, scopeChipHTML } from "../core/scope-chip-bar.js";
import { canActDefectTest, canEditTask, canCloseBug, canExecuteCase, canFileDefect, canManageCase, canManageProject, canManageTestPlan, canTestProject, catNameById, projectGroups, projectOptionsHTML, reqSetId, rt, setNameById, state, taskCacheExtra } from "../core/state.js";
import { loadViews, reloadFilteredViews, savedViewsFor } from "../core/filters-ui.js";
import { UI, esc, toast } from "../core/ui.js";
import { activeView, showProjectCockpit, showView, syncNavState, updateSubnavState } from "../core/router.js";
import { PRIORITIES, COLUMNS, assocLinkHTML, avatarHTML, fmtTs, priName, priTagHTML, severityBadgeHTML, colName, typeName, itemNoText, taskPublicationHTML } from "../lib/format.js";
import { createMentionPicker } from "../core/mention-picker.js";
import { openReminderModal, offerReminderSuggestion } from "../core/reminders.js";
import { loadProjectMembers } from "../lib/member-labels.js";
import { memberToOption, optionSubText, openPeoplePicker, peopleFieldHTML, defaultDraftOwnerOptions, loadDraftOwnerOptions, peopleNameHTML, peopleSubHTML } from "../lib/people-picker.js";
import { loadReqs } from "./board.js";
import { openDemandDetailById, openNewDemand } from "./demands.js";
import { downloadCsv } from "./manager-shared.js";
import { openImportDialog } from "../core/import-wizard.js";
import { triggerDownload } from "../lib/download.js";
import { taskPayloadWith } from "../core/shortcuts.js";
import { ensureCss } from "../core/view-css.js";

var cases = [];
var stats = { total: 0, passed: 0, failed: 0, blocked: 0, skipped: 0, untested: 0 };
var caseTotal = 0;        /* 当前筛选下的总数（服务端） */
var caseHasMore = false;
var caseSel = {};          /* 批量维护：勾选的用例 id → true，加载/筛选变化后清空 */
var caseBatchSaving = false;
var caseModules = [];     /* 分类名候选（自由文本口径，CSV 与旧数据仍可能出现） */
var caseOwners = [];
var caseCreators = [];
var caseFacetCounts = { module:{}, owner:{}, priority:{}, creator:{} };
var caseModuleNodes = [];  /* 项目目录树：服务端 DFS 扁平列表，带层级与计数 */
var caseModuleIdCounts = {};
var casePageSize = 100;    /* 每页条数：50 / 100（服务端单页上限 100） */
var caseSort = "created";
var caseSortDir = "desc";
var caseSearchWide = false; /* false 只搜标题/编号/分类，true 才搜前置、数据与步骤 */
var caseGroupBy = "";       /* ""=不分组；module / priority / status / owner / demand / set */
var caseGroupSegs = [];     /* 分组段头（当前筛选范围内的计数与结果分布） */
var caseGroupRows = {};     /* 段内已加载的行：key -> [case] */
var caseGroupMore = {};     /* 段内分页：key -> {total,hasMore,loading,error} */
var caseGroupShown = {};    /* 段内已显示行数：key -> n（首屏 6 行，其余点「段内加载更多」） */
var caseGroupCollapsed = {};
var caseGroupSeq = 0;
var caseSelAll = false;     /* 全选筛选结果：含未加载的行，按条件生效 */
var caseSelScope = null;    /* 全选本组：{dim,key,label}，范围再收窄一个维度 */
var caseExclude = {};       /* 全选后取消勾选的行 */
/* 左栏默认展开；手机上先收起，避免分组树把首屏用例挤出视口。目录已移到顶部筛选 */
var caseSide = (function(){
  try{ return window.matchMedia("(max-width:700px)").matches ? "" : "set"; }
  catch(e){ return "set"; }
})();
var caseSetQuery = "";      /* 分组搜索词 */
var caseSetNoneTotal = 0;   /* 未加入任何可见分组的用例数（项目全量口径） */
var caseSets = [];
var caseSetSeq = 0;
var caseSetOpen = {};       /* 分组折叠态：分组 id -> false 表示折叠，缺省即展开 */
var caseSetSecOpen = {};    /* 可见范围分区折叠态：team/members/personal -> false 表示收起；缺省只展开当前分组所在分区 */
/* 全部项目壳内的收窄态：空=概览；有项目=只看该项目；再有分组=项目 + 分组。
   只负责浏览与筛选，写操作仍要求进入项目。 */
var caseAllProj = "";
var caseAllSet = "";
var caseAllSets = {};       /* reqId -> {list, noneTotal, loading, error}：全部项目树的分组缓存 */
var caseAllSetSeq = 0;
var caseAllOpen = {};       /* 项目展开态：只有显式展开才算开，缺省折叠 */
var caseAllGrpOpen = {};    /* 项目集展开态：setId -> false 表示折叠，缺省即展开 */
var caseSetDictDone = false; /* 项目集字典是否已尝试加载（含失败，失败按项目自带 setName 分组） */
var caseAllQuery = "";      /* 全部项目树搜索词 */
var caseProjTotals = {};    /* reqId -> 项目用例总数（无筛选时记录，供树与段头展示） */
var caseSetSub = true;      /* 选中父分组时是否显示子分组用例（服务端按子树去重） */
var caseDirOpen = {};       /* 目录折叠态：节点 id -> false 表示折叠，缺省即展开 */
var caseDirQuery = "";
var caseDrag = null;        /* 正在拖动的用例：{anchor,selection,count,target,action} */
var caseOrderDrag = null;   /* 手动排序中拖动的用例行：{id,target,action} */
var caseFormModules = [];   /* 用例弹窗所属项目的目录树（全部项目下与浏览项目不同） */
var caseFormModuleReq = null;
var caseFormModulePrev = "";  /* 目录下拉的上一个值：点「＋ 新建目录…」取消后回退 */
var caseSearchTimer = null;
var caseReqId = null;
/* 用例与测试计划的浏览范围：false=只看 caseReqId，true=全部项目（按项目分组）
   默认全部项目：与需求池 / 工作项一致，先用「全部」出概览，再收窄到项目。 */
var caseScopeAll = true;
var caseScopeValue = { all:true, sets:[], projects:[] };
var caseReqScopeSelector = null;
var CASE_ALL_KEY = "__all__";
var caseGroups = [];      /* 全部项目下按项目分组：{reqId,name,items,total,hasMore,error} */
var CASE_ALL_PROJ_BATCH = 8; /* 全部项目概览每次加载的项目数：项目多时先出一屏，底部继续加载 */
var caseAllProjShown = 0;    /* 概览已加载的项目数；0 表示尚未按批次加载过 */
var caseAllMoreProj = false; /* 概览是否还有未加载项目 */
var caseAllMoreLoading = false;
var caseFormReqId = null; /* 当前用例弹窗的所属项目：编辑取用例自身，新增取选定目标 */
var statusFilter = "all";
/* 上次停留的用例页签：默认进「用例」列表，避免首屏落在工作台后找不到新建入口 */
var TC_MODE_KEY = "ds.tcMode.v1";
var tcMode = (function(){
  try{ var v = localStorage.getItem(TC_MODE_KEY); if(v === "bench" || v === "cases") return v; }catch(e){}
  return "cases";
})();
var coverageRows = [];
/* 覆盖矩阵按需分页：服务端筛选/分页，展开工作项与需求级用例也按需取 */
var COV_PAGE_SIZE = 50;
var covTotal = 0;
var covSummary = null;
var covReqIds = [];
var covLoading = false;
var covLoadingMore = false;
var covPinned = null;       /* 从需求详情跳入时，目标需求不在首个分页里就钉在列表顶部展示 */
var covSearchTimer = 0;
/* 覆盖矩阵快筛：固定在工具条，不随数据出现（原型 COV-1） */
var covOnlyUncovered = false;
var covOnlyFailed = false;
var covSearch = "";
/* 覆盖矩阵展开态：需求 → 工作项 → 用例；数据按需加载后缓存 */
var covExpanded = {};
var covTaskCache = {};
var covTaskMeta = {};
var covDemandIndex = {};
var covCaseMeta = {};
var covLoadSeq = 0;
/* 从需求详情读数带跳入时，指定要自动展开并滚动到的需求行 */
var covPendingExpand = null;
var reportData = null;
var reportSeq = 0;
var REPORT_COV_PAGE = 20;
/* 报告页零执行时导出没有意义：加载中与零数据都置真，页头据此禁用「导出报告」 */
var reportZero = false;
var runsCaseId = null;
var runsCaseTitle = "";
var runsDetailRunId = null;
var runsDetailPlanId = null;
var runsSeq = 0;
var runsList = [];
var runCmpSel = ["", ""]; /* 步骤对比：本轮 / 对比轮 的 run id，空或失效时自动取最近两轮 */
var moduleFilter = "all";   /* 目录节点 ID / __none（未归类）/ all */
var caseModuleSub = false;  /* 目录筛选是否含子节点用例 */
var priFilter = "all";
var ownerFilter = "all";
var creatorFilter = "all";  /* 创建人显示名 / __none（未记录）/ all */
var demandFilter = "all";   /* 主需求 ID / __none / all */
var setFilter = "all";      /* 用例集 ID / __none（未加入任何可见分组）/ all */
var bugOnly = false;
/* 用例评审：按项目开关。reviewOnly=只看待评审（筛选条按钮）；状态缓存按项目拉取 */
var reviewOnly = false;
var caseReviewState = { reqId: null, enabled: false, pendingCount: 0, canManage: false, loading: false };
var caseReviewSeq = 0;
var searchText = "";
var editingCase = null;
/* 用例编辑：验证工作项多选。caseTaskSel = taskId → 候选行，候选限定主需求 */
var caseTaskSel = {};
var caseTaskOptions = [];
var caseTaskSeq = 0;
var caseTaskLoading = false;
var caseTaskError = null;
var caseTaskQuery = "";
var runningCaseId = null;
var defectCaseId = null;
var defectRunId = null;
var defectRunRef = null;
var defectDraftSeq = 0;
var defectPlanId = null;
var runStatus = "passed";
var caseKbId = null;        /* 键盘导航高亮的用例行：↑↓ 移动、Enter 开详情 */
var runKit = null;          /* 执行弹框的待传证据收集器 */
var defectKit = null;       /* 转缺陷弹框的补充证据收集器：新建缺陷后转为该工作项附件 */
var runRoundNo = 0;         /* 本轮是第几次执行（历史总数 + 1） */
var runStepState = null;    /* 逐步勾选：与用例 steps 对齐的 [{status, note}]，默认全通过；null=无步骤 */
var runQueue = null;        /* 连续执行队列：[{id, done}]，done=已执行过（默认跳过） */
var runQueueSummary = null; /* 本次连续执行结果：passed / failed / blocked / skipped */
var runQueueIdx = -1;       /* 当前在队列中的位置：-1 表示单条执行 */
var runPlanId = null;       /* 从计划行内标记发起时带回计划 ID：记录后回写计划行 */
var runOpenSeq = 0;         /* 异步取用例时的防串号标记 */
var runAdvancing = false;   /* 连续执行切下一条的取数中：期间屏蔽重复提交 */
var runSavedRun = null;     /* 执行已保存但缺陷创建失败：重试只提交缺陷 */
var runDefectEnabled = false;
var runEnvSession = "";     /* 本次页面会话最近填写的执行环境：连续执行切条时带过去，免重复输入 */
var defectEvidence = [];    /* 最近一轮失败证据：转缺陷弹框展示与携带 */
var defectOwner = null;     /* 转缺陷弹框选中的负责人：{userId,name,roleLabel,source:"manual"|"ai",sourceLabel,confidence}；null = 待领取 */
var defectProjectId = null;
var defectRoster = { pid: null, members: null, pending: null, error: "" };
var defectRec = { seq: 0, loading: false, data: null, error: "", expanded: false, ignored: false, adopted: null };
var loadSeq = 0;
/* 项目需求池条目缓存：候选浮层先给一页，输入关键词后走服务端搜索 */
var DEMAND_OPTIONS_PAGE_SIZE = 100;
var DEMAND_SEARCH_PAGE_SIZE = 50;
var DEMAND_SEARCH_DEBOUNCE = 250;
var demandOptions = { reqId: null, list: [], total: 0, loading: null, error: null };
/* seq 标记浮层实例，reqSeq 标记搜索请求：旧请求返回时不能覆盖新浮层 */
var demandPicker = { el: null, seq: 0, reqSeq: 0, query: "", list: [], total: 0, loading: false, error: null, timer: null, aiBusy: false, aiError: "" };
var caseDemandAiCapBound = false;
var caseDemandDetailAiRefresher = null;
var caseSaving = false;
/* 用例抽屉：阅读态正在看的用例、当前页签、执行流水（用于页签计数与执行历史/缺陷） */
var caseDetailId = null;
var caseDetailTab = "overview";
var caseDetailRuns = null;
var caseDetailVersions = null;   /* 覆盖版本：由关联工作项反查，只读 */
var caseDetailComments = null;
var caseDetailCommentsTotal = 0;
var caseDetailCommentsForbidden = false;   /* 详情可读但讨论接口 403：只读态直接说明，不弹错误 */
var caseCommentMention = null;
var caseDetailSeq = 0;
/* 抽屉两态：阅读态点字段就地改，编辑态按同一结构批量改；完整表单只留给新建 */
var caseDetailEditing = false;
var caseDetailDraft = null;
var caseInlineEdit = null;   /* 阅读态正在就地编辑：{kind:"pre"|"testData", text} 或 {kind:"step", i, k, text} */
var caseInlineNewStep = null; /* 阅读态刚插入、还没保存的步骤行下标；取消时回滚 */
var caseDetailSaving = false;
var caseDetailModules = { reqId: null, list: [], loading: null };
/* 分组归属：list 是当前用例可见的全部分组，d.inCase 标记已加入；与 caseSets（左侧面板）分开缓存 */
var caseDetailSets = { reqId: null, caseId: null, list: [], loading: null, error: "", seq: 0 };
var caseRunning = false;
var caseDefecting = false;
var caseMoreLoading = false;
var caseFormBaseline = null;
var runFormBaseline = null;
var defectFormBaseline = null;
/* AI 生成用例：来源选择 → 进度层 → 草稿勾选 */
var aiCaseSource = "doc";
var aiCaseSourceReqId = null;
var aiCaseDrafts = [];
var aiCaseDemandId = "";
var aiCaseApplyReqId = null;
/* 确认台实例：重新生成时先销毁旧实例，避免迟到响应改到新草稿 */
var aiCaseBoard = null;
var aiCaseGenerating = false;
var aiCaseApplying = false;
var aiCaseTableMode = false;   /* 本次确认台来自上传表格（按表头解析，不走模型） */
var aiCaseDocs = { reqId: null, list: [], error: null };

/* ---------- 缺陷 tab：任务即缺陷，按项目拉全量后在前端派生状态 ---------- */
var DEFECT_PAGE = 100;
var defects = [];
var defectLinks = {};
var defectVersions = [];
var defectSeq = 0;
var defectShown = DEFECT_PAGE;
var defSeverity = "all";
var defPriority = "all";
var defStatus = "open";
var defOwner = "all";
var defVersion = "all";
var defPub = "all";
var defCat = "all";
var defTag = "all";
var defCreator = "all";
var defSearch = "";
/* 关系快筛与排序：关系是「我和这条缺陷的关系」，不占用更多筛选里的字段条件 */
var defRel = "all";
var DEFECT_REL_DIMS = [["all", "全部"], ["mine", "我提的"], ["assigned", "我负责的"], ["verifyMine", "待我回归"]];
var DEFECT_REL_TIPS = { all: "当前筛选范围内的全部缺陷", mine: "建单账号是我", assigned: "负责人是我", verifyMine: "待回归且测试负责人是我；未指派测试负责人时算提出人" };
var defSort = "severity";
var defSortDir = "asc";
var DEFECT_SORTS = {
  severity: { label: "严重度", dir: "asc" },
  priority: { label: "优先级", dir: "asc" },
  status: { label: "状态", dir: "asc" },
  version: { label: "发现版本", dir: "asc" },
  updated: { label: "更新时间", dir: "desc" }
};
/* 有发布事实即算已发布：正式记录的当前生效/部分/回滚/覆盖未知，或人工补录 */
function taskPublished(t){
  return !!(t.publishedAt || t.everPublished === true || t.manualPublished === true
    || (t.publicationState && t.publicationState !== "unpublished")
    || (Array.isArray(t.publicationTargets) && t.publicationTargets.length));
}
var defSearchTimer = null;
var defReqId = "";              /* 单项目范围；多项目 / 项目集 / 全部时为空 */
var defScopeValue = { all:true, sets:[], projects:[] };
var defReqScopeSelector = null;
var DEFECT_ALL_KEY = "__all__";
var defectOpenCount = 0;
var defectBadgeReqId = null;
var DEFECT_STATUSES = {
  todo: { label: "待修复", cls: "todo" },
  fixing: { label: "修复中", cls: "fixing" },
  verify: { label: "待回归", cls: "verify" },
  closed: { label: "已关闭", cls: "closed" }
};
var SEVERITY_LABELS = { blocker: "致命", critical: "严重", major: "一般", minor: "轻微" };
/* 排序按空间候选顺序：内置四档在前，自定义项随后，未知值排最后 */
function severityRank(severity){
  var list = dictOptions("severity");
  for(var i = 0; i < list.length; i++) if(list[i].value === severity) return i;
  return list.length;
}
/* 缺陷批量：勾选后统一改负责人 / 优先级 / 状态，或导出所选；逐项校验权限 */
var defBatchMode = false;
var defBatch = {};
/* 缺陷分组只改呈现方式，不改数据：与用例分组同一思路，段头带计数、可折叠 */
var DEFECT_GROUP_DIMS = [
  ["", "不分组"],
  ["project", "按项目"],
  ["owner", "按负责人"],
  ["creator", "按提出人"],
  ["severity", "按严重度"],
  ["status", "按状态"],
  ["priority", "按优先级"],
  ["version", "按发现版本"],
  ["cat", "按分类"]
];
var defGroupBy = "";
var defGroupBy2 = "";           /* 二级分组：只在主分组内生效，段键带层级前缀避免撞键 */
var defGroupOpen = {};          /* 段键 -> false 表示折叠，缺省即展开 */
/* 缺陷专项度量：面板展开态 + 重开次数（按任务 ID 聚合，来自 task_log，按范围懒加载） */
var defMetricsOpen = false;
var defReopen = { key: "", loading: false, failed: false, map: {} };
function defectGroupLabel(dim){
  for(var i = 0; i < DEFECT_GROUP_DIMS.length; i++){
    if(DEFECT_GROUP_DIMS[i][0] === dim) return DEFECT_GROUP_DIMS[i][1].replace(/^按/, "");
  }
  return "";
}

var STATUS_LABEL = { passed: "通过", failed: "失败", blocked: "阻塞", skipped: "跳过" };
/* 项目内稳定编号：创建后不变，缺陷单/评审都用它引用；与列表序号无关 */
function caseNoText(c){
  var n = Number(c && c.caseNo) || 0;
  if(n <= 0) return "";
  var s = String(n);
  while(s.length < 3) s = "0" + s;
  return "TC-" + s;
}
function statusBadgeHTML(s){
  if(!s) return '<span class="mini-tag mute">未执行</span>';
  var cls = { passed: "ok", failed: "over", blocked: "warn", skipped: "mute" }[s];
  return '<span class="mini-tag ' + cls + '">' + STATUS_LABEL[s] + '</span>';
}
/* 用例评审：仅当项目开启评审、用例有评审状态时展示；缺省 none 不打扰 */
var CASE_REVIEW_LABEL = { draft: "待提交评审", pending: "评审中", approved: "评审通过", rejected: "评审驳回" };
var CASE_REVIEW_TAG = { draft: "mute", pending: "warn", approved: "ok", rejected: "over" };
function caseReviewChipHTML(c){
  var s = c && c.reviewStatus;
  if(!s || s === "none" || !CASE_REVIEW_LABEL[s]) return "";
  return '<span class="tc-rev-chip mini-tag ' + (CASE_REVIEW_TAG[s] || "mute") + '" title="用例评审：'
    + esc(CASE_REVIEW_LABEL[s]) + '">' + esc(CASE_REVIEW_LABEL[s]) + '</span>';
}
function caseById(id){
  for(var i = 0; i < cases.length; i++) if(cases[i].id === id) return cases[i];
  return null;
}
function isWritable(){ return !!caseReqId && canManageCase(caseReqId); }
function caseWritable(c){ return canManageCase(c && c.reqId ? c.reqId : caseReqId); }
/* 弹窗里的项目可能不是当前浏览项目（全部项目下从某一行编辑），写权限按弹窗项目算 */
function caseFormWritable(){ return !!caseFormReqId && canManageCase(caseFormReqId); }
function caseScopeIds(){
  return expandedProjects(caseScopeValue, rt.reqList || [], {});
}
function caseScopeName(){
  if(!caseScopeAll) return caseReqId ? reqNameOf(caseReqId) : "全部项目";
  if(caseAllProj) return reqNameOf(caseAllProj);
  return multiLabel(caseScopeValue, rt.reqList || [], {});
}
/* 全部项目只汇总可见且未归档的项目；归档项目仍可在单项目范围下单独查看 */
function caseScopeVisibleProjects(){
  var scope = (rt.reqList || []).filter(function(r){ return !r.archivedAt; });
  if(caseScopeValue.all) return scope;
  var ids = caseScopeIds();
  return scope.filter(function(r){ return ids.indexOf(r.id) !== -1; });
}
function caseScopeNativeValue(){
  if(tcMode === "report"){
    var rv = reportScopeValue();
    if(rv.kind === "all") return CASE_ALL_KEY;
    if(rv.kind === "set") return "__set:" + rv.id;
    return rv.id || CASE_ALL_KEY;
  }
  /* 覆盖矩阵也支持「全部项目」概览；其余列表只落到单个项目 */
  if(caseScopeValue.all) return (caseScopeAll && (tcMode === "cases" || tcMode === "plans" || tcMode === "coverage")) ? CASE_ALL_KEY : (caseReqId || "");
  var ids = caseScopeIds();
  if(ids.length === 1 && !caseScopeValue.sets.length) return ids[0];
  return CASE_ALL_KEY;
}
/* ---------- 测试报告范围：全部项目 / 项目集 / 单个项目（单选） ---------- */
function reportScopeSetId(){
  if(!caseScopeAll || !caseScopeValue || caseScopeValue.all) return "";
  var sets = caseScopeValue.sets || [], projects = caseScopeValue.projects || [];
  if(sets.length !== 1 || projects.length) return "";
  var sid = sets[0];
  return (rt.reqList || []).some(function(r){ return r.setId === sid; }) ? sid : "";
}
function reportScopeValue(){
  if(!caseScopeAll){
    if(!caseReqId) return { kind:"all" };
    var list = rt.reqList || [];
    if(list.length && !list.some(function(r){ return r.id === caseReqId; })) return { kind:"all" };
    return { kind:"project", id:caseReqId };
  }
  var sid = reportScopeSetId();
  return sid ? { kind:"set", id:sid } : { kind:"all" };
}
function reportScopeName(){
  var rv = reportScopeValue();
  if(rv.kind === "project" && !rv.id) return "全部项目";
  return singleLabel(rv, rt.reqList || []);
}
function reportScopeVisibleProjects(){
  var rv = reportScopeValue();
  if(rv.kind === "project"){
    var p = (rt.reqList || []).filter(function(r){ return r.id === rv.id; })[0];
    return p ? [p] : [];
  }
  var scope = (rt.reqList || []).filter(function(r){ return !r.archivedAt; });
  if(rv.kind === "all") return scope;
  return scope.filter(function(r){ return r.setId === rv.id; });
}
function reportReqIds(){ return reportScopeVisibleProjects().map(function(r){ return r.id; }); }
function reportIsMulti(){ return reportReqIds().length > 1; }
function reportScopeKey(){
  var rv = reportScopeValue();
  return (rv.kind === "all" ? "all" : rv.kind + ":" + rv.id) + "|" + reportReqIds().join(",");
}
/* 全部项目壳内是否已收窄到某个项目 / 分组 */
function caseAllNarrow(){ return !!(caseScopeAll && caseAllProj); }
/* 列表与查询的生效项目：概览为空（逐项目拉取），收窄后只取该项目 */
function caseAllEffectiveReq(){ return caseScopeAll ? (caseAllProj || "") : (caseReqId || ""); }
/* 全部项目树里某项目的分组缓存 */
function caseAllEntry(reqId){
  return caseAllSets[reqId] || null;
}
function caseAllSetById(reqId, id){
  var ent = caseAllEntry(reqId);
  var list = (ent && ent.list) || [];
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i];
  return null;
}
function caseAllSetName(reqId, id){
  if(!id) return "";
  if(id === "__none") return "未加入任何分组";
  var s = caseAllSetById(reqId, id);
  return s ? s.name : "已删除的分组";
}
/* 段头只放顶层分组：子分组通过侧栏进入，避免一行里塞满缩进后的路径 */
function caseAllTopSets(reqId){
  var ent = caseAllEntry(reqId);
  return ((ent && ent.list) || []).filter(function(s){ return !s.parentId; });
}
/* 顶层分组按子树计数（收窄时服务端也按子树去重），与段头 chip 的数字同源 */
function allTopSetCount(s){
  return s.parentId ? (s.caseCount || 0) : (s.subtreeCount || s.caseCount || 0);
}
function allSetOn(reqId, id){
  return !!(caseAllNarrow() && caseAllProj === reqId && caseAllSet === id);
}
function allProjOn(reqId){
  return !!(caseAllNarrow() && caseAllProj === reqId && !caseAllSet);
}
function caseCreateTargets(){
  var scope = caseScopeVisibleProjects();
  if(caseScopeAll){
    /* 收窄到某个项目后，新建默认落回该项目，不再每次都弹目标项目菜单 */
    if(caseAllProj) return canManageCase(caseAllProj) ? [caseAllProj] : [];
    return scope.filter(function(r){ return canManageCase(r.id); }).map(function(r){ return r.id; });
  }
  return caseReqId && canManageCase(caseReqId) ? [caseReqId] : [];
}
/* 有没有可看的用例目标：全部项目看可见项目，单项目看项目列表本身 */
function caseHasTargets(){
  return !!(caseScopeAll ? caseScopeVisibleProjects().length : rt.reqList.length);
}
/* 没有目标可筛时，筛选条针对的是不存在的数据：整块收起，只留空态与建项目指引 */
function syncCaseBars(){
  var hasTargets = caseHasTargets();
  var bar = $("tcFilterBar");
  if(bar) bar.hidden = tcMode === "defects" || !hasTargets;
  var card = $("tcFilterCard");
  /* 统计与筛选合并成一张卡：非用例视图整卡让位，避免留一条空框 */
  if(card) card.hidden = !hasTargets || tcMode !== "cases";
  var btn = $("tcFilterBtn");
  if(btn) btn.style.display = tcMode === "cases" && hasTargets ? "" : "none";
}

/* ---------- 缺陷项目范围：浏览可跨项目，写操作必须落到单个项目 ---------- */
function defectScopeProjects(){
  if(defReqId) return (rt.reqList || []).filter(function(r){ return r.id === defReqId; });
  var scope = (rt.reqList || []).filter(function(r){ return !r.archivedAt; });
  if(defScopeValue.all) return scope;
  var ids = expandedProjects(defScopeValue, rt.reqList || [], {});
  return scope.filter(function(r){ return ids.indexOf(r.id) !== -1; });
}
function defectScopeReqIds(){
  if(defReqId) return [defReqId];
  return defectScopeProjects().map(function(r){ return r.id; });
}
function defectScopeKey(){ return JSON.stringify(defScopeValue); }
function defectScopeName(){
  if(defReqId) return reqNameOf(defReqId);
  return multiLabel(defScopeValue, rt.reqList || [], {});
}
function defectProjectName(id){ return id ? reqNameOf(id) : "无项目"; }
function defectCreateTargets(){
  var scope = defectScopeProjects();
  if(defReqId){
    return scope.some(function(r){ return r.id === defReqId; }) && canFileDefect(defReqId)
      ? [defReqId] : [];
  }
  return scope.filter(function(r){ return canFileDefect(r.id); }).map(function(r){ return r.id; });
}
/* 归属项目只返回一个项目 ID。候选先按业务能力收窄，再映射为 owner 选择器可落项目的条目；
   test 档经业务能力许可后可建缺陷 / 计划，不能按工作项的 write 档误禁选。 */
function openTestOwnerScope(anchor, targets, title, onChoose){
  var allowed = {};
  targets.forEach(function(id){ allowed[id] = true; });
  var rows = (rt.reqList || []).filter(function(r){ return !r.archivedAt && allowed[r.id]; }).map(function(r){
    var copy = {};
    for(var k in r) copy[k] = r[k];
    copy.access = "write";
    return copy;
  });
  openProjectScope(anchor, {
    mode: "owner",
    title: title,
    projects: rows,
    isProjectDisabled: function(r){ return !allowed[r.id] || !!r.archivedAt; },
    onChange: function(id){
      if(!id || !allowed[id]) return;
      var project = (rt.reqList || []).filter(function(r){ return r.id === id; })[0];
      if(!project || project.archivedAt) return;
      UI.closeAllPops();
      onChoose(id);
    }
  });
}
/* 测试计划的新建目标：维护测试计划即可建计划（执行人按计划单独指派） */
function planCreateTargets(){
  if(caseScopeAll) return caseScopeVisibleProjects().filter(function(r){ return canManageTestPlan(r.id); });
  return caseReqId && canManageTestPlan(caseReqId) ? [caseReqId] : [];
}
function syncDefectProjectSel(){
  var sel = $("tcDefReq");
  if(!sel) return;
  var list = (rt.reqList || []).filter(function(r){ return !r.archivedAt || r.id === defReqId; });
  if(defReqId && !(rt.reqList || []).some(function(r){ return r.id === defReqId; })) defReqId = "";
  sel.innerHTML = '<option value="' + DEFECT_ALL_KEY + '">全部项目</option>' + projectOptionsHTML(list, defReqId);
  sel.value = defReqId || DEFECT_ALL_KEY;
  if(sel.selectedIndex < 0 && sel.options.length) sel.selectedIndex = 0;
  if(defReqScopeSelector) defReqScopeSelector.sync();
}
function syncDefectNewBtn(){
  var btn = $("btnDefectNew");
  if(btn) btn.hidden = tcMode !== "defects" || !defectCreateTargets().length;
}

/* ---------- 加载 ---------- */

function syncReqSel(){
  var sel = $("tcReq");
  if(!sel) return;
  /* 用例 / 计划 / 覆盖矩阵支持「全部项目」；报告支持全部项目 / 项目集 / 单项目 */
  var includeAll = tcMode === "cases" || tcMode === "plans" || tcMode === "coverage" || tcMode === "report";
  var list = rt.reqList.filter(function(r){ return !r.archivedAt || r.id === caseReqId; });
  /* 一个项目都没有时没有可选范围：留一个禁用占位，避免控件整块空白 */
  var empty = !list.length;
  var setOption = "";
  if(tcMode === "report"){
    var rv = reportScopeValue();
    if(rv.kind === "set") setOption = '<option value="__set:' + esc(rv.id) + '">项目集 · ' + esc(setNameById(rv.id) || rv.id) + '</option>';
  }
  sel.innerHTML = (empty ? '<option value="">无项目</option>' : "")
    + (includeAll && !empty ? '<option value="' + CASE_ALL_KEY + '">全部项目</option>' : "")
    + setOption
    + projectOptionsHTML(list, caseReqId);
  sel.disabled = empty;
  if(!caseScopeAll && !caseReqId && list.length) caseReqId = list[0].id;
  sel.value = caseScopeNativeValue();
  /* 值对不上任何选项时（如「全部项目」已被收起）落到第一项，不留空白控件 */
  if(sel.selectedIndex < 0 && sel.options.length) sel.selectedIndex = 0;
  if(caseReqScopeSelector) caseReqScopeSelector.sync();
}
/* 当前筛选条件（不含分页）：列表、分组段头、批量动作、按筛选加入计划与导出共用同一份口径。
   空值口径与服务端 CaseQuery 对齐：未执行=__untested、未归类/未设置=__none、缺陷开关=bugOnly。 */
function caseFilterQuery(reqId){
  /* 全部项目概览不传任何项目内结构；收窄到项目 / 分组后按单项目口径生效 */
  var single = !caseScopeAll || caseAllNarrow();
  var setCond = caseScopeAll
    ? (caseAllNarrow() && caseAllSet ? caseAllSet : null)
    : (setFilter !== "all" ? setFilter : null);
  return {
    reqId: reqId || caseAllEffectiveReq(),
    status: statusFilter === "all" ? null : (statusFilter === "untested" ? "__untested" : statusFilter),
    moduleId: single && !caseScopeAll && moduleFilter !== "all" ? moduleFilter : null,
    moduleSub: single && !caseScopeAll && caseModuleSub ? true : null,
    pri: priFilter === "all" ? null : priFilter,
    owner: ownerFilter === "all" ? null : ownerFilter,
    creator: creatorFilter === "all" ? null : creatorFilter,
    demandId: single && !caseScopeAll && demandFilter !== "all" ? demandFilter : null,
    setId: setCond,
    /* 全部项目下分组 chip / 树上的计数都是整组口径：收窄分组时固定带子分组，避免「显示 2 条却只来 1 条」 */
    setSub: setCond && setCond !== "__none"
      ? (caseScopeAll ? true : (caseSetSub ? true : null))
      : null,
    bugOnly: bugOnly ? true : null,
    reviewStatus: reviewOnly ? "pending" : null,
    q: searchText || null,
    searchWide: caseSearchWide ? true : null,
    sort: caseSort,
    sortDir: caseSortDir
  };
}
function caseQueryParams(offset, reqId, limit){
  var q = caseFilterQuery(reqId);
  q.offset = offset;
  q.limit = limit || casePageSize;
  return q;
}
/* 批量动作的作用范围：要么明确 ID（勾选已加载的行），要么按筛选条件生效（含未加载的行）。
   「全选本组」在筛选之上再叠一个维度条件，口径与段头计数完全一致。 */
function caseSelectionFilter(){
  var q = caseFilterQuery();
  if(caseSelScope) applySegmentCondition(q, caseSelScope.dim, caseSelScope.key);
  return q;
}
function caseSelection(){
  if(caseSelAll){
    return { allFiltered: true, filter: caseSelectionFilter(), excludeIds: Object.keys(caseExclude) };
  }
  return { ids: caseSelIds() };
}
function caseSelTotal(){
  if(!caseSelScope) return caseTotal;
  for(var i = 0; i < caseGroupSegs.length; i++){
    if(caseGroupSegs[i].key === caseSelScope.key) return caseGroupSegs[i].total;
  }
  return 0;
}
function caseSelCount(){
  return caseSelAll ? Math.max(0, caseSelTotal() - Object.keys(caseExclude).length) : caseSelIds().length;
}
function caseHasSel(){ return caseSelAll ? caseSelCount() > 0 : caseSelIds().length > 0; }
/* 某一行当前是否被选中。分组视图里传段键：用例集是多归属，同一条用例可能出现在多段，
   只有「全选本组」所在的那一段才算选中，不能靠用例自身字段反推。 */
function caseRowSelected(c, segKey){
  if(!caseSelAll) return !!caseSel[c.id];
  if(caseExclude[c.id]) return false;
  if(caseSelScope) return segKey === caseSelScope.key;
  return true;
}
/* ---------- 分组显示：段头计数 + 段内分页 ----------
   分组只是列表的呈现方式，不新增数据；段内行各自按「筛选 + 段条件」取，
   多归属的用例集因此也能按段正确分页。 */
var GROUP_PAGE = 20;   /* 段内一次取多少行 */
var GROUP_SHOW = 6;    /* 段内首屏显示多少行，其余点「段内加载更多」展开 */
var CASE_SORTS = [
  ["created", "创建时间"], ["updated", "更新时间"], ["executed", "最近执行"],
  ["no", "用例编号"], ["pri", "优先级"], ["module", "分类"], ["status", "执行结果"],
  ["manual", "手动排序"]
];
var CASE_GROUP_DIMS = [
  ["", "不分组"], ["module", "分类"], ["priority", "优先级"], ["status", "执行结果"],
  ["owner", "执行人"], ["demand", "主需求"], ["set", "自定义分组"]
];
function caseGroupQuery(){
  var q = caseFilterQuery();
  q.groupBy = caseGroupBy;
  return q;
}
/* 段条件叠在筛选之上，口径与段头计数完全一致；__none / __untested 由服务端识别 */
function applySegmentCondition(q, dim, key){
  if(dim === "module"){ q.moduleId = key; q.moduleSub = null; }
  else if(dim === "priority") q.pri = key;
  else if(dim === "status") q.status = key;
  else if(dim === "owner") q.owner = key;
  else if(dim === "demand") q.demandId = key;
  else if(dim === "set") q.setId = key;
  return q;
}
function segmentByKey(key){
  for(var i = 0; i < caseGroupSegs.length; i++) if(caseGroupSegs[i].key === key) return caseGroupSegs[i];
  return null;
}
function resetGroupRows(){
  caseGroupRows = {};
  caseGroupMore = {};
  caseGroupShown = {};
  caseGroupCollapsed = {};
  caseGroupSeq++;
}
/* cases 仍是「已加载行」的并集：编辑 / 执行 / 记录弹框都靠 caseById 取行 */
function rebuildGroupCases(){
  var seen = {}, out = [];
  caseGroupSegs.forEach(function(s){
    (caseGroupRows[s.key] || []).forEach(function(c){
      if(seen[c.id]) return;
      seen[c.id] = 1;
      out.push(c);
    });
  });
  cases = out;
}
function loadSegmentRows(key, append){
  var seg = segmentByKey(key);
  if(!seg || !seg.total) return Promise.resolve(false);
  var more = caseGroupMore[key] || (caseGroupMore[key] = { total: seg.total, hasMore: true, loading: false, error: "" });
  if(more.loading || (append && !more.hasMore)) return Promise.resolve(false);
  var rows = caseGroupRows[key] || (caseGroupRows[key] = []);
  var seq = loadSeq, gseq = caseGroupSeq;
  more.loading = true;
  more.error = "";
  var q = applySegmentCondition(caseFilterQuery(), caseGroupBy, key);
  q.offset = append ? rows.length : 0;
  q.limit = GROUP_PAGE;
  return API.get("/api/test-cases", q).then(function(page){
    more.loading = false;
    if(seq !== loadSeq || gseq !== caseGroupSeq) return false;
    page = page || {};
    var known = {};
    rows.forEach(function(c){ known[c.id] = 1; });
    (page.items || []).forEach(function(c){ if(!known[c.id]){ known[c.id] = 1; rows.push(c); } });
    if(page.total != null){ more.total = page.total; seg.total = page.total; }
    more.hasMore = !!page.hasMore;
    caseGroupShown[key] = rows.length;
    rebuildGroupCases();
    render();
    return true;
  }).catch(function(ex){
    more.loading = false;
    if(seq !== loadSeq || gseq !== caseGroupSeq) return false;
    more.error = ex.message || "网络异常";
    render();
    return false;
  });
}
/* 展开且非空的段逐批取行：一次 4 个请求，避免几十个目录节点同时打满连接 */
function loadExpandedSegments(){
  var keys = [];
  caseGroupSegs.forEach(function(s){
    if(s.total > 0 && !caseGroupCollapsed[s.key] && !(caseGroupRows[s.key] || []).length) keys.push(s.key);
  });
  var i = 0;
  function next(){
    if(i >= keys.length) return Promise.resolve(true);
    var batch = keys.slice(i, i + 4);
    i += 4;
    return Promise.all(batch.map(function(k){ return loadSegmentRows(k, false); })).then(next);
  }
  return next();
}
/* 段内加载更多：先展开已取到的行，取完了再请求下一页 */
function moreSegmentRows(key){
  var rows = caseGroupRows[key] || [];
  var shown = caseGroupShown[key] || 0;
  if(shown < rows.length){
    caseGroupShown[key] = rows.length;
    render();
    return Promise.resolve(true);
  }
  return loadSegmentRows(key, true);
}
function toggleSegment(key){
  if(caseGroupCollapsed[key]) delete caseGroupCollapsed[key];
  else caseGroupCollapsed[key] = true;
  render();
  if(!caseGroupCollapsed[key]) loadSegmentRows(key, false);
}
/* 空段也渲染段体（写明「该分组下没有用例」），折叠同样有效，所以按「有没有未折叠的段」判断 */
function anySegmentExpanded(){
  return caseGroupSegs.some(function(s){ return !caseGroupCollapsed[s.key]; });
}
function collapseAllSegments(on){
  caseGroupCollapsed = {};
  if(on) caseGroupSegs.forEach(function(s){ caseGroupCollapsed[s.key] = true; });
  render();
  if(!on) loadExpandedSegments();
}
function selectSegment(key){
  var seg = segmentByKey(key);
  if(!seg || !seg.total){ toast("该分组下没有用例", "warn"); return; }
  if(caseSelAll && caseSelScope && caseSelScope.key === key){ clearCaseSel(); return; }
  caseSel = {};
  caseExclude = {};
  caseSelAll = true;
  caseSelScope = { dim: caseGroupBy, key: key, label: seg.label };
  syncBulkBar();
  render();
}
function loadCases(opts){
  opts = opts || {};
  var seq = ++loadSeq;
  resetCaseSel();
  if(caseScopeAll){ hideCaseReviewCtl(); return loadCasesAll(seq, opts); }
  if(!caseReqId || !rt.reqList.length){
    cases = [];
    caseGroups = [];
    caseTotal = 0;
    caseHasMore = false;
    syncFilterOptions();
    $("tcList").innerHTML = UI.emptyState({
      icon: "folder", title: "还没有项目",
      text: "先在「项目」里创建项目，测试用例按项目收纳。"
    });
    $("tcStats").innerHTML = "";
    $("tcMeta").textContent = "";
    syncCaseBars();
    return Promise.resolve(false);
  }
  var reqId = caseReqId;
  loadCaseReviewState(reqId);
  var grouped = !!caseGroupBy;
  if(!opts.quiet) $("tcList").innerHTML = UI.skeletonRows(3);
  /* 分组视图：列表请求只取 1 行，用来拿总数与 facets（含目录树），段内行逐段单独取，
     这样多归属的用例集也能按段正确分页，不依赖「全局前缀按段切分」的隐含假设。 */
  var reqs = [
    API.get("/api/test-cases", caseQueryParams(0, null, grouped ? 1 : casePageSize)),
    API.get("/api/test-cases/stats", { reqId: reqId })
  ];
  if(grouped) reqs.push(API.get("/api/test-cases/groups", caseGroupQuery()));
  return Promise.all(reqs).then(function(rs){
    if(seq !== loadSeq || caseReqId !== reqId || caseScopeAll) return;
    var page = rs[0] || {};
    caseTotal = page.total || 0;
    caseModules = page.modules || [];
    caseOwners = page.owners || [];
    caseCreators = page.creators || [];
    caseModuleNodes = page.moduleNodes || [];
    caseModuleIdCounts = page.moduleIdCounts || {};
    caseFacetCounts = {
      module: page.moduleCounts || {}, owner: page.ownerCounts || {},
      priority: page.priorityCounts || {}, creator: page.creatorCounts || {}
    };
    stats = rs[1] || { total: 0, passed: 0, failed: 0, blocked: 0, skipped: 0, untested: 0 };
    if(grouped){
      cases = [];
      caseHasMore = false;
      caseGroupSegs = rs[2] || [];
      resetGroupRows();
      render();
      /* 返回分段加载完成时刻：登记完成、批量改状态后据此恢复滚动位置 */
      return loadExpandedSegments().then(function(){ return true; });
    }else{
      cases = (page.items || []).slice();
      caseHasMore = !!page.hasMore;
      caseGroupSegs = [];
      resetGroupRows();
      render();
    }
    return true;
  }).catch(function(ex){
    if(seq !== loadSeq) return false;
    $("tcList").innerHTML = UI.emptyState({
      icon: "alert", title: "加载失败", text: ex.message || "网络异常，请稍后重试"
    });
    return false;
  });
}
/* 行内动作（评审通过 / 驳回、批量操作）后的刷新：不闪骨架、保留滚动位置，
   否则在「待评审」队列里连续处理几条，每点一次都会被打回列表顶部。 */
function loadCasesKeepingScroll(){
  var viewEl = document.getElementById("view-testcases");
  var keepTop = viewEl ? viewEl.scrollTop : 0;
  function restore(){ if(viewEl && viewEl.isConnected) viewEl.scrollTop = keepTop; }
  return loadCases({ quiet:true }).then(function(res){
    restore();
    requestAnimationFrame(restore);
    return res;
  });
}
/* ---------- 用例评审（可选启用） ---------- */
function hideCaseReviewCtl(){
  var box = $("tcReviewCtl");
  if(box){ box.hidden = true; box.innerHTML = ""; }
}
function loadCaseReviewState(reqId, force){
  if(!reqId){ hideCaseReviewCtl(); return Promise.resolve(); }
  if(!force && caseReviewState.reqId === reqId){ paintCaseReviewCtl(); return Promise.resolve(); }
  var seq = ++caseReviewSeq;
  return API.get("/api/projects/" + encodeURIComponent(reqId) + "/case-review").then(function(st){
    if(seq !== caseReviewSeq) return;
    caseReviewState = {
      reqId: reqId, enabled: !!(st && st.enabled), pendingCount: (st && st.pendingCount) || 0,
      canManage: !!(st && st.canManage), loading: false
    };
    if(reviewOnly && !caseReviewState.enabled) reviewOnly = false;
    paintCaseReviewCtl();
    var dc = caseById(caseDetailId);
    if(dc && dc.reqId === reqId) renderCaseDetail();
    /* 状态首次到位时列表行可能已经按「无评审」画完：行在屏上就重画一遍，评审按钮与队列计数同步出现 */
    if(!caseScopeAll && caseReqId === reqId && $("tcList").querySelector("[data-tc-open]")) render();
  }).catch(function(){
    if(seq !== caseReviewSeq) return;
    caseReviewState = { reqId: reqId, enabled: false, pendingCount: 0, canManage: false, loading: false };
    paintCaseReviewCtl();
  });
}
function caseReviewStateFor(reqId){
  return caseReviewState.reqId === reqId ? caseReviewState
    : { reqId: reqId, enabled: false, pendingCount: 0, canManage: false, loading: true };
}
function paintCaseReviewCtl(){
  var box = $("tcReviewCtl");
  if(!box) return;
  /* 评审控件只属于「用例」列表：计划 / 报告 / 覆盖 / 工作台沿用同一项目下拉，但不应出现待评审筛选 */
  if(tcMode !== "cases" || caseScopeAll || !caseReqId || caseReviewState.reqId !== caseReqId){ hideCaseReviewCtl(); return; }
  var st = caseReviewState, html = "";
  if(st.enabled){
    html += '<button class="btn sm ghost tc-rev-toggle" type="button" data-tc-review-filter aria-pressed="'
      + (reviewOnly ? "true" : "false") + '" title="只看评审中的用例">'
      + icon("review", 13) + ' 待评审<span class="n"' + (st.pendingCount ? "" : " hidden") + '>' + st.pendingCount + '</span></button>';
    if(st.canManage){
      html += '<button class="icon-btn sm" type="button" data-tc-review-settings aria-haspopup="menu" aria-label="评审设置" title="评审设置">'
        + icon("settings", 14) + '</button>';
    }
  }else if(st.canManage){
    html += '<button class="btn sm ghost" type="button" data-tc-review-enable title="为该项目开启用例评审（先评审后执行）">'
      + icon("check", 13) + ' 启用评审</button>';
  }
  box.innerHTML = html;
  box.hidden = !html;
}
function toggleCaseReviewFilter(){
  if(!caseReviewState.enabled) return;
  reviewOnly = !reviewOnly;
  paintCaseReviewCtl();
  loadCases();
}
function openCaseReviewSettings(anchor){
  var el = document.createElement("div");
  el.className = "menu";
  el.innerHTML = '<div class="menu-title">用例评审 · ' + esc(reqNameOf(caseReqId)) + '</div>'
    + '<button class="menu-item" type="button" data-tc-review-disable>关闭本项目用例评审</button>'
    + '<div class="menu-foot tc-review-note">关闭后不再要求先评审；已有评审状态会保留，重新开启后继续生效。</div>';
  var close = UI.openPop(el, anchor, { align: "right", width: 260, onClose: function(){ el.remove(); } });
  el.addEventListener("click", function(e){
    if(!e.target.closest("[data-tc-review-disable]")) return;
    if(typeof close === "function") close();
    setCaseReviewEnabled(false);
  });
}
function setCaseReviewEnabled(enabled){
  if(!caseReqId) return;
  if(!enabled && !window.confirm("关闭「" + reqNameOf(caseReqId) + "」的用例评审？已产生的评审状态会保留，重新开启后继续生效。")) return;
  API.put("/api/projects/" + encodeURIComponent(caseReqId) + "/case-review?enabled=" + (enabled ? "true" : "false"))
    .then(function(st){
      if(!enabled) reviewOnly = false;
      caseReviewState = {
        reqId: caseReqId, enabled: !!(st && st.enabled), pendingCount: (st && st.pendingCount) || 0,
        canManage: !!(st && st.canManage), loading: false
      };
      paintCaseReviewCtl();
      toast(enabled ? "已开启用例评审：新建与编辑后的用例需先评审" : "已关闭用例评审", "fs");
      loadCases();
    }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
}
function submitCaseReview(id){
  var c = caseById(id);
  if(!c) return;
  API.post("/api/test-cases/" + encodeURIComponent(id) + "/review-submit", {}).then(function(row){
    applyCaseReviewRow(row);
    toast("已提交评审", "fs");
  }).catch(function(ex){ toast(ex.message || "提交评审失败", "bad"); });
}
function decideCaseReview(id, action){
  var c = caseById(id);
  if(!c) return;
  function send(note){
    API.post("/api/test-cases/" + encodeURIComponent(id) + "/review-decision",
      { action: action, note: note || null }).then(function(row){
        applyCaseReviewRow(row);
        toast(action === "approve" ? "已通过评审" : "已驳回评审", "fs");
        /* 待评审视图里该行已不属于队列：原地重拉让行消失，不打断继续评审的滚动位置 */
        if(reviewOnly) loadCasesKeepingScroll();
        loadCaseReviewState(c.reqId);
      }).catch(function(ex){ toast(ex.message || "评审操作失败", "bad"); });
  }
  if(action === "reject"){
    UI.showPrompt({
      title: "驳回用例评审", desc: "驳回原因会通知提交人，并显示在用例评审记录里。",
      label: "驳回原因（必填）", required: true, multiline: true, maxLength: 500, okText: "驳回"
    }).then(function(note){
      if(note) send(note);
    });
  }else{
    send(null);
  }
}
/* 评审动作返回值同步回列表缓存与详情，避免整表重载 */
function applyCaseReviewRow(row){
  if(!row) return;
  for(var i = 0; i < cases.length; i++){
    if(cases[i].id === row.id){
      cases[i].reviewStatus = row.reviewStatus;
      cases[i].reviewNote = row.reviewNote;
      cases[i].reviewedBy = row.reviewedBy;
      cases[i].reviewRequestedBy = row.reviewRequestedBy;
      break;
    }
  }
  if(caseDetailId === row.id && !$("caseDetailView").hidden){
    var c = caseById(row.id);
    if(c){ c.reviewStatus = row.reviewStatus; c.reviewNote = row.reviewNote; c.reviewedBy = row.reviewedBy; }
    renderCaseDetail();
  }
  loadCaseReviewState(caseById(row.id) ? caseById(row.id).reqId : caseReqId, true);
  paintCaseReviewCtl();
}

/* 全部项目：按项目分组各自加载、各自分页；不合并排序，避免跨项目分页失真。
   分类只在项目内有意，因此全部项目下不传分类条件，筛选入口也一并隐藏。 */
function loadCasesAll(seq, opts){
  opts = opts || {};
  var allProjects = caseScopeVisibleProjects();
  /* 收窄后只取该项目：分组也是项目内结构，不跨项目合并 */
  if(caseAllProj) allProjects = allProjects.filter(function(p){ return p.id === caseAllProj; });
  /* 收窄的项目已不可见：先退回概览再重新取数，别停在「该项目已不可用」的空态 */
  if(caseAllProj && !allProjects.length){
    clearAllScope(true);
    loadCases();
    return Promise.resolve(false);
  }
  /* 概览按项目分批：项目多时首屏只取前几批，底部「加载更多项目」继续；
     有筛选条件时仍全量取，避免命中结果藏在未加载的项目里。 */
  var paginate = !caseAllProj && !caseFilterCount();
  var projects = allProjects;
  if(paginate){
    projects = allProjects.slice(0, Math.max(CASE_ALL_PROJ_BATCH, caseAllProjShown || 0));
  }
  if(!rt.reqList.length || !allProjects.length){
    cases = [];
    caseGroups = [];
    caseTotal = 0;
    caseHasMore = false;
    caseAllMoreProj = false;
    caseModules = [];
    caseOwners = [];
    caseCreators = [];
    caseModuleNodes = [];
    caseModuleIdCounts = {};
    caseFacetCounts = { module:{}, owner:{}, priority:{}, creator:{} };
    syncFilterOptions();
    $("tcStats").innerHTML = "";
    $("tcMeta").textContent = caseScopeName();
    $("tcList").innerHTML = UI.emptyState({
      icon: "folder", title: caseAllProj ? "该项目已不可用" : (caseScopeValue.all ? "没有可用项目" : "所选范围没有项目"),
      text: caseAllProj
        ? "项目可能已归档或失去查看权限；点上方「清空范围」回到全部项目。"
        : (caseScopeValue.all
          ? (rt.reqList.length ? "项目都已归档，暂无用例可看。" : "先在「项目」里创建项目，测试用例按项目收纳。")
          : "项目可能已归档或失去查看权限，请重新选择项目范围。")
    });
    syncCaseBars();
    return Promise.resolve(false);
  }
  if(!opts.quiet) $("tcList").innerHTML = UI.skeletonRows(3);
  var reqs = projects.map(function(p){
    return API.get("/api/test-cases", caseQueryParams(0, p.id)).then(function(page){
      return { reqId: p.id, name: p.name, page: page || {} };
    }).catch(function(){
      return { reqId: p.id, name: p.name, page: null };
    });
  });
  /* 收窄到项目后按单项目口径给执行结果统计：概览下各项目计数不可相加，保持隐藏 */
  if(caseAllProj) reqs.push(API.get("/api/test-cases/stats", { reqId: caseAllProj }).catch(function(){ return null; }));
  return Promise.all(reqs).then(function(rs){
    if(seq !== loadSeq || !caseScopeAll) return false;
    var statPage = caseAllProj ? rs.pop() : null;
    if(caseAllProj){
      stats = statPage || null;
      if(statPage) caseProjTotals[caseAllProj] = Number(statPage.total) || 0;
    }
    caseGroups = rs.map(function(g){
      var page = g.page || {};
      return {
        reqId: g.reqId, name: g.name,
        items: (page.items || []).slice(),
        total: page.total || 0,
        hasMore: !!page.hasMore,
        loading: false,
        error: !g.page
      };
    });
    /* 树与段头的项目总数只在「无筛选、无分组收窄」时记录：否则 total 是命中数，不能当项目总量。
       加载失败的项目保留上一次的已知总数：失败不等于项目里有 0 条用例 */
    if(!caseFilterCount() && !caseAllSet) caseGroups.forEach(function(g){ if(!g.error) caseProjTotals[g.reqId] = g.total; });
    cases = [];
    caseGroups.forEach(function(g){ cases = cases.concat(g.items); });
    caseTotal = caseGroups.reduce(function(a, g){ return a + g.total; }, 0);
    caseHasMore = caseGroups.some(function(g){ return g.hasMore; });
    caseGroupSegs = [];
    resetGroupRows();
    if(paginate){
      caseAllProjShown = projects.length;
      caseAllMoreProj = allProjects.length > projects.length;
    }else if(!caseAllProj){
      /* 筛选态全量取完；保留此前分批进度，清掉筛选后仍从已加载的项目继续 */
      caseAllMoreProj = false;
    }else{
      caseAllMoreProj = false;
    }
    mergeCaseFacets(rs.map(function(g){ return g.page; }).filter(Boolean));
    render();
    return true;
  }).catch(function(ex){
    if(seq !== loadSeq) return false;
    $("tcList").innerHTML = UI.emptyState({
      icon: "alert", title: "加载失败", text: ex.message || "网络异常，请稍后重试"
    });
    return false;
  });
}
function mergeFacetCounts(target, source){
  Object.keys(source || {}).forEach(function(k){
    target[k] = (target[k] || 0) + (Number(source[k]) || 0);
  });
}
function mergeCaseFacets(pages, keepExisting){
  var mods = {}, owners = {}, creators = {};
  var counts = { module:{}, owner:{}, priority:{}, creator:{} };
  /* 追加项目时保留已加载项目贡献的筛选项与计数 */
  if(keepExisting){
    caseModules.forEach(function(m){ mods[m] = 1; });
    caseOwners.forEach(function(o){ owners[o] = 1; });
    caseCreators.forEach(function(x){ creators[x] = 1; });
    Object.keys(counts).forEach(function(k){
      var src = (caseFacetCounts && caseFacetCounts[k]) || {};
      Object.keys(src).forEach(function(v){ counts[k][v] = Number(src[v]) || 0; });
    });
  }
  pages.forEach(function(p){
    (p.modules || []).forEach(function(m){ mods[m] = 1; });
    (p.owners || []).forEach(function(o){ owners[o] = 1; });
    (p.creators || []).forEach(function(x){ creators[x] = 1; });
    mergeFacetCounts(counts.module, p.moduleCounts);
    mergeFacetCounts(counts.owner, p.ownerCounts);
    mergeFacetCounts(counts.priority, p.priorityCounts);
    mergeFacetCounts(counts.creator, p.creatorCounts);
  });
  caseModules = Object.keys(mods);
  caseOwners = Object.keys(owners).sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
  caseCreators = Object.keys(creators).sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
  caseFacetCounts = counts;
  /* 目录是项目内的单归属结构，跨项目合并会把同名节点误读为同一范围 */
  caseModuleNodes = [];
  caseModuleIdCounts = {};
}
/* 滚动加载下一页：沿用当前筛选条件，按已加载条数作为 offset；
   全部项目下按项目分组各自翻页 */
function loadMoreCases(reqId){
  if(caseScopeAll){
    var group = null;
    for(var i = 0; i < caseGroups.length; i++) if(caseGroups[i].reqId === reqId) group = caseGroups[i];
    if(!group || !group.hasMore || group.loading) return Promise.resolve(false);
    var seqAll = loadSeq;
    group.loading = true;
    render();
    return API.get("/api/test-cases", caseQueryParams(group.items.length, group.reqId)).then(function(page){
      group.loading = false;
      if(seqAll !== loadSeq || !caseScopeAll) return false;
      var known = {};
      group.items.forEach(function(c){ known[c.id] = 1; });
      (page.items || []).forEach(function(c){ if(!known[c.id]){ known[c.id] = 1; group.items.push(c); } });
      group.total = page.total || group.total;
      group.hasMore = !!page.hasMore;
      cases = [];
      caseGroups.forEach(function(g){ cases = cases.concat(g.items); });
      caseTotal = caseGroups.reduce(function(a, g){ return a + g.total; }, 0);
      caseHasMore = caseGroups.some(function(g){ return g.hasMore; });
      render();
      return true;
    }).catch(function(ex){
      group.loading = false;
      toast("加载更多失败：" + (ex.message || "网络异常"), "bad");
      render();
      return false;
    });
  }
  if(!caseHasMore || caseMoreLoading) return Promise.resolve(false);
  caseMoreLoading = true;
  var seq = loadSeq;
  var reqId = caseReqId;
  var btn = $("tcList").querySelector("[data-tc-more]");
  function restoreBtn(){
    var cur = $("tcList") ? $("tcList").querySelector("[data-tc-more]") : null;
    var target = cur || (btn && btn.isConnected ? btn : null);
    if(!target) return;
    target.disabled = false;
    target.textContent = "加载更多（已加载 " + cases.length + " / 共 " + caseTotal + " 条）";
  }
  if(btn){ btn.disabled = true; btn.textContent = "加载中…"; }
  return API.get("/api/test-cases", caseQueryParams(cases.length)).then(function(page){
    caseMoreLoading = false;
    if(seq !== loadSeq || caseReqId !== reqId || caseScopeAll) return false;
    var known = {};
    cases.forEach(function(c){ known[c.id] = 1; });
    (page.items || []).forEach(function(c){ if(!known[c.id]) cases.push(c); });
    caseTotal = page.total || caseTotal;
    caseHasMore = !!page.hasMore;
    render();
    return true;
  }).catch(function(ex){
    caseMoreLoading = false;
    if(seq === loadSeq) restoreBtn();
    toast("加载更多失败：" + (ex.message || "网络异常"), "bad");
    return false;
  });
}
/* 概览底部「加载更多项目」：只追加下一批项目，不重取已加载部分 */
function loadMoreProjects(){
  if(!caseScopeAll || caseAllProj || caseFilterCount() || caseAllMoreLoading) return Promise.resolve(false);
  var all = caseScopeVisibleProjects();
  var from = caseAllProjShown || 0;
  var batch = all.slice(from, from + CASE_ALL_PROJ_BATCH);
  if(!batch.length){ caseAllMoreProj = false; render(); return Promise.resolve(false); }
  caseAllMoreLoading = true;
  render();
  var seq = loadSeq;
  var reqs = batch.map(function(p){
    return API.get("/api/test-cases", caseQueryParams(0, p.id)).then(function(page){
      return { reqId: p.id, name: p.name, page: page || {} };
    }).catch(function(){
      return { reqId: p.id, name: p.name, page: null };
    });
  });
  return Promise.all(reqs).then(function(rs){
    caseAllMoreLoading = false;
    if(seq !== loadSeq || !caseScopeAll || caseAllProj){ render(); return false; }
    var known = {};
    caseGroups.forEach(function(g){ known[g.reqId] = 1; });
    rs.forEach(function(g){
      if(known[g.reqId]) return;
      var page = g.page || {};
      caseGroups.push({
        reqId: g.reqId, name: g.name,
        items: (page.items || []).slice(),
        total: page.total || 0,
        hasMore: !!page.hasMore,
        loading: false,
        error: !g.page
      });
      if(g.page && !caseFilterCount()) caseProjTotals[g.reqId] = page.total || 0;
    });
    caseAllProjShown = from + batch.length;
    caseAllMoreProj = all.length > caseAllProjShown;
    cases = [];
    caseGroups.forEach(function(g){ cases = cases.concat(g.items); });
    caseTotal = caseGroups.reduce(function(a, g){ return a + g.total; }, 0);
    caseHasMore = caseGroups.some(function(g){ return g.hasMore; });
    mergeCaseFacets(rs.map(function(g){ return g.page; }).filter(Boolean), true);
    render();
    return true;
  }).catch(function(ex){
    caseAllMoreLoading = false;
    toast("加载更多项目失败：" + (ex.message || "网络异常"), "bad");
    render();
    return false;
  });
}
/* ---------- 缺陷 tab ---------- */

/* 关闭口径：完成列且回归通过才算关闭。
   回归状态由后端随列流转维护：进入待测试/测试中=待回归，进入已完成=回归通过，退回待处理/进行中=回归失败；
   历史数据没有回归状态时按停在哪一列兜底。 */
function defectStatus(t){
  var reg = t.regressionStatus || "";
  var col = t.boardColumn || "";
  if(col === "done" && reg === "passed") return "closed";
  if(reg === "pending") return "verify";
  if(reg === "failed") return "todo";
  if(col === "done" || col === "test" || col === "testing") return "verify";
  if(col === "doing") return "fixing";
  return "todo";
}
function defectIsOpen(t){ return defectStatus(t) !== "closed"; }
function defectLinkedCases(t){ return defectLinks[t.id] || []; }
function defectVersionName(id){
  if(!id) return "";
  for(var i = 0; i < defectVersions.length; i++){
    if(defectVersions[i].id === id) return defectVersions[i].name || id;
  }
  return id;
}
function defectStatusHTML(st){
  var meta = DEFECT_STATUSES[st] || DEFECT_STATUSES.todo;
  return '<span class="tc-def-st is-' + meta.cls + '">' + meta.label + '</span>';
}
function defectOwnerList(){
  var seen = {}, list = [];
  defects.forEach(function(t){
    var name = t.owner || "";
    if(name && !seen[name]){ seen[name] = 1; list.push(name); }
  });
  list.sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
  return list;
}
function defectCatName(id){
  if(!id) return "未分类";
  return catNameById(id) || "已删除分类（原节点不存在）";
}
/* 提出人=建单账号（task.created_by_user_id，sql/124）：只在创建时写入，后续编辑 / 转派不改。
   姓名按空间成员缓存还原；账号已离开空间或缓存未就绪时给可辨识的兜底，不静默当成「未记录」。 */
function memberNameOf(userId){
  if(!userId) return "";
  if(rt.currentUser && rt.currentUser.id === userId){
    return rt.currentUser.displayName || rt.currentUser.username || "";
  }
  var list = rt.wsMembersCache || [];
  for(var i = 0; i < list.length; i++){
    if(list[i].userId === userId) return list[i].displayName || list[i].username || "";
  }
  return "";
}
function defectCreatorKey(t){ return (t && t.createdByUserId) || "__none"; }
function defectCreatorName(t){
  var id = t && t.createdByUserId;
  if(!id) return "";
  var name = memberNameOf(id);
  if(name) return name;
  return rt.wsMembersCache && rt.wsMembersCache.length ? "已离开成员" : "成员信息未加载";
}
/* 关系快筛：提出人按账号 ID 精确匹配；负责人优先 ownerUserId，历史数据没有 ID 时回落姓名 */
function defectSelfId(){ return (rt.currentUser && rt.currentUser.id) || ""; }
function defectSelfName(){
  var u = rt.currentUser;
  return (u && (u.displayName || u.username)) || "";
}
function defectCreatorIsMe(t){ return !!defectSelfId() && t.createdByUserId === defectSelfId(); }
function defectOwnerIsMe(t){
  var uid = defectSelfId();
  if(!uid) return false;
  if(t.ownerUserId) return t.ownerUserId === uid;
  return !!defectSelfName() && t.owner === defectSelfName();
}
/* 待我回归看验证人（测试负责人）；历史上未指派测试负责人的缺陷按提出人兜底 */
function defectTesterIsMe(t){
  var uid = defectSelfId();
  if(!uid) return false;
  if(t.testOwnerUserId) return t.testOwnerUserId === uid;
  if(t.testOwner) return !!defectSelfName() && t.testOwner === defectSelfName();
  return defectCreatorIsMe(t);
}
function defectRelMatch(t, rel){
  if(rel === "mine") return defectCreatorIsMe(t);
  if(rel === "assigned") return defectOwnerIsMe(t);
  if(rel === "verifyMine") return defectStatus(t) === "verify" && defectTesterIsMe(t);
  return true;
}
function defectGroupMeta(t, dim){
  if(dim === "project"){
    return { key: t.reqId || "__none", label: t.reqId ? defectProjectName(t.reqId) : "未归属项目" };
  }
  if(dim === "owner") return { key: t.owner || "__none", label: t.owner || "未指派" };
  if(dim === "creator"){
    return { key: defectCreatorKey(t), label: defectCreatorName(t) || "未记录" };
  }
  if(dim === "severity"){
    return { key: t.severity || "__none", label: t.severity ? (SEVERITY_LABELS[t.severity] || t.severity) : "未定" };
  }
  if(dim === "status"){
    var st = defectStatus(t);
    return { key: st, label: (DEFECT_STATUSES[st] || DEFECT_STATUSES.todo).label };
  }
  if(dim === "priority"){
    return { key: t.priority || "__none", label: t.priority ? priName(t.priority) : "未设置" };
  }
  if(dim === "version"){
    return { key: t.foundVersionId || "__none", label: t.foundVersionId ? (defectVersionName(t.foundVersionId) || "已删除版本") : "未填写" };
  }
  if(dim === "cat"){
    return { key: t.categoryId || "__none", label: defectCatName(t.categoryId) };
  }
  return { key: "__none", label: "全部" };
}
function defectGroupOrder(dim){
  if(dim === "severity"){
    var order = ["blocker", "critical", "major", "minor"];
    dictOptions("severity").forEach(function(o){ if(order.indexOf(o.value) < 0) order.push(o.value); });
    return order.concat(["__none"]);
  }
  if(dim === "status") return ["todo", "fixing", "verify", "closed"];
  if(dim === "priority") return PRIORITIES.concat(["__none"]);
  return null;
}
function defectSegments(list, dim){
  var map = {}, segs = [];
  list.forEach(function(t){
    var meta = defectGroupMeta(t, dim);
    var seg = map[meta.key];
    if(!seg){ seg = map[meta.key] = { key: meta.key, label: meta.label, rows: [] }; segs.push(seg); }
    seg.rows.push(t);
  });
  var order = defectGroupOrder(dim);
  segs.sort(function(a, b){
    if(order){
      var ia = order.indexOf(a.key), ib = order.indexOf(b.key);
      if(ia < 0) ia = order.length;
      if(ib < 0) ib = order.length;
      if(ia !== ib) return ia - ib;
    }
    return String(a.label).localeCompare(String(b.label), "zh-Hans-CN");
  });
  return segs;
}
function defectGrouped(list){
  var segs = defectSegments(list, defGroupBy);
  /* 二级分组在同一批已排序行内再切段，保证一级段内顺序与未分组时一致 */
  if(defGroupBy2){
    segs.forEach(function(seg){ seg.subs = defectSegments(seg.rows, defGroupBy2); });
  }
  return segs;
}
function defectMatches(t, skip){
  var st = defectStatus(t);
  if(skip !== "status"){
    if(defStatus === "open"){ if(st === "closed") return false; }
    else if(defStatus !== "all" && st !== defStatus) return false;
  }
  if(skip !== "severity" && defSeverity !== "all" && t.severity !== defSeverity) return false;
  if(skip !== "priority"){
    if(defPriority === "__none"){ if(t.priority) return false; }
    else if(defPriority !== "all" && t.priority !== defPriority) return false;
  }
  if(skip !== "owner"){
    if(defOwner === "__none"){ if(t.owner) return false; }
    else if(defOwner !== "all" && t.owner !== defOwner) return false;
  }
  if(skip !== "version"){
    if(defVersion === "__none"){ if(t.foundVersionId) return false; }
    else if(defVersion !== "all" && t.foundVersionId !== defVersion) return false;
  }
  if(skip !== "pub"){
    var isPub = taskPublished(t);
    if(defPub === "published" && !isPub) return false;
    if(defPub === "unpublished" && isPub) return false;
  }
  if(skip !== "cat"){
    if(defCat === "__none"){ if(t.categoryId) return false; }
    else if(defCat !== "all" && t.categoryId !== defCat) return false;
  }
  if(skip !== "tag"){
    if(defTag === "__none"){ if((t.tags || []).length) return false; }
    else if(defTag !== "all" && (t.tags || []).indexOf(defTag) === -1) return false;
  }
  if(skip !== "creator"){
    if(defCreator === "__none"){ if(t.createdByUserId) return false; }
    else if(defCreator !== "all" && t.createdByUserId !== defCreator) return false;
  }
  if(skip !== "rel" && defRel !== "all" && !defectRelMatch(t, defRel)) return false;
  var q = defSearch.trim().toLowerCase();
  if(skip !== "q" && q){
    var hay = [t.id, t.title, t.owner, t.environment, defectCatName(t.categoryId), defectCreatorName(t)]
      .concat(t.tags || [])
      .concat(defectLinkedCases(t).map(function(l){ return l.caseId + " " + l.caseTitle; }))
      .join(" ").toLowerCase();
    if(hay.indexOf(q) === -1) return false;
  }
  return true;
}
function defectFacet(skip){
  return defects.filter(function(t){ return defectMatches(t, skip); });
}
function facetOpt(value, label, count, current){
  if(!count && value !== current && value !== "all") return "";
  return '<option value="' + esc(value) + '">' + esc(label) + "（" + count + "）</option>";
}
function syncDefectFilters(){
  syncDefectProjectSel();
  var ownerCounts = {}, ownerList = [];
  defectFacet("owner").forEach(function(t){
    var name = t.owner || "__none";
    if(ownerCounts[name] === undefined){ ownerCounts[name] = 0; if(name !== "__none") ownerList.push(name); }
    ownerCounts[name]++;
  });
  ownerList.sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
  /* 已选值即使在当前组合下为 0 也要保留：补进候选并显示（0），避免应用视图后条件被静默清掉 */
  if(defOwner !== "all" && defOwner !== "__none" && ownerList.indexOf(defOwner) === -1
    && defects.some(function(t){ return t.owner === defOwner; })){
    ownerList.push(defOwner);
    ownerCounts[defOwner] = 0;
    ownerList.sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
  }
  var validOwner = defOwner === "all" || defOwner === "__none"
    || defects.some(function(t){ return t.owner === defOwner; });
  if(!validOwner) defOwner = "all";
  var ownerSel = $("tcDefOwner");
  if(ownerSel){
    ownerSel.innerHTML = facetOpt("all", "负责人：全部", defectFacet("owner").length, defOwner)
      + ownerList.map(function(o){ return facetOpt(o, o, ownerCounts[o] || 0, defOwner); }).join("")
      + facetOpt("__none", "未指派", ownerCounts.__none || 0, defOwner);
    ownerSel.value = defOwner;
  }
  var verCounts = {};
  defectFacet("version").forEach(function(t){
    var key = t.foundVersionId || "__none";
    verCounts[key] = (verCounts[key] || 0) + 1;
  });
  var validVer = defVersion === "all" || defVersion === "__none"
    || defectVersions.some(function(v){ return v.id === defVersion; });
  if(!validVer) defVersion = "all";
  var verSel = $("tcDefVersion");
  if(verSel){
    verSel.innerHTML = facetOpt("all", "发现版本：全部", defectFacet("version").length, defVersion)
      + defectVersions.map(function(v){
        var label = (!defReqId && v.projectName ? v.projectName + " · " : "") + (v.name || v.id);
        return facetOpt(v.id, label, verCounts[v.id] || 0, defVersion);
      }).join("")
      + facetOpt("__none", "未填写", verCounts.__none || 0, defVersion);
    verSel.value = defVersion;
  }
  var pubCounts = { published: 0, unpublished: 0 };
  defectFacet("pub").forEach(function(t){ pubCounts[taskPublished(t) ? "published" : "unpublished"]++; });
  var pubSel = $("tcDefPub");
  if(pubSel){
    pubSel.innerHTML = facetOpt("all", "发布：全部", defectFacet("pub").length, defPub)
      + facetOpt("published", "已发布", pubCounts.published, defPub)
      + facetOpt("unpublished", "未发布", pubCounts.unpublished, defPub);
    pubSel.value = defPub;
  }
  var priCounts = {};
  defectFacet("priority").forEach(function(t){
    var key = t.priority || "__none";
    priCounts[key] = (priCounts[key] || 0) + 1;
  });
  if(defPriority !== "all" && defPriority !== "__none" && PRIORITIES.indexOf(defPriority) === -1) defPriority = "all";
  var priSel = $("tcDefPriority");
  if(priSel){
    priSel.innerHTML = facetOpt("all", "优先级：全部", defectFacet("priority").length, defPriority)
      + PRIORITIES.map(function(p){ return facetOpt(p, p + " · " + priName(p), priCounts[p] || 0, defPriority); }).join("")
      + facetOpt("__none", "未设置", priCounts.__none || 0, defPriority);
    priSel.value = defPriority;
  }
  var sevCounts = {};
  defectFacet("severity").forEach(function(t){
    var key = t.severity || "__none";
    sevCounts[key] = (sevCounts[key] || 0) + 1;
  });
  var sevSel = $("tcDefSeverity");
  if(sevSel){
    var sevAll = defectFacet("severity").length;
    var sevList = dictOptions("severity");
    /* 候选被删除后，已保存的筛选值不再可选：回到「全部」，避免下拉空白却仍在过滤 */
    if(defSeverity !== "all" && defSeverity !== "__none"
      && !sevList.some(function(o){ return o.value === defSeverity; })) defSeverity = "all";
    var sevOpts = [["all", "严重度：全部", sevAll]]
      .concat(sevList.map(function(o){ return [o.value, o.label, sevCounts[o.value] || 0]; }))
      .concat([["__none", "未设置", sevCounts.__none || 0]]);
    sevSel.innerHTML = sevOpts.map(function(o){ return facetOpt(o[0], o[1], o[2], defSeverity); }).join("");
    sevSel.value = defSeverity;
  }
  var stCounts = { open: 0, all: 0, todo: 0, fixing: 0, verify: 0, closed: 0 };
  defectFacet("status").forEach(function(t){
    var st = defectStatus(t);
    stCounts.all++;
    if(st !== "closed") stCounts.open++;
    stCounts[st] = (stCounts[st] || 0) + 1;
  });
  var stSel = $("tcDefStatus");
  if(stSel){
    var stOpts = [["open", "状态：未关闭"], ["all", "全部状态"], ["todo", "待修复"], ["fixing", "修复中"], ["verify", "待回归"], ["closed", "已关闭"]];
    stSel.innerHTML = stOpts.map(function(o){
      return facetOpt(o[0], o[1], stCounts[o[0]] || 0, defStatus);
    }).join("");
    stSel.value = defStatus;
  }
  var catCounts = {};
  defectFacet("cat").forEach(function(t){
    var key = t.categoryId || "__none";
    catCounts[key] = (catCounts[key] || 0) + 1;
  });
  var catSel = $("tcDefCat");
  if(catSel){
    var catKeys = Object.keys(catCounts).filter(function(k){ return k !== "__none"; });
    if(defCat !== "all" && defCat !== "__none" && catKeys.indexOf(defCat) === -1
      && defects.some(function(t){ return t.categoryId === defCat; })){
      catKeys.push(defCat);
      catCounts[defCat] = 0;
    }
    catKeys.sort(function(a, b){ return defectCatName(a).localeCompare(defectCatName(b), "zh-Hans-CN"); });
    catSel.innerHTML = facetOpt("all", "分类：全部", defectFacet("cat").length, defCat)
      + catKeys.map(function(k){ return facetOpt(k, defectCatName(k), catCounts[k] || 0, defCat); }).join("")
      + facetOpt("__none", "未分类", catCounts.__none || 0, defCat);
    catSel.value = ["all", "__none"].indexOf(defCat) !== -1 || catKeys.indexOf(defCat) !== -1 ? defCat : "all";
    if(catSel.value !== defCat) defCat = "all";
  }
  var tagCounts = {}, tagList = [];
  defectFacet("tag").forEach(function(t){
    var tags = t.tags || [];
    if(!tags.length){ tagCounts.__none = (tagCounts.__none || 0) + 1; return; }
    tags.forEach(function(tag){
      if(tagCounts[tag] === undefined){ tagCounts[tag] = 0; tagList.push(tag); }
      tagCounts[tag]++;
    });
  });
  tagList.sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
  if(defTag !== "all" && defTag !== "__none" && tagList.indexOf(defTag) === -1
    && defects.some(function(t){ return (t.tags || []).indexOf(defTag) !== -1; })){
    tagList.push(defTag);
    tagCounts[defTag] = 0;
    tagList.sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
  }
  var tagSel = $("tcDefTag");
  if(tagSel){
    tagSel.innerHTML = facetOpt("all", "标签：全部", defectFacet("tag").length, defTag)
      + tagList.map(function(tag){ return facetOpt(tag, tag, tagCounts[tag] || 0, defTag); }).join("")
      + facetOpt("__none", "无标签", tagCounts.__none || 0, defTag);
    tagSel.value = ["all", "__none"].indexOf(defTag) !== -1 || tagList.indexOf(defTag) !== -1 ? defTag : "all";
    if(tagSel.value !== defTag) defTag = "all";
  }
  /* 提出人筛选按账号 ID 精确匹配；历史空值单列「未记录」 */
  var creatorCounts = {}, creatorList = [];
  defectFacet("creator").forEach(function(t){
    var key = defectCreatorKey(t);
    if(creatorCounts[key] === undefined){ creatorCounts[key] = 0; if(key !== "__none") creatorList.push(key); }
    creatorCounts[key]++;
  });
  creatorList.sort(function(a, b){ return defectCreatorName({ createdByUserId: a }).localeCompare(defectCreatorName({ createdByUserId: b }), "zh-Hans-CN"); });
  if(defCreator !== "all" && defCreator !== "__none" && creatorList.indexOf(defCreator) === -1
    && defects.some(function(t){ return t.createdByUserId === defCreator; })){
    creatorList.push(defCreator);
    creatorCounts[defCreator] = 0;
  }
  var validCreator = defCreator === "all" || defCreator === "__none"
    || defects.some(function(t){ return t.createdByUserId === defCreator; });
  if(!validCreator) defCreator = "all";
  var creatorSel = $("tcDefCreator");
  if(creatorSel){
    creatorSel.innerHTML = facetOpt("all", "提出人：全部", defectFacet("creator").length, defCreator)
      + creatorList.map(function(id){
        return facetOpt(id, defectCreatorName({ createdByUserId: id }) || id, creatorCounts[id] || 0, defCreator);
      }).join("")
      + facetOpt("__none", "未记录", creatorCounts.__none || 0, defCreator);
    creatorSel.value = defCreator;
    creatorSel.title = defCreator === "__none"
      ? "只显示没有创建日志的历史缺陷"
      : "按建单账号筛选；历史数据没有创建日志的归入「未记录」";
  }
  /* 分组是呈现方式而非筛选条件：单项目下不再单列「按项目」 */
  var groupSel = $("tcDefGroupBy");
  var group2Sel = $("tcDefGroupBy2");
  var groupDims = DEFECT_GROUP_DIMS.filter(function(d){ return d[0] !== "project" || !defReqId; });
  if(defGroupBy === "project" && defReqId) defGroupBy = "";
  if(!defGroupBy) defGroupBy2 = "";
  if(defGroupBy2 && (defGroupBy2 === defGroupBy || !groupDims.some(function(d){ return d[0] === defGroupBy2; }))) defGroupBy2 = "";
  if(groupSel){
    var sig = groupDims.map(function(d){ return d[0]; }).join("|");
    if(groupSel.dataset.dims !== sig){
      groupSel.innerHTML = groupDims.map(function(d){
        return '<option value="' + d[0] + '">' + esc(d[0] ? d[1].replace(/^按/, "") : d[1]) + '</option>';
      }).join("");
      groupSel.dataset.dims = sig;
    }
    groupSel.value = defGroupBy;
    UI.markFiltered(groupSel, !!defGroupBy);
    groupSel.title = defGroupBy
      ? "当前按「" + defectGroupLabel(defGroupBy) + "」分段：点段头折叠 / 展开"
      : "按维度分段显示缺陷；分组只改呈现，不改筛选与数据";
  }
  if(group2Sel){
    group2Sel.hidden = !defGroupBy;
    if(!defGroupBy){
      group2Sel.innerHTML = "";
      group2Sel.dataset.dims2 = "";
      group2Sel.value = "";
    }else{
      var subDims = groupDims.filter(function(d){ return d[0] && d[0] !== defGroupBy; });
      var sig2 = defGroupBy + "|" + subDims.map(function(d){ return d[0]; }).join("|");
      if(group2Sel.dataset.dims2 !== sig2){
        group2Sel.innerHTML = '<option value="">不再分组</option>' + subDims.map(function(d){
          return '<option value="' + d[0] + '">再按' + esc(d[1].replace(/^按/, "")) + '</option>';
        }).join("");
        group2Sel.dataset.dims2 = sig2;
      }
      group2Sel.value = defGroupBy2;
      UI.markFiltered(group2Sel, !!defGroupBy2);
      group2Sel.title = defGroupBy2
        ? "主分组「" + defectGroupLabel(defGroupBy) + "」内再按「" + defectGroupLabel(defGroupBy2) + "」分段：最多两级"
        : "在主分组内再切一层；二级段头同样可折叠";
    }
  }
  var groupsWrap = $("tcDefGroups");
  if(groupsWrap) groupsWrap.classList.toggle("is-active", !!defGroupBy);
  /* 搜索范围跟随项目口径：缺陷默认汇总全部项目 */
  var defSearchEl = $("tcDefSearch");
  if(defSearchEl){
    defSearchEl.placeholder = defReqId ? "搜索本项目缺陷…" : "搜索全部项目缺陷…";
    defSearchEl.title = defReqId
      ? "在所选项目内搜索缺陷 / 编号 / 用例 / 分类 / 标签 / 提出人"
      : "在全部项目中搜索缺陷 / 编号 / 用例 / 分类 / 标签 / 提出人";
    defSearchEl.setAttribute("aria-label", defReqId ? "在所选项目内搜索缺陷" : "在全部项目中搜索缺陷");
  }
  /* 「未关闭」是缺陷页默认口径，算中性；其余偏离默认才高亮 */
  UI.markFiltered($("tcDefReq"), !defReqId);
  UI.markFiltered($("tcDefSeverity"), defSeverity === "all");
  UI.markFiltered($("tcDefPriority"), defPriority === "all");
  UI.markFiltered($("tcDefStatus"), defStatus === "open");
  UI.markFiltered($("tcDefOwner"), defOwner === "all");
  UI.markFiltered($("tcDefVersion"), defVersion === "all");
  UI.markFiltered($("tcDefPub"), defPub === "all");
  UI.markFiltered($("tcDefCat"), defCat === "all");
  UI.markFiltered($("tcDefTag"), defTag === "all");
  UI.markFiltered($("tcDefCreator"), defCreator === "all");
  var activeN = (defReqId ? 1 : 0) + (defSeverity !== "all" ? 1 : 0) + (defPriority !== "all" ? 1 : 0)
    + (defStatus !== "open" ? 1 : 0) + (defOwner !== "all" ? 1 : 0) + (defVersion !== "all" ? 1 : 0)
    + (defPub !== "all" ? 1 : 0) + (defCat !== "all" ? 1 : 0) + (defTag !== "all" ? 1 : 0)
    + (defCreator !== "all" ? 1 : 0) + (defSearch ? 1 : 0);
  var badge = $("tcDefFilterCount");
  if(badge){
    badge.hidden = !activeN;
    badge.textContent = activeN;
  }
  var hiddenN = (defSeverity !== "all" ? 1 : 0) + (defVersion !== "all" ? 1 : 0)
    + (defPub !== "all" ? 1 : 0) + (defCat !== "all" ? 1 : 0) + (defTag !== "all" ? 1 : 0)
    + (defCreator !== "all" ? 1 : 0);
  var moreBadge = $("tcDefMoreCount");
  if(moreBadge){
    moreBadge.hidden = !hiddenN;
    moreBadge.textContent = hiddenN;
  }
  UI.markFiltered($("tcDefMoreBtn"), hiddenN > 0);
}
var DEFECT_STATUS_RANK = { todo: 0, fixing: 1, verify: 2, closed: 3 };
function defectSevRank(t){
  return t.severity ? severityRank(t.severity) : 99;
}
function defectSortCompare(a, b){
  var d = 0;
  if(defSort === "priority"){
    var ia = PRIORITIES.indexOf(a.priority), ib = PRIORITIES.indexOf(b.priority);
    d = (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib);
  }else if(defSort === "status"){
    d = (DEFECT_STATUS_RANK[defectStatus(a)] || 0) - (DEFECT_STATUS_RANK[defectStatus(b)] || 0);
  }else if(defSort === "version"){
    var va = a.foundVersionId ? (defectVersionName(a.foundVersionId) || "已删除版本") : "\uffff未填写";
    var vb = b.foundVersionId ? (defectVersionName(b.foundVersionId) || "已删除版本") : "\uffff未填写";
    d = String(va).localeCompare(String(vb), "zh-Hans-CN");
  }else if(defSort === "updated"){
    d = String(a.updatedAt || "").localeCompare(String(b.updatedAt || ""));
  }else{
    d = defectSevRank(a) - defectSevRank(b);
  }
  if(d) return defSortDir === "desc" ? -d : d;
  /* 同值时保持原默认口径：严重度在前，再按更新时间倒序 */
  var rs = defectSevRank(a) - defectSevRank(b);
  if(rs) return rs;
  return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
}
function filteredDefects(){
  var list = defects.filter(function(t){ return defectMatches(t, null); });
  return list.sort(defectSortCompare);
}
/* 统计条与列表同口径：条数、待回归、本周新增与严重度分布都取当前筛选结果。
   平均修复只能取已关闭样本：按当前筛选（跳过状态）的已关闭缺陷计算，默认「未关闭」视图也能显示 */
function defectStatsHTML(rows){
  var list = rows || filteredDefects();
  var verify = list.filter(function(t){ return defectStatus(t) === "verify"; });
  var weekStart = new Date();
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  var weekStartTs = weekStart.getTime();
  var week = list.filter(function(t){
    var ts = t.createdAt ? new Date(t.createdAt).getTime() : 0;
    return ts >= weekStartTs;
  });
  var fixDays = defects.filter(function(t){
    return defectStatus(t) === "closed" && defectMatches(t, "status");
  }).map(defectFixDays).filter(function(d){ return d !== null; });
  var avgFix = fixDays.length
    ? (fixDays.reduce(function(a, b){ return a + b; }, 0) / fixDays.length).toFixed(1) + " 天"
    : "—";
  var sevDict = dictOptions("severity");
  var counts = { none: 0 };
  sevDict.forEach(function(o){ counts[o.value] = 0; });
  /* 未定也计数：图例各项要能加回「共 X 条」，否则会少一条对不上账 */
  list.forEach(function(t){ if(counts[t.severity] !== undefined) counts[t.severity]++; else counts.none++; });
  var sevList = sevDict.map(function(o){ return [o.value, o.label, SEVERITY_LABELS[o.value] ? o.value : "custom"]; });
  if(counts.none) sevList.push(["none", "未定", "none"]);
  var sev = sevList.map(function(p){
    return '<span><i class="sev-dot ' + p[2] + '"></i>' + esc(p[1]) + ' <b>' + counts[p[0]] + '</b></span>';
  }).join("");
  /* 原型 testbar：标题 + 条数口径在左，严重度分布靠右，解释收进表头 ? */
  return '<span class="tc-def-bar-title">' + (defStatus === "open" ? "未关闭缺陷" : "缺陷") + '</span>'
    + '<span class="tc-def-bar-sub">共 ' + list.length + ' 条'
    + (defStatus === "open" ? ' · 默认不含已关闭' : (defStatus === "all" ? ' · 含已关闭' : ''))
    + ' · 待回归 ' + verify.length + ' · 本周新增 ' + week.length
    + ' · <span title="平均修复按当前筛选条件（不限状态）的已关闭缺陷计算">平均修复 ' + avgFix + '</span></span>'
    + '<span class="tc-def-sev">' + sev + '</span>'
    + '<button class="tc-def-metrics-btn" type="button" data-tc-def-metrics aria-expanded="' + (defMetricsOpen ? "true" : "false") + '"'
    + ' title="按当前项目范围查看缺陷严重度、状态、发现版本与重开统计">' + (defMetricsOpen ? "收起度量" : "缺陷度量") + '</button>'
    + '<span class="tc-def-bar-hint">严重度=影响范围；优先级=处理顺序</span>';
}
/* 缺陷专项度量面板：口径固定为「当前项目范围全部缺陷」，不受列表筛选影响，避免把筛选当成度量口径 */
function defectFixDays(t){
  if(!t || !t.createdAt || !t.completedAt) return null;
  var d = (new Date(t.completedAt).getTime() - new Date(t.createdAt).getTime()) / 86400000;
  return isFinite(d) && d >= 0 ? d : null;
}
function defectMetricBar(rows){
  var max = rows.reduce(function(m, r){ return Math.max(m, r.count || 0); }, 0) || 1;
  return rows.map(function(r){
    var pct = Math.round((r.count || 0) * 100 / max);
    return '<div class="tc-dm-row"><span class="tc-dm-label" title="' + esc(r.label) + '">' + esc(r.label) + '</span>'
      + '<span class="tc-dm-track"><i class="' + (r.cls || "") + '" style="width:' + pct + '%"></i></span>'
      + '<b class="tc-dm-n">' + (r.count || 0) + '</b></div>';
  }).join("");
}
/* 周一为起点的一周刻度，用于趋势与燃尽按周归档 */
function defectWeekStart(ts){
  var d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
function defectTrendSeries(){
  var WEEK = 7 * 86400000;
  var thisWeek = defectWeekStart(Date.now());
  var spans = [];
  for(var i = 7; i >= 0; i--){
    var start = thisWeek - i * WEEK;
    var d = new Date(start);
    spans.push({ start: start, end: start + WEEK, label: (d.getMonth() + 1) + "/" + d.getDate(), created: 0, closed: 0, open: 0 });
  }
  defects.forEach(function(t){
    var ct = t.createdAt ? new Date(t.createdAt).getTime() : 0;
    var dt = t.completedAt ? new Date(t.completedAt).getTime() : 0;
    spans.forEach(function(s){
      if(ct >= s.start && ct < s.end) s.created++;
      if(dt && dt >= s.start && dt < s.end) s.closed++;
    });
  });
  /* 燃尽：每周末的未关闭存量 = 截至该周末已创建 - 已完成 */
  spans.forEach(function(s){
    var open = 0;
    defects.forEach(function(t){
      var ct = t.createdAt ? new Date(t.createdAt).getTime() : 0;
      var dt = t.completedAt ? new Date(t.completedAt).getTime() : 0;
      if(ct && ct < s.end) open++;
      if(dt && dt < s.end) open--;
    });
    s.open = Math.max(0, open);
  });
  return spans;
}
function defectTrendBars(spans){
  var max = spans.reduce(function(m, s){ return Math.max(m, s.created, s.closed); }, 0) || 1;
  var bars = spans.map(function(s){
    var hn = s.created ? Math.max(Math.round(s.created * 100 / max), 4) : 0;
    var hc = s.closed ? Math.max(Math.round(s.closed * 100 / max), 4) : 0;
    return '<div class="tc-dm-wk" title="' + esc(s.label + " 周：新增 " + s.created + " / 关闭 " + s.closed + " / 未关闭 " + s.open) + '">'
      + '<div class="tc-dm-bars"><i class="new" style="height:' + hn + '%"></i><i class="closed" style="height:' + hc + '%"></i></div>'
      + '<span>' + esc(s.label) + '</span></div>';
  }).join("");
  return '<div class="tc-dm-legend"><span><i class="lg new"></i>新增</span><span><i class="lg closed"></i>关闭</span>'
    + '<span class="tc-dm-legend-hint">近 8 周，悬停看明细</span></div>'
    + '<div class="tc-dm-weeks">' + bars + '</div>';
}
function defectBurnHTML(spans){
  var max = spans.reduce(function(m, s){ return Math.max(m, s.open); }, 0) || 1;
  var n = spans.length;
  /* 折线顶部留白：右上角「当前未关闭」标注固定在卡片顶部，线贴顶时会与文字重叠 */
  var plotTop = 34, plotBottom = 96;
  var pts = spans.map(function(s, i){
    var x = n > 1 ? (i * 100 / (n - 1)) : 50;
    var y = plotBottom - (s.open * (plotBottom - plotTop) / max);
    return x.toFixed(1) + "," + y.toFixed(1);
  });
  var area = "0,100 " + pts.join(" ") + " 100,100";
  var last = spans.length ? spans[spans.length - 1].open : 0;
  var first = spans.length ? spans[0].open : 0;
  var delta = last - first;
  var trendText = delta > 0 ? ("较 8 周前 +" + delta) : (delta < 0 ? ("较 8 周前 " + delta) : "与 8 周前持平");
  return '<div class="tc-dm-burnwrap"><span class="tc-dm-burnval">当前未关闭 <b>' + last + '</b> · ' + esc(trendText) + '</span>'
    + '<svg class="tc-dm-burn" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'
    + '<polygon points="' + area + '"></polygon>'
    + '<polyline points="' + pts.join(" ") + '"></polyline></svg></div>';
}
function defectMetricsHTML(){
  var all = defects;
  var open = all.filter(defectIsOpen);
  var closed = all.filter(function(t){ return defectStatus(t) === "closed"; });
  var verify = open.filter(function(t){ return defectStatus(t) === "verify"; });
  var now = new Date();
  var monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  var monthNew = all.filter(function(t){
    var ts = t.createdAt ? new Date(t.createdAt).getTime() : 0;
    return ts >= monthStart;
  }).length;
  var fixDays = closed.map(defectFixDays).filter(function(d){ return d !== null; });
  var avgFix = fixDays.length
    ? (fixDays.reduce(function(a, b){ return a + b; }, 0) / fixDays.length).toFixed(1) + " 天" : "—";
  var closeRate = all.length ? Math.round(closed.length * 100 / all.length) : 0;
  var reopenIds = Object.keys(defReopen.map).filter(function(id){ return defReopen.map[id] > 0; });
  var reopenEvents = reopenIds.reduce(function(a, id){ return a + defReopen.map[id]; }, 0);
  var reopenVal = defMetricsOpen && defReopen.loading ? "…"
    : defReopen.failed ? "—" : reopenEvents;
  var reopenFoot = defReopen.failed ? "加载失败，稍后重试"
    : reopenIds.length ? ("涉及 " + reopenIds.length + " 个缺陷") : "没有重开记录";
  function kpi(k, v, f, cls){
    return '<div class="tc-dm-kpi' + (cls ? " " + cls : "") + '"><span class="k">' + k + '</span>'
      + '<span class="v">' + v + '</span><span class="f">' + f + '</span></div>';
  }
  var kpis = '<div class="tc-dm-kpis">'
    + kpi("未关闭", open.length, "待回归 " + verify.length)
    + kpi("本月新增", monthNew, "自然月内提报", monthNew ? "warn" : "")
    + kpi("平均修复", avgFix, fixDays.length ? (fixDays.length + " 个已关闭样本") : "暂无已关闭样本")
    + kpi("重开次数", reopenVal, reopenFoot, reopenEvents ? "bad" : "")
    + kpi("关闭率", closeRate + '<small>%</small>', closed.length + " / " + all.length + " 已关闭")
    + '</div>';
  var sevRows = dictOptions("severity").map(function(o){
    var n = open.filter(function(t){ return (t.severity || "__none") === o.value; }).length;
    return { label: o.label, count: n, cls: "sev-" + (SEVERITY_LABELS[o.value] ? o.value : "custom") };
  }).concat([{
    label: "未定",
    count: open.filter(function(t){ return !t.severity; }).length,
    cls: "sev-__none"
  }]);
  var stRows = ["todo", "fixing", "verify", "closed"].map(function(key){
    return { label: DEFECT_STATUSES[key].label, count: all.filter(function(t){ return defectStatus(t) === key; }).length,
      cls: "st-" + key };
  });
  var verCounts = {};
  open.forEach(function(t){ var key = t.foundVersionId || "__none"; verCounts[key] = (verCounts[key] || 0) + 1; });
  var verRows = Object.keys(verCounts).map(function(key){
    return { label: key === "__none" ? "未填写" : defectVersionName(key), count: verCounts[key], cls: "" };
  }).sort(function(a, b){ return b.count - a.count; }).slice(0, 6);
  if(!verRows.length) verRows = [{ label: "没有未关闭缺陷", count: 0, cls: "" }];
  var reopenedList = reopenIds.map(function(id){
    var t = defects.filter(function(x){ return x.id === id; })[0];
    return t ? { t: t, n: defReopen.map[id] } : null;
  }).filter(Boolean).sort(function(a, b){ return b.n - a.n; }).slice(0, 3);
  var reopenedHTML = reopenedList.length
    ? '<div class="tc-dm-reopen"><span class="tc-dm-sub">重开最多</span>'
      + reopenedList.map(function(r){
        return '<button class="tc-dm-reopen-item" type="button" data-tc-defect="' + esc(r.t.id) + '"'
          + ' title="' + esc(r.t.title) + '">' + esc(cut(r.t.title || r.t.id, 18))
          + '<b>' + r.n + ' 次</b></button>';
      }).join("") + '</div>'
    : "";
  var trendSpans = defectTrendSeries();
  return '<div class="tc-dm-head"><b>缺陷度量</b><span>' + defectScopeName() + ' · 全部缺陷（不受筛选影响）</span></div>'
    + kpis
    + '<div class="tc-dm-grid">'
    + '<div class="tc-dm-card"><h4>严重度（未关闭）</h4>' + defectMetricBar(sevRows) + '</div>'
    + '<div class="tc-dm-card"><h4>状态分布</h4>' + defectMetricBar(stRows) + '</div>'
    + '<div class="tc-dm-card"><h4>发现版本（未关闭）</h4>' + defectMetricBar(verRows) + '</div>'
    + '</div>'
    + '<div class="tc-dm-grid tc-dm-trend">'
    + '<div class="tc-dm-card"><h4>缺陷趋势（近 8 周）</h4>' + defectTrendBars(trendSpans) + '</div>'
    + '<div class="tc-dm-card"><h4>燃尽（未关闭存量）</h4>' + defectBurnHTML(trendSpans) + '</div>'
    + '</div>'
    + reopenedHTML
    + '<p class="foot-note">口径：未关闭=待修复 / 修复中 / 待回归；关闭需进入完成列且回归通过。平均修复只取有创建与完成时间的已关闭缺陷；重开次数来自关闭后回到非完成列的移动记录。趋势按创建 / 完成时间归入自然周（周一为起点），燃尽按各周末的未关闭存量还原，均取当前项目范围全部缺陷、不受列表筛选影响。</p>';
}
function renderDefectMetrics(){
  var box = $("tcDefMetrics");
  if(!box) return;
  box.hidden = !defMetricsOpen;
  if(!defMetricsOpen){ box.innerHTML = ""; return; }
  box.innerHTML = defects.length ? defectMetricsHTML()
    : '<p class="tc-dm-empty">当前范围还没有缺陷，度量暂无可统计的数据。</p>';
}
function loadDefectReopenCounts(){
  if(!defMetricsOpen || !defects.length) return Promise.resolve();
  var key = defectScopeKey();
  if(defReopen.key === key && !defReopen.failed) return Promise.resolve();
  if(defReopen.loading) return Promise.resolve();
  var ids = defectScopeReqIds();
  defReopen = { key: key, loading: true, failed: false, map: {} };
  renderDefectMetrics();
  return API.get("/api/tasks/defect-reopen-counts", { reqIds: ids }).then(function(rows){
    if(defReopen.key !== key) return;
    var map = {};
    (rows || []).forEach(function(r){ if(r && r.taskId) map[r.taskId] = r.reopenCount || 0; });
    defReopen = { key: key, loading: false, failed: false, map: map };
    renderDefectMetrics();
  }).catch(function(){
    if(defReopen.key !== key) return;
    defReopen = { key: key, loading: false, failed: true, map: {} };
    renderDefectMetrics();
  });
}
function toggleDefectMetrics(){
  defMetricsOpen = !defMetricsOpen;
  renderDefects();
  if(defMetricsOpen) loadDefectReopenCounts();
}
function defectRowHTML(t, no){
  var st = defectStatus(t);
  var cases = defectLinkedCases(t);
  var first = cases[0];
  var caseHTML = first
    ? '<span class="tc-def-case-wrap">'
      + '<button class="tc-def-case" type="button" data-tc-def-case="' + esc(first.caseId) + '" data-tc-def-case-req="' + esc(first.reqId || "") + '" title="'
      + esc("打开来源用例：" + cases.map(function(l){ return (caseNoText(l) ? caseNoText(l) + " " : "") + l.caseTitle; }).join("；")) + '">'
      + esc((caseNoText(first) ? caseNoText(first) + " " : "") + cut(first.caseTitle, 16)) + '</button>'
      + (cases.length > 1 ? '<span class="tc-def-case-more" title="另有 ' + (cases.length - 1) + ' 条来源用例，打开缺陷查看全部">+' + (cases.length - 1) + '</span>' : "")
      + '</span>'
    : '<span class="tc-def-none">—</span>';
  var ownerHTML = t.owner
    ? '<span class="tc-def-owner">' + avatarHTML(t.owner) + '<span>' + esc(t.owner) + '</span></span>'
    : '<span class="tc-def-none">未指派</span>';
  var verHTML = t.foundVersionId
    ? '<span class="tc-def-ver">' + esc(cut(defectVersionName(t.foundVersionId), 14)) + '</span>'
    : '<span class="tc-def-none">未填</span>';
  var sevHTML = t.severity ? severityBadgeHTML(t.severity) : '<span class="mini-tag mute">未定</span>';
  var priHTML = t.priority
    ? '<span class="tc-def-pri" title="优先级：' + esc(priName(t.priority)) + '">' + priTagHTML(t.priority) + '</span>'
    : '<span class="tc-def-none">—</span>';
  var statusHTML = defectStatusHTML(st);
  /* 行内直改：与工作项列表同口径；状态按看板列流转，回归字段仍由服务端随列维护
     可测试档位只放开状态（回归动作），优先级 / 负责人仍需工作项编辑权 */
  var defWritable = canEditTask(t);
  if(defWritable || canActDefectTest(t)){
    var caret = icon("caretDown", 11);
    statusHTML = '<button class="tc-def-inline tc-def-stbtn" type="button" data-row-status="' + esc(t.id) + '"' +
      ' aria-haspopup="menu" aria-expanded="false" aria-label="状态：' + esc(DEFECT_STATUSES[st].label) + '，点击修改"' +
      ' title="点击改状态（按看板列流转）">' + statusHTML + caret + '</button>';
  }
  if(defWritable){
    var caretW = icon("caretDown", 11);
    priHTML = '<button class="tc-def-inline" type="button" data-row-pri="' + esc(t.id) + '"' +
      ' aria-haspopup="menu" aria-expanded="false" aria-label="优先级：' + esc(priName(t.priority || "P2")) + '，点击修改"' +
      ' title="点击改优先级">' + priHTML + caretW + '</button>';
    ownerHTML = '<button class="tc-def-inline tc-def-owner-btn" type="button" data-row-owner="' + esc(t.id) + '"' +
      ' aria-haspopup="menu" aria-expanded="false" aria-label="负责人：' + esc(t.owner || "未指派") + '，点击修改"' +
      ' title="点击改负责人">' +
      (t.owner
        ? avatarHTML(t.owner) + '<span class="tc-def-owner-name">' + esc(t.owner) + '</span>'
        : '<span class="tc-def-none">未指派</span>') +
      caretW + '</button>';
  }
  var projHTML = defReqId ? ""
    : '<span class="tc-def-proj" title="' + esc(defectProjectName(t.reqId)) + '">'
      + esc(cut(defectProjectName(t.reqId), 18)) + '</span>';
  var creatorName = defectCreatorName(t);
  var creatorHTML = creatorName
    ? '<span class="tc-def-creator" title="' + esc("提出人：" + creatorName + (t.createdByUserId ? "（" + t.createdByUserId + "）" : "")) + '">'
      + avatarHTML(creatorName) + '<span>' + esc(creatorName) + '</span></span>'
    : '<span class="tc-def-none" title="历史数据没有创建日志，不按负责人推断">未记录</span>';
  var noHTML = (no || "");
  if(defBatchMode){
    noHTML = canEditTask(t)
      ? '<input type="checkbox" class="cbx" data-def-check="' + esc(t.id) + '"' + (defBatch[t.id] ? " checked" : "")
        + ' aria-label="选择缺陷：' + esc(t.title || t.id) + '" />'
      : '<span class="tc-def-no-x" title="没有该项目的编辑权限">—</span>';
  }
  return '<div class="tc-def-row" role="button" tabindex="0" data-tc-defect="' + esc(t.id) + '" aria-label="打开缺陷：' + esc(t.title) + '">'
    + '<div class="tc-def-no"' + (defBatchMode ? "" : ' aria-hidden="true"') + ' title="当前列表序号，随筛选和排序变化">' + noHTML + '</div>'
    + '<div>' + sevHTML + '</div>'
    + '<div>' + priHTML + '</div>'
    + '<div class="tc-def-main">'
    +   '<div class="tc-def-title" title="' + esc(t.title || "（无标题）") + '">' + esc(t.title || "（无标题）") + '</div>'
    +   '<div class="tc-def-sub">' + projHTML + '<span class="tc-def-id">' + esc(t.id) + '</span>'
    +     '<span>' + esc(cases.length ? "测试发现" : "手工创建") + '</span>' + taskPublicationHTML(t) + '</div>'
    + '</div>'
    + '<div>' + statusHTML + '</div>'
    + '<div>' + ownerHTML + '</div>'
    + '<div>' + creatorHTML + '</div>'
    + '<div>' + verHTML + '</div>'
    + '<div>' + caseHTML + '</div>'
    + '<div class="tc-def-upd">' + esc(t.updatedAt ? fmtTs(t.updatedAt) : "—") + '</div>'
    + '</div>';
}
function paintDefectBadge(){
  var show = (rt.reqList || []).length > 0
    && defectBadgeReqId === defectScopeKey() && defectOpenCount > 0;
  var badge = $("tcDefectCount");
  if(badge){
    badge.textContent = defectOpenCount;
    badge.hidden = !show;
  }
  var sub = document.querySelector('#subNav [data-sub-tab="defects"]');
  if(!sub) return;
  var b = sub.querySelector(".tc-tabcount");
  if(!b){
    b = document.createElement("span");
    b.className = "tc-tabcount";
    sub.appendChild(b);
  }
  b.textContent = defectOpenCount;
  b.hidden = !show;
}
/* 关系快筛的计数按「当前其他筛选」算：切到某一关系时，其余 chip 的数字仍可对比 */
function renderDefectQuick(){
  var box = $("tcDefQuick");
  if(!box) return;
  if(!defects.length || !defectScopeProjects().length){
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  var base = defectFacet("rel");
  var counts = { all: base.length };
  DEFECT_REL_DIMS.forEach(function(d){
    if(d[0] !== "all") counts[d[0]] = base.filter(function(t){ return defectRelMatch(t, d[0]); }).length;
  });
  box.innerHTML = '<span class="tc-def-quick-label">只看</span>' + DEFECT_REL_DIMS.map(function(d){
    return '<button class="chip" type="button" data-def-rel="' + d[0] + '" aria-pressed="' + (defRel === d[0] ? "true" : "false") + '" title="'
      + esc(DEFECT_REL_TIPS[d[0]] || "") + '">' + esc(d[1]) + '<span class="n">' + (counts[d[0]] || 0) + '</span></button>';
  }).join("");
  box.hidden = false;
}
function syncDefectSortUI(){
  document.querySelectorAll("#tcDefHead [data-def-sort]").forEach(function(btn){
    var key = btn.getAttribute("data-def-sort");
    var meta = DEFECT_SORTS[key];
    if(!meta) return;
    var on = key === defSort;
    btn.classList.toggle("on", on);
    var arrow = btn.querySelector(".tc-def-sort-arrow");
    if(arrow) arrow.textContent = on ? (defSortDir === "asc" ? "↑" : "↓") : "";
    var label = "按" + meta.label + "排序" + (on
      ? (defSortDir === "asc" ? "：当前升序，点击切换降序" : "：当前降序，点击切换升序")
      : "");
    btn.setAttribute("aria-label", label);
    btn.title = label;
  });
}
/* 缺陷导出：与列表同一份筛选与排序口径，导出全部命中行（不受「加载更多」截断影响） */
function exportDefectCsv(list){
  list = list || filteredDefects();
  if(!list.length){ toast("当前筛选没有可导出的缺陷", "warn"); return; }
  var rows = [["编号", "标题", "严重度", "优先级", "状态", "负责人", "提出人", "项目", "发现版本", "分类", "标签", "关联用例", "创建时间", "更新时间"]];
  list.forEach(function(t){
    var st = DEFECT_STATUSES[defectStatus(t)] || DEFECT_STATUSES.todo;
    rows.push([
      t.id || "",
      t.title || "",
      t.severity ? (SEVERITY_LABELS[t.severity] || t.severity) : "未定",
      t.priority ? (t.priority + " · " + priName(t.priority)) : "未设置",
      st.label,
      t.owner || "未指派",
      defectCreatorName(t) || "未记录",
      defectProjectName(t.reqId),
      t.foundVersionId ? (defectVersionName(t.foundVersionId) || "已删除版本") : "未填写",
      t.categoryId ? defectCatName(t.categoryId) : "未分类",
      (t.tags || []).join(" / "),
      defectLinkedCases(t).map(function(l){
        return (caseNoText(l) ? caseNoText(l) + " " : "") + (l.caseTitle || "");
      }).join("；"),
      t.createdAt ? fmtTs(t.createdAt) : "",
      t.updatedAt ? fmtTs(t.updatedAt) : ""
    ]);
  });
  downloadCsv("缺陷-" + (defectScopeName() || "全部项目") + ".csv", rows);
  toast("已导出 " + list.length + " 条缺陷 CSV", "fs");
}
/* ---------- 缺陷批量：勾选后统一改负责人 / 优先级 / 状态，或导出所选 ---------- */
function defBatchIds(){
  return Object.keys(defBatch).filter(function(id){ return defBatch[id]; });
}
function defBatchRows(){
  var map = {};
  defects.forEach(function(t){ map[t.id] = t; });
  return defBatchIds().map(function(id){ return map[id]; }).filter(Boolean);
}
function defBatchEditableRows(){
  return defBatchRows().filter(canEditTask);
}
function syncDefBatchBar(){
  var pane = $("tcDefects"), bar = $("tcDefBatchBar"), head = $("tcDefHead"), btn = $("tcDefBatch");
  if(pane) pane.classList.toggle("is-batch", defBatchMode);
  if(btn){
    btn.classList.toggle("on", defBatchMode);
    btn.setAttribute("aria-pressed", defBatchMode ? "true" : "false");
    btn.textContent = defBatchMode ? "退出批量" : "批量";
  }
  if(head){
    var first = head.firstElementChild;
    if(first){
      if(defBatchMode){
        var all = defEditablesForBatch();
        var selN = defBatchEditableRows().length;
        first.innerHTML = '<input type="checkbox" class="cbx" id="tcDefCheckAll" aria-label="全选当前筛选的可编辑缺陷"'
          + (all.length && selN >= all.length ? " checked" : "") + (all.length ? "" : " disabled") + ' />';
        first.title = "全选当前筛选的可编辑缺陷";
      }else if(first.querySelector("#tcDefCheckAll")){
        first.textContent = "序号";
        first.className = "ta-r";
        first.removeAttribute("title");
      }
    }
  }
  if(!bar) return;
  bar.hidden = !defBatchMode;
  if(!defBatchMode) return;
  var n = defBatchIds().length;
  bar.innerHTML = '<span class="plan-bulk-count">已选 <b>' + n + '</b> 条</span>'
    + '<button class="btn sm soft" type="button" data-def-batch-edit' + (n ? "" : " disabled") + '>改负责人 / 优先级</button>'
    + '<button class="btn sm ghost" type="button" data-def-batch-status' + (n ? "" : " disabled") + '>改状态</button>'
    + '<button class="btn sm ghost" type="button" data-def-batch-ai data-ai-cap="defect.assign"' + (n ? "" : " disabled")
      + ' title="为所选缺陷推荐处理人候选（关联需求评审人/创建人、同模块历史指派），确认后逐条改负责人；不可用时置灰">✦ AI 改派</button>'
    + '<button class="btn sm ghost" type="button" data-def-batch-export' + (n ? "" : " disabled") + '>导出所选</button>'
    + '<span class="sp"></span>'
    + '<button class="btn sm ghost" type="button" data-def-batch-clear' + (n ? "" : " disabled") + '>取消选择</button>'
    + '<span class="plan-bulk-hint">逐项校验权限，无权限的行会跳过</span>';
  if(bar.querySelector("[data-def-batch-ai]")) aiApplyCapabilities(bar);
}
function defEditablesForBatch(){
  return filteredDefects().filter(canEditTask);
}
function toggleDefBatchMode(){
  defBatchMode = !defBatchMode;
  defBatch = {};
  renderDefects();
}
function clearDefBatch(){
  defBatch = {};
  renderDefects();
}
function setDefBatchAll(on){
  defBatch = {};
  if(on) defEditablesForBatch().forEach(function(t){ defBatch[t.id] = true; });
  renderDefects();
}
function openDefectBatchEditDialog(){
  var rows = defBatchEditableRows();
  if(!rows.length){ toast("所选缺陷里没有可编辑的行", "warn"); return; }
  var members = (rt.wsMembersCache || []).slice();
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "批量修改缺陷");
  layer.innerHTML = '<div class="sheet"><div class="sheet-body">'
    + '<div class="panel-head"><h3>批量修改缺陷</h3><span class="sp"></span>'
    + '<button class="icon-btn sm" type="button" data-def-batch-close aria-label="关闭">×</button></div>'
    + '<p class="foot-note">已选 ' + rows.length + ' 条可编辑缺陷；只修改选择了的字段，「保持原值」不变。</p>'
    + '<div class="bulkv-field"><span>负责人</span>'
    + '<button type="button" class="people-field is-empty" data-def-batch-owner-btn aria-haspopup="dialog" aria-expanded="false">'
    + peopleFieldHTML(null, "保持原值", "不修改负责人") + '</button>'
    + '<input type="hidden" data-def-batch-owner value="">'
    + '<button type="button" class="btn sm ghost" data-def-batch-owner-clear hidden>清除负责人</button>'
    + '</div>'
    + '<label class="bulkv-field"><span>优先级</span><select data-def-batch-pri>'
    + '<option value="">保持原值</option><option value="__clear">不设置</option>'
    + PRIORITIES.map(function(p){ return '<option value="' + p + '">' + p + ' · ' + esc(priName(p)) + '</option>'; }).join("")
    + '</select></label>'
    + '<div class="modal-actions"><button class="btn sm ghost" type="button" data-def-batch-close>取消</button>'
    + '<button class="btn sm primary" type="button" data-def-batch-apply>应用</button></div>'
    + '</div></div>';
  document.body.appendChild(layer);
  function close(){ UI.closeModal(layer); setTimeout(function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); }, 180); }
  layer.querySelectorAll("[data-def-batch-close]").forEach(function(b){ b.addEventListener("click", close); });
  var ownerField = layer.querySelector("[data-def-batch-owner-btn]");
  var ownerHidden = layer.querySelector("[data-def-batch-owner]");
  var ownerClear = layer.querySelector("[data-def-batch-owner-clear]");
  function paintOwner(){
    var v = ownerHidden.value;
    if(v === "__clear"){
      ownerField.innerHTML = '<span class="avatar none" aria-hidden="true">' + icon("user", 15) + '</span>'
        + '<span class="pf-main"><span class="pf-name"><span class="nm">清除负责人</span></span>'
        + '<span class="pf-sub">改为未指派</span></span>'
        + '<span class="pf-chev" aria-hidden="true">' + icon("caretDown", 14) + '</span>';
      ownerField.classList.remove("is-empty");
    }else{
      var cur = v ? members.map(memberToOption).filter(function(o){ return o.id === v; })[0] : null;
      ownerField.innerHTML = peopleFieldHTML(cur, "保持原值", "不修改负责人");
      ownerField.classList.toggle("is-empty", !cur);
    }
    ownerClear.hidden = v === "__clear";
  }
  ownerField.addEventListener("click", function(){
    var v = ownerHidden.value, cur = (v && v !== "__clear") ? members.map(memberToOption).filter(function(o){ return o.id === v; })[0] : null;
    var firstRow = rows[0] || {};
    openPeoplePicker({
      anchor:ownerField, title:"负责人",
      options:members.map(memberToOption),
      currentId:cur ? cur.id : "", currentName:cur ? cur.name : "",
      unavailable:(v && v !== "__clear" && !cur) ? { id:v, name:v } : null,
      allowClear:true, clearLabel:"保持原值（不修改）",
      rec:{ params:{ role:"owner", title:firstRow.title || "",
        projectId:firstRow.reqId || firstRow.projectId || "", categoryId:firstRow.categoryId || "" } },
      foot:"<b>岗位</b> = 空间默认岗位；只修改你确认的字段，其余保持原值。",
      onPick:function(o){ ownerHidden.value = o ? o.id : ""; paintOwner(); }
    });
  });
  ownerClear.addEventListener("click", function(){ ownerHidden.value = "__clear"; paintOwner(); });
  paintOwner();
  UI.openModal(layer, "[data-def-batch-owner-btn]");
  layer.querySelector("[data-def-batch-apply]").addEventListener("click", function(){
    var ownerVal = layer.querySelector("[data-def-batch-owner]").value;
    var priVal = layer.querySelector("[data-def-batch-pri]").value;
    if(!ownerVal && !priVal){ toast("先选择负责人或优先级再应用", "warn"); return; }
    var ownerUser = null;
    if(ownerVal && ownerVal !== "__clear"){
      ownerUser = members.filter(function(m){ return m.userId === ownerVal; })[0] || null;
      if(!ownerUser){ toast("找不到该成员，请刷新后重试", "warn"); return; }
    }
    var patch = {};
    if(ownerVal === "__clear"){ patch.owner = null; patch.ownerUserId = null; }
    else if(ownerUser){ patch.owner = ownerUser.displayName || ownerUser.userId; patch.ownerUserId = ownerUser.userId; }
    if(priVal === "__clear") patch.priority = "";
    else if(priVal) patch.priority = priVal;
    applyDefectBatchPatch(rows, patch, close);
  });
}
/* 单条 PUT 是整单保存：先取完整任务，避免列表 DTO 的截断字段覆盖原值 */
function applyDefectBatchPatch(rows, patch, done){
  var okN = 0, fails = [];
  var chain = Promise.resolve();
  rows.forEach(function(t){
    chain = chain.then(function(){
      return API.get("/api/task/" + encodeURIComponent(t.id)).then(function(full){
        return API.put("/api/tasks/" + encodeURIComponent(t.id), taskPayloadWith(full || t, patch));
      }).then(function(){ okN++; }).catch(function(ex){
        fails.push({ id: t.id, title: t.title || t.id, message: ex.message || "保存失败" });
      });
    });
  });
  chain.then(function(){
    if(done) done();
    defBatch = {};
    if(fails.length){
      toast("已更新 " + okN + " 条，失败 " + fails.length + " 条：" + (fails[0].title + " · " + fails[0].message), fails.length === rows.length ? "bad" : "warn");
    }else{
      toast("已更新 " + okN + " 条缺陷", "fs");
    }
    loadDefects({ quiet:true });
  });
}
function defectBatchStatusOptions(){
  var map = [["backlog", "待修复"], ["doing", "修复中"], ["testing", "待回归"], ["done", "已关闭"]];
  return map.map(function(x){
    var hit = COLUMNS.filter(function(c){ return c.id === x[0]; })[0];
    return hit ? { id: x[0], label: x[1] } : null;
  }).filter(Boolean);
}
function openDefectBatchStatusMenu(anchor){
  var opts = defectBatchStatusOptions();
  if(!opts.length){ toast("当前空间没有可用的看板列", "warn"); return; }
  var el = document.createElement("div");
  el.className = "menu";
  el.setAttribute("role", "menu");
  el.innerHTML = '<div class="menu-title">批量移动所选缺陷到</div>' + opts.map(function(o){
    return '<button class="menu-item" type="button" role="menuitem" data-def-batch-col="' + esc(o.id) + '">' + esc(o.label) + '</button>';
  }).join("");
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-def-batch-col]");
    if(!b) return;
    UI.closeAllPops();
    applyDefectBatchMove(b.dataset.defBatchCol);
  });
  UI.openPop(el, anchor, { align:"left", onClose: function(){ el.remove(); } });
}
function applyDefectBatchMove(col){
  var rows = defBatchEditableRows();
  var skipped = defBatchIds().length - rows.length;
  if(col === "done"){
    var closable = rows.filter(canCloseBug);
    skipped += rows.length - closable.length;
    rows = closable;
  }
  if(!rows.length){ toast("所选缺陷没有执行该操作的权限", "warn"); return; }
  API.post("/api/tasks/bulk-move", {
    ids: rows.map(function(t){ return t.id; }),
    column: col,
    autoTimer: false,
    autoResume: false
  }).then(function(res){
    var moved = (res && res.moved) || rows.length;
    toast("已移动 " + moved + " 条缺陷" + (skipped ? "，跳过 " + skipped + " 条（无权限或不可关闭）" : ""), "fs");
    defBatch = {};
    loadDefects({ quiet:true });
  }).catch(function(ex){
    toast(ex.message || "批量移动失败", "bad");
  });
}
function exportSelectedDefects(){
  var rows = defBatchRows();
  if(!rows.length){ toast("请先勾选缺陷", "warn"); return; }
  exportDefectCsv(rows);
}
function renderDefects(){
  syncDefectFilters();
  saveDefectFilters();
  syncDefectNewBtn();
  syncDefectSortUI();
  syncDefBatchBar();
  renderDefectQuick();
  defectOpenCount = defects.filter(defectIsOpen).length;
  defectBadgeReqId = defectScopeKey();
  paintDefectBadge();
  syncTcPageHead();
  var statsEl = $("tcDefStats"), rowsEl = $("tcDefRows"), footEl = $("tcDefFoot");
  if(!statsEl || !rowsEl || !footEl) return;
  $("tcMeta").textContent = rt.reqList.length
    ? (defectScopeName() + " · 未关闭缺陷")
    : "";
  if(!rt.reqList.length || !defectScopeProjects().length){
    var hasProjects = !!rt.reqList.length;
    statsEl.innerHTML = "";
    renderDefectMetrics();
    if($("tcDefQuick")) $("tcDefQuick").hidden = true;
    rowsEl.innerHTML = UI.emptyState({
      icon: "folder",
      title: hasProjects ? (defReqId ? "当前项目不可用" : "没有可用项目") : "还没有项目",
      text: hasProjects
        ? (defReqId ? "项目可能已被归档或删除，请切换到「全部项目」或其他项目。"
          : "项目都已归档，暂无缺陷可看。")
        : "先在「项目」里创建项目，缺陷按项目收纳。"
    });
    footEl.textContent = "";
    return;
  }
  var list = filteredDefects();
  statsEl.innerHTML = defects.length ? defectStatsHTML(list) : "";
  renderDefectMetrics();
  if(!list.length){
    var anyFilter = defStatus !== "open" || defSeverity !== "all" || defPriority !== "all"
      || defOwner !== "all" || defVersion !== "all" || defPub !== "all" || defCat !== "all" || defTag !== "all"
      || defCreator !== "all" || defRel !== "all" || !!defSearch;
    rowsEl.innerHTML = UI.emptyState({
      icon: anyFilter ? "filterOff" : "check",
      title: defSearch ? "没有匹配的缺陷" : (anyFilter ? "没有符合条件的缺陷"
        : (defReqId ? "当前项目还没有缺陷" : "这些项目还没有缺陷")),
      text: defSearch ? "换个关键词，或点「恢复默认」再试。" : (anyFilter ? "换个筛选条件，或点「恢复默认」再试。" : "执行失败转缺陷，或用右上角「新建缺陷」录入。")
    });
    footEl.textContent = "共 0 条";
    return;
  }
  var shown = list.slice(0, defectShown);
  var segs = null;
  var html;
  if(defGroupBy){
    /* 分组视图一次渲染命中结果（数据本就全量在内存），不再显示「加载更多」 */
    segs = defectGrouped(list);
    var no = 0;
    html = segs.map(function(seg){
      var open = defGroupOpen["g1:" + seg.key] !== false;
      var body;
      if(seg.subs){
        body = seg.subs.map(function(sub){
          var subKey = "g2:" + seg.key + ">" + sub.key;
          var subOpen = defGroupOpen[subKey] !== false;
          return '<div class="tc-dgrp tc-dgrp-sub' + (subOpen ? "" : " is-collapsed") + '">'
            + '<button class="tc-dgrp-head tc-dgrp-sub-head" type="button" data-tc-dgrp="' + esc(subKey) + '" aria-expanded="' + (subOpen ? "true" : "false") + '">'
            + '<span class="tc-dgrp-caret">' + icon("chevronRight", 11) + '</span>'
            + '<span class="tc-dgrp-name">' + esc(sub.label) + '</span>'
            + '<span class="tc-dgrp-count">' + sub.rows.length + ' 条</span>'
            + '<span class="tc-dgrp-open">' + (subOpen ? "收起" : "展开") + '</span>'
            + '</button>'
            + '<div class="tc-dgrp-body">' + sub.rows.map(function(t){ no++; return defectRowHTML(t, no); }).join("") + '</div>'
            + '</div>';
        }).join("");
      }else{
        body = seg.rows.map(function(t){ no++; return defectRowHTML(t, no); }).join("");
      }
      var head = '<button class="tc-dgrp-head" type="button" data-tc-dgrp="' + esc("g1:" + seg.key) + '" aria-expanded="' + (open ? "true" : "false") + '">'
        + '<span class="tc-dgrp-caret">' + icon("chevronRight", 12) + '</span>'
        + '<span class="tc-dgrp-name">' + esc(seg.label) + '</span>'
        + '<span class="tc-dgrp-count">' + seg.rows.length + ' 条' + (seg.subs && seg.subs.length > 1 ? " · " + seg.subs.length + " 段" : "") + '</span>'
        + '<span class="tc-dgrp-open">' + (open ? "收起" : "展开") + '</span>'
        + '</button>';
      return '<div class="tc-dgrp' + (open ? "" : " is-collapsed") + '">' + head + '<div class="tc-dgrp-body">' + body + '</div></div>';
    }).join("");
  }else{
    html = shown.map(function(t, i){ return defectRowHTML(t, i + 1); }).join("");
    if(list.length > shown.length){
      html += '<button class="btn tc-load-more" type="button" data-tc-def-more>加载更多（已加载 '
        + shown.length + ' / 共 ' + list.length + ' 条）</button>';
    }
  }
  rowsEl.innerHTML = html;
  var meta = "共 " + list.length + " 条";
  if(defStatus === "open") meta += " · 默认不含已关闭";
  else if(defStatus === "all") meta += " · 含已关闭";
  else meta += " · " + (DEFECT_STATUSES[defStatus] ? DEFECT_STATUSES[defStatus].label : "");
  if(defPriority !== "all") meta += " · 优先级 " + (defPriority === "__none" ? "未设置" : priName(defPriority));
  if(defCat !== "all") meta += " · 分类 " + (defCat === "__none" ? "未分类" : defectCatName(defCat));
  if(defTag !== "all") meta += " · 标签 " + (defTag === "__none" ? "无标签" : defTag);
  if(defRel !== "all"){
    var relLabel = "";
    DEFECT_REL_DIMS.forEach(function(d){ if(d[0] === defRel) relLabel = d[1]; });
    if(relLabel) meta += " · " + relLabel;
  }
  if(defGroupBy){
    if(defGroupBy2){
      var subSegN = segs.reduce(function(n, s){ return n + (s.subs ? s.subs.length : 0); }, 0);
      meta += " · 按" + defectGroupLabel(defGroupBy) + " / " + defectGroupLabel(defGroupBy2)
        + "两级分组（" + segs.length + " 组 · " + subSegN + " 段）";
    }else{
      meta += " · 按" + defectGroupLabel(defGroupBy) + "分组（" + segs.length + " 组）";
    }
  }
  footEl.textContent = meta;
  if(defMetricsOpen && defReopen.key !== defectScopeKey()) loadDefectReopenCounts();
}
function defectVersionsFor(scopeIds){
  if(defReqId){
    /* 缺陷的发现版本可以是覆盖该项目的集级版本 */
    return API.getAllPages("/api/versions", { reqId: defReqId, includeCovering: 1 }).then(function(rows){
      return (rows || []).map(function(v){
        return { id: v.id, name: v.name || v.id, reqId: defReqId, projectName: defectProjectName(defReqId) };
      });
    }).catch(function(){ return []; });
  }
  return API.getAllPages("/api/versions/cross-project").then(function(rows){
    return (rows || []).filter(function(r){ return scopeIds.indexOf(r.reqId) !== -1; })
      .map(function(r){
        return {
          id: r.versionId, name: r.versionName || r.versionId,
          reqId: r.reqId, projectName: r.projectName || defectProjectName(r.reqId)
        };
      });
  }).catch(function(){ return []; });
}
function defectLinksFor(reqIds){
  if(!reqIds.length) return Promise.resolve([]);
  return Promise.all(reqIds.map(function(reqId){
    return API.getAllPages("/api/test-cases/linked-bugs", { reqId: reqId }).catch(function(){ return []; });
  })).then(function(pages){
    var all = [];
    pages.forEach(function(page){ all = all.concat(page || []); });
    return all;
  });
}
function applyDefectLinks(links){
  defectLinks = {};
  (links || []).forEach(function(l){
    if(!l || !l.bugTaskId) return;
    (defectLinks[l.bugTaskId] || (defectLinks[l.bugTaskId] = [])).push(l);
  });
}
/* 行内菜单按 id 回查任务：缺陷行对象登记进共享缓存，改完由 ds:task-saved 重取 */
function rememberDefects(rows){
  (rows || []).forEach(function(t){ if(t && t.id) taskCacheExtra[t.id] = t; });
}
/**
 * opts.badgeOnly：只在非缺陷页刷新 Tab 角标，不拉关联用例和版本，避免首屏多打两轮请求。
 */
function loadDefects(opts){
  var badgeOnly = !!(opts && opts.badgeOnly);
  /* 首次进入缺陷页恢复上次条件；徽标加载属于别的页签，不动筛选 */
  if(!badgeOnly) restoreDefectFilters();
  var seq = ++defectSeq;
  defectShown = DEFECT_PAGE;
  syncDefectProjectSel();
  var scopeIds = defectScopeReqIds();
  if(!rt.reqList.length || !defectScopeProjects().length){
    defects = [];
    defectLinks = {};
    defectVersions = [];
    defectOpenCount = 0;
    defectBadgeReqId = defectScopeKey();
    if(badgeOnly){
      paintDefectBadge();
      return Promise.resolve(false);
    }
    renderDefects();
    return Promise.resolve(false);
  }
  var key = defectScopeKey();
  if(!badgeOnly && !(opts && opts.quiet)){
    $("tcDefRows").innerHTML = UI.skeletonRows(4);
    $("tcDefStats").innerHTML = "";
    $("tcDefFoot").textContent = "";
  }
  var tasksP = API.getAllPages("/api/tasks/list", { types: ["bug"], reqs: scopeIds, sort: "updated" });
  if(badgeOnly){
    return tasksP.then(function(rows){
      if(seq !== defectSeq || defectScopeKey() !== key) return false;
      defects = (rows || []).filter(function(t){ return t && (!t.itemType || t.itemType === "bug"); });
      rememberDefects(defects);
      defectOpenCount = defects.filter(defectIsOpen).length;
      defectBadgeReqId = key;
      paintDefectBadge();
      return true;
    }).catch(function(){ return false; });
  }
  return Promise.all([tasksP, defectVersionsFor(scopeIds)]).then(function(rs){
    if(seq !== defectSeq || defectScopeKey() !== key) return false;
    defects = (rs[0] || []).filter(function(t){ return t && (!t.itemType || t.itemType === "bug"); });
    rememberDefects(defects);
    defectVersions = rs[1] || [];
    /* 只给真的有缺陷的项目拉关联用例；全部项目下避免为无缺陷项目多发请求 */
    var linkIds = scopeIds;
    if(!defReqId){
      var seen = {};
      linkIds = [];
      defects.forEach(function(t){
        if(t.reqId && !seen[t.reqId]){ seen[t.reqId] = 1; linkIds.push(t.reqId); }
      });
    }
    return defectLinksFor(linkIds).then(function(links){
      if(seq !== defectSeq || defectScopeKey() !== key) return false;
      applyDefectLinks(links);
      renderDefects();
      return true;
    });
  }).catch(function(ex){
    if(seq !== defectSeq) return false;
    defects = [];
    defectLinks = {};
    defectVersions = [];
    defectOpenCount = 0;
    defectBadgeReqId = key;
    paintDefectBadge();
    $("tcDefStats").innerHTML = "";
    $("tcDefRows").innerHTML = UI.emptyState({
      icon: "alert", title: "加载失败", text: ex.message || "网络异常，请稍后重试"
    });
    $("tcDefFoot").textContent = "";
    return false;
  });
}
/* ---------- 缺陷筛选记忆：按账号 + 工作区记住最近一次条件，搜索词属临时上下文不恢复 ---------- */
var DEFECT_FILTERS_KEY = "hg.defFilters.v1";
var defFiltersRestored = "";
function defectFiltersKey(){
  var uid = rt.currentUser && rt.currentUser.id;
  var ws = rt.currentWs && rt.currentWs.id;
  return uid && ws ? DEFECT_FILTERS_KEY + ":" + uid + ":" + ws : "";
}
function saveDefectFilters(){
  var key = defectFiltersKey();
  if(!key) return;
  try{
    localStorage.setItem(key, JSON.stringify({
      reqId: defReqId || "", scopeValue: defScopeValue,
      status: defStatus, severity: defSeverity, priority: defPriority,
      owner: defOwner, version: defVersion, pub: defPub,
      cat: defCat, tag: defTag, creator: defCreator, rel: defRel,
      groupBy: defGroupBy, groupBy2: defGroupBy2, sort: defSort, sortDir: defSortDir
    }));
  }catch(e){ /* 隐私模式/受限环境忽略 */ }
}
function restoreDefectFilters(){
  var key = defectFiltersKey();
  if(!key || defFiltersRestored === key) return false;
  defFiltersRestored = key;
  var snap;
  try{ snap = JSON.parse(localStorage.getItem(key) || "null"); }catch(e){ return false; }
  if(!snap || typeof snap !== "object") return false;
  var reqId = snap.reqId && rt.reqList.some(function(r){ return r.id === snap.reqId; }) ? snap.reqId : "";
  defReqId = reqId;
  defScopeValue = reqId ? { all:false, sets:[], projects:[reqId] }
    : canonicalMulti(snap.scopeValue || { all:true }, rt.reqList || [], {});
  var st = ["open", "all", "todo", "fixing", "verify", "closed"];
  var sev = ["all", "blocker", "critical", "major", "minor", "__none"];
  var pri = ["all", "__none"].concat(PRIORITIES);
  defStatus = st.indexOf(snap.status) !== -1 ? snap.status : "open";
  defSeverity = sev.indexOf(snap.severity) !== -1 ? snap.severity : "all";
  defPriority = pri.indexOf(snap.priority) !== -1 ? snap.priority : "all";
  defOwner = typeof snap.owner === "string" && snap.owner ? snap.owner : "all";
  defVersion = typeof snap.version === "string" && snap.version ? snap.version : "all";
  defPub = snap.pub === "published" || snap.pub === "unpublished" ? snap.pub : "all";
  defCat = typeof snap.cat === "string" && snap.cat ? snap.cat : "all";
  defTag = typeof snap.tag === "string" && snap.tag ? snap.tag : "all";
  defCreator = typeof snap.creator === "string" && snap.creator ? snap.creator : "all";
  defRel = DEFECT_REL_DIMS.some(function(d){ return d[0] === snap.rel; }) ? snap.rel : "all";
  defGroupBy = DEFECT_GROUP_DIMS.some(function(d){ return d[0] && d[0] === snap.groupBy; }) ? snap.groupBy : "";
  defGroupBy2 = defGroupBy && DEFECT_GROUP_DIMS.some(function(d){ return d[0] && d[0] === snap.groupBy2 && d[0] !== defGroupBy; })
    ? snap.groupBy2 : "";
  defSort = DEFECT_SORTS[snap.sort] ? snap.sort : "severity";
  defSortDir = snap.sortDir === "desc" ? "desc" : "asc";
  defGroupOpen = {};
  defSearch = "";
  var q = $("tcDefSearch");
  if(q) q.value = "";
  syncDefectProjectSel();
  syncTcDomain();
  return true;
}
function resetDefectFilters(){
  var scopeChanged = !!defReqId || !defScopeValue.all;
  defReqId = "";
  defScopeValue = { all:true, sets:[], projects:[] };
  defStatus = "open";
  defSeverity = "all";
  defPriority = "all";
  defOwner = "all";
  defVersion = "all";
  defPub = "all";
  defCat = "all";
  defTag = "all";
  defCreator = "all";
  defRel = "all";
  defSort = "severity";
  defSortDir = "asc";
  defGroupBy = "";
  defGroupBy2 = "";
  defGroupOpen = {};
  defSearch = "";
  defectShown = DEFECT_PAGE;
  var q = $("tcDefSearch");
  if(q) q.value = "";
  if(scopeChanged) loadDefects(); else renderDefects();
  toast("已恢复默认：全部项目 · 未关闭，其他筛选条件已清空", "fs");
}

/* ---------- 缺陷保存视图（scope=defect：项目 / 状态 / 严重度 / 优先级 / 负责人 / 发现版本 / 搜索） ---------- */

var defViewsMenuEl = $("tcDefViewsMenu");
function defectViewParams(){
  return {
    scope: "defect", reqId: defReqId || "", scopeValue: defScopeValue, severity: defSeverity, priority: defPriority,
    status: defStatus, owner: defOwner, version: defVersion, pub: defPub,
    cat: defCat, tag: defTag, creator: defCreator, groupBy: defGroupBy, groupBy2: defGroupBy2, q: defSearch || "",
    rel: defRel, sort: defSort, sortDir: defSortDir
  };
}
function defectViewMeaningful(p){
  return !!(p.reqId || (p.scopeValue && !p.scopeValue.all) || p.severity !== "all" || p.priority !== "all" || p.status !== "open"
    || p.owner !== "all" || p.version !== "all" || p.pub !== "all" || p.cat !== "all" || p.tag !== "all"
    || p.creator !== "all" || (p.rel && p.rel !== "all") || p.groupBy || p.groupBy2 || p.q);
}
function applyDefectView(v){
  var p;
  try{ p = JSON.parse(v.params || "{}"); }
  catch(e){ toast("视图参数损坏，无法应用", "bad"); return; }
  if(!p || p.scope !== "defect"){
    toast("视图参数不合法，无法应用（可删除后重新保存）", "bad");
    return;
  }
  defReqId = p.reqId && rt.reqList.some(function(r){ return r.id === p.reqId; }) ? p.reqId : "";
  defScopeValue = defReqId ? { all:false, sets:[], projects:[defReqId] }
    : canonicalMulti(p.scopeValue || { all:true }, rt.reqList || [], {});
  defSeverity = typeof p.severity === "string" && p.severity ? p.severity : "all";
  defPriority = typeof p.priority === "string" && p.priority ? p.priority : "all";
  defStatus = typeof p.status === "string" && p.status ? p.status : "open";
  defOwner = typeof p.owner === "string" && p.owner ? p.owner : "all";
  defVersion = typeof p.version === "string" && p.version ? p.version : "all";
  defPub = p.pub === "published" || p.pub === "unpublished" ? p.pub : "all";
  defCat = typeof p.cat === "string" && p.cat ? p.cat : "all";
  defTag = typeof p.tag === "string" && p.tag ? p.tag : "all";
  defCreator = typeof p.creator === "string" && p.creator ? p.creator : "all";
  defRel = DEFECT_REL_DIMS.some(function(d){ return d[0] === p.rel; }) ? p.rel : "all";
  defGroupBy = DEFECT_GROUP_DIMS.some(function(d){ return d[0] && d[0] === p.groupBy; }) ? p.groupBy : "";
  defGroupBy2 = defGroupBy && DEFECT_GROUP_DIMS.some(function(d){ return d[0] && d[0] === p.groupBy2 && d[0] !== defGroupBy; })
    ? p.groupBy2 : "";
  defSort = DEFECT_SORTS[p.sort] ? p.sort : "severity";
  defSortDir = p.sortDir === "desc" ? "desc" : "asc";
  defGroupOpen = {};
  defSearch = typeof p.q === "string" ? p.q.toLowerCase() : "";
  var q = $("tcDefSearch");
  if(q) q.value = defSearch;
  defectShown = DEFECT_PAGE;
  syncDefectFilters();
  syncTcDomain();
  loadDefects();
  toast("已应用视图「" + v.name + "」", "fs");
}
function saveDefectView(){
  var p = defectViewParams();
  if(!defectViewMeaningful(p)){ toast("先选择项目或设置筛选条件，再保存视图", "warn"); return; }
  UI.showPrompt({
    title: "保存缺陷视图",
    desc: "保存当前项目范围、状态与筛选条件；同名保存将覆盖原视图",
    label: "视图名称（≤20 字）", maxLength: 20, okText: "保存"
  }).then(function(name){
    if(!name) return;
    var overwrite = savedViewsFor("defect").some(function(v){ return v.name === name; });
    API.post("/api/views", { name: name, params: JSON.stringify(p) }).then(function(){
      toast((overwrite ? "已覆盖视图「" : "已保存视图「") + name + "」", "fs");
      loadViews().then(renderDefectViewsMenu);
    }).catch(function(ex){ toast(ex.message || "保存失败", "bad"); });
  });
}
function deleteDefectView(id){
  UI.showConfirm({ title: "删除视图", msg: "确定删除该缺陷视图？不影响缺陷数据。", okText: "删除视图" }).then(function(ok){
    if(!ok) return;
    API.del("/api/views/" + encodeURIComponent(id)).then(function(){
      toast("视图已删除", "fs");
      loadViews().then(renderDefectViewsMenu);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
function renderDefectViewsMenu(){
  if(!defViewsMenuEl) return;
  var views = savedViewsFor("defect");
  var html = '<div class="menu-title">缺陷视图</div>';
  if(!views.length){
    html += '<div class="menu-field"><p class="foot-note" style="margin:0">还没有保存的缺陷视图</p></div>';
  }else{
    html += views.map(function(v){
      return '<div class="menu-row">' +
        '<button class="menu-item" type="button" data-tc-def-view="' + esc(v.id) + '" title="应用视图：' + esc(v.name) + '">' + esc(v.name) + '</button>' +
        '<button class="icon-btn sm" type="button" data-tc-def-view-del="' + esc(v.id) + '" aria-label="删除视图" title="删除视图">' + icon("close", 12) + '</button>' +
      '</div>';
    }).join("");
  }
  html += '<div class="menu-foot"><button class="btn sm" type="button" data-tc-def-view-save>保存当前为视图</button></div>';
  defViewsMenuEl.innerHTML = html;
}
function openDefectDrawer(id){
  if(!id) return;
  openTaskById(id);
}

function enterTestCasesView(){
  syncModeUI();
  /* 全局「新建」菜单跨视图创建：#/testcases?new=1 进入即开新建用例弹窗（参数消费一次即清） */
  var wantNew = /[?&]new=1(&|$)/.test(String(window.location.hash || ""));
  if(wantNew){
    try{ window.history.replaceState(null, "", window.location.pathname + window.location.search + "#/testcases"); }catch(e){ /* noop */ }
  }
  var run = function(){
    syncReqSel();
    if(wantNew) openCaseCreate();
    /* 缺陷徽标要在任何模式的首屏都能看到，非缺陷页也并行拉一次；进入缺陷页时下面会再拉最新 */
    if(tcMode !== "defects") loadDefects({ badgeOnly: true });
    if(tcMode === "bench") loadBench();
    else if(tcMode === "coverage") loadCoverage();
    else if(tcMode === "report") loadTestReport();
    else if(tcMode === "plans") loadPlans();
    else if(tcMode === "defects") loadDefects();
    else loadCases();
  };
  if(rt.reqsLoaded){ run(); return; }
  $("tcList").innerHTML = UI.skeletonRows(3);
  loadReqs().then(function(){
    if(rt.reqsLoaded){ run(); return; }
    /* 首屏并发：别的调用先占了 seq，本次回调被跳过，reqList 还没填充，再等一轮 */
    loadReqs().then(run);
  });
}

/* ---------- 测试工作台：测试域落地页（新手引导 + 全景） ---------- */
var benchData = null;
var benchSeq = 0;
function loadBench(){
  render();
  var box = $("tcBench");
  if(!box) return;
  var seq = ++benchSeq;
  box.innerHTML = UI.skeletonRows(4);
  API.get("/api/test-bench/summary").then(function(d){
    if(seq !== benchSeq) return;
    benchData = d || {};
    renderBench();
  }).catch(function(ex){
    if(seq !== benchSeq) return;
    box.innerHTML = UI.errorState(ex.message || "工作台加载失败");
    var btn = box.querySelector("[data-empty-action]");
    if(btn) btn.addEventListener("click", loadBench);
  });
}
/* 引导条与清单的「完成」全部由现有数据派生，没有为引导新增埋点：
   第 4 步只用「导出条件已具备」作完成口径（有已完成计划且有执行数据），
   不声称导出动作已发生——导出是浏览器端下载，没有服务端事件表 */
function benchDerived(){
  var c = (benchData && benchData.cases) || {};
  var p = (benchData && benchData.plans) || {};
  var b = (benchData && benchData.bugs) || {};
  var total = Number(c.total) || 0;
  var untested = Number(c.untested) || 0;
  return {
    casesTotal: total,
    executed: Math.max(0, total - untested),
    plansTotal: Number(p.total) || 0,
    plansDone: Number(p.done) || 0,
    plansRunning: Number(p.running) || 0,
    bugsTotal: Number(b.total) || 0
  };
}
function benchSteps(d){
  return [
    { label: "备好用例", desc: d.casesTotal ? (d.casesTotal + " 条 · 已就绪") : "还没有用例 · 载入示例包最快", done: d.casesTotal >= 1, go: "cases" },
    { label: "圈选计划", desc: d.plansTotal ? (d.plansTotal + " 个计划" + (d.plansRunning ? " · " + d.plansRunning + " 个进行中" : "")) : "把要测的用例圈成一轮", done: d.plansTotal >= 1, go: "plans" },
    { label: "记录执行", desc: d.executed ? ("已记录 " + d.executed + " 条执行") : "逐条标记结果，失败转缺陷", done: d.executed >= 1, go: "plans" },
    { label: "出报告", desc: d.plansDone && d.executed ? ("已完成 " + d.plansDone + " 个计划，报告可导出") : "计划完成且有执行记录后可导出", done: d.plansDone >= 1 && d.executed >= 1, go: "report" }
  ];
}
function benchGuideHTML(d, newbie){
  var steps = benchSteps(d);
  if(newbie) steps[3].desc = "Word / CSV / PDF 一键出";
  var doneCount = 0, cur = -1;
  steps.forEach(function(s, i){
    if(s.done) doneCount++;
    else if(cur < 0) cur = i;
  });
  var right = "";
  if(newbie && caseCreateTargets().length){
    right = '<button class="btn sm" type="button" data-bench-sample>载入示例用例包</button>';
  }else if(doneCount === steps.length){
    right = '<span class="tb-guide-pill">已完成 · ' + doneCount + ' / ' + steps.length + ' 步</span>';
  }else{
    right = '<span class="tb-guide-pill">进行中 · 第 ' + (cur + 1) + ' / ' + steps.length + ' 步</span>';
  }
  right += '<button class="btn sm ghost tb-guide-help" type="button" data-bench-help aria-label="测试工作台帮助" title="测试工作台帮助">'
    + icon("alertCircle", 14) + '<span class="tb-help-t">帮助</span></button>';
  var cards = steps.map(function(s, i){
    var state = s.done ? " done" : (i === cur ? " cur" : "");
    return '<button class="tb-flow-step' + state + '" type="button" data-bench-go="' + s.go + '">'
      + '<span class="tb-flow-no">' + (s.done ? icon("check", 13) : (i + 1)) + '</span>'
      + '<span class="tb-flow-body"><strong>' + esc(s.label) + '</strong><small>' + esc(s.desc) + '</small></span>'
      + (s.done ? '' : '<span class="btn sm soft tb-flow-go">去做</span>')
      + '</button>';
  }).join("");
  return '<section class="tb-guide">'
    + '<div class="tb-guide-head">'
    + '<span class="tb-guide-t">测试四步</span>'
    + '<span class="tb-guide-hint">' + (newbie ? "第一次测试 10 分钟跑通；完成的步骤会自动勾掉" : "进度由真实数据自动汇总，点步骤直达") + '</span>'
    + '<span class="tb-guide-right">' + right + '</span>'
    + '</div>'
    + '<div class="tb-flow" role="group" aria-label="测试四步">' + cards + '</div>'
    + '<p class="tb-guide-note">' + (newbie
      ? "提示：示例数据只进当前项目、标注「示例」，可一键删除，不影响真实数据。"
      : "提示：用例列表支持 J / K 键盘流；计划创建后随时可以追加范围；失败先转缺陷，报告里会留痕。") + '</p>'
    + '</section>';
}
function benchPlanRowHTML(p){
  var total = Number(p.caseCount) || 0;
  var executed = Number(p.executedCount) || 0;
  var prog = total ? Math.round(executed * 100 / total) : 0;
  return '<button class="tb-plan" type="button" data-bench-plan="' + esc(p.id) + '" data-bench-req="' + esc(p.reqId || "") + '">'
    + '<span class="tb-plan-main"><strong>' + esc(cut(p.name, 30)) + '</strong>'
    + '<small>' + esc(reqNameOf(p.reqId)) + (p.versionName ? ' · ' + esc(p.versionName) : '') + '</small></span>'
    + '<span class="tb-plan-side">' + planBadgeHTML(p.status)
    + '<span class="tb-plan-prog"><i style="width:' + prog + '%"></i></span>'
    + '<small>' + executed + ' / ' + total + ' 已执行</small></span>'
    + '</button>';
}
/* 分派给我的用例：点整行进入所属计划详情，沿用计划卡的数据属性与跳转逻辑 */
function benchMyCaseRowHTML(c){
  return '<button class="tb-plan tb-case" type="button" data-bench-plan="' + esc(c.planId) + '" data-bench-req="' + esc(c.reqId || "") + '">'
    + '<span class="tb-plan-main"><strong>' + esc(cut(c.title, 30)) + '</strong>'
    + '<small>' + esc(cut(c.planName || "", 20)) + (c.reqName ? ' · ' + esc(c.reqName) : '')
    + (c.required ? ' · 发布必测' : '') + '</small></span>'
    + '<span class="tb-plan-side"><span class="tb-case-pri">' + esc(c.priority || "—") + '</span>'
    + '<small>' + (c.plannedEnd ? '截止 ' + esc(c.plannedEnd) : '待执行') + '</small></span>'
    + '</button>';
}
function benchPlanGroupHTML(label, rows){
  return '<div class="tb-pgroup">'
    + '<div class="tb-phead">' + label + ' <span class="tb-pcount">' + rows.length + '</span></div>'
    + '<div class="tb-plan-list">' + rows.map(benchPlanRowHTML).join("") + '</div></div>';
}
function benchMineCardHTML(mine, myCases, newbie){
  var rows = (mine && mine.items) || [];
  var mc = myCases || {};
  var caseRows = mc.items || [];
  var casePending = Number(mc.pending) || 0;
  var body = "";
  if(rows.length){
    body += '<div class="tb-phead">指派给我的计划 <span class="tb-pcount">' + rows.length + '</span></div>'
      + rows.map(benchPlanRowHTML).join("");
  }
  if(casePending){
    body += '<div class="tb-phead">分派给我的用例 <span class="tb-pcount">' + casePending + '</span></div>'
      + caseRows.map(benchMyCaseRowHTML).join("");
  }
  if(!body){
    body = '<div class="tb-empty"><strong class="tb-empty-t">还没有待办</strong>'
      + '<p>把自己选成计划执行人，或把计划内用例分派给你，待跑的内容会出现在这里。</p>'
      + '</div>';
  }
  return '<section class="tb-card">'
    + '<header class="tb-card-head"><div class="tb-card-title"><h3>待我执行</h3><span class="tb-card-hint">指派给我的计划与用例</span></div>'
    + (newbie ? '' : '<button class="btn sm" type="button" data-bench-go="plans">全部计划</button>') + '</header>'
    + '<div class="tb-plan-list">' + body + '</div></section>';
}
function benchPlansCardHTML(active, done, newbie, hasCases){
  var body = "";
  if(active && active.length) body += benchPlanGroupHTML("进行中", active);
  if(done && done.length) body += benchPlanGroupHTML("最近完成", done);
  if(!body){
    body = '<div class="tb-empty"><strong class="tb-empty-t">还没有测试计划</strong>'
      + '<p>按四步走下去，第一个计划建好后，执行进度和报告都会出现在这里。</p>'
      + '<span class="tb-empty-acts"><button class="btn sm primary" type="button" data-bench-new-plan>新建测试计划</button>'
      /* 用例已备好时不再提示「先备用例」，避免与第 1 步已完成矛盾 */
      + (hasCases ? '' : '<button class="btn sm" type="button" data-bench-go="cases">先备用例</button>')
      + '</span></div>';
  }
  return '<section class="tb-card">'
    + '<header class="tb-card-head"><div class="tb-card-title"><h3>测试计划</h3><span class="tb-card-hint">进行中与最近完成</span></div>'
    + (newbie ? '' : '<button class="btn sm" type="button" data-bench-go="plans">全部计划</button>') + '</header>'
    + '<div class="tb-plan-list">' + body + '</div></section>';
}
function renderBench(){
  var box = $("tcBench");
  if(!box || !benchData) return;
  var d = benchDerived();
  var newbie = d.casesTotal === 0 && d.plansTotal === 0;
  var html = '<div class="tb-inner">';
  html += benchGuideHTML(d, newbie);
  html += '<div class="tb-cols' + (newbie ? " tb-cols-newbie" : "") + '">'
    + benchMineCardHTML(benchData.mine, benchData.myCases, newbie)
    + benchPlansCardHTML(benchData.activePlans || [], benchData.donePlans || [], newbie, d.casesTotal > 0)
    + '</div>';
  html += '<p class="tb-updated">更新于 ' + esc(benchData.updatedAt || "") + ' · 统计范围为可见且未归档的项目</p>';
  html += '</div>';
  box.innerHTML = html;
  syncTcPageHead();
}
var benchHelpPop = null;
function benchHelpHTML(){
  function row(tag, text){
    return '<div class="type-help-row"><span class="mini-tag">' + tag + '</span><span class="type-help-desc">' + text + '</span></div>';
  }
  return '<div class="menu-title">测试工作台怎么用</div><div class="type-help-list">'
    + row("四步", "备好用例 → 圈选计划 → 记录执行 → 出报告；进度按真实数据自动汇总，点任一卡片直达。")
    + row("范围", "计划创建后仍可随时追加用例，不必一次圈完；失败用例可一键转缺陷。")
    + row("报告", "报告页是项目当前状态（每个用例取最近一次执行），属非发布证据；发布放行以版本「发布检查」为准。")
    + row("键盘", "用例列表：J / K 移动，Enter 打开，N / P 打开下一条 / 上一条；执行弹框内 1–4 切换结果。")
    + '</div><p class="foot-note">示例用例包只进当前项目、可整包删除，不影响真实数据。</p>';
}
function openBenchHelp(anchor){
  if(UI.popOpen(benchHelpPop)){ UI.closeAllPops(); return; }
  var el = document.createElement("div");
  el.className = "menu tc-help-pop";
  el.innerHTML = benchHelpHTML();
  benchHelpPop = el;
  UI.openPop(el, anchor, { align:"right", width:380, onClose:function(){ el.remove(); benchHelpPop = null; } });
}
/* 浮层锚点必须真的渲染出来：隐藏元素的 rect 全为零，UI.openPop 会把浮层贴到左上角。
   点击元素优先，其次按顺序找页面上真正可见的入口（selectors 交给 querySelector） */
function visibleAnchorEl(anchor, selectors){
  if(anchor && anchor.nodeType === 1 && anchor.getClientRects().length) return anchor;
  for(var i = 0; i < selectors.length; i++){
    var c = document.querySelector(selectors[i]);
    if(c && c.getClientRects().length) return c;
  }
  return null;
}
/* 新手没项目可选时兜底：载入示例包前先落到具体项目 */
function openSamplePack(anchor){
  var targets = caseCreateTargets();
  if(!targets.length){
    toast(caseScopeAll ? "全部项目里没有可写项目，无法载入示例包" : "当前项目只读，无法载入示例包", "warn");
    return;
  }
  if(targets.length === 1){ createSamplePack(targets[0]); return; }
  var btn = visibleAnchorEl(anchor, ["#tcBench", "#pageActions", "#tcReq", "#btnCaseNew"]);
  var el = document.createElement("div");
  el.className = "menu";
  el.innerHTML = '<div class="menu-title">示例用例包载入到</div>'
    + targets.map(function(id){
      return '<button class="menu-item" type="button" data-bench-pack-target="' + esc(id) + '">'
        + '<span>' + esc(reqNameOf(id)) + '</span></button>';
    }).join("");
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-bench-pack-target]");
    if(!b) return;
    var id = b.getAttribute("data-bench-pack-target");
    UI.closeAllPops();
    createSamplePack(id);
  });
  UI.openPop(el, btn, { align: "right", width: 240, onClose: function(){ el.remove(); } });
}
function createSamplePack(reqId){
  API.post("/api/test-cases/sample-pack", { reqId: reqId }).then(function(){
    toast("示例用例包已载入：20 条合成用例 + 1 个分组，练手可整包删除", "fs");
    if(benchData) loadBench();
    if(document.body.dataset.view === "testcases" && tcMode === "cases"){
      stats = null;
      render();
      loadCases();
      caseSetsReq = null;
      loadCaseSets(true);
    }
  }).catch(function(ex){ toast(ex.message || "示例包载入失败", "warn"); });
}

/* ---------- 覆盖矩阵 ---------- */
/* 覆盖矩阵允许「全部项目」组合视图；测试报告仍必须落到单个项目 */
function coverageScopeReqIds(){
  var allScope = caseScopeAll && !caseAllProj;
  var effReq = caseAllEffectiveReq();
  return allScope ? caseScopeVisibleProjects().map(function(r){ return r.id; })
    : (effReq ? [effReq] : []);
}
function covScopeParam(){
  return covOnlyFailed ? "failed" : (covOnlyUncovered ? "uncovered" : "");
}
function covIsFiltered(){
  return !!(covSearch.trim() || covOnlyUncovered || covOnlyFailed);
}
function covQueryParams(offset, extra){
  var p = { offset: offset, limit: COV_PAGE_SIZE };
  if(covReqIds.length) p.reqIds = covReqIds.join(",");
  else if(caseReqId) p.reqId = caseReqId;
  var q = covSearch.trim();
  if(q) p.q = q;
  var scope = covScopeParam();
  if(scope) p.scope = scope;
  return extra ? Object.assign(p, extra) : p;
}
function covSummaryParams(){
  var p = {};
  if(covReqIds.length) p.reqIds = covReqIds.join(",");
  else if(caseReqId) p.reqId = caseReqId;
  return p;
}
function covNormalizeSummary(s){
  s = s || {};
  return {
    total: Number(s.total) || 0,
    covered: Number(s.covered) || 0,
    executed: Number(s.executed) || 0,
    verified: Number(s.verified) || 0,
    pct: Number(s.pct) || 0
  };
}
function resetCoverageView(){
  covExpanded = {};
  covTaskCache = {};
  covTaskMeta = {};
  covDemandIndex = {};
  covCaseMeta = {};
  covPinned = null;
  coverageRows = [];
  covTotal = 0;
  covLoadingMore = false;
}
function loadCoverage(){
  render();
  covReqIds = coverageScopeReqIds();
  var seq = ++covLoadSeq;
  resetCoverageView();
  covSummary = null;
  if(!covReqIds.length){ covLoading = false; renderCoverage(); return; }
  covLoading = true;
  $("tcCoverage").innerHTML = UI.skeletonRows(4);
  syncCovCtl();
  Promise.all([
    API.get("/api/test-cases/coverage", covQueryParams(0)),
    API.get("/api/test-cases/coverage/summary", covSummaryParams())
  ]).then(function(rs){
    if(seq !== covLoadSeq || tcMode !== "coverage") return;
    covLoading = false;
    applyCoveragePage(rs[0]);
    covSummary = covNormalizeSummary(rs[1]);
    /* 需求详情跳入：自动展开目标需求的工作项覆盖并滚动到该行 */
    var pend = covPendingExpand;
    covPendingExpand = null;
    if(pend){
      var hit = coverageRows.some(function(r){ return r.demandId === pend; });
      if(!hit){ openPendingCoverageDemand(pend, seq); return; }
      covExpanded[pend] = true;
      loadCoverageTasks(pend);   /* 内部会 renderCoverage 并在取回工作项后再渲染 */
      scrollToCovDemand(pend);
      return;
    }
    renderCoverage();
  }).catch(function(ex){
    if(seq !== covLoadSeq || tcMode !== "coverage") return;
    covLoading = false;
    $("tcCoverage").innerHTML = UI.errorState(ex.message || "网络异常");
  });
}
function applyCoveragePage(page){
  var rows = (page && page.items) || [];
  coverageRows = coverageRows.concat(rows);
  covTotal = page && typeof page.total === "number" ? page.total : coverageRows.length;
  covLoadingMore = false;
}
function scrollToCovDemand(demandId){
  var rowEl = $("tcCoverage") && $("tcCoverage").querySelector('[data-cov-demand="' + demandId + '"]');
  if(rowEl){ try{ rowEl.scrollIntoView({ block:"center", behavior:"smooth" }); }catch(e){ rowEl.scrollIntoView(); } }
}
/* 跳入的目标需求不在首个分页里：按 demandId 精确取这一行钉在顶部并展开，不打乱已加载页的 offset */
function openPendingCoverageDemand(demandId, seq){
  API.get("/api/test-cases/coverage", covQueryParams(0, { demandId: demandId, offset: 0, limit: 1 })).then(function(page){
    if(seq !== covLoadSeq || tcMode !== "coverage") return;
    var row = ((page && page.items) || [])[0];
    if(row){
      covPinned = row;
      covExpanded[demandId] = true;
      loadCoverageTasks(demandId);
      scrollToCovDemand(demandId);
    } else {
      renderCoverage();
    }
  }).catch(function(){ if(seq === covLoadSeq && tcMode === "coverage") renderCoverage(); });
}
function loadMoreCoverage(){
  if(covLoading || covLoadingMore || coverageRows.length >= covTotal) return;
  covLoadingMore = true;
  var seq = covLoadSeq;
  renderCoverage();
  API.get("/api/test-cases/coverage", covQueryParams(coverageRows.length)).then(function(page){
    if(seq !== covLoadSeq || tcMode !== "coverage") return;
    applyCoveragePage(page);
    renderCoverage();
  }).catch(function(ex){
    if(seq !== covLoadSeq || tcMode !== "coverage") return;
    covLoadingMore = false;
    renderCoverage();
    toast(ex.message || "加载更多失败", "warn");
  });
}
/* 搜索 / 快筛走服务端重新分页：清掉展开缓存与钉住行，从第一页取 */
function reloadCoverage(){
  if(!covReqIds.length || tcMode !== "coverage") return;
  var seq = ++covLoadSeq;
  resetCoverageView();
  covLoading = true;
  var box = $("tcCoverage");
  if(box) box.innerHTML = UI.skeletonRows(4);
  API.get("/api/test-cases/coverage", covQueryParams(0)).then(function(page){
    if(seq !== covLoadSeq || tcMode !== "coverage") return;
    covLoading = false;
    applyCoveragePage(page);
    renderCoverage();
  }).catch(function(ex){
    if(seq !== covLoadSeq || tcMode !== "coverage") return;
    covLoading = false;
    if(box) box.innerHTML = UI.errorState(ex.message || "网络异常");
  });
}
/* 用例索引：按需求与工作项归组，同时区分“需求级覆盖”（未关联工作项） */
function buildCoverageCaseIndex(items){
  var idx = { byId: {}, byDemand: {}, byTask: {} };
  items.forEach(function(c){
    idx.byId[c.id] = c;
    var dk = c.demandId || "__none__";
    var bucket = idx.byDemand[dk];
    if(!bucket){ bucket = { all: [], direct: [] }; idx.byDemand[dk] = bucket; }
    bucket.all.push(c);
    var tasks = c.tasks || [];
    if(!tasks.length) bucket.direct.push(c);
    tasks.forEach(function(t){
      if(!idx.byTask[t.taskId]) idx.byTask[t.taskId] = [];
      idx.byTask[t.taskId].push(c);
    });
  });
  return idx;
}
function covDirectCases(demandId){
  var idx = covDemandIndex[demandId];
  var b = idx && idx.byDemand ? idx.byDemand[demandId || "__none__"] : null;
  return b ? b.direct : [];
}
/* 0 值走中性：绿色代表有通过、红色代表有失败，0 两者都不代表 */
function covCountHTML(value, cls){
  var n = Number(value) || 0;
  return '<span class="' + cls + (n ? "" : " is-zero") + '">' + n + '</span>';
}
function covCaseChip(c){
  return '<button class="cov-case-chip" type="button" data-cov-case="' + esc(c.id) + '" title="'
    + esc(c.title) + '">'
    + '<span class="cov-case-no">' + esc(caseNoText(c) || "TC") + '</span>'
    + '<span class="cov-case-title">' + esc(c.title) + '</span>'
    + statusBadgeHTML(c.latestStatus)
    + '</button>';
}
function covTaskChildrenHTML(r){
  var demandId = r.demandId;
  var cached = covTaskCache[demandId];
  if(cached === null){
    return '<div class="cov-children"><p class="cov-child-empty">正在加载工作项覆盖…</p></div>';
  }
  if(cached === "error"){
    return '<div class="cov-children"><p class="cov-child-empty">工作项覆盖加载失败，'
      + '<button class="btn sm ghost" type="button" data-cov-retry="' + esc(demandId) + '">重试</button></p></div>';
  }
  var tasks = cached || [];
  var direct = covDirectCases(demandId);
  var idx = covDemandIndex[demandId];
  var taskMeta = covTaskMeta[demandId] || null;
  var caseMeta = covCaseMeta[demandId] || null;
  var html = '<div class="cov-children">';
  if(!tasks.length && !direct.length){
    html += '<p class="cov-child-empty">该需求下还没有工作项，也没有需求级用例。</p></div>';
    return html;
  }
  tasks.forEach(function(t){
    var cases = (idx && idx.byTask[t.taskId]) || [];
    var covered = (t.caseTotal || 0) > 0;
    html += '<div class="cov-wi-block">'
      + '<div class="cov-wi-head">'
      +   '<span class="cov-wi-name"><span class="cov-wi-no">' + esc(itemNoText(t) || "WI") + '</span>'
      +     '<span class="cov-wi-title">' + assocLinkHTML("task", t.taskId, t.taskTitle || "未命名工作项") + '</span>'
      +     taskPublicationHTML(t) + '</span>'
      +   '<span class="cov-wi-count">' + (covered
            ? (t.caseTotal || 0) + ' 条用例 · ' + (t.passed || 0) + ' 通过 · ' + (t.failed || 0) + ' 失败'
              + ((t.untested || 0) ? ' · ' + t.untested + ' 未执行' : "")
            : '未覆盖') + '</span>'
      +   '<span class="mini-tag ' + (covered ? "ok" : "over") + '">' + (covered ? "工作项级覆盖" : "未覆盖") + '</span>'
      + '</div>'
      + (cases.length ? '<div class="cov-wi-cases">' + cases.map(covCaseChip).join("") + '</div>' : "")
      + '</div>';
  });
  html += '<div class="cov-wi-block cov-direct-block">'
    + '<div class="cov-wi-head">'
    +   '<span class="cov-wi-name"><span class="cov-wi-no direct">需求级</span>'
    +     '<span class="cov-wi-title">未关联工作项的用例</span></span>'
    +   '<span class="cov-wi-count">' + (direct.length ? direct.length + ' 条用例' : '无') + '</span>'
    +   '<span class="mini-tag ' + (direct.length ? "mute" : "over") + '">'
    +     (direct.length ? "仅需求级覆盖" : (tasks.length ? "需求级已细化到工作项" : "需求级未覆盖")) + '</span>'
    + '</div>'
    + (direct.length ? '<div class="cov-wi-cases">' + direct.map(covCaseChip).join("") + '</div>' : "")
    + '</div>';
  if(taskMeta && taskMeta.total > tasks.length){
    html += '<p class="cov-child-empty">共 ' + taskMeta.total + ' 项工作项，这里展示前 ' + tasks.length + ' 项；完整清单请到需求详情查看。</p>';
  }
  if(caseMeta && caseMeta.total > caseMeta.loaded){
    html += '<p class="cov-child-empty">该需求共 ' + caseMeta.total + ' 条用例，仅展示前 ' + caseMeta.loaded + ' 条用于展开预览。</p>';
  }
  html += '</div>';
  return html;
}
var COV_RULE = "覆盖率按「该需求至少有一条用例」计算；需求级＝用例只关联需求，工作项级＝用例已细化到具体工作项；0 表示未发生，不代表通过或失败。";
function covMatch(r){
  if(covSearch){
    var q = covSearch.trim().toLowerCase();
    if(q && (r.demandTitle || "").toLowerCase().indexOf(q) === -1) return false;
  }
  if(covOnlyUncovered && (!r.demandId || (r.caseTotal || 0) > 0)) return false;
  if(covOnlyFailed && !(r.failed > 0)) return false;
  return true;
}
function syncCovCtl(){
  var box = $("tcCovCtl");
  if(!box) return;
  box.querySelectorAll("[data-cov-filter]").forEach(function(b){
    var on = b.dataset.covFilter === "uncovered" ? covOnlyUncovered : covOnlyFailed;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  var input = $("tcCovSearch");
  if(input && input.value !== covSearch) input.value = covSearch;
}
function covRowHTML(r, multiScope){
  var rowTotal = r.caseTotal || 0;
  /* 跳过表示本次不适用，从通过率分母里剔除 */
  var base = Math.max(0, rowTotal - (r.skipped || 0));
  var pct = base ? Math.round((r.passed || 0) * 100 / base) : 0;
  var covTxt = !r.demandId ? "—" : (rowTotal ? "已覆盖" : "未覆盖");
  var covCls = !r.demandId ? "mute" : (rowTotal ? "ok" : "over");
  var linked = !!r.demandId;
  var expanded = linked && !!covExpanded[r.demandId];
  var wiCount = linked ? (Number(r.workItemCount) || 0) : 0;
  /* 全部项目概览：同一需求标题可能跨项目重名，行首补项目标签 */
  var prjTag = multiScope && r.reqId
    ? '<i class="cov-prj" title="' + esc(reqNameOf(r.reqId)) + '">' + esc(reqNameOf(r.reqId)) + '</i>' : "";
  var name = '<span class="cov-name"><b>' + prjTag + esc(r.demandTitle || (linked ? "未命名需求" : "未关联需求")) + '</b>'
    + '<small>' + (linked ? esc(demandStatusLabel(r.demandStatus))
        + (wiCount ? ' · 已关联 ' + wiCount + ' 项工作项' : '')
      : '这些用例没有关联需求，仍计入总数与导出') + '</small></span>';
  var toggle = linked
    ? '<button class="cov-toggle" type="button" data-cov-toggle="' + esc(r.demandId) + '"'
      + ' aria-expanded="' + (expanded ? "true" : "false") + '"'
      + ' aria-label="' + (expanded ? "收起" : "展开") + '工作项覆盖">'
      + icon(expanded ? "chevronUp" : "chevronRight", 12) + '</button>'
    : '<span class="cov-toggle space"></span>';
  var aiBtn = linked && !rowTotal && canManageCase(r.reqId || caseReqId)
    ? '<button class="cov-ai" type="button" data-cov-ai="' + esc(r.demandId) + '" title="用 AI 从这条需求补测试用例" aria-label="用 AI 补用例">✦ AI</button>'
    : '';
  /* 未关联需求行给一个直达入口：跳到该项目的用例列表并按「未指定主需求」筛选 */
  var gotoBtn = !linked && r.reqId
    ? '<button class="cov-ai" type="button" data-cov-goto="' + esc(r.reqId) + '" title="查看该项目的未关联需求用例">查看用例</button>'
    : '';
  var row = '<div class="cov-row' + (linked ? " cov-link" : " cov-unlinked") + '"' +
    (linked ? ' role="button" tabindex="0" data-cov-demand="' + esc(r.demandId) + '" title="'
      + (rowTotal ? "查看需求详情" : "该需求还没有用例，点击查看需求详情") + '"' : '') + '>' +
    '<span class="cov-name-cell">' + toggle + name + '</span>' +
    '<span>' + rowTotal + '</span>' +
    covCountHTML(r.passed, "cov-pass") +
    covCountHTML(r.failed, "cov-fail") +
    covCountHTML(r.blocked, "cov-block") +
    covCountHTML(r.skipped, "cov-skip") +
    '<span>' + (r.untested || 0) + '</span>' +
    covCountHTML(r.bugCount, "cov-bug") +
    '<span><i class="cov-bar"><i style="width:' + pct + '%"></i></i>' + pct + '%</span>' +
    '<span class="cov-cover"><span class="mini-tag ' + covCls + '">' + covTxt + '</span>' + aiBtn + gotoBtn + '</span>' +
  '</div>';
  if(expanded) row += covTaskChildrenHTML(r);
  return row;
}
function renderCoverage(){
  var box = $("tcCoverage");
  if(!box) return;
  syncCovCtl();
  var sum = covSummary || { total: 0, covered: 0, pct: 0 };
  var covered = sum.covered || 0, total = sum.total || 0;
  var pct = total ? (sum.pct != null ? sum.pct : Math.round(covered * 100 / total)) : 0;
  var head = '<div class="cov-card-head">'
    + '<span class="cov-card-title">覆盖矩阵</span>'
    + '<span class="cov-card-badge">已覆盖 ' + covered + ' / ' + total + (total ? '（' + pct + '%）' : '') + '</span>'
    + '<span class="spacer"></span>'
    + '<button class="cov-help" type="button" data-cov-help title="查看覆盖口径">' + icon("infoCircle", 13) + ' 覆盖口径</button>'
    + '</div>';
  var foot = '<div class="cov-foot"><span>未关联需求的用例会单列成「未关联需求」，不会从统计里消失。</span>'
    + '<span class="spacer"></span><button class="cov-link" type="button" data-cov-help>查看覆盖口径</button></div>';
  if(!covTotal && !covPinned){
    if(covIsFiltered()){
      box.innerHTML = '<div class="cov-card">' + head
        + '<div class="cov-none"><p>没有符合快筛条件的需求。</p><button class="btn sm" type="button" data-cov-clear>清空快筛</button></div>'
        + foot + '</div>';
      return;
    }
    box.innerHTML = '<div class="cov-card">' + head
      + UI.emptyState({ icon:"checklist", title:"还没有可对照的需求或用例", text:"先录入需求池需求与测试用例，覆盖矩阵会自动汇总。" })
      + foot + '</div>';
    return;
  }
  var visibleRows = (covPinned ? [covPinned] : []).concat(coverageRows).filter(covMatch);
  /* 钉住行已包含在已加载页里时去重 */
  if(covPinned){
    var seen = {};
    visibleRows = visibleRows.filter(function(r){
      var k = (r.reqId || "") + "|" + (r.demandId || "");
      if(seen[k]) return false;
      seen[k] = true;
      return true;
    });
  }
  if(!visibleRows.length){
    box.innerHTML = '<div class="cov-card">' + head
      + '<div class="cov-none"><p>没有符合快筛条件的需求。</p><button class="btn sm" type="button" data-cov-clear>清空快筛</button></div>'
      + foot + '</div>';
    return;
  }
  var multiScope = caseScopeAll && !caseAllProj;
  var rows = visibleRows.map(function(r){ return covRowHTML(r, multiScope); }).join("");
  var moreHTML = "";
  if(coverageRows.length < covTotal){
    moreHTML = '<div class="cov-more"><button class="btn sm tc-load-more" type="button" data-cov-more'
      + (covLoadingMore ? " disabled" : "") + '>'
      + (covLoadingMore ? "加载中…" : "加载更多（已加载 " + coverageRows.length + " / 共 " + covTotal + " 条）")
      + '</button></div>';
  }
  box.innerHTML = '<div class="cov-card">' + head
    + '<div class="cov-table">'
    + '<div class="cov-head"><span>需求</span><span>用例</span><span>通过</span><span>失败</span><span>阻塞</span><span title="本次不执行 / 不适用">跳过</span><span>未执行</span><span title="关联缺陷中未删除、未完成的数量">未关闭缺陷</span><span>通过率</span><span>覆盖</span></div>'
    + rows + '</div>'
    + moreHTML
    + foot + '</div>';
}
/* 覆盖矩阵导出：与列表同口径（当前项目范围的全部需求行，不受快筛影响）；
   列表只加载当前分页，导出时按需逐页取全量再生成 CSV */
function exportCoverageCsv(){
  var reqIds = coverageScopeReqIds();
  if(!reqIds.length){ toast("覆盖矩阵还没有可导出的数据", "warn"); return; }
  var seq = covLoadSeq;
  API.getAllPages("/api/test-cases/coverage", { reqIds: reqIds.join(",") }).then(function(allRows){
    if(seq !== covLoadSeq || tcMode !== "coverage") return;
    if(!allRows || !allRows.length){ toast("覆盖矩阵还没有可导出的数据", "warn"); return; }
    /* 全部项目概览导出补「项目」列，否则同名需求无法区分归属 */
    var multiScope = caseScopeAll && !caseAllProj;
    var rows = [(multiScope ? ["项目"] : []).concat(["需求", "需求状态", "用例", "通过", "失败", "阻塞", "跳过", "未执行", "未关闭缺陷", "通过率", "覆盖"])];
    allRows.forEach(function(r){
      var rowTotal = r.caseTotal || 0;
      var base = Math.max(0, rowTotal - (r.skipped || 0));
      var pct = base ? Math.round((r.passed || 0) * 100 / base) : 0;
      rows.push((multiScope ? [r.reqId ? reqNameOf(r.reqId) : ""] : []).concat([
        r.demandId ? (r.demandTitle || "未命名需求") : "未关联需求",
        r.demandId ? demandStatusLabel(r.demandStatus) : "—",
        rowTotal, r.passed || 0, r.failed || 0, r.blocked || 0, r.skipped || 0, r.untested || 0,
        r.bugCount || 0,
        r.demandId ? pct + "%" : "—",
        r.demandId ? (rowTotal ? "已覆盖" : "未覆盖") : "—"
      ]));
    });
    downloadCsv("覆盖矩阵-" + (tcScopeName() || "全部项目") + ".csv", rows);
    toast("已导出覆盖矩阵 CSV", "fs");
  }).catch(function(ex){ toast(ex.message || "覆盖矩阵导出失败", "warn"); });
}

/* ---------- 测试报告 ---------- */

function reqNameOf(id){
  var hit = (rt.reqList || []).filter(function(r){ return r.id === id; })[0];
  return hit ? hit.name : (id || "");
}
function reportDemandPlain(r){
  var t = (r && r.demandTitle) || "未命名需求";
  return reportIsMulti() && r && r.reqId ? reqNameOf(r.reqId) + " · " + t : t;
}
function reportDemandText(r){ return esc(reportDemandPlain(r)); }
function reportPlanDisplayName(p){
  if(!p) return "";
  var name = p.name || "";
  return reportIsMulti() && p.reqId ? name + "（" + reqNameOf(p.reqId) + "）" : name;
}
function reportNowLabel(){
  return reportScopeValue().kind === "project" ? "项目当前状态" : "所选范围当前状态";
}
/* 发布证据：取本项目最近更新的已完成计划，只读核对发布必测；
   跳过按未执行计，与版本「发布检查」同一口径；取不到不影响项目报告本身。
   统计由 /api/test-plans/evidence 在服务端聚合返回，不再拉全量计划与用例 */
function loadPlanEvidence(reqId){
  return API.get("/api/test-plans/evidence", { reqId: reqId }).catch(function(){ return null; });
}
function tagReportReq(row, reqId){
  if(!row || row.reqId) return row;
  return Object.assign({}, row, { reqId: reqId });
}
function loadReportPart(reqId){
  /* 失败 / 阻塞清单只取首页 100 条做展示；全量导出时再按需逐页取数 */
  return Promise.all([
    API.get("/api/test-cases/stats", { reqId: reqId }),
    API.get("/api/test-cases", { reqId: reqId, status: "failed", offset: 0, limit: 100 }),
    API.get("/api/test-cases", { reqId: reqId, status: "blocked", offset: 0, limit: 100 }),
    API.get("/api/test-cases/run-stats", { reqId: reqId }).catch(function(){ return null; }),
    loadPlanEvidence(reqId),
    API.get("/api/test-cases/effectiveness", { reqId: reqId }).catch(function(){ return null; })
  ]).then(function(rs){
    var ev = rs[4] || null;
    if(ev && ev.plan && !ev.plan.reqId) ev = Object.assign({}, ev, { plan: tagReportReq(ev.plan, reqId) });
    return {
      reqId: reqId,
      stats: rs[0] || {},
      failed: ((rs[1] && rs[1].items) || []).map(function(r){ return tagReportReq(r, reqId); }),
      failedTotal: (rs[1] && rs[1].total) || 0,
      blocked: ((rs[2] && rs[2].items) || []).map(function(r){ return tagReportReq(r, reqId); }),
      blockedTotal: (rs[2] && rs[2].total) || 0,
      runStats: rs[3] || null,
      evidence: ev,
      effectiveness: rs[5] || null
    };
  });
}
function mergeReportStats(parts){
  var out = { total:0, passed:0, failed:0, blocked:0, skipped:0, untested:0, stale30:0, latestAtMin:"", latestAtMax:"" };
  parts.forEach(function(p){
    var s = p.stats || {};
    out.total += Number(s.total) || 0;
    out.passed += Number(s.passed) || 0;
    out.failed += Number(s.failed) || 0;
    out.blocked += Number(s.blocked) || 0;
    out.skipped += Number(s.skipped) || 0;
    out.untested += Number(s.untested) || 0;
    out.stale30 += Number(s.stale30) || 0;
    if(s.latestAtMin && (!out.latestAtMin || String(s.latestAtMin) < String(out.latestAtMin))) out.latestAtMin = s.latestAtMin;
    if(s.latestAtMax && (!out.latestAtMax || String(s.latestAtMax) > String(out.latestAtMax))) out.latestAtMax = s.latestAtMax;
  });
  return out;
}
function mergeReportEffectiveness(parts){
  var has = false;
  var out = { total:0, executed:0, untested:0, passed:0, failed:0, blocked:0, skipped:0, caseWithBug:0, bugRuns:0, stale:0 };
  parts.forEach(function(p){
    var e = p.effectiveness;
    if(!e) return;
    has = true;
    ["total", "executed", "untested", "passed", "failed", "blocked", "skipped", "caseWithBug", "bugRuns", "stale"].forEach(function(k){
      out[k] += Number(e[k]) || 0;
    });
  });
  return has ? out : null;
}
function mergeRunBuckets(parts, dim, order){
  var map = {}, keys = [];
  parts.forEach(function(rs){
    ((rs && rs[dim]) || []).forEach(function(b){
      var key = b.key == null ? "" : String(b.key);
      var cur = map[key];
      if(!cur){
        cur = map[key] = { key:key, label:b.label || "", total:0, passed:0, failed:0, blocked:0, skipped:0, passRate:0 };
        keys.push(key);
      }
      if(!cur.label && b.label) cur.label = b.label;
      cur.total += Number(b.total) || 0;
      cur.passed += Number(b.passed) || 0;
      cur.failed += Number(b.failed) || 0;
      cur.blocked += Number(b.blocked) || 0;
      cur.skipped += Number(b.skipped) || 0;
    });
  });
  var out = keys.map(function(k){
    var b = map[k];
    var denom = b.passed + b.failed + b.blocked;
    b.passRate = denom ? Math.round((b.passed / denom) * 1000) / 10 : 0;
    return b;
  });
  if(order === "round"){
    out.sort(function(a, b){ return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0); });
  }else{
    out.sort(function(a, b){ return b.total - a.total; });
  }
  return out;
}
function mergeReportRunStats(parts){
  var out = { totalRuns:0, byExecutor:[], byEnvironment:[], byRound:[] };
  parts.forEach(function(rs){ out.totalRuns += Number(rs && rs.totalRuns) || 0; });
  out.byExecutor = mergeRunBuckets(parts, "byExecutor", "executor");
  out.byEnvironment = mergeRunBuckets(parts, "byEnvironment", "environment");
  out.byRound = mergeRunBuckets(parts, "byRound", "round");
  return out;
}
function mergeReportEvidence(parts){
  var list = parts.filter(function(p){ return !!p.evidence; });
  if(!list.length) return null;
  var planCount = 0, best = null;
  list.forEach(function(p){
    var ev = p.evidence;
    planCount += Number(ev.planCount) || 0;
    if(ev.plan && (!best || String(ev.plan.updatedAt || "").localeCompare(String(best.ev.plan.updatedAt || "")) > 0)){
      best = { part:p, ev:ev };
    }
  });
  if(!best) return { plan:null, planCount:planCount };
  var plan = best.ev.plan.reqId ? best.ev.plan : tagReportReq(best.ev.plan, best.part.reqId);
  return { plan:plan, planCount:planCount, total:best.ev.total, passed:best.ev.passed, failed:best.ev.failed, untested:best.ev.untested };
}
function mergeReportCases(parts, key){
  var items = [], total = 0;
  parts.forEach(function(p){
    items = items.concat(p[key] || []);
    total += Number(p[key + "Total"]) || 0;
  });
  if(parts.length > 1){
    items.sort(function(a, b){ return String(b.latestAt || "").localeCompare(String(a.latestAt || "")); });
  }
  if(items.length > 100) items = items.slice(0, 100);
  return { items: items, total: total };
}
function loadTestReport(){
  reportZero = true;
  render();
  var box = $("tcReport");
  var reqIds = reportReqIds();
  if(!reqIds.length){
    box.innerHTML = UI.emptyState({
      icon:"folder",
      title: (rt.reqList || []).length ? "所选范围暂无可见项目" : "还没有项目",
      text: (rt.reqList || []).length ? "换一个项目或项目集，再生成测试报告。" : "先在「项目」里创建项目，再生成测试报告。"
    });
    syncTcPageHead();
    return;
  }
  var seq = ++reportSeq;
  var scopeKey = reportScopeKey();
  box.innerHTML = UI.skeletonRows(4);
  /* 骨架期就切到报告页头：导出按钮先以「加载中禁用」出现，避免沿用上一模式的按钮组 */
  syncTcPageHead();
  var reqIdsParam = reqIds.join(",");
  Promise.all([
    Promise.all(reqIds.map(loadReportPart)),
    API.get("/api/test-cases/coverage", { reqIds: reqIdsParam, includeUnlinked: false, offset: 0, limit: REPORT_COV_PAGE }),
    API.get("/api/test-cases/coverage/summary", { reqIds: reqIdsParam })
  ]).then(function(results){
    if(seq !== reportSeq || reportScopeKey() !== scopeKey) return;
    var parts = results[0] || [];
    var one = parts.length === 1 ? parts[0] : null;
    var covPage = results[1] || {};
    var covItems = ((covPage && covPage.items) || []).map(function(r){ return tagReportReq(r, r.reqId); });
    var runParts = [];
    parts.forEach(function(p){ if(p.runStats) runParts.push(p.runStats); });
    var failedMerged = mergeReportCases(parts, "failed");
    var blockedMerged = mergeReportCases(parts, "blocked");
    reportData = {
      stats: one ? one.stats : mergeReportStats(parts),
      failed: one ? one.failed : failedMerged.items,
      failedTotal: one ? one.failedTotal : failedMerged.total,
      blocked: one ? one.blocked : blockedMerged.items,
      blockedTotal: one ? one.blockedTotal : blockedMerged.total,
      coverage: covItems,
      coverageTotal: typeof covPage.total === "number" ? covPage.total : covItems.length,
      coverageHasMore: !!covPage.hasMore,
      coverageSummary: results[2] ? covNormalizeSummary(results[2]) : coverageSummary(covItems),
      coverageLoading: false,
      runStats: one ? one.runStats : (runParts.length ? mergeReportRunStats(runParts) : null),
      evidence: one ? one.evidence : mergeReportEvidence(parts),
      effectiveness: one ? one.effectiveness : mergeReportEffectiveness(parts),
      generatedAt: new Date()
    };
    renderTestReport();
  }).catch(function(ex){
    if(seq !== reportSeq) return;
    reportZero = true;
    box.innerHTML = UI.errorState(ex.message || "测试报告加载失败");
    syncTcPageHead();
  });
}
/* 报告需求覆盖汇总：优先后端聚合，缺失时按已加载行兜底计算 */
function reportCoverageSummary(){
  if(reportData && reportData.coverageSummary) return reportData.coverageSummary;
  return coverageSummary((reportData && reportData.coverage) || []);
}
function coverageSummary(rows){
  var total = 0, covered = 0, executed = 0, verified = 0;
  (rows || []).forEach(function(r){
    if(!r.demandId) return;
    total++;
    var caseTotal = Number(r.caseTotal) || 0;
    var passed = Number(r.passed) || 0;
    var failed = Number(r.failed) || 0;
    var blocked = Number(r.blocked) || 0;
    var skipped = Number(r.skipped) || 0;
    var untested = Math.max(0, caseTotal - passed - failed - blocked - skipped);
    if(caseTotal > 0) covered++;
    if(passed + failed + blocked + skipped > 0) executed++;
    if(caseTotal > 0 && passed > 0 && failed === 0 && blocked === 0 && untested === 0) verified++;
  });
  return {
    total: total, covered: covered, executed: executed, verified: verified,
    pct: total ? Math.round(covered * 100 / total) : 0
  };
}
/* 单需求覆盖分层：未覆盖(无用例) / 有用例未执行 / 已执行未全过 / 全通过 */
function covLevel(r){
  var caseTotal = Number(r && r.caseTotal) || 0;
  var passed = Number(r && r.passed) || 0;
  var failed = Number(r && r.failed) || 0;
  var blocked = Number(r && r.blocked) || 0;
  var skipped = Number(r && r.skipped) || 0;
  var untested = Math.max(0, caseTotal - passed - failed - blocked - skipped);
  if(!caseTotal) return { key:"none", text:"未覆盖" };
  if(passed > 0 && failed === 0 && blocked === 0 && untested === 0) return { key:"ok", text:"全通过" };
  if(passed + failed + blocked + skipped > 0) return { key:"run", text:"已执行" };
  return { key:"case", text:"有用例" };
}
function fmtShortDay(v){
  if(!v) return "";
  var d = new Date(v);
  if(isNaN(d.getTime())) return "";
  var m = d.getMonth() + 1, day = d.getDate();
  return (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
}
function reportSpanText(){
  var s = (reportData && reportData.stats) || {};
  if(!s.latestAtMin || !s.latestAtMax) return "还没有执行时间";
  var stale = Number(s.stale30) || 0;
  return "最近执行 " + fmtShortDay(s.latestAtMin) + " ~ " + fmtShortDay(s.latestAtMax)
    + " · " + (stale ? (stale + " 条超 30 天未跑") : "都在 30 天内跑过");
}
function daysSince(v){
  if(!v) return null;
  var t = new Date(String(v).replace(" ", "T")).getTime();
  if(isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}
function reportBugStats(rows){
  var stat = { withBug: 0, open: 0, retest: 0, canceled: 0, fixed: 0, noBug: 0, severity: {} };
  (rows || []).forEach(function(c){
    if(!c.latestBugTaskId){ stat.noBug++; return; }
    stat.withBug++;
    /* 待复测与列表行同口径：缺陷已修复 + 最近执行仍是失败 + 这次失败挂的就是该缺陷；
       修好后已经复跑通过的，只算「已修复」，不再提示复测 */
    if(c.latestBugColumn === "done"){
      if(c.latestStatus === "failed" && latestRunUsesBug(c)) stat.retest++;
      else stat.fixed++;
    }
    else if(c.latestBugColumn === "canceled") stat.canceled++;
    else stat.open++;
    if(c.latestBugSeverity) stat.severity[c.latestBugSeverity] = (stat.severity[c.latestBugSeverity] || 0) + 1;
  });
  return stat;
}
function bugStateText(c){
  if(!c || !c.latestBugTaskId) return "";
  if(c.latestBugColumn === "done"){
    return c.latestStatus === "failed" && latestRunUsesBug(c) ? "已修复·待复测" : "已修复";
  }
  if(c.latestBugColumn === "canceled") return "已取消";
  return "处理中";
}
function topNote(rows){
  var counts = {}, best = "";
  (rows || []).forEach(function(c){
    var n = (c.latestNote || "").trim();
    if(!n) return;
    var k = n.length > 18 ? n.slice(0, 18) + "…" : n;
    counts[k] = (counts[k] || 0) + 1;
    if(!best || counts[k] > counts[best]) best = k;
  });
  return best;
}
function defectBriefHTML(rows, sampleNote){
  var b = reportBugStats(rows);
  if(!b.withBug && !b.noBug) return "";
  var tags = [];
  if(b.open) tags.push('<span class="mini-tag over">未关闭 ' + b.open + '</span>');
  if(b.retest) tags.push('<span class="mini-tag warn">待复测 ' + b.retest + '</span>');
  if(b.canceled) tags.push('<span class="mini-tag mute">已取消 ' + b.canceled + '</span>');
  if(b.noBug) tags.push('<span class="mini-tag mute">未转缺陷 ' + b.noBug + '</span>');
  dictOptions("severity").forEach(function(o){
    if(b.severity[o.value]) tags.push('<span class="rep-bugsev">' + severityBadgeHTML(o.value) + ' ×' + b.severity[o.value] + '</span>');
  });
  return '<div class="rep-bugbrief"><span class="rep-bugbrief-k">缺陷</span>' + tags.join("")
    + (sampleNote ? '<span class="foot-note">' + esc(sampleNote) + '</span>' : '') + '</div>';
}
function defectBriefText(rows){
  var b = reportBugStats(rows);
  if(!b.withBug && !b.noBug) return "";
  var parts = [];
  if(b.open) parts.push("未关闭 " + b.open);
  if(b.retest) parts.push("待复测 " + b.retest);
  if(b.canceled) parts.push("已取消 " + b.canceled);
  if(b.noBug) parts.push("未转缺陷 " + b.noBug);
  var sevs = dictOptions("severity").filter(function(o){ return b.severity[o.value]; })
    .map(function(o){ return o.label + " " + b.severity[o.value]; });
  return "缺陷：" + parts.join(" · ") + (sevs.length ? "；严重度 " + sevs.join(" / ") : "");
}
function caseMetaLine(c){
  var parts = [];
  if(reportIsMulti() && c.reqId) parts.push("项目：" + esc(reqNameOf(c.reqId)));
  if(c.module) parts.push(esc(c.module));
  if(c.priority) parts.push(esc(priName(c.priority)));
  if(c.latestBy) parts.push(esc(c.latestBy + (c.latestAt ? " · " + fmtTs(c.latestAt) : "")));
  if(c.demandTitle) parts.push("需求：" + assocLinkHTML("demand", c.demandId, c.demandTitle));
  return parts.join(" · ");
}
function latestRunUsesBug(c){ return !!c.latestBugTaskId && (c.latestRunBugTaskId === undefined || c.latestRunBugTaskId === c.latestBugTaskId); }
function latestRunNeedsDefect(c){
  return c.latestStatus === "failed" && (!c.latestBugTaskId || c.latestRunBugTaskId === null);
}
function reportCaseRow(c, kind){
  var bug = c.latestBugTaskId
    ? severityBadgeHTML(c.latestBugSeverity)
      + '<button class="btn sm ghost" type="button" data-report-bug="' + esc(c.id) + '" title="打开关联缺陷：' + esc(c.latestBugTaskTitle || c.latestBugTaskId) + '">'
      + '缺陷' + (c.latestBugItemNo ? ' ' + itemNoText(c.latestBugItemNo) : '') + ' · ' + esc(bugStateText(c))
      + (c.latestBugOwner ? ' · ' + esc(cut(c.latestBugOwner, 8)) : '') + '</button>'
    : "";
  var defect = latestRunNeedsDefect(c) && canFileDefect(c.reqId || caseReqId)
    ? '<button class="btn sm ghost danger" type="button" data-report-defect="' + esc(c.id) + '">转缺陷</button>'
    : "";
  var ev = c.latestEvidenceCount
    ? '<button class="btn sm ghost" type="button" data-report-runs="' + esc(c.id) + '" title="查看执行历史与证据">证据 ' + c.latestEvidenceCount + '</button>'
    : '<button class="btn sm ghost" type="button" data-report-runs="' + esc(c.id) + '" title="查看执行历史">记录</button>';
  return '<div class="rep-row ' + kind + '">'
    + statusBadgeHTML(c.latestStatus)
    + '<div class="rep-main"><button class="rep-title" type="button" data-report-case="' + esc(c.id) + '" title="打开用例"><b>'
    + (caseNoText(c) ? '<span class="rep-no">' + esc(caseNoText(c)) + '</span> ' : '')
    + esc(c.title) + '</b></button><small>' + caseMetaLine(c) + '</small>'
    + (c.latestNote ? '<span class="rep-note">' + esc(c.latestNote) + '</span>' : '')
    + '</div>'
    + '<div class="rep-acts">' + defect + bug + ev + '</div>'
    + '</div>';
}
function reportCaseById(id){
  var pools = [reportData && reportData.failed, reportData && reportData.blocked];
  for(var i = 0; i < pools.length; i++){
    var list = pools[i] || [];
    for(var j = 0; j < list.length; j++) if(list[j].id === id) return list[j];
  }
  return null;
}
/* 报告里的用例可能不在当前列表里：按 id 直接取单条（含权限校验），打开前补齐 reqId 供元信息展示 */
function openReportCase(id, meta){
  if(caseById(id)){ openCaseDetail(id); return; }
  meta = meta || reportCaseById(id) || repDrillCaseById(id);
  var scopeKey = reportScopeKey();
  API.get("/api/test-cases/" + encodeURIComponent(id)).then(function(c){
    if(scopeKey !== reportScopeKey()) return;
    if(!c){ toast("用例不存在或无权查看", "warn"); return; }
    if(!caseById(c.id)) cases.push(c.reqId ? c : tagReportReq(c, (meta && meta.reqId) || caseReqId));
    openCaseDetail(c.id);
  }).catch(function(ex){ toast(ex.message || "用例加载失败", "warn"); });
}
function runStatsBucketRow(b, dim){
  var rate = Math.round(b.passRate || 0);
  var dist = '<span class="rs-d" title="通过 / 失败 / 阻塞 / 跳过">'
    + '<span><i class="rs-dot ok"></i>' + (b.passed || 0) + '</span>'
    + '<span><i class="rs-dot over"></i>' + (b.failed || 0) + '</span>'
    + '<span><i class="rs-dot warn"></i>' + (b.blocked || 0) + '</span>'
    + '<span><i class="rs-dot mute"></i>' + (b.skipped || 0) + '</span>'
    + '</span>';
  var key = b.key == null ? "" : String(b.key);
  var label = b.label || "";
  return '<div class="rs-row is-drill" role="button" tabindex="0"'
    + ' data-rs-drill="' + esc(dim) + '" data-rs-key="' + esc(key) + '"'
    + ' data-rs-label="' + esc(label) + '" data-rs-total="' + (b.total || 0) + '"'
    + ' title="点击查看「' + esc(label) + '」的 ' + (b.total || 0) + ' 条执行明细">'
    + '<span class="rs-label">' + esc(label || "—") + '</span>'
    + '<span class="rs-total">' + (b.total || 0) + ' 次</span>'
    + '<span class="rs-bar" title="通过率 ' + rate + '%（跳过不计入分母）"><i style="width:' + rate + '%"></i></span>'
    + '<span class="rs-rate">' + rate + '%</span>'
    + dist
    + '</div>';
}
function runStatsCol(title, buckets, dim){
  return '<div class="rs-col"><h4>' + title + '</h4>'
    + (buckets && buckets.length
      ? '<div class="rs-rows">' + buckets.map(function(b){ return runStatsBucketRow(b, dim); }).join("") + '</div>'
      : '<p class="rep-empty">暂无执行记录</p>')
    + '</div>';
}
/* 执行流水聚合：按执行人 / 环境 / 执行次数的通过率，补充「每用例最近一次」概览之外的过程视角；点桶下钻看流水明细 */
function runStatsSection(rs){
  if(!rs || !rs.totalRuns) return "";
  return '<section class="rep-section rep-runstats" id="repRunStats">'
    + '<div class="rep-section-head"><b>执行统计</b><span>共 ' + rs.totalRuns + ' 次执行 · 按全部执行流水聚合</span></div>'
    + '<div class="rs-grid">'
    + runStatsCol("按执行人", rs.byExecutor, "executor")
    + runStatsCol("按环境", rs.byEnvironment, "environment")
    + runStatsCol("按执行次数", rs.byRound, "round")
    + '</div>'
    + '<div class="rs-drill" id="rsDrill" hidden></div>'
    + '<p class="foot-note">通过率 = 通过 / (通过+失败+阻塞)，跳过不计入分母；分布依次为 <i class="rs-dot ok"></i>通过 <i class="rs-dot over"></i>失败 <i class="rs-dot warn"></i>阻塞 <i class="rs-dot mute"></i>跳过。执行次数按用例内第 N 次执行分桶，不是团队测试轮次；点击任一统计桶可下钻查看执行流水明细。</p>'
    + '</section>';
}
/* ---------- 执行统计下钻：桶内执行流水明细（口径同聚合，全部流水非最近一轮） ---------- */
var runDrillSeq = 0;
var runDrillRows = [];
var runDrillMeta = null;
function drillRoundText(n){
  var k = Number(n) || 0;
  return k <= 1 ? "首次" : "第 " + k + " 次";
}
function closeRunDrill(){
  runDrillSeq++;
  runDrillRows = [];
  runDrillMeta = null;
  var panel = $("rsDrill");
  if(panel){ panel.hidden = true; panel.innerHTML = ""; }
  var active = document.querySelector(".rs-row.is-active");
  if(active) active.classList.remove("is-active");
}
function openRunDrill(dim, key, label, total, rowEl){
  var panel = $("rsDrill");
  var reqIds = reportReqIds();
  if(!panel || !reqIds.length) return;
  if(rowEl && rowEl.classList.contains("is-active")){ closeRunDrill(); return; }
  var prev = document.querySelector(".rs-row.is-active");
  if(prev) prev.classList.remove("is-active");
  if(rowEl) rowEl.classList.add("is-active");
  var dimName = { executor:"按执行人", environment:"按环境", round:"按执行次数" }[dim] || dim;
  runDrillMeta = { dim: dim, key: key, label: label, total: total || 0, multi: reqIds.length > 1, reqIds: reqIds.slice() };
  runDrillRows = [];
  panel.hidden = false;
  panel.innerHTML = '<div class="rs-drill-head"><b>' + esc(dimName) + ' · ' + esc(label || "—") + '</b>'
    + '<span class="rs-drill-count">' + (total || 0) + ' 次执行</span>'
    + '<span class="rs-drill-acts">'
    + '<button class="btn sm ghost" type="button" data-rs-drill-export disabled title="导出当前统计桶的执行流水明细 CSV">导出明细 CSV</button>'
    + '<button class="btn sm ghost" type="button" data-rs-drill-close>返回统计</button>'
    + '</span></div>'
    + '<div class="rs-drill-body">' + UI.skeletonRows(3) + '</div>';
  panel.scrollIntoView({ block:"nearest", behavior:"smooth" });
  var seq = ++runDrillSeq;
  var scopeKey = reportScopeKey();
  var multi = reqIds.length > 1;
  /* 面板只取前 100 条用于展示；导出明细在点击时再按需逐页取全量 */
  Promise.all(reqIds.map(function(reqId){
    return API.get("/api/test-cases/run-stats/drill", { reqId: reqId, dim: dim, key: key, offset: 0, limit: 100 }).then(function(page){
      return {
        items: ((page && page.items) || []).map(function(r){ return tagReportReq(r, reqId); }),
        total: (page && page.total) || 0
      };
    });
  })).then(function(parts){
    if(seq !== runDrillSeq || reportScopeKey() !== scopeKey) return;
    var rows = [], grandTotal = 0;
    parts.forEach(function(p){ rows = rows.concat(p.items); grandTotal += p.total; });
    if(multi) rows.sort(function(a, b){ return String(b.createdAt || "").localeCompare(String(a.createdAt || "")); });
    if(rows.length > 100) rows = rows.slice(0, 100);
    if(runDrillMeta && runDrillMeta.dim === dim && runDrillMeta.key === key){
      runDrillMeta.total = grandTotal || runDrillMeta.total;
    }
    renderRunDrill(rows, grandTotal || total || 0);
  }).catch(function(ex){
    if(seq !== runDrillSeq) return;
    var body = panel.querySelector(".rs-drill-body");
    if(body) body.innerHTML = UI.errorState(ex.message || "执行明细加载失败");
  });
}
function renderRunDrill(rows, total){
  var panel = $("rsDrill");
  if(!panel) return;
  var body = panel.querySelector(".rs-drill-body");
  if(!body) return;
  runDrillRows = rows || [];
  var exportBtn = panel.querySelector("[data-rs-drill-export]");
  if(exportBtn) exportBtn.disabled = !runDrillRows.length;
  if(!rows.length){
    body.innerHTML = '<p class="rep-empty">该统计桶下没有执行流水。</p>';
    return;
  }
  var multi = !!(runDrillMeta && runDrillMeta.multi);
  var head = '<tr>' + (multi ? '<th>项目</th>' : '') + '<th>用例</th><th>结果</th><th>执行人</th><th>环境</th><th>轮次</th><th>执行时间</th><th>备注</th><th>缺陷</th></tr>';
  var trs = rows.map(function(r){
    var no = caseNoText(r);
    var caseBtn = '<button class="rs-drill-case" type="button" data-rs-drill-case="' + esc(r.caseId) + '"'
      + ' data-rs-drill-title="' + esc(r.caseTitle || "") + '" title="查看执行历史与证据">'
      + (no ? '<span class="rs-drill-no">' + esc(no) + '</span>' : '')
      + '<span class="rs-drill-ct">' + esc(r.caseTitle || "（无标题）") + '</span></button>';
    var bug = r.bugTaskId
      ? '<button class="btn sm ghost" type="button" data-rs-drill-bug="' + esc(r.bugTaskId) + '" title="打开关联缺陷">'
        + esc(cut(r.bugTaskTitle || r.bugTaskId, 14)) + '</button>'
      : '<span class="rs-drill-mute">—</span>';
    return '<tr>'
      + (multi ? '<td>' + esc(reqNameOf(r.reqId)) + '</td>' : '')
      + '<td class="rs-drill-td-case">' + caseBtn + '</td>'
      + '<td>' + statusBadgeHTML(r.status) + '</td>'
      + '<td>' + (r.executedBy ? esc(r.executedBy) : '<span class="rs-drill-mute">未记录</span>') + '</td>'
      + '<td>' + (r.environment ? '<span class="run-env" title="' + esc(r.environment) + '">' + esc(r.environment) + '</span>' : '<span class="rs-drill-mute">未记录</span>') + '</td>'
      + '<td>' + esc(drillRoundText(r.round)) + '</td>'
      + '<td class="rs-drill-time">' + esc(fmtTs(r.createdAt) || "—") + '</td>'
      + '<td class="rs-drill-note">' + (r.note ? '<span title="' + esc(r.note) + '">' + esc(r.note) + '</span>' : '<span class="rs-drill-mute">—</span>') + '</td>'
      + '<td>' + bug + '</td>'
      + '</tr>';
  }).join("");
  var more = total > rows.length
    ? '<p class="foot-note rs-drill-more">共 ' + total + ' 次执行，按时间倒序展示前 ' + rows.length + ' 条。</p>'
    : "";
  body.innerHTML = '<table class="rs-drill-table"><thead>' + head + '</thead><tbody>' + trs + '</tbody></table>' + more;
}
/* 下钻明细导出：与面板同口径（当前桶全部流水），点击时按需逐页取全量；缺陷列带可点回链 URL */
function exportRunDrillCsv(){
  if(!runDrillMeta || !runDrillRows.length){ toast("暂无可导出的执行明细", "warn"); return; }
  var m = runDrillMeta;
  var reqIds = m.reqIds && m.reqIds.length ? m.reqIds.slice() : reportReqIds();
  if(!reqIds.length){ toast("暂无可导出的执行明细", "warn"); return; }
  var multi = !!m.multi;
  var dimName = { executor:"按执行人", environment:"按环境", round:"按执行次数" }[m.dim] || m.dim;
  Promise.all(reqIds.map(function(reqId){
    return API.getAllPages("/api/test-cases/run-stats/drill", { reqId: reqId, dim: m.dim, key: m.key }).then(function(list){
      return (list || []).map(function(r){ return tagReportReq(r, reqId); });
    });
  })).then(function(lists){
    var full = [];
    lists.forEach(function(list){ full = full.concat(list); });
    if(multi) full.sort(function(a, b){ return String(b.createdAt || "").localeCompare(String(a.createdAt || "")); });
    if(!full.length){ toast("暂无可导出的执行明细", "warn"); return; }
    var rows = [
      ["执行明细", dimName + " · " + (m.label || "—")],
      multi ? ["报告范围", reportScopeName()] : ["项目", reqNameOf(caseReqId)],
      ["统计桶执行次数", m.total],
      ["导出条数", full.length],
      ["生成时间", new Date().toLocaleString("zh-CN", { hour12: false })],
      [],
      multi
        ? ["用例编号", "项目", "用例", "结果", "执行人", "环境", "轮次", "执行时间", "备注", "缺陷编号", "缺陷标题", "缺陷链接"]
        : ["用例编号", "用例", "结果", "执行人", "环境", "轮次", "执行时间", "备注", "缺陷编号", "缺陷标题", "缺陷链接"]
    ];
    full.forEach(function(r){
      rows.push((multi ? [
        caseNoText(r) || "",
        reqNameOf(r.reqId)
      ] : [
        caseNoText(r) || ""
      ]).concat([
        r.caseTitle || "",
        STATUS_LABEL[r.status] || r.status || "",
        r.executedBy || "",
        r.environment || "",
        drillRoundText(r.round),
        fmtTs(r.createdAt) || "",
        r.note || "",
        r.bugTaskId || "",
        r.bugTaskTitle || "",
        r.bugTaskId ? taskLink(r.bugTaskId) : ""
      ]));
    });
    var safe = function(s){ return String(s || "").replace(/[\\/:*?"<>|]/g, "-"); };
    downloadCsv("执行明细-" + safe(reportScopeName()) + "-" + safe(dimName) + "-" + safe(m.label) + ".csv", rows);
    toast("已导出执行明细 CSV", "fs");
  }).catch(function(ex){ toast(ex.message || "执行明细导出失败", "warn"); });
}
/* ---------- KPI 卡下钻：本轮执行明细 / 需求覆盖明细（弹层，口径同报告卡片） ---------- */
var repDrill = { kind:"", filter:"", reqIds:[], seq:0, cache:{}, items:[] };
function repDrillRate(s){
  var base = Math.max(0, (s.total || 0) - (s.skipped || 0));
  return base ? Math.round((s.passed || 0) * 100 / base) : 0;
}
function repDrillTexts(kind){
  var s = (reportData && reportData.stats) || {};
  if(kind === "coverage"){
    var cov = reportCoverageSummary();
    return {
      title: "需求覆盖明细",
      desc: cov.covered + " / " + cov.total + " 条需求有至少 1 条用例 · 未覆盖 " + Math.max(0, cov.total - cov.covered) + " 条 · 点击需求打开详情"
    };
  }
  var executed = Math.max(0, (s.total || 0) - (s.untested || 0));
  return {
    title: kind === "failed" ? "失败用例" : (kind === "blocked" ? "阻塞用例" : (kind === "skipped" ? "跳过用例" : "本轮执行明细")),
    desc: "本轮执行 " + executed + " 条 · 通过 " + (s.passed || 0) + " · 失败 " + (s.failed || 0)
      + " · 阻塞 " + (s.blocked || 0) + " · 跳过 " + (s.skipped || 0)
      + " · 通过率 " + repDrillRate(s) + "%（跳过不计入分母）"
  };
}
function repDrillChipsHTML(){
  var chips;
  if(repDrill.kind === "coverage"){
    var cov = reportCoverageSummary();
    chips = [["uncovered", "未覆盖", Math.max(0, cov.total - cov.covered)], ["covered", "已覆盖", cov.covered]];
  }else{
    var s = reportData.stats || {};
    chips = [["passed", "通过", s.passed || 0], ["failed", "失败", s.failed || 0],
      ["blocked", "阻塞", s.blocked || 0], ["skipped", "跳过", s.skipped || 0]];
  }
  return chips.map(function(it){
    var on = it[0] === repDrill.filter;
    return '<button class="tc-cov-chip' + (on ? " on" : "") + '" type="button" aria-pressed="' + on + '"'
      + ' data-rep-drill-chip="' + it[0] + '">' + it[1] + '<span class="n">' + it[2] + '</span></button>';
  }).join("");
}
/* 覆盖下钻按层取首页 100 条：未覆盖 / 已覆盖由服务端筛选，弹层不做全量渲染 */
function repDrillCoverageFetch(scope){
  var reqIds = repDrill.reqIds || [];
  var key = reqIds.join(",") + "|coverage|" + scope;
  if(repDrill.cache[key]) return Promise.resolve(repDrill.cache[key]);
  return API.get("/api/test-cases/coverage", {
    reqIds: reqIds.join(","), scope: scope, includeUnlinked: false, offset: 0, limit: 100
  }).then(function(page){
    var data = {
      items: ((page && page.items) || []).filter(function(r){ return r.demandId; }),
      total: (page && page.total) || 0
    };
    repDrill.cache[key] = data;
    return data;
  });
}
function repDrillCoverageHTML(data, scope){
  var rows = (data && data.items) || [];
  var wantCovered = scope === "covered";
  if(!rows.length) return '<p class="rep-empty">' + (wantCovered ? "还没有任何需求被用例覆盖。" : "所有需求都至少有一条用例。") + '</p>';
  return '<div class="rep-cov">' + rows.map(function(r){
    var ok = (r.caseTotal || 0) > 0;
    return '<div class="rep-cov-row rep-cov-link" role="button" tabindex="0" data-cov-demand="' + esc(r.demandId) + '" title="查看需求详情"><span>' + reportDemandText(r) + '</span>'
      + '<span>' + (r.caseTotal || 0) + ' 用例 · ' + (r.passed || 0) + ' 通过 · ' + (r.failed || 0) + ' 失败'
      + (r.skipped ? ' · ' + r.skipped + ' 跳过' : '') + '</span>'
      + '<span class="mini-tag ' + (ok ? "ok" : "over") + '">' + (ok ? "已覆盖" : "未覆盖") + '</span></div>';
  }).join("") + '</div>'
    + '<p class="foot-note rep-drill-more">0 表示未发生，不代表通过或失败。'
    + ((data.total || 0) > rows.length ? ' 共 ' + data.total + ' 条，当前展示前 ' + rows.length + ' 条。' : '') + '</p>';
}
function repDrillEmptyText(status){
  return { passed:"本轮没有通过的用例。", failed:"本轮没有失败用例。", blocked:"本轮没有阻塞用例。", skipped:"本轮没有跳过的用例。" }[status] || "没有匹配的用例。";
}
/* 单结果取前 100 条：通过类用例量可能很大，弹层不做全量渲染 */
function repDrillFetch(status){
  var reqIds = repDrill.reqIds || [];
  var key = reqIds.join(",") + "|" + status;
  if(repDrill.cache[key]) return Promise.resolve(repDrill.cache[key]);
  return Promise.all(reqIds.map(function(reqId){
    return API.get("/api/test-cases", { reqId: reqId, status: status, sort: "executed", sortDir: "desc", offset: 0, limit: 100 })
      .then(function(page){
        return {
          items: ((page && page.items) || []).map(function(c){ return tagReportReq(c, reqId); }),
          total: (page && page.total) || 0
        };
      });
  })).then(function(parts){
    var items = [], total = 0;
    parts.forEach(function(p){ items = items.concat(p.items); total += p.total; });
    if(parts.length > 1){
      items.sort(function(a, b){ return String(b.latestAt || "").localeCompare(String(a.latestAt || "")); });
      items = items.slice(0, 100);
    }
    var data = { items: items, total: total };
    repDrill.cache[key] = data;
    return data;
  });
}
function repDrillCaseHTML(data, status){
  repDrill.items = data.items || [];
  if(!repDrill.items.length) return '<p class="rep-empty">' + repDrillEmptyText(status) + '</p>';
  var kind = status === "failed" ? "fail" : (status === "blocked" ? "block" : "");
  var body = repDrill.items.map(function(c){ return reportCaseRow(c, kind); }).join("");
  return body + (data.total > repDrill.items.length
    ? '<p class="foot-note rep-drill-more">共 ' + data.total + ' 条，按最近执行时间展示前 ' + repDrill.items.length + ' 条。</p>'
    : "");
}
function renderRepDrillBody(){
  var body = $("repDrillBody");
  if(!body || !reportData) return;
  var seq = ++repDrill.seq;
  repDrill.items = [];
  if(repDrill.kind === "coverage"){
    var scope = repDrill.filter === "covered" ? "covered" : "uncovered";
    body.innerHTML = UI.skeletonRows(4);
    repDrillCoverageFetch(scope).then(function(data){
      if(seq !== repDrill.seq) return;
      body.innerHTML = repDrillCoverageHTML(data, scope);
    }).catch(function(ex){
      if(seq !== repDrill.seq) return;
      body.innerHTML = UI.errorState((ex && ex.message) || "明细加载失败");
    });
    return;
  }
  var status = repDrill.filter;
  body.innerHTML = UI.skeletonRows(4);
  repDrillFetch(status).then(function(data){
    if(seq !== repDrill.seq) return;
    body.innerHTML = repDrillCaseHTML(data, status);
  }).catch(function(ex){
    if(seq !== repDrill.seq) return;
    body.innerHTML = UI.errorState((ex && ex.message) || "明细加载失败");
  });
}
function openRepDrill(kind){
  var reqIds = reportReqIds();
  if(!reportData || !reqIds.length) return;
  var dlg = $("dlgRepDrill");
  if(!dlg) return;
  repDrill.kind = kind === "coverage" ? "coverage" : "cases";
  repDrill.filter = kind === "coverage" ? "uncovered" : (kind === "failed" ? "failed" : (kind === "blocked" ? "blocked" : (kind === "skipped" ? "skipped" : "passed")));
  repDrill.reqIds = reqIds;
  repDrill.cache = {};
  var t = repDrillTexts(kind);
  $("repDrillTitle").textContent = t.title;
  $("repDrillSub").textContent = t.desc;
  $("repDrillChips").innerHTML = repDrillChipsHTML();
  renderRepDrillBody();
  UI.openModal(dlg, "[data-rep-drill-chip].on");
}
function closeRepDrill(){
  var dlg = $("dlgRepDrill");
  if(dlg) UI.closeModal(dlg);
}
function switchRepDrillFilter(value){
  if(!value || repDrill.filter === value) return;
  repDrill.filter = value;
  var chips = $("repDrillChips");
  if(chips) chips.innerHTML = repDrillChipsHTML();
  renderRepDrillBody();
}
function repDrillCaseById(id){
  for(var i = 0; i < repDrill.items.length; i++) if(repDrill.items[i].id === id) return repDrill.items[i];
  return null;
}
function planEvidenceHTML(ev){
  if(!ev || !ev.plan){
    return '<section class="rep-section rep-evidence" id="repEvidence">'
      + '<div class="rep-section-head"><b>最近完成计划</b><span>参考 · 非放行依据</span></div>'
      + '<p class="rep-empty">完成并标记一个测试计划后，这里显示该计划的发布必测结果；发布放行以版本「发布检查」按版本全部计划核对为准。</p></section>';
  }
  var p = ev.plan;
  var pct = ev.total ? Math.round(ev.passed * 100 / ev.total) : 0;
  var age = daysSince(p.updatedAt);
  var stale = age !== null && age > 14;
  return '<section class="rep-section rep-evidence" id="repEvidence">'
    + '<div class="rep-section-head"><b>最近完成计划</b><span>参考 · 非放行依据</span></div>'
    + '<div class="rep-evidence-body">'
    + '<div class="rep-evidence-main"><b>' + esc(p.name) + '</b><small>'
    + (reportIsMulti() && p.reqId ? esc(reqNameOf(p.reqId)) + ' · ' : '')
    + planBadgeHTML(p.status)
    + ' · 更新于 ' + esc(p.updatedAt ? fmtTs(p.updatedAt) : "—")
    + (age !== null ? ' · 距今 ' + age + ' 天' : '') + '</small>'
    + (stale ? '<span class="rep-stale">已超过 14 天，建议核对当前版本「发布检查」</span>' : '') + '</div>'
    + '<div class="rep-evidence-kpi"><div class="v">' + (ev.total ? pct + '<small>%</small>' : "—")
    + '</div><small>' + (ev.total ? ('发布必测通过 ' + ev.passed + ' / ' + ev.total) : '未标注发布必测') + '</small></div>'
    + '<div class="rep-evidence-meta">失败/阻塞 <b>' + ev.failed + '</b> · 未执行/跳过 <b>' + ev.untested + '</b></div>'
    + '<button class="btn sm ghost" type="button" data-rep-evidence-plan="' + esc(p.id) + '">查看计划</button>'
    + '</div>'
    + (ev.total ? '' : '<p class="foot-note">该计划还没有标注「发布必测」的用例。</p>')
    + '<p class="foot-note">口径：' + (reportIsMulti() ? '取所选范围内最近更新的已完成计划' : '取本项目最近更新的已完成计划') + '，只作参考；发布必测跳过按未执行计。发布放行以版本「发布检查」为准。</p>'
    + '</section>';
}
function openPlanFromReport(id){
  if(!id) return;
  planPendingOpen = id;
  if(tcMode === "plans") openPlanDetail(id);
  else setTcMode("plans");
}
/* 报告页的「按计划导出」：只列已完成计划，落到计划详情导出轮次报告 */
function openReportPlanPicker(anchor){
  var reqIds = reportReqIds();
  if(!reqIds.length){ toast("先选择项目，再按计划导出", "warn"); return; }
  var seq = reportSeq;
  var scopeKey = reportScopeKey();
  Promise.all(reqIds.map(function(reqId){
    /* 只取已完成计划：服务端按状态过滤并按创建倒序，取首页 100 条足够挑最近的 10 个 */
    return API.get("/api/test-plans", { reqId: reqId, status: "done", offset: 0, limit: 100 }).then(function(page){
      return ((page && page.items) || []).map(function(p){ return tagReportReq(p, reqId); });
    });
  })).then(function(lists){
    if(seq !== reportSeq || reportScopeKey() !== scopeKey) return;
    var rows = [];
    lists.forEach(function(list){ rows = rows.concat(list); });
    var done = rows.filter(function(p){ return p.status === "done"; })
      .sort(function(a, b){ return String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")); });
    var multi = reqIds.length > 1;
    var el = document.createElement("div");
    el.className = "menu";
    el.innerHTML = '<div class="menu-title">选择已完成计划 · 进入详情导出</div>'
      + (done.length
        ? done.slice(0, 10).map(function(p){
            return '<button class="menu-item" type="button" data-rep-pick-plan="' + esc(p.id) + '">'
              + '<span>' + esc(cut(p.name, 22)) + '</span>'
              + '<small>' + (multi && p.reqId ? esc(reqNameOf(p.reqId)) + ' · ' : '')
              + (p.executedCount || 0) + '/' + (p.caseCount || 0) + ' 已执行</small></button>';
          }).join("")
        : '<p class="menu-note">还没有已完成的计划；完成计划后可按轮次导出。</p>');
    el.addEventListener("click", function(e){
      var b = e.target.closest("[data-rep-pick-plan]");
      if(!b) return;
      UI.closeAllPops();
      openPlanFromReport(b.getAttribute("data-rep-pick-plan"));
    });
    /* 取数期间页面可能已经切走：锚点不可见就不再弹无锚点浮层 */
    var btn = visibleAnchorEl(anchor, []);
    if(!btn) return;
    UI.openPop(el, btn, { align:"right", width:286, onClose:function(){ el.remove(); } });
  }).catch(function(ex){ toast(ex.message || "计划加载失败", "warn"); });
}
function effectivenessBlock(eff){
  if(!eff || !(Number(eff.total) > 0)) return "";
  var total = Number(eff.total) || 0;
  var executed = Number(eff.executed) || 0;
  var caseBug = Number(eff.caseWithBug) || 0;
  var bugRuns = Number(eff.bugRuns) || 0;
  var stale = Number(eff.stale) || 0;
  var covRate = total ? Math.round(executed * 100 / total) : 0;
  var bugRate = executed ? Math.round(caseBug * 100 / executed) : 0;
  var staleRate = total ? Math.round(stale * 100 / total) : 0;
  function card(k, v, unit, f, cls){
    return '<div class="rep-eff-card' + (cls ? " " + cls : "") + '"><span class="k">' + k + '</span>'
      + '<b>' + v + (unit ? '<small>' + unit + '</small>' : '') + '</b><span class="f">' + f + '</span></div>';
  }
  return '<section class="rep-section" id="repEffectiveness"><div class="rep-section-head"><b>用例有效性</b><span>衡量用例是否真的在发现问题</span></div>'
    + '<div class="rep-eff">'
    + card("执行覆盖", covRate, "%", executed + ' / ' + total + ' 已执行', "")
    + card("有效用例", bugRate, "%", executed ? (caseBug + ' 条曾转缺陷') : '尚无执行', "")
    + card("缺陷转出", bugRuns, "", '失败执行转缺陷的次数', "")
    + card("陈旧用例", stale, "", stale ? ('从未执行或超 90 天未跑 · 占 ' + staleRate + '%') : '都在 90 天内执行过', stale ? "warn" : "")
    + '</div>'
    + '<p class="foot-note">有效用例 = 转出过缺陷的用例 / 已执行用例；缺陷转出按每次失败执行计一次；陈旧用例 = 从未执行或最近执行早于 90 天。跳过计入「已执行」，但不进通过率分母。</p>'
    + '</section>';
}
function renderTestReport(){
  var box = $("tcReport");
  if(!box || !reportData) return;
  runDrillSeq++;
  if($("dlgRepDrill") && $("dlgRepDrill").classList.contains("open")) closeRepDrill();
  var s = reportData.stats || {};
  var total = s.total || 0;
  /* 通过与通过率都不把跳过算作未通过：分母剔除跳过的用例 */
  var rateBase = Math.max(0, total - (s.skipped || 0));
  var passRate = rateBase ? Math.round((s.passed || 0) * 100 / rateBase) : 0;
  var skipRate = total ? Math.round((s.skipped || 0) * 100 / total) : 0;
  var cov = reportCoverageSummary();
  var failed = reportData.failed || [];
  var blocked = reportData.blocked || [];
  var stampShort = reportData.generatedAt.toLocaleString("zh-CN", {
    month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hour12:false
  }).replace(/\//g, "-");
  var bugStat = reportBugStats(failed);
  var failTrunc = (reportData.failedTotal || 0) > failed.length;
  /* 失败卡脚注优先说清缺陷去向：已转 / 未转 / 待复测（待复测是已转的子集）；截断时按展示前 N 条统计 */
  var failedFoot = !failed.length
    ? "没有失败用例"
    : ("已转缺陷 " + bugStat.withBug + " · 未转 " + bugStat.noBug + (bugStat.retest ? " · 待复测 " + bugStat.retest : "")
      + (failTrunc ? "（按展示前 " + failed.length + " 条）" : ""));
  var blockReason = topNote(blocked);
  var blockedFoot = blockReason ? ("主因：" + blockReason) : "需人工确认阻塞原因";
  /* 零数据引导：还没有任何执行记录（未执行=总数）时，按「备好用例 → 圈计划 → 记录执行」三步给出可点入口，不摆一排 0 KPI */
  var executedCnt = Math.max(0, total - (Number(s.untested) || 0));
  if(!executedCnt){
    reportZero = true;
    var ev = reportData.evidence;
    var planCount = ev && typeof ev.planCount === "number" ? ev.planCount : 0;
    var guideSteps = [
      { no:1, title:"备好要测的用例", done: total > 0,
        desc: total ? ("1/1 · 已有 " + total + " 条用例") : "0/1 · 还没有用例，先建一条或载入示例包",
        attrs:'data-rep-guide-go="cases"', action: total ? "去看" : "去建" },
      { no:2, title:"圈一个测试计划", done: planCount > 0,
        desc: planCount ? ("1/1 · 已有 " + planCount + " 个计划") : "0/1 · 计划把用例组织成「这一轮要跑哪些」",
        attrs:"data-rep-guide-plan", action:"去圈" },
      { no:3, title:"记录至少一次执行", done:false,
        desc:"0/1 · 步骤默认全通过；有失败就点步骤标 ✗，结果自动判定",
        attrs:'data-rep-guide-go="plans"', action:"去记录" }
    ];
    box.innerHTML = '<div class="rep-guide">'
      + '<div class="rep-guide-head"><span class="rep-guide-ic">' + icon("stats", 22) + '</span>'
      + '<div class="rep-guide-copy"><h3>' + (reportScopeValue().kind === "project" ? "这个项目还没有可报告的执行数据" : "所选范围还没有可报告的执行数据") + '</h3>'
      + '<p>报告 = 每个用例最近一次执行的汇总。现在还没有执行数据，按下面三步走，这里就会出现通过率、失败清单与需求覆盖。</p></div></div>'
      + '<div class="rep-guide-steps">'
      + guideSteps.map(function(st){
          return '<button class="rep-guide-step' + (st.done ? " is-done" : "") + '" type="button" ' + st.attrs + '>'
            + '<span class="rep-guide-no">' + (st.done ? icon("check", 12) : st.no) + '</span>'
            + '<span class="rep-guide-tx"><strong>' + st.title + '</strong><small>' + st.desc + '</small></span>'
            + '<span class="rep-guide-go">' + st.action + ' →</span></button>';
        }).join("")
      + '</div></div>';
    syncTcPageHead();
    return;
  }
  reportZero = false;
  /* 原型：标题只留在页头，报告卡里先给导出范围（含生成时间），格式按钮常驻 */
  var banner = '<div class="rep-banner">'
    + '<span class="rep-banner-ic">' + icon("eye", 14) + '</span>'
    + '<span>' + reportNowLabel() + ' · 每用例取最近一次执行 · 共 <b>' + total + ' 条</b> · 跳过 ' + (s.skipped || 0) + ' 条（' + skipRate + '%）不计入通过率 · 生成 ' + esc(stampShort) + '</span>'
    + '<span class="spacer"></span>'
    + '<button class="btn sm" type="button" data-tc-report-brief title="生成可粘贴到群聊或邮件的纯文本简报">' + icon("copy", 12) + '复制简报</button>'
    + '<button class="btn sm" type="button" data-tc-report-plan title="选择已完成的测试计划，进入详情导出该轮次报告">按计划导出</button>'
    + '<button class="btn sm" type="button" data-tc-report-print title="打开打印对话框，在目标里选择「另存为 PDF」">PDF</button>'
    + '<button class="btn sm" type="button" data-tc-report-doc>Word</button>'
    + '<button class="btn sm" type="button" data-tc-report-csv>CSV</button>'
    + '</div>'
    + '<p class="rep-scope-note">' + icon("infoCircle", 12)
    + ' 本页是' + reportNowLabel() + '（每个用例取最近一次执行），属非发布证据；发布放行以版本「发布检查」为准。</p>'
    + '<p class="rep-span-note">' + esc(reportSpanText()) + '</p>';
  /* 五张 KPI 卡都可下钻：点开弹层看构成明细（用例按结果切换 / 需求按覆盖切换） */
  function kpiHTML(cls, key, sub, val, foot, drill, drillTitle){
    var attrs = drill
      ? ' role="button" tabindex="0" data-rep-kpi-drill="' + drill + '" aria-haspopup="dialog" title="' + esc(drillTitle || "查看明细") + '"'
      : "";
    return '<div class="rep-kpi' + (cls ? " " + cls : "") + (drill ? " is-drill" : "") + '"' + attrs + '>'
      + (drill ? '<span class="rep-kpi-go">明细' + icon("chevronRight", 10) + '</span>' : '')
      + '<div class="k">' + key + (sub ? '<span class="k-sub">' + sub + '</span>' : '') + '</div>'
      + '<div class="v">' + val + '</div><div class="f">' + foot + '</div></div>';
  }
  var kpis = '<div class="rep-kpis">'
    + kpiHTML("good", "通过率", "每用例最近一次", passRate + '<small>%</small>', (s.passed || 0) + ' / ' + rateBase + ' · 排除跳过', "pass", "查看通过用例明细")
    + kpiHTML((s.failed || 0) ? "bad" : "", "失败用例", "", (s.failed || 0), failedFoot, (s.failed || 0) ? "failed" : "", "查看失败用例明细")
    + kpiHTML((s.blocked || 0) ? "warn" : "", "阻塞用例", "", (s.blocked || 0), blockedFoot, (s.blocked || 0) ? "blocked" : "", "查看阻塞用例明细")
    + kpiHTML("", "跳过用例", "", (s.skipped || 0), "占 " + skipRate + "% · 不计入通过率", (s.skipped || 0) ? "skipped" : "", "查看跳过用例明细")
    + kpiHTML("", "需求覆盖", "有用例", cov.covered + '<small>/' + cov.total + '</small>', cov.total ? ("已执行 " + cov.executed + " · 全通过 " + cov.verified) : "还没有关联需求", cov.total ? "coverage" : "", "查看需求覆盖明细")
    + '</div>';
  var effBlock = effectivenessBlock(reportData.effectiveness);
  var failBlock = '<section class="rep-section" id="repFailed"><div class="rep-section-head"><b>失败用例</b><span>'
    + (reportData.failedTotal || 0) + ' 条</span></div>'
    + (failTrunc ? defectBriefHTML(failed, "按展示前 " + failed.length + " 条统计") : defectBriefHTML(failed))
    + (failed.length
      ? failed.map(function(c){ return reportCaseRow(c, "fail"); }).join("")
      : '<p class="rep-empty">没有失败用例，每用例最近一次执行都通过、阻塞或跳过。</p>')
    + ((reportData.failedTotal || 0) > failed.length
      ? '<p class="foot-note">共 ' + reportData.failedTotal + ' 条失败用例，当前展示前 ' + failed.length + ' 条；完整清单请用 CSV / Word 导出查看。</p>' : '')
    + '</section>';
  var blockBlock = blocked.length
    ? '<section class="rep-section" id="repBlocked"><div class="rep-section-head"><b>阻塞用例</b><span>'
      + (reportData.blockedTotal || 0) + ' 条</span></div>'
      + blocked.map(function(c){ return reportCaseRow(c, "block"); }).join("")
      + ((reportData.blockedTotal || 0) > blocked.length
        ? '<p class="foot-note">共 ' + reportData.blockedTotal + ' 条阻塞用例，当前展示前 ' + blocked.length + ' 条；完整清单请用 Word 导出查看。</p>' : '')
      + '</section>'
    : "";
  var covBlock = '';
  if(cov.total){
    var covLoadedRaw = reportData.coverage || [];
    var covLoaded = covLoadedRaw.filter(function(r){ return r.demandId; });
    var covTotal = Number(reportData.coverageTotal) || covLoadedRaw.length;
    var covMore = covLoadedRaw.length < covTotal
      ? '<div class="rep-cov-more"><button class="btn sm tc-load-more" type="button" data-rep-cov-more'
        + (reportData.coverageLoading ? " disabled" : "") + '>'
        + (reportData.coverageLoading ? "加载中…" : "加载更多（已加载 " + covLoadedRaw.length + " / 共 " + covTotal + " 条）")
        + '</button></div>'
      : "";
    covBlock = '<section class="rep-section" id="repCoverage"><div class="rep-section-head"><b>需求覆盖</b><span>'
      + cov.covered + ' / ' + cov.total + ' 有用例 · ' + cov.executed + ' 已执行 · ' + cov.verified + ' 全通过</span></div>'
      + '<div class="rep-cov">' + covLoaded.map(function(r){
        var lv = covLevel(r);
        var tagCls = { none:"over", case:"mute", run:"warn", ok:"ok" }[lv.key];
        return '<div class="rep-cov-row rep-cov-link" role="button" tabindex="0" data-cov-demand="' + esc(r.demandId) + '" title="查看需求详情"><span>' + reportDemandText(r) + '</span>'
          + '<span>' + (r.caseTotal || 0) + ' 用例 · ' + (r.passed || 0) + ' 通过 · ' + (r.failed || 0) + ' 失败'
          + (r.skipped ? ' · ' + r.skipped + ' 跳过' : '') + '</span>'
          + '<span class="mini-tag ' + tagCls + '">' + lv.text + '</span></div>';
      }).join("") + '</div>'
      + covMore
      + '<p class="foot-note">需求覆盖分三层：有用例 → 已执行 → 全通过；0 表示未发生，不代表通过或失败。'
      + (covMore ? ' 需求较多，当前展示前 ' + covLoadedRaw.length + ' 条，可点「加载更多」继续查看。' : '') + '</p></section>';
  }
  var runHTML = runStatsSection(reportData.runStats);
  var evidenceHTML = planEvidenceHTML(reportData.evidence);
  var navItems = [];
  navItems.push({ id:"repEvidence", label:"最近完成计划",
    n: reportData.evidence && reportData.evidence.plan
      ? (Number(reportData.evidence.total) ? (reportData.evidence.passed + "/" + reportData.evidence.total) : "无必测")
      : "—" });
  if(runHTML) navItems.push({ id:"repRunStats", label:"执行统计", n:(reportData.runStats.totalRuns || 0) + " 次" });
  if(effBlock) navItems.push({ id:"repEffectiveness", label:"用例有效性", n:(Number(reportData.effectiveness.caseWithBug) || 0) + " 条有效" });
  navItems.push({ id:"repFailed", label:"失败用例", n:(reportData.failedTotal || 0) + " 条" });
  if(blockBlock) navItems.push({ id:"repBlocked", label:"阻塞用例", n:(reportData.blockedTotal || 0) + " 条" });
  if(covBlock) navItems.push({ id:"repCoverage", label:"需求覆盖", n:cov.covered + "/" + cov.total });
  var nav = '<aside class="repnav"><div class="rh">' + icon("list", 13) + ' 章节导航</div>'
    + navItems.map(function(it){
        return '<a href="#' + it.id + '" data-rep-nav="' + it.id + '"><span>' + it.label + '</span><span class="n">' + it.n + '</span></a>';
      }).join("")
    + '</aside>';
  box.innerHTML = banner + '<div class="repwrap"><div class="repcol">' + kpis + effBlock + evidenceHTML + runHTML + failBlock + blockBlock + covBlock
    + '<p class="foot-note">证据附件在执行历史中随执行记录保存；CSV / Word 直接下载，PDF 走浏览器打印（目标选「另存为 PDF」）。数值为' + reportNowLabel() + '（每个用例取最近一次执行），不替代发布检查。</p></div>'
    + nav + '</div>';
  syncTcPageHead();
}
/* 报告需求覆盖「加载更多」：按已加载条数作为 offset 继续取下一页 */
function loadMoreReportCoverage(){
  if(!reportData || reportData.coverageLoading) return;
  var loaded = (reportData.coverage || []).length;
  if(loaded >= (Number(reportData.coverageTotal) || 0)) return;
  var reqIds = reportReqIds();
  if(!reqIds.length) return;
  var seq = reportSeq;
  reportData.coverageLoading = true;
  renderTestReport();
  API.get("/api/test-cases/coverage", {
    reqIds: reqIds.join(","),
    includeUnlinked: false,
    offset: loaded,
    limit: REPORT_COV_PAGE
  }).then(function(page){
    if(seq !== reportSeq || !reportData) return;
    reportData.coverageLoading = false;
    reportData.coverage = (reportData.coverage || []).concat((page && page.items) || []);
    if(page && typeof page.total === "number") reportData.coverageTotal = page.total;
    reportData.coverageHasMore = !!(page && page.hasMore);
    renderTestReport();
  }).catch(function(ex){
    if(seq !== reportSeq || !reportData) return;
    reportData.coverageLoading = false;
    renderTestReport();
    toast((ex && ex.message) || "覆盖明细加载失败", "warn");
  });
}
/* 执行统计三维桶：CSV / Word 导出共用，口径同报告内聚合（全部执行流水，跳过不计入通过率分母） */
function reportStatsDims(){
  var rs = reportData && reportData.runStats;
  if(!rs || !rs.totalRuns) return null;
  var dims = [["按执行人", rs.byExecutor || []], ["按环境", rs.byEnvironment || []], ["按执行次数", rs.byRound || []]]
    .filter(function(p){ return p[1].length; });
  return dims.length ? { totalRuns: rs.totalRuns, dims: dims } : null;
}
function reportPlainRows(fullFailed){
  if(!reportData) return [];
  var s = reportData.stats || {};
  var total = s.total || 0;
  var rateBase = Math.max(0, total - (s.skipped || 0));
  var cov = reportCoverageSummary();
  var multi = reportIsMulti();
  var rows = [
    ["测试报告", reportScopeName()],
    ["生成时间", reportData.generatedAt.toLocaleString("zh-CN", { hour12: false })],
    ["口径", reportNowLabel() + "，每个用例取最近一次执行"],
    ["执行区间", reportSpanText()],
    ["用例总数", total],
    ["通过", s.passed || 0],
    ["失败", s.failed || 0],
    ["阻塞", s.blocked || 0],
    ["跳过", s.skipped || 0],
    ["未执行", s.untested || 0],
    ["通过率", (rateBase ? Math.round((s.passed || 0) * 100 / rateBase) : 0) + "%"],
    ["需求覆盖", "有用例 " + cov.covered + "/" + cov.total + " · 已执行 " + cov.executed + " · 全通过 " + cov.verified]
  ];
  var eff = reportData.effectiveness;
  if(eff && Number(eff.total) > 0){
    rows.push([], ["用例有效性", ""],
      ["执行覆盖", (Number(eff.executed) || 0) + " / " + (Number(eff.total) || 0)],
      ["有效用例", (Number(eff.caseWithBug) || 0) + " 条（缺陷转出 " + (Number(eff.bugRuns) || 0) + " 次）"],
      ["陈旧用例", (Number(eff.stale) || 0) + " 条（从未执行或超 90 天）"]);
  }
  var ev = reportData.evidence;
  if(ev && ev.plan){
    rows.push([], ["最近完成计划（参考，非放行依据）", reportPlanDisplayName(ev.plan)],
      ["发布必测通过", ev.passed + " / " + ev.total + "（跳过按未执行）"],
      ["发布必测失败/阻塞", ev.failed],
      ["发布必测未执行/跳过", ev.untested],
      ["发布放行", "以版本「发布检查」为准"]);
  }
  var sd = reportStatsDims();
  if(sd){
    rows.push([], ["执行统计", "共 " + sd.totalRuns + " 次执行 · 按全部执行流水聚合（跳过不计入通过率分母）"]);
    sd.dims.forEach(function(pair){
      rows.push([], [pair[0], "次数", "通过", "失败", "阻塞", "跳过", "通过率"]);
      pair[1].forEach(function(b){
        rows.push([b.label || "—", b.total || 0, b.passed || 0, b.failed || 0, b.blocked || 0, b.skipped || 0, Math.round(b.passRate || 0) + "%"]);
      });
    });
  }
  rows.push([], multi
    ? ["失败用例", "项目", "编号", "分类", "优先级", "最近执行", "备注", "证据数", "缺陷", "缺陷状态", "缺陷负责人", "严重度"]
    : ["失败用例", "编号", "分类", "优先级", "最近执行", "备注", "证据数", "缺陷", "缺陷状态", "缺陷负责人", "严重度"]);
  (fullFailed || reportData.failed || []).forEach(function(c){
    rows.push((multi ? [c.title, reqNameOf(c.reqId)] : [c.title]).concat([
      caseNoText(c), c.module || "", c.priority || "", (c.latestBy || "") + (c.latestAt ? " " + fmtTs(c.latestAt) : ""),
      c.latestNote || "", c.latestEvidenceCount || 0, c.latestBugTaskTitle || c.latestBugTaskId || "",
      c.latestBugTaskId ? bugStateText(c) : "未转缺陷", c.latestBugOwner || "", c.latestBugSeverity || ""
    ]));
  });
  return rows;
}
/* 导出点击时按需逐页取全量失败清单：页面只展示首页 100 条 */
function exportTestReport(){
  if(!reportData){ toast("报告还没有加载完成", "warn"); return; }
  var seq = reportSeq;
  var reqIds = reportReqIds();
  if(!reqIds.length){ toast("报告范围为空，无法导出", "warn"); return; }
  Promise.all(reqIds.map(function(reqId){
    return API.getAllPages("/api/test-cases", { reqId: reqId, status: "failed" });
  })).then(function(lists){
    if(seq !== reportSeq || !reportData) return;
    var full = [];
    lists.forEach(function(list, i){
      (list || []).forEach(function(r){ full.push(tagReportReq(r, reqIds[i])); });
    });
    if(reqIds.length > 1){
      full.sort(function(a, b){ return String(b.latestAt || "").localeCompare(String(a.latestAt || "")); });
    }
    downloadCsv("测试报告-" + reportScopeName() + ".csv", reportPlainRows(full));
    toast("已导出测试报告 CSV", "fs");
  }).catch(function(ex){ toast((ex && ex.message) || "测试报告 CSV 导出失败", "warn"); });
}
/* Word 导出：Word 兼容 HTML 用表格排版（flex 在 Word 里不生效），.doc 可直接打开并另存为 .docx；
   点击时按需逐页取全量失败 / 阻塞用例与需求覆盖，导出完整报告 */
function exportTestReportDoc(){
  if(!reportData){ toast("报告还没有加载完成", "warn"); return; }
  var seq = reportSeq;
  var reqIds = reportReqIds();
  if(!reqIds.length){ toast("报告范围为空，无法导出", "warn"); return; }
  Promise.all([
    Promise.all(reqIds.map(function(reqId){
      return API.getAllPages("/api/test-cases", { reqId: reqId, status: "failed" });
    })),
    Promise.all(reqIds.map(function(reqId){
      return API.getAllPages("/api/test-cases", { reqId: reqId, status: "blocked" });
    })),
    Promise.all(reqIds.map(function(reqId){
      return API.getAllPages("/api/test-cases/coverage", { reqId: reqId });
    }))
  ]).then(function(rs){
    if(seq !== reportSeq || !reportData) return;
    function flat(lists){
      var out = [];
      lists.forEach(function(list, i){
        (list || []).forEach(function(r){ out.push(tagReportReq(r, reqIds[i])); });
      });
      return out;
    }
    var full = { failed: flat(rs[0]), blocked: flat(rs[1]), coverage: flat(rs[2]) };
    if(reqIds.length > 1){
      full.failed.sort(function(a, b){ return String(b.latestAt || "").localeCompare(String(a.latestAt || "")); });
      full.blocked.sort(function(a, b){ return String(b.latestAt || "").localeCompare(String(a.latestAt || "")); });
    }
    buildTestReportDoc(full);
  }).catch(function(ex){ toast((ex && ex.message) || "测试报告 Word 导出失败", "warn"); });
}
function buildTestReportDoc(full){
  var s = reportData.stats || {};
  var total = s.total || 0;
  var cov = reportCoverageSummary();
  var name = reportScopeName();
  var multi = reportIsMulti();
  var stamp = reportData.generatedAt.toLocaleString("zh-CN", { hour12: false });
  var rateBase = Math.max(0, total - (s.skipped || 0));
  var passRate = rateBase ? Math.round((s.passed || 0) * 100 / rateBase) : 0;
  function cell(tag, v){ return '<' + tag + '>' + esc(v == null ? "" : String(v)) + '</' + tag + '>'; }
  function td(v){ return cell("td", v); }
  function th(v){ return cell("th", v); }
  var html = '<!doctype html><html lang="zh-CN" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head>'
    + '<meta charset="utf-8"><title>测试报告 · ' + esc(name) + '</title><style>'
    + '@page{size:A4;margin:1.8cm 1.6cm;}'
    + 'body{font:10.5pt/1.5 "Microsoft YaHei","PingFang SC",sans-serif;color:#101828;}'
    + 'h3{font-size:16pt;margin:0 0 3pt;}p{margin:0 0 6pt;}'
    + 'table{border-collapse:collapse;width:100%;margin:6pt 0 10pt;font-size:9.5pt;}'
    + 'th,td{border:1px solid #D0D5DD;padding:4pt 5pt;vertical-align:top;text-align:left;}'
    + 'th{background:#F2F4F7;font-weight:600;}'
    + '.meta{color:#667085;font-size:9pt;}'
    + '</style></head><body>'
    + '<h3>测试报告 · ' + esc(name) + '</h3>'
    + '<p class="meta">生成时间 ' + esc(stamp) + ' · 口径：' + esc(reportNowLabel()) + '，每个用例取最近一次执行 · ' + esc(reportSpanText()) + '</p>'
    + '<table>'
    + '<tr>' + th("用例总数") + td(total) + th("通过") + td(s.passed || 0) + th("失败") + td(s.failed || 0) + '</tr>'
    + '<tr>' + th("阻塞") + td(s.blocked || 0) + th("跳过") + td(s.skipped || 0) + th("未执行") + td(s.untested || 0) + '</tr>'
    + '<tr>' + th("通过率") + td(passRate + "%") + th("需求覆盖") + td("有用例 " + cov.covered + "/" + cov.total + " · 已执行 " + cov.executed + " · 全通过 " + cov.verified) + th("报告范围") + td(name) + '</tr>'
    + '</table>';
  var ev = reportData.evidence;
  if(ev && ev.plan){
    html += '<p><b>最近完成计划（参考，非放行依据）</b></p>'
      + '<table><tr>' + th("计划") + td(reportPlanDisplayName(ev.plan)) + th("发布必测通过") + td(ev.passed + " / " + ev.total) + '</tr>'
      + '<tr>' + th("失败/阻塞") + td(ev.failed) + th("未执行/跳过") + td(ev.untested) + '</tr></table>'
      + '<p class="meta">跳过按未执行计；发布放行以版本「发布检查」为准。</p>';
  }
  var sd = reportStatsDims();
  if(sd){
    html += '<p><b>执行统计 · 共 ' + sd.totalRuns + ' 次执行</b></p>'
      + '<p class="meta">按全部执行流水聚合；通过率 = 通过 /（通过+失败+阻塞），跳过不计入分母；执行次数按用例内第 N 次执行分桶，不是团队测试轮次。</p>';
    sd.dims.forEach(function(pair){
      html += '<p><b>' + esc(pair[0]) + '</b></p><table>'
        + '<tr>' + th("分组") + th("次数") + th("通过") + th("失败") + th("阻塞") + th("跳过") + th("通过率") + '</tr>'
        + pair[1].map(function(b){
          return '<tr>' + td(b.label || "—") + td(b.total || 0) + td(b.passed || 0) + td(b.failed || 0)
            + td(b.blocked || 0) + td(b.skipped || 0) + td(Math.round(b.passRate || 0) + "%") + '</tr>';
        }).join("")
        + '</table>';
    });
  }
  var caseHead = '<tr>' + th("结果") + th("编号") + (multi ? th("项目") : '') + th("用例") + th("分类") + th("优先级") + th("最近执行") + th("备注") + th("证据") + th("缺陷") + th("缺陷状态") + th("负责人") + th("严重度") + '</tr>';
  function caseRows(list){
    return list.map(function(c){
      return '<tr>'
        + td(c.latestStatus ? (STATUS_LABEL[c.latestStatus] || c.latestStatus) : "未执行")
        + td(caseNoText(c))
        + (multi ? td(reqNameOf(c.reqId)) : '')
        + td(c.title || "（无标题）")
        + td(c.module || "")
        + td(c.priority ? priName(c.priority) : "")
        + td((c.latestBy || "") + (c.latestAt ? " " + fmtTs(c.latestAt) : ""))
        + td(c.latestNote || "")
        + td(c.latestEvidenceCount || 0)
        + td(c.latestBugTaskTitle || c.latestBugTaskId || "")
        + td(c.latestBugTaskId ? bugStateText(c) : "未转缺陷")
        + td(c.latestBugOwner || "")
        + td(c.latestBugSeverity ? (SEVERITY_LABELS[c.latestBugSeverity] || c.latestBugSeverity) : "")
        + '</tr>';
    }).join("");
  }
  var failed = full.failed || [];
  var blocked = full.blocked || [];
  if(failed.length){
    html += '<p><b>失败用例 · ' + (reportData.failedTotal || failed.length) + ' 条</b></p>'
      + (defectBriefText(failed) ? '<p class="meta">' + esc(defectBriefText(failed)) + '</p>' : '')
      + '<table>' + caseHead + caseRows(failed) + '</table>';
  }else{
    html += '<p><b>失败用例</b></p><p>没有失败用例，每用例最近一次执行都通过、阻塞或跳过。</p>';
  }
  if(blocked.length){
    html += '<p><b>阻塞用例 · ' + (reportData.blockedTotal || blocked.length) + ' 条</b></p><table>' + caseHead + caseRows(blocked) + '</table>';
  }
  var covRows = (full.coverage || []).filter(function(r){ return r.demandId; });
  if(covRows.length){
    html += '<p><b>需求覆盖 · ' + cov.covered + ' / ' + cov.total + ' 有用例 · ' + cov.executed + ' 已执行 · ' + cov.verified + ' 全通过</b></p><table>'
      + '<tr>' + th("需求") + th("用例数") + th("通过") + th("失败") + th("跳过") + th("覆盖层级") + '</tr>'
      + covRows.map(function(r){
        return '<tr>' + td(reportDemandPlain(r)) + td(r.caseTotal || 0) + td(r.passed || 0) + td(r.failed || 0) + td(r.skipped || 0)
          + td(covLevel(r).text) + '</tr>';
      }).join("")
      + '</table><p class="meta">覆盖层级：有用例 → 已执行 → 全通过。</p>';
  }
  html += '<p class="meta">报告基于' + esc(reportNowLabel()) + '（每个用例取最近一次执行）；证据附件保存在各用例的执行历史中。发布放行以版本「发布检查」为准。</p></body></html>';
  triggerDownload("测试报告-" + name + ".doc", "\ufeff" + html, "application/msword;charset=utf-8");
  toast("已导出测试报告 Word", "fs");
}
function printTestReport(){
  if(!reportData){ toast("报告还没有加载完成", "warn"); return; }
  var truncNotes = [];
  if((reportData.failedTotal || 0) > (reportData.failed || []).length){
    truncNotes.push("失败用例共 " + reportData.failedTotal + " 条，PDF 打印仅包含当前已加载的前 " + (reportData.failed || []).length + " 条（完整清单请用 Word / CSV 导出）");
  }
  if((reportData.blockedTotal || 0) > (reportData.blocked || []).length){
    truncNotes.push("阻塞用例共 " + reportData.blockedTotal + " 条，PDF 打印仅包含当前已加载的前 " + (reportData.blocked || []).length + " 条（完整清单请用 Word 导出）");
  }
  if((Number(reportData.coverageTotal) || 0) > (reportData.coverage || []).length){
    truncNotes.push("需求覆盖共 " + reportData.coverageTotal + " 条，PDF 打印仅包含当前已加载的前 " + (reportData.coverage || []).length + " 条（完整清单请用 Word 导出）");
  }
  var truncHTML = truncNotes.length
    ? '<p style="color:#B54708;font-size:11px;margin:6px 0 0">' + truncNotes.map(function(t){ return esc(t); }).join("；") + '</p>'
    : "";
  var html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>测试报告 · '
    + esc(reportScopeName()) + '</title><style>'
    + 'body{font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#101828;padding:28px;}'
    + 'h3{margin:0 0 4px;font-size:20px;}.foot-note,.rep-acts,.rep-cov-more,.rs-drill,.rep-kpi-go{display:none!important;}'
    + '.rep-kpis{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;}'
    + '.rep-kpi{flex:1 1 150px;border:1px solid #E4E7EC;border-radius:6px;padding:8px 10px;}'
    + '.rep-kpi .k{font-size:11px;color:#667085;}.rep-kpi .k-sub{margin-left:4px;}'
    + '.rep-kpi .v{font-size:20px;font-weight:700;line-height:1.2;color:#101828;}.rep-kpi .v small{font-size:11px;color:#667085;}'
    + '.rep-kpi .f{font-size:11px;color:#667085;}.rep-kpi.good .v{color:#027A48;}.rep-kpi.bad .v{color:#B42318;}.rep-kpi.warn .v{color:#B54708;}'
    + '.rep-section{margin-top:14px;border:1px solid #E4E7EC;border-radius:8px;padding:0;break-inside:avoid;}'
    + '.rep-section-head{display:flex;justify-content:space-between;border-bottom:1px solid #E4E7EC;padding:8px 14px;margin:0;}'
    + '.rep-row{display:flex;gap:10px;align-items:flex-start;padding:8px 14px;border-bottom:1px solid #F2F4F7;}.rep-row:last-child{border-bottom:0;}'
    + '.rep-title{border:0;background:none;padding:0;font:inherit;color:#101828;text-align:left;}'
    + '.rep-main{flex:1;min-width:0;}.rep-main b{display:block;font-size:13px;}.rep-main small{display:block;color:#667085;font-size:11.5px;}'
    + '.rep-note{display:block;margin-top:3px;color:#475467;font-size:12px;}'
    + '.mini-tag{border:1px solid #E4E7EC;border-radius:999px;padding:1px 7px;font-size:11px;}.mini-tag.ok{color:#027A48;border-color:#A6F4C5;}.mini-tag.over{color:#B42318;border-color:#FECDCA;}.mini-tag.warn{color:#B54708;border-color:#FEDF89;}.mini-tag.mute{color:#667085;}'
    + '.rep-empty{color:#667085;font-size:12.5px;padding:10px 14px;margin:0;}.rep-cov-row{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:5px 14px;border-bottom:1px solid #F2F4F7;font-size:12.5px;}'
    + '.rep-cov-row span:first-child{flex:1;min-width:0;}.rep-cov-row span:nth-child(2){color:#667085;white-space:nowrap;}'
    + '.rep-eff{display:flex;gap:8px;flex-wrap:wrap;padding:10px 14px 4px;}.rep-eff-card{flex:1 1 140px;border:1px solid #E4E7EC;border-radius:6px;padding:6px 9px;}'
    + '.rep-eff-card .k{font-size:11px;color:#667085;}.rep-eff-card b{font-size:16px;color:#101828;}.rep-eff-card .f{font-size:10.5px;color:#667085;}'
    + '.rep-evidence-body{display:flex;gap:14px;align-items:center;padding:10px 14px 4px;flex-wrap:wrap;}'
    + '.rep-evidence-main{flex:1 1 220px;}.rep-evidence-main b{font-size:13px;}.rep-evidence-main small{display:block;color:#667085;font-size:11px;}'
    + '.rep-evidence-kpi .v{font-size:20px;font-weight:700;}.rep-evidence-kpi>small{font-size:11px;color:#667085;}'
    + '.rep-evidence-meta{font-size:11.5px;color:#475467;}.rep-stale{display:block;color:#B54708;font-size:11px;margin-top:2px;}'
    + '.rep-bugbrief{display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px 14px;border-bottom:1px solid #F2F4F7;}'
    + '.rep-bugbrief-k{font-size:11px;color:#667085;}.rep-bugsev{font-size:11px;color:#475467;}'
    + '.rep-runstats .rs-grid{display:block;margin-top:8px;padding:10px 14px 0;}.rs-col{margin-bottom:10px;break-inside:avoid;}.rs-col h4{margin:0 0 5px;font-size:13px;color:#101828;}'
    + '.rs-rows{display:block;}.rs-row{display:block;padding:5px 0;border-bottom:1px solid #F2F4F7;font-size:12px;}'
    + '.rs-label{font-weight:600;color:#101828;margin-right:8px;}.rs-total{color:#667085;margin-right:8px;}'
    + '.rs-bar{display:inline-block;width:90px;height:6px;border-radius:3px;background:#EAECF0;overflow:hidden;vertical-align:middle;margin-right:6px;}.rs-bar i{display:block;height:100%;background:#12B76A;}'
    + '.rs-rate{color:#027A48;font-weight:600;margin-right:8px;}.rs-d{display:inline-flex;gap:8px;color:#475467;font-size:11px;}.rs-d span{display:inline-flex;align-items:center;}'
    + '.rs-dot{width:7px;height:7px;border-radius:50%;display:inline-block;margin-right:3px;}.rs-dot.ok{background:#12B76A;}.rs-dot.over{background:#D92D20;}.rs-dot.warn{background:#F79009;}.rs-dot.mute{background:#98A2B3;}'
    + '</style></head><body><h3>测试报告 · ' + esc(reportScopeName()) + '</h3>'
    + '<p style="color:#667085;font-size:12px;margin:0 0 2px">生成时间 ' + esc(reportData.generatedAt.toLocaleString("zh-CN", { hour12: false })) + ' · 口径：' + esc(reportNowLabel()) + '，每个用例取最近一次执行 · ' + esc(reportSpanText()) + '</p>'
    + '<p style="color:#667085;font-size:11px;margin:0">非发布证据；发布放行以版本「发布检查」为准。</p>'
    + truncHTML
    + ($("tcReport").querySelector(".rep-kpis") ? $("tcReport").querySelector(".rep-kpis").outerHTML : "")
    + Array.prototype.map.call($("tcReport").querySelectorAll(".rep-section"), function(el){ return el.outerHTML; }).join("")
    + '</body></html>';
  var frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  document.body.appendChild(frame);
  var doc = frame.contentDocument || frame.contentWindow.document;
  doc.open(); doc.write(html); doc.close();
  setTimeout(function(){
    try{ frame.contentWindow.focus(); frame.contentWindow.print(); }catch(e){ /* 打印被拦截时保持静默 */ }
    setTimeout(function(){ frame.remove(); }, 1500);
  }, 120);
}
/* 报告简报：一段可粘贴到群聊/邮件的纯文本，不是持久化结论 */
function reportBriefText(){
  if(!reportData) return "";
  var s = reportData.stats || {};
  var total = s.total || 0;
  var rateBase = Math.max(0, total - (s.skipped || 0));
  var passRate = rateBase ? Math.round((s.passed || 0) * 100 / rateBase) : 0;
  var cov = reportCoverageSummary();
  var failed = reportData.failed || [];
  var blocked = reportData.blocked || [];
  var stamp = reportData.generatedAt.toLocaleString("zh-CN", { hour12: false });
  var lines = [];
  lines.push("【测试报告】" + reportScopeName());
  lines.push(reportNowLabel() + " · 每用例最近一次执行 · 生成 " + stamp);
  lines.push("用例 " + total + " · 通过率 " + passRate + "%（" + (s.passed || 0) + "/" + rateBase + "，排除跳过）");
  lines.push("失败 " + (s.failed || 0) + " · 阻塞 " + (s.blocked || 0) + " · 跳过 " + (s.skipped || 0) + " · 未执行 " + (s.untested || 0));
  if(cov.total) lines.push("需求覆盖 有用例 " + cov.covered + "/" + cov.total + " · 已执行 " + cov.executed + " · 全通过 " + cov.verified);
  var brief = defectBriefText(failed);
  if(brief && (reportData.failedTotal || 0) > failed.length) brief += "（按展示前 " + failed.length + " 条统计）";
  if(brief) lines.push(brief);
  if(failed.length){
    lines.push("失败用例：");
    failed.slice(0, 5).forEach(function(c){
      var bug = c.latestBugTaskId
        ? ("缺陷 " + bugStateText(c) + (c.latestBugOwner ? " / " + c.latestBugOwner : ""))
        : "未转缺陷";
      lines.push("- " + (reportIsMulti() && c.reqId ? "[" + reqNameOf(c.reqId) + "] " : "") + (caseNoText(c) ? caseNoText(c) + " " : "") + c.title + "（" + bug + "）");
      if(c.latestNote) lines.push("  备注：" + c.latestNote);
    });
    if(failed.length > 5 || (reportData.failedTotal || 0) > failed.length){
      lines.push("…… 共 " + (reportData.failedTotal || failed.length) + " 条失败，详见报告");
    }
  }
  var blockNote = topNote(blocked);
  if(blockNote) lines.push("阻塞主因：" + blockNote);
  if(blocked.length) lines.push("阻塞用例 " + (reportData.blockedTotal || blocked.length) + " 条");
  lines.push("—— 数据为" + reportNowLabel() + "，不替代正式报告与发布检查");
  return lines.join("\n");
}
function openReportBrief(){
  if(!reportData){ toast("报告还没有加载完成", "warn"); return; }
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "复制报告简报");
  layer.innerHTML = '<div class="sheet"><div class="sheet-body">'
    + '<div class="panel-head"><h3>复制报告简报</h3><span class="sp"></span>'
    + '<button class="icon-btn sm" type="button" data-brief-close aria-label="关闭">×</button></div>'
    + '<p class="foot-note">生成一段可粘贴到群聊或邮件的纯文本；发出前可自行修改。</p>'
    + '<textarea class="rep-brief-text" data-brief-text spellcheck="false"></textarea>'
    + '<p class="foot-note">简报基于' + reportNowLabel() + '（每个用例取最近一次执行），不替代正式报告与发布检查。</p>'
    + '<div class="modal-actions"><button class="btn sm ghost" type="button" data-brief-close>关闭</button>'
    + '<button class="btn sm primary" type="button" data-brief-copy>' + icon("copy", 13) + '复制</button></div>'
    + '</div></div>';
  document.body.appendChild(layer);
  var ta = layer.querySelector("[data-brief-text]");
  ta.value = reportBriefText();
  /* X / 关闭 / Esc / 遮罩统一走 closeModal，由回调把动态节点摘掉，避免重复打开堆积 */
  layer.__uiOnClose = function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); };
  layer.querySelectorAll("[data-brief-close]").forEach(function(b){
    b.addEventListener("click", function(){ UI.closeModal(layer); });
  });
  layer.querySelector("[data-brief-copy]").addEventListener("click", function(){
    UI.copyText(ta.value, "简报已复制", "复制失败，请手动选择文本");
  });
  UI.openModal(layer, "[data-brief-text]");
}

/* ---------- 执行历史与证据 ---------- */

function attUrl(id){
  return API.url("/api/attachments/" + encodeURIComponent(id) + "/download" +
    (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
}
function attThumbUrl(id){
  return API.url("/api/attachments/" + encodeURIComponent(id) + "/thumb" +
    (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
}
function fmtSize(n){
  if(!n && n !== 0) return "";
  if(n < 1024) return n + " B";
  if(n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}
function evidenceHTML(a, writable){
  var isImg = a.contentType && a.contentType.indexOf("image/") === 0;
  var canOpen = previewable(a.filename) || /\.(xlsx|xls)$/i.test(a.filename || "");
  var openKey = canOpen ? ' data-run-att-open="' + esc(a.id) + '"' : "";
  var anchorTitle = esc(a.filename) + (canOpen ? " · 在线预览" : " · 下载");
  var acts = '<span class="run-ev-acts">'
    + '<button class="icon-btn sm" type="button" data-run-att-download="' + esc(a.id) + '" title="下载证据" aria-label="下载证据">' + icon("download", 13) + '</button>'
    + (writable
      ? '<button class="icon-btn sm danger" type="button" data-run-att-del="' + esc(a.id) + '" title="删除证据" aria-label="删除证据">' + icon("trash", 13) + '</button>'
      : "")
    + '</span>';
  return '<span class="run-ev' + (isImg ? " is-img" : "") + '">'
    + (isImg
      ? '<a href="' + attUrl(a.id) + '" target="_blank" rel="noopener" title="' + anchorTitle + '"' + openKey + '><img src="' + attThumbUrl(a.id) + '" alt="" loading="lazy" /></a>'
      : '<a class="run-ev-file" href="' + attUrl(a.id) + '" target="_blank" rel="noopener" title="' + anchorTitle + '"' + openKey + '>' + icon("clip", 13) + '<span>' + esc(cut(a.filename, 12)) + '</span></a>')
    + acts + '</span>';
}
/* 证据附件按 id 找回对象：预览/表格弹层都需要文件名与大小 */
function findRunAtt(attId){
  for(var i = 0; i < runsList.length; i++){
    var files = (runsList[i] && runsList[i].attachments) || [];
    for(var j = 0; j < files.length; j++){
      if(files[j].id === attId) return files[j];
    }
  }
  return null;
}
/* ---------- 实体变更记录（audit_log → 时间线） ---------- */

var caseTimelineSeq = 0;

function timelineRowsHTML(rows, emptyText){
  if(!rows || !rows.length) return '<p class="tl-empty">' + esc(emptyText) + '</p>';
  return rows.map(function(r){
    var fail = r.result === "fail" ? '<span class="entity-log-fail">失败</span>' : "";
    var actor = r.actorName ? '<b>' + esc(r.actorName) + '</b> · ' : "";
    var txt = r.detail || r.actionLabel || r.action || "";
    return '<div class="tl-item"><span class="tl-time">' + esc(fmtTs(r.createdAt) || "—") + '</span>'
      + '<span class="tl-detail">' + fail + actor + esc(txt) + '</span></div>';
  }).join("");
}

function resetCaseTimeline(){
  caseTimelineSeq++;
  var box = $("caseTimeline");
  if(!box) return;
  box.hidden = true;
  box.open = false;
  box.ontoggle = null;
  var list = $("caseTimelineList");
  if(list){ list.innerHTML = ""; list.removeAttribute("data-loaded"); }
  $("caseTimelineCount").textContent = "";
}

/* 展开时才拉取：只为正在查看的那条用例发请求 */
function bindCaseTimeline(id){
  var box = $("caseTimeline");
  if(!box) return;
  resetCaseTimeline();
  box.hidden = false;
  var seq = caseTimelineSeq;
  box.ontoggle = function(){
    if(!box.open || $("caseTimelineList").getAttribute("data-loaded") === "1") return;
    loadCaseTimeline(id, seq);
  };
}

function loadCaseTimeline(id, seq){
  var list = $("caseTimelineList");
  var cnt = $("caseTimelineCount");
  list.innerHTML = '<p class="tl-empty">加载中…</p>';
  API.getAllPages("/api/test-cases/" + encodeURIComponent(id) + "/timeline").then(function(rows){
    if(seq !== caseTimelineSeq) return;
    list.setAttribute("data-loaded", "1");
    var items = rows || [];
    cnt.textContent = items.length ? String(items.length) : "";
    list.innerHTML = timelineRowsHTML(items, "暂无变更记录；新建与编辑都会记录在这里。");
  }).catch(function(ex){
    if(seq !== caseTimelineSeq) return;
    list.innerHTML = '<p class="tl-empty">变更记录加载失败：' + esc(ex.message || "网络异常") + '</p>';
  });
}


/* 历史里的逐步结果：只展示未通过（失败/阻塞）的步骤 + 每步备注，通过的折叠成计数 */
function runStepResultsHTML(r, steps){
  var list = r.stepResults;
  if(!list || !list.length) return "";
  var bad = list.filter(function(s){ return s.status === "failed" || s.status === "blocked"; });
  var passedN = list.length - bad.length;
  var rows = bad.map(function(s){
    var i = s.idx - 1;
    var act = steps && steps[i] ? (steps[i].action || "") : "";
    var mark = s.status === "failed" ? icon("close", 11) : icon("ban", 11);
    return '<li class="run-step-' + s.status + '"><span class="rs-mark">' + mark + '</span>'
      + '<span class="rs-txt"><b>第 ' + s.idx + ' 步</b>' + (act ? ' ' + esc(cut(act, 40)) : "")
      + (s.note ? '<em>' + esc(s.note) + '</em>' : "") + '</span></li>';
  }).join("");
  var sum = '<span class="run-steps-sum">逐步勾选 ' + list.length + ' 步'
    + (passedN ? ' · ' + passedN + ' 步通过' : "") + '</span>';
  return '<div class="run-steps">' + sum + (rows ? '<ul>' + rows + '</ul>' : "") + '</div>';
}
function reportRunsCase(id){
  var c = reportCaseById(id) || repDrillCaseById(id);
  if(c) return c;
  for(var i = 0; i < runDrillRows.length; i++){
    var r = runDrillRows[i];
    if(r && r.caseId === id){
      return { id:id, title:r.caseTitle || "", caseNo:r.caseNo, latestStatus:r.status, reqId:r.reqId };
    }
  }
  return null;
}
function openRunsDialog(id, title){
  var c = caseById(id);
  if(!c && tcMode === "report") c = reportRunsCase(id);
  runsCaseId = id;
  runsDetailRunId = null;
  runsDetailPlanId = null;
  runsCaseTitle = title || (c ? c.title : "");
  runsList = [];
  $("runsTitle").textContent = "执行历史 · " + cut(runsCaseTitle, 18);
  var no = caseNoText(c);
  $("runsSub").textContent = (no ? no + " · " : "") + "最近在前；失败证据随执行记录保存。";
  $("runsList").innerHTML = UI.skeletonRows(3);
  $("runsReadonlyHint").hidden = caseWritable(c);
  var seq = ++runsSeq;
  UI.openModal($("dlgCaseRuns"));
  API.getAllPages("/api/test-cases/" + encodeURIComponent(id) + "/runs").then(function(list){
    if(seq !== runsSeq) return;
    runsList = list || [];
    renderRuns();
  }).catch(function(ex){
    if(seq === runsSeq) $("runsList").innerHTML = UI.errorState(ex.message || "执行历史加载失败");
  });
}
function openRunDetailDialog(id, runId, title, planId){
  var c = caseById(id);
  runsCaseId = id;
  runsDetailRunId = runId;
  runsDetailPlanId = planId || null;
  runsCaseTitle = title || (c ? c.title : "");
  runsList = [];
  $("runsTitle").textContent = "执行记录 · " + cut(runsCaseTitle, 18);
  $("runsSub").textContent = "计划内最近一轮执行；失败证据与该轮缺陷均按此记录展示。";
  $("runsList").innerHTML = UI.skeletonRows(2);
  $("runsReadonlyHint").hidden = caseWritable(c);
  var seq = ++runsSeq;
  UI.openModal($("dlgCaseRuns"));
  API.get("/api/test-cases/" + encodeURIComponent(id) + "/runs/" + encodeURIComponent(runId)).then(function(run){
    if(seq !== runsSeq) return;
    runsList = run ? [run] : [];
    renderRuns();
  }).catch(function(ex){
    if(seq === runsSeq) $("runsList").innerHTML = UI.errorState(ex.message || "执行记录加载失败");
  });
}
/* 步骤对比：轮次选项 = 第N轮 · 时间 · 状态 */
var CMP_RANK = { passed: 0, skipped: 1, blocked: 2, failed: 3 };
function cmpRoundLabel(r){
  var i = runsList.indexOf(r);
  return "第 " + (runsList.length - i) + " 轮";
}
function cmpMarkHTML(s){
  if(!s || !s.status) return '<span class="mark none">—</span>';
  var meta = {
    passed: { cls: "p", ic: "check", label: "通过" },
    failed: { cls: "f", ic: "close", label: "失败" },
    blocked: { cls: "b", ic: "ban", label: "阻塞" },
    skipped: { cls: "s", ic: "minus", label: "跳过" }
  }[s.status] || { cls: "none", ic: "", label: STATUS_LABEL[s.status] || s.status };
  return '<span class="mark ' + meta.cls + '">' + (meta.ic ? icon(meta.ic, 11) + " " : "") + esc(meta.label) + '</span>'
    + (s.note ? ' <span class="note-tag">' + esc(s.note) + '</span>' : "");
}
function runCompareHTML(){
  var withIdx = runsList.map(function(r, i){ return (r.stepResults && r.stepResults.length) ? i : -1; })
    .filter(function(i){ return i >= 0; });
  if(withIdx.length < 2) return "";
  var pick = [withIdx[0], withIdx[1]];
  if(runCmpSel[0] && runCmpSel[1]){
    var ids = runsList.map(function(r){ return String(r.id); });
    var a = ids.indexOf(runCmpSel[0]);
    var b = ids.indexOf(runCmpSel[1]);
    if(a >= 0 && b >= 0 && a !== b
      && runsList[a].stepResults && runsList[a].stepResults.length
      && runsList[b].stepResults && runsList[b].stepResults.length) pick = [a, b];
  }
  runCmpSel = [String(runsList[pick[0]].id), String(runsList[pick[1]].id)];
  var ra = runsList[pick[0]];
  var rb = runsList[pick[1]];
  var rc = caseById(runsCaseId);
  var steps = rc && rc.steps ? rc.steps : [];
  var maxIdx = steps.length;
  [ra, rb].forEach(function(r){
    r.stepResults.forEach(function(s){ if(s.idx > maxIdx) maxIdx = s.idx; });
  });
  function stepRes(r, idx){
    for(var k = 0; k < r.stepResults.length; k++) if(r.stepResults[k].idx === idx) return r.stepResults[k];
    return null;
  }
  var down = 0, up = 0, same = 0;
  var rows = "";
  for(var idx = 1; idx <= maxIdx; idx++){
    var sa = stepRes(ra, idx);
    var sb = stepRes(rb, idx);
    var ra2 = sa ? (CMP_RANK[sa.status] != null ? CMP_RANK[sa.status] : 4) : 0;
    var rb2 = sb ? (CMP_RANK[sb.status] != null ? CMP_RANK[sb.status] : 4) : 0;
    var cls = ra2 > rb2 ? "diff-down" : ra2 < rb2 ? "diff-up" : "";
    if(cls === "diff-down") down++;
    else if(cls === "diff-up") up++;
    else same++;
    var st = steps[idx - 1] || {};
    rows += '<tr class="' + cls + '"><td class="step">' + idx + ". " + esc(st.action || "")
      + (st.expected ? '<span class="exp">预期：' + esc(st.expected) + '</span>' : "")
      + '</td><td>' + cmpMarkHTML(sa) + '</td><td>' + cmpMarkHTML(sb) + '</td></tr>';
  }
  function optHTML(r, selId){
    return '<option value="' + esc(String(r.id)) + '"' + (String(r.id) === selId ? " selected" : "") + '>'
      + esc(cmpRoundLabel(r)) + " · " + esc(fmtTs(r.createdAt) || "—") + " · " + esc(STATUS_LABEL[r.status] || r.status)
      + '</option>';
  }
  function cmpSelect(n){
    var selId = runCmpSel[n];
    /* 另一枚下拉已选的轮次不在本枚出现，保证两个对比对象始终不同 */
    var otherId = runCmpSel[1 - n];
    var others = runsList.filter(function(r){ return String(r.id) !== selId && String(r.id) !== otherId && r.stepResults && r.stepResults.length; });
    var sel = runsList.filter(function(r){ return String(r.id) === selId; })[0];
    if(!sel && others.length){ sel = others.shift(); runCmpSel[n] = String(sel.id); }
    return '<select data-cmp-sel="' + n + '" aria-label="' + (n === 0 ? "本轮" : "对比轮") + '">'
      + (sel ? optHTML(sel, selId) : "")
      + others.map(function(r){ return optHTML(r, selId); }).join("") + '</select>';
  }
  return '<div class="cmp">'
    + '<div class="cmp-head"><span class="t">步骤对比</span>'
    + cmpSelect(0)
    + '<span class="vs">对比</span>'
    + cmpSelect(1)
    + '<span class="cmp-chips"><span class="chip down">退步 ' + down + '</span>'
      + '<span class="chip up">好转 ' + up + '</span>'
      + '<span class="chip same">一致 ' + same + '</span></span></div>'
    + '<table class="cmp-tbl"><thead><tr><th style="width:44%">步骤</th><th>' + esc(cmpRoundLabel(ra)) + '（本轮）</th><th>' + esc(cmpRoundLabel(rb)) + '</th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table></div>';
}
function renderRuns(){
  var box = $("runsList");
  if(!box) return;
  if(!runsList.length){
    box.innerHTML = '<p class="rep-empty">还没有执行记录；点用例上的「执行」记录第一次结果。</p>';
    return;
  }
  var rc = caseById(runsCaseId);
  var writable = caseWritable(rc);
  box.innerHTML = runCompareHTML() + runsList.map(function(r){
    var atts = r.attachments || [];
    var ev = atts.length
      ? '<div class="run-evs">' + atts.map(function(a){ return evidenceHTML(a, writable); }).join("") + '</div>'
      : "";
    var upload = writable
      ? '<label class="btn sm add run-ev-add" title="上传失败证据：可多选，也可直接拖文件到本行">' + icon("plus", 12) + ' 证据'
        + '<input type="file" hidden multiple data-run-file="' + esc(r.id) + '" accept="' + attachmentAccept() + '" /></label>'
      : "";
    var bug = r.bugTaskId
      ? '<button class="btn sm ghost" type="button" data-run-bug="' + esc(r.bugTaskId) + '">缺陷工作项</button>'
      : (r.status === "failed" && canFileDefect(rc ? rc.reqId || caseReqId : caseReqId)
        ? '<button class="btn sm ghost danger" type="button" data-run-defect="' + esc(r.id) + '">转缺陷</button>' : '');
    /* 失败轮次给一个显式诊断入口：只读归因，不改执行记录 */
    var diagnose = r.status === "failed"
      ? '<button class="btn sm ghost" type="button" data-run-diagnose="' + esc(r.id) + '" title="让 AI 结合最近执行记录、逐步结果与失败证据做归因；只读，不改数据">诊断</button>'
      : '';
    var env = r.environment
      ? '<span class="run-env" title="执行环境：' + esc(r.environment) + '">' + esc(cut(r.environment, 26)) + '</span>'
      : "";
    return '<div class="run-item' + (writable ? " can-drop" : "") + '" data-run-id="' + esc(r.id) + '">'
      + '<div class="run-top">' + statusBadgeHTML(r.status)
      +   '<span class="run-by">' + esc(r.executedBy || "—") + '</span>'
      +   '<span class="run-at">' + esc(fmtTs(r.createdAt) || "—") + '</span>'
      +   env
      +   '<span class="run-acts">' + diagnose + bug + upload + '</span>'
      + '</div>'
      + (r.note ? '<p class="run-note">' + esc(r.note) + '</p>' : '')
      + runStepResultsHTML(r, rc && rc.steps)
      + ev
      + '</div>';
  }).join("");
  /* 每行都是一个拖拽补传区：截图直接拖到对应轮次，不用先点按钮 */
  if(writable){
    box.querySelectorAll(".run-item[data-run-id]").forEach(function(item){
      bindFileDrop(item, function(files){
        if(runsCaseId) uploadRunEvidence(runsCaseId, item.dataset.runId, files);
      });
    });
  }
}
function uploadRunEvidence(caseId, runId, files){
  var res = validateFiles(files, 0);
  reportRejected(res.rejected);
  if(!res.ok.length) return;
  var path = "/api/test-cases/" + encodeURIComponent(caseId) + "/runs/" + encodeURIComponent(runId) + "/attachments";
  var done = 0, failed = 0;
  var chain = Promise.resolve();
  res.ok.forEach(function(f){
    chain = chain.then(function(){
      return uploadAttachment(path, f).then(function(){ done++; }, function(){ failed++; });
    });
  });
  chain.then(function(){
    toast(failed ? "证据上传：成功 " + done + " 个，失败 " + failed + " 个" : "已上传 " + done + " 个证据", failed ? "warn" : "fs");
    if(runsDetailRunId) openRunDetailDialog(caseId, runsDetailRunId, runsCaseTitle, runsDetailPlanId);
    else openRunsDialog(caseId, runsCaseTitle);
    loadCases();
  });
}

/* ---------- 渲染 ---------- */

function render(){
  syncModeUI();
  if(tcMode === "defects"){
    renderDefects();
    return;
  }
  renderStats();
  if(tcMode === "bench"){
    ["tcCasesWrap", "tcCoverage", "tcReport", "tcPlans", "tcDefects"].forEach(function(id){
      $(id).hidden = true;
    });
    $("tcBench").hidden = false;
    $("tcMeta").textContent = "";
    return;
  }
  if(tcMode === "plans"){
    $("tcCasesWrap").hidden = true;
    $("tcCoverage").hidden = true;
    $("tcReport").hidden = true;
    $("tcPlans").hidden = false;
    $("tcStats").innerHTML = "";
    $("tcMeta").textContent = caseScopeAll
      ? caseScopeName() + " · 按项目分组"
      : (caseReqId ? "圈选 → 批量执行 → 完成留痕" : "");
    return;
  }
  if(tcMode === "coverage"){
    $("tcCasesWrap").hidden = true;
    $("tcCoverage").hidden = false;
    $("tcReport").hidden = true;
    $("tcPlans").hidden = true;
    $("tcMeta").textContent = "覆盖口径：需求至少 1 条用例";
    return;
  }
  if(tcMode === "report"){
    $("tcCasesWrap").hidden = true;
    $("tcCoverage").hidden = true;
    $("tcReport").hidden = false;
    $("tcPlans").hidden = true;
    /* 报告页的标题与口径都在页头 / 导出 banner，工具条不再重复一句 */
    $("tcMeta").textContent = "";
    return;
  }
  $("tcCasesWrap").hidden = false;
  $("tcCoverage").hidden = true;
  $("tcReport").hidden = true;
  $("tcPlans").hidden = true;
  $("tcDefects").hidden = true;
  syncPackBanner();
  $("tcStats").hidden = caseScopeAll && (!caseAllProj || !stats);
  syncQueryBar();
  syncCaseBars();
  syncSidePanel();
  renderSetDetail();
  syncBulkBar();
  syncFilterOptions();
  var anyFilter = caseFilterCount() > 0;
  if(caseScopeAll){
    var projects = caseScopeVisibleProjects();
    var metaAll;
    if(caseAllNarrow()){
      var setLabel = caseAllSet
        ? (caseAllSet === "__none" ? "未加入任何分组" : "分组「" + cut(caseAllSetName(caseAllProj, caseAllSet), 16) + "」")
        : "";
      metaAll = reqNameOf(caseAllProj) + (setLabel ? " · " + setLabel : "");
      if(anyFilter) metaAll += " · 筛选出 " + caseTotal + " 条";
      else metaAll += " · 共 " + caseTotal + " 条";
    }else{
      metaAll = caseScopeName() + " · " + projects.length + " 个项目";
      if(caseAllMoreProj) metaAll += " · 已载 " + caseAllProjShown + "/" + projects.length + " 个项目";
      if(anyFilter) metaAll += " · 筛选出 " + caseTotal + " 条";
      else metaAll += " · " + (caseAllMoreProj ? "已载项目共 " : "共 ") + caseTotal + " 条";
    }
    if(cases.length < caseTotal) metaAll += " · 已加载 " + cases.length + " 条";
    var errCount = caseGroups.filter(function(g){ return g.error; }).length;
    /* 有项目没取到时，条数只覆盖成功的项目：在标题里点明，别让「共 N 条」被当成全部 */
    if(errCount) metaAll += " · " + errCount + " 个项目加载失败";
    $("tcMeta").textContent = metaAll;
    if(!caseGroups.length){
      caseEmptyState({
        icon: "folder", title: caseAllProj ? "该项目已不可用" : "没有可用项目",
        actionLabel: caseAllProj ? "清空范围" : "",
        actionCmd: "clearScope"
      });
      return;
    }
    /* 空项目不占版面：全部项目下只列有内容或加载失败的项目，避免一屏都是空标题 */
    var visibleGroups = caseGroups.filter(function(g){ return g.items.length || g.error; });
    if(!visibleGroups.length && !anyFilter && caseAllMoreProj){
      /* 已载批次恰好都是空项目：不能停在空态，继续给「加载更多项目」 */
      $("tcList").innerHTML = '<p class="tc-group-empty">前 ' + caseAllProjShown + ' 个项目还没有测试用例，后面的项目可能还有。</p>'
        + '<button class="btn tc-load-more" type="button" data-tc-more-proj'
        + (caseAllMoreLoading ? " disabled" : "") + '>'
        + (caseAllMoreLoading ? "加载中…" : "加载更多项目（已加载 " + caseAllProjShown + " / 共 " + projects.length + " 个项目）")
        + '</button>';
      return;
    }
    if(!visibleGroups.length){
      var emptyTitle = searchText ? "没有匹配的用例"
        : (anyFilter ? "没有符合条件的用例"
          : (caseAllProj ? "该项目还没有测试用例" : "全部项目下还没有测试用例"));
      caseEmptyState({
        icon: anyFilter ? "filterOff" : "checklist",
        title: emptyTitle,
        actionLabel: anyFilter ? "清空筛选" : (caseCreateTargets().length ? "新建用例" : ""),
        actionCmd: anyFilter ? "clearFilter" : "newCase"
      });
      return;
    }
    var groupsHTML = visibleGroups.map(caseGroupHTML).join("");
    if(caseAllMoreProj){
      groupsHTML += '<button class="btn tc-load-more" type="button" data-tc-more-proj'
        + (caseAllMoreLoading ? " disabled" : "") + '>'
        + (caseAllMoreLoading ? "加载中…" : "加载更多项目（已加载 " + caseAllProjShown + " / 共 " + projects.length + " 个项目）")
        + '</button>';
    }
    $("tcList").innerHTML = groupsHTML;
    syncTcColumnWidth();
    return;
  }
  /* 计数只留一处：工具条「显示 X / 共 Y」；chips 条不再重复总数 */
  var metaText = "";
  var statTotal = stats ? (Number(stats.total) || 0) : 0;
  if(statTotal) metaText = anyFilter ? ("显示 " + caseTotal + " / 共 " + statTotal) : ("共 " + statTotal + " 条用例");
  if(cases.length < caseTotal) metaText += (metaText ? " · " : "") + "已加载 " + cases.length + " 条";
  if(caseGroupBy) metaText += (metaText ? " · " : "") + "按" + groupDimLabel() + "分组";
  /* 点左栏分组是静默筛选：在这行写明筛的是哪个分组，别人看截图也知道范围从哪来 */
  if(!caseScopeAll && setFilter !== "all" && caseGroupBy !== "set"){
    var fs = setFilter === "__none" ? null : setById(setFilter);
    metaText += (metaText ? " · " : "") + (setFilter === "__none"
      ? "未加入任何分组"
      : "只看分组「" + (fs ? cut(fs.name, 16) : "已删除的分组") + "」");
  }
  $("tcMeta").textContent = metaText;
  if(caseGroupBy){ renderGrouped(anyFilter); return; }
  var rows = cases;
  if(!rows.length && !anyFilter && !searchText && isWritable() && caseReqId){
    /* 真·零用例：给新手三条入口（AI / 导入 / 示例包）+ 一条用例长什么样的教育卡，
       替代只有一个「新建用例」按钮的空态 */
    $("tcList").innerHTML = caseEmptyEntriesHTML();
    var el0 = $("tcList");
    var bAi = el0.querySelector("[data-empty-ai]"), bIn = el0.querySelector("[data-empty-import]"), bPk = el0.querySelector("[data-empty-pack]");
    if(bAi) bAi.addEventListener("click", function(){ openAiCaseSource(false); });
    if(bIn) bIn.addEventListener("click", function(){ $("btnCaseCsvIn").click(); });
    if(bPk) bPk.addEventListener("click", function(){ openSamplePack(bPk); });
    return;
  }
  if(!rows.length){
    caseEmptyState({
      icon: anyFilter ? "filterOff" : "checklist",
      title: searchText ? "没有匹配的用例" : (anyFilter ? "没有符合条件的用例" : "还没有测试用例"),
      actionLabel: anyFilter ? "清空筛选" : (caseCreateTargets().length ? "新建用例" : ""),
      actionCmd: anyFilter ? "clearFilter" : "newCase"
    });
    return;
  }
  var html = caseTableHeadHTML() + rows.map(function(c){ return caseRowHTML(c); }).join("");
  if(caseHasMore){
    html += '<button class="btn tc-load-more" type="button" data-tc-more>加载更多（已加载 '
      + cases.length + ' / 共 ' + caseTotal + ' 条）</button>';
  }
  $("tcList").innerHTML = html;
  syncTcColumnWidth();
}
function groupDimLabel(){
  for(var i = 0; i < CASE_GROUP_DIMS.length; i++){
    if(CASE_GROUP_DIMS[i][0] === caseGroupBy) return CASE_GROUP_DIMS[i][1];
  }
  return "分组";
}
/* 拖拽语义随维度变化：目录是单归属（移动），用例集是多归属（加入），不能混用同一手势而不提示 */
function segmentDragHint(){
  if(caseGroupBy === "module") return "拖入段头 = 移动归属（单归属，原目录移出）";
  if(caseGroupBy === "set") return "拖入段头 = 加入分组（多归属，原分组保留）";
  if(caseGroupBy === "priority") return "拖入段头 = 改优先级";
  return "";
}
function syncDropBanner(){
  var el = $("tcDropBanner");
  if(!el) return;
  if(tcMode !== "cases" || caseScopeAll){ el.hidden = true; el.innerHTML = ""; return; }
  if(caseDrag){
    el.hidden = false;
    el.className = "tc-drop-banner live";
    el.innerHTML = icon("move", 13) + '<span>正在拖动 <b>' + caseDrag.count + '</b> 条用例'
      + (caseDrag.target
        ? '　放到「<b>' + esc(caseDrag.target) + '</b>」= ' + esc(caseDrag.action)
        : '　放到左侧目录节点或分组段头上完成归类') + '</span>';
    return;
  }
  if(caseOrderDrag){
    el.hidden = false;
    el.className = "tc-drop-banner live";
    el.innerHTML = icon("move", 13) + '<span>正在调整用例顺序'
      + (caseOrderDrag.target
        ? '　' + esc(caseOrderDrag.action) + '「<b>' + esc(caseOrderDrag.target) + '</b>」'
        : '　拖到目标行上：上/下半边决定插到它前面还是后面') + '</span>';
    return;
  }
  if(caseSetDrag){
    el.hidden = false;
    el.className = "tc-drop-banner live";
    el.innerHTML = icon("layers", 13) + '<span>正在拖动分组「<b>' + esc(caseSetDrag.name) + '</b>」'
      + (caseSetDrag.target
        ? '　' + esc(caseSetDrag.action) + '「<b>' + esc(caseSetDrag.target) + '</b>」'
        : '　放到别的分组上：中间＝成为子分组（继承可见范围），上/下边缘＝同级排序') + '</span>';
    return;
  }
  if(caseDirDrag){
    el.hidden = false;
    el.className = "tc-drop-banner live";
    el.innerHTML = icon("folder", 13) + '<span>正在拖动目录「<b>' + esc(caseDirDrag.name) + '</b>」'
      + (caseDirDrag.target
        ? '　' + esc(caseDirDrag.action) + '「<b>' + esc(caseDirDrag.target) + '</b>」'
        : '　放到别的目录上：中间＝成为子目录，上/下边缘＝同级排序') + '</span>';
    return;
  }
  var hint = caseGroupBy ? segmentDragHint() : "";
  if(!hint){ el.hidden = true; el.innerHTML = ""; return; }
  el.hidden = false;
  el.className = "tc-drop-banner";
  el.innerHTML = icon("alert", 13) + '<span>当前分组维度：<b>' + esc(groupDimLabel()) + '</b>　' + esc(hint) + '</span>';
}
/* 空态只留标题与动作：说明文字进按钮，用户少读一行、少猜一次 */
/* 零用例空态：三条入口 + 教育卡（新手友好版，见测试域 onboarding 原型） */
function caseEmptyEntriesHTML(){
  return '<div class="tc-empty-entries">'
    + '<div class="empty-state compact"><span class="es-ic">' + icon("checklist", 44) + '</span>'
    + '<h3>还没有测试用例</h3><p>从下面任选一种方式开始，几分钟后就能跑出第一份报告。</p></div>'
    + '<div class="tc-empty-grid">'
    + '<button class="tc-empty-card" type="button" data-empty-ai>' + icon("ai", 20)
    +   '<strong>AI 生成</strong><span>贴一段需求描述，自动生成结构化用例，再挑要留的</span></button>'
    + '<button class="tc-empty-card" type="button" data-empty-import>' + icon("upload", 20)
    +   '<strong>导入 Excel</strong><span>按模板批量导入已有用例，列错位会在预览里标出来</span></button>'
    + '<button class="tc-empty-card" type="button" data-empty-pack>' + icon("inbox", 20)
    +   '<strong>载入示例用例包</strong><span>20 条电商示例用例 + 1 个分组，练手后可整包删除</span></button>'
    + '</div>'
    + '<div class="tc-empty-edu">'
    + '<h4>' + icon("docW", 15) + ' 一条好用例长什么样</h4>'
    + '<ol><li><b>标题</b>：一句话说清验证点，如「未登录访问订单页跳登录」</li>'
    + '<li><b>前置条件</b>：执行前必须满足的状态，如「已有可登录的测试账号」</li>'
    + '<li><b>步骤</b>：一步一动作，执行人能照做不用猜</li>'
    + '<li><b>预期结果</b>：每步对应可核对的输出，失败就能转缺陷</li></ol>'
    + '<p class="foot-note">示例包里的 20 条用例都按这个结构写好，可直接抄。</p></div>'
    + '</div>';
}
/* 示例包横幅：单项目下存在 pack=1 的分组时常驻提示，可整包删除（删除按钮二次确认写清后果） */
function syncPackBanner(){
  var el = $("tcPackBanner");
  if(!el) return;
  if(tcMode !== "cases" || caseScopeAll || !caseReqId){ el.hidden = true; el.innerHTML = ""; return; }
  var pack = null;
  for(var i = 0; i < caseSets.length; i++){ if(Number(caseSets[i].pack) === 1){ pack = caseSets[i]; break; } }
  if(!pack){ el.hidden = true; el.innerHTML = ""; return; }
  el.hidden = false;
  el.innerHTML = icon("infoCircle", 14) + '<span>本项目载入了<b>示例用例包</b>（合成数据，仅用于练习）</span>'
    + '<button class="btn sm ghost" type="button" data-pack-del="' + esc(pack.id) + '">删除示例包</button>';
}
function caseEmptyState(opts){
  var el = $("tcList");
  el.innerHTML = UI.emptyState(opts);
  UI.bindEmptyCmd(el, { newCase: openCaseCreate, clearFilter: clearCaseFilters, clearScope: clearAllScope });
}
/* 分组段：段头带计数与结果分布，可折叠、可段内翻页、可整组全选；零用例的段保留，便于发现覆盖缺口 */
function renderGrouped(anyFilter){
  syncDropBanner();
  if(!caseGroupSegs.length){
    caseEmptyState({
      icon: anyFilter ? "filterOff" : "checklist",
      title: anyFilter ? "没有符合条件的用例" : "还没有可分组的内容",
      actionLabel: anyFilter ? "清空筛选" : "新建用例",
      actionCmd: anyFilter ? "clearFilter" : "newCase"
    });
    return;
  }
  $("tcList").innerHTML = caseGroupSegs.map(caseSegmentHTML).join("");
  syncTcColumnWidth();
}
function segmentBarHTML(s){
  var t = s.total || 1;
  function seg(n, color){
    return n ? '<i style="width:' + (n / t * 100).toFixed(1) + '%;background:' + color + '"></i>' : "";
  }
  return '<span class="tc-seg-bar" aria-hidden="true">'
    + seg(s.passed, "var(--success)") + seg(s.failed, "var(--danger)")
    + seg(s.blocked, "var(--warning)") + seg(s.skipped, "var(--text-3)")
    + seg(s.untested, "var(--border-strong)") + '</span>'
    + '<span class="tc-seg-legend">' + s.passed + ' 通过 / ' + s.failed + ' 失败 / ' + s.untested + ' 未执行</span>';
}
function caseSegmentHTML(s){
  var open = !caseGroupCollapsed[s.key];
  var rows = caseGroupRows[s.key] || [];
  var more = caseGroupMore[s.key] || {};
  var shown = Math.min(caseGroupShown[s.key] || 0, rows.length);
  var hint = segmentDragHint();
  var selOn = caseSelAll && caseSelScope && caseSelScope.key === s.key;
  var count = rows.length && rows.length < s.total ? (shown + " / " + s.total) : String(s.total);
  var head = '<div class="tc-seg-head" data-tc-seg="' + esc(s.key) + '">'
    + '<button class="tc-seg-toggle" type="button" data-tc-seg-toggle="' + esc(s.key) + '"'
    + ' aria-expanded="' + (open ? "true" : "false") + '" aria-label="' + (open ? "折叠分组" : "展开分组") + '">'
    + icon("chevronRight", 13) + '</button>'
    + '<span class="tc-seg-name" title="' + esc(s.label) + '">' + esc(s.label)
    + '<span class="tc-seg-count">' + count + ' 条</span></span>'
    + (s.total ? segmentBarHTML(s) : "")
    + '<span class="tc-seg-grow"></span>'
    + (hint && s.total ? '<span class="tc-seg-hint">' + icon("move", 11) + esc(hint) + '</span>' : "")
    + (s.total
      ? '<button class="btn sm ghost' + (selOn ? " soft" : "") + '" type="button" data-tc-seg-sel="' + esc(s.key) + '"'
        + ' title="选中本组全部 ' + s.total + ' 条（含未加载的行）">' + (selOn ? "取消全选本组" : "全选本组") + '</button>'
      : "")
    + '</div>';
  var body = "";
  if(open){
    var inner;
    if(more.error){
      inner = '<p class="tc-group-empty">本组加载失败：' + esc(more.error)
        + ' <button class="btn sm ghost" type="button" data-tc-seg-retry="' + esc(s.key) + '">重试</button></p>';
    }else if(!s.total){
      inner = '<p class="tc-group-empty">该分组下没有筛选范围内的用例</p>';
    }else if(!rows.length){
      inner = more.loading ? UI.skeletonRows(2) : '<p class="tc-group-empty">展开后加载本组用例</p>';
    }else{
      inner = caseTableHeadHTML() + rows.slice(0, shown).map(function(c){ return caseRowHTML(c, s.key); }).join("");
      if(shown < rows.length || more.hasMore){
        inner += '<button class="btn tc-load-more" type="button" data-tc-seg-more="' + esc(s.key) + '"'
          + (more.loading ? " disabled" : "") + '>'
          + (more.loading ? "加载中…" : "段内加载更多（已显示 " + shown + " / 共 " + s.total + " 条）") + '</button>';
      }
    }
    body = '<div class="tc-seg-body">' + inner + '</div>';
  }
  return '<section class="tc-seg' + (s.total ? "" : " is-empty") + '" data-tc-seg-drop="' + esc(s.key) + '">'
    + head + body + '</section>';
}
/* 全部项目：每个项目一段，段内沿用单项目的卡片与操作；分页、加载失败都按项目各自呈现 */
function caseGroupHTML(g){
  var anyFilter = statusFilter !== "all" || priFilter !== "all"
    || ownerFilter !== "all" || creatorFilter !== "all" || bugOnly || !!searchText;
  var count = g.items.length < g.total ? (g.items.length + " / " + g.total) : String(g.total);  /* 全部项目分段头带上项目集，避免同名或近似项目分不清是哪个集下的 */
  var setName = setNameById(reqSetId(g.reqId));
  var chips = "";
  if(caseScopeAll){
    /* 计数为 0 的分组不占 chip 位：点进去也只有空列表，留给左侧树 */
    var tops = caseAllTopSets(g.reqId).filter(function(s){ return allTopSetCount(s) > 0; });
    var ent = caseAllEntry(g.reqId);
    if(tops.length || (ent && ent.noneTotal > 0)){
      var show = tops.slice(0, 3);
      chips = '<span class="tc-gchips" aria-label="该项目的主要分组">'
        + '<span class="tc-gchips-label">分组</span>'
        + show.map(function(s){
          var on = allSetOn(g.reqId, s.id);
          var n = allTopSetCount(s);
          return '<button class="tc-gchip' + (on ? " on" : "") + '" type="button"'
            + ' data-tc-all-set-chip="' + esc(s.id) + '" data-tc-all-proj="' + esc(g.reqId) + '"'
            + ' aria-pressed="' + (on ? "true" : "false") + '" title="只看「' + esc(s.name) + '」（' + n + ' 条）">'
            + '<span class="tc-gchip-n">' + esc(cut(s.name, 12)) + '</span><b>' + n + '</b></button>';
        }).join("")
        + (tops.length > show.length ? '<span class="tc-gchip more" title="其余 ' + (tops.length - show.length) + ' 个分组在左侧树里">+' + (tops.length - show.length) + '</span>' : "")
        + (ent && ent.noneTotal > 0
          ? '<button class="tc-gchip' + (allSetOn(g.reqId, "__none") ? " on" : "") + '" type="button"'
            + ' data-tc-all-none-chip="' + esc(g.reqId) + '" aria-pressed="' + (allSetOn(g.reqId, "__none") ? "true" : "false") + '"'
            + ' title="只看没有加入任何可见分组的用例">未分组<b>' + ent.noneTotal + '</b></button>'
          : "")
        + '</span>';
    }
  }
  var head = '<div class="tc-group-head">'
    + (setName ? '<span class="tc-group-set" title="' + esc("项目集：" + setName) + '">' + esc(setName) + '</span>' : "")
    + '<span class="tc-group-name">' + esc(g.name) + '</span>'
    /* 失败时 total 是 0（没拿到），写成「0 条用例」会把故障说成空项目 */
    + (g.error ? "" : '<span class="tc-group-count">' + count + ' 条用例</span>')
    + chips
    + '<span class="tc-group-bar" aria-hidden="true"></span>'
    + (g.error ? '<span class="mini-tag over">加载失败</span>' : "")
    + (caseScopeAll && !caseAllNarrow()
      ? '<button class="btn sm ghost tc-group-enter" type="button" data-tc-all-enter="' + esc(g.reqId) + '"'
        + ' title="进入该项目：可新建用例、维护分组与拖拽归类">进入项目 →</button>'
      : "")
    + '</div>';
  var body;
  if(g.error){
    body = '<p class="tc-group-empty">该项目用例加载失败 <button class="btn sm ghost" type="button"'
      + ' data-tc-group-retry="' + esc(g.reqId) + '">重试</button></p>';
  }else if(!g.items.length){
    body = '<p class="tc-group-empty">' + (anyFilter ? "没有符合条件的用例"
      : (caseAllSet ? "该分组还没有用例" : "还没有测试用例")) + '</p>';
  }else{
    body = caseTableHeadHTML() + g.items.map(function(c){ return caseRowHTML(c); }).join("");
  }
  var more = "";
  if(g.hasMore){
    more = '<button class="btn tc-load-more" type="button" data-tc-more="' + esc(g.reqId) + '"'
      + (g.loading ? " disabled" : "") + '>'
      + (g.loading ? "加载中…" : "加载更多（已加载 " + g.items.length + " / 共 " + g.total + " 条）")
      + '</button>';
  }
  return '<section class="tc-group" data-tc-group="' + esc(g.reqId) + '">' + head
    + '<div class="tc-group-rows">' + body + '</div>' + more + '</section>';
}
function fillFilterSelect(id, allLabel, values, noneLabel, state, labelFn, counts){
  var sel = $(id);
  var hasCounts = !!counts && Object.keys(counts).length > 0;
  var n = function(key){ return (counts && counts[key] != null) ? "（" + counts[key] + "）" : ""; };
  /* 与工作项 / 缺陷一致：零结果选项隐藏，当前已选中的保留，避免筛选项误导为空 */
  if(hasCounts){
    values = values.filter(function(v){ return (counts[v] || 0) > 0 || v === state(); });
  }
  /* 「全部」不放候选数：数字与统计条「全部 N」重复，收起态的长度更要让给搜索框 */
  var html = '<option value="all">' + allLabel + '</option>';
  values.forEach(function(v){
    html += '<option value="' + esc(v) + '">' + esc(labelFn ? labelFn(v) : v) + n(v) + '</option>';
  });
  if(noneLabel && (!hasCounts || (counts.__none || 0) > 0 || state() === "__none")){
    html += '<option value="__none">' + noneLabel + n("__none") + '</option>';
  }
  sel.innerHTML = html;
  var valid = state() === "all" || (state() === "__none" && noneLabel)
    || values.indexOf(state()) !== -1;
  if(!valid) state("all");
  sel.value = state();
}
function caseFilterCount(){
  var n = 0;
  if(statusFilter !== "all") n++;
  if(!caseScopeAll && moduleFilter !== "all") n++;
  if(priFilter !== "all") n++;
  if(ownerFilter !== "all") n++;
  if(creatorFilter !== "all") n++;
  if(!caseScopeAll && demandFilter !== "all") n++;
  /* 全部项目下的「分组」是浏览范围（由范围条管理），不是筛选条件：
     计进来会让「清空筛选」看起来能取消分组，实际只清条件 */
  if(!caseScopeAll && setFilter !== "all") n++;
  if(bugOnly) n++;
  if(searchText) n++;
  return n;
}
/* 目录节点下拉：编辑 / 批量弹框共用。withKeep=true 时首项是「保持原值」，另给「移出目录」 */
function fillModuleSelect(sel, nodes, selected, withKeep){
  if(!sel) return;
  var html = withKeep
    ? '<option value="">保持原值</option><option value="__clear">移出目录（未归类）</option>'
    : '<option value="">未归类（不选目录）</option>';
  (nodes || []).forEach(function(n){
    var pad = "";
    for(var i = 1; i < Math.min(n.level, 7); i++) pad += "　";
    /* data-level / data-path 供自绘下拉还原层级与按全路径搜索；文本里的缩进留给原生下拉 */
    html += '<option value="' + esc(n.id) + '"'
      + ' data-level="' + esc(n.level || 1) + '"'
      + ' data-path="' + esc(modulePathOf(n.id, nodes)) + '">'
      + esc(pad + n.name) + '</option>';
  });
  sel.innerHTML = html;
  sel.value = selected || "";
  if(sel.value !== (selected || "")) sel.value = "";
}
/* 分类是项目内结构，筛选只在左树里表达；这里只做校验：目录被删或切换项目后回落到全部 */
function normalizeModuleFilter(){
  var nodes = caseModuleNodes || [];
  var valid = moduleFilter === "all" || moduleFilter === "__none"
    || nodes.some(function(n){ return n.id === moduleFilter; });
  if(!valid) moduleFilter = "all";
  return moduleFilter;
}
/* 查询条：排序 / 分组 / 每页 / 全选筛选结果。分组与目录面板都是项目内结构，全部项目下收起 */
function syncQueryBar(){
  var bar = $("tcQueryBar");
  if(!bar) return;
  bar.hidden = tcMode !== "cases" || !caseHasTargets();
  if(bar.hidden) return;
  var sortSel = $("tcSort");
  if(sortSel){
    if(sortSel.options.length !== CASE_SORTS.length){
      sortSel.innerHTML = CASE_SORTS.map(function(s){
        return '<option value="' + s[0] + '">' + esc(s[1]) + '</option>';
      }).join("");
    }
    sortSel.value = caseSort;
    sortSel.title = caseSort === "manual"
      ? "手动排序：直接拖动用例行改顺序；只在单项目、不分组、无其它筛选且已加载完时可用"
      : "";
    UI.markFiltered(sortSel, caseSort === "created" && caseSortDir === "desc");
  }
  var dirBtn = $("tcSortDir");
  if(dirBtn){
    var asc = caseSortDir === "asc";
    dirBtn.textContent = asc ? "↑" : "↓";
    dirBtn.setAttribute("aria-label", "当前" + (asc ? "升序" : "降序") + "，点击切换");
    dirBtn.title = "当前" + (asc ? "升序" : "降序") + "，点击切换";
  }
  var grp = $("tcGroupBy");
  if(grp){
    /* 全部项目本身就是按项目分段；单个项目才提供其它维度 */
    var dims = caseScopeAll ? [["project", "按项目"]] : CASE_GROUP_DIMS;
    var sig = dims.map(function(d){ return d[0]; }).join("|");
    if(grp.dataset.dims !== sig){
      grp.innerHTML = dims.map(function(d){
        return '<option value="' + d[0] + '">' + esc(d[1]) + '</option>';
      }).join("");
      grp.dataset.dims = sig;
    }
    grp.value = caseScopeAll ? "project" : caseGroupBy;
    grp.disabled = caseScopeAll;
    grp.title = caseScopeAll
      ? "全部项目按项目分段；切到单个项目后可按执行结果、优先级、目录、自定义分组等分段"
      : "按维度分段显示：段头带计数与结果分布，可折叠、可段内翻页、可整组全选";
    UI.markFiltered(grp, caseScopeAll ? true : !caseGroupBy);
  }
  var ps = $("tcPageSize");
  if(ps){
    ps.value = String(casePageSize);
    ps.disabled = !!caseGroupBy;
    ps.title = caseGroupBy
      ? "分组显示下按段分页（每段一次取 " + GROUP_PAGE + " 条），每页条数不适用"
      : "一次加载多少条；仍用「加载更多」继续，不改成页码";
  }
  var pb = $("tcPanelBtn");
  if(pb){
    /* 全部项目也保留分组面板：树在这里承担「先看哪个项目」的导航 */
    pb.hidden = false;
    pb.setAttribute("aria-expanded", caseSide ? "true" : "false");
    pb.classList.toggle("soft", !!caseSide);
    var lb = $("tcPanelBtnLabel");
    if(lb) lb.textContent = caseScopeAll ? "项目与分组" : "分组";
    pb.title = caseScopeAll
      ? (caseSide ? "收起项目与分组" : "展开项目与分组：在全部项目里就地查看某个项目或分组；写操作需进入项目")
      : (caseSide
        ? "收起左侧分组"
        : "展开左侧分组：把用例拖到分组＝加入分组（可多归属），删分组不删用例");
  }
  syncDirBtn();
  var gt = $("tcGrpToggleAll");
  if(gt){
    var segOpen = anySegmentExpanded();
    gt.hidden = !caseGroupBy;
    gt.textContent = segOpen ? "全部折叠" : "全部展开";
    gt.title = segOpen ? "折叠所有已展开的段" : "展开所有有内容的段";
  }
  var sa = $("tcSelFiltered");
  if(sa){
    var on = caseSelAll && !caseSelScope;
    /* 全部项目概览没有单一项目口径；收窄到项目后按该项目生效 */
    sa.hidden = caseScopeAll && !caseAllProj;
    sa.disabled = !caseTotal;
    sa.classList.toggle("soft", on);
    sa.textContent = (on ? "取消全选（" : "全选筛选结果（") + caseTotal + " 条）";
    sa.title = on ? "取消按筛选全选" : "选中当前筛选命中的全部用例（含未加载的行），一次最多 2000 条";
  }
}
function syncFilterOptions(){
  /* 候选值来自服务端 facets，不受当前筛选与已加载条数影响 */
  var owners = caseOwners;
  /* 分类只在项目内有意：全部项目下不提供分类筛选，避免跨项目同名分类被误读为同一范围 */
  normalizeModuleFilter();
  fillFilterSelect("tcOwner", "执行人：全部", owners, "未指定执行人", function(v){
    if(v === undefined) return ownerFilter;
    ownerFilter = v;
  }, null, caseFacetCounts.owner);
  fillFilterSelect("tcCreator", "创建人：全部", caseCreators, "未记录", function(v){
    if(v === undefined) return creatorFilter;
    creatorFilter = v;
  }, null, caseFacetCounts.creator);
  fillFilterSelect("tcPri", "优先级：全部", PRIORITIES, "未设置", function(v){
    if(v === undefined) return priFilter;
    priFilter = v;
  }, function(p){
    return p + " · " + priName(p);
  }, caseFacetCounts.priority);
  /* 搜索范围内置到搜索框：不再单独占一个开关按钮 */
  var caseSearchEl = $("tcSearch");
  if(caseSearchEl){
    var scopeText = caseScopeAll ? (caseAllProj ? "本项目" : "全部项目") : "本项目";
    var fields = caseSearchWide
      ? "标题 / 编号 / 分类 / 前置 / 测试数据 / 步骤 / 最近备注 / 需求与缺陷标题"
      : "标题 / 编号 / 分类";
    caseSearchEl.placeholder = "搜索" + scopeText + "用例…";
    caseSearchEl.title = "在" + scopeText + "内搜索：" + fields + "（编号如 TC-001）";
    caseSearchEl.setAttribute("aria-label", "在" + scopeText + "内按" + fields + "搜索测试用例");
  }
  var scopeSel = $("tcSearchScope");
  if(scopeSel){
    scopeSel.value = caseSearchWide ? "all" : "title";
    scopeSel.title = caseSearchWide
      ? "当前搜索范围：标题、编号、分类 + 前置、测试数据与步骤（大字段，较慢）"
      : "当前只搜标题、编号与分类；切到「含步骤与前置」才搜大字段";
  }
  $("tcBug").classList.toggle("soft", bugOnly);
  $("tcBug").setAttribute("aria-pressed", bugOnly ? "true" : "false");
  ["tcPri", "tcOwner", "tcCreator"].forEach(function(id){
    var el = $(id);
    if(el) UI.markFiltered(el, el.value === "all");
  });
  var clearBtn = $("tcClearFilter");
  if(clearBtn) clearBtn.hidden = tcMode !== "cases" || !caseFilterCount();
  /* 手机上筛选面板默认收起：按钮上带条件数，收起时也知道有几项在生效 */
  var filterCount = $("tcFilterCount");
  if(filterCount){
    var n = caseFilterCount();
    filterCount.hidden = !n;
    filterCount.textContent = n;
  }
  syncDirBtn();
  /* 目录树随列表一起刷新：弹层开着时计数与节点要跟着筛选 / 增删改更新 */
  if(UI.popOpen($("tcDirMenu"))) renderDirPanel();
}
function renderStats(){
  var s = stats || {};
  var total = Number(s.total) || 0;
  /* chips 直接就是执行结果筛选；计数始终是项目全量口径 */
  var chips = [
    ["all", "全部", "", total],
    ["passed", "通过", "ok", s.passed],
    ["failed", "失败", "over", s.failed],
    ["blocked", "阻塞", "warn", s.blocked],
    ["skipped", "跳过", "mute", s.skipped],
    ["untested", "未执行", "mute", s.untested]
  ];
  var info = "计数始终是项目全量口径，不随当前筛选变化；点计数即按该结果筛选";
  $("tcStats").innerHTML = chips.map(function(it){
    /* 0 值统一中性且不可点：没有命中的结果不该给一个点了没反应的按钮 */
    var n = Number(it[3]) || 0;
    var cls = n === 0 ? "mute" : it[2];
    var on = statusFilter === it[0];
    var off = n === 0 && !on;
    return '<button type="button" class="tc-stat ' + cls + (on ? " on" : "") + '" data-tc-status="' + it[0] + '"'
      + ' aria-pressed="' + (on ? "true" : "false") + '"'
      + (off ? " disabled" : "")
      + ' title="' + it[1] + ' · ' + n + ' 条' + (off ? "（本项暂无）" : "，点击按此结果筛选") + '">'
      + (it[2] ? '<i class="tc-dot ' + it[2] + '"></i>' : "") + it[1] + ' <b>' + n + '</b></button>';
  }).join("")
    + '<span class="tc-stat-info" role="img" aria-label="' + info + '" title="' + info + '">' + icon("infoCircle", 13) + '</span>';
  syncTcPageHead();
}

/* ---------- 用例保存视图（scope=testcase：项目 / 执行结果 / 筛选 / 展示方式） ---------- */

var tcViewsMenuEl = $("tcViewsMenu");
attachEnvDict($("runEnvironment"));
attachEnvDict($("defectEnvironment"));
function tcViewParams(){
  return {
    scope: "testcase", reqId: caseReqId || "", all: caseScopeAll ? 1 : 0, scopeValue: caseScopeValue,
    allProj: caseAllProj || "", allSet: caseAllSet || "",
    status: statusFilter, moduleId: moduleFilter, moduleSub: caseModuleSub ? 1 : 0,
    pri: priFilter, owner: ownerFilter, creator: creatorFilter, demandId: demandFilter, setId: setFilter,
    setSub: caseSetSub ? 1 : 0,
    bug: !!bugOnly, q: searchText || "", wide: caseSearchWide ? 1 : 0,
    sort: caseSort, sortDir: caseSortDir, groupBy: caseGroupBy, pageSize: casePageSize,
    mode: tcMode
  };
}
function tcViewMeaningful(p){
  return !!(p.reqId || p.all || (p.scopeValue && !p.scopeValue.all) || p.status !== "all" || p.moduleId !== "all" || p.pri !== "all"
    || p.owner !== "all" || p.creator !== "all" || p.demandId !== "all" || p.setId !== "all" || p.bug || p.q
    || p.groupBy || p.sort !== "created" || p.sortDir !== "desc" || p.pageSize !== 100
    || p.mode === "coverage" || p.mode === "report" || p.mode === "plans");
}
/* 旧视图存的是分类自由文本：按节点名解析回目录节点，解析不到就明示忽略，不静默当成「全部」 */
function resolveModuleName(reqId, name){
  var hit = null;
  caseModuleNodes.forEach(function(n){ if(n.name === name) hit = n.id; });
  if(hit || (reqId === caseReqId && caseModuleNodes.length)) return Promise.resolve(hit);
  return API.getAllPages("/api/test-modules", { reqId: reqId }, { parallel: true }).then(function(nodes){
    var id = null;
    (nodes || []).forEach(function(n){ if(n.name === name) id = n.id; });
    return id;
  }).catch(function(){ return null; });
}
function applyTcView(v){
  var p;
  try{ p = JSON.parse(v.params || "{}"); }
  catch(e){ toast("视图参数损坏，无法应用", "bad"); return; }
  if(!p || p.scope !== "testcase" || (p.mode && p.mode !== "cases" && p.mode !== "coverage"
    && p.mode !== "report" && p.mode !== "plans")){
    toast("视图参数不合法，无法应用（可删除后重新保存）", "bad");
    return;
  }
  if(p.reqId && rt.reqList.some(function(r){ return r.id === p.reqId; })){
    if(p.reqId !== caseReqId){
      caseSetsReq = null;
      caseSets = [];
      caseSetsError = "";
      caseDirQuery = "";
      caseDirOpen = {};
    }
    caseReqId = p.reqId;
  }
  statusFilter = typeof p.status === "string" && p.status ? p.status : "all";
  moduleFilter = typeof p.moduleId === "string" && p.moduleId ? p.moduleId : "all";
  caseModuleSub = !!(p.moduleSub === 1 || p.moduleSub === true);
  priFilter = typeof p.pri === "string" && p.pri ? p.pri : "all";
  ownerFilter = typeof p.owner === "string" && p.owner ? p.owner : "all";
  creatorFilter = typeof p.creator === "string" && p.creator ? p.creator : "all";
  demandFilter = typeof p.demandId === "string" && p.demandId ? p.demandId : "all";
  setFilter = typeof p.setId === "string" && p.setId ? p.setId : "all";
  caseSetSub = !(p.setSub === 0 || p.setSub === false);
  bugOnly = !!p.bug;
  searchText = typeof p.q === "string" ? p.q.toLowerCase() : "";
  caseSearchWide = !!(p.wide === 1 || p.wide === true);
  caseSort = CASE_SORTS.some(function(s){ return s[0] === p.sort; }) ? p.sort : "created";
  caseSortDir = p.sortDir === "asc" ? "asc" : "desc";
  casePageSize = [50, 100].indexOf(Number(p.pageSize)) >= 0 ? Number(p.pageSize) : 100;
  caseGroupBy = CASE_GROUP_DIMS.some(function(d){ return d[0] === p.groupBy; }) ? (p.groupBy || "") : "";
  tcMode = p.mode === "coverage" ? "coverage"
    : (p.mode === "report" ? "report" : (p.mode === "plans" ? "plans" : "cases"));
  var rawScope = p.scopeValue && typeof p.scopeValue === "object" ? p.scopeValue : null;
  var savedScope = rawScope ? canonicalMulti(rawScope, rt.reqList || [], {}) : null;
  /* 报告视图保留「全部项目 / 项目集 / 单个项目」三态；其余视图可保存多选范围 */
  if(tcMode === "report"){
    var reqList = rt.reqList || [];
    var rawSets = rawScope && Array.isArray(rawScope.sets) ? rawScope.sets : [];
    var rawProjs = rawScope && Array.isArray(rawScope.projects) ? rawScope.projects : [];
    var setHit = rawScope && !rawScope.all && rawSets.length === 1 && !rawProjs.length
      && reqList.some(function(r){ return r.setId === rawSets[0]; });
    var projHit = rawScope && !rawScope.all && !rawSets.length && rawProjs.length === 1
      && reqList.some(function(r){ return r.id === rawProjs[0]; }) ? rawProjs[0] : "";
    if(rawScope && rawScope.all){
      caseScopeAll = true;
      caseScopeValue = { all:true, sets:[], projects:[] };
      caseReqId = "";
    }else if(setHit){
      caseScopeAll = true;
      caseScopeValue = { all:false, sets:[rawSets[0]], projects:[] };
      caseReqId = "";
    }else if(projHit){
      caseScopeAll = false;
      caseScopeValue = { all:false, sets:[], projects:[projHit] };
      caseReqId = projHit;
    }else if(p.all === 1 || p.all === true){
      caseScopeAll = true;
      caseScopeValue = { all:true, sets:[], projects:[] };
      caseReqId = "";
    }else{
      var only = p.reqId && reqList.some(function(r){ return r.id === p.reqId; }) ? p.reqId
        : (caseReqId && reqList.some(function(r){ return r.id === caseReqId; }) ? caseReqId
          : ((reqList.filter(function(r){ return !r.archivedAt; })[0] || {}).id || ""));
      if(only){
        caseReqId = only;
        caseScopeValue = { all:false, sets:[], projects:[only] };
        caseScopeAll = false;
      }else{
        caseScopeAll = true;
        caseScopeValue = { all:true, sets:[], projects:[] };
        caseReqId = "";
      }
    }
  }else if(savedScope){
    var scopeIds = expandedProjects(savedScope, rt.reqList || [], {});
    if(!savedScope.all && scopeIds.length === 1 && !savedScope.sets.length){
      caseReqId = scopeIds[0];
      caseScopeValue = { all:false, sets:[], projects:[caseReqId] };
      caseScopeAll = false;
    }else{
      caseScopeValue = savedScope;
      caseScopeAll = true;
      caseReqId = "";
    }
  }else if(p.all === 1 || p.all === true){
    caseScopeValue = { all:true, sets:[], projects:[] };
    caseScopeAll = true;
    caseReqId = "";
  }else{
    caseReqId = p.reqId && rt.reqList.some(function(r){ return r.id === p.reqId; }) ? p.reqId
      : (caseReqId && rt.reqList.some(function(r){ return r.id === caseReqId; }) ? caseReqId : "");
    caseScopeValue = { all:false, sets:[], projects:caseReqId ? [caseReqId] : [] };
    caseScopeAll = false;
  }
  if(caseScopeAll){ moduleFilter = "all"; demandFilter = "all"; setFilter = "all"; caseGroupBy = ""; }
  /* 全部项目壳内的收窄目标随视图保存；不合法时回到概览，避免落在一个不存在的项目上 */
  caseAllProj = tcMode !== "report" && caseScopeAll && typeof p.allProj === "string" && p.allProj
    && caseScopeVisibleProjects().some(function(r){ return r.id === p.allProj; }) ? p.allProj : "";
  caseAllSet = caseAllProj && typeof p.allSet === "string" ? p.allSet : "";
  if(caseAllProj){
    caseReqId = caseAllProj;
    caseAllOpen[caseAllProj] = true;
    var viewSetId = reqSetId(caseAllProj);
    if(viewSetId) caseAllGrpOpen[viewSetId] = true;
  }
  /* 视图可能落在另一个项目上：先清掉旧项目的执行结果计数，等列表回来再填 */
  if(caseScopeAll) stats = null;
  if(UI.popOpen($("tcDirMenu"))) UI.closeAllPops();
  if(caseSide === "set" && !caseScopeAll) loadCaseSets();
  if($("tcSearch")) $("tcSearch").value = searchText;
  syncReqSel();
  syncModeUI();
  caseScrollTop();
  function go(){
    if(tcMode === "coverage") loadCoverage();
    else if(tcMode === "report") loadTestReport();
    else if(tcMode === "plans") loadPlans();
    else loadCases();
    toast("已应用视图「" + v.name + "」", "fs");
  }
  var legacy = typeof p.module === "string" && p.module && p.module !== "all" ? p.module : "";
  if(legacy && !p.moduleId && tcMode === "cases" && !caseScopeAll && caseReqId){
    if(legacy === "__none"){ moduleFilter = "__none"; go(); return; }
    moduleFilter = "all";
    resolveModuleName(caseReqId, legacy).then(function(id){
      if(id) moduleFilter = id;
      else toast("视图里的分类「" + legacy + "」已不是目录节点，该条件已忽略", "warn");
      go();
    });
    return;
  }
  go();
}
function saveTcView(){
  var p = tcViewParams();
  if(!tcViewMeaningful(p)){ toast("先选择项目或设置筛选条件，再保存视图", "warn"); return; }
  UI.showPrompt({
    title: "保存用例视图",
    desc: "保存当前项目、执行结果与筛选条件；同名保存将覆盖原视图",
    label: "视图名称（≤20 字）", maxLength: 20, okText: "保存"
  }).then(function(name){
    if(!name) return;
    var overwrite = savedViewsFor("testcase").some(function(v){ return v.name === name; });
    API.post("/api/views", { name: name, params: JSON.stringify(p) }).then(function(){
      toast((overwrite ? "已覆盖视图「" : "已保存视图「") + name + "」", "fs");
      loadViews().then(renderTcViewsMenu);
    }).catch(function(ex){ toast(ex.message || "保存失败", "bad"); });
  });
}
function deleteTcView(id){
  UI.showConfirm({ title: "删除视图", msg: "确定删除该用例视图？不影响用例数据。", okText: "删除视图" }).then(function(ok){
    if(!ok) return;
    API.del("/api/views/" + encodeURIComponent(id)).then(function(){
      toast("视图已删除", "fs");
      loadViews().then(renderTcViewsMenu);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
function renderTcViewsMenu(){
  if(!tcViewsMenuEl) return;
  var views = savedViewsFor("testcase");
  var html = '<div class="menu-title">用例视图</div>';
  if(!views.length){
    html += '<div class="menu-field"><p class="foot-note" style="margin:0">还没有保存的用例视图</p></div>';
  }else{
    html += views.map(function(v){
      return '<div class="menu-row">' +
        '<button class="menu-item" type="button" data-tc-view="' + esc(v.id) + '" title="应用视图：' + esc(v.name) + '">' + esc(v.name) + '</button>' +
        '<button class="icon-btn sm" type="button" data-tc-view-del="' + esc(v.id) + '" aria-label="删除视图" title="删除视图">' + icon("close", 12) + '</button>' +
      '</div>';
    }).join("");
  }
  html += '<div class="menu-foot"><button class="btn sm" type="button" data-tc-view-save>保存当前为视图</button></div>';
  tcViewsMenuEl.innerHTML = html;
}
/* 测试五模式已并到全局子导航：模式切换后同步高亮，避免还要维护页内分段 */
function syncTcSubnav(){
  if(document.body.dataset.view !== "testcases") return;
  /* 左侧栏子项与顶部子导航同口径：首屏进入时模块可能尚未注册，路由会按默认 cases 高亮，
     这里用当前真实模式再校一次，页内分段切换（含同模式 no-op）也走这里 */
  syncNavState("testcases");
  var el = document.getElementById("subNav");
  if(!el) return;
  /* 覆盖收进「测试计划」页签；报告已提升为全局子导航独立入口 */
  var tab = tcMode === "coverage" ? "plans" : tcMode;
  el.querySelectorAll("[data-sub-tab]").forEach(function(b){
    var on = b.dataset.subTab === tab;
    b.classList.toggle("on", on);
    if(on) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current");
  });
  paintDefectBadge();
}
/* 手机端项目域导航：面包屑显示当前项目，子页负责跨域跳转 */
function tcDomainScopeId(){
  if(tcMode === "defects") return defReqId || "";
  return caseScopeAll ? (caseAllProj || "") : (caseReqId || "");
}
/* 手机项目域里的「分支」子页：未接入 Git 时不露出 */
var tcGit = null;
function syncTcDomainBranches(){
  var btn = document.querySelector('#tcDomain [data-tc-domain="branches"]');
  if(!btn) return;
  if(tcGit !== null){ btn.hidden = !tcGit; return; }
  import("./branches.js").then(function(m){ return m.gitEnabled(); }).then(function(on){
    tcGit = !!on;
    var b = document.querySelector('#tcDomain [data-tc-domain="branches"]');
    if(b) b.hidden = !tcGit;
  }).catch(function(){ tcGit = false; });
}
function syncTcDomain(){
  var cur = $("tcCrumbProj");
  if(!cur) return;
  syncTcDomainBranches();
  var name = tcMode === "defects" ? defectScopeName() : (tcMode === "report" ? reportScopeName() : caseScopeName());
  /* 项目集引入后，面包屑补一级「项目集」：项目归属不再只靠选项目时的分组猜 */
  var scopeId = tcDomainScopeId();
  var setName = scopeId ? setNameById(reqSetId(scopeId)) : "";
  var setEl = $("tcCrumbSet"), setSep = $("tcCrumbSetSep");
  if(setEl){
    setEl.hidden = !setName;
    setEl.textContent = setName;
    setEl.title = setName;
  }
  if(setSep) setSep.hidden = !setName;
  cur.textContent = name;
  cur.title = setName ? (setName + " › " + name) : name;
}
/* ---------- 页头：按模式补原型标题、范围副标题与专属按钮 ---------- */
function tcScopeName(){
  if(tcMode === "defects") return defectScopeName();
  if(tcMode === "report") return reportScopeName();
  /* 覆盖矩阵只落到单个项目，不能沿用用例页残留的「全部项目」口径 */
  if(tcMode === "coverage") return caseReqId ? reqNameOf(caseReqId) : "全部项目";
  if(caseScopeAll) return caseAllProj ? reqNameOf(caseAllProj) : caseScopeName();
  return caseReqId ? reqNameOf(caseReqId) : "全部项目";
}
function paintTcTabCount(){
  function set(tab, n){
    var btn = document.querySelector('#subNav [data-sub-tab="' + tab + '"]');
    if(!btn) return;
    var el = btn.querySelector(".tc-tabcount");
    if(!n){
      if(el) el.hidden = true;
      return;
    }
    if(!el){
      el = document.createElement("span");
      el.className = "tc-tabcount";
      btn.appendChild(el);
    }
    el.hidden = false;
    el.textContent = n;
  }
  set("cases", tcCaseCount());
  set("defects", defectOpenCount || 0);
  set("plans", (plans && plans.length) || 0);
}
/* 单项目看项目全量；全部项目概览下 stats 为空，退回跨项目合计（与列表头「共 N 条」同源） */
function tcCaseCount(){
  if(caseScopeAll && !caseAllProj) return Number(caseTotal) || 0;
  return Number(stats && stats.total) || 0;
}
function syncTcPageHead(){
  if(document.body.dataset.view !== "testcases") return;
  var titles = { bench:"测试 · 工作台", cases:"测试 · 用例", defects:"测试 · 缺陷", plans:"测试 · 计划", coverage:"测试 · 覆盖矩阵", report:"测试 · 测试报告" };
  var scope = tcScopeName() || "全部项目";
  var phTitle = $("pageTitleText"), phSub = $("pageSub"), pill = $("pagePill"), acts = $("pageActions");
  if(phTitle) phTitle.textContent = titles[tcMode] || "测试";
  var sub = "";
  if(tcMode === "cases"){
    sub = scope + " · 用例库 " + tcCaseCount() + " 条";
  }else if(tcMode === "defects"){
    sub = scope + " · 默认只看未关闭；关闭的缺陷需显式切到「已关闭」。";
  }else if(tcMode === "plans"){
    sub = scope + " · 圈选用例 → 批量执行 → 完成留痕";
  }else if(tcMode === "coverage"){
    sub = scope + " · 需求 × 用例 × 缺陷";
  }else if(tcMode === "bench"){
    var bd = benchData && benchDerived();
    var zero = bd && bd.casesTotal === 0 && bd.plansTotal === 0;
    /* 工作台汇总始终是空间内可见且未归档的全部项目，不跟用例页的项目筛选 */
    sub = "全部项目 · " + (zero ? "从零开始，四步跑通第一次测试" : "测试的日常从这里开始");
  }else{
    /* 报告范围是单个项目时项目名已在标题 pill 上，副标题不再重复；项目集/全部项目保留范围名 */
    var rvRep = reportScopeValue();
    var projectOnly = rvRep.kind === "project" && !!rvRep.id;
    sub = (projectOnly ? "" : scope + " · ") + "项目当前状态（每用例最近一次），非发布证据";
  }
  if(phSub) phSub.textContent = sub;
  if(pill){
    var showPill = tcMode === "defects" && defectOpenCount > 0;
    var pillText = showPill ? ("未关闭 " + defectOpenCount) : "";
    /* 报告页把项目名收进标题范围 chip，与原型「测试报告 + 2.4 回归·第2轮」同构 */
    if(tcMode === "report"){
      var rvPill = reportScopeValue();
      if(rvPill.kind === "project" && rvPill.id){ showPill = true; pillText = reqNameOf(rvPill.id); }
    }
    pill.hidden = !showPill;
    pill.textContent = pillText;
  }
  if(acts){
    var html = "";
    if(tcMode === "cases"){
      if(isWritable() && ((!caseScopeAll) || !!caseAllProj)){
        html += '<button class="btn" type="button" data-tc-head="import">' + icon("download", 14) + ' 导入</button>';
      }
      if(caseCreateTargets().length){
        html += '<button class="btn primary" type="button" data-tc-head="case-new">' + icon("plus", 14) + ' 新建用例</button>';
      }
    }else if(tcMode === "defects"){
      if(defectCreateTargets().length){
        html += '<button class="btn" type="button" data-tc-head="def-import">' + icon("download", 14) + ' 导入</button>'
          + '<button class="btn primary" type="button" data-tc-head="def-new">' + icon("plus", 14) + ' 新建缺陷</button>';
      }
    }else if(tcMode === "plans"){
      if(planCreateTargets().length){
        html += '<button class="btn primary" type="button" data-tc-head="plan-new">' + icon("plus", 14) + ' 新建计划</button>';
      }
    }else if(tcMode === "coverage"){
      html += '<button class="btn tc-head-primary" type="button" data-tc-head="cov-export">' + icon("download", 14) + ' 导出 CSV</button>';
    }else if(tcMode === "report"){
      html += '<button class="btn" type="button" data-tc-head="report-note">' + icon("infoCircle", 14) + ' 口径说明</button>'
        + (reportZero
          ? '<button class="btn primary" type="button" disabled title="还没有执行数据，记录一次执行后即可导出">' + icon("download", 14) + ' 导出报告</button>'
          : '<button class="btn primary" type="button" data-tc-head="report-export">' + icon("download", 14) + ' 导出报告</button>');
    }
    acts.innerHTML = html;
    acts.hidden = !html;
  }
  paintTcTabCount();
}
function setTcMode(mode){
  if(mode !== "bench" && mode !== "cases" && mode !== "defects" && mode !== "plans" && mode !== "coverage" && mode !== "report") return;
  if(mode === tcMode){ UI.closeAllPops(); syncModeUI(); return; }
  tcMode = mode;
  /* 每次进入计划页签重新取版本候选，避免在别处新建版本后筛选缺项 */
  if(mode === "plans") planVersionAllKey = "";
  if(mode === "bench" || mode === "cases"){ try{ localStorage.setItem(TC_MODE_KEY, mode); }catch(e){} }
  /* 测试报告用统一单选范围（全部项目 / 项目集 / 单项目），切进来时保留已有三态，覆盖矩阵保留多选概览 */
  if(mode === "report"){
    var rv = reportScopeValue();
    if(rv.kind === "project"){
      caseReqId = rv.id;
      caseScopeValue = { all:false, sets:[], projects:[rv.id] };
      caseScopeAll = false;
    }else if(rv.kind === "set"){
      caseScopeAll = true;
      caseScopeValue = { all:false, sets:[rv.id], projects:[] };
      caseReqId = "";
    }else if(caseScopeAll && caseScopeValue && caseScopeValue.all){
      caseScopeAll = true;
      caseScopeValue = { all:true, sets:[], projects:[] };
      caseReqId = "";
    }else{
      /* 复合多选在单选报告里表达不了：收窄到单个项目 */
      var listRep = rt.reqList || [];
      var ids = caseScopeIds().filter(function(id){
        return listRep.some(function(r){ return r.id === id && !r.archivedAt; });
      });
      var only = ids.length === 1 ? ids[0]
        : (caseReqId && listRep.some(function(r){ return r.id === caseReqId && !r.archivedAt; }) ? caseReqId
          : ((listRep.filter(function(r){ return !r.archivedAt; })[0] || {}).id || ""));
      if(only){
        caseReqId = only;
        caseScopeValue = { all:false, sets:[], projects:[only] };
        caseScopeAll = false;
      }else{
        caseScopeAll = true;
        caseScopeValue = { all:true, sets:[], projects:[] };
        caseReqId = "";
      }
    }
    caseAllProj = "";
    caseAllSet = "";
  }
  /* 切页签时任何浮层都不该跨页残留：计划的新建菜单、范围选择器共用同一层浮层栈 */
  UI.closeAllPops();
  if(mode !== "defects"){ defBatchMode = false; defBatch = {}; }
  syncReqSel();
  syncModeUI();
  paintCaseReviewCtl();
  /* 视图内切换页签（工作台/报告/计划…）也要同步全局子导航高亮 */
  if(activeView === "testcases") updateSubnavState("testcases");
  if(tcMode === "bench") loadBench();
  else if(tcMode === "coverage") loadCoverage();
  else if(tcMode === "report") loadTestReport();
  else if(tcMode === "plans") loadPlans();
  else if(tcMode === "defects") loadDefects();
  else { render(); loadCases(); }
}
function currentTcMode(){ return tcMode; }
function syncModeUI(){
  var bench = tcMode === "bench";
  var cov = tcMode === "coverage";
  var rep = tcMode === "report";
  var plan = tcMode === "plans";
  var def = tcMode === "defects";
  var view = $("view-testcases");
  if(view){
    view.classList.toggle("bench-mode", bench);
    view.classList.toggle("cov-mode", cov);
    view.classList.toggle("rep-mode", rep);
    view.classList.toggle("plans-mode", plan);
    view.classList.toggle("def-mode", def);
    /* 单项目口径：用例表按原型收成「工具头 + 平铺表」的一张卡；全部项目概览仍按项目分段 */
    view.classList.toggle("tc-single", !caseScopeAll || !!caseAllProj);
  }
  document.querySelectorAll("#tcModeSeg [data-tc-mode]").forEach(function(b){
    b.setAttribute("aria-pressed", b.dataset.tcMode === tcMode ? "true" : "false");
  });
  /* 覆盖收进「测试计划」页签：只有计划/覆盖显示第二排页签；报告已提升为独立入口 */
  var planTabs = $("tcPlanTabs");
  if(planTabs){
    planTabs.hidden = !(plan || cov);
    planTabs.querySelectorAll("[data-tc-mode]").forEach(function(b){
      b.setAttribute("aria-pressed", b.dataset.tcMode === tcMode ? "true" : "false");
    });
  }
  document.querySelectorAll("#tcDomain [data-tc-mode]").forEach(function(b){
    var on = b.dataset.tcMode === tcMode;
    b.classList.toggle("on", on);
    if(on) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current");
  });
  var domCases = document.querySelector('#tcDomain [data-tc-domain="testcases"]');
  if(domCases){
    var casesOn = tcMode === "cases";
    domCases.classList.toggle("on", casesOn);
    if(casesOn) domCases.setAttribute("aria-current","page"); else domCases.removeAttribute("aria-current");
  }
  syncTcSubnav();
  syncTcDomain();
  syncQueryBar();
  syncScopeBar();
  var bn = $("btnCaseNew");
  if(bn) bn.style.display = !bench && !cov && !rep && !plan && !def && caseCreateTargets().length ? "" : "none";
  var bulkBar = $("tcBulkBar");
  if(bulkBar && tcMode !== "cases") bulkBar.hidden = true;
  /* 手机把筛选收进可展开面板：非用例模式、或没有项目可筛时，入口一并收起 */
  var defBar = $("tcDefectBar");
  syncCaseBars();
  if(defBar) defBar.hidden = !def;
  var covCtl = $("tcCovCtl");
  if(covCtl) covCtl.hidden = !cov;
  /* 缺陷页用自己的项目范围；隐藏公共项目下拉。范围选择器会在 select 旁生成触发按钮，
     只改 style.display 藏不住按钮，切 hidden 让挂载逻辑同步收起两个元素 */
  var reqSel = $("tcReq");
  if(reqSel) reqSel.hidden = def;
  syncPlanBar();
  var caseBar = $("tcFilterBar"), caseBarBtn = $("tcFilterBtn");
  if(tcMode !== "cases" && caseBar && caseBar.classList.contains("is-open")){
    caseBar.classList.remove("is-open");
    if(caseBarBtn) caseBarBtn.setAttribute("aria-expanded", "false");
  }
  var csvOut = $("btnCaseCsvOut"), csvIn = $("btnCaseCsvIn"), planNew = $("btnPlanNew");
  var importWrap = $("tcImportWrap");
  var aiBtn = $("btnCaseAi"), auditBtn = $("btnCaseAudit"), defNew = $("btnDefectNew");
  var defTriage = $("btnDefTriage");
  /* 导出、导入、AI 生成都只针对一个具体项目，全部项目概览下收起，避免把范围写成模糊的全量。
     收窄到项目后 caseReqId 已指向该项目：导入导出按单项目口径可用，与批量修改一致；
     AI 生成仍只在真正进入项目后开放 */
  var singleScope = !caseScopeAll;
  var ioScope = singleScope || !!caseAllProj;
  if(csvOut) csvOut.style.display = tcMode === "cases" && ioScope && caseReqId ? "" : "none";
  if(csvIn) csvIn.style.display = tcMode === "cases" && ioScope && isWritable() ? "" : "none";
  if(importWrap) importWrap.style.display = tcMode === "cases" && ioScope && isWritable() ? "" : "none";
  if(aiBtn) aiBtn.style.display = tcMode === "cases" && singleScope && isWritable() ? "" : "none";
  /* 完整性检查是只读能力：收窄到项目（含全部项目概览下选定一个项目）即可用，不要求写权限 */
  if(auditBtn) auditBtn.style.display = tcMode === "cases" && ioScope && caseReqId ? "" : "none";
  /* AI 分诊是只读能力：缺陷页始终可用（含全部项目概览），可用性由注册表置灰表达 */
  if(defTriage) defTriage.style.display = def ? "" : "none";
  /* 该按钮初始带 hidden 属性，而全局 [hidden]{display:none!important} 优先级高于行内 display，
     必须切 hidden 本身，改 style.display 永远显示不出来。
     计划 tab 下始终可见：没选项目时点按给提示，而不是让入口整个消失。 */
  if(planNew) planNew.hidden = !plan;
  if(defNew) defNew.hidden = !def || !defectCreateTargets().length;
  var statsEl = $("tcStats"), defPane = $("tcDefects");
  /* 全部项目下没有单一项目的执行结果，统计条让位给分组标题；
     计划模式的统计在计划里，列表与详情共用同一个空容器，必须整块隐藏而不是只清空，
     否则空元素会带着上下外边距夹在两段 flex gap 之间 */
  if(statsEl) statsEl.hidden = bench || plan || def || (tcMode === "cases" && caseScopeAll);
  if(defPane) defPane.hidden = !def;
  var benchEl = $("tcBench");
  if(benchEl) benchEl.hidden = !bench;
  if(def || bench){
    ["tcCasesWrap", "tcCoverage", "tcReport", "tcPlans"].forEach(function(id){
      var el = $(id);
      if(el) el.hidden = true;
    });
  }
  document.querySelectorAll("#tcStats [data-tc-status]").forEach(function(b){
    var on = b.dataset.tcStatus === statusFilter;
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.classList.toggle("on", on);
  });
  syncTcPageHead();
}
/* ---------- 批量维护：勾选、全选与批量设置 ---------- */

function caseSelIds(){ return Object.keys(caseSel); }
function caseWritableLoaded(){ return cases.filter(caseWritable); }
/* 列表重新加载前直接收起批量条，避免骨架屏上方残留上一次的勾选数 */
function resetCaseSel(){
  caseSel = {};
  caseSelAll = false;
  caseSelScope = null;
  caseExclude = {};
  var bar = $("tcBulkBar");
  if(bar) bar.hidden = true;
}
function clearCaseSel(){
  resetCaseSel();
  syncBulkBar();
}
/* 勾选语义分两种：明确 ID（只覆盖已加载的行）与按筛选生效（含未加载的行）。
   后者取消勾选记一条排除，重新勾选即撤销排除。 */
function toggleCaseSel(id, on, segKey){
  if(!id) return;
  if(caseSelAll){
    if(caseSelScope && segKey && segKey !== caseSelScope.key){ syncBulkBar(); return; }
    if(on) delete caseExclude[id];
    else{
      if(Object.keys(caseExclude).length >= 500){
        toast("取消勾选的行最多 500 条，请改用明确勾选", "warn");
        syncBulkBar();
        return;
      }
      caseExclude[id] = true;
    }
    syncBulkBar();
    return;
  }
  if(on){
    if(caseSelIds().length >= 200){
      toast("单次最多勾选 200 条；要覆盖未加载的行请用「全选筛选结果」", "warn");
      syncBulkBar();
      return;
    }
    caseSel[id] = true;
  }else{
    delete caseSel[id];
  }
  syncBulkBar();
}
/* 全选筛选结果：范围是当前筛选（或某一组），服务端按条件生效，不受分页限制 */
function selectAllFiltered(){
  if(caseScopeAll && !caseAllProj){ toast("「全选筛选结果」需要先切到单个项目，或先在左侧选中一个项目", "warn"); return; }
  if(!caseAllEffectiveReq()){ toast("先选择项目", "warn"); return; }
  if(!caseTotal){ toast("当前筛选没有命中用例", "warn"); return; }
  if(caseSelAll && !caseSelScope){ clearCaseSel(); render(); return; }
  if(caseTotal > 2000){
    toast("当前筛选命中 " + caseTotal + " 条，超过单次 2000 条上限；请先缩小筛选范围", "warn");
    return;
  }
  caseSel = {};
  caseExclude = {};
  caseSelAll = true;
  caseSelScope = null;
  syncBulkBar();
  render();
}
/* 列表头同时承担两级全选与批量动作：默认显示排序 / 分组 / 每页，
   有勾选时批量动作原地替换这些工具，不额外占一行 */
function syncBulkBar(){
  var bar = $("tcBulkBar"), head = $("tcQueryBar");
  if(!bar || !head) return;
  var writable = caseWritableLoaded();
  var n = caseSelCount();
  /* 没有可编辑行时整条批量行不出现：零结果的「共 0 条可编辑」不如不留 */
  var show = tcMode === "cases" && caseHasTargets() && writable.length > 0 && !$("tcCasesWrap").hidden;
  head.hidden = !show;
  if(!show){ bar.hidden = true; return; }
  var overview = caseScopeAll && !caseAllProj;
  var loadedSel = writable.filter(function(c){ return caseRowSelected(c, null); }).length;
  var allOn = writable.length > 0 && loadedSel === writable.length;
  var allBox = $("tcBulkAll");
  allBox.checked = allOn;
  allBox.indeterminate = !allOn && loadedSel > 0;
  allBox.disabled = overview || !writable.length || !!(caseSelAll && caseSelScope);
  allBox.title = overview
    ? "全部项目概览只读浏览；批量修改需先在左侧选中一个项目"
    : (allBox.disabled
      ? (writable.length
        ? "已全选「" + caseSelScope.label + "」组；要改选其他行请先取消全选本组"
        : "当前筛选下没有可编辑的用例")
      : "勾选当前已加载的可编辑行（最多 200 条）");
  $("tcBulkAllLabel").textContent = caseSelAll ? "全选已加载（按条件生效）" : "全选已加载";
  $("tcBulkCount").innerHTML = overview
    ? '<span class="tc-bulk-ro">全部项目概览 · 只读</span>'
    : (n
      ? ('已选 <b>' + n + '</b> 条')
      : ("共 " + writable.length + " 条可编辑"));
  var loaded = writable.length;
  var hintEl = $("tcBulkHint");
  /* 只留选择范围这一条状态；「勾选只作用于已加载行」进 title，不常驻 */
  hintEl.textContent = (!overview && caseSelAll)
    ? (caseSelScope
      ? "范围：「" + caseSelScope.label + "」组内全部 " + caseSelTotal() + " 条"
      : "范围：当前筛选匹配的 " + (n || caseSelTotal()) + " 条")
    : "";
  hintEl.title = (overview || caseSelAll)
    ? hintEl.textContent
    : "勾选只作用于当前已加载的 " + loaded + " 条；要覆盖未加载的行，请用「全选筛选结果」";
  /* 结果都在已加载的行里时，「全选筛选结果」与「全选已加载」等价，弱化掉免得两条路选同一批 */
  var selBtn = $("tcSelFiltered");
  if(selBtn) selBtn.hidden = !caseSelAll && caseTotal <= writable.length;
  /* 选中后把排序 / 分组等工具让位给批量动作：同一行内交换，不新增行高 */
  var tools = $("tcListHeadTools");
  if(tools) tools.hidden = n > 0;
  bar.hidden = n === 0;
  if(n === 0) return;
  ["btnTcBatchEdit", "btnTcBatchPri", "btnTcBatchSet", "btnTcBatchPlan", "btnTcBatchExport", "btnTcBatchDel"].forEach(function(id){
    var b = $(id);
    if(b) b.disabled = !n;
  });
  /* 移出分组只在「按某个分组筛选」或「全选本组（分组维度）」时有明确对象；
     全部项目收窄时分组在 caseAllSet 上，不在 setFilter 里 */
  var unset = $("btnTcBatchUnset");
  if(unset){
    var scopeSet = caseSelScope && caseSelScope.dim === "set" ? caseSelScope.key
      : (caseScopeAll
        ? (caseAllSet && caseAllSet !== "__none" ? caseAllSet : "")
        : (setFilter !== "all" && setFilter !== "__none" ? setFilter : ""));
    var scopeSetObj = caseScopeAll ? caseAllSetById(caseReqId, scopeSet) : setById(scopeSet);
    if(scopeSet && setDynamic(scopeSetObj)) scopeSet = "";
    unset.hidden = !scopeSet;
    unset.dataset.setId = scopeSet;
  }
  $("btnTcBatchClear").hidden = !n;
  /* 批量通过评审：只在单项目 + 已开启评审 + 有评审权限时出现，其余项目不占位 */
  var revBtn = $("btnTcBatchReview");
  if(revBtn){
    var revOk = !overview && caseReviewState.reqId === caseReqId
      && caseReviewState.enabled && caseReviewState.canManage;
    revBtn.hidden = !revOk;
    revBtn.disabled = !revOk || !n;
  }
  Array.prototype.forEach.call($("tcList").querySelectorAll("[data-tc-pick]"), function(box){
    var on = caseRowSelected({ id: box.dataset.tcPick }, box.dataset.tcPickSeg || null);
    box.checked = on;
    var row = box.closest(".tc-row");
    if(row) row.classList.toggle("is-selected", on);
  });
}
/* 列表头吸顶高度：全部项目段头用它让位，批量条出现 / 换行时同步，避免互相遮挡 */
function syncListHeadVar(){
  var head = $("tcQueryBar"), view = $("view-testcases");
  if(!head || !view) return;
  /* 列表头 top:0 吸在滚动区的内边距之下，段头要让出「头高 + 内边距」，否则被盖住一截 */
  var padTop = parseFloat(getComputedStyle(view).paddingTop) || 0;
  var h = head.hidden ? 0 : Math.ceil(head.getBoundingClientRect().height + padTop);
  view.style.setProperty("--tc-lh-h", h + "px");
}
if(window.ResizeObserver && $("tcQueryBar")){
  new ResizeObserver(syncListHeadVar).observe($("tcQueryBar"));
  window.addEventListener("resize", syncListHeadVar);
}
/* 操作列在断点切换时会隐藏次要按钮：视口变化后重新量一次，避免旧的 --tc-acts-w 把标题列挤没 */
var tcActsResizeTimer = null;
window.addEventListener("resize", function(){
  if(tcActsResizeTimer) clearTimeout(tcActsResizeTimer);
  tcActsResizeTimer = setTimeout(function(){
    tcActsResizeTimer = null;
    if(activeView === "testcases" && tcMode === "cases") syncTcColumnWidth();
  }, 120);
});
/* 批量改分类 / 改优先级共用一个弹框：只改填写的项，其余保持原值 */
function openBatchDialog(focus){
  if(!caseHasSel()){ toast("请先勾选用例", "warn"); return; }
  var n = caseSelCount();
  $("caseBatchSub").textContent = caseSelAll
    ? "已选 " + n + " 条（按筛选条件生效，含未加载的行）；只修改选择的项，「保持原值」不变。"
    : "已选 " + n + " 条用例；只修改选择的项，「保持原值」不变。";
  fillModuleSelect($("bModule"), caseModuleNodes, "", true);
  /* 全部项目收窄后首次打开批量弹窗：目录树还没跟列表一起取，单独补一次。
     记下发起时的项目：弹窗开着切了范围，回来的目录不能贴到新项目上 */
  var batchReq = caseAllProj;
  if(caseScopeAll && batchReq && !caseModuleNodes.length){
    API.getAllPages("/api/test-modules", { reqId: batchReq }, { parallel: true }).then(function(nodes){
      if(!caseAllNarrow() || caseAllProj !== batchReq) return;
      caseModuleNodes = nodes || [];
      fillModuleSelect($("bModule"), caseModuleNodes, "", true);
    }).catch(function(){ /* 目录加载失败时仍可改优先级 */ });
  }
  $("bPri").value = "";
  $("btnBatchSave").disabled = false;
  UI.openModal($("dlgCaseBatch"), "select");
  setTimeout(function(){ $(focus === "pri" ? "bPri" : "bModule").focus(); }, 30);
}
function saveBatchEdit(){
  if(caseBatchSaving) return;
  if(!caseHasSel()){ toast("请先勾选用例", "warn"); return; }
  var moduleId = $("bModule").value;
  var pri = $("bPri").value;
  var body = caseSelection();
  if(moduleId === "__clear") body.moduleAction = "clear";
  else if(moduleId){ body.moduleAction = "set"; body.moduleId = moduleId; }
  else body.moduleAction = "keep";
  if(pri === "__clear") body.priorityAction = "clear";
  else if(pri){ body.priorityAction = "set"; body.priority = pri; }
  else body.priorityAction = "keep";
  if(body.moduleAction === "keep" && body.priorityAction === "keep"){
    toast("选择目录节点或优先级后再应用", "warn");
    return;
  }
  caseBatchSaving = true;
  $("btnBatchSave").disabled = true;
  API.put("/api/test-cases/batch", body).then(function(r){
    var msg = "已更新 " + ((r && r.updated) || 0) + " 条用例";
    if(r && r.skipped) msg += "，跳过 " + r.skipped + " 条（已不存在或无权修改）";
    toast(msg, "fs");
    caseBatchSaving = false;
    $("btnBatchSave").disabled = false;
    UI.closeModal($("dlgCaseBatch"));
    clearCaseSel();
    loadCasesKeepingScroll();
  }).catch(function(ex){
    caseBatchSaving = false;
    $("btnBatchSave").disabled = false;
    toast(ex.message || "批量更新失败", "bad");
  });
}
function batchDeleteCases(){
  if(!caseHasSel()){ toast("请先勾选用例", "warn"); return; }
  var n = caseSelCount();
  var scope = caseSelAll
    ? (caseSelScope ? "「" + caseSelScope.label + "」组内按条件匹配的 " : "当前筛选命中的全部 ")
    : "勾选的 ";
  UI.showConfirm({
    title: "批量删除用例",
    msg: "将删除" + scope + "<b>" + n + "</b> 条用例，执行流水、失败证据与计划圈选一并清理，且不可恢复。",
    okText: "删除 " + n + " 条"
  }).then(function(ok){
    if(!ok) return;
    return API.post("/api/test-cases/batch-delete", caseSelection()).then(function(r){
      var msg = "已删除 " + ((r && r.deleted) || 0) + " 条用例";
      if(r && r.skipped) msg += "，跳过 " + r.skipped + " 条（已不存在或无权删除）";
      toast(msg, "fs");
      clearCaseSel();
      loadCasesKeepingScroll();
    });
  }).catch(function(ex){ toast(ex.message || "批量删除失败", "bad"); });
}

/* 批量通过评审：仅 pending 生效，其余逐条跳过并报原因；驳回因必填原因不做批量 */
function batchApproveReview(){
  if(!caseHasSel()){ toast("请先勾选用例", "warn"); return; }
  var n = caseSelCount();
  UI.showConfirm({
    title: "批量通过评审",
    msg: "将通过" + (caseSelAll ? "筛选命中的全部 " : "勾选的 ") + "<b>" + n + "</b> 条用例的评审，"
      + "被通过的用例会收到通知；不在评审中的用例会跳过。",
    okText: "通过 " + n + " 条"
  }).then(function(ok){
    if(!ok) return;
    return API.post("/api/test-cases/review-approve-batch", caseSelection()).then(function(r){
      var msg = "已通过评审 " + ((r && r.approved) || 0) + " 条";
      if(r && r.skipped && r.skipped.length){
        msg += "，跳过 " + r.skipped.length + " 条（" + (r.skipped[0].reason || "状态不符") + " 等）";
      }
      toast(msg, "fs");
      clearCaseSel();
      loadCasesKeepingScroll();
    });
  }).catch(function(ex){ toast(ex.message || "批量通过评审失败", "bad"); });
}

function moduleNodeById(id, nodes){
  var list = nodes || caseModuleNodes;
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i];
  return null;
}
/* 目录全路径（父 / 子）：列表与弹窗都按路径显示，避免同名子节点看不出归属 */
function modulePathOf(id, nodes){
  var list = nodes || caseModuleNodes;
  var byId = {};
  list.forEach(function(n){ byId[n.id] = n; });
  var parts = [], cur = byId[id], guard = 0;
  while(cur && guard++ <= list.length){
    parts.unshift(cur.name);
    cur = cur.parentId ? byId[cur.parentId] : null;
  }
  return parts.join(" / ");
}
function caseModuleLabel(c){
  if(c.moduleId){
    var p = modulePathOf(c.moduleId);
    if(p) return p;
  }
  return c.module || "";
}
function caseRowHTML(c, segKey){
  /* 元信息按「归属」与「执行」拆两行：第一行看出这条用例属于谁，第二行看出它怎么跑、跑到哪 */
  var modLabel = caseModuleLabel(c);
  var line1 = [], flags = [];
  var revChip = caseReviewChipHTML(c);
  if(revChip) flags.push(revChip);
  if(c.demandTitle) line1.push('<span class="tc-kv"><em>需求</em>' + assocLinkHTML("demand", c.demandId, cut(c.demandTitle, 26)) + '</span>');
  if(c.tasks && c.tasks.length){
    var first = c.tasks[0];
    var firstLabel = (itemNoText(first.itemNo) ? itemNoText(first.itemNo) + " " : "") + cut(first.taskTitle || first.taskId, 22);
    var firstLink = assocLinkHTML("task", first.taskId, firstLabel);
    line1.push('<span class="tc-kv"><em>工作项</em>' + (c.tasks.length > 1 ? firstLink + " 等 " + c.tasks.length + " 个" : firstLink) + '</span>');
  }
  if(c.caseType) line1.push('<span class="tc-kv"><em>类型</em>' + esc(CASE_TYPE_LABEL[c.caseType] || c.caseType) + '</span>');
  if(c.stage) line1.push('<span class="tc-kv"><em>阶段</em>' + esc(CASE_STAGE_LABEL[c.stage] || c.stage) + '</span>');
  if(c.tags && c.tags.length) line1.push('<span class="tc-kv"><em>标签</em>' + c.tags.map(function(t){ return esc(t); }).join("、") + '</span>');
  var blocked = c.latestStatus === "blocked" && c.latestNote
    ? '<span class="tc-blocked" title="' + esc(c.latestNote) + '">' + icon("alert", 12) + '<span class="tc-ell">' + esc(cut(c.latestNote, 30)) + '</span></span>'
    : "";
  if(blocked) flags.push(blocked);
  if(c.latestBugResolved && c.latestStatus === "failed" && latestRunUsesBug(c)){
    flags.push('<span class="tc-retest-flag nw">缺陷已修复 · 待复测</span>');
  }
  var w = caseWritable(c);
  var acts = "";
  /* 评审队列：待评审行直接给 通过 / 驳回，省掉「打开抽屉再翻评审卡」两步；只在单项目且开启评审时出现 */
  var revSt = caseReviewStateFor(c.reqId);
  if(!caseScopeAll && revSt.enabled && revSt.canManage && c.reviewStatus === "pending"){
    acts += '<button class="btn sm ghost" type="button" data-tc-review="approve" data-tc-review-id="' + esc(c.id)
      + '" title="通过评审，允许进入执行">' + icon("check", 13) + ' 通过</button>';
    acts += '<button class="btn sm ghost danger" type="button" data-tc-review="reject" data-tc-review-id="' + esc(c.id)
      + '" title="驳回评审（需填写原因）">' + icon("close", 13) + ' 驳回</button>';
  }
  acts += '<button class="btn sm ghost" type="button" data-tc-runs="' + esc(c.id) + '" title="查看执行历史与失败证据">'
    + icon("clock", 13) + ' 记录</button>';
  if(w){
    /* 已有执行结果时语义是回归再测，按钮文案随之变化，避免误以为还没执行过 */
    acts += '<button class="btn sm" type="button" data-tc-run="' + esc(c.id) + '" title="'
      + (c.latestStatus ? "再执行一轮并记录结果（历史结果保留在执行记录里）" : "执行用例并记录结果") + '">'
      + icon("play", 13) + ' ' + (c.latestStatus ? "重新执行" : "执行") + '</button>';
  }
  if(c.latestBugTaskId){
    /* 关联缺陷已修复关闭、最新执行仍失败：提示「待复测」，点击回到缺陷确认后重测 */
    var retest = c.latestBugResolved && c.latestStatus === "failed" && latestRunUsesBug(c);
    /* 列窄，标签只留语义：缺陷标题进 tooltip，否则四个动作会把操作列撑到标题列没地方 */
    acts += '<button class="btn sm ghost' + (retest ? " tc-retest" : "") + '" type="button" data-tc-bug="' + esc(c.id) + '" title="'
      + (retest ? "关联缺陷已修复关闭，点击打开缺陷并复测确认：" : "打开关联缺陷：")
      + esc(c.latestBugTaskTitle || c.latestBugTaskId) + '">'
      + (retest ? icon("refresh", 13) + ' 待复测' : icon("alert", 13) + ' 缺陷') + '</button>';
  }
  if(latestRunNeedsDefect(c) && canFileDefect(c.reqId || caseReqId)){
    acts += '<button class="btn sm ghost danger" type="button" data-tc-defect="' + esc(c.id) + '">转缺陷</button>';
  }
  if(w){
    /* 编辑 / 删除收进常显的 ⋯ 菜单：不再依赖 hover，触屏也能发现。
       菜单由 openCaseRowMenu 挂到 body 上定位：列表卡片有 overflow:hidden，留在行内会被裁掉 */
    acts += '<span class="tc-menu-wrap">'
      + '<button class="icon-btn sm" type="button" data-tc-menu="' + esc(c.id) + '" aria-haspopup="menu" aria-expanded="false" aria-label="更多操作" title="更多操作">'
      + icon("more", 15) + '</button></span>';
  }
  var sel = caseRowSelected(c, segKey);
  var dragging = !!(caseDrag && (caseDrag.anchor === c.id || caseRowSelected(c, segKey)));
  /* 全部项目概览只读：跨项目批量没有确定的项目口径（目录、分组都按项目算），不提供勾选 */
  var pick = w && !(caseScopeAll && !caseAllProj)
    ? '<input type="checkbox" class="tc-pick" data-tc-pick="' + esc(c.id) + '"'
      + (segKey ? ' data-tc-pick-seg="' + esc(segKey) + '"' : "")
      + (sel ? " checked" : "") + ' aria-label="选择用例 ' + esc(c.title) + '" />'
    : "";
  var statusTip = c.latestStatus
    ? (STATUS_LABEL[c.latestStatus] || "") + (c.latestBy ? " · " + c.latestBy : "") + (c.latestAt ? " · " + fmtTs(c.latestAt) : "") + (c.latestNote ? "\n" + c.latestNote : "")
    : "还没有执行记录";
  return '<div class="tc-row' + (sel ? " is-selected" : "") + (dragging ? " is-dragging" : "") + (c.id === caseKbId ? " is-kb" : "") + '"'
    + ' data-tc-open="' + esc(c.id) + '"'
    + (manualOrderScope() ? ' data-tc-order-row="' + esc(c.id) + '"' : "")
    + (w && !caseScopeAll ? ' draggable="true" data-tc-drag="' + esc(c.id) + '"' : "")
    + '>'
    + (pick || '<span class="tc-pick-cell" aria-hidden="true"></span>')
    + '<span class="tc-no" title="' + (caseNoText(c) ? "用例编号（项目内固定，可用于缺陷与评审引用）" : "该用例暂无编号") + '">'
    + esc(caseNoText(c)) + '</span>'
    + '<div class="tc-main">'
    +   '<div class="tc-title" title="' + esc(c.title) + '">' + esc(c.title) + '</div>'
    +   (line1.length ? '<div class="tc-meta">' + line1.join("") + '</div>' : "")
    +   (flags.length ? '<div class="tc-meta tc-meta-2">' + flags.join("") + '</div>' : "")
    + '</div>'
    + '<span class="tc-c-mod" title="' + esc(modLabel || "未分组") + '">' + (modLabel ? esc(modLabel) : '<span class="tc-none">—</span>') + '</span>'
    + '<span class="tc-c-pri">' + (c.priority ? priTagHTML(c.priority) : '<span class="tc-none">—</span>') + '</span>'
    + '<span class="tc-c-res" title="' + esc(statusTip) + '">' + statusBadgeHTML(c.latestStatus) + '</span>'
    + '<span class="tc-c-owner" title="' + esc(c.latestBy || "") + '">' + (c.latestBy ? esc(c.latestBy) : '<span class="tc-none">—</span>') + '</span>'
    + '<span class="tc-c-time">' + (c.latestAt ? esc(fmtTs(c.latestAt).substring(0, 5)) : '<span class="tc-none">—</span>') + '</span>'
    + '<div class="tc-acts">' + acts + '</div>'
    + '</div>';
}
/* 每行都是独立 grid：操作列写 auto 时各行按自己的按钮宽度算，表头与数据行会互相错位。
   渲染后量一次最宽的操作区，表头与所有行共用同一个列宽（--tc-acts-w），列就固定对齐。 */
function tcActsWidth(scope){
  var acts = scope.querySelectorAll(".tc-acts"), w = 0;
  for(var i = 0; i < acts.length; i++){
    var el = acts[i], prev = el.style.width;
    /* 操作区当前被列宽压着，直接量拿到的是列宽；临时按内容撑开量完还原 */
    el.style.width = "max-content";
    var box = el.getBoundingClientRect().width;
    el.style.width = prev;
    if(box > w) w = box;
  }
  return w;
}
var TC_MIN_MAIN = 220;
function syncTcColumnWidth(){
  var list = $("tcList");
  if(!list) return;
  /* 按项目分段的列表每段是一张独立的表，各段自己量：不能因为某条用例带缺陷就压窄所有项目的标题列 */
  var scopes = list.querySelectorAll(".tc-group-rows, .tc-seg-body");
  var targets = scopes.length ? scopes : [list];
  for(var i = 0; i < targets.length; i++){
    var sc = targets[i];
    sc.classList.remove("tc-scope-compact", "tc-scope-tight");
    var w = tcActsWidth(sc);
    if(!w) continue;
    sc.style.setProperty("--tc-acts-w", Math.ceil(w) + "px");
    /* 操作列过宽会把标题列压成几个字：先把缺陷/转缺陷收进行尾 ⋯ 菜单，仍不够再把「记录」也收进去。
       隐藏的按钮仍在 DOM 里，openCaseRowMenu 会按需补出对应菜单项 */
    var main = sc.querySelector(".tc-main");
    if(main && main.getBoundingClientRect().width < TC_MIN_MAIN){
      sc.classList.add("tc-scope-compact");
      w = tcActsWidth(sc) || w;
      sc.style.setProperty("--tc-acts-w", Math.ceil(w) + "px");
      main = sc.querySelector(".tc-main");
      if(main && main.getBoundingClientRect().width < TC_MIN_MAIN){
        sc.classList.add("tc-scope-tight");
        w = tcActsWidth(sc) || w;
        sc.style.setProperty("--tc-acts-w", Math.ceil(w) + "px");
      }
    }
  }
}
function caseTableHeadHTML(){
  return '<div class="tc-thead" aria-hidden="true">'
    + '<span></span>'
    + '<span>编号</span>'
    + '<span>用例</span>'
    + '<span>分组</span>'
    + '<span>优先级</span>'
    + '<span>最近结果</span>'
    + '<span>执行人</span>'
    + '<span>更新</span>'
    + '<span class="tc-th-acts">操作</span>'
    + '</div>';
}
function cut(s, n){
  s = String(s || "");
  return s.length > n ? s.substring(0, n) + "…" : s;
}

/* ---------- 用例编辑 ---------- */

function demandStatusLabel(st){
  if(!st) return "";
  return { review:"待评审", pass:"已通过", plan:"已排期", done:"已完成", closed:"已关闭", rej:"已拒绝", canceled:"已取消", cancelled:"已取消" }[st] || "未知状态";
}
function demandPickLabel(d){
  var tag = demandStatusLabel(d.status);
  return d.title + (tag ? "（" + tag + "）" : "");
}
function loadDemandOptions(reqId){
  if(!reqId) return Promise.resolve([]);
  if(demandOptions.reqId === reqId && demandOptions.loading) return demandOptions.loading;
  if(demandOptions.reqId === reqId && demandOptions.list.length && !demandOptions.error) return Promise.resolve(demandOptions.list);
  demandOptions.reqId = reqId;
  demandOptions.list = [];
  demandOptions.total = 0;
  demandOptions.error = null;
  demandOptions.loading = API.get("/api/demands/page", {
    reqId: reqId, offset: 0, limit: DEMAND_OPTIONS_PAGE_SIZE, sort: "created"
  }).then(function(page){
    if(demandOptions.reqId === reqId){
      demandOptions.list = page.items || [];
      demandOptions.total = page.total || 0;
      demandOptions.error = null;
    }
    demandOptions.loading = null;
    return demandOptions.list;
  }).catch(function(ex){
    /* 失败不能返回 []：调用方会把"加载失败"当成"确实没有需求"并清空关联 */
    if(demandOptions.reqId === reqId){
      demandOptions.list = [];
      demandOptions.error = ex || new Error("需求候选加载失败");
    }
    demandOptions.loading = null;
    return null;
  });
  return demandOptions.loading;
}
/* ---------- 关联需求选择器：候选一页 + 关键词走服务端搜索 ---------- */

function demandMetaText(d){
  return [demandStatusLabel(d.status), d.priority, d.versionName].filter(Boolean).join(" · ");
}
function syncDemandTrigger(){
  var sel = $("cDemand"), text = $("cDemandPickerText");
  if(!sel || !text) return;
  var label = sel.value && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].textContent : "";
  text.textContent = sel.value ? (label || "原关联需求") : "搜索并选择需求";
  text.classList.toggle("placeholder", !sel.value);
  var btn = $("cDemandPicker");
  if(btn) btn.classList.toggle("is-empty", !sel.value);
  var state = $("cDemandState");
  if(state){
    var st = sel.getAttribute("data-status") || "";
    state.textContent = st;
    state.hidden = !st;
  }
  var clear = $("cDemandClear");
  if(clear) clear.hidden = !sel.value;
}
/* 隐藏的 select 只承载 id：候选浮层不依赖 option 列表，避免上百条 option 拖慢弹窗 */
function setDemandValue(id, label, status){
  var sel = $("cDemand");
  if(!sel) return;
  sel.innerHTML = id ? '<option value="' + esc(id) + '">' + esc(label || "原关联需求") + '</option>' : "";
  sel.value = id || "";
  if(status) sel.setAttribute("data-status", status); else sel.removeAttribute("data-status");
  syncDemandTrigger();
}
function resetDemandFirstPage(){
  var cached = demandOptions.reqId === caseFormReqId;
  demandPicker.list = cached ? demandOptions.list : [];
  demandPicker.total = cached ? demandOptions.total : 0;
}
/* 已完成需求不再接收新用例（服务端同口径）：候选里隐藏，已关联的原需求仍保留展示 */
function demandPickableList(selectedId){
  return (demandPicker.list || []).filter(function(d){
    return d.status !== "done" || d.id === selectedId;
  });
}
/* ---------- 用例 → AI 建需求并关联（表单与详情两处选择器共用） ---------- */
function caseStepsBrief(steps){
  var lines = [];
  (steps || []).forEach(function(s, i){
    var a = String((s && s.action) || "").trim();
    var e = String((s && s.expected) || "").trim();
    if(!a && !e) return;
    lines.push((i + 1) + ". " + (a ? "操作：" + a : "") + (e ? (a ? "；" : "") + "预期：" + e : ""));
  });
  return lines.join("\n").slice(0, 4000);
}
function caseDemandAiOff(){
  var cap = aiCap("demand.from_case");
  return cap && cap.available === false ? (cap.unavailableReason || "这个 AI 能力当前不可用") : "";
}
function decorateCaseDemandAi(btn){
  if(!btn) return;
  if(!caseDemandAiCapBound){
    caseDemandAiCapBound = true;
    aiReady(function(){
      if(demandPicker.el && UI.popOpen(demandPicker.el)) renderDemandPicker();
      if(caseDemandDetailAiRefresher) caseDemandDetailAiRefresher();
    });
  }
  var cap = aiCap("demand.from_case");
  if(!cap) return;
  var off = cap.available === false;
  btn.classList.toggle("is-off", off);
  if(off){
    btn.setAttribute("aria-disabled", "true");
    btn.title = cap.unavailableReason || "AI 当前不可用，请先在个人设置中开通";
  }else{
    btn.removeAttribute("aria-disabled");
    var qh = cap.dailyLimit != null && cap.remainingToday != null
      ? "（今日剩余 " + cap.remainingToday + " 次）" : "";
    btn.title = "用 AI 根据当前测试用例起草一条需求，打开新建表单确认后创建并自动关联" + qh;
  }
}
function caseDemandAiBtnHTML(busy){
  return '<button class="btn sm soft sp-ai-create' + (busy ? " loading" : "") + '" type="button" data-demand-ai' +
    (busy ? ' disabled aria-busy="true"' : '') + '>' + icon("ai", 14) +
    '<span>' + (busy ? "AI 起草中…" : "AI 建需求并关联") + '</span></button>';
}
function caseDemandAiErrHTML(err){
  if(!err) return "";
  return '<div class="sp-ai-err">' + esc(err) +
    (/配置|AI|Key|密钥|模型|额度|能力/.test(err) ? ' <a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a>' : '') +
    '</div>';
}
function openCaseAiDemandForm(reqId, res, fallbackTitle, onCreated){
  openNewDemand({
    reqId: reqId,
    title: res.title || fallbackTitle,
    description: res.description || "",
    acceptText: res.acceptance || "",
    itemKind: res.itemKind || "",
    priority: res.priority || "",
    categoryId: res.categoryId || "",
    categoryName: res.categoryName || "",
    aiFrom: "case",
    aiNote: res.note || "",
    onCreated: onCreated
  });
}
function linkAiDemandToCaseForm(reqId, id, title, categoryId){
  if(!id) return;
  if(caseFormReqId !== reqId || !$("cDemand") || !$("dlgCase") || !$("dlgCase").classList.contains("open")){
    toast("需求已创建，请在「关联需求」里手动选择", "warn");
    return;
  }
  var item = { id: id, title: title, status: "review", categoryId: categoryId || "" };
  demandPicker.list = [item].concat((demandPicker.list || []).filter(function(d){ return d.id !== id; }));
  if(demandOptions.reqId === reqId){
    demandOptions.list = [item].concat((demandOptions.list || []).filter(function(d){ return d.id !== id; }));
  }
  chooseDemand(id);
  toast("已创建并关联需求：「" + title + "」", "fs");
}
function startAiCaseDemandForm(el, seq){
  if(demandPicker.aiBusy) return;
  if(!caseFormWritable() || !caseFormReqId){ toast("你对该项目没有写权限，无法新建需求", "warn"); return; }
  var title = String(($("cTitle") || {}).value || "").trim();
  if(!title){ toast("先填写用例标题，再让 AI 起草需求", "warn"); return; }
  var off = caseDemandAiOff();
  if(off){ toast(off, "warn"); return; }
  var reqId = caseFormReqId;
  var stepsText = caseStepsBrief(collectSteps());
  var testData = String(($("cTestData") || {}).value || "").trim();
  if(testData) stepsText = (("测试数据：" + testData + "\n").slice(0, 1000) + stepsText).slice(0, 4000);
  demandPicker.aiBusy = true;
  demandPicker.aiError = "";
  renderDemandPicker();
  API.post("/api/ai/drafts/demand-from-case", {
    projectId: reqId,
    title: title,
    precondition: String(($("cPrecondition") || {}).value || "").trim().slice(0, 2000),
    steps: stepsText,
    hint: (demandPicker.query || "").slice(0, 500)
  }).then(function(res){
    demandPicker.aiBusy = false;
    if(seq !== demandPicker.seq || demandPicker.el !== el || !UI.popOpen(el)) return;
    if(!res || !res.title){
      demandPicker.aiError = "AI 没有起草出可用的需求内容，请稍后重试";
      renderDemandPicker();
      return;
    }
    UI.closeAllPops();
    openCaseAiDemandForm(reqId, res, title, function(id, meta){
      linkAiDemandToCaseForm(reqId, id, (meta && meta.title) || res.title || title, res.categoryId || "");
    });
  }, function(ex){
    demandPicker.aiBusy = false;
    if(seq !== demandPicker.seq || demandPicker.el !== el || !UI.popOpen(el)) return;
    demandPicker.aiError = (ex && ex.message) || "AI 起草失败，请稍后重试";
    renderDemandPicker();
  });
}
function renderDemandPicker(){
  var el = demandPicker.el;
  if(!el) return;
  var box = el.querySelector("[data-demand-results]");
  var count = el.querySelector("[data-demand-count]");
  var selectedId = $("cDemand").value || "";
  var pickable = demandPickableList(selectedId);
  if(demandPicker.error){
    box.innerHTML = '<div class="search-picker-error">' + esc(demandPicker.error) +
      '<br><button class="btn sm" type="button" data-demand-retry>重新加载</button></div>';
    if(count) count.textContent = "加载失败";
    return;
  }
  if(demandPicker.loading && !demandPicker.list.length){
    box.innerHTML = UI.skeletonRows(4);
    if(count) count.textContent = "搜索中";
    return;
  }
  if(count){
    count.textContent = demandPicker.loading
      ? "搜索中…"
      : (pickable.length < demandPicker.list.length
        ? "可关联 " + pickable.length + " 条"
        : (demandPicker.total > demandPicker.list.length
          ? "共 " + demandPicker.total + " 条 · 前 " + demandPicker.list.length + " 条"
          : demandPicker.list.length + " 条"));
  }
  var html = '<button type="button" class="search-picker-clear' + (selectedId ? "" : " selected") + '"'
    + ' data-demand-clear aria-pressed="' + (selectedId ? "false" : "true") + '">'
    + icon("close", 13) + '<span>不关联需求</span></button>';
  if(!pickable.length){
    var canAi = caseFormWritable() && !!caseFormReqId;
    html += '<div class="search-picker-empty">'
      + (demandPicker.list.length ? "匹配到的需求都已完成，已完成需求不再接收新用例。"
        : (demandPicker.query ? "没有找到匹配的需求，换个关键词试试。" : "本项目需求池暂无需求。"))
      + '<div class="sp-empty-acts">'
      + (demandPicker.query ? '<button class="btn sm" type="button" data-demand-reset>清除搜索</button>' : '')
      + (canAi ? caseDemandAiBtnHTML(demandPicker.aiBusy) : '')
      + '</div>'
      + (canAi ? caseDemandAiErrHTML(demandPicker.aiError) : '')
      + '</div>';
    box.innerHTML = html;
    if(canAi) decorateCaseDemandAi(box.querySelector("[data-demand-ai]"));
    return;
  }
  pickable.forEach(function(d){
    var selected = d.id === selectedId;
    var meta = demandMetaText(d);
    html += '<button type="button" class="search-picker-option' + (selected ? " selected" : "") + '"'
      + ' data-demand-id="' + esc(d.id) + '" aria-pressed="' + (selected ? "true" : "false") + '">'
      + '<span class="search-picker-option-main">'
      + '<span class="search-picker-option-title">' + esc(d.title || "未命名需求") + '</span>'
      + (meta ? '<span class="search-picker-option-meta">' + esc(meta) + '</span>' : "")
      + '</span>' + (selected ? icon("check", 15) : "") + '</button>';
  });
  box.innerHTML = html;
}
function loadDemandFirstPage(el, seq){
  demandPicker.loading = true;
  demandPicker.error = null;
  renderDemandPicker();
  loadDemandOptions(caseFormReqId).then(function(list){
    if(seq !== demandPicker.seq) return;
    demandPicker.loading = false;
    if(list === null){
      demandPicker.error = "需求加载失败，请重试";
      demandPicker.list = [];
      demandPicker.total = 0;
    }else{
      resetDemandFirstPage();
    }
    renderDemandPicker();
  });
}
function searchDemands(el, seq, q){
  var reqSeq = ++demandPicker.reqSeq;
  demandPicker.loading = true;
  demandPicker.error = null;
  renderDemandPicker();
  API.get("/api/demands/page", {
    reqId: caseFormReqId, q: q, offset: 0, limit: DEMAND_SEARCH_PAGE_SIZE, sort: "created"
  }).then(function(page){
    if(seq !== demandPicker.seq || reqSeq !== demandPicker.reqSeq) return;
    demandPicker.loading = false;
    demandPicker.list = page.items || [];
    demandPicker.total = page.total || 0;
    renderDemandPicker();
  }).catch(function(ex){
    if(seq !== demandPicker.seq || reqSeq !== demandPicker.reqSeq) return;
    demandPicker.loading = false;
    demandPicker.list = [];
    demandPicker.total = 0;
    demandPicker.error = (ex && ex.message) || "需求搜索失败，请重试";
    renderDemandPicker();
  });
}
function chooseDemand(id){
  var picked = id ? demandPicker.list.filter(function(d){ return d.id === id; })[0] : null;
  if(id && !picked) return;
  var changed = ($("cDemand").value || "") !== (id || "");
  setDemandValue(id || "", picked ? picked.title : "", picked ? demandStatusLabel(picked.status) : "");
  UI.closeAllPops();
  var anchor = $("cDemandPicker");
  if(anchor) anchor.focus({ preventScroll:true });
  if(changed){
    applyDemandModule(picked);
    syncCaseTasksForDemand();
  }
}

/* ---------- 目录继承：需求上的分类作为用例目录的默认值 ---------- */
var caseModuleInherited = ""; /* 需求带出的目录；空表示这条需求没有指定分类 */

function setModuleValue(id){
  var sel = $("cModule");
  if(!sel || !id) return false;
  for(var i = 0; i < sel.options.length; i++){
    if(sel.options[i].value === id){ sel.value = id; return true; }
  }
  return false;
}
function applyDemandModule(demand){
  var catId = demand && demand.categoryId ? demand.categoryId : "";
  caseModuleInherited = catId;
  if(catId){
    caseFormModulePrev = catId;
    if(setModuleValue(catId)){
      renderModuleTag();
      return;
    }
    loadFormModules(caseFormReqId, catId).then(renderModuleTag);
    return;
  }
  renderModuleTag();
}
function renderModuleTag(){
  var tag = $("cModuleTag"), inherit = $("cModuleInherit"), sel = $("cModule");
  if(!tag || !sel) return;
  var v = sel.value || "";
  if(v === "__new") v = "";
  if(!v){
    tag.hidden = true;
  }else{
    tag.hidden = false;
    if(caseModuleInherited && v === caseModuleInherited){
      tag.textContent = "继承自需求";
      tag.className = "cf-tag ok";
    }else if(caseModuleInherited){
      tag.textContent = "已手动指定";
      tag.className = "cf-tag";
    }else{
      tag.textContent = "已指定";
      tag.className = "cf-tag";
    }
  }
  if(inherit) inherit.hidden = !(caseModuleInherited && v && v !== caseModuleInherited);
  syncModulePath();
}
/* 分类是项目内的目录：把「项目 › 目录 › 子目录」摊开，避免同名节点看不出归属 */
function syncModulePath(){
  var el = $("cModulePath");
  if(!el) return;
  var sel = $("cModule");
  var id = sel && sel.value !== "__new" ? sel.value : "";
  var nodes = caseFormModules.length ? caseFormModules : caseModuleNodes;
  var path = id ? modulePathOf(id, nodes) : "";
  if(!path){ el.hidden = true; el.innerHTML = ""; return; }
  var full = [reqNameOf(caseFormReqId), path.replace(/ \/ /g, " › ")].filter(Boolean).join(" › ");
  el.innerHTML = "位置：<b>" + esc(full) + "</b>";
  el.hidden = false;
}

/* ---------- 验证工作项：先选主需求，再选该需求下的工作项 ---------- */
function resetCaseTaskState(){
  caseTaskSel = {};
  caseTaskOptions = [];
  caseTaskLoading = false;
  caseTaskError = null;
  caseTaskQuery = "";
  caseTaskSeq++;
  var input = $("cTaskSearch");
  if(input) input.value = "";
}

function syncCaseTasksForDemand(){
  resetCaseTaskState();
  var demandId = $("cDemand").value || "";
  if(!demandId){ renderCaseTaskPicker(); return; }
  loadCaseTaskOptions();
}

function loadCaseTaskOptions(){
  var demandId = $("cDemand").value || "";
  if(!demandId){ renderCaseTaskPicker(); return; }
  var seq = ++caseTaskSeq;
  caseTaskLoading = true;
  caseTaskError = null;
  renderCaseTaskPicker();
  API.getAllPages("/api/test-cases/task-options", { reqId: caseFormReqId, demandId: demandId }).then(function(rows){
    if(seq !== caseTaskSeq) return;
    caseTaskLoading = false;
    caseTaskOptions = rows || [];
    /* 已选项如果不在候选里（历史悬空关联），保留标题但不再显示勾选；保存时按当前选择重算 */
    renderCaseTaskPicker();
  }).catch(function(ex){
    if(seq !== caseTaskSeq) return;
    caseTaskLoading = false;
    caseTaskError = (ex && ex.message) || "工作项加载失败";
    renderCaseTaskPicker();
  });
}

function renderCaseTaskPicker(){
  var box = $("cTaskBox"), list = $("cTaskList"), empty = $("cTaskEmpty");
  var tools = $("cTaskTools"), count = $("cTaskCount");
  if(!box || !list || !empty) return;
  var demandId = $("cDemand").value || "";
  var selected = Object.keys(caseTaskSel);
  var ro = !caseFormWritable();
  var search = $("cTaskSearch");
  if(search) search.disabled = ro;
  if(tools) tools.hidden = !demandId;
  if(count){
    count.textContent = caseTaskLoading ? "加载中…"
      : (caseTaskOptions.length
        ? "已选 " + selected.length + " / " + caseTaskOptions.length
        : (caseTaskError ? "加载失败" : "暂无工作项"));
  }
  if(!demandId){
    list.hidden = true;
    list.innerHTML = "";
    empty.hidden = false;
    empty.textContent = "关联主需求后，可选择该需求下的工作项。";
    return;
  }
  if(caseTaskLoading && !caseTaskOptions.length){
    list.hidden = false;
    empty.hidden = true;
    list.innerHTML = UI.skeletonRows(3);
    return;
  }
  if(caseTaskError){
    list.hidden = false;
    empty.hidden = true;
    list.innerHTML = '<div class="case-task-empty">' + esc(caseTaskError)
      + ' <button class="btn sm ghost" type="button" data-task-retry>重试</button></div>';
    return;
  }
  if(!caseTaskOptions.length){
    list.hidden = true;
    list.innerHTML = "";
    empty.hidden = false;
    empty.textContent = "该需求下还没有工作项；先在需求详情「拆分为工作项」。";
    return;
  }
  var q = caseTaskQuery.toLowerCase();
  var rows = caseTaskOptions.filter(function(t){
    if(!q) return true;
    return ((t.taskTitle || "") + " " + (itemNoText(t.itemNo) || "")).toLowerCase().indexOf(q) >= 0;
  });
  if(!rows.length){
    list.hidden = false;
    empty.hidden = true;
    list.innerHTML = '<div class="case-task-empty">没有匹配的工作项，换个关键词试试。</div>';
    return;
  }
  empty.hidden = true;
  list.hidden = false;
  list.innerHTML = rows.map(function(t){
    var no = itemNoText(t.itemNo);
    var meta = [typeName(t.itemType), colName(t.boardColumn)];
    if(no) meta.unshift(no);
    return '<label class="case-task-option">'
      + '<input type="checkbox" data-case-task="' + esc(t.taskId) + '"'
      + (caseTaskSel[t.taskId] ? " checked" : "") + (ro ? " disabled" : "") + ' />'
      + '<span class="case-task-option-main">'
      +   '<span class="case-task-option-title">' + esc(t.taskTitle || t.taskId) + taskPublicationHTML(t) + '</span>'
      +   '<span class="case-task-option-meta">' + esc(meta.filter(Boolean).join(" · ")) + '</span>'
      + '</span></label>';
  }).join("");
}

function toggleCaseTask(taskId, on){
  if(on){
    var found = caseTaskOptions.filter(function(t){ return t.taskId === taskId; })[0];
    if(found) caseTaskSel[taskId] = found;
  }else{
    delete caseTaskSel[taskId];
  }
  renderCaseTaskPicker();
}

function openDemandPicker(){
  if(!caseFormWritable()) return;
  if(demandPicker.el && UI.popOpen(demandPicker.el)){ UI.closeAllPops(); return; }
  var anchor = $("cDemandPicker");
  if(!anchor || !caseFormReqId) return;
  clearTimeout(demandPicker.timer);
  var seq = ++demandPicker.seq;
  var el = document.createElement("div");
  el.className = "menu search-picker";
  el.id = "cDemandPickerPop";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "选择关联需求");
  el.innerHTML = '<div class="search-picker-head">'
    + '<div class="search-picker-search">' + icon("search", 15)
    + '<input type="search" data-demand-search placeholder="搜索需求标题、描述或来源" aria-label="搜索需求" autocomplete="off" /></div>'
    + '<div class="search-picker-tools"><span class="search-picker-count" data-demand-count role="status"></span></div>'
    + '</div>'
    + '<div class="search-picker-results" data-demand-results></div>'
    + '<div class="search-picker-foot">仅本项目需求池；输入关键词可搜索全部条目</div>';
  demandPicker.el = el;
  demandPicker.query = "";
  demandPicker.error = null;
  demandPicker.list = [];
  demandPicker.total = 0;
  demandPicker.reqSeq++;
  demandPicker.aiBusy = false;
  demandPicker.aiError = "";
  anchor.setAttribute("aria-controls", el.id);
  var fieldWidth = anchor.getBoundingClientRect().width;
  UI.openPop(el, anchor, {
    align:"left",
    width:Math.max(280, Math.min(fieldWidth || 460, window.innerWidth - 24)),
    onClose:function(){
      if(demandPicker.el === el){
        demandPicker.el = null;
        demandPicker.aiBusy = false;
      }
      demandPicker.seq++;
      clearTimeout(demandPicker.timer);
      el.remove();
    }
  });
  el.addEventListener("input", function(e){
    if(!e.target.closest("[data-demand-search]")) return;
    demandPicker.query = e.target.value.trim();
    clearTimeout(demandPicker.timer);
    if(!demandPicker.query){
      demandPicker.reqSeq++;
      demandPicker.loading = false;
      demandPicker.error = null;
      resetDemandFirstPage();
      renderDemandPicker();
      return;
    }
    demandPicker.timer = setTimeout(function(){
      if(seq !== demandPicker.seq) return;
      searchDemands(el, seq, demandPicker.query);
    }, DEMAND_SEARCH_DEBOUNCE);
  });
  el.addEventListener("click", function(e){
    if(e.target.closest("[data-demand-ai]")){ e.preventDefault(); startAiCaseDemandForm(el, seq); return; }
    var option = e.target.closest("[data-demand-id]");
    if(option){ chooseDemand(option.getAttribute("data-demand-id")); return; }
    if(e.target.closest("[data-demand-clear]")){ chooseDemand(""); return; }
    if(e.target.closest("[data-demand-reset]")){
      var input = el.querySelector("[data-demand-search]");
      input.value = "";
      demandPicker.query = "";
      demandPicker.reqSeq++;
      demandPicker.loading = false;
      demandPicker.error = null;
      resetDemandFirstPage();
      renderDemandPicker();
      input.focus();
      return;
    }
    if(e.target.closest("[data-demand-retry]")){
      if(demandPicker.query) searchDemands(el, seq, demandPicker.query);
      else loadDemandFirstPage(el, seq);
    }
  });
  el.addEventListener("keydown", function(e){
    if(e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    var buttons = Array.prototype.slice.call(el.querySelectorAll(".search-picker-clear,.search-picker-option"));
    if(!buttons.length) return;
    e.preventDefault();
    var index = buttons.indexOf(document.activeElement);
    var next = e.key === "ArrowDown" ? (index + 1) % buttons.length : (index <= 0 ? buttons.length - 1 : index - 1);
    buttons[next].focus();
  });
  if(demandOptions.reqId === caseFormReqId && demandOptions.list.length && !demandOptions.error){
    resetDemandFirstPage();
    renderDemandPicker();
  }else{
    loadDemandFirstPage(el, seq);
  }
  setTimeout(function(){
    var input = el.querySelector("[data-demand-search]");
    if(input) input.focus();
  }, 40);
}
function syncPriOptions(){
  $("cPri").innerHTML = '<option value="">不设置</option>'
    + PRIORITIES.map(function(p){
      return '<option value="' + p + '">' + p + ' · ' + esc(priName(p)) + '</option>';
    }).join("");
  renderPriSeg();
}
/* 优先级分段：原生 select 只承载取值，按钮负责展示与点击 */
function renderPriSeg(){
  var seg = $("cPriSeg"), sel = $("cPri");
  if(!seg || !sel) return;
  var cur = sel.value || "";
  var html = '<button type="button" data-pri="" class="' + (cur ? "" : "on") + '" aria-pressed="' + (cur ? "false" : "true") + '">不设置</button>';
  PRIORITIES.forEach(function(p){
    var on = cur === p;
    html += '<button type="button" data-pri="' + p + '" class="' + (on ? "on" : "") + '" aria-pressed="' + on + '" title="' + esc(priName(p)) + '">' + p + '</button>';
  });
  seg.innerHTML = html;
  seg.querySelectorAll("button").forEach(function(b){ b.disabled = !caseFormWritable(); });
}

/* 用例类型 / 适用阶段：内置预设 + 空间自定义；标签：按业务主题自由填写（逗号/空格分隔） */
var CASE_TYPE_LABEL = {};
var CASE_STAGE_LABEL = {};
function caseTypeOptions(){ return dictPairs("case_type"); }
function caseStageOptions(){ return dictPairs("case_stage").concat([["", "不限定"]]); }
function rebuildCaseAttrLabels(){
  CASE_TYPE_LABEL = {};
  dictOptions("case_type").forEach(function(o){ CASE_TYPE_LABEL[o.value] = o.label; });
  CASE_STAGE_LABEL = {};
  dictOptions("case_stage").forEach(function(o){ CASE_STAGE_LABEL[o.value] = o.label; });
}
rebuildCaseAttrLabels();
function syncCaseAttrOptions(){
  rebuildCaseAttrLabels();
  var t = $("cCaseType"), s = $("cStage");
  if(t) decorateOptionSelect(t, "case_type");
  if(s) decorateOptionSelect(s, "case_stage", { emptyLabel:"不限定" });
}
function renderCaseAttrSeg(segId, selId, opts, attr, kind){
  var seg = $(segId), sel = $(selId);
  if(!seg || !sel) return;
  var cur = sel.value || "";
  seg.innerHTML = opts.map(function(o){
    var on = cur === o[0];
    return '<button type="button" ' + attr + '="' + esc(o[0]) + '" class="' + (on ? "on" : "") + '" aria-pressed="' + on + '" title="' + esc(o[1]) + '">' + esc(o[1]) + '</button>';
  }).join("")
    + '<button type="button" class="case-seg-add" data-case-attr-add="' + kind
    + '" title="新增' + (kind === "case_type" ? "用例类型" : "适用阶段") + '">＋</button>';
  seg.querySelectorAll("button").forEach(function(b){ b.disabled = !caseFormWritable(); });
}
function renderCaseTypeSeg(){ renderCaseAttrSeg("cCaseTypeSeg", "cCaseType", caseTypeOptions(), "data-case-type", "case_type"); }
function renderStageSeg(){ renderCaseAttrSeg("cStageSeg", "cStage", caseStageOptions(), "data-stage", "case_stage"); }
/* 标签输入：逗号/顿号/分号/空白分隔，去空去重、单个 ≤16 字、最多 8 个 */
function parseTagsInput(raw){
  var seen = {}, out = [];
  String(raw || "").split(/[\s,，、;；]+/).forEach(function(t){
    t = t.trim();
    if(!t) return;
    t = t.slice(0, 16);
    if(seen[t]) return;
    seen[t] = 1; out.push(t);
  });
  return out.slice(0, 8);
}
function tagsToInput(tags){
  return (tags || []).join(" ");
}
function caseAttrText(c){
  var parts = [];
  parts.push(c.caseType ? (CASE_TYPE_LABEL[c.caseType] || c.caseType) : "未设类型");
  parts.push(c.stage ? (CASE_STAGE_LABEL[c.stage] || c.stage) : "不限定阶段");
  return parts.join(" · ");
}
/* 详情内编辑用的分段控件（type/stage）：按钮带 data-case-<kind>，容器带 data-case-<kind>-seg */
function caseDraftSegHTML(kind, cur, opts, label, dictKind){
  cur = cur || "";
  return '<div class="case-seg" data-case-' + kind + '-seg role="group" aria-label="' + esc(label) + '">'
    + opts.map(function(o){
        return '<button type="button" data-case-' + kind + '="' + esc(o[0]) + '" aria-pressed="' + (cur === o[0]) + '">' + esc(o[1]) + '</button>';
      }).join("")
    + '<button type="button" class="case-seg-add" data-case-dict-add="' + dictKind + '" title="新增' + esc(label) + '">＋</button>'
    + '</div>';
}

/* ---------- 头部上下文 / 字数 / 错误汇总 ---------- */
function syncCaseFormCtx(c){
  var el = $("caseFormCtx");
  if(!el) return;
  /* 供相似用例提示读取所属项目（similar-hints.js 无法访问模块内的 caseFormReqId） */
  el.dataset.req = caseFormReqId || "";
  var parts = [];
  if(!caseFormWritable()) parts.push('<span class="cf-ro">' + icon("lock", 11) + '只读</span>');
  var req = reqNameOf(caseFormReqId);
  if(req) parts.push(esc(req));
  var no = c && caseNoText(c);
  if(no) parts.push("编号 <b>" + esc(no) + "</b>");
  else if(caseFormWritable()) parts.push("保存后自动编号");
  el.innerHTML = parts.join('<span class="cf-sep" aria-hidden="true">·</span>');
  el.hidden = !parts.length;
}
function syncCaseTitleMeta(){
  var input = $("cTitle"), count = $("cTitleCount");
  if(!input || !count) return;
  count.textContent = input.value.length + " / " + (input.maxLength > 0 ? input.maxLength : 100);
}
function showCaseErrors(list){
  var box = $("caseErrSum"), title = $("caseErrTitle"), links = $("caseErrLinks");
  if(!box) return;
  list = list || [];
  box.hidden = !list.length;
  if(!list.length){
    if(links) links.innerHTML = "";
    return;
  }
  if(title) title.textContent = "还有 " + list.length + " 处需要处理";
  if(links){
    links.innerHTML = list.map(function(it){
      return '<button type="button" data-case-err="' + esc(it.id) + '">' + esc(it.label) + '</button>';
    }).join("");
  }
}
function syncCaseMore(){
  var more = $("caseMore");
  if(!more) return;
  more.open = !!($("cPrecondition").value.trim() || $("cTestData").value.trim());
  syncCaseMoreMeta();
}
/* 收起时也能看出填了几项，不用展开确认 */
function syncCaseMoreMeta(){
  var meta = $("caseMoreMeta");
  if(!meta) return;
  var n = ($("cPrecondition").value.trim() ? 1 : 0) + ($("cTestData").value.trim() ? 1 : 0);
  meta.textContent = (n ? "已填 " + n + " 项" : "未填") + " · 选填";
}

/* 弹窗所属项目的目录树：全部项目下新建到别的项目时，不能拿浏览项目的节点当候选 */
function loadFormModules(reqId, selected){
  caseFormModuleReq = reqId;
  if(reqId === caseReqId && !caseScopeAll && caseModuleNodes.length){
    caseFormModules = caseModuleNodes;
    fillModuleSelect($("cModule"), caseFormModules, selected, false);
    appendNewModuleOption();
    renderModuleTag();
    return Promise.resolve(caseFormModules);
  }
  fillModuleSelect($("cModule"), [], selected, false);
  appendNewModuleOption();
  renderModuleTag();
  return API.getAllPages("/api/test-modules", { reqId: reqId }, { parallel: true }).then(function(nodes){
    if(caseFormModuleReq !== reqId) return caseFormModules;
    caseFormModules = nodes || [];
    fillModuleSelect($("cModule"), caseFormModules, selected, false);
    appendNewModuleOption();
    renderModuleTag();
    return caseFormModules;
  }).catch(function(){
    if(caseFormModuleReq === reqId) caseFormModules = [];
    renderModuleTag();
    return caseFormModules;
  });
}
function moduleNameById(nodes, id){
  if(!id) return "";
  var hit = (nodes || []).filter(function(n){ return n.id === id; })[0];
  return hit ? hit.name || "" : "";
}
function appendNewModuleOption(){
  var sel = $("cModule");
  if(!sel || !caseFormWritable()) return;
  var o = document.createElement("option");
  o.value = "__new";
  o.textContent = "＋ 新建目录…";
  sel.appendChild(o);
}
function openNewDialog(targetReqId){
  caseFormReqId = targetReqId || caseReqId || null;
  if(!caseFormReqId){ toast("先选择项目，再新建用例", "warn"); return; }
  editingCase = { id: null, steps: [{ action: "", expected: "" }] };
  $("caseFormTitle").textContent = "新建用例";
  resetCaseTimeline();
  $("cTitle").value = "";
  /* 从目录节点筛选进来时，新用例默认落在该节点，省一次归类 */
  var preset = !caseScopeAll && moduleFilter !== "all" && moduleFilter !== "__none" ? moduleFilter : "";
  caseFormModulePrev = preset;
  caseModuleInherited = "";
  loadFormModules(caseFormReqId, preset);
  syncPriOptions();
  $("cPri").value = "P2";
  renderPriSeg();
  syncCaseAttrOptions();
  $("cCaseType").value = "functional";
  $("cStage").value = "regress";
  renderCaseTypeSeg();
  renderStageSeg();
  $("cTags").value = "";
  $("cPrecondition").value = "";
  $("cTestData").value = "";
  setDemandValue("", "");
  resetCaseTaskState();
  renderCaseTaskPicker();
  loadDemandOptions(caseFormReqId);
  renderStepRows();
  applyReadOnly(!caseFormWritable());
  syncCaseFormCtx(null);
  syncCaseTitleMeta();
  syncCaseMore();
  showCaseErrors([]);
  caseFormBaseline = caseFormSnapshot();
  caseDetailId = null;
  caseDetailRuns = null;
  caseDetailComments = null;
  caseDetailCommentsTotal = 0;
  caseDetailCommentsForbidden = false;
  caseCommentMention = null;
  caseDetailSeq++;
  $("caseDetailView").hidden = true;
  $("caseEditBody").hidden = false;
  $("caseEditBack").hidden = false;
  UI.openModal($("dlgCase"), "#cTitle");
}
/* 全部项目下新建用例必须先落到一个可写项目：只有一个目标就直接开，多个目标用菜单选 */
function openCaseCreate(anchor){
  var targets = caseCreateTargets();
  if(!targets.length){
    toast(caseScopeAll ? "全部项目里没有可写项目，无法新建用例" : "当前项目只读，无法新建用例", "warn");
    return;
  }
  if(targets.length === 1){ openNewDialog(targets[0]); return; }
  /* 工具栏「新建用例」按原型让位给页头「新建」而隐藏；跨视图创建（?new=1）进来时没有
     点击锚点，不能再拿隐藏按钮定位（getBoundingClientRect 全零会掉到左上角）。
     依次找真的渲染出来的锚点，最后才退回隐藏按钮保证浮层仍能打开 */
  var btn = visibleAnchorEl(anchor, ["#pageActions [data-tc-head='case-new']", "#pageActions", "#tcReq", "#btnCaseNew"]);
  openTestOwnerScope(btn, targets, "新建用例到", function(id){ openNewDialog(id); });
}
/* 需求详情「写用例」入口：以该需求为上下文打开新建用例抽屉（叠在详情之上） */
function openCaseCreateForDemand(reqId, demand){
  if(!reqId){ toast("需求未归属项目，无法写用例", "warn"); return; }
  if(!canManageCase(reqId)){ toast("当前项目只读，无法写用例", "warn"); return; }
  openNewDialog(reqId);
  if(demand && demand.id){
    setDemandValue(demand.id, demand.title || "本需求", demandStatusLabel(demand.status));
    applyDemandModule(demand);
    syncCaseTasksForDemand();
    syncCaseFormCtx(null);
    /* 预填后重取基线，避免关闭时误报「有未保存变更」 */
    caseFormBaseline = caseFormSnapshot();
  }
}
/* 改成右侧抽屉后，列表点行先看，再看细节；编辑是抽屉内的显式动作 */
function openCaseDetail(id){
  var c = caseById(id);
  if(!c) return;
  caseDetailId = id;
  caseDetailTab = "overview";
  caseDetailRuns = null;
  caseDetailVersions = null;
  caseDetailComments = null;
  caseDetailCommentsTotal = 0;
  caseDetailCommentsForbidden = false;
  caseCommentMention = null;
  caseDetailEditing = false;
  caseDetailDraft = null;
  caseInlineEdit = null;
  caseInlineNewStep = null;
  caseDetailFocusTitle = false;
  caseDraftFocusStep = null;
  caseFormReqId = c.reqId || caseReqId;
  $("caseEditBody").hidden = true;
  $("caseDetailView").hidden = false;
  $("caseEditBack").hidden = true;
  renderCaseDetail();
  UI.openModal($("dlgCase"));
  loadCaseDetailRuns(id);
  loadCaseDetailComments(id);
  loadCaseVersions(id);
  loadCaseDetailModules(c.reqId);
  loadCaseReviewState(c.reqId);
  /* 每次打开都取最新归属：分组可能在左侧面板或其他会话里改过 */
  loadCaseDetailSets(c, true);
}
/* 覆盖版本由「用例 → 工作项 → 版本任务」派生，接口只读；加载后只刷新槽位，避免整块重绘丢滚动 */
var CASE_VERSION_STATUS = { planned: "计划中", active: "进行中", released: "已发布" };
function loadCaseVersions(id){
  caseDetailVersions = { id: id, loading: true, list: null, error: "" };
  API.getAllPages("/api/test-cases/" + encodeURIComponent(id) + "/versions").then(function(rows){
    if(!caseDetailVersions || caseDetailVersions.id !== id) return;
    caseDetailVersions.loading = false;
    caseDetailVersions.list = rows || [];
    syncCaseVersionsSlot(id);
  }).catch(function(ex){
    if(!caseDetailVersions || caseDetailVersions.id !== id) return;
    caseDetailVersions.loading = false;
    caseDetailVersions.error = ex.message || "读取失败";
    syncCaseVersionsSlot(id);
  });
}
function syncCaseVersionsSlot(id){
  if(caseDetailId !== id) return;
  var slot = document.getElementById("caseVersionChips");
  if(slot) slot.innerHTML = caseVersionsValueHTML();
}
function caseVersionsValueHTML(){
  var d = caseDetailVersions;
  if(!d || d.id !== caseDetailId || d.loading) return '<span class="muted">读取中…</span>';
  if(d.error) return '<span class="muted" title="' + esc(d.error) + '">版本信息读取失败</span>';
  var list = d.list || [];
  if(!list.length) return '<span class="case-empty-v">尚未随工作项进入任何版本</span>';
  return '<span class="case-version-chips">' + list.map(function(v){
    var status = CASE_VERSION_STATUS[v.versionStatus] || v.versionStatus || "";
    var title = [v.projectName, status].filter(Boolean).join(" · ");
    return '<span class="mini-tag"' + (title ? ' title="' + esc(title) + '"' : "") + '>'
      + esc(v.versionName || v.versionId) + '</span>';
  }).join("") + '</span>';
}
function openEditDialog(id){
  var c = caseById(id);
  if(!c) return;
  if(caseDetailId !== id){
    openCaseDetail(id);
  }else if(!caseDetailEditing){
    renderCaseDetail();
  }
  startCaseDetailEdit();
}

/* 助手页能力桥：打开用例并进入编辑态，再交给抽屉里的步骤草稿（生成与采纳仍由用户确认） */
function aiStartCaseSteps(id){
  if(!id) return;
  openEditDialog(id);
  setTimeout(function(){ runPageCapability("case.steps"); }, 220);
}

/* ---------- AI 用例完整性检查：范围 = 当前筛选，只读 ---------- */
var caseAuditBound = false;
function ensureCaseAuditDialog(){
  var dlg = $("dlgAiCaseAudit");
  if(!dlg || caseAuditBound) return dlg;
  caseAuditBound = true;
  var close = function(){ UI.closeModal(dlg); };
  $("dlgAiCaseAuditX").addEventListener("click", close);
  $("dlgAiCaseAuditClose").addEventListener("click", close);
  return dlg;
}
function aiStartCaseAudit(){
  var reqId = caseAllEffectiveReq();
  if(!reqId){ toast("先选择项目，再检查用例完整性", "warn"); return; }
  if(!ensureCaseAuditDialog()) return;
  var scope = reqNameOf(reqId);
  var q = caseFilterQuery(reqId);
  q.offset = 0;
  q.limit = 100;
  AIProgress.run({
    title: "AI 检查用例完整性",
    desc: "正在对照「" + scope + "」的需求与工作项，检查当前筛选的 "
      + (caseTotal || "") + " 条用例还缺哪些验证点…",
    hint: "最多分析 100 条用例；范围过大时先收窄筛选",
    errorText: aiErrorText,
    request: function(signal){
      return API.postWithSignal("/api/ai/test-cases/audit", q, signal);
    },
    onSuccess: function(d){
      renderAiCaseAudit(d, scope);
      UI.openModal($("dlgAiCaseAudit"));
    }
  });
}
function renderAiCaseAudit(d, scope){
  var V = { complete: "覆盖完整", gaps: "有覆盖缺口", thin: "覆盖较薄" };
  var cls = d.verdict === "complete" ? "good" : (d.verdict === "thin" ? "bad" : "warn");
  var color = cls === "good" ? "var(--success)" : (cls === "warn" ? "var(--warning)" : "var(--danger)");
  $("dlgAiCaseAuditTitle").textContent = "用例完整性 · " + (scope || "");
  $("dlgAiCaseAuditSummary").textContent = d.summary || "—";
  $("aiCaseAuditScore").className = "ai-score " + cls;
  $("aiCaseAuditScore").innerHTML =
    '<div class="big">' + (d.coverage || 0) + '<small>%</small></div>' +
    '<div class="sc-main">' +
      '<div class="bar"><i style="width:' + Math.max(2, d.coverage || 0) + '%;--c:' + color + '"></i></div>' +
      '<div class="sc-lbl">' + esc(V[d.verdict] || d.verdict || "") + ' · 共拆出 '
        + (d.totalPoints || 0) + ' 个验证点，按覆盖状态加权计算</div>' +
      '<div class="sc-cnt">已覆盖 ' + (d.coveredPoints || 0) + ' · 部分覆盖 ' + (d.partialPoints || 0)
        + ' · <b>未覆盖 ' + (d.missingPoints || 0) + '</b>　·　分析用例 '
        + (d.analyzedCases || 0) + ' / ' + (d.totalCases || 0) + (d.truncated ? "（已截断）" : "") + '</div>' +
    '</div>';

  var S = { covered: "done", partial: "doing", missing: "missing" };
  var L = { covered: "已覆盖", partial: "部分覆盖", missing: "未覆盖" };
  /* 未覆盖的排最前面：那里才是用户要补用例的地方 */
  var order = { missing: 0, partial: 1, covered: 2 };
  var pts = (d.points || []).slice().sort(function(a, b){
    return (order[a.status] == null ? 9 : order[a.status]) - (order[b.status] == null ? 9 : order[b.status]);
  });
  var html = pts.map(function(p){
    var st = S[p.status] ? p.status : "missing";
    var titles = (p.caseTitles || []).filter(Boolean);
    return '<div class="ai-item' + (st === "missing" ? " miss" : "") + '">' +
      '<div class="ai-main">' +
        '<div class="ai-meta">' +
          '<span class="ai-tag ' + S[st] + '">' + (L[st] || st) + '</span>' +
          (titles.length ? '<span>覆盖用例：' + esc(titles.join("、")) + '</span>' : '') +
        '</div>' +
        '<div style="font-size:13px;font-weight:600;color:var(--text);line-height:19px">' + esc(p.point || "") + '</div>' +
        (p.note ? '<div class="ai-reason">' + esc(p.note) + '</div>' : '') +
      '</div>' +
    '</div>';
  }).join("");
  (d.suggestions || []).forEach(function(s){
    var pri = String(s.priority || "").toLowerCase();
    var tagCls = /^p[0-3]$/.test(pri) ? pri : "p2";
    html += '<div class="ai-item">' +
      '<div class="ai-main">' +
        '<div class="ai-meta"><span class="ai-tag ' + tagCls + '">建议补充 · ' + esc(s.priority || "P2") + '</span></div>' +
        '<div style="font-size:13px;font-weight:600;color:var(--text);line-height:19px">' + esc(s.title || "") + '</div>' +
        (s.reason ? '<div class="ai-reason">' + esc(s.reason) + '</div>' : '') +
      '</div>' +
    '</div>';
  });
  $("aiCaseAuditList").innerHTML = html || '<div class="muted" style="padding:8px 0">这次没有拆出可判断的验证点。</div>';
  var extra = d.nextStep ? "建议下一步：" + d.nextStep + "　·　" : "";
  $("aiCaseAuditUsage").textContent = extra + aiUsageText(d.usage);
}
/* ---------- AI 测试计划检查：按计划全量统计硬门槛，只读 ---------- */
var planAuditBound = false;
function ensurePlanAuditDialog(){
  var dlg = $("dlgAiPlanAudit");
  if(!dlg || planAuditBound) return dlg;
  planAuditBound = true;
  var close = function(){ UI.closeModal(dlg); };
  $("dlgAiPlanAuditX").addEventListener("click", close);
  $("dlgAiPlanAuditClose").addEventListener("click", close);
  return dlg;
}
function aiStartPlanAudit(planId){
  var id = planId || (planDetail && planDetail.plan ? planDetail.plan.id : "");
  if(!id){ toast("先打开一个测试计划，再检查发布条件", "warn"); return; }
  if(!ensurePlanAuditDialog()) return;
  var name = planDetail && planDetail.plan && planDetail.plan.id === id ? planDetail.plan.name : "";
  AIProgress.run({
    title: "AI 检查测试计划",
    desc: "正在核对" + (name ? "「" + cut(name, 30) + "」" : "这份计划") + "的必测、失败与执行进度…",
    hint: "只读检查，不会修改计划或执行结果",
    errorText: aiErrorText,
    request: function(signal){
      return API.postWithSignal("/api/ai/test-plans/audit?planId=" + encodeURIComponent(id), null, signal);
    },
    onSuccess: function(d){
      renderAiPlanAudit(d, name);
      UI.openModal($("dlgAiPlanAudit"));
    }
  });
}
function renderAiPlanAudit(d, planName){
  var V = { ready: "可以发布", at_risk: "有发布风险", blocked: "暂不具备发布条件" };
  var cls = d.verdict === "ready" ? "good" : (d.verdict === "blocked" ? "bad" : "warn");
  var color = cls === "good" ? "var(--success)" : (cls === "warn" ? "var(--warning)" : "var(--danger)");
  $("dlgAiPlanAuditTitle").textContent = "计划检查 · " + (planName || d.planName || "");
  $("dlgAiPlanAuditSummary").textContent = d.summary || "—";
  var rate = d.passRate == null ? "—" : d.passRate;
  $("aiPlanAuditScore").className = "ai-score " + cls;
  $("aiPlanAuditScore").innerHTML =
    '<div class="big">' + rate + '<small>' + (d.passRate == null ? '' : '%') + '</small></div>' +
    '<div class="sc-main">' +
      '<div class="bar"><i style="width:' + Math.max(2, d.passRate || 0) + '%;--c:' + color + '"></i></div>' +
      '<div class="sc-lbl">' + esc(V[d.verdict] || d.verdict || "") + ' · 通过率按已执行且未跳过计算</div>' +
      '<div class="sc-cnt">必测 ' + (d.requiredCount || 0) + ' 条 · 未通过 <b>' + (d.requiredNotPassedCount || 0)
        + '</b>　·　失败 ' + (d.failedCount || 0) + ' · 阻塞 ' + (d.blockedCount || 0)
        + ' · 未执行 ' + (d.unexecutedCount || 0) + ' · 跳过 ' + (d.skippedCount || 0)
        + '　·　执行 ' + (d.executedCount || 0) + ' / ' + (d.caseCount || 0)
        + (d.truncated ? "（模型只分析 " + (d.analyzedCases || 0) + " 条）" : "") + '</div>' +
    '</div>';

  var order = { blocker: 0, warn: 1, info: 2 };
  var S = { blocker: "bad", warn: "doing", info: "done" };
  var L = { blocker: "阻断", warn: "需处理", info: "提示" };
  var list = (d.findings || []).slice().sort(function(a, b){
    return (order[a.level] == null ? 9 : order[a.level]) - (order[b.level] == null ? 9 : order[b.level]);
  });
  var html = list.map(function(f){
    var lv = S[f.level] ? f.level : "info";
    var titles = (f.caseTitles || []).filter(Boolean);
    return '<div class="ai-item' + (lv === "blocker" ? " miss" : "") + '">' +
      '<div class="ai-main">' +
        '<div class="ai-meta">' +
          '<span class="ai-tag ' + S[lv] + '">' + L[lv] + '</span>' +
          (titles.length ? '<span>涉及用例：' + esc(titles.join("、")) + '</span>' : '') +
        '</div>' +
        '<div style="font-size:13px;font-weight:600;color:var(--text);line-height:19px">' + esc(f.title || "") + '</div>' +
        (f.detail ? '<div class="ai-reason">' + esc(f.detail) + '</div>' : '') +
        (f.suggestion ? '<div class="ai-reason">建议：' + esc(f.suggestion) + '</div>' : '') +
      '</div>' +
    '</div>';
  }).join("");
  $("aiPlanAuditList").innerHTML = html || '<div class="muted" style="padding:8px 0">这次没有需要提示的问题。</div>';
  var extra = d.nextStep ? "建议下一步：" + d.nextStep + "　·　" : "";
  $("aiPlanAuditUsage").textContent = extra + aiUsageText(d.usage);
}

/* ---------- 计划列表批量 AI 检查：逐条调用单计划检查，结果汇总成一张对比清单 ---------- */
var planBulkAuditBound = false;
/* 最近一次批量检查的完整结果：转待办从这里取 at_risk / blocked 的计划 */
var planBulkAuditLast = null;
function ensurePlanBulkAuditDialog(){
  var dlg = $("dlgAiPlanBulkAudit");
  if(!dlg || planBulkAuditBound) return dlg;
  planBulkAuditBound = true;
  var close = function(){ UI.closeModal(dlg); };
  $("dlgAiPlanBulkAuditX").addEventListener("click", close);
  $("dlgAiPlanBulkAuditClose").addEventListener("click", close);
  $("aiPlanBulkAuditToTask").addEventListener("click", openPlanFollowUp);
  return dlg;
}
/* 批量检查入口：勾选的计划逐条调用 /api/ai/test-plans/audit（每个计划计 1 次用量）；
   额度类失败停下保留已检查的结果，手动取消即时中止 */
function runPlanBulkAudit(){
  var list = planListSelectedIds().map(function(id){
    return plans.filter(function(p){ return p.id === id; })[0];
  }).filter(Boolean);
  if(!list.length){ toast("先勾选要检查的测试计划", "warn"); return; }
  UI.showConfirm({
    title: "AI 检查 " + list.length + " 个测试计划？",
    msg: "将逐条调用 AI 检查发布条件（每个计划计 1 次用量），结果汇总到一个弹窗里对比查看。",
    okText: "开始检查"
  }).then(function(ok){
    if(!ok) return;
    AIProgress.run({
      title: "AI 批量检查测试计划",
      desc: "正在逐条检查 " + list.length + " 个计划的必测、失败与执行进度…",
      hint: "每个计划约 20–60 秒，可以随时取消；已检查完的结果会保留",
      errorText: aiErrorText,
      request: function(signal){
        var items = [], errs = [], quotaHit = false;
        return list.reduce(function(p, plan){
          return p.then(function(){
            if(quotaHit) return null;
            if(signal && signal.aborted){
              var ae = new Error("已取消"); ae.aborted = true; throw ae;
            }
            return API.postWithSignal("/api/ai/test-plans/audit?planId=" + encodeURIComponent(plan.id), null, signal)
              .then(function(res){
                items.push({ plan: plan, res: res });
              })
              .catch(function(ex){
                if(ex && ex.aborted) throw ex;
                var m = String((ex && ex.message) || "");
                errs.push({ plan: plan, error: m });
                if(m.indexOf("次数已用完") >= 0 || m.indexOf("额度") >= 0) quotaHit = true;
              });
          });
        }, Promise.resolve()).then(function(){
          if(!items.length){
            throw new Error(errs.length ? errs[0].error : "没有可检查的计划");
          }
          return { items: items, errs: errs, quotaHit: quotaHit };
        });
      },
      onSuccess: function(out){
        renderPlanBulkAudit(out);
        UI.openModal($("dlgAiPlanBulkAudit"));
      }
    });
  });
}
/* 批量用量行：跨多次调用合并 tokens，模型/来源取首条 */
function planBulkAuditUsageText(us){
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
function renderPlanBulkAudit(out){
  if(!ensurePlanBulkAuditDialog()) return;
  planBulkAuditLast = out;
  var V = { ready: ["可以发布", "good"], at_risk: ["有发布风险", "warn"], blocked: ["暂不具备发布条件", "bad"] };
  var ready = 0, risk = 0, blocked = 0;
  var html = "";
  out.items.forEach(function(it){
    var d = it.res || {}, v = V[d.verdict] || V.at_risk;
    if(d.verdict === "ready") ready++;
    else if(d.verdict === "blocked") blocked++;
    else risk++;
    var findings = (d.findings || []).filter(function(f){ return f.level === "blocker"; });
    var fTxt = findings.slice(0, 2).map(function(f){ return f.title || f.detail || ""; })
      .filter(Boolean).join("；");
    if(findings.length > 2) fTxt += (fTxt ? "；" : "") + "等 " + findings.length + " 条阻断项";
    html += '<div class="ai-item">' +
      '<div class="ai-main">' +
        '<div class="ai-meta">' +
          '<span class="ai-tag ' + v[1] + '">' + v[0] + '</span>' +
          '<span>通过率 ' + (d.passRate == null ? "—" : d.passRate + "%")
            + ' · 执行 ' + (d.executedCount || 0) + ' / ' + (d.caseCount || 0)
            + ' · 必测未通过 ' + (d.requiredNotPassedCount || 0) + '</span>' +
        '</div>' +
        '<div style="font-size:13px;font-weight:600;color:var(--text);line-height:19px">' + esc(it.plan.name || "") + '</div>' +
        (d.summary ? '<div class="ai-reason">' + esc(d.summary) + '</div>' : '') +
        (fTxt ? '<div class="ai-reason">阻断：' + esc(fTxt) + '</div>' : '') +
      '</div>' +
    '</div>';
  });
  (out.errs || []).forEach(function(e){
    html += '<div class="ai-item">' +
      '<div class="ai-main">' +
        '<div class="ai-meta"><span class="ai-tag bad">检查失败</span></div>' +
        '<div style="font-size:13px;font-weight:600;color:var(--text);line-height:19px">' + esc(e.plan.name || "") + '</div>' +
        '<div class="ai-reason">' + esc(e.error || "未知原因") + '</div>' +
      '</div>' +
    '</div>';
  });
  $("aiPlanBulkAuditList").innerHTML = html || '<div class="muted" style="padding:8px 0">这次没有可展示的结果。</div>';
  var msg = "已检查 " + out.items.length + " 个计划：可以发布 " + ready + " · 有发布风险 " + risk
    + " · 暂不具备发布条件 " + blocked;
  if(out.errs && out.errs.length) msg += "；" + out.errs.length + " 个检查失败";
  if(out.quotaHit) msg += "；额度已用完，剩余计划下次再查";
  $("dlgAiPlanBulkAuditMsg").textContent = msg;
  var us = [];
  out.items.forEach(function(it){ if(it.res && it.res.usage) us.push(it.res.usage); });
  $("aiPlanBulkAuditUsage").textContent = planBulkAuditUsageText(us);
  var toTask = $("aiPlanBulkAuditToTask");
  if(toTask){
    toTask.disabled = !(risk + blocked);
    toTask.title = (risk + blocked)
      ? "把有发布风险 / 被阻断的 " + (risk + blocked) + " 个计划转成待办工作项草稿，确认后创建到各自项目"
      : "这次检查的结果都可以发布，没有要跟进的计划";
  }
}

/* ---------- 检查结果一键转待办：把 at_risk / blocked 计划转成工作项草稿，确认后逐条创建 ----------
   检查结果本来就是确定性数据，转待办不再调模型；写入走既有 POST /api/tasks（逐条、各计划归各自项目）。 */
var planFollowUpBound = false;
var planFollowUpBoard = null;
var planFollowUpOptSeq = 0;
var planFollowUpPlans = {};   /* 草稿序号 → 原计划行（创建时取 reqId） */
var planFollowUpApplying = false;
function ensurePlanFollowUpDialog(){
  var dlg = $("dlgAiPlanFollowUp");
  if(!dlg || planFollowUpBound) return dlg;
  planFollowUpBound = true;
  var close = function(){
    UI.closeModal(dlg);
    if(planFollowUpBoard){ planFollowUpBoard.destroy(); planFollowUpBoard = null; }
  };
  $("dlgAiPlanFollowUpX").addEventListener("click", close);
  $("dlgAiPlanFollowUpCancel").addEventListener("click", close);
  $("dlgAiPlanFollowUpOk").addEventListener("click", applyPlanFollowUp);
  return dlg;
}
function openPlanFollowUp(){
  var out = planBulkAuditLast;
  if(!out || !out.items || !out.items.length){ toast("先做一次批量检查，再转待办", "warn"); return; }
  var rows = out.items.filter(function(it){
    var v = it.res && it.res.verdict;
    return v === "blocked" || v === "at_risk";
  });
  if(!rows.length){ toast("这次检查的结果都可以发布，没有要跟进的计划", "warn"); return; }
  if(!ensurePlanFollowUpDialog()) return;
  planFollowUpPlans = {};
  var drafts = rows.map(function(it, i){
    planFollowUpPlans[i] = it.plan || {};
    return planFollowUpDraft(it.plan || {}, it.res || {}, i);
  });
  var reqIds = [];
  drafts.forEach(function(d){ if(reqIds.indexOf(d._reqId) < 0) reqIds.push(d._reqId); });
  var multi = reqIds.length > 1;
  $("planFollowUpMsg").textContent = "已把 " + drafts.length
    + " 个有发布风险 / 被阻断的计划转成待办草稿；都可以发布的计划没有生成。"
    + "每条草稿会创建到原计划所属项目的待处理列，标题、描述、类型、优先级、处理人、工时和日期都能直接改，处理人默认是你；没勾的不会创建"
    + (multi ? "。勾选的计划跨多个项目，分类和版本候选没带出来，可在创建后再补" : "") + "。";
  var seedOpts = defaultDraftOwnerOptions();
  if(planFollowUpBoard){ planFollowUpBoard.destroy(); planFollowUpBoard = null; }
  planFollowUpBoard = mountDraftBoard({
    kind: "task",
    root: $("planFollowUpList"),
    drafts: drafts,
    context: { sourceTitle: "测试计划批量检查", sourceLabel: "检查结果", showDemand: false },
    options: {
      owners: seedOpts,
      testOwners: seedOpts,
      categories: [],
      versions: []
    },
    onSelectionChange: syncPlanFollowUpFoot
  });
  syncPlanFollowUpFoot(planFollowUpBoard ? planFollowUpBoard.selectedCount() : 0);
  loadPlanFollowUpOptions(reqIds);
  UI.openModal($("dlgAiPlanFollowUp"));
}
/* 一条草稿 = 一个待跟进的计划：blocked 提 P1、at_risk 提 P2，描述带结论、阻断项与建议下一步 */
function planFollowUpDraft(p, d, i){
  var blocked = d.verdict === "blocked";
  var draft = {
    draftIndex: i,
    _reqId: p.reqId || "",
    title: planFollowUpTitle(p.name || "", blocked),
    description: planFollowUpDesc(p, d),
    itemType: "task",
    priority: blocked ? "P1" : "P2",
    reason: "由「" + (p.name || "测试计划") + "」的 AI 检查结果一键转待办"
  };
  var me = defaultDraftOwnerOptions()[0];
  if(me){ draft.ownerUserId = me.id; draft.owner = me.name; }
  return draft;
}
function planFollowUpTitle(name, blocked){
  var pre = blocked ? "处理测试计划「" : "跟进测试计划「";
  var suf = blocked ? "」的发布阻断项" : "」的发布风险";
  var budget = 60 - pre.length - suf.length;
  if(name.length > budget) name = name.slice(0, Math.max(1, budget - 1)) + "…";
  return pre + name + suf;
}
function planFollowUpDesc(p, d){
  var lines = [];
  var head = "结论：" + (d.verdict === "blocked" ? "暂不具备发布条件" : "有发布风险");
  head += "（通过率 " + (d.passRate == null ? "—" : d.passRate + "%")
    + "，必测未通过 " + (d.requiredNotPassedCount || 0) + "）";
  lines.push(head);
  if(d.summary) lines.push(String(d.summary));
  var blockers = (d.findings || []).filter(function(f){ return f.level === "blocker"; });
  if(blockers.length){
    lines.push("阻断项：");
    blockers.forEach(function(f, i){
      var t = (i + 1) + ". " + (f.title || "");
      if(f.detail) t += "——" + f.detail;
      if(f.suggestion) t += "（建议：" + f.suggestion + "）";
      lines.push(t);
    });
  }
  var warns = (d.findings || []).filter(function(f){ return f.level === "warn"; });
  if(warns.length){
    lines.push("需处理：");
    warns.forEach(function(f, i){
      lines.push((i + 1) + ". " + (f.title || "") + (f.detail ? "——" + f.detail : ""));
    });
  }
  if(d.nextStep) lines.push("建议下一步：" + d.nextStep);
  lines.push("来源：AI 计划检查（" + (p.name || "") + (p.versionName ? " · " + p.versionName : "") + "）");
  var text = lines.join("\n");
  return text.length > 1000 ? text.slice(0, 999) + "…" : text;
}
/* 候选按批次加载：同项目批次带出该项目处理人/分类/版本；跨项目批次只带空间成员，避免候选串项目 */
function loadPlanFollowUpOptions(reqIds){
  var seq = ++planFollowUpOptSeq;
  var single = reqIds.length === 1 ? reqIds[0] : "";
  loadDraftOwnerOptions(single).then(function(opts){
    if(seq !== planFollowUpOptSeq || !planFollowUpBoard) return;
    if(opts && opts.length) planFollowUpBoard.setOptions({ owners: opts, testOwners: opts });
  }).catch(function(){ /* 候选失败不挡创建 */ });
  if(!single) return;
  var cats = (rt.categoriesCache || []).filter(function(c){ return c.projectId === single; })
    .map(function(c){ return { id: c.id, name: c.name }; });
  if(cats.length){
    planFollowUpBoard.setOptions({ categories: cats });
  }else{
    API.getAllPages("/api/categories").then(function(list){
      rt.categoriesCache = list || [];
      if(seq !== planFollowUpOptSeq || !planFollowUpBoard) return;
      planFollowUpBoard.setOptions({ categories: (list || []).filter(function(c){ return c.projectId === single; })
        .map(function(c){ return { id: c.id, name: c.name }; }) });
    }).catch(function(){ /* 同上 */ });
  }
  API.getAllPages("/api/versions", { reqId: single, includeCovering: 1 }).then(function(list){
    if(seq !== planFollowUpOptSeq || !planFollowUpBoard) return;
    var versions = (list || []).filter(function(v){
      return !v.releasedAt && ["released", "closed", "canceled"].indexOf(v.status) < 0;
    }).map(function(v){ return { id: v.id, name: v.name }; });
    if(versions.length) planFollowUpBoard.setOptions({ versions: versions });
  }).catch(function(){ /* 版本候选失败不挡创建 */ });
}
/* 底部按钮跟随勾选数：0 条时禁用，避免提交空草稿 */
function syncPlanFollowUpFoot(n){
  var btn = $("dlgAiPlanFollowUpOk");
  if(!btn) return;
  var count = Number(n) || 0;
  btn.disabled = count === 0;
  btn.textContent = count ? "新建选中 " + count + " 个工作项" : "新建选中工作项";
}
/* 工时按草稿天数换算分钟（与后端拆分落库口径一致：8 小时/天，封顶 21 天） */
function planFollowUpTaskBody(it, plan){
  var body = {
    title: String(it.title || "").trim(),
    description: it.description || "",
    itemType: it.itemType || "task",
    priority: it.priority || "P2",
    boardColumn: "backlog",
    progress: 0,
    reqId: plan.reqId || null,
    owner: it.owner || null,
    ownerUserId: it.ownerUserId || null,
    startDate: it.startDate || null,
    dueDate: it.dueDate || null,
    categoryId: it.categoryId || null
  };
  if(body.itemType === "bug") body.severity = it.severity || "major";
  var days = parseFloat(it.estimateDays);
  if(!isNaN(days) && days > 0) body.estimateMinutes = Math.min(10080, Math.round(Math.min(days, 21) * 480));
  if(it.testOwnerUserId){
    body.testOwnerUserId = it.testOwnerUserId;
    body.testOwner = it.testOwner || null;
  }
  if(it.versionId) body.versionIds = [it.versionId];
  return body;
}
function applyPlanFollowUp(){
  if(planFollowUpApplying || !planFollowUpBoard) return;
  var picked = planFollowUpBoard.getSelected().filter(function(it){
    return String(it.title || "").trim();
  });
  if(!picked.length){ toast("至少选一条要创建的工作项", "warn"); return; }
  planFollowUpApplying = true;
  var btn = $("dlgAiPlanFollowUpOk");
  btn.disabled = true;
  btn.textContent = "创建中…";
  var created = 0, failed = [];
  picked.reduce(function(p, it){
    return p.then(function(){
      var plan = planFollowUpPlans[it.index] || {};
      return API.post("/api/tasks", planFollowUpTaskBody(it, plan)).then(function(){
        created++;
      }).catch(function(ex){
        failed.push({ name: plan.name || it.title, reason: (ex && ex.message) || "创建失败" });
      });
    });
  }, Promise.resolve()).then(function(){
    planFollowUpApplying = false;
    btn.disabled = false;
    btn.textContent = "新建选中工作项";
    UI.closeModal($("dlgAiPlanFollowUp"));
    if(planFollowUpBoard){ planFollowUpBoard.destroy(); planFollowUpBoard = null; }
    var msg = "已创建 " + created + " 个待办工作项";
    if(failed.length) msg += "，" + failed.length + " 条失败（" + failed[0].name + "：" + failed[0].reason + "）";
    toast(msg, failed.length ? "warn" : "fs");
  });
}

/* ---------- 缺陷批量 AI 改派：规则+模型出候选，人工勾选后逐条走既有保存接口 ---------- */
var defectAssignBound = false;
var defectAssignPicks = null;
function ensureDefectAssignDialog(){
  var dlg = $("dlgAiDefectAssign");
  if(!dlg || defectAssignBound) return dlg;
  defectAssignBound = true;
  var close = function(){ UI.closeModal(dlg); };
  $("dlgAiDefectAssignX").addEventListener("click", close);
  $("dlgAiDefectAssignCancel").addEventListener("click", close);
  $("dlgAiDefectAssignApply").addEventListener("click", function(){ applyDefectAssignPicks(); });
  return dlg;
}
function defectAssignSourceLabel(s){
  return s === "demand_reviewer" ? "需求评审人"
    : s === "demand_creator" ? "需求创建人"
    : s === "category_history" ? "同模块历史指派" : (s || "规则推荐");
}
function defectAssignRowLabel(it){
  var sev = it.severity ? (SEVERITY_LABELS[it.severity] || it.severity) : "未定严重度";
  var bits = [sev];
  if(it.status) bits.push(it.status);
  if(it.projectName) bits.push(it.projectName);
  return bits.join(" · ");
}
/* 批量改派入口：只对可编辑行出建议；一次调用带全部 ID（上限 20），弹窗确认后才写 */
function runDefectBatchAssign(){
  var rows = defBatchEditableRows();
  if(!rows.length){ toast("所选缺陷里没有可改派（可编辑）的行", "warn"); return; }
  if(rows.length > 20){ toast("一次最多为 20 个缺陷生成建议，请分批勾选", "warn"); return; }
  UI.showConfirm({
    title: "AI 改派 " + rows.length + " 条缺陷？",
    msg: "将按关联需求评审人/创建人、同模块历史指派推荐处理人候选；结果弹窗里逐条确认后才改负责人。",
    okText: "生成建议"
  }).then(function(ok){
    if(!ok) return;
    AIProgress.run({
      title: "AI 推荐改派",
      desc: "正在为 " + rows.length + " 条缺陷推荐处理人候选…",
      hint: "规则先出候选，模型只复核；模型不可用时会自动回落规则结果",
      errorText: aiErrorText,
      request: function(signal){
        return API.postWithSignal("/api/ai/defects/assign-suggest",
          { taskIds: rows.map(function(t){ return t.id; }) }, signal);
      },
      onSuccess: function(out){
        renderDefectAssign(out);
        UI.openModal($("dlgAiDefectAssign"));
      }
    });
  });
}
function renderDefectAssign(out){
  if(!ensureDefectAssignDialog()) return;
  var items = out.items || [];
  var suggested = 0, lowN = 0;
  defectAssignPicks = {};
  var html = "";
  items.forEach(function(it){
    var rec = it.recommendation;
    var cur = it.currentOwner || (it.currentOwnerUserId ? it.currentOwnerUserId : "未指派");
    if(!rec){
      html += '<div class="ai-item">' +
        '<div class="ai-main">' +
          '<div class="ai-meta"><span class="ai-tag">无人选</span>' +
            '<span>' + esc(defectAssignRowLabel(it)) + '</span></div>' +
          '<div style="font-size:13px;font-weight:600;color:var(--text);line-height:19px">' + esc(it.title || "") + '</div>' +
          '<div class="ai-reason">当前负责人 ' + esc(cur) + '；没有可靠的推荐信号，建议保持现状</div>' +
        '</div>' +
      '</div>';
      return;
    }
    suggested++;
    if(rec.lowConfidence) lowN++;
    defectAssignPicks[it.taskId] = rec;
    html += '<div class="ai-item">' +
      '<div class="ai-main">' +
        '<div class="ai-meta">' +
          '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">' +
            '<input type="checkbox" class="cbx" data-assign-check="' + esc(it.taskId) + '"' + (rec.lowConfidence ? "" : " checked") + ' />' +
            '<span>' + esc(defectAssignRowLabel(it)) + '</span>' +
          '</label>' +
        '</div>' +
        '<div style="font-size:13px;font-weight:600;color:var(--text);line-height:19px">' + esc(it.title || "") + '</div>' +
        '<div class="ai-reason">' + esc(cur) + ' → ' + esc(rec.name || rec.userId)
          + '（' + esc(defectAssignSourceLabel(rec.source)) + ' · 置信度 ' + Math.round((rec.confidence || 0) * 100) + '%）'
          + (rec.reason ? '：' + esc(rec.reason) : '') + '</div>' +
      '</div>' +
    '</div>';
  });
  $("aiDefectAssignList").innerHTML = html || '<div class="muted" style="padding:8px 0">这次没有可展示的结果。</div>';
  var msg = "已分析 " + items.length + " 条缺陷：" + suggested + " 条有推荐候选";
  if(lowN) msg += "，其中 " + lowN + " 条置信度偏低（默认未勾选）";
  if(out.degraded) msg += "；模型不可用，已按规则推荐";
  $("dlgAiDefectAssignMsg").textContent = msg;
  $("aiDefectAssignUsage").textContent = aiUsageText(out.usage);
  $("dlgAiDefectAssignApply").disabled = !suggested;
}
/* 单条 PUT 是整单保存：先取完整任务，避免列表 DTO 的截断字段覆盖原值；逐条校验权限，失败行跳过 */
function applyDefectAssignPicks(){
  if(!defectAssignPicks) return;
  var ids = [];
  document.querySelectorAll("#aiDefectAssignList [data-assign-check]").forEach(function(cb){
    var id = cb.getAttribute("data-assign-check");
    if(cb.checked && id && defectAssignPicks[id]) ids.push(id);
  });
  if(!ids.length){ toast("先勾选要改派的缺陷", "warn"); return; }
  var rows = defBatchRows().filter(function(t){ return ids.indexOf(t.id) >= 0; });
  var okN = 0, fails = [];
  var chain = Promise.resolve();
  rows.forEach(function(t){
    var rec = defectAssignPicks[t.id];
    if(!rec) return;
    chain = chain.then(function(){
      return API.get("/api/task/" + encodeURIComponent(t.id)).then(function(full){
        return API.put("/api/tasks/" + encodeURIComponent(t.id), taskPayloadWith(full || t, {
          owner: rec.name || rec.userId,
          ownerUserId: rec.userId
        }));
      }).then(function(){ okN++; }).catch(function(ex){
        fails.push({ id: t.id, title: t.title || t.id, message: ex.message || "保存失败" });
      });
    });
  });
  chain.then(function(){
    defectAssignPicks = null;
    UI.closeModal($("dlgAiDefectAssign"));
    if(fails.length){
      toast("已改派 " + okN + " 条，失败 " + fails.length + " 条：" + (fails[0].title + " · " + fails[0].message),
        fails.length === rows.length ? "bad" : "warn");
    }else{
      toast("已改派 " + okN + " 条缺陷", "fs");
    }
    defBatch = {};
    loadDefects({ quiet:true });
  });
}

function caseDefectsOf(runs){
  var seen = {}, out = [];
  (runs || []).forEach(function(r){
    if(!r.bugTaskId || seen[r.bugTaskId]) return;
    seen[r.bugTaskId] = 1;
    out.push({ id: r.bugTaskId, title: r.bugTaskTitle || "", no: r.bugTaskNo, severity: r.bugTaskSeverity, at: r.createdAt });
  });
  return out;
}
function loadCaseDetailRuns(id){
  var seq = ++caseDetailSeq;
  API.getAllPages("/api/test-cases/" + encodeURIComponent(id) + "/runs").then(function(list){
    if(seq !== caseDetailSeq || caseDetailId !== id) return;
    caseDetailRuns = list || [];
    syncCaseDetailCounts();
    if(caseDetailTab === "runs" || caseDetailTab === "defects") renderCaseDetail();
  }).catch(function(){
    if(seq !== caseDetailSeq || caseDetailId !== id) return;
    caseDetailRuns = [];
    syncCaseDetailCounts();
  });
}
function caseDetailCounts(c){
  return {
    runs: caseDetailRuns ? caseDetailRuns.length : "…",
    defects: caseDetailRuns ? caseDefectsOf(caseDetailRuns).length : "…",
    comments: caseDetailCommentsForbidden ? "—" : (caseDetailComments ? caseDetailCommentsTotal : "…")
  };
}
function syncCaseDetailCounts(){
  var c = caseById(caseDetailId), box = $("caseDetailView");
  if(!c || !box) return;
  var n = caseDetailCounts(c);
  ["runs", "defects", "comments"].forEach(function(k){
    var el = box.querySelector('[data-count="' + k + '"]');
    if(el) el.textContent = n[k];
  });
}

/* ---------- 抽屉字段说明：默认只留 ?，点开看口径 ---------- */
var CASE_HINTS = {
  priority: { t: "优先级口径", b: "P0 阻塞主流程、必须回归；P1 核心功能；P2 一般功能；P3 边缘场景。不设置表示暂不区分，不影响保存与执行。" },
  module: { t: "分类取自哪里", b: "分类就是项目目录节点：一条用例只归一个分类，用于筛选、分组与统计。需求带了目录时新建会默认继承，之后可单独调整。" },
  demand: { t: "关联需求能带出什么", b: "候选只列本项目需求。关联后可从该需求下挑验证工作项，覆盖会同时记到需求与工作项。" },
  step: { t: "步骤怎么写", b: "操作写做了什么，预期写看到什么；预期可留空，表示只记录操作。最多 30 行。" }
};
function caseHintBtn(key){
  var h = CASE_HINTS[key];
  return h ? '<button class="case-hint-btn" type="button" data-case-hint="' + key + '" aria-label="' + esc(h.t) + '">?</button>' : "";
}
function openCaseHint(key, anchor){
  var h = CASE_HINTS[key];
  if(!h) return;
  var el = document.createElement("div");
  el.className = "menu case-hint-pop";
  el.innerHTML = '<div class="menu-title">' + esc(h.t) + '</div><p class="case-hint-text">' + esc(h.b) + '</p>';
  UI.openPop(el, anchor, { width: 300 });
}
function casePriText(p){
  return p ? esc(priName(p) || p) : '<span class="muted">未设置</span>';
}
/* 目录节点只存 parentId：抽屉按祖先链拼「一级 / 二级 / 末级」，末段加粗 */
function modulePathById(nodes, id){
  if(!id) return [];
  var map = {};
  (nodes || []).forEach(function(n){ map[n.id] = n; });
  var out = [], cur = map[id], guard = 0;
  while(cur && guard++ < 64){
    out.unshift(cur.name || "");
    cur = cur.parentId ? map[cur.parentId] : null;
  }
  return out;
}
function caseModuleText(c){
  var path = modulePathById(caseDetailModules.list, c.moduleId);
  if(path.length){
    return path.map(function(n, i){
      return i === path.length - 1 ? '<b>' + esc(n) + '</b>' : esc(n);
    }).join(' <span class="case-path-sep">/</span> ');
  }
  return c.module ? esc(c.module) : '<span class="muted">未归类</span>';
}
/* 关键信息才用小卡：优先级可改，执行人 / 最近执行为派生值 */
function caseKeyCard(k, v, opts){
  opts = opts || {};
  return '<div class="case-kcard' + (opts.act ? ' is-edit' : '') + '"'
    + (opts.act ? ' data-case-act="' + opts.act + '" role="button" tabindex="0" title="修改' + esc(k) + '"' : "") + '>'
    + '<span class="kk">' + esc(k) + (opts.hint ? caseHintBtn(opts.hint) : "")
    + (opts.derived ? '<span class="case-derived">' + opts.derived + '</span>' : "")
    + (opts.act ? '<span class="case-pencil" aria-hidden="true">' + icon("edit", 11) + '</span>' : "")
    + '</span><div class="kv">' + v + '</div></div>';
}
function caseSetScopeLabel(s){
  return s.visibility === "personal" ? "仅我" : (s.visibility === "members" ? "指定" : "团队");
}
function caseSetChipsHTML(c, writable){
  var sets = caseDetailSets.caseId === c.id ? caseDetailSets.list : null;
  var html = "";
  if(caseDetailSets.caseId === c.id && caseDetailSets.error){
    html = '<span class="case-empty-v">分组加载失败</span>';
  }else if(sets === null || (caseDetailSets.caseId === c.id && caseDetailSets.loading && !sets.length)){
    html = '<span class="case-empty-v">分组加载中…</span>';
  }else{
    var mine = sets.filter(function(s){ return s.inCase; });
    html = mine.length ? mine.map(function(s){
      return '<span class="case-setchip">' + esc(s.name)
        + '<span class="sh">' + esc(caseSetScopeLabel(s)) + '</span></span>';
    }).join("") : '<span class="case-empty-v">未加入分组</span>';
  }
  if(writable){
    var has = sets && sets.some(function(s){ return s.inCase; });
    html += '<button type="button" class="case-affil-link" data-case-act="sets">' + (has ? "管理分组" : "加入分组") + '</button>';
  }
  return html;
}
function caseWorkChipsHTML(tasks, clickable){
  return tasks.map(function(t){
    var inner = '<span class="case-wdot' + (t.boardColumn === "done" ? ' done' : '') + '"></span>'
      + '<span class="t">' + esc(t.taskTitle || t.taskId) + '</span>';
    return clickable
      ? '<button type="button" class="case-witem" data-case-task="' + esc(t.taskId) + '" title="打开工作项">' + inner + '</button>'
      : '<span class="case-witem is-ro">' + inner + '</span>';
  }).join("");
}
/* 区块标题在卡片外：追溯 / 归类，一行一个维度 */
function caseSecHeadHTML(title, sub, tag){
  return '<div class="case-sec-head"><h4>' + esc(title) + '</h4>'
    + (sub ? '<span class="sub">' + esc(sub) + '</span>' : '')
    + (tag ? '<span class="tag">' + esc(tag) + '</span>' : '') + '</div>';
}
function caseSecHTML(title, sub, tag, rows, note){
  return '<section class="case-sec">' + caseSecHeadHTML(title, sub, tag)
    + '<div class="case-affil">' + rows + '</div>'
    + (note ? '<p class="case-sec-note">' + note + '</p>' : '') + '</section>';
}
function caseAffilRowHTML(label, inner, opts){
  opts = opts || {};
  var cls = "case-affil-row" + (opts.act ? " is-edit" : "") + (opts.ro ? " is-ro" : "");
  var tag = opts.act ? ' data-case-act="' + opts.act + '" role="button" tabindex="0"'
    + (opts.title ? ' title="' + esc(opts.title) + '"' : "") : "";
  return '<div class="' + cls + '"' + tag + '><span class="ak">' + esc(label)
    + (opts.hint ? caseHintBtn(opts.hint) : "")
    + (opts.act ? '<span class="case-pencil" aria-hidden="true">' + icon("edit", 11) + '</span>' : "")
    + '</span><div class="av">' + inner + '</div></div>';
}
/* 验证工作项一行说完：chips 带完成点；编辑态每项可就地移除 */
function caseWorkValueHTML(tasks, writable, edit){
  if(!tasks.length){
    return '<span class="case-empty-v">未挂工作项</span>'
      + (writable ? '<button type="button" class="case-affil-link" data-case-act="tasks">挂工作项</button>' : '');
  }
  var chips = edit
    ? tasks.map(function(t){
      var title = t.taskTitle || t.taskId;
      return '<span class="case-witem"><span class="case-wdot' + (t.boardColumn === "done" ? ' done' : '') + '"></span>'
        + '<span class="t">' + esc(title) + '</span>'
        + '<button type="button" class="x" data-case-act="edit-task-remove" data-task-id="' + esc(t.taskId) + '"'
        + ' aria-label="移除 ' + esc(title) + '">' + icon("close", 11) + '</button></span>';
    }).join("")
    : caseWorkChipsHTML(tasks, writable);
  return chips + (writable
    ? '<button type="button" class="' + (edit ? 'case-wadd' : 'case-affil-link') + '" data-case-act="tasks">'
      + (edit ? icon("plus", 11) + ' 挂工作项' : '调整') + '</button>'
    : '');
}
function caseDetailMetaText(c){
  var parts = [reqNameOf(c.reqId), caseNoText(c)];
  if(c.latestStatus) parts.push("最近执行 " + (STATUS_LABEL[c.latestStatus] || c.latestStatus));
  return esc(parts.filter(Boolean).join(" · "));
}
function caseReadBlock(title, text, empty, field, writable){
  if(field && writable && caseInlineEdit && caseInlineEdit.kind === field){
    return '<section class="case-read-block is-editing"><h4>' + esc(title) + '</h4>'
      + '<textarea class="case-block-input" data-case-block-edit="' + field + '" maxlength="1000"'
      + ' placeholder="' + esc(field === "pre" ? "选填：数据准备、环境要求…" : "执行时要准备的账号、金额、边界值") + '">'
      + esc(text || "") + '</textarea>'
      + '<span class="case-kbd-note">失焦或 Ctrl+Enter 保存 · Esc 还原</span></section>';
  }
  return '<section class="case-read-block' + (field && writable ? " case-block-edit" : "") + '"'
    + (field && writable ? ' data-case-act="' + field + '" role="button" tabindex="0" title="点击编辑' + esc(title) + '"' : "") + '>'
    + '<h4>' + esc(title) + '</h4>'
    + '<p class="case-read-text' + (text ? '' : ' muted') + '">' + (text ? esc(text) : esc(empty || "未设置")) + '</p></section>';
}
function caseDemandCell(c, writable){
  if(!c.demandId){
    return writable
      ? '<button type="button" class="case-affil-link" data-case-act="demand">关联需求</button>'
      : '<span class="muted">未关联</span>';
  }
  return '<span class="case-demand-title">' + esc(c.demandTitle || c.demandId) + '</span>'
    + '<button type="button" class="case-jump" data-case-jump="demand" title="打开需求详情" aria-label="打开需求详情">'
    + icon("extlink", 12) + '</button>';
}
function caseDetailOverview(c, writable, testable){
  var tasks = c.tasks || [];
  var keys = '<div class="case-keyrow">'
    + caseKeyCard("优先级", casePriText(c.priority), { act: writable ? "priority" : "", hint: "priority" })
    + caseKeyCard("执行人", c.latestBy ? esc(c.latestBy) : '<span class="muted">未执行</span>', { derived: "派生" })
    + caseKeyCard("最近执行", c.latestAt
      ? esc(fmtTs(c.latestAt)) + (c.latestStatus ? '<span class="case-kv-sub">' + (STATUS_LABEL[c.latestStatus] || "") + '</span>' : "")
      : '<span class="muted">未执行</span>', { derived: "派生" })
    + '</div>';
  var last = "";
  if(c.latestStatus){
    var bug = c.latestBugTaskId
      ? '<button class="btn sm ghost" type="button" data-case-bug="' + esc(c.latestBugTaskId) + '">缺陷 · '
        + esc(cut(c.latestBugTaskTitle || c.latestBugTaskId, 18)) + '</button>'
      : '';
    if(latestRunNeedsDefect(c) && canFileDefect(c.reqId || caseReqId)){
      bug += '<button class="btn sm ghost" type="button" data-case-defect>转缺陷</button>';
    }
    last = '<section class="case-read-block"><h4>最近一次执行'
      + '<button class="btn sm ghost" type="button" data-case-tab="runs">全部记录</button></h4>'
      + '<div class="case-last-run">'
      + '<div>' + statusBadgeHTML(c.latestStatus)
      + ' <span class="when">' + esc(c.latestBy || "") + (c.latestAt ? ' · ' + fmtTs(c.latestAt) : '') + '</span></div>'
      + (c.latestNote ? '<p class="note">' + esc(c.latestNote) + '</p>' : '')
      + '<div class="case-last-acts">'
      + (c.latestEvidenceCount ? '<span>证据 ' + c.latestEvidenceCount + ' 个</span>' : '')
      + bug + '</div></div></section>';
  } else {
    last = '<section class="case-read-block"><h4>最近一次执行</h4>'
      + '<p class="case-read-text muted">还没有执行记录；' + (writable ? '点右上「记录执行」记录第一次结果。' : '等待有权限的成员执行。') + '</p></section>';
  }
  return keys
    + caseSecHTML("追溯", "这条用例在验证什么", "建议关联",
      caseAffilRowHTML("关联需求", caseDemandCell(c, writable),
        { act: writable ? "demand" : "", title: "修改关联需求" })
      + caseAffilRowHTML("验证工作项", caseWorkValueHTML(tasks, writable, false))
      + caseAffilRowHTML("覆盖版本", '<span id="caseVersionChips">' + caseVersionsValueHTML() + '</span>', { ro: true }),
      writable ? '未挂工作项时按<b>需求级</b>统计覆盖；挂上后可按工作项追溯，版本随工作项归属自动派生。' : '')
    + caseSecHTML("归类", "放在哪、归谁管", "可选",
      caseAffilRowHTML("分类", caseModuleText(c),
        { act: writable ? "module" : "", title: "修改分类" })
      + caseAffilRowHTML("分组", caseSetChipsHTML(c, writable))
      + caseAffilRowHTML("类型 · 阶段", esc(caseAttrText(c)), { ro: true })
      + caseAffilRowHTML("标签", (c.tags && c.tags.length)
        ? c.tags.map(function(t){ return esc(t); }).join("、")
        : '<span class="muted">未设置</span>', { ro: true }))
    + caseReadBlock("前置条件", c.precondition, "未设置前置条件", "pre", writable)
    + caseReadBlock("测试数据", c.testData, "未设置测试数据", "testData", writable)
    + caseDetailSteps(c, writable)
    + last
    + '<details class="entity-log case-timeline" id="caseTimeline" hidden>'
    + '<summary><span class="caret" aria-hidden="true">' + icon("chevronRight", 12) + '</span>变更记录 <span class="cnt" id="caseTimelineCount"></span></summary>'
    + '<div class="timeline" id="caseTimelineList"></div></details>';
}
function caseStepCellHTML(step, i, k, writable){
  var editing = caseInlineEdit && caseInlineEdit.kind === "step" && caseInlineEdit.i === i && caseInlineEdit.k === k;
  var val = k === "action" ? (step.action || "") : (step.expected || "");
  if(editing){
    return '<textarea class="case-step-input" data-case-step-edit="' + k + '" data-i="' + i + '" maxlength="' + (k === "action" ? 200 : 500)
      + '" placeholder="' + (k === "action" ? "做了什么" : "看到什么（可留空）") + '">' + esc(caseInlineEdit.text || "") + '</textarea>';
  }
  var text = val || (k === "action" ? "（未填写操作）" : "（未填写预期）");
  var cls = "case-step-cell" + (val ? "" : " muted") + (writable ? " editable" : "");
  return '<div class="' + cls + '"' + (writable ? ' data-case-act="step" data-i="' + i + '" data-k="' + k + '" role="button" tabindex="0"' : "") + '>'
    + esc(text) + '</div>';
}
function caseStepRowHTML(step, i, total, writable){
  var acts = writable ? '<span class="case-step-acts">'
    + '<button type="button" data-case-act="step-ins" data-i="' + i + '" title="在下方插入" aria-label="在步骤 ' + (i + 1) + ' 下方插入">' + icon("plus", 13) + '</button>'
    + '<button type="button" data-case-act="step-up" data-i="' + i + '" title="上移"' + (i === 0 ? " disabled" : "") + '>' + icon("up", 13) + '</button>'
    + '<button type="button" data-case-act="step-down" data-i="' + i + '" title="下移"' + (i === total - 1 ? " disabled" : "") + '>' + icon("down", 13) + '</button>'
    + '<button type="button" class="danger" data-case-act="step-del" data-i="' + i + '" title="删除该步骤">' + icon("trash", 13) + '</button>'
    + '</span>' : '<span></span>';
  return '<div class="case-step-row"><span class="case-step-no">' + (i + 1) + '</span>'
    + caseStepCellHTML(step, i, "action", writable)
    + caseStepCellHTML(step, i, "expected", writable)
    + acts + '</div>';
}
/* 阅读态新增/插入的步骤只是本地占位行，不写进 c.steps（关抽屉或改点别处时不会留下空行） */
function caseStepsView(c){
  var steps = (c.steps || []).map(function(s){ return { action: s.action || "", expected: s.expected || "" }; });
  if(caseInlineNewStep !== null && caseInlineNewStep >= 0 && caseInlineNewStep <= steps.length){
    steps.splice(caseInlineNewStep, 0, { action: "", expected: "" });
  }
  return steps;
}
function caseDetailSteps(c, writable){
  var steps = caseStepsView(c);
  var rows = steps.map(function(s, i){ return caseStepRowHTML(s, i, steps.length, writable); }).join("");
  if(!steps.length){
    rows = '<div class="case-step-empty">还没有步骤'
      + (writable ? '；点下方「添加步骤」补充操作与预期。' : "。") + '</div>';
  }
  return '<section class="case-read-block case-steps-block">'
    + '<h4>怎么测：步骤与预期' + caseHintBtn("step")
    + '<span class="cnt">' + steps.length + " / 30 行</span></h4>"
    + '<div class="case-steps-grid' + (writable ? "" : " is-ro") + '">'
    + '<div class="case-steps-head"><span>#</span><span>操作步骤</span><span>预期结果</span><span></span></div>'
    + rows + '</div>'
    + (writable ? '<div class="case-step-foot"><button class="btn sm ghost" type="button" data-case-act="step-add">'
      + icon("plus", 13) + ' 添加步骤</button>'
      + '<span class="case-kbd-note">点单元格直接改；失焦或 Ctrl+Enter 保存，Esc 还原</span></div>' : "")
    + '</section>';
}
function caseDetailRunsHTML(c, writable){
  if(caseDetailRuns === null) return '<p class="case-empty">正在加载执行记录…</p>';
  if(!caseDetailRuns.length){
    return '<p class="case-empty">还没有执行记录；' + (writable ? '点右上「记录执行」记录第一次结果。' : '等待有权限的成员执行。') + '</p>';
  }
  return caseDetailRuns.map(function(r){
    var bug = r.bugTaskId
      ? '<button class="btn sm ghost" type="button" data-case-bug="' + esc(r.bugTaskId) + '">缺陷工作项</button>'
      : (r.status === "failed" && canFileDefect(c.reqId || caseReqId)
        ? '<button class="btn sm ghost danger" type="button" data-case-defect="' + esc(r.id) + '">转缺陷</button>' : '');
    return '<div class="run-item"><div class="run-top">' + statusBadgeHTML(r.status)
      + '<span class="run-by">' + esc(r.executedBy || "—") + '</span>'
      + '<span class="run-at">' + esc(fmtTs(r.createdAt) || "—") + '</span>'
      + (r.environment ? '<span class="run-env">' + esc(cut(r.environment, 26)) + '</span>' : '')
      + (bug ? '<span class="run-acts">' + bug + '</span>' : '')
      + '</div>' + (r.note ? '<p class="run-note">' + esc(r.note) + '</p>' : '')
      + runStepResultsHTML(r, c.steps) + '</div>';
  }).join("");
}
function caseDetailDefectsHTML(){
  if(caseDetailRuns === null) return '<p class="case-empty">正在加载关联缺陷…</p>';
  var list = caseDefectsOf(caseDetailRuns);
  if(!list.length) return '<p class="case-empty">还没有转出缺陷；失败执行后可在概览里「转缺陷」。</p>';
  return '<div class="case-assoc">' + list.map(function(b){
    var sev = b.severity ? (SEVERITY_LABELS[b.severity] || b.severity) : "";
    var label = (itemNoText(b.no) ? itemNoText(b.no) + " " : "") + (b.title || b.id) + (sev ? " · " + sev : "");
    return '<button class="chip" type="button" data-case-bug="' + esc(b.id) + '" title="' + esc(label) + '">'
      + esc(label) + '</button>';
  }).join("") + '</div>';
}
/* ---------- 抽屉「评论」页签：评审意见与执行讨论，支持 @提及 ---------- */
function caseCommentItemHTML(c, meId){
  var author = c.currentAuthorName || c.authorName || "—";
  var mine = meId && c.authorId && String(c.authorId) === String(meId);
  return '<div class="reqdoc-comment-item" data-case-comment-id="' + esc(c.id) + '">'
    + '<div class="reqdoc-comment-head">'
    +   '<span class="reqdoc-comment-user">' + esc(author) + '</span>'
    +   '<span class="reqdoc-comment-time">' + esc(fmtTs(c.createdAt) || "—") + '</span>'
    + '</div>'
    + '<div class="reqdoc-comment-body">' + esc(c.content || "") + '</div>'
    + (mine ? '<div class="reqdoc-comment-actions-r">'
        + '<button class="btn sm danger" type="button" data-case-comment-del="' + esc(c.id) + '">删除</button></div>' : '')
    + '</div>';
}
function caseDetailCommentsHTML(c){
  var meId = rt.currentUser && rt.currentUser.id;
  var canComment = caseWritable(c) || canTestProject(c.reqId || caseReqId);
  var out = '<div class="case-comments">';
  out += '<div class="reqdoc-comment-list">';
  if(caseDetailCommentsForbidden){
    out += '<div class="reqdoc-comment-empty">当前为只读：没有查看讨论的权限；评审意见与执行讨论不会展示。</div>';
  }else if(caseDetailComments === null){
    out += '<div class="reqdoc-comment-empty">正在加载讨论…</div>';
  }else if(!caseDetailComments.length){
    out += '<div class="reqdoc-comment-empty">还没有讨论；评审意见、执行疑问都可以记在这里。</div>';
  }else{
    out += caseDetailComments.map(function(item){ return caseCommentItemHTML(item, meId); }).join("");
  }
  out += '</div>';
  out += canComment
    ? '<div class="reqdoc-comment-form case-comment-form">'
      + '<textarea id="caseCommentInput" rows="3" maxlength="2000" placeholder="写下评审意见或执行讨论，输入 @ 可提及成员；Ctrl/⌘ + Enter 发表"></textarea>'
      + '<div class="reqdoc-comment-actions">'
      +   '<span class="foot-note">支持 @提及；发表后会通知被提及的成员和用例创建人</span>'
      +   '<button class="btn sm primary" type="button" data-case-comment-send>发表评论</button>'
      + '</div></div>'
    : '<p class="foot-note">当前为只读：只有可维护用例或可执行用例的成员可以参与讨论。</p>';
  out += '</div>';
  return out;
}
function bindCaseCommentForm(c){
  var input = $("caseCommentInput");
  if(!input || !c) return;
  caseCommentMention = createMentionPicker(input, {
    excludeUserId: function(){ return (rt.currentUser && rt.currentUser.id) || ""; },
    loadMembers: function(){ return API.getAllPages("/api/test-cases/" + encodeURIComponent(c.id) + "/mention-candidates"); }
  });
  input.addEventListener("keydown", function(e){
    if(e.key === "Enter" && (e.ctrlKey || e.metaKey)){ e.preventDefault(); submitCaseComment(c.id); }
  });
}
function loadCaseDetailComments(id){
  var seq = caseDetailSeq;
  API.getAllPages("/api/test-cases/" + encodeURIComponent(id) + "/comments").then(function(list){
    if(seq !== caseDetailSeq || caseDetailId !== id) return;
    caseDetailComments = list || [];
    caseDetailCommentsTotal = caseDetailComments.length;
    syncCaseDetailCounts();
    if(caseDetailTab === "comments") renderCaseDetail();
  }).catch(function(ex){
    if(seq !== caseDetailSeq || caseDetailId !== id) return;
    caseDetailComments = [];
    caseDetailCommentsTotal = 0;
    /* 详情本身可读（列表数据），讨论是更细的权限：403 时说明只读，不弹错误打扰 */
    caseDetailCommentsForbidden = ex && ex.code === 403;
    syncCaseDetailCounts();
    if(caseDetailTab === "comments") renderCaseDetail();
    if(!caseDetailCommentsForbidden) toast(ex.message || "讨论加载失败，请稍后重试", "warn");
  });
}
function submitCaseComment(id){
  var input = $("caseCommentInput");
  if(!input) return;
  var text = (input.value || "").trim();
  if(!text){ toast("请先写点内容", "warn"); input.focus(); return; }
  var body = { content: text };
  var ids = caseCommentMention ? caseCommentMention.idsInText(text) : [];
  if(ids && ids.length) body.mentionUserIds = ids;
  var btn = document.querySelector("[data-case-comment-send]");
  if(btn) btn.disabled = true;
  API.post("/api/test-cases/" + encodeURIComponent(id) + "/comments", body).then(function(){
    caseCommentMention = null;
    loadCaseDetailComments(id);
  }).catch(function(ex){
    if(btn) btn.disabled = false;
    toast(ex.message || "发表失败，请重试", "warn");
  });
}
function deleteCaseComment(id){
  if(!window.confirm("删除这条评论？")) return;
  API.del("/api/case-comments/" + encodeURIComponent(id)).then(function(){
    loadCaseDetailComments(caseDetailId);
  }).catch(function(ex){ toast(ex.message || "删除失败，请重试", "warn"); });
}

function renderCaseDetail(){
  var c = caseById(caseDetailId);
  var box = $("caseDetailView");
  if(!c || !box){ if(box) box.innerHTML = ""; return; }
  var writable = caseWritable(c);
  /* 执行与转缺陷属于测试链路：项目「可测试」即可，不必改工作项 */
  var testable = canTestProject(c.reqId || caseReqId);
  var prevBody = box.querySelector(".case-detail-body");
  var keepTop = prevBody ? prevBody.scrollTop : 0;
  function restoreScroll(){
    var nb = box.querySelector(".case-detail-body");
    if(nb) nb.scrollTop = keepTop;
  }
  if(caseDetailEditing && caseDetailDraft){
    box.innerHTML = caseDetailEditHTML(c, writable);
    syncCaseDraftDirty();
    restoreScroll();
    var t = $("caseEditTitle");
    if(t) autoGrowCaseTitle(t);
    if(caseDetailFocusTitle){
      caseDetailFocusTitle = false;
      if(t){ t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
    }
    if(caseDraftFocusStep !== null){
      var fs = caseDraftFocusStep;
      caseDraftFocusStep = null;
      var fta = box.querySelector('[data-case-draft-step="' + fs + '"][data-k="action"]');
      if(fta) fta.focus();
    }
    return;
  }
  var counts = caseDetailCounts(c);
  var tabs = [
    ["overview", "概览", null],
    ["runs", "执行历史", counts.runs],
    ["defects", "缺陷", counts.defects],
    ["comments", "评论", counts.comments]
  ];
  var pane = caseDetailTab === "runs" ? caseDetailRunsHTML(c, testable)
    : caseDetailTab === "defects" ? caseDetailDefectsHTML()
      : caseDetailTab === "comments" ? caseDetailCommentsHTML(c)
        : caseDetailOverview(c, writable, testable);
  /* 用例评审：项目开启评审时，按状态给出提交 / 通过 / 驳回入口 */
  var rev = caseReviewStateFor(c.reqId);
  var revStatus = c.reviewStatus || "none";
  var reviewActs = "";
  if(rev.enabled && rev.reqId === c.reqId){
    if(revStatus === "pending"){
      if(rev.canManage){
        reviewActs = '<button class="btn sm" type="button" data-case-review="approve" title="通过该用例评审">通过评审</button>'
          + '<button class="btn sm ghost danger" type="button" data-case-review="reject" title="驳回并说明原因">驳回</button>';
      }
    }else if(revStatus !== "approved" && writable){
      reviewActs = '<button class="btn sm ghost" type="button" data-case-review="submit" title="提交后由项目负责人评审">提交评审</button>';
    }
  }
  box.innerHTML = '<div class="case-detail-head"><div class="case-detail-headline">'
    + '<div class="case-detail-titleline">' + statusBadgeHTML(c.latestStatus)
    + '<h2' + (writable ? ' class="case-title-edit" data-case-title-edit tabindex="0" title="点击修改标题" role="button"' : '') + '>'
    + esc(c.title || "未命名用例") + '</h2>' + caseReviewChipHTML(c) + '</div>'
    + '<p class="case-detail-meta">' + caseDetailMetaText(c) + '</p></div>'
    + '<div class="case-detail-acts">'
    + reviewActs
    + (testable ? '<button class="btn sm" type="button" data-case-run>记录执行</button>' : '')
    + (writable ? '<button class="btn sm primary" type="button" data-case-edit>编辑</button>' : '')
    + '<button class="icon-btn sm drawer-full-btn" type="button" data-drawer-full="case" aria-pressed="false" aria-label="放大为全屏" title="放大为全屏">'
    + '<svg class="ic-expand" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 3.4h5v5"/><path d="M16.6 3.4 11 9"/><path d="M8.4 16.6h-5v-5"/><path d="M3.4 16.6 9 11"/></svg>'
    + '<svg class="ic-contract" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.4H3.4V9"/><path d="M3.4 3.4 9 9"/><path d="M11 16.6h5.6V11"/><path d="M16.6 16.6 11 11"/></svg></button>'
    + '<button class="icon-btn sm" type="button" data-case-close aria-label="关闭">' + icon("close", 15) + '</button>'
    + '</div></div>'
    + '<div class="case-detail-tabs" role="tablist">' + tabs.map(function(t){
      return '<button type="button" role="tab" data-case-tab="' + t[0] + '" aria-selected="' + (caseDetailTab === t[0]) + '"'
        + ' class="' + (caseDetailTab === t[0] ? 'on' : '') + '">' + t[1]
        + (t[2] === null ? '' : ' <span class="cnt" data-count="' + t[0] + '">' + t[2] + '</span>') + '</button>';
    }).join("") + '</div>'
    + '<div class="case-detail-body" role="tabpanel">' + pane + '</div>';
  UI.syncDrawerFull(box);
  restoreScroll();
  if(caseDetailTab === "overview") bindCaseTimeline(c.id);
  if(caseDetailTab === "comments") bindCaseCommentForm(c);
}

/* ---------- 抽屉编辑态：与阅读态同一结构，草稿一次保存 ---------- */
var caseDetailFocusTitle = false;
var caseDraftFocusStep = null;
function caseDraftFrom(c){
  return {
    title: c.title || "",
    priority: c.priority || "",
    caseType: c.caseType || "",
    stage: c.stage || "",
    tags: (c.tags || []).slice(),
    moduleId: c.moduleId || "",
    module: c.module || "",
    demandId: c.demandId || "",
    demandTitle: c.demandTitle || "",
    tasks: (c.tasks || []).map(function(t){
      return {
        taskId: t.taskId,
        taskTitle: t.taskTitle || "",
        itemType: t.itemType || "",
        boardColumn: t.boardColumn || "",
        itemNo: t.itemNo || null
      };
    }),
    precondition: c.precondition || "",
    testData: c.testData || "",
    steps: (c.steps || []).map(function(s){ return { action: s.action || "", expected: s.expected || "" }; })
  };
}
function caseDraftBody(d, c){
  return {
    reqId: c.reqId,
    title: (d.title || "").trim(),
    precondition: (d.precondition || "").trim() || null,
    testData: (d.testData || "").trim() || null,
    moduleId: d.moduleId || null,
    module: null,
    priority: d.priority || null,
    caseType: d.caseType || null,
    stage: d.stage || null,
    tags: (d.tags || []),
    demandId: d.demandId || null,
    taskIds: (d.tasks || []).map(function(t){ return t.taskId; }),
    steps: (d.steps || []).filter(function(s){ return s.action || s.expected; })
      .map(function(s){ return { action: s.action || "", expected: s.expected || "" }; })
  };
}
function caseDraftDirty(){
  var c = caseById(caseDetailId);
  if(!c || !caseDetailDraft) return false;
  return JSON.stringify(caseDraftBody(caseDetailDraft, c)) !== JSON.stringify(caseDraftBody(caseDraftFrom(c), c));
}
function syncCaseDraftDirty(){
  var el = $("caseDraftDirty");
  if(el) el.hidden = !caseDraftDirty();
  var count = $("caseTitleCount");
  if(count && caseDetailDraft) count.textContent = (caseDetailDraft.title || "").length + " / 100";
}
function autoGrowCaseTitle(el){
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 68) + "px";
}
function caseDraftModuleOptions(d){
  var list = caseDetailModules.reqId === caseById(caseDetailId).reqId ? caseDetailModules.list : [];
  var html = '<option value=""' + (d.moduleId ? "" : " selected") + '>未归类（不选目录）</option>';
  list.forEach(function(n){
    var pad = "";
    for(var i = 1; i < Math.min(n.level || 1, 7); i++) pad += "　";
    html += '<option value="' + esc(n.id) + '"' + (d.moduleId === n.id ? " selected" : "") + '>'
      + esc(pad + (n.name || "")) + '</option>';
  });
  if(d.moduleId && !list.some(function(n){ return n.id === d.moduleId; })){
    html += '<option value="' + esc(d.moduleId) + '" selected>' + esc(d.module || "当前分类") + '</option>';
  }
  return html;
}
function caseDraftStepRowsHTML(d){
  return d.steps.map(function(s, i){
    return '<div class="case-step-row"><span class="case-step-no">' + (i + 1) + '</span>'
      + '<textarea class="case-step-input" data-case-draft-step="' + i + '" data-k="action" maxlength="200" placeholder="做了什么">' + esc(s.action) + '</textarea>'
      + '<textarea class="case-step-input" data-case-draft-step="' + i + '" data-k="expected" maxlength="500" placeholder="看到什么（可留空）">' + esc(s.expected) + '</textarea>'
      + '<span class="case-step-acts">'
      + '<button type="button" data-case-act="d-step-ins" data-i="' + i + '" title="在下方插入">' + icon("plus", 13) + '</button>'
      + '<button type="button" data-case-act="d-step-up" data-i="' + i + '" title="上移"' + (i === 0 ? " disabled" : "") + '>' + icon("up", 13) + '</button>'
      + '<button type="button" data-case-act="d-step-down" data-i="' + i + '" title="下移"' + (i === d.steps.length - 1 ? " disabled" : "") + '>' + icon("down", 13) + '</button>'
      + '<button type="button" class="danger" data-case-act="d-step-del" data-i="' + i + '" title="删除">' + icon("trash", 13) + '</button>'
      + '</span></div>';
  }).join("");
}
function caseDetailEditHTML(c, writable){
  var d = caseDetailDraft;
  var priSeg = [["", "不设置"]].concat(PRIORITIES.map(function(p){ return [p, p]; })).map(function(o){
    return '<button type="button" data-case-pri="' + o[0] + '" aria-pressed="' + (d.priority === o[0]) + '"'
      + ' title="' + esc(o[0] ? priName(o[0]) : "暂不区分") + '">' + o[1] + '</button>';
  }).join("");
  var keys = '<div class="case-keyrow">'
    + '<div class="case-kcard"><span class="kk">优先级' + caseHintBtn("priority") + '</span>'
    + '<div class="kv"><div class="case-seg" data-case-pri-seg role="group" aria-label="优先级">' + priSeg + '</div></div></div>'
    + caseKeyCard("执行人", c.latestBy ? esc(c.latestBy) : '<span class="muted">未执行</span>', { derived: "派生" })
    + caseKeyCard("最近执行", c.latestAt ? esc(fmtTs(c.latestAt)) : '<span class="muted">未执行</span>', { derived: "派生" })
    + '</div>';
  var trace = caseSecHTML("追溯", "这条用例在验证什么", "建议关联",
    caseAffilRowHTML("关联需求",
      (d.demandId
        ? '<span class="case-demand-title">' + esc(d.demandTitle || d.demandId) + '</span>'
          + '<button type="button" class="case-affil-link" data-case-act="edit-demand-clear">暂不关联</button>'
        : '<span class="muted">未关联</span>'),
      { act: "edit-demand", title: "修改关联需求" })
    + caseAffilRowHTML("验证工作项", caseWorkValueHTML(d.tasks, true, true)));
  var classify = caseSecHTML("归类", "放在哪、怎么分类", "可选",
    caseAffilRowHTML("项目",
      esc(reqNameOf(c.reqId))
      + '<span class="case-dtag">' + icon("lock", 11) + ' 只读</span>'
      + '<span class="case-ro-note">由创建入口决定，不能在详情里改</span>',
      { ro: true })
    + caseAffilRowHTML("类型", caseDraftSegHTML("type", d.caseType, caseTypeOptions(), "用例类型", "case_type"))
    + caseAffilRowHTML("适用阶段", caseDraftSegHTML("stage", d.stage, caseStageOptions(), "适用阶段", "case_stage"))
    + caseAffilRowHTML("标签", '<input class="case-select" type="text" data-case-draft-tags maxlength="180"'
        + ' placeholder="按主题自由标注，空格或逗号分隔，最多 8 个" value="' + esc(tagsToInput(d.tags)) + '" aria-label="用例标签">')
    + caseAffilRowHTML("分类",
      '<select class="case-select" data-case-draft="moduleId" aria-label="分类">'
      + caseDraftModuleOptions(d) + '</select>')
    + caseAffilRowHTML("分组", caseSetChipsHTML(c, true)),
    '<b>分类是项目内的目录</b>：只能选「' + esc(reqNameOf(c.reqId)) + '」下的节点，选它不会改变所属项目。');
  var steps = d.steps.length
    ? caseDraftStepRowsHTML(d)
    : '<div class="case-step-empty">还没有步骤；点下方「添加步骤」补充操作与预期。</div>';
  return '<div class="case-detail-head case-detail-head-edit"><div class="case-detail-headline">'
    + '<div class="case-detail-titleline">' + statusBadgeHTML(c.latestStatus)
    + '<textarea class="case-title-input" id="caseEditTitle" rows="1" maxlength="100" aria-label="用例标题">'
    + esc(d.title) + '</textarea></div>'
    + '<p class="case-detail-meta">' + caseDetailMetaText(c)
    + '<span class="case-title-count" id="caseTitleCount">' + (d.title || "").length + ' / 100</span></p></div>'
    + '<div class="case-detail-acts"><span class="case-edit-badge">编辑中</span>'
    + '<button class="icon-btn sm" type="button" data-case-edit-cancel aria-label="退出编辑" title="退出编辑">' + icon("close", 15) + '</button>'
    + '</div></div>'
    + '<div class="case-detail-body" role="group" aria-label="编辑用例">' + keys + trace + classify
    + '<section class="case-read-block"><h4>前置条件</h4>'
    + '<textarea class="case-block-input" data-case-draft="precondition" maxlength="1000" placeholder="选填：数据准备、环境要求…">'
    + esc(d.precondition) + '</textarea></section>'
    + '<section class="case-read-block"><h4>测试数据</h4>'
    + '<textarea class="case-block-input" data-case-draft="testData" maxlength="1000" placeholder="执行时要准备的账号、金额、边界值">'
    + esc(d.testData) + '</textarea></section>'
    + '<section class="case-read-block case-steps-block">'
    + '<h4>怎么测：步骤与预期' + caseHintBtn("step")
    + '<span class="cnt">' + d.steps.length + ' / 30 行</span></h4>'
    + '<div class="case-steps-grid">'
    + '<div class="case-steps-head"><span>#</span><span>操作步骤</span><span>预期结果</span><span></span></div>'
    + steps + '</div>'
    + '<div class="case-step-foot"><button class="btn sm ghost" type="button" data-case-act="d-step-add">'
    + icon("plus", 13) + ' 添加步骤</button>'
    + '<span class="case-kbd-note">步骤输入中按 Ctrl+Enter 可在下方插入新行</span></div></section>'
    + '</div>'
    + '<div class="case-detail-foot"><span class="case-dirty" id="caseDraftDirty" hidden><i aria-hidden="true"></i>有未保存的修改</span>'
    + '<span class="grow"></span>'
    + '<button class="btn" type="button" data-case-edit-cancel>取消</button>'
    + '<button class="btn primary" type="button" data-case-edit-save>保存</button></div>';
}
function startCaseDetailEdit(){
  var c = caseById(caseDetailId);
  if(!c || !caseWritable(c)) return;
  var draft = caseDraftFrom(c);
  /* 标题刚改完就点「编辑」时保存还在路上：以标题框里的文字为准带进草稿 */
  var titleEl = $("caseDetailView").querySelector("[data-case-title-edit]");
  if(titleEl){
    var typed = (titleEl.textContent || "").replace(/\s+/g, " ").trim();
    if(typed && typed !== c.title) draft.title = typed;
  }
  /* 点「编辑」前可能正停在某个就地编辑框里：把已输入的文字带进草稿，避免被这次切换吞掉 */
  if(caseInlineEdit){
    if(caseInlineEdit.kind === "step"){
      if(caseInlineNewStep !== null && caseInlineEdit.i >= draft.steps.length){
        draft.steps.push({ action: "", expected: "" });
      }
      var row = draft.steps[caseInlineEdit.i];
      if(row) row[caseInlineEdit.k === "action" ? "action" : "expected"] = caseInlineEdit.text || "";
    }else if(caseInlineEdit.kind === "pre"){
      draft.precondition = caseInlineEdit.text || "";
    }else if(caseInlineEdit.kind === "testData"){
      draft.testData = caseInlineEdit.text || "";
    }
  }
  caseDetailEditing = true;
  caseDetailDraft = draft;
  caseDetailTab = "overview";
  caseInlineEdit = null;
  caseInlineNewStep = null;
  caseDetailFocusTitle = true;
  loadCaseDetailModules(c.reqId);
  renderCaseDetail();
}
function cancelCaseDetailEdit(){
  if(!caseDetailEditing) return;
  function go(){
    caseDetailEditing = false;
    caseDetailDraft = null;
    caseInlineEdit = null;
    caseInlineNewStep = null;
    renderCaseDetail();
  }
  if(!caseDraftDirty()){ go(); return; }
  UI.showConfirm({
    title: "放弃未保存的修改？",
    msg: "退出编辑后，本次填写的内容不会保存。",
    okText: "放弃修改",
    cancelText: "继续编辑"
  }).then(function(ok){ if(ok) go(); });
}
function loadCaseDetailModules(reqId){
  if(!reqId) return Promise.resolve([]);
  if(caseDetailModules.reqId === reqId && caseDetailModules.list.length) return Promise.resolve(caseDetailModules.list);
  if(caseDetailModules.reqId === reqId && caseDetailModules.loading) return caseDetailModules.loading;
  caseDetailModules.reqId = reqId;
  caseDetailModules.list = [];
  caseDetailModules.loading = API.getAllPages("/api/test-modules", { reqId: reqId }, { parallel: true }).then(function(nodes){
    if(caseDetailModules.reqId !== reqId) return caseDetailModules.list;
    caseDetailModules.list = nodes || [];
    caseDetailModules.loading = null;
    /* 分类名以目录树为准：加载完成后补一次渲染，免得先显示「未归类」；正在就地输入时别踢掉焦点 */
    if(caseDetailId && !$("caseDetailView").hidden && !caseInlineEdit && !caseViewBusyTyping()) renderCaseDetail();
    return caseDetailModules.list;
  }).catch(function(){
    caseDetailModules.loading = null;
    return [];
  });
  return caseDetailModules.loading;
}
/* 分组列表带 inCase 标记：一次请求同时拿到「可选分组」和「当前归属」 */
function loadCaseDetailSets(c, force){
  if(!c || !c.id || !c.reqId) return Promise.resolve([]);
  if(!force && caseDetailSets.caseId === c.id && caseDetailSets.list.length) return Promise.resolve(caseDetailSets.list);
  if(!force && caseDetailSets.caseId === c.id && caseDetailSets.loading) return caseDetailSets.loading;
  var id = c.id, reqId = c.reqId, my = ++caseDetailSets.seq;
  caseDetailSets.reqId = reqId;
  caseDetailSets.caseId = id;
  caseDetailSets.error = "";
  if(force) caseDetailSets.list = [];
  var p = API.getAllPages("/api/case-sets", { reqId: reqId, caseId: id }).then(function(list){
    if(my !== caseDetailSets.seq) return caseDetailSets.list;
    caseDetailSets.list = list || [];
    caseDetailSets.loading = null;
    if(caseDetailId === id && !caseInlineEdit && !caseViewBusyTyping()) renderCaseDetail();
    return caseDetailSets.list;
  }).catch(function(ex){
    if(my !== caseDetailSets.seq) return caseDetailSets.list;
    caseDetailSets.loading = null;
    /* 分组读失败不影响抽屉其余内容：归属行给出失败态，不弹全局错误 */
    caseDetailSets.error = ex.message || "分组加载失败";
    if(caseDetailId === id && !caseInlineEdit && !caseViewBusyTyping()) renderCaseDetail();
    return caseDetailSets.list;
  });
  caseDetailSets.loading = p;
  return p;
}
function saveCaseDetailDraft(){
  var c = caseById(caseDetailId);
  if(!c || !caseDetailDraft || caseDetailSaving) return;
  var d = caseDetailDraft;
  var title = (d.title || "").replace(/\s+/g, " ").trim();
  if(!title){
    toast("请填写用例标题", "warn");
    var t = $("caseEditTitle");
    if(t) t.focus();
    return;
  }
  d.title = title;
  var body = caseDraftBody(d, c);
  body.module = null;
  caseDetailSaving = true;
  var btn = $("caseDetailView").querySelector("[data-case-edit-save]");
  setCaseBusy(btn, true, "保存中…");
  API.put("/api/test-cases/" + encodeURIComponent(c.id), body).then(function(){
    caseDetailSaving = false;
    caseDetailEditing = false;
    caseDetailDraft = null;
    applyCaseBody(caseById(c.id) || c, body, {
      module: moduleNameById(caseDetailModules.list, body.moduleId),
      demandTitle: d.demandTitle || "",
      tasks: (d.tasks || []).map(function(t){
        return {
          taskId: t.taskId,
          taskTitle: t.taskTitle || "",
          itemType: t.itemType || "",
          boardColumn: t.boardColumn || "",
          itemNo: t.itemNo || null
        };
      })
    });
    toast("用例已保存");
    renderCaseDetail();
    loadCasesKeepingScroll();
  }).catch(function(ex){
    caseDetailSaving = false;
    setCaseBusy(btn, false);
    toast(ex.message || "保存失败，修改仍在编辑态", "bad");
  });
}
function startCaseTitleEdit(el){
  if(!el || el.isContentEditable) return;
  var c = caseById(caseDetailId);
  if(!c || !caseWritable(c)) return;
  el.dataset.original = c.title || "";
  el.contentEditable = "true";
  el.focus();
  var r = document.createRange();
  r.selectNodeContents(el);
  var sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}
/* 标题就地保存：仍走整条 PUT，避免出现只改标题的第二个写入口 */
function saveCaseTitle(c, title){
  saveCasePatch(c, { title: title }, "标题已更新");
}
/* 整条 PUT 的唯一入口：阅读态就地改、字段浮层、编辑态保存都走这里拼 body */
function caseBodyOf(c, patch){
  patch = patch || {};
  return {
    reqId: c.reqId,
    title: patch.title !== undefined ? patch.title : (c.title || ""),
    precondition: patch.precondition !== undefined ? patch.precondition : (c.precondition || null),
    testData: patch.testData !== undefined ? patch.testData : (c.testData || null),
    moduleId: patch.moduleId !== undefined ? patch.moduleId : (c.moduleId || null),
    module: null,
    priority: patch.priority !== undefined ? patch.priority : (c.priority || null),
    caseType: patch.caseType !== undefined ? patch.caseType : (c.caseType || null),
    stage: patch.stage !== undefined ? patch.stage : (c.stage || null),
    tags: patch.tags !== undefined ? patch.tags : (c.tags || []),
    demandId: patch.demandId !== undefined ? patch.demandId : (c.demandId || null),
    taskIds: patch.taskIds !== undefined ? patch.taskIds : (c.tasks || []).map(function(t){ return t.taskId; }),
    steps: patch.steps !== undefined ? patch.steps
      : (c.steps || []).map(function(s){ return { action: s.action || "", expected: s.expected || "" }; })
  };
}
function applyCaseBody(c, body, patch){
  patch = patch || {};
  c.title = body.title || "";
  c.precondition = body.precondition || "";
  c.testData = body.testData || "";
  c.moduleId = body.moduleId || "";
  c.module = body.moduleId ? (patch.module || moduleNameById(caseDetailModules.list, body.moduleId) || c.module || "") : "";
  c.priority = body.priority || "";
  c.caseType = body.caseType || "";
  c.stage = body.stage || "";
  c.tags = body.tags || [];
  c.demandId = body.demandId || "";
  if(patch.demandTitle !== undefined) c.demandTitle = patch.demandTitle;
  if(patch.tasks !== undefined) c.tasks = patch.tasks;
  c.steps = (body.steps || []).map(function(s){ return { action: s.action || "", expected: s.expected || "" }; });
}
/* 保存串行化：连点两个格子时，后一次提交要等前一次的返回值落到本地对象上再拼 body */
var casePatchChain = Promise.resolve();
/* 正在就地输入的控件、或在编辑态表单里填值：异步返回时别整块重绘把焦点踢掉 */
function caseViewBusyTyping(){
  var box = $("caseDetailView");
  var a = document.activeElement;
  if(!box || !a || !box.contains(a)) return false;
  return a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
}
function saveCasePatch(c, patch, okMsg, ed){
  if(!c || !caseWritable(c)) return Promise.resolve(false);
  var id = c.id;
  function run(){
    var cur = caseById(id);
    if(!cur) return false;
    /* patch 允许传函数：排队到真正执行时再基于最新 cur 计算，避免基于旧快照覆盖前一次保存 */
    var p = typeof patch === "function" ? patch(cur) : patch;
    var body = caseBodyOf(cur, p);
    return API.put("/api/test-cases/" + encodeURIComponent(id), body).then(function(){
      /* 列表可能已被刷新替换成新对象，就地更新抽屉当前引用的那一条 */
      applyCaseBody(caseById(id) || cur, body, p);
      /* 请求期间用户可能已经在改别的字段：只清理本次提交对应的就地编辑 */
      if(!ed || caseInlineEdit === ed){ caseInlineEdit = null; caseInlineNewStep = null; }
      toast(okMsg || "已保存");
      if(!caseInlineEdit && !caseViewBusyTyping()) renderCaseDetail();
      loadCasesKeepingScroll();
      return true;
    }).catch(function(ex){
      toast(ex.message || "保存失败", "bad");
      if(!caseInlineEdit && !caseViewBusyTyping()) renderCaseDetail();
      return false;
    });
  }
  casePatchChain = casePatchChain.then(run, run);
  return casePatchChain;
}

/* ---------- 阅读态就地编辑：前置条件 / 测试数据 / 步骤 ---------- */
function beginCaseBlockEdit(field){
  var c = caseById(caseDetailId);
  if(!c || !caseWritable(c)) return;
  caseInlineEdit = {
    kind: field,
    text: field === "pre" ? (c.precondition || "") : (c.testData || "")
  };
  renderCaseDetail();
  var ta = $("caseDetailView").querySelector("[data-case-block-edit]");
  if(ta){ ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}
function beginCaseStepEdit(i, k){
  var c = caseById(caseDetailId);
  var s = c && caseStepsView(c)[i];
  if(!s) return;
  caseInlineEdit = { kind: "step", i: i, k: k, text: k === "action" ? (s.action || "") : (s.expected || "") };
  renderCaseDetail();
  var ta = $("caseDetailView").querySelector("[data-case-step-edit]");
  if(ta){ ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}
function cancelCaseInlineEdit(){
  if(!caseInlineEdit && caseInlineNewStep === null) return;
  caseInlineEdit = null;
  caseInlineNewStep = null;
  renderCaseDetail();
}
/* 新增 / 插入步骤只挂一条本地占位行并直接进入编辑，避免空行提交后被服务端过滤掉 */
function insertCaseStepRow(after){
  var c = caseById(caseDetailId);
  if(!c || !caseWritable(c)) return;
  var len = (c.steps || []).length + (caseInlineNewStep !== null ? 1 : 0);
  if(len >= 30){ toast("步骤最多 30 条", "warn"); return; }
  var at = after === null || after === undefined ? len : after + 1;
  caseInlineNewStep = at;
  caseInlineEdit = { kind: "step", i: at, k: "action", text: "" };
  renderCaseDetail();
  var ta = $("caseDetailView").querySelector("[data-case-step-edit]");
  if(ta) ta.focus();
}
function commitCaseInlineEdit(el){
  var ed = caseInlineEdit;
  var c = caseById(caseDetailId);
  if(!ed || !c || ed.committing) return;
  if(ed.kind === "step"){
    var steps = caseStepsView(c);
    var row = steps[ed.i];
    if(!row){ cancelCaseInlineEdit(); return; }
    row[ed.k] = (ed.text || "").trim();
    if(!row.action && row.expected){
      toast("请先填写操作步骤", "warn");
      var ta = el || ($("caseDetailView") && $("caseDetailView").querySelector("[data-case-step-edit]"));
      if(ta) ta.focus();
      return;
    }
    if(caseInlineNewStep !== null && !row.action && !row.expected){
      /* 占位行没填内容：直接撤掉，不打扰服务端 */
      cancelCaseInlineEdit();
      return;
    }
    steps = steps.filter(function(s){ return s.action || s.expected; });
    ed.committing = true;
    saveCasePatch(c, { steps: steps }, "步骤已更新", ed);
    return;
  }
  var val = (ed.text || "").trim();
  var old = ed.kind === "pre" ? (c.precondition || "") : (c.testData || "");
  if(val === old){ cancelCaseInlineEdit(); return; }
  var patch = {};
  patch[ed.kind] = val || null;
  ed.committing = true;
  saveCasePatch(c, patch, "已更新", ed);
}
function mutateCaseSteps(fn, msg){
  var c = caseById(caseDetailId);
  if(!c || !caseWritable(c)) return;
  saveCasePatch(c, function(cur){
    var steps = (cur.steps || []).map(function(s){ return { action: s.action || "", expected: s.expected || "" }; });
    fn(steps);
    return { steps: steps.slice(0, 30) };
  }, msg);
}

/* ---------- 字段浮层：优先级 / 分类 / 关联需求 / 验证工作项 ---------- */
function casePickTarget(){
  return caseDetailEditing ? caseDetailDraft : caseById(caseDetailId);
}
function applyCasePick(patch, msg){
  if(caseDetailEditing && caseDetailDraft){
    Object.keys(patch).forEach(function(k){
      if(k === "demandTitle") return;
      if(k === "tasks") caseDetailDraft.tasks = patch.tasks;
      else caseDetailDraft[k] = patch[k];
    });
    if(patch.demandTitle !== undefined) caseDetailDraft.demandTitle = patch.demandTitle;
    UI.closeAllPops();
    renderCaseDetail();
    return;
  }
  UI.closeAllPops();
  saveCasePatch(caseById(caseDetailId), patch, msg);
}
function openCasePick(kind, anchor){
  var c = caseById(caseDetailId);
  if(!c || !caseWritable(c)) return;
  if(kind === "priority") openCasePriPop(anchor);
  else if(kind === "module") openCaseModulePop(anchor, c);
  else if(kind === "demand") openCaseDemandPop(anchor, c);
  else if(kind === "tasks") openCaseTasksPop(anchor, c);
  else if(kind === "sets") openCaseSetsPop(anchor, c);
}
function openCasePriPop(anchor){
  var target = casePickTarget();
  var cur = target.priority || "";
  var el = document.createElement("div");
  el.className = "menu";
  el.innerHTML = '<div class="menu-title">优先级</div>'
    + [["", "不设置"]].concat(PRIORITIES.map(function(p){ return [p, p + " · " + priName(p)]; })).map(function(o){
      return '<button class="menu-item' + (cur === o[0] ? " on" : "") + '" type="button" data-pick="' + o[0] + '">'
        + '<span>' + esc(o[1]) + '</span>' + (cur === o[0] ? icon("check", 14) : "") + '</button>';
    }).join("");
  UI.openPop(el, anchor, { width: 220 });
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-pick]");
    if(!b) return;
    applyCasePick({ priority: b.getAttribute("data-pick") || null },
      b.getAttribute("data-pick") ? "优先级已改为 " + b.getAttribute("data-pick") : "已清除优先级");
  });
}
function openCaseModulePop(anchor, c){
  if(caseDetailModules.reqId !== c.reqId || (!caseDetailModules.list.length && !caseDetailModules.loading)){
    loadCaseDetailModules(c.reqId).then(function(){
      if(caseDetailEditing) renderCaseDetail();
    });
  }
  var target = casePickTarget();
  var cur = target.moduleId || "";
  var list = caseDetailModules.reqId === c.reqId ? caseDetailModules.list : [];
  var el = document.createElement("div");
  el.className = "menu case-module-pop";
  el.innerHTML = '<div class="menu-title">分类 <span class="case-pop-note">项目目录节点</span></div>'
    + '<button class="menu-item' + (cur ? "" : " on") + '" type="button" data-pick=""><span>未归类（不选目录）</span>'
    + (cur ? "" : icon("check", 14)) + '</button>'
    + (list.length ? list.map(function(n){
      var pad = "";
      for(var i = 1; i < Math.min(n.level || 1, 7); i++) pad += "　";
      return '<button class="menu-item' + (cur === n.id ? " on" : "") + '" type="button" data-pick="' + esc(n.id) + '">'
        + '<span>' + esc(pad + (n.name || "")) + '</span>' + (cur === n.id ? icon("check", 14) : "") + '</button>';
    }).join("") : '<div class="menu-empty">' + (caseDetailModules.loading ? "分类加载中…" : "该项目还没有目录节点") + '</div>');
  UI.openPop(el, anchor, { width: 260 });
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-pick]");
    if(!b) return;
    var id = b.getAttribute("data-pick") || "";
    applyCasePick({ moduleId: id || null, module: id ? moduleNameById(list, id) : "" }, id ? "分类已更新" : "已移出分类");
  });
}
function openCaseDemandPop(anchor, c){
  var target = casePickTarget();
  var el = document.createElement("div");
  el.className = "menu search-picker case-demand-pop";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "关联需求");
  el.innerHTML = '<div class="search-picker-head"><div class="search-picker-search">' + icon("search", 15)
    + '<input type="text" placeholder="搜索需求标题、描述或来源" aria-label="搜索需求" role="combobox" aria-expanded="true" autocomplete="off" spellcheck="false" />'
    + '<button class="pp-clear-search" type="button" aria-label="清除搜索" hidden>' + icon("close", 12) + '</button></div>'
    + '<div class="search-picker-tools"><span class="search-picker-count" role="status"></span></div></div>'
    + '<div class="search-picker-results" role="listbox" aria-label="关联需求"></div>'
    + '<div class="search-picker-foot">仅本项目需求池；输入关键词可搜索全部条目</div>';
  var box = el.querySelector(".search-picker-results"), count = el.querySelector(".search-picker-count");
  var input = el.querySelector("input"), clearSearch = el.querySelector(".pp-clear-search");
  var seq = 0, timer = null, cache = {};
  var lastState = null, aiBusy = false, aiError = "", aiSeq = 0;
  var recSeq = 0, recState = "loading", recItems = [];
  UI.openPop(el, anchor, {
    width: 360,
    onClose: function(){
      aiSeq++;
      recSeq++;
      clearTimeout(timer);
      if(caseDemandDetailAiRefresher === refresher) caseDemandDetailAiRefresher = null;
    }
  });
  var refresher = function(){ if(UI.popOpen(el) && lastState) render(lastState.list, lastState.q); };
  caseDemandDetailAiRefresher = refresher;
  function recMatches(it, q){
    if(!q) return true;
    var hay = [it.title || "", demandStatusLabel(it.status) || ""].join(" ").toLowerCase();
    return hay.indexOf(String(q).toLowerCase()) !== -1;
  }
  function demandRowHTML(d, cur, rec){
    var st = demandStatusLabel(d.status);
    var meta = (st ? '<span class="sp-tag ' + esc(d.status || "") + '">' + esc(st) + '</span>' : "")
      + (rec && d.reason ? '<span class="sp-why">' + esc(d.reason) + '</span>' : "")
      + (rec && d.reason && d.low ? '<span class="sp-weak">建议核对</span>' : "");
    return '<button type="button" class="search-picker-option' + (d.id === cur ? " selected" : "") + '" data-pick="' + esc(d.id) + '">'
      + '<span class="search-picker-option-main"><span class="search-picker-option-title">' + esc(d.title || "未命名需求") + '</span>'
      + (meta ? '<span class="sp-meta">' + meta + '</span>' : "")
      + '</span>' + (d.id === cur ? '<span class="pp-check">' + icon("check", 15) + '</span>' : "") + '</button>';
  }
  function render(list, q){
    lastState = { list: list, q: q };
    list.forEach(function(d){ cache[d.id] = d; });
    var cur = target.demandId || "";
    var canAi = caseWritable(c);
    var collecting = recState === "loading";
    var recAll = recState === "ready" ? recItems : [];
    var recIds = {};
    recAll.forEach(function(x){ recIds[x.id] = 1; });
    var recFiltered = recAll.filter(function(x){ return recMatches(x, q); });
    var rest = collecting ? list : list.filter(function(d){ return !recIds[d.id]; });
    var emptyAll = !collecting && !recFiltered.length && !rest.length;
    var total = recFiltered.length + rest.length;
    var recCount = recFiltered.length;
    var countText = q
      ? ("匹配 " + total + " 条" + (recCount ? " · 推荐 " + recCount : ""))
      : (collecting ? (total + " 条候选") : (total + " 条候选" + (recCount ? " · 推荐 " + recCount : "")));
    var html = "";
    if(!q){
      var noneOn = !cur;
      html += '<button type="button" class="search-picker-clear' + (noneOn ? " selected" : "") + '" role="option" aria-selected="' + noneOn + '" data-pick="">'
        + '<span class="ci" aria-hidden="true">' + icon("ban", 14) + '</span><span>不关联需求</span>'
        + (noneOn ? '<span class="pp-check" style="margin-left:auto">' + icon("check", 14) + '当前</span>' : '') + '</button>';
    }
    if(collecting){
      html += '<div class="sp-rec-state"><span class="sp-rec-dots" aria-hidden="true"><i></i><i></i><i></i></span>正在匹配相关需求…</div>';
    }else if(recFiltered.length){
      html += '<div class="sp-rec" role="group" aria-label="推荐关联需求">'
        + '<div class="sp-rec-head"><span class="sp-rec-title"><span class="sp-rec-mark" aria-hidden="true"></span>推荐关联需求</span>'
        + '<span class="sp-rec-note" title="按用例标题与步骤的字面相似度，仅供参考">按用例标题与步骤的字面相似度，仅供参考</span></div>';
      recFiltered.forEach(function(d){ html += demandRowHTML(d, cur, true); });
      html += '</div>';
    }
    if(emptyAll){
      var acts = (q ? '<button class="btn sm" type="button" data-clearq>清除搜索</button>' : "")
        + (canAi ? caseDemandAiBtnHTML(aiBusy) : "");
      html += '<div class="search-picker-empty">'
        + (q ? "没有找到匹配的需求，换个关键词试试。" : "本项目需求池暂无需求。")
        + (acts ? '<div class="sp-empty-acts">' + acts + '</div>' : "")
        + (canAi ? caseDemandAiErrHTML(aiError) : "")
        + '</div>';
    }else if(rest.length){
      if(recFiltered.length && !collecting){
        html += '<div class="search-picker-group">其余需求 · ' + rest.length + ' 条</div>';
      }
      rest.forEach(function(d){ html += demandRowHTML(d, cur, false); });
    }
    box.innerHTML = html;
    if(count) count.innerHTML = '<span class="pp-title">关联需求</span> ' + esc(countText);
    if(canAi) decorateCaseDemandAi(box.querySelector("[data-demand-ai]"));
  }
  function load(q){
    var my = ++seq;
    count.textContent = "搜索中…";
    API.get("/api/demands/page", { reqId: c.reqId, q: q || "", offset: 0, limit: 20, sort: "created" }).then(function(page){
      if(my !== seq) return;
      render(page.items || [], q);
    }).catch(function(){
      if(my !== seq) return;
      lastState = null;
      box.innerHTML = '<div class="search-picker-error">需求加载失败，请重试</div>';
      count.textContent = "加载失败";
    });
  }
  function loadRec(){
    var pick = casePickTarget() || {};
    var reqId = c.reqId || pick.reqId || "";
    var title = String(pick.title || "").trim();
    var my = ++recSeq;
    if(!reqId || title.replace(/[^\p{L}\p{N}]/gu, "").length < 3){
      recState = "ready";
      recItems = [];
      if(UI.popOpen(el) && lastState) render(lastState.list, lastState.q);
      return;
    }
    recState = "loading";
    recItems = [];
    var stepsText = caseStepsBrief(caseStepsView(pick));
    var testData = String(pick.testData || "").trim();
    if(testData) stepsText = (("测试数据：" + testData + "\n").slice(0, 1000) + stepsText).slice(0, 4000);
    var desc = ((String(pick.precondition || "").trim() + "\n") + stepsText).trim().slice(0, 400);
    API.get("/api/demands/link-suggestions", { projectId: reqId, title: title, description: desc }).then(function(res){
      if(my !== recSeq || !UI.popOpen(el)) return;
      recItems = ((res && res.items) || []).filter(function(it){ return it && it.id != null; }).map(function(it){
        return { id: String(it.id), title: it.title || "未命名需求", status: it.status || "", reason: it.reason || "", low: !!it.lowConfidence };
      });
      recItems.forEach(function(it){
        var cur = cache[it.id];
        if(cur){ cur.reason = it.reason; cur.low = it.low; }
        else cache[it.id] = { id:it.id, title:it.title, status:it.status, reason:it.reason, low:it.low };
      });
      recState = "ready";
      if(lastState) render(lastState.list, lastState.q);
    }).catch(function(){
      if(my !== recSeq || !UI.popOpen(el)) return;
      recState = "fail";
      recItems = [];
      if(lastState) render(lastState.list, lastState.q);
    });
  }
  load("");
  loadRec();
  input.addEventListener("input", function(){
    clearSearch.hidden = !input.value;
    clearTimeout(timer);
    var q = input.value.trim();
    timer = setTimeout(function(){ load(q); }, 250);
  });
  clearSearch.addEventListener("click", function(){
    clearTimeout(timer);
    input.value = "";
    clearSearch.hidden = true;
    load("");
    input.focus();
  });
  function applyAiDemandToDetail(caseId, id, title, categoryId){
    if(caseDetailId !== caseId || !caseById(caseId)){
      toast("需求已创建，请打开用例手动关联", "warn");
      return;
    }
    var curCase = caseById(caseId);
    var currentTasks = (casePickTarget().tasks || []).length;
    function apply(){
      if(caseDetailId !== caseId || !caseById(caseId)){
        toast("需求已创建，请打开用例手动关联", "warn");
        return;
      }
      var patch = { demandId: id, demandTitle: title, tasks: [], taskIds: [] };
      if(categoryId){
        patch.moduleId = categoryId;
        loadCaseDetailModules(curCase.reqId);
      }
      if(caseDetailEditing && caseDetailDraft){
        applyCasePick(patch, "");
        toast("已创建并关联需求：「" + title + "」", "fs");
      }else{
        applyCasePick(patch, "已创建并关联需求：「" + title + "」");
      }
    }
    if(currentTasks){
      UI.showConfirm({
        title: "更换关联需求",
        msg: "现有 " + currentTasks + " 个验证工作项可能不属于新需求，保存时会一并移除。",
        okText: "更换并移除",
        cancelText: "取消"
      }).then(function(ok){
        if(ok) apply();
        else toast("需求已创建，未关联当前用例；可在「关联需求」里手动选择", "warn");
      });
    }else{
      apply();
    }
  }
  function startAi(){
    if(aiBusy) return;
    if(!caseWritable(c)){ toast("你对该项目没有写权限，无法新建需求", "warn"); return; }
    var pick = casePickTarget();
    var title = String((pick && pick.title) || "").trim();
    if(!title){ toast("先填写用例标题，再让 AI 起草需求", "warn"); return; }
    var off = caseDemandAiOff();
    if(off){ toast(off, "warn"); return; }
    var reqId = c.reqId, caseId = c.id;
    var stepsText = caseStepsBrief(caseStepsView(pick || {}));
    var testData = String((pick && pick.testData) || "").trim();
    if(testData) stepsText = (("测试数据：" + testData + "\n").slice(0, 1000) + stepsText).slice(0, 4000);
    var my = ++aiSeq;
    aiBusy = true;
    aiError = "";
    if(UI.popOpen(el)) render(lastState ? lastState.list : [], lastState ? lastState.q : "");
    API.post("/api/ai/drafts/demand-from-case", {
      projectId: reqId,
      title: title,
      precondition: String((pick && pick.precondition) || "").trim().slice(0, 2000),
      steps: stepsText,
      hint: String(input.value || "").trim().slice(0, 500)
    }).then(function(res){
      aiBusy = false;
      if(my !== aiSeq || !UI.popOpen(el)) return;
      if(caseDetailId !== caseId){
        aiError = "当前用例已变化，已丢弃这次 AI 草稿，请重新发起";
        render(lastState ? lastState.list : [], lastState ? lastState.q : "");
        return;
      }
      if(!res || !res.title){
        aiError = "AI 没有起草出可用的需求内容，请稍后重试";
        render(lastState ? lastState.list : [], lastState ? lastState.q : "");
        return;
      }
      UI.closeAllPops();
      openCaseAiDemandForm(reqId, res, title, function(id, meta){
        applyAiDemandToDetail(caseId, id, (meta && meta.title) || res.title || title, res.categoryId || "");
      });
    }, function(ex){
      aiBusy = false;
      if(my !== aiSeq || !UI.popOpen(el)) return;
      aiError = (ex && ex.message) || "AI 起草失败，请稍后重试";
      render(lastState ? lastState.list : [], lastState ? lastState.q : "");
    });
  }
  el.addEventListener("click", function(e){
    if(e.target.closest("[data-demand-ai]")){ e.preventDefault(); startAi(); return; }
    if(e.target.closest("[data-clearq]")){
      e.preventDefault();
      clearTimeout(timer);
      input.value = "";
      clearSearch.hidden = true;
      load("");
      input.focus();
      return;
    }
    var b = e.target.closest("[data-pick]");
    if(!b) return;
    var id = b.getAttribute("data-pick") || "";
    var curId = casePickTarget().demandId || "";
    if(id === curId){
      if(!id){ UI.closeAllPops(); return; }
      id = "";
    }
    var picked = id ? cache[id] || null : null;
    var currentTasks = (casePickTarget().tasks || []).length;
    function apply(){
      var patch = { demandId: id || null, demandTitle: picked ? picked.title : "", tasks: [], taskIds: [] };
      if(id && picked && picked.categoryId){
        patch.moduleId = picked.categoryId;
        loadCaseDetailModules(c.reqId);
      }
      applyCasePick(patch, id ? "关联需求已更新" : "已取消关联需求");
    }
    if(id && currentTasks){
      UI.showConfirm({
        title: "更换关联需求",
        msg: "现有 " + currentTasks + " 个验证工作项可能不属于新需求，保存时会一并移除。",
        okText: "更换并移除",
        cancelText: "取消"
      }).then(function(ok){ if(ok) apply(); });
    }else{
      apply();
    }
  });
}
function openCaseTasksPop(anchor, c){
  var target = casePickTarget();
  if(!target.demandId){
    var el = document.createElement("div");
    el.className = "menu case-hint-pop";
    el.innerHTML = '<div class="menu-title">验证工作项</div>'
      + '<p class="case-hint-text">工作项从关联需求下挑选；先关联需求，再回来挂工作项。</p>'
      + '<button class="btn sm primary case-pop-act" type="button" data-go-demand>去关联需求</button>';
    UI.openPop(el, anchor, { width: 280 });
    el.addEventListener("click", function(e){
      if(!e.target.closest("[data-go-demand]")) return;
      UI.closeAllPops();
      openCasePick("demand", anchor);
    });
    return;
  }
  var el = document.createElement("div");
  el.className = "menu case-task-pop";
  el.innerHTML = '<div class="menu-title">验证工作项<span class="case-pop-note">已选 0 项</span></div>'
    + '<div class="case-task-pop-list">' + UI.skeletonRows(3) + '</div>';
  UI.openPop(el, anchor, { width: 340 });
  var seq = ++caseInlinePickSeq;
  var sel = {};
  (target.tasks || []).forEach(function(t){ sel[t.taskId] = t; });
  API.getAllPages("/api/test-cases/task-options", { reqId: c.reqId, demandId: target.demandId }).then(function(rows){
    if(seq !== caseInlinePickSeq) return;
    var list = rows || [];
    var note = el.querySelector(".case-pop-note");
    function syncNote(){
      if(note) note.textContent = "已选 " + Object.keys(sel).length + " 项";
    }
    function render(){
      var box = el.querySelector(".case-task-pop-list");
      if(!list.length){ box.innerHTML = '<div class="menu-empty">该需求下还没有工作项；先在需求详情「拆分为工作项」。</div>'; return; }
      box.innerHTML = list.map(function(t){
        return '<label class="case-task-pick"><input type="checkbox" data-task="' + esc(t.taskId) + '"'
          + (sel[t.taskId] ? " checked" : "") + ' /><span class="case-task-pick-main"><span class="case-task-pick-title">'
          + esc(t.taskTitle || t.taskId) + '</span><span class="case-task-pick-meta">'
          + esc([itemNoText(t.itemNo), typeName(t.itemType), colName(t.boardColumn)].filter(Boolean).join(" · "))
          + '</span></span></label>';
      }).join("");
      syncNote();
    }
    render();
    el.querySelector(".case-task-pop-list").addEventListener("change", function(e){
      var cb = e.target.closest("[data-task]");
      if(!cb) return;
      var id = cb.getAttribute("data-task");
      if(cb.checked){
        var hit = list.filter(function(t){ return t.taskId === id; })[0];
        /* 保留看板列等派生字段：抽屉 chips 的完成态直接读本地数据，不再逐条查 */
        if(hit) sel[id] = {
          taskId: id,
          taskTitle: hit.taskTitle || "",
          itemType: hit.itemType || "",
          boardColumn: hit.boardColumn || "",
          itemNo: hit.itemNo || null
        };
      }else{
        delete sel[id];
      }
      syncNote();
    });
    var foot = document.createElement("div");
    foot.className = "case-pop-foot";
    foot.innerHTML = '<button class="btn" type="button" data-close>取消</button>'
      + '<button class="btn primary" type="button" data-save-tasks>保存</button>';
    el.appendChild(foot);
    foot.addEventListener("click", function(e){
      if(e.target.closest("[data-close]")){ UI.closeAllPops(); return; }
      if(!e.target.closest("[data-save-tasks]")) return;
      var tasks = Object.keys(sel).map(function(id){ return sel[id]; });
      applyCasePick({ tasks: tasks, taskIds: tasks.map(function(t){ return t.taskId; }) }, "验证工作项已更新");
    });
  }).catch(function(){
    if(seq !== caseInlinePickSeq) return;
    el.querySelector(".case-task-pop-list").innerHTML = '<div class="menu-empty">工作项加载失败，请关闭后重试。</div>';
  });
}
/* 分组浮层：成员是引用，增删走分组自己的接口；应用后按差集各发一次请求 */
function applyCaseSetMembership(c, ids){
  var cur = (caseDetailSets.list || []).filter(function(s){ return s.inCase; }).map(function(s){ return s.id; });
  var add = ids.filter(function(id){ return cur.indexOf(id) < 0; });
  var del = cur.filter(function(id){ return ids.indexOf(id) < 0; });
  if(!add.length && !del.length){ UI.closeAllPops(); return; }
  var chain = Promise.resolve();
  add.forEach(function(id){
    chain = chain.then(function(){
      return API.post("/api/case-sets/" + encodeURIComponent(id) + "/members", { ids: [c.id] });
    });
  });
  del.forEach(function(id){
    chain = chain.then(function(){
      return API.post("/api/case-sets/" + encodeURIComponent(id) + "/members/remove", { ids: [c.id] });
    });
  });
  chain.then(function(){
    UI.closeAllPops();
    toast("分组已更新");
    loadCaseDetailSets(c, true);
    /* 左侧分组面板的成员数也要跟着变 */
    if(typeof loadCaseSets === "function") loadCaseSets(true);
  }).catch(function(ex){
    toast(ex.message || "分组更新失败", "bad");
  });
}
function openCaseSetsPop(anchor, c){
  var pending = {};
  function currentList(){
    return caseDetailSets.caseId === c.id ? caseDetailSets.list : [];
  }
  function resetPending(){
    pending = {};
    currentList().forEach(function(s){ if(s.inCase) pending[s.id] = true; });
  }
  resetPending();
  var el = document.createElement("div");
  el.className = "menu case-set-pop";
  function renderRows(){
    var list = currentList();
    var rows = list.length ? list.map(function(s){
      var locked = !s.editable || s.kind === "dynamic";
      var why = s.kind === "dynamic" ? "规则自动收录" : (!s.editable ? "只有创建人可以修改" : "");
      return '<label class="case-task-pick' + (locked ? " is-locked" : "") + '" title="' + esc(why) + '">'
        + '<input type="checkbox" data-set="' + esc(s.id) + '"' + (pending[s.id] ? " checked" : "")
        + (locked ? " disabled" : "") + ' />'
        + '<span class="case-task-pick-main"><span class="case-task-pick-title">' + esc(s.name) + '</span>'
        + '<span class="case-task-pick-meta">' + esc(caseSetScopeLabel(s) + ' · ' + (s.caseCount || 0) + ' 条'
          + (why ? ' · ' + why : '')) + '</span></span></label>';
    }).join("") : (caseDetailSets.loading
      ? '<div class="menu-empty">分组加载中…</div>'
      : '<div class="menu-empty">该项目还没有分组；先在左侧「分组」面板新建。</div>');
    var box = el.querySelector(".case-task-pop-list");
    if(box) box.innerHTML = rows;
    var note = el.querySelector(".case-pop-note");
    if(note) note.textContent = "已选 " + Object.keys(pending).length + " 个";
  }
  el.innerHTML = '<div class="menu-title">分组<span class="case-pop-note"></span></div>'
    + '<div class="case-task-pop-list"></div>'
    + '<div class="case-pop-foot"><button class="btn" type="button" data-set-close>取消</button>'
    + '<button class="btn primary" type="button" data-set-apply>应用</button></div>';
  renderRows();
  UI.openPop(el, anchor, { width: 340 });
  if(caseDetailSets.caseId !== c.id){
    loadCaseDetailSets(c, true).then(function(){ resetPending(); renderRows(); });
  }else if(caseDetailSets.loading){
    caseDetailSets.loading.then(function(){ resetPending(); renderRows(); });
  }
  el.querySelector(".case-task-pop-list").addEventListener("change", function(e){
    var cb = e.target.closest("[data-set]");
    if(!cb || cb.disabled) return;
    var id = cb.getAttribute("data-set");
    if(cb.checked) pending[id] = true;
    else delete pending[id];
    var note = el.querySelector(".case-pop-note");
    if(note) note.textContent = "已选 " + Object.keys(pending).length + " 个";
  });
  el.querySelector(".case-pop-foot").addEventListener("click", function(e){
    if(e.target.closest("[data-set-close]")){ UI.closeAllPops(); return; }
    if(!e.target.closest("[data-set-apply]")) return;
    applyCaseSetMembership(c, Object.keys(pending));
  });
}
var caseInlinePickSeq = 0;

function commitCaseTitleEdit(el){
  if(!el || !el.isContentEditable) return;
  el.contentEditable = "false";
  var c = caseById(caseDetailId);
  if(!c){ renderCaseDetail(); return; }
  var val = (el.textContent || "").replace(/\s+/g, " ").trim();
  if(!val){ el.textContent = c.title || ""; toast("用例标题不能为空", "warn"); return; }
  if(val === c.title){ el.textContent = c.title || ""; return; }
  saveCaseTitle(c, val);
}
function renderStepRows(){
  var rows = editingCase.steps;
  $("tcSteps").innerHTML = rows.length
    ? rows.map(function(s, i){
      return '<div class="tc-step-row">'
        + '<span class="tc-step-no">' + (i + 1) + '</span>'
        + '<textarea rows="1" maxlength="200" placeholder="操作步骤（选填，可先建后补）" aria-label="步骤 ' + (i + 1) + ' 操作">' + esc(s.action) + '</textarea>'
        + '<textarea rows="1" maxlength="500" placeholder="预期结果（选填）" aria-label="步骤 ' + (i + 1) + ' 预期">' + esc(s.expected) + '</textarea>'
        + '<span class="tc-step-acts">'
        + '<button class="icon-btn sm" type="button" data-step-add="' + i + '" title="在下方插入新步骤" aria-label="在步骤 ' + (i + 1) + ' 下方插入新步骤">' + icon("plus", 14) + '</button>'
        + '<button class="icon-btn sm" type="button" data-step-up="' + i + '" title="上移" aria-label="上移步骤 ' + (i + 1) + '"' + (i === 0 ? " disabled" : "") + '>' + icon("up", 14) + '</button>'
        + '<button class="icon-btn sm" type="button" data-step-down="' + i + '" title="下移" aria-label="下移步骤 ' + (i + 1) + '"' + (i === rows.length - 1 ? " disabled" : "") + '>' + icon("down", 14) + '</button>'
        + '<button class="icon-btn sm danger" type="button" data-step-del="' + i + '" title="删除该步骤" aria-label="删除步骤 ' + (i + 1) + '">' + icon("trash", 14) + '</button>'
        + '</span>'
        + '</div>';
    }).join("")
    : '<p class="foot-note">还没有步骤</p>';
  var count = $("caseStepCount");
  if(count) count.textContent = rows.length + " 行";
}
function focusStep(i){
  var row = $("tcSteps").querySelectorAll(".tc-step-row")[i];
  var ta = row && row.querySelector("textarea");
  if(ta) ta.focus();
}
/* 排序后把焦点留在移动行的同向按钮上，可连点/连按；到边界时退回到输入框 */
function focusStepAct(i, sel){
  var row = $("tcSteps").querySelectorAll(".tc-step-row")[i];
  var b = row && row.querySelector(sel);
  if(b && !b.disabled) b.focus();
  else focusStep(i);
}
function applyReadOnly(on){
  ["cTitle", "cPrecondition", "cTestData", "cDemand", "cModule", "cPri", "cTags", "cTaskSearch"].forEach(function(id){ $(id).disabled = on; });
  $("cDemandPicker").disabled = on;
  $("tcSteps").querySelectorAll("textarea").forEach(function(inp){ inp.disabled = on; });
  $("cTaskList").querySelectorAll("input").forEach(function(inp){ inp.disabled = on; });
  $("cPriSeg").querySelectorAll("button").forEach(function(b){ b.disabled = on; });
  $("cCaseTypeSeg").querySelectorAll("button").forEach(function(b){ b.disabled = on; });
  $("cStageSeg").querySelectorAll("button").forEach(function(b){ b.disabled = on; });
  $("tcSteps").querySelectorAll(".tc-step-acts").forEach(function(b){ b.style.display = on ? "none" : ""; });
  $("btnCaseAddStep").style.display = on ? "none" : "";
  $("caseSaveRow").style.display = on ? "none" : "";
  syncDemandTrigger();
  renderModuleTag();
  $("cModuleNew").hidden = !!on;
  if(on){
    $("cModuleInherit").hidden = true;
    $("cDemandClear").hidden = true;
  }
  $("caseEditBody").classList.toggle("is-readonly", !!on);
  $("caseReadonlyHint").hidden = !on;
}
function collectSteps(){
  var rows = [];
  $("tcSteps").querySelectorAll(".tc-step-row").forEach(function(row){
    var tas = row.querySelectorAll("textarea");
    var a = tas[0].value.trim();
    var e = tas[1].value.trim();
    if(!a && !e) return;
    rows.push({ action: a, expected: e });
  });
  return rows;
}
function syncStepsFromDom(){
  if(!editingCase) return;
  editingCase.steps = [];
  $("tcSteps").querySelectorAll(".tc-step-row").forEach(function(row){
    var tas = row.querySelectorAll("textarea");
    editingCase.steps.push({
      action: tas[0].value.trim(),
      expected: (tas[1].value || "").trim()
    });
  });
}
function stepsSnapshot(){
  var rows = [];
  $("tcSteps").querySelectorAll(".tc-step-row").forEach(function(row){
    var tas = row.querySelectorAll("textarea");
    rows.push([tas[0] ? tas[0].value : "", tas[1] ? tas[1].value : ""]);
  });
  return rows;
}
function caseFormSnapshot(){
  return JSON.stringify([$("cTitle").value, $("cModule").value, $("cPri").value,
    $("cDemand").value, Object.keys(caseTaskSel).sort(), $("cPrecondition").value, $("cTestData").value, stepsSnapshot()]);
}
function caseFormDirty(){
  return !!caseFormBaseline && caseFormSnapshot() !== caseFormBaseline;
}
function runFormSnapshot(){
  var files = runKit ? runKit.files().map(function(f){ return f.name + ":" + f.size; }) : [];
  var steps = runStepState ? runStepState.map(function(s){ return s.status + "|" + s.note; }) : [];
  return JSON.stringify([runStatus, $("runNote").value, $("runExecutor").value, $("runEnvironment").value, files, steps,
    $("runDefectSeverity").value, $("runDefectFoundVersion").value, $("runDefectNote").value, $("runDefectCarry").checked]);
}
function runFormDirty(){ return !!runFormBaseline && runFormSnapshot() !== runFormBaseline; }
function defectFormSnapshot(){
  var files = defectKit ? defectKit.files().map(function(f){ return f.name + ":" + f.size; }) : [];
  return JSON.stringify([$("defectTitle") ? $("defectTitle").value : "",
    $("defectSeverity").value, $("defectEnvironment").value,
    $("defectFoundVersion") ? $("defectFoundVersion").value : "", $("defectNote").value,
    $("defectCarry").checked, files, defectOwner ? defectOwner.userId + ":" + defectOwner.source : ""]);
}
function defectFormDirty(){
  return !!defectFormBaseline && defectFormSnapshot() !== defectFormBaseline;
}
function closeCaseDialog(){
  caseFormBaseline = null;
  editingCase = null;
  caseFormReqId = null;
  caseDetailId = null;
  caseDetailRuns = null;
  caseDetailComments = null;
  caseDetailCommentsTotal = 0;
  caseDetailCommentsForbidden = false;
  caseCommentMention = null;
  caseDetailSeq++;
  caseDetailEditing = false;
  caseDetailDraft = null;
  caseInlineEdit = null;
  caseInlineNewStep = null;
  caseDetailSaving = false;
  $("caseDetailView").innerHTML = "";
  UI.closeModal($("dlgCase"));
}
/* X、Esc、遮罩、路由与取消统一走这里；只有真正改过内容才确认 */
function tryCloseCaseDialog(afterClose){
  function finish(){
    closeCaseDialog();
    if(afterClose) afterClose();
  }
  var drawerDirty = caseDetailEditing && caseDraftDirty();
  var formDirty = !$("caseEditBody").hidden && caseFormWritable() && caseFormDirty();
  /* 阅读态就地编辑不阻塞关闭会把刚输入的内容一起丢掉，所以也纳入判断 */
  var inlineDirty = false;
  if(caseInlineEdit){
    var ic = caseById(caseDetailId);
    if(ic){
      if(caseInlineEdit.kind === "step"){
        var st = caseStepsView(ic)[caseInlineEdit.i];
        if(st) inlineDirty = (caseInlineEdit.text || "") !== (caseInlineEdit.k === "action" ? (st.action || "") : (st.expected || ""));
      }else{
        inlineDirty = (caseInlineEdit.text || "") !== (caseInlineEdit.kind === "pre" ? (ic.precondition || "") : (ic.testData || ""));
      }
    }
  }
  if(!drawerDirty && !formDirty && !inlineDirty){ finish(); return; }
  UI.showConfirm({
    title: "放弃未保存的修改？",
    msg: drawerDirty ? "退出编辑后，本次填写的内容不会保存。"
      : inlineDirty ? "正在编辑的内容还没有保存。" : "用例还没有保存，关闭后填写的内容会丢失。",
    okText: "放弃修改",
    cancelText: "继续编辑"
  }).then(function(ok){ if(ok) finish(); });
}
function closeRunDialog(){
  var planId = runPlanId;
  runFormBaseline = null;
  runningCaseId = null;
  runQueue = null;
  runQueueSummary = null;
  runQueueIdx = -1;
  runPlanId = null;
  runAdvancing = false;
  runSavedRun = null;
  runOpenSeq++;
  if(runKit){ runKit.destroy(); runKit = null; }
  UI.closeModal($("dlgCaseRun"));
  /* 计划行内标记：记录完关窗后刷新计划详情，让行结果与统计立即对齐服务端 */
  if(planId && planDetail && planDetail.plan.id === planId) openPlanDetail(planId);
}
function tryCloseRunDialog(afterClose){
  if(caseRunning){ toast("正在保存，请稍候", "warn"); return; }
  function finish(){
    closeRunDialog();
    if(afterClose) afterClose();
  }
  if(!runFormDirty()){ finish(); return; }
  UI.showConfirm({
    title: runSavedRun ? "放弃创建缺陷？" : "放弃本次执行记录？",
    msg: runSavedRun ? "执行结果已保存，关闭后未创建的缺陷填写内容不会保留。" : "已填写的结果或备注不会保存。",
    okText: "放弃",
    cancelText: "继续填写"
  }).then(function(ok){ if(ok) finish(); });
}
function closeDefectDialog(){
  defectFormBaseline = null;
  defectCaseId = null;
  defectRunId = null;
  defectRunRef = null;
  defectDraftSeq++;
  defectPlanId = null;
  defectEvidence = [];
  defectOwner = null;
  defectProjectId = null;
  defectRoster = { pid: null, members: null, pending: null, error: "" };
  defectRec = { seq: defectRec.seq + 1, loading: false, data: null, error: "", expanded: false, ignored: false, adopted: null };
  var recHost = $("defectOwnerRec");
  if(recHost) recHost.innerHTML = "";
  UI.closeAllPops();
  if(defectKit){ defectKit.destroy(); defectKit = null; }
  UI.closeModal($("dlgCaseDefect"));
}
function closeRunsDialog(){
  runsCaseId = null;
  runsDetailRunId = null;
  runsDetailPlanId = null;
  runsCaseTitle = "";
  runsList = [];
  UI.closeModal($("dlgCaseRuns"));
}
function tryCloseDefectDialog(afterClose){
  function finish(){
    closeDefectDialog();
    if(afterClose) afterClose();
  }
  if(!defectFormDirty()){ finish(); return; }
  UI.showConfirm({
    title: "放弃填写的内容？",
    msg: "缺陷还没有创建，填写的严重度与环境不会保存。",
    okText: "放弃",
    cancelText: "继续填写"
  }).then(function(ok){ if(ok) finish(); });
}
function setCaseBusy(btn, busy, label){
  if(!btn) return;
  btn.disabled = !!busy;
  if(busy){
    if(!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = label || "处理中…";
  }else if(btn.dataset.label){
    btn.textContent = btn.dataset.label;
    delete btn.dataset.label;
  }
}
function saveCase(){ submitCase(false); }
function saveCaseAgain(){ submitCase(true); }
/* 用例增删后广播：版本页据此刷新需求覆盖列，不必整页重载 */
function notifyCasesChanged(detail){
  try{ window.dispatchEvent(new CustomEvent("ds:cases-changed", { detail: detail || {} })); }catch(e){ /* 旧浏览器忽略 */ }
}
function submitCase(again){
  if(caseSaving || !caseFormWritable()) return;
  var title = $("cTitle").value.trim();
  if(!title){
    $("fCaseTitle").classList.add("invalid");
    showCaseErrors([{ id: "cTitle", label: "标题：请填写用例标题" }]);
    $("cTitle").focus();
    return;
  }
  $("fCaseTitle").classList.remove("invalid");
  showCaseErrors([]);
  var body = {
    reqId: caseFormReqId,
    title: title,
    precondition: $("cPrecondition").value.trim() || null,
    testData: $("cTestData").value.trim() || null,
    moduleId: $("cModule").value || null,
    priority: $("cPri").value || null,
    caseType: $("cCaseType").value || null,
    stage: $("cStage").value || null,
    tags: parseTagsInput($("cTags").value),
    demandId: $("cDemand").value || null,
    taskIds: Object.keys(caseTaskSel),
    steps: collectSteps()
  };
  var btn = again ? $("btnSaveCaseAgain") : $("btnSaveCase");
  caseSaving = true;
  setCaseBusy(btn, true, "保存中…");
  API.post("/api/test-cases", body).then(function(created){
    caseSaving = false;
    setCaseBusy(btn, false);
    notifyCasesChanged({ reqId: body.reqId, demandId: body.demandId });
    if(again){
      toast("已创建 " + (caseNoText(created) || "用例") + "，接着写下一条");
      resetCaseFormForNext();
      loadCases();
      return;
    }
    closeCaseDialog();
    toast("用例已创建");
    loadCases();
  }).catch(function(ex){
    caseSaving = false;
    setCaseBusy(btn, false);
    toast(ex.message || "保存失败", "bad");
  });
}
/* 再建一条：保留需求 / 分类 / 工作项 / 优先级，只清本条的标题、步骤与更多字段 */
function resetCaseFormForNext(){
  $("cTitle").value = "";
  $("cPrecondition").value = "";
  $("cTestData").value = "";
  $("cTags").value = "";
  $("cCaseType").value = "functional";
  $("cStage").value = "regress";
  renderCaseTypeSeg();
  renderStageSeg();
  editingCase = { id: null, steps: [{ action: "", expected: "" }] };
  renderStepRows();
  applyReadOnly(!caseFormWritable());
  syncCaseFormCtx(null);
  syncCaseTitleMeta();
  syncCaseMore();
  showCaseErrors([]);
  caseFormBaseline = caseFormSnapshot();
  $("cTitle").focus();
}
function removeCase(id){
  var c = caseById(id);
  if(!c) return;
  if(!caseWritable(c)){ toast("当前项目只读，无法删除用例", "warn"); return; }
  if(!window.confirm("删除用例「" + c.title + "」？其执行记录将一并删除。")) return;
  API.del("/api/test-cases/" + encodeURIComponent(id)).then(function(){
    toast("用例已删除");
    notifyCasesChanged({ reqId: c.reqId, demandId: c.demandId });
    loadCasesKeepingScroll();
  }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
}

/* 复制用例：服务端克隆步骤/关联，标题加「（副本）」，复制后落在列表末尾 */
function copyCase(id){
  var c = caseById(id);
  if(c && !caseWritable(c)){ toast("当前项目只读，无法复制用例", "warn"); return; }
  API.post("/api/test-cases/" + encodeURIComponent(id) + "/copy", {}).then(function(created){
    toast("已复制为「" + ((created && created.title) || "新用例") + "」");
    loadCasesKeepingScroll();
  }).catch(function(ex){ toast(ex.message || "复制失败", "bad"); });
}

/* ---------- AI 生成用例 ---------- */

function openAiCaseSource(keepState, preset){
  if(caseScopeAll){ toast("AI 生成用例需要先切到单个项目", "warn"); return; }
  if(!caseReqId){ toast("先在上方选择一个项目，再生成用例", "warn"); if($("tcReq")) $("tcReq").focus(); return; }
  if(!isWritable()){ toast("当前项目只读，无法生成用例", "warn"); return; }
  aiCaseSourceReqId = caseReqId;
  if(!keepState){
    aiCaseSource = preset && preset.source === "file" ? "file"
      : (preset && preset.source === "demand" ? "demand" : "doc");
    var fi = $("aiCaseFileInput");
    if(fi) fi.value = "";
  }
  aiCaseDocs = { reqId: null, list: [], error: null };
  syncAiCaseSource();
  var req = null;
  for(var i = 0; i < rt.reqList.length; i++){
    if(rt.reqList[i].id === caseReqId){ req = rt.reqList[i]; break; }
  }
  $("aiCaseSourceHint").textContent = "当前项目：" + (req ? req.name : caseReqId);
  loadAiCaseDocs(caseReqId);
  var demandsReady = loadAiCaseDemands(caseReqId);
  var focusSel = preset && preset.demandId ? "#aiCaseDemandSel"
    : (aiCaseSource === "file" ? "#aiCaseFileInput" : "#aiCaseDocSel");
  UI.openModal($("dlgAiCaseSource"), focusSel);
  if(preset && preset.demandId){
    demandsReady.then(function(){
      var sel = $("aiCaseDemandSel");
      if(sel && sel.value !== preset.demandId) sel.value = preset.demandId;
    });
  }
}
function syncAiCaseSource(){
  document.querySelectorAll("#aiCaseSourceSeg [data-ai-src]").forEach(function(b){
    var on = b.dataset.aiSrc === aiCaseSource;
    b.classList.toggle("primary", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  $("aiCaseDocField").hidden = aiCaseSource !== "doc";
  $("aiCaseDemandField").hidden = aiCaseSource !== "demand";
  var fileField = $("aiCaseFileField");
  if(fileField) fileField.hidden = aiCaseSource !== "file";
  var go = $("btnAiCaseGenerate");
  if(go) go.textContent = aiCaseSource === "file" ? "解析文件生成草稿" : "生成用例草稿";
}
function loadAiCaseDocs(reqId){
  aiCaseDocs = { reqId: reqId, list: [], error: null };
  var sel = $("aiCaseDocSel");
  sel.innerHTML = '<option value="">文档加载中…</option>';
  return API.getAllPages("/api/req-docs", { reqId: reqId }).then(function(list){
    if(aiCaseDocs.reqId !== reqId) return;
    aiCaseDocs.list = list || [];
    var opts = ['<option value="">请选择文档</option>'];
    aiCaseDocs.list.forEach(function(d){
      opts.push('<option value="' + esc(d.id) + '">' + esc(d.title) + (d.publishedAt ? "" : "（草稿）") + '</option>');
    });
    sel.innerHTML = opts.join("");
    if(aiCaseDocs.list.length === 1) sel.value = aiCaseDocs.list[0].id;
  }).catch(function(ex){
    if(aiCaseDocs.reqId !== reqId) return;
    aiCaseDocs.error = ex || new Error("文档加载失败");
    sel.innerHTML = '<option value="">文档加载失败，请关闭后重试</option>';
  });
}
function loadAiCaseDemands(reqId){
  var sel = $("aiCaseDemandSel");
  sel.innerHTML = '<option value="">需求加载中…</option>';
  return loadDemandOptions(reqId).then(function(list){
    if(aiCaseSourceReqId !== reqId) return;
    if(list === null){
      sel.innerHTML = '<option value="">需求加载失败，请关闭后重试</option>';
      return;
    }
    var opts = ['<option value="">请选择需求</option>'];
    list.forEach(function(d){
      opts.push('<option value="' + esc(d.id) + '">' + esc(demandPickLabel(d)) + '</option>');
    });
    if(demandOptions.total > list.length){
      opts.push('<option value="" disabled>仅显示前 ' + list.length + ' 条，共 ' + demandOptions.total + ' 条</option>');
    }
    sel.innerHTML = opts.join("");
    if(list.length === 1) sel.value = list[0].id;
  });
}
function generateAiCases(){
  if(aiCaseGenerating) return;
  if(!caseReqId || caseReqId !== aiCaseSourceReqId){
    toast("项目已切换，请重新打开生成入口", "warn");
    return;
  }
  if(aiCaseSource === "file"){ generateAiCasesFromFile(aiCaseSourceReqId); return; }
  var sel = aiCaseSource === "doc" ? $("aiCaseDocSel") : $("aiCaseDemandSel");
  if(!sel.value){
    toast(aiCaseSource === "doc" ? "先选择来源文档" : "先选择来源需求", "warn");
    sel.focus();
    return;
  }
  var sourceId = sel.value;
  var sourceLabel = sel.options[sel.selectedIndex].textContent;
  var reqId = aiCaseSourceReqId;
  var demandId = aiCaseSource === "demand" ? sourceId : "";
  aiCaseGenerating = true;
  UI.closeModal($("dlgAiCaseSource"));
  AIProgress.run({
    title: "AI 生成测试用例",
    desc: "正在读「" + sourceLabel + "」，拆出可执行的用例和步骤…",
    hint: "通常需要 20–60 秒，可以随时取消",
    errorText: aiErrorText,
    request: function(signal){
      return API.postWithSignal("/api/ai/testcases/generate", {
        source: aiCaseSource, sourceId: sourceId
      }, signal);
    },
    onSuccess: function(d){
      aiCaseDrafts = d.cases || [];
      aiCaseApplyReqId = reqId;
      aiCaseDemandId = demandId;
      aiCaseTableMode = d.importMode === "table";
      renderAiCaseResult(d);
      UI.openModal($("dlgAiCaseResult"));
    },
    onCancel: function(){ openAiCaseSource(true); }
  }).then(function(){ aiCaseGenerating = false; });
}
/* 上传表格：按表头直接解析成草稿（不调用模型），大表格也能走确认台 */
function generateAiCasesFromFile(reqId){
  var input = $("aiCaseFileInput");
  var file = input && input.files && input.files[0];
  if(!file){ toast("先选择要导入的表格文件", "warn"); if(input) input.focus(); return; }
  if(!/\.(xlsx|xls|csv)$/i.test(file.name || "")){ toast("只支持 xlsx / xls / csv 表格文件", "warn"); return; }
  if(file.size > 8 * 1024 * 1024){ toast("文件超过 8MB 上限，请拆分后重试", "warn"); return; }
  aiCaseGenerating = true;
  UI.closeModal($("dlgAiCaseSource"));
  AIProgress.run({
    title: "解析表格用例",
    desc: "正在读「" + file.name + "」，按表头解析成用例草稿…",
    hint: "表格越大解析越久，可以随时取消",
    errorText: aiErrorText,
    request: function(signal){
      return readFileBase64(file).then(function(b64){
        return API.postWithSignal("/api/ai/testcases/import-file", {
          reqId: reqId,
          fileName: file.name,
          data: b64
        }, signal);
      });
    },
    onSuccess: function(d){
      aiCaseDrafts = d.cases || [];
      aiCaseApplyReqId = reqId;
      aiCaseDemandId = "";
      aiCaseTableMode = d.importMode === "table";
      renderAiCaseResult(d);
      UI.openModal($("dlgAiCaseResult"));
    },
    onCancel: function(){ openAiCaseSource(true); }
  }).then(function(){ aiCaseGenerating = false; });
}
function aiCasePriOptions(selected){
  var p = String(selected || "P2").toUpperCase();
  return PRIORITIES.map(function(x){
    return '<option value="' + x + '"' + (x === p ? " selected" : "") + '>' + x + ' · ' + esc(priName(x)) + '</option>';
  }).join("");
}
/* 分类联想：目录名 + 老用例实际在用的分类，避免每次手敲出近义新目录 */
function aiCaseModuleNames(){
  var seen = {}, out = [];
  (caseModuleNodes || []).forEach(function(n){
    if(n && n.name && !seen[n.name]){ seen[n.name] = 1; out.push(n.name); }
  });
  (caseModules || []).forEach(function(n){
    if(n && !seen[n]){ seen[n] = 1; out.push(n); }
  });
  return out.sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
}
function renderAiCaseResult(d){
  var isTable = d.importMode === "table";
  $("aiCaseResultTitle").textContent = (isTable ? "表格导入用例 · " : "AI 生成用例 · ") + (d.sourceTitle || "");
  var mods = aiCaseModuleNames();
  var msg;
  if(isTable){
    msg = "从「" + (d.sourceTitle || "表格") + "」按表头解析出 " + aiCaseDrafts.length + " 条用例草稿";
    if(aiCaseDemandId) msg += "，创建后关联该需求";
    if(d.totalRows) msg += "（数据行 " + d.totalRows + " 行）";
    if(d.headerRow) msg += "，表头在第 " + d.headerRow + " 行";
    if(d.skippedRows) msg += "，跳过 " + d.skippedRows + " 行";
    msg += "。标题、前置条件、优先级、分类、类型、阶段和步骤都能直接改，也能批量设置；没勾的不会导入。";
    if(d.ignoredColumns && d.ignoredColumns.length){
      msg += " 未导入的列：" + d.ignoredColumns.slice(0, 6).join("、")
        + (d.ignoredColumns.length > 6 ? " 等 " + d.ignoredColumns.length + " 列" : "") + "。";
    }
  } else {
    msg = "从「" + (d.sourceTitle || "所选来源") + "」生成 " + aiCaseDrafts.length + " 条草稿"
      + (aiCaseDemandId ? "，创建后关联该需求" : "")
      + "。标题、前置条件、优先级、分类、类型、阶段和步骤都能直接改，也能用一句话让 AI 调整；没勾的不会创建。";
    if(mods.length) msg += " 分类下拉是项目里已有的分类，写新名字会在创建时新建目录。";
    if(d.truncated) msg += " 来源共 " + (d.sourceChars || 0) + " 字，AI 只读取了前 12000 字。";
  }
  var warns = (d.warnings || []).filter(Boolean);
  if(warns.length){
    msg += " 提示：" + warns.slice(0, 3).join("；") + (warns.length > 3 ? " 等 " + warns.length + " 条" : "") + "。";
  }
  $("aiCaseResultMsg").textContent = msg;
  $("aiCaseUsage").textContent = aiUsageText(d.usage);
  if(aiCaseBoard){ aiCaseBoard.destroy(); aiCaseBoard = null; }
  aiCaseBoard = mountDraftBoard({
    kind: "case",
    root: $("aiCaseList"),
    drafts: aiCaseDrafts,
    context: { sourceTitle: d.sourceTitle || "", sourceLabel: isTable ? "表格解析" : "来源", showDemand: false },
    options: { modules: mods },
    onSelectionChange: syncAiCaseFoot
  });
  syncAiCaseFoot(aiCaseBoard ? aiCaseBoard.selectedCount() : 0);
}
/* 底部按钮跟随勾选数：0 条时禁用，避免提交空草稿 */
function syncAiCaseFoot(n){
  var btn = $("dlgAiCaseResultOk");
  if(!btn) return;
  var count = Number(n) || 0;
  btn.disabled = count === 0;
  if(aiCaseApplying) return;
  var verb = aiCaseTableMode ? "导入" : "新建";
  btn.textContent = count ? verb + "选中 " + count + " 条用例" : verb + "选中用例";
}
function collectAiCaseDrafts(){
  if(!aiCaseBoard) return [];
  var picked = [];
  aiCaseBoard.getSelected().forEach(function(it){
    var title = String(it.title || "").trim();
    if(!title) return;
    picked.push({
      title: title,
      precondition: it.precondition || "",
      testData: it.testData || "",
      module: String(it.module || "").trim(),
      priority: it.priority || "P2",
      caseType: it.caseType || "",
      stage: it.stage || "",
      steps: (it.steps || []).map(function(s){ return { action: s.action, expected: s.expected }; }),
      reason: it.reason || "",
      draftIndex: it.index
    });
  });
  return picked;
}
function applyAiCases(){
  if(aiCaseApplying) return;
  var picked = collectAiCaseDrafts();
  if(!picked.length){ toast("至少选一条要创建的用例", "warn"); return; }
  var reqId = aiCaseApplyReqId || caseReqId;
  var btn = $("dlgAiCaseResultOk");
  var verb = aiCaseTableMode ? "导入" : "新建";
  aiCaseApplying = true;
  btn.disabled = true;
  btn.textContent = verb + "中…";
  applyCaseDraftsChunked(reqId, aiCaseDemandId || null, picked, function(done, total){
    if(!aiCaseApplying) return;
    btn.textContent = done < total ? verb + "中 " + done + "/" + total + "…" : "处理中…";
  }).then(function(r){
    aiCaseApplying = false;
    btn.disabled = false;
    btn.textContent = verb + "选中用例";
    UI.closeModal($("dlgAiCaseResult"));
    if(aiCaseBoard){ aiCaseBoard.destroy(); aiCaseBoard = null; }
    var msg = "已创建 " + r.created + " 条用例";
    if(r.skipped) msg += "，跳过 " + r.skipped + " 条同名";
    msg += aiApplyFailText(r.failed, "条");
    toast(msg, r.failed && r.failed.length ? "warn" : "fs");
    if(reqId === caseReqId){
      if(tcMode === "coverage") loadCoverage();
      else loadCases();
    }
  }).catch(function(ex){
    aiCaseApplying = false;
    btn.disabled = false;
    var partial = ex && ex.partial;
    if(partial && partial.created > 0){
      toast("已创建 " + partial.created + " 条，后续批次失败：" + ((ex && ex.message) || "请检查网络后重试"), "warn");
      if(reqId === caseReqId){
        if(tcMode === "coverage") loadCoverage();
        else loadCases();
      }
    } else {
      toast((ex && ex.message) || "新建失败", "bad");
    }
    syncAiCaseFoot(aiCaseBoard ? aiCaseBoard.selectedCount() : 0);
  });
}
/* 助手从上传文件创建的用例：若正停在对应项目的用例列表或覆盖率，就地刷新 */
function reloadCurrentTestCases(reqId){
  if(reqId && caseReqId && reqId !== caseReqId) return;
  if(tcMode === "coverage") loadCoverage();
  else if(tcMode === "cases") loadCases();
}
/* ---------- 执行结果 ---------- */

var RUN_STATUSES = ["passed", "failed", "blocked", "skipped"];
/* opts 可选：{ status 预设结果, planId 计划归属, queue 连续执行队列 [{id,done}] } */
function openRunDialog(id, opts){
  opts = opts || {};
  var c = caseById(id);
  if(c){ mountRunDialog(c, opts); return; }
  /* 计划详情等场景用例列表未加载：按 ID 取完整用例（含执行步骤）再挂载 */
  var seq = ++runOpenSeq;
  API.get("/api/test-cases/" + encodeURIComponent(id)).then(function(view){
    if(seq !== runOpenSeq) return;
    if(!view){ runAdvancing = false; toast("用例不存在或已被删除", "warn"); return; }
    mountRunDialog(view, opts);
  }).catch(function(ex){
    if(seq !== runOpenSeq) return;
    runAdvancing = false;
    toast(ex.message || "用例加载失败", "bad");
  });
}
function mountRunDialog(c, opts){
  opts = opts || {};
  /* 先解除切条防抖：即使下一条无权限被拦下，也不能让弹框卡在不可提交状态 */
  runAdvancing = false;
  if(!c || !canExecuteCase(c.reqId || caseReqId)){ toast("你对该项目没有用例执行权限，无法记录执行结果", "warn"); return; }
  var id = c.id;
  runningCaseId = id;
  runStatus = RUN_STATUSES.indexOf(opts.status) >= 0 ? opts.status : "passed";
  runPlanId = opts.planId || null;
  runQueue = null;
  runQueueIdx = -1;
  if(opts.queue && opts.queue.length){
    for(var qi = 0; qi < opts.queue.length; qi++){
      if(opts.queue[qi].id === id){ runQueue = opts.queue; runQueueIdx = qi; break; }
    }
  }
  runQueueSummary = runQueue ? (opts.summary || { passed: 0, failed: 0, blocked: 0, skipped: 0 }) : null;
  runRoundNo = 0;
  runSavedRun = null;
  if(runKit){ runKit.destroy(); runKit = null; }
  runDefectEnabled = canFileDefect(c.reqId || caseReqId);
  resetRunDefect(c.reqId || caseReqId);
  /* 逐步勾选从「全部通过」起步：快乐路径零点击，只点出问题的步骤 */
  runStepState = (c.steps && c.steps.length)
    ? c.steps.map(function(){ return { status: "passed", note: "" }; })
    : null;
  $("runNote").value = "";
  /* 连续执行同一批用例通常在同一环境：带上一轮填写的值，仍可改 */
  $("runEnvironment").value = runEnvSession || "";
  fillRunExecutor();
  var no = caseNoText(c);
  $("runFormTitle").textContent = (c.latestStatus ? "重新执行" : "执行") + " · " + (no ? no + " " : "") + cut(c.title, 20);
  renderRunContext(c, null);
  syncRunSeg();
  runKit = createAttachKit({
    mount: $("runKitMount"),
    paste: true,
    pasteTarget: $("dlgCaseRun"),
    label: "选择证据文件",
    onChange: function(){ syncRunSeg(); }
  });
  runFormBaseline = null;
  UI.openModal($("dlgCaseRun"), "#segCaseRun [data-run-status]");
  renderRunQueueHint();
  /* 上一轮结果与环境、累计轮次：打开后异步补齐，不阻塞填写 */
  API.get("/api/test-cases/" + encodeURIComponent(id) + "/runs", { limit: 1 }).then(function(page){
    if(runningCaseId !== id) return;
    var items = (page && page.items) || [];
    runRoundNo = ((page && page.total) || 0) + 1;
    var last = items[0] || null;
    if(last && last.environment && !$("runEnvironment").value) $("runEnvironment").value = last.environment;
    renderRunContext(c, last);
    runFormBaseline = runFormSnapshot();
  }).catch(function(){
    if(runningCaseId === id){
      renderRunContext(c, null);
      runFormBaseline = runFormSnapshot();
    }
  });
}
/* 连续执行：从当前位往后找第一条还没执行过的用例；-1 表示没有下一条 */
function runNextPendingIndex(){
  if(!runQueue) return -1;
  for(var i = runQueueIdx + 1; i < runQueue.length; i++) if(!runQueue[i].done) return i;
  return -1;
}
function renderRunQueueHint(){
  var hint = $("runQueueHint"), next = $("btnDoRunNext");
  if(!hint || !next) return;
  if(runSavedRun){ hint.hidden = true; next.hidden = true; return; }
  if(!runQueue){ hint.hidden = true; next.hidden = true; return; }
  var remaining = 0;
  runQueue.forEach(function(q){ if(!q.done) remaining++; });
  var anomalies = runQueueSummary ? (runQueueSummary.failed + runQueueSummary.blocked) : 0;
  hint.hidden = false;
  hint.textContent = "连续执行 · 第 " + (runQueueIdx + 1) + "/" + runQueue.length + " 条 · 待处理 " + remaining + " 条"
    + (anomalies ? " · 异常 " + anomalies : "");
  var nidx = runNextPendingIndex();
  next.hidden = false;
  next.disabled = false;
  next.textContent = nidx < 0 ? "保存并结束" : "保存并下一条";
  next.title = nidx < 0 ? "记录后显示本轮连续执行摘要" : "记录后自动打开下一条未执行用例";
}
/* 列表连续执行队列：按当前渲染顺序，已执行过的标记 done，连续执行时默认跳过。
   全部项目概览下列表按项目分段，「下一条」只在同一项目内推进，避免队列跨项目没有边界 */
function buildListRunQueue(caseId){
  var host = $("tcList");
  if(!host) return null;
  var base = caseById(caseId || caseDetailId) || caseById(caseDetailId);
  var baseReq = base && base.reqId;
  var rows = Array.prototype.slice.call(host.querySelectorAll("[data-tc-open]"));
  if(baseReq) rows = rows.filter(function(r){
    var cc = caseById(r.dataset.tcOpen);
    return !cc || cc.reqId === baseReq;
  });
  if(!rows.length) return null;
  return rows.map(function(r){
    var id = r.dataset.tcOpen;
    var cc = caseById(id);
    return { id: id, done: !!(cc && cc.latestStatus) };
  });
}
function fillRunExecutor(){
  var sel = $("runExecutor");
  if(!sel) return;
  var me = rt.currentUser || {};
  var members = rt.wsMembersCache || [];
  var opts = members.length
    ? members.map(function(m){
        return '<option value="' + esc(m.userId) + '">' + esc(m.displayName || m.userId) + (m.userId === me.id ? "（我）" : "") + '</option>';
      }).join("")
    : '<option value="' + esc(me.id || "") + '">' + esc(me.displayName || "当前登录人") + '</option>';
  sel.innerHTML = opts;
  sel.value = me.id || "";
  syncExecutorField("runExecutor");
}
function runStepListHTML(steps){
  if(!steps || !steps.length) return '<p class="rc-empty">该用例没有填写执行步骤。</p>';
  return '<ol class="rc-steps rc-steps-run">' + steps.map(function(s, i){
    var st = runStepState && runStepState[i] ? runStepState[i].status : "passed";
    var note = runStepState && runStepState[i] ? (runStepState[i].note || "") : "";
    var seg = ["passed", "failed", "blocked"].map(function(k){
      var ic = k === "passed" ? icon("check", 12) : k === "failed" ? icon("close", 12) : icon("ban", 12);
      return '<button type="button" class="rs-rs' + (st === k ? " on-" + k : "") + '" data-run-step="' + i
        + '" data-run-step-st="' + k + '" title="标记为' + STATUS_LABEL[k] + '" aria-label="第 ' + (i + 1) + ' 步标记为' + STATUS_LABEL[k] + '"'
        + (st === k ? ' aria-pressed="true"' : "") + '>' + ic + '</button>';
    }).join("");
    var noteRow = st === "failed"
      ? '<input class="rs-note" type="text" maxlength="200" data-run-step-note="' + i
        + '" placeholder="这一步实际发生了什么？（留空按预期不符汇总）" value="' + esc(note) + '" />'
      : "";
    return '<li class="rs-' + st + '"><span class="rs-body"><span class="rc-act">' + esc(s.action || "") + '</span>'
      + (s.expected ? '<span class="rc-exp">预期：' + esc(s.expected) + '</span>' : "") + '</span>'
      + '<span class="rs-seg">' + seg + '</span>'
      + (noteRow ? '<span class="rs-note-wrap">' + noteRow + '</span>' : "")
      + '</li>';
  }).join("") + '</ol>';
}
/* 步骤状态 → 总结果：有失败→失败，无失败有阻塞→阻塞，全通过→通过。逐步勾选优先于手工 seg */
function deriveRunStatusFromSteps(){
  if(!runStepState) return null;
  var hasFailed = false, hasBlocked = false;
  runStepState.forEach(function(s){
    if(s.status === "failed") hasFailed = true;
    else if(s.status === "blocked") hasBlocked = true;
  });
  return hasFailed ? "failed" : hasBlocked ? "blocked" : "passed";
}
function syncRunStepsUI(){
  var box = $("runContext");
  if(!box || !runningCaseId) return;
  var c = caseById(runningCaseId);
  var block = box.querySelector(".rc-steps-block");
  if(block) block.innerHTML = '<h4>执行步骤 <button type="button" class="link-btn rs-reset" data-run-step-reset>全部重置为通过</button></h4>'
    + runStepListHTML(c ? c.steps : null);
  var derived = deriveRunStatusFromSteps();
  if(derived){ runStatus = derived; syncRunSeg(); }
}
function renderRunContext(c, last){
  var box = $("runContext");
  if(!box || !c) return;
  var retestHint = "";
  if(c.latestBugResolved && c.latestStatus === "failed" && c.latestBugTaskId && latestRunUsesBug(c)){
    retestHint = '<div class="tc-run-retest">' + icon("refresh", 14)
      + '<span>关联缺陷「' + esc(cut(c.latestBugTaskTitle || c.latestBugTaskId, 24)) + '」已修复关闭，本轮执行用于复测确认。</span>'
      + '<button type="button" data-run-bug="' + esc(c.latestBugTaskId) + '">查看缺陷</button></div>';
  }
  var head = '<div class="rc-head">' + statusBadgeHTML(c.latestStatus)
    + '<span class="rc-round">' + (runRoundNo > 1 ? "本次为第 " + runRoundNo + " 轮执行" : "首次执行") + '</span></div>';
  var facts = [];
  if(c.createdBy) facts.push("创建人：" + esc(c.createdBy));
  if(c.module) facts.push("分类：" + esc(c.module));
  if(c.priority) facts.push("优先级：" + esc(c.priority));
  var prev = "";
  if(last){
    prev = '<div class="rc-prev"><span class="rc-prev-t">上一轮</span>' + statusBadgeHTML(last.status)
      + '<span class="rc-prev-by">' + esc(last.executedBy || "—") + " · " + esc(fmtTs(last.createdAt) || "—") + '</span>'
      + (last.environment ? '<span class="rc-prev-env">' + esc(cut(last.environment, 30)) + '</span>' : "")
      + (last.note ? '<p class="rc-prev-note">' + esc(cut(last.note, 80)) + '</p>' : "")
      + '</div>';
  }
  box.innerHTML = retestHint + head
    + (facts.length ? '<p class="rc-facts">' + facts.join(" · ") + '</p>' : "")
    + prev
    + (c.precondition ? '<div class="rc-block"><h4>前置条件</h4><p>' + esc(c.precondition) + '</p></div>' : "")
    + (c.testData ? '<div class="rc-block"><h4>测试数据</h4><p>' + esc(c.testData) + '</p></div>' : "")
    + '<div class="rc-block rc-steps-block"><h4>执行步骤 <button type="button" class="link-btn rs-reset" data-run-step-reset>全部重置为通过</button></h4>' + runStepListHTML(c.steps) + '</div>';
}
function resetRunDefect(reqId){
  $("runNote").disabled = false;
  $("runEnvironment").disabled = false;
  $("runExecutor").disabled = false;
  syncExecutorField("runExecutor");
  document.querySelectorAll("#segCaseRun [data-run-status], #runContext .rs-rs, #runContext .rs-reset, #runContext .rs-note, #runKitMount input").forEach(function(el){ el.disabled = false; });
  $("runDefectNotice").hidden = true;
  $("runDefectSection").hidden = true;
  $("runDefectSeverity").value = "";
  $("runDefectNote").value = "";
  $("runDefectCarry").checked = true;
  $("runDefectEvCount").textContent = "";
  $("fRunDefectSeverity").classList.remove("invalid");
  var pref = defectPreferredVersion(reqId);
  primeDefectVersion($("runDefectFoundVersion"), pref);
  loadDefectVersions(reqId, $("runDefectFoundVersion"), pref.id);
}
/* 从计划发起执行时，失败转缺陷默认带出该计划版本；跨项目用例的项目不一致时不带，避免后端校验失败 */
function defectPreferredVersion(reqId){
  var p = planDetail && planDetail.plan;
  if(!p || !p.versionId) return { id:"", name:"" };
  if(reqId && p.reqId && p.reqId !== reqId) return { id:"", name:"" };
  return { id:p.versionId, name:p.versionName || p.versionId };
}
function primeDefectVersion(select, pref){
  if(!select) return;
  select.innerHTML = '<option value="">不指定</option>'
    + (pref && pref.id ? '<option value="' + esc(pref.id) + '">' + esc(pref.name) + '</option>' : "");
  select.value = pref && pref.id ? pref.id : "";
}
function loadDefectVersions(reqId, select, preferredId){
  if(!select) return;
  select.dataset.reqId = reqId || "";
  select.innerHTML = '<option value="">不指定</option>';
  API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(vs){
    if(select.dataset.reqId !== (reqId || "")) return;
    select.innerHTML = '<option value="">不指定</option>' + (vs || []).map(function(v){
      return '<option value="' + esc(v.id) + '">' + esc(v.name || v.id) + '</option>';
    }).join("");
    if(preferredId && Array.prototype.some.call(select.options, function(o){ return o.value === preferredId; })){
      select.value = preferredId;
    }
  }).catch(function(){ /* 版本加载失败不阻塞转缺陷 */ });
}
function syncRunSeg(){
  document.querySelectorAll("#segCaseRun [data-run-status]").forEach(function(b){
    var on = b.dataset.runStatus === runStatus;
    b.classList.toggle("primary", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  var failed = runStatus === "failed";
  $("runDefectSection").hidden = !failed || !runDefectEnabled;
  $("runDefectNotice").hidden = !runSavedRun;
  $("btnDoRunOnly").hidden = !failed || !runDefectEnabled || !!runSavedRun;
  $("btnDoRun").textContent = runSavedRun ? "重试创建缺陷" : failed && runDefectEnabled ? "记录并转缺陷" : failed ? "记录失败" : "记录";
  $("runDefectCarry").disabled = !failed || !runDefectEnabled;
  var files = runKit ? runKit.files() : [];
  $("runDefectEvCount").textContent = files.length ? "（已选择 " + files.length + " 个文件）" : "（本轮没有证据文件）";
}
function doRun(advance, onlyRecord){
  if(caseRunning || runAdvancing || !runningCaseId) return;
  if(runSavedRun){ submitRunDefect(advance); return; }
  var caseId = runningCaseId;
  var fromPlan = runPlanId;
  var files = runKit ? runKit.files() : [];
  var wantDefect = runStatus === "failed" && runDefectEnabled && !onlyRecord;
  if(wantDefect && !$("runDefectSeverity").value){
    $("fRunDefectSeverity").classList.add("invalid");
    toast("缺陷必须选择严重度，或点「仅记录失败」", "warn");
    return;
  }
  /* 逐步勾选：备注留空且有失败步骤时按「第 N 步」自动汇总，缺陷与历史都能直接定位。
     只有真的标记了非通过步骤才提交逐步结果：全通过时以手工 seg 为准（整例崩溃等非步骤性失败可手选失败） */
  var noteText = $("runNote").value.trim();
  var stepResults = null;
  if(runStepState && runStepState.some(function(s){ return s.status !== "passed"; })){
    stepResults = runStepState.map(function(s, i){
      return { idx: i + 1, status: s.status, note: s.note.trim() || null };
    });
    if(!noteText){
      var failedLines = [];
      runStepState.forEach(function(s, i){
        if(s.status === "failed"){
          failedLines.push("第 " + (i + 1) + " 步：" + (s.note.trim() || "实际结果与预期不符"));
        }else if(s.status === "blocked"){
          failedLines.push("第 " + (i + 1) + " 步阻塞：" + (s.note.trim() || "未说明原因"));
        }
      });
      if(failedLines.length) noteText = failedLines.join("\n");
    }
  }
  caseRunning = true;
  setCaseBusy($("btnDoRun"), true, files.length ? "记录并上传…" : "记录中…");
  $("btnDoRunOnly").disabled = true;
  renderRunQueueHint();
  var me = rt.currentUser || {};
  var executor = $("runExecutor").value;
  recordEnv($("runEnvironment").value);
  runEnvSession = $("runEnvironment").value.trim();
  API.post("/api/test-cases/" + encodeURIComponent(caseId) + "/runs", {
    status: runStatus,
    note: noteText || null,
    stepResults: stepResults,
    environment: $("runEnvironment").value.trim() || null,
    planId: runPlanId || null,
    executedByUserId: executor && executor !== me.id ? executor : null
  }).then(function(run){
    var recorded = run && run.status ? run.status : runStatus;
    var runId = run && run.id;
    var saved = run || { id: runId, status: recorded };
    if(!runId || !files.length) return { saved: saved, uploaded: 0, failed: 0 };
    var path = "/api/test-cases/" + encodeURIComponent(caseId) + "/runs/" + encodeURIComponent(runId) + "/attachments";
    var uploaded = 0, failed = 0;
    var chain = Promise.resolve();
    files.forEach(function(f){
      chain = chain.then(function(){
        return uploadAttachment(path, f).then(function(){ uploaded++; }, function(){ failed++; });
      });
    });
    return chain.then(function(){ return { saved: saved, uploaded: uploaded, failed: failed }; });
  }).then(function(res){
    var lc = caseById(caseId);
    if(lc) lc.latestStatus = res.saved.status;
    if(runQueue && runQueueIdx >= 0) runQueue[runQueueIdx].done = true;
    if(runQueueSummary && RUN_STATUSES.indexOf(res.saved.status) >= 0) runQueueSummary[res.saved.status]++;
    if(!wantDefect){
      finishRun(res, advance, fromPlan);
      return;
    }
    /* 先记住已保存的执行：转缺陷失败时重试不会再次写执行流水 */
    runSavedRun = res.saved;
    return createRunDefect(caseId, runSavedRun).then(function(){
      finishRun(res, advance, fromPlan, true);
    }).catch(function(ex){
      caseRunning = false;
      setCaseBusy($("btnDoRun"), false);
      $("btnDoRunOnly").disabled = false;
      lockRecordedRun();
      syncRunSeg();
      toast(ex.message || "执行已记录，但缺陷创建失败，请重试", "warn");
      refreshAfterRun(caseId, fromPlan);
    });
  }).catch(function(ex){
    caseRunning = false;
    setCaseBusy($("btnDoRun"), false);
    $("btnDoRunOnly").disabled = false;
    renderRunQueueHint();
    toast(ex.message || "记录失败", "bad");
  });
}
function createRunDefect(caseId, run){
  return API.post("/api/test-cases/" + encodeURIComponent(caseId) + "/defect", {
    runId: run.id,
    severity: $("runDefectSeverity").value,
    environment: run.environment || null,
    foundVersionId: $("runDefectFoundVersion").value || null,
    note: $("runDefectNote").value.trim() || null,
    carryEvidence: $("runDefectCarry").checked
  });
}
function submitRunDefect(advance){
  if(caseRunning || !runSavedRun) return;
  if(!$("runDefectSeverity").value){
    $("fRunDefectSeverity").classList.add("invalid");
    toast("缺陷必须选择严重度", "warn");
    return;
  }
  var caseId = runningCaseId, fromPlan = runPlanId;
  var res = { saved: runSavedRun, uploaded: 0, failed: 0 };
  caseRunning = true;
  setCaseBusy($("btnDoRun"), true, "创建缺陷中…");
  createRunDefect(caseId, runSavedRun).then(function(){
    finishRun(res, advance, fromPlan, true);
  }).catch(function(ex){
    caseRunning = false;
    setCaseBusy($("btnDoRun"), false);
    toast(ex.message || "缺陷创建失败，请重试", "bad");
  });
}
function lockRecordedRun(){
  $("runNote").disabled = true;
  $("runEnvironment").disabled = true;
  $("runExecutor").disabled = true;
  syncExecutorField("runExecutor");
  document.querySelectorAll("#segCaseRun [data-run-status], #runContext .rs-rs, #runContext .rs-reset, #runContext .rs-note, #runKitMount input").forEach(function(el){ el.disabled = true; });
}
function finishRun(res, advance, fromPlan, defectCreated){
  var caseId = runningCaseId;
  caseRunning = false;
  setCaseBusy($("btnDoRun"), false);
  /* 连续执行：本条已记录后，后面还有未执行的就原地切到下一条，不关弹框 */
  if(advance){
    var nidx = runNextPendingIndex();
    if(nidx >= 0){
      runAdvancing = true;
      openRunDialog(runQueue[nidx].id, { queue: runQueue, planId: runPlanId, summary: runQueueSummary });
      return;
    }
  }
  var finishedQueue = advance ? runQueue : null;
  var finishedSummary = advance ? runQueueSummary : null;
  closeRunDialog();
  var msg = defectCreated ? "执行结果与缺陷已记录" : res.saved.status === "failed" ? "已记录失败" : "执行结果已记录";
  if(res.uploaded) msg += "，已上传 " + res.uploaded + " 个证据";
  if(res.failed) msg += "，" + res.failed + " 个证据上传失败（可在「记录」里补传）";
  toast(msg, res.failed ? "warn" : "fs");
  refreshAfterRun(caseId, fromPlan);
  if(finishedQueue && finishedSummary) showRunQueueSummary(finishedQueue, finishedSummary, fromPlan);
}
function refreshAfterRun(caseId, fromPlan){
  if(fromPlan) return;
  loadCasesKeepingScroll().then(function(){
    if(caseDetailId === caseId){
      renderCaseDetail();
      loadCaseDetailRuns(caseId);
    }
  });
}
function showRunQueueSummary(queue, summary, planId){
  var unexecuted = queue.filter(function(q){ return !q.done; }).length;
  var anomalies = (summary.failed || 0) + (summary.blocked || 0);
  runSummaryPlanId = planId || null;
  $("runSummaryTitle").textContent = anomalies ? "连续执行结束，仍有异常待处理" : "连续执行已结束";
  $("runSummarySub").textContent = "失败与阻塞没有中断队列。以下只统计本次连续执行；未执行项仍保留在队列中。";
  $("runSummaryMetrics").innerHTML = [
    ["passed", "通过", summary.passed || 0],
    ["failed", "失败", summary.failed || 0],
    ["blocked", "阻塞", summary.blocked || 0],
    ["skipped", "跳过", summary.skipped || 0],
    ["none", "未执行", unexecuted]
  ].map(function(m){
    return '<span class="run-summary-metric ' + m[0] + '"><b>' + m[2] + '</b><span>' + m[1] + '</span></span>';
  }).join("");
  $("btnRunSummaryFailures").hidden = !(planId && anomalies);
  UI.openModal($("dlgRunSummary"));
}
function closeRunSummary(){
  runSummaryPlanId = null;
  UI.closeModal($("dlgRunSummary"));
}

/* ---------- 失败转缺陷 ---------- */

function openDefectDialog(id, run){
  var c = caseById(id);
  function withCase(cc){
    if(!cc || !canFileDefect(cc.reqId || caseReqId)){ toast("你对该项目没有提交缺陷权限，无法新建缺陷", "warn"); return; }
    function mountLoaded(selected){
      if(!selected || selected.status !== "failed"){ toast("该执行记录不是失败状态，不能转缺陷", "warn"); return; }
      if(selected.bugTaskId){ openTaskById(selected.bugTaskId); return; }
      mountDefectDialog(cc, selected);
    }
    if(run && run.id && !run.attachments){
      API.get("/api/test-cases/" + encodeURIComponent(id) + "/runs/" + encodeURIComponent(run.id))
        .then(mountLoaded).catch(function(ex){ toast(ex.message || "执行记录加载失败", "bad"); });
      return;
    }
    if(run && run.id){ mountLoaded(run); return; }
    API.get("/api/test-cases/" + encodeURIComponent(id) + "/runs", { limit: 1 }).then(function(page){
      var latest = page && page.items && page.items[0];
      mountLoaded(latest);
    }).catch(function(ex){ toast(ex.message || "执行记录加载失败", "bad"); });
  }
  if(c){ withCase(c); return; }
  API.get("/api/test-cases/" + encodeURIComponent(id)).then(withCase).catch(function(ex){ toast(ex.message || "用例加载失败", "bad"); });
}
/* 转缺陷默认标题：用例标题 + 失败步骤动作（其次环境、执行时间），避免同一用例多次失败同名 */
function defectDefaultTitle(c, run){
  var base = String((c && c.title) || "用例失败");
  var suffix = "";
  var srs = (run && run.stepResults) || [];
  for(var i = 0; i < srs.length; i++){
    if(srs[i].status !== "failed" && srs[i].status !== "blocked") continue;
    var st = (c && c.steps || [])[(srs[i].idx || 1) - 1];
    var act = st && st.action ? cut(st.action, 16) : "";
    suffix = "第 " + srs[i].idx + " 步" + (act ? " " + act : "");
    break;
  }
  if(!suffix && run && run.environment) suffix = String(run.environment);
  if(!suffix && run && run.createdAt) suffix = "执行于 " + (fmtTs(run.createdAt) || "");
  return suffix ? cut(cut(base, 42) + " · " + suffix, 60) : cut(base, 60);
}
function defectRecCand(userId){
  var d = defectRec.data;
  if(!d) return null;
  var id = String(userId || "");
  var list = d.candidates || [];
  for(var i = 0; i < list.length; i++){
    if(String(list[i].userId || "") === id) return list[i];
  }
  return d.recommendation && String(d.recommendation.userId || "") === id ? d.recommendation : null;
}
function defectConf(c){
  return Math.max(0, Math.min(100, Math.round((Number(c && c.confidence) || 0) * 100)));
}
function defectRecSignals(c){
  var sig = (c && c.signals) || [];
  if(sig.length) return sig;
  return c && c.reason ? [c.reason] : [];
}
function paintDefectOwner(){
  var btn = $("defectOwnerBtn");
  if(!btn) return;
  var o = defectOwner;
  var chev = '<span class="ob-chev" aria-hidden="true">' + icon("caretDown", 12) + '</span>';
  if(!o){
    btn.innerHTML = '<span class="avatar none" aria-hidden="true">—</span>'
      + '<span class="ob-empty">待领取（不指定）</span>'
      + '<span class="tag tag-warning">待领取</span><span class="sp"></span>' + chev;
    btn.setAttribute("aria-label", "负责人：待领取，点击修改");
    return;
  }
  var role = o.roleLabel || "";
  btn.innerHTML = avatarHTML(o.name || "?", o.source === "ai" ? "ai" : "")
    + '<span class="ob-name">' + esc(o.name || "") + '</span>'
    + (o.source === "ai" ? '<span class="tag tag-plum">AI 推荐</span>' : "")
    + (role ? '<span class="ob-sub">' + esc(role) + '</span>' : "")
    + '<span class="sp"></span>' + chev;
  btn.setAttribute("aria-label", "负责人：" + (o.name || "") + "，点击修改");
}
function renderDefectRec(){
  var host = $("defectOwnerRec");
  if(!host) return;
  var d = defectRec.data;
  var rec = d && d.recommendation ? d.recommendation : null;
  if(defectRec.loading && !d){
    host.hidden = false;
    host.innerHTML = '<div class="rec" role="status"><div class="rec-h"><span class="spark">' + icon("ai", 14) + '</span>'
      + '<b>AI 推荐负责人</b><span class="note">正在按关联性查找候选人…</span></div>'
      + '<div class="rec-body"><div class="rec-skel"><span class="skel-av"></span>'
      + '<div class="skel-col"><span class="skel w60"></span><span class="skel w40"></span></div></div></div></div>';
    return;
  }
  if(!d || !rec || !(d.candidates || []).length){
    host.hidden = true;
    host.innerHTML = "";
    return;
  }
  host.hidden = false;
  var meName = (rt.currentUser && (rt.currentUser.displayName || rt.currentUser.username)) || "";
  if(defectRec.ignored && !defectOwner){
    host.innerHTML = '<div class="rec"><div class="rec-ignored"><span>已忽略推荐负责人，保持待领取</span><span class="sp"></span>'
      + '<button class="link-btn" type="button" data-rec-act="restore">恢复推荐</button></div></div>';
    return;
  }
  if(defectOwner && defectOwner.source === "ai" && defectRec.adopted){
    host.innerHTML = '<div class="rec"><div class="rec-done"><span class="ok-ico">' + icon("check", 11) + '</span>'
      + '<span>已采用推荐负责人：<b>' + esc(defectOwner.name) + '</b>（' + esc(defectOwner.sourceLabel || "规则推荐") + ' · 置信度 ' + defectOwner.confidence + '%）</span>'
      + '<span class="sp"></span><button class="btn xs ghost" type="button" data-rec-act="undo">撤销</button></div>'
      + '<div class="rec-note2">新建缺陷时写入负责人；测试负责人仍是转出人' + (meName ? '（' + esc(meName) + '）' : '') + '。不采纳可撤销后保持「待领取」。</div></div>';
    return;
  }
  var canAct = !!d.canAssign;
  var roReason = d.readonlyReason || "你对该项目只有查看权限，不能指派负责人";
  var degraded = !!d.degraded;
  var headNote = degraded ? (d.degradedReason || "模型暂不可用，已按规则推荐") : "按关联性推荐 · 只提示不自动指派";
  var recLow = !!rec.lowConfidence;
  var recSignals = defectRecSignals(rec);
  var head = '<div class="rec-h">'
    + '<span class="spark">' + icon("ai", 14) + '</span><b>AI 推荐负责人</b>'
    + '<span class="note">' + esc(headNote) + '</span><span class="sp"></span>'
    + (defectRec.expanded
      ? '<button class="btn xs ghost" type="button" data-rec-act="collapse">收起</button>'
      : '<button class="btn xs ghost" type="button" data-rec-act="expand">查看 ' + (d.candidates || []).length + ' 位候选 ' + icon("chevronDown", 12) + '</button>')
    + '</div>';
  if(!defectRec.expanded){
    host.innerHTML = '<div class="rec" role="region" aria-label="AI 推荐负责人">' + head
      + '<div class="rec-body"><div class="rec-top">'
      + avatarHTML(rec.name || rec.userId || "?", "rec-av")
      + '<div class="who"><div class="rt-name">' + esc(rec.name || rec.userId || "候选人")
      + '<span class="conf' + (recLow ? " low" : "") + '">' + defectConf(rec) + '%</span>'
      + (rec.roleLabel ? '<span class="tag ghost">' + esc(rec.roleLabel) + '</span>' : "")
      + (degraded ? '<span class="weak-tag">规则推荐</span>' : "")
      + (recLow ? '<span class="weak-tag">建议核对</span>' : "") + '</div>'
      + '<div class="rt-sub">推荐依据：' + esc(recSignals[0] || rec.reason || "暂无说明") + '</div></div>'
      + '<div class="rec-acts">'
      + '<button class="btn sm primary" type="button" data-rec-act="adopt" data-rec-id="' + esc(rec.userId) + '"'
      + (!canAct ? ' disabled title="' + esc(roReason) + '"' : '') + '>采用推荐</button>'
      + '<button class="btn sm ghost" type="button" data-rec-act="keep">保持待领取</button>'
      + '</div></div>'
      + (recSignals.length ? '<div class="rec-why">' + recSignals.map(function(w, i){
        return '<span class="why' + (i === 0 ? " ai" : "") + '">' + esc(w) + '</span>';
      }).join("") + '</div>' : "")
      + '<div class="rec-foot">规则信号顺序：<b>关联需求评审人 → 需求创建人 → 同模块近期缺陷指派 → 相似缺陷负责人 → 当前负载</b>；模型只在候选内复核，不编造候选外的人。不采纳则保持「待领取」。</div>'
      + (!canAct ? '<div class="rec-ro">' + icon("alert", 12) + '<span>' + esc(roReason) + '</span></div>' : "")
      + '</div></div>';
    return;
  }
  var topId = String(rec.userId || "");
  var rows = (d.candidates || []).map(function(c){
    var low = !!c.lowConfidence;
    var isTop = String(c.userId || "") === topId;
    var sigs = defectRecSignals(c);
    return '<button class="cand' + (isTop ? " on" : "") + '" type="button" data-rec-act="adopt" data-rec-id="' + esc(c.userId) + '"'
      + (!canAct ? ' disabled title="' + esc(roReason) + '"' : '') + '>'
      + '<span class="tick" aria-hidden="true">' + icon("check", 11) + '</span>'
      + '<span class="cmain"><span class="ctop"><b>' + esc(c.name || c.userId || "") + '</b>'
      + (c.roleLabel ? '<span class="crole">' + esc(c.roleLabel) + '</span>' : "")
      + '<span class="conf' + (low ? " low" : "") + '">' + defectConf(c) + '%</span>'
      + (isTop ? '<span class="tag tag-plum">推荐</span>' : "")
      + (degraded && isTop ? '<span class="weak-tag">规则推荐</span>' : "")
      + (low ? '<span class="weak-tag">建议核对</span>' : "")
      + '</span>'
      + (sigs.length ? '<span class="cwhy">' + sigs.map(function(w){ return '<span class="why">' + esc(w) + '</span>'; }).join("") + '</span>' : "")
      + '</span>'
      + (c.sourceLabel ? '<span class="ctail"><span class="tag ghost">' + esc(c.sourceLabel) + '</span></span>' : "")
      + '</button>';
  }).join("");
  host.innerHTML = '<div class="rec" role="region" aria-label="AI 推荐负责人">' + head
    + '<div class="rec-cands"><div class="cand-list">' + rows + '</div>'
    + '<button class="cand keep" type="button" data-rec-act="keep">'
    + '<span class="ctop">保持待领取（不指定）</span>'
    + '<span class="crole">不指派负责人，进入待领取队列，列表与详情可一键领取</span></button></div>'
    + '<div class="rec-body">'
    + (!canAct ? '<div class="rec-ro">' + icon("alert", 12) + '<span>' + esc(roReason) + '</span></div>' : "")
    + '<div class="rec-foot">依据来自规则：<b>关联需求评审人 → 需求创建人 → 同模块近期缺陷指派 → 相似缺陷负责人 → 当前负载</b>；模型只在候选内复核并调整置信度，不会编造候选外的人；模型不可用时规则候选照常可用。置信度低于 60% 标「建议核对」，默认不选。</div>'
    + '</div></div>';
}
function adoptDefectRec(userId){
  var d = defectRec.data;
  var c = defectRecCand(userId) || (d && d.recommendation);
  if(!d || !c) return;
  if(!d.canAssign){ toast(d.readonlyReason || "你对该项目只有查看权限，不能指派负责人", "warn"); return; }
  defectRec.adopted = c.userId;
  defectRec.ignored = false;
  defectRec.expanded = false;
  defectOwner = {
    userId: c.userId, name: c.name || c.userId, roleLabel: c.roleLabel || "",
    source: "ai", sourceLabel: c.sourceLabel || "规则推荐", confidence: defectConf(c)
  };
  paintDefectOwner();
  renderDefectRec();
}
function keepDefectRecPending(){
  defectRec.adopted = null;
  defectRec.ignored = true;
  defectRec.expanded = false;
  defectOwner = null;
  paintDefectOwner();
  renderDefectRec();
  toast("已保持待领取，可在列表或详情一键领取", "fs");
}
function undoDefectRec(){
  if(!defectRec.adopted && !(defectOwner && defectOwner.source === "ai")) return;
  if(defectOwner && defectOwner.source === "ai") defectOwner = null;
  defectRec.adopted = null;
  paintDefectOwner();
  renderDefectRec();
  toast("已撤销推荐负责人，负责人保持待领取", "fs");
}
function defectRosterShared(){
  return !!(rt.currentWs && rt.currentWs.type === "shared" && defectProjectId);
}
function loadDefectRoster(force){
  var ws = rt.currentWs, pid = defectProjectId;
  if(!ws || ws.type !== "shared" || !pid) return Promise.resolve([]);
  if(!force && defectRoster.pid === pid && defectRoster.members) return Promise.resolve(defectRoster.members);
  if(!force && defectRoster.pid === pid && defectRoster.pending) return defectRoster.pending;
  if(defectRoster.pid !== pid) defectRoster = { pid: pid, members: null, pending: null, error: "", seq: 0 };
  defectRoster.error = "";
  var seq = ++defectRoster.seq;
  var p = loadProjectMembers(ws.id, pid, !!force).then(function(data){
    if(defectRoster.pid !== pid || defectRoster.seq !== seq) return [];
    defectRoster.members = ((data && data.members) || []).filter(function(m){
      return (m.role || "member") !== "viewer" && m.access !== "none";
    });
    defectRoster.pending = null;
    return defectRoster.members;
  }, function(ex){
    if(defectRoster.pid === pid && defectRoster.seq === seq){
      defectRoster.pending = null;
      defectRoster.error = (ex && ex.message) || "成员加载失败";
    }
    throw ex;
  });
  defectRoster.pending = p;
  return p;
}
function defectRosterLoading(){
  return defectRosterShared() && !(defectRoster.pid === defectProjectId && defectRoster.members)
    && !(defectRoster.pid === defectProjectId && defectRoster.error);
}
function defectRosterOptions(){
  if(defectRosterShared()){
    var members = defectRoster.pid === defectProjectId ? defectRoster.members : null;
    return (members || []).map(memberToOption).filter(function(o){ return !!o.id; });
  }
  var me = rt.currentUser;
  if(!me) return [];
  return [{ id: me.id, name: me.displayName || me.username || me.id, role: "", secondary: [], company: "", dept: "" }];
}
var defectOwnerPickerRef = null;
function openDefectOwnerPicker(){
  var btn = $("defectOwnerBtn");
  if(!btn) return;
  var cur = defectOwner ? { id: defectOwner.userId, name: defectOwner.name } : null;
  var pending = defectRosterLoading();
  var rosterErr = defectRoster.pid === defectProjectId ? defectRoster.error : "";
  var ref = null;
  function cfg(loading, error){
    var opts = loading || error ? [] : defectRosterOptions();
    return {
      anchor: btn, title: "负责人", options: opts,
      currentId: cur ? cur.id : "", currentName: cur ? cur.name : "",
      unavailable: (cur && !loading && !error && !opts.some(function(o){ return o.id === cur.id; })) ? { id: cur.id, name: cur.name } : null,
      allowClear: true, clearLabel: "待领取（不指定）",
      emptyText: "暂无可指派成员",
      foot: "负责人只有一个：按谁推进到完成来选，不按岗位选；不选保持待领取，转出人自动设为测试负责人。",
      loading: loading, error: error || "",
      onRetry: function(){
        loadDefectRoster(true).then(function(){
          if(ref && UI.popOpen(ref.el)) ref.refresh({ options: defectRosterOptions(), loading: false, error: "", unavailable: null });
        }).catch(function(ex){
          if(ref && UI.popOpen(ref.el)) ref.refresh({ loading: false, error: (ex && ex.message) || "成员加载失败" });
        });
      },
      onPick: function(o){
        if(!o){
          defectOwner = null;
          defectRec.adopted = null;
          defectRec.ignored = false;
          paintDefectOwner();
          renderDefectRec();
          return;
        }
        defectOwner = {
          userId: o.id, name: o.name, source: "manual",
          roleLabel: [o.role].concat(o.secondary || []).filter(Boolean).join(" / ")
        };
        defectRec.adopted = null;
        defectRec.ignored = false;
        paintDefectOwner();
        renderDefectRec();
      }
    };
  }
  ref = openPeoplePicker(cfg(pending, pending ? "" : rosterErr));
  defectOwnerPickerRef = ref;
  if(ref && pending){
    loadDefectRoster().then(function(){
      if(ref && UI.popOpen(ref.el)) ref.refresh({ options: defectRosterOptions(), loading: false, error: "", unavailable: null });
    }).catch(function(ex){
      if(ref && UI.popOpen(ref.el)) ref.refresh({ loading: false, error: (ex && ex.message) || "成员加载失败" });
    });
  }
}
function loadDefectOwnerRec(){
  if(!defectCaseId) return;
  var seq = ++defectRec.seq;
  defectRec.loading = true;
  defectRec.data = null;
  defectRec.error = "";
  renderDefectRec();
  var title = ($("defectTitle") && $("defectTitle").value.trim()) || "";
  API.get("/api/ai/defects/owner-suggest", { caseId: defectCaseId, title: title }).then(function(data){
    if(seq !== defectRec.seq) return;
    defectRec.loading = false;
    defectRec.data = (data && data.found && data.recommendation && (data.candidates || []).length) ? data : null;
    renderDefectRec();
  }).catch(function(){
    if(seq !== defectRec.seq) return;
    defectRec.loading = false;
    defectRec.data = null;
    renderDefectRec();
  });
}
function mountDefectDialog(c, run){
  var id = c.id;
  defectCaseId = id;
  defectRunId = run.id;
  defectRunRef = run;
  defectOwner = null;
  defectProjectId = c.reqId || caseReqId;
  defectRoster = { pid: defectProjectId, members: null, pending: null, error: "", seq: 0 };
  defectRec = { seq: defectRec.seq + 1, loading: true, data: null, error: "", expanded: false, ignored: false, adopted: null };
  $("caseDefectDesc").textContent = "「" + c.title + "」本次失败将生成一条缺陷工作项：执行步骤、失败备注、执行人与环境自动写入描述。";
  var titleInp = $("defectTitle");
  if(titleInp) titleInp.value = defectDefaultTitle(c, run);
  $("defectSeverity").value = "";
  $("defectEnvironment").value = run.environment || "";
  var fv = $("defectFoundVersion");
  var fpref = defectPreferredVersion(c.reqId || caseReqId);
  primeDefectVersion(fv, fpref);
  $("defectNote").value = "";
  $("defectCarry").checked = true;
  $("fDefectSeverity").classList.remove("invalid");
  defectEvidence = run.attachments || [];
  renderDefectEvidence();
  if(defectKit){ defectKit.destroy(); defectKit = null; }
  defectKit = createAttachKit({
    mount: $("defectAddKitMount"),
    label: "选择补充证据",
    hint: "截图 / 日志 / 文档，新建缺陷后转为该工作项附件",
    compact: true,
    paste: true,
    pasteTarget: $("dlgCaseDefect"),
    onChange: function(){ /* 脏检查快照实时读取 defectKit.files() */ }
  });
  defectFormBaseline = defectFormSnapshot();
  paintDefectOwner();
  renderDefectRec();
  loadDefectRoster().catch(function(){ /* 花名册失败只影响手动选人，不影响 AI 推荐 */ });
  UI.openModal($("dlgCaseDefect"), "select");
  loadDefectOwnerRec();
  mountStage1FailureTriage(id, run);
  /* 「AI 起草」也走 field.form_draft：不可用时置灰并说明原因，额度剩余写进 title */
  aiApplyCapabilities($("dlgCaseDefect"), {
    hasProject: !!(c.reqId || caseReqId),
    canWrite: true,
    titles: { "field.form_draft": "根据用例步骤与本次失败记录起草补充说明；只写入表单，仍需你确认后新建" }
  });
  loadDefectVersions(c.reqId || caseReqId, fv, fpref.id);
}
function mountStage1FailureTriage(caseId, run){
  ensureCss(["css/ai-stage1.css", "css/ai-stage2.css"]).then(function(){
    return import("../core/ai-stage1.js");
  }).then(function(m){
    if(!m || !m.mountFailureTriage) return;
    m.mountFailureTriage({
      dialogEl: $("dlgCaseDefect"),
      caseId: caseId,
      runId: (run && run.id) || "",
      onPrefill: function(pre){
        if(!pre) return;
        var t = $("defectTitle");
        if(t && !String(t.value || "").trim() && pre.title) t.value = String(pre.title).slice(0, 60);
        var sev = $("defectSeverity");
        if(sev && !String(sev.value || "").trim() && pre.severity){
          var has = false;
          Array.prototype.forEach.call(sev.options, function(o){ if(o.value === pre.severity) has = true; });
          if(has) sev.value = pre.severity;
        }
        var env = $("defectEnvironment");
        if(env && !String(env.value || "").trim() && pre.environment) env.value = String(pre.environment).slice(0, 120);
        var fv = $("defectFoundVersion");
        if(fv && !String(fv.value || "").trim() && pre.foundVersionId){
          var hasV = false;
          Array.prototype.forEach.call(fv.options, function(o){ if(o.value === pre.foundVersionId) hasV = true; });
          if(hasV) fv.value = pre.foundVersionId;
        }
        var note = $("defectNote");
        if(note && !String(note.value || "").trim() && pre.note) note.value = String(pre.note).slice(0, 500);
        var carry = $("defectCarry");
        if(carry && !carry.disabled && pre.carryEvidence !== false) carry.checked = true;
        ["defectTitle","defectSeverity","defectEnvironment","defectFoundVersion","defectNote","defectCarry"].forEach(function(id2){
          var el = $(id2);
          if(!el) return;
          try{
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }catch(e){ /* noop */ }
        });
      }
    });
  }).catch(function(){ /* 分诊增强失败不拦截手动填写缺陷 */ });
}
function renderDefectEvidence(){
  var n = defectEvidence.length;
  $("defectEvCount").textContent = n ? "（" + n + " 个，复制为缺陷附件）" : "（本轮没有证据附件）";
  $("defectCarry").disabled = !n;
  if(!n) $("defectCarry").checked = false;
  $("defectEvidenceList").innerHTML = n
    ? defectEvidence.map(function(a){ return attachmentChipHTML(a, {}); }).join("")
    : "";
  syncDefectCarryDim();
}
function syncDefectCarryDim(){
  var box = $("defectEvidenceList");
  if(box) box.classList.toggle("is-muted", !$("defectCarry").checked);
}

/* AI 起草补充说明：只把用例与本次失败记录整理成事实清单发给模型，
   结果落进可编辑的文本框，仍需用户确认后再新建缺陷。 */
function defectDraftBrief(c, run){
  var lines = ["用例：" + caseNoText(c) + " " + (c.title || "")];
  if(c.precondition) lines.push("前置条件：" + cut(c.precondition, 240));
  var steps = c.steps || [];
  if(steps.length){
    lines.push("执行步骤：");
    steps.slice(0, 10).forEach(function(s, i){
      lines.push((i + 1) + ". " + (s.action || "")
        + (s.expected ? "（预期：" + cut(s.expected, 120) + "）" : ""));
    });
    if(steps.length > 10) lines.push("（其余 " + (steps.length - 10) + " 步略）");
  }
  var bad = ((run && run.stepResults) || []).filter(function(sr){
    return sr.status === "failed" || sr.status === "blocked";
  });
  if(bad.length){
    lines.push("未通过步骤：");
    bad.slice(0, 6).forEach(function(sr){
      var idx = sr.idx || 1;
      var st = steps[idx - 1];
      lines.push("第 " + idx + " 步 " + (st && st.action ? cut(st.action, 80) : "")
        + "：" + (sr.status === "blocked" ? "执行受阻" : "实际结果与预期不符")
        + (sr.note ? "（" + cut(sr.note, 100) + "）" : ""));
    });
    if(bad.length > 6) lines.push("（其余 " + (bad.length - 6) + " 个未通过步骤略）");
  }
  if(run && run.note) lines.push("失败备注：" + cut(run.note, 240));
  if(run && run.environment) lines.push("执行环境：" + cut(run.environment, 120));
  return lines.join("\n");
}
function draftDefectNote(){
  var c = defectCaseId ? caseById(defectCaseId) : null;
  var run = defectRunRef;
  var projectId = c && (c.reqId || caseReqId);
  if(!c || !run || !projectId){
    toast("缺少用例或执行记录，暂时无法起草", "warn");
    return;
  }
  var note = $("defectNote");
  if(!note) return;
  if(note.value.trim() && !window.confirm("补充说明已有内容，用 AI 起草替换吗？原内容会被覆盖。")) return;
  var btn = $("btnDefectAiDraft");
  var seq = ++defectDraftSeq;
  var oldText = btn ? btn.textContent : "";
  if(btn){ btn.disabled = true; btn.textContent = "起草中…"; }
  API.post("/api/ai/drafts/form", {
    projectId: projectId,
    entityType: "bug",
    title: ($("defectTitle") && $("defectTitle").value.trim()) || (c.title || "测试用例失败"),
    description: defectDraftBrief(c, run),
    existingDescription: "",
    existingAcceptance: "",
    existingReproSteps: "",
    instruction: "这是测试执行失败后转出的缺陷，问题描述已由系统按执行记录自动生成，只需要补充说明。"
      + "请把 description 写成一段可直接放进「补充说明」的话：概括失败现象、失败步骤与执行环境，"
      + "指出仍需人工确认的影响范围；不要重复完整步骤清单，不要编造未提供的日志、复现频率、版本或负责人，"
      + "不超过 250 字。reproSteps、acceptance、completion 一律返回空字符串。"
  }).then(function(res){
    if(seq !== defectDraftSeq || !document.body.contains(note)) return;
    var text = String((res && res.description) || "").trim() || String((res && res.note) || "").trim();
    if(!text){
      toast("这次没有起草出可用内容，可以补充标题或备注后再试", "warn");
      return;
    }
    note.value = cut(text, 500);
    note.dispatchEvent(new Event("input", { bubbles: true }));
    try{ note.focus(); note.setSelectionRange(note.value.length, note.value.length); }catch(e){ /* noop */ }
    toast("已起草补充说明，确认或修改后再新建缺陷", "fs");
  }).catch(function(ex){
    if(seq !== defectDraftSeq) return;
    toast((ex && ex.message) || "起草失败，请稍后重试", "bad");
  }).then(function(){
    if(seq !== defectDraftSeq) return;
    if(btn){ btn.disabled = false; btn.textContent = oldText; }
  });
}
function doDefect(){
  if(caseDefecting || !defectCaseId) return;
  var severity = $("defectSeverity").value;
  if(!severity){
    $("fDefectSeverity").classList.add("invalid");
    toast("缺陷必须选择严重度", "warn");
    return;
  }
  caseDefecting = true;
  setCaseBusy($("btnDoDefect"), true, "新建中…");
  recordEnv($("defectEnvironment").value);
  var extraFiles = defectKit ? defectKit.files().slice() : [];
  var chosenOwner = defectOwner ? {
    name: defectOwner.name, source: defectOwner.source, sourceLabel: defectOwner.sourceLabel || ""
  } : null;
  API.post("/api/test-cases/" + encodeURIComponent(defectCaseId) + "/defect", {
    runId: defectRunId,
    title: ($("defectTitle") && $("defectTitle").value.trim()) || null,
    severity: severity,
    environment: $("defectEnvironment").value.trim() || null,
    foundVersionId: ($("defectFoundVersion") && $("defectFoundVersion").value) || null,
    note: $("defectNote").value.trim() || null,
    carryEvidence: $("defectCarry").checked,
    ownerUserId: defectOwner ? defectOwner.userId : null
  }).then(function(task){
    var carried = $("defectCarry").checked && defectEvidence.length > 0;
    var sourcePlanId = defectPlanId;
    closeDefectDialog();
    var open = function(){
      caseDefecting = false;
      setCaseBusy($("btnDoDefect"), false);
      var ownerMsg = chosenOwner
        ? ("负责人 " + chosenOwner.name + (chosenOwner.source === "ai" ? "（来自 AI 推荐）" : ""))
        : "负责人保持「待领取」（可在缺陷详情或列表一键领取）";
      toast("缺陷已创建，" + ownerMsg + (carried ? "，失败证据已复制到缺陷附件" : ""));
      loadCasesKeepingScroll().then(function(){ if(caseDetailId) renderCaseDetail(); });
      if(sourcePlanId){ closePlanFailureDrawer(); openPlanDetail(sourcePlanId); }
      openTaskById(task.id);
    };
    if(!extraFiles.length){ open(); return; }
    /* 缺陷工作项已建好：补充截图逐张转成该工作项附件，失败不撤销创建结果 */
    setCaseBusy($("btnDoDefect"), true, "上传证据…");
    var path = "/api/tasks/" + encodeURIComponent(task.id) + "/attachments";
    var uploaded = 0, failed = 0;
    var chain = Promise.resolve();
    extraFiles.forEach(function(f){
      chain = chain.then(function(){
        return uploadAttachment(path, f).then(function(){ uploaded++; }, function(){ failed++; });
      });
    });
    chain.then(function(){
      if(failed) toast("有 " + failed + " 个补充证据上传失败，可在缺陷详情里重试", "warn");
      else if(uploaded) toast("已上传 " + uploaded + " 个补充证据", "fs");
      open();
    });
  }).catch(function(ex){
    caseDefecting = false;
    setCaseBusy($("btnDoDefect"), false);
    toast(ex.message || "新建失败", "bad");
  });
}

/* ---------- 测试计划（A2：圈选用例 → 批量执行 → 按版本留痕） ---------- */

var plans = [];
var planSeq = 0;
var PLAN_ALL_BATCH = 8;      /* 全部项目计划每次加载的项目数 */
var planAllShown = 0;        /* 已加载计划的项目数 */
var planAllMore = false;     /* 是否还有未加载项目 */
var planMoreLoading = false;
var planDetail = null;        /* { plan, cases, passRate }，非空 = 正在看计划详情 */
var planDetailSeq = 0;
var planPendingOpen = null;   /* 跨视图跳转（交付报告）待打开的计划：列表加载完后落到详情，避免被 loadPlans 清掉 */
var planSel = {};             /* 详情页批量执行勾选：caseId -> true */
var planListSel = {};         /* 计划列表批量勾选：planId -> true */
var planScopeOpen = {};       /* 需求范围折叠状态：planId -> true，默认只展开摘要与前几条 */
var PLAN_SCOPE_COLLAPSED = 6;
var planBatchStatus = "passed";
var planBatchDraft = null;
var planBatchRetry = null;
var planBatchResultContext = null;
var planResultFilter = "all";  /* 详情页统计 chips：all/none/passed/failed/blocked/skipped，只筛选列表展示 */
var PLAN_RESULT_FILTER_LABEL = { all: "全部", none: "未执行", passed: "通过", failed: "失败", blocked: "阻塞", skipped: "跳过" };
var planFailureFilter = "all";
var planFailureRequiredOnly = false;
var runSummaryPlanId = null;
var editingPlanId = null;
var editingPlanUpdatedAt = null; /* 编辑计划的乐观锁基线：保存时回传，服务端发现已被他人修改返回 409 */
var planFormReqId = null;     /* 当前计划弹窗的所属项目：编辑取计划自身，新增取选定目标 */
var planSaving = false;
var planDialogSeq = 0;
var PLAN_PICK_PAGE_SIZE = 20;
var planPickCases = [];
var planPickSel = {};
var planPickDemand = "";
var planPickQuery = "";
var planPickPage = 0;
var planPickTotal = 0;
var planPickLoading = false;
var planPickSeq = 0;
var planPickTimer = null;
var pickingPlan = false;
var planGroupErrors = {};     /* 全部项目下记录拉取失败的项目，渲染时逐项目提示 */
var planSearch = "";          /* 计划搜索：名称 / 版本 / 备注 / 项目名 */
var planStatus = "all";       /* 计划状态：all / draft / running / done */
var planVersion = "";         /* 计划版本筛选：空=全部；全部项目下从版本库取候选跨项目筛 */
var planVersionName = "";     /* 当前版本筛选的显示名：版本已不在候选里时兜底展示 */
var planVersionCache = {};    /* reqId -> [{id,name}]：切换项目时复用，避免每次展开工具栏都请求 */
var planVersionAll = [];      /* 全部项目候选：/api/versions/options 返回的版本库版本（含集级覆盖版本） */
var planVersionAllKey = "";   /* 候选缓存键：当前可见项目集合；范围变化才重新请求 */
var planVersionAllLoading = false;
var planVersionAllFailed = false; /* 接口不可用（如后端未升级）时回落到按已加载计划归纳 */
var planVersionAllSeq = 0;
var planSearchTimer = null;

var PLAN_STATUS = { draft: ["草稿", "mute"], running: ["执行中", "warn"], done: ["已完成", "ok"] };
function planBadgeHTML(s){
  var it = PLAN_STATUS[s] || PLAN_STATUS.draft;
  return '<span class="mini-tag ' + it[1] + '">' + it[0] + '</span>';
}
function planNextStatus(s){
  return s === "draft" ? "running" : (s === "running" ? "done" : "draft");
}
function planNextLabel(s){
  return s === "draft" ? "开始执行" : (s === "running" ? "标记完成" : "重新打开");
}
function planHasFilter(){ return !!(planSearch || planStatus !== "all" || planVersion); }
/* 全部项目下只加载了部分项目时，筛选要回到全量取数，否则命中会藏在未加载项目里 */
function renderPlansAfterFilter(){
  if(caseScopeAll && planHasFilter() && planAllMore) loadPlans();
  else renderPlans();
}
function filteredPlans(){
  var q = planSearch.trim().toLowerCase();
  return plans.filter(function(p){
    if(planStatus !== "all" && p.status !== planStatus) return false;
    if(planVersion && p.versionId !== planVersion) return false;
    if(q){
      var hay = [p.name, p.versionName, p.note, reqNameOf(p.reqId)].join(" ").toLowerCase();
      if(hay.indexOf(q) === -1) return false;
    }
    return true;
  });
}
function syncPlanBar(){
  var bar = $("tcPlanBar");
  if(!bar) return;
  bar.hidden = tcMode !== "plans" || !!planDetail;
  var s = $("tcPlanSearch");
  if(s){
    s.placeholder = caseScopeAll ? "搜索" + caseScopeName() + "计划…" : "搜索本项目计划…";
    s.title = caseScopeAll ? "在" + caseScopeName() + "中搜索计划名称 / 版本" : "在所选项目内搜索计划名称 / 版本";
    s.setAttribute("aria-label", caseScopeAll ? "在" + caseScopeName() + "中搜索测试计划" : "在所选项目内搜索测试计划");
  }
  var st = $("tcPlanStatus");
  if(st){
    st.value = planStatus;
    UI.markFiltered(st, planStatus === "all");
  }
  /* 只在计划列表可见时取候选，避免其它页签首屏多发一次版本接口 */
  if(tcMode === "plans" && !planDetail) fillPlanVersionFilter();
  var clr = $("tcPlanClearFilter");
  if(clr) clr.hidden = !planHasFilter();
}
/* 兜底：全部项目下按已加载计划归纳版本。接口不可用时沿用，保证筛选不失效 */
function allScopePlanVersions(){
  var seen = {}, byName = {};
  plans.forEach(function(p){
    if(!p.versionId) return;
    var name = p.versionName || p.versionId;
    if(!seen[p.versionId]){
      seen[p.versionId] = { id: p.versionId, name: name, reqId: p.reqId };
      (byName[name] = byName[name] || []).push(p.versionId);
    }
  });
  var list = Object.keys(seen).map(function(id){ return seen[id]; });
  list.sort(function(a, b){
    return String(b.name).localeCompare(String(a.name), "zh-CN") || String(a.id).localeCompare(String(b.id));
  });
  list.forEach(function(v){
    if(byName[v.name].length > 1 && v.reqId){
      v.label = v.name + " · " + reqNameOf(v.reqId);
    }else{
      v.label = v.name;
    }
  });
  return list;
}
/* 版本库候选按名称倒序，重名时补「 · 宿主项目名」区分（同名跨项目才加） */
function allScopeServerVersions(){
  var byName = {};
  planVersionAll.forEach(function(v){
    var name = v.name || v.id;
    (byName[name] = byName[name] || []).push(v);
  });
  var list = planVersionAll.map(function(v){
    var name = v.name || v.id;
    return {
      id: v.id, name: name, reqId: v.reqId,
      label: byName[name].length > 1 && v.reqName ? name + " · " + v.reqName : name
    };
  });
  list.sort(function(a, b){
    return String(b.name).localeCompare(String(a.name), "zh-CN") || String(a.id).localeCompare(String(b.id));
  });
  return list;
}
/* 从版本库取跨项目候选：一次请求覆盖可见项目自己的版本 + 覆盖这些项目的集级版本。
   缓存键是可见项目集合，范围变化才重新请求；进入计划页签时清空以拿到最新版本。 */
function fetchAllScopeVersions(){
  if(!caseScopeAll) return;
  var projectIds = caseScopeVisibleProjects().map(function(r){ return r.id; });
  var key = projectIds.slice().sort().join(",");
  if(!key){
    planVersionAllSeq++;
    planVersionAll = [];
    planVersionAllKey = "";
    planVersionAllLoading = false;
    planVersionAllFailed = false;
    return;
  }
  if(key === planVersionAllKey) return;
  planVersionAllKey = key;
  planVersionAllLoading = true;
  var seq = ++planVersionAllSeq;
  API.getAllPages("/api/versions/options", { reqIds: projectIds.join(",") }).then(function(rows){
    if(seq !== planVersionAllSeq) return;
    planVersionAll = rows || [];
    planVersionAllLoading = false;
    planVersionAllFailed = false;
    refreshPlanVersionOptions();
  }).catch(function(){
    if(seq !== planVersionAllSeq) return;
    planVersionAll = [];
    planVersionAllLoading = false;
    planVersionAllFailed = true;
    refreshPlanVersionOptions();
  });
}
function refreshPlanVersionOptions(){
  var sel = $("tcPlanVersion");
  if(!sel || !caseScopeAll) return;
  var list = planVersionAllFailed ? allScopePlanVersions() : allScopeServerVersions();
  var hint = planVersionAllLoading ? "版本加载中…" : "";
  paintPlanVersionOptions(sel, list, hint);
}
function paintPlanVersionOptions(sel, list, hint){
  var html = '<option value="">版本：全部</option>', found = false;
  if(!planVersion) planVersionName = "";
  (list || []).forEach(function(v){
    if(v.id === planVersion){
      found = true;
      planVersionName = v.name;
    }
    html += '<option value="' + esc(v.id) + '">' + esc(v.label || v.name) + '</option>';
  });
  if(planVersion && !found){
    html += '<option value="' + esc(planVersion) + '">' + esc((planVersionName || "当前筛选版本") + "（不在列表中）") + '</option>';
  }
  if(hint) html += '<option value="" disabled>' + esc(hint) + '</option>';
  sel.innerHTML = html;
  sel.value = planVersion;
  UI.markFiltered(sel, !planVersion);
}
function fillPlanVersionFilter(){
  var sel = $("tcPlanVersion");
  if(!sel) return;
  if(caseScopeAll){
    sel.hidden = false;
    fetchAllScopeVersions();
    refreshPlanVersionOptions();
    return;
  }
  if(!caseReqId){
    sel.hidden = true;
    if(planVersion){ planVersion = ""; planVersionName = ""; }
    return;
  }
  sel.hidden = false;
  function apply(list){
    paintPlanVersionOptions(sel, (list || []).map(function(v){
      return { id: v.id, name: v.name, label: v.name };
    }));
  }
  var cached = planVersionCache[caseReqId];
  if(cached){ apply(cached); return; }
  var req = caseReqId;
  API.getAllPages("/api/versions", { reqId: req, includeCovering: 1 }).then(function(vs){
    planVersionCache[req] = vs || [];
    if(req === caseReqId && !caseScopeAll) apply(vs);
  }).catch(function(){
    if(req === caseReqId && !caseScopeAll) apply([]);
  });
}
function clearPlanFilters(){
  if(planSearchTimer){ clearTimeout(planSearchTimer); planSearchTimer = null; }
  var had = planHasFilter();
  planSearch = "";
  planStatus = "all";
  planVersion = "";
  planVersionName = "";
  var s = $("tcPlanSearch");
  if(s) s.value = "";
  syncPlanBar();
  renderPlans();
  if(had) toast("已清空计划筛选", "fs");
}
function planFilterEmptyHTML(){
  return UI.emptyState({
    icon: "search", title: "没有匹配的测试计划",
    text: "调整搜索关键词、状态或版本筛选，也可以清空筛选后再看。",
    actionLabel: "清空计划筛选"
  });
}
function wirePlanFilterEmpty(){
  var btn = $("tcPlans").querySelector(".empty-state .btn");
  if(btn) btn.addEventListener("click", clearPlanFilters);
}

function loadPlans(){
  render();
  var box = $("tcPlans");
  if(!box) return;
  if(caseScopeAll){ loadPlansAll(++planSeq); return; }
  if(!caseReqId){
    plans = []; planDetail = null;
    box.innerHTML = UI.emptyState({
      icon: "folder", title: "还没有项目",
      text: "先创建项目，测试计划按项目收纳；一个版本或一轮回归建一个计划。"
    });
    return;
  }
  var seq = ++planSeq;
  box.innerHTML = UI.skeletonRows(3);
  API.getAllPages("/api/test-plans", { reqId: caseReqId }).then(function(rows){
    if(seq !== planSeq) return;
    plans = rows || [];
    planDetail = null;
    planDetailSeq++;
    renderPlans();
    if(planPendingOpen){ var pend = planPendingOpen; planPendingOpen = null; openPlanDetail(pend); }
  }).catch(function(ex){
    if(seq !== planSeq) return;
    box.innerHTML = UI.errorState(ex.message || "测试计划加载失败");
  });
}
/* 全部项目：逐项目取计划（每个项目内部仍按服务端顺序），项目加载失败只影响该段。
   项目多时先取前几批，底部「加载更多项目」继续；有筛选时全量取，避免命中藏在未加载项目里 */
function fetchPlanRows(projects){
  return Promise.all(projects.map(function(p){
    return API.getAllPages("/api/test-plans", { reqId: p.id }).then(function(rows){
      return { reqId: p.id, name: p.name, rows: rows || [], error: false };
    }).catch(function(){
      return { reqId: p.id, name: p.name, rows: [], error: true };
    });
  })).then(function(rs){
    var list = [], errors = {};
    rs.forEach(function(g){
      if(g.error){ errors[g.reqId] = true; return; }
      g.rows.forEach(function(p){ list.push(p); });
    });
    return { list: list, errors: errors };
  });
}
function fetchPlansScoped(){
  var all = caseScopeVisibleProjects();
  var filtered = planHasFilter();
  var projects = filtered ? all : all.slice(0, Math.max(PLAN_ALL_BATCH, planAllShown || 0));
  return fetchPlanRows(projects).then(function(r){
    if(filtered){
      planAllMore = false;
    }else{
      planAllShown = projects.length;
      planAllMore = all.length > projects.length;
    }
    return r;
  });
}
/* 取下一批项目的计划并追加到当前列表：手动「加载更多项目」与空批次自动续载共用 */
function loadNextPlanBatch(seq){
  var all = caseScopeVisibleProjects();
  var from = planAllShown || 0;
  var batch = all.slice(from, from + PLAN_ALL_BATCH);
  if(!batch.length){
    planMoreLoading = false;
    planAllMore = false;
    if(seq === planSeq && caseScopeAll) renderPlans();
    return;
  }
  planMoreLoading = true;
  planAllShown = from + batch.length;
  planAllMore = all.length > planAllShown;
  renderPlans();
  fetchPlanRows(batch).then(function(r){
    planMoreLoading = false;
    if(seq !== planSeq || !caseScopeAll) return;
    var known = {};
    plans.forEach(function(p){ known[p.id] = 1; });
    r.list.forEach(function(p){ if(!known[p.id]){ known[p.id] = 1; plans.push(p); } });
    Object.keys(r.errors).forEach(function(k){ planGroupErrors[k] = true; });
    renderPlans();
    /* 追加的批次仍是空项目且后面还有：继续自动续载，别停在一屏空白 */
    if(!plans.length && planAllMore && !planHasFilter() && !Object.keys(planGroupErrors).length){
      loadNextPlanBatch(seq);
    }
  }).catch(function(){
    planMoreLoading = false;
    if(seq === planSeq && caseScopeAll) renderPlans();
  });
}
function loadPlansAll(seq, quiet){
  var box = $("tcPlans");
  if(!caseScopeVisibleProjects().length){
    plans = []; planDetail = null; planGroupErrors = {};
    planAllMore = false;
    planMoreLoading = false;
    box.innerHTML = UI.emptyState({
      icon: "folder", title: "没有可用项目",
      text: "项目都已归档，暂无测试计划可看。"
    });
    return;
  }
  if(!quiet) box.innerHTML = UI.skeletonRows(3);
  fetchPlansScoped().then(function(r){
    planMoreLoading = false;
    if(seq !== planSeq || !caseScopeAll) return;
    plans = r.list;
    planGroupErrors = r.errors;
    planDetail = null;
    planDetailSeq++;
    renderPlans();
    if(planPendingOpen){
      var pend = planPendingOpen;
      planPendingOpen = null;
      openPlanDetail(pend);
      return;
    }
    /* 已载批次全是空项目时不能停在一屏空白：自动续载下一批，直到出现计划或项目翻完 */
    if(!plans.length && planAllMore && !planHasFilter() && !Object.keys(planGroupErrors).length){
      loadNextPlanBatch(seq);
    }
  }).catch(function(){
    planMoreLoading = false;
  });
}
function loadMorePlansProjects(){
  if(!caseScopeAll || planDetail || planHasFilter() || !planAllMore || planMoreLoading) return;
  loadNextPlanBatch(planSeq);
}
/* 详情里的批量执行、加减用例只刷新了详情；回列表时再取一次，卡片上的通过率与执行数才不会停在旧值 */
var planListSeq = 0;
function refreshPlansQuiet(){
  if(caseScopeAll){
    var seqAll = ++planListSeq;
    return fetchPlansScoped().then(function(r){
      if(seqAll !== planListSeq || planDetail || !caseScopeAll) return;
      plans = r.list;
      planGroupErrors = r.errors;
      renderPlans();
    }).catch(function(){ /* 拉取失败保留当前列表 */ });
  }
  if(!caseReqId) return Promise.resolve();
  var seq = ++planListSeq;
  return API.getAllPages("/api/test-plans", { reqId: caseReqId }).then(function(rows){
    if(seq !== planListSeq || planDetail || caseScopeAll) return;
    plans = rows || [];
    renderPlans();
  }).catch(function(){ /* 拉取失败保留当前列表 */ });
}
function planRowHTML(p){
  var pct = p.caseCount ? Math.round((p.executedCount || 0) * 100 / p.caseCount) : 0;
  var meta = [];
  if(p.versionName) meta.push("版本：" + p.versionName);
  if(p.plannedStart || p.plannedEnd) meta.push((p.plannedStart || "—") + " → " + (p.plannedEnd || "—"));
  meta.push("用例 " + (p.caseCount || 0) + " · 已执行 " + (p.executedCount || 0));
  if(p.executorName) meta.push("执行人：" + p.executorName);
  if(p.createdBy) meta.push(p.createdBy + " · " + (fmtTs(p.createdAt) || ""));
  /* 全部项目下每行可能来自不同项目：编辑/删除按「维护测试计划」 */
  var w = canManageTestPlan(p.reqId);
  var canDel = canManageTestPlan(p.reqId);
  var acts = '<button class="btn sm" type="button" data-plan-open="' + esc(p.id) + '">打开</button>';
  if(w || canDel){
    /* 已完成计划是快照：update 服务端同样拒绝，这里不再提供编辑入口 */
    acts += '<span class="tc-secondary">'
      + (w && p.status !== "done"
          ? '<button class="btn sm ghost" type="button" data-plan-edit="' + esc(p.id) + '">' + icon("edit", 13) + ' 编辑</button>'
          : "")
      + (canDel
          ? '<button class="icon-btn sm" type="button" data-plan-del="' + esc(p.id) + '" aria-label="删除计划">' + icon("trash", 14) + '</button>'
          : "")
      + '</span>';
  }
  var chk = '<input type="checkbox" class="cbx" data-plan-check="' + esc(p.id) + '"'
    + (planListSel[p.id] ? " checked" : "") + (w || canDel ? "" : " disabled")
    + ' aria-label="选择计划「' + esc(p.name) + '」" />';
  return '<div class="tc-row plan-row' + (planListSel[p.id] ? " is-selected" : "") + '" data-plan-open="' + esc(p.id) + '">'
    + chk
    + planBadgeHTML(p.status)
    + '<div class="tc-main">'
    +   '<div class="tc-title">' + esc(p.name) + '</div>'
    +   '<div class="tc-meta">' + meta.map(esc).join(" · ") + '</div>'
    +   '<div class="plan-bar"><i style="width:' + pct + '%"></i></div>'
    + '</div>'
    + '<div class="plan-counts">'
    +   '<span class="mini-tag ok">通过 ' + (p.passedCount || 0) + '</span>'
    +   '<span class="mini-tag over">失败 ' + (p.failedCount || 0) + '</span>'
    +   (p.skippedCount ? '<span class="mini-tag mute">跳过 ' + p.skippedCount + '</span>' : "")
    +   (p.defectCount ? '<span class="mini-tag over">缺陷 ' + p.defectCount + '</span>' : "")
    + '</div>'
    + '<div class="tc-acts">' + acts + '</div>'
    + '</div>';
}
function planListPickable(p){ return canManageTestPlan(p.reqId); }
function planListSelectedIds(){
  return Object.keys(planListSel).filter(function(id){ return planListSel[id]; });
}
/* 批量结果提示：成功数与失败明细，失败不阻断成功项
   doneVerb 用于语义不同的动作（删除用「已删除 N 项」），默认「批量×× N 项已更新」 */
function planBatchToast(prefix, res, doneVerb){
  var okN = res && res.succeeded != null ? res.succeeded : 0;
  var badN = res && res.failed != null ? res.failed : 0;
  if(!badN){ toast(doneVerb ? (doneVerb + " " + okN + " 项") : (prefix + " " + okN + " 项已更新"), "ok"); return; }
  var first = (res.items || []).filter(function(x){ return !x.ok; })[0];
  toast(prefix + "完成 " + okN + " 项，失败 " + badN + " 项"
    + (first ? "：" + (first.message || first.id) : ""), badN === (res.items || []).length ? "bad" : "warn");
}
function openPlanBulkVersionDialog(){
  var ids = planListSelectedIds();
  if(!ids.length) return;
  var reqIds = {};
  plans.forEach(function(p){ if(planListSel[p.id]) reqIds[p.reqId] = true; });
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "批量关联版本");
  layer.innerHTML = '<div class="sheet"><div class="sheet-body">'
    + '<div class="panel-head"><h3>批量关联版本</h3><span class="sp"></span>'
    + '<button class="icon-btn sm" type="button" data-bulkv-close aria-label="关闭">×</button></div>'
    + '<p class="foot-note">已选 ' + ids.length + ' 个计划。只列出各计划所属项目自己的版本与覆盖该项目的项目集版本；已完成计划会保留并提示失败。</p>'
    + '<label class="bulkv-field"><span>关联版本</span><select data-bulkv-select><option value="">正在加载版本…</option></select></label>'
    + '<div class="modal-actions"><button class="btn sm ghost" type="button" data-bulkv-close>取消</button>'
    + '<button class="btn sm primary" type="button" data-bulkv-ok disabled>确认关联</button></div>'
    + '</div></div>';
  document.body.appendChild(layer);
  function close(){ UI.closeModal(layer); setTimeout(function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); }, 180); }
  layer.querySelectorAll("[data-bulkv-close]").forEach(function(b){ b.addEventListener("click", close); });
  UI.openModal(layer, "[data-bulkv-select]");
  var sel = layer.querySelector("[data-bulkv-select]");
  var ok = layer.querySelector("[data-bulkv-ok]");
  Promise.all(Object.keys(reqIds).map(function(rid){
    return API.getAllPages("/api/versions", { reqId: rid, includeCovering: 1 }).then(function(vs){ return vs || []; })
      .catch(function(){ return []; });
  })).then(function(groups){
    var merged = {}, list = [];
    groups.forEach(function(vs){
      (vs || []).forEach(function(v){
        if(!merged[v.id]){ merged[v.id] = true; list.push(v); }
      });
    });
    list.sort(function(a, b){ return String(a.name || "").localeCompare(String(b.name || ""), "zh-CN"); });
    sel.innerHTML = '<option value="">不关联版本（解除）</option>' + list.map(function(v){
      return '<option value="' + esc(v.id) + '">' + esc(v.name || v.id) + '</option>';
    }).join("");
    ok.disabled = false;
  });
  ok.addEventListener("click", function(){
    ok.disabled = true;
    API.post("/api/test-plans/batch-version", { ids: ids, versionId: sel.value || "" }).then(function(res){
      close();
      planListSel = {};
      planBatchToast("批量关联版本", res);
      refreshPlansQuiet();
    }).catch(function(ex){ ok.disabled = false; toast(ex.message || "批量关联版本失败", "bad"); });
  });
}
function runPlanBulkStatus(status){
  var ids = planListSelectedIds();
  if(!ids.length) return;
  var needReason = status !== "done" && plans.some(function(p){ return planListSel[p.id] && p.status === "done"; });
  var reason = "";
  if(needReason){
    reason = window.prompt("所选计划里有已完成的计划，重新打开需要填写原因：", "");
    if(reason == null) return;
    if(!reason.trim()){ toast("重新打开已完成计划必须填写原因", "warn"); return; }
  }
  API.post("/api/test-plans/batch-status", { ids: ids, status: status, reason: reason }).then(function(res){
    planBatchToast("批量更新状态", res);
    planListSel = {};
    refreshPlansQuiet();
  }).catch(function(ex){ toast(ex.message || "批量更新状态失败", "bad"); });
}
function deletePlanBulk(){
  var ids = planListSelectedIds();
  if(!ids.length) return;
  if(!window.confirm("删除选中的 " + ids.length + " 个测试计划？计划内执行记录会一并删除，不能恢复。")) return;
  API.post("/api/test-plans/batch-delete", { ids: ids }).then(function(res){
    planBatchToast("批量删除", res, "已删除");
    planListSel = {};
    refreshPlansQuiet();
  }).catch(function(ex){ toast(ex.message || "批量删除失败", "bad"); });
}
function syncPlanListSelUI(){
  var box = $("tcPlans");
  if(!box) return;
  var list = filteredPlans();
  var pickable = list.filter(planListPickable), n = 0;
  pickable.forEach(function(p){ if(planListSel[p.id]) n++; });
  box.querySelectorAll("[data-plan-check]").forEach(function(c){
    var on = !!planListSel[c.dataset.planCheck];
    c.checked = on;
    var row = c.closest(".plan-row");
    if(row) row.classList.toggle("is-selected", on);
  });
  var all = box.querySelector("[data-plan-list-all]");
  if(all){ all.checked = pickable.length > 0 && n === pickable.length; all.indeterminate = n > 0 && n < pickable.length; }
  var cnt = box.querySelector("[data-plan-list-count]");
  if(cnt) cnt.textContent = "已选 " + n + " / " + pickable.length;
  box.querySelectorAll("[data-plan-bulk-version],[data-plan-bulk-status],[data-plan-bulk-ai],[data-plan-bulk-del]").forEach(function(b){
    b.disabled = n === 0;
  });
}
function planListSelCount(){
  return Object.keys(planListSel).filter(function(id){ return planListSel[id]; }).length;
}
function planBulkBarHTML(list){
  var pickable = list.filter(planListPickable);
  var n = 0;
  pickable.forEach(function(p){ if(planListSel[p.id]) n++; });
  var disabled = n ? "" : " disabled";
  return '<div class="plan-bulkbar" data-plan-bulkbar>'
    + '<label class="plan-bulk-all"><input type="checkbox" class="cbx" data-plan-list-all aria-label="全选当前列表计划"'
    + (n && n === pickable.length ? " checked" : "") + (pickable.length ? "" : " disabled") + ' />全选</label>'
    + '<span class="plan-bulk-count" data-plan-list-count>已选 ' + n + ' / ' + pickable.length + '</span>'
    + '<span class="sp"></span>'
    + '<button class="btn sm ghost" type="button" data-plan-bulk-version' + disabled + '>关联版本</button>'
    + '<button class="btn sm ghost" type="button" data-plan-bulk-status="running"' + disabled + '>开始执行</button>'
    + '<button class="btn sm ghost" type="button" data-plan-bulk-status="done"' + disabled + '>标记完成</button>'
    + '<button class="btn sm ghost" type="button" data-plan-bulk-status="draft"' + disabled + '>重新打开</button>'
    + '<button class="btn sm ghost" type="button" data-plan-bulk-ai data-ai-cap="plan.audit"' + disabled
    + ' title="逐条调用 AI 检查所选计划的发布条件（每个计划计 1 次用量），结果汇总对比；不可用时置灰">✦ AI 检查</button>'
    + '<button class="btn sm ghost plan-bulk-del" type="button" data-plan-bulk-del' + disabled + '>删除</button>'
    + '<span class="plan-bulk-hint">逐项校验权限与状态，失败项保留并提示</span>'
    + '</div>';
}
function renderPlans(){
  var box = $("tcPlans");
  if(!box) return;
  syncPlanBar();
  if(planDetail){ renderPlanDetail(); return; }
  var list = filteredPlans();
  if(caseScopeAll){
    var projects = caseScopeVisibleProjects();
    if(!list.length && !Object.keys(planGroupErrors).length && !planAllMore){
      box.innerHTML = planHasFilter()
        ? planFilterEmptyHTML()
        : UI.emptyState({
          icon: "checklist", title: "全部项目下还没有测试计划",
          text: caseScopeVisibleProjects().some(function(p){ return canTestProject(p.id); })
            ? "点「新建计划」，选择目标项目后创建；计划按项目收纳，全部项目只做汇总浏览。"
            : "当前没有可测试的项目；获得「可测试」权限后即可新建计划。"
        });
      if(planHasFilter()) wirePlanFilterEmpty();
      syncTcPageHead();
      return;
    }
    var groupsHTML = projects.filter(function(p){
      return planGroupErrors[p.id] || list.some(function(x){ return x.reqId === p.id; });
    }).map(function(p){
      var rows = list.filter(function(x){ return x.reqId === p.id; });
      var body;
      if(planGroupErrors[p.id]) body = '<p class="tc-group-empty">该项目计划加载失败；可切到单个项目重试。</p>';
      else if(!rows.length) body = '<p class="tc-group-empty">还没有测试计划</p>';
      else body = rows.map(planRowHTML).join("");
      return '<section class="tc-group" data-plan-group="' + esc(p.id) + '">'
        + '<div class="tc-group-head"><span class="tc-group-name">' + esc(p.name) + '</span>'
        + '<span class="tc-group-count">' + rows.length + ' 个计划</span>'
        + '<span class="tc-group-bar" aria-hidden="true"></span></div>'
        + '<div class="tc-group-rows">' + body + '</div></section>';
    }).join("");
    if(!list.length && planAllMore){
      groupsHTML += '<p class="tc-group-empty">'
        + (planMoreLoading
          ? '已加载的项目里还没有测试计划，正在继续加载后面的项目…'
          : '前 ' + planAllShown + ' 个项目还没有测试计划，后面的项目可能还有。')
        + '</p>';
    }
    if(planAllMore){
      groupsHTML += '<button class="btn tc-load-more" type="button" data-plan-more-proj'
        + (planMoreLoading ? " disabled" : "") + '>'
        + (planMoreLoading ? "加载中…" : "加载更多项目（已加载 " + planAllShown + " / 共 " + projects.length + " 个项目）")
        + '</button>';
    }
    box.innerHTML = planBulkBarHTML(list) + groupsHTML;
    decoratePlanBulkAi(box);
    syncTcPageHead();
    return;
  }
  if(!list.length){
    box.innerHTML = planHasFilter() ? planFilterEmptyHTML() : UI.emptyState({
      icon: "checklist", title: "还没有测试计划",
      text: canTestProject(caseReqId)
        ? "点「新建计划」：圈选一批用例，批量记录结果，完成即留痕。"
        : "测试计划按项目收纳；你在该项目没有测试权限。"
    });
    if(planHasFilter()) wirePlanFilterEmpty();
    syncTcPageHead();
    return;
  }
  box.innerHTML = planBulkBarHTML(list) + list.map(planRowHTML).join("");
  decoratePlanBulkAi(box);
  syncTcPageHead();
}

/* AI 检查按钮跟注册表对齐：不可用时置灰，点击由全局拦截给原因；注册表缺失保持原样 */
function decoratePlanBulkAi(box){
  if(box && box.querySelector("[data-plan-bulk-ai]")) aiApplyCapabilities(box);
}

/* ---------- 计划变更记录 ---------- */

var planTimeline = { id: null, rows: null, error: "", loading: false, open: false };
var planTimelineSeq = 0;

function planTimelineHTML(){
  var count = planTimeline.rows ? String(planTimeline.rows.length) : "";
  var body;
  if(planTimeline.error){
    body = '<p class="tl-empty">变更记录加载失败：' + esc(planTimeline.error) + '</p>';
  }else if(!planTimeline.rows){
    body = '<p class="tl-empty">展开后加载变更记录。</p>';
  }else{
    body = timelineRowsHTML(planTimeline.rows, "暂无变更记录；新建、编辑、圈选与批量执行都会记录在这里。");
  }
  return '<details class="entity-log" data-plan-timeline' + (planTimeline.open ? " open" : "") + '>'
    + '<summary><span class="caret" aria-hidden="true">' + icon("chevronRight", 12) + '</span>变更记录 <span class="cnt" data-plan-timeline-count>' + esc(count) + '</span></summary>'
    + '<div class="timeline" data-plan-timeline-list>' + body + '</div>'
    + '<p class="foot-note">执行结果与失败证据按用例在「执行历史」中查看；此处只记计划本身的变更。</p>'
    + '</details>';
}

function planTimelineMount(planId){
  var base = $("tcPlans");
  var el = base && base.querySelector("[data-plan-timeline]");
  if(!el) return;
  /* 详情重绘后节点会换，监听重新挂到新节点上 */
  el.addEventListener("toggle", function(){
    planTimeline.open = el.open;
    if(el.open && planTimeline.rows === null && !planTimeline.loading && !planTimeline.error){
      loadPlanTimeline(planId);
    }
  });
  if(planTimeline.open && planTimeline.rows === null && !planTimeline.loading && !planTimeline.error){
    loadPlanTimeline(planId);
  }
}

function loadPlanTimeline(planId){
  var seq = ++planTimelineSeq;
  planTimeline.loading = true;
  paintPlanTimeline("加载中…");
  API.getAllPages("/api/test-plans/" + encodeURIComponent(planId) + "/timeline").then(function(rows){
    if(seq !== planTimelineSeq || planTimeline.id !== planId) return;
    planTimeline.rows = rows || [];
    planTimeline.error = "";
    planTimeline.loading = false;
    paintPlanTimeline();
  }).catch(function(ex){
    if(seq !== planTimelineSeq || planTimeline.id !== planId) return;
    planTimeline.error = ex.message || "网络异常";
    planTimeline.loading = false;
    paintPlanTimeline();
  });
}

/* 只重画时间线区域：详情里的勾选、备注输入不因异步到达而丢失 */
function paintPlanTimeline(loadingText){
  var base = $("tcPlans");
  var el = base && base.querySelector("[data-plan-timeline]");
  if(!el) return;
  var cnt = el.querySelector("[data-plan-timeline-count]");
  var list = el.querySelector("[data-plan-timeline-list]");
  if(loadingText){
    if(cnt) cnt.textContent = "";
    if(list) list.innerHTML = '<p class="tl-empty">' + esc(loadingText) + '</p>';
    return;
  }
  if(planTimeline.error){
    if(cnt) cnt.textContent = "";
    if(list) list.innerHTML = '<p class="tl-empty">变更记录加载失败：' + esc(planTimeline.error) + '</p>';
    return;
  }
  var rows = planTimeline.rows || [];
  if(cnt) cnt.textContent = rows.length ? String(rows.length) : "";
  if(list) list.innerHTML = timelineRowsHTML(rows, "暂无变更记录；新建、编辑、圈选与批量执行都会记录在这里。");
}

function openPlanDetail(id){
  var seq = ++planDetailSeq;
  planSel = {};
  /* 同一计划的刷新（如记录结果后）保留筛选；切换计划才回到全部 */
  var prevPlanId = planDetail && planDetail.plan ? planDetail.plan.id : null;
  if(prevPlanId !== id) planResultFilter = "all";
  var bar = $("tcPlanBar");
  if(bar) bar.hidden = true;
  $("tcPlans").innerHTML = UI.skeletonRows(4);
  return Promise.all([
    API.get("/api/test-plans/" + encodeURIComponent(id)),
    API.getAllPages("/api/test-plans/" + encodeURIComponent(id) + "/cases")
  ]).then(function(results){
    if(seq !== planDetailSeq) return;
    var d = results[0];
    planDetail = d && d.plan ? d : null;
    if(!planDetail){ $("tcPlans").innerHTML = UI.errorState("计划不存在或无权查看"); return; }
    planDetail.cases = results[1] || [];
    renderPlanDetail();
  }).catch(function(ex){
    if(seq !== planDetailSeq) return;
    $("tcPlans").innerHTML = UI.errorState(ex.message || "计划加载失败");
  });
}
function renderPlanDetail(){
  var box = $("tcPlans");
  var d = planDetail;
  if(!box || !d) return;
  var p = d.plan;
  if(planTimeline.id !== p.id){
    planTimelineSeq++;
    planTimeline = { id: p.id, rows: null, error: "", loading: false, open: false };
  }
  var cs = d.cases || [];
  var done = p.status === "done";
  var w = canManageTestPlan(p.reqId);
  var editable = w && !done;
  var untested = (p.caseCount || 0) - (p.executedCount || 0);
  var selCount = 0;
  for(var k in planSel) if(planSel[k]) selCount++;
  var meta = [];
  if(p.versionName) meta.push("版本：" + assocLinkHTML("version", p.versionId, p.versionName, {req:p.reqId}));
  if(p.plannedStart || p.plannedEnd) meta.push(esc("计划 " + (p.plannedStart || "—") + " → " + (p.plannedEnd || "—")));
  if(p.executorName) meta.push(esc("执行人 " + p.executorName));
  if(p.createdBy) meta.push(esc(p.createdBy + " 创建"));
  var head = '<div class="plan-head">'
    + '<button class="btn sm ghost" type="button" data-plan-back>' + icon("left", 13) + ' 返回</button>'
    + '<span class="toolbar-title">' + esc(p.name) + '</span>' + planBadgeHTML(p.status)
    + '<span class="toolbar-meta">' + meta.join(" · ") + '</span>'
    + (w ? '<button class="btn sm" type="button" data-plan-status="' + esc(planNextStatus(p.status)) + '">'
        + planNextLabel(p.status) + '</button>' : "")
    + '<button class="btn sm ghost plan-ai" type="button" data-plan-ai title="检查这份计划的必测、失败与执行进度是否具备发布条件；只读不改">✦ 检查</button>'
    + '<button class="btn sm ghost" type="button" data-plan-remind title="到点提醒自己或同事">' + icon("bell", 13) + ' 提醒</button>'
    + '</div>';
  /* 临期建议：计划临近计划完成日或已逾期时问一句要不要设提醒；已完成计划不打扰 */
  if(!done) head += '<div class="remind-suggest is-card" id="planRemindSuggest" hidden></div>';
  if(p.note) head += '<p class="foot-note">' + esc(p.note) + '</p>';
  if(done) head += '<p class="foot-note">已完成计划是结果快照：圈选与批量执行已锁定，可重新打开后继续编辑。</p>';
  /* 下一步提示条：由计划状态推导，新手进详情不用猜先做什么 */
  if(editable){
    if(!cs.length){
      head += '<div class="plan-next">' + icon("chevronRight", 14) + '<span>下一步：从项目用例库圈选一批用例</span>'
        + '<button class="btn sm" type="button" data-plan-pick>圈选用例</button></div>';
    }else if(p.status === "draft"){
      head += '<div class="plan-next">' + icon("chevronRight", 14) + '<span>下一步：范围确认后在页头「开始执行」，执行结果会留痕到报告</span></div>';
    }else if(untested > 0){
      head += '<div class="plan-next">' + icon("chevronRight", 14) + '<span>下一步：还有 ' + untested + ' 条未执行，勾选后「记录选中」</span>'
        + '<button class="btn sm ghost" type="button" data-plan-pick-status="none">选未执行</button></div>';
    }else{
      var anomalies = num(p.failedCount) + num(p.blockedCount);
      head += '<div class="plan-next">' + icon("checkCircle", 14) + '<span>'
        + (anomalies ? '全部用例已执行，其中失败/阻塞 ' + anomalies + ' 条；确认已处理后再点「确认完成」'
          : '全部用例已执行；确认无误后点「确认完成」，结果会作为快照留痕并可导出报告')
        + '</span><button class="btn sm" type="button" data-plan-status="done">确认完成</button></div>';
    }
  }
  /* 完成后 plan-next 消失，但「去报告」仍是下一步：留一条常驻出口，回看已完成计划也能直达 */
  if(done){
    head += '<div class="plan-next">' + icon("checkCircle", 14)
      + '<span>报告页可按本项目汇总，也可选择本计划导出轮次结论</span>'
      + '<button class="btn sm" type="button" data-plan-report>去报告</button></div>';
  }
  /* 需求范围：由计划内用例的主需求派生，不单独存计划字段。
     需求多时默认只露前几条，按必测/异常/用例数排序，点击可展开全部。 */
  var scope = [], scopeMap = {};
  cs.forEach(function(c){
    var key = c.demandId || "__none__";
    if(!scopeMap[key]){
      scopeMap[key] = { id: c.demandId || "", title: c.demandTitle || "未关联需求", cases: 0, workItems: {}, required: 0, anomalies: 0 };
      scope.push(scopeMap[key]);
    }
    var s = scopeMap[key];
    s.cases++;
    if(c.required) s.required++;
    if(c.result === "failed" || c.result === "blocked") s.anomalies++;
    (c.tasks || []).forEach(function(t){ s.workItems[t.taskId] = true; });
  });
  if(scope.length){
    scope.sort(function(a, b){
      if(!!b.required !== !!a.required) return b.required ? 1 : -1;
      if(!!b.anomalies !== !!a.anomalies) return b.anomalies ? 1 : -1;
      return b.cases - a.cases;
    });
    var requiredCases = 0, unlinkedCases = 0;
    scope.forEach(function(s){
      requiredCases += s.required;
      if(!s.id) unlinkedCases += s.cases;
    });
    var linkedScopeN = scope.length - (unlinkedCases ? 1 : 0);
    var scopeOpen = !!planScopeOpen[p.id];
    var scopeCap = window.innerWidth < 640 ? 4 : PLAN_SCOPE_COLLAPSED;
    var shown = scopeOpen ? scope : scope.slice(0, scopeCap);
    var hiddenN = scope.length - shown.length;
    head += '<div class="plan-scope' + (scopeOpen ? " is-open" : "") + '" aria-label="计划需求范围">'
      + '<span class="plan-scope-label">需求范围'
      + '<span class="plan-scope-sum">' + linkedScopeN + ' 个需求 · ' + cs.length + ' 条用例'
      + (unlinkedCases ? ' · 未关联需求 ' + unlinkedCases + ' 条' : "")
      + (requiredCases ? ' · 必测 ' + requiredCases + ' 条' : "") + '</span></span>'
      + '<span class="plan-scope-chips" role="list">'
      + shown.map(function(s){
          var wi = Object.keys(s.workItems).length;
          return '<span class="plan-scope-chip" role="listitem" title="' + esc(s.title) + '">'
            + '<b>' + assocLinkHTML("demand", s.id, s.title) + '</b>'
            + '<span class="plan-scope-count">' + s.cases + ' 条用例'
            + (wi ? ' · ' + wi + ' 项工作项' : ' · 需求级') + '</span>'
            + (s.required ? '<span class="plan-req-tag" title="发布必测">必测 ' + s.required + '</span>' : "")
            + (s.anomalies ? '<span class="plan-scope-bad" title="失败/阻塞用例">异常 ' + s.anomalies + '</span>' : "")
            + '</span>';
        }).join("")
      + '</span>'
      + (scope.length > scopeCap
        ? '<button class="btn sm ghost plan-scope-toggle" type="button" data-plan-scope-toggle aria-expanded="'
          + (scopeOpen ? "true" : "false") + '">'
          + (scopeOpen ? '收起需求' : '展开全部 ' + scope.length + ' 个需求' + (hiddenN ? '（还有 ' + hiddenN + ' 个）' : ''))
          + icon(scopeOpen ? "chevronUp" : "down", 12) + '</button>'
        : "")
      + '</div>';
  }
  var pct = p.caseCount ? Math.round((p.executedCount || 0) * 100 / p.caseCount) : 0;
  function statChip(key, cls, n, label, title){
    /* 0 值不可点：不给点了没有反应的按钮；与用例列表统计 chips 同一规则 */
    var on = planResultFilter === key;
    return '<button type="button" class="tc-stat' + (n ? (cls ? " " + cls : "") : " mute")
      + (on ? " on" : "") + '" data-plan-stat="' + key + '" aria-pressed="' + (on ? "true" : "false") + '"'
      + (n || on ? "" : " disabled")
      + ' title="' + esc(title) + '"><b>' + n + '</b>' + label + '</button>';
  }
  head += '<div class="tc-stats plan-stats">'
    + statChip("all", "", p.caseCount || 0, "圈选", "共 " + (p.caseCount || 0) + " 条，点击查看全部用例")
    + statChip("none", "", Math.max(0, untested), "未执行", "点击只看未执行用例")
    + statChip("passed", "ok", p.passedCount || 0, "通过", "点击只看通过用例")
    + statChip("failed", "over", p.failedCount || 0, "失败", "点击只看失败用例")
    + statChip("blocked", "warn", p.blockedCount || 0, "阻塞", "点击只看阻塞用例")
    + statChip("skipped", "", p.skippedCount || 0, "跳过", "本次不执行 / 不适用，不计入通过率；点击只看跳过用例")
    + '<span class="tc-stat" title="已执行 / 圈选"><b>' + pct + '%</b>进度</span>'
    + '<span class="tc-stat" title="通过 /（通过+失败+阻塞），跳过不计入分母"><b>' + (d.passRate == null ? "—" : d.passRate + "%") + '</b>通过率</span>'
    + '<button type="button" class="tc-stat' + ((p.defectCount || 0) ? " over" : " mute") + '" data-plan-stat="defect"'
    + ((p.defectCount || 0) ? "" : " disabled")
    + ' title="打开失败处理，筛出已关联缺陷的异常用例"><b>' + (p.defectCount || 0) + '</b>转缺陷</button>'
    + '</div>';
  var anomalyN = (p.failedCount || 0) + (p.blockedCount || 0);
  if(anomalyN){
    head += '<section class="plan-failure-summary" aria-label="计划异常摘要">'
      + '<div><h3>本轮执行还有 ' + anomalyN + ' 条异常需要处理</h3>'
      + '<p>失败结果不会中断连续执行。可先完成剩余用例，再统一补充证据并转缺陷。</p>'
      + '<div class="plan-failure-metrics">'
      + '<span class="failed"><b>' + (p.failedCount || 0) + '</b>失败</span>'
      + '<span class="blocked"><b>' + (p.blockedCount || 0) + '</b>阻塞</span>'
      + '<span><b>' + Math.max(0, untested) + '</b>未执行</span>'
      + '<span><b>' + (p.executedCount || 0) + '</b>已执行</span></div></div>'
      + '<div class="plan-failure-summary-acts">'
      + (editable ? '<button class="btn sm ghost" type="button" data-plan-failure-continue>继续执行未执行</button>' : "")
      + '<button class="btn sm primary" type="button" data-plan-failures>处理失败 ' + anomalyN + '</button>'
      + '</div></section>';
  }
  head += planAssigneeStatsHTML(d.assigneeStats);
  var acts = '<div class="plan-acts">';
  if(editable && p.versionId){
    acts += '<button class="btn sm soft" type="button" data-plan-regression title="按本次版本变更、同模块近期失败与覆盖缺口推荐回归候选，勾选后加入计划">智能回归范围</button>';
    acts += '<button class="btn sm soft" type="button" data-plan-import-version title="把版本已绑定工作项的用例批量带入本计划，重复不新增">按版本带入用例</button>';
  }
  if(!done && canFileDefect(p.reqId)){
    acts += '<button class="btn sm soft" type="button" data-plan-import-bug'
      + ' title="按本计划上下文导入缺陷：发现版本与测试计划自动带好，表格里不用再填">导入缺陷</button>';
  }
  if(editable){
    acts += '<button class="btn sm" type="button" data-plan-pick>' + icon("plus", 13) + ' 圈选用例</button>';
    acts += '<span class="seg mini" data-plan-batch role="group" aria-label="批量执行结果">'
      + '<button type="button" data-pbatch="passed" aria-pressed="' + (planBatchStatus === "passed") + '">通过</button>'
      + '<button type="button" data-pbatch="failed" aria-pressed="' + (planBatchStatus === "failed") + '">失败</button>'
      + '<button type="button" data-pbatch="blocked" aria-pressed="' + (planBatchStatus === "blocked") + '">阻塞</button>'
      + '<button type="button" data-pbatch="skipped" aria-pressed="' + (planBatchStatus === "skipped") + '" title="本次不执行 / 不适用，不计入通过率">跳过</button>'
      + '</span>'
      + '<input id="planRunNote" type="text" maxlength="500" class="plan-note-inp" placeholder="批量备注（选填，写入本轮执行记录）" />'
      + '<button class="btn sm primary" type="button" data-plan-runs>记录选中 ' + selCount + ' 条</button>';
  }
  acts += '<button class="btn sm ghost" type="button" data-plan-csv>' + icon("download", 13) + ' 导出报告</button>';
  acts += '</div>';
  var selBar = "";
  if(editable && cs.length){
    var noneN = 0, failedN = 0, blockedN = 0, skippedN = 0;
    cs.forEach(function(c){
      if(!c.result) noneN++;
      else if(c.result === "failed") failedN++;
      else if(c.result === "blocked") blockedN++;
      else if(c.result === "skipped") skippedN++;
    });
    selBar = '<div class="plan-selbar" data-plan-selbar>'
      + '<label><input type="checkbox" class="cbx" data-plan-select-all aria-label="全选计划内用例" />全选</label>'
      + '<button class="btn sm ghost" type="button" data-plan-pick-status="none" title="替换当前选择"' + (noneN ? "" : " disabled") + '>选未执行 (' + noneN + ')</button>'
      + (failedN ? '<button class="btn sm ghost" type="button" data-plan-pick-status="failed" title="替换当前选择">选失败 (' + failedN + ')</button>' : "")
      + (blockedN ? '<button class="btn sm ghost" type="button" data-plan-pick-status="blocked" title="替换当前选择">选阻塞 (' + blockedN + ')</button>' : "")
      + (skippedN ? '<button class="btn sm ghost" type="button" data-plan-pick-status="skipped" title="替换当前选择">选跳过 (' + skippedN + ')</button>' : "")
      + '<button class="btn sm ghost" type="button" data-plan-clear' + (selCount ? "" : " disabled") + '>清除选择</button>'
      + '<button class="btn sm ghost" type="button" data-plan-assign-sel' + (selCount ? "" : " disabled") + '>分派选中</button>'
      + '<button class="btn sm ghost" type="button" data-plan-required-sel="1"' + (selCount ? "" : " disabled") + '>标记必测</button>'
      + '<button class="btn sm ghost" type="button" data-plan-required-sel="0"' + (selCount ? "" : " disabled") + '>取消必测</button>'
      + '<button class="btn sm ghost" type="button" data-plan-remove-sel' + (selCount ? "" : " disabled") + '>移出选中</button>'
      + '<span class="plan-sel-count" data-plan-sel-count>已选 ' + selCount + ' / ' + cs.length + '</span>'
      + '</div>';
  }
  var viewCs = planResultFilter === "all" ? cs : cs.filter(function(c){
    return planResultFilter === "none" ? !c.result : c.result === planResultFilter;
  });
  var filterNote = planResultFilter === "all" ? ""
    : '<div class="plan-filter-note">已筛选「' + esc(PLAN_RESULT_FILTER_LABEL[planResultFilter] || planResultFilter) + '」'
      + viewCs.length + ' / ' + cs.length + ' 条'
      + '<button class="btn sm ghost" type="button" data-plan-stat="all">清除筛选</button></div>';
  var rows = "";
  if(!cs.length){
    rows = UI.emptyState({
      icon: "checklist", title: "计划里还没有用例",
      text: editable ? "点「圈选用例」从项目用例库挑一批。" : "该计划暂未圈选用例。"
    });
  }else if(!viewCs.length){
    rows = UI.emptyState({
      icon: "checkCircle", title: "当前筛选下没有用例",
      text: "点上方「圈选」数字，或点「清除筛选」恢复全部。"
    });
  }else{
    rows = viewCs.map(function(c){
      /* 只读计划也占住勾选列，五格栅格才不会整体左移 */
      var chk = editable
        ? '<input type="checkbox" data-pcase="' + esc(c.caseId) + '"' + (planSel[c.caseId] ? " checked" : "")
          + ' aria-label="选择用例「' + esc(c.title) + '」" />'
        : '<span class="tc-pick-cell" aria-hidden="true"></span>';
      var tail = [];
      if(c.demandTitle) tail.push("需求：" + cut(c.demandTitle, 24));
      var tasks = c.tasks || [];
      if(tasks.length){
        var names = tasks.map(function(t){ return (itemNoText(t) || "WI") + " " + t.taskTitle; });
        tail.push("工作项：" + cut(names.join("、"), 40));
      }else{
        tail.push("需求级覆盖");
      }
      if(c.module) tail.push(c.module);
      tail.push((c.priority || "—"));
      if(c.executedBy) tail.push(c.executedBy + " " + (fmtTs(c.executedAt) || ""));
      var reqTag = c.required
        ? '<span class="plan-req-tag" title="发布检查必须执行并通过">发布必测</span>' : "";
      var reqToggle = editable
        ? '<button class="plan-req-toggle' + (c.required ? " on" : "") + '" type="button"'
          + ' data-plan-req="' + esc(c.caseId) + '" data-required="' + (c.required ? "1" : "0") + '"'
          + ' aria-pressed="' + (c.required ? "true" : "false") + '"'
          + ' title="' + (c.required ? "取消发布必测" : "标记为发布必测") + '">'
          + icon("star", 13) + '</button>'
        : "";
      var del = editable
        ? '<button class="icon-btn sm" type="button" data-plan-rm="' + esc(c.caseId) + '" aria-label="移出计划" title="移出计划（不删用例）">' + icon("minus", 14) + '</button>'
        : "";
      /* 预分配执行人：行内小徽标直接改，执行记录仍单独展示 */
      var assigneeCtl = editable
        ? '<button class="plan-assignee' + (c.assignee ? "" : " none") + '" type="button"'
          + ' data-plan-assign="' + esc(c.caseId) + '"'
          + ' title="' + esc(c.assignee ? "分派给 " + c.assignee + "，点击更换" : "未分配执行人，点击分派") + '">'
          + (c.assignee ? avatarHTML(c.assignee, "sm") + '<span>' + esc(cut(c.assignee, 6)) + '</span>'
                        : icon("user", 12) + '<span>未分配</span>')
          + '</button>'
        : (c.assignee ? '<span class="plan-assignee ro" title="预分配执行人">'
            + avatarHTML(c.assignee, "sm") + '<span>' + esc(c.assignee) + '</span></span>' : "");
      /* 结果列：可编辑计划给行内快标（通过/跳过一键、失败/阻塞走弹框补证据），只读计划仍看徽标 */
      var resultCell;
      if(editable){
        resultCell = '<span class="plan-mark" role="group" aria-label="记录本用例结果">'
          + [["passed", "check", "通过"], ["failed", "close", "失败"], ["blocked", "ban", "阻塞"], ["skipped", "right", "跳过"]].map(function(m){
              var needDetail = m[0] === "failed" || m[0] === "blocked";
              return '<button type="button" class="pm-btn' + (c.result === m[0] ? " on-" + m[0] : "") + '"'
                + ' data-plan-mark="' + m[0] + '" data-plan-mark-case="' + esc(c.caseId) + '"'
                + ' aria-pressed="' + (c.result === m[0] ? "true" : "false") + '"'
                + ' title="记录为' + m[2] + (needDetail ? "（可补备注与证据）" : "") + '"'
                + ' aria-label="用例「' + esc(cut(c.title, 20)) + '」记录为' + m[2] + '">' + icon(m[1], 12) + '</button>';
            }).join("")
          + '</span>';
      }else{
        resultCell = statusBadgeHTML(c.result);
      }
      return '<div class="tc-row plan-case">' + chk
        + '<span class="tc-no" title="用例编号">' + esc(caseNoText(c)) + '</span>'
        + resultCell
        + '<div class="tc-main">'
        +   '<div class="tc-title">' + assocLinkHTML("case", c.caseId, c.title, {req:p.reqId}) + ' ' + reqTag + '</div>'
        +   '<div class="tc-meta">' + tail.map(esc).join(" · ") + '</div>'
        +   (c.note ? '<div class="tc-note">' + esc(c.note) + '</div>' : "")
        + '</div>'
        + '<div class="tc-acts">' + (c.latestStatus ? '<span class="toolbar-meta">用例库最近：'
            + (STATUS_LABEL[c.latestStatus] || c.latestStatus) + '</span>' : "") + assigneeCtl + reqToggle + del + '</div>'
        + '</div>';
    }).join("");
  }
  box.innerHTML = head + acts + selBar + filterNote + '<div class="tc-list">' + rows + '</div>' + planTimelineHTML();
  if(!done){
    offerReminderSuggestion(box.querySelector("#planRemindSuggest"), {
      objectType: "test_plan", objectId: p.id, dueDate: p.plannedEnd || null
    });
  }
  syncPlanSelUI();
  planTimelineMount(p.id);
}
/* 勾选状态与批量按钮、表头全选保持同步：所有变更都走这里收口 */
function syncPlanSelUI(){
  var box = $("tcPlans");
  if(!box) return;
  var rows = Array.prototype.slice.call(box.querySelectorAll("[data-pcase]"));
  var n = 0;
  rows.forEach(function(c){
    c.checked = !!planSel[c.dataset.pcase];
    if(c.checked) n++;
  });
  var all = box.querySelector("[data-plan-select-all]");
  if(all){
    all.checked = rows.length > 0 && n === rows.length;
    all.indeterminate = n > 0 && n < rows.length;
    all.disabled = !rows.length;
  }
  var cnt = box.querySelector("[data-plan-sel-count]");
  /* 计数与批量按钮按全局勾选算：按结果筛选只影响列表展示，隐藏行上的勾选仍然生效 */
  var total = planDetail && planDetail.cases ? planDetail.cases.length : rows.length;
  var selTotal = n;
  if(planDetail && planDetail.cases){
    selTotal = 0;
    planDetail.cases.forEach(function(c){ if(planSel[c.caseId]) selTotal++; });
  }
  if(cnt) cnt.textContent = "已选 " + selTotal + " / " + total;
  var clr = box.querySelector("[data-plan-clear]");
  if(clr) clr.disabled = selTotal === 0;
  var assign = box.querySelector("[data-plan-assign-sel]");
  if(assign) assign.disabled = selTotal === 0;
  /* 必测 / 移出同样跟随勾选解锁，否则勾完还得等整表重渲染（原 P1） */
  Array.prototype.forEach.call(box.querySelectorAll("[data-plan-required-sel], [data-plan-remove-sel]"), function(el){
    el.disabled = selTotal === 0;
  });
  var btn = box.querySelector("[data-plan-runs]");
  if(btn) btn.textContent = "记录选中 " + selTotal + " 条";
}
function planCaseIds(){
  return (planDetail && planDetail.cases || []).map(function(c){ return c.caseId; });
}
/* 计划内用例分派：行内与批量共用同一人员浮层；执行人必须对该项目可测试，服务端再校验 */
var planAssignBusy = false;
function planAssigneeOptions(){
  var members = (rt.wsMembersCache || []).filter(function(m){ return (m.role || "member") !== "viewer"; });
  return members.map(memberToOption).filter(function(o){ return !!o.id; });
}
function openPlanAssignPicker(anchor, caseIds, currentId){
  if(!planDetail || planAssignBusy) return;
  var ids = (caseIds || []).filter(Boolean);
  if(!ids.length){ toast("先勾选要分派的用例", "warn"); return; }
  openPeoplePicker({
    anchor: anchor,
    title: ids.length > 1 ? ("分派 " + ids.length + " 条用例") : "分派执行人",
    options: planAssigneeOptions(),
    currentId: currentId || "",
    allowClear: true,
    clearLabel: "取消分派",
    rec: { params: { role:"executor", title:(planDetail.plan.name || ""),
      projectId:(planDetail.plan.reqId || ""), categoryId:"" } },
    foot: "<b>分派</b>只决定谁来做，不改变实际执行记录；执行结果仍由当时的执行人写入。",
    onPick: function(o){ doPlanAssign(ids, o ? o.id : null); }
  });
}
function doPlanAssign(caseIds, assigneeUserId){
  if(!planDetail || planAssignBusy) return;
  var planId = planDetail.plan.id;
  planAssignBusy = true;
  API.post("/api/test-plans/" + encodeURIComponent(planId) + "/cases/assign",
    { caseIds: caseIds, assigneeUserId: assigneeUserId || null })
  .then(function(n){
    toast(assigneeUserId ? ("已分派 " + (n || 0) + " 条用例") : ("已取消 " + (n || 0) + " 条用例的分派"), "fs");
    if(planDetail && planDetail.plan.id === planId) openPlanDetail(planId);
  }).catch(function(ex){ toast(ex.message || "分派失败", "bad"); })
  .then(function(){ planAssignBusy = false; });
}
/* 分派进度条：未分配排最后，执行前就能看到每人手上多少条 */
function planAssigneeStatsHTML(stats){
  if(!stats || !stats.length) return "";
  return '<div class="plan-assigners" role="list" aria-label="按执行人分派进度">'
    + '<span class="plan-assigners-label">分派</span>'
    + stats.map(function(s){
        var name = s.assignee || "未分配";
        return '<span class="plan-assigner' + (s.assigneeUserId ? "" : " none") + '" role="listitem"'
          + ' title="' + esc(name + "：" + s.executed + " / " + s.total + " 已执行") + '">'
          + (s.assignee ? avatarHTML(s.assignee, "sm") : icon("user", 12))
          + '<b>' + esc(cut(name, 8)) + '</b>'
          + '<span>' + (s.executed || 0) + ' / ' + s.total + '</span></span>';
      }).join("")
    + '</div>';
}
var planRunBusy = false;
function newPlanBatchKey(){
  try{
    if(window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
  }catch(e){ /* 非安全上下文使用时间与随机串 */ }
  return "pb" + Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}
/* 计划内用例批量动作：复用单条接口的校验与审计，逐项返回结果 */
function planSelectedCaseIds(){
  var ids = [];
  for(var k in planSel) if(planSel[k]) ids.push(k);
  return ids;
}
function batchPlanRequired(required){
  var plan = planDetail && planDetail.plan;
  var ids = planSelectedCaseIds();
  if(!plan) return;
  if(!ids.length){ toast("先勾选要处理的用例", "warn"); return; }
  API.post("/api/test-plans/" + encodeURIComponent(plan.id) + "/cases/batch-required",
    { caseIds: ids, required: required }).then(function(res){
    planBatchToast(required ? "标记必测" : "取消必测", res);
    openPlanDetail(plan.id);
  }).catch(function(ex){ toast(ex.message || "批量标记失败", "bad"); });
}
function batchPlanRemove(){
  var plan = planDetail && planDetail.plan;
  var ids = planSelectedCaseIds();
  if(!plan) return;
  if(!ids.length){ toast("先勾选要移出的用例", "warn"); return; }
  if(!window.confirm("把选中的 " + ids.length + " 条用例移出计划？用例本身保留。")) return;
  API.post("/api/test-plans/" + encodeURIComponent(plan.id) + "/cases/batch-remove", { caseIds: ids })
    .then(function(res){
      planBatchToast("移出计划", res);
      openPlanDetail(plan.id);
    }).catch(function(ex){ toast(ex.message || "批量移出失败", "bad"); });
}
function doPlanBatchRun(){
  /* 执行记录是追加写：连点会重复记一批结果，提交中直接忽略 */
  if(planRunBusy || !planDetail) return;
  var ids = [];
  for(var k in planSel) if(planSel[k]) ids.push(k);
  if(!ids.length){ toast("先勾选要标记结果的用例", "warn"); return; }
  var draft = {
    planId: planDetail.plan.id,
    caseIds: ids,
    status: planBatchStatus,
    note: $("planRunNote") ? $("planRunNote").value.trim() : "",
    environment: runEnvSession || "",
    requestKey: newPlanBatchKey()
  };
  if(draft.status !== "failed" && draft.status !== "blocked"){
    submitPlanBatchRun(draft);
    return;
  }
  planBatchDraft = draft;
  var label = STATUS_LABEL[draft.status] || draft.status;
  $("planBatchRunTitle").textContent = "批量记录 " + ids.length + " 条" + label;
  $("planBatchRunSub").textContent = "将向 " + ids.length + " 条用例各追加一条" + label + "执行记录，并更新计划内结果。";
  $("planBatchEnvironment").value = draft.environment;
  $("planBatchConfirmNote").value = draft.note;
  $("btnPlanBatchConfirm").textContent = "记录 " + ids.length + " 条" + label;
  UI.openModal($("dlgPlanBatchRun"), "#planBatchEnvironment");
}
function confirmPlanBatchRun(){
  if(planRunBusy || !planBatchDraft) return;
  var draft = planBatchDraft;
  draft.environment = $("planBatchEnvironment").value.trim();
  draft.note = $("planBatchConfirmNote").value.trim();
  planBatchDraft = null;
  UI.closeModal($("dlgPlanBatchRun"));
  submitPlanBatchRun(draft);
}
function retryableBatchItem(item){
  return item && item.outcome === "failed"
    && (item.errorCode === "INTERNAL_ERROR" || /^HTTP_5/.test(item.errorCode || ""));
}
function submitPlanBatchRun(draft){
  if(planRunBusy || !draft) return;
  if(!draft.requestKey) draft.requestKey = newPlanBatchKey();
  var btn = document.querySelector("[data-plan-runs]");
  planRunBusy = true;
  if(btn) btn.disabled = true;
  API.post("/api/test-plans/" + encodeURIComponent(draft.planId) + "/runs", {
    caseIds: draft.caseIds,
    status: draft.status,
    note: draft.note || null,
    environment: draft.environment || null,
    requestKey: draft.requestKey
  }).then(function(result){
    draft.requestUnknown = false;
    result = result || { requested: draft.caseIds.length, succeeded: 0, skipped: 0, failed: draft.caseIds.length, items: [] };
    var retryIds = (result.items || []).filter(retryableBatchItem).map(function(item){ return item.caseId; });
    planBatchRetry = retryIds.length ? {
      planId: draft.planId, caseIds: retryIds, status: draft.status,
      note: draft.note, environment: draft.environment
    } : null;
    if(planDetail && planDetail.plan.id === draft.planId) openPlanDetail(draft.planId);
    if(result.skipped || result.failed) showPlanBatchResult(result, draft);
    else toast("已记录 " + (result.succeeded || 0) + " 条执行结果", "fs");
  }).catch(function(ex){
    if(ex.network || !ex.code || ex.code >= 500 || ex.code === 409){
      draft.requestUnknown = true;
      planBatchRetry = draft;
      showPlanBatchResult({
        requested: draft.caseIds.length, succeeded: 0, skipped: 0, failed: 1,
        items: [{ caseId: null, outcome: "failed", errorCode: "REQUEST_UNKNOWN", message: "响应未知，批量结果可能已部分或全部保存。" }]
      }, draft);
    }else toast(ex.message || "批量记录失败", "bad");
  })
  .then(function(){ planRunBusy = false; if(btn) btn.disabled = false; });
}
function planCaseTitle(caseId){
  var row = (planDetail && planDetail.cases || []).filter(function(c){ return c.caseId === caseId; })[0];
  return row ? row.title : caseId;
}
function showPlanBatchResult(result, draft){
  var items = result.items || [];
  var exceptions = items.filter(function(item){ return item.outcome !== "saved"; });
  planBatchResultContext = draft;
  $("planBatchResultTitle").textContent = draft.requestUnknown ? "批量结果尚未确认" : "批量记录结果";
  $("planBatchResultSub").textContent = draft.requestUnknown
    ? "请求可能已部分或全部保存。重试会使用原请求凭据，只补未完成项，不重复写入已保存记录。"
    : "已保存 " + (result.succeeded || 0) + " 条，跳过 " + (result.skipped || 0)
      + " 条，保存失败 " + (result.failed || 0) + " 条。已保存结果不会重复写入。";
  $("planBatchResultList").innerHTML = exceptions.length
    ? exceptions.map(function(item){
        var label = item.outcome === "skipped" ? "已跳过" : "保存失败";
        return '<div class="plan-batch-result-item ' + (item.outcome === "failed" ? "failed" : "skipped") + '">'
          + '<div><b>' + esc(planCaseTitle(item.caseId) || "批量请求") + '</b><span>' + label + '</span></div>'
          + '<p>' + esc(item.message || item.errorCode || "未返回原因") + '</p></div>';
      }).join("")
    : '<p class="rep-empty">没有逐项异常。</p>';
  $("btnPlanBatchRetry").hidden = !planBatchRetry;
  $("btnPlanBatchRetry").textContent = draft.requestUnknown ? "重试原请求" : "重试保存失败项";
  $("btnPlanBatchResultFailures").hidden = !((draft.status === "failed" || draft.status === "blocked") && result.succeeded);
  UI.openModal($("dlgPlanBatchResult"));
}
function closePlanBatchResult(){
  planBatchResultContext = null;
  UI.closeModal($("dlgPlanBatchResult"));
}
function retryPlanBatchTechnical(){
  if(!planBatchRetry || planRunBusy) return;
  var draft = planBatchRetry;
  planBatchRetry = null;
  closePlanBatchResult();
  submitPlanBatchRun(draft);
}
/* 计划行内快标：通过/跳过一键落库；失败/阻塞需要备注与证据，打开执行弹框并预设结果 */
var planMarkBusy = {};
function markPlanCase(caseId, status){
  if(!planDetail || planMarkBusy[caseId]) return;
  var planId = planDetail.plan.id;
  if(status === "failed" || status === "blocked"){
    openRunDialog(caseId, {
      status: status,
      planId: planId,
      queue: (planDetail.cases || []).map(function(c){ return { id: c.caseId, done: !!c.result }; })
    });
    return;
  }
  planMarkBusy[caseId] = true;
  var seg = document.querySelector('[data-plan-mark-case="' + caseId + '"]');
  var box = seg ? seg.parentNode : null;
  if(box) box.classList.add("is-busy");
  var draft = { planId: planId, caseIds: [caseId], status: status, note: "", environment: runEnvSession || "", requestKey: newPlanBatchKey() };
  /* 请求体必须与重试路径（submitPlanBatchRun）完全一致：服务端按 {caseIds,status,note,environment}
     计算请求指纹，首发漏掉 note/environment 会让响应未知后的原凭据重试撞 409 */
  API.post("/api/test-plans/" + encodeURIComponent(planId) + "/runs", {
    caseIds: draft.caseIds, status: draft.status,
    note: draft.note || null, environment: draft.environment || null,
    requestKey: draft.requestKey
  })
    .then(function(result){
      delete planMarkBusy[caseId];
      if(box) box.classList.remove("is-busy");
      var retryIds = (result && result.items || []).filter(retryableBatchItem).map(function(item){ return item.caseId; });
      planBatchRetry = retryIds.length ? {
        planId: planId, caseIds: retryIds, status: status,
        note: draft.note, environment: draft.environment
      } : null;
      if(result && (result.failed || result.skipped)) showPlanBatchResult(result, draft);
      else toast("已记录为" + (STATUS_LABEL[status] || status), "fs");
      if(planDetail && planDetail.plan.id === planId) openPlanDetail(planId);
    }).catch(function(ex){
      delete planMarkBusy[caseId];
      if(box) box.classList.remove("is-busy");
      if(ex.network || !ex.code || ex.code >= 500 || ex.code === 409){
        draft.requestUnknown = true;
        planBatchRetry = draft;
        showPlanBatchResult({
          requested: 1, succeeded: 0, skipped: 0, failed: 1,
          items: [{ caseId: caseId, outcome: "failed", errorCode: "REQUEST_UNKNOWN", message: "响应未知，结果可能已保存。" }]
        }, draft);
      }else toast(ex.message || "记录失败", "bad");
      if(planDetail && planDetail.plan.id === planId) openPlanDetail(planId);
    });
}
function planFailureRows(){
  var rows = (planDetail && planDetail.cases || []).filter(function(c){
    return c.result === "failed" || c.result === "blocked";
  });
  if(planFailureFilter === "pending") rows = rows.filter(function(c){ return c.result === "failed" && !c.planRunBugTaskId; });
  if(planFailureFilter === "linked") rows = rows.filter(function(c){ return !!c.planRunBugTaskId; });
  if(planFailureRequiredOnly) rows = rows.filter(function(c){ return !!c.required; });
  return rows;
}
function openPlanFailureDrawer(filter){
  if(!planDetail) return;
  if(filter) planFailureFilter = filter;
  else {
    planFailureFilter = "all";
    planFailureRequiredOnly = false;
  }
  renderPlanFailures();
  UI.openModal($("dlgPlanFailures"));
}
function closePlanFailureDrawer(){
  UI.closeModal($("dlgPlanFailures"));
}
function renderPlanFailures(){
  if(!planDetail) return;
  var p = planDetail.plan;
  var all = (planDetail.cases || []).filter(function(c){ return c.result === "failed" || c.result === "blocked"; });
  var rows = planFailureRows();
  $("planFailuresTitle").textContent = "处理失败与阻塞";
  $("planFailuresSub").textContent = p.name + " · " + all.length + " 条异常 · 按计划内最近一次执行结果汇总";
  document.querySelectorAll("[data-plan-failure-filter]").forEach(function(b){
    var on = b.dataset.planFailureFilter === planFailureFilter;
    b.classList.toggle("primary", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  $("planFailureRequiredOnly").checked = planFailureRequiredOnly;
  $("planFailureCount").textContent = "当前 " + rows.length + " / " + all.length + " 条";
  if(!rows.length){
    $("planFailureList").innerHTML = UI.emptyState({
      icon: "checkCircle", title: all.length ? "没有符合筛选条件的异常" : "没有待处理的失败或阻塞",
      text: all.length ? "可切换筛选条件，或取消「只看必测」。" : "当前计划执行正常，可继续执行未完成用例。"
    });
    return;
  }
  var canExecute = p.status !== "done" && canExecuteCase(p.reqId);
  var canDefect = canFileDefect(p.reqId);
  $("planFailureList").innerHTML = rows.map(function(c){
    var bugId = c.planRunBugTaskId || "";
    var evidence = c.planRunEvidenceCount || 0;
    var actions = [];
    if(c.planRunId) actions.push('<button class="btn sm ghost" type="button" data-plan-failure-run="' + esc(c.caseId)
      + '" data-plan-failure-run-id="' + esc(c.planRunId) + '">查看执行记录</button>');
    if(c.result === "failed"){
      if(bugId) actions.push('<button class="btn sm" type="button" data-plan-failure-bug="' + esc(bugId) + '">查看缺陷</button>');
      else if(canDefect && c.planRunId) actions.push('<button class="btn sm primary" type="button" data-plan-failure-defect="'
        + esc(c.caseId) + '" data-plan-failure-run-id="' + esc(c.planRunId) + '">转缺陷</button>');
    }else if(canExecute){
      actions.push('<button class="btn sm primary" type="button" data-plan-failure-to-failed="' + esc(c.caseId) + '">标记失败并转缺陷</button>');
    }
    return '<article class="plan-failure-item">'
      + '<div class="plan-failure-item-head">' + statusBadgeHTML(c.result)
      + (c.required ? '<span class="plan-req-tag">发布必测</span>' : "")
      + '<b>' + esc(caseNoText(c)) + ' ' + esc(c.title) + '</b></div>'
      + '<p class="plan-failure-meta">' + esc(c.executedBy || "未记录执行人") + ' · ' + esc(fmtTs(c.executedAt) || "时间未记录")
      + (c.planRunEnvironment ? ' · ' + esc(cut(c.planRunEnvironment, 40)) : "") + '</p>'
      + (c.note ? '<p class="plan-failure-note">' + esc(c.note) + '</p>' : "")
      + '<div class="plan-failure-facts">'
      + (evidence ? '<span>' + evidence + ' 份失败证据</span>' : '<span>无失败证据</span>')
      + (bugId ? '<span>已关联缺陷：' + esc(cut(c.planRunBugTaskTitle || bugId, 28))
        + (c.planRunBugTaskStatus ? '（' + esc(c.planRunBugTaskStatus) + '）' : "") + '</span>' : "")
      + '</div><div class="plan-failure-actions">' + actions.join("") + '</div></article>';
  }).join("");
}
function continuePlanUnexecuted(){
  if(!planDetail) return;
  planSel = {};
  var n = 0;
  (planDetail.cases || []).forEach(function(c){
    if(!c.result){ planSel[c.caseId] = true; n++; }
  });
  closePlanFailureDrawer();
  renderPlanDetail();
  toast(n ? "已选 " + n + " 条未执行用例，可继续记录" : "没有未执行用例", n ? "fs" : "warn");
}

/* AI 分诊：把当前筛选下的失败/阻塞整理成一段只读提示词交给助手。
   执行结果与缺陷都不动，助手只按给出的行做分组、排序和转缺陷建议。 */
function planFailureTriagePrompt(){
  var p = planDetail.plan;
  var all = (planDetail.cases || []).filter(function(c){ return c.result === "failed" || c.result === "blocked"; });
  var rows = planFailureRows();
  var proj = reqNameOf(p.reqId);
  var head = "请帮我分诊测试计划「" + p.name + "」" + (proj ? "（项目：" + proj + "）" : "")
    + "里的失败与阻塞：共 " + all.length + " 条";
  if(rows.length !== all.length) head += "，当前筛选可见 " + rows.length + " 条";
  head += "。";
  var list = rows.slice(0, 8).map(function(c, i){
    var bits = [(i + 1) + ". " + caseNoText(c) + " " + c.title, c.result === "blocked" ? "阻塞" : "失败"];
    if(c.required) bits.push("发布必测");
    if(c.executedBy) bits.push("执行人 " + c.executedBy);
    if(c.planRunEnvironment) bits.push("环境 " + cut(c.planRunEnvironment, 30));
    if(c.planRunEvidenceCount) bits.push(c.planRunEvidenceCount + " 份失败证据");
    if(c.planRunBugTaskTitle) bits.push("已转缺陷「" + cut(c.planRunBugTaskTitle, 30) + "」" + (c.planRunBugTaskStatus ? "，状态 " + c.planRunBugTaskStatus : ""));
    else if(c.result === "failed") bits.push("尚未转缺陷");
    var line = bits.join("；");
    if(c.note) line += "\n   备注：" + cut(String(c.note).replace(/\s+/g, " "), 80);
    return line;
  });
  if(rows.length > list.length) list.push("（其余 " + (rows.length - list.length) + " 条未列出）");
  var body = rows.length ? list.join("\n") : "（当前筛选下没有可分析的失败项）";
  return head + "\n" + body
    + "\n请按可能的根因分组，并说明每组的判断依据；再按处理优先级排出先后（先看发布必测、阻塞和尚未转缺陷的），"
    + "指出哪些应该先转缺陷、哪些可能同一原因可以合并处理。只做只读分析：不要修改执行结果，也不要创建或更新缺陷；"
    + "不要编造未列出的用例、日志或数字。";
}
function runPlanFailureTriage(){
  if(!planDetail) return;
  if(!readAiPref()){
    toast("还没有可用的 AI：先在「个人设置 → AI 设置」里配置", "warn");
    return;
  }
  openAssistantLazy(planFailureTriagePrompt(), { send: true })
    .catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
}

var planReqBusy = {};
function togglePlanRequired(caseId, required){
  if(!planDetail || planReqBusy[caseId]) return;
  var planId = planDetail.plan.id;
  planReqBusy[caseId] = true;
  API.put("/api/test-plans/" + encodeURIComponent(planId) + "/cases/" + encodeURIComponent(caseId)
      + "/required?required=" + (required ? "true" : "false"), {})
    .then(function(){
      (planDetail.cases || []).forEach(function(c){ if(c.caseId === caseId) c.required = required; });
      renderPlanDetail();
      toast(required ? "已标记为发布必测" : "已取消发布必测", "fs");
    })
    .catch(function(ex){ toast(ex.message || "更新失败", "bad"); })
    .then(function(){ delete planReqBusy[caseId]; });
}
function planStatusTo(status){
  var p = planDetail && planDetail.plan;
  if(!p) return;
  var done = status === "done";
  var label = done ? "计划已完成并留痕" : (status === "running" ? "计划已开始执行" : "计划已回到草稿");
  var send = function(reason){
    API.put("/api/test-plans/" + encodeURIComponent(p.id) + "/status?status=" + encodeURIComponent(status)
      + (reason ? "&reason=" + encodeURIComponent(reason) : ""), {})
    .then(function(){
      toast(label, "fs");
      openPlanDetail(p.id);
    }).catch(function(ex){ toast(ex.message || "状态更新失败", "bad"); });
  };
  /* 已完成是快照：回退到草稿/执行中必须说明原因，服务端同样强校验并写审计 */
  if(p.status === "done" && !done){
    UI.showPrompt({
      title: "重新打开已完成计划",
      desc: "已完成计划的内容已冻结。回退后可以继续圈选用例与执行，本次回退会写入审计。",
      label: "回退原因",
      placeholder: "例如：发现必测用例漏跑，需要补充执行",
      maxLength: 200,
      okText: "确认回退"
    }).then(function(reason){
      if(reason == null) return;
      send(reason);
    });
    return;
  }
  send(null);
}
function exportPlanCsv(){
  var d = planDetail;
  if(!d) return;
  var rows = [["编号", "标题", "需求", "工作项", "发布必测", "分类", "优先级", "计划结果", "执行人", "执行时间", "备注"]];
  (d.cases || []).forEach(function(c){
    var tasks = (c.tasks || []).map(function(t){ return (itemNoText(t) || "WI") + " " + t.taskTitle; }).join("、");
    rows.push([caseNoText(c), c.title, c.demandTitle || "", tasks || "需求级覆盖", c.required ? "是" : "",
      c.module || "", c.priority || "",
      c.result ? (STATUS_LABEL[c.result] || c.result) : "未执行",
      c.executedBy || "", c.executedAt ? fmtTs(c.executedAt) : "", c.note || ""]);
  });
  downloadCsv("测试计划-" + d.plan.name + ".csv", rows);
  toast("已导出计划报告 CSV", "fs");
}

/* 新建 / 编辑计划 */
function openPlanDialog(id, targetReqId){
  editingPlanId = id || null;
  var p = null;
  if(id) for(var i = 0; i < plans.length; i++) if(plans[i].id === id) p = plans[i];
  editingPlanUpdatedAt = p && p.updatedAt ? p.updatedAt : null;
  planFormReqId = p && p.reqId ? p.reqId : (targetReqId || caseReqId || null);
  if(!planFormReqId){ toast("先选择项目，再新建测试计划", "warn"); return; }
  if(!canManageTestPlan(planFormReqId)){ toast("你对该项目没有测试计划维护权限，无法编辑测试计划", "warn"); return; }
  $("planFormTitle").textContent = (p ? "编辑测试计划" : "新建测试计划")
    + (caseScopeAll ? " · " + reqNameOf(planFormReqId) : "");
  $("pName").value = p ? p.name : "";
  $("fPlanName").classList.remove("invalid");
  $("pStart").value = p && p.plannedStart ? p.plannedStart : "";
  $("pEnd").value = p && p.plannedEnd ? p.plannedEnd : "";
  $("pNote").value = p && p.note ? p.note : "";
  fillPlanExecutor(p ? p.executorUserId : null);
  /* 编辑时先放入当前关联版本：版本列表未回来（或加载失败）就保存，也不会把关联清成 null */
  var keepVersion = p && p.versionId ? p.versionId : "";
  $("pVersion").innerHTML = '<option value="">不关联版本</option>' +
    (keepVersion ? '<option value="' + esc(keepVersion) + '">当前关联版本</option>' : "");
  $("pVersion").value = keepVersion;
  $("btnSavePlan").textContent = "保存";
  UI.openModal($("dlgPlan"), "input");
  var dialogSeq = ++planDialogSeq;
  API.getAllPages("/api/versions", { reqId: planFormReqId, includeCovering: 1 }).then(function(vs){
    if(dialogSeq !== planDialogSeq) return;
    var cur = $("pVersion").value;
    var html = '<option value="">不关联版本</option>', found = false;
    (vs || []).forEach(function(v){
      if(v.id === cur) found = true;
      html += '<option value="' + esc(v.id) + '">' + esc(v.name) + '</option>';
    });
    if(cur && !found) html += '<option value="' + esc(cur) + '">当前关联版本（不在列表中）</option>';
    $("pVersion").innerHTML = html;
    $("pVersion").value = cur;
  }).catch(function(){ /* 版本下拉失败不阻塞：保留当前关联 */ });
}
/* 执行人字段：隐藏 select 继续承载取值，按钮负责展示公司与打开统一浮层 */
function syncExecutorField(selId){
  var sel = $(selId), btn = $(selId + "Btn");
  if(!sel || !btn) return;
  var m = (rt.wsMembersCache || []).filter(function(x){ return x.userId === sel.value; })[0];
  var opt = m ? memberToOption(m) : null;
  var emptySub = selId === "runExecutor" ? "点击选择成员" : "未指派（不进「待我执行」）";
  btn.innerHTML = peopleFieldHTML(opt, "未指派", emptySub);
  btn.classList.toggle("is-empty", !opt);
  btn.disabled = !!sel.disabled;
  btn.setAttribute("aria-label", opt ? ("执行人：" + opt.name + "，点击修改") : "执行人：未指派，点击选择成员");
}
function openExecutorPicker(selId, title){
  var sel = $(selId), btn = $(selId + "Btn");
  if(!sel || !btn || btn.disabled) return;
  var me = rt.currentUser || {};
  var members = (rt.wsMembersCache || []).filter(function(m){ return (m.role || "member") !== "viewer"; });
  var cur = members.filter(function(m){ return m.userId === sel.value; })[0];
  openPeoplePicker({
    anchor:btn, title:title,
    options:members.map(memberToOption).filter(function(o){ return !!o.id; }),
    currentId:sel.value || "", currentName:cur ? (cur.displayName || cur.username || cur.userId) : "",
    allowClear:selId !== "runExecutor", clearLabel:"未指派",
    rec:{ params:{ role:"executor",
      title:(($("pName") && $("pName").value) || (planDetail && planDetail.plan && planDetail.plan.name) || ""),
      projectId:planFormReqId || (planDetail && planDetail.plan && planDetail.plan.reqId) || "" } },
    emptyText:"暂无可指派成员",
    foot:"执行人取当前空间成员；公司 / 部门 / 岗位仅展示。执行权限仍由服务端按项目校验。",
    onPick:function(o){
      sel.value = o ? o.id : "";
      syncExecutorField(selId);
    }
  });
}
["pExecutor", "pwExecutor", "runExecutor"].forEach(function(selId){
  var btn = $(selId + "Btn");
  if(btn) btn.addEventListener("click", function(){ openExecutorPicker(selId, selId === "runExecutor" ? "执行人" : "计划执行人"); });
});
/* 计划执行人：空间成员（非查看者）；服务端再校验该项目是否可测试 */
function fillPlanExecutor(current, selId){
  var sel = $(selId || "pExecutor");
  if(!sel) return;
  var me = rt.currentUser || {};
  var members = (rt.wsMembersCache || []).filter(function(m){ return (m.role || "member") !== "viewer"; });
  var opts = '<option value="">未指派（不进「待我执行」）</option>' + members.map(function(m){
    return '<option value="' + esc(m.userId) + '">' + esc(m.displayName || m.username || m.userId)
      + (m.userId === me.id ? "（我）" : "") + '</option>';
  }).join("");
  sel.innerHTML = opts;
  sel.value = current || "";
  syncExecutorField(selId || "pExecutor");
}
/* 新建计划支持两条入口：按版本（先接版本，自动带项目/名称/周期）或按项目（从用例库圈选）。
   全部项目下默认按版本；单项目下默认按项目，随时可切换。编辑仍走原单页表单 openPlanDialog */
function openPlanCreate(anchor){
  if(caseScopeAll){
    var targets = caseScopeVisibleProjects().filter(function(r){ return canManageTestPlan(r.id); });
    if(!targets.length){ toast("全部项目里没有可维护测试计划的项目，无法新建测试计划", "warn"); return; }
    startPlanWizard(null, { kind: "version" });
    return;
  }
  if(!caseReqId){ toast("先在上方选择一个项目，再新建测试计划", "warn"); if($("tcReq")) $("tcReq").focus(); return; }
  if(!canManageTestPlan(caseReqId)){ toast("你对该项目没有测试计划维护权限，无法新建测试计划", "warn"); return; }
  startPlanWizard(caseReqId);
}
var openPlanWizard = openPlanCreate;
/* ---------- 新建计划三步向导 ---------- */
var pwStep = 1, pwReqId = null, pwSaving = false, pwCaseTotal = 0;
var pwKind = "project", pwVersionGroups = null, pwVersionLoading = false, pwAutoName = "";
var pwVerSeq = 0, pwGroupSeq = 0, pwCaseSeq = 0;
var PW_VERSION_STATUS = { planned: "计划中", active: "进行中", partial: "部分发布" };
function startPlanWizard(reqId, opts){
  opts = opts || {};
  pwReqId = reqId || null;
  pwKind = opts.kind || (pwReqId ? "project" : "version");
  pwStep = 1;
  pwSaving = false;
  pwCaseTotal = 0;
  pwVersionGroups = null;
  pwVersionLoading = false;
  pwAutoName = "";
  $("pwName").value = "";
  $("fPwName").classList.remove("invalid");
  $("pwStart").value = "";
  $("pwEnd").value = "";
  $("pwNote").value = "";
  fillPlanExecutor("", "pwExecutor");
  $("pwVersion").innerHTML = '<option value="">不关联版本</option>';
  $("pwVersion").value = "";
  $("pwVersionPick").innerHTML = '<option value="">选择版本</option>';
  $("pwVersionPick").value = "";
  $("pwVersionMeta").textContent = "正在读取版本…";
  $("pwBringCases").checked = true;
  document.querySelector('input[name="pwMode"][value="project"]').checked = true;
  var kindRadio = document.querySelector('input[name="pwKind"][value="' + pwKind + '"]');
  if(kindRadio) kindRadio.checked = true;
  initPwProjects();
  syncPwKind();
  syncPwPane();
  UI.openModal($("dlgPlanWizard"), "input");
  if(pwKind === "version") loadPwVersionGroups();
  else if(pwReqId){ loadPwProjectVersions(pwReqId); loadPwCaseTotal(pwReqId); }
}
function initPwProjects(){
  var list = caseScopeVisibleProjects().filter(function(r){ return canManageTestPlan(r.id); });
  if(pwReqId){
    list = list.filter(function(r){ return r.id === pwReqId; });
    if(!list.length) list = [{ id: pwReqId, name: reqNameOf(pwReqId) || pwReqId }];
  }
  var sel = $("pwProject");
  sel.innerHTML = (pwReqId ? "" : '<option value="">选择项目</option>') + list.map(function(r){
    return '<option value="' + esc(r.id) + '">' + esc(r.name || reqNameOf(r.id) || r.id) + '</option>';
  }).join("");
  if(pwReqId) sel.value = pwReqId;
  else if(list.length === 1){ sel.value = list[0].id; pwReqId = list[0].id; }
  sel.disabled = !!pwReqId;
}
function syncPwKind(){
  var byVersion = pwKind === "version";
  $("pwTitle").textContent = byVersion ? "按版本新建测试计划" : "新建测试计划";
  $("pwProjectField").hidden = byVersion;
  $("pwVersionPickField").hidden = !byVersion;
  $("pwVersionField").hidden = byVersion;
  $("pwModes").hidden = byVersion;
  $("pwVersionCases").hidden = !byVersion;
  if(!byVersion && !pwReqId) $("pwMetaProject").textContent = "先选择项目";
}
/* 版本优先：跨项目版本按 versionId 合并，覆盖项目逐个标记有没有测试计划维护权限 */
function loadPwVersionGroups(){
  if(pwVersionLoading) return;
  pwVersionLoading = true;
  var seq = ++pwGroupSeq;
  API.getAllPages("/api/versions/cross-project").then(function(rows){
    if(seq !== pwGroupSeq) return;
    pwVersionLoading = false;
    pwVersionGroups = groupPwVersions(rows || []);
    renderPwVersionOptions();
  }).catch(function(ex){
    if(seq !== pwGroupSeq) return;
    pwVersionLoading = false;
    pwVersionGroups = [];
    $("pwVersionPick").innerHTML = '<option value="">版本加载失败</option>';
    $("pwVersionMeta").textContent = (ex.message || "版本加载失败") + "；可改用「按项目新建」。";
  });
}
function groupPwVersions(rows){
  var map = {}, out = [];
  rows.forEach(function(r){
    if(!r || !r.versionId) return;
    var status = String(r.versionStatus || "");
    if(status === "released" || status === "closed" || status === "canceled") return;
    var g = map[r.versionId];
    if(!g){
      g = { id: r.versionId, name: r.versionName || "未命名版本", status: status,
        startDate: r.startDate, targetDate: r.targetDate, projects: [] };
      map[r.versionId] = g;
      out.push(g);
    }
    var cov = (r.coverageProjects && r.coverageProjects.length)
      ? r.coverageProjects : [{ projectId: r.reqId, projectName: r.projectName }];
    cov.forEach(function(p){
      var pid = p.projectId;
      if(!pid || g.projects.some(function(x){ return x.id === pid; })) return;
      g.projects.push({ id: pid, name: p.projectName || reqNameOf(pid) || pid, canManage: canManageTestPlan(pid) });
    });
  });
  out.forEach(function(g){
    g.eligible = g.projects.filter(function(p){ return p.canManage; });
  });
  return out.filter(function(g){ return g.eligible.length; });
}
function renderPwVersionOptions(){
  var groups = pwVersionGroups || [];
  var prev = $("pwVersionPick").value;
  if(!groups.length){
    $("pwVersionPick").innerHTML = '<option value="">暂无可建计划的版本</option>';
    $("pwVersionMeta").textContent = "只列计划中 / 进行中的版本，且你需要对覆盖项目有测试计划维护权限；可改用「按项目新建」。";
    return;
  }
  $("pwVersionPick").innerHTML = '<option value="">选择版本</option>' + groups.map(function(g){
    var names = g.eligible.map(function(p){ return p.name; }).join("、");
    var label = g.name + (g.eligible.length > 1 ? "（" + g.eligible.length + " 个项目）" : "") + " · " + names;
    return '<option value="' + esc(g.id) + '">' + esc(cut(label, 60)) + '</option>';
  }).join("");
  $("pwVersionMeta").textContent = "只列计划中 / 进行中的版本；选择后自动带出覆盖项目、名称与周期。";
  if(prev && groups.some(function(g){ return g.id === prev; })){
    $("pwVersionPick").value = prev;
    pwVersionChanged();
  }
}
function pwSelectedVersion(){
  var id = $("pwVersionPick").value;
  var hit = null;
  (pwVersionGroups || []).some(function(g){ if(g.id === id){ hit = g; return true; } return false; });
  return hit;
}
function pwVersionChanged(){
  var g = pwSelectedVersion();
  var meta = $("pwVersionMeta");
  if(!g){
    meta.textContent = "选择版本后自动带出覆盖项目、名称与周期。";
    if($("pwName").value.trim() === pwAutoName){ $("pwName").value = ""; pwAutoName = ""; }
    if(pwStep === 3) renderPwReview();
    return;
  }
  var auto = cut(g.name + " 测试", 60);
  var cur = $("pwName").value.trim();
  if(!cur || cur === pwAutoName){ $("pwName").value = auto; pwAutoName = auto; }
  $("pwStart").value = g.startDate || "";
  $("pwEnd").value = g.targetDate || "";
  var skipped = g.projects.length - g.eligible.length;
  meta.textContent = (PW_VERSION_STATUS[g.status] || "计划中")
    + " · 覆盖 " + g.projects.map(function(p){ return p.name; }).join("、")
    + (skipped ? "；其中 " + skipped + " 个项目无维护权限，将跳过" : "")
    + " · " + (g.startDate || "未定开始") + " → " + (g.targetDate || "未定截止") + "。";
  if(pwStep === 3) renderPwReview();
}
function loadPwProjectVersions(reqId){
  var seq = ++pwVerSeq;
  API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(vs){
    if(seq !== pwVerSeq) return;
    var html = '<option value="">不关联版本</option>';
    (vs || []).forEach(function(v){ html += '<option value="' + esc(v.id) + '">' + esc(v.name) + '</option>'; });
    $("pwVersion").innerHTML = html;
  }).catch(function(){ /* 版本下拉失败不阻塞 */ });
}
function loadPwCaseTotal(reqId){
  if(!reqId){ $("pwMetaProject").textContent = "先选择项目"; return; }
  var seq = ++pwCaseSeq;
  $("pwMetaProject").textContent = "正在统计项目用例数…";
  API.get("/api/test-cases", { reqId: reqId, limit: 1 }).then(function(p){
    if(seq !== pwCaseSeq) return;
    pwCaseTotal = (p && p.total) || 0;
    $("pwMetaProject").textContent = "当前项目共 " + pwCaseTotal + " 条用例，将全部加入计划";
  }).catch(function(){
    if(seq !== pwCaseSeq) return;
    $("pwMetaProject").textContent = "用例数统计失败，创建时以实际为准";
  });
}
function syncPwPane(){
  [1, 2, 3].forEach(function(n){ $("pwPane" + n).hidden = n !== pwStep; });
  $("pwSteps").querySelectorAll("li").forEach(function(li){
    var n = Number(li.dataset.step);
    li.classList.toggle("on", n === pwStep);
    li.classList.toggle("done", n < pwStep);
  });
  $("pwPrev").hidden = pwStep === 1;
  $("pwNext").hidden = pwStep === 3;
  $("pwCreate").hidden = pwStep !== 3;
  if(pwStep === 3) renderPwReview();
}
function pwMode(){
  var r = document.querySelector('input[name="pwMode"]:checked');
  return r ? r.value : "project";
}
function pwVersionPlanNames(base, g){
  if(!base || !g) return [];
  return g.eligible.map(function(p){
    return cut(g.eligible.length > 1 ? p.name + " · " + base : base, 60);
  });
}
function renderPwReview(){
  var mode = pwMode();
  var modeLabel = { project: "整个项目（全部用例）", filter: "按条件筛选（创建后到用例列表圈选）", manual: "手动圈选（创建后在计划里逐条勾选）" }[mode];
  var verText = $("pwVersion").selectedOptions.length ? $("pwVersion").selectedOptions[0].textContent : "不关联版本";
  var exText = $("pwExecutor").selectedOptions.length ? $("pwExecutor").selectedOptions[0].textContent : "未指派";
  var start = $("pwStart").value, end = $("pwEnd").value;
  var rows = [];
  if(pwKind === "version"){
    var g = pwSelectedVersion();
    var base = $("pwName").value.trim();
    var names = pwVersionPlanNames(base, g);
    var nameText = "—";
    if(g && names.length){
      nameText = names.length === 1 ? names[0] : "项目名 · " + base + "（共 " + names.length + " 个）";
    }
    var skipped = g ? g.projects.length - g.eligible.length : 0;
    rows = [
      ["创建方式", "按版本新建"],
      ["版本", g ? g.name : "—"],
      ["覆盖项目", g ? g.eligible.map(function(p){ return p.name; }).join("、")
        + (skipped ? "（另有 " + skipped + " 个无维护权限，将跳过）" : "") : "—"],
      ["计划名称", nameText],
      ["用例范围", $("pwBringCases").checked ? "按版本带入用例（P0/P1 自动标记必测）" : "先建空计划"],
      ["执行人", exText],
      ["计划周期", (start || "未填") + " ~ " + (end || "未填")],
      ["说明", $("pwNote").value.trim() || "—"]
    ];
  }else{
    rows = [
      ["创建方式", "按项目新建"],
      ["计划名称", $("pwName").value.trim() || "—"],
      ["所属项目", reqNameOf(pwReqId)],
      ["圈选方式", modeLabel],
      ["关联版本", verText],
      ["执行人", exText],
      ["计划周期", (start || "未填") + " ~ " + (end || "未填")],
      ["说明", $("pwNote").value.trim() || "—"]
    ];
  }
  $("pwReview").innerHTML = rows.map(function(r){
    return '<li><span class="pw-review-label">' + esc(r[0]) + '</span><span class="pw-review-value">' + esc(r[1]) + '</span></li>';
  }).join("");
}
function pwCheckScope(){
  if(pwKind === "version"){
    if(!pwSelectedVersion()){ toast("请选择版本", "warn"); return false; }
  }else if(!pwReqId){
    toast("请选择项目", "warn"); return false;
  }
  return true;
}
function pwGoNext(){
  if(pwStep === 1){
    if(!pwCheckScope()) return;
    var name = $("pwName").value.trim();
    if(!name){ $("fPwName").classList.add("invalid"); toast("请填写计划名称", "warn"); return; }
    $("fPwName").classList.remove("invalid");
  }
  if(pwStep < 3){ pwStep++; syncPwPane(); }
}
function pwCreatePlan(){
  if(pwSaving) return;
  var name = $("pwName").value.trim();
  if(!pwCheckScope() || !name){
    pwStep = 1; syncPwPane();
    if(!name){ $("fPwName").classList.add("invalid"); toast("请填写计划名称", "warn"); }
    return;
  }
  if(pwKind === "version"){ pwCreateVersionPlans(); return; }
  var mode = pwMode();
  var body = {
    reqId: pwReqId,
    name: name,
    versionId: $("pwVersion").value || null,
    plannedStart: $("pwStart").value || null,
    plannedEnd: $("pwEnd").value || null,
    note: $("pwNote").value.trim() || null,
    executorUserId: $("pwExecutor") ? ($("pwExecutor").value || null) : null
  };
  pwSaving = true;
  setCaseBusy($("pwCreate"), true, "创建中…");
  API.post("/api/test-plans", body).then(function(p){
    var pid = p && p.id;
    if(!pid) throw new Error("创建失败：未返回计划 ID");
    /* 整个项目：把项目内全部用例一次性加入（上限 2000，超出提示去列表圈选） */
    if(mode === "project"){
      return API.getAllPages("/api/test-cases", { reqId: pwReqId }).then(function(items){
        var ids = (items || []).map(function(c){ return c.id; }).slice(0, 2000);
        if(!ids.length) return { plan: p, added: 0, capped: false };
        return API.post("/api/test-plans/" + encodeURIComponent(pid) + "/cases", { caseIds: ids })
          .then(function(added){ return { plan: p, added: added || 0, capped: pwCaseTotal > 2000 }; });
      });
    }
    return { plan: p, added: 0 };
  }).then(function(out){
    pwSaving = false;
    setCaseBusy($("pwCreate"), false);
    UI.closeModal($("dlgPlanWizard"));
    var plan = out.plan, pid = plan.id, reqId = plan.reqId || pwReqId;
    if(mode === "project"){
      toast("计划「" + cut(plan.name, 20) + "」已创建，加入 " + out.added + " 条用例"
        + (out.capped ? "（项目用例超过 2000，剩余请在列表中圈选）" : ""), "fs");
      openPlanInProject(reqId, pid);
    }else if(mode === "manual"){
      toast("计划「" + cut(plan.name, 20) + "」已创建；点「圈选用例」逐条勾选", "fs");
      openPlanInProject(reqId, pid);
    }else{
      /* 按条件筛选：切到该项目用例列表，用筛选 + 批量条「加入计划」完成圈选（与原型内嵌预览不同，登记为偏差） */
      toast("计划「" + cut(plan.name, 20) + "」已创建；在用例列表筛选后，点批量条「加入计划」", "fs");
      caseReqId = reqId;
      caseScopeAll = false;
      caseScopeValue = { all:false, sets:[], projects:[reqId] };
      caseAllProj = "";
      caseAllSet = "";
      syncReqSel();
      setTcMode("cases");
    }
    if(benchData) loadBench();
  }).catch(function(ex){
    pwSaving = false;
    setCaseBusy($("pwCreate"), false);
    toast(ex.message || "创建失败", "bad");
  });
}
/* 按版本新建：每个有权限的覆盖项目各建一个计划，标准版只有一个项目。
   已有同版本计划的项目跳过（避免重复建），可选把版本关联用例带入。 */
function pwCreateVersionPlans(){
  var g = pwSelectedVersion();
  if(!g){ toast("请选择版本", "warn"); return; }
  var base = $("pwName").value.trim();
  var targets = g.eligible.filter(function(p){ return canManageTestPlan(p.id); });
  if(!targets.length){ toast("该版本没有你可维护的覆盖项目", "warn"); return; }
  var bring = $("pwBringCases").checked;
  var start = $("pwStart").value || null, end = $("pwEnd").value || null;
  var note = $("pwNote").value.trim() || null;
  var executorUserId = $("pwExecutor") ? ($("pwExecutor").value || null) : null;
  var names = pwVersionPlanNames(base, g);
  var created = [], skipped = [], failed = [], added = 0;
  pwSaving = true;
  setCaseBusy($("pwCreate"), true, "创建中…");
  var chain = Promise.resolve();
  targets.forEach(function(p, idx){
    chain = chain.then(function(){
      return API.getAllPages("/api/test-plans", { reqId: p.id, versionId: g.id }).then(function(plans){
        var hit = (plans || []).filter(function(x){ return x.versionId === g.id; })[0];
        if(hit){ skipped.push({ reqId: p.id, planId: hit.id, name: hit.name }); return; }
        return API.post("/api/test-plans", {
          reqId: p.id, name: names[idx], versionId: g.id,
          plannedStart: start, plannedEnd: end, note: note, executorUserId: executorUserId
        }).then(function(plan){
          var pid = plan && plan.id;
          if(!pid) throw new Error("未返回计划 ID");
          created.push({ reqId: p.id, planId: pid, name: plan.name || names[idx] });
          if(!bring) return;
          return API.post("/api/test-plans/" + encodeURIComponent(pid) + "/version-cases", {})
            .then(function(out){ added += (out && out.added) || 0; });
        });
      });
    }).catch(function(ex){
      failed.push(p.name + "：" + (ex.message || "创建失败"));
    });
  });
  chain.then(function(){
    pwSaving = false;
    setCaseBusy($("pwCreate"), false);
    UI.closeModal($("dlgPlanWizard"));
    var parts = [];
    if(created.length) parts.push("新建 " + created.length + " 个计划");
    if(created.length && bring) parts.push("带入 " + added + " 条用例");
    if(skipped.length) parts.push("已有同版本计划跳过 " + skipped.length + " 个项目");
    if(failed.length) parts.push("失败 " + failed.length + " 个");
    if(!parts.length) parts.push("没有创建任何计划");
    toast(parts.join("，") + (failed.length ? "（" + failed[0] + "）" : ""),
      failed.length ? "warn" : "fs");
    refreshPlansQuiet();
    var total = created.length + skipped.length;
    if(total === 1 && !failed.length){
      var one = created[0] || skipped[0];
      openPlanInProject(one.reqId, one.planId);
    }
    if(benchData) loadBench();
  });
}
function savePlan(){
  if(planSaving) return;
  if(!planFormReqId || !canManageTestPlan(planFormReqId)){ toast("你对该项目没有测试计划维护权限，无法保存测试计划", "warn"); return; }
  var name = $("pName").value.trim();
  if(!name){ $("fPlanName").classList.add("invalid"); toast("请填写计划名称", "warn"); return; }
  var body = {
    reqId: planFormReqId,
    name: name,
    versionId: $("pVersion").value || null,
    plannedStart: $("pStart").value || null,
    plannedEnd: $("pEnd").value || null,
    note: $("pNote").value.trim() || null,
    executorUserId: $("pExecutor") ? ($("pExecutor").value || null) : null
  };
  if(editingPlanId && editingPlanUpdatedAt) body.updatedAt = editingPlanUpdatedAt;
  planSaving = true;
  setCaseBusy($("btnSavePlan"), true, "保存中…");
  var call = editingPlanId
    ? API.put("/api/test-plans/" + encodeURIComponent(editingPlanId), body)
    : API.post("/api/test-plans", body);
  call.then(function(){
    planSaving = false;
    setCaseBusy($("btnSavePlan"), false);
    UI.closeModal($("dlgPlan"));
    toast(editingPlanId ? "计划已更新" : "计划已创建", "fs");
    refreshPlansQuiet();
  }).catch(function(ex){
    planSaving = false;
    setCaseBusy($("btnSavePlan"), false);
    toast(ex.message || "保存失败", "bad");
  });
}
function deletePlan(id){
  var p = null;
  for(var i = 0; i < plans.length; i++) if(plans[i].id === id) p = plans[i];
  if(!p) return;
  if(!canManageTestPlan(p.reqId)){ toast("你对该项目没有测试计划维护权限，无法删除测试计划", "warn"); return; }
  UI.showConfirm({
    title: "删除测试计划",
    msg: "删除计划「" + esc(p.name) + "」？已登记的执行记录会保留在「用例」页的执行历史中，仅计划汇总随之删除。",
    okText: "删除计划"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/test-plans/" + encodeURIComponent(id)).then(function(){
      toast("计划已删除", "fs");
      refreshPlansQuiet();
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}

/* 圈选用例弹窗：服务端分页与筛选，只渲染当前页 */
function planPickQueryParams(offset, limit){
  var d = planDetail;
  return {
    reqId: d.plan.reqId,
    excludePlanId: d.plan.id,
    demandId: planPickDemand || null,
    q: planPickQuery.trim() || null,
    offset: offset || 0,
    limit: limit || PLAN_PICK_PAGE_SIZE,
    sort: "created",
    sortDir: "desc"
  };
}
function setPlanPickLoading(loading){
  planPickLoading = loading;
  $("btnPlanPickPrev").disabled = loading || planPickPage <= 0;
  $("btnPlanPickNext").disabled = loading || (planPickPage + 1) * PLAN_PICK_PAGE_SIZE >= planPickTotal;
  $("planPickDemand").disabled = loading;
  $("planPickSearch").disabled = loading;
  $("btnPlanPickAll").disabled = loading || !planPickCases.length;
  $("btnPlanPickDemandAll").disabled = loading || !Object.keys(planPickSel).length;
  syncPickCount();
}
function loadPlanPickPage(){
  var seq = ++planPickSeq;
  var query = planPickQueryParams(planPickPage * PLAN_PICK_PAGE_SIZE, PLAN_PICK_PAGE_SIZE);
  setPlanPickLoading(true);
  $("planPickList").innerHTML = UI.skeletonRows(5);
  $("planPickPageInfo").textContent = "正在加载…";
  API.get("/api/test-cases", query).then(function(page){
    if(seq !== planPickSeq) return;
    planPickCases = (page && page.items) || [];
    planPickTotal = (page && page.total) || 0;
    /* 池子变小（用例被删/移出项目）时当前页可能越界：夹回最后一页重取，避免停在空页 */
    var lastPage = Math.max(0, Math.ceil(planPickTotal / PLAN_PICK_PAGE_SIZE) - 1);
    if(planPickPage > lastPage){
      planPickPage = lastPage;
      loadPlanPickPage();
      return;
    }
    setPlanPickLoading(false);
    renderPlanPickList();
  }).catch(function(ex){
    if(seq !== planPickSeq) return;
    planPickCases = [];
    setPlanPickLoading(false);
    $("planPickList").innerHTML = UI.errorState(ex.message || "用例加载失败");
    $("planPickPageInfo").textContent = "加载失败";
  });
}
function loadPlanPickDemandOptions(){
  var seq = planPickSeq;
  var query = planPickQueryParams(0, 1);
  delete query.demandId;
  delete query.q;
  delete query.offset;
  delete query.limit;
  query.groupBy = "demand";
  API.get("/api/test-cases/groups", query).then(function(groups){
    if(seq !== planPickSeq) return;
    var list = (groups || []).filter(function(g){ return g && g.total > 0; });
    list.sort(function(a, b){
      if(a.key === "__none__") return 1;
      if(b.key === "__none__") return -1;
      return String(a.label || "").localeCompare(String(b.label || ""), "zh-CN");
    });
    var total = list.reduce(function(n, g){ return n + g.total; }, 0);
    $("planPickDemand").innerHTML = '<option value="">全部需求（' + total + '）</option>' + list.map(function(g){
      return '<option value="' + esc(g.key) + '">' + esc(g.label || "未关联需求") + '（' + g.total + '）</option>';
    }).join("");
    $("planPickDemand").value = planPickDemand;
    if($("planPickDemand").selectedIndex < 0){
      planPickDemand = "";
      $("planPickDemand").value = "";
    }
  }).catch(function(){
    if(seq !== planPickSeq) return;
    $("planPickDemand").innerHTML = '<option value="">全部需求</option>';
    $("planPickDemand").value = "";
  });
}
function openPlanPick(){
  var d = planDetail;
  if(!d) return;
  planPickSeq++;
  pickingPlan = false;
  planPickSel = {};
  planPickDemand = "";
  planPickQuery = "";
  planPickPage = 0;
  planPickTotal = 0;
  planPickCases = [];
  $("planPickSearch").value = "";
  $("planPickList").innerHTML = UI.skeletonRows(5);
  $("planPickCount").textContent = "";
  $("planPickPageInfo").textContent = "正在加载…";
  $("planPickSub").textContent = "从「" + (d.plan.name || "当前计划") + "」所属项目的用例库中挑选；翻页或筛选不会丢失已选。";
  UI.openModal($("dlgPlanPick"), "input");
  loadPlanPickPage();
  loadPlanPickDemandOptions();
}
function renderPlanPickList(){
  if(!planPickCases.length){
    var filtered = !!(planPickDemand || planPickQuery.trim());
    $("planPickList").innerHTML = '<p class="rep-empty">' + (filtered
      ? "没有符合当前筛选条件的可加入用例。"
      : "项目用例库里的用例都已在本计划中。要更多用例可先在「用例」页录入或 Excel / CSV 导入。") + '</p>';
  }else{
    $("planPickList").innerHTML = planPickCases.map(function(c){
      return '<label class="pick-row"><input type="checkbox" data-pick-case="' + esc(c.id) + '"'
        + (planPickSel[c.id] ? " checked" : "") + ' />'
        + statusBadgeHTML(c.latestStatus)
        + '<span class="pick-main"><b>' + esc(c.title) + '</b>'
        + '<small>' + esc([c.demandTitle || "未关联需求", c.module, c.priority || "—"].filter(Boolean).join(" · ")) + '</small></span></label>';
    }).join("");
  }
  var pages = Math.max(1, Math.ceil(planPickTotal / PLAN_PICK_PAGE_SIZE));
  $("planPickPageInfo").textContent = "第 " + (planPickPage + 1) + " / " + pages + " 页 · 当前筛选 " + planPickTotal + " 条";
  setPlanPickLoading(false);
  syncPickCount();
}
function syncPickCount(){
  var n = Object.keys(planPickSel).length;
  $("planPickCount").textContent = "已选 " + n + " 条 · 当前筛选可加入 " + planPickTotal + " 条";
  $("btnDoPlanPick").disabled = pickingPlan || planPickLoading || !n;
}
function doPlanPick(){
  if(pickingPlan || planPickLoading) return;
  var ids = Object.keys(planPickSel);
  if(!ids.length){ toast("先勾选要加入的用例", "warn"); return; }
  pickingPlan = true;
  setCaseBusy($("btnDoPlanPick"), true, "加入中…");
  API.post("/api/test-plans/" + encodeURIComponent(planDetail.plan.id) + "/cases", { caseIds: ids })
  .then(function(added){
    pickingPlan = false;
    setCaseBusy($("btnDoPlanPick"), false);
    UI.closeModal($("dlgPlanPick"));
    var n = added || 0;
    toast(n ? ("已加入 " + n + " 条用例" + (ids.length > n ? "（重复的已跳过）" : ""))
            : ("没有新增：选中的 " + ids.length + " 条都已在计划中"), n ? "fs" : "warn");
    openPlanDetail(planDetail.plan.id);
  }).catch(function(ex){
    pickingPlan = false;
    setCaseBusy($("btnDoPlanPick"), false);
    toast(ex.message || "加入失败", "bad");
  });
}

/* ---------- 按版本带入用例：版本 → 工作项 → 用例候选，差异预览后勾选加入 ---------- */
var vcPlanId = null, vcData = null, vcSel = {}, vcBusy = false, vcSeq = 0, vcOnDone = null;
/* 三类候选共用同一 offset/limit 分页；循环拉全避免静默只拿首页 */
function fetchVersionCasesAll(planId){
  var base = "/api/test-plans/" + encodeURIComponent(planId) + "/version-cases";
  var out = null, offset = 0, guard = 0, LIMIT = 100;
  function next(){
    return API.get(base, { offset: offset, limit: LIMIT }).then(function(d){
      d = d || {};
      if(!out){
        out = Object.assign({}, d, { newCases: [], already: [], missingTasks: [] });
      }
      out.newCases = out.newCases.concat(d.newCases || []);
      out.already = out.already.concat(d.already || []);
      out.missingTasks = out.missingTasks.concat(d.missingTasks || []);
      var maxTotal = Math.max(Number(d.newTotal || d.newCount || 0) || 0,
        Number(d.alreadyTotal || d.alreadyCount || 0) || 0,
        Number(d.missingTotal || 0) || 0);
      offset += LIMIT;
      guard++;
      if(offset < maxTotal && guard < 200) return next();
      out.newCount = out.newCases.length;
      out.alreadyCount = out.already.length;
      return out;
    });
  }
  return next();
}
function openVersionCaseImport(planId, versionId, opts){
  if(!planId){ toast("先打开一个测试计划", "warn"); return; }
  vcPlanId = planId;
  vcData = null;
  vcSel = {};
  vcBusy = false;
  vcOnDone = (opts && opts.onDone) || null;
  var seq = ++vcSeq;
  $("vcSub").textContent = "正在读取版本范围与候选用例…";
  $("vcSum").innerHTML = "";
  $("vcList").innerHTML = UI.skeletonRows(3);
  $("vcNotes").innerHTML = "";
  $("vcCount").textContent = "";
  $("vcSelectAll").checked = true;
  $("btnDoVersionCases").disabled = true;
  UI.openModal($("dlgVersionCases"), "#vcSelectAll");
  fetchVersionCasesAll(planId).then(function(d){
    if(seq !== vcSeq) return;
    vcData = d || {};
    (vcData.newCases || []).forEach(function(c){ if(c.caseId) vcSel[c.caseId] = true; });
    $("vcSub").textContent = "来源：" + (vcData.versionName || "计划关联版本")
      + " 已绑定的工作项 → 用例验证关系；已在计划内的用例不会重复新增。";
    renderVersionCaseImport();
  }).catch(function(ex){
    if(seq !== vcSeq) return;
    $("vcSub").textContent = "";
    $("vcList").innerHTML = UI.errorState(ex.message || "按版本带入用例加载失败");
  });
}
function renderVersionCaseImport(){
  var d = vcData || {};
  var fresh = d.newCases || [];
  var already = d.already || [];
  var missing = d.missingTasks || [];
  $("vcSum").innerHTML = '<span class="vc-stat pri"><b>' + fresh.length + '</b>新带入</span>'
    + '<span class="vc-stat"><b>' + already.length + '</b>已在计划，跳过</span>'
    + '<span class="vc-stat warn"><b>' + missing.length + '</b>工作项暂无关联用例</span>';
  if(!fresh.length){
    $("vcList").innerHTML = '<p class="rep-empty">该版本范围内没有可新带入的用例。'
      + (already.length ? '已有关联用例都在本计划中。' : '可在「用例」页为版本内工作项补充验证用例后再试。') + '</p>';
  }else{
    $("vcList").innerHTML = fresh.map(function(c){
      var pri = String(c.priority || "");
      var priCls = pri === "P0" ? "over" : (pri === "P1" ? "warn" : "mute");
      return '<label class="pick-row"><input type="checkbox" data-vc-case="' + esc(c.caseId) + '"'
        + (vcSel[c.caseId] ? " checked" : "") + ' />'
        + (pri ? '<span class="mini-tag ' + priCls + '">' + esc(pri) + '</span>' : "")
        + '<span class="pick-main"><b>' + esc(c.title || "未命名用例") + '</b>'
        + '<small>' + esc([caseNoText(c), c.taskTitle ? "验证工作项：" + c.taskTitle : ""].filter(Boolean).join(" · ")) + '</small></span>'
        + statusBadgeHTML(c.latestStatus) + '</label>';
    }).join("");
  }
  var notes = "";
  if(already.length){
    notes += '<details class="vc-note"><summary>已在计划内 ' + already.length + ' 条</summary>'
      + '<div class="vc-note-list">' + already.map(function(c){
          return '<span>' + esc([caseNoText(c), c.title].filter(Boolean).join(" ")) + '</span>';
        }).join("") + '</div></details>';
  }
  if(missing.length){
    notes += '<details class="vc-note"><summary>工作项暂无关联用例 ' + missing.length + ' 项</summary>'
      + '<div class="vc-note-list">' + missing.map(function(t){
          return '<span>' + esc(t.taskTitle || t.taskId || "") + '</span>';
        }).join("") + '</div></details>';
  }
  if(!already.length && !missing.length) notes = '<p class="foot-note">版本内工作项都已关联用例并纳入本计划。</p>';
  $("vcNotes").innerHTML = notes;
  syncVersionCaseCount();
}
/* 单条勾选只更新计数与按钮，不重绘列表，避免滚动位置和焦点丢失 */
function syncVersionCaseCount(){
  var d = vcData || {};
  var fresh = d.newCases || [];
  var selN = Object.keys(vcSel).length;
  var reqN = fresh.filter(function(c){ return c.caseId && vcSel[c.caseId] && (c.priority === "P0" || c.priority === "P1"); }).length;
  var afterN = (Number(d.planCaseCount) || 0) + selN;
  $("vcCount").textContent = "已选 " + selN + " / 可带入 " + fresh.length + " 条"
    + (reqN ? " · 其中 P0/P1 必测 " + reqN : "")
    + " · 加入后计划用例 " + afterN + " 条";
  $("vcSelectAll").checked = fresh.length > 0 && fresh.every(function(c){ return !!vcSel[c.caseId]; });
  $("btnDoVersionCases").disabled = selN === 0;
  $("btnDoVersionCases").textContent = selN ? "加入计划（" + selN + " 条）" : "加入计划";
}
function doVersionCaseImport(){
  if(vcBusy || !vcPlanId) return;
  var ids = Object.keys(vcSel);
  if(!ids.length){ toast("先勾选要带入的用例", "warn"); return; }
  vcBusy = true;
  setCaseBusy($("btnDoVersionCases"), true, "加入中…");
  API.post("/api/test-plans/" + encodeURIComponent(vcPlanId) + "/version-cases", { caseIds: ids })
  .then(function(out){
    vcBusy = false;
    setCaseBusy($("btnDoVersionCases"), false);
    UI.closeModal($("dlgVersionCases"));
    var added = (out && out.added) || 0;
    toast(added ? ("已带入 " + added + " 条用例，P0/P1 已自动标记发布必测") : "没有新增：所选用例都已在计划中", added ? "fs" : "warn");
    var cb = vcOnDone;
    vcOnDone = null;
    if(cb) cb(out);
    else if(tcMode === "plans"){ if(planDetail) openPlanDetail(planDetail.plan.id); else loadPlans(); }
  }).catch(function(ex){
    vcBusy = false;
    setCaseBusy($("btnDoVersionCases"), false);
    toast(ex.message || "带入失败", "bad");
  });
}

/* ---------- 智能回归范围：三组候选勾选后加入计划 ---------- */
var regPlan = null, regData = null, regSel = {}, regLayer = null, regSeq = 0, regBusy = false;

function openRegressionDrawer(plan){
  if(!plan || !plan.id){ toast("先打开一个测试计划", "warn"); return; }
  if(!plan.versionId){ toast("先给计划关联版本，才能按变更范围推荐回归用例", "warn"); return; }
  closeRegressionDrawer();
  regPlan = plan;
  regData = null;
  regSel = {};
  regBusy = false;
  var seq = ++regSeq;
  var layer = document.createElement("div");
  layer.className = "modal-layer side";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "智能回归范围");
  layer.innerHTML = '<div class="sheet reg-sheet">'
    + '<div class="sheet-head"><div><h2><span class="tag tag-plum" style="margin-right:6px">智能回归</span>推荐回归范围</h2>'
    + '<p class="desc">按本次版本变更、同模块近期失败与新需求覆盖缺口生成候选；只读生成，只加入你勾选的用例。</p></div>'
    + '<span class="sp"></span><button class="icon-btn sm" type="button" data-reg-close aria-label="关闭">×</button></div>'
    + '<div class="sheet-body"><div id="regIntro" class="reg-intro"></div>'
    + '<div id="regSummary" class="reg-summary"></div>'
    + '<div id="regList">' + UI.skeletonRows(4) + '</div></div>'
    + '<div class="sheet-foot"><span class="reg-foot-sum" id="regFoot">正在读取版本范围与历史执行…</span>'
    + '<span class="sp"></span><button class="btn sm ghost" type="button" data-reg-close>取消</button>'
    + '<button class="btn sm primary" type="button" data-reg-join disabled>加入计划</button></div>'
    + '</div>';
  document.body.appendChild(layer);
  regLayer = layer;
  UI.openModal(layer, "[data-reg-close]");
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-reg-close]")){ closeRegressionDrawer(); return; }
    var why = e.target.closest("[data-reg-why]");
    if(why){
      var box = why.parentNode.querySelector(".reg-why-text");
      if(box){ box.hidden = !box.hidden; why.setAttribute("aria-expanded", box.hidden ? "false" : "true"); }
      return;
    }
    var gap = e.target.closest("[data-reg-gap]");
    if(gap){
      var g = { id: gap.getAttribute("data-reg-gap"), title: gap.getAttribute("data-reg-gap-title") || "本需求" };
      var reqId = regPlan && regPlan.reqId;
      closeRegressionDrawer();
      setTimeout(function(){ openCaseCreateForDemand(reqId, g); }, 200);
      return;
    }
    var all = e.target.closest("[data-reg-all]");
    if(all){
      var rows = regActiveRows(all.getAttribute("data-reg-all"));
      rows.forEach(function(r){
        if(all.checked) regSel[r.caseId] = true;
        else delete regSel[r.caseId];
      });
      regRender();
      return;
    }
    var hit = e.target.closest("[data-reg-case]");
    if(hit){
      var id = hit.getAttribute("data-reg-case");
      if(hit.checked) regSel[id] = true; else delete regSel[id];
      regSync();
      return;
    }
    if(e.target.closest("[data-reg-join]")){ regJoin(); return; }
  });
  API.get("/api/test-plans/" + encodeURIComponent(plan.id) + "/regression-suggestions").then(function(d){
    if(seq !== regSeq || !regLayer) return;
    regData = d || {};
    /* 默认选中变更直连与历史失败里尚未在计划内的候选；覆盖缺口不可直接勾选 */
    (regData.direct || []).concat(regData.failed || []).forEach(function(r){
      if(r && r.caseId && !r.inPlan) regSel[r.caseId] = true;
    });
    regRender();
  }).catch(function(ex){
    if(seq !== regSeq || !regLayer) return;
    $("regList").innerHTML = UI.errorState(ex.message || "回归候选加载失败")
      + '<div style="text-align:center;margin-top:10px"><button class="btn sm ghost" type="button" data-reg-retry>重试</button></div>';
    $("regIntro").textContent = "";
    $("regSummary").innerHTML = "";
    $("regFoot").textContent = "候选加载失败，计划与已有用例不受影响";
    var retry = regLayer.querySelector("[data-reg-retry]");
    if(retry) retry.addEventListener("click", function(){ openRegressionDrawer(plan); });
  });
}
function closeRegressionDrawer(){
  if(!regLayer) return;
  var layer = regLayer;
  regLayer = null;
  regSeq++;
  UI.closeModal(layer);
  setTimeout(function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); }, 180);
}
function regActiveRows(key){
  var d = regData || {};
  var rows = key === "direct" ? (d.direct || []) : (d.failed || []);
  return rows.filter(function(r){ return r && r.caseId && !r.inPlan; });
}
function regCaseRowHTML(r){
  var pid = String(r.priority || "");
  var must = pid === "P0" || pid === "P1";
  var meta = [];
  if(r.moduleName) meta.push(esc(r.moduleName));
  if(r.demandTitle) meta.push("需求「" + esc(r.demandTitle) + "」");
  if(r.taskTitle) meta.push("工作项「" + esc(r.taskTitle) + "」");
  var meta2 = [];
  if(r.lastFailedAt) meta2.push("最近失败 " + esc(r.lastFailedAt));
  if(r.failCount) meta2.push("近 90 天失败 " + num(r.failCount) + " 次");
  return '<div class="reg-row' + (r.inPlan ? " is-locked" : "") + '">'
    + '<input type="checkbox" class="cbx" data-reg-case="' + esc(r.caseId) + '" aria-label="选择 ' + esc(r.title || r.caseId) + '"'
    + (r.inPlan ? " checked disabled" : (regSel[r.caseId] ? " checked" : "")) + ' />'
    + '<div class="reg-main"><div class="reg-title">' + esc(r.title || "未命名用例")
    + (r.caseNo ? '<span class="code">#' + esc(r.caseNo) + '</span>' : "")
    + (r.inPlan ? '<span class="tag tag-neutral">已在计划</span>' : "")
    + (must ? '<span class="tag tag-plum" title="加入后自动标记发布必测">必测</span>' : "")
    + '</div><div class="reg-meta">' + meta.join('<span class="sep">·</span>')
    + (meta.length && meta2.length ? '<span class="sep">·</span>' : "") + meta2.join('<span class="sep">·</span>')
    + (r.reason ? '<span class="sep">·</span><button class="reg-why" type="button" data-reg-why aria-expanded="false">为什么推荐</button>' : "")
    + '</div>'
    + (r.reason ? '<div class="reg-why-text" hidden>' + esc(r.reason) + '</div>' : "")
    + '</div><div class="reg-side">' + (pid ? '<b>' + esc(pid) + '</b>' : "")
    + (r.latestStatus ? esc(regStatusText(r.latestStatus)) : "") + '</div></div>';
}
function regStatusText(s){
  return { passed:"最近通过", failed:"最近失败", blocked:"最近阻塞", skipped:"最近跳过", untested:"未执行" }[s] || "";
}
function num(v){ var n = Number(v); return isNaN(n) ? 0 : n; }
function regGroupHTML(key, title, tone, sub, rows, gapRows){
  var active = rows.filter(function(r){ return r && r.caseId && !r.inPlan; });
  var selN = active.filter(function(r){ return regSel[r.caseId]; }).length;
  var head = '<div class="reg-head">';
  if(active.length){
    head += '<input type="checkbox" class="cbx" data-reg-all="' + key + '" aria-label="全选' + esc(title) + '"'
      + (selN === active.length ? " checked" : "") + ' />';
  }else{
    head += '<span style="width:16px"></span>';
  }
  head += '<b>' + esc(title) + '</b><span class="tag ' + tone + '">' + esc(sub) + '</span>'
    + '<span class="sp"></span><span class="chip">' + (gapRows ? gapRows.length + " 个需求" : rows.length + " 条"
      + (active.length ? " · 已选 " + selN : "")) + '</span></div>';
  if(gapRows){
    return '<section class="reg-group">' + head + gapRows.map(function(g){
      return '<div class="reg-row"><span></span><div class="reg-main">'
        + '<div class="reg-gap-title">' + esc(g.title || "未命名需求")
        + '<span class="tag tag-warning">无用例</span></div>'
        + '<div class="reg-meta">' + [esc(g.itemKind || "需求"),
            g.priority ? esc(String(g.priority)) : "", g.ownerName ? "负责人 " + esc(g.ownerName) : "",
            g.createdAt ? "创建于 " + esc(g.createdAt) : ""].filter(Boolean).join('<span class="sep">·</span>')
        + '</div></div>'
        + '<div class="reg-side"><button class="btn sm ghost" type="button" data-reg-gap="' + esc(g.demandId)
        + '" data-reg-gap-title="' + esc(g.title || "") + '">补用例</button></div></div>';
    }).join("") + '</section>';
  }
  if(!rows.length){
    return '<section class="reg-group">' + head + '<p class="foot-note" style="padding:12px 11px">这一组没有候选。</p></section>';
  }
  return '<section class="reg-group">' + head + rows.map(regCaseRowHTML).join("") + '</section>';
}
function regRender(){
  if(!regLayer || !regData) return;
  var d = regData, c = d.counts || {}, cov = d.coverage || {};
  $("regIntro").textContent = "来源：版本「" + (d.versionName || "当前版本") + "」的工作项 → 用例验证关系，以及同模块近 90 天失败记录。"
    + (d.generatedAt ? "候选生成于 " + d.generatedAt + "。" : "");
  var fresh = regActiveRows("direct").length + regActiveRows("failed").length;
  var miss = num(cov.missing);
  $("regSummary").innerHTML = '<span class="tag tag-plum">规则推荐 · 只读</span>'
    + '<span class="v">建议加入 ' + fresh + ' 条</span>'
    + '<span class="sub">变更直连 ' + (d.direct || []).length + ' · 历史失败 ' + (d.failed || []).length
    + ' · 已排除计划内 ' + num(c.already) + ' 条</span>'
    + '<span class="sp"></span>'
    + '<span class="sub">覆盖 ' + num(cov.covered) + ' / ' + num(cov.demands) + ' 个版本需求'
    + (miss ? ' · <b>' + miss + ' 个需求还没有用例</b>' : '') + '</span>';
  var html = regGroupHTML("direct", "变更直连", "tag-plum", "本次改动直接关联", d.direct || [])
    + regGroupHTML("failed", "同模块历史失败", "tag-warning", "近期失败过，建议重跑", d.failed || [])
    + (miss || (d.gaps || []).length
      ? regGroupHTML("gaps", "覆盖缺口", "tag-info", "不直接加入计划，先补用例", [], d.gaps || [])
      : "");
  if(!fresh && !miss){
    html = '<div class="reg-empty"><span class="big">' + icon("checkCircle", 28) + '</span>'
      + '<b>没有需要新增的回归候选</b><p>本版本的变更用例都已在计划内，也没有同模块近期失败记录。</p></div>';
  }else{
    var notes = (d.notes || []).map(function(n){ return '<span>' + esc(n) + '</span>'; }).join("");
    if(notes) html += '<p class="foot-note" style="margin-top:10px">' + notes + '</p>';
  }
  $("regList").innerHTML = html;
  regSync();
}
function regSync(){
  if(!regLayer) return;
  var rows = (regData ? (regData.direct || []).concat(regData.failed || []) : [])
    .filter(function(r){ return r && r.caseId && !r.inPlan; });
  var n = 0, must = 0;
  rows.forEach(function(r){ if(regSel[r.caseId]){ n++; if(r.priority === "P0" || r.priority === "P1") must++; } });
  regLayer.querySelectorAll("[data-reg-all]").forEach(function(box){
    var act = regActiveRows(box.getAttribute("data-reg-all"));
    var on = act.filter(function(r){ return regSel[r.caseId]; }).length;
    box.checked = !!act.length && on === act.length;
    box.indeterminate = on > 0 && on < act.length;
  });
  var join = regLayer.querySelector("[data-reg-join]");
  join.disabled = regBusy || !n;
  join.textContent = regBusy ? "加入中…" : (n ? "加入计划（" + n + " 条）" : "加入计划");
  var cov = (regData && regData.coverage) || {};
  $("regFoot").innerHTML = "已选 <b>" + n + "</b> 条"
    + (must ? " · 其中 P0/P1 必测 <b>" + must + "</b> 条" : "")
    + " · 覆盖 <b>" + num(cov.covered) + "/" + num(cov.demands) + "</b> 个变更需求";
}
function regJoin(){
  if(regBusy || !regPlan || !regData) return;
  var ids = [];
  (regData.direct || []).concat(regData.failed || []).forEach(function(r){
    if(r && r.caseId && !r.inPlan && regSel[r.caseId] && ids.indexOf(r.caseId) < 0) ids.push(r.caseId);
  });
  if(!ids.length){ toast("先勾选要加入计划的用例", "warn"); return; }
  regBusy = true;
  regSync();
  API.post("/api/test-plans/" + encodeURIComponent(regPlan.id) + "/regression-cases", { caseIds: ids }).then(function(out){
    regBusy = false;
    var added = num(out && out.added), reqN = num(out && out.required);
    var pid = regPlan.id;
    closeRegressionDrawer();
    toast(added ? ("已加入 " + added + " 条用例" + (reqN ? "，其中 " + reqN + " 条自动标记发布必测" : ""))
      : "没有新增：所选用例都已在计划中", added ? "fs" : "warn");
    if(planDetail && planDetail.plan && planDetail.plan.id === pid) openPlanDetail(pid);
  }).catch(function(ex){
    regBusy = false;
    regSync();
    toast(ex.message || "加入失败", "bad");
  });
}

/* ---------- 用例导入导出（Excel / CSV） ---------- */

/* 格式与范围写进菜单（Excel / CSV × 当前筛选 / 所选 / 项目全部），
   Excel 默认并记住上次选择；筛选与所选都含未加载的行。模板放在「导入」菜单里，
   因为它是导入的前置动作，而不是导出产物。 */
var TC_EXPORT_FMT_KEY = "hg.tcExportFmt";
var tcExportFmt = "xlsx";
try{ if(localStorage.getItem(TC_EXPORT_FMT_KEY) === "csv") tcExportFmt = "csv"; }catch(e){}
function tcExportExt(fmt){ return fmt === "csv" ? ".csv" : ".xlsx"; }
function renderExportMenu(){
  var el = $("tcExportMenu");
  if(!el) return;
  var n = caseSelCount();
  var fmt = tcExportFmt;
  el.innerHTML = '<div class="menu-title">导出测试用例</div>'
    + '<div class="tc-export-fmt"><span class="seg mini" role="group" aria-label="导出格式">'
    +   '<button type="button" data-tc-export-fmt="xlsx" aria-pressed="' + (fmt === "xlsx") + '">Excel</button>'
    +   '<button type="button" data-tc-export-fmt="csv" aria-pressed="' + (fmt === "csv") + '">CSV</button>'
    + '</span></div>'
    + '<button class="menu-item" type="button" data-tc-export="filter">' + icon("filter", 13)
    +   '<span>导出当前筛选结果</span><span class="k">' + caseTotal + '</span></button>'
    + '<button class="menu-item" type="button" data-tc-export="ids"' + (n ? "" : " disabled") + '>'
    +   icon("check", 13) + '<span>导出所选</span><span class="k">' + n + '</span></button>'
    + '<button class="menu-item" type="button" data-tc-export="all">' + icon("download", 13)
    +   '<span>导出项目全部</span><span class="k">' + ((stats && stats.total) || 0) + '</span></button>'
    + '<div class="menu-note">' + (fmt === "csv" ? "CSV 不含样式；" : "Excel 含表头样式、列宽与执行结果列；")
    +   '筛选与所选都包含未加载的行；一次最多 2000 条。</div>';
}
function renderImportMenu(){
  var el = $("tcImportMenu");
  if(!el) return;
  el.innerHTML = '<div class="menu-title">导入测试用例</div>'
    + '<button class="menu-item" type="button" data-tc-import="wizard">' + icon("upload", 13)
    +   '<span>从文件导入…</span><span class="k">先预检</span></button>'
    + '<button class="menu-item" type="button" data-tc-import="direct">' + icon("upload", 13)
    +   '<span>直接导入</span><span class="k">无表头旧格式</span></button>'
    + '<div class="menu-sep"></div>'
    + '<button class="menu-item" type="button" data-tc-template="xlsx">' + icon("download", 13)
    +   '<span>下载 Excel 导入模板</span><span class="k">推荐</span></button>'
    + '<button class="menu-item" type="button" data-tc-template="csv">' + icon("download", 13)
    +   '<span>下载 CSV 导入模板</span></button>'
    + '<div class="menu-note">推荐先预检：自动对应列、失败行可下载修正；直接导入适合列名不规范或没有表头的旧表格。模板含示例行与「填写说明」页。</div>';
}
function csvQuery(params){
  var parts = [];
  Object.keys(params || {}).forEach(function(k){
    var v = params[k];
    if(v === null || v === undefined || v === "") return;
    if(Array.isArray(v)){
      if(!v.length) return;
      v = v.join(",");
    }
    parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
  });
  if(window.CURRENT_WORKSPACE) parts.push("workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE));
  return parts.length ? "?" + parts.join("&") : "";
}
function downloadCasesFile(path, params, filename){
  fetch(API.url(path + csvQuery(params)), { credentials: "same-origin" }).then(function(res){
    if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
    if(!res.ok){
      return res.json().catch(function(){ return null; }).then(function(j){
        throw new Error((j && j.message) || "导出失败");
      });
    }
    return res.blob();
  }).then(function(blob){
    var u = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = u;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(u); }, 1500);
    toast("已导出 " + filename, "fs");
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
function exportCases(scope){
  if(caseScopeAll && !caseAllProj){ toast("导出需要先切到单个项目，或先在左侧选中一个项目", "warn"); return; }
  if(!caseAllEffectiveReq()){ toast("先选择项目", "warn"); return; }
  scope = scope || "all";
  var ext = tcExportExt(tcExportFmt);
  var base = "/api/test-cases/export" + ext;
  var proj = reqNameOf(caseAllEffectiveReq());
  if(scope === "ids"){
    if(!caseHasSel()){ toast("请先勾选要导出的用例", "warn"); return; }
    /* 全选筛选结果时没有明确 ID 列表，改用「筛选 + 排除」口径，与批量动作一致 */
    if(caseSelAll){
      var q = caseSelectionFilter();
      q.scope = "filter";
      q.excludeIds = Object.keys(caseExclude);
      downloadCasesFile(base, q, "测试用例-" + proj + "-所选" + ext);
      return;
    }
    downloadCasesFile(base, { scope: "ids", ids: caseSelIds() }, "测试用例-" + proj + "-所选" + ext);
    return;
  }
  if(scope === "filter"){
    var f = caseFilterQuery();
    f.scope = "filter";
    downloadCasesFile(base, f, "测试用例-" + proj + "-筛选结果" + ext);
    return;
  }
  downloadCasesFile(base, { reqId: caseAllEffectiveReq() }, "测试用例-" + proj + ext);
}
/* Excel 在中文 Windows 上默认导出的 CSV 是 GBK：先按 UTF-8 严格解码，失败再退 GBK */
function readCsvFile(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onload = function(){
      var buf = new Uint8Array(reader.result || new ArrayBuffer(0));
      var text;
      try{
        text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
      }catch(e){
        try{ text = new TextDecoder("gbk").decode(buf); }
        catch(e2){ text = new TextDecoder("utf-8").decode(buf); }
      }
      resolve(String(text || "").replace(/^\uFEFF/, ""));
    };
    reader.onerror = function(){ reject(new Error("读取文件失败")); };
    reader.readAsArrayBuffer(file);
  });
}
/* Excel 文件以 base64 提交：按块转二进制字符串，避免大文件触发参数上限 */
function readFileBase64(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onload = function(){
      var bytes = new Uint8Array(reader.result || new ArrayBuffer(0));
      var chunks = [];
      for(var i = 0; i < bytes.length; i += 0x8000){
        chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
      }
      try{ resolve(btoa(chunks.join(""))); }
      catch(e){ reject(new Error("读取文件失败")); }
    };
    reader.onerror = function(){ reject(new Error("读取文件失败")); };
    reader.readAsArrayBuffer(file);
  });
}
function showImportResult(r){
  r = r || {};
  var failed = r.failed || 0;
  var msg = "导入完成：新增 " + (r.created || 0) + " 条";
  if(failed) msg += "，失败 " + failed + " 条";
  /* skipped 是没填标题的行，不是条数超限：超限会直接报错不返回结果 */
  if(r.skipped) msg += "，无标题跳过 " + r.skipped + " 条";
  if(r.renumbered) msg += "；原编号未保留，已按项目重新分配";
  if(r.ignored && r.ignored.length){
    msg += "；忽略列：" + r.ignored.slice(0, 3).join("、") + (r.ignored.length > 3 ? " 等" : "");
  }
  toast(msg, failed ? "warn" : "fs");
  if(r.errors && r.errors.length){
    /* 后端错误明细是 {row, message}，按「第 N 行：原因」逐条渲染；明细固定最多 20 条，
       超过时补一行说明总失败数，避免看明细以为只有这些错 */
    var lines = r.errors.map(function(e){
      return esc("第 " + e.row + " 行：" + (e.message || "写入失败"));
    });
    var more = failed > lines.length
      ? '<br>…共 ' + failed + ' 行失败，此处仅显示前 ' + lines.length + ' 条。' : "";
    UI.showConfirm({
      title: "导入明细",
      msg: "以下行未导入：<br>" + lines.join("<br>") + more,
      danger: false, okText: "知道了", cancelText: "关闭"
    });
  }
  loadCases();
}
function importCasesFile(file){
  /* 概览下没有唯一项目；收窄到项目后按该项目导入 */
  if(caseScopeAll && !caseAllProj){ toast("导入需要先切到单个项目", "warn"); return; }
  if(!caseReqId){ toast("先选择项目", "warn"); return; }
  var excel = /\.(xlsx|xls)$/i.test(file.name || "");
  var limit = (excel ? 8 : 2) * 1024 * 1024;
  if(file.size > limit){
    toast((excel ? "Excel 文件超过 8MB" : "CSV 超过 2MB") + " 上限，请拆分后导入", "warn");
    return;
  }
  var post;
  if(excel){
    post = readFileBase64(file).then(function(b64){
      return API.post("/api/test-cases/import.xlsx?reqId=" + encodeURIComponent(caseReqId), { file: b64 });
    });
  } else {
    post = readCsvFile(file).then(function(text){
      if(!text.trim()){ toast("CSV 内容为空", "warn"); return null; }
      return API.post("/api/test-cases/import?reqId=" + encodeURIComponent(caseReqId), { csv: text });
    });
  }
  post.then(function(r){
    if(r) showImportResult(r);
  }).catch(function(ex){ toast(ex.message || "导入失败", "bad"); });
}

/* ---------- 左侧面板：项目目录（单归属）与分组（多归属） ----------
   目录回答「这条用例属于哪个功能域」：单归属，计数不重叠，用于归类、筛选与分组统计；
   分组回答「这批用例服务于哪次测试目的」：计数可重叠，删分组不删用例。 */

var caseSetsReq = null;
var caseSetsLoading = false;
var caseSetsError = "";
var caseDropEl = null;
var dirBusy = false;
var editingSetId = null;
var setSaving = false;
var setPickSel = "";
var setPickBusy = false;
var setDialogParent = "";   /* 在某个父分组下新建时暂存父组 id；编辑时为空 */
var setDialogParentVis = ""; /* 子分组继承的可见范围（继承后弹窗里不可改） */
var caseSetDrag = null;     /* 正在拖动的分组：{id,name,target,action} */
var caseDirDrag = null;     /* 正在拖动的目录节点：{id,name,target,action} */
var reorderBusy = false;

/* 左栏只回答「这批用例服务于哪次测试目的」：自定义分组可多归属、可嵌套。
   目录是单归属的功能域归类，已收进顶部筛选，不再占左栏。 */
function toggleSidePanel(show){
  caseSide = show ? "set" : "";
  if(caseSide){ if(caseScopeAll) ensureCaseAllSets(); else loadCaseSets(); }
  syncSidePanel();
  syncQueryBar();
}
function syncSidePanel(){
  var panel = $("tcSidePanel"), wrap = $("tcCasesWrap");
  if(!panel || !wrap) return;
  var show = tcMode === "cases" && !!caseSide && (caseScopeAll || !!caseReqId);
  panel.hidden = !show;
  wrap.classList.toggle("has-side", show);
  if(!show){ closeTcSetCtx(); return; }
  if(caseScopeAll){
    /* 全部项目：项目 > 分组两级树，按项目缓存分组；只读导航 */
    ensureCaseAllSets();
    renderAllSetPanel();
    return;
  }
  /* 左栏默认展开：首次进入项目就取分组，不用等用户再点一次 */
  if(caseSetsReq !== caseReqId) loadCaseSets();
  renderSetPanel();
}
/* 目录 / 分组变更后统一刷新：目录计数随列表回来，分组计数要单独再取一次 */
function afterStructureChange(){
  var sets = caseSetsReq === caseReqId ? loadCaseSets(true) : Promise.resolve(caseSets);
  /* 收窄态下改了分组 / 成员：该项目在全部项目树里的缓存要失效，
     否则切回侧栏看到的还是旧的分组与计数 */
  if(caseScopeAll && caseReqId){
    delete caseAllSets[caseReqId];
    loadCaseSetsAll(false);
  }
  loadCasesKeepingScroll();
  return sets;
}
/* 分组写操作后的刷新：全部项目下只作废并重取该项目的树缓存，
   列表口径不变（不触发 caseReqId 那一套单项目刷新） */
function afterSetOp(reqId){
  if(!reqId) return afterStructureChange();
  delete caseAllSets[reqId];
  loadCaseSetsAll(false);
  if(caseAllNarrow()) syncScopeBar();
  return Promise.resolve();
}

/* ---------- 项目目录面板 ---------- */

/* 目录计数是项目内全量（服务端 tree 不带筛选），与筛选下拉的「命中数」口径不同，脚注写明 */
function dirNoneCount(){
  var used = 0;
  (caseModuleNodes || []).forEach(function(n){ used += n.caseCount || 0; });
  return Math.max(0, ((stats && stats.total) || 0) - used);
}
function dirNodeOpen(n){ return caseDirOpen[n.id] !== false; }
function dirHasKids(id){
  for(var i = 0; i < caseModuleNodes.length; i++) if(caseModuleNodes[i].parentId === id) return true;
  return false;
}
function dirVisibleNodes(){
  var nodes = caseModuleNodes || [];
  var byId = {};
  nodes.forEach(function(n){ byId[n.id] = n; });
  var q = (caseDirQuery || "").trim().toLowerCase();
  if(!q){
    return nodes.filter(function(n){
      var p = n.parentId, guard = 0;
      while(p && byId[p] && guard++ <= nodes.length){
        if(!dirNodeOpen(byId[p])) return false;
        p = byId[p].parentId;
      }
      return true;
    });
  }
  /* 搜索命中时保留祖先链：子节点脱离父目录就看不出归属 */
  var keep = {};
  nodes.forEach(function(n){
    if(String(n.name || "").toLowerCase().indexOf(q) < 0) return;
    keep[n.id] = true;
    var p = n.parentId, guard = 0;
    while(p && byId[p] && guard++ <= nodes.length){ keep[p] = true; p = byId[p].parentId; }
  });
  return nodes.filter(function(n){ return keep[n.id]; });
}
/* 目录弹层：筛选入口在顶栏，目录的增删改与拖拽排序也在这里完成（单归属，拖入＝移动） */
function syncDirBtn(){
  var box = $("tcDirFilter"), btn = $("tcDirBtn"), label = $("tcDirBtnLabel");
  if(!box || !btn) return;
  var show = tcMode === "cases" && !caseScopeAll && !!caseReqId;
  box.hidden = !show;
  var on = moduleFilter !== "all";
  btn.classList.toggle("soft", on);
  /* 入口只放叶子名，全路径放 title：筛选条宽度有限，路径一长就把目录名截没了 */
  var path = moduleFilter === "__none" ? "未归类" : (modulePathOf(moduleFilter) || "未归类");
  var leaf = path.split(" / ").pop();
  if(label) label.textContent = on ? "目录：" + cut(leaf, 14) : "目录：全部";
  var projName = caseReqId ? reqNameOf(caseReqId) : "";
  btn.title = on
    ? "当前只显示「" + projName + "」下「" + path + "」的用例；点击更换或清除目录，并可维护目录"
    : "按「" + projName + "」的项目目录筛选用例；新建、改名与删除目录也在弹层里";
  btn.setAttribute("aria-expanded", UI.popOpen($("tcDirMenu")) ? "true" : "false");
}
function renderDirPanel(){
  var menu = $("tcDirMenu");
  if(!menu) return;
  var search = $("tcDirSearch");
  if(search && search !== document.activeElement && search.value !== caseDirQuery) search.value = caseDirQuery;
  var newBtn = $("tcDirNewBtn");
  if(newBtn) newBtn.hidden = !isWritable();
  renderDirList();
  renderDirFoot();
}
function renderDirList(){
  var list = $("tcDirList");
  if(!list) return;
  var q = (caseDirQuery || "").trim();
  var html = dirSpecialRowHTML("all", "全部用例", (stats && stats.total) || 0, false, "不限目录：显示项目内全部用例");
  var nodes = dirVisibleNodes();
  if(!caseModuleNodes.length){
    html += '<p class="tc-side-empty">' + (isWritable() ? "还没有目录节点，点上方「新建」建第一个。" : "该项目还没有目录节点。") + '</p>';
  }else if(!nodes.length){
    html += '<p class="tc-side-empty">没有匹配「' + esc(q) + '」的目录。</p>';
  }else{
    html += nodes.map(function(n){ return dirNodeRowHTML(n); }).join("");
  }
  html += dirSpecialRowHTML("__none", "未归类", dirNoneCount(), true, "没有挂到任何目录节点的用例");
  list.innerHTML = html;
}
function renderDirFoot(){
  var foot = $("tcDirFoot");
  if(!foot) return;
  foot.innerHTML = '<button class="tc-side-switch' + (caseModuleSub ? " on" : "") + '" type="button" id="tcDirSub"'
    + ' role="switch" aria-checked="' + (caseModuleSub ? "true" : "false") + '">'
    + '<span class="sw-box">' + (caseModuleSub ? icon("check", 11) : "") + '</span>显示子目录用例</button>'
    + '<p class="tc-side-note">单归属：一条用例只属一个目录节点；计数为项目内全部用例。目录层级不限，只禁止成环，拖拽节点可改层级。</p>';
}
function dirToggleHTML(id, hasKids, open, name){
  if(!hasKids) return '<span class="tc-dir-toggle ph"></span>';
  return '<button class="tc-dir-toggle" type="button" data-tc-dir-toggle="' + esc(id) + '"'
    + ' aria-expanded="' + (open ? "true" : "false") + '" aria-label="' + (open ? "折叠 " : "展开 ") + esc(name) + '">'
    + icon("chevronRight", 12) + '</button>';
}
/* 层级不限后缩进按 level 算，超过 8 层不再加深，避免把目录名挤没；悬停 title 仍给全路径 */
function dirIndentPx(level){ return Math.min(8, Math.max(0, (level || 1) - 1)) * 14; }
function dirNodeRowHTML(n){
  var on = moduleFilter === n.id;
  var open = dirNodeOpen(n);
  var count = caseModuleSub ? (n.subtreeCount || 0) : (n.caseCount || 0);
  var path = modulePathOf(n.id);
  return '<div class="tc-dir-node lv' + n.level + (on ? " on" : "") + '" style="margin-left:' + dirIndentPx(n.level) + 'px" data-tc-dir="' + esc(n.id) + '"'
    + (isWritable() ? ' draggable="true" data-tc-dir-drag="' + esc(n.id) + '"' : "") + '>'
    + dirToggleHTML(n.id, dirHasKids(n.id), open, n.name)
    + '<button class="tc-dir-pick" type="button" data-tc-dir-pick="' + esc(n.id) + '" aria-pressed="' + (on ? "true" : "false") + '"'
    + ' title="' + esc(path) + ' · ' + count + ' 条' + (caseModuleSub ? "（含子目录）" : "（仅本节点）") + '">'
    + icon("folder", 13) + '<span class="tc-dir-name">' + esc(n.name) + '</span>'
    + '<span class="tc-dir-n">' + count + '</span></button>'
    + (isWritable() ? '<span class="tc-dir-acts">'
      + '<button class="icon-btn sm" type="button" data-tc-dir-add="' + esc(n.id) + '" title="新建子目录" aria-label="在 ' + esc(n.name) + ' 下新建子目录">' + icon("plus", 13) + '</button>'
      + '<button class="icon-btn sm" type="button" data-tc-dir-edit="' + esc(n.id) + '" title="重命名" aria-label="重命名 ' + esc(n.name) + '">' + icon("edit", 13) + '</button>'
      + (canManageProject(caseReqId)
        ? '<button class="icon-btn sm" type="button" data-tc-dir-del="' + esc(n.id) + '" title="删除目录（仅负责人）" aria-label="删除 ' + esc(n.name) + '">' + icon("trash", 13) + '</button>'
        : "")
      + '</span>' : "")
    + '</div>';
}
function dirSpecialRowHTML(id, name, count, droppable, hint){
  var on = moduleFilter === id;
  return '<div class="tc-dir-node lv1 special' + (on ? " on" : "") + '"'
    + (droppable ? ' data-tc-dir="' + esc(id) + '"' : "") + '>'
    + '<span class="tc-dir-toggle ph"></span>'
    + '<button class="tc-dir-pick" type="button" data-tc-dir-pick="' + esc(id) + '" aria-pressed="' + (on ? "true" : "false") + '"'
    + ' title="' + esc(hint) + '">'
    + icon(id === "all" ? "checklist" : "inbox", 13)
    + '<span class="tc-dir-name">' + esc(name) + '</span><span class="tc-dir-n">' + count + '</span></button>'
    + '</div>';
}
function pickDirNode(id){
  moduleFilter = (moduleFilter === id || id === "all") ? "all" : id;
  if(UI.popOpen($("tcDirMenu"))) UI.closeAllPops();
  syncDirBtn();
  loadCases();
}
function createModuleNode(parentId){
  if(dirBusy) return;
  if(!isWritable()){ toast("当前项目只读，无法维护目录", "warn"); return; }
  var parent = parentId ? moduleNodeById(parentId) : null;
  if(parentId && !parent){ toast("父目录不存在，请刷新后重试", "warn"); return; }
  UI.showPrompt({
    title: parent ? "新建子目录" : "新建目录",
    desc: parent ? "父目录：" + modulePathOf(parent.id) + "（新建的是第 " + (parent.level + 1) + " 级）"
      : "顶级目录（第 1 级）；同级不允许重名。",
    label: "目录名称", placeholder: "如：对账导出", maxLength: 50, okText: "创建"
  }).then(function(name){
    if(!name) return;
    dirBusy = true;
    return API.post("/api/test-modules", { reqId: caseReqId, name: name, parentId: parentId || null }).then(function(){
      dirBusy = false;
      toast("目录「" + name + "」已创建", "fs");
      if(parentId) caseDirOpen[parentId] = true;
      afterStructureChange();
    }).catch(function(ex){
      dirBusy = false;
      toast(ex.message || "创建目录失败", "bad");
    });
  });
}
function renameModuleNode(id){
  if(dirBusy) return;
  var n = moduleNodeById(id);
  if(!n){ toast("目录不存在，请刷新后重试", "warn"); return; }
  UI.showPrompt({
    title: "重命名目录", desc: "改名不影响用例归属与编号；同级不允许重名。",
    label: "目录名称", value: n.name, maxLength: 50, okText: "保存"
  }).then(function(name){
    if(!name || name === n.name) return;
    dirBusy = true;
    return API.put("/api/test-modules/" + encodeURIComponent(id), { name: name, parentId: n.parentId || null }).then(function(){
      dirBusy = false;
      toast("目录已改名为「" + name + "」", "fs");
      afterStructureChange();
    }).catch(function(ex){
      dirBusy = false;
      toast(ex.message || "改名失败", "bad");
    });
  });
}
function deleteModuleNode(id){
  if(dirBusy) return;
  if(!canManageProject(caseReqId)){ toast("仅空间主、管理员或项目负责人（需具备「维护项目资料」能力）可删除目录", "warn"); return; }
  var n = moduleNodeById(id);
  if(!n){ toast("目录不存在，请刷新后重试", "warn"); return; }
  var kids = dirHasKids(id), own = n.caseCount || 0;
  /* 服务端同样拒绝，这里先给出可操作的提示，避免用户只看到一句「不能删」 */
  if(kids || own){
    toast("目录「" + n.name + "」下还有 " + (kids ? "子目录" : "") + (kids && own ? " 与 " : "")
      + (own ? own + " 条用例" : "") + "，请先把它们移到别的目录再删", "warn");
    return;
  }
  UI.showConfirm({
    title: "删除目录", okText: "删除目录",
    msg: "删除空目录「<b>" + esc(n.name) + "</b>」？目录下没有用例，不影响用例数据与执行历史。"
  }).then(function(ok){
    if(!ok) return;
    dirBusy = true;
    return API.del("/api/test-modules/" + encodeURIComponent(id)).then(function(){
      dirBusy = false;
      toast("目录「" + n.name + "」已删除", "fs");
      if(moduleFilter === id) moduleFilter = "all";
      delete caseDirOpen[id];
      afterStructureChange();
    }).catch(function(ex){
      dirBusy = false;
      toast(ex.message || "删除目录失败", "bad");
    });
  });
}

/* ---------- 分组面板 ---------- */

function setById(id){
  for(var i = 0; i < caseSets.length; i++) if(caseSets[i].id === id) return caseSets[i];
  return null;
}
function loadCaseSets(force){
  if(!caseReqId || caseScopeAll) return Promise.resolve([]);
  if(!force && caseSetsReq === caseReqId && !caseSetsError) return Promise.resolve(caseSets);
  var reqId = caseReqId, seq = ++caseSetSeq;
  caseSetsLoading = true;
  caseSetsError = "";
  if(caseSide === "set") renderSetPanel();
  loadCaseSetNoneTotal(reqId, seq);
  return API.getAllPages("/api/case-sets", { reqId: reqId }).then(function(list){
    if(seq !== caseSetSeq) return caseSets;
    caseSets = list || [];
    caseSetsReq = reqId;
    caseSetsLoading = false;
    if(caseSide === "set") renderSetPanel();
    syncPackBanner();
    return caseSets;
  }).catch(function(ex){
    if(seq !== caseSetSeq) return caseSets;
    caseSetsLoading = false;
    caseSetsError = ex.message || "分组加载失败";
    if(caseSide === "set") renderSetPanel();
    syncPackBanner();
    return caseSets;
  });
}
/* 「未加入任何分组」的计数：与 setId=__none 筛选同一口径（项目全量、已按可见范围收敛） */
function loadCaseSetNoneTotal(reqId, seq){
  return API.get("/api/test-cases", { reqId: reqId, setId: "__none", limit: 1 }).then(function(r){
    if(seq !== caseSetSeq) return;
    caseSetNoneTotal = (r && r.total) || 0;
    if(caseSide === "set") renderSetPanel();
  }).catch(function(){
    if(seq !== caseSetSeq) return;
    caseSetNoneTotal = 0;
  });
}
/* 全部项目树：逐项目取分组清单与「未加入任何分组」计数。
   懒加载：只为列表里已加载的项目、显式展开的项目、搜索或收窄到的项目取分组，
   其余项目展开时再取，避免进入用例页就对每个项目各发两条请求。
   并发 4 个项目一批，单项目失败只降级该分支；失败不自动重试，避免渲染循环。 */
function loadCaseSetsAll(force){
  if(!caseScopeAll) return Promise.resolve(false);
  var projects = caseScopeVisibleProjects();
  var listed = {};
  caseGroups.forEach(function(g){ listed[g.reqId] = 1; });
  var todo = projects.filter(function(p){
    var need = caseAllProj ? p.id === caseAllProj
      : (!!caseAllQuery || caseAllOpen[p.id] === true || listed[p.id]);
    if(!need) return false;
    var e = caseAllSets[p.id];
    return force || !e || (!e.loaded && !e.loading && !e.error);
  });
  /* 没有新活可干时不要推进序号：重渲染会把在途结果判成过期，条目永远停在「加载中」。
     已有批次在途时也先不排队：完成后会再触发一轮，把新展开 / 新搜索到的项目补上。 */
  if(!todo.length) return Promise.resolve(true);
  var inFlight = projects.some(function(p){ return caseAllSets[p.id] && caseAllSets[p.id].loading; });
  if(inFlight) return Promise.resolve(true);
  var seq = ++caseAllSetSeq;
  todo.forEach(function(p){
    var e = caseAllSets[p.id] || (caseAllSets[p.id] = { list: [], noneTotal: 0, loaded: false, error: "" });
    e.loading = true;
    e.error = "";
  });
  if(caseScopeAll && caseSide === "set") renderAllSetPanel();
  var i = 0;
  function step(){
    if(seq !== caseAllSetSeq || !caseScopeAll) return Promise.resolve(false);
    var batch = todo.slice(i, i + 4);
    i += 4;
    if(!batch.length){
      if(caseScopeAll && caseSide === "set") renderAllSetPanel();
      /* 分组名 / 计数回来了：范围条上的分组 chip 可能还在显示「已删除的分组」，同步一次 */
      if(caseAllNarrow()) syncScopeBar();
      /* 段头的分组 chip 依赖这份缓存：树比列表晚回来时补一次渲染，避免首屏没有 chip。
         列表还在路上时不抢渲染，等 loadCasesAll 自己的 render 带上缓存即可 */
      if(tcMode === "cases" && caseGroups.length) render();
      return Promise.resolve(true);
    }
    return Promise.all(batch.map(function(p){ return loadProjectSetsAll(p.id, seq); })).then(function(){
      if(!caseScopeAll) return Promise.resolve(false);
      if(seq === caseAllSetSeq && caseSide === "set") renderAllSetPanel();
      if(caseAllNarrow()) syncScopeBar();
      return step();
    });
  }
  return step();
}
function loadProjectSetsAll(reqId, seq){
  var e = caseAllSets[reqId] || (caseAllSets[reqId] = { list: [], noneTotal: 0, loaded: false, error: "" });
  e.loading = true;
  e.error = "";
  return Promise.all([
    API.getAllPages("/api/case-sets", { reqId: reqId }),
    API.get("/api/test-cases", { reqId: reqId, setId: "__none", limit: 1 })
  ]).then(function(rs){
    if(seq !== caseAllSetSeq) return;
    e.list = rs[0] || [];
    e.noneTotal = (rs[1] && rs[1].total) || 0;
    e.loading = false;
    e.loaded = true;
  }).catch(function(ex){
    if(seq !== caseAllSetSeq) return;
    e.loading = false;
    e.error = (ex && ex.message) || "分组加载失败";
  });
}
function ensureCaseAllSets(){
  /* 是否真的缺数据交给 loadCaseSetsAll 按需判断：未展开的项目在这里不预取 */
  loadCaseSetsAll(false);
}
function setHasKids(id){
  for(var i = 0; i < caseSets.length; i++) if((caseSets[i].parentId || "") === id) return true;
  return false;
}
function setNodeOpen(s){ return caseSetOpen[s.id] !== false; }
function setAncestorIds(id){
  var out = [], guard = 0, s = setById(id);
  while(s && s.parentId && guard++ < 64){
    out.push(s.parentId);
    s = setById(s.parentId);
  }
  return out;
}
/* 搜索分组时保留命中节点的祖先链，并临时展开，子组命中不会藏在折叠的父组里 */
function setMatchKeep(q){
  if(!q) return null;
  var keep = {};
  caseSets.forEach(function(s){
    if(String(s.name || "").toLowerCase().indexOf(q) < 0) return;
    keep[s.id] = true;
    setAncestorIds(s.id).forEach(function(id){ keep[id] = true; });
  });
  return keep;
}
function bucketSetRows(vis, out, expandAll, keep){
  caseSets.forEach(function(s){
    if(s.parentId || s.visibility !== vis) return;
    if(keep && !keep[s.id]) return;
    out.push({ s: s, level: 1 });
    appendSetKids(s.id, 2, out, expandAll, keep);
  });
}
function appendSetKids(parentId, level, out, expandAll, keep){
  caseSets.forEach(function(s){
    if((s.parentId || "") !== parentId) return;
    if(keep && !keep[s.id]) return;
    out.push({ s: s, level: level });
    if(expandAll || setNodeOpen(s)) appendSetKids(s.id, level + 1, out, expandAll, keep);
  });
}
function setSpecialRowHTML(id, name, iconName, count, hint){
  var on = setFilter === id;
  return '<div class="tc-set-item special' + (on ? " on" : "") + '">'
    + '<span class="tc-dir-toggle ph"></span>'
    + '<button class="tc-set-pick" type="button" data-tc-set-pick="' + esc(id) + '" aria-pressed="' + (on ? "true" : "false") + '"'
    + ' title="' + esc(hint) + '">'
    + '<span class="tc-set-ico">' + icon(iconName, 13) + '</span>'
    + '<span class="tc-set-main"><span class="tc-set-name">' + esc(name) + '</span></span>'
    + (count === undefined ? "" : '<span class="tc-set-n">' + count + '</span>')
    + '</button></div>';
}
function setSecOf(s){
  return s && s.visibility === "members" ? "members" : (s && s.visibility === "personal" ? "personal" : "team");
}
/* 分区折叠态与文档目录一致：默认只展开当前分组所在分区，搜索命中时强制展开；
   空分区默认收起，不占版面 */
function setSecOpen(key, rows, searching){
  if(searching) return true;
  if(caseSetSecOpen[key] !== undefined) return !!caseSetSecOpen[key];
  if(!rows.length) return false;
  var cur = setFilter !== "all" && setFilter !== "__none" ? setById(setFilter) : null;
  return cur ? setSecOf(cur) === key : true;
}
function renderSetPanel(){
  var body = $("tcSideBody"), foot = $("tcSideFoot");
  if(!body) return;
  var prev = $("tcSetSearch");
  var focused = !!prev && prev === document.activeElement;
  var caret = focused ? prev.selectionStart : 0;
  var q = (caseSetQuery || "").trim().toLowerCase();
  var keep = setMatchKeep(q);
  var html = '<div class="tc-side-tools">'
    + '<span class="tc-side-title">' + icon("layers", 13) + ' 分组</span>'
    + '<span class="tc-side-count" title="用例总数">' + ((stats && stats.total) || 0) + '</span>'
    + (isWritable() ? '<button class="btn sm ghost" type="button" data-tc-set-new title="新建分组">' + icon("plus", 13) + ' 新建分组</button>' : "")
    + '</div>'
    + '<label class="tc-dir-search tc-set-search">' + icon("search", 13)
    + '<input type="search" id="tcSetSearch" placeholder="搜索分组…" aria-label="搜索分组" autocomplete="off" value="' + esc(caseSetQuery) + '" /></label>'
    + '<div class="tc-set-list">';
  if(caseSetsLoading){
    html += UI.skeletonRows(3);
  }else if(caseSetsError){
    html += '<p class="tc-side-empty">分组加载失败：' + esc(caseSetsError)
      + ' <button class="btn sm ghost" type="button" data-tc-set-retry>重试</button></p>';
  }else{
    html += setSpecialRowHTML("all", "全部用例", "checklist", (stats && stats.total) || 0, "不限分组：显示项目内全部用例");
    html += setSpecialRowHTML("__none", "未加入任何分组", "inbox", caseSetNoneTotal, "只看没有加入任何可见分组的用例");
    html += '<div class="tc-set-sep" aria-hidden="true"></div>';
    var any = 0;
    [["team", "团队共享"],
      ["members", "指定成员可见"],
      ["personal", "仅自己可见"]].forEach(function(b){
      var rows = [];
      bucketSetRows(b[0], rows, !!keep, keep);
      any += rows.length;
      var secOpen = setSecOpen(b[0], rows, !!keep);
      html += '<button class="tc-set-label" type="button" data-tc-set-sec="' + b[0] + '"'
        + ' aria-expanded="' + (secOpen ? "true" : "false") + '"'
        + ' aria-label="' + (secOpen ? "收起" : "展开") + esc(b[1]) + '">'
        + '<span class="tc-set-label-caret" aria-hidden="true">' + icon("chevronRight", 12) + '</span>'
        + '<span>' + esc(b[1]) + '（' + rows.length + '）</span></button>';
      if(secOpen) html += rows.map(function(r){ return setItemHTML(r.s, r.level); }).join("");
    });
    if(!any){
      html += '<p class="tc-side-empty">' + (q
        ? "没有匹配「" + esc(caseSetQuery.trim()) + "」的分组。"
        : "还没有分组。") + '</p>';
    }
  }
  html += '</div>';
  body.innerHTML = html;
  if(focused){
    var now = $("tcSetSearch");
    if(now){ now.focus(); try{ now.setSelectionRange(caret, caret); }catch(err){ /* 搜索框不支持光标定位时忽略 */ } }
  }
  if(foot){
    var sel = setFilter !== "all" && setFilter !== "__none" ? setById(setFilter) : null;
    var kids = !!(sel && setHasKids(sel.id));
    /* 长段落收进「?」popover（P2-13 / P-UC-1）：侧栏只留一行触发，规则全文点开看，降低常驻压迫感 */
    foot.innerHTML = (kids
      ? '<button class="tc-side-switch' + (caseSetSub ? " on" : "") + '" type="button" id="tcSetSub"'
        + ' role="switch" aria-checked="' + (caseSetSub ? "true" : "false") + '">'
        + '<span class="sw-box">' + (caseSetSub ? icon("check", 11) : "") + '</span>显示子分组用例</button>'
      : "")
      + '<button class="tc-side-rule" type="button" id="tcSetRuleBtn" aria-haspopup="dialog">分组计数规则' + icon("helpCircle", 12) + '</button>';
    var ruleBtn = $("tcSetRuleBtn");
    if(ruleBtn) ruleBtn.addEventListener("click", function(){ openSetRulePop(ruleBtn); });
  }
  renderSetDetail();
}
/* 分组计数规则 popover（P2-13 / P-UC-1）：原常驻侧栏的 6 行长段落收进这里，按需展开 */
var setRulePop = null;
function openSetRulePop(anchor){
  if(UI.popOpen(setRulePop)){ UI.closeAllPops(); return; }
  var el = document.createElement("div");
  el.className = "menu tc-help-pop tc-set-rule-pop";
  el.innerHTML = '<div class="menu-title">分组计数规则</div>'
    + '<div class="type-help-list">'
    + '<p class="tc-rule-line">多归属：一条用例可进多个分组，分组间计数可重叠、<b>不能相加当总数</b>。</p>'
    + '<p class="tc-rule-line"><b>删除分组不删用例</b>，也不影响已加入的测试计划。</p>'
    + '<p class="tc-rule-line">分组可嵌套，<b>子组继承父组可见范围</b>，父组计数按子树去重。</p>'
    + '<p class="tc-rule-line">只有<b>团队共享</b>分组进交付报告与发布证据；转团队需创建人操作。</p>'
    + '</div>';
  setRulePop = el;
  UI.openPop(el, anchor, { align: "left", width: 320, onClose: function(){ el.remove(); setRulePop = null; } });
}
function setVisTagHTML(s, full){
  var vis = s.visibility === "members" ? "members" : (s.visibility === "personal" ? "personal" : "team");
  var label = full ? SET_VIS_LABEL[vis] : { team: "团队", members: "指定成员", personal: "仅自己" }[vis];
  return '<span class="tc-vis-tag ' + vis + '">' + label + '</span>';
}
function setItemHTML(s, level){
  var on = setFilter === s.id;
  var dyn = setDynamic(s);
  var kids = setHasKids(s.id);
  var count = kids ? (s.subtreeCount || 0) : (s.caseCount || 0);
  var title = s.name + " · " + count + " 条" + (kids ? "（含子分组，去重）" : "") + "，"
    + (dyn ? "成员由规则自动收录，不能手工增删" : "拖用例到此＝加入分组（原分组保留）");
  return '<div class="tc-set-item lv' + level + (on ? " on" : "") + (dyn ? " is-dyn" : "") + '"'
    + ' style="margin-left:' + dirIndentPx(level) + 'px"'
    + ' data-tc-set="' + esc(s.id) + '" draggable="' + (isWritable() ? "true" : "false") + '" data-tc-set-drag="' + esc(s.id) + '">'
    + (kids
      ? '<button class="tc-dir-toggle" type="button" data-tc-set-toggle="' + esc(s.id) + '"'
        + ' aria-expanded="' + (setNodeOpen(s) ? "true" : "false") + '" aria-label="' + (setNodeOpen(s) ? "折叠 " : "展开 ") + esc(s.name) + '">'
        + icon("chevronRight", 12) + '</button>'
      : '<span class="tc-dir-toggle ph"></span>')
    + '<button class="tc-set-pick" type="button" data-tc-set-pick="' + esc(s.id) + '" aria-pressed="' + (on ? "true" : "false") + '"'
    + ' title="' + esc(title) + '">'
    + '<span class="tc-set-ico">' + icon(dyn ? "refresh" : "layers", 13) + '</span>'
    + '<span class="tc-set-main"><span class="tc-set-name">' + esc(s.name)
    + setVisTagHTML(s) + (dyn ? '<span class="tc-vis-tag dyn">动态</span>' : "") + '</span>'
    + (s.note ? '<span class="tc-set-sub">' + esc(s.note) + '</span>' : "")
    + '</span><span class="tc-set-n">' + count + '</span></button>'
    + (isWritable() && s.editable ? '<span class="tc-set-acts">'
      + '<button class="icon-btn sm" type="button" data-tc-set-add="' + esc(s.id) + '" title="新建子分组" aria-label="在 ' + esc(s.name) + ' 下新建子分组">' + icon("plus", 13) + '</button>'
      + '<button class="icon-btn sm" type="button" data-tc-set-edit="' + esc(s.id) + '" title="编辑分组" aria-label="编辑分组 ' + esc(s.name) + '">' + icon("edit", 13) + '</button>'
      + '<button class="icon-btn sm" type="button" data-tc-set-del="' + esc(s.id) + '" title="删除分组（不删用例）" aria-label="删除分组 ' + esc(s.name) + '">' + icon("trash", 13) + '</button>'
      + '</span>' : "")
    + '</div>';
}
/* 选中分组后在列表上方给出这条分组的口径：可见范围、收录规则、可见名单。
   动态分组的规则按创建人可见范围计算，这里必须写清楚，否则别人看到的条数会以为自己算错了。 */
var setDetailWhoReq = "";
var setDetailWhoNames = {};
function whoNameOf(id){ return setDetailWhoNames[id] || ""; }
function ensureSetDetailWho(s){
  if(!s || s.visibility !== "members" || !rt.currentWs || !caseReqId) return;
  if(setDetailWhoReq === caseReqId) return;
  setDetailWhoReq = caseReqId;
  loadProjectMembers(rt.currentWs.id, caseReqId).then(function(data){
    if(setDetailWhoReq !== caseReqId) return;
    var map = {};
    ((data && data.members) || []).forEach(function(m){
      var o = memberToOption(m);
      if(o.id) map[o.id] = o.name;
    });
    setDetailWhoNames = map;
    renderSetDetail();
  }).catch(function(){ setDetailWhoReq = ""; });
}
function renderSetDetail(){
  var box = $("tcSetDetail");
  if(!box) return;
  var s = setFilter !== "all" && setFilter !== "__none" ? setById(setFilter) : null;
  if(!s || tcMode !== "cases" || caseScopeAll){ box.hidden = true; box.innerHTML = ""; return; }
  var dyn = setDynamic(s);
  var rule = dyn ? setRuleText(s.ruleJson) : "";
  var kids = setHasKids(s.id);
  var total = kids ? (s.subtreeCount || 0) : (s.caseCount || 0);
  var html = '<div class="tc-setd-head">'
    + '<span class="tc-setd-ico">' + icon(dyn ? "refresh" : "layers", 14) + '</span>'
    + '<span class="tc-setd-main"><b>' + esc(s.name) + '</b>' + setVisTagHTML(s, true)
    + (dyn ? '<span class="tc-vis-tag dyn">动态收录</span>' : "")
    + '<span class="tc-setd-n">' + total + ' 条' + (kids ? '（含子分组，去重）' : '') + '</span>'
    + (s.note ? '<span class="tc-setd-note">' + esc(s.note) + '</span>' : "")
    + '</span>'
    + (s.editable ? '<button class="btn sm ghost" type="button" data-tc-set-edit="' + esc(s.id) + '">'
      + icon("edit", 13) + '&nbsp;' + (dyn ? "编辑规则" : "编辑分组") + '</button>' : "")
    + '</div>';
  if(s.visibility === "members"){
    var ids = s.memberIds || [];
    html += '<div class="tc-setd-who"><span class="tc-setd-who-label">' + icon("users", 13) + ' 可见名单（创建人始终可见）</span>'
      + ids.map(function(id){
        var nm = whoNameOf(id);
        return '<span class="who-chip">' + avatarHTML(nm || id) + esc(nm || "成员") + '</span>';
      }).join("")
      + '<span class="tc-setd-who-n">共 ' + (ids.length + 1) + ' 人 · 上限 ' + SET_MAX_MEMBERS + ' 人</span></div>';
    ensureSetDetailWho(s);
  }
  html += '<div class="tc-setd-rules">'
    + (dyn
      ? '<span class="rule-chip">' + icon("filter", 13) + ' 收录规则：' + esc(rule || "未记录") + '</span>'
        + '<span class="rule-chip">' + icon("refresh", 13) + ' 命中即自动收录，不再命中自动移出</span>'
      : '<span class="rule-chip">' + icon("check", 13) + ' 手工挑选：拖入或按筛选加入，成员固定</span>')
    + '</div>';
  if(dyn){
    html += '<p class="tc-setd-foot">' + icon("alert", 13)
      + '<span>动态分组不能手工增删用例；规则按<b>创建人</b>的可见范围计算，上限 ' + SET_MAX_RULE_HITS
      + ' 条。目录被规则引用时不能删除。</span></p>';
  }else if(s.visibility !== "team"){
    html += '<p class="tc-setd-foot">' + icon("alert", 13)
      + '<span>这个分组不进交付报告与发布证据；要写进证据需由创建人转为<b>团队共享</b>。</span></p>';
  }
  box.innerHTML = html;
  box.hidden = false;
}
function pickSetNode(id){
  setFilter = setFilter === id ? "all" : id;
  if(setFilter !== "all" && setFilter !== "__none"){
    setAncestorIds(setFilter).forEach(function(aid){ caseSetOpen[aid] = true; });
    caseSetSecOpen[setSecOf(setById(setFilter))] = true;
  }
  if(caseSide === "set") renderSetPanel();
  loadCases();
}
/* ---------- 全部项目：项目 > 分组两级树（只读导航） ---------- */
function allSetFlat(projId, q){
  var ent = caseAllEntry(projId);
  var list = (ent && ent.list) || [];
  var keep = null;
  if(q){
    var byId = {};
    list.forEach(function(s){ byId[s.id] = s; });
    keep = {};
    list.forEach(function(s){
      if(String(s.name || "").toLowerCase().indexOf(q) < 0) return;
      keep[s.id] = true;
      var p = s.parentId, guard = 0;
      while(p && byId[p] && guard++ <= list.length){ keep[p] = true; p = byId[p].parentId; }
    });
  }
  var out = [];
  function walk(parentId, level){
    list.forEach(function(s){
      if((s.parentId || "") !== parentId) return;
      if(keep && !keep[s.id]) return;
      out.push({ s: s, level: level });
      if(!keep || caseSetOpen[s.id] !== false) walk(s.id, level + 1);
    });
  }
  walk("", 1);
  return out;
}
function allSetRowHTML(projId, s, level){
  var on = allSetOn(projId, s.id);
  var kids = setHasKidsIn(s.id);
  var dyn = setDynamic(s);
  var count = kids ? (s.subtreeCount || 0) : (s.caseCount || 0);
  var open = caseSetOpen[s.id] !== false;
  var title = s.name + " · " + count + " 条" + (kids ? "（含子分组，去重）" : "");
  return '<div class="tc-set-item tc-all-set lv' + level + (on ? " on" : "") + (dyn ? " is-dyn" : "") + '"'
    + ' style="margin-left:' + dirIndentPx(level + 1) + 'px" data-tc-all-set-row="' + esc(s.id) + '" data-tc-all-proj="' + esc(projId) + '">'
    + (kids
      ? '<button class="tc-dir-toggle" type="button" data-tc-all-set-toggle="' + esc(s.id) + '"'
        + ' aria-expanded="' + (open ? "true" : "false") + '" aria-label="' + (open ? "折叠 " : "展开 ") + esc(s.name) + '">'
        + icon("chevronRight", 12) + '</button>'
      : '<span class="tc-dir-toggle ph"></span>')
    + '<button class="tc-set-pick" type="button" data-tc-all-set-pick="' + esc(s.id) + '" data-tc-all-proj="' + esc(projId) + '"'
    + ' aria-pressed="' + (on ? "true" : "false") + '" title="' + esc(title + "；点击在该项目内只看此分组") + '">'
    + '<span class="tc-set-ico">' + icon(dyn ? "refresh" : "layers", 13) + '</span>'
    + '<span class="tc-set-main"><span class="tc-set-name">' + esc(s.name)
    + setVisTagHTML(s) + (dyn ? '<span class="tc-vis-tag dyn">动态</span>' : "") + '</span></span>'
    + '<span class="tc-set-n">' + count + '</span></button>'
    + '</div>';
}
function setHasKidsIn(id){
  var keys = Object.keys(caseAllSets);
  for(var i = 0; i < keys.length; i++){
    var list = caseAllSets[keys[i]].list || [];
    for(var j = 0; j < list.length; j++) if((list[j].parentId || "") === id) return true;
  }
  return false;
}
/* 项目集名与项目名一样算整项目命中：搜「运营平台」应把集内项目都带出来 */
function allProjNameHit(p, q){
  if(!q) return false;
  if(String(p.name || "").toLowerCase().indexOf(q) >= 0) return true;
  return String(p.setId ? setNameById(p.setId) : "").toLowerCase().indexOf(q) >= 0;
}
/* 搜索命中：项目名 / 项目集名命中显示其全部分组；否则保留命中分组及其祖先链 */
function allProjMatches(p, q){
  if(!q) return true;
  if(allProjNameHit(p, q)) return true;
  return allSetFlat(p.id, q).length > 0;
}
/* 项目集字典：从项目页直接进用例页时 rt.projectSets 还没人取过，分组顺序与集名搜索都要它 */
function ensureProjectSetDict(){
  if(caseSetDictDone) return;
  caseSetDictDone = true;
  if((rt.projectSets || []).length) return;
  refreshProjectSetDict();
}
function refreshProjectSetDict(){
  caseSetDictDone = true;
  API.getAllPages("/api/project-sets").then(function(list){
    rt.projectSets = list || [];
    if(caseScopeAll && caseSide === "set") renderAllSetPanel();
  }).catch(function(){ /* 取不到就按项目自带的 setName 分组，顺序退化为按名称 */ });
}
function renderAllSetPanel(){
  var body = $("tcSideBody"), foot = $("tcSideFoot");
  if(!body || !caseScopeAll) return;
  ensureProjectSetDict();
  var prev = $("tcAllSetSearch");
  var focused = !!prev && prev === document.activeElement;
  var caret = focused ? prev.selectionStart : 0;
  var projects = caseScopeVisibleProjects();
  var q = (caseAllQuery || "").trim().toLowerCase();
  var shown = projects.filter(function(p){ return allProjMatches(p, q); });
  var html = '<div class="tc-side-tools">'
    + '<span class="tc-side-title">' + icon("layers", 13) + ' 项目导航</span>'
    + '<span class="tc-side-count" title="当前有 ' + projects.length + ' 个可查看项目">' + projects.length + ' 个项目</span>'
    + '</div>'
    + '<label class="tc-dir-search tc-set-search">' + icon("search", 13)
    + '<input type="search" id="tcAllSetSearch" placeholder="搜索项目集 / 项目 / 分组…" aria-label="搜索项目集、项目或分组" autocomplete="off" value="' + esc(caseAllQuery) + '" /></label>'
    + '<p class="tc-all-hint">项目集 → 项目 → 分组；右键项目或分组可维护分组，新建用例先选目标项目。</p>'
    + '<div class="tc-set-list">';
  var totalOn = caseScopeAll && !caseAllProj;
  var grand = projects.reduce(function(a, p){ var n = Number(caseProjTotals[p.id]); return a + (isNaN(n) ? 0 : n); }, 0);
  html += '<div class="tc-dir-node special' + (totalOn ? " on" : "") + '">'
    + '<span class="tc-dir-toggle ph"></span>'
    + '<button class="tc-dir-pick" type="button" data-tc-all-root aria-pressed="' + (totalOn ? "true" : "false") + '" title="回到全部项目概览">'
    + '<span class="tc-set-ico">' + icon("layers", 13) + '</span>'
    + '<span class="tc-dir-name">全部项目</span>'
    + '<span class="tc-dir-n">' + grand + '</span></button></div>';
  html += '<div class="tc-set-sep" aria-hidden="true"></div>';
  if(!shown.length){
    html += '<p class="tc-side-empty">' + (q ? "没有匹配「" + esc(caseAllQuery.trim()) + "」的项目集、项目或分组。" : "暂无可查看的项目。") + '</p>';
  }
  /* 项目集是树的第一层：集合内项目、项目下分组；只有存在归集项目时才出现集头 */
  var groups = projectGroups(shown);
  var hasSets = projectGroups(projects).some(function(g){ return !!g.set; });
  groups.forEach(function(g){
    var gid = g.set ? g.set.id : "__loose";
    var gname = g.set ? g.set.name : "未归入项目集";
    var gOpen = !!q || caseAllGrpOpen[gid] !== false;
    if(hasSets){
      var gt = 0, gKnown = true;
      g.rows.forEach(function(p){ var n = Number(caseProjTotals[p.id]); if(isNaN(n)) gKnown = false; else gt += n; });
      html += '<div class="tc-setgrp">'
        + '<button class="tc-setgrp-head" type="button" data-tc-all-setgrp-toggle="' + esc(gid) + '"'
        + ' aria-expanded="' + (gOpen ? "true" : "false") + '" title="' + esc((gOpen ? "折叠 " : "展开 ") + gname) + '">'
        + '<span class="tc-setgrp-chev">' + icon("chevronRight", 12) + '</span>'
        + '<span class="tc-setgrp-name">' + esc(gname) + '</span>'
        + '<span class="tc-setgrp-n">' + g.rows.length + ' 个项目' + (gKnown ? " · " + gt + " 条" : "") + '</span>'
        + '</button>';
      if(!gOpen){ html += '</div>'; return; }
      html += '<div class="tc-setgrp-body">';
    }
    g.rows.forEach(function(p){
      var ent = caseAllEntry(p.id);
      var projOn = allProjOn(p.id);
      /* 项目默认折叠：18 个项目全展开会把分组噪音铺满侧栏；收窄或搜索时自动展开 */
      var open = !!q || caseAllOpen[p.id] === true;
      var total = Number(caseProjTotals[p.id]);
      var sets = allProjNameHit(p, q) ? allSetFlat(p.id, "") : allSetFlat(p.id, q);
      /* 分组懒加载：未取过的项目先给展开按钮，展开时再取；在途 / 失败同样占位 */
      var kids = ent ? (ent.loading || !!ent.error || sets.length > 0 || (ent.noneTotal || 0) > 0) : true;
      html += '<div class="tc-all-proj">'
        + '<div class="tc-dir-node' + (projOn ? " on" : "") + '">'
        + (kids
          ? '<button class="tc-dir-toggle" type="button" data-tc-all-toggle="' + esc(p.id) + '" aria-expanded="' + (open ? "true" : "false") + '" aria-label="' + (open ? "折叠 " : "展开 ") + esc(p.name) + '">' + icon("chevronRight", 12) + '</button>'
          : '<span class="tc-dir-toggle ph"></span>')
        + '<button class="tc-dir-pick" type="button" data-tc-all-proj-pick="' + esc(p.id) + '" aria-pressed="' + (projOn ? "true" : "false") + '" title="只看「' + esc(p.name) + '」的用例">'
        + '<span class="tc-all-proj-ico">' + icon("folder", 13) + '</span>'
        + '<span class="tc-dir-name">' + esc(p.name) + '</span>'
        + '<span class="tc-dir-n">' + (isNaN(total) ? "" : total) + '</span></button></div>';
      if(open && kids){
        if(!ent || (ent.loading && !ent.loaded)){
          html += '<p class="tc-side-empty tc-all-loading">加载分组…</p>';
        }else if(ent && ent.error){
          html += '<p class="tc-side-empty tc-all-error">分组加载失败：' + esc(ent.error)
            + ' <button class="btn sm ghost" type="button" data-tc-all-retry="' + esc(p.id) + '">重试</button></p>';
        }else{
          html += sets.map(function(r){ return allSetRowHTML(p.id, r.s, r.level); }).join("");
          if((ent && ent.noneTotal) > 0){
            var noneOn = allSetOn(p.id, "__none");
            html += '<div class="tc-set-item' + (noneOn ? " on" : "") + '" data-tc-all-proj="' + esc(p.id) + '">'
              + '<span class="tc-dir-toggle ph"></span>'
              + '<button class="tc-set-pick" type="button" data-tc-all-none="' + esc(p.id) + '" aria-pressed="' + (noneOn ? "true" : "false") + '"'
              + ' title="只看没有加入任何可见分组的用例">'
              + '<span class="tc-set-ico">' + icon("inbox", 13) + '</span>'
              + '<span class="tc-set-main"><span class="tc-set-name">未加入任何分组</span></span>'
              + '<span class="tc-set-n">' + ent.noneTotal + '</span></button></div>';
          }
        }
      }
      html += '</div>';
    });
    if(hasSets){
      if(gOpen) html += '</div>';
      html += '</div>';
    }
  });
  html += '</div>';
  body.innerHTML = html;
  if(focused){
    var now = $("tcAllSetSearch");
    if(now){ now.focus(); try{ now.setSelectionRange(caret, caret); }catch(err){ /* 搜索框不支持光标定位时忽略 */ } }
  }
  if(foot){
    foot.innerHTML = caseAllNarrow()
      ? '<button class="btn sm soft tc-all-enter" type="button" data-tc-all-enter>进入「' + esc(cut(reqNameOf(caseAllProj), 12)) + '」管理</button>'
        + '<p class="tc-side-note">右键项目或分组可就地维护分组（按该项目校验权限）；拖拽归类仍要进入项目。</p>'
      : '<p class="tc-side-note">点项目或分组就地查看；右键项目或分组可新建 / 编辑 / 删除分组，拖拽归类要进入项目。分组计数可重叠，不能相加当总数。</p>';
  }
}
/* 侧栏 / 范围条 / 段头共用的收窄入口 */
function setAllScope(proj, set){
  if(!caseScopeAll) return;
  proj = proj || "";
  set = proj ? (set || "") : "";
  caseAllProj = proj;
  caseAllSet = set;
  if(proj){
    caseAllOpen[proj] = true;
    /* 收窄后要让被选中的项目露出来：所属项目集跟着展开 */
    var psid = reqSetId(proj);
    if(psid) caseAllGrpOpen[psid] = true;
    /* 镜像到 caseReqId：批量改分类 / 加入计划 / 导出等单项目语义直接可用 */
    caseReqId = proj;
    if(set) caseSetOpen[set] = true;
  }
  resetCaseSel();
  closeTcSetCtx();
  /* 执行结果统计是项目口径：切范围先把旧项目的计数清掉，避免加载期间挂错数 */
  stats = null;
  syncReqSel();
  syncModeUI();
  renderAllSetPanel();
  loadCases();
  syncTcDomain();
  caseScrollTop();
}
function clearAllScope(silent){
  if(!caseAllProj && !caseAllSet) return;
  caseAllProj = "";
  caseAllSet = "";
  resetCaseSel();
  stats = null;
  syncModeUI();
  renderAllSetPanel();
  if(!silent) loadCases();
  syncTcDomain();
  caseScrollTop();
}
function enterAllProject(projId){
  var proj = projId || caseAllProj;
  if(!proj) return;
  var sid = projId ? "" : caseAllSet;
  var sidName = sid ? caseAllSetName(proj, sid) : "";
  caseAllProj = "";
  caseAllSet = "";
  /* 收窄时取的就是该项目的执行结果统计，进入后沿用即可：置空会让左栏计数在列表回来前闪 0 */
  /* 左栏从「全部项目树」切回单项目分组树：旧的单项目缓存可能属于别的项目，先清掉 */
  caseSetsReq = null;
  caseSets = [];
  caseSetsError = "";
  /* 先把项目与分组落成单项目口径，再走统一入口，避免二次重置筛选 */
  caseReqId = proj;
  setFilter = sid || "all";
  setTcProject(proj);
  if(sid) loadCaseSets().then(function(){ renderSetPanel(); });
  syncScopeBar();
  caseScrollTop();
  if(sid){
    toast(sid === "__none"
      ? "已进入项目，按「未加入任何分组」筛选"
      : "已进入项目，按分组「" + sidName + "」筛选", "fs");
  }
}
/* 切范围后列表高度会变：停在原来的滚动位置会看到一片空白，直接回到顶部 */
function caseScrollTop(){
  var view = $("view-testcases");
  if(view) view.scrollTop = 0;
}
/* 列表上方的范围条：只显示收窄事实与退出入口，不再重复项目下拉 */
function syncScopeBar(){
  var bar = $("tcScopeBar");
  if(!bar) return;
  var show = tcMode === "cases" && caseAllNarrow();
  bar.hidden = !show;
  if(!show){ bar.innerHTML = ""; return; }
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "当前浏览范围");
  /* 从已存视图直接落到某个分组时，分组清单可能还没取：先补上，chip 才不会是「已删除的分组」 */
  if(caseAllSet && !caseAllEntry(caseAllProj)) ensureCaseAllSets();
  var pname = reqNameOf(caseAllProj);
  var setName = caseAllSet ? caseAllSetName(caseAllProj, caseAllSet) : "";
  bar.innerHTML = scopeBarHTML({
    cls:"tc-scope",
    labelCls:"tc-scope-label",
    growCls:"tc-lh-grow",
    chips:[
      scopeChipHTML({
        kind:"项目",
        text:pname,
        cls:"tc-scope-chip",
        xCls:"tc-scope-x",
        attrs:"data-tc-scope-proj",
        title:"回到全部项目概览"
      }),
      caseAllSet ? scopeChipHTML({
        kind:"分组",
        text:setName,
        cls:"tc-scope-chip",
        xCls:"tc-scope-x",
        attrs:"data-tc-scope-set",
        title:"取消分组，只看整个项目"
      }) : ""
    ],
    actions:'<button class="btn sm ghost tc-scope-reset" type="button" data-tc-scope-reset>清空范围</button>',
    right:'<button class="btn sm ghost tc-scope-enter" type="button" data-tc-all-enter>进入项目 →</button>'
  });
}
/* ---------- 分组右键菜单：与文档分类树同款；只读项目只留「只看该分组」 ---------- */
var tcSetCtxEl = null;
var tcSetCtxTarget = "";
var tcSetCtxReq = "";       /* 右键行所属项目：全部项目树里带着走，单项目为空 */

function tcSetCtxMenu(){
  if(tcSetCtxEl) return tcSetCtxEl;
  var el = document.createElement("div");
  el.className = "tc-ctx";
  el.id = "tcSetCtxMenu";
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "分组右键菜单");
  document.body.appendChild(el);
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-ctx-act]");
    if(!b) return;
    var act = b.dataset.ctxAct, id = tcSetCtxTarget, reqId = tcSetCtxReq;
    closeTcSetCtx();
    if(act === "new") openSetDialog(null, id, reqId);
    else if(act === "new-top") openSetDialog(null, "", reqId);
    else if(act === "edit") openSetDialog(id, "", reqId);
    else if(act === "del") deleteCaseSet(id, reqId);
    else if(act === "pick"){
      if(!reqId){ pickSetNode(id); return; }
      /* 菜单文案是「取消该分组筛选」时必须真的取消：保留项目，只退回项目口径 */
      if(caseAllProj === reqId && caseAllSet === id) setAllScope(reqId, "");
      else setAllScope(reqId, id);
    }
    else if(act === "pick-proj"){
      if(caseAllProj === reqId && !caseAllSet) clearAllScope();
      else setAllScope(reqId, "");
    }
    else if(act === "enter-proj") enterAllProject(reqId);
  });
  tcSetCtxEl = el;
  return el;
}
function closeTcSetCtx(){
  if(tcSetCtxEl) tcSetCtxEl.classList.remove("open");
  tcSetCtxTarget = "";
  tcSetCtxReq = "";
}
function openTcSetCtx(x, y, id, reqId, projName){
  var scoped = !!reqId;
  var sets = scoped ? ((caseAllEntry(reqId) || {}).list || []) : caseSets;
  var s = null;
  for(var i = 0; id && i < sets.length; i++) if(sets[i].id === id){ s = sets[i]; break; }
  var writable = scoped ? canManageCase(reqId) : isWritable();
  var editable = !!(s && writable && s.editable);
  var html = '<div class="ctx-head">'
    + (s ? "分组：" + esc(s.name) : (scoped ? "项目：" + esc(projName || reqNameOf(reqId)) : "分组")) + '</div>';
  var any = false;
  if(s){
    var picked = scoped ? allSetOn(reqId, s.id) : setFilter === s.id;
    html += '<button type="button" data-ctx-act="pick"><span class="ic">' + icon("checklist", 14) + '</span>'
      + (picked ? "取消该分组筛选" : "只看该分组") + '</button>';
    any = true;
    if(editable){
      html += '<button type="button" data-ctx-act="new"><span class="ic">' + icon("plus", 14) + '</span>新建子分组</button>'
        + '<div class="sep"></div>'
        + '<button type="button" data-ctx-act="edit"><span class="ic">' + icon("edit", 14) + '</span>编辑分组…</button>'
        + '<button type="button" data-ctx-act="del" class="danger"><span class="ic">' + icon("trash", 14) + '</span>删除分组</button>';
    }
    if(!editable){
      html += '<div class="ctx-note">' + (writable
        ? (s.visibility === "members" ? "指定成员可见的分组只有创建人可以修改 / 删除。" : "个人分组只有创建人可以修改 / 删除。")
        : "你对该项目只读，只能查看和筛选分组。") + '</div>';
    }
  }else if(scoped){
    /* 项目行：新建顶级分组落在这个项目下；没有所属项目就不提供写入口 */
    html += '<button type="button" data-ctx-act="pick-proj"><span class="ic">' + icon("checklist", 14) + '</span>'
      + (allProjOn(reqId) ? "取消只看该项目" : "只看该项目") + '</button>'
      + '<button type="button" data-ctx-act="enter-proj"><span class="ic">' + icon("chevronRight", 14) + '</span>进入项目维护</button>';
    if(writable){
      html += '<div class="sep"></div>'
        + '<button type="button" data-ctx-act="new-top"><span class="ic">' + icon("plus", 14) + '</span>在该项目新建分组</button>';
    }else{
      html += '<div class="ctx-note">你对该项目只读，只能查看和筛选。</div>';
    }
    any = true;
  }else if(writable){
    html += '<button type="button" data-ctx-act="new-top"><span class="ic">' + icon("plus", 14) + '</span>新建分组</button>';
    any = true;
  }
  if(!any) return false;
  var el = tcSetCtxMenu();
  tcSetCtxTarget = s ? s.id : "";
  tcSetCtxReq = scoped ? reqId : "";
  el.innerHTML = html;
  el.classList.add("open");
  var w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  el.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
  el.style.top = Math.max(8, Math.min(y, vh - h - 8)) + "px";
  return true;
}
/* ---------- 分组弹框：可见范围（团队 / 指定成员 / 仅自己）× 类型（手工 / 动态） ----------
   规则不新造查询语言：字段与用例库筛选一一对应，命中数直接用同一条查询试算。 */

var SET_MAX_MEMBERS = 50;
var SET_MAX_RULE_HITS = 2000;
var SET_VIS_LABEL = { team: "团队共享", members: "指定成员可见", personal: "仅自己可见" };
var setDialogSnap = null;   /* 编辑时的原分组：收窄可见范围与类型切换都要据此提示 */
/* 分组写操作的所属项目：全部项目树按右键行定位；空=当前浏览项目（单项目口径） */
var setDialogReq = "";
var setDialogSets = null;   /* 该项目的分组清单：全部项目用树缓存，单项目用 caseSets */
var setWhoSel = {};         /* 可见成员名单：账号ID → true */
var setWhoOptions = [];
var setWhoLoading = false;
var setWhoError = "";
var setWhoQuery = "";
var setRuleHit = { n: 0, loading: false, error: "", seq: 0 };
var setRuleTimer = null;

function csRadioValue(name, fallback){
  var v = fallback;
  Array.prototype.forEach.call(document.querySelectorAll('input[name="' + name + '"]'), function(r){ if(r.checked) v = r.value; });
  return v;
}
function csVisValue(){ return csRadioValue("csVis", "team"); }
function csKindValue(){ return csRadioValue("csKind", "manual"); }
function setDynamic(s){ return !!s && s.kind === "dynamic"; }
function whoSelectedIds(){ return Object.keys(setWhoSel).filter(function(k){ return setWhoSel[k]; }); }
/* 分组写操作的项目口径：全部项目下按右键行定位，单项目下沿用 caseReqId */
function setOpReqId(){ return setDialogReq || caseReqId; }
function setOpSets(){ return setDialogSets || caseSets; }
function setOpById(id){
  var list = setOpSets();
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i];
  return null;
}
function setOpWritable(){ var id = setOpReqId(); return !!id && canManageCase(id); }
function setRuleEmpty(r){
  return !r.status && !r.pri && !r.moduleId && !r.demandId && !r.owner && !r.q && !r.bugOnly && !r.regression;
}
function caseDemandLabel(id){
  if(!id || id === "__none") return "未关联需求";
  var list = demandOptions.reqId === caseReqId ? demandOptions.list : [];
  for(var i = 0; i < list.length; i++){
    if(list[i].id === id) return (list[i].demandNo ? "DM-" + list[i].demandNo + " · " : "") + cut(list[i].title, 24);
  }
  return pbfDemandLabel(id);
}
/* 筛选条件摘要：初始成员、动态分组规则与圈选入计划共用一份口径 */
function filterSummaryText(f){
  var parts = [];
  if(f.moduleId) parts.push("目录：" + (f.moduleId === "__none" ? "未归类" : (modulePathOf(f.moduleId) || f.moduleId)) + (f.moduleSub ? "（含子目录）" : ""));
  if(f.pri) parts.push("优先级：" + (f.pri === "__none" ? "未设置" : f.pri));
  if(f.status) parts.push("结果：" + (f.status === "__untested" ? "未执行" : (STATUS_LABEL[f.status] || f.status)));
  if(f.owner) parts.push("执行人：" + (f.owner === "__none" ? "未指派" : f.owner));
  if(f.creator) parts.push("创建人：" + (f.creator === "__none" ? "未记录" : f.creator));
  if(f.demandId) parts.push("需求：" + caseDemandLabel(f.demandId));
  if(f.setId) parts.push("分组：" + (f.setId === "__none" ? "未加入分组" : ((setById(f.setId) || {}).name || "指定分组")));
  if(f.bugOnly) parts.push("只看有缺陷");
  if(f.q) parts.push("关键词：" + f.q + (f.searchWide ? "（含步骤与前置）" : ""));
  if(f.regression) parts.push("回归：最近失败 / 阻塞，或挂着未关闭缺陷");
  return parts.length ? parts.join(" · ") : "当前无筛选条件（等于项目全部用例）";
}
/* 规则 chip：分组面板与证据里都按同一份文案展示，避免两处口径漂移 */
function setRuleText(ruleJson){
  var r = null;
  try{ r = ruleJson ? JSON.parse(ruleJson) : null; }catch(e){ r = null; }
  if(!r) return "";
  return filterSummaryText(r);
}
function csRuleValue(){
  var pick = function(id){ var el = $(id); var v = el ? el.value : "all"; return v === "all" ? null : v; };
  var on = function(id){ var el = $(id); return !!(el && el.checked); };
  var qEl = $("csRuleQ");
  var q = qEl ? qEl.value.trim() : "";
  return {
    status: pick("csRuleStatus"), pri: pick("csRulePri"),
    moduleId: pick("csRuleModule"), moduleSub: on("csRuleSub"),
    demandId: pick("csRuleDemand"), owner: pick("csRuleOwner"),
    bugOnly: on("csRuleBug"), q: q || null, searchWide: on("csRuleWide"), regression: on("csRuleRegression")
  };
}
function csRuleQuery(rule){
  return {
    reqId: setOpReqId(), status: rule.status, pri: rule.pri,
    moduleId: rule.moduleId, moduleSub: rule.moduleSub ? true : null,
    demandId: rule.demandId, owner: rule.owner, bugOnly: rule.bugOnly ? true : null,
    q: rule.q, searchWide: rule.searchWide ? true : null, regression: rule.regression ? true : null,
    offset: 0, limit: 1
  };
}
function syncRuleHit(){
  var el = $("csRuleHit");
  if(!el) return;
  var empty = setRuleEmpty(csRuleValue());
  var over = setRuleHit.n > SET_MAX_RULE_HITS;
  el.classList.toggle("over", over || !!setRuleHit.error);
  el.classList.toggle("bad", empty);
  var text;
  if(setRuleHit.loading) text = "正在试算命中…";
  else if(setRuleHit.error) text = "命中数试算失败：" + esc(setRuleHit.error) + "（保存时服务端会再校验一次）";
  else text = "当前规则命中 <b>" + setRuleHit.n + "</b> 条"
    + (empty ? ' · <b class="bad">至少要有一个条件</b>，否则等于收录全部用例' : "")
    + (over ? " · 超出上限 " + SET_MAX_RULE_HITS + "，请先收窄条件" : " · 上限 " + SET_MAX_RULE_HITS + " 条");
  el.innerHTML = icon(setRuleHit.error || over || empty ? "alert" : "check", 13) + "<span>" + text + "</span>";
}
function refreshRuleHits(now){
  if(csKindValue() !== "dynamic" || !$("dlgCaseSet").classList.contains("open")) return;
  clearTimeout(setRuleTimer);
  var run = function(){
    var seq = ++setRuleHit.seq;
    setRuleHit.loading = true;
    setRuleHit.error = "";
    syncRuleHit();
    API.get("/api/test-cases", csRuleQuery(csRuleValue())).then(function(page){
      if(seq !== setRuleHit.seq) return;
      setRuleHit.loading = false;
      setRuleHit.n = (page && page.total) || 0;
      syncRuleHit();
    }).catch(function(ex){
      if(seq !== setRuleHit.seq) return;
      setRuleHit.loading = false;
      setRuleHit.error = ex.message || "网络异常";
      syncRuleHit();
    });
  };
  if(now) run();
  else setRuleTimer = setTimeout(run, 320);
}
function renderRuleBuilder(rule){
  var wrap = $("csRuleWrap");
  if(!wrap) return;
  var r = rule || {};
  var cur = function(v){ return v == null || v === "" ? "all" : String(v); };
  var field = function(id, label, opts, value){
    return '<div class="field"><label for="' + id + '">' + label + '</label><select id="' + id + '">'
      + opts.map(function(o){
        var meta = o[2] || {};
        return '<option value="' + esc(o[0]) + '"'
          + (meta.level ? ' data-level="' + esc(meta.level) + '"' : "")
          + (meta.path ? ' data-path="' + esc(meta.path) + '"' : "")
          + (cur(value) === String(o[0]) ? " selected" : "") + '>' + esc(o[1]) + '</option>';
      }).join("") + '</select></div>';
  };
  var modOpts = [["all", "全部目录"]];
  (caseModuleNodes || []).forEach(function(n){
    var pad = "";
    for(var i = 1; i < Math.min(n.level, 7); i++) pad += "　";
    var c = Number(caseModuleSub ? n.subtreeCount : n.caseCount) || 0;
    modOpts.push([n.id, pad + n.name + "（" + c + "）", { level: n.level || 1, path: modulePathOf(n.id) }]);
  });
  modOpts.push(["__none", "未归类（" + (Number(caseModuleIdCounts.__none) || 0) + "）"]);
  var demandOpts = [["all", "全部"]];
  if(demandOptions.reqId === caseReqId && !demandOptions.error){
    demandOptions.list.forEach(function(d){
      demandOpts.push([d.id, (d.demandNo ? "DM-" + d.demandNo + " · " : "") + cut(d.title, 28)]);
    });
  }
  demandOpts.push(["__none", "未关联需求"]);
  var ownerOpts = [["all", "全部"], ["__none", "未指派"]].concat((caseOwners || []).map(function(o){ return [o, o]; }));
  var flag = function(id, label, on, title){
    return '<label class="b-check"' + (title ? ' title="' + esc(title) + '"' : "") + '><input type="checkbox" id="' + id + '"'
      + (on ? " checked" : "") + ' /> ' + label + '</label>';
  };
  wrap.innerHTML = '<div class="cs-rule">'
    + '<div class="cs-rule-head">' + icon("filter", 13) + '<b>收录规则</b>'
    + '<span class="cs-rule-sub">与用例库筛选同一套条件，不新造查询语言</span>'
    + '<button class="btn sm" type="button" id="csRuleRegressionBtn" aria-pressed="' + (r.regression ? "true" : "false") + '">'
    + icon("refresh", 13) + ' 一键回归集</button></div>'
    + '<div class="cs-rule-grid">'
    + field("csRuleStatus", "执行结果", [["all", "全部"], ["passed", "通过"], ["failed", "失败"], ["blocked", "阻塞"], ["skipped", "跳过"], ["__untested", "未执行"]], r.status)
    + field("csRulePri", "优先级", [["all", "全部"]].concat(PRIORITIES.map(function(p){ return [p, p + " · " + priName(p)]; })).concat([["__none", "未设置"]]), r.pri)
    + field("csRuleModule", "分类", modOpts, r.moduleId)
    + field("csRuleDemand", "主需求", demandOpts, r.demandId)
    + field("csRuleOwner", "最近执行人", ownerOpts, r.owner)
    + '<div class="field"><label for="csRuleQ">关键词</label>'
    + '<input id="csRuleQ" type="text" maxlength="100" placeholder="≤100 字，留空不限" autocomplete="off" value="' + esc(r.q || "") + '" /></div>'
    + '</div>'
    + '<div class="cs-rule-flags">'
    + flag("csRuleSub", "含子目录", r.moduleSub !== false, "目录条件是否连同子目录用例一起收录")
    + flag("csRuleWide", "关键词含步骤与前置", !!r.searchWide, "默认只搜标题 / 编号 / 分类；开启后才搜前置、测试数据与步骤")
    + flag("csRuleBug", "只看有缺陷", !!r.bugOnly, "关联缺陷仍未完成（未删除、未进入完成列）")
    + flag("csRuleRegression", "回归口径：失败 / 阻塞 或 有未关闭缺陷", !!r.regression, "与其他条件同时生效（AND），不是替换")
    + '</div>'
    + '<p class="cs-rule-hit" id="csRuleHit" role="status"></p>'
    + '<p class="foot-note">规则按<b>创建人</b>的可见范围计算；读取分组时自动补齐 / 摘除成员引用，因此计数、圈选入计划与发布证据与手工分组同口径。动态分组不能手工增删用例。</p>'
    + '</div>';
  $("csRuleDemand").dataset.req = caseReqId || "";
  ["csRuleStatus", "csRulePri", "csRuleModule", "csRuleDemand", "csRuleOwner"].forEach(function(id){
    $(id).addEventListener("change", function(){ refreshRuleHits(); });
  });
  ["csRuleSub", "csRuleWide", "csRuleBug", "csRuleRegression"].forEach(function(id){
    $(id).addEventListener("change", function(){
      syncRuleRegressionBtn();
      refreshRuleHits();
    });
  });
  $("csRuleQ").addEventListener("input", function(){ refreshRuleHits(); });
  $("csRuleRegressionBtn").addEventListener("click", function(){
    var box = $("csRuleRegression");
    box.checked = !box.checked;
    /* 一键回归集＝回归口径单独成立：清掉结果与缺陷条件，避免叠加后命中为空 */
    if(box.checked){
      $("csRuleStatus").value = "all";
      $("csRuleBug").checked = false;
    }
    syncRuleRegressionBtn();
    refreshRuleHits(true);
  });
  syncRuleRegressionBtn();
  syncRuleHit();
  if(demandOptions.reqId !== caseReqId || demandOptions.error){
    loadDemandOptions(caseReqId).then(function(list){
      var sel = $("csRuleDemand");
      if(!sel || sel.dataset.req !== (caseReqId || "") || csKindValue() !== "dynamic") return;
      var value = sel.value;
      var opts = [["all", "全部"]];
      if(list){
        list.forEach(function(d){ opts.push([d.id, (d.demandNo ? "DM-" + d.demandNo + " · " : "") + cut(d.title, 28)]); });
      }
      opts.push(["__none", "未关联需求"]);
      sel.innerHTML = opts.map(function(o){
        return '<option value="' + esc(o[0]) + '"' + (o[0] === value ? " selected" : "") + '>' + esc(o[1]) + '</option>';
      }).join("") + (list ? "" : '<option value="" disabled>需求候选加载失败，关闭后重开重试</option>');
      if(sel.value !== value) sel.value = "all";
    });
  }
}
function syncRuleRegressionBtn(){
  var btn = $("csRuleRegressionBtn"), box = $("csRuleRegression");
  if(!btn || !box) return;
  btn.setAttribute("aria-pressed", box.checked ? "true" : "false");
  btn.classList.toggle("primary", box.checked);
}
/* 可见成员名单：候选取本项目花名册（能看到本项目的人），创建人始终可见不占名额 */
function whoCountText(){
  return "已选 <b>" + whoSelectedIds().length + "</b> / " + SET_MAX_MEMBERS
    + " 人；创建人始终可见，不占名额。名单外成员看不到该分组，也不能按它筛选。";
}
function syncWhoCount(){
  var el = $("csWhoCount");
  if(el) el.innerHTML = whoCountText();
}
function syncWhoRows(){
  var box = $("csWhoList");
  if(!box) return;
  var full = whoSelectedIds().length >= SET_MAX_MEMBERS;
  Array.prototype.forEach.call(box.querySelectorAll("[data-cs-who]"), function(input){
    var on = !!setWhoSel[input.dataset.csWho];
    input.checked = on;
    input.disabled = !on && full;
    var row = input.closest(".cs-who-row");
    if(row){
      row.classList.toggle("on", on);
      row.title = (!on && full ? "已达 " + SET_MAX_MEMBERS + " 人上限；" : "") + (row.dataset.sub || "");
    }
  });
  syncWhoCount();
}
function renderWhoList(){
  var box = $("csWhoList");
  if(!box) return;
  if(setWhoLoading){ box.innerHTML = UI.skeletonRows(3); syncWhoCount(); return; }
  if(setWhoError){
    box.innerHTML = '<p class="tc-side-empty">成员候选加载失败：' + esc(setWhoError)
      + ' <button class="btn sm ghost" type="button" data-cs-who-retry>重试</button></p>';
    syncWhoCount();
    return;
  }
  var q = setWhoQuery.trim().toLowerCase();
  var list = setWhoOptions.filter(function(o){
    if(!q) return true;
    return (o.name + " " + (o.company || "") + " " + (o.role || "") + " " + (o.secondary || []).join(" ")).toLowerCase().indexOf(q) >= 0;
  });
  if(!list.length){
    box.innerHTML = '<p class="tc-side-empty">' + (setWhoOptions.length
      ? "没有匹配「" + esc(setWhoQuery.trim()) + "」的成员"
      : "本项目还没有其他成员；先在成员管理里邀请并授权，再回来指定可见名单") + '</p>';
    syncWhoCount();
    return;
  }
  box.innerHTML = list.map(function(o){
    var sub = optionSubText(o);
    return '<label class="cs-who-row" data-sub="' + esc(sub) + '" title="' + esc(sub) + '">'
      + '<input type="checkbox" data-cs-who="' + esc(o.id) + '" />'
      + avatarHTML(o.name)
      + '<span class="pp-opt-main">' + peopleNameHTML(o) + peopleSubHTML(o) + '</span></label>';
  }).join("");
  syncWhoRows();
}
function loadWhoOptions(){
  var reqId = setOpReqId();
  if(!rt.currentWs || !reqId) return;
  setWhoLoading = true;
  setWhoError = "";
  renderWhoList();
  loadProjectMembers(rt.currentWs.id, reqId).then(function(data){
    setWhoLoading = false;
    var me = (rt.currentUser || {}).id;
    setWhoOptions = ((data && data.members) || []).map(memberToOption).filter(function(o){ return o.id && o.id !== me; });
    renderWhoList();
  }).catch(function(ex){
    setWhoLoading = false;
    setWhoError = ex.message || "网络异常";
    renderWhoList();
  });
}
function renderWhoPicker(){
  var wrap = $("csWhoWrap");
  if(!wrap) return;
  wrap.innerHTML = '<label class="cs-who-search">' + icon("search", 13)
    + '<input type="search" id="csWhoSearch" placeholder="搜索成员姓名 / 公司 / 岗位" aria-label="搜索可见成员" autocomplete="off" value="' + esc(setWhoQuery) + '" /></label>'
    + '<div class="cs-who-list" id="csWhoList" role="group" aria-label="可见成员名单"></div>'
    + '<p class="foot-note" id="csWhoCount"></p>';
  $("csWhoSearch").addEventListener("input", function(){ setWhoQuery = this.value; renderWhoList(); });
  $("csWhoList").addEventListener("change", function(e){
    var input = e.target.closest("[data-cs-who]");
    if(!input) return;
    var id = input.dataset.csWho;
    if(input.checked){
      if(whoSelectedIds().length >= SET_MAX_MEMBERS){
        input.checked = false;
        toast("指定成员最多 " + SET_MAX_MEMBERS + " 位，请改用团队共享", "warn");
        return;
      }
      setWhoSel[id] = true;
    }else{
      delete setWhoSel[id];
    }
    /* 只同步勾选态与上限，不整表重渲染：重渲染会把焦点从当前复选框上抢走 */
    syncWhoRows();
  });
  $("csWhoList").addEventListener("click", function(e){
    if(e.target.closest("[data-cs-who-retry]")) loadWhoOptions();
  });
  renderWhoList();
}
function syncSetDialog(){
  var vis = csVisValue(), kind = csKindValue(), s = setDialogSnap;
  $("csWhoWrap").hidden = vis !== "members";
  if(vis === "members" && !setWhoOptions.length && !setWhoLoading && !setWhoError) loadWhoOptions();
  $("csRuleWrap").hidden = kind !== "dynamic";
  var canInit = !editingSetId && !caseScopeAll && caseTotal > 0;
  $("csInitWrap").hidden = kind !== "manual" || !canInit;
  $("csInitHint").textContent = canInit
    ? "范围 = " + filterSummaryText(caseFilterQuery()) + "；含未加载的行，一次最多 2000 条。"
    : "";
  $("csNarrowWarn").hidden = !(s && s.visibility === "team" && vis !== "team");
  var hint = $("csKindHint");
  if(s && setDynamic(s) && kind === "manual"){
    hint.hidden = false;
    hint.textContent = "改为手工挑选后，当前已收录的 " + (s.caseCount || 0) + " 条成员保留，之后不再自动增删。";
  }else if(s && !setDynamic(s) && kind === "dynamic"){
    hint.hidden = false;
    hint.textContent = "改为动态收录后成员由规则重新派生：手工加入但不再命中条件的用例会被移出。";
  }else{
    hint.hidden = true;
  }
  if(kind === "dynamic") refreshRuleHits();
}
function openSetDialog(id, parentId, reqId){
  setDialogReq = reqId || "";
  setDialogSets = reqId ? ((caseAllEntry(reqId) || {}).list || []) : null;
  if(!setOpWritable()){ toast("当前项目只读，无法维护分组", "warn"); return; }
  var s = id ? setOpById(id) : null;
  if(id && !s){ toast("分组不存在或不可见", "warn"); return; }
  if(s && !s.editable){
    toast(s.visibility === "members" ? "指定成员可见的分组只有创建人可以修改" : "个人分组只有创建人可以修改", "warn");
    return;
  }
  var parent = !s && parentId ? setOpById(parentId) : null;
  if(!s && parentId && !parent){ toast("父分组不存在，请刷新后重试", "warn"); return; }
  editingSetId = s ? s.id : null;
  setDialogSnap = s || null;
  setDialogParent = parent ? parent.id : "";
  setDialogParentVis = parent ? parent.visibility : "";
  $("caseSetTitle").textContent = (s ? "编辑分组 · " + s.name
    : (parent ? "新建子分组 · " + parent.name : "新建分组"))
    + (reqId ? "（" + reqNameOf(reqId) + "）" : "");
  $("csName").value = s ? s.name : "";
  $("csNote").value = s && s.note ? s.note : "";
  $("fSetName").classList.remove("invalid");
  var vis = s ? s.visibility : (parent ? parent.visibility : "team");
  var me = (rt.currentUser || {}).id;
  /* 收窄团队分组只允许创建人：直接禁用选项并说明原因，而不是等保存报错 */
  var narrowLocked = !!(s && s.visibility === "team" && s.createdByUserId && me && s.createdByUserId !== me);
  Array.prototype.forEach.call(document.querySelectorAll('input[name="csVis"]'), function(r){
    r.checked = r.value === vis;
    r.disabled = !!parent || (narrowLocked && r.value !== "team");
  });
  var ph = $("csParentHint");
  if(ph){
    ph.hidden = !parent;
    ph.textContent = parent
      ? "子分组挂在「" + parent.name + "」下，可见范围与名单随父组继承（" + SET_VIS_LABEL[parent.visibility] + "）；要改范围请改父组。"
      : "";
  }
  var kind = setDynamic(s) ? "dynamic" : "manual";
  Array.prototype.forEach.call(document.querySelectorAll('input[name="csKind"]'), function(r){ r.checked = r.value === kind; });
  setWhoSel = {};
  setWhoQuery = "";
  setWhoOptions = [];
  setWhoError = "";
  setWhoLoading = false;
  if(s && s.memberIds) s.memberIds.forEach(function(uid){ setWhoSel[uid] = true; });
  renderWhoPicker();
  var rule = null;
  if(s && s.ruleJson){
    try{ rule = JSON.parse(s.ruleJson); }
    catch(e){ rule = null; toast("分组规则无法解析，请重新设置收录条件", "warn"); }
  }
  renderRuleBuilder(rule);
  setRuleHit = { n: 0, loading: false, error: "", seq: setRuleHit.seq + 1 };
  $("csInit").checked = false;
  $("csInitN").textContent = reqId ? (Number(caseProjTotals[reqId]) || 0) : caseTotal;
  syncSetDialog();
  UI.openModal($("dlgCaseSet"), "input");
  if(kind === "dynamic") refreshRuleHits(true);
}
function saveCaseSet(){
  if(setSaving) return;
  var opReq = setDialogReq;
  var name = $("csName").value.trim();
  if(!name){ $("fSetName").classList.add("invalid"); toast("请填写分组名称", "warn"); return; }
  var vis = csVisValue(), kind = csKindValue();
  var wasEdit = editingSetId;
  var body = { name: name, note: $("csNote").value.trim() || null, visibility: vis, kind: kind };
  if(!wasEdit && setDialogParent) body.parentId = setDialogParent;
  if(vis === "members" && !setDialogParent){
    var ids = whoSelectedIds();
    if(!ids.length){ toast("「指定成员可见」至少要选一位成员", "warn"); return; }
    if(ids.length > SET_MAX_MEMBERS){ toast("指定成员最多 " + SET_MAX_MEMBERS + " 位，请改用团队共享", "warn"); return; }
    body.memberIds = ids;
  }
  if(kind === "dynamic"){
    var rule = csRuleValue();
    if(setRuleEmpty(rule)){ toast("动态分组至少要有一个收录条件，否则等于收录全部用例", "warn"); return; }
    if(!setRuleHit.loading && !setRuleHit.error && setRuleHit.n > SET_MAX_RULE_HITS){
      toast("规则命中 " + setRuleHit.n + " 条，超出上限 " + SET_MAX_RULE_HITS + "，请先收窄条件", "warn");
      return;
    }
    body.rule = rule;
  }
  if(!wasEdit) body.reqId = setOpReqId();
  var withInit = kind === "manual" && !wasEdit && !opReq && $("csInit").checked && caseTotal > 0;
  var initFilter = withInit ? caseFilterQuery() : null;
  setSaving = true;
  var parentOpen = !wasEdit && setDialogParent;
  setCaseBusy($("btnSaveCaseSet"), true, "保存中…");
  var call = wasEdit
    ? API.put("/api/case-sets/" + encodeURIComponent(wasEdit), body)
    : API.post("/api/case-sets", body);
  call.then(function(s){
    if(!withInit || !s || !s.id) return { added: 0, id: s && s.id, count: s && s.caseCount };
    return API.post("/api/case-sets/" + encodeURIComponent(s.id) + "/members",
      { allFiltered: true, filter: initFilter, excludeIds: [] }).then(function(r){
      return { added: (r && r.added) || 0, id: s.id };
    }, function(ex){
      return { addError: ex.message || "按筛选加入失败", id: s.id };
    });
  }).then(function(r){
    setSaving = false;
    setCaseBusy($("btnSaveCaseSet"), false);
    setDialogReq = "";
    setDialogSets = null;
    UI.closeModal($("dlgCaseSet"));
    var kindText = kind === "dynamic" ? "动态收录" : "手工挑选";
    if(wasEdit){
      toast("分组「" + name + "」已更新（" + SET_VIS_LABEL[vis] + " · " + kindText + "）", "fs");
    }else if(r.addError){
      toast("分组「" + name + "」已创建，但按筛选加入失败：" + r.addError, "warn");
    }else{
      var n = kind === "dynamic" ? (r.count || 0) : (r.added || 0);
      toast("分组「" + name + "」已创建（" + SET_VIS_LABEL[vis] + " · " + kindText + "）"
        + (n ? "，收录 " + n + " 条用例" : ""), "fs");
    }
    afterSetOp(opReq).then(function(){
      /* 写完整段项目在树里展开：新建的分组要立刻看得见 */
      if(opReq) caseAllOpen[opReq] = true;
      else if(parentOpen) caseSetOpen[parentOpen] = true;
      if(opReq) renderAllSetPanel(); else renderSetPanel();
      /* 从「加入分组」里顺手新建的分组，建完直接选中，省掉再找一次 */
      if(!wasEdit && r.id && $("dlgSetPick").classList.contains("open")){
        setPickSel = r.id;
        renderSetPickList();
        $("btnSetPickOk").disabled = false;
      }
    });
  }).catch(function(ex){
    setSaving = false;
    setCaseBusy($("btnSaveCaseSet"), false);
    toast(ex.message || "保存分组失败", "bad");
  });
}
function deleteCaseSet(id, reqId){
  var list = reqId ? ((caseAllEntry(reqId) || {}).list || []) : caseSets;
  var s = null;
  for(var i = 0; i < list.length; i++) if(list[i].id === id){ s = list[i]; break; }
  if(!s){ toast("分组不存在或不可见", "warn"); return; }
  var writable = reqId ? canManageCase(reqId) : isWritable();
  if(!writable){ toast("当前项目只读，无法维护分组", "warn"); return; }
  if(!s.editable){ toast("只有创建人可以删除这个分组", "warn"); return; }
  var kids = 0;
  list.forEach(function(x){ if((x.parentId || "") === id) kids++; });
  if(kids){
    toast("分组「" + s.name + "」下还有 " + kids + " 个子分组，请先移走或删除子分组", "warn");
    return;
  }
  UI.showConfirm({
    title: "删除分组", okText: "删除分组",
    msg: "删除分组「<b>" + esc(s.name) + "</b>」（" + (s.caseCount || 0) + " 条成员引用）？<b>用例本体保留</b>，只是不再属于这个分组。已加入测试计划的用例不受影响。"
  }).then(function(ok){
    if(!ok) return;
    return API.del("/api/case-sets/" + encodeURIComponent(id)).then(function(){
      toast("分组「" + s.name + "」已删除，用例本体保留", "fs");
      if(setFilter === id) setFilter = "all";
      if(caseSelScope && caseSelScope.dim === "set" && caseSelScope.key === id) resetCaseSel();
      if(reqId){
        if(caseAllProj === reqId && caseAllSet === id) caseAllSet = "";
        delete caseAllSets[reqId];
        loadCaseSetsAll(false);
        if(caseAllNarrow()) syncScopeBar();
        renderAllSetPanel();
        if(caseAllProj === reqId && !caseAllSet) loadCasesKeepingScroll();
      }else{
        afterStructureChange();
      }
    }).catch(function(ex){ toast(ex.message || "删除分组失败", "bad"); });
  });
}
/* 撤销加入只移出本次真正新增的成员：按筛选加入时范围里可能混着原本就在组内的用例。
   服务端一次最多收 200 个 ID，超出按批移出。 */
function removeSetMemberIds(setId, ids){
  var i = 0, removed = 0;
  function next(){
    if(i >= ids.length) return Promise.resolve(removed);
    var chunk = ids.slice(i, i + 200);
    i += 200;
    return API.post("/api/case-sets/" + encodeURIComponent(setId) + "/members/remove", { ids: chunk }).then(function(r){
      removed += (r && r.removed) || 0;
      return next();
    });
  }
  return next();
}
function joinSet(setId, selection, count){
  var s = setById(setId);
  var label = s ? s.name : setId;
  if(setDynamic(s)){
    toast("「" + label + "」是动态分组，成员由规则自动收录；要手工增删请先在编辑分组里改为手工挑选", "warn");
    return Promise.resolve();
  }
  return API.post("/api/case-sets/" + encodeURIComponent(setId) + "/members", selection).then(function(r){
    var added = (r && r.added) || 0, already = (r && r.already) || 0, matched = (r && r.matched) || count;
    if(!added){
      toast("没有新增：命中的 " + matched + " 条都已在分组「" + label + "」内", "warn");
      return;
    }
    var ids = (r && r.addedIds) || [];
    var msg = "已加入分组「" + label + "」" + added + " 条" + (already ? "（跳过 " + already + " 条已在组内）" : "");
    if(ids.length){
      UI.toastAction(msg, "撤销", function(){
        removeSetMemberIds(setId, ids).then(function(n){
          toast("已撤销：从分组「" + label + "」移出 " + n + " 条（用例本体保留）", "fs");
          afterStructureChange();
        }).catch(function(ex){ toast(ex.message || "撤销失败", "bad"); });
      }, "fs");
    }else{
      toast(msg, "fs");
    }
    afterStructureChange();
  }).catch(function(ex){ toast(ex.message || "加入分组失败", "bad"); });
}
function leaveSet(setId){
  var n = caseSelCount();
  if(!n){ toast("请先勾选用例", "warn"); return; }
  /* 全部项目收窄时单项目分组缓存可能没取过，名称与动态判定改读全量树缓存 */
  var s = setById(setId) || (caseScopeAll ? caseAllSetById(caseReqId, setId) : null);
  var label = s ? s.name : "所选分组";
  if(setDynamic(s)){
    toast("「" + label + "」是动态分组，成员由规则自动收录，不能手工移出；请改规则或改为手工挑选", "warn");
    return;
  }
  UI.showConfirm({
    title: "移出分组", okText: "移出 " + n + " 条",
    msg: "把已选的 <b>" + n + "</b> 条用例从分组「<b>" + esc(label) + "</b>」移出？<b>用例本体保留</b>，只是不再属于这个分组。"
  }).then(function(ok){
    if(!ok) return;
    return API.post("/api/case-sets/" + encodeURIComponent(setId) + "/members/remove", caseSelection()).then(function(r){
      toast("已从分组「" + label + "」移出 " + ((r && r.removed) || 0) + " 条（用例本体保留）", "fs");
      clearCaseSel();
      afterStructureChange();
    }).catch(function(ex){ toast(ex.message || "移出分组失败", "bad"); });
  });
}
/* 批量加入分组：先选目标分组，范围沿用批量条的勾选 / 全选筛选结果 */
function openSetPick(){
  if(!caseHasSel()){ toast("请先勾选用例，或用「全选筛选结果」", "warn"); return; }
  if(!isWritable()){ toast("当前项目只读，无法维护分组", "warn"); return; }
  setPickSel = "";
  $("setPickSub").textContent = "已选 " + caseSelCount() + " 条"
    + (caseSelAll ? "（按筛选条件生效，含未加载的行）" : "") + "；加入是引用不复制用例，已在组内的自动跳过。";
  $("btnSetPickOk").disabled = true;
  $("setPickList").innerHTML = UI.skeletonRows(3);
  UI.openModal($("dlgSetPick"));
  loadCaseSets(true).then(renderSetPickList);
}
function renderSetPickList(){
  var box = $("setPickList");
  if(!box) return;
  if(caseSetsLoading){ box.innerHTML = UI.skeletonRows(3); return; }
  if(caseSetsError){ box.innerHTML = UI.errorState(caseSetsError); return; }
  if(!caseSets.length){
    box.innerHTML = '<p class="tc-side-empty">还没有分组，点下方「新建分组」建第一个。</p>';
    return;
  }
  box.innerHTML = caseSets.map(function(s){
    var dyn = setDynamic(s);
    var on = setPickSel === s.id;
    var sub = dyn ? "动态收录 · 成员由规则派生，不能手工加入"
      : (s.visibility === "members" ? "指定成员可见 · 创建人 + 名单内成员"
        : (s.visibility === "personal" ? "仅自己可见 · 只有自己能看" : "团队共享 · 项目成员可见"));
    return '<button class="set-pick-item' + (on ? " on" : "") + '" type="button" data-set-pick="' + esc(s.id) + '"'
      + (s.editable && !dyn ? "" : " disabled") + ' aria-pressed="' + (on ? "true" : "false") + '">'
      + '<span class="tc-set-ico">' + icon(dyn ? "refresh" : "layers", 13) + '</span>'
      + '<span class="set-pick-main"><b>' + esc(s.name) + '</b>'
      + '<small>' + sub + (s.editable || dyn ? "" : " · 只读") + '</small></span>'
      + '<span class="set-pick-n">' + (s.caseCount || 0) + ' 条</span>'
      + (on ? icon("check", 14) : "")
      + '</button>';
  }).join("");
}
function doSetPick(){
  if(setPickBusy || !setPickSel) return;
  var s = setById(setPickSel);
  if(!s){ toast("分组不存在或不可见", "warn"); return; }
  setPickBusy = true;
  setCaseBusy($("btnSetPickOk"), true, "加入中…");
  joinSet(setPickSel, caseSelection(), caseSelCount()).then(function(){
    setPickBusy = false;
    setCaseBusy($("btnSetPickOk"), false);
    UI.closeModal($("dlgSetPick"));
  }, function(){
    setPickBusy = false;
    setCaseBusy($("btnSetPickOk"), false);
  });
}

/* ---------- 拖拽归类：目录＝移动（单归属），分组＝加入（多归属） ---------- */

function caseDragSelection(c){
  if(caseSelAll) return { selection: caseSelection(), count: caseSelCount(), anchor: c.id };
  if(caseSel[c.id]){
    var ids = caseSelIds();
    if(ids.length > 1) return { selection: { ids: ids }, count: ids.length, anchor: c.id };
  }
  return { selection: { ids: [c.id] }, count: 1, anchor: c.id };
}
/* 拖动中不整表重渲染：重渲染会销毁拖动源节点，浏览器会直接取消这次拖拽 */
function markDraggingRows(on){
  Array.prototype.forEach.call($("tcList").querySelectorAll(".tc-row"), function(row){
    var box = row.querySelector("[data-tc-pick]");
    var anchor = !!caseDrag && row.dataset.tcDrag === caseDrag.anchor;
    row.classList.toggle("is-dragging", !!on && (anchor || !!(box && box.checked)));
  });
}
function clearDropTarget(){
  if(caseDropEl){ caseDropEl.classList.remove("drop-on"); caseDropEl = null; }
}
function setDropTarget(el, label, action){
  if(caseDropEl !== el){
    clearDropTarget();
    caseDropEl = el;
    if(el) el.classList.add("drop-on");
  }
  if(caseDrag){ caseDrag.target = label; caseDrag.action = action; syncDropBanner(); }
}
/* ---------- 目录 / 分组自身的拖拽：中间＝换父级，上下边缘＝同级排序 ---------- */

var structDropEl = null;
var structDropZone = "";
function clearStructDropTarget(){
  if(structDropEl) structDropEl.classList.remove("drop-before", "drop-after", "drop-into");
  structDropEl = null;
  structDropZone = "";
}
function markStructDropTarget(el, zone){
  if(structDropEl !== el){
    clearStructDropTarget();
    structDropEl = el;
  }
  if(structDropZone !== zone){
    if(structDropEl) structDropEl.classList.remove("drop-before", "drop-after", "drop-into");
    structDropZone = zone;
    if(el) el.classList.add("drop-" + zone);
  }
}
function structZoneOf(el, e){
  var r = el.getBoundingClientRect();
  var y = (e.clientY - r.top) / Math.max(1, r.height);
  return y < 0.3 ? "before" : (y > 0.7 ? "after" : "into");
}
function setDescendsFrom(ancId, id){
  var cur = setById(id), guard = 0;
  while(cur && cur.parentId && guard++ < 64){
    if(cur.parentId === ancId) return true;
    cur = setById(cur.parentId);
  }
  return false;
}
function dirDescendsFrom(ancId, id){
  var cur = moduleNodeById(id), guard = 0;
  while(cur && cur.parentId && guard++ < 64){
    if(cur.parentId === ancId) return true;
    cur = moduleNodeById(cur.parentId);
  }
  return false;
}
function dragOverStruct(e, kind){
  var drag = kind === "set" ? caseSetDrag : caseDirDrag;
  var el = e.target && e.target.closest ? e.target.closest(kind === "set" ? "[data-tc-set]" : "[data-tc-dir]") : null;
  var id = el ? (kind === "set" ? el.dataset.tcSet : el.dataset.tcDir) : "";
  var special = kind === "set" ? id === "__none" : (id === "all" || id === "__none");
  var cycle = id ? (kind === "set" ? setDescendsFrom(drag.id, id) : dirDescendsFrom(drag.id, id)) : true;
  if(!el || special || drag.id === id || cycle){
    clearStructDropTarget();
    drag.target = "";
    drag.action = "";
    syncDropBanner();
    return;
  }
  if(kind === "set"){
    var ts = setById(id);
    if(!ts || !ts.editable){ clearStructDropTarget(); drag.target = ""; drag.action = ""; syncDropBanner(); return; }
  }
  var zone = structZoneOf(el, e);
  e.preventDefault();
  try{ e.dataTransfer.dropEffect = "move"; }catch(err){ /* 同用例拖拽 */ }
  markStructDropTarget(el, zone);
  drag.target = kind === "set" ? (setById(id) || {}).name : modulePathOf(id);
  drag.action = zone === "into"
    ? (kind === "set" ? "成为子分组（继承可见范围）：" : "成为子目录：")
    : (zone === "before" ? "排到它前面：" : "排到它后面：");
  syncDropBanner();
}
function dropStruct(e, kind){
  var drag = kind === "set" ? caseSetDrag : caseDirDrag;
  var el = e.target && e.target.closest ? e.target.closest(kind === "set" ? "[data-tc-set]" : "[data-tc-dir]") : null;
  var id = el ? (kind === "set" ? el.dataset.tcSet : el.dataset.tcDir) : "";
  var zone = el ? (structDropEl === el ? structDropZone : structZoneOf(el, e)) : "";
  caseSetDrag = null;
  caseDirDrag = null;
  clearStructDropTarget();
  syncDropBanner();
  if(!drag || !el || !id || !zone || drag.id === id || reorderBusy) return;
  /* 落点没经过 dragover 也会到这里（脚本派发、拖拽中途重渲染）：成环与只读节点必须再挡一次，
     不能只靠 dragover 不标落点来拦 */
  if(kind === "set"){
    var ts = setById(id);
    if(!ts || !ts.editable || setDescendsFrom(drag.id, id)) return;
  }else if(dirDescendsFrom(drag.id, id)){
    return;
  }
  if(kind === "set") applySetDrag(drag, id, zone);
  else applyDirDrag(drag, id, zone);
}
function caseSetBody(s, parentId){
  var body = { name: s.name, note: s.note || null, visibility: s.visibility,
    kind: setDynamic(s) ? "dynamic" : "manual" };
  if(setDynamic(s) && s.ruleJson){
    try{ body.rule = JSON.parse(s.ruleJson); }catch(err){ body.rule = null; }
  }
  if(parentId !== undefined) body.parentId = parentId;
  return body;
}
function applySetDrag(drag, targetId, zone){
  var s = setById(drag.id), target = setById(targetId);
  if(!s || !target) return;
  if(zone === "into"){
    reorderBusy = true;
    API.put("/api/case-sets/" + encodeURIComponent(s.id), caseSetBody(s, target.id)).then(function(){
      reorderBusy = false;
      caseSetOpen[target.id] = true;
      toast("分组「" + s.name + "」已挂到「" + target.name + "」下，可见范围随父组", "fs");
      afterStructureChange();
    }).catch(function(ex){
      reorderBusy = false;
      toast(ex.message || "移动分组失败", "bad");
    });
    return;
  }
  var parentId = target.parentId || "";
  var sib = caseSets.filter(function(x){ return (x.parentId || "") === parentId; });
  var locked = sib.filter(function(x){ return !x.editable; });
  if(locked.length){ toast("同级里有你无权调整的分组，无法手动排序", "warn"); return; }
  var ids = sib.map(function(x){ return x.id; }).filter(function(id){ return id !== s.id; });
  var at = ids.indexOf(target.id);
  if(at < 0) at = ids.length;
  ids.splice(zone === "after" ? at + 1 : at, 0, s.id);
  reorderBusy = true;
  var moveFirst = (s.parentId || "") !== parentId
    ? API.put("/api/case-sets/" + encodeURIComponent(s.id), caseSetBody(s, parentId))
    : Promise.resolve();
  moveFirst.then(function(){
    return API.put("/api/case-sets/order", { reqId: caseReqId, parentId: parentId, ids: ids });
  }).then(function(){
    reorderBusy = false;
    caseSetOpen[parentId] = true;
    toast("分组顺序已更新", "fs");
    afterStructureChange();
  }).catch(function(ex){
    reorderBusy = false;
    toast(ex.message || "调整分组顺序失败", "bad");
  });
}
function applyDirDrag(drag, targetId, zone){
  var n = moduleNodeById(drag.id), target = moduleNodeById(targetId);
  if(!n || !target) return;
  var move = function(parentId){
    return API.put("/api/test-modules/" + encodeURIComponent(n.id), { name: n.name, parentId: parentId });
  };
  if(zone === "into"){
    reorderBusy = true;
    move(target.id).then(function(){
      reorderBusy = false;
      caseDirOpen[target.id] = true;
      toast("目录「" + n.name + "」已挂到「" + target.name + "」下", "fs");
      afterStructureChange();
    }).catch(function(ex){
      reorderBusy = false;
      toast(ex.message || "移动目录失败", "bad");
    });
    return;
  }
  var parentId = target.parentId || "";
  var ids = caseModuleNodes.filter(function(x){ return (x.parentId || "") === parentId; })
    .map(function(x){ return x.id; })
    .filter(function(id){ return id !== n.id; });
  var at = ids.indexOf(target.id);
  if(at < 0) at = ids.length;
  ids.splice(zone === "after" ? at + 1 : at, 0, n.id);
  reorderBusy = true;
  var moveFirst = (n.parentId || "") !== parentId ? move(parentId) : Promise.resolve();
  moveFirst.then(function(){
    return API.put("/api/test-modules/order?reqId=" + encodeURIComponent(caseReqId)
      + "&parentId=" + encodeURIComponent(parentId), { ids: ids });
  }).then(function(){
    reorderBusy = false;
    caseDirOpen[parentId] = true;
    toast("目录顺序已更新", "fs");
    afterStructureChange();
  }).catch(function(ex){
    reorderBusy = false;
    toast(ex.message || "调整目录顺序失败", "bad");
  });
}


function dropTargetOf(el){
  if(!el) return null;
  if(el.dataset.tcDir && el.dataset.tcDir !== "all"){
    var id = el.dataset.tcDir;
    if(id === "__none") return { kind: "module", id: "", label: "未归类", action: "移出目录（变为未归类）" };
    return { kind: "module", id: id, label: modulePathOf(id) || id, action: "移动归属（原目录移出）" };
  }
  if(el.dataset.tcSet && el.dataset.tcSet !== "__none"){
    var s = setById(el.dataset.tcSet);
    /* 动态分组不接受拖入：成员由规则派生，落点直接不成立，避免拖完才报错 */
    if(setDynamic(s)) return null;
    return { kind: "set", id: el.dataset.tcSet, label: s ? s.name : el.dataset.tcSet, action: "加入分组（原分组保留）" };
  }
  if(el.dataset.tcSegDrop){
    var key = el.dataset.tcSegDrop, seg = segmentByKey(key);
    var label = seg ? seg.label : key;
    if(caseGroupBy === "module"){
      return key === "__none"
        ? { kind: "module", id: "", label: "未归类", action: "移出目录（变为未归类）" }
        : { kind: "module", id: key, label: label, action: "移动归属（原目录移出）" };
    }
    if(caseGroupBy === "set") return setDynamic(setById(key)) ? null : { kind: "set", id: key, label: label, action: "加入分组（原分组保留）" };
    if(caseGroupBy === "priority"){
      return key === "__none"
        ? { kind: "priority", id: "", label: "未设置优先级", action: "清空优先级" }
        : { kind: "priority", id: key, label: label, action: "改优先级为 " + key };
    }
  }
  return null;
}
function applyCaseDrop(t, drag){
  if(t.kind === "set"){ joinSet(t.id, drag.selection, drag.count); return; }
  if(t.kind === "priority"){ confirmPriorityDrop(t, drag); return; }
  confirmMoveModule(t.id, t.label, drag);
}
function moveFromLabel(selection){
  if(selection.allFiltered) return "筛选范围内的原目录";
  var ids = selection.ids || [], labels = {}, missing = 0;
  ids.forEach(function(id){
    var c = caseById(id);
    if(!c){ missing++; return; }
    var l = caseModuleLabel(c) || "未归类";
    labels[l] = true;
  });
  if(missing) return "原目录（部分行未加载）";
  var keys = Object.keys(labels);
  if(keys.length === 1) return keys[0];
  return keys.length + " 个目录";
}
function dragPreviewText(selection){
  if(selection.allFiltered) return "按筛选条件生效，含未加载的行";
  var titles = (selection.ids || []).slice(0, 4).map(function(id){
    var c = caseById(id);
    return c ? (caseNoText(c) ? caseNoText(c) + " " : "") + c.title : id;
  });
  var rest = (selection.ids || []).length - titles.length;
  return titles.join("；") + (rest > 0 ? " 等 " + (rest + titles.length) + " 条" : "");
}
function confirmMoveModule(targetId, targetLabel, drag){
  var n = drag.count;
  var to = targetId ? targetLabel : "未归类";
  UI.showConfirm({
    title: "移动 " + n + " 条用例", danger: false, okText: "移动 " + n + " 条",
    msg: '<div class="tc-move-arrow"><span class="from">' + esc(moveFromLabel(drag.selection)) + '</span>'
      + icon("right", 14) + '<span class="to">' + esc(to) + '</span></div>'
      + '<ul class="tc-move-notes">'
      + '<li>' + icon("check", 12) + '<span>用例编号<b>不变</b>，缺陷与评审仍可用旧编号引用</span></li>'
      + '<li>' + icon("check", 12) + '<span>执行流水、失败证据、缺陷回链<b>全部保留</b></span></li>'
      + '<li>' + icon("alert", 12) + '<span>覆盖矩阵与目录计数<b>随之变化</b>；已冻结的发布快照不受影响</span></li>'
      + '<li>' + icon("alert", 12) + '<span>计划按用例引用，移动后<b>计划范围不变</b></span></li>'
      + '</ul>'
      + '<p class="tc-move-preview">' + esc(dragPreviewText(drag.selection)) + '</p>'
  }).then(function(ok){
    if(!ok) return;
    return API.post("/api/test-cases/move-module", { selection: drag.selection, moduleId: targetId || null }).then(function(r){
      var moved = (r && r.moved) || 0, items = (r && r.items) || [];
      if(!moved){ toast("没有变化：这些用例已经在「" + to + "」", "fs"); return; }
      var msg = "已移动 " + moved + " 条到「" + to + "」";
      if(r && r.skipped) msg += "，跳过 " + r.skipped + " 条（已不存在或无权修改）";
      if(items.length){
        UI.toastAction(msg, "撤销", function(){
          API.post("/api/test-cases/restore-module", { items: items }).then(function(rr){
            toast("已撤销移动，恢复 " + ((rr && rr.restored) || 0) + " 条的原目录归属", "fs");
            afterStructureChange();
          }).catch(function(ex){ toast(ex.message || "撤销失败", "bad"); });
        }, "fs");
      }else{
        toast(msg, "fs");
      }
      clearCaseSel();
      afterStructureChange();
    }).catch(function(ex){ toast(ex.message || "移动失败", "bad"); });
  });
}
function confirmPriorityDrop(t, drag){
  var clear = !t.id, n = drag.count;
  UI.showConfirm({
    title: clear ? "清空 " + n + " 条用例的优先级" : "把 " + n + " 条用例改为 " + t.id,
    danger: false, okText: clear ? "清空优先级" : "改为 " + t.id,
    msg: (clear ? "已选用例的优先级将被清空" : "已选用例的优先级统一改为 <b>" + esc(t.id) + "</b>")
      + "，编号与执行历史不变。"
      + '<p class="tc-move-preview">' + esc(dragPreviewText(drag.selection)) + '</p>'
  }).then(function(ok){
    if(!ok) return;
    var body = Object.assign({}, drag.selection);
    body.priorityAction = clear ? "clear" : "set";
    if(!clear) body.priority = t.id;
    return API.put("/api/test-cases/batch", body).then(function(r){
      toast("已更新 " + ((r && r.updated) || 0) + " 条用例的优先级", "fs");
      clearCaseSel();
      loadCasesKeepingScroll();
    }).catch(function(ex){ toast(ex.message || "改优先级失败", "bad"); });
  });
}

/* ---------- 按筛选圈选入计划：筛选条件即范围 ---------- */

var pbf = {
  byFilter: true, filter: null, excludeIds: [], ids: [], count: 0,
  plans: [], planId: "", loading: false, error: "",
  sum: null, sumLoading: false, sumError: "", sumSeq: 0,
  busy: false, seq: 0, preview: [], previewLoading: false, previewSeq: 0
};
var PBF_STATUS = { draft: "草稿", running: "执行中", done: "已完成" };

function openPlanByFilter(){
  if(caseScopeAll && !caseAllProj){ toast("先在左侧选中一个项目，再加入测试计划", "warn"); return; }
  if(!caseAllEffectiveReq()){ toast("先选择一个项目，再加入测试计划", "warn"); return; }
  if(!canManageTestPlan(caseAllEffectiveReq())){ toast("你对该项目没有测试计划维护权限，无法圈选用例", "warn"); return; }
  var sel = caseHasSel();
  pbf.byFilter = !sel || caseSelAll;
  pbf.filter = pbf.byFilter ? (sel ? caseSelectionFilter() : caseFilterQuery()) : null;
  pbf.excludeIds = sel && caseSelAll ? Object.keys(caseExclude) : [];
  pbf.ids = sel && !caseSelAll ? caseSelIds() : [];
  pbf.count = sel ? caseSelCount() : caseTotal;
  if(!pbf.count){ toast("当前范围没有用例，先放宽筛选或新建用例", "warn"); return; }
  pbf.sum = null;
  pbf.sumError = "";
  pbf.sumLoading = false;
  pbf.plans = [];
  pbf.planId = "";
  pbf.error = "";
  pbf.preview = [];
  pbf.busy = false;
  $("pbfRequired").checked = false;
  $("pbfNewName").value = "";
  $("pbfNewWrap").hidden = true;
  $("pbfDynamic").checked = false;
  $("pbfDynName").value = "";
  renderPbfTags();
  renderPbfPreview();
  renderPbfSum();
  UI.openModal($("dlgPlanByFilter"), "select");
  loadPbfPlans();
}
function pbfDemandLabel(id){
  if(id === "__none") return "未关联需求";
  for(var i = 0; i < cases.length; i++) if(cases[i].demandId === id && cases[i].demandTitle) return cut(cases[i].demandTitle, 24);
  return "指定需求";
}
function renderPbfTags(){
  var box = $("pbfTags");
  if(!box) return;
  var tags = [];
  if(!pbf.byFilter) tags.push("已勾选 " + pbf.count + " 条");
  else if(caseSelAll && caseSelScope) tags.push("全选「" + caseSelScope.label + "」组");
  else if(caseSelAll) tags.push("全选筛选结果");
  else tags.push("当前筛选");
  tags.push(reqNameOf(caseReqId));
  if(pbf.byFilter){
    var f = pbf.filter || {};
    if(f.moduleId) tags.push("目录：" + (f.moduleId === "__none" ? "未归类" : (modulePathOf(f.moduleId) || f.moduleId)) + (f.moduleSub ? "（含子目录）" : ""));
    if(f.pri) tags.push("优先级：" + f.pri);
    if(f.status) tags.push("结果：" + (f.status === "__untested" ? "未执行" : (STATUS_LABEL[f.status] || f.status)));
    if(f.owner) tags.push("执行人：" + f.owner);
    if(f.demandId) tags.push("需求：" + pbfDemandLabel(f.demandId));
    if(f.setId) tags.push("分组：" + (f.setId === "__none" ? "未加入分组" : ((setById(f.setId) || {}).name || "指定分组")));
    if(f.bugOnly) tags.push("仅关联缺陷");
    if(f.q) tags.push("搜索：" + f.q + (f.searchWide ? "（含步骤与前置）" : ""));
  }
  box.innerHTML = tags.map(function(t){ return '<span class="pbf-tag">' + esc(t) + '</span>'; }).join("");
}
function renderPbfPreview(){
  var box = $("pbfPreview"), foot = $("pbfPreviewFoot");
  if(!box) return;
  if(!pbf.byFilter){
    pbf.preview = pbf.ids.slice(0, 8).map(caseById).filter(Boolean);
    paintPbfPreview();
    return;
  }
  pbf.previewLoading = true;
  box.innerHTML = UI.skeletonRows(3);
  /* 预览自己计序号：loadPbfPlans 会推进 pbf.seq，共用一个序号会把预览结果当成过期丢掉 */
  var seq = ++pbf.previewSeq;
  API.get("/api/test-cases", Object.assign({}, pbf.filter, { offset: 0, limit: 8 })).then(function(page){
    if(seq !== pbf.previewSeq) return;
    pbf.previewLoading = false;
    pbf.preview = (page && page.items) || [];
    paintPbfPreview();
  }).catch(function(ex){
    if(seq !== pbf.previewSeq) return;
    pbf.previewLoading = false;
    box.innerHTML = UI.errorState(ex.message || "预览加载失败");
    if(foot) foot.textContent = "";
  });
}
function paintPbfPreview(){
  var box = $("pbfPreview"), foot = $("pbfPreviewFoot");
  if(!box) return;
  box.innerHTML = pbf.preview.length
    ? pbf.preview.map(function(c){
      return '<div class="pbf-row-case">'
        + '<span class="tc-no">' + esc(caseNoText(c)) + '</span>'
        + statusBadgeHTML(c.latestStatus)
        + '<span class="pbf-case-main"><b>' + esc(c.title) + '</b>'
        + '<small>' + esc([caseModuleLabel(c), c.priority || "—", c.demandTitle ? cut(c.demandTitle, 20) : ""].filter(Boolean).join(" · ")) + '</small></span>'
        + '</div>';
    }).join("")
    : '<p class="tc-side-empty">当前范围没有用例。</p>';
  if(foot) foot.textContent = "预览前 " + pbf.preview.length + " 条；实际范围 " + pbf.count + " 条"
    + (pbf.byFilter ? "（含未加载的行）" : "");
}
function loadPbfPlans(){
  var seq = ++pbf.seq;
  pbf.loading = true;
  pbf.error = "";
  renderPbfPlanSelect();
  API.getAllPages("/api/test-plans", { reqId: caseReqId }).then(function(plans){
    if(seq !== pbf.seq) return;
    pbf.loading = false;
    /* 已完成的计划是快照口径，服务端拒绝再加用例，这里直接不列 */
    pbf.plans = (plans || []).filter(function(p){ return p.status !== "done"; });
    pbf.planId = pbf.plans.length ? pbf.plans[0].id : "__new";
    renderPbfPlanSelect();
    refreshPbfSum();
  }).catch(function(ex){
    if(seq !== pbf.seq) return;
    pbf.loading = false;
    pbf.error = ex.message || "计划加载失败";
    pbf.planId = "__new";
    renderPbfPlanSelect();
    renderPbfSum();
  });
}
function renderPbfPlanSelect(){
  var sel = $("pbfPlan");
  if(!sel) return;
  if(pbf.loading){
    sel.innerHTML = '<option value="">计划加载中…</option>';
    sel.disabled = true;
    syncPbfAddBtn();
    return;
  }
  sel.disabled = false;
  sel.innerHTML = pbf.plans.map(function(p){
    return '<option value="' + esc(p.id) + '">' + esc(p.name + " · " + (PBF_STATUS[p.status] || p.status) + "（" + (p.caseCount || 0) + " 条）") + '</option>';
  }).join("") + '<option value="__new">＋ 新建计划…</option>';
  sel.value = pbf.planId || "__new";
  $("pbfNewWrap").hidden = sel.value !== "__new";
  syncPbfAddBtn();
}
/* 试算：命中 / 已在计划 / 本次新增，确认前先把去重结果摆出来 */
function refreshPbfSum(){
  var sel = $("pbfPlan");
  var planId = sel ? sel.value : "";
  pbf.planId = planId;
  $("pbfNewWrap").hidden = planId !== "__new";
  pbf.sum = null;
  pbf.sumError = "";
  if(!pbf.byFilter || !planId || planId === "__new"){
    pbf.sumLoading = false;
    if(pbf.byFilter) pbf.sum = { matched: pbf.count, already: 0, added: pbf.count };
    renderPbfSum();
    return;
  }
  var seq = ++pbf.sumSeq;
  pbf.sumLoading = true;
  renderPbfSum();
  API.post("/api/test-plans/" + encodeURIComponent(planId) + "/cases/by-filter",
    { filter: pbf.filter, excludeIds: pbf.excludeIds, dryRun: true }).then(function(r){
    if(seq !== pbf.sumSeq) return;
    pbf.sumLoading = false;
    pbf.sum = r || null;
    renderPbfSum();
  }).catch(function(ex){
    if(seq !== pbf.sumSeq) return;
    pbf.sumLoading = false;
    pbf.sumError = ex.message || "试算失败";
    renderPbfSum();
  });
}
function renderPbfSum(){
  var el = $("pbfSum");
  if(!el) return;
  if(pbf.error){
    el.innerHTML = '<span class="pbf-err">' + esc(pbf.error) + '（可改用「＋ 新建计划…」）</span>';
    syncPbfAddBtn();
    return;
  }
  if(!pbf.byFilter){
    el.innerHTML = '<b>' + pbf.count + '</b><span>条已勾选，将加入所选计划（重复的自动跳过）</span>';
    syncPbfAddBtn();
    return;
  }
  if(pbf.sumLoading){
    el.innerHTML = '<span class="pbf-err">正在试算命中与去重…</span>';
    syncPbfAddBtn();
    return;
  }
  if(pbf.sumError){
    el.innerHTML = '<span class="pbf-err">' + esc(pbf.sumError) + '</span>';
    syncPbfAddBtn();
    return;
  }
  var s = pbf.sum || { matched: pbf.count, already: 0, added: pbf.count };
  el.innerHTML = '<b>' + (s.added || 0) + '</b><span>条将加入' + (pbf.planId === "__new" ? "新计划" : "所选计划")
    + '（已去重 ' + (s.already || 0) + ' 条已在计划中）</span>'
    + '<div class="pbf-rows">'
    + '<div class="pbf-row"><span>范围命中</span><span class="n">' + (s.matched || 0) + '</span></div>'
    + '<div class="pbf-row"><span>已在计划中</span><span class="n">-' + (s.already || 0) + '</span></div>'
    + '<div class="pbf-row"><span>本次新增</span><span class="n">' + (s.added || 0) + '</span></div>'
    + '</div>';
  syncPbfAddBtn();
}
function pbfAddCount(){
  if(!pbf.byFilter) return pbf.count;
  return pbf.sum ? (pbf.sum.added || 0) : pbf.count;
}
/* 圈选入计划时顺手把筛选存成动态分组：规则字段与收录口径完全复用，不另造一套条件。
   计划里的用例仍是一次性引用，动态分组只影响下次圈选，两者边界在提示里写明。 */
function pbfRule(){
  if(!pbf.byFilter || !pbf.filter) return null;
  var f = pbf.filter;
  return {
    status: f.status || null, pri: f.pri || null,
    moduleId: f.moduleId || null, moduleSub: !!f.moduleSub,
    demandId: f.demandId || null, owner: f.owner || null,
    bugOnly: !!f.bugOnly, q: f.q || null, searchWide: !!f.searchWide, regression: !!f.regression
  };
}
function syncPbfDyn(){
  var wrap = $("pbfDynWrap"), box = $("pbfDynamic"), nameWrap = $("pbfDynNameWrap"), hint = $("pbfDynHint");
  if(!wrap || !box) return;
  wrap.hidden = false;
  var rule = pbfRule(), block = "";
  if(!rule) block = "勾选模式没有筛选条件可存；要保存动态分组请先设置筛选，或用「全选筛选结果」。";
  else if(pbf.filter.setId) block = "当前范围叠加了「分组」条件，收录规则不能引用其他分组；请先清空分组筛选。";
  else if(pbf.excludeIds.length) block = "已取消勾选 " + pbf.excludeIds.length + " 条；动态分组按规则收录、无法排除个别用例，请改用手工分组。";
  else if(setRuleEmpty(rule)) block = "当前没有筛选条件：动态分组至少要有一个收录条件，否则等于收录全部用例。";
  else if(pbf.count > SET_MAX_RULE_HITS) block = "当前范围 " + pbf.count + " 条，超出动态分组上限 " + SET_MAX_RULE_HITS + " 条，请先收窄筛选。";
  box.disabled = !!block;
  if(block && box.checked) box.checked = false;
  nameWrap.hidden = !box.checked;
  hint.textContent = block ? block
    : (box.checked
      ? "规则 = " + filterSummaryText(rule) + "；可见范围固定为团队共享（进证据）。已加入计划的用例是一次性引用，不随规则变化。"
      : "把当前筛选存成团队共享的动态分组：命中的新用例自动进入，下次发布可直接引用。");
  hint.classList.toggle("cs-warn", !!block);
}
function syncPbfAddBtn(){
  var b = $("btnPbfAdd");
  if(!b) return;
  syncPbfDyn();
  var sel = $("pbfPlan");
  var planId = sel ? sel.value : "";
  var newName = $("pbfNewName").value.trim();
  var n = pbfAddCount();
  var dynName = $("pbfDynamic").checked ? $("pbfDynName").value.trim() : "";
  var block = pbf.busy || pbf.loading || pbf.sumLoading || !!pbf.sumError || !planId
    || (planId === "__new" && !newName)
    || ($("pbfDynamic").checked && !dynName);
  b.disabled = !!block || n <= 0;
  b.textContent = pbf.busy ? "加入中…" : (n > 0 ? "加入 " + n + " 条用例" : "没有可新增的用例");
}
function doPbfAdd(){
  if(pbf.busy) return;
  var planId = $("pbfPlan").value;
  var required = $("pbfRequired").checked;
  var newName = $("pbfNewName").value.trim();
  if(!planId){ toast("先选择目标计划", "warn"); return; }
  if(planId === "__new" && !newName){ toast("请填写新计划名称", "warn"); $("pbfNewName").focus(); return; }
  var dynName = $("pbfDynamic").checked ? $("pbfDynName").value.trim() : "";
  var dynRule = dynName ? pbfRule() : null;
  if($("pbfDynamic").checked && !dynName){ toast("请填写动态分组名称", "warn"); $("pbfDynName").focus(); return; }
  pbf.busy = true;
  syncPbfAddBtn();
  var creating = planId === "__new";
  var create = creating
    ? API.post("/api/test-plans", { reqId: caseReqId, name: newName, status: "draft" })
    : Promise.resolve({ id: planId, name: (pbf.plans.filter(function(p){ return p.id === planId; })[0] || {}).name || "" });
  create.then(function(p){
    var pid = p && p.id ? p.id : planId;
    var call = pbf.byFilter
      ? API.post("/api/test-plans/" + encodeURIComponent(pid) + "/cases/by-filter",
        { filter: pbf.filter, excludeIds: pbf.excludeIds, required: required })
      : API.post("/api/test-plans/" + encodeURIComponent(pid) + "/cases",
        { caseIds: pbf.ids, required: required }).then(function(added){
        var n = added || 0;
        return { matched: pbf.ids.length, already: Math.max(0, pbf.ids.length - n), added: n };
      });
    return call.then(function(r){ return { plan: p, res: r || {}, pid: pid }; });
  }).then(function(out){
    /* 动态分组在计划加入成功之后再建：建组失败不该把已入计划的用例回滚掉 */
    if(!dynRule) return out;
    return API.post("/api/case-sets", { reqId: caseReqId, name: dynName, visibility: "team", kind: "dynamic", rule: dynRule })
      .then(function(s){ out.set = s; return out; }, function(ex){ out.setError = ex.message || "动态分组创建失败"; return out; });
  }).then(function(out){
    pbf.busy = false;
    UI.closeModal($("dlgPlanByFilter"));
    var r = out.res, name = (out.plan && out.plan.name) || newName || "测试计划";
    var msg = (creating ? "已新建计划「" + name + "」并加入 " : "已向计划「" + name + "」加入 ") + (r.added || 0) + " 条用例";
    if(r.already) msg += "（跳过 " + r.already + " 条已在计划中）";
    if(required) msg += "，标记为发布必测";
    if(out.set) msg += "；同时创建团队共享动态分组「" + dynName + "」（收录 " + ((out.set.caseCount || 0)) + " 条）";
    var pid = out.pid, reqId = caseReqId;
    /* 0 条新增不是成功：与「重复跳过」保持同一提示色，避免把空操作说成已完成 */
    UI.toastAction(msg, "查看计划", function(){ openPlanInProject(reqId, pid); }, (r.added || 0) ? "fs" : "warn");
    if(out.setError) toast("用例已加入计划，但动态分组「" + dynName + "」创建失败：" + out.setError, "warn");
    clearCaseSel();
    if(out.set) afterStructureChange();
    else loadCasesKeepingScroll();
    if(tcMode === "plans") refreshPlansQuiet();
  }).catch(function(ex){
    pbf.busy = false;
    syncPbfAddBtn();
    toast(ex.message || "加入计划失败", "bad");
  });
}

/* ---------- 事件 ---------- */

function resetCaseProjectFilters(){
  caseSetsReq = null;
  caseSets = [];
  caseSetsError = "";
  caseDirQuery = "";
  caseDirOpen = {};
  moduleFilter = "all";
  demandFilter = "all";
  setFilter = "all";
  caseGroupBy = "";
  planVersion = "";
  planVersionName = "";
  planVersionAllKey = "";
  caseSetQuery = "";
  caseSetNoneTotal = 0;
  stats = null;
  if(UI.popOpen($("tcDirMenu"))) UI.closeAllPops();
}
function reloadCaseScope(){
  syncReqSel();
  syncModeUI();
  caseScrollTop();
  if(tcMode === "coverage") loadCoverage();
  else if(tcMode === "report") loadTestReport();
  else if(tcMode === "plans") loadPlans();
  else loadCases();
}
function applyCaseScope(next){
  if(tcMode === "report"){ applyReportScope(next); return; }
  var value = canonicalMulti(next || {}, rt.reqList || [], {});
  var ids = expandedProjects(value, rt.reqList || [], {});
  /* 覆盖矩阵支持全部项目概览 */
  var all = value.all;
  var single = !all && ids.length === 1 && !value.sets.length;
  caseScopeValue = all ? { all:true, sets:[], projects:[] } : value;
  caseScopeAll = !single;
  caseReqId = single ? ids[0] : "";
  caseAllProj = "";
  caseAllSet = "";
  if(value.all){
    caseAllSets = {};
    caseAllSetSeq++;
    refreshProjectSetDict();
  }
  resetCaseProjectFilters();
  reloadCaseScope();
}
/* 测试报告范围（单选）：全部项目 / 单个项目集 / 单个项目 */
function applyReportScope(next){
  var raw = next || {};
  var list = rt.reqList || [];
  function has(id){ return !!id && list.some(function(r){ return r.id === id; }); }
  function hasSet(sid){ return !!sid && list.some(function(r){ return r.setId === sid; }); }
  function toAll(){
    caseScopeValue = { all:true, sets:[], projects:[] };
    caseScopeAll = true;
    caseReqId = "";
  }
  if(raw.kind === "project" && has(raw.id)){
    caseScopeValue = { all:false, sets:[], projects:[raw.id] };
    caseScopeAll = false;
    caseReqId = raw.id;
  }else if(raw.kind === "set" && hasSet(raw.id)){
    caseScopeValue = { all:false, sets:[raw.id], projects:[] };
    caseScopeAll = true;
    caseReqId = "";
  }else if(raw.kind === "all" || raw.kind === "project" || raw.kind === "set"){
    toAll();
  }else{
    /* 兼容旧多选范围形态：全部 / 单集 / 单项目原样保留，复合多选收窄到单个项目 */
    var sets = raw.sets || [], projects = raw.projects || [];
    if(raw.all){
      toAll();
    }else if(sets.length === 1 && !projects.length && hasSet(sets[0])){
      caseScopeValue = { all:false, sets:[sets[0]], projects:[] };
      caseScopeAll = true;
      caseReqId = "";
    }else if(!sets.length && projects.length === 1 && has(projects[0])){
      caseScopeValue = { all:false, sets:[], projects:[projects[0]] };
      caseScopeAll = false;
      caseReqId = projects[0];
    }else{
      var value = canonicalMulti(raw, list, {});
      var ids = expandedProjects(value, list, {});
      var only = ids.length === 1 ? ids[0]
        : (caseReqId && list.some(function(r){ return r.id === caseReqId && !r.archivedAt; }) ? caseReqId
          : ((list.filter(function(r){ return !r.archivedAt; })[0] || {}).id || ""));
      if(only){
        caseScopeValue = { all:false, sets:[], projects:[only] };
        caseScopeAll = false;
        caseReqId = only;
      }else{
        toAll();
      }
    }
  }
  caseAllProj = "";
  caseAllSet = "";
  resetCaseProjectFilters();
  reloadCaseScope();
}
function applyCaseProject(id){
  if(!id || !(rt.reqList || []).some(function(r){ return r.id === id && !r.archivedAt; })) return;
  caseScopeValue = { all:false, sets:[], projects:[id] };
  caseScopeAll = false;
  caseReqId = id;
  caseAllProj = "";
  caseAllSet = "";
  resetCaseProjectFilters();
  reloadCaseScope();
}
function applyDefectScope(next){
  var value = canonicalMulti(next || {}, rt.reqList || [], {});
  defReqId = "";
  defScopeValue = value;
  defectShown = DEFECT_PAGE;
  defGroupOpen = {};
  syncDefectProjectSel();
  syncTcDomain();
  loadDefects();
}
syncReqSel();
caseReqScopeSelector = mountMultiScope($("tcReq"), {
  allValue: CASE_ALL_KEY,
  title:function(){ return tcMode === "report" ? "报告范围" : "用例 / 计划范围"; },
  mode:function(){ return tcMode === "report" ? "single" : "multi"; },
  value:function(){
    return tcMode === "report" ? reportScopeValue() : caseScopeValue;
  },
  projects:function(){
    return (rt.reqList || []).filter(function(r){ return !r.archivedAt || r.id === caseReqId; });
  },
  onChange:function(next){
    if(tcMode === "report") applyReportScope(next);
    else applyCaseScope(next);
  }
});
if($("tcDomain")){
  $("tcDomain").addEventListener("click", function(e){
    var m = e.target.closest("[data-tc-mode]");
    if(m){ setTcMode(m.dataset.tcMode); return; }
    var b = e.target.closest("[data-tc-domain]");
    if(!b) return;
    var to = b.dataset.tcDomain;
    /* 测试用例入口本身承载「用例 / 缺陷」等页签：当前停在缺陷页签时也要切回用例，而不是直接忽略点击 */
    if(to === "testcases"){ if(tcMode !== "cases") setTcMode("cases"); return; }
    if(to === "projects"){ showView("projects"); return; }
    var reqId = tcDomainScopeId();
    if(to === "project"){
      if(reqId){ showProjectCockpit(reqId); }
      else showView("projects");
      return;
    }
    if(to === "board" && reqId){
      state.reqs = [reqId]; state.reqSets = []; state.reqAll = false;
      showView("board");
      reloadFilteredViews();
      return;
    }
    if(to === "branches"){
      /* 分支只作为项目上下文入口：带上当前项目，未接入 Git 时这个入口本身是隐藏的 */
      var h = "#/branches" + (reqId ? "?project=" + encodeURIComponent(reqId) : "");
      try{ history.pushState(null, "", h); }catch(e){ try{ window.location.hash = h; }catch(e2){ /* noop */ } }
      showView("branches");
      return;
    }
    showView(to);
  });
}
$("tcModeSeg").addEventListener("click", function(e){
  var b = e.target.closest("[data-tc-mode]");
  if(!b) return;
  setTcMode(b.dataset.tcMode);
});
if($("tcPlanTabs")){
  $("tcPlanTabs").addEventListener("click", function(e){
    var b = e.target.closest("[data-tc-mode]");
    if(!b) return;
    setTcMode(b.dataset.tcMode);
  });
}
["tcPri", "tcOwner", "tcCreator"].forEach(function(id){
  $(id).addEventListener("change", function(){
    priFilter = $("tcPri").value;
    ownerFilter = $("tcOwner").value;
    creatorFilter = $("tcCreator").value;
    loadCases();
  });
});
$("tcBug").addEventListener("click", function(){
  bugOnly = !bugOnly;
  loadCases();
});
/* 用例评审：待评审筛选 / 启用 / 设置 */
if($("tcReviewCtl")) $("tcReviewCtl").addEventListener("click", function(e){
  var filter = e.target.closest("[data-tc-review-filter]");
  if(filter){ toggleCaseReviewFilter(); return; }
  var enable = e.target.closest("[data-tc-review-enable]");
  if(enable){ setCaseReviewEnabled(true); return; }
  var settings = e.target.closest("[data-tc-review-settings]");
  if(settings){ openCaseReviewSettings(settings); return; }
});
/* 目录是否含子节点由左树底部的开关控制，作用于当前目录 */
if($("tcSearchScope")){
  $("tcSearchScope").addEventListener("change", function(){
    var wide = this.value === "all";
    if(wide === caseSearchWide) return;
    caseSearchWide = wide;
    if(searchText){ loadCases(); return; }
    syncFilterOptions(); syncQueryBar();
    toast(caseSearchWide ? "搜索已包含前置、测试数据与步骤（大字段，较慢）" : "搜索已收敛为标题 / 编号 / 分类", "fs");
  });
}
/* 查询条：排序 / 分组 / 每页 / 全选筛选结果 */
if($("tcSort")) $("tcSort").addEventListener("change", function(){
  caseSort = this.value;
  /* 手动排序是「从上到下的顺序」，切过来默认升序，符合刚拖完的直觉 */
  if(caseSort === "manual" && caseSortDir !== "asc"){ caseSortDir = "asc"; }
  loadCases();
});
if($("tcSortDir")){
  $("tcSortDir").addEventListener("click", function(){
    caseSortDir = caseSortDir === "asc" ? "desc" : "asc";
    loadCases();
  });
}
if($("tcGroupBy")){
  $("tcGroupBy").addEventListener("change", function(){
    caseGroupBy = caseScopeAll ? "" : this.value;
    loadCases();
  });
}
if($("tcPageSize")){
  $("tcPageSize").addEventListener("change", function(){
    casePageSize = Math.min(100, Number(this.value) || 100);
    loadCases();
  });
}
if($("tcGrpToggleAll")) $("tcGrpToggleAll").addEventListener("click", function(){ collapseAllSegments(anySegmentExpanded()); });
if($("tcSelFiltered")) $("tcSelFiltered").addEventListener("click", selectAllFiltered);
if($("tcPanelBtn")) $("tcPanelBtn").addEventListener("click", function(){ toggleSidePanel(!caseSide); });
/* 手机：排序/分组/每页默认收起，避免列表头在首屏占掉一百多像素 */
if($("tcToolsBtn")){
  $("tcToolsBtn").addEventListener("click", function(){
    var bar = $("tcQueryBar");
    if(!bar) return;
    var open = bar.dataset.toolsOpen !== "1";
    if(open) bar.dataset.toolsOpen = "1"; else delete bar.dataset.toolsOpen;
    this.setAttribute("aria-expanded", String(open));
    this.textContent = open ? "收起工具" : "排序 / 分组";
    syncListHeadVar();
  });
}
var tcFilterBtn = $("tcFilterBtn"), tcFilterBar = $("tcFilterBar");
if(tcFilterBtn && tcFilterBar){
  tcFilterBtn.addEventListener("click", function(){
    var open = !tcFilterBar.classList.contains("is-open");
    tcFilterBar.classList.toggle("is-open", open);
    tcFilterBtn.setAttribute("aria-expanded", String(open));
  });
}
/* 输入框以 searchText 为准：浏览器回填的值若与应用状态不一致，直接纠正 */
function reconcileTcSearchInput(){
  var el = $("tcSearch");
  if(el && el.value !== searchText && el !== document.activeElement) el.value = searchText;
}
window.addEventListener("pageshow", reconcileTcSearchInput);
window.addEventListener("focus", reconcileTcSearchInput);
[0, 300, 1000, 2000, 4000].forEach(function(ms){ setTimeout(reconcileTcSearchInput, ms); });
var tcSearchWatch = setInterval(reconcileTcSearchInput, 1000);
setTimeout(function(){ clearInterval(tcSearchWatch); }, 30000);
$("tcSearch").addEventListener("input", function(){
  var value = this.value.trim().toLowerCase();
  if(value === searchText) return;
  searchText = value;
  if(caseSearchTimer) clearTimeout(caseSearchTimer);
  caseSearchTimer = setTimeout(function(){
    caseSearchTimer = null;
    loadCases();
  }, 300);
});
$("tcStats").addEventListener("click", function(e){
  var b = e.target.closest("[data-tc-status]");
  if(!b) return;
  statusFilter = b.dataset.tcStatus;
  loadCases();
});
if($("tcClearFilter")){
  $("tcClearFilter").addEventListener("click", clearCaseFilters);
}
function clearCaseFilters(){
  var had = caseFilterCount();
  if(caseSearchTimer){ clearTimeout(caseSearchTimer); caseSearchTimer = null; }
  searchText = "";
  statusFilter = "all";
  moduleFilter = "all";
  caseModuleSub = false;
  priFilter = "all";
  ownerFilter = "all";
  creatorFilter = "all";
  demandFilter = "all";
  setFilter = "all";
  bugOnly = false;
  caseSearchWide = false;
  if($("tcSearch")) $("tcSearch").value = "";
  syncFilterOptions();
  loadCases();
  if(had) toast(caseScopeAll ? "已清空用例筛选" : "已清空用例筛选，保留当前项目", "fs");
}
/* 缺陷 tab：筛选在前端派生（状态由列与回归结果计算），数据仍走任务列表 */
syncDefectProjectSel();
defReqScopeSelector = mountMultiScope($("tcDefReq"), {
  title: "缺陷范围",
  value:function(){ return defScopeValue; },
  projects:function(){
    return (rt.reqList || []).filter(function(r){ return !r.archivedAt || r.id === defReqId; });
  },
  onChange:applyDefectScope
});
$("tcDefSearch").addEventListener("input", function(){
  var value = this.value.trim().toLowerCase();
  if(value === defSearch) return;
  defSearch = value;
  defectShown = DEFECT_PAGE;
  if(defSearchTimer) clearTimeout(defSearchTimer);
  defSearchTimer = setTimeout(function(){
    defSearchTimer = null;
    renderDefects();
  }, 300);
});
["tcDefSeverity", "tcDefPriority", "tcDefStatus", "tcDefOwner", "tcDefVersion", "tcDefPub", "tcDefCat", "tcDefTag", "tcDefCreator"].forEach(function(id){
  $(id).addEventListener("change", function(){
    defSeverity = $("tcDefSeverity").value;
    defPriority = $("tcDefPriority").value;
    defStatus = $("tcDefStatus").value;
    defOwner = $("tcDefOwner").value;
    defVersion = $("tcDefVersion").value;
    defPub = $("tcDefPub").value;
    defCat = $("tcDefCat").value;
    defTag = $("tcDefTag").value;
    defCreator = $("tcDefCreator").value;
    defectShown = DEFECT_PAGE;
    renderDefects();
  });
});
$("tcDefGroupBy").addEventListener("change", function(){
  defGroupBy = $("tcDefGroupBy").value;
  if(!defGroupBy || defGroupBy2 === defGroupBy) defGroupBy2 = "";
  defGroupOpen = {};
  defectShown = DEFECT_PAGE;
  renderDefects();
});
$("tcDefGroupBy2").addEventListener("change", function(){
  defGroupBy2 = $("tcDefGroupBy2").value;
  defGroupOpen = {};
  defectShown = DEFECT_PAGE;
  renderDefects();
});
if($("tcDefQuick")) $("tcDefQuick").addEventListener("click", function(e){
  var b = e.target.closest("[data-def-rel]");
  if(!b) return;
  defRel = b.getAttribute("data-def-rel");
  defectShown = DEFECT_PAGE;
  renderDefects();
});
if($("tcDefHead")) $("tcDefHead").addEventListener("click", function(e){
  var b = e.target.closest("[data-def-sort]");
  if(!b) return;
  var key = b.getAttribute("data-def-sort");
  var meta = DEFECT_SORTS[key];
  if(!meta) return;
  if(defSort === key) defSortDir = defSortDir === "asc" ? "desc" : "asc";
  else { defSort = key; defSortDir = meta.dir; }
  defectShown = DEFECT_PAGE;
  renderDefects();
});
if($("tcDefExport")) $("tcDefExport").addEventListener("click", function(){ exportDefectCsv(); });
/* 缺陷批量入口与批量条由脚本挂载：index.html 只提供表格骨架，入口放在导出旁边 */
(function initDefectBatchUI(){
  var defBar = $("tcDefectBar"), pane = $("tcDefects");
  if(defBar && !$("tcDefBatch")){
    var btn = document.createElement("button");
    btn.id = "tcDefBatch";
    btn.type = "button";
    btn.className = "btn sm ghost";
    btn.textContent = "批量";
    btn.setAttribute("aria-pressed", "false");
    btn.title = "勾选缺陷后统一改负责人 / 优先级 / 状态，或导出所选";
    var exportBtn = $("tcDefExport");
    if(exportBtn && exportBtn.parentNode) exportBtn.parentNode.insertBefore(btn, exportBtn);
    else defBar.appendChild(btn);
  }
  if(pane && !$("tcDefBatchBar")){
    var bar = document.createElement("div");
    bar.id = "tcDefBatchBar";
    bar.className = "tc-def-batchbar plan-bulkbar";
    bar.hidden = true;
    pane.insertBefore(bar, pane.firstChild);
  }
})();
if($("tcDefBatch")) $("tcDefBatch").addEventListener("click", toggleDefBatchMode);
if($("tcDefBatchBar")) $("tcDefBatchBar").addEventListener("click", function(e){
  if(e.target.closest("[data-def-batch-edit]")){ openDefectBatchEditDialog(); return; }
  if(e.target.closest("[data-def-batch-status]")){ openDefectBatchStatusMenu(e.target.closest("[data-def-batch-status]")); return; }
  if(e.target.closest("[data-def-batch-ai]")){ runDefectBatchAssign(); return; }
  if(e.target.closest("[data-def-batch-export]")){ exportSelectedDefects(); return; }
  if(e.target.closest("[data-def-batch-clear]")){ clearDefBatch(); return; }
});
if($("tcDefHead")) $("tcDefHead").addEventListener("click", function(e){
  var all = e.target.closest("#tcDefCheckAll");
  if(all){ setDefBatchAll(all.checked); }
});
$("tcDefReset").addEventListener("click", resetDefectFilters);
function toggleDefectFilters(){
  var open = $("tcDefectBar").classList.toggle("is-expanded");
  ["tcDefFilterBtn", "tcDefMoreBtn"].forEach(function(id){
    var b = $(id);
    if(b) b.setAttribute("aria-expanded", open ? "true" : "false");
  });
}
if($("tcDefFilterBtn")) $("tcDefFilterBtn").addEventListener("click", toggleDefectFilters);
if($("tcDefMoreBtn")) $("tcDefMoreBtn").addEventListener("click", toggleDefectFilters);
if($("tcDefViewsBtn") && defViewsMenuEl){
  $("tcDefViewsBtn").addEventListener("click", function(){
    if(UI.popOpen(defViewsMenuEl)){ UI.closeAllPops(); return; }
    renderDefectViewsMenu();
    UI.openPop(defViewsMenuEl, $("tcDefViewsBtn"), { align: "right", width: 260 });
    loadViews().then(renderDefectViewsMenu);
  });
  defViewsMenuEl.addEventListener("click", function(e){
    var ap = e.target.closest("[data-tc-def-view]");
    if(ap){
      for(var i = 0; i < rt.savedViews.length; i++){
        if(String(rt.savedViews[i].id) === String(ap.dataset.tcDefView)){
          applyDefectView(rt.savedViews[i]);
          UI.closeAllPops();
          return;
        }
      }
      return;
    }
    var dl = e.target.closest("[data-tc-def-view-del]");
    if(dl){ deleteDefectView(dl.dataset.tcDefViewDel); return; }
    if(e.target.closest("[data-tc-def-view-save]")){ UI.closeAllPops(); saveDefectView(); }
  });
}
/* 全部项目范围下写操作必须先落到一个具体项目，不能让缺陷静默建到第一个项目 */
function openDefectCreate(anchor){
  var targets = defectCreateTargets();
  if(!targets.length){ toast("当前范围没有可写项目", "warn"); return; }
  if(targets.length === 1){
    openTaskDrawer("backlog", null, { reqId: targets[0], itemType: "bug" });
    return;
  }
  var btn = visibleAnchorEl(anchor, ["#pageActions [data-tc-head='def-new']", "#pageActions", "#tcReq", "#btnDefectNew"]);
  openTestOwnerScope(btn, targets, "新建缺陷到", function(id){
    openTaskDrawer("backlog", null, { reqId: id, itemType: "bug" });
  });
}
/* 导入与「新建」不同：多项目缺陷可以一次导入，按表格里的「项目」列逐行落位，不必先选一个项目 */
function openDefectImport(anchor){
  var targets = defectCreateTargets();
  if(!targets.length){ toast("当前范围没有可提交缺陷的项目", "warn"); return; }
  if(targets.length === 1){ openBugImport(targets[0]); return; }
  openBugImport(null);
}
/* reqId 为空 = 全部项目视图：不锁项目，模板保留「项目」列；entry 额外带版本/计划时由入口锁定并隐藏对应列 */
function openBugImport(reqId, entry){
  entry = entry || {};
  var opts = {
    reqId: reqId || "",
    projectName: reqId ? reqNameOf(reqId) : "",
    lockKind: true,
    onDone: entry.onDone || function(){ loadDefects(); }
  };
  if(entry.foundVersionId){
    opts.foundVersionId = entry.foundVersionId;
    opts.foundVersionName = entry.foundVersionName || "";
  }
  if(entry.planId){
    opts.planId = entry.planId;
    opts.planName = entry.planName || "";
  }
  openImportDialog("bug", opts);
}
/* 页头专属按钮：与原型 pagehead 的导入 / 新建 / 恢复默认 / 导出报告一一对应 */
if($("pageActions")) $("pageActions").addEventListener("click", function(e){
  var b = e.target.closest("[data-tc-head]");
  if(!b) return;
  var kind = b.getAttribute("data-tc-head");
  if(kind === "import"){
    renderImportMenu();
    UI.openPop($("tcImportMenu"), b, { align:"right", width:268 });
  }else if(kind === "case-new"){
    openCaseCreate(b);
  }else if(kind === "def-new"){
    openDefectCreate(b);
  }else if(kind === "def-import"){
    openDefectImport(b);
  }else if(kind === "plan-new"){
    openPlanCreate(b);
  }else if(kind === "cov-export"){
    exportCoverageCsv();
  }else if(kind === "report-note"){
    toast("口径：本页是项目当前状态，每个用例取最近一次执行；通过率剔除跳过。发布放行看版本「发布检查」，按轮次导出用「按计划导出」。", "info");
  }else if(kind === "report-export"){
    var el = document.createElement("div");
    el.className = "menu";
    el.innerHTML = '<div class="menu-title">导出报告</div>'
      + '<button class="menu-item" type="button" data-rep-export="brief">复制简报</button>'
      + '<button class="menu-item" type="button" data-rep-export="csv">导出 CSV</button>'
      + '<button class="menu-item" type="button" data-rep-export="doc">导出 Word</button>'
      + '<button class="menu-item" type="button" data-rep-export="pdf">导出 PDF</button>';
    el.addEventListener("click", function(ev){
      var item = ev.target.closest("[data-rep-export]");
      if(!item) return;
      var fmt = item.getAttribute("data-rep-export");
      UI.closeAllPops();
      if(fmt === "brief") openReportBrief();
      else if(fmt === "csv") exportTestReport();
      else if(fmt === "doc") exportTestReportDoc();
      else printTestReport();
    });
    UI.openPop(el, b, { align:"right", width:196, onClose:function(){ el.remove(); } });
  }
});
$("btnDefectNew").addEventListener("click", openDefectCreate);
var tcDefStatsEl = $("tcDefStats");
if(tcDefStatsEl) tcDefStatsEl.addEventListener("click", function(e){
  var b = e.target.closest("[data-tc-def-metrics]");
  if(b) toggleDefectMetrics();
});
var tcDefMetricsEl = $("tcDefMetrics");
if(tcDefMetricsEl) tcDefMetricsEl.addEventListener("click", function(e){
  var b = e.target.closest("[data-tc-defect]");
  if(b) openDefectDrawer(b.dataset.tcDefect);
});
$("tcDefRows").addEventListener("click", function(e){
  var chk = e.target.closest("[data-def-check]");
  if(chk){
    e.stopPropagation();
    if(chk.checked) defBatch[chk.dataset.defCheck] = true;
    else delete defBatch[chk.dataset.defCheck];
    syncDefBatchBar();
    return;
  }
  var grp = e.target.closest("[data-tc-dgrp]");
  if(grp){
    var wrap = grp.closest(".tc-dgrp");
    var open = grp.getAttribute("aria-expanded") === "true";
    grp.setAttribute("aria-expanded", open ? "false" : "true");
    if(wrap) wrap.classList.toggle("is-collapsed", open);
    defGroupOpen[grp.dataset.tcDgrp] = !open;
    var lbl = wrap && wrap.querySelector(".tc-dgrp-open");
    if(lbl) lbl.textContent = open ? "展开" : "收起";
    return;
  }
  var more = e.target.closest("[data-tc-def-more]");
  if(more){
    defectShown += DEFECT_PAGE;
    renderDefects();
    return;
  }
  var caseChip = e.target.closest("[data-tc-def-case]");
  if(caseChip){
    e.stopPropagation();
    openCaseInProject(caseChip.dataset.tcDefCaseReq, caseChip.dataset.tcDefCase);
    return;
  }
  var statusBtn = e.target.closest("[data-row-status]");
  if(statusBtn){ openStatusMenu(statusBtn, statusBtn.dataset.rowStatus); return; }
  var priBtn = e.target.closest("[data-row-pri]");
  if(priBtn){ openPriorityMenu(priBtn, priBtn.dataset.rowPri); return; }
  var ownerBtn = e.target.closest("[data-row-owner]");
  if(ownerBtn){ openOwnerMenu(ownerBtn, ownerBtn.dataset.rowOwner); return; }
  var row = e.target.closest("[data-tc-defect]");
  if(row) openDefectDrawer(row.dataset.tcDefect);
});
$("tcDefRows").addEventListener("keydown", function(e){
  if(e.key !== "Enter" && e.key !== " ") return;
  /* 行内菜单按钮走原生键盘激活，不再触发整行开抽屉 */
  if(e.target.closest("button,a,input,select,textarea")) return;
  var row = e.target.closest("[data-tc-defect]");
  if(!row) return;
  e.preventDefault();
  openDefectDrawer(row.dataset.tcDefect);
});
/* 工作项抽屉保存后刷新：回归状态、列变化会直接改变缺陷的关闭口径 */
window.addEventListener("ds:task-saved", function(){
  if(document.body.dataset.view === "testcases" && tcMode === "defects"){
    /* 列 / 回归状态变化会改写关闭与重开口径：重开次数缓存跟着范围一起失效 */
    defReopen.key = "";
    loadDefects({ quiet:true });
  }
});
/* 用例 / 计划 / 矩阵 / 报告的关系与分页口径：放在问号弹层里，避免占用工具栏 */
var tcHelpBtn = $("tcHelp"), tcHelpPop = null;
function tcHelpHTML(){
  function row(tag, text){
    return '<div class="type-help-row"><span class="mini-tag">' + tag + '</span>' +
      '<span class="type-help-desc">' + text + '</span></div>';
  }
  return '<div class="menu-title">测试分类目录使用说明</div>' +
    '<div class="type-help-list">' +
      row("用例", "最小验证单元，挂在项目下；记录步骤与预期，最新一次执行结果（未执行/通过/失败/阻塞）决定统计口径。项目范围可切「全部项目」：按项目分组逐段加载，段内翻页；目录筛选、分组显示与拖拽归类只在单个项目下提供。") +
      row("目录 / 分组", "项目目录是单归属：一个用例只属一个节点（层级不限、只禁止成环），拖到节点＝移动归属，计数不重叠并进覆盖矩阵。分组是多归属：拖到分组＝加入，原分组保留，删分组不删用例；动态分组按规则自动收录（可一键存成回归集），成员不能手工增删。可见范围分团队共享 / 指定成员 / 仅自己可见，只有团队共享分组进交付报告与发布证据。") +
      row("查询", "排序字段与升降序、每页 50/100/200 条、按维度分组显示（段头带计数与结果分布，可折叠、可段内翻页、可整组全选）。统计条上的执行结果计数可直接点按筛选，计数始终是全项目口径、不随当前筛选变化。「全选筛选结果」按条件生效、含未加载的行；明确勾选只覆盖已加载的行。搜索默认只匹配标题 / 编号 / 分类，勾选「含步骤与前置」才搜大字段（较慢）。") +
      row("缺陷", "按缺陷（工作项类型=缺陷）逐行汇总当前项目范围，可切换「全部项目」或单个项目；默认只看未关闭并按严重度排序，跨项目时每行标明所属项目。待修复、修复中、待回归都算未关闭，进入完成列且回归通过才算关闭。提出人是建单账号，只在创建时记录，历史无创建日志的显示「未记录」；可按项目 / 负责人 / 提出人 / 严重度 / 状态 / 优先级 / 发现版本 / 分类分段，段头可折叠；筛选与分组可随「视图列表」保存。") +
      row("缺陷度量 / 发现版本 / 重开", "工具栏「缺陷度量」按当前项目范围展开 5 项指标（未关闭 / 本月新增 / 平均修复 / 重开次数 / 关闭率）和严重度 / 状态 / 发现版本三组分布，口径固定、不受列表筛选影响，回收站里的缺陷不计。发现版本可在用例执行失败转缺陷时选择，也能在缺陷里改，须属于缺陷所在项目。已关闭缺陷可在状态菜单「重新打开」，按原因回到完成前列，回归状态记为不通过并计入重开次数。") +
      row("测试计划", "从用例库圈选一批组成一轮测试：在计划详情里逐条勾选，或在用例页按筛选整批加入（一次最多 2000 条，已在计划内的自动跳过）。批量记录结果时同时写回用例最近结果并追加执行流水，按版本留痕，完成后锁定为快照。项目范围同样支持全部/单选，全部项目下按项目分组，新建计划需先选一个项目。") +
      row("用例评审（可选）", "按项目开关：项目工具栏「启用评审」后，新建与编辑过的用例进入草稿，需提交评审；项目负责人或管理员在用例抽屉「通过评审 / 驳回」（驳回需填原因），结果通知用例创建人与提交人。关闭评审时用例行为不变，已有评审状态保留、重新开启后继续生效。通过 / 驳回只对评审中的用例开放，提交沿用用例编辑权限。") +
      row("度量", "「缺陷度量」给出缺陷趋势（近 8 周新增 / 关闭）与燃尽（未关闭存量）；「测试报告」的用例有效性卡补充执行覆盖、转出过缺陷的用例、缺陷转出次数与长期（90 天）未执行用例——正常用例应持续发现问题，长时间不执行的结果可信度会下降。") +
      row("覆盖矩阵", "按需求统计用例覆盖：哪些需求已有用例、覆盖多少、通过率如何；按项目全量计算，不受用例列表分页影响。只提供单个项目，不汇总跨项目。") +
      row("测试报告", "当前项目的通过率、失败/阻塞清单、用例有效性与覆盖汇总，可导出 CSV。只提供单个项目，不汇总跨项目。") +
    '</div>' +
    '<p class="foot-note tc-help-note">分页与批量口径：单个项目按 offset/limit 加载（每页 50 / 100 / 200 条可选，点「加载更多」继续）；分组显示下按段分页，每段一次取 ' + GROUP_PAGE + ' 条、首屏显示 ' + GROUP_SHOW + ' 条。全部项目按项目分批加载（首屏 ' + CASE_ALL_PROJ_BATCH + ' 个项目，点「加载更多项目」继续），每个项目内各自分页，不合并排序；带筛选时回到全部项目取数。明确勾选最多 200 条；「全选筛选结果」按条件生效、含未加载的行，一次最多 2000 条，其中取消勾选最多 500 条。覆盖矩阵与测试报告的需求覆盖由服务端分页与聚合统计：列表先取首屏、点「加载更多」继续，统计数（有用例 / 已执行 / 全通过）不受列表分页影响；失败/阻塞用例首屏各取前 100 条，完整清单在导出时按需取全量。动态分组一次最多收录 2000 条，指定成员名单最多 50 人（创建人始终可见、不占名额）。</p>';
}
if(tcHelpBtn){
  tcHelpBtn.innerHTML = icon("alertCircle", 13);
  tcHelpBtn.addEventListener("click", function(){
    if(UI.popOpen(tcHelpPop)){ UI.closeAllPops(); return; }
    var el = document.createElement("div");
    el.className = "menu tc-help-pop";
    el.innerHTML = tcHelpHTML();
    tcHelpPop = el;
    UI.openPop(el, tcHelpBtn, { align:"left", width:420, onClose:function(){ el.remove(); tcHelpPop = null; } });
  });
}
var tcViewsBtn = $("tcViewsBtn");
if(tcViewsBtn && tcViewsMenuEl){
  tcViewsBtn.addEventListener("click", function(){
    if(UI.popOpen(tcViewsMenuEl)){ UI.closeAllPops(); return; }
    renderTcViewsMenu();
    UI.openPop(tcViewsMenuEl, tcViewsBtn, { align: "right", width: 260 });
    loadViews().then(renderTcViewsMenu);
  });
  tcViewsMenuEl.addEventListener("click", function(e){
    var ap = e.target.closest("[data-tc-view]");
    if(ap){
      for(var i = 0; i < rt.savedViews.length; i++){
        if(String(rt.savedViews[i].id) === String(ap.dataset.tcView)){
          applyTcView(rt.savedViews[i]);
          UI.closeAllPops();
          return;
        }
      }
      return;
    }
    var dl = e.target.closest("[data-tc-view-del]");
    if(dl){ deleteTcView(dl.dataset.tcViewDel); return; }
    if(e.target.closest("[data-tc-view-save]")){ UI.closeAllPops(); saveTcView(); }
  });
}
$("btnCaseNew").addEventListener("click", openCaseCreate);

/* AI 生成用例：来源选择 → 进度层 → 草稿勾选 */
if($("btnCaseAi")) $("btnCaseAi").addEventListener("click", function(){ openAiCaseSource(false); });
if($("btnCaseAudit")) $("btnCaseAudit").addEventListener("click", aiStartCaseAudit);
/* AI 分诊：只读能力路由到助手，范围由服务端按可见项目解析，前端不拼筛选参数 */
if($("btnDefTriage")) $("btnDefTriage").addEventListener("click", function(){
  if(!readAiPref()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
  openAssistantLazy("帮我做缺陷分诊，看看哪些缺陷应该优先处理", { send: true })
    .catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
});
/* 工具条 AI 按钮（生成用例 / 检查完整性 / 分诊）跟注册表对齐：不可用时置灰，
   点击由全局拦截给原因；注册表缺失保持原样。显隐仍由 syncModeUI 按页签与权限控制 */
(function(){ var b = $("btnDefTriage"); if(b) aiApplyCapabilities(b.parentElement); })();
$("aiCaseSourceSeg").addEventListener("click", function(e){
  var b = e.target.closest("[data-ai-src]");
  if(!b) return;
  aiCaseSource = b.dataset.aiSrc;
  syncAiCaseSource();
  var sel = aiCaseSource === "doc" ? $("aiCaseDocSel")
    : (aiCaseSource === "file" ? $("aiCaseFileInput") : $("aiCaseDemandSel"));
  if(sel) sel.focus();
});
$("dlgAiCaseSourceX").addEventListener("click", function(){ UI.closeModal($("dlgAiCaseSource")); });
$("btnAiCaseGenerate").addEventListener("click", generateAiCases);
$("dlgAiCaseResultCancel").addEventListener("click", closeAiCaseResult);
$("dlgAiCaseResultX").addEventListener("click", closeAiCaseResult);
$("dlgAiCaseResultOk").addEventListener("click", applyAiCases);
UI.setModalCloseGuard($("dlgAiCaseResult"), function(){
  if(aiCaseApplying) return;
  closeAiCaseResult();
});
/* 关闭确认台：连同草稿监听一起销毁，下次打开重新挂载 */
function closeAiCaseResult(){
  UI.closeModal($("dlgAiCaseResult"));
  if(aiCaseBoard){ aiCaseBoard.destroy(); aiCaseBoard = null; }
}

/* 用例导入导出：导出走服务端（Excel 含表头样式），导入读文件后 Excel 以 base64、CSV 以文本提交；
   导入模板放在「导入」菜单里，作为导入的前置动作 */
var tcExportBtn = $("btnCaseCsvOut"), tcExportMenu = $("tcExportMenu");
if(tcExportBtn && tcExportMenu){
  tcExportBtn.addEventListener("click", function(){
    if(UI.popOpen(tcExportMenu)){ UI.closeAllPops(); return; }
    renderExportMenu();
    UI.openPop(tcExportMenu, tcExportBtn, { align: "right", width: 268 });
  });
  tcExportMenu.addEventListener("click", function(e){
    var fb = e.target.closest("[data-tc-export-fmt]");
    if(fb){
      tcExportFmt = fb.dataset.tcExportFmt === "csv" ? "csv" : "xlsx";
      try{ localStorage.setItem(TC_EXPORT_FMT_KEY, tcExportFmt); }catch(err){}
      renderExportMenu();
      return;
    }
    var b = e.target.closest("[data-tc-export]");
    if(!b) return;
    UI.closeAllPops();
    exportCases(b.dataset.tcExport);
  });
}
$("btnCaseCsvIn").addEventListener("click", function(){
  var menu = $("tcImportMenu");
  if(!menu) return;
  if(UI.popOpen(menu)){ UI.closeAllPops(); return; }
  renderImportMenu();
  UI.openPop(menu, this, { align: "right", width: 268 });
});
$("tcImportMenu").addEventListener("click", function(e){
  var tpl = e.target.closest("[data-tc-template]");
  if(tpl){
    UI.closeAllPops();
    var fmt = tpl.dataset.tcTemplate === "csv" ? "csv" : "xlsx";
    downloadCasesFile("/api/test-cases/template." + fmt, {}, "测试用例导入模板." + fmt);
    return;
  }
  var imp = e.target.closest("[data-tc-import]");
  if(!imp) return;
  UI.closeAllPops();
  if(imp.dataset.tcImport === "wizard"){
    /* 向导按项目导入：概览（多个项目）下没有唯一去处，先收窄到单个项目 */
    if(caseScopeAll && !caseAllProj){ toast("导入需要先切到单个项目", "warn"); return; }
    if(!caseReqId){ toast("先选择项目", "warn"); return; }
    openImportDialog("case", {
      reqId: caseReqId,
      projectName: reqNameOf(caseReqId),
      lockKind: true,
      onDone: function(){ loadCases(); }
    });
    return;
  }
  $("tcCsvFile").click();
});
$("tcCsvFile").addEventListener("change", function(){
  var f = this.files && this.files[0];
  this.value = "";
  if(f) importCasesFile(f);
});

/* 测试计划：列表 → 详情 → 批量执行 */
$("btnPlanNew").addEventListener("click", openPlanCreate);
$("dlgPlanWizardX").addEventListener("click", function(){ UI.closeModal($("dlgPlanWizard")); });
$("pwPrev").addEventListener("click", function(){ if(pwStep > 1){ pwStep--; syncPwPane(); } });
$("pwNext").addEventListener("click", pwGoNext);
$("pwCreate").addEventListener("click", pwCreatePlan);
UI.setModalSubmit($("dlgPlanWizard"), function(){ if(pwStep === 3) pwCreatePlan(); else pwGoNext(); });
if($("pwName")) $("pwName").addEventListener("input", function(){ $("fPwName").classList.remove("invalid"); });
document.querySelectorAll('input[name="pwKind"]').forEach(function(r){
  r.addEventListener("change", function(){
    if(!this.checked) return;
    pwKind = this.value;
    if(pwKind !== "version" && $("pwName").value.trim() === pwAutoName){
      $("pwName").value = ""; pwAutoName = "";
    }
    syncPwKind();
    if(pwKind === "version"){
      if(pwVersionGroups === null) loadPwVersionGroups();
      else renderPwVersionOptions();
    }else if(pwReqId){
      loadPwProjectVersions(pwReqId);
      loadPwCaseTotal(pwReqId);
    }
  });
});
if($("pwProject")) $("pwProject").addEventListener("change", function(){
  pwReqId = this.value || null;
  if(pwReqId){ loadPwProjectVersions(pwReqId); loadPwCaseTotal(pwReqId); }
  else $("pwMetaProject").textContent = "先选择项目";
});
if($("pwVersionPick")) $("pwVersionPick").addEventListener("change", pwVersionChanged);
if($("pwBringCases")) $("pwBringCases").addEventListener("change", function(){ if(pwStep === 3) renderPwReview(); });
if($("tcPlanSearch")){
  $("tcPlanSearch").addEventListener("input", function(){
    var value = this.value.trim().toLowerCase();
    if(value === planSearch) return;
    planSearch = value;
    syncPlanBar();
    if(planSearchTimer) clearTimeout(planSearchTimer);
    planSearchTimer = setTimeout(function(){
      planSearchTimer = null;
      renderPlansAfterFilter();
    }, 300);
  });
}
if($("tcPlanStatus")){
  $("tcPlanStatus").addEventListener("change", function(){
    planStatus = this.value;
    syncPlanBar();
    renderPlansAfterFilter();
  });
}
if($("tcPlanVersion")){
  $("tcPlanVersion").addEventListener("change", function(){
    planVersion = this.value || "";
    if(planVersion){
      var served = planVersionAll.filter(function(v){ return v.id === planVersion; })[0];
      var hit = served || plans.filter(function(p){ return p.versionId === planVersion; })[0];
      planVersionName = hit ? (hit.name || hit.versionName || "") : planVersionName;
    }else{
      planVersionName = "";
    }
    syncPlanBar();
    renderPlansAfterFilter();
  });
}
if($("tcPlanClearFilter")) $("tcPlanClearFilter").addEventListener("click", clearPlanFilters);
$("tcPlans").addEventListener("click", function(e){
  var b;
  if((b = e.target.closest("[data-plan-back]"))){
    planDetailSeq++; planDetail = null; renderPlans(); refreshPlansQuiet(); return;
  }
  if(e.target.closest("[data-plan-ai]")){
    var aiPlan = planDetail && planDetail.plan;
    if(aiPlan) aiStartPlanAudit(aiPlan.id);
    return;
  }
  if(e.target.closest("[data-plan-remind]")){
    /* 测试计划作为目标类型注册在服务端，收件人受项目可见性约束 */
    var rmPlan = planDetail && planDetail.plan;
    if(rmPlan) openReminderModal({ objectType: "test_plan", objectId: rmPlan.id, objectTitle: rmPlan.name,
      dueDate: rmPlan.plannedEnd || null });
    return;
  }
  if(e.target.closest("[data-plan-scope-toggle]")){
    var scopePlan = planDetail && planDetail.plan;
    if(scopePlan){ planScopeOpen[scopePlan.id] = !planScopeOpen[scopePlan.id]; renderPlanDetail(); }
    return;
  }
  /* 列表勾选与批量动作：勾选框点击不触发整行打开 */
  if(e.target.closest("[data-plan-check],[data-plan-list-all]")) return;
  if(e.target.closest("[data-plan-bulk-version]")){ openPlanBulkVersionDialog(); return; }
  if(e.target.closest("[data-plan-bulk-ai]")){ runPlanBulkAudit(); return; }
  if((b = e.target.closest("[data-plan-bulk-status]"))){ runPlanBulkStatus(b.dataset.planBulkStatus); return; }
  if(e.target.closest("[data-plan-bulk-del]")){ deletePlanBulk(); return; }
  if((b = e.target.closest("[data-plan-failures]"))){ openPlanFailureDrawer(); return; }
  if((b = e.target.closest("[data-plan-stat]"))){
    var pf = b.dataset.planStat;
    /* 转缺陷数字是动作不是筛选：直接进失败处理并切到「已关联」 */
    if(pf === "defect"){ openPlanFailureDrawer("linked"); return; }
    planResultFilter = pf;
    renderPlanDetail();
    return;
  }
  if((b = e.target.closest("[data-plan-failure-continue]"))){ continuePlanUnexecuted(); return; }
  if((b = e.target.closest("[data-plan-edit]"))){ openPlanDialog(b.dataset.planEdit); return; }
  if((b = e.target.closest("[data-plan-del]"))){ deletePlan(b.dataset.planDel); return; }
  if((b = e.target.closest("[data-plan-status]"))){ planStatusTo(b.dataset.planStatus); return; }
  if(e.target.closest("[data-plan-report]")){
    /* 报告只落到单项目：先把范围收到计划所属项目，再切报告页签 */
    var repPlan = planDetail && planDetail.plan;
    if(repPlan && repPlan.reqId) setTcProject(repPlan.reqId);
    setTcMode("report");
    return;
  }
  if((b = e.target.closest("[data-plan-import-version]"))){
    var impPlan = planDetail && planDetail.plan;
    if(impPlan) openVersionCaseImport(impPlan.id, impPlan.versionId, { onDone: function(){ openPlanDetail(impPlan.id); } });
    return;
  }
  if(e.target.closest("[data-plan-regression]")){
    var regP = planDetail && planDetail.plan;
    if(regP) openRegressionDrawer(regP);
    return;
  }
  if(e.target.closest("[data-plan-import-bug]")){
    var bugPlan = planDetail && planDetail.plan;
    if(!bugPlan) return;
    /* 计划关联的版本可能已删除：只在版本名仍可读时锁定发现版本，避免整张表逐行报错 */
    openBugImport(bugPlan.reqId, {
      foundVersionId: bugPlan.versionName ? bugPlan.versionId || "" : "",
      foundVersionName: bugPlan.versionName || "",
      planId: bugPlan.id,
      planName: bugPlan.name,
      onDone: function(){ openPlanDetail(bugPlan.id); }
    });
    return;
  }
  if((b = e.target.closest("[data-plan-pick]"))){ openPlanPick(); return; }
  if((b = e.target.closest("[data-plan-pick-status]"))){
    var st = b.dataset.planPickStatus;
    planSel = {};
    (planDetail && planDetail.cases || []).forEach(function(c){
      var r = c.result || "";
      if((st === "none" && !r) || (st === "failed" && r === "failed") || (st === "blocked" && r === "blocked")
        || (st === "skipped" && r === "skipped")){
        planSel[c.caseId] = true;
      }
    });
    syncPlanSelUI();
    return;
  }
  if(e.target.closest("[data-plan-clear]")){ planSel = {}; syncPlanSelUI(); return; }
  if((b = e.target.closest("[data-plan-assign-sel]"))){
    var assignIds = [];
    for(var ak in planSel) if(planSel[ak]) assignIds.push(ak);
    openPlanAssignPicker(b, assignIds, "");
    return;
  }
  if((b = e.target.closest("[data-plan-assign]"))){
    var assignCase = (planDetail && planDetail.cases || []).filter(function(c){
      return c.caseId === b.dataset.planAssign;
    })[0];
    openPlanAssignPicker(b, [b.dataset.planAssign], assignCase ? assignCase.assigneeUserId : "");
    return;
  }
  if((b = e.target.closest("[data-plan-required-sel]"))){ batchPlanRequired(b.dataset.planRequiredSel === "1"); return; }
  if(e.target.closest("[data-plan-remove-sel]")){ batchPlanRemove(); return; }
  if((b = e.target.closest("[data-plan-runs]"))){ doPlanBatchRun(); return; }
  if((b = e.target.closest("[data-plan-csv]"))){ exportPlanCsv(); return; }
  if((b = e.target.closest("[data-pbatch]"))){
    planBatchStatus = b.dataset.pbatch;
    document.querySelectorAll("[data-pbatch]").forEach(function(x){
      x.setAttribute("aria-pressed", x.dataset.pbatch === planBatchStatus ? "true" : "false");
    });
    return;
  }
  if((b = e.target.closest("[data-plan-req]"))){
    togglePlanRequired(b.dataset.planReq, b.dataset.required !== "1");
    return;
  }
  if((b = e.target.closest("[data-plan-rm]"))){
    var planId = planDetail && planDetail.plan.id;
    API.del("/api/test-plans/" + encodeURIComponent(planId) + "/cases/" + encodeURIComponent(b.dataset.planRm))
      .then(function(){ toast("已移出计划（用例本身保留）", "fs"); openPlanDetail(planId); })
      .catch(function(ex){ toast(ex.message || "移出失败", "bad"); });
    return;
  }
  if((b = e.target.closest("[data-plan-mark]"))){
    markPlanCase(b.dataset.planMarkCase, b.dataset.planMark);
    return;
  }
  if(e.target.closest("[data-plan-more-proj]")){ loadMorePlansProjects(); return; }
  if((b = e.target.closest("[data-plan-open]"))){
    openPlanDetail(b.dataset.planOpen);
  }
});
$("tcPlans").addEventListener("change", function(e){
  if(e.target.closest("[data-plan-list-all]")){
    var on = e.target.checked;
    filteredPlans().filter(planListPickable).forEach(function(p){
      if(on) planListSel[p.id] = true; else delete planListSel[p.id];
    });
    syncPlanListSelUI();
    return;
  }
  var lc = e.target.closest("[data-plan-check]");
  if(lc){
    if(lc.checked) planListSel[lc.dataset.planCheck] = true;
    else delete planListSel[lc.dataset.planCheck];
    syncPlanListSelUI();
    return;
  }
  if(e.target.closest("[data-plan-select-all]")){
    var allOn = e.target.checked;
    planSel = {};
    if(allOn) (planDetail && planDetail.cases || []).forEach(function(c){ planSel[c.caseId] = true; });
    syncPlanSelUI();
    return;
  }
  var c = e.target.closest("[data-pcase]");
  if(!c) return;
  planSel[c.dataset.pcase] = c.checked;
  if(!c.checked) delete planSel[c.dataset.pcase];
  syncPlanSelUI();
});
$("btnSavePlan").addEventListener("click", savePlan);
$("pName").addEventListener("input", function(){ $("fPlanName").classList.remove("invalid"); });
$("dlgPlanX").addEventListener("click", function(){ UI.closeModal($("dlgPlan")); });
UI.setModalSubmit($("dlgPlan"), function(){ if(!planSaving) savePlan(); });
$("dlgPlanPickX").addEventListener("click", function(){ UI.closeModal($("dlgPlanPick")); });
$("btnDoPlanPick").addEventListener("click", doPlanPick);
$("planPickList").addEventListener("change", function(e){
  var box = e.target.closest("[data-pick-case]");
  if(!box) return;
  if(box.checked) planPickSel[box.dataset.pickCase] = true;
  else delete planPickSel[box.dataset.pickCase];
  syncPickCount();
  $("btnPlanPickDemandAll").disabled = !Object.keys(planPickSel).length;
});
$("planPickSearch").addEventListener("input", function(){
  var value = this.value;
  clearTimeout(planPickTimer);
  planPickTimer = setTimeout(function(){
    /* 弹窗已关闭就不再发请求：防抖回调晚于关闭时避免幽灵加载 */
    if(!$("dlgPlanPick").classList.contains("open")) return;
    planPickQuery = value;
    planPickPage = 0;
    loadPlanPickPage();
  }, 250);
});
if($("planPickDemand")) $("planPickDemand").addEventListener("change", function(){
  planPickDemand = this.value || "";
  planPickPage = 0;
  loadPlanPickPage();
});
$("btnPlanPickPrev").addEventListener("click", function(){
  if(planPickLoading || planPickPage <= 0) return;
  planPickPage--;
  loadPlanPickPage();
});
$("btnPlanPickNext").addEventListener("click", function(){
  if(planPickLoading || (planPickPage + 1) * PLAN_PICK_PAGE_SIZE >= planPickTotal) return;
  planPickPage++;
  loadPlanPickPage();
});
if($("btnPlanPickDemandAll")) $("btnPlanPickDemandAll").addEventListener("click", function(){
  planPickSel = {};
  renderPlanPickList();
});
$("btnPlanPickAll").addEventListener("click", function(){
  var allOn = planPickCases.length > 0 && planPickCases.every(function(c){ return !!planPickSel[c.id]; });
  planPickCases.forEach(function(c){
    if(allOn) delete planPickSel[c.id];
    else planPickSel[c.id] = true;
  });
  renderPlanPickList();
});
UI.setModalSubmit($("dlgPlanPick"), function(){ if(!pickingPlan) doPlanPick(); });
$("dlgVersionCasesX").addEventListener("click", function(){ UI.closeModal($("dlgVersionCases")); });
$("btnDoVersionCases").addEventListener("click", doVersionCaseImport);
$("vcSelectAll").addEventListener("change", function(){
  var on = this.checked;
  vcSel = {};
  if(on && vcData) (vcData.newCases || []).forEach(function(c){ if(c.caseId) vcSel[c.caseId] = true; });
  renderVersionCaseImport();
});
$("vcList").addEventListener("change", function(e){
  var box = e.target.closest("[data-vc-case]");
  if(!box) return;
  if(box.checked) vcSel[box.dataset.vcCase] = true;
  else delete vcSel[box.dataset.vcCase];
  syncVersionCaseCount();
});
UI.setModalSubmit($("dlgVersionCases"), function(){ if(!vcBusy) doVersionCaseImport(); });
$("tcPackBanner").addEventListener("click", function(e){
  var b = e.target.closest("[data-pack-del]");
  if(!b) return;
  var id = b.getAttribute("data-pack-del");
  UI.showConfirm({
    title: "删除示例用例包",
    msg: "示例包内的全部合成用例会一并删除，且不可恢复。确认删除？",
    okText: "删除示例包"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/case-sets/" + encodeURIComponent(id) + "/with-cases").then(function(r){
      toast("示例包已删除（" + ((r && r.deleted) || 0) + " 条合成用例）", "fs");
      stats = null;
      caseSetsReq = null;
      render();
      loadCases();
      loadCaseSets(true);
    }).catch(function(ex){ toast(ex.message || "删除示例包失败", "warn"); });
  });
});
$("tcBench").addEventListener("click", function(e){
  if(e.target.closest("[data-bench-help]")){ openBenchHelp(e.target.closest("[data-bench-help]")); return; }
  var go = e.target.closest("[data-bench-go]");
  if(go){ setTcMode(go.dataset.benchGo); return; }
  var benchNew = e.target.closest("[data-bench-new-plan]");
  if(benchNew){ openPlanWizard(benchNew); return; }
  if(e.target.closest("[data-bench-sample]")){ openSamplePack(e.target.closest("[data-bench-sample]")); return; }
  var pl = e.target.closest("[data-bench-plan]");
  if(pl){
    var pid = pl.dataset.benchPlan, preq = pl.dataset.benchReq;
    if(preq) openPlanInProject(preq, pid);
    else { setTcMode("plans"); toast("计划所属项目不可见，已打开计划列表", "warn"); }
  }
});
$("tcList").addEventListener("click", function(e){
  /* 某个项目段加载失败：就地重试，不用先切到单项目 */
  var gRetry = e.target.closest("[data-tc-group-retry]");
  if(gRetry){ loadCases(); return; }
  /* 段头分组 chip：在全部项目里就地收窄 / 取消该分组 */
  var gchip = e.target.closest("[data-tc-all-set-chip]");
  if(gchip){
    var gp = gchip.dataset.tcAllProj, gs = gchip.dataset.tcAllSetChip;
    if(allSetOn(gp, gs)) setAllScope(gp, "");
    else setAllScope(gp, gs);
    return;
  }
  var noneChip = e.target.closest("[data-tc-all-none-chip]");
  if(noneChip){
    var np = noneChip.dataset.tcAllNoneChip;
    if(allSetOn(np, "__none")) setAllScope(np, "");
    else setAllScope(np, "__none");
    return;
  }
  var enterBtn = e.target.closest("[data-tc-all-enter]");
  if(enterBtn){ enterAllProject(enterBtn.dataset.tcAllEnter || ""); return; }
  var segToggle = e.target.closest("[data-tc-seg-toggle]");
  if(segToggle){ toggleSegment(segToggle.dataset.tcSegToggle); return; }
  var segMore = e.target.closest("[data-tc-seg-more]");
  if(segMore){ moreSegmentRows(segMore.dataset.tcSegMore); return; }
  var segSel = e.target.closest("[data-tc-seg-sel]");
  if(segSel){ selectSegment(segSel.dataset.tcSegSel); return; }
  var segRetry = e.target.closest("[data-tc-seg-retry]");
  if(segRetry){ loadSegmentRows(segRetry.dataset.tcSegRetry, false); return; }
  var segHead = e.target.closest("[data-tc-seg]");
  if(segHead && !e.target.closest("button")){ toggleSegment(segHead.dataset.tcSeg); return; }
  var menuBtn = e.target.closest("[data-tc-menu]");
  if(menuBtn){ openCaseRowMenu(menuBtn); return; }
  var pick = e.target.closest("[data-tc-pick]");
  if(pick){ toggleCaseSel(pick.dataset.tcPick, pick.checked, pick.dataset.tcPickSeg || null); return; }
  if(e.target.closest("[data-tc-more-proj]")){ loadMoreProjects(); return; }
  var more = e.target.closest("[data-tc-more]");
  if(more){ loadMoreCases(more.dataset.tcMore || null); return; }
  var runs = e.target.closest("[data-tc-runs]");
  if(runs){ openRunsDialog(runs.dataset.tcRuns); return; }
  var run = e.target.closest("[data-tc-run]");
  if(run){ openRunDialog(run.dataset.tcRun, { queue: buildListRunQueue(run.dataset.tcRun) }); return; }
  var def = e.target.closest("[data-tc-defect]");
  if(def){ openDefectDialog(def.dataset.tcDefect); return; }
  var bug = e.target.closest("[data-tc-bug]");
  if(bug){
    var cb = caseById(bug.dataset.tcBug);
    if(cb && cb.latestBugTaskId) openTaskById(cb.latestBugTaskId);
    else toast("未找到关联缺陷，可能已被删除", "warn");
    return;
  }
  var rev = e.target.closest("[data-tc-review]");
  if(rev){ decideCaseReview(rev.dataset.tcReviewId, rev.dataset.tcReview); return; }
  var open = e.target.closest("[data-tc-open]");
  if(open && !e.target.closest(".tc-acts")){
    caseKbId = open.dataset.tcOpen;
    /* 行点击后焦点交回列表容器：↑↓/Enter 键盘导航直接可用 */
    var listEl = $("tcList");
    if(listEl) listEl.focus();
    openCaseDetail(open.dataset.tcOpen);
  }
});
/* 键盘导航：↑↓ 移动高亮行（自动滚入视野）、Enter 打开详情。
   行内控件（勾选、按钮、输入框）的按键不拦截；高亮类 is-kb 在 caseRowHTML 里随渲染恢复 */
$("tcList").addEventListener("keydown", function(e){
  if(e.ctrlKey || e.metaKey || e.altKey) return;
  var k = e.key;
  var isDown = k === "ArrowDown" || k === "j" || k === "J";
  var isUp = k === "ArrowUp" || k === "k" || k === "K";
  var isNext = k === "n" || k === "N";   /* 打开下一条详情 */
  var isPrev = k === "p" || k === "P";   /* 打开上一条详情 */
  if(!isDown && !isUp && !isNext && !isPrev && k !== "Enter") return;
  if(e.target.closest("button,a,input,select,textarea,[contenteditable]")) return;
  var rows = Array.prototype.slice.call($("tcList").querySelectorAll("[data-tc-open]"));
  if(!rows.length) return;
  var idx = -1;
  for(var i = 0; i < rows.length; i++) if(rows[i].dataset.tcOpen === caseKbId){ idx = i; break; }
  function focusRow(n){
    n = Math.max(0, Math.min(n, rows.length - 1));
    caseKbId = rows[n].dataset.tcOpen;
    rows.forEach(function(r){ r.classList.toggle("is-kb", r.dataset.tcOpen === caseKbId); });
    rows[n].scrollIntoView({ block: "nearest" });
    return n;
  }
  e.preventDefault();
  /* 阻止冒泡：全局 N 是「新建任务」，不能在这里被顺带触发 */
  e.stopPropagation();
  if(k === "Enter"){
    if(caseKbId) openCaseDetail(caseKbId);
    return;
  }
  if(isDown){ focusRow(idx < 0 ? 0 : idx + 1); return; }
  if(isUp){ focusRow(idx < 0 ? rows.length - 1 : idx - 1); return; }
  var target = isNext ? focusRow(idx < 0 ? 0 : idx + 1) : focusRow(idx < 0 ? rows.length - 1 : idx - 1);
  openCaseDetail(rows[target].dataset.tcOpen);
});
/* 行内 ⋯ 菜单：挂到 body 上定位，列表卡片的 overflow:hidden 不会再把它裁成一条边；
   翻转、滚动重定位、Esc 与点外关闭都由 UI.openPop 负责 */
function openCaseRowMenu(anchor){
  var id = anchor.dataset.tcMenu;
  var el = document.createElement("div");
  el.className = "tc-menu";
  el.setAttribute("role", "menu");
  /* 列窄时行内按钮会被收起来（窄屏断点或 tc-scope-compact / tc-scope-tight）：
     按实际是否可见把对应动作补进菜单，保证每个动作都还能点到 */
  var row = anchor.closest ? anchor.closest(".tc-row") : null;
  function actHidden(sel){
    var b = row && row.querySelector(".tc-acts > " + sel);
    return b && getComputedStyle(b).display === "none" ? b : null;
  }
  var extra = "";
  if(actHidden("[data-tc-bug]")){
    var cb = caseById(id);
    var retest = !!(cb && cb.latestBugResolved && cb.latestStatus === "failed" && latestRunUsesBug(cb));
    extra += '<button type="button" role="menuitem" data-tc-mbug="' + esc(id) + '">'
      + (retest ? icon("refresh", 13) + ' 打开缺陷并复测' : icon("alert", 13) + ' 打开关联缺陷') + '</button>';
  }
  if(actHidden("[data-tc-defect]")){
    extra += '<button type="button" role="menuitem" data-tc-mdefect="' + esc(id) + '">' + icon("alert", 13) + ' 转缺陷</button>';
  }
  if(actHidden("[data-tc-runs]")){
    extra += '<button type="button" role="menuitem" data-tc-mruns="' + esc(id) + '">' + icon("clock", 13) + ' 执行记录</button>';
  }
  el.innerHTML = '<button type="button" role="menuitem" data-tc-edit="' + esc(id) + '">' + icon("edit", 13) + ' 编辑用例</button>'
    + '<button type="button" role="menuitem" data-tc-copy="' + esc(id) + '">' + icon("copy", 13) + ' 复制用例</button>'
    + (extra ? '<div class="tc-menu-sep" role="none"></div>' + extra : "")
    + '<div class="tc-menu-sep" role="none"></div>'
    + '<button type="button" role="menuitem" class="danger" data-tc-del="' + esc(id) + '">' + icon("trash", 13) + ' 删除用例</button>';
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-tc-edit],[data-tc-copy],[data-tc-del],[data-tc-mbug],[data-tc-mdefect],[data-tc-mruns]");
    if(!b) return;
    UI.closeAllPops();
    if(b.hasAttribute("data-tc-edit")) openEditDialog(b.dataset.tcEdit);
    else if(b.hasAttribute("data-tc-copy")) copyCase(b.dataset.tcCopy);
    else if(b.hasAttribute("data-tc-del")) removeCase(b.dataset.tcDel);
    else if(b.hasAttribute("data-tc-mbug")){
      var cb2 = caseById(b.dataset.tcMbug);
      if(cb2 && cb2.latestBugTaskId) openTaskById(cb2.latestBugTaskId);
      else toast("未找到关联缺陷，可能已被删除", "warn");
    }
    else if(b.hasAttribute("data-tc-mdefect")) openDefectDialog(b.dataset.tcMdefect);
    else openRunsDialog(b.dataset.tcMruns);
  });
  UI.openPop(el, anchor, { align: "right", onClose: function(){ el.remove(); } });
}
$("tcBulkAll").addEventListener("change", function(){
  var all = caseWritableLoaded();
  if(this.checked){
    if(caseSelAll){ syncBulkBar(); return; }
    var hitCap = all.length > 200;
    caseSel = {};
    (hitCap ? all.slice(0, 200) : all).forEach(function(c){ caseSel[c.id] = true; });
    if(hitCap) toast("单次最多勾选 200 条；要覆盖未加载的行请用「全选筛选结果」", "warn");
  }else{
    resetCaseSel();
  }
  syncBulkBar();
});
$("btnTcBatchClear").addEventListener("click", function(){ clearCaseSel(); render(); });
$("btnTcBatchEdit").addEventListener("click", function(){ openBatchDialog("module"); });
$("btnTcBatchPri").addEventListener("click", function(){ openBatchDialog("pri"); });
$("btnTcBatchDel").addEventListener("click", batchDeleteCases);
$("btnTcBatchReview").innerHTML = icon("check", 13) + " 批量通过评审";
$("btnTcBatchReview").addEventListener("click", batchApproveReview);
$("btnBatchSave").addEventListener("click", saveBatchEdit);
$("dlgCaseBatchX").addEventListener("click", function(){ UI.closeModal($("dlgCaseBatch")); });
UI.setModalCloseGuard($("dlgCaseBatch"), function(){ UI.closeModal($("dlgCaseBatch")); });
UI.setModalSubmit($("dlgCaseBatch"), function(){ saveBatchEdit(); });
$("btnTcBatchSet").addEventListener("click", openSetPick);
$("btnTcBatchUnset").addEventListener("click", function(){ leaveSet(this.dataset.setId); });
$("btnTcBatchPlan").addEventListener("click", openPlanByFilter);
$("btnTcBatchExport").addEventListener("click", function(){ exportCases("ids"); });

/* 分组口径条在列表上方（不在侧栏里），编辑入口单独委托一次 */
if($("tcSetDetail")){
  $("tcSetDetail").addEventListener("click", function(e){
    var b = e.target.closest("[data-tc-set-edit]");
    if(b) openSetDialog(b.dataset.tcSetEdit);
  });
}
/* 全部项目的范围条：取消项目 / 取消分组 / 清空 / 进入项目 */
if($("tcScopeBar")){
  $("tcScopeBar").addEventListener("click", function(e){
    if(e.target.closest("[data-tc-all-enter]")){ enterAllProject(); return; }
    if(e.target.closest("[data-tc-scope-reset]")){ clearAllScope(); return; }
    if(e.target.closest("[data-tc-scope-set]")){ setAllScope(caseAllProj, ""); return; }
    if(e.target.closest("[data-tc-scope-proj]")){ clearAllScope(); return; }
  });
}

/* 左侧分组面板：内容每次重渲染，点击与搜索都走委托，不用重新绑定 */
if($("tcSidePanel")){
  $("tcSidePanel").addEventListener("click", function(e){
    var b;
    if(caseScopeAll){
      if((b = e.target.closest("[data-tc-all-root]"))){ clearAllScope(); return; }
      if((b = e.target.closest("[data-tc-all-toggle]"))){
        var pid = b.dataset.tcAllToggle;
        var opening = caseAllOpen[pid] !== true;
        caseAllOpen[pid] = opening;
        renderAllSetPanel();
        if(opening && !caseAllEntry(pid)) loadCaseSetsAll(false);
        return;
      }
      if((b = e.target.closest("[data-tc-all-setgrp-toggle]"))){
        var gid = b.dataset.tcAllSetgrpToggle;
        caseAllGrpOpen[gid] = !(caseAllGrpOpen[gid] !== false);
        renderAllSetPanel();
        return;
      }
      if((b = e.target.closest("[data-tc-all-proj-pick]"))){
        var proj = b.dataset.tcAllProjPick;
        if(allProjOn(proj)) clearAllScope();
        else setAllScope(proj, "");
        return;
      }
      if((b = e.target.closest("[data-tc-all-set-toggle]"))){
        var sid = b.dataset.tcAllSetToggle;
        caseSetOpen[sid] = !(caseSetOpen[sid] !== false);
        renderAllSetPanel();
        return;
      }
      if((b = e.target.closest("[data-tc-all-set-pick]"))){
        var sp = b.dataset.tcAllProj, ss = b.dataset.tcAllSetPick;
        if(allSetOn(sp, ss)) setAllScope(sp, "");
        else setAllScope(sp, ss);
        return;
      }
      if((b = e.target.closest("[data-tc-all-none]"))){
        var np = b.dataset.tcAllNone;
        if(allSetOn(np, "__none")) setAllScope(np, "");
        else setAllScope(np, "__none");
        return;
      }
      if((b = e.target.closest("[data-tc-all-retry]"))){
        delete caseAllSets[b.dataset.tcAllRetry];
        loadCaseSetsAll(false);
        renderAllSetPanel();
        return;
      }
      if((b = e.target.closest("[data-tc-all-enter]"))){ enterAllProject(); return; }
      return;
    }
    if((b = e.target.closest("[data-tc-set-new]"))){ openSetDialog(null); return; }
    if((b = e.target.closest("[data-tc-set-sec]"))){
      var sec = b.dataset.tcSetSec;
      caseSetSecOpen[sec] = b.getAttribute("aria-expanded") !== "true";
      renderSetPanel();
      return;
    }
    if((b = e.target.closest("[data-tc-set-toggle]"))){
      caseSetOpen[b.dataset.tcSetToggle] = !setNodeOpen({ id: b.dataset.tcSetToggle });
      renderSetPanel();
      return;
    }
    if((b = e.target.closest("[data-tc-set-add]"))){ openSetDialog(null, b.dataset.tcSetAdd); return; }
    if((b = e.target.closest("[data-tc-set-pick]"))){ pickSetNode(b.dataset.tcSetPick); return; }
    if((b = e.target.closest("[data-tc-set-edit]"))){ openSetDialog(b.dataset.tcSetEdit); return; }
    if((b = e.target.closest("[data-tc-set-del]"))){ deleteCaseSet(b.dataset.tcSetDel); return; }
    if((b = e.target.closest("[data-tc-set-retry]"))){ loadCaseSets(true); return; }
    if(e.target.closest("#tcSetSub")){ caseSetSub = !caseSetSub; renderSetPanel(); loadCases(); return; }
  });
  $("tcSidePanel").addEventListener("input", function(e){
    if(e.target.id === "tcAllSetSearch"){
      caseAllQuery = e.target.value;
      renderAllSetPanel();
      /* 分组名搜索需要跨项目数据：按 4 个项目一批补齐，未取到的项目先隐藏 */
      if(caseAllQuery.trim()) loadCaseSetsAll(false);
      return;
    }
    if(e.target.id === "tcSetSearch"){ caseSetQuery = e.target.value; renderSetPanel(); }
  });
  /* 右键分组行＝对该分组新建子组 / 编辑 / 删除；右键空白处＝新建顶级分组。
     全部项目下按右键行定位所属项目：分组行精确到分组，项目行落在该项目下；
     项目集头与空白处没有唯一所属项目，不提供写入口 */
  $("tcSidePanel").addEventListener("contextmenu", function(e){
    if(caseScopeAll){
      /* 「未加入任何分组」是聚合行，不是真实分组：落回项目菜单会误导，直接不弹 */
      if(e.target.closest("[data-tc-all-none]")){ e.preventDefault(); return; }
      var setRow = e.target.closest("#tcSideBody .tc-all-set[data-tc-all-set-row]");
      if(setRow){
        if(openTcSetCtx(e.clientX, e.clientY, setRow.dataset.tcAllSetRow, setRow.dataset.tcAllProj)) e.preventDefault();
        return;
      }
      var projNode = e.target.closest("#tcSideBody .tc-all-proj");
      if(projNode){
        var pick = projNode.querySelector("[data-tc-all-proj-pick]");
        var pid = pick ? pick.dataset.tcAllProjPick : "";
        if(pid && openTcSetCtx(e.clientX, e.clientY, "", pid, reqNameOf(pid))) e.preventDefault();
      }
      return;
    }
    var row = e.target.closest("[data-tc-set]");
    if(row){
      if(openTcSetCtx(e.clientX, e.clientY, row.dataset.tcSet)) e.preventDefault();
      return;
    }
    if(e.target.closest("#tcSideBody") && isWritable()){
      if(openTcSetCtx(e.clientX, e.clientY, "")) e.preventDefault();
    }
  });
  document.addEventListener("click", function(e){
    if(tcSetCtxEl && tcSetCtxEl.classList.contains("open") && !e.target.closest(".tc-ctx")) closeTcSetCtx();
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && tcSetCtxEl && tcSetCtxEl.classList.contains("open")) closeTcSetCtx();
  });
  window.addEventListener("scroll", function(){
    if(tcSetCtxEl && tcSetCtxEl.classList.contains("open")) closeTcSetCtx();
  }, true);
}
/* 顶部目录弹层：筛选 + 目录维护。拖目录节点仍可改父级 / 同级排序 */
if($("tcDirBtn") && $("tcDirMenu")){
  var tcDirMenuEl = $("tcDirMenu");
  $("tcDirBtn").addEventListener("click", function(){
    if(UI.popOpen(tcDirMenuEl)){ UI.closeAllPops(); syncDirBtn(); return; }
    caseDirQuery = "";
    renderDirPanel();
    UI.openPop(tcDirMenuEl, $("tcDirBtn"), { align: "left", width: 300, onClose: syncDirBtn });
    syncDirBtn();
  });
  tcDirMenuEl.addEventListener("click", function(e){
    var b;
    if((b = e.target.closest("[data-tc-dir-toggle]"))){
      caseDirOpen[b.dataset.tcDirToggle] = !dirNodeOpen({ id: b.dataset.tcDirToggle });
      renderDirList();
      return;
    }
    if((b = e.target.closest("[data-tc-dir-pick]"))){ pickDirNode(b.dataset.tcDirPick); return; }
    if((b = e.target.closest("[data-tc-dir-new]"))){ createModuleNode(""); return; }
    if((b = e.target.closest("[data-tc-dir-add]"))){ createModuleNode(b.dataset.tcDirAdd); return; }
    if((b = e.target.closest("[data-tc-dir-edit]"))){ renameModuleNode(b.dataset.tcDirEdit); return; }
    if((b = e.target.closest("[data-tc-dir-del]"))){ deleteModuleNode(b.dataset.tcDirDel); return; }
    if(e.target.closest("#tcDirSub")){ caseModuleSub = !caseModuleSub; loadCases(); return; }
  });
  tcDirMenuEl.addEventListener("input", function(e){
    if(e.target.id === "tcDirSearch"){ caseDirQuery = e.target.value; renderDirList(); }
  });
}

/* ---------- 手动排序：拖动用例行改顺序 ----------
   只在「列表口径与排序接口完全一致」时开放：单项目、不分组、无其它筛选、单层目录且已加载完；
   否则服务端校验会因范围不一致拒绝，先在界面上把不可排序的原因说清楚。 */
function manualOrderScope(){
  if(tcMode !== "cases" || caseScopeAll || caseSort !== "manual" || caseGroupBy) return null;
  if(!caseReqId) return null;
  if(statusFilter !== "all" || priFilter !== "all" || ownerFilter !== "all"
      || creatorFilter !== "all"
      || demandFilter !== "all" || setFilter !== "all" || bugOnly || searchText) return null;
  if(moduleFilter !== "all" && moduleFilter !== "__none" && caseModuleSub) return null;
  if(cases.length < caseTotal) return null;
  return { reqId: caseReqId, moduleId: moduleFilter === "all" ? "" : moduleFilter };
}
function dragOverOrder(e){
  var row = e.target && e.target.closest ? e.target.closest("[data-tc-order-row]") : null;
  if(!row || row.dataset.tcOrderRow === caseOrderDrag.id){
    clearStructDropTarget();
    caseOrderDrag.target = "";
    caseOrderDrag.action = "";
    syncDropBanner();
    return;
  }
  e.preventDefault();
  try{ e.dataTransfer.dropEffect = "move"; }catch(err){ /* 同上 */ }
  var r = row.getBoundingClientRect();
  var zone = (e.clientY - r.top) > r.height / 2 ? "after" : "before";
  var c = caseById(row.dataset.tcOrderRow);
  markStructDropTarget(row, zone);
  caseOrderDrag.target = c ? c.title : "";
  caseOrderDrag.action = zone === "after" ? "排到它后面" : "排到它前面";
  syncDropBanner();
}
function dropOrder(e){
  var drag = caseOrderDrag;
  caseOrderDrag = null;
  var row = e.target && e.target.closest ? e.target.closest("[data-tc-order-row]") : null;
  var zone = row && structDropEl === row ? structDropZone : "";
  clearStructDropTarget();
  syncDropBanner();
  if(!drag || !row || !zone || row.dataset.tcOrderRow === drag.id) return;
  var scope = manualOrderScope();
  if(!scope){ toast("当前筛选下不能手动排序，请清空筛选后再试", "warn"); return; }
  var ids = cases.map(function(c){ return c.id; }).filter(function(id){ return id !== drag.id; });
  var at = ids.indexOf(row.dataset.tcOrderRow);
  if(at < 0) return;
  ids.splice(zone === "after" ? at + 1 : at, 0, drag.id);
  reorderBusy = true;
  API.put("/api/test-cases/order", {
    reqId: scope.reqId, moduleId: scope.moduleId, moduleSub: false, ids: ids
  }).then(function(){
    reorderBusy = false;
    toast("用例顺序已更新", "fs");
    loadCasesKeepingScroll();
  }).catch(function(ex){
    reorderBusy = false;
    toast(ex.message || "调整顺序失败", "bad");
  });
}

/* 拖拽归类：用例行是拖动源，目录节点 / 分组项 / 分组段头是放置目标。
   语义随目标变化（目录＝移动、分组＝加入、优先级段＝改优先级），放置前一律先确认。 */
document.addEventListener("dragstart", function(e){
  var setEl = e.target && e.target.closest ? e.target.closest("[data-tc-set-drag]") : null;
  if(setEl && isWritable()){
    var s = setById(setEl.dataset.tcSetDrag);
    if(s && s.editable){
      caseSetDrag = { id: s.id, name: s.name, target: "", action: "" };
      try{
        e.dataTransfer.setData("text/plain", "set:" + s.id);
        e.dataTransfer.effectAllowed = "move";
      }catch(err){ /* 同下 */ }
      syncDropBanner();
      return;
    }
  }
  var dirEl = e.target && e.target.closest ? e.target.closest("[data-tc-dir-drag]") : null;
  if(dirEl && isWritable()){
    var n = moduleNodeById(dirEl.dataset.tcDirDrag);
    if(n){
      caseDirDrag = { id: n.id, name: n.name, target: "", action: "" };
      try{
        e.dataTransfer.setData("text/plain", "dir:" + n.id);
        e.dataTransfer.effectAllowed = "move";
      }catch(err){ /* 同上 */ }
      syncDropBanner();
      return;
    }
  }
  var orderRow = e.target && e.target.closest ? e.target.closest("[data-tc-order-row]") : null;
  if(orderRow && manualOrderScope()){
    caseOrderDrag = { id: orderRow.dataset.tcOrderRow, target: "", action: "" };
    try{
      e.dataTransfer.setData("text/plain", orderRow.dataset.tcOrderRow);
      e.dataTransfer.effectAllowed = "move";
    }catch(err){ /* 同下 */ }
    syncDropBanner();
    return;
  }
  var row = e.target && e.target.closest ? e.target.closest("[data-tc-drag]") : null;
  if(!row || tcMode !== "cases" || caseScopeAll) return;
  var c = caseById(row.dataset.tcDrag);
  if(!c || !caseWritable(c)) return;
  var d = caseDragSelection(c);
  caseDrag = { anchor: c.id, selection: d.selection, count: d.count, title: c.title, target: "", action: "" };
  try{
    e.dataTransfer.setData("text/plain", c.id);
    e.dataTransfer.effectAllowed = "copyMove";
  }catch(err){ /* 个别浏览器不允许写 dataTransfer，不影响本次拖拽 */ }
  markDraggingRows(true);
  syncDropBanner();
});
document.addEventListener("dragend", function(){
  if(caseOrderDrag){
    caseOrderDrag = null;
    clearStructDropTarget();
    syncDropBanner();
    return;
  }
  if(caseSetDrag || caseDirDrag){
    caseSetDrag = null;
    caseDirDrag = null;
    clearStructDropTarget();
    syncDropBanner();
    return;
  }
  if(!caseDrag) return;
  caseDrag = null;
  clearDropTarget();
  markDraggingRows(false);
  syncDropBanner();
});
document.addEventListener("dragover", function(e){
  if(caseOrderDrag){ dragOverOrder(e); return; }
  if(caseSetDrag){ dragOverStruct(e, "set"); return; }
  if(caseDirDrag){ dragOverStruct(e, "dir"); return; }
  if(!caseDrag) return;
  var el = e.target && e.target.closest ? e.target.closest("[data-tc-dir],[data-tc-set],[data-tc-seg-drop]") : null;
  var t = dropTargetOf(el);
  if(!t){
    if(caseDropEl){ clearDropTarget(); caseDrag.target = ""; caseDrag.action = ""; syncDropBanner(); }
    return;
  }
  e.preventDefault();
  try{ e.dataTransfer.dropEffect = t.kind === "set" ? "copy" : "move"; }catch(err){ /* 同上 */ }
  setDropTarget(el, t.label, t.action);
});
document.addEventListener("drop", function(e){
  if(caseOrderDrag){
    e.preventDefault();
    dropOrder(e);
    return;
  }
  if(caseSetDrag || caseDirDrag){
    e.preventDefault();
    dropStruct(e, caseSetDrag ? "set" : "dir");
    return;
  }
  if(!caseDrag) return;
  var el = e.target && e.target.closest ? e.target.closest("[data-tc-dir],[data-tc-set],[data-tc-seg-drop]") : null;
  var t = dropTargetOf(el);
  if(!t) return;
  e.preventDefault();
  var drag = caseDrag;
  caseDrag = null;
  clearDropTarget();
  markDraggingRows(false);
  syncDropBanner();
  applyCaseDrop(t, drag);
});

/* 新建 / 编辑分组 */
$("dlgCaseSetX").addEventListener("click", function(){ UI.closeModal($("dlgCaseSet")); });
UI.setModalCloseGuard($("dlgCaseSet"), function(){ UI.closeModal($("dlgCaseSet")); });
UI.setModalSubmit($("dlgCaseSet"), function(){ saveCaseSet(); });
$("btnSaveCaseSet").addEventListener("click", saveCaseSet);
$("csName").addEventListener("input", function(){ if(this.value.trim()) $("fSetName").classList.remove("invalid"); });
Array.prototype.forEach.call(document.querySelectorAll('input[name="csVis"],input[name="csKind"]'), function(r){
  r.addEventListener("change", syncSetDialog);
});

/* 批量加入分组：选一个目标分组 */
$("dlgSetPickX").addEventListener("click", function(){ UI.closeModal($("dlgSetPick")); });
UI.setModalCloseGuard($("dlgSetPick"), function(){ UI.closeModal($("dlgSetPick")); });
UI.setModalSubmit($("dlgSetPick"), function(){ doSetPick(); });
$("setPickList").addEventListener("click", function(e){
  var b = e.target.closest("[data-set-pick]");
  if(!b || b.disabled) return;
  setPickSel = setPickSel === b.dataset.setPick ? "" : b.dataset.setPick;
  renderSetPickList();
  $("btnSetPickOk").disabled = !setPickSel;
});
$("btnSetPickNew").addEventListener("click", function(){ openSetDialog(null); });
$("btnSetPickOk").addEventListener("click", doSetPick);

/* 按筛选圈选入计划 */
$("dlgPlanByFilterX").addEventListener("click", function(){ UI.closeModal($("dlgPlanByFilter")); });
UI.setModalCloseGuard($("dlgPlanByFilter"), function(){ UI.closeModal($("dlgPlanByFilter")); });
UI.setModalSubmit($("dlgPlanByFilter"), function(){ doPbfAdd(); });
$("pbfPlan").addEventListener("change", refreshPbfSum);
$("pbfNewName").addEventListener("input", syncPbfAddBtn);
$("pbfDynamic").addEventListener("change", function(){
  syncPbfAddBtn();
  if(this.checked) setTimeout(function(){ $("pbfDynName").focus(); }, 30);
});
$("pbfDynName").addEventListener("input", syncPbfAddBtn);
$("btnPbfAdd").addEventListener("click", doPbfAdd);
$("btnCaseAddStep").addEventListener("click", function(){
  if(!editingCase) return;
  if(editingCase.steps.length >= 30){ toast("步骤最多 30 条", "warn"); return; }
  syncStepsFromDom();
  editingCase.steps.push({ action: "", expected: "" });
  renderStepRows();
  focusStep(editingCase.steps.length - 1);
});
$("tcSteps").addEventListener("click", function(e){
  if(!editingCase) return;
  var add = e.target.closest("[data-step-add]");
  var up = e.target.closest("[data-step-up]");
  var down = e.target.closest("[data-step-down]");
  var del = e.target.closest("[data-step-del]");
  if(!add && !up && !down && !del) return;
  syncStepsFromDom();
  if(add){
    if(editingCase.steps.length >= 30){ toast("步骤最多 30 条", "warn"); return; }
    var at = Number(add.dataset.stepAdd) + 1;
    editingCase.steps.splice(at, 0, { action: "", expected: "" });
    renderStepRows();
    focusStep(at);
    return;
  }
  if(del){
    editingCase.steps.splice(Number(del.dataset.stepDel), 1);
    renderStepRows();
    return;
  }
  var idx = Number(up ? up.dataset.stepUp : down.dataset.stepDown);
  var to = up ? idx - 1 : idx + 1;
  if(to < 0 || to >= editingCase.steps.length) return;
  var moved = editingCase.steps.splice(idx, 1)[0];
  editingCase.steps.splice(to, 0, moved);
  renderStepRows();
  focusStepAct(to, up ? "[data-step-up]" : "[data-step-down]");
});
/* Ctrl/Cmd+Enter 在当前步骤下方插入新行，长步骤输入不受干扰 */
$("tcSteps").addEventListener("keydown", function(e){
  if(e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || !editingCase) return;
  if(editingCase.steps.length >= 30){ toast("步骤最多 30 条", "warn"); return; }
  e.preventDefault();
  /* 全局 Ctrl+Enter 是弹窗提交快捷键；插行已消费该按键，不再冒泡触发保存关框 */
  e.stopPropagation();
  syncStepsFromDom();
  var row = e.target.closest(".tc-step-row");
  var idx = row
    ? Array.prototype.indexOf.call($("tcSteps").querySelectorAll(".tc-step-row"), row)
    : editingCase.steps.length - 1;
  editingCase.steps.splice(idx + 1, 0, { action: "", expected: "" });
  renderStepRows();
  focusStep(idx + 1);
});
$("btnSaveCase").addEventListener("click", saveCase);
$("btnSaveCaseAgain").addEventListener("click", saveCaseAgain);
/* 目录下拉里的「＋ 新建目录…」：保留原来自由文本录入的便利，但落到真实节点上 */
$("cModule").addEventListener("change", function(){
  var sel = this;
  if(sel.value !== "__new"){
    caseFormModulePrev = sel.value;
    renderModuleTag();
    return;
  }
  sel.value = caseFormModulePrev;
  if(!caseFormWritable()){ toast("当前项目只读，无法新建目录", "warn"); return; }
  UI.showPrompt({
    title: "新建项目目录",
    desc: "目录是单归属：一个用例只属一个节点，层级不限。新建的是顶级目录，可在左侧目录面板里调整层级。",
    label: "目录名称（≤50 字）", maxLength: 50, okText: "创建"
  }).then(function(name){
    if(!name) return;
    API.post("/api/test-modules", { reqId: caseFormReqId, name: name }).then(function(node){
      toast("目录「" + name + "」已创建", "fs");
      return loadFormModules(caseFormReqId, node && node.id ? node.id : "").then(function(){
        caseFormModulePrev = $("cModule").value;
        renderModuleTag();
        if(caseFormReqId === caseReqId && !caseScopeAll) loadCases();
      });
    }).catch(function(ex){ toast(ex.message || "新建目录失败", "bad"); });
  });
});
$("cTitle").addEventListener("input", function(){
  $("fCaseTitle").classList.remove("invalid");
  syncCaseTitleMeta();
  if(this.value.trim()) showCaseErrors([]);
});
["cPrecondition", "cTestData"].forEach(function(id){
  $(id).addEventListener("input", syncCaseMoreMeta);
});
$("cPriSeg").addEventListener("click", function(e){
  var b = e.target.closest("[data-pri]");
  if(!b || b.disabled || !caseFormWritable()) return;
  $("cPri").value = b.getAttribute("data-pri") || "";
  renderPriSeg();
  var active = $("cPriSeg").querySelector(".on");
  if(active) active.focus();
});
/* 分段末尾「＋」：新增候选后立即选中，与下拉内的「＋ 新增…」同一份空间字典 */
function addCaseAttrFromSeg(kind, done){
  if(!caseFormWritable()) return;
  promptAddOption(kind).then(function(name){
    if(!name) return;
    syncCaseAttrOptions();
    done(name);
  }).catch(function(){ /* 失败提示已在候选模块内给出 */ });
}
$("cCaseTypeSeg").addEventListener("click", function(e){
  if(e.target.closest("[data-case-attr-add]")){
    addCaseAttrFromSeg("case_type", function(name){
      $("cCaseType").value = name;
      renderCaseTypeSeg();
    });
    return;
  }
  var b = e.target.closest("[data-case-type]");
  if(!b || b.disabled || !caseFormWritable()) return;
  $("cCaseType").value = b.getAttribute("data-case-type") || "";
  renderCaseTypeSeg();
  var active = $("cCaseTypeSeg").querySelector(".on");
  if(active) active.focus();
});
$("cStageSeg").addEventListener("click", function(e){
  if(e.target.closest("[data-case-attr-add]")){
    addCaseAttrFromSeg("case_stage", function(name){
      $("cStage").value = name;
      renderStageSeg();
    });
    return;
  }
  var b = e.target.closest("[data-stage]");
  if(!b || b.disabled || !caseFormWritable()) return;
  $("cStage").value = b.getAttribute("data-stage") || "";
  renderStageSeg();
  var active = $("cStageSeg").querySelector(".on");
  if(active) active.focus();
});
/* 转缺陷的两处严重度下拉同样接空间候选：失败重试与用例详情共用一份字典 */
["defectSeverity", "runDefectSeverity"].forEach(function(id){
  var sel = $(id);
  if(sel) decorateOptionSelect(sel, "severity", { emptyLabel:"请选择" });
});
window.addEventListener("ds:options-changed", function(e){
  var detail = (e && e.detail) || {};
  if(detail.workspaceId && (!rt.currentWs || detail.workspaceId !== rt.currentWs.id)) return;
  /* 空间候选变化：重取标签、重绘分段与缺陷筛选/度量；详情编辑态跟随重渲染保留草稿 */
  syncCaseAttrOptions();
  renderCaseTypeSeg();
  renderStageSeg();
  /* 只在缺陷页签重绘：其他页签启动时的角标预取不应触发 renderDefects 把默认筛选写回记忆 */
  if(defects.length && tcMode === "defects") renderDefects();
  if(caseDetailId && caseDetailEditing && $("caseDetailView") && !$("caseDetailView").hidden) renderCaseDetail();
});
$("cModuleInherit").addEventListener("click", function(){
  if(!caseModuleInherited || !caseFormWritable()) return;
  if(setModuleValue(caseModuleInherited)){
    renderModuleTag();
    return;
  }
  loadFormModules(caseFormReqId, caseModuleInherited).then(renderModuleTag);
});
$("cModuleNew").addEventListener("click", function(){
  if(!caseFormWritable()) return;
  var sel = $("cModule");
  sel.value = "__new";
  sel.dispatchEvent(new Event("change", { bubbles: true }));
});
$("cDemandClear").addEventListener("click", function(){ chooseDemand(""); });
$("caseErrLinks").addEventListener("click", function(e){
  var b = e.target.closest("[data-case-err]");
  if(!b) return;
  var el = $(b.getAttribute("data-case-err"));
  if(!el) return;
  el.focus();
  if(el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "smooth" });
});
$("cDemandPicker").addEventListener("click", openDemandPicker);
$("cTaskSearch").addEventListener("input", function(){
  caseTaskQuery = this.value.trim();
  renderCaseTaskPicker();
});
$("cTaskList").addEventListener("change", function(e){
  var box = e.target.closest("[data-case-task]");
  if(!box) return;
  toggleCaseTask(box.getAttribute("data-case-task"), box.checked);
});
$("cTaskList").addEventListener("click", function(e){
  if(e.target.closest("[data-task-retry]")) loadCaseTaskOptions();
});
$("dlgCaseX").addEventListener("click", function(){ tryCloseCaseDialog(); });
/* 单行输入 Enter 提交；步骤 textarea 保持换行，CJK 组合输入不触发 */
$("dlgCase").addEventListener("keydown", function(e){
  if(e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
  if(!e.target || e.target.tagName !== "INPUT") return;
  if(e.target.type === "checkbox" || e.target.type === "file") return;
  if(e.target.id === "cTaskSearch") return;
  if($("caseEditBody").hidden) return;
  if(!caseFormWritable()) return;
  e.preventDefault();
  if(!caseSaving && !$("btnSaveCase").disabled) saveCase();
});
UI.setModalCloseGuard($("dlgCase"), function(){ tryCloseCaseDialog(); });
$("caseEditBack").addEventListener("click", function(){ tryCloseCaseDialog(); });
UI.setModalSubmit($("dlgCase"), function(){
  if($("caseEditBody").hidden) return;
  if(!caseSaving && !$("btnSaveCase").disabled) saveCase();
});
/* 阅读态 + 编辑态：页签、字段就地改、编辑、执行、关联跳转与标题都在同一个容器里委派 */
$("caseDetailView").addEventListener("click", function(e){
  /* 焦点移到本视图内其他控件时失焦收尾被延后到了这里：先收尾当前就地编辑，再执行按钮动作 */
  if(caseInlineEdit && !caseInlineEdit.committing){
    var box = $("caseDetailView");
    var ae = document.activeElement;
    var stillEditing = ae && box && box.contains(ae)
      && (ae.hasAttribute("data-case-block-edit") || ae.hasAttribute("data-case-step-edit"));
    if(!stillEditing) commitCaseInlineEdit(null);
  }
  var hint = e.target.closest("[data-case-hint]");
  if(hint){
    e.stopPropagation();
    if(!document.contains(hint)) hint = $("caseDetailView").querySelector('[data-case-hint="' + hint.getAttribute("data-case-hint") + '"]') || hint;
    openCaseHint(hint.getAttribute("data-case-hint"), hint);
    return;
  }
  var tab = e.target.closest("[data-case-tab]");
  if(tab){ caseDetailTab = tab.dataset.caseTab; caseInlineEdit = null; caseInlineNewStep = null; renderCaseDetail(); return; }
  var dictAdd = e.target.closest("[data-case-dict-add]");
  if(dictAdd && caseDetailEditing && caseDetailDraft){
    var dk = dictAdd.getAttribute("data-case-dict-add");
    promptAddOption(dk).then(function(name){
      if(!name || !caseDetailDraft) return;
      if(dk === "case_stage") caseDetailDraft.stage = name;
      else caseDetailDraft.caseType = name;
      rebuildCaseAttrLabels();
      syncCaseDraftDirty();
      renderCaseDetail();
    }).catch(function(){ /* 失败提示已在候选模块内给出 */ });
    return;
  }
  if(e.target.closest("[data-case-comment-send]")){ submitCaseComment(caseDetailId); return; }
  var cdel = e.target.closest("[data-case-comment-del]");
  if(cdel){ deleteCaseComment(cdel.getAttribute("data-case-comment-del")); return; }
  if(e.target.closest("[data-case-close]")){ tryCloseCaseDialog(); return; }
  if(e.target.closest("[data-case-edit]")){ startCaseDetailEdit(); return; }
  if(e.target.closest("[data-case-edit-cancel]")){ cancelCaseDetailEdit(); return; }
  if(e.target.closest("[data-case-edit-save]")){ saveCaseDetailDraft(); return; }
  if(e.target.closest("[data-case-run]")){ openRunDialog(caseDetailId, { queue: buildListRunQueue(caseDetailId) }); return; }
  var revAct = e.target.closest("[data-case-review]");
  if(revAct){
    var act = revAct.getAttribute("data-case-review");
    if(act === "submit") submitCaseReview(caseDetailId);
    else decideCaseReview(caseDetailId, act);
    return;
  }
  if(e.target.closest("[data-case-defect]")){
    var db = e.target.closest("[data-case-defect]");
    var dr = (caseDetailRuns || []).filter(function(r){ return r.id === db.getAttribute("data-case-defect"); })[0];
    openDefectDialog(caseDetailId, dr || null);
    return;
  }
  if(e.target.closest("[data-case-jump]")){
    var c0 = caseById(caseDetailId);
    if(c0 && c0.demandId) openDemandDetailById(c0.demandId);
    return;
  }
  var bug = e.target.closest("[data-case-bug]");
  if(bug){ openTaskById(bug.dataset.caseBug); return; }
  var task = e.target.closest("[data-case-task]");
  if(task){ openTaskById(task.dataset.caseTask); return; }
  var pri = e.target.closest("[data-case-pri]");
  if(pri && caseDetailDraft){
    caseDetailDraft.priority = pri.getAttribute("data-case-pri") || "";
    pri.parentNode.querySelectorAll("[data-case-pri]").forEach(function(b){
      b.setAttribute("aria-pressed", String(b === pri));
    });
    syncCaseDraftDirty();
    return;
  }
  var ctype = e.target.closest("[data-case-type]");
  if(ctype && caseDetailDraft){
    caseDetailDraft.caseType = ctype.getAttribute("data-case-type") || "";
    ctype.parentNode.querySelectorAll("[data-case-type]").forEach(function(b){
      b.setAttribute("aria-pressed", String(b === ctype));
    });
    syncCaseDraftDirty();
    return;
  }
  var cstage = e.target.closest("[data-case-stage]");
  if(cstage && caseDetailDraft){
    caseDetailDraft.stage = cstage.getAttribute("data-case-stage") || "";
    cstage.parentNode.querySelectorAll("[data-case-stage]").forEach(function(b){
      b.setAttribute("aria-pressed", String(b === cstage));
    });
    syncCaseDraftDirty();
    return;
  }
  var actEl = e.target.closest("[data-case-act]");
  if(actEl){
    var act = actEl.getAttribute("data-case-act");
    /* 取消未改的就地编辑会同步重绘，被点按钮可能已脱离文档；按动作+行号重新找锚点 */
    if(!document.contains(actEl)){
      var sel = '[data-case-act="' + act + '"]';
      var iAttr = actEl.getAttribute("data-i");
      if(iAttr !== null) sel += '[data-i="' + iAttr + '"]';
      var freshAct = $("caseDetailView").querySelector(sel);
      if(freshAct) actEl = freshAct;
    }
    var anchor = actEl;
    if(act === "edit-demand-clear"){
      if(!caseDetailDraft) return;
      var dtasks = (caseDetailDraft.tasks || []).length;
      function clearDemand(){
        caseDetailDraft.demandId = "";
        caseDetailDraft.demandTitle = "";
        caseDetailDraft.tasks = [];
        syncCaseDraftDirty();
        renderCaseDetail();
      }
      if(dtasks){
        UI.showConfirm({
          title: "取消关联需求",
          msg: "现有 " + dtasks + " 个验证工作项会一并移除；保存后生效。",
          okText: "取消关联",
          cancelText: "保留"
        }).then(function(ok){ if(ok) clearDemand(); });
      }else clearDemand();
      return;
    }
    if(act === "edit-task-remove"){
      if(!caseDetailDraft) return;
      var tid = actEl.getAttribute("data-task-id");
      caseDetailDraft.tasks = (caseDetailDraft.tasks || []).filter(function(t){ return t.taskId !== tid; });
      syncCaseDraftDirty();
      renderCaseDetail();
      return;
    }
    if(act === "priority" || act === "module" || act === "demand" || act === "tasks" || act === "sets"
      || act === "edit-demand"){
      if(act === "edit-demand") act = "demand";
      openCasePick(act, anchor);
      return;
    }
    if(act === "pre" || act === "testData"){ beginCaseBlockEdit(act); return; }
    if(act === "step"){ beginCaseStepEdit(Number(actEl.getAttribute("data-i")), actEl.getAttribute("data-k")); return; }
    if(act === "step-add"){ insertCaseStepRow(null); return; }
    if(act === "step-ins"){ insertCaseStepRow(Number(actEl.getAttribute("data-i"))); return; }
    if(act === "step-up" || act === "step-down" || act === "step-del"){
      var i = Number(actEl.getAttribute("data-i"));
      mutateCaseSteps(function(s){
        var tmp;
        if(act === "step-up" && i > 0){ tmp = s[i - 1]; s[i - 1] = s[i]; s[i] = tmp; }
        if(act === "step-down" && i < s.length - 1){ tmp = s[i + 1]; s[i + 1] = s[i]; s[i] = tmp; }
        if(act === "step-del") s.splice(i, 1);
      }, "步骤已更新");
      return;
    }
    if(act === "d-step-add"){
      if(caseDetailDraft.steps.length >= 30){ toast("步骤最多 30 条", "warn"); return; }
      caseDetailDraft.steps.push({ action: "", expected: "" });
      caseDraftFocusStep = caseDetailDraft.steps.length - 1;
      renderCaseDetail();
      return;
    }
    if(act === "d-step-ins" || act === "d-step-up" || act === "d-step-down" || act === "d-step-del"){
      var di = Number(actEl.getAttribute("data-i")), ds = caseDetailDraft.steps, tmp2;
      if(act === "d-step-ins"){
        if(ds.length >= 30){ toast("步骤最多 30 条", "warn"); return; }
        ds.splice(di + 1, 0, { action: "", expected: "" });
        caseDraftFocusStep = di + 1;
      }
      if(act === "d-step-up" && di > 0){ tmp2 = ds[di - 1]; ds[di - 1] = ds[di]; ds[di] = tmp2; }
      if(act === "d-step-down" && di < ds.length - 1){ tmp2 = ds[di + 1]; ds[di + 1] = ds[di]; ds[di] = tmp2; }
      if(act === "d-step-del") ds.splice(di, 1);
      renderCaseDetail();
      return;
    }
  }
  var title = e.target.closest("[data-case-title-edit]");
  if(title && !document.contains(title)) title = $("caseDetailView").querySelector("[data-case-title-edit]");
  if(title) startCaseTitleEdit(title);
});
$("caseDetailView").addEventListener("input", function(e){
  var t = e.target;
  if(t.id === "caseEditTitle" && caseDetailDraft){
    autoGrowCaseTitle(t);
    caseDetailDraft.title = t.value;
    syncCaseDraftDirty();
    return;
  }
  var dk = t.getAttribute("data-case-draft");
  if(dk && caseDetailDraft){
    caseDetailDraft[dk] = t.value;
    syncCaseDraftDirty();
    return;
  }
  if(t.hasAttribute("data-case-draft-tags") && caseDetailDraft){
    caseDetailDraft.tags = parseTagsInput(t.value);
    syncCaseDraftDirty();
    return;
  }
  var ds = t.getAttribute("data-case-draft-step");
  if(ds && caseDetailDraft){
    var row = caseDetailDraft.steps[Number(ds)];
    if(row) row[t.getAttribute("data-k")] = t.value;
    syncCaseDraftDirty();
    return;
  }
  if(t.hasAttribute("data-case-block-edit") || t.hasAttribute("data-case-step-edit")){
    if(caseInlineEdit) caseInlineEdit.text = t.value;
  }
});
$("caseDetailView").addEventListener("change", function(e){
  var t = e.target;
  if(t.getAttribute("data-case-draft") === "moduleId" && caseDetailDraft){
    caseDetailDraft.moduleId = t.value;
    caseDetailDraft.module = moduleNameById(caseDetailModules.list, t.value);
    syncCaseDraftDirty();
  }
});
$("caseDetailView").addEventListener("keydown", function(e){
  var t = e.target;
  if(t.id === "caseEditTitle"){
    if(e.key === "Enter"){ e.preventDefault(); t.blur(); }
    return;
  }
  if(t.hasAttribute("data-case-step-edit") || t.hasAttribute("data-case-block-edit")){
    if(e.key === "Enter" && (e.ctrlKey || e.metaKey)){ e.preventDefault(); commitCaseInlineEdit(t); }
    else if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); cancelCaseInlineEdit(); }
    return;
  }
  var ds = t.getAttribute && t.getAttribute("data-case-draft-step");
  if(ds !== null && e.key === "Enter" && (e.ctrlKey || e.metaKey)){
    e.preventDefault();
    if(caseDetailDraft){
      var at = Number(ds) + 1;
      caseDetailDraft.steps.splice(at, 0, { action: "", expected: "" });
      caseDraftFocusStep = at;
      renderCaseDetail();
    }
    return;
  }
  var el = t.closest("[data-case-title-edit]");
  if(t.tagName !== "BUTTON" && (e.key === "Enter" || e.key === " ")){
    var actBtn = t.closest && t.closest('[data-case-act][role="button"]');
    if(actBtn){ e.preventDefault(); actBtn.click(); return; }
  }
  if(!el) return;
  if(el.isContentEditable){
    if(e.key === "Enter"){ e.preventDefault(); el.blur(); }
    else if(e.key === "Escape"){
      e.preventDefault();
      e.stopPropagation();
      el.textContent = el.dataset.original || "";
      el.contentEditable = "false";
      el.blur();
    }
  } else if(e.key === "Enter" || e.key === " "){
    e.preventDefault();
    startCaseTitleEdit(el);
  }
});
$("caseDetailView").addEventListener("focusout", function(e){
  var t = e.target;
  if(t.hasAttribute("data-case-block-edit") || t.hasAttribute("data-case-step-edit")){
    if(!caseInlineEdit) return;
    /* 点本视图里的其他控件：不在失焦瞬间整块重绘，否则被点按钮先被移出 DOM，首次点击落空 */
    var box = $("caseDetailView");
    if(e.relatedTarget && box && box.contains(e.relatedTarget)) return;
    commitCaseInlineEdit(t);
    return;
  }
  var el = t.closest("[data-case-title-edit]");
  if(el && el.isContentEditable) commitCaseTitleEdit(el);
});

$("segCaseRun").addEventListener("click", function(e){
  var b = e.target.closest("[data-run-status]");
  if(!b || caseRunning || runSavedRun) return;
  runStatus = b.dataset.runStatus;
  syncRunSeg();
});
$("btnDoRun").addEventListener("click", function(){ doRun(false); });
if($("btnDoRunOnly")) $("btnDoRunOnly").addEventListener("click", function(){ doRun(false, true); });
if($("btnDoRunNext")) $("btnDoRunNext").addEventListener("click", function(){ doRun(true); });
/* 数字键 1–4 直接切换执行结果：拇指区快速记录，Enter 仍交给 Ctrl+Enter 提交 */
$("dlgCaseRun").addEventListener("keydown", function(e){
  if(caseRunning || runSavedRun) return;
  if(e.ctrlKey || e.metaKey || e.altKey) return;
  if(e.target.closest("input,textarea,select,[contenteditable]")) return;
  var map = { "1": "passed", "2": "failed", "3": "blocked", "4": "skipped" };
  var st = map[e.key];
  if(!st) return;
  e.preventDefault();
  runStatus = st;
  syncRunSeg();
});
$("runContext").addEventListener("click", function(e){
  var bug = e.target.closest("[data-run-bug]");
  if(bug){ openTaskById(bug.dataset.runBug); return; }
  var reset = e.target.closest("[data-run-step-reset]");
  if(reset){
    if(runStepState) runStepState.forEach(function(s){ s.status = "passed"; s.note = ""; });
    syncRunStepsUI();
    return;
  }
  var stepBtn = e.target.closest("[data-run-step]");
  if(stepBtn && runStepState){
    var i = +stepBtn.dataset.runStep;
    if(runStepState[i]){
      runStepState[i].status = stepBtn.dataset.runStepSt;
      if(runStepState[i].status !== "failed") runStepState[i].note = "";
      syncRunStepsUI();
    }
  }
});
/* 步骤备注输入即时收进状态：重渲染不丢已填内容 */
$("runContext").addEventListener("input", function(e){
  var noteEl = e.target.closest("[data-run-step-note]");
  if(noteEl && runStepState){
    var i = +noteEl.dataset.runStepNote;
    if(runStepState[i]) runStepState[i].note = noteEl.value;
  }
});
$("dlgCaseRunX").addEventListener("click", function(){ tryCloseRunDialog(); });
UI.setModalCloseGuard($("dlgCaseRun"), function(){ tryCloseRunDialog(); });
UI.setModalSubmit($("dlgCaseRun"), function(){ if(!caseRunning) doRun(); });

$("dlgPlanBatchRunX").addEventListener("click", function(){ if(!planRunBusy){ planBatchDraft = null; UI.closeModal($("dlgPlanBatchRun")); } });
$("btnPlanBatchCancel").addEventListener("click", function(){ if(!planRunBusy){ planBatchDraft = null; UI.closeModal($("dlgPlanBatchRun")); } });
$("btnPlanBatchConfirm").addEventListener("click", confirmPlanBatchRun);
UI.setModalCloseGuard($("dlgPlanBatchRun"), function(){ if(!planRunBusy){ planBatchDraft = null; UI.closeModal($("dlgPlanBatchRun")); } });
UI.setModalSubmit($("dlgPlanBatchRun"), confirmPlanBatchRun);
$("dlgPlanBatchResultX").addEventListener("click", closePlanBatchResult);
$("btnPlanBatchResultClose").addEventListener("click", closePlanBatchResult);
$("btnPlanBatchRetry").addEventListener("click", retryPlanBatchTechnical);
$("btnPlanBatchResultFailures").addEventListener("click", function(){
  var ctx = planBatchResultContext;
  closePlanBatchResult();
  if(ctx && ctx.planId) openPlanDetail(ctx.planId).then(function(){ openPlanFailureDrawer(); });
});
UI.setModalCloseGuard($("dlgPlanBatchResult"), closePlanBatchResult);
$("dlgRunSummaryX").addEventListener("click", closeRunSummary);
$("btnRunSummaryClose").addEventListener("click", closeRunSummary);
$("btnRunSummaryFailures").addEventListener("click", function(){
  var planId = runSummaryPlanId;
  closeRunSummary();
  if(planId) openPlanDetail(planId).then(function(){ openPlanFailureDrawer(); });
});
UI.setModalCloseGuard($("dlgRunSummary"), closeRunSummary);
$("dlgPlanFailuresX").addEventListener("click", closePlanFailureDrawer);
$("btnPlanFailureClose").addEventListener("click", closePlanFailureDrawer);
$("btnPlanFailureContinue").addEventListener("click", continuePlanUnexecuted);
$("btnPlanFailureAi").addEventListener("click", runPlanFailureTriage);
$("planFailureRequiredOnly").addEventListener("change", function(){
  planFailureRequiredOnly = this.checked;
  renderPlanFailures();
});
UI.setModalCloseGuard($("dlgPlanFailures"), closePlanFailureDrawer);
$("dlgPlanFailures").addEventListener("click", function(e){
  var b;
  if((b = e.target.closest("[data-plan-failure-filter]"))){
    planFailureFilter = b.dataset.planFailureFilter;
    renderPlanFailures();
    return;
  }
  if((b = e.target.closest("[data-plan-failure-run]"))){
    openRunDetailDialog(b.dataset.planFailureRun, b.dataset.planFailureRunId, planCaseTitle(b.dataset.planFailureRun), planDetail && planDetail.plan.id);
    return;
  }
  if((b = e.target.closest("[data-plan-failure-bug]"))){ openTaskById(b.dataset.planFailureBug); return; }
  if((b = e.target.closest("[data-plan-failure-defect]"))){
    defectPlanId = planDetail && planDetail.plan.id;
    openDefectDialog(b.dataset.planFailureDefect, { id: b.dataset.planFailureRunId });
    return;
  }
  if((b = e.target.closest("[data-plan-failure-to-failed]")) && planDetail){
    var planId = planDetail.plan.id;
    var caseId = b.dataset.planFailureToFailed;
    closePlanFailureDrawer();
    openRunDialog(caseId, {
      status: "failed", planId: planId,
      queue: (planDetail.cases || []).map(function(c){ return { id: c.caseId, done: !!c.result }; })
    });
  }
});

$("btnDoDefect").addEventListener("click", doDefect);
$("defectOwnerBtn").addEventListener("click", openDefectOwnerPicker);
$("defectOwnerRec").addEventListener("click", function(e){
  var btn = e.target.closest("[data-rec-act]");
  if(!btn || btn.disabled) return;
  var act = btn.getAttribute("data-rec-act");
  if(act === "expand"){ defectRec.expanded = true; renderDefectRec(); }
  else if(act === "collapse"){ defectRec.expanded = false; renderDefectRec(); }
  else if(act === "adopt"){ adoptDefectRec(btn.getAttribute("data-rec-id")); }
  else if(act === "keep"){ keepDefectRecPending(); }
  else if(act === "undo"){ undoDefectRec(); }
  else if(act === "restore"){ defectRec.ignored = false; renderDefectRec(); }
});
$("btnDefectAiDraft").addEventListener("click", draftDefectNote);
$("runDefectSeverity").addEventListener("change", function(){ $("fRunDefectSeverity").classList.remove("invalid"); });
$("defectSeverity").addEventListener("change", function(){ $("fDefectSeverity").classList.remove("invalid"); });
$("defectCarry").addEventListener("change", syncDefectCarryDim);
$("dlgCaseDefect").addEventListener("click", function(e){
  var open = e.target.closest("[data-att-open]");
  if(open){
    e.preventDefault();
    var att = defectEvidence.filter(function(a){ return a.id === open.dataset.attOpen; })[0];
    if(att) openAttachment(att, { canEdit: false });
    return;
  }
  var dl = e.target.closest("[data-att-download]");
  if(dl){
    e.preventDefault();
    window.open(attUrl(dl.dataset.attDownload), "_blank", "noopener");
  }
});
$("dlgCaseDefectX").addEventListener("click", function(){ tryCloseDefectDialog(); });
UI.setModalCloseGuard($("dlgCaseDefect"), function(){ tryCloseDefectDialog(); });
UI.setModalSubmit($("dlgCaseDefect"), function(){ if(!caseDefecting) doDefect(); });

/* 执行历史与失败证据 */
$("dlgCaseRunsX").addEventListener("click", function(){ closeRunsDialog(); });
UI.setModalCloseGuard($("dlgCaseRuns"), function(){ closeRunsDialog(); });
$("runsList").addEventListener("click", function(e){
  var open = e.target.closest("[data-run-att-open]");
  if(open){
    e.preventDefault();
    var att = findRunAtt(open.dataset.runAttOpen);
    /* 执行证据只读打开，避免从历史记录改写证据原文件 */
    if(att) openAttachment(att, { canEdit: false });
    return;
  }
  var dl = e.target.closest("[data-run-att-download]");
  if(dl){
    e.preventDefault();
    window.open(attUrl(dl.dataset.runAttDownload), "_blank", "noopener");
    return;
  }
  var del = e.target.closest("[data-run-att-del]");
  if(del){
    var caseId = runsCaseId;
    var caseTitle = runsCaseTitle;
    var detailRunId = runsDetailRunId;
    var detailPlanId = runsDetailPlanId;
    UI.showConfirm({ title: "删除证据", msg: "证据附件删除后不可恢复，确定删除？", okText: "删除证据" }).then(function(ok){
      if(!ok) return;
      del.disabled = true;
      API.del("/api/attachments/" + encodeURIComponent(del.dataset.runAttDel)).then(function(){
        toast("证据已删除", "fs");
        if(caseId && detailRunId) openRunDetailDialog(caseId, detailRunId, caseTitle, detailPlanId);
        else if(caseId) openRunsDialog(caseId, caseTitle);
        loadCasesKeepingScroll();
      }).catch(function(ex){ del.disabled = false; toast(ex.message || "删除失败", "bad"); });
    });
    return;
  }
  var diagnose = e.target.closest("[data-run-diagnose]");
  if(diagnose){
    var dcase = caseById(runsCaseId);
    var dtitle = (dcase && dcase.title) || runsCaseTitle || "这条用例";
    if(!readAiPref()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
    openAssistantLazy("用例「" + cut(dtitle, 40) + "」最近的执行失败了，请结合执行记录、逐步结果和失败证据帮我诊断原因。")
      .catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
    return;
  }
  var bug = e.target.closest("[data-run-bug]");
  if(bug){ openTaskById(bug.dataset.runBug); return; }
  var defect = e.target.closest("[data-run-defect]");
  if(defect){
    var run = (runsList || []).filter(function(r){ return r.id === defect.dataset.runDefect; })[0];
    if(run && runsCaseId){
      var caseId = runsCaseId;
      defectPlanId = runsDetailPlanId;
      closeRunsDialog();
      openDefectDialog(caseId, run);
    }
    return;
  }
});
$("runsList").addEventListener("change", function(e){
  var cmpSel = e.target.closest("[data-cmp-sel]");
  if(cmpSel){
    runCmpSel[+cmpSel.dataset.cmpSel] = cmpSel.value;
    renderRuns();
    return;
  }
  var inp = e.target.closest("[data-run-file]");
  if(!inp || !inp.files || !inp.files.length) return;
  var files = Array.prototype.slice.call(inp.files);
  inp.value = "";
  if(runsCaseId) uploadRunEvidence(runsCaseId, inp.dataset.runFile, files);
});

function loadCoverageTasks(demandId){
  if(!demandId) return;
  var seq = covLoadSeq;
  covTaskCache[demandId] = null;
  covDemandIndex[demandId] = null;
  renderCoverage();
  Promise.all([
    API.get("/api/test-cases/task-coverage", { demandId: demandId, offset: 0, limit: 100 }),
    API.get("/api/test-cases/coverage/cases", { demandId: demandId, offset: 0, limit: 100 })
  ]).then(function(rs){
    if(seq !== covLoadSeq) return;
    var tasksPage = rs[0] || {}, casesPage = rs[1] || {};
    var tasks = tasksPage.items || [];
    var cases = casesPage.items || [];
    covTaskCache[demandId] = tasks;
    covTaskMeta[demandId] = { total: Number(tasksPage.total) || tasks.length, loaded: tasks.length };
    covDemandIndex[demandId] = buildCoverageCaseIndex(cases);
    covCaseMeta[demandId] = { total: Number(casesPage.total) || cases.length, loaded: cases.length };
    if(tcMode === "coverage") renderCoverage();
  }).catch(function(){
    if(seq !== covLoadSeq) return;
    covTaskCache[demandId] = "error";
    if(tcMode === "coverage") renderCoverage();
  });
}
/* 覆盖矩阵 / 报告：需求行、失败行跳转 */
function covRowKeyActivate(e){
  if(e.key !== "Enter" && e.key !== " ") return;
  var row = e.target.closest("[data-cov-demand]");
  if(!row) return;
  e.preventDefault();
  row.click();
}
if($("tcCoverage")){
  $("tcCoverage").addEventListener("click", function(e){
    if(e.target.closest("[data-cov-more]")){ loadMoreCoverage(); return; }
    var toggle = e.target.closest("[data-cov-toggle]");
    if(toggle){
      e.stopPropagation();
      var id = toggle.dataset.covToggle;
      if(covExpanded[id]){ delete covExpanded[id]; renderCoverage(); return; }
      covExpanded[id] = true;
      if(!covTaskCache.hasOwnProperty(id)) loadCoverageTasks(id);
      else renderCoverage();
      return;
    }
    var retry = e.target.closest("[data-cov-retry]");
    if(retry){ e.stopPropagation(); loadCoverageTasks(retry.dataset.covRetry); return; }
    var aiBtn = e.target.closest("[data-cov-ai]");
    if(aiBtn){
      e.stopPropagation();
      openAiCaseSource(false, { source:"demand", demandId: aiBtn.dataset.covAi });
      return;
    }
    var gotoBtn = e.target.closest("[data-cov-goto]");
    if(gotoBtn){
      e.stopPropagation();
      var gotoReq = gotoBtn.dataset.covGoto || caseReqId;
      setTcMode("cases");
      if(gotoReq && (caseScopeAll || caseReqId !== gotoReq)) applyCaseProject(gotoReq);
      demandFilter = "__none";
      /* 先重绘筛选条再拉列表：否则条件已生效但界面上看不到「未指定主需求」 */
      render();
      loadCases();
      return;
    }
    var chip = e.target.closest("[data-cov-case]");
    if(chip){ e.stopPropagation(); openReportCase(chip.dataset.covCase); return; }
    if(e.target.closest("[data-cov-clear]")){
      covOnlyUncovered = false; covOnlyFailed = false; covSearch = "";
      syncCovCtl();
      reloadCoverage();
      return;
    }
    if(e.target.closest("[data-cov-help]")){ toast(COV_RULE, "info"); return; }
    var row = e.target.closest("[data-cov-demand]");
    if(row) openDemandDetailById(row.dataset.covDemand);
  });
  $("tcCoverage").addEventListener("keydown", covRowKeyActivate);
}
if($("tcCovCtl")){
  $("tcCovCtl").addEventListener("click", function(e){
    var b = e.target.closest("[data-cov-filter]");
    if(!b) return;
    if(b.dataset.covFilter === "uncovered") covOnlyUncovered = !covOnlyUncovered;
    else covOnlyFailed = !covOnlyFailed;
    syncCovCtl();
    reloadCoverage();
  });
  if($("tcCovSearch")){
    $("tcCovSearch").addEventListener("input", function(){
      covSearch = this.value || "";
      if(covSearchTimer) clearTimeout(covSearchTimer);
      covSearchTimer = setTimeout(function(){
        covSearchTimer = 0;
        reloadCoverage();
      }, 250);
    });
  }
}
/* 测试报告：导出 / 打印 / 跳转 */
if($("tcReport")){
  $("tcReport").addEventListener("click", function(e){
    var navLink = e.target.closest("[data-rep-nav]");
    if(navLink){
      e.preventDefault();
      var target = $(navLink.dataset.repNav);
      if(target) target.scrollIntoView({ block:"start", behavior:"smooth" });
      return;
    }
    if(e.target.closest("[data-tc-report-csv]")){ exportTestReport(); return; }
    if(e.target.closest("[data-tc-report-doc]")){ exportTestReportDoc(); return; }
    if(e.target.closest("[data-rep-cov-more]")){ loadMoreReportCoverage(); return; }
    if(e.target.closest("[data-tc-report-print]")){ printTestReport(); return; }
    if(e.target.closest("[data-tc-report-brief]")){ openReportBrief(); return; }
    var reportPlanBtn = e.target.closest("[data-tc-report-plan]");
    if(reportPlanBtn){ openReportPlanPicker(reportPlanBtn); return; }
    var evPlan = e.target.closest("[data-rep-evidence-plan]");
    if(evPlan){ openPlanFromReport(evPlan.dataset.repEvidencePlan); return; }
    var kpiCard = e.target.closest("[data-rep-kpi-drill]");
    if(kpiCard){ openRepDrill(kpiCard.dataset.repKpiDrill); return; }
    var guidePlan = e.target.closest("[data-rep-guide-plan]");
    if(guidePlan){
      /* 范围内只有单个可维护项目时直接开计划向导，否则回计划页补前置 */
      var rids = reportReqIds();
      if(rids.length === 1 && canManageTestPlan(rids[0])) startPlanWizard(rids[0]);
      else setTcMode("plans");
      return;
    }
    var guideGo = e.target.closest("[data-rep-guide-go]");
    if(guideGo){ setTcMode(guideGo.dataset.repGuideGo); return; }
    if(e.target.closest("[data-rs-drill-export]")){ exportRunDrillCsv(); return; }
    if(e.target.closest("[data-rs-drill-close]")){ closeRunDrill(); return; }
    var drillCase = e.target.closest("[data-rs-drill-case]");
    if(drillCase){ openRunsDialog(drillCase.dataset.rsDrillCase, drillCase.dataset.rsDrillTitle || ""); return; }
    var drillBug = e.target.closest("[data-rs-drill-bug]");
    if(drillBug){ openTaskById(drillBug.dataset.rsDrillBug); return; }
    var drillRow = e.target.closest("[data-rs-drill]");
    if(drillRow){
      openRunDrill(drillRow.dataset.rsDrill, drillRow.dataset.rsKey, drillRow.dataset.rsLabel,
        parseInt(drillRow.dataset.rsTotal, 10) || 0, drillRow);
      return;
    }
    var covRow = e.target.closest("[data-cov-demand]");
    if(covRow){ openDemandDetailById(covRow.dataset.covDemand); return; }
    var caseBtn = e.target.closest("[data-report-case]");
    if(caseBtn){ openReportCase(caseBtn.dataset.reportCase); return; }
    var hit = null;
    var runs = e.target.closest("[data-report-runs]");
    var bug = e.target.closest("[data-report-bug]");
    var defect = e.target.closest("[data-report-defect]");
    var id = runs ? runs.dataset.reportRuns : (bug ? bug.dataset.reportBug : (defect ? defect.dataset.reportDefect : ""));
    if(id){
      hit = reportCaseById(id);
    }
    if(defect){ openDefectDialog(id); return; }
    if(runs){ openRunsDialog(id, hit ? hit.title : ""); return; }
    if(bug){
      if(hit && hit.latestBugTaskId) openTaskById(hit.latestBugTaskId);
      else toast("未找到关联缺陷，可能已被删除", "warn");
    }
  });
  $("tcReport").addEventListener("keydown", covRowKeyActivate);
  $("tcReport").addEventListener("keydown", function(e){
    if(e.key !== "Enter" && e.key !== " ") return;
    var kpi = e.target.closest("[data-rep-kpi-drill]");
    if(kpi){ e.preventDefault(); kpi.click(); return; }
    var row = e.target.closest("[data-rs-drill]");
    if(!row) return;
    e.preventDefault();
    row.click();
  });
}
/* 报告 KPI 下钻弹层：结果 chip 切换 + 行内继续开用例 / 执行历史 / 缺陷 / 需求 */
if($("dlgRepDrill")){
  $("dlgRepDrillX").addEventListener("click", function(){ closeRepDrill(); });
  $("dlgRepDrill").addEventListener("click", function(e){
    var chip = e.target.closest("[data-rep-drill-chip]");
    if(chip){ switchRepDrillFilter(chip.dataset.repDrillChip); return; }
    var caseBtn = e.target.closest("[data-report-case]");
    if(caseBtn){ openReportCase(caseBtn.dataset.reportCase, repDrillCaseById(caseBtn.dataset.reportCase)); return; }
    var runs = e.target.closest("[data-report-runs]");
    if(runs){
      var rc = repDrillCaseById(runs.dataset.reportRuns);
      openRunsDialog(runs.dataset.reportRuns, rc ? rc.title : "");
      return;
    }
    var bug = e.target.closest("[data-report-bug]");
    if(bug){
      var bc = repDrillCaseById(bug.dataset.reportBug);
      if(bc && bc.latestBugTaskId) openTaskById(bc.latestBugTaskId);
      else toast("未找到关联缺陷，可能已被删除", "warn");
      return;
    }
    var defect = e.target.closest("[data-report-defect]");
    if(defect){ openDefectDialog(defect.dataset.reportDefect); return; }
    var covRow = e.target.closest("[data-cov-demand]");
    if(covRow){ openDemandDetailById(covRow.dataset.covDemand); return; }
  });
  $("dlgRepDrill").addEventListener("keydown", covRowKeyActivate);
}

/* 弹窗开着时切视图：先处理未保存内容，确认后再继续跳转 */
window.addEventListener("ds:before-route", function(e){
  var openId = null;
  ["dlgCase", "dlgCaseRun", "dlgCaseDefect", "dlgCaseRuns"].forEach(function(id){
    var d = $(id);
    if(d && d.classList.contains("open")) openId = id;
  });
  if(!openId) return;
  e.preventDefault();
  var to = e.detail && e.detail.to;
  function after(){
    if(to) window.dispatchEvent(new CustomEvent("ds:route-go", { detail: { view: to } }));
  }
  if(openId === "dlgCase") tryCloseCaseDialog(after);
  else if(openId === "dlgCaseRun") tryCloseRunDialog(after);
  else if(openId === "dlgCaseRuns"){ closeRunsDialog(); after(); }
  else tryCloseDefectDialog(after);
});

/* 从需求详情读数带「测试用例」跳入：定位到该项目的覆盖矩阵，并展开目标需求 */
function openDemandCoverage(reqId, demandId){
  if(!reqId){ toast("该需求未关联项目，无法查看用例覆盖", "warn"); return; }
  caseReqId = reqId;
  caseScopeAll = false;
  caseScopeValue = { all:false, sets:[], projects:[reqId] };
  caseAllProj = "";
  caseAllSet = "";
  covPendingExpand = demandId || null;
  tcMode = "coverage";
  syncReqSel();
  syncModeUI();
  if(document.body.dataset.view === "testcases") loadCoverage();
  else showView("testcases");
}

function openCaseInProject(reqId, id, tab){
  /* 从全局搜索跳进来时，cases 可能还是「全部项目」的分组平铺结果；
     先切回单项目并强制重载，避免弹窗背后的列表与项目下拉对不上 */
  var wasAll = caseScopeAll;
  if(reqId) caseReqId = reqId;
  caseScopeAll = false;
  caseScopeValue = { all:false, sets:[], projects:reqId ? [reqId] : (caseReqId ? [caseReqId] : []) };
  caseAllProj = "";
  caseAllSet = "";
  /* 从全部项目跳进某个项目：执行结果计数要按目标项目重取，别挂着上一个项目的数 */
  stats = null;
  syncReqSel();
  syncModeUI();
  function openHit(){
    openCaseDetail(id);
    if(tab){ caseDetailTab = tab; renderCaseDetail(); }
  }
  var hit = wasAll ? null : caseById(id);
  if(hit){ openHit(); return Promise.resolve(true); }
  /* 刚切到本视图时首屏加载可能正在进行，会让本次拉取因 seq 变化被丢弃；
     等一拍再补一次，避免「刚跳过来就说用例不存在」 */
  function attempt(tries){
    return loadCases().then(function(){
      if(caseById(id)){ openHit(); return true; }
      if(tries <= 0){ toast("用例不存在或无权查看", "warn"); return false; }
      return new Promise(function(r){ setTimeout(r, 150); }).then(function(){ return attempt(tries - 1); });
    });
  }
  return attempt(2);
}

function setTcProject(reqId){
  if(!reqId) return;
  if(reqId !== caseReqId){
    caseSetsReq = null;
    caseSets = [];
    caseSetsError = "";
    caseDirQuery = "";
    caseDirOpen = {};
    moduleFilter = "all";
    demandFilter = "all";
    setFilter = "all";
    /* 版本筛选与项目绑定：换项目就失效，避免下个项目误筛 */
    planVersion = "";
    planVersionName = "";
    planVersionAllKey = "";
    /* 换项目才清计数：同一项目从「全部项目」进入时，收窄期间取的统计可直接沿用 */
    stats = null;
  }
  caseAllProj = "";
  caseAllSet = "";
  caseReqId = reqId;
  caseScopeAll = false;
  caseScopeValue = { all:false, sets:[], projects:[reqId] };
  if(tcMode === "defects"){
    defReqId = reqId;
    defScopeValue = { all:false, sets:[], projects:[reqId] };
  }
  syncReqSel();
  syncModeUI();
  if(document.body.dataset.view === "testcases"){
    if(tcMode === "plans") loadPlans();
    else if(tcMode === "coverage") loadCoverage();
    else if(tcMode === "report") loadTestReport();
    else if(tcMode === "defects") loadDefects();
    else { render(); loadCases(); }
  }
}

/* 版本发布准备：带着项目与版本落到缺陷列表，只看未关闭；已有范围不变时不重复重置 */
function openDefectsForVersion(reqId, versionId){
  defVersion = versionId || "all";
  defStatus = "open";
  if(reqId){
    defReqId = reqId;
    defScopeValue = { all:false, sets:[], projects:[reqId] };
  }
  if(reqId && reqId !== caseReqId) setTcProject(reqId);
  if(tcMode === "defects" && document.body.dataset.view === "testcases") loadDefects();
  else setTcMode("defects");
}

/* 交付报告「打开原始记录」跳到指定计划：先记下待打开 id，列表加载完再落详情，避免被 loadPlans 清掉 */
function openPlanInProject(reqId, planId){
  planPendingOpen = planId || null;
  setTcProject(reqId);
  setTcMode("plans");
}

/* 助手上下文：当前打开着的用例详情 / 测试计划详情；只作线索，服务端会再校验可见性 */
function aiContext(){
  var out = {};
  var dc = caseDetailId ? caseById(caseDetailId) : null;
  if(dc){
    out.caseId = dc.id;
    if(dc.reqId) out.projectId = dc.reqId;
  }
  /* 执行历史 / 执行记录弹窗：把当前用例带给诊断，避免只靠标题关键词检索 */
  if(runsCaseId){
    out.caseId = runsCaseId;
    var rc = caseById(runsCaseId);
    if(rc && rc.reqId) out.projectId = rc.reqId;
    if(runsDetailPlanId && !out.testPlanId) out.testPlanId = runsDetailPlanId;
  }
  if(planDetail && planDetail.plan && planDetail.plan.id){
    out.testPlanId = planDetail.plan.id;
    if(!out.projectId && planDetail.plan.reqId) out.projectId = planDetail.plan.reqId;
  }
  /* 全部项目概览下 caseReqId 可能是上一次进入项目留下的：统一取当前生效范围，
     没收窄到项目就不带 projectId，由助手引导先选项目 */
  if(!out.projectId){
    var eff = caseAllEffectiveReq();
    if(eff) out.projectId = eff;
  }
  out.subView = tcMode;
  /* 用例清单 / 覆盖率：把当前筛选摘要带给助手，问「这批用例缺什么」能落到当前范围 */
  if((tcMode === "cases" || tcMode === "coverage") && !out.caseId && !out.testPlanId){
    var scope = caseScopeAll
      ? (caseAllProj ? "全部项目 · 收窄到 " + reqNameOf(caseAllProj) : "全部项目")
      : (caseReqId ? "项目 " + reqNameOf(caseReqId) : "全部项目");
    out.filters = scope + " · " + filterSummaryText(caseFilterQuery())
      + (caseTotal ? " · 共 " + caseTotal + " 条" : "");
  }
  /* 缺陷页：分诊问的是「我现在看的这一批」，把范围与筛选口径一并带给助手 */
  if(tcMode === "defects"){
    var dparts = [defectScopeName()];
    dparts.push(defStatus === "open" ? "状态 未关闭"
      : (defStatus === "all" ? "状态 全部" : "状态 " + ((DEFECT_STATUSES[defStatus] || {}).label || defStatus)));
    if(defSeverity !== "all") dparts.push("严重度 " + (SEVERITY_LABELS[defSeverity] || defSeverity));
    if(defPriority !== "all" && defPriority !== "__none") dparts.push("优先级 " + defPriority);
    if(defSearch) dparts.push("搜索「" + String(defSearch).slice(0, 20) + "」");
    if(defects.length) dparts.push("范围共 " + defects.length + " 条缺陷");
    out.filters = dparts.join(" · ");
  }
  return out;
}

export { aiContext, currentTcMode, enterTestCasesView, openCaseCreateForDemand, openCaseInProject, openDefectsForVersion, openDemandCoverage, openPlanDetail, openPlanInProject, openVersionCaseImport, reloadCurrentTestCases, setTcMode, setTcProject, aiStartCaseSteps, aiStartCaseAudit, aiStartPlanAudit };
