/* core/ai-draft-board.js · AI 草稿确认台
 *
 * 需求拆分、文档拆分、用例生成共用同一块确认台：
 *   - 主要字段就地可改（标题/类型/优先级/处理人/工时/日期/分类/版本/测试负责人/步骤…）；
 *   - 一句话自然语言调整，只回字段补丁，不创建、不写库；
 *   - 批量设置、全选、删除、AI 改动标记与整批撤销；
 *   - 勾选口径仍由各入口自己提交，这里只负责草稿状态与交互。
 *
 * 不在这里做的事：不落库、不直接调 apply 接口、不判断项目权限。
 */

import { API } from "./api.js";
import { aiUsageText } from "./ai-progress.js";
import { esc, toast } from "./ui.js";
import { PRIORITIES, SEVERITY_LABELS, priName, typeName } from "../lib/format.js";

var CASE_TYPES = [
  ["functional", "功能"], ["api", "接口"], ["perf", "性能"],
  ["security", "安全"], ["compat", "兼容"], ["usability", "易用"]
];
var CASE_STAGES = [["", "不限定"], ["smoke", "冒烟"], ["regress", "回归"], ["accept", "验收"], ["system", "系统"]];
var STAGE_LABEL = { "": "不限定", smoke: "冒烟", regress: "回归", accept: "验收", system: "系统" };

var ICO = {
  spark: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2 9.5 6 13.3 7.5 9.5 9 8 12.8 6.5 9 2.7 7.5 6.5 6Z"/><path d="M12.7 2.2v2M11.7 3.2h2"/></svg>',
  chev: '<svg viewBox="0 0 10 6" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m1 1 4 4 4-4"/></svg>',
  check: '<svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 6.2 2.6 2.6L10 3.4"/></svg>'
};

var seq = 0;
/* 草稿较多（如整表导入上百条）时分页渲染，勾选/批量仍作用于全部条目 */
var PAGE_SIZE = 20;
/* 一句话调整单次最多发送的条数：超过时只发勾选项，且总数封顶 */
var NL_MAX_ITEMS = 60;
var NL_ALL_LIMIT = 60;

/**
 * @param {Object} opts
 *  kind: "task" | "case" | "attr"
 *  root: 滚动列表容器（现有弹窗的 .ai-list）
 *  drafts: AI 返回的草稿数组
 *  summary: 消息区文案（可选，调用方已写入）
 *  context: { sourceTitle, sourceLabel, showDemand }
 *  options: { owners, testOwners, categories, versions, demands, modules }
 *  onSelectionChange(selected, total)
 *  onChange(selected, total)  任意状态变化后回调（归因弹窗用它刷新底栏计数）
 */
