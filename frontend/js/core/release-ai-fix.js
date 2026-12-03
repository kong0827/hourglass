/* core/release-ai-fix.js · 发布表单「AI 修正」确认层
 *
 * 边界（改之前先读）：
 *   1. AI 只在页面本地改表单：不提交、不保存发布记录；用户勾选后仍要自己点保存；
 *   2. 服务端已把可选字段收窄成枚举 / 候选 ID / 候选目标键 / 候选制品，这里只负责展示与回填；
 *   3. 不碰发生时间、执行人、失败原因、偏差理由与工作项勾选——它们不是可自动推断的事实；
 *   4. 入口按钮必须自己按能力注册表置灰；注册表还没到时先等一次，别把「没加载」当成「不支持」。
 */
import { API } from "./api.js";
import { get as aiCapability, ready as aiReady } from "./ai-actions.js";
import { icon } from "./icons.js";
import { UI, esc, toast } from "./ui.js";

var active = null;
var MAX_LIST = 40;

function blank(v){ return v == null || String(v).trim() === ""; }
function valueText(v){ return blank(v) ? "（空）" : String(v); }

export function openReleaseFix(opts){
  opts = opts || {};
  if(typeof opts.onApply !== "function"){
    toast("缺少写入表单的入口，无法应用修正", "warn");
    return;
  }
  aiReady(function(){
    var cap = aiCapability("release.fix");
    if(!cap){
      toast("后端还没有启用「AI 修正发布表单」，请升级到包含该能力的版本", "warn");
      return;
    }
    if(cap.available === false){
      toast(cap.unavailableReason || "AI 修正当前不可用", "warn");
      return;
    }
    open(opts);
  });
}

