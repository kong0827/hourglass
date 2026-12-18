/* views/version · 版本详情子页（#/version?id=&reqId=&tab=）
   从版本卡的版本名 / 「版本详情」按钮，或跨项目「全部版本」表的版本名跳转进来，
   一屏看单个版本的范围、投入与发布事实；hash 带全部位置信息，可分享、可后退。
   范围口径与版本卡完全一致：绑定的工作项 + 首版上线前未绑版本的折算，折算项在行内标注。
   写操作不在此重写：统一借版本页的弹窗（同一份校验、留痕与 CAS），见 phase.js 的 openVersionTool。 */

import { API } from "../core/api.js";
import { attachmentAccept } from "../core/app-limits.js";
import { ensureAssistant, readAiPref } from "../core/ai-entry.js";
import { openAttPreview, previewable, kindOf, localPreviewable } from "../core/att-preview.js";
import { bindFileDrop, uploadAttachment, openAttachment, downloadUrl, thumbUrl, fmtSize, validateFiles, reportRejected } from "../core/attach-kit.js";
import { searchInput, searchWrap } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { reloadFilteredViews } from "../core/filters-ui.js";
import { updateBrand } from "../core/filters.js";
import { activeView, setReturnOrigin, showProjectCockpit, showView } from "../core/router.js";
import { copyDeepLink, deepLinkBase, deepLinkHash } from "../core/deep-link.js";
import { canEditReq, canFileDefect, canManageProject, canManageTestPlan, canTestProject, dueState, reqNameById, rt, state } from "../core/state.js";
import { openImportDialog } from "../core/import-wizard.js";
import { createMentionPicker } from "../core/mention-picker.js";
import { openReminderModal, offerReminderSuggestion } from "../core/reminders.js";
import { openTaskById } from "../core/task-actions.js";
import { openTaskDrawer } from "../core/task-drawer.js";
import "../core/selection-remind.js";
import { UI, esc, toast } from "../core/ui.js";
import { bindRetry } from "../core/utils.js";
import { loadView } from "../core/view-loader.js";
import { caliberMarkHTML, initCaliberHelp, registerHelp } from "../lib/caliber-help.js";
import { blockingDefectChipsHTML, blockingDefectTotal } from "../lib/blocking-defects.js";
import { openMilestoneDetail } from "../lib/milestone-ui.js";
import { summarizeStages } from "../lib/stage-hours.js";
import { stagePanelHTML, stageDrillRows, openStageDrill } from "../lib/stage-panel.js";
import {
  avatarHTML, colName, dayKey, demandNoText, docTypeName, fmtMinutesShort, fmtReleaseTime, fmtTs, itemNoText, priName,
  releaseEnvironmentName, releasePlanNoText, releaseNoText, releaseSnapshotBodyHTML, taskPublicationHTML, taskVersionIds, typeBadgeHTML,
  VERSION_STATUS_META, PLAN_STATUS_META, planStatusTone
} from "../lib/format.js";
import { gitEnabled, openBranchById } from "./branches.js";
import { ensureCss } from "../core/view-css.js";

registerHelp({
  "version.actual": {
    title:"已投入工时",
    rows:[
      ["包含什么", "版本当前绑定工作项的全部已结束计时 + 手工补记，未完成的工作项也计入。", "ok"],
      ["范围", "与上方「版本工作项」同源，含首版上线前自动归入的折算项；其他版本或未绑定工作项不计。", "info"]
    ]
  },
  "version.estimate": {
    title:"预估工时",
    rows:[
      ["怎么算", "全部绑定工作项的预估相加，已完成与未完成都算；没填预估的按 0 计。", "ok"],
      ["别拿它算剩余", "它是总量，不扣已投入，也不区分完成状态；看剩余请用「剩余预估」。", "info"]
    ]
  },
  "version.remaining": {
    title:"剩余预估",
    rows:[
      ["怎么算", "只累加未完成工作项的预估原值，已完成工作项不参与。", "ok"],
      ["不扣已投入", "数字不会减去已发生的计时，已超预估的未完成项也不归零；它是「未完成项还挂着多少预估」，不是「还要再干多久」。", "warn"],
      ["没填预估", "未完成但没填预估的工作项按 0 计，所以可能低估实际剩余。", "mute"]
    ]
  },
  "version.variance": {
    title:"整体偏差",
    rows:[
      ["怎么算", "（已完成工作项的实际 − 其预估）÷ 这些工作项的预估；±15% 内视为准确。", "ok"],
      ["只算已完成", "未完成工作项不参与；已完成但没填预估的工作项也不参与。", "info"],
      ["别和总数相减", "不能拿卡片的「已投入工时 − 预估工时」直接算这个百分比，两者范围不同。", "warn"]
    ]
  },
  "version.onTime": {
    title:"准时完成率",
    rows:[
      ["分母", "已完成工作项里填了截止日期的那些。", "ok"],
      ["按时", "完成时间不晚于截止日期（含当天）即算按时。", "info"],
      ["不参与", "没填截止日期或还没完成的工作项不计入分母。", "mute"],
      ["边界", "「完成」指工作项流转到完成列，不等于该版本实际发布。", "warn"]
    ]
  },
  "version.avgTask": {
    title:"工作项均耗时",
    rows:[
      ["怎么算", "已完成工作项自身的实际工时合计 ÷ 已完成工作项数。", "ok"],
      ["只算已完成", "未完成工作项不参与分子，也不进分母；没有完成项时显示 —。", "info"],
      ["不是总工时", "它回答「平均做一项花了多久」，不能拿它乘项数去反推版本总投入。", "warn"]
    ]
  },
  "version.commit.scope": {
    title:"冻结范围",
    rows:[
      ["怎么来", "开始开发时把当时绑定的工作项数与预估快照下来，之后一直以这份快照为准。", "ok"],
      ["不回写", "工作项后来改了预估、换算或移动，都不会改这里；它回答「当初承诺了多少」。", "info"]
    ]
  },
  "version.commit.done": {
    title:"基线完成",
    rows:[
      ["怎么算", "基线内、当前仍绑定且已流转到完成列的工作项 ÷ 冻结范围。", "ok"],
      ["分母含移出", "分母是冻结时的全部项，后来移出的仍在分母里，分子却不再有它，所以完成率可能到不了 100%。", "warn"],
      ["新增不算", "启动后新增的工作项既不进分母、也不算进这里的完成数。", "mute"]
    ]
  },
  "version.commit.added": {
    title:"启动后新增",
    rows:[
      ["怎么算", "当前绑定、但基线快照里没有的工作项数；预估取当前值。", "ok"],
      ["影响", "新增会抬高上方「预估工时」和「已投入」，但不改基线完成率的分母。", "info"]
    ]
  },
  "version.commit.removed": {
    title:"基线移出",
    rows:[
      ["怎么算", "基线里有、现在已不再绑定到该版本的工作项数。", "ok"],
      ["预估取值", "显示的是冻结时的预估快照，不是这些工作项现在的预估。", "info"],
      ["影响", "移出项仍占基线分母，但不再计入完成数，属于范围收缩。", "warn"]
    ]
  }
});
initCaliberHelp();

/* 11-27 原型：详情默认落「概览」，回答「这个版本处在哪一步、还缺什么」；
   页签＝概览 / 工作项 / 需求 / 文档 / 测试 / 发布 / 交付报告。操作记录不再占页签位（动态并入概览最近动态），
   评论并入概览底部，不再单独占页签；旧深链 tab=log / tab=comments 都回落到概览；
   工时构成等深页仍由 tab=overview 直达 */
var TABS = [
  { key:"home", label:"概览" },
  { key:"scope", label:"工作项" },
  { key:"demands", label:"需求" },
  { key:"docs", label:"文档" },
  { key:"test", label:"测试" },
  { key:"releases", label:"发布" }
];
var TAB_KEYS = ["overview", "log"].concat(TABS.map(function(t){ return t.key; }));
var DEFAULT_TAB = "home";
var SORTS = [["default","风险优先"],["actual","实际工时"],["estimate","预估工时"],["due","截止日期"],["title","标题"]];
var SORT_KEYS = SORTS.map(function(s){ return s[0]; });
var VERSION_SORT_DEFAULT_DIR = { "default":"asc", actual:"desc", estimate:"desc", due:"asc", title:"asc" };
function vdSortDir(f){
  if(f.sortDir === "asc" || f.sortDir === "desc") return f.sortDir;
  return VERSION_SORT_DEFAULT_DIR[f.sort] || "asc";
}
var STATUS_FILTERS = [["","全部状态"],["done","已完成"],["moving","进行中"],["idle","未开始"],["open","未完成"],["over","已逾期"],["pre","上线前归入"]];
var TYPE_FILTERS = [["","全部类型"],["story","需求"],["task","任务"],["bug","缺陷"],["epic","史诗"]];
var PUB_FILTERS = [["","全部发布状态"],["published","已发布"],["unpublished","未发布"]];
var NONE = "__none__";
/* 版本详情的 AI 快捷入口：按页签给最相关的一两条，点击直接把意图交给助手；
   写操作仍走助手草稿确认，不在页面上直接落库；查询类按当前版本口径取数 */
var VERSION_AI_QUICK = {
  attachDemands:{ label:"关联工作项的需求", prompt:"把本版本工作项对应的需求关联到这个版本", write:true },
  attachTasks:{ label:"补进需求的工作项", prompt:"把本版本需求下的工作项补进版本范围", write:true },
  attachCases:{ label:"带入关联用例", prompt:"把本版本工作项关联的用例带入测试计划", write:true },
  attachDocs:{ label:"补齐版本文档", prompt:"把本版本覆盖项目里的技术方案、上线清单等交付文档挂到本版本", write:true },
  progressRisk:{ label:"进度与风险", prompt:"这个版本进度和风险怎么样？" },
  demandGaps:{ label:"需求还缺什么", prompt:"这个版本的需求还缺什么？" },
  docGaps:{ label:"文档还缺什么", prompt:"这个版本还缺哪些交付文档？" },
  testCoverage:{ label:"测试覆盖怎么样", prompt:"这个版本的测试覆盖怎么样？" },
  releaseCheck:{ label:"发布还缺什么", prompt:"这个版本发布还缺什么？" }
};
var VERSION_AI_QUICK_TABS = {
  home:["attachDemands","attachTasks","progressRisk","releaseCheck"],
  scope:["attachTasks","attachDemands"],
  demands:["attachDemands","attachTasks","demandGaps"],
  docs:["attachDocs","docGaps"],
  test:["attachCases","testCoverage","releaseCheck"],
  releases:["releaseCheck"],
  overview:["releaseCheck"],
  log:["releaseCheck"]
};
function openVersionAssistant(prompt, opts, checkBusy){
  ensureAssistant().then(function(m){
    if(!m.isAssistantEnabled || !m.isAssistantEnabled()){
      toast("问沙漏已在个人设置中关闭", "warn");
      return;
    }
    if(checkBusy && m.isAssistantBusy && m.isAssistantBusy()){
      toast("助手正在回答，等这一轮结束后再继续", "warn");
      return;
    }
    m.openAssistantWith(prompt || "", opts || {});
    if(m.focusAssistantInput) m.focusAssistantInput();
  }).catch(function(){ toast("问沙漏暂时不可用，请稍后重试", "bad"); });
}
function aiQuickHTML(){
  if(!st.id || !readAiPref()) return "";
  var canWrite = writable() && !readOnly();
  var chips = (VERSION_AI_QUICK_TABS[st.tab] || []).map(function(k){
    var q = VERSION_AI_QUICK[k];
    if(!q || (q.write && !canWrite)) return "";
    /* 写操作在页签内容里原位展开；查询类仍交给助手右栏，避免把回答挤进表格 */
    var attr = q.write
      ? ' data-vd-ai-inline="' + k + '"'
      : ' data-vd-ai-quick="' + esc(q.prompt) + '"';
    var active = q.write && aiInline && aiInline.kind === k
      && aiInline.tab === st.tab && !aiInline.done;
    return '<button class="vd-ai-chip' + (active ? " on" : "") + '" type="button"' + attr
      + ' aria-expanded="' + (active ? "true" : "false") + '"'
      + ' title="' + esc(q.prompt) + '">' + esc(q.label) + '</button>';
  }).join("");
  return '<div class="vd-ai-quick" role="group" aria-label="AI 快捷操作">'
    + '<span class="vd-ai-quick-label">' + icon("ai", 12) + ' AI</span>' + chips + '</div>';
}

/* ==================== 页内 AI 写操作卡 ====================
   关联需求 / 补进工作项 / 带入用例 三条聚合写操作不再打开右侧抽屉：
   在当前页签顶部原位列出候选，逐条确认后应用。草稿仍由服务端按当前版本生成，
   应用仍走助手确认接口（同一份权限校验与留痕），只是确认界面从抽屉搬到页内。 */
var aiInline = null;
var AI_INLINE_META = {
  attachDemands:{ tab:"demands", title:"AI 关联需求", sug:"建议关联", noun:"需求", goto:"查看需求" },
  attachTasks:{ tab:"scope", title:"AI 补进工作项", sug:"建议补进", noun:"工作项", goto:"查看工作项" },
  attachCases:{ tab:"test", title:"AI 带入用例", sug:"建议带入", noun:"测试计划", goto:"查看测试" },
  attachDocs:{ tab:"docs", title:"AI 补齐文档", sug:"建议挂载", noun:"文档", goto:"查看文档" }
};
function inlineMeta(kind){ return AI_INLINE_META[kind] || null; }
function inlineNeed(kind){
  return kind === "attachDemands" ? "attachDemandIds"
    : kind === "attachTasks" ? "attachTaskIds"
    : kind === "attachDocs" ? "attachDocIds" : "attachPlanIds";
}
function inlineRows(kind, d){
  if(kind === "attachDemands"){
    var ids = d.attachDemandIds || [], titles = d.attachDemandTitles || [];
    var statuses = d.attachDemandStatuses || [], actions = d.attachDemandActions || [];
    return ids.map(function(id, i){
      var meta = demandHit(id) || {};
      return {
        id:id, title:titles[i] || id, status:statuses[i] || "",
        action:actions[i] === "plan" ? "plan" : "candidate",
        no:demandNoText(meta.demandNo) || "",
        reviewer:meta.reviewerName || "",
        priority:meta.priority || ""
      };
    });
  }
  if(kind === "attachTasks"){
    var tids = d.attachTaskIds || [], ttitles = d.attachTaskTitles || [];
    return tids.map(function(id, i){
      return { id:id, title:ttitles[i] || id, action:"add" };
    });
  }
  if(kind === "attachDocs"){
    var dids = d.attachDocIds || [], dtitles = d.attachDocTitles || [];
    var types = d.attachDocTypes || [], projects = d.attachDocProjects || [];
    return dids.map(function(id, i){
      return { id:id, title:dtitles[i] || id, action:"add",
        type:types[i] || "", project:projects[i] || "" };
    });
  }
  var pids = d.attachPlanIds || [], ptitles = d.attachPlanTitles || [];
  var counts = d.attachPlanCaseCounts || [], caseLists = d.attachPlanCaseTitles || [];
  return pids.map(function(id, i){
    return { id:id, title:ptitles[i] || id, action:"add",
      count:typeof counts[i] === "number" ? counts[i] : null,
      cases:Array.isArray(caseLists[i]) ? caseLists[i] : [] };
  });
}
function inlineSkipped(kind, d){
  if(!d) return [];
  if(kind === "attachDemands") return d.attachDemandSkipped || [];
  if(kind === "attachTasks") return d.attachTaskSkipped || [];
  if(kind === "attachDocs") return d.attachDocSkipped || [];
  return d.attachPlanSkipped || [];
}
function inlineSelectedRows(){
  if(!aiInline) return [];
  return aiInline.rows.filter(function(r){ return !!aiInline.selected[r.id]; });
}
function inlineCountText(){
  if(!aiInline) return "";
  var sel = inlineSelectedRows(), total = aiInline.rows.length;
  if(aiInline.kind === "attachDemands"){
    var plan = sel.filter(function(r){ return r.action === "plan"; }).length;
    var cand = sel.length - plan;
    var parts = [];
    if(plan) parts.push("<b>" + plan + "</b> 条转排期");
    if(cand) parts.push("<b>" + cand + "</b> 条转候选");
    return "已选 <b>" + sel.length + "</b> / " + total + " 条" + (parts.length ? " · 将 " + parts.join("、") : "");
  }
  if(aiInline.kind === "attachTasks"){
    return "已选 <b>" + sel.length + "</b> / " + total + " 个工作项";
  }
  if(aiInline.kind === "attachDocs"){
    return "已选 <b>" + sel.length + "</b> / " + total + " 篇文档";
  }
  var cases = sel.reduce(function(n, r){ return n + (r.count || 0); }, 0);
  return "已选 <b>" + sel.length + "</b> / " + total + " 个计划" + (cases ? " · 将新增 <b>" + cases + "</b> 条用例" : "");
}
function inlineActionHTML(r){
  if(aiInline.kind === "attachDemands"){
    return (r.action === "plan"
      ? '<span class="tag tag-success">已通过</span>'
      : '<span class="tag tag-warning">待评审</span>')
      + '<span class="vd-aicard-arrow">→</span><b>'
      + (r.action === "plan" ? "排期到本版本" : "列入版本候选") + '</b>';
  }
  if(aiInline.kind === "attachTasks"){
    return '<span class="tag tag-info">补进版本范围</span>';
  }
  if(aiInline.kind === "attachDocs"){
    return '<span class="tag tag-info">挂到本版本</span>';
  }
  if(r.count && r.cases.length){
    var open = !!(aiInline.expanded && aiInline.expanded[r.id]);
    return '<button class="vd-aicard-count' + (open ? " on" : "") + '" type="button"'
      + ' data-vd-ai-cases="' + esc(r.id) + '" aria-expanded="' + (open ? "true" : "false") + '"'
      + ' title="展开查看将新增的用例">新增 ' + r.count + ' 条' + icon("caretDown", 11) + '</button>';
  }
  return '<span class="tag tag-info">' + (r.count ? "新增 " + r.count + " 条" : "带入用例") + '</span>';
}
function inlineRowHTML(r){
  var on = !!aiInline.selected[r.id];
  var meta = [];
  if(r.reviewer) meta.push("评审人 " + esc(r.reviewer));
  if(r.priority) meta.push(esc(r.priority));
  if(aiInline.kind === "attachTasks") meta.push("当前不在版本范围");
  if(aiInline.kind === "attachCases") meta.push("计划内已有用例");
  if(aiInline.kind === "attachDocs" && (r.type || r.project)){
    meta.push([r.type, r.project].filter(Boolean).map(esc).join(" · "));
  }
  var row = '<label class="vd-aicard-row' + (on ? "" : " off") + '">'
    + '<input type="checkbox" data-vd-ai-row="' + esc(r.id) + '"' + (on ? " checked" : "") + ' />'
    + '<span class="vd-aicard-main"><span class="vd-aicard-name">'
    + (r.no ? '<span class="vd-aicard-no">' + esc(r.no) + '</span>' : "") + esc(r.title) + '</span>'
    + (meta.length ? '<span class="vd-aicard-meta">' + meta.join('<i></i>') + '</span>' : "")
    + '</span>'
    + '<span class="vd-aicard-to">' + inlineActionHTML(r) + '</span></label>';
  if(aiInline.kind !== "attachCases" || !r.cases.length) return row;
  var open = !!(aiInline.expanded && aiInline.expanded[r.id]);
  var more = r.count > r.cases.length
    ? '<p class="vd-aicard-cases-more">共 ' + r.count + ' 条，这里列出前 ' + r.cases.length + ' 条</p>' : "";
  return '<div class="vd-aicard-item">' + row
    + '<div class="vd-aicard-cases" data-vd-ai-cases-panel="' + esc(r.id) + '"' + (open ? "" : " hidden") + '>'
    + '<ol>' + r.cases.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join("") + '</ol>'
    + more + '</div></div>';
}
function inlineSubtitle(kind, n){
  if(kind === "attachDemands"){
    return "本版本工作项已关联的需求中，有 " + n + " 条还没进入版本范围。应用只改需求与版本的关联，不改工作项本身。";
  }
  if(kind === "attachTasks"){
    return "把已排到本版本的需求名下、还没进版本的工作项补进版本范围；已在范围内或已取消的自动跳过。";
  }
  if(kind === "attachDocs"){
    return "把版本覆盖项目里识别到的技术方案、上线清单、验收说明等交付文档挂到本版本；已挂载或不可见的自动跳过。";
  }
  return "把版本工作项关联的用例带入本版本已有的测试计划；已在计划内的自动跳过。";
}
function inlineChipsHTML(){
  if(aiInline.kind === "attachDemands"){
    return ['只保留已通过的','只保留待评审的','全部保留'].map(function(s){
      return '<button class="vd-aicard-chip" type="button" data-vd-ai-say="' + esc(s) + '">' + esc(s) + '</button>';
    }).join("");
  }
  return '<button class="vd-aicard-chip" type="button" data-vd-ai-say="全部保留">全部保留</button>';
}
function inlineSkippedHTML(){
  var skipped = inlineSkipped(aiInline.kind, aiInline.draft);
  if(!skipped.length) return "";
  var shown = skipped.slice(0, 4).join("；");
  var more = skipped.length > 4 ? "；等 " + skipped.length + " 条" : "";
  return '<p class="vd-aicard-skip">以下未纳入：' + esc(shown + more) + '</p>';
}
function aiInlineHTML(){
  if(!aiInline || aiInline.tab !== st.tab) return "";
  var meta = inlineMeta(aiInline.kind);
  if(!meta) return "";
  if(aiInline.done) return aiDoneHTML(meta);
  var head = '<div class="vd-aicard-head"><span class="vd-aicard-badge">' + icon("ai", 15) + '</span>'
    + '<div class="vd-aicard-title"><h3>' + esc(meta.title)
    + (aiInline.rows.length ? '<span class="tag tag-info">建议 ' + aiInline.rows.length + ' 条</span>' : "")
    + '</h3><p class="vd-aicard-sub">' + esc(inlineSubtitle(aiInline.kind, aiInline.rows.length))
    + '</p></div>'
    + '<button class="vd-aicard-x" type="button" data-vd-ai-inline-close>收起</button></div>';
  if(aiInline.loading){
    return '<section class="vd-aicard" data-vd-aicard>' + head
      + '<div class="vd-aicard-loading">正在按当前版本整理候选…</div></section>';
  }
  if(aiInline.error){
    return '<section class="vd-aicard" data-vd-aicard>' + head
      + '<div class="vd-aicard-msg is-warn">' + esc(aiInline.error) + '</div></section>';
  }
  if(!aiInline.rows.length){
    return '<section class="vd-aicard" data-vd-aicard>' + head
      + '<div class="vd-aicard-msg">没有可带入的' + esc(meta.noun) + '：' + esc(aiInline.emptyNote || "版本内没有符合条件的候选，或你没有相应权限。") + '</div></section>';
  }
  var nlPlaceholder = aiInline.kind === "attachDemands"
    ? "例如：只保留已通过评审的需求" : "例如：只保留标题包含「支付」的条目";
  var nlHint = aiInline.kind === "attachDemands" ? "不影响已排需求" : "只改本次范围";
  var nl = '<div class="vd-aicard-nl">'
    + '<div class="vd-aicard-nl-label">' + icon("ai", 12) + ' 用一句话调整'
    + '<span class="tag ghost">' + nlHint + '</span></div>'
    + '<div class="vd-aicard-nl-input"><textarea data-vd-ai-inline-nl maxlength="120"'
    + ' placeholder="' + esc(nlPlaceholder) + '">' + esc(aiInline.nl || "") + '</textarea>'
    + '<button class="vd-aicard-send" type="button" data-vd-ai-inline-send aria-label="按这句话调整">'
    + icon("up", 14) + '</button></div>'
    + '<div class="vd-aicard-chips">' + inlineChipsHTML() + '</div>'
    + '<p class="vd-aicard-tip">'
    + (aiInline.kind === "attachDemands"
      ? "支持按评审状态、评审人或标题关键词调整；应用前仍可逐条取消。"
      : "支持按标题关键词筛选；应用前仍可逐条取消。")
    + '</p>'
    + (aiInline.note ? '<p class="vd-aicard-result">' + esc(aiInline.note) + '</p>' : "")
    + '</div>';
  var sel = inlineSelectedRows();
  var canApply = sel.length && !aiInline.applying;
  return '<section class="vd-aicard" data-vd-aicard>' + head
    + '<div class="vd-aicard-grid"><div class="vd-aicard-sug">'
    + '<div class="vd-aicard-sug-head"><b>' + esc(meta.sug) + '</b><span>逐条确认，应用前可取消</span></div>'
    + '<div class="vd-aicard-list">' + aiInline.rows.map(inlineRowHTML).join("") + '</div>'
    + inlineSkippedHTML() + '</div>' + nl + '</div>'
    + '<div class="vd-aicard-foot"><span class="sum" data-vd-ai-sum>' + inlineCountText() + '</span>'
    + '<span class="sp"></span>'
    + '<button class="btn sm ghost" type="button" data-vd-ai-inline-cancel>取消</button>'
    + '<button class="btn sm" type="button" data-vd-ai-inline-preview>预览变更</button>'
    + '<button class="btn sm primary" type="button" data-vd-ai-inline-apply' + (canApply ? "" : " disabled")
    + '>' + (aiInline.applying ? "执行中…" : (sel.length ? "应用 " + sel.length + " 条" : "请选择")) + '</button>'
    + '</div>'
    + '<div class="vd-aicard-preview" data-vd-ai-preview hidden></div>'
    + '</section>';
}
function aiDoneHTML(meta){
  var d = aiInline.done;
  var undoable = aiInline.kind === "attachDemands" && d.rows && d.rows.length;
  return '<section class="vd-aidone" role="status">'
    + '<span class="ok">' + icon("check", 14) + '</span>'
    + '<div class="txt">' + esc(d.message || (meta.title + "已应用")) + '</div>'
    + '<span class="sp"></span>'
    + (undoable ? '<button class="btn sm ghost" type="button" data-vd-ai-undo' + (d.undoing ? " disabled" : "")
      + '>' + (d.undoing ? "撤销中…" : "撤销") + '</button>' : "")
    + '<button class="btn sm" type="button" data-vd-ai-goto="' + aiInline.kind + '">' + esc(meta.goto) + '</button>'
    + '<button class="btn sm ghost" type="button" data-vd-ai-inline-close>收起</button>'
    + '</section>';
}
function openAiInline(kind){
  var meta = inlineMeta(kind);
  if(!meta) return;
  if(aiInline && aiInline.kind === kind && aiInline.tab === st.tab && !aiInline.done){
    aiInline = null;
    renderAll();
    return;
  }
  /* 写操作只在页内展开，不主动打开右栏；用户已停靠的助手保持原样 */
  aiInline = {
    kind:kind, tab:meta.tab, seq:0, loading:true, requestId:"", draft:null,
    rows:[], selected:{}, expanded:{}, nl:"", note:"", error:"", emptyNote:"", applying:false, done:null
  };
  if(st.tab !== meta.tab) setTab(meta.tab); else renderAll();
  var view = document.getElementById("view-version");
  if(view) view.scrollTop = 0;
  fetchInlineDraft();
}
function fetchInlineDraft(){
  if(!aiInline) return;
  var seq = ++aiInline.seq, kind = aiInline.kind;
  var q = VERSION_AI_QUICK[kind];
  API.post("/api/ai/assistant/chat", {
    messages: [{ role:"user", content:q.prompt }],
    context: { view:"version", versionId:st.id, projectId:st.reqId || "" }
  }).then(function(res){
    if(!aiInline || aiInline.seq !== seq || activeView !== "version") return;
    res = res || {};
    if(res.executed){
      aiInline.loading = false;
      aiInline.done = { message:res.executed.message || "已应用。", rows:[] };
      renderAll();
      return;
    }
    if(!res.requestId || !res.draft){
      aiInline.loading = false;
      aiInline.error = res.answer || (res.question ? "需要补充：" + res.question : "没有生成可确认的候选。");
      renderAll();
      return;
    }
    aiInline.requestId = res.requestId;
    aiInline.draft = res.draft;
    aiInline.rows = inlineRows(kind, res.draft);
    aiInline.selected = {};
    aiInline.expanded = {};
    aiInline.rows.forEach(function(r){ aiInline.selected[r.id] = true; });
    if(!aiInline.rows.length){
      var skipped = inlineSkipped(kind, res.draft);
      aiInline.emptyNote = skipped.length ? skipped.join("；") : (res.answer || "");
    }
    aiInline.loading = false;
    renderAll();
  }).catch(function(ex){
    if(!aiInline || aiInline.seq !== seq || activeView !== "version") return;
    aiInline.loading = false;
    aiInline.error = (ex && ex.message) || "候选加载失败，请稍后重试。";
    renderAll();
  });
}
function closeAiInline(){
  aiInline = null;
  renderAll();
}
/* 用例明细就地展开：只改面板与按钮态，不整卡重绘，避免打断右侧输入 */
function toggleAiCases(id){
  if(!aiInline || aiInline.done) return;
  var sel = '[data-vd-ai-cases-panel="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]';
  var panel = host && host.querySelector(sel);
  if(!panel) return;
  var open = panel.hidden;
  panel.hidden = !open;
  aiInline.expanded[id] = open;
  var btn = host.querySelector('[data-vd-ai-cases="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
  if(btn){
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.classList.toggle("on", open);
  }
}
function paintAiInline(){
  if(!aiInline || aiInline.done) return;
  var card = host && host.querySelector("[data-vd-aicard]");
  if(!card) return;
  aiInline.rows.forEach(function(r){
    var ck = card.querySelector('[data-vd-ai-row="' + (window.CSS && CSS.escape ? CSS.escape(r.id) : r.id) + '"]');
    if(!ck) return;
    ck.checked = !!aiInline.selected[r.id];
    var row = ck.closest(".vd-aicard-row");
    if(row) row.classList.toggle("off", !ck.checked);
  });
  var sum = card.querySelector("[data-vd-ai-sum]");
  if(sum) sum.innerHTML = inlineCountText();
  var apply = card.querySelector("[data-vd-ai-inline-apply]");
  if(apply){
    var n = inlineSelectedRows().length;
    apply.disabled = !n || aiInline.applying;
    apply.textContent = aiInline.applying ? "执行中…" : (n ? "应用 " + n + " 条" : "请选择");
  }
  var slot = card.querySelector("[data-vd-ai-preview]");
  if(slot){ slot.hidden = true; slot.innerHTML = ""; }
}
function sayAiInline(text){
  if(!aiInline || aiInline.done) return;
  text = String(text || "").replace(/\s+/g, " ").trim();
  if(!text) return;
  aiInline.nl = text;
  var res = interpretInline(text);
  if(!res){
    aiInline.note = "没识别出筛选条件。可以说「只保留已通过的」「只保留待评审的」「全部保留」，或带上评审人 / 标题关键词。";
    renderAll();
    return;
  }
  aiInline.selected = res.selected;
  aiInline.note = res.note;
  paintAiInline();
  var input = host && host.querySelector("[data-vd-ai-inline-nl]");
  if(input) input.value = text;
  var note = host && host.querySelector(".vd-aicard-result");
  if(note) note.textContent = aiInline.note;
  else {
    var box = host && host.querySelector(".vd-aicard-nl");
    if(box) box.insertAdjacentHTML("beforeend", '<p class="vd-aicard-result">' + esc(aiInline.note) + '</p>');
  }
}
/* 页内调整是「在候选里重新勾选」，不重新取数：支持状态、评审人、标题关键词与全部/去掉 */
function interpretInline(text){
  if(!aiInline || !aiInline.rows.length) return null;
  var t = text.replace(/\s+/g, "");
  var rows = aiInline.rows, all = {};
  rows.forEach(function(r){ all[r.id] = true; });
  var remove = /去掉|移除|取消|排除|不含/.test(t);
  var wantsAll = /全部|全都|所有|全选/.test(t);
  var wantsPlan = /已通过|通过|排期/.test(t);
  var wantsCand = /待评审|评审中|候选/.test(t) || (aiInline.kind === "attachDemands" && /评审/.test(t) && !wantsPlan);
  var picked = {};
  var note = "";
  if(wantsAll && !remove){
    picked = all;
    note = "已保留全部 " + rows.length + " 条候选。";
  } else if(wantsPlan && !wantsCand){
    rows.forEach(function(r){ if(r.action === "plan") picked[r.id] = true; });
    note = "已保留 " + Object.keys(picked).length + " 条已通过评审、将排期到本版本的需求。";
    if(remove){
      picked = {};
      rows.forEach(function(r){ if(r.action !== "plan") picked[r.id] = true; });
      note = "已去掉已通过的，" + Object.keys(picked).length + " 条待评审保留为候选。";
    }
  } else if(wantsCand && !wantsPlan){
    rows.forEach(function(r){ if(r.action === "candidate") picked[r.id] = true; });
    note = "已保留 " + Object.keys(picked).length + " 条待评审、将列入版本候选的需求。";
    if(remove){
      picked = {};
      rows.forEach(function(r){ if(r.action !== "candidate") picked[r.id] = true; });
      note = "已去掉待评审的，" + Object.keys(picked).length + " 条已通过需求保留。";
    }
  } else {
    /* 评审人 / 标题关键词：文本里出现哪个候选的人名或标题，就只留哪几条（支持“去掉”） */
    var hit = [];
    rows.forEach(function(r){
      var names = [r.reviewer, r.title].filter(Boolean);
      var found = names.some(function(v){
        v = String(v);
        if(v && t.indexOf(v) >= 0) return true;
        /* 标题太长时允许命中一段：取前 8 个字 */
        return v.length > 8 && t.indexOf(v.slice(0, 8)) >= 0;
      });
      if(found) hit.push(r);
    });
    if(!hit.length) return null;
    if(remove){
      rows.forEach(function(r){ if(hit.indexOf(r) < 0) picked[r.id] = true; });
      note = "已去掉命中的 " + hit.length + " 条，保留其余 " + Object.keys(picked).length + " 条。";
    } else {
      hit.forEach(function(r){ picked[r.id] = true; });
      note = "已只保留 " + hit.length + " 条命中的候选。";
    }
  }
  if(!Object.keys(picked).length){
    /* 过滤到 0 条时保留原选择，避免一次误输入把整张卡清空 */
    return { selected: all, note: "没有符合条件的候选，已保留原来的勾选；可以换个说法，或直接手动取消。" };
  }
  return { selected: picked, note: note };
}
function inlinePayload(){
  var ids = inlineSelectedRows().map(function(r){ return r.id; });
  var p = { requestId: aiInline.requestId, versionId: st.id, reqId: st.reqId };
  p[inlineNeed(aiInline.kind)] = ids;
  return p;
}
function previewAiInline(){
  if(!aiInline || aiInline.applying || !inlineSelectedRows().length) return;
  var btn = host && host.querySelector("[data-vd-ai-inline-preview]");
  if(btn){ btn.disabled = true; btn.textContent = "预检中…"; }
  API.post("/api/ai/assistant/preview", inlinePayload()).then(function(res){
    if(!aiInline) return;
    if(btn){ btn.disabled = false; btn.textContent = "预览变更"; }
    renderInlinePreview(res || {});
  }).catch(function(ex){
    if(!aiInline) return;
    if(btn){ btn.disabled = false; btn.textContent = "预览变更"; }
    renderInlinePreview({ canExecute:false, message:(ex && ex.message) || "无法预检，请稍后重试" });
  });
}
function renderInlinePreview(res){
  var slot = host && host.querySelector("[data-vd-ai-preview]");
  if(!slot) return;
  slot.hidden = false;
  var html = '<div' + (res.canExecute === false ? ' class="warn"' : "") + '>'
    + esc(res.message || (res.canExecute === false ? "这次无法执行" : "预检结果")) + '</div>';
  var warns = res.warnings || [];
  warns.forEach(function(w){ html += '<div class="warn">' + esc(w) + '</div>'; });
  var changes = res.changes || [];
  if(changes.length){
    html += '<ul>';
    changes.forEach(function(c){
      var before = c.before ? String(c.before) : "", after = c.after ? String(c.after) : "";
      html += '<li><span class="k">' + esc(c.label || c.field || "") + '</span>'
        + (before ? esc(before) + " → " : "") + esc(after) + '</li>';
    });
    html += '</ul>';
  }
  slot.innerHTML = html;
}
function applyAiInline(){
  if(!aiInline || aiInline.applying || !inlineSelectedRows().length) return;
  aiInline.applying = true;
  aiInline.note = "";
  paintAiInline();
  var applied = inlineSelectedRows().map(function(r){
    return { id:r.id, title:r.title, action:r.action };
  });
  API.post("/api/ai/assistant/tasks/confirm", inlinePayload()).then(function(res){
    if(!aiInline) return;
    aiInline.applying = false;
    aiInline.done = { message:(res && res.message) || "已应用。", rows:applied, undoing:false };
    reload();
  }).catch(function(ex){
    if(!aiInline) return;
    aiInline.applying = false;
    aiInline.note = (ex && ex.message) || "应用失败，请稍后重试。";
    renderAll();
    toast(aiInline.note, "bad");
  });
}
/* 撤销只针对需求聚合：候选→移出候选、排期→撤回排期，都是现成的单条反向流转；
   工作项范围与测试计划用例没有安全的批量反做，不提供一键撤销，避免二次改错。 */
function undoAiInline(){
  if(!aiInline || !aiInline.done || aiInline.done.undoing) return;
  var rows = (aiInline.done.rows || []).filter(function(r){ return r.action === "plan" || r.action === "candidate"; });
  if(!rows.length){ toast("这类变更没有可用的撤销动作", "warn"); return; }
  aiInline.done.undoing = true;
  renderAll();
  var jobs = rows.map(function(r){
    return API.get("/api/demands/" + encodeURIComponent(r.id)).then(function(d){
      var body = { revision:d && d.revision };
      if(r.action === "plan"){
        body.note = "撤销 AI 关联需求（恢复为已通过）";
        return API.post("/api/demands/" + encodeURIComponent(r.id) + "/unplan", body);
      }
      return API.post("/api/demands/" + encodeURIComponent(r.id) + "/uncandidate", body);
    }).then(function(){ return null; }).catch(function(ex){ return ex; });
  });
  Promise.all(jobs).then(function(errs){
    if(!aiInline || !aiInline.done) return;
    var failed = errs.filter(Boolean);
    aiInline.done.undoing = false;
    aiInline.done.rows = [];
    aiInline.done.message = failed.length
      ? "已撤销 " + (rows.length - failed.length) + " 条，" + failed.length + " 条状态已变化未能撤销。"
      : "已撤销本次关联，需求恢复为关联前的状态。";
    if(failed.length) toast(failed[0].message || "部分需求未能撤销", "warn");
    reload();
  });
}

/* ==================== AI 入口 ====================
   与其他页面一致：点「问沙漏」或快捷问法都只打开右下角浮层，不再在版本页右侧停靠抽屉。 */
/* 联动筛选：从关联实体（模块 / 分支 / 需求 / 阶段 / 负责人）点进来时落在这些字段上，
   与手工筛选共用同一份状态和同一串 hash，分享出去的链接能还原同一份明细 */
function blankFilters(){ return { q:"", status:"", owner:"", type:"", pub:"", sort:"default", sortDir:"", cat:"", branch:"", demand:"", stage:"", project:"" }; }
/* 有发布事实即算已发布：正式记录的当前生效/部分/回滚/覆盖未知，或人工补录 */
function isPublishedTask(t){
  return !!(t.publishedAt || t.everPublished === true || t.manualPublished === true
    || (t.publicationState && t.publicationState !== "unpublished")
    || (Array.isArray(t.publicationTargets) && t.publicationTargets.length));
}
var LOG_NAME = {
  version_create:"创建版本", version_update:"编辑版本", version_start:"开始开发",
  version_close:"关闭版本", version_cancel:"取消版本", version_scope:"调整版本范围",
  version_test_submit:"发起版本提测", version_test_receive:"接收版本提测",
  version_member_add:"添加相关人员", version_member_remove:"移出相关人员", version_remind:"提醒相关人员",
  create:"创建版本", release:"发布"
};

var host = null, wired = false;
var st = {
  id:"", reqId:"", tab:DEFAULT_TAB, from:"", setId:"",
  seq:0, loading:false, error:"",
  versions:[], version:null, stat:null, phase:null,
  watch:null,
  tasks:[], milestones:[], cats:[], allDemands:[],
  filters:blankFilters(),
  testFilter:"all",
  relChip:"all", planChip:"all",
  /* 版本评论（概览底部）：筛选、草稿与回复目标跨整页重画保留，避免侧栏数据迟到打断输入 */
  cmtFilter:"unresolved", cmtForceAll:"", cmtDraft:"", cmtReply:null, cmtEditing:"", cmtFiles:[]
};
/* 侧栏数据各自独立到位：任一份失败只影响自己那块，不拖垮整页 */
function side(){ return { rows:null, loading:false, error:"", page:null, loadingMore:false }; }
var extra = { demands:side(), docs:side(), docPick:side(), coverage:side(), plans:side(), records:side(), log:side(), check:side(), note:side(), test:side(), members:side(), comments:side() };
var pickerRows = null, pickerQuery = "";

function alive(seq){ return seq === st.seq && activeView === "version"; }
function writable(){ return !!st.reqId && canEditReq(st.reqId); }
function contentLocked(){ var v = st.version; return !!v && (v.contentLocked === true || v.status === "released"); }
function ended(){ var v = st.version; return !!v && (v.status === "closed" || v.status === "canceled"); }
function readOnly(){ return contentLocked() || ended(); }
function releaseScopeBlocked(){ return !!(st.version && st.version.releaseScopeVisible === false); }
var RELEASE_SCOPE_DESC = "该版本覆盖的项目中，有项目对你不可见。发布计划、发布记录、交付说明与发布链路会合并全部覆盖项目的内容，仅对可见这些项目的成员开放；工作项与测试数据仍按你的可见范围展示。";
function releaseScopeStateHTML(){
  return UI.noPermState({ title:"发布与交付信息不可见", desc:RELEASE_SCOPE_DESC });
}
function releaseScopeNoteHTML(){
  return '<div class="vd-status-note is-mute">' + icon("shield", 14) + '<span>' + esc(RELEASE_SCOPE_DESC) + '</span></div>';
}
function versionName(){ return (st.version && st.version.name) || (st.stat && st.stat.name) || "版本"; }
function statusName(s){
  /* 收敛到 lib/format 的 VERSION_STATUS_META（P2-11）：版本状态名称与色调全站单一来源 */
  return (VERSION_STATUS_META[s] || {}).name || s || "—";
}
function statusTag(s, tip){
  /* 正常态（计划中 / 进行中）的说明不占版面，收进徽标 title；配色名称仍取 VERSION_STATUS_META 单一来源 */
  var m = VERSION_STATUS_META[s] || {};
  return '<span class="tag ' + (m.tone || "ghost") + '"' + (tip ? ' title="' + esc(tip) + '"' : '') + '>'
    + esc(m.name || s || "—") + '</span>';
}
/* 正常态状态提示：作为状态徽标的 hover，替代整条横幅 */
function statusTagTip(s){
  if(s === "planned") return "计划中：可以调整范围；实际发布时间与结果在发布工作台记录，不会改动计划快照。";
  if(s === "active") return "进行中：范围仍可调整；实际发布时间与结果在发布工作台记录，不会改动计划快照。";
  return "";
}
function dateText(s){ return s ? String(s).substring(0, 10) : ""; }
function pctText(v){ return (v === null || v === undefined) ? "—" : ((v > 0 ? "+" : "") + v + "%"); }
function devTone(v){
  if(v === null || v === undefined) return "";
  var a = Math.abs(v);
  /* 偏差有方向：低于预估是省了，不按风险标红；只有超预估才按幅度升级 */
  if(v < 0) return a <= 15 ? "ok" : "";
  /* 用 -text 后缀：裸 vd-warn 是错误横幅的类，会把指标数字渲染成带边框的小方块 */
  return a <= 15 ? "ok" : (a <= 40 ? "warn-text" : "bad-text");
}
function num(v){ return Number(v) || 0; }
function hours(v){ return num(v) ? fmtMinutesShort(v) : "—"; }
function actOf(t){ return Math.max(0, num(t.totalMinutes)); }
function testOf(t){ return Math.min(actOf(t), Math.max(0, num(t.testMinutes))); }
function devOf(t){ return Math.max(0, actOf(t) - testOf(t)); }
function estOf(t){ return Math.max(0, num(t.estimateMinutes)); }
function isDone(t){ return t.boardColumn === "done"; }
function isOver(t){ return dueState(t).kind === "over"; }
function windowText(){
  var v = st.version || st.stat || {};
  var from = dateText(v.startDate), to = dateText(v.targetDate);
  if(from && to && from !== to) return from + " → " + to;
  if(from) return from + " 起";
  if(to) return "目标就绪 " + to;
  return "未设周期";
}

/* ==================== 路由 ==================== */

function filterQuery(){
  var f = st.filters, parts = [];
  if(f.q) parts.push("q=" + encodeURIComponent(f.q));
  if(f.status) parts.push("st=" + encodeURIComponent(f.status));
  if(f.owner) parts.push("ow=" + encodeURIComponent(f.owner));
  if(f.type) parts.push("ty=" + encodeURIComponent(f.type));
  if(f.pub) parts.push("pb=" + encodeURIComponent(f.pub));
  if(f.cat) parts.push("cat=" + encodeURIComponent(f.cat));
  if(f.branch) parts.push("br=" + encodeURIComponent(f.branch));
  if(f.demand) parts.push("dm=" + encodeURIComponent(f.demand));
  if(f.stage) parts.push("sg=" + encodeURIComponent(f.stage));
  if(f.project) parts.push("pj=" + encodeURIComponent(f.project));
  if(f.sort !== "default") parts.push("sort=" + encodeURIComponent(f.sort));
  if(f.sortDir === "asc" || f.sortDir === "desc") parts.push("sd=" + f.sortDir);
  return parts.join("&");
}
function routeHash(){
  var h = deepLinkHash("version", {
    id: st.id,
    reqId: st.reqId,
    from: st.from,
    set: st.setId,
    tab: st.tab !== DEFAULT_TAB ? st.tab : ""
  });
  /* 筛选只在工作项页有意义：换页签不把它带进 URL，避免分享出去的链接自相矛盾 */
  if(st.tab === "scope"){
    var q = filterQuery();
    if(q) h += "&" + q;
  }
  return h;
}
function parseRoute(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  if((qi >= 0 ? raw.substring(0, qi) : raw) !== "version") return null;
  var p = new URLSearchParams(qi >= 0 ? raw.substring(qi + 1) : "");
  var tab = p.get("tab") || DEFAULT_TAB;
  var sort = p.get("sort") || "default";
  return {
    id: p.get("id") || "",
    reqId: p.get("reqId") || "",
    from: p.get("from") || "",
    setId: p.get("set") || "",
    tab: TAB_KEYS.indexOf(tab) >= 0 ? tab : DEFAULT_TAB,
    filters:{
      q: p.get("q") || "",
      status: p.get("st") || "",
      owner: p.get("ow") || "",
      type: p.get("ty") || "",
      pub: p.get("pb") === "published" || p.get("pb") === "unpublished" ? p.get("pb") : "",
      cat: p.get("cat") || "",
      branch: p.get("br") || "",
      demand: p.get("dm") || "",
      stage: p.get("sg") || "",
      project: p.get("pj") || "",
      sort: SORT_KEYS.indexOf(sort) >= 0 ? sort : "default",
      sortDir: p.get("sd") === "asc" || p.get("sd") === "desc" ? p.get("sd") : ""
    }
  };
}
function syncRoute(push){
  var h = routeHash();
  if(window.location.hash === h) return;
  try{
    if(push) history.pushState(null, "", h);
    else history.replaceState(null, "", h);
  }catch(e){ window.location.hash = h; }
}
/* 跳转入口：先把完整 hash 压栈，再切视图；router 的 syncViewHash 会保留查询参数。
   opts.uncovered=true 时直接落在「只看未覆盖需求」，供记录页发布检查缺口跳转 */
var anchorWaitSeq = 0;
function openVersionDetail(reqId, versionId, tab, opts){
  if(!versionId){ toast("这一行没有归属版本", "warn"); return; }
  st.id = versionId;
  st.reqId = reqId || "";
  st.from = "";
  st.setId = "";
  st.tab = TAB_KEYS.indexOf(tab) >= 0 ? tab : DEFAULT_TAB;
  st.filters = blankFilters();
  resetDemTable();
  if(opts && opts.uncovered) demTable.uncovered = true;
  /* 评论锚点提醒：目标评论可能已解决，进入该版本时把评论筛选放到「全部」（adopt 重画时保持在 all） */
  var anchor = (opts && opts.anchor && opts.anchor.kind) ? opts.anchor : null;
  var anchorToken = ++anchorWaitSeq;
  var anchorComment = !!(anchor && anchor.kind === "comment");
  if(anchorComment && !(anchor.stale) && anchor.ref){
    st.cmtFilter = "all";
    st.cmtForceAll = versionId;
  }else{
    st.cmtForceAll = "";
  }
  /* 评论列表按版本缓存：换版本带评论锚点时先清掉旧版本评论，等新列表就绪再定位 */
  if(anchorComment) extra.comments = side();
  syncRoute(true);
  showView("version");
  /* 深链带锚点（提醒「打开定位」或站内/邮件通知）：等版本数据与评论列表就绪后再定位，
     避免先闪到上一次留下的评论节点、随后被重绘清掉 */
  if(anchor){
    var seq0 = st.seq;
    var needComments = anchor.kind === "comment" && !anchor.stale;
    (function waitAnchorReady(started){
      if(anchorToken !== anchorWaitSeq) return;
      /* 离开版本页、路由被守卫拦下或已切到别的版本：放弃本次定位 */
      if(activeView !== "version" || st.id !== versionId) return;
      var waited = Date.now() - started;
      /* st.id 在进入前已预置，enterVersionView 的 adopt 可能判定未变更：必须等一次新的 load 完成 */
      var loaded = st.seq > seq0 && !st.loading
        && ((st.version && st.version.id === versionId) || (st.stat && st.stat.id === versionId));
      if(loaded && needComments && st.tab === "home") ensureSide("comments");
      var ready = loaded;
      if(ready && needComments && (extra.comments.loading || !extra.comments.rows)) ready = false;
      if(!ready){
        if(waited < 12000) setTimeout(function(){ waitAnchorReady(started); }, 100);
        return;
      }
      import("../core/anchor-locate.js").then(function(m){
        if(anchorToken !== anchorWaitSeq) return;
        if(activeView !== "version" || st.id !== versionId) return;
        m.locateAnchor("version", anchor, { timeout: 6000 });
      }).catch(function(){ /* 定位是增强项 */ });
    })(Date.now());
  }
}

var gitOn = false;
function enterVersionView(){
  host = document.getElementById("versionBody");
  if(!host) return;
  wire();
  /* 未接入 Git 的空间不露出分支入口；探测结果回来后补画一次页头 */
  gitEnabled().then(function(on){
    if(on === gitOn) return;
    gitOn = on;
    if(activeView === "version") renderAll();
  });
  var route = parseRoute();
  if(!route || !route.id){
    st.seq++;
    st.id = ""; st.reqId = ""; st.version = null; st.stat = null;
    setPageHeading("选择版本", "跨项目选择要查看的版本");
    updateBrand();
    renderPicker();
    return;
  }
  adopt(route);
  load();
}
function setPageHeading(title, sub){
  ["pageTitleText", "viewTitle"].forEach(function(id){
    var el = document.getElementById(id);
    if(el) el.textContent = title;
  });
  var subEl = document.getElementById("pageSub");
  if(subEl && sub) subEl.textContent = sub;
  setTitle(title);
}
function adopt(route){
  setPageHeading("版本详情", "计划与实际、工时构成与发布记录");
  var changed = route.id !== st.id || route.reqId !== st.reqId;
  st.id = route.id;
  st.reqId = route.reqId;
  st.from = route.from;
  st.setId = route.setId;
  st.tab = route.tab;
  st.filters = route.filters;
  if(changed){
    closeHoursSheet();
    st.version = null; st.stat = null; st.phase = null; st.watch = null;
    st.tasks = []; st.versions = []; st.milestones = []; st.cats = []; st.allDemands = [];
    st.relChip = "all"; st.planChip = "all"; st.testFilter = "all";
    clearCmtFiles();
    /* 评论锚点提醒跳进来的版本：目标评论可能已解决，首次进入把筛选放到「全部」 */
    var wantAll = st.cmtForceAll === route.id;
    st.cmtForceAll = "";
    st.cmtFilter = wantAll ? "all" : "unresolved"; st.cmtDraft = ""; st.cmtReply = null; st.cmtEditing = "";
    resetDemTable();
    aiInline = null;
    extra = { demands:side(), docs:side(), docPick:side(), coverage:side(), plans:side(), records:side(), log:side(), check:side(), note:side(), test:side(), members:side(), comments:side() };
  }
}
/* 后退 / 前进只改了查询参数时 router 不会重进视图，这里自己对齐 */
function refreshFromHash(){
  if(activeView !== "version") return;
  var route = parseRoute();
  if(!route) return;
  if(!route.id){ enterVersionView(); return; }
  st.from = route.from;
  st.setId = route.setId;
  var sameTarget = route.id === st.id && route.reqId === st.reqId;
  var sameFilters = JSON.stringify(route.filters) === JSON.stringify(st.filters);
  if(sameTarget && route.tab === st.tab && sameFilters){ return; }
  adopt(route);
  if(!sameTarget){ load(); return; }
  /* 同一版本换页签：adopt 只改了 st.tab，懒加载页签要补拉，不然页签是空的 */
  ensureTabSide(st.tab);
  renderAll();
}

/* 版本名由页内 sticky 页头承载（同列状态工作页），顶栏留「版本详情」表示位置，不重复版本名；
   浏览器标签页仍带版本名，收藏与分享出去能认出具体的版本 */
function setTitle(text){
  document.title = text + " · 沙漏";
}

/* ==================== 数据 ==================== */

function load(){
  var current = ++st.seq;
  st.loading = true;
  st.error = "";
  renderAll();
  var ready = st.reqId ? Promise.resolve(st.reqId) : resolveProject(st.id);
  ready.then(function(reqId){
    if(!alive(current)) return null;
    if(!reqId){
      st.loading = false;
      st.error = "找不到这个版本，它可能已被删除，或你已没有该项目的访问权限。";
      renderAll();
      return null;
    }
    st.reqId = reqId;
    /* 弹窗守卫与「返回版本页」都读这个项目上下文，必须先对齐再取数 */
    rt.phaseReqId = reqId;
    syncRoute(false);
    /* 先取版本列表拿到覆盖项目，再由覆盖项目取候选工作项；覆盖项目成员也能打开集级版本 */
    return API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(versions){
      if(!alive(current) || st.reqId !== reqId) return null;
      st.versions = versions || [];
      st.version = st.versions.filter(function(v){ return v.id === st.id; })[0] || null;
      var coverage = coverageIds(reqId);
      return Promise.all([
        API.get("/api/versions/stats", { reqId: reqId, includeCovering: 1 }),
        API.getAllPages("/api/versions/task-options", { reqId: reqId, projectIds: coverage }),
        API.get("/api/phase/stats", { reqId: reqId }).catch(function(){ return null; }),
        API.getAllPages("/api/milestones", { reqId: reqId }).catch(function(){ return []; }),
        API.getAllPages("/api/categories", { project: reqId }).catch(function(){ return []; }),
        /* 关注状态是个人关系，读取失败不阻塞版本主体 */
        API.get("/api/versions/" + encodeURIComponent(st.id) + "/watch").catch(function(){ return null; })
      ]);
    }).then(function(rs){
      if(!rs || !alive(current) || st.reqId !== reqId) return;
      var stats = rs[0] || {};
      st.stat = (stats.versions || []).filter(function(v){ return v.id === st.id; })[0] || null;
      st.phase = rs[2] || null;
      st.milestones = rs[3] || [];
      st.cats = rs[4] || [];
      st.watch = rs[5] || null;
      st.tasks = scopeTasks(rs[1] || [], stats.versions || []);
      st.loading = false;
      if(!st.version && !st.stat){
        st.error = "这个项目下已没有该版本，它可能已被删除。";
        renderAll();
        return;
      }
      setTitle(versionName());
      renderAll();
      loadSide(current, reqId);
    });
  }).catch(function(ex){
    if(!alive(current)) return;
    st.loading = false;
    st.error = ex.message || "网络异常，请稍后重试";
    renderAll();
  });
}
/* 只给了版本 id 的深链（手输 / 外部粘贴）：用跨项目清单反查所属项目 */
function resolveProject(versionId){
  return API.getAllPages("/api/versions/cross-project").then(function(rows){
    var hit = (rows || []).filter(function(r){ return r.versionId === versionId; })[0];
    pickerRows = rows || [];
    return hit ? hit.reqId : "";
  }).catch(function(){ return ""; });
}
/* 版本覆盖项目；没有显式覆盖行时只含所属项目，与后端口径一致 */
function coverageIds(reqId){
  var rows = (st.version && st.version.coverageProjects) || [];
  var ids = rows.map(function(p){ return p.projectId; }).filter(Boolean);
  if(!ids.length && reqId) ids = [reqId];
  return ids;
}
/* 首版上线前未绑版本的工作项折算进最早已发布版本：与版本卡同一口径 */
function scopeTasks(all, stats){
  var firstRel = st.phase && st.phase.firstReleasedAt;
  var preId = null;
  stats.forEach(function(v){ if(v.preLaunchCount > 0) preId = v.id; });
  var rows = [];
  all.forEach(function(t){
    var bound = taskVersionIds(t);
    if(bound.length){
      if(bound.indexOf(st.id) !== -1) rows.push(Object.assign({}, t, { _pre:false }));
      return;
    }
    /* 首版上线日按当前项目口径折算，其他覆盖项目的未绑工作项不并入 */
    if(!preId || st.id !== preId || !firstRel || (t.reqId && t.reqId !== st.reqId)) return;
    var d = t.completedAt || t.startDate || t.dueDate || "";
    if(d && dayKey(d) <= dayKey(firstRel)) rows.push(Object.assign({}, t, { _pre:true }));
  });
  return rows;
}
function sideId(){ return encodeURIComponent(st.id); }
function sideTestReq(){ return API.get("/api/versions/" + sideId() + "/test-overview"); }
function sideMembersReq(){ return API.get("/api/versions/" + sideId() + "/members"); }
/* 版本覆盖项目（去重）；没有覆盖项目时退回当前主项目 */
function coverageProjectIds(){
  var ids = [], seen = {};
  ((st.version || {}).coverageProjects || []).forEach(function(c){
    var pid = c && c.projectId;
    if(pid && !seen[pid]){ seen[pid] = 1; ids.push(pid); }
  });
  if(!ids.length && st.reqId && !seen[st.reqId]) ids.push(st.reqId);
  return ids;
}
/* 需求用例覆盖：版本需求页只关心本版本的需求，按需求 ID 分块查服务端覆盖行，
   不再逐项目拉全量需求覆盖；单个请求失败只丢该块，不影响清单 */
function sideCoverageReq(){
  var dm = extra.demands;
  if(dm.rows == null && dm.loading && dm._promise){
    return dm._promise.then(function(){
      if(extra.demands !== dm || dm.rows == null) return {};
      return sideCoverageReq();
    });
  }
  var demands = extra.demands.rows || [];
  var byReq = {}, order = [];
  demands.forEach(function(d){
    if(!d || !d.id) return;
    var rid = d.reqId || st.reqId;
    if(!rid) return;
    if(!byReq[rid]){ byReq[rid] = []; order.push(rid); }
    byReq[rid].push(d.id);
  });
  if(!order.length) return Promise.resolve({});
  var jobs = [];
  order.forEach(function(rid){
    var ids = byReq[rid];
    for(var i = 0; i < ids.length; i += 100){
      var chunk = ids.slice(i, i + 100);
      jobs.push(API.get("/api/test-cases/coverage", {
        reqId: rid, demandIds: chunk.join(","), offset: 0, limit: 100
      }).then(function(page){
        return (page && page.items) || [];
      }).catch(function(){ return []; }));
    }
  });
  return Promise.all(jobs).then(function(lists){
    var map = {};
    lists.forEach(function(rows){
      (rows || []).forEach(function(r){ if(r && r.demandId && !map[r.demandId]) map[r.demandId] = r; });
    });
    return map;
  });
}
/* 手动挂载候选：版本覆盖项目内当前可见的文档，按 id 去重 */
function sideDocPickReq(){
  var ids = coverageProjectIds();
  if(!ids.length) return Promise.resolve([]);
  return Promise.all(ids.map(function(pid){
    return API.getAllPages("/api/req-docs", { reqId: pid }).catch(function(){ return []; });
  })).then(function(lists){
    var seen = {}, out = [];
    lists.forEach(function(rows){
      (rows || []).forEach(function(r){
        if(r && r.id && !seen[r.id]){ seen[r.id] = 1; out.push(r); }
      });
    });
    return out;
  });
}
/* 非首屏侧栏数据：空闲 / 进页签时再取，降低首屏并发；已到位或正在加载则不重复请求 */
function deferSide(fn){
  if(typeof window.requestIdleCallback === "function") window.requestIdleCallback(fn, { timeout: 1500 });
  else setTimeout(fn, 250);
}
function ensureSide(key){
  var slot = extra[key];
  if(!st.id || slot.rows || slot.loading || slot.error) return;
  if(key === "test") fetchSide("test", st.seq, sideTestReq);
  else if(key === "members") fetchSide("members", st.seq, sideMembersReq);
  else if(key === "coverage") fetchSide("coverage", st.seq, sideCoverageReq);
  else if(key === "comments") loadComments(false);
  /* 版本文档 = 显式挂载 + 需求关联 + 工作项引用；手动挂载候选只进文档页签时取 */
  else if(key === "docs") fetchSide("docs", st.seq, function(){
    return API.get("/api/versions/" + sideId() + "/docs");
  });
  else if(key === "docPick") fetchSide("docPick", st.seq, sideDocPickReq);
}
function loadSide(current, reqId){
  var id = encodeURIComponent(st.id);
  var demandsP = fetchSide("demands", current, function(){
    /* 项目内整份留着做名字解析；按版本再取一次，补上覆盖项目排到本版本的需求 */
    return Promise.all([
      API.getAllPages("/api/demands", { reqId: reqId }).catch(function(){ return []; }),
      API.getAllPages("/api/demands", { versionId: st.id }).catch(function(){ return []; })
    ]).then(function(parts){
      var byId = {};
      (parts[0] || []).concat(parts[1] || []).forEach(function(d){
        if(d && d.id && !byId[d.id]) byId[d.id] = d;
      });
      st.allDemands = Object.keys(byId).map(function(id){ return byId[id]; });
      /* 已排需求与后端 demandCount 同口径：不含已关闭（含历史 rej/canceled），已完成照常计入 */
      return st.allDemands.filter(function(d){
        return d.versionId === st.id && d.status !== "closed" && d.status !== "rej"
          && d.status !== "canceled" && d.status !== "cancelled";
      });
    });
  });
  /* 只可见部分覆盖项目：发布/交付接口按「全部可见」返回 404，这里直接置空并给出说明，避免重复失败请求 */
  if(releaseScopeBlocked()){
    ["plans","records","log"].forEach(function(key){
      extra[key].rows = []; extra[key].loading = false; extra[key].error = ""; extra[key].blocked = true;
    });
    extra.check.rows = null; extra.check.loading = false; extra.check.error = ""; extra.check.blocked = true;
    extra.note.rows = null; extra.note.loading = false; extra.note.pending = 0; extra.note.blocked = true;
  }else{
    fetchSide("plans", current, function(){ return API.get("/api/versions/" + id + "/release-plans"); });
    fetchSide("records", current, function(){ return API.get("/api/versions/" + id + "/release-records"); });
    fetchSide("log", current, function(){ return API.get("/api/versions/" + id + "/release-history"); });
    /* 概览的两块只读聚合：发布检查口径（需求覆盖）与交付说明待确认数；失败只影响概览对应卡片 */
    fetchSide("check", current, function(){ return API.get("/api/versions/" + id + "/release-check"); });
    loadNote(current);
  }
  /* 测试聚合、相关人员与评论不进首屏关键路径：空闲时补取；直接进对应页签会即时触发 */
  deferSide(function(){
    if(!alive(current)) return;
    ensureSide("test");
    ensureSide("members");
    if(st.tab === "home") ensureSide("comments");
  });
  /* 需求覆盖按本版本需求取数：必须等需求清单到位后再查，避免拿到空清单 */
  if(st.tab === "demands"){
    demandsP.then(function(){
      if(alive(current) && st.tab === "demands") ensureSide("coverage");
    });
  }
  if(st.tab === "docs"){ ensureSide("docs"); ensureSide("docPick"); }
}
function loadNote(current){
  var id = encodeURIComponent(st.id);
  extra.note.loading = true;
  API.get("/api/versions/" + id + "/delivery-note").then(function(note){
    if(!alive(current)) return;
    extra.note.loading = false;
    extra.note.rows = note || null;
    extra.note.pending = 0;
    if(note){
      import("../lib/delivery-doc.js").then(function(m){
        if(!alive(current) || extra.note.rows !== note) return;
        try{ extra.note.pending = m.DD.pendingFields(note).length; }catch(e){ extra.note.pending = 0; }
        sideArrived("note");
      }).catch(function(){ /* 投影失败按 0 处理，不影响其他卡片 */ });
    }
    sideArrived("note");
  }).catch(function(){
    if(!alive(current)) return;
    extra.note.loading = false;
    extra.note.rows = null;
    extra.note.pending = 0;
  });
}
function fetchSide(key, current, get){
  var slot = extra[key];
  slot.loading = true;
  slot.error = "";
  var p = get().then(function(res){
    if(!alive(current)) return;
    var rows = res, page = null;
    if(res && !Array.isArray(res) && Array.isArray(res.items)){
      rows = res.items;
      page = { total:num(res.total), hasMore:!!res.hasMore, offset:num(res.offset), limit:num(res.limit) };
    }
    slot.page = page;
    slot.rows = rows || [];
    slot.loading = false;
    sideArrived(key);
  }).catch(function(ex){
    if(!alive(current)) return;
    slot.rows = null;
    slot.page = null;
    slot.loading = false;
    slot.error = ex.message || "加载失败";
    sideArrived(key);
  }).then(function(){
    if(slot._promise === p) slot._promise = null;
  });
  slot._promise = p;
  return p;
}
/* 侧栏分页列表加载更多：docs / plans / records / log 共用 PageResult 翻页语义 */
function sideMorePath(key){
  if(key === "docs") return "/api/versions/" + sideId() + "/docs";
  if(key === "plans") return "/api/versions/" + encodeURIComponent(st.id) + "/release-plans";
  if(key === "records") return "/api/versions/" + encodeURIComponent(st.id) + "/release-records";
  if(key === "log") return "/api/versions/" + encodeURIComponent(st.id) + "/release-history";
  return "";
}
function sideMoreHTML(key){
  var slot = extra[key];
  if(!slot || !slot.page || !slot.page.hasMore) return "";
  return '<div class="vd-side-more" style="padding:8px 0;text-align:center"><button class="btn sm" type="button" data-vd-side-more="' + key + '"'
    + (slot.loadingMore ? " disabled" : "") + '>' + (slot.loadingMore ? "加载中…"
      : "加载更多（已加载 " + (slot.rows ? slot.rows.length : 0) + " / 共 " + slot.page.total + " 条）") + '</button></div>';
}
function loadMoreSide(key){
  var slot = extra[key], path = sideMorePath(key);
  if(!slot || !path || slot.loadingMore || !slot.page || !slot.page.hasMore) return;
  slot.loadingMore = true;
  renderAll();
  var seq = st.seq;
  API.get(path, { offset: slot.rows.length, limit: slot.page.limit || 20 }).then(function(res){
    if(!alive(seq)) return;
    slot.loadingMore = false;
    var items = (res && res.items) || [];
    slot.rows = (slot.rows || []).concat(items);
    if(res) slot.page = { total:num(res.total), hasMore:!!res.hasMore, offset:num(res.offset), limit:num(res.limit) };
    renderAll();
  }).catch(function(ex){
    if(!alive(seq)) return;
    slot.loadingMore = false;
    toast(ex.message || "加载更多失败", "bad");
    renderAll();
  });
}
/* 侧栏数据迟到时只重画用得上它的那一页：别把正在输入的筛选框冲掉 */
var SIDE_TAB = { demands:"demands", docs:"docs", docPick:"docs", coverage:"demands", plans:"releases", records:"releases", log:"home", check:"home", note:"home", test:"test", members:"home" };
function sideArrived(key){
  syncTabCounts();
  /* 需求清单还负责给工作项行的关联 chip 供名字，所以它到位时工作项页也要重画；
     操作记录并入概览动态后不在页签里，但旧深链 tab=log 仍要能等到数据 */
  if(st.tab === SIDE_TAB[key] || (key === "demands" && st.tab === "scope")
    || ((key === "check" || key === "note") && st.tab === "releases")
    || (key === "log" && st.tab === "log")) renderAll();
}
/* 从分支 / 链路体检返回版本详情：胶囊返回时 router 先 showView("version")，
   若地址栏没有 id 会落成选择器，这里用 replaceState 写回原版本再重新进入 */
function restoreVersionDetail(reqId, versionId, tab){
  if(!versionId) return;
  st.id = versionId;
  st.reqId = reqId || "";
  st.from = "";
  st.setId = "";
  st.tab = TAB_KEYS.indexOf(tab) >= 0 ? tab : DEFAULT_TAB;
  st.filters = blankFilters();
  resetDemTable();
  syncRoute(false);
  if(activeView === "version") enterVersionView();
  else showView("version");
}
function versionReturnOrigin(){
  var reqId = st.reqId, versionId = st.id, tab = st.tab;
  return {
    view:"version",
    label:"版本 " + versionName(),
    /* 历史里上一条就是版本详情路由（含页签与筛选）：后退本身就能还原，不再用 restore 覆盖成空筛选 */
    historyRestores: true,
    restore: function(){ restoreVersionDetail(reqId, versionId, tab); }
  };
}
/* 分支只在本版本上下文里看：带 project / version，进入后不再暴露全空间分支入口 */
function openVersionBranches(){
  var qs = [];
  if(st.reqId) qs.push("project=" + encodeURIComponent(st.reqId));
  if(st.id) qs.push("version=" + encodeURIComponent(st.id));
  var h = "#/branches" + (qs.length ? "?" + qs.join("&") : "");
  try{ history.pushState(null, "", h); }catch(e){ try{ window.location.hash = h; }catch(e2){ /* noop */ } }
  setReturnOrigin(versionReturnOrigin());
  showView("branches");
}
/* 链路体检：从当前版本进，范围固定在本版本覆盖的项目；返回时回到本版本 */
function openChainHealth(){
  var qs = [];
  if(st.reqId) qs.push("reqId=" + encodeURIComponent(st.reqId));
  if(st.id) qs.push("versionId=" + encodeURIComponent(st.id));
  var h = "#/health" + (qs.length ? "?" + qs.join("&") : "");
  try{ history.pushState(null, "", h); }catch(e){ try{ window.location.hash = h; }catch(e2){ /* noop */ } }
  setReturnOrigin(versionReturnOrigin());
  showView("health");
}
function reload(){
  closeHoursSheet();
  if(!st.id){ renderPicker(); return; }
  extra = { demands:side(), docs:side(), docPick:side(), coverage:side(), plans:side(), records:side(), log:side(), check:side(), note:side(), test:side(), members:side(), comments:side() };
  load();
}
/* 关注 / 取消关注：只写自己，响应返回最新的关注人数 */
function toggleWatch(){
  if(!st.id){ toast("版本还没加载完，请稍后重试", "warn"); return; }
  var watching = !!(st.watch && st.watch.watching);
  var url = "/api/versions/" + encodeURIComponent(st.id) + "/watch";
  var req = watching ? API.del(url) : API.post(url, {});
  req.then(function(res){
    st.watch = res || null;
    renderAll();
    toast(watching ? "已取消关注" : "已关注，版本有变化会通知你", "fs");
  }).catch(function(ex){
    toast(ex.message || "关注操作失败", "bad");
  });
}

/* ==================== 渲染骨架 ==================== */

/* 整页重画时把焦点与光标放回去：筛选框每敲一个字都会重画，不能把输入打断 */
function focusedKey(){
  var el = document.activeElement;
  if(!el || !host || !host.contains(el) || !el.getAttribute) return null;
  var key = el.getAttribute("data-vd-filter");
  if(key) return { sel:'[data-vd-filter="' + key + '"]', pos:el.selectionStart };
  if(el.id === "vdPickerQuery") return { sel:"#vdPickerQuery", pos:el.selectionStart };
  /* 评论在概览底部：侧栏数据迟到会整页重画，输入中的草稿与光标要原样放回 */
  if(el.id === "vdCmtInput" || el.id === "vdCmtEditInput") return { sel:"#" + el.id, pos:el.selectionStart, val:el.value };
  return null;
}
function restoreFocus(mark){
  if(!mark) return;
  var el = host.querySelector(mark.sel);
  if(!el) return;
  el.focus();
  if(mark.val != null && "value" in el) el.value = mark.val;
  if(mark.pos != null && el.setSelectionRange){
    try{ el.setSelectionRange(mark.pos, mark.pos); }catch(e){ /* search 类型部分浏览器不支持 */ }
  }
}
function renderAll(){
  if(!host) return;
  if(!st.id){ paintPicker(); return; }
  if(st.loading && !st.version && !st.stat){
    host.innerHTML = headSkeleton() + '<div class="vd-body">' + UI.skeletonCards(3) + '</div>';
    return;
  }
  if(st.error && !st.version && !st.stat){
    host.innerHTML = headSkeleton() + '<div class="vd-body">'
      + UI.emptyState({ icon:"alert", title:"版本不可用", text:st.error,
          actionLabel: st.from === "set-versions" ? "返回项目集版本" : "返回版本列表" })
      + '</div>';
    var btn = host.querySelector("[data-empty-action]");
    if(btn) btn.addEventListener("click", backToVersions);
    return;
  }
  var mark = focusedKey();
  host.innerHTML = headHTML() + '<div class="remind-suggest vd-remind-suggest" id="versionRemindSuggest" hidden></div>'
    + '<div class="vd-body">' + bodyHTML() + '</div>';
  /* 临期建议：版本临近目标日或已逾期时问一句要不要设提醒；已发布/关闭/取消不打扰 */
  if(!readOnly()){
    offerReminderSuggestion(host.querySelector("#versionRemindSuggest"), {
      objectType: "version", objectId: st.id,
      dueDate: (st.version && st.version.targetDate) || (st.stat && st.stat.targetDate) || null
    });
  }
  UI.bindEmptyCmd(host, { "goto-demands": openDemandPool, "add-demand": openAddDemand });
  syncTabCounts();
  syncDescToggle();
  restoreFocus(mark);
  if(st.tab === "home"){ bindCmtMention(); bindCmtAttach(); }
}
function headSkeleton(){
  return '<header class="vd-head"><div class="vd-head-top">'
    + backBtn() + '<h1 class="vd-title">版本详情</h1></div></header>';
}
function backBtn(){
  return '<button class="vd-back" type="button" data-vd-back>' + icon("left", 13) + ' 版本</button>';
}
function tabCount(key){
  if(key === "scope") return st.tasks.length;
  if(key === "demands") return extra.demands.rows ? extra.demands.rows.length : null;
  if(key === "docs") return extra.docs.rows ? extra.docs.rows.length : null;
  if(key === "test"){
    /* 页签角标只提示「等我接收的提测」，不把历史轮次算进去 */
    var d = extra.test.rows;
    if(!d || !d.submissions) return null;
    var mine = d.submissions.filter(function(s){ return myPendingReceipt(s, d.currentUserId); }).length;
    return mine || null;
  }
  /* 发布范围不可见时页签不显示 0，避免与「发布与交付信息不可见」的说明矛盾 */
  if(key === "releases") return releaseScopeBlocked() ? null : (extra.records.rows ? extra.records.rows.length : null);
  if(key === "log") return releaseScopeBlocked() ? null : (extra.log.rows ? extra.log.rows.length : null);
  return null;
}
/* 版本说明只在页头展示两行，溢出时才给展开入口；与版本卡此前的「展开说明」保持同一交互 */
function descHTML(text){
  if(!text) return "";
  return '<div class="vd-desc-wrap">'
    + '<p class="vd-desc" data-vd-desc>' + esc(text) + '</p>'
    + '<button class="vd-desc-toggle" type="button" data-vd-desc-toggle hidden>展开说明</button>'
    + '</div>';
}
function syncDescToggle(){
  if(!host) return;
  var p = host.querySelector("[data-vd-desc]");
  var btn = host.querySelector("[data-vd-desc-toggle]");
  if(!p || !btn) return;
  var open = p.classList.contains("open");
  btn.hidden = !open && p.scrollHeight <= p.clientHeight + 1;
  btn.textContent = open ? "收起说明" : "展开说明";
}
/* 工具页「工时与构成」不在常规页签里，进入时补一个临时页签，避免没有选中态 */
function navTabs(){
  var list = TABS.concat([{ key:"__delivery", label:"交付报告" }]);
  return st.tab === "overview" ? list.concat([{ key:"overview", label:"工时与构成" }]) : list;
}
/* 状态说明条：只在只读 / 终态占一行解释原因；计划中 / 进行中属正常态，
   说明收进状态徽标 title（见 statusTagTip），不再整条占用首屏 */
function statusBannerHTML(){
  var v = st.version || st.stat || {};
  var text, tone = "info";
  if(v.status === "released"){
    text = "已正式发布：范围与计划快照只读；如需更正，请在发布工作台登记回滚或重部署，不覆盖本次事实。";
    tone = "success";
  }else if(v.status === "closed"){
    text = "已关闭：不再接受编辑与新发布，工作项关联与历史保留。";
    tone = "mute";
  }else if(v.status === "canceled"){
    text = "已取消：不再接受编辑与新发布，历史保留。";
    tone = "mute";
  }else if(contentLocked()){
    text = "已有成功的生产发布记录，版本内容只读；如需变更范围，请走发布工作台的记录。";
    tone = "mute";
  }else{
    return "";
  }
  return '<div class="vd-status-note is-' + tone + '">' + icon(tone === "success" ? "check" : "infoCircle", 14)
    + '<span>' + esc(text) + '</span></div>';
}
/* 4 格 KPI：范围 / 完成 / 预估与实际 / 风险，回答「这版能不能按时发」 */
function kpiStripHTML(){
  var s = st.stat || {};
  var total = st.tasks.length;
  if(!total) return "";
  var done = st.tasks.filter(isDone).length;
  var over = st.tasks.filter(isOver).length;
  var blocked = st.tasks.filter(function(t){ return !isDone(t) && t.blocked; }).length;
  var est = st.tasks.reduce(function(a, t){ return a + estOf(t); }, 0);
  var act = st.tasks.reduce(function(a, t){ return a + actOf(t); }, 0);
  var byType = { story:0, bug:0, task:0, epic:0 };
  st.tasks.forEach(function(t){ if(byType[t.itemType] !== undefined) byType[t.itemType]++; });
  var pct = total ? Math.round(done * 100 / total) : 0;
  function kpi(label, value, foot, tone, drill, tail){
    var inner = '<span class="k">' + esc(label) + '</span>'
      + '<b' + (tone ? ' class="vd-' + tone + '"' : '') + '>' + value + (tail ? '<small>' + tail + '</small>' : '') + '</b>'
      + '<span class="f">' + foot + '</span>';
    if(!drill) return '<div class="pcell vd-kpi">' + inner + '</div>';
    return '<button type="button" class="pcell vd-kpi drillable" data-vd-drill="' + esc(drill) + '" title="在范围里查看该口径明细">' + inner + '</button>';
  }
  var typeFoot = "需求 " + byType.story + " · 缺陷 " + byType.bug + " · 任务 " + byType.task;
  return '<div class="pgrid vd-kpis vd-kpis4">'
    + kpi("范围", String(total), esc(typeFoot), "", "all", "项")
    + kpi("完成", String(done) + '<span class="vd-kpi-of"> / ' + total + '</span>', pct + "% 已完成", "ok", "done")
    + kpi("预估 / 实际", esc(hours(est)), "实际 " + esc(hours(act)) + " · 偏差 " + esc(pctText(s.deviationPct)), "", "deviation")
    + kpi("风险", String(over + blocked), over + " 逾期 · " + blocked + " 被阻塞", (over + blocked) ? "warn-text" : "ok", over ? "over" : null)
    + '</div>';
}
function moreMenuHTML(canEdit, canPublish){
  var items = [];
  items.push('<button class="menu-item" type="button" role="menuitem" data-vd-tool="plan">' + icon("calendar", 14) + '计划与历史</button>');
  items.push('<button class="menu-item" type="button" role="menuitem" data-vd-delivery>' + icon("note", 14) + '交付报告</button>');
  /* 分支不作为一级入口：接入 Git 后，在版本上下文里看该版本的分支 */
  if(gitOn) items.push('<button class="menu-item" type="button" role="menuitem" data-vd-branches>' + icon("branch", 14) + '本版本分支</button>');
  items.push('<button class="menu-item" type="button" role="menuitem" data-vd-tab="overview">' + icon("stats", 14) + '工时与构成</button>');
  if(canPublish) items.push('<button class="menu-item" type="button" role="menuitem" data-vd-tool="actual">' + icon("upload", 14) + '记录发布</button>');
  if(canEdit && st.version && st.version.status === "planned"){
    items.push('<button class="menu-item" type="button" role="menuitem" data-vd-tool="start">' + icon("play", 14) + '开始开发</button>');
  }
  if(canEdit){
    items.push('<span class="menu-sec">生命周期</span>');
    items.push('<button class="menu-item" type="button" role="menuitem" data-vd-tool="close">' + icon("check", 14) + '关闭版本</button>');
    items.push('<button class="menu-item danger" type="button" role="menuitem" data-vd-tool="cancel">' + icon("close", 14) + '取消版本</button>');
    if(rt.currentWs && rt.currentWs.myRole === "owner"){
      items.push('<button class="menu-item danger" type="button" role="menuitem" data-vd-tool="delete">' + icon("trash", 14) + '删除版本</button>');
    }
  }
  return '<span class="vd-more-wrap">'
    + '<button class="btn sm" type="button" data-vd-more aria-haspopup="true" aria-expanded="false">更多 '
    + icon("caretDown", 12) + '</button>'
    + '<div class="menu vd-more-menu" hidden role="menu" aria-label="更多版本操作">' + items.join("") + '</div>'
    + '</span>';
}
function headHTML(){
  var v = st.version || st.stat || {};
  var actions = [];
  var canEdit = writable() && !readOnly();
  var canPublish = st.version && st.version.canPublish === true;
  /* 每屏一个主操作（原型 11-27）：工作项页=添加工作项，需求页=添加需求，测试页=发起提测，其余=记录发布 */
  var addKind = canEdit ? (st.tab === "scope" ? "items" : st.tab === "demands" ? "demand" : "") : "";
  var testSlot = extra.test.rows;
  var canSubmitTest = st.tab === "test" && canEdit && !!testSlot && testSlot.canSubmit === true;
  var submitRound = (testSlot && testSlot.submissions && testSlot.submissions.length)
    ? Math.max.apply(null, testSlot.submissions.map(function(s){ return num(s.roundNo); })) + 1
    : 1;
  /* 管理范围与记录发布不互斥：可编辑时范围入口常驻，有发布主操作时降为次级按钮 */
  if(canEdit){
    actions.push('<button class="btn sm" type="button" data-vd-tool="edit">' + icon("edit", 13) + ' 编辑</button>');
    if(canPublish || addKind === "items") actions.push('<button class="btn sm" type="button" data-vd-tool="tasks">管理范围</button>');
  }
  var watchOn = !!(st.watch && st.watch.watching);
  var watchCount = st.watch ? num(st.watch.count) : 0;
  actions.push('<button class="btn sm ghost vd-watch' + (watchOn ? " on" : "") + '" type="button" data-vd-watch'
    + ' aria-pressed="' + (watchOn ? "true" : "false") + '" title="'
    + esc((watchOn ? "取消关注；" : "关注后版本范围变化、发布与逾期提醒会通知你；") + watchCount + " 人已关注")
    + '">' + icon("star", 13) + (watchOn ? ' 已关注' : ' 关注') + '</button>');
  actions.push('<button class="btn sm ghost" type="button" data-vd-remind title="到点提醒自己或同事">'
    + icon("bell", 13) + ' 提醒</button>');
  actions.push('<button class="btn sm" type="button" data-ai-open title="用 AI 分析这个版本，或创建、修改工作项">'
    + icon("ai", 13) + ' 问沙漏</button>');
  actions.push(moreMenuHTML(canEdit, canPublish));
  if(addKind){
    actions.push('<button class="btn sm primary" type="button" data-vd-add-' + addKind + '>'
      + (addKind === "items" ? "添加工作项" : "添加需求") + '</button>');
  }else if(canSubmitTest){
    actions.push('<button class="btn sm primary" type="button" data-vd-test-submit>'
      + (submitRound > 1 ? "发起第 " + submitRound + " 轮提测" : "发起提测") + '</button>');
  }else if(canPublish){
    actions.push('<button class="btn sm primary" type="button" data-vd-tool="actual">记录发布</button>');
  }else if(canEdit){
    actions.push('<button class="btn sm primary" type="button" data-vd-tool="tasks">管理范围</button>');
  }
  var lock = readOnly()
    ? '<span class="tag ghost vd-lock">' + icon("lock", 11) + (ended() ? "已终态" : "正式发布后只读") + '</span>'
    : "";
  return '<header class="vd-head">'
    + '<div class="vd-head-top">' + backBtn()
    + '<h1 class="vd-title" title="' + esc(versionName()) + '">' + esc(versionName()) + '</h1>'
    + statusTag(v.status, statusTagTip(v.status)) + lock
    + '<span class="sp"></span>' + switcherHTML()
    + '<button class="icon-btn sm" type="button" data-vd-refresh title="刷新版本详情" aria-label="刷新版本详情">' + icon("refresh", 15) + '</button>'
    + '<button class="icon-btn sm" type="button" data-vd-copy-link title="复制版本链接" aria-label="复制版本链接">' + icon("link", 15) + '</button>'
    + '</div>'
    + '<div class="vd-sub">'
    + '<button class="vd-proj" type="button" data-vd-project title="打开该项目驾驶舱">' + icon("projects", 12) + esc(reqNameById(st.reqId) || "项目") + '</button>'
    + '<span class="vd-dot">·</span><span>' + esc(windowText()) + '</span>'
    + (v.releasedAt ? '<span class="vd-dot">·</span><span>发布于 ' + esc(dateText(v.releasedAt)) + '</span>' : "")
    + (v.revision ? '<span class="vd-dot">·</span><span class="vd-rev">修订 ' + esc(v.revision) + '</span>' : "")
    + '</div>'
    + descHTML(v.description)
    + (actions.length ? '<div class="vd-acts">' + actions.join("") + '</div>' : "")
    + statusBannerHTML()
    + ((st.tab === "overview" || st.tab === "home" || st.tab === "test") ? "" : kpiStripHTML())
    + '<nav class="vd-tabs" aria-label="版本详情分区">' + navTabs().map(function(t){
      var virtual = t.key === "__delivery";
      var on = !virtual && t.key === st.tab;
      var n = virtual ? null : tabCount(t.key);
      return '<button class="vd-tab' + (on ? " on" : "") + '" type="button" '
        + (virtual ? 'data-vd-delivery' : 'data-vd-tab="' + t.key + '"')
        + (on ? ' aria-current="page"' : "") + '>' + esc(t.label)
        + (n === null ? "" : '<b>' + n + '</b>') + '</button>';
    }).join("") + '</nav>'
    + aiQuickHTML()
    + '</header>';
}
function syncTabCounts(){
  if(!host) return;
  TABS.forEach(function(t){
    var b = host.querySelector('[data-vd-tab="' + t.key + '"]');
    if(!b) return;
    var n = tabCount(t.key), bEl = b.querySelector("b");
    if(n === null){ if(bEl) bEl.remove(); return; }
    if(bEl){ bEl.textContent = n; return; }
    b.insertAdjacentHTML("beforeend", "<b>" + n + "</b>");
  });
  syncTabsOverflow();
}
/* P3-2：页签横向放不下时右缘 20px 渐隐提示还有更多；滚到末尾自动撤掉。
   渲染后先同步一次初态；滚动事件走捕获阶段委托（scroll 不冒泡）。 */
function syncTabsOverflow(){
  if(!host) return;
  var nav = host.querySelector(".vd-tabs");
  if(!nav) return;
  syncTabsOverflowEl(nav);
}
function syncTabsOverflowEl(nav){
  var over = nav.scrollWidth - nav.clientWidth > 4
    && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4;
  nav.classList.toggle("is-overflow", over);
}
document.addEventListener("scroll", function(e){
  var t = e.target;
  if(t && t.classList && t.classList.contains("vd-tabs")) syncTabsOverflowEl(t);
}, true);
/* 同项目版本切换：详情页里横向比对相邻版本，不用退回列表再点一次 */
function switcherHTML(){
  if(st.versions.length < 2) return "";
  return '<label class="vd-switch"><span>版本</span>'
    + '<select class="mini-select" data-vd-switch aria-label="切换到同项目其他版本">'
    + st.versions.map(function(v){
      return '<option value="' + esc(v.id) + '"' + (v.id === st.id ? " selected" : "") + '>'
        + esc(v.name) + '（' + esc(statusName(v.status)) + '）</option>';
    }).join("") + '</select></label>';
}
function bodyHTML(){
  var inline = aiInlineHTML();
  if(st.tab === "home") return inline + homeHTML();
  if(st.tab === "scope") return inline + scopeHTML();
  if(st.tab === "demands") return inline + demandsHTML();
  if(st.tab === "docs") return inline + docsHTML();
  if(st.tab === "test") return inline + testHTML();
  if(st.tab === "releases") return inline + releasesHTML();
  if(st.tab === "log") return inline + logHTML();
  return inline + overviewHTML();
}
function panel(title, meta, inner, cls){
  return '<section class="panel vd-panel' + (cls ? " " + cls : "") + '"><div class="panel-head"><h3>' + esc(title) + '</h3>'
    + (meta ? '<span class="meta-right">' + meta + '</span>' : "") + '</div>' + inner + '</section>';
}
function tableWrap(head, body, cls){
  return '<div class="vd-tbl-wrap"><table class="phase-tbl' + (cls ? ' ' + cls : '') + '"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>';
}
function emptyRow(cols, text){
  return '<tr><td colspan="' + cols + '" class="foot-note tbl-empty">' + esc(text) + '</td></tr>';
}

/* ==================== 概览（聚合 + 下一步） ==================== */

function homePlanLabel(p){
  return (releasePlanNoText(p.planNo) || "发布计划") + " · " + releaseEnvironmentName(p.environment || "production");
}
function homeProdRecords(){
  return (extra.records.rows || []).filter(recordEligible);
}
/* 进行中＝已开工未完成；映射与工作项页一致，避免同一口径两套算法 */
function homeMoving(t){ return !isDone(t) && !!t.boardColumn && t.boardColumn !== "todo"; }
function homeBar(ratio, tone){
  var pct = Math.max(0, Math.min(100, Math.round((ratio || 0) * 100)));
  return '<div class="vd-hbar"><span class="' + (tone || "") + '" style="width:' + pct + '%"></span></div>';
}
function homeCard(label, value, foot, opts){
  opts = opts || {};
  return '<div class="pcell vd-hkpi">'
    + '<span class="k">' + esc(label)
    + (opts.help ? '<span class="vd-hkpi-help" title="' + esc(opts.help) + '" aria-label="' + esc(opts.help) + '">?</span>' : "")
    + '</span>'
    + '<b>' + value + '</b>'
    + (opts.bar == null ? "" : homeBar(opts.bar, opts.tone))
    + '<span class="f" title="' + esc(foot) + '">' + esc(foot) + '</span></div>';
}
function homeKpisHTML(){
  var total = st.tasks.length;
  var done = st.tasks.filter(isDone).length;
  var moving = st.tasks.filter(homeMoving).length;
  var blocked = st.tasks.filter(function(t){ return !isDone(t) && t.blocked; }).length;
  var est = st.tasks.reduce(function(a, t){ return a + estOf(t); }, 0);
  var act = st.tasks.reduce(function(a, t){ return a + actOf(t); }, 0);
  var dev = st.tasks.reduce(function(a, t){ return a + devOf(t); }, 0);
  var test = st.tasks.reduce(function(a, t){ return a + testOf(t); }, 0);
  var ck = extra.check.rows && typeof extra.check.rows === "object" ? extra.check.rows : null;
  var coverVal = ck && num(ck.demandsTotal)
    ? esc(ck.demandsCovered || 0) + '<span class="vd-kpi-of"> / ' + esc(ck.demandsTotal) + '</span>'
    : "—";
  var coverFoot = ck && num(ck.demandsTotal)
    ? Math.max(0, num(ck.demandsTotal) - num(ck.demandsCovered)) + " 个需求尚未关联用例"
    : (extra.check.error ? "发布检查暂不可用" : "本版本还没有需求");
  var prod = homeProdRecords();
  var staging = (extra.records.rows || []).filter(function(r){
    return r.result === "success" && r.environment === "staging" && r.operation !== "rollback";
  }).length;
  var lastProd = prod.slice().sort(function(a, b){
    return String(b.occurredAt || "").localeCompare(String(a.occurredAt || ""));
  })[0];
  var prodFoot = prod.length
    ? (staging ? "预发成功 " + staging + " 次 · " : "")
      + (lastProd ? "最近 " + fmtReleaseTime(lastProd.occurredAt).slice(5, 10) : "")
    : "还没有生产发布记录";
  return homeCard("工作项完成", esc(done) + '<span class="vd-kpi-of"> / ' + esc(total) + '</span>',
      moving + " 项进行中 · " + blocked + " 被阻塞",
      { bar: total ? done / total : 0, tone: "is-ok", help:"已完成工作项 ÷ 版本范围内工作项；进行中不含未开始。" })
    + homeCard("需求用例覆盖", coverVal, coverFoot,
      { bar: ck && num(ck.demandsTotal) ? num(ck.demandsCovered) / num(ck.demandsTotal) : 0,
        help:"至少关联一条用例的需求数 ÷ 本版本需求数，口径同发布检查。" })
    + homeCard("已记录工时", esc(hours(act)) + '<span class="vd-kpi-of vd-kpi-den"> / 预估 ' + esc(hours(est)) + '</span>',
      "开发 " + hours(dev) + " · 测试 " + hours(test),
      { bar: est ? act / est : 0, help:"实际用时合计 ÷ 预估合计；开发为总工时扣除测试窗口内计时。" })
    + homeCard("生产发布", esc(prod.length) + " 次成功", prodFoot,
      { help:"只统计成功且非回滚的生产发布记录，预发试跑不计入。" });
}
/* 覆盖项目发布状态：部分发布时把「5/8 项目已发布」落到具体项目，标出哪些已发布、哪些待补发。
   数据口径与版本列表一致：coverageProjects[].released 由后端按成功的生产发布记录逐项目计算。 */
function coverageReleasePanel(){
  var v = st.version || {};
  var cov = v.coverageProjects || [];
  if(!cov.length || releaseScopeBlocked()) return "";
  var released = cov.filter(function(c){ return c.released === true; }).length;
  /* 还没开始发布时不占版面；已有项目发布（部分或全部）才需要看清具体项目 */
  if(!released && v.status !== "released") return "";
  var pending = cov.length - released;
  var meta = released + " / " + cov.length + " 项目已发布" + (pending ? " · 待补发 " + pending + " 个" : "");
  var body = cov.map(function(c){
    var name = c.projectName || reqNameById(c.projectId) || c.projectId || "—";
    var mainTag = c.projectId === v.reqId ? ' <span class="tag ghost">主项目</span>' : "";
    var tasks = num(c.taskCount), done = num(c.doneCount);
    var tag = c.released
      ? '<span class="tag tag-success"' + (tasks ? '' : ' title="零工作项的覆盖项目视为已交付"') + '>已发布</span>'
      : pending ? '<span class="tag tag-warning">待补发</span>' : '<span class="tag ghost">未发布</span>';
    return '<tr>'
      + '<td>' + esc(name) + mainTag + '</td>'
      + '<td>' + tag + '</td>'
      + '<td class="num">' + done + ' / ' + tasks + '</td>'
      + '<td class="num">' + num(c.demandCount) + '</td></tr>';
  }).join("");
  return panel("覆盖项目发布", meta, tableWrap(
    '<th>覆盖项目</th><th>发布状态</th><th class="num">工作项完成</th><th class="num">需求</th>', body));
}
/* 下一步：系统按当前状态排序，处理完自动消失；原型四类 + 覆盖率两类 */
function homeNextSteps(){
  var list = [];
  var plans = extra.plans.rows || [];
  var ck = extra.check.rows && typeof extra.check.rows === "object" ? extra.check.rows : {};
  var blockedPlan = plans.filter(function(p){ return p.checkVerdict === "block"; })[0];
  if(blockedPlan){
    list.push({ icon:"alert", tone:"warn", title:"发布计划「" + homePlanLabel(blockedPlan) + "」就绪检查未通过",
      sub: num(blockedPlan.checkBlockers) ? num(blockedPlan.checkBlockers) + " 项未通过：补齐工作项或需求用例后重新检查；确属例外时也可在记录发布时填写偏差原因继续。"
        : "覆盖版本的就绪检查有阻断项；可先处理，或在记录发布时填写偏差原因继续。",
      act:{ label:"去处理", tool:"plan" } });
  }
  var prod = homeProdRecords();
  if(!releaseScopeBlocked() && !prod.length && st.version && st.version.status !== "closed" && st.version.status !== "canceled"){
    var readyPlan = plans.filter(function(p){ return p.status === "ready"; })[0];
    list.push({ icon:"upload", tone:"info", title:"生产发布还没有记录",
      sub: readyPlan && readyPlan.plannedAt
        ? "计划窗口 " + fmtReleaseTime(readyPlan.plannedAt).slice(0, 16) + "。记录后实际交付才算数。"
        : "在发布工作台登记一次生产发布，结果才算真正交付。",
      act: st.version && st.version.canPublish ? { label:"记录发布", tool:"actual" } : { label:"查看发布", tab:"releases" } });
  }
  if(num(extra.note.pending) > 0){
    list.push({ icon:"note", tone:"warn", title:"交付说明有 " + num(extra.note.pending) + " 处对外表述待确认",
      sub:"确认后才会出现在导出的对外版本中；已确认的可撤回。",
      act:{ label:"去确认", delivery:true } });
  }
  var noEst = st.tasks.filter(function(t){ return !isDone(t) && !estOf(t); }).length;
  if(noEst){
    list.push({ icon:"clock", tone:"info", title:noEst + " 项工作项未估时",
      sub:"估时缺失会影响工时统计与就绪检查口径。", act:{ label:"去处理", tab:"scope" } });
  }
  var uncovered = num(ck.demandsTotal) ? Math.max(0, num(ck.demandsTotal) - num(ck.demandsCovered)) : 0;
  if(uncovered){
    list.push({ icon:"demand", tone:"info", title:uncovered + " 个需求尚未关联用例",
      sub:"需求至少关联一条用例才算覆盖；发布检查会按覆盖缺口提醒。", act:{ label:"去补用例", uncovered:true } });
  }
  return list;
}
function nextPanelHTML(){
  var items = homeNextSteps();
  var body = items.length
    ? '<ul class="vd-next">' + items.map(function(it){
        var a = it.act || {}, attrs = "", cls = " ghost";
        if(a.delivery) attrs = " data-vd-delivery";
        else if(a.uncovered) attrs = " data-vd-uncovered";
        else if(a.tool){ attrs = ' data-vd-tool="' + esc(a.tool) + '"'; if(a.tool === "actual") cls = " primary"; }
        else if(a.tab){ attrs = ' data-vd-tab="' + esc(a.tab) + '"'; }
        return '<li class="vd-next-row is-' + esc(it.tone || "info") + '">'
          + '<span class="vd-next-ic">' + icon(it.icon, 14) + '</span>'
          + '<div class="vd-next-tx"><b>' + esc(it.title) + '</b><span>' + esc(it.sub) + '</span></div>'
          + (a.label ? '<button class="btn sm' + cls + '" type="button"' + attrs + '>' + esc(a.label) + '</button>' : "")
          + '</li>';
      }).join("") + '</ul>'
    : '<div class="vd-next-empty">' + icon("check", 15) + '<span>没有待处理事项：计划、记录与交付说明都齐了。</span></div>';
  var head = '<div class="panel-head vd-next-head"><h3>下一步</h3>'
    + '<span class="vd-next-hint">系统按当前状态排序，处理完自动消失</span>'
    + (items.length > 1 ? '<span class="meta-right"><button class="btn sm ghost" type="button" data-vd-next-toggle>全部收起</button></span>' : "")
    + '</div>';
  return '<section class="panel vd-panel vd-next-panel">' + head + body + '</section>';
}
function chainStepHTML(n, title, sub, state){
  return '<div class="vd-chain-step is-' + state + '">'
    + '<span class="vd-chain-dot">' + (state === "done" ? icon("check", 12) : n) + '</span>'
    + '<div class="vd-chain-tx"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></div></div>';
}
function chainPanelHTML(){
  if(releaseScopeBlocked()) return panel("发布链路", "", releaseScopeNoteHTML());
  var plans = extra.plans.rows || [];
  var recs = extra.records.rows || [];
  var prod = homeProdRecords();
  var note = extra.note.rows;
  var plan = plans[0];
  var s1 = !!plans.length ? "done" : "current";
  var s2 = prod.length ? "done" : (plans.length ? "current" : "todo");
  var s3 = note && !num(extra.note.pending) ? "done" : (prod.length ? "current" : "todo");
  var d1 = plan
    ? plans.length + " 个计划「" + homePlanLabel(plan) + "」· " + planStatusName(plan.status)
      + (plan.plannedAt ? " · 窗口 " + fmtReleaseTime(plan.plannedAt).slice(0, 16) : "")
    : "还没有发布计划：先定窗口，把要一起发的版本勾进来。";
  var lastRec = recs.slice().sort(function(a, b){
    return String(b.occurredAt || "").localeCompare(String(a.occurredAt || ""));
  })[0];
  var d2 = prod.length
    ? "已记录 " + recs.length + " 次（生产成功 " + prod.length + "）" + (lastRec ? " · 最近 " + fmtReleaseTime(lastRec.occurredAt).slice(5, 16) : "")
    : (plans.length ? "下一步：窗口内登记一次生产发布" : "有计划后才进入执行与记录");
  var d3 = note
    ? (num(extra.note.pending) ? "草稿已生成，" + num(extra.note.pending) + " 处对外表述待确认" : "对外表述已确认，可导出交付报告")
    : "还没有交付说明；有生产成功记录后可一键生成";
  return '<section class="panel vd-panel vd-chain-panel">'
    + '<div class="panel-head"><h3>发布链路</h3><span class="meta-right">日程存计划，记录存事实'
    + '<button class="vd-linkbtn" type="button" data-vd-tab="releases">查看发布页</button></span></div>'
    + '<div class="vd-chain">'
    + chainStepHTML(1, "制作发布计划", d1, s1)
    + chainStepHTML(2, "执行并记录发布", d2, s2)
    + chainStepHTML(3, "确认交付说明", d3, s3)
    + '</div></section>';
}
/* 发布计划的留痕只有 action=release_plan + before/after 快照，动态里要还原成人话 */
function feedPlanText(after, before){
  var name = (releasePlanNoText(after.planNo) || "发布计划") + " · " + releaseEnvironmentName(after.environment || "production");
  if(!before) return "创建发布计划「" + name + "」";
  if(after.status !== before.status){
    if(after.status === "ready") return "将发布计划「" + name + "」标记为就绪";
    if(after.status === "completed") return "完成发布计划「" + name + "」";
    if(after.status === "canceled") return "取消发布计划「" + name + "」";
    if(after.status === "draft") return "将发布计划「" + name + "」退回草稿";
  }
  return "更新发布计划「" + name + "」";
}
function logActionText(l){
  if(l.action === "release_plan"){
    try{
      var cd = typeof l.changeData === "string" ? JSON.parse(l.changeData) : (l.changeData || {});
      if(cd.after) return feedPlanText(cd.after, cd.before);
    }catch(e){ /* 旧数据没有旁路快照，退回通用文案 */ }
    return "更新发布计划";
  }
  return LOG_NAME[l.action] || String(l.action || "").replace(/_/g, " ");
}
function feedPanelHTML(){
  var rows = [];
  (extra.records.rows || []).forEach(function(r){
    var who = r.executorName || "系统";
    if(recordEligible(r)) rows.push({ t:r.occurredAt, who:who, tone:"ok",
      text:"登记生产发布成功" + (num(r.publishedCount) ? " · " + num(r.publishedCount) + " 项上线" : "") });
    else if(r.result === "failed") rows.push({ t:r.occurredAt, who:who, tone:"bad", text:"登记发布失败" });
    else rows.push({ t:r.occurredAt, who:who, tone:"", text:"登记" + releaseEnvironmentName(r.environment) + "发布" });
  });
  (extra.log.rows || []).forEach(function(l){
    rows.push({ t:l.createdAt, who:l.actorName || "系统", tone:"", text:logActionText(l) });
  });
  rows = rows.filter(function(r){ return r.t; })
    .sort(function(a, b){ return String(b.t).localeCompare(String(a.t)); }).slice(0, 6);
  if(!rows.length){
    return panel("最近动态", "", '<p class="hint">还没有动态；创建、调整范围、发布与确认都会出现在这里。</p>');
  }
  return panel("最近动态", "", '<ul class="vd-feed">' + rows.map(function(r){
    return '<li class="vd-feed-item"><span class="vd-feed-dot ' + esc(r.tone) + '"></span>'
      + '<span class="vd-feed-tx"><b>' + esc(r.who) + '</b> ' + esc(r.text) + '</span>'
      + '<span class="vd-feed-time">' + esc(fmtReleaseTime(r.t).slice(5, 16)) + '</span></li>';
  }).join("") + '</ul>');
}
/* 相关人员并集：手动名单 + 工作项负责人 + 提测收件人，手动名单优先占位 */
function memberPeople(slot){
  var out = [], seen = {};
  ["manual", "owners", "testers"].forEach(function(k){
    ((slot && slot.rows && slot.rows[k]) || []).forEach(function(r){
      var key = r.userId || ("name:" + (r.userName || ""));
      if(seen[key]) return;
      seen[key] = 1;
      out.push(r);
    });
  });
  return out;
}
function memberName(r){ return r.userName || r.userId || "未知成员"; }
function memberOrg(r){
  return [r.companyName, r.department, r.jobTitle].filter(Boolean).join(" · ");
}
function memberStackHTML(people){
  if(!people.length) return "";
  return '<span class="vd-avatar-stack">'
    + people.slice(0, 5).map(function(r){ return avatarHTML(memberName(r)); }).join("")
    + (people.length > 5 ? '<span class="vd-avatar-more">+' + (people.length - 5) + '</span>' : '')
    + '</span>';
}
function infoPanelHTML(){
  var v = st.version || st.stat || {};
  var remain = "";
  var target = dateText(v.targetDate);
  if(target){
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var days = Math.round((new Date(target + "T00:00:00").getTime() - today.getTime()) / 86400000);
    remain = days > 0 ? "（剩余 " + days + " 天）" : days < 0 ? "（逾期 " + (-days) + " 天）" : "（今天到期）";
  }
  var branchNames = ((st.stat || {}).branches || []).map(function(b){ return b.name; }).filter(Boolean);
  var branchText = branchNames.length
    ? branchNames.slice(0, 2).join("、") + (branchNames.length > 2 ? " 等 " + branchNames.length + " 个" : "")
    : "未关联";
  var slot = extra.members, people = memberPeople(slot), total = slot.rows ? num(slot.rows.totalCount) : null;
  var memHTML;
  if(slot.error) memHTML = '<span class="vd-member-fail">名单加载失败</span>';
  else if(total === null) memHTML = '<span class="vd-member-fail">加载中…</span>';
  else if(!total) memHTML = slot.rows.canManage
    ? '<button class="btn sm ghost" type="button" data-vd-members>添加相关人员</button>'
    : '<span class="vd-member-fail">暂无相关人员</span>';
  else memHTML = '<span class="vd-member-entry">' + memberStackHTML(people)
    + '<b>' + esc(total) + ' 人</b>'
    + '<button class="btn sm" type="button" data-vd-members>' + (slot.rows.canManage ? "管理" : "查看") + '</button></span>';
  var rows = [
    { label:"所属项目", html:esc(reqNameById(st.reqId) || "—") },
    { label:"目标日期", html:esc((target || "未设置") + (remain || "")) },
    { label:"相关人员", html:memHTML, cls:"vd-info-members" },
    { label:"关联分支", html:esc(branchText) },
    { label:"创建于", html:esc(dateText(v.createdAt) || "—") }
  ];
  return panel("版本信息", "", '<dl class="vd-info">' + rows.map(function(r){
    return '<div' + (r.cls ? ' class="' + r.cls + '"' : '') + '><dt>' + esc(r.label) + '</dt><dd>' + r.html + '</dd></div>';
  }).join("") + '</dl>');
}
/* ==================== 相关人员名单 ==================== */
function memberGroupHTML(title, hint, rows, kind, canManage, total){
  rows = rows || [];
  var inner;
  if(!rows.length){
    inner = '<p class="vd-member-empty">' + (kind === "manual"
      ? "还没有手动加入的成员；工作项负责人与提测收件人会自动出现，其他协作人可手动添加。"
      : "暂无。") + '</p>';
  }else{
    inner = '<div class="vd-member-list">' + rows.map(function(r){
      var name = memberName(r);
      var org = memberOrg(r);
      var sub = kind === "manual"
        ? "由 " + (r.addedByName || "—") + " 添加" + (r.createdAt ? " · " + dateText(r.createdAt) : "")
        : kind === "owners" ? "工作项负责人" : "提测收件人";
      return '<div class="vd-member-row">' + avatarHTML(name)
        + '<span class="vd-member-tx"><b>' + esc(name) + '</b>'
        + (org ? '<i class="vd-member-org">' + esc(org) + '</i>' : '')
        + '<i>' + esc(sub) + '</i></span>'
        + (kind === "manual" && canManage && r.userId
          ? '<button class="icon-btn sm" type="button" data-vd-member-remove="' + esc(r.userId) + '" title="移出名单" aria-label="移出 ' + esc(name) + '">' + icon("close", 13) + '</button>'
          : "")
        + '</div>';
    }).join("") + '</div>';
  }
  return '<section class="vd-member-sec"><div class="vd-member-sec-h">'
    + '<h4>' + esc(title) + '<span class="tag ghost">' + (total != null ? total : rows.length) + ' 人</span></h4>'
    + (hint ? '<span class="vd-member-hint">' + esc(hint) + '</span>' : "") + '</div>' + inner + '</section>';
}
function membersSheetHTML(d, canManage){
  var footHint = canManage
    ? "提醒只发给当前相关人员，操作人自己不会收到"
    : "仅项目负责人或具备发布维护权限的成员可调整名单；版本发布或终态后名单锁定";
  var hasMore = !!(d.manualHasMore || d.ownersHasMore || d.testersHasMore);
  var more = hasMore
    ? '<div class="vd-side-more" style="padding:8px 0;text-align:center"><button class="btn sm" type="button" data-vd-members-more'
      + (d._moreLoading ? " disabled" : "") + '>' + (d._moreLoading ? "加载中…" : "加载更多名单") + '</button></div>'
    : "";
  return '<div class="sheet vd-member-sheet">'
    + '<div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2 id="vdMembersTitle">相关人员</h2>'
    + '<div class="desc">' + esc((reqNameById(st.reqId) || "项目") + " · " + versionName() + " · 共 " + num(d.totalCount) + " 人") + '</div>'
    + '</div><button class="icon-btn sm" type="button" data-vd-members-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">'
    + '<p class="vd-add-intro">相关人员 = 手动名单 + 工作项负责人 + 提测收件人；范围变化、发布与逾期提醒会同时发给这三类人。</p>'
    + memberGroupHTML("手动名单", canManage ? "可增删，仅限本空间且对项目可见的成员" : "只读", d.manual, "manual", canManage, d.manualTotal)
    + memberGroupHTML("工作项负责人", "自动派生 · 随版本工作项实时变化", d.owners, "owners", canManage, d.ownersTotal)
    + memberGroupHTML("提测收件人", "自动派生 · 历轮提测的接收人", d.testers, "testers", canManage, d.testersTotal)
    + more
    + '</div>'
    + '<div class="sheet-foot"><span class="hint">' + esc(footHint) + '</span><span style="flex:1"></span>'
    + '<button class="btn" type="button" data-vd-members-remind' + (canManage && num(d.totalCount) ? "" : " disabled") + '>提醒相关人员</button>'
    + (canManage ? '<button class="btn primary" type="button" data-vd-members-add>添加人员</button>' : "")
    + '</div></div>';
}
function loadMoreMembers(layer){
  var slot = extra.members, d = slot && slot.rows;
  if(!d || d._moreLoading) return;
  if(!(d.manualHasMore || d.ownersHasMore || d.testersHasMore)) return;
  d._moreLoading = true;
  layer.innerHTML = membersSheetHTML(d, d.canManage === true);
  var nextOffset = num(d.offset) + num(d.limit || 20);
  API.get("/api/versions/" + encodeURIComponent(st.id) + "/members", { offset: nextOffset, limit: num(d.limit) || 20 }).then(function(next){
    d._moreLoading = false;
    if(!next || !document.body.contains(layer)) return;
    function merge(group, rows){
      var seen = {};
      (group || []).forEach(function(r){ seen[r.userId || r.userName] = 1; });
      (rows || []).forEach(function(r){
        var k = r.userId || r.userName;
        if(seen[k]) return;
        seen[k] = 1;
        group.push(r);
      });
    }
    d.manual = d.manual || []; d.owners = d.owners || []; d.testers = d.testers || [];
    merge(d.manual, next.manual); merge(d.owners, next.owners); merge(d.testers, next.testers);
    d.offset = num(next.offset); d.limit = num(next.limit) || d.limit;
    d.manualHasMore = !!next.manualHasMore; d.ownersHasMore = !!next.ownersHasMore; d.testersHasMore = !!next.testersHasMore;
    d.manualTotal = next.manualTotal != null ? next.manualTotal : d.manualTotal;
    d.ownersTotal = next.ownersTotal != null ? next.ownersTotal : d.ownersTotal;
    d.testersTotal = next.testersTotal != null ? next.testersTotal : d.testersTotal;
    if(next.totalCount != null) d.totalCount = next.totalCount;
    layer.innerHTML = membersSheetHTML(d, d.canManage === true);
  }, function(ex){
    d._moreLoading = false;
    if(document.body.contains(layer)) layer.innerHTML = membersSheetHTML(d, d.canManage === true);
    toast((ex && ex.message) || "加载更多名单失败", "bad");
  });
}
function openMembersSheet(){
  if(!st.id) return;
  var slot = extra.members;
  /* 名单是懒加载：还没取过就现在补取，避免用户点开时只看到「加载中」 */
  if(!slot.rows && !slot.loading && !slot.error) ensureSide("members");
  if(slot.error){ toast(slot.error, "bad"); return; }
  if(!slot.rows){ toast("名单还在加载，请稍后重试", "warn"); return; }
  dismissToasts();
  var d = slot.rows, canManage = d.canManage === true;
  var layer = document.createElement("div");
  layer.className = "modal-layer side";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "vdMembersTitle");
  layer.innerHTML = membersSheetHTML(d, canManage);
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 200); };
  UI.openModal(layer);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-vd-members-x]")){ UI.closeModal(layer); return; }
    var rm = e.target.closest("[data-vd-member-remove]");
    if(rm){ removeVersionMember(rm.getAttribute("data-vd-member-remove"), rm, layer); return; }
    if(e.target.closest("[data-vd-members-more]")){ loadMoreMembers(layer); return; }
    if(e.target.closest("[data-vd-members-add]")){ openMemberPicker(layer); return; }
    var remind = e.target.closest("[data-vd-members-remind]");
    if(remind && !remind.disabled){ remindVersionMembers(remind); }
  });
}
function removeVersionMember(userId, btn, layer){
  UI.showConfirm({ title:"移出相关人员", danger:true, okText:"移出",
    msg:"移出后该成员不再收到本版本的范围、发布与逾期提醒；作为工作项负责人或提测收件人的自动身份不受影响。" })
    .then(function(ok){
      if(!ok) return;
      btn.disabled = true;
      API.del("/api/versions/" + encodeURIComponent(st.id) + "/members/" + encodeURIComponent(userId)).then(function(){
        UI.closeModal(layer);
        toast("已移出名单", "ok");
        reload();
      }, function(ex){ btn.disabled = false; toast(ex.message || "移出失败", "bad"); });
    });
}
function remindVersionMembers(btn){
  btn.disabled = true;
  API.post("/api/versions/" + encodeURIComponent(st.id) + "/members/remind", {}).then(function(res){
    btn.disabled = false;
    var n = num(res && res.recipients), delivered = num(res && res.delivered);
    toast("已提醒 " + n + " 人" + (delivered < n ? "，其中 " + (n - delivered) + " 人关闭了通知未送达" : ""), "ok");
  }, function(ex){
    btn.disabled = false;
    toast(ex.message || "提醒发送失败", "bad");
  });
}
function openMemberPicker(parentLayer){
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!wsId || !st.reqId){ toast("缺少项目上下文，无法加载成员", "bad"); return; }
  var existing = {};
  API.getAllPagedGroups("/api/versions/" + encodeURIComponent(st.id) + "/members", {}, ["manual"]).then(function(rs){
    ((rs && rs.manual) || []).forEach(function(r){ if(r.userId) existing[r.userId] = 1; });
    return import("../lib/member-labels.js").then(function(m){
      return m.loadProjectMembers(wsId, st.reqId);
    });
  }).then(function(data){
    if(!alive(st.seq) || activeView !== "version") return;
    var rows = ((data && data.members) || []).filter(function(m){ return m && m.userId && !existing[m.userId]; });
    var layer = document.createElement("div");
    layer.className = "modal-layer side";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-labelledby", "vdMemberPickTitle");
    function rowHTML(m){
      var name = m.displayName || m.username || m.userId;
      var org = [(m.companyName || "未标注公司"), (m.effectiveRoleTitle || m.roleTitle || m.jobTitle || "未设岗位")].join(" · ");
      var key = (name + " " + (m.username || "")).toLowerCase();
      return '<label class="vd-pick-row" data-vd-member-row data-key="' + esc(key) + '">'
        + '<input type="checkbox" data-vd-member-pick="' + esc(m.userId) + '">'
        + '<span class="tx"><b>' + esc(name) + '</b><i>' + esc(org) + '</i></span>'
        + '<span class="tag ghost">' + esc(m.access === "test" ? "可测试" : "成员") + '</span></label>';
    }
    layer.innerHTML = '<div class="sheet vd-add-sheet">'
      + '<div class="sheet-head"><div style="flex:1;min-width:0">'
      + '<h2 id="vdMemberPickTitle">添加相关人员</h2>'
      + '<div class="desc">' + esc((reqNameById(st.reqId) || "项目") + " · " + versionName() + " · 仅本空间成员") + '</div>'
      + '</div><button class="icon-btn sm" type="button" data-vd-members-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
      + '<div class="sheet-body">'
      + '<p class="vd-add-intro">只列本项目花名册里可见的成员；工作项负责人与提测收件人已自动纳入，无需重复添加。加入后会收到本版本的范围、发布与逾期提醒。</p>'
      + '<input class="input" data-vd-member-q type="search" placeholder="搜索姓名或账号" autocomplete="off">'
      + '<div class="vd-pick-head"><span data-vd-member-count></span>'
      + '<button class="lnk" type="button" data-vd-member-all>全选 / 全不选</button></div>'
      + '<div class="vd-pick-list vd-sub-list">' + (rows.map(rowHTML).join("")
        || '<div class="vd-test-mini-empty"><span>项目花名册里没有可加入的成员：先让协作人加入空间并授权该项目。</span></div>') + '</div>'
      + '</div>'
      + '<div class="sheet-foot"><span class="hint">加入时可多选；已加入的人不会重复出现</span><span style="flex:1"></span>'
      + '<button class="btn" type="button" data-vd-members-x>取消</button>'
      + '<button class="btn primary" type="button" data-vd-member-confirm' + (rows.length ? "" : " disabled") + '>确认添加</button>'
      + '</div></div>';
    document.body.appendChild(layer);
    layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 200); };
    UI.openModal(layer);
    function picked(){
      return Array.prototype.map.call(layer.querySelectorAll("[data-vd-member-pick]:checked"), function(el){
        return el.getAttribute("data-vd-member-pick");
      });
    }
    function sync(){
      var count = picked().length;
      layer.querySelector("[data-vd-member-count]").textContent = "已选 " + count + " / " + rows.length + " 人";
      layer.querySelector("[data-vd-member-confirm]").disabled = !count;
    }
    layer.addEventListener("change", function(e){
      if(e.target.matches("[data-vd-member-pick]")) sync();
    });
    layer.addEventListener("input", function(e){
      if(!e.target.matches("[data-vd-member-q]")) return;
      var q = e.target.value.trim().toLowerCase();
      layer.querySelectorAll("[data-vd-member-row]").forEach(function(el){
        el.hidden = !!q && el.getAttribute("data-key").indexOf(q) === -1;
      });
    });
    layer.addEventListener("click", function(e){
      if(e.target.closest("[data-vd-members-x]")){ UI.closeModal(layer); return; }
      if(e.target.closest("[data-vd-member-all]")){
        var boxes = layer.querySelectorAll("[data-vd-member-pick]");
        var allOn = boxes.length && Array.prototype.every.call(boxes, function(b){ return b.checked; });
        Array.prototype.forEach.call(boxes, function(b){ b.checked = !allOn; });
        sync();
        return;
      }
      var go = e.target.closest("[data-vd-member-confirm]");
      if(!go || go.disabled) return;
      var ids = picked();
      if(!ids.length){ toast("请至少选择一位成员", "warn"); return; }
      go.disabled = true;
      API.post("/api/versions/" + encodeURIComponent(st.id) + "/members", { userIds:ids }).then(function(){
        UI.closeModal(layer);
        if(parentLayer) UI.closeModal(parentLayer);
        toast("已加入 " + ids.length + " 位相关人员", "ok");
        reload();
      }, function(ex){
        go.disabled = false;
        toast(ex.message || "加入失败", "bad");
      });
    });
    sync();
  }).catch(function(ex){ toast(ex.message || "加载项目成员失败", "bad"); });
}
function startCardHTML(){
  var demands = (extra.demands.rows || []).length;
  var tasks = st.tasks.length;
  function step(n, title, sub, state, label, attrs, reason, foot){
    return '<div class="vd-start-step is-' + state + '">'
      + '<span class="vd-start-no">' + n + '</span>'
      + '<div class="vd-start-tx"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></div>'
      + (attrs || state !== "current"
        ? '<button class="btn sm' + (state === "current" ? " primary" : "") + '" type="button"'
          + (attrs || " disabled") + '>' + esc(label) + '</button>'
        : "")
      + (reason ? '<em class="vd-start-reason">' + esc(reason) + '</em>' : "")
      + (foot ? '<em class="vd-start-foot">' + esc(foot) + '</em>' : "")
      + '</div>';
  }
  return '<section class="panel vd-panel vd-start">'
    + '<div class="panel-head vd-start-head"><h3>从这个版本开始</h3>'
    + '<span class="vd-start-hint">完成后下一步会自动出现在这里；不需要一次做完</span></div>'
    + '<div class="vd-start-list">'
    + step(1, "添加需求", "写清「这次要做什么业务、做到什么程度算完成」。可以从 Word 导入已有 PRD。",
        "current", "添加需求", writable() && !readOnly() ? " data-vd-add-demand" : " data-vd-goto-demands", "", "当前 " + demands + " 个，建议 3–10 个")
    + step(2, "拆解工作项", "把需求拆成「具体做什么、谁来做」的任务；已有工作项也可以直接带入本版本。",
        "todo", "添加工作项", writable() && !readOnly() ? " data-vd-add-items" : "", "",
        demands ? "当前 " + demands + " 个，建议 3–10 个" : "还没有需求，可直接新建或从其他版本带入")
    + step(3, "制作发布计划", "确定发布窗口与环境，就绪检查通过后到点执行并记录。",
        tasks ? "todo" : "locked", "新建发布计划", tasks ? ' data-vd-new-plan' : "", tasks ? "" : "先拆解工作项")
    + '</div></section>';
}
function homeHTML(){
  var hasContent = st.tasks.length > 0
    || !!(extra.demands.rows && extra.demands.rows.length)
    || !!(extra.plans.rows && extra.plans.rows.length);
  /* 主数据先到、侧栏还在路上时先出骨架，避免先闪一屏「还没有内容」 */
  if(!hasContent && (!extra.demands.rows || !extra.plans.rows)) return UI.skeletonRows(3);
  var body = !hasContent ? startCardHTML() : '<div class="vd-home">'
    + (releaseScopeBlocked() ? releaseScopeNoteHTML() : "")
    + '<div class="pgrid vd-home-kpis">' + homeKpisHTML() + '</div>'
    + '<div class="vd-home-cols">'
    + '<div class="vd-home-main">' + nextPanelHTML() + chainPanelHTML() + coverageReleasePanel() + '</div>'
    + '<aside class="vd-home-side">' + feedPanelHTML() + infoPanelHTML() + '</aside>'
    + '</div></div>';
  /* 评论不再单独占页签：并入概览底部，空版本也能先读讨论 */
  return body + commentsHTML();
}

/* ==================== 概览（工时与构成深页） ==================== */

function cell(value, label, tone, drill, help){
  var style = tone ? ' class="vd-' + tone + '"' : "";
  var inner;
  if(drill){
    inner = '<button type="button" class="pcell drillable" data-vd-drill="' + esc(drill) + '" title="在工作项页查看该口径明细">'
      + '<b' + style + '>' + value + '</b><span>' + esc(label) + '</span></button>';
  } else {
    inner = '<div class="pcell"><b' + style + '>' + value + '</b><span>' + esc(label) + '</span></div>';
  }
  if(!help) return inner;
  return '<div class="vd-cell-wrap">' + inner
    + caliberMarkHTML(help.key, !!help.warn, "查看「" + label + "」口径") + '</div>';
}
/* 空版本引导卡（P2-14）：版本还没排入工作项时，用一张引导卡替代全是 0 的空仪表，
   把「下一步该做什么」直接递到手里。按钮复用 data-vd-tool 委托，与页头操作同源。 */
function emptyVersionGuideHTML(){
  var canEdit = writable() && !readOnly();
  var slot = extra.members, total = slot && slot.rows ? num(slot.rows.totalCount) : null;
  var memberLabel = total ? "相关人员 " + total + " 人" : "相关人员";
  /* 空版本也要能看名单并提醒：成员入口不依赖工作项，此时它往往是唯一的「相关人」入口 */
  var acts = '<div class="gc-acts">'
    + (canEdit
      ? '<button class="btn sm primary" type="button" data-vd-tool="tasks">添加工作项</button>'
        + '<button class="btn sm" type="button" data-vd-tool="edit">' + icon("edit", 13) + ' 编辑版本</button>'
      : "")
    + '<button class="btn sm' + (canEdit ? "" : " primary") + '" type="button" data-vd-members>' + esc(memberLabel) + '</button>'
    + '</div>';
  return '<div class="guide-card vd-empty-guide">'
    + '<span class="gc-ic">' + icon("layers", 18) + '</span>'
    + '<div class="gc-tx"><b>这个版本还没有工作项</b>'
    + (canEdit
      ? '先把要交付的工作项加进来：可从需求拆解、直接新建，或从其他版本带入。'
      : '该版本尚未排入工作项，暂无可展示的进度与工时。')
    + '</div>'
    + acts
    + '</div>';
}
function overviewHTML(){
  var s = st.stat || {};
  /* 空版本（还没排入任何工作项）：不铺开 6 KPI + 多面板的空仪表，折叠为单引导卡（P2-14） */
  if(!st.tasks.length) return emptyVersionGuideHTML();
  var moving = st.tasks.filter(function(t){ return !isDone(t) && actOf(t) > 0; }).length;
  var cells = [
    cell(st.tasks.length, "版本工作项", "", "all"),
    cell(num(s.doneCount), "已完成", "ok", "done"),
    cell(num(moving), "进行中", "", "moving"),
    cell(pctText(s.deviationPct), "整体偏差", devTone(s.deviationPct), "deviation", { key:"version.variance", warn:true }),
    cell(s.onTimePct === null || s.onTimePct === undefined ? "—" : s.onTimePct + "%", "准时完成率", "", "ontime", { key:"version.onTime" })
  ];
  var demandCount = num(s.demandCount);
  cells.push('<button type="button" class="pcell drillable" data-vd-tab="demands" title="查看排到该版本的需求">'
    + '<b>' + demandCount + '</b><span>已排需求</span></button>');
  var kpis = '<div class="pgrid vd-kpis">' + cells.join("") + '</div>'
    + (st.tasks.some(function(t){ return t._pre; })
      ? '<p class="foot-note vd-caliber">范围 = 该版本绑定的工作项，含首版上线前未绑版本的折算项（行内标注）。</p>'
      : "");
  return kpis
    + hoursCardHTML()
    + '<div data-vd-stage-wrap>' + stageInlineHTML() + '</div>'
    + progressPanel()
    + commitmentPanel()
    + milestonePanel()
    + branchPanel()
    + deliveryPanel()
    + lifecyclePanel();
}
function progressPanel(){
  var total = st.tasks.length;
  var done = st.tasks.filter(isDone).length;
  var over = st.tasks.filter(isOver).length;
  var idle = st.tasks.filter(function(t){ return !isDone(t) && actOf(t) === 0; }).length;
  var pct = total ? Math.round(done * 100 / total) : 0;
  var seg = [
    { key:"done", label:"已完成", n:done, color:"var(--success)" },
    { key:"moving", label:"进行中", n:total - done - idle, color:"var(--info)" },
    { key:"idle", label:"未开始", n:idle, color:"var(--border-strong)" }
  ];
  var bar = seg.map(function(g){
    if(!g.n) return "";
    return '<i style="width:' + (g.n * 100 / total) + '%;background:' + g.color + '" title="' + esc(g.label + " " + g.n + " 项") + '"></i>';
  }).join("");
  var legend = seg.map(function(g){
    if(!g.n) return "";
    return '<button class="vd-lg vd-lg-btn" type="button" data-vd-drill="' + g.key + '" title="在工作项页查看「' + esc(g.label) + '」明细">'
      + '<i style="background:' + g.color + '"></i>' + esc(g.label) + ' <b>' + g.n + '</b></button>';
  }).join("");
  /* 百分比是完成率，色条是范围构成：两者口径不同，各自标注，避免「0% 却填了大半」的误读 */
  var aria = seg.map(function(g){ return g.label + " " + g.n + " 项"; }).join("，");
  var inner = (total
    ? '<div class="vd-progress">'
      + '<span class="vd-pct"><b>' + pct + '%</b><small>完成率</small></span>'
      + '<span class="vd-bar-wrap"><small class="vd-bar-cap">范围构成</small>'
      + '<span class="vd-bar" role="img" aria-label="' + esc("范围构成：" + aria) + '">' + bar + '</span></span>'
      + '</div>'
      + '<div class="vd-legend">' + legend
      + (over ? '<button class="vd-lg vd-lg-btn vd-lg-danger" type="button" data-vd-drill="over" title="在工作项页查看「已逾期」明细"><i style="background:var(--danger)"></i>已逾期 <b>' + over + '</b></button>' : "")
      + '</div>'
    : '<p class="hint">该版本还没有工作项，点「添加工作项」添加，或在工作项抽屉里选择计划版本。</p>');
  return panel("范围进度", '<span class="meta-right">' + (total ? done + " / " + total + " 项已完成" : "") + '</span>', inner);
}
function commitmentPanel(){
  var c = (st.stat || {}).commitment;
  if(!c){
    return panel("承诺基线", "", '<p class="hint">还没有基线。开始开发时会冻结当时的范围与预估，之后新增 / 移出都与它对比。</p>');
  }
  var rows = [
    ["冻结范围", num(c.taskCount) + " 项", "预估 " + hours(c.estimateMinutes), "version.commit.scope", false],
    ["基线完成", (c.donePct === null || c.donePct === undefined ? "—" : c.donePct + "%"), num(c.doneCount) + " 项已完成", "version.commit.done", true],
    ["启动后新增", num(c.addedCount) + " 项", c.addedEstimateMinutes ? "预估 " + hours(c.addedEstimateMinutes) : "无新增预估", "version.commit.added", false],
    ["基线移出", num(c.removedCount) + " 项", c.removedEstimateMinutes ? "预估 " + hours(c.removedEstimateMinutes) : "无移出预估", "version.commit.removed", true]
  ];
  var inner = '<div class="vd-cmp">' + rows.map(function(r, i){
    var tone = i === 2 && num(c.addedCount) ? " vd-warn-text" : (i === 3 && num(c.removedCount) ? " vd-bad-text" : "");
    return '<div class="vd-cmp-cell"><span class="caliber-label">' + esc(r[0])
      + caliberMarkHTML(r[3], r[4], "查看「" + r[0] + "」口径")
      + '</span><b class="' + tone.trim() + '">' + esc(r[1]) + '</b><small>' + esc(r[2]) + '</small></div>';
  }).join("") + '</div>';
  return panel("承诺基线", "", inner);
}
function milestonePanel(){
  var list = st.milestones.filter(function(m){ return m.kind === "version" && m.versionId === st.id && m.status !== "canceled"; });
  if(!list.length){
    /* 空态给出口：知道里程碑在驾驶舱创建，也要能一键过去 */
    return panel("里程碑", "", '<p class="hint">该版本没有关联里程碑。里程碑在项目驾驶舱里创建与达成。</p>'
      + '<button class="btn sm ghost" type="button" data-vd-project>去项目驾驶舱</button>');
  }
  var names = { achieved:"已达成", achieved_rolled_back:"已达成 · 已回滚", evidence_missing:"证据缺失", overdue:"已延期", pending:"未达成" };
  var body = list.map(function(m){
    var tone = m.status === "achieved" ? "tag-success"
      : m.status === "overdue" ? "tag-danger"
      : (m.status === "evidence_missing" || m.status === "achieved_rolled_back") ? "tag-warning" : "ghost";
    return '<tr data-vd-milestone="' + esc(m.id) + '" tabindex="0" title="查看里程碑详情与达成证据">'
      + '<td>' + esc(m.name || "里程碑") + '</td>'
      + '<td><span class="tag ' + tone + '">' + esc(names[m.status] || m.status) + '</span></td>'
      + '<td class="num">' + esc(dateText(m.targetDate) || "—") + '</td>'
      + '<td class="num">' + esc(dateText(m.achievedAt) || "—") + '</td>'
      + '<td class="num">' + num(m.releaseCount) + '</td></tr>';
  }).join("");
  return panel("里程碑", '',
    tableWrap('<th>里程碑</th><th>状态</th><th class="num">目标日</th><th class="num">达成日</th><th class="num">生产成功</th>', body));
}
function catName(id){
  if(!id) return "未分类";
  var hit = st.cats.filter(function(c){ return c.id === id; })[0];
  return hit ? hit.name : "未分类";
}
function catColor(id){
  var hit = st.cats.filter(function(c){ return c.id === id; })[0];
  return (hit && hit.color) || "var(--palette-8)";
}

/* ==================== 工时卡与工时构成 ====================
   顶层只保留「预估 / 实际」两侧，构成收进弹层：预估按现有字段拆类型 / 模块 / 负责人 / 需求 / 工作项，
   实际拆成员 / 类型 / 模块 / 工作项 / 计时窗口。类型只是阶段的近似观察，不新增字段。 */

var TYPE_PROXY = {
  story:{ label:"需求", proxy:"设计 / 分析", color:"var(--plum)" },
  task:{ label:"任务", proxy:"开发", color:"var(--primary)" },
  bug:{ label:"缺陷", proxy:"测试 / 修复", color:"var(--danger)" },
  epic:{ label:"史诗", proxy:"规划 / 拆解", color:"var(--palette-3)" },
  other:{ label:"其他", proxy:"未分类", color:"var(--palette-8)" }
};
var TYPE_ORDER = ["story","task","bug","epic"];
var HOUR_TABS = {
  estimate:[["type","类型"],["cat","分类"],["owner","负责人"],["demand","需求"],["items","工作项"]],
  actual:[["owner","成员"],["type","类型"],["cat","分类"],["items","工作项"],["window","计时窗口"]]
};
var UNLINKED_DEMAND = "__unlinked__";
var hourSheet = null;

function hourText(v){ var m = num(v); return m ? fmtMinutesShort(m) : "0h"; }
function hourPct(v, total){ return total ? Math.round(v * 1000 / total) / 10 : 0; }
function hourPctText(v, total){
  var p = hourPct(v, total);
  return (p % 1 ? p.toFixed(1) : String(p)) + "%";
}
function estTotal(){ return st.tasks.reduce(function(a, t){ return a + estOf(t); }, 0); }
function actTotal(){ return st.tasks.reduce(function(a, t){ return a + actOf(t); }, 0); }
function avgDoneText(){
  var v = (st.stat || {}).avgTaskMinutes;
  return (v === null || v === undefined) ? "—" : fmtMinutesShort(v);
}
function hourTagHTML(type){
  var p = TYPE_PROXY[type] || TYPE_PROXY.other;
  return '<span class="vd-h-tag ' + esc(type || "other") + '">' + esc(p.label) + '</span>';
}

/* 阶段投入：三段口径与项目页、版本列表同源（lib/stage-hours），这里只做本版本的内联面板。
   工时弹层不再重复一套阶段卡，改为指向这里，保证「阶段」只有一个出处。 */
var stageMode = "actual";
function stageInlineHTML(){
  var s = summarizeStages(st.tasks);
  return stagePanelHTML({
    stage:s,
    mode:stageMode,
    title:"阶段投入",
    sub:"本版本 " + s.items + " 个工作项 · " + s.timed + " 项有计时 · 史诗不计入",
    scope:"版本 · " + versionName(),
    versionId:st.id,
    badge:"本版本",
    denomLabel:"本版本实际工时"
  });
}
function repaintStagePanel(){
  var box = host && host.querySelector("[data-vd-stage-wrap]");
  if(box) box.innerHTML = stageInlineHTML();
}
function openVersionStageDrill(el){
  openStageDrill({
    scopeLabel:"版本 · " + versionName(),
    stageKey:el.getAttribute("data-stage-drill"),
    rows:stageDrillRows(st.tasks, { catName:function(id){ return catName(id); } })
  });
}

function hoursCardHTML(){
  var s = st.stat || {};
  var total = st.tasks.length;
  var est = num(s.estimateMinutes) || estTotal();
  var act = num(s.workMinutes) || actTotal();
  var remaining = num(s.remainingMinutes);
  var openItems = st.tasks.filter(function(t){ return !isDone(t); }).length;
  /* 剩余预估按未完成项的预估相加：为 0 但还有未完成项时，实际是「这些项还没估时」 */
  var remainingText = remaining ? hourText(remaining) : (openItems ? "未估时" : "0h");
  var estItems = st.tasks.filter(function(t){ return estOf(t) > 0; }).length;
  var actItems = st.tasks.filter(function(t){ return actOf(t) > 0; }).length;
  var unest = total - estItems;
  var burn = hourPct(act, est);
  var burnText = est ? hourPctText(act, est) : "—";
  return '<section class="panel vd-panel vd-hours-card" aria-labelledby="vdHoursTitle">'
    + '<div class="panel-head"><h3 id="vdHoursTitle">工时</h3>'
    + '<span class="meta-right"><span class="vd-hours-badge primary">现有字段</span><span class="vd-hours-badge">预估 / 实际</span></span></div>'
    + '<div class="vd-hours-grid">'
    + '<div class="vd-hour-side">'
      + '<button class="vd-hour-main" type="button" data-vd-hours="estimate" aria-haspopup="dialog" title="查看预估工时构成">'
      + '<span class="vd-hour-label"><i style="background:var(--primary)"></i>预估</span>'
      + '<span class="vd-hour-value">' + hourText(est) + '<small>' + (estItems ? estItems + ' 项合计' : '还没有预估') + '</small></span>'
      + '<span class="vd-hour-sub' + (unest ? " warn" : "") + '">'
      + (total ? estItems + " / " + total + " 项已估" + (unest ? " · " + unest + " 项未估" : "") : "该版本还没有工作项")
      + '</span>'
      + '<span class="vd-hour-cta">查看构成' + icon("chevronRight", 11) + '</span>'
      + '</button>'
      + caliberMarkHTML("version.estimate", false, "查看「预估」口径")
    + '</div>'
    + '<span class="vd-hour-sep" aria-hidden="true"></span>'
    + '<div class="vd-hour-side">'
      + '<button class="vd-hour-main" type="button" data-vd-hours="actual" aria-haspopup="dialog" title="查看实际工时构成">'
      + '<span class="vd-hour-label"><i style="background:var(--success)"></i>实际</span>'
      + '<span class="vd-hour-value">' + hourText(act) + '<small>' + (actItems ? actItems + ' 项有计时' : '还没有计时') + '</small></span>'
      + '<span class="vd-hour-sub">' + (total ? actItems + " / " + total + " 项有计时" : "该版本还没有工作项") + '</span>'
      + '<span class="vd-hour-cta">查看构成' + icon("chevronRight", 11) + '</span>'
      + '</button>'
      + '<span class="vd-hour-avgrow"><button class="vd-hour-avg" type="button" data-vd-drill="avg" title="在工作项页查看已完成、按实际工时排序的明细">已完成项均耗时 ' + esc(avgDoneText()) + ' · 只算已完成</button>'
      + caliberMarkHTML("version.avgTask", false, "查看「工作项均耗时」口径") + '</span>'
      + caliberMarkHTML("version.actual", false, "查看「实际」口径")
    + '</div>'
    + '</div>'
    + '<div class="vd-burn">'
      + '<div class="vd-burn-head"><span>实际 / 预估</span><b>' + burnText + '</b></div>'
      + '<span class="vd-burn-track" role="img" aria-label="' + esc("实际 " + hourText(act) + "，为预估 " + hourText(est) + " 的 " + burnText) + '">'
      + '<i style="width:' + Math.min(100, burn) + '%"></i></span>'
      + '<div class="vd-burn-foot"><span>已记 ' + hourText(act) + '</span>'
      + '<span class="mid">剩余预估 ' + remainingText + caliberMarkHTML("version.remaining", false, "查看「剩余预估」口径") + '</span>'
      + '<span>预估 ' + hourText(est) + '</span></div>'
    + '</div>'
    + '</section>';
}

function hourKey(kind, t){
  if(kind === "type") return t.itemType || "other";
  if(kind === "cat") return t.categoryId || NONE;
  if(kind === "owner") return (t.owner || "").trim() || NONE;
  return t.demandId || UNLINKED_DEMAND;
}
function hourLabel(kind, key){
  if(kind === "type") return (TYPE_PROXY[key] || TYPE_PROXY.other).label;
  if(kind === "cat") return catName(key === NONE ? "" : key);
  if(kind === "owner") return key === NONE ? "未指派" : key;
  if(key === UNLINKED_DEMAND) return "未关联需求";
  var d = demandHit(key);
  return (d && d.title) || "已删除需求";
}
/* 颜色保证同一张表里彼此可分：模块用分类色，未配色时按行序走调色板；
   负责人 / 需求没有配色字段，同样按行序取调色板，未指派 / 未关联固定灰色 */
function hourColor(kind, key, i){
  if(kind === "type") return (TYPE_PROXY[key] || TYPE_PROXY.other).color;
  if(kind === "owner" && key === NONE) return "var(--palette-8)";
  if(kind === "demand" && key === UNLINKED_DEMAND) return "var(--palette-8)";
  if(kind === "cat"){
    var c = catColor(key === NONE ? "" : key);
    if(c !== "var(--palette-8)") return c;
  }
  return "var(--palette-" + (i % 7 + 1) + ")";
}
function hourGroupRows(kind, mode){
  var list = mode === "actual" ? st.tasks.filter(function(t){ return actOf(t) > 0; }) : st.tasks;
  var map = {}, order = [];
  list.forEach(function(t){
    var key = hourKey(kind, t);
    if(!map[key]){
      map[key] = { key:key, est:0, act:0, items:0, estItems:0 };
      order.push(key);
    }
    var g = map[key];
    g.est += estOf(t);
    g.act += actOf(t);
    g.items++;
    if(estOf(t) > 0) g.estItems++;
  });
  var rows;
  if(kind === "type"){
    var keys = TYPE_ORDER.filter(function(k){ return map[k]; });
    if(map.other) keys.push("other");
    rows = keys.map(function(k){ return map[k]; });
  }else{
    var vk = mode === "estimate" ? "est" : "act";
    rows = order.map(function(k){ return map[k]; }).sort(function(a, b){ return b[vk] - a[vk] || b.items - a.items; });
  }
  rows.forEach(function(r, i){
    r.label = hourLabel(kind, r.key);
    r.color = hourColor(kind, r.key, i);
  });
  return rows;
}
function hoursShareHTML(v, total, color){
  return '<span class="vd-h-share"><span class="vd-h-track">'
    + '<i style="width:' + (total ? v * 100 / total : 0) + '%;background:' + esc(color) + '"></i></span>'
    + '<b>' + hourPctText(v, total) + '</b></span>';
}
function hoursStackHTML(rows, total, valueKey, labelPrefix){
  var visible = rows.filter(function(r){ return r[valueKey] > 0; });
  var aria = visible.map(function(r){
    return r.label + " " + hourText(r[valueKey]) + " " + hourPctText(r[valueKey], total);
  }).join("，");
  return '<div class="vd-h-stack" role="img" aria-label="' + esc(labelPrefix + "：" + (aria || "暂无计时")) + '">'
    + visible.map(function(r){
      return '<i style="width:' + (r[valueKey] * 100 / total).toFixed(2) + '%;background:' + esc(r.color) + '" title="'
        + esc(r.label + " " + hourText(r[valueKey]) + " " + hourPctText(r[valueKey], total)) + '"></i>';
    }).join("") + '</div>';
}
function hoursLegendHTML(rows, total, valueKey, kind){
  return '<div class="vd-h-legend">' + rows.map(function(r){
    var v = r[valueKey];
    return '<button type="button" data-vd-hfilter="' + esc(kind) + '" data-vd-hvalue="' + esc(r.key) + '" data-vd-hlabel="' + esc(r.label) + '" title="查看该分组的工作项">'
      + '<i style="background:' + esc(r.color) + '"></i>' + esc(r.label) + ' <b>' + hourText(v) + '</b>'
      + '<span class="muted">' + hourPctText(v, total) + '</span></button>';
  }).join("") + '</div>';
}
/* 阶段拆分只在概览页内联面板出现一次：弹层类型页改为指向它，不再自带一套卡片。 */
function stageJumpHTML(){
  return '<div class="vd-h-stage-jump">' + icon("layers", 14)
    + '<span><b>阶段拆分在概览页「阶段投入」。</b>产品 / 设计、开发、测试三段与下钻明细放在版本概览，这里不重复。</span>'
    + '<button class="btn sm" type="button" data-vd-goto-stage>去阶段投入</button></div>';
}
function hoursExtraHead(kind, mode){
  if(kind === "type") return "阶段参考";
  if(mode === "actual" && kind === "owner") return "名下预估";
  if(mode === "actual") return "预估";
  return "实际";
}
function hoursExtraCell(kind, mode, r){
  if(kind === "type") return '<span class="muted">' + esc((TYPE_PROXY[r.key] || TYPE_PROXY.other).proxy) + '</span>';
  return hourText(mode === "actual" ? r.est : r.act);
}
function hoursExtraTotal(kind, mode){
  if(kind === "type") return "—";
  return hourText(mode === "estimate" ? actTotal() : estTotal());
}
function hoursNoticeHTML(kind, mode, rows, total){
  if(kind === "type"){
    return '<div class="vd-h-notice info">' + icon("info", 13)
      + '<span><b>类型是工作项分类，不是阶段。</b>阶段投入按「测试窗口 + 工作项类型」拆成产品 / 设计、开发、测试，'
      + '见概览页的「阶段投入」；下表按需求 / 任务 / 缺陷 / 史诗看投入结构，史诗不计入阶段投入。</span></div>';
  }
  if(kind === "demand" && mode === "estimate"){
    var un = rows.filter(function(r){ return r.key === UNLINKED_DEMAND; })[0];
    if(un && un.est > 0){
      return '<div class="vd-h-notice info">' + icon("info", 13)
        + '<span><b>未关联需求 ' + un.items + ' 项、' + hourText(un.est) + '，占 ' + hourPctText(un.est, total) + '。</b>'
        + '需求维度目前只覆盖 ' + hourText(total - un.est) + '；补齐工作项的需求关联后，这个维度才完整。 '
        + '<button class="link-btn" type="button" data-vd-hfilter="demand" data-vd-hvalue="' + esc(UNLINKED_DEMAND) + '" data-vd-hlabel="未关联需求">只看未关联</button></span></div>';
    }
  }
  return "";
}
function hoursGroupHTML(kind, mode){
  var rows = hourGroupRows(kind, mode);
  var valueKey = mode === "estimate" ? "est" : "act";
  var total = rows.reduce(function(a, r){ return a + r[valueKey]; }, 0);
  var firstHead = kind === "type" ? "类型"
    : kind === "cat" ? "分类"
    : kind === "owner" ? (mode === "actual" ? "成员" : "负责人")
    : "需求";
  var body = rows.map(function(r){
    var v = r[valueKey];
    return '<tr class="vd-h-row" tabindex="0" data-vd-hfilter="' + esc(kind) + '" data-vd-hvalue="' + esc(r.key) + '" data-vd-hlabel="' + esc(r.label) + '"'
      + ' title="查看「' + esc(r.label) + '」的工作项">'
      + '<td><span class="vd-h-name"><i style="background:' + esc(r.color) + '"></i><span>' + esc(r.label) + '</span></span></td>'
      + '<td class="num strong">' + hourText(v) + '</td>'
      + '<td class="num">' + hoursShareHTML(v, total, r.color) + '</td>'
      + '<td class="num">' + r.items + ' 项</td>'
      + '<td class="num vd-h-hide">' + (mode === "estimate" ? r.estItems + " / " + r.items + " 项" : r.items + " 项") + '</td>'
      + '<td class="num vd-h-hide">' + hoursExtraCell(kind, mode, r) + '</td></tr>';
  }).join("");
  var totalItems = rows.reduce(function(a, r){ return a + r.items; }, 0);
  var totalEstItems = rows.reduce(function(a, r){ return a + r.estItems; }, 0);
  var totalRow = '<tr class="vd-h-total"><td>合计</td><td class="num">' + hourText(total) + '</td>'
    + '<td class="num">' + (total ? "100%" : "—") + '</td><td class="num">' + totalItems + ' 项</td>'
    + '<td class="num vd-h-hide">' + (mode === "estimate" ? totalEstItems + " / " + totalItems + " 项" : totalItems + " 项") + '</td>'
    + '<td class="num vd-h-hide">' + hoursExtraTotal(kind, mode) + '</td></tr>';
  var foot;
  if(kind === "type"){
    foot = "类型来自工作项；阶段投入见概览页，按测试窗口与工作项类型拆分。占比保留一位小数。";
  }else if(kind === "demand"){
    foot = "需求来自工作项关联，需求名与工作项名不一定一致；已关闭需求仍保留在构成里。未关联的工作项也计入合计。";
  }else if(kind === "cat"){
    foot = "分类来自工作项归类，可直接使用；实际按工作项累计计时归集。";
  }else if(mode === "actual"){
    foot = "实际按工作项负责人归集（计时未拆到具体记录）；名下预估按工作项负责人归集。";
  }else{
    foot = "负责人来自工作项；实际按工作项累计计时归集，两者可能不同。";
  }
  var estT = estTotal(), actT = actTotal();
  var compare = kind === "type"
    ? '<div class="vd-h-compare"><span>实际 <b>' + hourText(actT) + '</b> · 预估 <b>' + hourText(estT) + '</b></span>'
      + '<span class="vd-h-compare-bar" aria-hidden="true"><i style="width:' + Math.min(100, hourPct(actT, estT)) + '%"></i></span>'
      + '<span>实际 / 预估 <b>' + (estT ? hourPctText(actT, estT) : "—") + '</b></span></div>'
    : "";
  return hoursNoticeHTML(kind, mode, rows, total)
    + (kind === "type" ? stageJumpHTML() : "")
    + hoursStackHTML(rows, total, valueKey, mode === "estimate" ? "预估构成" : "实际构成")
    + hoursLegendHTML(rows, total, valueKey, kind)
    + '<div class="vd-h-tablewrap"><table class="vd-h-table"><thead><tr>'
    + '<th>' + firstHead + '</th><th class="num">' + (mode === "estimate" ? "预估" : "实际") + '</th><th class="num">占比</th><th class="num">工作项</th>'
    + '<th class="num vd-h-hide">' + (mode === "estimate" ? "已估" : "计时") + '</th>'
    + '<th class="num vd-h-hide">' + hoursExtraHead(kind, mode) + '</th>'
    + '</tr></thead><tbody>' + body + totalRow + '</tbody></table></div>'
    + '<p class="foot-note">' + foot + '</p>' + compare;
}

function hoursDeltaHTML(t){
  var est = estOf(t), act = actOf(t);
  if(!est) return '<span class="muted">未估</span>';
  var d = act - est;
  if(!d) return '<span class="muted">持平</span>';
  return '<span class="vd-h-delta ' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "+" : "−") + fmtMinutesShort(Math.abs(d)) + '</span>';
}
function hoursItemTitle(t){
  return '<span class="vd-h-item"><b>' + esc(t.title) + '</b>' + taskPublicationHTML(t) + '<small>' + esc(itemNoText(t.itemNo) || "WI")
    + (t.categoryId ? " · " + esc(catName(t.categoryId)) : "") + '</small></span>';
}
function hoursItemRowHTML(t, mode){
  var title = '<td>' + hoursItemTitle(t) + '</td>';
  var type = '<td class="vd-h-hide">' + hourTagHTML(t.itemType) + '</td>';
  var owner = '<td class="vd-h-hide vd-muted">' + esc(t.owner || "未指派") + '</td>';
  if(mode === "actual"){
    return '<tr class="vd-h-task" tabindex="0" data-vd-htask="' + esc(t.id) + '" title="打开工作项详情">' + title + type + owner
      + '<td class="num vd-h-hide">' + (estOf(t) ? hours(estOf(t)) : '<span class="muted">未估</span>') + '</td>'
      + '<td class="num strong">' + hours(actOf(t)) + '</td>'
      + '<td class="num">' + hoursDeltaHTML(t) + '</td></tr>';
  }
  var demand = t.demandId ? demandLabel(t.demandId) : "未关联需求";
  return '<tr class="vd-h-task" tabindex="0" data-vd-htask="' + esc(t.id) + '" title="打开工作项详情">' + title + type + owner
    + '<td class="vd-h-hide"><span class="vd-h-demand" title="' + esc(demand) + '">' + esc(demand) + '</span></td>'
    + '<td class="num">' + (estOf(t) ? hours(estOf(t)) : '<span class="muted">未估</span>') + '</td>'
    + '<td class="num">' + (actOf(t) ? hours(actOf(t)) : '<span class="muted">—</span>') + '</td></tr>';
}
function hoursItemsHTML(mode){
  var f = hourSheet.filter;
  var rows = st.tasks.filter(function(t){
    if(f) return f.kind === "unestimated" ? estOf(t) <= 0 : hourKey(f.kind, t) === f.value;
    return true;
  });
  if(mode === "actual") rows = rows.filter(function(t){ return actOf(t) > 0; });
  rows.sort(function(a, b){
    if(mode === "actual") return actOf(b) - actOf(a);
    var ae = estOf(a) > 0, be = estOf(b) > 0;
    if(ae !== be) return ae ? -1 : 1;
    return estOf(b) - estOf(a);
  });
  var unest = st.tasks.filter(function(t){ return estOf(t) <= 0; });
  var over = st.tasks.filter(function(t){ return estOf(t) > 0 && actOf(t) > estOf(t); })
    .sort(function(a, b){ return (actOf(b) - estOf(b)) - (actOf(a) - estOf(a)); });
  var callout = "";
  if(!f){
    if(mode === "estimate" && unest.length){
      callout = '<div class="vd-h-callout">' + icon("alert", 13)
        + '<span><b>' + unest.length + ' 项还没有预估，' + hourText(estTotal()) + ' 可能偏低。</b>'
        + esc(unest.slice(0, 4).map(function(t){ return t.title; }).join("、")) + (unest.length > 4 ? " 等" : "")
        + ' <button class="link-btn" type="button" data-vd-hunest>去补预估</button></span></div>';
    }else if(mode === "actual" && over.length){
      var top = over[0];
      callout = '<div class="vd-h-callout">' + icon("alert", 13)
        + '<span><b>' + over.length + ' 项超出预估，最大的是 ' + esc(top.title) + ' '
        + hours(estOf(top)) + ' → ' + hours(actOf(top)) + '（+' + fmtMinutesShort(actOf(top) - estOf(top)) + '）。</b>'
        + '确认是估算偏低还是范围变化。</span></div>';
    }
  }
  var chip = f ? '<div class="vd-h-filter-bar"><span>筛选</span>'
    + '<button class="vd-h-chip" type="button" data-vd-hclear>' + esc(f.label) + icon("close", 11) + '</button>'
    + '<button class="vd-h-clear" type="button" data-vd-hclear>清除</button></div>' : "";
  var head = mode === "actual"
    ? '<th>工作项</th><th class="vd-h-hide">类型</th><th class="vd-h-hide">负责人</th><th class="num vd-h-hide">预估</th><th class="num">实际</th><th class="num">偏差</th>'
    : '<th>工作项</th><th class="vd-h-hide">类型</th><th class="vd-h-hide">负责人</th><th class="vd-h-hide">需求</th><th class="num">预估</th><th class="num">实际</th>';
  var body = rows.map(function(t){ return hoursItemRowHTML(t, mode); }).join("")
    || '<tr><td colspan="6" class="vd-h-empty">没有符合条件的工作项</td></tr>';
  var sumEst = rows.reduce(function(a, t){ return a + estOf(t); }, 0);
  var sumAct = rows.reduce(function(a, t){ return a + actOf(t); }, 0);
  var totalRow = mode === "actual"
    ? '<tr class="vd-h-total"><td>当前列表 · ' + rows.length + ' 项</td><td class="vd-h-hide"></td><td class="vd-h-hide"></td>'
      + '<td class="num vd-h-hide">' + hourText(sumEst) + '</td><td class="num">' + hourText(sumAct) + '</td><td class="num"></td></tr>'
    : '<tr class="vd-h-total"><td>当前列表 · ' + rows.length + ' 项</td><td class="vd-h-hide"></td><td class="vd-h-hide"></td><td class="vd-h-hide"></td>'
      + '<td class="num">' + hourText(sumEst) + '</td><td class="num">' + hourText(sumAct) + '</td></tr>';
  return callout + chip
    + '<div class="vd-h-tablewrap"><table class="vd-h-table"><thead><tr>' + head + '</tr></thead><tbody>' + body + totalRow + '</tbody></table></div>'
    + '<p class="foot-note">' + (mode === "estimate"
      ? "预估来自工作项；未估工作项排在最后。点类型 / 分类 / 负责人 / 需求分组可快速筛选。"
      : "实际来自工作项累计计时；偏差 = 实际 − 预估，红色为超出。未计时的工作项不在此列表。") + '</p>';
}
function hoursWindowHTML(){
  var list = st.tasks.filter(function(t){ return actOf(t) > 0; }).sort(function(a, b){ return actOf(b) - actOf(a); });
  var out = list.reduce(function(a, t){ return a + devOf(t); }, 0);
  var inn = list.reduce(function(a, t){ return a + testOf(t); }, 0);
  var act = list.reduce(function(a, t){ return a + actOf(t); }, 0);
  var complete = list.filter(function(t){ return t.testStartedAt && t.testFinishedAt; }).length;
  var notice = complete
    ? '<div class="vd-h-notice info">' + icon("info", 13)
      + '<span><b>' + complete + ' 个有计时的工作项填齐了开测 / 结束时间。</b>窗口内计时为 ' + hourText(inn)
      + '，其余 ' + hourText(out) + ' 记为窗口外；窗口外含设计、开发、评审、运维，不能当作开发工时。</span></div>'
    : '<div class="vd-h-notice warn">' + icon("alert", 13)
      + '<span><b>测试窗口只能区分「窗口内 / 窗口外」。</b>本版本 ' + list.length + ' 个有计时的工作项都缺少完整的开测 / 结束时间，'
      + hourText(act) + ' 全部记为窗口外。窗口外含设计、开发、评审、运维，不能当作开发工时。'
      + '补齐这两个时间后，窗口口径即可生效，不需要新增字段。</span></div>';
  var body = list.map(function(t){
    var tIn = testOf(t), tOut = devOf(t);
    var judge = tIn > 0 && tOut > 0 ? "混合" : tIn > 0 ? "窗口内" : "窗口外";
    var tone = judge === "窗口内" ? "in" : judge === "混合" ? "mix" : "out";
    return '<tr class="vd-h-task" tabindex="0" data-vd-htask="' + esc(t.id) + '" title="打开工作项详情">'
      + '<td>' + hoursItemTitle(t) + '</td>'
      + '<td class="num strong">' + hours(actOf(t)) + '</td>'
      + '<td class="num vd-h-hide">' + hours(tOut) + '</td>'
      + '<td class="num vd-h-hide">' + (tIn ? hours(tIn) : '<span class="muted">—</span>') + '</td>'
      + '<td class="num"><span class="vd-h-tag ' + tone + '">' + judge + '</span></td></tr>';
  }).join("") || '<tr><td colspan="5" class="vd-h-empty">还没有已记录计时的工作项</td></tr>';
  return notice
    + '<div class="vd-h-stages">'
    + '<div class="vd-h-stage out"><small><i style="background:var(--info)"></i>测试窗口外</small><b>' + hourText(out) + '</b>'
    + '<span>' + list.filter(function(t){ return devOf(t) > 0; }).length + ' 项 · 含设计、开发、评审、运维</span></div>'
    + '<div class="vd-h-stage in"><small><i style="background:var(--plum)"></i>测试窗口内</small><b>' + hourText(inn) + '</b>'
    + '<span>' + list.filter(function(t){ return testOf(t) > 0; }).length + ' 项 · 开测到结束之间的计时</span></div>'
    + '</div>'
    + '<div class="vd-h-flow" aria-label="测试窗口口径"><span>工作项计时</span><span class="arr">→</span>'
    + '<span>是否落在开测 / 测试结束之间</span><span class="arr">→</span><span>窗口内 / 窗口外</span></div>'
    + '<details class="vd-h-why"><summary>为什么窗口外不等于开发？</summary>'
    + '<p>测试窗口只是由工作项的开测、测试结束时间推导出的时间区间。窗口外的计时既可能是设计、开发，也可能是评审、联调、运维。'
    + '它适合回答「有多少计时发生在测试期间」，不适合回答「开发用了多少小时」。</p></details>'
    + '<div class="vd-h-tablewrap" style="margin-top:12px"><table class="vd-h-table"><thead><tr>'
    + '<th>有计时的工作项</th><th class="num">实际</th><th class="num vd-h-hide">窗口外</th>'
    + '<th class="num vd-h-hide">窗口内</th><th class="num">窗口判定</th></tr></thead><tbody>'
    + body
    + '<tr class="vd-h-total"><td>合计 · ' + list.length + ' 项</td><td class="num">' + hourText(act) + '</td>'
    + '<td class="num vd-h-hide">' + hourText(out) + '</td><td class="num vd-h-hide">' + hourText(inn) + '</td>'
    + '<td class="num">' + (act ? "窗口外 " + hourPctText(out, act) : "—") + '</td></tr>'
    + '</tbody></table></div>'
    + '<div class="vd-h-suggest"><b>用现有数据可以怎么改善</b>'
    + '<p>补齐工作项的开测时间与测试结束时间，窗口内 / 外会自动区分；不需要新增字段。</p>'
    + '<div class="vd-h-chips"><span>开测时间</span><span>测试结束时间</span></div></div>'
    + '<p class="foot-note">测试窗口由工作项的「开测时间 / 测试结束时间」推导；两者齐全才可能计入窗口内。</p>';
}
function renderHoursSheet(){
  var hs = hourSheet;
  if(!hs || !hs.layer) return;
  var layer = hs.layer;
  var s = st.stat || {};
  var total = st.tasks.length;
  var est = num(s.estimateMinutes) || estTotal();
  var act = num(s.workMinutes) || actTotal();
  var estItems = st.tasks.filter(function(t){ return estOf(t) > 0; }).length;
  var actItems = st.tasks.filter(function(t){ return actOf(t) > 0; }).length;
  var titleEl = layer.querySelector("[data-vd-htitle]");
  var subEl = layer.querySelector("[data-vd-hsub]");
  if(hs.mode === "estimate"){
    titleEl.innerHTML = "预估 " + esc(hourText(est)) + '<span class="unit"> · ' + estItems + ' / ' + total + ' 项</span>';
    var avg = estItems ? fmtMinutesShort(Math.round(est / estItems)) : "—";
    subEl.textContent = "平均 " + avg + " / 项"
      + (total - estItems ? " · " + (total - estItems) + " 项未估" : "")
      + " · 实际 / 预估 " + (est ? hourPctText(act, est) : "—");
  }else{
    titleEl.innerHTML = "实际 " + esc(hourText(act)) + '<span class="unit"> · ' + actItems + ' / ' + total + ' 项</span>';
    subEl.textContent = actItems + " 项有计时 · 覆盖 " + hourPctText(actItems, total)
      + " · 已完成项均耗时 " + avgDoneText() + " · 测试窗口见「计时窗口」";
  }
  layer.querySelector("[data-vd-htabs]").innerHTML = (HOUR_TABS[hs.mode] || []).map(function(t){
    var on = hs.tab === t[0];
    return '<button class="vd-h-tab" type="button" role="tab" aria-selected="' + (on ? "true" : "false") + '"'
      + ' data-vd-htab="' + t[0] + '">' + esc(t[1]) + '</button>';
  }).join("");
  var bodyEl = layer.querySelector("[data-vd-hbody]");
  bodyEl.innerHTML = hs.tab === "items" ? hoursItemsHTML(hs.mode)
    : hs.tab === "window" ? hoursWindowHTML()
    : hoursGroupHTML(hs.tab, hs.mode);
  bodyEl.scrollTop = 0;
}
function closeHoursSheet(){
  if(hourSheet && hourSheet.layer) UI.closeModal(hourSheet.layer);
}
/* 弹层里的「去阶段投入」：带上当前口径，关掉弹层回到概览页内联面板 */
function gotoStagePanel(){
  stageMode = (hourSheet && hourSheet.mode) || stageMode;
  closeHoursSheet();
  repaintStagePanel();
  var wrap = host && host.querySelector("[data-vd-stage-wrap]");
  if(!wrap) return;
  wrap.scrollIntoView({ behavior:"smooth", block:"start" });
  var first = wrap.querySelector("[data-stage-drill]");
  if(first) first.focus({ preventScroll:true });
}
function openHoursSheet(mode, tab){
  if(mode !== "estimate" && mode !== "actual") return;
  closeHoursSheet();
  var hs = { mode:mode, tab:tab || (mode === "estimate" ? "type" : "owner"), filter:null, layer:null };
  var layer = document.createElement("div");
  layer.className = "modal-layer vd-h-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<div class="sheet vd-h-sheet">'
    + '<header class="vd-h-head"><div class="vd-h-top"><div class="vd-h-titlewrap">'
    + '<div class="vd-h-eyebrow">工时构成</div>'
    + '<h2 class="vd-h-title" data-vd-htitle></h2>'
    + '<div class="vd-h-sub" data-vd-hsub></div></div>'
    + '<button class="icon-btn sm" type="button" data-vd-hclose aria-label="关闭工时构成">' + icon("close", 15) + '</button></div>'
    + '<div class="vd-h-tabs" role="tablist" aria-label="工时构成维度" data-vd-htabs></div></header>'
    + '<div class="sheet-body vd-h-body" data-vd-hbody></div></div>';
  document.body.appendChild(layer);
  hs.layer = layer;
  hourSheet = hs;
  layer.__uiOnClose = function(){ if(hourSheet === hs) hourSheet = null; layer.remove(); };
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-vd-hclose]")){ UI.closeModal(layer); return; }
    if(e.target.closest("[data-vd-goto-stage]")){ gotoStagePanel(); return; }
    var tabBtn = e.target.closest("[data-vd-htab]");
    if(tabBtn){ hs.tab = tabBtn.getAttribute("data-vd-htab"); hs.filter = null; renderHoursSheet(); return; }
    if(e.target.closest("[data-vd-hclear]")){ hs.filter = null; renderHoursSheet(); return; }
    if(e.target.closest("[data-vd-hunest]")){
      hs.filter = { kind:"unestimated", value:"", label:"未估工作项" };
      hs.tab = "items";
      renderHoursSheet();
      return;
    }
    var f = e.target.closest("[data-vd-hfilter]");
    if(f){
      hs.filter = { kind:f.getAttribute("data-vd-hfilter"), value:f.getAttribute("data-vd-hvalue") || "", label:f.getAttribute("data-vd-hlabel") || "" };
      hs.tab = "items";
      renderHoursSheet();
      return;
    }
    var task = e.target.closest("[data-vd-htask]");
    if(task){ openTaskById(task.getAttribute("data-vd-htask")); return; }
  });
  layer.addEventListener("keydown", function(e){
    if(e.key !== "Enter" && e.key !== " ") return;
    var row = e.target.closest ? e.target.closest("tr[data-vd-hfilter]") : null;
    if(row && row === e.target){ e.preventDefault(); row.click(); }
  });
  renderHoursSheet();
  UI.openModal(layer);
}


/* ==================== 关联实体：名字、联动条、行内入口 ==================== */

function branchName(id){
  var hit = ((st.stat || {}).branches || []).filter(function(b){ return b.branchId === id; })[0];
  return (hit && hit.name) || "分支";
}
function demandHit(id){ return st.allDemands.filter(function(d){ return d.id === id; })[0] || null; }
function demandLabel(id){
  var d = demandHit(id);
  if(!d) return "关联需求";
  var no = demandNoText(d.demandNo);
  return no ? no + " " + d.title : d.title;
}
/* 联动筛选的四种来源共用一份描述：条上显示什么、清除时清哪个字段，都在这里对齐 */
var LINK_META = {
  cat:{ field:"cat", icon:"tag", label:"分类", name:function(v){ return catName(v === NONE ? "" : v); } },
  branch:{ field:"branch", icon:"branch", label:"分支", name:branchName },
  demand:{ field:"demand", icon:"demand", label:"需求", name:demandLabel },
  stage:{ field:"stage", icon:"clock", label:"计时窗口", name:function(v){ return v === "test" ? "窗口内计时" : "窗口外计时"; } }
};
function linkedBarHTML(){
  var f = st.filters;
  var chips = Object.keys(LINK_META).filter(function(k){ return !!f[LINK_META[k].field]; }).map(function(k){
    var m = LINK_META[k], val = f[m.field];
    var open = k === "branch" ? ' data-vd-branch="' + esc(val) + '"'
      : k === "demand" ? ' data-vd-demand="' + esc(val) + '"' : "";
    return '<span class="vd-link-chip">' + icon(m.icon, 12)
      + '<span class="vd-link-k">' + esc(m.label) + '</span>'
      + (open
        ? '<button class="vd-link-v" type="button"' + open + ' title="打开该' + esc(m.label) + '详情">' + esc(m.name(val)) + '</button>'
        : '<span class="vd-link-v">' + esc(m.name(val)) + '</span>')
      + '<button class="vd-link-x" type="button" data-vd-unlink="' + k + '" aria-label="取消' + esc(m.label) + '联动" title="取消这条联动">' + icon("close", 11) + '</button>'
      + '</span>';
  });
  if(!chips.length) return "";
  return '<div class="vd-linked"><span class="vd-linked-lead">' + icon("link", 12) + '联动</span>'
    + chips.join("")
    + '<span class="sp"></span>'
    + '<button class="btn sm ghost" type="button" data-vd-filter-reset>清除全部筛选</button></div>';
}
/* 行内的关联入口：主点击开实体详情，漏斗按钮把本页明细联动到该实体 */
function entityChip(kind, id, label){
  if(!id) return "";
  var m = LINK_META[kind];
  var attr = kind === "branch" ? "data-vd-branch" : "data-vd-demand";
  return '<button class="vd-rel" type="button" ' + attr + '="' + esc(id) + '" title="打开' + esc(m.label) + '详情：' + esc(label) + '">'
    + icon(m.icon, 11) + '<span>' + esc(label) + '</span></button>';
}
function reqDocChip(id, title){
  if(!id) return "";
  var label = title || "关联文档";
  return '<button class="vd-rel" type="button" data-vd-doc="' + esc(id) + '" title="在新标签页打开关联文档：' + esc(label) + '">'
    + icon("note", 11) + '<span>' + esc(label) + '</span></button>';
}
/* 负责人已经是筛选行里的下拉，不再重复做成联动 chip；其余四种来源才上联动条 */
var LINK_LABEL = { cat:"分类", branch:"分支", demand:"需求", stage:"计时窗口", owner:"负责人" };
function linkBtn(kind, value, label){
  return '<button class="vd-funnel" type="button" data-vd-link="' + esc(kind + ":" + value) + '"'
    + ' title="把本页工作项联动到该' + esc(LINK_LABEL[kind]) + '：' + esc(label) + '" aria-label="按' + esc(label) + '联动筛选工作项">'
    + icon("filter", 12) + '</button>';
}
function branchPanel(){
  var brs = (st.stat || {}).branches || [];
  if(!brs.length) return panel("分支进度", "", '<p class="hint">该版本的工作项还没有挂分支。</p>');
  var names = { dev:"开发中", testing:"测试中", merging:"合并中", released:"已发布" };
  var tones = { dev:"tag-info", testing:"tag-plum", merging:"tag-warning", released:"tag-success" };
  var chips = brs.map(function(b){
    return '<span class="vd-branch-wrap">'
      + '<button class="vd-branch" type="button" data-vd-branch="' + esc(b.branchId) + '" title="打开分支详情">'
      + icon("branch", 12) + '<span>' + esc(b.name) + '</span>'
      + '<span class="tag ' + (tones[b.status] || "ghost") + '">' + esc(names[b.status] || b.status) + '</span>'
      + '<b>' + num(b.taskCount) + ' 项</b></button>'
      + linkBtn("branch", b.branchId, b.name) + '</span>';
  }).join("");
  return panel("分支进度", '<span class="meta-right">由工作项所挂分支推导</span>',
    '<div class="vd-branches">' + chips + '</div>');
}
function deliveryPanel(){
  if(releaseScopeBlocked()) return panel("实际交付事实", "", releaseScopeNoteHTML());
  var s = st.stat || {};
  var inner;
  if(ended()){
    inner = '<p class="hint">版本已' + (st.version && st.version.status === "closed" ? "关闭" : "取消")
      + '，不再产生发布事实；工作项关联与历史保留。</p>';
  }else if(s.releaseEvidenceKind === "release_snapshot"){
    inner = '<div class="vd-cmp">'
      + '<div class="vd-cmp-cell"><span>发布处理</span><b>' + num(s.publishedTaskCount) + '</b><small>项次（含测试 / 重部署）</small></div>'
      + '<div class="vd-cmp-cell"><span>其他处理</span><b>' + num(s.excludedTaskCount) + '</b><small>项次</small></div>'
      + '<div class="vd-cmp-cell"><span>生产曾交付</span><b>' + num(s.uniqueProductionTaskCount) + '</b><small>项</small></div>'
      + '<div class="vd-cmp-cell"><span>当前生效</span><b class="vd-ok">' + num(s.effectiveProductionTaskCount) + '</b><small>项</small></div>'
      + '</div><p class="foot-note">项次是发布事件累计，不等于待交付数量；成功事件快照才是实际交付依据。</p>';
  }else{
    inner = '<p class="hint">' + (st.version && st.version.status === "released"
      ? "标记为已发布，但没有正式发布记录，不能从完成数量推断实际交付。"
      : "还没有正式发布记录。当前都是规划统计，完成不等于实际发布。") + '</p>';
  }
  var acts = '<div class="vd-inline-acts">'
    + '<button class="btn sm" type="button" data-vd-tab="releases">看发布记录</button>'
    + '<button class="btn sm ghost" type="button" data-vd-tool="note">' + (st.version && st.version.status === "released" ? "发布说明" : "当前规划说明") + '</button>'
    + '<button class="btn sm ghost" type="button" data-vd-delivery>交付报告</button></div>';
  return panel("实际交付事实", "", inner + acts);
}
function lifecyclePanel(){
  if(!writable() || readOnly()) return "";
  var v = st.version || {};
  var acts = [];
  if(v.status === "planned") acts.push('<button class="btn sm" type="button" data-vd-tool="start">开始开发</button>');
  acts.push('<button class="btn sm ghost" type="button" data-vd-tool="close">关闭版本</button>');
  acts.push('<button class="btn sm ghost danger" type="button" data-vd-tool="cancel">取消版本</button>');
  if(rt.currentWs && rt.currentWs.myRole === "owner"){
    acts.push('<button class="btn sm ghost danger" type="button" data-vd-tool="delete">删除版本</button>');
  }
  return panel("版本生命周期", '<span class="meta-right">当前 ' + esc(statusName(v.status)) + '</span>',
    '<p class="hint">开始开发会冻结承诺基线；关闭 / 取消后不再接受编辑与新发布，历史保留。</p>'
    + '<div class="vd-inline-acts">' + acts.join("") + '</div>');
}

/* ==================== 工作项 ==================== */

/* 集级版本的工作项来自多个覆盖项目：名称优先取接口返回的项目名，缺失时回退项目清单，再回退原值 */
function taskProjectName(t){
  if(!t) return "";
  if(t.reqName) return t.reqName;
  var name = reqNameById(t.reqId);
  return name && name !== "无" ? name : (t.reqId || "");
}
function scopeMultiProject(){
  return ((st.version && st.version.coverageProjects) || []).length > 1;
}
function taskProjectOptions(){
  var seen = {}, list = [];
  st.tasks.forEach(function(t){
    if(!t.reqId || seen[t.reqId]) return;
    seen[t.reqId] = 1;
    list.push({ id:t.reqId, name:taskProjectName(t) });
  });
  return list.sort(function(a, b){ return a.name.localeCompare(b.name, "zh-CN"); });
}

function owners(){
  var seen = {}, list = [];
  st.tasks.forEach(function(t){
    var o = (t.owner || "").trim();
    if(o && !seen[o]){ seen[o] = 1; list.push(o); }
  });
  return list.sort(function(a, b){ return a.localeCompare(b, "zh-CN"); });
}
function filteredTasks(){
  var f = st.filters, q = f.q.trim().toLowerCase();
  var rows = st.tasks.filter(function(t){
    if(f.status === "done" && !isDone(t)) return false;
    if(f.status === "open" && isDone(t)) return false;
    if(f.status === "moving" && (isDone(t) || actOf(t) <= 0)) return false;
    if(f.status === "idle" && (isDone(t) || actOf(t) > 0)) return false;
    if(f.status === "over" && !isOver(t)) return false;
    if(f.status === "pre" && !t._pre) return false;
    if(f.owner && (f.owner === NONE ? (t.owner || "").trim() !== "" : (t.owner || "").trim() !== f.owner)) return false;
    if(f.type && t.itemType !== f.type) return false;
    if(f.pub && (f.pub === "published" ? !isPublishedTask(t) : isPublishedTask(t))) return false;
    if(f.cat && (f.cat === NONE ? !!t.categoryId : t.categoryId !== f.cat)) return false;
    if(f.branch && t.branchId !== f.branch) return false;
    if(f.demand && t.demandId !== f.demand) return false;
    if(f.project && t.reqId !== f.project) return false;
    if(f.stage === "dev" && devOf(t) <= 0) return false;
    if(f.stage === "test" && testOf(t) <= 0) return false;
    if(q && String(t.title || "").toLowerCase().indexOf(q) === -1
      && String(t.owner || "").toLowerCase().indexOf(q) === -1
      && String(taskProjectName(t)).toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
  var sort = f.sort;
  var sign = vdSortDir(f) === "desc" ? -1 : 1;
  function valCmp(x, y){ return x === y ? 0 : (x < y ? -1 : 1) * sign; }
  function titleCmp(a, b){
    var na = String(a.title || ""), nb = String(b.title || "");
    if(!na && nb) return 1;
    if(na && !nb) return -1;
    return na.localeCompare(nb, "zh-CN") * sign;
  }
  if(sort === "actual") rows.sort(function(a, b){ return valCmp(actOf(a), actOf(b)) || String(a.title || "").localeCompare(String(b.title || ""), "zh-CN"); });
  else if(sort === "estimate") rows.sort(function(a, b){ return valCmp(estOf(a), estOf(b)) || String(a.title || "").localeCompare(String(b.title || ""), "zh-CN"); });
  else if(sort === "title") rows.sort(titleCmp);
  else if(sort === "due") rows.sort(function(a, b){
    var da = a.dueDate ? String(a.dueDate) : "", db = b.dueDate ? String(b.dueDate) : "";
    if(!da && db) return 1;
    if(da && !db) return -1;
    return valCmp(da, db) || String(a.title || "").localeCompare(String(b.title || ""), "zh-CN");
  });
  else rows.sort(function(a, b){
    /* 风险优先：逾期 → 未完成 → 已完成；同档按实际工时降序 */
    var ra = isOver(a) ? 0 : (isDone(a) ? 2 : 1), rb = isOver(b) ? 0 : (isDone(b) ? 2 : 1);
    return valCmp(ra, rb) || valCmp(actOf(b), actOf(a));
  });
  return rows;
}
function selectHTML(attr, pairs, chosen, label){
  return '<select class="mini-select" data-vd-filter="' + attr + '" aria-label="' + esc(label) + '">'
    + pairs.map(function(p){
      return '<option value="' + esc(p[0]) + '"' + (p[0] === chosen ? " selected" : "") + '>' + esc(p[1]) + '</option>';
    }).join("") + '</select>';
}
function scopeFiltersHTML(){
  var f = st.filters;
  var multi = scopeMultiProject();
  var ownerPairs = [["","全部负责人"],["__none__","未指派"]].concat(owners().map(function(o){ return [o, o]; }));
  var catPairs = [["","全部分类"],["__none__","未分类"]].concat(st.cats.map(function(c){ return [c.id, c.name]; }));
  var projectPairs = [["","全部项目"]].concat(taskProjectOptions().map(function(p){ return [p.id, p.name]; }));
  /* 深链或切版本后旧的项目筛选已不在当前范围：回到全部并同步 URL，避免无从清除的空表 */
  if(f.project && !projectPairs.some(function(p){ return p[0] === f.project; })){
    f.project = "";
    syncRoute(false);
  }
  return '<div class="vd-filters">'
    + '<label class="vd-search">' + icon("search", 13)
    + '<input type="search" data-vd-filter="q" value="' + esc(f.q) + '" placeholder="' + (multi ? "搜索标题、负责人或项目" : "搜索标题或负责人") + '" aria-label="搜索版本工作项"></label>'
    + (multi ? selectHTML("project", projectPairs, f.project, "按项目筛选") : '')
    + selectHTML("status", STATUS_FILTERS, f.status, "按状态筛选")
    + selectHTML("cat", catPairs, f.cat, "按分类筛选")
    + selectHTML("owner", ownerPairs, f.owner, "按负责人筛选")
    + selectHTML("type", TYPE_FILTERS, f.type, "按类型筛选")
    + selectHTML("pub", PUB_FILTERS, f.pub, "按发布状态筛选")
    + selectHTML("sort", SORTS, f.sort, "排序方式")
    + '<button class="btn sm ghost smart-sort-dir" type="button" data-vd-sortdir aria-label="切换排序方向" title="'
      + (vdSortDir(f) === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序") + '">'
      + (vdSortDir(f) === "desc" ? "↓" : "↑") + '</button>'
    + '<span class="sp"></span>'
    + '<button class="btn sm ghost" type="button" data-vd-filter-reset>清空筛选</button>'
    + (writable() && !readOnly()
      ? '<button class="btn sm" type="button" data-vd-tool="tasks" title="勾选关联已有工作项，或在此版本新建工作项">管理工作项</button>'
      : '')
    + '<button class="btn sm" type="button" data-vd-board title="在看板中按此版本筛选">在看板中查看</button>'
    + '</div>' + linkedBarHTML();
}
function scopeHTML(){
  var rows = filteredTasks();
  var multi = scopeMultiProject();
  var body = rows.map(function(t){
    var over = isOver(t);
    return '<tr data-open-task="' + esc(t.id) + '" tabindex="0" title="打开工作项详情">'
      + (multi ? '<td class="vd-muted">' + esc(taskProjectName(t)) + '</td>' : '')
      + '<td class="vd-tt vd-tt-stack"><span class="vd-tt-line"><span class="vd-tname">' + esc(t.title) + '</span>'
      + (t._pre ? '<span class="tag ghost vd-pre" title="首版上线前未绑版本，统计上折算进本版本">上线前归入</span>' : "")
      + taskPublicationHTML(t)
      + '</span>'
      + (t.demandId || t.branchId || t.reqDocId
        ? '<span class="vd-rels">' + entityChip("demand", t.demandId, demandLabel(t.demandId))
          + entityChip("branch", t.branchId, branchName(t.branchId))
          + reqDocChip(t.reqDocId, t.reqDocTitle) + '</span>'
        : "")
      + '</td>'
      + '<td>' + (typeBadgeHTML(t.itemType) || (t.itemType === "task" ? '<span class="mini-tag">任务</span>' : '')) + '</td>'
      + '<td>' + (isDone(t) ? '<span class="tag tag-success">已完成</span>'
        : '<span class="tag ' + (over ? "tag-danger" : "tag-info") + '">' + esc(colName(t.boardColumn)) + '</span>') + '</td>'
      + '<td>' + esc(t.owner || "—") + '</td>'
      + '<td class="num">' + windowCell(t, over) + '</td></tr>';
  }).join("") || emptyRow(multi ? 6 : 5, st.tasks.length ? "没有匹配的工作项，试试清空筛选。" : "该版本还没有工作项。");
  var meta = '<span class="meta-right">' + rows.length + " / " + st.tasks.length + " 项</span>";
  return scopeFiltersHTML() + panel("版本范围", meta,
    tableWrap((multi ? '<th>项目</th>' : '') + '<th>工作项</th><th>类型</th><th>状态</th><th>负责人</th><th class="num">计划窗口</th>', body, "vd-scope-tbl" + (multi ? " is-multi" : ""))
    + '<p class="foot-note">计划窗口 = 工作项开始 → 截止；预估 / 实际工时在「更多 → 工时与构成」查看。'
    + (st.tasks.some(function(t){ return t._pre; }) ? ' 范围含首版上线前未绑版本的折算项，行内标注。' : '') + '</p>');
}
/* 计划窗口：开始 → 截止；只有一侧时如实只显示一侧，逾期单独标红 */
function shortDate(s){ return s ? dateText(s).substring(5) : ""; }
function windowCell(t, over){
  var from = shortDate(t.startDate), to = shortDate(t.dueDate);
  var txt = from && to ? from + " → " + to : (to ? "截止 " + to : (from ? from + " 起" : "—"));
  return esc(txt) + (over ? ' <span class="vd-over">逾期</span>' : "");
}

/* ==================== 需求 ==================== */

/* 已排需求的筛选与分组只作用于展示层：数据口径仍是「目标版本指向本版本、不含已关闭」 */
var demTable = { q:"", state:"", priority:"", project:"", group:"none", subgroup:"none", collapsed:{} };
function resetDemTable(){ demTable = { q:"", state:"", priority:"", project:"", group:"none", subgroup:"none", uncovered:false, collapsed:{} }; }
function demProjectName(d){
  var name = d && (d.reqName || reqNameById(d.reqId));
  return name && name !== "无" ? name : ((d && d.reqId) || "未归属项目");
}
function demProjectOptions(rows){
  var ids = [], names = {}, out = [];
  rows.forEach(function(d){
    var pid = d.reqId || "";
    if(!pid || names[pid] !== undefined) return;
    names[pid] = demProjectName(d);
    ids.push(pid);
  });
  ids.sort(function(a, b){ return names[a].localeCompare(names[b], "zh-CN"); });
  ids.forEach(function(pid){ out.push([pid, names[pid]]); });
  return out;
}
function demGroupDims(rows){
  var out = [{ key:"status", label:"按状态" }, { key:"priority", label:"按优先级" }, { key:"kind", label:"按类型" }];
  if(demProjectOptions(rows).length > 1) out.push({ key:"project", label:"按项目" });
  return out;
}
function demGroupKeyOf(d, mode){
  if(mode === "status") return d.status || "review";
  if(mode === "priority") return d.priority || "";
  if(mode === "kind") return d.itemKind || "";
  if(mode === "project") return d.reqId || "";
  return "";
}
function demGroupLabelOf(key, mode){
  if(mode === "status") return demandStatusName(key);
  if(mode === "priority") return key ? key + " · " + priName(key) : "未设优先级";
  if(mode === "kind") return key || "其他";
  if(mode === "project") return key ? demProjectName({ reqId:key }) : "未归属项目";
  return "";
}
function demEffectiveSub(){ return demTable.group !== "none" && demTable.subgroup !== "none" && demTable.subgroup !== demTable.group ? demTable.subgroup : "none"; }
function demFilteredRows(rows){
  var q = String(demTable.q || "").trim().toLowerCase();
  var cov = extra.coverage.rows;
  return rows.filter(function(d){
    if(demTable.state && d.status !== demTable.state) return false;
    if(demTable.priority && (demTable.priority === "__none__" ? !!d.priority : d.priority !== demTable.priority)) return false;
    if(demTable.project && (demTable.project === "__none__" ? !!d.reqId : d.reqId !== demTable.project)) return false;
    /* 覆盖数据未到位时不做未覆盖过滤，避免把整表误判成“全部未覆盖” */
    if(demTable.uncovered && cov && cov[d.id] && num(cov[d.id].caseTotal)) return false;
    if(q && (String(d.title || "") + " " + String(demandNoText(d.demandNo) || "")).toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}
function demToolbarHTML(rows){
  var states = [], seenState = {}, order = ["review", "pass", "plan", "done"];
  rows.forEach(function(d){ var s = d.status || "review"; if(seenState[s]) return; seenState[s] = 1; states.push(s); });
  states.sort(function(a, b){ return order.indexOf(a) - order.indexOf(b); });
  var pris = [], seenPri = {};
  rows.forEach(function(d){ if(!d.priority || seenPri[d.priority]) return; seenPri[d.priority] = 1; pris.push(d.priority); });
  pris.sort();
  var projects = demProjectOptions(rows), multi = projects.length > 1;
  var dims = demGroupDims(rows);
  return '<div class="version-task-tools vd-dem-tools">'
    + '<input type="search" data-vd-demfilter="q" value="' + esc(demTable.q) + '" placeholder="搜索需求标题或编号" aria-label="搜索已排需求" autocomplete="off" />'
    + '<select data-vd-demfilter="state" aria-label="按需求状态筛选"><option value="">全部状态</option>'
      + states.map(function(s){ return '<option value="' + esc(s) + '"' + (demTable.state === s ? ' selected' : '') + '>' + esc(demandStatusName(s)) + '</option>'; }).join("") + '</select>'
    + '<select data-vd-demfilter="priority" aria-label="按优先级筛选"><option value="">全部优先级</option><option value="__none__"' + (demTable.priority === "__none__" ? ' selected' : '') + '>未设优先级</option>'
      + pris.map(function(p){ return '<option value="' + esc(p) + '"' + (demTable.priority === p ? ' selected' : '') + '>' + esc(p + " · " + priName(p)) + '</option>'; }).join("") + '</select>'
    + (multi ? '<select data-vd-demfilter="project" aria-label="按项目筛选"><option value="">全部项目</option>'
      + projects.map(function(pj){ return '<option value="' + esc(pj[0]) + '"' + (demTable.project === pj[0] ? ' selected' : '') + '>' + esc(pj[1]) + '</option>'; }).join("") + '</select>' : '')
    + '<select data-vd-demgroup aria-label="需求主分组方式"><option value="none">不分组</option>'
      + dims.map(function(dim){ return '<option value="' + dim.key + '"' + (demTable.group === dim.key ? ' selected' : '') + '>' + dim.label + '</option>'; }).join("") + '</select>'
    + '<select data-vd-dem-subgroup aria-label="需求次分组方式"' + (demTable.group === "none" ? ' disabled' : '') + '><option value="none">不分组</option>'
      + dims.filter(function(dim){ return dim.key !== demTable.group; }).map(function(dim){ return '<option value="' + dim.key + '"' + (demTable.subgroup === dim.key ? ' selected' : '') + '>' + dim.label + '</option>'; }).join("") + '</select>'
    + '</div>';
}
function demandCaseCell(d){
  var cell = '<td class="num vd-case-cell">';
  var cov = extra.coverage.rows, row = cov && cov[d.id], total = row ? num(row.caseTotal) : 0;
  if(!cov){
    cell += '<span class="vd-muted">' + (extra.coverage.loading ? "…" : "—") + '</span>';
  }else if(!total){
    cell += '<span class="vd-muted">未关联</span>';
  }else{
    var bad = num(row.failed) + num(row.blocked);
    cell += '<span class="vd-case-n' + (bad ? " is-bad" : "") + '" title="用例 ' + total + ' 条'
      + (bad ? " · 失败 / 阻塞 " + bad + " 条" : "") + '">' + total + ' 条</span>';
  }
  if(writable() && !readOnly()){
    cell += '<button type="button" class="btn sm soft vd-writecase" data-vd-writecase="' + esc(d.id) + '"'
      + (d.reqId ? ' data-req="' + esc(d.reqId) + '"' : "")
      + ' title="为该需求新建用例，自动带上需求与工作项上下文">' + (total ? "加用例" : "写用例") + '</button>';
  }
  return cell + '</td>';
}
function demandRowHTML(d){
  var linked = st.tasks.filter(function(t){ return t.demandId === d.id; }).length;
  /* 补录与「管理工作项」同权限口径：需求仍需在排期中，且有项目发布管理权限 */
  var canFill = writable() && !readOnly() && d.status === "plan" && d.canSchedule === true;
  return '<tr data-vd-demand="' + esc(d.id) + '" tabindex="0" title="打开需求详情">'
    + '<td class="vd-tt"><span class="vd-no">' + esc(demandNoText(d.demandNo) || "—") + '</span>'
    + '<span class="vd-tname">' + esc(d.title) + '</span></td>'
    + '<td>' + esc(d.itemKind || "其他") + '</td>'
    + '<td><span class="tag ' + (d.status === "done" ? "tag-plum" : d.status === "plan" ? "tag-info" : "ghost") + '">' + esc(demandStatusName(d.status)) + '</span></td>'
    + '<td>' + esc(d.priority || "—") + '</td>'
    + '<td class="num">' + esc(dateText(d.expectDate) || "—") + '</td>'
    + '<td class="num vd-rel-cell">' + (linked
      ? '<span title="该需求名下已绑定到本版本的工作项数量（不含未绑定本版本的工作项）">' + linked + ' 项</span>' + linkBtn("demand", d.id, d.title)
      : '<span class="vd-muted" title="本版本的工作项还没有挂到这条需求">未挂工作项</span>')
      + (canFill
        ? '<button class="btn sm vd-backfill" type="button" data-vd-backfill="' + esc(d.id) + '" title="把该需求名下未加入本版本的工作项补录进来">补录工作项</button>'
        : '')
      + '</td>'
    + demandCaseCell(d) + '</tr>';
}
function demGroupHeadHTML(kind, key, label, count, open, parentKey){
  var attr = kind === "sub" ? "data-vd-dem-stoggle" : "data-vd-dem-gtoggle";
  return '<tr class="vd-dem-grow' + (kind === "sub" ? " is-sub" : "") + '"><td colspan="7">'
    + '<button type="button" class="vd-dem-gtoggle" ' + attr + '="' + esc(key) + '"'
      + (kind === "sub" ? ' data-vd-dem-parent="' + esc(parentKey) + '"' : "")
      + ' aria-expanded="' + (open ? "true" : "false") + '">'
    + icon(open ? "down" : "right", 12) + '<b>' + esc(label) + '</b><span>' + count + ' 条</span></button></td></tr>';
}
function demandGroupedBody(rows, rowFn){
  if(!rows.length) return '<tr><td colspan="7" class="foot-note tbl-empty">没有匹配的需求，试试清空搜索或切换筛选。</td></tr>';
  var main = demTable.group, sub = demEffectiveSub();
  if(main === "none") return rows.map(rowFn).join("");
  var groups = [], seen = {};
  rows.forEach(function(d){
    var pk = demGroupKeyOf(d, main), g = seen[pk];
    if(!g){ g = { key:pk, label:demGroupLabelOf(pk, main), rows:[], subs:[], subSeen:{} }; seen[pk] = g; groups.push(g); }
    g.rows.push(d);
    if(sub === "none") return;
    var sk = demGroupKeyOf(d, sub), s = g.subSeen[sk];
    if(!s){ s = { key:sk, label:demGroupLabelOf(sk, sub), rows:[] }; g.subSeen[sk] = s; g.subs.push(s); }
    s.rows.push(d);
  });
  return groups.map(function(g){
    var gk = "g:" + g.key, gopen = !demTable.collapsed[gk], inner = "";
    if(gopen){
      if(sub === "none") inner = g.rows.map(rowFn).join("");
      else inner = g.subs.map(function(s){
        var sk = "s:" + g.key + "/" + s.key, sopen = !demTable.collapsed[sk];
        return demGroupHeadHTML("sub", s.key, s.label, s.rows.length, sopen, g.key) + (sopen ? s.rows.map(rowFn).join("") : "");
      }).join("");
    }
    return demGroupHeadHTML("group", g.key, g.label, g.rows.length, gopen) + inner;
  }).join("");
}
function demandTableInner(rows){
  return tableWrap('<th>需求</th><th>类型</th><th>状态</th><th>优先级</th><th class="num">期望日期</th><th class="num">本版本工作项</th><th class="num">用例</th>',
    demandGroupedBody(demFilteredRows(rows), demandRowHTML));
}
function paintDemandTables(){
  if(!host || !extra.demands.rows) return;
  var box = host.querySelector('[data-vd-dem-box="demands"]');
  if(box) box.innerHTML = demandTableInner(extra.demands.rows);
}
function demandStatusName(s){
  return s === "plan" ? "已排期" : s === "done" ? "已完成" : s === "pass" ? "已通过" : s === "closed" ? "已关闭"
    : s === "rej" ? "已拒绝" : (s === "canceled" || s === "cancelled") ? "已取消" : "待评审";
}
function demandsHTML(){
  return demandsPanelHTML() + candidatePanelHTML();
}
/* 文档页签：显式挂载（可解除）+ 需求关联 + 工作项引用三条来源合到一处；
   文档本身不挂版本，归属仍按需求 / 工作项，这里只维护版本—文档的引用 */
function docSourceTag(src){
  if(src === "manual") return '<span class="tag tag-plum">手动挂载</span>';
  if(src === "task") return '<span class="tag ghost">工作项引用</span>';
  if(src === "demand") return '<span class="tag ghost">需求关联</span>';
  return '<span class="tag ghost">关联</span>';
}
function docPickerHTML(linked){
  var canEdit = writable() && !readOnly();
  if(!canEdit) return "";
  var pick = extra.docPick;
  if(pick.error){
    return '<div class="vd-doc-add"><span class="vd-muted">候选文档加载失败：' + esc(pick.error) + '</span>'
      + '<button class="btn sm ghost" type="button" data-vd-docs-goto>去文档模块</button></div>';
  }
  if(!pick.rows){
    return '<div class="vd-doc-add"><span class="vd-muted">正在整理可关联的文档…</span></div>';
  }
  var linkedIds = {};
  (linked || []).forEach(function(d){ linkedIds[d.id] = 1; });
  var opts = pick.rows.filter(function(d){ return !linkedIds[d.id]; });
  var select;
  if(!pick.rows.length){
    select = '<select class="mini-select" data-vd-doc-pick disabled><option>覆盖项目内还没有文档</option></select>';
  }else if(!opts.length){
    select = '<select class="mini-select" data-vd-doc-pick disabled><option>覆盖项目内的文档都已关联</option></select>';
  }else{
    select = '<select class="mini-select" data-vd-doc-pick aria-label="选择要关联的文档">'
      + '<option value="">选择要关联的文档…</option>'
      + opts.map(function(d){
        var label = (d.docType ? docTypeName(d.docType) + " · " : "") + (d.title || "未命名文档")
          + (d.reqName ? "（" + d.reqName + "）" : "");
        return '<option value="' + esc(d.id) + '">' + esc(label) + '</option>';
      }).join("") + '</select>';
  }
  return '<div class="vd-doc-add">' + select
    + '<button class="btn sm" type="button" data-vd-doc-link' + (opts.length ? "" : " disabled") + '>关联文档</button>'
    + '<button class="btn sm ghost" type="button" data-vd-docs-goto>去文档模块</button></div>';
}
function docsHTML(){
  var slot = extra.docs, canEdit = writable() && !readOnly();
  var meta = '<span class="meta-right">' + (slot.rows ? (slot.page ? slot.page.total : slot.rows.length) + ' 篇' : '')
    + ' · 手动挂载与需求 / 工作项引用</span>';
  if(slot.error) return panel("交付文档", meta,
    '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(slot.error) + '</p>');
  if(!slot.rows) return panel("交付文档", meta, UI.skeletonRows(2));
  var add = docPickerHTML(slot.rows);
  if(!slot.rows.length) return panel("交付文档", meta,
    '<div class="vd-docs-empty"><p class="hint vd-tl-empty">还没有交付文档：可以手动关联技术方案、上线清单，需求文档会随需求排期自动汇总。</p></div>'
    + add);
  var body = slot.rows.map(function(d){
    var title = d.title || "未命名文档";
    return '<tr data-vd-doc-row="' + esc(d.id) + '">'
      + '<td class="vd-tt"><button class="vd-rel" type="button" data-vd-doc="' + esc(d.id) + '"'
      + ' title="在新标签页打开文档：' + esc(title) + '">'
      + icon("note", 11) + '<span>' + esc(title) + '</span></button></td>'
      + '<td>' + esc(d.docType ? docTypeName(d.docType) : "—") + '</td>'
      + '<td>' + esc(d.reqName || "—") + '</td>'
      + '<td>' + docSourceTag(d.source) + '</td>'
      + '<td>' + esc(d.owner || "—") + '</td>'
      + '<td class="num">' + esc(d.updatedAt ? fmtReleaseTime(d.updatedAt).slice(0, 16) : "—") + '</td>'
      + '<td class="num">' + (canEdit && d.source === "manual"
        ? '<button class="icon-btn sm danger" type="button" data-vd-doc-unlink="' + esc(d.id) + '"'
          + ' title="解除挂载" aria-label="解除挂载">' + icon("close", 13) + '</button>'
        : '') + '</td></tr>';
  }).join("");
  return panel("交付文档", meta,
    tableWrap('<th>文档</th><th>类型</th><th>所属项目</th><th>来源</th><th>负责人</th><th class="num">更新时间</th><th class="num">操作</th>', body)
    + sideMoreHTML("docs") + add);
}
/* 手动挂载后同时刷新清单与候选：已挂载的要从选择框里去掉 */
function refreshDocsSide(){
  extra.docs = side();
  extra.docPick = side();
  ensureSide("docs");
  ensureSide("docPick");
  renderAll();
}
/* 版本候选：待评审需求被列入本版本的意向，不计入版本范围与发布检查，评审通过并排期后才落地 */
function candidatePanelHTML(){
  var rows = (st.allDemands || []).filter(function(d){ return d.candidateVersionId === st.id; });
  if(!rows.length) return "";
  var canEdit = writable() && !readOnly();
  var body = rows.map(function(d){
    return '<tr data-vd-demand="' + esc(d.id) + '" tabindex="0" title="打开需求详情">'
      + '<td class="vd-tt"><span class="vd-no">' + esc(demandNoText(d.demandNo) || "—") + '</span>'
      + '<span class="vd-tname">' + esc(d.title) + '</span></td>'
      + '<td><span class="tag ' + (d.status === "pass" ? "tag-success" : "ghost") + '">' + esc(demandStatusName(d.status)) + '</span></td>'
      + '<td>' + esc(d.priority || "—") + '</td>'
      + '<td class="num">' + esc(dateText(d.expectDate) || "—") + '</td>'
      + '<td class="vd-rel-cell">' + (canEdit
        ? '<button class="btn sm" type="button" data-vd-uncandidate="' + esc(d.id) + '" title="不再把该需求列入本版本">移出候选</button>'
        : '<span class="vd-muted">—</span>') + '</td></tr>';
  }).join("");
  return panel("版本候选", '<span class="meta-right">' + rows.length + ' 项 · 待评审，未计入版本范围</span>',
    tableWrap('<th>需求</th><th>状态</th><th>优先级</th><th class="num">期望日期</th><th>操作</th>', body)
    + '<p class="foot-note">候选只是「计划放到本版本」的意向，评审通过并正式排期后才计入版本范围与发布检查。</p>');
}
function demandsPanelHTML(){
  var slot = extra.demands;
  if(slot.error) return panel("已排需求", "", '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(slot.error) + '</p>');
  if(!slot.rows) return panel("已排需求", "", UI.skeletonRows(3));
  if(!slot.rows.length){
    var canAdd = writable() && !readOnly();
    return panel("已排需求", "", UI.emptyState({
      icon:"demand", title:"没有排到该版本的需求",
      text: canAdd
        ? "先添加一条需求；评审通过并排期到本版本后，会在这里汇总，已关闭的不计入。"
        : "在需求池里把需求的目标版本指向这里，就能在此汇总；已关闭的需求不计入。", compact:true,
      actionLabel: canAdd ? "添加需求" : "去需求池挑需求", actionCmd: canAdd ? "add-demand" : "goto-demands"
    }));
  }
  /* 覆盖数据到位后给一个「未覆盖」一键筛选；没有缺口时不占位 */
  var cov = extra.coverage.rows;
  var uncovered = cov ? slot.rows.filter(function(d){ return !cov[d.id] || !num(cov[d.id].caseTotal); }).length : 0;
  var covChip = cov && uncovered
    ? '<button type="button" class="vd-cov-chip' + (demTable.uncovered ? " on" : "") + '" data-vd-covtoggle title="只显示还没有关联用例的需求">未覆盖 ' + uncovered + ' 项</button> · '
    : "";
  return panel("已排需求", '<span class="meta-right" title="需求按「目标版本」规划，工作项按「计划版本」归组。">' + covChip + '共 ' + slot.rows.length + ' 项 · 目标版本指向本版本，不含已关闭</span>',
    demToolbarHTML(slot.rows) + '<div data-vd-dem-box="demands">' + demandTableInner(slot.rows) + '</div>');
}

/* ==================== 发布 ==================== */

function planStatusName(s){
  /* 收敛到 PLAN_STATUS_META（P2-11）；未保存计划仍显示「未创建」 */
  return (PLAN_STATUS_META[s] || {}).name || s || "未创建";
}
function releasesHTML(){
  if(releaseScopeBlocked()) return '<div class="vd-rel-split">' + '<section class="panel vd-panel">'
    + releaseScopeStateHTML() + '</section></div>';
  return '<div class="vd-ready">' + releaseInsightHTML() + readyUpstreamHTML()
    + '<div class="vd-ready-grid"><div class="vd-ready-main">' + readyChecklistHTML() + '</div>'
    + '<aside class="vd-ready-side">' + readyVerdictHTML() + '</aside></div>'
    + coverageReleasePanel()
    + '<div class="vd-rel-split">' + plansPanel() + recordsPanel() + '</div></div>';
}

/* 发布准备：把测试结论、必测、缺陷、交付说明与发布记录压成一条清单。
   数据全部来自已有的只读聚合，不在这里修改用例、工作项或计划。 */
var READY_POLICY = { strict:"严格", standard:"标准", loose:"宽松" };
function readyCheck(){
  var c = extra.check.rows;
  return c && typeof c === "object" ? c : null;
}
function readyPassRate(c){
  var denom = num(c.caseTotal) - num(c.caseSkipped);
  if(denom <= 0) return "—";
  return String(Math.round(num(c.casePassed) * 1000 / denom) / 10) + "%";
}
function readyUpstreamHTML(){
  var c = readyCheck();
  if(!c){
    if(extra.check.error) return "";
    return '<button class="vd-ready-upstream" type="button" data-vd-tab="test" disabled>'
      + '<span class="skel skel-dot"></span><span class="tx"><b>上游 · 本版本测试结论</b><span>正在汇总测试计划结果…</span></span></button>';
  }
  var failed = num(c.caseFailed), blocked = num(c.caseBlocked);
  var tone = failed ? "is-bad" : (blocked ? "is-warn" : "is-ok");
  var chip = failed ? "有失败" : (blocked ? "有阻塞" : "全部通过");
  return '<button class="vd-ready-upstream ' + tone + '" type="button" data-vd-tab="test">'
    + '<span class="ui ' + (failed || blocked ? "warn" : "ok") + '">' + icon(failed || blocked ? "alert" : "check", 14) + '</span>'
    + '<span class="tx"><b>上游 · 本版本测试结论</b><span>通过率 ' + esc(readyPassRate(c))
    + ' · 必测 ' + num(c.requiredPassed) + '/' + num(c.requiredTotal)
    + ' · ' + failed + ' 条失败 / ' + blocked + ' 条阻塞</span></span>'
    + '<span class="tag ' + (failed ? "tag-danger" : blocked ? "tag-warning" : "tag-success") + '">' + chip + '</span>'
    + '<span class="link">查看测试详情</span></button>';
}
function readyRowHTML(o){
  return '<div class="vd-ready-row is-' + o.tone + '">'
    + '<span class="vd-ready-ic">' + icon(o.icon, 16) + '</span>'
    + '<div class="vd-ready-main"><div class="vd-ready-title"><b>' + esc(o.title) + '</b>'
    + (o.chip ? '<span class="tag ' + o.chipTone + '">' + esc(o.chip) + '</span>' : '') + '</div>'
    + '<div class="vd-ready-sub">' + esc(o.sub) + '</div>'
    + (o.extraHTML || "") + '</div>'
    + '<div class="vd-ready-metric"><b>' + esc(o.metric) + '</b><span>' + esc(o.unit) + '</span></div>'
    + (o.act ? '<button class="btn sm ghost vd-ready-act" type="button" ' + o.act + '>' + esc(o.label) + '</button>' : '')
    + '</div>';
}
function readyChecklistHTML(){
  var head = '<div class="panel-head vd-ready-head"><div><h3>发布准备</h3>'
    + '<p class="sub">按本版本全部测试计划核对；阻断项处理完，或填写偏差原因后才能记录发布。</p></div>'
    + '<span class="sp"></span><span class="vd-ready-policy">策略 · '
    + esc(READY_POLICY[(readyCheck() || {}).policy] || "标准") + '</span></div>';
  var c = readyCheck();
  if(!c){
    return '<section class="panel vd-panel vd-ready-panel">' + head
      + (extra.check.error ? '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(extra.check.error) + '</p>'
        : UI.skeletonRows(5)) + '</section>';
  }
  var rows = [];
  var demandsTotal = num(c.demandsTotal), demandsCovered = num(c.demandsCovered);
  var uncovered = Math.max(0, demandsTotal - demandsCovered);
  rows.push({
    icon:"layers", title:"需求覆盖",
    sub: demandsTotal ? "已覆盖 " + demandsCovered + " / " + demandsTotal + " 个需求"
      : "本版本范围还没有需求，暂无覆盖口径",
    metric: demandsTotal ? String(demandsCovered) : "—", unit: demandsTotal ? "/ " + demandsTotal + " 需求" : "需求",
    tone: demandsTotal ? (uncovered ? "warn" : "ok") : "todo",
    chip: demandsTotal ? (uncovered ? "待补用例" : "已覆盖") : "暂无需求",
    chipTone: demandsTotal ? (uncovered ? "tag-warning" : "tag-success") : "ghost",
    act: uncovered ? 'data-vd-uncovered title="只显示还没有用例的需求"' : 'data-vd-tab="demands"',
    label: uncovered ? "补用例" : "查看需求"
  });
  var requiredTotal = num(c.requiredTotal), requiredPassed = num(c.requiredPassed);
  var requiredFailed = num(c.requiredFailed), requiredUntested = num(c.requiredUntested);
  rows.push({
    icon:"review", title:"必测用例",
    sub: requiredTotal
      ? [requiredFailed ? "失败或阻塞 " + requiredFailed + " 条" : "", requiredUntested ? "未执行或跳过 " + requiredUntested + " 条" : ""]
        .filter(Boolean).join(" · ") || "全部必测已执行并通过"
      : "测试计划里还没有标记「发布必测」的用例",
    metric: requiredTotal ? String(requiredPassed) : "—", unit: requiredTotal ? "/ " + requiredTotal + " 条" : "条",
    tone: requiredFailed ? "bad" : (requiredUntested ? "warn" : (requiredTotal ? "ok" : "todo")),
    chip: requiredFailed ? "有失败" : (requiredUntested ? "待执行" : (requiredTotal ? "已通过" : "未标记")),
    chipTone: requiredFailed ? "tag-danger" : (requiredUntested ? "tag-warning" : (requiredTotal ? "tag-success" : "ghost")),
    act:'data-vd-tab="test"', label:"打开计划"
  });
  var failed = num(c.caseFailed), blocked = num(c.caseBlocked);
  rows.push({
    icon:"alert", title:"失败 / 阻塞",
    sub: failed || blocked ? "版本内用例失败 " + failed + " 条、阻塞 " + blocked + " 条" : "本版本测试计划内没有失败或阻塞",
    metric: String(failed + blocked), unit: "条",
    tone: failed || blocked ? "bad" : "ok",
    chip: failed || blocked ? "需处理" : "已清零", chipTone: failed || blocked ? "tag-danger" : "tag-success",
    act:'data-vd-tab="test"', label:"去计划修复"
  });
  var openDefects = num(c.defectOpen), blockingDefects = num(c.defectBlocking);
  var defectBlocks = c.policy === "loose" ? false : (c.policy === "strict" ? openDefects > 0 : blockingDefects > 0);
  var defectSub;
  if (c.policy === "strict") {
    defectSub = openDefects ? "未关闭缺陷 " + openDefects + " 项；严格策略下全部卡发布" : "没有未关闭缺陷";
  } else if (blockingDefects) {
    defectSub = "致命 / 严重且未关闭 " + blockingDefects + " 项"
      + (openDefects > blockingDefects ? "，另有 " + (openDefects - blockingDefects) + " 个一般 / 轻微未关闭" : "");
  } else {
    defectSub = openDefects ? "只有一般 / 轻微缺陷未关闭 " + openDefects + " 项，不卡发布" : "没有未关闭的致命 / 严重缺陷";
  }
  rows.push({
    icon:"alert", title:"阻断缺陷",
    sub: defectSub,
    metric: String(c.policy === "strict" ? openDefects : (blockingDefects || openDefects)), unit: "项",
    tone: defectBlocks ? "bad" : (openDefects ? "warn" : "ok"),
    chip: defectBlocks ? "阻断发布" : (openDefects ? "待确认" : "已清零"),
    chipTone: defectBlocks ? "tag-danger" : (openDefects ? "tag-warning" : "tag-success"),
    /* 前几条缺陷直接内联成 chip，点开任务抽屉；其余走「查看缺陷」的列表口径 */
    extraHTML: blockingDefectChipsHTML(c.blockingDefects, {
      total: blockingDefectTotal(c.policy, openDefects, blockingDefects),
      moreAttr: "data-vd-defects"
    }),
    act:"data-vd-defects", label:"查看缺陷"
  });
  var note = extra.note;
  var pending = num(note.pending);
  rows.push({
    icon:"note", title:"交付说明",
    sub: note.error ? "交付说明暂不可用" : (note.rows ? (pending ? pending + " 处对外表述待确认，确认后才会进入导出件" : "待确认项已清零，可进入导出件")
      : "正在汇总交付说明…"),
    metric: note.rows ? String(pending) : "—", unit: "处",
    tone: note.error ? "todo" : (note.rows ? (pending ? "warn" : "ok") : "todo"),
    chip: note.error ? "暂不可用" : (note.rows ? (pending ? "待确认" : "已确认") : "加载中"),
    chipTone: note.error ? "ghost" : (note.rows ? (pending ? "tag-warning" : "tag-success") : "ghost"),
    act: note.rows ? "data-vd-delivery" : "", label: pending ? "去确认" : "查看交付"
  });
  var rec = extra.records, eligible = (rec.rows || []).filter(recordEligible);
  var canRecord = st.version && st.version.canPublish === true && !readOnly();
  rows.push({
    icon:"upload", title:"发布记录",
    sub: rec.error ? "发布记录暂不可用" : (rec.rows ? (eligible.length
      ? "已有 " + eligible.length + " 次成功的生产发布，交付报告按发布事实生成"
      : "还没有成功的生产发布记录；记录后实际交付才算数") : "正在加载发布记录…"),
    metric: rec.rows ? String(eligible.length) : "—", unit: "次",
    tone: rec.error ? "todo" : (rec.rows && eligible.length ? "ok" : "todo"),
    chip: rec.error ? "暂不可用" : (rec.rows && eligible.length ? "已记录" : "未记录"),
    chipTone: rec.error ? "ghost" : (rec.rows && eligible.length ? "tag-success" : "ghost"),
    act: canRecord ? 'data-vd-tool="actual"' : "", label:"记录发布"
  });
  var blockers = (c.blockers || []).length, reminders = (c.reminders || []).length;
  return '<section class="panel vd-panel vd-ready-panel">' + head
    + '<div class="vd-ready-rows">' + rows.map(readyRowHTML).join("") + '</div>'
    + '<div class="vd-ready-note"><b>与交付报告同一口径：</b>致命 / 严重且未关闭的缺陷会卡发布；一般与轻微只提醒。发布检查只读汇总，不修改用例与工作项。</div>'
    + '<div class="vd-ready-foot">'
    + (blockers || reminders
      ? '<span class="' + (blockers ? "vd-over" : "hint") + '">' + (blockers ? blockers + " 项阻断" : "")
        + (blockers && reminders ? " · " : "") + (reminders ? reminders + " 项提醒" : "") + '</span>'
      : '<span class="hint">' + icon("check", 12) + ' 检查项已满足</span>')
    + '<span class="sp"></span><button class="btn sm ghost" type="button" data-vd-tab="test">打开测试计划</button>'
    + (canRecord ? '<button class="btn sm primary" type="button" data-vd-tool="actual">记录发布</button>' : "")
    + '</div></section>';
}
function readyVerdictHTML(){
  var c = readyCheck();
  if(!c){
    return '<section class="panel vd-panel vd-ready-verdict">'
      + (extra.check.error ? '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(extra.check.error) + '</p>'
        : UI.skeletonRows(3)) + '</section>';
  }
  var verdict = c.verdict === "block" ? "block" : (c.verdict === "pass" ? "pass" : "warn");
  var blockers = (c.blockers || []).length, reminders = (c.reminders || []).length;
  var canRecord = st.version && st.version.canPublish === true && !readOnly();
  var title = verdict === "block" ? "暂不可发布" : (verdict === "pass" ? "可以记录发布" : "有提醒，可以记录发布");
  var desc = verdict === "block"
    ? ((c.blockers && c.blockers[0]) || "存在阻断项") + "；处理完或填写偏差原因后可记录发布。"
    : (verdict === "pass" ? "阻断项已清零；记录后交付报告草稿会自动生成。"
      : ((c.reminders && c.reminders[0]) || "有 " + reminders + " 项提醒") + "；确认后可以记录发布。");
  return '<section class="panel vd-panel vd-ready-verdict is-' + verdict + '">'
    + '<div class="vd-ready-vtop"><span class="vd-ready-vic">' + icon(verdict === "pass" ? "check" : "alert", 18) + '</span>'
    + '<div><b>' + esc(title) + '</b><span>' + esc(desc) + '</span></div></div>'
    + '<div class="vd-ready-vchips"><span class="tag ' + (blockers ? "tag-danger" : "tag-success") + '">' + blockers + ' 项阻断</span>'
    + '<span class="tag ' + (reminders ? "tag-warning" : "tag-neutral") + '">' + reminders + ' 项提醒</span></div>'
    + '<div class="vd-ready-kpis">'
    + '<div><span>通过率</span><b>' + esc(readyPassRate(c)) + '</b></div>'
    + '<div><span>必测通过</span><b>' + num(c.requiredPassed) + '/' + num(c.requiredTotal) + '</b></div>'
    + '<div><span>' + (c.policy === "strict" ? "未关闭缺陷" : "阻断缺陷") + '</span><b>'
    + num(c.policy === "strict" ? c.defectOpen : c.defectBlocking) + '</b></div></div>'
    + (canRecord ? '<div class="vd-ready-vacts"><button class="btn primary" type="button" data-vd-tool="actual">记录发布</button>'
      + '<button class="btn ghost" type="button" data-vd-tab="test">打开测试计划</button></div>'
      : '<div class="vd-ready-vacts"><button class="btn ghost" type="button" data-vd-tab="test">打开测试计划</button></div>')
    + '<p class="vd-ready-vnote">策略：<b>' + esc(READY_POLICY[c.policy] || "标准")
    + '</b> · ' + (c.policy === "strict" ? "所有未关闭缺陷都会卡发布" : (c.policy === "loose" ? "阻断缺陷只提醒，不卡发布" : "致命 / 严重缺陷未关闭会卡发布")) + '</p>'
    + '</section>';
}

/* 发布体检结论条：把发布检查已经算好的事实压成一句话，AI 只负责起草处理清单 / 通知，
   不修改任何状态；结论与原因全部可回指到下方清单与链路体检。 */
function releaseInsightStamp(){
  var d = new Date();
  var pad = function(n){ return (n < 10 ? "0" : "") + n; };
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
}
function releaseInsightHTML(){
  if(releaseScopeBlocked()) return "";
  var c = readyCheck();
  var head = '<div class="rel-insight-head"><span class="ch-badge"><span class="spark">✦</span>发布体检结论</span>'
    + '<span class="tag tag-plum">规则体检 · 只读</span>'
    + '<span class="ch-insight-meta">范围：本版本全部测试计划与工作项 · 数据截至 '
    + esc(releaseInsightStamp()) + '</span></div>';
  if(!c){
    return '<section class="rel-insight">' + head + '<div class="rel-insight-body">'
      + (extra.check.error
        ? '<p class="ch-degraded">' + icon("alert", 13) + '<span>' + esc(extra.check.error) + '；结论与清单暂不可用，可稍后重新体检。</span></p>'
        : '<div class="skel skel-line w40" style="height:13px"></div><div class="skel skel-line w80"></div><div class="skel skel-line w60"></div>')
      + '</div></section>';
  }
  var blockers = (c.blockers || []).length, reminders = (c.reminders || []).length;
  var uncovered = Math.max(0, num(c.demandsTotal) - num(c.demandsCovered));
  var failed = num(c.caseFailed), blocked = num(c.caseBlocked);
  var requiredUntested = num(c.requiredUntested);
  var defectKey = c.policy === "strict" ? "defectOpen" : "defectBlocking";
  var defects = num(c[defectKey]);
  var bits = [];
  if(uncovered) bits.push("<b>" + uncovered + " 条需求</b>没有用例");
  if(failed || blocked) bits.push("<b>" + (failed + blocked) + " 条用例</b>失败或阻塞");
  if(requiredUntested) bits.push("<b>" + requiredUntested + " 条必测</b>未执行");
  if(defects) bits.push("<b>" + defects + " 个" + (c.policy === "strict" ? "未关闭" : "致命 / 严重") + "缺陷</b>");
  var verdict = c.verdict === "block" ? "block" : (c.verdict === "pass" ? "pass" : "warn");
  var title = verdict === "block" ? "暂不具备发布条件"
    : (verdict === "pass" ? "具备发布条件" : "有提醒，可以记录发布");
  var reason;
  if(verdict === "block"){
    reason = ((c.blockers && c.blockers[0]) || "存在阻断项")
      + (bits.length ? "；连同 " + bits.join("、") + " 一起处理后，或填写偏差原因即可放行。" : "；处理完或填写偏差原因后可记录发布。");
  }else if(verdict === "warn"){
    reason = ((c.reminders && c.reminders[0]) || reminders + " 项提醒")
      + (bits.length ? "；另需确认 " + bits.join("、") + "。" : "。")
      + "确认后可记录发布，记录后交付报告草稿自动生成。";
  }else{
    reason = "阻断项与提醒均已清零" + (bits.length ? "，但仍需留意 " + bits.join("、") + "。" : "；记录发布后交付报告草稿会自动生成。");
  }
  var canRecord = st.version && st.version.canPublish === true && !readOnly();
  var aiOn = readAiPref();
  var acts = "";
  if(aiOn){
    if(blockers || reminders) acts += '<button class="btn sm soft" type="button" data-vd-rel-ai="tasks">生成处理清单</button>';
    acts += '<button class="btn sm ghost" type="button" data-vd-rel-ai="notice">生成发布通知草稿</button>';
  }
  acts += '<button class="btn sm ghost" type="button" data-vd-recheck>' + icon("refresh", 13) + '重新体检</button>';
  return '<section class="rel-insight">' + head + '<div class="rel-insight-body">'
    + '<div class="ch-verdict">' + esc(title)
    + '<span class="tag ' + (blockers ? "tag-danger" : "tag-success") + '">' + blockers + ' 项阻断</span>'
    + '<span class="tag ' + (reminders ? "tag-warning" : "tag-neutral") + '">' + reminders + ' 项提醒</span></div>'
    + '<p class="ch-reason">' + reason + '</p>'
    + '<div class="ch-acts">' + acts + '</div>'
    + (aiOn ? '' : '<p class="ch-degraded">' + icon("alert", 13)
      + '<span>问沙漏已在个人设置中关闭：规则结论与下方清单不受影响，处理清单与通知草稿需开启后生成。</span></p>')
    + '<div class="rel-insight-foot"><span>结论只汇总已存在的缺陷、用例、工作项与版本范围事实，不修改任何状态</span>'
    + '<span class="sp"></span><button class="ch-link" type="button" data-vd-health>查看链路体检</button>'
    + (canRecord ? '<button class="ch-link" type="button" data-vd-tool="actual">记录发布</button>' : '')
    + '</div></div></section>';
}
/* 只带发布检查已有的字段：不替助手补人名、时间或未发生的发布事实 */
function releaseInsightPrompt(kind){
  var c = readyCheck();
  if(!c) return "";
  var lines = [];
  lines.push("版本：" + versionName() + "（项目：" + (reqNameById(st.reqId) || st.reqId || "未标注") + "）");
  lines.push("发布检查策略：" + (READY_POLICY[c.policy] || "标准")
    + "；结论：" + (c.verdict === "block" ? "暂不可发布" : (c.verdict === "pass" ? "可以发布" : "有提醒")));
  (c.blockers || []).forEach(function(b, i){ lines.push("阻断 " + (i + 1) + "：" + b); });
  (c.reminders || []).forEach(function(r, i){ lines.push("提醒 " + (i + 1) + "：" + r); });
  lines.push("需求覆盖：" + num(c.demandsCovered) + " / " + num(c.demandsTotal) + " 个需求有用例");
  lines.push("必测用例：" + num(c.requiredPassed) + " / " + num(c.requiredTotal) + " 通过；未执行或跳过 " + num(c.requiredUntested) + " 条");
  lines.push("版本内用例：通过 " + num(c.casePassed) + "，失败 " + num(c.caseFailed) + "，阻塞 " + num(c.caseBlocked) + "，跳过 " + num(c.caseSkipped));
  lines.push("缺陷：未关闭 " + num(c.defectOpen) + " 个，其中致命 / 严重 " + num(c.defectBlocking) + " 个");
  var facts = lines.join("\n");
  if(kind === "notice"){
    return "请基于以下只读事实，为「" + versionName() + "」起草一份发布通知，面向项目干系人："
      + "说明发布范围、测试结论、已知风险与上线后需要观察的点；语气平实、可直接发群。"
      + "只输出草稿，不要编造未列出的功能、人名或时间，不要承诺未确认的上线时间。\n\n" + facts;
  }
  return "请基于以下只读事实，为「" + versionName() + "」发布起草一份处理清单："
    + "按阻断优先、提醒其次排序，每项写清来源、建议动作和负责人角色（不要编造具体人名），标出哪些可以填写偏差原因放行。"
    + "只输出草稿供人工确认，不要创建或修改任何对象状态。\n\n" + facts;
}

function planDisplayName(p){
  var custom = String(p.name || "").trim();
  if(custom) return custom;
  return versionName() + " " + releaseEnvironmentName(p.environment || "production") + "发布";
}
function planOwnerName(p){
  var uid = p.ownerUserId;
  if(!uid) return "";
  var hit = (rt.wsMembersCache || []).filter(function(m){ return (m.userId || m.id) === uid; })[0];
  return (hit && (hit.displayName || hit.username || hit.userId)) || "";
}
function planLocalTaskCount(p){
  var ids = p.plannedTaskIds || [];
  return st.tasks.filter(function(t){ return ids.indexOf(t.id) !== -1; }).length;
}
function planCheckText(p){
  if(p.status === "draft") return "草稿：尚未做就绪检查";
  if(p.status === "ready") return "就绪：内容与环境已锁定；需交付项目全部发布后自动收口";
  if(p.status === "completed") return "已完成：由发布记录自动收口";
  return "已取消：不再执行";
}
/* 左栏一个计划一张卡：标题 / 状态 / 窗口常驻，记录发布是行内主操作，管理入口进发布工作区 */
function planCardHTML(p){
  var cross = num(p.versionCount) > 1;
  var vnames = (p.versions || []).map(function(v){ return v.versionName; }).filter(Boolean);
  var versions = num(p.versionCount) || (p.versionIds || []).length || 1;
  var released = num(p.releasedVersionCount);
  var canRecord = st.version && st.version.canPublish === true
    && p.status !== "completed" && p.status !== "canceled";
  var acts = (canRecord ? '<button class="btn sm primary" type="button" data-vd-record-plan="' + esc(p.id) + '">记录发布</button>' : "")
    + (p.status === "ready" && st.version && st.version.canManageReleasePlan === true
      ? '<button class="btn sm ghost" type="button" data-vd-plan-complete="' + esc(p.id)
        + '" title="发布事实都已成立、但计划仍停在就绪时，复核计划内版本并收口">按事实收口</button>' : "")
    + '<button class="btn sm ghost" type="button" data-vd-tool="plan" title="在发布工作区查看与调整该计划">管理计划</button>';
  return '<article class="vd-plan-card' + (p.status === "completed" ? " is-done" : "") + '">'
    + '<div class="vd-plan-top"><b>' + esc(planDisplayName(p)) + '</b>'
    + '<span class="tag ' + planStatusTone(p.status) + '">' + esc(planStatusName(p.status)) + '</span>'
    + (cross ? '<span class="tag tag-info">跨项目 · ' + versions + ' 个版本</span>' : "")
    + '<span class="sp"></span>'
    + '<span class="vd-plan-win">窗口 ' + esc(p.plannedAt ? fmtReleaseTime(p.plannedAt).slice(5, 16) : "未定") + '</span>'
    + acts
    + '</div>'
    + '<div class="vd-plan-meta">' + esc(releaseEnvironmentName(p.environment || "production")) + ' 环境 · '
    + planLocalTaskCount(p) + ' 项工作项'
    + (planOwnerName(p) ? ' · 执行人 ' + esc(planOwnerName(p)) : "")
    + '</div>'
    + '<div class="vd-plan-sub">' + esc(vnames.join(" · ") || versionName()) + ' · ' + esc(planCheckText(p))
    + (p.status === "ready" && st.version && st.version.canManageReleasePlan === true
      ? ' · <button class="link-btn" type="button" data-vd-plan-cancel="' + esc(p.id)
        + '" title="取消后计划不再执行，也不会再被实际记录引用；需要填写原因">取消计划</button>' : "")
    + '</div>'
    + (versions > 1 && released > 0 && released < versions
      ? '<div class="vd-plan-note">已发 ' + released + "/" + versions + ' 个版本，其余版本发布后自动收口</div>'
      : "")
    + '</article>';
}
function plansPanel(){
  var slot = extra.plans;
  var canManage = st.version && st.version.canManageReleasePlan === true;
  var head = '<div class="panel-head vd-rel-head"><h3>发布计划</h3>'
    + '<span class="vd-rel-hint">日程存计划：打算何时、交付什么</span><span class="sp"></span>'
    + '<span class="seg mini vd-plan-chips" role="group" aria-label="按状态筛选发布计划">'
    + PLAN_CHIPS.map(function(c){
      return '<button type="button" data-vd-plan-chip="' + c[0] + '" aria-pressed="' + (st.planChip === c[0] ? "true" : "false") + '">' + c[1] + '</button>';
    }).join("") + '</span>'
    + '<button class="btn sm ghost" type="button" data-vd-all-plans>全部发布计划</button>'
    + (canManage && !readOnly() ? '<button class="btn sm" type="button" data-vd-new-plan>＋ 新建计划</button>' : "")
    + '</div>';
  /* 入口常驻但写操作按权限隐藏：给一句话说明缺口与放开位置，避免只剩「怎么没有记录发布」的疑问 */
  var permNote = st.version && st.version.canPublish !== true
    ? '<p class="hint vd-rel-perm">当前身份只能查看计划与发布事实；发布权限跟随版本宿主项目：需空间主 / 管理员或该项目的负责人，空间主 / 管理员也可在「设置 → 工作流 → 发布权限」放开项目可写成员。</p>'
    : "";
  if(slot.error) return '<section class="panel vd-panel vd-rel-plans">' + head
    + '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(slot.error) + '</p>' + permNote + '</section>';
  if(!slot.rows) return '<section class="panel vd-panel vd-rel-plans">' + head + UI.skeletonRows(2) + '</section>';
  var rows = slot.rows.filter(planMatchesChip);
  var body = slot.rows.length
    ? (rows.length
      ? '<div class="vd-plan-cards">' + rows.map(planCardHTML).join("") + '</div>'
      : '<p class="hint vd-tl-empty">没有匹配的发布计划，切换上方筛选看看。</p>')
    : '<div class="vd-rel-empty"><b>还没有发布计划</b><p>临近发布窗口时创建：确定环境与窗口、勾交付内容、通过就绪检查后到点执行。</p>'
      + (canManage && !readOnly() ? '<button class="btn sm primary" type="button" data-vd-new-plan>＋ 新建发布计划</button>' : "") + '</div>';
  return '<section class="panel vd-panel vd-rel-plans">' + head + body + sideMoreHTML("plans") + permNote + '</section>';
}
var PLAN_CHIPS = [["all", "全部"], ["ready", "就绪"], ["completed", "已完成"]];
function planMatchesChip(p){
  var chip = st.planChip || "all";
  return chip === "all" || p.status === chip;
}
var REL_CHIPS = [["all", "全部"], ["success", "成功"], ["failed", "失败"], ["rollback", "回滚"]];
function recordMatchesChip(r){
  var chip = st.relChip || "all";
  if(chip === "success") return r.result === "success" && r.operation !== "rollback";
  if(chip === "failed") return r.result === "failed";
  if(chip === "rollback") return r.operation === "rollback";
  return true;
}
/* 一条发布记录一张卡：计划 / 实际事实 / 交付报告同屏，明细收在卡内，不在三个页面之间跳 */
function recordPlan(r){
  if(!r || !r.planId) return null;
  var p = r.planSnapshot;
  if(typeof p === "string"){ try{ p = JSON.parse(p); }catch(ex){ return null; } }
  return p && typeof p === "object" ? p : null;
}
function recordEligible(r){
  return r.result === "success" && r.environment === "production" && r.operation !== "rollback";
}
function releaseDelayText(minutes){
  var m = Math.abs(Number(minutes) || 0);
  if(m < 60) return m + " 分钟";
  if(m < 1440){ var h = Math.floor(m / 60), rest = m % 60; return h + " 小时" + (rest ? " " + rest + " 分钟" : ""); }
  var d = Math.floor(m / 1440), hours = Math.round((m % 1440) / 60);
  return d + " 天" + (hours ? " " + hours + " 小时" : "");
}
function plannedDelayText(r, p){
  if(!p || !p.plannedAt || !r.occurredAt) return "";
  var a = new Date(r.occurredAt), b = new Date(p.plannedAt);
  if(isNaN(a.getTime()) || isNaN(b.getTime())) return "";
  var m = Math.round((a.getTime() - b.getTime()) / 60000);
  if(!m) return "与计划时间一致" + (r.deviationReason ? " · 已填写原因" : "");
  return (m > 0 ? "比计划晚 " : "比计划早 ") + releaseDelayText(m) + (r.deviationReason ? " · 已填写原因" : "");
}
function relRecordTitle(r){
  var env = releaseEnvironmentName(r.environment);
  if(r.operation === "rollback") return env + "回滚" + (r.result === "success" ? "成功" : r.result === "failed" ? "失败" : "");
  return env + "发布" + (r.result === "failed" ? "失败" : r.result === "success" ? "成功" : "结果未记录")
    + (r.operation === "redeploy" ? "（重部署）" : "");
}
function relPlanRef(p){
  if(!p) return "未关联计划";
  var no = releasePlanNoText(p.planNo);
  return "关联「" + (no ? no + " · " : "") + (String(p.name || "").trim() || "发布计划") + "」";
}
/* 右栏时间线：一条事实一行，计划引用与执行人常驻；快照明细、交付与导出收在展开区，不占时间线首屏 */
function releaseTimelineItemHTML(r){
  var p = recordPlan(r), eligible = recordEligible(r);
  var tone = r.operation === "rollback" ? "is-rollback" : (r.result === "failed" ? "is-failed" : "is-success");
  var meta = [releaseNoText(r.releaseNo) || ("#" + r.id), "执行人 " + (r.executorName || "未记录")];
  if(r.artifactRef) meta.push("制品 " + r.artifactRef);
  if(r.failureReason) meta.push("失败原因：" + r.failureReason);
  if(r.deviationReason) meta.push("偏差理由：" + r.deviationReason);
  var delay = plannedDelayText(r, p);
  if(delay) meta.push(delay);
  return '<li class="vd-tl-item">'
    + '<span class="vd-tl-dot ' + tone + '" aria-hidden="true"></span>'
    + '<div class="vd-tl-main">'
    + '<div class="vd-tl-line"><b>' + esc(relRecordTitle(r)) + '</b> · ' + esc(relPlanRef(p))
    + '<time>' + esc(fmtReleaseTime(r.occurredAt).slice(5, 16)) + '</time></div>'
    + '<div class="vd-tl-meta">' + meta.map(esc).join(" · ") + '</div>'
    + '<details class="vd-tl-more"><summary>快照明细（' + (r.items || []).length + ' 项工作项）</summary>'
    + releaseSnapshotBodyHTML(r, null, { hideActions: true })
    + '<div class="vd-tl-acts">'
    + (eligible ? '<button class="btn sm" type="button" data-release-delivery="' + esc(r.id) + '" data-release-delivery-version="' + esc(r.versionId || "") + '">查看交付报告</button>' : "")
    + '<button class="btn sm ghost" type="button" data-release-export="' + esc(r.id) + '">导出快照 CSV</button>'
    + '</div></details>'
    + '</div></li>';
}
function recordsPanel(){
  var slot = extra.records;
  var head = '<div class="panel-head vd-rel-head"><h3>发布记录</h3>'
    + '<span class="vd-rel-hint" title="失败与回滚也保留；生产成功 + 非回滚 + 覆盖版本全部完成后，计划自动变「已完成」。">记录存事实：只追加、不可改</span><span class="sp"></span>'
    + '<span class="seg mini vd-rel-chips" role="group" aria-label="按结果筛选发布记录">'
    + REL_CHIPS.map(function(c){
      return '<button type="button" data-vd-rel-chip="' + c[0] + '" aria-pressed="' + (st.relChip === c[0] ? "true" : "false") + '">' + c[1] + '</button>';
    }).join("") + '</span></div>';
  if(slot.error) return '<section class="panel vd-panel vd-rel-records">' + head
    + '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(slot.error) + '</p></section>';
  if(!slot.rows) return '<section class="panel vd-panel vd-rel-records">' + head + UI.skeletonRows(2) + '</section>';
  var rowsAll = slot.rows;
  var rows = rowsAll.filter(recordMatchesChip);
  var body = rowsAll.length
    ? (rows.length
      ? '<ol class="vd-timeline">' + rows.map(releaseTimelineItemHTML).join("") + '</ol>'
      : '<p class="hint vd-tl-empty">没有匹配的发布记录，切换上方筛选看看。</p>')
    : '<div class="vd-rel-empty"><b>还没有发布记录</b><p>发布动作执行完后，回到这里记录真实结果——成功、失败、回滚都算事实。</p></div>';
  return '<section class="panel vd-panel vd-rel-records">' + head + body + sideMoreHTML("records") + '</section>';
}

/* ==================== 测试（版本提测） ==================== */
/* 版本级提测不改工作项看板列与等待计时：范围与进度读工作项，提测单只留痕与催办。
   一轮范围发起前可增减、发出即冻结；接收只代表测试认领，不代表已开始执行。 */
var TEST_FILTERS = [["all", "全部"], ["queue", "在测"], ["tested", "已完成"], ["dev", "开发中"]];
var TEST_ROLE_NAME = { owner:"空间主", admin:"管理员", member:"成员", viewer:"查看者" };
var TEST_PLAN_STATUS = {
  draft:{ name:"草稿", tone:"ghost" },
  running:{ name:"执行中", tone:"tag-info" },
  done:{ name:"已完成", tone:"tag-success" }
};
function testPlanStatusTag(s){
  var m = TEST_PLAN_STATUS[s] || { name:s || "—", tone:"ghost" };
  return '<span class="tag ' + m.tone + '">' + esc(m.name) + '</span>';
}
function isQueueCol(col){ return col === "test" || col === "testing"; }
function testLastSubmission(d){
  var list = (d && d.submissions) || [];
  return list.slice().sort(function(a, b){ return num(b.roundNo) - num(a.roundNo); })[0] || null;
}
function myPendingReceipt(sub, userId){
  return !!userId && (sub.recipients || []).some(function(r){
    return r.userId === userId && r.status === "pending";
  });
}
function channelsText(channels){
  var map = { inapp:"站内", mail:"邮件", wecom:"企业微信" };
  return String(channels || "").split(",").filter(Boolean).map(function(c){ return map[c] || c; }).join(" + ");
}
function dateTimeText(s){ return s ? fmtReleaseTime(s).slice(0, 16) : ""; }
function testFilterMatch(t, filter){
  if(filter === "queue") return isQueueCol(t.boardColumn);
  if(filter === "tested") return t.boardColumn === "done";
  if(filter === "dev") return !isQueueCol(t.boardColumn) && t.boardColumn !== "done";
  return true;
}
function testColTag(col){
  if(col === "done") return '<span class="tag tag-success">已完成</span>';
  if(isQueueCol(col)) return '<span class="tag tag-info">' + esc(colName(col)) + '</span>';
  return '<span class="tag ghost">' + esc(colName(col) || "未开始") + '</span>';
}
function testResultChip(t){
  var s = t.latestCaseStatus;
  if(s === "passed") return '<span class="tag tag-success">通过</span>';
  if(s === "failed") return '<span class="tag tag-danger">失败</span>';
  if(s === "blocked") return '<span class="tag tag-warning">阻塞</span>';
  if(s === "skipped") return '<span class="tag tag-neutral">跳过</span>';
  if(t.boardColumn === "done" || isQueueCol(t.boardColumn)) return '<span class="vd-muted">未执行</span>';
  return '<span class="vd-muted">未进入测试</span>';
}
function testKpiHTML(label, value, foot, tone){
  return '<div class="pcell vd-test-kpi' + (tone ? " is-" + tone : "") + '">'
    + '<span class="k">' + esc(label) + '</span><b>' + value + '</b>'
    + (foot ? '<span class="f">' + esc(foot) + '</span>' : '') + '</div>';
}
function testSkeletonHTML(){
  var cells = "";
  for(var i = 0; i < 5; i++) cells += '<div class="skel skel-stat"></div>';
  return '<div class="vd-home"><div class="pgrid vd-home-kpis vd-test-kpis">' + cells + '</div>'
    + panel("本轮测试范围", "", UI.skeletonRows(4)) + '</div>';
}
/* 不能发起提测时分清三种原因：状态不对 / 发布后冻结 / 没有写权限——各给对应出口，别只说一句不能 */
function testBlockedNote(d){
  if(d.canSubmit !== true){
    if(d.versionStatus === "planned" || d.versionStatus === "active"){
      return { t:"已有成功的正式发布记录，版本内容已冻结，不能再发起提测。",
        act:'<button class="btn sm" type="button" data-vd-tab="releases">看是哪次发布冻结的</button>' };
    }
    return { t:"版本当前「" + statusName(d.versionStatus) + "」，版本级提测只对「计划中 / 进行中」的版本开放。",
      act:writable() ? '<button class="btn sm" type="button" data-vd-test-newversion>新建后续版本</button>' : "" };
  }
  if(readOnly()) return { t:"版本内容已锁定，不能再发起提测。", act:"" };
  return { t:"你没有该项目的写入权限，无法发起提测。", act:"" };
}
/* 版本内导入缺陷：发现版本固定为当前版本；从计划进入时再带上计划，供执行与报告追溯。
   项目已删除/无权限时直接在入口拦下，不把错误留到逐行预检。 */
function openVersionBugImport(projectId, planId){
  var pid = projectId || st.reqId;
  if(!pid || !canFileDefect(pid)){ toast("你没有该项目提交缺陷的权限", "warn"); return; }
  var d = (extra.test && extra.test.rows) || {};
  var projectName = reqNameById(pid) || "";
  (d.projects || []).forEach(function(p){ if(p.projectId === pid && p.projectName) projectName = p.projectName; });
  var planName = "";
  (d.plans || []).forEach(function(p){ if(p.id === planId) planName = p.name; });
  openImportDialog("bug", {
    reqId: pid,
    projectName: projectName,
    foundVersionId: st.id,
    foundVersionName: d.versionName || versionName(),
    planId: planId || "",
    planName: planName,
    lockKind: true,
    onDone: reload
  });
}
function testConclusionHTML(d, latest, canSubmit){
  if(!latest){
    var block = canSubmit ? null : testBlockedNote(d);
    return '<div class="vd-test-callout is-info"><div class="tx">'
      + '<b>这个版本还没做过版本级提测</b>'
      + '<span>' + esc(num(d.inQueue) + " 条已零散进入测试队列、" + num(d.tested) + " 条已完成、" + num(d.dev)
        + " 条仍在开发；测试侧并不知道整个版本可以开测，只能自己刷看板。") + '</span>'
      + (block ? '<span class="vd-test-why">' + esc(block.t) + '</span>' : '')
      + '</div>'
      + '<div class="acts">'
      + (canSubmit ? '<button class="btn sm primary" type="button" data-vd-test-submit>发起版本提测</button>'
        : (block ? block.act : ""))
      + ((d.plans || []).length ? '<button class="btn sm" type="button" data-vd-test-plans>查看关联测试计划</button>' : "")
      + (st.reqId && canFileDefect(st.reqId)
        ? '<button class="btn sm ghost" type="button" data-vd-test-import-bug="' + esc(st.reqId)
          + '" title="导入缺陷：发现版本固定为本版本，表格里不用再填">导入缺陷</button>' : "")
      + '</div></div>';
  }
  var all = num(latest.receivedCount) >= num(latest.recipientCount) && num(latest.recipientCount) > 0;
  return '<div class="vd-test-callout is-done"><div class="tx">'
    + '<b>' + esc(latest.submissionNo || "提测单") + ' · 第 ' + esc(num(latest.roundNo)) + ' 轮提测已发出'
    + '<span class="tag ' + (all ? "tag-success" : "tag-warning") + '">已接收 '
    + esc(num(latest.receivedCount) + " / " + num(latest.recipientCount)) + '</span></b>'
    + '<span>' + esc("范围快照 " + num(latest.scopeCount) + " 条工作项 · 通知 " + num(latest.recipientCount)
      + " 人（" + (channelsText(latest.channels) || "未发送通知") + "）"
      + (latest.createdByName ? " · " + latest.createdByName + " 发起" : "")
      + " · " + dateTimeText(latest.createdAt) + "；工作项的看板列与等待计时未做任何改动。") + '</span></div>'
    + '<div class="acts">'
    + (canSubmit ? '<button class="btn sm" type="button" data-vd-test-submit>发起第 '
      + esc(num(latest.roundNo) + 1) + ' 轮提测</button>' : "")
    + '<button class="btn sm ghost" type="button" data-vd-test-inbox>查看我的提测消息</button>'
    + (st.reqId && canFileDefect(st.reqId)
      ? '<button class="btn sm ghost" type="button" data-vd-test-import-bug="' + esc(st.reqId)
        + '" title="导入缺陷：发现版本固定为本版本，表格里不用再填">导入缺陷</button>' : "")
    + '</div></div>';
}
function testScopePanel(d, latest){
  var tasks = d.tasks || [];
  /* 集级版本的范围跨项目：多项目时补一列归属，单项目版本不占位 */
  var projectMap = {};
  (d.projects || []).forEach(function(p){ projectMap[p.projectId] = p.projectName; });
  var multiProject = (d.projects || []).length > 1;
  var counts = {
    all: tasks.length,
    queue: tasks.filter(function(t){ return testFilterMatch(t, "queue"); }).length,
    tested: tasks.filter(function(t){ return testFilterMatch(t, "tested"); }).length,
    dev: tasks.filter(function(t){ return testFilterMatch(t, "dev"); }).length
  };
  var rows = tasks.filter(function(t){ return testFilterMatch(t, st.testFilter); });
  var snap = latest ? (latest.scopeTaskIds || []) : [];
  var seg = '<span class="seg mini vd-test-chips" role="group" aria-label="按测试进度筛选">'
    + TEST_FILTERS.map(function(c){
      return '<button type="button" data-vd-test-filter="' + c[0] + '" aria-pressed="'
        + (st.testFilter === c[0] ? "true" : "false") + '">' + c[1] + ' ' + counts[c[0]] + '</button>';
    }).join("") + '</span>';
  var body = rows.map(function(t){
    var outside = latest && isQueueCol(t.boardColumn) && snap.indexOf(t.id) === -1;
    return '<tr data-open-task="' + esc(t.id) + '" tabindex="0" title="打开工作项详情">'
      + (multiProject ? '<td class="vd-muted">' + esc(projectMap[t.reqId] || t.projectName || "—") + '</td>' : "")
      + '<td class="vd-tt vd-tt-stack"><span class="vd-tt-line"><span class="vd-tname">' + esc(t.title) + '</span>'
      + testColTag(t.boardColumn)
      + (outside ? '<span class="tag tag-warning">未纳入本轮</span>' : "")
      + '</span><span class="vd-rels"><span class="vd-muted">'
      + (num(t.caseCount) ? "关联用例 " + num(t.caseCount) + " 条" : "无关联用例") + '</span></span></td>'
      + '<td>' + (typeBadgeHTML(t.itemType) || (t.itemType === "task" ? '<span class="mini-tag">任务</span>' : '')) + '</td>'
      + '<td>' + esc(t.owner || "—") + '</td>'
      + '<td class="num">' + (t.testRoundRequestedAt ? esc(dateTimeText(t.testRoundRequestedAt).slice(5, 10)) : '<span class="vd-muted">—</span>') + '</td>'
      + '<td>' + testResultChip(t) + '</td></tr>';
  }).join("") || emptyRow(multiProject ? 6 : 5, "当前筛选没有工作项，换一个筛选条件，或回「工作项」页签调整范围。");
  return '<section class="panel vd-panel vd-test-scope"><div class="panel-head vd-rel-head">'
    + '<h3>本轮测试范围</h3><span class="vd-rel-hint">来自版本已绑定的工作项，进度实时读看板列</span>'
    + '<span class="sp"></span>' + seg + '</div>'
    + tableWrap((multiProject ? '<th>项目</th>' : "") + '<th>工作项</th><th>类型</th><th>负责人</th><th class="num">提测</th><th>用例结果</th>', body, "vd-test-tbl")
    + '<p class="foot-note">「提测」= 开发把该条拖入待测试 / 测试中的时间，版本提测不会代填；「未纳入本轮」= 该条已在测试队列，但不在当前提测单的范围快照内。清单单次最多 100 条。</p>'
    + '</section>';
}
function testPlansCard(d){
  var plans = d.plans || [];
  /* 集级版本下计划分属不同覆盖项目：显示项目名，带入权限按计划所属项目判断 */
  var projectMap = {};
  (d.projects || []).forEach(function(p){ projectMap[p.projectId] = p.projectName; });
  var multiProject = (d.projects || []).length > 1;
  /* 批量完成只收「已圈选用例、未完成、有维护权限」的计划；逐项权限仍由服务端复核 */
  var completable = plans.filter(function(p){
    return p.status !== "done" && num(p.caseCount) > 0 && canManageTestPlan(p.reqId);
  });
  var head = '<div class="panel-head"><h3>本版本的测试计划</h3><span class="sp"></span>'
    + (completable.length
      ? '<button class="btn sm soft" type="button" data-vd-test-plans-done title="把本版本还没完成的测试计划批量标记为已完成">本版本计划全部完成</button>'
      : "")
    + '<button class="btn sm ghost" type="button" data-vd-test-plans>全部计划</button></div>';
  var body;
  if(!plans.length){
    body = '<div class="vd-test-mini-empty"><b>还没有关联测试计划</b>'
      + '<span>到「测试 → 测试计划」新建并关联本版本后，可按版本把用例带入计划。</span>'
      + '<button class="btn sm" type="button" data-vd-test-plans>去测试计划</button></div>';
  }else{
    var shownPlans = plans.slice(0, 5), restPlans = plans.length - shownPlans.length;
    body = '<div class="vd-test-plans">' + shownPlans.map(function(p){
      var canImport = canManageTestPlan(p.reqId);
      var meta = [
        multiProject ? "项目 " + (projectMap[p.reqId] || p.reqId || "—") : "",
        p.executorName ? "执行人 " + p.executorName : "未指派执行人",
        (p.plannedStart || p.plannedEnd) ? (p.plannedStart || "—") + " → " + (p.plannedEnd || "—") : "",
        "用例 " + num(p.caseCount),
        "必测 " + num(p.requiredCount)
      ].filter(Boolean).join(" · ");
      return '<div class="vd-test-plan">'
        + '<div class="vd-test-plan-top"><b>' + esc(p.name || "测试计划") + '</b>'
        + testPlanStatusTag(p.status) + '</div>'
        + '<div class="vd-plan-meta">' + esc(meta) + '</div>'
        + '<div class="vd-test-plan-acts">'
        + (canImport && p.status !== "done"
          ? '<button class="btn sm soft" type="button" data-vd-test-import="' + esc(p.id) + '">按版本带入用例</button>' : "")
        + (canFileDefect(p.reqId) && p.status !== "done"
          ? '<button class="btn sm soft" type="button" data-vd-test-import-bug="' + esc(p.reqId)
            + '" data-vd-plan="' + esc(p.id) + '" title="导入缺陷：发现版本与本计划自动带好">导入缺陷</button>' : "")
        + '<button class="btn sm ghost" type="button" data-vd-test-plan="' + esc(p.id) + '">打开计划</button>'
        + '</div></div>';
    }).join("")
      + (restPlans ? '<button class="vd-test-more" type="button" data-vd-test-plans>还有 ' + num(restPlans) + ' 个计划，查看全部</button>' : "")
      + '</div>';
  }
  return '<section class="panel vd-panel vd-test-side">' + head + body + '</section>';
}
function testSubmissionCard(d){
  var list = (d.submissions || []).slice().sort(function(a, b){ return num(b.roundNo) - num(a.roundNo); });
  var head = '<div class="panel-head"><h3>版本提测单</h3>'
    + '<span class="vd-rel-hint">主表存范围快照，收件人表存接收状态</span></div>';
  if(!list.length){
    return '<section class="panel vd-panel vd-test-side">' + head
      + '<div class="vd-test-mini-empty"><b>还没有提测单</b>'
      + '<span>发起后这里显示单号、范围快照、通知人，以及每个人是否已接收。</span></div></section>';
  }
  var latest = list[0], older = list.slice(1);
  var all = num(latest.receivedCount) >= num(latest.recipientCount) && num(latest.recipientCount) > 0;
  /* 提测只管范围与通知，执行仍在计划里：摘要带上当前版本计划的执行进度，闭合链路 */
  var plans = d.plans || [];
  var planCases = 0, planExecuted = 0;
  plans.forEach(function(p){ planCases += num(p.caseCount); planExecuted += num(p.executedCount); });
  var planPct = planCases ? Math.round(planExecuted * 100 / planCases) : 0;
  var planLine = plans.length
    ? '当前版本计划 ' + plans.length + ' 个 · 用例 ' + planCases + ' 条 · 已执行 ' + planExecuted + ' 条（' + planPct + '%）'
    : '当前版本还没有关联测试计划，执行进度暂无数据';
  var rows = (latest.recipients || []).map(function(r){
    var mine = d.currentUserId && r.userId === d.currentUserId;
    var done = r.status === "received";
    return '<div class="vd-test-rcp"><span class="vd-test-rcp-n"><b>' + esc(r.userName || r.userId) + '</b>'
      + (mine ? '<span class="vd-muted"> · 你</span>' : '') + '</span>'
      + (done ? '<span class="tag tag-success">已接收 ' + esc(dateTimeText(r.receivedAt).slice(5, 16)) + '</span>'
        : '<span class="tag ghost">未接收</span>')
      + (mine && !done ? '<button class="btn sm soft" type="button" data-vd-test-receive="' + esc(latest.id) + '">接收</button>' : "")
      + '</div>';
  }).join("");
  return '<section class="panel vd-panel vd-test-side">' + head
    + '<div class="vd-test-slip">'
    + '<div class="vd-test-slip-top"><b>' + esc(latest.submissionNo || "提测单") + ' · 第 ' + esc(num(latest.roundNo)) + ' 轮</b>'
    + '<span class="tag ' + (all ? "tag-success" : "tag-warning") + '">已接收 '
    + esc(num(latest.receivedCount) + " / " + num(latest.recipientCount)) + '</span></div>'
    + '<div class="vd-plan-meta">' + esc((latest.createdByName || "系统") + " 发起 · " + dateTimeText(latest.createdAt)
      + " · 范围快照 " + num(latest.scopeCount) + " 条 · " + (channelsText(latest.channels) || "未发送通知")) + '</div>'
    + '<div class="vd-test-slip-plan' + (plans.length ? "" : " is-empty") + '">' + esc(planLine) + '</div>'
    + (latest.note ? '<div class="vd-test-slip-note">补充说明：' + esc(latest.note) + '</div>' : "")
    + '<div class="vd-test-rcps">' + rows + '</div>'
    + '<p class="foot-note">接收只代表测试认领本轮提测，不等于已开始执行用例；范围后续新增的工作项在上方清单标「未纳入本轮」，需发起新一轮。</p>'
    + (older.length ? '<details class="vd-test-history"><summary>历史轮次 ' + older.length + ' 轮</summary><ul>'
      + older.map(function(s){
          return '<li><b>第 ' + esc(num(s.roundNo)) + ' 轮</b><span>'
            + esc((s.submissionNo || "") + " · 范围 " + num(s.scopeCount) + " 条 · 已接收 "
              + num(s.receivedCount) + "/" + num(s.recipientCount) + " · " + dateTimeText(s.createdAt)) + '</span></li>';
        }).join("") + '</ul></details>' : "")
    + '</div></section>';
}
function testGateRow(title, sub, tone, chip){
  return '<div class="vd-test-gate-row"><span class="vd-test-gate-tx"><b>' + esc(title) + '</b>'
    + '<span>' + esc(sub) + '</span></span><span class="tag ' + tone + '">' + esc(chip) + '</span></div>';
}
function testGateCard(d, latest){
  var rows = testGateRow("必测用例", "计划内 " + num(d.caseTotal) + " 条用例 · 必测 " + num(d.requiredCount)
    + " 条；执行结果在测试计划里维护", "ghost", "看计划结果")
    + testGateRow("开发中工作项", num(d.dev) + " 条尚未进入测试队列", num(d.dev) ? "tag-warning" : "tag-success",
      num(d.dev) ? "需关注" : "已全部进入");
  if(latest){
    rows += testGateRow("提测单接收情况", "已接收 " + num(latest.receivedCount) + " / " + num(latest.recipientCount)
      + " · 只用于催办追溯", "ghost", "不卡发布");
  }
  var c = readyCheck();
  if(c){
    var strict = c.policy === "strict";
    var blocking = strict ? num(c.defectOpen) : num(c.defectBlocking);
    rows += testGateRow(strict ? "未关闭缺陷" : "阻断缺陷",
      blocking ? (strict ? blocking + " 个缺陷未关闭" : blocking + " 个致命 / 严重缺陷未关闭")
        : (strict ? "没有未关闭缺陷" : "没有未关闭的致命 / 严重缺陷"),
      blocking ? "tag-danger" : "tag-success", blocking ? "卡发布" : "已清零");
  }
  return '<section class="panel vd-panel vd-test-side"><div class="panel-head"><h3>发布前须满足</h3>'
    + '<span class="vd-rel-hint">与发布检查同源</span></div>'
    + '<div class="vd-test-gate">' + rows + '</div>'
    + '<p class="foot-note">发布按必测用例与未关闭缺陷判定；提测与接收状态只用于追溯和催办，不进卡点。</p>'
    + '<div class="vd-test-side-foot"><button class="btn sm ghost" type="button" data-vd-tab="releases">去发布准备</button></div></section>';
}
/* 测试页回链：结论在测试计划维护，发布页只读汇总；只在这两页之间互跳 */
function testReleaseBridgeHTML(){
  var c = readyCheck();
  if(!c) return "";
  var blockers = (c.blockers || []).length;
  return '<div class="vd-test-bridge' + (blockers ? " is-block" : "") + '">'
    + '<span class="bi">' + icon(blockers ? "alert" : "check", 15) + '</span>'
    + '<span class="tx"><b>本版本测试结论已同步到发布检查</b>'
    + '<span>执行结果仍以测试计划为准；发布页只读汇总，不重复维护。</span></span>'
    + '<button class="btn sm" type="button" data-vd-tab="releases">去发布准备</button></div>';
}
/* 集级版本的测试编排：一个覆盖项目一个计划，缺计划的可以一键补建（逐项目校验权限） */
function testOrchestrationHTML(d){
  var projects = d.projects || [];
  if(projects.length < 2) return "";
  /* 可补齐 = 缺计划，或已有计划但还没带入用例且版本内确实有关联用例；已有用例或无候选的计划不碰 */
  var fillTargets = projects.filter(function(p){
    return p.canCreate && (!p.planCount
      || (p.firstPlanId && !num(p.caseCount) && num(p.candidateCount) > 0));
  });
  var head = '<h3>测试编排 · 覆盖项目 ' + projects.length + '</h3>'
    + '<span class="vd-rel-hint">每个项目一个计划，全部关联本版本</span><span class="sp"></span>'
    + (fillTargets.length ? '<button class="btn sm primary" type="button" data-vd-test-orch-create'
      + ' title="为缺计划项目建空计划，并把版本工作项已关联的用例带入空计划">'
      + '一键补齐计划与用例（' + fillTargets.length + ' 个项目）</button>' : "");
  var rows = projects.map(function(p){
    var meta = '工作项 ' + num(p.taskCount) + ' · 在测 ' + num(p.inQueue) + ' · 已完成 ' + num(p.tested)
      + ' · 开发中 ' + num(p.dev);
    var plan = p.planCount
      ? '<span class="vd-orch-plan">计划 ' + num(p.planCount) + ' 个 · 用例 ' + num(p.caseCount)
        + (num(p.requiredCount) ? ' · 必测 ' + num(p.requiredCount) : '')
        + (!num(p.caseCount) && !num(p.candidateCount) ? ' · 版本内暂无关联用例' : '') + '</span>'
      : '<span class="vd-orch-plan is-missing">还没有关联本版本的测试计划</span>';
    var act;
    if(p.firstPlanId){
      act = (p.canCreate && !num(p.caseCount) && num(p.candidateCount) > 0
        ? '<button class="btn sm soft" type="button" data-vd-test-orch-fill="' + esc(p.firstPlanId) + '">带入用例</button>' : "")
        + '<button class="btn sm ghost" type="button" data-vd-test-orch-open="' + esc(p.firstPlanId) + '">打开计划</button>';
    }else if(p.canCreate){
      act = '<button class="btn sm soft" type="button" data-vd-test-orch-one="' + esc(p.projectId) + '">建空计划</button>';
    }else{
      act = '<span class="vd-orch-noperm">无建计划权限</span>';
    }
    if(canFileDefect(p.projectId)){
      act += '<button class="btn sm ghost" type="button" data-vd-test-import-bug="' + esc(p.projectId) + '"'
        + (p.firstPlanId ? ' data-vd-plan="' + esc(p.firstPlanId) + '"' : "")
        + ' title="导入缺陷：发现版本固定为本版本' + (p.firstPlanId ? "，并关联该项目第一个计划" : "") + '">导入缺陷</button>';
    }
    return '<div class="vd-orch-row">'
      + '<div class="vd-orch-main"><b>' + esc(p.projectName) + '</b>'
      + '<span class="vd-plan-meta">' + esc(meta) + '</span></div>'
      + '<div class="vd-orch-planwrap">' + plan + '</div>'
      + '<div class="vd-orch-act">' + act + '</div></div>';
  }).join("");
  return '<section class="panel vd-panel vd-orch"><div class="panel-head vd-rel-head">' + head + '</div>'
    + '<div class="vd-orch-rows">' + rows + '</div>'
    + '<p class="foot-note">覆盖项目来自版本范围；只列你可见的项目。一键补齐会为缺计划项目建空计划，并把版本工作项已关联的用例带入空计划（P0/P1 自动必测）；已带入用例的计划不会被改动，执行结果按版本汇总。</p></section>';
}
var testOrchBusy = false;
function importPlanVersionCases(planId){
  /* 不传 caseIds = 带入该计划所属项目在版本范围内的全部候选用例，后端会跳过已在计划内的 */
  return API.post("/api/test-plans/" + encodeURIComponent(planId) + "/version-cases", {});
}
function createVersionPlans(oneProjectId, fillCases){
  var d = extra.test.rows;
  if(!d || testOrchBusy) return;
  var projects = (d.projects || []).filter(function(p){
    if(oneProjectId) return p.projectId === oneProjectId;
    return fillCases
      ? p.canCreate && (!p.planCount || (p.firstPlanId && !num(p.caseCount) && num(p.candidateCount) > 0))
      : !p.planCount && p.canCreate;
  });
  if(!projects.length){ toast("没有需要补齐的覆盖项目", "warn"); return; }
  var versionName = d.versionName || "版本";
  testOrchBusy = true;
  var built = 0, added = 0, fail = 0, firstErr = "";
  var chain = Promise.resolve();
  projects.forEach(function(p){
    chain = chain.then(function(){
      var planId = p.firstPlanId || "";
      var pending = planId ? Promise.resolve(planId) : (function(){
        var name = (p.projectName ? p.projectName + " · " : "") + versionName + " 测试";
        if(name.length > 60) name = name.slice(0, 60);
        return API.post("/api/test-plans", { reqId: p.projectId, versionId: st.id, name: name })
          .then(function(created){
            built++;
            return created && created.id ? created.id : "";
          });
      })();
      if(!fillCases) return pending.then(function(){ });
      return pending.then(function(id){
        if(!id) throw new Error("计划创建失败");
        return importPlanVersionCases(id).then(function(out){
          added += num(out && out.added);
        });
      });
    }).catch(function(ex){
      fail++;
      if(!firstErr) firstErr = (p.projectName || p.projectId) + "：" + (ex.message || "处理失败");
    });
  });
  chain.then(function(){
    testOrchBusy = false;
    var parts = [];
    if(built) parts.push("新建 " + built + " 个计划");
    if(fillCases) parts.push("带入 " + added + " 条用例");
    if(fail) parts.push("失败 " + fail + " 个" + (firstErr ? "（" + firstErr + "）" : ""));
    if(!parts.length) parts.push("没有需要变更的内容");
    toast(parts.join("，"), fail ? (built || added ? "warn" : "bad") : "ok");
    reload();
  });
}
function fillPlanVersionCases(planId){
  if(!planId || testOrchBusy) return;
  testOrchBusy = true;
  importPlanVersionCases(planId).then(function(out){
    testOrchBusy = false;
    toast("已带入 " + num(out && out.added) + " 条用例"
      + (num(out && out.skipped) ? "，跳过已在计划内 " + num(out.skipped) + " 条" : ""), "ok");
    reload();
  }).catch(function(ex){
    testOrchBusy = false;
    toast(ex.message || "带入用例失败", "bad");
  });
}
function testHTML(){
  var slot = extra.test;
  if(slot.error) return panel("版本测试", "", '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(slot.error) + '</p>');
  if(!slot.rows) return testSkeletonHTML();
  var d = slot.rows;
  var tasks = d.tasks || [];
  if(!tasks.length){
    return panel("版本测试", "", '<div class="vd-test-empty"><b>该版本还没有绑定工作项</b>'
      + '<p>版本提测的范围来自版本已绑定的工作项；先在「工作项」页签把本轮要交付的内容圈进来，再发起提测。</p>'
      + '<button class="btn sm primary" type="button" data-vd-tab="scope">去圈定工作项</button></div>');
  }
  var latest = testLastSubmission(d);
  var canSubmit = d.canSubmit === true && writable() && !readOnly();
  var queue = tasks.filter(function(t){ return isQueueCol(t.boardColumn); });
  var gap = latest ? queue.filter(function(t){ return (latest.scopeTaskIds || []).indexOf(t.id) === -1; }).length : 0;
  var kpis = '<div class="pgrid vd-home-kpis vd-test-kpis">'
    + testKpiHTML("版本工作项", esc(num(d.total)), "", "")
    + testKpiHTML("在测试队列", esc(num(d.inQueue)), "", "pri")
    + testKpiHTML("已完成", esc(num(d.tested)), "工作项完成测试", "ok")
    + testKpiHTML("开发中 / 未开工", esc(num(d.dev)), "", num(d.dev) ? "warn" : "")
    + testKpiHTML("关联用例 · 计划内", esc(num(d.caseTotal)), "必测 " + num(d.requiredCount) + " 条", "")
    + '</div>';
  return '<div class="vd-home vd-test">'
    + testReleaseBridgeHTML() + kpis + testConclusionHTML(d, latest, canSubmit)
    + (gap ? '<div class="vd-status-note is-mute">' + icon("infoCircle", 13)
      + '<span>版本绑定范围已变化：当前测试队列 ' + queue.length + ' 条，本单快照 '
      + num(latest.scopeCount) + ' 条，有 ' + gap + ' 条未纳入本轮（清单里已标）。要一并测请发起新一轮。</span></div>' : "")
    + '<div class="vd-home-cols"><div class="vd-home-main">' + testOrchestrationHTML(d) + testScopePanel(d, latest) + '</div>'
    + '<div class="vd-home-side">' + testPlansCard(d) + testSubmissionCard(d) + testGateCard(d, latest) + '</div></div>'
    + '<p class="foot-note vd-test-foot">口径说明：「版本级提测」= 生成一张提测单（主表存范围快照，收件人表存通知对象与接收状态）并投递通知，不改变任何工作项的看板列与等待计时；单点提测（开发把某条拖进待测试）照旧可用，两条车道并存。接收状态不参与发布卡点。</p>'
    + '</div>';
}

/* 打开计划 / 全部计划：测试视图按项目落位，和交付报告、我的工作同一入口口径 */
function openTestPlans(){
  var reqId = st.reqId;
  loadView("testcases").then(function(m){
    m.setTcProject(reqId);
    m.setTcMode("plans");
    showView("testcases");
  }).catch(function(ex){ toast(ex.message || "打开测试计划失败", "bad"); });
}
function openTestPlan(id){
  var reqId = st.reqId;
  loadView("testcases").then(function(m){
    m.openPlanInProject(reqId, id);
    showView("testcases");
  }).catch(function(ex){ toast(ex.message || "打开测试计划失败", "bad"); });
}
/* 版本下计划一键完成：范围同卡片上的批量口径，完成即结果快照，回退需原因 */
function completeVersionPlans(){
  var d = (extra.test && extra.test.rows) || {};
  var eligible = (d.plans || []).filter(function(p){
    return p.status !== "done" && num(p.caseCount) > 0 && canManageTestPlan(p.reqId);
  });
  if(!eligible.length){ toast("没有可完成的计划：需已圈选用例、未完成，并且你有维护权限", "warn"); return; }
  var pending = 0;
  eligible.forEach(function(p){ pending += Math.max(0, num(p.caseCount) - num(p.executedCount)); });
  var msg = "将把 " + eligible.length + " 个测试计划标记为已完成（结果快照）。"
    + (pending ? "其中还有 " + pending + " 条用例未执行；" : "")
    + "完成后重新打开需填写原因。继续？";
  if(!window.confirm(msg)) return;
  API.post("/api/test-plans/batch-status", {
    ids: eligible.map(function(p){ return p.id; }),
    status: "done",
    reason: ""
  }).then(function(res){
    var ok = res && res.succeeded != null ? res.succeeded : 0;
    var bad = res && res.failed != null ? res.failed : 0;
    if(!bad){ toast("已标记完成 " + ok + " 个测试计划", "ok"); }
    else{
      var first = ((res && res.items) || []).filter(function(x){ return !x.ok; })[0];
      toast("完成 " + ok + " 个，失败 " + bad + " 个" + (first ? "：" + (first.message || first.id) : ""),
        bad === ((res && res.items) || []).length ? "bad" : "warn");
    }
    reload();
  }).catch(function(ex){ toast(ex.message || "批量完成计划失败", "bad"); });
}
/* 阻断缺陷直接落到缺陷列表：项目收窄到版本所在项目，状态未关闭、发现版本为本版本 */
function openTestDefects(){
  var reqId = st.reqId, versionId = st.id;
  loadView("testcases").then(function(m){
    if(m.openDefectsForVersion) m.openDefectsForVersion(reqId, versionId);
    else { m.setTcProject(reqId); m.setTcMode("defects"); }
    showView("testcases");
  }).catch(function(ex){ toast(ex.message || "打开缺陷列表失败", "bad"); });
}
/* 按版本带入用例的差异预览与加入动作在测试视图里实现，这里只负责把版本上下文带过去 */
function openVersionCases(planId){
  var versionId = st.id;
  loadView("testcases").then(function(m){
    if(!m.openVersionCaseImport){ toast("按版本带入用例暂不可用", "warn"); return; }
    m.openVersionCaseImport(planId, versionId, { onDone: function(){ reload(); } });
  }).catch(function(ex){ toast(ex.message || "打开带入用例失败", "bad"); });
}
function openMyTestMessages(){
  window.dispatchEvent(new CustomEvent("ds:route-go", { detail:{ view:"messages" } }));
}
/* 版本已发布 / 已冻结时提测不可用：去同项目新建后续版本（phase 页消费 ?new=1 后自行清理参数） */
function openNewVersionForTest(){
  if(st.reqId) rt.phaseReqId = st.reqId;
  var h = "#/phase?new=1";
  try{ history.pushState(null, "", h); }catch(e){ try{ window.location.hash = h; }catch(e2){ /* noop */ } }
  showView("phase");
}
/* 接收后这条提测提醒不再算未读：铃铛角标与消息页一起刷新 */
function refreshNoticeBadge(){
  import("../core/notifications.js").then(function(m){
    m.invalidateNotifications();
    if(m.loadUnread) m.loadUnread(true);
  }).catch(function(){ /* 通知是增强能力：失败静默 */ });
}
function receiveTestSubmission(id, btn){
  if(!id) return;
  if(btn) btn.disabled = true;
  API.post("/api/test-submissions/" + encodeURIComponent(id) + "/receive", {}).then(function(){
    toast("已接收本轮提测", "ok");
    refreshNoticeBadge();
    reload();
  }).catch(function(ex){
    if(btn) btn.disabled = false;
    toast(ex.message || "接收失败", "bad");
  });
}

/* 发起提测侧滑：范围默认勾选已进入测试队列与已完成的工作项，开发中的可手动加勾 */
var testSubmitSeq = 0;
function openTestSubmit(){
  var d = extra.test.rows;
  if(!st.id || !d) return;
  if(!writable()){ toast("你没有该项目的写入权限，无法发起提测", "warn"); return; }
  if(readOnly()){ toast("版本已发布或已终态，不能再发起提测", "warn"); return; }
  if(d.canSubmit !== true){ toast("当前版本状态不能发起提测", "warn"); return; }
  dismissToasts();
  var tasks = d.tasks || [];
  var members = d.members || [];
  var latest = testLastSubmission(d);
  var round = latest ? num(latest.roundNo) + 1 : 1;
  var state = { picked:{}, users:{}, note:"", inApp:true, email:true, wecom:false };
  tasks.forEach(function(t){ if(isQueueCol(t.boardColumn) || t.boardColumn === "done") state.picked[t.id] = true; });
  members.forEach(function(m){ if(m.canTest === true) state.users[m.userId] = true; });
  var seq = ++testSubmitSeq;
  var layer = document.createElement("div");
  layer.className = "modal-layer side";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "vdTestSubmitTitle");
  function taskRow(t){
    return '<label class="vd-pick-row"><input type="checkbox" data-sub-task="' + esc(t.id) + '"'
      + (state.picked[t.id] ? " checked" : "") + '>'
      + '<span class="tx"><b>' + esc(t.title) + '</b><i>'
      + esc((t.owner || "未指派") + (num(t.caseCount) ? " · 关联用例 " + num(t.caseCount) + " 条" : " · 无关联用例"))
      + '</i></span>' + testColTag(t.boardColumn) + '</label>';
  }
  function memberRow(m){
    var org = memberOrg(m);
    return '<label class="vd-pick-row"><input type="checkbox" data-sub-user="' + esc(m.userId) + '"'
      + (state.users[m.userId] ? " checked" : "") + '>'
      + '<span class="tx"><b>' + esc(m.userName || m.userId) + (m.isSelf ? '<span class="vd-muted"> · 你</span>' : '') + '</b>'
      + '<i>' + (org ? esc(org) + ' · ' : '') + esc((TEST_ROLE_NAME[m.role] || m.role || "成员") + (m.canTest ? " · 可测试" : " · 无测试权限")) + '</i></span>'
      + (m.canTest ? '<span class="tag tag-info">可测试</span>' : '<span class="tag ghost">其他成员</span>') + '</label>';
  }
  layer.innerHTML = '<div class="sheet vd-test-sheet">'
    + '<div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2 id="vdTestSubmitTitle">发起版本提测</h2>'
    + '<div class="desc">' + esc((reqNameById(st.reqId) || "项目") + " · " + versionName() + " · 第 " + round + " 轮 · 提交后生成一张提测单") + '</div>'
    + '</div><button class="icon-btn sm" type="button" data-sub-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">'
    + '<p class="vd-add-intro">提测 = 生成一张提测单并投递通知；范围发出后冻结，要调整请发起新一轮。不会改动工作项的看板列与等待计时。</p>'
    + '<div class="vd-sub-sec"><div class="vd-sub-h"><span class="step-no">1</span>本轮提测范围'
    + '<span class="hint">已进入测试队列或已完成的工作项默认勾选，可增减；发出后冻结</span></div>'
    + '<div class="vd-pick-head"><span data-sub-taskcount></span>'
    + '<button class="lnk" type="button" data-sub-all="tasks">全选 / 全不选</button></div>'
    + '<div class="vd-pick-list vd-sub-list">' + tasks.map(taskRow).join("") + '</div></div>'
    + '<div class="vd-sub-sec"><div class="vd-sub-h"><span class="step-no">2</span>通知谁'
    + '<span class="hint">首选项目「可测试」成员，默认全勾，支持多选</span></div>'
    + '<div class="vd-pick-head"><span data-sub-usercount></span>'
    + '<button class="lnk" type="button" data-sub-all="users">全选 / 全不选</button></div>'
    + '<div class="vd-pick-list vd-sub-list">' + (members.map(memberRow).join("")
      || '<div class="vd-test-mini-empty"><span>空间里还没有可通知的成员。</span></div>') + '</div>'
    + '<div class="vd-sub-channels">'
    + '<label class="sw"><input type="checkbox" data-sub-ch="inApp" checked> 站内通知</label>'
    + '<label class="sw"><input type="checkbox" data-sub-ch="email" checked> 邮件</label>'
    + '<label class="sw"><input type="checkbox" data-sub-ch="wecom"> 企业微信</label>'
    + '</div><p class="hint">全部渠道关闭时只落单留痕，不发送通知；实际投递还受收件人个人偏好约束。</p></div>'
    + '<div class="vd-sub-sec"><div class="vd-sub-h"><span class="step-no">3</span>补充说明'
    + '<span class="hint">选填，随通知一并发出</span>'
    + '<button class="ai-field-btn" type="button" data-sub-draft title="按本轮勾选范围与上轮提测记录起草说明，只填进下方文本框，不会自动发送">✦ 起草说明</button></div>'
    + '<textarea class="textarea" data-sub-note rows="3" maxlength="1000" placeholder="示例：本轮重点回归费率与导出，测试环境 test-03，账号见用例前置条件"></textarea></div>'
    + '<p class="foot-note">提交 = 写一张提测单（主表存范围快照，收件人表存通知人与渠道）+ 按渠道投递；测试在提测单上点「接收」就是回执。已发出的单不可修改，需增减范围请发起新一轮。</p>'
    + '</div>'
    + '<div class="sheet-foot"><span class="hint" data-sub-sum></span><span style="flex:1"></span>'
    + '<button class="btn" type="button" data-sub-x>取消</button>'
    + '<button class="btn primary" type="button" data-sub-go>确认提测</button></div>'
    + '</div>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 200); };
  UI.openModal(layer);

  function pickedIds(map){ return Object.keys(map).filter(function(k){ return map[k]; }); }
  function sync(){
    var ids = pickedIds(state.picked), uids = pickedIds(state.users);
    layer.querySelector("[data-sub-taskcount]").textContent = "已勾选 " + ids.length + " / " + tasks.length + " 条";
    layer.querySelector("[data-sub-usercount]").textContent = "已选 " + uids.length + " / " + members.length + " 人";
    var ch = [];
    if(state.inApp) ch.push("站内");
    if(state.email) ch.push("邮件");
    if(state.wecom) ch.push("企业微信");
    layer.querySelector("[data-sub-sum]").textContent = "第 " + round + " 轮提测单 · 通知 " + uids.length
      + " 人 · 范围快照 " + ids.length + " 条 · " + (ch.length ? ch.join(" + ") : "仅留痕不发送");
    var go = layer.querySelector("[data-sub-go]");
    go.disabled = !ids.length || !uids.length;
  }
  layer.addEventListener("change", function(e){
    if(e.target.matches("[data-sub-task]")){ state.picked[e.target.getAttribute("data-sub-task")] = e.target.checked; sync(); return; }
    if(e.target.matches("[data-sub-user]")){ state.users[e.target.getAttribute("data-sub-user")] = e.target.checked; sync(); return; }
    if(e.target.matches("[data-sub-ch]")){ state[e.target.getAttribute("data-sub-ch")] = e.target.checked; sync(); }
  });
  layer.addEventListener("input", function(e){
    if(e.target.matches("[data-sub-note]")) state.note = e.target.value;
  });
  /* 起草说明：只用本轮勾选与上一轮提测记录这类确定事实，不调用模型，秒出且可核对 */
  function submissionDraftNote(){
    var picked = tasks.filter(function(t){ return state.picked[t.id]; });
    function names(list){
      return list.slice(0, 4).map(function(t){ return "「" + cut(String(t.title || ""), 24) + "」"; }).join("、");
    }
    var lines = ["第 " + round + " 轮提测，范围 " + picked.length + " 条工作项。"];
    if(latest){
      var added = picked.filter(function(t){ return (latest.scopeTaskIds || []).indexOf(t.id) < 0; });
      if(added.length) lines.push("本轮新增 " + added.length + " 条：" + names(added) + (added.length > 4 ? " 等" : "") + "。");
    }else{
      lines.push("这是本版本第一轮提测。");
    }
    var risky = picked.filter(function(t){ return t.latestCaseStatus === "failed" || t.latestCaseStatus === "blocked"; });
    if(risky.length){
      lines.push("重点回归：" + names(risky) + (risky.length > 4 ? " 等 " + risky.length + " 条" : "")
        + "，上次执行失败或阻塞。");
    }
    var noCase = picked.filter(function(t){ return !num(t.caseCount); });
    if(noCase.length){
      lines.push("覆盖缺口：" + noCase.length + " 条工作项还没有关联用例"
        + (noCase.length <= 3 ? "（" + names(noCase) + "）" : "") + "，请确认是否补用例。");
    }
    if(latest){
      lines.push("上一轮：第 " + num(latest.roundNo) + " 轮 · " + (dateTimeText(latest.createdAt).slice(5, 16) || "时间未记录")
        + " 发出，已接收 " + num(latest.receivedCount) + " / " + num(latest.recipientCount) + "。");
    }
    return lines.join("\n");
  }
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-sub-x]")){ UI.closeModal(layer); return; }
    var draft = e.target.closest("[data-sub-draft]");
    if(draft){
      var picked = pickedIds(state.picked);
      if(!picked.length){ toast("先勾选本轮提测范围，再起草说明", "warn"); return; }
      var ta = layer.querySelector("[data-sub-note]");
      if(ta && ta.value.trim() && !window.confirm("补充说明已有内容，用起草结果替换吗？原内容会被覆盖。")) return;
      var text = submissionDraftNote();
      if(ta){ ta.value = text; ta.focus(); }
      state.note = text;
      toast("已按本轮范围起草说明，可修改后发出", "fs");
      return;
    }
    var all = e.target.closest("[data-sub-all]");
    if(all){
      var kind = all.getAttribute("data-sub-all");
      var map = kind === "tasks" ? state.picked : state.users;
      var keys = kind === "tasks" ? tasks.map(function(t){ return t.id; }) : members.map(function(m){ return m.userId; });
      var turnOn = !keys.length || !keys.every(function(k){ return map[k]; });
      keys.forEach(function(k){ map[k] = turnOn; });
      layer.querySelectorAll(kind === "tasks" ? "[data-sub-task]" : "[data-sub-user]").forEach(function(cb){ cb.checked = turnOn; });
      sync();
      return;
    }
    var go = e.target.closest("[data-sub-go]");
    if(!go || go.disabled) return;
    var ids = pickedIds(state.picked), uids = pickedIds(state.users);
    if(!ids.length){ toast("请至少勾选一条工作项", "warn"); return; }
    if(!uids.length){ toast("请至少选择一位要通知的测试人员", "warn"); return; }
    go.disabled = true;
    API.post("/api/versions/" + encodeURIComponent(st.id) + "/test-submissions", {
      taskIds:ids, userIds:uids, note:(state.note || "").trim() || null,
      inApp:state.inApp, email:state.email, wecom:state.wecom
    }).then(function(res){
      if(seq !== testSubmitSeq || !layer.isConnected) return;
      testSubmitSeq++;
      UI.closeModal(layer);
      toast("已发出第 " + num(res && res.roundNo ? res.roundNo : round) + " 轮提测，通知 " + uids.length + " 人", "ok");
      reload();
    }).catch(function(ex){
      go.disabled = false;
      toast(ex.message || "发起提测失败", "bad");
    });
  });
  sync();
  mountStage1TestRequestDraft(layer, st.id, state, sync);
}

function mountStage1TestRequestDraft(layer, versionId, state, sync){
  ensureCss(["css/ai-stage1.css", "css/ai-stage2.css"]).then(function(){
    return import("../core/ai-stage1.js");
  }).then(function(m){
    if(!m || !m.mountTestRequestDraft) return;
    if(!layer.isConnected) return;
    m.mountTestRequestDraft({ layer: layer, versionId: versionId, state: state, sync: sync });
  }).catch(function(){ /* 提测起草增强失败不拦截手动提测 */ });
}

/* 版本评论：一层回复 + 解决 / 重开 + @提及；查看版本即可阅读，发表与互动需项目测试或写权限。
   评论正文单独维护在 extra.comments，更新时只重画列表与筛选条，避免整页重画打断输入。 */
var cmtPick = null;
var cmtAttachUnbind = null;
function cmtBase(){ return "/api/versions/" + sideId() + "/comments"; }
function cmtCanInteract(){ return !!st.reqId && canTestProject(st.reqId); }
function cmtMineId(){ return (rt.currentUser && rt.currentUser.id) || ""; }
function cmtHasMention(c, uid){
  return (c.mentionUserIds || []).some(function(x){ return String(x) === String(uid); });
}
function cmtMentionedToMe(c, uid){
  if(!uid) return false;
  if(cmtHasMention(c, uid)) return true;
  return (c.replies || []).some(function(r){ return cmtHasMention(r, uid); });
}
function cmtFilteredRows(){
  var rows = extra.comments.rows || [];
  var uid = cmtMineId();
  if(st.cmtFilter === "unresolved") return rows.filter(function(c){ return !c.resolved; });
  if(st.cmtFilter === "mine") return rows.filter(function(c){ return cmtMentionedToMe(c, uid); });
  return rows;
}
function cmtCounts(){
  var slot = extra.comments, c = slot.counts || {}, rows = slot.rows || [], uid = cmtMineId();
  return {
    unresolved: c.unresolved != null ? num(c.unresolved) : rows.filter(function(x){ return !x.resolved; }).length,
    all: c.total != null ? num(c.total) : rows.length,
    mine: rows.filter(function(x){ return cmtMentionedToMe(x, uid); }).length
  };
}
function cmtFind(id){
  var rows = extra.comments.rows || [];
  for(var i = 0; i < rows.length; i++){
    if(String(rows[i].id) === String(id)) return { c:rows[i], top:rows[i], isReply:false };
    var rs = rows[i].replies || [];
    for(var j = 0; j < rs.length; j++){
      if(String(rs[j].id) === String(id)) return { c:rs[j], top:rows[i], isReply:true };
    }
  }
  return null;
}

/* ---------- 评论附件：与需求 / 文档评论同口径 ----------
   复用全局 attach-kit 的校验与上传，待传文件先留在本地；评论落库后再逐个挂到评论上。 */
function cmtPendingIsImg(f){
  return /^image\//.test((f && f.type) || "")
    || /\.(jpe?g|png|gif|webp|bmp|svg)$/i.test((f && f.name) || "");
}
function cmtPendingThumb(f){
  if(!cmtPendingIsImg(f)) return "";
  if(!f.__thumbUrl){
    try{ f.__thumbUrl = window.URL.createObjectURL(f); }catch(e){ return ""; }
  }
  return f.__thumbUrl;
}
function cmtRevokeThumb(f){
  if(f && f.__thumbUrl){
    try{ window.URL.revokeObjectURL(f.__thumbUrl); }catch(e){ /* 已释放或浏览器不支持 */ }
    f.__thumbUrl = null;
  }
}
function cmtPendingHTML(){
  return (st.cmtFiles || []).map(function(f, i){
    var thumb = cmtPendingThumb(f);
    var canPrev = localPreviewable(f.name);
    var prevKey = canPrev ? ' data-vd-cmt-prev="' + i + '"' : "";
    return '<span class="comment-attach-chip' + (thumb ? " is-img" : "") + '">'
      + (thumb ? '<img class="ca-thumb" src="' + esc(thumb) + '" alt=""' + prevKey + '>' : '')
      + '<span class="ca-name' + (canPrev ? " is-prev" : "") + '" title="' + esc(f.name) + (canPrev ? " · 点击预览" : "") + '"' + prevKey + '>' + esc(f.name) + '</span>'
      + '<span class="ca-size">' + esc(fmtSize(f.size)) + '</span>'
      + '<button type="button" data-vd-cmt-rm="' + i + '" title="移除" aria-label="移除附件">×</button>'
      + '</span>';
  }).join("");
}
function syncCmtFiles(){
  if(!host) return;
  var box = host.querySelector("#vdCmtFiles");
  if(box){
    box.hidden = !(st.cmtFiles && st.cmtFiles.length);
    box.innerHTML = box.hidden ? "" : cmtPendingHTML();
  }
  var tip = host.querySelector("#vdCmtAttachTip");
  if(tip){
    tip.textContent = (st.cmtFiles && st.cmtFiles.length)
      ? ("待上传 " + st.cmtFiles.length + " 个")
      : "评论会通知被 @ 提及的成员与被回复人";
  }
}
function addCmtFiles(files){
  if(!cmtCanInteract()){ toast("你对该项目只有查看权限", "warn"); return; }
  var res = validateFiles(files, st.cmtFiles.length);
  reportRejected(res.rejected);
  res.ok.forEach(function(f){ st.cmtFiles.push(f); });
  if(res.ok.length) syncCmtFiles();
}
function removeCmtFile(idx){
  var f = st.cmtFiles[idx];
  if(!f) return;
  cmtRevokeThumb(f);
  st.cmtFiles.splice(idx, 1);
  syncCmtFiles();
}
function clearCmtFiles(){
  (st.cmtFiles || []).forEach(cmtRevokeThumb);
  st.cmtFiles = [];
  if(host){
    var input = host.querySelector("#vdCmtFile");
    if(input) input.value = "";
    syncCmtFiles();
  }
}
function uploadCmtFiles(commentId, files){
  var failed = 0;
  var chain = Promise.resolve();
  files.forEach(function(f){
    chain = chain.then(function(){
      return uploadAttachment("/api/version-comments/" + encodeURIComponent(commentId) + "/attachments", f)
        .catch(function(){ failed++; });
    });
  });
  return chain.then(function(){ return failed; });
}
function cmtAttExt(name){
  var s = String(name || "");
  var i = s.lastIndexOf(".");
  return i >= 0 && i < s.length - 1 ? s.slice(i + 1).toUpperCase().slice(0, 4) : "FILE";
}
/* 已发评论的附件：图片平铺缩略图，其它类型给扩展名 + 文件名，与需求 / 文档评论一致 */
function cmtAttachmentsHTML(files){
  if(!files || !files.length) return "";
  var imgs = files.filter(function(a){ return kindOf(a && a.filename) === "image"; });
  var docs = files.filter(function(a){ return kindOf(a && a.filename) !== "image"; });
  var out = "";
  if(imgs.length){
    out += '<div class="dem-comment-imgs">' + imgs.map(function(a){
      var name = a.filename || "图片";
      return '<a class="dem-comment-img" href="' + downloadUrl(a.id) + '" target="_blank" rel="noopener"'
        + ' data-vd-att-prev="' + esc(a.id) + '" title="' + esc(name) + ' · 点击查看大图">'
        + '<img src="' + thumbUrl(a.id) + '" alt="' + esc(name) + '" loading="lazy"></a>';
    }).join("") + '</div>';
  }
  if(docs.length){
    out += '<div class="dem-comment-atts">' + docs.map(function(a){
      var canPrev = previewable(a.filename);
      var isSheet = /\.(xlsx|xls)$/i.test(a.filename || "");
      var key = canPrev ? ' data-vd-att-prev="' + esc(a.id) + '"' : (isSheet ? ' data-vd-att-sheet="' + esc(a.id) + '"' : "");
      var tip = canPrev ? "在线查看" : (isSheet ? "打开表格" : "下载");
      return '<a class="dem-comment-att" href="' + downloadUrl(a.id) + '" target="_blank" rel="noopener"'
        + ' title="' + esc(a.filename || "附件") + ' · ' + tip + '"' + key + '>'
        + '<span class="dem-att-ext">' + esc(cmtAttExt(a.filename)) + '</span>'
        + '<span class="dem-att-meta"><span class="dem-att-name">' + esc(a.filename || "附件") + '</span>'
        + '<span class="dem-att-size">' + esc(fmtSize(a.size)) + '</span></span></a>';
    }).join("") + '</div>';
  }
  return out;
}
function cmtFindAtt(id){
  var rows = extra.comments.rows || [];
  var found = null;
  function scan(list){
    (list || []).some(function(c){
      var hit = (c.attachments || []).filter(function(a){ return String(a.id) === String(id); })[0];
      if(hit){ found = hit; return true; }
      return (c.replies || []).some(function(r){
        var rh = (r.attachments || []).filter(function(a){ return String(a.id) === String(id); })[0];
        if(rh){ found = rh; return true; }
        return false;
      });
    });
  }
  scan(rows);
  return found;
}
function bindCmtAttach(){
  if(cmtAttachUnbind){ cmtAttachUnbind(); cmtAttachUnbind = null; }
  var form = host && host.querySelector("#vdCmtForm");
  if(!form) return;
  var input = form.querySelector("#vdCmtFile");
  if(input){
    input.addEventListener("change", function(){
      if(input.files && input.files.length) addCmtFiles(Array.prototype.slice.call(input.files));
      input.value = "";
    });
  }
  cmtAttachUnbind = bindFileDrop(form, addCmtFiles, { paste:true, pasteTarget: form.querySelector("#vdCmtInput") });
}
function cmtFilterHTML(){
  var n = cmtCounts();
  function btn(key, label, count){
    return '<button type="button" data-vd-cmt-filter="' + key + '" aria-pressed="'
      + (st.cmtFilter === key ? "true" : "false") + '">' + label
      + '<span class="n">' + (count ? count : "") + '</span></button>';
  }
  return '<div class="seg mini" role="group" aria-label="评论筛选">'
    + btn("unresolved", "未解决", n.unresolved)
    + btn("all", "全部", n.all)
    + btn("mine", "提到我", n.mine)
    + '</div>';
}
function cmtEmptyHTML(){
  if(st.cmtFilter === "unresolved") return UI.colEmpty("没有未解决的评论", "check", "已解决的评论在「全部」里查看");
  if(st.cmtFilter === "mine") return UI.colEmpty("没有提到你的评论", "user", "@你的评论会收在这里");
  return UI.colEmpty("还没有评论", "inbox", cmtCanInteract() ? "在下方写下第一条，@ 相关成员可以带上他们。" : "有项目写权限的成员可以在这里讨论这个版本。");
}
function cmtItemHTML(c, isReply){
  var id = c.id;
  var isEditing = st.cmtEditing && String(st.cmtEditing) === String(id);
  var moreItems = "";
  if(!isEditing){
    if(c.editable === true) moreItems += '<button class="menu-item" type="button" data-vd-cmt-edit="' + esc(id) + '">' + icon("edit", 14) + '编辑</button>';
    if(c.deletable === true) moreItems += '<button class="menu-item danger" type="button" data-vd-cmt-del="' + esc(id) + '">' + icon("trash", 14) + '删除</button>';
  }
  var more = moreItems
    ? '<span class="rrdc-more-wrap">'
      + '<button class="rrdc-more" type="button" data-vd-cmt-menu="' + esc(id) + '" aria-haspopup="menu" aria-expanded="false" aria-label="更多操作">' + icon("more", 14) + '</button>'
      + '<div class="menu rrdc-cmenu" id="vdCmtMenu-' + esc(id) + '" hidden>' + moreItems + '</div>'
      + '</span>'
    : "";
  var body = isEditing
    ? '<div class="rrdc-edit">'
      + '<textarea class="rrdc-edit-input" id="vdCmtEditInput" maxlength="1000" aria-label="编辑评论">' + esc(c.content) + '</textarea>'
      + '<div class="rrdc-edit-acts">'
      + '<span class="rrdc-edit-tip">Ctrl/⌘ + Enter 保存</span>'
      + '<button class="btn sm ghost" type="button" data-vd-cmt-edit-cancel="' + esc(id) + '">取消</button>'
      + '<button class="btn sm primary" type="button" data-vd-cmt-edit-save="' + esc(id) + '">保存</button>'
      + '</div></div>'
    : '<div class="reqdoc-comment-body" data-remind-scope data-obj-type="version" data-obj-id="' + esc(st.id || "")
      + '" data-obj-title="' + esc(versionName() || "版本") + '" data-scope-label="评论"'
      + ' data-anchor-kind="comment" data-anchor-ref="' + esc(id) + '">' + esc(String(c.content || "").replace(/\s+$/, "")) + '</div>';
  var actions = "";
  if(!isEditing){
    var canReply = !isReply && cmtCanInteract();
    /* 解决只作用于顶层讨论：回复跟着所属讨论一起标记，避免子树各自一套状态 */
    var canResolve = !isReply && writable();
    /* 提醒是个人操作：只要能看到版本就能对某条评论设提醒 */
    if(st.id){
      actions = '<div class="reqdoc-comment-actions-r">';
      actions += '<button class="btn sm soft" type="button" data-vd-cmt-remind="' + esc(id) + '" title="到点提醒你看这条评论">提醒我</button>';
      if(canReply) actions += '<button class="btn sm soft" type="button" data-vd-cmt-reply="' + esc(id)
        + '" data-vd-cmt-reply-user="' + esc(c.userName || "") + '">回复</button>';
      if(canResolve) actions += '<button class="btn sm soft' + (c.resolved ? '' : ' is-ok') + '" type="button" data-vd-cmt-resolve="' + esc(id)
        + '" data-resolved="' + (c.resolved ? "1" : "0") + '">' + (c.resolved ? "重新打开" : "解决") + '</button>';
      actions += '</div>';
    }
  }
  var time = esc(fmtTs(c.createdAt) || "—") + (c.editedAt ? ' · 已编辑' : '');
  return '<div class="reqdoc-comment-item' + (isReply ? ' is-reply' : '') + (c.resolved ? ' is-resolved' : '') + '" data-vd-cmt-id="' + esc(id) + '">'
    + '<div class="reqdoc-comment-head">'
    + avatarHTML(c.userName || "—", "rrdc-av")
    + '<span class="reqdoc-comment-user">' + esc(c.userName || "—") + '</span>'
    + '<span class="reqdoc-comment-time" title="' + esc(c.editedAt ? "编辑于 " + (fmtTs(c.editedAt) || "") : "创建于 " + (fmtTs(c.createdAt) || "")) + '">' + time + '</span>'
    + (c.resolved ? '<span class="rrdc-badges"><span class="reqdoc-resolved-badge">已解决</span></span>' : '')
    + more + '</div>'
    + body
    + (isEditing ? '' : cmtAttachmentsHTML(c.attachments))
    + (isEditing ? '' : '<div class="rrdc-foot">' + actions + '</div>')
    + '</div>';
}
function cmtThreadHTML(c){
  var replies = c.replies || [];
  return '<div class="vd-cmt-thread" data-vd-cmt-thread="' + esc(c.id) + '">'
    + cmtItemHTML(c, false)
    + (replies.length ? '<div class="reqdoc-comment-replies">'
      + replies.map(function(r){ return cmtItemHTML(r, true); }).join("") + '</div>' : "")
    + '</div>';
}
function cmtListHTML(){
  var slot = extra.comments;
  if(slot.error) return '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(slot.error)
    + ' <button class="lnk" type="button" data-vd-cmt-retry>重试</button></p>';
  if(!slot.rows) return UI.skeletonRows(3);
  var rows = cmtFilteredRows();
  if(!rows.length) return cmtEmptyHTML();
  var html = rows.map(cmtThreadHTML).join("");
  if(slot.rows.length < num(slot.total)){
    html += '<button class="btn sm ghost vd-cmt-more" type="button" data-vd-cmt-loadmore'
      + (slot.loading ? ' disabled' : '') + '>' + (slot.loading ? "加载中…" : "加载更多评论") + '</button>';
  }
  return html;
}
function cmtComposerHTML(){
  if(!cmtCanInteract()){
    return '<div class="vd-cmt-locked">' + icon("lock", 12)
      + '<span>你可以阅读这个版本的评论；发表、回复与解决需要该项目的写权限。</span></div>';
  }
  var reply = st.cmtReply;
  var pending = st.cmtFiles && st.cmtFiles.length;
  return '<div class="reqdoc-comment-form vd-cmt-form" id="vdCmtForm">'
    + '<div class="reqdoc-comment-quotechip" id="vdCmtReplyChip"' + (reply ? "" : " hidden") + '>'
    + '<span class="qc-text" id="vdCmtReplyText">' + esc(reply ? "回复 " + reply.name : "") + '</span>'
    + '<button class="qc-x" type="button" data-vd-cmt-reply-clear aria-label="取消回复">×</button>'
    + '</div>'
    + '<textarea id="vdCmtInput" rows="3" maxlength="1000" placeholder="写下你的评论，输入 @ 可提及成员；截图可直接粘贴，Ctrl/⌘ + Enter 发送">' + esc(st.cmtDraft || "") + '</textarea>'
    + '<div class="comment-attach-chips" id="vdCmtFiles"' + (pending ? "" : " hidden") + '>' + (pending ? cmtPendingHTML() : "") + '</div>'
    + '<div class="reqdoc-comment-actions">'
    + '<span class="dem-comment-actions-l">'
    + '<input type="file" id="vdCmtFile" class="dem-comment-file" multiple accept="' + attachmentAccept() + '">'
    + '<button class="btn sm soft" type="button" data-vd-cmt-attach title="添加附件；截图也可以直接粘贴">' + icon("clip", 13) + ' 附件 / 截图</button>'
    + '<span class="foot-note" id="vdCmtAttachTip">' + (pending ? "待上传 " + pending + " 个" : "评论会通知被 @ 提及的成员与被回复人") + '</span>'
    + '</span>'
    + '<button class="btn sm primary" type="button" data-vd-cmt-send>发表评论</button>'
    + '</div></div>';
}
function commentsHTML(){
  return '<section class="panel vd-panel vd-cmt">'
    + '<div class="panel-head"><h3>评论</h3>'
    + '<span class="meta-right foot-note">看得到这个版本的成员都能阅读；发表、回复与解决需要项目写权限</span></div>'
    + '<div class="vd-cmt-body">'
    + '<div class="vd-cmt-bar" id="vdCmtBar">' + cmtFilterHTML() + '</div>'
    + '<div class="reqdoc-comment-list vd-cmt-list" id="vdCmtList">' + cmtListHTML() + '</div>'
    + cmtComposerHTML()
    + '</div></section>';
}
function paintCmtList(){
  if(!host || st.tab !== "home") return;
  var bar = host.querySelector("#vdCmtBar");
  if(bar) bar.innerHTML = cmtFilterHTML();
  var list = host.querySelector("#vdCmtList");
  if(list) list.innerHTML = cmtListHTML();
  syncTabCounts();
  syncCmtComposer();
}
function syncCmtComposer(){
  if(!host) return;
  var chip = host.querySelector("#vdCmtReplyChip");
  if(!chip) return;
  var reply = st.cmtReply;
  chip.hidden = !reply;
  var tx = host.querySelector("#vdCmtReplyText");
  if(tx) tx.textContent = reply ? "回复 " + reply.name : "";
}
function loadComments(append){
  var slot = extra.comments;
  if(!st.id) return;
  /* 写操作后可能紧接着重取：用令牌丢弃迟到的旧响应，避免新评论被旧列表覆盖 */
  var token = (slot.reqToken || 0) + 1;
  slot.reqToken = token;
  slot.loading = true;
  if(!append) slot.error = "";
  var current = st.seq;
  var offset = append && slot.rows ? slot.rows.length : 0;
  var listReq = API.get(cmtBase(), { offset: offset, limit: 100 });
  var countReq = append
    ? Promise.resolve(slot.counts)
    : API.get(cmtBase() + "/counts").catch(function(){ return slot.counts || null; });
  Promise.all([listReq, countReq]).then(function(rs){
    if(!alive(current) || slot.reqToken !== token) return;
    var page = rs[0] || {};
    var items = page.items || [];
    slot.loading = false;
    slot.error = "";
    slot.rows = append && slot.rows ? slot.rows.concat(items) : items;
    slot.total = num(page.total);
    slot.hasMore = !!page.hasMore;
    slot.counts = rs[1] || slot.counts || null;
    syncTabCounts();
    paintCmtList();
  }).catch(function(ex){
    if(!alive(current) || slot.reqToken !== token) return;
    slot.loading = false;
    slot.error = ex.message || "评论加载失败";
    paintCmtList();
  });
}
function refreshComments(){
  if(!st.id) return;
  /* 写操作后整体对齐一次：计数与列表同源刷新，局部重画不动输入区 */
  loadComments(false);
}
function postComment(text, btn){
  var content = String(text || "").trim();
  var files = (st.cmtFiles || []).slice();
  if(!content && !files.length){ toast("评论内容不能为空", "warn"); return; }
  if(btn) btn.disabled = true;
  var attachBtn = host && host.querySelector("[data-vd-cmt-attach]");
  if(attachBtn) attachBtn.disabled = true;
  /* 正文必填：只有附件时用占位文案，附件随后挂到这条评论上 */
  API.post(cmtBase(), { content: content || "上传了附件", parentId: st.cmtReply ? st.cmtReply.id : null }).then(function(created){
    var uploads = (created && created.id && files.length)
      ? uploadCmtFiles(created.id, files)
      : Promise.resolve(0);
    return uploads.then(function(failed){
      st.cmtDraft = "";
      st.cmtReply = null;
      /* 新评论未必满足当前筛选：回到「全部」，让作者立刻看到刚发的那条 */
      st.cmtFilter = "all";
      var ta = host && host.querySelector("#vdCmtInput");
      if(ta) ta.value = "";
      clearCmtFiles();
      if(failed) toast("评论已发表，" + failed + " 个附件上传失败", "warn");
      else if(files.length) toast("评论已发表，附件已上传", "ok");
      else toast("已发表评论", "ok");
      refreshComments();
    });
  }).catch(function(ex){
    toast(ex.message || "发表评论失败", "bad");
  }).then(function(){
    if(btn) btn.disabled = false;
    if(attachBtn) attachBtn.disabled = false;
  });
}
function saveCommentEdit(id, btn){
  var ta = host && host.querySelector("#vdCmtEditInput");
  var content = ta ? String(ta.value || "").trim() : "";
  if(!content){ toast("评论内容不能为空", "warn"); return; }
  if(btn) btn.disabled = true;
  API.put(cmtBase() + "/" + encodeURIComponent(id), { content: content }).then(function(){
    st.cmtEditing = "";
    toast("评论已更新", "ok");
    refreshComments();
  }).catch(function(ex){
    if(btn) btn.disabled = false;
    toast(ex.message || "保存评论失败", "bad");
  });
}
function resolveComment(id, resolved, btn){
  if(btn) btn.disabled = true;
  API.put(cmtBase() + "/" + encodeURIComponent(id) + "/resolve", { resolved: !!resolved }).then(function(){
    toast(resolved ? "已标记解决" : "已重新打开", "ok");
    refreshComments();
  }).catch(function(ex){
    if(btn) btn.disabled = false;
    toast(ex.message || (resolved ? "标记解决失败" : "重新打开失败"), "bad");
  });
}
function deleteComment(id){
  var hit = cmtFind(id);
  var replies = hit && !hit.isReply ? (hit.c.replies || []).length : 0;
  var msg = replies ? "删除这条评论？其下的 " + replies + " 条回复会一并删除。" : "删除这条评论？";
  UI.showConfirm({ title:"删除评论", msg:msg, okText:"删除" }).then(function(ok){
    if(!ok) return;
    API.del(cmtBase() + "/" + encodeURIComponent(id)).then(function(){
      if(String(st.cmtEditing) === String(id)) st.cmtEditing = "";
      toast("评论已删除", "ok");
      refreshComments();
    }).catch(function(ex){ toast(ex.message || "删除评论失败", "bad"); });
  });
}
function startCommentReply(id, name){
  st.cmtReply = { id:id, name:name || "该成员" };
  syncCmtComposer();
  var ta = host && host.querySelector("#vdCmtInput");
  if(ta) ta.focus();
}
function startCommentEdit(id){
  st.cmtEditing = id;
  paintCmtList();
  var ta = host && host.querySelector("#vdCmtEditInput");
  if(ta){
    ta.focus();
    if(ta.setSelectionRange){ try{ ta.setSelectionRange(ta.value.length, ta.value.length); }catch(e){ /* 忽略 */ } }
  }
}
function bindCmtMention(){
  if(cmtPick){ cmtPick.destroy(); cmtPick = null; }
  var ta = host && host.querySelector("#vdCmtInput");
  if(!ta) return;
  cmtPick = createMentionPicker(ta, {
    canOpen: function(){ return cmtCanInteract() && !!(host && host.querySelector("#vdCmtInput")); },
    excludeUserId: function(){ return cmtMineId(); },
    loadMembers: function(){ return API.getAllPages("/api/versions/" + sideId() + "/mention-candidates"); }
  });
}

/* ==================== 操作记录 ==================== */

function logHTML(){
  var slot = extra.log;
  if(releaseScopeBlocked()) return panel("版本操作记录", "", releaseScopeStateHTML());
  if(slot.error) return panel("版本操作记录", "", '<p class="vd-warn">' + icon("alert", 12) + ' ' + esc(slot.error) + '</p>');
  if(!slot.rows) return panel("版本操作记录", "", UI.skeletonRows(3));
  if(!slot.rows.length){
    return panel("版本操作记录", "", '<p class="hint">暂无操作记录；创建、编辑、开始、关闭 / 取消与范围调整都会留痕在这里。</p>');
  }
  var items = slot.rows.map(function(l){
    return '<li class="vd-log-item"><span class="vd-log-time">' + esc(fmtReleaseTime(l.createdAt)) + '</span>'
      + '<span class="vd-log-body"><b>' + esc(LOG_NAME[l.action] || l.action) + '</b>'
      + '<span class="vd-log-actor">' + esc(l.actorName || "系统") + '</span>'
      + (l.reason ? '<span class="vd-log-reason">理由：' + esc(l.reason) + '</span>' : "")
      + '</span></li>';
  }).join("");
  return panel("版本操作记录", '<span class="meta-right">' + (slot.page ? slot.page.total : slot.rows.length) + ' 条 · 与正式发布记录分开</span>',
    '<ul class="vd-log">' + items + '</ul>' + sideMoreHTML("log")
    + '<p class="foot-note">这里只记版本自身的变更留痕；真实部署事实在「发布」页。</p>');
}

/* ==================== 无 id 时的版本选择器 ==================== */

function renderPicker(){
  if(!host) return;
  host.innerHTML = '<header class="vd-head"><div class="vd-head-top">' + backBtn()
    + '<h1 class="vd-title">选择版本</h1></div></header>'
    + '<div class="vd-body"><div id="vdPicker">' + UI.skeletonRows(4) + '</div></div>';
  if(pickerRows){ paintPicker(); return; }
  API.getAllPages("/api/versions/cross-project").then(function(rows){
    pickerRows = rows || [];
    if(activeView === "version" && !st.id) paintPicker();
  }).catch(function(ex){
    var box = document.getElementById("vdPicker");
    if(box){
      box.innerHTML = UI.emptyState({ icon:"alert", title:"版本清单加载失败", text:ex.message || "网络异常，请稍后重试", actionLabel:"重试" });
      bindRetry(box, function(){ pickerRows = null; renderPicker(); });
    }
  });
}
function pickerWritableProjects(){
  return (rt.reqList || []).filter(function(r){ return r && !r.archivedAt && canEditReq(r.id); });
}
/* 空态新建：版本必须落在具体项目上，先选项目再复用版本页的新建弹窗 */
function choosePickerProject(projects){
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog"); layer.setAttribute("aria-modal", "true"); layer.setAttribute("aria-label", "选择项目");
  layer.innerHTML = '<div class="sheet sm"><div class="sheet-head"><div style="flex:1;min-width:0"><h2>选择项目</h2>'
    + '<p class="desc">版本归属于具体项目，选一个可写项目后新建版本。</p></div>'
    + '<button class="icon-btn sm" type="button" data-pick-proj-close aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="release-version-list">'
    + projects.map(function(r){
      return '<button class="release-version-item" type="button" data-pick-proj="' + esc(r.id) + '"><b>' + esc(r.name) + '</b><small>可写 · 点击后新建版本</small></button>';
    }).join("")
    + '</div></div></div>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  UI.openModal(layer, "[data-pick-proj]");
  layer.addEventListener("click", function(e){
    if(e.target === layer || e.target.closest("[data-pick-proj-close]")){ UI.closeModal(layer); return; }
    var b = e.target.closest("[data-pick-proj]");
    if(!b) return;
    var reqId = b.getAttribute("data-pick-proj");
    UI.closeModal(layer);
    loadView("phase").then(function(m){
      m.openVersionDialogFor(reqId, function(){
        pickerRows = null;
        if(activeView === "version" && !st.id) renderPicker();
      });
    }).catch(function(ex){ toast(ex.message || "打开新建版本失败", "bad"); });
  });
}
function paintPicker(){
  var box = document.getElementById("vdPicker");
  if(!box) return;
  var q = pickerQuery.trim().toLowerCase();
  var rows = (pickerRows || []).filter(function(r){
    return !q || (String(r.projectName) + " " + String(r.versionName)).toLowerCase().indexOf(q) !== -1;
  });
  if(!rows.length){
    if(pickerQuery){
      box.innerHTML = UI.emptyState({ icon:"folder", title:"没有匹配的版本", text:"换个关键词，或清空搜索。" });
      return;
    }
    var writable = pickerWritableProjects();
    box.innerHTML = UI.emptyState({
      icon:"folder", title:"还没有版本",
      text: writable.length ? "版本 = 一次要交付的批次，先选一个项目新建版本，内容之后随时可以补。" : "先在「项目」里创建项目并为它新建版本。",
      actionLabel: writable.length ? "新建版本" : "",
      actionCmd: writable.length ? "new-version" : ""
    });
    if(writable.length) UI.bindEmptyCmd(box, { "new-version": function(){ choosePickerProject(writable); } });
    return;
  }
  var groups = {}, order = [];
  rows.forEach(function(r){
    if(!groups[r.reqId]){ groups[r.reqId] = { name:r.projectName, list:[] }; order.push(r.reqId); }
    groups[r.reqId].list.push(r);
  });
  var body = order.map(function(reqId){
    var g = groups[reqId];
    return '<section class="panel vd-panel"><div class="panel-head"><h3>' + esc(g.name) + '</h3>'
      + '<span class="meta-right">' + g.list.length + ' 个版本</span></div><div class="vd-pick-list">'
      + g.list.map(function(r){
        return '<button class="vd-pick" type="button" data-vd-pick="' + esc(r.versionId) + '" data-vd-pick-req="' + esc(r.reqId) + '">'
          + '<span class="vd-pick-name">' + esc(r.versionName) + '</span>' + statusTag(r.versionStatus)
          + '<span class="vd-pick-meta">' + (r.targetDate ? "目标 " + esc(dateText(r.targetDate)) : "未设目标日")
          + ' · 工作项 ' + (r.taskCount == null ? "—" : r.taskCount) + ' 项'
          + (r.latestReleaseDate ? " · 最近发布 " + esc(dateText(r.latestReleaseDate)) : "") + '</span>'
          + icon("chevronRight", 14) + '</button>';
      }).join("") + '</div></section>';
  }).join("");
  box.innerHTML = '<div class="vd-filters"><label class="vd-search">' + icon("search", 13)
    + '<input type="search" id="vdPickerQuery" value="' + esc(pickerQuery) + '" placeholder="搜索项目或版本" aria-label="搜索版本"></label></div>' + body;
}

/* ==================== 交互 ==================== */

function backToVersions(){
  /* 从项目集版本进来就回项目集，保留当时选中的集；其余入口回版本列表 */
  if(st.from === "set-versions"){
    var h = "#/set-versions" + (st.setId ? "?set=" + encodeURIComponent(st.setId) : "");
    try{ history.pushState(null, "", h); }
    catch(e){ try{ window.location.hash = h; }catch(e2){ /* noop */ } }
    showView("set-versions");
    return;
  }
  showView("phase");
}
/* 写操作借版本页弹窗：同一份权限校验、CAS 与留痕，避免两处实现漂移 */
function runTool(tool){
  var reqId = st.reqId, id = st.id;
  if(!reqId || !id) return;
  /* 记录发布已收成独立页（#/record）：计划比对、偏差理由与保存都在那一页，不再借工作台弹窗 */
  if(tool === "actual"){ openRecordPage(""); return; }
  /* 空版本「管理范围」没有可管理的项，统一落到同一个添加工作项抽屉，避免两个入口两种表单 */
  if(tool === "tasks" && !st.tasks.length){ openAddItems(); return; }
  loadView("phase").then(function(m){
    if(activeView !== "version" || st.id !== id) return;
    /* 管理工作项的保存发生在 phase 模块：回调用本页 reload，避免只刷新隐藏的阶段页 */
    m.openVersionTool(reqId, id, tool, tool === "tasks" ? { onDone: function(){ if(activeView === "version" && st.id === id) reload(); } } : null);
  }).catch(function(ex){ toast(ex.message || "打开版本工具失败", "bad"); });
}
function openDelivery(){
  var id = st.id;
  loadView("delivery").then(function(m){ m.openDeliveryNote(id, ""); })
    .catch(function(ex){ toast(ex.message || "打开交付报告失败", "bad"); });
}
function openRecordPage(planId){
  var id = st.id, reqId = st.reqId;
  if(!id) return;
  loadView("record").then(function(m){
    m.openRecordPage({ versionId:id, reqId:reqId, planId:planId || "" });
  }).catch(function(ex){ toast(ex.message || "打不开记录发布页", "bad"); });
}
/* 计划停在就绪但发布事实已经成立（如零工作项覆盖项目、旧规则遗留）时的兜底收口 */
function completePlanFromFacts(planId){
  var id = st.id;
  if(!id || !planId) return;
  UI.showConfirm({
    title:"按已成立事实收口",
    msg:"系统将复核计划内每个版本：只有全部版本都已完成需交付项目的生产发布，才把计划收口为「已完成」；否则会列出还缺哪个版本。",
    okText:"复核并收口"
  }).then(function(ok){
    if(!ok) return;
    API.post("/api/versions/" + encodeURIComponent(id) + "/release-plans/" + encodeURIComponent(planId) + "/complete", {})
      .then(function(){
        toast("计划已按已成立事实收口", "fs");
        reload();
      }).catch(function(ex){ toast(ex && ex.message || "收口失败", "bad"); });
  });
}
/* 就绪计划取消：给版本页一条退出路径，避免计划卡住后只能跳到发布工作区处理 */
function cancelPlanFromVersion(planId){
  var id = st.id;
  var p = ((extra.plans && extra.plans.rows) || []).filter(function(x){ return x && x.id === planId; })[0];
  if(!id || !p) return;
  UI.showPrompt({
    title:"取消发布计划",
    desc:"取消后计划不再执行，也不会再被实际记录引用；已自动排入的需求会退回「已通过」。请写明取消原因。",
    label:"取消原因（必填）", required:true, multiline:true, maxLength:500, okText:"取消计划"
  }).then(function(reason){
    if(reason == null) return;
    API.put("/api/versions/" + encodeURIComponent(id) + "/release-plan", {
      id:p.id, revision:p.revision, name:p.name || null,
      versionIds:p.versionIds || [], plannedTaskIds:p.plannedTaskIds || [],
      environment:p.environment, targetKeys:p.targetKeys || [], coverage:p.coverage,
      plannedAt:p.plannedAt || null, ownerUserId:p.ownerUserId || null,
      notes:p.notes || null, risks:p.risks || null,
      status:"canceled", reason:reason
    }).then(function(){
      toast("发布计划已取消", "fs");
      reload();
    }).catch(function(ex){ toast(ex && ex.message || "取消计划失败", "bad"); });
  });
}
/* 概览起步卡第 3 步：直接进入 4 步向导，并预选当前版本 */
function openPlanWizard(){
  var id = st.id;
  loadView("plan-wizard").then(function(m){
    m.openPlanWizard({ from:"version", anchor:id, reqId:st.reqId, ids:[id] });
  }).catch(function(ex){ toast(ex.message || "打不开新建计划向导", "bad"); });
}
function openDemand(id){
  loadView("demands").then(function(m){ m.openDemandDetailById(id); })
    .catch(function(ex){ toast(ex.message || "打开需求详情失败", "bad"); });
}
/* 需求页签空态：直接带到需求池并聚焦本项目，省掉「先找菜单再选项目」 */
function openDemandPool(){
  var reqId = st.reqId;
  loadView("demands").then(function(m){
    if(reqId && m.openDemandsForReq) m.openDemandsForReq(reqId);
    showView("demands");
  }).catch(function(ex){ toast(ex.message || "打开需求池失败", "bad"); });
}
/* 需求页签补录：复用排期带入的同一弹窗与校验，成功后刷新本页工作项与计数 */
function backfillDemandTasks(id){
  var versionId = st.id, label = versionName();
  loadView("demands").then(function(m){
    m.openDemandVersionBackfill(id, versionId, label, { onDone: function(){ reload(); } });
  }).catch(function(ex){ toast(ex.message || "打开补录失败", "bad"); });
}
/* 移出版本候选：只解除候选关系，不改需求状态；revision 用侧栏全量需求里的当前值 */
function removeCandidate(id, btn){
  var row = (st.allDemands || []).filter(function(d){ return d.id === id; })[0];
  if(!row) return;
  if(btn) btn.disabled = true;
  API.post("/api/demands/" + encodeURIComponent(id) + "/uncandidate", { revision: row.revision })
    .then(function(){
      toast("已移出版本候选", "fs");
      reload();
    }).catch(function(ex){
      toast(ex.message || "移出候选失败", "bad");
      if(btn) btn.disabled = false;
    });
}
/* ==================== 添加工作项 / 添加需求（工作项三选一；需求：从需求池挑或新建） ==================== */
/* 工作项：从需求拆解（推荐）/ 直接新建 / 关联已有工作项。拆解复用需求详情的 AI 草稿流程，
   直接新建复用任务抽屉，带入只新增本版本关联（保留原版本），保存同样走整单 taskIds + 理由。 */
var addDrawerSeq = 0;
var UNBOUND_SOURCE = "__unbound__";
function addGuard(){
  if(!st.id) return false;
  if(!writable()){ toast("你没有该项目的写入权限，无法添加", "warn"); return false; }
  if(readOnly()){ toast("版本已发布或已终态，不能再添加内容", "warn"); return false; }
  return true;
}
function demandLinkedCount(id){
  return st.tasks.filter(function(t){ return t.demandId === id; }).length;
}
/* 上一动作的提示会压在侧滑底部主按钮上：开抽屉时先收掉纯提示；
   带操作按钮的（如撤销）保留，避免顺手吞掉用户还能用的入口 */
function dismissToasts(){
  var wrap = document.getElementById("toastWrap");
  if(!wrap) return;
  wrap.querySelectorAll(".toast:not(.out)").forEach(function(el){
    if(el.querySelector(".tact")) return;
    el.remove();
  });
}
function openAddItems(){
  if(!addGuard()) return;
  dismissToasts();
  var seq = ++addDrawerSeq, versionId = st.id, reqId = st.reqId, vName = versionName();
  var demands = (extra.demands.rows || []).filter(function(d){ return d.status !== "done"; });
  var prefer = demands.filter(function(d){ return !demandLinkedCount(d.id); })[0] || demands[0];
  /* 没有已排需求时默认落在「直接新建」，不让用户先看到一个空的需求下拉 */
  var state = { way: demands.length ? "1" : "2", demandId: prefer ? prefer.id : "", sourceId:"", picked:{}, options:null, optionsError:"" };
  var layer = document.createElement("div");
  layer.className = "modal-layer side";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "vdAddItemsTitle");
  layer.innerHTML = '<div class="sheet vd-add-sheet">'
    + '<div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2 id="vdAddItemsTitle">添加工作项</h2><div class="desc">到 ' + esc(vName) + '</div></div>'
    + '<button class="icon-btn sm" type="button" data-add-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">'
    + '<p class="vd-add-intro">工作项回答「具体做什么、谁来做」。按你的实际情况选一种方式：</p>'
    + '<div class="vd-ways" role="radiogroup" aria-label="添加工作项方式">'
    + wayHTML(1, "① 从需求拆解", "选一个需求，生成开发/测试工作项草稿。适合需求已录入、还没拆任务。", demands.length > 0)
    + wayHTML(2, "② 直接新建工作项", "只建一两个零散任务、不挂需求时使用。", !demands.length)
    + wayHTML(3, "③ 关联已有工作项", "把未绑定版本或其他版本的未完成工作项关联到本版本，原有关联保留。")
    + '</div>'
    + '<div class="vd-add-pane" data-add-pane="1"></div>'
    + '<div class="vd-add-pane" data-add-pane="2" hidden></div>'
    + '<div class="vd-add-pane" data-add-pane="3" hidden></div>'
    + '</div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-add-x>取消</button>'
    + '<span style="flex:1"></span><button class="btn primary" type="button" data-add-go></button></div>'
    + '</div>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  UI.openModal(layer);

  function wayHTML(n, title, desc, rec){
    return '<div class="vd-way' + (state.way === String(n) ? " is-on" : "") + '" role="radio" tabindex="0"'
      + ' aria-checked="' + (state.way === String(n)) + '" data-add-way="' + n + '">'
      + '<div class="vd-way-t">' + esc(title) + (rec ? ' <span class="tag tag-info">推荐</span>' : "") + '</div>'
      + '<div class="vd-way-d">' + esc(desc) + '</div></div>';
  }
  function openSources(){
    if(!state.options) return [];
    var order = {};
    st.versions.forEach(function(v){ order[v.id] = v.name; });
    var map = {};
    state.options.forEach(function(t){
      if(isDone(t)) return;
      var ids = taskVersionIds(t);
      if(!ids.length){
        map[UNBOUND_SOURCE] = (map[UNBOUND_SOURCE] || 0) + 1;
        return;
      }
      ids.forEach(function(vid){
        if(vid === versionId || !order[vid]) return;
        map[vid] = (map[vid] || 0) + 1;
      });
    });
    return Object.keys(map).map(function(vid){
      return { id:vid, name:vid === UNBOUND_SOURCE ? "未绑定版本" : order[vid], count:map[vid] };
    });
  }
  function openTasks(){
    if(!state.options || !state.sourceId) return [];
    return state.options.filter(function(t){
      var ids = taskVersionIds(t);
      var fromSource = state.sourceId === UNBOUND_SOURCE ? !ids.length : ids.indexOf(state.sourceId) !== -1;
      return !isDone(t) && fromSource && ids.indexOf(versionId) === -1;
    }).sort(function(a, b){ return String(a.title || "").localeCompare(String(b.title || ""), "zh-CN"); });
  }
  function pickedIds(){ return Object.keys(state.picked).filter(function(id){ return state.picked[id]; }); }
  function pane1HTML(){
    if(!demands.length){
      return '<div class="vd-add-empty">本版本还没有已排需求。可以切到「② 直接新建工作项」，或先去需求页添加需求。</div>';
    }
    return '<div class="field"><label for="vdAddDemandPick">选择需求 <em class="req">*</em></label>'
      + '<select class="input" id="vdAddDemandPick" data-add-demand>'
      + demands.map(function(d){
        var n = demandLinkedCount(d.id);
        return '<option value="' + esc(d.id) + '"' + (d.id === state.demandId ? " selected" : "") + '>'
          + esc(d.title) + '（' + (n ? "已挂 " + n + " 项" : "未拆解") + '）</option>';
      }).join("") + '</select>'
      + '<span class="hint">只列出本版本内尚未完成的需求；拆解后草稿要在需求详情里勾选才会创建。</span></div>'
      + '<p class="vd-add-note">拆解会打开需求详情并自动生成草稿：标题、优先级、处理人、依赖可逐条改，可逐条勾选创建。</p>';
  }
  function pane2HTML(){
    return '<div class="vd-add-prefill"><b>将新建到</b>'
      + '<span>' + esc(reqNameById(reqId) || "当前项目") + ' · ' + esc(vName) + '</span>'
      + '<i>状态默认「未开始」；负责人、估时、日期在表单里填。</i></div>'
      + '<p class="vd-add-note">表单会预选本版本，保存后立即出现在工作项列表；不挂需求也不影响以后补挂。</p>';
  }
  function pane3HTML(){
    if(state.optionsError){
      return '<div class="vd-add-empty">' + esc(state.optionsError) + ''
        + ' <button class="btn sm" type="button" data-add-reload>重试</button></div>';
    }
    if(!state.options) return '<div class="vd-add-empty">工作项加载中…</div>';
    /* 集级版本的候选工作项跨覆盖项目：行内标项目，避免同名版本/工作项混淆 */
    var projectSeen = {};
    state.options.forEach(function(t){ if(t.reqId) projectSeen[t.reqId] = 1; });
    var multiProject = Object.keys(projectSeen).length > 1;
    var sources = openSources();
    if(!sources.length){
      return '<div class="vd-add-empty">没有可关联的未完成工作项；可以选择「② 直接新建工作项」。</div>';
    }
    var list = openTasks();
    var unbound = state.sourceId === UNBOUND_SOURCE;
    return '<div class="field"><label for="vdAddSourcePick">选择工作项来源 <em class="req">*</em></label>'
      + '<select class="input" id="vdAddSourcePick" data-add-source>'
      + sources.map(function(s){
        return '<option value="' + esc(s.id) + '"' + (s.id === state.sourceId ? " selected" : "") + '>'
          + esc(s.name) + '（未完成 ' + s.count + ' 项）</option>';
      }).join("") + '</select>'
      + '<span class="hint">' + (unbound ? "这些工作项还没有版本，带入后只关联本版本。" : "只带入未完成工作项；只新增本版本关联，原版本关联保留。") + '</span></div>'
      + (list.length
        ? '<div class="vd-pick-head"><span>选择未完成工作项</span>'
          + '<button class="lnk" type="button" data-add-all>' + (pickedIds().length === list.length ? "全不选" : "全选") + '</button></div>'
          + '<div class="vd-pick-list">' + list.map(function(t){
            var others = taskVersionIds(t).filter(function(vid){ return vid !== state.sourceId && vid !== versionId; })
              .map(function(vid){ var hit = st.versions.filter(function(x){ return x.id === vid; })[0]; return hit ? hit.name : ""; })
              .filter(Boolean);
            return '<label class="vd-pick-row"><input type="checkbox" data-add-task="' + esc(t.id) + '"'
              + (state.picked[t.id] ? " checked" : "") + '>'
              + '<span class="tx"><b>' + esc(t.title) + '</b><i>' + esc((multiProject ? taskProjectName(t) + " · " : "") + (t.owner || "未指派") + " · " + (colName(t.boardColumn) || "未开始")
                + (others.length ? " · 也关联 " + others.join("、") : "")) + '</i></span>'
              + (typeBadgeHTML(t.itemType) || "") + '</label>';
          }).join("") + '</div>'
        : '<div class="vd-add-empty">' + (unbound ? "当前没有未绑定版本的未完成工作项。" : "该版本没有可带入的未完成工作项。") + '</div>');
  }
  function sync(){
    layer.querySelectorAll("[data-add-way]").forEach(function(el){
      var on = el.getAttribute("data-add-way") === state.way;
      el.classList.toggle("is-on", on);
      el.setAttribute("aria-checked", on ? "true" : "false");
    });
    layer.querySelectorAll("[data-add-pane]").forEach(function(el){
      el.hidden = el.getAttribute("data-add-pane") !== state.way;
    });
    var p1 = layer.querySelector('[data-add-pane="1"]'), p2 = layer.querySelector('[data-add-pane="2"]'), p3 = layer.querySelector('[data-add-pane="3"]');
    if(!p1.hidden) p1.innerHTML = pane1HTML();
    if(!p2.hidden) p2.innerHTML = pane2HTML();
    if(!p3.hidden) p3.innerHTML = pane3HTML();
    var go = layer.querySelector("[data-add-go]"), n = pickedIds().length;
    if(state.way === "1"){
      go.textContent = "生成工作项";
      go.disabled = !state.demandId;
    }else if(state.way === "2"){
      go.textContent = "打开新建表单";
      go.disabled = false;
    }else{
      go.textContent = n ? "带入 " + n + " 个工作项" : "带入所选工作项";
      go.disabled = !n || !state.sourceId;
    }
  }
  function loadOptions(){
    state.options = null; state.optionsError = "";
    /* 集级版本覆盖多个项目：候选工作项按覆盖项目取，才能把其他项目的工作项带入本版本 */
    API.getAllPages("/api/versions/task-options", { reqId:reqId, projectIds: coverageIds(reqId) }).then(function(rows){
      if(seq !== addDrawerSeq || !layer.isConnected) return;
      state.options = rows || [];
      var sources = openSources();
      if(sources.length){ state.sourceId = sources[0].id; }
      sync();
    }).catch(function(ex){
      if(seq !== addDrawerSeq || !layer.isConnected) return;
      state.optionsError = ex.message || "工作项加载失败";
      sync();
    });
  }
  function saveBind(){
    var ids = pickedIds();
    if(!ids.length || !state.sourceId) return;
    if(!state.options) return;
    var currentIds = state.options.filter(function(t){ return taskVersionIds(t).indexOf(versionId) !== -1; })
      .map(function(t){ return t.id; });
    var union = currentIds.slice();
    ids.forEach(function(id){ if(union.indexOf(id) === -1) union.push(id); });
    var src = openSources().filter(function(s){ return s.id === state.sourceId; })[0];
    var unbound = state.sourceId === UNBOUND_SOURCE;
    var v = st.version || {};
    var go = layer.querySelector("[data-add-go]");
    go.disabled = true;
    API.put("/api/versions/" + encodeURIComponent(versionId), {
      reqId: reqId,
      name: v.name || vName,
      description: v.description || null,
      /* 整单覆盖语义：开始日期必须回传，否则保存关联会清掉它 */
      startDate: v.startDate || null,
      targetDate: v.targetDate || null,
      status: v.status === "active" ? "active" : "planned",
      revision: v.revision,
      taskIds: union,
      taskChangeReason: unbound
        ? "从未绑定版本的工作项中带入 " + ids.length + " 项"
        : "从版本「" + ((src && src.name) || state.sourceId) + "」带入 " + ids.length + " 个工作项"
    }).then(function(){
      addDrawerSeq++;
      UI.closeModal(layer);
      toast(unbound
        ? "已带入 " + ids.length + " 个未绑定版本的工作项"
        : "已从「" + ((src && src.name) || "其他版本") + "」带入 " + ids.length + " 个工作项", "fs");
      reload();
    }).catch(function(ex){
      go.disabled = false;
      toast(ex.message || "带入失败", "bad");
    });
  }
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-add-x]")){ UI.closeModal(layer); return; }
    var way = e.target.closest("[data-add-way]");
    if(way){ state.way = way.getAttribute("data-add-way"); sync(); var f = layer.querySelector(".vd-add-pane:not([hidden]) select"); if(f) try{ f.focus(); }catch(ex){ /* noop */ } return; }
    if(e.target.closest("[data-add-all]")){
      var list = openTasks();
      var all = pickedIds().length === list.length;
      list.forEach(function(t){ state.picked[t.id] = !all; });
      sync();
      return;
    }
    if(e.target.closest("[data-add-reload]")){ loadOptions(); return; }
    var go = e.target.closest("[data-add-go]");
    if(!go || go.disabled) return;
    if(state.way === "1"){
      if(!state.demandId){ toast("请选择要拆解的需求", "warn"); return; }
      addDrawerSeq++;
      UI.closeModal(layer);
      var demandId = state.demandId;
      loadView("demands").then(function(m){
        if(m.openDemandSplitById) m.openDemandSplitById(demandId);
        else m.openDemandDetailById(demandId);
      }).catch(function(ex){ toast(ex.message || "打开需求拆解失败", "bad"); });
      return;
    }
    if(state.way === "2"){
      addDrawerSeq++;
      UI.closeModal(layer);
      openTaskDrawer("backlog", null, {
        reqId: reqId,
        versionIds: [versionId],
        onClose: function(){ reload(); }
      });
      return;
    }
    saveBind();
  });
  layer.addEventListener("change", function(e){
    if(e.target.matches("[data-add-demand]")){ state.demandId = e.target.value; sync(); return; }
    if(e.target.matches("[data-add-source]")){ state.sourceId = e.target.value; state.picked = {}; sync(); return; }
    var cb = e.target.closest("[data-add-task]");
    if(cb){ state.picked[cb.getAttribute("data-add-task")] = cb.checked; sync(); }
  });
  layer.addEventListener("keydown", function(e){
    if(e.key !== "Enter" && e.key !== " ") return;
    var way = e.target.closest("[data-add-way]");
    if(way && way === e.target){ e.preventDefault(); state.way = way.getAttribute("data-add-way"); sync(); }
  });
  sync();
  loadOptions();
}
/* 添加需求两种方式：从需求池挑（推荐）/ 新建。
   需求池按状态分流，走各自接口、单条事务互不影响：
     已通过未排期 → 直接排期（/plan）；
     已排到其他版本 → 加入即调期（/version，原因必填，保留计划日期）；
     待评审 → 列入版本候选（/candidate，只记意向版本，不改状态、不计入版本范围）。 */
var addDemandSeq = 0;
function openAddDemand(){
  if(!addGuard()) return;
  dismissToasts();
  var seq = ++addDemandSeq;
  var reqId = st.reqId, versionId = st.id, vName = versionName();
  var me = rt.currentUser || {};
  /* 排期只允许空间主/管理员/项目负责人（后端同口径），没权限时不放「从需求池添加」，
     否则选完提交必然 403；新建需求不受影响，评审通过后由负责人排期 */
  var canArrange = canManageProject(reqId);
  var state = {
    way: canArrange ? "1" : "2", pri:"P1", q:"", rows:[], loading:true, error:"",
    picked:{}, saving:false, failText:"", replanReason:"", popEl:null
  };
  var layer = document.createElement("div");
  layer.className = "modal-layer side";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "vdAddDemandTitle");
  layer.innerHTML = '<div class="sheet vd-add-sheet">'
    + '<div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2 id="vdAddDemandTitle">添加需求</h2><div class="desc">到 ' + esc(vName) + '</div></div>'
    + '<button class="icon-btn sm" type="button" data-add-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">'
    + '<p class="vd-add-intro">' + (canArrange
      ? '需求回答「这次要做什么业务、做到什么程度算完成」。按需求是否已录入选一种方式：'
      : '需求回答「这次要做什么业务、做到什么程度算完成」。你没有排期权限，新建后需由项目负责人评审并排入本版本。') + '</p>'
    + '<div class="vd-ways" role="radiogroup" aria-label="添加需求方式">'
    + (canArrange
      ? '<div class="vd-way is-on" role="radio" tabindex="0" aria-checked="true" data-add-way="1">'
        + '<div class="vd-way-t">① 从需求池添加 <span class="tag tag-info">推荐</span></div>'
        + '<div class="vd-way-d">需求已经在池里：按状态选——已通过直接排期，已排到其他版本即调期，待评审的列入版本候选。</div></div>'
      : '')
    + '<div class="vd-way' + (canArrange ? "" : " is-on") + '" role="radio" tabindex="0" aria-checked="' + (canArrange ? "false" : "true") + '" data-add-way="2">'
    + '<div class="vd-way-t">' + (canArrange ? "② " : "") + '新建需求</div>'
    + '<div class="vd-way-d">需求还没录入：创建后进入待评审，通过并排期到本版本后才出现在需求列表。</div></div>'
    + '</div>'
    + (canArrange
      ? '<div class="vd-add-pane" data-add-pane="1">'
        + '<div class="field"><label for="vdAddPoolOpen">找需求</label>'
        + '<button class="input vd-add-trigger" id="vdAddPoolOpen" type="button" data-add-pool-open aria-haspopup="dialog">'
        + '<span data-add-trigger-text>点此选择需求（可多选）</span>' + icon("chevronRight", 14) + '</button>'
        + '<span class="hint">已通过的直接排期；已排到其他版本的加入即调期，需填原因；待评审的列入版本候选，评审通过并排期后才计入版本范围。</span></div>'
        + '<div class="vd-add-picked" data-picked-chips hidden></div>'
        + '<div class="field" data-replan-field hidden><label for="vdAddReplanReason">调期原因 <em class="req">*</em></label>'
        + '<textarea class="textarea" id="vdAddReplanReason" data-add-replan rows="2" maxlength="200" placeholder="例：与 1.2 版本同期上线，统一放到本版本"></textarea>'
        + '<span class="hint">所选需求里有已排到其他版本的，加入时按调期处理，原因会写进需求的流转记录。</span></div>'
        + '<div class="vd-add-empty" data-pool-fail hidden></div>'
        + '</div>'
      : '')
    + '<div class="vd-add-pane" data-add-pane="2"' + (canArrange ? " hidden" : "") + '>'
    + '<div class="field"><label for="vdAddDemandTitleInput">需求标题 <em class="req">*</em></label>'
    + '<input class="input" id="vdAddDemandTitleInput" data-add-title maxlength="80" placeholder="例：大促期间积分翻倍">'
    + '<span class="hint">一句话说清业务目标，例：大促期间积分翻倍。</span></div>'
    + '<div class="field"><label for="vdAddDemandDesc">需求描述</label>'
    + '<textarea class="textarea" id="vdAddDemandDesc" data-add-desc rows="3" maxlength="2000" placeholder="背景、涉及页面或接口、关键业务规则……"></textarea></div>'
    + '<div class="field"><label for="vdAddDemandAccept">验收标准 <em class="req">*</em></label>'
    + '<textarea class="textarea" id="vdAddDemandAccept" data-add-accept rows="3" maxlength="2000" placeholder="例：用户下单后 5 分钟内积分到账；超卖率为 0……"></textarea>'
    + '<span class="hint">验收标准是发布就绪检查与交付说明「能力清单」的来源。</span></div>'
    + '<div class="field"><label>优先级 <em class="req">*</em></label>'
    + '<div class="radio-cards vd-pri4" role="radiogroup" aria-label="需求优先级">'
    + [["P0", "紧急"], ["P1", "高"], ["P2", "中"], ["P3", "低"]].map(function(p){
      return '<button class="rc' + (state.pri === p[0] ? " on" : "") + '" type="button" role="radio"'
        + ' aria-checked="' + (state.pri === p[0]) + '" data-add-pri="' + p[0] + '">' + p[1] + '</button>';
    }).join("") + '</div></div>'
    + '<div class="field"><label for="vdAddDemandSource">提出人</label>'
    + '<input class="input" id="vdAddDemandSource" data-add-source-name maxlength="40" value="' + esc(me.displayName || me.username || "") + '">'
    + '<span class="hint">默认当前用户；可改成实际提出需求的人，写进需求的来源。</span></div>'
    + '</div>'
    + '</div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-add-x>取消</button>'
    + '<span style="flex:1"></span><button class="btn primary" type="button" data-add-go>加入 ' + esc(vName) + '</button></div>'
    + '</div>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){
    addDemandSeq++;
    if(state.popEl) UI.closeAllPops();
    setTimeout(function(){ layer.remove(); }, 200);
  };

  var PICK_GROUPS = [
    { key:"pass", label:"已通过 · 可直接排期" },
    { key:"plan", label:"已排期 · 加入即调期" },
    { key:"review", label:"待评审 · 列入版本候选" }
  ];
  function pickedList(){ return Object.keys(state.picked).map(function(id){ return state.picked[id]; }); }
  function versionLabelById(id){
    var hit = (st.versions || []).filter(function(v){ return v.id === id; })[0];
    return hit ? hit.name : id;
  }
  /* 只列能进本版本的三类：未排期的已通过、排到「别的」版本、尚未列为本版本候选的待评审 */
  function candidateRows(){
    return (state.rows || []).filter(function(d){
      if(d.status === "pass" && !d.versionId) return true;
      if(d.status === "plan" && d.versionId && d.versionId !== st.id) return true;
      if(d.status === "review" && d.candidateVersionId !== st.id) return true;
      return false;
    });
  }
  function pickMeta(d){
    var bits = [];
    var no = demandNoText(d.demandNo);
    if(no) bits.push(no);
    bits.push(priName(d.priority || "P2"));
    if(d.status === "plan" && d.versionId) bits.push("当前版本：" + (d.versionName || d.versionId));
    if(d.status === "review" && d.candidateVersionId && d.candidateVersionId !== st.id){
      bits.push("已候选：" + versionLabelById(d.candidateVersionId));
    }
    return bits.join(" · ");
  }
  function renderFail(){
    var box = layer.querySelector("[data-pool-fail]");
    if(!box) return;
    box.hidden = !state.failText;
    box.textContent = state.failText;
  }
  function renderPicked(){
    var box = layer.querySelector("[data-picked-chips]");
    var trig = layer.querySelector("[data-add-trigger-text]");
    var list = pickedList();
    if(trig) trig.textContent = list.length
      ? "已选 " + list.length + " 条，点击继续添加" : "点此选择需求（可多选）";
    if(box){
      box.hidden = !list.length;
      box.innerHTML = list.map(function(d){
        var kind = d.status === "plan" ? "加入即调期"
          : d.status === "review" ? "列入候选" : "直接排期";
        return '<span class="vd-picked-chip">'
          + '<span class="tx"><b>' + esc(d.title || "未命名需求") + '</b>'
          + '<i>' + esc(kind) + ' · ' + esc(priName(d.priority || "P2"))
          + (d.status === "plan" && d.versionId ? ' · 当前版本：' + esc(d.versionName || d.versionId) : "")
          + '</i></span>'
          + '<button class="vd-link-x" type="button" data-pick-x="' + esc(d.id) + '" aria-label="移出">' + icon("close", 12) + '</button>'
          + '</span>';
      }).join("");
    }
    var replan = layer.querySelector("[data-replan-field]");
    if(replan) replan.hidden = !list.some(function(d){ return d.status === "plan"; });
  }
  function renderPickResults(){
    var el = state.popEl;
    if(!el) return;
    var results = el.querySelector("[data-pick-results]");
    var countEl = el.querySelector("[data-pick-count]");
    var clearBtn = el.querySelector("[data-pick-clear]");
    if(!results) return;
    if(clearBtn) clearBtn.hidden = !pickedList().length;
    if(state.loading){
      if(countEl) countEl.textContent = "加载中…";
      results.innerHTML = '<div class="search-picker-empty">需求加载中…</div>';
      return;
    }
    if(state.error){
      if(countEl) countEl.textContent = "加载失败";
      results.innerHTML = '<div class="search-picker-error">' + esc(state.error)
        + ' <button class="link-btn" type="button" data-pick-retry>重试</button></div>';
      return;
    }
    var q = (state.q || "").toLowerCase();
    var rows = candidateRows().filter(function(d){
      if(!q) return true;
      return (d.title || "").toLowerCase().indexOf(q) !== -1
        || (d.description || "").toLowerCase().indexOf(q) !== -1
        || (d.source || "").toLowerCase().indexOf(q) !== -1;
    });
    var n = pickedList().length;
    if(countEl) countEl.textContent = "可选 " + rows.length + " 条" + (n ? " · 已选 " + n + " 条" : "");
    if(!rows.length){
      results.innerHTML = '<div class="search-picker-empty">'
        + (q ? "没有匹配「" + esc(state.q) + "」的需求。" : "本项目暂无可加入的需求（已通过、已排到其他版本、待评审）。")
        + ' 需求还没录入的话可以切到「② 新建需求」。'
        + ' <button class="link-btn" type="button" data-add-goto-new>去新建</button></div>';
      return;
    }
    results.innerHTML = PICK_GROUPS.map(function(g){
      var items = rows.filter(function(d){ return d.status === g.key; });
      if(!items.length) return "";
      return '<div class="search-picker-group">' + esc(g.label) + '（' + items.length + '）</div>'
        + items.map(function(d){
          var on = !!state.picked[d.id];
          return '<button type="button" class="search-picker-option' + (on ? " selected" : "") + '"'
            + ' data-pick-option="' + esc(d.id) + '" aria-pressed="' + on + '">'
            + '<span class="search-picker-option-main">'
            + '<span class="search-picker-option-title">' + esc(d.title || "未命名需求") + '</span>'
            + '<span class="search-picker-option-meta">' + esc(pickMeta(d)) + '</span></span>'
            + (on ? icon("check", 16) : "") + '</button>';
        }).join("");
    }).join("");
  }
  function sync(){
    layer.querySelectorAll("[data-add-way]").forEach(function(el){
      var on = el.getAttribute("data-add-way") === state.way;
      el.classList.toggle("is-on", on);
      el.setAttribute("aria-checked", on ? "true" : "false");
    });
    layer.querySelectorAll("[data-add-pane]").forEach(function(el){
      el.hidden = el.getAttribute("data-add-pane") !== state.way;
    });
    var go = layer.querySelector("[data-add-go]");
    if(!go) return;
    if(state.saving){
      go.disabled = true;
      go.textContent = state.way === "1" ? "正在加入…" : "正在创建…";
      return;
    }
    if(state.way === "1"){
      var n = pickedList().length;
      go.textContent = n ? "加入 " + vName + "（已选 " + n + "）" : "加入 " + vName;
      go.disabled = !n;
    }else{
      go.textContent = "创建需求";
      go.disabled = false;
    }
  }
  function togglePick(id){
    var row = (state.rows || []).filter(function(d){ return d.id === id; })[0];
    if(!row) return;
    if(state.picked[id]) delete state.picked[id];
    else state.picked[id] = row;
    renderPicked();
    renderPickResults();
    sync();
    /* 选项重画后按钮失焦，把焦点还给搜索框，键盘继续多选 */
    var input = state.popEl && state.popEl.querySelector("[data-pick-q]");
    if(input) input.focus();
  }
  function openPicker(){
    if(state.popEl){ UI.closeAllPops(); return; }
    var anchor = layer.querySelector("[data-add-pool-open]");
    if(!anchor) return;
    var el = document.createElement("div");
    el.className = "menu search-picker";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "选择需求");
    el.innerHTML = '<div class="search-picker-head">'
      + '<div class="search-picker-search">' + icon("search", 15)
      + '<input type="search" data-pick-q placeholder="搜索标题、描述或提出人" aria-label="搜索需求" autocomplete="off"'
      + ' value="' + esc(state.q) + '" /></div>'
      + '<div class="search-picker-tools"><span class="search-picker-count" data-pick-count role="status"></span>'
      + '<span style="flex:1"></span><button class="link-btn" type="button" data-pick-clear hidden>清空已选</button></div>'
      + '</div>'
      + '<div class="search-picker-results" data-pick-results></div>'
      + '<div class="search-picker-foot">点条目多选，再点取消；已排到其他版本的加入时按调期处理。</div>';
    state.popEl = el;
    UI.openPop(el, anchor, {
      align:"left",
      width: Math.max(320, Math.min(anchor.getBoundingClientRect().width || 460, window.innerWidth - 24)),
      sheet: true,
      onClose: function(){
        if(state.popEl === el) state.popEl = null;
        el.remove();
      }
    });
    el.addEventListener("input", function(e){
      if(!e.target.closest("[data-pick-q]")) return;
      state.q = e.target.value.trim();
      renderPickResults();
    });
    el.addEventListener("click", function(e){
      var opt = e.target.closest("[data-pick-option]");
      if(opt){ togglePick(opt.getAttribute("data-pick-option")); return; }
      if(e.target.closest("[data-pick-clear]")){
        state.picked = {};
        renderPicked();
        renderPickResults();
        sync();
        return;
      }
      if(e.target.closest("[data-pick-retry]")){ loadRows(); return; }
      if(e.target.closest("[data-add-goto-new]")){
        state.way = "2";
        UI.closeAllPops();
        sync();
      }
    });
    el.addEventListener("keydown", function(e){
      if(e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      var buttons = Array.prototype.slice.call(el.querySelectorAll(".search-picker-option"));
      if(!buttons.length) return;
      e.preventDefault();
      var index = buttons.indexOf(document.activeElement);
      var next = e.key === "ArrowDown" ? (index + 1) % buttons.length : (index <= 0 ? buttons.length - 1 : index - 1);
      buttons[next].focus();
    });
    renderPickResults();
    setTimeout(function(){
      var input = el.querySelector("[data-pick-q]");
      if(input) input.focus();
    }, 40);
  }
  function loadRows(){
    state.loading = true;
    state.error = "";
    renderPickResults();
    sync();
    /* 集级版本的需求池跨覆盖项目收集；无权查看的项目单独失败不影响其余 */
    var ids = coverageIds(reqId);
    Promise.all(ids.map(function(pid){
      return API.getAllPages("/api/demands", { reqId: pid }).catch(function(){ return []; });
    })).then(function(parts){
      if(seq !== addDemandSeq || !layer.isConnected) return;
      var byId = {};
      (parts || []).forEach(function(rows){
        (rows || []).forEach(function(d){ if(d && d.id && !byId[d.id]) byId[d.id] = d; });
      });
      state.loading = false;
      state.rows = Object.keys(byId).map(function(id){ return byId[id]; });
      renderPickResults();
      sync();
    }).catch(function(ex){
      if(seq !== addDemandSeq || !layer.isConnected) return;
      state.loading = false;
      state.error = ex.message || "需求加载失败";
      renderPickResults();
      sync();
    });
  }
  function submitPool(){
    var list = pickedList();
    if(!list.length) return;
    var needReason = list.some(function(d){ return d.status === "plan"; });
    var reason = (state.replanReason || "").trim();
    if(needReason && !reason){
      toast("所选需求里有已排到其他版本的，请填写调期原因", "warn");
      var ta = layer.querySelector("[data-add-replan]");
      if(ta) ta.focus();
      return;
    }
    state.saving = true;
    state.failText = "";
    renderFail();
    sync();
    var snap = list.slice();
    var ok = { plan:0, replan:0, candidate:0 };
    var fails = [];
    function next(i){
      if(i >= snap.length) return Promise.resolve();
      var d = snap[i];
      var url, body;
      if(d.status === "plan"){
        url = "/api/demands/" + encodeURIComponent(d.id) + "/version";
        body = { versionId: versionId, revision: d.revision, reason: reason };
      }else if(d.status === "pass"){
        url = "/api/demands/" + encodeURIComponent(d.id) + "/plan";
        body = { versionId: versionId, revision: d.revision };
      }else if(d.status === "review"){
        url = "/api/demands/" + encodeURIComponent(d.id) + "/candidate";
        body = { versionId: versionId, revision: d.revision };
      }else{
        fails.push((d.title || d.id) + "：当前状态不支持加入");
        return next(i + 1);
      }
      return API.post(url, body).then(function(){
        if(d.status === "plan") ok.replan++;
        else if(d.status === "review") ok.candidate++;
        else ok.plan++;
        delete state.picked[d.id];
        renderPicked();
        return next(i + 1);
      }).catch(function(ex){
        fails.push((d.title || d.id) + "：" + (ex.message || "加入失败"));
        return next(i + 1);
      });
    }
    next(0).then(function(){
      if(seq !== addDemandSeq) return;
      state.saving = false;
      var parts = [];
      if(ok.plan) parts.push("排期 " + ok.plan);
      if(ok.replan) parts.push("调期 " + ok.replan);
      if(ok.candidate) parts.push("列入候选 " + ok.candidate);
      if(!fails.length){
        addDemandSeq++;
        UI.closeModal(layer);
        toast("已加入 " + (ok.plan + ok.replan + ok.candidate) + " 个需求到「" + vName + "」" + (parts.length ? "（" + parts.join("、") + "）" : ""), "fs");
        reload();
        return;
      }
      state.failText = (parts.length ? "已加入 " + parts.join("、") + "；" : "")
        + "以下 " + fails.length + " 个未能加入：" + fails.slice(0, 3).join("；")
        + (fails.length > 3 ? " 等" : "");
      renderFail();
      renderPicked();
      sync();
      loadRows();
    });
  }
  function submitNew(){
    var title = layer.querySelector("[data-add-title]").value.trim();
    var accept = layer.querySelector("[data-add-accept]").value.trim();
    if(!title){ toast("请填写需求标题", "warn"); layer.querySelector("[data-add-title]").focus(); return; }
    if(!accept){ toast("请填写验收标准", "warn"); layer.querySelector("[data-add-accept]").focus(); return; }
    var desc = layer.querySelector("[data-add-desc]").value.trim();
    var source = layer.querySelector("[data-add-source-name]").value.trim();
    state.saving = true;
    sync();
    API.post("/api/demands", {
      reqId: reqId,
      title: title,
      description: desc || null,
      acceptText: accept,
      priority: state.pri,
      source: source || null,
      itemKind: "新功能"
    }).then(function(created){
      if(seq !== addDemandSeq) return;
      if(!created || !created.id){
        addDemandSeq++;
        UI.closeModal(layer);
        toast("需求已创建", "fs");
        reload();
        return;
      }
      /* 本页新建的需求默认记住版本意向：评审通过后直接进候选，不用再回需求池排一次 */
      return API.post("/api/demands/" + encodeURIComponent(created.id) + "/candidate", {
        versionId: versionId,
        revision: created.revision
      }).then(function(){ return true; }).catch(function(){ return false; }).then(function(onCandidate){
        if(seq !== addDemandSeq) return;
        addDemandSeq++;
        UI.closeModal(layer);
        toast(onCandidate
          ? "已提交评审，并列入「" + vName + "」候选；评审通过并排期后进入需求列表"
          : "已提交评审「" + title + "」；通过并排期到「" + vName + "」后会出现在需求列表", "fs");
        reload();
        loadView("demands").then(function(m){ m.openDemandDetailById(created.id); })
          .catch(function(){ /* 详情打不开不影响创建结果 */ });
      });
    }).catch(function(ex){
      if(seq !== addDemandSeq) return;
      state.saving = false;
      sync();
      toast(ex.message || "创建需求失败", "bad");
    });
  }
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-add-x]")){ addDemandSeq++; UI.closeModal(layer); return; }
    var way = e.target.closest("[data-add-way]");
    if(way){
      state.way = way.getAttribute("data-add-way");
      if(state.popEl) UI.closeAllPops();
      sync();
      return;
    }
    var priBtn = e.target.closest("[data-add-pri]");
    if(priBtn){
      state.pri = priBtn.getAttribute("data-add-pri");
      layer.querySelectorAll("[data-add-pri]").forEach(function(b){
        var on = b.getAttribute("data-add-pri") === state.pri;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
      });
      return;
    }
    if(e.target.closest("[data-add-pool-open]")){ openPicker(); return; }
    var seat = e.target.closest("[data-pick-x]");
    if(seat){
      delete state.picked[seat.getAttribute("data-pick-x")];
      renderPicked();
      renderPickResults();
      sync();
      return;
    }
    if(e.target.closest("[data-add-goto-new]")){ state.way = "2"; sync(); return; }
    var go = e.target.closest("[data-add-go]");
    if(!go || go.disabled || state.saving) return;
    if(state.way === "1") submitPool(); else submitNew();
  });
  layer.addEventListener("input", function(e){
    if(e.target.matches("[data-add-replan]")) state.replanReason = e.target.value;
  });
  layer.addEventListener("keydown", function(e){
    if(e.key !== "Enter" && e.key !== " ") return;
    var way = e.target.closest("[data-add-way]");
    if(way && way === e.target){
      e.preventDefault();
      state.way = way.getAttribute("data-add-way");
      sync();
    }
  });
  sync();
  if(canArrange) loadRows();
  UI.openModal(layer, canArrange ? "[data-add-pool-open]" : "[data-add-title]");
}
function jumpBoard(){
  /* 与版本卡下钻同一口径：清掉旧筛选，按当前项目 + 该版本过滤，已完成列放到全部历史。
     看板有的筛选（关键词 / 模块 / 负责人 / 类型）一并带过去，没有的（分支 / 需求 / 计时窗口 / 状态）如实说明 */
  var f = st.filters, carried = [], left = [];
  state.q = f.q || ""; state.owners = []; state.pris = []; state.cats = []; state.tags = []; state.types = [];
  if(f.q){ carried.push("关键词"); }
  if(f.owner && f.owner !== NONE){ state.owners = [f.owner]; carried.push("负责人"); }
  if(f.cat && f.cat !== NONE){ state.cats = [f.cat]; carried.push("分类"); }
  if(f.type){ state.types = [f.type]; carried.push("类型"); }
  if(f.branch) left.push("分支");
  if(f.demand) left.push("需求");
  if(f.stage) left.push("计时窗口");
  if(f.status) left.push("状态");
  if(f.owner === NONE) left.push("未指派");
  if(f.cat === NONE) left.push("未分类");
  state.versions = [st.id]; state.columns = []; state.completion = ""; state.due = null;
  state.focus = false; state.blocked = false; state.doneScope = "all";
  state.reqs = [st.reqId]; state.reqSets = []; state.reqAll = false;
  if(searchInput) searchInput.value = state.q;
  if(searchWrap) searchWrap.classList.toggle("has", !!state.q);
  showView("board");
  reloadFilteredViews();
  toast("已按版本筛选看板：" + versionName()
    + (carried.length ? "，并带上" + carried.join(" / ") : "")
    + (left.length ? "；看板没有" + left.join(" / ") + "筛选，未带过去" : ""));
}
function ensureTabSide(tab){
  /* 页签懒加载的公共口径：setTab 与 refreshFromHash（前进/后退、外链换页签）都必须补取，
     否则 hash 切进来的页签永远等不到数据 */
  if(tab === "test") ensureSide("test");
  if(tab === "demands") ensureSide("coverage");
  if(tab === "docs"){ ensureSide("docs"); ensureSide("docPick"); }
  if(tab === "home") ensureSide("comments");
}
function setTab(key){
  if(TAB_KEYS.indexOf(key) === -1 || key === st.tab) return;
  st.tab = key;
  syncRoute(true);
  /* 测试页签是懒加载：直接切进来时立即补取，不让用户看空骨架等空闲回调；
     版本文档与手动挂载候选只在进文档页签时取；评论在概览底部，回概览时补取 */
  ensureTabSide(key);
  renderAll();
  if(host) host.scrollTop = 0;
  var view = document.getElementById("view-version");
  if(view) view.scrollTop = 0;
  /* 助手面板是常驻浮层，页签切换不触发 ds:view-change，这里单独通知它换建议问法 */
  try{ window.dispatchEvent(new CustomEvent("ds:ai-context-change")); }catch(e){ /* 旧浏览器忽略 */ }
}
function drill(kind){
  var f = blankFilters();
  var ci = kind.indexOf(":");
  if(ci > 0){
    /* 关联实体下钻：cat / branch / demand / stage / owner 五种来源共用一条路径 */
    var k = kind.substring(0, ci), v = kind.substring(ci + 1);
    if(LINK_LABEL[k] === undefined) return;
    f[k] = v;
    f.sort = "actual";
  }
  else if(kind === "done") f.status = "done";
  else if(kind === "moving") f.status = "moving";
  else if(kind === "idle") f.status = "idle";
  else if(kind === "open") f.status = "open";
  else if(kind === "over") f.status = "over";
  else if(kind === "logged") f.sort = "actual";
  else if(kind === "deviation"){ f.status = "done"; f.sort = "estimate"; }
  else if(kind === "ontime"){ f.status = "done"; f.sort = "due"; }
  else if(kind === "avg"){ f.status = "done"; f.sort = "actual"; }
  st.filters = f;
  st.tab = "scope";
  syncRoute(true);
  renderAll();
  var view = document.getElementById("view-version");
  if(view) view.scrollTop = 0;
}
function applyFilters(){
  syncRoute(false);
  renderAll();
}
function exportRecord(record){
  loadView("phase").then(function(m){
    if(m.exportReleaseRecordCSV) m.exportReleaseRecordCSV(record);
  }).catch(function(){ toast("导出模块加载失败", "bad"); });
}

function wire(){
  if(wired || !host) return;
  wired = true;
  /* 用例新建 / 删除后只刷新需求页签的覆盖列，不动其他页签与筛选 */
  window.addEventListener("ds:cases-changed", function(){
    if(activeView !== "version" || !st.id || st.tab !== "demands" || extra.coverage.loading) return;
    extra.coverage.rows = null;
    fetchSide("coverage", st.seq, sideCoverageReq);
  });
  host.addEventListener("click", function(e){
    if(e.target.closest("[data-vd-back]")){ backToVersions(); return; }
    if(e.target.closest("[data-vd-refresh]")){ reload(); return; }
    if(e.target.closest("[data-vd-copy-link]")){ copyDeepLink(deepLinkBase() + routeHash(), "已复制版本链接"); return; }
    /* 页头「问沙漏」与其他页面一致：打开右下角浮层，不再停靠版本页右栏 */
    if(e.target.closest("[data-ai-open]")){
      if(!readAiPref()) return;
      openVersionAssistant("");
      e.stopPropagation();
      return;
    }
    var stageModeBtn = e.target.closest("[data-stage-mode]");
    if(stageModeBtn){ stageMode = stageModeBtn.getAttribute("data-stage-mode"); repaintStagePanel(); return; }
    var stageHit = e.target.closest("[data-stage-drill]");
    if(stageHit){ openVersionStageDrill(stageHit); return; }
    var moreBtn = e.target.closest("[data-vd-more]");
    if(moreBtn){
      var menu = host.querySelector(".vd-more-menu");
      if(menu){
        menu.hidden = !menu.hidden;
        moreBtn.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
      }
      return;
    }
    if(e.target.closest("[data-vd-desc-toggle]")){
      var desc = host.querySelector("[data-vd-desc]");
      if(desc){
        desc.classList.toggle("open");
        syncDescToggle();
      }
      return;
    }
    var pick = e.target.closest("[data-vd-pick]");
    if(pick){ openVersionDetail(pick.getAttribute("data-vd-pick-req"), pick.getAttribute("data-vd-pick")); return; }
    /* 评论区的局部交互：筛选、发送、回复、解决、编辑、删除都只重画列表或就地更新，
       不整页重画，避免输入中的草稿被冲掉 */
    var cf = e.target.closest("[data-vd-cmt-filter]");
    if(cf){
      var fk = cf.getAttribute("data-vd-cmt-filter");
      if(fk !== st.cmtFilter){ st.cmtFilter = fk; st.cmtEditing = ""; paintCmtList(); }
      return;
    }
    var cmtAttach = e.target.closest("[data-vd-cmt-attach]");
    if(cmtAttach){
      var cmtFileInput = host.querySelector("#vdCmtFile");
      if(cmtFileInput) cmtFileInput.click();
      return;
    }
    var cmtRm = e.target.closest("[data-vd-cmt-rm]");
    if(cmtRm){ removeCmtFile(num(cmtRm.getAttribute("data-vd-cmt-rm"))); return; }
    var cmtPendingPv = e.target.closest("[data-vd-cmt-prev]");
    if(cmtPendingPv){
      var pendingFile = (st.cmtFiles || [])[num(cmtPendingPv.getAttribute("data-vd-cmt-prev"))];
      if(pendingFile) openAttPreview({ file:pendingFile });
      return;
    }
    var cmtAttPv = e.target.closest("[data-vd-att-prev]");
    if(cmtAttPv){
      var attPv = cmtFindAtt(cmtAttPv.getAttribute("data-vd-att-prev"));
      if(attPv) openAttPreview({ attachment:attPv });
      return;
    }
    var cmtAttSheet = e.target.closest("[data-vd-att-sheet]");
    if(cmtAttSheet){
      var attSheet = cmtFindAtt(cmtAttSheet.getAttribute("data-vd-att-sheet"));
      if(attSheet) openAttachment(attSheet);
      return;
    }
    var cmtSend = e.target.closest("[data-vd-cmt-send]");
    if(cmtSend){
      var cmtInput = host.querySelector("#vdCmtInput");
      postComment(cmtInput ? cmtInput.value : "", cmtSend);
      return;
    }
    if(e.target.closest("[data-vd-cmt-reply-clear]")){ st.cmtReply = null; syncCmtComposer(); return; }
    var cmtMenuBtn = e.target.closest("[data-vd-cmt-menu]");
    if(cmtMenuBtn){
      var cmtWrap = cmtMenuBtn.closest(".rrdc-more-wrap");
      var cmtMenu = cmtWrap && cmtWrap.querySelector(".rrdc-cmenu");
      if(cmtMenu){
        cmtMenu.hidden = !cmtMenu.hidden;
        cmtMenuBtn.setAttribute("aria-expanded", cmtMenu.hidden ? "false" : "true");
      }
      return;
    }
    var cmtEdit = e.target.closest("[data-vd-cmt-edit]");
    if(cmtEdit){ startCommentEdit(cmtEdit.getAttribute("data-vd-cmt-edit")); return; }
    if(e.target.closest("[data-vd-cmt-edit-cancel]")){ st.cmtEditing = ""; paintCmtList(); return; }
    var cmtSave = e.target.closest("[data-vd-cmt-edit-save]");
    if(cmtSave){ saveCommentEdit(cmtSave.getAttribute("data-vd-cmt-edit-save"), cmtSave); return; }
    var cmtReply = e.target.closest("[data-vd-cmt-reply]");
    if(cmtReply){
      startCommentReply(cmtReply.getAttribute("data-vd-cmt-reply"), cmtReply.getAttribute("data-vd-cmt-reply-user"));
      return;
    }
    var cmtResolve = e.target.closest("[data-vd-cmt-resolve]");
    if(cmtResolve){
      resolveComment(cmtResolve.getAttribute("data-vd-cmt-resolve"),
        cmtResolve.getAttribute("data-resolved") !== "1", cmtResolve);
      return;
    }
    var cmtDel = e.target.closest("[data-vd-cmt-del]");
    if(cmtDel){ deleteComment(cmtDel.getAttribute("data-vd-cmt-del")); return; }
    if(e.target.closest("[data-vd-cmt-loadmore]")){ loadComments(true); return; }
    if(e.target.closest("[data-vd-cmt-retry]")){ extra.comments.error = ""; loadComments(false); return; }
    var aiInlineHit = e.target.closest("[data-vd-ai-inline]");
    if(aiInlineHit){
      if(!readAiPref()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
      openAiInline(aiInlineHit.getAttribute("data-vd-ai-inline"));
      return;
    }
    if(e.target.closest("[data-vd-ai-inline-close]") || e.target.closest("[data-vd-ai-inline-cancel]")){
      closeAiInline();
      return;
    }
    var aiSay = e.target.closest("[data-vd-ai-say]");
    if(aiSay){ sayAiInline(aiSay.getAttribute("data-vd-ai-say")); return; }
    if(e.target.closest("[data-vd-ai-inline-send]")){
      var nlEl = host.querySelector("[data-vd-ai-inline-nl]");
      sayAiInline(nlEl ? nlEl.value : "");
      return;
    }
    if(e.target.closest("[data-vd-ai-inline-preview]")){ previewAiInline(); return; }
    if(e.target.closest("[data-vd-ai-inline-apply]")){ applyAiInline(); return; }
    var aiCases = e.target.closest("[data-vd-ai-cases]");
    if(aiCases){
      e.preventDefault();
      toggleAiCases(aiCases.getAttribute("data-vd-ai-cases"));
      return;
    }
    if(e.target.closest("[data-vd-ai-undo]")){ undoAiInline(); return; }
    var aiGoto = e.target.closest("[data-vd-ai-goto]");
    if(aiGoto){
      var gotoKind = aiGoto.getAttribute("data-vd-ai-goto");
      /* 成组跳转只带第一条：需求有成组详情，工作项与测试直接回各自页签看全量 */
      var firstId = aiInline && aiInline.done && aiInline.done.rows && aiInline.done.rows[0]
        ? aiInline.done.rows[0].id : "";
      if(gotoKind === "attachTasks"){ setTab("scope"); }
      else if(gotoKind === "attachCases"){ setTab("test"); }
      else if(gotoKind === "attachDocs"){ setTab("docs"); }
      else if(firstId){ openDemand(firstId); }
      return;
    }
    var aiQuick = e.target.closest("[data-vd-ai-quick]");
    if(aiQuick){
      if(!readAiPref()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
      /* 回答还在流式输出时再点入口：说明原因，别静默吞掉这次点击 */
      openVersionAssistant(aiQuick.getAttribute("data-vd-ai-quick"), { send:true }, true);
      return;
    }
    var relAi = e.target.closest("[data-vd-rel-ai]");
    if(relAi){
      if(!readAiPref()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
      openVersionAssistant(releaseInsightPrompt(relAi.getAttribute("data-vd-rel-ai")), { send:true }, true);
      return;
    }
    var sideMore = e.target.closest("[data-vd-side-more]");
    if(sideMore){ loadMoreSide(sideMore.getAttribute("data-vd-side-more")); return; }
    if(e.target.closest("[data-vd-recheck]")){
      if(!st.id) return;
      extra.check.rows = null;
      extra.check.error = "";
      if(st.tab === "releases" || st.tab === "home") renderAll();
      fetchSide("check", st.seq, function(){
        return API.get("/api/versions/" + encodeURIComponent(st.id) + "/release-check");
      });
      return;
    }
    if(e.target.closest("[data-vd-health]")){ openChainHealth(); return; }
    var tab = e.target.closest("[data-vd-tab]");
    if(tab){ setTab(tab.dataset.vdTab); return; }
    var hoursBtn = e.target.closest("[data-vd-hours]");
    if(hoursBtn){ openHoursSheet(hoursBtn.getAttribute("data-vd-hours")); return; }
    var drillEl = e.target.closest("[data-vd-drill]");
    if(drillEl){ drill(drillEl.dataset.vdDrill); return; }
    /* 联动入口要先于行级判断：漏斗按钮就长在需求行 / 工作项行里面 */
    var link = e.target.closest("[data-vd-link]");
    if(link){ drill(link.getAttribute("data-vd-link")); return; }
    var unlink = e.target.closest("[data-vd-unlink]");
    if(unlink){
      var meta = LINK_META[unlink.getAttribute("data-vd-unlink")];
      if(meta){ st.filters[meta.field] = ""; applyFilters(); }
      return;
    }
    /* 版本关注：个人关系，不进入相关人员名单；有变化时与相关人合并去重后通知 */
    if(e.target.closest("[data-vd-watch]")){ toggleWatch(); return; }
    /* 版本提醒走通用对象提醒：版本作为目标注册在服务端，收件人受项目可见性约束 */
    if(e.target.closest("[data-vd-remind]")){
      if(!st.id){ toast("版本还没加载完，请稍后重试", "warn"); return; }
      openReminderModal({ objectType: "version", objectId: st.id, objectTitle: versionName(),
        dueDate: (st.version && st.version.targetDate) || (st.stat && st.stat.targetDate) || null });
      return;
    }
    var vdCmtRemind = e.target.closest("[data-vd-cmt-remind]");
    if(vdCmtRemind){
      if(!st.id){ toast("版本还没加载完，请稍后重试", "warn"); return; }
      var vdRemItem = vdCmtRemind.closest(".reqdoc-comment-item");
      var vdRemBody = vdRemItem && vdRemItem.querySelector(".reqdoc-comment-body");
      var vdRemQuote = vdRemBody ? String(vdRemBody.textContent || "").replace(/[\s\u00a0\u3000]+/g, " ").trim().slice(0, 500) : "";
      openReminderModal({ objectType: "version", objectId: st.id, objectTitle: versionName(),
        dueDate: (st.version && st.version.targetDate) || (st.stat && st.stat.targetDate) || null,
        anchor: { kind: "comment", ref: vdCmtRemind.getAttribute("data-vd-cmt-remind"), label: "版本评论", quote: vdRemQuote } });
      return;
    }
    var tool = e.target.closest("[data-vd-tool]");
    if(tool){ runTool(tool.dataset.vdTool); return; }
    if(e.target.closest("[data-vd-delivery]")){ openDelivery(); return; }
    if(e.target.closest("[data-vd-members]")){ openMembersSheet(); return; }
    var planChip = e.target.closest("[data-vd-plan-chip]");
    if(planChip){ st.planChip = planChip.getAttribute("data-vd-plan-chip"); renderAll(); return; }
    var relChip = e.target.closest("[data-vd-rel-chip]");
    if(relChip){ st.relChip = relChip.getAttribute("data-vd-rel-chip"); renderAll(); return; }
    var recPlan = e.target.closest("[data-vd-record-plan]");
    if(recPlan){ openRecordPage(recPlan.getAttribute("data-vd-record-plan")); return; }
    var completePlan = e.target.closest("[data-vd-plan-complete]");
    if(completePlan){ completePlanFromFacts(completePlan.getAttribute("data-vd-plan-complete")); return; }
    var cancelPlan = e.target.closest("[data-vd-plan-cancel]");
    if(cancelPlan){ cancelPlanFromVersion(cancelPlan.getAttribute("data-vd-plan-cancel")); return; }
    if(e.target.closest("[data-vd-all-plans]")){
      /* 带上版本，目标页只列覆盖该版本的计划；不带参数会丢掉用户刚从哪来的上下文 */
      var plansHash = "#/release?versionId=" + encodeURIComponent(st.id)
        + (st.reqId ? "&reqId=" + encodeURIComponent(st.reqId) : "")
        + "&versionName=" + encodeURIComponent(versionName())
        + "&time=all"
        + (st.from ? "&from=" + encodeURIComponent(st.from) : "")
        + (st.setId ? "&set=" + encodeURIComponent(st.setId) : "");
      try{ history.pushState(null, "", plansHash); }
      catch(err){ window.location.hash = plansHash; }
      showView("release");
      return;
    }
    if(e.target.closest("[data-vd-new-plan]")){ openPlanWizard(); return; }
    if(e.target.closest("[data-vd-goto-demands]")){ openDemandPool(); return; }
    if(e.target.closest("[data-vd-add-items]")){ openAddItems(); return; }
    if(e.target.closest("[data-vd-add-demand]")){ openAddDemand(); return; }
    var nextToggle = e.target.closest("[data-vd-next-toggle]");
    if(nextToggle){
      var nextPanel = nextToggle.closest(".vd-next-panel");
      if(nextPanel){
        nextToggle.textContent = nextPanel.classList.toggle("is-collapsed") ? "全部展开" : "全部收起";
      }
      return;
    }
    if(e.target.closest("[data-vd-branches]")){ openVersionBranches(); return; }
    if(e.target.closest("[data-vd-board]")){ jumpBoard(); return; }
    if(e.target.closest("[data-vd-filter-reset]")){
      st.filters = blankFilters();
      syncRoute(false);
      renderAll();
      return;
    }
    if(e.target.closest("[data-vd-sortdir]")){
      st.filters.sortDir = vdSortDir(st.filters) === "desc" ? "asc" : "desc";
      applyFilters();
      return;
    }
    if(e.target.closest("[data-vd-project]")){
      showProjectCockpit(st.reqId);
      return;
    }
    var br = e.target.closest("[data-vd-branch]");
    if(br){ openBranchById(br.getAttribute("data-vd-branch")); return; }
    var ms = e.target.closest("[data-vd-milestone]");
    if(ms){
      var hit = st.milestones.filter(function(m){ return m.id === ms.getAttribute("data-vd-milestone"); })[0];
      if(hit) openMilestoneDetail(hit, { canWrite: writable(), onChanged: reload });
      return;
    }
    var fill = e.target.closest("[data-vd-backfill]");
    if(fill){ backfillDemandTasks(fill.getAttribute("data-vd-backfill")); return; }
    var unc = e.target.closest("[data-vd-uncandidate]");
    if(unc){ removeCandidate(unc.getAttribute("data-vd-uncandidate"), unc); return; }
    if(e.target.closest("[data-vd-test-submit]")){ openTestSubmit(); return; }
    if(e.target.closest("[data-vd-test-newversion]")){ openNewVersionForTest(); return; }
    if(e.target.closest("[data-vd-test-inbox]")){ openMyTestMessages(); return; }
    if(e.target.closest("[data-vd-test-plans]")){ openTestPlans(); return; }
    if(e.target.closest("[data-vd-test-plans-done]")){ completeVersionPlans(); return; }
    if(e.target.closest("[data-vd-test-orch-create]")){ createVersionPlans(null, true); return; }
    var orchFill = e.target.closest("[data-vd-test-orch-fill]");
    if(orchFill){ fillPlanVersionCases(orchFill.getAttribute("data-vd-test-orch-fill")); return; }
    var orchOne = e.target.closest("[data-vd-test-orch-one]");
    if(orchOne){ createVersionPlans(orchOne.getAttribute("data-vd-test-orch-one")); return; }
    var orchOpen = e.target.closest("[data-vd-test-orch-open]");
    if(orchOpen){ openTestPlan(orchOpen.getAttribute("data-vd-test-orch-open")); return; }
    var testPlan = e.target.closest("[data-vd-test-plan]");
    if(testPlan){ openTestPlan(testPlan.getAttribute("data-vd-test-plan")); return; }
    var testImport = e.target.closest("[data-vd-test-import]");
    if(testImport){ openVersionCases(testImport.getAttribute("data-vd-test-import")); return; }
    var testBugImport = e.target.closest("[data-vd-test-import-bug]");
    if(testBugImport){
      openVersionBugImport(testBugImport.getAttribute("data-vd-test-import-bug"),
        testBugImport.getAttribute("data-vd-plan") || "");
      return;
    }
    var testFilter = e.target.closest("[data-vd-test-filter]");
    if(testFilter){ st.testFilter = testFilter.getAttribute("data-vd-test-filter"); renderAll(); return; }
    var testReceive = e.target.closest("[data-vd-test-receive]");
    if(testReceive){ receiveTestSubmission(testReceive.getAttribute("data-vd-test-receive"), testReceive); return; }
    var demG = e.target.closest("[data-vd-dem-gtoggle]");
    if(demG){
      var demGKey = "g:" + demG.getAttribute("data-vd-dem-gtoggle");
      demTable.collapsed[demGKey] = !demTable.collapsed[demGKey];
      paintDemandTables();
      return;
    }
    var demS = e.target.closest("[data-vd-dem-stoggle]");
    if(demS){
      var demSKey = "s:" + (demS.getAttribute("data-vd-dem-parent") || "") + "/" + demS.getAttribute("data-vd-dem-stoggle");
      demTable.collapsed[demSKey] = !demTable.collapsed[demSKey];
      paintDemandTables();
      return;
    }
    var wc = e.target.closest("[data-vd-writecase]");
    if(wc){
      var wcId = wc.getAttribute("data-vd-writecase");
      var wcDemand = (st.allDemands || []).filter(function(x){ return x.id === wcId; })[0]
        || (extra.demands.rows || []).filter(function(x){ return x.id === wcId; })[0] || null;
      var wcReq = (wcDemand && wcDemand.reqId) || wc.getAttribute("data-req") || "";
      if(!wcReq){ toast("需求未归属项目，无法写用例", "warn"); return; }
      import("./testcases.js").then(function(m){
        m.openCaseCreateForDemand(wcReq, wcDemand || { id: wcId, reqId: wcReq });
      }).catch(function(){ toast("打不开用例编辑，请到用例页新建", "warn"); });
      return;
    }
    if(e.target.closest("[data-vd-covtoggle]")){
      demTable.uncovered = !demTable.uncovered;
      var covChipEl = host.querySelector("[data-vd-covtoggle]");
      if(covChipEl) covChipEl.classList.toggle("on", demTable.uncovered);
      paintDemandTables();
      return;
    }
    if(e.target.closest("[data-vd-uncovered]")){
      demTable.uncovered = true;
      setTab("demands");
      return;
    }
    if(e.target.closest("[data-vd-defects]")){ openTestDefects(); return; }
    if(e.target.closest("[data-vd-docs-goto]")){
      loadView("requirements").then(function(m){
        if(m.setReqDocProjectFilter) m.setReqDocProjectFilter(st.reqId || "");
        showView("requirements");
      }).catch(function(ex){ toast(ex.message || "打不开文档模块", "bad"); });
      return;
    }
    var docLink = e.target.closest("[data-vd-doc-link]");
    if(docLink){
      if(!writable() || readOnly()){ toast("当前版本只读，不能调整文档挂载", "warn"); return; }
      var docPick = host.querySelector("[data-vd-doc-pick]");
      var docId = docPick && docPick.value;
      if(!docId){ toast("先选择要关联的文档", "warn"); return; }
      docLink.disabled = true;
      API.post("/api/versions/" + sideId() + "/docs", { docId:docId }).then(function(){
        toast("已关联文档", "fs");
        refreshDocsSide();
      }).catch(function(ex){ docLink.disabled = false; toast(ex.message || "关联失败", "bad"); });
      return;
    }
    var docUnlink = e.target.closest("[data-vd-doc-unlink]");
    if(docUnlink){
      if(!writable() || readOnly()){ toast("当前版本只读，不能调整文档挂载", "warn"); return; }
      docUnlink.disabled = true;
      API.del("/api/versions/" + sideId() + "/docs/" + encodeURIComponent(docUnlink.getAttribute("data-vd-doc-unlink")))
        .then(function(){
          toast("已解除挂载", "fs");
          refreshDocsSide();
        }).catch(function(ex){ docUnlink.disabled = false; toast(ex.message || "解除失败", "bad"); });
      return;
    }
    var dm = e.target.closest("[data-vd-demand]");
    if(dm){ openDemand(dm.getAttribute("data-vd-demand")); return; }
    var exp = e.target.closest("[data-release-export]");
    if(exp){
      var rid = exp.getAttribute("data-release-export");
      var rec = (extra.records.rows || []).filter(function(r){ return r.id === rid; })[0];
      if(rec) exportRecord(rec);
      return;
    }
    var dlv = e.target.closest("[data-release-delivery]");
    if(dlv){
      var vid = dlv.getAttribute("data-release-delivery-version") || st.id;
      loadView("delivery").then(function(m){ m.openDeliveryNote(vid, dlv.getAttribute("data-release-delivery")); })
        .catch(function(){ toast("打开交付报告失败", "bad"); });
      return;
    }
    var doc = e.target.closest("[data-vd-doc]");
    if(doc){
      loadView("requirements").then(function(m){ m.openReqDocInNewTab(doc.getAttribute("data-vd-doc")); });
      return;
    }
    var task = e.target.closest("[data-open-task]");
    if(task){ openTaskById(task.dataset.openTask); return; }
    /* 发布快照里的 data-snap-task / data-snap-demand 由 core/task-actions.js 全局委托，
       这里不能再接一遍：需求详情每次调用都新建弹层，接两遍会叠出两层关不掉 */
  });
  /* 更多菜单：点页面其他地方收起；重画后菜单随 headHTML 重建 */
  document.addEventListener("click", function(e){
    if(!host || activeView !== "version") return;
    if(e.target.closest && e.target.closest(".vd-more-wrap")) return;
    var m = host.querySelector(".vd-more-menu");
    if(m && !m.hidden){
      m.hidden = true;
      var b = host.querySelector("[data-vd-more]");
      if(b) b.setAttribute("aria-expanded", "false");
    }
    if(e.target.closest && e.target.closest(".rrdc-more-wrap")) return;
    var cm = host.querySelector(".vd-cmt .rrdc-cmenu:not([hidden])");
    if(cm){
      cm.hidden = true;
      var cb = cm.parentNode && cm.parentNode.querySelector("[data-vd-cmt-menu]");
      if(cb) cb.setAttribute("aria-expanded", "false");
    }
  });
  host.addEventListener("change", function(e){
    var aiRow = e.target.closest("[data-vd-ai-row]");
    if(aiRow){
      if(!aiInline) return;
      aiInline.selected[aiRow.getAttribute("data-vd-ai-row")] = !!aiRow.checked;
      paintAiInline();
      return;
    }
    var sw = e.target.closest("[data-vd-switch]");
    if(sw){ openVersionDetail(st.reqId, sw.value); return; }
    var demFilter = e.target.closest("[data-vd-demfilter]");
    if(demFilter){
      demTable[demFilter.getAttribute("data-vd-demfilter")] = demFilter.value;
      paintDemandTables();
      return;
    }
    var demGroup = e.target.closest("[data-vd-demgroup]");
    if(demGroup){
      demTable.group = demGroup.value;
      if(demTable.group === "none" || demTable.subgroup === demTable.group) demTable.subgroup = "none";
      renderAll();
      return;
    }
    var demSub = e.target.closest("[data-vd-dem-subgroup]");
    if(demSub){ demTable.subgroup = demSub.value; paintDemandTables(); return; }
    var f = e.target.closest("[data-vd-filter]");
    if(f){
      var fk = f.getAttribute("data-vd-filter");
      st.filters[fk] = f.value;
      if(fk === "sort") st.filters.sortDir = VERSION_SORT_DEFAULT_DIR[f.value] || "asc";
      applyFilters();
    }
  });
  host.addEventListener("input", function(e){
    if(e.target.id === "vdPickerQuery"){
      pickerQuery = e.target.value;
      var mark = focusedKey();
      paintPicker();
      restoreFocus(mark);
      return;
    }
    if(e.target.id === "vdCmtInput"){ st.cmtDraft = e.target.value; return; }
    if(e.target.closest("[data-vd-ai-inline-nl]")){
      if(aiInline) aiInline.nl = e.target.value;
      return;
    }
    var demQ = e.target.closest('[data-vd-demfilter="q"]');
    if(demQ){ demTable.q = demQ.value; paintDemandTables(); return; }
    var q = e.target.closest('[data-vd-filter="q"]');
    if(q){ st.filters.q = q.value; applyFilters(); }
  });
  host.addEventListener("keydown", function(e){
    /* 页内 AI 调整框：Enter 发送，Shift+Enter 换行；输入法组字中的 Enter 不算发送 */
    if(aiInline && e.target && e.target.closest && e.target.closest("[data-vd-ai-inline-nl]")){
      if(e.key === "Enter" && !e.shiftKey && !e.isComposing){
        e.preventDefault();
        sayAiInline(e.target.value);
      }
      return;
    }
    if(e.key !== "Enter" && e.key !== " ") return;
    if(e.target && (e.target.id === "vdCmtInput" || e.target.id === "vdCmtEditInput")){
      /* 评论框里的 Enter 只换行；Ctrl/⌘ + Enter 才发送或保存 */
      if(e.key === "Enter" && (e.ctrlKey || e.metaKey)){
        e.preventDefault();
        if(e.target.id === "vdCmtInput"){
          var send = host.querySelector("[data-vd-cmt-send]");
          if(send && !send.disabled) postComment(e.target.value, send);
        }else{
          var save = host.querySelector("[data-vd-cmt-edit-save]");
          if(save && !save.disabled) saveCommentEdit(save.getAttribute("data-vd-cmt-edit-save"), save);
        }
      }
      return;
    }
    var row = e.target.closest ? e.target.closest("tr[data-open-task], tr[data-vd-demand], tr[data-vd-milestone], tr[data-vd-tool], tr[data-stage-drill]") : null;
    if(row && row === e.target){ e.preventDefault(); row.click(); }
  });
}

/* 版本 / 发布记录在别处改过（弹窗、驾驶舱、SSE）：详情页跟着刷新，不显示过期数字 */
window.addEventListener("ds:delivery-changed", function(e){
  if(activeView !== "version" || !st.id) return;
  var reqId = e && e.detail && e.detail.reqId;
  if(reqId && reqId !== st.reqId) return;
  reload();
});
window.addEventListener("ds:milestones-changed", function(e){
  if(activeView !== "version" || !st.id) return;
  var reqId = e && e.detail && e.detail.reqId;
  if(reqId && reqId !== st.reqId) return;
  reload();
});
/* 项目列表迟到时补一次项目名，避免顶栏停在「项目」占位 */
window.addEventListener("ds:reqs-loaded", function(){
  if(activeView !== "version" || !st.id || !st.version) return;
  renderAll();
});

export { enterVersionView, openVersionDetail, refreshFromHash, reload };