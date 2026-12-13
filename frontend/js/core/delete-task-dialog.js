/* core/delete-task-dialog · 删除确认：先看「删掉会带走什么」，再记一句原因 */

import { API } from "./api.js";
import { APP_LIMITS } from "./app-limits.js";
import { icon } from "./icons.js";
import { UI, esc } from "./ui.js";

var IMPACT = [
  ["subtaskCount", "子任务", "项"],
  ["attachCount", "附件", "个"],
  ["commentCount", "评论", "条"],
  ["depCount", "依赖", "条"],
  ["caseCount", "关联用例", "个"],
  ["watcherCount", "关注人", "人"]
];

function impactHTML(p){
  if(!p) return '<div class="dti-loading">正在统计关联影响…</div>';
  var cells = [];
  IMPACT.forEach(function(row){
    var n = Number(p[row[0]]) || 0;
    if(n > 0) cells.push('<span><b>' + n + '</b> ' + row[1] + '</span>');
  });
  var minutes = Number(p.timeMinutes) || 0;
  if(minutes > 0){
    var hours = minutes < 60 ? (minutes + " 分钟") : ((Math.round(minutes / 6) / 10) + " 小时");
    cells.push('<span><b>' + esc(hours) + '</b> 工时</span>');
  }
  if(!cells.length){
    return '<div class="dti-none">没有子任务、附件、评论等关联内容会被一并带走。</div>';
  }
  return '<div class="dti-head">删除后会一并进入回收站</div>'
    + '<div class="dti-grid">' + cells.join("") + '</div>'
    + '<div class="dti-note">恢复时子任务、附件、评论、工时与关注关系会一并还原；彻底删除后不可找回。</div>';
}

function previewErrorHTML(){
  return '<div class="dti-none">未能获取关联规模；子任务、附件与评论仍会随主任务一起移入回收站。</div>';
}

function openDialog(opts){
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  var titleId = "delTaskTitle" + Date.now();
  layer.setAttribute("aria-labelledby", titleId);
  layer.innerHTML =
    '<form class="sheet xs del-task-sheet" novalidate>' +
      '<div class="sheet-head"><div style="flex:1 1 auto;min-width:0">' +
        '<h2 id="' + titleId + '">移到回收站</h2>' +
        '<div class="desc">删除后保留 ' + APP_LIMITS.trashRetainDays + ' 天，期内可恢复；到期自动清理。</div>' +
      '</div><button class="icon-btn sm" type="button" data-del-x aria-label="关闭">' + icon("close", 15) + '</button></div>' +
      '<div class="sheet-body">' +
        '<div class="del-task-target">' +
          (opts.bulkCount
            ? '将把选中的 <b>' + opts.bulkCount + '</b> 项工作项移入回收站。'
            : '「' + esc(opts.title || "未命名工作项") + '」将移入回收站。') +
        '</div>' +
        (opts.bulkCount
          ? '<div class="dti-none">批量删除不逐个预览关联内容；如需核对影响，可先打开单项详情。</div>'
          : '<div class="del-task-impact" data-del-impact>' + impactHTML(null) + '</div>') +
        '<label class="field del-task-reason"><span>删除原因（可选）</span>' +
          '<textarea rows="2" maxlength="200" placeholder="例：重复创建 / 需求已取消" data-del-reason></textarea>' +
          '<span class="hint">会记到活动时间线，方便他人追溯为什么没了</span>' +
        '</label>' +
      '</div>' +
      '<div class="sheet-foot"><span class="hint" data-del-hint></span>' +
        '<button class="btn" type="button" data-del-cancel>取消</button>' +
        '<button class="btn danger-solid" type="submit" data-del-ok>移到回收站</button>' +
      '</div>' +
    '</form>';
  document.body.appendChild(layer);

  var form = layer.querySelector("form");
  var reasonEl = layer.querySelector("[data-del-reason]");
  var okBtn = layer.querySelector("[data-del-ok]");
  var hintEl = layer.querySelector("[data-del-hint]");
  var impactEl = layer.querySelector("[data-del-impact]");

  if(opts.preview){
    opts.preview.then(function(p){
      if(!layer.isConnected) return;
      if(!p){
        if(impactEl) impactEl.innerHTML = previewErrorHTML();
        return;
      }
      if(impactEl) impactEl.innerHTML = impactHTML(p);
      if(p.canDelete === false){
        okBtn.disabled = true;
        hintEl.textContent = "你对所属项目没有写权限，不能删除这项";
      }
    }).catch(function(){
      if(layer.isConnected && impactEl) impactEl.innerHTML = previewErrorHTML();
    });
  }

  return new Promise(function(resolve){
    var settled = false;
    function done(v){
      if(settled) return;
      settled = true;
      layer.__uiOnClose = null;
      UI.closeModal(layer);
      setTimeout(function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); }, 220);
      resolve(v);
    }
    layer.__uiOnClose = function(){ done(null); };
    layer.querySelector("[data-del-x]").addEventListener("click", function(){ done(null); });
    layer.querySelector("[data-del-cancel]").addEventListener("click", function(){ done(null); });
    form.addEventListener("submit", function(e){
      e.preventDefault();
      if(okBtn.disabled) return;
      done({ ok: true, reason: String(reasonEl.value || "").trim().slice(0, 200) });
    });
    UI.openModal(layer, "[data-del-reason]");
  });
}

/** 单项删除：拉取关联规模后弹确认；返回 Promise<{ok,reason}|null> */
export function confirmTaskDelete(id, title){
  var preview = API.get("/api/tasks/" + encodeURIComponent(id) + "/delete-preview")
    .catch(function(){ return null; });
  return openDialog({ title: title, preview: preview });
}

/** 批量删除：只收删除原因，不再逐项统计 */
export function confirmTaskDeleteMany(count){
  return openDialog({ bulkCount: count });
}
