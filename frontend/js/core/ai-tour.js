/* core/ai-tour.js · AI 首次引导：能力地图欢迎卡 + 分步高亮（原型 2026-12-03）
   每个用户在每个空间只自动弹一次（localStorage sl-ai-tour-v1:<用户>:<空间>）；
   ?ai-tour=1 强制欢迎卡，?ai-tour=2 直接进分步。
   能力状态以 /api/ai/capabilities 为准：不可用入口置灰，分步指引自动跳过对应步骤；
   欢迎卡 / 分步层固定在 188 / 190——高于抽屉(120)与助手(115)、低于弹窗(200)，
   放弃改动确认框等弹窗仍能盖在引导之上正常操作。 */

import { get, load, ready, snapshot } from "./ai-actions.js";
import { closeAssistant, isAssistantEnabled, openAssistantWith } from "./assistant.js";
import { $ } from "./dom.js";
import { icon } from "./icons.js";
import { isMobile } from "./layout.js";
import { showView } from "./router.js";
import { rt } from "./state.js";
import { openTaskDrawer, tryCloseTaskDrawer } from "./task-drawer.js";
import { esc, toast } from "./ui.js";
import { loadView } from "./view-loader.js";

var SEEN_PREFIX = "sl-ai-tour-v1:";
var SOURCE_LABEL = { team: "团队 AI", workspace: "空间 AI", personal: "我的 API Key", none: "未启用" };

var DOC_CAPS = ["reqdoc.split", "reqdoc.audit", "reqdoc.summary", "reqdoc.ask", "reqdoc.selection", "reqdoc.compose", "reqdoc.refresh", "reqdoc.toc", "reqdoc.format"];
var CASE_CAPS = ["reqdoc.testcases", "case.intent", "case.steps"];

var CARDS = [
  {
    key: "assistant", step: "assistant", icon: "ai",
    name: "随时问 · 问沙漏", where: "右下角 ✦ · 任意页面",
    what: "问待办、问版本；一句话建任务、提需求、移列、补工时",
    need: ["assistant.chat"]
  },
  {
    key: "form", step: "form", icon: "checklist",
    name: "填表补全", where: "新建需求 / 工作项 / 缺陷 · 标题栏",
    what: "按项目与标题生成描述、验收标准、完成标准、复现步骤",
    need: ["field.form_draft", "field.acceptance", "field.task_done"]
  },
  {
    key: "doc", step: "doc", icon: "docW",
    name: "文档处理", where: "需求文档 · 编辑页工具条",
    what: "拆成工作项、选区改写、完成度检查、只问这篇文档",
    need: DOC_CAPS
  },
  {
    key: "cases", step: "doc", icon: "check",
    name: "生成用例", where: "文档页 / 测试用例 · AI",
    what: "从文档或需求生成可勾选的用例与执行步骤草稿",
    need: CASE_CAPS
  },
  {
    key: "review", step: "review", icon: "stats",
    name: "复盘与交付", where: "工作回顾 / 交付说明",
    what: "按本周统计起草周报；按发布事实生成对外摘要",
    need: ["report.weekly", "release.summary", "report.team_draft"]
  },
  {
    key: "settings", step: "settings", icon: "settings", always: true,
    name: "能力与额度", where: "个人设置 → AI 设置",
    what: "团队 AI 或我的 Key、总开关、今日剩余次数", need: []
  }
];

