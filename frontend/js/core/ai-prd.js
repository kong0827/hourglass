/* 核心 · 需求文档生成预览（屏5）
 *
 * 只出草稿：需求详情点「生成需求文档」→ 模型 + 规则组装六段 → 预览态（只读渲染 + 顶部确认条）。
 * 预览里可以段级锁定 / 手改，重生成只重写未锁段；确认后才 POST /api/req-docs 落成草稿文档并关联本需求。
 * 写入前不碰任何数据；取消 / 关闭不落库。
 */

import { API } from "./api.js";
import { aiReqBoxHTML, aiReqValue, bindAiReq } from "./ai-req.js";
import { AIProgress, aiErrorText, aiUsageText } from "./ai-progress.js";
import { icon } from "./icons.js";
import { esc, toast, toastAction, UI } from "./ui.js";
import { demandNoText } from "../lib/format.js";

var state = null; // { demand, res, sections, locked, dlg, busy }
var seq = 0;

function sectionBodyHTML(text) {
  var lines = String(text || "").split(/\r?\n/);
  var html = "";
  var list = [];
  function flushList() {
    if (!list.length) return;
    html += "<ul>" + list.map(function (item) { return "<li>" + esc(item) + "</li>"; }).join("") + "</ul>";
    list = [];
  }
  lines.forEach(function (line) {
    var s = String(line || "").trim();
    if (!s) { flushList(); return; }
    var m = s.match(/^[-*]\s+(.*)$/);
    if (m) { list.push(m[1]); return; }
    flushList();
    html += "<p>" + esc(s) + "</p>";
  });
  flushList();
  return html || '<p class="muted">待补充。</p>';
}

function composeMarkdown(sections) {
  return (sections || []).map(function (s) {
    return "## " + s.no + " " + s.title + "\n\n" + String(s.content || "").trim() + "\n";
  }).join("\n");
}

function demandTag(demand) {
  return demandNoText(demand && demand.demandNo) || "";
}

function factsLine(demand, res) {
  var f = (res && res.facts) || {};
  var parts = [];
  var no = demandTag(demand);
  if (no) parts.push(no);
  parts.push("关联工作项 " + (f.taskCount || 0) + " 个");
  parts.push("用例 " + (f.caseCount || 0) + " 条");
  if (f.taskWithoutCase > 0) parts.push(f.taskWithoutCase + " 个工作项待补用例");
  parts.push("章节模板固定六段");
  return parts.join(" · ");
}

function ensureDialog(demand) {
  var dlg = document.createElement("div");
  dlg.className = "modal-layer ai-prd-layer";
  dlg.id = "dlgAiPrd";
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-modal", "true");
  dlg.setAttribute("aria-labelledby", "aiPrdTitle");
  dlg.innerHTML =
    '<div class="sheet ai-prd-sheet">' +
      '<div class="ai-prd-cbar">' +
        '<span class="ai-prd-ico" aria-hidden="true">✦</span>' +
        '<div class="ai-prd-cmain"><div class="t">AI 草稿 · 预览态</div>' +
          '<div class="m" id="aiPrdFacts">' + esc(factsLine(demand, state.res)) + '</div></div>' +
        '<div class="ai-prd-cbtns">' +
          '<button class="btn sm" type="button" data-prd-regen title="只重写未锁定的人工编辑段">重生成未锁段</button>' +
          '<button class="btn sm" type="button" data-prd-cancel>放弃</button>' +
          '<button class="btn sm primary" type="button" data-prd-save>确认保存</button>' +
        '</div>' +
      '</div>' +
      '<details class="ai-prd-req" data-prd-req-details>' +
        '<summary>补充要求（选填）· 只影响未锁定章节的写法与重点</summary>' +
        '<div data-prd-req></div>' +
      '</details>' +
      '<div class="ai-prd-scroll">' +
        '<div class="ai-prd-main">' +
          '<article class="ai-prd-doc" id="aiPrdDoc">' +
            '<h2 id="aiPrdTitle">' + esc((demand && demand.title) || "需求文档") + ' · 需求文档</h2>' +
            '<p class="ai-prd-meta" id="aiPrdMeta"></p>' +
            '<div id="aiPrdSections"></div>' +
          '</article>' +
          '<aside class="ai-prd-toc"><div class="hd">目录</div><div class="bd" id="aiPrdToc"></div></aside>' +
        '</div>' +
      '</div>' +
      '<div class="ai-prd-foot">' +
        '<span class="ai-prd-usage" id="aiPrdUsage"></span>' +
        '<span class="ai-prd-hint">预览态不落库；锁定的人工编辑段重生成时保留，确认保存后进文档历史。</span>' +
      '</div>' +
    '</div>';
  return dlg;
}

