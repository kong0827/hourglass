/* core/daily-fortune · 每日沙签：选签、四态、25 分钟专注与右下角轻卡
 *
 * 落点：我的工作页头一行（主）、侧栏沙漏悬停气泡、首次打开的右下角轻卡。
 * 只存本机（ds.fortune.v1）；不写空间配置、不走接口、不进消息中心、不弹遮罩。
 * 一条签每天只选一次：用户与信号确定后锁定；次日 00:00 自动换新签。
 */

import { $ } from "./dom.js";
import { toast, esc } from "./ui.js";
import { rt } from "./state.js";
import { icon } from "./icons.js";
import {
  isoDate, isFoolDay, pairOfDate, pickFortune, normalizeSignals, statFor, chipsFor, actionFor
} from "./fortune-model.js";
import { festivalState, muteFestivalToday, festBackToday, enableFestivalToday } from "./side-ornament.js";

var PREF_KEY = "ds.fortune.v1";
var DAY_MS = 86400000;
var WEEK_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
var FOCUS_MINS = 25;

var pref = readPref();
var tickTimer = null;
var cardTimer = null;
var zeroUntil = 0;

/* ==================== 存储 ==================== */
function plainObj(v){
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}
function todayStr(){ return isoDate(new Date()); }
function pruneMap(map, days){
  var cutoff = isoDate(new Date(Date.now() - days * DAY_MS));
  Object.keys(map).forEach(function(k){
    if(k < cutoff) delete map[k];
  });
}
function readPref(){
  var p = {
    on:true, card:true,
    seen:{}, ignored:{}, cardSeen:{}, cardDismiss:{},
    served:[], today:null, focus:null, snoozeUntil:0,
    zero:"", focusDone:{}
  };
  try{
    var raw = JSON.parse(localStorage.getItem(PREF_KEY) || "null");
    if(raw && typeof raw === "object"){
      p.on = raw.on !== false;
      p.card = raw.card !== false;
      p.seen = plainObj(raw.seen);
      p.ignored = plainObj(raw.ignored);
      p.cardSeen = plainObj(raw.cardSeen);
      p.cardDismiss = plainObj(raw.cardDismiss);
      p.zero = typeof raw.zero === "string" ? raw.zero : "";
      p.focusDone = plainObj(raw.focusDone);
      if(Array.isArray(raw.served)){
        p.served = raw.served.filter(function(s){
          return s && typeof s.id === "string" && typeof s.date === "string";
        }).slice(-60);
      }
      if(raw.today && typeof raw.today.date === "string" && typeof raw.today.id === "string"){
        p.today = {
          date: raw.today.date, id: raw.today.id,
          cat: typeof raw.today.cat === "string" ? raw.today.cat : "generic",
          locked: raw.today.locked === true
        };
      }
      if(raw.focus && Number(raw.focus.end) > 0){
        p.focus = {
          start: Number(raw.focus.start) || 0,
          end: Number(raw.focus.end) || 0,
          mins: Number(raw.focus.mins) || FOCUS_MINS
        };
      }
      p.snoozeUntil = Number(raw.snoozeUntil) || 0;
    }
  }catch(e){ /* 受限环境 / 坏数据：回落默认 */ }
  pruneMap(p.seen, 30);
  pruneMap(p.ignored, 30);
  pruneMap(p.cardSeen, 30);
  pruneMap(p.cardDismiss, 30);
  pruneMap(p.focusDone, 30);
  return p;
}
function savePref(){
  try{ localStorage.setItem(PREF_KEY, JSON.stringify(pref)); }catch(e){ /* 忽略 */ }
}
function setFortunePref(patch){
  if(patch && patch.on !== undefined) pref.on = !!patch.on;
  if(patch && patch.card !== undefined) pref.card = !!patch.card;
  if(!pref.on) pref.focus = null;
  savePref();
  refresh();
}
export function resetFortune(){
  pref = {
    on:true, card:true,
    seen:{}, ignored:{}, cardSeen:{}, cardDismiss:{},
    served:[], today:null, focus:null, snoozeUntil:0,
    zero:"", focusDone:{}
  };
  zeroUntil = 0;
  savePref();
  refresh();
}