var STEPS = [
  {
    key: "assistant", sel: ["#aiPanel"],
    title: "右下角：随时问，也能动手办",
    body: "问「我有哪些逾期的工作项」「这个版本能发了吗」只查数据、不耗额度；建任务、提需求、移列、补工时这类写操作，先生成卡片，你确认后才执行。",
    hint: "入口：右下角 ✦ · 页面右上角「问沙漏」也能打开",
    prep: function(){ openAssistantWith(""); }
  },
  {
    key: "form", sel: ["[data-ai-form-btn]"],
    title: "填表：标题写好，AI 补全剩下的",
    body: "新建需求、工作项或缺陷时，选好项目、填好标题，点标题栏的「AI 补全」。草稿逐字段列出，可以只采用空字段，不会覆盖已填内容，也不会自动保存。",
    hint: "入口：表单标题栏「AI 补全」",
    prep: prepForm
  },
  {
    key: "doc", sel: ["#reqDocAiBtn", "#reqDocReader [data-rrd-ai]", ".reqdoc-ai"],
    title: "文档：拆工作项、改写、查完成度",
    body: "工具条里可以把正文拆成工作项、对选中段落改写 / 缩写 / 续写、检查功能点是否都有工作项覆盖；还能只针对这篇文档提问并带章节引用。生成测试用例也在这条工具条上。",
    hint: "入口：需求文档 → 编辑页工具条",
    prep: prepDoc
  },
  {
    key: "review", sel: ["#btnAiReport"],
    title: "复盘与交付：周报、发布摘要",
    body: "周回顾里一键起草「本周总结与下周关注」，数字只引用统计、不新增；交付说明里可按已记录的发布事实生成对外摘要。产出都是可编辑草稿。",
    hint: "入口：周回顾切到「我」→「生成周报」",
    prep: prepReview
  },
  {
    key: "settings", sel: ["#me-ai .ai-switch", "#me-ai .panel-head", "#me-ai"],
    title: "能力与额度：在这里看和改",
    body: "个人设置 → AI 设置：当前用团队 AI 还是我的 Key、今日剩余次数、总开关都在这里。关掉右下角悬浮入口，不影响文档、表单、周报里的 AI。",
    hint: "入口：个人设置 → AI 设置",
    prep: prepSettings
  },
  {
    key: "final", final: true, sel: null,
    title: "轮到你了",
    body: "先试一个最常见的：让助手查一下你今天要到期的工作项。查询类问题不调用模型、不消耗额度。",
    hint: "",
    note: "以后想重看：助手面板右上角「AI 能做什么」，或 个人设置 → AI 设置「重播 AI 引导」"
  }
];

var PROMPTS = [
  "我有哪些逾期的工作项？",
  "这个版本能发了吗？",
  "把「登录页改版」拆一个开发任务"
];

var seq = 0;
var tourIndex = 0;
var lastFocus = null;
var settleTimer = null;
var placeToken = 0;
var bound = false;

/* ==================== 能力状态 ==================== */

function capState(ids){
  var v = snapshot();
  var any = false, known = false, reason = "", quota = null;
  for(var i = 0; i < ids.length; i++){
    var c = get(ids[i]);
    if(!c) continue;
    known = true;
    if(c.available !== false){
      any = true;
      if(c.remainingToday != null && (quota == null || c.remainingToday < quota)) quota = c.remainingToday;
    }else if(!reason){
      reason = c.unavailableReason || "当前不可用";
    }
  }
  /* 旧后端没有这些能力 id 时不让入口凭空消失，按可用处理 */
  if(!known && v && v.aiReady && ids.length) return { available: true, reason: "", quota: null };
  return { available: any, reason: reason, quota: quota };
}

function cardState(card){
  var v = snapshot();
  if(!v) return { available: false, reason: "暂时读不到 AI 能力清单", quota: null };
  if(!v.aiReady) return { available: false, reason: "AI 未启用", quota: null };
  if(card.always) return { available: true, reason: "", quota: null };
  return capState(card.need);
}

function cardStateText(card){
  var st = cardState(card);
  if(st.available){
    return st.quota == null ? "可用" : ("可用 · 今日剩余 " + st.quota + " 次");
  }
  return st.reason ? ("暂不可用 · " + st.reason) : "暂不可用";
}

function stepAvailable(key){
  if(key === "settings") return !!snapshot() && snapshot().aiReady;
  return CARDS.some(function(c){ return c.step === key && cardState(c).available; });
}

function stepsNow(){
  return STEPS.filter(function(st){
    if(st.final) return true;
    if(st.key === "assistant" && !isAssistantEnabled()) return false;
    return stepAvailable(st.key);
  });
}

/* ==================== 持久化 ==================== */

function seenKey(){
  var u = rt.currentUser || {};
  var w = rt.currentWs || {};
  var uid = u.id || u.userId || u.username || "anon";
  var ws = w.id || window.CURRENT_WORKSPACE || "default";
  return SEEN_PREFIX + uid + ":" + ws;
}
function seen(){
  try{ return localStorage.getItem(seenKey()) === "1"; }catch(e){ return false; }
}
function markSeen(){
  try{ localStorage.setItem(seenKey(), "1"); }catch(e){ /* 受限环境忽略 */ }
}

