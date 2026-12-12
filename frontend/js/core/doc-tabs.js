/* core/doc-tabs · 文档页签的本机偏好：显示哪些页签、每个页签叫什么
 *
 * 默认六个页签全显示、名称沿用原有说法；只影响「文档」页的展示方式页签条，
 * 不改各页签的数据口径与权限。两条硬约束：至少留一个页签、阅读/新阅读至少留一个
 * （两者共用阅读壳，都关掉就没有读文档的入口）。
 * 偏好只存本机（ds.docTabs.v1），不写空间配置、不走接口。
 */

var KEY = "ds.docTabs.v1";
var LABEL_MAX = 8;
var EVENT = "ds:doctabs";

export var DOC_TABS = [
  { key: "read", label: "阅读", hint: "按段落阅读，评论与划线都在正文里" },
  { key: "newread", label: "新阅读", hint: "Markdown 文档的所见即所得阅读，点正文即可修改" },
  { key: "tree", label: "列表", hint: "按分类树浏览全部文档" },
  { key: "kanban", label: "看板", hint: "按状态分栏浏览文档" },
  { key: "feed", label: "动态", hint: "最近创建与更新的文档" },
  { key: "mine", label: "我的", hint: "我负责、我关注与最近访问" },
  { key: "involved", label: "参与", hint: "跨文档汇总我评论过、被 @ 或回复过的讨论" }
];

function defOf(key){
  for(var i = 0; i < DOC_TABS.length; i++){
    if(DOC_TABS[i].key === key) return DOC_TABS[i];
  }
  return null;
}
/* 名称去掉控制字符与多余空白；超长按字符截断，空名称回落到原名 */
function normalizeLabel(s){
  s = String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if(!s) return "";
  var chars = Array.from(s);
  return chars.length > LABEL_MAX ? chars.slice(0, LABEL_MAX).join("") : s;
}
function defaultPrefs(){
  var out = {};
  DOC_TABS.forEach(function(t){ out[t.key] = { show: true, label: t.label }; });
  return out;
}
/* 脏数据与两条硬约束的兜底：存储被手改或只剩空值时回到可用的最小组合 */
function enforce(p){
  var any = false, reading = false;
  DOC_TABS.forEach(function(t){
    if(p[t.key].show) any = true;
    if((t.key === "read" || t.key === "newread") && p[t.key].show) reading = true;
  });
  if(!any) DOC_TABS.forEach(function(t){ p[t.key].show = true; });
  if(!reading) p.read.show = true;
  return p;
}
export function docTabPrefs(){
  var raw = null;
  try{ raw = JSON.parse(localStorage.getItem(KEY) || "null"); }catch(e){ raw = null; }
  var out = {};
  DOC_TABS.forEach(function(t){
    var p = raw && typeof raw === "object" ? raw[t.key] : null;
    out[t.key] = {
      show: !(p && p.show === false),
      label: (p && typeof p.label === "string" && normalizeLabel(p.label)) || t.label
    };
  });
  return enforce(out);
}
function writePrefs(p){
  try{ localStorage.setItem(KEY, JSON.stringify(p)); }catch(e){ /* 受限环境只改本次会话 */ }
  try{ window.dispatchEvent(new CustomEvent(EVENT, { detail: { prefs: p } })); }catch(e){ /* 无 window 时忽略 */ }
}
export function docTabVisible(key){
  var p = docTabPrefs();
  return !!(p[key] && p[key].show);
}
export function docTabLabel(key){
  var p = docTabPrefs();
  return (p[key] && p[key].label) || (defOf(key) || {}).label || key;
}
/**
 * mode 已隐藏时按其语义回落：阅读/新阅读先找另一个阅读页签，
 * 再退到可见的阅读入口，最后退到第一个可见页签。
 */
export function resolveDocTab(mode){
  var p = docTabPrefs();
  if(p[mode] && p[mode].show) return mode;
  if(mode === "read" || mode === "newread"){
    var other = mode === "read" ? "newread" : "read";
    if(p[other].show) return other;
  }
  if(p.read.show) return "read";
  if(p.newread.show) return "newread";
  for(var i = 0; i < DOC_TABS.length; i++){
    if(p[DOC_TABS[i].key].show) return DOC_TABS[i].key;
  }
  return "read";
}
/**
 * 改一个页签：{show, label}。返回 {ok, reason, prefs}；
 * 关掉最后一个页签或最后一个阅读页签时拒绝写入。
 */
