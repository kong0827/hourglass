/* core/list-preferences · 列表视图与显示列偏好 */

import { API } from "./api.js";
import { rt } from "./state.js";
import { UI, esc, toast } from "./ui.js";

var DEFS = {
  "task-list": {
    mode: "table",
    modes: ["table"],
    required: "title",
    labels: { title:"工作项", no:"编号", type:"类型", column:"状态", publication:"发布态", priority:"优先级", owner:"负责人", creator:"提出人", dueDate:"截止", progress:"进度", project:"项目", demand:"关联需求", version:"计划版本", category:"分类", startDate:"开始日期", tags:"标签", subtasks:"子任务", work:"工时", comments:"评论", updatedAt:"更新" },
    /* 默认 10 列：编号紧跟标题；发布态紧跟状态，保证未发布也逐行可见；类型并入标题、进度按需打开，更新时间收进行尾 */
    defaults: ["title","no","column","publication","priority","owner","dueDate","project","version","updatedAt"]
  },
  "my-tasks": {
    mode: "table",
    modes: ["table"],
    required: "title",
    labels: { title:"工作项", type:"类型", priority:"优先级", status:"状态", dueDate:"截止", startDate:"开始日期", progress:"进度", work:"工时", project:"项目", updatedAt:"更新时间" },
    defaults: ["title","status","priority","dueDate","project"]
  },
  "project-list": {
    mode: "card",
    modes: ["card", "table"],
    required: "name",
    labels: { name:"项目名称", status:"状态", description:"描述", ownerName:"负责人", repo:"代码仓库", plannedEnd:"计划结束", taskCount:"工作项数", doneCount:"完成数", progress:"进度", docCount:"文档数", firstReleasedAt:"首版上线日", createdAt:"创建时间", updatedAt:"更新时间" },
    /* 1440 首屏不横向滚动：默认只保留 7 列，其余列进「显示字段」按需打开 */
    defaults: ["name","status","ownerName","repo","plannedEnd","taskCount","progress"]
  },
  "portfolio": {
    mode: "card",
    modes: ["card", "table"],
    required: "name",
    labels: { name:"项目", status:"状态", health:"健康度", total:"总工作项", backlog:"待处理", doing:"进行中", done:"已完成", overdue:"逾期", blocked:"被阻塞", progress:"完成率", weekCompleted:"近 7 天完成", weekWorkMinutes:"近 7 天工时", members:"成员" },
    defaults: ["name","status","health","total","backlog","doing","done","overdue","progress"]
  },
  "project-view": {
    mode: "board",
    modes: ["board", "drill"],
    required: "name",
    labels: { name:"名称", status:"状态", health:"健康度", total:"总工作项", backlog:"待处理", doing:"进行中", done:"已完成", overdue:"逾期", progress:"进度", owner:"负责人", dueDate:"截止", estimate:"预估", actual:"实际" },
    defaults: ["name","status","health","backlog","doing","done","overdue","progress"]
  },
  "demand-pool": {
    mode: "board",
    modes: ["board", "table", "gantt"],
    required: "title",
    labels: { title:"需求", no:"编号", kind:"类型", category:"分类", priority:"优先级", status:"状态", stage:"交付阶段", project:"项目", version:"目标版本", expectDate:"期望交付", proposedDate:"业务提出", wsjf:"WSJF", source:"来源", reviewer:"评审人", createdAt:"提交时间" },
    defaults: ["title","no","kind","priority","status","stage","project","version","expectDate","wsjf"]
  }
};
var cache = {};
var pending = {};
/* 「代码仓库」后加列只做一次性迁移：用户关掉该列后保存的偏好与老默认列完全相同，
   无法从内容区分，用本机标记记住「已迁移/用户已自主选过」，不再每次加载强行补回 */
