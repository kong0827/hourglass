/* core/doc-staleness · 文档陈旧提示与 AI 修订草稿（3.4）
 *
 * 阅读页打开文档后查一次 /api/req-docs/{id}/staleness（零模型，只比时间戳）：
 * 关联需求 / 工作项在文档更新后发生变更，就在页头下出一条提示条，可展开看变更清单。
 * 「AI 修订草稿」只回按节的改前 / 改后；人勾选后由前端拼回 Markdown，
 * 走原有文档保存接口（带 updatedAt 乐观锁），历史版本可一步撤销。
 * 「忽略本次」只把当前签名记在本机，签名随变更集合变化，出现新变更会再次提示。
 */

import { API } from "./api.js";
import { AIProgress, aiErrorText, aiUsageText } from "./ai-progress.js";
import { esc, toast, UI } from "./ui.js";
import { get as aiCapability, load as loadAiCapabilities } from "./ai-actions.js";

var ACK_PREFIX = "hg.docStale.ack.v1.";
var mountSeq = 0;

var KIND_TEXT = {
  demand_linked: "新关联需求",
  demand_updated: "需求修改",
  task_added: "新增工作项",
  task_updated: "工作项修改",
  task_removed: "工作项删除"
};

function ackKey(docId) { return ACK_PREFIX + docId; }

function readAck(docId) {
  try { return window.localStorage.getItem(ackKey(docId)) || ""; } catch (e) { return ""; }
}

function writeAck(docId, sig) {
  try { window.localStorage.setItem(ackKey(docId), sig || ""); } catch (e) { /* 隐私模式忽略 */ }
}

function itemLine(it) {
  var kind = KIND_TEXT[it.kind] || it.kind;
  return '<li class="rrd-stale-item"><span class="k">' + esc(kind) + '</span>'
    + '<span class="tt">' + esc(it.title || "") + '</span>'
    + (it.detail ? '<span class="dd">' + esc(it.detail) + '</span>' : "")
    + (it.at ? '<span class="at">' + esc(it.at) + '</span>' : "")
    + '</li>';
}

function renderBanner(stale, res) {
  var bar = document.getElementById("rrdStale");
  if (!bar) return;
  if (!stale) { bar.hidden = true; return; }
  if (readAck(stale.docId) === stale.signature) { bar.hidden = true; return; }
  bar.querySelector("[data-stale-summary]").textContent = stale.summary || "关联内容有变更";
  var list = bar.querySelector("[data-stale-list]");
  list.innerHTML = (stale.items || []).map(itemLine).join("");
  var more = stale.items && stale.items.length >= 50 ? '<li class="rrd-stale-more">变更较多，仅列出最近 50 条。</li>' : "";
  if (more) list.insertAdjacentHTML("beforeend", more);
  bar.hidden = false;
  bar.setAttribute("data-doc", stale.docId);
  bar.setAttribute("data-sig", stale.signature || "");

  var aiBtn = bar.querySelector("[data-stale-ai]");
  var cap = aiCapability("reqdoc.refresh");
  if (!cap) {
    loadAiCapabilities().then(function () {
      var c = aiCapability("reqdoc.refresh");
      if (c && c.available === false && aiBtn && bar.getAttribute("data-doc") === stale.docId) {
        aiBtn.disabled = true;
        aiBtn.title = c.unavailableReason || "当前不可用";
      }
    });
  } else if (cap.available === false) {
    aiBtn.disabled = true;
    aiBtn.title = cap.unavailableReason || "当前不可用";
  }
  if (!res.canBody) {
    aiBtn.disabled = true;
    aiBtn.title = "你对该项目只有查看权限，可展开变更清单自行修改";
  } else if (!res.canRefresh) {
    aiBtn.disabled = true;
    aiBtn.title = "AI 修订草稿暂只支持 Markdown 文档，可展开变更清单手动修改";
  }
}

