/* core/comment-ai.js · 评论 AI 总结（需求抽屉 / 工作项抽屉共用）
 *
 * 复用文档评论总结的卡片样式与只读口径：只总结当前对象可见的评论、不写评论、
 * 不改解决状态；模型编出的评论 id 已在服务端丢弃，这里只负责展示与把建议填进输入框。
 * 入口按能力注册表显示：未配置模型或额度用完时按钮置灰并说明原因。
 */
import { API } from "./api.js";
import { get as aiCapability, ready as aiCapsReady } from "./ai-actions.js";
import { icon } from "./icons.js";
import { esc, toast } from "./ui.js";

function blank(){
  return { summary:null, loading:false, error:"", hidden:false,
    ignored:{}, timer:null, startedAt:0, ctrl:null, target:"" };
}

/* opts:
 *   btn        按钮选择器（在 root 内）
 *   card       卡片插槽选择器（在 root 内）
 *   capId      能力 id，如 demand.comment_summary
 *   target     () => 当前对象 id；变化时自动清空旧总结
 *   url        (id) => 总结接口地址
 *   title      () => 对象标题，用于复制文本
 *   canWrite   () => 是否可写，决定是否给「转工作项」
 *   fillReply  (commentId, text, userName) 把建议填进评论输入框
 *   commentName (commentId) => 评论人显示名
 *   onTask     (commentId, text, owner) 把待办转成工作项（仅带评论 id 的待办）
 *   onRerender 重新渲染评论列表（总结成功 / 忽略建议后）
 */
