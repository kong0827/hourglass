/* core/ai-proactive.js · AI 主动推荐 / 统一推荐关联条 / 上下文下一步 / 版本预检
 *
 * 边界（改之前先读）：
 *   1. 后端只读规则生成建议；前端只负责渲染、勾选确认与写入，未确认前不落库；
 *   2. 页面视图由其他批次维护，这里只做运行时注入（不碰静态模板与视图源码）；
 *   3. 忽略只记在本机 localStorage（hg.aiProactive.v1），按用户 + 对象 + 类型 7 天，
 *      不进通知中心、不落后端；可撤销/恢复；
 *   4. 没有命中依据、接口失败或全部忽略时不渲染、不占位、不弹错。
 */
import { API } from "./api.js";
import { rt } from "./state.js";
import { esc, toast, toastAction } from "./ui.js";
import { itemNoText } from "../lib/format.js";

var IGNORE_KEY = "hg.aiProactive.v1";
var IGNORE_MS = 7 * 24 * 3600 * 1000;
var TYPE_NAME = { doc: "文档", demand: "需求", task: "工作项", case: "用例" };

var ICO = {
  spark: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8l1.4 4 4 1.4-4 1.4L8 12.6 6.6 8.6l-4-1.4 4-1.4L8 1.8Z"/><path d="M12.8 11.2l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6.6-1.6Z" fill="currentColor" stroke="none"/></svg>',
  chev: '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3"/></svg>',
  check: '<svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.3l2.6 2.6L11 4.4"/></svg>'
};

var state = {
  booted: false,
  timer: 0,
  taskHost: null,
  taskId: null,
  taskPending: null,
  taskNoBar: false,
  lbar: null,
  pendingCreate: null,
  defectOpen: false,
  caseHidden: {},
  afterHost: null,
  lastVersionHash: "",
  preCache: {},
  ownerBar: null
};

/* ==================== 本机忽略存储（7 天） ==================== */