/* ==================== 层协调 ==================== */

function shown(el){
  return !!el && !el.hidden && el.getBoundingClientRect().width > 0;
}
function versionOverlayOpen(){
  return shown($("welcomeMask")) || shown($("tourMask"));
}
function lock(on){
  document.body.classList.toggle("ait-lock", !!on);
}

/* ==================== DOM ==================== */

function markup(){
  return ''
    + '<div id="aiOnbMask" class="ait-welcome-mask" hidden>'
    + '<div class="ait-welcome" id="aiOnbCard" role="dialog" aria-modal="true" aria-labelledby="aiOnbTitle"></div>'
    + '</div>'
    + '<div id="aiTourMask" class="ait-tour-mask" hidden>'
    + '<div class="ait-tour-box" id="aiTourBox" hidden></div>'
    + '<div class="ait-card" id="aiTourCard" role="dialog" aria-modal="true" aria-labelledby="aiTourTitle">'
    + '<div class="ait-card-head"><span id="aiTourStep"></span><span class="ait-dots" id="aiTourDots"></span>'
    + '<button class="ait-skip" type="button" data-ai-tour-skip>跳过 ✕</button></div>'
    + '<div class="ait-card-title" id="aiTourTitle"></div>'
    + '<div class="ait-card-body" id="aiTourBody"></div>'
    + '<div class="ait-hint" id="aiTourHint" hidden></div>'
    + '<div class="ait-chips" id="aiTourChips" hidden></div>'
    + '<div class="ait-nav"><button class="btn" type="button" id="aiTourPrev" data-ai-tour-prev>← 上一步</button>'
    + '<span class="sp"></span><button class="btn primary" type="button" id="aiTourNext" data-ai-tour-next>下一步 →</button></div>'
    + '<div class="ait-card-note" id="aiTourNote"></div>'
    + '</div></div>';
}

/* ==================== 欢迎卡 ==================== */

function capCardHtml(card){
  var st = cardState(card);
  return '<button class="ait-cap' + (st.available ? "" : " off") + '" type="button" data-ai-card="' + esc(card.key) + '"'
    + (st.available ? "" : ' aria-disabled="true"') + '>'
    + '<span class="ait-cap-ic">' + icon(card.icon, 16) + '</span>'
    + '<span class="ait-cap-main">'
    + '<span class="ait-cap-top"><b>' + esc(card.name) + '</b><span class="ait-cap-arrow">→</span></span>'
    + '<span class="ait-cap-where">' + esc(card.where) + '</span>'
    + '<span class="ait-cap-what">' + esc(card.what) + '</span>'
    + '<span class="ait-cap-state ' + (st.available ? "ok" : "bad") + '">' + esc(cardStateText(card)) + '</span>'
    + '</span></button>';
}

function mapHtml(v){
  var avail = 0;
  CARDS.forEach(function(c){ if(cardState(c).available) avail++; });
  var off = CARDS.length - avail;
  var source = v.aiSourceName || SOURCE_LABEL[v.aiSource] || "AI 来源";
  return ''
    + '<div class="ait-head">'
    + '<div class="ait-head-ic">' + icon("ai", 20) + '</div>'
    + '<div class="ait-head-tx">'
    + '<div class="ait-title" id="aiOnbTitle">AI 已经在你身边 <span class="ait-badge">约 1 分钟</span></div>'
    + '<div class="ait-sub">不用记入口：下面 ' + CARDS.length + ' 个地方都能用 AI。点任意卡片直达说明，也可以直接跳过。</div>'
    + '</div>'
    + '<button class="ait-x" type="button" data-ai-tour-skip aria-label="关闭">×</button>'
    + '</div>'
    + '<div class="ait-meta">'
    + '<span class="ait-chip source">' + esc(source) + '</span>'
    + '<span class="ait-chip">' + avail + ' / ' + CARDS.length + ' 项可用</span>'
    + (off ? '<span class="ait-chip warn">' + off + ' 项暂不可用，指引会自动跳过</span>' : "")
    + '</div>'
    + '<div class="ait-grid">' + CARDS.map(capCardHtml).join("") + '</div>'
    + '<div class="ait-trust">' + icon("shield", 14)
    + '<span><b>AI 只出草稿。</b>写操作要你在卡片上确认后才执行；查询待办不调用模型、不消耗额度。能看到的数据和你本人的权限一致。</span></div>'
    + '<div class="ait-foot">'
    + '<button class="ait-link" type="button" data-ai-tour-skip>跳过，先自己逛逛</button>'
    + '<span class="sp"></span>'
    + '<span class="ait-note">跳过或完成后不再自动弹出</span>'
    + '<button class="btn primary lg" type="button" data-ai-tour-start>开始 1 分钟指引 →</button>'
    + '</div>';
}