export function mountCommentAi(root, opts){
  if(!root || !opts) return null;
  var st = blank();

  function target(){
    try{ return opts.target ? String(opts.target() || "") : ""; }catch(e){ return ""; }
  }

  function syncBtn(){
    var btn = root.querySelector(opts.btn);
    if(!btn) return;
    var cap = aiCapability(opts.capId);
    btn.hidden = !cap || !target();
    if(!cap) return;
    var off = cap.available === false;
    btn.disabled = off;
    btn.classList.toggle("is-off", off);
    var quota = (cap.remainingToday != null && cap.dailyLimit != null)
      ? "（今日剩余 " + cap.remainingToday + " 次）" : "";
    var tip = off ? (cap.unavailableReason || "当前不可用")
      : ("AI 总结当前评论：结论、未决点、待办与风险" + quota);
    btn.title = tip;
    btn.setAttribute("data-tip", tip);
    btn.setAttribute("aria-label", off ? "AI 总结不可用" : "AI 总结评论");
  }

  function elapsed(){ return Math.max(0, Math.round((Date.now() - st.startedAt) / 1000)); }

  function startTimer(){
    if(st.timer) clearInterval(st.timer);
    st.timer = setInterval(function(){
      if(!st.loading){ clearInterval(st.timer); st.timer = null; return; }
      var slot = root.querySelector(opts.card);
      var step = slot && slot.querySelector(".cmtai-step");
      if(step) step.textContent = elapsed() + "s";
    }, 1000);
  }

  function stopTimer(){
    if(st.timer){ clearInterval(st.timer); st.timer = null; }
  }

  function abort(){
    if(st.ctrl){ try{ st.ctrl.abort(); }catch(e){ /* 已结束 */ } }
    st.ctrl = null;
  }

  function clear(nextTarget){
    abort();
    stopTimer();
    st = blank();
    st.target = nextTarget || "";
  }

  function cardHTML(){
    if(st.hidden) return "";
    if(st.loading){
      var n = st.summary ? st.summary.commentCount : "";
      return '<section class="cmtai-card loading" aria-live="polite">'
        + '<div class="cmtai-head"><span class="cmtai-ico">✦</span><div class="cmtai-title">正在总结评论</div><span class="sp"></span>'
        + '<button class="cmtai-x" type="button" data-ca-act="close" title="关闭总结" aria-label="关闭总结">×</button></div>'
        + '<div class="cmtai-loading"><span class="spin"></span><span>正在阅读' + (n ? " " + n + " 条" : "") + '评论，整理结论与待办…</span>'
        + '<span class="cmtai-step">' + elapsed() + 's</span></div>'
        + '<div class="cmtai-hint">通常需要 10–30 秒；可以先继续看评论，结果回来会显示在这里。</div>'
        + '</section>';
    }
    if(st.error){
      return '<section class="cmtai-card error" role="alert">'
        + '<div class="cmtai-error"><span>' + esc(st.error) + '</span>'
        + '<span class="acts"><button type="button" data-ca-act="retry">重试</button>'
        + '<button type="button" data-ca-act="close">收起</button></span></div>'
        + '</section>';
    }
    var s = st.summary;
    if(!s) return "";
    var sub = "基于 " + s.commentCount + " 条评论"
      + (s.supportsResolve ? " · " + s.unresolvedCount + " 条未解决" : "")
      + (s.truncated ? " · 评论过多，只总结最近一部分" : "");
    var canWrite = !opts.canWrite || !!opts.canWrite();
    var html = '<section class="cmtai-card" aria-label="AI 总结">'
      + '<div class="cmtai-head"><span class="cmtai-ico">✦</span>'
      + '<div><div class="cmtai-title">AI 总结</div><div class="cmtai-sub">' + esc(sub) + '</div></div>'
      + '<span class="sp"></span>'
      + '<button class="cmtai-x" type="button" data-ca-act="close" title="关闭总结" aria-label="关闭总结">×</button></div>';
    if(s.decisions && s.decisions.length){
      html += '<div class="cmtai-sec"><h5><i></i>结论</h5><ul>' + s.decisions.map(function(d){
        return '<li>' + esc(d) + '</li>';
      }).join("") + '</ul></div>';
    }
    if(s.openIssues && s.openIssues.length){
      html += '<div class="cmtai-sec open"><h5><i></i>未决与分歧</h5><ul>' + s.openIssues.map(function(o){
        var who = (o.people || []).length ? '<span class="who">' + esc(o.people.join("、")) + '</span>' : "";
        return '<li>' + esc(o.text) + who + '</li>';
      }).join("") + '</ul></div>';
    }
    if((s.todos && s.todos.length) || (s.risks && s.risks.length)){
      html += '<div class="cmtai-sec todo"><h5><i></i>待办与风险</h5>';
      (s.todos || []).forEach(function(t, i){
        var canTask = canWrite && opts.onTask && t.commentId;
        html += '<div class="cmtai-todo"><span class="tx">' + esc(t.text)
          + (t.owner ? '<em>' + esc(t.owner) + '</em>' : "") + '</span>'
          + (canTask ? '<button class="cmtai-link" type="button" data-ca-act="task" data-ca-kind="todo" data-ca-idx="' + i + '">转工作项</button>' : "")
          + '</div>';
      });
      (s.risks || []).forEach(function(r){
        html += '<div class="cmtai-todo"><span class="risk">风险</span><span class="tx">' + esc(r) + '</span></div>';
      });
      html += '</div>';
    }
    html += '<div class="cmtai-foot"><span class="src">生成于 ' + esc(String(s.asOf || "").slice(5)) + ' · 只读，不改评论'
      + '</span><span class="acts">'
      + '<button type="button" data-ca-act="copy">复制</button>'
      + '<button type="button" data-ca-act="retry">重新总结</button>'
      + '</span></div></section>';
    return html;
  }

  function render(){
    syncBtn();
    var slot = root.querySelector(opts.card);
    if(!slot) return;
    slot.hidden = !!st.hidden;
    slot.innerHTML = st.hidden ? "" : cardHTML();
  }

  function scrollIntoView(){
    var slot = root.querySelector(opts.card);
    if(!slot) return;
    try{ slot.scrollIntoView({ block:"nearest" }); }catch(e){ /* 旧浏览器忽略 */ }
  }

  function copyText(text, okMsg){
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(function(){ toast(okMsg || "已复制", "fs"); })
        .catch(function(){ toast("复制失败，请手动选择复制", "warn"); });
    }else{
      toast("当前浏览器不支持一键复制，请手动选择复制", "warn");
    }
  }

  function summaryText(s){
    if(!s) return "";
    var lines = ["AI 总结 · " + ((opts.title && opts.title()) || "评论")];
    if(s.decisions && s.decisions.length){
      lines.push("", "结论：");
      s.decisions.forEach(function(d){ lines.push("- " + d); });
    }
    if(s.openIssues && s.openIssues.length){
      lines.push("", "未决与分歧：");
      s.openIssues.forEach(function(o){
        lines.push("- " + o.text + ((o.people || []).length ? "（" + o.people.join("、") + "）" : ""));
      });
    }
    if((s.todos && s.todos.length) || (s.risks && s.risks.length)){
      lines.push("", "待办与风险：");
      (s.todos || []).forEach(function(t){ lines.push("- 待办：" + t.text + (t.owner ? "（" + t.owner + "）" : "")); });
      (s.risks || []).forEach(function(r){ lines.push("- 风险：" + r); });
    }
    return lines.join("\n");
  }

  function run(){
    var id = target();
    if(!id || st.loading) return;
    var cap = aiCapability(opts.capId);
    if(cap && cap.available === false){ toast(cap.unavailableReason || "AI 总结当前不可用", "warn"); return; }
    st.loading = true;
    st.error = "";
    st.hidden = false;
    st.summary = null;
    st.target = id;
    st.startedAt = Date.now();
    st.ctrl = window.AbortController ? new AbortController() : null;
    render();
    scrollIntoView();
    startTimer();
    API.postWithSignal(opts.url(id), {}, st.ctrl ? st.ctrl.signal : null).then(function(d){
      if(st.target !== id) return;
      if(!d) throw new Error("AI 没有返回总结，请重试一次");
      stopTimer();
      st.loading = false;
      st.ctrl = null;
      st.summary = d;
      st.ignored = {};
      render();
      if(opts.onRerender) opts.onRerender();
    }).catch(function(ex){
      if(st.target !== id) return;
      stopTimer();
      st.loading = false;
      st.ctrl = null;
      if(ex && ex.aborted) return;
      st.error = ex && ex.message ? ex.message : "AI 服务暂时不可用，请稍后重试";
      render();
    });
  }

  function closeCard(){
    if(st.loading) abort();
    stopTimer();
    st.loading = false;
    st.hidden = true;
    render();
  }

  function ignore(commentId){
    st.ignored[commentId] = true;
    if(opts.onRerender) opts.onRerender();
  }

  function todoToTask(idx){
    var s = st.summary;
    if(!s || !opts.onTask) return;
    var todo = (s.todos || [])[Number(idx)];
    if(!todo || !todo.commentId) return;
    opts.onTask(todo.commentId, todo.text || "", todo.owner || "");
  }

  function suggestionHtml(c){
    if(!st.summary || !st.summary.supportsResolve) return "";
    if(!c || c.resolved || st.ignored[c.id]) return "";
    var hit = (st.summary.suggestions || []).filter(function(x){
      return String(x.commentId) === String(c.id);
    })[0];
    if(!hit) return "";
    var acts = opts.fillReply
      ? '<button type="button" data-ca-act="fill" data-ca-cid="' + esc(c.id) + '">填入回复</button>' : "";
    return '<div class="cmtai-sug"><span class="ico">✦</span>'
      + '<div class="tx"><b>AI 建议：</b>' + esc(hit.text) + '</div>'
      + '<div class="acts">' + acts
      + '<button type="button" class="ghost" data-ca-act="ignore" data-ca-cid="' + esc(c.id) + '">忽略</button>'
      + '</div></div>';
  }

  function fillSuggestion(commentId){
    var sug = ((st.summary && st.summary.suggestions) || []).filter(function(x){
      return String(x.commentId) === String(commentId);
    })[0];
    if(!sug || !opts.fillReply) return;
    var name = opts.commentName ? opts.commentName(commentId) : "";
    opts.fillReply(commentId, sug.text, name || "");
  }

  function onClick(e){
    var hit = e.target && e.target.closest ? e.target.closest("[data-ca-act]") : null;
    if(!hit || !root.contains(hit)) return;
    var act = hit.getAttribute("data-ca-act");
    e.preventDefault();
    /* 工作项评论标题本身是折叠开关，卡片按钮不能顺带折叠整段 */
    e.stopPropagation();
    if(act === "summary"){ run(); return; }
    if(act === "close"){ closeCard(); return; }
    if(act === "retry"){ run(); return; }
    if(act === "copy"){ copyText(summaryText(st.summary), "已复制总结"); return; }
    if(act === "task"){ todoToTask(hit.getAttribute("data-ca-idx")); return; }
    if(act === "fill"){ fillSuggestion(hit.getAttribute("data-ca-cid")); return; }
    if(act === "ignore"){ ignore(hit.getAttribute("data-ca-cid")); }
  }

  root.addEventListener("click", onClick, true);
  /* 工作项评论标题用 Enter / 空格折叠；按钮聚焦时按回车只该触发总结 */
  root.addEventListener("keydown", function(e){
    if((e.key === "Enter" || e.key === " ") && e.target && e.target.closest
        && e.target.closest("[data-ca-act]")){
      e.stopPropagation();
    }
  }, true);
  aiCapsReady(syncBtn);
  syncBtn();

  var inst = {
    /* 工作项抽屉复用同一个根节点：切换对象时清掉上一条的总结 */
    setTarget: function(id){
      id = String(id || "");
      if(st.target === id && !st.error) { syncBtn(); return; }
      clear(id);
      render();
    },
    reset: function(){ clear(target()); render(); },
    suggestionHtml: suggestionHtml,
    refreshButton: syncBtn,
    close: closeCard,
    isBusy: function(){ return !!st.loading; }
  };
  return inst;
}