function bindBanner(bar, doc, res) {
  /* 阅读页共用一个提示条元素：切换文档后事件必须作用于当前文档，不能记住首次挂载的 doc */
  bar.__staleDoc = doc;
  bar.__staleRes = res;
  if (bar.__staleBound) return;
  bar.__staleBound = true;
  bar.addEventListener("click", function (e) {
    var cur = bar.__staleDoc;
    if (!cur) return;
    if (e.target.closest("[data-stale-toggle]")) {
      var list = bar.querySelector("[data-stale-list]");
      var btn = bar.querySelector("[data-stale-toggle]");
      var open = list.hidden;
      list.hidden = !open;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.textContent = open ? "收起变更" : "查看变更";
      return;
    }
    if (e.target.closest("[data-stale-ignore]")) {
      writeAck(cur.id, bar.getAttribute("data-sig"));
      bar.hidden = true;
      return;
    }
    if (e.target.closest("[data-stale-ai]")) {
      runRefresh(cur, bar.__staleRes);
      return;
    }
  });
}

/* ---------- 修订草稿：按节预览 ---------- */

function sectionHTML(sec, idx) {
  var sel = sec.changed;
  return '<label class="ai-diff-sec' + (sel ? " changed" : "") + '">'
    + '<span class="ai-diff-head">'
    +   '<input type="checkbox" data-diff-sec="' + sec.id + '"' + (sel ? " checked" : " disabled") + '>'
    +   '<span class="lv">H' + sec.level + '</span>'
    +   '<span class="tt">' + esc(sec.title || "（无标题）") + '</span>'
    +   (sel ? "" : '<span class="tag">无变化</span>')
    + '</span>'
    + (sel
      ? '<span class="ai-diff-body">'
        + '<span class="col before"><span class="cap">改前</span><pre>' + esc(sec.before || "（空）") + '</pre></span>'
        + '<span class="col after"><span class="cap">AI 建议</span><pre>' + esc(sec.after || "（空）") + '</pre></span>'
        + '</span>'
      : "")
    + '</label>';
}

function applyContent(res, dlg) {
  var picked = {};
  dlg.querySelectorAll("[data-diff-sec]:checked").forEach(function (cb) {
    picked[String(cb.getAttribute("data-diff-sec"))] = true;
  });
  var secs = res.sections || [];
  var out = res.preamble || "";
  secs.forEach(function (sec, i) {
    var useAfter = !!picked[String(sec.id)];
    var body = useAfter ? (sec.after || "") : (sec.before || "");
    /* 模型返回的正文是 trim 过的；不是最后一节时补一个换行，避免下一节标题粘在同一行 */
    if (useAfter && i < secs.length - 1 && body && !/\n$/.test(body)) body += "\n";
    out += (sec.heading || "") + "\n" + body;
  });
  return out;
}

function applyRefresh(doc, res, dlg) {
  var picked = dlg.querySelectorAll("[data-diff-sec]:checked").length;
  if (!picked) { toast("先勾选至少一节再应用", "warn"); return; }
  var btn = dlg.querySelector("[data-diff-apply]");
  btn.disabled = true;
  btn.textContent = "保存中…";
  var body = {
    reqId: doc.reqId || null,
    title: doc.title,
    content: applyContent(res, dlg),
    status: doc.status || "draft",
    format: "markdown",
    docType: doc.docType || "requirement",
    parentId: doc.parentId || null,
    categoryId: doc.categoryId || "",
    updatedAt: doc.updatedAt || null
  };
  API.put("/api/req-docs/" + encodeURIComponent(doc.id), body).then(function (saved) {
    UI.closeModal(dlg);
    setTimeout(function () { if (dlg.parentElement) dlg.remove(); }, 220);
    toast("已应用 " + picked + " 节 AI 修订并保存（可在历史版本里撤销）", "fs");
    if (res.onApplied) res.onApplied(saved);
  }).catch(function (ex) {
    btn.disabled = false;
    btn.textContent = "应用所选并保存";
    if (ex && ex.code === 409) {
      toast("保存冲突：文档刚被他人修改，请刷新页面后重新生成修订草稿", "bad");
      return;
    }
    toast(ex.message || "保存修订失败", "bad");
  });
}

