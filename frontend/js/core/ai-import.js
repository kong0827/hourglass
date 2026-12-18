/* core/ai-import.js · 表格语义导入确认台（缺陷 / 需求 / 文档）
 *
 * 边界（改之前先读）：
 *   1. 草稿只在内存里，不落库；用户勾选并确认项目后才分批 POST /api/ai/table-import/apply；
 *   2. 项目下拉来自助手下发的可写项目；服务端已解析好的项目（含只读但可提缺陷的项目）
 *      保留为一个候选项，最终仍由后端重新校验权限与字段；
 *   3. 字段长度、枚举归一、分类解析都在后端 apply 时再做一次，前端只负责展示与编辑；
 *   4. 单批 50 条，大列表顺序提交；中途失败时带上已完成的部分，供调用方如实提示。
 */
import { API } from "./api.js";
import { icon } from "./icons.js";
import { UI, esc, toast } from "./ui.js";
import { projectOptionsHTML } from "./state.js";
import { aiApplyFailText } from "./ai-progress.js";

var CHUNK = 50;
var PAGE_SIZE = 20;
var seq = 0;

var TARGETS = {
  defect: { label: "缺陷", dlgTitle: "导入缺陷" },
  demand: { label: "需求", dlgTitle: "导入需求" },
  doc: { label: "文档", dlgTitle: "导入文档" }
};

var PRIORITIES = [["P0", "P0 · 紧急"], ["P1", "P1 · 高"], ["P2", "P2 · 中"], ["P3", "P3 · 低"]];
var SEVERITIES = [["blocker", "致命"], ["critical", "严重"], ["major", "一般"], ["minor", "轻微"]];
var ITEM_KINDS = [["新功能", "新功能"], ["体验优化", "体验优化"], ["缺陷", "缺陷"], ["其他", "其他"]];
var DOC_TYPES = [["requirement", "需求文档"], ["technical", "技术方案"], ["acceptance", "测试验收"], ["other", "其他"]];

var FIELD_LABEL = {
  title: "标题", description: "描述", content: "正文", priority: "优先级", severity: "严重度",
  environment: "发现环境", reproduceSteps: "复现步骤", owner: "负责人", dueDate: "截止日期",
  module: "所属模块", itemKind: "需求类型", source: "来源", expectDate: "期望日期",
  acceptText: "验收标准", docType: "文档分类"
};

var ICO = {
  chev: '<svg viewBox="0 0 10 6" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m1 1 4 4 4-4"/></svg>'
};

/* ==================== 分批创建 ==================== */

/**
 * @param {string} reqId 归属项目
 * @param {string} target defect | demand | doc
 * @param {Array} items 已确认的草稿
 * @param {Function} [onProgress] (done, total)
 * @returns {Promise<{created:number, failed:Array}>}
 */
export function applyImportItemsChunked(reqId, target, items, onProgress) {
  var all = items || [];
  var out = { created: 0, failed: [] };
  if (!all.length) return Promise.resolve(out);
  var idx = 0;
  function next() {
    var chunk = all.slice(idx, idx + CHUNK);
    idx += chunk.length;
    return API.post("/api/ai/table-import/apply", {
      reqId: reqId,
      target: target,
      items: chunk
    }).then(function (r) {
      r = r || {};
      out.created += Number(r.created) || 0;
      if (r.failed && r.failed.length) out.failed = out.failed.concat(r.failed);
      if (typeof onProgress === "function") onProgress(Math.min(idx, all.length), all.length);
      return idx < all.length ? next() : out;
    }).catch(function (ex) {
      if (ex && typeof ex === "object") ex.partial = out;
      throw ex;
    });
  }
  return next();
}

/* ==================== 确认台弹窗 ==================== */

var active = null;

function closeImportDraftDialog() {
  if (active && active.board) {
    try { active.board.destroy(); } catch (e) { /* noop */ }
  }
  active = null;
  var m = document.getElementById("dlgAiImportDraft");
  if (!m) return;
  if (m.classList.contains("open")) UI.closeModal(m);
  else m.classList.remove("open");
}

