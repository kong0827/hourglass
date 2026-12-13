/* select-picker.js · 桌面端自绘下拉
   原生 <select> 的选项弹层由系统绘制，字号 / 行高 / 高亮都不受控；
   这里在桌面端接管点击、键盘与输入首字母，弹出自绘列表，
   选中后仍写回原 select 并派发 input/change，既有读取 .value 的逻辑无需改动。
   人员下拉（负责人 / 执行人 / 创建人等）改走 lib/people-picker，选项带头像、岗位与公司/部门；
   非人员下拉在移动端保留原生控件。
   不接管：multiple / size>1 / disabled、浮层内的 select（浮层会被 UI.openPop 连带关闭），
   以及标了 data-people-native="1" 的下拉（名字像人员但实际不是，例如版归属项目）。 */
import { UI } from "./ui.js";
import { icon } from "./icons.js";
import { rt } from "./state.js";
import { openPeoplePicker, memberToOption } from "../lib/people-picker.js";

var SEARCH_MIN = 9;      // 选项多于该数量才给搜索框，短列表直接点更顺手
var PANEL_MIN_W = 180;
var PANEL_MAX_W = 420;

var active = null;       // { select, el, close }

function shouldUseNative() {
  if (document.body && document.body.getAttribute("data-layout") === "mobile") return true;
  try { return window.matchMedia("(max-width:700px)").matches; } catch (e) { return false; }
}
function insidePopover(el) {
  return !!(el.closest && el.closest(".menu, .select-pop, .date-pop"));
}
function isSelect(el) {
  return !!el && el.tagName === "SELECT" && !el.multiple && (!el.size || el.size <= 1) && !el.disabled && !el.dataset.scopeNative;
}
function closeActive() {
  if (!active) return;
  var rec = active;
  active = null;
  try { rec.close(true); } catch (e) { /* noop */ }
}

/* 把 option / optgroup 摊平成渲染描述，保留分组顺序。
   分组名（项目集）并入选项搜索键：搜「流程引擎」能直接筛出组内全部项目。 */
function collectRows(sel) {
  var rows = [];
  Array.prototype.forEach.call(sel.children, function (node) {
    if (node.tagName === "OPTGROUP") {
      var glabel = node.label || "";
      rows.push({ kind: "group", label: glabel });
      Array.prototype.forEach.call(node.children, function (o) {
        if (o.tagName !== "OPTION") return;
        var row = optRow(o);
        row.group = glabel;
        row.searchKey = searchKey(row.label + " " + row.path + " " + glabel);
        rows.push(row);
      });
    } else if (node.tagName === "OPTION") {
      rows.push(optRow(node));
    }
  });
  return rows;
}
/* 层级选项（如项目目录）的缩进写在文本前的全角空格里：原生下拉与读屏需要它，
   自绘面板则按 data-level 用内边距还原——直接 trim 会把缩进一起吞掉，父子节点就看不出层级 */
var INDENT_RE = /^[　\s]+/;
function optRow(o) {
  var raw = o.label || o.textContent || "";
  var path = (o.dataset && o.dataset.path) || "";
  return {
    kind: "opt",
    value: o.value,
    label: raw.replace(INDENT_RE, "").replace(/\s+$/, ""),
    level: Number(o.dataset && o.dataset.level) || 1,
    path: path,
    searchKey: searchKey(raw + " " + path),
    disabled: !!o.disabled,
    selected: !!o.selected
  };
}
/* 匹配时忽略空白与路径分隔符：「账户 前端」也能命中「账户 / 前端交互」 */
function searchKey(s) {
  return String(s || "").toLowerCase().replace(/[\s　\/·]+/g, "");
}