function igAll() {
  try {
    var raw = JSON.parse(localStorage.getItem(IGNORE_KEY) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch (e) { return {}; }
}
function igSave(o) {
  try { localStorage.setItem(IGNORE_KEY, JSON.stringify(o)); } catch (e) { /* 隐私模式忽略 */ }
}
function igPrune(o) {
  var now = Date.now();
  Object.keys(o).forEach(function (k) { if (!(o[k] > now)) delete o[k]; });
  return o;
}
function igKey(objectType, objectId, kind) {
  var uid = (rt.currentUser && rt.currentUser.id) || "anon";
  return [uid, objectType || "", objectId || "", kind || ""].join("|");
}
function igIs(objectType, objectId, kind) {
  var o = igPrune(igAll());
  return !!(o[igKey(objectType, objectId, kind)] > Date.now());
}
function igSet(objectType, objectId, kind) {
  var o = igPrune(igAll());
  o[igKey(objectType, objectId, kind)] = Date.now() + IGNORE_MS;
  igSave(o);
}
function igClear(objectType, objectId, kind) {
  var o = igPrune(igAll());
  delete o[igKey(objectType, objectId, kind)];
  igSave(o);
}

/* ==================== 基础工具 ==================== */

function hostEl(cls) {
  var d = document.createElement("div");
  d.className = "aip " + (cls || "");
  return d;
}
function cut(s, n) {
  s = String(s == null ? "" : s);
  return s.length > n ? s.slice(0, n) : s;
}
function plainText(html) {
  var d = document.createElement("div");
  d.innerHTML = String(html || "");
  return (d.textContent || "").replace(/\s+/g, " ").trim();
}
function bindHost(host, onAct) {
  host.addEventListener("click", function (e) {
    var el = e.target.closest("[data-aip-act]");
    if (!el || !host.contains(el)) return;
    if (el.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    onAct(el.getAttribute("data-aip-act"), el, e);
  });
  host.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var el = e.target.closest("[data-aip-act]");
    if (!el || !host.contains(el) || el.tagName === "BUTTON") return;
    e.preventDefault();
    onAct(el.getAttribute("data-aip-act"), el, e);
  });
}
function toastIgnored(n, kinds, objectType, objectId, rerender) {
  toastAction("已忽略 " + n + " 条，同类建议 7 天内不再提示", "撤销", function () {
    kinds.forEach(function (k) { igClear(objectType, objectId, k); });
    if (typeof rerender === "function") rerender();
  }, "", 8000);
}
function closeDemandDetailLayer(layer) {
  var l = layer || document.querySelector(".modal-layer.demand-detail");
  if (!l || !l.parentNode) return;
  if (typeof l.__uiOnClose === "function") {
    try { l.__uiOnClose(); return; } catch (e) { /* fallback */ }
  }
  var x = l.querySelector("[data-dem-x]");
  if (x) x.click(); else l.remove();
}

/* 统一导航：带视图参数的深链交给 router + 对应模块，避免只改 hash 不生效 */
function setHashRaw(h) {
  try { history.pushState(null, "", h); } catch (e) { try { window.location.hash = h; } catch (err2) { /* noop */ } }
}
function goto(href) {
  if (!href) return;
  closeDemandDetailLayer();
  var raw = String(href).replace(/^#\//, "");
  var qi = raw.indexOf("?");
  var view = qi >= 0 ? raw.slice(0, qi) : raw;
  var query = qi >= 0 ? raw.slice(qi + 1) : "";
  var params = {};
  query.split("&").forEach(function (p) {
    if (!p) return;
    var kv = p.split("=");
    params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
  });
  import("./router.js").then(function (r) {
    if (view === "demands" && params.demand) {
      setHashRaw(href);
      r.showView("demands").then(function () {
        import("../views/demands.js").then(function (m) { if (m.openDemandDetailById) m.openDemandDetailById(params.demand); }).catch(function () {});
      }).catch(function () {});
      return;
    }
    if (view === "board" && params.task) {
      setHashRaw(href);
      r.showView("board").then(function () {
        import("./task-actions.js").then(function (a) { if (a.openTaskById) a.openTaskById(params.task); }).catch(function () {});
      }).catch(function () {});
      return;
    }
    if (view === "testcases" && params.plan) {
      setHashRaw("#/testcases");
      r.showView("testcases").then(function () {
        import("../views/testcases.js").then(function (m) {
          if (m.openPlanInProject) m.openPlanInProject(params.reqId || "", params.plan);
        }).catch(function () {});
      }).catch(function () {});
      return;
    }
    setHashRaw(href);
    r.showView(view).catch(function () {});
  }).catch(function () {
    try { window.location.hash = href; } catch (e) { /* noop */ }
  });
}

/* ==================== 下一步动作（next-actions）统一执行 ==================== */

function runNextAction(action, ctx) {
  if (!action) return;
  action = Object.assign({}, action);
  if (action.prefill && typeof action.prefill !== "object") action.prefill = {};
  var prefill = action.prefill || {};
  var act = action.act || "";
  var objId = (ctx && ctx.objectId) || prefill.demandId || "";
  var reqId = (ctx && (ctx.reqId || ctx.projectId)) || prefill.reqId || "";
  var title = (ctx && ctx.title) || prefill.title || "";
  if (act === "demand.split" && objId) {
    closeDemandDetailLayer();
    import("../views/demands.js").then(function (m) {
      if (m.openDemandSplitById) m.openDemandSplitById(objId);
      else if (action.href) goto(action.href);
    }).catch(function () { if (action.href) goto(action.href); });
    return;
  }
  if (act === "demand.plan" && objId) {
    import("../views/demands.js").then(function (m) {
      if (m.openPlanDialog) m.openPlanDialog(objId, false);
      else if (action.href) goto(action.href);
    }).catch(function () { if (action.href) goto(action.href); });
    return;
  }
  if (action.key === "gen_cases" || act === "demand.gen_cases") {
    import("./router.js").then(function (r) {
      return r.showView("testcases").then(function () {
        setTimeout(function () {
          import("../views/testcases.js").then(function (m) {
            if (m.openCaseCreateForDemand && reqId) {
              m.openCaseCreateForDemand(reqId, { id: prefill.demandId || objId, title: title || "本需求", status: "pass" });
            } else if (action.href) goto(action.href);
          }).catch(function () { if (action.href) goto(action.href); });
        }, 220);
      });
    }).catch(function () { if (action.href) goto(action.href); });
    return;
  }
  if (action.href) goto(action.href);
}

/* ==================== 一、需求详情：对象页建议条 ==================== */

function visibleDemandSugs(ctx) {
  var list = (ctx.data && ctx.data.suggestions) || [];
  return list.filter(function (s) { return !igIs("demand", ctx.id, s.key); });
}

function demandAddr(ctx, key) {
  return key + ":" + ctx.id;
}

function syncDemandSbar() {
  var layer = document.querySelector(".modal-layer.demand-detail[data-ai-demand]");
  if (!layer) return;
  var id = layer.getAttribute("data-ai-demand") || "";
  if (!id) return;
  var existing = layer.querySelector("[data-aip-host='demand-sbar']");
  if (layer.__aipSbarId === id && existing && existing.isConnected) return;
  if (layer.__aipSbarId === id && layer.__aipNoSbar) return;
  layer.__aipSbarId = id;
  if (existing) existing.remove();
  var host = hostEl("aip-demand-sbar");
  host.setAttribute("data-aip-host", "demand-sbar");
  var anchor = layer.querySelector("#demandRemindSuggest");
  if (anchor && anchor.parentNode) {
    anchor.insertAdjacentElement("afterend", host);
  } else {
    var tabs = layer.querySelector(".demand-tabs");
    if (tabs && tabs.parentNode) tabs.parentNode.insertBefore(host, tabs);
    else layer.appendChild(host);
  }
  var ctx = { layer: layer, id: id, data: null, open: true, choice: {}, sel: {}, adopted: null };
  host.__ctx = ctx;
  bindHost(host, function (act, el) { demandSbarAct(host, ctx, act, el); });
  host.addEventListener("change", function (e) {
    var cb = e.target.closest("input[data-aip-cb='demand-cand']");
    if (!cb) return;
    var k = cb.getAttribute("data-type") + ":" + cb.getAttribute("data-id");
    if (cb.checked) ctx.sel[k] = true; else delete ctx.sel[k];
    var sug = (ctx.data.suggestions || []).filter(function (s) { return s.key === "link"; })[0];
    var btn = host.querySelector("[data-aip-act='demand-link-apply']");
    if (btn && sug) {
      var n = collectDemandCands(ctx, sug).tasks.length + collectDemandCands(ctx, sug).docs.length;
      btn.textContent = "关联所选（" + n + "）";
      btn.disabled = !n;
    }
  });
  API.get("/api/ai/demand-suggestions", { demandId: id }).then(function (data) {
    if (!ctx.layer.isConnected || ctx.layer.getAttribute("data-ai-demand") !== id) return;
    ctx.data = data || {};
    if (!ctx.data.found || !(ctx.data.suggestions || []).length) {
      ctx.layer.__aipNoSbar = true;
      host.innerHTML = "";
      host.hidden = true;
      return;
    }
    ctx.layer.__aipNoSbar = false;
    renderDemandSbar(host, ctx);
  }).catch(function () {
    host.remove();
    ctx.layer.__aipSbarId = null;
  });
}

function collectDemandCands(ctx, sug) {
  var out = { tasks: [], docs: [] };
  var c = (sug && sug.candidates) || {};
  (c.tasks || []).forEach(function (t) { if (ctx.sel["task:" + t.id]) out.tasks.push({ raw: t, key: "task:" + t.id }); });
  (c.docs || []).forEach(function (d) { if (ctx.sel["doc:" + d.id]) out.docs.push({ raw: d, key: "doc:" + d.id }); });
  return out;
}

function demandCandRow(type, it, ctx) {
  var k = type + ":" + it.id;
  var cls = type === "task" ? "task" : "doc";
  var label = type === "task" ? "工作项" : "文档";
  var name = (it.itemNo ? esc(it.itemNo) + " " : "") + esc(it.title || "");
  return '<label class="lrow"><input type="checkbox" data-aip-cb="demand-cand" data-type="' + type + '" data-id="' + esc(it.id) + '"' + (ctx.sel[k] ? " checked" : "") + ">"
    + '<span class="lt ' + cls + '">' + label + "</span>"
    + '<span class="lrow-main"><span class="lname">' + name + '</span><span class="lwhy">' + esc(it.reason || "") + "</span></span>"
    + (it.lowConfidence ? '<span class="lweak">建议核对</span>' : "") + "</label>";
}

function demandPickerHTML(ctx, sug) {
  var c = (sug && sug.candidates) || {};
  var tasks = c.tasks || [];
  var docs = c.docs || [];
  if (!tasks.length && !docs.length) return "";
  var picked = collectDemandCands(ctx, sug);
  var n = picked.tasks.length + picked.docs.length;
  var rows = tasks.map(function (t) { return demandCandRow("task", t, ctx); }).join("")
    + docs.map(function (d) { return demandCandRow("doc", d, ctx); }).join("");
  return '<div class="lbar" style="margin:0 0 8px"><div class="lbar-rows">' + rows + '</div>'
    + '<div class="lbar-f"><span class="hint">勾选并确认后才会建立关联；不勾选不会写入</span>'
    + '<button class="btn sm primary" type="button" data-aip-act="demand-link-apply"' + (n ? "" : " disabled") + ">关联所选（" + n + "）</button></div></div>";
}

function renderDemandSbar(host, ctx) {
  if (!host.isConnected) return;
  if (ctx.adopted) {
    var a = ctx.adopted;
    var parts = [];
    if ((a.tasks || []).length) parts.push("<b>" + a.tasks.length + " 个工作项</b>");
    if ((a.docs || []).length) parts.push("<b>" + a.docs.length + " 份文档</b>");
    host.hidden = false;
    host.innerHTML = '<div class="sbar open" role="status"><div class="sbar-done"><span class="ok">' + ICO.check + "</span><span>已关联 " + parts.join("、") + '</span><span class="sp"></span>'
      + '<button class="btn xs ghost" type="button" data-aip-act="demand-view-rel">查看关联</button>'
      + '<button class="btn xs" type="button" data-aip-act="demand-undo-adopt">撤销</button></div>'
      + '<div class="sbar-note">采纳只建立关联，不改正文；撤销会移除本次关联。</div></div>';
    return;
  }
  var rem = visibleDemandSugs(ctx);
  if (!rem.length) { host.innerHTML = ""; host.hidden = true; return; }
  host.hidden = false;
  var open = !!ctx.open;
  var html = '<div class="sbar' + (open ? " open" : "") + '" role="region" aria-label="AI 建议">'
    + '<div class="sbar-h" data-aip-act="demand-toggle" role="button" tabindex="0" aria-expanded="' + open + '">'
    + '<span class="sbar-ico">' + ICO.spark + '</span><span class="sbar-title">' + rem.length + " 条建议</span>"
    + '<span class="sbar-sum">' + esc(rem[0].title || "") + "</span>"
    + '<button class="sbar-link" type="button" data-aip-act="demand-ignore-all">忽略全部</button>'
    + '<span class="sbar-chev">' + ICO.chev + "</span></div>";
  if (open) {
    html += '<div class="sbar-body">';
    rem.forEach(function (s) {
      html += '<div class="sug"><div class="sug-main"><div class="sug-t">' + esc(s.title || "") + "</div>"
        + '<div class="sug-why">' + (s.basis || []).map(function (b) { return '<span class="why">' + esc(b) + "</span>"; }).join("") + "</div></div>"
        + '<div class="sug-acts">';
      if (s.type === "link") {
        html += '<button class="btn xs" type="button" data-aip-act="demand-open-link" data-sug="' + esc(s.key) + '" aria-expanded="' + (ctx.choice[s.key] ? "true" : "false") + '">' + esc(s.actionLabel || "查看并关联") + "</button>";
      } else {
        html += '<button class="btn xs" type="button" data-aip-act="demand-open-dup" data-target="' + esc(s.targetId || "") + '">' + esc(s.actionLabel || "查看对比") + "</button>";
      }
      html += '<button class="btn xs ghost" type="button" data-aip-act="demand-ignore-item" data-sug="' + esc(s.key) + '">忽略</button></div></div>';
      if (s.type === "link" && ctx.choice[s.key]) html += demandPickerHTML(ctx, s);
    });
    html += "</div>";
  }
  html += "</div>";
  host.innerHTML = html;
}

function demandSbarAct(host, ctx, act, el) {
  if (act === "demand-toggle") { ctx.open = !ctx.open; renderDemandSbar(host, ctx); return; }
  if (act === "demand-ignore-item") {
    var k = el.getAttribute("data-sug") || "";
    if (!k) return;
    igSet("demand", ctx.id, k);
    renderDemandSbar(host, ctx);
    toastIgnored(1, [k], "demand", ctx.id, function () { renderDemandSbar(host, ctx); });
    return;
  }
  if (act === "demand-ignore-all") {
    var keys = visibleDemandSugs(ctx).map(function (s) { return s.key; });
    if (!keys.length) return;
    keys.forEach(function (key) { igSet("demand", ctx.id, key); });
    renderDemandSbar(host, ctx);
    toastIgnored(keys.length, keys, "demand", ctx.id, function () { renderDemandSbar(host, ctx); });
    return;
  }
  if (act === "demand-open-link") {
    var sk = el.getAttribute("data-sug") || "link";
    ctx.choice[sk] = !ctx.choice[sk];
    renderDemandSbar(host, ctx);
    return;
  }
  if (act === "demand-link-apply") { demandApplyLinks(host, ctx, el); return; }
  if (act === "demand-undo-adopt") { demandUndoAdopt(host, ctx); return; }
  if (act === "demand-view-rel") {
    var tab = ctx.layer.querySelector('[data-dem-tab="rel"]');
    if (tab) tab.click();
    return;
  }
  if (act === "demand-open-dup") {
    var target = el.getAttribute("data-target") || "";
    if (!target) return;
    closeDemandDetailLayer(ctx.layer);
    goto("#/demands?demand=" + encodeURIComponent(target));
    return;
  }
}

function demandApplyLinks(host, ctx, btn) {
  var sug = (ctx.data.suggestions || []).filter(function (s) { return s.type === "link"; })[0];
  if (!sug) return;
  var picked = collectDemandCands(ctx, sug);
  if (!picked.tasks.length && !picked.docs.length) return;
  if (btn) btn.disabled = true;
  var okTasks = [], okDocs = [];
  var calls = [];
  if (picked.tasks.length) {
    var ids = picked.tasks.map(function (x) { return x.raw.id; });
    calls.push(API.post("/api/demands/" + encodeURIComponent(ctx.id) + "/tasks/bind", { taskIds: ids }).then(function () {
      okTasks = picked.tasks.map(function (x) { return x.raw; });
    }));
  }
  picked.docs.forEach(function (x) {
    calls.push(API.post("/api/demands/" + encodeURIComponent(ctx.id) + "/docs", { docId: x.raw.id }).then(function () {
      okDocs.push(x.raw);
    }));
  });
  Promise.all(calls.map(function (p) { return p.then(function () { return null; }, function (e) { return e || new Error("fail"); }); })).then(function (rs) {
    var failed = rs.filter(Boolean).length;
    if (!okTasks.length && !okDocs.length) {
      toast("关联失败，请稍后重试", "bad");
      renderDemandSbar(host, ctx);
      return;
    }
    ctx.adopted = { tasks: okTasks, docs: okDocs };
    ctx.sel = {};
    ctx.choice = {};
    renderDemandSbar(host, ctx);
    if (failed) toast("部分关联失败（" + failed + " 项），可重试或手动关联", "warn");
    else {
      var msg = [];
      if (okTasks.length) msg.push("已关联 " + okTasks.length + " 个工作项");
      if (okDocs.length) msg.push(okDocs.length + " 份文档");
      toast(msg.join("、"), "fs");
    }
  });
}

function demandUndoAdopt(host, ctx) {
  var a = ctx.adopted;
  if (!a) return;
  var calls = [];
  (a.tasks || []).forEach(function (t) {
    calls.push(import("./shortcuts.js").then(function (sc) {
      return API.get("/api/task/" + encodeURIComponent(t.id)).then(function (task) {
        return API.put("/api/tasks/" + encodeURIComponent(t.id), sc.taskPayloadWith(task, { demandId: "" }));
      });
    }));
  });
  (a.docs || []).forEach(function (d) {
    calls.push(API.del("/api/demands/" + encodeURIComponent(ctx.id) + "/docs/" + encodeURIComponent(d.id)));
  });
  if (!calls.length) return;
  Promise.all(calls.map(function (p) { return p.then(function () { return null; }, function (e) { return e || new Error("fail"); }); })).then(function (rs) {
    var failed = rs.filter(Boolean).length;
    if (failed === calls.length) { toast("撤销失败，请稍后重试", "bad"); return; }
    ctx.adopted = null;
    renderDemandSbar(host, ctx);
    toast(failed ? "部分撤销失败（" + failed + " 项）" : "已撤销本次关联", failed ? "warn" : "fs");
  });
}

/* ==================== 二、新建需求：统一推荐关联条（.lbar） ==================== */

function demandDialogEl() { return document.getElementById("dlgDemand"); }
function demandCreating() {
  var t = document.getElementById("demandFormTitle");
  return !!(t && String(t.textContent || "").indexOf("新建") === 0);
}

function syncDemandLbar() {
  var dlg = demandDialogEl();
  if (!dlg) return;
  var openCreate = dlg.classList.contains("open") && demandCreating();
  if (!openCreate) {
    if (state.lbar && state.lbar.host) { try { state.lbar.host.remove(); } catch (e) { /* noop */ } }
    /* 取消/关闭新建弹窗时丢弃未保存的关联选择，避免串到下一次新建 */
    state.pendingCreate = null;
    state.lbar = null;
    return;
  }
  var scroll = dlg.querySelector(".demand-scroll");
  if (!scroll) return;
  var host = dlg.querySelector("[data-aip-host='demand-lbar']");
  if (host && state.lbar && state.lbar.host === host && host.isConnected) return;
  if (host) host.remove();
  state.pendingCreate = null;
  host = hostEl("aip-demand-lbar");
  host.setAttribute("data-aip-host", "demand-lbar");
  var sec = scroll.querySelector(".demand-sec");
  if (sec && sec.parentNode === scroll) sec.insertAdjacentElement("afterend", host);
  else scroll.insertBefore(host, scroll.firstChild);
  var ctx = { host: host, seq: 0, data: null, sel: {}, applied: [], reqId: "", title: "", timer: 0, fetchedKey: "" };
  host.__ctx = ctx;
  state.lbar = ctx;
  bindHost(host, function (act, el) { lbarAct(ctx, act, el); });
  host.addEventListener("change", function (e) {
    var cb = e.target.closest("input[data-aip-cb='create-cand']");
    if (!cb) return;
    var k = cb.getAttribute("data-key") || "";
    var it = lbarFind(ctx, k);
    if (cb.checked && it) ctx.sel[k] = it; else delete ctx.sel[k];
    var btn = host.querySelector("[data-aip-act='create-apply']");
    if (btn) {
      var n = Object.keys(ctx.sel).length;
      btn.textContent = "关联所选（" + n + "）";
      btn.disabled = !n;
    }
  });
  setTimeout(function () { if (state.lbar === ctx) refreshLbar(ctx); }, 40);
}

function lbarFind(ctx, key) {
  var items = (ctx.data && ctx.data.items) || [];
  for (var i = 0; i < items.length; i++) {
    if (items[i].type + ":" + items[i].id === key) return items[i];
  }
  return null;
}

function lbarSchedule(ctx, delay) {
  clearTimeout(ctx.timer);
  ctx.timer = setTimeout(function () {
    if (state.lbar === ctx) refreshLbar(ctx);
  }, delay == null ? 650 : delay);
}

function refreshLbar(ctx) {
  var dlg = demandDialogEl();
  if (!dlg || !dlg.classList.contains("open") || !demandCreating()) return;
  if (ctx.applied && ctx.applied.length) return;
  var reqEl = document.getElementById("dReq");
  var titleEl = document.getElementById("dTitle");
  var descEl = document.getElementById("dDesc");
  var reqId = reqEl ? String(reqEl.value || "") : "";
  var title = titleEl ? String(titleEl.value || "").trim() : "";
  var desc = descEl ? plainText(descEl.value || "") : "";
  ctx.reqId = reqId;
  ctx.title = title;
  if (igIs("demandCreate", reqId || "none", "link")) {
    ctx.data = null;
    ctx.seq++;
    renderLbarIgnored(ctx);
    return;
  }
  if (!reqId || title.length < 3) {
    ctx.seq++;
    ctx.data = null;
    ctx.host.innerHTML = "";
    ctx.host.hidden = true;
    return;
  }
  ctx.seq++;
  var seq = ctx.seq;
  var key = reqId + "|" + title + "|" + desc;
  API.get("/api/ai/link-candidates", { projectId: reqId, title: title, description: desc }).then(function (data) {
    if (state.lbar !== ctx || ctx.seq !== seq || !ctx.host.isConnected) return;
    ctx.data = data || {};
    ctx.fetchedKey = key;
    var items = ctx.data.items || [];
    if (!items.length) {
      ctx.host.innerHTML = "";
      ctx.host.hidden = true;
      return;
    }
    var keep = {};
    items.forEach(function (it) {
      if (it.type !== "doc" && it.type !== "task") return;
      var k = it.type + ":" + it.id;
      if (ctx.sel[k]) keep[k] = ctx.sel[k];
    });
    ctx.sel = keep;
    renderLbar(ctx);
  }).catch(function () {
    if (state.lbar === ctx && ctx.seq === seq) {
      ctx.host.innerHTML = "";
      ctx.host.hidden = true;
    }
  });
}

function renderLbarIgnored(ctx) {
  var host = ctx.host;
  if (!host || !host.isConnected) return;
  host.hidden = false;
  host.innerHTML = '<div class="lbar-none">已忽略推荐关联，7 天内不再提示。<button class="sbar-link" type="button" data-aip-act="create-restore">恢复推荐</button></div>';
}

function renderLbarApplied(ctx) {
  var host = ctx.host;
  if (!host || !host.isConnected) return;
  var items = ctx.applied || [];
  host.hidden = false;
  host.innerHTML = '<div class="lbar"><div class="lbar-h"><span class="lbar-title">' + ICO.spark + ' 推荐关联</span><span class="lbar-note">已关联 ' + items.length + ' 项，随本次保存写入</span></div>'
    + '<div class="lbar-done"><span class="ok">' + ICO.check + '</span><div class="lchips">' + items.map(function (it) {
      return '<span class="lchip"><span class="lt ' + esc(it.type) + '">' + esc(TYPE_NAME[it.type] || it.type) + "</span><span>" + esc(it.title || "") + "</span></span>";
    }).join("") + '</div><button class="btn xs ghost" type="button" data-aip-act="create-undo-apply">撤销</button></div>'
    + '<div class="lbar-note2">未勾选的对象不会建立关联；可在保存前随时撤销。</div></div>';
}

function renderLbar(ctx) {
  var host = ctx.host;
  if (!host || !host.isConnected) return;
  var items = (ctx.data && ctx.data.items) || [];
  if (!items.length) { host.innerHTML = ""; host.hidden = true; return; }
  host.hidden = false;
  var n = Object.keys(ctx.sel).length;
  var rows = items.map(function (it) {
    var k = it.type + ":" + it.id;
    var linkable = it.type === "doc" || it.type === "task";
    var name = (it.itemNo ? esc(it.itemNo) + " " : "") + esc(it.title || "");
    var right = it.lowConfidence ? '<span class="lweak">建议核对</span>' : "";
    if (!linkable) right = '<span class="lweak" title="该类型暂不支持在保存时自动关联，保存后可在详情里手动处理">保存后手动关联</span>';
    return '<div class="lrow' + (linkable ? "" : " is-info") + '">'
      + (linkable ? '<input type="checkbox" data-aip-cb="create-cand" data-key="' + esc(k) + '"' + (ctx.sel[k] ? " checked" : "") + ">" : '<span style="width:14px;flex:none"></span>')
      + '<span class="lt ' + esc(it.type) + '">' + esc(TYPE_NAME[it.type] || it.type) + "</span>"
      + '<span class="lrow-main"><span class="lname">' + name + '</span><span class="lwhy">' + esc(it.reason || "") + "</span></span>"
      + right + "</div>";
  }).join("");
  host.innerHTML = '<div class="lbar"><div class="lbar-h"><span class="lbar-title">' + ICO.spark + ' 推荐关联 <span class="cnt-pill">' + items.length + "</span></span>"
    + '<span class="lbar-note">按标题、项目与描述匹配</span>'
    + '<button class="sbar-link" type="button" data-aip-act="create-ignore-all">全部忽略</button></div>'
    + '<div class="lbar-rows">' + rows + "</div>"
    + '<div class="lbar-f"><span class="hint">勾选后随保存建立关联；不勾选不会写入</span>'
    + '<button class="btn sm primary" type="button" data-aip-act="create-apply"' + (n ? "" : " disabled") + ">关联所选（" + n + "）</button></div></div>";
}

function lbarAct(ctx, act, el) {
  if (act === "create-ignore-all") {
    igSet("demandCreate", ctx.reqId || "none", "link");
    ctx.sel = {};
    renderLbarIgnored(ctx);
    toastAction("已忽略推荐关联，7 天内不再提示", "撤销", function () {
      igClear("demandCreate", ctx.reqId || "none", "link");
      if (state.lbar === ctx) refreshLbar(ctx);
    }, "", 8000);
    return;
  }
  if (act === "create-restore") {
    igClear("demandCreate", ctx.reqId || "none", "link");
    refreshLbar(ctx);
    return;
  }
  if (act === "create-apply") {
    var items = Object.keys(ctx.sel).map(function (k) { return ctx.sel[k]; }).filter(function (it) {
      return it && (it.type === "doc" || it.type === "task");
    });
    if (!items.length) return;
    ctx.applied = items;
    state.pendingCreate = { reqId: ctx.reqId, title: ctx.title, items: items };
    renderLbarApplied(ctx);
    toast("已选择 " + items.length + " 项，保存需求后将建立关联", "fs");
    return;
  }
  if (act === "create-undo-apply") {
    ctx.applied = [];
    state.pendingCreate = null;
    renderLbar(ctx);
    return;
  }
}

function onDemandCreated(e) {
  var d = (e && e.detail) || {};
  var id = d.id;
  var pending = state.pendingCreate;
  state.pendingCreate = null;
  if (state.lbar) state.lbar.applied = [];
  if (!id || !pending || !pending.items || !pending.items.length) return;
  var tasks = pending.items.filter(function (it) { return it.type === "task"; }).map(function (it) { return it.id; });
  var docs = pending.items.filter(function (it) { return it.type === "doc"; }).map(function (it) { return it.id; });
  var calls = [];
  if (tasks.length) calls.push(API.post("/api/demands/" + encodeURIComponent(id) + "/tasks/bind", { taskIds: tasks }).then(function () { return 1; }));
  docs.forEach(function (docId) {
    calls.push(API.post("/api/demands/" + encodeURIComponent(id) + "/docs", { docId: docId }).then(function () { return 1; }));
  });
  if (!calls.length) return;
  Promise.all(calls.map(function (p) { return p.then(function (v) { return v; }, function () { return 0; }); })).then(function (rs) {
    var ok = rs.reduce(function (a, b) { return a + b; }, 0);
    var bad = rs.length - ok;
    if (bad) toast("需求已创建，但推荐关联有 " + bad + " 项未写入，可在「关联」里补上", "warn");
    else toast("已随需求保存建立 " + ok + " 项关联", "fs");
  });
}

/* ==================== 三、新建需求保存后：下一步条 ==================== */

function doOnDemandSaved(e) {
  var d = (e && e.detail) || {};
  if (!d.id) return;
  showAfterSave(d);
}

function showAfterSave(detail) {
  var page = document.getElementById("demandsPage");
  if (!page) return;
  if (state.afterHost) { try { state.afterHost.remove(); } catch (e) { /* noop */ } state.afterHost = null; }
  var host = hostEl("aip-after-bar");
  host.setAttribute("data-aip-host", "after-bar");
  var toolbar = page.querySelector(".page-toolbar");
  if (toolbar && toolbar.parentNode === page) toolbar.insertAdjacentElement("afterend", host);
  else page.insertBefore(host, page.firstChild);
  state.afterHost = host;
  var ctx = {
    id: detail.id, title: detail.title || "", reqId: detail.reqId || "", itemNo: detail.itemNo || "",
    actions: [], note: "", open: true, more: false, collapsed: false
  };
  host.__ctx = ctx;
  bindHost(host, function (act, el) { afterBarAct(host, ctx, act, el); });
  API.get("/api/ai/next-actions", { objectType: "demand", objectId: ctx.id, after: "demand.saved" }).then(function (data) {
    if (!host.isConnected) return;
    ctx.actions = (data && data.actions) || [];
    ctx.note = (data && data.note) || "";
    if (!ctx.actions.length) { host.remove(); state.afterHost = null; return; }
    renderAfterBar(host, ctx);
  }).catch(function () { host.remove(); state.afterHost = null; });
}

function renderAfterBar(host, ctx) {
  if (!host.isConnected) return;
  if (ctx.collapsed) {
    host.innerHTML = '<div class="lbar-none" style="padding:0">下一步已收起　<button class="sbar-link" type="button" data-aip-act="after-expand">展开</button></div>';
    return;
  }
  var primary = ctx.actions.filter(function (a) { return a.primary; }).slice(0, 2);
  if (!primary.length) primary = ctx.actions.slice(0, 2);
  var rest = ctx.actions.filter(function (a) { return primary.indexOf(a) < 0; });
  var html = '<div class="nextbar" role="region" aria-label="下一步">'
    + '<span class="nb-ok">' + ICO.check + ' 需求已保存</span><span class="nb-lbl">下一步</span>';
  primary.forEach(function (a) {
    var idx = ctx.actions.indexOf(a);
    html += '<button class="btn sm' + (a.draft ? " plum" : "") + '" type="button" data-aip-act="after-run" data-idx="' + idx + '" title="' + esc(a.hint || "") + '">'
      + (a.draft ? ICO.spark + " " : "") + esc(a.label || a.key) + "</button>";
  });
  if (rest.length) {
    html += '<span class="nmore-wrap"><button class="nmore" type="button" data-aip-act="after-more" aria-expanded="' + (!!ctx.more) + '">更多 ' + ICO.chev + "</button>"
      + (ctx.more ? '<span class="nmenu" role="menu">' + rest.map(function (a) {
        var idx = ctx.actions.indexOf(a);
        return '<button type="button" role="menuitem" data-aip-act="after-run" data-idx="' + idx + '" title="' + esc(a.hint || "") + '"><span>' + esc(a.label || a.key) + '</span><span class="mwhy">' + esc(a.reason || (a.draft ? "AI · 草稿" : "")) + "</span></button>";
      }).join("") + "</span>" : "") + "</span>";
  }
  html += '<span class="sp"></span><button class="sbar-link" type="button" data-aip-act="after-collapse">收起</button>'
    + '<div class="nb-detail">' + esc(ctx.note || "下一步动作只生成草稿或预填入口，必须由人确认后才会写入。") + "</div></div>";
  host.innerHTML = html;
}

function afterBarAct(host, ctx, act, el) {
  if (act === "after-more") { ctx.more = !ctx.more; renderAfterBar(host, ctx); return; }
  if (act === "after-collapse") { ctx.collapsed = true; renderAfterBar(host, ctx); return; }
  if (act === "after-expand") { ctx.collapsed = false; renderAfterBar(host, ctx); return; }
  if (act === "after-run") {
    var idx = parseInt(el.getAttribute("data-idx") || "-1", 10);
    var a = ctx.actions[idx];
    if (!a) return;
    ctx.more = false;
    renderAfterBar(host, ctx);
    runNextAction(a, { objectType: "demand", objectId: ctx.id, title: ctx.title, reqId: ctx.reqId });
    return;
  }
}

/* ==================== 四、用例失败：下一步条 + 相似失败 ==================== */

function syncCaseBar() {
  var dlg = document.getElementById("dlgCase");
  var view = document.getElementById("caseDetailView");
  if (!dlg || !view) return;
  if (!dlg.classList.contains("open") || view.hidden) return;
  var head = view.querySelector(".case-detail-head:not(.case-detail-head-edit)");
  if (!head) return;
  var hostOld = view.querySelector("[data-aip-host='case-bar']");
  if (view.__aipCaseHead === head && (hostOld && hostOld.isConnected || view.__aipCaseDone === view.__aipCaseId)) return;
  if (view.__aipCaseBusy) return;
  view.__aipCaseBusy = true;
  import("../views/testcases.js").then(function (m) {
    var info = m && m.aiContext ? m.aiContext() : null;
    var cid = info && info.caseId;
    if (!cid) { view.__aipCaseBusy = false; return; }
    view.__aipCaseHead = head;
    view.__aipCaseId = cid;
    API.get("/api/test-cases/" + encodeURIComponent(cid)).then(function (c) {
      view.__aipCaseBusy = false;
      var cur = document.getElementById("caseDetailView");
      if (!cur || cur.hidden || !document.getElementById("dlgCase").classList.contains("open")) return;
      var info2 = m.aiContext ? m.aiContext() : null;
      if (!info2 || info2.caseId !== cid) return;
      var old = cur.querySelector("[data-aip-host='case-bar']");
      if (old) old.remove();
      if (!c || c.latestStatus !== "failed") { cur.__aipCaseDone = cid; return; }
      if (state.caseHidden[cid]) { cur.__aipCaseDone = cid; return; }
      if (cur.__aipCaseHead !== head) return;
      var hd = cur.querySelector(".case-detail-head:not(.case-detail-head-edit)");
      if (!hd) return;
      var host = hostEl("aip-case-bar");
      host.setAttribute("data-aip-host", "case-bar");
      hd.insertAdjacentElement("afterend", host);
      var ctx = { view: cur, cid: cid, c: c, head: head, sim: null, simOpen: false, regOn: false, regBusy: false };
      host.__ctx = ctx;
      cur.__aipCaseDone = cid;
      bindHost(host, function (act, el) { caseBarAct(host, ctx, act, el); });
      renderCaseBar(host, ctx);
      API.post("/api/similar/check", { kind: "defect", projectId: c.reqId || info2.projectId || "", title: c.title || "", description: c.latestNote || "" }).then(function (res) {
        if (!host.isConnected) return;
        ctx.sim = (res && res.items) || [];
        if (ctx.sim.length && !ctx.hidden) renderCaseBar(host, ctx);
      }).catch(function () { /* 相似失败只读；失败不占位 */ });
    }).catch(function () {
      view.__aipCaseBusy = false;
      view.__aipCaseDone = cid;
    });
  }).catch(function () { view.__aipCaseBusy = false; });
}

function renderCaseBar(host, ctx) {
  if (!host.isConnected) return;
  if (ctx.hidden) { host.innerHTML = ""; return; }
  var c = ctx.c || {};
  var kb = c.latestBugTaskId;
  var needsDefect = !kb || c.latestRunBugTaskId === null;
  var html = "";
  if (!needsDefect && kb) {
    html += '<div class="aip-case-receipt"><span class="ok">' + ICO.check + "</span><span>已创建缺陷 <b>"
      + esc(c.latestBugTaskTitle || "本次失败") + '</b></span><span class="sp"></span>'
      + '<button class="btn xs ghost" type="button" data-aip-act="case-open-bug" data-bug="' + esc(kb) + '">查看缺陷</button></div>';
  }
  html += '<div class="nextbar" role="region" aria-label="下一步">'
    + '<span class="nb-ok">' + ICO.check + ' 已记录失败</span><span class="nb-lbl">下一步</span>';
  if (needsDefect) {
    html += '<button class="btn sm primary" type="button" data-aip-act="case-defect" title="带入失败步骤、环境与截图；先落草稿，确认后创建">转缺陷并带入失败信息</button>';
  }
  if (ctx.sim && ctx.sim.length) {
    html += '<button class="btn sm' + (ctx.simOpen ? " on" : "") + '" type="button" data-aip-act="case-sim">相似失败（' + ctx.sim.length + "）</button>";
  }
  html += '<button class="btn sm' + (ctx.regOn ? " on" : "") + '" type="button" data-aip-act="case-reg"'
    + (kb ? "" : ' disabled title="先创建或关联缺陷后再标记加入回归"') + ">"
    + (ctx.regOn ? ICO.check + " 已加入回归" : "加入回归") + "</button>";
  html += '<span class="sp"></span><button class="sbar-link" type="button" data-aip-act="case-hide">收起</button>';
  html += '<div class="nb-detail">转缺陷会带入失败步骤、环境与截图；创建后回填本次执行。'
    + (kb ? "加入回归会把缺陷回归状态标记为「待回归」。" : "") + "</div></div>";
  if (ctx.simOpen && ctx.sim && ctx.sim.length) {
    html += '<div class="sim"><div class="sim-h">' + ICO.spark + ' 相似失败 <span class="cnt-pill">' + ctx.sim.length + '</span><span class="sp"></span>'
      + '<button class="btn xs ghost" type="button" data-aip-act="case-sim">收起</button></div>';
    ctx.sim.forEach(function (it) {
      var no = it.itemNo ? itemNoText(it.itemNo) : "";
      var why = "标题相似 " + Math.round((it.score || 0) * 100) + "%" + (it.statusName ? " · " + it.statusName : "");
      html += '<div class="sim-row"><div class="sm-main"><div class="sm-t">' + esc((no ? no + " " : "") + (it.title || "")) + "</div>"
        + '<div class="sm-why">' + esc(why) + "</div></div>"
        + '<button class="btn xs" type="button" data-aip-act="case-sim-open" data-task="' + esc(it.id) + '">查看</button></div>';
    });
    html += "</div>";
  }
  host.innerHTML = html;
}

function caseBarAct(host, ctx, act, el) {
  if (act === "case-hide") {
    state.caseHidden[ctx.cid] = true;
    ctx.hidden = true;
    renderCaseBar(host, ctx);
    return;
  }
  if (act === "case-defect") {
    var btn = ctx.view.querySelector("[data-case-defect]");
    if (btn) { btn.click(); return; }
    var ov = ctx.view.querySelector('[data-case-tab="overview"]');
    if (ov) {
      ov.click();
      setTimeout(function () {
        var b2 = document.getElementById("caseDetailView").querySelector("[data-case-defect]");
        if (b2) b2.click();
        else toast("请在执行记录里对该次失败转缺陷", "warn");
      }, 120);
    } else toast("请在执行记录里对该次失败转缺陷", "warn");
    return;
  }
  if (act === "case-sim") {
    ctx.simOpen = !ctx.simOpen;
    renderCaseBar(host, ctx);
    return;
  }
  if (act === "case-sim-open") {
    var tid = el.getAttribute("data-task") || "";
    if (!tid) return;
    var closeBtn = ctx.view.querySelector("[data-case-close]");
    if (closeBtn) { try { closeBtn.click(); } catch (e) { /* noop */ } }
    goto("#/board?task=" + encodeURIComponent(tid));
    return;
  }
  if (act === "case-open-bug") {
    var bugId = el.getAttribute("data-bug") || "";
    if (!bugId) return;
    import("./task-actions.js").then(function (a) { if (a.openTaskById) a.openTaskById(bugId); }).catch(function () { goto("#/board?task=" + encodeURIComponent(bugId)); });
    return;
  }
  if (act === "case-reg") {
    var kb = (ctx.c || {}).latestBugTaskId;
    if (!kb || ctx.regBusy) return;
    ctx.regBusy = true;
    var next = ctx.regOn ? "" : "pending";
    API.get("/api/task/" + encodeURIComponent(kb)).then(function (task) {
      return import("./shortcuts.js").then(function (sc) {
        return API.put("/api/tasks/" + encodeURIComponent(kb), sc.taskPayloadWith(task, { regressionStatus: next }));
      });
    }).then(function () {
      ctx.regBusy = false;
      ctx.regOn = !!next;
      renderCaseBar(host, ctx);
      toast(ctx.regOn ? "已加入回归：缺陷回归状态改为「待回归」" : "已取消加入回归", ctx.regOn ? "fs" : "");
    }).catch(function () {
      ctx.regBusy = false;
      toast("标记失败，请稍后重试", "warn");
    });
    return;
  }
}

/* ==================== 五、缺陷修复后：任务抽屉回归建议条 ==================== */

function syncTaskSbar() {
  var drawer = document.getElementById("taskDrawer");
  var open = !!(drawer && drawer.classList.contains("on"));
  if (!open) {
    if (state.taskHost) { try { state.taskHost.remove(); } catch (e) { /* noop */ } }
    state.taskHost = null;
    state.taskId = null;
    state.taskPending = null;
    state.taskNoBar = false;
    return;
  }
  var tid = rt.editingId;
  if (!tid) return;
  if (state.taskId === tid && state.taskHost && state.taskHost.isConnected) return;
  if (state.taskId === tid && (state.taskPending === tid || state.taskNoBar)) return;
  if (state.taskHost) { try { state.taskHost.remove(); } catch (e) { /* noop */ } }
  state.taskId = tid;
  state.taskPending = tid;
  state.taskNoBar = false;
  state.taskHost = null;
  API.get("/api/ai/defect-suggestions", { taskId: tid }).then(function (data) {
    if (state.taskId !== tid) return;
    state.taskPending = null;
    if (!data || !data.found) { state.taskNoBar = true; return; }
    var drawerEl = document.getElementById("taskDrawer");
    if (!drawerEl || !drawerEl.classList.contains("on")) return;
    var body = drawerEl.querySelector("#drawerBody");
    if (!body || !body.parentNode) return;
    var host = hostEl("aip-task-sbar");
    host.setAttribute("data-aip-host", "task-sbar");
    body.parentNode.insertBefore(host, body);
    var ctx = { id: tid, data: data, open: true, sel: {}, done: null };
    ((data.regression && data.regression.cases) || []).forEach(function (c) { if (c.selected) ctx.sel[c.id] = true; });
    host.__ctx = ctx;
    state.taskHost = host;
    bindHost(host, function (act, el) { taskSbarAct(host, ctx, act, el); });
    host.addEventListener("change", function (e) {
      var cb = e.target.closest("input[data-aip-cb='reg-case']");
      if (!cb) return;
      var cid = cb.getAttribute("data-id");
      if (cb.checked) ctx.sel[cid] = true; else delete ctx.sel[cid];
      var btn = host.querySelector("[data-aip-act='task-reg-create']");
      if (btn && data.regression) {
        var chosen = (data.regression.cases || []).filter(function (c) { return ctx.sel[c.id]; }).length;
        btn.textContent = String(data.regression.actionLabel || "验证任务并关联").replace(/（\d+）/, "（" + chosen + "）");
        btn.disabled = !chosen;
      }
    });
    renderTaskSbar(host, ctx);
  }).catch(function () {
    if (state.taskId === tid) { state.taskPending = null; state.taskNoBar = true; }
  });
}

function renderTaskSbar(host, ctx) {
  if (!host.isConnected) return;
  var reg = ctx.data.regression || null;
  var dup = ctx.data.duplicate || null;
  var showReg = reg && !igIs("task", ctx.id, "regression");
  var showDup = dup && !igIs("task", ctx.id, "duplicate");
  if (!showReg && !showDup) { host.innerHTML = ""; host.hidden = true; return; }
  var count = (showReg ? 1 : 0) + (showDup ? 1 : 0);
  var open = !!ctx.open;
  var summary = showReg ? (ctx.done ? "回归验证任务已创建" : (reg.title || "")) : (dup.title || "");
  var html = '<div class="sbar' + (open ? " open" : "") + '" role="region" aria-label="AI 建议">'
    + '<div class="sbar-h" data-aip-act="task-toggle" role="button" tabindex="0" aria-expanded="' + open + '">'
    + '<span class="sbar-ico">' + ICO.spark + '</span><span class="sbar-title">' + count + " 条建议</span>"
    + '<span class="sbar-sum">' + esc(summary) + "</span>"
    + '<button class="sbar-link" type="button" data-aip-act="task-ignore-all">忽略全部</button>'
    + '<span class="sbar-chev">' + ICO.chev + "</span></div>";
  if (open) {
    html += '<div class="sbar-body">';
    if (showReg) {
      if (ctx.done) {
        var d = ctx.done;
        html += '<div class="sug"><div class="sug-main"><div class="sug-t">已创建验证任务' + (d.itemNo ? " " + esc(d.itemNo) : "") + " 并关联 " + d.count + ' 条用例</div>'
          + '<div class="sug-why"><span class="why">来自建议「' + esc(reg.title || "") + '」</span></div></div>'
          + '<div class="sug-acts"><button class="btn xs" type="button" data-aip-act="task-view-done">查看任务</button>'
          + '<button class="btn xs ghost" type="button" data-aip-act="task-undo-done">撤销</button></div></div>'
          + '<div class="sbar-note">验证任务已创建并关联用例说明；不会自动改写缺陷回归状态，验证通过后再手动更新。</div>';
      } else {
        var cases = reg.cases || [];
        var chosen = cases.filter(function (c) { return ctx.sel[c.id]; }).length;
        var label = String(reg.actionLabel || "验证任务并关联").replace(/（\d+）/, "（" + chosen + "）");
        html += '<div class="sug"><div class="sug-main"><div class="sug-t">' + esc(reg.title || "") + '</div><div class="sug-why">'
          + (reg.basis || []).map(function (b) { return '<span class="why">' + esc(b) + "</span>"; }).join("") + "</div></div>"
          + '<div class="sug-acts"><button class="btn xs primary" type="button" data-aip-act="task-reg-create"' + (chosen ? "" : " disabled") + ">" + esc(label) + "</button></div></div>";
        html += '<div class="reg-list">' + cases.map(function (c) {
          var tagCls = c.lastStatus === "failed" ? "danger" : (c.lastStatus === "blocked" ? "warn" : "");
          var name = (c.itemNo ? c.itemNo + " " : "") + (c.title || "");
          return '<label class="rrow"><input type="checkbox" data-aip-cb="reg-case" data-id="' + esc(c.id) + '"' + (ctx.sel[c.id] ? " checked" : "") + ">"
            + '<span class="rname">' + esc(name) + "</span>"
            + '<span class="rtag ' + tagCls + '">' + esc(c.lastStatusName || "从未执行") + "</span>"
            + '<span class="rwhy" title="' + esc(c.reason || "") + '">' + esc(c.reason || "") + "</span></label>";
        }).join("") + "</div>";
      }
    }
    if (showDup) {
      html += '<div class="sug"><div class="sug-main"><div class="sug-t">' + esc(dup.title || "") + '</div><div class="sug-why">'
        + (dup.basis || []).map(function (b) { return '<span class="why">' + esc(b) + "</span>"; }).join("") + "</div></div>"
        + '<div class="sug-acts"><button class="btn xs" type="button" data-aip-act="task-open-dup" data-target="' + esc((dup.target && dup.target.id) || "") + '">' + esc(dup.actionLabel || "查看对比") + "</button>"
        + '<button class="btn xs ghost" type="button" data-aip-act="task-ignore-dup">忽略</button></div></div>';
    }
    html += "</div>";
  }
  html += "</div>";
  host.hidden = false;
  host.innerHTML = html;
}

function taskSbarAct(host, ctx, act, el) {
  if (act === "task-toggle") { ctx.open = !ctx.open; renderTaskSbar(host, ctx); return; }
  if (act === "task-ignore-dup") {
    igSet("task", ctx.id, "duplicate");
    renderTaskSbar(host, ctx);
    toastIgnored(1, ["duplicate"], "task", ctx.id, function () { renderTaskSbar(host, ctx); });
    return;
  }
  if (act === "task-ignore-all") {
    var keys = [];
    if (ctx.data.regression) keys.push("regression");
    if (ctx.data.duplicate) keys.push("duplicate");
    keys.forEach(function (k) { igSet("task", ctx.id, k); });
    renderTaskSbar(host, ctx);
    toastIgnored(keys.length, keys, "task", ctx.id, function () { renderTaskSbar(host, ctx); });
    return;
  }
  if (act === "task-open-dup") {
    var target = el.getAttribute("data-target") || "";
    if (!target) return;
    import("./task-actions.js").then(function (a) { if (a.openTaskById) a.openTaskById(target); else goto("#/board?task=" + encodeURIComponent(target)); })
      .catch(function () { goto("#/board?task=" + encodeURIComponent(target)); });
    return;
  }
  if (act === "task-reg-create") { createRegressionTask(host, ctx, el); return; }
  if (act === "task-undo-done") {
    if (!ctx.done) return;
    var did = ctx.done.id;
    if (el) el.disabled = true;
    API.del("/api/tasks/" + encodeURIComponent(did)).then(function () {
      ctx.done = null;
      renderTaskSbar(host, ctx);
      toast("已撤销验证任务", "fs");
      /* 看板/列表可能刚刷新过，通知当前视图重取 */
      try { window.dispatchEvent(new CustomEvent("ds:task-changed", { detail: { id: did, action: "deleted" } })); } catch (e) { /* noop */ }
    }).catch(function () {
      if (el) el.disabled = false;
      toast("撤销失败，请稍后重试", "warn");
    });
    return;
  }
  if (act === "task-view-done") {
    if (!ctx.done) return;
    var id2 = ctx.done.id;
    import("./task-actions.js").then(function (a) { if (a.openTaskById) a.openTaskById(id2); }).catch(function () { /* noop */ });
    return;
  }
}

function createRegressionTask(host, ctx, btn) {
  var reg = ctx.data.regression;
  if (!reg) return;
  var cases = (reg.cases || []).filter(function (c) { return ctx.sel[c.id]; });
  if (!cases.length) return;
  var bugTitle = ctx.data.taskTitle || "";
  var lines = ["回归验证：", "缺陷：" + (bugTitle || ctx.id), "", "请回归以下用例："];
  cases.forEach(function (c, i) {
    var parts = [(c.itemNo || ""), (c.title || "")].filter(Boolean).join(" ");
    if (c.lastStatusName) parts += "（" + c.lastStatusName + "）";
    if (c.reason) parts += " · " + c.reason;
    lines.push((i + 1) + ". " + parts);
  });
  var body = {
    title: cut("回归验证：" + (bugTitle || "缺陷回归"), 60),
    description: lines.join("\n"),
    priority: "P2",
    boardColumn: "backlog",
    itemType: "task"
  };
  if (ctx.data.reqId) body.reqId = ctx.data.reqId;
  if (ctx.data.demandId) body.demandId = ctx.data.demandId;
  if (ctx.data.categoryId) body.categoryId = ctx.data.categoryId;
  if (btn) btn.disabled = true;
  API.post("/api/tasks", body).then(function (nt) {
    if (!nt || !nt.id) throw new Error("创建失败");
    ctx.done = {
      id: nt.id,
      itemNo: nt.itemNo ? itemNoText(nt.itemNo) : "",
      title: nt.title || body.title,
      count: cases.length
    };
    renderTaskSbar(host, ctx);
    toast("已创建验证任务" + (ctx.done.itemNo ? " " + ctx.done.itemNo : "") + " 并关联 " + cases.length + " 条用例", "fs");
    try { window.dispatchEvent(new CustomEvent("ds:task-changed", { detail: { id: nt.id, action: "created" } })); } catch (e) { /* noop */ }
  }).catch(function (ex) {
    if (btn) btn.disabled = false;
    toast((ex && ex.message) || "创建验证任务失败，请稍后重试", "bad");
  });
}

/* ==================== 五之二、待领取缺陷：负责人推荐建议条 ====================
 * 只对「待领取 + 未完成」的缺陷出现（服务端判定 found）；
 * 采纳才写入负责人，忽略仅本机记录 7 天，采纳与忽略都可撤销/恢复。 */

function ownerBarReset() {
  var st = state.ownerBar;
  if (st && st.host) { try { st.host.remove(); } catch (e) { /* noop */ } }
  state.ownerBar = null;
}

function syncTaskOwnerBar() {
  var drawer = document.getElementById("taskDrawer");
  var open = !!(drawer && drawer.classList.contains("on"));
  var tid = rt.editingId;
  if (!open || !tid) { ownerBarReset(); return; }
  var st = state.ownerBar;
  if (st && st.tid === tid) {
    if (st.host && st.host.isConnected) return;
    if (st.loading || st.empty) return;
  }
  ownerBarReset();
  st = {
    tid: tid, loading: true, empty: false, host: null, data: null,
    adopted: null, busy: false
  };
  state.ownerBar = st;
  var drawerEl = document.getElementById("taskDrawer");
  var body = drawerEl && drawerEl.querySelector("#drawerBody");
  if (!body || !body.parentNode) { st.loading = false; st.empty = true; return; }
  var host = hostEl("aip-task-owner");
  host.setAttribute("data-aip-host", "task-owner");
  body.parentNode.insertBefore(host, body);
  st.host = host;
  bindHost(host, function (act, el) { taskOwnerAct(host, st, act, el); });
  renderTaskOwnerBar(host, st);
  API.get("/api/ai/defects/owner-suggest", { taskId: tid }).then(function (data) {
    if (state.ownerBar !== st) return;
    st.loading = false;
    if (!data || !data.found || !data.recommendation) {
      st.empty = true;
      host.remove();
      return;
    }
    st.data = data;
    renderTaskOwnerBar(host, st);
  }).catch(function () {
    if (state.ownerBar !== st) return;
    st.loading = false;
    st.empty = true;
    try { host.remove(); } catch (e) { /* noop */ }
  });
}

function renderTaskOwnerBar(host, st) {
  if (!host || !host.isConnected) return;
  if (st.loading || !st.data) {
    host.hidden = false;
    host.innerHTML = '<div class="sbar open" role="region" aria-label="AI 推荐负责人">'
      + '<div class="sbar-h sbar-static"><span class="sbar-ico">' + ICO.spark + '</span><span class="sbar-title">AI 推荐负责人</span>'
      + '<span class="sbar-sum">正在按关联性查找候选人…</span></div>'
      + '<div class="sbar-body"><div class="skel-line"><span class="skel-av"></span>'
      + '<div class="skel-col"><span class="skel w60"></span><span class="skel w40"></span></div></div>'
      + '<span class="skel w80"></span></div></div>';
    return;
  }
  var data = st.data;
  var rec = data.recommendation;
  var conf = Math.max(0, Math.min(100, Math.round((Number(rec.confidence) || 0) * 100)));
  var name = rec.name || rec.userId || "候选人";
  var role = rec.roleLabel ? " · " + rec.roleLabel : "";
  host.hidden = false;
  if (st.adopted) {
    var a = st.adopted;
    host.innerHTML = '<div class="sbar open" role="region" aria-label="AI 建议结果">'
      + '<div class="sbar-done"><span class="ok">' + ICO.check + '</span>'
      + '<span>已将负责人设为 <b>' + esc(a.name) + '</b>（来自 AI 建议 · ' + esc(a.sourceLabel) + ' · 置信度 ' + a.conf + '%）</span>'
      + '<span class="sp"></span>'
      + '<button class="btn xs ghost" type="button" data-aip-act="owner-undo"' + (st.busy ? " disabled" : "") + '>撤销</button></div>'
      + '<div class="sbar-note">只建立本次指派，可撤销；不会改写其他字段。</div></div>';
    return;
  }
  if (igIs("task", st.tid, "owner")) {
    host.innerHTML = '<div class="sbar open" role="region" aria-label="AI 建议已忽略">'
      + '<div class="sbar-done"><span>已忽略推荐负责人，保持待领取</span><span class="sp"></span>'
      + '<button class="sbar-link" type="button" data-aip-act="owner-restore">恢复推荐</button></div>'
      + '<div class="sbar-note">忽略按「用户 + 缺陷」记录 7 天，到期自动恢复；忽略期间仍可手动点「领取缺陷」或从负责人选择器指派。</div></div>';
    return;
  }
  var signals = (rec.signals || []).slice(0, 6);
  if (!signals.length && rec.reason) signals = [rec.reason];
  var note = data.degraded
    ? (data.degradedReason || "模型暂不可用，已按规则推荐")
    : ("建议由 " + name + " 处理 · 按关联性规则推荐，只提示不自动指派");
  var lowTag = rec.lowConfidence ? '<span class="weak-tag">建议核对</span>' : "";
  var degTag = data.degraded ? '<span class="weak-tag">规则推荐</span>' : "";
  var canAct = !!data.canAssign;
  var reasonNote = canAct ? "" : '<div class="sbar-note">' + esc(data.readonlyReason || "你对该项目只有查看权限，不能指派负责人") + '</div>';
  host.innerHTML = '<div class="sbar open" role="region" aria-label="AI 推荐负责人">'
    + '<div class="sbar-h sbar-static"><span class="sbar-ico">' + ICO.spark + '</span><span class="sbar-title">AI 推荐负责人</span>'
    + '<span class="sbar-sum">' + esc(note) + '</span></div>'
    + '<div class="sbar-body"><div class="sug"><div class="sug-main">'
    + '<div class="sug-top"><span class="av">' + esc(String(name).slice(0, 1)) + '</span>'
    + '<span class="sug-t">' + esc(name) + esc(role) + '</span>'
    + '<span class="conf' + (rec.lowConfidence ? " low" : "") + '">' + conf + '%</span>' + degTag + lowTag + '</div>'
    + '<div class="sug-why">' + signals.map(function (w, i) {
      return '<span class="why' + (i === 0 ? " ai" : "") + '">' + esc(w) + '</span>';
    }).join("") + '</div></div>'
    + '<div class="sug-acts">'
    + '<button class="btn xs primary" type="button" data-aip-act="owner-adopt"' + (!canAct || st.busy ? " disabled" : "")
    + (canAct ? "" : ' title="' + esc(data.readonlyReason || "你对该项目只有查看权限，不能指派负责人") + '"') + '>采纳并指派</button>'
    + '<button class="btn xs ghost" type="button" data-aip-act="owner-ignore"' + (st.busy ? " disabled" : "") + '>忽略</button>'
    + '</div></div></div>' + reasonNote
    + '<div class="sbar-note">只提示不自动指派；采纳后写入负责人「' + esc(name) + '」，可撤销；忽略后 7 天内不再提示。</div>'
    + '</div>';
}

function refreshTaskAfterOwner(id) {
  try { window.dispatchEvent(new CustomEvent("ds:task-saved", { detail: { id: id, created: false } })); } catch (e) { /* noop */ }
  import("../views/board.js").then(function (m) { if (m.loadBoard) m.loadBoard({ silent: true }); }).catch(function () { /* noop */ });
  import("../views/list.js").then(function (m) { if (m.refreshListIfOpen) m.refreshListIfOpen(); }).catch(function () { /* noop */ });
  import("../views/calendar.js").then(function (m) {
    if (m.refreshCalendarIfOpen) m.refreshCalendarIfOpen();
    if (m.refreshGanttIfOpen) m.refreshGanttIfOpen();
  }).catch(function () { /* noop */ });
  if (!rt.formDirty) {
    import("./task-actions.js").then(function (a) {
      if (a.openTaskById) a.openTaskById(id, { refresh: true });
    }).catch(function () { /* noop */ });
  }
}

function taskOwnerAct(host, st, act) {
  if (!st || !st.data) return;
  if (act === "owner-ignore") {
    igSet("task", st.tid, "owner");
    renderTaskOwnerBar(host, st);
    toastAction("已忽略推荐负责人，7 天内不再提示", "撤销", function () {
      igClear("task", st.tid, "owner");
      renderTaskOwnerBar(host, st);
    }, "", 8000);
    return;
  }
  if (act === "owner-restore") {
    igClear("task", st.tid, "owner");
    renderTaskOwnerBar(host, st);
    return;
  }
  if (st.busy) return;
  if (act === "owner-adopt") {
    var data = st.data;
    var rec = data.recommendation;
    if (!data.canAssign || !rec) return;
    st.busy = true;
    renderTaskOwnerBar(host, st);
    import("./shortcuts.js").then(function (sc) {
      return API.get("/api/task/" + encodeURIComponent(st.tid)).then(function (task) {
        if (!task) throw new Error("工作项不存在或没有访问权限");
        if (task.ownerUserId || (task.owner && String(task.owner).trim())) {
          throw new Error("该缺陷已有负责人，请刷新后再看");
        }
        return API.put("/api/tasks/" + encodeURIComponent(st.tid),
          sc.taskPayloadWith(task, { owner: rec.name || null, ownerUserId: rec.userId }));
      });
    }).then(function () {
      st.busy = false;
      st.adopted = {
        userId: rec.userId,
        name: rec.name || rec.userId,
        sourceLabel: rec.sourceLabel || "规则推荐",
        conf: Math.max(0, Math.min(100, Math.round((Number(rec.confidence) || 0) * 100)))
      };
      renderTaskOwnerBar(host, st);
      toast("已将负责人设为「" + st.adopted.name + "」", "fs");
      refreshTaskAfterOwner(st.tid);
    }).catch(function (ex) {
      st.busy = false;
      renderTaskOwnerBar(host, st);
      toast((ex && ex.message) || "指派失败，请稍后重试", "bad");
    });
    return;
  }
  if (act === "owner-undo") {
    if (!st.adopted) return;
    var adopted = st.adopted;
    st.busy = true;
    renderTaskOwnerBar(host, st);
    import("./shortcuts.js").then(function (sc) {
      return API.get("/api/task/" + encodeURIComponent(st.tid)).then(function (task) {
        if (!task) throw new Error("工作项不存在或没有访问权限");
        if (String(task.ownerUserId || "") !== String(adopted.userId || "")) {
          throw new Error("负责人已被修改，请刷新后再看");
        }
        return API.put("/api/tasks/" + encodeURIComponent(st.tid),
          sc.taskPayloadWith(task, { owner: null, ownerUserId: null }));
      });
    }).then(function () {
      st.busy = false;
      st.adopted = null;
      renderTaskOwnerBar(host, st);
      toast("已撤销指派，负责人恢复为待领取", "fs");
      refreshTaskAfterOwner(st.tid);
    }).catch(function (ex) {
      st.busy = false;
      renderTaskOwnerBar(host, st);
      toast((ex && ex.message) || "撤销失败，请稍后重试", "bad");
    });
  }
}

/* ==================== 六、版本页：提测 / 发布前预检建议卡 ==================== */

function parseVersionHash() {
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  var view = qi >= 0 ? raw.slice(0, qi) : raw;
  if (view !== "version") return null;
  if (qi < 0) return null;
  var p = new URLSearchParams(raw.slice(qi + 1));
  var id = p.get("id") || "";
  if (!id) return null;
  return { id: id, reqId: p.get("reqId") || "" };
}

function syncVersionPrecheck() {
  var route = parseVersionHash();
  if (!route) {
    var staleAll = document.querySelectorAll("[data-aip-host='version-pre']");
    Array.prototype.forEach.call(staleAll, function (h) { if (h.parentNode) h.parentNode.removeChild(h); });
    return;
  }
  var body = document.querySelector("#versionBody .vd-body");
  if (!body) return;
  if (!body.querySelector(".vd-home")) {
    var staleHome = body.querySelector("[data-aip-host='version-pre']");
    if (staleHome) staleHome.remove();
    return;
  }
  var host = body.querySelector("[data-aip-host='version-pre']");
  if (host && host.__vid === route.id && (host.__bound || host.__loading)) return;
  if (host) host.remove();
  host = hostEl("aip-version-pre");
  host.setAttribute("data-aip-host", "version-pre");
  host.__vid = route.id;
  host.__loading = true;
  body.insertBefore(host, body.firstChild);
  var cached = state.preCache[route.id];
  var useData = function (data) {
    if (!host.isConnected || host.__vid !== route.id) return;
    host.__loading = false;
    if (!data || !data.found) { host.remove(); return; }
    host.__bound = true;
    host.__ctx = { vid: route.id, reqId: data.reqId || route.reqId || "", data: data, open: true };
    bindHost(host, function (act, el) { preAct(host, host.__ctx, act, el); });
    renderPrecheck(host, host.__ctx);
  };
  if (cached && Date.now() - cached.at < 1500) { useData(cached.data); return; }
  API.get("/api/ai/version-precheck", { versionId: route.id }).then(function (data) {
    state.preCache[route.id] = { at: Date.now(), data: data || {} };
    useData(data);
  }).catch(function () { host.__loading = false; host.remove(); });
}

function renderPrecheck(host, ctx) {
  if (!host.isConnected) return;
  var data = ctx.data || {};
  var items = data.items || [];
  var passed = data.passedItems || [];
  var visible = items.filter(function (it) { return !igIs("version", ctx.vid, it.kind); });
  var ignored = items.length - visible.length;
  var html = '<div class="pre"><div class="pre-h"><span class="pre-title">' + ICO.spark + ' 提测 / 发布前预检</span>';
  if (visible.length) html += '<span class="pre-count">' + visible.length + " 项可处理</span>";
  if (passed.length) html += '<span class="pre-count ok">' + passed.length + " 项通过</span>";
  if (!visible.length && !passed.length) html += '<span class="pre-count ok">预检通过</span>';
  html += '<span class="sp"></span>';
  if (ignored) html += '<button class="sbar-link" type="button" data-aip-act="pre-restore">恢复忽略（' + ignored + "）</button>";
  html += '<button class="sbar-link" type="button" data-aip-act="pre-collapse">' + (ctx.open ? "收起" : "展开") + "</button></div>";
  if (ctx.open) {
    html += '<div class="pre-rows">';
    if (!visible.length) {
      html += '<div class="pre-empty">' + ICO.check + " 当前没有需要处理的项，预检不阻断提测与发布。</div>";
    } else {
      visible.forEach(function (it) {
        var lvl = it.level === "blocker" ? "danger" : (it.level === "info" ? "info" : "warn");
        html += '<div class="prow ' + lvl + '"><span class="pdot"></span><div class="pbody"><div class="pt">' + esc(it.title || "") + '</div><div class="pwhy">' + esc(it.basis || "") + "</div></div>"
          + '<div class="pacts"><button class="btn xs" type="button" data-aip-act="pre-do" data-kind="' + esc(it.kind) + '">' + esc(it.actionLabel || "查看") + "</button>"
          + '<button class="btn xs ghost" type="button" data-aip-act="pre-ignore" data-kind="' + esc(it.kind) + '">忽略</button></div></div>';
      });
    }
    html += "</div>";
    html += '<div class="pre-f">';
    if (passed.length) html += '<span class="okline">' + ICO.check + " 已通过：" + esc(passed.join(" · ")) + '</span><span class="sp"></span>';
    else html += '<span class="sp"></span>';
    html += "<span>" + esc(data.note || "预检不阻断提测与发布；忽略后 7 天内不再提示同类。") + "</span></div>";
  }
  html += "</div>";
  host.innerHTML = html;
}

function preAct(host, ctx, act, el) {
  if (act === "pre-collapse") { ctx.open = !ctx.open; renderPrecheck(host, ctx); return; }
  if (act === "pre-ignore") {
    var kind = el.getAttribute("data-kind") || "";
    if (!kind) return;
    igSet("version", ctx.vid, kind);
    renderPrecheck(host, ctx);
    toastIgnored(1, [kind], "version", ctx.vid, function () { renderPrecheck(host, ctx); });
    return;
  }
  if (act === "pre-restore") {
    var kinds = ((ctx.data && ctx.data.items) || []).map(function (it) { return it.kind; });
    kinds.forEach(function (k) { igClear("version", ctx.vid, k); });
    renderPrecheck(host, ctx);
    return;
  }
  if (act === "pre-do") {
    var k2 = el.getAttribute("data-kind") || "";
    var item = ((ctx.data && ctx.data.items) || []).filter(function (it) { return it.kind === k2; })[0];
    if (!item) return;
    if (item.act === "version.scope") {
      var tool = document.querySelector('#versionBody [data-vd-tool="tasks"]') || document.querySelector('[data-vd-tool="tasks"]');
      if (tool) { tool.click(); return; }
      if (item.href) goto(item.href);
      return;
    }
    if (item.act === "version.cases") {
      import("./router.js").then(function (r) {
        return r.showView("testcases").then(function () {
          return import("../views/testcases.js").then(function (m) {
            if (m.openPlanInProject) m.openPlanInProject(ctx.reqId || "", item.targetId);
          });
        });
      }).catch(function () { if (item.href) goto(item.href); });
      return;
    }
    if (item.href) goto(item.href);
  }
}

/* ==================== 与 AI 面板下一步动作联动 ==================== */

function onAiNextAct(e) {
  var d = (e && e.detail) || {};
  var action = d.action || { key: d.key || "", act: d.act || "", href: d.href || "" };
  if (!action.key && d.key) action.key = d.key;
  if (!action.act && d.act) action.act = d.act;
  if (!action.href && d.href) action.href = d.href;
  var custom = action.act === "demand.split" || action.act === "demand.plan" || action.key === "gen_cases" || action.act === "demand.gen_cases";
  if (!custom) return;
  e.preventDefault();
  var obj = d.object || {};
  runNextAction(action, {
    objectType: obj.objectType || "",
    objectId: obj.objectId || obj.id || "",
    title: obj.title || "",
    reqId: obj.projectId || obj.reqId || ""
  });
}

/* ==================== 全局观察与启动 ==================== */

function scheduleSync() {
  if (state.timer) return;
  state.timer = setTimeout(function () {
    state.timer = 0;
    try { syncDemandSbar(); } catch (e) { /* noop */ }
    try { syncDemandLbar(); } catch (e) { /* noop */ }
    try { syncTaskSbar(); } catch (e) { /* noop */ }
    try { syncTaskOwnerBar(); } catch (e) { /* noop */ }
    try { syncCaseBar(); } catch (e) { /* noop */ }
    try { syncVersionPrecheck(); } catch (e) { /* noop */ }
  }, 80);
}

function onDocInput(e) {
  var t = e.target;
  if (!t || !t.id) return;
  if (t.id !== "dTitle" && t.id !== "dDesc" && t.id !== "dReq") return;
  var ctx = state.lbar;
  if (!ctx || !ctx.host || !ctx.host.isConnected) return;
  if (ctx.applied && ctx.applied.length) return;
  lbarSchedule(ctx, t.id === "dDesc" ? 1200 : 650);
}

function onLayerClassChange(id) {
  if (id === "dlgCaseDefect") {
    var el = document.getElementById("dlgCaseDefect");
    var isOpen = !!(el && el.classList.contains("open"));
    if (state.defectOpen && !isOpen) {
      /* 缺陷草稿确认/关闭后，用例详情重新取一次最新状态（是否已回填缺陷） */
      var view = document.getElementById("caseDetailView");
      if (view) {
        view.__aipCaseId = "";
        view.__aipCaseHead = null;
        view.__aipCaseDone = "";
        var h = view.querySelector("[data-aip-host='case-bar']");
        var oldCid = (h && h.__ctx && h.__ctx.cid) || currentCaseId(view);
        if (h) h.remove();
        if (oldCid) delete state.caseHidden[oldCid];
      }
    }
    state.defectOpen = isOpen;
  }
}

function currentCaseId(view) {
  /* 仅用于清理「收起」记忆：取标题头部的用例 id 不可靠，改用最近一次柱内记录 */
  var h = view && view.querySelector("[data-aip-host='case-bar']");
  var ctx = h && h.__ctx;
  return ctx && ctx.cid ? ctx.cid : "";
}

function observeDom() {
  if (typeof MutationObserver === "undefined" || !document.body) return;
  var bodyObs = new MutationObserver(function () { scheduleSync(); });
  bodyObs.observe(document.body, { childList: true, subtree: true });
  ["dlgDemand", "taskDrawer", "dlgCase", "dlgCaseDefect"].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    var prevOpen = el.classList.contains("open") || el.classList.contains("on");
    var obs = new MutationObserver(function (muts) {
      var changed = false;
      for (var i = 0; i < muts.length; i++) {
        if (muts[i].attributeName === "class") { changed = true; break; }
      }
      if (!changed) return;
      onLayerClassChange(id);
      scheduleSync();
    });
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    if (id === "dlgCaseDefect") state.defectOpen = prevOpen;
  });
  window.addEventListener("hashchange", scheduleSync);
  window.addEventListener("popstate", scheduleSync);
}

function initAiProactive() {
  if (state.booted) return;
  state.booted = true;
  observeDom();
  document.addEventListener("input", onDocInput, true);
  document.addEventListener("change", onDocInput, true);
  window.addEventListener("ds:demand-created", onDemandCreated);
  window.addEventListener("ds:demand-saved", doOnDemandSaved);
  window.addEventListener("ds:ai-next-act", onAiNextAct);
  window.addEventListener("ds:view-ready", scheduleSync);
  /* 抽屉里一键领取/他人改派后负责人已是他人：推荐条失效，本任务本次打开内不再提示 */
  window.addEventListener("ds:refresh-mine", function () {
    var st = state.ownerBar;
    if (!st || !st.tid) return;
    var rf = document.getElementById("rfOwner");
    if (!rf || !rf.querySelector(".rf-owner-name")) return;
    st.empty = true;
    if (st.host) { try { st.host.remove(); } catch (e) { /* noop */ } }
  });
  scheduleSync();
}

export { initAiProactive };