/* ==================== 模型 ==================== */
function userId(){
  return (rt.currentUser && rt.currentUser.id) || "";
}
function ensureToday(now, sig, dateStr){
  if(pref.today && pref.today.date === dateStr && pref.today.locked) return pref.today;
  var pick = pickFortune(dateStr, sig, pref.served, { userId:userId() });
  var locked = sig.ready === true;
  if(pref.today && pref.today.date === dateStr
    && pref.today.id === pick.id && pref.today.locked === locked){
    return pref.today;
  }
  pref.today = { date:dateStr, id:pick.id, cat:pick.cat, locked:locked };
  pref.served = pref.served.filter(function(s){ return s && s.date !== dateStr; });
  pref.served.push({ id:pick.id, cat:pick.cat, date:dateStr });
  pref.served = pref.served.slice(-60);
  savePref();
  return pref.today;
}

export function focusState(now){
  now = now || new Date();
  var f = pref.focus;
  if(!f || !f.end) return { active:false, remainingMs:0, mins:0, done:false };
  var left = f.end - now.getTime();
  if(left <= 0) return { active:false, remainingMs:0, mins:f.mins, done:true };
  return { active:true, remainingMs:left, mins:f.mins, done:false };
}

/* 今天这条签；关闭或忽略时返回 null，由「沙漏说」接管页头与气泡。 */
export function todayFortune(now){
  now = now || new Date();
  var dateStr = isoDate(now);
  if(!pref.on) return null;
  if(pref.ignored[dateStr]) return null;
  var sig = normalizeSignals(rt.fortuneSignals);
  var t = ensureToday(now, sig, dateStr);
  var fest = festivalState(now);
  var pair = pairOfDate(dateStr);
  var festCtx = {
    today: fest.today, activeKey: fest.activeKey,
    manual: fest.manual, date: dateStr,
    daysTo: fest.daysTo, anchor: fest.anchor
  };
  return {
    date: dateStr, id: t.id, cat: t.cat,
    yi: pair[0], ji: pair[1],
    stat: statFor(sig, festCtx),
    chips: chipsFor(sig, festCtx),
    action: actionFor(t.cat),
    seen: !!pref.seen[dateStr],
    focus: focusState(now),
    fool: isFoolDay(dateStr),
    zero: now.getTime() < zeroUntil,
    festival: fest
  };
}

function mmss(ms){
  var total = Math.max(0, Math.ceil(ms / 1000));
  var m = Math.floor(total / 60), s = total % 60;
  return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
}
function dateShort(dateStr){ return dateStr.slice(5); }
function weekOf(dateStr){
  var p = dateStr.split("-");
  return WEEK_CN[new Date(+p[0], +p[1] - 1, +p[2]).getDay()];
}

var CHIP_TIP = {
  blocked: "只看被阻塞", review: "定位待评审", overdue: "只看逾期",
  today: "只看今天到期", plans: "定位测试计划", milestones: "定位待确认", pending: "查看待办"
};
function chipsHTML(chips){
  return chips.map(function(c){
    var cls = "ss-chip" + (c.tone ? " " + c.tone : "");
    if(!c.key) return '<span class="' + cls + '">' + c.text + '</span>';
    return '<button class="' + cls + ' ss-chip-go" type="button" data-fortune="chip" data-chip="' +
      c.key + '" title="' + (CHIP_TIP[c.key] || "查看") + '">' + c.text + '</button>';
  }).join("");
}

/* 页头一行；preview 只出静态一段，不带按钮。 */
export function fortuneLineHTML(m, opts){
  opts = opts || {};
  var preview = !!opts.preview;
  var head = '<span class="ss-seal" aria-hidden="true">签</span>' +
    '<span class="ss-kick">今日沙签</span><span class="ss-sep" aria-hidden="true"></span>';
  if(m.seen){
    return head +
      '<span class="ss-yi"><b>宜</b>' + m.yi + '</span>' +
      '<span class="ss-chip read">已读</span>' +
      (preview ? '' : '<button class="ss-more" type="button" data-fortune="expand">展开</button>');
  }
  var focusBtn;
  if(m.focus.active){
    focusBtn = '<button class="ss-focus on" type="button" data-fortune="stopfocus" title="点击结束专注">专注 ' +
      mmss(m.focus.remainingMs) + '</button>';
  }else{
    focusBtn = '<button class="ss-focus" type="button" data-fortune="focus">开始 25 分钟</button>';
  }
  return head +
    '<span class="ss-yi"><b>宜</b>' + m.yi + '</span>' +
    '<span class="ss-ji"><b>忌</b>' + m.ji + '</span>' +
    chipsHTML(m.chips) +
    (preview ? '' : focusBtn) +
    (preview ? '' : '<button class="ss-x" type="button" data-fortune="ignore" aria-label="今天不再提示" title="今天不再提示">×</button>');
}

