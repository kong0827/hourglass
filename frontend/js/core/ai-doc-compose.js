/* core/ai-doc-compose · 工作项 → 文档草稿（4.4）
 *
 * 列表批量条「整理成文档」：勾选工作项 → 服务端按模块聚章出预览 → 人确认后建文档草稿；
 * 可选同时反推需求草稿（预填标题/说明，确认后才创建并回填所选工作项的 demand_id）。
 * 预览不落库；未配置模型时后端按模块规则整理，交互不变。
 */

import { API } from "./api.js";
import { AIProgress, aiErrorText, aiUsageText } from "./ai-progress.js";
import { esc, toast, toastAction, UI } from "./ui.js";
import { get as aiCapability, load as loadAiCapabilities } from "./ai-actions.js";

var state = null; // { ids, res, dlg, busy }
var seq = 0;

function factsLine(res) {
  var f = (res && res.facts) || {};
  var parts = [];
  if (res && res.projectName) parts.push(res.projectName);
  parts.push((f.taskCount || 0) + " 个工作项");
  parts.push((f.groupCount || 0) + " 章");
  if (res && res.source === "rules") parts.push("按模块规则整理");
  return parts.join(" · ");
}

function buildMarkdown(res, title) {
  var out = [];
  out.push("# " + title, "");
  out.push("> 由 " + ((res.facts && res.facts.taskCount) || 0) + " 个工作项自动整理，按模块聚成 "
    + ((res.facts && res.facts.groupCount) || 0) + " 章；保存后为草稿，可继续编辑。", "");
  (res.groups || []).forEach(function (g, i) {
    out.push("## " + (i + 1) + " " + g.name, "");
    if (g.lead) out.push(g.lead, "");
    (g.tasks || []).forEach(function (t) {
      var meta = [];
      if (t.columnName) meta.push(t.columnName);
      meta.push(t.owner || "未指派");
      if (t.priority) meta.push(t.priority);
      var line = "- **" + t.title + "**（" + meta.join(" · ") + "）";
      if (t.excerpt) line += "\n  " + t.excerpt;
      out.push(line);
    });
    out.push("");
  });
  return out.join("\n").trim() + "\n";
}

function groupHTML(g, i) {
  var items = (g.tasks || []).map(function (t) {
    var meta = [t.columnName, t.owner || "未指派", t.priority].filter(Boolean).join(" · ");
    return '<li class="ai-doc-task"><span class="tt">' + esc(t.title) + '</span>'
      + '<span class="mm">' + esc(meta) + '</span>'
      + (t.excerpt ? '<span class="ex">' + esc(t.excerpt) + '</span>' : "")
      + '</li>';
  }).join("");
  return '<section class="ai-doc-sec">'
    + '<h3><span class="no">' + (i + 1) + '</span>' + esc(g.name) + '</h3>'
    + (g.lead ? '<p class="lead">' + esc(g.lead) + '</p>' : "")
    + '<ul class="ai-doc-tasks">' + items + '</ul>'
    + '</section>';
}

function render(dlg) {
  var res = state.res || {};
  dlg.querySelector("#aiDocFacts").textContent = factsLine(res);
  var titleInput = dlg.querySelector("#aiDocTitle");
  if (titleInput.value !== res.title) titleInput.value = res.title || "";
  dlg.querySelector("#aiDocSections").innerHTML = (res.groups || []).map(groupHTML).join("");
  var draft = res.demandDraft || {};
  dlg.querySelector("#aiDocDemandTitle").value = draft.title || "";
  dlg.querySelector("#aiDocDemandDesc").value = draft.description || "";
  dlg.querySelector("#aiDocUsage").textContent = res.usage ? aiUsageText(res.usage) : "";
}

function demandChecked(dlg) {
  var cb = dlg.querySelector("#aiDocDemand");
  return !!(cb && cb.checked);
}

function syncDemandFields(dlg) {
  var box = dlg.querySelector("#aiDocDemandFields");
  if (box) box.hidden = !demandChecked(dlg);
}

function ensureDialog() {
  var dlg = document.createElement("div");
  dlg.className = "modal-layer ai-doc-layer";
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-modal", "true");
  dlg.setAttribute("aria-labelledby", "aiDocHeadTitle");
  dlg.innerHTML =
    '<div class="sheet ai-doc-sheet">' +
      '<div class="ai-prd-cbar">' +
        '<span class="ai-prd-ico" aria-hidden="true">✦</span>' +
        '<div class="ai-prd-cmain"><div class="t" id="aiDocHeadTitle">AI 草稿 · 预览态</div>' +
          '<div class="m" id="aiDocFacts"></div></div>' +
        '<div class="ai-prd-cbtns">' +
          '<button class="btn sm" type="button" data-aidoc-cancel>放弃</button>' +
          '<button class="btn sm primary" type="button" data-aidoc-save>确认保存</button>' +
        '</div>' +
      '</div>' +
      '<div class="ai-doc-scroll">' +
        '<div class="ai-doc-main">' +
          '<article class="ai-doc-doc">' +
            '<label class="ai-doc-title">文档标题<input class="input" id="aiDocTitle" maxlength="100"></label>' +
            '<div id="aiDocSections"></div>' +
          '</article>' +
          '<aside class="ai-doc-side">' +
            '<div class="ai-doc-card">' +
              '<label class="ai-doc-demand"><input type="checkbox" id="aiDocDemand">' +
                '<span><b>同时反推需求草稿</b><em>可选：保存文档时一并创建需求，并把所选工作项回填到该需求</em></span>' +
              '</label>' +
              '<div id="aiDocDemandFields" hidden>' +
                '<label class="field"><span>需求标题</span>' +
                  '<input class="input" id="aiDocDemandTitle" maxlength="80"></label>' +
                '<label class="field"><span>需求说明</span>' +
                  '<textarea class="input" id="aiDocDemandDesc" rows="7"></textarea></label>' +
                '<p class="foot-note">需求编号与可见范围走现有新建校验；可先改标题与说明再保存。</p>' +
              '</div>' +
            '</div>' +
          '</aside>' +
        '</div>' +
      '</div>' +
      '<div class="ai-prd-foot">' +
        '<span class="ai-prd-usage" id="aiDocUsage"></span>' +
        '<span class="ai-prd-hint">预览态不落库；确认保存后成为草稿文档，章节可继续编辑。</span>' +
      '</div>' +
    '</div>';
  return dlg;
}