export function openImportDraftDialog(opts) {
  if (!opts || !opts.draft) return;
  var draft = opts.draft;
  var items = draft.items || [];
  if (!items.length) return;
  var target = TARGETS[draft.target] ? draft.target : "defect";
  draft.target = target;
  closeImportDraftDialog();
  var m = ensureDialog();

  var projects = (opts.projects || []).map(function (p) {
    return { id: p.id, name: p.name || p.id };
  }).filter(function (p) { return p.id; });
  var pid = draft.reqId || "";
  var listed = projects.some(function (p) { return p.id === pid; });
  if (pid && !listed) {
    projects.push({ id: pid, name: draft.reqName || "当前项目" });
  }
  if (!pid && projects.length === 1) pid = projects[0].id;

  m.querySelector("#aiImportDraftTitle").textContent =
    TARGETS[target].dlgTitle + " · " + (draft.fileName || "上传文件");
  m.querySelector("#aiImportDraftMsg").textContent = summaryText(draft, target);
  m.querySelector("#aiImportDraftInfo").innerHTML = infoHTML(draft);
  var sel = m.querySelector("[data-ai-import-proj]");
  sel.innerHTML = '<option value="">请选择项目</option>' + projectOptionsHTML(projects, pid);
  sel.value = pid;

  var listRoot = m.querySelector("#aiImportDraftList");
  active = {
    draft: draft,
    target: target,
    pid: pid,
    applying: false,
    progress: "",
    board: null,
    onApplied: opts.onApplied,
    onNote: opts.onNote
  };
  active.board = mountImportBoard(listRoot, draft, function () { syncFoot(); });
  syncFoot();
  UI.openModal(m);
}

function ensureDialog() {
  var m = document.getElementById("dlgAiImportDraft");
  if (m) return m;
  m = document.createElement("div");
  m.className = "modal-layer side";
  m.id = "dlgAiImportDraft";
  m.setAttribute("role", "dialog");
  m.setAttribute("aria-modal", "true");
  m.setAttribute("aria-labelledby", "aiImportDraftTitle");
  m.innerHTML =
    '<div class="sheet ai-dlg ai-case-dlg aib-wide aib-import-dlg">'
    + '<div class="panel-head">'
      + '<h3 id="aiImportDraftTitle">AI 导入确认台</h3>'
      + '<button class="icon-btn sm" type="button" data-ai-import-close aria-label="关闭">' + icon("close", 15) + '</button>'
    + '</div>'
    + '<p class="reqdoc-dlg-msg ai-case-msg" id="aiImportDraftMsg"></p>'
    + '<div class="ai-case-proj">'
      + '<label for="aiImportDraftProj">创建到项目</label>'
      + '<select id="aiImportDraftProj" data-ai-import-proj></select>'
      + '<span class="ai-case-proj-hint">按当前账号可创建的项目列出；服务端已解析好的项目会保留并默认选中。</span>'
    + '</div>'
    + '<div class="aib-import-info" id="aiImportDraftInfo"></div>'
    + '<div class="ai-list" id="aiImportDraftList"></div>'
    + '<div class="reqdoc-dlg-foot">'
      + '<button class="btn ghost" type="button" data-ai-import-cancel>取消</button>'
      + '<button class="btn primary" type="button" data-ai-import-apply>创建选中</button>'
    + '</div>'
    + '</div>';
  document.body.appendChild(m);
  m.addEventListener("click", function (e) {
    if (e.target.closest("[data-ai-import-close]") || e.target.closest("[data-ai-import-cancel]")) {
      closeImportDraftDialog();
      return;
    }
    if (e.target.closest("[data-ai-import-apply]")) applyActive();
  });
  m.addEventListener("change", function (e) {
    if (!active || !e.target.matches("[data-ai-import-proj]")) return;
    active.pid = e.target.value || "";
    syncFoot();
  });
  m.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && active && !active.applying) {
      e.preventDefault();
      applyActive();
    }
  });
  return m;
}

