/* core/ai-case.js · 从文档生成测试用例：进度 → 草稿勾选 → 创建
 *
 * 权限与边界（改之前先读）：
 *   1. 只发送文档 ID，正文由服务端按可见范围读取并校验项目归属；
 *   2. 生成结果不落库，用户勾选确认后才创建；
 *   3. 用例归属取文档自身的 reqId，前端不接受任意项目；
 *   4. 服务端仍会去重、限制条数与字段长度，前端只做展示和勾选。
 */
import { API } from "./api.js";
import { AIProgress, aiApplyFailText, aiErrorText, aiUsageText } from "./ai-progress.js";
import { applyCaseDraftsChunked } from "./ai-case-apply.js";
import { mountDraftBoard } from "./ai-draft-board.js";
import { $ } from "./dom.js";
import { UI, esc, toast } from "./ui.js";
import { PRIORITIES, priName } from "../lib/format.js";

var drafts = [];
var ctx = null;
var applying = false;
/* 确认台实例：重新生成/关闭时销毁，避免迟到响应改到新草稿 */
var board = null;

/** 从一篇文档直接生成用例草稿；docType 只用于文案，服务端会重新识别。 */
export function generateFromDoc(opts){
  if(!opts || !opts.docId || !opts.reqId || !$("dlgRdAiCase")) return;
  ctx = {
    docId: opts.docId,
    reqId: opts.reqId,
    docLabel: opts.docLabel || "文档",
    docTitle: opts.docTitle || "",
    reqName: opts.reqName || "",
    onApplied: opts.onApplied
  };
  AIProgress.run({
    title: "AI 生成测试用例",
    desc: "正在读「" + (ctx.docTitle || "当前文档") + "」，拆出可执行的用例和步骤…",
    hint: "通常需要 20–60 秒，可以随时取消",
    errorText: aiErrorText,
    request: function(signal){
      return API.postWithSignal("/api/ai/testcases/generate", {
        source: "doc", sourceId: ctx.docId, maxCases: 8
      }, signal);
    },
    onSuccess: function(d){
      drafts = d.cases || [];
      if(!drafts.length) return;
      renderResult(d);
      UI.openModal($("dlgRdAiCase"));
    }
  });
}

function priOptions(selected){
  var p = String(selected || "P2").toUpperCase();
  return PRIORITIES.map(function(x){
    return '<option value="' + x + '"' + (x === p ? " selected" : "") + '>' + x + ' · ' + esc(priName(x)) + '</option>';
  }).join("");
}

function renderResult(d){
  $("rdAiCaseTitle").textContent = "AI 生成用例 · " + (d.sourceTitle || ctx.docTitle || "");
  var msg = "从「" + ctx.docLabel + "」《" + (d.sourceTitle || ctx.docTitle || "当前文档") + "》生成 "
    + drafts.length + " 条草稿，创建后归属项目「" + (ctx.reqName || "本项目") + "」。"
    + "标题、前置条件、优先级、分类、类型、阶段和步骤都能直接改，也能用一句话让 AI 调整；没勾的不会创建。";
  if(d.truncated) msg += " 来源共 " + (d.sourceChars || 0) + " 字，AI 只读取了前 12000 字。";
  $("rdAiCaseMsg").textContent = msg;
  $("rdAiCaseUsage").textContent = aiUsageText(d.usage);
  if(board){ board.destroy(); board = null; }
  board = mountDraftBoard({
    kind: "case",
    root: $("rdAiCaseList"),
    drafts: drafts,
    context: { sourceTitle: d.sourceTitle || ctx.docTitle || "", sourceLabel: ctx.docLabel, showDemand: false },
    options: {},
    onSelectionChange: syncFoot
  });
  syncFoot(board ? board.selectedCount() : 0);
}
/* 底部按钮跟随勾选数：0 条时禁用，避免提交空草稿 */
function syncFoot(n){
  var btn = $("dlgRdAiCaseOk");
  if(!btn) return;
  var count = Number(n) || 0;
  btn.disabled = count === 0;
  btn.textContent = count ? "新建选中 " + count + " 条用例" : "新建选中用例";
}

function cut(s, max){
  var t = String(s || "");
  return t.length > max ? t.slice(0, max) + "…" : t;
}

function collectDrafts(){
  if(!board) return [];
  var picked = [];
  board.getSelected().forEach(function(it){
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

function applyDrafts(){
  if(applying || !ctx) return;
  var picked = collectDrafts();
  if(!picked.length){ toast("至少选一条要创建的用例", "warn"); return; }
  var btn = $("dlgRdAiCaseOk");
  applying = true;
  btn.disabled = true;
  btn.textContent = "新建中…";
  applyCaseDraftsChunked(ctx.reqId, null, picked, function(done, total){
    btn.textContent = done < total ? "新建中 " + done + "/" + total + "…" : "处理中…";
  }).then(function(r){
    applying = false;
    UI.closeModal($("dlgRdAiCase"));
    if(board){ board.destroy(); board = null; }
    var msg = "已创建 " + r.created + " 条用例";
    if(r.skipped) msg += "，跳过 " + r.skipped + " 条同名";
    msg += aiApplyFailText(r.failed, "条");
    toast(msg, r.failed && r.failed.length ? "warn" : "fs");
    if(ctx && ctx.onApplied) ctx.onApplied(r);
    ctx = null;
    drafts = [];
  }).catch(function(ex){
    applying = false;
    syncFoot(board ? board.selectedCount() : 0);
    if(ex && ex.partial && ex.partial.created > 0){
      toast("已创建 " + ex.partial.created + " 条，后续批次失败：" + ((ex && ex.message) || "请检查网络后重试"), "warn");
      return;
    }
    toast(ex && ex.message ? ex.message : "新建失败", "bad");
  });
}

/* 关闭确认台：连同草稿监听一起销毁，下次打开重新挂载 */
function closeResult(){
  UI.closeModal($("dlgRdAiCase"));
  if(board){ board.destroy(); board = null; }
}

if($("dlgRdAiCase")){
  $("dlgRdAiCaseOk").addEventListener("click", applyDrafts);
  $("dlgRdAiCaseCancel").addEventListener("click", closeResult);
  $("dlgRdAiCaseX").addEventListener("click", closeResult);
}
