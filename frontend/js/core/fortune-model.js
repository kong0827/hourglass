/* core/fortune-model · 每日沙签的纯模型（无 DOM / 无存储，可单测）
 *
 * 宜 / 忌 文案按日期轮换：同一天所有人看到同一支签，方便同事互相对照。
 * 数据层按人：待处理 / 逾期 / 阻塞 / 待评审 / 测试计划 / 里程碑只决定「个人信息」与动作。
 * 节日形态只按日期与配置判断；是否真的换形态由外观偏好决定（见 side-ornament.js）。
 */

import { holidayOn, nextHoliday } from "./holidays.js";

var DAY_MS = 86400000;

/* 30 支宜忌：同一天全公司同一支签；固定洗好的牌按天顺序发，30 天内不重复。
 * 文案可整组换新（梗会过时），牌序只由 "pairs|v1" 决定，改内容不影响轮换周期。 */
export var PAIRS = [
  ["先做最难的 25 分钟", "一口气开五个窗口"],
  ["把大任务拆成三步", "发完「在吗」就消失"],
  ["在评论里 @ 具体的人", "说「上面那个」"],
  ["下班前写一句记录", "让进度停在 99%"],
  ["先确认再动手", "用「我以为」开场"],
  ["给评审留 24 小时", "周五下午发版"],
  ["把问题写成一句话", "拉一个没有议程的会"],
  ["今天只做三件事", "把「忙」当成进度"],
  ["先回最重要的那条", "让红点替你决定优先级"],
  ["不确定就先问", "已读乱回装懂"],
  ["给个明确的截止时间", "说「尽快」"],
  ["上午先干要动脑的活", "一早就开始清消息"],
  ["做完你的，再做你的", "同时接三个「顺便」"],
  ["先拿到一个小结果", "非等「大结果」才收工"],
  ["能用模板就别手搓", "每次从零开始"],
  ["可以邪修，别上生产", "把野路子带上线"],
  ["把结论写在最前面", "让人翻到第五页才看懂"],
  ["给同事留点活人感", "回复只有「收到」"],
  ["下班前抖一抖班味", "把情绪带进评论"],
  ["对无效拉扯说没空", "陪需求来回改到半夜"],
  ["到点下班，敬自己一杯", "把加班当福报"],
  ["今天先爱老己", "拿别人的进度惩罚自己"],
  ["有风险就明说", "偷偷改完当没发生"],
  ["定期清一次未读", "让红点堆成 999+"],
  ["把踩过的坑记下来", "下周原样再踩一遍"],
  ["该拒绝就拒绝", "用「如何呢又能怎」糊弄自己"],
  ["把话说成人话", "满嘴「闭环、赋能、抓手」"],
  ["排期留点缓冲", "从从容容变连滚带爬"],
  ["文档写点真的", "把文档写成预制菜"],
  ["方案先做到不烧心", "先画一个很大的饼"]
];

/* 六个节日限定形态：只按日期与本地节假日表判断，不写空间配置、不远程加载素材。
 * 展示窗口是「节前 lead 天 ~ 假期结束」，放假不用时自然看不到，复工自动恢复。 */
export var FEST_LEAD = { spring: 7, dragon: 3, moon: 3, halloween: 3, xmas: 3, newyear: 3 };
var HOLIDAY_SKIN = { "春节": "spring", "端午": "dragon", "中秋": "moon", "元旦": "newyear" };
var FUN_SKINS = ["halloween", "xmas"];
export var FEST_SKINS = {
  spring: {
    key: "spring", label: "春节", name: "福气沙漏", title: "春节 · 福气沙漏",
    kind: "holiday", holiday: "春节",
    note: "红围巾、福字贴，沙子换成压岁金。"
  },
  dragon: {
    key: "dragon", label: "端午", name: "粽叶沙漏", title: "端午 · 粽叶沙漏",
    kind: "holiday", holiday: "端午",
    note: "沙漏裹上粽叶，漏下来的是糯米。"
  },
  moon: {
    key: "moon", label: "中秋", name: "月满沙漏", title: "中秋 · 月满沙漏",
    kind: "holiday", holiday: "中秋",
    note: "月亮挂在角上，兔子在沙堆里打盹。"
  },
  halloween: {
    key: "halloween", label: "万圣", name: "南瓜沙漏", title: "万圣 · 南瓜沙漏",
    kind: "fun", md: "10-31",
    note: "南瓜灯和蝙蝠，今天允许吓一跳。"
  },
  xmas: {
    key: "xmas", label: "圣诞", name: "雪花沙漏", title: "圣诞 · 雪花沙漏",
    kind: "fun", md: "12-25",
    note: "红帽子、雪花，还有一份小礼物。"
  },
  newyear: {
    key: "newyear", label: "跨年", name: "烟花沙漏", title: "跨年 · 烟花沙漏",
    kind: "holiday", holiday: "元旦",
    note: "零点烟花，第一粒沙落在明年。"
  }
};