function degradedHtml(){
  return ''
    + '<div class="ait-head">'
    + '<div class="ait-head-ic">' + icon("ai", 20) + '</div>'
    + '<div class="ait-head-tx">'
    + '<div class="ait-title" id="aiOnbTitle">AI 还没启用</div>'
    + '<div class="ait-sub">启用后，下面这些入口会自动出现在日常页面里；配置完成前不会发起任何 AI 请求。</div>'
    + '</div>'
    + '<button class="ait-x" type="button" data-ai-tour-skip aria-label="关闭">×</button>'
    + '</div>'
    + '<div class="ait-sub2">开通后，这些入口会出现在：</div>'
    + '<div class="ait-list">' + CARDS.map(function(c){
      return '<div class="ait-row">'
        + '<span class="ait-cap-ic">' + icon(c.icon, 14) + '</span>'
        + '<b>' + esc(c.name) + '</b>'
        + '<span class="where">' + esc(c.where) + '</span>'
        + '<span class="off">未启用</span>'
        + '</div>';
    }).join("") + '</div>'
    + '<div class="ait-trust">' + icon("shield", 14)
    + '<span>平台管理员可以在管理端统一开通团队 AI；也可以改用你自己的 API Key。AI 只出草稿，写操作始终要你确认。</span></div>'
    + '<div class="ait-foot">'
    + '<button class="ait-link" type="button" data-ai-tour-skip>跳过，先自己逛逛</button>'
    + '<span class="sp"></span>'
    + '<button class="btn primary lg" type="button" data-ai-tour-gosettings>去个人设置 →</button>'
    + '</div>';
}

function errorHtml(){
  return ''
    + '<div class="ait-head">'
    + '<div class="ait-head-ic">' + icon("ai", 20) + '</div>'
    + '<div class="ait-head-tx">'
    + '<div class="ait-title" id="aiOnbTitle">暂时读不到 AI 能力清单</div>'
    + '<div class="ait-sub">可能是网络波动或版本不匹配。不影响正常使用，稍后可以再试。</div>'
    + '</div>'
    + '<button class="ait-x" type="button" data-ai-tour-skip aria-label="关闭">×</button>'
    + '</div>'
    + '<div class="ait-error">没有拿到 /api/ai/capabilities 的返回，所以无法判断哪些入口当前可用。重试会重新读取一次。</div>'
    + '<div class="ait-foot">'
    + '<button class="ait-link" type="button" data-ai-tour-skip>先不看</button>'
    + '<span class="sp"></span>'
    + '<button class="btn primary lg" type="button" data-ai-tour-retry>重试 →</button>'
    + '</div>';
}

function renderWelcome(v){
  var card = $("aiOnbCard");
  if(!card) return;
  card.innerHTML = !v ? errorHtml() : (v.aiReady ? mapHtml(v) : degradedHtml());
}

function openWelcome(){
  if(versionOverlayOpen()) return;
  var mask = $("aiOnbMask");
  if(!mask) return;
  closeTour();
  renderWelcome(snapshot());
  lastFocus = document.activeElement;
  mask.hidden = false;
  lock(true);
  var btn = mask.querySelector("[data-ai-tour-start]") || mask.querySelector("[data-ai-tour-gosettings]") || mask.querySelector("[data-ai-tour-retry]");
  if(btn) btn.focus({ preventScroll: true });
}

