/* core/nl-edit · 一句话修改工作项（按 workitem-nl 原型）
   只做本地确定性解析：负责人 / 优先级 / 截止日 / 关联需求。
   不调用模型、不新增后端接口；写入仍走原有 PUT /api/tasks/{id}。 */
import { API } from "./api.js";
import { rt } from "./state.js";
import { loadDraftOwnerOptions } from "../lib/people-picker.js";
import { demandNoText, fmtShortMD, iso, parseDate } from "../lib/format.js";

var CLOSED_DEMAND = { closed: 1, done: 1, rej: 1, canceled: 1 };

function baseToday(){
  if(rt && rt.TODAY) return rt.TODAY;
  if(rt && rt.TODAY_ISO) return parseDate(rt.TODAY_ISO);
  var d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
function addDaysTo(d, n){
  var x = new Date(d.getTime());
  x.setDate(x.getDate() + n);
  x.setHours(0, 0, 0, 0);
  return x;
}
function mondayOf(d){
  var x = new Date(d.getTime());
  var w = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - w);
  x.setHours(0, 0, 0, 0);
  return x;
}
export function fmtDue(value){
  if(!value) return "";
  var d = parseDate(value);
  if(!d || isNaN(d.getTime())) return String(value);
  return fmtShortMD(d);
}
export function demandLabel(d){
  if(!d) return "";
  var label = d.title || "未命名需求";
  if(d.demandNo) label += " " + demandNoText(d.demandNo);
  return label;
}

/* 截止日：绝对日期优先（2026-10-24 / 10-24 / 10月24日），其次今天/明天/后天、周几、下周五 */
function parseDueText(text){
  var t = String(text || "");
  var m = t.match(/(20\d{2})\s*[-\/.年]\s*(\d{1,2})\s*[-\/.月]\s*(\d{1,2})\s*日?/);
  if(m){
    var full = new Date(+m[1], +m[2] - 1, +m[3]);
    if(!isNaN(full.getTime())) return { date: full, label: fmtShortMD(full), phrase: m[0].replace(/\s+/g, "") };
  }
  m = t.match(/(\d{1,2})\s*[-\/月]\s*(\d{1,2})\s*日?/);
  if(m){
    var md = new Date(baseToday().getFullYear(), +m[1] - 1, +m[2]);
    if(!isNaN(md.getTime())) return { date: md, label: fmtShortMD(md), phrase: m[0].replace(/\s+/g, "") };
  }
  var base = baseToday(), rel = [["大后天", 3], ["后天", 2], ["明天", 1], ["今天", 0]];
  for(var i = 0; i < rel.length; i++){
    if(t.indexOf(rel[i][0]) >= 0){
      var rd = addDaysTo(base, rel[i][1]);
      return { date: rd, label: fmtShortMD(rd), phrase: rel[i][0] };
    }
  }
  var wm = t.match(/(下下周|下星期|下周|本星期|这星期|本周|这周|星期|周)([一二三四五六日天])/);
  if(wm){
    var idx = "一二三四五六日天".indexOf(wm[2]);
    if(idx > 6) idx = 6;
    var weeks = /^下下周$/.test(wm[1]) ? 2 : /^下/.test(wm[1]) ? 1 : 0;
    var wd = addDaysTo(mondayOf(base), weeks * 7 + idx);
    /* 只说「周五」时取最近一次（今天已过就顺延一周） */
    if(!/^(下下周|下星期|下周|本星期|这星期|本周|这周)/.test(wm[1]) && wd < base) wd = addDaysTo(wd, 7);
    return { date: wd, label: fmtShortMD(wd), phrase: wm[0] };
  }
  return null;
}

