/* views/profile · 个人设置（账号、计时、AI） */

import { API } from "../core/api.js";
import { renderSideUser } from "../core/app.js";
import { isAssistantEnabled, setAssistantEnabled } from "../core/assistant.js";
import { attachCombo } from "../core/combo.js";
import { $ } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { showView } from "../core/router.js";
import { rt } from "../core/state.js";
import { mountSandSaySettings } from "../core/sand-say.js";
import { mountOrnamentSettings } from "../core/side-ornament.js";
import { mountFortuneSettings } from "../core/daily-fortune.js";
import { mountDocTabSettings } from "../core/doc-tabs.js";
import { loadRunningTimer } from "../core/task-actions.js";
import { loadView } from "../core/view-loader.js";
import { refreshOwnerSelect } from "../core/task-drawer.js";
import { UI, esc, toast } from "../core/ui.js";
import { avatarColor, avatarColorIndex, fmtTs, initial, pad2 } from "../lib/format.js";
import { loadMemberLabelOptions } from "../lib/member-labels.js";
import { peopleGroupMode, setPeopleGroupMode } from "../lib/people-prefs.js";
import { DEM_LOG_MERGE_DEFAULT_MIN, demLogMergeMinutes, setDemLogMergeMinutes } from "../lib/dem-log-prefs.js";
import { renderProfile as renderWeComProfile } from "../lib/wecom.js";
import { loadBoard } from "./board.js";
import { saveWorkspaceHandoff, clearWorkspaceHandoff } from "./mine.js";

var meReadyCbs = [];function afterMeReady(fn){
  if(rt.currentUser){ fn(); return; }
  meReadyCbs.push(fn);
}
function flushMeReady(){
  var list = meReadyCbs;
  meReadyCbs = [];
  for(var i = 0; i < list.length; i++){
    try{ list[i](); }catch(e){ /* 单个视图初始化失败不该拖垮其它 */ }
  }
}
function enterProfileView(){
  if(!rt.currentUser){
    afterMeReady(enterProfileView);
    return;
  }
  if($("mobMeWs")) $("mobMeWs").textContent = rt.currentWs ? (rt.currentWs.name || "") : "";
  var name = rt.currentUser.displayName || rt.currentUser.username || "?";
  if($("meAvatar")){
    $("meAvatar").className = "avatar me-avatar avatar-c" + avatarColorIndex(name);
    $("meAvatar").textContent = initial(name);
  }
  if($("meName")) $("meName").textContent = name;
  if($("meUsername")) $("meUsername").textContent = "@" + (rt.currentUser.username || "");
  if($("meRoleHint")) $("meRoleHint").textContent = (rt.currentUser.role === "admin") ? "平台管理员" : "普通成员";
  if($("meNameInput")){
    $("meNameInput").value = rt.currentUser.displayName || "";
    $("fMeName").classList.remove("invalid");
  }
  if($("meEmail")) $("meEmail").value = rt.currentUser.email || "";
  fillMeOrg();
  fillMeSelects();
  ["meOldPwd","meNewPwd","meAgainPwd"].forEach(function(id){ var el = $(id); if(el) el.value = ""; });
  ["fMeNewPwd","fMeAgainPwd"].forEach(function(id){ var el = $(id); if(el) el.classList.remove("invalid"); });
  wireMeAnchor();
  mountOrnamentSettings();
  mountSandSaySettings();
  mountFortuneSettings();
  mountDocTabSettings();
  updateMePreview();
  /* AI 配置每次进页面都重新拉：可能在别的设备上改过 */
  loadAiConfig();
  loadAiGovernance();
  import("../core/ai-trust.js").then(function(m){
    if(m && m.mountLedgerPanel) m.mountLedgerPanel();
  }).catch(function(){ /* 台账面板是增强模块，失败不影响个人设置 */ });
  loadNotificationPreferences();
  hideMeTokenReveal();
  loadMeTokens();
  renderWeComProfile();
  syncAssistantPref();
  if($("mePeopleGroup")) $("mePeopleGroup").checked = peopleGroupMode() === "company";
  if($("meDemLogMin")) $("meDemLogMin").value = String(demLogMergeMinutes());
}
/* 公司与岗位：空间级展示属性。个人空间不展示；查看者只读；非查看者可改自己。 */
var meOrgBaseline = { companyName: "", jobTitle: "" };
var meCompanyCombo = null, meJobTitleCombo = null;
function meOrgEditable(){
  return !!(rt.currentWs && rt.currentWs.type === "shared" && rt.currentWs.myRole !== "viewer");
}
function currentWsMember(){
  var uid = rt.currentUser && rt.currentUser.id;
  if(!uid) return null;
  var list = rt.wsMembersCache || [];
  for(var i = 0; i < list.length; i++){
    if(list[i].userId === uid) return list[i];
  }
  return null;
}
function meOrgDraft(){
  return {
    companyName: $("meCompany") ? $("meCompany").value.trim() : "",
    jobTitle: $("meJobTitle") ? $("meJobTitle").value.trim() : ""
  };
}
function fillMeOrgFields(m){
  var company = (m && m.companyName) || "", job = (m && m.jobTitle) || "";
  meOrgBaseline = { companyName: company, jobTitle: job };
  if($("meCompany")) $("meCompany").value = company;
  if($("meJobTitle")) $("meJobTitle").value = job;
}
function loadMeOrgOptions(){
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!wsId || rt.currentWs.type !== "shared") return;
  loadMemberLabelOptions(wsId).then(function(options){
    if(!rt.currentWs || rt.currentWs.id !== wsId) return;
    var companyList = $("meCompanyOptions"), jobList = $("meJobTitleOptions");
    if(companyList) companyList.innerHTML = (options.companyNames || []).map(function(v){ return '<option value="' + esc(v) + '"></option>'; }).join("");
    if(jobList) jobList.innerHTML = (options.roleTitles || []).map(function(v){ return '<option value="' + esc(v) + '"></option>'; }).join("");
    if(meCompanyCombo) meCompanyCombo.refresh();
    if(meJobTitleCombo) meJobTitleCombo.refresh();
  }).catch(function(){ /* 候选加载失败仍可手动输入 */ });
}
function fillMeOrg(){
  var shared = !!(rt.currentWs && rt.currentWs.type === "shared");
  ["fMeCompany","fMeJobTitle"].forEach(function(id){
    var field = $(id); if(field) field.hidden = !shared;
  });
  var scope = $("meOrgScope");
  if(scope){
    scope.hidden = !shared;
    if(shared){
      scope.textContent = "公司与岗位只对空间「" + (rt.currentWs.name || "") + "」生效；切换空间后显示该空间的值。"
        + (rt.currentWs.myRole === "viewer" ? "你是查看者，只能查看。" : "");
    }
  }
  var editable = meOrgEditable();
  ["meCompany","meJobTitle"].forEach(function(id){
    var el = $(id); if(el) el.disabled = !editable;
  });
  if(!shared){ fillMeOrgFields(null); return; }
  var member = currentWsMember();
  if(member){ fillMeOrgFields(member); loadMeOrgOptions(); return; }
  var wsId = rt.currentWs.id;
  API.getAllPages("/api/workspaces/" + encodeURIComponent(wsId) + "/members").then(function(list){
    if(!rt.currentWs || rt.currentWs.id !== wsId) return;
    rt.wsMembersCache = list || [];
    fillMeOrgFields(currentWsMember());
    loadMeOrgOptions();
  }).catch(function(){ fillMeOrgFields(null); });
}
function saveMeOrg(){
  if(!meOrgEditable()) return Promise.resolve(false);
  var draft = meOrgDraft();
  var companyChanged = draft.companyName !== meOrgBaseline.companyName;
  var jobChanged = draft.jobTitle !== meOrgBaseline.jobTitle;
  if(!companyChanged && !jobChanged) return Promise.resolve(false);
  var wsId = rt.currentWs.id, userId = rt.currentUser.id;
  var base = "/api/workspaces/" + encodeURIComponent(wsId) + "/members/" + encodeURIComponent(userId);
  var calls = [];
  if(companyChanged){
    calls.push(API.put(base + "/company", { companyName: draft.companyName }).then(function(){
      meOrgBaseline.companyName = draft.companyName;
      var member = currentWsMember();
      if(member) member.companyName = draft.companyName || null;
    }));
  }
  if(jobChanged){
    calls.push(API.put(base + "/job-title", { jobTitle: draft.jobTitle }).then(function(){
      meOrgBaseline.jobTitle = draft.jobTitle;
      var member = currentWsMember();
      if(member) member.jobTitle = draft.jobTitle || null;
    }));
  }
  return Promise.all(calls).then(function(){
    if(companyChanged){
      window.dispatchEvent(new CustomEvent("ds:member-company-changed", {detail:{workspaceId:wsId, userId:userId, companyName:draft.companyName}}));
    }
    if(jobChanged){
      window.dispatchEvent(new CustomEvent("ds:member-job-title-changed", {detail:{workspaceId:wsId, userId:userId, jobTitle:draft.jobTitle}}));
    }
    return true;
  });
}
if($("meCompany")) meCompanyCombo = attachCombo($("meCompany"), {chevron:true});
if($("meJobTitle")) meJobTitleCombo = attachCombo($("meJobTitle"), {chevron:true});
var NOTIFY_EVENTS = {
  task_assigned: ["工作项指派", "工作项创建或负责人变更后指派给我"],
  task_comment: ["评论与@", "我负责的工作项有新评论，或评论中被 @ 提及"],
  doc_mention: ["文档@提及", "需求文档（含表格）正文中 @ 我时通知，邮件默认开启"],
  doc_watch: ["我关注的文档", "关注的文档有新评论、回复或内容更新时通知"],
  task_watch: ["我关注的工作项", "关注的工作项有新评论、列流转、移入回收站或恢复"],
  task_updated: ["工作项变更与提醒", "我负责的工作项字段变更、移列、移入回收站或恢复"],
  demand_status: ["需求与版本动态", "我提交的需求、负责的文档与分支状态变化，或所在版本发布/删除"],
  demand_watch: ["我关注的需求", "关注的需求状态流转、内容编辑、行内优先级/期望交付调整或新评论"],
  version_watch: ["我关注的版本", "关注版本后收到范围变化、发布与逾期提醒；负责人/提测收件人/手动加入的相关人员也走这里，同一事件只推一次"],
  test_plan_assigned: ["测试计划指派", "被指派为测试计划的执行人，或执行人变更为我"],
  test_plan_ready: ["测试计划待确认", "计划内用例全部执行完后，提醒执行人核对并确认完成（未指派则提醒项目负责人）"],
  version_test_submission: ["版本提测", "被通知某版本发起新一轮提测；站内消息可直达版本「测试」页签接收"],
  case_review: ["用例评审", "被提名为待评审时通知项目负责人，评审通过或被驳回时通知用例创建人"],
  release_prep: ["发布准备提醒", "向负责的发布计划工作项推送准备确认、临近发布里程碑提醒"],
  release_watch: ["我关注的发布计划", "关注的计划改期、范围或版本变化、进入就绪与发布日提醒"],
  milestone_reminder: ["里程碑到期提醒", "我负责的里程碑在到期前 7/3/1 天与当天提醒；关键里程碑同时通知项目负责人（仅站内）"],
  scheduled_reminder: ["定时提醒", "别人在需求/工作项/文档/版本/测试计划/发布计划上点名提醒我时通知；站内必收，邮件与企微可在这里关闭"],
  daily_digest: ["每日工作项汇总", "每天 09:00 汇总我负责的逾期/今日到期工作项（仅站内）"]
};
/* 展示分组：同一类打扰放在一起，用户能就近判断要不要全关 */
var NOTIFY_GROUPS = [
  { title: "工作项", types: ["task_assigned", "task_comment", "task_watch", "task_updated"] },
  { title: "需求与版本", types: ["demand_status", "demand_watch", "version_watch", "release_prep", "release_watch", "milestone_reminder", "doc_mention", "doc_watch"] },
  { title: "定时提醒", types: ["scheduled_reminder"] },
  { title: "测试", types: ["test_plan_assigned", "test_plan_ready", "version_test_submission", "case_review"] },
  { title: "每日汇总", types: ["daily_digest"] }
];
/* 仅重要事件：直接指向我的（指派/评论@/关注/提测）与低频日报保留，广播类关闭，邮件全关；企微只覆盖白名单事件，不随预设改动 */
var NOTIFY_PRESET = {
  inApp: ["task_assigned", "task_comment", "doc_mention", "doc_watch", "task_watch", "demand_watch", "version_watch", "test_plan_assigned", "test_plan_ready", "version_test_submission", "case_review", "release_prep", "release_watch", "milestone_reminder", "daily_digest"],
  email: []
};
/* 企微只推白名单事件，其余行在企微列显示「—」，避免给出无效开关。
   关注类与定时提醒默认关闭，勾选后才推，避免关注多了被企微刷屏。 */