function buildPanel(sel, done) {
  var rows = collectRows(sel);
  var optCount = 0;
  rows.forEach(function (r) { if (r.kind === "opt") optCount++; });

  var el = document.createElement("div");
  el.className = "menu select-pop";
  el.setAttribute("role", "listbox");
  el.setAttribute("aria-label", sel.getAttribute("aria-label") || "选择");
  el.tabIndex = -1;

  var search = null;
  if (optCount > SEARCH_MIN) {
    var sw = document.createElement("div");
    sw.className = "sp-search";
    search = document.createElement("input");
    search.className = "input sp-input";
    search.type = "text";
    search.placeholder = "搜索选项…";
    search.setAttribute("aria-label", "搜索选项");
    sw.appendChild(search);
    el.appendChild(sw);
  }

  var opts = [];           // 可见的选项按钮，键盘上下移动用
  var groups = [];         // { head, items: [] }，用于整组过滤
  var currentGroup = null;

  rows.forEach(function (r, i) {
    if (r.kind === "group") {
      var head = document.createElement("div");
      head.className = "menu-sec";
      head.textContent = r.label;
      el.appendChild(head);
      currentGroup = { head: head, items: [] };
      groups.push(currentGroup);
      return;
    }
    var b = document.createElement("button");
    b.type = "button";
    b.className = "menu-item sp-opt";
    b.id = "sp-opt-" + i;
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", r.selected ? "true" : "false");
    b.dataset.value = r.value;
    b.dataset.search = r.searchKey;
    b.disabled = r.disabled;
    b.title = r.path || r.label;
    var label = document.createElement("span");
    label.className = "sp-label";
    label.textContent = r.label || "（空）";
    var depth = Math.min(8, Math.max(0, (r.level || 1) - 1));
    if (depth) label.style.paddingLeft = (depth * 14) + "px";
    b.appendChild(label);
    var check = document.createElement("span");
    check.className = "sp-check";
    check.innerHTML = icon("check", 14);
    b.appendChild(check);
    el.appendChild(b);
    opts.push(b);
    if (currentGroup) currentGroup.items.push(b);
  });

  var empty = document.createElement("div");
  empty.className = "sp-empty";
  empty.textContent = "没有匹配的选项";
  empty.hidden = true;
  el.appendChild(empty);

  function choose(b) {
    if (!b || b.disabled) return;
    done(b.dataset.value);
  }

  el.addEventListener("click", function (e) {
    var b = e.target.closest(".sp-opt");
    if (b) choose(b);
  });

  /* 键盘：上下移动、Home/End、回车选中；Esc 交给 UI.openPop 统一关闭 */
  var idx = -1;
  function mark(i) {
    if (!opts.length) return;
    if (idx >= 0 && opts[idx]) opts[idx].classList.remove("is-active");
    idx = Math.max(0, Math.min(i, opts.length - 1));
    opts[idx].classList.add("is-active");
    el.setAttribute("aria-activedescendant", opts[idx].id);
    opts[idx].scrollIntoView({ block: "nearest" });
  }
  el.addEventListener("keydown", function (e) {
    var visible = opts.filter(function (b) { return !b.hidden; });
    if (!visible.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); step(visible, 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); step(visible, -1); }
    else if (e.key === "Home") { e.preventDefault(); markVisible(visible, 0); }
    else if (e.key === "End") { e.preventDefault(); markVisible(visible, visible.length - 1); }
    else if (e.key === "Enter") {
      e.preventDefault();
      var cur = opts[idx];
      if (cur && !cur.hidden) choose(cur);
    }
  });
  function step(visible, dir) {
    var at = visible.indexOf(opts[idx]);
    markVisible(visible, at === -1 ? (dir > 0 ? 0 : visible.length - 1) : at + dir);
  }
  function markVisible(visible, pos) {
    var target = visible[Math.max(0, Math.min(pos, visible.length - 1))];
    var gi = opts.indexOf(target);
    if (gi !== -1) mark(gi);
  }

  if (search) {
    search.addEventListener("input", function () {
      var q = searchKey(search.value);
      opts.forEach(function (b) {
        b.hidden = !!(q && b.dataset.search.indexOf(q) === -1);
      });
      groups.forEach(function (g) {
        var any = g.items.some(function (b) { return !b.hidden; });
        g.head.hidden = !any;
      });
      var shown = opts.filter(function (b) { return !b.hidden; });
      empty.hidden = shown.length > 0;
      if (idx >= 0 && opts[idx] && opts[idx].hidden) idx = -1;
      if (shown.length) mark(opts.indexOf(shown[0])); else el.removeAttribute("aria-activedescendant");
    });
  }

  /* 初次把当前值滚到可视区并高亮，键盘从这里继续 */
  var selected = opts.filter(function (b) { return b.getAttribute("aria-selected") === "true"; })[0];
  var first = selected || opts.filter(function (b) { return !b.disabled; })[0];
  if (first) {
    idx = opts.indexOf(first) - 1;
    mark(opts.indexOf(first));
  }
  if (search) {
    setTimeout(function () { try { search.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 0);
  } else {
    setTimeout(function () { try { el.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 0);
  }

  return { el: el, hasSearch: !!search };
}

function commit(sel, value) {
  if (sel.value !== value) {
    sel.value = value;
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }
  closeActive();
}

/* 人员下拉统一走 lib/people-picker：选项带头像、岗位与「公司 · 部门」。
   判据看 id / name / aria-label / data-*，角色、状态、项目等非人员下拉排除。 */
var PERSON_HINT_RE = /(owner|executor|assignee|recipient|watcher|creator|deleter)|user(?![a-z])/i;
var NON_PERSON_HINT_RE = /(role|status|type|scope|priority|severity|project|version|demand|module|column|color|template|access|grant|bulk)/i;
function selectHints(sel) {
  var bits = [sel.id || "", sel.name || "", sel.getAttribute("aria-label") || ""];
  for (var k in sel.dataset) {
    if (Object.prototype.hasOwnProperty.call(sel.dataset, k)) bits.push(k, sel.dataset[k]);
  }
  return bits.join(" ");
}
function isPersonSelect(sel) {
  if (!sel || sel.tagName !== "SELECT" || sel.multiple || (sel.size && sel.size > 1) || sel.disabled) return false;
  if (sel.getAttribute("data-people-native") === "1") return false;
  var hint = selectHints(sel);
  if (NON_PERSON_HINT_RE.test(hint)) return false;
  return PERSON_HINT_RE.test(hint);
}
function stripOptionCount(text) {
  return String(text || "").replace(/[（(]\d+[）)]\s*$/, "").trim();
}
function memberById(userId) {
  var list = rt.wsMembersCache || [];
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].userId === userId) return list[i];
  }
  return null;
}
function personPickerData(sel) {
  var options = [], seen = Object.create(null), clearLabel = "";
  Array.prototype.forEach.call(sel.options, function (o) {
    if (o.disabled) return;
    var value = o.value, text = stripOptionCount(o.label || o.textContent);
    if (value === "" || value === "all") {
      if (text && !clearLabel) clearLabel = text;
      return;
    }
    if (value === "__text__") return;
    if (/^(全部|不修改|保持|暂不|未选择)/.test(text)) {
      if (!clearLabel) clearLabel = text;
      return;
    }
    if (seen[value]) return;
    seen[value] = 1;
    if (value === "__none" || value === "__none__" || value === "__unset__") {
      options.push({ id: value, name: text || "未指派", plain: true });
      return;
    }
    var member = memberById(value);
    if (member) options.push(memberToOption(member));
    else options.push({ id: value, name: o.dataset.name || text, plain: true });
  });
  var currentId = sel.value && sel.value !== "all" ? sel.value : "";
  var currentOpt = null;
  for (var i = 0; i < options.length; i++) if (options[i].id === currentId) currentOpt = options[i];
  var unavailable = null;
  if (currentId && !currentOpt) {
    var chosen = sel.options[sel.selectedIndex];
    unavailable = { id: currentId, name: stripOptionCount(chosen && chosen.textContent) || currentId };
  }
  return { options: options, clearLabel: clearLabel, currentId: currentId, currentOpt: currentOpt, unavailable: unavailable };
}
function open(sel) {
  if (active && active.select === sel) return;
  if (!sel.options.length) return;       // 选项还没加载：交给原生 / 等下次点击
  closeActive();
  if (isPersonSelect(sel)) {
    var data = personPickerData(sel);
    openPeoplePicker({
      anchor: sel,
      title: (sel.getAttribute("aria-label") || "选择成员").replace(/^按/, "").replace(/筛选.*$/, "") || "选择成员",
      options: data.options,
      currentId: data.currentId,
      currentName: data.currentOpt ? data.currentOpt.name : (data.unavailable ? data.unavailable.name : ""),
      allowClear: !!data.clearLabel,
      clearLabel: data.clearLabel || "未指定",
      unavailable: data.unavailable,
      foot: "公司、部门与岗位仅用于展示；选择后按该成员生效。",
      onPick: function (o) { commit(sel, o ? o.id : ""); }
    });
    return;
  }
  var built = buildPanel(sel, function (v) { commit(sel, v); });
  var rect = sel.getBoundingClientRect();
  var width = Math.max(PANEL_MIN_W, Math.min(PANEL_MAX_W, Math.round(rect.width)));
  var close = UI.openPop(built.el, sel, {
    align: "left",
    width: width,
    onClose: function () {
      built.el.remove();
      if (active && active.el === built.el) active = null;
    }
  });
  active = { select: sel, el: built.el, close: close };
}