/* 气泡内容；节日当天优先提示限定形态，其余显示今日签。 */
export function fortuneBubbleModel(now, m){
  m = m || todayFortune(now);
  if(!m) return null;
  if(m.zero){
    return {
      kind: "zero",
      title: "今天没有待办",
      tag: "躺平",
      tone: "",
      html: '<p class="df-b-note">沙子先躺一会儿，你也一样。</p>',
      foot: '<span>偶发彩蛋 · 一天一次</span>'
    };
  }
  var fs = m.festival;
  if(fs && fs.hint){
    var s = fs.hint.skin;
    var when = fs.daysTo > 0 ? "还有 " + fs.daysTo + " 天到" + s.label : (fs.daysTo === 0 ? "今天" + s.label : s.label + "假期");
    var text = fs.hint.active
      ? s.note + "节日过后自动换回。"
      : "限时形态「" + s.name + "」可选，不会覆盖你手动选的形态。";
    return {
      kind: "festival",
      title: when,
      tag: s.name,
      tone: "fest",
      html: '<p class="df-b-note">' + text + '</p>',
      foot: '<span>个人设置 → 外观可换回或关闭</span>'
    };
  }
  return {
    kind: "fortune",
    title: m.fool ? "今日沙签（愚人节特别版）" : "今日沙签",
    tag: dateShort(m.date) + " " + weekOf(m.date),
    tone: "",
    html: '<div class="df-b-yi"><b>宜</b>' + m.yi + '</div>' +
      '<div class="df-b-ji"><b>忌</b>' + m.ji + '</div>' +
      (m.fool ? '<p class="df-b-note">今天宜忌互换，别当真。</p>' : '') +
      '<p class="df-b-stat">' + m.stat + '</p>',
    foot: '<span>每天一条 · 只存本机</span><span class="ss-dot" aria-hidden="true"></span><span>可在外观关闭</span>'
  };
}

/* ==================== 动作 ==================== */
function markSeen(dateStr){
  dateStr = dateStr || todayStr();
  var first = !pref.seen[dateStr];
  pref.seen[dateStr] = true;
  savePref();
  refresh();
  if(first && isFoolDay(dateStr)) toast("你居然信了 · 今天宜忌互换，别当真。");
}
function ignoreToday(){
  var dateStr = todayStr();
  pref.ignored[dateStr] = true;
  pref.snoozeUntil = 0;
  savePref();
  refresh();
}
export function startFocus(mins){
  mins = mins || FOCUS_MINS;
  var now = Date.now();
  pref.focus = { start: now, end: now + mins * 60000, mins: mins };
  pref.seen[todayStr()] = true;
  savePref();
  refresh();
  ensureTicker();
}
export function stopFocus(){
  if(!pref.focus) return;
  pref.focus = null;
  savePref();
  refresh();
}
function snoozeCard(){
  pref.snoozeUntil = Date.now() + 2 * 3600 * 1000;
  savePref();
  refresh();
  setTimeout(function(){ renderCard(); }, 2 * 3600 * 1000 + 800);
}
function dismissCard(dateStr){
  pref.cardDismiss[dateStr] = true;
  savePref();
  refresh();
}
function go(view){
  if(!view) return;
  try{
    if(view === "profile"){
      window.dispatchEvent(new CustomEvent("ds:tab", { detail:{ tab:"me" } }));
    }else{
      window.dispatchEvent(new CustomEvent("ds:route-go", { detail:{ view:view } }));
    }
  }catch(e){ /* 非浏览器环境 */ }
}

/* 页头数据标签：跳到「我的工作」对应分区；不把签标成已读，回来还能看到另一条。 */
function focusChip(key){
  var d = { tab: "pending" };
  if(key === "review") d.section = "review";
  else if(key === "plans") d.section = "plan";
  else if(key === "milestones") d.section = "milestones";
  else if(key === "blocked") d.blocked = true;
  else if(key === "overdue" || key === "today") d.chip = key;
  try{ window.dispatchEvent(new CustomEvent("ds:mine-focus", { detail: d })); }catch(e){ /* 非浏览器环境 */ }
}