var NOTIFY_WECOM_EVENTS = ["task_assigned", "test_plan_assigned", "test_plan_ready", "release_prep", "version_test_submission",
  "scheduled_reminder", "task_watch", "demand_watch", "version_watch", "release_watch", "doc_watch"];
function applyNotifyPreset(){
  var box = $("meNotificationPrefs");
  if(!box) return;
  box.querySelectorAll("[data-notify-event]").forEach(function(row){
    var type = row.dataset.notifyEvent;
    var inAppEl = row.querySelector("[data-notify-inapp]");
    var emailEl = row.querySelector("[data-notify-email]");
    if(inAppEl) inAppEl.checked = NOTIFY_PRESET.inApp.indexOf(type) >= 0;
    if(emailEl) emailEl.checked = NOTIFY_PRESET.email.indexOf(type) >= 0;
  });
  toast("已应用「仅重要事件」预设，点保存后生效", "fs");
}
if($("meNotificationPreset")) $("meNotificationPreset").addEventListener("click", applyNotifyPreset);
function loadNotificationPreferences(){
  var box = $("meNotificationPrefs");
  if(!box) return;
  box.innerHTML = '<div class="foot-note">加载中…</div>';
  API.get("/api/auth/notification-preferences").then(function(d){
    renderNotificationPreferences((d && d.preferences) || []);
  }).catch(function(ex){
    box.innerHTML = '<div class="foot-note">通知设置加载失败：' + esc(ex.message || "未知错误") + '</div>';
  });
}
function renderNotificationPreferences(items){
  var box = $("meNotificationPrefs");
  if(!box) return;
  var byType = {};
  items.forEach(function(p){ byType[p.eventType] = p; });
  var consumed = {};
  var html = '<div class="notification-pref-head"><span>事件</span><span>站内通知</span><span>邮件通知</span><span>企业微信</span></div>';
  NOTIFY_GROUPS.forEach(function(group){
    var rows = group.types.filter(function(type){ return byType[type]; }).map(function(type){
      consumed[type] = true;
      return notificationPrefRow(byType[type]);
    });
    if(!rows.length) return;
    html += '<div class="notification-pref-group">' + esc(group.title) + '</div>' + rows.join("");
  });
  var rest = items.filter(function(p){ return !consumed[p.eventType]; });
  if(rest.length) html += rest.map(notificationPrefRow).join("");
  box.innerHTML = html;
}
function notificationPrefRow(p){
  var meta = NOTIFY_EVENTS[p.eventType] || [p.eventType, ""];
  /* daily_digest 与 milestone_reminder 首期只有站内一种投递方式，邮件列留空而不是给个假开关 */
  var emailCell = (p.eventType === "daily_digest" || p.eventType === "milestone_reminder")
    ? '<span class="foot-note">—</span>'
    : '<label><input type="checkbox" data-notify-email ' + (p.email ? "checked" : "") + ' /><span>接收</span></label>';
  /* 企微只推白名单事件（指派/提测/发布准备/定时提醒/关注），其余事件同样留空 */
  var wecomCell = NOTIFY_WECOM_EVENTS.indexOf(p.eventType) >= 0
    ? '<label><input type="checkbox" data-notify-wecom ' + (p.wecom !== false ? "checked" : "") + ' /><span>接收</span></label>'
    : '<span class="foot-note">—</span>';
  /* 定时提醒的站内消息由调度直投，不受偏好影响；给「必收」而不是可取消的勾选框 */
  var inAppCell = p.eventType === "scheduled_reminder"
    ? '<span class="foot-note">必收</span>'
    : '<label><input type="checkbox" data-notify-inapp ' + (p.inApp ? "checked" : "") + ' /><span>接收</span></label>';
  return '<div class="notification-pref-row" data-notify-event="' + esc(p.eventType) + '">' +
    '<span><b>' + esc(meta[0]) + '</b><small>' + esc(meta[1]) + '</small></span>' +
    inAppCell + emailCell + wecomCell + '</div>';
}
if($("meNotificationSave")) $("meNotificationSave").addEventListener("click", function(){
  var btn = this;
  var preferences = [];
  $("meNotificationPrefs").querySelectorAll("[data-notify-event]").forEach(function(row){
    var inAppEl = row.querySelector("[data-notify-inapp]");
    var emailEl = row.querySelector("[data-notify-email]");
    var wecomEl = row.querySelector("[data-notify-wecom]");
    preferences.push({
      eventType: row.dataset.notifyEvent,
      /* 必收事件没有站内开关（如定时提醒），保存时按开启提交 */
      inApp: inAppEl ? inAppEl.checked : true,
      email: emailEl ? emailEl.checked : false,
      wecom: wecomEl ? wecomEl.checked : null
    });
  });
  if(!preferences.length) return;
  btn.disabled = true;
  API.put("/api/auth/notification-preferences", { preferences: preferences }).then(function(d){
    btn.disabled = false;
    renderNotificationPreferences((d && d.preferences) || preferences);
    toast("通知设置已保存", "fs");
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "保存失败", "bad");
  });
});
/* ==================== 访问令牌 ==================== */
var meTokens = [];
function tokenDay(s){ return s ? String(s).substring(0, 10) : "—"; }
function tokenState(t){
  if(t.revokedAt) return ["已撤销", true];
  if(t.expiresAt && new Date(t.expiresAt).getTime() < Date.now()) return ["已过期", true];
  return ["有效", false];
}
function tokenScope(t){ return t.scope === "write" ? "读写" : "只读"; }
function loadMeTokens(){
  var box = $("meTokenList");
  if(!box) return;
  box.innerHTML = '<div class="token-empty">加载中…</div>';
  API.getAllPagesOf("/api/auth/tokens", {}, "tokens").then(function(list){
    renderMeTokens(list || []);
  }).catch(function(ex){
    box.innerHTML = '<div class="token-empty">令牌列表加载失败：' + esc(ex.message || "未知错误") + '</div>';
  });
}
function renderMeTokens(list){
  meTokens = list || [];
  var box = $("meTokenList");
  if(!box) return;
  if(!meTokens.length){
    box.innerHTML = '<div class="token-empty">还没有访问令牌。创建后可用于 Qoder 或脚本接入。</div>';
    return;
  }
  var html = '<div class="token-head"><span>名称 / 前缀</span><span>权限</span><span>状态</span><span>到期</span><span>最近使用</span><span></span></div>';
  html += meTokens.map(function(t){
    var st = tokenState(t), muted = st[1] ? " is-muted" : "";
    return '<div class="token-row">' +
      '<div class="t-name"><b>' + esc(t.name) + '</b><small>' + esc(t.prefix || "") + '…</small></div>' +
      '<span class="t-scope">' + tokenScope(t) + '</span>' +
      '<span class="t-state' + (st[1] ? " is-off" : "") + '">' + st[0] + '</span>' +
      '<span class="t-time t-exp' + muted + '">' + esc(tokenDay(t.expiresAt)) + '</span>' +
      '<span class="t-time t-last' + muted + '">' + (t.lastUsedAt ? esc(fmtTs(t.lastUsedAt)) : "未使用") + '</span>' +
      '<div class="t-act">' + (t.revokedAt ? "" :
        '<button class="btn ghost" type="button" data-token-revoke="' + esc(t.id) + '" aria-label="撤销令牌 ' + esc(t.name) + '">撤销</button>') +
      '</div></div>';
  }).join("");
  box.innerHTML = html;
}
function hideMeTokenReveal(){
  var box = $("meTokenReveal"), val = $("meTokenValue");
  if(val) val.textContent = "";
  if(box) box.hidden = true;
}
function showMeTokenReveal(token){
  var box = $("meTokenReveal"), val = $("meTokenValue");
  if(!box || !val) return;
  val.textContent = token || "";
  box.hidden = false;
  if(box.scrollIntoView) box.scrollIntoView({ block: "nearest" });
}
function createMeToken(){
  var nameEl = $("meTokenName"), daysEl = $("meTokenDays"), pwdEl = $("meTokenPwd");
  var scopeEl = $("meTokenScope");
  var btn = $("meTokenCreate");
  if(!nameEl || !daysEl || !pwdEl || !btn) return;
  var name = nameEl.value.trim(), pwd = pwdEl.value || "";
  var scope = scopeEl && scopeEl.value === "write" ? "write" : "read";
  $("fMeTokenName").classList.toggle("invalid", !name);
  $("fMeTokenPwd").classList.toggle("invalid", !pwd);
  if(!name || !pwd) return;
  btn.disabled = true;
  API.post("/api/auth/tokens", { name: name, scope: scope, expiresInDays: Number(daysEl.value), password: pwd })
    .then(function(created){
      btn.disabled = false;
      nameEl.value = "";
      pwdEl.value = "";
      if(scopeEl) scopeEl.value = "read";
      showMeTokenReveal(created && created.token);
      loadMeTokens();
      toast("令牌已创建，请立即保存", "fs");
    }, function(ex){
      btn.disabled = false;
      toast(ex.message || "创建令牌失败", "bad");
    });
}
function revokeMeToken(id){
  var target = null;
  meTokens.forEach(function(t){ if(t.id === id) target = t; });
  UI.showConfirm({
    title: "撤销访问令牌",
    msg: "撤销后使用「" + esc(target ? target.name : id) + "」的 Qoder / 脚本会立即失效，且不能恢复。",
    okText: "撤销令牌"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/auth/tokens/" + encodeURIComponent(id)).then(function(){
      toast("令牌已撤销", "fs");
      loadMeTokens();
    }).catch(function(ex){
      toast(ex.message || "撤销失败", "bad");
    });
  });
}
if($("meTokenCreate")) $("meTokenCreate").addEventListener("click", createMeToken);
["meTokenName", "meTokenPwd"].forEach(function(id){
  var el = $(id);
  if(el) el.addEventListener("keydown", function(e){ if(e.key === "Enter") createMeToken(); });
});
if($("meTokenCopy")) $("meTokenCopy").addEventListener("click", function(){
  var val = $("meTokenValue");
  UI.copyText(val ? val.textContent : "", "令牌已复制", "复制失败，请手动选择");
});
if($("meTokenList")) $("meTokenList").addEventListener("click", function(e){
  var btn = e.target.closest("[data-token-revoke]");
  if(btn) revokeMeToken(btn.dataset.tokenRevoke);
});
function fillMeSelects(){
  var s = $("meStart"), e = $("meEnd"), m = $("meMax");
  if(!s || !e || !m) return;
  if(!s.options.length){
    var hs = "";
    for(var h = 0; h < 24; h++) hs += '<option value="' + h + '">' + pad2(h) + ':00</option>';
    s.innerHTML = hs;
    var es = "";
    for(var k = 1; k <= 24; k++) es += '<option value="' + k + '">' + (k === 24 ? "24:00" : pad2(k) + ":00") + '</option>';
    e.innerHTML = es;
    var ms = "";
    for(var x = 1; x <= 24; x++) ms += '<option value="' + x + '">' + x + ' 小时</option>';
    m.innerHTML = ms;
  }
  s.value = String(rt.currentUser.workStartHour == null ? 9 : rt.currentUser.workStartHour);
  e.value = String(rt.currentUser.workEndHour == null ? 18 : rt.currentUser.workEndHour);
  m.value = String(rt.currentUser.workMaxHours == null ? 8 : rt.currentUser.workMaxHours);
}
function updateMePreview(){
  var p = $("mePreview");
  if(!p || !$("meStart")) return;
  var sh = Number($("meStart").value), eh = Number($("meEnd").value), mh = Number($("meMax").value);
  var win = eh - sh;
  var text = "每天 " + pad2(sh) + ":00–" + pad2(eh) + ":00 之间才计入，最多 " + mh + " 小时；周末不计。";
  if(win < mh){
    text += "（这个时段只有 " + win + " 小时，实际最多记 " + win + " 小时）";
  }
  p.textContent = text;
}
function wireMeAnchor(){
  var nav = $("meAnchor");
  var view = $("view-profile");
  if(!nav || !view) return;
  if(!nav.__wired){
    nav.__wired = true;
    nav.querySelectorAll("a").forEach(function(a){
      a.addEventListener("click", function(e){
        e.preventDefault();
        var el = document.querySelector(a.getAttribute("href"));
        if(el) el.scrollIntoView({behavior:"smooth", block:"start"});
      });
    });
  }
  function spy(){
    var panels = view.querySelectorAll(".set-panels .panel[id]");
    var cur = null;
    var best = -1e9;
    panels.forEach(function(p){
      if(!p.offsetParent) return;
      if(!cur) cur = p.id;
      var top = p.getBoundingClientRect().top;
      if(top - 140 <= 0 && top > best){ best = top; cur = p.id; }
    });
    nav.querySelectorAll("a").forEach(function(a){
      a.classList.toggle("on", a.getAttribute("href") === "#" + cur);
    });
  }
  if(!view.__spyWired){
    view.__spyWired = true;
    view.addEventListener("scroll", function(){
      if(view.__spyRaf) return;
      view.__spyRaf = requestAnimationFrame(function(){ view.__spyRaf = 0; spy(); });
    }, {passive:true});
  }
  spy();
}
$("meNameSave") && $("meNameSave").addEventListener("click", function(){
  var name = $("meNameInput").value.trim();
  var email = $("meEmail") ? $("meEmail").value.trim() : "";
  if(!name){ $("fMeName").classList.add("invalid"); toast("请填写显示名", "warn"); return; }
  var basicChanged = !(rt.currentUser && name === rt.currentUser.displayName && email === (rt.currentUser.email || ""));
  var draft = meOrgDraft();
  var orgChanged = meOrgEditable() && (draft.companyName !== meOrgBaseline.companyName || draft.jobTitle !== meOrgBaseline.jobTitle);
  if(!basicChanged && !orgChanged){ toast("基本信息没有变化"); return; }
  var btn = $("meNameSave");
  btn.disabled = true;
  var basicSaved = false;
  var step = Promise.resolve();
  if(basicChanged){
    step = step.then(function(){
      return API.put("/api/auth/profile", { displayName: name, email: email }).then(function(res){
        rt.currentUser.displayName = (res && res.displayName) || name;
        rt.currentUser.email = res ? res.email : email;
        rt.OWNER_DEFAULT = rt.currentUser.displayName;
        renderSideUser(rt.currentUser);
        refreshOwnerSelect();
        basicSaved = true;
      });
    });
  }
  step.then(saveMeOrg).then(function(){
    btn.disabled = false;
    enterProfileView();
    toast("基本信息已保存", "fs");
    loadBoard({silent:true});
  }).catch(function(ex){
    btn.disabled = false;
    if(basicSaved){
      enterProfileView();
      loadBoard({silent:true});
      toast("显示名/邮箱已保存；公司或岗位保存失败：" + (ex.message || "未知错误"), "bad");
    } else {
      toast(ex.message || "保存失败", "bad");
    }
  });
});
["meStart","meEnd","meMax"].forEach(function(id){
  var el = $(id);
  if(el) el.addEventListener("change", updateMePreview);
});
if($("mePeopleGroup")) $("mePeopleGroup").addEventListener("change", function(e){
  var mode = setPeopleGroupMode(e.target.checked ? "company" : "flat");
  toast(mode === "company" ? "人员浮层已改为按公司分组" : "人员浮层已改为平铺显示", "fs");
});
if($("meDemLogMin")) $("meDemLogMin").addEventListener("change", function(e){
  var min = setDemLogMergeMinutes(e.target.value);
  e.target.value = String(min);
  toast(min === 0 ? "需求记录不再合并，逐条显示" : "需求记录合并间隔已改为 " + min + " 分钟", "fs");
});
if($("meDemLogReset")) $("meDemLogReset").addEventListener("click", function(){
  var min = setDemLogMergeMinutes(DEM_LOG_MERGE_DEFAULT_MIN);
  if($("meDemLogMin")) $("meDemLogMin").value = String(min);
  toast("已恢复默认：合并间隔 " + min + " 分钟", "fs");
});
$("meTimerSave") && $("meTimerSave").addEventListener("click", function(){
  if(!rt.currentUser) return;
  var sh = Number($("meStart").value), eh = Number($("meEnd").value), mh = Number($("meMax").value);
  if(eh <= sh){ toast("下班时间要晚于上班时间", "warn"); return; }
  var btn = $("meTimerSave");
  btn.disabled = true;
  API.put("/api/auth/work-hours", { startHour: sh, endHour: eh, maxHours: mh }).then(function(res){
    btn.disabled = false;
    rt.currentUser.workStartHour = res && res.workStartHour != null ? res.workStartHour : sh;
    rt.currentUser.workEndHour = res && res.workEndHour != null ? res.workEndHour : eh;
    rt.currentUser.workMaxHours = res && res.workMaxHours != null ? res.workMaxHours : mh;
    updateMePreview();
    toast("已保存：" + pad2(sh) + ":00–" + pad2(eh) + ":00，每天最多 " + mh + " 小时（只影响之后的计时）", "fs");
    /* 运行中的计时按新口径重算 */
    loadRunningTimer();
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "保存失败", "bad");
  });
});
var aiCfg = null;
function findAiPreset(id){
  var list = (aiCfg && aiCfg.presets) || [];
  for(var i = 0; i < list.length; i++){ if(list[i].id === id) return list[i]; }
  return null;
}
function loadAiConfig(){
  if(!$("meAiProvider")) return;
  API.get("/api/ai/config").then(function(d){
    aiCfg = d;
    renderAiConfig(d);
  }).catch(function(ex){
    if($("meAiResult")){
      $("meAiResult").hidden = false;
      $("meAiResult").textContent = "AI 配置加载失败：" + (ex.message || "未知错误");
    }
  });
}
function renderAiConfig(d){
  var sel = $("meAiProvider");
  if(!sel.options.length){
    sel.innerHTML = ((d.presets || []).map(function(p){
      return '<option value="' + p.id + '">' + esc(p.name) + '</option>';
    })).join("");
  }
  sel.value = d.provider || "deepseek";
  $("meAiModel").value = d.model || "";
  $("meAiBase").value = d.baseUrl || "";
  $("meAiEnabled").checked = !!d.enabled;
  $("meAiKey").value = "";
  $("meAiKey").placeholder = d.hasKey
    ? "已保存 " + (d.apiKeyMasked || "****") + "（留空表示不修改）"
    : "粘贴你的 API Key";
  if($("meAiKeyState")){
    $("meAiKeyState").textContent = d.keyBroken
      ? "已保存的 Key 无法解密（部署密钥变更过），请重新填一次"
      : (d.hasKey ? "已保存 " + (d.apiKeyMasked || "") + "，留空则保持不变" : "还没有配置 Key");
  }

  var allowPersonal = d.allowPersonal !== false;
  var team = d.team || {};
  var teamReady = !!team.available;
  var teamRadio = $("meAiSourceTeam"), personalRadio = $("meAiSourcePersonal");
  if(teamRadio){
    teamRadio.disabled = !teamReady;
    $("meAiTeamCard").className = "ai-source-card" + (teamReady ? "" : " disabled");
    if($("meAiTeamSub")){
      $("meAiTeamSub").textContent = teamReady
        ? (team.provider || "") + " · " + (team.model || "") + "；" + (team.status || "费用由团队承担")
        : (team.status || "平台尚未开通团队 AI");
    }
  }
  if(personalRadio){
    personalRadio.disabled = !allowPersonal;
    $("meAiPersonalCard").className = "ai-source-card" + (allowPersonal ? "" : " disabled");
    if($("meAiPersonalSub")){
      $("meAiPersonalSub").textContent = !allowPersonal
        ? "平台管理员已关闭个人 API Key：已保存的 Key 会保留，但不再使用"
        : d.keyBroken
        ? "已保存的 Key 无法解密，请重新填写"
        : d.hasKey
        ? "已保存 " + (d.apiKeyMasked || "****") + "，费用从你自己的额度扣除"
        : "还没有填写 Key，选择后请在下方补全";
    }
  }

  /* 单选框记的是"偏好"而不是解析结果：auto 时团队优先，团队不可用才回落到个人 */
  var pickPersonal = allowPersonal && (d.prefer === "personal" || !teamReady);
  if(!allowPersonal) pickPersonal = false;
  if(personalRadio) personalRadio.checked = pickPersonal;
  if(teamRadio) teamRadio.checked = !pickPersonal;

  var source = d.source || "none";
  if($("meAiTeamTag")){
    $("meAiTeamTag").hidden = source !== "team" && source !== "workspace";
    $("meAiTeamTag").textContent = source === "workspace" ? "当前 · 本空间" : "当前来源";
  }
  if($("meAiPersonalTag")) $("meAiPersonalTag").hidden = source !== "personal";
  if($("meAiSourceNote")){
    $("meAiSourceNote").textContent = source === "none"
      ? "当前没有可用的 AI 来源"
      : "当前实际使用：" + (d.sourceName || source) + "；切换来源后点保存生效";
  }
  if($("meAiState")){
    $("meAiState").textContent = d.status || "";
    $("meAiState").className = "meta-right" + (source !== "none" && d.enabled ? "" : " muted");
  }
  syncAiSourceUi();
  var p = findAiPreset(sel.value);
  if(p && $("meAiKeyHint")) $("meAiKeyHint").textContent = p.keyHint || "";
}
function personalSourceSelected(){
  var el = $("meAiSourcePersonal");
  return !!(el && el.checked);
}
function syncAiSourceUi(){
  var personal = personalSourceSelected();
  var teamEl = $("meAiSourceTeam");
  var teamOn = !personal && !!teamEl && !teamEl.disabled;
  if($("meAiTeamCard")) $("meAiTeamCard").classList.toggle("on", teamOn);
  if($("meAiPersonalCard")) $("meAiPersonalCard").classList.toggle("on", personal);
  if($("meAiPersonalForm")) $("meAiPersonalForm").hidden = !personal;
}
function aiFormBody(clearKey){
  var key = $("meAiKey") ? $("meAiKey").value.trim() : "";
  return {
    provider: $("meAiProvider").value,
    baseUrl: $("meAiBase").value.trim(),
    model: $("meAiModel").value.trim(),
    apiKey: key,
    clearKey: !!clearKey,
    enabled: $("meAiEnabled").checked,
    prefer: personalSourceSelected() ? "personal" : "auto"
  };
}
function saveAiConfig(clearKey){
  return API.put("/api/ai/config", aiFormBody(clearKey)).then(function(d){
    aiCfg = d;
    renderAiConfig(d);
    return d;
  });
}
["meAiSourceTeam", "meAiSourcePersonal"].forEach(function(id){
  var el = $(id);
  if(el) el.addEventListener("change", syncAiSourceUi);
});
if($("meAiProvider")){
  $("meAiProvider").addEventListener("change", function(){
    var p = findAiPreset(this.value);
    if(!p) return;
    /* 自定义厂商没有默认值，保留用户已经填的地址和模型 */
    if(this.value !== "custom"){
      if(p.baseUrl) $("meAiBase").value = p.baseUrl;
      if(p.model) $("meAiModel").value = p.model;
    }
    if($("meAiKeyHint")) $("meAiKeyHint").textContent = p.keyHint || "";
  });
}
/* AI 助手显示开关：本地偏好，切换即时显隐右下角悬浮入口，无需点保存 */
function syncAssistantPref(){
  var box = $("meAiAssistant");
  if(box) box.checked = isAssistantEnabled();
  var ic = $("meAiAssistantIc");
  if(ic && !ic.innerHTML) ic.innerHTML = icon("ai", 18);
}
if($("meAiAssistant")){
  syncAssistantPref();
  $("meAiAssistant").addEventListener("change", function(){
    var on = this.checked;
    setAssistantEnabled(on);
    toast(on ? "已显示问沙漏" : "已隐藏问沙漏", "fs");
  });
}
if($("meAiSave")){
  $("meAiSave").addEventListener("click", function(){
    var btn = this;
    btn.disabled = true;
    saveAiConfig(false).then(function(d){
      btn.disabled = false;
      toast("AI 设置已保存", "fs");
      if($("meAiResult")){ $("meAiResult").hidden = false; $("meAiResult").textContent = d.status || ""; }
    }).catch(function(ex){
      btn.disabled = false;
      toast(ex.message || "保存失败", "bad");
    });
  });
}
if($("meAiTest")){
  /* 先存再测：测的一定是"表单里这个样子"，而不是上次存的旧配置 */
  $("meAiTest").addEventListener("click", function(){
    var btn = this;
    btn.disabled = true;
    var t0 = Date.now();
    if($("meAiResult")){ $("meAiResult").hidden = false; $("meAiResult").textContent = "正在保存并测试连接…"; }
    saveAiConfig(false).then(function(){
      return API.post("/api/ai/config/test", {});
    }).then(function(r){
      btn.disabled = false;
      var sec = ((Date.now() - t0) / 1000).toFixed(1);
      if($("meAiResult")){
        var via = r.sourceLabel ? "（" + r.sourceLabel + "）" : "";
        $("meAiResult").textContent = "连通正常" + via + "：模型 " + (r.model || "—")
          + "，往返 " + sec + " 秒，返回「" + String(r.reply || "").slice(0, 20) + "」，本次 " + (r.tokens || 0) + " tokens";
      }
      toast("AI 连接正常", "fs");
    }).catch(function(ex){
      btn.disabled = false;
      if($("meAiResult")){
        $("meAiResult").textContent = "连接失败：" + (ex.message || "未知错误");
      }
      toast(ex.message || "连接失败", "bad");
    });
  });
}
if($("meAiClear")){
  $("meAiClear").addEventListener("click", function(){
    if(!window.confirm("清除已保存的 API Key？清除后 AI 功能不可用，直到重新填写。")) return;
    saveAiConfig(true).then(function(){
      toast("已清除 API Key", "fs");
      if($("meAiResult")){ $("meAiResult").hidden = false; $("meAiResult").textContent = "已清除，可以填入新的 Key"; }
    }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
  });
}
/* ==================== AI 执行治理 ==================== */
var aiGovernance = null;
var aiGovernanceProjects = [];
var aiDomains = null;
var AI_GRANT_ACTIONS = {
  create_task: "新建工作项", create_demand: "新建需求", demand_action: "需求流转",
  move_task: "工作项移列", update_task: "更新工作项", update_demand: "更新需求",
  add_subtask: "新增子任务", add_dependency: "新增依赖", add_comment: "发表评论并提醒成员",
  log_time: "登记工时", query: "只读查询"
};
function aiGovernanceMessage(text, bad){
  var el = $("meAiGovernanceResult");
  if(!el) return;
  el.textContent = text || "";
  el.className = bad ? "foot-note is-error" : "foot-note";
}
function loadAiGovernance(){
  if(!$("meAiGrantList")) return;
  $("meAiGrantList").innerHTML = '<div class="foot-note">加载中…</div>';
  $("meAiPreferenceList").innerHTML = '<div class="foot-note">加载中…</div>';
  aiGovernanceMessage("");
  API.get("/api/ai/assistant/governance").then(function(d){
    aiGovernance = d || {};
    renderAiGovernance();
  }).catch(function(ex){
    aiGovernance = null;
    $("meAiGrantList").innerHTML = '<div class="foot-note">授权加载失败：' + esc(ex.message || "未知错误") + '</div>';
    $("meAiPreferenceList").innerHTML = "";
  });
  /* 项目候选沿用助手 bootstrap 的可写项目，前端不自行扩大授权范围 */
  API.get("/api/ai/assistant/bootstrap").then(function(d){
    aiGovernanceProjects = ((d && d.projects) || []).slice();
    fillAiGovernanceProjects();
  }).catch(function(){ aiGovernanceProjects = []; });
  loadAiTriggers();
  loadAiDomains();
}
function renderAiGovernance(){
  if(!aiGovernance) return;
  var p = aiGovernance.policy || {}, canManage = !!aiGovernance.canManagePolicy;
  if($("meAiPolicyBlock")) $("meAiPolicyBlock").hidden = !canManage;
  if($("meAiKillSwitch")) $("meAiKillSwitch").checked = !!p.killSwitch;
  if($("meAiCallBudget")) $("meAiCallBudget").value = p.dailyCallBudget == null ? "" : p.dailyCallBudget;
  if($("meAiTokenBudget")) $("meAiTokenBudget").value = p.dailyTokenBudget == null ? "" : p.dailyTokenBudget;
  if($("meAiPolicyUsage")){
    $("meAiPolicyUsage").textContent = "今日已用 " + (aiGovernance.usedCallsToday || 0) + " 次调用 / " +
      (aiGovernance.usedTokensToday || 0) + " tokens；0 表示不限制。";
  }
  var grants = aiGovernance.grants || [];
  $("meAiGrantList").innerHTML = grants.length ? grants.map(function(g){
    var project = aiGovernanceProjects.filter(function(p){ return p.id === g.projectId; })[0];
    return '<div class="ai-governance-row"><b>' + esc(AI_GRANT_ACTIONS[g.action] || g.action) + '</b>' +
      '<span>' + esc(project ? project.name : (g.projectId || "所有可写项目")) + '</span>' +
      '<em class="' + (g.mode === "auto" ? "is-auto" : "") + '">' + esc(g.mode || "confirm") + '</em></div>';
  }).join("") : '<div class="foot-note">尚无授权；默认全部为 confirm。</div>';
  var prefs = aiGovernance.preferences || {}, keys = Object.keys(prefs);
  $("meAiPreferenceList").innerHTML = keys.length ? keys.map(function(k){
    return '<div class="ai-governance-row"><b>' + esc(k) + '</b><span title="' + esc(prefs[k]) + '">' + esc(prefs[k]) + '</span>'
      + '<span class="ai-pref-actions">'
      + '<button class="btn sm ghost" type="button" data-ai-pref-edit="' + esc(k) + '">编辑</button>'
      + '<button class="btn sm ghost" type="button" data-ai-pref-del="' + esc(k) + '">删除</button>'
      + '</span></div>';
  }).join("") : '<div class="foot-note">尚无显式偏好。也可以在对话里说「记住：回答先给结论」。</div>';
}
function fillAiGovernanceProjects(){
  [["meAiGrantProject", "所有可写项目"], ["meAiTriggerProject", "当前空间"]].forEach(function(pair){
    var el = $(pair[0]);
    if(!el) return;
    var current = el.value;
    el.innerHTML = '<option value="">' + esc(pair[1]) + '</option>' + aiGovernanceProjects.map(function(p){
      return '<option value="' + esc(p.id) + '">' + esc(p.name || p.id) + '</option>';
    }).join("");
    el.value = current;
  });
}
function loadAiDomains(){
  var box = $("meAiDomainList");
  if(!box) return;
  box.innerHTML = '<div class="foot-note">加载中…</div>';
  API.get("/api/ai/assistant/governance/domains").then(function(d){
    aiDomains = d || { domains: [] };
    renderAiDomains();
  }).catch(function(ex){
    aiDomains = null;
    box.innerHTML = '<div class="foot-note">能力域加载失败：' + esc(ex.message || "未知错误") + '</div>';
  });
}
function renderAiDomains(){
  var box = $("meAiDomainList");
  if(!box || !aiDomains) return;
  var canManage = !!aiDomains.canManage;
  var rows = aiDomains.domains || [];
  box.innerHTML = rows.length ? rows.map(function(r){
    var enabled = r.enabled !== false, suggest = r.tier === "suggest";
    return '<div class="ai-domain-row' + (enabled ? '' : ' is-off') + '" data-domain-row="' + esc(r.domain) + '">' +
      '<div class="ai-domain-main"><b>' + esc(r.name) +
        ' <span class="ai-domain-count">' + (r.capabilityCount || 0) + ' 项能力</span></b>' +
        '<small>' + esc(r.description || "") + '</small></div>' +
      '<label class="ai-domain-switch"><input type="checkbox" data-domain-switch="' + esc(r.domain) + '"' +
        (enabled ? ' checked' : '') + (canManage ? '' : ' disabled') + ' /> 开启</label>' +
      '<div class="ai-domain-tiers" role="group" aria-label="授权档位">' +
        '<button type="button" data-domain-tier="suggest" aria-pressed="' + suggest + '"' +
          (canManage ? '' : ' disabled') + '>只建议</button>' +
        '<button type="button" data-domain-tier="confirm" aria-pressed="' + (!suggest) + '"' +
          (canManage ? '' : ' disabled') + '>确认执行</button>' +
      '</div></div>';
  }).join("") : '<div class="foot-note">暂无能力域。</div>';
  var saveBtn = $("meAiDomainSave");
  if(saveBtn) saveBtn.disabled = !canManage;
  var note = $("meAiDomainNote");
  if(note){
    note.textContent = canManage ? "按能力域统一生效；只建议档位不会直接写入。"
      : "只有空间主或管理员可以调整能力域。";
    note.className = "foot-note";
  }
}
function findAiDomain(id){
  var list = (aiDomains && aiDomains.domains) || [];
  for(var i = 0; i < list.length; i++){ if(list[i].domain === id) return list[i]; }
  return null;
}
function saveAiDomains(){
  if(!aiDomains || !aiDomains.canManage) return;
  var btn = $("meAiDomainSave");
  var payload = (aiDomains.domains || []).map(function(r){
    return { domain: r.domain, enabled: r.enabled !== false, tier: r.tier === "suggest" ? "suggest" : "confirm" };
  });
  if(!payload.length) return;
  btn.disabled = true;
  API.post("/api/ai/assistant/governance/domains", { domains: payload }).then(function(d){
    btn.disabled = false;
    aiDomains = d || aiDomains;
    renderAiDomains();
    aiGovernanceMessage("能力域设置已保存");
  }).catch(function(ex){
    btn.disabled = false;
    aiGovernanceMessage(ex.message || "保存能力域失败", true);
    var note = $("meAiDomainNote");
    if(note){ note.textContent = ex.message || "保存能力域失败"; note.className = "foot-note is-error"; }
  });
}
function saveAiPolicy(){
  if(!aiGovernance || !aiGovernance.canManagePolicy) return;
  var btn = $("meAiPolicySave");
  var calls = Number($("meAiCallBudget").value), tokens = Number($("meAiTokenBudget").value);
  if(!isFinite(calls) || !isFinite(tokens) || calls < 0 || tokens < 0){
    aiGovernanceMessage("预算必须是非负数", true); return;
  }
  btn.disabled = true;
  API.post("/api/ai/assistant/governance/policy", {
    killSwitch: $("meAiKillSwitch").checked,
    dailyCallBudget: Math.floor(calls), dailyTokenBudget: Math.floor(tokens)
  }).then(function(){
    btn.disabled = false;
    aiGovernanceMessage("空间策略已保存");
    loadAiGovernance();
  }).catch(function(ex){
    btn.disabled = false;
    aiGovernanceMessage(ex.message || "保存失败", true);
  });
}
function saveAiGrant(){
  var action = $("meAiGrantAction").value, projectId = $("meAiGrantProject").value;
  var mode = $("meAiGrantMode").value, btn = $("meAiGrantSave");
  function save(){
    btn.disabled = true;
    API.post("/api/ai/assistant/governance/grants", { action: action, projectId: projectId, mode: mode }).then(function(){
      btn.disabled = false;
      aiGovernanceMessage(mode === "auto" ? "已明确开启 auto 授权" : "已改为每次确认");
      loadAiGovernance();
    }).catch(function(ex){
      btn.disabled = false;
      aiGovernanceMessage(ex.message || "保存授权失败", true);
    });
  }
  if(mode === "auto"){
    UI.showConfirm({
      title: "开启自动执行",
      msg: "auto 授权允许后台队列、定时和事件触发在无人确认时执行「" + esc(AI_GRANT_ACTIONS[action] || action) +
        "」。请确认你信任该动作在当前项目范围内的自动执行。",
      okText: "明确允许 auto", danger: false
    }).then(function(ok){ if(ok) save(); });
  }else save();
}
function saveAiPreference(){
  var key = $("meAiPreferenceKey").value.trim(), value = $("meAiPreferenceValue").value.trim();
  if(!key){ aiGovernanceMessage("请填写偏好键", true); return; }
  var btn = $("meAiPreferenceSave");
  btn.disabled = true;
  API.post("/api/ai/assistant/governance/preferences", { key: key, value: value }).then(function(){
    btn.disabled = false;
    $("meAiPreferenceKey").value = "";
    $("meAiPreferenceValue").value = "";
    aiGovernanceMessage("偏好已保存");
    loadAiGovernance();
  }).catch(function(ex){
    btn.disabled = false;
    aiGovernanceMessage(ex.message || "保存偏好失败", true);
  });
}
function editAiPreference(key){
  var prefs = (aiGovernance && aiGovernance.preferences) || {};
  $("meAiPreferenceKey").value = key;
  $("meAiPreferenceValue").value = prefs[key] || "";
  aiGovernanceMessage("已填入偏好，修改后保存即可覆盖");
  try{ $("meAiPreferenceValue").focus(); }catch(e){ /* noop */ }
}
function deleteAiPreference(key){
  UI.showConfirm({
    title: "删除偏好",
    msg: "删除后，助手不会再按「" + esc(key) + "」这条偏好回答。",
    okText: "删除偏好"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/ai/assistant/governance/preferences?key=" + encodeURIComponent(key)).then(function(){
      aiGovernanceMessage("偏好已删除");
      loadAiGovernance();
    }).catch(function(ex){
      aiGovernanceMessage(ex.message || "删除偏好失败", true);
    });
  });
}
function loadAiTriggers(){
  var box = $("meAiTriggerList");
  if(!box) return;
  box.innerHTML = '<div class="foot-note">加载中…</div>';
  API.getAllPages("/api/ai/assistant/triggers").then(function(list){
    renderAiTriggers(list || []);
  }).catch(function(ex){
    box.innerHTML = '<div class="foot-note">触发器加载失败：' + esc(ex.message || "未知错误") + '</div>';
  });
}
function renderAiTriggers(list){
  var box = $("meAiTriggerList");
  if(!box) return;
  var eventLabels = {
    "demand.changed": "需求变更",
    "task.changed": "工作项变更",
    "version.published": "版本发布",
    "test.failed": "用例执行失败",
    "task.overdue": "工作项逾期",
    "task.blocked": "工作项被阻塞",
    "demand.review_stale": "需求评审停留",
    "defect.density_up": "缺陷密度上升",
    "version.readiness_changed": "版本就绪变化"
  };
  box.innerHTML = list.length ? list.map(function(t){
    var rule = t.triggerType === "schedule" ? (t.scheduleCron || "—") :
      (eventLabels[t.eventType] || t.eventType || "工作项变更");
    var project = aiGovernanceProjects.filter(function(p){ return p.id === t.projectId; })[0];
    return '<div class="ai-governance-row ai-trigger-row"><div><b>' + esc(t.name || "未命名触发器") + '</b>' +
      '<small>' + esc(rule) + (t.projectId ? " · " + esc(project ? project.name : t.projectId) : " · 当前空间") + '</small>' +
      (t.lastResult ? '<small class="is-error">' + esc(t.lastResult) + '</small>' : "") + '</div>' +
      '<em class="' + (t.enabled ? "is-auto" : "") + '">' + (t.enabled ? "启用" : "停用") + '</em>' +
      '<button class="btn ghost sm" type="button" data-ai-trigger-toggle="' + esc(t.id) + '">' + (t.enabled ? "停用" : "启用") + '</button>' +
      '<button class="btn ghost sm" type="button" data-ai-trigger-delete="' + esc(t.id) + '">删除</button></div>';
  }).join("") : '<div class="foot-note">还没有个人触发器。</div>';
}
function syncAiTriggerFields(){
  var schedule = $("meAiTriggerType").value === "schedule";
  if($("meAiTriggerScheduleField")) $("meAiTriggerScheduleField").hidden = !schedule;
  if($("meAiTriggerEventField")) $("meAiTriggerEventField").hidden = schedule;
}
function createAiTrigger(){
  var name = $("meAiTriggerName").value.trim(), prompt = $("meAiTriggerPrompt").value.trim();
  var type = $("meAiTriggerType").value;
  if(!name || !prompt){ aiGovernanceMessage("请填写触发器名称和提示词", true); return; }
  if(type === "schedule" && !$("meAiTriggerCron").value.trim()){
    aiGovernanceMessage("请填写五段 Cron 表达式", true); return;
  }
  var derivedEvents = ["task.overdue", "task.blocked", "demand.review_stale", "defect.density_up", "version.readiness_changed"];
  if(type === "event" && derivedEvents.indexOf($("meAiTriggerEvent").value) >= 0 && !$("meAiTriggerProject").value){
    aiGovernanceMessage("派生事件触发器需要先选择项目", true); return;
  }
  var btn = $("meAiTriggerCreate");
  btn.disabled = true;
  API.post("/api/ai/assistant/triggers", {
    name: name, triggerType: type,
    scheduleCron: type === "schedule" ? $("meAiTriggerCron").value.trim() : null,
    eventType: type === "event" ? $("meAiTriggerEvent").value : null,
    prompt: prompt, projectId: $("meAiTriggerProject").value,
    enabled: $("meAiTriggerEnabled").checked
  }).then(function(){
    btn.disabled = false;
    $("meAiTriggerName").value = "";
    $("meAiTriggerCron").value = "";
    $("meAiTriggerPrompt").value = "";
    aiGovernanceMessage("触发器已创建");
    loadAiTriggers();
  }).catch(function(ex){
    btn.disabled = false;
    aiGovernanceMessage(ex.message || "创建触发器失败", true);
  });
}
function setAiTriggerEnabled(id, enabled){
  var target = null;
  API.getAllPages("/api/ai/assistant/triggers").then(function(list){
    (list || []).forEach(function(t){ if(t.id === id) target = t; });
    if(!target) throw new Error("触发器不存在");
    target.enabled = enabled;
    return API.post("/api/ai/assistant/triggers", {
      id: target.id, name: target.name, triggerType: target.triggerType,
      scheduleCron: target.scheduleCron, eventType: target.eventType, prompt: target.prompt,
      projectId: target.projectId, enabled: enabled
    });
  }).then(function(){
    aiGovernanceMessage(enabled ? "触发器已启用" : "触发器已停用");
    loadAiTriggers();
  }).catch(function(ex){ aiGovernanceMessage(ex.message || "操作失败", true); });
}
if($("meAiPolicySave")) $("meAiPolicySave").addEventListener("click", saveAiPolicy);
if($("meAiGrantSave")) $("meAiGrantSave").addEventListener("click", saveAiGrant);
if($("meAiPreferenceSave")) $("meAiPreferenceSave").addEventListener("click", saveAiPreference);
if($("meAiPreferenceList")) $("meAiPreferenceList").addEventListener("click", function(e){
  var edit = e.target.closest("[data-ai-pref-edit]");
  if(edit){ editAiPreference(edit.getAttribute("data-ai-pref-edit")); return; }
  var del = e.target.closest("[data-ai-pref-del]");
  if(del) deleteAiPreference(del.getAttribute("data-ai-pref-del"));
});
if($("meAiDomainSave")) $("meAiDomainSave").addEventListener("click", saveAiDomains);
if($("meAiDomainList")) $("meAiDomainList").addEventListener("change", function(e){
  var sw = e.target.closest("[data-domain-switch]");
  if(!sw || !aiDomains) return;
  var row = findAiDomain(sw.dataset.domainSwitch);
  if(!row) return;
  row.enabled = sw.checked;
  var el = sw.closest(".ai-domain-row");
  if(el) el.classList.toggle("is-off", !sw.checked);
});
if($("meAiDomainList")) $("meAiDomainList").addEventListener("click", function(e){
  var btn = e.target.closest("[data-domain-tier]");
  if(!btn || !aiDomains) return;
  var wrap = btn.closest("[data-domain-row]");
  var row = wrap ? findAiDomain(wrap.dataset.domainRow) : null;
  if(!row) return;
  row.tier = btn.dataset.domainTier;
  wrap.querySelectorAll("[data-domain-tier]").forEach(function(b){
    b.setAttribute("aria-pressed", String(b === btn));
  });
});
if($("meAiTriggerCreate")) $("meAiTriggerCreate").addEventListener("click", createAiTrigger);
if($("meAiTriggerType")) $("meAiTriggerType").addEventListener("change", syncAiTriggerFields);
if($("meAiTriggerList")) $("meAiTriggerList").addEventListener("click", function(e){
  var toggle = e.target.closest("[data-ai-trigger-toggle]");
  if(toggle){ setAiTriggerEnabled(toggle.dataset.aiTriggerToggle, toggle.textContent === "启用"); return; }
  var del = e.target.closest("[data-ai-trigger-delete]");
  if(!del) return;
  var id = del.dataset.aiTriggerDelete;
  UI.showConfirm({ title: "删除触发器", msg: "删除后不再定时或响应事件触发，已有执行记录不受影响。", okText: "删除" }).then(function(ok){
    if(!ok) return;
    API.post("/api/ai/assistant/triggers/" + encodeURIComponent(id) + "/delete", {}).then(function(){
      aiGovernanceMessage("触发器已删除");
      loadAiTriggers();
    }).catch(function(ex){ aiGovernanceMessage(ex.message || "删除失败", true); });
  });
});
$("mePwdSave") && $("mePwdSave").addEventListener("click", function(){
  var oldPwd = $("meOldPwd").value;
  var newPwd = $("meNewPwd").value;
  var again = $("meAgainPwd").value;
  var fNew = $("fMeNewPwd"), fAgain = $("fMeAgainPwd");
  var bad = false;
  if(!oldPwd){ toast("请填写当前密码", "warn"); return; }
  if(newPwd.length < 6){ fNew.classList.add("invalid"); bad = true; } else fNew.classList.remove("invalid");
  if(newPwd !== again){ fAgain.classList.add("invalid"); bad = true; } else fAgain.classList.remove("invalid");
  if(bad) return;
  var btn = $("mePwdSave");
  btn.disabled = true;
  API.post("/api/auth/password", { oldPassword: oldPwd, newPassword: newPwd }).then(function(){
    btn.disabled = false;
    ["meOldPwd","meNewPwd","meAgainPwd"].forEach(function(id){ var el = $(id); if(el) el.value = ""; });
    toast("密码已修改，其他设备上的登录已失效，当前设备保持登录", "fs");
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "修改失败", "bad");
  });
});
$("btnLogout").addEventListener("click", function(){
  UI.showConfirm({ title:"退出登录", msg:"确定退出当前账号？", okText:"退出", danger:false }).then(function(ok){
    if(!ok) return;
    API.post("/api/auth/logout", {}).then(function(){
      window.location.href = API.loginUrl;
    }).catch(function(){ window.location.href = API.loginUrl; });
  });
});