function closeWelcome(){
  var mask = $("aiOnbMask");
  if(mask) mask.hidden = true;
  restoreFocus();
}

function skipWelcome(){
  closeWelcome();
  lock(false);
  markSeen();
  toast("已跳过 AI 引导，之后可从助手的「AI 能做什么」重看");
}

function goSettings(){
  closeWelcome();
  lock(false);
  markSeen();
  showView("profile").then(function(){
    var panel = $("me-ai");
    if(panel && panel.scrollIntoView){
      try{ panel.scrollIntoView({ block: "center" }); }catch(e){ /* noop */ }
    }
  });
  toast("在「AI 设置」里选择团队 AI 或填写自己的 Key", "warn");
}

function retryLoad(){
  closeWelcome();
  load(true).then(function(v){
    if(v) openWelcome();
    else toast("仍然读不到 AI 能力清单，请稍后再试", "bad");
  });
}

/* ==================== 分步引导 ==================== */

function firstVisible(selectors){
  for(var i = 0; i < selectors.length; i++){
    var el = document.querySelector(selectors[i]);
    if(el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0) return el;
  }
  return null;
}

function waitFor(selectors, timeout){
  var limit = timeout || 5000;
  var start = Date.now();
  return new Promise(function(resolve){
    (function tick(){
      var el = firstVisible(selectors);
      if(el || Date.now() - start > limit){ resolve(el); return; }
      setTimeout(tick, 100);
    })();
  });
}

function prepForm(){
  /* 视图渲染失败不应连累抽屉：新建抽屉不依赖看板内容，照样打开 */
  return showView("board").catch(function(){ return null; }).then(function(){
    return new Promise(function(r){ setTimeout(r, 240); });
  }).then(function(){
    if(!rt.editingId) openTaskDrawer("backlog");
  }).catch(function(){ return null; });
}

function prepDoc(){
  var mod = null;
  return showView("requirements").then(function(){
    return loadView("requirements");
  }).then(function(m){
    mod = m;
    return m.loadReqDocs();
  }).then(function(list){
    list = list || [];
    if(!list.length || !mod) return null;
    return mod.openReqDocAndJump(list[0].id).catch(function(){ return null; });
  }).catch(function(){ return null; });
}

function prepReview(){
  return showView("review").catch(function(){ return null; }).then(function(){
    return new Promise(function(r){ setTimeout(r, 240); });
  }).then(function(){
    /* AI 周报按钮在个人范围下才渲染：空间主/管理员默认落在团队视图，先切到「我」 */
    var pv = $("reviewPersonalView");
    if(pv && pv.hidden){
      var me = document.querySelector('#reviewScopeSeg [data-review-scope="me"]');
      if(me) me.click();
    }
    var box = $("reviewAiBox");
    if(box && box.scrollIntoView){
      try{ box.scrollIntoView({ block: "center" }); }catch(e){ /* noop */ }
    }
  });
}

function prepSettings(){
  return showView("profile").catch(function(){ return null; }).then(function(){
    return new Promise(function(r){ setTimeout(r, 180); });
  }).then(function(){
    var panel = $("me-ai");
    if(panel && panel.scrollIntoView){
      try{ panel.scrollIntoView({ block: "center" }); }catch(e){ /* noop */ }
    }
  });
}

function closeDrawerSoft(){
  var d = $("taskDrawer");
  if(d && d.classList.contains("on") && !rt.formDirty) tryCloseTaskDrawer();
}

function centerCard(){
  var card = $("aiTourCard");
  if(!card) return;
  var vw = window.innerWidth, vh = window.innerHeight;
  var cw = card.offsetWidth, ch = card.offsetHeight;
  card.style.left = Math.max(12, (vw - cw) / 2) + "px";
  card.style.top = Math.max(56, (vh - ch) / 2) + "px";
}

function clamp(v, min, max){ return Math.max(min, Math.min(max, v)); }

