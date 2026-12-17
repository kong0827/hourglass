/* core/message-ai · 通知中心页内 AI 解读：只读总结未读消息与到期事项，支持重新生成与继续追问 */
import { API } from "./api.js";
import { icon } from "./icons.js";
import { esc } from "./ui.js";
import { mdLite } from "../lib/format.js";

var DEFAULT_SUGGESTIONS = ["再简短些", "只看 @ 提及和待处理", "按项目归纳", "先看什么，给个顺序", "哪些可以晚点看"];
var DEFAULT_META = "只读分析：结论仅基于当前账号的未读消息与到期工作项，不会改变消息已读状态或业务数据。";

var st = {
  open: false,
  messages: [],
  suggestions: [],
  busy: false,
  seq: 0,
  retryText: "",
  meta: "",
  input: ""
};

function mdHTML(text){
  var lines = String(text || "").split("\n");
  var html = "", inList = false, inOrdered = false;
  function closeList(){
    if(inList){ html += "</ul>"; inList = false; }
    if(inOrdered){ html += "</ol>"; inOrdered = false; }
  }
  lines.forEach(function(line){
    var h = /^(#{1,4})\s+(.*)$/.exec(line);
    if(h){ closeList(); var lv = Math.min(4, h[1].length + 1); html += "<h" + lv + ">" + mdLite(h[2]) + "</h" + lv + ">"; return; }
    var li = /^\s*[-*]\s+(.*)$/.exec(line);
    if(li){ if(inOrdered){ html += "</ol>"; inOrdered = false; } if(!inList){ html += "<ul>"; inList = true; } html += "<li>" + mdLite(li[1]) + "</li>"; return; }
    var ol = /^\s*\d+[.、)]\s+(.*)$/.exec(line);
    if(ol){ if(inList){ html += "</ul>"; inList = false; } if(!inOrdered){ html += "<ol>"; inOrdered = true; } html += "<li>" + mdLite(ol[1]) + "</li>"; return; }
    closeList();
    if(line.trim()) html += "<p>" + mdLite(line) + "</p>";
  });
  closeList();
  return html;
}

function messageHTML(m){
  if(m.error){
    var needCfg = /配置|Key|密钥|模型|额度|能力/.test(m.text || "");
    return '<div class="msg-ai-msg bot"><div class="msg-ai-bubble err">' + esc(m.text) +
      ' <button class="msg-ai-link" type="button" data-msg-ai-retry>重试</button>' +
      (needCfg ? ' <a class="msg-ai-link" href="#/profile" target="_blank" rel="noopener">去 AI 设置</a>' : '') +
      '</div></div>';
  }
  if(m.role === "user"){
    return '<div class="msg-ai-msg user"><div class="msg-ai-bubble">' + esc(m.text) + '</div></div>';
  }
  return '<div class="msg-ai-msg bot"><div class="msg-ai-bubble md">' + mdHTML(m.text) + '</div></div>';
}

function skeletonHTML(){
  return '<section class="msg-ai-panel" aria-label="AI 解读">'
    + '<div class="msg-ai-head">'
      + '<span class="msg-ai-ic" aria-hidden="true">' + icon("ai", 14) + '</span>'
      + '<div class="msg-ai-title"><b>AI 解读</b><span>只读总结当前未读消息与到期事项，可继续追问调整</span></div>'
      + '<div class="msg-ai-acts">'
        + '<button class="msg-ai-btn" type="button" data-msg-ai-regen>' + icon("refresh", 12) + '<span>重新生成</span></button>'
        + '<button class="msg-ai-btn" type="button" data-msg-ai-close>收起</button>'
      + '</div>'
    + '</div>'
    + '<div class="msg-ai-log" data-msg-ai-log aria-live="polite"></div>'
    + '<div class="msg-ai-foot">'
      + '<div class="msg-ai-chips" data-msg-ai-chips></div>'
      + '<div class="msg-ai-compose">'
        + '<textarea data-msg-ai-input rows="1" placeholder="继续追问或要求改写，例如：只看 @ 提及和逾期任务"></textarea>'
        + '<button class="btn primary sm" type="button" data-msg-ai-send>发送</button>'
      + '</div>'
      + '<div class="msg-ai-meta" data-msg-ai-meta></div>'
    + '</div>'
  + '</section>';
}

function metaText(){
  return st.meta || DEFAULT_META;
}

function render(){
  var host = st.host;
  if(!host) return;
  var panel = host.querySelector(".msg-ai-panel");
  if(!panel) return;
  var log = panel.querySelector("[data-msg-ai-log]");
  if(log){
    var html = st.messages.map(messageHTML).join("");
    if(st.busy){
      html += '<div class="msg-ai-msg bot"><div class="msg-ai-bubble msg-ai-typing">'
        + '<i></i><i></i><i></i><span>正在读取未读消息与到期事项…</span></div></div>';
    }
    log.innerHTML = html;
    log.scrollTop = log.scrollHeight;
  }
  var chips = panel.querySelector("[data-msg-ai-chips]");
  if(chips){
    var list = (st.suggestions && st.suggestions.length) ? st.suggestions : DEFAULT_SUGGESTIONS;
    chips.innerHTML = list.map(function(s){
      return '<button class="msg-ai-chip" type="button" data-msg-ai-chip="' + esc(s) + '"' + (st.busy ? " disabled" : "") + '>' + esc(s) + '</button>';
    }).join("");
  }
  var regen = panel.querySelector("[data-msg-ai-regen]");
  if(regen) regen.disabled = !!st.busy;
  var sendBtn = panel.querySelector("[data-msg-ai-send]");
  if(sendBtn) sendBtn.disabled = !!st.busy;
  var input = panel.querySelector("[data-msg-ai-input]");
  if(input){
    input.disabled = !!st.busy;
    if(input.value !== (st.input || "")) input.value = st.input || "";
  }
  var meta = panel.querySelector("[data-msg-ai-meta]");
  if(meta) meta.textContent = metaText();
}

