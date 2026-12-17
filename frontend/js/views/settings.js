/* views/settings · 设置（空间 / 工作流 / 数据 / 活动 / 账号） */

import { API } from "../core/api.js";
import { APP_LIMITS } from "../core/app-limits.js";
import { invalidateRules, loadRules } from "../core/transitions.js";
import { loadCategories, loadWorkspaces } from "../core/app.js";
import { attachCombo } from "../core/combo.js";
import { mountSpaceDocTabSettings, docTabsDirty, saveDocTabs, discardDocTabsEdits } from "../core/doc-tabs.js";
import { mountSpaceDocFormatSettings, docFormatsDirty, saveDocFormats, discardDocFormatsEdits } from "../core/doc-formats.js";
import { $, actCount, actExportBtn, actExportMenu, actFilterBadge, actFilterBtn, actFilterPop, actList, actTypes, btnNotifySave, channelCards, notifyStatus, notifyStatusText, searchInput, searchWrap, wsWebhookHint, wsWebhookLabel } from "../core/dom.js";
import { navTelemetryCsv } from "../core/nav-telemetry.js";
import { routeNotificationLink } from "../core/notifications.js";
import { showView } from "../core/router.js";
import { enterGovernance } from "../core/governance.js";
import { openTaskById } from "../core/task-actions.js";
import { saveViewState } from "../core/filters-ui.js";
import { openImportDialog } from "../core/import-wizard.js";
import { icon } from "../core/icons.js";
import { KIND_META, addOption } from "../core/option-dict.js";
import { loadPriorities } from "../core/priorities.js";
import { applyAccessPolicyToRuntime, canEditReq, canManageProject, catTag, projectOptionsHTML, roleReadOnly, rt, state, totalTaskCount } from "../core/state.js";
import { UI, copyToClipboard, esc, toast } from "../core/ui.js";
import { bindRetry } from "../core/utils.js";
import { triggerDownload } from "../lib/download.js";
import { companyChipHTML, companyEditChipHTML } from "../lib/company.js";
import { loadMemberLabelOptions, peekMemberLabelOptions, DEFAULT_ROLE_TITLES } from "../lib/member-labels.js";
import { BACKUP_NAME, CAT_DEFAULT_COLOR, avatarHTML, dayDiff, fmtShortMD, fmtTs, pad2, priTagHTML, startOfDay } from "../lib/format.js";
import { loadBoard, loadReqs } from "./board.js";
import { ganttState, syncGanttUndoUI } from "./gantt.js";
import { loadReqDocs } from "./requirements.js";
import { renderSpacePanel as renderWeComSpace, wecomSpaceDirty, saveWecomSpaceCorps, discardWecomSpaceEdits } from "../lib/wecom.js";
import { renderMessageRecords } from "../lib/message-records.js";

var wsNameInput = $("wsNameInput"), wsWebhook = $("wsWebhook"), wsIdInput = $("wsIdInput"),
    wsMemberList = $("wsMemberList"), wsMemberName = $("wsMemberName"),
    colCfgList = $("colCfgList"), colNewName = $("colNewName"), colNewColor = $("colNewColor"), colNewRule = $("colNewRule");
var transMatrix = $("colTransMatrix"), transSummary = $("colTransSummary"),
    transHint = $("colTransHint"), btnTransReset = $("btnTransReset");
var transData = null;
/* 即改即存小状态：在静态锚点后按需插一个 .hg-save-state，不改 index.html */
var saveStateEls = {};
function saveStateAfter(anchor, id){
  var el = saveStateEls[id];
  if(el && el.isConnected) return el;
  if(!anchor || !anchor.parentNode) return null;
  el = document.createElement("span");
  el.className = "hg-save-state";
  el.id = id;
  el.setAttribute("data-save-state", "");
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  anchor.insertAdjacentElement("afterend", el);
  saveStateEls[id] = el;
  return el;
}
var TRANS_LABELS = { allow:"允许", reason:"需填原因", deny:"禁止" };
var TRANS_FULL = { allow:"允许", reason:"需填原因", deny:"禁止" };
var TRANS_NEXT = { allow:"reason", reason:"deny", deny:"allow" };
/* 成员搜索选择器：用户先从候选列表选中，再点「添加成员」 */
var wsMemberSelected = null, wsMemberCandidates = {}, wsMemberTimer = null, wsMemberSeq = 0;
var ROLE_LABELS = { owner:"空间主", admin:"管理员", member:"成员", viewer:"查看者" };
var RULE_LABELS = { normal:"正常计时（算逾期）", waiting:"暂停计时（算逾期）", ended:"结束计时（不计逾期）" };
var FIXED_RULE_LABELS = {
  backlog:"不计时（算逾期）",
  doing:"正常计时（算逾期）",
  done:"结束计时（不计逾期）"
};
var RULE_TITLES = {
  normal:"可以计时，逾期照常计算",
  waiting:"停止计时，逾期照常计算（例如等待外部反馈）",
  ended:"停止计时，也不再计算逾期（例如待发布、待验收）"
};
function roleLabel(role){ return ROLE_LABELS[role] || ROLE_LABELS.member; }
function colRuleOptions(selected){
  return Object.keys(RULE_LABELS).map(function(k){
    return '<option value="' + k + '"' + (k === selected ? " selected" : "") +
      ' title="' + RULE_TITLES[k] + '">' + RULE_LABELS[k] + '</option>';
  }).join("");
}
function roleOptions(selected, isOwner){
  /* 空间主可把成员设为任一角色（至少保留一位空间主由后端兜底）；管理员只能管成员/查看者 */
  var roles = isOwner ? ["owner","admin","member","viewer"] : ["member","viewer"];
  return roles.map(function(r){
    return '<option value="' + r + '"' + (r === selected ? " selected" : "") + '>' + roleLabel(r) + '</option>';
  }).join("");
}

var ROLE_GUIDE_YES = '<span class="perm-mark yes" aria-label="允许">✓</span>';
var ROLE_GUIDE_NO = '<span class="perm-mark no" aria-label="不允许">—</span>';
function roleGuideRow(cells){
  return "<tr>" + cells.map(function(c, i){
    return i === 0 ? '<th scope="row">' + c + "</th>" : '<td class="perm-cell">' + c + "</td>";
  }).join("") + "</tr>";
}
function roleGuideGroup(title){
  return '<tr class="perm-group"><th colspan="5" scope="colgroup">' + title + "</th></tr>";
}
function roleGuideTable(head, body){
  return '<div class="tbl-wrap"><table class="manager-tbl perm-matrix"><thead><tr>' +
    head.map(function(c, i){ return '<th' + (i ? ' class="perm-cell"' : '') + ">" + c + "</th>"; }).join("") +
    "</tr></thead><tbody>" + body + "</tbody></table></div>";
}
/* 角色说明里的菜单数从导航配置生成，避免侧栏增减后说明漂移 */
function sideNavMenuCount(){
  var n = document.querySelectorAll("#sideNav .nav-item:not(.mob-more)").length;
  return n || 15;
}
function openRoleGuide(){
  var roleRows = [
    roleGuideGroup("数据范围"),
    roleGuideRow(["查看项目与工作项", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "新成员仅已分配的项目；早期成员默认全部，设为「不可见」的除外", ROLE_GUIDE_YES]),
    roleGuideRow(["查看统计 / 报表 / 成员负载", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "按可见项目过滤", ROLE_GUIDE_YES]),
    roleGuideGroup("工作项"),
    roleGuideRow(["新建 / 编辑工作项", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "可见且可写的项目", ROLE_GUIDE_NO]),
    roleGuideRow(["删除工作项（进回收站）", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "可见且可写的项目", ROLE_GUIDE_NO]),
    roleGuideRow(["恢复回收站工作项", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "可见且可写的项目", ROLE_GUIDE_NO]),
    roleGuideRow(["彻底删除回收站工作项", ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["添加 / 编辑 / 排序看板列", ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_NO]),
    roleGuideRow(["删除看板列", ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["修改优先级显示名与颜色（只改显示）", ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_NO]),
    roleGuideRow(["维护项目分类（添加 / 改名 / 排序）", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "项目可写", ROLE_GUIDE_NO]),
    roleGuideRow(["删除项目分类", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "仅项目负责人", ROLE_GUIDE_NO]),
    roleGuideRow(["新建 / 编辑 / 改状态分支", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "项目可写", ROLE_GUIDE_NO]),
    roleGuideRow(["删除分支", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "项目可写", ROLE_GUIDE_NO]),
    roleGuideRow(["甘特分享 / 清除基线", ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideGroup("版本与发布"),
    roleGuideRow(["新建 / 编辑版本、调整版本内工作项", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "项目可写", ROLE_GUIDE_NO]),
    roleGuideRow(["维护发布计划、预览与记录实际发布", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "可在「设置 → 工作流 → 发布权限」放开，默认否", ROLE_GUIDE_NO]),
    roleGuideRow(["修改发布维护权限（工作流 → 发布权限）", ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["关闭缺陷（移到已完成）", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "仅项目测试人员（测试或写权限）；可在「设置 → 工作流 → 缺陷关闭」放开", ROLE_GUIDE_NO]),
    roleGuideRow(["调整发布检查策略（严格 / 标准 / 宽松）", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "项目负责人", ROLE_GUIDE_NO]),
    roleGuideRow(["发送发布准备提醒", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "计划内各项目负责人", ROLE_GUIDE_NO]),
    roleGuideRow(["人工补录历史「已发布」标记", ROLE_GUIDE_YES, ROLE_GUIDE_YES, "项目负责人", ROLE_GUIDE_NO]),
    roleGuideGroup("成员与空间"),
    roleGuideRow(["添加成员（生成邀请链接）", ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["调整空间角色", "可调整其他空间主（至少保留一位）", "仅成员 / 查看者", ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["移除成员", "可移除其他空间主（至少保留一位）", "成员 / 查看者", ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["配置项目可见范围", ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["空间改名 / 推送配置", ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["完整备份导出 / 导入 / 清空数据", ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["导出工作项 CSV", ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_YES]),
    roleGuideRow(["删除共享空间", ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO, ROLE_GUIDE_NO])
  ].join("");

  var menuRows = [
    roleGuideRow(["我的工作、通知中心、定时提醒、周回顾", "可见", "可见", "可见", "可见"]),
    roleGuideRow(["需求池、项目（含全局健康度）、版本、交付报告、文档", "可见", "可见", "可见（按可见项目过滤）", "可见"]),
    roleGuideRow(["工作项（看板/列表/日历/甘特）、测试、分支", "可见", "可见", "可见（不可见项目的工作项不出现）", "可见"]),
    roleGuideRow(["报表（趋势与分布/完成记录/流程体检/交付图表/投入结构）", "可见", "可见", "可见（按可见项目过滤）", "可见"]),
    roleGuideRow(["成员负载、逾期与阻塞", "可见", "可见", "可见（按可见项目过滤）", "可见"]),
    roleGuideRow(["设置、个人设置", "可见", "可见", "可见（编辑项受空间角色限制）", "可见（只读）"])
  ].join("");

  var settingsRows = [
    roleGuideRow(["空间 / 成员与角色 / 工作流 / 通知与集成 / 数据与审计", "所有空间角色可见", "所有空间角色可见", "所有空间角色可见", "所有空间角色可见"]),
    roleGuideRow(["项目可见范围", ROLE_GUIDE_YES, ROLE_GUIDE_YES, ROLE_GUIDE_NO, ROLE_GUIDE_NO]),
    roleGuideRow(["平台（账号管理 / 系统信息 / 审计日志）", "仅平台管理员", "仅平台管理员", "仅平台管理员", "仅平台管理员"]),
    roleGuideRow(["通知与集成 → SMTP 邮件配置 / 团队 AI", "仅平台管理员", "仅平台管理员", "仅平台管理员", "仅平台管理员"])
  ].join("");

  /* 入口地图：把分散在设置各页签的权限相关配置集中列出来，点了直接跳过去 */
  var WHERE_LINKS = {
    members: { label:"成员与角色", go:"members" },
    visibility: { label:"项目可见范围", go:"visibility" },
    columns: { label:"工作流 → 看板列", go:"workflow:columns" },
    release: { label:"工作流 → 发布权限", go:"workflow:release" },
    bugclose: { label:"工作流 → 缺陷关闭", go:"workflow:bug-close" },
    transitions: { label:"工作流 → 状态流转", go:"workflow:transitions" },
    categories: { label:"工作流 → 分类", go:"workflow:categories" },
    priorities: { label:"工作流 → 优先级", go:"workflow:priorities" },
    integration: { label:"通知与集成", go:"integration" },
    platform: { label:"平台", go:"platform" }
  };
  function whereRow(capability, who, where, go){
    var link = WHERE_LINKS[where];
    var cell = link && go !== false
      ? '<span class="where-cell"><span>' + esc(link.label) + '</span><button class="link-btn" type="button" data-role-guide-go="' + link.go + '">打开</button></span>'
      : '<span class="where-cell"><span>' + esc(link ? link.label : where) + '</span></span>';
    return '<tr><th scope="row">' + capability + '</th><td>' + who + '</td><td>' + cell + '</td></tr>';
  }
  var whereTable = '<div class="tbl-wrap"><table class="manager-tbl perm-matrix where-matrix">' +
    '<thead><tr><th>能力</th><th>可修改的身份</th><th>配置位置</th></tr></thead><tbody>' +
    whereRow("成员部门 / 岗位 / 公司", "空间主、管理员；非查看者也可修改自己的", "members") +
    whereRow("空间角色（含最后一位空间主保护）", "空间主：可调整全部；管理员：仅成员 / 查看者", "members") +
    whereRow("项目权限与项目角色", "空间主、管理员；项目角色也可由项目负责人在项目花名册维护；批量授权仅空间主、管理员", "members") +
    whereRow("公司、部门与角色候选字典", "空间主、管理员", "members") +
    whereRow("邀请链接", "空间主、管理员", "members") +
    whereRow("项目可见范围与档位能力（可测试 / 可参与分别能做什么；「维护项目资料」含项目信息、分类删除、成员授权、需求排期与交付判定、发布检查策略）", "空间主、管理员", "visibility") +
    whereRow("发布权限（发布计划、预览、记录实际发布）", "空间主、管理员；可放开给项目负责人 / 项目可写成员", "release") +
    whereRow("人工补录「已发布」标记", "空间主、管理员；可放开给项目负责人 / 项目可写成员，只影响徽标与筛选", "release") +
    whereRow("缺陷关闭（把缺陷移到已完成）", "空间主、管理员；可放开给项目测试人员 / 项目可写成员", "bugclose") +
    whereRow("账号管理 / 系统信息 / 审计日志", "平台管理员（账号级身份，与空间角色无关）", "platform") +
    whereRow("SMTP 邮件配置 / 团队 AI", "平台管理员", "integration") +
    whereRow("状态流转矩阵", "空间主、管理员", "transitions") +
    whereRow("项目分类", "项目可写成员；删除分类限空间主、管理员或项目负责人，且需具备「维护项目资料」能力", "categories") +
    whereRow("看板列", "非查看者可新增 / 改名 / 排序；删除仅空间主", "columns") +
    whereRow("优先级显示名与颜色", "非查看者（只改显示，不改筛选 / 排序 / 导出口径）", "priorities") +
    whereRow("开发分支", "项目可写成员；删除分支还须空间主", "项目页 → 分支") +
    '</tbody></table></div>';

  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "空间角色权限说明");
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.innerHTML =
    '<div class="sheet perm-guide-sheet">' +
      '<div class="sheet-head">' +
        '<div style="flex:1;min-width:0">' +
          '<h2>空间角色权限说明</h2>' +
          '<div class="desc">勾选表示允许，「—」表示不允许。能力口径与后端校验一致；成员的数据范围还会受项目可见范围影响。</div>' +
        '</div>' +
        '<button class="icon-btn sm" type="button" data-role-guide-close aria-label="关闭">' + icon("close", 15) + '</button>' +
      '</div>' +
      '<div class="sheet-body">' +
        '<section class="perm-sect"><h4>空间角色权限</h4>' +
          roleGuideTable(["能力", "空间主", "管理员", "成员", "查看者"], roleRows) +
        '</section>' +
        '<section class="perm-sect"><h4>可访问菜单</h4>' +
          roleGuideTable(["菜单", "空间主", "管理员", "成员", "查看者"], menuRows) +
          '<p class="perm-note">当前版本不按角色隐藏侧栏菜单：四种空间角色看到同一套 ' + sideNavMenuCount() + ' 个菜单，差异体现在页面内按钮和数据范围。查看者可见全部菜单，但所有写入口统一隐藏（不是点了才拒绝）；成员可见全部菜单，但「不可见」项目的工作项、文档和报表数据会被过滤。</p>' +
        '</section>' +
        '<section class="perm-sect"><h4>设置内入口差异</h4>' +
          roleGuideTable(["入口", "空间主", "管理员", "成员", "查看者"], settingsRows) +
          '<p class="perm-note">「平台管理员」是账号级身份，与空间角色无关：它额外可见「设置 → 平台 → 账号管理」和「通知与集成 → SMTP 邮件配置 / 团队 AI」，但不会自动获得任何空间的角色。以上为界面展示口径，最终以后端校验为准。</p>' +
        '</section>' +
        '<section class="perm-sect"><h4>权限配置在哪里改</h4>' +
          '<p class="perm-note" style="margin-top:0">权限相关的配置分散在设置的不同页签里：下表列出每项能力的位置和可修改的身份，点「打开」直接跳到对应位置。</p>' +
          whereTable +
        '</section>' +
      '</div>' +
    '</div>';
  document.body.appendChild(layer);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-role-guide-close]")){ UI.closeModal(layer); return; }
    var go = e.target.closest("[data-role-guide-go]");
    if(!go) return;
    UI.closeModal(layer);
    setTimeout(function(){ navigatePermissionEntry(go.dataset.roleGuideGo); }, 80);
  });
  UI.openModal(layer, "[data-role-guide-close]");
}
function navigatePermissionEntry(dest){
  var parts = String(dest || "").split(":");
  var isAdmin = !!(rt.currentUser && rt.currentUser.role === "admin");
  var myRole = rt.currentWs && rt.currentWs.myRole;
  if(parts[0] === "platform"){
    if(!isAdmin){ toast("仅平台管理员可打开", "warn"); return; }
    setSettingsTab("platform");
    setPlatformTab("account");
    return;
  }
  if(parts[0] === "visibility"
      && (!rt.currentWs || rt.currentWs.type === "personal" || (myRole !== "owner" && myRole !== "admin"))){
    toast("仅空间主或管理员可查看项目可见范围与档位能力", "warn");
    return;
  }
  if(parts[0] === "workflow"){
    setSettingsTab("workflow");
    if(parts[1]) setWorkflowTab(parts[1]);
    return;
  }
  setSettingsTab(parts[0] || "members");
}
var btnRoleGuide = $("btnRoleGuide");
if(btnRoleGuide){
  btnRoleGuide.innerHTML = icon("infoCircle", 14) + "<span>空间角色权限说明</span>";
  btnRoleGuide.addEventListener("click", openRoleGuide);
}
/* SET-1：空间概况只回答「我在改哪个空间」，数字全部来自已加载的真实数据，缺失时显示 — */
function updateWsOverview(){
  if(!rt.currentWs) return;
  var ws = rt.currentWs;
  var isPersonal = ws.type === "personal";
  var members = rt.wsMembersCache || [];
  var roles = {owner:0, admin:0, member:0, viewer:0};
  members.forEach(function(m){ var r = m.role || "member"; if(roles[r] != null) roles[r]++; });
  var owner = null;
  for(var i = 0; i < members.length; i++) if(members[i].role === "owner"){ owner = members[i]; break; }
  var selfOwner = rt.currentUser && ws.myRole === "owner" ? rt.currentUser : null;
  var ownerName = owner ? owner.displayName : (selfOwner ? (selfOwner.displayName || selfOwner.username) : "—");
  var memberEl = $("ovMembers");
  if(memberEl){
    var count = isPersonal ? (members.length || 1) : (ws.memberCount || members.length || 0);
    memberEl.textContent = count ? count + " 人" : "—";
    var parts = [];
    if(roles.owner) parts.push(roles.owner + " 空间主");
    if(roles.admin) parts.push(roles.admin + " 管理员");
    if(roles.member) parts.push(roles.member + " 成员");
    if(roles.viewer) parts.push(roles.viewer + " 查看者");
    var msub = $("ovMembersSub");
    if(msub) msub.textContent = parts.length ? parts.join(" · ") : "成员";
  }
  var projEl = $("ovProjects");
  if(projEl){
    if(isPersonal){
      projEl.textContent = "—";
      $("ovProjectsSub").textContent = "个人空间不区分项目";
    }else if(rt.reqsLoaded){
      projEl.textContent = rt.reqList.length + " 个";
      $("ovProjectsSub").textContent = "项目";
    }else{
      projEl.textContent = "—";
      $("ovProjectsSub").textContent = "项目";
    }
  }
  var createdEl = $("ovCreated");
  if(createdEl){
    createdEl.textContent = ws.createdAt ? String(ws.createdAt).slice(0, 10) : "—";
    var csub = $("ovCreatedSub");
    if(csub) csub.textContent = "空间主 " + ownerName;
  }
  var scopeEl = $("ovScope");
  if(scopeEl){
    scopeEl.textContent = isPersonal ? "个人空间" : "共享空间";
    $("ovScopeSub").textContent = isPersonal ? "仅自己可见" : "成员按项目授权可见";
  }
  var createdRow = $("wsCreatedAt");
  if(createdRow) createdRow.textContent = ws.createdAt ? String(ws.createdAt).slice(0, 10) : "—";
  var ownerRow = $("wsOwnerRow");
  if(ownerRow) ownerRow.textContent = ownerName + (owner || selfOwner ? " · 空间主" : "");
}
function syncSettingsPageHead(){
  if(document.body.dataset.view !== "settings" || !rt.currentWs) return;
  var tab = settingsTab;
  var isOwner = rt.currentWs.myRole === "owner";
  var isManager = isOwner || rt.currentWs.myRole === "admin";
  var titles = {
    space: "空间", members: "成员与角色", visibility: "项目可见范围", workflow: "工作流",
    integration: "通知与集成", records: "消息记录", data: "数据与审计", governance: "关联治理", platform: "平台"
  };
  var subs = {
    space: "设置 · 仅空间主与管理员可修改名称与推送目标。",
    members: "设置 · 新成员默认不参与任何项目；邀请时一次分配，加入后仍可调整。",
    visibility: "设置 · 空间主与管理员默认可见全部项目，只需配置成员例外。",
    workflow: "设置 · 这里只配置规则；卡片放到哪一列仍在工作项里操作。",
    integration: "设置 · 站内通知始终可用；外部渠道失败不会影响站内消息。",
    records: "设置 · 汇总本空间发出的企业微信消息与邮件；企微失败可重发，邮件由后台自动重试。",
    data: "设置 · 导出按用途分组；导入与清空属于破坏性操作，单独放在下方。",
    governance: "设置 · 列出需求与工作项的关联缺口；AI 只给建议，写入前逐项确认。",
    platform: "设置 · 平台设置只对平台管理员开放。"
  };
  var phTitle = $("pageTitleText"), phSub = $("pageSub"), pill = $("pagePill"), acts = $("pageActions");
  if(phTitle) phTitle.textContent = titles[tab] || "设置";
  if(phSub) phSub.textContent = subs[tab] || "设置";
  if(pill){
    var pillText = "";
    if(tab === "members" && rt.currentWs.type !== "personal"){
      pillText = ((rt.currentWs.memberCount || (rt.wsMembersCache || []).length) || 0) + " 人";
    }
    pill.hidden = !pillText;
    pill.textContent = pillText;
  }
  var html = "";
  if(tab === "space"){
    /* 查看者只读：没有可保存的草稿，页脚不再给「放弃 / 保存更改」 */
    html = roleReadOnly()
      ? '<span class="foot-note">你是该空间的查看者，空间配置只读。</span>'
      : '<button class="btn" type="button" data-set-act="discard">放弃更改</button>'
        + '<button class="btn primary" type="button" data-set-act="save-space"'
        + (isManager ? "" : ' disabled title="仅空间主、管理员可保存"') + '>保存更改</button>';
  }else if(tab === "members"){
    html = (isManager ? '<button class="btn" type="button" data-set-act="export-members">导出名单</button>' : "")
      + (isManager ? '<button class="btn primary" type="button" data-set-act="invite">' + icon("plus", 14) + '添加成员</button>' : "");
  }else if(tab === "integration"){
    var intSaveTitle = isOwner
      ? "保存推送配置、自动化规则、定时报告与企业微信启用"
      : (isManager ? "保存自动化规则、定时报告与企业微信启用" : "仅空间主、管理员可保存");
    html = '<button class="btn" type="button" data-set-act="notify-test" title="' + (isOwner ? "只走外部渠道，验证地址是否可达" : "仅空间主可测试推送") + '"' + (isOwner ? "" : " disabled") + '>发送测试推送</button>'
      + (isManager ? '<button class="btn" type="button" data-set-act="discard-integration">放弃更改</button>' : "")
      + '<button class="btn primary" type="button" data-set-act="notify-save"' + (isManager ? "" : " disabled") + ' title="' + intSaveTitle + '">保存设置</button>';
  }else if(tab === "data"){
    html = '<button class="btn primary" type="button" data-set-act="export-all"'
      + ' title="' + (isOwner ? "导出完整备份（工作项、项目、工时、文档与分支）" : "仅空间主可导出完整备份") + '"'
      + (isOwner ? "" : " disabled") + '>'
      + icon("download", 14) + '导出完整备份</button>';
  }
  if(acts){
    if(acts.dataset.setActs !== html){
      acts.dataset.setActs = html;
      acts.innerHTML = html;
    }
    acts.hidden = !html;
  }
  var dataNote = $("setDataOwnerNote");
  if(dataNote){
    var showDataNote = tab === "data" && !isOwner;
    dataNote.hidden = !showDataNote;
    if(showDataNote) dataNote.textContent = "完整备份导出、导入覆盖与清空任务数据仅空间主可操作；你可以导出工作项 CSV 与本机导航记录。";
  }
}
function discardSettingsChanges(){
  if(!rt.currentWs) return;
  if(wsNameInput) wsNameInput.value = rt.currentWs.name || "";
  if(wsWebhook) wsWebhook.value = rt.currentWs.notifyWebhook || "";
  discardDocTabsEdits();
  discardDocFormatsEdits();
  loadNotifyStatus();
  toast("已放弃未保存的更改", "fs");
}
/* 空间页的「保存更改」：连同文档页签、新建文档格式里未保存的草稿一起提交，
   失败时保留草稿并提示，避免改了名称点右上角保存却悄悄丢改动 */
function saveSpaceChanges(){
  if(!rt.currentWs) return;
  var role = rt.currentWs.myRole;
  var isOwner = role === "owner";
  var isManager = isOwner || role === "admin";
  var isPersonal = rt.currentWs.type === "personal";
  var name = isPersonal ? rt.currentWs.name : (wsNameInput ? wsNameInput.value.trim() : rt.currentWs.name);
  if(isOwner && !name){ toast("空间名称不能为空", "warn"); return; }
  if(!isOwner && !docTabsDirty() && !docFormatsDirty()){
    toast("没有需要保存的更改", "fs");
    return;
  }
  var btn = $("btnWsSave");
  if(btn) btn.disabled = true;
  var pageBtn = document.querySelector('#pageActions [data-set-act="save-space"]');
  if(pageBtn) pageBtn.disabled = true;
  var chain = Promise.resolve();
  if(docTabsDirty()) chain = chain.then(function(){ return saveDocTabs({ silent: true }); });
  if(docFormatsDirty()) chain = chain.then(function(){ return saveDocFormats({ silent: true }); });
  if(isOwner){
    chain = chain.then(function(){
      return API.put("/api/workspaces/" + encodeURIComponent(rt.currentWs.id), { name: name }).then(function(ws){
        rt.currentWs = ws;
        if(!rt.currentWs.myRole) rt.currentWs.myRole = "owner";
        var nameEl = $("wsName");
        if(nameEl) nameEl.textContent = ws.name;
        loadWorkspaces(rt.currentUser);
      });
    });
  }
  chain.then(function(){
    if(btn) btn.disabled = !isOwner;
    if(pageBtn) pageBtn.disabled = !isManager;
    toast("空间设置已保存", "fs");
  }).catch(function(ex){
    if(btn) btn.disabled = !isOwner;
    if(pageBtn) pageBtn.disabled = !isManager;
    toast(ex.message || "保存失败", "bad");
  });
}
function csvField(v){
  var s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function exportMemberCsv(){
  var list = rt.wsMembersCache || [];
  var rows = [["显示名", "登录名", "空间角色", "部门", "公司", "岗位", "加入时间"]];
  list.forEach(function(m){
    rows.push([
      m.displayName || "", m.username || "", roleLabel(m.role || "member"),
      m.department || "", m.companyName || "", m.jobTitle || "",
      m.createdAt ? String(m.createdAt).slice(0, 10) : ""
    ]);
  });
  var text = "\uFEFF" + rows.map(function(r){ return r.map(csvField).join(","); }).join("\r\n");
  triggerDownload("成员名单-" + new Date().toISOString().slice(0, 10) + ".csv", text, "text/csv;charset=utf-8");
  toast("已导出 " + list.length + " 名成员", "fs");
}
$("pageActions") && $("pageActions").addEventListener("click", function(e){
  var b = e.target.closest("[data-set-act]");
  if(!b || document.body.dataset.view !== "settings") return;
  var act = b.dataset.setAct;
  if(act === "save-space") saveSpaceChanges();
  else if(act === "discard") discardSettingsChanges();
  else if(act === "export-members") exportMemberCsv();
  else if(act === "invite") openInviteCreate();
  else if(act === "notify-test" && $("btnNotifyTest")) $("btnNotifyTest").click();
  else if(act === "notify-save") saveIntegrationChanges();
  else if(act === "discard-integration") discardIntegrationChanges();
  else if(act === "export-all" && $("btnExport")) $("btnExport").click();
});
var btnWsDiscardFoot = $("btnWsDiscardFoot");
if(btnWsDiscardFoot) btnWsDiscardFoot.addEventListener("click", discardSettingsChanges);
var btnExportPre = $("btnExportPre");
if(btnExportPre) btnExportPre.addEventListener("click", function(){ if($("btnExport")) $("btnExport").click(); });
var btnImportHelp = $("btnImportHelp");
if(btnImportHelp) btnImportHelp.addEventListener("click", function(){ if($("btnExport")) $("btnExport").click(); });
function enterSettingsView(){
  if(!rt.currentWs || !wsNameInput) return;
  rt.settingsReady = true;
  if(rt.projectAccessCache && rt.projectAccessCache.wsId !== rt.currentWs.id) rt.projectAccessCache = null;
  var isOwner = rt.currentWs.myRole === "owner";
  var myRole = rt.currentWs.myRole || "member";
  var isManager = isOwner || myRole === "admin";
  var isPersonal = rt.currentWs.type === "personal";
  if(btnRoleGuide) btnRoleGuide.hidden = isPersonal;
  $("wsTypeHint").textContent = isPersonal
    ? "个人空间 · 仅自己可见"
    : "修改后立即对全部成员生效";
  wsNameInput.value = rt.currentWs.name;
  wsNameInput.disabled = isPersonal || !isOwner;
  wsWebhook.value = rt.currentWs.notifyWebhook || "";
  $("btnWsSave").disabled = !isOwner;
  $("btnWsSave").hidden = !isOwner;
  $("wsSaveNote").textContent = isOwner ? "改动立即生效" : "仅空间主可修改名称与推送";
  /* 脚注与「放弃更改」只对能保存的空间主有意义；查看者明确只读 */
  if($("wsFootNote")) $("wsFootNote").textContent = isOwner
    ? "修改后点右上角「保存更改」生效 · 离开页面前会提示"
    : (roleReadOnly() ? "查看者只读：空间配置不可修改。" : "空间名称仅空间主可修改；文档页签与新建文档格式修改后点右上角「保存更改」生效。");
  if($("btnWsDiscardFoot")) $("btnWsDiscardFoot").hidden = !isOwner;
  /* O-1：通知推送面板按角色门控，并读取真实生效状态 */
  var canNotify = isOwner;
  ["wsNotifyInAppEnabled","wsNotifyEnabled","wsWebhook","wsNotifyToken","wsNotifyClearToken"].forEach(function(id){
    if($(id)) $(id).disabled = !canNotify;
  });
  if(btnNotifySave) btnNotifySave.disabled = !canNotify;
  if($("btnNotifyTest")) $("btnNotifyTest").disabled = !canNotify;
  var nh = $("notifyHint");
  if(nh) nh.textContent = canNotify
    ? "改动立即生效；站内通知与外部推送可分别开关（测试推送只走外部渠道）"
    : "仅空间主可配置与测试";
  /* 按登录名直接加人只有平台管理员可用（后台账号管理与空间成员页共用）；普通空间主只能走邀请链接 */
  var isAdmin = !!(rt.currentUser && rt.currentUser.role === "admin");
  $("wsMemberAdd").hidden = isPersonal || !isAdmin;
  resetMemberPicker();
  if($("wsMemberHint")) $("wsMemberHint").hidden = isPersonal || isAdmin;
  var canInvite = !isPersonal && isManager;
  $("inviteBox").hidden = !canInvite;
  if($("inviteHint")) $("inviteHint").textContent =
    "把链接发给同事，对方登录后打开链接即可加入。生成时可一次分配项目权限；未分配的项目加入后不可见，之后可随时调整。";
  updateInviteAccountHint(isAdmin);
  if($("setTabPlatform")) $("setTabPlatform").hidden = !isAdmin;
  if($("navSetPlatform")) $("navSetPlatform").hidden = !isAdmin;
  if($("setTabRecords")) $("setTabRecords").hidden = !isManager;
  var canSeeAccess = isManager && !isPersonal;
  if($("setTabVisibility")) $("setTabVisibility").hidden = !canSeeAccess;
  if($("navSetVisibility")) $("navSetVisibility").hidden = !canSeeAccess;
  if(wsIdInput) wsIdInput.value = rt.currentWs.id == null ? "" : String(rt.currentWs.id);
  updateWsOverview();
  if(!rt.reqsLoaded) loadReqs().then(updateWsOverview);
  var dangerHint = $("wsDangerHint");
  if(dangerHint) dangerHint.textContent = isPersonal
    ? "个人空间没有其他成员，也不可删除。"
    : (isOwner ? "退出后你将失去这里的全部访问权限；删除空间会连同其数据一起删除。"
               : "退出后你将失去这里的全部访问权限；需要重新加入时请联系空间管理员。");
  if(isPersonal){
    wsMemberList.innerHTML = '<div class="foot-note">个人空间没有其他成员。</div>';
    $("wsMemberCount").textContent = "";
  }else{
    loadWsMemberList();
    if(canInvite) loadInvites();
  }
  $("btnWsLeave").hidden = isPersonal || isOwner;
  $("btnWsDelete").hidden = isPersonal || !isOwner;
  $("wsFootHint").textContent = isPersonal
    ? "清空任务数据仅空间主可操作"
    : (isOwner ? "危险操作仅空间主可执行；删除空间会连同其数据一起删除" : "完整备份导出、清空任务数据、导入覆盖与删除看板列仅空间主可操作");
  /* 完整备份导入/导出与清空在后端均要求空间主；CSV 导出对所有角色开放 */
  ["btnExport", "btnImport", "btnReset"].forEach(function(id){
    var el = $(id);
    if(!el) return;
    if(!el.dataset.ownerTitle) el.dataset.ownerTitle = el.title || "";
    el.disabled = !isOwner;
    el.title = isOwner ? el.dataset.ownerTitle : "仅空间主可操作";
  });
  loadColCfg();
  loadPriorityCfg();
  loadNotifyStatus();
  loadActivity();
  mountSpaceDocTabSettings();
  mountSpaceDocFormatSettings();
  initSetTabs();
  initPlatformTabs();
  initWorkflowTabs();
  initFieldsPane();
  setSettingsTab(settingsTab);
}
var settingsTab = "space";
var platformTab = "account";
var wfTab = "columns";
function setWorkflowTab(tab){
  if(["columns", "transitions", "priorities", "categories", "fields", "release", "bug-close"].indexOf(tab) < 0) tab = "columns";
  wfTab = tab;
  document.querySelectorAll("#view-settings [data-wf-pane]").forEach(function(p){
    p.hidden = p.dataset.wfPane !== tab;
  });
  document.querySelectorAll("#set-workflow [data-wf-tab]").forEach(function(b){
    b.setAttribute("aria-pressed", b.dataset.wfTab === tab ? "true" : "false");
  });
  if(tab === "fields") loadWfDict();
  if(tab === "release") loadReleaseAccessCfg();
  if(tab === "bug-close") loadReleaseScopeCfg("bugClose");
}
function initWorkflowTabs(){
  var bar = $("set-workflow");
  if(!bar || bar.__wfWired) return;
  bar.__wfWired = true;
  bar.addEventListener("click", function(e){
    var b = e.target.closest("[data-wf-tab]");
    if(b) setWorkflowTab(b.dataset.wfTab);
  });
}
function setSettingsTab(tab){
  var prevTab = settingsTab;
  var isAdmin = !!(rt.currentUser && rt.currentUser.role === "admin");
  var myRole = rt.currentWs && rt.currentWs.myRole;
  var isManager = myRole === "owner" || myRole === "admin";
  var isPersonal = !!(rt.currentWs && rt.currentWs.type === "personal");
  /* 兼容旧页签名：account/system→平台（并落到对应二级分区），access→成员与权限，activity→数据与审计 */
  var legacyPlatformTab = null;
  if(tab === "account" || tab === "system"){
    legacyPlatformTab = tab;
    tab = "platform";
  }
  if(tab === "access") tab = (isManager && !isPersonal) ? "visibility" : "members";
  if(tab === "activity") tab = "data";
  if(tab === "platform" && !isAdmin) tab = "space";
  if(tab === "visibility" && !(isManager && !isPersonal)) tab = "space";
  if(tab === "records" && !isManager) tab = "space";
  if(legacyPlatformTab) platformTab = legacyPlatformTab;
  settingsTab = tab;
  document.querySelectorAll("#setTabs [data-set-tab]").forEach(function(b){
    var on = b.dataset.setTab === tab;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  document.querySelectorAll("#view-settings [data-set-pane]").forEach(function(p){
    p.hidden = p.dataset.setPane !== tab;
  });
  /* SMTP 与团队 AI 配置在「通知与集成」页里，仅平台管理员可见 */
  if($("set-mail")) $("set-mail").hidden = tab !== "integration" || !isAdmin;
  if($("set-team-ai")) $("set-team-ai").hidden = tab !== "integration" || !isAdmin;
  if($("set-ai-usage")) $("set-ai-usage").hidden = tab !== "integration" || !isAdmin;
  if($("set-ai-automation")) $("set-ai-automation").hidden = tab !== "integration";
  if($("set-ai-quality")) $("set-ai-quality").hidden = tab !== "integration" || !isAdmin;
  /* 文档页签全空间配置只在共享空间出现：个人空间没有「其他人」可统一 */
  if($("set-doctabs")) $("set-doctabs").hidden = tab !== "space" || isPersonal;
  if(tab === "governance") enterGovernance();
  if(tab === "workflow") loadWsCatProjects();
  /* 切换页签时清掉成员搜索残留：避免上一次选中的账号在下一次打开时仍留在输入框里 */
  if(prevTab !== tab && (prevTab === "members" || tab === "members")) resetMemberPicker();
  if(tab === "visibility" && isManager && !isPersonal){ loadProjectAccess(); loadAccessCapCfg(); }
  if(tab === "integration") loadAutomation();
  if(tab === "integration") loadAiAutomation();
  if(tab === "integration") renderWeComSpace();
  if(tab === "integration") loadCodeRepos();
  if(tab === "integration" && isAdmin){ loadMailSettings(); loadTeamAiSettings(); loadAiUsage(); loadAiQuality(); }
  if(tab === "platform" && isAdmin) setPlatformTab(platformTab);
  if(tab === "workflow") setWorkflowTab(wfTab);
  if(tab === "records") renderMessageRecords();
  syncSettingsPageHead();
  try{ window.dispatchEvent(new CustomEvent("ds:settings-tab", {detail:tab})); }catch(e){ /* 非浏览器环境 */ }
}
function initSetTabs(){
  var box = $("setTabs");
  if(!box || box.__wired) return;
  box.__wired = true;
  box.addEventListener("click", function(e){
    var b = e.target.closest("[data-set-tab]");
    if(b) setSettingsTab(b.dataset.setTab);
  });
}
function initPlatformTabs(){
  var box = $("platformBar");
  if(!box || box.__wired) return;
  box.__wired = true;
  box.addEventListener("click", function(e){
    var b = e.target.closest("[data-platform-tab]");
    if(b) setPlatformTab(b.dataset.platformTab);
  });
}
/* 平台下再分段：账号管理 / 运行与限制 / 系统信息 / 审计日志 / 操作流水。只有平台管理员能进「平台」。 */
function setPlatformTab(tab){
  if(tab !== "system" && tab !== "audit" && tab !== "runtime" && tab !== "operations") tab = "account";
  platformTab = tab;
  var sys = $("set-system"), acc = $("set-account"), runtime = $("set-runtime");
  if(acc) acc.hidden = tab !== "account";
  if(sys) sys.hidden = !(tab === "system" || tab === "audit" || tab === "operations");
  if(runtime) runtime.hidden = tab !== "runtime";
  document.querySelectorAll("#set-system [data-platform-sub]").forEach(function(el){
    el.hidden = el.dataset.platformSub !== tab;
  });
  document.querySelectorAll("#platformBar [data-platform-tab]").forEach(function(b){
    var on = b.dataset.platformTab === tab;
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  var searchWrap = $("platformSearchWrap");
  if(searchWrap) searchWrap.hidden = tab !== "account";
  if(!(rt.currentUser && rt.currentUser.role === "admin")) return;
  if(tab === "account") enterUsersView();
  else if(tab === "system") loadSystemInfo();
  else if(tab === "runtime") loadRuntimeSettings();
  else if(tab === "operations") loadOperations(1);
  else loadAudit(1);
}
/* 路由回刷：只刷新当前平台分区，避免切回页面时三个分区一起发请求 */
function refreshPlatformTab(){
  if(settingsTab !== "platform") return;
  if(!(rt.currentUser && rt.currentUser.role === "admin")) return;
  if(platformTab === "account"){ loadUsers(true); loadUserMemberships(); }
  else if(platformTab === "system") loadSystemInfo();
  else if(platformTab === "runtime") loadRuntimeSettings();
  else if(platformTab === "operations") loadOperations(opState.page || 1);
  else loadAudit(auditState.page || 1);
}
var memFilter = { q:"", role:"", dept:"", scope:"" };
/* 批量勾选按 userId 存，跨筛选保留；离开空间/成员被移除时剔除 */
var memberSelection = new Set();
var memberRolesCache = { wsId:"", rows:null, promise:null };
var memberAccessPop = { userId:"", el:null, anchor:null, wsId:"", projects:[], original:{}, draft:{}, busy:false, error:"" };
var memberBulkSession = null;
function memberById(userId){
  var list = rt.wsMembersCache || [];
  for(var i = 0; i < list.length; i++) if(list[i].userId === userId) return list[i];
  return null;
}
function canManageMemberRows(){
  var ws = rt.currentWs;
  return !!ws && ws.type === "shared" && (ws.myRole === "owner" || ws.myRole === "admin");
}
function canBulkMembers(){ return canManageMemberRows(); }
function selectedMemberIds(){ return Array.from(memberSelection); }
function selectedMembers(){ return selectedMemberIds().map(memberById).filter(Boolean); }
function ownershipCount(){
  return (rt.wsMembersCache || []).reduce(function(n, m){ return n + ((m.role || "member") === "owner" ? 1 : 0); }, 0);
}
/* 项目角色汇总：只取有主角色或兼岗的行；项目名来自管理者可读的可见范围矩阵，读不到时只显示角色 */
function memberProjectName(projectId){
  var data = rt.projectAccessCache;
  var projects = data && data.projects || [];
  for(var i = 0; i < projects.length; i++) if(projects[i].id === projectId) return projects[i].name;
  return "";
}
function memberProjectRoleRows(userId){
  return (memberRolesCache.rows || []).filter(function(r){
    if(!r || r.userId !== userId) return false;
    return !!(r.roleTitle || (r.secondaryRoleTitles && r.secondaryRoleTitles.length));
  });
}
function loadMemberRoles(wsId, force){
  if(!wsId) return Promise.resolve([]);
  if(!force && memberRolesCache.wsId === wsId && memberRolesCache.rows) return Promise.resolve(memberRolesCache.rows);
  if(!force && memberRolesCache.wsId === wsId && memberRolesCache.promise) return memberRolesCache.promise;
  memberRolesCache = { wsId:wsId, rows:null, promise:null };
  var promise = API.getAllPages("/api/workspaces/" + encodeURIComponent(wsId) + "/member-roles").then(function(rows){
    if(rt.currentWs && rt.currentWs.id === wsId) memberRolesCache.rows = rows || [];
    return rows || [];
  }).catch(function(){ return []; });
  memberRolesCache.promise = promise;
  return promise;
}
window.addEventListener("ds:project-roles-changed", function(e){
  var detail = e.detail || {};
  if(detail.workspaceId && rt.currentWs && detail.workspaceId !== rt.currentWs.id) return;
  memberRolesCache = { wsId:"", rows:null, promise:null };
  if(settingsTab === "members" && rt.currentWs){
    loadMemberRoles(rt.currentWs.id, true).then(function(){ renderMemberRows(); });
  }
});
function memberJoinedText(m){
  if(!m || !m.createdAt) return "—";
  return String(m.createdAt).slice(0, 10);
}
/* 只认四个显式档位；其它（空串/历史值）返回空串，交给调用方按继承链回落 */
function accessRaw(v){ return (v === "read" || v === "none" || v === "write" || v === "test") ? v : ""; }
/* 某成员的项目集默认权限：setId → access（未设置的不在表中） */
function accessSetGrantMap(userId){
  var map = {};
  ((rt.projectAccessCache && rt.projectAccessCache.setGrants) || []).forEach(function(g){
    if(g && g.userId === userId && g.setId){ var v = accessRaw(g.access); if(v) map[g.setId] = v; }
  });
  return map;
}
/* 某成员的项目级覆盖：只有 origin=project 的行才算覆盖，项目集继承与不可见种子不算 */
function accessOverrideMap(userId){
  var map = {};
  ((rt.projectAccessCache && rt.projectAccessCache.grants) || []).forEach(function(g){
    if(g && g.userId === userId && g.projectId && g.origin === "project"){
      var v = accessRaw(g.access); if(v) map[g.projectId] = v;
    }
  });
  return map;
}
/* 项目有效权限：项目级覆盖 > 项目集默认 > 成员默认（assigned 不可见，其余可参与） */
function accessEffective(project, overrides, setMap, def){
  var ov = overrides[project.id];
  if(ov) return ov;
  if(project.setId && setMap[project.setId]) return setMap[project.setId];
  return def;
}
/* 相对默认口径的例外 = 项目级覆盖数量（项目集继承不算例外，避免整集被当成偏离） */
function memberExceptionInfo(m){
  var data = rt.projectAccessCache;
  var role = m.role || "member";
  if(role !== "member") return { read:0, none:0, write:0, test:0, total:(data && data.projects ? data.projects.length : 0), exceptions:0, assigned:false };
  var projects = data && data.projects ? data.projects : [];
  var overrides = accessOverrideMap(m.userId);
  var setMap = accessSetGrantMap(m.userId);
  var def = defaultGrantFor(m);
  var read = 0, none = 0, write = 0, test = 0, exceptions = 0;
  projects.forEach(function(p){
    if(overrides[p.id]) exceptions++;
    var v = accessEffective(p, overrides, setMap, def);
    if(v === "read") read++;
    else if(v === "none") none++;
    else if(v === "test") test++;
    else write++;
  });
  return {
    read:read, none:none, write:write, test:test, total:projects.length,
    assigned: m.projectAccessMode === "assigned", exceptions: exceptions
  };
}
var MEMBER_CHEV = '<svg class="chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg>';
var MEMBER_PENCIL = '<svg class="pencil" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 3.5l4 4L7 17H3v-4L12.5 3.5z"/></svg>';
/* 部门：空间级自由文本，只做展示与筛选；管理者可就地改 */
function memberDepartmentChipHTML(m, editable){
  var dept = (m.department || "").trim();
  if(!editable){
    return dept ? '<span class="org-chip">' + esc(dept) + '</span>'
      : '<span class="org-chip empty">未设置部门</span>';
  }
  return '<button class="org-chip editable' + (dept ? "" : " empty") + '" type="button" data-member-dept="' + esc(m.userId) +
    '" title="' + (dept ? "点击修改部门" : "设置部门（可选）") + '">' + (dept ? esc(dept) + MEMBER_PENCIL : "+ 部门") + '</button>';
}
/* 项目权限汇总：只显示偏离默认口径的档位；管理员/查看者不按项目配置 */
function memberAccessChipsHTML(m){
  var role = m.role || "member";
  if(role === "owner") return '<span class="tiny">全部项目</span>';
  if(role === "admin") return '<span class="tiny">全部项目</span>';
  if(role === "viewer") return '<span class="tiny">全部项目 · 只读</span>';
  var info = memberExceptionInfo(m);
  var chips = [];
  if(info.test) chips.push('<span class="member-chip c-test">可测试 ' + info.test + '</span>');
  if(info.read) chips.push('<span class="member-chip c-read">只读 ' + info.read + '</span>');
  if(info.none) chips.push('<span class="member-chip c-none">不可见 ' + info.none + '</span>');
  if(info.assigned && info.write) chips.push('<span class="member-chip c-write">可参与 ' + info.write + '</span>');
  if(!chips.length){
    return '<span class="tiny">' + (info.assigned ? "尚未分配项目" : (info.total ? "— 默认全部可参与" : "—")) + '</span>';
  }
  return '<span class="member-chips">' + chips.join("") + '</span>';
}
/* 项目角色汇总：单个时「角色 · 项目」，多个时「首个角色 等 N 个项目」；无覆盖显示继承岗位 */
function memberTitleSummary(m){
  var rows = memberProjectRoleRows(m.userId);
  if(!rows.length){
    return { text: m.jobTitle ? "继承岗位 · " + m.jobTitle : "未设置", inherit:true, secondary:0 };
  }
  var first = rows[0].roleTitle || (m.jobTitle ? "继承岗位 · " + m.jobTitle : "未设置");
  var name = memberProjectName(rows[0].projectId);
  var text = rows.length === 1 ? (name ? first + " · " + name : first) : (first + " 等 " + rows.length + " 个项目");
  var secondary = rows.reduce(function(n, r){
    return n + ((r.secondaryRoleTitles && r.secondaryRoleTitles.length) ? 1 : 0);
  }, 0);
  return { text:text, inherit:!rows[0].roleTitle, secondary:secondary };
}
/* 项目权限单元格：管理员/查看者不按项目配置；成员的整格是按钮，只读时禁用并说明原因 */
function memberAccessCellHTML(m, editable){
  var role = m.role || "member";
  var content = memberAccessChipsHTML(m);
  if(role !== "member"){
    return '<button class="member-cellbtn" type="button" disabled style="cursor:default">' + content + '</button>';
  }
  /* 普通成员读不到矩阵接口：不展示他人的项目权限配置，避免把「未加载」误当成「默认」 */
  if(!canManageMemberRows()){
    return '<button class="member-cellbtn" type="button" disabled title="项目权限配置仅空间主 / 管理员可见"><span class="tiny">—</span></button>';
  }
  if(!editable){
    return '<button class="member-cellbtn" type="button" disabled title="仅空间主 / 管理员可调整成员的项目权限">' + content + '</button>';
  }
  return '<button class="member-cellbtn" type="button" data-member-access="' + esc(m.userId) +
    '" aria-haspopup="dialog" title="按项目调整可见范围与权限">' + content + MEMBER_CHEV + '</button>';
}
/* 项目角色单元格：只有「成员」角色有意义；角色与兼岗摘要来自 /member-roles */
function memberTitleCellHTML(m, editable){
  var role = m.role || "member";
  if(role !== "member"){
    return '<span class="member-cellbtn" style="cursor:default"><span class="tiny">—</span></span>';
  }
  var s = memberTitleSummary(m);
  var content = '<span class="txt' + (s.inherit ? " inherit" : "") + '" title="' + esc(s.text) + '">' + esc(s.text) + '</span>' +
    (s.secondary ? '<span class="tiny">兼 ' + s.secondary + '</span>' : "");
  if(!editable){
    return '<button class="member-cellbtn" type="button" disabled title="仅空间主 / 管理员可调整成员的项目角色">' + content + '</button>';
  }
  return '<button class="member-cellbtn" type="button" data-member-title="' + esc(m.userId) +
    '" aria-haspopup="dialog" title="设置成员的项目角色（覆盖岗位）">' + content + MEMBER_CHEV + '</button>';
}
/* 部门候选：字典（kind=department）并入输入联想；筛选条只列成员现用部门 */
function usedMemberDepts(list){
  var depts = [], seen = Object.create(null);
  (list || []).forEach(function(m){
    var d = (m.department || "").trim();
    if(d && !seen[d]){ seen[d] = true; depts.push(d); }
  });
  return depts.sort(function(a, b){ return a.localeCompare(b, "zh-CN"); });
}
function syncMemberDeptOptions(list){
  var used = usedMemberDepts(list);
  var dict = (peekMemberLabelOptions(rt.currentWs && rt.currentWs.id) || {}).departmentNames || [];
  var suggest = used.slice();
  dict.forEach(function(raw){
    var d = String(raw || "").trim();
    if(d && suggest.indexOf(d) < 0) suggest.push(d);
  });
  suggest.sort(function(a, b){ return a.localeCompare(b, "zh-CN"); });
  var dataList = $("memberDeptOptions");
  if(dataList) dataList.innerHTML = suggest.map(function(d){ return '<option value="' + esc(d) + '"></option>'; }).join("");
  var sel = $("memDeptFilter");
  if(sel){
    sel.innerHTML = '<option value="">全部部门</option>' + used.map(function(d){
      return '<option value="' + esc(d) + '">' + esc(d) + '</option>';
    }).join("");
    var keep = used.indexOf(memFilter.dept) >= 0 ? memFilter.dept : "";
    sel.value = keep;
    if(!keep) memFilter.dept = "";
  }
}
function renderMemberBulkBar(){
  var bar = $("memberBulkBar"), cnt = $("memberBulkCount");
  if(!bar) return;
  var n = memberSelection.size;
  bar.hidden = !canBulkMembers() || !n;
  if(cnt) cnt.textContent = "已选 " + n + " 人";
  if(bar.hidden) return;
  var members = selectedMembers();
  var hasProjectTarget = members.some(function(m){ return (m.role || "member") === "member"; });
  ["projects", "title"].forEach(function(kind){
    var b = bar.querySelector('[data-member-bulk="' + kind + '"]');
    if(!b) return;
    b.disabled = !hasProjectTarget;
    b.title = hasProjectTarget ? "" : "所选成员中没有可配置项目的「成员」空间角色";
  });
  var isOwner = rt.currentWs && rt.currentWs.myRole === "owner";
  var roleBtn = bar.querySelector('[data-member-bulk="role"]');
  if(roleBtn){
    var hasRoleTarget = members.some(function(m){
      var r = m.role || "member";
      return r !== "owner" && (isOwner || r !== "admin");
    });
    roleBtn.disabled = !hasRoleTarget;
    roleBtn.title = hasRoleTarget ? "" : "空间主需单独调整；管理员空间角色仅空间主可调整";
  }
}
function syncMemberSelectionControls(rows){
  var checkAll = $("checkAllMembers");
  var can = canBulkMembers();
  if(checkAll){
    var ids = rows ? rows.map(function(m){ return m.userId; })
      : Array.prototype.map.call(wsMemberList.querySelectorAll("[data-member-check]"), function(el){ return el.dataset.memberCheck; });
    var picked = ids.filter(function(id){ return memberSelection.has(id); }).length;
    checkAll.disabled = !can;
    checkAll.checked = can && ids.length > 0 && picked === ids.length;
    checkAll.indeterminate = can && picked > 0 && picked < ids.length;
  }
  renderMemberBulkBar();
}
function renderMemberRows(){
  if(!wsMemberList || !rt.currentWs) return;
  var myRole = rt.currentWs.myRole;
  var isOwner = myRole === "owner";
  var isManager = canManageMemberRows();
  var ownerCount = ownershipCount();
  var listed = rt.wsMembersCache || [];
  /* 勾选跨筛选保留，但成员被移除或切换空间后要剔除，避免批量操作指向不存在的人 */
  var listedIds = Object.create(null);
  listed.forEach(function(m){ listedIds[m.userId] = true; });
  Array.from(memberSelection).forEach(function(uid){ if(!listedIds[uid]) memberSelection.delete(uid); });
  syncMemberDeptOptions(listed);
  var q = (memFilter.q || "").trim().toLowerCase();
  var rows = listed.filter(function(m){
    var role = m.role || "member";
    if(memFilter.role && role !== memFilter.role) return false;
    if(memFilter.dept && (m.department || "").trim() !== memFilter.dept) return false;
    if(memFilter.scope === "except"){
      if(role !== "member") return false;
      if(memberExceptionInfo(m).exceptions <= 0) return false;
    }
    if(memFilter.scope === "assigned" && m.projectAccessMode !== "assigned") return false;
    if(!q) return true;
    return [m.displayName, m.username, m.companyName, m.jobTitle, m.department].some(function(v){
      return (v || "").toLowerCase().indexOf(q) !== -1;
    });
  });
  var exceptions = listed.filter(function(m){ return (m.role || "member") === "member" && memberExceptionInfo(m).exceptions > 0; }).length;
  $("memFilterCount").textContent = rows.length === listed.length ? "" : ("筛选后 " + rows.length + " 人");
  var foot = $("memFootText");
  if(foot){
    foot.textContent = "共 " + listed.length + " 名成员 · " + ownerCount + " 名空间主" +
      (isManager ? " · " + exceptions + " 人存在可见范围例外" : "") + " · 部门可选，不影响权限";
  }
  var accessHint = $("thAccessHint"), titleHint = $("thTitleHint");
  if(accessHint) accessHint.textContent = isManager ? "（点击调整）" : "（只读）";
  if(titleHint) titleHint.textContent = isManager ? "（仅展示）" : "（只读）";
  if(rt.currentWs.type === "shared"){
    var tools = $("memberTools");
    if(tools) tools.innerHTML = isManager
      ? '<button class="btn sm" type="button" data-member-label-options>管理公司、部门与角色候选</button>'
        + '<button class="btn sm" type="button" data-env-options>管理执行环境候选</button>'
      : "";
  }
  if(!rows.length){
    wsMemberList.innerHTML = '<div class="foot-note" style="padding:14px 12px">没有符合条件的成员。</div>';
    if(memberAccessPop.userId) closeMemberAccessPop();
    syncMemberSelectionControls(rows);
    return;
  }
  wsMemberList.innerHTML = rows.map(function(m){
    var isSelf = rt.currentUser && m.userId === rt.currentUser.id;
    var role = m.role || "member";
    var isTargetOwner = role === "owner";
    var lastOwner = isTargetOwner && ownerCount <= 1;
    var canManageRow = isOwner
      ? (!isSelf || !isTargetOwner || ownerCount > 1)
      : (isManager && role !== "admin" && !isTargetOwner);
    var canRemove = isSelf
      ? (!isTargetOwner || ownerCount > 1)
      : (canManageRow && (!isTargetOwner || ownerCount > 1));
    var roleCell = (canManageRow && !lastOwner)
      ? '<select class="mini-select" data-member-role aria-label="空间角色" title="调整空间角色">' +
          roleOptions(role, isOwner) + '</select>'
      : '<span class="tag ' + (role === "owner" ? "tag-primary" : "tag-ghost") + '"' +
          (lastOwner ? ' title="最后一位空间主不可降级"' : ' title="' + roleLabel(role) + '"') + '>' +
          roleLabel(role) + '</span>';
    var orgCell;
    if(rt.currentWs.type === "shared"){
      orgCell = '<span class="member-org">' + memberDepartmentChipHTML(m, isManager) +
        (isManager ? companyEditChipHTML(m.companyName, m.userId) : companyChipHTML(m.companyName)) + '</span>';
    }else{
      orgCell = '<span class="tiny">—</span>';
    }
    var checked = memberSelection.has(m.userId);
    var jobBtn = isManager
      ? '<button class="act-link" type="button" data-member-job-title="' + esc(m.userId) + '" title="设置空间默认岗位「' + esc(m.jobTitle || "未设置") + '」（项目可覆盖，不改变权限）">岗位</button>'
      : '';
    var removeBtn = canRemove
      ? '<button class="act-link danger" type="button" data-mid-del="' + esc(m.userId) + '"' +
          ((isSelf || lastOwner) && lastOwner ? ' disabled title="最后一位空间主不可移出"' : '') + '>' +
          (isSelf ? "退出" : "移除") + '</button>'
      : (lastOwner ? '<button class="act-link danger" type="button" disabled title="最后一位空间主不可移出">移除</button>' : '');
    return '<div class="member-row' + (checked ? " is-selected" : "") + '" data-mid="' + esc(m.userId) + '">' +
      '<span class="col-check"><input type="checkbox" class="row-check" data-member-check="' + esc(m.userId) + '"' +
        (checked ? " checked" : "") + (canBulkMembers() ? "" : " disabled") +
        ' aria-label="选择 ' + esc(m.displayName || m.username || m.userId) + '" /></span>' +
      '<span class="mi">' + avatarHTML(m.displayName, "sm") +
        '<span class="nm"><span class="nm-text">' + esc(m.displayName) + '</span>' +
        '<span class="sub">@' + esc(m.username || "") + ' · 加入 ' + esc(memberJoinedText(m)) + '</span></span></span>' +
      orgCell +
      roleCell +
      '<span class="member-access-cell">' + memberAccessCellHTML(m, isManager && role === "member" && canManageRow) + '</span>' +
      '<span class="member-title-cell">' + memberTitleCellHTML(m, isManager && role === "member" && canManageRow) + '</span>' +
      '<span class="acts">' + jobBtn + removeBtn + '</span>' +
    '</div>';
  }).join("");
  syncMemberSelectionControls(rows);
  /* 行重建后浮层的锚点会失效，按 userId 重新找一次并补回行标记 */
  if(memberAccessPop.userId){
    var anchor = wsMemberList.querySelector('[data-member-access="' + memberAccessPop.userId + '"]');
    if(anchor){
      memberAccessPop.anchor = anchor;
      setAccessEditingRow(memberAccessPop.userId, true);
      positionMemberAccessPop();
    }else closeMemberAccessPop();
  }
}
/* 部门就地编辑：回车或失焦保存，Esc 取消；留空表示清除 */
function startMemberDeptEdit(btn){
  var userId = btn.dataset.memberDept;
  var m = memberById(userId);
  if(!m || !canManageMemberRows()) return;
  var wsId = rt.currentWs.id;
  var cell = btn.parentNode;
  var input = document.createElement("input");
  input.type = "text";
  input.className = "member-dept-input";
  input.maxLength = 32;
  input.value = m.department || "";
  input.placeholder = "部门（可选）";
  input.setAttribute("list", "memberDeptOptions");
  input.title = "输入部门名称；回车保存、Esc 取消；清空后保存表示移除";
  var done = false;
  /* 取消/未改/失败时只还原本格：整表重绘会替换被点中的其他行按钮，失焦触发的首次点击会落空 */
  function restoreCell(){
    if (input.parentNode) input.parentNode.replaceChild(btn, input);
  }
  function finish(commit){
    if(done) return;
    done = true;
    var value = input.value.trim();
    if(!commit || value === (m.department || "").trim()){ restoreCell(); return; }
    if(value.length > 32){ toast("部门最多 32 个字符", "warn"); restoreCell(); return; }
    input.disabled = true;
    API.put("/api/workspaces/" + encodeURIComponent(wsId) + "/members/" + encodeURIComponent(userId) + "/department", { department: value })
      .then(function(){
        m.department = value;
        window.dispatchEvent(new CustomEvent("ds:member-department-changed", {detail:{workspaceId:wsId, userId:userId, department:value}}));
        renderMemberRows();
        toast(value ? "已设置部门「" + value + "」" : "已清除部门", "fs");
      }).catch(function(ex){
        restoreCell();
        toast(ex.message || "保存失败", "bad");
      });
  }
  input.addEventListener("keydown", function(e){
    if(e.key === "Enter"){ e.preventDefault(); finish(true); }
    else if(e.key === "Escape"){ e.preventDefault(); finish(false); }
  });
  input.addEventListener("blur", function(){ finish(true); });
  cell.replaceChild(input, btn);
  input.focus();
  input.select();
}
/* ---------- 项目权限浮层：草稿一次保存 ---------- */
function memberGrantSelectHTML(m, rawValue, project){
  var own = (rawValue === "write" || rawValue === "test" || rawValue === "read" || rawValue === "none");
  /* 默认项按项目集继承标注，避免把「跟随项目集：只读」误显示成成员默认「可参与」 */
  var inherited = project && project.setId ? (accessSetGrantMap(m.userId)[project.setId] || "") : "";
  var defaultText = inherited ? "跟随项目集：" + accessLabel(inherited) : "默认（" + accessLabel(defaultGrantFor(m)) + "）";
  var html = '<option value="default"' + (own ? "" : " selected") + '>' + defaultText + '</option>';
  ACCESS_OPTIONS.forEach(function(o){
    html += '<option value="' + o.value + '"' + (own && o.value === rawValue ? " selected" : "") + '>' + o.label + '</option>';
  });
  return html;
}
/* 浮层/批量用：只取项目级覆盖（origin=project）；项目集继承与不可见种子都不是用户显式设置 */
function memberGrantRawMap(userId){
  return accessOverrideMap(userId);
}
function memberAccessStatText(m){
  var n = memberExceptionInfo(m).exceptions;
  var total = (rt.projectAccessCache && rt.projectAccessCache.projects || []).length;
  return "共 " + total + " 个项目 · " + (n ? n + " 处为例外" : "均为默认口径");
}
function memberAccessPopEl(){
  var el = $("memberAccessPop");
  if(el) return el;
  el = document.createElement("div");
  el.id = "memberAccessPop";
  el.className = "member-accespop";
  el.hidden = true;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "分配项目");
  el.addEventListener("change", onMemberAccessPopChange);
  el.addEventListener("click", onMemberAccessPopClick);
  document.body.appendChild(el);
  return el;
}
function memberAccessPopDirty(state){
  if(!state || !state.userId) return false;
  return state.projects.some(function(p){ return state.draft[p.id] !== state.original[p.id]; });
}
function updateMemberAccessPopControls(state){
  if(!state || !state.el) return;
  var dirty = memberAccessPopDirty(state);
  state.el.querySelectorAll("[data-pop-project]").forEach(function(sel){ sel.disabled = !!state.busy; });
  var save = state.el.querySelector("[data-pop-save]");
  if(save){
    save.disabled = !!state.busy || !dirty;
    save.textContent = state.busy ? "保存中…" : "保存";
  }
  var cancel = state.el.querySelector("[data-pop-cancel]");
  if(cancel) cancel.disabled = !!state.busy;
  var reset = state.el.querySelector("[data-pop-reset]");
  if(reset) reset.disabled = !!state.busy;
}
function updateMemberAccessPopStat(state){
  var el = state && state.el, m = state && memberById(state.userId);
  if(!el || !m) return;
  var stat = el.querySelector("[data-pop-stat]");
  if(stat) stat.textContent = state.error || (memberAccessPopDirty(state) ? "有未保存的改动" : memberAccessStatText(m));
}
function renderMemberAccessPop(){
  var state = memberAccessPop;
  var m = state && memberById(state.userId);
  if(!state || !m){ closeMemberAccessPop(); return; }
  var el = state.el;
  var list = state.projects.map(function(p){
    return '<div class="pop-row"><span class="pname" title="' + esc(p.name) + '">' + esc(p.name) + '</span>' +
      '<select data-pop-project="' + esc(p.id) + '" aria-label="' + esc((m.displayName || m.username || "") + " · " + p.name) + '"' +
      (state.busy ? " disabled" : "") + '>' +
      memberGrantSelectHTML(m, state.draft[p.id], p) + '</select></div>';
  }).join("");
  el.innerHTML = '<div class="pop-head"><b>分配项目 · ' + esc(m.displayName || m.username || m.userId) + '</b>' +
      '<span class="spacer" style="flex:1 1 auto"></span>' +
      '<button class="icon-btn sm" type="button" data-pop-close aria-label="关闭">' + icon("close", 13) + '</button></div>' +
    '<p class="pop-hint">在这里一次调整全部项目，点击「保存」后统一生效；取消不会修改已有权限。</p>' +
    '<div class="pop-list">' + (list || '<div class="foot-note">还没有项目</div>') + '</div>' +
    '<div class="pop-foot"><span class="tiny" data-pop-stat></span>' +
      '<span class="spacer"></span>' +
      '<button class="link-btn" type="button" data-pop-reset>恢复默认</button>' +
      '<button class="btn sm" type="button" data-pop-cancel>取消</button>' +
      '<button class="btn sm primary" type="button" data-pop-save>保存</button></div>';
  updateMemberAccessPopStat(state);
  updateMemberAccessPopControls(state);
  if(!el.hidden) positionMemberAccessPop();
}
/* 浮层贴视口右侧：按锚点行上下可用空间限高，避免盖住当前行；放不下时列表内部滚动 */
function positionMemberAccessPop(){
  var state = memberAccessPop;
  var el = state && state.el, anchor = state && state.anchor;
  if(!el || !anchor || el.hidden) return;
  var docEl = document.documentElement;
  var vw = docEl.clientWidth || window.innerWidth || 1440;
  var vh = docEl.clientHeight || window.innerHeight || 900;
  var margin = 12, gap = 6, topLimit = 56;
  var width = Math.min(340, vw - margin * 2);
  el.style.width = width + "px";
  el.style.maxHeight = "none";
  var r = anchor.getBoundingClientRect();
  var natural = el.offsetHeight || 320;
  var spaceBelow = vh - margin - (r.bottom + gap);
  var spaceAbove = (r.top - gap) - topLimit;
  var top, height;
  if(natural <= spaceBelow){ top = r.bottom + gap; height = natural; }
  else if(natural <= spaceAbove){ top = r.top - gap - natural; height = natural; }
  else if(spaceBelow >= spaceAbove){ top = r.bottom + gap; height = spaceBelow; }
  else { height = spaceAbove; top = r.top - gap - height; }
  height = Math.max(180, Math.min(height, vh - topLimit - margin));
  if(top + height > vh - margin) top = Math.max(topLimit, vh - margin - height);
  if(top < topLimit) top = topLimit;
  el.style.maxHeight = height + "px";
  el.style.left = Math.max(margin, vw - width - margin) + "px";
  el.style.top = top + "px";
}
/* 浮层贴在右侧时用行底色标记正在编辑的成员行，保持指向明确 */
function setAccessEditingRow(userId, on){
  if(!wsMemberList || !userId) return;
  var row = wsMemberList.querySelector('.member-row[data-mid="' + userId + '"]');
  if(row) row.classList.toggle("is-access-editing", !!on);
}
function closeMemberAccessPop(){
  if(!memberAccessPop.userId && !memberAccessPop.el) return;
  if(memberAccessPop.el) memberAccessPop.el.hidden = true;
  setAccessEditingRow(memberAccessPop.userId, false);
  memberAccessPop = { userId:"", el:memberAccessPop.el || null, anchor:null, wsId:"", projects:[], original:{}, draft:{}, busy:false, error:"" };
}
function confirmDiscardMemberAccess(state, onDiscard){
  if(!state || state.busy || !memberAccessPopDirty(state)){ if(onDiscard) onDiscard(); return; }
  if(state.confirming) return;
  state.confirming = true;
  UI.showConfirm({
    title:"放弃未保存的改动？",
    msg:"项目权限尚未保存，放弃后仍保持原来的分配。",
    okText:"放弃改动",
    cancelText:"继续编辑",
    danger:false
  }).then(function(ok){
    state.confirming = false;
    if(ok && memberAccessPop === state && onDiscard) onDiscard();
  });
}
function requestCloseMemberAccessPop(){
  var state = memberAccessPop;
  if(!state || !state.userId || state.busy) return;
  confirmDiscardMemberAccess(state, closeMemberAccessPop);
}
function openMemberAccessPop(anchor, userId){
  var m = memberById(userId);
  if(!m || !canManageMemberRows() || (m.role || "member") !== "member") return;
  if(memberAccessPop.userId){
    if(memberAccessPop.busy) return;
    if(memberAccessPop.userId === userId && memberAccessPop.el && !memberAccessPop.el.hidden){
      memberAccessPop.anchor = anchor;
      positionMemberAccessPop();
      return;
    }
    var previous = memberAccessPop;
    confirmDiscardMemberAccess(previous, function(){
      closeMemberAccessPop();
      openMemberAccessPop(anchor, userId);
    });
    return;
  }
  if(!rt.projectAccessCache || rt.projectAccessCache.wsId !== rt.currentWs.id){
    var wsId = rt.currentWs.id;
    fetchAccessData(wsId).then(function(){
      if(rt.currentWs && rt.currentWs.id === wsId) openMemberAccessPop(anchor, userId);
    }).catch(function(ex){ toast(ex.message || "项目可见范围加载失败", "bad"); });
    return;
  }
  var el = memberAccessPopEl();
  closeMemberAccessPop();
  var raw = memberGrantRawMap(userId);
  var projects = (rt.projectAccessCache.projects || []).slice();
  var original = {}, draft = {};
  projects.forEach(function(p){
    original[p.id] = raw[p.id] || "default";
    draft[p.id] = original[p.id];
  });
  memberAccessPop = {
    userId:userId, el:el, anchor:anchor, wsId:rt.currentWs.id,
    projects:projects, original:original, draft:draft, busy:false, error:""
  };
  renderMemberAccessPop();
  el.hidden = false;
  setAccessEditingRow(userId, true);
  positionMemberAccessPop();
}
function saveMemberAccessPop(){
  var state = memberAccessPop;
  if(!state || !state.userId || state.busy || !memberAccessPopDirty(state)) return;
  var wsId = state.wsId;
  var grants = state.projects.map(function(p){
    return { projectId:p.id, access:state.draft[p.id] === "default" ? "" : state.draft[p.id] };
  });
  state.busy = true;
  state.error = "";
  updateMemberAccessPopControls(state);
  updateMemberAccessPopStat(state);
  API.put("/api/workspaces/" + encodeURIComponent(wsId) + "/members/" + encodeURIComponent(state.userId) + "/project-access", { grants:grants })
    .then(function(){ return fetchAccessData(wsId); })
    .then(function(){
      if(memberAccessPop === state) closeMemberAccessPop();
      if(rt.currentWs && rt.currentWs.id === wsId){
        renderMemberRows();
        if(settingsTab === "visibility") renderProjectAccess();
        toast("已一次保存 " + grants.length + " 个项目的权限", "fs");
      }
    }).catch(function(ex){
      if(memberAccessPop !== state) return;
      state.error = ex.message || "保存失败，请重试";
      toast(state.error, "bad");
    }).then(function(){
      if(memberAccessPop !== state) return;
      state.busy = false;
      updateMemberAccessPopControls(state);
      updateMemberAccessPopStat(state);
    });
}
function onMemberAccessPopChange(e){
  var state = memberAccessPop;
  var sel = e.target.closest("[data-pop-project]");
  if(!state || !sel || state.busy) return;
  state.draft[sel.dataset.popProject] = sel.value;
  state.error = "";
  updateMemberAccessPopControls(state);
  updateMemberAccessPopStat(state);
}
function onMemberAccessPopClick(e){
  var state = memberAccessPop;
  if(!state || !state.userId) return;
  if(e.target.closest("[data-pop-close]") || e.target.closest("[data-pop-cancel]")){
    requestCloseMemberAccessPop();
    return;
  }
  if(e.target.closest("[data-pop-save]")){ saveMemberAccessPop(); return; }
  var reset = e.target.closest("[data-pop-reset]");
  if(!reset || state.busy) return;
  state.projects.forEach(function(p){ state.draft[p.id] = "default"; });
  state.error = "";
  renderMemberAccessPop();
}
document.addEventListener("mousedown", function(e){
  if(!memberAccessPop.userId) return;
  var el = memberAccessPop.el;
  if(el && el.contains(e.target)) return;
  if(memberAccessPop.anchor && memberAccessPop.anchor.contains(e.target)) return;
  requestCloseMemberAccessPop();
});
document.addEventListener("keydown", function(e){
  if(e.key === "Escape" && memberAccessPop.userId){
    e.stopPropagation();
    requestCloseMemberAccessPop();
  }
}, true);
window.addEventListener("resize", function(){ if(memberAccessPop.userId) positionMemberAccessPop(); });
/* 浮层不跟随页面滚动：外层一滚就收起，浮层内部滚动（项目列表）除外；有草稿时先确认 */
window.addEventListener("scroll", function(e){
  if(!memberAccessPop.userId) return;
  var el = memberAccessPop.el;
  if(el && e.target && e.target.nodeType === 1 && el.contains(e.target)) return;
  requestCloseMemberAccessPop();
}, true);
window.addEventListener("ds:settings-tab", function(e){ if(e.detail !== "members") requestCloseMemberAccessPop(); });
/* ---------- 批量设置：勾选后一次改完，不再逐个开抽屉 ---------- */
var memberBulkSheet = null;
function memberBulkLayer(title, sub, content, wide){
  if(memberBulkSheet) UI.closeModal(memberBulkSheet);
  var layer = document.createElement("div"), titleId = "memberBulkTitle" + Date.now();
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", titleId);
  layer.innerHTML = '<form class="sheet ' + (wide ? "wide" : "md") + '" novalidate>' +
    '<div class="sheet-head"><div style="flex:1;min-width:0"><h2 id="' + titleId + '">' + esc(title) + '</h2>' +
      '<div class="desc">' + esc(sub) + '</div></div>' +
      '<button class="icon-btn sm" type="button" data-bulk-close aria-label="关闭">' + icon("close", 15) + '</button></div>' +
    '<div class="sheet-body">' + content + '<p class="foot-note" data-bulk-error role="alert"></p></div>' +
    '<div class="sheet-foot"><button class="btn" type="button" data-bulk-close>取消</button>' +
      '<button class="btn primary" type="submit">保存</button></div></form>';
  layer.__uiOnClose = function(){ if(memberBulkSheet === layer) memberBulkSheet = null; setTimeout(function(){ layer.remove(); }, 220); };
  layer.addEventListener("click", function(e){ if(e.target.closest("[data-bulk-close]")) UI.closeModal(layer); });
  document.body.appendChild(layer);
  memberBulkSheet = layer;
  UI.openModal(layer);
  return layer;
}
function setMemberBulkBusy(layer, state){
  if(state){
    layer.__bulkControls = Array.from(layer.querySelectorAll("button,input,select")).map(function(el){
      return { el:el, disabled:el.disabled };
    });
  }else if(layer.__bulkControls){
    layer.__bulkControls.forEach(function(item){ item.el.disabled = item.disabled; });
    layer.__bulkControls = null;
  }
  var btn = layer.querySelector('[type="submit"]');
  if(btn) btn.disabled = state;
  layer.querySelectorAll("[data-bulk-close]").forEach(function(b){ b.disabled = state; });
}
function memberBulkError(layer, ex){
  var err = layer.querySelector("[data-bulk-error]");
  if(err) err.textContent = (ex && ex.message) || "保存失败，请重试";
  setMemberBulkBusy(layer, false);
}
function isLiveBulkWs(wsId){ return !!(rt.currentWs && rt.currentWs.id === wsId); }
function openMemberBulkDept(){
  var members = selectedMembers();
  if(!members.length) return;
  var wsId = rt.currentWs.id;
  var layer = memberBulkLayer("设置部门", "已选 " + members.length + " 人",
    '<div class="field"><label for="bulkDeptInput">部门（可选）</label>' +
      '<input id="bulkDeptInput" type="text" maxlength="32" list="memberDeptOptions" autocomplete="off" placeholder="例如：质量保障部；留空表示清除">' +
      '<p class="hint">部门是空间级展示标签，只影响成员列表与花名册分组，不改变任何权限；可从已有部门中选择或直接输入新部门。</p></div>');
  var form = layer.querySelector("form"), input = layer.querySelector("#bulkDeptInput");
  var err = layer.querySelector("[data-bulk-error]");
  form.addEventListener("submit", function(e){
    e.preventDefault();
    var value = input.value.trim();
    if(value.length > 32){ err.textContent = "部门最多 32 个字符"; input.focus(); return; }
    if(!isLiveBulkWs(wsId)){ err.textContent = "空间已切换，请关闭后重新操作。"; return; }
    setMemberBulkBusy(layer, true); err.textContent = "";
    API.put("/api/workspaces/" + encodeURIComponent(wsId) + "/members/batch-department", {
      userIds: members.map(function(m){ return m.userId; }), department: value
    }).then(function(){
      members.forEach(function(m){ m.department = value; });
      UI.closeModal(layer);
      if(isLiveBulkWs(wsId)){
        window.dispatchEvent(new CustomEvent("ds:member-department-changed", {detail:{workspaceId:wsId, department:value}}));
        renderMemberRows();
      }
      toast(value ? "已为 " + members.length + " 人设置部门「" + value + "」" : "已清除 " + members.length + " 人的部门", "fs");
    }).catch(function(ex){ memberBulkError(layer, ex); });
  });
}
function openMemberBulkRole(){
  var members = selectedMembers();
  if(!members.length) return;
  var wsId = rt.currentWs.id;
  var isOwner = rt.currentWs.myRole === "owner";
  var targets = members.filter(function(m){
    var r = m.role || "member";
    if(r === "owner") return false;
    if(r === "admin" && !isOwner) return false;
    return true;
  });
  var skippedOwners = members.filter(function(m){ return (m.role || "member") === "owner"; }).length;
  var skippedAdmins = members.filter(function(m){ return (m.role || "member") === "admin" && !isOwner; }).length;
  var roles = isOwner ? ["admin","member","viewer"] : ["member","viewer"];
  var note = [];
  if(skippedOwners) note.push(skippedOwners + " 位空间主保持原空间角色（空间主仅可单独授予）");
  if(skippedAdmins) note.push(skippedAdmins + " 位管理员仅空间主可调整");
  var layer = memberBulkLayer("设置空间角色", "已选 " + members.length + " 人",
    (note.length ? '<p class="notice warn" style="margin:0 0 10px">' + esc(note.join("；")) + "。</p>" : '') +
    '<div class="field"><label for="bulkRoleInput">空间角色</label><select id="bulkRoleInput">' +
      roles.map(function(r){ return '<option value="' + r + '">' + roleLabel(r) + '</option>'; }).join("") +
      '</select><p class="hint">管理员可管理成员与项目授权；查看者只能查看。空间主需在成员行内单独调整。</p></div>');
  var form = layer.querySelector("form"), select = layer.querySelector("#bulkRoleInput"), err = layer.querySelector("[data-bulk-error]");
  form.addEventListener("submit", function(e){
    e.preventDefault();
    if(!targets.length){ err.textContent = "所选成员都不在可调整范围，请调整选择后重试。"; return; }
    if(!isLiveBulkWs(wsId)){ err.textContent = "空间已切换，请关闭后重新操作。"; return; }
    var role = select.value, changing = targets.filter(function(m){ return (m.role || "member") !== role; });
    if(!changing.length){ UI.closeModal(layer); toast("所选成员已经是「" + roleLabel(role) + "」，无需调整", "fs"); return; }
    setMemberBulkBusy(layer, true); err.textContent = "";
    API.put("/api/workspaces/" + encodeURIComponent(wsId) + "/members/batch-role", {
      userIds: changing.map(function(m){ return m.userId; }), role: role
    }).then(function(res){
      var changed = (res && res.changed) || 0;
      UI.closeModal(layer);
      /* 改到自己：当前空间角色与菜单权限已变，整页重载拿新口径 */
      if(rt.currentUser && changing.some(function(m){ return m.userId === rt.currentUser.id; })){ window.location.reload(); return; }
      if(isLiveBulkWs(wsId)) loadWsMemberList({silent:true});
      toast("已调整 " + changed + " 人的空间角色为「" + roleLabel(role) + "」" + (changed < changing.length ? "，其余人保持不变" : ""), "fs");
    }).catch(function(ex){ memberBulkError(layer, ex); });
  });
}
function withMemberAccessData(done){
  if(!rt.currentWs) return;
  if(rt.projectAccessCache && rt.projectAccessCache.wsId === rt.currentWs.id){ done(); return; }
  var wsId = rt.currentWs.id;
  fetchAccessData(wsId).then(function(){
    if(rt.currentWs && rt.currentWs.id === wsId) done();
  }).catch(function(ex){ toast(ex.message || "项目可见范围加载失败", "bad"); });
}
var memberBulkProjectState = null;
function memberBulkProjectDraft(member, raw){
  return raw === "write" || raw === "test" || raw === "read" || raw === "none" ? raw : "default";
}
function memberBulkProjectChangedCount(state){
  var count = 0;
  state.members.forEach(function(m){
    var raw = memberGrantRawMap(m.userId);
    state.projects.forEach(function(p){
      if(effectiveGrant(state.draft[m.userId][p.id], m) !== effectiveGrant(raw[p.id], m)) count++;
    });
  });
  return count;
}
function memberBulkProjectRows(state){
  var project = state.projects.find(function(p){ return p.id === state.projectId; });
  var query = state.query.trim().toLowerCase();
  var members = state.members.filter(function(m){
    return !query || [m.displayName, m.username, m.userId, m.companyName, m.department, m.jobTitle]
      .join(" ").toLowerCase().indexOf(query) >= 0;
  });
  if(!members.length){
    return '<div class="rep-empty">没有匹配的成员，请调整搜索条件。</div>';
  }
  return '<div class="member-project-list">' + members.map(function(m){
    var org = [m.companyName, m.department, m.jobTitle].filter(Boolean).join(" · ");
    return '<label class="member-project-row"><span class="member-project-person">' +
      '<b title="' + esc(m.displayName || m.username || "") + '">' + esc(m.displayName || m.username || m.userId) + '</b>' +
      '<small>' + esc(org || m.username || m.userId) + '</small></span>' +
      '<select data-bulk-user="' + esc(m.userId) + '" data-bulk-project="' + esc(project.id) +
        '" aria-label="' + esc((m.displayName || m.username || "") + " · " + project.name) + '">' +
        memberGrantSelectHTML(m, state.draft[m.userId][project.id], project) + '</select></label>';
  }).join("") + '</div>';
}
function renderMemberBulkProjectRows(state){
  var layer = state.layer;
  var box = layer && layer.querySelector("[data-bulk-project-rows]");
  if(box) box.innerHTML = memberBulkProjectRows(state);
}
function renderMemberBulkProjectNav(state){
  var index = state.projects.findIndex(function(p){ return p.id === state.projectId; });
  var project = state.projects[index];
  var nav = state.layer.querySelector("[data-bulk-project-nav]");
  nav.innerHTML = '<button class="icon-btn sm is-prev" type="button" data-bulk-project-step="-1" aria-label="上一个项目"' +
      (index <= 0 || state.busy ? " disabled" : "") + '>' + icon("chevronRight", 16) + '</button>' +
    '<label class="member-project-select"><span>当前项目</span><select data-bulk-project-current aria-label="选择要配置的项目">' +
      state.projects.map(function(p, i){
        return '<option value="' + esc(p.id) + '"' + (i === index ? " selected" : "") + '>' +
          (i + 1) + '. ' + esc(p.name) + (p.code ? "（" + esc(p.code) + "）" : "") + '</option>';
      }).join("") + '</select></label>' +
    '<button class="icon-btn sm" type="button" data-bulk-project-step="1" aria-label="下一个项目"' +
      (index >= state.projects.length - 1 || state.busy ? " disabled" : "") + '>' + icon("chevronRight", 16) + '</button>';
  var heading = state.layer.querySelector("[data-bulk-project-heading]");
  heading.innerHTML = '<b>' + esc(project.name) + '</b><span>' + (index + 1) + ' / ' + state.projects.length + '</span>';
}
function renderMemberBulkProjectSummary(state){
  var box = state.layer.querySelector("[data-bulk-project-summary]");
  var count = memberBulkProjectChangedCount(state);
  box.innerHTML = '<span class="cu-chip ' + (count ? "amber" : "green") + '">' +
    (count ? count + " 个单元格有改动" : "没有改动") + '</span>' +
    '<span class="spacer"></span><span>已选 ' + state.members.length + ' 人 · 共 ' + state.projects.length + ' 个项目</span>';
}
function renderMemberBulkProjects(state){
  renderMemberBulkProjectNav(state);
  renderMemberBulkProjectRows(state);
  renderMemberBulkProjectSummary(state);
}
function openMemberBulkProjects(){
  var members = selectedMembers().filter(function(m){ return (m.role || "member") === "member"; });
  if(!members.length){ toast("所选成员中没有可配置项目的「成员」空间角色", "warn"); return; }
  if(members.length > 100){ toast("一次最多批量分配 100 位成员的项目权限，请减少勾选后重试", "warn"); return; }
  withMemberAccessData(function(){
    var wsId = rt.currentWs.id;
    var projects = (rt.projectAccessCache && rt.projectAccessCache.projects) || [];
    if(!projects.length){ toast("当前空间还没有项目", "warn"); return; }
    var state = { wsId:wsId, members:members, projects:projects, projectId:projects[0].id,
      query:"", draft:{}, busy:false };
    members.forEach(function(m){
      var raw = memberGrantRawMap(m.userId);
      state.draft[m.userId] = {};
      projects.forEach(function(p){ state.draft[m.userId][p.id] = memberBulkProjectDraft(m, raw[p.id]); });
    });
    var layer = memberBulkLayer("分配项目", "逐个设置项目，切换时保留当前草稿",
      '<div class="member-project-config" data-bulk-project-config>' +
        '<div class="member-project-nav" data-bulk-project-nav></div>' +
        '<div class="member-project-tools"><div data-bulk-project-heading></div>' +
          '<label class="member-project-search"><span class="sr-only">搜索成员</span>' +
            '<input type="search" data-bulk-project-search placeholder="搜索姓名或账号" autocomplete="off"></label></div>' +
        '<div class="member-project-bulk"><label>整列设置<select data-bulk-project-all aria-label="设置当前项目全部成员的权限">' +
          '<option value="">选择权限</option><option value="default">默认</option>' +
          ACCESS_OPTIONS.map(function(o){ return '<option value="' + o.value + '">' + o.label + '</option>'; }).join("") +
          '</select></label><button class="btn sm" type="button" data-bulk-project-apply>应用到全部 ' + members.length + ' 人</button></div>' +
        '<div data-bulk-project-rows></div>' +
        '<div class="member-project-summary" data-bulk-project-summary></div>' +
        '<p class="hint">「默认」= 跟随项目集设置，未设置项目集时回到成员默认口径（可参与成员默认全部可参与，按项目分配的成员默认不可见）；保存后一次性写入，同一组成员任一失败整批回滚。</p>' +
      '</div>', true);
    state.layer = layer;
    memberBulkProjectState = state;
    renderMemberBulkProjects(state);
    var form = layer.querySelector("form"), err = layer.querySelector("[data-bulk-error]");
    var body = layer.querySelector(".sheet-body");
    function render(){ renderMemberBulkProjects(state); err.textContent = ""; }
    body.addEventListener("change", function(e){
      if(state.busy) return;
      var current = e.target.closest("[data-bulk-project-current]");
      if(current){ state.projectId = current.value; render(); return; }
      var all = e.target.closest("[data-bulk-project-all]");
      if(all){ return; }
      var sel = e.target.closest("[data-bulk-user][data-bulk-project]");
      if(sel){
        state.draft[sel.dataset.bulkUser][sel.dataset.bulkProject] = sel.value;
        renderMemberBulkProjectSummary(state);
      }
    });
    body.addEventListener("input", function(e){
      if(!e.target.closest("[data-bulk-project-search]")) return;
      state.query = e.target.value;
      renderMemberBulkProjectRows(state);
    });
    body.addEventListener("click", function(e){
      if(state.busy) return;
      var step = e.target.closest("[data-bulk-project-step]");
      if(step){
        var index = state.projects.findIndex(function(p){ return p.id === state.projectId; });
        var next = Math.max(0, Math.min(state.projects.length - 1, index + Number(step.dataset.bulkProjectStep)));
        state.projectId = state.projects[next].id;
        render();
        return;
      }
      var apply = e.target.closest("[data-bulk-project-apply]");
      if(!apply) return;
      var all = layer.querySelector("[data-bulk-project-all]");
      if(!all.value){ all.focus(); err.textContent = "请先选择要应用到当前项目的权限。"; return; }
      members.forEach(function(m){ state.draft[m.userId][state.projectId] = all.value; });
      all.value = "";
      render();
    });
    form.addEventListener("submit", function(e){
      e.preventDefault();
      if(!isLiveBulkWs(wsId)){ err.textContent = "空间已切换，请关闭后重新操作。"; return; }
      /* 后端批量接口一次只接受一组项目取值：按改动后的取值签名分组，同组一次事务 */
      var groups = Object.create(null), order = [];
      members.forEach(function(m){
        var raw = memberGrantRawMap(m.userId), grants = [];
        projects.forEach(function(p){
          var value = state.draft[m.userId][p.id];
          if(effectiveGrant(value, m) !== effectiveGrant(raw[p.id], m)) grants.push({ projectId:p.id, access:value === "default" ? "" : value });
        });
        if(!grants.length) return;
        var sig = grants.map(function(g){ return g.projectId + ":" + (g.access || "default"); }).join("|");
        if(!groups[sig]){ groups[sig] = { userIds:[], grants:grants }; order.push(sig); }
        groups[sig].userIds.push(m.userId);
      });
      if(!order.length){ UI.closeModal(layer); toast("所选成员的项目权限没有变化", "fs"); return; }
      state.busy = true;
      setMemberBulkBusy(layer, true); err.textContent = "";
      var changedCount = 0;
      order.reduce(function(chain, sig){
        return chain.then(function(){
          return API.put("/api/workspaces/" + encodeURIComponent(wsId) + "/members/batch-project-access", groups[sig])
            .then(function(res){ changedCount += (res && res.changed) || 0; });
        });
      }, Promise.resolve()).then(function(){
        UI.closeModal(layer);
        if(!isLiveBulkWs(wsId)) return;
        fetchAccessData(wsId).then(function(){ renderMemberRows(); }, function(){ renderMemberRows(); });
        toast("已为 " + members.length + " 人提交项目权限" + (changedCount ? "，共 " + changedCount + " 人发生变化" : "，均为默认口径"), "fs");
      }).catch(function(ex){
        state.busy = false;
        memberBulkError(layer, ex);
      });
    });
  });
}
function openMemberBulkTitle(onlyMembers){
  var members = (onlyMembers || selectedMembers()).filter(function(m){ return m && (m.role || "member") === "member"; });
  if(!members.length){ toast("所选成员中没有可设置项目角色的「成员」空间角色", "warn"); return; }
  if(members.length > 200){ toast("一次最多为 200 位成员设置项目角色，请减少勾选后重试", "warn"); return; }
  withMemberAccessData(function(){
    var wsId = rt.currentWs.id;
    var projects = (rt.projectAccessCache && rt.projectAccessCache.projects) || [];
    if(!projects.length){ toast("当前空间还没有项目", "warn"); return; }
    var layer = memberBulkLayer("设置项目角色", "已选 " + members.length + " 人",
      '<div class="field"><label for="bulkTitleProject">项目</label><select id="bulkTitleProject">' +
        projects.map(function(p){ return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join("") +
        '</select></div>' +
      '<div class="field"><label for="bulkTitleMain">项目主角色</label>' +
        '<input id="bulkTitleMain" type="text" maxlength="32" list="memberTitleOptions" autocomplete="off" placeholder="例如：后端开发；留空表示继承空间岗位">' +
        '<p class="hint">只影响花名册的展示与分组，不改变项目权限；留空回落到成员的岗位。</p></div>' +
      '<div class="field"><label>兼岗（最多 5 个，可选）</label>' +
        '<div class="member-titletags" id="bulkTitleTags"><input id="bulkTitleTagInput" type="text" maxlength="32" list="memberTitleOptions" autocomplete="off" placeholder="输入后回车添加"></div></div>');
    var form = layer.querySelector("form"), projectSel = layer.querySelector("#bulkTitleProject");
    var mainInput = layer.querySelector("#bulkTitleMain"), tagsBox = layer.querySelector("#bulkTitleTags");
    var err = layer.querySelector("[data-bulk-error]");
    var tags = [];
    function renderTags(){
      var input = tagsBox.querySelector("input");
      tagsBox.querySelectorAll(".member-titletag").forEach(function(el){ el.remove(); });
      tags.forEach(function(t, i){
        var chip = document.createElement("span");
        chip.className = "member-titletag";
        chip.innerHTML = '<span>' + esc(t) + '</span><button type="button" data-tag-del="' + i + '" aria-label="移除 ' + esc(t) + '">×</button>';
        tagsBox.insertBefore(chip, input);
      });
      input.placeholder = tags.length ? "" : "输入后回车添加";
    }
    tagsBox.addEventListener("keydown", function(e){
      var input = e.target.closest("input");
      if(!input || e.isComposing) return;
      if(e.key === "Enter"){
        e.preventDefault();
        var v = input.value.trim();
        if(!v) return;
        if(tags.length >= 5){ err.textContent = "兼岗最多 5 个"; return; }
        if(tags.indexOf(v) < 0) tags.push(v);
        input.value = ""; err.textContent = ""; renderTags();
      }else if(e.key === "Backspace" && !input.value && tags.length){
        tags.pop(); renderTags();
      }
    });
    tagsBox.addEventListener("click", function(e){
      var del = e.target.closest("[data-tag-del]");
      if(del){ tags.splice(Number(del.dataset.tagDel), 1); renderTags(); return; }
      if(!e.target.closest("button")) tagsBox.querySelector("input").focus();
    });
    form.addEventListener("submit", function(e){
      e.preventDefault();
      if(!isLiveBulkWs(wsId)){ err.textContent = "空间已切换，请关闭后重新操作。"; return; }
      var main = mainInput.value.trim();
      if(main.length > 32){ err.textContent = "项目主角色最多 32 个字符"; mainInput.focus(); return; }
      setMemberBulkBusy(layer, true); err.textContent = "";
      API.put("/api/workspaces/" + encodeURIComponent(wsId) + "/projects/" + encodeURIComponent(projectSel.value) + "/member-roles", {
        userIds: members.map(function(m){ return m.userId; }),
        roleTitle: main,
        secondaryRoleTitles: tags.slice()
      }).then(function(){
        UI.closeModal(layer);
        if(!isLiveBulkWs(wsId)) return;
        loadMemberRoles(wsId, true).then(function(){ renderMemberRows(); });
        var pname = projectSel.options[projectSel.selectedIndex] ? projectSel.options[projectSel.selectedIndex].textContent : "";
        toast(main ? "已在「" + pname + "」为 " + members.length + " 人设置项目角色：" + main : "已恢复 " + members.length + " 人在「" + pname + "」的岗位继承", "fs");
      }).catch(function(ex){ memberBulkError(layer, ex); });
    });
  });
}
function bulkRemoveMembers(){
  var members = selectedMembers();
  if(!members.length) return;
  var isOwner = rt.currentWs.myRole === "owner";
  var ownerCount = ownershipCount();
  var self = rt.currentUser && rt.currentUser.id;
  var removable = members.filter(function(m){
    var r = m.role || "member";
    if(r === "owner") return isOwner && ownerCount > 1 && m.userId !== self;
    if(r === "admin") return isOwner;
    return true;
  });
  var skipped = members.length - removable.length;
  if(!removable.length){
    toast("所选成员都不在可移除范围（最后一位空间主与管理员需空间主单独处理）", "warn");
    return;
  }
  var names = removable.slice(0, 3).map(function(m){ return m.displayName || m.username; }).join("、");
  UI.showConfirm({
    title: "移出空间",
    msg: "确定将 " + (removable.length > 3 ? names + " 等 " + removable.length + " 人" : names) +
      " 移出当前空间？" + (skipped ? "另有 " + skipped + " 人不在可移除范围，将跳过。" : ""),
    okText: "移出空间"
  }).then(function(ok){
    if(!ok) return;
    var wsId = rt.currentWs.id, failed = 0;
    removable.reduce(function(chain, m){
      return chain.then(function(){
        return API.del("/api/workspaces/" + encodeURIComponent(wsId) + "/members/" + encodeURIComponent(m.userId))
          .catch(function(){ failed++; });
      });
    }, Promise.resolve()).then(function(){
      if(!isLiveBulkWs(wsId)) return;
      memberSelection.clear();
      loadWsMemberList({silent:true});
      toast("已移出 " + (removable.length - failed) + " 人" + (failed ? "，" + failed + " 人失败请重试" : ""), failed ? "warn" : "fs");
    });
  });
}
function openMemberBulk(kind){
  if(!canBulkMembers()){ toast("仅空间主或管理员可批量调整成员", "warn"); return; }
  if(!memberSelection.size){ toast("请先勾选成员", "warn"); return; }
  /* 与后端同口径：批量部门 / 角色一次最多 100 人，提前拦截避免整批提交后 400 */
  if((kind === "dept" || kind === "role") && memberSelection.size > 100){
    toast("一次最多批量操作 100 位成员，请减少勾选后重试", "warn");
    return;
  }
  if(kind === "dept") openMemberBulkDept();
  else if(kind === "role") openMemberBulkRole();
  else if(kind === "projects") openMemberBulkProjects();
  else if(kind === "title") openMemberBulkTitle();
  else if(kind === "remove") bulkRemoveMembers();
}
(function wireMemberSelection(){
  if(!wsMemberList) return;
  wsMemberList.addEventListener("change", function(e){
    var check = e.target.closest("[data-member-check]");
    if(!check) return;
    var uid = check.dataset.memberCheck;
    if(check.checked) memberSelection.add(uid);
    else memberSelection.delete(uid);
    var row = check.closest(".member-row");
    if(row) row.classList.toggle("is-selected", check.checked);
    syncMemberSelectionControls();
  });
  var checkAll = $("checkAllMembers");
  if(checkAll) checkAll.addEventListener("change", function(){
    var ids = Array.prototype.map.call(wsMemberList.querySelectorAll("[data-member-check]"), function(el){ return el.dataset.memberCheck; });
    if(checkAll.checked) ids.forEach(function(uid){ memberSelection.add(uid); });
    else ids.forEach(function(uid){ memberSelection.delete(uid); });
    renderMemberRows();
  });
  var bar = $("memberBulkBar");
  if(bar) bar.addEventListener("click", function(e){
    var b = e.target.closest("[data-member-bulk]");
    if(b && !b.disabled){ openMemberBulk(b.dataset.memberBulk); return; }
    if(e.target.closest("#btnMemberClearSel")){
      memberSelection.clear();
      renderMemberRows();
    }
  });
})();
function loadWsMemberList(opts){
  if(!(opts && opts.silent)) wsMemberList.innerHTML = UI.skeletonRows(2);
  var rawWsId = rt.currentWs.id;
  var wsId = encodeURIComponent(rawWsId);
  var myRole = rt.currentWs.myRole;
  var isOwner = myRole === "owner";
  var isManager = isOwner || myRole === "admin";
  var render = function(){
    if($("wsMemberCount")) $("wsMemberCount").textContent = "共 " + rt.wsMembersCache.length + " 人";
    updateWsOverview();
    var ownerCount = rt.wsMembersCache.reduce(function(n, m){ return n + (m.role === "owner" ? 1 : 0); }, 0);
    /* 多空间主等权：owner 之间可互相管理；最后一位空间主不可降级或移除 */
    $("btnWsLeave").hidden = isOwner && ownerCount <= 1;
    renderMemberRows();
  };
  API.getAllPages("/api/workspaces/" + wsId + "/members").then(function(list){
    /* 请求期间切换了空间：丢弃旧空间的结果，避免覆盖新空间的成员列表 */
    if(!rt.currentWs || rt.currentWs.id !== rawWsId) return;
    rt.wsMembersCache = list || [];
    window.dispatchEvent(new CustomEvent("ds:member-roster-changed", {detail:{workspaceId:rawWsId}}));
    /* 「项目角色」列来自 /member-roles；可见项目数来自矩阵接口（仅管理者可读） */
    var rolesReady = loadMemberRoles(rawWsId);
    var accessReady = (isManager && !(rt.projectAccessCache && rt.projectAccessCache.wsId === rawWsId))
      ? fetchAccessData(rawWsId).catch(function(){ return null; })
      : Promise.resolve();
    Promise.all([rolesReady, accessReady]).then(render, render);
    loadMemberLabelOptions(rawWsId).then(function(options){
      if(!rt.currentWs || rt.currentWs.id !== rawWsId) return;
      var el = $("memberTitleOptions");
      if(el) el.innerHTML = (options.roleTitles || DEFAULT_ROLE_TITLES).map(function(v){
        return '<option value="' + esc(v) + '"></option>';
      }).join("");
      /* 字典里的部门即使暂时无人使用，也要出现在联想候选里 */
      syncMemberDeptOptions(rt.wsMembersCache || []);
    }).catch(function(){ /* 候选加载失败不影响已有数据 */ });
  }).catch(function(ex){
    wsMemberList.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}
function bindMemberFilters(){
  var s = $("memSearch"), r = $("memRoleFilter"), v = $("memScopeFilter");
  if(s){
    s.addEventListener("input", function(){ memFilter.q = s.value; renderMemberRows(); });
    s.addEventListener("search", function(){ memFilter.q = s.value; renderMemberRows(); });
  }
  if(r) r.addEventListener("change", function(){ memFilter.role = r.value; renderMemberRows(); });
  var d = $("memDeptFilter");
  if(d) d.addEventListener("change", function(){ memFilter.dept = d.value; renderMemberRows(); });
  if(v) v.addEventListener("change", function(){ memFilter.scope = v.value; renderMemberRows(); });
  var copy = $("btnCopyInviteLink");
  if(copy) copy.addEventListener("click", function(){ openInviteCreate(); });
  /* 工具条在成员列表之外：#memberTools 里的按钮不会被 wsMemberList 的点击委托收到 */
  var tools = $("memberTools");
  if(tools) tools.addEventListener("click", function(e){
    if(e.target.closest("[data-member-label-options]")){ openMemberLabelOptions(); return; }
    if(e.target.closest("[data-env-options]")){ openEnvOptions(); }
  });
}
bindMemberFilters();
var memberLabelDialog = null;
function canManageMemberLabels(){ return rt.currentWs && rt.currentWs.type === "shared" && ["owner", "admin"].indexOf(rt.currentWs.myRole) !== -1; }
function memberLabelLayer(title, desc, content){
  if(memberLabelDialog) UI.closeModal(memberLabelDialog);
  var layer = document.createElement("div"), titleId = "memberLabelTitle" + Date.now();
  layer.className = "modal-layer side"; layer.setAttribute("role", "dialog"); layer.setAttribute("aria-modal", "true"); layer.setAttribute("aria-labelledby", titleId);
  layer.innerHTML = '<form class="sheet xs" novalidate><div class="sheet-head"><div style="flex:1;min-width:0"><h2 id="' + titleId + '">' + esc(title) + '</h2><div class="desc">' + esc(desc) + '</div></div>'
    + '<button class="icon-btn sm" type="button" data-label-close aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">' + content + '<p class="foot-note" data-label-error role="alert"></p></div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-label-close>取消</button><button class="btn primary" type="submit">保存</button></div></form>';
  layer.__uiOnClose = function(){ if(memberLabelDialog === layer) memberLabelDialog = null; setTimeout(function(){ layer.remove(); }, 220); };
  layer.addEventListener("click", function(e){ if(e.target.closest("[data-label-close]")) UI.closeModal(layer); });
  document.body.appendChild(layer); memberLabelDialog = layer;
  UI.openModal(layer, "input,textarea"); return layer;
}
function editMemberLabel(userId, kind){
  var m = (rt.wsMembersCache || []).filter(function(x){ return x.userId === userId; })[0];
  if(!m || !canManageMemberLabels()) return;
  var wsId = rt.currentWs.id, isJob = kind === "job-title", field = isJob ? "jobTitle" : "companyName", max = isJob ? 32 : 64;
  var inputId = "memberLabelInput" + Date.now();
  var layer = memberLabelLayer((isJob ? "默认岗位" : "公司") + " · " + (m.displayName || m.username || userId),
    isJob ? "维护一次，本空间各项目默认沿用；项目覆盖优先。留空清除默认岗位，不改变权限。"
      : "选择已有公司或输入新名称；请避免同一公司的不同写法。留空清除，不改变权限。",
    '<div class="field"><label for="' + inputId + '">' + (isJob ? "空间默认岗位" : "公司名称") + '</label>'
      + '<input id="' + inputId + '" type="text" list="' + inputId + 'Options" maxlength="' + max + '" autocomplete="off" value="' + esc(m[field] || "") + '" placeholder="' + (isJob ? "例如：全栈工程师 / 产品经理" : "选择或输入公司") + '">'
      + '<datalist id="' + inputId + 'Options"></datalist></div>');
  var input = layer.querySelector("input"), err = layer.querySelector("[data-label-error]"), form = layer.querySelector("form"), busy = false;
  var combo = attachCombo(input, { chevron:true });
  loadMemberLabelOptions(wsId).then(function(options){
    var titles = options[isJob ? "roleTitles" : "companyNames"] || [];
    layer.querySelector("datalist").innerHTML = titles.map(function(v){ return '<option value="' + esc(v) + '"></option>'; }).join("");
    if(combo) combo.refresh();
  }).catch(function(){ err.textContent = "候选加载失败，仍可手动输入；保存时会校验。"; });
  form.addEventListener("submit", function(e){
    e.preventDefault(); if(busy) return;
    if(!rt.currentWs || rt.currentWs.id !== wsId){ err.textContent = "空间已切换，请关闭并在当前空间重新操作。"; return; }
    var value = input.value.trim(); if(value.length > max){ err.textContent = "最多 " + max + " 个字符"; input.focus(); return; }
    var body = {}; body[field] = value;
    busy = true; form.querySelectorAll("button,input").forEach(function(el){ el.disabled = true; }); err.textContent = "保存中…";
    API.put("/api/workspaces/" + encodeURIComponent(wsId) + "/members/" + encodeURIComponent(userId) + "/" + kind, body).then(function(){
      m[field] = value;
      UI.closeModal(layer);
      window.dispatchEvent(new CustomEvent(isJob ? "ds:member-job-title-changed" : "ds:member-company-changed", {detail:{workspaceId:wsId, userId:userId, jobTitle:isJob ? value : undefined, companyName:isJob ? undefined : value}}));
      if(rt.currentWs && rt.currentWs.id === wsId) loadWsMemberList({silent:true});
      toast(value ? "已保存" + (isJob ? "默认岗位" : "公司") + "「" + value + "」" : "已清除" + (isJob ? "默认岗位" : "公司"), "fs");
    }).catch(function(ex){ busy = false; form.querySelectorAll("button,input").forEach(function(el){ el.disabled = false; }); err.textContent = ex.message || "保存失败，请重试"; });
  });
}
function editMemberCompany(userId){ editMemberLabel(userId, "company"); }
var CAND_OPTIONS = {
  role: { label:"角色 / 岗位候选", max:32, placeholder:"输入角色或岗位后按 Enter" },
  company: { label:"公司候选", max:64, placeholder:"输入公司后按 Enter" },
  department: { label:"部门候选", max:32, placeholder:"输入部门后按 Enter" }
};
var CAND_MAX_ITEMS = 100;
function candSectHTML(kind, inputId){
  var cfg = CAND_OPTIONS[kind];
  return '<section class="cand-sect" data-cand="' + kind + '">' +
    '<div class="cand-head"><label for="' + inputId + '">' + cfg.label + '</label>' +
      '<span class="cand-count" data-cand-count></span></div>' +
    '<div class="tag-input-wrap cand-editor" data-cand-editor>' +
      '<input id="' + inputId + '" type="text" autocomplete="off" maxlength="' + cfg.max + '" placeholder="' + cfg.placeholder + '">' +
    '</div>' +
    '<p class="cand-note">按 Enter 或逗号添加，可粘贴多行；单条最多 ' + cfg.max + ' 字，最多 ' + CAND_MAX_ITEMS + ' 项。</p>' +
  '</section>';
}
function openMemberLabelOptions(){
  if(!canManageMemberLabels()){ toast("仅空间主或管理员可维护公司、部门与角色候选", "warn"); return; }
  var wsId = rt.currentWs.id;
  var layer = memberLabelLayer("公司、部门与角色候选", "维护后供成员标注与筛选选择，内置角色及已使用标签会自动保留为建议；删除候选不会清除成员标签或改变权限。",
    candSectHTML("role", "memberRoleOptions") + candSectHTML("company", "memberCompanyOptions") + candSectHTML("department", "memberDeptCandOptions"));
  var form = layer.querySelector("form"), err = layer.querySelector("[data-label-error]"), busy = true;
  var lists = { role:[], company:[], department:[] }, editors = {};
  function setErr(text, isError){ err.textContent = text; err.classList.toggle("is-error", !!isError); }
  ["role","company","department"].forEach(function(kind){
    var cfg = CAND_OPTIONS[kind], sect = layer.querySelector('[data-cand="' + kind + '"]');
    var wrap = sect.querySelector("[data-cand-editor]"), input = wrap.querySelector("input"), count = sect.querySelector("[data-cand-count]");
    function render(){
      wrap.querySelectorAll(".tag").forEach(function(el){ el.remove(); });
      lists[kind].forEach(function(v, i){
        var chip = document.createElement("span");
        chip.className = "tag cand-chip"; chip.title = v;
        chip.innerHTML = '<span class="ct">' + esc(v) + '</span>' +
          '<button class="x" type="button" data-cand-del="' + i + '" aria-label="移除 ' + esc(v) + '">' + icon("close", 10) + '</button>';
        wrap.insertBefore(chip, input);
      });
      count.textContent = lists[kind].length ? lists[kind].length + " 项" : "未设置";
    }
    /* 返回 false 表示有内容被拒，调用方应中止保存，避免静默丢弃输入 */
    function add(raw){
      var rejected = "";
      String(raw || "").split(/[\r\n,，、;；]+/).forEach(function(part){
        var v = part.trim(); if(!v) return;
        if(v.length > cfg.max){ rejected = rejected || (cfg.label + "：单条最多 " + cfg.max + " 字，「" + (v.length > 10 ? v.slice(0, 10) + "…" : v) + "」未添加"); return; }
        if(lists[kind].indexOf(v) !== -1) return;
        if(lists[kind].length >= CAND_MAX_ITEMS){ rejected = rejected || (cfg.label + "最多 " + CAND_MAX_ITEMS + " 项"); return; }
        lists[kind].push(v);
      });
      setErr(rejected, !!rejected); render();
      return !rejected;
    }
    editors[kind] = { input:input, add:add, render:render };
    input.addEventListener("keydown", function(e){
      if(e.isComposing) return;
      if(e.key === "Enter" || e.key === "," || e.key === "，" || e.key === "、"){
        e.preventDefault(); add(input.value); input.value = "";
      }else if(e.key === "Backspace" && !input.value && lists[kind].length){
        lists[kind].pop(); setErr(""); render();
      }
    });
    /* 失焦提交半成品输入，避免点保存时把刚输入的内容丢掉 */
    input.addEventListener("blur", function(){ if(input.value.trim()){ add(input.value); input.value = ""; } });
    input.addEventListener("paste", function(e){
      var text = (e.clipboardData || window.clipboardData).getData("text") || "";
      if(!/[\r\n,，、;；]/.test(text)) return;
      e.preventDefault(); add(text);
    });
    wrap.addEventListener("mousedown", function(e){
      /* 阻止移除按钮抢走输入焦点：避免 blur 先重渲染导致这一次点击丢失 */
      if(e.target.closest("[data-cand-del]")) e.preventDefault();
    });
    wrap.addEventListener("click", function(e){
      var del = e.target.closest("[data-cand-del]");
      if(del){ lists[kind].splice(Number(del.dataset.candDel), 1); setErr(""); render(); return; }
      if(!e.target.closest("button")) input.focus();
    });
    render();
  });
  function setBusy(state){
    busy = state;
    form.querySelector('[type="submit"]').disabled = state;
    ["role","company","department"].forEach(function(kind){ editors[kind].input.disabled = state; });
  }
  function flushPending(){
    var ok = true;
    ["role","company","department"].forEach(function(kind){
      if(!ok) return;
      var val = editors[kind].input.value;
      if(val.trim()){ if(!editors[kind].add(val)) ok = false; editors[kind].input.value = ""; }
    });
    return ok;
  }
  setBusy(true); setErr("加载中…");
  loadMemberLabelOptions(wsId, true).then(function(options){
    lists.role = (options.roleTitles || DEFAULT_ROLE_TITLES).slice();
    lists.company = (options.companyNames || []).slice();
    lists.department = (options.departmentNames || []).slice();
    editors.role.render(); editors.company.render(); editors.department.render();
    setBusy(false); setErr("");
    editors.role.input.focus();
  }).catch(function(ex){ setErr(ex.message || "加载失败，请关闭后重试", true); });
  form.addEventListener("submit", function(e){
    e.preventDefault(); if(busy) return;
    if(!rt.currentWs || rt.currentWs.id !== wsId){ setErr("空间已切换，请关闭并重新操作。", true); return; }
    if(!flushPending()) return;
    var body = { roleTitles:lists.role.slice(), companyNames:lists.company.slice(), departmentNames:lists.department.slice() };
    setBusy(true); setErr("保存中…");
    API.put("/api/workspaces/" + encodeURIComponent(wsId) + "/member-label-options", body).then(function(){
      UI.closeModal(layer); window.dispatchEvent(new CustomEvent("ds:member-label-options-changed", {detail:{workspaceId:wsId}})); toast("已保存公司、部门与角色候选", "fs");
      loadMemberLabelOptions(wsId, true).then(function(){
        if(rt.currentWs && rt.currentWs.id === wsId) syncMemberDeptOptions(rt.wsMembersCache || []);
      }).catch(function(){});
    }).catch(function(ex){ setBusy(false); setErr(ex.message || "保存失败，请重试", true); });
  });
}
window.addEventListener("ds:open-member-label-options", openMemberLabelOptions);

/* 执行环境候选（空间级字典）：清理成员在下拉里「＋ 新增」出来的值；内置预设不在此维护 */
function openEnvOptions(){
  if(!canManageMemberLabels()){ toast("仅空间主或管理员可维护执行环境候选", "warn"); return; }
  var wsId = rt.currentWs.id;
  var layer = memberLabelLayer("执行环境候选",
    "成员在执行 / 发现环境下拉里点「＋ 新增」的值会进入这里，可在此清理；只影响候选建议，不改历史执行记录与权限。",
    '<section class="cand-sect"><div class="cand-head"><label>空间共享候选</label>'
      + '<span class="cand-count" data-env-count></span></div>'
      + '<div class="tag-input-wrap cand-editor" data-env-list></div>'
      + '<p class="cand-note">内置常用预设（Chrome / Safari / 微信等）不在此列表，也不能删除。</p></section>');
  var listBox = layer.querySelector("[data-env-list]"), count = layer.querySelector("[data-env-count]");
  var err = layer.querySelector("[data-label-error]"), submit = layer.querySelector('[type="submit"]');
  if(submit) submit.textContent = "完成";
  var current = [], busy = false;
  function setErr(text, isError){ err.textContent = text || ""; err.classList.toggle("is-error", !!isError); }
  function render(list){
    listBox.querySelectorAll(".tag,.foot-note").forEach(function(el){ el.remove(); });
    count.textContent = list.length ? list.length + " 项" : "暂无";
    if(!list.length){
      var empty = document.createElement("span");
      empty.className = "foot-note";
      empty.textContent = "还没有自定义候选；成员在下拉里新增后会出现在这里。";
      listBox.appendChild(empty);
      return;
    }
    list.forEach(function(name, i){
      var chip = document.createElement("span");
      chip.className = "tag cand-chip"; chip.title = name;
      chip.innerHTML = '<span class="ct">' + esc(name) + '</span>'
        + '<button class="x" type="button" data-env-del="' + i + '" aria-label="移除 ' + esc(name) + '">' + icon("close", 10) + '</button>';
      listBox.appendChild(chip);
    });
  }
  function load(){
    setErr("加载中…");
    API.get("/api/workspaces/" + encodeURIComponent(wsId) + "/env-options").then(function(list){
      current = Array.isArray(list) ? list : []; render(current); setErr("");
    }).catch(function(ex){ setErr(ex.message || "加载失败，请关闭后重试", true); });
  }
  listBox.addEventListener("click", function(e){
    var del = e.target.closest("[data-env-del]");
    if(!del || busy) return;
    var name = current[Number(del.dataset.envDel)];
    if(!name) return;
    busy = true; del.disabled = true; setErr("删除中…");
    API.del("/api/workspaces/" + encodeURIComponent(wsId) + "/env-options?name=" + encodeURIComponent(name)).then(function(list){
      busy = false;
      current = Array.isArray(list) ? list : current.filter(function(x){ return x !== name; });
      render(current); setErr("");
      toast("已移除候选「" + name + "」", "fs");
      /* 已打开的环境输入框要重新取一次服务端字典 */
      window.dispatchEvent(new CustomEvent("ds:env-options-changed", { detail:{ workspaceId:wsId, force:true } }));
    }).catch(function(ex){
      busy = false; del.disabled = false;
      setErr(ex.message || "删除失败，请重试", true);
    });
  });
  layer.querySelector("form").addEventListener("submit", function(e){
    e.preventDefault(); UI.closeModal(layer);
  });
  render([]); load();
}
/* 字段候选：成员在各下拉里「＋ 新增」，空间主 / 管理员在设置 → 工作流 → 字段候选清理。
   内置预设只读展示，自定义候选可删；删除只影响候选建议，不改已落库的值。 */
var wfDictKind = "doc_type";
var wfDictData = {};
var wfDictBusy = false;

function wfDictKindLabel(kind){
  return KIND_META[kind] ? KIND_META[kind].label : kind;
}

function renderWfDictKinds(){
  var sel = $("wfDictKind");
  if(!sel) return;
  sel.innerHTML = Object.keys(KIND_META).map(function(kind){
    var custom = (wfDictData[kind] || []).length;
    return '<option value="' + kind + '">' + esc(KIND_META[kind].label) + " · " +
      (KIND_META[kind].presets.length + custom) + '</option>';
  }).join("");
  sel.value = wfDictKind;
}

function renderWfDictList(){
  var box = $("wfDictList");
  if(!box) return;
  var meta = KIND_META[wfDictKind];
  if(!meta) return;
  var custom = wfDictData[wfDictKind] || [];
  var canManage = canManageMemberLabels();
  var html = meta.presets.map(function(p){
    return '<div class="cfg-row dict-row"><span class="dict-name">' + esc(p[1]) + '</span>'
      + '<span class="tag tag-ghost">内置</span>'
      + '<span class="dict-lock" title="内置预设不可删除" aria-label="内置预设不可删除">' + icon("lock", 13) + '</span></div>';
  }).join("");
  custom.forEach(function(name){
    html += '<div class="cfg-row dict-row"><span class="dict-name">' + esc(name) + '</span>'
      + '<span class="tag tag-primary">自定义</span>'
      + (canManage
        ? '<button class="cc-act dan" type="button" data-wf-dict-del="' + esc(name) + '" aria-label="移除 ' + esc(name) + '" title="移除候选">' + icon("trash", 14) + '</button>'
        : '<span class="dict-lock" title="仅空间主或管理员可删除" aria-label="仅空间主或管理员可删除">' + icon("lock", 13) + '</span>')
      + '</div>';
  });
  box.innerHTML = html;
  $("wfDictCount").textContent = "共 " + (meta.presets.length + custom.length) + " 项 · 自定义 " + custom.length + " 项";
  $("wfDictAdd").hidden = !canManage;
  var hint = $("wfDictHint");
  hint.hidden = canManage;
  hint.textContent = canManage ? "" : "自定义候选由空间主或管理员清理；新增仍可在各下拉里点「＋ 新增」。";
}

function loadWfDict(){
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!wsId) return;
  var box = $("wfDictList");
  if(box) box.innerHTML = UI.skeletonRows(4);
  API.get("/api/workspaces/" + encodeURIComponent(wsId) + "/options").then(function(map){
    if(!rt.currentWs || rt.currentWs.id !== wsId) return;
    wfDictData = map || {};
    renderWfDictKinds();
    renderWfDictList();
  }).catch(function(ex){
    if(box) box.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}

function deleteWfDict(name){
  if(!canManageMemberLabels() || wfDictBusy || !name) return;
  var wsId = rt.currentWs.id;
  wfDictBusy = true;
  API.del("/api/workspaces/" + encodeURIComponent(wsId) + "/options?kind=" + encodeURIComponent(wfDictKind)
    + "&name=" + encodeURIComponent(name)).then(function(map){
    wfDictBusy = false;
    wfDictData = map || wfDictData;
    renderWfDictKinds();
    renderWfDictList();
    toast("已移除" + wfDictKindLabel(wfDictKind) + "候选「" + name + "」", "fs");
    window.dispatchEvent(new CustomEvent("ds:options-changed", { detail:{ workspaceId:wsId, force:true } }));
  }).catch(function(ex){
    wfDictBusy = false;
    toast(ex.message || "删除失败，请重试", "bad");
  });
}

function addWfDict(){
  if(!canManageMemberLabels()) return;
  var input = $("wfDictNewName");
  var name = String(input && input.value || "").replace(/\s+/g, " ").trim().slice(0, 12);
  if(!name){ toast("先输入候选名称", "warn"); if(input) input.focus(); return; }
  var kind = wfDictKind;
  addOption(kind, name).then(function(){
    if(input) input.value = "";
    if(wfDictKind === kind) loadWfDict();
  }).catch(function(){ /* 失败提示已由 addOption 给出 */ });
}

function initFieldsPane(){
  var box = $("set-fields");
  if(!box || box.__wired) return;
  box.__wired = true;
  box.addEventListener("change", function(e){
    var sel = e.target.closest("#wfDictKind");
    if(!sel) return;
    wfDictKind = sel.value;
    renderWfDictList();
  });
  box.addEventListener("click", function(e){
    if(e.target.closest("#wfDictAddBtn")){ addWfDict(); return; }
    var del = e.target.closest("[data-wf-dict-del]");
    if(del) deleteWfDict(del.dataset.wfDictDel);
  });
  box.addEventListener("keydown", function(e){
    if(e.key === "Enter" && e.target && e.target.id === "wfDictNewName"){ e.preventDefault(); addWfDict(); }
  });
}
wsMemberList.addEventListener("change", function(e){
  var sel = e.target.closest("[data-member-role]");
  if(!sel) return;
  var row = sel.closest("[data-mid]");
  if(!row) return;
  var userId = row.dataset.mid;
  var role = sel.value;
  sel.disabled = true;
  var st = saveStateAfter($("memFootText"), "memberRoleSaveState");
  UI.setSaveState(st, "saving", "保存中…");
  API.put("/api/workspaces/" + encodeURIComponent(rt.currentWs.id) + "/members/" +
    encodeURIComponent(userId) + "/role", { role: role }).then(function(){
    UI.setSaveState(st, "saved", "已保存 · " + UI.clockNow());
    toast("空间角色已改为「" + roleLabel(role) + "」", "fs");
    /* 改了自己的角色：当前空间角色已变，整页重载拿到新的权限口径 */
    if(rt.currentUser && userId === rt.currentUser.id){ window.location.reload(); return; }
    /* 角色影响矩阵的整行展示（全部项目 / 逐项目），旧缓存必须作废后再刷新 */
    rt.projectAccessCache = null;
    loadWsMemberList({silent:true});
    if(settingsTab === "members") loadProjectAccess();
  }).catch(function(ex){
    sel.disabled = false;
    sel.value = (rt.wsMembersCache || []).reduce(function(prev, m){
      return m.userId === userId ? (m.role || "member") : prev;
    }, "member");
    UI.setSaveState(st, "error", "保存失败，已恢复原角色");
    toast(ex.message || "空间角色修改失败", "bad");
  });
});
/* ---------- 项目可见范围摘要与分配抽屉 ---------- */
var ACCESS_OPTIONS = [
  { value:"write", label:"可参与" },
  { value:"test", label:"可测试" },
  { value:"read", label:"只读" },
  { value:"none", label:"不可见" }
];
/* 只写显式值；历史 pm/dev/qa 与空值都按「可参与」理解（与后端默认参与口径一致） */
function normalizeAccess(value){
  return (value === "read" || value === "none" || value === "write" || value === "test") ? value : "write";
}
function accessLabel(value){
  if(value === "none") return "不可见";
  if(value === "read") return "只读";
  if(value === "test") return "可测试";
  return "可参与";
}
/* 新成员按项目分配时缺记录即不可见；存量成员缺记录仍是默认参与 */
function defaultGrantFor(member){
  return member && member.projectAccessMode === "assigned" ? "none" : "write";
}
/* 显式 write/read/none 优先；缺记录与历史 pm/dev/qa 按成员模式回落（与后端 effectiveAccess 一致） */
function effectiveGrant(raw, member){
  return (raw === "write" || raw === "test" || raw === "read" || raw === "none") ? raw : defaultGrantFor(member);
}
function accessOptions(selected){
  return ACCESS_OPTIONS.map(function(o){
    return '<option value="' + o.value + '"' + (o.value === selected ? " selected" : "") + '>' + o.label + '</option>';
  }).join("");
}
function isPrivilegedRole(role){ return role === "owner" || role === "admin"; }
function accessKey(userId, projectId){ return userId + "|" + projectId; }
/* 权限数据统一入口：按发起时的空间落缓存，响应回来时空间已切换则不写缓存 */
function fetchAccessData(wsId){
  var base = "/api/workspaces/" + encodeURIComponent(wsId) + "/project-access";
  function fetchMembersPage(offset, acc, first){
    return API.get(base, { offset: offset, limit: 100 }).then(function(data){
      var fresh = data || {};
      var rows = fresh.members || [];
      acc = acc.concat(rows);
      if(first === null) first = fresh;
      if(fresh.membersHasMore) return fetchMembersPage(acc.length, acc, first);
      first.members = acc;
      first.membersTotal = typeof first.membersTotal === "number" ? first.membersTotal : acc.length;
      first.membersOffset = 0;
      first.membersLimit = acc.length;
      first.membersHasMore = false;
      first.wsId = wsId;
      if(rt.currentWs && rt.currentWs.id === wsId) rt.projectAccessCache = first;
      return first;
    });
  }
  return fetchMembersPage(0, [], null);
}
function loadProjectAccess(){
  var box = $("projectAccessWrap");
  if(!box || !rt.currentWs) return;
  var wsId = rt.currentWs.id;
  box.innerHTML = '<div class="foot-note">加载中…</div>';
  fetchAccessData(wsId).then(function(){
    if(!rt.currentWs || rt.currentWs.id !== wsId) return;
    renderProjectAccess();
  }).catch(function(ex){
    if(!rt.currentWs || rt.currentWs.id !== wsId) return;
    box.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}
/* 可见范围筛选：全部成员 / 只看例外；例外=与成员默认口径不同的单元格 */
var accessFilter = "all";
var accessQuery = "";
function memberHasAccessException(m){
  return (m.role || "member") === "member" && memberExceptionInfo(m).exceptions > 0;
}
function renderAccessCounts(){
  var members = (rt.projectAccessCache && rt.projectAccessCache.members) || [];
  var all = $("accessAllCount"), except = $("accessExceptCount");
  if(all) all.textContent = members.length;
  if(except) except.textContent = members.filter(memberHasAccessException).length;
}
function renderProjectAccess(){
  var box = $("projectAccessWrap");
  var data = rt.projectAccessCache;
  if(!box || !data) return;
  var members = data.members || [];
  var projects = data.projects || [];
  var summary = $("accessSummary");
  if(summary) summary.textContent = members.length + " 位成员 · " + projects.length + " 个项目";
  renderAccessCounts();
  if(!projects.length){
    box.innerHTML = UI.emptyState({
      icon:"folder", title:"还没有项目", text:"先在项目中创建项目，再回来配置成员的可见范围。"
    });
    return;
  }
  var q = (accessQuery || "").trim().toLowerCase();
  var rows = members.filter(function(m){
    if(accessFilter === "except" && !memberHasAccessException(m)) return false;
    if(!q) return true;
    return [m.displayName, m.username].some(function(v){
      return (v || "").toLowerCase().indexOf(q) !== -1;
    });
  });
  var readTotal = 0, noneTotal = 0, testTotal = 0;
  members.forEach(function(m){ var info = memberExceptionInfo(m); readTotal += info.read; noneTotal += info.none; testTotal += info.test; });
  var body = rows.length ? rows.map(function(m){
    var role = m.role || "member";
    var editable = role === "member";
    var action = editable
      ? '<button class="btn sm" type="button" data-access-assign="' + esc(m.userId) + '">分配项目</button>'
      : '<span class="tiny">自动全部可访问</span>';
    return '<tr data-access-mid="' + esc(m.userId) + '">' +
      '<td><span class="access-name">' + esc(m.displayName || m.username || m.userId) + '</span>' +
        '<span class="access-sub">@' + esc(m.username || "") + '</span></td>' +
      '<td><span class="tag ' + (role === "owner" ? "tag-primary" : "tag-ghost") + '">' + roleLabel(role) + '</span></td>' +
      '<td>' + projectAccessSummaryHTML(m) + '</td>' +
      '<td class="right">' + action + '</td></tr>';
  }).join("")
    : '<tr><td colspan="4"><div class="col-empty"><b>没有符合条件的成员</b><p>换个成员名称，或切回全部成员。</p></div></td></tr>';
  var foot = $("accessFootStats");
  if(foot) foot.textContent = readTotal + " 处只读 · " + testTotal + " 处可测试 · " + noneTotal + " 处不可见";
  box.innerHTML = '<table class="manager-tbl access-summary"><thead><tr>' +
    '<th>成员</th><th>空间角色</th><th>项目权限摘要</th><th class="right">操作</th>' +
    '</tr></thead><tbody>' + body + '</tbody></table>';
}
function projectAccessSummaryHTML(m){
  var role = m.role || "member";
  if(isPrivilegedRole(role)) return '<span class="tiny">全部项目</span>';
  if(role === "viewer") return '<span class="tiny">全部项目 · 只读</span>';
  var info = memberExceptionInfo(m);
  /* IA-2：先给「可见 / 不可见」两个能直接复述的数，再补总数；细分档位进 title 与右侧抽屉 */
  var visible = info.write + info.test + info.read;
  var detail = "可参与 " + info.write + " · 可测试 " + info.test + " · 只读 " + info.read + " · 不可见 " + info.none;
  var chips = ['<span class="member-chip c-visible" title="' + esc(detail) + '">可见 ' + visible + '</span>'];
  if(info.none) chips.push('<span class="member-chip c-none" title="' + esc(detail) + '">不可见 ' + info.none + '</span>');
  return '<div class="access-summary-chips">' + chips.join("") + '</div>' +
    '<span class="access-summary-note">共 ' + info.total + ' 个项目' +
      (info.exceptions ? ' · ' + info.exceptions + ' 处项目级覆盖' : '') + '</span>';
}
function syncAccessFilterButtons(){
  document.querySelectorAll("#set-access [data-access-filter]").forEach(function(b){
    b.setAttribute("aria-pressed", b.dataset.accessFilter === accessFilter ? "true" : "false");
  });
}
function setAccessFilter(next){
  accessFilter = next === "except" ? "except" : "all";
  syncAccessFilterButtons();
  if(rt.projectAccessCache) renderProjectAccess();
}
$("set-access") && $("set-access").addEventListener("click", function(e){
  var b = e.target.closest("[data-access-filter]");
  if(b) setAccessFilter(b.dataset.accessFilter);
});
$("accessSearch") && $("accessSearch").addEventListener("input", function(){
  accessQuery = $("accessSearch").value || "";
  if(rt.projectAccessCache) renderProjectAccess();
});
var accessDrawerState = null;
var ACCESS_ORDER = ["write", "test", "read", "none"];
function accessChevronSVG(){
  return '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg>';
}
function findAccessMember(userId){
  var data = rt.projectAccessCache;
  return data && (data.members || []).find(function(m){ return m.userId === userId; });
}
function accessProjectById(projectId){
  var data = rt.projectAccessCache;
  return ((data && data.projects) || []).find(function(p){ return p.id === projectId; });
}
function accessSetSelectOptions(selected){
  var html = '<option value="__unset"' + (!selected ? " selected" : "") + '>未设置</option>';
  ACCESS_ORDER.forEach(function(v){
    html += '<option value="' + v + '"' + (selected === v ? " selected" : "") + '>' + accessLabel(v) + '</option>';
  });
  return html;
}
function accessInheritLabel(set, setAccess, def){
  if(set && setAccess) return "跟随项目集：" + accessLabel(setAccess);
  return "跟随默认：" + accessLabel(def);
}
function accessProjectSelectOptions(set, setAccess, def, override){
  var html = '<option value="__inherit"' + (!override ? " selected" : "") + '>' +
    esc(accessInheritLabel(set, setAccess, def)) + '</option>';
  ACCESS_ORDER.forEach(function(v){
    html += '<option value="' + v + '"' + (override === v ? " selected" : "") + '>' + accessLabel(v) + '</option>';
  });
  return html;
}
function accessSelectClass(effective, inherited){
  return inherited ? "is-inherit" : ("is-" + (effective || "write"));
}
/* 汇总当前成员的「项目集默认 + 项目级覆盖」，用于按项目集分组渲染 */
function accessDrawerGroups(state){
  var data = rt.projectAccessCache || {};
  var projects = data.projects || [];
  var sets = data.sets || [];
  var setMap = accessSetGrantMap(state.userId);
  var overrides = accessOverrideMap(state.userId);
  var def = defaultGrantFor(state.member);
  var setIds = {};
  sets.forEach(function(s){ setIds[s.id] = true; });
  var groups = sets.map(function(s){
    return { set:s, access:(setMap[s.id] || ""), projects:projects.filter(function(p){ return p.setId === s.id; }) };
  }).filter(function(g){ return g.projects.length; });
  var ungrouped = projects.filter(function(p){ return !p.setId || !setIds[p.setId]; });
  return { groups:groups, ungrouped:ungrouped, overrides:overrides, setMap:setMap, def:def, projects:projects };
}
function accessProjectRowHTML(project, set, setAccess, overrides, def){
  var override = overrides[project.id] || "";
  var overridden = !!override;
  var inherited = setAccess || def;
  var effective = overridden ? override : inherited;
  var sub;
  if(overridden){
    sub = "项目级覆盖 · 优先于" + (set && setAccess ? "项目集「" + esc(set.name) + "」" : "成员默认口径");
  } else if(set && setAccess){
    sub = "继承自项目集「" + esc(set.name) + "」";
  } else if(set){
    sub = "项目集未设置 · 跟随成员默认口径";
  } else {
    sub = "未归入项目集 · 跟随成员默认口径";
  }
  var code = project.code || project.key || project.id;
  return '<div class="project-row' + (overridden ? " overridden" : "") + '">' +
    '<div class="project-name"><div class="nm"><b title="' + esc(project.name) + '">' + esc(project.name) + '</b>' +
      '<span class="code">' + esc(code) + '</span>' +
      (overridden ? '<span class="override-tag">覆盖</span>' : '') +
    '</div><small>' + sub + '</small></div>' +
    '<select class="access-select ' + accessSelectClass(effective, !overridden) + '" ' +
      'data-access-set="' + esc(set ? set.id : "__ungrouped") + '" data-access-project="' + esc(project.id) + '" ' +
      'aria-label="' + esc(project.name + " 的权限") + '">' +
      accessProjectSelectOptions(set, setAccess, def, override) + '</select></div>';
}
function accessSetGroupHTML(state, set, setAccess, allProjects, visible, hideEmpty, overrides, def){
  if(hideEmpty && !visible.length) return "";
  var total = allProjects.length;
  var overrideCount = allProjects.filter(function(p){ return !!overrides[p.id]; }).length;
  var inheritCount = total - overrideCount;
  var open = state.open[set.id] !== false;
  var note = overrideCount
    ? '<div class="set-note"><span>' + overrideCount + ' 个项目级覆盖' +
        (setAccess ? "不受项目集变更影响" : "优先于成员默认口径") + '</span>' +
        '<button type="button" data-access-clear-set="' + esc(set.id) + '">' +
        (setAccess ? "全部改为跟随" : "全部恢复默认") + '</button></div>'
    : "";
  var rows = visible.map(function(p){ return accessProjectRowHTML(p, set, setAccess, overrides, def); }).join("");
  return '<section class="set-group" style="--set-color:' + esc(set.color || "#2563EB") + '">' +
    '<div class="set-head">' +
      '<button class="set-toggle" type="button" data-access-toggle-set="' + esc(set.id) + '" aria-expanded="' + (open ? "true" : "false") + '" aria-label="展开或收起项目集">' + accessChevronSVG() + '</button>' +
      '<span class="set-dot"></span>' +
      '<div class="set-title"><b>' + esc(set.name) + '</b><span>' + total + ' 个项目 · ' + inheritCount + ' 跟随 · ' + overrideCount + ' 覆盖</span></div>' +
      '<label class="set-access"><span>项目集默认</span><select class="access-select ' + (setAccess ? "is-" + setAccess : "is-unset") + '" data-access-set-grant="' + esc(set.id) + '" aria-label="' + esc(set.name + " 的项目集默认权限") + '">' + accessSetSelectOptions(setAccess) + '</select></label>' +
    '</div>' + note +
    '<div class="set-body"' + (open ? "" : " hidden") + '>' + rows + '</div></section>';
}
function accessUngroupedHTML(state, allProjects, visible, hideEmpty, overrides, def){
  if(hideEmpty && !visible.length) return "";
  var total = allProjects.length;
  var overrideCount = allProjects.filter(function(p){ return !!overrides[p.id]; }).length;
  var open = state.open.__ungrouped !== false;
  var note = overrideCount
    ? '<div class="set-note"><span>' + overrideCount + ' 个项目级覆盖</span>' +
        '<button type="button" data-access-clear-set="__ungrouped">全部恢复默认</button></div>'
    : "";
  var rows = visible.map(function(p){ return accessProjectRowHTML(p, null, "", overrides, def); }).join("");
  return '<section class="set-group neutral">' +
    '<div class="set-head">' +
      '<button class="set-toggle" type="button" data-access-toggle-set="__ungrouped" aria-expanded="' + (open ? "true" : "false") + '" aria-label="展开或收起未分组项目">' + accessChevronSVG() + '</button>' +
      '<span class="set-dot"></span>' +
      '<div class="set-title"><b>未分组项目</b><span>' + total + ' 个项目 · 只能逐个项目设置</span></div>' +
    '</div>' + note +
    '<div class="set-body"' + (open ? "" : " hidden") + '>' + rows + '</div></section>';
}
function openProjectAccessDrawer(userId){
  if(!rt.currentWs) return;
  var wsId = rt.currentWs.id;
  var member = findAccessMember(userId);
  if(!rt.projectAccessCache || rt.projectAccessCache.wsId !== wsId || !member){
    fetchAccessData(wsId).then(function(){
      if(rt.currentWs && rt.currentWs.id === wsId) openProjectAccessDrawer(userId);
    }).catch(function(ex){ toast(ex.message || "项目可见范围加载失败", "bad"); });
    return;
  }
  if((member.role || "member") !== "member") return;
  if(accessDrawerState) UI.closeModal(accessDrawerState.layer);
  var layer = document.createElement("div");
  layer.className = "modal-layer side access-assign-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  var titleId = "accessAssignTitle" + Date.now();
  layer.setAttribute("aria-labelledby", titleId);
  var who = member.displayName || member.username || userId;
  layer.innerHTML = '<div class="sheet access-assign-sheet">' +
    '<div class="sheet-head"><div><h2 id="' + titleId + '">分配项目</h2>' +
      '<div class="desc">' + esc(who) + ' · ' + esc(member.username || "") + '</div></div>' +
      '<button class="icon-btn" type="button" data-access-close aria-label="关闭">×</button></div>' +
    '<div class="access-assign-tools">' +
      '<label class="tf-search"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="8.6" cy="8.6" r="5.2"/><path d="m12.6 12.6 3.4 3.4"/></svg>' +
        '<input type="search" data-access-project-search placeholder="搜索项目名称或编号" aria-label="搜索项目" autocomplete="off" /></label>' +
      '<div class="access-assign-filters"><div class="seg mini" role="group" aria-label="项目范围">' +
        '<button type="button" data-access-project-filter="all" aria-pressed="true">全部 <span data-access-project-all></span></button>' +
        '<button type="button" data-access-project-filter="except" aria-pressed="false">只看例外 <span data-access-project-except></span></button>' +
      '</div><button class="btn link sm" type="button" data-access-reset>恢复默认</button></div>' +
      '<p class="access-rule-hint"><b>项目集设置只影响「跟随项目集」的项目</b>；单独改过的项目保持项目级覆盖，不会被项目集变更覆盖。</p>' +
    '</div>' +
    '<div class="access-drawer-summary" data-access-summary aria-live="polite"></div>' +
    '<div class="sheet-body access-assign-body"><div class="access-assign-list"></div></div>' +
    '<div class="sheet-foot"><span class="access-save-state" data-access-save-state role="status">所有改动已保存</span>' +
      '<span class="spacer"></span><button class="btn primary" type="button" data-access-close>完成</button></div></div>';
  document.body.appendChild(layer);
  var state = { layer:layer, wsId:wsId, cache:rt.projectAccessCache, userId:userId, member:member,
    query:"", filter:"all", open:{}, busy:false, closed:false };
  accessDrawerState = state;
  layer.__uiOnClose = function(){ state.closed = true; if(accessDrawerState === state) accessDrawerState = null; };
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-access-close]")){ UI.closeModal(layer); return; }
    var filterBtn = e.target.closest("[data-access-project-filter]");
    if(filterBtn){ state.filter = filterBtn.dataset.accessProjectFilter; renderProjectAccessDrawer(); return; }
    var toggle = e.target.closest("[data-access-toggle-set]");
    if(toggle){ var gid = toggle.dataset.accessToggleSet; state.open[gid] = (state.open[gid] === false); renderProjectAccessDrawer(); return; }
    var clear = e.target.closest("[data-access-clear-set]");
    if(clear){ confirmClearSetOverrides(state, clear.dataset.accessClearSet); return; }
    if(e.target.closest("[data-access-reset]")) confirmResetAllAccess(state);
  });
  layer.addEventListener("input", function(e){
    if(!e.target.matches("[data-access-project-search]")) return;
    state.query = e.target.value || "";
    renderProjectAccessDrawer();
  });
  layer.addEventListener("change", function(e){
    var setSel = e.target.closest("[data-access-set-grant]");
    if(setSel){ saveSetAccess(state, setSel.dataset.accessSetGrant, setSel.value); return; }
    var projSel = e.target.closest("[data-access-project]");
    if(projSel){ saveProjectAccessInDrawer(state, projSel.dataset.accessProject, projSel.value); }
  });
  UI.openModal(layer);
  renderProjectAccessDrawer();
  var search = layer.querySelector("[data-access-project-search]");
  if(search) search.focus();
}
function setAccessDrawerBusy(state, busy){
  state.busy = busy;
  state.layer.querySelectorAll("select, [data-access-reset], [data-access-close], [data-access-clear-set], [data-access-toggle-set]").forEach(function(el){ el.disabled = busy; });
}
function setAccessSaveState(state, text, kind){
  var el = state.layer.querySelector("[data-access-save-state]");
  if(el){ el.textContent = text; el.setAttribute("data-kind", kind || "saved"); }
}
function renderProjectAccessDrawer(){
  var state = accessDrawerState;
  if(!state || state.closed) return;
  if(!rt.projectAccessCache || rt.projectAccessCache.wsId !== state.wsId) return;
  state.cache = rt.projectAccessCache;
  var g = accessDrawerGroups(state);
  var projects = g.projects, def = g.def, overrides = g.overrides, setMap = g.setMap;
  var onlyExcept = state.filter === "except";
  var q = (state.query || "").trim().toLowerCase();
  function match(p){
    if(!q) return true;
    return [p.name, p.code, p.key, p.id].some(function(v){ return (v || "").toLowerCase().indexOf(q) !== -1; });
  }
  function visible(list){
    return list.filter(function(p){ if(onlyExcept && !overrides[p.id]) return false; return match(p); });
  }
  var total = projects.length;
  var overrideTotal = projects.filter(function(p){ return !!overrides[p.id]; }).length;
  var counts = { write:0, test:0, read:0, none:0 };
  projects.forEach(function(p){ var v = accessEffective(p, overrides, setMap, def); counts[v] = (counts[v] || 0) + 1; });

  state.layer.querySelectorAll("[data-access-project-filter]").forEach(function(b){
    b.setAttribute("aria-pressed", b.dataset.accessProjectFilter === state.filter ? "true" : "false");
  });
  var allCount = state.layer.querySelector("[data-access-project-all]");
  var exceptEl = state.layer.querySelector("[data-access-project-except]");
  if(allCount) allCount.textContent = total;
  if(exceptEl) exceptEl.textContent = overrideTotal;
  var desc = state.layer.querySelector(".desc");
  if(desc) desc.textContent = (state.member.displayName || state.member.username || state.userId) + " · " +
    total + " 个项目，" + overrideTotal + " 处项目级覆盖";
  var summary = state.layer.querySelector("[data-access-summary]");
  if(summary) summary.innerHTML = '<span class="sum-label">有效权限</span>' +
    '<span class="sum-chip w"><i></i>可参与 ' + counts.write + '</span>' +
    '<span class="sum-chip t"><i></i>可测试 ' + counts.test + '</span>' +
    '<span class="sum-chip r"><i></i>只读 ' + counts.read + '</span>' +
    '<span class="sum-chip n"><i></i>不可见 ' + counts.none + '</span>' +
    '<span class="sum-chip o"><i></i>项目级覆盖 ' + overrideTotal + '</span>';

  var list = state.layer.querySelector(".access-assign-list");
  if(!list) return;
  var hideEmpty = onlyExcept || !!q;
  var html = "", visibleTotal = 0;
  g.groups.forEach(function(group){
    var vis = visible(group.projects);
    visibleTotal += vis.length;
    html += accessSetGroupHTML(state, group.set, group.access, group.projects, vis, hideEmpty, overrides, def);
  });
  if(g.ungrouped.length){
    var uv = visible(g.ungrouped);
    visibleTotal += uv.length;
    html += accessUngroupedHTML(state, g.ungrouped, uv, hideEmpty, overrides, def);
  }
  if(!visibleTotal){
    list.innerHTML = UI.emptyState({
      compact:true, icon:"search",
      title: onlyExcept ? "没有项目级覆盖" : "没有匹配的项目",
      text: onlyExcept ? "所有项目都跟随项目集或成员默认口径。" : "换个项目名称或编号，或切回全部项目。"
    });
  } else {
    list.innerHTML = html;
  }
}
/* 保存后统一从服务端重取：项目集展开会改动多个项目行，本地补丁无法准确反映 origin */
function refreshAccessDrawer(state){
  var wsId = state.wsId;
  return fetchAccessData(wsId).then(function(){
    if(state.closed || accessDrawerState !== state) return;
    if(!rt.currentWs || rt.currentWs.id !== wsId) return;
    var m = findAccessMember(state.userId);
    if(m) state.member = m;
    renderProjectAccessDrawer();
    renderProjectAccess();
    loadWsMemberList({ silent:true });
  });
}
function saveSetAccess(state, setId, rawValue){
  if(!state || state.closed || state.busy) return;
  var value = rawValue === "__unset" ? "" : rawValue;
  setAccessDrawerBusy(state, true);
  setAccessSaveState(state, "正在保存…", "saving");
  return API.put("/api/workspaces/" + encodeURIComponent(state.wsId) +
      "/members/" + encodeURIComponent(state.userId) + "/set-access", { setId:setId, access:value })
    .then(function(){ return refreshAccessDrawer(state); })
    .then(function(){
      if(state.closed || accessDrawerState !== state) return;
      setAccessSaveState(state, "所有改动已保存", "saved");
      var set = ((rt.projectAccessCache && rt.projectAccessCache.sets) || []).find(function(s){ return s.id === setId; });
      toast((set ? "项目集「" + set.name + "」" : "项目集") +
        (value ? "默认权限已设为「" + accessLabel(value) + "」" : "已取消统一设置"));
    }).catch(function(ex){
      if(state.closed || accessDrawerState !== state) return;
      setAccessSaveState(state, ex.message || "保存失败，请重试", "error");
      toast(ex.message || "保存失败", "bad");
      renderProjectAccessDrawer();
    }).then(function(){
      if(!state.closed && accessDrawerState === state) setAccessDrawerBusy(state, false);
    });
}
function saveProjectAccessInDrawer(state, projectId, rawValue){
  if(!state || state.closed || state.busy) return;
  var project = accessProjectById(projectId);
  var setMap = accessSetGrantMap(state.userId);
  var setAccess = project && project.setId ? (setMap[project.setId] || "") : "";
  var def = defaultGrantFor(state.member);
  var inherited = setAccess || def;
  var access = (rawValue === "__inherit" || rawValue === inherited) ? "" : rawValue;
  setAccessDrawerBusy(state, true);
  setAccessSaveState(state, "正在保存…", "saving");
  return API.put("/api/workspaces/" + encodeURIComponent(state.wsId) + "/project-access", {
    userId:state.userId, projectId:projectId, access:access
  }).then(function(){ return refreshAccessDrawer(state); })
    .then(function(){
      if(state.closed || accessDrawerState !== state) return;
      setAccessSaveState(state, "所有改动已保存", "saved");
      var name = project ? project.name : "项目";
      toast(access ? "「" + name + "」已设为「" + accessLabel(access) + "」（项目级覆盖）" : "「" + name + "」已恢复跟随");
    }).catch(function(ex){
      if(state.closed || accessDrawerState !== state) return;
      setAccessSaveState(state, ex.message || "保存失败，请重试", "error");
      toast(ex.message || "保存失败", "bad");
      renderProjectAccessDrawer();
    }).then(function(){
      if(!state.closed && accessDrawerState === state) setAccessDrawerBusy(state, false);
    });
}
function overriddenProjectIdsInSet(state, setId){
  var data = rt.projectAccessCache || {};
  var projects = data.projects || [];
  var sets = data.sets || [];
  var overrides = accessOverrideMap(state.userId);
  var setIds = {};
  sets.forEach(function(s){ setIds[s.id] = true; });
  return projects.filter(function(p){
    if(!overrides[p.id]) return false;
    if(setId === "__ungrouped") return !p.setId || !setIds[p.setId];
    return p.setId === setId;
  }).map(function(p){ return p.id; });
}
function confirmClearSetOverrides(state, setId){
  if(!state || state.closed || state.busy) return;
  var data = rt.projectAccessCache || {};
  var sets = data.sets || [];
  var set = setId === "__ungrouped" ? null : sets.find(function(s){ return s.id === setId; });
  var ids = overriddenProjectIdsInSet(state, setId);
  if(!ids.length){ setAccessSaveState(state, "没有需要清除的项目级覆盖", "saved"); return; }
  var setAccess = set ? (accessSetGrantMap(state.userId)[setId] || "") : "";
  var target = setAccess ? "改为跟随项目集「" + accessLabel(setAccess) + "」"
    : "恢复成员默认口径（" + accessLabel(defaultGrantFor(state.member)) + "）";
  UI.showConfirm({
    title: setAccess ? "改为跟随项目集？" : "恢复成员默认口径？",
    msg: (set ? "「" + (set.name || "") + "」的 " : "未分组项目的 ") + ids.length + " 个项目级覆盖将" + target + "。",
    okText: "确认"
  }).then(function(ok){ if(ok) applyClearSetOverrides(state, ids); });
}
function applyClearSetOverrides(state, ids){
  setAccessDrawerBusy(state, true);
  setAccessSaveState(state, "正在保存…", "saving");
  return API.put("/api/workspaces/" + encodeURIComponent(state.wsId) + "/members/batch-project-access", {
    userIds:[state.userId], grants: ids.map(function(id){ return { projectId:id, access:"" }; })
  }).then(function(){ return refreshAccessDrawer(state); })
    .then(function(){
      if(state.closed || accessDrawerState !== state) return;
      setAccessSaveState(state, "所有改动已保存", "saved");
      toast("已清除 " + ids.length + " 个项目级覆盖");
    }).catch(function(ex){
      if(state.closed || accessDrawerState !== state) return;
      setAccessSaveState(state, ex.message || "保存失败，请重试", "error");
      toast(ex.message || "保存失败", "bad");
      renderProjectAccessDrawer();
    }).then(function(){
      if(!state.closed && accessDrawerState === state) setAccessDrawerBusy(state, false);
    });
}
function confirmResetAllAccess(state){
  if(!state || state.closed || state.busy) return;
  var total = ((rt.projectAccessCache && rt.projectAccessCache.projects) || []).length;
  UI.showConfirm({
    title: "恢复全部默认？",
    msg: "将清除所有项目集设置和项目级覆盖，" + total + " 个项目回到成员默认口径（" +
      accessLabel(defaultGrantFor(state.member)) + "）。此操作只影响该成员的项目权限。",
    okText: "恢复默认"
  }).then(function(ok){ if(ok) resetAllAccess(state); });
}
function resetAllAccess(state){
  var data = rt.projectAccessCache || {};
  var sets = data.sets || [];
  var projects = data.projects || [];
  var setMap = accessSetGrantMap(state.userId);
  var overrides = accessOverrideMap(state.userId);
  var setIdsToClear = sets.filter(function(s){ return setMap[s.id]; }).map(function(s){ return s.id; });
  var projectIds = projects.filter(function(p){ return overrides[p.id]; }).map(function(p){ return p.id; });
  if(!setIdsToClear.length && !projectIds.length){ setAccessSaveState(state, "当前已符合默认口径", "saved"); return; }
  setAccessDrawerBusy(state, true);
  setAccessSaveState(state, "正在恢复默认…", "saving");
  var chain = Promise.resolve();
  setIdsToClear.forEach(function(setId){
    chain = chain.then(function(){
      return API.put("/api/workspaces/" + encodeURIComponent(state.wsId) +
        "/members/" + encodeURIComponent(state.userId) + "/set-access", { setId:setId, access:"" });
    });
  });
  if(projectIds.length){
    chain = chain.then(function(){
      return API.put("/api/workspaces/" + encodeURIComponent(state.wsId) + "/members/batch-project-access", {
        userIds:[state.userId], grants: projectIds.map(function(id){ return { projectId:id, access:"" }; })
      });
    });
  }
  return chain.then(function(){ return refreshAccessDrawer(state); })
    .then(function(){
      if(state.closed || accessDrawerState !== state) return;
      setAccessSaveState(state, "已恢复默认口径", "saved");
      toast("已恢复为默认项目权限");
    }).catch(function(ex){
      if(state.closed || accessDrawerState !== state) return;
      setAccessSaveState(state, ex.message || "恢复失败，请重试", "error");
      toast(ex.message || "恢复失败", "bad");
      /* 恢复是多请求串行执行，中途失败时服务端可能已改一部分，重新拉取避免本地缓存与实际不一致 */
      refreshAccessDrawer(state).catch(function(){ renderProjectAccessDrawer(); });
    }).then(function(){
      if(!state.closed && accessDrawerState === state) setAccessDrawerBusy(state, false);
    });
}
$("set-access") && $("set-access").addEventListener("click", function(e){
  var assign = e.target.closest("[data-access-assign]");
  if(assign) openProjectAccessDrawer(assign.dataset.accessAssign);
});
/* ---------- 档位能力矩阵（可参与 / 可测试各能做什么） ---------- */
var accessCapData = null;
var accessCapBusy = false;
function canManageAccessPolicy(){
  var role = rt.currentWs && rt.currentWs.myRole;
  return role === "owner" || role === "admin";
}
function loadAccessCapCfg(){
  var box = $("accessCapWrap");
  if(!box || !rt.currentWs) return;
  var wsId = rt.currentWs.id;
  box.innerHTML = '<div class="foot-note">加载中…</div>';
  API.get("/api/workspaces/" + encodeURIComponent(wsId) + "/access-policy").then(function(data){
    if(!rt.currentWs || rt.currentWs.id !== wsId) return;
    accessCapData = data || null;
    applyAccessPolicyToRuntime(accessCapData);
    renderAccessCapCfg();
  }).catch(function(ex){
    if(!rt.currentWs || rt.currentWs.id !== wsId) return;
    box.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
    if($("btnAccessCapSave")) $("btnAccessCapSave").disabled = true;
  });
}
function sameCapList(a, b){
  a = a || []; b = b || [];
  if(a.length !== b.length) return false;
  return a.every(function(v){ return b.indexOf(v) >= 0; });
}
function accessCapIsDefault(){
  var d = accessCapData && accessCapData.defaults;
  var t = accessCapData && accessCapData.tiers;
  if(!d || !t) return true;
  return sameCapList(d.write, t.write) && sameCapList(d.test, t.test);
}
function renderAccessCapState(){
  var el = $("accessCapState");
  if(!el) return;
  if(!accessCapData){ el.textContent = ""; return; }
  var state = accessCapIsDefault() ? "当前为默认配置" : "当前为自定义配置";
  el.textContent = canManageAccessPolicy() ? state : state + "（仅空间主、管理员可修改）";
}
function renderAccessCapCfg(){
  var box = $("accessCapWrap");
  if(!box) return;
  var data = accessCapData;
  if(!data || !data.options || !data.options.length){
    box.innerHTML = '<div class="foot-note">没有可配置的能力项。</div>';
    renderAccessCapState();
    return;
  }
  var canManage = canManageAccessPolicy();
  var tiers = data.tiers || {};
  var write = tiers.write || [];
  var test = tiers.test || [];
  var rows = data.options.map(function(opt){
    var wChecked = write.indexOf(opt.value) >= 0;
    var tChecked = test.indexOf(opt.value) >= 0;
    var wLocked = opt.value === "edit_workitem";
    return '<tr data-cap-row="' + esc(opt.value) + '">' +
      '<td><span class="access-cap-name">' + esc(opt.label) + '</span>' +
        '<span class="access-cap-desc">' + esc(opt.description || "") + '</span></td>' +
      '<td class="access-cap-col"><input type="checkbox" data-cap-tier="write"' +
        (wChecked ? " checked" : "") + (wLocked || !canManage ? " disabled" : "") +
        (wLocked ? ' aria-label="可参与必选"' : '') + ' /></td>' +
      '<td class="access-cap-col"><input type="checkbox" data-cap-tier="test"' +
        (tChecked ? " checked" : "") + (!canManage ? " disabled" : "") + ' /></td>' +
    '</tr>';
  }).join("");
  box.innerHTML = '<table class="manager-tbl access-cap-table"><thead><tr>' +
    '<th>能力</th><th class="access-cap-col">可参与</th><th class="access-cap-col">可测试</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table>';
  if($("btnAccessCapSave")) $("btnAccessCapSave").disabled = !canManage || accessCapBusy;
  if($("btnAccessCapReset")) $("btnAccessCapReset").disabled = !canManage || accessCapBusy;
  renderAccessCapState();
}
function collectAccessCapTier(tier){
  var box = $("accessCapWrap");
  if(!box) return [];
  return Array.prototype.slice.call(box.querySelectorAll('[data-cap-tier="' + tier + '"]'))
    .filter(function(input){ return input.checked; })
    .map(function(input){ return input.closest("[data-cap-row]").dataset.capRow; });
}
function saveAccessCapCfg(tiers, okMsg){
  if(!rt.currentWs || accessCapBusy || !canManageAccessPolicy()) return;
  accessCapBusy = true;
  if($("btnAccessCapSave")) $("btnAccessCapSave").disabled = true;
  API.put("/api/workspaces/" + encodeURIComponent(rt.currentWs.id) + "/access-policy", { tiers: tiers })
    .then(function(data){
      accessCapBusy = false;
      accessCapData = data || accessCapData;
      applyAccessPolicyToRuntime(accessCapData);
      renderAccessCapCfg();
      toast(okMsg || "档位能力已保存", "fs");
    }).catch(function(ex){
      accessCapBusy = false;
      renderAccessCapCfg();
      toast(ex.message || "保存失败", "bad");
    });
}
function submitAccessCapCfg(){
  var tiers = { write: collectAccessCapTier("write"), test: collectAccessCapTier("test") };
  if(tiers.write.indexOf("edit_workitem") < 0) tiers.write.push("edit_workitem");
  saveAccessCapCfg(tiers);
}
function resetAccessCapCfg(){
  if(!rt.currentWs || accessCapBusy || !canManageAccessPolicy() || !accessCapData) return;
  var defaults = accessCapData.defaults || {};
  saveAccessCapCfg({
    write: (defaults.write || []).slice(),
    test: (defaults.test || []).slice()
  }, "已恢复默认档位能力");
}
if($("btnAccessCapSave")) $("btnAccessCapSave").addEventListener("click", submitAccessCapCfg);
if($("btnAccessCapReset")) $("btnAccessCapReset").addEventListener("click", resetAccessCapCfg);
/* ---------- 项目权限三态选择（邀请预分配 / 成员分配共用） ----------
   每次打开弹窗开一个会话：记下发起时的空间与成员、递增序号。
   加载完成前「保存」不可点；旧会话的异步结果（连点、切空间、换成员）一律丢弃，
   避免把 A 成员的草稿提交到 B 成员，或在项目没加载完时提交空授权。 */
var grantSeq = 0;
var grantSession = null;
function startGrantSession(kind, member, okBtn){
  grantSeq++;
  grantSession = {
    seq: grantSeq, kind: kind, wsId: rt.currentWs.id,
    member: member || null, ready: false, busy: false,
    projects: [], draft: {}, okBtn: okBtn || null
  };
  if(okBtn) okBtn.disabled = true;
  return grantSession;
}
function isLiveSession(session){
  return !!session && grantSession === session && !!rt.currentWs && rt.currentWs.id === session.wsId;
}
function markSessionReady(session){
  session.ready = true;
  if(session.okBtn) session.okBtn.disabled = false;
}
function grantButtons(value){
  return ACCESS_OPTIONS.map(function(o){
    return '<button type="button" data-grant-access="' + o.value + '"' +
      (o.value === value ? ' aria-pressed="true"' : '') + '>' + o.label + '</button>';
  }).join("");
}
function countGrants(session){
  var write = 0, read = 0, test = 0;
  session.projects.forEach(function(p){
    if(session.draft[p.id] === "write") write++;
    else if(session.draft[p.id] === "test") test++;
    else if(session.draft[p.id] === "read") read++;
  });
  return { write: write, read: read, test: test };
}
function updateGrantSummary(summaryEl){
  var session = grantSession;
  if(!session || !summaryEl) return;
  var c = countGrants(session);
  summaryEl.textContent = "可见 " + (c.write + c.test + c.read) + "/" + session.projects.length + " 个项目" +
    " · 可参与 " + c.write + (c.test ? " · 可测试 " + c.test : "") + " · 只读 " + c.read;
}
function renderGrantPicker(listEl, summaryEl){
  var session = grantSession;
  if(!session) return;
  if(!session.projects.length){
    listEl.innerHTML = '<div class="foot-note">当前空间还没有项目</div>';
    summaryEl.textContent = "暂无项目可分配";
    return;
  }
  listEl.innerHTML = session.projects.map(function(p){
    return '<div class="grant-row" data-grant-pid="' + esc(p.id) + '">' +
      '<span class="nm" title="' + esc(p.name) + '">' + esc(p.name) + '</span>' +
      '<span class="seg mini">' + grantButtons(session.draft[p.id] || "none") + '</span>' +
    '</div>';
  }).join("");
  updateGrantSummary(summaryEl);
}
function onGrantClick(e, summaryEl){
  var session = grantSession;
  if(!session || !session.ready || session.busy) return;
  var btn = e.target.closest("[data-grant-access]");
  if(!btn) return;
  var row = btn.closest("[data-grant-pid]");
  if(!row) return;
  session.draft[row.dataset.grantPid] = btn.dataset.grantAccess;
  row.querySelectorAll("[data-grant-access]").forEach(function(b){
    b.setAttribute("aria-pressed", b === btn ? "true" : "false");
  });
  updateGrantSummary(summaryEl);
}
function grantLoadFailed(session, listEl, ex){
  if(!isLiveSession(session)) return;
  listEl.innerHTML = '<div class="foot-note">项目加载失败：' + esc((ex && ex.message) || "网络异常") +
    '。请关闭后重试。</div>';
}
function openInviteCreate(){
  if(!rt.currentWs) return;
  var dlg = $("dlgInviteCreate");
  if(!dlg) return;
  var session = startGrantSession("invite", null, $("dlgInviteCreateOk"));
  var list = $("inviteGrantList");
  var summary = $("inviteGrantSummary");
  var targetInput = $("inviteTargetEmail");
  if(targetInput){
    targetInput.value = "";
    targetInput.removeAttribute("aria-invalid");
    targetInput.closest(".field").classList.remove("invalid");
  }
  if($("inviteTypeHint")) $("inviteTypeHint").textContent = "链接 7 天有效，可多人使用，也可随时撤销";
  list.innerHTML = UI.skeletonRows(2);
  summary.textContent = "加载项目中…";
  UI.openModal(dlg);
  /* 每次打开都取最新项目列表：期间可能有人新建或删除项目 */
  fetchAccessData(session.wsId).then(function(data){
    if(!isLiveSession(session)) return;
    session.projects = data.projects || [];
    session.projects.forEach(function(p){ session.draft[p.id] = "none"; });
    renderGrantPicker(list, summary);
    markSessionReady(session);
  }).catch(function(ex){ grantLoadFailed(session, list, ex); });
}
function grantCountText(c){
  var parts = [];
  if(c.write) parts.push("可参与 " + c.write + " 个");
  if(c.test) parts.push("可测试 " + c.test + " 个");
  if(c.read) parts.push("只读 " + c.read + " 个");
  return parts.join("、") + "项目";
}
function submitInvite(){
  var session = grantSession;
  var btn = $("dlgInviteCreateOk");
  if(!btn || btn.disabled || !session || session.kind !== "invite" || !session.ready || session.busy) return;
  if(!isLiveSession(session)) return;
  var targetInput = $("inviteTargetEmail");
  var targetEmail = targetInput ? targetInput.value.trim() : "";
  if(targetEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)){
    if(targetInput){
      targetInput.setAttribute("aria-invalid", "true");
      targetInput.closest(".field").classList.add("invalid");
      targetInput.focus();
    }
    return;
  }
  session.busy = true;
  btn.disabled = true;
  var grants = session.projects.filter(function(p){
    return session.draft[p.id] === "write" || session.draft[p.id] === "test" || session.draft[p.id] === "read";
  }).map(function(p){
    return { projectId: p.id, access: session.draft[p.id] };
  });
  var counts = countGrants(session);
  var payload = { grants: grants };
  if(targetEmail) payload.targetEmail = targetEmail;
  API.post("/api/workspaces/" + encodeURIComponent(session.wsId) + "/invites", payload)
    .then(function(res){
      if(isLiveSession(session)) UI.closeModal($("dlgInviteCreate"));
      var usage = res && res.targeted
        ? ("仅限 " + targetEmail + " 使用，无账号可凭链接自助注册")
        : "通用链接可多人使用，对方需先有账号";
      copyToClipboard(inviteLink(res.id), "邀请链接已复制（" + usage + "；" +
        (grants.length ? ("加入后" + grantCountText(counts)) : "加入后暂无项目权限，需在成员列表再分配") + "）");
      if(rt.currentWs && rt.currentWs.id === session.wsId) loadInvites({silent:true});
    }).catch(function(ex){
      toast(ex.message || "生成失败", "bad");
    }).then(function(){
      session.busy = false;
      if(isLiveSession(session)) btn.disabled = false;
    });
}
(function wireGrantDialogs(){
  var inviteDlg = $("dlgInviteCreate");
  if(inviteDlg){
    ["dlgInviteCreateX", "dlgInviteCreateCancel"].forEach(function(id){
      if($(id)) $(id).addEventListener("click", function(){ UI.closeModal(inviteDlg); });
    });
    if($("dlgInviteCreateOk")) $("dlgInviteCreateOk").addEventListener("click", submitInvite);
    if($("inviteTargetEmail")) $("inviteTargetEmail").addEventListener("input", function(){
      this.removeAttribute("aria-invalid");
      this.closest(".field").classList.remove("invalid");
      $("inviteTypeHint").textContent = this.value.trim()
        ? "定向邀请 7 天有效，仅该邮箱可使用一次，可随时撤销"
        : "链接 7 天有效，可多人使用，也可随时撤销";
    });
    if($("inviteGrantList")) $("inviteGrantList").addEventListener("click", function(e){
      onGrantClick(e, $("inviteGrantSummary"));
    });
  }
})();
function inviteLink(code){
  return window.location.origin + API.appBase + "/join.html?code=" + encodeURIComponent(code);
}
function loadInvites(opts){
  var listEl = $("inviteList");
  if(!listEl || !rt.currentWs) return;
  if(!(opts && opts.silent)) listEl.innerHTML = UI.skeletonRows(1);
  API.getAllPages("/api/workspaces/" + encodeURIComponent(rt.currentWs.id) + "/invites").then(function(list){
    rt.inviteCache = list || [];
    renderInvites();
  }).catch(function(ex){
    listEl.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}
function renderInvites(){
  var listEl = $("inviteList");
  if(!listEl) return;
  if(!rt.inviteCache.length){
    listEl.innerHTML = UI.colEmpty("还没有邀请链接，点上方按钮生成");
    return;
  }
  listEl.innerHTML = rt.inviteCache.map(function(v){
    var w = v.writeGrantCount || 0, t = v.testGrantCount || 0, r = v.readGrantCount || 0;
    var grantText = (w || t || r) ? ("加入后" + grantCountText({ write:w, test:t, read:r })) : "加入后暂无项目";
    var status = v.status || (v.acceptedAt ? "joined" : "pending");
    var statusText = { pending:"待加入", joined:"已加入", expired:"已过期" }[status] || "待加入";
    var targetText = v.targetEmail ? ("定向 · " + v.targetEmail) : "通用邀请";
    return '<div class="invite-row" data-invite-id="' + esc(v.id) + '">' +
      '<span class="invite-status ' + esc(status) + '">' + statusText + '</span>' +
      '<code title="' + esc(inviteLink(v.id)) + '">' + esc(inviteLink(v.id)) + '</code>' +
      '<span class="foot-note">' + esc(targetText) + ' · 有效期至 ' + esc(fmtShortMD(new Date(v.expiresAt))) +
        (v.targetEmail ? (status === "joined" ? " · 已接受" : " · 仅限该邮箱使用一次") : " · 已加入 " + (v.usedCount || 0) + " 人") +
        ' · ' + esc(grantText) + '</span>' +
      '<span class="row row-gap" style="gap:6px">' +
        '<button class="icon-btn sm" type="button" data-invite-copy title="复制链接" aria-label="复制链接">' + icon("copy", 14) + '</button>' +
        '<button class="btn sm danger" type="button" data-invite-del>撤销</button>' +
      '</span>' +
    '</div>';
  }).join("");
}
function loadColCfg(opts){
  if(!(opts && opts.silent)) colCfgList.innerHTML = UI.skeletonRows(2);
  API.get("/api/columns").then(function(defs){
    rt.doneColDef = null;
    rt.colDefsCache = (defs || []).filter(function(d){
      if(d.done){ rt.doneColDef = d; return false; }
      return true;
    });
    renderColCfg();
    loadColTrans();
  }).catch(function(ex){
    colCfgList.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}
function renderColCfg(){
  var readOnly = roleReadOnly();
  var canDel = !readOnly && rt.currentWs && rt.currentWs.myRole === "owner";
  var rows = rt.colDefsCache.map(function(d, idx){
    var fixed = (d.id === "backlog" || d.id === "doing" || d.id === "test" || d.id === "testing");
    var ruleFixed = (d.id === "backlog" || d.id === "doing");
    var delDisabled = fixed || !canDel;
    var ruleControl = ruleFixed
      ? '<span class="rule-fixed" data-rule="' + (d.id === "backlog" ? "waiting" : "normal") + '" title="' + (d.id === "backlog" ? "待处理是系统列：不计时，逾期照常计算" : "进行中是系统列：正常计时，逾期照常计算") + '">' + FIXED_RULE_LABELS[d.id] + '</span>'
      : '<select class="mini-select col-rule" data-col-rule data-rule="' + esc(d.processingRule || "normal") + '" aria-label="处理规则" title="正常计时：计时且计逾期；暂停计时：停表仍计逾期；结束计时：停表且不计逾期；规则同时影响计时、逾期和统计口径"' + (readOnly ? " disabled" : "") + '>' +
          colRuleOptions(d.processingRule || "normal") + '</select>';
    return '<div class="cfg-row colcfg-row" data-col-id="' + esc(d.id) + '">' +
      '<span class="handle" title="用右侧箭头调整顺序">' + icon("grip", 14) + '</span>' +
      '<input type="color" value="' + esc(d.color || CAT_DEFAULT_COLOR) + '" data-col-color aria-label="列颜色"' + (readOnly ? " disabled" : "") + ' />' +
      '<input type="text" value="' + esc(d.name) + '" maxlength="12" data-col-name aria-label="列名"' + (readOnly ? " disabled" : "") + ' />' +
      ruleControl +
      '<span class="cfg-type">' + (fixed ? '<span class="sys-chip">系统</span>' : '') + '</span>' +
      '<span class="cfg-acts">' +
        '<button class="cc-act" type="button" data-col-up title="上移"' + (readOnly || idx === 0 ? " disabled" : "") + '>' + icon("up", 14) + '</button>' +
        '<button class="cc-act" type="button" data-col-down title="下移"' + (readOnly || idx === rt.colDefsCache.length - 1 ? " disabled" : "") + '>' + icon("down", 14) + '</button>' +
        '<button class="cc-act dan" type="button" data-col-del title="' + (fixed ? "内置列不可删除" : (canDel ? "删除列" : "仅空间主可删除列")) + '"' + (delDisabled ? " disabled" : "") + '>' + icon("trash", 14) + '</button>' +
      '</span>' +
    '</div>';
  }).join("");
  if($("wfColumnsCount")) $("wfColumnsCount").textContent = rt.colDefsCache.length + 1;
  var done = rt.doneColDef || { id:"done", name:"已完成", color:"#5f7a4a" };
  colCfgList.innerHTML = rows +
    '<div class="cfg-row colcfg-row is-done" data-col-id="done">' +
      '<span class="handle" title="系统列固定在看板末尾">' + icon("shield", 14) + '</span>' +
      '<input type="color" value="' + esc(done.color || "#5f7a4a") + '" aria-label="列颜色" disabled />' +
      '<input type="text" value="' + esc(done.name || "已完成") + '" aria-label="列名" disabled />' +
      '<span class="rule-fixed" data-rule="ended" title="已完成是系统列：停止计时，也不再计算逾期">' + FIXED_RULE_LABELS.done + '</span>' +
      '<span class="cfg-type"><span class="sys-chip">系统</span></span>' +
      '<span class="cfg-acts"><span class="cc-act is-lock" title="「已完成」由系统维护">' + icon("shield", 14) + '</span></span>' +
    '</div>';
  ["colNewColor", "colNewName", "colNewRule", "btnColAdd"].forEach(function(id){ if($(id)) $(id).disabled = readOnly; });
  if($("colCfgHint")) $("colCfgHint").hidden = !readOnly;
  UI.wireTooltips(colCfgList);
}
function saveColRow(id){
  if(roleReadOnly() || id === "done") return;
  var row = colCfgList.querySelector('[data-col-id="' + id + '"]');
  if(!row) return;
  var nameEl = row.querySelector("[data-col-name]");
  var colorEl = row.querySelector("[data-col-color]");
  var ruleEl = row.querySelector("[data-col-rule]");
  var name = nameEl.value.trim();
  var color = colorEl.value;
  var processingRule = ruleEl ? ruleEl.value : null;
  if(!name){ toast("列名不能为空", "warn"); loadColCfg(); return; }
  row.setAttribute("aria-busy", "true");
  var st = saveStateAfter(colCfgList, "colCfgSaveState");
  UI.setSaveState(st, "saving", "保存中…");
  API.put("/api/columns/" + encodeURIComponent(id), { name: name, color: color, processingRule: processingRule }).then(function(saved){
    row.removeAttribute("aria-busy");
    UI.setSaveState(st, "saved", "已保存 · " + UI.clockNow());
    var d = null;
    for(var i = 0; i < rt.colDefsCache.length; i++) if(rt.colDefsCache[i].id === id) d = rt.colDefsCache[i];
    if(d && saved){
      d.name = saved.name || name;
      d.color = saved.color || color;
      /* 后端固定列统一落 normal；待处理的前端伪规则 backlog 不能被覆盖，否则会误判为可计时 */
      if(saved.processingRule && id !== "backlog") d.processingRule = saved.processingRule;
      nameEl.value = d.name;
      colorEl.value = d.color;
      if(ruleEl) ruleEl.setAttribute("data-rule", saved.processingRule || processingRule || "normal");
    }
    toast("已更新列「" + (d ? d.name : name) + "」", "fs");
    loadBoard({silent:true});
  }).catch(function(ex){
    row.removeAttribute("aria-busy");
    UI.setSaveState(st, "error", "保存失败，已恢复原值");
    toast(ex.message || "保存失败", "bad");
    loadColCfg();
  });
}
/* 状态流转矩阵：行 = 当前列，列 = 目标列；点格子按 允许 → 需填原因 → 禁止 循环 */
function transCanConfig(){
  var role = rt.currentWs && rt.currentWs.myRole;
  return !roleReadOnly() && (role === "owner" || role === "admin");
}
function loadColTrans(){
  if(!transMatrix) return;
  transMatrix.innerHTML = '<div class="foot-note" style="padding:8px 2px">加载中…</div>';
  loadRules(rt.currentWs && rt.currentWs.id, true).then(function(data){
    transData = data;
    renderColTrans();
  }).catch(function(ex){
    transMatrix.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}
function transRuleOf(from, to){
  if(transData && transData.map && transData.map[from + "|" + to]) return transData.map[from + "|" + to];
  return from === "done" && to !== "done" ? "reason" : "allow";
}
function renderColTrans(){
  if(!transMatrix || !transData) return;
  var canConfig = transCanConfig();
  var cols = transData.columns || [];
  var html = '<table class="trans-table"><thead><tr>' +
    '<th class="trans-corner">当前 \\ 目标</th>';
  cols.forEach(function(c){
    html += '<th title="' + esc(c.name) + '"><span class="trans-col">' +
      '<i style="background:' + esc(c.color || "#8a8578") + '"></i>' + esc(c.name) + '</span></th>';
  });
  html += '</tr></thead><tbody>';
  var reasonCount = 0, denyCount = 0;
  cols.forEach(function(from){
    html += '<tr><th class="trans-row"><span class="trans-col">' +
      '<i style="background:' + esc(from.color || "#8a8578") + '"></i>' + esc(from.name) + '</span></th>';
    cols.forEach(function(to){
      if(from.id === to.id){
        html += '<td class="trans-self">—</td>';
        return;
      }
      var rule = transRuleOf(from.id, to.id);
      if(rule === "reason") reasonCount++;
      if(rule === "deny") denyCount++;
      html += '<td><button type="button" class="trans-cell ' + rule + '"' +
        ' data-trans-from="' + esc(from.id) + '" data-trans-to="' + esc(to.id) + '"' +
        ' title="' + esc(from.name + " → " + to.name + "：" + TRANS_FULL[rule]) + '"' +
        (canConfig ? "" : " disabled") + '>' + TRANS_LABELS[rule] + '</button></td>';
    });
    html += '</tr>';
  });
  html += '</tbody></table>';
  transMatrix.innerHTML = html;
  if(transSummary){
    var parts = [];
    if(reasonCount) parts.push("需填原因 " + reasonCount + " 格");
    if(denyCount) parts.push("禁止 " + denyCount + " 格");
    transSummary.textContent = parts.length ? parts.join(" · ") : "全部允许";
  }
  if(btnTransReset) btnTransReset.disabled = !canConfig;
  if(transHint) transHint.textContent = canConfig
    ? "改动立即保存；已完成的「重开」默认需填原因"
    : "仅空间主 / 管理员可配置流转规则";
  if(UI.wireTooltips) UI.wireTooltips(transMatrix);
}
if(transMatrix){
  transMatrix.addEventListener("click", function(e){
    var cell = e.target.closest("[data-trans-from]");
    if(!cell || cell.disabled) return;
    var from = cell.dataset.transFrom, to = cell.dataset.transTo;
    var next = TRANS_NEXT[transRuleOf(from, to)] || "allow";
    cell.disabled = true;
    var st = saveStateAfter(transHint, "colTransSaveState");
    UI.setSaveState(st, "saving", "保存中…");
    API.put("/api/columns/transitions", { from: from, to: to, rule: next }).then(function(){
      transData.map[from + "|" + to] = next;
      invalidateRules();
      renderColTrans();
      UI.setSaveState(st, "saved", "已保存 · " + UI.clockNow());
    }).catch(function(ex){
      cell.disabled = false;
      UI.setSaveState(st, "error", "保存失败，已恢复原规则");
      toast(ex.message || "保存失败", "bad");
    });
  });
}
if(btnTransReset){
  btnTransReset.addEventListener("click", function(){
    if(!transCanConfig()) return;
    UI.showConfirm({
      title: "恢复默认",
      msg: "所有格子恢复默认规则（仅「已完成」移到其他列需填原因），确定？",
      okText: "恢复默认"
    }).then(function(ok){
      if(!ok) return;
      var st = saveStateAfter(transHint, "colTransSaveState");
      UI.setSaveState(st, "saving", "保存中…");
      API.post("/api/columns/transitions/reset", {}).then(function(){
        invalidateRules();
        UI.setSaveState(st, "saved", "已恢复默认 · " + UI.clockNow());
        toast("已恢复默认流转规则", "fs");
        loadColTrans();
      }).catch(function(ex){ UI.setSaveState(st, "error", "恢复失败"); toast(ex.message || "恢复失败", "bad"); });
    });
  });
}
colCfgList.addEventListener("change", function(e){
  var row = e.target.closest("[data-col-id]");
  if(!row) return;
  if(e.target.matches("[data-col-name]") || e.target.matches("[data-col-color]") || e.target.matches("[data-col-rule]")) saveColRow(row.dataset.colId);
});
colCfgList.addEventListener("click", function(e){
  if(roleReadOnly()) return;
  var row = e.target.closest("[data-col-id]");
  if(!row) return;
  var id = row.dataset.colId;
  if(e.target.closest("[data-col-up]") || e.target.closest("[data-col-down]")){
    var idx = -1;
    for(var i = 0; i < rt.colDefsCache.length; i++) if(rt.colDefsCache[i].id === id) idx = i;
    if(idx < 0) return;
    var to = e.target.closest("[data-col-up]") ? idx - 1 : idx + 1;
    if(to < 0 || to >= rt.colDefsCache.length) return;
    var moved = rt.colDefsCache.splice(idx, 1)[0];
    rt.colDefsCache.splice(to, 0, moved);
    var st = saveStateAfter(colCfgList, "colCfgSaveState");
    UI.setSaveState(st, "saving", "保存中…");
    API.put("/api/columns/order", { ids: rt.colDefsCache.map(function(d){ return d.id; }) }).then(function(){
      UI.setSaveState(st, "saved", "已保存 · " + UI.clockNow());
      loadColCfg({silent:true});
      loadBoard({silent:true});
    }).catch(function(ex){
      UI.setSaveState(st, "error", "保存失败，已恢复原顺序");
      toast(ex.message || "排序失败", "bad");
      loadColCfg({silent:true});
    });
    return;
  }
  if(e.target.closest("[data-col-del]")){
    var col = null;
    for(var j = 0; j < rt.colDefsCache.length; j++) if(rt.colDefsCache[j].id === id) col = rt.colDefsCache[j];
    if(!col) return;
    UI.showConfirm({
      title:"删除看板列",
      msg:"删除列「" + esc(col.name) + "」？其下工作项将移入最靠前的列。",
      okText:"删除列"
    }).then(function(ok){
      if(!ok) return;
      API.del("/api/columns/" + encodeURIComponent(id)).then(function(){
        toast("已删除列「" + col.name + "」", "fs");
        loadColCfg({silent:true});
        loadBoard({silent:true});
      }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
    });
  }
});
$("btnColAdd").addEventListener("click", function(){
  if(roleReadOnly()) return;
  var name = colNewName.value.trim();
  if(!name){ toast("请填写新列名", "warn"); return; }
  var st = saveStateAfter(colCfgList, "colCfgSaveState");
  UI.setSaveState(st, "saving", "保存中…");
  API.post("/api/columns", { name: name, color: colNewColor.value, processingRule: colNewRule.value || "normal" }).then(function(){
    UI.setSaveState(st, "saved", "已保存 · " + UI.clockNow());
    toast("已添加列「" + name + "」", "fs");
    colNewName.value = "";
    if(colNewRule) colNewRule.value = "normal";
    loadColCfg({silent:true});
    loadBoard({silent:true});
  }).catch(function(ex){ UI.setSaveState(st, "error", "添加失败"); toast(ex.message || "添加失败", "bad"); });
});
/* 分类配置：分类挂在项目下，设置页提供统一入口（项目页编辑项目里也有同一份配置） */
var wsCatProjectSel = $("wsCatProject"), wsCatList = $("wsCatList"),
    wsCatNewName = $("wsCatNewName"), wsCatNewColor = $("wsCatNewColor"), btnWsCatAdd = $("btnWsCatAdd");
var wsCatProjects = [], wsCatCache = [], wsCatSeq = 0;
function wsCatProjectId(){
  return wsCatProjectSel ? wsCatProjectSel.value : "";
}
function wsCatProjectOwner(){
  var pid = wsCatProjectId();
  for(var i = 0; i < wsCatProjects.length; i++){
    if(wsCatProjects[i].id === pid) return wsCatProjects[i].ownerUserId;
  }
  return null;
}
function wsCatRefreshDependents(){
  loadCategories(true);
  loadBoard({silent:true});
}
function loadWsCatProjects(){
  if(!wsCatProjectSel || !wsCatList) return;
  var seq = ++wsCatSeq;
  wsCatList.innerHTML = UI.skeletonRows(2);
  API.getAllPages("/api/reqs").then(function(list){
    if(seq !== wsCatSeq) return;
    wsCatProjects = list || [];
    var current = wsCatProjectSel.value;
    if(!wsCatProjects.length){
      wsCatProjectSel.innerHTML = '<option value="">暂无项目</option>';
      wsCatProjectSel.disabled = true;
      if($("wsCatCount")) $("wsCatCount").textContent = "";
      wsCatList.innerHTML = UI.emptyState({
        icon:"folder", title:"还没有项目",
        text:"分类按项目配置，请先在「项目」中新建项目，再回来添加分类。"
      });
      renderWsCatCfg();
      return;
    }
    wsCatProjectSel.disabled = false;
    wsCatProjectSel.innerHTML = projectOptionsHTML(wsCatProjects, current);
    if(wsCatProjects.some(function(r){ return r.id === current; })) wsCatProjectSel.value = current;
    loadWsCatCfg();
  }).catch(function(ex){
    if(seq !== wsCatSeq) return;
    wsCatList.innerHTML = '<div class="foot-note">项目加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}
function loadWsCatCfg(opts){
  if(!wsCatList) return;
  var pid = wsCatProjectId();
  var seq = ++wsCatSeq;
  wsCatCache = [];
  if(!pid){ renderWsCatCfg(); return; }
  if(!(opts && opts.silent)) wsCatList.innerHTML = UI.skeletonRows(2);
  API.getAllPages("/api/categories", { project: pid }).then(function(list){
    if(seq !== wsCatSeq) return;
    wsCatCache = list || [];
    renderWsCatCfg();
  }).catch(function(ex){
    if(seq !== wsCatSeq) return;
    wsCatList.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}
function renderWsCatCfg(){
  if(!wsCatList) return;
  /* 写成员可添加 / 改名 / 排序；删除仍限空间主、管理员或项目负责人 */
  var canWrite = !!wsCatProjectId() && canEditReq(wsCatProjectId());
  var readOnly = !canWrite;
  var canDel = !!wsCatProjectId() && canManageProject(wsCatProjectId(), wsCatProjectOwner());
  if($("wsCatCount")) $("wsCatCount").textContent = wsCatCache.length ? "共 " + wsCatCache.length + " 个" : "";
  if($("wfCategoriesCount")) $("wfCategoriesCount").textContent = wsCatCache.length;
  if(!wsCatCache.length){
    if(wsCatProjectId()) wsCatList.innerHTML = UI.colEmpty("该项目还没有分类，用下方输入框添加第一个");
  }
  if(wsCatCache.length){
    wsCatList.innerHTML = wsCatCache.map(function(c, idx){
      return '<div class="cfg-row" data-wscat-id="' + esc(c.id) + '">' +
        '<span class="handle" title="使用右侧箭头调整顺序">' + icon("grip", 14) + '</span>' +
        '<input type="color" value="' + esc(c.color || CAT_DEFAULT_COLOR) + '" data-wscat-color aria-label="分类颜色"' + (readOnly ? " disabled" : "") + ' />' +
        '<input type="text" value="' + esc(c.name) + '" maxlength="12" data-wscat-name aria-label="分类名称"' + (readOnly ? " disabled" : "") + ' />' +
        '<button class="cc-act" type="button" data-wscat-up title="上移"' + (readOnly || idx === 0 ? " disabled" : "") + '>' + icon("up", 14) + '</button>' +
        '<button class="cc-act" type="button" data-wscat-down title="下移"' + (readOnly || idx === wsCatCache.length - 1 ? " disabled" : "") + '>' + icon("down", 14) + '</button>' +
        '<button class="cc-act dan" type="button" data-wscat-del title="' + (canDel ? "删除分类" : "仅空间主、管理员或项目负责人（需具备「维护项目资料」能力）可删除分类") + '"' + (canDel ? "" : " disabled") + '>' + icon("trash", 14) + '</button>' +
      '</div>';
    }).join("");
  }
  [wsCatNewColor, wsCatNewName, btnWsCatAdd].forEach(function(el){ if(el) el.disabled = readOnly; });
  /* 能写但不能删时也说明删除权限边界 */
  if($("wsCatHint")) $("wsCatHint").hidden = canDel || !wsCatProjectId();
  UI.wireTooltips(wsCatList);
}
function saveWsCatRow(id){
  if(roleReadOnly()) return;
  var row = wsCatList.querySelector('[data-wscat-id="' + id + '"]');
  if(!row) return;
  var name = row.querySelector("[data-wscat-name]").value.trim();
  var color = row.querySelector("[data-wscat-color]").value;
  if(!name){ toast("分类名不能为空", "warn"); loadWsCatCfg({silent:true}); return; }
  var st = saveStateAfter(wsCatList, "wsCatSaveState");
  UI.setSaveState(st, "saving", "保存中…");
  API.put("/api/categories/" + encodeURIComponent(id), { name: name, color: color }).then(function(){
    UI.setSaveState(st, "saved", "已保存 · " + UI.clockNow());
    toast("已更新分类「" + name + "」", "fs");
    loadWsCatCfg({silent:true});
    wsCatRefreshDependents();
  }).catch(function(ex){ UI.setSaveState(st, "error", "保存失败，已恢复原值"); toast(ex.message || "保存失败", "bad"); loadWsCatCfg({silent:true}); });
}
if(wsCatProjectSel) wsCatProjectSel.addEventListener("change", function(){ loadWsCatCfg(); });
if(wsCatList) wsCatList.addEventListener("change", function(e){
  var row = e.target.closest("[data-wscat-id]");
  if(!row) return;
  if(e.target.matches("[data-wscat-name]") || e.target.matches("[data-wscat-color]")) saveWsCatRow(row.dataset.wscatId);
});
if(wsCatList) wsCatList.addEventListener("click", function(e){
  if(roleReadOnly()) return;
  var row = e.target.closest("[data-wscat-id]");
  if(!row) return;
  var id = row.dataset.wscatId;
  if(e.target.closest("[data-wscat-up]") || e.target.closest("[data-wscat-down]")){
    var idx = -1;
    for(var i = 0; i < wsCatCache.length; i++) if(wsCatCache[i].id === id) idx = i;
    if(idx < 0) return;
    var to = e.target.closest("[data-wscat-up]") ? idx - 1 : idx + 1;
    if(to < 0 || to >= wsCatCache.length) return;
    var moved = wsCatCache.splice(idx, 1)[0];
    wsCatCache.splice(to, 0, moved);
    var st = saveStateAfter(wsCatList, "wsCatSaveState");
    UI.setSaveState(st, "saving", "保存中…");
    API.put("/api/categories/order?project=" + encodeURIComponent(wsCatProjectId()), { ids: wsCatCache.map(function(c){ return c.id; }) }).then(function(){
      UI.setSaveState(st, "saved", "已保存 · " + UI.clockNow());
      loadWsCatCfg({silent:true});
      wsCatRefreshDependents();
    }).catch(function(ex){ UI.setSaveState(st, "error", "保存失败，已恢复原顺序"); toast(ex.message || "排序失败", "bad"); loadWsCatCfg({silent:true}); });
    return;
  }
  if(e.target.closest("[data-wscat-del]")){
    var cat = null;
    for(var j = 0; j < wsCatCache.length; j++) if(wsCatCache[j].id === id) cat = wsCatCache[j];
    if(!cat) return;
    var others = wsCatCache.filter(function(c){ return c.id !== id; });
    if(!others.length){ toast("至少需要保留一个分类", "warn"); return; }
    var menu = document.createElement("div");
    menu.className = "menu";
    menu.style.minWidth = "200px";
    menu.innerHTML = '<div class="menu-title">迁移到</div>' + others.map(function(c){
      return '<button class="menu-item" type="button" data-wscat-target="' + esc(c.id) + '">' + esc(c.name) + '</button>';
    }).join("");
    UI.openPop(menu, e.target.closest("[data-wscat-del]"), { onClose: function(){ menu.remove(); } });
    menu.addEventListener("click", function(ev){
      var b = ev.target.closest("[data-wscat-target]");
      if(!b) return;
      var target = null;
      for(var k = 0; k < others.length; k++) if(others[k].id === b.dataset.wscatTarget) target = others[k];
      if(!target) return;
      UI.closeAllPops();
      UI.showConfirm({
        title:"删除分类",
        msg:"删除分类「" + esc(cat.name) + "」？其下工作项与需求将改到「" + esc(target.name) + "」。",
        okText:"删除分类"
      }).then(function(ok){
        if(!ok) return;
        API.del("/api/categories/" + encodeURIComponent(id) + "?targetId=" + encodeURIComponent(target.id)).then(function(){
          toast("已删除分类「" + cat.name + "」，工作项与需求已迁到「" + target.name + "」", "fs");
          loadWsCatCfg({silent:true});
          wsCatRefreshDependents();
        }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
      });
    });
  }
});
if(btnWsCatAdd) btnWsCatAdd.addEventListener("click", function(){
  if(roleReadOnly()) return;
  var pid = wsCatProjectId();
  if(!pid){ toast("请先选择项目", "warn"); return; }
  var name = wsCatNewName.value.trim();
  if(!name){ toast("请填写分类名称", "warn"); return; }
  var st = saveStateAfter(wsCatList, "wsCatSaveState");
  UI.setSaveState(st, "saving", "保存中…");
  API.post("/api/categories?project=" + encodeURIComponent(pid), { name: name, color: wsCatNewColor.value }).then(function(){
    UI.setSaveState(st, "saved", "已保存 · " + UI.clockNow());
    toast("已添加分类「" + name + "」", "fs");
    wsCatNewName.value = "";
    loadWsCatCfg({silent:true});
    wsCatRefreshDependents();
  }).catch(function(ex){ UI.setSaveState(st, "error", "添加失败"); toast(ex.message || "添加失败", "bad"); });
});
var priorityCfgCache = [];
var priorityCfgBusy = false;
function setPriorityCfgBusy(busy){
  priorityCfgBusy = busy;
  var readOnly = roleReadOnly();
  $("btnPrioritySave").disabled = busy || readOnly;
  $("btnPriorityReset").disabled = busy || readOnly;
  $("priorityCfgList").querySelectorAll("input").forEach(function(input){
    input.disabled = busy || readOnly;
  });
}
function renderPriorityCfg(){
  var readOnly = roleReadOnly();
  $("priorityCfgList").innerHTML = priorityCfgCache.map(function(p){
    return '<div class="cfg-row" data-priority-code="' + esc(p.code) + '">' +
      '<span class="tag tag-ghost">' + esc(p.code) + '</span>' +
      '<input type="color" value="' + esc(p.color) + '" data-priority-color aria-label="' + esc(p.code) + ' 颜色"' + (readOnly ? " disabled" : "") + ' />' +
      '<input type="text" value="' + esc(p.name) + '" maxlength="12" data-priority-name aria-label="' + esc(p.code) + ' 显示名"' + (readOnly ? " disabled" : "") + ' />' +
    '</div>';
  }).join("");
  $("priorityCfgHint").textContent = readOnly ? "查看者只能查看，不能修改配置" : "保存后同步到工作项、需求、筛选与报表";
  setPriorityCfgBusy(priorityCfgBusy);
}
function loadPriorityCfg(opts){
  if(!(opts && opts.silent)) $("priorityCfgList").innerHTML = UI.skeletonRows(2);
  API.get("/api/priorities").then(function(defs){
    priorityCfgCache = defs || [];
    renderPriorityCfg();
  }).catch(function(ex){
    $("priorityCfgList").innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
    $("btnPrioritySave").disabled = true;
    $("btnPriorityReset").disabled = true;
  });
}
function afterPriorityCfgChange(message){
  return loadPriorities(null, true).then(function(){
    loadPriorityCfg({silent:true});
    loadBoard({silent:true});
    toast(message, "fs");
  });
}
$("btnPrioritySave").addEventListener("click", function(){
  if(roleReadOnly() || priorityCfgBusy) return;
  var rows = Array.prototype.slice.call($("priorityCfgList").querySelectorAll("[data-priority-code]"));
  for(var i = 0; i < rows.length; i++){
    if(!rows[i].querySelector("[data-priority-name]").value.trim()){
      toast("优先级显示名不能为空", "warn");
      rows[i].querySelector("[data-priority-name]").focus();
      return;
    }
  }
  setPriorityCfgBusy(true);
  Promise.all(rows.map(function(row){
    return API.put("/api/priorities/" + encodeURIComponent(row.dataset.priorityCode), {
      name: row.querySelector("[data-priority-name]").value.trim(),
      color: row.querySelector("[data-priority-color]").value
    });
  })).then(function(){
    setPriorityCfgBusy(false);
    return afterPriorityCfgChange("优先级显示配置已保存");
  }).catch(function(ex){
    setPriorityCfgBusy(false);
    toast(ex.message || "保存失败", "bad");
    loadPriorityCfg({silent:true});
  });
});
$("btnPriorityReset").addEventListener("click", function(){
  if(roleReadOnly() || priorityCfgBusy) return;
  setPriorityCfgBusy(true);
  API.del("/api/priorities").then(function(){
    setPriorityCfgBusy(false);
    return afterPriorityCfgChange("已恢复为紧急 / 高 / 中 / 低");
  }).catch(function(ex){
    setPriorityCfgBusy(false);
    toast(ex.message || "恢复默认失败", "bad");
  });
});
/* 空间级发布权限：两组独立配置（发布维护 / 人工标记发布） */
var releaseScopeConfigs = {
  release: {
    listId: "releaseAccessList", hintId: "releaseAccessHint", btnId: "btnReleaseAccessSave",
    path: "release-access", emptyMsg: "至少保留一项可维护发布权限的身份", okMsg: "发布维护权限已保存",
    data: null, busy: false
  },
  publication: {
    listId: "publicationAccessList", hintId: "publicationAccessHint", btnId: "btnPublicationAccessSave",
    path: "publication-access", emptyMsg: "至少保留一项可人工标记工作项发布的身份", okMsg: "人工标记发布权限已保存",
    data: null, busy: false
  },
  bugClose: {
    listId: "bugCloseAccessList", hintId: "bugCloseAccessHint", btnId: "btnBugCloseAccessSave",
    path: "bug-close-access", emptyMsg: "至少保留一项可关闭缺陷的身份", okMsg: "缺陷关闭权限已保存",
    hint: "保存后对之后的缺陷关闭生效；已打开的页面重新进入时刷新",
    data: null, busy: false
  }
};
function releaseScopeUrl(cfg){
  var wsId = rt.currentWs && rt.currentWs.id;
  return wsId ? "/api/workspaces/" + encodeURIComponent(wsId) + "/" + cfg.path : null;
}
function canManageReleaseAccess(){
  var role = rt.currentWs && rt.currentWs.myRole;
  return role === "owner" || role === "admin";
}
function renderReleaseScopeCfg(cfg){
  var box = $(cfg.listId);
  if(!box) return;
  var canManage = canManageReleaseAccess();
  var scope = cfg.data || { selected: [], options: [] };
  var selected = scope.selected || [];
  var options = scope.options || [];
  box.innerHTML = options.map(function(opt){
    var checked = selected.indexOf(opt.value) >= 0;
    return '<label class="cfg-row release-scope-row' + (canManage ? "" : " is-locked") + '" data-release-scope="' + esc(opt.value) + '">' +
      '<input type="checkbox"' + (checked ? " checked" : "") + (canManage && !cfg.busy ? "" : " disabled") + ' data-release-scope-check />' +
      '<span class="release-scope-main"><b>' + esc(opt.label) + '</b><span>' + esc(opt.description || "") + '</span></span>' +
    '</label>';
  }).join("");
  if($(cfg.btnId)) $(cfg.btnId).disabled = !canManage || cfg.busy;
  if($(cfg.hintId)) $(cfg.hintId).textContent = canManage
    ? (cfg.hint || "保存后对之后的发布操作生效；已打开的页面重新进入时刷新")
    : "仅空间主、管理员可修改，这里以只读展示当前配置";
}
function loadReleaseScopeCfg(key){
  var cfg = releaseScopeConfigs[key];
  var box = cfg && $(cfg.listId);
  var url = cfg && releaseScopeUrl(cfg);
  if(!box || !url) return;
  box.innerHTML = UI.skeletonRows(2);
  API.get(url).then(function(data){
    cfg.data = data || { selected: [], options: [] };
    renderReleaseScopeCfg(cfg);
  }).catch(function(ex){
    box.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "网络异常") + '</div>';
    if($(cfg.btnId)) $(cfg.btnId).disabled = true;
  });
}
function saveReleaseScopeCfg(key){
  var cfg = releaseScopeConfigs[key];
  var url = cfg && releaseScopeUrl(cfg);
  if(!url || cfg.busy || !canManageReleaseAccess()) return;
  var checked = Array.prototype.slice.call($(cfg.listId).querySelectorAll("[data-release-scope-check]"))
    .filter(function(input){ return input.checked; })
    .map(function(input){ return input.closest("[data-release-scope]").dataset.releaseScope; });
  if(!checked.length){ toast(cfg.emptyMsg, "warn"); return; }
  cfg.busy = true;
  renderReleaseScopeCfg(cfg);
  API.put(url, { selected: checked }).then(function(data){
    cfg.busy = false;
    cfg.data = data || cfg.data;
    renderReleaseScopeCfg(cfg);
    if(key === "bugClose" && rt.currentWs){
      /* 立即同步本机判定，避免保存后同一页面仍按旧口径置灰 */
      rt.currentWs.bugCloseAccessScope = checked.join(",");
    }
    toast(cfg.okMsg, "fs");
  }).catch(function(ex){
    cfg.busy = false;
    renderReleaseScopeCfg(cfg);
    toast(ex.message || "保存失败", "bad");
  });
}
function loadReleaseAccessCfg(){
  loadReleaseScopeCfg("release");
  loadReleaseScopeCfg("publication");
}
if($("btnReleaseAccessSave")) $("btnReleaseAccessSave").addEventListener("click", function(){ saveReleaseScopeCfg("release"); });
if($("btnPublicationAccessSave")) $("btnPublicationAccessSave").addEventListener("click", function(){ saveReleaseScopeCfg("publication"); });
if($("btnBugCloseAccessSave")) $("btnBugCloseAccessSave").addEventListener("click", function(){ saveReleaseScopeCfg("bugClose"); });

var CHANNEL_LABEL = { webhook:"企业微信 / 钉钉 webhook", serverchan:"Server 酱", pushplus:"PushPlus" };
function loadNotifyStatus(){
  if(!notifyStatusText) return;
  if(!rt.currentWs || rt.currentWs.myRole !== "owner"){
    rt.notifyInfo = null;
    if(notifyStatus) notifyStatus.className = "notify-status off";
    notifyStatusText.textContent = "推送配置与生效状态仅空间主可查看";
    return;
  }
  API.get("/api/notify/status").then(function(d){
    rt.notifyInfo = d || {};
    if(!rt.pickedChannel) rt.pickedChannel = rt.notifyInfo.channel || "webhook";
    notifyDirty = false;
    fillNotifyForm(d);
    renderNotifyStatus();
  }).catch(function(){
    rt.notifyInfo = null;
    if(notifyStatus) notifyStatus.className = "notify-status off";
    if(notifyStatusText) notifyStatusText.textContent = "无法读取推送状态（该接口需要后端支持）";
  });
}

/* ---------------------------------------------------------- 自动化与定时报告 */
var automationData = null;
var automationDirty = false, reportsDirty = false;
var versionOptionsLoaded = false;
var WEEKDAY_LABEL = { 1:"周一", 2:"周二", 3:"周三", 4:"周四", 5:"周五", 6:"周六", 7:"周日" };
function initReportHourOptions(){
  var sel = $("reportWeeklyHour");
  if(!sel || sel.options.length) return;
  var html = "";
  for(var h = 0; h < 24; h++) html += '<option value="' + h + '">' + pad2(h) + ":00</option>";
  sel.innerHTML = html;
}
function loadAutomation(opts){
  if(!$("set-automation")) return;
  initReportHourOptions();
  if(!(opts && opts.silent)) $("automationRules").innerHTML = UI.skeletonRows(3);
  API.get("/api/automation").then(function(d){
    automationData = d || {};
    /* 另一块面板有未保存草稿时不回填，避免刷新把草稿冲掉 */
    if(!automationDirty){
      renderAutomationRules();
    }
    if(!reportsDirty){
      fillReports();
    }
  }).catch(function(ex){
    automationData = null;
    automationDirty = false;
    reportsDirty = false;
    $("automationRules").innerHTML = UI.errorState(ex.message);
    bindRetry($("automationRules"), function(){ loadAutomation(); });
    $("automationRuleHint").textContent = "无法读取";
  });
}
function renderAutomationRules(){
  var box = $("automationRules");
  if(!box) return;
  var can = !!(automationData && automationData.canManageRules);
  var rules = (automationData && automationData.rules) || [];
  box.innerHTML = rules.map(function(r){
    var html = '<div class="auto-rule" data-rule="' + esc(r.key) + '">'
      + '<label class="sw"><input type="checkbox" data-auto-enabled' + (r.enabled ? " checked" : "") + (can ? "" : " disabled") + " /> " + esc(r.name) + "</label>"
      + '<span class="tiny">' + esc(r.description) + "</span>";
    if(r.configurableDays){
      html += '<div class="auto-days"><div class="field"><label for="autoDays">逾期天数</label>'
        + '<input id="autoDays" type="number" min="1" max="30" value="' + esc(r.days == null ? 3 : r.days) + '"' + (can ? "" : " disabled") + " /></div></div>";
    }
    if(r.lastRunAt){
      html += '<span class="auto-last">上次执行：' + esc(fmtTs(r.lastRunAt)) + (r.lastStatus ? " · " + esc(r.lastStatus) : "") + "</span>";
    }
    return html + "</div>";
  }).join("");
  $("automationRuleHint").textContent = can ? "空间主或管理员可修改" : "只有空间主或管理员可修改，当前为只读";
  $("btnAutomationSave").disabled = !can;
}
function fillReports(){
  var r = (automationData && automationData.reports) || {};
  var weekly = r.weekly || {}, version = r.version || {};
  $("reportWeeklyEnabled").checked = !!weekly.enabled;
  $("reportWeeklyWeekday").value = String(weekly.weekday == null ? 5 : weekly.weekday);
  $("reportWeeklyHour").value = String(weekly.sendHour == null ? 17 : weekly.sendHour);
  $("reportWeeklyChannels").value = weekly.channels || "inapp";
  $("weeklyLastSent").textContent = weekly.lastSentAt ? "上次发送：" + fmtTs(weekly.lastSentAt) : "还没发送过";
  $("reportVersionEnabled").checked = !!version.enabled;
  $("reportVersionChannels").value = version.channels || "inapp";
  $("versionLastSent").textContent = version.lastSentAt ? "上次发送：" + fmtTs(version.lastSentAt) : "还没发送过";
  $("reportState").textContent = r.mailEnabled === false ? "SMTP 邮件未启用，选邮件渠道只会收到站内通知" : "";
}
function ensureVersionOptions(){
  var sel = $("reportVersionPick");
  if(!sel || versionOptionsLoaded) return Promise.resolve();
  return API.getAllPages("/api/versions/cross-project").then(function(list){
    versionOptionsLoaded = true;
    var opts = ['<option value="">选择版本</option>'];
    (list || []).forEach(function(v){
      if(!v.versionId || v.versionStatus === "canceled") return;
      var label = (v.projectName ? v.projectName + " · " : "") + (v.versionName || v.versionId);
      opts.push('<option value="' + esc(v.versionId) + '">' + esc(label) + "</option>");
    });
    sel.innerHTML = opts.join("");
  }).catch(function(){
    versionOptionsLoaded = false;
  });
}
function collectReportSubscriptions(){
  return {
    weekly: {
      enabled: $("reportWeeklyEnabled").checked,
      channels: $("reportWeeklyChannels").value,
      weekday: Number($("reportWeeklyWeekday").value),
      sendHour: Number($("reportWeeklyHour").value)
    },
    version: { enabled: $("reportVersionEnabled").checked, channels: $("reportVersionChannels").value }
  };
}
function saveReportSubscriptions(opts){
  var silent = !!(opts && opts.silent);
  var sub = collectReportSubscriptions();
  return Promise.all([
    API.put("/api/automation/reports/weekly", sub.weekly),
    API.put("/api/automation/reports/version", sub.version)
  ]).then(function(){
    reportsDirty = false;
    if($("reportState")) $("reportState").textContent = "";
    loadAutomation({silent:true});
    if(!silent) toast("报告订阅已保存", "fs");
    return true;
  }, function(ex){
    if(!silent) toast(ex.message || "保存失败", "bad");
    throw ex;
  });
}
function collectAutomationRulesBody(){
  var rules = {};
  document.querySelectorAll('#automationRules [data-rule]').forEach(function(el){
    var cb = el.querySelector("[data-auto-enabled]");
    if(cb) rules[el.dataset.rule] = cb.checked;
  });
  var body = { rules: rules };
  var daysEl = document.querySelector('#automationRules [data-rule="overdue_reminder"] #autoDays');
  if(daysEl) body.overdueDays = Number(daysEl.value);
  return body;
}
function saveAutomationRules(opts){
  var silent = !!(opts && opts.silent);
  if(!automationData || !automationData.canManageRules) return Promise.resolve(false);
  var body = collectAutomationRulesBody();
  if(!Object.keys(body.rules).length) return Promise.resolve(false);
  if(!silent && $("automationState")) $("automationState").textContent = "保存中…";
  return API.put("/api/automation/rules", body).then(function(d){
    automationData = automationData || {};
    automationData.rules = (d && d.rules) || automationData.rules;
    automationDirty = false;
    renderAutomationRules();
    if($("automationState")) $("automationState").textContent = silent ? "" : "已保存";
    if(!silent) toast("自动化规则已保存", "fs");
    return true;
  }, function(ex){
    if(!silent){
      if($("automationState")) $("automationState").textContent = "";
      toast(ex.message || "保存失败", "bad");
    }
    throw ex;
  });
}
if($("btnAutomationSave")) $("btnAutomationSave").addEventListener("click", function(){
  saveAutomationRules().catch(function(){ /* 已 toast，保留草稿 */ });
});
if($("btnReportSave")) $("btnReportSave").addEventListener("click", function(){
  saveReportSubscriptions().catch(function(){ /* 已 toast，保留草稿 */ });
});
if($("set-automation")){
  function markAutomationDirty(){
    automationDirty = true;
    if($("automationState")) $("automationState").textContent = "改动尚未保存";
  }
  $("set-automation").addEventListener("input", markAutomationDirty);
  $("set-automation").addEventListener("change", markAutomationDirty);
}
if($("set-reports")){
  var markReportsDirty = function(){ reportsDirty = true; };
  $("set-reports").addEventListener("input", markReportsDirty);
  $("set-reports").addEventListener("change", markReportsDirty);
}
document.querySelectorAll("[data-report-send]").forEach(function(btn){
  btn.addEventListener("click", function(){
    var type = btn.dataset.reportSend;
    if(type === "version"){
      var vid = $("reportVersionPick").value;
      if(!vid){ toast("先选择一个版本再发送", "warn"); ensureVersionOptions(); return; }
      btn.disabled = true;
      API.post("/api/automation/reports/version/send?versionId=" + encodeURIComponent(vid)).then(function(d){
        toast((d && d.message) || "已发送", d && d.sent ? "fs" : "warn");
      }).catch(function(ex){ toast(ex.message || "发送失败", "bad"); }).then(function(){ btn.disabled = false; });
      return;
    }
    btn.disabled = true;
    API.post("/api/automation/reports/weekly/send").then(function(d){
      toast((d && d.message) || "已发送", d && d.sent ? "fs" : "warn");
      loadAutomation({silent:true});
    }).catch(function(ex){ toast(ex.message || "发送失败", "bad"); }).then(function(){ btn.disabled = false; });
  });
});
$("reportVersionPick") && $("reportVersionPick").addEventListener("focus", ensureVersionOptions);

function fillNotifyForm(d){
  d = d || {};
  if($("wsNotifyEnabled")) $("wsNotifyEnabled").checked = !!d.enabled;
  if($("wsNotifyInAppEnabled")) $("wsNotifyInAppEnabled").checked = d.inAppEnabled !== false;
  if($("wsNotifyToken")){
    $("wsNotifyToken").value = "";
    $("wsNotifyToken").placeholder = d.workspaceHasToken
      ? "已保存，留空保持不变"
      : "留空则用服务端环境变量里的 token";
  }
  if($("wsNotifyClearToken")) $("wsNotifyClearToken").checked = false;
  var hint = $("wsNotifyTokenHint");
  if(hint){
    hint.textContent = d.workspaceHasToken
      ? "本空间已保存 Token；留空保持不变，勾选下方可清除"
      : (d.hasToken ? "当前使用服务端环境变量里的 Token" : "还没有配置 Token");
  }
}
function renderNotifyStatus(){
  var d = rt.notifyInfo || {};
  var parts = [];
  if(d.enabled){
    parts.push('服务端推送总开关：<b style="color:var(--success-fg)">已开启</b>');
  }else{
    parts.push('服务端推送总开关：<b style="color:var(--warning-fg)">未开启</b>（定时提醒不会发送）');
  }
  parts.push('<span class="sep">|</span>渠道：' + esc(CHANNEL_LABEL[d.channel] || d.channel || "未配置"));
  if(d.workspaceHasAddress === false){
    parts.push('<span class="sep">|</span><b style="color:var(--warning-fg)">本空间还没填地址</b>');
  }
  if(d.lastAttemptAt){
    parts.push('<span class="sep">|</span>上次推送：' + esc(fmtTs(d.lastAttemptAt)) + ' ' +
      (d.lastResult === "success"
        ? '<b style="color:var(--success-fg)">成功</b>'
        : '<b style="color:var(--danger-fg)">失败</b>' + (d.lastError ? '（' + esc(d.lastError) + '）' : '')));
  }else{
    parts.push('<span class="sep">|</span>还没有推送记录');
  }
  if(notifyStatus) notifyStatus.className = "notify-status " + (d.enabled ? "on" : "off");
  if(notifyStatusText) notifyStatusText.innerHTML = parts.join(" ");

  if(channelCards){
    channelCards.querySelectorAll(".channel-card").forEach(function(card){
      var on = card.dataset.channel === rt.pickedChannel;
      card.classList.toggle("on", on);
      var badge = card.querySelector(".cc-badge");
      if(badge){
        badge.textContent = on
          ? (card.dataset.channel === d.channel ? "当前生效" : "将保存为")
          : "未选中";
      }
    });
  }
  updateWebhookField();
}
function updateWebhookField(){
  var ch = rt.pickedChannel || "webhook";
  var hints = {
    webhook: ["推送地址（群机器人 webhook）",
      "形如 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=… 或 https://oapi.dingtalk.com/robot/send?access_token=…"],
    serverchan: ["推送地址（Server 酱完整地址，或把 SendKey 填到下面的 Token）",
      "完整地址形如 https://sctapi.ftqq.com/你的SendKey.send；只填 Token 时服务端会自动补全端点"],
    pushplus: ["启用开关地址（PushPlus 统一发官方端点，这里填任意有效 http/https 地址即可）",
      "PushPlus 的 token 优先取本空间填的 Token，留空则用服务端环境变量 NOTIFY_TOKEN"]
  };
  var h = hints[ch] || hints.webhook;
  if(wsWebhookLabel) wsWebhookLabel.textContent = h[0];
  if(wsWebhookHint) wsWebhookHint.textContent = h[1];
  var inp = $("wsWebhook");
  if(inp) inp.placeholder = (ch === "pushplus") ? "https://example.com（仅作启用开关）" : "https://…";
  if($("fNotifyToken")) $("fNotifyToken").hidden = (ch === "webhook");
}
function channelOfAddress(url){
  var s = String(url || "").toLowerCase();
  if(s.indexOf("qyapi.weixin.qq.com") >= 0 || s.indexOf("oapi.dingtalk.com") >= 0) return "webhook";
  if(s.indexOf("sctapi.ftqq.com") >= 0) return "serverchan";
  if(s.indexOf("pushplus") >= 0) return "pushplus";
  return "";
}
function notifyFieldEl(){
  var panel = $("set-notify");
  return panel ? panel.querySelector(".field") : null;
}
function validateWebhookInput(){
  var f = notifyFieldEl();
  if(f) f.classList.remove("invalid");
  var inp = $("wsWebhook");
  var val = inp ? inp.value.trim() : "";
  if(!val || !rt.notifyInfo) return true;
  if(rt.pickedChannel === "pushplus") return true;
  var guess = channelOfAddress(val);
  if(guess && guess !== rt.pickedChannel){
    if(f) f.classList.add("invalid");
    if(wsWebhookHint) wsWebhookHint.textContent = "该地址看起来属于「" + (CHANNEL_LABEL[guess] || guess) +
      "」，与当前选中的「" + (CHANNEL_LABEL[rt.pickedChannel] || rt.pickedChannel) + "」不一致。";
    return false;
  }
  return true;
}
if(channelCards){
  channelCards.addEventListener("click", function(e){
    var card = e.target.closest("[data-channel]");
    if(!card) return;
    rt.pickedChannel = card.dataset.channel;
    notifyDirty = true;
    renderNotifyStatus();
    if(btnNotifySave) btnNotifySave.disabled = !(rt.currentWs && rt.currentWs.myRole === "owner");
  });
}
/* 通知与集成各面板的草稿标记，供页级「保存设置 / 放弃更改」聚合 */
var notifyDirty = false, mailDirty = false, teamAiDirty = false;
if($("set-notify")){
  var markNotifyDirty = function(){ notifyDirty = true; };
  $("set-notify").addEventListener("input", markNotifyDirty);
  $("set-notify").addEventListener("change", markNotifyDirty);
}
/* 推送配置保存；返回 Promise，silent 时不单独 toast / 不单独改按钮态 */
function saveNotifyConfig(opts){
  var silent = !!(opts && opts.silent);
  if(!rt.currentWs || rt.currentWs.myRole !== "owner") return Promise.resolve(false);
  if(!validateWebhookInput()){
    var msg = "推送地址与所选渠道不匹配，请检查";
    if(!silent) toast(msg, "warn");
    return Promise.reject(new Error(msg));
  }
  var body = {
    /* 推送面板只保存推送字段：名称由「空间信息」面板单独保存，两个入口互不覆盖 */
    notifyWebhook: ($("wsWebhook") ? $("wsWebhook").value.trim() : ""),
    notifyChannel: rt.pickedChannel || "webhook",
    notifyEnabled: !!($("wsNotifyEnabled") && $("wsNotifyEnabled").checked),
    /* BUG-12：站内通知独立开关，默认开启 */
    notifyInAppEnabled: !!($("wsNotifyInAppEnabled") && $("wsNotifyInAppEnabled").checked),
    /* Token 留空 + clearToken=false 表示“保持原值”，不再把已保存的 Token 静默写空 */
    notifyToken: ($("wsNotifyToken") ? $("wsNotifyToken").value.trim() : "") || null,
    clearToken: !!($("wsNotifyClearToken") && $("wsNotifyClearToken").checked)
  };
  if(!silent && btnNotifySave) btnNotifySave.disabled = true;
  return API.put("/api/workspaces/" + encodeURIComponent(rt.currentWs.id), body).then(function(ws){
    rt.currentWs = ws;
    if(!rt.currentWs.myRole) rt.currentWs.myRole = "owner";
    notifyDirty = false;
    if(!silent && btnNotifySave) btnNotifySave.disabled = false;
    loadNotifyStatus();
    if(!silent) toast("推送配置已保存", "fs");
    return true;
  }, function(ex){
    if(!silent && btnNotifySave) btnNotifySave.disabled = false;
    if(!silent) toast(ex.message || "保存失败", "bad");
    throw ex;
  });
}
if(btnNotifySave){
  btnNotifySave.addEventListener("click", function(){
    saveNotifyConfig().catch(function(){ /* 已 toast，保留草稿 */ });
  });
}
if($("wsWebhook")) $("wsWebhook").addEventListener("input", function(){ validateWebhookInput(); });
if($("wsNotifyToken")) $("wsNotifyToken").addEventListener("input", function(){
  if(this.value.trim() && $("wsNotifyClearToken")) $("wsNotifyClearToken").checked = false;
});
var ACT_LABEL = {
  create:"新建", update:"修改", move:"移动", delete:"删除", restore:"恢复", config:"配置", nudge:"催办",
  archive:"归档", first_release:"首次发布", share:"分享", release_policy_update:"发布检查策略",
  /* work_activity 的项目 / 文档事件与 task_log 共用 create/update */
  /* demand_log */
  priority:"优先级", expect:"期望时间", version:"关联版本", status:"状态流转",
  pass:"通过", rej:"驳回", plan:"排期", replan:"调期", unpass:"取消通过", unplan:"取消排期",
  cancel:"取消", reopen:"重开", complete:"自动完成", auto_reopen:"自动退回已排期",
  /* version_log */
  version_create:"新建", version_update:"修改", version_start:"开始", version_close:"关闭",
  version_cancel:"取消", version_scope:"范围调整", release_plan:"发布计划",
  release_plan_delete:"删除发布计划", plan_reopen:"重开计划", plan_complete:"计划收口",
  version_test_submit:"发起提测", version_test_receive:"接收提测",
  release_success:"发布成功", release_failed:"发布失败", release_rollback:"回滚", release:"发布",
  release_partial:"部分发布", release_reverted:"撤销发布"
};
var ACT_TYPES = [
  {id:"", label:"全部"},
  {id:"task", label:"工作项", dot:"#2563EB"},
  {id:"demand", label:"需求", dot:"#5B3FD1"},
  {id:"project", label:"项目", dot:"#12B76A"},
  {id:"doc", label:"文档", dot:"#F79009"},
  {id:"branch", label:"分支", dot:"#667085"},
  {id:"version", label:"版本", dot:"#3538CD"},
  {id:"config", label:"配置", dot:"#F04438", lock:true}
];
var ACT_ENTITY = {task:"工作项", demand:"需求", project:"项目", doc:"文档", branch:"分支", version:"版本", config:"配置"};
/* 各来源真实写过的动作名（与后端 log 调用一一对应），筛选下拉只给这些值 */
var ACT_ACTIONS = {
  task:["create","update","move","delete","restore","nudge","release"],
  demand:["create","update","priority","expect","version","status","move","pass","rej","plan","replan","unpass","unplan","cancel","restore","reopen","complete","auto_reopen"],
  project:["create","update","archive","first_release","release_policy_update"],
  doc:["create","update","restore","share"],
  branch:["create","update","status"],
  version:["version_create","version_update","version_start","version_close","version_cancel","version_scope","release_plan","release_plan_delete","plan_reopen","plan_complete","release_success","release_failed","release_rollback","release_partial","release_reverted","release"],
  config:["config"]
};
var ACT_RANGES = [
  {id:"", label:"全部时间"},
  {id:"today", label:"今天"},
  {id:"7d", label:"近 7 天"},
  {id:"30d", label:"近 30 天"}
];
var ACT_PAGE = 50;
var ACT_LOCK_SVG = '<svg class="lock-ico" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="4.2" y="8.6" width="11.6" height="7.2" rx="1.6"/><path d="M7 8.6V6.4a3 3 0 0 1 6 0v2.2"/></svg>';
var actState = {
  items:[], total:0, counts:{}, type:"", loading:false, req:0,
  filters:{action:"", actor:"", range:"", q:""}, members:null, membersWs:""
};
function actDate(a){
  var d = new Date(a && (a.at || a.createdAt));
  return isNaN(d.getTime()) ? null : d;
}
function actDayKey(d){
  return d.getFullYear() + "-" + pad2(d.getMonth()+1) + "-" + pad2(d.getDate());
}
function actDayLabel(d){
  if(!d) return "时间未知";
  var md = pad2(d.getMonth()+1) + "-" + pad2(d.getDate());
  var diff = dayDiff(startOfDay(d), startOfDay(new Date()));
  if(diff === 0) return "今天 · " + md;
  if(diff === -1) return "昨天 · " + md;
  if(d.getFullYear() !== new Date().getFullYear()) return d.getFullYear() + " · " + md;
  return md;
}
function actRangeDates(range){
  if(!range) return null;
  var today = new Date();
  var days = range === "today" ? 1 : (range === "7d" ? 7 : 30);
  return {
    from: actDayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1))),
    to: actDayKey(today)
  };
}
function actFilterParams(){
  var f = actState.filters || {};
  var params = {};
  if(f.action) params.action = f.action;
  if(f.actor) params.actor = f.actor;
  if(f.q) params.q = f.q;
  var range = actRangeDates(f.range);
  if(range){ params.from = range.from; params.to = range.to; }
  return params;
}
function actActiveFilterCount(){
  var f = actState.filters || {};
  var n = 0;
  if(f.action) n += 1;
  if(f.actor) n += 1;
  if(f.range) n += 1;
  if(f.q) n += 1;
  return n;
}
function renderActFilterBadge(){
  if(!actFilterBadge) return;
  var n = actActiveFilterCount();
  actFilterBadge.hidden = n === 0;
  actFilterBadge.textContent = String(n);
  if(actFilterBtn) actFilterBtn.setAttribute("aria-label", n ? ("筛选，已启用 " + n + " 项") : "筛选");
}
function loadActivity(opts){
  if(!actList) return;
  opts = opts || {};
  var wsId = rt.currentWs && rt.currentWs.id;
  var wsChanged = !!(actState.ws && actState.ws !== wsId);
  var type = opts.type === undefined
    ? (wsChanged ? "" : actState.type)
    : String(opts.type || "");
  actState.ws = wsId;
  if(wsChanged){
    actState.filters = {action:"", actor:"", range:"", q:""};
    actState.members = null;
    actState.membersWs = "";
    renderActFilterBadge();
  }
  var append = opts.more === true && type === actState.type && actState.items.length > 0;
  if(append && actState.loading) return;
  if(!append){
    actState.type = type;
    actState.items = [];
    actState.total = 0;
    actState.loading = true;
    actList.innerHTML = UI.skeletonRows(4);
    renderActTypes();
  } else {
    actState.loading = true;
    var moreBtn = actList.querySelector("[data-act-more]");
    if(moreBtn){ moreBtn.disabled = true; moreBtn.textContent = "加载中…"; }
  }
  var req = ++actState.req;
  var params = {offset: append ? actState.items.length : 0, limit: ACT_PAGE};
  if(type) params.type = type;
  var extra = actFilterParams();
  for(var key in extra){ if(Object.prototype.hasOwnProperty.call(extra, key)) params[key] = extra[key]; }
  API.get("/api/activity", params).then(function(page){
    if(req !== actState.req) return;
    actState.loading = false;
    var rows = (page && page.items) || [];
    actState.items = append ? actState.items.concat(rows) : rows;
    actState.total = Math.max((page && page.total) || 0, actState.items.length);
    actState.counts = (page && page.counts) || {};
    renderActTypes();
    renderActivity();
  }).catch(function(ex){
    if(req !== actState.req) return;
    actState.loading = false;
    if(append){ toast(ex.message || "加载更多失败", "bad"); renderActivity(); return; }
    actList.innerHTML = '<div class="foot-note">加载失败：' + esc(ex.message || "该接口需要后端支持") + '</div>';
    if(actTypes) actTypes.innerHTML = "";
  });
}
function renderActTypes(){
  if(!actTypes) return;
  var counts = actState.counts || {};
  var hasConfig = counts.config !== undefined;
  actTypes.innerHTML = ACT_TYPES.filter(function(t){
    return t.id !== "config" || hasConfig || actState.type === "config";
  }).map(function(t){
    var on = actState.type === t.id;
    var n = t.id ? (counts[t.id] || 0) : (counts.all || 0);
    return '<button class="act-type-chip' + (on ? " on" : "") + (t.lock ? " lock" : "") + '" type="button"' +
      ' data-act-type="' + esc(t.id) + '" aria-pressed="' + on + '">' +
      (t.dot ? '<i class="dot" style="background:' + t.dot + '"></i>' : "") +
      esc(t.label) + ' <b>' + n + '</b>' +
      (t.lock ? ACT_LOCK_SVG : "") +
    '</button>';
  }).join("");
}
function actRowHTML(a){
  var d = actDate(a);
  var type = a.entityType || "task";
  var title = a.entityTitle || "";
  var detail = String(a.detail || "").trim();
  var actLabel = ACT_LABEL[a.action] || a.action || "";
  var main;
  if(detail){
    main = esc(detail);
    if(title && detail.indexOf(title) < 0) main += ' <span class="obj">「' + esc(title) + '」</span>';
  }else if(title){
    main = '<span class="obj">「' + esc(title) + '」</span>';
  }else{
    main = esc(actLabel || "—");
  }
  var sub = type === "project" ? "" : (a.projectName || "");
  var actor = a.actorName || "";
  var pill = type === "config"
    ? '<span class="tag tag-danger">仅主/管理员</span>'
    : (actLabel ? '<span class="tag ' + (a.action === "delete" ? "tag-danger" : (a.action === "create" || a.action === "version_create" ? "tag-success" : "ghost")) + '">' + esc(actLabel) + '</span>' : "");
  var openable = type !== "config" && !!a.entityId;
  var attrs = openable
    ? ' data-act-open="' + esc(type) + '" data-act-id="' + esc(a.entityId) + '" role="button" tabindex="0"' +
      ' aria-label="打开' + esc(ACT_ENTITY[type] || type) + (title ? "「" + esc(title) + "」" : "") + '"'
    : "";
  return '<div class="act-row' + (openable ? " act-row-link" : "") + '"' + attrs + '>' +
    '<span class="act-time">' + (d ? pad2(d.getHours()) + ":" + pad2(d.getMinutes()) : "") + '</span>' +
    '<span class="act-ent act-ent-' + esc(type) + '">' + esc(ACT_ENTITY[type] || type) + '</span>' +
    '<div class="act-main">' + main + (sub ? '<span class="sub">' + esc(sub) + '</span>' : "") + '</div>' +
    (pill ? '<span class="act-act">' + pill + '</span>' : "") +
    '<span class="act-who">' + (actor ? avatarHTML(actor, "sm") + esc(actor) : "") + '</span>' +
  '</div>';
}
function renderActivity(){
  var list = actState.items;
  if(actCount){
    actCount.textContent = list.length
      ? ("共 " + actState.total + " 条 · 已加载 " + list.length + " 条")
      : "";
  }
  if(!list.length){
    var cur = ACT_TYPES.filter(function(t){ return t.id === actState.type; })[0];
    actList.innerHTML = UI.colEmpty(actState.type ? ("还没有" + (cur ? cur.label : "") + "记录") : "还没有操作记录");
    return;
  }
  var groups = [], seen = {};
  list.forEach(function(a){
    var d = actDate(a);
    var key = d ? actDayKey(d) : "unknown";
    if(!seen[key]){ seen[key] = {date:d, rows:[]}; groups.push(seen[key]); }
    seen[key].rows.push(a);
  });
  var html = groups.map(function(g){
    return '<div class="act-day"><h4><span>' + esc(actDayLabel(g.date)) + '</span><b>' + g.rows.length + ' 条</b></h4>' +
      g.rows.map(actRowHTML).join("") + '</div>';
  }).join("");
  if(list.length < actState.total){
    html += '<div class="act-more"><button class="btn sm" type="button" data-act-more>加载更多</button>' +
      '<span class="foot-note">剩余 ' + (actState.total - list.length) + ' 条 · 每次 ' + ACT_PAGE + ' 条</span></div>';
  }
  actList.innerHTML = html;
}
if(actTypes) actTypes.addEventListener("click", function(e){
  var chip = e.target.closest("[data-act-type]");
  if(!chip || chip.classList.contains("lock") || actState.loading) return;
  var type = chip.getAttribute("data-act-type") || "";
  if(type === actState.type) return;
  /* 动作名按实体类型定义，换类型时清掉，避免留下查不到任何记录的条件 */
  actState.filters.action = "";
  renderActFilterBadge();
  loadActivity({type:type});
});
function openActEntity(type, id){
  if(!id || type === "config") return;
  if(type === "task"){ openTaskById(id); return; }
  var ok = routeNotificationLink(type, id);
  if(!ok) toast("暂不支持从活动记录打开该类型", "warn");
}
if(actList) actList.addEventListener("click", function(e){
  if(e.target.closest("[data-act-more]")){ loadActivity({more:true}); return; }
  var row = e.target.closest("[data-act-open]");
  if(row) openActEntity(row.getAttribute("data-act-open"), row.getAttribute("data-act-id"));
});
if(actList) actList.addEventListener("keydown", function(e){
  if(e.key !== "Enter" && e.key !== " ") return;
  var row = e.target.closest("[data-act-open]");
  if(!row) return;
  e.preventDefault();
  openActEntity(row.getAttribute("data-act-open"), row.getAttribute("data-act-id"));
});
/* 导出：按当前类型筛选取全部记录，Markdown / Word / PDF 三种载体 */
var ACT_EXPORT_MAX = 5000;
var ACT_EXPORT_FORMATS = [
  {id:"md", label:"Markdown（.md）"},
  {id:"doc", label:"Word（.doc）"},
  {id:"pdf", label:"PDF（打印后另存）"}
];
var actExportBusy = false;
function actScopeLabel(type){
  var t = ACT_TYPES.filter(function(x){ return x.id === type; })[0];
  return t ? t.label : "全部";
}
function actExportMenuHTML(){
  return '<div class="menu-sec">导出当前筛选 · ' + esc(actScopeLabel(actState.type)) + '</div>' +
    ACT_EXPORT_FORMATS.map(function(f){
      return '<button class="menu-item" type="button" role="menuitem" data-act-export="' + f.id + '">' + esc(f.label) + '</button>';
    }).join("");
}
function fetchAllActivity(type){
  var all = [], pages = 0;
  function step(){
    var params = {offset: all.length, limit: 100};
    if(type) params.type = type;
    var extra = actFilterParams();
    for(var key in extra){ if(Object.prototype.hasOwnProperty.call(extra, key)) params[key] = extra[key]; }
    return API.get("/api/activity", params).then(function(page){
      var rows = (page && page.items) || [];
      all = all.concat(rows);
      pages += 1;
      if(page && page.hasMore && rows.length && all.length < ACT_EXPORT_MAX && pages < 60) return step();
      return {items: all.slice(0, ACT_EXPORT_MAX), truncated: !!(page && page.hasMore) && all.length >= ACT_EXPORT_MAX};
    });
  }
  return step();
}
function actExportRows(items){
  return items.map(function(a){
    var d = actDate(a);
    var type = a.entityType || "task";
    var title = a.entityTitle || "";
    var detail = String(a.detail || "").replace(/\s+/g, " ").trim();
    var text = detail;
    if(detail && title && detail.indexOf(title) < 0) text += "「" + title + "」";
    else if(!detail && title) text = "「" + title + "」";
    return {
      at: d,
      date: d ? d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) : "",
      time: d ? pad2(d.getHours()) + ":" + pad2(d.getMinutes()) : "",
      entity: ACT_ENTITY[type] || type,
      action: ACT_LABEL[a.action] || a.action || "",
      text: text || "—",
      project: type === "project" ? "" : (a.projectName || ""),
      actor: a.actorName || ""
    };
  });
}
function actExportMeta(rows, truncated){
  var now = new Date();
  return [
    ["空间", rt.currentWs ? (rt.currentWs.name || "") : ""],
    ["范围", actScopeLabel(actState.type)],
    ["条数", rows.length + (truncated ? "（超过 " + ACT_EXPORT_MAX + " 条上限，已截断）" : "")],
    ["导出时间", now.getFullYear() + "-" + pad2(now.getMonth() + 1) + "-" + pad2(now.getDate()) + " " + pad2(now.getHours()) + ":" + pad2(now.getMinutes())]
  ];
}
function actExportFileName(ext){
  var ws = (rt.currentWs && rt.currentWs.name) || "空间";
  return "活动记录-" + ws + "-" + actScopeLabel(actState.type) + "-" + rt.TODAY_ISO + "." + ext;
}
function actExportMarkdown(rows, truncated){
  var out = ["# 空间活动记录", ""];
  actExportMeta(rows, truncated).forEach(function(kv){ out.push("- " + kv[0] + "：" + kv[1]); });
  out.push("- 说明：按时间倒序；仅包含当前账号有权限查看的记录。", "");
  var day = null;
  rows.forEach(function(r){
    if(r.date !== day){
      day = r.date;
      if(out.length > 1 && out[out.length - 1] !== "") out.push("");
      out.push("## " + (day || "时间未知"), "");
    }
    var tail = [r.project, r.actor].filter(Boolean).join(" · ");
    out.push("- **" + (r.time || "--:--") + "** · " + r.entity + (r.action ? " · " + r.action : "") + " · " + r.text + (tail ? "（" + tail + "）" : ""));
  });
  return out.join("\n") + "\n";
}
function actExportTableHTML(rows){
  var head = '<tr><th>时间</th><th>实体</th><th>动作</th><th>内容</th><th>项目</th><th>操作人</th></tr>';
  var body = "", day = null;
  rows.forEach(function(r){
    if(r.date !== day){
      day = r.date;
      body += '<tr class="act-exp-day"><td colspan="6">' + esc(day || "时间未知") + '</td></tr>';
    }
    body += '<tr><td>' + esc(r.time) + '</td><td>' + esc(r.entity) + '</td><td>' + esc(r.action) + '</td>'
      + '<td>' + esc(r.text) + '</td><td>' + esc(r.project) + '</td><td>' + esc(r.actor) + '</td></tr>';
  });
  return '<table>' + head + body + '</table>';
}
function actExportHeadHTML(rows, truncated){
  var meta = actExportMeta(rows, truncated).map(function(kv){
    return '<span class="act-exp-kv">' + esc(kv[0]) + ' ' + esc(kv[1]) + '</span>';
  }).join("");
  return '<h3>空间活动记录 · ' + esc(rt.currentWs ? (rt.currentWs.name || "") : "") + '</h3><p class="act-exp-meta">' + meta + '</p>' +
    '<p class="act-exp-meta">按时间倒序；仅包含当前账号有权限查看的记录。</p>';
}
var ACT_EXPORT_CSS = 'body{font:10.5pt/1.5 "PingFang SC","Microsoft YaHei",sans-serif;color:#101828;padding:0;}'
  + 'h3{font-size:16pt;margin:0 0 4pt;}'
  + '.act-exp-meta{margin:0 0 4pt;color:#475467;font-size:9pt;}'
  + '.act-exp-kv{margin-right:14pt;white-space:nowrap;}'
  + 'table{border-collapse:collapse;width:100%;margin:8pt 0;font-size:9pt;}'
  + 'th,td{border:1px solid #D0D5DD;padding:4pt 5pt;vertical-align:top;text-align:left;}'
  + 'th{background:#F2F4F7;font-weight:600;}'
  + '.act-exp-day td{background:#F9FAFB;font-weight:600;}'
  + '@page{size:A4;margin:1.6cm 1.4cm;}';
function exportActivity(format){
  if(actExportBusy){ toast("正在整理活动记录，请稍候", "warn"); return; }
  actExportBusy = true;
  toast("正在整理活动记录…", "fs");
  fetchAllActivity(actState.type).then(function(res){
    var rows = actExportRows(res.items);
    if(!rows.length){ toast("当前筛选没有可导出的记录", "warn"); actExportBusy = false; return; }
    if(format === "md"){
      triggerDownload(actExportFileName("md"), actExportMarkdown(rows, res.truncated), "text/markdown;charset=utf-8");
      toast("已导出 Markdown · " + rows.length + " 条", "fs");
    }else{
      var html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>空间活动记录 · '
        + esc(rt.currentWs ? rt.currentWs.name : "") + '</title><style>' + ACT_EXPORT_CSS + '</style></head><body>'
        + actExportHeadHTML(rows, res.truncated) + actExportTableHTML(rows) + '</body></html>';
      if(format === "doc"){
        triggerDownload(actExportFileName("doc"), "\ufeff" + html, "application/msword;charset=utf-8");
        toast("已导出 Word · " + rows.length + " 条", "fs");
      }else{
        var frame = document.createElement("iframe");
        frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
        document.body.appendChild(frame);
        var doc = frame.contentDocument || frame.contentWindow.document;
        doc.open(); doc.write(html); doc.close();
        setTimeout(function(){
          try{ frame.contentWindow.focus(); frame.contentWindow.print(); }catch(e){ /* 打印被拦截时保持静默 */ }
          setTimeout(function(){ frame.remove(); }, 1500);
        }, 120);
        toast("已打开打印窗口 · 目标打印机选「另存为 PDF」即可", "fs");
      }
    }
    if(res.truncated) toast("记录超过 " + ACT_EXPORT_MAX + " 条，已导出最近 " + rows.length + " 条", "warn");
    actExportBusy = false;
  }).catch(function(ex){
    actExportBusy = false;
    toast("导出失败：" + (ex.message || "请稍后再试"), "bad");
  });
}
if(actExportBtn && actExportMenu){
  actExportBtn.addEventListener("click", function(){
    if(UI.popOpen(actExportMenu)){ UI.closeAllPops(); return; }
    actExportMenu.innerHTML = actExportMenuHTML();
    UI.openPop(actExportMenu, actExportBtn, {width:220});
  });
  actExportMenu.addEventListener("click", function(e){
    var item = e.target.closest("[data-act-export]");
    if(!item) return;
    UI.closeAllPops();
    exportActivity(item.getAttribute("data-act-export"));
  });
}
/* ---------- 活动组合筛选：动作 / 操作人 / 时间范围 / 关键词 ---------- */
function actActionOptions(type){
  var ids = ACT_ACTIONS[type] || [];
  if(!type){
    ids = [];
    Object.keys(ACT_ACTIONS).forEach(function(k){
      ACT_ACTIONS[k].forEach(function(a){ if(ids.indexOf(a) < 0) ids.push(a); });
    });
  }
  return ids.map(function(a){
    return {id:a, label:ACT_LABEL[a] || a};
  });
}
function actFilterHTML(){
  var f = actState.filters || {};
  var actions = actActionOptions(actState.type).map(function(a){
    return '<option value="' + esc(a.id) + '"' + (f.action === a.id ? " selected" : "") + '>' + esc(a.label) + '</option>';
  }).join("");
  var members = (actState.members || []).map(function(m){
    return '<option value="' + esc(m.userId) + '"' + (f.actor === m.userId ? " selected" : "") + '>' + esc(m.displayName || m.username || m.userId) + '</option>';
  }).join("");
  var ranges = ACT_RANGES.map(function(r){
    return '<option value="' + esc(r.id) + '"' + (f.range === r.id ? " selected" : "") + '>' + esc(r.label) + '</option>';
  }).join("");
  return '<div class="menu-title">筛选活动</div>'
    + '<div class="menu-field"><select class="select" id="actFilterAction" style="width:100%" aria-label="动作">'
    + '<option value="">全部动作</option>' + actions + '</select></div>'
    + '<div class="menu-field"><select class="select" id="actFilterActor" style="width:100%" aria-label="操作人">'
    + '<option value="">全部成员</option>' + members + '</select></div>'
    + '<div class="menu-field"><select class="select" id="actFilterRange" style="width:100%" aria-label="时间范围">'
    + ranges + '</select></div>'
    + '<div class="menu-field"><input class="input" id="actFilterQ" type="search" maxlength="50"'
    + ' placeholder="标题、详情、项目或操作人" value="' + esc(f.q || "") + '" aria-label="关键词"></div>'
    + '<div class="menu-foot"><button class="btn sm ghost" type="button" data-act-filter-reset>重置</button>'
    + '<button class="btn sm primary" type="button" data-act-filter-apply>应用</button></div>';
}
function openActFilters(){
  actFilterPop.innerHTML = actFilterHTML();
  UI.openPop(actFilterPop, actFilterBtn, {width:260, align:"right"});
  var wsId = rt.currentWs && rt.currentWs.id;
  if(actState.members && actState.membersWs === wsId) return;
  API.getAllPages("/api/workspaces/" + encodeURIComponent(wsId) + "/members").then(function(list){
    if(!rt.currentWs || rt.currentWs.id !== wsId || !UI.popOpen(actFilterPop)) return;
    actState.members = list || [];
    actState.membersWs = wsId;
    /* 成员异步到达会重绘面板，先暂存用户已选的值 */
    function current(id){ var el = document.getElementById(id); return el ? el.value : ""; }
    var keep = {action: current("actFilterAction"), actor: current("actFilterActor"),
      range: current("actFilterRange"), q: current("actFilterQ")};
    actFilterPop.innerHTML = actFilterHTML();
    ["actFilterAction", "actFilterActor", "actFilterRange"].forEach(function(id){
      var el = document.getElementById(id);
      var key = id === "actFilterAction" ? "action" : (id === "actFilterActor" ? "actor" : "range");
      if(el) el.value = keep[key];
    });
    var nextQ = document.getElementById("actFilterQ");
    if(nextQ) nextQ.value = keep.q;
  }).catch(function(){ /* 成员列表拿不到时保留「全部成员」 */ });
}
function applyActFilters(){
  var action = document.getElementById("actFilterAction");
  var actor = document.getElementById("actFilterActor");
  var range = document.getElementById("actFilterRange");
  var keyword = document.getElementById("actFilterQ");
  actState.filters = {
    action: action ? action.value : "",
    actor: actor ? actor.value : "",
    range: range ? range.value : "",
    q: keyword ? keyword.value.trim() : ""
  };
  renderActFilterBadge();
  UI.closeAllPops();
  loadActivity({reset:true});
}
if(actFilterBtn && actFilterPop){
  actFilterBtn.addEventListener("click", function(){
    if(UI.popOpen(actFilterPop)){ UI.closeAllPops(); return; }
    openActFilters();
  });
  actFilterPop.addEventListener("click", function(e){
    if(e.target.closest("[data-act-filter-apply]")){ applyActFilters(); return; }
    if(e.target.closest("[data-act-filter-reset]")){
      actState.filters = {action:"", actor:"", range:"", q:""};
      renderActFilterBadge();
      UI.closeAllPops();
      loadActivity({reset:true});
    }
  });
  actFilterPop.addEventListener("keydown", function(e){
    if(e.key === "Enter" && e.target && e.target.id === "actFilterQ"){ e.preventDefault(); applyActFilters(); }
  });
}
/* ---------- 系统信息 + 审计日志（B6，平台管理员） ---------- */
var AUDIT_LABEL = {
  login:"登录成功", login_fail:"登录失败", logout:"退出登录",
  role_change:"权限变更", export:"数据导出", import:"备份恢复", clear:"清空数据",
  member_add:"添加成员", member_remove:"移除成员", member_company:"标注成员公司", member_job_title:"标注成员岗位",
  project_role:"标注项目角色", workspace_delete:"删除空间",
  project_delete:"删除项目", project_release_policy:"修改发布检查策略", user_create:"新建账号", user_update:"修改账号",
  user_delete:"删除账号", password_reset:"重置密码", user_disable:"禁用账号", user_enable:"启用账号",
  invite_create:"生成邀请链接", invite_revoke:"撤销邀请链接",
  password_change:"修改密码", profile_update:"修改个人资料", work_hours_update:"修改计时设置",
  mail_settings_update:"修改邮件服务器", ai_config_update:"修改 AI 配置",
  ai_shared_config_update:"修改团队 AI 配置", ai_assistant_exec:"AI 助手执行",
  gantt_share_create:"生成甘特分享", gantt_share_revoke:"撤销甘特分享", manager_nudge:"管理催办",
  test_case_delete:"删除测试用例", test_case_import:"导入测试用例",
  test_case_create:"新建测试用例", test_case_update:"编辑测试用例",
  test_case_batch_update:"批量设置用例",
  test_case_move_module:"用例移动目录", test_case_move_undo:"撤销用例移动",
  test_module_create:"新建用例目录", test_module_update:"编辑用例目录", test_module_delete:"删除用例目录",
  case_set_create:"新建用例分组", case_set_update:"编辑用例分组", case_set_delete:"删除用例分组",
  case_set_members_add:"分组加入用例", case_set_members_remove:"分组移出用例",
  test_plan_create:"新建测试计划", test_plan_update:"编辑测试计划",
  test_plan_cases_add:"计划加入用例", test_plan_cases_remove:"计划移出用例",
  test_plan_required:"计划必测标记", test_plan_run:"计划批量执行",
  test_plan_delete:"删除测试计划", test_plan_status:"测试计划状态变更",
  comment_edit:"编辑评论", comment_delete:"删除评论", task_purge:"彻底删除任务",
  demand_delete:"删除需求", requirement_doc_delete:"删除需求文档",
  branch_delete:"删除分支", version_delete:"删除版本"
};
var AUDIT_TARGET = {
  auth:"登录", user:"账号", workspace:"空间", member:"成员", project:"项目", project_set:"项目集", data:"数据",
  invite:"邀请", mail_settings:"邮件配置", ai_shared_setting:"团队 AI", gantt_share:"甘特分享",
  test_case:"测试用例", test_plan:"测试计划", comment:"评论",
  test_module:"用例目录", case_set:"用例分组",
  task:"工作项", demand:"需求", requirement_doc:"需求文档", branch:"分支", project_version:"版本"
};
var auditState = { page:1, size:50, total:0, pages:1, loading:false };

function fmtBytes(n){
  var v = Number(n) || 0;
  if(v < 1024) return v + " B";
  var units = ["KB","MB","GB","TB"], i = -1;
  do { v /= 1024; i++; } while(v >= 1024 && i < units.length - 1);
  return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + " " + units[i];
}
function fmtUptime(sec){
  var s = Math.max(0, Number(sec) || 0);
  var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if(d > 0) return d + " 天 " + h + " 小时";
  if(h > 0) return h + " 小时 " + m + " 分";
  return m + " 分钟";
}
function fmtAuditTs(value){
  if(!value) return "—";
  return String(value).replace("T", " ").slice(0, 19);
}
function auditParams(){
  return {
    q: ($("auditQ") && $("auditQ").value.trim()) || "",
    action: ($("auditAction") && $("auditAction").value) || "",
    result: ($("auditResult") && $("auditResult").value) || "",
    from: ($("auditFrom") && $("auditFrom").value) || "",
    to: ($("auditTo") && $("auditTo").value) || ""
  };
}
function loadAudit(page){
  if(!$("auditBody")) return;
  if(auditState.loading) return;
  auditState.loading = true;
  auditState.page = page || 1;
  var p = auditParams();
  p.page = auditState.page;
  p.size = auditState.size;
  $("auditBody").innerHTML = '<tr><td colspan="7" class="audit-empty">加载中…</td></tr>';
  API.getGlobal("/api/admin/audit/logs", p).then(function(data){
    auditState.loading = false;
    renderAudit(data || {});
  }).catch(function(ex){
    auditState.loading = false;
    $("auditBody").innerHTML = '<tr><td colspan="7" class="audit-empty">加载失败：' +
      esc(ex.message || "网络异常") + '</td></tr>';
  });
}
function renderAudit(data){
  var list = data.items || [];
  auditState.total = data.total || 0;
  auditState.page = data.page || 1;
  auditState.size = data.size || 50;
  auditState.pages = Math.max(1, Math.ceil(auditState.total / auditState.size));
  if($("auditCount")) $("auditCount").textContent = "共 " + auditState.total + " 条 · 全空间";
  if($("auditHint")) $("auditHint").textContent = "登录成功/失败、权限变更、删除、账号安全、配置变更、数据导出、备份恢复等安全事件；保留 " +
    (data.retentionDays || 90) + " 天，可按条件筛选并导出 CSV。";
  if(!list.length){
    $("auditBody").innerHTML = '<tr><td colspan="7" class="audit-empty">当前条件下没有审计记录</td></tr>';
  }else{
    $("auditBody").innerHTML = list.map(function(a){
      var target = a.targetName || a.targetId || "—";
      var kind = AUDIT_TARGET[a.targetType] || a.targetType || "";
      var ok = a.result !== "fail";
      return '<tr>' +
        '<td class="audit-time">' + esc(fmtAuditTs(a.createdAt)) + '</td>' +
        '<td class="audit-actor">' + esc(a.actorName || "系统") + '</td>' +
        '<td><span class="tag tag-ghost">' + esc(AUDIT_LABEL[a.action] || a.action) + '</span></td>' +
        '<td class="audit-target" title="' + esc(target) + '">' + esc(target) +
          (kind ? '<span class="audit-kind">' + esc(kind) + '</span>' : '') + '</td>' +
        '<td><span class="tag ' + (ok ? "tag-success" : "tag-danger") + '">' + (ok ? "成功" : "失败") + '</span></td>' +
        '<td class="audit-detail" title="' + esc(a.detail || "") + '">' + esc(a.detail || "—") + '</td>' +
        '<td class="audit-ip">' + esc(a.ip || "—") + '</td>' +
      '</tr>';
    }).join("");
  }
  if($("auditPage")){
    $("auditPage").textContent = auditState.total
      ? ("第 " + auditState.page + " / " + auditState.pages + " 页 · 保留 " + (data.retentionDays || 90) + " 天")
      : "";
  }
  if($("auditPrev")) $("auditPrev").disabled = auditState.page <= 1;
  if($("auditNext")) $("auditNext").disabled = !data.hasMore;
}
function loadSystemInfo(){
  if(!$("sysGrid")) return;
  $("sysGrid").innerHTML = '<div class="sys-card sys-loading">加载中…</div>';
  API.get("/api/admin/system/info").then(function(d){
    renderSystemInfo(d || {});
  }).catch(function(ex){
    $("sysGrid").innerHTML = '<div class="sys-card sys-loading">加载失败：' + esc(ex.message || "网络异常") + '</div>';
  });
}
function sysKv(rows){
  return '<dl class="sys-kv">' + rows.map(function(r){
    return '<div><dt>' + esc(r[0]) + '</dt><dd' + (r[2] ? ' class="' + r[2] + '"' : '') + '>' + esc(r[1] == null || r[1] === "" ? "—" : r[1]) + '</dd></div>';
  }).join("") + '</dl>';
}
function sysCard(title, badge, body, tone){
  return '<div class="sys-card' + (tone ? " " + tone : "") + '">' +
    '<div class="sys-card-h"><span>' + esc(title) + '</span>' +
    (badge ? '<span class="tag ' + (badge.tone || "tag-ghost") + '">' + esc(badge.text) + '</span>' : '') +
    '</div>' + body + '</div>';
}
function renderSystemInfo(d){
  var app = d.app || {}, rtInfo = d.runtime || {}, db = d.database || {};
  var storage = d.storage || {}, mail = d.mail || {}, hook = d.webhook || {};
  var sse = d.sse || {}, backup = d.backup || {}, audit = d.audit || {};
  var dbOk = db.status === "up";
  var cards = [];
  cards.push(sysCard("版本与运行", { text:"v" + (app.version || "—") }, sysKv([
    ["启动时间", app.startedAt],
    ["已运行", fmtUptime(app.uptimeSeconds)],
    ["Java", (rtInfo.javaVersion || "—") + (rtInfo.javaVendor ? " · " + rtInfo.javaVendor : "")],
    ["系统", (rtInfo.osName || "—") + " / " + (rtInfo.osArch || "—")],
    ["内存", fmtBytes(rtInfo.usedMemoryBytes) + " / " + fmtBytes(rtInfo.maxMemoryBytes)]
  ]), dbOk ? "" : "sys-warn"));
  cards.push(sysCard("数据库", { text: dbOk ? "连接正常" : "连接异常", tone: dbOk ? "tag-success" : "tag-danger" }, sysKv([
    ["状态", dbOk ? "up" : "down"],
    ["版本", db.version],
    ["附件文件", (storage.fileCount || 0) + " 个 · " + fmtBytes(storage.totalBytes)],
    ["存储目录", storage.path],
    ["磁盘可用", storage.diskUsableBytes == null ? null : fmtBytes(storage.diskUsableBytes) + " / " + fmtBytes(storage.diskTotalBytes)]
  ]), dbOk ? "" : "sys-warn"));
  var mailUnknown = Number(mail.unknown) || 0;
  var mailRows = [
    ["已发送", mail.sent || 0],
    ["等待重试", mail.pending || 0],
    ["最终失败", mail.failed || 0]
  ];
  if(mailUnknown > 0) mailRows.push(["疑似已发出", mailUnknown + " 封 · 结果未回写，可能已送达，勿盲目重复补发"]);
  mailRows.push(["最近一封", mail.lastSentAt || mail.lastAt], ["最近错误", mail.lastError]);
  cards.push(sysCard("邮件投递", { text: mail.enabled ? "已启用" : "未启用", tone: mail.enabled ? "tag-success" : "tag-ghost" }, sysKv(mailRows), mail.failed > 0 || mailUnknown > 0 ? "sys-warn" : ""));
  var hookState = hook.configured ? (hook.enabled === false ? "已配置 · 关闭" : "已配置") : "未配置";
  cards.push(sysCard("外部推送（当前空间）", { text: hook.workspaceName || "未知空间", tone: "tag-ghost" }, sysKv([
    ["状态", hookState],
    ["渠道", hook.channel],
    ["站内通知", hook.inAppEnabled === false ? "关闭" : "开启"],
    ["最近推送", hook.lastAt],
    ["最近结果", hook.lastStatus]
  ]), !hook.configured ? "sys-warn" : ""));
  cards.push(sysCard("实时连接", { text: (sse.connections || 0) + " 条", tone: (sse.connections ? "tag-success" : "tag-ghost") }, sysKv([
    ["SSE 连接", sse.connections || 0],
    ["在线用户", sse.users || 0]
  ])));
  cards.push(sysCard("备份与审计", { text: "审计 " + (audit.total || 0) + " 条", tone: "tag-ghost" }, sysKv([
    ["最近导入/清空", backup.lastImportAt ? (backup.lastImportAction === "clear" ? "清空" : "导入") + " · " + backup.lastImportAt : null],
    ["导入说明", backup.lastImportDetail],
    ["最近导出", backup.lastExportAt ? backup.lastExportDetail + " · " + backup.lastExportAt : null],
    ["最早审计", audit.oldestAt],
    ["审计总数", audit.total || 0]
  ])));
  $("sysGrid").innerHTML = cards.join("");
}
function resetAuditFilters(){
  ["auditQ","auditFrom","auditTo"].forEach(function(id){ if($(id)) $(id).value = ""; });
  if($("auditAction")) $("auditAction").value = "";
  if($("auditResult")) $("auditResult").value = "";
  loadAudit(1);
}
function exportAuditCsv(){
  var p = auditParams(), parts = [];
  for(var k in p){
    if(Object.prototype.hasOwnProperty.call(p, k) && p[k]) parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(p[k]));
  }
  var url = API.url("/api/admin/audit/logs.csv" + (parts.length ? "?" + parts.join("&") : ""));
  fetch(url, { credentials:"same-origin" }).then(function(res){
    if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
    if(!res.ok) throw new Error("请求失败（HTTP " + res.status + "）");
    return res.blob();
  }).then(function(blob){
    var u = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = u;
    a.download = "audit-" + rt.TODAY_ISO + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(u); }, 1500);
    toast("已导出审计日志 CSV", "fs");
  }).catch(function(ex){
    toast("导出失败：" + (ex.message || "网络异常"), "bad");
  });
}
if($("btnAuditApply")) $("btnAuditApply").addEventListener("click", function(){ loadAudit(1); });
if($("btnAuditReset")) $("btnAuditReset").addEventListener("click", resetAuditFilters);
if($("btnAuditCsv")) $("btnAuditCsv").addEventListener("click", exportAuditCsv);
if($("auditPrev")) $("auditPrev").addEventListener("click", function(){
  if(auditState.page > 1) loadAudit(auditState.page - 1);
});
if($("auditNext")) $("auditNext").addEventListener("click", function(){
  if(auditState.page < auditState.pages) loadAudit(auditState.page + 1);
});
if($("auditQ")) $("auditQ").addEventListener("keydown", function(e){
  if(e.key === "Enter"){ e.preventDefault(); loadAudit(1); }
});
if($("auditAction")) $("auditAction").addEventListener("change", function(){ loadAudit(1); });
if($("auditResult")) $("auditResult").addEventListener("change", function(){ loadAudit(1); });

/* ---------- 操作流水（全站，平台管理员） ---------- */
var opState = { page:1, size:50, total:0, pages:1, loading:false, spaces:null, spacesPromise:null };
var opSeq = 0;
function opParams(){
  return {
    q: ($("opQ") && $("opQ").value.trim()) || "",
    source: ($("opSource") && $("opSource").value) || "",
    workspace: ($("opWorkspace") && $("opWorkspace").value) || "",
    from: ($("opFrom") && $("opFrom").value) || "",
    to: ($("opTo") && $("opTo").value) || ""
  };
}
function loadOpSpaces(){
  if(opState.spaces || opState.spacesPromise) return;
  opState.spacesPromise = API.getGlobal("/api/admin/operations/spaces").then(function(list){
    opState.spaces = list || [];
    var sel = $("opWorkspace");
    if(sel){
      var cur = sel.value;
      sel.innerHTML = '<option value="">全部空间</option>' + opState.spaces.map(function(s){
        return '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>';
      }).join("");
      if(cur) sel.value = cur;
    }
  }).catch(function(){
    opState.spacesPromise = null;
  });
}
function opEntityText(o){
  var title = String(o.entityTitle || "").trim();
  if(!title) return o.entityId || "";
  return o.entityNo ? (title + "（" + o.entityNo + "）") : title;
}
function loadOperations(page){
  if(!$("opBody")) return;
  /* 加载中允许再次发起（改筛选/翻页）：序号守卫只渲染最新一次，
     旧写法直接 return 会把用户的新条件静默丢掉 */
  var seq = ++opSeq;
  opState.loading = true;
  opState.page = page || 1;
  var p = opParams();
  p.page = opState.page;
  p.size = opState.size;
  $("opBody").innerHTML = '<tr><td colspan="7" class="audit-empty">加载中…</td></tr>';
  loadOpSpaces();
  API.getGlobal("/api/admin/operations", p).then(function(data){
    if(seq !== opSeq) return;
    opState.loading = false;
    renderOperations(data || {});
  }).catch(function(ex){
    if(seq !== opSeq) return;
    opState.loading = false;
    $("opBody").innerHTML = '<tr><td colspan="7" class="audit-empty">加载失败：' +
      esc(ex.message || "网络异常") + '</td></tr>';
  });
}
function renderOperations(data){
  var list = data.items || [];
  opState.total = data.total || 0;
  opState.page = data.page || 1;
  opState.size = data.size || 50;
  opState.pages = Math.max(1, Math.ceil(opState.total / opState.size));
  if($("opCount")) $("opCount").textContent = "共 " + opState.total + " 条 · 全站";
  if(!list.length){
    $("opBody").innerHTML = '<tr><td colspan="7" class="audit-empty">当前条件下没有操作记录</td></tr>';
  }else{
    $("opBody").innerHTML = list.map(function(o){
      var target = opEntityText(o) || "—";
      var sub = o.projectName || "";
      return '<tr>' +
        '<td class="audit-time">' + esc(fmtAuditTs(o.at)) + '</td>' +
        '<td class="audit-target">' + esc(o.workspaceName || "平台") + '</td>' +
        '<td class="audit-actor">' + esc(o.actorName || "系统") + '</td>' +
        '<td><span class="tag ' + (o.source === "security" ? "tag-danger" : "tag-ghost") + '">' +
          esc(o.categoryLabel || o.category || "—") + '</span></td>' +
        '<td><span class="tag tag-ghost">' + esc(o.actionLabel || o.action || "—") + '</span>' +
          (o.result === "fail" ? ' <span class="tag tag-danger">失败</span>' : '') + '</td>' +
        '<td class="audit-target" title="' + esc(target) + '">' + esc(target) +
          (sub ? '<span class="audit-kind">' + esc(sub) + '</span>' : '') + '</td>' +
        '<td class="audit-detail" title="' + esc(o.detail || "") + '">' + esc(o.detail || "—") + '</td>' +
      '</tr>';
    }).join("");
  }
  if($("opPage")){
    $("opPage").textContent = opState.total
      ? ("第 " + opState.page + " / " + opState.pages + " 页 · 未选开始日期时默认近 " + (data.defaultDays || 30) + " 天")
      : "";
  }
  if($("opPrev")) $("opPrev").disabled = opState.page <= 1;
  if($("opNext")) $("opNext").disabled = !data.hasMore;
}
function resetOpFilters(){
  ["opQ","opFrom","opTo"].forEach(function(id){ if($(id)) $(id).value = ""; });
  if($("opSource")) $("opSource").value = "";
  if($("opWorkspace")) $("opWorkspace").value = "";
  loadOperations(1);
}
function exportOperationsCsv(){
  var p = opParams(), parts = [];
  for(var k in p){
    if(Object.prototype.hasOwnProperty.call(p, k) && p[k]) parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(p[k]));
  }
  var url = API.url("/api/admin/operations.csv" + (parts.length ? "?" + parts.join("&") : ""));
  fetch(url, { credentials:"same-origin" }).then(function(res){
    if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
    if(!res.ok) throw new Error("请求失败（HTTP " + res.status + "）");
    return res.blob();
  }).then(function(blob){
    var u = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = u;
    a.download = "operations-" + rt.TODAY_ISO + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(u); }, 1500);
    toast("已导出操作流水 CSV", "fs");
  }).catch(function(ex){
    toast("导出失败：" + (ex.message || "网络异常"), "bad");
  });
}
if($("btnOpApply")) $("btnOpApply").addEventListener("click", function(){ loadOperations(1); });
if($("btnOpReset")) $("btnOpReset").addEventListener("click", resetOpFilters);
if($("btnOpCsv")) $("btnOpCsv").addEventListener("click", exportOperationsCsv);
if($("opPrev")) $("opPrev").addEventListener("click", function(){
  if(opState.page > 1) loadOperations(opState.page - 1);
});
if($("opNext")) $("opNext").addEventListener("click", function(){
  if(opState.page < opState.pages) loadOperations(opState.page + 1);
});
if($("opQ")) $("opQ").addEventListener("keydown", function(e){
  if(e.key === "Enter"){ e.preventDefault(); loadOperations(1); }
});
if($("opSource")) $("opSource").addEventListener("change", function(){ loadOperations(1); });
if($("opWorkspace")) $("opWorkspace").addEventListener("change", function(){ loadOperations(1); });

$("btnWsSave").addEventListener("click", saveSpaceChanges);
$("btnNotifyTest").addEventListener("click", function(){
  var btn = $("btnNotifyTest");
  btn.disabled = true;
  API.post("/api/notify/test", {}).then(function(res){
    btn.disabled = false;
    /* §8.3：测试必须走与定时任务相同的开关判断，未开启时如实说明，不给「假绿」 */
    if(res && res.sent){
      toast("测试推送已发送（渠道返回成功）", "fs");
    }else{
      toast((res && res.reason) || "未发送（无逾期或今日到期工作项）", "warn");
    }
    loadNotifyStatus();
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "推送失败", "bad");
  });
});
function memberOptionsEl(){ return $("wsMemberOptions"); }
function setMemberOptionsOpen(open){
  var box = memberOptionsEl();
  if(box) box.hidden = !open;
  if(wsMemberName) wsMemberName.setAttribute("aria-expanded", open ? "true" : "false");
}
function resetMemberPicker(){
  wsMemberSelected = null;
  wsMemberCandidates = {};
  wsMemberSeq++;
  if(wsMemberName) wsMemberName.value = "";
  if($("btnWsMemberAdd")) $("btnWsMemberAdd").disabled = true;
  var box = memberOptionsEl();
  if(box) box.innerHTML = "";
  setMemberOptionsOpen(false);
}
/* 无账号的人怎么进空间：平台管理员可直接去新建，其他人只能请平台管理员建号。 */
function updateInviteAccountHint(isAdmin){
  var text = $("inviteNoAccountText"), btn = $("btnInviteCreateAccount");
  if(text) text.textContent = isAdmin
    ? "对方还没有账号？"
    : "对方还没有账号？请联系平台管理员先新建账号。";
  if(btn) btn.hidden = !isAdmin;
}
function openCreateAccountFromMember(q){
  var isAdmin = !!(rt.currentUser && rt.currentUser.role === "admin");
  if(!isAdmin){ toast("请联系平台管理员先新建账号", "warn"); return; }
  setMemberOptionsOpen(false);
  platformTab = "account";
  setSettingsTab("platform");
  var login = String(q || "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 32);
  setTimeout(function(){
    if($("uNewName") && login) $("uNewName").value = login;
    if($("uNewDisplay") && q) $("uNewDisplay").value = String(q).slice(0, 32);
    if($("uNewName")) $("uNewName").focus();
    var pane = $("set-account");
    if(pane && pane.scrollIntoView) pane.scrollIntoView({ block:"start", behavior:"smooth" });
  }, 60);
}
function renderMemberOptions(list){
  var box = memberOptionsEl();
  if(!box) return;
  wsMemberCandidates = {};
  (list || []).forEach(function(u){ wsMemberCandidates[u.id] = u; });
  if(!list || !list.length){
    var q = wsMemberName ? wsMemberName.value.trim() : "";
    var isAdmin = !!(rt.currentUser && rt.currentUser.role === "admin");
    box.innerHTML = '<div class="member-option-empty">没有匹配的账号。' +
      (isAdmin
        ? '<button class="link-btn" type="button" data-create-account="' + esc(q) + '">去新建账号</button>'
        : '请联系平台管理员先新建账号。') +
      '</div>';
    setMemberOptionsOpen(true);
    return;
  }
  box.innerHTML = list.map(function(u){
    var inWs = !!u.inWorkspace;
    return '<button class="member-option' + (inWs ? " is-member" : "") + '" type="button" role="option" data-cid="' + esc(u.id) + '"' +
      (inWs ? ' aria-disabled="true"' : "") + '>' +
      '<span class="nm">' + esc(u.displayName || u.username) + '</span>' +
      '<span class="sub">@' + esc(u.username) + (inWs ? ' · 已在空间内' : '') + '</span></button>';
  }).join("");
  setMemberOptionsOpen(true);
}
function searchMemberCandidates(){
  if(!rt.currentWs) return;
  var q = wsMemberName.value.trim();
  var box = memberOptionsEl();
  if(box) box.innerHTML = '<div class="member-option-empty">搜索中…</div>';
  var seq = ++wsMemberSeq;
  API.getAllPages("/api/workspaces/" + encodeURIComponent(rt.currentWs.id) +
    "/member-candidates", { q: q }).then(function(list){
    if(seq !== wsMemberSeq) return;
    renderMemberOptions(list);
  }).catch(function(ex){
    if(seq !== wsMemberSeq) return;
    if(box) box.innerHTML = '<div class="member-option-empty">搜索失败：' + esc(ex.message || "网络异常") + '</div>';
    setMemberOptionsOpen(true);
  });
}
wsMemberName.addEventListener("input", function(){
  wsMemberSelected = null;
  $("btnWsMemberAdd").disabled = true;
  wsMemberSeq++;
  clearTimeout(wsMemberTimer);
  if(!wsMemberName.value.trim()){ setMemberOptionsOpen(false); return; }
  wsMemberTimer = setTimeout(searchMemberCandidates, 250);
});
wsMemberName.addEventListener("focus", function(){
  if(!wsMemberName.value.trim()) searchMemberCandidates();
});
wsMemberName.addEventListener("keydown", function(e){
  if(e.key === "Escape"){ setMemberOptionsOpen(false); return; }
  if(e.key === "Enter"){
    e.preventDefault();
    if(wsMemberSelected){ $("btnWsMemberAdd").click(); return; }
    var first = memberOptionsEl() && memberOptionsEl().querySelector("[data-cid]");
    if(first) first.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  }
});
$("wsMemberOptions").addEventListener("mousedown", function(e){
  var opt = e.target.closest("[data-cid]");
  if(!opt) return;
  e.preventDefault();
  var u = wsMemberCandidates[opt.dataset.cid];
  if(!u) return;
  if(u.inWorkspace){ setMemberOptionsOpen(false); toast("该账号已在当前空间内", "warn"); return; }
  wsMemberSelected = u;
  wsMemberName.value = (u.displayName || u.username) + " (@" + u.username + ")";
  $("btnWsMemberAdd").disabled = false;
  setMemberOptionsOpen(false);
});
$("wsMemberOptions").addEventListener("click", function(e){
  var b = e.target.closest("[data-create-account]");
  if(!b) return;
  openCreateAccountFromMember(b.dataset.createAccount || "");
});
document.addEventListener("click", function(e){
  if(!e.target || !e.target.closest || !e.target.closest("#wsMemberAdd")) setMemberOptionsOpen(false);
});
$("btnWsMemberAdd").addEventListener("click", function(){
  if(!wsMemberSelected){ toast("请先从搜索结果中选择成员", "warn"); return; }
  var un = wsMemberSelected.username;
  API.post("/api/workspaces/" + encodeURIComponent(rt.currentWs.id) + "/members", { username: un }).then(function(){
    toast("已添加成员 @" + un, "fs");
    resetMemberPicker();
    loadWsMemberList({silent:true});
    loadWorkspaces(rt.currentUser);
  }).catch(function(ex){ toast(ex.message || "添加失败", "bad"); });
});
wsMemberList.addEventListener("click", function(e){
  if(e.target.closest("[data-member-label-options]")){ openMemberLabelOptions(); return; }
  var dept = e.target.closest("[data-member-dept]");
  if(dept){ startMemberDeptEdit(dept); return; }
  var job = e.target.closest("[data-member-job-title]");
  if(job){ editMemberLabel(job.dataset.memberJobTitle, "job-title"); return; }
  var company = e.target.closest("[data-member-company]");
  if(company){
    editMemberCompany(company.dataset.memberCompany);
    return;
  }
  var accessBtn = e.target.closest("[data-member-access]");
  if(accessBtn){ closeMemberAccessPop(); openProjectAccessDrawer(accessBtn.dataset.memberAccess); return; }
  var titleBtn = e.target.closest("[data-member-title]");
  if(titleBtn){
    closeMemberAccessPop();
    openMemberBulkTitle([memberById(titleBtn.dataset.memberTitle)]);
    return;
  }
  var del = e.target.closest("[data-mid-del]");
  if(!del) return;
  var uid = del.dataset.midDel;
  var isSelf = rt.currentUser && uid === rt.currentUser.id;
  UI.showConfirm({
    title: isSelf ? "退出空间" : "移除成员",
    msg: isSelf ? "确定退出该空间？你的工作项会保留在空间里。" : "确定移除该成员？",
    okText: isSelf ? "退出空间" : "移除成员"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/workspaces/" + encodeURIComponent(rt.currentWs.id) + "/members/" + encodeURIComponent(uid)).then(function(){
      if(isSelf){ toast("已退出空间", "fs"); window.location.reload(); }
      else { toast("已移除成员", "fs"); loadWsMemberList({silent:true}); loadWorkspaces(rt.currentUser); }
    }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
  });
});
$("btnWsLeave").addEventListener("click", function(){
  if(!rt.currentWs || !rt.currentUser) return;
  UI.showConfirm({
    title:"退出空间",
    msg:"确定退出空间「" + esc(rt.currentWs.name) + "」？你的工作项会保留在空间里。",
    okText:"退出空间"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/workspaces/" + encodeURIComponent(rt.currentWs.id) + "/members/" + encodeURIComponent(rt.currentUser.id)).then(function(){
      toast("已退出空间", "fs");
      window.location.reload();
    }).catch(function(ex){ toast(ex.message || "退出失败", "bad"); });
  });
});
$("btnWsDelete").addEventListener("click", function(){
  if(!rt.currentWs) return;
  $("dlgWsDeleteName").textContent = "「" + rt.currentWs.name + "」";
  $("dlgWsDeleteInput").value = "";
  $("fDlgWsDelete").classList.remove("invalid");
  $("dlgWsDeleteOk").disabled = true;
  UI.openModal($("dlgWsDelete"));
});
$("dlgWsDeleteInput").addEventListener("input", function(){
  $("dlgWsDeleteOk").disabled = !rt.currentWs || this.value !== rt.currentWs.name;
  $("fDlgWsDelete").classList.remove("invalid");
});
$("dlgWsDeleteForm").addEventListener("submit", function(e){
  e.preventDefault();
  if($("dlgWsDeleteOk").disabled) return;
  var inp = $("dlgWsDeleteInput");
  if(!rt.currentWs || inp.value !== rt.currentWs.name){
    $("fDlgWsDelete").classList.add("invalid");
    return;
  }
  var btn = $("dlgWsDeleteOk");
  btn.disabled = true;
  API.del("/api/workspaces/" + encodeURIComponent(rt.currentWs.id)).then(function(){
    toast("空间已删除", "fs");
    window.location.reload();
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "删除失败", "bad");
  });
});
if($("btnInviteCreateAccount")) $("btnInviteCreateAccount").addEventListener("click", function(){
  openCreateAccountFromMember("");
});
if($("btnOpenTrash")) $("btnOpenTrash").addEventListener("click", function(){ showView("trash"); });
$("btnInviteGen").addEventListener("click", function(){
  openInviteCreate();
});
$("inviteList").addEventListener("click", function(e){
  var row = e.target.closest("[data-invite-id]");
  if(!row || !rt.currentWs) return;
  var id = row.dataset.inviteId;
  if(e.target.closest("[data-invite-copy]")){
    copyToClipboard(inviteLink(id), "邀请链接已复制（对方需先有账号，登录后打开即可加入）");
    return;
  }
  if(e.target.closest("[data-invite-del]")){
    UI.showConfirm({
      title:"撤销邀请链接",
      msg:"撤销后该链接立即失效，已加入的成员不受影响。",
      okText:"撤销链接"
    }).then(function(ok){
      if(!ok) return;
      API.del("/api/workspaces/" + encodeURIComponent(rt.currentWs.id) + "/invites/" + encodeURIComponent(id)).then(function(){
        toast("已撤销邀请链接", "fs");
        loadInvites({silent:true});
      }).catch(function(ex){ toast(ex.message || "撤销失败", "bad"); });
    });
  }
});
$("btnExport").addEventListener("click", function(){
  API.get("/api/export").then(function(data){
    triggerDownload(BACKUP_NAME, JSON.stringify(data, null, 2), "application/json");
    toast("已导出任务备份（含工作项/项目/评论/甘特依赖与基线/文档/分支/版本/需求池/测试用例/文档评论）", "fs");
  }).catch(function(ex){ toast("导出失败：" + (ex.message || "网络异常"), "bad"); });
});
$("btnImport").addEventListener("click", function(){ $("fileImport").click(); });
if($("btnGridImport")) $("btnGridImport").addEventListener("click", function(){
  openImportDialog("task", {
    onDone: function(){
      loadBoard({animate:true});
      loadReqs();
    }
  });
});
$("fileImport").addEventListener("change", function(e){
  var f = e.target.files && e.target.files[0];
  e.target.value = "";
  if(!f) return;
  UI.showConfirm({
    title:"导入任务备份",
    msg:"导入会覆盖当前空间的工作项、回收站、项目、子任务、标签、工时、评论、甘特依赖与基线，并按工作项重建完成归档；同时清空工作项通知。已选文件：<b>" +
      esc(f.name) + "</b>。<br><br>附件、操作时间线、保存视图、看板列/分类<b>不会被导入或删除</b>。" +
      "<br><br>v6 备份会连同<b>文档与分支</b>一起覆盖恢复，v8 备份还会恢复<b>项目版本、版本工作项绑定、需求池与首版上线日</b>，v10 备份还会恢复<b>测试用例、执行流水与文档评论</b>；旧备份不含这些数据时保留现状。旧备份不含依赖/基线（v4 之前也不含评论）：缺失的部分导入后会被清空。建议先导出一份当前任务备份。导入后当前空间的只读分享链接会失效。",
    okText:"继续导入"
  }).then(function(ok){
    if(!ok) return;
    f.text().then(function(text){
      var data;
      try{ data = JSON.parse(text); }
      catch(err){ toast("导入失败：文件不是有效的 JSON", "bad"); return; }
      if(!data || Object.prototype.toString.call(data.tasks) !== "[object Array]"){
        toast("导入失败：文件中未找到任务数据", "bad");
        return;
      }
      API.post("/api/import", data).then(function(res){
        toast("已从备份恢复 " + res.tasks + " 项工作项 / " + res.reqs + " 项项目" +
          (res.reqDocs ? " / " + res.reqDocs + " 份文档" : "") +
          (res.branches ? " / " + res.branches + " 个分支" : "") +
          (res.versions ? " / " + res.versions + " 个版本" : "") +
          (res.demands ? " / " + res.demands + " 条需求池" : "") +
          (res.testCases ? " / " + res.testCases + " 条用例" : "") +
          (res.docComments ? " / " + res.docComments + " 条文档评论" : "") +
          (res.caseTaskLinks ? " / " + res.caseTaskLinks + " 条用例关联" : "") +
          (res.skippedCaseTaskLinks ? "（跳过 " + res.skippedCaseTaskLinks + " 条未匹配关联）" : "") +
          (res.comments ? " / " + res.comments + " 条评论" : ""), "fs");
        ganttState.undo = [];
        syncGanttUndoUI();
        loadBoard({animate:true});
        loadReqs();
        loadReqDocs(true);
      }).catch(function(ex){ toast("导入失败：" + (ex.message || "网络异常"), "bad"); });
    }).catch(function(){ toast("读取文件失败", "bad"); });
  });
});
$("btnExportCsv").addEventListener("click", function(){
  var csvUrl = API.url("/api/export/csv" + (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
  fetch(csvUrl, { credentials:"same-origin" }).then(function(res){
    if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
    if(!res.ok) throw new Error("请求失败（HTTP " + res.status + "）");
    return res.blob();
  }).then(function(blob){
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "workbench-tasks-" + rt.TODAY_ISO + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
    toast("已导出 CSV", "fs");
  }).catch(function(ex){ toast("导出失败：" + (ex.message || "网络异常"), "bad"); });
});
var btnNavTelemetry = $("btnNavTelemetryCsv");
if(btnNavTelemetry) btnNavTelemetry.addEventListener("click", function(){
  triggerDownload("hourglass-nav-" + rt.TODAY_ISO + ".csv", "\ufeff" + navTelemetryCsv(), "text/csv;charset=utf-8");
  toast("已导出导航使用记录", "fs");
});
var btnReset = $("btnReset"), resetLabel = $("resetLabel");
if(resetLabel) resetLabel.textContent = "清空任务数据";
if(btnReset) btnReset.title = "删除工作项、回收站、项目、子任务、标签、工时、评论、甘特依赖/基线、工作项通知与完成归档、文档（随项目）、文档评论、测试用例、版本与需求池、分享链接失效；分支、附件、时间线、视图、看板列与分类保留";
btnReset.addEventListener("click", function(){
  var n = totalTaskCount(), m = rt.reqList.length;
  var desc = "将删除当前空间的 " + n + " 项工作项与 " + m + " 个项目，以及评论、依赖/基线、文档、文档评论、测试用例、版本与需求池、工作项通知和完成归档；分支、附件、时间线、视图、看板列与分类保留。"
    + "执行前会自动导出当前空间的完整备份。此操作不可撤销。";
  UI.showPrompt({
    title:"清空任务数据",
    desc:desc,
    label:"输入「清空」确认",
    placeholder:"清空",
    maxLength:2,
    required:true,
    okText:"导出备份并清空"
  }).then(function(word){
    if(word === null) return;
    if(word.trim() !== "清空"){ toast("确认文字不正确，未执行清空", "warn"); return; }
    btnReset.disabled = true;
    toast("正在导出备份…", "fs");
    return API.get("/api/export").then(function(data){
      triggerDownload(BACKUP_NAME, JSON.stringify(data, null, 2), "application/json");
      return API.post("/api/import", {v:14, tasks:[], reqs:[], comments:[], deps:[], baseline:[], reqDocs:[], versions:[], demands:[], testCases:[], testCaseRuns:[], docComments:[], demandComments:[]});
    }).then(function(){
      state.q = ""; state.owners = []; state.pris = []; state.cats = []; state.reqs = []; state.reqSets = []; state.reqAll = false;
      state.tags = []; state.types = []; state.columns = []; state.completion = ""; state.due = null; state.focus = false; state.blocked = false;
      searchInput.value = "";
      searchWrap.classList.remove("has");
      saveViewState();
      toast((n + m > 0)
        ? ("已清空 " + n + " 项工作项与 " + m + " 个项目；清空前备份已下载")
        : "任务数据已清空（分支、附件、时间线保留）；清空前备份已下载", "warn");
      ganttState.undo = [];
      syncGanttUndoUI();
      loadBoard({animate:true});
      loadReqs();
      loadReqDocs(true);
    }).catch(function(ex){
      toast("清空失败（备份可能已下载）：" + (ex.message || "网络异常"), "bad");
    }).then(function(){ btnReset.disabled = false; });
  });
});
var SHORTCUT_ROWS = [
  ["N","新建工作项：看板内是列内快速录入；其它视图直接打开新建抽屉（不再强制切回看板）"],
  ["C","新建工作项（打开详情抽屉）"],
  ["?","打开这份帮助（快捷键 + 录入语法）"],
  ["g b / g l / g m","跳转：工作项看板 / 工作项列表 / 我的工作"],
  ["g c / g g / g p","跳转：日历 / 甘特图 / 项目"],
  ["g d / g v / g o","跳转：需求池 / 版本 / 文档"],
  ["g t / g i / g w","跳转：测试 / 逾期与阻塞 / 成员负载"],
  ["g n / g r / g a / g s","跳转：消息 / 周回顾 / 报表 / 设置"],
  ["0 / 1 / 2 / 3","卡片/列表行聚焦时设置优先级 P0–P3"],
  ["Ctrl/⌘ + K","快速记录一条提醒；在面板里切到「搜索」即可全局搜索项目、工作项、文档、需求、用例"],
  ["/","聚焦顶部工作项搜索框：在支持筛选的视图里直接过滤列表"],
  ["Space","卡片/列表行聚焦时打开详情抽屉"],
  ["D","卡片/列表行聚焦时改期（今天 / 明天 / 一周后＝5 个工作日 / 无期限，或选具体日期）"],
  ["X","卡片/列表行聚焦时标记完成；在已完成列内按 X 则取消完成"],
  ["← / →","卡片/列表行聚焦时移动到相邻列"],
  ["↑ / ↓","看板内卡片之间上下移动焦点"],
  ["Delete","卡片/列表行聚焦时移入回收站（可在提示里撤销）"],
  ["Esc","逐层关闭：拖拽 → 确认框 → 浮层 → 抽屉 → 弹窗 → 内联输入 → 搜索"],
  ["Ctrl/⌘ + Enter","保存抽屉或弹窗表单；在评论框内为发送评论"],
  ["Ctrl/⌘ + S","文档编辑页与阅读页就地编辑都立即保存（阅读态按它不弹浏览器另存为）"],
  ["T","日历视图回到今天"],
  ["Ctrl/⌘ + B","收起 / 展开侧边栏"],
  ["录入语法","!P0 优先级 · #项目 · @负责人 · +标签 · %进度 · ~每周 循环 · 明天 / 3天后 / 10-20 日期"]
];
function renderShortcutRows(){
  return SHORTCUT_ROWS.map(function(r){
    return '<div class="done-item">' +
      '<span class="tag tag-ghost" style="font-family:var(--font-mono)">' + esc(r[0]) + '</span>' +
      '<span class="di-main"><span class="di-m">' + esc(r[1]) + '</span></span></div>';
  }).join("");
}
if($("kbdBody")) $("kbdBody").innerHTML = renderShortcutRows();
if($("helpBody")) $("helpBody").innerHTML = renderShortcutRows();
function openHelp(){
  if(!$("dlgHelp")) return;
  UI.openModal($("dlgHelp"));
}
/* 顶栏帮助菜单在 core/app.js 中绑定：设置模块是懒加载的，
   入口不能跟着它一起延后可用 */
if($("dlgHelpX")) $("dlgHelpX").addEventListener("click", function(){ UI.closeModal($("dlgHelp")); });
if($("dlgHelpOk")) $("dlgHelpOk").addEventListener("click", function(){ UI.closeModal($("dlgHelp")); });
var userListEl = $("userList");
var userMembershipState = { loading:false, loaded:false, loadedAt:0, error:"" };
var userMembershipMap = {};
var userMembershipPromise = null;
var userMembershipSeq = 0;
function enterUsersView(){
  if(rt.currentUser && rt.currentUser.role !== "admin"){
    if(userListEl) userListEl.innerHTML = '<div class="foot-note">仅平台管理员可访问账号管理</div>';
    return;
  }
  loadUserMemberships();
  loadUsers(false);
}
function loadUsers(silent){
  if(!userListEl) return;
  if(!silent) userListEl.innerHTML = '<div style="padding:12px 14px">' + UI.skeletonRows(3) + '</div>';
  API.getAllPages("/api/admin/users").then(function(list){
    renderUsers(list);
  }).catch(function(ex){
    if(rt.currentUser && rt.currentUser.role !== "admin"){
      userListEl.innerHTML = '<div class="foot-note">仅平台管理员可访问账号管理</div>';
      return;
    }
    userListEl.innerHTML = UI.errorState(ex.message);
    bindRetry(userListEl, function(){ loadUsers(false); });
  });
}
/* 账号是平台身份，空间角色是「账号 × 空间」的关系。平台管理员可读取全部共享空间成员，这里聚合全部共享空间。 */
function loadUserMemberships(force){
  if(userMembershipPromise && !force) return userMembershipPromise;
  if(userMembershipState.loaded && !force && Date.now() - userMembershipState.loadedAt < 60000) return Promise.resolve();
  userMembershipState.loading = true;
  userMembershipState.error = "";
  var seq = ++userMembershipSeq;
  userMembershipPromise = API.get("/api/admin/workspaces").then(function(list){
    var shared = (list || []).filter(function(ws){ return ws && ws.type !== "personal"; });
    return Promise.all(shared.map(function(ws){
      return API.getAllPages("/api/workspaces/" + encodeURIComponent(ws.id) + "/members").then(function(members){
        return { ws: ws, members: members || [] };
      }).catch(function(){ return { ws: ws, members: [] }; });
    }));
  }).then(function(results){
    if(seq !== userMembershipSeq) return;
    var map = {};
    results.forEach(function(r){
      (r.members || []).forEach(function(m){
        if(!m || !m.userId) return;
        if(!map[m.userId]) map[m.userId] = [];
        map[m.userId].push({ workspaceId:r.ws.id, workspaceName:r.ws.name, role:m.role || "member" });
      });
    });
    userMembershipMap = map;
    userMembershipState.loaded = true;
    userMembershipState.loadedAt = Date.now();
    userMembershipState.loading = false;
    userMembershipPromise = null;
    if(userCache.length) renderUsers(userCache);
  }).catch(function(ex){
    if(seq !== userMembershipSeq) return;
    userMembershipState.loading = false;
    userMembershipState.error = (ex && ex.message) || "网络异常";
    userMembershipPromise = null;
    if(userCache.length) renderUsers(userCache);
  });
  return userMembershipPromise;
}
function userSpacesCell(u){
  if(userMembershipState.loading && !userMembershipState.loaded) return '<span class="foot-note">加载中…</span>';
  if(userMembershipState.error) return '<span class="foot-note" title="' + esc(userMembershipState.error) + '">加载失败</span>';
  var list = userMembershipMap[u.id] || [];
  if(!list.length) return '<span class="foot-note">未加入共享空间</span>';
  var shown = list.slice(0, 2).map(function(m){
    return '<span class="tag ghost" title="' + esc(m.workspaceName + " · " + roleLabel(m.role)) + '">' +
      esc(m.workspaceName) + ' · ' + esc(roleLabel(m.role)) + '</span>';
  }).join("");
  var more = list.length > 2 ? '<span class="tag ghost">+' + (list.length - 2) + '</span>' : '';
  return '<button class="user-spaces" type="button" data-u-spaces="' + esc(u.id) + '" title="查看所属空间与空间角色">' +
    shown + more + '</button>';
}
function openUserSpaces(u){
  var list = (userMembershipMap[u.id] || []).slice();
  var isAdmin = u.role === "admin";
  var rows = list.map(function(m){
    var current = rt.currentWs && rt.currentWs.id === m.workspaceId;
    return '<div class="member-row user-space-row">' +
      '<span class="mi"><span class="nm">' + esc(m.workspaceName) +
        (current ? '<span class="user-space-current">当前空间</span>' : '') + '</span>' +
        '<span class="sub">共享空间</span></span>' +
      '<span class="tag ' + (m.role === "owner" ? "tag-primary" : "ghost") + '">' + esc(roleLabel(m.role)) + '</span>' +
    '</div>';
  }).join("");
  if(!rows) rows = '<div class="foot-note">尚未加入任何共享空间。</div>';
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "账号归属");
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.innerHTML =
    '<div class="sheet user-spaces-sheet">' +
      '<div class="sheet-head">' +
        '<div style="flex:1 1 auto;min-width:0">' +
          '<h2>账号归属</h2>' +
          '<div class="desc">' + esc(u.displayName || u.username) + ' · @' + esc(u.username) + '</div>' +
        '</div>' +
        '<button class="icon-btn sm" type="button" data-user-spaces-close aria-label="关闭">' + icon("close", 15) + '</button>' +
      '</div>' +
      '<div class="sheet-body">' +
        '<div class="user-spaces-summary">' +
          '<span class="tag ' + (isAdmin ? "tag-primary" : "ghost") + '">' + (isAdmin ? "平台管理员" : "普通账号") + '</span>' +
          (u.disabled ? '<span class="tag tag-danger">已停用</span>' : '') +
        '</div>' +
        '<section class="user-spaces-sect"><h4>所属共享空间与空间角色</h4>' +
          '<div class="member-list">' + rows + '</div>' +
          '<p class="foot-note">每个账号另有仅本人可见的个人空间。</p>' +
        '</section>' +
        '<section class="user-spaces-sect"><h4>在哪里调整</h4>' +
          '<p class="set-hint">加入新的共享空间：账号管理行「加入空间」。空间角色与项目权限：设置 → 成员与角色（由该空间主/管理员调整）。平台管理员身份：账号管理 → 编辑。</p>' +
        '</section>' +
      '</div>' +
    '</div>';
  layer.querySelector("[data-user-spaces-close]").addEventListener("click", function(){ UI.closeModal(layer); });
  document.body.appendChild(layer);
  UI.openModal(layer, "[data-user-spaces-close]");
}
/* 后台把已有账号直接加入共享空间：默认空间成员、不参与任何项目，项目权限仍需到空间内分配 */
function openUserJoinSpaces(u){
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "加入共享空间");
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.innerHTML =
    '<div class="sheet user-spaces-sheet">' +
      '<div class="sheet-head">' +
        '<div style="flex:1 1 auto;min-width:0">' +
          '<h2>加入共享空间</h2>' +
          '<div class="desc">' + esc(u.displayName || u.username) + ' · @' + esc(u.username) + '</div>' +
        '</div>' +
        '<button class="icon-btn sm" type="button" data-u-join-close aria-label="关闭">' + icon("close", 15) + '</button>' +
      '</div>' +
      '<div class="sheet-body">' +
        '<section class="user-spaces-sect"><h4>选择要加入的共享空间</h4>' +
          '<div class="user-join-list" data-u-join-list><div class="foot-note">加载中…</div></div>' +
          '<p class="foot-note">加入后成为空间成员，默认不参与任何项目；项目权限由该空间主/管理员在「分配项目 / 项目可见范围」中调整。</p>' +
        '</section>' +
        '<p class="set-hint" data-u-join-error hidden></p>' +
      '</div>' +
      '<div class="sheet-foot">' +
        '<button class="btn ghost" type="button" data-u-join-close>取消</button>' +
        '<button class="btn primary" type="button" data-u-join-ok disabled>加入所选空间</button>' +
      '</div>' +
    '</div>';
  layer.querySelectorAll("[data-u-join-close]").forEach(function(b){
    b.addEventListener("click", function(){ UI.closeModal(layer); });
  });
  var listEl = layer.querySelector("[data-u-join-list]");
  var okBtn = layer.querySelector("[data-u-join-ok]");
  var errEl = layer.querySelector("[data-u-join-error]");
  var spaces = [];
  function selectedIds(){
    return Array.prototype.slice.call(listEl.querySelectorAll("input[data-join-ws]:checked")).map(function(i){
      return i.dataset.joinWs;
    });
  }
  function syncOk(){
    var n = selectedIds().length;
    okBtn.disabled = !n || okBtn.dataset.busy === "1";
    if(okBtn.dataset.busy !== "1") okBtn.textContent = n ? ("加入所选空间（" + n + "）") : "加入所选空间";
  }
  function renderList(){
    var joined = {};
    (userMembershipMap[u.id] || []).forEach(function(m){ joined[m.workspaceId] = m.role || "member"; });
    if(!spaces.length){
      listEl.innerHTML = '<div class="foot-note">暂无共享空间。</div>';
      syncOk();
      return;
    }
    listEl.innerHTML = spaces.map(function(ws){
      var role = joined[ws.id];
      var name = '<span class="mi"><span class="nm">' + esc(ws.name) + '</span>' +
        '<span class="sub">' + esc((ws.memberCount || 0) + " 位成员") + '</span></span>';
      if(role){
        return '<div class="user-join-row is-member">' + name +
          '<span class="tag ' + (role === "owner" ? "tag-primary" : "ghost") + '">' + esc(roleLabel(role)) + '</span>' +
        '</div>';
      }
      return '<label class="user-join-row">' +
        '<input type="checkbox" data-join-ws="' + esc(ws.id) + '" />' + name +
      '</label>';
    }).join("");
    syncOk();
  }
  listEl.addEventListener("change", syncOk);
  okBtn.addEventListener("click", function(){
    var ids = selectedIds();
    if(!ids.length || okBtn.dataset.busy === "1") return;
    okBtn.dataset.busy = "1";
    errEl.hidden = true;
    okBtn.textContent = "加入中…";
    syncOk();
    var okCount = 0;
    var failMsgs = [];
    var chain = Promise.resolve();
    ids.forEach(function(id){
      chain = chain.then(function(){
        var ws = spaces.filter(function(x){ return x.id === id; })[0];
        var nm = ws ? ws.name : id;
        return API.post("/api/workspaces/" + encodeURIComponent(id) + "/members", { username: u.username }).then(function(){
          okCount++;
        }).catch(function(ex){
          failMsgs.push(nm + "：" + ((ex && ex.message) || "加入失败"));
        });
      });
    });
    chain.then(function(){
      okBtn.dataset.busy = "";
      if(okCount){
        toast("已将 @" + u.username + " 加入 " + okCount + " 个共享空间", "fs");
        loadUserMemberships(true);
        loadWorkspaces(rt.currentUser);
      }
      if(!failMsgs.length){
        UI.closeModal(layer);
        return;
      }
      errEl.hidden = false;
      errEl.textContent = "部分空间未加入：" + failMsgs.join("；");
      loadUserMemberships(true).then(renderList);
      syncOk();
    });
  });
  document.body.appendChild(layer);
  UI.openModal(layer, "[data-u-join-close]");
  Promise.all([
    API.get("/api/admin/workspaces"),
    loadUserMemberships(true)
  ]).then(function(res){
    spaces = (res[0] || []).filter(function(ws){ return ws && ws.type === "shared"; });
    renderList();
  }).catch(function(ex){
    listEl.innerHTML = '<div class="foot-note">空间列表加载失败：' + esc((ex && ex.message) || "网络异常") + '</div>';
  });
}
var userCache = [];
var userAdminCount = 0;
var userQuery = "";
$("platformSearch") && $("platformSearch").addEventListener("input", function(){
  userQuery = $("platformSearch").value || "";
  if(userCache.length) renderUsers(userCache);
});
function renderUsers(list){
  userCache = list || [];
  userAdminCount = userCache.filter(function(u){ return u.role === "admin"; }).length;
  if(!userCache.length){
    userListEl.innerHTML = '<div class="foot-note" style="padding:12px 14px">暂无账号</div>';
    return;
  }
  var q = (userQuery || "").trim().toLowerCase();
  var rows = q ? userCache.filter(function(u){
    return [u.displayName, u.username, u.email].some(function(v){
      return (v || "").toLowerCase().indexOf(q) !== -1;
    });
  }) : userCache;
  if(!rows.length){
    userListEl.innerHTML = '<div class="foot-note" style="padding:12px 14px">没有匹配「' + esc(userQuery.trim()) + '」的账号</div>';
    return;
  }
  userListEl.innerHTML =
    '<table class="user-table">' +
      '<thead><tr>' +
        '<th scope="col">账号</th>' +
        '<th scope="col">邮箱</th>' +
        '<th scope="col">平台角色</th>' +
        '<th scope="col">所属空间</th>' +
        '<th scope="col" class="user-th-acts">操作</th>' +
      '</tr></thead><tbody>' +
      rows.map(function(u){
        var isMe = rt.currentUser && u.id === rt.currentUser.id;
        return '<tr data-user-id="' + esc(u.id) + '">' +
          '<td><div class="user-acct">' + avatarHTML(u.displayName, "xl") +
            '<span class="mi"><span class="nm">' + esc(u.displayName) +
              (isMe ? '<span class="self-tag">当前登录</span>' : '') +
              (u.disabled ? '<span class="self-tag">已停用</span>' : '') + '</span>' +
            '<span class="sub">@' + esc(u.username) + '</span></span>' +
          '</div></td>' +
          '<td class="user-email' + (u.email ? '' : ' empty') + '">' +
            (u.email ? esc(u.email) : '未绑定') + '</td>' +
          '<td><span class="tag ' + (u.role === "admin" ? "tag-primary" : "ghost") + '">' +
            (u.role === "admin" ? "平台管理员" : "普通账号") + '</span></td>' +
          '<td>' + userSpacesCell(u) + '</td>' +
          '<td><div class="user-row-acts">' +
            '<button class="btn sm" type="button" data-u-edit>编辑</button>' +
            '<button class="btn sm" type="button" data-u-join>加入空间</button>' +
            '<button class="btn sm ghost" type="button" data-u-more aria-haspopup="true" aria-expanded="false">更多</button>' +
          '</div></td>' +
        '</tr>';
      }).join("") +
    '</tbody></table>';
}
function userDeleteGuard(u){
  if(rt.currentUser && u.id === rt.currentUser.id) return "不能删除当前登录账号";
  if(u.role === "admin" && userAdminCount <= 1) return "至少保留一名平台管理员";
  return "";
}
/* A4 停用/启用：停用≠删除，历史数据与负责人引用保留，只阻断登录与在线会话 */
function userDisableGuard(u){
  if(rt.currentUser && u.id === rt.currentUser.id) return "不能停用当前登录账号";
  if(u.disabled) return "";
  var activeAdmins = userCache.filter(function(x){ return x.role === "admin" && !x.disabled; }).length;
  if(u.role === "admin" && activeAdmins <= 1) return "至少保留一名可用平台管理员";
  return "";
}
function toggleUserDisabled(u){
  var disabling = !u.disabled;
  var run = function(){
    API.put("/api/admin/users/" + encodeURIComponent(u.id) + "/disabled?disabled=" + disabling, {}).then(function(){
      toast(disabling ? "已停用账号「" + u.displayName + "」（历史数据保留）"
                      : "已启用账号「" + u.displayName + "」", "fs");
      loadUsers(true);
    }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
  };
  if(!disabling){ run(); return; }
  UI.showConfirm({
    title:"停用账号",
    msg:"停用「" + esc(u.displayName) + "」？该账号将立即退出登录且无法再登录；其历史工作项、负责人引用与成员关系全部保留，随时可重新启用。",
    okText:"停用账号"
  }).then(function(ok){ if(ok) run(); });
}
function removeUser(u){
  UI.showConfirm({
    title:"删除账号",
    msg:"删除账号「" + esc(u.displayName) + "」？该账号个人空间的工作项/项目需已清空；个人空间剩余的文档、附件与配置会随账号一并删除，不可恢复。共享空间里的成员关系同时移除，工作项负责人引用保留。",
    okText:"删除账号"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/admin/users/" + encodeURIComponent(u.id)).then(function(){
      toast("已删除账号「" + u.displayName + "」", "fs");
      loadUsers(true);
      loadUserMemberships(true);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
function openUserMenu(anchor, u){
  var guard = userDeleteGuard(u);
  var dGuard = userDisableGuard(u);
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.innerHTML =
    '<button class="menu-item" type="button" data-act="pass">' + icon("refresh", 14) + '重置密码</button>' +
    (dGuard && !u.disabled ? '<div class="menu-note">' + esc(dGuard) + '</div>' : '') +
    '<button class="menu-item' + (u.disabled ? '' : ' danger') + '" type="button" data-act="toggle"' +
      (dGuard && !u.disabled ? " disabled" : "") + '>' +
      icon(u.disabled ? "check" : "pause", 14) + (u.disabled ? '启用账号</button>' : '停用账号</button>') +
    (guard ? '<div class="menu-note">' + esc(guard) + '</div>' : '') +
    '<button class="menu-item danger" type="button" data-act="del"' + (guard ? " disabled" : "") + '>' +
      icon("trash", 14) + '删除账号</button>';
  menu.addEventListener("click", function(ev){
    var b = ev.target.closest("[data-act]");
    if(!b || b.disabled) return;
    UI.closeAllPops();
    if(b.dataset.act === "pass") openUserPwdDialog(u.id, u.displayName);
    else if(b.dataset.act === "toggle") toggleUserDisabled(u);
    else removeUser(u);
  });
  UI.openPop(menu, anchor, {
    width:180,
    onClose:function(){ if(menu.parentNode) menu.parentNode.removeChild(menu); }
  });
}
var editingUserId = null;
function openUserEdit(u){
  editingUserId = u.id;
  var lastAdmin = u.role === "admin" && userAdminCount <= 1;
  $("dlgUserEditFor").textContent = "@" + u.username;
  $("dlgUserName").value = u.displayName || "";
  $("dlgUserEmail").value = u.email || "";
  $("dlgUserRole").value = u.role === "admin" ? "admin" : "user";
  $("dlgUserRole").disabled = lastAdmin;
  $("dlgUserRoleHint").textContent = lastAdmin
    ? "最后一名平台管理员不能降级为普通账号；如需调整，请先把其他账号设为平台管理员。"
    : "普通账号只能管理自己的数据与参与的空间；平台管理员另可管理全部账号与系统设置。空间角色在「成员与角色」中分配。";
  $("fDlgUserName").classList.remove("invalid");
  $("fDlgUserEmail").classList.remove("invalid");
  UI.openModal($("dlgUserEdit"));
}
$("dlgUserEditForm").addEventListener("submit", function(e){
  e.preventDefault();
  if($("dlgUserEditOk").disabled) return;
  if(!editingUserId) return;
  var name = $("dlgUserName").value.trim();
  var email = $("dlgUserEmail").value.trim();
  var missingName = !name;
  var badEmail = !!email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  $("fDlgUserName").classList.toggle("invalid", missingName);
  $("fDlgUserEmail").classList.toggle("invalid", badEmail);
  if(missingName || badEmail) return;
  var btn = $("dlgUserEditOk");
  btn.disabled = true;
  API.put("/api/admin/users/" + encodeURIComponent(editingUserId), {
    displayName: name, email: email || null, role: $("dlgUserRole").value
  }).then(function(){
    btn.disabled = false;
    editingUserId = null;
    UI.closeModal($("dlgUserEdit"));
    toast("已保存账号「" + name + "」", "fs");
    loadUsers(true);
    loadBoard({silent:true});
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "保存失败", "bad");
  });
});
userListEl.addEventListener("click", function(e){
  var row = e.target.closest("tr[data-user-id]");
  if(!row) return;
  var u = userCache.filter(function(x){ return x.id === row.dataset.userId; })[0];
  if(!u) return;
  if(e.target.closest("[data-u-edit]")){ openUserEdit(u); return; }
  if(e.target.closest("[data-u-join]")){ openUserJoinSpaces(u); return; }
  if(e.target.closest("[data-u-spaces]")){ openUserSpaces(u); return; }
  var more = e.target.closest("[data-u-more]");
  if(more) openUserMenu(more, u);
});
$("btnUserAdd").addEventListener("click", function(){
  var username = $("uNewName").value.trim();
  var display = $("uNewDisplay").value.trim();
  var password = $("uNewPass").value;
  var role = $("uNewRole").value;
  if(!username || !password){ toast("请填写登录名和初始密码", "warn"); return; }
  if(password.length < 6){ toast("初始密码至少 6 位", "warn"); return; }
  var btn = $("btnUserAdd");
  btn.disabled = true;
  API.post("/api/admin/users", { username: username, password: password, displayName: display || null, role: role }).then(function(u){
    btn.disabled = false;
    toast("已创建账号「" + u.displayName + "」（@" + u.username + "）", "fs");
    $("uNewName").value = ""; $("uNewDisplay").value = ""; $("uNewPass").value = "";
    loadUsers(true);
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "新建失败", "bad");
  });
});
var userPwdTargetId = null;
function openUserPwdDialog(id, display){
  userPwdTargetId = id;
  $("dlgUserPwdFor").textContent = display ? "「" + display + "」" : "该账号";
  $("dlgUserPwdInput").value = "";
  $("fDlgUserPwd").classList.remove("invalid");
  UI.openModal($("dlgUserPwd"));
}
$("dlgUserPwdForm").addEventListener("submit", function(e){
  e.preventDefault();
  if($("dlgUserPwdOk").disabled) return;
  var pwd = $("dlgUserPwdInput").value;
  if(pwd.length < 6){ $("fDlgUserPwd").classList.add("invalid"); return; }
  if(!userPwdTargetId) return;
  var btn = $("dlgUserPwdOk");
  btn.disabled = true;
  API.post("/api/admin/users/" + encodeURIComponent(userPwdTargetId) + "/password", { password: pwd }).then(function(){
    btn.disabled = false;
    UI.closeModal($("dlgUserPwd"));
    toast("密码已重置，请通知该账号", "fs");
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "重置失败", "bad");
  });
});
/* ===== 代码仓库：与分支页共用仓库绑定弹窗；仅空间主可管理 ===== */
function repoStateText(r){
  if(r.syncEnabled === false) return { text:"已暂停", cls:"", note:"定时同步已暂停，仍可手动同步" };
  if(r.lastSyncStatus === "error") return { text:"同步失败", cls:"warn", note:r.lastSyncError || "上次同步失败" };
  if(!r.lastSyncAt) return { text:"未同步", cls:"", note:"尚未执行过同步" };
  return { text:"同步正常", cls:"ok", note:"" };
}
function syncRepoRoleUI(){
  var isOwner = !!(rt.currentWs && rt.currentWs.myRole === "owner");
  if($("setRepoManage")) $("setRepoManage").hidden = !isOwner;
  if($("setRepoHint")) $("setRepoHint").textContent = isOwner
    ? "令牌只保存密文；同一项目集内可让多个项目共用一次同步，已有同步分支的仓库不能更换主项目或地址"
    : "仅空间主可绑定与修改仓库";
  return isOwner;
}
function renderCodeRepos(list){
  var box = $("setRepoList");
  if(!box) return;
  var isOwner = syncRepoRoleUI();
  if($("setRepoState")) $("setRepoState").textContent = (list && list.length) ? (list.length + " 个仓库") : "尚未绑定";
  if(!list || !list.length){
    box.innerHTML = '<div class="br-repo-empty"><b>还没有绑定 GitLab 仓库</b><span>' +
      (isOwner ? "点下方「管理仓库」为项目绑定仓库。" : "需要空间主完成绑定后才会显示仓库。") +
      '</span></div>';
    return;
  }
  box.innerHTML = list.map(function(r){
    var st = repoStateText(r);
    var note = st.note && st.note.length > 40 ? st.note.slice(0, 40) + "…" : st.note;
    var sharedNames = (r.projects && r.projects.length > 1)
      ? r.projects.map(function(p){ return p.projectName || p.projectId; }).join("、") : "";
    return '<div class="br-repo-card' + (r.syncEnabled === false ? " paused" : "") + '">' +
      '<div class="info">' +
        '<div class="nm">' + esc(r.name || r.repoUrl || r.id) +
          '<span class="br-tag-mini' + (st.cls ? " " + st.cls : "") + '">' + esc(st.text) + '</span>' +
          (sharedNames ? '<span class="br-tag-mini ok" title="' + esc("共享仓库，关联项目：" + sharedNames) + '">共享 · ' + r.projects.length + ' 个项目</span>' : '') +
        '</div>' +
        '<div class="url" title="' + esc(r.repoUrl || "") + '">' + esc(r.repoUrl || "—") + ' · ' + esc(r.projectRef || "—") + '</div>' +
        '<div class="meta br-repo-meta">' +
          '<span>' + esc(r.reqName || "未关联项目") + (sharedNames ? '（共用：' + esc(sharedNames) + '）' : '') + '</span>' +
          (r.lastSyncAt ? '<span>最近同步 ' + esc(fmtTs(r.lastSyncAt)) + '</span>' : '') +
          (note ? '<span title="' + esc(st.note) + '">' + esc(note) + '</span>' : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }).join("");
}
function loadCodeRepos(){
  var box = $("setRepoList");
  if(!box) return;
  syncRepoRoleUI();
  API.get("/api/repos").then(renderCodeRepos).catch(function(ex){
    box.innerHTML = '<p class="tiny">仓库列表加载失败：' + esc(ex.message || "未知错误") + '</p>';
  });
}
if($("setRepoManage")) $("setRepoManage").addEventListener("click", function(){
  import("./branches.js").then(function(m){ m.openRepoDialog(); }).catch(function(){
    toast("仓库管理暂不可用，请刷新后重试", "bad");
  });
});
if($("setRepoBranches")) $("setRepoBranches").addEventListener("click", function(){
  window.location.hash = "#/branches";
});
window.addEventListener("ds:repos-changed", function(){
  if(settingsTab === "integration") loadCodeRepos();
});
function renderMailSettings(d){
  if(!$("mailHost")) return;
  mailDirty = false;
  d = d || {};
  $("mailEnabled").checked = !!d.enabled;
  $("mailHost").value = d.host || "";
  $("mailPort").value = d.port || 587;
  $("mailUsername").value = d.username || "";
  $("mailPassword").value = "";
  $("mailFrom").value = d.fromEmail || "";
  $("mailPasswordHint").textContent = d.passwordSet ? "已保存密码，留空表示不修改" : "尚未保存密码";
}
function loadMailSettings(){
  if(!$("mailHost")) return;
  API.get("/api/admin/mail-settings").then(renderMailSettings).catch(function(ex){
    if($("mailResult")){
      $("mailResult").hidden = false;
      $("mailResult").textContent = "SMTP 配置加载失败：" + (ex.message || "未知错误");
    }
  });
}
function mailSettingsBody(){
  return {
    enabled: $("mailEnabled").checked,
    host: $("mailHost").value.trim(),
    port: Number($("mailPort").value),
    username: $("mailUsername").value.trim(),
    password: $("mailPassword").value,
    fromEmail: $("mailFrom").value.trim()
  };
}
function saveMailSettings(){
  return API.put("/api/admin/mail-settings", mailSettingsBody()).then(function(d){
    mailDirty = false;
    renderMailSettings(d);
    return d;
  });
}
if($("mailSave")) $("mailSave").addEventListener("click", function(){
  var btn = this;
  btn.disabled = true;
  saveMailSettings().then(function(){
    btn.disabled = false;
    toast("SMTP 配置已保存", "fs");
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "保存失败", "bad");
  });
});
if($("mailTest")) $("mailTest").addEventListener("click", function(){
  var btn = this;
  btn.disabled = true;
  if($("mailResult")){
    $("mailResult").hidden = false;
    $("mailResult").textContent = "正在保存并发送测试邮件…";
  }
  saveMailSettings().then(function(){ return API.post("/api/admin/mail-settings/test", {}); }).then(function(d){
    btn.disabled = false;
    $("mailResult").textContent = "测试邮件已发送至 " + (d.recipient || "当前管理员邮箱");
    toast("测试邮件发送成功", "fs");
  }).catch(function(ex){
    btn.disabled = false;
    if($("mailResult")) $("mailResult").textContent = "测试失败：" + (ex.message || "未知错误");
    toast(ex.message || "测试失败", "bad");
  });
});
if($("set-mail")){
  var markMailDirty = function(){ mailDirty = true; };
  $("set-mail").addEventListener("input", markMailDirty);
  $("set-mail").addEventListener("change", markMailDirty);
}

/* ===== 团队 AI（平台管理员） ===== */
var teamAiCfg = null;
function findTeamAiPreset(id){
  var list = (teamAiCfg && teamAiCfg.presets) || [];
  for(var i = 0; i < list.length; i++){ if(list[i].id === id) return list[i]; }
  return null;
}
function teamAiSecondsOf(ms){ return ms == null ? "" : String(Math.round(ms / 1000)); }
function teamAiTimeoutHint(id, effectiveMs, defaultMs){
  var el = $(id);
  if(!el) return;
  var def = Math.round((defaultMs || 0) / 1000);
  el.textContent = effectiveMs === defaultMs
    ? "默认 " + def + " 秒"
    : "默认 " + def + " 秒，当前已单独调整";
}
/* 秒与毫秒换算 + 范围校验；空输入表示沿用已保存值（没有则用默认值） */
function teamAiTimeoutValue(id, minSec, maxSec, label){
  var el = $(id);
  var raw = el ? String(el.value || "").trim() : "";
  if(!raw) return null;
  var n = Number(raw);
  if(!isFinite(n) || Math.floor(n) !== n || n < minSec || n > maxSec){
    throw new Error(label + "需为 " + minSec + "–" + maxSec + " 之间的整数秒");
  }
  return n * 1000;
}
function renderTeamAiSettings(d){
  if(!$("teamAiProvider")) return;
  teamAiDirty = false;
  teamAiCfg = d;
  var sel = $("teamAiProvider");
  if(!sel.options.length){
    sel.innerHTML = ((d.presets || []).map(function(p){
      return '<option value="' + p.id + '">' + esc(p.name) + '</option>';
    })).join("");
  }
  sel.value = d.provider || "deepseek";
  $("teamAiModel").value = d.model || "";
  $("teamAiBase").value = d.baseUrl || "";
  $("teamAiEnabled").checked = !!d.enabled;
  $("teamAiAllowPersonal").checked = d.allowPersonal !== false;
  $("teamAiConnectTimeout").value = teamAiSecondsOf(d.connectTimeoutMs);
  $("teamAiReadTimeout").value = teamAiSecondsOf(d.readTimeoutMs);
  $("teamAiStreamTimeout").value = teamAiSecondsOf(d.streamTimeoutMs);
  teamAiTimeoutHint("teamAiConnectTimeoutHint", d.connectTimeoutMs, d.defaultConnectTimeoutMs);
  teamAiTimeoutHint("teamAiReadTimeoutHint", d.readTimeoutMs, d.defaultReadTimeoutMs);
  teamAiTimeoutHint("teamAiStreamTimeoutHint", d.streamTimeoutMs, d.defaultStreamTimeoutMs);
  $("teamAiKey").value = "";
  $("teamAiKey").placeholder = d.hasKey
    ? "已保存 " + (d.apiKeyMasked || "****") + "（留空表示不修改）"
    : "粘贴团队 API Key";
  if($("teamAiKeyState")){
    $("teamAiKeyState").textContent = d.keyBroken
      ? "已保存的 Key 无法解密（部署密钥变更过），请重新填一次"
      : (d.hasKey ? "已保存 " + (d.apiKeyMasked || "") + "，留空则保持不变" : "还没有配置 Key");
  }
  if($("teamAiState")){
    var aiReady = d.enabled && (d.hasKey || d.provider === "ollama");
    $("teamAiState").textContent = d.status || "";
    $("teamAiState").className = "meta-right"
      + (d.keyBroken ? " bad" : (aiReady ? "" : " muted"));
  }
  if($("teamAiUpdated")){
    $("teamAiUpdated").textContent = d.updatedBy
      ? "上次修改：" + d.updatedBy + (d.updatedAt ? " · " + d.updatedAt : "")
      : "";
  }
  var p = findTeamAiPreset(sel.value);
  if(p && $("teamAiKeyHint")) $("teamAiKeyHint").textContent = p.keyHint || "";
}
function loadTeamAiSettings(){
  if(!$("teamAiProvider")) return;
  API.get("/api/admin/ai-settings").then(renderTeamAiSettings).catch(function(ex){
    if($("teamAiResult")){
      $("teamAiResult").hidden = false;
      $("teamAiResult").textContent = "团队 AI 配置加载失败：" + (ex.message || "未知错误");
    }
  });
}
function teamAiSettingsBody(clearKey){
  var connect = teamAiTimeoutValue("teamAiConnectTimeout", 1, 60, "连接超时");
  var read = teamAiTimeoutValue("teamAiReadTimeout", 5, 600, "回答超时");
  var stream = teamAiTimeoutValue("teamAiStreamTimeout", 10, 900, "流式回答超时");
  var savedRead = teamAiCfg && teamAiCfg.readTimeoutMs;
  var savedStream = teamAiCfg && teamAiCfg.streamTimeoutMs;
  var effRead = read == null ? (savedRead || 90000) : read;
  var effStream = stream == null ? (savedStream || 200000) : stream;
  if(effStream < effRead){
    throw new Error("流式回答超时不能小于回答超时");
  }
  return {
    provider: $("teamAiProvider").value,
    baseUrl: $("teamAiBase").value.trim(),
    model: $("teamAiModel").value.trim(),
    apiKey: $("teamAiKey").value,
    clearKey: !!clearKey,
    enabled: $("teamAiEnabled").checked,
    allowPersonal: $("teamAiAllowPersonal").checked,
    connectTimeoutMs: connect,
    readTimeoutMs: read,
    streamTimeoutMs: stream
  };
}
function saveTeamAiSettings(clearKey){
  return API.put("/api/admin/ai-settings", teamAiSettingsBody(clearKey)).then(function(d){
    teamAiDirty = false;
    renderTeamAiSettings(d);
    return d;
  });
}
/* 影响全员的变更先确认：关团队 AI、关个人 Key、换服务商 / 地址 / 模型、改超时 */
function teamAiSaveImpact(body){
  var c = teamAiCfg;
  if(!c) return "";
  body = body || teamAiSettingsBody(false);
  var wasEnabled = !!c.enabled;
  var wasAllow = c.allowPersonal !== false;
  if(wasEnabled && !body.enabled){
    return "关闭团队 AI 后，来源为「自动」的成员会改用各自的个人 Key；没有个人 Key 的成员将无法使用 AI。确定关闭？";
  }
  if(wasAllow && !body.allowPersonal){
    return body.enabled
      ? "关闭后成员不能再改用个人 API Key；已保存的个人 Key 会保留，但不再参与解析。确定关闭？"
      : "团队 AI 当前未启用，此时关闭个人 Key 会让所有成员都无法使用 AI。确定继续？";
  }
  if(c.provider && body.enabled && (body.provider !== (c.provider || "")
      || body.baseUrl !== (c.baseUrl || "") || body.model !== (c.model || ""))){
    return "更换服务商 / 接口地址 / 模型会立即影响全员的下一次 AI 调用。确定保存？";
  }
  var timeoutChanged = ["connectTimeoutMs", "readTimeoutMs", "streamTimeoutMs"].some(function(k){
    return body[k] != null && body[k] !== c[k];
  });
  if(timeoutChanged){
    return "超时设置会立即影响全员后续的 AI 调用：调得太小会把正常的长回答判成失败，调得太大则失败要等更久才提示。确定保存？";
  }
  return "";
}
if($("teamAiProvider")){
  $("teamAiProvider").addEventListener("change", function(){
    var p = findTeamAiPreset(this.value);
    if(!p) return;
    if(this.value !== "custom"){
      if(p.baseUrl) $("teamAiBase").value = p.baseUrl;
      if(p.model) $("teamAiModel").value = p.model;
    }
    if($("teamAiKeyHint")) $("teamAiKeyHint").textContent = p.keyHint || "";
  });
}
if($("teamAiSave")) $("teamAiSave").addEventListener("click", function(){
  var body;
  try { body = teamAiSettingsBody(false); } catch(ex){ toast(ex.message, "bad"); return; }
  var impact = teamAiSaveImpact(body);
  if(impact && !window.confirm(impact)) return;
  var btn = this;
  btn.disabled = true;
  saveTeamAiSettings(false).then(function(d){
    btn.disabled = false;
    toast("团队 AI 配置已保存", "fs");
    if($("teamAiResult")){ $("teamAiResult").hidden = false; $("teamAiResult").textContent = d.status || ""; }
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "保存失败", "bad");
  });
});
if($("teamAiTest")) $("teamAiTest").addEventListener("click", function(){
  var body;
  try { body = teamAiSettingsBody(false); } catch(ex){ toast(ex.message, "bad"); return; }
  var btn = this;
  btn.disabled = true;
  if($("teamAiResult")){ $("teamAiResult").hidden = false; $("teamAiResult").textContent = "正在测试连接…"; }
  API.post("/api/admin/ai-settings/test", body).then(function(r){
    btn.disabled = false;
    if($("teamAiResult")){
      $("teamAiResult").textContent = "连通正常：模型 " + (r.model || "—")
        + "，往返 " + Math.round((r.latencyMs || 0) / 100) / 10 + " 秒，返回「"
        + String(r.reply || "").slice(0, 20) + "」，本次 " + (r.tokens || 0) + " tokens（记得点保存生效）";
    }
    toast("团队 AI 连接正常", "fs");
  }).catch(function(ex){
    btn.disabled = false;
    if($("teamAiResult")) $("teamAiResult").textContent = "连接失败：" + (ex.message || "未知错误");
    toast(ex.message || "连接失败", "bad");
  });
});
if($("teamAiClearKey")) $("teamAiClearKey").addEventListener("click", function(){
  if(!window.confirm("清除团队 API Key？清除后团队 AI 不可用，直到重新填写。")) return;
  saveTeamAiSettings(true).then(function(){
    toast("已清除团队 API Key", "fs");
    if($("teamAiResult")){ $("teamAiResult").hidden = false; $("teamAiResult").textContent = "已清除，可以填入新的 Key"; }
  }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
});
if($("set-team-ai")){
  var markTeamAiDirty = function(){ teamAiDirty = true; };
  $("set-team-ai").addEventListener("input", markTeamAiDirty);
  $("set-team-ai").addEventListener("change", markTeamAiDirty);
}

/* ---------------- 通知与集成：页级「保存设置 / 放弃更改」聚合 ---------------- */
function saveTeamAiFromPage(){
  var body;
  try { body = teamAiSettingsBody(false); } catch(ex){ return Promise.reject(ex); }
  var impact = teamAiSaveImpact(body);
  if(impact && !window.confirm(impact)) return Promise.reject(new Error("已取消保存团队 AI 配置"));
  return saveTeamAiSettings(false).then(function(d){
    if($("teamAiResult")){ $("teamAiResult").hidden = false; $("teamAiResult").textContent = d.status || ""; }
    return true;
  });
}
function saveIntegrationChanges(){
  if(!rt.currentWs) return;
  var role = rt.currentWs.myRole;
  var isOwner = role === "owner";
  var isManager = isOwner || role === "admin";
  var isAdminPlatform = !!(rt.currentUser && rt.currentUser.role === "admin");
  var pageBtn = document.querySelector('#pageActions [data-set-act="notify-save"]');
  var tasks = [];
  if(notifyDirty && isOwner) tasks.push(function(){ return saveNotifyConfig({ silent: true }); });
  if(automationDirty) tasks.push(function(){ return saveAutomationRules({ silent: true }); });
  if(reportsDirty) tasks.push(function(){ return saveReportSubscriptions({ silent: true }); });
  if(wecomSpaceDirty()) tasks.push(function(){ return saveWecomSpaceCorps({ silent: true }); });
  if(mailDirty && isAdminPlatform) tasks.push(function(){ return saveMailSettings(); });
  if(teamAiDirty && isAdminPlatform) tasks.push(saveTeamAiFromPage);
  if(!tasks.length){
    if(!isOwner){ toast("没有需要保存的更改", "fs"); return; }
    /* 兼容原行为：空间主未改动任何面板时点保存，仍按推送配置保存一次 */
    tasks.push(function(){ return saveNotifyConfig({ silent: true }); });
  }
  if(pageBtn) pageBtn.disabled = true;
  var chain = Promise.resolve();
  tasks.forEach(function(fn){ chain = chain.then(fn); });
  chain.then(function(){
    if(pageBtn) pageBtn.disabled = !isManager;
    toast("设置已保存", "fs");
  }).catch(function(ex){
    if(pageBtn) pageBtn.disabled = !isManager;
    toast(ex.message || "保存失败", "bad");
  });
}
function discardIntegrationChanges(){
  if(!rt.currentWs) return;
  notifyDirty = false;
  automationDirty = false;
  reportsDirty = false;
  mailDirty = false;
  teamAiDirty = false;
  loadNotifyStatus();
  if(automationData){
    renderAutomationRules();
    fillReports();
    if($("automationState")) $("automationState").textContent = "";
  }else{
    loadAutomation({silent:true});
  }
  renderWeComSpace();
  var isAdminPlatform = !!(rt.currentUser && rt.currentUser.role === "admin");
  if(isAdminPlatform){
    if($("set-mail")) loadMailSettings();
    if($("set-team-ai")) loadTeamAiSettings();
  }
  toast("已放弃未保存的更改", "fs");
}

/* ===== 运行与限制（平台管理员） ===== */
/* 超时按毫秒存取、按整秒展示；其余字段原样提交。范围与后端枚举保持一致。 */
var RT_FIELDS = [
  { id:"rtNotifyConnect", key:"notifyConnectTimeoutMs", label:"推送连接超时", min:1, max:60, unit:"s", unitLabel:"秒" },
  { id:"rtNotifyRead", key:"notifyReadTimeoutMs", label:"推送读取超时", min:1, max:600, unit:"s", unitLabel:"秒" },
  { id:"rtWecomConnect", key:"wecomConnectTimeoutMs", label:"企微连接超时", min:1, max:60, unit:"s", unitLabel:"秒" },
  { id:"rtWecomRead", key:"wecomReadTimeoutMs", label:"企微读取超时", min:1, max:600, unit:"s", unitLabel:"秒" },
  { id:"rtGitConnect", key:"gitConnectTimeoutMs", label:"Git 连接超时", min:1, max:60, unit:"s", unitLabel:"秒" },
  { id:"rtGitRead", key:"gitReadTimeoutMs", label:"Git 读取超时", min:1, max:600, unit:"s", unitLabel:"秒" },
  { id:"rtShareDays", key:"shareDefaultDays", label:"分享链接默认有效期", min:1, max:365, unit:"n", unitLabel:"天" },
  { id:"rtTokenDays", key:"apiTokenDays", label:"API 令牌默认有效期", min:1, max:3650, unit:"n", unitLabel:"天" },
  { id:"rtRateRead", key:"apiRateReadPerMinute", label:"API 只读限流", min:1, max:10000, unit:"n", unitLabel:"次/分钟" },
  { id:"rtRateWrite", key:"apiRateWritePerMinute", label:"API 写入限流", min:1, max:10000, unit:"n", unitLabel:"次/分钟" },
  { id:"rtTrashDays", key:"trashRetainDays", label:"回收站保留", min:1, max:365, unit:"n", unitLabel:"天" },
  { id:"rtNoticeDays", key:"notificationRetainDays", label:"站内通知保留", min:1, max:365, unit:"n", unitLabel:"天" },
  { id:"rtAuditDays", key:"auditRetainDays", label:"审计日志保留", min:7, max:3650, unit:"n", unitLabel:"天" },
  { id:"rtWecomMsgDays", key:"wecomMsgRetainDays", label:"企微消息保留", min:1, max:365, unit:"n", unitLabel:"天" },
  { id:"rtAssistantDays", key:"assistantRetentionDays", label:"助手运行轨迹保留", min:7, max:3650, unit:"n", unitLabel:"天" }
];
var runtimeCfg = null;
function rtDisplayValue(field, raw){
  return field.unit === "s" ? Math.round((raw || 0) / 1000) : raw;
}
function rtHintText(field, effective, def){
  var val = rtDisplayValue(field, effective);
  var base = rtDisplayValue(field, def);
  return effective === def
    ? "默认 " + base + " " + field.unitLabel
    : "默认 " + base + " " + field.unitLabel + "，当前已单独调整（" + val + " " + field.unitLabel + "）";
}
function renderRuntimeSettings(d){
  if(!$("rtNotifyConnect")) return;
  runtimeCfg = d;
  var defaults = d.defaults || {};
  RT_FIELDS.forEach(function(f){
    var el = $(f.id);
    if(el) el.value = String(rtDisplayValue(f, d[f.key]));
    var hint = $(f.id + "Hint");
    if(hint) hint.textContent = rtHintText(f, d[f.key], defaults[f.key]);
  });
  if($("runtimeUpdated")){
    var when = d.updatedAt ? String(d.updatedAt).replace("T", " ").slice(0, 16) : "";
    $("runtimeUpdated").textContent = d.updatedBy
      ? "上次修改：" + d.updatedBy + (when ? " · " + when : "")
      : "未单独调整过，全部沿用部署默认值";
  }
}
function loadRuntimeSettings(){
  if(!$("rtNotifyConnect")) return;
  API.get("/api/admin/platform-settings").then(renderRuntimeSettings).catch(function(ex){
    toast("运行参数加载失败：" + (ex.message || "未知错误"), "bad");
  });
}
function runtimeBody(){
  var body = {};
  RT_FIELDS.forEach(function(f){
    var el = $(f.id);
    var raw = el ? String(el.value || "").trim() : "";
    if(!raw) return;
    var n = Number(raw);
    if(!isFinite(n) || Math.floor(n) !== n || n < f.min || n > f.max){
      throw new Error(f.label + "需为 " + f.min + "–" + f.max + " 之间的整数" + f.unitLabel);
    }
    body[f.key] = f.unit === "s" ? n * 1000 : n;
  });
  return body;
}
if($("runtimeSave")) $("runtimeSave").addEventListener("click", function(){
  var body;
  try { body = runtimeBody(); } catch(ex){ toast(ex.message, "bad"); return; }
  var changed = Object.keys(body).filter(function(k){ return !runtimeCfg || body[k] !== runtimeCfg[k]; });
  if(!changed.length){ toast("没有需要保存的修改", "warn"); return; }
  if(!window.confirm("保存后立即对后续请求与定时任务生效，确定保存这 " + changed.length + " 项修改？")) return;
  var btn = this;
  btn.disabled = true;
  API.put("/api/admin/platform-settings", body).then(function(d){
    btn.disabled = false;
    renderRuntimeSettings(d);
    toast("运行参数已保存", "fs");
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "保存失败", "bad");
  });
});
if($("runtimeResetAll")) $("runtimeResetAll").addEventListener("click", function(){
  if(!runtimeCfg) return;
  var defaults = runtimeCfg.defaults || {};
  RT_FIELDS.forEach(function(f){
    var el = $(f.id);
    if(el) el.value = String(rtDisplayValue(f, defaults[f.key]));
  });
  toast("已填入默认值，点「保存」生效", "fs");
});

/* ===== AI 用量（平台管理员） ===== */
var AI_USAGE_LABELS = {
  "query:overdue": "逾期查询",
  "query:today": "今天到期查询",
  "query:soon": "3 天内到期查询",
  "query:blocked": "被阻塞查询",
  "query:open": "未完成查询",
  "query": "只读查询",
  "answer": "问答",
  "clarify": "追问澄清",
  "navigate": "页面跳转",
  "create_task": "新建工作项草稿",
  "create_demand": "新建需求草稿",
  "demand_action": "需求流转草稿",
  "move_task": "移动工作项草稿",
  "feature:demand_split": "需求拆工作项",
  "feature:reqdoc_split": "文档拆工作项",
  "feature:reqdoc_audit": "需求文档体检",
  "feature:selection": "文档选区改写",
  "feature:selection_tasks": "选区提工作项",
  "feature:testcase_gen": "生成测试用例",
  "feature:weekly": "AI 周报",
  "feature:investment": "投入总结",
  "feature:release_summary": "发布摘要生成",
  "feature:knowledge_search": "语义检索",
  "feature:knowledge_ask": "知识库问答",
  "draft:acceptance": "验收标准生成",
  "draft:task_done": "完成标准生成",
  "draft:form": "表单 AI 补全",
  "error": "失败",
  "unknown": "未知"
};
function aiUsageIntentLabel(k){
  if(AI_USAGE_LABELS[k]) return AI_USAGE_LABELS[k];
  if(k && k.indexOf("query:") === 0) return "只读查询：" + k.slice(6);
  return k || "未知";
}
function aiUsageNum(n){
  n = Number(n) || 0;
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
function aiUsageMs(ms){
  ms = Number(ms) || 0;
  return ms >= 1000 ? (Math.round(ms / 100) / 10) + " 秒" : Math.round(ms) + " ms";
}
function ensureAiUsageCard(){
  if($("set-ai-usage")) return $("set-ai-usage");
  var anchor = $("set-team-ai");
  if(!anchor || !anchor.parentNode) return null;
  var card = document.createElement("div");
  card.className = "panel";
  card.id = "set-ai-usage";
  card.dataset.setPane = "integration";
  card.hidden = true;
  card.innerHTML = '<div class="panel-head"><h3>AI 用量</h3><span class="meta-right muted" id="aiUsageState">—</span></div>'
    + '<p class="set-hint">按当前空间统计助手与各 AI 功能的调用次数、token 与耗时；只记计数，不保存问题、文档正文与回答原文。</p>'
    + '<div class="ai-usage-kpis" id="aiUsageKpis"></div>'
    + '<div class="ai-usage-cols">'
    + '<div class="ai-usage-col"><div class="ai-usage-h">每日调用</div><div class="ai-usage-daily" id="aiUsageDaily"></div></div>'
    + '<div class="ai-usage-col"><div class="ai-usage-h">高频类型</div><ul class="ai-usage-top" id="aiUsageTop"></ul></div>'
    + '</div>'
    + '<p class="foot-note" id="aiUsageFoot"></p>';
  anchor.parentNode.insertBefore(card, anchor.nextSibling);
  return card;
}
function renderAiUsage(d){
  var kpis = $("aiUsageKpis");
  if(!kpis) return;
  var t = (d && d.totals) || {};
  kpis.innerHTML = "";
  [
    ["调用次数", aiUsageNum(t.calls)],
    ["Token", aiUsageNum(t.tokens)],
    ["成功率", t.successRatePct == null ? "—" : t.successRatePct + "%"],
    ["平均耗时", aiUsageMs(t.avgMs)]
  ].forEach(function(pair){
    var cell = document.createElement("div");
    cell.className = "ai-usage-kpi";
    var k = document.createElement("span");
    k.className = "ai-usage-k";
    k.textContent = pair[0];
    var v = document.createElement("strong");
    v.className = "ai-usage-v";
    v.textContent = pair[1];
    cell.appendChild(k);
    cell.appendChild(v);
    kpis.appendChild(cell);
  });

  var daily = $("aiUsageDaily");
  if(daily){
    daily.innerHTML = "";
    var rows = (d && d.daily) || [];
    if(!rows.length){
      daily.innerHTML = '<p class="ai-usage-empty">最近还没有调用记录。</p>';
    } else {
      var table = document.createElement("table");
      table.className = "ai-usage-table";
      table.innerHTML = '<thead><tr><th>日期</th><th class="num">调用</th><th class="num">Token</th></tr></thead>';
      var tb = document.createElement("tbody");
      rows.forEach(function(r){
        var tr = document.createElement("tr");
        [
          String(r.day || "").slice(5),
          aiUsageNum(r.calls),
          aiUsageNum((Number(r.promptTokens) || 0) + (Number(r.completionTokens) || 0))
        ].forEach(function(txt, i){
          var td = document.createElement("td");
          if(i) td.className = "num";
          td.textContent = txt;
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      table.appendChild(tb);
      daily.appendChild(table);
    }
  }

  var top = $("aiUsageTop");
  if(top){
    top.innerHTML = "";
    var items = (d && d.top) || [];
    if(!items.length){
      top.innerHTML = '<li class="ai-usage-empty">暂无数据</li>';
    } else {
      items.forEach(function(r){
        var li = document.createElement("li");
        var name = document.createElement("span");
        name.className = "ai-usage-name";
        name.textContent = aiUsageIntentLabel(r.intent);
        var count = document.createElement("span");
        count.className = "ai-usage-count";
        count.textContent = aiUsageNum(r.calls) + " 次";
        li.appendChild(name);
        li.appendChild(count);
        top.appendChild(li);
      });
    }
  }

  if($("aiUsageState")){
    $("aiUsageState").textContent = "最近 " + ((d && d.days) || 7) + " 天";
    $("aiUsageState").className = "meta-right muted";
  }
  if($("aiUsageFoot")){
    $("aiUsageFoot").textContent = d && d.from
      ? "统计起始 " + d.from + "，包含失败调用；失败按类型记为 error。"
      : "包含失败调用。";
  }
}
function loadAiUsage(){
  var card = ensureAiUsageCard();
  if(!card) return;
  /* 卡片在这次切页时才创建，晚于页签的显隐循环，必须自己显示出来 */
  card.hidden = false;
  API.get("/api/admin/ai-usage", { days: 7 }).then(renderAiUsage).catch(function(ex){
    if($("aiUsageState")){
      $("aiUsageState").textContent = "加载失败";
      $("aiUsageState").className = "meta-right bad";
    }
    if($("aiUsageDaily")){
      $("aiUsageDaily").innerHTML = '<p class="ai-usage-empty">' + esc(ex.message || "未知错误") + "</p>";
    }
  });
}

/* ===== AI 自动化规则（阶段 3） ===== */
var aiAutoData = null;
var aiAutoEditingId = null;
var aiAutoPreview = null;
var aiAutoProjects = null;
function aiAutoTemplates(){
  return (aiAutoData && aiAutoData.templates) || [];
}
function aiAutoTemplate(key){
  return aiAutoTemplates().filter(function(t){ return t.key === key; })[0] || null;
}
function aiAutoEditingRule(){
  var rules = (aiAutoData && aiAutoData.rules) || [];
  return aiAutoEditingId ? (rules.filter(function(r){ return r.id === aiAutoEditingId; })[0] || null) : null;
}
function loadAiAutoProjects(){
  if(aiAutoProjects) return Promise.resolve(aiAutoProjects);
  return API.getAllPages("/api/reqs").then(function(list){
    aiAutoProjects = (list || []).filter(function(r){ return r && r.id; })
      .map(function(r){ return { id: r.id, name: r.name || r.id }; });
    var sel = $("aiAutoProject");
    if(sel){
      var cur = sel.value;
      sel.innerHTML = '<option value="">全部可见项目</option>' + aiAutoProjects.map(function(p){
        return '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>";
      }).join("");
      sel.value = cur || "";
    }
  }).catch(function(){ aiAutoProjects = []; });
}
function loadAiAutomation(opts){
  if(!$("set-ai-automation")) return;
  if(!(opts && opts.silent)) $("aiAutoRules").innerHTML = UI.skeletonRows(2);
  Promise.all([API.get("/api/ai/automation/rules"), loadAiAutoProjects()]).then(function(res){
    aiAutoData = res[0] || {};
    if(aiAutoEditingId && !aiAutoEditingRule()) aiAutoEditingId = null;
    renderAiAutoForm(true);
    renderAiAutoRules();
  }).catch(function(ex){
    aiAutoData = null;
    $("aiAutoRules").innerHTML = UI.errorState(ex.message);
    bindRetry($("aiAutoRules"), function(){ loadAiAutomation(); });
    $("aiAutoHint").textContent = "无法读取";
  });
}
function fillAiAutoParams(template, values){
  var box = $("aiAutoParams");
  if(!box) return;
  var can = !!(aiAutoData && aiAutoData.canManage);
  if(!template){ box.innerHTML = '<span class="tiny">请选择模板</span>'; return; }
  box.innerHTML = (template.params || []).map(function(p){
    var v = values && values[p.key] != null ? values[p.key] : p.default;
    return '<div class="field ai-auto-param"><label for="aiAutoParam_' + esc(p.key) + '">' + esc(p.label) + '</label>'
      + '<div class="ai-auto-param-row"><input id="aiAutoParam_' + esc(p.key) + '" data-param-key="' + esc(p.key)
      + '" type="number" min="' + esc(p.min) + '" max="' + esc(p.max) + '" step="1" value="' + esc(v) + '"'
      + (can ? "" : " disabled") + ' /><span class="tiny">' + esc(p.unit || "") + "</span></div></div>";
  }).join("");
  if($("aiAutoTemplateDesc")) $("aiAutoTemplateDesc").textContent = template.description || "";
}
function renderAiAutoForm(resetValues){
  var sel = $("aiAutoTemplate");
  if(!sel || !aiAutoData) return;
  var templates = aiAutoTemplates();
  if(!templates.length) return;
  var can = !!aiAutoData.canManage;
  var rule = aiAutoEditingRule();
  var curKey = resetValues ? (rule ? rule.templateKey : (sel.value || templates[0].key))
    : (sel.value || templates[0].key);
  sel.innerHTML = templates.map(function(t){
    return '<option value="' + esc(t.key) + '">' + esc(t.name) + "</option>";
  }).join("");
  sel.value = curKey;
  sel.disabled = !can;
  var disabled = can ? "" : " disabled";
  if($("aiAutoProject")){ $("aiAutoProject").disabled = !can; if(resetValues) $("aiAutoProject").value = rule && rule.projectId ? rule.projectId : ""; }
  if($("aiAutoName")){ $("aiAutoName").disabled = !can; if(resetValues) $("aiAutoName").value = rule ? (rule.name || "") : ""; }
  if($("aiAutoNl")){ $("aiAutoNl").disabled = !can; if(resetValues) $("aiAutoNl").value = rule ? (rule.nlText || "") : ""; }
  if($("aiAutoParse")) $("aiAutoParse").disabled = !can;
  if($("aiAutoSave")) $("aiAutoSave").disabled = !can;
  if($("aiAutoReset")) $("aiAutoReset").hidden = !rule;
  if($("aiAutoState")) $("aiAutoState").textContent = rule ? ("正在编辑：" + (rule.name || "")) : "";
  if(resetValues && $("aiAutoParseHint")) $("aiAutoParseHint").textContent = "";
  fillAiAutoParams(aiAutoTemplate(sel.value), rule && rule.templateKey === sel.value ? rule.params : null);
  if($("aiAutoHint")) $("aiAutoHint").textContent = can ? "空间主或管理员可保存、试运行与启用" : "只有空间主或管理员可配置，当前为只读";
}
function aiAutoParamValues(){
  var out = {}, err = "";
  document.querySelectorAll("#aiAutoParams [data-param-key]").forEach(function(inp){
    if(err) return;
    var raw = String(inp.value || "").trim();
    var v = Number(raw);
    if(!raw || !isFinite(v) || Math.floor(v) !== v){ err = "参数需要填写整数"; return; }
    var min = Number(inp.getAttribute("min")), max = Number(inp.getAttribute("max"));
    if(v < min || v > max){ err = "参数需要在 " + min + "–" + max + " 之间"; return; }
    out[inp.getAttribute("data-param-key")] = v;
  });
  if(err){ toast(err, "warn"); return null; }
  return out;
}
function renderAiAutoRules(){
  var box = $("aiAutoRules");
  if(!box) return;
  var can = !!(aiAutoData && aiAutoData.canManage);
  var rules = (aiAutoData && aiAutoData.rules) || [];
  if(!rules.length){
    box.innerHTML = '<p class="ai-usage-empty">还没有 AI 自动化规则，选个模板或用一句话描述创建第一条。</p>';
    renderAiAutoPreview();
    return;
  }
  box.innerHTML = rules.map(function(r){
    var tpl = aiAutoTemplate(r.templateKey);
    var pSummary = tpl ? (tpl.params || []).map(function(p){
      var val = r.params && r.params[p.key] != null ? r.params[p.key] : p.default;
      return p.label + " " + val + (p.unit || "");
    }).join(" · ") : "";
    var status = r.enabled ? '<span class="tag tag-success">已启用</span>' : '<span class="tag">未启用</span>';
    var ops = "";
    if(can){
      ops += '<button class="btn soft sm" type="button" data-ai-auto-act="dry" data-ai-auto-id="' + esc(r.id) + '">试运行</button>';
      ops += r.enabled
        ? '<button class="btn soft sm" type="button" data-ai-auto-act="disable" data-ai-auto-id="' + esc(r.id) + '">停用</button>'
          + '<button class="btn soft sm" type="button" data-ai-auto-act="run" data-ai-auto-id="' + esc(r.id) + '">立即执行</button>'
        : '<button class="btn soft sm" type="button" data-ai-auto-act="enable" data-ai-auto-id="' + esc(r.id) + '">启用</button>';
      ops += '<button class="btn soft sm" type="button" data-ai-auto-act="edit" data-ai-auto-id="' + esc(r.id) + '">编辑</button>';
      ops += '<button class="btn soft sm" type="button" data-ai-auto-act="del" data-ai-auto-id="' + esc(r.id) + '">删除</button>';
    }
    return '<div class="auto-rule ai-auto-rule" data-ai-auto-rule="' + esc(r.id) + '">'
      + '<div class="ai-auto-rule-top"><b>' + esc(r.name || r.templateName) + '</b>' + status + '</div>'
      + '<span class="tiny">' + esc(r.templateName || r.templateKey) + ' · 项目：' + esc(r.projectName || "全部可见项目") + '</span>'
      + (pSummary ? '<span class="tiny">参数：' + esc(pSummary) + '</span>' : '')
      + (r.nlText ? '<span class="tiny">描述：' + esc(r.nlText) + '</span>' : '')
      + '<span class="auto-last">试运行：' + esc(r.lastDryRunSummary || "还没试运行过")
      + (r.lastDryRunAt ? "（" + esc(fmtTs(r.lastDryRunAt)) + "）" : "") + '</span>'
      + (r.lastRunAt ? '<span class="auto-last">上次执行：' + esc(fmtTs(r.lastRunAt))
        + (r.lastStatus ? " · " + esc(r.lastStatus) : "") + (r.lastSummary ? " · " + esc(r.lastSummary) : "") + '</span>' : "")
      + (ops ? '<div class="ai-auto-ops">' + ops + '</div>' : "")
      + '</div>';
  }).join("");
  renderAiAutoPreview();
}
function renderAiAutoPreview(){
  var box = $("aiAutoPreview");
  if(!box) return;
  var p = aiAutoPreview;
  if(!p){ box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  var recipients = (p.recipients || []).map(function(x){
    return esc(x.name || x.userId) + "（" + esc(x.count) + " 项）";
  }).join("、");
  var items = (p.items || []).map(function(it){
    return '<li><span class="ai-auto-item-title">' + esc(it.title || "未命名") + '</span>'
      + '<span class="tiny">' + esc(it.detail || "") + (it.projectName ? " · " + esc(it.projectName) : "")
      + (it.recipientName ? " → " + esc(it.recipientName) : "") + '</span></li>';
  }).join("");
  box.innerHTML = '<div class="panel-head"><h3>试运行预览：' + esc(p.name || "") + '</h3>'
    + '<button class="btn soft sm" type="button" data-ai-auto-preview-close>关闭</button></div>'
    + '<p class="release-text">' + esc(p.summary || "") + '</p>'
    + '<p class="hint">' + esc(p.actionText || "") + '</p>'
    + (recipients ? '<p class="hint">接收人：' + recipients + '</p>' : "")
    + (items ? '<ul class="ai-auto-items">' + items + '</ul>' : "")
    + (p.hasMore ? '<p class="hint">仅展示前 ' + (p.items || []).length + ' 项，共 ' + esc(p.matchedCount) + ' 项</p>' : "")
    + '<p class="hint">试运行不发送任何通知，也不会改动业务数据。</p>';
}
function aiAutoAction(act, id, btn){
  if(!id) return;
  var rule = ((aiAutoData && aiAutoData.rules) || []).filter(function(r){ return r.id === id; })[0];
  var base = "/api/ai/automation/rules/" + encodeURIComponent(id);
  if(act === "edit"){
    aiAutoEditingId = id;
    aiAutoPreview = null;
    renderAiAutoPreview();
    renderAiAutoForm(true);
    try{ $("aiAutoNl").focus(); }catch(e){ /* noop */ }
    return;
  }
  if(act === "del"){
    if(!window.confirm("删除规则「" + ((rule && rule.name) || id) + "」？删除后不再自动检查。")) return;
    API.del(base).then(function(){
      if(aiAutoEditingId === id) aiAutoEditingId = null;
      if(aiAutoPreview && aiAutoPreview.ruleId === id) aiAutoPreview = null;
      toast("规则已删除", "fs");
      loadAiAutomation({silent:true});
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
    return;
  }
  if(btn) btn.disabled = true;
  var req;
  if(act === "dry") req = API.post(base + "/dry-run").then(function(d){
    aiAutoPreview = d || null;
    renderAiAutoPreview();
    return loadAiAutomation({silent:true});
  }).then(function(){ toast("试运行完成（未发送通知）", "fs"); });
  else if(act === "enable") req = API.post(base + "/enable").then(function(){
    toast("规则已启用，将按小时检查并在命中时提醒", "fs");
    return loadAiAutomation({silent:true});
  });
  else if(act === "disable") req = API.post(base + "/disable").then(function(){
    toast("规则已停用", "fs");
    return loadAiAutomation({silent:true});
  });
  else if(act === "run") req = API.post(base + "/run").then(function(d){
    toast((d && d.summary) || "已执行", d && d.status === "failed" ? "warn" : "fs");
    return loadAiAutomation({silent:true});
  });
  if(!req) return;
  req.catch(function(ex){ toast(ex.message || "操作失败", "bad"); }).then(function(){ if(btn) btn.disabled = false; });
}
$("aiAutoTemplate") && $("aiAutoTemplate").addEventListener("change", function(){
  var tpl = aiAutoTemplate($("aiAutoTemplate").value);
  fillAiAutoParams(tpl, null);
});
$("aiAutoParse") && $("aiAutoParse").addEventListener("click", function(){
  var text = String(($("aiAutoNl") && $("aiAutoNl").value) || "").trim();
  if(!text){ toast("先用一句话描述规则", "warn"); return; }
  if($("aiAutoParseHint")) $("aiAutoParseHint").textContent = "识别中…";
  API.post("/api/ai/automation/rules/parse", { text: text }).then(function(d){
    if($("aiAutoTemplate")) $("aiAutoTemplate").value = d.templateKey;
    fillAiAutoParams(aiAutoTemplate(d.templateKey), d.params);
    if($("aiAutoName") && !String($("aiAutoName").value || "").trim()) $("aiAutoName").value = d.suggestedName || "";
    if($("aiAutoParseHint")) $("aiAutoParseHint").textContent = "已识别为「" + (d.templateName || d.templateKey) + "」并填入参数，可继续调整后保存。";
  }).catch(function(ex){
    if($("aiAutoParseHint")) $("aiAutoParseHint").textContent = ex.message || "识别失败，请直接选择模板";
  });
});
$("aiAutoReset") && $("aiAutoReset").addEventListener("click", function(){
  aiAutoEditingId = null;
  aiAutoPreview = null;
  renderAiAutoPreview();
  renderAiAutoForm(true);
});
$("aiAutoSave") && $("aiAutoSave").addEventListener("click", function(){
  if(!aiAutoData || !aiAutoData.canManage){ toast("只有空间主或管理员可保存规则", "warn"); return; }
  var params = aiAutoParamValues();
  if(!params) return;
  var body = {
    templateKey: $("aiAutoTemplate") ? $("aiAutoTemplate").value : "",
    projectId: $("aiAutoProject") && $("aiAutoProject").value ? $("aiAutoProject").value : null,
    name: $("aiAutoName") && String($("aiAutoName").value || "").trim() ? String($("aiAutoName").value).trim() : null,
    nlText: $("aiAutoNl") && String($("aiAutoNl").value || "").trim() ? String($("aiAutoNl").value).trim() : null,
    params: params
  };
  if($("aiAutoState")) $("aiAutoState").textContent = "保存中…";
  var req = aiAutoEditingId
    ? API.put("/api/ai/automation/rules/" + encodeURIComponent(aiAutoEditingId), body)
    : API.post("/api/ai/automation/rules", body);
  req.then(function(){
    toast(aiAutoEditingId ? "规则已更新，请重新试运行后再启用" : "规则已保存，请先试运行确认范围", "fs");
    aiAutoEditingId = null;
    aiAutoPreview = null;
    renderAiAutoPreview();
    return loadAiAutomation({silent:true});
  }).catch(function(ex){
    if($("aiAutoState")) $("aiAutoState").textContent = "";
    toast(ex.message || "保存失败", "bad");
  });
});
$("set-ai-automation") && $("set-ai-automation").addEventListener("click", function(e){
  if(e.target.closest("[data-ai-auto-preview-close]")){
    aiAutoPreview = null;
    renderAiAutoPreview();
    return;
  }
  var btn = e.target.closest("[data-ai-auto-act]");
  if(!btn) return;
  aiAutoAction(btn.getAttribute("data-ai-auto-act"), btn.getAttribute("data-ai-auto-id"), btn);
});

/* ===== AI 质量看板（平台管理员） ===== */
function ensureAiQualityCard(){
  if($("set-ai-quality")) return $("set-ai-quality");
  var anchor = $("set-ai-usage") || $("set-team-ai");
  if(!anchor || !anchor.parentNode) return null;
  var card = document.createElement("div");
  card.className = "panel";
  card.id = "set-ai-quality";
  card.dataset.setPane = "integration";
  card.hidden = true;
  card.innerHTML = '<div class="panel-head"><h3>AI 质量看板</h3><span class="meta-right muted" id="aiQualityState">—</span></div>'
    + '<p class="set-hint">按当前空间统计最近 14 天的 AI 使用质量：调用失败率、草稿采纳与点踩原因、写操作台账改动幅度、自动化规则状态；只读聚合，不含原文与密钥。</p>'
    + '<div class="ai-usage-kpis" id="aiQualityKpis"></div>'
    + '<div class="ai-usage-cols">'
    + '<div class="ai-usage-col"><div class="ai-usage-h">点踩原因（最近反馈）</div><ul class="ai-usage-top" id="aiQualityReasons"></ul></div>'
    + '<div class="ai-usage-col"><div class="ai-usage-h">高频 AI 写操作</div><ul class="ai-usage-top" id="aiQualityActions"></ul></div>'
    + '</div>'
    + '<p class="foot-note" id="aiQualityFoot"></p>';
  anchor.parentNode.insertBefore(card, anchor.nextSibling);
  return card;
}
function aiQualityPct(v){ return v == null ? "—" : v + "%"; }
function fillAiQualityList(el, rows, emptyText, nameKey, tailFn){
  if(!el) return;
  el.innerHTML = "";
  if(!rows.length){ el.innerHTML = '<li class="ai-usage-empty">' + esc(emptyText) + '</li>'; return; }
  rows.forEach(function(r){
    var li = document.createElement("li");
    var name = document.createElement("span");
    name.className = "ai-usage-name";
    name.textContent = r[nameKey] || "—";
    var count = document.createElement("span");
    count.className = "ai-usage-count";
    count.textContent = tailFn(r);
    li.appendChild(name);
    li.appendChild(count);
    el.appendChild(li);
  });
}
function renderAiQuality(d){
  var kpis = $("aiQualityKpis");
  if(!kpis) return;
  var u = (d && d.usage) || {}, dr = (d && d.drafts) || {}, lg = (d && d.ledger) || {}, au = (d && d.automation) || {};
  kpis.innerHTML = "";
  [
    ["调用次数", aiUsageNum(u.calls)],
    ["调用失败率", aiQualityPct(u.failureRatePct)],
    ["草稿采纳率", aiQualityPct(dr.adoptionRatePct)],
    ["点踩数", aiUsageNum(dr.unhelpful)],
    ["AI 写操作", aiUsageNum(lg.total) + (Number(lg.failed) ? " · 失败 " + aiUsageNum(lg.failed) : "")],
    ["平均改动字段", lg.avgFieldsPerWrite == null ? "—" : lg.avgFieldsPerWrite + " 个"],
    ["可撤销比例", aiQualityPct(lg.undoableRatePct)],
    ["启用规则", aiUsageNum(au.enabledRules) + " / " + aiUsageNum(au.rules)]
  ].forEach(function(pair){
    var cell = document.createElement("div");
    cell.className = "ai-usage-kpi";
    var k = document.createElement("span");
    k.className = "ai-usage-k";
    k.textContent = pair[0];
    var v = document.createElement("strong");
    v.className = "ai-usage-v";
    v.textContent = pair[1];
    cell.appendChild(k);
    cell.appendChild(v);
    kpis.appendChild(cell);
  });
  fillAiQualityList($("aiQualityReasons"), (d && d.draftReasons) || [], "最近没有点踩记录", "reason", function(r){
    return aiUsageNum(r.count) + " 次";
  });
  fillAiQualityList($("aiQualityActions"), (d && d.ledgerActions) || [], "最近没有 AI 写操作", "actionName", function(r){
    return aiUsageNum(r.count) + " 次" + (Number(r.failed) ? " · 失败 " + aiUsageNum(r.failed) : "");
  });
  if($("aiQualityState")){
    $("aiQualityState").textContent = "最近 " + ((d && d.days) || 14) + " 天";
    $("aiQualityState").className = "meta-right muted";
  }
  if($("aiQualityFoot")){
    var kn = (d && d.knowledge) || {};
    $("aiQualityFoot").textContent = (d && d.from ? "统计起始 " + d.from + "；" : "")
      + "失败率 = 调用失败 / 调用次数；平均改动字段取写操作台账的变更字段数。"
      + "语义索引：" + (kn.status || "idle") + "，" + aiUsageNum(kn.sourceCount) + " 个对象 / " + aiUsageNum(kn.chunkCount) + " 分块"
      + (kn.lastBuiltAt ? "（" + kn.lastBuiltAt + "）" : "");
  }
}
function loadAiQuality(){
  var card = ensureAiQualityCard();
  if(!card) return;
  card.hidden = false;
  API.get("/api/admin/ai-quality", { days: 14 }).then(renderAiQuality).catch(function(ex){
    if($("aiQualityState")){
      $("aiQualityState").textContent = "加载失败";
      $("aiQualityState").className = "meta-right bad";
    }
    if($("aiQualityReasons")) $("aiQualityReasons").innerHTML = '<li class="ai-usage-empty">' + esc(ex.message || "未知错误") + "</li>";
  });
}

export { enterSettingsView, loadUsers, openHelp, refreshPlatformTab, setPlatformTab, setSettingsTab, settingsTab };