function summaryText(draft, target) {
  var t = TARGETS[target];
  var msg = "从「" + (draft.fileName || "上传文件") + "」按表头语义识别出 "
    + (draft.items || []).length + " 条" + t.label + "草稿";
  if (draft.reqName) msg += "，准备创建到项目「" + draft.reqName + "」";
  if (draft.totalRows) msg += "（数据行 " + draft.totalRows + " 行）";
  if (draft.headerRow) msg += "，表头在第 " + draft.headerRow + " 行";
  if (draft.skippedRows) msg += "，跳过 " + draft.skippedRows + " 行";
  msg += "。标题与各字段都能直接改，也能批量设置；没勾的不会创建。";
  if (draft.ignoredColumns && draft.ignoredColumns.length) {
    msg += " 未导入的列：" + draft.ignoredColumns.slice(0, 6).join("、")
      + (draft.ignoredColumns.length > 6 ? " 等 " + draft.ignoredColumns.length + " 列" : "") + "。";
  }
  return msg;
}

function infoHTML(draft) {
  var parts = [];
  var map = draft.mapping || {};
  var keys = Object.keys(map);
  if (draft.headerRow == null) {
    parts.push('<div>未识别到表头行，列已按位置命名为「第1列」「第2列」…，请核对下面的字段映射。</div>');
  }
  if (keys.length) {
    parts.push('<div><b>列映射</b>：' + keys.map(function (k) {
      return esc(FIELD_LABEL[k] || k) + " ← " + esc(map[k]);
    }).join(" · ") + "</div>");
  }
  var warns = (draft.warnings || []).filter(Boolean);
  if (warns.length) {
    var shown = warns.slice(0, 6).map(function (w) { return "<li>" + esc(w) + "</li>"; }).join("");
    if (warns.length > 6) shown += "<li>…等 " + warns.length + " 条</li>";
    parts.push('<div class="aib-warn"><b>解析提示</b></div><ul class="aib-warn">' + shown + "</ul>");
  }
  if (draft.truncated) {
    parts.push('<div class="aib-warn">表格超过单次导入上限，只保留了前一部分，请拆分后分批导入。</div>');
  }
  return parts.join("");
}

function syncFoot() {
  if (!active) return;
  var m = document.getElementById("dlgAiImportDraft");
  if (!m) return;
  var btn = m.querySelector("[data-ai-import-apply]");
  if (!btn) return;
  var label = TARGETS[active.target].label;
  if (active.applying) {
    btn.disabled = true;
    btn.textContent = active.progress || "创建中…";
    return;
  }
  var count = active.board ? active.board.selectedCount() : 0;
  btn.disabled = count === 0 || !active.pid;
  btn.textContent = count ? "创建选中 " + count + " 条" + label : "创建选中" + label;
}

function collectSelected() {
  if (!active || !active.board) return [];
  var picked = [];
  active.board.getSelected().forEach(function (it) {
    var title = String(it.title || "").trim();
    if (!title) return;
    picked.push({
      title: title,
      description: it.description || "",
      content: it.content || "",
      priority: it.priority || "",
      severity: it.severity || "",
      environment: it.environment || "",
      reproduceSteps: it.reproduceSteps || "",
      owner: String(it.owner || "").trim(),
      dueDate: it.dueDate || "",
      module: String(it.module || "").trim(),
      itemKind: it.itemKind || "",
      source: String(it.source || "").trim(),
      expectDate: it.expectDate || "",
      acceptText: it.acceptText || "",
      docType: it.docType || "",
      draftIndex: it.index
    });
  });
  return picked;
}