/* 补充要求：只影响未锁定章节的写法与重点；留空即原样重生成 */
function renderReq(dlg) {
  var root = dlg.querySelector("[data-prd-req]");
  if (!root || !state) return;
  root.innerHTML = aiReqBoxHTML(state.instruction || "", {
    chips: ["背景写得更具体", "风险多列依赖", "方案控制在 3 条", "语气更简洁"],
    hint: "留空即原样重生成 · Enter 提交",
    placeholder: "例如：方案部分只写实现思路；风险多列依赖",
    goLabel: "按要求重生成"
  });
  bindAiReq(root, function (v) {
    if (!state) return;
    state.instruction = v;
    regenerate(dlg);
  });
  var details = dlg.querySelector("[data-prd-req-details]");
  if (details && state.instruction) details.open = true;
}

function render(dlg) {
  var res = state.res || {};  var sections = state.sections || [];
  dlg.querySelector("#aiPrdFacts").textContent = factsLine(state.demand, res);
  var meta = demandTag(state.demand) || "";
  var ver = state.demand && state.demand.versionName;
  meta = (meta ? meta + " · " : "") + (ver ? "版本 " + ver + " · " : "")
    + "AI 草稿 v1 · 章节模板固定六段 · 未落库";
  dlg.querySelector("#aiPrdMeta").textContent = meta;
  var body = dlg.querySelector("#aiPrdSections");
  body.innerHTML = sections.map(function (s, i) {
    var locked = !!state.locked[s.key];
    var badges = "";
    if (locked) badges += '<span class="ai-prd-lock">🔒 人工编辑 · 已锁</span>';
    else if (s.missing) badges += '<span class="ai-prd-todo">待补充</span>';
    return '<section class="ai-prd-sec' + (locked ? " is-locked" : "") + '" data-sec="' + esc(s.key) + '" data-i="' + i + '">' +
      '<h3><span class="no">' + esc(String(s.no)) + '</span>' + esc(s.title || "") + badges +
        '<span class="ai-prd-sec-act">' +
          '<button class="btn sm ghost" type="button" data-prd-edit="' + esc(s.key) + '">' + (locked ? "修改" : "编辑") + '</button>' +
          (locked ? '<button class="btn sm ghost" type="button" data-prd-unlock="' + esc(s.key) + '" title="解锁后重生成会覆盖本段">解锁</button>' : '') +
        '</span>' +
      '</h3>' +
      '<div class="ai-prd-sec-body">' + sectionBodyHTML(s.content) + '</div>' +
    '</section>';
  }).join("");
  dlg.querySelector("#aiPrdToc").innerHTML = sections.map(function (s) {
    var mark = state.locked[s.key] ? "🔒" : (s.missing ? "!" : "");
    return '<button class="bt" type="button" data-prd-jump="' + esc(s.key) + '">' +
      esc(s.no + " " + s.title) + (mark ? ' <i>' + mark + '</i>' : '') + '</button>';
  }).join("");
  var u = res.usage;
  dlg.querySelector("#aiPrdUsage").textContent = u ? aiUsageText(u) : "";
  var doc = dlg.querySelector("#aiPrdDoc");
  if (doc) doc.scrollTop = 0;
}

function sectionByKey(key) {
  var arr = state.sections || [];
  for (var i = 0; i < arr.length; i++) if (arr[i].key === key) return arr[i];
  return null;
}