function historyPayload(){
  return st.messages.filter(function(m){
    return !m.error && m.role && m.text;
  }).slice(-8).map(function(m){
    return { role: m.role, content: m.text };
  });
}

function send(text, pushUser){
  if(st.busy) return;
  var msg = String(text == null ? "" : text).trim();
  var history = historyPayload();
  if(msg && history.length){
    var last = history[history.length - 1];
    if(last.role === "user" && last.content === msg) history.pop();
  }
  st.busy = true;
  var seq = ++st.seq;
  if(pushUser){
    st.messages.push({ role: "user", text: msg });
    st.input = "";
  }
  render();
  API.post("/api/ai/message-digest/chat", { message: msg, history: history }).then(function(r){
    if(!st.open || seq !== st.seq) return;
    st.busy = false;
    st.suggestions = (r && r.suggestions) || [];
    st.meta = (r && r.usage && r.usage.model)
      ? "只读分析 · 模型：" + r.usage.model + " · 不会改变消息已读状态或业务数据。"
      : "";
    st.messages.push({ role: "assistant", text: (r && r.reply) || "AI 没有返回内容，请重试一次。" });
    render();
  }).catch(function(ex){
    if(!st.open || seq !== st.seq) return;
    st.busy = false;
    st.retryText = msg;
    st.messages.push({ role: "assistant", error: true, text: "生成失败：" + ((ex && ex.message) || "网络异常") + "。" });
    render();
  });
}

function submitInput(){
  var host = st.host;
  var input = host && host.querySelector("[data-msg-ai-input]");
  var msg = (input ? input.value : st.input || "").trim();
  if(!msg || st.busy) return;
  send(msg, true);
  if(input) input.focus();
}

function regenerate(){
  if(st.busy) return;
  st.seq++;
  st.busy = false;
  st.messages = [];
  st.suggestions = [];
  st.retryText = "";
  st.meta = "";
  st.input = "";
  render();
  send("", false);
}

function closePanel(){
  st.open = false;
  st.seq++;
  st.busy = false;
  if(st.host){
    st.host.innerHTML = "";
  }
  render();
}

function bindHost(host){
  if(host.__msgAiBound) return;
  host.__msgAiBound = true;
  host.addEventListener("click", function(e){
    if(e.target.closest("[data-msg-ai-regen]")){ regenerate(); return; }
    if(e.target.closest("[data-msg-ai-close]")){ closePanel(); return; }
    var chip = e.target.closest("[data-msg-ai-chip]");
    if(chip){
      if(st.busy) return;
      send(chip.getAttribute("data-msg-ai-chip") || "", true);
      return;
    }
    if(e.target.closest("[data-msg-ai-retry]")){
      if(st.busy) return;
      var idx = -1;
      for(var i = st.messages.length - 1; i >= 0; i--){
        if(st.messages[i].error){ idx = i; break; }
      }
      if(idx >= 0) st.messages.splice(idx, 1);
      send(st.retryText || "", false);
      return;
    }
    if(e.target.closest("[data-msg-ai-send]")){
      submitInput();
      return;
    }
  });
  host.addEventListener("input", function(e){
    var ta = e.target.closest("[data-msg-ai-input]");
    if(!ta) return;
    st.input = ta.value;
    ta.style.height = "auto";
    ta.style.height = Math.min(96, Math.max(34, ta.scrollHeight)) + "px";
  });
  host.addEventListener("keydown", function(e){
    var ta = e.target.closest("[data-msg-ai-input]");
    if(!ta || e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    submitInput();
  });
}

function ensurePanel(host){
  if(!host.querySelector(".msg-ai-panel")){
    host.innerHTML = skeletonHTML();
    bindHost(host);
  }
}

export function syncMessageAiPanel(host){
  st.host = host || null;
  if(!host){
    st.open = false;
    st.busy = false;
    st.seq++;
    return;
  }
  if(!st.open){ host.innerHTML = ""; return; }
  ensurePanel(host);
  render();
}

export function closeMessageAi(){
  closePanel();
}

export function openMessageAi(){
  var host = document.getElementById("msgAiPanel");
  if(st.open && host && host.querySelector(".msg-ai-panel")){
    var ta0 = host.querySelector("[data-msg-ai-input]");
    if(ta0) ta0.focus();
    if(host.scrollIntoView) host.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return;
  }
  st.open = true;
  st.messages = [];
  st.suggestions = [];
  st.busy = false;
  st.seq++;
  st.retryText = "";
  st.meta = "";
  st.input = "";
  if(host) syncMessageAiPanel(host);
  send("", false);
  setTimeout(function(){
    if(!st.open) return;
    var h = document.getElementById("msgAiPanel");
    if(h && h.scrollIntoView) h.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, 30);
}