function applyActive() {
  if (!active || active.applying) return;
  if (!active.pid) { toast("请选择要创建到的项目", "warn"); return; }
  var selected = active.board ? active.board.getSelected() : [];
  var blank = 0;
  selected.forEach(function (it) { if (!String(it.title || "").trim()) blank++; });
  var picked = collectSelected();
  if (!picked.length) {
    toast(blank ? "选中的条目标题为空，请补全标题或取消勾选" : "至少选一条要创建的" + TARGETS[active.target].label, "warn");
    return;
  }
  if (blank) toast("有 " + blank + " 条标题为空，已跳过；需要创建请补全标题", "warn");
  var reqId = active.pid;
  var target = active.target;
  var label = TARGETS[target].label;
  active.applying = true;
  active.progress = "创建中…";
  syncFoot();
  applyImportItemsChunked(reqId, target, picked, function (done, total) {
    if (!active) return;
    active.progress = done < total ? "创建中 " + done + "/" + total + "…" : "处理中…";
    syncFoot();
  }).then(function (r) {
    if (!active) return;
    var msg = "已创建 " + r.created + " 条" + label + aiApplyFailText(r.failed, "条");
    var cb = { onApplied: active.onApplied, onNote: active.onNote };
    closeImportDraftDialog();
    toast(msg, r.failed && r.failed.length ? "warn" : "fs");
    if (cb.onNote) { try { cb.onNote(msg + "。"); } catch (e) { /* noop */ } }
    if (cb.onApplied) { try { cb.onApplied(r, target, reqId); } catch (e) { /* noop */ } }
  }).catch(function (ex) {
    if (!active) return;
    active.applying = false;
    active.progress = "";
    syncFoot();
    if (ex && ex.partial && ex.partial.created > 0) {
      var pmsg = "已创建 " + ex.partial.created + " 条" + label + "，后续批次失败："
        + ((ex && ex.message) || "请检查网络后重试");
      var cb = { onApplied: active.onApplied, onNote: active.onNote };
      /* 已创建的不能重复提交：关闭确认台并如实提示已完成部分 */
      closeImportDraftDialog();
      toast(pmsg, "warn");
      if (cb.onNote) { try { cb.onNote(pmsg + "。"); } catch (e) { /* noop */ } }
      if (cb.onApplied) { try { cb.onApplied(ex.partial, target, reqId); } catch (e) { /* noop */ } }
      return;
    }
    toast((ex && ex.message) || "创建失败", "bad");
  });
}

/* ==================== 草稿板 ==================== */