function open(opts){
  if(active) UI.closeModal(active);
  var layer = document.createElement("div");
  layer.className = "modal-layer ai-fix-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "AI 修正建议");
  layer.innerHTML = '<div class="sheet md">'
    + '<div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2>AI 修正建议</h2>'
    + '<p class="desc">按当前报错与候选清单给出字段建议；勾选后只写入当前表单，仍需自己保存。</p>'
    + '</div><button class="icon-btn sm" type="button" data-ai-fix-close aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">'
    + '<p class="ai-fix-state" data-ai-fix-state role="status">AI 正在分析报错，通常 5–15 秒…</p>'
    + '<div class="ai-fix-list" data-ai-fix-list></div>'
    + '<p class="ai-fix-note" data-ai-fix-note hidden></p>'
    + '</div>'
    + '<div class="sheet-foot">'
    + '<span class="hint" data-ai-fix-usage>只改选择项与制品；时间、执行人、原因和工作项勾选不会被改动。</span>'
    + '<button class="btn sm ghost" type="button" data-ai-fix-close>取消</button>'
    + '<button class="btn sm primary" type="button" data-ai-fix-apply disabled>确认写入</button>'
    + '</div></div>';
  document.body.appendChild(layer);
  active = layer;
  layer.__uiOnClose = function(){
    var el = layer;
    if(active === el) active = null;
    setTimeout(function(){ el.remove(); }, 220);
  };

  var els = {
    state: layer.querySelector("[data-ai-fix-state]"),
    list: layer.querySelector("[data-ai-fix-list]"),
    note: layer.querySelector("[data-ai-fix-note]"),
    usage: layer.querySelector("[data-ai-fix-usage]"),
    apply: layer.querySelector("[data-ai-fix-apply]")
  };
  var changes = [];

  function close(){ UI.closeModal(layer); }

  function syncApply(){
    var picked = changes.filter(function(ch, i){
      var cb = layer.querySelector('[data-ai-fix-idx="' + i + '"]');
      return cb && cb.checked;
    });
    els.apply.disabled = !picked.length;
    els.apply.textContent = picked.length ? "确认写入（" + picked.length + " 项）" : "确认写入";
  }

  function loading(){
    els.state.hidden = false;
    els.state.className = "ai-fix-state";
    els.state.textContent = "AI 正在分析报错，通常 5–15 秒…";
    els.list.innerHTML = "";
    els.note.hidden = true;
    els.apply.disabled = true;
    els.apply.textContent = "确认写入";
  }

  function render(res){
    changes = Array.isArray(res && res.changes) ? res.changes : [];
    var note = String((res && res.note) || "");
    els.usage.textContent = usageText(res && res.usage);
    if(!changes.length){
      els.state.hidden = false;
      els.state.className = "ai-fix-state is-empty";
      els.state.textContent = note || "没有可安全自动修正的字段，请按报错提示人工调整。";
      els.note.hidden = true;
      els.list.innerHTML = "";
      els.apply.disabled = true;
      els.apply.textContent = "确认写入";
      return;
    }
    els.state.hidden = true;
    els.list.innerHTML = changes.map(rowHTML).join("");
    els.note.hidden = !note;
    els.note.textContent = note;
    syncApply();
    var first = layer.querySelector("[data-ai-fix-idx]");
    if(first){ try{ first.focus({ preventScroll:true }); }catch(e){ /* noop */ } }
  }

  function rowHTML(ch, i){
    var label = blank(ch.label) ? (ch.field || "字段") : ch.label;
    return '<label class="ai-fix-row">'
      + '<input type="checkbox" checked data-ai-fix-idx="' + i + '">'
      + '<span class="ai-fix-main">'
      + '<span class="ai-fix-field">' + esc(label) + '</span>'
      + '<span class="ai-fix-change"><span class="from">' + esc(valueText(ch.fromLabel || ch.from)) + '</span>'
      + '<span class="arrow" aria-hidden="true">→</span>'
      + '<span class="to">' + esc(valueText(ch.toLabel || ch.to)) + '</span></span>'
      + (blank(ch.reason) ? "" : '<span class="ai-fix-reason">' + esc(ch.reason) + '</span>')
      + '</span></label>';
  }

  function fail(ex){
    var msg = (ex && ex.message) || "AI 修正没有完成，请稍后重试";
    els.state.hidden = false;
    els.state.className = "ai-fix-state is-error";
    els.state.innerHTML = esc(msg)
      + ' <button class="btn sm ghost" type="button" data-ai-fix-retry>重新分析</button>';
    els.list.innerHTML = "";
    els.note.hidden = true;
    els.apply.disabled = true;
    els.apply.textContent = "确认写入";
  }

  function request(){
    loading();
    var payload = {
      projectId: opts.projectId,
      mode: opts.mode,
      versionName: opts.versionName || "",
      error: opts.error || "",
      draft: opts.draft || {},
      plans: (opts.plans || []).slice(0, MAX_LIST),
      events: (opts.events || []).slice(0, MAX_LIST),
      members: (opts.members || []).slice(0, MAX_LIST)
    };
    API.post("/api/ai/release-fix", payload).then(function(res){
      if(active !== layer) return;
      render(res);
    }).catch(function(ex){
      if(active !== layer) return;
      fail(ex);
    });
  }

  function apply(){
    var picked = changes.filter(function(ch, i){
      var cb = layer.querySelector('[data-ai-fix-idx="' + i + '"]');
      return cb && cb.checked;
    });
    if(!picked.length) return;
    close();
    try{ opts.onApply(picked); }
    catch(ex){ toast((ex && ex.message) || "写入表单失败，请手动调整", "bad"); }
  }

  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-ai-fix-close]")){ e.preventDefault(); close(); return; }
    if(e.target.closest("[data-ai-fix-retry]")){ e.preventDefault(); request(); return; }
    if(e.target.closest("[data-ai-fix-apply]")){ e.preventDefault(); apply(); }
  });
  layer.addEventListener("change", function(e){
    if(e.target.matches("[data-ai-fix-idx]")) syncApply();
  });

  UI.openModal(layer);
  request();
}

function usageText(u){
  if(!u) return "只改选择项与制品；时间、执行人、原因和工作项勾选不会被改动。";
  var tokens = u.totalTokens || 0;
  var label = u.sourceLabel || "我的额度";
  return tokens + " tokens · " + label + " · 只写入当前表单，不自动保存";
}
