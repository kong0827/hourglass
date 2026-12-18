/* core/ai-stage1.js · Stage 1 场景卡前端
 * 我的工作今日简报 / 需求提交前 AI 预审 / 失败分诊 / 提测起草 / 消息未读摘要
 * 由各视图按需动态加载，避免进入首屏静态依赖图。
 */

import { API } from "./api.js";
import { icon } from "./icons.js";
import { UI, esc, toast } from "./ui.js";

function str(v){ return v == null ? "" : String(v); }
function nowISO(){ return new Date().toISOString(); }
function todayISO(){
  var d = new Date();
  var y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  return y + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
}
function pad2(n){ return n < 10 ? "0" + n : "" + n; }
function fmtShortTime(iso){
  if(!iso) return "";
  var d = new Date(iso);
  if(isNaN(d.getTime())) return str(iso);
  var now = new Date();
  var hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  if(d.toDateString() === now.toDateString()) return "今天 " + hm;
  var y = new Date(now.getTime() - 86400000);
  if(d.toDateString() === y.toDateString()) return "昨天 " + hm;
  return (d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + hm;
}
function safeGet(key){
  try{ return localStorage.getItem(key); }catch(e){ return null; }
}
function safeSet(key, val){
  try{ localStorage.setItem(key, val); }catch(e){ /* 受限环境忽略 */ }
}

/* ==================== 站内导航 ==================== */

function setHash(h){
  try{ history.replaceState(null, "", window.location.pathname + window.location.search + h); }
  catch(e){ try{ window.location.hash = String(h).replace(/^#/, ""); }catch(err){ /* noop */ } }
}

/* 版本 / 文档只有整页形态，跳转前记下来源，详情页的「返回」胶囊可一键回到原页（如我的工作） */
function markLeavingOrigin(r, targetView){
  var from = r.activeView;
  if(!from || from === targetView) return;
  r.setReturnOrigin({
    view: from,
    label: (r.VIEWS[from] && r.VIEWS[from].title) || "上一页"
  });
}

function navHref(href){
  if(!href) return;
  var raw = String(href).replace(/^#\//, "");
  var qi = raw.indexOf("?");
  var view = qi >= 0 ? raw.slice(0, qi) : raw;
  var query = qi >= 0 ? raw.slice(qi + 1) : "";
  var params = {};
  query.split("&").forEach(function(p){
    if(!p) return;
    var kv = p.split("=");
    params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
  });
  import("./router.js").then(function(r){
    if(view === "board" && params.task){
      /* 任务抽屉是全局浮层：就地打开，不切走当前视图（我的工作简报 / 分诊 / 摘要都复用这里） */
      import("./task-actions.js").then(function(a){
        if(a.openTaskById) a.openTaskById(params.task);
        else r.showView("board");
      }).catch(function(){ r.showView("board"); });
      return;
    }
    if(view === "board" && (params.newTask === "1" || params.new === "1")){
      r.showView("board").then(function(){
        import("./task-drawer.js").then(function(t){ if(t.openTaskDrawer) t.openTaskDrawer("backlog"); });
      });
      return;
    }
    if(view === "demands" && params.demand){
      /* 需求详情也是全局抽屉：就地打开，处理完还能留在原页面继续看其他条目；
         走 loadView 而非直接 import，确保首次就地打开时需求模块样式也一并加载 */
      import("./view-loader.js").then(function(v){
        return v.loadView("demands");
      }).then(function(m){
        if(m.openDemandDetailById) m.openDemandDetailById(params.demand);
      }).catch(function(){ /* 抽屉打开失败时保持当前页 */ });
      return;
    }
    if(view === "testcases"){
      var newCase = params.newCase === "1" || params.new === "1";
      var defectMode = params.from === "ai" && params.action === "defect";
      if(newCase){
        setHash("#/testcases?new=1");
        r.showView("testcases");
        return;
      }
      r.showView("testcases").then(function(){
        if(defectMode){
          import("../views/testcases.js").then(function(m){ if(m.setTcMode) m.setTcMode("defects"); });
        }
      });
      return;
    }
    if(view === "version" && params.releaseNote === "1"){
      markLeavingOrigin(r, "version");
      setHash("#/" + raw);
      r.showView("version").then(function(){
        setTimeout(function(){
          var b = document.querySelector('#view-version [data-vd-tool="note"]');
          if(b) b.click();
        }, 140);
      });
      return;
    }
    if(view === "version" && params.id){
      markLeavingOrigin(r, "version");
      setHash("#/" + raw);
      r.showView("version");
      return;
    }
    if(view === "requirements" && params.doc){
      markLeavingOrigin(r, "requirements");
      setHash("#/" + raw);
      r.showView("requirements");
      return;
    }
    r.showView(view);
  }).catch(function(){ /* 路由不可用时保持当前页 */ });
}

/* ==================== 问沙漏入口 ==================== */

function askAssistant(prefill, opts){
  opts = opts || {};
  import("./assistant.js").then(function(m){
    if(!m.isAssistantEnabled || !m.isAssistantEnabled()){
      toast("问沙漏已在个人设置中关闭", "warn");
      return;
    }
    m.openAssistantWith(prefill || "", { send: !!opts.send });
  }).catch(function(){
    toast("问沙漏暂时不可用，请稍后重试", "bad");
  });
}

/* ==================== 优先级与通用小件 ==================== */

function prioCls(p){
  var v = str(p).toUpperCase();
  if(v === "P0" || v === "P1" || v === "HIGH") return "high";
  if(v === "P2" || v === "MEDIUM" || v === "MID") return "mid";
  if(v === "P3" || v === "LOW") return "low";
  return "";
}

/* ==================== 1. 我的工作 · 今日 AI 简报 ==================== */

var BRIEF_STORE_KEY = "hg.aiBriefCollapsed.v1";
var briefState = {
  data: null, loading: false, error: "", seq: 0, fetchedAt: 0, promise: null,
  collapsed: safeGet(BRIEF_STORE_KEY) === "1",
  subOpen: false, prefDraft: null, active: false
};

function briefHost(){
  var host = document.getElementById("mineBriefAi");
  if(host) return host;
  var brief = document.getElementById("mineBrief");
  if(!brief || !brief.parentNode) return null;
  host = document.createElement("div");
  host.id = "mineBriefAi";
  brief.parentNode.insertBefore(host, brief);
  return host;
}
function briefHostExists(){
  var host = document.getElementById("mineBriefAi");
  if(!host) return false;
  var view = document.getElementById("view-mine");
  return !!(view && view.classList.contains("on"));
}

function briefItemHTML(it){
  var metaBits = [];
  if(it.statusName) metaBits.push(it.statusName);
  if(it.priority) metaBits.push(it.priority);
  if(it.waitingFor) metaBits.push("在等：" + it.waitingFor);
  if(it.blockedReason) metaBits.push("卡在：" + it.blockedReason);
  if(it.hint) metaBits.push(it.hint);
  if(it.changedAt) metaBits.push("更新于 " + fmtShortTime(it.changedAt));
  if(it.projectName) metaBits.push(it.projectName);
  return '<div class="ai-b-item">'
    + '<span class="ai-prio-dot ' + prioCls(it.priority) + '" aria-hidden="true"></span>'
    + '<button type="button" class="ai-b-main" data-brief-href="' + esc(it.href || "") + '">'
      + '<b>' + esc(it.title || "未命名事项") + '</b>'
      + (metaBits.length ? '<span class="ai-b-meta">' + esc(metaBits.join(" · ")) + '</span>' : '')
    + '</button>'
    + '</div>';
}
function briefSectionHTML(key, title, items, opts){
  opts = opts || {};
  var list = Array.isArray(items) ? items : [];
  var total = typeof opts.count === "number" ? opts.count : list.length;
  var cls = "ai-brief-sec" + (opts.wide ? " is-wide" : "") + (opts.blocked ? " is-blocked" : "");
  var inner = list.length
    ? list.map(briefItemHTML).join("")
    : '<p class="muted">' + esc(opts.empty || "暂时没有需要关注的事项。") + '</p>';
  if(total > list.length){
    inner += '<p class="muted ai-brief-more">共 ' + total + ' 项，这里显示前 ' + list.length + ' 项</p>';
  }
  return '<section class="' + cls + '">'
    + '<h3>' + esc(title) + '<span class="n">' + total + '</span></h3>'
    + inner
    + '</section>';
}

function briefPrefsBlock(data){
  var prefs = data.prefs || {};
  var ch = prefs.channels || {};
  var draft = briefState.prefDraft || {
    channels: { inApp: ch.inApp !== false, email: !!ch.email, wecom: !!ch.wecom },
    frequency: prefs.frequency || "daily",
    subscribed: !!prefs.subscribed
  };
  briefState.prefDraft = draft;
  function chan(key, label){
    return '<label><input type="checkbox" data-brief-channel="' + key + '"' + (draft.channels[key] ? " checked" : "") + ' /> ' + esc(label) + '</label>';
  }
  return '<div class="ai-brief-subpop">'
    + '<h4>简报订阅设置</h4>'
    + '<div class="ai-brief-subrow">'
      + '<label><input type="checkbox" data-brief-subscribed' + (draft.subscribed ? " checked" : "") + ' /> 开启定时推送</label>'
      + '<span class="muted">按频率把简报发到所选渠道；默认关闭，只影响推送不影响本页卡片</span>'
    + '</div>'
    + '<div class="ai-brief-channels">'
      + chan("inApp", "站内通知")
      + chan("email", "邮件提醒")
      + chan("wecom", "企业微信")
    + '</div>'
    + '<div class="ai-brief-subrow">'
      + '<label>频率 <select data-brief-freq aria-label="简报频率">'
        + '<option value="daily"' + (draft.frequency === "daily" ? " selected" : "") + '>每天</option>'
        + '<option value="weekly"' + (draft.frequency === "weekly" ? " selected" : "") + '>每周</option>'
        + '<option value="off"' + (draft.frequency === "off" ? " selected" : "") + '>关闭简报</option>'
      + '</select></label>'
      + '<span class="sp"></span>'
      + '<button class="ai-mini-btn" type="button" data-brief-mute-today>今日暂停</button>'
      + (prefs.subscribed ? '<button class="ai-mini-btn" type="button" data-brief-unsubscribe>一键退订</button>' : '')
      + '<button class="ai-mini-btn" type="button" data-brief-subclose>取消</button>'
      + '<button class="ai-mini-btn primary" type="button" data-brief-save>保存设置</button>'
    + '</div>'
    + '</div>';
}

function renderMineBrief(){
  var host = briefHost();
  if(!host) return;
  if(!briefState.active){
    host.innerHTML = "";
    return;
  }
  var data = briefState.data;
  var head = '<span class="ai-brief-ic" aria-hidden="true">' + icon("ai", 15) + '</span>';
  if(!data){
    if(briefState.loading){
      host.innerHTML = '<div class="ai-brief-card"><div class="ai-brief-head">' + head
        + '<div class="ai-brief-tx"><div class="ai-brief-title">今日 AI 简报</div>'
        + '<div class="ai-brief-sub">正在汇总你今天的工作…</div></div></div></div>';
      return;
    }
    host.innerHTML = '<div class="ai-brief-card"><div class="ai-brief-head">' + head
      + '<div class="ai-brief-tx"><div class="ai-brief-title">今日 AI 简报</div>'
      + '<div class="ai-brief-sub">' + esc(briefState.error || "简报暂时没有加载出来") + '</div></div>'
      + '<div class="ai-brief-actions"><button class="ai-mini-btn primary" type="button" data-brief-refresh>重试</button></div>'
      + '</div></div>';
    return;
  }
  if(data.muted){
    host.innerHTML = '<div class="ai-brief-card"><div class="ai-brief-head is-plain">' + head
      + '<div class="ai-brief-tx"><div class="ai-brief-title">今日 AI 简报 <span class="ai-pill">已暂停</span></div>'
      + '<div class="ai-brief-sub">' + esc(data.summaryText || "今日简报已暂停提醒。") + '</div></div>'
      + '<div class="ai-brief-actions">'
        + '<button class="ai-mini-btn" type="button" data-brief-sub>订阅设置</button>'
        + '<button class="ai-mini-btn primary" type="button" data-brief-restore>恢复简报</button>'
      + '</div></div>'
      + (briefState.subOpen ? '<div class="ai-brief-body">' + briefPrefsBlock(data) + '</div>' : '')
      + '</div>';
    return;
  }
  var sections = data.sections || {};
  var counts = data.counts || {};
  var overdue = Number(counts.overdue || 0);
  var collapsed = !!briefState.collapsed;
  var titleHTML = '今日 AI 简报 <span class="ai-pill">规则汇总</span>'
    + (overdue > 0 ? ' <span class="ai-pill warn">逾期 ' + overdue + '</span>' : '');
  var subBits = [];
  if(data.greeting) subBits.push(data.greeting);
  if(data.date) subBits.push(data.date);
  if(data.summaryText) subBits.push(data.summaryText);
  var deltas = ''
    + '<div class="ai-brief-delta-row">'
      + '<span class="ai-delta">今日待办 <b>' + Number(counts.today || 0) + '</b></span>'
      + '<span class="ai-delta">在等回应 <b>' + Number(counts.waiting || 0) + '</b></span>'
      + '<span class="ai-delta' + (Number(counts.blocked || 0) > 0 ? " warn" : "") + '">被阻塞 <b>' + Number(counts.blocked || 0) + '</b></span>'
      + '<span class="ai-delta good">昨日变化 <b>' + Number(counts.yesterday || 0) + '</b></span>'
      + (overdue > 0 ? '<span class="ai-delta warn">逾期 <b>' + overdue + '</b></span>' : '')
    + '</div>';
  var yesterdayList = Array.isArray(sections.yesterday) ? sections.yesterday : [];
  var yesterdayTotal = Number(counts.yesterday || 0);
  var yesterdayItems = yesterdayList.length
    ? yesterdayList.map(briefItemHTML).join("")
    : '<p class="muted">昨天没有与你相关的新变化。</p>';
  if(yesterdayTotal > yesterdayList.length){
    yesterdayItems += '<p class="muted ai-brief-more">共 ' + yesterdayTotal + ' 项，这里显示前 ' + yesterdayList.length + ' 项</p>';
  }
  var grid = '<div class="ai-brief-grid">'
    + briefSectionHTML("today", "今天做什么", sections.today, { count: Number(counts.today || 0), empty: "今天没有到期或进行中的事项。" })
    + briefSectionHTML("waiting", "在等谁", sections.waiting, { count: Number(counts.waiting || 0), empty: "目前没有在等别人回应的事项。" })
    + briefSectionHTML("blocked", "什么卡住", sections.blocked, { count: Number(counts.blocked || 0), blocked: true, empty: "没有被阻塞的事项。" })
    + '<section class="ai-brief-sec is-wide">'
      + '<h3>昨日变化<span class="n">' + yesterdayTotal + '</span></h3>'
      + deltas + yesterdayItems
    + '</section>'
    + '</div>';
  var foot = '<div class="ai-brief-foot">'
    + '<span>' + esc(data.basis || "依据当前空间内与你相关的数据汇总，不调用外部模型") + '</span>'
    + '<span class="sp"></span>'
    + '<button class="ai-link-btn" type="button" data-brief-refresh>刷新</button>'
    + '</div>';
  host.innerHTML = '<div class="ai-brief-card">'
    + '<div class="ai-brief-head">' + head
      + '<div class="ai-brief-tx">'
        + '<div class="ai-brief-title">' + titleHTML + '</div>'
        + '<div class="ai-brief-sub">' + esc(subBits.join(" · ")) + '</div>'
      + '</div>'
      + '<div class="ai-brief-actions">'
        + '<button class="ai-mini-btn" type="button" data-brief-toggle>' + (collapsed ? "展开" : "收起") + '</button>'
        + '<button class="ai-mini-btn" type="button" data-brief-sub>订阅设置</button>'
        + '<button class="ai-mini-btn primary" type="button" data-brief-ask>' + icon("ai", 12) + ' 问沙漏</button>'
      + '</div>'
    + '</div>'
    + '<div class="ai-brief-body"' + (collapsed ? ' hidden' : '') + '>'
      + grid
      + (briefState.subOpen ? briefPrefsBlock(data) : '')
      + (collapsed ? '' : foot)
    + '</div>'
    + '</div>';
}

function fetchBrief(force){
  if(!briefState.active) return Promise.resolve(null);
  if(briefState.loading) return briefState.promise || Promise.resolve(null);
  if(!force && briefState.data && !briefState.error && Date.now() - briefState.fetchedAt < 60000){
    renderMineBrief();
    return Promise.resolve(briefState.data);
  }
  briefState.loading = true;
  briefState.error = "";
  var seq = ++briefState.seq;
  if(!briefState.data) renderMineBrief();
  briefState.promise = API.get("/api/ai/brief").then(function(d){
    if(seq !== briefState.seq) return d;
    briefState.loading = false;
    briefState.data = d || null;
    briefState.fetchedAt = Date.now();
    renderMineBrief();
    return d;
  }).catch(function(err){
    if(seq !== briefState.seq) return null;
    briefState.loading = false;
    briefState.error = (err && err.message) || "网络异常，请稍后重试";
    renderMineBrief();
    return null;
  });
  return briefState.promise;
}

function saveBriefPrefs(body, okMsg){
  return API.post("/api/ai/brief/prefs", body).then(function(){
    if(okMsg) toast(okMsg, "fs");
    briefState.data = null;
    briefState.subOpen = false;
    briefState.prefDraft = null;
    return fetchBrief(true);
  }).catch(function(err){
    toast(err && err.message || "保存失败，请稍后重试", "warn");
  });
}

function onBriefClick(e){
  var host = e.currentTarget;
  var btn;
  if((btn = e.target.closest("[data-brief-toggle]"))){
    briefState.collapsed = !briefState.collapsed;
    safeSet(BRIEF_STORE_KEY, briefState.collapsed ? "1" : "0");
    renderMineBrief();
    return;
  }
  if(e.target.closest("[data-brief-sub]")){
    briefState.subOpen = !briefState.subOpen;
    if(briefState.subOpen && briefState.data && briefState.data.prefs){
      var p = briefState.data.prefs, ch = p.channels || {};
      briefState.prefDraft = {
        channels: { inApp: ch.inApp !== false, email: !!ch.email, wecom: !!ch.wecom },
        frequency: p.frequency || "daily",
        subscribed: !!p.subscribed
      };
    } else {
      briefState.prefDraft = null;
    }
    renderMineBrief();
    return;
  }
  if(e.target.closest("[data-brief-subclose]")){
    briefState.subOpen = false;
    briefState.prefDraft = null;
    renderMineBrief();
    return;
  }
  if(e.target.closest("[data-brief-save]")){
    var d = briefState.prefDraft || { channels: { inApp: true, email: false, wecom: false }, frequency: "daily", subscribed: false };
    if(d.subscribed && !d.channels.inApp && !d.channels.email && !d.channels.wecom){
      toast("请至少选择一个推送渠道", "warn");
      return;
    }
    saveBriefPrefs({ channels: d.channels, frequency: d.frequency, subscribed: !!d.subscribed }, d.subscribed ? "简报订阅已开启" : "简报订阅已保存");
    return;
  }
  if(e.target.closest("[data-brief-unsubscribe]")){
    API.post("/api/ai/brief/unsubscribe", {}).then(function(){
      toast("已退订定时推送", "fs");
      briefState.data = null;
      briefState.subOpen = false;
      briefState.prefDraft = null;
      fetchBrief(true);
    }).catch(function(err){
      toast(err && err.message || "退订失败，请稍后重试", "warn");
    });
    return;
  }
  if(e.target.closest("[data-brief-mute-today]")){
    saveBriefPrefs({ muted: true, mutedUntil: todayISO() }, "今天先不提醒简报");
    return;
  }
  if(e.target.closest("[data-brief-restore]")){
    var restoreBody = { muted: false, mutedUntil: "" };
    var curPrefs = (briefState.data && briefState.data.prefs) || {};
    if(curPrefs.frequency === "off") restoreBody.frequency = "daily";
    saveBriefPrefs(restoreBody, "已恢复今日简报");
    return;
  }
  if(e.target.closest("[data-brief-refresh]")){
    briefState.fetchedAt = 0;
    fetchBrief(true);
    return;
  }
  if(e.target.closest("[data-brief-ask]")){
    var data = briefState.data || {};
    var counts = data.counts || {};
    var prompt = "请根据我今天的 AI 简报（今天待办 " + Number(counts.today || 0) + " 项、在等 " + Number(counts.waiting || 0)
      + " 项、阻塞 " + Number(counts.blocked || 0) + " 项、昨日变化 " + Number(counts.yesterday || 0)
      + " 项），帮我排出今天最先做的 3 件事，并说明理由和下一步动作；只看你能看到的我的数据，不要编造。";
    askAssistant(prompt, { send: true });
    return;
  }
  if((btn = e.target.closest("[data-brief-href]"))){
    navHref(btn.getAttribute("data-brief-href"));
  }
}
function onBriefChange(e){
  var sub = e.target.closest("[data-brief-subscribed]");
  if(sub){
    if(!briefState.prefDraft) briefState.prefDraft = { channels: { inApp: true, email: false, wecom: false }, frequency: "daily", subscribed: false };
    briefState.prefDraft.subscribed = !!sub.checked;
    return;
  }
  var ch = e.target.closest("[data-brief-channel]");
  if(ch){
    var key = ch.getAttribute("data-brief-channel");
    if(!briefState.prefDraft) briefState.prefDraft = { channels: { inApp: true, email: false, wecom: false }, frequency: "daily", subscribed: false };
    briefState.prefDraft.channels[key] = !!ch.checked;
    return;
  }
  var freq = e.target.closest("[data-brief-freq]");
  if(freq){
    if(!briefState.prefDraft) briefState.prefDraft = { channels: { inApp: true, email: false, wecom: false }, frequency: "daily", subscribed: false };
    briefState.prefDraft.frequency = freq.value;
  }
}

function mountMineBrief(opts){
  opts = opts || {};
  bindGlobal();
  if(opts.team){
    briefState.active = false;
    var oldHost = document.getElementById("mineBriefAi");
    if(oldHost) oldHost.innerHTML = "";
    return;
  }
  var host = briefHost();
  if(!host) return;
  briefState.active = true;
  if(!host.__aiBriefBound){
    host.__aiBriefBound = true;
    host.addEventListener("click", onBriefClick);
    host.addEventListener("change", onBriefChange);
  }
  fetchBrief(!!opts.force);
}

/* ==================== 2. 需求提交前 AI 预审 ==================== */

var aqState = { host: null, payload: null, data: null, opts: null, seq: 0, busy: false, dismissed: {}, simIgnored: {} };

function aqVerdictMeta(v){
  if(v === "clean") return { cls: "good", text: "没有发现明显问题" };
  if(v === "suggestions") return { cls: "info", text: "有可优化建议" };
  return { cls: "warn", text: "建议先完善" };
}

function aqRenderLoading(){
  if(!aqState.host) return;
  aqState.host.innerHTML = '<div class="ai-precheck-wrap"><div class="ai-review-panel">'
    + '<div class="ai-review-head">' + icon("ai", 14) + ' AI 提交前预审 <span class="sp"></span>'
    + '<span class="pc-hint">只给建议，不拦截提交</span></div>'
    + '<div class="ai-review-foot">正在预审需求描述、验收标准与相似需求…</div>'
    + '</div></div>';
}

function aqPreviewText(sug){
  var v = sug && sug.applyValue;
  if(v == null) return "";
  var t = str(v).trim();
  if(t.length > 180) t = t.slice(0, 180) + "…";
  if(sug.applyMode === "replaceIfEmpty") return "建议填写（仅在原内容为空时应用）：\n" + t;
  return "建议改为：\n" + t;
}

function aqSuggestionHTML(sug, i){
  var isSimilar = sug.field === "similar";
  var levelCls = sug.level === "warn" ? "warn" : sug.level === "bad" ? "bad" : "info";
  var levelText = sug.level === "warn" ? "建议修改" : sug.level === "info" ? "建议补充" : "提醒";
  var preview = aqPreviewText(sug);
  var acts = '';
  if(isSimilar){
    acts += '<button class="ai-mini-btn primary" type="button" data-aq-focussim>查看相似需求差异</button>';
  } else if(sug.applyMode && sug.applyValue != null){
    acts += '<button class="ai-mini-btn primary" type="button" data-aq-apply="' + i + '">'
      + esc(sug.actionLabel || (sug.applyMode === "replaceIfEmpty" ? "填入建议" : "应用建议")) + '</button>';
  }
  acts += '<button class="ai-mini-btn" type="button" data-aq-dismiss="' + i + '">忽略</button>';
  return '<div class="ai-review-item" data-aq-item="' + i + '">'
    + '<div class="ai-ri-top"><span class="ai-pill ' + levelCls + '">' + esc(levelText) + '</span>'
    + '<span>' + esc(sug.title || "预审建议") + '</span></div>'
    + (sug.detail ? '<div class="ai-ri-text">' + esc(sug.detail) + '</div>' : '')
    + (preview ? '<div class="ai-ri-suggest">' + esc(preview) + '</div>' : '')
    + '<div class="ai-ri-actions">' + acts + '</div>'
    + '</div>';
}

function aqSimHTML(s){
  var diff = s.diff || {};
  var shared = (diff.shared || []).join("、") || "—";
  var onlyNew = (diff.onlyInNew || []).join("、") || "—";
  var onlyOld = (diff.onlyInExisting || []).join("、") || "—";
  var acts = (s.actions && s.actions.length ? s.actions : [{ key: "view", label: "查看已有需求" }]).map(function(a){
    var primary = (a.key || "view") === "view" || a.key === "link" ? " primary" : "";
    return '<button class="ai-mini-btn' + primary + '" type="button" data-aq-simact="' + esc(a.key || "view")
      + '" data-aq-simid="' + esc(s.id) + '"'
      + (a.hint ? ' title="' + esc(a.hint) + '"' : '') + '>' + esc(a.label || a.key) + '</button>';
  }).join("");
  return '<div class="ai-sim-card" data-aq-simcard="' + esc(s.id) + '">'
    + '<div class="ai-sim-head"><span class="ai-pill warn">相似 ' + Number(s.score || 0) + '%</span>'
      + '<b>' + esc(s.title || "相似需求") + '</b>'
      + '<span class="ai-sim-score">'
      + esc([s.demandNo ? "需求 " + s.demandNo : "", s.statusName || "", s.priority || ""].filter(Boolean).join(" · "))
      + '</span></div>'
    + (s.snippet ? '<div class="ai-sim-body">' + esc(s.snippet) + '</div>' : '')
    + '<div class="ai-sim-diffs">'
      + '<div class="ai-sim-diff"><b>共同点</b><span>' + esc(shared) + '</span></div>'
      + '<div class="ai-sim-diff"><b>新需求独有</b><span>' + esc(onlyNew) + '</span></div>'
      + '<div class="ai-sim-diff"><b>已有需求独有</b><span>' + esc(onlyOld) + '</span></div>'
    + '</div>'
    + (s.advice ? '<div class="ai-sim-body">' + esc(s.advice) + '</div>' : '')
    + '<div class="ai-sim-actions">' + acts + '</div>'
    + '</div>';
}

function aqRenderData(){
  var host = aqState.host;
  if(!host) return;
  var d = aqState.data;
  if(!d || typeof d !== "object"){
    host.innerHTML = '<div class="ai-precheck-wrap"><div class="ai-review-panel">'
      + '<div class="ai-review-head">' + icon("ai", 14) + ' AI 提交前预审 <span class="sp"></span>'
      + '<span class="pc-hint">只给建议，不拦截提交</span></div>'
      + '<div class="ai-review-foot">预审没有返回结果，不影响提交。</div>'
      + '</div></div>';
    return;
  }
  var vm = aqVerdictMeta(d.verdict);
  var suggestions = Array.isArray(d.suggestions) ? d.suggestions : [];
  var fieldSugs = suggestions.filter(function(s, idx){
    return s && s.field !== "similar" && !aqState.dismissed[idx];
  });
  var similar = (Array.isArray(d.similar) ? d.similar : []).filter(function(s){
    return s && !aqState.simIgnored[str(s.id)];
  });
  var head = '<div class="ai-review-head">' + icon("ai", 14) + ' AI 提交前预审 '
    + '<span class="ai-pill ' + vm.cls + '">' + esc(vm.text) + '</span>'
    + '<span class="sp"></span><span class="pc-hint">只给建议，不拦截提交</span></div>';
  var body = '';
  if(fieldSugs.length){
    body += fieldSugs.map(function(s){
      return aqSuggestionHTML(s, suggestions.indexOf(s));
    }).join("");
  } else if(d.verdict === "clean"){
    body += '<div class="ai-review-item"><div class="ai-ri-top"><span class="ai-ri-ok">' + icon("checkCircle", 13)
      + ' ' + esc(d.verdictText || "描述与验收标准已比较完整，可以直接提交。") + '</span></div></div>';
  } else if(d.verdictText){
    body += '<div class="ai-review-item"><div class="ai-ri-text">' + esc(d.verdictText) + '</div></div>';
  }
  if(similar.length){
    body += '<div class="ai-sim-card" style="margin:0" data-aq-simwrap><div class="ai-sim-head" style="margin-bottom:6px">'
      + '<span class="ai-pill">相似需求差异</span><b>发现 ' + similar.length + ' 条可能重叠的需求</b></div>'
      + '<div class="ai-sim-body" style="margin-top:0">可以先看差异点，再决定是否继续提交新需求；如果确认重复，可取消本次新建并到已有需求里补充。不会阻止提交。</div>'
      + '</div>';
    body += similar.map(aqSimHTML).join("");
  }
  var suffix = (suggestions.find(function(s){ return s && s.field === "similar"; }) || {});
  var footText = (suffix.detail || "只给建议，不拦截提交");
  if(d.basis) footText = d.basis + " · " + footText;
  var foot = '<div class="ai-review-foot">' + esc(footText) + '</div>';
  host.innerHTML = '<div class="ai-precheck-wrap"><div class="ai-review-panel">' + head + body + foot + '</div></div>';
}

function aqFetch(){
  if(!aqState.host || !aqState.payload) return Promise.resolve(null);
  var seq = ++aqState.seq;
  aqState.busy = true;
  aqState.data = null;
  aqState.dismissed = {};
  aqState.simIgnored = {};
  aqRenderLoading();
  return API.post("/api/ai/demand-precheck", aqState.payload).then(function(d){
    if(seq !== aqState.seq) return d;
    aqState.busy = false;
    aqState.data = d || null;
    aqRenderData();
    return d;
  }).catch(function(err){
    if(seq !== aqState.seq) return null;
    aqState.busy = false;
    if(aqState.host){
      aqState.host.innerHTML = '<div class="ai-precheck-wrap"><div class="ai-review-panel">'
        + '<div class="ai-review-head">' + icon("ai", 14) + ' AI 提交前预审 <span class="sp"></span>'
        + '<span class="pc-hint">只给建议，不拦截提交</span></div>'
        + '<div class="ai-review-foot">' + esc(err && err.message || "预审暂时不可用") + ' · 不影响提交 '
        + '<button class="ai-link-btn" type="button" data-aq-retry>重试</button></div>'
        + '</div></div>';
    }
    return null;
  });
}

function onAqClick(e){
  var host = e.currentTarget;
  var btn;
  if(e.target.closest("[data-aq-retry]")){
    aqFetch();
    return;
  }
  if(e.target.closest("[data-aq-focussim]")){
    var wrap = host.querySelector("[data-aq-simwrap]");
    if(wrap && wrap.scrollIntoView) wrap.scrollIntoView({ block: "nearest" });
    return;
  }
  if((btn = e.target.closest("[data-aq-apply]"))){
    var i = Number(btn.getAttribute("data-aq-apply"));
    var d = aqState.data || {};
    var sug = (d.suggestions || [])[i];
    if(!sug) return;
    if(aqState.opts && typeof aqState.opts.onApply === "function"){
      aqState.opts.onApply(sug, d);
    }
    var item = host.querySelector('[data-aq-item="' + i + '"]');
    if(item){
      var acts = item.querySelector(".ai-ri-actions");
      if(acts) acts.innerHTML = '<span class="ai-ri-ok">' + icon("check", 13) + ' 已应用建议</span>';
    }
    return;
  }
  if((btn = e.target.closest("[data-aq-dismiss]"))){
    var di = Number(btn.getAttribute("data-aq-dismiss"));
    if(!aqState.dismissed[di]){
      aqState.dismissed[di] = true;
      aqRenderData();
      UI.toastAction("已忽略这条预审建议", "撤销", function(){
        delete aqState.dismissed[di];
        aqRenderData();
      }, "fs");
    }
    return;
  }
  if((btn = e.target.closest("[data-aq-simact]"))){
    var act = btn.getAttribute("data-aq-simact");
    var sid = btn.getAttribute("data-aq-simid");
    if(act === "ignore"){
      var skey = str(sid);
      if(!aqState.simIgnored[skey]){
        aqState.simIgnored[skey] = true;
        aqRenderData();
        UI.toastAction("已忽略这条相似提示", "撤销", function(){
          delete aqState.simIgnored[skey];
          aqRenderData();
        }, "fs");
      }
      return;
    }
    if(act === "view" || act === "link" || act === "merge"){
      if(aqState.opts && typeof aqState.opts.onViewSimilar === "function"){
        aqState.opts.onViewSimilar(sid);
      } else {
        navHref("#/demands?demand=" + encodeURIComponent(sid));
      }
    }
  }
}

function mountDemandPrecheck(opts){
  opts = opts || {};
  var dialog = opts.dialog;
  if(!dialog) return;
  var body = dialog.querySelector(".dq-body");
  if(!body) return;
  var host = body.querySelector("#aqPrecheck");
  if(!host){
    host = document.createElement("div");
    host.id = "aqPrecheck";
    var issueSec = body.querySelector("#dqIssueSec");
    if(issueSec && issueSec.parentNode === body) body.insertBefore(host, issueSec);
    else body.insertBefore(host, body.firstChild);
  }
  aqState.host = host;
  aqState.payload = opts.payload || null;
  aqState.opts = opts;
  aqState.data = null;
  aqState.seq++;
  if(!host.__aqBound){
    host.__aqBound = true;
    host.addEventListener("click", onAqClick);
  }
  var payload = opts.payload || {};
  if(!payload.reqId && (!payload.projectId || !payload.title)){
    aqState.data = null;
    host.innerHTML = "";
    return;
  }
  aqFetch();
}

/* ==================== 3. 测试失败 AI 分诊 ==================== */

var SEV_LABEL = { blocker: "致命", critical: "严重", major: "一般", minor: "轻微" };
var triageState = { seq: 0, wrap: null, opts: null, data: null };

function triageSevLabel(v){
  return SEV_LABEL[str(v)] || str(v) || "未指定";
}

function triageRenderLoading(wrap){
  wrap.innerHTML = '<div class="ai-triage-card">'
    + '<div class="ai-triage-head"><span class="ai-triage-title">' + icon("ai", 14) + ' 测试失败 AI 分诊 <em class="ai-ai-tag">规则</em></span></div>'
    + '<div class="ai-triage-body"><div class="ai-verdict">正在结合失败步骤、证据与历史记录初判原因…</div></div>'
    + '</div>';
}

function triageRender(){
  var wrap = triageState.wrap;
  var opts = triageState.opts;
  var d = triageState.data;
  if(!wrap) return;
  if(!d || typeof d !== "object"){
    wrap.innerHTML = '<div class="ai-triage-card">'
      + '<div class="ai-triage-head"><span class="ai-triage-title">' + icon("ai", 14) + ' 测试失败 AI 分诊 <em class="ai-ai-tag">规则</em></span></div>'
      + '<div class="ai-triage-body"><div class="ai-verdict">分诊没有返回结果，不影响手动填写缺陷。</div></div>'
      + '</div>';
    return;
  }
  if(d.found === false){
    wrap.innerHTML = '<div class="ai-triage-card">'
      + '<div class="ai-triage-head"><span class="ai-triage-title">' + icon("ai", 14) + ' 测试失败 AI 分诊 <em class="ai-ai-tag">规则</em></span></div>'
      + '<div class="ai-triage-body"><div class="ai-verdict">' + esc(d.suggestion || "没有找到这次执行记录，无法自动分诊。") + '</div></div>'
      + '<div class="ai-triage-foot"><span class="ai-triage-hint">' + esc(d.basis || "") + '</span><span class="sp"></span></div>'
      + '</div>';
    return;
  }
  var prefill = d.prefill || {};
  var confText = str(d.confidence || "");
  var confPct = confText.indexOf("中") === 0 ? 70 : (confText.indexOf("高") === 0 ? 90 : 35);
  var confColor = confPct >= 70 ? "var(--success)" : "var(--warning)";
  var evHTML = "";
  if(Array.isArray(d.evidence) && d.evidence.length){
    evHTML = '<div class="ai-ev-row"><span class="ai-ev-label">证据</span>'
      + d.evidence.slice(0, 8).map(function(ev){
        return '<span class="ai-ev-chip">' + esc(ev) + '</span>';
      }).join("")
      + '</div>';
  }
  var failed = Array.isArray(d.failedSteps) ? d.failedSteps : [];
  var stepsHTML = "";
  if(failed.length){
    stepsHTML = '<div class="ai-triage-steps">' + failed.map(function(s){
      var st = s.status === "blocked" ? "blocked" : "failed";
      var stText = st === "blocked" ? "阻塞" : "失败";
      return '<div class="ai-triage-step ' + (st === "blocked" ? "pass" : "fail") + '">'
        + '<span class="s-idx">' + esc(s.index != null ? s.index : "") + '</span>'
        + '<div class="s-main"><b>' + esc(s.action || ("步骤 " + (s.index || ""))) + '</b>'
          + (s.expected ? '<div class="s-expect">预期：' + esc(s.expected) + '</div>' : '')
          + (s.note ? '<div class="s-expect">实际：' + esc(s.note) + '</div>' : '')
        + '</div>'
        + '<span class="s-state">' + stText + '</span>'
        + '</div>';
    }).join("") + '</div>';
  }
  var simFailHTML = "";
  if(Array.isArray(d.similarFailures) && d.similarFailures.length){
    simFailHTML = '<div class="ai-suggest-box"><h4>历史相似失败</h4>'
      + d.similarFailures.slice(0, 4).map(function(r){
        var bits = [];
        if(r.createdAt) bits.push(fmtShortTime(r.createdAt));
        if(Array.isArray(r.sharedKeywords) && r.sharedKeywords.length) bits.push("共同关键词：" + r.sharedKeywords.join("、"));
        if(r.note) bits.push(r.note);
        return '<div class="ai-suggest-row"><b>' + esc(r.caseTitle || ("用例 " + (r.caseId || ""))) + '</b>'
          + '<span>' + esc(bits.join(" · ") || "曾出现相似失败") + '</span></div>';
      }).join("") + '</div>';
  }
  var simDefHTML = "";
  if(Array.isArray(d.similarDefects) && d.similarDefects.length){
    simDefHTML = '<div class="ai-triage-links">' + d.similarDefects.slice(0, 5).map(function(x){
      return '<button type="button" class="ai-triage-link" data-triage-href="' + esc(x.href || "") + '">'
        + icon("alert", 12) + '<span>' + esc(x.title || "相似缺陷") + '</span>'
        + '<span class="tag">' + esc(x.statusName || "") + (x.score != null ? " · 相似 " + Number(x.score) + "%" : "") + '</span>'
        + '</button>';
    }).join("") + '</div>';
  }
  var body = ''
    + '<div class="ai-verdict">' + esc(d.suggestion || "根据本次失败记录给出初步判断，请核对后预填缺陷。") + '</div>'
    + '<div class="ai-conf-bar"><span>置信度</span>'
      + '<span class="ai-conf-track" style="display:inline-block;vertical-align:middle"><span class="ai-conf-fill" style="display:block;width:' + confPct + '%;background:' + confColor + '"></span></span>'
      + '<span>' + esc(confText || "低") + '</span></div>'
    + evHTML
    + '<div class="ai-suggest-box"><h4>建议缺陷草稿 <em class="ai-ai-tag">AI 建议</em></h4>'
      + '<div class="ai-suggest-row"><b>标题</b><span>' + esc(prefill.title || "—") + '</span></div>'
      + '<div class="ai-suggest-row"><b>严重度</b><span>' + esc(triageSevLabel(prefill.severity)) + '</span></div>'
      + '<div class="ai-suggest-row"><b>发现环境</b><span>' + esc(prefill.environment || "—") + '</span></div>'
      + '<div class="ai-suggest-row"><b>补充说明</b><span>' + esc(prefill.note || "—") + '</span></div>'
      + '</div>'
    + stepsHTML
    + simFailHTML
    + simDefHTML;
  wrap.innerHTML = '<div class="ai-triage-card">'
    + '<div class="ai-triage-head"><span class="ai-triage-title">' + icon("ai", 14) + ' 测试失败 AI 分诊'
      + (d.caseTitle ? ' · ' + esc(d.caseTitle) : '') + ' <em class="ai-ai-tag">规则</em></span></div>'
    + '<div class="ai-triage-body">' + body + '</div>'
    + '<div class="ai-triage-foot">'
      + '<span class="ai-triage-hint" title="' + esc(d.basis || "") + '">' + esc(d.basis || "") + '</span>'
      + '<span class="sp"></span>'
      + '<button class="ai-mini-btn primary" type="button" data-triage-prefill>按分诊预填缺陷</button>'
    + '</div>'
    + '</div>';
}

function onTriageClick(e){
  var wrap = triageState.wrap;
  if(!wrap) return;
  var btn;
  if((btn = e.target.closest("[data-triage-prefill]"))){
    var d = triageState.data || {};
    var pre = d.prefill || {};
    if(triageState.opts && typeof triageState.opts.onPrefill === "function"){
      triageState.opts.onPrefill(pre, d);
      toast("已按分诊预填空白字段，请核对后再新建缺陷", "fs");
    }
    return;
  }
  if((btn = e.target.closest("[data-triage-href]"))){
    var href = btn.getAttribute("data-triage-href");
    if(href) navHref(href);
  }
}

function mountFailureTriage(opts){
  opts = opts || {};
  var dialog = opts.dialogEl;
  if(!dialog) return;
  var stack = dialog.querySelector(".stack");
  if(!stack) return;
  var wrap = stack.querySelector(".ai-triage-wrap");
  if(!wrap){
    wrap = document.createElement("div");
    wrap.className = "ai-triage-wrap";
    var desc = stack.querySelector("#caseDefectDesc");
    if(desc && desc.parentNode === stack) stack.insertBefore(wrap, desc.nextSibling);
    else stack.insertBefore(wrap, stack.firstChild);
  }
  triageState.wrap = wrap;
  triageState.opts = opts;
  triageState.data = null;
  var seq = ++triageState.seq;
  if(!wrap.__aiTriageBound){
    wrap.__aiTriageBound = true;
    wrap.addEventListener("click", onTriageClick);
  }
  if(!opts.caseId) return;
  triageRenderLoading(wrap);
  API.post("/api/ai/failure-triage", { caseId: opts.caseId, runId: opts.runId || "" }).then(function(d){
    if(seq !== triageState.seq) return;
    if(!wrap.isConnected){ triageState.data = null; return; }
    triageState.data = d || null;
    triageRender();
  }).catch(function(err){
    if(seq !== triageState.seq) return;
    if(!wrap.isConnected) return;
    triageState.data = null;
    wrap.innerHTML = '<div class="ai-triage-card">'
      + '<div class="ai-triage-head"><span class="ai-triage-title">' + icon("ai", 14) + ' 测试失败 AI 分诊 <em class="ai-ai-tag">规则</em></span></div>'
      + '<div class="ai-triage-body"><div class="ai-verdict">' + esc(err && err.message || "分诊暂时不可用") + '，不影响手动填写缺陷。</div></div>'
      + '</div>';
  });
}

/* ==================== 4. 提测单自动起草 ==================== */

var TRT_FIELDS = { note: "提测说明", focus: "测试重点", regression: "回归范围" };
var trtState = { host: null };

function trtScopeChips(scope){
  scope = scope || {};
  var chips = [];
  chips.push('<span class="ai-trt-chip">工作项 ' + Number(scope.taskCount || 0) + '</span>');
  chips.push('<span class="ai-trt-chip">需求 ' + Number(scope.featureCount || 0) + '</span>');
  chips.push('<span class="ai-trt-chip">缺陷 ' + Number(scope.bugCount || 0) + '</span>');
  if(Array.isArray(scope.plans) && scope.plans.length) chips.push('<span class="ai-trt-chip">测试计划 ' + scope.plans.length + ' 个</span>');
  chips.push('<span class="ai-trt-chip">计划用例 ' + Number(scope.planCaseCount || 0) + '</span>');
  chips.push('<span class="ai-trt-chip">已有提测 ' + Number(scope.submissionCount || 0) + ' 轮</span>');
  (Array.isArray(scope.modules) ? scope.modules : []).slice(0, 8).forEach(function(m){
    chips.push('<span class="ai-trt-chip">' + esc(m) + '</span>');
  });
  return chips.join("");
}

function trtRender(host){
  var st = host && host.__trt;
  if(!st) return;
  var d = st.data;
  if(!d || typeof d !== "object"){
    host.innerHTML = '';
    return;
  }
  var src = st.draft;
  if(!src) return;
  var scope = st.scope || (d.generated && d.generated.scope) || (d.saved && d.saved.scope) || {};
  var recips = st.recipients || [];
  var saved = d.saved;
  var recHTML = recips.length
    ? '<div class="ai-trt-field"><label>收件人建议（勾选会同步到提测面板）</label>'
      + recips.map(function(r){
        var checked = !!(st.state && st.state.users && st.state.users[r.userId]);
        return '<label class="ai-trt-recip"><input type="checkbox" data-trt-recip="' + esc(r.userId) + '"' + (checked ? " checked" : "") + ' />'
          + '<span><b>' + esc(r.name || r.userId) + '</b>'
          + '<span class="why">' + esc(r.reason || "建议纳入提测通知") + '</span></span></label>';
      }).join("") + '</div>'
    : '';
  var footHint = saved && saved.updatedAt
    ? '已保存到版本提测信息（' + esc(fmtShortTime(saved.updatedAt)) + '）；发送前仍以提测面板为准'
    : '规则起草，只写入提测草稿；发送前仍需你在提测面板确认';
  host.innerHTML = '<div class="ai-trt-card">'
    + '<div class="ai-trt-head">'
      + '<span class="ai-trt-title">' + icon("ai", 14) + ' 提测单内容建议 <em class="ai-ai-tag">规则</em></span>'
      + '<span class="sp" style="flex:1 1 auto"></span>'
      + '<button class="ai-link-btn" type="button" data-trt-regen>重新起草</button>'
    + '</div>'
    + '<div class="ai-trt-body">'
      + '<div><label style="display:block;margin-bottom:4px;font-size:11px;font-weight:600;color:var(--text-3)">版本范围</label>'
        + '<div class="ai-trt-scope">' + trtScopeChips(scope) + '</div></div>'
      + Object.keys(TRT_FIELDS).map(function(k){
        return '<div class="ai-trt-field"><label for="aiTrt_' + k + '">' + esc(TRT_FIELDS[k]) + '</label>'
          + '<textarea id="aiTrt_' + k + '" data-trt-field="' + k + '" maxlength="1000">' + esc(src[k] || "") + '</textarea></div>';
      }).join("")
      + recHTML
    + '</div>'
    + '<div class="ai-trt-foot">'
      + '<span class="ai-trt-hint">' + footHint + '</span>'
      + '<span class="sp"></span>'
      + '<button class="ai-mini-btn" type="button" data-trt-fill>写入补充说明</button>'
      + '<button class="ai-mini-btn primary" type="button" data-trt-save>保存起草</button>'
    + '</div>'
    + '</div>';
}

function trtApplyDraftFrom(data, preferGenerated){
  var st = trtState.host && trtState.host.__trt;
  if(!st) return;
  var src = (!preferGenerated && data.saved) ? data.saved : (data.generated || data.saved);
  if(!src) return;
  st.draft = {
    note: str(src.note), focus: str(src.focus), regression: str(src.regression)
  };
  st.scope = (src.scope && typeof src.scope === "object" && Object.keys(src.scope).length)
    ? src.scope : ((data.generated && data.generated.scope) || {});
  var prevChecked = {};
  (st.recipients || []).forEach(function(r){ prevChecked[r.userId] = r.checked; });
  var srcRecips = Array.isArray(src.recipients) && src.recipients.length
    ? src.recipients : (Array.isArray(data.generated && data.generated.recipients) ? data.generated.recipients : []);
  st.recipients = srcRecips.map(function(r){
    var uid = str(r.userId || r.id || r.name);
    return { userId: uid, name: r.name || "", reason: r.reason || "", checked: prevChecked[uid] != null ? prevChecked[uid] : !!(st.state && st.state.users && st.state.users[uid]) };
  });
  if(!st.notePrefilled && st.layer && st.layer.isConnected){
    var subNote = st.layer.querySelector("[data-sub-note]");
    if(subNote && !String(subNote.value || "").trim() && st.draft.note.trim()){
      subNote.value = st.draft.note;
      if(st.state) st.state.note = st.draft.note;
      if(typeof st.sync === "function"){ try{ st.sync(); }catch(e){ /* noop */ } }
      st.notePrefilled = true;
    }
  }
}

function trtLoad(host, force, preferGenerated){
  var st = host && host.__trt;
  if(!st) return Promise.resolve(null);
  if(st.loading) return st.promise || Promise.resolve(null);
  if(!force && st.data){ trtRender(host); return Promise.resolve(st.data); }
  st.loading = true;
  var seq = ++st.seq;
  if(!st.data){
    host.innerHTML = '<div class="ai-trt-card"><div class="ai-trt-head">'
      + '<span class="ai-trt-title">' + icon("ai", 14) + ' 提测单内容建议 <em class="ai-ai-tag">规则</em></span></div>'
      + '<div class="ai-trt-body"><div class="ai-trt-hint">正在按版本范围、变更工作项与影响模块起草提测说明…</div></div></div>';
  }
  st.promise = API.get("/api/ai/test-request-draft", { versionId: st.versionId }).then(function(d){
    if(seq !== st.seq) return d;
    st.loading = false;
    if(!host.isConnected) return d;
    st.data = d || null;
    if(d) trtApplyDraftFrom(d, preferGenerated);
    trtRender(host);
    return d;
  }).catch(function(err){
    if(seq !== st.seq) return null;
    st.loading = false;
    if(!host.isConnected) return null;
    host.innerHTML = '<div class="ai-trt-card"><div class="ai-trt-head">'
      + '<span class="ai-trt-title">' + icon("ai", 14) + ' 提测单内容建议 <em class="ai-ai-tag">规则</em></span>'
      + '<span class="sp" style="flex:1 1 auto"></span>'
      + '<button class="ai-link-btn" type="button" data-trt-regen>重试</button></div>'
      + '<div class="ai-trt-body"><div class="ai-trt-hint">' + esc(err && err.message || "起草暂时不可用") + '，不影响手动填写提测说明。</div></div></div>';
    return null;
  });
  return st.promise;
}

function trtFillNote(host){
  var st = host && host.__trt;
  if(!st || !st.draft) return;
  var layer = st.layer;
  if(!layer) return;
  var ta = layer.querySelector("[data-sub-note]");
  var note = str(st.draft.note);
  var apply = function(){
    if(ta){
      ta.value = note;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if(st.state) st.state.note = note;
    if(typeof st.sync === "function"){ try{ st.sync(); }catch(e){ /* noop */ } }
    toast("已写入提测补充说明，可继续编辑后再提交", "fs");
  };
  if(!ta){ apply(); return; }
  if(String(ta.value || "").trim() && String(ta.value || "").trim() !== note.trim()){
    UI.showConfirm({
      title: "覆盖提测补充说明？",
      msg: "提测面板里已有你填写的补充说明，写入会用 AI 起草内容替换；不会自动提交。",
      okText: "覆盖写入", cancelText: "保留原文"
    }).then(function(ok){ if(ok) apply(); });
    return;
  }
  apply();
}

function trtSave(host){
  var st = host && host.__trt;
  if(!st || !st.draft) return;
  var recips = (st.recipients || []).filter(function(r){ return r.checked; }).map(function(r){
    return { userId: r.userId, name: r.name, reason: r.reason };
  });
  var body = {
    versionId: st.versionId,
    note: str(st.draft.note),
    focus: str(st.draft.focus),
    regression: str(st.draft.regression),
    recipients: recips,
    scope: st.scope || {},
    source: "ai"
  };
  var btn = host.querySelector("[data-trt-save]");
  if(btn) btn.disabled = true;
  API.post("/api/ai/test-request-draft", body).then(function(res){
    if(btn) btn.disabled = false;
    if(res){
      st.data = res;
      if(res.saved) st.data.saved = res.saved;
    }
    toast("已保存到版本提测信息", "fs");
    trtRender(host);
  }).catch(function(err){
    if(btn) btn.disabled = false;
    toast(err && err.message || "保存失败，请稍后重试", "warn");
  });
}

function onTrtClick(e){
  var host = e.currentTarget;
  var btn;
  if(e.target.closest("[data-trt-regen]")){
    trtLoad(host, true, true);
    return;
  }
  if(e.target.closest("[data-trt-fill]")){
    trtFillNote(host);
    return;
  }
  if(e.target.closest("[data-trt-save]")){
    trtSave(host);
    return;
  }
}

function onTrtInput(e){
  var host = e.currentTarget;
  var st = host && host.__trt;
  if(!st || !st.draft) return;
  var ta = e.target.closest("[data-trt-field]");
  if(ta){
    st.draft[ta.getAttribute("data-trt-field")] = ta.value;
  }
}

function onTrtChange(e){
  var host = e.currentTarget;
  var st = host && host.__trt;
  if(!st) return;
  var cb = e.target.closest("[data-trt-recip]");
  if(!cb) return;
  var uid = cb.getAttribute("data-trt-recip");
  var on = !!cb.checked;
  (st.recipients || []).forEach(function(r){ if(r.userId === uid) r.checked = on; });
  var layer = st.layer;
  if(layer){
    var subCb = layer.querySelector('[data-sub-user="' + (window.CSS && CSS.escape ? CSS.escape(uid) : uid) + '"]');
    if(subCb && subCb !== cb){
      subCb.checked = on;
      if(st.state){
        if(!st.state.users) st.state.users = {};
        st.state.users[uid] = on;
      }
      if(typeof st.sync === "function"){ try{ st.sync(); }catch(err){ /* noop */ } }
    }
  }
}

function onLayerSubUserChange(e){
  var host = trtState.host;
  if(!host || !host.isConnected) return;
  var cb = e.target.closest && e.target.closest("[data-sub-user]");
  if(!cb) return;
  var st = host.__trt;
  if(!st) return;
  var uid = cb.getAttribute("data-sub-user");
  var on = !!cb.checked;
  (st.recipients || []).forEach(function(r){ if(r.userId === uid) r.checked = on; });
  var sugCb = host.querySelector('[data-trt-recip="' + (window.CSS && CSS.escape ? CSS.escape(uid) : uid) + '"]');
  if(sugCb) sugCb.checked = on;
}

function mountTestRequestDraft(opts){
  opts = opts || {};
  var layer = opts.layer;
  if(!layer) return;
  var body = layer.querySelector(".sheet-body");
  if(!body) return;
  var host = body.querySelector("#aiTrtHost");
  if(!host){
    host = document.createElement("div");
    host.id = "aiTrtHost";
    body.appendChild(host);
  }
  var prev = host.__trt;
  host.__trt = {
    versionId: opts.versionId,
    layer: layer,
    state: opts.state || {},
    sync: opts.sync || null,
    data: prev && prev.data,
    draft: null,
    recipients: [],
    scope: null,
    seq: 0,
    loading: false,
    promise: null,
    notePrefilled: prev ? prev.notePrefilled : false
  };
  trtState.host = host;
  if(!host.__aiTrtBound){
    host.__aiTrtBound = true;
    host.addEventListener("click", onTrtClick);
    host.addEventListener("input", onTrtInput);
    host.addEventListener("change", onTrtChange);
    layer.addEventListener("change", onLayerSubUserChange);
  }
  trtLoad(host, true, false);
}

/* ==================== 5. 通知中心未读 AI 摘要 ==================== */

var digestState = { seq: 0, timer: null, host: null, opts: null, data: null };

function digestHost(){
  var box = document.getElementById("messagesBody");
  if(!box) return null;
  var view = box.closest(".view");
  if(view && !view.classList.contains("on")) return null;
  var host = box.querySelector("#aiMsgDigest");
  if(!host){
    host = document.createElement("div");
    host.id = "aiMsgDigest";
    var layout = box.querySelector(".msg-layout");
    if(layout && layout.parentNode === box) box.insertBefore(host, layout);
    else return null;
  }
  if(!host.__aiDigestBound){
    host.__aiDigestBound = true;
    host.addEventListener("click", onDigestClick);
  }
  return host;
}

function digestItemHTML(it){
  var prio = it.priority === "high" ? "high" : it.priority === "medium" ? "mid" : it.priority === "low" ? "low" : "";
  var meta = [];
  if(it.reason) meta.push(it.reason);
  if(it.unreadCount) meta.push("未读 " + it.unreadCount + " 条");
  if(it.latestAt) meta.push(fmtShortTime(it.latestAt));
  if(it.type) meta.push(it.type);
  return '<div class="ai-digest-item">'
    + '<span class="ai-prio-dot ' + prio + '" aria-hidden="true"></span>'
    + '<div class="ai-di-main">'
      + '<div class="ai-di-line"><b>' + esc(it.title || "未读事项") + '</b>'
      + (it.summary ? ' · ' + esc(it.summary) : '') + '</div>'
      + (meta.length ? '<div class="ai-di-meta"><span>' + esc(meta.join(" · ")) + '</span></div>' : '')
    + '</div>'
    + '<div class="ai-di-actions">'
      + (it.href ? '<button class="ai-mini-btn primary" type="button" data-digest-href="' + esc(it.href) + '">查看</button>' : '')
    + '</div>'
    + '</div>';
}

function digestRender(){
  var host = digestState.host;
  if(!host) return;
  var data = digestState.data;
  if(!data || data.muted || !Number(data.totalUnread || 0) || !Array.isArray(data.items) || !data.items.length){
    host.innerHTML = "";
    return;
  }
  var items = data.items.slice(0, 3);
  var total = Number(data.totalUnread || 0);
  var remaining = Number(data.remainingCount || 0);
  var head = '<div class="ai-digest-head">'
    + '<span class="ai-brief-ic" aria-hidden="true">' + icon("ai", 15) + '</span>'
    + '<div class="ai-digest-tx">'
      + '<div class="ai-digest-title">AI 摘要 · ' + total + ' 条未读 → ' + items.length + ' 件事 <span class="ai-pill">AI 只读生成</span></div>'
      + '<div class="ai-digest-sub">' + esc(data.summaryText || "按优先级整理，点「查看」直达对应消息") + '</div>'
    + '</div>'
    + '<div class="ai-digest-actions">'
      + '<button class="ai-mini-btn" type="button" data-digest-refresh>刷新</button>'
    + '</div>'
    + '</div>';
  var foot = '<div class="ai-digest-foot">'
    + '<span>' + esc(data.basis || "依据当前未读消息做规则归类，只读生成") + '</span>'
    + '<span class="sp"></span>'
    + (remaining > 0 ? '<span>还有 <b>' + remaining + '</b> 条未读已折叠</span>' : '')
    + '<span>只读生成，不改变已读状态</span>'
    + '<button class="ai-link-btn" type="button" data-ai-digest-snooze>今天不再提醒</button>'
    + '</div>';
  host.innerHTML = '<div class="ai-digest-card">' + head
    + items.map(digestItemHTML).join("")
    + foot + '</div>';
}

function loadDigest(host){
  var seq = ++digestState.seq;
  API.get("/api/ai/message-digest").then(function(d){
    if(seq !== digestState.seq) return;
    if(!host.isConnected){ return; }
    digestState.host = host;
    digestState.data = d || null;
    digestRender();
  }).catch(function(){
    if(seq !== digestState.seq) return;
    if(host && host.isConnected) host.innerHTML = "";
  });
}

function renderMessageDigest(opts){
  opts = opts || {};
  if(digestState.timer) clearTimeout(digestState.timer);
  digestState.opts = opts;
  digestState.timer = setTimeout(function(){
    digestState.timer = null;
    var host = digestHost();
    if(!host) return;
    digestState.host = host;
    loadDigest(host);
  }, 60);
}

function onDigestClick(e){
  var host = digestState.host || (e.currentTarget && e.currentTarget.closest && e.currentTarget);
  var btn;
  if(e.target.closest("[data-digest-refresh]")){
    if(host) loadDigest(host);
    return;
  }
  if(e.target.closest("[data-ai-digest-snooze]")){
    var btn2 = e.target.closest("[data-ai-digest-snooze]");
    btn2.disabled = true;
    API.post("/api/ai/message-digest/snooze", {}).then(function(){
      if(digestState.host) digestState.host.innerHTML = "";
      digestState.data = null;
      UI.toastAction("今天不再显示未读摘要，消息列表不受影响", "撤销", function(){
        API.post("/api/ai/message-digest/snooze", { action: "clear" }).then(function(){
          var dhost = digestState.host && digestState.host.isConnected ? digestState.host : digestHost();
          if(dhost){
            digestState.host = dhost;
            loadDigest(dhost);
          }
        }).catch(function(ex){
          toast((ex && ex.message) || "撤销失败，请稍后重试", "warn");
        });
      }, "fs");
    }).catch(function(err){
      btn2.disabled = false;
      toast(err && err.message || "操作失败，请稍后重试", "warn");
    });
    return;
  }
  if((btn = e.target.closest("[data-digest-href]"))){
    var href = btn.getAttribute("data-digest-href");
    if(digestState.opts && typeof digestState.opts.onOpenHref === "function"){
      digestState.opts.onOpenHref(href);
      return;
    }
    navHref(href);
  }
}

/* ==================== 全局绑定与导出 ==================== */

var globalBound = false;
function bindGlobal(){
  if(globalBound) return;
  globalBound = true;
  window.addEventListener("ds:ai-ask", function(e){
    var d = e && e.detail;
    var prefill = typeof d === "string" ? d : (d && d.prefill) || "";
    askAssistant(prefill, { send: !!(d && d.send) });
  });
  window.addEventListener("ds:refresh-mine", function(){
    if(briefHostExists() && briefState.active) fetchBrief(true);
  });
  window.addEventListener("ds:task-saved", function(){
    if(briefHostExists() && briefState.active) fetchBrief(true);
  });
  window.addEventListener("ds:view-change", function(e){
    if(e && e.detail && e.detail.view === "mine"){
      var host = document.getElementById("mineBriefAi");
      if(host && briefState.active) fetchBrief(false);
    }
  });
}

function initAiStage1(){
  bindGlobal();
}

export {
  initAiStage1, mountMineBrief, mountDemandPrecheck, mountFailureTriage,
  mountTestRequestDraft, renderMessageDigest, navHref, askAssistant
};