function mountImportBoard(root, draft, onSelectionChange) {
  var target = TARGETS[draft.target] ? draft.target : "defect";
  var listState = {
    target: target,
    items: (draft.items || []).map(function (d, i) { return normItem(d, i, target); }),
    expanded: Object.create(null),
    page: 0,
    batchOpen: false
  };
  root.addEventListener("click", onClick);
  root.addEventListener("change", onChange);
  root.addEventListener("input", onInput);
  render();

  function normItem(d, i, tg) {
    d = d || {};
    return {
      key: "imp" + (++seq),
      index: d.draftIndex == null ? i : Number(d.draftIndex),
      sourceRow: d.sourceRow == null ? null : Number(d.sourceRow),
      selected: true,
      title: d.title || "",
      description: d.description || "",
      content: d.content || "",
      priority: d.priority || ((tg === "defect" || tg === "demand") ? "P2" : ""),
      severity: d.severity || (tg === "defect" ? "major" : ""),
      environment: d.environment || "",
      reproduceSteps: d.reproduceSteps || "",
      owner: d.owner || "",
      dueDate: d.dueDate || "",
      module: d.module || "",
      itemKind: d.itemKind || (tg === "demand" ? "新功能" : ""),
      source: d.source || "",
      expectDate: d.expectDate || "",
      acceptText: d.acceptText || "",
      docType: d.docType || (tg === "doc" ? "other" : ""),
      chg: {}
    };
  }

  function visible() {
    return listState.items;
  }

  function selectedCount() {
    return listState.items.filter(function (it) { return it.selected; }).length;
  }

  function pageCount() {
    return Math.max(1, Math.ceil(listState.items.length / PAGE_SIZE));
  }

  function render() {
    var pages = pageCount();
    if (listState.page >= pages) listState.page = pages - 1;
    if (listState.page < 0) listState.page = 0;
    var start = listState.page * PAGE_SIZE;
    var slice = listState.items.slice(start, start + PAGE_SIZE);
    root.innerHTML = '<div class="aib aib-import" data-target="' + esc(target) + '">'
      + batchHTML()
      + (listState.items.length
        ? pagerHTML() + '<div class="aib-items">' + slice.map(cardHTML).join("") + "</div>" + pagerHTML()
        : '<div class="aib-empty">草稿都删掉了，关闭后重新生成即可。</div>')
      + "</div>";
    fitTitles();
    if (typeof onSelectionChange === "function") onSelectionChange(selectedCount(), visible().length);
  }

  function pagerHTML() {
    var total = listState.items.length;
    if (total <= PAGE_SIZE) return "";
    var pages = pageCount();
    var p = listState.page;
    var from = p * PAGE_SIZE + 1;
    var to = Math.min(total, (p + 1) * PAGE_SIZE);
    return '<div class="aib-pager">'
      + '<span class="aib-page-info">第 ' + from + "–" + to + " 条 / 共 " + total + " 条 · " + (p + 1) + "/" + pages + " 页</span>"
      + '<span class="aib-page-btns">'
      + '<button class="btn ghost xs" type="button" data-imp="page-prev"' + (p <= 0 ? " disabled" : "") + ">上一页</button>"
      + '<button class="btn ghost xs" type="button" data-imp="page-next"' + (p >= pages - 1 ? " disabled" : "") + ">下一页</button>"
      + "</span></div>";
  }

  function gotoPage(p) {
    var pages = pageCount();
    var next = Math.max(0, Math.min(pages - 1, p));
    if (next === listState.page) return;
    listState.page = next;
    render();
    var pg = root.querySelector(".aib-pager");
    if (pg) { try { pg.scrollIntoView({ block: "nearest" }); } catch (e) { /* noop */ } }
  }

  function fitTitles() {
    var list = root.querySelectorAll(".aib-title");
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el.tagName !== "TEXTAREA") continue;
      el.style.height = "auto";
      el.style.height = Math.max(21, el.scrollHeight) + "px";
    }
  }

  function batchHTML() {
    var total = listState.items.length;
    var sel = selectedCount();
    var allOn = total > 0 && sel === total;
    var fields = "";
    if (target === "defect") {
      fields = bpSelect("priority", "优先级", PRIORITIES)
        + bpSelect("severity", "严重度", SEVERITIES)
        + bpInput("owner", "负责人", "留空不修改")
        + bpInput("module", "所属模块", "留空不修改");
    } else if (target === "demand") {
      fields = bpSelect("priority", "优先级", PRIORITIES)
        + bpSelect("itemKind", "需求类型", ITEM_KINDS)
        + bpInput("module", "所属模块", "留空不修改");
    } else {
      fields = bpSelect("docType", "文档分类", DOC_TYPES)
        + bpInput("owner", "负责人", "留空不修改");
    }
    return '<div class="aib-batch">'
      + '<label class="aib-all"><input type="checkbox" data-imp="select-all"' + (allOn ? " checked" : "") + ">全选</label>"
      + '<span class="aib-count">已选 <b>' + sel + "</b> / 共 " + total + " 条</span>"
      + '<span class="aib-sep"></span>'
      + '<button class="aib-link" type="button" data-imp="batch-open">批量设置</button>'
      + '<button class="aib-link muted" type="button" data-imp="batch-clear">取消选择</button>'
      + "</div>"
      + (listState.batchOpen
        ? '<div class="aib-batch-pop">'
          + '<div class="aib-bp-head">批量设置选中条目<span>选中 ' + sel + " 条</span></div>"
          + fields
          + '<div class="aib-bp-foot">'
          + '<button class="btn ghost sm" type="button" data-imp="batch-close">取消</button>'
          + '<button class="btn primary sm" type="button" data-imp="batch-apply">应用到选中</button>'
          + "</div></div>"
        : "");
  }

  function bpSelect(field, label, pairs) {
    return '<label class="aib-bp-row"><span>' + esc(label) + "</span>"
      + '<select data-bp="' + field + '"><option value="">不修改</option>'
      + pairs.map(function (p) {
        return '<option value="' + esc(p[0]) + '">' + esc(p[1]) + "</option>";
      }).join("")
      + "</select></label>";
  }

  function bpInput(field, label, placeholder) {
    return '<label class="aib-bp-row"><span>' + esc(label) + "</span>"
      + '<input data-bp="' + field + '" placeholder="' + esc(placeholder || "") + '" autocomplete="off"></label>';
  }

  function cardHTML(it) {
    var chg = it.chg || {};
    var meta = "";
    if (it.sourceRow) meta += '<span class="aib-tag src">第 ' + it.sourceRow + " 行</span>";
    if (target === "defect") {
      meta += priSelectHTML(it)
        + selectHTML("severity", it, SEVERITIES, "aib-mini", "严重度")
        + inputHTML("owner", it, "aib-mini aib-owner", "负责人", "text", "负责人")
        + dateHTML("dueDate", it, "截止日期");
    } else if (target === "demand") {
      meta += priSelectHTML(it)
        + selectHTML("itemKind", it, ITEM_KINDS, "aib-mini", "需求类型")
        + dateHTML("expectDate", it, "期望日期");
    } else {
      meta += selectHTML("docType", it, DOC_TYPES, "aib-mini", "文档分类")
        + inputHTML("owner", it, "aib-mini aib-owner", "负责人", "text", "负责人");
    }
    var open = !!listState.expanded[it.key];
    var detail = "";
    if (open) {
      if (target === "defect") {
        detail = '<div class="aib-detail"><div class="aib-grid">'
          + fld("所属模块", inputHTML("module", it, "aib-inline", "模块/分类名称", "text", "所属模块"))
          + fld("发现环境", inputHTML("environment", it, "aib-inline", "如：测试环境 / 生产", "text", "发现环境"))
          + '<div class="aib-fld wide"><span>复现步骤</span>'
          + '<textarea class="aib-inline' + (chg.reproduceSteps ? " is-chg" : "") + '" data-field="reproduceSteps" data-key="' + it.key
          + '" rows="3" placeholder="1. ...&#10;2. ...">' + esc(it.reproduceSteps) + "</textarea></div>"
          + '<div class="aib-fld wide"><span>缺陷描述</span>'
          + '<textarea class="aib-inline' + (chg.description ? " is-chg" : "") + '" data-field="description" data-key="' + it.key
          + '" rows="3" placeholder="问题现象与影响">' + esc(it.description) + "</textarea></div>"
          + "</div></div>";
      } else if (target === "demand") {
        detail = '<div class="aib-detail"><div class="aib-grid">'
          + fld("所属模块", inputHTML("module", it, "aib-inline", "模块/分类名称", "text", "所属模块"))
          + fld("需求来源", inputHTML("source", it, "aib-inline", "如：客户反馈 / 内部规划", "text", "需求来源"))
          + '<div class="aib-fld wide"><span>验收标准</span>'
          + '<textarea class="aib-inline' + (chg.acceptText ? " is-chg" : "") + '" data-field="acceptText" data-key="' + it.key
          + '" rows="3" placeholder="可验证的验收条件">' + esc(it.acceptText) + "</textarea></div>"
          + '<div class="aib-fld wide"><span>需求描述</span>'
          + '<textarea class="aib-inline' + (chg.description ? " is-chg" : "") + '" data-field="description" data-key="' + it.key
          + '" rows="3" placeholder="背景、目标与范围">' + esc(it.description) + "</textarea></div>"
          + "</div></div>";
      } else {
        detail = '<div class="aib-detail"><div class="aib-grid">'
          + '<div class="aib-fld wide"><span>文档正文（Markdown）</span>'
          + '<textarea class="aib-inline aib-imp-content' + (chg.content ? " is-chg" : "") + '" data-field="content" data-key="' + it.key
          + '" rows="7" placeholder="文档正文">' + esc(it.content) + "</textarea></div>"
          + "</div></div>";
      }
    }
    return '<div class="aib-item' + (it.selected ? " on" : "") + (hasChg(it) ? " has-chg" : "") + '" data-key="' + it.key + '">'
      + '<input type="checkbox" data-imp="pick" data-key="' + it.key + '"' + (it.selected ? " checked" : "") + ' aria-label="选择这条草稿">'
      + '<div class="aib-main">'
      +   '<div class="aib-title-row">'
      +     '<textarea class="aib-title" rows="1" data-field="title" data-key="' + it.key
      +       '" placeholder="标题" aria-label="标题">' + esc(it.title) + "</textarea>"
      +   "</div>"
      +   '<div class="aib-meta">' + meta
      +     (hasChg(it) ? '<span class="aib-tag chg">已调整</span>' : "")
      +     '<button class="aib-mini aib-more' + (open ? " open" : "") + '" type="button" data-imp="toggle" data-key="' + it.key
      +       '" aria-expanded="' + (open ? "true" : "false") + '">' + (open ? "收起" : "详情") + ICO.chev + "</button>"
      +   "</div>"
      +   detail
      + "</div></div>";
  }

  function fld(label, control) {
    return '<label class="aib-fld"><span>' + esc(label) + "</span>" + control + "</label>";
  }

  function priSelectHTML(it) {
    var cur = String(it.priority || "P2").toUpperCase();
    var valid = PRIORITIES.some(function (p) { return p[0] === cur; });
    if (!valid) cur = "P2";
    return '<select class="aib-mini pri ' + cur.toLowerCase() + (it.chg.priority ? " is-chg" : "")
      + '" data-field="priority" data-key="' + it.key + '" aria-label="优先级">'
      + PRIORITIES.map(function (p) {
        return '<option value="' + p[0] + '"' + (p[0] === cur ? " selected" : "") + ">" + esc(p[1]) + "</option>";
      }).join("")
      + "</select>";
  }

  function selectHTML(field, it, pairs, cls, aria) {
    var cur = String(it[field] || "");
    var list = pairs.slice();
    var has = list.some(function (p) { return p[0] === cur; });
    if (cur && !has) list.push([cur, cur]);
    return '<select class="' + cls + (it.chg[field] ? " is-chg" : "") + '" data-field="' + field
      + '" data-key="' + it.key + '" aria-label="' + esc(aria) + '">'
      + list.map(function (p) {
        return '<option value="' + esc(p[0]) + '"' + (p[0] === cur ? " selected" : "") + ">" + esc(p[1]) + "</option>";
      }).join("")
      + "</select>";
  }

  function inputHTML(field, it, cls, placeholder, type, aria) {
    return '<input type="' + (type || "text") + '" class="' + cls + (it.chg[field] ? " is-chg" : "")
      + '" data-field="' + field + '" data-key="' + it.key + '" value="' + esc(it[field] || "")
      + '" placeholder="' + esc(placeholder || "") + '" aria-label="' + esc(aria || placeholder || field)
      + '" autocomplete="off">';
  }

  function dateHTML(field, it, aria) {
    return '<input type="date" class="aib-date' + (it.chg[field] ? " is-chg" : "") + '" data-field="' + field
      + '" data-key="' + it.key + '" value="' + esc(it[field] || "") + '" aria-label="' + esc(aria) + '">';
  }

  function hasChg(it) {
    var chg = it.chg || {};
    for (var k in chg) {
      if (Object.prototype.hasOwnProperty.call(chg, k) && chg[k]) return true;
    }
    return false;
  }

  function itemOf(el) {
    var card = el && el.closest ? el.closest(".aib-item") : null;
    if (!card) return null;
    var key = card.dataset.key;
    for (var i = 0; i < listState.items.length; i++) {
      if (listState.items[i].key === key) return listState.items[i];
    }
    return null;
  }

  function onClick(e) {
    var el = e.target.closest("[data-imp]");
    if (!el) return;
    var act = el.getAttribute("data-imp");
    if (act === "toggle") {
      var it = itemOf(el);
      if (!it) return;
      listState.expanded[it.key] = !listState.expanded[it.key];
      render();
      return;
    }
    if (act === "page-prev") { gotoPage(listState.page - 1); return; }
    if (act === "page-next") { gotoPage(listState.page + 1); return; }
    if (act === "batch-open") {
      listState.batchOpen = !listState.batchOpen;
      render();
      return;
    }
    if (act === "batch-close") {
      listState.batchOpen = false;
      render();
      return;
    }
    if (act === "batch-clear") {
      listState.items.forEach(function (it) { it.selected = false; });
      render();
      return;
    }
    if (act === "batch-apply") { applyBatch(); return; }
  }

  function markChg(el) {
    if (el && el.classList) el.classList.add("is-chg");
    var card = el && el.closest ? el.closest(".aib-item") : null;
    if (!card) return;
    card.classList.add("has-chg");
    var meta = card.querySelector(".aib-meta");
    if (meta && !meta.querySelector(".aib-tag.chg")) {
      var tag = document.createElement("span");
      tag.className = "aib-tag chg";
      tag.textContent = "已调整";
      var more = meta.querySelector(".aib-more");
      meta.insertBefore(tag, more || null);
    }
  }

  function onChange(e) {
    var el = e.target;
    var act = el.getAttribute && el.getAttribute("data-imp");
    if (act === "select-all") {
      listState.items.forEach(function (it) { it.selected = !!el.checked; });
      render();
      return;
    }
    if (act === "pick") {
      var picked = itemOf(el);
      if (picked) {
        picked.selected = !!el.checked;
        render();
      }
      return;
    }
    var field = el.getAttribute && el.getAttribute("data-field");
    if (!field) return;
    var it = itemOf(el);
    if (!it) return;
    it[field] = el.value;
    it.chg[field] = true;
    if (field === "priority") {
      el.className = el.className.replace(/\bp[0-3]\b/g, "").trim() + " " + String(el.value || "P2").toLowerCase();
    }
    markChg(el);
  }

  function onInput(e) {
    var el = e.target;
    var field = el.getAttribute && el.getAttribute("data-field");
    if (!field) return;
    var it = itemOf(el);
    if (!it) return;
    it[field] = el.value;
    it.chg[field] = true;
    markChg(el);
    if (field === "title" && el.tagName === "TEXTAREA") {
      el.style.height = "auto";
      el.style.height = Math.max(21, el.scrollHeight) + "px";
    }
  }

  function applyBatch() {
    var changes = {};
    var rows = root.querySelectorAll("[data-bp]");
    for (var i = 0; i < rows.length; i++) {
      var v = String(rows[i].value || "").trim();
      if (v !== "") changes[rows[i].getAttribute("data-bp")] = v;
    }
    if (!Object.keys(changes).length) {
      toast("没有设置要批量修改的字段", "warn");
      return;
    }
    var picked = listState.items.filter(function (it) { return it.selected; });
    if (!picked.length) {
      toast("先勾选要批量修改的条目", "warn");
      return;
    }
    picked.forEach(function (it) {
      Object.keys(changes).forEach(function (k) {
        it[k] = changes[k];
        it.chg[k] = true;
      });
    });
    listState.batchOpen = false;
    render();
    toast("已批量调整 " + picked.length + " 条", "fs");
  }

  function getSelected() {
    return listState.items.filter(function (it) { return it.selected; }).map(function (it) {
      return JSON.parse(JSON.stringify(it));
    });
  }

  function destroy() {
    root.removeEventListener("click", onClick);
    root.removeEventListener("change", onChange);
    root.removeEventListener("input", onInput);
    root.innerHTML = "";
  }

  return {
    getSelected: getSelected,
    selectedCount: selectedCount,
    totalCount: function () { return listState.items.length; },
    destroy: destroy
  };
}

export { closeImportDraftDialog };