function openDiffSheet(doc, res) {
  var changed = (res.sections || []).filter(function (s) { return s.changed; });
  if (!changed.length) {
    toast(res.reason || "这次没有找到需要修订的章节", "fs");
    return;
  }
  var dlg = document.createElement("div");
  dlg.className = "modal-layer ai-diff-layer";
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-modal", "true");
  dlg.setAttribute("aria-labelledby", "aiDiffTitle");
  dlg.innerHTML =
    '<div class="sheet ai-diff-sheet">' +
      '<div class="ai-prd-cbar">' +
        '<span class="ai-prd-ico" aria-hidden="true">✦</span>' +
        '<div class="ai-prd-cmain"><div class="t" id="aiDiffTitle">AI 修订草稿 · 预览态</div>' +
          '<div class="m">' + esc(res.reason || "") + '</div></div>' +
        '<div class="ai-prd-cbtns">' +
          '<button class="btn sm" type="button" data-diff-cancel>放弃</button>' +
          '<button class="btn sm primary" type="button" data-diff-apply>应用所选并保存</button>' +
        '</div>' +
      '</div>' +
      '<div class="ai-diff-scroll">' +
        '<div class="ai-diff-main">' +
          '<p class="ai-diff-note">共 ' + changed.length + ' 节有变更，默认全选；未勾选的章节保持原文。保存后可在历史版本里撤销。</p>' +
          changed.map(sectionHTML).join("") +
        '</div>' +
      '</div>' +
      '<div class="ai-prd-foot">' +
        '<span class="ai-prd-usage">' + (res.usage ? esc(aiUsageText(res.usage)) : "") + '</span>' +
        '<span class="ai-prd-hint">模型只重写受影响章节，不新增或删除章节；确认后写回正文。</span>' +
      '</div>' +
    '</div>';
  dlg.addEventListener("click", function (e) {
    if (e.target.closest("[data-diff-cancel]")) { UI.closeModal(dlg); setTimeout(function () { dlg.remove(); }, 220); return; }
    if (e.target.closest("[data-diff-apply]")) { applyRefresh(doc, res, dlg); return; }
  });
  document.body.appendChild(dlg);
  UI.openModal(dlg, "[data-diff-cancel]");
}

function runRefresh(doc, res) {
  if (!res.canBody) { toast("你对该项目只有查看权限，不能保存修订", "warn"); return; }
  var start = function () {
    AIProgress.run({
      title: "AI 修订过时内容",
      desc: "正在按变更清单重写受影响的章节…",
      hint: "通常需要 10–40 秒，可以随时取消",
      errorText: aiErrorText,
      request: function (signal) {
        return API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(doc.id) + "/refresh", {}, signal);
      },
      onSuccess: function (out) {
        if (!out) return;
        if (out.docId !== doc.id) return;
        if (!out.stale) { toast(out.reason || "关联内容没有新变化", "fs"); return; }
        /* 应用后要重绘阅读页：回调挂在 staleness 的上下文上，不能丢给刷新响应 */
        out.onApplied = res.onApplied;
        openDiffSheet(doc, out);
      }
    });
  };
  /* 阅读页可能还有未落库的就地编辑：先落库，模型与写回都以当前正文为准 */
  if (typeof res.beforeRun === "function") res.beforeRun(start);
  else start();
}

/* ---------- 挂载 ---------- */

export function mountDocStaleness(doc, opts) {
  var bar = document.getElementById("rrdStale");
  if (!bar || !doc || !doc.id) return;
  opts = opts || {};
  bar.hidden = true;
  bar.removeAttribute("data-doc");
  bar.removeAttribute("data-sig");
  var res = { canBody: opts.canBody !== false, canRefresh: opts.canRefresh !== false, onApplied: opts.onApplied || null, beforeRun: typeof opts.beforeRun === "function" ? opts.beforeRun : null };
  bindBanner(bar, doc, res);
  var my = ++mountSeq;
  API.get("/api/req-docs/" + encodeURIComponent(doc.id) + "/staleness").then(function (stale) {
    if (my !== mountSeq || !stale) return;
    if (opts.isCurrent && !opts.isCurrent()) return;
    var cur = document.getElementById("rrdStale");
    if (!cur) return;
    if (stale.stale) renderBanner(stale, res);
  }).catch(function () { /* 提示条属于增强信息，失败静默 */ });
}

/* 供 E2E / 调试：清掉某篇文档的「忽略本次」 */
export function clearDocStaleAck(docId) {
  try { window.localStorage.removeItem(ackKey(docId)); } catch (e) { /* noop */ }
}