function startEdit(dlg, key) {
  var sec = sectionByKey(key);
  if (!sec || state.busy || !state.dlg) return;
  var holder = dlg.querySelector('.ai-prd-sec[data-sec="' + key + '"]');
  if (!holder || holder.querySelector("textarea")) return;
  var body = holder.querySelector(".ai-prd-sec-body");
  var raw = String(sec.content || "");
  body.innerHTML = '<textarea class="ai-prd-edit" rows="4" aria-label="编辑「' + esc(sec.title) + '」内容"></textarea>' +
    '<div class="ai-prd-edit-act"><span class="foot-note">保存后本段标记为人工编辑并锁定，重生成不会覆盖。</span>' +
    '<button class="btn sm" type="button" data-prd-edit-cancel="' + esc(key) + '">取消</button>' +
    '<button class="btn sm primary" type="button" data-prd-edit-save="' + esc(key) + '">保存段</button></div>';
  var ta = body.querySelector("textarea");
  ta.value = raw;
  ta.focus();
  ta.setSelectionRange(raw.length, raw.length);
}

function saveEdit(dlg, key) {
  var sec = sectionByKey(key);
  var holder = dlg.querySelector('.ai-prd-sec[data-sec="' + key + '"]');
  var ta = holder && holder.querySelector("textarea");
  if (!sec || !ta) return;
  var val = String(ta.value || "").trim();
  if (!val) { toast("这一段没有内容，先写点东西或直接放弃编辑", "warn"); ta.focus(); return; }
  sec.content = val;
  sec.missing = false;
  state.locked[key] = val;
  render(dlg);
  toast("已锁定「" + sec.title + "」，重生成会保留本段", "fs");
}

function regenerate(dlg) {
  if (!state || state.busy) return;
  var reqRoot = dlg.querySelector("[data-prd-req]");
  if (reqRoot) state.instruction = aiReqValue(reqRoot);
  var btn = dlg.querySelector("[data-prd-regen]");
  state.busy = true;
  if (btn) btn.disabled = true;
  var locked = {};
  Object.keys(state.locked || {}).forEach(function (k) { locked[k] = state.locked[k]; });
  var body = { locked: locked };
  if (state.instruction) body.instruction = state.instruction;
  var mySeq = ++seq;
  AIProgress.run({
    title: "重生成未锁段",
    desc: state.instruction
      ? "正在按要求（" + state.instruction + "）重写未锁定章节，人工编辑段保持原样…"
      : "正在按最新数据重写未锁定章节，人工编辑段保持原样…",
    hint: "通常需要 20–60 秒，可以随时取消",
    errorText: aiErrorText,
    request: function (signal) {
      return API.postWithSignal("/api/ai/demands/" + encodeURIComponent(state.demand.id) + "/prd", body, signal);
    },
    onSuccess: function (res) {
      if (!state || mySeq !== seq) return;
      state.res = res;
      state.sections = (res.sections || []).slice();
      /* 服务端会原样带回锁定段；本地锁定表以服务端结果为准重建 */
      var nextLocked = {};
      state.sections.forEach(function (s) { if (s.locked) nextLocked[s.key] = s.content; });
      state.locked = nextLocked;
      render(state.dlg);
      toast("已按最新数据重生成未锁段", "fs");
    }
  }).then(function () {
    if (state) state.busy = false;
    if (btn && btn.isConnected) btn.disabled = false;
  });
}