export function mountDraftBoard(opts) {
  var kind = opts.kind === "case" ? "case" : (opts.kind === "attr" ? "attr" : "task");
  var root = opts.root;
  if (!root) return null;
  var sheet = root.closest(".sheet");
  if (sheet) sheet.classList.add("aib-wide");
  var boardId = "aib" + (++seq);

  var state = {
    kind: kind,
    items: (opts.drafts || []).map(function (d, i) {
      return kind === "case" ? normCase(d, i) : (kind === "attr" ? normAttr(d, i) : normTask(d, i));
    }),
    expanded: Object.create(null),
    applied: null,
    snapshot: null,
    nlText: "",
    batchOpen: false,
    page: 0,
    busy: false
  };
  var options = mergeOptions(opts.options);
  /* 归因空态的外部出口：调用方负责打开新建需求（归因板只出按钮，不写库） */
  var onCreateDemand = kind === "attr" && typeof opts.onCreateDemand === "function" ? opts.onCreateDemand : null;
  var nextIndex = state.items.reduce(function (max, it) {
    return Math.max(max, Number(it.index) || 0);
  }, -1) + 1;
  var destroyed = false;
  var ctrl = null;

  root.addEventListener("click", onClick);
  root.addEventListener("input", onInput);
  root.addEventListener("change", onChange);
  root.addEventListener("keydown", onKeyDown);
  render();

  function normTask(d, i) {
    return {
      key: "t" + (++seq),
      index: d.draftIndex == null ? i : Number(d.draftIndex),
      selected: d.selected !== false,
      isNew: false,
      removed: false,
      title: d.title || "",
      description: d.description || "",
      priority: normPri(d.priority),
      itemType: d.itemType || "task",
      severity: d.severity || "",
      owner: d.owner || "",
      ownerUserId: d.ownerUserId || "",
      estimateDays: d.estimateDays == null ? "" : d.estimateDays,
      startDate: dateVal(d.startDate),
      dueDate: dateVal(d.dueDate),
      categoryId: d.categoryId || "",
      categoryName: d.categoryName || "",
      testOwner: d.testOwner || "",
      testOwnerUserId: d.testOwnerUserId || "",
      demandId: d.demandId || "",
      demandTitle: d.demandTitle || "",
      versionId: d.versionId || "",
      versionName: d.versionName || "",
      dependsOnIndex: d.dependsOnIndex == null ? -1 : Number(d.dependsOnIndex),
      reason: d.reason || "",
      duplicate: !!d.duplicate,
      duplicateOf: d.duplicateOf || "",
      steps: [],
      chg: {}
    };
  }

  function normCase(d, i) {
    return {
      key: "c" + (++seq),
      index: d.draftIndex == null ? i : Number(d.draftIndex),
      sourceRow: d.sourceRow == null ? null : Number(d.sourceRow),
      selected: d.selected !== false,
      isNew: false,
      removed: false,
      title: d.title || "",
      module: d.module || "",
      priority: normPri(d.priority),
      caseType: inList(d.caseType, CASE_TYPES) ? d.caseType : "",
      stage: STAGE_LABEL[d.stage] != null ? String(d.stage) : "",
      precondition: d.precondition || "",
      testData: d.testData || "",
      reason: d.reason || "",
      steps: (d.steps || []).map(function (s) { return step(s); }),
      chg: {}
    };
  }

  /* 关联归因：一条工作项 + 候选需求（带置信度/依据） + 推荐负责人 */
  function normAttr(d, i) {
    var cands = (d.candidates || []).map(function (c) {
      return {
        demandId: c.demandId || "",
        demandNo: c.demandNo || "",
        title: c.title || "",
        projectId: c.projectId || d.projectId || "",
        projectName: c.projectName || d.projectName || "",
        confidence: Number(c.confidence) || 0,
        reason: c.reason || "",
        lowConfidence: !!c.lowConfidence
      };
    }).filter(function (c) { return c.demandId; });
    var top = null;
    cands.some(function (c) { if (!c.lowConfidence) { top = c; return true; } return false; });
    var picked = d.demandId && attrCandidate(cands, d.demandId) ? d.demandId : (top ? top.demandId : "");
    return {
      key: "a" + (++seq),
      index: d.draftIndex == null ? i : Number(d.draftIndex),
      selected: d.selected !== false,
      taskId: d.taskId || "",
      title: d.title || "",
      projectId: d.projectId || "",
      projectName: d.projectName || "",
      candidates: cands,
      demandId: picked,
      owner: d.owner && d.owner.userId ? d.owner : null,
      ownerUserId: "",
      ownerName: "",
      ownerChosen: false,
      chg: {}
    };
  }

  function attrCandidate(cands, id) {
    for (var i = 0; i < (cands || []).length; i++) {
      if (cands[i].demandId === id) return cands[i];
    }
    return null;
  }

  function step(s) {
    return {
      action: (s && s.action) || "",
      expected: (s && s.expected) || "",
      chg: !!(s && s.chg)
    };
  }

  function mergeOptions(raw) {
    var o = raw || {};
    return {
      owners: cloneOptions(o.owners),
      testOwners: cloneOptions(o.testOwners && o.testOwners.length ? o.testOwners : o.owners),
      categories: cloneOptions(o.categories),
      versions: cloneOptions(o.versions),
      demands: cloneOptions(o.demands),
      modules: (o.modules || []).slice()
    };
  }

  function cloneOptions(list) {
    return (list || []).map(function (o) {
      return typeof o === "string" ? { id: o, name: o } : { id: o.id, name: o.name || o.id };
    }).filter(function (o) { return o.id; });
  }

  function setOptions(partial) {
    if (!partial) return;
    if (partial.owners) options.owners = cloneOptions(partial.owners);
    if (partial.testOwners) options.testOwners = cloneOptions(partial.testOwners);
    if (partial.categories) options.categories = cloneOptions(partial.categories);
    if (partial.versions) options.versions = cloneOptions(partial.versions);
    if (partial.demands) options.demands = cloneOptions(partial.demands);
    if (partial.modules) options.modules = partial.modules.slice();
    render();
  }

  function visible() {
    return state.items.filter(function (it) { return !it.removed; });
  }

  function selectedCount() {
    return state.items.filter(function (it) { return !it.removed && it.selected; }).length;
  }

  function pageCount() {
    return Math.max(1, Math.ceil(state.items.length / PAGE_SIZE));
  }

  function render() {
    if (destroyed || !root) return;
    var pages = pageCount();
    if (state.page >= pages) state.page = pages - 1;
    if (state.page < 0) state.page = 0;
    var start = state.page * PAGE_SIZE;
    var slice = state.items.slice(start, start + PAGE_SIZE);
    root.innerHTML = '<div class="aib" data-kind="' + kind + '">'
      + nlHTML() + batchHTML()
      + (state.items.length
        ? pagerHTML() + '<div class="aib-items">' + slice.map(function (it) {
            return kind === "case" ? caseCard(it) : (kind === "attr" ? attrCard(it) : taskCard(it));
          }).join("") + "</div>" + pagerHTML()
        : '<div class="aib-empty">草稿都删掉了，关闭后重新生成即可。</div>')
      + "</div>";
    fitTitles();
    if (typeof opts.onSelectionChange === "function") {
      opts.onSelectionChange(selectedCount(), visible().length);
    }
    if (typeof opts.onChange === "function") {
      opts.onChange(selectedCount(), visible().length);
    }
  }

  function pagerHTML() {
    var total = state.items.length;
    if (total <= PAGE_SIZE) return "";
    var pages = pageCount();
    var p = state.page;
    var from = p * PAGE_SIZE + 1;
    var to = Math.min(total, (p + 1) * PAGE_SIZE);
    return '<div class="aib-pager">'
      + '<span class="aib-page-info">第 ' + from + "–" + to + " 条 / 共 " + total + " 条 · " + (p + 1) + "/" + pages + " 页</span>"
      + '<span class="aib-page-btns">'
      + '<button class="btn ghost xs" type="button" data-act="page-prev"' + (p <= 0 ? " disabled" : "") + ">上一页</button>"
      + '<button class="btn ghost xs" type="button" data-act="page-next"' + (p >= pages - 1 ? " disabled" : "") + ">下一页</button>"
      + "</span></div>";
  }

  function gotoPage(p) {
    var pages = pageCount();
    var next = Math.max(0, Math.min(pages - 1, p));
    if (next === state.page) return;
    state.page = next;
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

  /* ---------- 自然语言调整 ---------- */

  function nlHTML() {
    var chips = chipList().map(function (c) {
      return '<button class="aib-chip" type="button" data-act="chip" data-text="' + esc(c[1]) + '">' + ICO.spark + esc(c[0]) + "</button>";
    }).join("");
    var applied = "";
    if (state.applied) {
      applied = '<div class="aib-applied">'
        + '<span class="aib-ap-ico">' + ICO.spark + "</span>"
        + '<div class="aib-ap-main"><b>已按你的描述调整</b><span>' + esc(state.applied.reply || "")
        + (state.applied.usage ? " · " + esc(state.applied.usage) : "") + "</span></div>"
        + '<button class="aib-link" type="button" data-act="review">查看改动</button>'
        + '<button class="aib-link muted" type="button" data-act="undo">撤销</button>'
        + "</div>";
    }
    var ph = kind === "case"
      ? "用一句话说怎么调整，例如：合并前两条；给第 1 条补异常分支"
      : (kind === "attr"
        ? "用一句话说怎么调整，例如：置信度低的先不关联；第 2 条关联到登录改造"
        : "用一句话说怎么调整，例如：第 2 条再拆细一点；开发类都指给第一位成员");
    var many = visible().length > NL_ALL_LIMIT;
    return '<div class="aib-nl' + (state.busy ? " is-busy" : "") + '">'
      + '<div class="aib-nl-row">'
      +   '<span class="aib-nl-ico">' + ICO.spark + "</span>"
      +   '<textarea class="aib-nl-input" data-role="nl" rows="2" maxlength="500" placeholder="' + esc(ph) + '"'
      +     (state.busy ? " disabled" : "") + ">" + esc(state.nlText) + "</textarea>"
      +   '<button class="btn primary sm" type="button" data-act="adjust"' + (state.busy ? " disabled" : "") + ">"
      +     (state.busy ? "调整中…" : "应用调整") + "</button>"
      + "</div>"
      + '<div class="aib-nl-hint">' + (state.busy
          ? "AI 正在按你的描述改草稿，改完会标出来…"
          : (many
            ? "草稿较多（" + visible().length + " 条）：一句话调整只作用于<b>已勾选</b>的条目（最多 " + NL_MAX_ITEMS + " 条）；整批修改请用「批量设置」。"
            : "只说想改什么，<b>AI 只调整草稿</b>，不会创建或写库；调整后可撤销。")) + "</div>"
      + '<div class="aib-chips">' + chips + "</div>"
      + applied
      + "</div>";
  }

  function chipList() {
    if (kind === "case") {
      return [
        ["合并前两条", "合并前两条"],
        ["全部 P0", "全部改成 P0"],
        ["补异常分支", "给第 1 条补异常分支"],
        ["步骤写具体点", "步骤写具体一点"]
      ];
    }
    if (kind === "attr") {
      return [
        ["按最高置信度关联", "每条都关联到置信度最高的候选需求"],
        ["低置信先跳过", "置信度低于 60% 的保持未关联"],
        ["负责人用推荐值", "负责人全部采用推荐值"],
        ["第 2 条先不关联", "第 2 条保持未关联"]
      ];
    }
    var first = options.owners[0];
    return [
      ["拆细一点", "把第 2 条拆细一点"],
      ["合并重复项", "合并重复项"],
      ["全部 P1", "全部改成 P1"],
      [first ? "负责人给" + first.name : "指定负责人", "全部负责人指给" + (first ? first.name : "第一位成员")],
      ["截止统一 12-20", "截止统一到 12-20"]
    ];
  }

  function applyNl() {
    if (state.busy) return;
    var text = String(state.nlText || "").trim();
    if (!text) {
      toast("先写一句想怎么调整", "warn");
      focusNl();
      return;
    }
    var vis = visible();
    if (!vis.length) {
      toast("没有可调整的草稿", "warn");
      return;
    }
    var many = vis.length > NL_ALL_LIMIT;
    var targets = many ? vis.filter(function (it) { return it.selected; }) : vis;
    if (many && !targets.length) {
      toast("草稿超过 " + NL_ALL_LIMIT + " 条，先勾选要调整的条目再让 AI 调整", "warn");
      return;
    }
    if (targets.length > NL_MAX_ITEMS) {
      toast("一次最多调整 " + NL_MAX_ITEMS + " 条，当前 " + targets.length + " 条，请减少勾选后分批调整", "warn");
      return;
    }
    state.busy = true;
    render();
    ctrl = new AbortController();
    API.postWithSignal("/api/ai/drafts/adjust", {
      kind: kind,
      text: text,
      sourceTitle: (opts.context && opts.context.sourceTitle) || "",
      items: targets.map(toAdjustItem),
      options: serializeOptions()
    }, ctrl.signal).then(function (d) {
      if (destroyed) return;
      state.busy = false;
      if (!applyPatches(d)) {
        render();
        toast("AI 没给出可用的调整，换个说法再试", "warn");
        return;
      }
      state.nlText = "";
      render();
      toast(many ? "已按你的描述调整选中的 " + targets.length + " 条" : "已按你的描述调整", "fs");
    }).catch(function (ex) {
      if (destroyed) return;
      if (ex && ex.name === "AbortError") return;
      state.busy = false;
      render();
      toast((ex && ex.message) || "调整失败，请稍后再试", "bad");
    });
  }

  function toAdjustItem(it) {
    if (kind === "case") {
      return {
        index: it.index,
        title: it.title,
        module: it.module,
        priority: it.priority,
        caseType: it.caseType,
        stage: it.stage,
        precondition: it.precondition,
        testData: it.testData,
        steps: it.steps.map(function (s) { return { action: s.action, expected: s.expected }; })
      };
    }
    if (kind === "attr") {
      return {
        index: it.index,
        title: it.title,
        projectName: it.projectName,
        demandId: it.demandId,
        demandTitle: (attrCandidate(it.candidates, it.demandId) || {}).title || "",
        ownerUserId: it.ownerUserId,
        owner: it.ownerName,
        candidates: it.candidates.map(function (c) {
          return { id: c.demandId, name: c.title };
        })
      };
    }
    return {
      index: it.index,
      title: it.title,
      description: it.description,
      itemType: it.itemType,
      priority: it.priority,
      owner: ownerName(it),
      ownerUserId: it.ownerUserId,
      estimateDays: it.estimateDays === "" ? null : Number(it.estimateDays),
      startDate: it.startDate,
      dueDate: it.dueDate,
      categoryId: it.categoryId,
      categoryName: catName(it),
      testOwner: testOwnerName(it),
      testOwnerUserId: it.testOwnerUserId,
      demandId: opts.context && opts.context.showDemand ? it.demandId : "",
      demandTitle: demandName(it),
      versionId: it.versionId,
      versionName: versionName(it),
      severity: it.itemType === "bug" ? it.severity : "",
      dependsOnIndex: it.dependsOnIndex
    };
  }

  function serializeOptions() {
    function plain(list) { return list.map(function (o) { return { id: o.id, name: o.name }; }); }
    if (kind === "attr") {
      return { owners: plain(attrOwnerList()), demands: plain(attrDemandList()) };
    }
    return {
      owners: plain(options.owners),
      testOwners: plain(options.testOwners),
      categories: plain(options.categories),
      versions: plain(options.versions),
      demands: plain(options.demands),
      modules: options.modules.slice(0, 100)
    };
  }

  function applyPatches(d) {
    var changes = (d && d.changes) || [];
    if (!changes.length) return false;
    var before = JSON.parse(JSON.stringify(state.items));
    var touched = false;
    changes.forEach(function (ch) {
      if (kind === "attr") {
        if (ch.add || ch.remove) return;
        var aItem = findItem(ch.index);
        if (!aItem) return;
        var af = ch.fields || {};
        if (Object.prototype.hasOwnProperty.call(af, "demandId")) {
          var did = String(af.demandId == null ? "" : af.demandId);
          var hit = did ? attrCandidate(aItem.candidates, did) : null;
          if (!did || hit) {
            aItem.demandId = hit ? hit.demandId : "";
            aItem.chg.demandId = true;
            touched = true;
          }
        }
        if (Object.prototype.hasOwnProperty.call(af, "ownerUserId")) {
          var oid = String(af.ownerUserId == null ? "" : af.ownerUserId);
          assignAttrOwner(aItem, oid, af.owner || "");
          aItem.chg.ownerUserId = true;
          touched = true;
        }
        return;
      }
      if (ch.add) {
        var it = kind === "case" ? patchCase(ch.add) : patchTask(ch.add);
        if (!it) return;
        it.index = nextIndex++;
        it.key = (kind === "case" ? "nc" : "nt") + nextIndex;
        it.isNew = true;
        it.selected = true;
        markAll(it);
        state.items.push(it);
        touched = true;
        return;
      }
      var item = findItem(ch.index);
      if (!item) return;
      if (ch.remove) {
        item.removed = true;
        item.selected = false;
        item.removedBy = "ai";
        touched = true;
        return;
      }
      var f = ch.fields || {};
      Object.keys(f).forEach(function (k) {
        if (k === "steps") {
          item.steps = (f.steps || []).map(function (s) { return step(s); });
          item.steps.forEach(function (s) { s.chg = true; });
          item.chg.steps = true;
          touched = true;
          return;
        }
        item[k] = f[k];
        item.chg[k] = true;
        touched = true;
      });
    });
    if (!touched) return false;
    state.snapshot = before;
    state.applied = { reply: d.reply || "已调整", usage: aiUsageText(d.usage) || "" };
    state.batchOpen = false;
    return true;
  }

  function patchTask(f) {
    if (!f.title) return null;
    var it = normTask({
      title: f.title,
      description: f.description || "",
      itemType: f.itemType || "task",
      priority: f.priority || "P2",
      owner: f.owner || "",
      ownerUserId: f.ownerUserId || "",
      estimateDays: f.estimateDays == null ? "" : f.estimateDays,
      startDate: f.startDate || "",
      dueDate: f.dueDate || "",
      categoryId: f.categoryId || "",
      categoryName: f.categoryName || "",
      testOwner: f.testOwner || "",
      testOwnerUserId: f.testOwnerUserId || "",
      demandId: f.demandId || "",
      demandTitle: f.demandTitle || "",
      versionId: f.versionId || "",
      versionName: f.versionName || "",
      severity: f.severity || "",
      dependsOnIndex: f.dependsOnIndex == null ? -1 : f.dependsOnIndex,
      reason: "AI 按你的描述补充"
    }, nextIndex);
    it.duplicate = false;
    return it;
  }

  function patchCase(f) {
    if (!f.title) return null;
    var it = normCase({
      title: f.title,
      module: f.module || "",
      priority: f.priority || "P2",
      caseType: f.caseType || "",
      stage: f.stage == null ? "" : f.stage,
      precondition: f.precondition || "",
      testData: f.testData || "",
      steps: f.steps || [],
      reason: "AI 按你的描述补充"
    }, nextIndex);
    return it;
  }

  function markAll(it) {
    Object.keys(it).forEach(function (k) {
      if (k === "chg" || k === "steps" || k === "key" || k === "index" || k === "selected"
        || k === "isNew" || k === "removed" || k === "removedBy" || k === "sourceRow" || k === "reason") return;
      it.chg[k] = true;
    });
    if (it.steps && it.steps.length) {
      it.chg.steps = true;
      it.steps.forEach(function (s) { s.chg = true; });
    }
  }

  function findItem(index) {
    if (index == null) return null;
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].index === Number(index) && !state.items[i].removed) return state.items[i];
    }
    return null;
  }

  function undo() {
    if (!state.snapshot) return;
    state.items = state.snapshot;
    state.snapshot = null;
    state.applied = null;
    render();
    toast("已撤销这次调整");
  }

  function review() {
    var hit = null;
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      if (it.isNew || (it.chg && Object.keys(it.chg).length)) { hit = it; break; }
    }
    if (!hit) return;
    var idx = state.items.indexOf(hit);
    var page = Math.max(0, Math.floor(idx / PAGE_SIZE));
    if (state.page !== page) {
      state.page = page;
      render();
    }
    var el = root.querySelector('[data-key="' + hit.key + '"]');
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("is-flash");
    setTimeout(function () { el.classList.remove("is-flash"); }, 1400);
  }

  function focusNl(prefix) {
    var ta = root.querySelector('[data-role="nl"]');
    if (!ta) return;
    if (prefix) {
      state.nlText = prefix;
      ta.value = prefix;
    }
    var top = root.querySelector(".aib-nl");
    if (top) top.scrollIntoView({ block: "nearest", behavior: "smooth" });
    ta.focus();
    try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* noop */ }
  }

  /* ---------- 批量 ---------- */

  function batchHTML() {
    var sel = selectedCount();
    var all = sel === visible().length && visible().length > 0;
    var pop = "";
    if (state.batchOpen) {
      var rows;
      if (kind === "attr") {
        rows = '<label class="aib-bp-row"><span>关联需求</span><select data-bp="demandId"><option value="">不改</option>'
            + batchIdOptions(attrDemandList()) + "</select></label>"
          + '<label class="aib-bp-row"><span>负责人</span><select data-bp="ownerUserId">'
            + idOptions(attrOwnerList(), "", "", "不改", true) + "</select></label>";
      } else if (kind === "case") {
        rows = '<label class="aib-bp-row"><span>优先级</span><select data-bp="priority"><option value="">不改</option>' + priOptions("") + "</select></label>"
          + '<label class="aib-bp-row"><span>用例类型</span><select data-bp="caseType"><option value="">不改</option>' + plainOptions(CASE_TYPES, "", "") + "</select></label>"
          + '<label class="aib-bp-row"><span>分类</span><input data-bp="module" list="' + boardId + 'Mods" placeholder="例如 登录认证"></label>'
          + '<label class="aib-bp-row"><span>阶段</span><select data-bp="stage"><option value="">不改</option>' + plainOptions(CASE_STAGES, "", "") + "</select></label>";
      } else {
        rows = '<label class="aib-bp-row"><span>优先级</span><select data-bp="priority"><option value="">不改</option>' + priOptions("") + "</select></label>"
          + '<label class="aib-bp-row"><span>处理人</span><select data-bp="ownerUserId">' + idOptions(options.owners, "", "", "不改", true) + "</select></label>"
          + '<label class="aib-bp-row"><span>截止</span><input data-bp="dueDate" type="date"></label>'
          + '<label class="aib-bp-row"><span>分类</span><select data-bp="categoryId"><option value="">不改</option>' + catOptions("") + "</select></label>";
      }
      pop = '<div class="aib-batch-pop" role="dialog" aria-label="批量设置">'
        + '<div class="aib-bp-head">批量设置 <span>' + sel + " 条</span></div>"
        + rows
        + '<div class="aib-bp-foot"><button class="btn ghost sm" type="button" data-act="batch-close">取消</button>'
        + '<button class="btn primary sm" type="button" data-act="batch-apply">应用到 ' + sel + " 条</button></div>"
        + "</div>";
    }
    return '<div class="aib-batch">'
      + '<label class="aib-all"><input type="checkbox" data-act="select-all"' + (all ? " checked" : "") + "> 全选</label>"
      + '<span class="aib-count">已选 <b>' + sel + "</b> / " + visible().length + "</span>"
      + '<span class="aib-sep"></span>'
      + '<button class="btn ghost xs" type="button" data-act="batch-open">批量设置 ' + ICO.chev + "</button>"
      + (kind === "attr" ? "" : '<button class="btn ghost xs" type="button" data-act="remove-selected">删除</button>')
      + '<span class="aib-btip">' + (state.applied ? "AI 已调整 · 可逐条核对"
          : (kind === "attr" ? "确认后才会写入工作项" : "创建前会再校验权限与重名")) + "</span>"
      + pop
      + "</div>"
      + '<datalist id="' + boardId + 'Mods">' + options.modules.map(function (m) {
        return '<option value="' + esc(m) + '"></option>';
      }).join("") + "</datalist>";
  }

  function batchApply() {
    var pop = root.querySelector(".aib-batch-pop");
    if (!pop) return;
    var vals = {};
    pop.querySelectorAll("[data-bp]").forEach(function (el) {
      if (el.value) vals[el.dataset.bp] = el.value;
    });
    if (!Object.keys(vals).length) {
      toast("先选择要批量改成什么", "warn");
      return;
    }
    if (kind === "attr") {
      var hit = 0, miss = 0;
      state.items.forEach(function (it) {
        if (it.removed || !it.selected) return;
        var changed = false;
        if (vals.demandId) {
          var c = attrCandidate(it.candidates, vals.demandId);
          if (c) {
            it.demandId = c.demandId;
            it.chg.demandId = true;
            changed = true;
          } else {
            /* 候选按项目给出：跨项目的工作项不能关联到别的项目的需求 */
            miss++;
          }
        }
        if (vals.ownerUserId) {
          assignAttrOwner(it, vals.ownerUserId, "");
          it.chg.ownerUserId = true;
          changed = true;
        }
        if (changed) hit++;
      });
      state.batchOpen = false;
      render();
      if (hit) toast("已应用到 " + hit + " 项" + (miss ? "，" + miss + " 项不在该需求所属项目，未改" : ""));
      else toast(miss ? "所选工作项都不在该需求所属项目" : "没有可应用的项", "warn");
      return;
    }
    var n = 0;
    state.items.forEach(function (it) {
      if (it.removed || !it.selected) return;
      Object.keys(vals).forEach(function (k) {
        it[k] = vals[k];
        it.chg[k] = true;
        if (k === "ownerUserId") {
          var o = findOption(options.owners, vals[k]);
          it.owner = o ? o.name : "";
        }
        if (k === "categoryId") {
          var c = findOption(options.categories, vals[k]);
          it.categoryName = c ? c.name : "";
        }
      });
      n++;
    });
    state.batchOpen = false;
    render();
    toast("已应用到 " + n + " 条草稿");
  }

  function removeSelected() {
    var n = 0;
    state.items.forEach(function (it) {
      if (it.removed || !it.selected) return;
      it.removed = true;
      it.removedBy = "user";
      it.selected = false;
      n++;
    });
    if (!n) {
      toast("先勾选要删除的草稿", "warn");
      return;
    }
    render();
    toast("已删除 " + n + " 条草稿，撤销 AI 调整不会恢复手动删除");
  }

  /* ---------- 关联归因卡片 ---------- */

  function attrCard(it) {
    var chg = it.chg || {};
    var cands = it.candidates || [];
    var rows = "";
    if (!cands.length) {
      rows = '<p class="gov-cand-none">同项目没有在办需求可比对；可能要先建需求，或补全工作项标题。'
        + (onCreateDemand ? '<button class="btn ghost xs" type="button" style="margin-left:8px" data-act="create-demand">新建需求</button>' : "")
        + "</p>";
    } else {
      rows = '<label class="gov-cand is-skip">'
        + '<input type="radio" name="ga-' + it.key + '" data-attr-demand value=""' + (it.demandId ? "" : " checked") + ">"
        + '<span class="gov-cand-main"><span class="gov-cand-t">保持未关联 / 稍后处理</span></span></label>';
      cands.forEach(function (c) {
        var on = it.demandId === c.demandId;
        rows += '<label class="gov-cand' + (c.lowConfidence ? " low" : "") + (on && chg.demandId ? " is-chg" : "") + '">'
          + '<input type="radio" name="ga-' + it.key + '" data-attr-demand data-demand="' + esc(c.demandId) + '"'
          + ' value="' + esc(c.demandId) + '"' + (on ? " checked" : "") + ">"
          + '<span class="gov-cand-main"><span class="gov-cand-t">'
          + (c.demandNo ? '<i class="gov-no">' + esc(c.demandNo) + "</i> " : "") + esc(c.title) + "</span>"
          + '<span class="gov-cand-r">' + esc(c.reason || "") + "</span></span>"
          + '<span class="gov-conf' + (c.lowConfidence ? " low" : "") + '" title="'
          + (c.lowConfidence ? "低置信度，默认不勾选" : "置信度") + '">' + confPct(c.confidence) + "</span></label>";
      });
    }
    var owner = "";
    if (it.owner && it.owner.userId) {
      var sameSug = it.ownerChosen && it.ownerUserId === it.owner.userId;
      var showName = it.ownerChosen ? (it.ownerName || it.owner.name || "") : (it.owner.name || "");
      owner = '<label class="gov-owner' + (chg.ownerUserId ? " is-chg" : "") + '">'
        + '<input type="checkbox" data-attr-owner' + (it.ownerChosen ? " checked" : "") + ">"
        + "<span>同时把负责人改为 <b>" + esc(showName) + "</b>"
        + (sameSug ? "（推荐）" : "") + "</span>"
        + '<span class="gov-conf' + (it.owner.confidence < 0.6 ? " low" : "") + '">' + confPct(it.owner.confidence) + "</span>"
        + '<span class="gov-owner-r">' + esc(it.owner.reason || "") + "</span></label>";
    } else if (it.ownerChosen && it.ownerUserId) {
      owner = '<label class="gov-owner' + (chg.ownerUserId ? " is-chg" : "") + '">'
        + '<input type="checkbox" data-attr-owner checked>'
        + "<span>负责人改为 <b>" + esc(it.ownerName || it.ownerUserId) + "</b></span></label>";
    }
    return '<div class="aib-item is-attr' + (it.selected ? " on" : "") + (hasChg(it) ? " has-chg" : "") + '" data-key="' + it.key + '">'
      + '<input type="checkbox" data-pick="' + it.key + '"' + (it.selected ? " checked" : "") + ' aria-label="选择工作项">'
      + '<div class="aib-main">'
      +   '<div class="gov-attr-head"><b>' + esc(it.title) + "</b>"
      +     '<span class="aib-attr-side">'
      +       (it.projectName ? '<span class="gov-attr-proj">' + esc(it.projectName) + "</span>" : "")
      +       (hasChg(it) ? '<span class="aib-tag chg" title="AI 或批量调整过这条">已调整</span>' : "")
      +       '<button class="aib-mini aib-one" type="button" data-act="one" title="只调整这条">' + ICO.spark + "</button>"
      +     "</span></div>"
      +   '<div class="gov-cands">' + rows + "</div>" + owner
      + "</div></div>";
  }

  function confPct(v) {
    var n = Number(v);
    if (!isFinite(n)) return "—";
    return Math.round(n * 100) + "%";
  }

  function attrDemandList() {
    var seen = Object.create(null);
    var out = [];
    var projIds = Object.create(null);
    state.items.forEach(function (it) { if (!it.removed) projIds[it.projectId || ""] = 1; });
    var multi = Object.keys(projIds).length > 1;
    state.items.forEach(function (it) {
      if (it.removed) return;
      (it.candidates || []).forEach(function (c) {
        if (seen[c.demandId]) return;
        seen[c.demandId] = 1;
        var name = (multi && c.projectName ? c.projectName + " / " : "")
          + (c.demandNo ? c.demandNo + " " : "") + c.title;
        out.push({ id: c.demandId, name: name });
      });
    });
    return out;
  }

  function attrOwnerList() {
    var seen = Object.create(null);
    var out = [];
    state.items.forEach(function (it) {
      if (it.removed || !it.owner || !it.owner.userId) return;
      if (seen[it.owner.userId]) return;
      seen[it.owner.userId] = 1;
      /* 建议负责人补上公司 / 岗位，和统一人员选择同一口径展示 */
      var full = findOption(options.owners, it.owner.userId);
      out.push({ id: it.owner.userId, name: it.owner.name || it.owner.userId,
        company: full && full.company, role: full && full.role });
    });
    return out;
  }

  function assignAttrOwner(it, userId, name) {
    if (!userId) {
      it.ownerUserId = "";
      it.ownerName = "";
      it.ownerChosen = false;
      return;
    }
    var sug = it.owner && it.owner.userId === userId ? it.owner : null;
    var opt = sug ? null : findOption(attrOwnerList(), userId);
    it.ownerUserId = userId;
    it.ownerName = sug ? (sug.name || name || "") : (name || (opt ? opt.name : userId));
    it.ownerChosen = true;
  }

  /* ---------- 工作项卡片 ---------- */

  function taskCard(it) {
    if (it.removed) return removedCard(it);
    var on = it.selected;
    var chg = it.chg || {};
    var open = !!state.expanded[it.key];
    return '<div class="aib-item' + (on ? " on" : "") + (it.itemType === "bug" ? " is-bug" : "") + (hasChg(it) ? " has-chg" : "") + '" data-key="' + it.key + '">'
      + '<input type="checkbox" data-pick="' + it.key + '"' + (on ? " checked" : "") + ' aria-label="选择工作项">'
      + '<div class="aib-main">'
      +   '<div class="aib-title-row">'
      +     '<textarea class="aib-title" rows="1" maxlength="60" data-k="title" aria-label="工作项标题" title="可直接修改标题">' + esc(it.title) + "</textarea>"
      +     (it.isNew ? '<span class="aib-tag new">新拆出</span>' : "")
      +     (it.duplicate ? '<span class="aib-tag dup" title="' + esc(it.duplicateOf) + '">已有同名</span>' : "")
      +     (it.demandTitle ? '<span class="aib-tag src" title="来源需求：' + esc(it.demandTitle) + '">' + esc(cut(it.demandTitle, 12)) + "</span>" : "")
      +     (hasChg(it) && !it.isNew ? '<span class="aib-tag chg" title="AI 刚调整过这条">已调整</span>' : "")
      +   "</div>"
      +   (it.description ? '<div class="aib-desc">' + esc(cut(it.description, 160)) + "</div>" : "")
      +   '<div class="aib-meta">'
      +     '<select class="aib-mini" data-k="itemType" aria-label="类型" title="类型">' + typeOptions(it.itemType) + "</select>"
      +     '<select class="aib-mini pri ' + String(it.priority).toLowerCase() + (chg.priority ? " is-chg" : "") + '" data-k="priority" aria-label="优先级" title="优先级">' + priOptions(it.priority) + "</select>"
      +     '<select class="aib-mini aib-owner' + (chg.ownerUserId ? " is-chg" : "") + '" data-k="ownerUserId" aria-label="处理人" title="处理人">' + ownerOptions(it.ownerUserId, it.owner) + "</select>"
      +     '<span class="aib-num' + (chg.estimateDays ? " is-chg" : "") + '" title="预计工时（天）"><input type="number" min="0" max="21" step="0.5" data-k="estimateDays" value="' + esc(it.estimateDays) + '" aria-label="预计工时"><em>天</em></span>'
      +     '<span class="aib-range' + ((chg.startDate || chg.dueDate) ? " is-chg" : "") + '">'
      +       '<input class="aib-date' + (chg.startDate ? " is-chg" : "") + '" type="date" data-k="startDate" value="' + esc(it.startDate) + '" aria-label="计划开始" title="计划开始">'
      +       '<i>→</i>'
      +       '<input class="aib-date' + (chg.dueDate ? " is-chg" : "") + '" type="date" data-k="dueDate" value="' + esc(it.dueDate) + '" aria-label="截止日期" title="截止日期">'
      +     "</span>"
      +     '<button class="aib-mini aib-more' + (open ? " open" : "") + '" type="button" data-act="toggle">' + (open ? "收起" : "更多字段") + ICO.chev + "</button>"
      +     '<button class="aib-mini aib-one" type="button" data-act="one" title="只调整这条">' + ICO.spark + "</button>"
      +   "</div>"
      +   (open ? taskDetail(it) : "")
      + "</div>"
      + "</div>";
  }

  function taskDetail(it) {
    var chg = it.chg || {};
    return '<div class="aib-detail">'
      + (it.reason ? '<div class="aib-basis">' + ICO.spark + "<span>AI 依据</span><q>" + esc(cut(it.reason, 120)) + "</q>"
          + (it.duplicate ? '<span class="aib-warn">· ' + esc(it.duplicateOf) + "</span>" : "") + "</div>" : "")
      + '<label class="aib-fld wide"><span>描述 <em>会随工作项一起创建，可改</em></span>'
      +   '<textarea data-k="description" maxlength="1000" rows="3">' + esc(it.description) + "</textarea></label>"
      + '<div class="aib-grid">'
      +   '<label class="aib-fld"><span>分类</span><select data-k="categoryId" class="' + (chg.categoryId ? "is-chg" : "") + '">' + catOptions(it.categoryId, catName(it)) + "</select></label>"
      +   '<label class="aib-fld"><span>目标版本</span><select data-k="versionId" class="' + (chg.versionId ? "is-chg" : "") + '">' + versionOptions(it.versionId, versionName(it)) + "</select></label>"
      +   (opts.context && opts.context.showDemand
          ? '<label class="aib-fld"><span>关联需求</span><select data-k="demandId" class="' + (chg.demandId ? "is-chg" : "") + '">' + demandOptions(it.demandId, demandName(it)) + "</select></label>"
          : "")
      +   '<label class="aib-fld"><span>测试负责人 <em>选填</em></span><select data-k="testOwnerUserId" class="' + (chg.testOwnerUserId ? "is-chg" : "") + '">' + testOwnerOptions(it.testOwnerUserId, testOwnerName(it)) + "</select></label>"
      +   (it.itemType === "bug"
          ? '<label class="aib-fld"><span>严重度 <em>仅缺陷需要</em></span><select data-k="severity" class="' + (chg.severity ? "is-chg" : "") + '">' + severityOptions(it.severity) + "</select></label>"
          : "")
      +   '<label class="aib-fld"><span>依赖</span><select data-k="dependsOnIndex" class="' + (chg.dependsOnIndex ? "is-chg" : "") + '">' + depOptions(it) + "</select></label>"
      + "</div>"
      + "</div>";
  }

  /* ---------- 用例卡片 ---------- */

  function caseCard(it) {
    if (it.removed) return removedCard(it);
    var on = it.selected;
    var chg = it.chg || {};
    var open = !!state.expanded[it.key];
    var steps = it.steps || [];
    return '<div class="aib-item' + (on ? " on" : "") + (hasChg(it) ? " has-chg" : "") + '" data-key="' + it.key + '">'
      + '<input type="checkbox" data-pick="' + it.key + '"' + (on ? " checked" : "") + ' aria-label="选择用例">'
      + '<div class="aib-main">'
      +   '<div class="aib-title-row">'
      +     '<textarea class="aib-title" rows="1" maxlength="100" data-k="title" aria-label="用例标题" title="可直接修改标题">' + esc(it.title) + "</textarea>"
      +     (it.sourceRow ? '<span class="aib-tag src" title="来自表格第 ' + it.sourceRow + ' 行">第 ' + it.sourceRow + " 行</span>" : "")
      +     (it.isNew ? '<span class="aib-tag new">新生成</span>' : "")
      +     (hasChg(it) && !it.isNew ? '<span class="aib-tag chg" title="AI 刚调整过这条">已调整</span>' : "")
      +   "</div>"
      +   '<div class="aib-desc"><b>前置：</b>' + esc(cut(it.precondition || "无", 120)) + "</div>"
      +   '<div class="aib-meta">'
      +     '<select class="aib-mini pri ' + String(it.priority).toLowerCase() + (chg.priority ? " is-chg" : "") + '" data-k="priority" aria-label="优先级">' + priOptions(it.priority) + "</select>"
      +     '<input class="aib-mini aib-module' + (chg.module ? " is-chg" : "") + '" data-k="module" list="' + boardId + 'Mods" value="' + esc(it.module) + '" placeholder="分类" aria-label="分类">'
      +     '<select class="aib-mini' + (chg.caseType ? " is-chg" : "") + '" data-k="caseType" aria-label="用例类型">' + caseTypeOptions(it.caseType) + "</select>"
      +     '<select class="aib-mini' + (chg.stage ? " is-chg" : "") + '" data-k="stage" aria-label="适用阶段">' + plainOptions(CASE_STAGES, it.stage, "") + "</select>"
      +     '<span class="aib-mini aib-stepcount">' + steps.length + " 步</span>"
      +     '<button class="aib-mini aib-more' + (open ? " open" : "") + '" type="button" data-act="toggle">' + (open ? "收起" : "编辑步骤") + ICO.chev + "</button>"
      +     '<button class="aib-mini aib-one" type="button" data-act="one" title="只调整这条">' + ICO.spark + "</button>"
      +   "</div>"
      +   (open ? caseDetail(it) : "")
      + "</div>"
      + "</div>";
  }

  function caseDetail(it) {
    var steps = it.steps || [];
    var rows = steps.map(function (s, i) {
      return '<div class="aib-step' + (s.chg || (it.chg && it.chg.steps) ? " is-chg" : "") + '">'
        + "<i>" + (i + 1) + "</i>"
        + '<input data-step="action" data-si="' + i + '" value="' + esc(s.action) + '" aria-label="操作步骤">'
        + '<input class="exp" data-step="expected" data-si="' + i + '" value="' + esc(s.expected) + '" placeholder="预期结果" aria-label="预期结果">'
        + '<button class="aib-step-rm" type="button" data-act="rm-step" data-si="' + i + '" title="删除这一步">×</button>'
        + "</div>";
    }).join("");
    return '<div class="aib-detail">'
      + (it.reason ? '<div class="aib-basis">' + ICO.spark + "<span>AI 依据</span><q>" + esc(cut(it.reason, 120)) + "</q></div>" : "")
      + '<label class="aib-fld wide"><span>前置条件</span><textarea data-k="precondition" maxlength="1000" rows="2">' + esc(it.precondition) + "</textarea></label>"
      + '<label class="aib-fld wide"><span>测试数据</span><input data-k="testData" maxlength="1000" value="' + esc(it.testData) + '" placeholder="账号、手机号、租户等"></label>'
      + '<div class="aib-steps">'
      +   '<div class="aib-steps-head"><b>执行步骤</b><span>' + steps.length + " 步</span>"
      +     '<button class="btn xs" type="button" data-act="add-step">+ 添加步骤</button></div>'
      +   (rows || '<div class="aib-step-empty">还没有步骤，点「添加步骤」补一条。</div>')
      + "</div>"
      + "</div>";
  }

  function removedCard(it) {
    return '<div class="aib-item is-removed" data-key="' + it.key + '">'
      + '<span class="aib-removed-mark"></span>'
      + '<div class="aib-main">'
      +   '<div class="aib-title-row"><span class="aib-removed-title">' + esc(it.title || "未命名草稿") + "</span>"
      +     '<span class="aib-tag del">' + (it.removedBy === "ai" ? "AI 建议删除" : "已删除") + "</span>"
      +     '<button class="aib-link" type="button" data-act="restore">恢复</button></div>'
      +   '<div class="aib-desc">不创建的草稿，不影响其它条目。</div>'
      + "</div>"
      + "</div>";
  }

  /* ---------- 选项 ---------- */

  function typeOptions(cur) {
    return ["task", "story", "bug"].map(function (v) {
      return '<option value="' + v + '"' + (v === cur ? " selected" : "") + ">" + esc(typeName(v)) + "</option>";
    }).join("");
  }

  function priOptions(cur) {
    return PRIORITIES.map(function (p) {
      return '<option value="' + p + '"' + (p === cur ? " selected" : "") + ">" + p + " · " + esc(priName(p)) + "</option>";
    }).join("");
  }

  function ownerOptions(cur, curName) {
    return idOptions(options.owners, cur, curName, "未指派", true);
  }

  function testOwnerOptions(cur, curName) {
    return idOptions(options.testOwners, cur, curName, "暂不指定");
  }

  function catOptions(cur, curName) {
    return idOptions(options.categories, cur, curName, "不分类");
  }

  function versionOptions(cur, curName) {
    return idOptions(options.versions, cur, curName, "不加入版本");
  }

  function demandOptions(cur, curName) {
    return idOptions(options.demands, cur, curName, "不关联需求");
  }

  function batchIdOptions(list) {
    return (list || []).map(function (o) {
      return '<option value="' + esc(o.id) + '">' + esc(o.name) + "</option>";
    }).join("");
  }

  function idOptions(list, cur, curName, head, withOrg) {
    var out = '<option value="">' + esc(head) + "</option>";
    var found = !cur;
    (list || []).forEach(function (o) {
      if (String(o.id) === String(cur)) found = true;
      var label = withOrg ? [o.name, o.company, o.role].filter(Boolean).join(" · ") : o.name;
      out += '<option value="' + esc(o.id) + '"' + (String(o.id) === String(cur) ? " selected" : "") + ">" + esc(label) + "</option>";
    });
    if (!found) {
      out += '<option value="' + esc(cur) + '" selected>' + esc(curName || cur) + "</option>";
    }
    return out;
  }

  function plainOptions(pairs, cur, head) {
    var out = head ? '<option value="">' + esc(head) + "</option>" : "";
    return out + pairs.map(function (p) {
      var v = Array.isArray(p) ? p[0] : p;
      var label = Array.isArray(p) ? p[1] : p;
      return '<option value="' + esc(v) + '"' + (v === cur ? " selected" : "") + ">" + esc(label) + "</option>";
    }).join("");
  }

  function caseTypeOptions(cur) {
    return CASE_TYPES.map(function (p) {
      return '<option value="' + p[0] + '"' + (p[0] === cur ? " selected" : "") + ">" + esc(p[1]) + "</option>";
    }).join("");
  }

  function severityOptions(cur) {
    return ["major", "critical", "blocker", "minor"].map(function (v) {
      return '<option value="' + v + '"' + (v === (cur || "major") ? " selected" : "") + ">" + esc(SEVERITY_LABELS[v] || v) + "</option>";
    }).join("");
  }

  function depOptions(it) {
    var out = '<option value="-1"' + (Number(it.dependsOnIndex) < 0 ? " selected" : "") + ">不依赖</option>";
    state.items.forEach(function (x) {
      if (x.removed || x.key === it.key) return;
      out += '<option value="' + x.index + '"' + (Number(x.index) === Number(it.dependsOnIndex) ? " selected" : "") + ">第 "
        + (state.items.indexOf(x) + 1) + " 条 · " + esc(cut(x.title, 16)) + "</option>";
    });
    return out;
  }

  function findOption(list, id) {
    for (var i = 0; i < (list || []).length; i++) {
      if (String(list[i].id) === String(id)) return list[i];
    }
    return null;
  }

  function ownerName(it) {
    var o = findOption(options.owners, it.ownerUserId);
    return o ? o.name : (it.owner || "");
  }

  function testOwnerName(it) {
    var o = findOption(options.testOwners, it.testOwnerUserId);
    return o ? o.name : (it.testOwner || "");
  }

  function catName(it) {
    var o = findOption(options.categories, it.categoryId);
    return o ? o.name : (it.categoryName || "");
  }

  function versionName(it) {
    var o = findOption(options.versions, it.versionId);
    return o ? o.name : (it.versionName || "");
  }

  function demandName(it) {
    var o = findOption(options.demands, it.demandId);
    return o ? o.name : (it.demandTitle || "");
  }

  /* ---------- 事件 ---------- */

  function itemOf(el) {
    var card = el.closest ? el.closest("[data-key]") : null;
    if (!card) return null;
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].key === card.dataset.key) return state.items[i];
    }
    return null;
  }

  function onClick(e) {
    var btn = e.target.closest("[data-act]");
    if (!btn) return;
    var act = btn.dataset.act;
    var it = itemOf(btn);
    if (act === "toggle" && it) {
      state.expanded[it.key] = !state.expanded[it.key];
      render();
      return;
    }
    if (act === "one" && it) {
      var n = state.items.indexOf(it) + 1;
      focusNl("只调整第 " + n + " 条：");
      return;
    }
    if (act === "chip") {
      state.nlText = btn.dataset.text || "";
      var ta = root.querySelector('[data-role="nl"]');
      if (ta) ta.value = state.nlText;
      focusNl();
      return;
    }
    if (act === "adjust") { applyNl(); return; }
    if (act === "page-prev") { gotoPage(state.page - 1); return; }
    if (act === "page-next") { gotoPage(state.page + 1); return; }
    if (act === "undo") { undo(); return; }
    if (act === "review") { review(); return; }
    if (act === "batch-open") { state.batchOpen = !state.batchOpen; render(); return; }
    if (act === "batch-close") { state.batchOpen = false; render(); return; }
    if (act === "batch-apply") { batchApply(); return; }
    if (act === "remove-selected") { removeSelected(); return; }
    if (act === "restore" && it) {
      it.removed = false;
      it.removedBy = "";
      render();
      return;
    }
    if (act === "add-step" && it) {
      it.steps.push(step({ action: "", expected: "" }));
      render();
      return;
    }
    if (act === "rm-step" && it) {
      it.steps.splice(Number(btn.dataset.si), 1);
      render();
    }
    if (act === "create-demand" && it && onCreateDemand) { onCreateDemand(it); return; }
  }

  function onInput(e) {
    var el = e.target;
    if (el.dataset.role === "nl") {
      state.nlText = el.value;
      return;
    }
    var it = itemOf(el);
    if (!it) return;
    if (el.dataset.step) {
      var si = Number(el.dataset.si);
      if (!it.steps[si]) return;
      it.steps[si][el.dataset.step] = el.value;
      return;
    }
    var k = el.dataset.k;
    if (!k) return;
    if (k === "estimateDays") {
      it[k] = el.value;
      return;
    }
    it[k] = el.value;
    if (k === "title" && el.tagName === "TEXTAREA") {
      el.style.height = "auto";
      el.style.height = Math.max(21, el.scrollHeight) + "px";
    }
  }

  function onChange(e) {
    var el = e.target;
    if (el.dataset.act === "select-all") {
      state.items.forEach(function (it) {
        if (!it.removed) it.selected = !!el.checked;
      });
      render();
      return;
    }
    if (el.dataset.pick) {
      var picked = itemOf(el);
      if (picked) {
        picked.selected = !!el.checked;
        render();
      }
      return;
    }
    /* data-attr-* 的值是空字符串，不能用 dataset 的真值判断 */
    if (kind === "attr" && el.hasAttribute("data-attr-demand")) {
      var attrIt = itemOf(el);
      if (attrIt) {
        attrIt.demandId = el.value || "";
        render();
      }
      return;
    }
    if (kind === "attr" && el.hasAttribute("data-attr-owner")) {
      var ownIt = itemOf(el);
      if (ownIt) {
        if (el.checked && ownIt.owner && ownIt.owner.userId) {
          assignAttrOwner(ownIt, ownIt.owner.userId, ownIt.owner.name);
        } else if (el.checked && ownIt.ownerUserId) {
          ownIt.ownerChosen = true;
        } else {
          assignAttrOwner(ownIt, "", "");
        }
        render();
      }
      return;
    }
    var it = itemOf(el);
    if (!it) return;
    var k = el.dataset.k;
    if (!k) return;
    var v = el.value;
    if (k === "dependsOnIndex") {
      it[k] = Number(v);
    } else if (k === "estimateDays") {
      var d = parseFloat(v);
      it[k] = isNaN(d) ? "" : Math.min(21, Math.max(0, Math.round(d * 2) / 2));
    } else {
      it[k] = v;
    }
    if (k === "ownerUserId") {
      var o = findOption(options.owners, v);
      it.owner = o ? o.name : "";
    }
    if (k === "testOwnerUserId") {
      var t = findOption(options.testOwners, v);
      it.testOwner = t ? t.name : "";
    }
    if (k === "categoryId") {
      var c = findOption(options.categories, v);
      it.categoryName = c ? c.name : "";
    }
    if (k === "versionId") {
      var ver = findOption(options.versions, v);
      it.versionName = ver ? ver.name : "";
    }
    if (k === "demandId") {
      var dem = findOption(options.demands, v);
      it.demandTitle = dem ? dem.name : "";
    }
    if (k === "itemType") {
      render();
      return;
    }
    if (k === "priority") {
      el.className = el.className.replace(/\bp[0-3]\b/g, "").trim() + " p" + v.slice(1);
    }
    updateChgClass(el, k);
  }

  function onKeyDown(e) {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    var t = e.target;
    if (t.classList && t.classList.contains("aib-title")) {
      e.preventDefault();
      t.blur();
    }
  }

  function updateChgClass(el, k) {
    if (el.classList) el.classList.remove("is-chg");
  }

  /* ---------- 对外 ---------- */

  function getSelected() {
    return state.items.filter(function (it) {
      return !it.removed && it.selected;
    }).map(function (it) {
      var copy = JSON.parse(JSON.stringify(it));
      copy.steps = (it.steps || []).map(function (s) {
        return { action: s.action, expected: s.expected };
      });
      return copy;
    });
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (ctrl) { try { ctrl.abort(); } catch (e) { /* noop */ } }
    root.removeEventListener("click", onClick);
    root.removeEventListener("input", onInput);
    root.removeEventListener("change", onChange);
    root.removeEventListener("keydown", onKeyDown);
    if (sheet) sheet.classList.remove("aib-wide");
    root.innerHTML = "";
  }

  return {
    getSelected: getSelected,
    setOptions: setOptions,
    destroy: destroy,
    focusAdjust: function (prefix) { focusNl(prefix); },
    selectedCount: selectedCount,
    totalCount: function () { return visible().length; }
  };
}

/* ---------- 小工具 ---------- */

function normPri(p) {
  var v = String(p || "P2").toUpperCase();
  return PRIORITIES.indexOf(v) >= 0 ? v : "P2";
}

function inList(v, pairs) {
  for (var i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === v) return true;
  }
  return false;
}

function dateVal(v) {
  var s = v == null ? "" : String(v);
  return s.length > 10 ? s.slice(0, 10) : s;
}

function cut(s, n) {
  s = String(s || "");
  return s.length > n ? s.slice(0, n) + "…" : s;
}

function hasChg(it) {
  return !!(it.chg && Object.keys(it.chg).length);
}