var REPO_COL_KEY = "hg.listPref.repoCol.v1:";
function repoColMigrated(key){
  try{ return localStorage.getItem(REPO_COL_KEY + key) === "1"; }catch(e){ return false; }
}
function markRepoColMigrated(key){
  try{ localStorage.setItem(REPO_COL_KEY + key, "1"); }catch(e){ /* 隐私模式等场景忽略 */ }
}
/* 「交付阶段」同属后加列：老偏好没有就补在状态后，用户删掉保存后不再补回 */
var STAGE_COL_KEY = "hg.listPref.stageCol.v1:";
function stageColMigrated(key){
  try{ return localStorage.getItem(STAGE_COL_KEY + key) === "1"; }catch(e){ return false; }
}
function markStageColMigrated(key){
  try{ localStorage.setItem(STAGE_COL_KEY + key, "1"); }catch(e){ /* 隐私模式等场景忽略 */ }
}
function wsKey(viewKey){ return ((rt.currentWs && rt.currentWs.id) || "none") + ":" + viewKey; }
function defaults(viewKey){ return DEFS[viewKey].defaults.slice(); }
function sanitize(viewKey, columns){
  var def = DEFS[viewKey], out = [];
  (Array.isArray(columns) ? columns : []).forEach(function(key){
    if(def.labels[key] && out.indexOf(key) === -1) out.push(key);
  });
  out = out.filter(function(key){ return key !== def.required; });
  out.unshift(def.required);
  return out;
}
function stateFor(viewKey){
  var key = wsKey(viewKey);
  if(!cache[key]) cache[key] = { viewMode: DEFS[viewKey].mode, columns: defaults(viewKey) };
  return cache[key];
}
function load(viewKey){
  var key = wsKey(viewKey);
  if(pending[key]) return pending[key];
  if(cache[key] && cache[key].loaded) return Promise.resolve(cache[key]);
  pending[key] = API.get("/api/list-preferences/" + viewKey).then(function(d){
    var current = stateFor(viewKey);
    if(d && Array.isArray(d.columns) && d.columns.length) current.columns = sanitize(viewKey, d.columns);
    /* 编号列是后加的：老的服务端偏好里没有就补到标题后；用户仍可在「显示字段」里关掉或挪位 */
    if(DEFS[viewKey].labels.no && current.columns.indexOf("no") === -1) current.columns.splice(1, 0, "no");
    /* 项目列表的「代码仓库」同为后加列：仅对未迁移过的老偏好补在负责人之后；
       用户显式关掉过就尊重选择，不再强行补回 */
    if(DEFS[viewKey].labels.repo && current.columns.indexOf("repo") === -1 && !repoColMigrated(key)){
      var ownerAt = current.columns.indexOf("ownerName");
      current.columns.splice(ownerAt === -1 ? 1 : ownerAt + 1, 0, "repo");
      markRepoColMigrated(key);
    }
    if(DEFS[viewKey].labels.stage && current.columns.indexOf("stage") === -1 && !stageColMigrated(key)){
      var statusAt = current.columns.indexOf("status");
      current.columns.splice(statusAt === -1 ? 1 : statusAt + 1, 0, "stage");
    }
    /* 服务端偏好晚到不能覆盖本次会话里用户已经选过的视图：
       否则先点「列表」再收到「看板」的返回，界面会停在骨架屏上 */
    if(d && !current.modeTouched && DEFS[viewKey].modes.indexOf(d.viewMode) !== -1) current.viewMode = d.viewMode;
    current.loaded = true;
    delete pending[key];
    return current;
  }).catch(function(ex){
    delete pending[key];
    return stateFor(viewKey);
  });
  return pending[key];
}
function columns(viewKey){ return stateFor(viewKey).columns.slice(); }
function viewMode(viewKey){ return stateFor(viewKey).viewMode; }
function labels(viewKey){ return DEFS[viewKey].labels; }
function save(viewKey, next){
  var key = wsKey(viewKey);
  /* 用户自主保存过列选择后，后加列迁移不再介入 */
  if(DEFS[viewKey].labels.repo) markRepoColMigrated(key);
  var old = cache[key];
  cache[key] = { viewMode: next.viewMode, columns: sanitize(viewKey, next.columns), loaded: true,
    modeTouched: !!(old && old.modeTouched) };
  return API.put("/api/list-preferences/" + viewKey, { viewMode: next.viewMode, columns: cache[key].columns }).then(function(d){
    if(d && Array.isArray(d.columns)) cache[key].columns = sanitize(viewKey, d.columns);
    if(DEFS[viewKey].labels.stage) markStageColMigrated(key);
    return cache[key];
  }).catch(function(ex){
    if(old) cache[key] = old;
    throw ex;
  });
}
function setViewMode(viewKey, mode){
  var key = wsKey(viewKey);
  var ready = pending[key] || Promise.resolve(stateFor(viewKey));
  return ready.then(function(current){
    return save(viewKey, { viewMode: mode, columns: current.columns });
  });
}
/* URL 带来的临时视图（如需求池 ?view=gantt）：只改本次会话，不覆盖服务端偏好。
   与 load() 的先后不再敏感：设置后会用 modeTouched 挡住晚到的服务端返回值。 */