/* 手机端「我的」页承接桌面侧栏的入口：切换空间 / 设置 / 主题 / 帮助 / 退出 */
function openSpacePicker(anchor){
  var el = document.createElement("div");
  el.className = "menu ws-menu-pop";
  el.innerHTML = (rt.allWorkspaces || []).map(function(ws){
    var on = rt.currentWs && ws.id === rt.currentWs.id;
    return '<button class="menu-item" type="button" data-mob-ws="' + esc(ws.id) + '">' +
      (on ? '<span class="ws-check">✓</span>' : '') + esc(ws.name || ws.id) + '</button>';
  }).join("");
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-mob-ws]");
    if(!b) return;
    UI.closeAllPops();
    if(rt.currentWs && b.dataset.mobWs === rt.currentWs.id) return;
    var target = null;
    (rt.allWorkspaces || []).forEach(function(ws){ if(ws.id === b.dataset.mobWs) target = ws; });
    UI.showConfirm({
      title: "切换空间",
      msg: "切换到「" + esc(target ? (target.name || target.id) : b.dataset.mobWs) +
        "」会重新加载页面。空间专属的项目、分类、负责人条件会清空，「我的工作」的当前页签会保留；未保存的改动不会保留。",
      okText: "切换",
      cancelText: "取消"
    }).then(function(ok){
      if(!ok) return;
      saveWorkspaceHandoff(b.dataset.mobWs);
      API.post("/api/workspaces/" + encodeURIComponent(b.dataset.mobWs) + "/select", {}).then(function(){
        window.location.reload();
      }).catch(function(ex){
        clearWorkspaceHandoff();
        toast(ex.message || "切换空间失败", "bad");
      });
    });
  });
  UI.openPop(el, anchor, {align:"left", onClose: function(){ el.remove(); }});
}
/* 快捷入口与页底危险区（MOB-3）共用一套动作：挂在整页上，退出登录挪位置也不用再绑 */
var meView = $("view-profile");
if(meView){
  meView.addEventListener("click", function(e){
    var b = e.target.closest("[data-mob-me]");
    if(!b) return;
    var act = b.dataset.mobMe;
    if(act === "space"){ openSpacePicker(b); return; }
    if(act === "settings"){ showView("settings"); return; }
    if(act === "theme"){ var t = $("btnTheme"); if(t) t.click(); return; }
    if(act === "help"){
      /* 快捷键帮助由懒加载的 settings 模块提供，不能依赖尚未绑定的隐藏按钮 */
      loadView("settings").then(function(m){ m.openHelp(); });
      return;
    }
    if(act === "manual"){ window.open("help.html", "_blank", "noopener"); return; }
    if(act === "logout"){ var l = $("btnLogout"); if(l) l.click(); }
  });
}

export { enterProfileView, flushMeReady };