function placeCardNear(r){
  var card = $("aiTourCard");
  if(!card) return;
  var vw = window.innerWidth, vh = window.innerHeight;
  var cw = card.offsetWidth, ch = card.offsetHeight;
  var pad = 12, gap = 16, safeTop = 56;
  var left, top;
  if(r.left - gap - cw >= pad){
    left = r.left - gap - cw;
    top = clamp(r.top + (r.height - ch) / 2, safeTop, vh - ch - pad);
  }else if(r.right + gap + cw <= vw - pad){
    left = r.right + gap;
    top = clamp(r.top, safeTop, vh - ch - pad);
  }else{
    left = clamp(r.left, pad, vw - cw - pad);
    top = (r.bottom + gap + ch <= vh - pad) ? (r.bottom + gap) : Math.max(safeTop, r.top - ch - gap);
  }
  card.style.left = clamp(left, pad, vw - cw - pad) + "px";
  card.style.top = clamp(top, safeTop, vh - ch - pad) + "px";
}

function positionStep(st){
  var mask = $("aiTourMask"), box = $("aiTourBox");
  if(!st || !mask || mask.hidden) return;
  if(!st.sel){
    if(box) box.hidden = true;
    mask.classList.add("dim");
    centerCard();
    return;
  }
  var el = firstVisible(st.sel);
  if(!el){
    if(box) box.hidden = true;
    mask.classList.add("dim");
    centerCard();
    return;
  }
  mask.classList.remove("dim");
  try{ el.scrollIntoView({ block: "center", inline: "nearest" }); }catch(e){ /* noop */ }
  var r = el.getBoundingClientRect();
  if(box){
    box.hidden = false;
    box.style.left = (r.left - 6) + "px";
    box.style.top = (r.top - 6) + "px";
    box.style.width = (r.width + 12) + "px";
    box.style.height = (r.height + 12) + "px";
  }
  placeCardNear(r);
}

function settlePosition(){
  var n = 0;
  if(settleTimer) clearTimeout(settleTimer);
  (function tick(){
    var mask = $("aiTourMask");
    if(!mask || mask.hidden) return;
    var steps = stepsNow();
    positionStep(steps[tourIndex]);
    if(++n < 15) settleTimer = setTimeout(tick, 100);
  })();
}

function currentStep(){
  var steps = stepsNow();
  return steps[Math.min(tourIndex, steps.length - 1)];
}

function renderStep(){
  var steps = stepsNow();
  if(!steps.length) return;
  tourIndex = clamp(tourIndex, 0, steps.length - 1);
  var st = steps[tourIndex];
  var mine = ++seq;

  var mask = $("aiTourMask");
  if(!mask) return;
  var box = $("aiTourBox");
  if(box) box.hidden = true;
  mask.hidden = false;
  mask.classList.add("dim");
  lock(true);

  var stepEl = $("aiTourStep"), dots = $("aiTourDots"), title = $("aiTourTitle"), body = $("aiTourBody");
  var hint = $("aiTourHint"), chips = $("aiTourChips"), note = $("aiTourNote");
  var prev = $("aiTourPrev"), next = $("aiTourNext"), skip = mask.querySelector(".ait-skip");

  if(stepEl) stepEl.textContent = (st.final ? "最后一步" : "步骤") + " " + (tourIndex + 1) + " / " + steps.length;
  if(dots) dots.innerHTML = steps.map(function(_, k){ return '<i class="' + (k === tourIndex ? "on" : "") + '"></i>'; }).join("");
  if(title) title.textContent = st.title;
  if(body) body.textContent = st.body;
  if(hint){ hint.textContent = st.hint || ""; hint.hidden = !st.hint; }

  var showChips = !!st.final && isAssistantEnabled();
  if(chips){
    chips.hidden = !showChips;
    chips.innerHTML = showChips ? PROMPTS.map(function(p){
      return '<button class="ait-chip-btn" type="button" data-ai-prompt="' + esc(p) + '">' + esc(p) + '</button>';
    }).join("") : "";
  }
  if(note) note.textContent = st.final ? (st.note || "") : "";
  if(prev) prev.style.visibility = tourIndex === 0 ? "hidden" : "visible";
  if(next) next.textContent = st.final ? "完成 ✓" : "下一步 →";
  if(skip) skip.hidden = !!st.final;

  centerCard();

  if(st.key !== "assistant") closeAssistant();
  if(st.key !== "form") closeDrawerSoft();

  var prep = st.prep ? Promise.resolve().then(st.prep).catch(function(){ return null; }) : Promise.resolve();
  prep.then(function(){
    if(mine !== seq) return null;
    if(!st.sel) return null;
    return waitFor(st.sel);
  }).then(function(){
    if(mine !== seq) return;
    positionStep(st);
    settlePosition();
  });
}