/* 页头 / 卡片 / 设置共用的动作入口。 */
export function fortuneAction(action, el){
  var m = todayFortune(new Date());
  var dateStr = m ? m.date : todayStr();
  if(action === "chip"){ focusChip(el && el.getAttribute("data-chip")); return; }
  if(action === "seen"){ markSeen(dateStr); return; }
  if(action === "expand"){
    delete pref.seen[dateStr];
    savePref();
    refresh();
    return;
  }
  if(action === "ignore"){ ignoreToday(); return; }
  if(action === "focus"){
    pref.cardSeen[dateStr] = true;
    savePref();
    startFocus(FOCUS_MINS);
    return;
  }
  if(action === "stopfocus"){ stopFocus(); return; }
  if(action === "later"){ snoozeCard(); return; }
  if(action === "dismiss"){ dismissCard(dateStr); return; }
  if(action === "go"){
    if(!m) return;
    pref.cardSeen[dateStr] = true;
    pref.seen[dateStr] = true;
    savePref();
    refresh();
    go(m.action.view);
    return;
  }
  if(action === "fest-back"){ festBackToday(); return; }
  if(action === "fest-mute"){ muteFestivalToday(); return; }
  if(action === "fest-try"){ enableFestivalToday(); return; }
}

/* ==================== 页头下方可折叠沙签条 ==================== */
function canShowCard(m){
  if(!pref.on || !pref.card || !m) return false;
  if(document.hidden) return false;
  if((document.body.dataset.view || "") !== "mine") return false;
  if(pref.cardDismiss[m.date] || pref.cardSeen[m.date]) return false;
  if(Date.now() < pref.snoozeUntil) return false;
  if(m.focus.active) return false;
  return true;
}
/* VIS-2：沙签不再浮在正文上，而是塞进「我的工作」页头下方，默认收起成一行 */
function ensureInlineSlot(card){
  var page = document.querySelector("#view-mine .mw-page");
  if(!page || card.parentNode === page) return;
  page.insertBefore(card, document.getElementById("mineCatchup") || page.firstChild);
}
function hideCard(){
  var card = $("dfCard");
  if(!card || card.hidden) return;
  card.classList.remove("show");
  setTimeout(function(){
    if(!card.classList.contains("show")) card.hidden = true;
  }, 180);
}
function renderCard(){
  var card = $("dfCard");
  if(!card) return;
  var now = new Date();
  var m = todayFortune(now);
  if(!canShowCard(m)){ hideCard(); return; }
  ensureInlineSlot(card);
  /* 沙签是辅助卡：卡内按钮一律中性，不与页级「新建」争主操作（VIS-1） */
  var action = m.action.act === "focus"
    ? '<button class="btn sm" type="button" data-df="focus">开始 25 分钟</button>'
    : '<button class="btn sm" type="button" data-df="go">' + m.action.label + '</button>' +
      '<button class="btn ghost sm" type="button" data-df="focus">开始 25 分钟</button>';
  card.innerHTML =
    '<details class="df-det">' +
      '<summary class="df-head">' +
        '<span class="df-seal" aria-hidden="true">签</span>' +
        '<span class="df-kick">今日沙签 · ' + dateShort(m.date) + ' ' + weekOf(m.date) + '</span>' +
        '<span class="df-peek">宜 ' + esc(m.yi) + '</span>' +
        '<span class="df-caret" aria-hidden="true">' + icon("down", 12) + '</span>' +
      '</summary>' +
      '<div class="df-body">' +
        (m.fool ? '<div class="df-fool">愚人节特别版 · 宜忌互换，别当真</div>' : '') +
        '<div class="df-yi"><b>宜</b>' + m.yi + '</div>' +
        '<div class="df-ji"><b>忌</b>' + m.ji + '</div>' +
        '<div class="df-stat">' + m.stat + '</div>' +
        '<div class="df-foot">' + action +
          '<button class="df-later" type="button" data-df="later">稍后</button>' +
          '<button class="df-later" type="button" data-df="dismiss">今天不再显示</button></div>' +
      '</div>' +
    '</details>';
  if(card.hidden){
    card.hidden = false;
    if(window.requestAnimationFrame){
      requestAnimationFrame(function(){ card.classList.add("show"); });
    }else{
      card.classList.add("show");
    }
  }
}
function scheduleCard(delay){
  if(cardTimer) clearTimeout(cardTimer);
  cardTimer = setTimeout(renderCard, delay || 1400);
}