export var FEST_ORDER = ["spring", "dragon", "moon", "halloween", "xmas", "newyear"];

export function hash32(str){
  var h = 2166136261;
  str = String(str);
  for(var i = 0; i < str.length; i++){
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pad2(n){ return (n < 10 ? "0" : "") + n; }
export function isoDate(d){ return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
function dayNum(dateStr){
  var p = dateStr.split("-");
  return Date.UTC(+p[0], +p[1] - 1, +p[2]) / DAY_MS;
}
function isoOfDayNum(n){
  var d = new Date(n * DAY_MS);
  return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
}

/* 当天所处的节日窗口：{skin, anchor, daysTo, end}；不在窗口返回 null。
 * daysTo 为距锚点（节日当天）的天数，假期中为负数；end 是整个窗口的最后一天。
 * 假期当天仍显示（调休 / 值班也会打开），复工后自然回到经典。 */
export function festivalWindow(dateStr){
  var h = holidayOn(dateStr);
  if(h){
    var hk = HOLIDAY_SKIN[h.name];
    if(!hk) return null;
    /* 跨年只到元旦当天，不把整个三天假期都换成烟花 */
    if(hk === "newyear" && dateStr !== h.from) return null;
    return {
      skin: FEST_SKINS[hk], anchor: h.from,
      daysTo: dayNum(h.from) - dayNum(dateStr),
      end: hk === "newyear" ? h.from : h.to
    };
  }
  var nx = nextHoliday(dateStr);
  if(nx && HOLIDAY_SKIN[nx.name]){
    var nk = HOLIDAY_SKIN[nx.name];
    var nd = dayNum(nx.from) - dayNum(dateStr);
    if(nd >= 0 && nd <= FEST_LEAD[nk]){
      return {
        skin: FEST_SKINS[nk], anchor: nx.from, daysTo: nd,
        end: nk === "newyear" ? nx.from : nx.to
      };
    }
  }
  for(var i = 0; i < FUN_SKINS.length; i++){
    var sk = FEST_SKINS[FUN_SKINS[i]];
    var anchor = dateStr.slice(0, 4) + "-" + sk.md;
    var fd = dayNum(anchor) - dayNum(dateStr);
    if(fd >= 0 && fd <= FEST_LEAD[sk.key]) return { skin: sk, anchor: anchor, daysTo: fd, end: anchor };
  }
  return null;
}

/* 当天对应的节日形态；不在展示窗口时返回 null。 */
export function festivalOn(dateStr){
  var w = festivalWindow(dateStr);
  return w ? w.skin : null;
}

/* 下一个节日窗口（含趣味日）：date 是节日当天，start 是提前换上的第一天。 */
export function nextFestival(dateStr){
  var start = dayNum(dateStr);
  for(var i = 1; i <= 400; i++){
    var ds = isoOfDayNum(start + i);
    var w = festivalWindow(ds);
    if(w) return { skin: w.skin, date: w.anchor, start: ds, days: dayNum(w.anchor) - start };
  }
  return null;
}

/* 同一天同一支签：按日期取宜忌，不含用户维度。
 * 一副洗好的牌按天连续发，30 天循环一次：同一支签固定隔 30 天再出现，跨年也不撞。
 * 不用哈希取模，避免「隔一天又抽到同一支」。 */
var pairDeckCache = null;
function pairDeck(){
  if(pairDeckCache) return pairDeckCache;
  var n = PAIRS.length, idx = [], x = hash32("pairs|v1");
  for(var i = 0; i < n; i++) idx.push(i);
  for(var j = n - 1; j > 0; j--){
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    var k = x % (j + 1);
    var t = idx[j]; idx[j] = idx[k]; idx[k] = t;
  }
  pairDeckCache = idx;
  return idx;
}
export function isFoolDay(dateStr){
  return /^\d{4}-04-01$/.test(dateStr || "");
}
export function pairOfDate(dateStr){
  var deck = pairDeck();
  var p = PAIRS[deck[dayNum(dateStr) % PAIRS.length]];
  /* 愚人节把宜忌对调：看着煞有介事，其实在逗你 */
  return isFoolDay(dateStr) ? [p[1], p[0]] : p;
}

function num(v){ return Number(v) || 0; }
export function normalizeSignals(sig){
  sig = sig || {};
  return {
    pending: num(sig.pending),
    overdue: num(sig.overdue),
    today: num(sig.today),
    blocked: num(sig.blocked),
    review: num(sig.review),
    plans: num(sig.plans),
    milestones: num(sig.milestones),
    projectCount: sig.projectCount == null ? null : num(sig.projectCount),
    ready: sig.ready === true
  };
}

/* 个人信息句：优先说最需要动手的那件事。 */
export function statFor(sig, fest){
  sig = normalizeSignals(sig);
  fest = fest || {};
  var data = "";
  if(sig.blocked > 0) data = sig.blocked + " 项被阻塞，先处理最卡的那条。";
  else if(sig.review > 0) data = sig.review + " 个需求等你评审。";
  else if(sig.overdue > 0) data = sig.overdue + " 项已逾期，先收一个尾。";
  else if(sig.today > 0) data = sig.today + " 项今天到期。";
  else if(sig.plans > 0) data = sig.plans + " 个测试计划等你执行。";
  else if(sig.milestones > 0) data = sig.milestones + " 个里程碑等你确认。";
  else if(sig.pending > 0) data = "今天有 " + sig.pending + " 项待处理。";
  else if(sig.projectCount === 0) data = "还没有项目，先把今天的活记下来。";

  if(fest.today){
    var label = fest.today.label;
    var dt = fest.daysTo == null ? 0 : fest.daysTo;
    var when = dt > 0 ? "还有 " + dt + " 天到" + label : (dt === 0 ? "今天" + label : label + "假期");
    if(fest.activeKey) return when + "，沙漏也换上了限时形态。";
    if(data && (sig.blocked > 0 || sig.overdue > 0 || sig.review > 0)) return data;
    return when + "，" + (fest.manual ? "限时形态可选。" : "限时形态等你打开。");
  }
  if(data) return data;
  var nx = nextHoliday(fest.date || "");
  if(nx){
    var d = dayNum(nx.from) - dayNum(fest.date);
    if(d >= 1 && d <= 14) return "距" + nx.name + " " + d + " 天，先把手上的事收个尾。";
  }
  return "今天也给自己留 25 分钟。";
}

/* 页头 / 气泡里的小标签：先严重程度，再节日与假期，最多两个数据标签。 */
export function chipsFor(sig, fest){
  sig = normalizeSignals(sig);
  fest = fest || {};
  var chips = [];
  function add(text, tone, key){ chips.push({ text: text, tone: tone || "", key: key || "" }); }
  if(sig.blocked > 0) add("被阻塞 " + sig.blocked, "hot", "blocked");
  if(sig.review > 0) add("待评审 " + sig.review, "hot", "review");
  if(sig.overdue > 0) add("逾期 " + sig.overdue, "hot", "overdue");
  if(sig.today > 0) add("今天到期 " + sig.today, "", "today");
  if(sig.plans > 0) add("测试计划 " + sig.plans, "", "plans");
  if(sig.milestones > 0) add("待确认 " + sig.milestones, "", "milestones");
  if(sig.pending > 0) add("待处理 " + sig.pending, "", "pending");
  chips = chips.slice(0, 2);
  if(fest.today){
    var fd = fest.daysTo == null ? 0 : fest.daysTo;
    var lab = fest.today.label;
    add(fd > 0 ? lab + " " + fd + " 天后" : (fd === 0 ? "今天" + lab : lab + "假期"), "fest");
  }
  var nx = nextHoliday(fest.date || "");
  /* 窗口期内节日标签已经说明，不再重复「距某节 N 天」 */
  if(nx && !(fest.today && fest.anchor === nx.from)){
    var d = dayNum(nx.from) - dayNum(fest.date);
    if(d === 1) add("明天" + nx.name, "hot");
    else if(d > 1 && d <= 14) add("距" + nx.name + " " + d + " 天", d <= 3 ? "hot" : "");
  }
  return chips;
}

/* 主行动：数据类优先带你去该去的地方，其余给一个 25 分钟专注。 */
export function actionFor(cat){
  if(cat === "blocked" || cat === "overdue" || cat === "today" || cat === "pending" || cat === "review" || cat === "milestones"){
    return { label: "看我的工作", act: "go", view: "mine" };
  }
  if(cat === "plans") return { label: "去执行", act: "go", view: "testcases" };
  if(cat === "newproject") return { label: "新建项目", act: "go", view: "projects" };
  return { label: "开始 25 分钟", act: "focus", view: "" };
}

/* 选签：严重程度 + 新鲜度 + 固定抖动；结果是确定的，不用 Math.random。 */
export function pickFortune(dateStr, signals, recent, opts){
  var sig = normalizeSignals(signals);
  var uid = (opts && opts.userId) || "";
  var cands = [];
  function add(id, cat, weight){
    cands.push({ id: id, cat: cat, weight: weight });
  }
  if(sig.blocked > 0) add("blocked", "blocked", 100);
  if(sig.review > 0) add("review", "review", 94);
  if(sig.overdue > 0) add("overdue", "overdue", 90);
  if(sig.today > 0) add("today", "today", 84);
  if(sig.plans > 0) add("plans", "plans", 78);
  if(sig.milestones > 0) add("milestones", "milestones", 74);
  if(sig.pending > 0) add("pending", "pending", 60);
  var nx = nextHoliday(dateStr);
  if(nx){
    var nd = dayNum(nx.from) - dayNum(dateStr);
    if(nd > 0 && nd <= 14) add("holiday:" + nx.from, "holiday", 52);
  }
  var fest = festivalOn(dateStr);
  if(fest) add("festival:" + fest.key, "festival", 56);
  var dow = new Date(dayNum(dateStr) * DAY_MS).getUTCDay();
  if(dow === 1) add("monday", "monday", 42);
  var nextDay = isoOfDayNum(dayNum(dateStr) + 1);
  if(nextDay.slice(0, 7) !== dateStr.slice(0, 7)) add("monthend", "monthend", 40);
  if(sig.projectCount === 0) add("newproject", "newproject", 38);
  add("generic", "generic", 20);

  var served = Array.isArray(recent) ? recent : [];
  function daysAgo(id){
    var best = 999;
    for(var i = 0; i < served.length; i++){
      if(served[i] && served[i].id === id && served[i].date){
        var d = dayNum(dateStr) - dayNum(served[i].date);
        if(d >= 0 && d < best) best = d;
      }
    }
    return best;
  }

  cands.forEach(function(c){
    var ago = daysAgo(c.id);
    /* 数据类只降权（真实逾期不能因为「最近说过」就消失），趣味 / 发现类直接让位 */
    if(ago <= 14){
      if(c.cat === "generic" || c.cat === "blocked" || c.cat === "review"
        || c.cat === "overdue" || c.cat === "today" || c.cat === "plans"
        || c.cat === "milestones" || c.cat === "pending"){
        c.weight -= 18;
      }else{
        c.weight -= 100;
      }
    }else if(ago <= 21){
      c.weight -= 5;
    }
    c.score = c.weight + (hash32(uid + "|" + dateStr + "|" + c.id) % 1000) / 300;
  });
  cands.sort(function(a, b){
    if(b.score !== a.score) return b.score - a.score;
    return a.id < b.id ? -1 : 1;
  });
  return { id: cands[0].id, cat: cands[0].cat };
}