function saveDoc(dlg) {
  if (!state || state.busy) return;
  var demand = state.demand;
  var btn = dlg.querySelector("[data-prd-save]");
  state.busy = true;
  if (btn) { btn.disabled = true; btn.textContent = "保存中…"; }
  var title = (demand.title || "需求文档") + " · 需求文档";
  var content = composeMarkdown(state.sections);
  API.post("/api/req-docs", {
    reqId: demand.reqId || null, title: title, content: content, status: "draft",
    format: "markdown", docType: "requirement", parentId: null
  }).then(function (doc) {
    if (!doc || !doc.id) throw new Error("文档已创建但未返回 ID，请到文档列表确认");
    return API.post("/api/demands/" + encodeURIComponent(demand.id) + "/docs", { docId: doc.id })
      .catch(function () { /* 关联失败不影响文档本体 */ return null; })
      .then(function () { return doc; });
  }).then(function (doc) {
    close();
    /* 抽屉里的「关联文档」卡片同步刷新，否则保存后仍显示还没有关联文档 */
    import("../views/demands.js").then(function (m) {
      if (m.refreshDemandDocs) m.refreshDemandDocs(demand);
    }).catch(function () {});
    toastAction("已保存「" + doc.title + "」为草稿文档，再点发布才对外可见", "打开", function () {
      import("../views/requirements.js").then(function (m) { m.openReqDocAndJump(doc.id); });
    }, "fs", 9000);
  }).catch(function (ex) {
    state.busy = false;
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = "确认保存"; }
    toast(aiErrorText("保存需求文档失败：" + (ex.message || "网络异常")), "bad");
  });
}

function close() {
  var st = state;
  state = null;
  seq += 1;
  if (st && st.dlg) {
    var dlg = st.dlg;
    UI.closeModal(dlg);
    setTimeout(function () { if (dlg.parentElement) dlg.remove(); }, 220);
  }
}

function bind(dlg) {
  dlg.addEventListener("click", function (e) {
    if (!state || state.dlg !== dlg) return;
    var t = e.target;
    if (t.closest("[data-prd-cancel]")) { close(); return; }
    if (t.closest("[data-prd-regen]")) { regenerate(dlg); return; }
    if (t.closest("[data-prd-save]")) { saveDoc(dlg); return; }
    var jump = t.closest("[data-prd-jump]");
    if (jump) {
      var hit = dlg.querySelector('.ai-prd-sec[data-sec="' + jump.getAttribute("data-prd-jump") + '"]');
      if (hit && hit.scrollIntoView) hit.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    var ed = t.closest("[data-prd-edit]");
    if (ed) { startEdit(dlg, ed.getAttribute("data-prd-edit")); return; }
    if (t.closest("[data-prd-edit-cancel]")) { render(dlg); return; }
    var sv = t.closest("[data-prd-edit-save]");
    if (sv) { saveEdit(dlg, sv.getAttribute("data-prd-edit-save")); return; }
    var un = t.closest("[data-prd-unlock]");
    if (un) {
      var key = un.getAttribute("data-prd-unlock");
      delete state.locked[key];
      var sec = sectionByKey(key);
      if (sec) {
        sec.locked = false;
        if (String(sec.content || "").trim().indexOf("待补充") === 0) sec.missing = true;
      }
      render(dlg);
      toast("已解锁「" + (sec ? sec.title : "") + "」，下次重生成会覆盖本段", "fs");
    }
  });
}

export function openPrdPreview(demand) {
  if (!demand || !demand.id) return;
  if (state) { toast("上一次生成还在预览中，先关闭再重新生成", "warn"); return; }
  var mySeq = ++seq;
  AIProgress.run({
    title: "AI 生成需求文档",
    desc: "正在读「" + (demand.title || "") + "」的字段、关联工作项与用例，按六段模板生成草稿…",
    hint: "通常需要 20–60 秒，可以随时取消",
    errorText: aiErrorText,
    request: function (signal) {
      return API.postWithSignal("/api/ai/demands/" + encodeURIComponent(demand.id) + "/prd", {}, signal);
    },
    onSuccess: function (res) {
      if (mySeq !== seq) return;
      var locked = {};
      (res.sections || []).forEach(function (s) { if (s.locked) locked[s.key] = s.content; });
      state = { demand: demand, res: res, sections: (res.sections || []).slice(), locked: locked, dlg: null, busy: false };
      var dlg = ensureDialog(demand);
      state.dlg = dlg;
      bind(dlg);
      document.body.appendChild(dlg);
      render(dlg);
      renderReq(dlg);
      UI.openModal(dlg, "[data-prd-cancel]");
    }
  });
}