function ownerPhrase(text){
  var m = String(text || "").match(/(?:负责人|指派给|指派|分配给|分给|交给|给)\s*(?:给|由|改为|设为|是|为|：|:)?\s*([^\s，,。；;、]{1,20})/);
  if(!m) return "";
  return m[1].replace(/(截止|优先|日期|需求|下下周|下周|本周|这周|星期|周[一二三四五六日天]).*$/, "");
}
function resolveOwner(raw, owners){
  var needle = String(raw || "").replace(/^(?:给|由|是|为|：|:)/, "").trim();
  if(!needle) return null;
  if(/^(我|本人|自己)$/.test(needle)){
    var me = rt && rt.currentUser;
    if(me && me.id) return { id: me.id, name: me.displayName || me.username || "我" };
    return null;
  }
  var best = null;
  (owners || []).forEach(function(o){
    var nm = String((o && o.name) || "");
    if(!nm) return;
    if(nm === needle || needle.indexOf(nm) >= 0 || nm.indexOf(needle) >= 0){
      if(!best || nm.length > best.name.length) best = { id: o.id || "", name: nm };
    }
  });
  return best;
}
function resolveDemand(text, demands){
  var t = String(text || ""), list = (demands || []).filter(function(d){ return d && !CLOSED_DEMAND[d.status]; });
  if(!list.length) return null;
  var dm = t.match(/\bDM[-\s]?(\d{1,6})\b/i);
  if(dm){
    var no = Number(dm[1]);
    for(var i = 0; i < list.length; i++) if(Number(list[i].demandNo) === no) return list[i];
  }
  var needles = [];
  var bm = t.match(/[「『“"]([^」』”"]{1,40})[」』”"]/g) || [];
  bm.forEach(function(s){ needles.push(s.replace(/^[「『“"]|[」』”"]$/g, "")); });
  var rm = t.match(/(?:关联|挂到|挂靠|放到|归到)(?:到|在|于)?(?:需求)?\s*([^\s，,。；;、」』”"]{1,30})/);
  if(rm) needles.push(rm[1].replace(/需求$/, ""));
  for(var n = 0; n < needles.length; n++){
    var needle = needles[n].replace(/需求$/, "").trim();
    if(needle.length < 2) continue;
    var exact = null, loose = null;
    list.forEach(function(d){
      var title = String(d.title || "");
      if(!title) return;
      if(title === needle && !exact) exact = d;
      else if((title.indexOf(needle) >= 0 || needle.indexOf(title) >= 0) && (!loose || title.length > String(loose.title || "").length)) loose = d;
    });
    if(exact) return exact;
    if(loose) return loose;
  }
  /* 兜底：描述里直接出现了需求标题，且句子里带「关联/需求」意图 */
  if(/关联|需求/.test(t)){
    var sorted = list.slice().sort(function(a, b){ return String(b.title || "").length - String(a.title || "").length; });
    for(var k = 0; k < sorted.length; k++){
      var title = String(sorted[k].title || "");
      if(title.length >= 2 && t.indexOf(title) >= 0) return sorted[k];
    }
  }
  return null;
}

/* 解析一句话；ctx = { owners, demands } */
export function parseTaskCommand(text, ctx){
  ctx = ctx || {};
  var warnings = [], t = String(text || "").trim();
  var out = { owner: null, priority: null, dueDate: "", dueLabel: "", duePhrase: "", demand: null, warnings: warnings };
  if(!t) return out;
  var pr = t.match(/(?:优先级|优先)\s*(?:改为|设为|调为|定为|调整到|是|：|:)?\s*P([0-3])(?![0-9])/i)
    || t.match(/(?:^|[^A-Za-z0-9])P([0-3])(?![0-9])/i);
  if(pr) out.priority = "P" + pr[1];
  var rawOwner = ownerPhrase(t);
  if(rawOwner){
    var own = resolveOwner(rawOwner, ctx.owners);
    if(own){ out.owner = { id: own.id || "", name: own.name || "" }; }
    else warnings.push("没有找到成员「" + rawOwner + "」，负责人未变更");
  }
  var due = parseDueText(t);
  if(due){ out.dueDate = iso(due.date); out.dueLabel = due.label; out.duePhrase = due.phrase || due.label; }
  var dmd = resolveDemand(t, ctx.demands);
  if(dmd) out.demand = dmd;
  else if(/关联|需求/.test(t) && (ctx.demands || []).length) warnings.push("没有匹配到需求，需求关联未变更");
  return out;
}

/* 负责人候选 + 项目需求：一个项目按项目花名册；跨项目取共同成员，需求按项目逐条标注 */
export function loadNlContext(projectIds){
  var ids = [];
  (projectIds || []).forEach(function(id){ if(id && ids.indexOf(id) < 0) ids.push(id); });
  var ownerP;
  if(ids.length <= 1){
    ownerP = loadDraftOwnerOptions(ids[0] || "").catch(function(){ return []; });
  }else{
    ownerP = Promise.all(ids.map(function(id){
      return loadDraftOwnerOptions(id).catch(function(){ return []; });
    })).then(function(lists){
      var out = [];
      (lists[0] || []).forEach(function(o){
        if(lists.every(function(l){ return (l || []).some(function(x){ return x.id === o.id; }); })) out.push(o);
      });
      return out;
    });
  }
  var demandP = Promise.all(ids.map(function(id){
    return API.getAllPages("/api/demands", { reqId: id }).catch(function(){ return []; }).then(function(rows){
      return (rows || []).map(function(d){
        var copy = {};
        for(var k in d) copy[k] = d[k];
        if(!copy.reqId) copy.reqId = id;
        return copy;
      });
    });
  })).then(function(lists){
    var out = [];
    lists.forEach(function(l){ (l || []).forEach(function(d){ out.push(d); }); });
    return out.filter(function(d){ return d && !CLOSED_DEMAND[d.status]; });
  });
  return Promise.all([ownerP, demandP]).then(function(res){
    return { owners: res[0] || [], demands: res[1] || [], multiProject: ids.length > 1 };
  });
}

/* 把解析结果落到某条工作项：只列出与当前值不同的变更，避免空写入 */
export function buildNlChanges(task, parsed){
  var changes = [], blocked = "";
  if(!task || !parsed) return { changes: changes, blocked: blocked };
  if(parsed.owner){
    var sameOwner = parsed.owner.id
      ? String(task.ownerUserId || "") === String(parsed.owner.id)
      : String(task.owner || "") === String(parsed.owner.name || "");
    if(!sameOwner && parsed.owner.name){
      changes.push({ field: "owner", label: "负责人", before: task.owner || "未指派", after: parsed.owner.name,
        patch: { owner: parsed.owner.name, ownerUserId: parsed.owner.id || null } });
    }
  }
  /* 草稿行顺序与原型一致：负责人 → 关联需求 → 截止日 → 优先级 */
  if(parsed.demand){
    var dm = parsed.demand;
    if(dm.reqId && task.reqId && String(dm.reqId) !== String(task.reqId)){
      blocked = "所选需求属于其他项目，不能关联到本项目工作项";
    }else if(String(task.demandId || "") !== String(dm.id)){
      changes.push({ field: "demandId", label: "关联需求", before: task.demandTitle || "未关联", after: demandLabel(dm),
        patch: { demandId: dm.id } });
    }
  }
  if(parsed.dueDate && String(task.dueDate || "") !== parsed.dueDate){
    changes.push({ field: "dueDate", label: "截止日", before: fmtDue(task.dueDate) || "未设置", after: fmtDue(parsed.dueDate),
      patch: { dueDate: parsed.dueDate } });
  }
  if(parsed.priority && String(task.priority || "") !== parsed.priority){
    changes.push({ field: "priority", label: "优先级", before: task.priority || "—", after: parsed.priority,
      patch: { priority: parsed.priority } });
  }
  return { changes: changes, blocked: blocked };
}
export function mergePatch(changes){
  var patch = {};
  (changes || []).forEach(function(c){
    if(!c || !c.patch) return;
    for(var k in c.patch) patch[k] = c.patch[k];
  });
  return patch;
}