function save(dlg) {
  if (!state || state.busy) return;
  var title = String(dlg.querySelector("#aiDocTitle").value || "").trim();
  if (!title) { toast("先填写文档标题", "warn"); dlg.querySelector("#aiDocTitle").focus(); return; }
  var wantDemand = demandChecked(dlg);
  var demandTitle = "";
  if (wantDemand) {
    demandTitle = String(dlg.querySelector("#aiDocDemandTitle").value || "").trim();
    if (!demandTitle) { toast("反推需求需要填写需求标题", "warn"); dlg.querySelector("#aiDocDemandTitle").focus(); return; }
  }
  var btn = dlg.querySelector("[data-aidoc-save]");
  var onDone = state.onDone;
  state.busy = true;
  if (btn) { btn.disabled = true; btn.textContent = "保存中…"; }
  var body = {
    taskIds: state.ids,
    reqId: state.res.reqId,
    title: title,
    content: buildMarkdown(state.res, title),
    docType: "requirement",
    demandTitle: wantDemand ? demandTitle : null,
    demandDescription: wantDemand ? String(dlg.querySelector("#aiDocDemandDesc").value || "") : null
  };
  API.post("/api/ai/tasks/doc-apply", body).then(function (out) {
    var failed = (out && out.failed) || [];
    close();
    var msg = "已保存文档「" + ((out.doc && out.doc.title) || title) + "」为草稿";
    if (out.demand) {
      msg += "，并创建需求「" + out.demand.title + "」，回填 " + (out.linked || 0) + " 个工作项";
    }
    if (failed.length) {
      toast(msg + "；" + failed.length + " 个工作项未回填：" + (failed[0].reason || ""), "warn");
    } else {
      toastAction(msg, "打开", function () {
        import("../views/requirements.js").then(function (m) { m.openReqDocAndJump(out.doc.id); });
      }, "fs", 9000);
    }
    if (onDone) onDone(out);
  }).catch(function (ex) {
    if (!state) return;
    state.busy = false;
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = "确认保存"; }
    toast(aiErrorText("保存文档失败：" + (ex.message || "网络异常")), "bad");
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
    if (e.target.closest("[data-aidoc-cancel]")) { close(); return; }
    if (e.target.closest("[data-aidoc-save]")) { save(dlg); return; }
  });
  dlg.addEventListener("change", function (e) {
    if (e.target.closest("#aiDocDemand")) syncDemandFields(dlg);
  });
}

function openPreview(ids, res, onDone) {
  state = { ids: ids, res: res, dlg: null, busy: false, onDone: onDone };
  var dlg = ensureDialog();
  state.dlg = dlg;
  bind(dlg);
  document.body.appendChild(dlg);
  render(dlg);
  UI.openModal(dlg, "[data-aidoc-cancel]");
}

export function openDocComposeDialog(ids, onDone) {
  var taskIds = (ids || []).slice();
  if (!taskIds.length) return;
  if (taskIds.length > 20) { toast("单次最多整理 20 个工作项，请减少选择", "warn"); return; }
  if (state) { toast("上一次整理还在预览中，先关闭再重新生成", "warn"); return; }

  var cap = aiCapability("reqdoc.compose");
  if (cap && cap.available === false) {
    toast(cap.unavailableReason || "当前不可用", "warn");
    return;
  }
  if (!cap) loadAiCapabilities().then(function () {
    var c = aiCapability("reqdoc.compose");
    if (c && c.available === false) toast(c.unavailableReason || "当前不可用", "warn");
  });

  var mySeq = ++seq;
  AIProgress.run({
    title: "AI 整理成文档",
    desc: "正在按模块聚章，整理 " + taskIds.length + " 个工作项的预览草稿…",
    hint: "通常需要 10–40 秒，可以随时取消",
    errorText: aiErrorText,
    request: function (signal) {
      return API.postWithSignal("/api/ai/tasks/doc-draft", { taskIds: taskIds }, signal);
    },
    onSuccess: function (res) {
      if (mySeq !== seq || !res) return;
      openPreview(taskIds, res, onDone);
    }
  });
}