function startTour(index){
  if(versionOverlayOpen()) return;
  closeWelcome();
  tourIndex = index || 0;
  renderStep();
}

function closeTour(){
  seq++;
  if(settleTimer){ clearTimeout(settleTimer); settleTimer = null; }
  var mask = $("aiTourMask");
  if(mask){ mask.hidden = true; mask.classList.remove("dim"); }
  var box = $("aiTourBox");
  if(box) box.hidden = true;
  lock(false);
}

function restoreFocus(){
  if(lastFocus && document.documentElement.contains(lastFocus)){
    try{ lastFocus.focus({ preventScroll: true }); }catch(e){ /* noop */ }
  }
}

function nextStep(){
  var steps = stepsNow();
  if(tourIndex >= steps.length - 1){ finishTour(); return; }
  tourIndex++;
  renderStep();
}

function prevStep(){
  if(tourIndex <= 0) return;
  tourIndex--;
  renderStep();
}

function finishTour(){
  closeTour();
  closeDrawerSoft();
  markSeen();
  toast("AI 引导已完成，之后可从助手的「AI 能做什么」重看");
  restoreFocus();
}

function skipTour(){
  closeTour();
  closeDrawerSoft();
  markSeen();
  toast("已跳过 AI 引导，之后可从助手的「AI 能做什么」重看");
  restoreFocus();
}

/* ==================== 键盘 / 焦点 ==================== */

function trap(e, root){
  if(e.key !== "Tab" || !root) return;
  var nodes = Array.prototype.filter.call(
    root.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'),
    function(el){ return el.getBoundingClientRect().width > 0; }
  );
  if(!nodes.length) return;
  var first = nodes[0], last = nodes[nodes.length - 1];
  if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
}

function onKey(e){
  var welcome = $("aiOnbMask"), mask = $("aiTourMask");
  if(welcome && !welcome.hidden){
    if(e.key === "Escape"){ e.preventDefault(); skipWelcome(); return; }
    trap(e, $("aiOnbCard"));
    return;
  }
  if(!mask || mask.hidden) return;
  if(e.key === "Escape"){ e.preventDefault(); skipTour(); return; }
  if(e.key === "ArrowRight"){ e.preventDefault(); nextStep(); return; }
  if(e.key === "ArrowLeft"){ e.preventDefault(); prevStep(); return; }
  trap(e, $("aiTourCard"));
}

/* ==================== 自动提示（非阻塞横幅） ==================== */

function aiBannerEl(){ return $("aiOnbBanner"); }
function hideAiBanner(){
  var el = aiBannerEl();
  if(el) el.hidden = true;
}
function mountAiBanner(){
  if(aiBannerEl()) return;
  var el = document.createElement("div");
  el.className = "ai-onb-banner";
  el.id = "aiOnbBanner";
  el.setAttribute("role", "status");
  el.hidden = true;
  el.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>'
    + '<span id="aiOnbBannerText"></span>'
    + '<span class="sp"></span>'
    + '<button class="btn sm" type="button" data-ai-tour-open>查看指引</button>'
    + '<button class="link-btn" type="button" data-ai-onb-dismiss>知道了</button>';
  var anchor = $("readonlyBanner") || $("pageHead");
  if(anchor && anchor.parentNode) anchor.parentNode.insertBefore(el, anchor.nextSibling);
  else document.body.appendChild(el);
}

function whenUserReady(cb){
  if(rt.currentUser){ cb(); return; }
  window.addEventListener("ds:user-ready", function on(){
    window.removeEventListener("ds:user-ready", on);
    cb();
  });
}

/* 记住「看过」是按 用户+空间 存的：空间还没到时先等，别把标记写到 default 上 */
function whenWorkspaceReady(cb){
  if(rt.currentWs){ cb(); return; }
  var n = 0;
  (function tick(){
    if(rt.currentWs || n++ > 80){ if(rt.currentWs) cb(); return; }
    setTimeout(tick, 150);
  })();
}