/* 鼠标：阻止系统下拉，改开自绘面板 */
document.addEventListener("mousedown", function (e) {
  var sel = e.target.closest ? e.target.closest("select") : null;
  if (!isSelect(sel) || insidePopover(sel)) return;
  /* 人员下拉统一走统一浮层，移动端也用它（底部弹层），不再落回系统选择器 */
  if (shouldUseNative() && !isPersonSelect(sel)) return;
  e.preventDefault();
  open(sel);
}, true);

/* 键盘：聚焦 select 时回车 / 空格 / 方向键打开面板 */
document.addEventListener("keydown", function (e) {
  var sel = document.activeElement;
  if (!isSelect(sel) || insidePopover(sel)) return;
  if (shouldUseNative() && !isPersonSelect(sel)) return;
  if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    open(sel);
  }
}, true);

/* 首字母跳转：与原生行为一致，不展开面板，直接把值切到匹配项 */
var jumpBuf = "", jumpTimer = null;
document.addEventListener("keydown", function (e) {
  var sel = document.activeElement;
  if (!isSelect(sel) || shouldUseNative() || insidePopover(sel)) return;
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
  jumpBuf += e.key.toLowerCase();
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(function () { jumpBuf = ""; }, 600);
  var hit = Array.prototype.find.call(sel.options, function (o) {
    var txt = (o.label || o.textContent || "").replace(/^[　\s]+/, "");
    return !o.disabled && txt.trim().toLowerCase().indexOf(jumpBuf) === 0;
  });
  if (hit) {
    e.preventDefault();
    if (sel.value !== hit.value) {
      sel.value = hit.value;
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
}, true);
