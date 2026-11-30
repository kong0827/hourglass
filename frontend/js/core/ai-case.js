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
import { $ } from "./dom.js";
import { UI, esc, toast } from "./ui.js";
import { PRIORITIES, priName } from "../lib/format.js";

var drafts = [];
var ctx = null;
var applying = false;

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
    + "标题可直接改，优先级和分类也能调；没勾的不会创建。";
  if(d.truncated) msg += " 来源共 " + (d.sourceChars || 0) + " 字，AI 只读取了前 12000 字。";
  $("rdAiCaseMsg").textContent = msg;
  $("rdAiCaseList").innerHTML = drafts.map(function(c, i){
    var steps = c.steps || [];
    return '<div class="ai-item on" data-i="' + i + '">' +
      '<input type="checkbox" checked data-pick="' + i + '" aria-label="选择用例">' +
      '<div class="ai-main">' +
        '<input class="ai-title" type="text" maxlength="100" value="' + esc(c.title) + '" data-title="' + i + '" aria-label="用例标题">' +
        '<div class="ai-meta">' +
          '<select class="ai-case-pri" data-pri="' + i + '" aria-label="优先级">' + priOptions(c.priority) + '</select>' +
          '<input class="ai-case-module" type="text" maxlength="50" value="' + esc(c.module || "") + '" data-module="' + i + '" placeholder="分类名称" aria-label="分类名称">' +
          (c.precondition ? '<span>前置：' + esc(cut(c.precondition, 36)) + '</span>' : "") +
          (c.reason ? '<span class="ai-reason">' + esc(c.reason) + '</span>' : "") +
        '</div>' +
        (steps.length
          ? '<details class="ai-case-steps"><summary>' + steps.length + ' 个步骤（点击核对）</summary><ol>'
            + steps.map(function(s){
              return '<li><div class="act">' + esc(s.action) + '</div>'
                + (s.expected ? '<div class="exp">预期：' + esc(s.expected) + '</div>' : "") + '</li>';
            }).join("") + '</ol></details>'
          : '<div class="ai-reason">这条没有步骤，建议取消勾选后手动补充</div>') +
      '</div>' +
    '</div>';
  }).join("");
  $("rdAiCaseUsage").textContent = aiUsageText(d.usage);
  $("dlgRdAiCaseOk").disabled = false;
  $("dlgRdAiCaseOk").textContent = "新建选中用例";
}

function cut(s, max){
  var t = String(s || "");
  return t.length > max ? t.slice(0, max) + "…" : t;
}

function collectDrafts(){
  var nodes = document.querySelectorAll("#rdAiCaseList .ai-item");
  var picked = [];
  for(var i = 0; i < nodes.length; i++){
    var cb = nodes[i].querySelector("input[type=checkbox]");
    if(!cb || !cb.checked) continue;
    var idx = Number(nodes[i].dataset.i);
    var src = drafts[idx] || {};
    var titleEl = nodes[i].querySelector(".ai-title");
    var title = (titleEl ? titleEl.value : src.title || "").trim();
    if(!title) continue;
    var priEl = nodes[i].querySelector("[data-pri]");
    var modEl = nodes[i].querySelector("[data-module]");
    picked.push({
      title: title,
      precondition: src.precondition || "",
      module: modEl ? modEl.value.trim() : (src.module || ""),
      priority: priEl ? priEl.value : (src.priority || "P2"),
      steps: src.steps || [],
      reason: src.reason || ""
    });
  }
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
  API.post("/api/ai/testcases/apply", {
    reqId: ctx.reqId,
    demandId: null,
    cases: picked
  }).then(function(r){
    applying = false;
    UI.closeModal($("dlgRdAiCase"));
    var msg = "已创建 " + r.created + " 条用例";
    if(r.skipped) msg += "，跳过 " + r.skipped + " 条同名";
    msg += aiApplyFailText(r.failed, "条");
    toast(msg, r.failed && r.failed.length ? "warn" : "fs");
    if(ctx.onApplied) ctx.onApplied(r);
    ctx = null;
    drafts = [];
  }).catch(function(ex){
    applying = false;
    btn.disabled = false;
    btn.textContent = "新建选中用例";
    toast(ex && ex.message ? ex.message : "新建失败", "bad");
  });
}

if($("dlgRdAiCase")){
  $("dlgRdAiCaseOk").addEventListener("click", applyDrafts);
  $("dlgRdAiCaseCancel").addEventListener("click", function(){ UI.closeModal($("dlgRdAiCase")); });
  $("dlgRdAiCaseX").addEventListener("click", function(){ UI.closeModal($("dlgRdAiCase")); });
  $("rdAiCaseList").addEventListener("change", function(e){
    var cb = e.target;
    if(!cb || cb.type !== "checkbox") return;
    var item = cb.closest(".ai-item");
    if(item) item.classList.toggle("on", cb.checked);
  });
}
