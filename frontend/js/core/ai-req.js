/* core/ai-req.js · AI 结果区的「补充要求」：只调整本次生成的整理方式与详略，不落库
 *
 * 与评论总结同款交互：输入要求 → Enter 或点「重新生成」；留空即原样重跑。
 * 样式复用 views-req-docs.css 里的 .cmtai-req*（评论总结同源），各 AI 结果区保持一致。
 */
import { esc } from "./ui.js";

var AI_REQ_MAX = 200;
var AI_REQ_CHIPS = ["结论更短，只留关键决定", "补上遗漏的结论", "更侧重风险与阻塞", "按负责人分组"];

/* 与后端 AiInstructions 一致：压成单行、截断 200 字；空串表示原样重跑 */
function cleanAiReq(raw){
  var s = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
  return s.length > AI_REQ_MAX ? Array.from(s).slice(0, AI_REQ_MAX).join("").trim() : s;
}

function aiReqBoxHTML(value, opts){
  opts = opts || {};
  var chips = opts.chips || AI_REQ_CHIPS;
  var chipHTML = chips.map(function(t, i){
    var on = String(value || "").indexOf(t) >= 0;
    return '<button type="button" class="chip' + (on ? " on" : "") + '" data-ai-req-chip="' + i + '">'
      + esc(t) + '</button>';
  }).join("");
  return '<div class="cmtai-reqbox ai-reqbox">'
    + (opts.title ? '<div class="ttl">' + esc(opts.title) + '</div>' : "")
    + '<textarea class="cmtai-req-input" maxlength="' + AI_REQ_MAX + '" rows="2" placeholder="'
      + esc(opts.placeholder || "例如：结论更短，只保留关键决定；按负责人分组") + '">' + esc(value || "") + '</textarea>'
    + '<div class="cmtai-req-chips">' + chipHTML + '</div>'
    + '<div class="cmtai-req-acts"><span class="hint">' + esc(opts.hint || "留空直接重跑 · Enter 提交") + '</span>'
      + '<button type="button" class="go" data-ai-req-go="1">' + esc(opts.goLabel || "重新生成") + '</button>'
    + '</div></div>';
}

function aiReqInput(root){
  return root ? root.querySelector(".cmtai-req-input") : null;
}

function aiReqValue(root){
  var input = aiReqInput(root);
  return cleanAiReq(input ? input.value : "");
}

function aiReqSyncChips(root){
  var input = aiReqInput(root);
  if(!input) return;
  var val = input.value;
  Array.prototype.forEach.call(root.querySelectorAll("[data-ai-req-chip]"), function(btn){
    var t = String(btn.textContent || "").trim();
    btn.classList.toggle("on", !!t && val.indexOf(t) >= 0);
  });
}

function aiReqToggleChip(root, btn){
  var input = aiReqInput(root);
  if(!input) return;
  var text = String(btn.textContent || "").trim();
  if(!text) return;
  var cur = cleanAiReq(input.value);
  if(cur.indexOf(text) >= 0){
    cur = cur.replace(text, "").replace(/；+/g, "；").replace(/^[；\s]+|[；\s]+$/g, "");
  }else{
    cur = cleanAiReq(cur ? cur + "；" + text : text);
  }
  input.value = cur;
  aiReqSyncChips(root);
  try{ input.focus(); }catch(e){ /* 不可聚焦时忽略 */ }
}

/* 绑定一次即可：输入、快捷项、Enter、重新生成按钮都走同一个 onSubmit(value)。
   事件挂在容器上而不是输入框上，容器重新渲染内容后仍然生效。 */
function bindAiReq(root, onSubmit){
  if(!root || root.__aiReqBound) return;
  root.__aiReqBound = true;
  root.addEventListener("input", function(e){
    if(e.target.closest && e.target.closest(".cmtai-req-input")) aiReqSyncChips(root);
  });
  root.addEventListener("keydown", function(e){
    if(!e.target.closest || !e.target.closest(".cmtai-req-input")) return;
    if(e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    e.stopPropagation();
    onSubmit(aiReqValue(root));
  });
  root.addEventListener("click", function(e){
    var chip = e.target.closest("[data-ai-req-chip]");
    if(chip){ e.preventDefault(); aiReqToggleChip(root, chip); return; }
    if(e.target.closest("[data-ai-req-go]")){
      e.preventDefault();
      onSubmit(aiReqValue(root));
    }
  });
}

/* 结果区未填要求时也要能取到上一次的要求（重跑沿用），这里只做值透传 */
function aiReqPayload(root){
  var v = aiReqValue(root);
  return v ? { instruction: v } : {};
}

export { AI_REQ_MAX, AI_REQ_CHIPS, cleanAiReq, aiReqBoxHTML, aiReqValue, aiReqPayload, bindAiReq };