function setViewModeLocal(viewKey, mode){
  var def = DEFS[viewKey];
  if(!def || def.modes.indexOf(mode) === -1) return false;
  var current = stateFor(viewKey);
  current.viewMode = mode;
  /* 标记本次会话已明确选过视图，防止还在路上的服务端偏好把它覆盖回去 */
  current.modeTouched = true;
  return true;
}
function openColumnSettings(viewKey, onChange){
  var key = wsKey(viewKey);
  if(pending[key]){
    pending[key].then(function(){ openColumnSettings(viewKey, onChange); });
    return;
  }
  var def = DEFS[viewKey], current = stateFor(viewKey);
  var draft = current.columns.slice();
  var layer = document.createElement("div");
  layer.className = "modal-layer column-pref-modal";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "显示字段设置");
  layer.innerHTML = '<div class="sheet sm"><div class="sheet-body">' +
    '<div class="panel-head"><h3>显示字段</h3><button class="icon-btn sm" type="button" data-pref-close aria-label="关闭">×</button></div>' +
    '<p class="set-hint">勾选要展示的字段，用上下按钮调整顺序；保存后跨设备生效。</p>' +
    '<div class="column-pref-list"></div>' +
    '<div class="set-actions"><button class="btn" type="button" data-pref-reset>恢复默认</button><span class="spacer"></span><button class="btn primary" type="button" data-pref-save>保存</button></div>' +
    '</div></div>';
  document.body.appendChild(layer);
  function close(){ UI.closeModal(layer); setTimeout(function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); }, 180); }
  function renderRows(){
    var list = layer.querySelector(".column-pref-list");
    list.innerHTML = draft.map(function(key, i){
      var required = key === def.required;
      return '<div class="column-pref-row" data-pref-key="' + esc(key) + '">' +
        '<label><input type="checkbox" data-pref-toggle ' + (required ? 'checked disabled' : 'checked') + ' /> <span>' + esc(def.labels[key]) + '</span></label>' +
        '<span class="column-pref-order"><button class="icon-btn sm" type="button" data-pref-up aria-label="上移" ' + ((i === 0 || required) ? "disabled" : "") + '>↑</button>' +
        '<button class="icon-btn sm" type="button" data-pref-down aria-label="下移" ' + (i === draft.length - 1 ? "disabled" : "") + '>↓</button></span></div>';
    }).join("");
    var hidden = Object.keys(def.labels).filter(function(key){ return draft.indexOf(key) === -1; });
    if(hidden.length){
      list.innerHTML += '<div class="column-pref-sep">未显示</div>' + hidden.map(function(key){
        return '<div class="column-pref-row muted" data-pref-key="' + esc(key) + '"><label><input type="checkbox" data-pref-toggle /> <span>' + esc(def.labels[key]) + '</span></label></div>';
      }).join("");
    }
  }
  renderRows();
  layer.addEventListener("change", function(e){
    var row = e.target.closest("[data-pref-key]");
    if(!row || !e.target.matches("[data-pref-toggle]")) return;
    var key = row.dataset.prefKey;
    if(e.target.checked){ if(draft.indexOf(key) === -1) draft.push(key); }
    else draft = draft.filter(function(k){ return k !== key; });
    renderRows();
  });
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-pref-close]")){ close(); return; }
    if(e.target.closest("[data-pref-reset]")){ draft = defaults(viewKey); renderRows(); return; }
    var row = e.target.closest("[data-pref-key]");
    if(row){
      var key = row.dataset.prefKey, i = draft.indexOf(key), to = -1;
      if(e.target.closest("[data-pref-up]")) to = i - 1;
      if(e.target.closest("[data-pref-down]")) to = i + 1;
      if(i > 0 && to > 0 && to < draft.length){
        draft.splice(i, 1); draft.splice(to, 0, key); renderRows();
      }
      return;
    }
    var saveBtn = e.target.closest("[data-pref-save]");
    if(saveBtn){
      saveBtn.disabled = true;
      save(viewKey, { viewMode: current.viewMode, columns: draft }).then(function(){
        saveBtn.disabled = false;
        close();
        toast("显示字段已保存", "fs");
        if(onChange) onChange();
      }).catch(function(ex){
        saveBtn.disabled = false;
        toast(ex.message || "保存失败", "bad");
      });
    }
  });
  UI.openModal(layer);
}

export { columns, labels, load, openColumnSettings, setViewMode, setViewModeLocal, viewMode };