function maybeAutoWelcome(){
  if(isMobile()) return;
  if(seen()) return;
  if(!snapshot()) return;
  setTimeout(function(){
    if(seen()) return;
    var el = aiBannerEl();
    if(!el) return;
    var v = snapshot(), tx = $("aiOnbBannerText");
    if(tx) tx.innerHTML = (v && v.aiReady)
      ? "<b>AI 已就绪</b>：6 个日常入口，1 分钟看清；不想看就点「知道了」，之后可从助手的「AI 能做什么」重看。"
      : "<b>AI 还没启用</b>：先看看开通后入口会出现在哪些页面，点「查看指引」了解配置位置。";
    el.hidden = false;
    markSeen();
  }, 900);
}

/* ==================== 事件 ==================== */

function onDocClick(e){
  var t = e.target;
  if(t.closest("[data-ai-onb-dismiss]")){ hideAiBanner(); return; }
  if(t.closest("[data-ai-tour-open]")){
    hideAiBanner();
    /* 已看过的用户启动时没拉能力注册表：点开入口时再按需加载 */
    if(snapshot()) openWelcome();
    else ready(function(){ openWelcome(); });
    return;
  }

  var welcome = $("aiOnbMask");
  if(welcome && !welcome.hidden){
    if(t.closest("[data-ai-tour-start]")){ startTour(0); return; }
    if(t.closest("[data-ai-tour-gosettings]")){ goSettings(); return; }
    if(t.closest("[data-ai-tour-retry]")){ retryLoad(); return; }
    if(t.closest("[data-ai-tour-skip]")){ skipWelcome(); return; }
    var capBtn = t.closest("[data-ai-card]");
    if(capBtn){
      var card = null;
      for(var i = 0; i < CARDS.length; i++) if(CARDS[i].key === capBtn.getAttribute("data-ai-card")) card = CARDS[i];
      if(!card) return;
      var st = cardState(card);
      if(!st.available){ toast(st.reason || "这个入口当前不可用", "warn"); return; }
      var steps = stepsNow();
      var idx = -1;
      for(var k = 0; k < steps.length; k++) if(steps[k].key === card.step) idx = k;
      if(idx < 0){ toast("对应能力当前不可用", "warn"); return; }
      startTour(idx);
    }
    return;
  }

  var mask = $("aiTourMask");
  if(!mask || mask.hidden) return;
  if(t.closest("[data-ai-tour-skip]")){ skipTour(); return; }
  if(t.closest("[data-ai-tour-next]")){ nextStep(); return; }
  if(t.closest("[data-ai-tour-prev]")){ prevStep(); return; }
  var promptBtn = t.closest("[data-ai-prompt]");
  if(promptBtn){
    var prompt = promptBtn.getAttribute("data-ai-prompt");
    finishTour();
    openAssistantWith(prompt);
  }
}

function onResize(){
  var mask = $("aiTourMask");
  if(mask && !mask.hidden) positionStep(currentStep());
}

/* ==================== 初始化 ==================== */

export function initAiTour(){
  if(bound || $("aiOnbMask")) return;
  bound = true;
  var host = document.createElement("div");
  host.innerHTML = markup();
  while(host.firstChild) document.body.appendChild(host.firstChild);
  mountAiBanner();

  document.addEventListener("click", onDocClick);
  document.addEventListener("keydown", onKey);
  window.addEventListener("resize", onResize);

  var search = String(window.location.search || "");
  if(/[?&]ai-tour=1(&|$)/.test(search)){
    ready(function(){ whenUserReady(function(){ whenWorkspaceReady(openWelcome); }); });
    return;
  }
  if(/[?&]ai-tour=2(&|$)/.test(search)){
    ready(function(){ whenUserReady(function(){ whenWorkspaceReady(function(){ startTour(0); }); }); });
    return;
  }
  /* 首次自动欢迎需要能力注册表；已看过的用户启动时不拉，点开入口时再按需加载 */
  whenUserReady(function(){
    whenWorkspaceReady(function(){
      if(seen()) return;
      ready(function(){ maybeAutoWelcome(); });
    });
  });
}
