/* core/task-batch-ai · 列表多选后「用一句话调整」：只出预览，确认后逐条写入 */

import { API } from "./api.js";
import { isAssistantEnabled } from "./assistant.js";
import { UI, esc, toast } from "./ui.js";

var MAX_BATCH = 20;

export function openBatchAiDialog(ids, onApplied){
  var taskIds = (ids || []).slice();
  if(!taskIds.length) return;
  if(!isAssistantEnabled()){ toast("AI 助手已在个人设置中关闭", "warn"); return; }
  if(taskIds.length > MAX_BATCH){ toast("单次最多调整 " + MAX_BATCH + " 项，请减少选择", "warn"); return; }

  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };

  var state = { requestId: null, preview: null, command: "" };

  function head(title){
    return '<div class="panel-head"><h3>' + title + '</h3>'
      + '<button class="icon-btn sm" type="button" data-ai-batch-x aria-label="关闭">' + closeIcon() + '</button></div>';
  }
  function closeIcon(){
    return '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  }
  function shell(inner){
    layer.innerHTML = '<div class="sheet md ai-batch-sheet"><div class="sheet-body">'
      + '<div class="panel">' + inner + '</div></div></div>';
  }

  function renderInput(){
    shell(head('用一句话调整 ' + taskIds.length + ' 项')
      + '<div class="stack">'
      + '<label class="field"><span>想统一怎么调整？</span>'
      + '<textarea class="input" id="aiBatchCmd" rows="3" maxlength="300" '
      + 'placeholder="例如：都交给李四，优先级 P1，12 月 10 日前完成，关联「对账中心」">'
      + esc(state.command) + '</textarea></label>'
      + '<p class="foot-note">AI 只生成预览，确认后才写入；可改负责人、优先级、截止日和关联需求，关联需求须与各工作项同项目。</p>'
      + '<div class="row row-gap">'
      + '<button class="btn primary" type="button" data-ai-batch-parse>解析预览</button>'
      + '<button class="btn" type="button" data-ai-batch-x>取消</button>'
      + '</div></div>');
  }

  function warningHTML(list){
    if(!list || !list.length) return "";
    return '<ul class="ai-batch-warns">' + list.map(function(w){
      return '<li>' + esc(w) + '</li>';
    }).join("") + '</ul>';
  }

  function chipsHTML(changes){
    return (changes || []).map(function(c){
      return '<span class="ai-batch-chip"><b>' + esc(c.label) + '</b>'
        + '<span class="from">' + esc(c.before) + '</span><i>→</i>'
        + '<span class="to">' + esc(c.after) + '</span></span>';
    }).join("");
  }

  function renderPreview(data){
    state.requestId = data.requestId;
    state.preview = data;
    var rows = (data.items || []).map(function(it){
      var meta = [it.projectName, it.columnName].filter(Boolean).join(" · ");
      var title = (it.itemNo ? "#" + it.itemNo + " " : "") + (it.title || it.taskId);
      return '<label class="ai-batch-row' + (it.applicable ? "" : " off") + '">'
        + '<input type="checkbox" data-ai-batch-row="' + esc(it.taskId) + '"'
        + (it.applicable ? " checked" : " disabled") + '>'
        + '<span class="ai-batch-main">'
        + '<span class="ai-batch-title">' + esc(title) + '</span>'
        + (meta ? '<span class="ai-batch-meta">' + esc(meta) + '</span>' : "")
        + (it.changes && it.changes.length ? '<span class="ai-batch-chips">' + chipsHTML(it.changes) + '</span>' : "")
        + (it.reason ? '<span class="ai-batch-reason">' + esc(it.reason) + '</span>' : "")
        + '</span></label>';
    }).join("");
    shell(head('调整预览 · ' + taskIds.length + ' 项')
      + '<div class="stack">'
      + (data.answer ? '<p class="ai-batch-answer">' + esc(data.answer) + '</p>' : "")
      + warningHTML(data.warnings)
      + '<div class="ai-batch-list">' + rows + '</div>'
      + '<p class="foot-note">逐条可取消；单项失败不影响其他，失败原因会逐条列出。</p>'
      + '<div class="row row-gap">'
      + '<button class="btn primary" type="button" data-ai-batch-apply></button>'
      + '<button class="btn" type="button" data-ai-batch-back>返回修改</button>'
      + '<button class="btn ghost" type="button" data-ai-batch-x>取消</button>'
      + '</div></div>');
    syncApplyCount();
  }

  function checkedIds(){
    return Array.prototype.map.call(
      layer.querySelectorAll("[data-ai-batch-row]:checked"),
      function(cb){ return cb.dataset.aiBatchRow; });
  }

  function syncApplyCount(){
    var btn = layer.querySelector("[data-ai-batch-apply]");
    if(!btn) return;
    var n = checkedIds().length;
    btn.textContent = "应用 " + n + " 项变更";
    btn.disabled = n === 0;
  }

  function renderResult(res){
    var failed = res.failed || [];
    shell(head('调整结果')
      + '<div class="stack">'
      + '<p class="ai-batch-answer">' + esc(res.message || ("已更新 " + (res.updated || 0) + " 个工作项")) + '</p>'
      + (failed.length
        ? '<ul class="ai-batch-fails">' + failed.map(function(f){
            return '<li><span>' + esc(f.title || f.taskId) + '</span><em>' + esc(f.reason || "未更新") + '</em></li>';
          }).join("") + '</ul>'
        : "")
      + '<div class="row row-gap"><button class="btn primary" type="button" data-ai-batch-done>完成</button></div>'
      + '</div>');
    layer.__batchUpdated = res.updated || 0;
  }

  function parse(){
    var box = layer.querySelector("#aiBatchCmd");
    var command = (box.value || "").trim();
    if(!command){ toast("请先描述要调整的内容", "warn"); box.focus(); return; }
    state.command = command;
    var btn = layer.querySelector("[data-ai-batch-parse]");
    btn.disabled = true;
    btn.textContent = "解析中…";
    API.post("/api/ai/tasks/batch/preview", { taskIds: taskIds, command: command })
      .then(function(data){ renderPreview(data || {}); })
      .catch(function(ex){
        toast((ex && ex.message) || "解析失败，请重试", "bad");
        btn.disabled = false;
        btn.textContent = "解析预览";
      });
  }

  function apply(){
    var ids = checkedIds();
    if(!ids.length) return;
    var btn = layer.querySelector("[data-ai-batch-apply]");
    btn.disabled = true;
    btn.textContent = "应用中…";
    API.post("/api/ai/tasks/batch/confirm", { requestId: state.requestId, taskIds: ids })
      .then(function(res){ renderResult(res || {}); })
      .catch(function(ex){
        toast((ex && ex.message) || "应用失败，请重试", "bad");
        btn.disabled = false;
        syncApplyCount();
      });
  }

  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-ai-batch-x]")){ UI.closeModal(layer); return; }
    if(e.target.closest("[data-ai-batch-parse]")){ parse(); return; }
    if(e.target.closest("[data-ai-batch-apply]")){ apply(); return; }
    if(e.target.closest("[data-ai-batch-back]")){ renderInput(); return; }
    if(e.target.closest("[data-ai-batch-done]")){
      var updated = layer.__batchUpdated || 0;
      UI.closeModal(layer);
      if(updated > 0 && typeof onApplied === "function") onApplied();
      return;
    }
  });
  layer.addEventListener("change", function(e){
    if(e.target.closest("[data-ai-batch-row]")){
      var row = e.target.closest(".ai-batch-row");
      if(row) row.classList.toggle("off", !e.target.checked);
      syncApplyCount();
    }
  });
  layer.addEventListener("keydown", function(e){
    if((e.metaKey || e.ctrlKey) && e.key === "Enter"){
      e.preventDefault();
      if(layer.querySelector("[data-ai-batch-parse]")) parse();
      else if(layer.querySelector("[data-ai-batch-apply]")) apply();
    }
  });

  renderInput();
  UI.openModal(layer, "#aiBatchCmd");
}