export function setDocTabPref(key, patch){
  var def = defOf(key);
  var p = docTabPrefs();
  if(!def) return { ok: false, reason: "unknown", prefs: p };
  var next = { show: p[key].show, label: p[key].label };
  if(patch && patch.show !== undefined) next.show = !!patch.show;
  if(patch && patch.label !== undefined) next.label = normalizeLabel(patch.label) || def.label;
  if(!next.show){
    var others = 0, readingLeft = false;
    DOC_TABS.forEach(function(t){
      if(t.key === key || !p[t.key].show) return;
      others++;
      if(t.key === "read" || t.key === "newread") readingLeft = true;
    });
    if(!others) return { ok: false, reason: "last", prefs: p };
    if((key === "read" || key === "newread") && !readingLeft) return { ok: false, reason: "reading", prefs: p };
  }
  p[key] = next;
  writePrefs(p);
  return { ok: true, prefs: p };
}
export function resetDocTabs(){
  var p = defaultPrefs();
  writePrefs(p);
  return p;
}

/* ==================== 个人设置 · 外观 → 文档页签 ==================== */
var renameTimer = null;
function rowState(p, key){
  var def = defOf(key);
  var readingOther = key === "read" ? p.newread.show : (key === "newread" ? p.read.show : false);
  return {
    show: p[key].show,
    label: p[key].label,
    placeholder: def.label,
    lockShow: (key === "read" || key === "newread") && !readingOther,
    stateText: !p[key].show ? "已隐藏" : (otherHides(key, p) ? "仅剩的阅读页签" : "显示")
  };
}
function otherHides(key, p){
  if(key !== "read" && key !== "newread") return false;
  var other = key === "read" ? "newread" : "read";
  return !p[other].show;
}
function syncRows(){
  var box = document.getElementById("meDocTabsList");
  if(!box) return;
  var p = docTabPrefs();
  for(var i = 0; i < DOC_TABS.length; i++){
    var key = DOC_TABS[i].key;
    var row = box.querySelector('[data-doctab-row="' + key + '"]');
    if(!row) continue;
    var st = rowState(p, key);
    var sw = row.querySelector('[data-doctab-field="show"]');
    var input = row.querySelector('[data-doctab-field="label"]');
    var state = row.querySelector(".doc-tab-state");
    if(sw){
      sw.checked = st.show;
      sw.disabled = st.lockShow;
      sw.closest(".sw").classList.toggle("doc-tab-locked", st.lockShow);
    }
    if(input){
      if(document.activeElement !== input) input.value = st.label;
      input.placeholder = st.placeholder;
    }
    if(state) state.textContent = st.stateText;
  }
}
function buildRows(box){
  box.innerHTML = DOC_TABS.map(function(t){
    return '<div class="ss-row doc-tab-row" data-doctab-row="' + t.key + '">'
      + '<div class="ss-lb">' + t.label + '<small>' + t.hint + '</small></div>'
      + '<div class="ss-ctl">'
      +   '<input class="doc-tab-name" type="text" maxlength="' + LABEL_MAX + '" data-doctab-field="label"'
      +     ' aria-label="' + t.label + '页签名称，留空恢复原名" />'
      +   '<label class="sw" title="在文档页签条里显示这个页签">'
      +     '<input type="checkbox" role="switch" data-doctab-field="show"'
      +       ' aria-label="显示' + t.label + '页签" />'
      +   '</label>'
      +   '<span class="doc-tab-state" role="status" aria-live="polite"></span>'
      + '</div>'
      + '</div>';
  }).join("");
}
export function mountDocTabSettings(){
  var box = document.getElementById("meDocTabsList");
  if(!box) return;
  if(!box.__wired){
    box.__wired = true;
    box.addEventListener("change", function(e){
      var el = e.target;
      var field = el && el.getAttribute("data-doctab-field");
      var row = el && el.closest("[data-doctab-row]");
      if(!field || !row) return;
      var key = row.getAttribute("data-doctab-row");
      if(field === "show"){
        var res = setDocTabPref(key, { show: !!el.checked });
        if(!res.ok){
          el.checked = true;
          syncRows();
          return;
        }
      }else{
        var label = normalizeLabel(el.value);
        setDocTabPref(key, { label: label });
        if(!label) el.value = docTabLabel(key);
      }
      syncRows();
    });
    box.addEventListener("input", function(e){
      var el = e.target;
      if(!el || el.getAttribute("data-doctab-field") !== "label") return;
      var row = el.closest("[data-doctab-row]");
      if(!row) return;
      var key = row.getAttribute("data-doctab-row");
      var value = normalizeLabel(el.value);
      clearTimeout(renameTimer);
      renameTimer = setTimeout(function(){
        setDocTabPref(key, { label: value });
        syncRows();
      }, 260);
    });
    var reset = document.getElementById("meDocTabsReset");
    if(reset){
      reset.addEventListener("click", function(){
        resetDocTabs();
        syncRows();
      });
    }
    window.addEventListener(EVENT, syncRows);
  }
  buildRows(box);
  syncRows();
}