/* ==================== 专注计时 ==================== */
function ensureTicker(){
  if(tickTimer) return;
  tickTimer = setInterval(function(){
    if(!pref.focus){ clearInterval(tickTimer); tickTimer = null; return; }
    if(document.hidden) return;
    var fs = focusState(new Date());
    if(fs.active){
      refresh();
      return;
    }
    pref.focus = null;
    var dateStr = todayStr();
    var n = (pref.focusDone[dateStr] || 0) + 1;
    pref.focusDone[dateStr] = n;
    savePref();
    refresh();
    toast(n === 4
      ? "四个 25 分钟，今天可以收工了。"
      : "25 分钟专注完成，沙漏给你鼓了个掌。");
    var slot = $("sideOrnament");
    if(slot){
      slot.classList.remove("ss-sleep");
      slot.classList.add("ss-gold");
      setTimeout(function(){ slot.classList.remove("ss-gold"); }, 3200);
    }
  }, 1000);
}

/* ==================== 清零彩蛋 ==================== */
/* 待办真的清零时，让摆件躺一次：一天只触发一次，7 秒后自己爬起来。 */
function maybeZero(){
  var dateStr = todayStr();
  if(pref.zero === dateStr) return false;
  if(!pref.on) return false;
  if((document.body.dataset.view || "") !== "mine") return false;
  var sig = normalizeSignals(rt.fortuneSignals);
  if(!sig.ready || sig.pending > 0) return false;
  pref.zero = dateStr;
  pref.cardSeen[dateStr] = true;
  savePref();
  hideCard();
  zeroUntil = Date.now() + 7000;
  return true;
}

/* ==================== 个人设置 · 外观 ==================== */
function syncSettings(){
  var sw = $("meFfOn");
  if(!sw) return;
  sw.checked = pref.on;
  var cardSw = $("meFfCard");
  if(cardSw){
    cardSw.checked = pref.card;
    cardSw.disabled = !pref.on;
  }
  var pv = $("meFfPreview");
  if(!pv) return;
  if(!pref.on){
    pv.innerHTML = '<span class="df-off">已关闭；页头与气泡回到「沙漏说」。</span>';
    return;
  }
  var m = todayFortune(new Date());
  if(!m){
    pv.innerHTML = '<span class="df-off">今天已忽略，明天 00:00 换新签。</span>';
    return;
  }
  pv.innerHTML = fortuneLineHTML(m, { preview:true });
}

export function mountFortuneSettings(){
  var sw = $("meFfOn");
  if(!sw) return;
  if(!sw.__wired){
    sw.__wired = true;
    sw.addEventListener("change", function(){ setFortunePref({ on:sw.checked }); });
    var cardSw = $("meFfCard");
    if(cardSw){
      cardSw.addEventListener("change", function(){ setFortunePref({ card:cardSw.checked }); });
    }
    var reset = $("meFfReset");
    if(reset) reset.addEventListener("click", function(){ resetFortune(); });
    window.addEventListener("fortune:change", syncSettings);
  }
  syncSettings();
}

/* ==================== 生命周期 ==================== */
function refresh(){
  var zero = maybeZero();
  renderCard();
  syncSettings();
  if(zero){
    window.dispatchEvent(new CustomEvent("fortune:zero"));
    setTimeout(refresh, 7200);
  }
  window.dispatchEvent(new CustomEvent("fortune:change"));
}

export function initDailyFortune(){
  var card = $("dfCard");
  if(card && !card.__wired){
    card.__wired = true;
    card.addEventListener("click", function(e){
      var b = e.target.closest("[data-df]");
      if(!b) return;
      e.preventDefault();
      fortuneAction(b.getAttribute("data-df"));
    });
  }
  if(!window.__dfWired){
    window.__dfWired = true;
    window.addEventListener("fortune:signals", function(){ refresh(); });
    window.addEventListener("ornament:change", function(){ refresh(); });
    window.addEventListener("ds:view-change", function(){ scheduleCard(); });
    document.addEventListener("visibilitychange", function(){
      if(document.hidden) hideCard();
      else scheduleCard(600);
    });
    window.addEventListener("storage", function(e){
      if(e.key !== PREF_KEY) return;
      pref = readPref();
      refresh();
    });
  }
  /* 页面关掉很久后回来：过期的专注不要弹完成提示，直接清掉 */
  if(pref.focus && focusState(new Date()).done){
    pref.focus = null;
    savePref();
  }
  if(pref.focus) ensureTicker();
  scheduleCard();
}
