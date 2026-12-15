/* views/requirements · 文档（树、编辑页、AI 拆分/审计） */

import { API, csrfCookie } from "../core/api.js";
import { $ } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { attachmentChipHTML, openAttachment, downloadUrl, bindFileDrop, uploadAttachment, validateFiles, reportRejected, thumbUrl, fmtSize } from "../core/attach-kit.js";
import { APP_LIMITS, sizeLabel, selectShareDays, attachmentAccept, maxSizeLabel } from "../core/app-limits.js";
import { openAttPreview, previewable, kindOf, localPreviewable, openImageElementPreview, downloadImageElement, copyImageElement } from "../core/att-preview.js";
import { shrinkImageFile, fitInsertedImage, notifyResizeHint } from "../core/img-fit.js";
import { attachEmojiButton } from "../core/emoji-kit.js";
import { activeView, showView, VIEWS } from "../core/router.js";
import { copyDeepLink, deepLinkBase, deepLinkHash } from "../core/deep-link.js";
import { isMobile } from "../core/layout.js";
import { isFullscreen } from "../core/fullscreen.js";
import { canCommentDoc, canEditDoc, canEditDocBody, canEditReq, canTestProject, currentRole, docMemberRole, projectAccess, projectOptionsHTML, reqNameById, roleReadOnly, rt, state } from "../core/state.js";
import { openTaskById } from "../core/task-actions.js";
import { openTaskDrawer, syncAssocRead, syncAssocViewBtns } from "../core/task-drawer.js";
import { recordRecentVisit } from "../core/recent-visits.js";
import { mountSingleScope } from "../core/project-scope-selector.js";
import { createMentionPicker } from "../core/mention-picker.js";
import { aiMentionAsk, openReminderModal } from "../core/reminders.js";
import { UI, esc, toast } from "../core/ui.js";
import { buildZip } from "../core/zip-writer.js";
import { AIProgress, aiApplyFailText, aiErrorText as aiErrMsg, aiUsageText } from "../core/ai-progress.js";
import { mountDraftBoard } from "../core/ai-draft-board.js";
import { aiReqBoxHTML, aiReqValue, bindAiReq } from "../core/ai-req.js";
import { generateFromDoc } from "../core/ai-case.js";
import { renderCodeLines, CODE_LANGS, codeLangName } from "../core/code-view.js";
import { apply as aiApplyCapabilities, get as aiCapability, isOff as aiCapOff, menuHtml as aiMenuHtml, ready as aiCapsReady, snapshot as aiCapsSnapshot } from "../core/ai-actions.js";
import * as activityUI from "../core/activity-ui.js";
import { loadViews, savedViewsFor } from "../core/filters-ui.js";
import { PRIORITIES, SEVERITY_LABELS, assocLinkHTML, avatarHTML, colName, demandNoText, docTypeName, fmtTs, pad2, priName, taskDescText, taskPublicationHTML, typeBadgeHTML, typeName } from "../lib/format.js";
import { decorateSelect as decorateOptionSelect } from "../core/option-dict.js";
import { TABLE_FILTER_OPS, tableFilterNeedsValue } from "../core/doc-table-ops.js";
import { defaultDraftOwnerOptions, draftOwnerFieldHTML, draftOwnerOptionsHTML, fillDraftOwnerSelects, loadDraftOwnerOptions, memberToOption, openDraftOwnerPicker, optionSubText, peopleNameHTML, peopleSubHTML, readDraftOwner } from "../lib/people-picker.js";
import { loadProjectMembers } from "../lib/member-labels.js";
import * as textDiff from "../lib/text-diff.js";
import { loadReqs, render } from "./board.js";
import { blankSnapshot, parseSnapshot, sheetSnapshotText, sheetSnapshotToHtml, snapshotToText } from "../lib/snapshot-text.js";
import { htmlToMarkdown, htmlToMarkdownRich, toStandaloneHtml } from "../lib/doc-markdown.js";
import { syncDocTitle } from "../core/notifications.js";
import { docTabLabel, docTabVisible, resolveDocTab } from "../core/doc-tabs.js";
import { docCreatableFormats, docFormatEnabled } from "../core/doc-formats.js";

/* 编辑器、行内阅读、AI 助手约 900KB（含各自子依赖）：目录树、列表、看板都用不到，
   只有打开文档或点 AI 才需要。静态引入会让「进文档视图」等整张依赖图下载编译完才出目录，
   这里改为首次用到时再加载；失败不缓存，下次操作可重试 */
var lazyDeps = {};
function lazyDep(name, path){
  if(!lazyDeps[name]){
    lazyDeps[name] = import(path).catch(function(err){
      lazyDeps[name] = null;
      throw err;
    });
  }
  return lazyDeps[name];
}
function docEditorDep(){ return lazyDep("docEditor", "../core/doc-editor.js"); }
function docVditorDep(){ return lazyDep("docVditor", "../core/doc-vditor.js"); }
function sunEditorDep(){ return lazyDep("sunEditor", "../core/sun-editor.js"); }
function docStalenessDep(){ return lazyDep("docStaleness", "../core/doc-staleness.js"); }
/* 存量富文本 / 表格 / Excel 导入导出 / HTML 导入：新 Markdown 阅读只用 Vditor，
   这些模块体积不小，改为打开旧格式文档或用到对应功能时再加载 */
function docUniverIODep(){ return lazyDep("docUniverIO", "../core/univer-doc-io.js"); }
function docSheetEditorDep(){ return lazyDep("docSheetEditor", "../core/sheet-editor.js"); }
function docXlsxDep(){ return lazyDep("docXlsx", "../core/xlsx-fidelity.js"); }
function docHtmlImportDep(){ return lazyDep("docHtmlImport", "../core/html-import.js"); }
var docUniverIOMod = null, docSheetEditorMod = null;
function loadDocUniverIO(){
  if(docUniverIOMod) return Promise.resolve(docUniverIOMod);
  return docUniverIODep().then(function(m){ docUniverIOMod = m; return m; });
}
function loadDocSheetEditor(){
  if(docSheetEditorMod) return Promise.resolve(docSheetEditorMod);
  return docSheetEditorDep().then(function(m){ docSheetEditorMod = m; return m; });
}
function htmlToSnapshot(html, unitId){
  if(!docUniverIOMod) throw new Error("富文本转换组件尚未加载");
  return docUniverIOMod.htmlToSnapshot(html, unitId);
}
function snapshotHeadings(snapshot){
  return docUniverIOMod ? docUniverIOMod.snapshotHeadings(snapshot) : [];
}
function snapshotToHtml(snapshot){
  return docUniverIOMod ? docUniverIOMod.snapshotToHtml(snapshot) : "";
}
function openSheetView(opts){
  if(!docSheetEditorMod) return Promise.reject(new Error("表格组件尚未加载"));
  return docSheetEditorMod.openSheetView(opts);
}
function ensureExcelJs(){ return docXlsxDep().then(function(m){ return m.ensureExcelJs(); }); }
function excelToSnapshot(buf, opts){ return docXlsxDep().then(function(m){ return m.excelToSnapshot(buf, opts); }); }
function snapshotToExcel(snapshot){ return docXlsxDep().then(function(m){ return m.snapshotToExcel(snapshot); }); }
function normalizeImportedHtml(text){ return docHtmlImportDep().then(function(m){ return m.normalizeImportedHtml(text); }); }

/* 需求池模块 500KB：文档目录用不到它，静态引入会让「进文档视图」多等一轮下载与编译，
   改成点击关联需求时再加载 */
function openDemandDetailByIdLazy(id){
  if(!id) return;
  import("./demands.js").then(function(m){ m.openDemandDetailById(id); }).catch(function(){});
}

var reqDocList = [];
var reqDocDirty = false;
var reqDocSaving = false;
var reqDocSavePromise = null;
/* 自动保存：输入停顿 2.5s 落库。按钮只在失败/冲突/新建时出现，平时只显示状态文字 */
var reqDocAutoTimer = null;
var reqDocAutoHardTimer = null;
var reqDocAutoRetryTimer = null;
var reqDocAutoRetryDelay = 0;
var reqDocAutoBlocked = false;
var reqDocAutoErrorToasted = false;
var reqDocSaveState = "idle";   /* idle | new | noTitle | typing | saving | saved | error | offline | conflict | readonly */
var reqDocLastSavedTs = 0;
/* 本轮编辑是否已有一次保存落库：首次自动保存照常留历史，之后才静默，避免版本记录被逐条刷掉 */
var reqDocSessionSaved = false;
var reqDocNetBound = false;
/* 被路由守卫拦下时记住目标视图，保存/放弃后继续跳转 */
var reqDocPendingView = null;
/* 编辑页面包屑点了某一层：关闭编辑器（含未保存确认）后回到文档列表的该层级 */
var reqDocPendingNav = null;
/* 从项目页「管理文档」进入时携带的项目筛选；为空表示不过滤 */
var reqDocReqFilter = null;
/* 文档快筛范围：all 全部 / mine 我负责的（负责人是我）/ watch 我关注的 */
var reqDocScope = "all";
var reqDocDraftOnly = false;
/* 只看有未解决评论的文档：与范围/草稿筛选叠加，纯前端过滤（列表已全量取回） */
var reqDocUnresolvedOnly = false;
/* setContents 会触发 SunEditor 的 onChange：灌正文期间先压住，避免刚打开就显示「有未保存的修改」 */
var reqDocSuppressChange = false;
var reqEditor = null;
/* 在线文档视图（Univer）：与 SunEditor 互斥，同一时刻只挂载一个 */
var reqUniverView = null;
var reqUniverSeq = 0;
/* 读时升级：老文档（markdown / html）在内存里转成快照，首次保存才落库 */
var reqDocUpgradedFrom = "";
var reqDocUpgradePromise = null;
/* 表格视图（Univer 工作簿）：同样与另外两个编辑器互斥 */
var reqSheetView = null;
var reqSheetSeq = 0;
var reqCollapsed = {};
var reqDocCollapsedDocs = {};
/* 文档分类树（独立分类表 doc_category）：扁平缓存 + 分类折叠态 + 最近一次构建的分组模型（右键菜单按 id 查节点用） */
var docCategories = null;
var docCategoriesLoaded = false;
var reqDocCollapsedCats = {};
var reqDocGroupsCache = [];
var editingDocId = null;
var reqDocOpenSeq = 0;
var mdMode = "split";
var mdLibPromise = null;
var mdRenderTimer = null;
var mdPreviewSeq = 0;
/* 进入分屏时让预览先对齐到源码当前滚动位置（只生效一次） */
var mdAlignPreviewToEditor = false;
/* 阅读页按「文档 + 版本」缓存已清洗/装饰的正文片段，返回时只克隆，不再重复解析 */
var reqDocRenderCache = [];
var REQ_DOC_RENDER_CACHE_MAX = 4;
var REQ_DOC_RENDER_CACHE_MAX_CHARS = 2 * 1024 * 1024;
var rrdRenderSeq = 0;
/* 新阅读的只读 Vditor 实例：换文档 / 进编辑 / 退出编辑前都要显式销毁 */
var rrdVditorRead = null;
var editingMeta = { title: "", reqId: "", status: "draft", format: "markdown", docType: "other", parentId: "", categoryId: "", publishedAt: null, ownerUserId: "", visibility: "team", following: false };
var reqDocReadOnly = false;
/* 编辑页能否评论：交互权限口径，可写项目或可测试项目都算（与阅读侧栏 rrdCanComment 一致） */
var reqDocCanComment = false;
var REQ_DOC_SEC_FOLD_KEY = "ds.reqDocSecFold";
/* 结构操作锁定：正文可编辑，但删除/可见范围/发布仍限负责人或空间管理员 */
var reqDocOwnerLocked = false;
/* 分享面板当前操作的文档：阅读页权限气泡和编辑页「分享」共用一套弹窗 */
var reqDocShareDocId = null;
/* 面板读的是哪份文档：编辑页用 editingMeta，阅读页传入列表里的那份 */
var reqDocShareMeta = null;
/* 阅读页只能管理链接，不显示发布 / 通知页签 */
var reqDocShareFromReader = false;
var reqDocNotifyReady = false;
var docTemplatesCache = null;
/* 新建文档：选中文件后先解析成预览，点「新建并编辑」时直接写入这份内容，避免二次转换 */
var newReqDocParsed = null;
var newReqDocParseSeq = 0;
/* 文档可见范围（照用例分组三档）：仅约束已发布文档；rrdDocDetail 保存最近打开详情，供权限面板回显名单 */
var DOC_VIS_MAX = 50;
var DOC_VIS_META = {
  team: { name: "团队共享", desc: "能看到本项目（空间级文档则为空间）的成员都能阅读；可生成公开只读链接。" },
  members: { name: "指定成员", desc: "仅负责人和勾选的成员可见，最多 50 人；不可生成分享链接。" },
  personal: { name: "仅自己", desc: "只有负责人可见，空间管理员也不可见；不可生成分享链接。" }
};
var docVisPickers = Object.create(null);
var rrdDocDetail = null;
/* 阅读页文档内查找：命中文本用 <mark> 包起来，关闭时还原原文 */
var rrdFindHits = [], rrdFindIdx = -1, rrdFindQuery = "", rrdFindSaving = false;
/** 只读文档：隐藏保存/删除/新建工作项/AI/导入/历史恢复，正文与元数据不可编辑 */
function applyReqDocReadOnly(on){
  /* 分享按项目可写：正文只读时隐藏，结构锁定（非负责人）不影响分享入口 */
  var hideShare = on;
  ["reqDocSave", "reqDocAddTask", "reqDocAiSplit", "reqDocAiAudit", "reqDocAiCases", "reqDocImport", "reqDocHistory", "reqDocPublish", "reqDocShare"].forEach(function(id){
    var b = $(id);
    if(b) b.style.display = (id === "reqDocShare" ? hideShare : on) ? "none" : "";
  });
  /* 删除是结构操作：正文可编辑的非负责人也看不到入口 */
  var del = $("reqDocDelete");
  if(del) del.style.display = (on || reqDocOwnerLocked) ? "none" : "";
  /* 代码块只对富文本有意义；Markdown 直接写围栏，表格 / 在线文档没有 pre */
  var codeBtn = $("reqDocCodeBtn");
  if(codeBtn) codeBtn.style.display = (on || editingMeta.format !== "html") ? "none" : "";
  /* 站内引用要写入 data-hg-ref / hgdoc://，只有富文本与 Markdown 通道支持 */
  var refBtn = $("reqDocRefBtn");
  if(refBtn){
    var refOk = editingMeta.format === "html" || editingMeta.format === "markdown";
    refBtn.style.display = (on || !refOk) ? "none" : "";
    refBtn.title = refOk ? "在正文中引用另一篇文档，保存后双方出现「引用 / 被引用」"
      : "在线文档与表格暂不支持插入站内引用";
  }
  if(on){ hideReqCodeChip(); closeReqCodeMenu(); }
  ["reqDocType", "reqDocParent"].forEach(function(id){
    var el = $(id);
    if(el) el.disabled = on;
  });
  var titleInput = $("reqDocTitle");
  if(titleInput){
    titleInput.disabled = on;
    var roDoc = on ? docLeaseCurrentDoc(editingDocId) : null;
    titleInput.title = on ? (roDoc ? docEditDeniedMsg(roDoc) : "你对该项目只有查看权限") : "文档标题（修改后自动保存）";
  }
  /* 分类下拉：只读时禁用；可写时也要看该范围有没有分类（无分类仍禁用，避免空下拉误导） */
  var catSel = $("reqDocCategory");
  if(catSel){
    var catScope = editingMeta.reqId || "";
    var hasCats = (docCategories || []).some(function(c){ return (c.reqId || "") === catScope; });
    catSel.disabled = on || !hasCats;
  }
  var md = $("reqDocMdCanvas");
  if(md) md.readOnly = on;
  if(reqEditor){
    if(on) reqEditor.disable(); else reqEditor.enable();
  }
  if(reqUniverView){
    try{ reqUniverView.setReadOnly(on); }catch(e){ /* 视图切换中 */ }
  }
  if(reqSheetView){
    try{ reqSheetView.setReadOnly(on); }catch(e){ /* 视图切换中 */ }
  }
  if(on){
    setReqDocSaveState("readonly");
    closeReqDocSlash();
    reqDocRailHide();
    reqDocVdBlockChromeHide();
  }
  syncReqDocAiVisibility();
  syncReqDocInsertMenu();
  syncReqDocInfoRows();
}
function reqDocElHidden(el){ return !el || el.hidden || el.style.display === "none"; }
/* 「更多」里的插入项都不可用时，收掉它们上方那条分隔线，避免菜单顶部留下空行 */
function syncReqDocInsertMenu(){
  var sep = $("reqDocInsertSep");
  if(sep) sep.hidden = reqDocElHidden($("reqDocCodeBtn")) && reqDocElHidden($("reqDocRefBtn"));
  /* 撤销 / 重做只对在线文档有意义：富文本编辑器自带工具条，表格有独立撤销 */
  var univer = editingMeta.format === "univer" && !reqDocReadOnly;
  ["reqDocUndo", "reqDocRedo"].forEach(function(id){
    var b = $(id);
    if(b) b.hidden = !univer;
  });
  var usep = $("reqDocUndoSep");
  if(usep) usep.hidden = !univer;
}
/* 「文档信息」浮层里的设置行：按格式与权限整行显隐，底部连分隔线一起收 */
function syncReqDocInfoRows(format){
  var fmt = format || (editingMeta && editingMeta.format) || "html";
  var zoomRow = $("reqDocZoomRow");
  /* 正文缩放只作用于 DOM 排版；Univer / 表格画布自带缩放，再套 CSS zoom 会错位指针坐标 */
  if(zoomRow) zoomRow.hidden = fmt === "univer" || fmt === "sheet";
  /* 粘贴纯文本只作用于旧富文本编辑器 */
  var pasteRow = $("reqDocPastePlainRow");
  if(pasteRow) pasteRow.hidden = !(fmt === "html" && !reqDocReadOnly);
  var sep = $("reqDocInfoSettingSep");
  if(sep) sep.hidden = reqDocElHidden(zoomRow) && reqDocElHidden(pasteRow);
}
function refreshReqDocInfoPop(){
  var vis = $("reqDocInfoVis");
  if(vis) vis.textContent = docVisName(editingMeta.visibility);
  var owner = $("reqDocInfoOwner");
  if(owner) owner.textContent = editingMeta.owner || "—";
  var upd = $("reqDocInfoUpdated");
  if(upd) upd.textContent = editingMeta.updatedAt ? fmtTs(editingMeta.updatedAt) : "尚未保存";
}
/* 折叠分区里只剩隐藏输入框：跳转动作前先展开，并清掉本地折叠记忆 */
function unfoldReqDocSection(key){
  var section = document.querySelector('#reqDocEditPage section[data-sec="' + key + '"]');
  if(section && section.classList.contains("folded")){
    section.classList.remove("folded");
    var btn = section.querySelector(".reqdoc-sec-fold");
    if(btn) btn.setAttribute("aria-expanded", "true");
  }
  try{
    var s = JSON.parse(localStorage.getItem(REQ_DOC_SEC_FOLD_KEY) || "{}") || {};
    if(s[key] !== false){
      s[key] = false;
      localStorage.setItem(REQ_DOC_SEC_FOLD_KEY, JSON.stringify(s));
    }
  }catch(e){ /* 存不下不影响展开 */ }
}
/* AI 菜单项可能因只读 / 空间级文档 / 能力不可用被隐藏：全隐藏时收起整颗 AI 按钮，避免点开是空菜单 */
function syncReqDocAiVisibility(){
  var menu = $("reqDocAiMenu");
  if(!menu) return;
  var wrap = menu.closest(".reqdoc-ai");
  if(!wrap) return;
  var any = Array.prototype.some.call(menu.querySelectorAll(".menu-item"), function(el){
    return !el.hidden && el.style.display !== "none";
  });
  wrap.style.display = any ? "" : "none";
}
function fillDocTypeSelect(id, selected){
  var sel = $(id);
  if(!sel) return;
  decorateOptionSelect(sel, "doc_type", { value: selected || "" });
}
function reqDocNameById(id){
  if(!id) return null;
  for(var i = 0; i < reqDocList.length; i++) if(reqDocList[i].id === id) return reqDocList[i].title;
  return null;
}
function reqDocStatusLabel(s){
  if(s === "active") return "进行中";
  if(s === "done") return "已完成";
  if(s === "draft") return "草稿";
  /* 历史数据可能出现非法状态：不冒充草稿，避免与「已发布」徽标自相矛盾 */
  return "未设置";
}
function reqDocProjectName(reqId){
  if(!reqId) return "空间文档";
  for(var i = 0; i < rt.reqList.length; i++) if(rt.reqList[i].id === reqId) return rt.reqList[i].name;
  for(var j = 0; j < reqDocList.length; j++) if(reqDocList[j].reqId === reqId && reqDocList[j].reqName) return reqDocList[j].reqName;
  return "未归属项目";
}
function isMarkdownDoc(){
  return editingMeta.format === "markdown";
}
/* 在线文档（Univer 快照）：content 存快照 JSON，编辑/阅读都走 core/doc-editor 挂载 */
function isUniverDoc(){
  return editingMeta.format === "univer";
}
/* 表格（Univer 工作簿快照）：正文存 sheetContent，编辑/阅读走 core/sheet-editor */
function isSheetDoc(){
  return editingMeta.format === "sheet";
}
function docFormatLabel(format){
  /* 用户侧只有「文档 / 表格」两种；md / html 等只是内部存储与迁移细节 */
  if(format === "sheet") return "表格";
  return "文档";
}
/* 服务端 format 归一化：未知格式一律按旧富文本（html）处理，避免历史脏数据打不开 */
function docFormatOf(format){
  if(format === "markdown") return "markdown";
  if(format === "univer") return "univer";
  if(format === "sheet") return "sheet";
  return "html";
}
/* 详情接口把表格正文放在 sheetContent，其余格式读 content */
function docBodyOf(doc){
  if(!doc) return "";
  return docFormatOf(doc.format) === "sheet" ? (doc.sheetContent || "") : (doc.content || "");
}
/** 表格快照 JSON 解析：结构不对按空表处理，避免一份脏数据把编辑页卡死 */
function parseSheetSnapshot(content){
  if(!content) return null;
  if(typeof content === "object") return content.sheets ? content : null;
  try{
    var parsed = JSON.parse(content);
    return parsed && parsed.sheets && parsed.sheetOrder ? parsed : null;
  }catch(e){
    return null;
  }
}
/* 列表里的格式小标：表格单独标出；其余格式对用户都是「文档」，不再区分 Markdown / HTML */
function fmtChipHTML(format){
  if(format === "sheet") return '<span class="rs-fmt-html" title="表格">表格</span>';
  return "";
}
function showEl(el, on){
  if(!el) return;
  if(on){
    el.removeAttribute("hidden");
    el.style.display = "";
  }else{
    el.setAttribute("hidden", "");
    el.style.display = "none";
  }
}
function mdModePref(){
  try{
    var v = localStorage.getItem("ds.reqMdMode");
    return v === "edit" || v === "preview" ? v : "split";
  }catch(e){ return "split"; }
}
var editorPromise = null;
/* 富文本编辑器库随 ensureEditor 按需加载；后续 create/bind/图片回填都复用同一个模块引用 */
var sunEditorLib = null;
function loadSunLibrary(){
  return sunEditorDep().then(function(m){ sunEditorLib = m; return m.loadSunEditor(); });
}
function ensureEditor(){
  if(reqEditor) return Promise.resolve(reqEditor);
  if(!$("reqDocCanvas")) return Promise.resolve(null);
  if(editorPromise) return editorPromise;
  editorPromise = loadSunLibrary().then(function(){
    /* 加载期间用户已经退出编辑页：不要对着隐藏容器创建（尺寸会算成 0） */
    if(!$("reqDocEditPage") || $("reqDocEditPage").hidden){
      editorPromise = null;
      return null;
    }
    reqEditor = sunEditorLib.createSunEditor("reqDocCanvas", {
      lang: window.SUNEDITOR_LANG.zh_cn,
      buttonList: [
        ["undo", "redo"],
        ["formatBlock", "font", "fontSize"],
        ["bold", "underline", "italic", "strike"],
        ["fontColor", "hiliteColor"],
        ["align", "list", "lineHeight"],
        ["outdent", "indent"],
        ["table", "link", "image"],
        ["horizontalRule"],
        ["removeFormat"],
        ["codeView"]
      ],
      mode: "classic",
      /* auto：不内滚，内容多高就多高，靠外层整页滚动 */
      height: "auto",
      minHeight: "360px",
      placeholder: "在这里写文档：目标、方案、说明…",
      charCounter: false,
      resizingBar: false,
      showPathLabel: false,
      imageUploadSizeLimit: 3 * 1024 * 1024
    });
    sunEditorLib.bindEditorEvents(reqEditor, {
      onImageUploadBefore: uploadReqDocImage,
      onImageUpload: function(targetImg){
        var page = $("reqDocEditPage");
        if(fitInsertedImage(targetImg, page ? page.querySelector(".sun-editor-editable") : null)) notifyResizeHint();
      },
      onChange: function(){
        if(reqDocSuppressChange) return;
        /* 程序化回填可能晚于抑制窗口触发 onChange：与基线一致就不算用户修改。
           已脏后不再比：大正文（内嵌图片）每次按键都全量序列化会明显卡顿 */
        if(!reqDocDirty && reqEditorBaseline != null && reqEditor.getContents(true) === reqEditorBaseline) return;
        markReqDocDirty();
        scheduleDraftSave();
        scheduleTocRebuild();
      },
      /* 粘贴纯文本：把网页 / 微信粘贴进来的富文本换成转义后的纯文本；截图走剪贴板文件，不受影响 */
      onPaste: function(e){
        if(!reqDocPastePlainPref()) return;
        var cd = e.clipboardData;
        if(!cd) return;
        if(cd.files && cd.files.length) return;
        var text = cd.getData("text/plain");
        if(!text) return;
        return esc(text).replace(/\r\n?/g, "\n").replace(/\n/g, "<br>");
      }
    });
    rdaBindEditorSelection();
    attachEmojiButton($("reqDocCanvas"), reqEditor);
    return reqEditor;
  }).catch(function(e){
    editorPromise = null;
    throw e;
  });
  return editorPromise;
}
/* 正文图片在库里存站内相对路径（/api/attachments/...），部署前缀不进数据；
   编辑器/阅读页/历史预览显示时补 appBase，保存与 Word 导出前再剥掉（与任务描述同一口径）。 */
var DOC_IMG_REL = 'src="/api/attachments/';
function reqDocHtmlPadImg(html){
  if(!html || !API.base) return html;
  return html.split(DOC_IMG_REL).join('src="' + API.base + '/api/attachments/');
}
function reqDocHtmlStripImg(html){
  if(!html || !API.base) return html;
  return html.split('src="' + API.base + '/api/attachments/').join(DOC_IMG_REL);
}
/* Markdown 里的图片地址同样是站内相对路径。新阅读（Vditor）直接按 Markdown 渲染，
   相对地址在 /hourglass 前缀下会 404：渲染前补前缀，存回时摘掉。 */
function reqDocMdPadImg(md){
  if(!md || !API.base) return md;
  var s = String(md);
  s = s.split("](/api/attachments/").join("](" + API.base + "/api/attachments/");
  s = s.split(DOC_IMG_REL).join('src="' + API.base + '/api/attachments/');
  return s;
}
function reqDocMdStripImg(md){
  if(!md || !API.base) return md;
  var s = String(md);
  s = s.split("](" + API.base + "/api/attachments/").join("](/api/attachments/");
  s = s.split('src="' + API.base + '/api/attachments/').join(DOC_IMG_REL);
  if(window.location && window.location.origin){
    var org = window.location.origin;
    s = s.split("](" + org + API.base + "/api/attachments/").join("](/api/attachments/");
    s = s.split("](" + org + "/api/attachments/").join("](/api/attachments/");
  }
  return s;
}
/* Univer 快照把图片地址放在 drawings[*].source 等字段里，同样是站内相对路径。
   挂载前补 appBase，取快照保存前剥掉；顺带把历史数据里误存的同源绝对地址收回来。 */
function reqDocSnapPad(snap){
  if(!snap || !API.base) return snap;
  try{
    var s = JSON.stringify(snap);
    var out = s.split('"/api/attachments/').join('"' + API.base + '/api/attachments/');
    return out === s ? snap : JSON.parse(out);
  }catch(e){ return snap; }
}
function reqDocSnapStrip(text){
  if(!text || !API.base) return text;
  var s = String(text);
  s = s.split('"' + API.base + '/api/attachments/').join('"/api/attachments/');
  if(window.location && window.location.origin){
    s = s.split('"' + window.location.origin + API.base + '/api/attachments/').join('"/api/attachments/');
    s = s.split('"' + window.location.origin + '/api/attachments/').join('"/api/attachments/');
  }
  return s;
}
/* 正文图片上传：POST /api/req-docs/{id}/content-images。
   富文本与 Markdown 两个通道共用；先降采样再校验体积，与工作项描述同一套口径。
   返回 { url: 站内相对路径, name, size }。 */
function reqDocUploadContentImage(file, docId, forReader){
  /* 新建文档是先落库再进编辑页，正常流程这里一定已有 id；为空只可能是文档还在加载 */
  var targetId = docId || editingDocId;
  if(!targetId) return Promise.reject(new Error("文档正在加载，请稍候再插入图片"));
  if(reqDocReadOnly && !forReader) return Promise.reject(new Error("你对该文档没有编辑权限"));
  return shrinkImageFile(file).then(function(shrunk){
    var f = shrunk || file;
    if(f.size > 3 * 1024 * 1024) throw new Error("图片超过 3MB，未上传");
    var fd = new FormData();
    fd.append("file", f);
    var url = API.url("/api/req-docs/" + encodeURIComponent(targetId) + "/content-images" +
      (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      /* 带客户端标识：服务端会给自己也广播「文档已变更」，没有它会误触发重载把正在粘贴的图片冲掉 */
      headers: { "X-XSRF-TOKEN": csrfCookie(), "X-Client-Id": window.DS_CLIENT_ID || "" },
      body: fd
    }).then(function(res){
      if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
      return res.json().catch(function(){ return null; });
    }).then(function(json){
      if(json && json.code === 0 && json.data && json.data.url){
        return { url: json.data.url, name: json.data.filename || f.name, size: f.size };
      }
      throw new Error((json && json.message) || "图片上传失败");
    });
  });
}
function uploadReqDocImage(info, handler, $){
  var f = info.files && info.files[0];
  if(!f) return false;
  reqDocUploadContentImage(f).then(function(img){
    if(sunEditorLib) sunEditorLib.imageUploadResult($, info, { result: [{ url: API.url(img.url), name: img.name, size: img.size }] });
  }).catch(function(ex){
    toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
  });
  return false;
}
/* ===================== Markdown 正文插图 =====================
   粘贴截图 / 拖入图片 / 工具条选图三条入口，统一上传为文档附件后
   在光标处插入 ![名称](/api/attachments/{id}/download)。 */
var MD_IMAGE_RE = /\.(png|jpe?g|gif|webp)$/i;
function isMdImageFile(f){
  return !!f && (MD_IMAGE_RE.test(f.name || "") || /^image\/(png|jpeg|gif|webp)$/i.test(f.type || ""));
}
function mdImageSnippet(img){
  var alt = String(img.name || "图片").replace(/[[\]()\r\n]/g, " ").replace(/\s+/g, " ").trim() || "图片";
  return "![" + alt + "](" + img.url + ")";
}
/* 按光标位置插入，图片块前后补空行，避免和已有段落粘在同一行 */
function insertMdSnippets(snippets){
  var ta = $("reqDocMdCanvas");
  if(!ta || !snippets.length) return;
  /* 预览态看不到光标，切回分屏并插到末尾，避免落到文档开头 */
  var fromPreview = mdMode === "preview";
  if(fromPreview) setMdMode("split", true);
  var text = snippets.join("\n\n");
  var start = ta.selectionStart, end = ta.selectionEnd;
  if(fromPreview || typeof start !== "number"){ start = end = ta.value.length; }
  var before = ta.value.slice(0, start);
  var after = ta.value.slice(end);
  var pre = before && !/\n\n$/.test(before) ? (/\n$/.test(before) ? "\n" : "\n\n") : "";
  var post = after && !/^\n/.test(after) ? "\n\n" : "";
  var payload = pre + text + post;
  ta.focus();
  ta.setSelectionRange(start, end);
  var inserted = false;
  try{ inserted = document.execCommand("insertText", false, payload); }catch(e){ inserted = false; }
  if(!inserted){
    ta.setRangeText(payload, start, end, "end");
    ta.scrollTop = ta.scrollHeight;
  }
  /* execCommand 不一定触发 input：显式派发一次保证脏态/草稿/预览同步 */
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
function insertMdImages(files){
  if(reqDocReadOnly){ toast("你对该文档没有编辑权限", "warn"); return; }
  var list = Array.prototype.slice.call(files || []);
  var imgs = list.filter(isMdImageFile);
  if(!imgs.length){ toast("只能插入图片（png / jpg / gif / webp）", "warn"); return; }
  if(imgs.length < list.length) toast("已忽略 " + (list.length - imgs.length) + " 个非图片文件", "warn");
  if(!editingDocId){ toast("文档正在加载，请稍候再插入图片", "warn"); return; }
  var docId = editingDocId;
  toast("正在上传图片…", "info");
  Promise.all(imgs.map(function(f){
    return reqDocUploadContentImage(f).catch(function(ex){
      toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
      return null;
    });
  })).then(function(uploaded){
    var ok = uploaded.filter(Boolean);
    if(!ok.length) return;
    /* 上传期间切了文档：不要往别的正文里插 */
    if(editingDocId !== docId){
      toast("已切换文档，图片未插入", "warn");
      return;
    }
    insertMdSnippets(ok.map(mdImageSnippet));
    toast("已插入 " + ok.length + " 张图片，将自动保存", "fs");
  });
}
/* ===================== Markdown 图片尺寸 =====================
   分屏/预览里点图片弹出宽度工具条；写回源码为 <img ... width="N">，
   Markdown 预览、阅读页、分享页、Word 导出都按 HTML 标签识别。
   只改被点的那一处：按「图片地址 + 同址第几张」定位源码片段。 */
var mdImgPanel = null;
var mdImgPanelState = null;
function mdImgSrcKey(url){
  var u = String(url || "");
  if(API.base && u.indexOf(API.base + "/") === 0) u = u.slice(API.base.length);
  return u;
}
/* 图片源码可能出现在代码块、行内代码、HTML 注释里，这些位置不参与定位 */
function mdSkippedRanges(src){
  var ranges = [], fence = null, fenceStart = 0, pos = 0;
  var lines = src.split("\n");
  for(var i = 0; i < lines.length; i++){
    var line = lines[i];
    var m = /^\s{0,3}(```+|~~~+)/.exec(line);
    if(fence){
      if(m && m[1].charAt(0) === fence.charAt(0) && m[1].length >= fence.length){
        ranges.push({ start: fenceStart, end: pos + line.length });
        fence = null;
      }
    }else if(m){
      fence = m[1];
      fenceStart = pos;
    }
    pos += line.length + 1;
  }
  if(fence) ranges.push({ start: fenceStart, end: src.length });
  var re = /`[^`\n]*`/g, mm;
  while((mm = re.exec(src))) ranges.push({ start: mm.index, end: mm.index + mm[0].length });
  re = /<!--[\s\S]*?-->/g;
  while((mm = re.exec(src))) ranges.push({ start: mm.index, end: mm.index + mm[0].length });
  return ranges;
}
function mdInSkipped(ranges, at){
  for(var i = 0; i < ranges.length; i++){
    if(at >= ranges[i].start && at < ranges[i].end) return true;
  }
  return false;
}
function htmlImgAttrs(tag){
  function attr(name){
    var m = new RegExp("\\b" + name + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i").exec(tag);
    return m ? (m[2] != null ? m[2] : (m[3] != null ? m[3] : m[4])) : "";
  }
  return { src: attr("src"), alt: attr("alt"), width: parseInt(attr("width"), 10) || null };
}
function mdImageSpans(src){
  var spans = [], re, mm;
  re = /!\[([^\]\n]*)\]\(\s*(?:<([^>\s]+)>|([^)\s]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
  while((mm = re.exec(src))){
    spans.push({
      start: mm.index, end: mm.index + mm[0].length, text: mm[0], kind: "md",
      url: mm[2] || mm[3] || "", alt: mm[1] || "", width: null
    });
  }
  re = /<img\b[^>]*>/gi;
  while((mm = re.exec(src))){
    var a = htmlImgAttrs(mm[0]);
    if(!a.src) continue;
    spans.push({ start: mm.index, end: mm.index + mm[0].length, text: mm[0], kind: "html",
      url: a.src, alt: a.alt, width: a.width });
  }
  var skip = mdSkippedRanges(src);
  spans = spans.filter(function(s){ return !mdInSkipped(skip, s.start); });
  spans.sort(function(a, b){ return a.start - b.start; });
  return spans;
}
/* width 为 null 表示恢复原图；返回 null 说明当前源码无需改动 */
function mdImageReplaceText(span, width){
  if(span.kind === "md"){
    if(width == null) return null;
    return '<img src="' + esc(span.url) + '" alt="' + esc(span.alt || "") + '" width="' + width + '">';
  }
  var tag = span.text;
  if(width == null){
    var stripped = tag.replace(/\s+width\s*=\s*(?:"\d+"|'\d+'|\d+)(?=\s|\/?>)/i, "");
    return stripped === tag ? null : stripped;
  }
  if(/\bwidth\s*=\s*(?:"\d+"|'\d+'|\d+)/i.test(tag)){
    return tag.replace(/(\bwidth\s*=\s*)(?:"\d+"|'\d+'|\d+)/i, '$1"' + width + '"');
  }
  return tag.replace(/(\s*)(\/?>)$/, ' width="' + width + '"$1$2');
}
/* 预览态 textarea 隐藏、无光标：直接替换文本，不依赖 execCommand */
function writeMdSourceRange(start, end, text){
  var ta = $("reqDocMdCanvas");
  if(!ta) return false;
  var done = false;
  if(mdMode !== "preview"){
    ta.focus();
    ta.setSelectionRange(start, end);
    try{ done = document.execCommand("insertText", false, text); }catch(e){ done = false; }
  }
  if(!done) ta.setRangeText(text, start, end, "end");
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}
function applyMdImageWidth(width){
  var state = mdImgPanelState;
  var ta = $("reqDocMdCanvas");
  if(!state || !ta){ closeMdImageSizePanel(); return; }
  var same = mdImageSpans(ta.value).filter(function(s){ return mdImgSrcKey(s.url) === state.key; });
  var span = same[state.occ] || same[0];
  if(!span){
    toast("没找到这张图片的源码，可能已被修改", "warn");
    closeMdImageSizePanel();
    return;
  }
  var text = mdImageReplaceText(span, width);
  if(text != null) writeMdSourceRange(span.start, span.end, text);
  closeMdImageSizePanel();
}
function applyMdImageWidthFromInput(){
  if(!mdImgPanel) return;
  var input = mdImgPanel.querySelector("input");
  var n = parseInt(input && input.value, 10);
  if(!isFinite(n) || n < 40 || n > 4000){ toast("宽度请输入 40–4000 之间的整数（px）", "warn"); return; }
  applyMdImageWidth(n);
}
function closeMdImageSizePanel(){
  mdImgPanelState = null;
  if(mdImgPanel) mdImgPanel.hidden = true;
}
function ensureMdImageSizePanel(){
  if(mdImgPanel) return mdImgPanel;
  var el = document.createElement("div");
  el.className = "reqdoc-imgsize";
  el.hidden = true;
  el.innerHTML = '<span class="reqdoc-imgsize-lab">宽度</span>'
    + '<button type="button" data-w="">原图</button>'
    + '<button type="button" data-pct="50">50%</button>'
    + '<button type="button" data-pct="75">75%</button>'
    + '<button type="button" data-pct="100">100%</button>'
    + '<span class="reqdoc-imgsize-custom"><input type="number" min="40" max="4000" step="10" aria-label="自定义宽度（px）"><span>px</span>'
    + '<button type="button" data-apply="">应用</button></span>';
  document.body.appendChild(el);
  el.addEventListener("click", function(e){
    var b = e.target && e.target.closest ? e.target.closest("button") : null;
    if(!b || !mdImgPanelState) return;
    if(b.hasAttribute("data-apply")){ applyMdImageWidthFromInput(); return; }
    if(b.hasAttribute("data-w")){ applyMdImageWidth(null); return; }
    var pct = parseFloat(b.getAttribute("data-pct"));
    if(pct) applyMdImageWidth(Math.max(40, Math.round(mdImgPanelState.fitW * pct / 100)));
  });
  el.addEventListener("keydown", function(e){
    if(e.key !== "Enter") return;
    if(!e.target.matches || !e.target.matches("input")) return;
    e.preventDefault();
    applyMdImageWidthFromInput();
  });
  mdImgPanel = el;
  return el;
}
function openMdImageSizePanel(img){
  if(!img || !isMarkdownDoc() || reqDocReadOnly) return;
  var key = mdImgSrcKey(img.getAttribute("src") || "");
  var box = $("reqDocMdPreview");
  if(!key || !box) return;
  var imgs = box.querySelectorAll("img");
  var occ = 0, hit = -1;
  for(var i = 0; i < imgs.length; i++){
    if(mdImgSrcKey(imgs[i].getAttribute("src") || "") !== key) continue;
    if(imgs[i] === img){ hit = occ; break; }
    occ++;
  }
  if(hit < 0) return;
  /* 百分比按「当前可展示宽度」算：原图比容器窄时不放大，比容器宽时按容器宽 */
  var parent = img.parentElement;
  var boxW = parent ? parent.clientWidth : img.clientWidth;
  var nat = img.naturalWidth || img.clientWidth || boxW;
  var fitW = Math.max(40, Math.min(nat, boxW || nat));
  mdImgPanelState = { key: key, occ: hit, fitW: fitW };
  var el = ensureMdImageSizePanel();
  var input = el.querySelector("input");
  if(input){
    var wAttr = parseInt(img.getAttribute("width"), 10);
    input.value = wAttr > 0 ? wAttr : Math.round(img.clientWidth);
  }
  el.hidden = false;
  var r = img.getBoundingClientRect();
  var pw = el.offsetWidth, ph = el.offsetHeight;
  var top = r.top - ph - 8;
  if(top < 8) top = Math.min(window.innerHeight - ph - 8, r.bottom + 8);
  var left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left));
  el.style.left = left + "px";
  el.style.top = top + "px";
}
var reqDocsLoaded = false;
var reqDocKeyword = "";
/* 灌正文统一走这里：setContents 引起的 onChange 不算用户修改。
   同时记录正文基线，迟到的 onChange 只要与基线一致就忽略。 */
var reqEditorBaseline = null;
function setReqEditorContents(html){
  if(!reqEditor) return;
  reqDocSuppressChange = true;
  try{
    reqEditor.setContents(reqDocHtmlPadImg(html) || "", false);
    reqEditorBaseline = reqEditor.getContents(true);
  }finally{
    reqDocSuppressChange = false;
  }
}
function setReqDocHydrating(on){
  var body = isUniverDoc() ? $("reqDocUniverBody") : (isSheetDoc() ? $("reqDocSheetBody") : $("reqDocRichBody"));
  if(body) body.classList.toggle("is-loading", !!on);
  if($("reqDocSaved") && on){
    $("reqDocSaved").classList.remove("is-saved", "is-dirty");
    $("reqDocSaved").textContent = "编辑器加载中…";
  }
}
/* 卸载在线文档：序号自增让在途的挂载结果自行丢弃 */
function disposeReqUniver(){
  reqUniverSeq++;
  if(reqDocSelbar) reqDocSelbar.hidden = true;
  reqDocSelSnap = null;
  if(reqDocCanvasMenu){ reqDocCanvasMenu.classList.remove("open"); reqDocCanvasMenu.hidden = true; }
  closeReqDocSlash();
  reqDocRailHide();
  reqDocVdBlockChromeHide();
  if(reqUniverView){
    try{ reqUniverView.dispose(); }catch(e){ /* 已销毁 */ }
    reqUniverView = null;
  }
}
function disposeReqSheet(){
  reqSheetSeq++;
  if(reqSheetView){
    try{ reqSheetView.dispose(); }catch(e){ /* 已销毁 */ }
    reqSheetView = null;
  }
}
/* 阅读视图也挂了一个 Univer 工作簿：换文档/离开阅读时先销毁 */
var reqSheetReaderView = null;
function disposeReqSheetReader(){
  hideRrdCellBubble();
  if(reqSheetReaderView){
    try{ reqSheetReaderView.dispose(); }catch(e){ /* 已销毁 */ }
    reqSheetReaderView = null;
  }
}
/* 挂载表格：有快照直接用；新建或旧数据为空时挂一张空白表 */
function mountReqSheet(snapshot){
  var seq = ++reqSheetSeq;
  if(reqSheetView){
    try{ reqSheetView.dispose(); }catch(e){ /* 已销毁 */ }
    reqSheetView = null;
  }
  var box = $("reqDocSheetBody");
  if(!box) return Promise.resolve(null);
  /* 切到表格时清掉上一篇文档的文本选区，避免「引用选中」带上旧内容 */
  reqDocLatestSel = null;
  setReqDocHydrating(true);
  return openSheetView({
    container: box,
    /* 快照里的图片地址是站内相对路径，挂载前补部署前缀，保存时再摘掉 */
    snapshot: reqDocSnapPad(snapshot || blankSnapshot({ filename: editingMeta.title || "表格" })),
    readOnly: reqDocReadOnly,
    onDirty: function(){
      markReqDocDirty();
      scheduleDraftSave();
    },
    /* 粘贴截图：先上传为附件，快照里只存 URL；失败则跳过该图，不把 base64 塞进表格 */
    onUploadImage: function(file){
      if(reqDocReadOnly || !editingDocId) return Promise.resolve(null);
      return reqDocUploadContentImage(file).then(function(img){
        return { url: API.url(img.url), name: img.name };
      }).catch(function(ex){
        toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
        return null;
      });
    },
    /* 单元格内 @ 候选：未保存的新文档还没有 id，拿不到可见成员，退化为手输 */
    mention: {
      canOpen: function(){ return !reqDocReadOnly && !!editingDocId; },
      excludeUserId: function(){ return rt.currentUser && rt.currentUser.id; },
      loadMembers: function(){
        var docId = editingDocId;
        if(!docId) return Promise.reject(new Error("文档尚未保存"));
        return API.get("/api/req-docs/" + encodeURIComponent(docId) + "/mention-candidates");
      }
    }
  }).then(function(view){
    if(seq !== reqSheetSeq){
      try{ view.dispose(); }catch(e){ /* 已销毁 */ }
      return null;
    }
    reqSheetView = view;
    setReqDocHydrating(false);
    reqDocDirty = false;
    refreshReqDocSavedText();
    updateReqDocCount();
    applyReqDocReadOnly(reqDocReadOnly);
    return view;
  }).catch(function(ex){
    if(seq === reqSheetSeq){
      setReqDocHydrating(false);
      refreshReqDocSavedText();
      toast(ex.message || "表格编辑器加载失败", "bad");
    }
    return null;
  });
}
/* 挂载在线文档：有快照直接用；没有快照时按 html 现场转换（旧 html 正文 / 导入文件） */
function mountReqUniver(snapshot, html){
  var seq = ++reqUniverSeq;
  snapshot = reqDocSnapPad(snapshot);
  if(reqUniverView){
    try{ reqUniverView.dispose(); }catch(e){ /* 已销毁 */ }
    reqUniverView = null;
  }
  var box = $("reqDocUniverBody");
  if(!box) return Promise.resolve(null);
  setReqDocHydrating(true);
  return docEditorDep().then(function(ed){
    return ed.openDocView({
    container: box,
    snapshot: snapshot || null,
    html: html || "",
    title: editingMeta.title || "文档",
    readOnly: reqDocReadOnly,
    /* 粘贴截图：先上传为附件，快照里存 URL；失败则跳过该图，不把 base64 塞进正文 */
    onPasteImage: function(file){
      if(reqDocReadOnly || !editingDocId) return Promise.resolve(null);
      return reqDocUploadContentImage(file).then(function(img){
        return { url: API.url(img.url), name: img.name };
      }).catch(function(ex){
        toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
        return null;
      });
    },
    onDirty: function(){
      markReqDocDirty();
      scheduleDraftSave();
      scheduleTocRebuild();
    },
    /* 点击正文里的站内深链：在应用内打开目标文档，不交给浏览器 */
    onOpenDocRef: function(id){
      openReqDocLinkTarget(id);
    }
    });
  }).then(function(view){
    if(seq !== reqUniverSeq){
      try{ view.dispose(); }catch(e){ /* 已销毁 */ }
      return null;
    }
    reqUniverView = view;
    bindReqDocCanvasTools();
    setReqDocHydrating(false);
    reqDocDirty = false;
    refreshReqDocSavedText();
    updateReqDocCount();
    tocActive = null;
    rebuildToc();
    applyReqDocReadOnly(reqDocReadOnly);
    /* 评论可能比正文先加载完：编辑器就绪后补一次锚点高亮 */
    syncReqDocCommentDecorations();
    return view;
  }).catch(function(ex){
    if(seq === reqUniverSeq){
      setReqDocHydrating(false);
      refreshReqDocSavedText();
      toast(ex.message || "文档编辑器加载失败", "bad");
    }
    return null;
  });
}
var reqDocFetchSeq = 0;
/* 搜索结果单独存放：reqDocList 保持全量（任务表单的文档下拉等消费方需要全量） */
var reqDocSearchList = null;
/* 列表加载失败：与「真的没有文档」区分，保留旧数据并提供重试 */
var reqDocsError = null;
/* 进行中的文档列表请求：同一关键词只发一次 */
var reqDocLoadPending = null;
/* 最近一次成功加载的时间：进视图的新鲜度判断与 SSE 合并窗口都用它 */
var reqDocFetchedAt = 0;
/* 视图不活跃时收到 reqdoc 变更：只记过期，进视图时再拉，不在后台白拉 85KB */
var reqDocServerStale = false;
var reqDocSseTimer = 0;
var REQ_DOC_SSE_GAP = 5000;
function fetchReqDocs(kw, refreshFull){
  var seq = ++reqDocFetchSeq;
  if(!docCategoriesLoaded) loadDocCategories();
  var main = API.getAllPages("/api/req-docs", kw ? { keyword: kw } : null, { parallel: true });
  /* 搜索结果是子集，写操作后只刷新它会让全量列表（下拉、卡片文档名）停在旧数据；
     force 刷新时顺带取一份全量，打字搜索仍然只发一个请求 */
  var full = (kw && refreshFull) ? API.getAllPages("/api/req-docs", null, { parallel: true }).catch(function(){ return null; }) : null;
  return Promise.all([main, full]).then(function(res){
    if(seq !== reqDocFetchSeq) return;   // 快速连续搜索：丢弃过期响应
    var rows = res[0] || [];
    if(kw){
      reqDocSearchList = rows;
      if(res[1]) reqDocList = res[1];
    }else{
      reqDocList = rows;
      reqDocSearchList = null;
    }
    reqDocsLoaded = true;
    reqDocsError = null;
    reqDocFetchedAt = Date.now();
    reqDocServerStale = false;
    if(activeView === "requirements") renderReqDocMode();
    populateReqDocSelect();
    if(state.board) render({animate:false});
  }).catch(function(ex){
    if(seq !== reqDocFetchSeq) return;
    reqDocsError = ex || new Error("文档加载失败");
    if(activeView === "requirements") renderReqDocMode();
  });
}
function loadReqDocs(force, opts){
  if(reqDocsLoaded && !force) return Promise.resolve(reqDocList);
  /* SSE 驱动的刷新合并到 5 秒窗口：多人同时保存文档时不必每条事件都重拉全量；
     窗口内只记一笔，窗口结束补刷一次，目录与计数最多晚 5 秒 */
  if(force && reqDocsLoaded && opts && opts.sse){
    var wait = REQ_DOC_SSE_GAP - (Date.now() - (reqDocFetchedAt || 0));
    if(wait > 0){
      if(!reqDocSseTimer){
        reqDocSseTimer = setTimeout(function(){
          reqDocSseTimer = 0;
          loadReqDocs(true);
        }, wait);
      }
      return Promise.resolve(reqDocList);
    }
  }
  var kw = reqDocKeyword || "";
  var needFull = !!(kw && force);
  /* 同一批数据的进行中请求：进视图、SSE 刷新、看板懒加载会同时要文档列表，
     各发一次就是白拉一遍全量（每页 85KB），这里复用进行中的那次 */
  var cur = reqDocLoadPending;
  if(cur && cur.kw === kw && (cur.full || !needFull)) return cur.promise;
  var promise = fetchReqDocs(kw, !!force);
  var entry = { kw: kw, full: !kw || !!force, promise: promise };
  reqDocLoadPending = entry;
  var clear = function(){ if(reqDocLoadPending === entry) reqDocLoadPending = null; };
  promise.then(clear, clear);
  return promise;
}
function enterRequirementsView(){
  /* 全局「新建」菜单跨视图创建：#/requirements?new=1 进入即开新建文档弹窗（参数消费一次即清） */
  if(/[?&]new=1(&|$)/.test(String(window.location.hash || ""))){
    try{ window.history.replaceState(null, "", window.location.pathname + window.location.search + "#/requirements"); }catch(e){ /* noop */ }
    loadReqs().then(function(){
      if(activeView === "requirements" && !isReqDocEditing()) openNewReqDocDialog(null);
    });
  }
  fillReqDocProjectSelect();
  loadDocCategories(true);
  ensureRspProjectSets();
  loadReqs().then(function(){
    fillReqDocProjectSelect();
    /* 项目列表到位后重算「新建文档」按钮可见性（树可能先于 reqs 渲染过） */
    if(reqDocsLoaded) renderReqDocMode();
  });
  showReqDocList();
  applyReqDocTabPrefs();
  setReqDocMode(reqDocMode);
  /* 文档列表带「已完成/总工作项」，看板或抽屉里改过任务后必须重新取，否则计数停在旧值。
     视图开着时 reqdoc 事件已即时刷新，离开期间收到变更只记过期标记；
     因此最近 30 秒内刚取过且没有过期标记时直接用缓存，来回切页签不再重拉 85KB */
  var recent = reqDocFetchedAt && (Date.now() - reqDocFetchedAt < 30000);
  var docsReady = loadReqDocs(!recent || reqDocServerStale || !!reqDocsError);
  docsReady.then(function(){ renderReqDocMode(); });
  /* 深链一律落到阅读页（与列表 / 通知 / 全局跳转同一编辑面）；
     列表判存后再开阅读分栏，找不到时给明确错误态而不是“从左侧选择文档” */
  var deepDoc = docDeepLinkId();
  if(deepDoc){
    var h = parseInt(rrdHashParam("h"), 10);
    rrdPendingHead = h >= 0 ? h : -1;
    rrdSkipRestore = false;
    docsReady.then(function(){
      if(activeView !== "requirements" || rrdInline) return;
      if(reqDocById(deepDoc)) rrdOpenDocSurface(deepDoc);
      else openReqDocAfterListMiss(deepDoc);
    });
  }
}
/* ===== READ-1 阅读态列表工具条收敛 =====
   阅读态页头已让位，但列表工具条仍占两行：把模板 / 批量导出 / 视图列表 / 回收站 / 全屏
   收进「更多」，只留范围、筛选、搜索、展示方式与新建，正文首屏多出约一行高度。
   用 DOM 搬移而不是复制按钮，原有事件与弹窗定位全部保持不变；关闭阅读器再原位放回。 */
var rdBarMore = null, rdBarMoreAnchor = null, rdBarMoreNodes = [];
function rdReaderBarRight(){ return document.querySelector("#reqDocListPage > .page-toolbar > .toolbar-right"); }
function rdBarMoreCandidates(right){
  var out = [];
  /* 按 DOM 顺序收集：恢复时也能按原顺序插回 */
  Array.prototype.forEach.call(right.children, function(el){
    if(el.id === "reqDocTplBtn" || el.id === "reqDocBatchBtn" || el.id === "reqDocTrashBtn"
      || el.hasAttribute("data-view-fullscreen")) out.push(el);
    else if(el.classList && el.classList.contains("views-menu-wrap")) out.push(el);
  });
  return out;
}
function syncReaderListBar(){
  var right = rdReaderBarRight();
  if(!right) return;
  var open = document.body.classList.contains("doc-reader-open");
  if(open && !rdBarMore){
    var nodes = rdBarMoreCandidates(right);
    if(!nodes.length) return;
    var details = document.createElement("details");
    details.className = "gantt-more rd-toolbar-more";
    details.innerHTML = '<summary class="btn sm ghost" title="模板、批量导出、视图列表、回收站与全屏">'
      + icon("more", 13) + ' 更多' + icon("caretDown", 12) + '</summary>'
      + '<div class="menu popover rd-toolbar-more-menu"></div>';
    var menu = details.querySelector(".rd-toolbar-more-menu");
    rdBarMoreAnchor = document.createComment("rd-toolbar-more");
    nodes[0].parentNode.insertBefore(rdBarMoreAnchor, nodes[0]);
    nodes.forEach(function(n){ menu.appendChild(n); });
    right.insertBefore(details, document.getElementById("reqDocNew") || null);
    details.addEventListener("click", function(e){
      if(e.target.closest(".rd-toolbar-more-menu .btn")) details.open = false;
    });
    rdBarMore = details;
    rdBarMoreNodes = nodes;
  }else if(!open && rdBarMore){
    var anchor = rdBarMoreAnchor;
    rdBarMoreNodes.forEach(function(n){
      if(anchor && anchor.parentNode) anchor.parentNode.insertBefore(n, anchor);
    });
    if(anchor && anchor.parentNode) anchor.parentNode.removeChild(anchor);
    if(rdBarMore.parentNode) rdBarMore.parentNode.removeChild(rdBarMore);
    rdBarMore = null; rdBarMoreAnchor = null; rdBarMoreNodes = [];
  }
}
syncReaderListBar();
if(window.MutationObserver){
  /* 阅读态开合在 6 处分别 remove/add body 类，统一盯 class 变化，避免漏一处就回不去 */
  new MutationObserver(function(){ syncReaderListBar(); }).observe(document.body, { attributes:true, attributeFilter:["class"] });
}
function showReqDocList(){
  /* 同视图内再点「文档」也要先处理未保存正文，不能直接清空编辑态 */
  if(isReqDocEditing()){ tryCloseReqDocEditor(); return; }
  reqDocOpenSeq++;
  editingDocId = null;
  if(reqDocCommentMention) reqDocCommentMention.reset();
  state.reqDocId = null;
  reqDocDirty = false;
  tocItems = [];
  tocActive = null;
  if($("reqDocEditPage")) $("reqDocEditPage").hidden = true;
  if($("reqDocListPage")) $("reqDocListPage").hidden = false;
}
function reqDocSort(a, b){
  var sa = a.sortOrder || 0, sb = b.sortOrder || 0;
  if(sa !== sb) return sa - sb;
  var ca = a.createdAt || "", cb = b.createdAt || "";
  if(ca !== cb) return ca < cb ? -1 : 1;
  return String(a.title || "").localeCompare(String(b.title || ""), "zh-Hans-CN");
}
function reqDocDescendants(id){
  var out = {};
  if(!id) return out;
  var stack = [id];
  while(stack.length){
    var cur = stack.pop();
    reqDocList.forEach(function(d){
      if(d.parentId === cur && !out[d.id]){
        out[d.id] = true;
        stack.push(d.id);
      }
    });
  }
  return out;
}
/* 某父级下的同项目子文档（parentId 传 null 取根级；空间级文档 reqId 为空，同样只取空间范围），按 sortOrder 排好 */
function reqDocKidsOf(parentId, reqId){
  var out = reqDocList.filter(function(d){
    if((d.reqId || "") !== (reqId || "")) return false;
    return (d.parentId || "") === (parentId || "");
  });
  return out.sort(reqDocSort);
}
/* 某分类下的顶层文档（parentId 为空），拖进目录时按它们重排；带父级的文档不在此调整 */
function reqDocCatTopDocs(catId, reqId){
  return reqDocList.filter(function(d){
    if((d.reqId || "") !== (reqId || "")) return false;
    if((d.categoryId || "") !== (catId || "")) return false;
    return !d.parentId;
  }).sort(reqDocSort);
}
/* 拖拽移动计划：返回要提交给 /api/req-docs/reorder 的 items（含新父级/分类与整组重排的 sortOrder）
   zone：before/after/into/root 只在文档与项目头之间生效；into-cat 表示拖进分类目录，清空上级文档。
   落在其它分类的文档行上同样算跨目录：源文档跟随目标文档所在分类，否则接口虽成功、树里仍留在原目录。
   分类桶内跟着源文档一起显示的子树（同分类）一并改分类，避免移动后子文档被留在旧目录成为孤儿。 */
function reqDocPlanMove(srcId, targetId, zone, catId){
  var src = reqDocById(srcId);
  if(!src) return null;
  var newParentId, newCatId, kids;
  if(zone === "into-cat"){
    if(!catId) return null;
    newParentId = null;
    newCatId = catId;
    kids = reqDocCatTopDocs(catId, src.reqId);
  }else if(zone === "into"){
    var t = reqDocById(targetId);
    if(!t) return null;
    newParentId = t.id;
    newCatId = t.categoryId || "";
    kids = reqDocKidsOf(t.id, src.reqId);
  }else if(zone === "root"){
    /* 项目头回根级只改层级，保持原分类 */
    newParentId = null;
    kids = reqDocKidsOf(null, src.reqId);
  }else{
    var t2 = reqDocById(targetId);
    if(!t2) return null;
    newParentId = t2.parentId || null;
    newCatId = t2.categoryId || "";
    kids = reqDocKidsOf(t2.parentId, src.reqId);
  }
  kids = kids.filter(function(k){ return k.id !== srcId; });
  var idx = kids.length;
  if(zone === "before" || zone === "after"){
    idx = -1;
    for(var i = 0; i < kids.length; i++){
      if(kids[i].id === targetId){ idx = i; break; }
    }
    if(idx < 0) return null;
    if(zone === "after") idx += 1;
  }
  kids.splice(idx, 0, src);
  var srcCat = src.categoryId || "";
  var catChanged = newCatId !== undefined && newCatId !== srcCat;
  var items = [];
  for(var j = 0; j < kids.length; j++){
    var it = { id: kids[j].id, sortOrder: j * 10, parentId: newParentId };
    if((zone === "into-cat" || catChanged) && kids[j].id === srcId) it.categoryId = newCatId;
    items.push(it);
  }
  if(zone === "into-cat" || catChanged){
    var desc = reqDocDescendants(srcId);
    reqDocList.forEach(function(d){
      if(!desc[d.id] || (d.categoryId || "") !== srcCat) return;
      items.push({ id: d.id, sortOrder: d.sortOrder || 0, parentId: d.parentId || null, categoryId: newCatId });
    });
  }
  return items;
}
function reqDocCommentBadgeHTML(r, cls){
  var n = r.unresolvedCommentCount || 0;
  if(!n) return "";
  var total = r.commentCount || n;
  return '<span class="' + (cls || "rr-cmt-badge") + '" title="共 ' + total + ' 条评论，' + n + ' 条未解决">'
    + icon("comment", 11) + (n > 99 ? "99+" : n) + '</span>';
}
function reqDocRowHTML(r, depth, hasChild, collapsed){
  var meta = [esc(docTypeName(r.docType)), esc(r.owner || "—") + " 创建"];
  if(r.createdAt) meta.push(esc(fmtTs(r.createdAt)));
  if(r.status && r.status !== "draft") meta.push("状态：" + reqDocStatusLabel(r.status));
  if(r.taskCount) meta.push(r.doneCount + "/" + r.taskCount + " 工作项");
  /* 标题优先：MD 为默认格式不标注，仅 HTML 例外才标；拖拽/重命名收进行尾悬停浮层，不再常驻占位 */
  var fmtTail = fmtChipHTML(r.format);
  var caret = hasChild
    ? '<span class="rr-caret' + (collapsed ? " collapsed" : "") + '" data-toggle-doc="' + esc(r.id) + '" title="展开/收起子文档">' + icon("chevronDown", 12) + '</span>'
    : '<span class="rr-caret"></span>';
  /* 正文编辑按项目可写；删除/发布等结构操作另有负责人门控（行内只暴露重命名） */
  var acts = canEditReq(r.reqId)
    ? '<span class="rr-acts">' +
        '<span class="rr-drag" title="拖动调整顺序" aria-label="拖动调整顺序">' + icon("grip", 13) + '</span>' +
        '<span class="rr-rename" role="button" title="重命名" aria-label="重命名">' + icon("edit", 12) + '</span>' +
      '</span>'
    : '';
  return '<button class="reqdoc-row rd-depth' + Math.min(depth, 4) + '" type="button" draggable="' + (canEditReq(r.reqId) ? 'true' : 'false') + '" data-reqdoc="' + esc(r.id) + '"' +
    ' data-rr-reqid="' + esc(r.reqId || "") + '"' +
    ' data-rr-depth="' + depth + '">' +
    caret +
    '<span class="rr-main">' +
      '<span class="rr-title">' + esc(r.title) + fmtTail + (r.publishedAt == null ? '<span class="rr-draft">草稿</span>' : '<span class="rr-published">已发布</span>') + docVisChip(r) + reqDocCommentBadgeHTML(r) + '</span>' +
      '<span class="rr-meta">' + meta.join(" · ") + '</span>' +
      (r.excerpt ? '<span class="rr-excerpt">' + esc(r.excerpt) + '</span>' : '') +
    '</span>' +
    acts +
    '<span class="rr-go">' + icon("chevronRight", 14) + '</span>' +
  '</button>';
}
/* ---------- 文档分类树：分组（项目 / 空间）→ 分类（不限层级）→ 文档（保留 parentId 嵌套） ---------- */

function docCatSort(a, b){
  var sa = a.sortOrder || 0, sb = b.sortOrder || 0;
  if(sa !== sb) return sa - sb;
  return String(a.name || "").localeCompare(String(b.name || ""), "zh-Hans-CN");
}
/* 分类一次取回（扁平 DFS，带 reqId 范围与 parentId），前端按范围分组并重建父子关系 */
var docCategoriesSeq = 0;
var docCategoriesPending = null;
/* 写操作后自增：让写之前发出的进行中请求作废，强制刷新不会拿到旧数据 */
var docCategoriesGen = 0;
function invalidateDocCategories(){ docCategoriesGen++; }
function loadDocCategories(force){
  if(docCategoriesLoaded && !force) return Promise.resolve(docCategories || []);
  /* 分类是目录树的一级结构：进视图时列表加载与视图初始化会同时要它。
     进行中的同代请求直接复用，不重复拉；写操作自增代次后，旧请求不再复用 */
  var cur = docCategoriesPending;
  if(cur && cur.gen === docCategoriesGen) return cur.promise;
  var seq = ++docCategoriesSeq;
  var gen = docCategoriesGen;
  var p = API.get("/api/doc-categories").then(function(list){
    if(seq !== docCategoriesSeq) return docCategories || [];   /* 已有更新的请求，丢弃过期响应 */
    docCategories = list || [];
    docCategoriesLoaded = true;
    if(activeView === "requirements"){
      renderReqDocMode();
      /* 分类晚于编辑页加载：路径里的分类名与可点层级要补上 */
      if(isReqDocEditorOpen()) renderReqDocEditCrumb();
    }
    return docCategories;
  }).catch(function(){
    /* 分类加载失败不阻塞文档树：按「无分类」渲染，文档仍落在分组根 */
    if(seq !== docCategoriesSeq) return docCategories || [];
    docCategories = docCategories || [];
    docCategoriesLoaded = true;
    return docCategories;
  });
  docCategoriesPending = { gen: gen, promise: p };
  var clear = function(){ if(docCategoriesPending && docCategoriesPending.promise === p) docCategoriesPending = null; };
  p.then(clear, clear);
  return p;
}
function docCatById(id){
  if(!id || !docCategories) return null;
  for(var i = 0; i < docCategories.length; i++) if(docCategories[i].id === id) return docCategories[i];
  return null;
}
/* 构建分组模型：每组带权限标记与嵌套节点（cat / doc），docCount 为子树文档总数（含嵌套子文档） */
function reqDocBuildTree(rows, search){
  var cats = docCategories || [];
  var groups = [], gIndex = {};
  function ensureGroup(reqId, name, kind){
    var key = reqId || "";
    if(gIndex[key]) return gIndex[key];
    var role = currentRole();
    var g = {
      key: key, reqId: reqId || null, name: name, kind: kind, nodes: [], items: [], docCount: 0,
      writable: reqId ? canEditReq(reqId) : !roleReadOnly(),
      manageCat: reqId ? canEditReq(reqId) : (role === "owner" || role === "admin")
    };
    gIndex[key] = g; groups.push(g); return g;
  }
  var scopeHas = {};
  rows.forEach(function(r){ var k = r.reqId || ""; (scopeHas[k] = scopeHas[k] || {}).docs = true; });
  cats.forEach(function(c){ var k = c.reqId || ""; (scopeHas[k] = scopeHas[k] || {}).cats = true; });
  if(reqDocReqFilter){
    ensureGroup(reqDocReqFilter, reqDocFilterName(reqDocReqFilter), "proj");
  }else{
    var order = {};
    rt.reqList.forEach(function(r, i){ order[r.id] = i; });
    Object.keys(scopeHas).filter(function(k){ return k !== ""; }).sort(function(a, b){
      var oa = order[a] == null ? 9999 : order[a], ob = order[b] == null ? 9999 : order[b];
      return oa - ob;
    }).forEach(function(k){ ensureGroup(k, reqDocProjectName(k), "proj"); });
    /* 空间文档分组常驻（即使暂无文档），便于就地新建空间级分类 / 文档；搜索态只在有命中时出现 */
    if(!search || scopeHas[""]) ensureGroup(null, "空间文档", "space");
  }
  groups.forEach(function(g){
    var scope = g.reqId || "";
    var gCats = cats.filter(function(c){ return (c.reqId || "") === scope; });
    var gDocs = rows.filter(function(r){ return (r.reqId || "") === scope; });
    g.items = gDocs;
    var catIds = {}; gCats.forEach(function(c){ catIds[c.id] = true; });
    var catKids = {};
    gCats.forEach(function(c){
      var pid = c.parentId || "";
      if(pid && catIds[pid]) (catKids[pid] = catKids[pid] || []).push(c);
    });
    var catRoots = gCats.filter(function(c){ var pid = c.parentId || ""; return !pid || !catIds[pid]; });
    /* 文档按 categoryId 归桶；分类不在可见范围时落到分组根桶 */
    var bucket = {};
    gDocs.forEach(function(r){
      var cid = r.categoryId && catIds[r.categoryId] ? r.categoryId : "";
      (bucket[cid] = bucket[cid] || []).push(r);
    });
    function docNodes(list, baseDepth){
      var byId = {}; list.forEach(function(d){ byId[d.id] = d; });
      var kids = {};
      list.forEach(function(d){
        if(d.parentId && byId[d.parentId] && d.parentId !== d.id) (kids[d.parentId] = kids[d.parentId] || []).push(d);
      });
      var roots = list.filter(function(d){ return !(d.parentId && byId[d.parentId] && d.parentId !== d.id); });
      function build(d, depth){
        var ch = (kids[d.id] || []).slice().sort(reqDocSort).map(function(k){ return build(k, depth + 1); });
        return { kind: "doc", id: d.id, doc: d, depth: depth, children: ch,
          docCount: 1 + ch.reduce(function(s, n){ return s + n.docCount; }, 0) };
      }
      return roots.slice().sort(reqDocSort).map(function(d){ return build(d, baseDepth); });
    }
    function catNode(c, depth){
      var subCats = (catKids[c.id] || []).slice().sort(docCatSort).map(function(k){ return catNode(k, depth + 1); });
      var subDocs = docNodes(bucket[c.id] || [], depth + 1);
      var children = subCats.concat(subDocs);
      return { kind: "cat", id: c.id, cat: c, name: c.name, depth: depth, children: children,
        docCount: children.reduce(function(s, n){ return s + n.docCount; }, 0) };
    }
    g.nodes = catRoots.slice().sort(docCatSort).map(function(c){ return catNode(c, 0); })
      .concat(docNodes(bucket[""] || [], 0));
    g.docCount = g.nodes.reduce(function(s, n){ return s + n.docCount; }, 0);
  });
  return groups;
}
/* 遍历模型：分类行 + 文档行共用一套折叠逻辑，两种视图仅行 HTML 不同 */
function reqDocWalkNodes(nodes, g, catHTML, docHTML, q){
  return nodes.map(function(n){
    if(n.kind === "cat"){
      var col = !!reqDocCollapsedCats[n.id];
      return catHTML(n, g, col, q) + (col ? "" : reqDocWalkNodes(n.children, g, catHTML, docHTML, q));
    }
    var colD = !!reqDocCollapsedDocs[n.id];
    return docHTML(n.doc, n.depth, n.children.length > 0, colD, q) +
      (n.children.length && !colD ? reqDocWalkNodes(n.children, g, catHTML, docHTML, q) : "");
  }).join("");
}
/* 搜索态遍历：忽略折叠状态，命中路径全部展开 */
function rspWalkOpen(nodes, g, catHTML, docHTML, q){
  return nodes.map(function(n){
    if(n.kind === "cat"){
      return catHTML(n, g, false, q) + rspWalkOpen(n.children, g, catHTML, docHTML, q);
    }
    return docHTML(n.doc, n.depth, n.children.length > 0, false, q) +
      (n.children.length ? rspWalkOpen(n.children, g, catHTML, docHTML, q) : "");
  }).join("");
}
/* 打开文档时只留它所在的那一条路径：其它项目分组收起，当前分类链与上级文档链展开。
   每篇只自动做一次（rrdTreeAutoFocus），之后手动展开不会被下一次重绘抢回。 */
function maybeAutoCollapseReqDocTree(groups){
  if(!splitDocId || rrdTreeAutoFocus === splitDocId) return;
  /* 分类还没到位时先不折：否则当前文档的分类链无从判断，等分类加载后的重绘再做 */
  if(!docCategoriesLoaded) return;
  var doc = reqDocById(splitDocId);
  if(!doc) return;
  var groupKey = doc.reqId || "";
  reqCollapsed = {};
  (groups || []).forEach(function(g){ if(g.key !== groupKey) reqCollapsed[g.key] = true; });
  /* 项目集同样只留当前路径：当前项目所在的集展开，其余集收起 */
  var setRef = rspSetOfReq(doc.reqId);
  rspRootOpen = true;
  Object.keys(rspSetOpen).forEach(function(k){ rspSetOpen[k] = false; });
  if(setRef) rspSetOpen[setRef.id] = true;
  var catOpen = {};
  var cat = doc.categoryId ? docCatById(doc.categoryId) : null;
  while(cat && !catOpen[cat.id]){
    catOpen[cat.id] = true;
    cat = cat.parentId ? docCatById(cat.parentId) : null;
  }
  reqDocCollapsedCats = {};
  (docCategories || []).forEach(function(c){ if(!catOpen[c.id]) reqDocCollapsedCats[c.id] = true; });
  var docOpen = {};
  var p = doc.parentId ? reqDocById(doc.parentId) : null;
  while(p && !docOpen[p.id]){
    docOpen[p.id] = true;
    p = p.parentId ? reqDocById(p.parentId) : null;
  }
  reqDocCollapsedDocs = {};
  reqDocList.forEach(function(d){ if(!docOpen[d.id]) reqDocCollapsedDocs[d.id] = true; });
  rrdTreeAutoFocus = splitDocId;
}
/* 目录底部控制条：挂在面板底、不压列表；搜索态、空态与大纲页签下隐藏 */
function renderRsTreeFoot(total){
  var foot = $("reqDocTreeFoot");
  if(!foot) return;
  if(total == null){
    foot.innerHTML = "";
    foot.hidden = true;
    return;
  }
  foot.innerHTML = '<span class="rs-tree-total">共 ' + total + ' 篇</span>'
    + '<button class="btn sm ghost" type="button" data-rs-expand-all>全部展开</button>'
    + '<button class="btn sm ghost" type="button" data-rs-collapse-all>全部收起</button>';
  foot.hidden = rspTab !== "tree" || !!rspTreeQ;
}
function expandReqDocTreeAll(){
  rspRootOpen = true;
  rspReadModel(reqDocGroupsCache || []).sets.forEach(function(s){ rspSetOpen[s.key] = true; });
  reqCollapsed = {};
  reqDocCollapsedCats = {};
  reqDocCollapsedDocs = {};
  if(splitDocId) rrdTreeAutoFocus = splitDocId;
  renderReqDocSplit();
}
function collapseReqDocTreeAll(){
  rspRootOpen = true;
  rspReadModel(reqDocGroupsCache || []).sets.forEach(function(s){ rspSetOpen[s.key] = false; });
  reqCollapsed = {};
  (reqDocGroupsCache || []).forEach(function(g){ reqCollapsed[g.key] = true; });
  reqDocCollapsedCats = {};
  (docCategories || []).forEach(function(c){ reqDocCollapsedCats[c.id] = true; });
  reqDocCollapsedDocs = {};
  reqDocList.forEach(function(d){ reqDocCollapsedDocs[d.id] = true; });
  if(splitDocId) rrdTreeAutoFocus = splitDocId;
  renderReqDocSplit();
}
function reqDocGroupTagsHTML(g){
  return (g.kind === "space" ? '<span class="rp-tag">不挂项目</span>' : "") +
    (g.writable ? "" : '<span class="rp-tag ro">只读</span>');
}
function reqDocEmptyBodyHTML(g){
  return '<div class="reqdoc-cat-empty">' + ((g.writable || g.manageCat) ? "暂无文档" : "该范围暂无文档") + '</div>';
}
/* 列表视图分类行 */
function reqDocCatRowHTML(n, g, collapsed){
  var hasKids = n.children.length > 0;
  var caret = hasKids
    ? '<span class="rr-caret' + (collapsed ? " collapsed" : "") + '" data-cat-toggle="' + esc(n.id) + '" title="展开/收起分类">' + icon("chevronDown", 12) + '</span>'
    : '<span class="rr-caret"></span>';
  var acts = g.manageCat
    ? '<span class="rr-acts"><span class="rr-rename" role="button" data-cat-rename="' + esc(n.id) + '" title="重命名分类" aria-label="重命名分类">' + icon("edit", 12) + '</span></span>'
    : '';
  return '<button class="reqdoc-cat rd-depth' + Math.min(n.depth, 4) + '" type="button" data-cat="' + esc(n.id) + '"' +
    ' data-cat-reqid="' + esc(g.reqId || "") + '" data-cat-depth="' + n.depth + '">' +
    caret +
    '<span class="rc-folder">' + icon("folder", 15) + '</span>' +
    '<span class="rc-name">' + esc(n.name) + '</span>' + docCatDefaultChip(n.cat) +
    '<span class="rc-count" title="子树文档数">' + n.docCount + '</span>' +
    acts +
  '</button>';
}
function renderReqDocTree(){
  var box = $("reqDocTree");
  if(!box) return;
  syncReqDocNewBtn();
  if(!reqDocsLoaded){
    box.innerHTML = UI.skeletonRows(4);
    return;
  }
  var kw = (($("reqDocSearch") || {}).value || "").trim().toLowerCase();
  var rows = reqDocVisibleRows();   // 关键字过滤由服务端完成，结果单独缓存
  if(kw && !rows.length){
    box.innerHTML = UI.emptyState({ icon:"inbox", compact:true, title:"没有找到匹配的文档", text:"换个关键词，或清空搜索看看全部文档。" });
    return;
  }
  var groups = reqDocBuildTree(rows, !!kw);
  reqDocGroupsCache = groups;
  if(!groups.length){
    box.innerHTML = reqDocEmptyHTML();
    return;
  }
  var latest = "";
  rows.forEach(function(d){
    if(d.updatedAt && (!latest || String(d.updatedAt) > latest)) latest = String(d.updatedAt);
  });
  var foot = '<div class="reqdoc-listfoot"><span>共 ' + rows.length + ' 篇' +
    (latest ? ' · 最近更新 ' + esc(fmtTs(latest).substring(0, 5)) : '') + '</span>' +
    '<span>右键或悬停分组头可维护分类</span></div>';
  box.innerHTML = groups.map(function(g){
    var collapsed = !!reqCollapsed[g.key];
    /* 搜索时平铺展示命中项，不做分类层级缩进 */
    var body = kw
      ? g.items.slice().sort(reqDocSort).map(function(r){ return reqDocRowHTML(r, 0, false, false); }).join("")
      : reqDocWalkNodes(g.nodes, g, reqDocCatRowHTML, reqDocRowHTML);
    if(!body) body = reqDocEmptyBodyHTML(g);
    return '<div class="reqdoc-proj' + (collapsed ? " collapsed" : "") + '">' +
      '<button class="reqdoc-proj-head" type="button" data-toggle-proj="' + esc(g.key) + '"' +
        ' data-proj-reqid="' + esc(g.reqId || "") + '" data-proj-kind="' + g.kind + '"' +
        ' aria-expanded="' + (collapsed ? "false" : "true") + '">' +
        '<span class="rp-caret">' + (g.kind === "space" ? icon("globe", 13) : icon("chevronDown", 12)) + '</span>' +
        '<span class="rp-name">' + esc(g.name) + '</span>' +
        reqDocGroupTagsHTML(g) +
        '<span class="rp-count">' + g.docCount + '</span>' +
      '</button>' +
      '<div class="reqdoc-proj-body">' + body + '</div>' +
    '</div>';
  }).join("") + foot;
}
function toggleReqProj(key){
  reqCollapsed[key] = !reqCollapsed[key];
  renderReqDocTree();
}
function toggleReqDocCat(id){
  reqDocCollapsedCats[id] = !reqDocCollapsedCats[id];
  if(reqDocReadMode()) renderReqDocSplit(); else renderReqDocTree();
}

/* ---------- 分类就地维护：右键菜单 + 行内新建/重命名 + 删除（非空拒绝） ---------- */

var reqDocCtxEl = null;
var reqDocCtxTarget = null;
function reqDocCtxMenu(){
  if(reqDocCtxEl) return reqDocCtxEl;
  var el = document.createElement("div");
  el.className = "reqdoc-ctx";
  el.id = "reqDocCtxMenu";
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "文档分类树右键菜单");
  document.body.appendChild(el);
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-ctx-act]");
    if(!b || !reqDocCtxTarget) return;
    var act = b.dataset.ctxAct, t = reqDocCtxTarget;
    closeReqDocCtx();
    runReqDocCtxAct(act, t);
  });
  reqDocCtxEl = el;
  return el;
}
function closeReqDocCtx(){
  if(reqDocCtxEl) reqDocCtxEl.classList.remove("open");
  reqDocCtxTarget = null;
}
function reqDocFindGroup(key){
  for(var i = 0; i < reqDocGroupsCache.length; i++) if(reqDocGroupsCache[i].key === (key || "")) return reqDocGroupsCache[i];
  return null;
}
function reqDocEachNode(fn){
  reqDocGroupsCache.forEach(function(g){
    (function walk(nodes){ nodes.forEach(function(n){ fn(n, g); walk(n.children); }); })(g.nodes);
  });
}
function reqDocFindNode(id){
  var hit = null;
  reqDocEachNode(function(n, g){ if(!hit && n.id === id) hit = { node: n, group: g }; });
  return hit;
}
function reqDocCatManageable(scope){
  var role = currentRole();
  return scope ? canEditReq(scope) : (role === "owner" || role === "admin");
}
function openReqDocCtx(x, y, target){
  var el = reqDocCtxMenu();
  var g, node = null, head = "", kindLabel = "";
  if(target.type === "group"){
    g = reqDocFindGroup(target.key);
    if(!g){ closeReqDocCtx(); return; }
    head = g.name; kindLabel = g.kind === "space" ? "空间：" : "项目：";
  }else{
    var hit = reqDocFindNode(target.id);
    if(!hit){ closeReqDocCtx(); return; }
    node = hit.node; g = hit.group;
    head = node.kind === "cat" ? node.name : (node.doc.title || "");
    kindLabel = node.kind === "cat" ? "分类：" : "文档：";
  }
  reqDocCtxTarget = target;
  var mc = g.manageCat, wd = g.writable;
  var items = '<div class="ctx-head">' + esc(kindLabel + head) + '</div>';
  var any = false;
  var isContainer = target.type === "group" || (node && node.kind === "cat");
  if(isContainer){
    if(mc){ items += '<button type="button" data-ctx-act="cat"><span class="ic">' + icon("folder", 14) + '</span>' + (target.type === "group" ? "新建一级分类" : "新建子分类") + '</button>'; any = true; }
    if(wd){ items += '<button type="button" data-ctx-act="doc"><span class="ic">' + icon("note", 14) + '</span>新建文档</button>'; any = true; }
    if(target.type !== "group" && mc){
      items += '<div class="sep"></div>';
      if(node && node.kind === "cat"){
        items += '<button type="button" data-ctx-act="catvis"><span class="ic">' + icon("shield", 14) + '</span>默认可见范围…</button>';
      }
      items += '<button type="button" data-ctx-act="rename"><span class="ic">' + icon("edit", 14) + '</span>重命名</button><button type="button" data-ctx-act="del" class="danger"><span class="ic">' + icon("trash", 14) + '</span>删除</button>';
    }
  }else if(wd){
    /* 正文可编辑：新建子文档、重命名都按项目可写；删除仍是负责人 / 管理员的结构操作 */
    items += '<button type="button" data-ctx-act="subdoc"><span class="ic">' + icon("note", 14) + '</span>新建子文档</button>'; any = true;
    items += '<button type="button" data-ctx-act="rename"><span class="ic">' + icon("edit", 14) + '</span>重命名</button>';
    items += '<button type="button" data-ctx-act="duplicate"><span class="ic">' + icon("copy", 14) + '</span>复制文档</button>';
    if(canEditDoc(node.doc)){
      items += '<div class="sep"></div>'
        + '<button type="button" data-ctx-act="move"><span class="ic">' + icon("move", 14) + '</span>移动到项目…</button>'
        + '<button type="button" data-ctx-act="del" class="danger"><span class="ic">' + icon("trash", 14) + '</span>删除</button>';
    }
  }
  if(!any) items += '<div class="ctx-note">' + (roleReadOnly() ? "你对该范围只有查看权限。" : (g.kind === "space" ? "空间级分类仅空间主/管理员可维护；你仍可新建空间级文档。" : "你对该项目只读，仅可查看与阅读。")) + '</div>';
  else if(!mc && g.kind === "space") items += '<div class="ctx-note">空间级分类仅空间主/管理员可维护；你仍可新建空间级文档。</div>';
  el.innerHTML = items;
  el.classList.add("open");
  var w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  el.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
  el.style.top = Math.max(8, Math.min(y, vh - h - 8)) + "px";
}
function runReqDocCtxAct(act, t){
  if(t.type === "group"){
    var g = reqDocFindGroup(t.key);
    if(!g) return;
    var headSel = reqDocReadMode() ? '#reqDocSplitTree [data-rs-proj="' + g.key + '"]' : '#reqDocTree [data-toggle-proj="' + g.key + '"]';
    var head = document.querySelector(headSel);
    var body = head ? head.parentNode.querySelector(reqDocReadMode() ? ".rs-proj-body" : ".reqdoc-proj-body") : null;
    if(act === "cat") beginCreateDocCat(g.reqId || "", "", 0, body || head, "prepend");
    else if(act === "doc") openNewReqDocDialog(g.reqId || undefined, {});
    return;
  }
  var hit = reqDocFindNode(t.id);
  if(!hit) return;
  var n = hit.node, g2 = hit.group;
  if(n.kind === "cat"){
    var catSel = reqDocReadMode() ? '#reqDocSplitTree [data-rs-cat="' + n.id + '"]' : '#reqDocTree [data-cat="' + n.id + '"]';
    var catEl = document.querySelector(catSel);
    if(act === "cat") beginCreateDocCat(g2.reqId || "", n.id, n.depth + 1, catEl, "after");
    else if(act === "doc") openNewReqDocDialog(g2.reqId || undefined, { categoryId: n.id });
    else if(act === "rename") beginRenameDocCat(n.id);
    else if(act === "catvis") openDocCatVisDialog(n.id);
    else if(act === "del") deleteDocCat(n.id);
  }else{
    var d = n.doc;
    if(act === "subdoc") openNewReqDocDialog(d.reqId || undefined, { categoryId: d.categoryId || "", parentId: d.id });
    else if(act === "rename") renameDocFromCtx(d.id);
    else if(act === "duplicate") reqDocDuplicate(d.id, true);
    else if(act === "move") openReqDocMoveDialog(d);
    else if(act === "del") deleteDocFromCtx(d.id);
  }
}
/* 复制文档：副本为草稿、负责人为操作者；成功后刷新列表，openAfter 时按格式打开副本（Markdown 进阅读页编辑面） */
function reqDocDuplicate(id, openAfter){
  if(!id) return;
  var newId = null, newFmt = "markdown";
  API.post("/api/req-docs/" + encodeURIComponent(id) + "/duplicate").then(function(doc){
    newId = doc && doc.id ? doc.id : null;
    newFmt = docFormatOf(doc && doc.format);
    toast("已创建副本「" + ((doc && doc.title) || "") + "」", "fs");
    return loadReqDocs(true);
  }).then(function(){
    if(!reqDocReadMode() || !splitDocId) renderReqDocMode();
    if(openAfter && newId && !isReqDocEditing()) openReqDocAfterCreate(newId, newFmt, true);
  }).catch(function(ex){ toast(ex.message || "复制失败", "bad"); });
}
/* 行内名称输入：新建分类用临时输入框（不落服务端占位），回车提交 / Esc 取消 */
function reqDocCatNameInput(opts){
  if(!opts.anchorEl) return;
  var input = document.createElement("input");
  input.type = "text";
  input.maxLength = 50;
  input.className = opts.inputClass;
  input.value = opts.value || "";
  input.placeholder = opts.placeholder || "分类名称";
  input.setAttribute("aria-label", "分类名称");
  if(opts.place === "prepend") opts.anchorEl.insertBefore(input, opts.anchorEl.firstChild);
  else opts.anchorEl.parentNode.insertBefore(input, opts.anchorEl.nextSibling);
  input.focus();
  input.select();
  var done = false;
  function finish(commit){
    if(done) return;
    done = true;
    var name = (input.value || "").trim();
    if(input.parentNode) input.parentNode.removeChild(input);
    if(commit && name) opts.onCommit(name);
  }
  input.addEventListener("keydown", function(e){
    if(e.isComposing || e.keyCode === 229) return;
    if(e.key === "Enter"){ e.preventDefault(); finish(true); }
    else if(e.key === "Escape"){ e.preventDefault(); finish(false); }
  });
  input.addEventListener("blur", function(){ finish(true); });
}
function beginCreateDocCat(scopeReqId, parentId, depth, anchorEl, place){
  if(!reqDocCatManageable(scopeReqId)){
    toast(scopeReqId ? "你对该项目只有查看权限，无法维护分类" : "空间级分类仅空间主或管理员可维护", "warn");
    return;
  }
  reqDocCatNameInput({
    anchorEl: anchorEl, place: place, depth: depth, value: "",
    placeholder: "分类名称，回车创建 / Esc 取消",
    inputClass: (reqDocReadMode() ? "rs-rename-input" : "rr-rename-input") + " rd-depth" + Math.min(depth, 4),
    onCommit: function(name){
      API.post("/api/doc-categories", { reqId: scopeReqId || "", name: name, parentId: parentId || "" }).then(function(){
        toast("已创建分类「" + name + "」", "fs");
        if(parentId) delete reqDocCollapsedCats[parentId];
        invalidateDocCategories();
        return loadDocCategories(true);
      }).catch(function(ex){ toast(ex.message || "创建分类失败", "bad"); });
    }
  });
}
function beginRenameDocCat(id){
  var c = docCatById(id);
  if(!c) return;
  if(!reqDocCatManageable(c.reqId || "")){
    toast((c.reqId || "") ? "你对该项目只有查看权限" : "空间级分类仅空间主或管理员可维护", "warn");
    return;
  }
  var read = reqDocReadMode();
  var btn = document.querySelector(read ? '#reqDocSplitTree [data-rs-cat="' + id + '"]' : '#reqDocTree [data-cat="' + id + '"]');
  if(!btn || btn.dataset.catRenaming) return;
  var depth = parseInt(read ? btn.dataset.rsDepth : btn.dataset.catDepth, 10) || 0;
  btn.dataset.catRenaming = "1";
  btn.style.display = "none";
  var input = document.createElement("input");
  input.type = "text";
  input.maxLength = 50;
  input.value = c.name || "";
  input.className = (read ? "rs-rename-input" : "rr-rename-input") + " rd-depth" + Math.min(depth, 4);
  input.setAttribute("aria-label", "分类名称");
  btn.parentNode.insertBefore(input, btn.nextSibling);
  input.focus();
  input.select();
  var done = false;
  function finish(save){
    if(done) return;
    done = true;
    var name = (input.value || "").trim();
    delete btn.dataset.catRenaming;
    btn.style.display = "";
    if(input.parentNode) input.parentNode.removeChild(input);
    if(!save || !name || name === c.name) return;
    API.put("/api/doc-categories/" + encodeURIComponent(id), { name: name }).then(function(){
      toast("已重命名为「" + name + "」", "fs");
      invalidateDocCategories();
      return loadDocCategories(true);
    }).catch(function(ex){ toast(ex.message || "重命名失败", "bad"); });
  }
  input.addEventListener("keydown", function(e){
    if(e.isComposing || e.keyCode === 229) return;
    if(e.key === "Enter"){ e.preventDefault(); finish(true); }
    else if(e.key === "Escape"){ e.preventDefault(); finish(false); }
  });
  input.addEventListener("blur", function(){ finish(true); });
}
function deleteDocCat(id){
  var c = docCatById(id);
  if(!c) return;
  if(!reqDocCatManageable(c.reqId || "")){
    toast((c.reqId || "") ? "你对该项目只有查看权限" : "空间级分类仅空间主或管理员可维护", "warn");
    return;
  }
  var hit = reqDocFindNode(id), subCats = 0, subDocs = 0;
  if(hit){
    (function count(n){ n.children.forEach(function(k){ if(k.kind === "cat"){ subCats++; count(k); } else { subDocs++; count(k); } }); })(hit.node);
  }
  /* 服务端按未删除文档计数兜底（回收站里的文档不占用分类）；这里先用可见模型给出可操作提示 */
  if(subCats || subDocs){
    toast("分类「" + c.name + "」下还有 " + subCats + " 个子分类、" + subDocs + " 篇文档，请先移出或删除后再删分类", "warn");
    return;
  }
  UI.showConfirm({
    title: "删除分类", okText: "删除分类",
    msg: "删除空分类「<b>" + esc(c.name) + "</b>」？分类下没有文档，不影响文档数据。"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/doc-categories/" + encodeURIComponent(id)).then(function(){
      toast("分类「" + c.name + "」已删除", "fs");
      delete reqDocCollapsedCats[id];
      invalidateDocCategories();
      return loadDocCategories(true);
    }).catch(function(ex){ toast(ex.message || "删除分类失败", "bad"); });
  });
}
function renameDocFromCtx(id){
  var d = reqDocById(id);
  if(!d) return;
  if(!canEditReq(d.reqId)){ toast("你对该项目只有查看权限", "warn"); return; }
  if(!canEditDocBody(d)){ toast(docEditDeniedMsg(d), "warn"); return; }
  if(reqDocReadMode()){
    var node = document.querySelector('#reqDocSplitTree [data-rs-doc="' + id + '"]');
    if(node) reqDocBeginRename(id, { titleEl: node.querySelector(".rs-title"), hideEl: node,
      inputClass: "rs-rename-input" + (node.dataset.rsDepth ? " rd-depth" + Math.min(parseInt(node.dataset.rsDepth, 10) || 0, 4) : "") });
  }else{
    var row = document.querySelector('#reqDocTree [data-reqdoc="' + id + '"]');
    if(row) reqDocBeginRename(id, { titleEl: row.querySelector(".rr-title"), hideEl: row,
      inputClass: "rr-rename-input" + (row.dataset.rrDepth ? " rd-depth" + Math.min(parseInt(row.dataset.rrDepth, 10) || 0, 4) : "") });
  }
}
function deleteDocFromCtx(id){
  var d = reqDocById(id);
  if(!d) return;
  if(!canEditReq(d.reqId)){ toast("你对该项目只有查看权限", "warn"); return; }
  if(!canEditDoc(d)){ toast("仅文档负责人或空间管理员可删除", "warn"); return; }
  UI.showConfirm({
    title: "删除文档", okText: "移到回收站",
    msg: "文档会移入回收站，" + APP_LIMITS.trashRetainDays + " 天内可恢复；期间工作项与需求池的关联保留。确定删除「" + esc(d.title) + "」？"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/req-docs/" + encodeURIComponent(id)).then(function(){
      toast("文档已删除");
      if(editingDocId === id) closeReqDocEditor();
      if(splitDocId === id) splitDocId = null;
      loadReqDocs(true);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
/* 文档换所属项目：入口按负责人/空间管理员收紧，先选目标项目，再按服务端预览列出留存与解绑影响。
   不做拖拽——跨项目误拖代价大（工作项引用会解绑），用菜单 + 二次确认。 */
function openReqDocMoveDialog(d){
  if(!d) return;
  if(!canEditDoc(d)){ toast("仅文档负责人或空间管理员可调整所属项目", "warn"); return; }
  var fromId = d.reqId || "";
  var options = (rt.reqList || []).filter(function(r){
    return r.id !== fromId && !r.archivedAt && projectAccess(r.id) === "write";
  });
  if(!options.length){
    toast("没有可迁入的项目：你需要在目标项目的成员与权限里获得写权限", "warn");
    return;
  }
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<div class="sheet sm">'
    + '<div class="sheet-head"><div><h2>移动到项目</h2>'
      + '<div class="desc">「' + esc(d.title) + '」当前在' + esc(fromId ? reqNameById(fromId) : "空间文档（不属于项目）") + '</div></div>'
      + '<button class="icon-btn sm" type="button" data-dmv-x aria-label="关闭">' + icon("close", 14) + '</button></div>'
    + '<div class="sheet-body" style="padding:16px 20px">'
      + '<label class="reqdoc-dlg-field"><span>目标项目</span>'
        + '<select id="docMoveTarget">' + projectOptionsHTML(options, "") + '</select></label>'
      + '<label class="reqdoc-dlg-field" id="docMoveCatField" hidden><span>目标分类<em>可选，不选则不归类</em></span>'
        + '<select id="docMoveCategory"><option value="">不归类</option></select></label>'
      + '<div class="doc-move-preview" id="docMovePreview">选择目标项目后显示迁移影响</div>'
    + '</div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-dmv-x>取消</button>'
      + '<button class="btn primary" type="button" data-dmv-ok disabled>移动到该项目</button></div>'
  + '</div>';
  document.body.appendChild(layer);
  var targetSel = layer.querySelector("#docMoveTarget");
  var catField = layer.querySelector("#docMoveCatField");
  var catSel = layer.querySelector("#docMoveCategory");
  var preview = layer.querySelector("#docMovePreview");
  var okBtn = layer.querySelector("[data-dmv-ok]");
  var seq = 0;
  layer.__uiOnClose = function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); };
  function close(){ UI.closeModal(layer); }
  function loadPreview(){
    var target = targetSel.value;
    if(!target) return;
    var my = ++seq;
    okBtn.disabled = true;
    catField.hidden = true;
    preview.textContent = "正在检查迁移影响…";
    API.get("/api/req-docs/" + encodeURIComponent(d.id) + "/move-preview", { reqId: target }).then(function(pv){
      if(my !== seq) return;
      pv = pv || {};
      catSel.innerHTML = docMoveCatOptions(pv.categories);
      catField.hidden = !(pv.categories && pv.categories.length);
      preview.innerHTML = docMoveImpactHTML(pv);
      okBtn.disabled = false;
    }).catch(function(ex){
      if(my !== seq) return;
      preview.innerHTML = '<span class="dmp-err">' + esc(ex.message || "检查迁移影响失败") + '</span>';
    });
  }
  targetSel.addEventListener("change", loadPreview);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-dmv-x]")){ close(); return; }
    if(!e.target.closest("[data-dmv-ok]") || okBtn.disabled) return;
    var target = targetSel.value;
    if(!target) return;
    okBtn.disabled = true;
    okBtn.textContent = "移动中…";
    API.post("/api/req-docs/" + encodeURIComponent(d.id) + "/move",
      { reqId: target, categoryId: catSel.value || "" }).then(function(saved){
      close();
      reqDocAfterMove(saved || d, target);
    }).catch(function(ex){
      okBtn.disabled = false;
      okBtn.textContent = "移动到该项目";
      toast(ex.message || "移动失败", "bad");
    });
  });
  UI.openModal(layer);
  loadPreview();
}
function docMoveCatOptions(cats){
  var byId = {};
  (cats || []).forEach(function(c){ byId[c.id] = c; });
  function depthOf(c){
    var n = 0, cur = c;
    while(cur && cur.parentId && byId[cur.parentId] && n < 10){ n++; cur = byId[cur.parentId]; }
    return n;
  }
  return '<option value="">不归类</option>' + (cats || []).map(function(c){
    var ind = new Array(depthOf(c) + 1).join("　");
    return '<option value="' + esc(c.id) + '">' + ind + esc(c.name) + '</option>';
  }).join("");
}
function docMoveImpactHTML(pv){
  var rows = [];
  var kids = Number(pv.childCount) || 0;
  if(kids){
    rows.push('子文档 <b>' + kids + '</b> 篇留在原项目'
      + (pv.parentTitle ? '，提升到「' + esc(pv.parentTitle) + '」下' : '，提升为原项目根级'));
  }
  if(pv.categoryName){
    rows.push('原分类「' + esc(pv.categoryName) + '」属于原项目，迁移后不再归类'
      + (pv.categories && pv.categories.length ? '（可在上方重新选择）' : ''));
  }
  var refs = Number(pv.taskRefs) || 0;
  if(refs){
    var kept = Number(pv.taskRefsKept) || 0, drop = Number(pv.taskRefsUnbound) || 0;
    var txt = '引用该文档的工作项 <b>' + refs + '</b> 项';
    if(drop) txt += '：其中 <b>' + drop + '</b> 项跨项目，将自动解除关联';
    if(kept) txt += (drop ? '，' : '：') + kept + ' 项保留引用';
    rows.push(txt);
  }
  if(Number(pv.demandLinks) > 0){
    rows.push('需求池关联 <b>' + pv.demandLinks + '</b> 处将解除（关联要求同项目）');
  }
  return '<div class="dmp-h">将移动到「' + esc(pv.targetName || reqNameById(pv.targetReqId)) + '」</div>'
    + (rows.length ? '<ul>' + rows.map(function(r){ return '<li>' + r + '</li>'; }).join('') + '</ul>'
      : '<div>没有随迁关联变更</div>')
    + '<div class="dmp-note">正文、评论、历史版本与附件随文档一起迁移；发布状态与可见范围不变。</div>';
}
/* 迁移成功后的本地收尾：列表重取；若这篇正在阅读/就地编辑，把归属与版本令牌同步到服务端返回值，
   否则下一次自动保存会带着旧 reqId 与过期 updatedAt 被拒或把文档搬回去 */
function reqDocAfterMove(saved, targetReqId){
  var id = saved && saved.id ? saved.id : null;
  if(id && saved){
    if(rrdInline && rrdInline.id === id){
      rrdInline.doc.reqId = saved.reqId || null;
      rrdInline.doc.categoryId = saved.categoryId || "";
      rrdInline.doc.parentId = saved.parentId || null;
      rrdInline.doc.updatedAt = saved.updatedAt;
      rrdInline.updatedAt = saved.updatedAt;
    }
    if(editingDocId === id){
      editingMeta.reqId = saved.reqId || "";
      editingMeta.categoryId = saved.categoryId || "";
      editingMeta.parentId = saved.parentId || "";
      editingMeta.updatedAt = saved.updatedAt || editingMeta.updatedAt;
    }
    /* 阅读页正开着这篇：重取正文以刷新归属/分类面包屑（就地编辑中会自行跳过加载，不覆盖未保存内容） */
    if(splitDocId === id) loadReqDocSplitDoc(id);
  }
  toast("已移动到「" + reqNameById(targetReqId) + "」", "fs");
  loadReqDocs(true);
  if(state.board) render({animate:false});
}
function reqDocTreeContextMenu(e){
  var head = e.target.closest("[data-toggle-proj],[data-rs-proj]");
  if(head){
    e.preventDefault();
    var key = head.dataset.toggleProj != null ? head.dataset.toggleProj : head.dataset.rsProj;
    openReqDocCtx(e.clientX, e.clientY, { type: "group", key: key });
    return;
  }
  var cat = e.target.closest("[data-cat],[data-rs-cat]");
  if(cat){ e.preventDefault(); openReqDocCtx(e.clientX, e.clientY, { type: "cat", id: cat.dataset.cat || cat.dataset.rsCat }); return; }
  var doc = e.target.closest("[data-reqdoc],[data-rs-doc]");
  if(doc){ e.preventDefault(); openReqDocCtx(e.clientX, e.clientY, { type: "doc", id: doc.dataset.reqdoc || doc.dataset.rsDoc }); return; }
}

/* ---------- 阅读 / 列表 / 看板 / 最近动态 / 我的：同一份数据的五种展示（阅读为默认首个 tab） ---------- */

var RD_MODES = ["read", "newread", "tree", "kanban", "feed", "mine", "involved"];
/* 阅读与新阅读共用拆分阅读壳：左树、页签条、评论栏、关联区都不另建 */
/* 阅读页签（老阅读 / 新阅读）本身是否选中：决定切页签时的容器显隐。
   从列表 / 看板 / 动态等页签打开文档时不切页签，用 rrdOverlay 把阅读面盖在
   当前页签之上（页签高亮与持久偏好都不变），返回时回到原页签。 */
function reqDocTabReading(){ return reqDocMode === "read" || reqDocMode === "newread"; }
/* 阅读面是否正在显示：阅读页签下常显，非阅读页签下由覆盖态打开 */
function reqDocReadMode(){ return reqDocTabReading() || rrdOverlay; }
function rrdNewReadActive(){ return (reqDocTabReading() ? reqDocMode : resolveDocTab("read")) === "newread"; }
var RD_STATUS = [
  { id: "draft", name: "草稿" },
  { id: "active", name: "进行中" },
  { id: "done", name: "已完成" }
];
var reqDocMode = resolveDocTab(reqDocModePref());
var splitDocId = null;
/* 覆盖态：在非阅读页签上打开的阅读面（页签不切换，返回时回到原页签） */
var rrdOverlay = false;
var splitDocSeq = 0;
/* 阅读左树自动折叠只对「这一篇」生效一次：之后用户手动展开不再被抢回 */
var rrdTreeAutoFocus = null;
/* 阅读模式评论：面板状态 + 划线气泡 + 引用高亮 */
var rrdCommentsDocId = null;
var rrdComments = [];
var rrdCommentsOpen = false;
/* 阅读侧栏当前 tab：comments（评论）/ perm（权限说明，只读） */
var rrdActiveTab = "comments";
/* 评论侧栏筛选：未解决（默认，已解决收进底部折叠组）/ 全部 / 提到我 */
var rrdCommentFilter = "unresolved";
/* 评论排序：time 主评论时间倒序（默认）/ position 跟随正文引用位置；按引用分组不变 */
var rrdCommentSort = rrdCommentSortPref();
var rrdResolvedOpen = false;
/* 引用锚点状态（渲染时计算，不落库）：anchor / text / multi / missing
   text = 锚点失效但正文里只有一处同文；multi = 正文里有多处同文，不自动落点；
   missing = 原句已从正文删除。恢复历史版本后重新渲染会自动复活。 */
var rrdQuoteStates = Object.create(null);
var rrdQuoteCandidates = Object.create(null);
/* 引用失效的评论单独收在「引用已失效」折叠组，默认展开 */
var rrdStaleOpen = true;
/* 同一引用有多条评论时默认全展开；回复超过 2 条折叠最新一条 */
var rrdReplyThreadsOpen = {};
/* 评论侧栏容量：可调宽度 300–560（本地记忆，默认 340） */
var RRD_W_MIN = 300, RRD_W_MAX = 560, RRD_W_WIDE = 440, RRD_W_DEF = 340;
var rrdCommentWidth = rrdCommentWidthPref();
/* 正在编辑的评论 id；null = 没有评论处于编辑态 */
var rrdCommentEditingId = null;
/* 表情回应固定集合，顺序与后端 ALLOWED_REACTIONS 一致 */
var RRD_REACTIONS = ["👍", "❤️", "😄", "🎉", "👀"];
/* 左侧文档目录宽度：200–420（本地记忆，默认 260），拖动 / 键盘调整，双击复位 */
var RD_TREE_MIN = 200, RD_TREE_MAX = 420, RD_TREE_DEF = 260;
var rrdTreeWidth = rrdTreeWidthPref();
var rrdTreeDragging = false;
var rrdTreeHRO = null; /* 目录面板高度观察器：分隔条跟随面板实际高度 */
/* 评论 AI：阅读侧栏与编辑页各一份状态（总结卡、被忽略的逐条建议、回复草稿标记） */
var cmtAiState = { reader: null, editor: null };
var edCommentRows = [];
var edCommentRowsDocId = null;
/* 编辑侧评论筛选：unresolved 未解决 / all 全部 / mine 提到我，与阅读侧对齐 */
var edCommentFilter = "unresolved";
/* 整页编辑的评论侧栏：与阅读页就地编辑保持同一入口形态 */
var reqDocCommentsOpen = false;
var reqDocCommentsBound = false;
/* 编辑态评论锚点：正在高亮的评论 id，避免光标在装饰里移动时重复滚动评论列表 */
var edCommentFocusId = "";
/* 侧栏打开期间收起右下 AI 助手入口：固定定位会压在「发表评论」上（原型同样不放悬浮球）。
   离开文档页时清掉，避免入口在其它视图一直隐藏。 */
window.addEventListener("ds:view-change", function(e){
  if(!e || !e.detail || e.detail.view !== "requirements"){
    document.body.classList.remove("doc-cmt-open");
    document.body.classList.remove("doc-reader-open");
    /* 离开文档页时收起覆盖态：重进按页签本身显示，不把上次的文档盖回来 */
    rrdOverlay = false;
    /* 离开文档页时把未提交修改暂存本机；单一可编辑面没有「完成」，直接补发一次自动保存 */
    if(rrdInline){
      rrdInlineWriteDraft();
      if(rrdInline.live && rrdInline.dirty && !rrdInline.conflict) rrdInlineAutoSave();
      rrdInlineExit(false);
    }
    /* 预热画布只在文档页有意义：离开就释放 */
    rrdInlineWarmStop();
  }
});
function rrdCommentWidthPref(){
  try{
    var n = parseInt(localStorage.getItem("ds.rrdCommentWidth"), 10);
    return isNaN(n) ? RRD_W_DEF : Math.max(RRD_W_MIN, Math.min(RRD_W_MAX, n));
  }catch(e){ return RRD_W_DEF; }
}
function rrdCommentSortPref(){
  try{ return localStorage.getItem("ds.rrdCommentSort") === "position" ? "position" : "time"; }
  catch(e){ return "time"; }
}
function rrdTreeWidthPref(){
  try{
    var n = parseInt(localStorage.getItem("ds.reqDocTreeW"), 10);
    return isNaN(n) ? RD_TREE_DEF : Math.max(RD_TREE_MIN, Math.min(RD_TREE_MAX, n));
  }catch(e){ return RD_TREE_DEF; }
}
/* 目录宽度只作用在阅读布局：#reqDocSplit 上用 CSS 变量，配合网格第一列 */
function applyRrdTreeWidth(w){
  rrdTreeWidth = Math.max(RD_TREE_MIN, Math.min(RD_TREE_MAX, w || RD_TREE_DEF));
  var split = document.getElementById("reqDocSplit");
  if(split) split.style.setProperty("--doc-tree-w", rrdTreeWidth + "px");
  var rz = document.getElementById("reqDocTreeResizer");
  if(rz) rz.setAttribute("aria-valuenow", String(rrdTreeWidth));
  return rrdTreeWidth;
}
function setRrdTreeWidth(w, remember){
  var next = applyRrdTreeWidth(w);
  if(remember){
    try{ localStorage.setItem("ds.reqDocTreeW", String(next)); }catch(e){ /* 隐私模式忽略 */ }
  }
  return next;
}
/* 目录宽度拖拽：在分隔条上按下后跟随指针，松手记忆；支持左右方向键 16px 步进 */
function initRrdTreeResizer(){
  var rz = document.getElementById("reqDocTreeResizer");
  var split = document.getElementById("reqDocSplit");
  if(!rz || !split || rz.getAttribute("data-bound") === "1") return;
  rz.setAttribute("data-bound", "1");
  rz.style.cursor = "col-resize";
  applyRrdTreeWidth(rrdTreeWidth);
  /* 面板高度随内容自适应后，分隔条（独立网格列）用内联高度跟随面板，
     否则短目录时细线会拖到面板下方一截 */
  var treeEl = split.querySelector(".reqdoc-split-tree");
  if(window.ResizeObserver && treeEl){
    if(rrdTreeHRO){ try{ rrdTreeHRO.disconnect(); }catch(e){ /* 忽略 */ } }
    rrdTreeHRO = new ResizeObserver(function(){ rz.style.height = treeEl.offsetHeight + "px"; });
    rrdTreeHRO.observe(treeEl);
    rz.style.height = treeEl.offsetHeight + "px";
  }
  var startX = 0, startW = 0;
  function onMove(e){
    if(!rrdTreeDragging) return;
    var x = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
    setRrdTreeWidth(startW + (x - startX), false);
    e.preventDefault();
  }
  function onUp(){
    if(!rrdTreeDragging) return;
    rrdTreeDragging = false;
    document.body.classList.remove("doc-tree-resizing");
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    window.removeEventListener("touchmove", onMove);
    window.removeEventListener("touchend", onUp);
    setRrdTreeWidth(rrdTreeWidth, true);
  }
  function onDown(e){
    if(e.button != null && e.button !== 0) return;
    var x = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
    rrdTreeDragging = true;
    startX = x;
    startW = rrdTreeWidth;
    document.body.classList.add("doc-tree-resizing");
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onUp);
    e.preventDefault();
  }
  rz.addEventListener("mousedown", onDown);
  rz.addEventListener("touchstart", onDown, { passive: false });
  rz.addEventListener("dblclick", function(){ setRrdTreeWidth(RD_TREE_DEF, true); });
  rz.addEventListener("keydown", function(e){
    if(e.key === "ArrowLeft" || e.key === "ArrowRight"){
      setRrdTreeWidth(rrdTreeWidth + (e.key === "ArrowLeft" ? -16 : 16), true);
      e.preventDefault();
    }else if(e.key === "Home"){ setRrdTreeWidth(RD_TREE_DEF, true); e.preventDefault(); }
  });
}
/* 评论侧栏默认展开（超宽屏），和飞书一致：阅读与编辑都保留评论上下文；
   手机/窄屏默认收起，避免挤占正文。用户展开/收起的选择仍会被记住 */
function rrdCommentsWantOpen(){
  try{
    var v = localStorage.getItem("ds.rrdCommentsOpen");
    if(v === "1") return true;
    if(v === "0") return false;
  }catch(e){ /* 隐私模式按默认 */ }
  /* 评论栏 340 + 目录 260 会占掉 ~620px：只有 ≥1600 才默认并排展开，
     1440 笔记本默认收起，正文能拿到 860 的完整阅读宽（1024 时也有 ~630）。 */
  try{ return !!(window.matchMedia && window.matchMedia("(min-width: 1600px)").matches); }catch(e){ return false; }
}
/* 阅读页窄屏判定：与 CSS 的 ≤760 阅读布局保持一致（目录/评论都改为正文上下堆叠） */
function rrdIsNarrow(){
  try{ return !!(window.matchMedia && window.matchMedia("(max-width: 760px)").matches); }catch(e){ return false; }
}
function rrdCoarsePointer(){
  try{ return !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches); }catch(e){ return false; }
}
/* 窄屏目录默认折叠成一条「目录 / 大纲」页头：先看到正文，需要时再展开；
   桌面不受影响。用户展开/收起的选择按本机记忆 */
function rrdTreeFoldPref(){
  try{
    var v = localStorage.getItem("ds.reqDocTreeFold");
    if(v === "1") return true;
    if(v === "0") return false;
  }catch(e){ /* 隐私模式按默认 */ }
  return true;
}
var rrdTreeFolded = false;
function applyRrdTreeFold(){
  var split = $("reqDocSplit");
  rrdTreeFolded = rrdIsNarrow() ? rrdTreeFoldPref() : false;
  if(split) split.classList.toggle("tree-fold", rrdTreeFolded);
  var btn = split && split.querySelector("[data-rsp-collapse]");
  if(!btn) return;
  if(rrdIsNarrow()){
    btn.setAttribute("aria-expanded", rrdTreeFolded ? "false" : "true");
    btn.setAttribute("aria-label", rrdTreeFolded ? "展开目录" : "收起目录");
    btn.title = rrdTreeFolded ? "展开目录" : "收起目录";
  }else{
    btn.removeAttribute("aria-expanded");
    btn.setAttribute("aria-label", "收起目录面板");
    btn.title = "收起目录，正文占满宽度";
  }
}
function setRrdTreeFold(folded, remember){
  rrdTreeFolded = !!folded;
  if(remember){
    try{ localStorage.setItem("ds.reqDocTreeFold", rrdTreeFolded ? "1" : "0"); }catch(e){ /* 隐私模式忽略 */ }
  }
  applyRrdTreeFold();
}
function toggleRrdTreeFold(){ setRrdTreeFold(!rrdTreeFolded, true); }
var rrdCanComment = false;
/* 评论管理动作（解决 / 转工作项）仍只对可写成员开放 */
var rrdCanWrite = false;
function docCommentDeniedMsg(d){
  return docMemberRole(d) === "view" ? "你对此文档只有查看权限，不能评论或回复" : "你对该项目只有查看权限";
}
function docEditDeniedMsg(d){
  var r = docMemberRole(d);
  if(r === "view") return "你对此文档只有查看权限，不能编辑正文";
  if(r === "comment") return "你对此文档只有查看和评论权限，不能编辑正文";
  return "你对该项目只有查看权限";
}
var rrdQuote = null;
/* 划线引用的正文锚点：阅读正文渲染后的字符区间，用来精确还原高亮与跳转 */
var rrdQuoteAnchor = null;
/* 评论锚点校正：正文被编辑后按文本回退匹配到的新区间静默写回后端（仅编辑角色） */
var rrdAnchorSync = { timer:0, docId:"", map:Object.create(null) };
function rrdPersistCommentAnchors(list){
  if(!list || !list.length) return;
  if(!rrdDocDetail || !canEditDocBody(rrdDocDetail)) return;
  var docId = rrdDocDetail.id;
  if(rrdAnchorSync.docId !== docId){
    clearTimeout(rrdAnchorSync.timer);
    rrdAnchorSync = { timer:0, docId:docId, map:Object.create(null) };
  }
  list.forEach(function(u){ rrdAnchorSync.map[u.id] = u; });
  clearTimeout(rrdAnchorSync.timer);
  rrdAnchorSync.timer = setTimeout(function(){
    var map = rrdAnchorSync.map;
    rrdAnchorSync.map = Object.create(null);
    var anchors = Object.keys(map).map(function(id){ return map[id]; });
    if(!anchors.length || !rrdDocDetail || rrdDocDetail.id !== docId) return;
    API.put("/api/req-docs/" + encodeURIComponent(docId) + "/comments/anchors", { anchors: anchors })
      .catch(function(){ /* 锚点校正失败不打扰阅读，下次加载会重新匹配 */ });
  }, 500);
}
var rrdReplyTo = null;
/* 内联回复框草稿与待传附件：评论列表重绘后据此还原，不随 DOM 丢失 */
var rrdReplyDraft = "";
var rrdReplyAiDraft = false;
var rrdReplyFiles = [];
var rrdReplyMentionPicker = null;
var rrdReplyFocusPending = false;
/* 文档评论待上传附件：与工作项评论同口径，发送时先建评论再逐个挂到评论上 */
var rrdCommentFiles = [];
var reqDocCommentFiles = [];
var rrdSelText = "";
var rrdSelAnchor = null;
/* 阅读态（非就地编辑）选区上下文：提工作项时直接用渲染后的正文补前后文与所在章节 */
var rrdSelCtx = null;
/* 只读阅读页的「提为工作项」入口：可写该项目且文档已挂项目时才出现 */
var rrdSelTaskOk = false;
var rrdFlashCommentId = null;
/* 通知深链：打开阅读模式后自动展开评论侧栏（并可高亮指定评论） */
var rrdPendingOpenComments = false;
var rrdSelBubble = null;
/* 就地编辑选区：AI 菜单与建议卡都用冻结的选区快照，气泡位置留给建议卡定位 */
var rrdSelSnap = null;
var rrdSelPoint = null;
var rrdSelAiPoint = null;
/* 表格阅读：选中单元格后弹出的「批注」气泡，引用串形如 Sheet1!B3:C5 */
var rrdCellBubble = null;
var rrdCellRef = "";
/* 两处文档评论框各自的 @ 候选：编辑页一个、阅读侧栏一个（侧栏会随渲染重建） */
var reqDocCommentMention = null;
var rrdMentionPicker = null;
var readerExportSeq = 0;
var feedSeq = 0;
var draggingReqDocId = null;

function reqDocModePref(){
  try{
    var v = localStorage.getItem("ds.reqDocMode");
    return RD_MODES.indexOf(v) >= 0 ? v : "read";
  }catch(e){ return "read"; }
}
/* 页签条按本机偏好显隐、改名：个人设置 → 外观 → 文档页签 */
function applyReqDocTabPrefs(){
  var btns = document.querySelectorAll("#reqDocListPage [data-rdmode]");
  for(var i = 0; i < btns.length; i++){
    var b = btns[i], m = b.dataset.rdmode;
    var show = docTabVisible(m);
    b.hidden = !show;
    b.style.display = show ? "" : "none";
    var lb = b.querySelector(".rm-btn-lb");
    if(lb) lb.textContent = docTabLabel(m);
  }
}
/* 页签容器显隐：覆盖态下把阅读面盖在当前页签之上，原页签容器收起但页签高亮不变 */
function syncReqDocTabContainers(){
  var overlay = rrdOverlay && !reqDocTabReading();
  showEl($("reqDocTree"), !overlay && reqDocMode === "tree");
  showEl($("reqDocKanban"), !overlay && reqDocMode === "kanban");
  showEl($("reqDocSplit"), overlay || reqDocTabReading());
  showEl($("reqDocFeed"), !overlay && reqDocMode === "feed");
  showEl($("reqDocMine"), !overlay && reqDocMode === "mine");
  showEl($("reqDocInvolved"), !overlay && reqDocMode === "involved");
}
/* 打开文档但不切页签：非阅读页签下用覆盖态展示阅读面 */
function rrdEnterOverlay(){
  if(reqDocTabReading() || rrdOverlay) return;
  rrdOverlay = true;
  syncReqDocTabContainers();
}
function rrdOpenDocSurface(id){
  if(!id) return;
  rrdEnterOverlay();
  loadReqDocSplitDoc(id);
}
/* 覆盖态退出：收起阅读面回到打开前的页签；页签高亮与持久偏好都保持不变 */
function rrdCloseOverlayToTab(){
  rrdOverlay = false;
  clearReqDocReaderHash();
  document.body.classList.remove("doc-cmt-open");
  document.body.classList.remove("doc-reader-open");
  unmountRrdChrome();
  syncReqDocTabContainers();
  renderReqDocMode();
  syncRrdDocTitle();
}
function setReqDocMode(mode){
  var prevMode = reqDocMode;
  var hadOverlay = rrdOverlay;
  /* 点页签 / 重进视图/ 应用视图：一律退出覆盖态，回到所选页签本身 */
  rrdOverlay = false;
  reqDocMode = resolveDocTab(RD_MODES.indexOf(mode) >= 0 ? mode : "read");
  try{ localStorage.setItem("ds.reqDocMode", reqDocMode); }catch(e){ /* 隐私模式忽略 */ }
  var btns = document.querySelectorAll("#reqDocListPage [data-rdmode]");
  for(var i = 0; i < btns.length; i++){
    btns[i].setAttribute("aria-selected", btns[i].dataset.rdmode === reqDocMode ? "true" : "false");
  }
  syncReqDocTabContainers();
  if(!reqDocReadMode()) document.body.classList.remove("doc-reader-open");
  /* 两种阅读共用阅读壳，但正文渲染器不同：切页签后按当前文档重绘一次。
     live 离开前先补发自动保存：切到旧阅读 / 列表 / 看板都不该丢掉最后几个字 */
  if((prevMode !== reqDocMode || hadOverlay !== rrdOverlay) && splitDocId && rrdDocDetail && rrdDocDetail.id === splitDocId){
    if(rrdInline && rrdInline.live){
      var wantRead = reqDocReadMode();
      rrdLiveFlushExit(function(){
        if(wantRead && reqDocReadMode() && rrdDocDetail && rrdDocDetail.id === splitDocId){
          renderReqDocReader(rrdDocDetail);
        }
      });
    }else if(!rrdInline && reqDocReadMode()){
      renderReqDocReader(rrdDocDetail);
    }
  }
  renderReqDocMode();
  syncRrdDocTitle();
}
/* 标签页标题跟随当前文档（阅读或编辑），多标签页可区分；离开文档域还原视图标题。
   未读角标前缀由 notifications 的 syncDocTitle 维护，改完基标题必须经它刷一次 */
function syncRrdDocTitle(){
  if(activeView !== "requirements") return;
  var t = "";
  if(isReqDocEditorOpen()) t = (editingMeta && editingMeta.title) || "";
  else if(reqDocReadMode() && splitDocId){
    var d = (rrdDocDetail && rrdDocDetail.id === splitDocId) ? rrdDocDetail : reqDocById(splitDocId);
    t = (d && d.title) || "";
  }
  document.title = (t ? t + " · " : VIEWS.requirements.title + " · ") + "沙漏";
  syncDocTitle();
}
/* 编辑页头部：项目名只读，标题就地编辑；保存返回后以服务端标题为准回填 */
function syncReqDocEditHead(doc){
  renderReqDocEditCrumb(doc);
  var input = $("reqDocTitle");
  if(input && document.activeElement !== input){
    input.value = doc.title || "";
    editingMeta.title = doc.title || "";
  }
}
/* 标题输入框失焦/回车提交：只改本地编辑态，随「保存」与正文一起落库；Esc 由 keydown 还原 */
function commitReqDocTitle(){
  var input = $("reqDocTitle");
  if(!input || input.disabled) return;
  var next = (input.value || "").trim();
  var old = editingMeta.title || "";
  if(!next){
    input.value = old;
    if(old) toast("文档标题不能为空", "warn");
    return;
  }
  input.value = next;
  if(next === old) return;
  editingMeta.title = next;
  markReqDocDirty();
  syncRrdDocTitle();
  syncReqDocPageHead();
}
function renderReqDocMode(){
  syncReqDocFilterUI();
  syncReqDocScopeUI();
  syncReqDocLoadError();
  if(!reqDocReadMode()){ disposeReqSheetReader(); closeRrdCodeModal(); }
  if(reqDocMode === "kanban") renderReqDocKanban();
  else if(reqDocReadMode()) renderReqDocSplit();
  else if(reqDocMode === "feed") renderReqDocFeed();
  else if(reqDocMode === "mine") renderReqDocMine();
  else if(reqDocMode === "involved") renderReqDocInvolved();
  else renderReqDocTree();
  syncReqDocPageHead();
}
/* ---------- 最近访问（本机记录，最多 20 篇；「我的」视图的数据源之一） ---------- */
function readReqRecent(){
  try{
    var raw = localStorage.getItem("ds.reqRecent.v1");
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  }catch(e){ return []; }
}
function writeReqRecent(arr){
  try{ localStorage.setItem("ds.reqRecent.v1", JSON.stringify(arr.slice(0, 20))); }catch(e){ /* 隐私模式忽略 */ }
}
function recordReqDocRecent(doc){
  if(!doc || !doc.id) return;
  var arr = readReqRecent().filter(function(r){ return r && r.id !== doc.id; });
  arr.unshift({ id: doc.id, title: doc.title || "未命名文档", ts: Date.now() });
  writeReqRecent(arr);
  /* 文档也进全局「最近访问」：与工作项共用一份，搜索空态一眼回到刚才读的文档 */
  recordRecentVisit({
    type: "doc", id: doc.id,
    title: doc.title || "未命名文档",
    meta: reqDocProjectName(doc.reqId) || "文档",
    reqId: doc.reqId || ""
  });
  if(reqDocMode === "mine") renderReqDocMine();
}
/* 列表未加载时不裁（避免把还没拉到的文档误删）；加载后清掉已删除 / 已不可见的条目 */
function pruneReqRecent(){
  var arr = readReqRecent();
  if(reqDocsLoaded){
    arr = arr.filter(function(r){ return r && reqDocById(r.id); });
    writeReqRecent(arr);
  }
  return arr;
}
/* 文档编辑页是否打开：与 isReqDocEditing 区分，后者只代表有未保存修改 */
function isReqDocEditorOpen(){
  var page = $("reqDocEditPage");
  return !!(page && !page.hidden && editingDocId);
}
/* 分类带层级：页面副标题、编辑器上下文都按「一级 / 二级」展示 */
function docCatPathName(cat){
  var parts = [], cur = cat, guard = 0;
  while(cur && guard < 5){
    parts.unshift(cur.name || "");
    cur = cur.parentId ? docCatById(cur.parentId) : null;
    guard++;
  }
  return parts.filter(Boolean).join(" / ");
}
/* 编辑页路径：项目 / 分类逐级拆开，点哪一级回到文档列表的哪一层 */
function reqDocEditCrumbCatIds(catId){
  var ids = [], cur = catId ? docCatById(catId) : null, guard = 0;
  while(cur && guard++ < 5){
    ids.unshift(cur.id);
    cur = cur.parentId ? docCatById(cur.parentId) : null;
  }
  return ids;
}
function renderReqDocEditCrumb(src){
  var m = src || editingMeta || {};
  var reqId = m.reqId || "";
  var proj = $("reqDocCrumbProj");
  if(proj){
    proj.textContent = reqDocProjectName(reqId);
    proj.dataset.crumbReq = reqId;
    proj.title = reqId ? ("返回「" + reqDocProjectName(reqId) + "」的文档列表") : "返回空间文档列表";
  }
  var cat = $("reqDocCrumbCat");
  if(!cat) return;
  var ids = reqDocEditCrumbCatIds(m.categoryId);
  if(!ids.length){
    cat.innerHTML = '<span class="reqdoc-crumb-cur">文档</span>';
    return;
  }
  cat.innerHTML = ids.map(function(id, i){
    var c = docCatById(id);
    if(!c) return "";
    return (i ? '<span class="reqdoc-crumb-sep" aria-hidden="true">/</span>' : "")
      + '<button class="reqdoc-crumb-link" type="button" data-reqdoc-crumb-cat="' + esc(id) + '" title="返回「' + esc(c.name) + '」的文档列表">' + esc(c.name) + '</button>';
  }).join("");
}
/* 文档页头按原型 p-docs / p-doc-edit 收敛：列表写空间与篇数，编辑页写文档标题与归属；
   页级动作只留「从模板新建 / 新建文档」，编辑页的保存与发布留在编辑条里，避免同一动作两处出现 */
function syncReqDocPageHead(){
  if(activeView !== "requirements") return;
  var titleEl = $("pageTitleText"), sub = $("pageSub");
  var acts = $("pageActions"), nw = $("newWrap");
  var pill = $("pagePill");
  if(pill){ pill.hidden = true; pill.textContent = ""; }
  var editing = isReqDocEditorOpen();
  if(editing){
    document.body.classList.add("reqdoc-editing");
    renderReqDocEditCrumb();
    if(titleEl) titleEl.textContent = editingMeta.title || "未命名文档";
    if(sub){
      var parts = [];
      var cat = docCatById(editingMeta.categoryId);
      var catPath = cat ? docCatPathName(cat) : "";
      if(catPath) parts.push(catPath);
      else parts.push(editingMeta.reqId ? reqDocProjectName(editingMeta.reqId) : "空间级文档");
      if(editingMeta.owner) parts.push(editingMeta.owner);
      parts.push(editingMeta.updatedAt ? ("上次编辑 " + fmtTs(editingMeta.updatedAt)) : "尚未保存");
      sub.textContent = parts.join(" · ");
    }
    if(acts){ acts.hidden = true; acts.innerHTML = ""; acts.__docActs = ""; }
    if(nw) nw.hidden = true;
    return;
  }
  document.body.classList.remove("reqdoc-editing");
  if(titleEl) titleEl.textContent = "文档";
  var rows = reqDocVisibleRows();
  if(sub){
    var ws = rt.currentWs && rt.currentWs.name ? rt.currentWs.name + " / " : "";
    sub.textContent = ws + "文档" + (rows.length ? " · " + rows.length + " 篇" : "");
  }
  if(acts){
    /* 手机档位 pagehead 折叠为零高，创建入口继续走右下 FAB（#btnNew） */
    if(isMobile()){
      acts.hidden = true;
      acts.innerHTML = "";
      acts.__docActs = "";
    }else{
      var canNew = rt.reqList.some(function(r){ return canEditReq(r.id); });
      var html = (canNew ? '<button class="btn" type="button" data-rdp-tpl aria-haspopup="dialog" title="选择模板新建文档">从模板新建' + icon("caretDown", 12) + '</button>' : "")
        + (canNew ? '<button class="btn primary" type="button" data-rdp-new>' + icon("plus", 15) + '新建文档</button>' : "");
      if(acts.__docActs !== html || !acts.firstChild){
        acts.__docActs = html;
        acts.innerHTML = html;
      }
      acts.hidden = !html;
    }
  }
  if(nw) nw.hidden = !isMobile();
  /* 阅读态页头让位后，#reqDocNew 由 CSS 从工具条放出来，显隐在这里统一按权限同步 */
  syncReqDocNewBtn();
}
/* 列表工具条里的「新建文档」：平时由 .is-dup-action 隐藏、入口在页头；
   阅读某篇文档时页头隐藏，把工具条上的同款主按钮放出来（样式见 views-req-docs.css） */
function syncReqDocNewBtn(){
  var nb = $("reqDocNew");
  if(!nb) return;
  nb.hidden = !(!roleReadOnly() || rt.reqList.some(function(r){ return canEditReq(r.id); }));
}
function reqDocById(id){
  for(var i = 0; i < reqDocList.length; i++) if(reqDocList[i].id === id) return reqDocList[i];
  /* 列表刷新晚于阅读页打开（刚切空间/刚打开链接）时，用当前阅读的详情兜底，面包屑不至于空白 */
  if(rrdDocDetail && rrdDocDetail.id === id) return rrdDocDetail;
  return null;
}
/* 评论增删/解决后同步列表与阅读目录的未解决角标：先改本地行数据，再按当前模式重绘列表区 */
function reqDocApplyCommentCount(docId, total, unresolved){
  if(!docId) return;
  var changed = false;
  [reqDocList, reqDocSearchList].forEach(function(list){
    if(!list || !list.length) return;
    for(var i = 0; i < list.length; i++){
      if(list[i] && list[i].id === docId){
        list[i].commentCount = total || 0;
        list[i].unresolvedCommentCount = unresolved || 0;
        changed = true;
      }
    }
  });
  if(rrdDocDetail && rrdDocDetail.id === docId){
    rrdDocDetail.commentCount = total || 0;
    rrdDocDetail.unresolvedCommentCount = unresolved || 0;
  }
  if(changed && activeView === "requirements" && !isReqDocEditorOpen()) renderReqDocMode();
}
/* 关注状态变化后同步本地行与阅读详情，列表筛选「我关注的」不用重新拉接口 */
function reqDocApplyFollowState(docId, on){
  [reqDocList, reqDocSearchList].forEach(function(list){
    if(!list || !list.length) return;
    for(var i = 0; i < list.length; i++){
      if(list[i] && list[i].id === docId) list[i].following = !!on;
    }
  });
  if(rrdDocDetail && rrdDocDetail.id === docId) rrdDocDetail.following = !!on;
}
function syncReqDocLoadError(){
  var box = $("reqDocLoadError");
  if(!box) return;
  if(!reqDocsError){ box.hidden = true; box.innerHTML = ""; return; }
  var hasOld = reqDocList.length || (reqDocSearchList && reqDocSearchList.length);
  box.hidden = false;
  box.innerHTML = '<span>文档加载失败：' + esc(reqDocsError.message || "网络异常") +
    (hasOld ? "（下方为上次加载结果）" : "") + '</span>' +
    '<button class="btn sm" type="button" data-reqdoc-reload>重试</button>';
}
function reqDocEmptyHTML(){
  var kw = (($("reqDocSearch") || {}).value || "").trim();
  if(kw) return UI.emptyState({ icon:"inbox", compact:true, title:"没有找到匹配的文档", text:"换个关键词，或清空搜索看看全部文档。" });
  if(reqDocsError) return UI.emptyState({ icon:"alertCircle", compact:true, title:"暂时无法加载文档", text:"请点上方的「重试」重新加载。" });
  if(reqDocReqFilter) return UI.emptyState({ icon:"folder", compact:true, title:"这个项目还没有文档", text:"点右上角「新建文档」并选择该项目即可创建。" });
  if(reqDocDraftOnly) return UI.emptyState({ icon:"projects", compact:true, title:"没有草稿", text:"已发布的文档不在草稿范围内；点「草稿」取消筛选。" });
  if(reqDocUnresolvedOnly) return UI.emptyState({ icon:"check", compact:true, title:"没有未解决评论", text:"当前范围内文档的评论都已解决；点「有未解决」取消筛选。" });
  if(reqDocScope === "mine") return UI.emptyState({ icon:"user", compact:true, title:"没有你负责的文档", text:"切回「全部」看看空间内其他文档。" });
  if(reqDocScope === "watch") return UI.emptyState({ icon:"star", compact:true, title:"还没有关注的文档", text:"在文档阅读或编辑页点「关注」，新评论与回复会在通知里提醒你。" });
  return UI.emptyState({ icon:"inbox", compact:true, title:"还没有文档", text:"点右上角「新建文档」，先选项目再填文档名称。" });
}
function reqDocFilterName(id){
  for(var i = 0; i < rt.reqList.length; i++){
    if(rt.reqList[i].id === id) return rt.reqList[i].name;
  }
  for(var j = 0; j < reqDocList.length; j++){
    if(reqDocList[j].reqId === id) return reqDocList[j].reqName || "所选项目";
  }
  return "所选项目";
}
function syncReqDocFilterUI(){
  var chip = $("reqDocProjFilter");
  if(!chip) return;
  chip.hidden = !reqDocReqFilter;
  var name = $("reqDocProjFilterName");
  if(name && reqDocReqFilter) name.textContent = reqDocFilterName(reqDocReqFilter);
}
/* 文档列表按项目过滤：供项目页「管理文档」携带上下文进入 */
function setReqDocProjectFilter(reqId){
  reqDocReqFilter = reqId || null;
  syncReqDocFilterUI();
  if(activeView === "requirements") renderReqDocMode();
}
/* 编辑页面包屑：退出编辑器（未保存修改先确认）后回到该层文档列表；
   项目级按项目过滤，分类级再展开分类链并在树里定位 */
function reqDocBackToLevel(reqId, catId){
  reqDocPendingNav = function(){
    if(catId){
      reqDocEditCrumbCatIds(catId).forEach(function(id){ delete reqDocCollapsedCats[id]; });
      delete reqCollapsed[reqId || ""];
    }
    reqDocReqFilter = reqId || null;
    syncReqDocFilterUI();
    setReqDocMode("tree");
    if(catId) setTimeout(function(){ reqDocRevealDocCat(catId); }, 80);
  };
  tryCloseReqDocEditor();
}
function reqDocRevealDocCat(id){
  var row = document.querySelector('#reqDocTree [data-cat="' + id + '"]');
  if(!row) return;
  try{ row.scrollIntoView({ block: "center", behavior: "smooth" }); }
  catch(e){ row.scrollIntoView(); }
  row.classList.add("is-flash");
  setTimeout(function(){ row.classList.remove("is-flash"); }, 1600);
}
function runReqDocPendingNav(){
  var fn = reqDocPendingNav;
  reqDocPendingNav = null;
  if(fn) fn();
}
function syncReqDocScopeUI(){
  var btns = document.querySelectorAll("#reqDocListPage [data-rdscope]");
  for(var i = 0; i < btns.length; i++){
    btns[i].setAttribute("aria-selected", btns[i].dataset.rdscope === reqDocScope ? "true" : "false");
  }
  var draftChip = $("reqDocDraftChip");
  if(draftChip) draftChip.setAttribute("aria-pressed", reqDocDraftOnly ? "true" : "false");
  var unresolvedChip = $("reqDocUnresolvedChip");
  if(unresolvedChip) unresolvedChip.setAttribute("aria-pressed", reqDocUnresolvedOnly ? "true" : "false");
}
function reqDocVisibleRows(){
  var rows = reqDocSearchList || reqDocList;
  if(reqDocReqFilter){
    rows = rows.filter(function(d){ return d.reqId === reqDocReqFilter; });
  }
  if(reqDocDraftOnly){
    rows = rows.filter(function(d){ return d.publishedAt == null; });
  }
  if(reqDocUnresolvedOnly){
    rows = rows.filter(function(d){ return (d.unresolvedCommentCount || 0) > 0; });
  }
  if(reqDocScope === "mine"){
    var me = rt.currentUser || {};
    rows = rows.filter(function(d){
      return (me.id != null && d.ownerUserId != null && String(d.ownerUserId) === String(me.id))
        || (!!me.name && d.owner === me.name);
    });
  }
  if(reqDocScope === "watch"){
    rows = rows.filter(function(d){ return d.following === true; });
  }
  return rows;
}

/* ---------- 文档保存视图（scope=doc：搜索词 / 项目范围 / 展示方式） ---------- */

var rdViewsMenuEl = $("rdViewsMenu");
function rdViewParams(){
  return { scope: "doc", q: reqDocKeyword || "", reqId: reqDocReqFilter || "", mode: reqDocMode };
}
function rdViewMeaningful(p){
  return !!(p.q || p.reqId || (p.mode && p.mode !== "read"));
}
function applyRdView(v){
  var p;
  try{ p = JSON.parse(v.params || "{}"); }
  catch(e){ toast("视图参数损坏，无法应用", "bad"); return; }
  if(!p || p.scope !== "doc" || (p.q && typeof p.q !== "string")
    || (p.reqId && typeof p.reqId !== "string")
    || (p.mode && RD_MODES.indexOf(p.mode) === -1)){
    toast("视图参数不合法，无法应用（可删除后重新保存）", "bad");
    return;
  }
  reqDocKeyword = p.q || "";
  if($("reqDocSearch")) $("reqDocSearch").value = reqDocKeyword;
  reqDocReqFilter = p.reqId || null;
  syncReqDocFilterUI();
  setReqDocMode(p.mode || "read");
  loadReqDocs(true).then(function(){ renderReqDocMode(); });
  toast("已应用视图「" + v.name + "」", "fs");
}
function saveRdView(){
  var p = rdViewParams();
  if(!rdViewMeaningful(p)){ toast("先设置搜索、项目范围或切换展示方式，再保存视图", "warn"); return; }
  UI.showPrompt({
    title: "保存文档视图",
    desc: "保存当前搜索、项目范围与展示方式；同名保存将覆盖原视图",
    label: "视图名称（≤20 字）", maxLength: 20, okText: "保存"
  }).then(function(name){
    if(!name) return;
    var overwrite = savedViewsFor("doc").some(function(v){ return v.name === name; });
    API.post("/api/views", { name: name, params: JSON.stringify(p) }).then(function(){
      toast((overwrite ? "已覆盖视图「" : "已保存视图「") + name + "」", "fs");
      loadViews().then(renderRdViewsMenu);
    }).catch(function(ex){ toast(ex.message || "保存失败", "bad"); });
  });
}
function deleteRdView(id){
  UI.showConfirm({ title: "删除视图", msg: "确定删除该文档视图？不影响文档数据。", okText: "删除视图" }).then(function(ok){
    if(!ok) return;
    API.del("/api/views/" + encodeURIComponent(id)).then(function(){
      toast("视图已删除", "fs");
      loadViews().then(renderRdViewsMenu);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
function renderRdViewsMenu(){
  if(!rdViewsMenuEl) return;
  var views = savedViewsFor("doc");
  var html = '<div class="menu-title">文档视图</div>';
  if(!views.length){
    html += '<div class="menu-field"><p class="foot-note" style="margin:0">还没有保存的文档视图</p></div>';
  }else{
    html += views.map(function(v){
      return '<div class="menu-row">' +
        '<button class="menu-item" type="button" data-rd-view="' + esc(v.id) + '" title="应用视图：' + esc(v.name) + '">' + esc(v.name) + '</button>' +
        '<button class="icon-btn sm" type="button" data-rd-view-del="' + esc(v.id) + '" aria-label="删除视图" title="删除视图">' + icon("close", 12) + '</button>' +
      '</div>';
    }).join("");
  }
  html += '<div class="menu-foot"><button class="btn sm" type="button" data-rd-view-save>保存当前为视图</button></div>';
  rdViewsMenuEl.innerHTML = html;
}

/* ---------- 看板：按状态分列，拖拽卡片流转状态 ---------- */

function reqDocKanbanCard(d){
  var editable = canEditReq(d.reqId);
  /* 标题优先：MD 为默认格式不标注，仅 HTML 例外标移到标题之后 */
  var fmtTail = fmtChipHTML(d.format);
  var meta = [esc(reqDocProjectName(d.reqId)), esc(d.owner || "—") + " 创建"];
  if(d.updatedAt) meta.push("更新 " + esc(fmtTs(d.updatedAt)));
  var tasks = d.taskCount
    ? '<span class="rk-tasks" title="关联工作项完成度">' + d.doneCount + "/" + d.taskCount + " 工作项</span>"
    : "";
  /* 状态下拉是拖拽之外的兜底入口（触屏/键盘也能流转）；只读项目只显示文字 */
  var st = d.status === "done" ? "done" : (d.status === "active" ? "doing" : "draft");
  var statusCtl = editable
    ? '<select class="rk-status" data-rkstatus="' + esc(d.id) + '" aria-label="文档状态">'
      + RD_STATUS.map(function(s){
        return '<option value="' + s.id + '"' + (s.id === (d.status || "draft") ? " selected" : "") + '>' + s.name + '</option>';
      }).join("")
      + '</select>'
    : '<span class="rk-status-label st ' + st + '"><i></i>' + reqDocStatusLabel(d.status) + '</span>';
  var pub = d.publishedAt == null ? '<span class="rr-draft">草稿</span>' : '<span class="rr-published">已发布</span>';
  return '<div class="rk-card" data-rkdoc="' + esc(d.id) + '"' + (editable ? ' draggable="true"' : '') + '>' +
    '<div class="rk-head"><span class="rk-title">' + esc(d.title) + pub + docVisChip(d) + '</span>' + fmtTail + '</div>' +
    '<div class="rk-meta">' + meta.join(" · ") + '</div>' +
    '<div class="rk-foot">' + statusCtl + tasks + '</div>' +
  '</div>';
}
function renderReqDocKanban(){
  var box = $("reqDocKanban");
  if(!box) return;
  if(!reqDocsLoaded){
    box.innerHTML = UI.skeletonRows(3);
    return;
  }
  var rows = reqDocVisibleRows();
  if(!rows.length){
    box.innerHTML = reqDocEmptyHTML();
    return;
  }
  box.innerHTML = RD_STATUS.map(function(col){
    var cards = rows.filter(function(d){ return (d.status || "draft") === col.id; }).sort(reqDocSort);
    return '<div class="rk-col rk-' + col.id + '" data-rkcol="' + col.id + '">' +
      '<div class="rk-col-head"><span class="rk-dot" aria-hidden="true"></span>' + col.name +
        '<span class="rk-count">' + cards.length + '</span></div>' +
      '<div class="rk-col-body">' +
        (cards.length ? cards.map(reqDocKanbanCard).join("") : UI.colEmpty("暂无文档", "inbox")) +
      '</div>' +
    '</div>';
  }).join("");
}
function reqDocChangeStatus(id, status){
  var d = reqDocById(id);
  if(!d) return;
  if((d.status || "draft") === status) return;
  if(!canEditReq(d.reqId)){
    toast("你对该项目只有查看权限", "warn");
    renderReqDocKanban();
    return;
  }
  API.put("/api/req-docs/" + encodeURIComponent(id) + "/status", { status: status }).then(function(doc){
    [reqDocList, reqDocSearchList].forEach(function(list){
      if(!list) return;
      for(var i = 0; i < list.length; i++){
        if(list[i].id === id){
          list[i].status = doc.status;
          list[i].updatedAt = doc.updatedAt;
        }
      }
    });
    renderReqDocKanban();
    toast("「" + d.title + "」已流转为「" + reqDocStatusLabel(status) + "」", "fs");
  }).catch(function(ex){
    toast(ex.message || "状态流转失败", "bad");
    renderReqDocKanban();
  });
}
function reqDocKanbanClearDrop(){
  var kb = $("reqDocKanban");
  if(!kb) return;
  var cols = kb.querySelectorAll(".rk-col.drop-active");
  for(var i = 0; i < cols.length; i++) cols[i].classList.remove("drop-active");
}

/* ---------- 正文缩放（阅读 / 编辑共用，只缩正文不缩工具栏） ---------- */

var DOC_ZOOM_MIN = 0.8, DOC_ZOOM_MAX = 2, DOC_ZOOM_STEP = 0.1;
var docZoomCache = null;

function docZoomPref(){
  if(docZoomCache != null) return docZoomCache;
  var v = 1;
  try{
    var saved = parseFloat(localStorage.getItem("ds.reqDocZoom"));
    if(isFinite(saved) && saved >= DOC_ZOOM_MIN && saved <= DOC_ZOOM_MAX) v = saved;
  }catch(e){ /* 隐私模式忽略 */ }
  docZoomCache = Math.round(v * 100) / 100;
  return docZoomCache;
}
function docWidePref(){
  try{ return localStorage.getItem("ds.reqDocWide") === "1"; }catch(e){ return false; }
}
/** 变量挂在视图根节点上：正文容器每次重绘都会重建，挂根节点才能一直生效 */
function applyDocZoom(){
  var root = $("view-requirements");
  if(root) root.style.setProperty("--doc-zoom", String(docZoomPref()));
  syncDocZoomUI();
}
function syncDocZoomUI(){
  var z = docZoomPref();
  /* 缩放按钮有两处：阅读工具条在视图内，编辑页「文档信息」浮层被 openPop 移到 body */
  var roots = [$("view-requirements"), $("reqDocInfoMenu")].filter(Boolean);
  roots.forEach(function(root){
    root.querySelectorAll("[data-doc-zoom-val]").forEach(function(el){
      el.textContent = Math.round(z * 100) + "%";
    });
    root.querySelectorAll('[data-doc-zoom="out"]').forEach(function(b){
      b.disabled = z <= DOC_ZOOM_MIN + 0.001;
    });
    root.querySelectorAll('[data-doc-zoom="in"]').forEach(function(b){
      b.disabled = z >= DOC_ZOOM_MAX - 0.001;
    });
  });
}
function setDocZoom(next){
  var z = Math.round(Math.min(DOC_ZOOM_MAX, Math.max(DOC_ZOOM_MIN, next)) * 100) / 100;
  if(z === docZoomPref()) return;
  docZoomCache = z;
  try{ localStorage.setItem("ds.reqDocZoom", String(z)); }catch(e){ /* 隐私模式忽略 */ }
  applyDocZoom();
}
/* 阅读工具条的全屏入口：与视图全屏共用 core/fullscreen.js（收起侧栏 / 顶栏 / 页头），
   Esc 或再点一次退出；阅读器重绘时按当前状态渲染图标与提示 */
function rrdFullscreenBtnHTML(){
  var on = isFullscreen();
  var tip = on ? "退出全屏（Esc）" : "全屏查看（Esc 退出）";
  return '<button class="btn sm ghost ibtn" type="button" data-view-fullscreen aria-pressed="' + (on ? "true" : "false") +
    '" data-tip="' + tip + '" aria-label="' + tip + '" title="' + tip + '">' +
    icon(on ? "compress" : "expand", 15) + '</button>';
}
function zoomDocBy(step){ setDocZoom(docZoomPref() + step); }
function resetDocZoom(){ setDocZoom(1); }

/* 新阅读锁定：演示 / 评审 / 投屏时单击正文不再进编辑；只拦点击，工具条的「编辑」仍可显式进入 */
var RRD_READ_LOCK_KEY = "ds.rrdReadLock";
function rrdReadLockPref(){
  try{ return localStorage.getItem(RRD_READ_LOCK_KEY) === "1"; }catch(e){ return false; }
}
var rrdReadLocked = rrdReadLockPref();
function rrdReadLockTip(on){
  return on ? "已锁定：点击正文不会进入编辑" : "锁定阅读：演示 / 评审时防止误改";
}
function rrdReadLockBtnHTML(){
  var tip = rrdReadLockTip(rrdReadLocked);
  return '<button class="btn sm ghost ibtn" type="button" data-rrd-lock aria-pressed="' + (rrdReadLocked ? "true" : "false") +
    '" data-tip="' + tip + '" aria-label="' + tip + '">' + icon("lock", 15) + '</button>';
}
function rrdReadLockSet(on){
  rrdReadLocked = !!on;
  try{ localStorage.setItem(RRD_READ_LOCK_KEY, on ? "1" : "0"); }catch(e){ /* 隐私模式忽略 */ }
  var b = document.querySelector("#rrdBar [data-rrd-lock]");
  if(b){
    var tip = rrdReadLockTip(!!on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("data-tip", tip);
    b.setAttribute("aria-label", tip);
  }
  toast(on ? "已锁定阅读，正文恢复只读" : "已解锁，正文可直接编辑", "fs");
  /* 锁定 / 解锁都是编辑面形态切换：先补发未保存的修改，再按新状态重绘 */
  var redo = function(){
    if(rrdNewReadActive() && splitDocId && rrdDocDetail && rrdDocDetail.id === splitDocId) renderReqDocReader(rrdDocDetail);
  };
  if(rrdInline && rrdInline.live) rrdLiveFlushExit(redo);
  else redo();
  /* 锁定期间不提供阅读态替换：查找条开着时立刻收起替换入口 */
  rrdUpdateFindCount();
}

/* ---------- 粘贴纯文本：从网页 / 微信粘贴只留文字，截图粘贴不受影响 ---------- */
var REQ_PASTE_PLAIN_CACHE = null;
function reqDocPastePlainPref(){
  if(REQ_PASTE_PLAIN_CACHE != null) return REQ_PASTE_PLAIN_CACHE;
  var v = false;
  try{ v = localStorage.getItem("ds.reqDocPastePlain") === "1"; }catch(e){ /* 隐私模式忽略 */ }
  REQ_PASTE_PLAIN_CACHE = v;
  return v;
}
function setReqDocPastePlain(on){
  REQ_PASTE_PLAIN_CACHE = !!on;
  try{ localStorage.setItem("ds.reqDocPastePlain", on ? "1" : "0"); }catch(e){ /* 隐私模式忽略 */ }
  refreshReqDocPastePlainUI();
}
function refreshReqDocPastePlainUI(){
  var b = $("reqDocPastePlain");
  if(!b) return;
  b.setAttribute("aria-pressed", reqDocPastePlainPref() ? "true" : "false");
}
/** 宽屏只在本轮已选中文档时生效：没有正文可看时保留左树，避免“进得去出不来”；
    窄屏目录在正文上方且没有单独展开入口，不套用收起态 */
function applyDocWideState(){
  var split = $("reqDocSplit");
  if(!split) return;
  split.classList.toggle("wide", docWidePref() && !!splitDocId && !isMobile());
  applyRrdTreeFold();
  syncDocZoomUI();
  refreshDocWidthAvail();
}
function toggleDocWide(){
  if(!splitDocId) return;
  try{ localStorage.setItem("ds.reqDocWide", docWidePref() ? "0" : "1"); }catch(e){ /* 忽略 */ }
  applyDocWideState();
}
function docZoomControlHTML(){
  return '<span class="seg mini doc-zoom" role="group" aria-label="正文缩放">' +
    '<button type="button" data-doc-zoom="out" title="缩小正文（Ctrl/⌘ + 滚轮）" aria-label="缩小正文">' + icon("zoomOut", 14) + '</button>' +
    '<button type="button" data-doc-zoom="reset" data-doc-zoom-val title="恢复 100%">' + docZoomLabel() + '</button>' +
    '<button type="button" data-doc-zoom="in" title="放大正文（Ctrl/⌘ + 滚轮）" aria-label="放大正文">' + icon("zoomIn", 14) + '</button>' +
  '</span>';
}
function docZoomLabel(){
  return Math.round(docZoomPref() * 100) + "%";
}

/* ---------- 阅读版心宽度（只作用于阅读正文；编辑画布固定 960，表格文档不显示入口） ---------- */

var DOC_WIDTH_KEY = "ds.reqDocWidth";
var DOC_WIDTH_CUSTOM_KEY = "ds.reqDocWidthCustom";
var DOC_WIDTH_MIN = 560, DOC_WIDTH_MAX = 1600, DOC_WIDTH_CUSTOM_DEFAULT = 1040;
/* 版心容器 = 文字列 + 左右各 24px 正文留白 */
var DOC_WIDTH_PAD = 48, DOC_WIDTH_AUTO_CAP = 1320;
var DOC_WIDTH_PRESETS = { narrow: 720, std: 860, wide: 1100 };
var docWidthCustomCache = null;

function docWidthPref(){
  var v = "auto";
  try{
    var saved = localStorage.getItem(DOC_WIDTH_KEY);
    if(saved === "narrow" || saved === "std" || saved === "wide" || saved === "auto" || saved === "full" || saved === "custom") v = saved;
  }catch(e){ /* 隐私模式忽略 */ }
  return v;
}
function docWidthCustomPref(){
  if(docWidthCustomCache != null) return docWidthCustomCache;
  var v = DOC_WIDTH_CUSTOM_DEFAULT;
  try{
    var saved = parseInt(localStorage.getItem(DOC_WIDTH_CUSTOM_KEY), 10);
    if(isFinite(saved)) v = saved;
  }catch(e){ /* 隐私模式忽略 */ }
  docWidthCustomCache = Math.max(DOC_WIDTH_MIN, Math.min(DOC_WIDTH_MAX, v));
  return docWidthCustomCache;
}
/** 预设值都是文字列宽；自适应交给 CSS 上限（1320），铺满取 100% 跟随可用宽度 */
function docWidthCSS(){
  var p = docWidthPref();
  if(p === "full") return "100%";
  if(p === "auto") return (DOC_WIDTH_AUTO_CAP + DOC_WIDTH_PAD) + "px";
  var text = p === "custom" ? docWidthCustomPref() : DOC_WIDTH_PRESETS[p];
  return (text + DOC_WIDTH_PAD) + "px";
}
function docWidthLabel(){
  var p = docWidthPref();
  if(p === "narrow") return "窄 720";
  if(p === "std") return "标准 860";
  if(p === "wide") return "宽 1100";
  if(p === "full") return "铺满";
  if(p === "custom") return docWidthCustomPref() + "px";
  return "自适应";
}
/** 变量挂在视图根节点上：阅读容器每次重绘都会重建，挂根节点才能一直生效 */
function applyDocWidth(){
  var root = $("view-requirements");
  if(root) root.style.setProperty("--doc-w", docWidthCSS());
  syncDocWidthUI();
}
function setDocWidthPref(next){
  if(next !== "narrow" && next !== "std" && next !== "wide" && next !== "auto" && next !== "full" && next !== "custom") return;
  try{ localStorage.setItem(DOC_WIDTH_KEY, next); }catch(e){ /* 隐私模式忽略 */ }
  applyDocWidth();
}
function setDocWidthCustom(px){
  var v = Math.round(Math.max(DOC_WIDTH_MIN, Math.min(DOC_WIDTH_MAX, px)) / 20) * 20;
  docWidthCustomCache = v;
  try{
    localStorage.setItem(DOC_WIDTH_CUSTOM_KEY, String(v));
    localStorage.setItem(DOC_WIDTH_KEY, "custom");
  }catch(e){ /* 隐私模式忽略 */ }
  applyDocWidth();
}
function docWidthOptHTML(key, name, note, viz, desc, full){
  var on = docWidthPref() === key;
  return '<button class="dw-opt' + (full ? " full" : "") + '" type="button" data-doc-width-set="' + key + '" aria-pressed="' + (on ? "true" : "false") + '">' +
    '<span class="dw-opt-t">' + name + ' <em>' + note + '</em></span>' +
    '<span class="dw-opt-viz"' + (viz ? ' style="width:' + viz + '"' : '') + '></span>' +
    '<span class="dw-opt-d">' + desc + '</span>' +
  '</button>';
}
function docWidthControlHTML(){
  return '<span class="dw-wrap">' +
    '<button class="dw-btn" type="button" data-doc-width-btn aria-haspopup="dialog" aria-expanded="false" title="版心宽度 · 只作用于正文文字列">' +
      icon("width", 14) + '<span class="dw-btn-label" data-doc-width-label>' + esc(docWidthLabel()) + '</span>' +
    '</button>' +
    '<div class="dw-pop" id="rrdWidthPop" role="dialog" aria-label="版心宽度设置" hidden>' +
      '<div class="dw-pop-head"><b>版心宽度</b><span>只作用于正文文字列</span></div>' +
      '<div class="dw-grid">' +
        docWidthOptHTML("narrow", "窄", "720", "44%", "长文阅读 · 约 48 字/行") +
        docWidthOptHTML("std", "标准", "860", "53%", "与改版前文字列一致") +
        docWidthOptHTML("wide", "宽", "1100", "68%", "规格 / 表格 / 代码") +
        docWidthOptHTML("auto", "自适应", "≤1320", "80%", "随窗口加宽，默认") +
        docWidthOptHTML("full", "铺满", "可用宽度", "", "不留边距 · 超宽屏慎用", true) +
      '</div>' +
      '<div class="dw-custom">' +
        '<div class="dw-custom-head"><b>自定义</b><span data-doc-width-custom-val>' + docWidthCustomPref() + ' px</span></div>' +
        '<input type="range" min="' + DOC_WIDTH_MIN + '" max="' + DOC_WIDTH_MAX + '" step="20" value="' + docWidthCustomPref() + '" data-doc-width-range aria-label="自定义版心宽度">' +
      '</div>' +
      '<div class="dw-foot"><span data-doc-width-avail>当前可用 –</span>' +
        '<button type="button" data-doc-width-reset>恢复默认</button></div>' +
    '</div>' +
  '</span>';
}
function syncDocWidthUI(){
  var root = $("view-requirements");
  if(!root) return;
  var label = docWidthLabel(), p = docWidthPref();
  root.querySelectorAll("[data-doc-width-label]").forEach(function(el){ el.textContent = label; });
  root.querySelectorAll("[data-doc-width-set]").forEach(function(b){
    b.setAttribute("aria-pressed", b.getAttribute("data-doc-width-set") === p ? "true" : "false");
  });
  var range = root.querySelector("[data-doc-width-range]");
  if(range) range.value = String(docWidthCustomPref());
  var cv = root.querySelector("[data-doc-width-custom-val]");
  if(cv) cv.textContent = docWidthCustomPref() + " px";
  refreshDocWidthAvail();
}
function refreshDocWidthAvail(){
  var el = document.querySelector("[data-doc-width-avail]");
  if(!el) return;
  var body = $("reqDocReaderBody"), host = body && body.parentElement;
  var avail = host ? Math.max(0, host.clientWidth - DOC_WIDTH_PAD) : 0;
  if(!avail){ el.textContent = "当前可用 –"; return; }
  var p = docWidthPref();
  var cap = p === "full" ? avail : (p === "auto" ? DOC_WIDTH_AUTO_CAP : (p === "custom" ? docWidthCustomPref() : DOC_WIDTH_PRESETS[p]));
  el.textContent = "当前可用 " + avail + "px · 文字列 " + Math.min(avail, cap) + "px";
}
function openDocWidthMenu(){
  var pop = $("rrdWidthPop");
  if(!pop) return;
  pop.hidden = false;
  var btn = pop.parentElement && pop.parentElement.querySelector("[data-doc-width-btn]");
  if(btn) btn.setAttribute("aria-expanded", "true");
  syncDocWidthUI();
}
function closeDocWidthMenu(){
  var pop = $("rrdWidthPop");
  if(!pop || pop.hidden) return;
  pop.hidden = true;
  var btn = pop.parentElement && pop.parentElement.querySelector("[data-doc-width-btn]");
  if(btn) btn.setAttribute("aria-expanded", "false");
}

/* ---------- 阅读：左侧文档树 + 右侧正文 ---------- */

/* 目录搜索：命中路径上的树，不改变服务端取数；搜索词只在阅读视图生效 */
var rspTreeQ = "";
var rspSearchView = null;
/* 项目集展开状态：undefined=按默认（仅当前文档所在集展开） */
var rspSetOpen = {};
var rspRootOpen = true;
var rspSetsLoaded = false, rspSetsLoading = false;

/* 项目 → 项目集（rt.projectSets 未到时用项目自带的 setName 快照兜底） */
function ensureRspProjectSets(){
  if(rspSetsLoaded || rspSetsLoading) return;
  if((rt.projectSets || []).length){ rspSetsLoaded = true; return; }
  rspSetsLoading = true;
  API.get("/api/project-sets").then(function(list){
    rt.projectSets = list || [];
    rspSetsLoaded = true;
    rspSetsLoading = false;
    if(activeView === "requirements" && reqDocsLoaded) renderReqDocSplit();
  }).catch(function(){
    /* 失败不置位：下次进入需求视图再试；当前渲染仍可用 setName 快照分组 */
    rspSetsLoading = false;
  });
}
function rspSetOfReq(reqId){
  if(!reqId) return null;
  var p = null;
  for(var i = 0; i < rt.reqList.length; i++) if(rt.reqList[i].id === reqId){ p = rt.reqList[i]; break; }
  var sid = p ? (p.setId || "") : "";
  if(!sid) return null;
  for(var j = 0; j < (rt.projectSets || []).length; j++){
    var s = rt.projectSets[j];
    if(s.id === sid) return { id:s.id, name:s.name || "", color:s.color || "", sortOrder:Number(s.sortOrder) || 0 };
  }
  return { id:sid, name:(p && p.setName) || "未命名项目集", color:"", sortOrder:9999 };
}
function rspSetColor(ref){
  var c = ref && String(ref.color || "");
  return /^#[0-9a-f]{6}$/i.test(c) ? c : "";
}
function rspNameHit(text, q){
  return !!q && String(text == null ? "" : text).toLowerCase().indexOf(q) >= 0;
}
/* 命中词高亮：先分段转义再拼 <mark>，避免把用户输入当 HTML 解析 */
function rspHi(text, q){
  var t = String(text == null ? "" : text);
  if(!q) return esc(t);
  var lower = t.toLowerCase(), out = "", from = 0, at;
  while((at = lower.indexOf(q, from)) >= 0){
    out += esc(t.slice(from, at)) + '<mark>' + esc(t.slice(at, at + q.length)) + '</mark>';
    from = at + q.length;
  }
  return out + esc(t.slice(from));
}
/* 项目（或空间）分组 → 阅读目录模型：项目集在前、未归入项目集垫底、空间文档挂在根下 */
function rspReadModel(groups){
  var sets = [], setMap = {}, space = null, namedCount = 0, totalDocs = 0;
  (groups || []).forEach(function(g){
    if(g.kind === "space" || !g.reqId){ space = g; return; }
    var ref = rspSetOfReq(g.reqId);
    var key = ref ? ref.id : "$loose";
    var s = setMap[key];
    if(!s){
      s = {
        key:key, kind:ref ? "set" : "loose",
        name:ref ? (ref.name || "未命名项目集") : "未归入项目集",
        color:ref ? rspSetColor(ref) : "", sortOrder:ref ? ref.sortOrder : 99999,
        projects:[], docCount:0
      };
      setMap[key] = s; sets.push(s);
    }
    s.projects.push({ g:g, nodes:g.nodes, docCount:g.docCount }); s.docCount += g.docCount;
  });
  sets.sort(function(a, b){
    if(a.kind !== b.kind) return a.kind === "loose" ? 1 : -1;
    return a.sortOrder - b.sortOrder || String(a.name).localeCompare(String(b.name), "zh-Hans-CN");
  });
  sets.forEach(function(s){
    if(s.kind === "set") namedCount++;
    totalDocs += s.docCount;
  });
  if(space) totalDocs += space.docCount;
  return { sets:sets, space:space, namedCount:namedCount, totalDocs:totalDocs };
}
/* 模型节点搜索：项目集/项目/分类名命中时整棵子树保留，文档只留命中项及其子文档 */
function rspFilterNodes(nodes, q, inherited){
  var out = [];
  for(var i = 0; i < nodes.length; i++){
    var n = nodes[i];
    if(n.kind === "doc"){
      var own = rspNameHit(n.doc && n.doc.title, q);
      if(!inherited && !own) continue;
      var kids = rspFilterNodes(n.children, q, inherited || own);
      var sum = 1;
      for(var k = 0; k < kids.length; k++) sum += kids[k].docCount;
      out.push({ kind:"doc", id:n.id, doc:n.doc, depth:n.depth, children:kids, docCount:sum });
      continue;
    }
    var all = inherited || rspNameHit(n.name, q);
    var sub = rspFilterNodes(n.children, q, all);
    if(!all && !sub.length) continue;
    var total = 0;
    for(var j = 0; j < sub.length; j++) total += sub[j].docCount;
    out.push({ kind:n.kind, id:n.id, cat:n.cat, name:n.name, depth:n.depth, children:sub, docCount:total });
  }
  return out;
}
function rspFilterGroup(g, q){
  var all = rspNameHit(g.name, q);
  var nodes = all ? g.nodes : rspFilterNodes(g.nodes, q, false);
  var total = 0;
  for(var i = 0; i < nodes.length; i++) total += nodes[i].docCount;
  if(!all && !total) return null;
  return { g:g, nodes:nodes, docCount:total };
}
function rspSearchModel(model, q){
  var sets = [], docTotal = 0, setHits = 0, space = null;
  model.sets.forEach(function(s){
    var all = rspNameHit(s.name, q);
    var projects = [], total = 0;
    s.projects.forEach(function(p){
      var g = p.g;
      var r = all ? p : rspFilterGroup(g, q);
      if(r){ projects.push(r); total += r.docCount; }
    });
    if(!projects.length) return;
    sets.push({ key:s.key, kind:s.kind, name:s.name, color:s.color, projects:projects, docCount:total });
    docTotal += total;
    if(s.kind === "set") setHits++;
  });
  if(model.space){
    var sp = rspFilterGroup(model.space, q);
    if(sp){ space = sp; docTotal += sp.docCount; }
  }
  return { sets:sets, space:space, docTotal:docTotal, setHits:setHits };
}
function rspFirstDocId(view){
  function fromNodes(nodes){
    for(var i = 0; i < nodes.length; i++){
      if(nodes[i].kind === "doc") return nodes[i].id;
      var id = fromNodes(nodes[i].children);
      if(id) return id;
    }
    return null;
  }
  if(!view) return null;
  for(var i = 0; i < view.sets.length; i++){
    var ps = view.sets[i].projects;
    for(var j = 0; j < ps.length; j++){
      var id = fromNodes(ps[j].nodes);
      if(id) return id;
    }
  }
  return view.space ? fromNodes(view.space.nodes) : null;
}
function rspClearSearch(){
  rspTreeQ = "";
  rspSearchView = null;
  var input = $("reqDocTreeSearch");
  if(input) input.value = "";
  renderReqDocSplit();
  if(input && input.offsetParent) try{ input.focus(); }catch(e){ /* noop */ }
}
/* 搜索框与汇总行只由渲染统一刷新：输入框不重建，光标不丢 */
function rspSyncSearchUI(view){
  var wrap = $("reqDocTreeSearchWrap"), input = $("reqDocTreeSearch"), sum = $("reqDocTreeSum");
  if(!wrap || !input || !sum) return;
  if(document.activeElement !== input && input.value !== rspTreeQ) input.value = rspTreeQ;
  wrap.classList.toggle("has-q", !!rspTreeQ);
  var x = wrap.querySelector("[data-rsp-search-clear]");
  if(x) x.hidden = !rspTreeQ;
  if(!rspTreeQ || !view){
    sum.hidden = true; sum.textContent = "";
    return;
  }
  sum.hidden = false;
  var text = "「" + rspTreeQ + "」";
  if(!view.docTotal) text += " 没有匹配结果";
  else{
    text += " 命中 " + view.docTotal + " 篇";
    if(view.setHits) text += " · " + view.setHits + " 个项目集";
  }
  sum.textContent = text;
}

/* 空间根行：只做上下文与整体折叠，不新增可归属对象 */
function rspSpaceRowHTML(model, totalRows){
  var name = (rt.currentWs && rt.currentWs.name) || "当前空间";
  var meta = [];
  if(model.namedCount) meta.push(model.namedCount + " 个项目集");
  meta.push(totalRows + " 篇");
  return '<div class="rsp-space' + (rspRootOpen ? "" : " closed") + '">'
    + '<button class="rsp-space-head" type="button" data-rsp-space aria-expanded="' + (rspRootOpen ? "true" : "false") + '" title="展开/收起全部项目集">'
    + '<span class="rsp-space-caret">' + icon("chevronDown", 12) + '</span>'
    + '<span class="rsp-space-ico">' + icon("globe", 13) + '</span>'
    + '<span class="rsp-space-name">' + esc(name) + '</span>'
    + '<span class="rsp-space-tag">空间</span>'
    + '<span class="rsp-space-meta">' + esc(meta.join(" · ")) + '</span>'
    + '</button>'
    + '<div class="rsp-space-body">';
}
function rspSetHTML(s, q){
  /* 默认展开：切换层级不改原有「一进就能看到文档」的习惯；打开文档后由自动折叠只留当前路径 */
  var open = q ? true : (rspSetOpen[s.key] === undefined ? true : !!rspSetOpen[s.key]);
  var meta = q ? ("命中 " + s.docCount + " 篇") : (s.projects.length + " 个项目 · " + s.docCount + " 篇");
  return '<div class="rsp-set' + (open ? "" : " closed") + '"' + (s.color ? ' style="--set:' + esc(s.color) + '"' : "") + '>'
    + '<button class="rsp-set-head" type="button" data-rsp-set="' + esc(s.key) + '" data-set-kind="' + esc(s.kind) + '" aria-expanded="' + (open ? "true" : "false") + '">'
    + '<span class="rsp-set-bar" aria-hidden="true"></span>'
    + '<span class="rsp-set-caret">' + icon("chevronDown", 12) + '</span>'
    + '<span class="rsp-set-name">' + rspHi(s.name, q) + '</span>'
    + '<span class="rsp-set-meta">' + esc(meta) + '</span>'
    + '</button>'
    + '<div class="rsp-set-body">'
    + s.projects.map(function(p){ return rspProjectHTML(p.g, p.nodes, p.docCount, q); }).join("")
    + '</div></div>';
}
function rspProjectHTML(g, nodes, docCount, q){
  var collapsed = q ? false : !!reqCollapsed[g.key];
  var body = q
    ? rspWalkOpen(nodes, g, reqDocCatSplitHTML, reqDocSplitNodeHTML, q)
    : reqDocWalkNodes(nodes, g, reqDocCatSplitHTML, reqDocSplitNodeHTML, q);
  if(!body) body = reqDocEmptyBodyHTML(g);
  return '<div class="rs-proj' + (collapsed ? " collapsed" : "") + '">'
    + '<button class="rs-proj-head' + (g.kind === "space" ? " space" : "") + '" type="button" data-rs-proj="' + esc(g.key) + '"'
    + ' data-proj-reqid="' + esc(g.reqId || "") + '" data-proj-kind="' + g.kind + '"'
    + ' aria-expanded="' + (collapsed ? "false" : "true") + '">'
    + '<span class="rp-caret">' + (g.kind === "space" ? icon("globe", 13) : icon("chevronDown", 12)) + '</span>'
    + '<span class="rp-name">' + rspHi(g.name, q) + '</span>'
    + reqDocGroupTagsHTML(g)
    + '<span class="rp-count" title="子树文档数">' + docCount + '</span>'
    + '</button>'
    + '<div class="rs-proj-body">' + body + '</div>'
    + '</div>';
}

function reqDocSplitNodeHTML(r, depth, hasChild, collapsed, q){
  var caret = hasChild
    ? '<span class="rs-caret' + (collapsed ? " collapsed" : "") + '" data-rs-toggle="' + esc(r.id) + '" title="展开/收起子文档">' + icon("chevronDown", 12) + '</span>'
    : '<span class="rs-caret"></span>';
  var pub = r.publishedAt == null ? '<span class="rr-draft">草稿</span>' : '<span class="rr-published" title="已发布">已发布</span>';
  /* 标题优先：MD 为默认格式不标注，仅 HTML 例外才标；拖拽/重命名收进行尾悬停浮层，不再常驻占位 */
  var fmtTail = fmtChipHTML(r.format);
  /* 正文编辑按项目可写；结构操作（删除/发布）在右键菜单里另按负责人门控展示 */
  var acts = canEditReq(r.reqId)
    ? '<span class="rs-acts">' +
        '<span class="rs-drag" title="拖动调整顺序" aria-label="拖动调整顺序">' + icon("grip", 12) + '</span>' +
        '<span class="rs-rename" role="button" title="重命名" aria-label="重命名">' + icon("edit", 11) + '</span>' +
      '</span>'
    : '';
  return '<button class="rs-node rd-depth' + Math.min(depth, 4) + (r.id === splitDocId ? " active" : "") + '" type="button" draggable="' + (canEditReq(r.reqId) ? 'true' : 'false') + '" data-rs-doc="' + esc(r.id) + '" title="' + esc(r.title) + '"' +
    ' data-rs-reqid="' + esc(r.reqId || "") + '"' +
    ' data-rs-depth="' + depth + '">' +
    caret +
    '<span class="rs-title">' + rspHi(r.title, q) + '</span>' +
    fmtTail + pub + docVisChip(r) + reqDocCommentBadgeHTML(r, "rs-cmt-badge") + acts +
  '</button>';
}
/* 阅读视图分类行 */
function reqDocCatSplitHTML(n, g, collapsed, q){
  var hasKids = n.children.length > 0;
  var caret = hasKids
    ? '<span class="rs-caret' + (collapsed ? " collapsed" : "") + '" data-rs-cat-toggle="' + esc(n.id) + '" title="展开/收起分类">' + icon("chevronDown", 12) + '</span>'
    : '<span class="rs-caret"></span>';
  var acts = g.manageCat
    ? '<span class="rs-acts"><span class="rs-rename" role="button" data-cat-rename="' + esc(n.id) + '" title="重命名分类" aria-label="重命名分类">' + icon("edit", 11) + '</span></span>'
    : '';
  return '<button class="rs-cat rd-depth' + Math.min(n.depth, 4) + '" type="button" data-rs-cat="' + esc(n.id) + '"' +
    ' data-rs-cat-reqid="' + esc(g.reqId || "") + '" data-rs-depth="' + n.depth + '">' +
    caret +
    '<span class="rs-folder">' + icon("folder", 14) + '</span>' +
    '<span class="rs-title">' + rspHi(n.name, q) + '</span>' + docCatDefaultChip(n.cat) +
    '<span class="rs-kids" title="子树文档数">' + n.docCount + '</span>' +
    acts +
  '</button>';
}
/* 目录树整块换掉代价高（十万级 HTML + 上千 DOM 节点）：内容没变就不再插一遍 */
var rspRenderedHTML = "";
function rspSetTreeHTML(box, html){
  if(rspRenderedHTML === html) return false;
  rspRenderedHTML = html;
  box.innerHTML = html;
  return true;
}
function renderReqDocSplit(){
  var box = $("reqDocSplitTree");
  if(!box) return;
  applyDocWideState();
  initRrdTreeResizer();
  /* 选中的文档已被删除：回到占位提示（列表还没取回时不能判存，先保持加载态） */
  if(splitDocId && reqDocsLoaded && !reqDocById(splitDocId)){
    splitDocId = null;
    disposeReqSheetReader();
    unmountRrdChrome();
    document.body.classList.remove("doc-cmt-open");
    document.body.classList.remove("doc-reader-open");
    if($("reqDocReader")) $("reqDocReader").innerHTML = '<div class="rrd-empty"><div class="rrd-empty-title"><span class="desk-only">从左侧选择文档阅读</span><span class="mob-inline">从上方目录选择文档</span></div>'
      + '<div class="rrd-empty-text">原文档已删除；可以再选一篇，或新建一篇。</div>'
      + '<button class="btn sm" type="button" data-rrd-new style="margin-top:12px">新建文档</button></div>';
  }
  if(!reqDocsLoaded){
    rspSetTreeHTML(box, UI.skeletonRows(4));
    renderRsTreeFoot(null);
    rspSyncSearchUI(null);
    return;
  }
  /* 列表搜索/项目范围决定基础行集；目录内搜索只在这批行上做层级筛选，不额外发请求 */
  var rows = reqDocVisibleRows();
  var groups = reqDocBuildTree(rows);
  reqDocGroupsCache = groups;
  if(!groups.length){
    rspSetTreeHTML(box, reqDocEmptyHTML());
    renderRsTreeFoot(null);
    rspSyncSearchUI(null);
    return;
  }
  maybeAutoCollapseReqDocTree(groups);
  var model = rspReadModel(groups);
  var q = rspTreeQ;
  if(q){
    var view = rspSearchModel(model, q);
    rspSearchView = view;
    rspSyncSearchUI(view);
    if(!view.docTotal){
      var emptyHTML = UI.emptyState({
        icon:"search", compact:true,
        title:"没有匹配的文档",
        text:"换个关键词，或清除搜索查看全部文档。",
        actionLabel:"清除搜索", actionCmd:"rsp-clear-q"
      });
      if(rspSetTreeHTML(box, emptyHTML)) UI.bindEmptyCmd(box, { "rsp-clear-q": rspClearSearch });
      renderRsTreeFoot(null);
      syncRrdDocTitle();
      return;
    }
    /* 搜索态忽略折叠：命中的路径全部铺开，空间根行与底部控制条让位 */
    rspSetTreeHTML(box, view.sets.map(function(s){ return rspSetHTML(s, q); }).join("")
      + (view.space ? rspProjectHTML(view.space.g, view.space.nodes, view.space.docCount, q) : ""));
    renderRsTreeFoot(null);
    syncRrdDocTitle();
    return;
  }
  rspSearchView = null;
  rspSyncSearchUI(null);
  rspSetTreeHTML(box, rspSpaceRowHTML(model, rows.length)
    + model.sets.map(function(s){ return rspSetHTML(s, ""); }).join("")
    + (model.space ? rspProjectHTML(model.space, model.space.nodes, model.space.docCount, "") : "")
    + '</div></div>');
  renderRsTreeFoot(model.totalDocs);
  syncRrdDocTitle();
}
function loadReqDocSplitDoc(id){
  /* 就地编辑中切文档：先保存/确认，再把这篇收起；重复点当前文档不重载 */
  if(rrdInline){ if(rrdInline.id !== id) rrdInlineBeforeSwitch(id); return; }
  /* 切到另一篇前，先把当前这篇的阅读位置记下来 */
  if(splitDocId != null && splitDocId !== id) saveRrdPosNow();
  rrdEntryScroll = true;
  /* 重复点当前文档只重载正文，不重新自动折叠（否则会抢回用户手动展开的目录） */
  if(splitDocId !== id) rrdTreeAutoFocus = null;
  splitDocId = id;
  renderReqDocSplit();
  var box = $("reqDocReader");
  if(!box) return;
  var seq = ++splitDocSeq;
  unmountRrdChrome();
  disposeRrdVditorRead();
  box.innerHTML = '<div class="rrd-empty">加载中…</div>';
  API.get("/api/req-docs/" + encodeURIComponent(id)).then(function(doc){
    if(seq !== splitDocSeq || splitDocId !== id) return;
    renderReqDocReader(doc);
    recordReqDocRecent(doc);
    /* 地址栏跟随：切换文档后刷新/复制链接都落在同一篇，且不压历史 */
    syncReqDocReaderHash();
    /* 通知深链：打开阅读后再展开评论侧栏，此时 rrdCommentsDocId 已就绪，侧栏会加载并高亮目标评论 */
    if(rrdPendingOpenComments){
      rrdPendingOpenComments = false;
      toggleRrdComments(true, "comments");
    }
    /* 窄屏下树在正文上方：选中一篇后把正文带入视口，避免用户以为点击无反馈 */
    if(isMobile()){
      setTimeout(function(){
        var rd = $("reqDocReader");
        if(!rd) return;
        var el = rd.parentElement, sc = null;
        while(el && el !== document.body){
          if(/(auto|scroll)/.test(window.getComputedStyle(el).overflowY)){ sc = el; break; }
          el = el.parentElement;
        }
        if(sc){
          /* 让出吸顶工具条：否则正文标题正好停在条下面，看起来像被盖住 */
          var top = sc.scrollTop + rd.getBoundingClientRect().top - sc.getBoundingClientRect().top - (rrdStickyTopOffset() + 8);
          try{ sc.scrollTo({ top: Math.max(0, top), behavior: "smooth" }); }
          catch(e){ sc.scrollTop = Math.max(0, top); }
        }else{
          var wtop = rd.getBoundingClientRect().top + (window.pageYOffset || 0) - 56;
          try{ window.scrollTo({ top: Math.max(0, wtop), behavior: "smooth" }); }
          catch(e){ window.scrollTo(0, Math.max(0, wtop)); }
        }
      }, 80);
    }
  }).catch(function(ex){
    if(seq !== splitDocSeq || splitDocId !== id) return;
    unmountRrdChrome();
    box.innerHTML = UI.errorState(ex.message || "文档加载失败");
  });
}
function reqDocReaderOpenLinks(body){
  var links = body.querySelectorAll("a[href]");
  for(var i = 0; i < links.length; i++){
    links[i].setAttribute("target", "_blank");
    links[i].setAttribute("rel", "noopener noreferrer");
  }
}
/* 文档正文渲染用：在 DOMPurify 默认协议白名单基础上放行站内 hgdoc:// 引用链接 */
var REQ_DOC_SANITIZE_CFG = {
  ALLOWED_URI_REGEXP: /^(?:(?:hgdoc|https?|mailto|tel|callto|sms|cid|xmpp):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i
};
/* 正文的所有静态加工都在惰性 template 内完成，最后一次挂载，避免反复改写已渲染 DOM */
function reqDocReaderTemplate(cleanHtml){
  var tpl = document.createElement("template");
  tpl.innerHTML = cleanHtml;
  /* 阅读页头部已有文档标题：正文首个 h1 降为 h2，避免同屏两个一级标题 */
  var h1 = tpl.content.querySelector("h1");
  if(h1){
    var h2 = document.createElement("h2");
    /* 只为避免同屏两个一级标题而降级；大纲仍按原来的 H1 层级缩进 */
    h2.setAttribute("data-rrd-hlevel", "1");
    h2.innerHTML = h1.innerHTML;
    h1.replaceWith(h2);
  }
  var imgs = tpl.content.querySelectorAll("img");
  for(var i = 0; i < imgs.length; i++){
    imgs[i].setAttribute("loading", "lazy");
    imgs[i].setAttribute("decoding", "async");
  }
  /* 原始长 URL 不在正文里横向撑破版面：完整地址留在 tooltip，样式侧允许断行 */
  tpl.content.querySelectorAll("a[href]").forEach(function(a){
    if(!a.getAttribute("title")) a.setAttribute("title", a.getAttribute("href"));
  });
  return tpl;
}
/* 代码块右上角复制 / 全屏 / 折行：包一层相对定位容器，按钮不随 pre 横向滚动跑掉 */
function codeWrapPref(){
  try{ return localStorage.getItem("ds.codeWrap") !== "0"; }catch(e){ return true; }
}
function applyCodeWrapPref(root){
  var on = codeWrapPref();
  var scope = root || document;
  var wraps = scope.querySelectorAll(".code-block");
  for(var i = 0; i < wraps.length; i++) wraps[i].classList.toggle("is-nowrap", !on);
  var btns = scope.querySelectorAll("[data-code-wrap]");
  for(var j = 0; j < btns.length; j++){
    btns[j].textContent = on ? "取消自动换行" : "自动换行";
    btns[j].title = on ? "关闭代码自动换行" : "开启代码自动换行";
    btns[j].setAttribute("aria-pressed", on ? "true" : "false");
  }
}
function toggleCodeWrap(){
  try{ localStorage.setItem("ds.codeWrap", codeWrapPref() ? "0" : "1"); }catch(e){ /* 隐私模式忽略 */ }
  applyCodeWrapPref();
}
function decorateCodeBlocks(root){
  if(!root) return;
  var pres = root.querySelectorAll("pre");
  for(var i = 0; i < pres.length; i++){
    var pre = pres[i];
    if(pre.parentElement && (pre.parentElement.classList.contains("code-block") || pre.parentElement.classList.contains("code-modal"))) continue;
    var wrap = document.createElement("div");
    wrap.className = "code-block";
    pre.parentNode.insertBefore(wrap, pre);
    wrap.appendChild(pre);
    /* marked 会给围栏代码加 class="language-xxx"；编辑器插入的语言 class 可能落在 pre 上 */
    var lang = reqCodeLangOf(pre);
    /* 折叠头：左侧标题，右侧语言 / 自动换行 / 复制 / 全屏（语言常显，按钮悬停出现）；点标题展开收起 */
    var head = document.createElement("div");
    head.className = "code-head";
    var toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "code-toggle";
    toggle.setAttribute("data-code-collapse", "1");
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-label", "折叠代码块");
    toggle.innerHTML = icon("down", 12) + '<span>代码块</span>';
    head.appendChild(toggle);
    if(lang) wrap.setAttribute("data-lang", lang);
    var tag = document.createElement("span");
    tag.className = "code-lang";
    tag.textContent = reqCodeLangName(lang);
    head.appendChild(tag);
    var tools = document.createElement("div");
    tools.className = "code-tools";
    var wr = document.createElement("button");
    wr.type = "button";
    wr.className = "code-btn code-wrap";
    wr.setAttribute("data-code-wrap", "1");
    wr.setAttribute("aria-label", "代码自动换行");
    wr.textContent = codeWrapPref() ? "取消自动换行" : "自动换行";
    tools.appendChild(wr);
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "code-btn code-copy";
    btn.setAttribute("data-code-copy", "1");
    btn.setAttribute("aria-label", "复制代码");
    btn.setAttribute("title", "复制");
    btn.innerHTML = icon("copy", 12);
    tools.appendChild(btn);
    var exp = document.createElement("button");
    exp.type = "button";
    exp.className = "code-btn code-expand";
    exp.setAttribute("data-code-expand", "1");
    exp.setAttribute("aria-label", "全屏查看代码");
    exp.setAttribute("data-tip", "全屏查看");
    exp.innerHTML = icon("expand", 12);
    tools.appendChild(exp);
    head.appendChild(tools);
    wrap.insertBefore(head, pre);
    /* 行号 + 轻量高亮：只重建 pre 内部的代码行，文字内容不变（复制仍按纯文本） */
    renderCodeLines(pre, lang);
  }
  applyCodeWrapPref(root);
}
/* 宽表格：外面套一层横向滚动容器；列宽不再被压缩到挤字（min-width:min-content 见 CSS） */
function decorateTables(root){
  if(!root) return;
  var tables = root.querySelectorAll("table");
  for(var i = 0; i < tables.length; i++){
    var t = tables[i];
    if(t.parentElement && t.parentElement.classList.contains("table-wrap")) continue;
    var wrap = document.createElement("div");
    wrap.className = "table-wrap";
    t.parentNode.insertBefore(wrap, t);
    wrap.appendChild(t);
  }
}
function codeBlockText(pre){
  if(!pre) return "";
  var clone = pre.cloneNode(true);
  var stray = clone.querySelector(".code-copy");
  if(stray) stray.remove();
  return clone.textContent || "";
}

/* ---------- 阅读：右侧大纲（复用编辑页样式，状态与编辑页分开） ---------- */
var rrdTocItems = [];
var rrdTocCollapsed = {};
var rrdTocActive = null;
var rrdTocRaf = 0;
var rrdTocQuery = "";
var rrdTocDepthOnly = rrdTocDepthPref();
var rrdPendingHead = -1;      // 深链 ?h=N：打开后滚到第 N 个标题
var rrdEntryScroll = false;   // 由 loadReqDocSplitDoc 触发的重绘才做“进入定位”
var rrdSkipRestore = false;   // 上一篇/下一篇：从正文顶部开始，不恢复旧位置
var rrdPosTimer = null;
var rrdCodeEscHandler = null;

function rrdTocDepthPref(){
  try{ return localStorage.getItem("ds.reqTocDepth") === "1"; }catch(e){ return false; }
}
/* ---------- 左栏「目录 / 大纲」页签 ---------- */
var rspTab = "tree";
function rspTabPref(){
  try{ return localStorage.getItem("ds.rspTab") === "toc" ? "toc" : "tree"; }catch(e){ return "tree"; }
}
function rspHasToc(){
  var out = $("reqDocSplitOutline");
  return !!(out && out.querySelector("#rrdToc"));
}
function setRspTab(tab, persist){
  var treeBtn = document.querySelector('[data-rsp-tab="tree"]');
  var tocBtn = document.querySelector('[data-rsp-tab="toc"]');
  var tree = $("reqDocSplitTree"), out = $("reqDocSplitOutline");
  if(!treeBtn || !tocBtn || !tree || !out) return;
  var hasToc = rspHasToc();
  if(tab === "toc" && !hasToc) tab = "tree";
  rspTab = tab === "toc" ? "toc" : "tree";
  /* 宽屏把左栏整个收起；点大纲先退出宽屏，否则页签点了没有反馈 */
  var split = $("reqDocSplit");
  if(rspTab === "toc" && split && split.classList.contains("wide")){
    try{ localStorage.setItem("ds.reqDocWide", "0"); }catch(e){ /* 隐私模式忽略 */ }
    applyDocWideState();
  }
  treeBtn.setAttribute("aria-selected", rspTab === "tree" ? "true" : "false");
  tocBtn.setAttribute("aria-selected", rspTab === "toc" ? "true" : "false");
  tocBtn.hidden = !hasToc;
  tree.hidden = rspTab !== "tree";
  out.hidden = rspTab !== "toc";
  /* 底部展开条只属于目录页签；搜索态由 renderRsTreeFoot 保持隐藏 */
  var rsFoot = $("reqDocTreeFoot");
  if(rsFoot) rsFoot.hidden = rspTab !== "tree" || !!rspTreeQ || !rsFoot.firstChild;
  /* 搜索工具条跟着目录页签出现，大纲页签下不占高度 */
  var rspTools = $("reqDocTreeTools");
  if(rspTools) rspTools.hidden = rspTab !== "tree";
  var barToc = document.querySelector("#rrdBar [data-rrd-toc]");
  if(barToc){
    barToc.setAttribute("aria-pressed", rspTab === "toc" ? "true" : "false");
    var tocTip = rspTab === "toc" ? "隐藏大纲，回到文档目录" : "查看文档大纲";
    barToc.setAttribute("data-tip", tocTip);
    barToc.setAttribute("aria-label", tocTip);
  }
  if(rspTab === "toc") scheduleRrdTocActive();
  /* 窄屏左栏在正文上方：从工具条点「大纲」时把它带回视口，否则页签在屏幕外看不到反馈 */
  if(rspTab === "toc" && rrdIsNarrow()){
    var panel = $("reqDocTreePanel"), sc = rrdScrollRoot();
    if(panel && sc){
      var top = sc.scrollTop + panel.getBoundingClientRect().top - sc.getBoundingClientRect().top - (rrdStickyTopOffset() + 8);
      try{ sc.scrollTo({ top: Math.max(0, top), behavior: "smooth" }); }
      catch(e){ sc.scrollTop = Math.max(0, top); }
    }
  }
  if(persist !== false){
    try{ localStorage.setItem("ds.rspTab", rspTab); }catch(e){ /* 隐私模式忽略 */ }
  }
}
/* 阅读工具条（面包屑 + 操作）与大纲在正文卡之外：每次重绘把节点搬到页面级容器里；
   「编辑」入口与编辑中的「放弃 / 完成」都在工具条上吸顶，标题随正文滚动 */
function mountRrdChrome(box){
  var bar = $("rrdBar"), out = $("reqDocSplitOutline");
  var crumb = box && box.querySelector("#rrdCrumb");
  var acts = box && box.querySelector(".rrd-head .rrd-acts");
  var toc = box && box.querySelector("#rrdToc");
  if(bar){
    bar.innerHTML = "";
    if(crumb && acts){
      /* 页头在阅读态让位（见 views-req-docs.css 顶部收敛），返回入口挪到工具条最左 */
      var back = document.createElement("button");
      back.className = "rrd-bar-back";
      back.type = "button";
      var backTip = (rrdOverlay && !reqDocTabReading()) ? "收起这篇文档，回到当前页签" : "收起这篇文档，回到左侧目录";
      back.title = backTip;
      back.setAttribute("aria-label", backTip);
      back.innerHTML = icon("left", 15);
      back.addEventListener("click", leaveRrdDocToTree);
      bar.appendChild(back);
      bar.appendChild(crumb);
      bar.appendChild(acts);
      bar.hidden = false;
    }else{
      bar.hidden = true;
    }
  }
  if(out){
    out.innerHTML = "";
    if(toc) out.appendChild(toc);
  }
  setRspTab(rspHasToc() ? rspTabPref() : "tree", false);
}
function unmountRrdChrome(){
  docLeaseStop(true);
  document.body.classList.remove("doc-reader-open");
  var bar = $("rrdBar");
  if(bar){ bar.hidden = true; bar.innerHTML = ""; }
  var out = $("reqDocSplitOutline");
  if(out) out.innerHTML = "";
}
/* 阅读工具条最左的「返回」：只收起当前文档。
   阅读页签下留在左树右文布局；从列表 / 看板 / 动态等页签打开的覆盖态则回到原页签。
   以前一律切到「列表」页签，读一篇再返回就跳到列表布局、丢掉目录位置（2026-12-15 按反馈调整） */
function leaveRrdDocToTree(){
  if(rrdInline && rrdInline.conflict){
    toast("这篇文档有他人修改，请先点状态条加载最新内容或保存后再返回", "warn");
    return;
  }
  if(rrdInline && !rrdInline.live){
    toast("正在编辑这篇文档，请先点「完成」或「放弃」再返回", "warn");
    return;
  }
  var done = (rrdOverlay && !reqDocTabReading()) ? rrdCloseOverlayToTab : rrdShowEmptyPane;
  if(rrdInline && rrdInline.live){ rrdLiveFlushExit(done); return; }
  done();
}
/* 收起正文后回到「从左侧选择文档阅读」空态；空态自带新建入口，目录仍留在左侧 */
function rrdShowEmptyPane(){
  clearReqDocReaderHash();
  splitDocId = null;
  rrdDocDetail = null;
  rrdPendingHead = -1;
  disposeReqSheetReader();
  unmountRrdChrome();
  document.body.classList.remove("doc-cmt-open");
  document.body.classList.remove("doc-reader-open");
  var box = $("reqDocReader");
  if(box){
    box.innerHTML = '<div class="rrd-empty">'
      + '<div class="rrd-empty-title"><span class="desk-only">从左侧选择文档阅读</span><span class="mob-inline">从上方目录选择文档</span></div>'
      + '<div class="rrd-empty-text"><span class="desk-only">选中左侧文档即可阅读；也可以直接新建一篇。</span><span class="mob-inline">点上方目录里的文档即可阅读；也可以直接新建一篇。</span></div>'
      + '<button class="btn sm" type="button" data-rrd-new style="margin-top:12px">新建文档</button>'
      + '</div>';
  }
  renderReqDocSplit();
  syncRrdDocTitle();
}
function setRrdTocVisible(on){
  /* 窄屏目录默认折叠：工具条点「大纲」先把页头展开，否则页签/大纲都被收起来看不出反馈 */
  if(on && rrdIsNarrow() && rrdTreeFolded) setRrdTreeFold(false, true);
  setRspTab(on ? "toc" : "tree");
}
function setRrdTocDepthOnly(on){
  rrdTocDepthOnly = !!on;
  try{ localStorage.setItem("ds.reqTocDepth", on ? "1" : "0"); }catch(e){ /* 隐私模式忽略 */ }
  var b = $("rrdTocDepth");
  if(b){
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.classList.toggle("on", !!on);
  }
  renderRrdToc();
  refreshRrdTocActive();
}
/* noAnchor=true（可编辑正文）：不改标题 DOM、不插「复制本节链接」按钮。
   可编辑正文里任何注入节点都会被 Vditor 序列化进 Markdown */
function collectRrdToc(root, noAnchor){
  rrdTocItems = [];
  var scope = root || $("reqDocReaderBody");
  if(!scope) return;
  var hs = scope.querySelectorAll("h1,h2,h3,h4,h5,h6,p.UniverHeading[aria-level]");
  var items = [];
  for(var i = 0; i < hs.length; i++){
    var el = hs[i];
    var text = (el.textContent || "").replace(/\s+/g, " ").trim();
    if(!text) continue;
    var anchor = "r" + items.length;
    var tag = el.tagName.toUpperCase();
    var level = parseInt(el.getAttribute("data-rrd-hlevel") || (tag.charAt(0) === "H" ? tag.charAt(1) : el.getAttribute("aria-level")), 10) || 1;
    if(!noAnchor){
      el.setAttribute("data-rtoc", anchor);
      /* 标题左侧浮出「复制本节链接」，深链参数 h 就是这里的序号 */
      var linkBtn = document.createElement("button");
      linkBtn.type = "button";
      linkBtn.className = "rrd-anchor";
      linkBtn.setAttribute("data-rrd-anchor", String(items.length));
      linkBtn.setAttribute("title", "复制本节链接");
      linkBtn.setAttribute("aria-label", "复制本节链接");
      linkBtn.innerHTML = icon("link", 12);
      el.insertBefore(linkBtn, el.firstChild);
    }
    items.push({ anchor: anchor, level: level, text: text, depth: 0, parent: null, hasChild: false });
  }
  /* 与编辑页同一口径：按标题级别栈算缩进，H1 后直接跟 H3 不多缩两层 */
  var stack = [];
  items.forEach(function(t){
    while(stack.length && stack[stack.length - 1].level >= t.level) stack.pop();
    t.depth = Math.min(stack.length, 3);
    t.parent = stack.length ? stack[stack.length - 1].anchor : null;
    stack.push(t);
  });
  var byAnchor = {};
  items.forEach(function(t){ byAnchor[t.anchor] = t; });
  items.forEach(function(t){
    if(t.parent && byAnchor[t.parent]) byAnchor[t.parent].hasChild = true;
  });
  rrdTocItems = items;
}
function renderRrdToc(){
  var body = $("rrdTocBody");
  if(!body) return;
  if(!rrdTocItems.length){
    body.innerHTML = '<div class="rt-empty">正文里用标题样式写几段（一级/二级标题），这里会自动生成大纲。</div>';
    return;
  }
  var q = rrdTocQuery;
  var pool = rrdTocDepthOnly
    ? rrdTocItems.filter(function(t){ return t.level <= 2; })
    : rrdTocItems.slice();
  if(!pool.length){
    body.innerHTML = '<div class="rt-empty">这篇没有一、二级标题；关掉顶部「一二级」可看全部层级。</div>';
    return;
  }
  var hidden = {};
  if(q){
    /* 筛选：命中项连同它的上级一起留下，忽略折叠状态 */
    var idx = {};
    pool.forEach(function(t){ idx[t.anchor] = t; });
    var keep = {};
    var ql = q.toLowerCase();
    pool.forEach(function(t){
      if(t.text.toLowerCase().indexOf(ql) < 0) return;
      keep[t.anchor] = true;
      var p = t.parent;
      while(p && idx[p]){ keep[p] = true; p = idx[p].parent; }
    });
    pool = pool.filter(function(t){ return keep[t.anchor]; });
    if(!pool.length){
      body.innerHTML = '<div class="rt-empty">没有匹配「' + esc(q) + '」的标题。</div>';
      return;
    }
  }else if(!rrdTocDepthOnly){
    rrdTocItems.forEach(function(t){
      if(t.parent && (rrdTocCollapsed[t.parent] || hidden[t.parent])) hidden[t.anchor] = true;
    });
  }
  var flat = !!q || rrdTocDepthOnly;
  var html = "";
  pool.forEach(function(t){
    if(hidden[t.anchor]) return;
    var lv = Math.min(t.depth + 1, 4);
    var caret = (!flat && t.hasChild)
      ? '<span class="rt-caret' + (rrdTocCollapsed[t.anchor] ? " collapsed" : "") + '" data-rtoc-fold="' + t.anchor + '">' + icon("chevronDown", 12) + '</span>'
      : '<span class="rt-caret"></span>';
    html += '<button class="rt-item rt-lv' + lv + (t.anchor === rrdTocActive ? " active" : "") + '"' +
      ' type="button" data-rtoc-go="' + t.anchor + '" title="' + esc(t.text) + '">' +
      caret + '<span class="rt-text">' + esc(t.text) + '</span></button>';
  });
  body.innerHTML = html;
}
function rebuildRrdToc(){
  collectRrdToc();
  renderRrdToc();
  refreshRrdTocActive();
}
function rrdScrollRoot(){
  var el = $("reqDocReader");
  while(el && el !== document.body && el !== document.documentElement){
    var cs = window.getComputedStyle(el);
    if(/(auto|scroll)/.test(cs.overflowY)) return el;
    el = el.parentElement;
  }
  return null;
}
function markRrdTocActive(anchor){
  if(!anchor || anchor === rrdTocActive) return;
  rrdTocActive = anchor;
  var body = $("rrdTocBody");
  if(!body) return;
  var prev = body.querySelector(".rt-item.active");
  if(prev) prev.classList.remove("active");
  var next = body.querySelector('[data-rtoc-go="' + anchor + '"]');
  if(!next) return;
  next.classList.add("active");
  /* 当前项滚出大纲可视区时，在大纲内部跟随，不带动整页滚动 */
  var br = body.getBoundingClientRect(), nr = next.getBoundingClientRect();
  if(nr.top < br.top || nr.bottom > br.bottom){
    body.scrollTop += nr.top - br.top - 8;
  }
}
function scrollToRrdToc(anchor){
  var root = $("reqDocReaderBody");
  if(!root) return;
  /* 编辑态正文是 Univer 画布，没有 [data-rtoc] 锚点：按大纲项的标题文字定位并选中，
     doc.setSelection 会把目标行滚进视口，效果与阅读态的锚点滚动一致 */
  if(rrdInline && rrdInline.view){
    var hit = null;
    for(var i = 0; i < rrdTocItems.length; i++){
      if(rrdTocItems[i].anchor === anchor){ hit = rrdTocItems[i]; break; }
    }
    if(hit && hit.text){
      var liveStart = null;
      if(rrdInline.live && typeof rrdInline.view.locateStart === "function"){
        try{ liveStart = rrdInline.view.locateStart(hit.text); }catch(e){ liveStart = null; }
      }
      if(liveStart && rrdInline.live && typeof rrdInline.view.scrollToIndexAt === "function"){
        /* 单一可编辑面里大纲只是导航：只查位置滚到该段即可。这里不能先设选区，
           选区落在可编辑区会让正文接管焦点（移动端弹键盘） */
        try{ rrdInline.view.scrollToIndexAt(liveStart.start); }catch(e){ /* 忽略 */ }
      }else{
        var rg = null;
        try{ rg = rrdInline.view.locateText(hit.text); }catch(e){ rg = null; }
        /* 旧阅读画布：定位后只留光标并滚到该段，不整行选中 */
        if(rg && typeof rrdInline.view.landAt === "function"){
          try{ rrdInline.view.landAt(rg.start); }catch(e){ /* 忽略 */ }
        }
      }
      markRrdTocActive(anchor);
    }
    return;
  }
  var el = root.querySelector('[data-rtoc="' + anchor + '"]');
  if(!el) return;
  var sc = rrdScrollRoot();
  if(sc){
    var top = sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top - (rrdStickyTopOffset() + 4);
    if(top < 0) top = 0;
    try{ sc.scrollTo({ top: top, behavior: "smooth" }); }
    catch(e){ sc.scrollTop = top; }
  }else{
    var top2 = el.getBoundingClientRect().top + (window.pageYOffset || 0) - 76;
    if(top2 < 0) top2 = 0;
    try{ window.scrollTo({ top: top2, behavior: "smooth" }); }
    catch(e){ window.scrollTo(0, top2); }
  }
  markRrdTocActive(anchor);
}
/* ---------- 阅读位置记忆：按文档记「标题 + 偏移」，换缩放也能落回原处 ---------- */
function rrdPosMap(){
  try{
    var o = JSON.parse(localStorage.getItem("hg.docPos") || "{}");
    return o && typeof o === "object" ? o : {};
  }catch(e){ return {}; }
}
function saveRrdPosNow(){
  if(!splitDocId) return;
  /* 旧阅读就地编辑态没有阅读锚点，滚动只用于收起页头：不写阅读位置；live 仍是阅读页面，照常记忆 */
  if(rrdInline && !rrdInline.live) return;
  var rd = $("reqDocReader"), sc = rrdScrollRoot();
  if(!rd || !sc || !rd.offsetParent) return;
  var map = rrdPosMap();
  var top = Math.round(sc.scrollTop);
  if(top < 80){
    delete map[splitDocId];
  }else{
    var anchor = rrdTocActive || "";
    var el = anchor ? document.querySelector('#reqDocReaderBody [data-rtoc="' + anchor + '"]') : null;
    map[splitDocId] = {
      a: anchor,
      /* 标题顶边相对滚动容器顶边的距离：恢复时按同样关系摆放 */
      d: el ? Math.round(el.getBoundingClientRect().top - sc.getBoundingClientRect().top) : 0,
      t: top,
      ts: Date.now()
    };
  }
  var keys = Object.keys(map);
  if(keys.length > 80){
    keys.sort(function(a, b){ return (map[a].ts || 0) - (map[b].ts || 0); });
    keys.slice(0, keys.length - 80).forEach(function(k){ delete map[k]; });
  }
  try{ localStorage.setItem("hg.docPos", JSON.stringify(map)); }catch(e){ /* 存储不可用 */ }
}
function scheduleRrdPosSave(){
  /* 旧阅读就地编辑时页面滚动只用于收起页头，不代表阅读位置：不记忆、不覆盖原有落点 */
  if(rrdInline && !rrdInline.live) return;
  if(rrdPosTimer) clearTimeout(rrdPosTimer);
  rrdPosTimer = setTimeout(function(){ rrdPosTimer = null; saveRrdPosNow(); }, 600);
}
function restoreRrdPos(id){
  if(!id) return false;
  var rec = rrdPosMap()[id];
  if(!rec || !rec.ts || Date.now() - rec.ts > 30 * 86400000) return false;
  var sc = rrdScrollRoot(), body = $("reqDocReaderBody");
  if(!sc || !body) return false;
  var el = rec.a ? body.querySelector('[data-rtoc="' + rec.a + '"]') : null;
  var top = el
    ? sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top - (rec.d || 0)
    : rec.t;
  if(!(top > 40)) return false;
  /* 无章节锚点的落点若还没把正文滚过顶边，说明还停在标题区，按刚打开处理：
     放行后交给 scrollRrdToBodyTop 对齐页工具条；否则旧版自动进入时记下的落点
     会让老文档每次重开都把顶部工具条顶出视口 */
  if(!el){
    if(top <= body.getBoundingClientRect().top - sc.getBoundingClientRect().top) return false;
  }
  sc.scrollTop = top;
  refreshRrdTocActive();
  return true;
}
/* 顶部阅读工具条占住的高度：定位落点要避开它，否则目标标题/正文顶被压在条下 */
function rrdStickyTopOffset(){
  var bar = $("rrdBar");
  if(bar && !bar.hidden) return bar.offsetHeight || 0;
  return 0;
}
function scrollRrdToBodyTop(){
  var sc = rrdScrollRoot(), rd = $("reqDocReader");
  if(!sc || !rd) return;
  var scTop = sc.getBoundingClientRect().top;
  /* 阅读态与列表共用页工具条（范围 / 筛选 / 显示 / 操作）：
     进入文档时把它留在视口顶部，而不是整条顶出去，顶部与列表保持一致；窄屏目录在正文上方，仍按原逻辑 */
  var pageBar = document.querySelector("#reqDocListPage > .page-toolbar");
  if(pageBar && pageBar.offsetHeight > 0 && sc === $("view-requirements") && window.innerWidth > 760){
    sc.scrollTop = Math.max(0, sc.scrollTop + pageBar.getBoundingClientRect().top - scTop);
    return;
  }
  var top = sc.scrollTop + rd.getBoundingClientRect().top - scTop - (rrdStickyTopOffset() + 8);
  sc.scrollTop = Math.max(0, top);
}
function flashRrdHeading(anchor){
  var body = $("reqDocReaderBody");
  if(!body) return;
  var el = body.querySelector('[data-rtoc="' + anchor + '"]');
  if(!el && rrdInline && rrdInline.live){
    var idx = -1;
    for(var i = 0; i < rrdTocItems.length; i++) if(rrdTocItems[i].anchor === anchor){ idx = i; break; }
    if(idx < 0) return;
    var hs = Array.prototype.filter.call(body.querySelectorAll("h1,h2,h3,h4,h5,h6"), function(h){
      return (h.textContent || "").trim();
    });
    el = hs[idx] || null;
  }
  if(!el) return;
  el.classList.add("rrd-flash");
  setTimeout(function(){ el.classList.remove("rrd-flash"); }, 1700);
}
/* 打开文档后的落点：深链标题 > 翻页置顶 > 上次阅读位置 > 正文顶部 */
function applyRrdEntryScroll(id){
  if(!rrdEntryScroll) return;
  rrdEntryScroll = false;
  var head = rrdPendingHead;
  rrdPendingHead = -1;
  if(head >= 0 && rrdTocItems[head]){
    scrollToRrdToc(rrdTocItems[head].anchor);
    flashRrdHeading(rrdTocItems[head].anchor);
    updateRrdScrollUI();
    return;
  }
  if(rrdSkipRestore){
    rrdSkipRestore = false;
    scrollRrdToBodyTop();
  }else if(!restoreRrdPos(id)){
    scrollRrdToBodyTop();
  }
  updateRrdScrollUI();
}
/* ---------- 回到顶部 + 右侧阅读进度 ---------- */
function updateRrdScrollUI(){
  var rd = $("reqDocReader");
  var topBtn = $("rrdTop"), prog = $("rrdProgress"), fill = $("rrdProgressFill");
  var sc = rrdScrollRoot();
  if(!rd || !sc || !rd.offsetParent){
    if(topBtn) topBtn.hidden = true;
    if(prog) prog.hidden = true;
    return;
  }
  var max = sc.scrollHeight - sc.clientHeight;
  var y = max > 0 ? Math.max(0, Math.min(1, sc.scrollTop / max)) : 0;
  if(fill) fill.style.transform = "scaleY(" + y.toFixed(4) + ")";
  if(prog) prog.hidden = max < 240;
  if(topBtn) topBtn.hidden = sc.scrollTop < 320;
}
function scrollRrdTop(){
  var sc = rrdScrollRoot();
  if(!sc) return;
  try{ sc.scrollTo({ top: 0, behavior: "smooth" }); }
  catch(e){ sc.scrollTop = 0; }
}
/* ---------- 阅读页动作：复制正文 / 复制链接 / 打印 / 代码全屏 / 上一篇下一篇 ---------- */
function rrdHashParam(name){
  var h = String(window.location.hash || "");
  var q = h.indexOf("?");
  if(q < 0) return "";
  var parts = h.substring(q + 1).split("&");
  for(var i = 0; i < parts.length; i++){
    var kv = parts[i].split("=");
    if(decodeURIComponent(kv[0]) === name) return decodeURIComponent(kv[1] || "");
  }
  return "";
}
/* 深链约定：#/requirements?doc=<id>&view=read[&h=标题序号]，h 是阅读大纲里的序号 */
function rrdDocLinkUrl(id, headIndex){
  return deepLinkBase()
    + deepLinkHash("requirements", {
      doc: id,
      view: "read",
      h: headIndex >= 0 ? headIndex : ""
    });
}
/* 选区深链：q 是选区开头的一段文字（截断），阅读页按文本查找定位并闪烁。
   不写 sel 偏移：编辑器的 dataStream 偏移与阅读页渲染文本的偏移不是同一套坐标 */
function rrdDocSelLinkUrl(id, text){
  var q = String(text || "").replace(/\s+/g, " ").trim().slice(0, 120);
  return deepLinkBase()
    + deepLinkHash("requirements", {
      doc: id,
      view: "read",
      q: q
    });
}
function rrdPlainText(){
  if(rrdDocDetail && rrdDocDetail.format === "sheet" && reqSheetReaderView){
    try{ return sheetSnapshotText(reqSheetReaderView.getSnapshot()); }catch(e){ return ""; }
  }
  var body = $("reqDocReaderBody");
  if(!body) return "";
  /* 按钮文案（复制 / 语言标签）不属于正文；.rrd-inline-mount 是不可见的预热副本。
     克隆到屏外取 innerText，保留换行与列表结构 */
  var clone = body.cloneNode(true);
  clone.querySelectorAll(".rrd-inline-mount,.code-head,.code-tools,.code-lang,.rrd-anchor,.vditor-toolbar,.vditor-panel,.vditor-tip,.vditor-counter,.vditor-outline,.vditor-resize").forEach(function(n){ n.remove(); });
  var host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-9999px;top:0;width:760px;";
  host.appendChild(clone);
  document.body.appendChild(host);
  var text = clone.innerText || clone.textContent || "";
  host.remove();
  return text;
}
function copyRrdBody(){
  var text = String(rrdPlainText()).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if(!text){ toast("正文是空的，没有可复制的内容", "warn"); return; }
  UI.copyText(text, "已复制正文（" + text.length + " 字）");
}
function copyRrdLink(){
  if(!splitDocId) return;
  copyDeepLink(rrdDocLinkUrl(splitDocId, -1), "已复制文档链接");
}
/* 显式优化图片存储：长期只读的热门文档不必进编辑也能把内联 base64 转成附件 */
function docHasInlineImages(d){
  if(!d) return false;
  var s = d.format === "sheet" ? d.sheetContent : d.content;
  return !!s && s.indexOf("data:image/") >= 0;
}
function optimizeRrdDocImages(){
  var id = splitDocId;
  if(!id) return;
  var d = reqDocById(id);
  if(d && !canEditDocBody(d)){ toast("你对该文档没有编辑权限", "warn"); return; }
  API.post("/api/req-docs/" + encodeURIComponent(id) + "/optimize-images").then(function(res){
    var n = (res && res.converted) || 0;
    if(n <= 0){ toast("这篇文档没有需要转存的内联图片", "fs"); return; }
    var saved = (res && res.savedBytes) || 0;
    toast("已把 " + n + " 张内联图片转为附件" + (saved > 0 ? "，正文减小 " + sizeLabel(saved) : ""), "fs");
    if(splitDocId === id) loadReqDocSplitDoc(id);
  }).catch(function(ex){ toast(ex.message || "优化失败，请稍后再试", "bad"); });
}
function printRrdDoc(){
  var body = $("reqDocReaderBody");
  if(!body || !(body.textContent || "").trim()){ toast("正文为空，没有可打印的内容", "warn"); return; }
  var title = (rrdDocDetail && rrdDocDetail.title) || "文档";
  var write = function(relHtml){
    var clone = body.cloneNode(true);
    clone.querySelectorAll(".rrd-inline-mount,.code-head,.code-tools,.code-btn,.code-lang,.rrd-anchor,.vditor-toolbar,.vditor-panel,.vditor-tip,.vditor-counter,.vditor-outline,.vditor-resize").forEach(function(n){ n.remove(); });
    /* 划线评论的高亮只是屏幕上的定位线索，打印成黄色底纹反而干扰交付件；
       查找高亮同理，都是临时 DOM，不能进打印件 */
    clone.querySelectorAll("mark.rrd-hl,mark.rrd-hit").forEach(function(m){
      m.replaceWith(document.createTextNode(m.textContent));
    });
    clone.normalize();
    var win = window.open("", "_blank");
    if(!win){ toast("浏览器阻止了弹出窗口，请允许后重试", "warn"); return; }
    win.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title>'
      + '<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.7;font-size:14px;color:#222;}'
      + 'h1{font-size:22px;border-bottom:1px solid #ddd;padding-bottom:8px;}img{max-width:100%;}'
      + 'table{border-collapse:collapse;width:100%;}td,th{border:1px solid #ccc;padding:6px 8px;}'
      + '.table-wrap{overflow:visible;}'
      + 'pre{background:#f6f7f9;padding:10px;border-radius:6px;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-word;}'
      + '.rr-print-rel{margin-top:28px;padding-top:14px;border-top:1px solid #ddd;page-break-inside:avoid;}'
      + '.rr-print-rel h2{font-size:15px;margin:14px 0 4px;}'
      + '.rr-print-rel ul{margin:0;padding-left:20px;}'
      + '.rr-print-rel .ri-meta{color:#666;font-size:12px;}'
      + '.rr-print-rel .ri-none{color:#666;font-size:13px;margin:0;}'
      + '@media print{body{margin:0;max-width:none;}'
      + 'h1,h2,h3,h4{break-after:avoid;}'
      + 'pre,blockquote,tr{break-inside:avoid;}'
      + 'a[href^="http"]::after{content:" (" attr(href) ")";font-size:12px;color:#666;}'
      + '}</style></head><body>'
      + '<h1>' + esc(title) + '</h1>' + clone.innerHTML + relHtml + '</body></html>');
    win.document.close();
    setTimeout(function(){ win.print(); }, 300);
  };
  /* 关联区是进视口才取数的，打印时可能还没数据，先补取再拼到正文后面 */
  if(!rrdRelBoxLoaded(splitDocId)){
    loadRrdRelLists(splitDocId).then(function(){ write(rrdRelPrintHtml()); }, function(){ write(""); });
    return;
  }
  write(rrdRelPrintHtml());
}
function closeRrdCodeModal(){
  var m = document.getElementById("rrdCodeModal");
  if(m) m.remove();
  if(rrdCodeEscHandler){
    document.removeEventListener("keydown", rrdCodeEscHandler, true);
    rrdCodeEscHandler = null;
  }
}
function openCodeFullscreen(block){
  var pre = block ? block.querySelector("pre") : null;
  if(!pre) return;
  closeRrdCodeModal();
  var lang = block.getAttribute("data-lang") || "";
  var modal = document.createElement("div");
  modal.className = "code-modal";
  modal.id = "rrdCodeModal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", "代码全屏查看");
  modal.innerHTML = '<div class="code-modal-panel">' +
      '<div class="code-modal-head">' +
        '<span class="code-modal-lang">' + esc(lang ? reqCodeLangName(lang) : "") + '</span>' +
        '<button class="code-btn" type="button" data-code-copy="1" aria-label="复制代码">' + icon("copy", 12) + '<span>复制</span></button>' +
        '<button class="code-btn" type="button" data-code-close="1" aria-label="关闭全屏">' + icon("close", 12) + '</button>' +
      '</div>' +
      '<pre class="code-modal-pre"></pre>' +
    '</div>';
  modal.querySelector(".code-modal-pre").textContent = codeBlockText(pre);
  if(!codeWrapPref()) modal.querySelector(".code-modal-panel").classList.add("is-nowrap");
  modal.addEventListener("click", function(e){
    if(e.target === modal || e.target.closest("[data-code-close]")) closeRrdCodeModal();
  });
  document.body.appendChild(modal);
  rrdCodeEscHandler = function(e){
    if(e.key === "Escape"){
      e.stopPropagation();
      closeRrdCodeModal();
    }
  };
  document.addEventListener("keydown", rrdCodeEscHandler, true);
}
function closeRrdMore(){
  var menu = $("rrdMoreMenu");
  if(menu) menu.hidden = true;
  var btn = document.querySelector("#rrdBar [data-rrd-more]");
  if(btn) btn.setAttribute("aria-expanded", "false");
}
function closeRrdAiMenu(){
  var menu = $("rrdAiMenu");
  if(menu) menu.hidden = true;
  var btn = document.querySelector("#rrdBar [data-rrd-ai]");
  if(btn) btn.setAttribute("aria-expanded", "false");
}
/* 评论卡片「⋯」菜单：同一时刻只开一个 */
function closeRrdCommentMenus(exceptId){
  var toggles = document.querySelectorAll("#rrdCommentList [data-rrd-cmenu]");
  for(var i = 0; i < toggles.length; i++){
    var id = toggles[i].getAttribute("data-rrd-cmenu");
    if(exceptId != null && String(id) === String(exceptId)) continue;
    var menu = $("rrdcMenu-" + id);
    if(menu) menu.hidden = true;
    toggles[i].setAttribute("aria-expanded", "false");
  }
}
function reqDocReaderSrc(){
  var doc = rrdDocDetail;
  if(!doc || !splitDocId || doc.id !== splitDocId) return null;
  /* 工具条按钮是纯图标，不适合替换成「生成中…」文案，进度由 AI 进度弹窗承载 */
  return { mode: "read", docId: doc.id, title: doc.title, reqId: doc.reqId, docType: doc.docType };
}
/* 阅读页 AI 菜单：能力注册表优先；注册表未到时用同一组静态入口，行为与改造前一致 */
function rrdAiMenuHtml(canWrite, hasProject){
  return aiMenuHtml("reqdoc.reader", {
    actAttr: "data-rrd-ai-act",
    acts: { "reqdoc.summary": "summary", "reqdoc.ask": "ask",
      "reqdoc.split": "split", "reqdoc.audit": "audit", "reqdoc.testcases": "cases",
      "reqdoc.toc": "toc", "reqdoc.comment_summary": "comment_summary",
      "doc.search": "search" },
    canWrite: canWrite,
    hasProject: hasProject,
    titles: {
      "reqdoc.summary": "按章节分段生成这篇文档的摘要，只读草稿，不写正文",
      "reqdoc.ask": "就这篇文档提问，回答只引用检索到的章节",
      "reqdoc.split": "用 AI 把当前文档拆成工作项草稿，勾选确认后才会创建",
      "reqdoc.audit": "用 AI 检查文档里的功能点是否都有工作项覆盖",
      "reqdoc.testcases": "从当前文档生成测试用例草稿，勾选确认后才会创建",
      "reqdoc.toc": "读标题树提出移动 / 升降级 / 合并建议，预览确认后才写入正文",
      "reqdoc.comment_summary": "总结文档评论的结论、未决问题与待办，只读不发表",
      "doc.search": "在所有可见文档里按关键词找章节，回答带文档与章节引用，只读不改"
    },
    fallback: [
      { id: "reqdoc.summary", act: "summary", label: "生成摘要",
        title: "按章节分段生成这篇文档的摘要，只读草稿，不写正文" },
      { id: "reqdoc.ask", act: "ask", label: "提问文档",
        title: "就这篇文档提问，回答只引用检索到的章节" },
      { id: "doc.search", act: "search", label: "跨文档检索",
        title: "在所有可见文档里按关键词找章节，回答带文档与章节引用，只读不改" },
      { id: "reqdoc.split", act: "split", label: "拆成工作项", when: canWrite,
        title: "用 AI 把当前文档拆成工作项草稿，勾选确认后才会创建" },
      { id: "reqdoc.audit", act: "audit", label: "检查完成度",
        title: "用 AI 检查文档里的功能点是否都有工作项覆盖" },
      { id: "reqdoc.testcases", act: "cases", label: "生成测试用例", when: canWrite && hasProject,
        title: "从当前文档生成测试用例草稿，勾选确认后才会创建" },
      { id: "reqdoc.toc", act: "toc", label: "整理目录", when: canWrite,
        title: "读标题树提出移动 / 升降级 / 合并建议，预览确认后才写入正文" },
      { id: "reqdoc.comment_summary", act: "comment_summary", label: "总结评论",
        title: "总结文档评论的结论、未决问题与待办，只读不发表" }
    ]
  });
}
/* 左侧文档树的先序顺序 = 阅读时的上一篇/下一篇顺序 */
function rrdDocOrder(){
  var out = [];
  function walk(nodes){
    (nodes || []).forEach(function(n){
      if(n.kind === "doc"){ out.push(n.doc); walk(n.children); }
      else walk(n.children);
    });
  }
  reqDocGroupsCache.forEach(function(g){ walk(g.nodes); });
  return out;
}
function renderRrdPager(docId){
  var box = $("rrdPager");
  if(!box) return;
  var order = rrdDocOrder();
  var i = -1;
  for(var k = 0; k < order.length; k++) if(order[k].id === docId){ i = k; break; }
  var prev = i > 0 ? order[i - 1] : null;
  var next = i >= 0 && i < order.length - 1 ? order[i + 1] : null;
  if(!prev && !next){ box.hidden = true; box.innerHTML = ""; return; }
  function item(d, dir){
    if(!d) return "";
    return '<button class="rrd-pager-item ' + dir + '" type="button" data-rrd-open="' + esc(d.id) + '">' +
      '<span class="pp-dir">' + (dir === "prev" ? "上一篇" : "下一篇") + '</span>' +
      '<span class="pp-name">' + esc(d.title) + '</span></button>';
  }
  box.innerHTML = item(prev, "prev") + item(next, "next");
  box.hidden = false;
}
function refreshRrdTocActive(){
  if(!rrdTocItems.length || splitDocId == null) return;
  var rd = $("reqDocReader");
  if(!rd || !rd.offsetParent) return;
  var root = $("reqDocReaderBody");
  if(!root) return;
  var line = 128;
  var cur = rrdTocItems[0].anchor;
  /* 可编辑正文没有 data-rtoc：按文档顺序取标题元素（与 collectRrdToc 的顺序一致） */
  var liveHeads = null;
  if(rrdInline && rrdInline.live){
    liveHeads = Array.prototype.filter.call(root.querySelectorAll("h1,h2,h3,h4,h5,h6"), function(h){
      return (h.textContent || "").trim();
    });
  }
  for(var i = 0; i < rrdTocItems.length; i++){
    var el = liveHeads ? liveHeads[i] : root.querySelector('[data-rtoc="' + rrdTocItems[i].anchor + '"]');
    if(!el) continue;
    if(el.getBoundingClientRect().top <= line) cur = rrdTocItems[i].anchor;
    else break;
  }
  markRrdTocActive(cur);
}
function scheduleRrdTocActive(){
  if(rrdTocRaf) return;
  rrdTocRaf = requestAnimationFrame(function(){
    rrdTocRaf = 0;
    refreshRrdTocActive();
    updateRrdScrollUI();
    scheduleRrdPosSave();
  });
}
/* 查找高亮只画不改：可编辑正文里插 mark 会被 Vditor 序列化进 Markdown，
   所以优先用 CSS Custom Highlight；不支持时只在只读正文退回 mark */
var RRD_FIND_HL = "rrd-find";
var RRD_FIND_HL_CUR = "rrd-find-current";
function rrdFindHlSupported(){
  return !!(window.CSS && CSS.highlights && typeof window.Highlight === "function");
}
function rrdClearFindHighlights(){
  try{
    if(rrdFindHlSupported()){
      CSS.highlights.delete(RRD_FIND_HL);
      CSS.highlights.delete(RRD_FIND_HL_CUR);
    }
  }catch(e){ /* 忽略 */ }
}
function rrdClearFindMarks(){
  var body = $("reqDocReaderBody");
  rrdFindHits = [];
  rrdClearFindHighlights();
  if(!body) return;
  var marks = body.querySelectorAll("mark.rrd-hit");
  for(var i = 0; i < marks.length; i++){
    var m = marks[i];
    if(m.parentNode) m.parentNode.replaceChild(document.createTextNode(m.textContent), m);
  }
  if(marks.length) body.normalize();
}
function rrdUpdateFindCount(){
  var cnt = $("rrdFindCount");
  if(!cnt) return;
  cnt.textContent = rrdFindSaving ? "保存中…"
    : (!rrdFindQuery ? "" : (rrdFindHits.length ? ((rrdFindIdx + 1) + " / " + rrdFindHits.length) : "无匹配"));
  var bar = $("rrdFindBar");
  var prev = bar && bar.querySelector('[data-rrd-find="prev"]');
  var next = bar && bar.querySelector('[data-rrd-find="next"]');
  if(prev) prev.disabled = !rrdFindHits.length;
  if(next) next.disabled = !rrdFindHits.length;
  /* 替换只对「新阅读 + Markdown + 可编辑 + 未锁阅读」开放；其余情形保持只有查找 */
  var can = rrdFindCanReplace();
  if(bar){
    bar.classList.toggle("has-repl", can);
    var rin = bar.querySelector("#rrdFindRepl");
    if(rin) rin.hidden = !can;
    var rbtn = bar.querySelector('[data-rrd-find="repl"]');
    var rabtn = bar.querySelector('[data-rrd-find="replall"]');
    if(rbtn){ rbtn.hidden = !can; rbtn.disabled = !can || rrdFindSaving || !rrdFindHits.length; }
    if(rabtn){ rabtn.hidden = !can; rabtn.disabled = !can || rrdFindSaving || !rrdFindHits.length; }
  }
}
function rrdFindHitBlock(hit){
  if(!hit) return null;
  if(hit.mark) return hit.mark;
  var r = hit.range;
  if(!r) return null;
  var n = r.startContainer;
  var el = n && (n.nodeType === 1 ? n : n.parentElement);
  return el ? (el.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th,div") || el) : null;
}
function rrdFocusFindHit(){
  if(rrdFindHlSupported()){
    try{
      CSS.highlights.delete(RRD_FIND_HL_CUR);
      var cur = rrdFindHits[rrdFindIdx];
      if(cur && cur.range) CSS.highlights.set(RRD_FIND_HL_CUR, new Highlight(cur.range));
    }catch(e){ /* 高亮失败不影响跳转 */ }
  }else{
    rrdFindHits.forEach(function(h, i){ if(h.mark) h.mark.classList.toggle("on", i === rrdFindIdx); });
  }
  var block = rrdFindHitBlock(rrdFindHits[rrdFindIdx]);
  if(block && block.scrollIntoView) block.scrollIntoView({ block: "center", behavior: "smooth" });
  rrdUpdateFindCount();
}
function rrdRunFind(query){
  var body = $("reqDocReaderBody");
  rrdClearFindMarks();
  rrdFindQuery = String(query || "").trim();
  if(!body || !rrdFindQuery){ rrdFindIdx = -1; rrdUpdateFindCount(); return; }
  var walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode: function(n){
      var host = n.parentNode;
      if(!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if(!host || host.nodeType !== 1) return NodeFilter.FILTER_REJECT;
      /* .rrd-inline-mount 是预热用的隐形副本，.vditor-wysiwyg__pre 是代码块源码镜像，
         两者都不可见，计入会翻倍；mark 内部也不能重扫 */
      if(host.closest("mark.rrd-hit,.rrd-inline-mount,.vditor-wysiwyg__pre")) return NodeFilter.FILTER_REJECT;
      if(host.closest(".vditor-toolbar,.vditor-panel,.vditor-tip,.vditor-counter,.vditor-outline,.vditor-resize")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  var nodes = [], n;
  while((n = walker.nextNode())) nodes.push(n);
  var q = rrdFindQuery.toLowerCase();
  var useHl = rrdFindHlSupported();
  var ranges = null;
  if(useHl) ranges = new Highlight();
  nodes.forEach(function(node){
    var text = node.nodeValue, idx = text.toLowerCase().indexOf(q);
    if(idx < 0) return;
    if(useHl){
      while(idx >= 0){
        var r = document.createRange();
        r.setStart(node, idx);
        r.setEnd(node, idx + q.length);
        ranges.add(r);
        rrdFindHits.push({ range: r, text: text.slice(idx, idx + q.length) });
        idx = text.toLowerCase().indexOf(q, idx + q.length);
      }
      return;
    }
    /* 只读正文的回退：直接插 mark（可编辑正文没有这条路径，避免 mark 被写进 Markdown） */
    var frag = document.createDocumentFragment(), last = 0;
    while(idx >= 0){
      if(idx > last) frag.appendChild(document.createTextNode(text.slice(last, idx)));
      var mark = document.createElement("mark");
      mark.className = "rrd-hit";
      mark.textContent = text.slice(idx, idx + q.length);
      frag.appendChild(mark);
      rrdFindHits.push({ mark: mark, text: mark.textContent });
      last = idx + q.length;
      idx = text.toLowerCase().indexOf(q, last);
    }
    if(last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  });
  if(useHl && rrdFindHits.length){
    try{ CSS.highlights.set(RRD_FIND_HL, ranges); }catch(e){ /* 忽略 */ }
  }
  rrdFindIdx = rrdFindHits.length ? 0 : -1;
  rrdFocusFindHit();
}
function rrdStepFind(delta){
  if(!rrdFindHits.length) return;
  rrdFindIdx = (rrdFindIdx + delta + rrdFindHits.length) % rrdFindHits.length;
  rrdFocusFindHit();
}
function openRrdFind(){
  var bar = $("rrdFindBar");
  if(!bar){ toast("当前文档不支持文档内查找", "warn"); return; }
  bar.hidden = false;
  var input = $("rrdFindInput");
  if(!input) return;
  /* 选中正文后按 Ctrl+F：把选区带进查找框，省一次输入 */
  var sel = "", body = $("reqDocReaderBody");
  try{
    var s = window.getSelection();
    if(s && s.rangeCount && body && body.contains(s.anchorNode)) sel = String(s).trim();
  }catch(e){ sel = ""; }
  if(sel && sel.length <= 60){
    input.value = sel;
    rrdRunFind(sel);
  }
  input.focus();
  input.select();
}
function closeRrdFind(){
  var bar = $("rrdFindBar");
  if(bar) bar.hidden = true;
  rrdClearFindMarks();
  rrdFindQuery = "";
  rrdFindIdx = -1;
  rrdUpdateFindCount();
}
/* ---------- 可编辑面替换（新阅读 Markdown） ----------
   替换直接作用在可编辑正文上，再由 Vditor 序列化回 Markdown 走一次真实保存
   （非自动保存：留历史版本，可恢复）。旧阅读 / 富文本 / 表格只看不替换；锁阅读或只读账号不提供。 */
function rrdFindCanReplace(){
  var doc = rrdDocDetail;
  return !!(doc && rrdNewReadActive() && doc.format === "markdown"
    && rrdInline && rrdInline.live && rrdInline.id === doc.id
    && rrdInline.view && !rrdInline.conflict
    && typeof rrdInline.view.replaceRange === "function");
}
/* 可编辑正文的纯文本偏移：取样口径与适配层 textNodes 一致（跳过锚点与样式芯片） */
function rrdFindOffsetNodes(root){
  var out = [], pos = 0;
  var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: function(n){
      if(!n.nodeValue) return NodeFilter.FILTER_REJECT;
      var host = n.parentNode;
      if(host && host.closest && host.closest('.rrd-anchor,code[data-type="html-inline"]')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  var n;
  while((n = walker.nextNode())){ out.push({ node: n, start: pos, text: n.nodeValue }); pos += n.nodeValue.length; }
  return out;
}
function rrdFindOffsetsOf(hit){
  var content = rrdVditorReadContent();
  var range = hit && hit.range;
  if(!content || !range) return null;
  var nodes = rrdFindOffsetNodes(content);
  var start = -1, end = -1, joined = "";
  nodes.forEach(function(n){
    if(n.node === range.startContainer) start = n.start + range.startOffset;
    if(n.node === range.endContainer) end = n.start + range.endOffset;
    joined += n.text;
  });
  if(start < 0 || end <= start) return null;
  return { start: start, end: end, expected: joined.slice(start, end) };
}
function rrdFindSaveReplaced(count){
  var st = rrdInline, doc = rrdDocDetail;
  if(!st || !st.live || !st.view || !doc || st.id !== doc.id) return;
  var q = ($("rrdFindInput") || {}).value || "";
  rrdClearFindMarks();
  st.dirty = true;
  clearTimeout(st.autoTimer);
  st.autoTimer = null;
  rrdFindSaving = true;
  rrdUpdateFindCount();
  rrdInlineSave(false, false).then(function(saved){
    rrdFindSaving = false;
    if(!saved){ rrdUpdateFindCount(); return; }
    syncRrdDocTitle();
    var contentEl = rrdVditorReadContent();
    updateRrdDocStats(contentEl);
    /* 替换可能改了标题文字或让评论引用位移：大纲与高亮按最新正文重算 */
    collectRrdToc(contentEl, true);
    renderRrdToc();
    rrdApplyHighlights();
    rrdRunFind(q);
    toast("已替换 " + count + " 处并保存，可在「历史版本」中恢复", "fs");
  });
}
function rrdReplaceHit(){
  if(!rrdFindCanReplace() || rrdFindSaving) return;
  var st = rrdInline;
  if(st.saving){ toast("正在保存，请稍后再替换", "warn"); return; }
  var hit = rrdFindHits[rrdFindIdx];
  if(!hit) return;
  var repl = String(($("rrdFindRepl") || {}).value || "");
  var offs = rrdFindOffsetsOf(hit);
  if(!offs){ rrdRunFind(rrdFindQuery); toast("这段内容已变化，请重新查找", "warn"); return; }
  if(!st.view.replaceRange(offs.start, offs.end, offs.expected, repl)) return;
  rrdFindSaveReplaced(1);
}
function rrdReplaceAll(){
  if(!rrdFindCanReplace() || rrdFindSaving) return;
  var st = rrdInline;
  if(st.saving){ toast("正在保存，请稍后再替换", "warn"); return; }
  var q = rrdFindQuery;
  if(!q || !rrdFindHits.length) return;
  var repl = String(($("rrdFindRepl") || {}).value || "");
  var n = rrdFindHits.length;
  UI.showConfirm({
    title: "全部替换",
    msg: "确定把 " + n + " 处「" + esc(q) + "」全部替换为「" + esc(repl) + "」吗？替换会立即保存，可在历史版本中恢复。",
    okText: "全部替换",
    danger: false
  }).then(function(ok){
    if(!ok || !rrdFindCanReplace() || rrdFindSaving) return;
    var hits = rrdFindHits.slice();
    /* 从后往前换：靠前的偏移不会被后面的替换推走 */
    for(var i = hits.length - 1; i >= 0; i--){
      var offs = rrdFindOffsetsOf(hits[i]);
      if(!offs) continue;
      st.view.replaceRange(offs.start, offs.end, offs.expected, repl);
    }
    rrdFindSaveReplaced(n);
  });
}
/* ---------- 编辑页查找替换：Markdown / 富文本 / 在线文档用下方查找条；表格走 Univer 原生面板 ---------- */
var reqFindHits = [];   /* 富文本：mark 元素；Markdown：{start,end} 区间；在线文档：{start,end,range} */
var reqFindIdx = -1;
var reqFindQuery = "";
var reqFindInMd = false;
var reqFindInUniver = false;
function reqFindRichRoot(){
  return document.querySelector("#reqDocEditPage .sun-editor-editable");
}
function reqFindMdTa(){
  return $("reqDocMdCanvas");
}
/* 查找高亮是临时 DOM，保存 / 导出 / AI 读正文前必须摘掉，mark 不能落库 */
function reqFindUnwrap(){
  var root = reqFindRichRoot();
  if(!root) return;
  root.querySelectorAll("mark.req-hit").forEach(function(m){
    m.replaceWith(document.createTextNode(m.textContent));
  });
  root.normalize();
  reqFindHits = [];
}
function reqFindClearMarks(){
  if(reqFindInMd || reqFindInUniver) reqFindHits = [];
  else reqFindUnwrap();
}
/* 替换后统一走：脏标记 + 草稿备份 + 预览，并向编辑器派发 input 让 SunEditor 感知 */
function reqFindAfterEdit(){
  markReqDocDirty();
  scheduleDraftSave();
  if(reqFindInMd){
    scheduleMdPreview();
  }else{
    var root = reqFindRichRoot();
    if(root) root.dispatchEvent(new Event("input", { bubbles: true }));
  }
}
function reqRunFind(query){
  reqFindQuery = String(query || "").trim();
  reqFindClearMarks();
  reqFindIdx = -1;
  if(!reqFindQuery) { reqFindUpdateCnt(); return; }
  reqFindInMd = isMarkdownDoc();
  reqFindInUniver = isUniverDoc();
  if(reqFindInMd) reqFindRunMd();
  else if(reqFindInUniver) reqFindRunUniver();
  else reqFindRunRich();
  reqFindIdx = reqFindHits.length ? 0 : -1;
  reqFindUpdateCnt();
  reqFindFocusHit();
}
function reqFindRunUniver(){
  var view = reqUniverView;
  if(!view || typeof view.findHits !== "function") return;
  reqFindHits = view.findHits(reqFindQuery) || [];
}
function reqFindRunRich(){
  var root = reqFindRichRoot();
  if(!root) return;
  var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: function(n){
      if(!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      var p = n.parentNode;
      if(p && p.nodeType === 1 && (p.closest("mark.req-hit") || p.closest("script,style"))) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  var nodes = [], n;
  while((n = walker.nextNode())) nodes.push(n);
  var q = reqFindQuery.toLowerCase();
  nodes.forEach(function(node){
    var text = node.nodeValue, idx = text.toLowerCase().indexOf(q);
    if(idx < 0) return;
    var frag = document.createDocumentFragment(), last = 0;
    while(idx >= 0){
      if(idx > last) frag.appendChild(document.createTextNode(text.slice(last, idx)));
      var mark = document.createElement("mark");
      mark.className = "req-hit";
      mark.textContent = text.slice(idx, idx + reqFindQuery.length);
      frag.appendChild(mark);
      reqFindHits.push(mark);
      last = idx + reqFindQuery.length;
      idx = text.toLowerCase().indexOf(q, last);
    }
    if(last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  });
}
function reqFindRunMd(){
  var ta = reqFindMdTa();
  if(!ta) return;
  var v = ta.value, q = reqFindQuery.toLowerCase();
  var i = v.toLowerCase().indexOf(q), hits = [];
  while(i >= 0){
    hits.push({ start: i, end: i + reqFindQuery.length });
    i = v.toLowerCase().indexOf(q, i + reqFindQuery.length);
  }
  reqFindHits = hits;
}
/* 聚焦命中处：Markdown 不抢查找框焦点，按行高滚进可视区；富文本高亮当前并滚动 */
function reqFindFocusHit(){
  if(reqFindIdx < 0 || !reqFindHits.length) return;
  if(reqFindInMd){
    var ta = reqFindMdTa(), h = reqFindHits[reqFindIdx];
    if(!ta || !h) return;
    ta.setSelectionRange(h.start, h.end);
    var row = ta.value.slice(0, h.start).split("\n").length;
    var lh = parseFloat(window.getComputedStyle(ta).lineHeight) || 22;
    ta.scrollTop = Math.max(0, (row - 3) * lh);
  }else if(reqFindInUniver){
    if(reqUniverView && typeof reqUniverView.selectHit === "function") reqUniverView.selectHit(reqFindHits[reqFindIdx]);
  }else{
    reqFindHits.forEach(function(m, i){ m.classList.toggle("on", i === reqFindIdx); });
    try{ reqFindHits[reqFindIdx].scrollIntoView({ block: "center", behavior: "auto" }); }catch(e){ /* 忽略 */ }
  }
}
function reqFindUpdateCnt(replaced){
  var cnt = $("reqFindCount");
  if(!cnt) return;
  cnt.textContent = replaced != null ? "已替换 " + replaced + " 处"
    : (reqFindHits.length ? (reqFindIdx + 1) + " / " + reqFindHits.length : (reqFindQuery ? "无结果" : ""));
}
function reqStepFind(delta){
  if(!reqFindHits.length) return;
  reqFindIdx = (reqFindIdx + delta + reqFindHits.length) % reqFindHits.length;
  reqFindUpdateCnt();
  reqFindFocusHit();
}
function reqReplaceHit(){
  if(reqDocReadOnly) return;
  if(reqFindIdx < 0 || !reqFindHits.length) return;
  var repl = ($("reqFindRepl") || {}).value || "";
  if(reqFindInUniver){
    /* 用户可能先在正文里改过字：替换前重扫，避免用旧偏移改到错位内容 */
    reqFindRunUniver();
    if(!reqFindHits.length){ reqFindIdx = -1; reqFindUpdateCnt(); return; }
    if(reqFindIdx >= reqFindHits.length) reqFindIdx = reqFindHits.length - 1;
  }
  if(reqFindInMd){
    var ta = reqFindMdTa(), h = reqFindHits[reqFindIdx];
    if(!ta || !h) return;
    ta.value = ta.value.slice(0, h.start) + repl + ta.value.slice(h.end);
  }else if(reqFindInUniver){
    if(!reqUniverView || typeof reqUniverView.replaceHit !== "function") return;
    reqUniverView.replaceHit(reqFindHits[reqFindIdx], repl);
  }else{
    var m = reqFindHits[reqFindIdx];
    if(!m || !m.parentNode) return;
    m.replaceWith(document.createTextNode(repl));
    var root = reqFindRichRoot();
    if(root) root.normalize();
  }
  reqFindAfterEdit();
  /* 重新扫描：后续命中位置已位移 */
  var q = reqFindQuery, idx = Math.max(0, reqFindIdx);
  reqRunFind(q);
  if(reqFindHits.length) reqFindIdx = Math.min(idx, reqFindHits.length - 1);
  reqFindUpdateCnt();
  reqFindFocusHit();
}
function reqReplaceAll(){
  if(reqDocReadOnly || !reqFindQuery) return;
  if(reqFindInUniver) reqFindRunUniver();
  else if(!reqFindHits.length) reqRunFind(reqFindQuery);
  if(!reqFindHits.length) return;
  var repl = ($("reqFindRepl") || {}).value || "";
  var n = reqFindHits.length, i;
  if(reqFindInMd){
    var ta = reqFindMdTa();
    if(!ta) return;
    var v = ta.value, q = reqFindQuery.toLowerCase(), out = "", last = 0;
    i = v.toLowerCase().indexOf(q);
    while(i >= 0){
      out += v.slice(last, i) + repl;
      last = i + reqFindQuery.length;
      i = v.toLowerCase().indexOf(q, last);
    }
    ta.value = out + v.slice(last);
    reqFindHits = [];
  }else if(reqFindInUniver){
    n = 0;
    if(reqUniverView && typeof reqUniverView.replaceAllHits === "function"){
      n = reqUniverView.replaceAllHits(reqFindHits, repl) || 0;
    }
    reqFindHits = [];
    if(!n){ reqFindIdx = -1; reqFindUpdateCnt(); return; }
  }else{
    for(i = 0; i < reqFindHits.length; i++){
      var m = reqFindHits[i];
      if(m && m.parentNode) m.replaceWith(document.createTextNode(repl));
    }
    var root = reqFindRichRoot();
    if(root) root.normalize();
    reqFindHits = [];
  }
  reqFindIdx = -1;
  reqFindAfterEdit();
  reqFindUpdateCnt(n);
}
/* 表格：交给 Univer 原生查找面板（文档 1.3.0 插件没有文档查找，在线文档仍用下方查找条） */
function openReqDocNativeFind(){
  return !!(isSheetDoc() && reqSheetView && typeof reqSheetView.openFind === "function" && reqSheetView.openFind());
}
function openReqFind(){
  if(!isReqDocEditorOpen()) return;
  if(isSheetDoc()){
    if(!openReqDocNativeFind()) toast("查找面板尚未就绪，请稍后再试", "warn");
    return;
  }
  var bar = $("reqFindBar");
  if(!bar) return;
  bar.hidden = false;
  /* 只读：可以查找定位，不允许替换 */
  var ro = !!reqDocReadOnly;
  ["repl", "replall"].forEach(function(act){
    var b = bar.querySelector('[data-req-find="' + act + '"]');
    if(b) b.disabled = ro;
  });
  /* 只读连替换输入框一起禁掉：按钮虽禁用，回车仍会走替换逻辑 */
  var fr = $("reqFindRepl");
  if(fr){ fr.disabled = ro; if(ro) fr.value = ""; }
  var input = $("reqFindInput");
  if(!input) return;
  /* 带上编辑器当前选区，省一次输入 */
  var sel = "";
  if(isMarkdownDoc()){
    var ta = reqFindMdTa();
    if(ta && ta.selectionStart !== ta.selectionEnd) sel = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
  }else{
    var root = reqFindRichRoot();
    try{
      var s = window.getSelection();
      if(s && s.rangeCount && root && root.contains(s.anchorNode)) sel = String(s).trim();
    }catch(e){ sel = ""; }
  }
  if(sel && sel.length <= 60){
    input.value = sel;
    reqRunFind(sel);
  }
  input.focus();
  input.select();
}
function closeReqFind(){
  var bar = $("reqFindBar");
  if(bar) bar.hidden = true;
  reqFindInMd = isMarkdownDoc();
  reqFindInUniver = isUniverDoc();
  reqFindClearMarks();
  reqFindQuery = "";
  reqFindIdx = -1;
  reqFindUpdateCnt();
}
/* 表格按单元格批注，正文类文档划线；阅读页里 univer 已转成 HTML，同样可选正文 */
function rrdCommentActTip(doc){
  return doc && doc.format === "sheet" ? "选中单元格可批注" : "选中正文可划线";
}
function rrdCommentEmptyHint(doc){
  return doc && doc.format === "sheet"
    ? "点击单元格后选择「批注」即可添加单元格批注"
    : "选中正文即可划线评论";
}
function rrdMetaParts(doc){
  var meta = [esc(docTypeName(doc.docType)), "负责人 " + esc(doc.owner || "—")];
  /* 发布态由标题旁徽标统一表达，meta 不再重复「草稿」，避免同屏自相矛盾 */
  if(doc.status === "active" || doc.status === "done") meta.push(reqDocStatusLabel(doc.status));
  if(doc.updatedAt) meta.push("更新于 " + esc(fmtTs(doc.updatedAt)));
  if(doc.taskCount) meta.push('<button class="link-btn" type="button" data-rrd-jump="tasks" title="跳到关联工作项清单">'
    + doc.doneCount + "/" + doc.taskCount + " 工作项</button>");
  return meta;
}
/* 阅读页尾部统计：中文按字、英文按词，350 字/分钟估算；空正文不显示 */
function updateRrdDocStats(fragment){
  var el = $("rrdDocStats");
  if(!el) return;
  var text = fragment ? String(fragment.textContent || "") : "";
  text = text.replace(/\s+/g, " ").trim();
  if(!text){ el.hidden = true; el.textContent = ""; return; }
  var cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  var words = (text.replace(/[\u3400-\u9fff]/g, " ").match(/[A-Za-z0-9][A-Za-z0-9'’_-]*/g) || []).length;
  var count = cjk + words;
  var minutes = Math.max(1, Math.round(count / 350));
  el.textContent = "全文约 " + count.toLocaleString("zh-CN") + " 字 · 阅读约 " + minutes + " 分钟";
  el.hidden = false;
}
/* 阅读页正文之后的只读关联区（排在上一篇/下一篇下方）：需求 / 工作项 / 附件，点行直接开详情，不切编辑页。
   这块在长文末尾，打开文档时通常还看不见，所以进视口才取数，
   免得在左树里连着翻文档时每次点选都刷三个分页请求。 */
var rrdRelObserver = null;
function rrdRelSec(key, title, listId, countId, actHTML){
  return '<section class="rrd-rel-sec" data-rel-sec="' + key + '">' +
    '<h3 class="rrd-rel-title">' + esc(title) + ' <span class="rrd-rel-cnt" id="' + countId + '"></span>'
    + (actHTML ? '<span class="rrd-rel-act">' + actHTML + '</span>' : '') + '</h3>' +
    '<div class="reqdoc-task-list rrd-rel-list" id="' + listId + '"></div>' +
    '</section>';
}
function rrdRelBoxLoaded(id){
  var box = $("rrdRel");
  return !!box && box.dataset.docId === String(id);
}
function loadRrdRelLists(id, force){
  var box = $("rrdRel");
  /* 只给当前打开的文档取数：进视口的回调可能晚于换文档到达，否则会串篇 */
  if(!box || !id || String(splitDocId) !== String(id)) return Promise.resolve();
  if(!force && box.dataset.docId === String(id)) return Promise.resolve();
  box.dataset.docId = String(id);
  return Promise.all([
    loadReqDocDemands(id, { list: $("rrdRelDemands"), count: $("rrdRelDemandCount"), reader: true }),
    loadReqDocTasks(id, { list: $("rrdRelTasks"), count: $("rrdRelTaskCount"), reader: true }),
    loadReqDocAttachments(id, { list: $("rrdRelAtts"), count: $("rrdRelAttCount"), reader: true }),
    loadRrdDocLinks(id),
    loadRrdDocBacklinks(id)
  ]);
}
function watchRrdRel(id){
  if(rrdRelObserver){ rrdRelObserver.disconnect(); rrdRelObserver = null; }
  var box = $("rrdRel");
  if(!box) return;
  if(!("IntersectionObserver" in window)){ loadRrdRelLists(id); return; }
  var ob = new IntersectionObserver(function(entries){
    /* 换文档后旧观察器的末次回调可能仍在队列里：认领者不对就直接退出，
       否则会顺手 disconnect 掉新文档的观察器，关联区再也取不到数 */
    if(rrdRelObserver !== ob) return;
    if(!entries.some(function(en){ return en.isIntersecting; })) return;
    rrdRelObserver.disconnect();
    rrdRelObserver = null;
    loadRrdRelLists(id);
  }, { rootMargin: "160px 0px" });
  rrdRelObserver = ob;
  ob.observe(box);
}
function scrollRrdRel(sec){
  var el = document.querySelector('#rrdRel [data-rel-sec="' + sec + '"]');
  if(!el) return;
  var flash = function(){
    el.classList.remove("rrd-flash");
    void el.offsetWidth;
    el.classList.add("rrd-flash");
    setTimeout(function(){ el.classList.remove("rrd-flash"); }, 1600);
  };
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  flash();
  /* 首次跳转会顺带补取数据：条目落地后再亮一次，免得高亮只落在「加载中…」上 */
  if(!rrdRelBoxLoaded(splitDocId)) loadRrdRelLists(splitDocId).then(flash);
}
/* ---------- 文档间引用：hgdoc:// 站内协议，配合后端 doc_link（SQL 135） ----------
   Markdown 存 [标题](hgdoc://id)，富文本存 data-hg-ref="doc:id"；保存时服务端解析重建引用关系。 */
function openReqDocLinkTarget(id){
  if(!id) return Promise.resolve(false);
  if(isReqDocEditing() && editingDocId !== id){
    toast("当前文档还有未保存的修改，请先保存或放弃后再打开其它文档", "warn");
    return Promise.resolve(false);
  }
  var editOpen = !!($("reqDocEditPage") && !$("reqDocEditPage").hidden);
  /* 点的就是正在编辑的这篇：正文已经打开，不重复切页（也避免有未保存修改时被关掉） */
  if(editOpen && editingDocId === id) return Promise.resolve(false);
  /* 点引用发生在 Univer 的指针事件栈里，同步收起编辑器会销毁画布；延后一拍再切 */
  return new Promise(function(resolve){
    setTimeout(function(){
      /* 走到这里正文一定没有未保存修改（有修改且换文档已在上面拦截），收起是安全的 */
      if(editOpen && !$("reqDocEditPage").hidden) finishCloseReqDoc();
      resolve(showView("requirements").then(function(){
        if(activeView !== "requirements") return;
        /* 在正文里点站内文档链接：沿用当前阅读面（阅读页签或覆盖态），新阅读不要被拉回老阅读 */
        rrdOpenDocSurface(id);
      }));
    }, 0);
  });
}
function rrdDocLinkMeta(d){
  return docFormatLabel(d.format || "") + " · " + reqDocStatusLabel(d.status || "draft");
}
function rrdDocLinkListHtml(res, emptyText){
  var rows = (res && res.visible) || [];
  var hidden = res && res.hiddenCount ? res.hiddenCount : 0;
  var out = rows.map(function(d){
    return '<button class="req-expand-doc" type="button" data-doc-link="' + esc(d.docId) + '" title="打开文档">'
      + '<span class="rd-title">' + esc(d.title) + '</span>'
      + '<span class="rd-meta">' + esc(rrdDocLinkMeta(d)) + '</span></button>';
  });
  if(hidden > 0){
    out.push('<div class="tl-empty">另有 ' + hidden + ' 处引用不可见（无权查看或已删除）</div>');
  }
  if(!out.length) out.push(rrdRelNone(emptyText));
  return out.join("");
}
function loadRrdDocLinks(id){
  var list = $("rrdRelLinks"), count = $("rrdRelLinkCount");
  if(!list || !id) return Promise.resolve();
  var key = String(id);
  list.dataset.docId = key;
  list.innerHTML = '<div class="tl-empty">加载中…</div>';
  if(count) count.textContent = "";
  return API.get("/api/req-docs/" + encodeURIComponent(id) + "/links").then(function(res){
    if(list.dataset.docId !== key) return;
    var rows = (res && res.visible) || [];
    if(count) count.textContent = rows.length ? "（" + rows.length + "）" : "";
    list.innerHTML = rrdDocLinkListHtml(res, "还没有引用其它文档");
  }).catch(function(ex){
    if(list.dataset.docId !== key) return;
    list.innerHTML = rrdRelNone("引用加载失败", true);
  });
}
function loadRrdDocBacklinks(id){
  var list = $("rrdRelBacklinks"), count = $("rrdRelBacklinkCount");
  if(!list || !id) return Promise.resolve();
  var key = String(id);
  list.dataset.docId = key;
  list.innerHTML = '<div class="tl-empty">加载中…</div>';
  if(count) count.textContent = "";
  return API.get("/api/req-docs/" + encodeURIComponent(id) + "/backlinks").then(function(res){
    if(list.dataset.docId !== key) return;
    var rows = (res && res.visible) || [];
    if(count) count.textContent = rows.length ? "（" + rows.length + "）" : "";
    list.innerHTML = rrdDocLinkListHtml(res, "还没有被其它文档引用");
  }).catch(function(ex){
    if(list.dataset.docId !== key) return;
    list.innerHTML = rrdRelNone("被引用加载失败", true);
  });
}
/* 引用文档选择器：弹框与按钮都运行时注入，不改静态模板；Markdown 与富文本统一入口 */
var reqRefPickSeq = 0;
/* 在线文档弹选择器会丢画布光标：打开时记下插入位置，选完文档再按偏移插入 */
var reqRefPickAt = null;
function ensureReqRefPicker(){
  var dlg = $("dlgReqRefPick");
  if(dlg) return dlg;
  dlg = document.createElement("div");
  dlg.className = "modal-layer";
  dlg.id = "dlgReqRefPick";
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-modal", "true");
  dlg.setAttribute("aria-labelledby", "dlgReqRefPickTitle");
  dlg.innerHTML = '<div class="sheet">'
    + '<h3 class="reqdoc-dlg-title" id="dlgReqRefPickTitle">引用文档</h3>'
    + '<p class="reqdoc-dlg-msg">选择要引用的文档，插入为站内链接；保存后双方分别出现在「引用 / 被引用」列表里。</p>'
    + '<div class="reqdoc-dlg-form">'
    + '<label class="reqdoc-dlg-field"><span>搜索文档</span>'
    + '<input id="reqRefPickQuery" type="search" placeholder="按标题搜索；留空列出全部可见文档" autocomplete="off" /></label>'
    + '<div class="req-ref-pick-list" id="reqRefPickList"></div>'
    + '</div>'
    + '<div class="reqdoc-dlg-foot">'
    + '<button class="btn" type="button" id="reqRefPickCancel">取消</button>'
    + '</div></div>';
  document.body.appendChild(dlg);
  $("reqRefPickCancel").addEventListener("click", function(){ UI.closeModal(dlg); });
  var input = $("reqRefPickQuery");
  input.addEventListener("input", function(){ reqRefPickSearch(input.value); });
  input.addEventListener("keydown", function(e){
    if(e.key === "Enter"){
      var first = $("reqRefPickList").querySelector("[data-ref-pick]");
      if(first) first.click();
    }
  });
  $("reqRefPickList").addEventListener("click", function(e){
    var row = e.target.closest("[data-ref-pick]");
    if(row) insertReqDocRef(row.dataset.refPick, row.dataset.refTitle);
  });
  return dlg;
}
function reqRefPickSearch(kw){
  var list = $("reqRefPickList");
  if(!list) return;
  var seq = ++reqRefPickSeq;
  kw = (kw || "").trim();
  list.innerHTML = '<div class="tl-empty">加载中…</div>';
  API.getAllPages("/api/req-docs", kw ? { keyword: kw } : null).then(function(rows){
    if(seq !== reqRefPickSeq || !$("dlgReqRefPick").classList.contains("open")) return;
    rows = (rows || []).filter(function(d){ return d.id !== (editingDocId || (rrdInline && rrdInline.id)); });
    list.innerHTML = rows.length ? rows.slice(0, 50).map(function(d){
      return '<button class="req-expand-doc" type="button" data-ref-pick="' + esc(d.id) + '" data-ref-title="' + esc(d.title) + '">'
        + '<span class="rd-title">' + esc(d.title) + '</span>'
        + '<span class="rd-meta">' + esc(docFormatLabel(d.format) || "") + '</span></button>';
    }).join("") : '<div class="tl-empty">没有可引用的文档</div>';
  }).catch(function(ex){
    if(seq !== reqRefPickSeq) return;
    list.innerHTML = '<div class="tl-empty">' + esc(ex.message || "搜索失败") + '</div>';
  });
}
function insertReqDocRef(id, title){
  title = String(title || "").replace(/[\[\]\n\r]/g, " ").trim() || "引用文档";
  /* 新阅读就地编辑：站内引用按 Markdown 链接插入，阅读层继续按 hgdoc:// 打开 */
  if(rrdInline && rrdInline.format === "markdown" && rrdInline.view && rrdInline.view.kind === "vditor"){
    var vdAt = rrdInlineRefCaret;
    rrdInlineRefCaret = null;
    var vdOk = rrdInline.view.insertMarkdown("[" + title + "](hgdoc://" + id + ")",
      vdAt == null ? undefined : vdAt);
    UI.closeModal($("dlgReqRefPick"));
    if(!vdOk) toast("插入失败：请先把光标放回正文再试", "warn");
    return;
  }
  if(isMarkdownDoc()){
    var ta = $("reqDocMdCanvas");
    if(ta){
      ta.setRangeText("[" + title + "](hgdoc://" + id + ")", ta.selectionStart, ta.selectionEnd, "end");
      ta.focus();
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }else if(isUniverDoc()){
    if(!reqUniverView || typeof reqUniverView.insertHtmlAt !== "function"){
      toast("正文还没准备好，请稍后再试", "warn");
      return;
    }
    /* Univer 不接受 hgdoc:// 协议：插站内深链，点击由编辑器事件转发给 openReqDocLinkTarget */
    var label = "《" + title + "》";
    var html = '<a href="' + esc(rrdDocLinkUrl(id)) + '">' + esc(label) + "</a>";
    var at = reqRefPickAt;
    reqRefPickAt = null;
    if(!reqUniverView.insertHtmlAt(at, html, label)){
      toast("插入失败：请先把光标放回正文再试", "warn");
      return;
    }
  }else if(!isSheetDoc() && reqEditor){
    reqEditor.insertHTML('<a href="hgdoc://' + esc(id) + '" data-hg-ref="doc:' + esc(id) + '">' + esc(title) + "</a>&nbsp;");
  }else{
    return;
  }
  UI.closeModal($("dlgReqRefPick"));
  markReqDocDirty();
}
function openReqRefPicker(){
  /* 阅读页就地编辑不走 editingDocId：当前文档在 rrdInline 里 */
  if(!editingDocId && !(rrdInline && rrdInline.id)) return;
  reqRefPickAt = null;
  if(isUniverDoc()){
    if(reqDocReadOnly || roleReadOnly()){ toast("查看者不能编辑正文", "warn"); return; }
    var caret = reqUniverView && typeof reqUniverView.getCaret === "function" ? reqUniverView.getCaret() : null;
    if(caret && typeof caret.start === "number"){
      reqRefPickAt = caret.start;
    }else{
      /* 工具栏点开时没有光标：默认插到文末 */
      try{
        var snap = reqUniverView.getSnapshot();
        var ds = snap && snap.body && typeof snap.body.dataStream === "string" ? snap.body.dataStream : "";
        reqRefPickAt = Math.max(0, ds.length - 1);
      }catch(e){ reqRefPickAt = null; }
    }
  }else if(isSheetDoc()){
    toast("表格暂不支持插入站内引用；可用自带超链接", "warn");
    return;
  }
  ensureReqRefPicker();
  UI.openModal($("dlgReqRefPick"), "#reqRefPickQuery");
  var input = $("reqRefPickQuery");
  input.value = "";
  reqRefPickSearch("");
}
/* 打印 / 导出 PDF 用的关联清单纯文本版：阅读页那份是交互组件，直接搬进打印窗口会带一堆按钮 */
function rrdRelPrintHtml(){
  var secs = [["rrdRelDemands", "关联需求"], ["rrdRelTasks", "关联工作项"], ["rrdRelAtts", "附件"], ["rrdRelLinks", "引用"], ["rrdRelBacklinks", "被引用"]];
  var out = "";
  secs.forEach(function(pair){
    var list = $(pair[0]);
    if(!list) return;
    var items = [];
    list.querySelectorAll(".req-expand-doc").forEach(function(row){
      var name = row.querySelector(".rd-title");
      var meta = row.querySelector(".rd-meta");
      var text = (name ? name.textContent : row.textContent).trim();
      if(!text) return;
      items.push("<li>" + esc(text)
        + (meta ? ' <span class="ri-meta">' + esc(meta.textContent.trim()) + "</span>" : "") + "</li>");
    });
    list.querySelectorAll(".att-chip").forEach(function(chip){
      var name = chip.querySelector(".att-chip-name");
      var text = (name ? name.textContent : chip.textContent).trim();
      if(text) items.push("<li>" + esc(text) + "</li>");
    });
    if(!items.length && !list.querySelector(".rrd-rel-none")) return;
    out += "<h2>" + esc(pair[1]) + "</h2>"
      + (items.length ? "<ul>" + items.join("") + "</ul>" : '<p class="ri-none">无</p>');
  });
  return out ? '<div class="rr-print-rel">' + out + "</div>" : "";
}
function reqDocRenderKey(doc){
  return [doc.id, doc.updatedAt || "", doc.format || "", (doc.content || "").length].join("|");
}
function reqDocReaderPrepared(doc){
  var key = reqDocRenderKey(doc);
  for(var i = reqDocRenderCache.length - 1; i >= 0; i--){
    if(reqDocRenderCache[i].key !== key) continue;
    var hit = reqDocRenderCache.splice(i, 1)[0];
    reqDocRenderCache.push(hit);
    /* 折行偏好可能在两篇文档之间改过，缓存只存结构，不存展示偏好 */
    applyCodeWrapPref(hit.fragment);
    return hit;
  }
  var html = "";
  if(doc.format === "univer"){
    var snap = parseSnapshot(doc.content);
    /* 快照里的图片是站内相对路径，阅读态拼成 HTML 后同样要补部署前缀 */
    html = snap ? reqDocHtmlPadImg(snapshotToHtml(snap)) : "";
  }else if(doc.format === "markdown"){
    try{ html = window.marked.parse(doc.content || "", { gfm: true, breaks: false }); }catch(e){ html = ""; }
    html = reqDocHtmlPadImg(html);
  }else{
    /* 服务端已按白名单清洗过，这里再过一道 DOMPurify（双保险） */
    html = reqDocHtmlPadImg(doc.content || "");
  }
  var cleanHtml = window.DOMPurify.sanitize(html, REQ_DOC_SANITIZE_CFG);
  var tpl = reqDocReaderTemplate(cleanHtml);
  reqDocReaderOpenLinks(tpl.content);
  decorateCodeBlocks(tpl.content);
  decorateTables(tpl.content);
  collectRrdToc(tpl.content);
  /* 没有文字也没有图片/表格/代码块等媒体的文档视为空正文：阅读态给空态与下一步，别留白 */
  var plain = (tpl.content.textContent || "").replace(/[\s\u00a0\u200b]+/g, "");
  var empty = !plain && !tpl.content.querySelector("img,table,pre,hr,video,canvas,iframe");
  var entry = {
    key: key,
    fragment: tpl.content,
    toc: rrdTocItems.map(function(t){ return Object.assign({}, t); }),
    empty: empty
  };
  /* 只缓存当前会话的少量文档；超大正文不缓存，避免内存反过来拖慢页面 */
  if(cleanHtml.length <= REQ_DOC_RENDER_CACHE_MAX_CHARS){
    reqDocRenderCache.push(entry);
    while(reqDocRenderCache.length > REQ_DOC_RENDER_CACHE_MAX) reqDocRenderCache.shift();
  }
  return entry;
}
function scheduleRrdAfterPaint(docId, seq, fn){
  var run = function(){
    if(splitDocId === docId && rrdRenderSeq === seq) fn();
  };
  if(window.requestAnimationFrame) window.requestAnimationFrame(function(){ setTimeout(run, 0); });
  else setTimeout(run, 0);
}
/* ---------- 新阅读：Vditor 渲染 Markdown 正文 ----------
   阅读态仍是只读实例（disabled），正文排版即最终效果；评论高亮、查找 mark、标题锚点
   都加在它的 DOM 上，保存时由适配层剥掉，不写进 Markdown。 */
function disposeRrdVditorRead(){
  var cur = rrdVditorRead;
  rrdVditorRead = null;
  if(!cur) return;
  try{ cur.view.dispose(); }catch(e){ /* 已销毁 */ }
}
function rrdVditorReadContent(){
  var cur = rrdVditorRead;
  if(!cur || !cur.view) return null;
  return cur.view.el.querySelector(".vditor-wysiwyg .vditor-reset")
    || cur.view.el.querySelector(".vditor-reset") || cur.view.el;
}
function rrdMarkdownEmpty(doc){
  return !String((doc && doc.content) || "").replace(/[\s\u00a0\u200b]+/g, "");
}
function rrdEmptyBodyHtml(doc){
  var canEmptyEdit = rrdInlineCanEdit(doc);
  return '<div class="rrd-empty">' +
    '<div class="rrd-empty-title">这篇文档还没有正文</div>' +
    '<div class="rrd-empty-text">' + (canEmptyEdit
      ? "点「开始写正文」直接编辑，编辑中先暂存本机，点「完成」后才保存到服务器；也可以先补齐标题与大纲。"
      : "你当前只有查看权限，等负责人补充内容后再来看。") + '</div>' +
    (canEmptyEdit ? '<button class="btn sm primary" type="button" data-rrd-empty-edit style="margin-top:12px">开始写正文</button>' : '') +
    '</div>';
}
/* live=true：正文直接挂可编辑实例（飞书 / 企微口径），光标放上去就能改；
   否则挂只读实例（锁定阅读 / 只读账号 / 旧阅读器）。 */
function mountRrdVditorRead(doc, body, opts){
  opts = opts || {};
  var live = !!opts.live;
  body.innerHTML = '<div class="rrd-empty">正文加载中…</div>';
  return docVditorDep().then(function(v){
    return v.openVditorDocView({
    container: body,
    docId: doc.id,
    markdown: reqDocMdPadImg(opts.markdown != null ? String(opts.markdown) : (doc.content || "")),
    readOnly: !live,
    minHeight: 0,
    placeholder: live ? "开始输入正文…" : "",
    onDirty: live ? function(){ rrdInlineMarkDirty(); } : null,
    onUpload: live ? function(file){
      var st = rrdInline;
      if(!st || !st.id) return Promise.resolve(null);
      return reqDocUploadContentImage(file, st.id, true).then(function(img){
        return { url: API.url(img.url), name: img.name };
      }).catch(function(ex){
        toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
        return null;
      });
    } : null,
    onPasteAttachments: live ? rrdVdPasteAttachments : null,
    onDropAttachments: live ? rrdVdDropAttachments : null
    });
  }).then(function(view){
    var ph = body.querySelector(".rrd-empty");
    if(ph) ph.parentNode.removeChild(ph);
    /* live 实例就是编辑态：字号 / 文字颜色等自定义项要挂上，
       只读实例不需要（工具条整体是禁用的） */
    if(live) rrdVditorToolbarTools(view);
    rrdVditorRead = { id: doc.id, view: view };
    return view;
  });
}
/* 「评论 / 收藏」首访带文字：只作首次可发现性提示，用户点过任一个后收为图标 */
var RRD_TOOLBAR_TEXT_KEY = "ds.rrdToolbarText";
function rrdToolbarTextNew(){
  try{ return localStorage.getItem(RRD_TOOLBAR_TEXT_KEY) !== "1"; }catch(e){ return true; }
}
function rrdToolbarTextSeen(){
  try{ localStorage.setItem(RRD_TOOLBAR_TEXT_KEY, "1"); }catch(e){ /* 隐私模式忽略 */ }
  document.querySelectorAll("#rrdBar .rrd-acts .has-tx").forEach(function(el){
    el.classList.remove("has-tx");
    var tx = el.querySelector(".ibtn-tx");
    if(tx) tx.parentNode.removeChild(tx);
  });
}
function renderReqDocReader(doc){
  var box = $("reqDocReader");
  if(!box) return;
  /* 就地编辑期间不接受整页重绘（陈旧提示/权限刷新会走到这里），避免把画布冲掉。
     live 没有“编辑态”：内容干净时按最新文档重绘，脏或保存在途才保留用户输入 */
  if(rrdInline && rrdInline.id === doc.id){
    if(!rrdInline.live || rrdInline.dirty || rrdInline.saving || rrdInline.conflict) return;
    rrdInlineExit(false, true);
  }
  /* 上一份新阅读实例随正文一起换掉：Vditor 需要显式销毁，不能只清 DOM */
  disposeRrdVditorRead();
  /* 换文档/重绘：上一份预热实例作废，正文渲染完再按当前文档重新预热 */
  rrdInlineWarmStop();
  var renderSeq = ++rrdRenderSeq;
  closeRrdCodeModal();
  closeRrdMore();
  closeRrdAiMenu();
  rrdTocQuery = "";
  disposeReqSheetReader();
  /* 空文档标记只对当前这篇有效：换文档先清掉，正文渲染后再按实际内容置位 */
  box.classList.remove("is-empty-doc");
  rrdDocDetail = doc;
  syncRrdDocTitle();
  rrdFindHits = [];
  rrdFindIdx = -1;
  rrdFindQuery = "";
  /* 发布状态从标题行挪到工具条，与列表打开的文档页同一口径（绿色「已发布」/中性「草稿」）；
     草稿给负责人 / 管理员一个「发布」按钮：阅读页是作者完成写作后的落点，不能只剩一个状态徽标 */
  var stateChip = doc.publishedAt == null
    ? '<span class="reqdoc-pub-chip is-draft" title="草稿：尚未发布">草稿</span>'
    : '<span class="reqdoc-pub-chip" title="已发布：按可见范围可查看">' + icon("check", 13) + '已发布</span>';
  var pubBtn = '';
  var meta = rrdMetaParts(doc);
  /* 单一可编辑面：可写且未锁阅读的新阅读 Markdown 直接以可编辑实例渲染 */
  var live = rrdLiveEligible(doc);
  var canBody = canEditDocBody(doc);
  var canWrite = canBody;
  /* 正文编辑：可见范围内的项目成员；删除/发布/可见范围仍限负责人或管理员（canMut） */
  var canMut = canEditDoc(doc);
  if(doc.publishedAt == null && canMut){
    pubBtn = '<button class="btn sm primary rrd-pubbtn" type="button" data-rrd-publish="' + esc(doc.id) + '"'
      + ' data-tip="发布后项目成员按可见范围可查看；发布后仍可继续编辑" aria-label="发布文档">'
      + icon("upload", 13) + ' 发布</button>';
  }
  if(docLeaseState.docId && docLeaseState.docId !== doc.id) docLeaseStop(true);
  if(!live) docLeasePeek(doc.id, doc);
  rrdCommentsDocId = doc.id;
  rrdComments = [];
  rrdCommentEditingId = null;
  rrdReplyTo = null;
  rrdReplyDraft = "";
  rrdReplyAiDraft = false;
  rrdReplyFocusPending = false;
  destroyRrdReplyMention();
  clearDocCommentFiles("reply");
  clearDocCommentFiles("reader");
  cmtAiReset("reader");
  rrdCommentsOpen = rrdCommentsWantOpen();
  rrdActiveTab = "comments";
  /* 评论对「可测试及以上」也开放；文档编辑仍按 canEditDocBody（项目可写 + 文档角色） */
  rrdCanComment = canCommentDoc(doc);
  rrdCanWrite = canBody;
  /* 选区提工作项要求能建工作项：正文可编辑，且文档已挂项目（空间级文档无处安放） */
  rrdSelTaskOk = canBody && !!doc.reqId && doc.format !== "sheet";
  rrdFlashCommentId = null;
  rrdTocItems = [];
  rrdTocCollapsed = {};
  rrdTocActive = null;
  setRrdQuote(null);
  setRrdReplyTo(null);
  hideRrdSelBubble();
  hideRrdCellBubble();
  var rrdActTip = rrdCommentActTip(doc);
  box.classList.toggle("with-comments", rrdCommentsOpen);
  document.body.classList.toggle("doc-cmt-open", rrdCommentsOpen);
  /* 阅读态隐藏窄屏右下「新建」悬浮球：固定定位会压在正文结尾上 */
  document.body.classList.add("doc-reader-open");
  /* 工具条保留原型 04 组合，并把高频的「沉浸阅读 / 关注 / 收藏」放回工具条：
     缩放 / 版心 / AI / 大纲 / 沉浸 / 评论 / 关注 / 收藏 / 状态与发布 / 更多；
     定时提醒、Word / PDF 导出属于低频动作，收进「更多」；编辑入口回到标题行右侧 */
  box.classList.remove("no-toc");
  var rrdBtnText = rrdToolbarTextNew();
  /* 新阅读页签对非 Markdown 文档仍走旧阅读器：明确告知，避免“页签选中却静默回退” */
  var readFmt = docFormatOf(doc.format);
  var fallbackNote = "";
  if(rrdNewReadActive() && (readFmt === "univer" || readFmt === "html")){
    fallbackNote = '<div class="rrd-fallback-note" role="note">'
      + '<span class="rrd-fallback-ico" aria-hidden="true">i</span>'
      + '<span>这篇文档为' + (readFmt === "univer" ? "富文本（Univer）格式" : " HTML 格式") + '，阅读暂不支持，已用老阅读器显示；评论与划线不受影响。</span>'
      + '</div>';
  }
  /* 附件不像需求 / 工作项那样必须在业务页里挂：阅读态直接给上传入口（能评论即可上传，删除仍要可写，与后端 assertInteract / assertWrite 同口径） */
  var rrdAttAct = rrdCanComment
    ? '<button class="rrd-rel-add" type="button" data-rrd-att-upload>' + icon("plus", 12) + '上传附件</button>'
      + '<input type="file" id="rrdRelAttFile" multiple accept="' + attachmentAccept() + '" hidden>'
    : '';
  box.innerHTML =
    '<div class="rrd-main">' +
    '<div class="rrd-head">' +
      '<div class="rrd-crumb" id="rrdCrumb"></div>' +
      '<div class="rrd-title-row">' +
        (live
          ? '<h3><input class="rrd-inline-title is-live" id="rrdLiveTitle" type="text" maxlength="100" value="' + esc(doc.title || "") + '" aria-label="文档标题" placeholder="文档标题" /></h3>'
          : '<h3><span class="rrd-title-text">' + esc(doc.title) + '</span></h3>') +
        '<span class="rrd-cta-slot">' +
          (doc.format === "sheet"
            ? '<button class="btn sm primary rrd-edit-cta" type="button" data-rrd-edit="' + esc(doc.id) + '"' + (canBody ? ' data-tip="编辑这张表格" aria-label="编辑表格"' : ' disabled title="' + esc(docEditDeniedMsg(doc)) + '"') + '>' + icon("edit", 13) + ' 编辑表格</button>'
            : (doc.format !== "sheet" && (!rrdNewReadActive() || doc.format !== "markdown")
                ? '<button class="btn sm primary rrd-edit-cta" type="button" data-rrd-edit-inline' + (rrdInlineCanEdit(doc) ? ' data-tip="编辑这篇文档" aria-label="编辑文档"' : ' disabled title="' + esc(docEditDeniedMsg(doc)) + '"') + '>' + icon("edit", 13) + ' 编辑</button>'
                : '')) +
        '</span>' +
      '</div>' +
      '<div class="rrd-meta-row">' +
        '<div class="rrd-meta" id="rrdMeta">' + meta.join(" · ") + '</div>' +
        '<button class="rrd-perm-btn" type="button" data-rrd-perm="' + esc(doc.id) + '" aria-haspopup="dialog" data-tip="文档可见范围与编辑权限">' + icon("shield", 12) + ' ' + esc(docVisName(docVisOf(doc))) + '</button>' +
      '</div>' +
      '<span class="rrd-acts">' +
          docZoomControlHTML() +
          (doc.format === "sheet" ? '' : docWidthControlHTML()) +
          '<span class="rrd-more reqdoc-ai">' +
            '<button class="btn sm ghost ibtn rrd-ai-btn" type="button" data-rrd-ai aria-haspopup="true" aria-expanded="false" data-tip="AI 辅助：拆工作项 / 查完成度 / 生成用例" aria-label="AI 辅助">' + icon("ai", 15) + '<span class="ai-caret" aria-hidden="true">' + icon("caretDown", 11) + '</span></button>' +
            '<div class="menu rrd-more-menu" id="rrdAiMenu" hidden>' +
              rrdAiMenuHtml(canWrite, !!doc.reqId) +
            '</div>' +
          '</span>' +
          (doc.format === "sheet" ? '' :
            '<button class="btn sm ghost ibtn" type="button" data-rrd-toc aria-pressed="' + (rspTabPref() === "toc" ? "true" : "false") + '" data-tip="查看文档大纲" aria-label="查看文档大纲">' + icon("listUl", 15) + '</button>') +
          rrdFullscreenBtnHTML() +
          (rrdNewReadActive() && doc.format === "markdown" && rrdInlineCanEdit(doc) ? rrdReadLockBtnHTML() : '') +
          (live ? '<button class="btn sm ghost ibtn" type="button" data-rrd-attach-body data-tip="上传附件到正文：在光标所在段落之后插入下载链接" aria-label="上传附件到正文">' + icon("clip", 15) + '</button>' : '') +
          '<button class="btn sm ghost ibtn' + (rrdBtnText ? " has-tx" : "") + '" type="button" data-rrd-comments="' + esc(doc.id) + '" id="rrdCommentsBtn" aria-pressed="' + (rrdCommentsOpen ? "true" : "false") + '" data-tip="评论 · ' + rrdActTip + '" aria-label="评论">' + icon("comment", 15) + (rrdBtnText ? '<span class="ibtn-tx">评论</span>' : '') + '<span class="rrd-cnt" id="rrdCommentsBadge" hidden></span></button>' +
          '<button class="btn sm ghost ibtn' + (doc.following ? " is-follow" : "") + '" type="button" data-rrd-watch="' + esc(doc.id) + '" aria-pressed="' + (doc.following ? "true" : "false") + '" data-tip="' + (doc.following ? "取消关注" : "关注：新评论与文档更新会在通知里提醒你") + '" aria-label="' + (doc.following ? "取消关注" : "关注这篇文档") + '">' + icon("bell", 15) + '</button>' +
          '<button class="btn sm ghost ibtn' + (doc.favored ? " is-fav" : "") + '" type="button" data-rrd-fav="' + esc(doc.id) + '" aria-pressed="' + (doc.favored ? "true" : "false") + '" data-tip="' + (doc.favored ? "取消收藏；提醒由「关注」控制" : "收藏：只放进「我的收藏」，不发通知") + '" aria-label="' + (doc.favored ? "取消收藏" : "收藏这篇文档（不发通知）") + '">' + icon("star", 15) + '</button>' +
          (live ? '<span class="rrd-inline-state is-live" id="rrdInlineState" role="status" aria-live="polite">已保存</span>' : '') +
          stateChip +
          pubBtn +
          '<span class="rrd-more">' +
            '<button class="btn sm ghost ibtn" type="button" data-rrd-more aria-haspopup="true" aria-expanded="false" data-tip="更多" aria-label="更多操作">' + icon("more", 15) + '</button>' +
            '<div class="menu rrd-more-menu" id="rrdMoreMenu" hidden>' +
              '<button class="menu-item" type="button" data-rrd-remind="' + esc(doc.id) + '" data-tip="在这篇文档上设个定时提醒">' + icon("calSmall", 14) + '定时提醒</button>' +
              '<button class="menu-item" type="button" data-rrd-history="' + esc(doc.id) + '" data-can-restore="' + (canBody ? "1" : "0") + '">' + icon("clock", 14) + '历史版本</button>' +
              '<div class="menu-sep"></div>' +
              '<button class="menu-item" type="button" data-rrd-export-word="' + esc(doc.id) + '">' + icon("docW", 14) + '导出 Word（.docx）</button>' +
              '<button class="menu-item" type="button" data-rrd-export-pdf="' + esc(doc.id) + '">' + icon("print", 14) + '导出 PDF（服务端，A4）</button>' +
              (doc.format === "sheet"
                ? '<button class="menu-item" type="button" data-rrd-export="' + esc(doc.id) + '">' + icon("download", 14) + '导出 Excel（.xlsx）</button>'
                : (doc.format === "markdown"
                    ? '<button class="menu-item" type="button" data-rrd-export="' + esc(doc.id) + '">' + icon("download", 14) + '导出 Markdown（.md）</button>'
                    : '<button class="menu-item" type="button" data-rrd-export-md="' + esc(doc.id) + '" data-tip="把正文转成 Markdown，表格 / 代码块 / 图片保留，颜色、字号等样式会丢失">' + icon("download", 14) + '导出 Markdown（.md）</button>' +
                      '<button class="menu-item" type="button" data-rrd-export="' + esc(doc.id) + '">' + icon("download", 14) + '导出 HTML（.html）</button>')) +
              '<div class="menu-sep"></div>' +
              (canBody ? '<button class="menu-item" type="button" data-rrd-act="duplicate">' + icon("copy", 14) + '复制文档</button>' : '') +
              (canBody ? '<button class="menu-item" type="button" data-rrd-act="rename">' + icon("edit", 14) + '重命名文档</button>' : '') +
              (canBody && doc.format === "markdown" && !rrdReadLocked ? '<button class="menu-item" type="button" data-rrd-act="import" data-tip="导入 Word / Markdown / HTML / 文本，整篇替换正文（历史版本可恢复）">' + icon("upload", 14) + '导入文件…</button>' : '') +
              (canBody && docHasInlineImages(doc) ? '<button class="menu-item" type="button" data-rrd-act="optimize-images" data-tip="把正文内联图片转为附件存储，打开更快">' + icon("image", 14) + '优化图片存储</button>' : '') +
              '<button class="menu-item" type="button" data-rrd-act="copy-body">' + icon("copy", 14) + '复制正文</button>' +
              '<button class="menu-item" type="button" data-rrd-act="copy-link">' + icon("link", 14) + '复制链接</button>' +
              (doc.format === "sheet" ? '' :
                '<button class="menu-item" type="button" data-rrd-act="find">' + icon("search", 14) + '在文档内查找（Ctrl+F）</button>') +
              '<button class="menu-item" type="button" data-rrd-act="print">' + icon("print", 14) + '打印…</button>' +
            '</div>' +
          '</span>' +
        '</span>' +
      '<div class="rrd-stale" id="rrdStale" hidden role="status">' +
        '<span class="rrd-stale-ico" aria-hidden="true">!</span>' +
        '<div class="rrd-stale-main">' +
          '<div class="rrd-stale-t" data-stale-summary>关联内容有变更</div>' +
          '<button class="rrd-stale-toggle" type="button" data-stale-toggle aria-expanded="false">查看变更</button>' +
          '<ul class="rrd-stale-list" data-stale-list hidden></ul>' +
        '</div>' +
        '<div class="rrd-stale-acts">' +
          '<button class="btn sm soft" type="button" data-stale-ai title="按变更清单生成按节修订草稿（先预览，确认后写回）">✦ AI 修订草稿</button>' +
          '<button class="btn sm ghost" type="button" data-stale-ignore title="本次不再提示；出现新变更时会再次提醒">忽略本次</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    fallbackNote +
    (doc.format === "sheet" ? '' :
      '<div class="rrd-find" id="rrdFindBar" hidden>' +
        '<span class="rrd-find-ico">' + icon("search", 13) + '</span>' +
        '<input type="search" id="rrdFindInput" placeholder="在文档内查找" aria-label="在文档内查找" autocomplete="off" />' +
        '<input type="text" id="rrdFindRepl" class="rrd-find-repl" placeholder="替换为" aria-label="替换为" autocomplete="off" hidden />' +
        '<span class="rrd-find-cnt" id="rrdFindCount" aria-live="polite"></span>' +
        '<button class="icon-btn sm" type="button" data-rrd-find="prev" aria-label="上一处" title="上一处（Shift+Enter）">' + icon("up", 13) + '</button>' +
        '<button class="icon-btn sm" type="button" data-rrd-find="next" aria-label="下一处" title="下一处（Enter）">' + icon("down", 13) + '</button>' +
        '<button class="btn sm ghost rrd-find-replbtn" type="button" data-rrd-find="repl" hidden>替换</button>' +
        '<button class="btn sm ghost rrd-find-replbtn" type="button" data-rrd-find="replall" hidden>全部替换</button>' +
        '<button class="icon-btn sm" type="button" data-rrd-find="close" aria-label="关闭查找" title="关闭（Esc）">' + icon("close", 13) + '</button>' +
      '</div>') +
    '<div class="rrd-docwrap">' +
      '<div class="rrd-body markdown-body" id="reqDocReaderBody"></div>' +
      (doc.format === "sheet" ? '' :
        '<aside class="reqdoc-toc rrd-toc" id="rrdToc" aria-label="文档大纲">' +
          '<div class="reqdoc-toc-head">' +
            '<span class="rt-title">大纲</span>' +
            '<button class="rt-depth" type="button" id="rrdTocDepth" aria-pressed="' + (rrdTocDepthOnly ? "true" : "false") + '" title="只看一、二级标题">一二级</button>' +
            '<button class="rt-fold" type="button" id="rrdTocFold" title="回到文档目录" aria-label="回到文档目录">' + icon("rail", 14) + '</button>' +
          '</div>' +
          '<div class="rt-filter">' +
            '<input type="search" id="rrdTocSearch" placeholder="筛选标题…" aria-label="筛选大纲标题" autocomplete="off" />' +
          '</div>' +
          '<nav class="reqdoc-toc-body" id="rrdTocBody"></nav>' +
        '</aside>') +
    '</div>' +
    '<div class="rrd-docstats" id="rrdDocStats" hidden></div>' +
    '<nav class="rrd-pager" id="rrdPager" aria-label="上一篇 / 下一篇" hidden></nav>' +
    '<section class="rrd-rel" id="rrdRel" aria-label="文档关联内容">' +
      rrdRelSec("demands", "关联需求", "rrdRelDemands", "rrdRelDemandCount") +
      rrdRelSec("tasks", "关联工作项", "rrdRelTasks", "rrdRelTaskCount") +
      rrdRelSec("attach", "附件", "rrdRelAtts", "rrdRelAttCount", rrdAttAct) +
      (doc.format === "markdown" || docFormatOf(doc.format) === "html"
        ? rrdRelSec("links", "引用", "rrdRelLinks", "rrdRelLinkCount") +
          rrdRelSec("backlinks", "被引用", "rrdRelBacklinks", "rrdRelBacklinkCount")
        : "") +
    '</section>' +
    '<button class="rrd-top" id="rrdTop" type="button" title="回到顶部" aria-label="回到顶部" hidden>' + icon("up", 16) + '</button>' +
    '<div class="rrd-progress" id="rrdProgress" hidden aria-hidden="true"><i id="rrdProgressFill"></i></div>' +
    '</div>' +
    '<div class="rrd-resizer" id="rrdResizer" role="separator" aria-orientation="vertical" aria-label="拖动调整评论栏宽度，双击复位" aria-valuemin="' + RRD_W_MIN + '" aria-valuemax="' + RRD_W_MAX + '" aria-valuenow="' + rrdCommentWidth + '" title="拖动调整宽度 · 双击复位" tabindex="0"><span class="wchip">' + rrdCommentWidth + 'px</span></div>' +
    '<aside class="rrd-comments" id="rrdComments"' + (rrdCommentsOpen ? "" : " hidden") + ' aria-label="文档评论">' +
      '<div class="rrdc-head">' +
        '<span class="rrdc-title" id="rrdCommentsTitle">评论</span>' +
        '<span class="rrdc-unres" id="rrdCommentsUnres" hidden></span>' +
        '<span class="rrdc-head-sp"></span>' +
        '<button class="cmtai-summary-btn" type="button" id="rrdAiSummaryBtn" data-tip="AI 总结评论" aria-label="AI 总结评论" hidden>' + icon("ai", 15) + '</button>' +
        '<button class="icon-btn sm" type="button" id="rrdExpandBtn" aria-label="' + (rrdCommentWidth <= RRD_W_MIN ? "展开评论栏" : "收起评论栏") + '" title="' + (rrdCommentWidth <= RRD_W_MIN ? "展开评论栏（可拖拽调宽）" : "收起评论栏（可拖拽调宽）") + '">' + icon(rrdCommentWidth <= RRD_W_MIN ? "expand" : "compress", 15) + '</button>' +
        '<button class="icon-btn sm" type="button" id="rrdCommentsX" aria-label="关闭侧栏"><span data-icon="close"></span></button>' +
      '</div>' +
      '<div class="rrdc-pane" id="rrdPaneComments">' +
        '<div class="rrdc-filter" id="rrdcFilter">' +
          '<div class="seg mini" role="group" aria-label="评论筛选">' +
            '<button type="button" data-rrd-cfilter="unresolved" aria-pressed="' + (rrdCommentFilter === "unresolved" ? "true" : "false") + '">未解决<span class="n"></span></button>' +
            '<button type="button" data-rrd-cfilter="all" aria-pressed="' + (rrdCommentFilter === "all" ? "true" : "false") + '">全部<span class="n"></span></button>' +
            '<button type="button" data-rrd-cfilter="mine" aria-pressed="' + (rrdCommentFilter === "mine" ? "true" : "false") + '">提到我<span class="n"></span></button>' +
          '</div>' +
          '<div class="seg mini rrdc-sort" role="group" aria-label="评论排序">' +
            '<button type="button" data-rrd-csort="time" aria-pressed="' + (rrdCommentSort === "time" ? "true" : "false") + '" title="最新主评论在前">时间</button>' +
            '<button type="button" data-rrd-csort="position" aria-pressed="' + (rrdCommentSort === "position" ? "true" : "false") + '" title="按正文引用位置排序">位置</button>' +
          '</div>' +
        '</div>' +
        '<div class="cmtai-slot" id="rrdAiCard" hidden></div>' +
        '<div class="reqdoc-comment-list rrdc-list" id="rrdCommentList"></div>' +
        '<div class="reqdoc-comment-form rrdc-form" id="rrdCommentForm">' +
          '<div class="reqdoc-comment-quotechip" id="rrdQuoteChip" hidden>' +
            '<span data-icon="quote"></span>' +
            '<span class="qc-text" id="rrdQuoteText"></span>' +
            '<button class="qc-x" type="button" id="rrdQuoteClear" title="移除引用" aria-label="移除引用">×</button>' +
          '</div>' +
            '<div class="cmtai-draft-tag" id="rrdDraftTag" hidden>✦ AI 草稿 · 可修改后发表</div>' +
          '<textarea id="rrdCommentInput" rows="2" maxlength="1000" placeholder="写下你的评论，输入 @ 可提及成员或 @AI助手 设提醒；截图可直接粘贴"></textarea>' +
          '<div class="comment-attach-chips" id="rrdCommentFiles" hidden></div>' +
          '<div class="reqdoc-comment-actions">' +
            '<span class="dem-comment-actions-l">' +
              '<input type="file" id="rrdCommentFileInput" class="rrdc-file" multiple accept="' + attachmentAccept() + '" hidden>' +
              '<button class="btn sm soft" type="button" id="rrdCommentAttach" title="添加附件；截图也可以直接粘贴">' + icon("clip", 13) + ' 附件</button>' +
              '<span class="foot-note" id="rrdAttachTip"></span>' +
            '</span>' +
            '<button class="btn sm primary" type="button" id="rrdCommentSend">发表评论</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</aside>';
  mountRrdChrome(box);
  syncDocZoomUI();
  syncDocWidthUI();
  UI.wireTooltips(box);
  UI.wireTooltips($("rrdBar"));
  rrdApplyCommentWidth(false);
  renderCmtAi("reader");
  if(rrdCommentsOpen) toggleRrdComments(true, "comments", false);
  /* 侧栏默认收起时也要拉一次评论：正文黄色高亮与评论计数依赖 rrdComments */
  else loadRrdComments();
  /* 能力注册表可能晚于首帧到达：先按静态入口渲染，到齐后再按后端权限/额度重绘一次 */
  if(!aiCapsSnapshot()){
    aiCapsReady(function(){
      var am = $("rrdAiMenu");
      if(!am || splitDocId !== doc.id) return;
      am.innerHTML = rrdAiMenuHtml(canWrite, !!doc.reqId);
      syncCmtAiSummaryBtn("reader");
      renderCmtAi("reader");
      if(rrdComments.length) renderRrdComments();
    });
  }
  if(!rrdCanComment){ var cf = $("rrdCommentForm"); if(cf) cf.style.display = "none"; }
  var body = $("reqDocReaderBody");
  bindRrdReaderContextMenu();
  var id = doc.id;
  /* 先让文档骨架与正文首帧稳定，再启动计数、观察器和成员候选等非关键工作 */
  scheduleRrdAfterPaint(id, renderSeq, function(){
    renderRrdPager(id);
    loadRrdCommentCount(id);
    watchRrdRel(id);
    bindRrdMention();
    bindRrdCommentAttach();
    renderReqDocCrumb($("rrdCrumb"), id);
    docStalenessDep().then(function(m){
      m.mountDocStaleness(doc, {
        canBody: canBody,
        canRefresh: doc.format === "markdown",
        isCurrent: function(){ return splitDocId === id && rrdRenderSeq === renderSeq; },
        onApplied: function(saved){
          if(splitDocId !== id || rrdRenderSeq !== renderSeq || !saved) return;
          rrdDocDetail = saved;
          renderReqDocReader(saved);
          syncRrdDocTitle();
          loadReqDocs(true);
        }
      });
    }).catch(function(){});
  });
  if(doc.format === "sheet"){
    /* 表格阅读：只读挂载 Univer 工作簿，保留合并/样式/列宽 */
    body.classList.add("rrd-sheet");
    /* vendor 是懒加载的（约 50 个脚本）：首次打开先给加载态，别让正文区空白几秒 */
    body.innerHTML = '<div class="rrd-empty">表格加载中…</div>';
    scheduleRrdAfterPaint(id, renderSeq, function(){
      if(rrdInline && rrdInline.id === id) return;
      loadDocSheetEditor().then(function(){
        if(splitDocId !== id || rrdRenderSeq !== renderSeq) return;
        if(rrdInline && rrdInline.id === id) return;
        var sheetSnap = parseSheetSnapshot(doc.sheetContent);
        return openSheetView({
          container: body,
          snapshot: reqDocSnapPad(sheetSnap || blankSnapshot({ filename: doc.title || "表格" })),
          readOnly: true
        }).then(function(view){
          if(splitDocId !== id || rrdRenderSeq !== renderSeq){ view.dispose(); return; }
          reqSheetReaderView = view;
          bindRrdSheetCellComment(body);
        });
      }).catch(function(ex){
        if(splitDocId === id && rrdRenderSeq === renderSeq) body.innerHTML = UI.errorState(ex.message || "表格加载失败");
      });
    });
    return;
  }
  var vdRead = rrdNewReadActive() && doc.format === "markdown";
  scheduleRrdAfterPaint(id, renderSeq, function(){
    var prep = vdRead
      ? docVditorDep().then(function(v){ return v.loadVditorLib(); })
      : (doc.format === "univer"
        ? Promise.all([loadMarkdownLib(), loadDocUniverIO(), docEditorDep().then(function(ed){ return ed.ensureVendor(); })])
        : loadMarkdownLib());
    prep.then(function(){
      if(splitDocId !== id || rrdRenderSeq !== renderSeq) return;
      if(rrdInline && rrdInline.id === id && !rrdInline.live) return;
      var readerBox = $("reqDocReader");
      /* live 的空文档也挂可编辑实例：正文用占位符提示，点上去就能写 */
      var empty = vdRead && !live ? rrdMarkdownEmpty(doc) : false;
      var mounted;
      if(live){
        body.classList.add("rrd-live");
        rrdLiveBegin(doc);
        mounted = mountRrdVditorRead(doc, body, { live: true });
      }else if(vdRead && !empty){
        mounted = mountRrdVditorRead(doc, body);
      }else if(vdRead){
        body.textContent = "";
        mounted = Promise.resolve(null);
      }else{
        var prepared = reqDocReaderPrepared(doc);
        rrdTocItems = prepared.toc.map(function(t){ return Object.assign({}, t); });
        updateRrdDocStats(prepared.fragment);
        body.textContent = "";
        empty = prepared.empty;
        if(empty) body.innerHTML = rrdEmptyBodyHtml(doc);
        else body.appendChild(prepared.fragment.cloneNode(true));
        mounted = Promise.resolve(null);
      }
      return mounted.then(function(view){
        if(splitDocId !== id || rrdRenderSeq !== renderSeq) return;
        if(rrdInline && rrdInline.id === id && !rrdInline.live) return;
        if(vdRead){
          if(empty){
            body.innerHTML = rrdEmptyBodyHtml(doc);
            rrdTocItems = [];
            updateRrdDocStats(null);
          }else{
            var contentEl = rrdVditorReadContent();
            /* 可编辑正文里不插锚点按钮：DOM 注入会被 Vditor 序列化进 Markdown */
            collectRrdToc(contentEl, live);
            updateRrdDocStats(contentEl);
            if(live){
              rrdLiveAttach(doc, view);
              rrdInlineBindInlineBubble();
            }
          }
        }
        /* 空文档只有一个主操作：正文空态「开始写正文」保留 primary，标题行「编辑」降为次级 */
        if(readerBox) readerBox.classList.toggle("is-empty-doc", !!empty);
        var headEdit = readerBox && readerBox.querySelector(".rrd-edit-cta");
        if(headEdit && !headEdit.disabled) headEdit.classList.toggle("primary", !empty);
        UI.wireTooltips(body);
        /* 大纲与阅读位置依赖最终布局，放到正文绘制后的下一帧，避免和首次正文渲染抢主线程 */
        scheduleRrdAfterPaint(id, renderSeq, function(){
          renderRrdToc();
          rrdApplyHighlights();
          /* 正文晚于评论渲染时补算状态：失效分组与引用块标识要跟着刷新 */
          if(rrdComments.length && rrdCommentsDocId === id && $("rrdCommentList")) renderRrdComments();
          applyRrdEntryScroll(id);
          rrdApplySelFlash();
          updateRrdScrollUI();
          /* 正文是异步渲染的：加载期间已输入查找词时，内容到位后补跑一次 */
          if(rrdFindQuery) rrdRunFind(rrdFindQuery);
          /* 首帧稳定后：先预取排版 Worker，再空闲预热只读画布（旧阅读进编辑用）；live 已是可编辑面 */
          if(!live && rrdInlineCanEdit(doc)){
            if(!vdRead) docEditorDep().then(function(ed){ ed.prewarmDocWorker(); }).catch(function(){});
            rrdInlineWarmSchedule(doc);
          }
        });
      });
    }).catch(function(ex){
      if(splitDocId === id && rrdRenderSeq === renderSeq){
        if(rrdInline && rrdInline.live && rrdInline.id === id) rrdInlineExit(false);
        body.innerHTML = UI.errorState(ex.message || "正文渲染失败");
      }
    });
  });
}

/* ---------- 阅读态就地编辑（所见即所改） ----------
   新阅读 Markdown 默认就是单一可编辑面：正文光标落下即可改，标题是输入框；
   锁定阅读与只读账号才退回只读实例。停止输入 2.5s 自动保存并写本机草稿兜底，
   离开可编辑面前补发一次 final 提交（留历史 / 内联图片转附件），冲突则暂停自动保存。 */
var rrdInline = null;
var rrdInlineSeq = 0;

function rrdInlineCanEdit(doc){
  return !!(doc && doc.format !== "sheet" && !roleReadOnly() && canEditDocBody(doc));
}
/* ---------- 单一可编辑面（live）：新阅读 Markdown 不再分阅读 / 编辑 ----------
   可写且未锁阅读：正文直接挂可编辑 Vditor，标题就是输入框，输入后自动保存；
   锁定阅读与只读账号仍走只读实例。旧阅读器的 Univer 就地编辑不受影响。 */
function rrdLiveEligible(doc){
  return !!(doc && rrdNewReadActive() && doc.format === "markdown"
    && !rrdReadLocked && rrdInlineCanEdit(doc));
}
function rrdLiveBegin(doc){
  if(rrdInline) return;
  rrdInline = {
    id: doc.id, doc: doc, view: null, format: "markdown", live: true,
    titleValue: doc.title || "", savedTitle: doc.title || "",
    savedContent: "", updatedAt: doc.updatedAt || "",
    baselineTitle: doc.title || "",
    baselineContent: doc.content == null ? "" : String(doc.content),
    baselineFormat: doc.format || "markdown",
    /* 没有保存过不代表没内容：savedAt 用文档最后更新时间，状态点首帧就显示“已保存” */
    savedAt: Date.parse(doc.updatedAt) || 0,
    dirty: false, saving: false, savedOnce: false, conflict: false, draftTs: 0,
    draftTimer: null, savePromise: null,
    autoTimer: null, hardTimer: null, autoRetryTimer: null, autoRetryDelay: 0,
    autoError: false, autoErrorToast: false, offline: false, needTitle: false,
    discardBusy: false, restoring: false, restored: false,
    findTimer: null,
    titleInput: null
  };
  bindReqDocNetWatch();
  var input = $("rrdLiveTitle");
  if(input){
    rrdInline.titleInput = input;
    input.value = doc.title || "";
    input.addEventListener("input", function(){
      if(!rrdInline || rrdInline.id !== doc.id) return;
      rrdInline.titleValue = input.value;
      rrdInlineMarkDirty();
    });
    input.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); rrdInlineFocusBody(); }
      else if(e.key === "Escape"){ e.preventDefault(); input.blur(); }
    });
  }
  rrdInlineRenderState();
  docLeaseEnsure(doc.id, doc);
}
function rrdLiveAttach(doc, view){
  var st = rrdInline;
  if(!st || st.id !== doc.id || !view) return;
  st.view = view;
  st.savedContent = rrdInlineContent();
  st.savedTitle = String(st.titleValue || "").trim();
  rrdApplyHighlights();
  rrdInlineRenderState();
  rrdInlineCheckDraft(doc);
}
// 恢复本机草稿：整块换一次可编辑实例（偏移级替换会把块结构留在原地），
// 恢复后暂停自动保存，等用户确认内容再保存，避免把服务器上更新的版本顶掉
function rrdLiveApplyDraft(doc, draft){
  var st = rrdInline;
  if(!st || st.id !== doc.id) return;
  st.dirty = true;
  st.restored = true;
  st.draftTs = draft.ts || Date.now();
  if(draft.title != null){
    st.titleValue = draft.title;
    if(st.titleInput) st.titleInput.value = draft.title;
  }
  var body = $("reqDocReaderBody");
  if(!body) return;
  var old = st.view;
  st.view = null;
  if(old){ try{ old.dispose(); }catch(e){ /* 已销毁 */ } }
  rrdVditorRead = null;
  body.innerHTML = "";
  mountRrdVditorRead(doc, body, { live: true, markdown: draft.content }).then(function(view){
    if(!view) return;
    if(!rrdInline || rrdInline !== st){ try{ view.dispose(); }catch(e){ /* 已销毁 */ } return; }
    st.view = view;
    rrdInlineBindInlineBubble();
    rrdApplyHighlights();
    /* 旧 key 的草稿恢复后迁到当前账号 key，下次换账号不再弹同一份 */
    if(rrdInlineStoreDraft(st.id, draft.content, st.titleValue, draft.ts || Date.now())){
      try{ localStorage.removeItem(rrdInlineLegacyDraftKey(st.id)); }catch(e){ /* 忽略 */ }
    }
    rrdInlineRenderState();
    toast("已恢复本机草稿，确认内容无误后点状态条保存", "fs");
  }).catch(function(){
    if(rrdInline === st) toast("草稿恢复失败，本机草稿仍保留", "bad");
  });
}
/* 离开可编辑面前把停顿中的自动保存补发一次；失败写本机草稿（保存流程里已写），再退出 */
function rrdLiveFlushExit(done){
  var st = rrdInline;
  if(!st || !st.live){ done(); return; }
  var finish = function(){
    if(rrdInline === st) rrdInlineExit(false);
    done();
  };
  if(st.saving && st.savePromise){ st.savePromise.then(finish, finish); return; }
  if(st.dirty && !st.conflict && !st.restored){
    clearTimeout(st.autoTimer);
    rrdInlineAutoSave().then(finish, finish);
    return;
  }
  finish();
}
function rrdInlineStateEl(){ return $("rrdInlineState"); }
function rrdInlineRenderState(){
  var st = rrdInline, el = rrdInlineStateEl();
  if(!st || !el) return;
  el.classList.remove("is-dirty", "is-saving", "is-saved", "is-bad");
  el.removeAttribute("data-rrd-inline-latest");
  el.removeAttribute("data-rrd-inline-retry");
  el.removeAttribute("data-tip");
  el.removeAttribute("tabindex");
  /* live 编辑没有常驻保存按钮：可点状态条就是「立即保存」入口 */
  function retryable(live){
    if(!live) return;
    el.setAttribute("data-rrd-inline-retry", "1");
    el.setAttribute("data-tip", "点击立即保存到服务器");
    el.setAttribute("tabindex", "0");
  }
  var draft = st.draftTs ? " · 本机暂存 " + fmtDraftClock(st.draftTs) : "";
  if(st.conflict){
    el.classList.add("is-bad");
    el.textContent = st.live ? "有他人修改 · 点击加载最新内容" : "有他人修改，请加载最新内容";
    if(st.live) el.setAttribute("data-rrd-inline-latest", "1");
  }
  else if(st.saving){ el.classList.add("is-saving"); el.textContent = "保存中…"; }
  else if(st.restored){
    el.classList.add("is-dirty");
    el.textContent = st.live ? "已恢复草稿 · 点击保存" : "已恢复草稿 · 确认后点「完成」保存";
    retryable(st.live);
  }
  else if(st.needTitle){
    el.classList.add("is-dirty");
    el.textContent = "填写标题后" + (st.live ? "点此保存" : "自动保存") + draft;
    retryable(st.live);
  }
  else if(st.offline){
    el.classList.add("is-dirty");
    el.textContent = "网络断开 · 恢复后" + (st.live ? "点此保存" : "自动保存") + draft;
    retryable(st.live);
  }
  else if(st.autoError){
    el.classList.add("is-bad");
    el.textContent = "自动保存失败 · 点此重试" + draft;
    retryable(st.live);
  }
  else if(st.dirty){
    el.classList.add("is-dirty");
    el.textContent = "待保存…" + draft;
    retryable(st.live);
  }
  else {
    el.classList.add("is-saved");
    if(st.live) el.textContent = st.savedAt ? "已保存 · " + reqDocSavedClock(st.savedAt) : "已保存";
    else el.textContent = (st.savedOnce || st.savedAt)
      ? "已自动保存" + (st.savedAt ? " · " + reqDocSavedClock(st.savedAt) : "")
      : "编辑中";
  }
}
/* 状态条点击：live 编辑没有常驻保存按钮，待保存/失败/离线/已恢复草稿时点它立即保存 */
function rrdInlineRetrySave(){
  var st = rrdInline;
  if(!st || !st.live || st.saving) return;
  if(st.conflict){ rrdInlineFinish(); return; }
  if(!String(st.titleValue || "").trim()){
    st.needTitle = true;
    rrdInlineRenderState();
    if(st.titleInput){ try{ st.titleInput.focus(); }catch(e){ /* 忽略 */ } }
    toast("先填写标题，保存需要标题", "warn");
    return;
  }
  if(!navigator.onLine){
    st.offline = true;
    rrdInlineRenderState();
    toast("网络断开，恢复连接后再点保存", "warn");
    return;
  }
  st.restored = false;
  st.needTitle = false;
  st.offline = false;
  st.autoError = false;
  st.autoRetryDelay = 0;
  clearTimeout(st.autoTimer);
  st.autoTimer = null;
  clearTimeout(st.autoRetryTimer);
  st.autoRetryTimer = null;
  st.dirty = true;
  rrdInlineAutoSave();
}
/* Ctrl/⌘+S：不改变自动保存节奏，只把这次的等待提前兑现；没改动也给「已保存 · 时间」的回执 */
function rrdInlineSaveNow(){
  var st = rrdInline;
  if(!st) return false;
  if(st.conflict){ rrdInlineFinish(); return true; }
  if(!String(st.titleValue || "").trim()){
    st.needTitle = true;
    rrdInlineRenderState();
    if(st.titleInput){ try{ st.titleInput.focus(); }catch(e){ /* 忽略 */ } }
    toast("先填写标题，保存需要标题", "warn");
    return true;
  }
  if(!navigator.onLine){
    st.offline = true;
    rrdInlineRenderState();
    toast("网络断开，恢复连接后再保存", "warn");
    return true;
  }
  if(st.saving && st.savePromise){
    toast("正在保存…", "fs");
    return true;
  }
  /* 显式保存也要解除「恢复草稿」的暂停：用户已经看过了 */
  st.restored = false;
  st.needTitle = false;
  st.offline = false;
  if(!st.dirty){
    rrdInlineRenderState();
    toast("已保存" + (st.savedAt ? " · " + reqDocSavedClock(st.savedAt) : ""), "fs");
    return true;
  }
  clearTimeout(st.autoTimer);
  st.autoTimer = null;
  clearTimeout(st.hardTimer);
  st.hardTimer = null;
  rrdInlineAutoSave().then(function(saved){
    if(rrdInline !== st || !saved) return;
    toast("已保存 · " + reqDocSavedClock(st.savedAt), "fs");
  });
  return true;
}
/* 草稿按账号隔离：同一浏览器换账号登录不会再看到别人的草稿；旧 key 兼容读一次 */
function rrdInlineUid(){ return String((rt.currentUser && rt.currentUser.id) || ""); }
function rrdInlineDraftKey(id){
  var uid = rrdInlineUid();
  return "hg.docInlineDraft:" + (uid ? uid + ":" : "") + id;
}
function rrdInlineLegacyDraftKey(id){ return "hg.docInlineDraft:" + id; }
function rrdInlineReadDraft(id){
  var raw = null;
  try{ raw = localStorage.getItem(rrdInlineDraftKey(id)); }catch(e){ return null; }
  if(raw === null){
    try{ raw = localStorage.getItem(rrdInlineLegacyDraftKey(id)); }catch(e){ raw = null; }
  }
  if(!raw) return null;
  var draft = null;
  try{ draft = JSON.parse(raw); }catch(e){ return null; }
  if(!draft) return null;
  var uid = rrdInlineUid();
  if(draft.uid && uid && String(draft.uid) !== uid) return null;
  return draft;
}
function rrdInlineStoreDraft(id, content, title, ts){
  try{
    localStorage.setItem(rrdInlineDraftKey(id), JSON.stringify({
      content: content, title: title || "", ts: ts || Date.now(), uid: rrdInlineUid()
    }));
    return true;
  }catch(e){ return false; }
}
function rrdInlineClearDraft(id){
  try{ localStorage.removeItem(rrdInlineDraftKey(id)); }catch(e){ /* 忽略 */ }
  try{ localStorage.removeItem(rrdInlineLegacyDraftKey(id)); }catch(e){ /* 忽略 */ }
}
/* 草稿时间口语化：分钟 / 小时 / 天 */
function rrdDraftAgoLabel(ts){
  var mins = Math.max(1, Math.round((Date.now() - (ts || 0)) / 60000));
  if(mins < 60) return mins + " 分钟前";
  var hours = Math.round(mins / 60);
  if(hours < 24) return hours + " 小时前";
  return Math.round(hours / 24) + " 天前";
}
/* 编辑期拖出来的图片宽度不在 Markdown 里：保存前按「地址 + 同址第几张」写回
   <img … width="N">，与预览态「点图片改宽度」是同一套源码口径 */
function rrdImageWidthsApply(md, widths){
  if(!md || !widths || !widths.length) return md;
  var map = {};
  widths.forEach(function(w){
    if(!w || !w.key) return;
    map[w.key] = w.width;
    /* DOM 里的地址可能带站点前缀，源码里是相对路径：两种写法都登记 */
    var norm = mdImgSrcKey(w.key.split("#")[0]) + "#" + w.key.split("#")[1];
    if(!map[norm]) map[norm] = w.width;
  });
  var spans = mdImageSpans(md);
  if(!spans.length) return md;
  var seen = {}, edits = [];
  spans.forEach(function(s){
    var occ = seen[s.url] || 0;
    seen[s.url] = occ + 1;
    var w = map[s.url + "#" + occ];
    if(!w) w = map[mdImgSrcKey(s.url) + "#" + occ];
    if(!w) return;
    var text = mdImageReplaceText(s, w);
    if(text == null) return;
    edits.push({ start: s.start, end: s.end, text: text });
  });
  if(!edits.length) return md;
  /* 从后往前替换：前面的偏移才不会因为长度变化而失效 */
  for(var i = edits.length - 1; i >= 0; i--){
    md = md.slice(0, edits[i].start) + edits[i].text + md.slice(edits[i].end);
  }
  return md;
}
function rrdVditorSaveContent(view){
  var md = String(view.getMarkdown() || "");
  if(typeof view.getImageWidths === "function"){
    try{ md = rrdImageWidthsApply(md, view.getImageWidths()); }catch(e){ /* 宽度写回失败不挡保存 */ }
  }
  /* 渲染时补过部署前缀，存回要摘掉：库里仍是站内相对路径 */
  return reqDocMdStripImg(md);
}
function rrdInlineContent(){
  var st = rrdInline;
  if(!st || !st.view) return "";
  try{
    /* 新阅读用 Vditor：保存的是 Markdown；老阅读仍是 Univer 快照 */
    if(typeof st.view.getMarkdown === "function") return rrdVditorSaveContent(st.view);
    return reqDocSnapStrip(JSON.stringify(st.view.getSnapshot()));
  }catch(e){ return ""; }
}
var rrdInlineDraftWarnedId = null;
function rrdInlineDraftWarn(msg){
  var id = rrdInline && rrdInline.id;
  if(rrdInlineDraftWarnedId === id) return;
  rrdInlineDraftWarnedId = id;
  toast(msg, "warn");
}
/* 同步写本机草稿；返回是否成功。体积超限/隐私模式失败时告知用户「只能靠完成落库」 */
function rrdInlineWriteDraft(){
  var st = rrdInline;
  if(!st || !st.view || !st.dirty) return false;
  var content = rrdInlineContent();
  if(!content) return false;
  if(content.length > REQ_DOC_DRAFT_MAX_CHARS){
    rrdInlineClearDraft(st.id);
    rrdInlineDraftWarn(st.live
      ? "正文较大（含图片），本机暂存不可用；请保持页面打开，等待自动保存"
      : "正文较大（含图片），无法暂存本机，请点「完成」保存到服务器");
    return false;
  }
  var ts = Date.now();
  if(rrdInlineStoreDraft(st.id, content, st.titleValue, ts)){
    st.draftTs = ts;
    rrdInlineRenderState();
    return true;
  }
  rrdInlineDraftWarn(st.live
    ? "本机草稿不可用（存储空间不足或被禁用）；请保持页面打开，等待自动保存"
    : "本机草稿不可用（存储空间不足或被禁用），请点「完成」保存到服务器");
  return false;
}
var RRD_INLINE_AUTOSAVE_DELAY = 2500;
/* 一直在打字时防抖会被无限推迟：再加一条最长等待，改动至少每 12s 落一次库 */
var RRD_INLINE_AUTOSAVE_MAX = 12000;
function rrdInlineScheduleAuto(delay){
  var st = rrdInline;
  if(!st || st.conflict || st.restoring || st.discardBusy || st.restored) return;
  clearTimeout(st.autoTimer);
  st.autoTimer = setTimeout(function(){
    st.autoTimer = null;
    rrdInlineAutoSave();
  }, delay === undefined ? RRD_INLINE_AUTOSAVE_DELAY : delay);
  if(!st.hardTimer){
    st.hardTimer = setTimeout(function(){
      st.hardTimer = null;
      rrdInlineAutoSave();
    }, RRD_INLINE_AUTOSAVE_MAX);
  }
}
function rrdInlineAutoSave(){
  var st = rrdInline;
  if(!st || !st.view || st.saving || st.conflict || st.restoring || st.discardBusy || st.restored) return Promise.resolve(null);
  clearTimeout(st.hardTimer);
  st.hardTimer = null;
  if(!st.dirty) return Promise.resolve(st.doc);
  if(!String(st.titleValue || "").trim()){
    st.needTitle = true;
    rrdInlineRenderState();
    return Promise.resolve(null);
  }
  st.needTitle = false;
  if(!navigator.onLine){ st.offline = true; rrdInlineRenderState(); return Promise.resolve(null); }
  st.offline = false;
  return rrdInlineSave(true, false).then(function(saved){
    if(!rrdInline || rrdInline !== st) return saved;
    if(saved){
      st.autoError = false;
      st.offline = false;
    }else if(!st.conflict){
      st.autoError = true;
      st.autoRetryDelay = st.autoRetryDelay ? Math.min(st.autoRetryDelay * 2, 30000) : 5000;
      clearTimeout(st.autoRetryTimer);
      st.autoRetryTimer = setTimeout(function(){
        st.autoRetryTimer = null;
        if(rrdInline === st && st.dirty && !st.conflict) rrdInlineAutoSave();
      }, st.autoRetryDelay);
    }
    rrdInlineRenderState();
    return saved;
  });
}
function rrdInlineMarkDirty(){
  var st = rrdInline;
  if(!st || st.conflict) return;
  /* 恢复的草稿一旦有新的编辑，回到正常的自动保存节奏 */
  st.restored = false;
  st.dirty = true;
  /* 新输入还没进草稿：先撤掉上一轮「已暂存」时间，等写入后再显示 */
  st.draftTs = 0;
  rrdInlineRenderState();
  rrdInlineScheduleAuto();
  clearTimeout(st.draftTimer);
  st.draftTimer = setTimeout(rrdInlineWriteDraft, 2000);
  /* 输入会重排画布节点，CSS 高亮区间跟着失效：停顿后按最新正文重算一次 */
  clearTimeout(st.commentHlTimer);
  st.commentHlTimer = setTimeout(function(){
    if(rrdInline !== st || !st.view || st.view.kind !== "vditor") return;
    rrdApplyHighlights();
  }, 500);
  /* 正文改动会让查找区间失效：查找条开着时按最新正文重算一次 */
  if(rrdFindQuery && $("rrdFindBar") && !$("rrdFindBar").hidden){
    clearTimeout(st.findTimer);
    st.findTimer = setTimeout(function(){
      if(rrdInline !== st || !rrdFindQuery) return;
      var fb = $("rrdFindBar");
      if(fb && !fb.hidden) rrdRunFind(rrdFindQuery);
    }, 500);
  }
}
function rrdInlineFocusBody(){
  var st = rrdInline;
  if(!st) return;
  var body = $("reqDocReaderBody");
  if(!body) return;
  try{
    if(st.view && st.view.kind === "vditor" && typeof st.view.focus === "function"){
      st.view.focus();
      return;
    }
    var c = body.querySelector(".univer-render-canvas, canvas");
    if(c) c.focus({ preventScroll: true });
  }catch(e){ /* 焦点失败不影响继续编辑 */ }
}
function rrdInlineOpenView(doc, snapshot, html, container, opts){
  var body = container || $("reqDocReaderBody");
  if(!body) return Promise.resolve(null);
  opts = opts || {};
  /* 新阅读：Markdown 直接交给 Vditor，不再先转 HTML 再喂 Univer */
  var vditor = !!opts.vditor || !!(rrdInline && rrdInline.format === "markdown");
  if(vditor){
    /* 回调不按创建时的 readOnly 置空：预热实例之后会被升为可编辑，
       升权后输入要能标脏、粘贴/拖入图片要能上传 */
    return docVditorDep().then(function(v){
      return v.openVditorDocView({
      container: body,
      docId: doc.id,
      markdown: reqDocMdPadImg(opts.markdown != null ? String(opts.markdown) : String(doc.content || "")),
      readOnly: !!opts.readOnly,
      minHeight: opts.minHeight || 420,
      onDirty: function(){ if(rrdInline) rrdInlineMarkDirty(); },
      onUpload: function(file){
        var st = rrdInline;
        if(!st || !st.id) return Promise.resolve(null);
        return reqDocUploadContentImage(file, st.id, true).then(function(img){
          return { url: API.url(img.url), name: img.name };
        }).catch(function(ex){
          toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
          return null;
        });
      },
      onPasteAttachments: rrdVdPasteAttachments,
      onDropAttachments: rrdVdDropAttachments
      });
    }).then(function(view){
      rrdVditorToolbarTools(view);
      return view;
    });
  }
  return docEditorDep().then(function(ed){
    return ed.openDocView({
    container: body,
    snapshot: reqDocSnapPad(snapshot || null),
    html: html || "",
    title: (rrdInline && rrdInline.titleValue) || doc.title || "文档",
    readOnly: false,
    /* MODERN 版式默认左右各 66.67 页边，阅读正文是 24：不改纸面宽和缩放，只把留白调成阅读态 */
    bodyInset: 24,
    /* 加载期间用户点了「先返回阅读」/文档已换：别再把画布写回已恢复的阅读内容 */
    isCancelled: opts.isCancelled || function(){ return !rrdInline || rrdInline.id !== doc.id; },
    onPasteImage: function(file){
      var st = rrdInline;
      if(!st || !st.id) return Promise.resolve(null);
      return reqDocUploadContentImage(file, st.id, true).then(function(img){
        return { url: API.url(img.url), name: img.name };
      }).catch(function(ex){
        toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
        return null;
      });
    },
    onDirty: function(){ rrdInlineMarkDirty(); }
    });
  });
}
/* ---- 阅读页空闲预热：先建一个只读 Univer 实例 ----
   双击进编辑时只是把它升为可写、当帧换装，不再出现「加载编辑器」；
   阅读正文、查找、评论、打印仍走 HTML，形态与行为都不变。 */
var rrdInlineWarm = null;
var rrdInlineWarmSeq = 0;
var rrdInlineWarmTimer = 0;
/* { idle: true|false, id }：分别对应 requestIdleCallback / setTimeout */
var rrdInlineWarmIdle = null;
/* 点击时预热还在构建：{ id, landing, opts, timer }，等它就绪直接换装 */
var rrdInlineWarmWait = null;
/* 「编辑」按钮被临时改文案前的原 innerHTML */
var rrdInlineWarmBtnLabel = null;

function rrdInlineWarmCancelIdle(){
  var h = rrdInlineWarmIdle;
  rrdInlineWarmIdle = null;
  if(!h) return;
  try{
    if(h.idle && typeof cancelIdleCallback === "function") cancelIdleCallback(h.id);
    else clearTimeout(h.id);
  }catch(e){ /* 忽略 */ }
}
function rrdInlineWarmCancel(){
  if(rrdInlineWarmTimer){ clearTimeout(rrdInlineWarmTimer); rrdInlineWarmTimer = 0; }
  rrdInlineWarmCancelIdle();
}
function rrdInlineWarmStop(){
  rrdInlineWarmCancel();
  rrdInlineWarmWaitRestore();
  var w = rrdInlineWarm;
  rrdInlineWarm = null;
  if(!w) return null;
  w.cancelled = true;
  if(w.view){ try{ w.view.dispose(); }catch(e){ /* 已销毁 */ } w.view = null; }
  if(w.mount && w.mount.parentNode) w.mount.parentNode.removeChild(w.mount);
  w.mount = null;
  return w;
}
/* 点击后等预热的可见反馈：按钮临时改「正在准备…」，完成或回退时还原 */
function rrdInlineWarmWaitLabel(busy){
  var b = document.querySelector("#reqDocReader [data-rrd-edit-inline]");
  if(!b) return;
  if(busy){
    if(rrdInlineWarmBtnLabel != null) return;
    rrdInlineWarmBtnLabel = b.innerHTML;
    b.innerHTML = "正在准备…";
    b.classList.add("is-preparing");
    b.setAttribute("aria-busy", "true");
  }else if(rrdInlineWarmBtnLabel != null){
    b.innerHTML = rrdInlineWarmBtnLabel;
    b.classList.remove("is-preparing");
    b.removeAttribute("aria-busy");
    rrdInlineWarmBtnLabel = null;
  }
}
function rrdInlineWarmWaitRestore(){
  var st = rrdInlineWarmWait;
  rrdInlineWarmWait = null;
  if(st && st.timer) clearTimeout(st.timer);
  rrdInlineWarmWaitLabel(false);
}
/* 预热正在构建时不取消重来：等它完成（最多 1.8 秒）直接换装；
   超时或构建失败再停掉预热，回退到原来的加载层路径 */
function rrdInlineWarmAwait(doc, landing, opts){
  var w = rrdInlineWarm;
  if(rrdInlineWarmWait || !w || w.id !== doc.id || !w.prep) return;
  var st = { id: doc.id, landing: landing || null, opts: opts || null, timer: 0 };
  rrdInlineWarmWait = st;
  rrdInlineWarmWaitLabel(true);
  toast("正在准备编辑器…");
  function finish(ok){
    if(rrdInlineWarmWait !== st) return;
    rrdInlineWarmWaitRestore();
    if(!ok) rrdInlineWarmStop();
    if(rrdInline) return;
    var d = rrdDocDetail;
    if(!d || d.id !== doc.id || splitDocId !== doc.id) return;
    rrdInlineEnter(st.landing, st.opts);
  }
  st.timer = setTimeout(function(){ st.timer = 0; finish(false); }, 1800);
  w.prep.then(function(view){
    if(rrdInlineWarmWait !== st) return;
    finish(!!view && rrdInlineWarm === w);
  }, function(){ finish(false); });
}
/* 文档列表/看板悬停：稍等片刻再后台预取编辑器 vendor 字节（只拉不执行），
   真的点开文档时组件已进本机缓存；命中缓存后 ensureVendor / 预热都不会再等下载 */
var rrdAssetPrefetchTimer = 0;
function rrdAssetPrefetchSoon(){
  if(rrdAssetPrefetchTimer) return;
  rrdAssetPrefetchTimer = setTimeout(function(){
    rrdAssetPrefetchTimer = 0;
    /* 新建文档以 Markdown 为主：悬停预取 Vditor 脚本，不再为 Markdown 用户下载 Univer 富文本字节 */
    var run = function(){
      docVditorDep().then(function(v){ return v.loadVditorLib(); }).catch(function(){});
    };
    if(typeof window.requestIdleCallback === "function"){
      window.requestIdleCallback(run, { timeout: 1500 });
    }else{
      run();
    }
  }, 200);
}
function rrdInlineDraftAlive(id){
  var d = rrdInlineReadDraft(id);
  return !!(d && d.content && Date.now() - (d.ts || 0) <= 7 * 86400000);
}
function rrdInlineWarmAllowed(doc){
  if(!doc || rrdInline || !rrdInlineCanEdit(doc)) return false;
  if(window.innerWidth <= 760) return false;
  try{ if(window.matchMedia && !window.matchMedia("(pointer: fine)").matches) return false; }catch(e){ /* 老浏览器忽略 */ }
  /* 有草稿时进入编辑会按草稿重建，预热用不上；超大文档不再多占一份画布内存 */
  if(rrdInlineDraftAlive(doc.id)) return false;
  if(String(doc.content || "").length > 2000000) return false;
  return true;
}
function rrdInlineWarmSchedule(doc){
  rrdInlineWarmStop();
  if(!rrdInlineWarmAllowed(doc)) return;
  var id = doc.id, seq = ++rrdInlineWarmSeq;
  function start(){
    rrdInlineWarmIdle = null;
    if(seq !== rrdInlineWarmSeq || !rrdInlineWarmAllowed(doc)) return;
    if(splitDocId !== id || !rrdDocDetail || rrdDocDetail.id !== id) return;
    if(rrdInlineWarm) return;
    rrdInlineWarmBuild(doc, seq);
  }
  /* 正文首帧一画完就排进空闲；空闲被占时最多等 1.2 秒就建，
     不留原来 800ms+3s 的长窗口——「打开就点」也能撞上预热 */
  rrdInlineWarmTimer = setTimeout(function(){
    rrdInlineWarmTimer = 0;
    if(typeof window.requestIdleCallback === "function"){
      rrdInlineWarmIdle = { idle: true, id: window.requestIdleCallback(start, { timeout: 1200 }) };
    }else{
      rrdInlineWarmIdle = { idle: false, id: setTimeout(start, 120) };
    }
  }, 0);
}
/* 意图预热：鼠标移到「编辑」或正文上时不再等空闲，立刻开始建只读实例。
   已建/在建时直接返回，重复触发无副作用。 */
function rrdInlineWarmKick(){
  var doc = rrdDocDetail;
  if(!doc || rrdInline || rrdInlineWarm) return;
  if(!splitDocId || splitDocId !== doc.id) return;
  if(!rrdInlineWarmAllowed(doc)) return;
  rrdInlineWarmCancel();
  rrdInlineWarmBuild(doc, ++rrdInlineWarmSeq);
}
function rrdInlineWarmBuild(doc, seq){
  var body = $("reqDocReaderBody");
  if(!body || seq !== rrdInlineWarmSeq || !rrdInlineWarmAllowed(doc)) return;
  /* 阅读正文不在屏（切到其它子页/隐藏）时不建，宽度为 0 的排版没有意义 */
  if(!(body.getBoundingClientRect().width > 0)) return;
  var format = docFormatOf(doc.format);
  var mount = document.createElement("div");
  mount.className = "rrd-inline-mount rrd-warm";
  mount.setAttribute("aria-hidden", "true");
  /* inert：预热画布不可聚焦，不能抢走阅读页的焦点与键盘 */
  mount.setAttribute("inert", "");
  rrdInlinePinMount(mount, body);
  body.appendChild(mount);
  var w = { id: doc.id, seq: seq, mount: mount, view: null, cancelled: false, prep: null };
  rrdInlineWarm = w;
  var isCancelled = function(){ return w.cancelled; };
  var prevFocus = document.activeElement;
  var prep;
  if(format === "markdown"){
    prep = docVditorDep().then(function(v){ return v.loadVditorLib(); }).then(function(){
      if(w.cancelled) return null;
      return rrdInlineOpenView(doc, null, "", mount, { isCancelled: isCancelled, vditor: true, readOnly: true });
    });
  }else if(format === "univer"){
    prep = rrdInlineOpenView(doc, parseSnapshot(doc.content), "", mount, { isCancelled: isCancelled });
  }else if(format === "markdown"){
    prep = loadMarkdownLib().then(function(){
      if(w.cancelled) return null;
      var html = "";
      try{ html = window.marked.parse(doc.content || "", { gfm: true, breaks: false }); }catch(e){ html = ""; }
      return rrdInlineOpenView(doc, null, reqDocHtmlPadImg(html || plainTextToHtml(doc.content || "")), mount, { isCancelled: isCancelled });
    });
  }else{
    prep = rrdInlineOpenView(doc, null, reqDocHtmlPadImg(doc.content || "<p></p>"), mount, { isCancelled: isCancelled });
  }
  /* prep 在「实例就绪 + 只读锁定」后 resolve 出 view：点击等待靠它判定能否直接换装 */
  w.prep = prep.then(function(view){
    if(!view || w.cancelled || rrdInlineWarm !== w){
      if(view) try{ view.dispose(); }catch(e){ /* 已销毁 */ }
      return null;
    }
    w.view = view;
    try{ if(typeof view.setReadOnly === "function") view.setReadOnly(true); }catch(e){ /* 忽略 */ }
    /* 装配过程可能把焦点带到画布：还给阅读页原来的焦点元素 */
    if(prevFocus && prevFocus !== document.body && typeof prevFocus.focus === "function"){
      try{ prevFocus.focus({ preventScroll: true }); }catch(e){ /* 忽略 */ }
    }
    return view;
  });
  w.prep.catch(function(){
    /* 有点击正在等它：交给等待方停预热并回退加载层，避免这里先清掉等待状态 */
    if(rrdInlineWarm === w && !rrdInlineWarmWait) rrdInlineWarmStop();
  });
}
/* 把离屏画布固定到「换装后」的屏幕位置：编辑器装配会聚焦画布，
   画布在原位时浏览器会把整页滚过去；固定后换装只是改回文档流，位置一像素不动 */
function rrdInlinePinMount(mount, body){
  if(!mount || !body) return;
  try{
    var root = $("view-requirements");
    var br = body.getBoundingClientRect();
    var rr = root && root.getBoundingClientRect();
    if(!rr || !(br.width > 0)) return;
    mount.style.position = "fixed";
    mount.style.left = Math.round(br.left) + "px";
    mount.style.top = Math.round(rr.top + (rrdStickyTopOffset() - 12)) + "px";
    mount.style.width = Math.round(br.width) + "px";
    mount.style.height = (rrdInlineEditHeight() || 638) + "px";
    mount.style.zIndex = "3";
  }catch(e){ /* 定位失败退回普通离屏 */ }
}
/* 把正文挂成可编辑画布：markdown / html 先转成 HTML 再交给编辑器生成快照。
   画布先挂在覆盖层里构建，阅读内容保持原样；组件就绪后整块替换，
   避免「正文 → 加载层 → 正文」的闪烁。quiet=true 时加载超过 320ms 才盖进度层
   （双击进编辑要保留阅读画面，慢链路仍给反馈）。
   prebuilt={mount,view}：沿用阅读页预热好的只读实例，省掉加载与装配。 */
function rrdInlineMountView(doc, draft, quiet, beforeShow, prebuilt){
  var body = $("reqDocReaderBody");
  if(!body) return Promise.resolve(null);
  var seq = ++rrdInlineSeq;
  /* prebuilt：阅读页预热好的只读实例（含容器），不再重新加载与装配 */
  var built = prebuilt && prebuilt.mount && prebuilt.view ? prebuilt : null;
  /* 恢复草稿会再挂一次：先收掉上一轮的加载监听与旧画布 */
  if(rrdInline && rrdInline.loadStop){ try{ rrdInline.loadStop(); }catch(e){ /* 忽略 */ } rrdInline.loadStop = null; }
  if(rrdInline && rrdInline.view){
    try{ rrdInline.view.dispose(); }catch(e){ /* 已销毁 */ }
    rrdInline.view = null;
  }
  var prev = body.querySelectorAll(".rrd-inline-mount, .rrd-inline-loading");
  for(var i = 0; i < prev.length; i++){
    if(built && prev[i] === built.mount) continue;
    if(prev[i].parentNode === body) body.removeChild(prev[i]);
  }
  var mount;
  if(built){
    mount = built.mount;
    /* 预热容器此前固定在屏幕某处：进编辑先钉到换装后的位置，swap 时再回文档流 */
    if(quiet && rrdInline) rrdInlinePinMount(mount, body);
  }else{
    mount = document.createElement("div");
    mount.className = "rrd-inline-mount";
    mount.setAttribute("aria-hidden", "true");
    /* 双击进入：画布先按「换装后」的屏幕位置固定在阅读正文上（不可见）。
       编辑器装配时会聚焦画布，若画布还在页面外的原位，浏览器会把整页滚到画布处；
       固定到换装后的位置后焦点不引起页面滚动，换装时也只是改回文档流，位置一像素不动 */
    if(quiet && rrdInline) rrdInlinePinMount(mount, body);
  }
  body.appendChild(mount);
  var loadingBox = document.createElement("div");
  loadingBox.className = "rrd-inline-loading";
  loadingBox.hidden = true;
  loadingBox.innerHTML = '<div class="rrd-load-title">正文编辑器加载中…</div>'
    + '<div class="rrd-load-sub" data-rrd-load-sub>首次打开需要下载编辑器组件，之后会走本机缓存</div>'
    + '<div class="rrd-load-bar"><i data-rrd-load-bar></i></div>'
    + '<button class="rrd-load-back" type="button" data-rrd-load-back hidden>先返回阅读</button>';
  if(!built) body.appendChild(loadingBox);
  var subEl = loadingBox.querySelector("[data-rrd-load-sub]");
  var barEl = loadingBox.querySelector("[data-rrd-load-bar]");
  var backEl = loadingBox.querySelector("[data-rrd-load-back]");
  var startedAt = Date.now();
  var slow = false;
  var lastProgress = null;
  function paint(){
    if(!loadingBox || !loadingBox.isConnected || !subEl) return;
    var sec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    var text;
    if(lastProgress && lastProgress.total){
      var pct = Math.max(0, Math.min(100, Math.round(lastProgress.done * 100 / lastProgress.total)));
      if(barEl) barEl.style.width = pct + "%";
      text = (lastProgress.phase || "正在加载编辑器") + " " + lastProgress.done + "/" + lastProgress.total + " · 已用 " + sec + " 秒";
    }else{
      text = "正在加载编辑器 · 已用 " + sec + " 秒";
    }
    subEl.textContent = slow ? text + "（网络较慢，可先返回阅读）" : text;
  }
  var showTimer = 0;
  var slowTimer = 0;
  var tickTimer = 0;
  var unsubProgress = null;
  var watchStopped = false;
  /* 预热实例已经画过：不出加载层、不订阅进度，只等一帧确认画布 */
  if(!built){
    if(quiet){
      /* 静默进入：快链路上根本不出现加载层，慢链路 320ms 后再给进度 */
      showTimer = setTimeout(function(){
        showTimer = 0;
        if(!loadingBox.isConnected || mount.classList.contains("is-ready")) return;
        loadingBox.hidden = false;
      }, 320);
    }else{
      loadingBox.hidden = false;
    }
    /* 慢链路兜底：超过 10 秒给出出口，不把用户锁在加载层里 */
    slowTimer = setTimeout(function(){
      slow = true;
      if(backEl) backEl.hidden = false;
      paint();
    }, 10000);
    tickTimer = setInterval(paint, 1000);
    docEditorDep().then(function(ed){
      if(watchStopped) return;
      unsubProgress = ed.onEditorLoadProgress(function(s){ lastProgress = s; paint(); });
    }).catch(function(){});
  }
  function stopLoadWatch(){
    watchStopped = true;
    if(tickTimer){ clearInterval(tickTimer); tickTimer = 0; }
    if(slowTimer){ clearTimeout(slowTimer); slowTimer = 0; }
    if(showTimer){ clearTimeout(showTimer); showTimer = 0; }
    if(unsubProgress){ try{ unsubProgress(); }catch(e){ /* 忽略 */ } unsubProgress = null; }
  }
  function clearMount(){
    if(mount.parentNode) mount.parentNode.removeChild(mount);
    if(loadingBox.parentNode) loadingBox.parentNode.removeChild(loadingBox);
  }
  if(rrdInline && !built) rrdInline.loadStop = stopLoadWatch;
  if(backEl && !built){
    backEl.addEventListener("click", function(){
      if(!rrdInline || rrdInline.id !== doc.id || seq !== rrdInlineSeq) return;
      rrdInlineExit();
    });
  }
  var format = docFormatOf(doc.format);
  var vditorInline = !!(rrdInline && rrdInline.format === "markdown");
  var prep;
  if(built){
    prep = Promise.resolve(built.view);
  }else if(vditorInline){
    prep = docVditorDep().then(function(v){ return v.loadVditorLib(); }).then(function(){
      return rrdInlineOpenView(doc, null, "", mount, draft ? { markdown: draft.content } : null);
    });
  }else if(draft){
    var draftSnap = parseSnapshot(draft.content);
    prep = draftSnap
      ? rrdInlineOpenView(doc, draftSnap, "", mount)
      : Promise.reject(new Error("本地草稿格式无法恢复"));
  }else if(format === "univer"){
    prep = rrdInlineOpenView(doc, parseSnapshot(doc.content), "", mount);
  }else{
    prep = rrdInlineOpenView(doc, null, reqDocHtmlPadImg(doc.content || "<p></p>"), mount);
  }
  return prep.then(function(view){
    stopLoadWatch();
    if(rrdInline && rrdInline.loadStop === stopLoadWatch) rrdInline.loadStop = null;
    if(!rrdInline || rrdInline.id !== doc.id || seq !== rrdInlineSeq){
      if(view) try{ view.dispose(); }catch(e){ /* 已销毁 */ }
      clearMount();
      /* 阅读内容一直在原位，退出时无需重渲染 */
      return null;
    }
    if(!view){ clearMount(); throw new Error("正文编辑器加载失败"); }
    /* 等画布真的画出来再替换：编辑器实例就绪时骨架先到、canvas 还要晚几帧，
       提前露出会是「阅读正文 → 空白画布」的第二段闪烁 */
    return new Promise(function(resolve){
      var frames = 0;
      function commit(){
        if(!rrdInline || rrdInline.id !== doc.id || seq !== rrdInlineSeq){
          try{ view.dispose(); }catch(e){ /* 已销毁 */ }
          clearMount();
          resolve(null);
          return;
        }
        /* Vditor 没有 canvas：等可编辑正文节点挂出来即视为就绪 */
        var waitSel = view.kind === "vditor" ? ".vditor-wysiwyg .vditor-reset" : "canvas";
        if(!mount.querySelector(waitSel)
            && !(view.kind !== "vditor" && mount.querySelector(".univer-render-canvas"))
            && frames++ < 60){
          requestAnimationFrame(commit);
          return;
        }
        /* 换装（标题/操作/吸顶高度 → 画布预滚到落点）与整块替换在同一帧里做完，
           阅读画面不会先塌一屏、再弹回正文顶部；落点要等画布排好再换装，所以 beforeShow 可返回 Promise */
        var swap = function(){
          /* 换装与整块替换在同一帧：阅读画面不会先塌一屏，画布首帧就是落点 */
          rrdInlineApplyChrome($("reqDocReader"), body, doc);
          /* 新阅读：旧只读实例与它的正文一起收掉，评论高亮重新标到编辑器 DOM 上 */
          disposeRrdVditorRead();
          rrdSyncInlineCommentDecorations(view);
          /* 预热容器摘掉「隐形 / 不可聚焦」，回到编辑画布的常规规则 */
          if(built){
            mount.classList.remove("rrd-warm");
            try{ mount.removeAttribute("inert"); }catch(e){ /* 忽略 */ }
          }
          /* 固定定位只服务于离屏排版；换装后回到 .rrd-editcanvas 的绝对定位，
             两者几何一致，画布不移动 */
          try{ mount.removeAttribute("style"); }catch(e){ /* 忽略 */ }
          /* 整块替换：只留画布，阅读内容与进度层一起收掉；body 的内滚位置归零，
             否则绝对定位的画布会跟着旧滚动偏移 */
          for(var n = body.childNodes.length - 1; n >= 0; n--){
            var ch = body.childNodes[n];
            if(ch !== mount) body.removeChild(ch);
          }
          try{ body.scrollTop = 0; }catch(e){ /* 忽略 */ }
          mount.classList.add("is-ready");
          mount.removeAttribute("aria-hidden");
          rrdInline.view = view;
          /* 编辑态不往画布注入 <mark>：Vditor 输入时会把高亮标签转成字面 ==…== 写进正文；
             评论状态仍由 rrdApplyHighlights 计算，定位走画布内文本查找 */
          rrdInlineBindInlineBubble();
          rrdInlineWatchFit(view);
          if(!draft) rrdInline.savedContent = rrdInlineContent();
          resolve(view);
        };
        var pending = null;
        if(typeof beforeShow === "function"){
          try{ pending = beforeShow(view); }catch(e){ pending = null; }
        }
        if(pending && typeof pending.then === "function"){
          pending.then(swap, function(){
            if(!rrdInline || rrdInline.id !== doc.id || seq !== rrdInlineSeq){
              try{ view.dispose(); }catch(e){ /* 已销毁 */ }
              clearMount();
              resolve(null);
              return;
            }
            swap();
          });
        }else{
          swap();
        }
      }
      commit();
    });
  }, function(ex){
    stopLoadWatch();
    if(rrdInline && rrdInline.loadStop === stopLoadWatch) rrdInline.loadStop = null;
    clearMount();
    throw ex;
  });
}
/* 正文列变宽/变窄（收起目录、关闭评论、窗口缩放）后主动重算 Univer 的 fit-to-width：
   只靠 Univer 自身的 resize 监听会漏掉纯布局变化，画布会停在旧宽度甚至只剩一条细缝 */
function rrdInlineWatchFit(view){
  var st = rrdInline;
  if(!st || !view) return;
  if(st.fitRO){ try{ st.fitRO.disconnect(); }catch(e){ /* 已断开 */ } st.fitRO = null; }
  var host = document.querySelector("#reqDocReaderBody .univer-doc-host");
  st.fitWidth = host ? Math.round(host.getBoundingClientRect().width) : 0;
  var refit = function(force){
    if(!rrdInline || rrdInline !== st || !rrdInline.view) return;
    var w = host ? Math.round(host.getBoundingClientRect().width) : 0;
    if(!force && Math.abs(w - st.fitWidth) < 2) return;
    st.fitWidth = w;
    try{ rrdInline.view.refit(); }catch(e){ /* 版本差异忽略 */ }
  };
  if(window.ResizeObserver && host){
    try{
      st.fitRO = new ResizeObserver(function(){ refit(false); });
      st.fitRO.observe(host);
    }catch(e){ st.fitRO = null; }
  }
  /* 进入编辑会切换布局，首帧宽度未必稳定：再补两次测量 */
  requestAnimationFrame(function(){ refit(true); });
  setTimeout(function(){ refit(true); }, 180);
}
/* 上次会话留了未提交草稿：问一次是否恢复；恢复后仍算未提交，需要用户点完成 */
function rrdInlineCheckDraft(doc){
  var draft = rrdInlineReadDraft(doc.id);
  if(!draft) return;
  if(!draft.content || Date.now() - (draft.ts || 0) > 7 * 86400000){
    rrdInlineClearDraft(doc.id); return;
  }
  if(draft.content === rrdInline.savedContent){ rrdInlineClearDraft(doc.id); return; }
  function askRecover(){
    /* 服务器在草稿之后被保存过：恢复会盖掉那一版，必须先讲清楚 */
    var serverTs = Math.max(Date.parse(doc.updatedAt) || 0, (rrdInline && rrdInline.savedAt) || 0);
    var serverNewer = serverTs > (draft.ts || 0);
    UI.showConfirm({
      title: serverNewer ? "服务器版本比草稿新" : "恢复未保存的草稿",
      msg: "检测到 " + rrdDraftAgoLabel(draft.ts) + "（" + fmtDraftClock(draft.ts) + "）在这篇文档里的未保存修改，是否恢复？（放弃则删除草稿）"
        + (serverNewer
            ? '<div class="draft-warn">服务器上的版本更新于 ' + esc(fmtTs(doc.updatedAt || (rrdInline && rrdInline.updatedAt))) + '，恢复草稿会覆盖它；覆盖前的版本仍可在「历史版本」里找回。</div>'
            : ""),
      okText: serverNewer ? "仍然恢复" : "恢复草稿",
      cancelText: "放弃"
    }).then(function(ok){
      if(!rrdInline || rrdInline.id !== doc.id) return;
      if(!ok){ rrdInlineClearDraft(doc.id); return; }
      if(rrdInline.live){ rrdLiveApplyDraft(doc, draft); return; }
      return rrdInlineMountView(doc, draft, false).then(function(view){
        if(!view || !rrdInline || rrdInline.id !== doc.id) return;
        var titleEl = rrdInline.titleInput;
        if(draft.title && titleEl){
          titleEl.value = draft.title;
          rrdInline.titleValue = draft.title;
        }
        rrdInline.dirty = true;
        rrdInline.restored = true;
        rrdInline.draftTs = draft.ts || Date.now();
        rrdInlineScrollToStart();
        rrdInlineRenderState();
        toast("已恢复本机草稿，确认内容无误后点「完成」保存", "fs");
      });
    });
  }
  /* 旧阅读编辑 Markdown 时草稿是 Univer 快照；现在 markdown 文档用 Vditor 恢复，
     快照 JSON 不能直接当 Markdown 灌入，先转成 Markdown 再询问 */
  var draftSnap = rrdInline.format === "markdown" ? parseSnapshot(draft.content) : null;
  if(!draftSnap){ askRecover(); return; }
  /* Markdown 文档已不再读时升级，Univer 组件可能没加载：快照转 HTML 前先补齐 */
  Promise.all([docEditorDep().then(function(ed){ return ed.ensureVendor(); }), loadDocUniverIO()]).then(function(){
    return htmlToMarkdown(snapshotToHtml(draftSnap));
  }).then(function(md){
    md = String(md || "");
    /* 导出转换会把站内相对地址补成绝对地址：草稿要写回库，剥掉本站 origin 与应用前缀 */
    var appPrefix = (location.origin || "") + (API.base || "");
    if(appPrefix) md = md.split(appPrefix).join("");
    if(!md.trim()) throw new Error("empty");
    draft.content = md;
    askRecover();
  }).catch(function(){
    rrdInlineDraftWarn("检测到旧版草稿，无法转换为 Markdown，已放弃恢复");
    rrdInlineClearDraft(doc.id);
  });
}
function countInlineImagesIn(s){
  var m = s ? String(s).match(/data:image\//g) : null;
  return m ? m.length : 0;
}
/* override：放弃修改时用「打开编辑时」的标题/正文/格式回写服务器。
   覆盖保存不读画布当前内容，且允许正文为空（空文档也能恢复） */
function rrdInlineSave(isAuto, isFinal, override){
  var st = rrdInline;
  /* restoring 只拦常规保存：放弃回滚本身就是一次 override 保存 */
  if(!st || !st.view || st.saving || st.conflict || (st.restoring && !override)) return Promise.resolve(null);
  var doc = st.doc;
  var title = String((override ? override.title : st.titleValue) || "").trim();
  if(!title){
    if(isAuto){ st.needTitle = true; rrdInlineRenderState(); }
    else toast("文档标题不能为空，请填写后再完成", "warn");
    return Promise.resolve(null);
  }
  st.needTitle = false;
  var content = override ? String(override.content == null ? "" : override.content) : rrdInlineContent();
  if(!content && !override){ if(!isAuto) toast("正文还没准备好，请稍候再试", "warn"); return Promise.resolve(null); }
  /* 自动保存无变化直接跳过；「完成」即使内容已自动保存过也要再发一次，
     让服务端按 final=true 把老文档残留的内联图片抽成附件存储 */
  if(isAuto && content === st.savedContent && title === (st.savedTitle || doc.title || "")){
    st.dirty = false;
    st.autoError = false;
    if(st.saveTimer) clearTimeout(st.saveTimer);
    if(st.draftTimer) clearTimeout(st.draftTimer);
    rrdInlineRenderState();
    return Promise.resolve(doc);
  }
  if(!isAuto && !isFinal && content === st.savedContent && title === (st.savedTitle || doc.title || "")){
    st.dirty = false;
    st.draftTs = 0;
    if(st.draftTimer) clearTimeout(st.draftTimer);
    rrdInlineClearDraft(st.id);
    rrdInlineRenderState();
    return Promise.resolve(doc);
  }
  var payload = {
    reqId: doc.reqId || null,
    title: title,
    content: content,
    status: doc.status || "draft",
    format: override ? (override.format || st.format || "univer") : (st.format || "univer"),
    docType: doc.docType || "other",
    parentId: doc.parentId || null,
    categoryId: doc.categoryId || "",
    updatedAt: st.updatedAt || doc.updatedAt || null,
    /* 首次保存留历史与动态；之后的自动保存不再逐条刷历史。
       放弃回滚（override）是恢复基线，也不该再生成一条历史/动态。 */
    autosave: (!!isAuto || !!override) && !!st.savedOnce,
    /* 只有「完成」才算确认保存：服务端仅在 final=true 时把内联 base64 图片转成附件存储 */
    final: !!isFinal
  };
  var inlineBefore = isFinal ? countInlineImagesIn(content) : 0;
  st.saving = true;
  rrdInlineRenderState();
  st.savePromise = API.put("/api/req-docs/" + encodeURIComponent(st.id), payload).then(function(saved){
    if(!rrdInline || rrdInline !== st) return saved;
    st.saving = false;
    st.savedOnce = true;
    st.restored = false;
    st.autoError = false;
    st.autoErrorToast = false;
    st.autoRetryDelay = 0;
    st.savedContent = content;
    /* 首次「完成」转换成功时给一次轻提示：服务端返回的正文里内联图变少了 */
    if(isFinal && inlineBefore > 0 && saved && typeof saved.content === "string"){
      st.convertedImages = Math.max(0, inlineBefore - countInlineImagesIn(saved.content));
    }
    st.savedTitle = (saved && saved.title) || title;
    st.updatedAt = (saved && saved.updatedAt) || st.updatedAt;
    st.savedAt = Date.parse(st.updatedAt) || Date.now();
    doc.updatedAt = st.updatedAt;
    if(saved){
      doc.title = saved.title || doc.title;
      doc.content = content;
      doc.format = override ? (override.format || doc.format || "univer") : (st.format || "univer");
      doc.updatedAt = st.updatedAt;
    }
    if(override){
      /* 基线已回写：标题输入框同步回基线，脏标记与草稿一并清掉，避免随后自动保存又写回用户内容 */
      st.titleValue = title;
      st.dirty = false;
      st.draftTs = 0;
      if(st.draftTimer) clearTimeout(st.draftTimer);
      rrdInlineClearDraft(st.id);
      if(st.titleInput) st.titleInput.value = title;
    }else if(rrdInlineContent() !== content || String(st.titleValue || "").trim() !== title){
      /* 请求期间又改了：不能把 dirty 清掉，接着排下一轮自动保存 */
      st.dirty = true;
      rrdInlineScheduleAuto(800);
    }else{
      st.dirty = false;
      st.draftTs = 0;
      if(st.draftTimer) clearTimeout(st.draftTimer);
      rrdInlineClearDraft(st.id);
    }
    rrdInlineRenderState();
    syncRrdDocTitle();
    return saved;
  }).catch(function(ex){
    if(!rrdInline || rrdInline !== st) return null;
    st.saving = false;
    /* 提交失败也要保住这次修改：先确保本机草稿已落 */
    rrdInlineWriteDraft();
    if(ex && ex.code === 409){
      st.conflict = true;
      clearTimeout(st.autoTimer);
      rrdInlineRenderState();
      toast(st.live
        ? "保存冲突：文档已被他人修改。可点正文上方的保存状态加载最新内容，本机草稿仍会保留"
        : "保存冲突：文档已被他人修改。可点「完成」选择加载最新内容，本机草稿仍会保留", "bad");
    }else if(isAuto){
      st.autoError = true;
      rrdInlineRenderState();
      if(!st.autoErrorToast){
        st.autoErrorToast = true;
        toast(st.live ? "自动保存失败，将自动重试" : "自动保存失败，将自动重试；可点「完成」立即保存", "warn");
      }
    }else{
      rrdInlineRenderState();
      toast((ex && ex.message) || "保存失败", "bad");
    }
    return null;
  }).then(function(saved){
    if(rrdInline === st && !st.saving) st.savePromise = null;
    return saved || null;
  });
  return st.savePromise;
}
/* 编辑态换装：标题行、操作行、大纲、评论栏保持原位，只把正文块换成画布。
   双击进入时画布先在覆盖层里离屏构建，就绪后一帧内换装（见 rrdInlineEnter），
   阅读画面在加载期间原样不动，不会先塌成一屏再弹回来 */
function rrdInlineApplyChrome(box, body, doc){
  if(!box || !body || !rrdInline) return;
  var splitBox = $("reqDocSplit");
  box.classList.add("is-editing");
  if(splitBox) splitBox.classList.add("is-editing");
  /* 整页滚动：不再锁一屏。按「阅读区视口 − 页签条 − 底部留白」定编辑体高度，
     页面滚动只负责把标题 / meta 收起，画布吸在页签条下方；格式走选区浮条，顶部不再常驻工具条 */
  rrdInlineSyncHeight();
  /* 标题就地输入 */
  var titleText = box.querySelector(".rrd-title-text");
  if(titleText && !rrdInline.titleInput){
    var input = document.createElement("input");
    input.className = "rrd-inline-title";
    input.type = "text";
    input.maxLength = 100;
    input.value = doc.title || "";
    input.setAttribute("aria-label", "文档标题");
    input.addEventListener("input", function(){
      if(!rrdInline) return;
      rrdInline.titleValue = input.value;
      rrdInlineMarkDirty();
    });
    input.addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); rrdInlineFocusBody(); }
    });
    titleText.replaceWith(input);
    rrdInline.titleInput = input;
  }
  /* 「编辑中 / 放弃 / 完成」与「编辑」入口同挂页签条右侧：整页滚动后标题会随页面滚出，
     操作不能跟着滚走；窄屏工具条空间不足，仍回标题行 */
  var rrdBarEl = $("rrdBar");
  var slot = (rrdBarEl && !rrdBarEl.hidden && window.innerWidth > 760)
    ? rrdBarEl
    : box.querySelector(".rrd-title-row .rrd-cta-slot");
  var cta = document.querySelector("#rrdBar .rrd-edit-cta, #reqDocReader .rrd-edit-cta");
  if(cta) cta.style.display = "none";
  /* 编辑中就不要再给「发布」：待保存的修改与线上版本对不上，发布由「完成 / 关闭时发布」收口 */
  var pubBtn = document.querySelector("#rrdBar [data-rrd-publish], #reqDocReader [data-rrd-publish]");
  if(pubBtn) pubBtn.style.display = "none";
  if(slot && !slot.querySelector(".rrd-inline-actions")){
    var bar = document.createElement("span");
    bar.className = "rrd-inline-actions";
    bar.innerHTML = '<span class="rrd-inline-state" id="rrdInlineState" role="status" aria-live="polite">编辑中</span>' +
      '<button class="btn sm ghost" type="button" data-rrd-inline="discard">放弃</button>' +
      '<button class="btn sm primary" type="button" data-rrd-inline="done">' + icon("check", 13) + ' 完成</button>';
    slot.appendChild(bar);
  }
  /* 正文内查找在编辑态没有意义；大纲与评论栏保留 */
  var find = $("rrdFindBar"); if(find) find.hidden = true;
  var vditing = !!(rrdInline && rrdInline.format === "markdown");
  body.classList.toggle("rrd-editcanvas", !vditing);
  body.classList.toggle("rrd-vditor-edit", vditing);
  body.classList.remove("rrd-inline-prep");
  rrdInlineRenderState();
}
/* 双击进编辑时画布在阅读画面上方构建：阅读正文保持可读，页面高度与滚动都不动 */
function rrdInlineEnter(landing, opts){
  if(rrdInline) return;
  /* 阅读态替换正在落库：此时进编辑会拿到替换前的正文，等这次保存结束再进 */
  if(rrdFindSaving){ toast("正在保存替换结果，请稍后再进入编辑", "warn"); return; }
  var doc = rrdDocDetail;
  if(!doc || !splitDocId || splitDocId !== doc.id) return;
  if(!rrdInlineCanEdit(doc)){
    if(!canEditDocBody(doc)) toast(docEditDeniedMsg(doc), "warn");
    else if(roleReadOnly()) toast("你对该项目只有查看权限", "warn");
    return;
  }
  var box = $("reqDocReader"), body = $("reqDocReaderBody");
  if(!box || !body) return;
  /* 已经在等预热：重复点击只更新落点，不重开一轮 */
  if(rrdInlineWarmWait){
    if(rrdInlineWarmWait.id === doc.id){
      if(landing) rrdInlineWarmWait.landing = landing;
      if(opts) rrdInlineWarmWait.opts = opts;
      return;
    }
    rrdInlineWarmWaitRestore();
  }
  /* 预热还在构建：不取消重来，等它就绪直接换装（最多 1.8 秒），超时再回退加载层 */
  if(rrdInlineWarm && rrdInlineWarm.id === doc.id && !rrdInlineWarm.view && !rrdInlineWarm.cancelled && rrdInlineWarm.prep){
    rrdInlineWarmAwait(doc, landing, opts);
    return;
  }
  /* 空文档没有正文可滚：进入编辑保持标题行可见，不做「滚到正文首段/滚到底」 */
  var emptyDoc = !!(opts && opts.empty) || box.classList.contains("is-empty-doc");
  closeRrdPermPop();
  closeRrdMore();
  closeRrdAiMenu();
  hideRrdSelBubble();
  closeRrdCodeModal();
  rrdInline = {
    id: doc.id, doc: doc, view: null,
    /* Markdown 文档在哪个阅读页签下编辑都用 Vditor 并原样存回 markdown；
       否则旧阅读的 Univer 编辑会把 markdown 静默改写成快照，新阅读随即回退 */
    format: doc.format === "markdown" ? "markdown" : "univer",
    titleValue: doc.title || "", savedTitle: doc.title || "",
    savedContent: "", updatedAt: doc.updatedAt || "",
    /* 放弃修改要能回到「打开编辑时」的服务器版本：saved* 会被自动保存覆盖，
       基线单独记一份，整个会话不变 */
    baselineTitle: doc.title || "",
    baselineContent: doc.content == null ? "" : String(doc.content),
    baselineFormat: doc.format || "html",
    /* 本次编辑会话内还没有保存过：先显示「编辑中」，保存成功后再显示「已自动保存 · 时间」 */
    savedAt: 0,
    dirty: false, saving: false, savedOnce: false, conflict: false, draftTs: 0,
    draftTimer: null, savePromise: null,
    autoTimer: null, hardTimer: null, autoRetryTimer: null, autoRetryDelay: 0,
    autoError: false, autoErrorToast: false, offline: false, needTitle: false,
    /* 放弃流程：discardBusy=确认框打开/等待在途保存，restoring=正在回写基线；
       restored=刚恢复本机草稿，等用户确认后再保存，不自动覆盖服务器 */
    discardBusy: false, restoring: false, restored: false,
    titleInput: null
  };
  docLeaseEnsure(doc.id, doc);
  bindReqDocNetWatch();
  /* 阅读页空闲预热好的实例：直接交给编辑会话，双击后不再加载编辑器，只升权限并换装 */
  var warm = (rrdInlineWarm && rrdInlineWarm.id === doc.id && rrdInlineWarm.view) ? rrdInlineWarm : null;
  if(warm){
    rrdInlineWarmCancel();
    rrdInlineWarm = null;
    warm.cancelled = true;
    try{ warm.mount.removeAttribute("inert"); }catch(e){ /* 忽略 */ }
    try{ if(typeof warm.view.setReadOnly === "function") warm.view.setReadOnly(false); }catch(e){ /* 忽略 */ }
  }else{
    /* 预热还在路上或不可用：沿用原加载路径，同时停掉预热别抢带宽 */
    rrdInlineWarmStop();
  }
  if(landing){
    /* 阅读画面原样保留，画布离屏构建；换装、滚动与整块替换在同一帧完成 */
    body.classList.add("rrd-inline-prep");
  }else{
    rrdInlineApplyChrome(box, body, doc);
  }
  var viewBox = $("view-requirements");
  if(viewBox){
    rrdInline.onScroll = function(){ rrdInlineSyncStuck(); };
    viewBox.addEventListener("scroll", rrdInline.onScroll, { passive: true });
  }
  rrdInline.onResize = function(){
    if(!rrdInline) return;
    rrdInlineSyncHeight();
    rrdInlineSyncStuck();
    try{ if(rrdInline.view) rrdInline.view.refit(); }catch(e){ /* 版本差异忽略 */ }
  };
  window.addEventListener("resize", rrdInline.onResize);
  /* 双击进编辑保留阅读滚动位置，由落点把画布滚回原段落；
     点「编辑」按钮进入仍先滚到正文，把页头收进滚动区（要改标题向上滚即可）；空文档不滚 */
  if(!landing && !emptyDoc) rrdInlineScrollBody();
  /* 顶部提示条关闭等纯布局变化不会触发 window.resize，直接观察阅读区尺寸 */
  if(window.ResizeObserver && viewBox){
    try{
      rrdInline.sizeRO = new ResizeObserver(function(){ if(rrdInline && rrdInline.onResize) rrdInline.onResize(); });
      rrdInline.sizeRO.observe(viewBox);
    }catch(e){ rrdInline.sizeRO = null; }
  }
  var beforeShow = null;
  if(landing){
    /* 画布按换装后的高度离屏排版，换装时高度不再跳变，落点换算也能直接用换装后的画布顶 */
    rrdInlineSetHeightVar();
    beforeShow = function(view){
      /* 加载期间用户可能滚动了页面：按换装这一刻的实际屏幕位置取落点 */
      var screenY = rrdInlineAnchorScreenY(body, landing);
      if(typeof screenY === "number") landing.viewTop = screenY;
      if(!view) return null;
      if(typeof screenY !== "number" || window.innerWidth <= 760) return null;
      var rg = null;
      try{ rg = view.locateText(landing.text); }catch(e){ rg = null; }
      if(!rg || typeof rg.start !== "number") return null;
      /* 画布已固定在换装后的屏幕位置：换装前把视口滚到落点，整块替换时首帧就是原位置。
         预热实例排版已经稳定，滚到位就立即换装，不再白等几百毫秒 */
      if(typeof view.landAt === "function") return view.landAt(rg.start, screenY, undefined, warm ? { quick: true } : null);
      try{ view.scrollToIndexAt(rg.start, screenY); }catch(e){ /* 落点失败由 rrdInlineLandAt 重试 */ }
      return null;
    };
  }
  rrdInlineMountView(doc, null, !!landing, beforeShow, warm ? { mount: warm.mount, view: warm.view } : null).then(function(){
    if(!rrdInline) return;
    rrdInlineSyncHeight();
    if(!landing && !emptyDoc) rrdInlineScrollBody();
    rrdInlineFocusBody();
    if(landing) rrdInlineLandAt(landing);
    else if(!emptyDoc) rrdInlineScrollToStart();
    rrdInlineCheckDraft(doc);
    /* 评论栏可能还收着：编辑态也要先拿到评论，评论条才知道本文有几条 */
    loadRrdComments();
  }).catch(function(ex){
    /* 用户在加载层点了「先返回阅读」：已经退出编辑，不再弹失败提示 */
    if(ex && ex.cancelled) return;
    if(!rrdInline) return;
    toast((ex && ex.message) || "正文编辑器加载失败", "bad");
    rrdInlineExit();
  });
}
/* 编辑体高度（整页滚动）：取阅读区视口 − 页签条 − 底部留白，写进 --rrd-edit-h。
   页面本身保留滚动条，标题 / meta 正常滚出，画布吸在页签条下方；
   窄屏仍走原有 calc 高度 */
function rrdInlineEditHeight(){
  var view = $("view-requirements");
  if(!view || window.innerWidth <= 760) return 0;
  var vh = view.clientHeight;
  if(!(vh > 0)) return 0;
  var pad = parseFloat(getComputedStyle(view).paddingBottom) || 0;
  var h = Math.round(vh - rrdStickyTopOffset() - pad);
  return h > 0 ? Math.max(320, h) : 0;
}
/* 变量挂在分隔容器上：正文卡、左侧目录与离屏画布消费同一个高度 */
function rrdInlineSetHeightVar(){
  var h = rrdInlineEditHeight();
  if(!h) return false;
  var target = $("reqDocSplit") || $("reqDocReader");
  if(!target) return false;
  target.style.setProperty("--rrd-edit-h", h + "px");
  return true;
}
function rrdInlineSyncHeight(){
  var box = $("reqDocReader");
  if(!box || !box.classList.contains("is-editing")) return;
  rrdInlineSetHeightVar();
}
/* 进入编辑先滚到底：正文顶到页签条下方，把页头收进滚动区（要改标题向上滚即可）。
   窄屏编辑体本身就是整页高度，滚到底会把画布滚出视口、只剩页脚空白：改为把正文顶对齐到页签条下方 */
function rrdInlineScrollBody(){
  var view = $("view-requirements");
  if(!view) return;
  var vd = !!(rrdInline && rrdInline.format === "markdown");
  requestAnimationFrame(function(){
    if(!rrdInline) return;
    if(vd || window.innerWidth <= 760){
      var body = $("reqDocReaderBody");
      if(body){
        var top = view.scrollTop + body.getBoundingClientRect().top
          - view.getBoundingClientRect().top - (rrdStickyTopOffset() + 8);
        try{ view.scrollTop = Math.max(0, top); }catch(e){ /* 忽略 */ }
      }
      rrdInlineSyncStuck();
      return;
    }
    try{ view.scrollTop = view.scrollHeight; }catch(e){ /* 忽略 */ }
    rrdInlineSyncStuck();
  });
}
/* 点「编辑」进入时，Univer 纸面顶部有一段空白页边（大纲入口就浮在这条带里，站内大纲在左栏）：
   画布就绪后滚到正文首段，正文直接贴在页头下方。首帧几何未就绪时短暂重试，用户一动手就停 */
function rrdInlineScrollToStart(){
  var st = rrdInline;
  if(!st || !st.view || typeof st.view.scrollToStart !== "function") return;
  var body = $("reqDocReaderBody");
  var attempt = 0, cancelled = false;
  var stop = function(){
    cancelled = true;
    if(body){
      body.removeEventListener("keydown", stop, true);
      body.removeEventListener("pointerdown", stop, true);
      body.removeEventListener("wheel", stop, true);
    }
  };
  if(body){
    body.addEventListener("keydown", stop, true);
    body.addEventListener("pointerdown", stop, true);
    body.addEventListener("wheel", stop, true);
  }
  var run = function(){
    if(cancelled || !rrdInline || rrdInline !== st || !st.view) return;
    var ok = false;
    try{ ok = st.view.scrollToStart() !== false; }catch(e){ ok = false; }
    if(!ok && ++attempt < 12) setTimeout(run, 120);
    else stop();
  };
  requestAnimationFrame(run);
  setTimeout(run, 500);
}
/* 换装这一刻，被双击的那一块在屏幕上的位置：加载期间用户滚动过页面也能跟上。
   找不到块就退回双击时记下的屏幕位置 */
function rrdInlineAnchorScreenY(body, landing){
  if(!body || !landing) return null;
  try{
    if(landing.blockText){
      var list = body.querySelectorAll("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th");
      for(var i = 0; i < list.length; i++){
        var t = (list[i].textContent || "").replace(/\s+/g, " ").trim();
        if(t === landing.blockText || (landing.blockText.length >= 2000 && t.slice(0, 2000) === landing.blockText)){
          return list[i].getBoundingClientRect().top;
        }
      }
    }
  }catch(e){ /* 结构变动时退回旧值 */ }
  return typeof landing.viewTop === "number" ? landing.viewTop : null;
}
/* 双击正文进入编辑的落点：优先定位被双击的段落文字，找不到再退到最近标题。
   只折叠成光标、不整段选中，避免一进入编辑就误替换整行文字。
   段落几何要等首帧排版后才可用，滚动失败时短暂重试，直到画布真的滚到位 */
function rrdInlineLandAt(landing){
  var st = rrdInline;
  if(!st || !st.view || !landing) return;
  var tries = [];
  if(landing.text) tries.push(landing.text);
  if(landing.anchor){
    for(var i = 0; i < rrdTocItems.length; i++){
      if(rrdTocItems[i].anchor === landing.anchor && rrdTocItems[i].text) tries.push(rrdTocItems[i].text);
    }
  }
  for(var k = 0; k < tries.length; k++){
    var rg = null;
    try{ rg = st.view.locateText(tries[k]); }catch(e){ rg = null; }
    if(!rg || typeof rg.start !== "number") continue;
    var start = rg.start, attempt = 0, cancelled = false;
    var bodyEl = $("reqDocReaderBody");
    var stop = function(){
      cancelled = true;
      if(bodyEl){
        bodyEl.removeEventListener("keydown", stop, true);
        bodyEl.removeEventListener("pointerdown", stop, true);
      }
    };
    if(bodyEl){
      bodyEl.addEventListener("keydown", stop, true);
      bodyEl.addEventListener("pointerdown", stop, true);
    }
    var land = function(){
      if(cancelled || !rrdInline || rrdInline !== st || !st.view) return;
      var ok = false;
      try{
        /* 保持原阅读位置：段落停在双击那一块换装时的屏幕高度，而不是画布顶部。
           landAt 同时把光标折叠到该段开头；只滚不落点会让光标停在上一个块末尾 */
        ok = (typeof st.view.landAt === "function"
          ? st.view.landAt(start, landing.viewTop)
          : (typeof st.view.scrollToIndexAt === "function"
              ? st.view.scrollToIndexAt(start, landing.viewTop)
              : st.view.scrollToIndex(start))) !== false;
      }catch(e){ ok = false; }
      /* 画布首帧还没建好视口时会静默失败：边等排版边重试，用户一动手就停 */
      if(!ok && ++attempt < 12) setTimeout(land, 120);
      else stop();
    };
    requestAnimationFrame(land);
    setTimeout(land, 500);
    setTimeout(land, 1100);
    if(landing.anchor) markRrdTocActive(landing.anchor);
    return;
  }
}
/* 双击落点只取正文块级文字；图片、链接、评论高亮、代码块工具与空态提示保留原有行为 */
function rrdDblEditBlocked(t){
  if(!t || !t.closest) return true;
  return !!t.closest("a,img,mark.rrd-hl,button,input,textarea,select,label,canvas,[contenteditable='true']"
    + ",.rrd-anchor,.code-head,.code-tools,.code-btn,.code-lang,.rrd-empty");
}
function rrdDblEditLanding(body, node){
  var block = node.closest ? node.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th") : null;
  var text = block ? (block.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300) : "";
  /* 顺序扫标题：node 落在某个标题里就取它，否则取文档顺序里最近的前一个标题 */
  var anchor = "";
  var heads = body.querySelectorAll("[data-rtoc]");
  for(var i = 0; i < heads.length; i++){
    var h = heads[i];
    if(h === node || h.contains(node)){ anchor = h.getAttribute("data-rtoc") || anchor; break; }
    if(h.compareDocumentPosition(node) & 4) anchor = h.getAttribute("data-rtoc") || anchor;
    else break;
  }
  /* 记下这一块在屏幕与正文里的位置：进入编辑后按原视口高度内滚，加载期画面不跳 */
  var landing = { text: text, anchor: anchor };
  try{
    var nr = (block || node).getBoundingClientRect();
    var br = body.getBoundingClientRect();
    landing.viewTop = Math.round(nr.top);
    landing.offsetTop = Math.round(nr.top - br.top + body.scrollTop);
    /* 全文用于布局切换后重新找到这一块（landing.text 截了 300 字给定位用） */
    landing.blockText = block ? (block.textContent || "").replace(/\s+/g, " ").trim().slice(0, 2000) : "";
  }catch(e){ /* 忽略 */ }
  return landing;
}
/* 画布吸住后给一条上缘阴影，提示下面这块才是正文编辑区 */
function rrdInlineSyncStuck(){
  var body = $("reqDocReaderBody"), view = $("view-requirements");
  if(!body || !view) return;
  body.classList.toggle("is-stuck", !!rrdInline && view.scrollTop > 2);
}
function rrdInlineExit(reload, keepLease){
  var st = rrdInline;
  if(!st) return;
  rrdInline = null;
  if(!keepLease && docLeaseState.docId === st.id) docLeaseStop(true);
  /* live 的正文实例同时被 rrdVditorRead 引用：先断开，避免下面 dispose 之后再被二次销毁 */
  if(rrdVditorRead && (!st.view || rrdVditorRead.view === st.view)) rrdVditorRead = null;
  if(st.loadStop){ try{ st.loadStop(); }catch(e){ /* 已收尾 */ } st.loadStop = null; }
  reqDocSelHide();
  reqDocSelAiClose();
  reqDocRailHide();
  reqDocVdBlockChromeHide();
  closeReqDocSlash();
  rrdVdToolPopClose();
  rrdInlineSeq++;
  if(st.draftTimer) clearTimeout(st.draftTimer);
  if(st.autoTimer) clearTimeout(st.autoTimer);
  if(st.hardTimer) clearTimeout(st.hardTimer);
  if(st.autoRetryTimer) clearTimeout(st.autoRetryTimer);
  if(st.commentHlTimer) clearTimeout(st.commentHlTimer);
  if(st.findTimer) clearTimeout(st.findTimer);
  rrdClearInlineCommentHighlights();
  rrdClearFindHighlights();
  if(st.fitRO){ try{ st.fitRO.disconnect(); }catch(e){ /* 已断开 */ } st.fitRO = null; }
  if(st.sizeRO){ try{ st.sizeRO.disconnect(); }catch(e){ /* 已断开 */ } st.sizeRO = null; }
  if(st.onResize){ window.removeEventListener("resize", st.onResize); st.onResize = null; }
  if(st.onScroll){
    var viewBox = $("view-requirements");
    if(viewBox) viewBox.removeEventListener("scroll", st.onScroll);
    st.onScroll = null;
  }
  if(st.view){ try{ st.view.dispose(); }catch(e){ /* 已销毁 */ } }
  if(st.bodyMouseUp && st.body){ st.body.removeEventListener("mouseup", st.bodyMouseUp); }
  /* 建议卡的写回目标是刚销毁的编辑器：退出时一并收掉 */
  if(rdaCard && !rdaCard.hidden){ if(rdaBusy) rdaCancel(); else rdaHideCard(); }
  var box = $("reqDocReader");
  var bodyEl = $("reqDocReaderBody");
  /* 加载中点「先返回阅读」也会走到这里：离屏构建标记要一并摘掉 */
  if(bodyEl) bodyEl.classList.remove("is-stuck", "rrd-inline-prep", "rrd-vditor-edit", "rrd-live");
  if(box){
    box.classList.remove("is-editing");
    box.style.removeProperty("--rrd-edit-h");
    var splitBox = $("reqDocSplit");
    if(splitBox){ splitBox.classList.remove("is-editing"); splitBox.style.removeProperty("--rrd-edit-h"); }
    /* 操作可能挂在页签条上（整页滚动），退出时两处都清 */
    var ibar = document.querySelector("#rrdBar .rrd-inline-actions") || box.querySelector(".rrd-inline-actions");
    if(ibar) ibar.parentNode.removeChild(ibar);
    var cta = document.querySelector("#rrdBar .rrd-edit-cta, #reqDocReader .rrd-edit-cta");
    if(cta) cta.style.display = "";
    var pbtn = document.querySelector("#rrdBar [data-rrd-publish], #reqDocReader [data-rrd-publish]");
    if(pbtn) pbtn.style.display = "";
  }
  if(reload !== false && splitDocId) loadReqDocSplitDoc(st.id);
}
function rrdInlineFinish(){
  var st = rrdInline;
  if(!st) return;
  if(st.conflict){
    UI.showConfirm({
      title: "文档已更新",
      msg: st.live
        ? "服务器上已有他人保存的新版本。加载最新内容会放弃你本机这次未提交的修改（草稿也会删除）；暂不加载则保留本机内容，可先复制需要的片段，再点状态加载最新版本。"
        : "服务器上已有他人保存的新版本。加载最新内容会放弃你本机这次未提交的修改（草稿也会删除）；继续编辑则保留本机草稿，可稍后再点完成重试。",
      okText: "加载最新内容",
      cancelText: st.live ? "暂不加载" : "继续编辑"
    }).then(function(ok){
      if(!ok || rrdInline !== st) return;
      rrdInlineClearDraft(st.id);
      rrdInlineExit();
    });
    return;
  }
  clearTimeout(st.autoTimer);
  /* 自动保存还在路上：等它落地再走「完成」，避免这次点击被 saving 直接吞掉 */
  if(st.saving && st.savePromise){
    st.savePromise.then(function(){ if(rrdInline === st) rrdInlineFinish(); });
    return;
  }
  /* 自动保存过的文档即使当前无脏标记，也要走一次「完成保存」触发行内图片转存 */
  if(!st.dirty && !st.savedOnce){ rrdInlineExit(); return; }
  rrdInlineSave(false, true).then(function(saved){
    if(rrdInline !== st) return;
    if(saved){
      var converted = st.convertedImages || 0;
      st.convertedImages = 0;
      rrdInlineExit();
      toast(converted > 0 ? ("已保存，并把 " + converted + " 张内联图片转为附件存储") : "文档已保存", "fs");
    }
    else if(st.conflict) rrdInlineFinish();
  });
}
/* 放弃：没保存过 → 丢弃本机改动直接退出；已自动保存 → 把「打开编辑时」的标题/正文回写服务器。
   先停掉自动保存与重试并等待在途请求，确认框停留期间不会又落一版 */
function rrdInlineDiscard(){
  var st = rrdInline;
  if(!st || st.discardBusy) return;
  clearTimeout(st.autoTimer);
  st.autoTimer = null;
  clearTimeout(st.hardTimer);
  st.hardTimer = null;
  clearTimeout(st.autoRetryTimer);
  st.autoRetryTimer = null;
  if(st.saving && st.savePromise){
    st.discardBusy = true;
    st.savePromise.then(function(){
      if(rrdInline !== st) return;
      st.discardBusy = false;
      rrdInlineDiscard();
    });
    return;
  }
  st.discardBusy = true;
  var savedTime = st.savedAt ? reqDocSavedClock(st.savedAt) : "";
  var offline = !navigator.onLine;
  var cfg;
  if(st.conflict){
    cfg = {
      title: "放弃本机修改？",
      msg: "服务器上已有他人保存的新版本。放弃会加载最新内容，本机这次未提交的修改与草稿都会删除。",
      okText: "加载最新内容", cancelText: "继续编辑"
    };
  }else if(st.savedOnce){
    cfg = offline ? {
      title: "离线状态，无法撤销已保存的内容",
      msg: "这次修改已于" + (savedTime ? " " + savedTime : "") + " 自动保存到服务器。当前网络断开，无法立即恢复打开时的版本；离开后服务器上会保留最后一次自动保存的内容，本机草稿也会删除。",
      okText: "仍然离开", cancelText: "继续编辑"
    } : {
      title: "放弃并恢复打开时的版本？",
      msg: "这次修改已于" + (savedTime ? " " + savedTime : "") + " 自动保存到服务器。放弃会把标题和正文恢复到打开时的版本并写回服务器，本机草稿也会删除。",
      okText: "恢复并退出", cancelText: "继续编辑"
    };
  }else{
    cfg = {
      title: "放弃这次修改？",
      msg: "这次修改还没有提交到服务器，放弃后会回到打开时的内容，本机草稿也会删除。",
      okText: "放弃修改", cancelText: "继续编辑"
    };
  }
  UI.showConfirm({
    title: cfg.title, msg: cfg.msg, okText: cfg.okText, cancelText: cfg.cancelText
  }).then(function(ok){
    if(rrdInline !== st) return;
    st.discardBusy = false;
    if(!ok){
      /* 继续编辑：把暂停的自动保存接回来 */
      if(st.dirty && !st.conflict && !st.restoring) rrdInlineScheduleAuto();
      return;
    }
    if(st.conflict || !st.savedOnce){
      rrdInlineClearDraft(st.id);
      rrdInlineExit();
      return;
    }
    if(offline){
      rrdInlineClearDraft(st.id);
      rrdInlineExit();
      return;
    }
    st.restoring = true;
    rrdInlineRenderState();
    rrdInlineSave(false, false, {
      title: st.baselineTitle,
      content: st.baselineContent,
      format: st.baselineFormat
    }).then(function(saved){
      if(rrdInline !== st) return;
      st.restoring = false;
      if(saved){
        rrdInlineClearDraft(st.id);
        rrdInlineExit();
        toast("已恢复打开时的版本", "fs");
        return;
      }
      /* 回写失败：不退出，改动仍留在画布与本机草稿里，避免用户无声丢失 */
      rrdInlineWriteDraft();
      rrdInlineRenderState();
      if(st.conflict) toast("恢复时发现他人已修改，请点「完成」选择加载最新内容", "bad");
      else toast("恢复打开时版本失败，修改仍保留在本机，可稍后重试", "bad");
    });
  });
}
/* 切换文档：离开前先把停顿中的自动保存补发一次；失败才退回本机草稿 */
function rrdInlineBeforeSwitch(nextId){
  var st = rrdInline;
  if(!st) { loadReqDocSplitDoc(nextId); return; }
  if(st.id === nextId) return;
  if(st.saving && st.savePromise){
    st.savePromise.then(function(){
      if(rrdInline === st) rrdInlineBeforeSwitch(nextId);
      else loadReqDocSplitDoc(nextId);
    });
    return;
  }
  var leave = function(){
    if(st.dirty) rrdInlineWriteDraft();
    rrdInlineExit(false);
    loadReqDocSplitDoc(nextId);
  };
  /* 恢复的草稿先留在本机草稿里，等用户确认后再保存，切换文档不静默覆盖服务器 */
  if(st.dirty && !st.conflict && !st.restored){
    clearTimeout(st.autoTimer);
    rrdInlineAutoSave().then(leave, leave);
    return;
  }
  if(st.dirty && !rrdInlineWriteDraft()){
    toast("本机草稿保存失败，已阻止切换；请先点「完成」保存或复制内容", "bad");
    return;
  }
  leave();
}
/* 画布里划选文字 → AI 菜单 + 「划线评论」气泡；锚点只存引用文字（Univer 偏移与阅读渲染偏移不同源） */
function rrdInlineBindInlineBubble(){
  var st = rrdInline;
  var body = $("reqDocReaderBody");
  if(!st || !body || st.bodyMouseUp) return;
  st.body = body;
  st.bodyMouseUp = function(e){
    if(!rrdInline || !rrdInline.view) return;
    if(e.target && e.target.closest && e.target.closest(".univer-toolbar-container,[data-u-comp='ribbon-toolbar'],.vditor-toolbar,.vditor-panel,.vditor-tip")) return;
    var x = e.clientX, y = e.clientY;
    setTimeout(function(){
      if(!rrdInline || !rrdInline.view) return;
      /* 跨格选中是表格结构操作：交给贴选区的「合并 / 拆分」浮条，不再叠文字气泡 */
      var tctx = rrdInlineTableCtx(true);
      if(tctx){ hideRrdSelBubble(); reqDocSelHide(); return; }
      var snap = rrdInline.view.getSelection();
      if(!snap || !snap.text){
        hideRrdSelBubble(); reqDocSelHide();
        if(vditorInlineRailable()) reqDocRailSyncVditor();
        return;
      }
      rrdSelSnap = snap;
      rrdSelPoint = { x: x, y: y };
      rrdSelText = snap.text.slice(0, 500);
      rrdSelAnchor = null;
      /* 就地编辑与整页编辑共用站内格式浮条（暗色气泡只留给只读阅读） */
      hideRrdSelBubble();
      reqDocSelShow(snap, x, y);
    }, 30);
  };
  body.addEventListener("mouseup", st.bodyMouseUp);
  /* 画布右键由阅读页统一的右键菜单接管（见 onRrdReaderContextMenu）：
     就地画布用站内块菜单，代码块仍走 Univer 自己的代码块菜单 */
  if(vditorInlineRailable()) bindRrdVditorTools();
}
/* ===================== Markdown 编辑：工具条字号 / 颜色 =====================
   Markdown 表达不了字号与颜色，编辑器把样式落成 <span style="…">，
   与飞书一致：选中文字点工具条就能改，改完存回文档仍是同一段文字。 */
var rrdVdToolPop = null;
var rrdVdToolPopView = null;
function rrdVdToolPopEl(){
  if(rrdVdToolPop) return rrdVdToolPop;
  var el = document.createElement("div");
  el.className = "rde-toolpop";
  el.hidden = true;
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "文字格式");
  /* 按下不抢焦点：正文选区要留着，改完还能接着调 */
  el.addEventListener("mousedown", function(e){ e.preventDefault(); });
  el.addEventListener("click", function(e){
    var b = e.target && e.target.closest ? e.target.closest("[data-hg-kind]") : null;
    if(!b) return;
    rrdVdToolPopApply(b.getAttribute("data-hg-kind"), b.getAttribute("data-hg-val"));
  });
  document.body.appendChild(el);
  rrdVdToolPop = el;
  return el;
}
function rrdVdToolPopClose(){
  if(!rrdVdToolPop) return;
  rrdVdToolPop.hidden = true;
  rrdVdToolPop.innerHTML = "";
  rrdVdToolPopView = null;
}
/* 当前选区的字号 / 颜色：Vditor 的样式是「属性名 → 值」 */
function rrdVdInlineStyle(view){
  if(!view || typeof view.getInlineStyle !== "function") return {};
  try{ return view.getInlineStyle() || {}; }catch(e){ return {}; }
}
function rrdVdSizePopHTML(view){
  var cur = rrdVdInlineStyle(view)["font-size"] || "";
  var items = '<button type="button" role="menuitemradio" aria-checked="' + (cur ? "false" : "true")
    + '" data-hg-kind="size" data-hg-val="" title="不设置字号">默认</button>';
  REQ_DOC_FONT_SIZES.forEach(function(v){
    items += '<button type="button" role="menuitemradio" aria-checked="' + (cur === v + "pt" ? "true" : "false")
      + '" data-hg-kind="size" data-hg-val="' + v + '">' + reqDocPtText(v) + '</button>';
  });
  return items;
}
function rrdVdColorPopHTML(view){
  var cur = rrdVdInlineStyle(view).color || "";
  return REQ_DOC_TEXT_COLORS.map(function(c){
    return '<button type="button" class="rde-swatch' + (c.value ? "" : " is-none") + '" role="menuitemradio"'
      + ' aria-checked="' + (c.value && String(cur).toLowerCase() === String(c.value).toLowerCase() ? "true" : "false") + '"'
      + ' data-hg-kind="color" data-hg-val="' + c.value + '" title="' + c.label + '" aria-label="' + c.label + '"'
      + (c.sw ? ' style="--sw:' + c.sw + '"' : "") + '></button>';
  }).join("");
}
function rrdVdHlPopHTML(view){
  var cur = rrdVdInlineStyle(view)["background-color"] || "";
  return REQ_DOC_HL_COLORS.map(function(c){
    return '<button type="button" class="rde-swatch' + (c.value ? "" : " is-none") + '" role="menuitemradio"'
      + ' aria-checked="' + (c.value && String(cur).toLowerCase() === String(c.value).toLowerCase() ? "true" : "false") + '"'
      + ' data-hg-kind="hl" data-hg-val="' + c.value + '" title="' + c.label + '" aria-label="' + c.label + '"'
      + (c.sw ? ' style="--sw:' + c.sw + '"' : "") + '></button>';
  }).join("");
}
function rrdVdToolPopOpen(anchor, kind, view){
  var el = rrdVdToolPopEl();
  rrdVdToolPopView = view;
  el.className = "rde-toolpop" + (kind === "color" || kind === "hl" ? " is-color" : "");
  el.innerHTML = kind === "size" ? rrdVdSizePopHTML(view)
    : (kind === "hl" ? rrdVdHlPopHTML(view) : rrdVdColorPopHTML(view));
  el.hidden = false;
  var r = anchor.getBoundingClientRect();
  var pw = el.offsetWidth, ph = el.offsetHeight;
  var top = r.bottom + 6;
  if(top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
  var left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
  el.style.left = Math.round(left) + "px";
  el.style.top = Math.round(top) + "px";
}
function rrdVdToolPopApply(kind, val){
  var view = rrdVdToolPopView;
  rrdVdToolPopClose();
  if(!view || typeof view.applyInlineStyle !== "function") return;
  var prop = kind === "size" ? "font-size" : (kind === "hl" ? "background-color" : "color");
  var value = kind === "size" ? (val ? val + "pt" : "") : String(val || "");
  if(!view.applyInlineStyle(prop, value)){ toast("格式设置失败，请重试", "warn"); return; }
  rrdVdToolbarSync(view);
  setTimeout(reqDocSelRefresh, 60);
}
/* 工具条上的字号数字 / 颜色下划线跟着当前选区走 */
function rrdVdToolbarSync(view){
  if(!view || !view.el) return;
  var st = rrdVdInlineStyle(view);
  var sizeText = view.el.querySelector('[data-hg-tool="hg-size"] .hg-size-text');
  if(sizeText){
    var pt = parseFloat(st["font-size"] || "");
    sizeText.textContent = pt ? reqDocPtText(pt) : "字号";
  }
  var glyph = view.el.querySelector('[data-hg-tool="hg-color"] .hg-color-glyph');
  if(glyph) glyph.style.setProperty("--hg-color", st.color || "#D92D20");
  var hlGlyph = view.el.querySelector('[data-hg-tool="hg-hl"] .hg-hl-glyph');
  if(hlGlyph) hlGlyph.style.setProperty("--hg-hl", st["background-color"] || "#FEF0C7");
  rrdVdToolbarActive(view, st);
}
/* 格式按钮的激活态跟着当前选区走：B/I/删除线问浏览器，列表问命令态，下划线问内联样式 */
function rrdVdCommandState(name){
  try{ return !!document.queryCommandState(name); }catch(e){ return false; }
}
var RRD_VD_STATE_BTNS = [
  ["bold", "bold"], ["italic", "italic"], ["strike", "strikeThrough"],
  ["list", "insertUnorderedList"], ["ordered-list", "insertOrderedList"]
];
function rrdVdToolbarActive(view, st){
  var root = view.el;
  if(!root) return;
  RRD_VD_STATE_BTNS.forEach(function(pair){
    var btn = root.querySelector('[data-type="' + pair[0] + '"]');
    if(!btn) return;
    btn.classList.toggle("is-on", rrdVdCommandState(pair[1]));
  });
  var uBtn = root.querySelector('[data-hg-tool="hg-underline"] button') || root.querySelector('[data-hg-tool="hg-underline"]');
  if(uBtn){
    var deco = String((st && st["text-decoration"]) || "");
    uBtn.classList.toggle("is-on", deco.indexOf("underline") >= 0);
  }
}
/* 下划线：Markdown 没有下划线语法，走内联样式通道（和字号 / 颜色同一套芯片） */
function rrdVdToggleUnderline(view){
  if(!view || typeof view.applyInlineStyle !== "function") return;
  var st = rrdVdInlineStyle(view);
  var on = String(st["text-decoration"] || "").indexOf("underline") >= 0;
  if(!view.applyInlineStyle("text-decoration", on ? "" : "underline")){
    toast("格式设置失败，请重试", "warn");
    return;
  }
  rrdVdToolbarSync(view);
  setTimeout(reqDocSelRefresh, 60);
}
/* 清除格式：与选区浮条上的「清除格式」同一个口径（粗体 / 斜体 / 删除线 / 行内代码 / 内联字号颜色） */
function rrdVdClearFormat(view){
  if(!view || typeof view.clearSelectionFormat !== "function") return;
  if(!view.clearSelectionFormat()){
    toast("清除格式失败，请重试", "warn");
    return;
  }
  rrdVdToolbarSync(view);
  setTimeout(reqDocSelRefresh, 60);
}
/* 往 Vditor 工具条里补「下划线 / 清除格式 / 字号 / 文字颜色」：Vditor 没有自定义项接口，只能插按钮 */
/* ---------- 新阅读正文附件 ----------
   工具条「附件」上传到文档附件区，再按光标位置插入下载链接；
   非预览类型不另做预览，点击链接由浏览器下载（HTML 由服务端强制下载）。 */
var rrdVdAttachInputEl = null;
var rrdVdAttachAt = null;
var rrdVdAttachBlock = null;
var rrdVdAttachView = null;
/* 顶部工具条按钮在 mousedown 时先记光标：点击后焦点落到按钮上，选区可能已经丢了 */
var rrdVdAttachBarSnap = null;
function rrdVdAttachAccept(){
  var img = { jpg: 1, jpeg: 1, png: 1, gif: 1, webp: 1 };
  return (APP_LIMITS.attachAllowedExt || []).filter(function(e){ return !img[e]; })
    .map(function(e){ return "." + e; }).join(",");
}
function rrdVdAttachInput(){
  if(rrdVdAttachInputEl && document.body.contains(rrdVdAttachInputEl)) return rrdVdAttachInputEl;
  var input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.hidden = true;
  input.className = "rrd-attach-file";
  input.setAttribute("aria-hidden", "true");
  input.accept = rrdVdAttachAccept();
  input.addEventListener("change", function(){
    var files = input.files ? Array.prototype.slice.call(input.files) : [];
    input.value = "";
    var at = rrdVdAttachAt, target = rrdVdAttachView, block = rrdVdAttachBlock;
    rrdVdAttachAt = null;
    rrdVdAttachBlock = null;
    rrdVdAttachView = null;
    if(files.length) rrdVdAttachUpload(files, at, target, block);
  });
  document.body.appendChild(input);
  rrdVdAttachInputEl = input;
  return input;
}
/* 记录当前选区在正文里的落点：偏移 + 所在段落（段尾偏移和下一段段首相同，只靠偏移会插错段） */
function rrdVdAttachSnap(view){
  if(!view || !view.el) return null;
  var at = null, block = null;
  try{
    var caret = typeof view.getCaret === "function" ? view.getCaret() : null;
    at = caret ? (caret.collapsed ? caret.start : caret.end) : null;
  }catch(e){ at = null; }
  try{
    var sel = window.getSelection();
    var range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    var node = range ? range.endContainer : null;
    var host = node && (node.nodeType === 1 ? node : node.parentElement);
    var hit = host && host.closest ? host.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th") : null;
    if(hit && view.el.contains(hit)) block = hit;
  }catch(e){ block = null; }
  return at == null && !block ? null : { at: at, block: block };
}
function rrdVdAttachPick(view, snap){
  var st = rrdInline;
  if(!st || st.view !== view || !st.id){ toast("请先进入文档编辑状态", "warn"); return; }
  if(!rrdDocDetail || !canEditDocBody(rrdDocDetail)){ toast("你对该文档没有编辑权限", "warn"); return; }
  var s = snap || rrdVdAttachSnap(view) || {};
  rrdVdAttachAt = s.at == null ? null : s.at;
  rrdVdAttachBlock = s.block || null;
  rrdVdAttachView = view;
  rrdVdAttachInput().click();
}
function rrdVdAttachMd(a){
  var name = String((a && a.filename) || "附件").replace(/[\[\]\r\n]/g, " ").replace(/\s+/g, " ").trim() || "附件";
  var url = API.url("/api/attachments/" + encodeURIComponent(a.id) + "/download");
  return "[附件：" + name + "](" + url + ")";
}
function rrdVdAttachUpload(files, at, view, block){
  var st = rrdInline;
  var docId = st && st.id;
  if(!docId || !view || st.view !== view || !rrdDocDetail){ toast("文档已切换，附件未插入", "warn"); return; }
  if(!canEditDocBody(rrdDocDetail)){ toast("你对该文档没有编辑权限", "warn"); return; }
  var list = $("rrdRelAtts");
  var current = list && list.__attList ? list.__attList.length : 0;
  var res = validateFiles(files, current);
  reportRejected(res.rejected);
  if(!res.ok.length) return;
  var path = "/api/req-docs/" + encodeURIComponent(docId) + "/attachments";
  var uploaded = [], failed = 0;
  var chain = Promise.resolve();
  res.ok.forEach(function(f){
    chain = chain.then(function(){
      return uploadAttachment(path, f).then(function(a){ uploaded.push(a); }, function(){ failed++; });
    });
  });
  return chain.then(function(){
    if(!uploaded.length){
      toast("附件上传失败" + (failed ? "（" + failed + " 个）" : ""), "bad");
      return;
    }
    /* 上传期间切了文档：附件已落到原文档，正文不再插入 */
    if(rrdInline !== st || st.id !== docId || st.view !== view){
      toast("文档已切换，附件未插入正文", "warn");
      return;
    }
    var md = uploaded.map(rrdVdAttachMd).join("\n\n");
    var inserted = false;
    /* 附件单独成段：只插链接会把下一段文字粘在文件名后面 */
    try{
      inserted = typeof view.insertBlockMarkdown === "function"
        ? view.insertBlockMarkdown(md, at == null ? undefined : at, block)
        : view.insertMarkdown(md, at == null ? undefined : at);
    }catch(e){ inserted = false; }
    if(!inserted){ toast("附件已上传，但正文插入失败，可在文末附件区下载", "warn"); return; }
    toast(failed
      ? "已插入 " + uploaded.length + " 个附件，" + failed + " 个上传失败"
      : (uploaded.length > 1 ? "已插入 " + uploaded.length + " 个附件，将自动保存" : "已插入附件，将自动保存"),
      failed ? "warn" : "fs");
    /* 文末附件区已加载时同步刷新；未加载时等进视口再取，避免每次上传多打一次请求 */
    if(list && list.dataset.docId === String(docId)){
      loadReqDocAttachments(docId, { list: list, count: $("rrdRelAttCount"), reader: true });
    }
  });
}
/* 从剪贴板直接粘贴文件：图片仍走内联图片，其余（zip / pdf / office…）按文档附件上传并插入链接。
   光标由核心在粘贴后保留，附件接在当前段落之后 */
function rrdVdPasteAttachments(files){
  var st = rrdInline;
  var view = st && st.view;
  if(!view || view.kind !== "vditor" || !st.id){ toast("请先进入文档编辑状态", "warn"); return Promise.resolve(); }
  if(!rrdDocDetail || rrdDocDetail.id !== st.id){ return Promise.resolve(); }
  if(!canEditDocBody(rrdDocDetail)){ toast("你对该文档没有编辑权限", "warn"); return Promise.resolve(); }
  return rrdVdAttachUpload(files, null, view, null) || Promise.resolve();
}
/* 拖入文件时的非图片附件：落点由核心按鼠标位置记下，上传后插到那一段之后 */
function rrdVdDropAttachments(files, at, block){
  var st = rrdInline;
  var view = st && st.view;
  if(!view || view.kind !== "vditor" || !st.id){ toast("请先进入文档编辑状态", "warn"); return Promise.resolve(); }
  if(!rrdDocDetail || rrdDocDetail.id !== st.id){ return Promise.resolve(); }
  if(!canEditDocBody(rrdDocDetail)){ toast("你对该文档没有编辑权限", "warn"); return Promise.resolve(); }
  return rrdVdAttachUpload(files, at == null ? null : at, view, block || null) || Promise.resolve();
}
function rrdVditorToolbarTools(view){
  if(!view || view.kind !== "vditor") return;
  if(typeof view.addToolbarItems !== "function") return;
  view.addToolbarItems([
    { id: "hg-attach", label: "上传附件（图片请用左侧图片按钮）", after: "upload",
      html: '<span class="hg-tbtn">' + icon("clip", 16) + '</span>',
      onClick: function(){ rrdVdAttachPick(view); } },
    { id: "hg-underline", label: "下划线", after: "italic",
      html: '<span class="hg-tbtn">' + icon("underline", 16) + '</span>',
      onClick: function(){ rrdVdToggleUnderline(view); } },
    { id: "hg-clear", label: "清除格式", after: "strike",
      html: '<span class="hg-tbtn">' + icon("eraser", 16) + '</span>',
      onClick: function(){ rrdVdClearFormat(view); } },
    { id: "hg-size", label: "字号", after: "hg-clear",
      html: '<span class="hg-tbtn hg-tbtn-size"><span class="hg-size-text">字号</span><i class="hg-caret"></i></span>',
      onClick: function(btn){ rrdVdToolPopOpen(btn, "size", view); } },
    { id: "hg-color", label: "文字颜色", after: "hg-size",
      html: '<span class="hg-tbtn hg-tbtn-color"><span class="hg-color-glyph">A</span></span>',
      onClick: function(btn){ rrdVdToolPopOpen(btn, "color", view); } },
    { id: "hg-hl", label: "背景高亮", after: "hg-color",
      html: '<span class="hg-tbtn hg-tbtn-hl"><span class="hg-hl-glyph">A</span></span>',
      onClick: function(btn){ rrdVdToolPopOpen(btn, "hl", view); } }
  ]);
  /* 工具条会被 Vditor 重建，重建后按当前选区重画一次 */
  if(typeof view.setToolbarListener === "function"){
    view.setToolbarListener(function(){ rrdVdToolbarSync(view); });
  }
  rrdVdToolbarSync(view);
}

/* 新阅读就地编辑的全局事件：/ 菜单、段落条跟随光标、点空白收浮层。
   只绑一次，处理函数按当前会话判断，退出编辑后自然失效 */
var rrdVdToolsBound = false;
var rrdVdSelTimer = 0;
function bindRrdVditorTools(){
  if(rrdVdToolsBound) return;
  rrdVdToolsBound = true;
  document.addEventListener("keydown", onReqDocSlashKey, true);
  document.addEventListener("mousedown", function(e){
    if(!vditorInlineRailable()) return;
    if(reqDocSelbar && !reqDocSelbar.hidden && !reqDocSelbar.contains(e.target)) reqDocSelHide();
    if(reqDocSelAiEl && !reqDocSelAiEl.hidden && !reqDocSelAiEl.contains(e.target)) reqDocSelAiClose();
    if(reqDocSlashEl && !reqDocSlashEl.hidden && !reqDocSlashEl.contains(e.target)) closeReqDocSlash();
    if(reqDocRailEl && !reqDocRailEl.hidden && !reqDocRailEl.contains(e.target)) reqDocRailHide();
    if(reqDocVdBlockMenuEl && !reqDocVdBlockMenuEl.hidden && !reqDocVdBlockMenuEl.contains(e.target)) closeReqDocVdBlockMenu();
    if(reqDocVdHandleEl && !reqDocVdHandleEl.hidden && !reqDocVdHandleEl.contains(e.target)) reqDocVdHandleHide();
    if(rrdVdToolPop && !rrdVdToolPop.hidden && !rrdVdToolPop.contains(e.target)) rrdVdToolPopClose();
  });
  document.addEventListener("mousemove", reqDocVdHoverMove, { passive: true });
  document.addEventListener("selectionchange", function(){
    if(!vditorInlineRailable()) return;
    clearTimeout(rrdVdSelTimer);
    rrdVdSelTimer = setTimeout(function(){
      if(!vditorInlineRailable()) return;
      reqDocVdHandleHide();
      reqDocRailSyncVditor();
      rrdVdToolbarSync(rrdInline && rrdInline.view);
    }, 60);
  });
  window.addEventListener("resize", function(){
    if(!vditorInlineRailable()) return;
    reqDocRailHide();
    reqDocVdBlockChromeHide();
  });
  var viewBox = $("view-requirements");
  if(viewBox) viewBox.addEventListener("scroll", function(){
    if(!vditorInlineRailable()) return;
    reqDocRailHide();
    reqDocVdBlockChromeHide();
    rrdVdToolPopClose();
    if(reqDocSlashOpen) closeReqDocSlash();
  }, { passive: true });
}
/* actionable=true 只认多格/合并格；false 返回光标所在格（含单格） */
function rrdInlineTableCtx(actionable){
  var st = rrdInline;
  if(!st || !st.view || typeof st.view.getTableContext !== "function") return null;
  var ctx = null;
  try{ ctx = st.view.getTableContext(); }catch(e){ ctx = null; }
  if(!ctx) return null;
  if(actionable && !(ctx.cellCount > 1 || ctx.merged)) return null;
  return ctx;
}
/* ---------- 阅读页右键：图片 / 选中文字 / 空白处三态 ----------
   图片给下载 / 复制 / 看大图（与飞书、企微一致）；选中文字给复制、剪切、粘贴、
   格式与评论引用；空白处给插入类（表格 / 代码块 / 图片 / 分割线 / 列表 / 标题）
   与查找、打印。菜单按右击落点分场景，与 Word、飞书、企微文档一致。 */
var rrdCtxMenu = null;
var rrdCtxPayload = null;
function rrdCtxMenuEl(){
  if(rrdCtxMenu) return rrdCtxMenu;
  var el = document.createElement("div");
  el.className = "reqdoc-ctx";
  el.id = "rrdCtxMenu";
  el.hidden = true;
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "阅读页右键菜单");
  el.addEventListener("mousedown", function(e){ e.preventDefault(); });
  el.addEventListener("click", function(e){
    var btn = e.target && e.target.closest ? e.target.closest("[data-rrd-cm]") : null;
    if(!btn || btn.disabled) return;
    var act = btn.getAttribute("data-rrd-cm");
    var payload = rrdCtxPayload;
    closeRrdCtxMenu();
    if(payload) rrdCtxRun(act, payload);
  });
  document.body.appendChild(el);
  rrdCtxMenu = el;
  document.addEventListener("mousedown", function(e){
    if(rrdCtxMenu && !rrdCtxMenu.hidden && !rrdCtxMenu.contains(e.target)) closeRrdCtxMenu();
  }, true);
  document.addEventListener("scroll", function(e){
    if(rrdCtxMenu && !rrdCtxMenu.hidden && !rrdCtxMenu.contains(e.target)) closeRrdCtxMenu();
  }, true);
  window.addEventListener("resize", function(){ if(rrdCtxMenu && !rrdCtxMenu.hidden) closeRrdCtxMenu(); });
  /* Esc 只收菜单：就地编辑的全局 Esc 会弹「放弃这次修改」，不能让它继续传下去 */
  document.addEventListener("keydown", function(e){
    if(!rrdCtxMenu || rrdCtxMenu.hidden || e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    closeRrdCtxMenu();
  }, true);
  return el;
}
function closeRrdCtxMenu(){
  if(!rrdCtxMenu) return;
  rrdCtxMenu.classList.remove("open");
  rrdCtxMenu.hidden = true;
  rrdCtxPayload = null;
}
function rrdCtxMenuHTML(kind, payload){
  var item = function(act, ico, label, disabled){
    return '<button type="button" role="menuitem" data-rrd-cm="' + act + '"' + (disabled ? " disabled" : "")
      + '><span class="ic">' + icon(ico, 14) + '</span>' + label + '</button>';
  };
  var sep = '<div class="sep"></div>';
  if(kind === "image"){
    return item("imgview", "eye", "查看大图", false)
      + item("imgcopy", "copy", "复制图片", false)
      + item("imgdownload", "download", "下载图片", false)
      + item("imgurl", "link", "复制图片地址", false);
  }
  var ed = !!(payload && payload.editable);
  var hasText = !!(payload && payload.text);
  /* 选中文字：复制类 + 格式类 + 评论引用 */
  if(kind === "sel"){
    var h = item("copy", "copy", "复制", false);
    if(ed) h += item("cut", "edit", "剪切", false) + item("paste", "clip", "粘贴", false);
    if(ed){
      h += sep
        + item("fmt-bold", "bold", "加粗", false)
        + item("fmt-italic", "italic", "斜体", false)
        + item("fmt-underline", "underline", "下划线", false)
        + item("fmt-strike", "strike", "删除线", false)
        + item("fmt-code", "codeInline", "行内代码", false)
        + item("fmt-clear", "eraser", "清除格式", false);
    }
    h += sep
      + item("link", "link", "复制选区链接", false)
      + (rrdCanComment ? item("comment", "comment", "评论选中文字", false) : "")
      + item("quote", "quote", "引用转发", false);
    if(ed && reqDocSelAiOk()) h += item("ai", "ai", "AI 改写", false);
    return h;
  }
  /* 空白处 / 光标所在段落：插入类 + 查找打印 */
  var b = "";
  if(ed){
    b += item("paste", "clip", "粘贴", false)
      + item("paste-plain", "clip", "粘贴为纯文本", false)
      + sep
      + item("ins-table", "table", "插入表格", false)
      + item("ins-code", "codeBlock", "插入代码块", false)
      + item("ins-image", "image", "插入图片", false)
      + item("ins-attach", "clip", "插入附件", false)
      + item("ins-hr", "hr", "插入分割线", false)
      + item("ins-ul", "listUl", "无序列表", false)
      + item("ins-ol", "listOl", "有序列表", false)
      + item("ins-h1", "heading", "标题 1", false)
      + item("ins-h2", "heading", "标题 2", false)
      + item("ins-h3", "heading", "标题 3", false)
      + sep;
  }else{
    b += item("copy", "copy", hasText ? "复制本段" : "复制", !hasText);
    if(rrdCanComment && hasText) b += item("comment", "comment", "评论本段", false);
    b += sep;
  }
  return b + item("link", "link", "复制选区链接", false)
    + item("find", "search", "在文档内查找", false)
    + item("print", "print", "打印…", false);
}
function openRrdCtxMenu(x, y, kind, payload){
  var el = rrdCtxMenuEl();
  /* kind 随 payload 一起存：点菜单项时才知道走图片分支还是正文分支 */
  rrdCtxPayload = Object.assign({ kind: kind }, payload || {});
  el.innerHTML = rrdCtxMenuHTML(kind, payload);
  el.hidden = false;
  el.classList.add("open");
  var w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  el.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
  el.style.top = Math.max(8, Math.min(y, vh - h - 8)) + "px";
}
function rrdCtxRun(act, payload){
  if(payload.kind === "image"){
    var img = payload.img;
    if(act === "imgview"){ openImageElementPreview(img, payload.scope); return; }
    if(act === "imgdownload"){
      downloadImageElement(img).then(function(){ toast("图片已下载", "fs"); },
        function(ex){ toast(ex && ex.message ? ex.message : "图片下载失败", "bad"); });
      return;
    }
    if(act === "imgcopy"){
      copyImageElement(img).then(function(mode){
        toast(mode === "url" ? "当前浏览器不支持复制图片，已复制图片地址" : "图片已复制", "fs");
      }, function(ex){ toast(ex && ex.message ? ex.message : "图片复制失败", "bad"); });
      return;
    }
    if(act === "imgurl"){
      var src = String(img.currentSrc || img.getAttribute("src") || "");
      if(!src) return;
      UI.copyText(src, "已复制图片地址");
    }
    return;
  }
  var text = payload.text || "";
  if(act === "copy"){
    if(!text){ toast("没有可复制的文字", "warn"); return; }
    UI.copyText(text, payload.kind === "sel" ? "已复制选中文字" : "已复制本段");
    return;
  }
  if(act === "cut"){ rrdCtxCut(payload); return; }
  if(act === "paste"){ rrdCtxPaste(payload, false); return; }
  if(act === "paste-plain"){ rrdCtxPaste(payload, true); return; }
  if(act.indexOf("fmt-") === 0){ rrdCtxFormat(act.slice(4), payload); return; }
  if(act.indexOf("ins-") === 0){ rrdCtxInsert(act.slice(4), payload); return; }
  if(act === "find"){ openRrdFind(); return; }
  if(act === "print"){ printRrdDoc(); return; }
  if(act === "link"){
    var docId = payload.docId || (rrdInline && rrdInline.id) || "";
    if(!docId) return;
    UI.copyText(rrdDocSelLinkUrl(docId, text), "已复制选区链接");
    return;
  }
  if(act === "comment"){
    if(!rrdCanComment){ toast(docCommentDeniedMsg(rrdDocDetail), "warn"); return; }
    if(!rrdCommentsDocId) return;
    toggleRrdComments(true);
    setRrdQuote(text, null);
    var rta = $("rrdCommentInput");
    if(rta) rta.focus();
    return;
  }
  if(act === "quote"){
    var qid = (rrdInline && rrdInline.id) || payload.docId || "";
    var qtitle = (rrdInline && rrdInline.doc && rrdInline.doc.title)
      || (rrdDocDetail && rrdDocDetail.title) || "文档";
    var qlink = qid ? rrdDocSelLinkUrl(qid, text) : "";
    var qbody = String(text || "").split("\n").map(function(l){ return "> " + l; }).join("\n");
    UI.copyText(qbody + (qlink ? "\n\n—— 来自《" + qtitle + "》 " + qlink : ""),
      "引用已复制，可粘贴到消息里");
    return;
  }
  if(act === "ai"){
    if(!reqDocSelAiOk()){ toast("只读状态不能使用 AI 改写", "warn"); return; }
    reqDocSelAiOpen({ text: text }, payload.x || 0, payload.y || 0, rrdInline ? rrdSelAiRun : null);
  }
}
/* 剪切：先复制选区再删掉选区（浏览器原生剪切的语义） */
function rrdCtxCut(payload){
  var view = payload.view;
  var sel = payload.sel;
  if(!view || view.kind !== "vditor" || !sel || sel.start == null){
    toast("当前正文不支持剪切", "warn");
    return;
  }
  UI.copyText(sel.text, "已剪切选中文字");
  if(!view.replaceRange(sel.start, sel.end, sel.text, "")){
    toast("剪切失败，请重试", "warn");
    return;
  }
  rrdInlineMarkDirty();
}
/* 粘贴：接管右键后浏览器原生菜单没了，这里自己读剪贴板写进正文 */
function rrdCtxPaste(payload, plain){
  var view = payload.view;
  if(!view || view.kind !== "vditor"){ toast("当前正文不支持粘贴", "warn"); return; }
  if(!navigator.clipboard || !navigator.clipboard.readText){
    toast("当前浏览器不支持读取剪贴板，请按 Ctrl/⌘+V 粘贴", "warn");
    return;
  }
  var sel = payload.sel;
  var target = sel && sel.start != null
    ? { start: sel.start, end: sel.end, expected: sel.text }
    : { start: (payload.at ? payload.at.start : 0), end: (payload.at ? payload.at.end : 0), expected: "" };
  navigator.clipboard.readText().then(function(raw){
    var body = String(raw || "");
    if(!body.trim()){ toast("剪贴板是空的", "warn"); return; }
    var md = plain ? rrdCtxEscapeMd(body) : body;
    if(!view.replaceRange(target.start, target.end, target.expected, md)){
      if(!view.insertMarkdown(md, target.start)){ toast("粘贴失败，请重试", "bad"); return; }
    }
    rrdInlineMarkDirty();
    toast("已粘贴", "fs");
  }, function(){
    toast("浏览器拒绝了剪贴板读取，请按 Ctrl/⌘+V 粘贴", "warn");
  });
}
/* 粘贴为纯文本：把 Markdown 记号转义掉，粘进来是什么字符就是什么字符 */
function rrdCtxEscapeMd(text){
  var s = String(text == null ? "" : text);
  s = s.replace(/([\\`*_\[\]])/g, "\\$1");
  s = s.replace(/^(\s*)([#>+-])/gm, "$1\\$2");
  s = s.replace(/^(\s*)(\d+)\./gm, "$1$2\\.");
  return s;
}
function rrdCtxFormat(kind, payload){
  var view = payload.view;
  if(!view || view.kind !== "vditor"){ toast("当前正文不支持改格式", "warn"); return; }
  if(!payload.editable){ toast("只读状态不能改格式", "warn"); return; }
  if(kind === "clear"){
    if(view.clearSelectionFormat && view.clearSelectionFormat()) rrdInlineMarkDirty();
    else toast("清除格式失败，请重试", "warn");
    return;
  }
  var cmd = { bold: "bold", italic: "italic", underline: "underline", strike: "strike", code: "codeInline" }[kind];
  if(!cmd) return;
  if(!view.command(cmd)){ toast("格式设置失败，请重试", "warn"); return; }
  rrdInlineMarkDirty();
}
function rrdCtxInsert(kind, payload){
  var view = payload.view;
  if(!view || view.kind !== "vditor"){ toast("当前正文不支持插入", "warn"); return; }
  var at = payload.at ? payload.at.start : null;
  /* 命令类走 Vditor 自己的工具条按钮：先把光标放回右击处，命令才落在那一段 */
  if(at != null && typeof view.setCaretAt === "function") view.setCaretAt(at);
  if(kind === "table"){
    var md = "| 项目 | 说明 |\n| --- | --- |\n|  |  |";
    if(!view.insertMarkdown(md, at == null ? undefined : at)){ toast("插入表格失败，请重试", "warn"); return; }
    rrdInlineMarkDirty();
    return;
  }
  if(kind === "code"){
    if(typeof view.insertCodeBlock === "function"){
      if(!view.insertCodeBlock(at == null ? undefined : at)) toast("插入失败：请先把光标放回正文再试", "warn");
    }else if(!view.insertMarkdown("```\n\n```", at == null ? undefined : at)){
      toast("插入失败：请先把光标放回正文再试", "warn");
    }
    rrdInlineMarkDirty();
    return;
  }
  if(kind === "image"){ rrdCtxInsertImage(view, at); return; }
  if(kind === "attach"){ rrdVdAttachPick(view); return; }
  var spec = {
    hr: ["line"], ul: ["list"], ol: ["ordered-list"],
    h1: ["heading", "h1"], h2: ["heading", "h2"], h3: ["heading", "h3"]
  }[kind];
  if(!spec) return;
  if(!view.command(spec[0], spec[1])){ toast("插入失败：请先把光标放回正文再试", "warn"); return; }
  rrdInlineMarkDirty();
}
function rrdCtxInsertImage(view, at){
  var st = rrdInline;
  if(!st || !st.id){ toast("文档尚未保存，无法插入图片", "warn"); return; }
  var pick = document.createElement("input");
  pick.type = "file";
  pick.accept = "image/png,image/jpeg,image/gif,image/webp";
  pick.style.display = "none";
  document.body.appendChild(pick);
  pick.addEventListener("change", function(){
    var f = pick.files && pick.files[0];
    try{ pick.remove(); }catch(e){ /* 已移除 */ }
    if(!f || !rrdInline || rrdInline !== st) return;
    reqDocUploadContentImage(f, st.id, true).then(function(img){
      if(!rrdInline || rrdInline !== st || !rrdInline.view) return;
      var alt = String(img.name || "图片").replace(/[\[\]]/g, "");
      if(!rrdInline.view.insertMarkdown("![" + alt + "](" + API.url(img.url) + ")", at == null ? undefined : at)){
        toast("插入图片失败，请重试", "bad");
        return;
      }
      rrdInlineMarkDirty();
    }).catch(function(ex){
      toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
    });
  });
  pick.click();
}
/* 右击处的文字：优先取选中内容，没选中就按所在段落整段取（与 Word / 飞书一致） */
function rrdCtxTextAt(target){
  var sel = window.getSelection();
  var text = sel ? String(sel.toString() || "") : "";
  if(text.trim()) return text.trim();
  var block = target && target.closest
    ? target.closest("p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,pre") : null;
  if(block) return String(block.textContent || "").replace(/\s+/g, " ").trim();
  return "";
}
function onRrdReaderContextMenu(e){
  var body = $("reqDocReaderBody");
  if(!body) return;
  var t = e.target;
  if(!t || !t.closest) return;
  /* 预热画布是隐藏副本，不可点也不接管 */
  if(t.closest(".rrd-warm")) return;
  /* 表格阅读等其它画布保留各自原生菜单 */
  if(t.closest("canvas") && !t.closest(".rrd-inline-mount")) return;
  var img = t.closest("img");
  if(img && body.contains(img)){
    e.preventDefault();
    e.stopPropagation();
    openRrdCtxMenu(e.clientX, e.clientY, "image", { img: img, scope: body });
    return;
  }
  /* 就地编辑的画布：与整页编辑共用站内右键菜单 */
  if(t.closest(".rrd-inline-mount")){
    var st = rrdInline;
    if(!st || !st.view || st.view.kind === "vditor") return;
    /* 代码块里交给 Univer 的代码块菜单（改语言 / 复制代码块） */
    if(typeof st.view.inCodeBlock === "function" && st.view.inCodeBlock()) return;
    e.preventDefault();
    e.stopPropagation();
    openReqDocCanvasMenu(e.clientX, e.clientY, { view: st.view, editable: true });
    if(typeof st.view.hideNativeContextMenu === "function") st.view.hideNativeContextMenu();
    return;
  }
  /* 正文统一接管：选中文字给复制/格式/评论，空白处给插入类（与 Word、飞书一致按落点分菜单） */
  var view = rrdCtxView();
  var sel = rrdCtxSelection(view);
  /* 右击选区之外时浏览器已经把选区收掉了：把上一次的选区还回来，
     菜单才按选区给（与 Word、飞书一致） */
  if(!sel){
    var restored = rrdCtxRestoreSel(e.clientX, e.clientY);
    if(restored) sel = rrdCtxSelection(view) || restored;
  }
  var at = sel ? null : rrdCtxCaretAt(view, e.clientX, e.clientY);
  var text = sel ? sel.text : rrdCtxTextAt(t);
  if(!sel && !text && !at) return;
  e.preventDefault();
  e.stopPropagation();
  openRrdCtxMenu(e.clientX, e.clientY, sel ? "sel" : "block", {
    text: text, sel: sel, at: at, view: view,
    editable: rrdCtxEditable(),
    docId: (rrdDocDetail && rrdDocDetail.id) || (rrdInline && rrdInline.id) || "",
    x: e.clientX, y: e.clientY
  });
}
/* 上一次选区：记下文字与范围，右击别处时能还原回去 */
var rrdCtxLastSel = null;
var rrdCtxSelBound = false;
function rrdCtxTrackSel(){
  var body = $("reqDocReaderBody");
  if(!body) return;
  var sel = window.getSelection();
  if(!sel || sel.isCollapsed || !sel.rangeCount) return;
  var range = sel.getRangeAt(0);
  if(!body.contains(range.commonAncestorContainer)) return;
  var text = String(sel.toString() || "");
  if(!text.trim()) return;
  var rects = [];
  if(typeof range.getClientRects === "function"){
    var list = range.getClientRects();
    for(var i = 0; i < list.length; i++){
      var r = list[i];
      if(r.width < 1 || r.height < 1) continue;
      rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
  }
  rrdCtxLastSel = { text: text.trim(), rects: rects, range: range.cloneRange() };
}
function rrdCtxRestoreSel(x, y){
  var last = rrdCtxLastSel;
  if(!last || !last.range || !last.rects || !last.rects.length) return null;
  var hit = false;
  for(var i = 0; i < last.rects.length; i++){
    var r = last.rects[i];
    if(x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h){ hit = true; break; }
  }
  if(!hit) return null;
  try{
    var sel = window.getSelection();
    if(!sel) return null;
    sel.removeAllRanges();
    sel.addRange(last.range);
  }catch(e){ return null; }
  return { text: last.text, start: null, end: null };
}
/* 右键作用面：新阅读的 Markdown 正文（可编辑或只读）都是 Vditor 实例 */
function rrdCtxView(){
  var st = rrdInline;
  if(st && st.view && st.view.kind === "vditor") return st.view;
  var rd = rrdVditorRead;
  if(rd && rd.view && rd.view.kind === "vditor") return rd.view;
  return null;
}
/* 只有新阅读的可编辑面能改内容：老阅读器与只读实例只给复制类 */
function rrdCtxEditable(){
  if(roleReadOnly()) return false;
  var st = rrdInline;
  if(!st || !st.view || st.view.kind !== "vditor") return false;
  return !!st.live;
}
/* 选中的文字：Vditor 面取正文偏移（剪切/粘贴要按偏移替换），其余取浏览器选区 */
function rrdCtxSelection(view){
  if(view && view.kind === "vditor" && typeof view.getSelection === "function"){
    var s = null;
    try{ s = view.getSelection(); }catch(e){ s = null; }
    if(s && s.text && s.text.trim()) return { text: s.text, start: s.start, end: s.end };
    return null;
  }
  var body = $("reqDocReaderBody");
  var sel = window.getSelection();
  if(!body || !sel || sel.isCollapsed || !sel.rangeCount) return null;
  var txt = String(sel.toString() || "");
  if(!txt.trim()) return null;
  if(!body.contains(sel.getRangeAt(0).commonAncestorContainer)) return null;
  return { text: txt.trim(), start: null, end: null };
}
/* 右击落点：浏览器不一定把光标挪到右键处，按坐标反查正文偏移 */
function rrdCtxCaretAt(view, x, y){
  if(view && view.kind === "vditor" && typeof view.caretAtPoint === "function"){
    var at = null;
    try{ at = view.caretAtPoint(x, y); }catch(e){ at = null; }
    if(at) return at;
  }
  if(view && typeof view.getCaret === "function"){
    var c = null;
    try{ c = view.getCaret(); }catch(e){ c = null; }
    if(c && c.collapsed) return { start: c.start, end: c.start };
  }
  return null;
}
/* 正文元素每次重绘都会换新：跟着新 body 重新挂一次监听 */
function bindRrdReaderContextMenu(){
  var body = $("reqDocReaderBody");
  if(!body) return;
  body.addEventListener("contextmenu", onRrdReaderContextMenu);
  /* 选区要跨事件记住：右击别处时浏览器会先清掉选区 */
  if(!rrdCtxSelBound){
    rrdCtxSelBound = true;
    document.addEventListener("selectionchange", function(){ rrdCtxTrackSel(); });
  }
}

/* ---------- 阅读：面包屑（项目 / 上层文档链 / 当前文档）与行内重命名 ---------- */

function renderReqDocCrumb(el, docId){
  if(!el) return;
  var d = reqDocById(docId);
  if(!d){ el.innerHTML = ""; return; }
  var parts = [assocLinkHTML("project", d.reqId, reqDocProjectName(d.reqId), {cls:"rrd-crumb-proj", plain:'<span class="rrd-crumb-proj">' + esc(reqDocProjectName(d.reqId)) + '</span>'})];
  var guard = 0, cur = d;
  while(cur && cur.parentId && guard++ < 20){
    var p = reqDocById(cur.parentId);
    if(!p) break;
    parts.push('<span class="rrd-crumb-sep">/</span><button class="rrd-crumb-link" type="button" data-rrd-crumb="' + esc(p.id) + '" title="打开上层文档">' + esc(p.title) + '</button>');
    cur = p;
  }
  parts.push('<span class="rrd-crumb-sep">/</span><span class="rrd-crumb-cur">' + esc(d.title) + '</span>');
  el.innerHTML = parts.join("");
}
/* 行内重命名：titleEl 被临时隐藏并出现输入框；保存走轻量 PUT /title 接口。
   hideEl（树行/节点是 button，输入框不能放进 button 里）：隐藏它，把输入框插到它后面 */
function reqDocBeginRename(id, opts){
  if(!id || !opts) return;
  var titleEl = opts.titleEl, hideEl = opts.hideEl || null;
  if(!titleEl) return;
  var d = reqDocById(id);
  if(!d) return;
  if(!canEditReq(d.reqId)){ toast("你对该项目只有查看权限", "warn"); return; }
  if(!canEditDocBody(d)){ toast("你对该文档没有编辑权限", "warn"); return; }
  var host = hideEl || titleEl;
  if(host.dataset.rrRenaming) return;
  var old = d.title || "";
  var input = document.createElement("input");
  input.className = opts.inputClass || "rr-rename-input";
  input.type = "text";
  input.maxLength = 100;
  input.value = old;
  input.setAttribute("aria-label", "文档名称");
  host.dataset.rrRenaming = "1";
  host.style.display = "none";
  host.parentNode.insertBefore(input, host.nextSibling);
  input.focus();
  input.select();
  var done = false;
  function finish(save){
    if(done) return;
    done = true;
    var name = (input.value || "").trim();
    delete host.dataset.rrRenaming;
    host.style.display = "";
    if(input.parentNode) input.parentNode.removeChild(input);
    if(!save || !name || name === old) return;
    API.put("/api/req-docs/" + encodeURIComponent(id) + "/title", { title: name }).then(function(doc){
      var newTitle = (doc && doc.title) ? doc.title : name;
      [reqDocList, reqDocSearchList].forEach(function(list){
        if(!list) return;
        for(var i = 0; i < list.length; i++){
          if(list[i].id === id) list[i].title = newTitle;
        }
      });
      syncReqDocTitleViews(id);
      toast("已重命名为「" + newTitle + "」", "fs");
    }).catch(function(ex){
      toast(ex.message || "重命名失败", "bad");
    });
  }
  input.addEventListener("keydown", function(e){
    if(e.isComposing || e.keyCode === 229) return;
    if(e.key === "Enter"){ e.preventDefault(); finish(true); }
    else if(e.key === "Escape"){ e.preventDefault(); finish(false); }
  });
  input.addEventListener("blur", function(){ finish(true); });
}
/* 重命名成功后把各处展示的标题同步一遍（列表/左树/阅读器标题/面包屑） */
function syncReqDocTitleViews(id){
  var d = reqDocById(id);
  if(!d) return;
  if(reqDocMode === "tree") renderReqDocTree();
  else if(reqDocReadMode()) renderReqDocSplit();
  else if(reqDocMode === "kanban") renderReqDocKanban();
  /* 阅读器此刻显示的是被重命名的这篇，才更新标题与面包屑 */
  if(splitDocId !== id) return;
  var span = document.querySelector("#reqDocReader .rrd-title-text");
  if(span) span.textContent = d.title;
  renderReqDocCrumb($("rrdCrumb"), id);
}
/* 把 reorder 结果同步进全量与搜索两份列表，避免搜索态下显示旧结构 */
function reqDocApplySortItems(items){
  [reqDocList, reqDocSearchList].forEach(function(list){
    if(!list) return;
    items.forEach(function(it){
      for(var i = 0; i < list.length; i++){
        if(list[i].id === it.id){
          list[i].sortOrder = it.sortOrder;
          list[i].parentId = it.parentId;
          if(it.categoryId !== undefined) list[i].categoryId = it.categoryId;
          break;
        }
      }
    });
  });
}

/* ---------- 阅读模式：划线评论 ---------- */

function setRrdQuote(text, anchor){
  rrdQuote = (text || "").trim() || null;
  rrdQuoteAnchor = rrdQuote && anchor && anchor.end > anchor.start
    ? { start: anchor.start, end: anchor.end } : null;
  var chip = $("rrdQuoteChip");
  var txt = $("rrdQuoteText");
  if(chip) chip.hidden = !rrdQuote;
  if(txt) txt.textContent = rrdQuote || "";
}
function setRrdReplyTo(commentId, userName, draftText){
  var next = commentId ? String(commentId) : null;
  if(!next){
    if(rrdReplyTo == null) return;
    rrdReplyTo = null;
    rrdReplyDraft = "";
    rrdReplyAiDraft = false;
    clearDocCommentFiles("reply");
    destroyRrdReplyMention();
    if($("rrdCommentList")) renderRrdComments();
    return;
  }
  if(rrdReplyTo !== next){
    rrdReplyDraft = "";
    rrdReplyAiDraft = false;
    clearDocCommentFiles("reply");
  }
  rrdReplyTo = next;
  var hasDraft = draftText != null;
  if(hasDraft){ rrdReplyDraft = draftText; rrdReplyAiDraft = true; }
  rrdReplyFocusPending = true;
  /* 被回复的评论可能在折叠线程或已解决分组里：先展开再重绘 */
  if(hasDraft && rrdCommentById(next)) rrdRevealComment(next);
  else { rrdExpandThreadsFor(next); renderRrdComments(); }
}
/* A：宽度 280–560，靠近 280 / 440 吸附；头部按钮 280 ↔ 440 */
function rrdClampCommentWidth(w){
  return Math.max(RRD_W_MIN, Math.min(RRD_W_MAX, Math.round(Number(w) || RRD_W_MIN)));
}
function rrdSnapCommentWidth(w){
  var x = rrdClampCommentWidth(w);
  if(Math.abs(x - RRD_W_MIN) <= 7) return RRD_W_MIN;
  if(Math.abs(x - RRD_W_WIDE) <= 8) return RRD_W_WIDE;
  return x;
}
function rrdSyncCommentHeadUI(){
  var eb = $("rrdExpandBtn");
  if(eb){
    var narrow = rrdCommentWidth <= RRD_W_MIN;
    eb.innerHTML = icon(narrow ? "expand" : "compress", 15);
    eb.title = narrow ? "展开评论栏（可拖拽调宽）" : "收起评论栏（可拖拽调宽）";
    eb.setAttribute("aria-label", narrow ? "展开评论栏" : "收起评论栏");
  }
}
function rrdApplyCommentWidth(animate){
  var panel = $("rrdComments");
  if(!panel) return;
  if(animate){
    panel.classList.add("anim");
    void panel.offsetWidth;
    clearTimeout(rrdApplyCommentWidth._t);
    rrdApplyCommentWidth._t = setTimeout(function(){ panel.classList.remove("anim"); }, 240);
  }
  panel.style.width = rrdCommentWidth + "px";
  /* 「回到顶部」悬浮按钮按评论栏实际宽度避让，避免压住「发表评论」 */
  var split = $("reqDocSplit");
  if(split) split.style.setProperty("--rrd-cmt-w", rrdCommentWidth + "px");
  var rz = $("rrdResizer");
  if(rz){
    rz.setAttribute("aria-valuenow", String(rrdCommentWidth));
    var chip = rz.querySelector(".wchip");
    if(chip) chip.textContent = rrdCommentWidth + "px";
  }
  rrdSyncCommentHeadUI();
}
function rrdSetCommentWidth(w, animate, remember){
  rrdCommentWidth = rrdClampCommentWidth(w);
  if(remember){
    try{ localStorage.setItem("ds.rrdCommentWidth", String(rrdCommentWidth)); }catch(e){ /* 隐私模式忽略 */ }
  }
  rrdApplyCommentWidth(animate);
}
function rrdToggleCommentWidth(){
  rrdSetCommentWidth(rrdCommentWidth <= RRD_W_MIN ? RRD_W_WIDE : RRD_W_MIN, true, true);
}
/* 窄屏评论栏排在正文下方：用户点「评论」后把它带进视口并闪一下，
   否则看起来像点了没反应（正文可能有几千像素高） */
function rrdRevealComments(){
  var panel = $("rrdComments");
  if(!panel || panel.hidden) return;
  requestAnimationFrame(function(){
    if(!panel || panel.hidden) return;
    var sc = rrdScrollRoot();
    if(sc){
      var top = sc.scrollTop + panel.getBoundingClientRect().top - sc.getBoundingClientRect().top - (rrdStickyTopOffset() + 8);
      try{ sc.scrollTo({ top: Math.max(0, top), behavior: "smooth" }); }
      catch(e){ sc.scrollTop = Math.max(0, top); }
    }else{
      try{ panel.scrollIntoView({ behavior: "smooth", block: "start" }); }
      catch(e){ panel.scrollIntoView(); }
    }
    panel.classList.add("rrdc-reveal");
    setTimeout(function(){ panel.classList.remove("rrdc-reveal"); }, 1600);
  });
}
function toggleRrdComments(open, tab, remember){
  var panel = $("rrdComments");
  var box = $("reqDocReader");
  if(!panel || !box) return;
  rrdCommentsOpen = open == null ? !rrdCommentsOpen : !!open;
  panel.hidden = !rrdCommentsOpen;
  box.classList.toggle("with-comments", rrdCommentsOpen);
  document.body.classList.toggle("doc-cmt-open", rrdCommentsOpen);
  var topBtn = $("rrdCommentsBtn");
  if(topBtn) topBtn.setAttribute("aria-pressed", rrdCommentsOpen ? "true" : "false");
  if(remember !== false){
    try{ localStorage.setItem("ds.rrdCommentsOpen", rrdCommentsOpen ? "1" : "0"); }catch(e){ /* 隐私模式忽略 */ }
  }
  if(rrdCommentsOpen){
    rrdApplyCommentWidth(false);
    loadRrdComments();
    /* 用户主动打开（点按钮 / 通知深链）时才滚动；进入文档时按默认展开不打断阅读 */
    if(remember !== false && rrdIsNarrow()) rrdRevealComments();
  }
}
/* 权限说明改为标题旁「可见范围」chip 的浮层：不再占用评论侧栏的 tab */
function closeRrdPermPop(){
  var pop = $("rrdPermPop");
  if(pop){ pop.hidden = true; pop.remove(); }
  document.removeEventListener("mousedown", rrdPermPopOutside, true);
  document.removeEventListener("keydown", rrdPermPopEsc, true);
}
function rrdPermPopOutside(e){
  var pop = $("rrdPermPop");
  if(!pop || pop.hidden) return;
  if(pop.contains(e.target)) return;
  var chip = e.target.closest && e.target.closest("[data-rrd-perm]");
  if(chip) return;
  closeRrdPermPop();
}
function rrdPermPopEsc(e){ if(e.key === "Escape"){ closeRrdPermPop(); } }
function openRrdPermPop(docId, anchor){
  var existing = $("rrdPermPop");
  if(existing && !existing.hidden && existing.getAttribute("data-doc") === docId){
    closeRrdPermPop(); return;
  }
  closeRrdPermPop();
  var pop = document.createElement("div");
  pop.className = "rrd-perm-pop";
  pop.id = "rrdPermPop";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "文档可见范围与权限");
  pop.setAttribute("tabindex", "-1");
  pop.setAttribute("data-doc", docId);
  pop.innerHTML =
    '<div class="rrd-perm-head">' +
      '<span class="rrd-perm-head-t">可见范围与权限</span>' +
      '<button class="icon-btn sm x" type="button" aria-label="关闭"><span data-icon="close"></span></button>' +
    '</div>' +
    '<div class="rrd-perm-body" id="rrdPanePerm"></div>';
  document.body.appendChild(pop);
  renderRrdPerm(docId);
  UI.wireTooltips(pop);
  pop.querySelector(".rrd-perm-head .x").addEventListener("click", closeRrdPermPop);
  /* 浮层挂在 body 上，阅读页 #reqDocSplit 的点击委托收不到：本层自接管按钮 */
  pop.addEventListener("click", function(ev){
    var sd = ev.target.closest("[data-rrd-share-doc]");
    if(sd){
      var sdoc = reqDocById(sd.getAttribute("data-rrd-share-doc"));
      if(sdoc){ closeRrdPermPop(); openReqDocShare(sdoc.id, sdoc); }
      return;
    }
    var ve = ev.target.closest("[data-doc-vis-edit]");
    if(ve){ closeRrdPermPop(); openDocVisDialog(ve.getAttribute("data-doc-vis-edit")); }
  });
  /* 贴着 chip 下方展开，超出视口右侧时向左对齐；chip 已滚出视口时至少贴住上沿 */
  var r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
  if(r){
    var w = Math.min(380, window.innerWidth - 20);
    var left = Math.min(r.left, window.innerWidth - w - 10);
    pop.style.left = Math.max(10, left) + "px";
    pop.style.top = Math.max(10, r.bottom + 8) + "px";
    requestAnimationFrame(function(){
      if(pop.hidden) return;
      var h = pop.getBoundingClientRect().height;
      if(r.bottom + 8 + h > window.innerHeight - 10){
        pop.style.top = Math.max(10, window.innerHeight - h - 10) + "px";
      }
    });
  }
  /* 浮层挂 body：把焦点移进来，键盘用户能直接读到说明并用 Esc 关闭 */
  try{ pop.focus({ preventScroll: true }); }catch(e){ pop.focus(); }
  setTimeout(function(){
    document.addEventListener("mousedown", rrdPermPopOutside, true);
    document.addEventListener("keydown", rrdPermPopEsc, true);
  }, 0);
}
/* 权限说明（只读）：把后端派生权限口径讲清楚，不做任何授权操作。
   正文编辑 = 可见范围内的项目 / 空间可写者；删除·可见范围·发布 = 负责人 / 管理员；排序·建子文档 = 项目可写；分享 = 项目可写。 */
function renderRrdPerm(docId){
  var pane = $("rrdPanePerm");
  if(!pane) return;
  var doc = reqDocById(docId || rrdCommentsDocId);
  if(rrdDocDetail && rrdDocDetail.id === (docId || rrdCommentsDocId)) doc = rrdDocDetail;
  if(!doc){ pane.innerHTML = '<div class="perm-empty">文档尚未加载</div>'; return; }
  var role = currentRole();
  var privileged = role === "owner" || role === "admin";
  var me = rt.currentUser && rt.currentUser.id;
  var myName = (rt.currentUser && (rt.currentUser.displayName || rt.currentUser.username)) || "我";
  var owner = doc.ownerUserId;
  var ownerName = doc.owner || "—";
  var isOwner = !!(owner && me && String(owner) === String(me));
  var projWrite = canEditReq(doc.reqId);
  var canMut = canEditDoc(doc);
  var canBody = canEditDocBody(doc);
  var published = doc.publishedAt != null;
  var mineKind = canBody ? "edit" : "read";
  var myRole = docMemberRole(doc);
  var mineText = canMut
    ? (privileged ? "你可编辑正文，也可删除 / 调整可见范围 / 发布（空间管理员）"
      : isOwner ? "你可编辑正文，也可删除 / 调整可见范围 / 发布（你是负责人）"
      : "你可编辑正文；文档无负责人，删除 / 发布按项目可写放行")
    : canBody
      ? "你可编辑正文、标题与状态；删除 / 可见范围 / 发布需负责人 " + ownerName + " 或空间管理员"
      : myRole === "comment"
        ? "你可评论、回复与上传附件，但不能编辑正文（成员角色：可评论）"
        : myRole === "view"
          ? "你对此文档只有查看权限，不能评论或编辑正文（成员角色：仅查看）"
          : "你只读：你对该项目只有查看权限";
  var mineIcon = canBody ? icon("check", 14) : icon("lock", 14);
  var belong = doc.reqId ? "项目 · <b>" + esc(reqDocProjectName(doc.reqId)) + "</b>" : "空间级文档（不挂项目）";
  var visDoc = rrdDocDetail && rrdDocDetail.id === doc.id ? rrdDocDetail : doc;
  var vis = docVisOf(visDoc);
  var visCount = visDoc.memberCount || (visDoc.memberIds || []).length || 0;
  var visNames = (visDoc.memberIds || []).map(function(uid){
    var nm = docVisMemberName(uid) || uid;
    var rr = visDoc.memberRoles && visDoc.memberRoles[uid];
    return nm + (rr === "view" ? "（仅查看）" : rr === "comment" ? "（可评论）" : "（可编辑）");
  }).filter(Boolean);
  var visible = !published
    ? "草稿 → 仅 <b>负责人 + 管理员</b> 可见（发布后按可见范围生效）"
    : vis === "members"
      ? "已发布 · <b>指定成员（" + visCount + " 人）</b>" + (visNames.length ? "：" + esc(visNames.join("、")) : "")
      : vis === "personal"
        ? "已发布 · <b>仅自己</b>（仅负责人可见）"
        : "已发布 · <b>团队共享</b> → 能看到本项目的成员" + (visCount ? "（" + visCount + " 人）" : "");
  var visEdit = published && canMut
    ? ' <button class="btn sm ghost" type="button" data-doc-vis-edit="' + esc(doc.id) + '">调整</button>'
    : "";
  var editors = "指定成员按角色（可编辑 / 可评论 / 仅查看），并与项目能力取交集；负责人与空间管理员不受限";
  var managers = owner
    ? '<span class="perm-people"><span class="pers">' + icon("user", 12) + esc(ownerName) + '（负责人）</span><span class="pers">' + icon("shield", 12) + (vis === "team" ? '空间管理员' : '名单内管理员') + '</span></span>'
    : "项目 / 空间可写者（文档无负责人）";
  var reorder = "项目 / 空间内<b>非只读成员</b>（组织 / 新增，不改本文）";
  var shareNote = !projWrite
    ? "对外分享：已发布文档可由项目 / 空间可写者生成限时公开只读链接；你当前只读，不能管理链接。"
    : !published
      ? "对外分享：发布后才能生成限时公开只读链接。"
      : vis !== "team"
        ? "对外分享：不可用（仅团队共享档可生成公开链接）；改回团队共享后恢复。"
        : "对外分享：已发布文档可生成限时公开只读链接，可设置天数、密码、复制与访问次数。";
  var canShare = published && projWrite && vis === "team";
  var shareBtn = canShare
    ? ' <button class="btn sm ghost" type="button" data-rrd-share-doc="' + esc(doc.id) + '">' + icon("link", 12) + ' 分享链接</button>'
    : "";
  var note = privileged ? "空间管理员豁免创建人保护：可删除任何文档、调整可见范围与发布。"
    : isOwner ? "你是本文负责人：可删除、调整可见范围与发布；正文可见范围内的成员都能编辑。"
    : (!owner && canMut) ? "文档未设负责人：按项目 / 空间写权限放行删除与发布。"
    : canBody ? "项目成员可协作编辑正文；删除、调整可见范围与发布仍限负责人或空间管理员。"
    : "你对该项目只读：仅可查看与阅读。";
  if(published && vis !== "team"){
    note += " 可见范围文档对空间管理员同样生效：不在名单内即看不到本文，也不能编辑 / 删除。";
  }
  var catHtml = "";
  var cat = docCatById(doc.categoryId);
  if(cat){
    var catScope = cat.reqId || "";
    var catSpace = !catScope;
    var catManage = reqDocCatManageable(catScope);
    catHtml =
      '<div class="perm-sec" data-sec="cat">' +
        '<button class="perm-sec-head" type="button"><span class="caret">' + icon("down", 12) + '</span>所属分类 · ' + esc(cat.name) + '</button>' +
        '<div class="perm-sec-body"><div class="perm-cat">' +
          '<div class="cr">归属：<b>' + (catSpace ? "空间级分类" : "项目分类 · " + esc(reqDocProjectName(catScope))) + '</b></div>' +
          '<div class="cr">可维护：<b>' + (catSpace ? "仅空间主 / 管理员" : "项目可写者") + '</b>（新建子分类 / 重命名 / 删除）</div>' +
          '<div class="cr">我的权限：<b>' + (catManage ? "可维护" : "只读") + '</b></div>' +
        '</div></div>' +
      '</div>';
  }
  pane.innerHTML =
    '<div class="perm-sec" data-sec="doc">' +
      '<button class="perm-sec-head" type="button"><span class="caret">' + icon("down", 12) + '</span>当前文档 · ' + esc(doc.title) + '</button>' +
      '<div class="perm-sec-body">' +
        '<div class="perm-mine ' + mineKind + '">' + mineIcon + '<span><b>' + esc(myName) + '</b> · ' + esc(mineText) + '</span></div>' +
        '<div class="perm-row"><span class="k">归属</span><span class="v">' + belong + '</span></div>' +
        '<div class="perm-row"><span class="k">可见范围</span><span class="v">' + visible + visEdit + '</span></div>' +
        '<div class="perm-row"><span class="k">可编辑正文</span><span class="v">' + editors + '</span></div>' +
        '<div class="perm-row"><span class="k">可删除 / 发布</span><span class="v">' + managers + '</span></div>' +
        '<div class="perm-row"><span class="k">可排序 / 建子文档</span><span class="v">' + reorder + '</span></div>' +
        '<div class="perm-share"><div class="perm-note">' + shareNote + '</div>' + shareBtn + '</div>' +
        '<div class="perm-note">' + esc(note) + '</div>' +
      '</div>' +
    '</div>' + catHtml;
}
/* ---------- 文档可见范围：三档单选 + 成员名单（照用例分组口径，仅约束已发布） ---------- */

function ensureDocVisStyles(){
  if(document.getElementById("docVisStyles")) return;
  var st = document.createElement("style");
  st.id = "docVisStyles";
  st.textContent =
    ".doc-vis-chip{display:inline-block;margin-left:6px;padding:0 5px;border:1px solid var(--border);border-radius:4px;"
    + "background:var(--surface-sunken);font-size:10px;line-height:15px;font-weight:650;color:var(--text-3);vertical-align:1px;white-space:nowrap;}"
    + ".doc-vis-chip.members{background:var(--primary-soft);border-color:var(--primary-border);color:var(--primary-fg);}"
    + ".doc-vis-chip.personal{background:var(--warning-soft);border-color:var(--warning-border);color:var(--warning-fg);}"
    + ".doc-vis-picker{margin-top:10px;}"
    + ".doc-vis-who{max-height:210px;overflow:auto;display:flex;flex-direction:column;gap:2px;padding:6px 8px;"
    + "border:1px solid var(--border);border-radius:var(--r-md);background:var(--surface-sunken);}"
    + ".doc-vis-note{margin-top:6px;font-size:11.5px;line-height:1.55;color:var(--text-3);}"
    + ".doc-vis-locked{margin-top:8px;padding:8px 10px;border:1px dashed var(--border-strong);border-radius:var(--r-sm);"
    + "font-size:11.5px;line-height:1.55;color:var(--text-3);}"
    + ".doc-vis-row{gap:6px;cursor:default;}"
    + ".doc-vis-pick{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;cursor:pointer;}"
    + ".doc-vis-role{flex:0 0 auto;height:26px;padding:0 6px;border:1px solid var(--border);border-radius:var(--r-sm);"
    + "background:var(--surface);color:var(--text-2);font-size:11.5px;font-weight:600;cursor:pointer;}"
    + ".doc-vis-role:disabled{opacity:.45;cursor:not-allowed;}"
    + ".doc-vis-row .pp-opt-main{min-width:0;}"
    + ".doc-vis-role-note{margin-top:6px;font-size:11px;line-height:1.5;color:var(--text-3);}"
    + ".cs-vis-item.locked{opacity:.6;cursor:not-allowed;}"
    /* 新建弹窗的 .reqdoc-dlg-field 会把所有 input 套成文本框样式，这里把单选/复选/搜索框还原 */
    + ".reqdoc-dlg-field .cs-vis-item input:not([type=file])"
    + "{width:auto;height:auto;padding:0;border:0;border-radius:0;background:none;accent-color:var(--primary);flex:0 0 auto;margin-top:2px;}"
    /* Chromium 的复选框用 border/background 画框，不能清零，只缩到原生尺寸 */
    + ".reqdoc-dlg-field .cs-who-row input[type=checkbox]"
    + "{width:16px;height:16px;padding:0;margin:0;flex:0 0 auto;border-color:var(--border-strong);cursor:pointer;}"
    /* 弹窗里 input 的 background-color 会覆盖设计系统的 :checked 填充，这里显式补回 */
    + ".reqdoc-dlg-field .cs-who-row input[type=checkbox]:checked{background-color:var(--primary);border-color:var(--primary);"
    + "background-repeat:no-repeat;background-position:center;"
    + "background-image:url(\"data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 20 20' fill='none' stroke='white' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4.6 10.6l3.6 3.6 7.2-8'/%3E%3C/svg%3E\");}"
    + ".reqdoc-dlg-field .cs-who-search input:not([type=file]){width:auto;height:auto;padding:0;border:0;border-radius:0;background:none;accent-color:var(--primary);}";
  document.head.appendChild(st);
}
function docVisOf(o){
  var v = o && o.visibility;
  return v === "members" || v === "personal" ? v : "team";
}
function docVisName(v){ return DOC_VIS_META[docVisOf({ visibility: v })].name; }
/* 受限可见文档转工作项：评论正文和文档标题会复制进项目成员可见的描述，转换前必须提示 */
function reqDocTaskVisWarn(doc){
  var vis = docVisOf(doc);
  return vis === "team" ? ""
    : "注意：该文档可见范围为「" + docVisName(vis) + "」，评论正文和文档标题会写入项目成员可见的工作项描述。";
}
function docVisChip(d){
  if(!d || d.publishedAt == null) return "";
  var v = docVisOf(d);
  if(v === "team") return "";
  var n = d.memberCount || (d.memberIds || []).length || 0;
  return '<span class="doc-vis-chip ' + v + '" title="'
    + (v === "personal" ? "仅负责人可见" : "指定 " + n + " 人可见") + '">'
    + (v === "personal" ? "仅自己" : "指定 " + n + " 人") + '</span>';
}
/* 分类默认可见范围：只是新建文档时的默认值，不参与可见判定，也不改已有文档 */
function docCatDefaultChip(c){
  var v = docVisOf(c);
  if(v === "team") return "";
  var n = (c && (c.memberCount || (c.memberIds || []).length)) || 0;
  return '<span class="doc-vis-chip ' + v + '" title="分类默认：'
    + (v === "personal" ? "仅负责人可见" : "指定 " + n + " 人可见") + '；只影响之后新建的文档">'
    + (v === "personal" ? "默认仅自己" : "默认 " + n + " 人") + '</span>';
}
function docVisOptionsHTML(cur, lockedNarrow, name){
  cur = docVisOf({ visibility: cur });
  return '<div class="cs-vis" role="radiogroup" aria-label="可见范围">' + ["team", "members", "personal"].map(function(v){
    var meta = DOC_VIS_META[v];
    var locked = !!lockedNarrow && v !== "team";
    return '<label class="cs-vis-item' + (locked ? " locked" : "") + '"'
      + (locked ? ' title="仅文档负责人可将团队共享收窄"' : "") + '>'
      + '<input type="radio" name="' + name + '" value="' + v + '"'
      + (v === cur ? " checked" : "") + (locked ? " disabled" : "") + ' />'
      + '<span><b>' + meta.name + (v === "team" ? "（默认）" : locked ? "（仅负责人）" : "") + '</b>'
      + '<small>' + meta.desc + '</small></span></label>';
  }).join("") + '</div>';
}
function docVisPickerState(key){
  if(!docVisPickers[key]){
    docVisPickers[key] = { sel:{}, roles:{}, query:"", options:[], loading:false, error:"", reqId:null, seq:0 };
  }
  return docVisPickers[key];
}
function docVisKeyHasRoles(key){ return key === "newDoc" || key === "adjust"; }
function docVisRoleOptionsHTML(uid, role, disabled){
  var cur = role === "view" || role === "comment" ? role : "edit";
  return '<select class="doc-vis-role" data-vis-role="' + esc(uid) + '" aria-label="成员角色"' + (disabled ? " disabled" : "") + '>'
    + '<option value="edit"' + (cur === "edit" ? " selected" : "") + '>可编辑</option>'
    + '<option value="comment"' + (cur === "comment" ? " selected" : "") + '>可评论</option>'
    + '<option value="view"' + (cur === "view" ? " selected" : "") + '>仅查看</option>'
    + '</select>';
}
function docVisRolesPayload(key){
  var s = docVisPickerState(key);
  var out = {};
  Object.keys(s.sel).forEach(function(uid){
    var r = s.roles[uid];
    out[uid] = r === "view" || r === "comment" ? r : "edit";
  });
  return out;
}
function docVisPickerHTML(){
  return '<label class="cs-who-search">' + icon("search", 13)
    + '<input type="search" data-vis-q placeholder="搜索成员姓名 / 公司 / 岗位" aria-label="搜索可见成员" autocomplete="off" /></label>'
    + '<div class="doc-vis-who" data-vis-list role="group" aria-label="可见成员名单"></div>'
    + '<p class="doc-vis-note" data-vis-count></p>';
}
function docVisLoad(key, reqId, root){
  var s = docVisPickerState(key);
  if(s.reqId === reqId && (s.loading || s.options.length || s.error)){
    docVisPaint(key, root);
    return Promise.resolve(s.options);
  }
  s.reqId = reqId;
  s.loading = true;
  s.error = "";
  s.options = [];
  var seq = ++s.seq;
  docVisPaint(key, root);
  var wsId = rt.currentWs && rt.currentWs.id;
  var promise = !wsId ? Promise.resolve([])
    : !reqId ? Promise.resolve((rt.wsMembersCache || []).map(memberToOption))
    : loadProjectMembers(wsId, reqId).then(function(data){
      return ((data && data.members) || []).map(memberToOption);
    });
  return promise.then(function(opts){
    if(seq !== s.seq) return s.options;
    s.loading = false;
    s.options = (opts || []).filter(function(o){ return o.id; });
    docVisPaint(key, root);
    return s.options;
  }).catch(function(ex){
    if(seq !== s.seq) return s.options;
    s.loading = false;
    s.error = ex.message || "成员候选加载失败";
    docVisPaint(key, root);
    return s.options;
  });
}
function docVisCountText(key){
  return "已选 " + Object.keys(docVisPickerState(key).sel).length + " / " + DOC_VIS_MAX
    + " 人；至少选 1 人，负责人始终可见。";
}
function docVisPaint(key, root){
  if(!root) return;
  var s = docVisPickerState(key);
  var count = root.querySelector("[data-vis-count]");
  if(count) count.textContent = docVisCountText(key);
  var list = root.querySelector("[data-vis-list]");
  if(!list) return;
  if(s.loading){ list.innerHTML = '<div class="tl-empty">加载中…</div>'; return; }
  if(s.error){
    list.innerHTML = '<div class="tl-empty">' + esc(s.error)
      + ' <button class="btn sm ghost" type="button" data-vis-retry>重试</button></div>';
    return;
  }
  var opts = s.options.slice();
  var known = Object.create(null);
  opts.forEach(function(o){ known[o.id] = true; });
  Object.keys(s.sel).forEach(function(uid){
    if(!known[uid]) opts.push({ id: uid, name: "已不在本项目", company: "", role: "", missing: true });
  });
  var q = s.query.trim().toLowerCase();
  var rows = opts.filter(function(o){
    if(!q) return true;
    return (o.name + " " + (o.company || "") + " " + (o.role || "")).toLowerCase().indexOf(q) >= 0;
  });
  if(!rows.length){
    list.innerHTML = '<div class="tl-empty">' + (q
      ? "没有匹配的成员" : "没有可选的成员；请先在成员管理里邀请并授权") + '</div>';
    return;
  }
  list.innerHTML = rows.map(function(o){
    var on = !!s.sel[o.id];
    var sub = o.missing ? "已不在本项目，请移除" : optionSubText(o);
    var withRoles = docVisKeyHasRoles(key) && !o.missing;
    var inner = '<input type="checkbox" data-vis-uid="' + esc(o.id) + '"' + (on ? " checked" : "") + ' />'
      + avatarHTML(o.name)
      + '<span class="pp-opt-main">' + peopleNameHTML(o)
      + (o.missing ? '<span class="pp-opt-sub">' + esc(sub) + '</span>' : peopleSubHTML(o))
      + '</span>';
    if(withRoles){
      return '<div class="cs-who-row doc-vis-row' + (on ? " on" : "") + '" data-sub="' + esc(sub) + '" title="' + esc(sub) + '">'
        + '<label class="doc-vis-pick">' + inner + '</label>'
        + docVisRoleOptionsHTML(o.id, on ? s.roles[o.id] : "", !on)
        + '</div>';
    }
    return '<label class="cs-who-row' + (on ? " on" : "") + '" data-sub="' + esc(sub) + '" title="' + esc(sub) + '">'
      + inner
      + '</label>';
  }).join("");
}
function bindDocVisPicker(root, key){
  if(!root || root.dataset.visBound) return;
  root.dataset.visBound = "1";
  root.addEventListener("input", function(e){
    if(!e.target.closest("[data-vis-q]")) return;
    docVisPickerState(key).query = e.target.value || "";
    docVisPaint(key, root);
  });
  root.addEventListener("change", function(e){
    var roleSel = e.target.closest("[data-vis-role]");
    if(roleSel){
      var sRole = docVisPickerState(key), rUid = roleSel.getAttribute("data-vis-role");
      sRole.roles[rUid] = roleSel.value === "view" || roleSel.value === "comment" ? roleSel.value : "edit";
      return;
    }
    var box = e.target.closest("[data-vis-uid]");
    if(!box) return;
    var s = docVisPickerState(key), uid = box.dataset.visUid;
    if(box.checked){
      if(Object.keys(s.sel).length >= DOC_VIS_MAX){
        box.checked = false;
        toast("指定成员最多 " + DOC_VIS_MAX + " 人，请改用团队共享", "warn");
        return;
      }
      s.sel[uid] = true;
      if(docVisKeyHasRoles(key)) s.roles[uid] = s.roles[uid] || "edit";
    }else{
      delete s.sel[uid];
      delete s.roles[uid];
    }
    var row = box.closest(".cs-who-row");
    if(row){
      row.classList.toggle("on", box.checked);
      var rs = row.querySelector("[data-vis-role]");
      if(rs){
        rs.disabled = !box.checked;
        if(box.checked && !rs.value) rs.value = s.roles[uid] || "edit";
      }
    }
    var count = root.querySelector("[data-vis-count]");
    if(count) count.textContent = docVisCountText(key);
  });
  root.addEventListener("click", function(e){
    if(!e.target.closest("[data-vis-retry]")) return;
    var s = docVisPickerState(key);
    var reqId = s.reqId || "";
    s.reqId = null;
    docVisLoad(key, reqId, root);
  });
}
function newReqDocVisValue(){
  var el = document.querySelector('#newReqDocVis input[name="newDocVis"]:checked');
  return el ? el.value : "team";
}
function resetNewReqDocVis(){
  if(!$("newReqDocVis")) return;
  var s = docVisPickerState("newDoc");
  s.sel = {};
  s.roles = {};
  s.query = "";
  s.options = [];
  s.error = "";
  s.loading = false;
  s.reqId = null;
  s.seq++;
  newDocVisSeed = null;
  var q = $("newReqDocWho") && $("newReqDocWho").querySelector("[data-vis-q]");
  if(q) q.value = "";
  $("newReqDocVis").innerHTML = docVisOptionsHTML("team", false, "newDocVis");
  showEl($("newReqDocWhoField"), false);
  docVisPaint("newDoc", $("newReqDocWho"));
  renderNewDocVisHint();
  syncNewReqDocMoreSum();
}
function syncNewReqDocVis(){
  var vis = newReqDocVisValue();
  showEl($("newReqDocWhoField"), vis === "members");
  syncNewReqDocMoreSum();
  if(vis !== "members") return;
  var reqId = $("newReqDocProject") ? ($("newReqDocProject").value || "") : "";
  docVisLoad("newDoc", reqId, $("newReqDocWho"));
}
/* 选中分类后按分类默认预选档位与名单；用户仍可在弹窗里改，只影响这一篇 */
var newDocVisSeed = null;
function applyDocCatDefaultToNewDoc(){
  var cid = $("newReqDocCategory") ? $("newReqDocCategory").value : "";
  var c = cid ? docCatById(cid) : null;
  var vis = c ? docVisOf(c) : "team";
  var s = docVisPickerState("newDoc");
  s.sel = {};
  s.roles = {};
  s.error = "";
  s.reqId = null;
  s.seq++;
  ((c && c.memberIds) || []).forEach(function(uid){ s.sel[uid] = true; s.roles[uid] = "edit"; });
  newDocVisSeed = (c && vis !== "team")
    ? { name: c.name, vis: vis, dropped: 0 }
    : null;
  if($("newReqDocVis")) $("newReqDocVis").innerHTML = docVisOptionsHTML(vis, false, "newDocVis");
  showEl($("newReqDocWhoField"), vis === "members");
  renderNewDocVisHint();
  syncNewReqDocMoreSum();
  if(vis !== "members") return;
  var reqId = $("newReqDocProject") ? ($("newReqDocProject").value || "") : "";
  docVisLoad("newDoc", reqId, $("newReqDocWho")).then(pruneNewDocSeed);
}
/* 默认名单里已看不到该项目的人不带入（后端也会兜底过滤），避免一进弹窗就报错 */
function pruneNewDocSeed(){
  if(!newDocVisSeed) return;
  var s = docVisPickerState("newDoc");
  var known = Object.create(null);
  (s.options || []).forEach(function(o){ known[o.id] = true; });
  var dropped = 0;
  Object.keys(s.sel).forEach(function(uid){
    if(!known[uid]){ delete s.sel[uid]; delete s.roles[uid]; dropped++; }
  });
  newDocVisSeed.dropped = dropped;
  docVisPaint("newDoc", $("newReqDocWho"));
  renderNewDocVisHint();
  syncNewReqDocMoreSum();
}
function renderNewDocVisHint(){
  var el = $("newDocVisHint");
  if(!el) return;
  if(!newDocVisSeed){ el.hidden = true; el.textContent = ""; return; }
  var vis = newReqDocVisValue();
  var want = newDocVisSeed.vis === "personal" ? "仅自己"
    : "指定成员 " + Object.keys(docVisPickerState("newDoc").sel).length + " 人";
  el.hidden = false;
  el.textContent = "按分类「" + newDocVisSeed.name + "」默认：" + want
    + (vis === newDocVisSeed.vis ? "" : "；本文档将按你选的「" + docVisName(vis) + "」保存")
    + (newDocVisSeed.dropped ? "（" + newDocVisSeed.dropped + " 人已不在项目，未带入）" : "");
}
/* 新建弹窗：可见范围与成员名单注入「更多设置」挂载点，主流程只留名称/位置/起点 */
function ensureNewReqDocVisUI(){
  var form = document.querySelector("#dlgNewReqDoc .reqdoc-dlg-form");
  if(!form || $("newReqDocVisField")) return;
  ensureDocVisStyles();
  var mount = $("newReqDocVisMount") || form;
  var html = '<div class="reqdoc-dlg-field" id="newReqDocVisField">'
      + '<span>可见范围</span>'
      + '<div id="newReqDocVis"></div>'
      + '<small id="newDocVisHint" hidden style="color:var(--text-3);display:block;margin-top:4px;line-height:1.5;"></small>'
    + '</div>'
    + '<div class="reqdoc-dlg-field" id="newReqDocWhoField" hidden>'
      + '<span>可见成员</span>'
      + '<div class="cs-who" id="newReqDocWho">' + docVisPickerHTML() + '</div>'
      + '<small style="color:var(--text-3);display:block;margin-top:4px;">可为每位成员设置角色：可编辑 / 可评论 / 仅查看；草稿始终仅负责人与空间管理员可见，发布后才按可见范围生效。</small>'
    + '</div>';
  mount.insertAdjacentHTML("beforeend", html);
  $("newReqDocVis").innerHTML = docVisOptionsHTML("team", false, "newDocVis");
  $("newReqDocVis").addEventListener("change", function(){
    syncNewReqDocVis();
    renderNewDocVisHint();
  });
  bindDocVisPicker($("newReqDocWho"), "newDoc");
  $("newReqDocWho").addEventListener("change", syncNewReqDocMoreSum);
}
function docVisMemberName(uid){
  if(!uid) return "";
  var list = rt.wsMembersCache || [];
  for(var i = 0; i < list.length; i++){
    if(list[i].userId === uid) return list[i].displayName || list[i].username || uid;
  }
  return uid;
}
function refreshReqDocShareBtn(){
  var b = $("reqDocShare");
  if(!b) return;
  /* 入口常驻：发布态、可见范围与链接都在面板里处理，不再因范围受限而禁用 */
  var published = !!editingMeta.publishedAt;
  b.title = published
    ? "分享：只读链接、可见范围与通知成员"
    : "发布后项目成员可查看，也可以生成只读链接";
}
function applyDocVisResult(docId, updated){
  var v = docVisOf(updated);
  var n = (updated && updated.memberIds || []).length;
  [reqDocList, reqDocSearchList].forEach(function(list){
    if(!list) return;
    for(var i = 0; i < list.length; i++){
      if(list[i].id === docId){
        list[i].visibility = v;
        list[i].memberCount = n;
        if(updated.publishedAt) list[i].publishedAt = updated.publishedAt;
      }
    }
  });
  if(editingDocId === docId){
    editingMeta.visibility = v;
    editingMeta.memberIds = (updated && updated.memberIds || []).slice();
    editingMeta.memberRoles = updated && updated.memberRoles ? updated.memberRoles : null;
    refreshReqDocShareBtn();
  }
  /* 面板正开着这份文档时同步卡片与链接可用性，不要求用户关掉重开 */
  if(reqDocShareDocId && reqDocShareDocId === docId){
    reqDocShareMeta = updated;
    refreshReqDocSharePanel();
  }
  if(rrdDocDetail && rrdDocDetail.id === docId) rrdDocDetail = updated;
  if(splitDocId === docId && $("reqDocReader")) renderReqDocReader(updated);
  renderReqDocMode();
}
/* 阅读页发布：只给仍以草稿展示的负责人 / 管理员用；发布成功原位换「已发布」徽标，不重绘正文 */
function publishRrdDoc(docId, btn){
  var doc = rrdDocDetail && rrdDocDetail.id === docId ? rrdDocDetail : reqDocById(docId);
  if(!doc || doc.publishedAt != null) return;
  if(!canEditDoc(doc)){ toast("仅文档负责人或空间管理员可发布", "warn"); return; }
  var vis = docVisOf(doc);
  var cnt = (doc.memberIds && doc.memberIds.length) || doc.memberCount || 0;
  UI.showConfirm({
    title: "发布文档",
    msg: vis === "members"
      ? "发布后仅可见名单内的 " + cnt + " 人可查看；发布后仍可继续编辑。"
      : vis === "personal"
        ? "当前可见范围是「仅自己」，发布后其他人仍看不到；可发布后再到文档信息里调整可见范围。"
        : "发布后能看到本项目的成员都能查看这篇文档；发布后仍可继续编辑。",
    danger: false,
    okText: "发布"
  }).then(function(ok){
    if(!ok) return;
    btn.disabled = true;
    API.put("/api/req-docs/" + encodeURIComponent(docId) + "/publish", { published: true }).then(function(fresh){
      var at = (fresh && fresh.publishedAt) || new Date().toISOString();
      doc.publishedAt = at;
      [reqDocList, reqDocSearchList].forEach(function(list){
        if(!list) return;
        for(var i = 0; i < list.length; i++){
          if(list[i] && list[i].id === docId) list[i].publishedAt = at;
        }
      });
      if(rrdDocDetail && rrdDocDetail.id === docId){
        rrdDocDetail.publishedAt = at;
        if(fresh && fresh.visibility) rrdDocDetail.visibility = fresh.visibility;
        if(fresh && fresh.memberIds) rrdDocDetail.memberIds = fresh.memberIds;
      }
      if(editingDocId === docId && editingMeta) editingMeta.publishedAt = at;
      var chip = document.querySelector("#rrdBar .reqdoc-pub-chip, #reqDocReader .reqdoc-pub-chip");
      if(chip){
        chip.className = "reqdoc-pub-chip";
        chip.title = "已发布：按可见范围可查看";
        chip.innerHTML = icon("check", 13) + '已发布';
      }
      var b = document.querySelector("#rrdBar [data-rrd-publish], #reqDocReader [data-rrd-publish]");
      if(b && b.parentNode) b.parentNode.removeChild(b);
      renderReqDocMode();
      toast(vis === "members" ? "已发布，仅指定成员可见"
        : vis === "personal" ? "已发布，仅负责人可见"
        : "已发布，项目成员现在可以查看；仍可继续编辑", "fs");
    }).catch(function(ex){
      if(btn && btn.parentNode) btn.disabled = false;
      toast(ex.message || "发布失败", "bad");
    });
  });
}
function openDocVisDialog(docId){
  var doc = reqDocById(docId);
  if(!doc) return;
  if(!canEditDoc(doc)){ toast("仅文档负责人或空间管理员可调整可见范围", "warn"); return; }
  if(doc.publishedAt == null){ toast("草稿不按可见范围控制；发布后再调整", "warn"); return; }
  var detail = rrdDocDetail && rrdDocDetail.id === docId ? rrdDocDetail : null;
  var cur = docVisOf(detail || doc);
  var me = rt.currentUser && rt.currentUser.id;
  var ownerId = (detail && detail.ownerUserId) || doc.ownerUserId || "";
  /* 与后端同口径：团队共享收窄只允许文档负责人（负责人为空时回退项目可写） */
  var lockedNarrow = cur === "team" && !!ownerId && String(ownerId) !== String(me || "");
  ensureDocVisStyles();
  var s = docVisPickerState("adjust");
  s.sel = {};
  s.roles = {};
  var roleMap = (detail && detail.memberRoles) || doc.memberRoles || {};
  ((detail && detail.memberIds) || doc.memberIds || []).forEach(function(uid){
    s.sel[uid] = true;
    var r = roleMap[uid];
    s.roles[uid] = r === "view" || r === "comment" ? r : "edit";
  });
  s.query = "";
  s.options = [];
  s.error = "";
  s.loading = false;
  s.reqId = null;
  s.seq++;
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<div class="sheet sm">'
    + '<div class="sheet-head"><div><h2>调整可见范围</h2>'
      + '<div class="desc">' + esc(doc.title) + ' · 仅对已发布文档生效</div></div>'
      + '<button class="icon-btn sm" type="button" data-vis-x aria-label="关闭">' + icon("close", 14) + '</button></div>'
    + '<div class="sheet-body" style="padding:16px 20px">'
      + '<div id="docVisDlgOpts">' + docVisOptionsHTML(cur, lockedNarrow, "docVisDlg") + '</div>'
      + (lockedNarrow ? '<div class="doc-vis-locked">团队共享文档收窄到「指定成员 / 仅自己」需由文档负责人操作，避免其他成员突然看不到。</div>' : '')
      + '<div class="doc-vis-picker" id="docVisDlgWho" hidden><div class="cs-who">' + docVisPickerHTML() + '</div></div>'
      + '<p class="doc-vis-role-note">成员角色：可编辑（正文与标题）· 可评论（评论、回复、上传附件）· 仅查看。负责人与空间管理员不受成员角色限制。</p>'
      + '<p class="doc-vis-note">草稿始终仅负责人与空间管理员可见；公开分享链接仅团队共享档可用，收窄后已有链接自动撤销。</p>'
    + '</div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-vis-x>取消</button>'
      + '<button class="btn primary" type="button" data-vis-ok>保存</button></div>'
  + '</div>';
  document.body.appendChild(layer);
  var who = $("docVisDlgWho");
  bindDocVisPicker(who, "adjust");
  function syncWho(){
    var el = document.querySelector('#docVisDlgOpts input[name="docVisDlg"]:checked');
    var vis = el ? el.value : cur;
    showEl(who, vis === "members");
    if(vis === "members") docVisLoad("adjust", doc.reqId || "", who);
  }
  /* 遮罩点击 / Esc 也走同一收口：closeModal 的关闭钩子负责把动态节点移出 DOM */
  layer.__uiOnClose = function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); };
  function close(){ UI.closeModal(layer); }
  function send(btn, vis, members, memberRoles){
    btn.disabled = true;
    btn.textContent = "保存中…";
    API.put("/api/req-docs/" + encodeURIComponent(docId) + "/visibility",
      { visibility: vis, memberIds: members, memberRoles: vis === "members" ? (memberRoles || {}) : {} }).then(function(updated){
      close();
      applyDocVisResult(docId, updated);
      toast("可见范围已更新为「" + docVisName(vis) + "」", "fs");
    }).catch(function(ex){
      btn.disabled = false;
      btn.textContent = "保存";
      toast(ex.message || "调整失败", "bad");
    });
  }
  $("docVisDlgOpts").addEventListener("change", syncWho);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-vis-x]")){ close(); return; }
    var ok = e.target.closest("[data-vis-ok]");
    if(!ok || ok.disabled) return;
    var el = document.querySelector('#docVisDlgOpts input[name="docVisDlg"]:checked');
    var vis = el ? el.value : cur;
    var members = vis === "members" ? Object.keys(docVisPickerState("adjust").sel) : [];
    var memberRoles = vis === "members" ? docVisRolesPayload("adjust") : {};
    if(vis === "members" && !members.length){ toast("「指定成员」至少要选一位成员", "warn"); return; }
    if(cur === "team" && vis !== "team"){
      UI.showConfirm({
        title: "确认收窄可见范围", okText: "仍要收窄",
        msg: "收窄后，不在名单里的成员（含未列入名单的空间管理员）将立刻无法在列表、搜索和直链中访问本文；已有公开分享链接会同步撤销。"
      }).then(function(go){ if(go) send(ok, vis, members, memberRoles); });
      return;
    }
    send(ok, vis, members, memberRoles);
  });
  syncWho();
  UI.openModal(layer);
}
/* 分类默认可见范围：只影响之后在该分类新建的文档，不动已有文档，因此不需要收窄确认 */
function openDocCatVisDialog(catId){
  var c = docCatById(catId);
  if(!c) return;
  var scope = c.reqId || "";
  if(!reqDocCatManageable(scope)){
    toast(scope ? "你对该项目只有查看权限" : "空间级分类仅空间主或管理员可维护", "warn");
    return;
  }
  ensureDocVisStyles();
  var cur = docVisOf(c);
  var s = docVisPickerState("cat");
  s.sel = {};
  (c.memberIds || []).forEach(function(uid){ s.sel[uid] = true; });
  s.query = "";
  s.options = [];
  s.error = "";
  s.loading = false;
  s.reqId = null;
  s.seq++;
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<div class="sheet sm">'
    + '<div class="sheet-head"><div><h2>分类默认可见范围</h2>'
      + '<div class="desc">' + esc(c.name) + ' · 之后在该分类新建的文档按此预填，已有文档不变</div></div>'
      + '<button class="icon-btn sm" type="button" data-catvis-x aria-label="关闭">' + icon("close", 14) + '</button></div>'
    + '<div class="sheet-body" style="padding:16px 20px">'
      + '<div id="docCatVisOpts">' + docVisOptionsHTML(cur, false, "docCatVis") + '</div>'
      + '<div class="doc-vis-picker" id="docCatVisWho" hidden><div class="cs-who">' + docVisPickerHTML() + '</div></div>'
      + '<p class="doc-vis-note">只是新建时的默认值：改档位或名单都不会改变已有文档；每篇文档仍可在阅读页单独调整。</p>'
    + '</div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-catvis-x>取消</button>'
      + '<button class="btn primary" type="button" data-catvis-ok>保存</button></div>'
  + '</div>';
  document.body.appendChild(layer);
  var who = $("docCatVisWho");
  bindDocVisPicker(who, "cat");
  var okBtn = layer.querySelector("[data-catvis-ok]");
  function syncWho(){
    var el = layer.querySelector('#docCatVisOpts input[name="docCatVis"]:checked');
    var vis = el ? el.value : cur;
    showEl(who, vis === "members");
    if(vis === "members") docVisLoad("cat", scope, who);
  }
  layer.__uiOnClose = function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); };
  function close(){ UI.closeModal(layer); }
  $("docCatVisOpts").addEventListener("change", syncWho);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-catvis-x]")){ close(); return; }
    if(!e.target.closest("[data-catvis-ok]") || okBtn.disabled) return;
    var el = layer.querySelector('#docCatVisOpts input[name="docCatVis"]:checked');
    var vis = el ? el.value : cur;
    var members = vis === "members" ? Object.keys(docVisPickerState("cat").sel) : [];
    if(vis === "members" && !members.length){ toast("「指定成员」至少要选一位成员", "warn"); return; }
    okBtn.disabled = true;
    okBtn.textContent = "保存中…";
    API.put("/api/doc-categories/" + encodeURIComponent(catId) + "/visibility",
      { visibility: vis, memberIds: members }).then(function(){
      close();
      invalidateDocCategories();
      loadDocCategories(true).then(function(){
        if(activeView === "requirements") renderReqDocMode();
      });
      toast("分类默认可见范围已更新", "fs");
    }).catch(function(ex){
      okBtn.disabled = false;
      okBtn.textContent = "保存";
      toast(ex.message || "保存失败", "bad");
    });
  });
  syncWho();
  UI.openModal(layer);
}
/* ---------- 评论 AI：一键总结 / 逐条建议 ----------
   只读能力：总结与草稿都只回填当前页面，不写评论、不改解决状态、不自动发表。
   入口按能力注册表显示：没有配置模型或额度用完时按钮置灰并说明原因。 */
function cmtAiBlank(){
  return { summary:null, loading:false, error:"", hidden:false, ignored:{}, draftTag:false,
    instruction:"", reqOpen:false,
    timer:null, startedAt:0, ctrl:null };
}
function cmtAiGet(scope){
  var k = scope === "editor" ? "editor" : "reader";
  if(!cmtAiState[k]) cmtAiState[k] = cmtAiBlank();
  return cmtAiState[k];
}
function cmtAiReset(scope){
  var st = cmtAiGet(scope);
  if(st.timer){ clearInterval(st.timer); st.timer = null; }
  if(st.ctrl){ try{ st.ctrl.abort(); }catch(e){ /* 已结束 */ } }
  cmtAiState[scope === "editor" ? "editor" : "reader"] = cmtAiBlank();
}
function cmtAiScopeDoc(scope){
  return scope === "editor" ? editingDocId : rrdCommentsDocId;
}
function cmtAiIds(scope){
  return scope === "editor"
    ? { btn:"reqDocAiSummaryBtn", card:"reqDocAiCommentCard", input:"reqDocCommentInput", tag:"reqDocCommentDraftTag", list:"reqDocCommentList" }
    : { btn:"rrdAiSummaryBtn", card:"rrdAiCard", input:"rrdCommentInput", tag:"rrdDraftTag", list:"rrdCommentList" };
}
function cmtAiSummaryCap(){ return aiCapability("reqdoc.comment_summary"); }
function cmtAiAvailable(cap){ return !!(cap && cap.available !== false); }
function cmtAiCommentById(scope, id){
  var rows = scope === "editor" ? edCommentRows : rrdComments;
  var hit = null;
  function walk(c){
    if(hit) return;
    if(String(c.id) === String(id)){ hit = c; return; }
    (c.replies || []).forEach(walk);
  }
  (rows || []).forEach(walk);
  return hit;
}
/* 总结按钮：注册表未到时隐藏；有原因不可用时置灰并保留说明（点击给提示） */
function syncCmtAiSummaryBtn(scope){
  var btn = $(cmtAiIds(scope).btn);
  if(!btn) return;
  var cap = cmtAiSummaryCap();
  btn.hidden = !cap;
  if(!cap) return;
  var off = !cmtAiAvailable(cap);
  btn.disabled = off;
  btn.classList.toggle("is-off", off);
  var tip = off ? (cap.unavailableReason || "当前不可用")
    : ("AI 总结当前评论：结论、未决点、待办与风险" + (cap.remainingToday != null && cap.dailyLimit != null ? "（今日剩余 " + cap.remainingToday + " 次）" : ""));
  btn.title = tip;
  btn.setAttribute("data-tip", tip);
  btn.setAttribute("aria-label", off ? "AI 总结不可用" : "AI 总结评论");
}
function cmtAiElapsed(st){
  return Math.max(0, Math.round((Date.now() - st.startedAt) / 1000));
}
function cmtAiStartTimer(scope){
  var st = cmtAiGet(scope);
  if(st.timer) clearInterval(st.timer);
  st.timer = setInterval(function(){
    if(!st.loading){ clearInterval(st.timer); st.timer = null; return; }
    var ids = cmtAiIds(scope);
    var card = $(ids.card);
    var step = card && card.querySelector(".cmtai-step");
    if(step) step.textContent = cmtAiElapsed(st) + "s";
  }, 1000);
}
/* 补充要求：与后端一致，压成单行并截断 200 字；留空即原样重跑 */
var CMT_AI_REQ_MAX = 200;
var CMT_AI_REQ_CHIPS = ["结论更短，只留关键决定", "待办按负责人分组", "补上遗漏的结论", "围绕未决分歧整理"];
function cmtAiCleanReq(raw){
  var s = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
  return s.length > CMT_AI_REQ_MAX ? Array.from(s).slice(0, CMT_AI_REQ_MAX).join("").trim() : s;
}
function cmtAiReqTagHTML(scope){
  var st = cmtAiGet(scope);
  if(!st.instruction || st.reqOpen) return "";
  return '<div class="cmtai-reqtag"><span class="lb">本次要求</span>'
    + '<span class="tx" title="' + esc(st.instruction) + '">' + esc(st.instruction) + '</span>'
    + '<button type="button" class="lnk" data-cmtai-req-edit="1" data-cmtai-scope="' + scope + '">修改</button></div>';
}
function cmtAiReqBoxHTML(scope){
  var st = cmtAiGet(scope);
  var chips = CMT_AI_REQ_CHIPS.map(function(t, i){
    var on = st.instruction.indexOf(t) >= 0;
    return '<button type="button" class="chip' + (on ? " on" : "") + '" data-cmtai-req-chip="' + i + '" data-cmtai-scope="' + scope + '">' + esc(t) + '</button>';
  }).join("");
  return '<div class="cmtai-reqbox">'
    + '<div class="ttl">告诉 AI 这次怎么整理</div>'
    + '<textarea class="cmtai-req-input" maxlength="' + CMT_AI_REQ_MAX + '" rows="2" placeholder="例如：结论更短，只保留关键决定；待办按负责人分组">' + esc(st.instruction) + '</textarea>'
    + '<div class="cmtai-req-chips">' + chips + '</div>'
    + '<div class="cmtai-req-acts"><span class="hint">留空直接重跑 · Enter 提交</span>'
    + '<button type="button" class="ghost" data-cmtai-req-cancel="1" data-cmtai-scope="' + scope + '">取消</button>'
    + '<button type="button" class="go" data-cmtai-req-go="1" data-cmtai-scope="' + scope + '">重新总结</button>'
    + '</div></div>';
}
function cmtAiReqEchoHTML(scope, label){
  var st = cmtAiGet(scope);
  if(!st.instruction) return "";
  return '<div class="cmtai-req-echo"><span class="lb">' + esc(label) + '</span><span class="tx">' + esc(st.instruction) + '</span></div>';
}
function cmtAiReqBox(scope){
  var card = $(cmtAiIds(scope).card);
  return card ? card.querySelector(".cmtai-reqbox") : null;
}
function cmtAiSyncReqChips(box){
  if(!box) return;
  var input = box.querySelector(".cmtai-req-input");
  var val = input ? input.value : "";
  Array.prototype.forEach.call(box.querySelectorAll("[data-cmtai-req-chip]"), function(btn){
    var t = CMT_AI_REQ_CHIPS[parseInt(btn.getAttribute("data-cmtai-req-chip"), 10)] || "";
    btn.classList.toggle("on", !!t && val.indexOf(t) >= 0);
  });
}
function cmtAiToggleReqChip(scope, btn){
  var box = btn.closest(".cmtai-reqbox");
  var input = box && box.querySelector(".cmtai-req-input");
  if(!input) return;
  var text = CMT_AI_REQ_CHIPS[parseInt(btn.getAttribute("data-cmtai-req-chip"), 10)] || "";
  if(!text) return;
  var cur = cmtAiCleanReq(input.value);
  if(cur.indexOf(text) >= 0){
    cur = cur.replace(text, "").replace(/；+/g, "；").replace(/^[；\s]+|[；\s]+$/g, "");
  }else{
    cur = cmtAiCleanReq(cur ? cur + "；" + text : text);
  }
  input.value = cur;
  cmtAiSyncReqChips(box);
  try{ input.focus(); }catch(e){ /* 不可聚焦时忽略 */ }
}
function cmtAiSubmitReq(scope){
  var box = cmtAiReqBox(scope);
  var input = box && box.querySelector(".cmtai-req-input");
  runCmtAiSummary(scope, { instruction: input ? input.value : "" });
}
function cmtAiFocusReq(scope){
  var box = cmtAiReqBox(scope);
  var input = box && box.querySelector(".cmtai-req-input");
  if(!input) return;
  try{
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }catch(e){ /* 不可聚焦时忽略 */ }
}
function cmtAiWireReq(scope){
  var box = cmtAiReqBox(scope);
  if(!box) return;
  var input = box.querySelector(".cmtai-req-input");
  if(!input) return;
  input.addEventListener("input", function(){ cmtAiSyncReqChips(box); });
  input.addEventListener("keydown", function(e){
    if(e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    e.stopPropagation();
    cmtAiSubmitReq(scope);
  });
}
function cmtAiCardHTML(scope){
  var st = cmtAiGet(scope);
  if(st.hidden) return { html:"", hidden:true };
  var ids = cmtAiIds(scope);
  if(st.loading){
    var n = st.summary ? st.summary.commentCount : "";
    return { hidden:false, html:
      '<section class="cmtai-card loading" aria-live="polite">'
      + '<div class="cmtai-head"><span class="cmtai-ico">✦</span><div class="cmtai-title">正在总结评论</div><span class="sp"></span>'
      + '<button class="cmtai-x" type="button" data-cmtai-close="1" data-cmtai-scope="' + scope + '" title="关闭总结" aria-label="关闭总结">×</button></div>'
      + cmtAiReqEchoHTML(scope, "本次要求")
      + '<div class="cmtai-loading"><span class="spin"></span><span>'
      + (st.instruction ? "正在按你的要求重新总结评论…" : "正在阅读" + (n ? " " + n + " 条" : "") + "评论，整理结论与待办…")
      + '</span><span class="cmtai-step">' + cmtAiElapsed(st) + 's</span></div>'
      + '<div class="cmtai-hint">通常需要 10–30 秒；可以先继续阅读，结果回来会显示在这里。</div>'
      + '</section>' };
  }
  if(st.error){
    return { hidden:false, html:
      '<section class="cmtai-card error" role="alert">'
      + cmtAiReqEchoHTML(scope, "将沿用要求")
      + '<div class="cmtai-error"><span>' + esc(st.error) + '</span>'
      + '<span class="acts"><button type="button" data-cmtai-retry="1" data-cmtai-scope="' + scope + '">重试</button>'
      + '<button type="button" data-cmtai-close="1" data-cmtai-scope="' + scope + '">收起</button></span></div>'
      + '</section>' };
  }
  var s = st.summary;
  if(!s) return { html:"", hidden:true };
  var sub = "基于 " + s.commentCount + " 条评论 · " + s.unresolvedCount + " 条未解决"
    + (s.truncated ? " · 评论过多，只总结最近一部分" : "");
  var canWrite = scope === "editor" ? !roleReadOnly() : rrdCanWrite;
  var html =
    '<section class="cmtai-card' + (st.reqOpen ? " req-open" : "") + '" aria-label="AI 总结">'
    + '<div class="cmtai-head"><span class="cmtai-ico">✦</span>'
    + '<div><div class="cmtai-title">AI 总结</div><div class="cmtai-sub">' + esc(sub) + '</div></div>'
    + '<span class="sp"></span>'
    + '<button class="cmtai-x" type="button" data-cmtai-close="1" data-cmtai-scope="' + scope + '" title="关闭总结" aria-label="关闭总结">×</button></div>'
    + cmtAiReqTagHTML(scope);
  var body = "";
  if(s.decisions && s.decisions.length){
    body += '<div class="cmtai-sec"><h5><i></i>结论</h5><ul>' + s.decisions.map(function(d){
      return '<li>' + esc(d) + '</li>';
    }).join("") + '</ul></div>';
  }
  if(s.openIssues && s.openIssues.length){
    body += '<div class="cmtai-sec open"><h5><i></i>未决与分歧</h5><ul>' + s.openIssues.map(function(o){
      var who = (o.people || []).length ? '<span class="who">' + esc(o.people.join("、")) + '</span>' : "";
      return '<li>' + esc(o.text) + who + '</li>';
    }).join("") + '</ul></div>';
  }
  if((s.todos && s.todos.length) || (s.risks && s.risks.length)){
    body += '<div class="cmtai-sec todo"><h5><i></i>待办与风险</h5>';
    (s.todos || []).forEach(function(t, i){
      body += '<div class="cmtai-todo"><span class="tx">' + esc(t.text)
        + (t.owner ? '<em>' + esc(t.owner) + '</em>' : "") + '</span>'
        + (canWrite ? '<button class="cmtai-link" type="button" data-cmtai-task="todo" data-cmtai-idx="' + i + '" data-cmtai-scope="' + scope + '">转工作项</button>' : "")
        + '</div>';
    });
    (s.risks || []).forEach(function(r, i){
      body += '<div class="cmtai-todo"><span class="risk">风险</span><span class="tx">' + esc(r) + '</span>'
        + (canWrite ? '<button class="cmtai-link" type="button" data-cmtai-task="risk" data-cmtai-idx="' + i + '" data-cmtai-scope="' + scope + '">转工作项</button>' : "")
        + '</div>';
    });
    body += '</div>';
  }
  html += '<div class="cmtai-body">' + body + '</div>';
  if(st.reqOpen) html += cmtAiReqBoxHTML(scope);
  html += '<div class="cmtai-foot"><span class="src">生成于 ' + esc(String(s.asOf || "").slice(5)) + ' · 只读，不改文档与评论</span>'
    + '<span class="acts">'
    + '<button type="button" data-cmtai-copy="1" data-cmtai-scope="' + scope + '">复制</button>'
    + (canWrite ? '<button type="button" data-cmtai-draft="1" data-cmtai-scope="' + scope + '">转为评论草稿</button>' : "")
    + '<button type="button" data-cmtai-req-toggle="1" data-cmtai-scope="' + scope + '" aria-expanded="' + (st.reqOpen ? "true" : "false") + '">重新总结</button>'
    + '</span></div></section>';
  return { hidden:false, html:html };
}
function renderCmtAi(scope){
  var ids = cmtAiIds(scope);
  syncCmtAiSummaryBtn(scope);
  var box = $(ids.card);
  if(!box) return;
  var built = cmtAiCardHTML(scope);
  box.hidden = !!built.hidden;
  box.innerHTML = built.hidden ? "" : built.html;
  if(!built.hidden) cmtAiWireReq(scope);
}
/* 总结成功后刷新评论列表，让逐条建议出现在对应评论下 */
function cmtAiRerenderComments(scope){
  if(scope === "editor") renderEdComments();
  else renderRrdComments();
}
function cmtAiSugHTML(scope, c){
  var st = cmtAiGet(scope);
  if(!st.summary || c.resolved || st.ignored[c.id]) return "";
  var sug = (st.summary.suggestions || []).filter(function(x){ return String(x.commentId) === String(c.id); })[0];
  if(!sug) return "";
  var canComment = scope === "editor" ? reqDocCanComment : rrdCanComment;
  return '<div class="cmtai-sug"><span class="ico">✦</span>'
    + '<div class="tx"><b>AI 建议：</b>' + esc(sug.text) + '</div>'
    + '<div class="acts">'
    + (canComment ? '<button type="button" data-cmtai-sug-fill="' + esc(c.id) + '" data-cmtai-scope="' + scope + '">填入回复</button>' : "")
    + '<button type="button" class="ghost" data-cmtai-sug-ignore="' + esc(c.id) + '" data-cmtai-scope="' + scope + '">忽略</button>'
    + '</div></div>';
}
function cmtAiSummaryText(s){
  if(!s) return "";
  var lines = ["AI 总结 · " + (s.docTitle || "文档")];
  if(s.decisions && s.decisions.length){
    lines.push("", "结论：");
    s.decisions.forEach(function(d){ lines.push("- " + d); });
  }
  if(s.openIssues && s.openIssues.length){
    lines.push("", "未决与分歧：");
    s.openIssues.forEach(function(o){
      lines.push("- " + o.text + ((o.people || []).length ? "（" + o.people.join("、") + "）" : ""));
    });
  }
  if((s.todos && s.todos.length) || (s.risks && s.risks.length)){
    lines.push("", "待办与风险：");
    (s.todos || []).forEach(function(t){ lines.push("- 待办：" + t.text + (t.owner ? "（" + t.owner + "）" : "")); });
    (s.risks || []).forEach(function(r){ lines.push("- 风险：" + r); });
  }
  return lines.join("\n");
}
function cmtAiFillComposer(scope, text, replyCommentId, replyUserName){
  var ids = cmtAiIds(scope);
  if(scope !== "editor" && replyCommentId){
    /* 阅读侧栏回复改用评论下方的内联回复框：直接打开目标并带入草稿 */
    setRrdReplyTo(replyCommentId, replyUserName, text || "");
    return;
  }
  var input = $(ids.input);
  if(!input) return;
  if(replyCommentId){
    setReqDocReplyTo(replyCommentId, replyUserName);
  }else if(scope === "editor"){
    setReqDocReplyTo(null);
  }else{
    setRrdReplyTo(null);
  }
  input.value = text || "";
  cmtAiShowDraftTag(scope, !!text);
  input.focus();
  try{ input.setSelectionRange(input.value.length, input.value.length); }catch(e){ /* 不可聚焦时忽略 */ }
}
function cmtAiShowDraftTag(scope, on){
  var st = cmtAiGet(scope);
  st.draftTag = !!on;
  var tag = $(cmtAiIds(scope).tag);
  if(tag) tag.hidden = !st.draftTag;
}
function cmtAiClearDraftTag(scope){ cmtAiShowDraftTag(scope, false); }
function copyText(text, okMsg){
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){ toast(okMsg || "已复制", "fs"); })
      .catch(function(){ toast("复制失败，请手动选择复制", "warn"); });
  }else{
    toast("当前浏览器不支持一键复制，请手动选择复制", "warn");
  }
}
function runCmtAiSummary(scope, opts){
  var st = cmtAiGet(scope);
  var docId = cmtAiScopeDoc(scope);
  if(!docId || st.loading) return;
  var cap = cmtAiSummaryCap();
  if(cap && !cmtAiAvailable(cap)){ toast(cap.unavailableReason || "AI 总结当前不可用", "warn"); return; }
  var instruction = cmtAiCleanReq(opts && opts.instruction);
  st.instruction = instruction;
  st.reqOpen = false;
  st.loading = true;
  st.error = "";
  st.hidden = false;
  st.summary = null;
  st.startedAt = Date.now();
  st.ctrl = window.AbortController ? new AbortController() : null;
  renderCmtAi(scope);
  rrdAiCardScrollIntoView(scope);
  cmtAiStartTimer(scope);
  API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(docId) + "/comments/summary",
    instruction ? { instruction: instruction } : {}, st.ctrl ? st.ctrl.signal : null).then(function(d){
    if(!d) throw new Error("AI 没有返回总结，请重试一次");
    if(cmtAiScopeDoc(scope) !== docId) return;
    if(st.timer){ clearInterval(st.timer); st.timer = null; }
    st.loading = false;
    st.ctrl = null;
    st.summary = d;
    st.ignored = {};
    renderCmtAi(scope);
    cmtAiRerenderComments(scope);
  }).catch(function(ex){
    if(cmtAiScopeDoc(scope) !== docId) return;
    if(st.timer){ clearInterval(st.timer); st.timer = null; }
    st.loading = false;
    st.ctrl = null;
    if(ex && ex.aborted) return;
    st.error = ex && ex.message ? ex.message : "AI 服务暂时不可用，请稍后重试";
    renderCmtAi(scope);
  });
}
function rrdAiCardScrollIntoView(scope){
  var card = $(cmtAiIds(scope).card);
  if(!card) return;
  try{ card.scrollIntoView({ block:"nearest" }); }catch(e){ /* 旧浏览器忽略 */ }
}
/* 正在总结时关闭：中断请求；已完成的总结关闭只收起卡片，不改任何数据 */
function cmtAiCloseCard(scope){
  var st = cmtAiGet(scope);
  if(st.loading && st.ctrl){ try{ st.ctrl.abort(); }catch(e){ /* 已结束 */ } }
  if(st.timer){ clearInterval(st.timer); st.timer = null; }
  st.loading = false;
  st.ctrl = null;
  st.hidden = true;
  renderCmtAi(scope);
}
/* 两个页面的 AI 卡片/建议共用一套 data-cmtai-* 动作 */
function cmtAiHandleAction(el){
  var sc = el.getAttribute("data-cmtai-scope") === "editor" ? "editor" : "reader";
  if(el.hasAttribute("data-cmtai-close")){ cmtAiCloseCard(sc); return true; }
  if(el.hasAttribute("data-cmtai-retry")){ runCmtAiSummary(sc, { instruction: cmtAiGet(sc).instruction }); return true; }
  if(el.hasAttribute("data-cmtai-req-toggle")){
    var stt = cmtAiGet(sc);
    stt.reqOpen = !stt.reqOpen;
    renderCmtAi(sc);
    if(stt.reqOpen) cmtAiFocusReq(sc);
    return true;
  }
  if(el.hasAttribute("data-cmtai-req-edit")){
    cmtAiGet(sc).reqOpen = true;
    renderCmtAi(sc);
    cmtAiFocusReq(sc);
    return true;
  }
  if(el.hasAttribute("data-cmtai-req-cancel")){
    cmtAiGet(sc).reqOpen = false;
    renderCmtAi(sc);
    return true;
  }
  if(el.hasAttribute("data-cmtai-req-go")){ cmtAiSubmitReq(sc); return true; }
  if(el.hasAttribute("data-cmtai-req-chip")){ cmtAiToggleReqChip(sc, el); return true; }
  if(el.hasAttribute("data-cmtai-copy")){
    copyText(cmtAiSummaryText(cmtAiGet(sc).summary), "已复制总结");
    return true;
  }
  if(el.hasAttribute("data-cmtai-draft")){
    var text = cmtAiSummaryText(cmtAiGet(sc).summary);
    if(!text) return true;
    cmtAiFillComposer(sc, text);
    toast("已填入评论框，可修改后发表", "fs");
    return true;
  }
  if(el.hasAttribute("data-cmtai-sug-fill")){
    cmtAiUseSuggestion(sc, el.getAttribute("data-cmtai-sug-fill"));
    return true;
  }
  if(el.hasAttribute("data-cmtai-sug-ignore")){
    cmtAiIgnoreSuggestion(sc, el.getAttribute("data-cmtai-sug-ignore"));
    return true;
  }
  if(el.hasAttribute("data-cmtai-task")){
    cmtAiTodoToTask(sc, el.getAttribute("data-cmtai-task"), el.getAttribute("data-cmtai-idx"));
    return true;
  }
  return false;
}
function cmtAiUseSuggestion(scope, commentId){
  var st = cmtAiGet(scope);
  var sug = ((st.summary && st.summary.suggestions) || []).filter(function(x){ return String(x.commentId) === String(commentId); })[0];
  if(!sug) return;
  var c = cmtAiCommentById(scope, commentId);
  cmtAiFillComposer(scope, sug.text, commentId, c ? c.userName : "");
}
function cmtAiIgnoreSuggestion(scope, commentId){
  var st = cmtAiGet(scope);
  st.ignored[commentId] = true;
  cmtAiRerenderComments(scope);
}
function cmtAiTodoToTask(scope, kind, idx){
  var st = cmtAiGet(scope);
  var s = st.summary;
  if(!s) return;
  var text = "", owner = "", commentId = "";
  if(kind === "risk"){
    text = (s.risks || [])[Number(idx)] || "";
  }else{
    var todo = (s.todos || [])[Number(idx)];
    if(todo){ text = todo.text || ""; owner = todo.owner || ""; commentId = todo.commentId || ""; }
  }
  if(!text) return;
  var docId = cmtAiScopeDoc(scope);
  var doc = docId ? reqDocById(docId) : null;
  var reqId = doc && doc.reqId ? doc.reqId : "";
  if(reqId && !canEditReq(reqId)){ toast("你对该项目只有查看权限，无法创建工作项", "warn"); return; }
  if(doc && !reqId && roleReadOnly()){ toast("你对该空间只有查看权限，无法创建工作项", "warn"); return; }
  var visWarn = doc ? reqDocTaskVisWarn(doc) : "";
  function convert(projectId){
    var targetReqId = reqId || projectId || "";
    var ask = projectId ? Promise.resolve(true)
      : UI.showConfirm({ title: "转为工作项", msg: "把这条" + (kind === "risk" ? "风险" : "待办") + "转为待办工作项？"
          + (visWarn ? "<br><br>" + visWarn : ""), okText: "转为工作项" });
    ask.then(function(ok){
      if(!ok) return;
      var req = commentId
        ? API.post("/api/req-docs/" + encodeURIComponent(docId) + "/comments/" + encodeURIComponent(commentId) + "/to-task"
            + (projectId ? "?reqId=" + encodeURIComponent(projectId) : ""))
        : API.post("/api/tasks", {
            title: text.slice(0, 120),
            description: text,
            boardColumn: "backlog",
            reqId: targetReqId || null,
            reqDocId: docId
          });
      req.then(function(task){
        toast("已创建工作项「" + ((task && task.title) || text) + "」", "fs");
        if(scope === "reader"){
          loadRrdComments();
          loadRrdCommentCount(docId);
          if(rrdRelBoxLoaded(docId)) loadReqDocTasks(docId, { list: $("rrdRelTasks"), count: $("rrdRelTaskCount"), reader: true });
        }else{
          loadReqDocComments(docId);
        }
      }).catch(function(ex){ toast(ex.message || "转工作项失败", "bad"); });
    });
  }
  if(reqId) convert("");
  else openReqDocTaskProjectDialog(convert, visWarn);
}
/* 评论条数角标：单独走 counts 接口，一次轻量请求，不拉评论正文 */
function loadRrdCommentCount(docId){
  if(!docId) return;
  API.get("/api/req-docs/" + encodeURIComponent(docId) + "/comments/counts").then(function(c){
    if(rrdCommentsDocId !== docId) return;
    var n = (c && c.total) || 0;
    reqDocApplyCommentCount(docId, n, (c && c.unresolved) || 0);
    var badge = $("rrdCommentsBadge");
    if(badge){
      badge.hidden = !n;
      badge.textContent = n ? (n > 99 ? "99+" : String(n)) : "";
    }
    var btn = $("rrdCommentsBtn");
    if(btn){
      var act = rrdCommentActTip(rrdDocDetail);
      var tip = n ? "评论（" + n + " 条）· " + act : "评论 · " + act;
      btn.setAttribute("data-tip", tip);
      btn.setAttribute("aria-label", n ? "评论（" + n + " 条）" : "评论");
    }
  }).catch(function(){ /* 计数失败不打扰阅读 */ });
}
function rrdReplyBoxHTML(c){
  var name = c.userName || "";
  var ph = "回复 " + (name || "评论") + "… 输入 @ 可提及成员；截图可直接粘贴";
  return '<div class="rrdc-reply" id="rrdcReplyBox" data-rrd-reply-box="' + esc(c.id) + '">'
    + '<div class="cmtai-draft-tag" id="rrdReplyDraftTag"' + (rrdReplyAiDraft ? '' : ' hidden') + '>✦ AI 草稿 · 可修改后回复</div>'
    + '<textarea class="rrdc-edit-input rrdc-reply-input" id="rrdcReplyInput" rows="2" maxlength="1000"'
      + ' aria-label="回复 ' + esc(name) + '" placeholder="' + esc(ph) + '">' + esc(rrdReplyDraft || "") + '</textarea>'
    + '<div class="comment-attach-chips" id="rrdReplyFiles" hidden></div>'
    + '<div class="rrdc-edit-acts rrdc-reply-acts">'
      + '<span class="rrdc-edit-tip">Ctrl/⌘ + Enter</span>'
      + '<input type="file" id="rrdReplyFileInput" class="rrdc-file" multiple accept="' + attachmentAccept() + '" hidden>'
      + '<button class="btn sm soft" type="button" data-rrd-reply-attach title="添加附件；截图也可以直接粘贴">' + icon("clip", 12) + ' 附件</button>'
      + '<button class="btn sm ghost" type="button" data-rrd-reply-cancel>取消</button>'
      + '<button class="btn sm primary" type="button" data-rrd-reply-send>回复</button>'
    + '</div>'
    + '</div>';
}
function renderRrdCommentThread(c, hideQuote, depth){
  depth = depth || 0;
  var html = renderRrdCommentItem(c, depth > 0, hideQuote, depth);
  var replies = c.replies || [];
  if(replies.length){
    var open = !!rrdReplyThreadsOpen[c.id];
    /* 回复超过 2 条默认只露最新一条，其余收进展开按钮 */
    var shown = (open || replies.length <= 2) ? replies : replies.slice(-1);
    html += '<div class="reqdoc-comment-replies' + (depth >= 1 ? ' is-deep' : '') + '">';
    shown.forEach(function(r){ html += renderRrdCommentThread(r, false, depth + 1); });
    html += '</div>';
    if(replies.length > 2){
      html += '<button type="button" class="rrdc-more" data-rrd-replies-toggle="' + esc(c.id) + '">'
        + (open ? '收起回复' : '展开其余 ' + (replies.length - 1) + ' 条回复') + '</button>';
    }
  }
  var isEditing = rrdCommentEditingId != null && String(rrdCommentEditingId) === String(c.id);
  if(rrdReplyTo != null && String(rrdReplyTo) === String(c.id) && !isEditing) html += rrdReplyBoxHTML(c);
  return html;
}
function renderRrdCommentItem(c, isReply, hideQuote, depth){
  depth = depth || 0;
  var isEditing = rrdCommentEditingId != null && String(rrdCommentEditingId) === String(c.id);
  var resolvedBadge = c.resolved ? '<span class="reqdoc-resolved-badge">已解决</span>' : '';
  var taskChip = c.taskId ? '<span class="reqdoc-comment-tasklink">已转工作项</span>' : '';
  /* 多轮回复：任意层级都可再回复；解决只在顶层，避免子树各自一套状态 */
  var canReply = rrdCanComment,
      canResolve = rrdCanWrite && !isReply,
      canToTask = rrdCanWrite && !c.taskId;
  /* 低频操作收进「更多」菜单：提醒 / 编辑 / 删除；回复、解决与转工作项留在卡片操作区 */
  var more = '';
  if(!isEditing){
    if(rrdDocDetail && rrdDocDetail.id) more += '<button class="menu-item" type="button" data-rrd-remind-comment="' + esc(c.id) + '">' + icon("clock", 14) + '提醒我</button>';
    if(c.editable) more += '<button class="menu-item" type="button" data-rrd-edit-comment="' + esc(c.id) + '">' + icon("edit", 14) + '编辑</button>';
    if(c.deletable) more += '<button class="menu-item danger" type="button" data-rrd-del-comment="' + esc(c.id) + '">' + icon("trash", 14) + '删除</button>';
  }
  var actions = '';
  if(!isEditing && (canReply || canResolve || canToTask)){
    actions = '<div class="reqdoc-comment-actions-r">';
    if(canReply) actions += '<button class="btn sm soft" type="button" data-rrd-reply-comment="' + esc(c.id) + '" data-rrd-reply-user="' + esc(c.userName || "") + '">回复</button>';
    if(canResolve) actions += '<button class="btn sm soft' + (c.resolved ? '' : ' is-ok') + '" type="button" data-rrd-resolve-comment="' + esc(c.id) + '" data-resolved="' + (c.resolved ? "1" : "0") + '">' + (c.resolved ? '重新打开' : '解决') + '</button>';
    if(canToTask) actions += '<button class="btn sm soft" type="button" data-rrd-totask-comment="' + esc(c.id) + '">转工作项</button>';
    actions += '</div>';
  }
  var bodyHtml = isEditing
    ? '<div class="rrdc-edit">'
      + '<textarea class="rrdc-edit-input" id="rrdcEditInput" maxlength="1000" aria-label="编辑评论">' + esc(c.content) + '</textarea>'
      + '<div class="rrdc-edit-acts">'
      + '<span class="rrdc-edit-tip">Ctrl/⌘ + Enter 保存</span>'
      + '<button class="btn sm ghost" type="button" data-rrd-edit-cancel="' + esc(c.id) + '">取消</button>'
      + '<button class="btn sm primary" type="button" data-rrd-edit-save="' + esc(c.id) + '">保存</button>'
      + '</div></div>'
    : '<div class="reqdoc-comment-body">' + esc(c.content) + '</div>';
  var timeText = esc(fmtTs(c.createdAt) || "—") + (c.editedAt ? ' · 已编辑' : '');
  /* 引用块一律允许定位：即使旧评论没有坐标锚点，只要能匹配到正文文本就跳转 */
  return '<div class="reqdoc-comment-item' + (isReply ? ' is-reply' : '') + (c.resolved ? ' is-resolved' : '') + '" data-rrd-comment-id="' + esc(c.id) + '">'
    + '<div class="reqdoc-comment-head">'
    +   avatarHTML(c.userName || "—", "rrdc-av")
    +   '<span class="reqdoc-comment-user">' + esc(c.userName || "—") + '</span>'
    +   '<span class="reqdoc-comment-time" title="' + esc(c.editedAt ? "创建于 " + (fmtTs(c.createdAt) || "") : "") + '">' + timeText + '</span>'
    +   (resolvedBadge || taskChip ? '<span class="rrdc-badges">' + resolvedBadge + taskChip + '</span>' : '')
    +   (more
          ? '<span class="rrdc-more-wrap">'
            + '<button class="rrdc-more" type="button" data-rrd-cmenu="' + esc(c.id) + '" aria-haspopup="menu" aria-expanded="false" aria-label="更多操作">' + icon("more", 14) + '</button>'
            + '<div class="menu rrdc-cmenu" id="rrdcMenu-' + esc(c.id) + '" hidden>' + more + '</div>'
            + '</span>'
          : '')
    + '</div>'
    + (!hideQuote && c.quoteText ? docQuoteHTML(c.quoteText, rrdDocDetail && rrdDocDetail.format === "sheet", c.id, true, rrdQuoteStates[c.id]) : '')
    + bodyHtml
    + (isEditing ? '' : rrdCommentAttachmentsHTML(c.attachments))
    + (isEditing ? '' : cmtAiSugHTML("reader", c))
    + (isEditing ? '' : '<div class="rrdc-foot">' + rrdReactionsHTML(c) + actions + '</div>' + rrdReactShelfHTML(c))
    + '</div>';
}
/* 表情回应：已有回应用小胶囊显示计数，末尾「＋」展开固定表情集 */
function rrdReactionsHTML(c){
  var list = c.reactions || [];
  var chips = list.map(function(r){
    var who = (r.userNames || []).join("、");
    return '<button type="button" class="rrdc-react' + (r.mine ? ' is-mine' : '') + '"'
      + ' data-rrd-react-comment="' + esc(c.id) + '" data-rrd-react-emoji="' + esc(r.emoji) + '"'
      + ' title="' + esc(who || "回应") + (r.mine ? "（含你）" : "") + '">'
      + esc(r.emoji) + '<span class="n">' + r.count + '</span></button>';
  }).join("");
  var add = '<button type="button" class="rrdc-react-add" data-rrd-react-add="' + esc(c.id) + '"'
    + ' aria-expanded="false" aria-label="添加表情回应" title="添加表情回应">＋</button>';
  return '<div class="rrdc-reacts">' + chips + add + '</div>';
}
/* 表情面板：整行在卡片底部展开（就地占位），不用浮层，避免遮盖下一条评论 */
function rrdReactShelfHTML(c){
  return '<div class="rrdc-react-shelf" id="rrdcShelf-' + esc(c.id) + '" hidden>'
    + RRD_REACTIONS.map(function(e){
        return '<button type="button" data-rrd-react-comment="' + esc(c.id) + '" data-rrd-react-emoji="' + esc(e) + '" title="回应 ' + e + '">' + e + '</button>';
      }).join("")
    + '</div>';
}
/* 评论是否与我相关：主评论或任一回复 @ 了我（id 可能是数字或字符串，统一按字符串比） */
function rrdHasMention(c, uid){
  return (c.mentionUserIds || []).some(function(x){ return String(x) === String(uid); });
}
function rrdMentionedToMe(c, uid){
  if(!uid) return false;
  if(rrdHasMention(c, uid)) return true;
  return (c.replies || []).some(function(r){ return rrdHasMention(r, uid); });
}
function rrdFilterEmptyHTML(){
  if(rrdCommentFilter === "unresolved") return UI.colEmpty("没有未解决的评论", "check", "已解决的评论在「全部」里查看");
  if(rrdCommentFilter === "mine") return UI.colEmpty("没有提到你的评论", "user", "@你的评论会收在这里");
  return UI.colEmpty("还没有评论", "inbox", rrdCommentEmptyHint(rrdDocDetail));
}
function rrdSyncFilterBar(unresolvedN, totalN, mineN){
  var bar = $("rrdcFilter");
  if(!bar) return;
  var counts = { unresolved: unresolvedN, all: totalN, mine: mineN };
  var staleN = 0;
  rrdComments.forEach(function(c){
    if(!c.resolved && rrdQuoteStates[c.id] === "missing") staleN++;
  });
  var btns = bar.querySelectorAll("[data-rrd-cfilter]");
  for(var i = 0; i < btns.length; i++){
    var k = btns[i].getAttribute("data-rrd-cfilter");
    btns[i].setAttribute("aria-pressed", k === rrdCommentFilter ? "true" : "false");
    var slot = btns[i].querySelector(".n");
    if(slot) slot.textContent = counts[k] ? String(counts[k]) : "";
    if(k === "unresolved"){
      btns[i].title = staleN ? ("共 " + counts[k] + " 条未解决，其中 " + staleN + " 条引用已失效") : "";
    }
  }
  var sbtns = bar.querySelectorAll("[data-rrd-csort]");
  for(var j = 0; j < sbtns.length; j++){
    sbtns[j].setAttribute("aria-pressed", sbtns[j].getAttribute("data-rrd-csort") === rrdCommentSort ? "true" : "false");
  }
}
/* 按引用文本归组：同一段的讨论放在一起，无引用的文档级评论排最后。
   组顺序随排序方式：position（默认跟随正文位置，与正文滚动一致）或
   time（按组内最新主评论时间倒序，组内仍是讨论先后） */
function rrdCommentGroups(list){
  var groups = [], map = {};
  list.forEach(function(c){
    var q = (c.quoteText || "").trim();
    var key = q || "__doc__";
    var g = map[key];
    if(!g){ g = { key: key, quote: q, items: [], start: null }; map[key] = g; groups.push(g); }
    g.items.push(c);
    if(g.start == null && c.quoteStart != null && !isNaN(Number(c.quoteStart))) g.start = Number(c.quoteStart);
  });
  groups.forEach(function(g){
    /* 文档级评论（无引用）按最新在前；引用组内仍按讨论先后（旧→新）*/
    var desc = g.key === "__doc__";
    g.items.sort(function(a, b){
      var ta = a.createdAt ? (Date.parse(a.createdAt) || 0) : 0;
      var tb = b.createdAt ? (Date.parse(b.createdAt) || 0) : 0;
      return desc ? (tb - ta) : (ta - tb);
    });
  });
  var latestOf = function(g){
    var t = 0;
    g.items.forEach(function(c){
      var v = c.createdAt ? (Date.parse(c.createdAt) || 0) : 0;
      if(v > t) t = v;
    });
    return t;
  };
  var posRank = function(g){ return g.key === "__doc__" ? 2 : (g.start == null ? 1 : 0); };
  groups.sort(function(a, b){
    if(rrdCommentSort === "time"){
      var diff = latestOf(b) - latestOf(a);
      if(diff) return diff;
    }
    var ra = posRank(a);
    var rb = posRank(b);
    if(ra !== rb) return ra - rb;
    if(ra === 0) return a.start - b.start;
    return 0;
  });
  return groups;
}
function rrdRenderCommentGroup(g){
  var multi = g.items.length > 1;
  /* 同一引用多条评论：组头承载引用片段并可回正文定位，卡片里不再重复引用块 */
  var hideQuote = multi && !!g.quote;
  var html = '<div class="rrdc-grp">';
  if(hideQuote){
    var anchor = g.items.filter(function(c){ return c.quoteStart != null; })[0] || g.items[0];
    var anchorState = rrdQuoteStates[anchor.id] || "";
    var headCls = "rrdc-grp-head" + (anchorState === "missing" ? " is-stale" : (anchorState === "multi" ? " is-multi" : ""));
    var headAttr = anchorState === "missing"
      ? ' title="原句已从正文删除"'
      : (anchorState === "multi"
        ? ' data-rrd-quote-multi="' + esc(anchor.id) + '" title="正文中有多处相同文字，点击选择位置"'
        : ' data-rrd-quote-comment="' + esc(anchor.id) + '" title="定位到正文对应位置"');
    html += '<button type="button" class="' + headCls + '"' + headAttr + '>'
      + '<span class="q">' + esc(g.quote) + '</span><span class="n">' + g.items.length + ' 条</span>'
      + (anchorState === "missing" ? '<span class="qc-stale">引用已失效</span>' : '') + '</button>';
  }
  html += '<div class="rrdc-grp-body' + (multi && g.quote ? ' has-rail' : '') + '">';
  g.items.forEach(function(c){ html += renderRrdCommentThread(c, hideQuote); });
  html += '</div></div>';
  return html;
}
function rrdRenderCommentGroups(list){
  return rrdCommentGroups(list).map(rrdRenderCommentGroup).join("");
}
/* 引用失效的评论不删除、不自动解决，收进单独折叠组：讨论还在，只是正文里找不到位置 */
function rrdStaleSectionHTML(list){
  if(!list.length) return "";
  return '<div class="rrdc-stale">'
    + '<button type="button" class="rrdc-stale-head" data-rrd-stale-toggle aria-expanded="' + (rrdStaleOpen ? "true" : "false") + '">'
    + '<span class="caret">' + icon("down", 12) + '</span><span class="t">引用已失效</span><span class="n">' + list.length + '</span>'
    + '<span class="hint">原句已从正文删除</span></button>'
    + '<div class="rrdc-stale-body"' + (rrdStaleOpen ? "" : " hidden") + '>'
    + rrdRenderCommentGroups(list)
    + '</div></div>';
}
function renderRrdComments(){
  var list = $("rrdCommentList");
  if(!list) return;
  if(rrdCommentEditingId != null){
    /* 编辑框每次重渲染后重新聚焦，并把光标放到末尾 */
    requestAnimationFrame(function(){
      var ta = $("rrdcEditInput");
      if(!ta) return;
      ta.focus();
      try{ ta.setSelectionRange(ta.value.length, ta.value.length); }catch(e){ /* 忽略 */ }
      ta.addEventListener("keydown", function(ev){
        if(ev.isComposing || ev.keyCode === 229) return;
        if(ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)){ ev.preventDefault(); saveRrdCommentEdit(rrdCommentEditingId); }
        else if(ev.key === "Escape"){ ev.preventDefault(); cancelRrdCommentEdit(); }
      });
    });
  }
  var uid = rt.currentUser && rt.currentUser.id;
  var unresolvedN = 0, mineN = 0;
  rrdComments.forEach(function(c){
    if(!c.resolved) unresolvedN++;
    if(rrdMentionedToMe(c, uid)) mineN++;
  });
  rrdSyncFilterBar(unresolvedN, rrdComments.length, mineN);
  var chip = $("rrdCommentsUnres");
  if(chip){
    chip.hidden = !rrdComments.length;
    if(rrdComments.length){
      chip.textContent = unresolvedN ? unresolvedN + " 条未解决" : "已全部解决";
      chip.classList.toggle("is-clear", !unresolvedN);
    }
  }
  var keepTop = list.scrollTop;
  var activeEl = document.activeElement;
  if(activeEl && activeEl.id === "rrdcReplyInput") rrdReplyFocusPending = true;
  var setList = function(html){ list.innerHTML = html; list.scrollTop = keepTop; bindRrdReplyBox(); };
  if(!rrdComments.length){ setList(rrdFilterEmptyHTML()); return; }
  var scope = rrdCommentFilter === "mine"
    ? rrdComments.filter(function(c){ return rrdMentionedToMe(c, uid); })
    : rrdComments;
  if(!scope.length){ setList(rrdFilterEmptyHTML()); return; }
  var scopeUnresolved = scope.filter(function(c){ return !c.resolved; });
  var scopeResolved = scope.filter(function(c){ return c.resolved; });
  var staleUnresolved = scopeUnresolved.filter(function(c){ return rrdQuoteStates[c.id] === "missing"; });
  var liveUnresolved = scopeUnresolved.filter(function(c){ return rrdQuoteStates[c.id] !== "missing"; });
  if(rrdCommentFilter === "unresolved"){
    var onlyStale = "";
    if(liveUnresolved.length) onlyStale += rrdRenderCommentGroups(liveUnresolved);
    else if(staleUnresolved.length) onlyStale += '<div class="rrdc-none-open">没有可定位的未解决评论</div>';
    onlyStale += rrdStaleSectionHTML(staleUnresolved);
    setList(onlyStale || rrdFilterEmptyHTML());
    return;
  }
  var html = liveUnresolved.length
    ? rrdRenderCommentGroups(liveUnresolved)
    : (staleUnresolved.length ? "" : '<div class="rrdc-none-open">没有未解决的评论</div>');
  html += rrdStaleSectionHTML(staleUnresolved);
  if(scopeResolved.length){
    html += '<div class="rrdc-resolved">'
      + '<button type="button" class="rrdc-resolved-head" data-rrd-resolved-toggle aria-expanded="' + (rrdResolvedOpen ? "true" : "false") + '">'
      + '<span class="caret">' + icon("down", 12) + '</span><span class="t">已解决</span><span class="n">' + scopeResolved.length + '</span></button>'
      + '<div class="rrdc-resolved-body"' + (rrdResolvedOpen ? "" : " hidden") + '>'
      + rrdRenderCommentGroups(scopeResolved)
      + '</div></div>';
  }
  setList(html);
}
function setRrdCommentFilter(f){
  var next = f === "all" || f === "mine" ? f : "unresolved";
  if(next === rrdCommentFilter) return;
  rrdCommentFilter = next;
  var list = $("rrdCommentList");
  if(list) list.scrollTop = 0;
  renderRrdComments();
}
function setRrdCommentSort(v){
  var next = v === "position" ? "position" : "time";
  if(next === rrdCommentSort) return;
  rrdCommentSort = next;
  try{ localStorage.setItem("ds.rrdCommentSort", next); }catch(e){ /* 隐私模式忽略 */ }
  var list = $("rrdCommentList");
  if(list) list.scrollTop = 0;
  renderRrdComments();
}
/* 通知落点可能是多层回复：向上找到所在顶层评论并展开沿途回复线程，
   否则回复被收进「展开其余」或紧凑行里，高亮查不到节点 */
function rrdExpandThreadsFor(commentId){
  if(!commentId) return null;
  var top = null;
  function walk(c, root){
    if(String(c.id) === String(commentId)){ top = root; return true; }
    var kids = c.replies || [];
    for(var i = 0; i < kids.length; i++){
      if(walk(kids[i], root)) return true;
    }
    return false;
  }
  for(var i = 0; i < rrdComments.length; i++){
    if(walk(rrdComments[i], rrdComments[i])) break;
  }
  if(top) rrdReplyThreadsOpen[top.id] = true;
  return top;
}
/* 从正文高亮回到侧栏时，确保目标评论在可见范围内（已解决折叠组 / 当前筛选之外先放开） */
function rrdRevealComment(commentId){
  if(!commentId) return;
  var target = rrdExpandThreadsFor(commentId);
  if(!target) return;
  var uid = rt.currentUser && rt.currentUser.id;
  if(rrdCommentFilter === "mine" && !rrdMentionedToMe(target, uid)) rrdCommentFilter = "all";
  if(target.resolved){
    rrdResolvedOpen = true;
    if(rrdCommentFilter === "unresolved") rrdCommentFilter = "all";
  }
  renderRrdComments();
}
/* 就地编辑画布上的评论高亮：阅读态的 mark 随正文一起被画布替换，
   按同一批未解决评论在 Univer 里补装饰，换装前后高亮位置不变 */
function rrdSyncInlineCommentDecorations(view){
  view = view || (rrdInline && rrdInline.view);
  if(!view || typeof view.setCommentDecorations !== "function") return;
  var items = [], used = Object.create(null);
  rrdComments.forEach(function(c){
    if(!c || c.resolved || c.parentId || !c.quoteText) return;
    var hits = typeof view.findQuoteHits === "function" ? (view.findQuoteHits(c.quoteText) || []) : [];
    for(var i = 0; i < hits.length; i++){
      var key = hits[i].start + ":" + hits[i].end;
      if(used[key]) continue;
      used[key] = true;
      items.push({ id: c.id, start: hits[i].start, end: hits[i].end });
      break;
    }
  });
  try{ view.setCommentDecorations(items); }catch(e){ /* 版本差异忽略 */ }
}
function loadRrdComments(opts){
  opts = opts || {};
  var list = $("rrdCommentList");
  if(!list || !rrdCommentsDocId) return;
  var docId = rrdCommentsDocId;
  /* 已有列表时刷新不再铺「加载中…」：innerHTML 重置会连带把滚动条弹回顶部，
     回复 / 解决 / 编辑后整列跳回最上面。改记锚点评论在视口内的位置，
     渲染完按相对位置回填，内容在当前位置上下增删也留在原处。 */
  var keep = null;
  if(list.firstChild){
    var anchorId = opts.anchorId ? String(opts.anchorId) : null;
    var anchorEl = anchorId ? list.querySelector('[data-rrd-comment-id="' + anchorId + '"]') : null;
    keep = {
      top: list.scrollTop,
      anchorId: anchorEl ? anchorId : null,
      anchorTop: anchorEl ? anchorEl.getBoundingClientRect().top - list.getBoundingClientRect().top : 0
    };
  }else{
    list.innerHTML = '<div class="reqdoc-comment-empty">加载中…</div>';
  }
  API.getAllPages("/api/req-docs/" + encodeURIComponent(docId) + "/comments").then(function(rows){
    if(rrdCommentsDocId !== docId) return;
    rrdComments = rows || [];
    if(rrdFlashCommentId) rrdExpandThreadsFor(rrdFlashCommentId);
    var title = $("rrdCommentsTitle");
    if(title) title.textContent = rrdComments.length ? "评论（" + rrdComments.length + "）" : "评论";
    /* 先算锚点状态，评论卡与失效分组才能一次渲染到位 */
    rrdApplyHighlights();
    renderRrdComments();
    if(keep){
      list.scrollTop = keep.top;
      if(keep.anchorId){
        var held = list.querySelector('[data-rrd-comment-id="' + keep.anchorId + '"]');
        if(held) list.scrollTop += (held.getBoundingClientRect().top - list.getBoundingClientRect().top) - keep.anchorTop;
      }
    }
    rrdSyncInlineCommentDecorations();
    /* 编辑态正文条由评论侧栏改版（213be951）整体移除，这里曾有旧的
       rrdInlineRenderCommentStrip() 调用残留；函数已不存在，就地编辑打开评论必报
       “rrdInlineRenderCommentStrip is not defined”，把列表换成报错文案。此处不再调用。 */
    if(rrdFlashCommentId){
      var item = list.querySelector('[data-rrd-comment-id="' + rrdFlashCommentId + '"]');
      if(item){
        item.classList.add("flash");
        item.scrollIntoView({ block: "nearest" });
        setTimeout(function(){ item.classList.remove("flash"); }, 1600);
      }
      rrdFlashCommentId = null;
    }
  }).catch(function(ex){
    if(rrdCommentsDocId !== docId) return;
    list.innerHTML = '<div class="reqdoc-comment-empty">' + esc(ex.message || "评论加载失败") + '</div>';
  });
}
/* ---------- 文档评论附件：与工作项/需求评论同口径 ----------
   阅读侧栏（reader）与编辑页（editor）两个评论框共用：评论先落库，
   再把待传文件逐个挂到评论上；图片给内联缩略图与灯箱 */
function docCommentFilesOf(scope){
  if(scope === "editor") return reqDocCommentFiles;
  if(scope === "reply") return rrdReplyFiles;
  return rrdCommentFiles;
}
function docCommentFileEls(scope){
  if(scope === "editor") return { box:"reqDocCommentFiles", input:"reqDocCommentFileInput", tip:"reqDocCommentAttachTip" };
  if(scope === "reply") return { box:"rrdReplyFiles", input:"rrdReplyFileInput", tip:"rrdReplyAttachTip" };
  return { box:"rrdCommentFiles", input:"rrdCommentFileInput", tip:"rrdAttachTip" };
}
function docCommentCanAttach(scope){
  return scope === "editor" ? reqDocCanComment : !!rrdCanComment;
}
function docCommentPendingIsImg(f){
  return /^image\//.test((f && f.type) || "")
    || /\.(jpe?g|png|gif|webp|bmp|svg)$/i.test((f && f.name) || "");
}
function docCommentPendingThumb(f){
  if(!docCommentPendingIsImg(f)) return "";
  if(!f.__thumbUrl){
    try{ f.__thumbUrl = window.URL.createObjectURL(f); }catch(e){ return ""; }
  }
  return f.__thumbUrl;
}
function docCommentRevokeThumb(f){
  if(f && f.__thumbUrl){
    try{ window.URL.revokeObjectURL(f.__thumbUrl); }catch(e){ /* 已释放或浏览器不支持 */ }
    f.__thumbUrl = null;
  }
}
function renderDocCommentFiles(scope){
  var ids = docCommentFileEls(scope);
  var list = docCommentFilesOf(scope);
  var box = $(ids.box);
  if(!box) return;
  var tip = $(ids.tip);
  box.hidden = !list.length;
  box.innerHTML = list.map(function(f, i){
    var thumb = docCommentPendingThumb(f);
    var canPrev = localPreviewable(f.name);
    var prevKey = canPrev
      ? ' data-doc-pending-prev="' + i + '" data-doc-pending-scope="' + scope + '"' : "";
    return '<span class="comment-attach-chip' + (thumb ? " is-img" : "") + '">'
      + (thumb ? '<img class="ca-thumb" src="' + esc(thumb) + '" alt=""' + prevKey + '>' : '')
      + '<span class="ca-name' + (canPrev ? " is-prev" : "") + '" title="' + esc(f.name) + (canPrev ? " · 点击预览" : "") + '"' + prevKey + '>' + esc(f.name) + '</span>'
      + '<span class="ca-size">' + esc(fmtSize(f.size)) + '</span>'
      + '<button type="button" data-doc-pending-rm="' + i + '" data-doc-pending-scope="' + scope + '" title="移除" aria-label="移除附件">×</button>'
      + '</span>';
  }).join("");
  if(tip) tip.textContent = list.length ? ("待上传 " + list.length + " 个") : "";
}
function addDocCommentFiles(scope, files){
  if(!docCommentCanAttach(scope)){ toast(docCommentDeniedMsg(rrdDocDetail), "warn"); return; }
  var list = docCommentFilesOf(scope);
  var res = validateFiles(files, list.length);
  reportRejected(res.rejected);
  res.ok.forEach(function(f){ list.push(f); });
  if(res.ok.length) renderDocCommentFiles(scope);
}
function clearDocCommentFiles(scope){
  var list = docCommentFilesOf(scope);
  list.forEach(docCommentRevokeThumb);
  if(scope === "editor") reqDocCommentFiles = [];
  else if(scope === "reply") rrdReplyFiles = [];
  else rrdCommentFiles = [];
  var input = $(docCommentFileEls(scope).input);
  if(input) input.value = "";
  renderDocCommentFiles(scope);
}
function uploadDocCommentFiles(commentId, files){
  var failed = 0;
  var chain = Promise.resolve();
  files.forEach(function(f){
    chain = chain.then(function(){
      return uploadAttachment("/api/req-doc-comments/" + encodeURIComponent(commentId) + "/attachments", f)
        .catch(function(){ failed++; });
    });
  });
  return chain.then(function(){ return failed; });
}
/* 评论附件：图片内联缩略图（点击进灯箱），其它类型给扩展名 + 文件名 */
function rrdAttExt(name){
  var s = String(name || "");
  var i = s.lastIndexOf(".");
  return i >= 0 && i < s.length - 1 ? s.slice(i + 1).toUpperCase().slice(0, 4) : "FILE";
}
function rrdCommentAttachmentsHTML(files){
  if(!files || !files.length) return "";
  var imgs = files.filter(function(a){ return kindOf(a && a.filename) === "image"; });
  var docs = files.filter(function(a){ return kindOf(a && a.filename) !== "image"; });
  var out = "";
  if(imgs.length){
    out += '<div class="dem-comment-imgs">' + imgs.map(function(a){
      var name = a.filename || "图片";
      return '<a class="dem-comment-img" href="' + downloadUrl(a.id) + '" target="_blank" rel="noopener"'
        + ' data-att-prev="' + esc(a.id) + '" data-att-name="' + esc(name) + '" data-att-size="' + (Number(a.size) || 0) + '"'
        + ' title="' + esc(name) + ' · 点击查看大图">'
        + '<img src="' + thumbUrl(a.id) + '" alt="' + esc(name) + '" loading="lazy"></a>';
    }).join("") + '</div>';
  }
  if(docs.length){
    out += '<div class="dem-comment-atts">' + docs.map(function(a){
      var canPrev = previewable(a.filename);
      var isSheet = /\.(xlsx|xls)$/i.test(a.filename || "");
      var key = canPrev ? ' data-att-prev="' + esc(a.id) + '"' : (isSheet ? ' data-att-sheet="' + esc(a.id) + '"' : "");
      var tip = canPrev ? "在线查看" : (isSheet ? "打开表格" : "下载");
      return '<a class="dem-comment-att" href="' + downloadUrl(a.id) + '" target="_blank" rel="noopener"'
        + ' data-att-name="' + esc(a.filename || "附件") + '" data-att-size="' + (Number(a.size) || 0) + '"'
        + ' title="' + esc(a.filename || "附件") + ' · ' + tip + '"' + key + '>'
        + '<span class="dem-att-ext">' + esc(rrdAttExt(a.filename)) + '</span>'
        + '<span class="dem-att-meta"><span class="dem-att-name">' + esc(a.filename || "附件") + '</span>'
        + '<span class="dem-att-size">' + esc(fmtSize(a.size)) + '</span></span></a>';
    }).join("") + '</div>';
  }
  return out;
}
/* 评论附件按 id 找回对象：预览/表格弹层需要文件名与大小 */
function rrdFindCommentAtt(attId){
  var found = null;
  function walk(c){
    if(found) return;
    (c.attachments || []).forEach(function(a){ if(!found && a.id === attId) found = a; });
    (c.replies || []).forEach(walk);
  }
  rrdComments.forEach(walk);
  return found;
}
/* 附件链接 → 预览对象：编辑页不保留评论数据，用渲染时写下的文件名兜底 */
function docCommentAttFromEl(el, attId){
  return rrdFindCommentAtt(attId) || {
    id: attId,
    filename: el.getAttribute("data-att-name") || "",
    size: Number(el.getAttribute("data-att-size")) || 0
  };
}
function submitRrdComment(){
  if(!rrdCommentsDocId) return;
  if(!rrdCanComment){ toast(docCommentDeniedMsg(rrdDocDetail), "warn"); return; }
  var ta = $("rrdCommentInput");
  var content = (ta && ta.value || "").trim();
  var pending = docCommentFilesOf("reader").slice();
  /* 对齐工作项评论：只发附件也可以，正文用占位文案满足后端必填 */
  if(!content && !pending.length){ toast("评论内容不能为空", "warn"); if(ta) ta.focus(); return; }
  /* 评论里写「@AI助手 …」不落评论：交给助手按同一套写动作识别并确认，避免误发 */
  if(!pending.length && content.indexOf("@") >= 0){
    var ask = aiMentionAsk(content);
    if(ask !== null){
      if(!ask){ toast("在 @AI助手 后面写下要它做的事，例如「两小时后提醒我」", "warn"); if(ta) ta.focus(); return; }
      import("../core/assistant.js").then(function(a){
        if(!a.isAssistantEnabled()){ postRrdComment(content, pending, ta); return; }
        if(a.isAssistantBusy()){ toast("问沙漏正在处理上一条，稍后再发；内容已保留", "warn"); return; }
        a.openAssistantWith(ask, { send: true });
        if(ta) ta.value = "";
        setRrdQuote(null);
        cmtAiClearDraftTag("reader");
        toast("已交给问沙漏，请在面板里确认", "fs");
      }).catch(function(){ postRrdComment(content, pending, ta); });
      return;
    }
  }
  postRrdComment(content, pending, ta);
}
function postRrdComment(content, pending, ta){
  if(!rrdCommentsDocId) return;
  var btn = $("rrdCommentSend");
  if(btn && btn.disabled) return;
  if(btn) btn.disabled = true;
  var docId = rrdCommentsDocId;
  var body = { content: content || "上传了附件" };
  if(rrdQuote) body.quoteText = rrdQuote;
  if(rrdQuote && rrdQuoteAnchor){
    body.quoteStart = rrdQuoteAnchor.start;
    body.quoteEnd = rrdQuoteAnchor.end;
  }
  var mentionIds = rrdMentionPicker ? rrdMentionPicker.idsInText(content) : [];
  if(mentionIds.length) body.mentionUserIds = mentionIds;
  var anchorCommentId = null;
  API.post("/api/req-docs/" + encodeURIComponent(docId) + "/comments", body).then(function(created){
    if(!created || !created.id) return 0;
    if(!anchorCommentId) anchorCommentId = created.id;
    if(!pending.length) return 0;
    return uploadDocCommentFiles(created.id, pending);
  }).then(function(failed){
    if(ta) ta.value = "";
    clearDocCommentFiles("reader");
    if(rrdMentionPicker){ rrdMentionPicker.close(); rrdMentionPicker.clearPicked(); }
    setRrdQuote(null);
    cmtAiClearDraftTag("reader");
    if(failed) toast("评论已发表，" + failed + " 个附件上传失败", "warn");
    else if(pending.length) toast("评论已发表，附件已上传", "fs");
    loadRrdComments({ anchorId: anchorCommentId });
    loadRrdCommentCount(docId);
  }).catch(function(ex){ toast(ex.message || "评论发表失败", "bad"); })
  .then(function(){ if(btn) btn.disabled = false; });
}
/* 内联回复：发在当前评论线程下；成功后关框并保留目标评论在列表中的位置 */
function submitRrdReply(){
  if(!rrdCommentsDocId || !rrdReplyTo) return;
  if(!rrdCanComment){ toast(docCommentDeniedMsg(rrdDocDetail), "warn"); return; }
  var ta = $("rrdcReplyInput");
  var content = (ta && ta.value || "").trim();
  var pending = docCommentFilesOf("reply").slice();
  if(!content && !pending.length){ toast("回复内容不能为空", "warn"); if(ta) ta.focus(); return; }
  var parentId = rrdReplyTo;
  if(!pending.length && content.indexOf("@") >= 0){
    var ask = aiMentionAsk(content);
    if(ask !== null){
      if(!ask){ toast("在 @AI助手 后面写下要它做的事，例如「两小时后提醒我」", "warn"); if(ta) ta.focus(); return; }
      import("../core/assistant.js").then(function(a){
        if(!a.isAssistantEnabled()){ postRrdReply(parentId, content, pending, ta); return; }
        if(a.isAssistantBusy()){ toast("问沙漏正在处理上一条，稍后再发；内容已保留", "warn"); return; }
        a.openAssistantWith(ask, { send: true });
        rrdReplyTo = null;
        rrdReplyDraft = "";
        rrdReplyAiDraft = false;
        clearDocCommentFiles("reply");
        destroyRrdReplyMention();
        renderRrdComments();
        toast("已交给问沙漏，请在面板里确认", "fs");
      }).catch(function(){ postRrdReply(parentId, content, pending, ta); });
      return;
    }
  }
  postRrdReply(parentId, content, pending, ta);
}
function postRrdReply(parentId, content, pending, ta){
  if(!rrdCommentsDocId || !parentId) return;
  var btn = document.querySelector("[data-rrd-reply-send]");
  if(btn && btn.disabled) return;
  if(btn) btn.disabled = true;
  var docId = rrdCommentsDocId;
  var body = { content: content || "上传了附件", parentId: parentId };
  var mentionIds = rrdReplyMentionPicker ? rrdReplyMentionPicker.idsInText(content) : [];
  if(mentionIds.length) body.mentionUserIds = mentionIds;
  API.post("/api/req-docs/" + encodeURIComponent(docId) + "/comments", body).then(function(created){
    if(!created || !created.id) return 0;
    if(!pending.length) return 0;
    return uploadDocCommentFiles(created.id, pending);
  }).then(function(failed){
    if(ta) ta.value = "";
    clearDocCommentFiles("reply");
    destroyRrdReplyMention();
    rrdReplyTo = null;
    rrdReplyDraft = "";
    rrdReplyAiDraft = false;
    renderRrdComments();
    if(failed) toast("回复已发表，" + failed + " 个附件上传失败", "warn");
    else if(pending.length) toast("回复已发表，附件已上传", "fs");
    loadRrdComments({ anchorId: parentId });
    loadRrdCommentCount(docId);
  }).catch(function(ex){ toast(ex.message || "回复发表失败", "bad"); })
  .then(function(){ var b = document.querySelector("[data-rrd-reply-send]"); if(b) b.disabled = false; });
}
function cancelRrdReply(){
  if(rrdReplyTo == null) return;
  rrdReplyTo = null;
  rrdReplyDraft = "";
  rrdReplyAiDraft = false;
  clearDocCommentFiles("reply");
  destroyRrdReplyMention();
  renderRrdComments();
}
function deleteRrdComment(commentId){
  if(!rrdCommentsDocId || !commentId) return;
  var c = rrdCommentById(commentId);
  var msg = c && c.taskId
    ? "这条评论已转为工作项，删除后不可恢复，与工作项的转项记录也将丢失。"
    : "确定删除这条评论？";
  UI.showConfirm({ title: "删除评论", msg: msg, okText: "删除评论", danger: true }).then(function(ok){
    if(!ok) return;
    API.del("/api/req-docs/" + encodeURIComponent(rrdCommentsDocId) + "/comments/" + encodeURIComponent(commentId)).then(function(){
      loadRrdComments();
      loadRrdCommentCount(rrdCommentsDocId);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
function resolveRrdComment(commentId, resolved){
  if(!rrdCommentsDocId || !commentId) return;
  API.put("/api/req-docs/" + encodeURIComponent(rrdCommentsDocId) + "/comments/" + encodeURIComponent(commentId) + "/resolve",
    { resolved: !resolved }).then(function(){
    loadRrdComments({ anchorId: commentId });
    loadRrdCommentCount(rrdCommentsDocId);
    toast(resolved ? "已重新打开" : "已标记为解决，可在「全部」里查看或重新打开", "fs");
  }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
}
/* 编辑评论：作者本人就地改正文；保存后后端记 edited_at，列表显示「已编辑」 */
function startRrdCommentEdit(commentId){
  if(!rrdCommentsDocId || !commentId) return;
  var c = rrdCommentById(commentId);
  if(!c || !c.editable){ toast("只能编辑自己发表的评论", "warn"); return; }
  rrdCommentEditingId = String(commentId);
  renderRrdComments();
}
function cancelRrdCommentEdit(){
  if(rrdCommentEditingId == null) return;
  rrdCommentEditingId = null;
  renderRrdComments();
}
function saveRrdCommentEdit(commentId){
  if(!rrdCommentsDocId || !commentId) return;
  var ta = $("rrdcEditInput");
  var content = (ta && ta.value || "").trim();
  if(!content){ toast("评论内容不能为空", "warn"); if(ta) ta.focus(); return; }
  var btns = document.querySelectorAll("[data-rrd-edit-save]");
  btns.forEach(function(b){ b.disabled = true; });
  API.put("/api/req-docs/" + encodeURIComponent(rrdCommentsDocId) + "/comments/" + encodeURIComponent(commentId),
    { content: content }).then(function(){
    rrdCommentEditingId = null;
    loadRrdComments({ anchorId: commentId });
    loadRrdCommentCount(rrdCommentsDocId);
    toast("评论已更新", "fs");
  }).catch(function(ex){
    btns.forEach(function(b){ b.disabled = false; });
    toast(ex.message || "评论保存失败", "bad");
  });
}
/* 表情回应：同一 emoji 再点一次取消；成功后重拉评论以同步各层计数 */
function toggleRrdReaction(commentId, emoji){
  if(!rrdCommentsDocId || !commentId || !emoji) return;
  if(!rrdCanComment){ toast(docCommentDeniedMsg(rrdDocDetail), "warn"); return; }
  API.post("/api/req-docs/" + encodeURIComponent(rrdCommentsDocId) + "/comments/"
    + encodeURIComponent(commentId) + "/reaction", { emoji: emoji }).then(function(){
    loadRrdComments({ anchorId: commentId });
  }).catch(function(ex){ toast(ex.message || "表情回应失败", "bad"); });
}
/* 空间级文档没有所属项目：转工作项前先让用户选一个自己有写权限的项目 */
function openReqDocTaskProjectDialog(onPick, note){
  var list = (rt.reqList || []).filter(function(r){ return !r.archivedAt && canEditReq(r.id); });
  var loading = list.length ? Promise.resolve(list) : API.getAllPages("/api/reqs").then(function(rows){
    return (rows || []).filter(function(r){ return !r.archivedAt && canEditReq(r.id); });
  });
  loading.then(function(projects){
    if(!projects.length){ toast("你没有可写的项目，无法转工作项", "warn"); return; }
    var layer = document.createElement("div");
    layer.className = "modal-layer";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.innerHTML = '<form class="sheet xs">'
      + '<div class="sheet-head"><div><h2>转为工作项</h2>'
        + '<div class="desc">这篇文档没有所属项目，请选择工作项要放进哪个项目。</div></div>'
        + '<button class="icon-btn sm" type="button" data-totask-x aria-label="关闭">' + icon("close", 14) + '</button></div>'
      + '<div class="sheet-body"><div class="field"><label for="rrdTaskProject">所属项目</label>'
        + '<select id="rrdTaskProject" class="mini-select" style="width:100%"><option value="">选择项目</option>'
        + projectOptionsHTML(projects, "") + '</select></div>'
        + (note ? '<div class="desc" style="margin-top:10px">' + esc(note) + '</div>' : '') + '</div>'
      + '<div class="sheet-foot"><button class="btn" type="button" data-totask-x>取消</button>'
        + '<button class="btn primary" type="submit">转为工作项</button></div>'
      + '</form>';
    document.body.appendChild(layer);
    layer.__uiOnClose = function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); };
    function close(){ UI.closeModal(layer); }
    layer.addEventListener("click", function(e){
      if(e.target.closest("[data-totask-x]")) close();
    });
    layer.querySelector("form").addEventListener("submit", function(e){
      e.preventDefault();
      var projectId = layer.querySelector("#rrdTaskProject").value;
      if(!projectId){ toast("请先选择所属项目", "warn"); return; }
      close();
      onPick(projectId);
    });
    UI.openModal(layer, "#rrdTaskProject");
  }).catch(function(ex){ toast(ex.message || "项目加载失败", "bad"); });
}
function rrdCommentToTask(commentId){
  if(!rrdCommentsDocId || !commentId) return;
  var docReqId = rrdDocDetail && rrdDocDetail.id === rrdCommentsDocId ? (rrdDocDetail.reqId || "") : "";
  var visWarn = rrdDocDetail && rrdDocDetail.id === rrdCommentsDocId ? reqDocTaskVisWarn(rrdDocDetail) : "";
  function convert(projectId){
    var ask = projectId ? Promise.resolve(true)
      : UI.showConfirm({ title: "转为工作项", msg: "将这条评论转为待办工作项？"
          + (visWarn ? "<br><br>" + visWarn : ""), okText: "转为工作项" });
    ask.then(function(ok){
      if(!ok) return;
      var url = "/api/req-docs/" + encodeURIComponent(rrdCommentsDocId) + "/comments/" + encodeURIComponent(commentId) + "/to-task";
      if(projectId) url += "?reqId=" + encodeURIComponent(projectId);
      API.post(url)
        .then(function(task){
          loadRrdComments();
          /* 阅读页就能建工作项：底部关联清单、页头计数、左树角标跟着刷新（正文不动，保留阅读位置） */
          if(rrdRelBoxLoaded(rrdCommentsDocId)) loadReqDocTasks(rrdCommentsDocId, { list: $("rrdRelTasks"), count: $("rrdRelTaskCount"), reader: true });
          if(rrdDocDetail && rrdDocDetail.id === rrdCommentsDocId){
            rrdDocDetail.taskCount = (rrdDocDetail.taskCount || 0) + 1;
            var rmeta = $("rrdMeta");
            if(rmeta) rmeta.innerHTML = rrdMetaParts(rrdDocDetail).join(" · ");
          }
          loadReqDocs(true).then(function(){ if(!isReqDocEditorOpen()) renderReqDocSplit(); });
          toast("已创建工作项「" + (task.title || "") + "」", "fs");
        }).catch(function(ex){ toast(ex.message || "转工作项失败", "bad"); });
    });
  }
  if(docReqId) convert("");
  else openReqDocTaskProjectDialog(convert, visWarn);
}
/* 回退查找时枚举全部出现位置（先逐字，再忽略空白），不做重叠匹配 */
function rrdQuoteOccurrences(joined, norm, normMap, q){
  var out = [], from = 0, idx;
  while((idx = joined.indexOf(q, from)) >= 0){
    out.push({ start: idx, end: idx + q.length });
    from = idx + q.length;
  }
  if(out.length) return out;
  var nq = q.replace(/\s+/g, "");
  if(!nq) return out;
  from = 0;
  var ni;
  while((ni = norm.indexOf(nq, from)) >= 0){
    out.push({ start: normMap[ni], end: normMap[ni + nq.length - 1] + 1 });
    from = ni + nq.length;
  }
  return out;
}
/* 候选位置的人话标签：最近的前置标题 + 前后各 10 字 */
function rrdHeadingStarts(body, nodes){
  var starts = new Map();
  nodes.forEach(function(n){ starts.set(n.node, n.start); });
  var out = [];
  var hs = body.querySelectorAll("h1,h2,h3,h4,h5,h6");
  for(var i = 0; i < hs.length; i++){
    var w = document.createTreeWalker(hs[i], NodeFilter.SHOW_TEXT, null);
    var t = w.nextNode();
    while(t && !starts.has(t)) t = w.nextNode();
    if(t) out.push({ start: starts.get(t), text: (hs[i].textContent || "").replace(/\s+/g, " ").trim() });
  }
  out.sort(function(a, b){ return a.start - b.start; });
  return out;
}
function rrdQuoteCandidateLabel(heads, joined, range, index, total){
  var head = "";
  for(var i = 0; i < heads.length; i++){
    if(heads[i].start <= range.start) head = heads[i].text;
    else break;
  }
  var from = Math.max(0, range.start - 10);
  var to = Math.min(joined.length, range.end + 10);
  var snip = joined.slice(from, to).replace(/\s+/g, " ").trim();
  return (head ? head + " · " : "") + "第 " + (index + 1) + "/" + total + " 处：…" + snip + "…";
}
/* 把有引用的评论在正文里高亮，并计算每条评论的引用状态：
   1) 带字符区间锚点的先按区间还原，取出的文本与引用不一致（正文被改过）才回退；
   2) 回退按文本查找：唯一命中用 dashed 兜底高亮；多处同文不猜，记录候选让用户选；
      一处都找不到记为失效。状态只用于本次渲染，不写库——恢复旧版本后重新计算即可复活。 */
function rrdApplyHighlights(){
  var body = $("reqDocReaderBody");
  if(!body) return;
  /* 可编辑正文不注入 mark：Vditor 输入时会把高亮标签转成字面 ==…== 落库；
     改用 CSS Highlight 只画不改 DOM，评论状态照常计算（挂载中 view 还没就绪、
     rrdInline 短暂为空时也要靠 body 上的 rrd-live 守住） */
  var decorate = !(rrdInline && (rrdInline.view || rrdInline.live))
    && !(body.classList && body.classList.contains("rrd-live"));
  if(decorate) rrdClearInlineCommentHighlights();
  var oldMarks = body.querySelectorAll("mark.rrd-hl");
  /* 首次打开通常没有评论：不做 normalize，也不扫描正文 */
  if(!oldMarks.length && !rrdComments.length) return;
  if(oldMarks.length){
    oldMarks.forEach(function(m){
      /* 选区深链的闪烁 mark 可能被包在评论高亮里：只拆外层，别把内层一起丢掉 */
      if(m.querySelector("mark.rrd-sel-flash") && m.parentNode){
        while(m.firstChild) m.parentNode.insertBefore(m.firstChild, m);
        m.parentNode.removeChild(m);
      }else{
        m.replaceWith(document.createTextNode(m.textContent));
      }
    });
    body.normalize();
  }
  rrdQuoteStates = Object.create(null);
  rrdQuoteCandidates = Object.create(null);
  if(!rrdComments.length) return;
  var pending = [];
  rrdComments.forEach(function(c){
    var q = (c.quoteText || "").trim();
    if(!q) return;
    /* 表格批注的引用是单元格地址，不在正文文本里匹配，避免被误判失效 */
    if(rrdDocDetail && rrdDocDetail.format === "sheet" && looksLikeCellRef(q)) return;
    pending.push({ q: q, id: c.id, start: c.quoteStart, end: c.quoteEnd, done: false });
  });
  if(!pending.length) return;
  var nodes = rrdBodyTextNodes(body);
  var used = [];
  var segments = [];
  var overlapsUsed = function(s, e){
    return used.some(function(r){ return s < r.end && e > r.start; });
  };
  /* 先认锚点：区间取出的文本必须与引用一致，否则视为正文已改；
     同一区间被多条评论引用时合并到同一个高亮上 */
  var anchored = [];
  pending.forEach(function(entry){
    if(entry.start == null || entry.end == null || entry.end <= entry.start) return;
    if(rrdTextInInterval(nodes, entry.start, entry.end).trim() !== entry.q) return;
    var grp = null;
    for(var i = 0; i < anchored.length; i++){
      if(anchored[i].start === entry.start && anchored[i].end === entry.end){ grp = anchored[i]; break; }
    }
    if(!grp){
      /* 与已有锚点部分重叠（不同区间）时不再强行包高亮，留给文本回退 */
      if(overlapsUsed(entry.start, entry.end)) return;
      grp = { start: entry.start, end: entry.end, ids: [] };
      anchored.push(grp);
      used.push({ start: entry.start, end: entry.end });
    }
    entry.done = true;
    if(grp.ids.indexOf(entry.id) < 0) grp.ids.push(entry.id);
  });
  anchored.forEach(function(g){ rrdSegmentsForInterval(nodes, g.start, g.end, g.ids, segments); });
  pending.forEach(function(entry){
    if(entry.done) rrdQuoteStates[entry.id] = "anchor";
  });
  /* 再回退文本查找：跨标签、跨段落的引用在拼接后的全文里找，
     空白差异（选区文本里的换行 / 段落缩进）再用忽略空白的副本兜底。
     同一引用文字出现多处时不再按顺序各占一处——那会把评论标到别的段落。 */
  var joined = nodes.map(function(n){ return n.text; }).join("");
  var norm = "", normMap = [];
  for(var ci = 0; ci < joined.length; ci++){
    if(!/\s/.test(joined.charAt(ci))){ norm += joined.charAt(ci); normMap.push(ci); }
  }
  var quoteGroups = Object.create(null), groupOrder = [];
  pending.forEach(function(entry){
    if(entry.done) return;
    var g = quoteGroups[entry.q];
    if(!g){ g = quoteGroups[entry.q] = { q: entry.q, ids: [] }; groupOrder.push(g); }
    g.ids.push(entry.id);
  });
  var heads = null;
  groupOrder.forEach(function(g){
    var avail = rrdQuoteOccurrences(joined, norm, normMap, g.q).filter(function(r){
      return !overlapsUsed(r.start, r.end);
    });
    if(!avail.length){
      g.ids.forEach(function(id){ rrdQuoteStates[id] = "missing"; });
      return;
    }
    if(avail.length === 1){
      var hit = avail[0];
      rrdSegmentsForInterval(nodes, hit.start, hit.end, g.ids, segments, "text");
      used.push({ start: hit.start, end: hit.end });
      var patch = [];
      g.ids.forEach(function(id){
        rrdQuoteStates[id] = "text";
        var cm = rrdCommentById(id);
        if(!cm) return;
        if(Number(cm.quoteStart) === hit.start && Number(cm.quoteEnd) === hit.end) return;
        if(!rrdDocDetail || !canEditDocBody(rrdDocDetail)) return;
        cm.quoteStart = hit.start;
        cm.quoteEnd = hit.end;
        patch.push({ id: id, quoteStart: hit.start, quoteEnd: hit.end });
      });
      if(patch.length) rrdPersistCommentAnchors(patch);
      return;
    }
    /* 多处同文：不猜位置，记录候选由用户选择；仍保留原句供评论卡展示 */
    if(!heads) heads = rrdHeadingStarts(body, nodes);
    g.ids.forEach(function(id){
      rrdQuoteStates[id] = "multi";
      rrdQuoteCandidates[id] = avail.map(function(r, i){
        return { start: r.start, end: r.end, label: rrdQuoteCandidateLabel(heads, joined, r, i, avail.length) };
      });
    });
  });
  /* 同一文本节点可能承载多段：从右往左切，前面的偏移不受影响 */
  if(decorate){
    var byNode = [];
    segments.forEach(function(seg){
      var hit = null;
      for(var i = 0; i < byNode.length; i++){ if(byNode[i].node === seg.node){ hit = byNode[i]; break; } }
      if(!hit){ hit = { node: seg.node, segs: [] }; byNode.push(hit); }
      hit.segs.push(seg);
    });
    byNode.forEach(function(grp){
      grp.segs.sort(function(a, b){ return b.s - a.s; });
      grp.segs.forEach(function(seg){ rrdMarkSegment(grp.node, seg.s, seg.e, seg.ids, seg.state); });
    });
  }else{
    rrdPaintInlineCommentHighlights(segments);
  }
}
/* 编辑态评论高亮：CSS Custom Highlight 只影响绘制，不改画布 DOM，也就不会进 Markdown */
var RRD_INLINE_COMMENT_HL = "rrd-inline-comment";
function rrdClearInlineCommentHighlights(){
  try{
    if(window.CSS && CSS.highlights) CSS.highlights.delete(RRD_INLINE_COMMENT_HL);
  }catch(e){ /* 浏览器不支持时静默降级 */ }
}
function rrdPaintInlineCommentHighlights(segments){
  rrdClearInlineCommentHighlights();
  try{
    if(!window.CSS || !CSS.highlights || typeof Highlight !== "function") return;
    var ranges = [];
    segments.forEach(function(seg){
      var text = seg.node && seg.node.nodeValue || "";
      var s = Math.max(0, seg.s), e = Math.min(text.length, seg.e);
      if(e <= s) return;
      var r = document.createRange();
      r.setStart(seg.node, s);
      r.setEnd(seg.node, e);
      ranges.push(r);
    });
    if(ranges.length) CSS.highlights.set(RRD_INLINE_COMMENT_HL, new Highlight(...ranges));
  }catch(e){ /* 位置失效随下一次同步重算 */ }
}
/* 选区深链：浮条「复制链接」带 q=选区开头文字；阅读页按渲染文本查找后定位并闪烁。
   查找规则与划线评论一致：先逐字找，再忽略空白找一次 */
var rrdSelFlashTimer = 0;
var RRD_SEL_FLASH_HL = "rrd-sel-flash";
function rrdClearSelFlash(body){
  try{
    if(window.CSS && CSS.highlights) CSS.highlights.delete(RRD_SEL_FLASH_HL);
  }catch(e){ /* 忽略 */ }
  if(!body) return;
  var marks = body.querySelectorAll("mark.rrd-sel-flash");
  if(!marks.length) return;
  marks.forEach(function(m){ m.replaceWith(document.createTextNode(m.textContent)); });
  body.normalize();
}
function rrdApplySelFlash(){
  var body = $("reqDocReaderBody");
  var q = rrdHashParam("q");
  if(!body || !q) return;
  if(rrdSelFlashTimer){ clearTimeout(rrdSelFlashTimer); rrdSelFlashTimer = 0; }
  rrdClearSelFlash(body);
  var nodes = rrdBodyTextNodes(body);
  var joined = nodes.map(function(n){ return n.text; }).join("");
  var start = joined.indexOf(q), end = start >= 0 ? start + q.length : -1;
  if(start < 0){
    var norm = "", map = [];
    for(var i = 0; i < joined.length; i++){
      if(!/\s/.test(joined.charAt(i))){ norm += joined.charAt(i); map.push(i); }
    }
    var nq = q.replace(/\s+/g, "");
    var ni = nq ? norm.indexOf(nq) : -1;
    if(ni >= 0){ start = map[ni]; end = map[ni + nq.length - 1] + 1; }
  }
  if(start < 0 || end <= start) return;
  var segments = [];
  rrdSegmentsForInterval(nodes, start, end, [], segments);
  /* 可编辑正文不能插 mark：用 CSS Highlight 闪一下，几秒后自己消失 */
  if((rrdInline && rrdInline.live) || (body.classList && body.classList.contains("rrd-live"))){
    if(!rrdFindHlSupported() || !segments.length) return;
    var hl = null;
    try{
      hl = new Highlight();
      segments.forEach(function(seg){
        var text = seg.node.nodeValue || "";
        var s = Math.max(0, seg.s), e = Math.min(text.length, seg.e);
        if(e <= s) return;
        var r = document.createRange();
        r.setStart(seg.node, s);
        r.setEnd(seg.node, e);
        hl.add(r);
      });
      CSS.highlights.set(RRD_SEL_FLASH_HL, hl);
    }catch(e){ return; }
    var anchorNode = segments[0] && segments[0].node;
    var block = anchorNode && anchorNode.parentElement
      ? anchorNode.parentElement.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th") || anchorNode.parentElement
      : null;
    if(block && block.scrollIntoView) block.scrollIntoView({ block: "center", behavior: "smooth" });
    rrdSelFlashTimer = setTimeout(function(){
      rrdSelFlashTimer = 0;
      rrdClearSelFlash(body);
    }, 3200);
    return;
  }
  var byNode = [];
  segments.forEach(function(seg){
    var hit = null;
    for(var k = 0; k < byNode.length; k++){ if(byNode[k].node === seg.node){ hit = byNode[k]; break; } }
    if(!hit){ hit = { node: seg.node, segs: [] }; byNode.push(hit); }
    hit.segs.push(seg);
  });
  byNode.forEach(function(grp){
    grp.segs.sort(function(a, b){ return b.s - a.s; });
    grp.segs.forEach(function(seg){
      var node = grp.node, text = node.nodeValue || "";
      var s = Math.max(0, seg.s), e = Math.min(text.length, seg.e);
      if(e <= s || !node.parentNode) return;
      var mark = document.createElement("mark");
      mark.className = "rrd-sel-flash";
      mark.textContent = text.slice(s, e);
      var parent = node.parentNode;
      if(e < text.length) parent.insertBefore(document.createTextNode(text.slice(e)), node.nextSibling);
      parent.insertBefore(mark, node.nextSibling);
      node.nodeValue = text.slice(0, s);
    });
  });
  var mark = body.querySelector("mark.rrd-sel-flash");
  if(mark && mark.scrollIntoView) mark.scrollIntoView({ block: "center", behavior: "smooth" });
  rrdSelFlashTimer = setTimeout(function(){
    rrdSelFlashTimer = 0;
    rrdClearSelFlash(body);
  }, 3200);
}
function rrdSegmentsForInterval(nodes, start, end, ids, out, state){
  nodes.forEach(function(n){
    var ns = n.start, ne = ns + n.text.length;
    var s = Math.max(start, ns), e = Math.min(end, ne);
    if(e > s) out.push({ node: n.node, s: s - ns, e: e - ns, ids: ids, state: state || "" });
  });
}
/* 手写拆分文本节点，跨标签的引用按段各自包 mark，正文结构不被改动；
   state=text 时加虚线样式，提示这是按文本兜底匹配、不是精确锚点。 */
function rrdMarkSegment(node, s, e, ids, state){
  if(!node || !node.parentNode || !ids || !ids.length) return;
  var text = node.nodeValue || "";
  if(s < 0) s = 0;
  if(e > text.length) e = text.length;
  if(e <= s) return;
  var parent = node.parentNode;
  var mark = document.createElement("mark");
  mark.className = "rrd-hl" + (state === "text" ? " rrd-hl--text" : "");
  mark.dataset.rrdHlComment = ids.join(" ");
  mark.title = "查看划线评论";
  mark.textContent = text.slice(s, e);
  if(e < text.length) parent.insertBefore(document.createTextNode(text.slice(e)), node.nextSibling);
  parent.insertBefore(mark, node.nextSibling);
  if(s > 0) node.nodeValue = text.slice(0, s);
  else parent.removeChild(node);
}
/* 滚到正文里的某个元素：按实际滚动容器算，落在可视区中间偏上，避开吸顶头部 */
function rrdScrollToElement(el){
  if(!el) return;
  var sc = rrdScrollRoot();
  if(!sc){ el.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  var r = el.getBoundingClientRect(), sr = sc.getBoundingClientRect();
  var top = sc.scrollTop + (r.top - sr.top) - Math.max(72, (sc.clientHeight - r.height) / 2);
  top = Math.max(0, top);
  if(sc.scrollTo) sc.scrollTo({ top: top, behavior: "smooth" });
  else sc.scrollTop = top;
}
/* 评论可能藏在多层回复里：按 id 找完整对象（quoteText / quoteStart 用于定位） */
function rrdCommentById(commentId){
  if(!commentId) return null;
  var found = null;
  function walk(c){
    if(found) return;
    if(String(c.id) === String(commentId)){ found = c; return; }
    (c.replies || []).forEach(walk);
  }
  rrdComments.forEach(walk);
  return found;
}
/* 编辑态定位：把引用文字交给画布查找并选中，不再依赖阅读态 DOM 高亮 */
function rrdLocateInInlineEdit(comment){
  var st = rrdInline;
  if(!st || !st.view || typeof st.view.locateText !== "function") return false;
  if(!comment || !comment.quoteText) return false;
  var approx = comment.quoteStart == null ? null : Number(comment.quoteStart);
  var rg = st.view.locateText(comment.quoteText, approx);
  /* 仅选中不滚动时，目标可能仍在视口外：补一次画布滚动，与阅读态 locate 一致 */
  if(rg && typeof st.view.scrollToIndexAt === "function") st.view.scrollToIndexAt(rg.start);
  return !!rg;
}
/* 点击评论里的引用块：定位到正文对应高亮；高亮由锚点/文本匹配得到 */
function locateRrdCommentQuote(commentId){
  var body = $("reqDocReaderBody");
  if(!body || !commentId) return;
  /* 编辑态正文是 Univer 画布，没有 DOM 高亮节点：改用画布内文本定位 */
  if(rrdInline && rrdInline.view){
    var targetEdit = rrdCommentById(commentId);
    if(targetEdit && targetEdit.quoteText){
      if(rrdLocateInInlineEdit(targetEdit)) return;
      toast("正文里没有找到这段引用，可能已被修改", "warn");
      return;
    }
  }
  /* 表格批注的引用是单元格地址：直接选中单元格（同单元格的组头也走这里） */
  var target = rrdCommentById(commentId);
  if(target && looksLikeCellRef(target.quoteText) && reqSheetReaderView && typeof reqSheetReaderView.selectRef === "function"){
    if(!reqSheetReaderView.selectRef(target.quoteText)) toast("该单元格引用已失效，可能工作表或区域已被删除", "warn");
    return;
  }
  var st = rrdQuoteStates[commentId];
  if(st === "missing"){
    toast("原句已从正文删除，无法定位；评论里仍保留引用原文", "warn");
    return;
  }
  if(st === "multi"){
    var chips = document.querySelectorAll("[data-rrd-quote-multi]");
    var chip = null;
    for(var ci = 0; ci < chips.length; ci++){
      if(String(chips[ci].getAttribute("data-rrd-quote-multi")) === String(commentId)){ chip = chips[ci]; break; }
    }
    if(chip){ rrdShowQuoteCandidates(commentId, chip); return; }
    toast("正文中有 " + ((rrdQuoteCandidates[commentId] || []).length) + " 处相同文字，请在评论的引用块里选择位置", "warn");
    return;
  }
  var sel = 'mark.rrd-hl[data-rrd-hl-comment~="' + commentId + '"]';
  var marks = body.querySelectorAll(sel);
  /* 正文可能在评论之后才渲染完：重跑一次高亮再找，避免误报「已被修改」 */
  if(!marks.length){ rrdApplyHighlights(); marks = body.querySelectorAll(sel); }
  if(!marks.length){
    toast("正文里没有找到这段引用，可能已被修改", "warn");
    return;
  }
  rrdScrollToElement(marks[0]);
  for(var i = 0; i < marks.length; i++){
    var m = marks[i];
    m.classList.remove("is-flash");
    void m.offsetWidth;
    m.classList.add("is-flash");
    (function(el){ setTimeout(function(){ el.classList.remove("is-flash"); }, 1600); })(m);
  }
}
/* 引用文字在正文出现多处时，不替用户猜位置：列出候选（章节 + 上下文）由用户选 */
var rrdQuotePickEl = null;
function rrdCloseQuotePicker(){
  if(rrdQuotePickEl && rrdQuotePickEl.parentNode) rrdQuotePickEl.parentNode.removeChild(rrdQuotePickEl);
  rrdQuotePickEl = null;
  document.removeEventListener("mousedown", rrdQuotePickOutside, true);
  document.removeEventListener("keydown", rrdQuotePickKey, true);
}
function rrdQuotePickOutside(e){ if(rrdQuotePickEl && !rrdQuotePickEl.contains(e.target)) rrdCloseQuotePicker(); }
function rrdQuotePickKey(e){ if(e.key === "Escape") rrdCloseQuotePicker(); }
function rrdOpenQuotePicker(title, items, anchorEl, onPick){
  rrdCloseQuotePicker();
  if(!items || !items.length) return;
  var pop = document.createElement("div");
  pop.className = "rrd-quote-pick";
  pop.setAttribute("role", "dialog");
  pop.innerHTML = '<div class="qp-t">' + esc(title) + '</div><div class="qp-list">'
    + items.map(function(c, i){
        return '<button type="button" class="qp-item" data-rrd-pick="' + i + '">' + esc(c.label) + '</button>';
      }).join("") + '</div>';
  document.body.appendChild(pop);
  var r = anchorEl && anchorEl.getBoundingClientRect
    ? anchorEl.getBoundingClientRect() : { left: 80, top: 80, bottom: 100, right: 80 };
  var left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left));
  var top = r.bottom + 6;
  if(top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 6);
  pop.style.left = left + "px";
  pop.style.top = top + "px";
  pop.addEventListener("click", function(e){
    var b = e.target.closest("[data-rrd-pick]");
    if(!b) return;
    var item = items[Number(b.getAttribute("data-rrd-pick"))];
    rrdCloseQuotePicker();
    if(item && onPick) onPick(item);
  });
  rrdQuotePickEl = pop;
  setTimeout(function(){
    if(!rrdQuotePickEl || rrdQuotePickEl !== pop) return;
    document.addEventListener("mousedown", rrdQuotePickOutside, true);
    document.addEventListener("keydown", rrdQuotePickKey, true);
  }, 0);
}
function rrdShowQuoteCandidates(commentId, anchorEl){
  var items = rrdQuoteCandidates[commentId] || [];
  rrdOpenQuotePicker("这段文字在正文中有 " + items.length + " 处，选择要定位的位置", items, anchorEl, function(item){
    var cm = rrdCommentById(commentId);
    if(cm) cm.quoteStart = item.start, cm.quoteEnd = item.end;
    rrdPersistCommentAnchors([{ id: commentId, quoteStart: item.start, quoteEnd: item.end }]);
    rrdFlashInterval(item.start, item.end);
  });
}
/* 在任意渲染正文里闪现一个区间：历史快照复用，onScroll 交给调用方决定滚动容器 */
function rrdFlashInterval(start, end, body, onScroll){
  body = body || $("reqDocReaderBody");
  if(!body || start == null || end == null || end <= start) return;
  var old = body.querySelectorAll("mark.rrd-quote-flash");
  if(old.length){
    old.forEach(function(m){ m.replaceWith(document.createTextNode(m.textContent)); });
    body.normalize();
  }
  var nodes = rrdBodyTextNodes(body);
  var segments = [];
  rrdSegmentsForInterval(nodes, start, end, [], segments);
  var byNode = [];
  segments.forEach(function(seg){
    var hit = null;
    for(var i = 0; i < byNode.length; i++){ if(byNode[i].node === seg.node){ hit = byNode[i]; break; } }
    if(!hit){ hit = { node: seg.node, segs: [] }; byNode.push(hit); }
    hit.segs.push(seg);
  });
  var first = null;
  byNode.forEach(function(grp){
    grp.segs.sort(function(a, b){ return b.s - a.s; });
    grp.segs.forEach(function(seg){
      var node = grp.node, text = node.nodeValue || "";
      var s = Math.max(0, seg.s), e = Math.min(text.length, seg.e);
      if(e <= s || !node.parentNode) return;
      var mark = document.createElement("mark");
      mark.className = "rrd-quote-flash";
      mark.textContent = text.slice(s, e);
      var parent = node.parentNode;
      if(e < text.length) parent.insertBefore(document.createTextNode(text.slice(e)), node.nextSibling);
      parent.insertBefore(mark, node.nextSibling);
      node.nodeValue = text.slice(0, s);
      if(!first) first = mark;
    });
  });
  if(first){
    if(onScroll) onScroll(first);
    else rrdScrollToElement(first);
  }
  setTimeout(function(){
    if(!body.isConnected) return;
    var ms = body.querySelectorAll("mark.rrd-quote-flash");
    if(!ms.length) return;
    ms.forEach(function(m){ m.replaceWith(document.createTextNode(m.textContent)); });
    body.normalize();
  }, 3200);
}
/* 阅读侧栏评论框每次渲染都会重建，@ 候选按当前文档的可见成员拉取 */
function bindRrdMention(){
  if(rrdMentionPicker){ rrdMentionPicker.destroy(); rrdMentionPicker = null; }
  var ta = $("rrdCommentInput");
  if(!ta) return;
  rrdMentionPicker = createMentionPicker(ta, {
    canOpen: function(){ return rrdCanComment && !!rrdCommentsDocId; },
    excludeUserId: function(){ return rt.currentUser && rt.currentUser.id; },
    loadMembers: function(){
      var docId = rrdCommentsDocId;
      if(!docId) return Promise.reject(new Error("未打开文档"));
      return API.get("/api/req-docs/" + encodeURIComponent(docId) + "/mention-candidates");
    }
  });
}
/* 阅读侧栏评论附件：截图粘贴 / 拖入评论框、点「附件」选择文件，待传清单即时回显 */
function bindRrdCommentAttach(){
  var ta = $("rrdCommentInput");
  if(ta && !ta.__cmtAiBound){
    ta.__cmtAiBound = 1;
    ta.addEventListener("input", function(){ if(!ta.value.trim()) cmtAiClearDraftTag("reader"); });
    ta.addEventListener("keydown", function(ev){
      if(ev.isComposing || ev.keyCode === 229) return;
      if(ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)){ ev.preventDefault(); submitRrdComment(); }
    });
  }
  var form = $("rrdCommentForm");
  if(form){
    bindFileDrop(form, function(files){ addDocCommentFiles("reader", files); },
      { paste: true, pasteTarget: ta || form });
  }
  var pick = $("rrdCommentFileInput");
  if(pick) pick.addEventListener("change", function(){
    var files = pick.files ? Array.prototype.slice.call(pick.files) : [];
    pick.value = "";
    if(files.length) addDocCommentFiles("reader", files);
  });
  renderDocCommentFiles("reader");
}
function destroyRrdReplyMention(){
  if(rrdReplyMentionPicker){ rrdReplyMentionPicker.destroy(); rrdReplyMentionPicker = null; }
}
/* 内联回复框随评论列表重建：重新绑定 @ 候选、粘贴/拖拽附件与快捷键 */
function bindRrdReplyBox(){
  if(rrdReplyMentionPicker){ rrdReplyMentionPicker.destroy(); rrdReplyMentionPicker = null; }
  var ta = $("rrdcReplyInput");
  if(!ta){ rrdReplyFocusPending = false; return; }
  rrdReplyMentionPicker = createMentionPicker(ta, {
    canOpen: function(){ return rrdCanComment && !!rrdCommentsDocId && !!rrdReplyTo; },
    excludeUserId: function(){ return rt.currentUser && rt.currentUser.id; },
    loadMembers: function(){
      var docId = rrdCommentsDocId;
      if(!docId) return Promise.reject(new Error("未打开文档"));
      return API.get("/api/req-docs/" + encodeURIComponent(docId) + "/mention-candidates");
    }
  });
  ta.addEventListener("input", function(){
    rrdReplyDraft = ta.value;
    if(!ta.value.trim()){
      rrdReplyAiDraft = false;
      var tag = $("rrdReplyDraftTag");
      if(tag) tag.hidden = true;
    }
  });
  ta.addEventListener("keydown", function(ev){
    if(ev.isComposing || ev.keyCode === 229) return;
    if(ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)){ ev.preventDefault(); submitRrdReply(); }
    else if(ev.key === "Escape"){
      if(rrdReplyMentionPicker && rrdReplyMentionPicker.isOpen()) return;
      ev.preventDefault();
      cancelRrdReply();
    }
  });
  var box = $("rrdcReplyBox");
  if(box) bindFileDrop(box, function(files){ addDocCommentFiles("reply", files); }, { paste:true, pasteTarget: ta });
  var pick = $("rrdReplyFileInput");
  if(pick) pick.addEventListener("change", function(){
    var files = pick.files ? Array.prototype.slice.call(pick.files) : [];
    pick.value = "";
    if(files.length) addDocCommentFiles("reply", files);
  });
  renderDocCommentFiles("reply");
  if(rrdReplyFocusPending){
    rrdReplyFocusPending = false;
    requestAnimationFrame(function(){
      var el = $("rrdcReplyInput");
      if(!el) return;
      try{
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        var bx = $("rrdcReplyBox");
        if(bx) bx.scrollIntoView({ block:"nearest" });
      }catch(e){ /* 不可聚焦时忽略 */ }
    });
  }
}
/* 选区气泡的内容按场景重建：就地编辑是「AI + 划线评论」；只读阅读可给「提为工作项 + 划线评论」 */
function rrdSelBubbleHTML(withAi, withComment, withTask){
  var parts = [];
  if(withAi) parts.push('<button type="button" data-rrd-sel-act="ai">' + icon("ai", 13) + ' AI</button>');
  if(withTask) parts.push('<button type="button" data-rrd-sel-act="task">提为工作项</button>');
  if(withComment) parts.push('<button type="button" data-rrd-sel-act="comment">划线评论</button>');
  return parts.length ? parts.join('<span class="rrd-sel-sep" aria-hidden="true"></span>')
    : '<button type="button" data-rrd-sel-act="comment">划线评论</button>';
}
function ensureRrdSelBubble(){
  if(rrdSelBubble) return rrdSelBubble;
  var b = document.createElement("div");
  b.id = "rrdSelBubble";
  b.className = "rrd-sel-bubble";
  b.addEventListener("mousedown", function(e){ e.preventDefault(); });
  b.addEventListener("click", function(e){
    var btn = e.target && e.target.closest ? e.target.closest("[data-rrd-sel-act]") : null;
    if(!btn) return;
    var act = btn.getAttribute("data-rrd-sel-act");
    if(act === "ai"){
      var snap = rrdSelSnap, pt = rrdSelPoint;
      if(!snap || !snap.text || !rrdInline || !rrdInline.view) return;
      rrdSelAiPoint = pt;
      hideRrdSelBubble();
      reqDocSelAiOpen(snap, (pt && pt.x) || window.innerWidth / 2, (pt && pt.y) || 160, rrdSelAiRun);
      return;
    }
    if(act === "task"){ rrdSelTaskRun(); return; }
    if(!rrdCommentsDocId || !rrdCanComment) return;
    toggleRrdComments(true);
    setRrdQuote(rrdSelText, rrdSelAnchor);
    hideRrdSelBubble();
    var sel = window.getSelection();
    if(sel) sel.removeAllRanges();
    var ta = $("rrdCommentInput");
    if(ta) ta.focus();
  });
  document.body.appendChild(b);
  rrdSelBubble = b;
  return b;
}
/* 阅读正文的文本节点索引：划线锚点按渲染后纯文本的字符偏移记录 */
function rrdBodyTextNodes(root){
  var out = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: function(n){
      if(!n.nodeValue) return NodeFilter.FILTER_REJECT;
      if(n.parentNode && n.parentNode.closest && n.parentNode.closest(".rrd-anchor")) return NodeFilter.FILTER_REJECT;
      /* 预热副本与代码块源码镜像都不可见，混进来会让引用区间与「多处同文」判断失真 */
      if(n.parentNode && n.parentNode.closest && n.parentNode.closest(".rrd-warm,.vditor-wysiwyg__pre")) return NodeFilter.FILTER_REJECT;
      /* 新阅读的 Vditor 工具栏 / 提示层不是正文：否则评论偏移会被按钮文案带偏 */
      if(n.parentNode && n.parentNode.closest && n.parentNode.closest(".vditor-toolbar,.vditor-panel,.vditor-tip,.vditor-counter,.vditor-outline,.vditor-resize,.vditor-upload")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  var n, pos = 0;
  while((n = walker.nextNode())){
    out.push({ node: n, start: pos, text: n.nodeValue });
    pos += n.nodeValue.length;
  }
  return out;
}
function rrdOffsetOfPoint(nodes, node, offset){
  for(var i = 0; i < nodes.length; i++){
    if(nodes[i].node === node) return nodes[i].start + Math.min(Math.max(offset, 0), nodes[i].text.length);
  }
  return -1;
}
function rrdTextInInterval(nodes, start, end){
  var out = "";
  nodes.forEach(function(n){
    var ns = n.start, ne = ns + n.text.length;
    if(ne <= start || ns >= end) return;
    out += n.text.slice(Math.max(start, ns) - ns, Math.min(end, ne) - ns);
  });
  return out;
}
/* 选区换算成正文区间；引用文本也从同一串文本节点切出来，
   跨标签、跨段落的选区才能和渲染后的正文逐字对上（range.toString 会掺入换行） */
function rrdAnchorOfSelection(range){
  var body = $("reqDocReaderBody");
  if(!body || !range) return null;
  var nodes = rrdBodyTextNodes(body);
  var start = rrdOffsetOfPoint(nodes, range.startContainer, range.startOffset);
  var end = rrdOffsetOfPoint(nodes, range.endContainer, range.endOffset);
  if(start < 0 || end <= start) return null;
  /* 去掉选区两端空白：锚点与展示的引用文本同源，否则按区间取文本会校验失败 */
  var raw = rrdTextInInterval(nodes, start, end);
  var lead = raw.length - raw.replace(/^\s+/, "").length;
  var trail = raw.length - raw.replace(/\s+$/, "").length;
  start += lead;
  end -= trail;
  if(end <= start) return null;
  var text = rrdTextInInterval(nodes, start, end);
  var quote = text.length > 500 ? text.slice(0, 500) : text;
  return { start: start, end: start + quote.length, quoteText: quote };
}
function hideRrdSelBubble(){
  if(rrdSelBubble) rrdSelBubble.style.display = "none";
  rrdSelSnap = null;
  rrdSelPoint = null;
  rrdSelCtx = null;
}
/* 阅读态没有编辑器实例：用渲染后的正文把选区前后的上下文和所在章节一次补全，
   提工作项拿到的输入与就地编辑的 getSelectionContext 口径一致 */
function rrdSelContextOf(anchor){
  var body = $("reqDocReaderBody");
  if(!body || !anchor || !anchor.quoteText) return null;
  var nodes = rrdBodyTextNodes(body);
  var full = "";
  var startMap = new Map();
  nodes.forEach(function(n){ startMap.set(n.node, n.start); full += n.text; });
  var start = Math.max(0, anchor.start), end = Math.min(full.length, anchor.end);
  if(end <= start) return null;
  var section = "";
  Array.prototype.forEach.call(body.querySelectorAll("h1,h2,h3,h4,h5,h6"), function(h){
    var walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT, null);
    var t = walker.nextNode();
    if(!t || !startMap.has(t)) return;
    if(startMap.get(t) <= start) section = (h.textContent || "").trim();
  });
  return {
    text: anchor.quoteText,
    before: full.slice(Math.max(0, start - 400), start),
    after: full.slice(end, Math.min(full.length, end + 400)),
    section: section.slice(0, 120),
    format: "html"
  };
}
/* 只读阅读页：从选区提工作项，草稿仍进同一个确认台 */
function rrdSelTaskRun(){
  var ctx = rrdSelCtx, doc = rrdDocDetail;
  if(!ctx || !ctx.text || !doc || !doc.id) return;
  /* 空间级文档不属于任何项目，拆出来的工作项无处安放 */
  if(!doc.reqId){ toast("这篇文档还没挂项目：先在文档信息里选归属项目，再提为工作项", "warn"); return; }
  hideRrdSelBubble();
  AIProgress.run({
    title: "从选中文字提工作项",
    desc: "正在把选中的这段文字拆成可执行的工作项…",
    hint: "通常需要 20–60 秒，可以随时取消",
    errorText: aiErrMsg,
    request: function(signal){
      return API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(doc.id) + "/selection/tasks", {
        action: "to_task", selection: ctx.text, before: ctx.before, after: ctx.after,
        section: ctx.section, format: "html"
      }, signal);
    },
    onSuccess: function(d){
      aiSplitCtx = { mode: "read", docId: doc.id, title: doc.title, reqId: doc.reqId,
        docType: doc.docType, btn: null, readOnly: false };
      aiSplitDrafts = d.tasks || [];
      renderAiSplit(d);
      UI.openModal($("dlgAiSplit"));
    }
  });
}
function maybeShowRrdSelBubble(){
  hideRrdSelBubble();
  if((!rrdCanComment && !rrdSelTaskOk) || !rrdCommentsDocId) return;
  var body = $("reqDocReaderBody");
  var sel = window.getSelection();
  if(!body || !sel || sel.isCollapsed || !sel.rangeCount) return;
  var range = sel.getRangeAt(0);
  if(!body.contains(range.commonAncestorContainer)) return;
  var anchor = rrdAnchorOfSelection(range);
  if(!anchor) return;
  rrdSelText = anchor.quoteText;
  rrdSelAnchor = { start: anchor.start, end: anchor.end };
  rrdSelCtx = rrdSelTaskOk ? rrdSelContextOf(anchor) : null;
  var rect = range.getBoundingClientRect();
  if(!rect || (!rect.width && !rect.height)) return;
  var b = ensureRrdSelBubble();
  b.innerHTML = rrdSelBubbleHTML(false, rrdCanComment, !!(rrdSelTaskOk && rrdSelCtx));
  b.style.display = "flex";
  var left = Math.max(8, rect.left + rect.width / 2 - b.offsetWidth / 2);
  var top = rect.top - b.offsetHeight - 8;
  if(top < 8) top = rect.bottom + 8;
  b.style.left = left + "px";
  b.style.top = top + "px";
}

/* ---------- 表格阅读：单元格引用批注 ---------- */

/* 表格是 canvas，没有文本选区；改为捕获单元格选区，气泡把 Sheet1!B3 存进 quoteText */
function bindRrdSheetCellComment(body){
  if(!body || body.dataset.rrdSheetBound) return;
  body.dataset.rrdSheetBound = "1";
  body.addEventListener("mouseup", function(e){
    if(!rrdCanComment || !rrdDocDetail || rrdDocDetail.format !== "sheet") return;
    /* 只响应单元格画布上的点击；工具栏/工作表标签的 mouseup 不弹批注 */
    if(!e.target || e.target.tagName !== "CANVAS") return;
    var x = e.clientX, y = e.clientY;
    /* 等 Univer 处理完本次点击再读选区，避免拿到上一格的坐标 */
    setTimeout(function(){
      if(splitDocId !== rrdCommentsDocId) return;
      var view = reqSheetReaderView;
      var ref = view && typeof view.getSelectionRef === "function" ? view.getSelectionRef() : null;
      if(!ref) return;
      showRrdCellBubble(ref, x, y);
    }, 0);
  });
  body.addEventListener("wheel", hideRrdCellBubble, { passive: true });
}
function ensureRrdCellBubble(){
  if(rrdCellBubble) return rrdCellBubble;
  var b = document.createElement("button");
  b.type = "button";
  b.id = "rrdCellBubble";
  b.className = "rrd-cell-bubble";
  b.addEventListener("mousedown", function(e){ e.preventDefault(); });
  b.addEventListener("click", function(){
    if(!rrdCellRef || !rrdCanComment) return;
    toggleRrdComments(true, "comments");
    setRrdQuote(rrdCellRef);
    hideRrdCellBubble();
    var ta = $("rrdCommentInput");
    if(ta) ta.focus();
  });
  document.body.appendChild(b);
  rrdCellBubble = b;
  return b;
}
function showRrdCellBubble(ref, x, y){
  rrdCellRef = ref;
  var b = ensureRrdCellBubble();
  var a1 = ref.slice(ref.lastIndexOf("!") + 1);
  b.textContent = "批注 " + a1;
  b.title = "对 " + ref + " 添加单元格批注";
  b.style.display = "block";
  var left = Math.max(8, Math.min(window.innerWidth - b.offsetWidth - 8, x + 12));
  var top = y - b.offsetHeight - 10;
  if(top < 8) top = y + 14;
  b.style.left = left + "px";
  b.style.top = top + "px";
}
function hideRrdCellBubble(){
  if(rrdCellBubble) rrdCellBubble.style.display = "none";
  rrdCellRef = "";
}
/* 只有形如 Sheet1!B3 / 'My Sheet'!B3:C5 的引用才可定位，避免旧评论里的普通文本被当成坐标 */
function looksLikeCellRef(q){
  return /^(?:'(?:[^']|'')*'|[^!]+)![A-Za-z]+[0-9]+(?::[A-Za-z]+[0-9]+)?$/.test(String(q || "").trim());
}
function docQuoteHTML(q, isSheet, commentId, anchored, state, opts){
  opts = opts || {};
  var pickAttr = opts.pickAttr || "data-rrd-quote-multi";
  var locAttr = opts.locAttr || "data-rrd-quote-comment";
  var cellRef = !!isSheet && looksLikeCellRef(q);
  var st = cellRef ? "" : (state || "");
  var locatable = !cellRef && !!commentId && !!anchored && st !== "missing" && st !== "multi";
  var cls = "reqdoc-comment-quote";
  if(cellRef) cls += " is-cellref";
  else if(st === "missing") cls += " is-stale";
  else if(st === "multi") cls += " is-multi";
  else if(st === "text") cls += " is-text";
  else if(locatable) cls += " is-anchored";
  var attrs = "";
  if(cellRef){
    attrs = ' title="点击定位到 ' + esc(q) + '"';
  }else if(st === "missing"){
    attrs = ' title="原句已从正文删除，以下为评论时引用的原文"';
  }else if(st === "multi"){
    var n = opts.multiCount != null ? opts.multiCount
      : (commentId && rrdQuoteCandidates[commentId] ? rrdQuoteCandidates[commentId].length : 0);
    attrs = ' ' + pickAttr + '="' + esc(commentId) + '" title="正文中有 ' + n + ' 处相同文字，点击选择位置"';
  }else if(st === "text"){
    attrs = ' ' + locAttr + '="' + esc(commentId) + '" title="按文本匹配定位，位置可能已变化"';
  }else if(locatable){
    attrs = ' ' + locAttr + '="' + esc(commentId) + '" title="点击定位到正文位置"';
  }
  var badge = st === "missing" ? '<span class="qc-stale">引用已失效</span>' : "";
  return '<div class="' + cls + '"' + attrs + '>' + esc(q) + badge + '</div>';
}
/* 编辑页：点击评论里的引用块，把编辑器正文滚动到对应文字并短暂高亮 */
function locateEditDocQuote(quote){
  /* 在线文档：canvas 里没有 DOM 可查，用 Univer 的文本检索选中对应范围 */
  if(isUniverDoc() && reqUniverView && typeof reqUniverView.locateText === "function"){
    /* 命中范围由 locateText 直接返回：它只负责滚动/聚焦，选区服务可能被随后的滚动回调清空，
       浮条用这次命中的范围渲染，不依赖 getSelection 的回读 */
    var located = reqUniverView.locateText(quote);
    if(!located){ toast("正文里没有找到这段引用，可能已被修改", "warn"); return; }
    var sel = { text: String(quote || "").replace(/\s+/g, " ").trim(), start: located.start, end: located.end };
    /* 程序化选区不会触发鼠标/键盘事件：显式补一次浮条，定位结果可见 */
    setTimeout(function(){ reqDocCanvasAfterSelection(true, sel); }, 60);
    return;
  }
  var root = rdaEditorRoot();
  if(!root || !root.node){ toast("正文还没准备好，请稍后再试", "warn"); return; }
  var range = findEditorQuoteRange(root, quote);
  if(!range){ toast("正文里没有找到这段引用，可能已被修改", "warn"); return; }
  var host = range.startContainer.parentElement || range.startContainer.parentNode;
  var block = host && host.closest
    ? (host.closest("p,li,td,th,blockquote,h1,h2,h3,h4,h5,h6") || host.closest(".sun-editor-editable") || host)
    : host;
  if(block && block.scrollIntoView){
    try{ block.scrollIntoView({ block: "center", behavior: "smooth" }); }
    catch(e){ block.scrollIntoView(); }
  }
  if(block && block.classList){
    block.classList.add("editdoc-quote-hit");
    setTimeout(function(){ block.classList.remove("editdoc-quote-hit"); }, 1600);
  }
}
/* 在编辑器正文里按引用文字定位：引用与正文同源，按折叠空白后的文本匹配，
   得到能映射回原始文本节点的 Range（跨标签、跨段落也能对上） */
function findEditorQuoteRange(root, quote){
  var target = String(quote || "").replace(/\s+/g, " ").trim();
  if(!target) return null;
  var walker = root.doc.createTreeWalker(root.node, NodeFilter.SHOW_TEXT, {
    acceptNode: function(n){ return n.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; }
  });
  var nodes = [], full = "", n;
  while((n = walker.nextNode())){ nodes.push({ node: n, start: full.length }); full += n.nodeValue; }
  if(!full) return null;
  var norm = "", map = [], prevSpace = false;
  for(var i = 0; i < full.length; i++){
    var ch = full.charAt(i);
    if(/\s/.test(ch)){
      if(norm.length === 0 || prevSpace) continue;
      norm += " "; map.push(i); prevSpace = true;
    }else{
      norm += ch; map.push(i); prevSpace = false;
    }
  }
  var idx = norm.indexOf(target);
  if(idx < 0) return null;
  var startOff = map[idx];
  var endOff = map[idx + target.length - 1] + 1;
  function pointAt(off){
    for(var k = 0; k < nodes.length; k++){
      var s = nodes[k].start, e = s + nodes[k].node.nodeValue.length;
      if(off >= s && off <= e) return { node: nodes[k].node, offset: off - s };
    }
    return null;
  }
  var sp = pointAt(startOff), ep = pointAt(endOff);
  if(!sp || !ep) return null;
  var range = root.doc.createRange();
  try{
    range.setStart(sp.node, sp.offset);
    range.setEnd(ep.node, ep.offset);
  }catch(e){ return null; }
  return range;
}

/* ---------- 阅读树拖拽排序 ---------- */

var rsDragId = null;
var rsDragSource = null;
var rsDropLine = null;
var rsDropTarget = null;
var rsDroppedInside = false;
var rsHandlePressed = false;
function ensureRsDropLine(){
  if(rsDropLine) return rsDropLine;
  rsDropLine = document.createElement("div");
  rsDropLine.className = "rs-drop-line";
  return rsDropLine;
}
function removeRsDropLine(){
  if(rsDropLine && rsDropLine.parentNode) rsDropLine.parentNode.removeChild(rsDropLine);
}
/* 清掉“放入此文档/项目”的高亮（drop-into） */
function reqDocDragClearDropHighlight(tree){
  if(!tree) return;
  tree.querySelectorAll(".drop-into").forEach(function(el){ el.classList.remove("drop-into"); });
}
/* 指示线 pointer-events:none，指针压在线那几像素上时命中不到行；此时保持上一帧目标，
   否则会被误判成“拖回项目根级”，在插入位置与根级之间来回抖 */
function reqDocDragOnDropLine(e){
  if(!rsDropLine || !rsDropLine.parentNode) return false;
  var r = rsDropLine.getBoundingClientRect();
  return e.clientY >= r.top - 2 && e.clientY <= r.bottom + 2;
}
function rsHitInfo(e){
  /* 返回 {node, zone}：分类行 = into-cat（拖进该目录）；文档行按纵向 30% 分
     before（插到它前面）/ into（成为它的子文档）/ after（插到它后面） */
  var st = $("reqDocSplitTree");
  if(!st) return null;
  var y = e.clientY;
  var nodes = Array.from(st.querySelectorAll(".rs-cat, .rs-node")).filter(function(n){ return n !== rsDragSource; });
  for(var i = 0; i < nodes.length; i++){
    var r = nodes[i].getBoundingClientRect();
    if(y < r.top || y > r.bottom) continue;
    if(nodes[i].classList.contains("rs-cat")){
      return { node: nodes[i], zone: "into-cat", catId: nodes[i].dataset.rsCat };
    }
    var rel = (y - r.top) / Math.max(r.height, 1);
    return { node: nodes[i], zone: rel < 0.3 ? "before" : (rel > 0.7 ? "after" : "into") };
  }
  return null;
}
function rsProjRootHit(e){
  /* 悬停在项目分组标题上：可把文档放回该项目根级 */
  if(!rsDragSource) return null;
  var proj = e.target.closest ? e.target.closest(".rs-proj") : null;
  if(!proj) return null;
  var head = proj.querySelector(".rs-proj-head");
  if(!head) return null;
  var key = head.dataset.rsProj || "";
  if(key !== (rsDragSource.dataset.rsReqid || "")) return null;
  return head;
}
function rsCanDrop(targetNode, zone){
  if(!rsDragSource || !targetNode) return false;
  if(targetNode === rsDragSource) return false;
  /* 分类行落点：只校验同项目/同空间，文档可归入任意目录 */
  if(zone === "into-cat"){
    return (targetNode.dataset.rsCatReqid || "") === (rsDragSource.dataset.rsReqid || "");
  }
  if(targetNode.dataset.rsReqid !== rsDragSource.dataset.rsReqid) return false;
  /* 跨项目禁止；目标在自己子树内（含“插到后代旁边”）会成环，也禁止。同项目内跨层级/跨目录允许 */
  var desc = reqDocDescendants(rsDragSource.dataset.rsDoc);
  return !desc[targetNode.dataset.rsDoc];
}
function rsCommitReorder(){
  var source = rsDragSource;
  var target = rsDropTarget;
  var st = $("reqDocSplitTree");
  rsDragSource = null;
  rsDragId = null;
  rsDropTarget = null;
  removeRsDropLine();
  reqDocDragClearDropHighlight(st);
  if(!source || !target){ if(st) renderReqDocSplit(); return; }
  var srcId = source.dataset.rsDoc;
  if(!canEditReq(source.dataset.rsReqid)){
    toast("你对该项目只有查看权限", "warn");
    renderReqDocSplit();
    return;
  }
  var before = reqDocById(srcId);
  var oldParentId = before ? (before.parentId || null) : null;
  /* 分类要在本地回填前记下：before 是列表里的同一对象，回填后 categoryId 已经是新值 */
  var oldCategoryId = before ? (before.categoryId || "") : "";
  var items = reqDocPlanMove(srcId, target.docId, target.zone, target.catId);
  if(!items){ renderReqDocSplit(); return; }
  var changed = false;
  for(var i = 0; i < items.length; i++){
    var d = reqDocById(items[i].id);
    if(d && ((d.sortOrder || 0) !== items[i].sortOrder
      || (d.parentId || null) !== (items[i].parentId || null)
      || (items[i].categoryId !== undefined && (d.categoryId || "") !== (items[i].categoryId || "")))){
      changed = true;
      break;
    }
  }
  if(!changed){ renderReqDocSplit(); return; }
  API.post("/api/req-docs/reorder", { items: items }).then(function(){
    /* 本地同步 sortOrder/parentId/categoryId，避免重新拉取前顺序回跳 */
    reqDocApplySortItems(items);
    /* 拖进某个文档/分类下时顺手展开它，让移动结果可见 */
    if(target.zone === "into" && target.docId) delete reqDocCollapsedDocs[target.docId];
    if(target.zone === "into-cat" && target.catId) delete reqDocCollapsedCats[target.catId];
    renderReqDocSplit();
    if(target.zone === "into-cat"){
      if(oldCategoryId !== (target.catId || "")){
        var tc = docCatById(target.catId);
        toast("已移入「" + (tc ? tc.name : "分类") + "」", "fs");
      }else{
        var placed = reqDocById(srcId);
        toast(placed && (placed.parentId || null) !== oldParentId ? "文档已移动" : "顺序已保存", "fs");
      }
      return;
    }
    var after = reqDocById(srcId);
    var catNow = after ? (after.categoryId || "") : oldCategoryId;
    if(catNow !== oldCategoryId){
      var nc = docCatById(catNow);
      toast(nc ? "已移入「" + nc.name + "」" : "已移出分类", "fs");
      return;
    }
    toast(after && (after.parentId || null) !== oldParentId ? "文档已移动" : "顺序已保存", "fs");
  }).catch(function(ex){
    toast(ex.message || "移动保存失败", "bad");
    renderReqDocSplit();
  });
}
function initReqDocSplitDrag(){
  var st = $("reqDocSplitTree");
  if(!st) return;
  st.addEventListener("mousedown", function(e){
    rsHandlePressed = !!(e.target.closest && e.target.closest(".rs-drag"));
  });
  document.addEventListener("mouseup", function(){ rsHandlePressed = false; });
  st.addEventListener("dragstart", function(e){
    var handle = e.target.closest ? e.target.closest(".rs-drag") : null;
    if(!handle && !rsHandlePressed){
      e.preventDefault();
      return;
    }
    var node = (handle || e.target).closest(".rs-node");
    if(!node){ e.preventDefault(); return; }
    var d = reqDocById(node.dataset.rsDoc);
    if(!d || !canEditReq(d.reqId)){
      e.preventDefault();
      return;
    }
    rsDragId = node.dataset.rsDoc;
    rsDragSource = node;
    rsDropTarget = null;
    rsDroppedInside = false;
    node.classList.add("dragging");
    try{
      e.dataTransfer.setData("text/plain", rsDragId);
      e.dataTransfer.effectAllowed = "move";
      if(e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(node, 0, 0);
    }catch(err){ /* 旧浏览器忽略 */ }
  });
  st.addEventListener("dragend", function(e){
    rsHandlePressed = false;
    var node = e.target.closest ? e.target.closest(".rs-node") : null;
    if(node) node.classList.remove("dragging");
    if(rsDragSource && rsDragSource.classList.contains("dragging")) rsDragSource.classList.remove("dragging");
    if(rsDroppedInside){
      rsDroppedInside = false;
    }else{
      removeRsDropLine();
      reqDocDragClearDropHighlight(st);
      rsDragSource = null;
      rsDragId = null;
      rsDropTarget = null;
    }
  });
  st.addEventListener("dragover", function(e){
    if(!rsDragSource){ return; }
    e.preventDefault();
    try{ e.dataTransfer.dropEffect = "move"; }catch(err){}
    if(reqDocDragOnDropLine(e)) return;
    var hit = rsHitInfo(e);
    var line = ensureRsDropLine();
    reqDocDragClearDropHighlight(st);
    var target = null;
    if(hit && rsCanDrop(hit.node, hit.zone)){
      if(hit.zone === "into-cat"){
        target = { zone: "into-cat", catId: hit.catId };
        removeRsDropLine();
        hit.node.classList.add("drop-into");
      }else{
        target = { zone: hit.zone, docId: hit.node.dataset.rsDoc };
        if(hit.zone === "into"){
          removeRsDropLine();
          hit.node.classList.add("drop-into");
        }else{
          var container = hit.node.parentNode;
          if(hit.zone === "after") container.insertBefore(line, hit.node.nextSibling);
          else container.insertBefore(line, hit.node);
        }
      }
    }else if(!hit){
      var projHead = rsProjRootHit(e);
      if(projHead){
        target = { zone: "root", docId: null };
        removeRsDropLine();
        projHead.classList.add("drop-into");
      }else{
        removeRsDropLine();
      }
    }else{
      removeRsDropLine();
    }
    rsDropTarget = target;
  });
  st.addEventListener("dragleave", function(e){
    if(!rsDragSource) return;
    var stBox = $("reqDocSplitTree");
    if(stBox && !stBox.contains(e.relatedTarget)){
      removeRsDropLine();
      reqDocDragClearDropHighlight(stBox);
      rsDropTarget = null;
    }
  });
  st.addEventListener("drop", function(e){
    if(!rsDragSource) return;
    e.preventDefault();
    rsDroppedInside = true;
    rsCommitReorder();
  });
}

/* ---------- 列表树拖拽排序（与阅读树共用同一套逻辑，仅选择器不同） ---------- */

var rrDragSource = null;
var rrDropTarget = null;
var rrDroppedInside = false;
/* 行本身才是 draggable 元素，dragstart 的 target 是整行，找不到 .rr-drag；
   所以在 mousedown 时记住是否按在手柄上 */
var rrHandlePressed = false;
function rrHitInfo(e){
  /* 返回 {node, zone}：分类行 = into-cat（拖进该目录）；文档行 = before / into / after */
  var tree = $("reqDocTree");
  if(!tree) return null;
  var y = e.clientY;
  var rows = Array.from(tree.querySelectorAll(".reqdoc-cat, .reqdoc-row")).filter(function(n){ return n !== rrDragSource; });
  for(var i = 0; i < rows.length; i++){
    var r = rows[i].getBoundingClientRect();
    if(y < r.top || y > r.bottom) continue;
    if(rows[i].classList.contains("reqdoc-cat")){
      return { node: rows[i], zone: "into-cat", catId: rows[i].dataset.cat };
    }
    var rel = (y - r.top) / Math.max(r.height, 1);
    return { node: rows[i], zone: rel < 0.3 ? "before" : (rel > 0.7 ? "after" : "into") };
  }
  return null;
}
function rrProjRootHit(e){
  if(!rrDragSource) return null;
  var proj = e.target.closest ? e.target.closest(".reqdoc-proj") : null;
  if(!proj) return null;
  var head = proj.querySelector(".reqdoc-proj-head");
  if(!head) return null;
  var key = head.dataset.toggleProj || "";
  if(key !== (rrDragSource.dataset.rrReqid || "")) return null;
  return head;
}
function rrCanDrop(targetNode, zone){
  if(!rrDragSource || !targetNode) return false;
  if(targetNode === rrDragSource) return false;
  /* 分类行落点：只校验同项目/同空间，文档可归入任意目录 */
  if(zone === "into-cat"){
    return (targetNode.dataset.catReqid || "") === (rrDragSource.dataset.rrReqid || "");
  }
  if(targetNode.dataset.rrReqid !== rrDragSource.dataset.rrReqid) return false;
  /* 跨项目禁止；目标在自己子树内会成环，也禁止。同项目内跨目录/跨层级允许 */
  var desc = reqDocDescendants(rrDragSource.dataset.reqdoc);
  return !desc[targetNode.dataset.reqdoc];
}
function rrCommitReorder(){
  var source = rrDragSource;
  var target = rrDropTarget;
  var tree = $("reqDocTree");
  rrDragSource = null;
  rrDropTarget = null;
  removeRsDropLine();
  reqDocDragClearDropHighlight(tree);
  if(!source || !target){ if(tree) renderReqDocTree(); return; }
  var srcId = source.dataset.reqdoc;
  if(!canEditReq(source.dataset.rrReqid)){
    toast("你对该项目只有查看权限", "warn");
    renderReqDocTree();
    return;
  }
  var before = reqDocById(srcId);
  var oldParentId = before ? (before.parentId || null) : null;
  /* 分类要在本地回填前记下：before 是列表里的同一对象，回填后 categoryId 已经是新值 */
  var oldCategoryId = before ? (before.categoryId || "") : "";
  var items = reqDocPlanMove(srcId, target.docId, target.zone, target.catId);
  if(!items){ renderReqDocTree(); return; }
  var changed = false;
  for(var i = 0; i < items.length; i++){
    var d = reqDocById(items[i].id);
    if(d && ((d.sortOrder || 0) !== items[i].sortOrder
      || (d.parentId || null) !== (items[i].parentId || null)
      || (items[i].categoryId !== undefined && (d.categoryId || "") !== (items[i].categoryId || "")))){
      changed = true;
      break;
    }
  }
  if(!changed){ renderReqDocTree(); return; }
  API.post("/api/req-docs/reorder", { items: items }).then(function(){
    reqDocApplySortItems(items);
    if(target.zone === "into" && target.docId) delete reqDocCollapsedDocs[target.docId];
    if(target.zone === "into-cat" && target.catId) delete reqDocCollapsedCats[target.catId];
    renderReqDocTree();
    if(target.zone === "into-cat"){
      if(oldCategoryId !== (target.catId || "")){
        var tc = docCatById(target.catId);
        toast("已移入「" + (tc ? tc.name : "分类") + "」", "fs");
      }else{
        var placed = reqDocById(srcId);
        toast(placed && (placed.parentId || null) !== oldParentId ? "文档已移动" : "顺序已保存", "fs");
      }
      return;
    }
    var after = reqDocById(srcId);
    var catNow = after ? (after.categoryId || "") : oldCategoryId;
    if(catNow !== oldCategoryId){
      var nc = docCatById(catNow);
      toast(nc ? "已移入「" + nc.name + "」" : "已移出分类", "fs");
      return;
    }
    toast(after && (after.parentId || null) !== oldParentId ? "文档已移动" : "顺序已保存", "fs");
  }).catch(function(ex){
    toast(ex.message || "移动保存失败", "bad");
    renderReqDocTree();
  });
}
function initReqDocTreeDrag(){
  var tree = $("reqDocTree");
  if(!tree) return;
  tree.addEventListener("mousedown", function(e){
    rrHandlePressed = !!(e.target.closest && e.target.closest(".rr-drag"));
  });
  document.addEventListener("mouseup", function(){ rrHandlePressed = false; });
  tree.addEventListener("dragstart", function(e){
    var handle = e.target.closest ? e.target.closest(".rr-drag") : null;
    if(!handle && !rrHandlePressed){ e.preventDefault(); return; }
    var row = (handle || e.target).closest(".reqdoc-row");
    if(!row){ e.preventDefault(); return; }
    var d = reqDocById(row.dataset.reqdoc);
    if(!d || !canEditReq(d.reqId)){ e.preventDefault(); return; }
    rrDragSource = row;
    rrDropTarget = null;
    rrDroppedInside = false;
    row.classList.add("dragging");
    try{
      e.dataTransfer.setData("text/plain", row.dataset.reqdoc);
      e.dataTransfer.effectAllowed = "move";
      if(e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(row, 0, 0);
    }catch(err){}
  });
  tree.addEventListener("dragend", function(e){
    rrHandlePressed = false;
    var row = e.target.closest ? e.target.closest(".reqdoc-row") : null;
    if(row) row.classList.remove("dragging");
    if(rrDragSource && rrDragSource.classList.contains("dragging")) rrDragSource.classList.remove("dragging");
    if(rrDroppedInside){
      rrDroppedInside = false;
    }else{
      removeRsDropLine();
      reqDocDragClearDropHighlight(tree);
      rrDragSource = null;
      rrDropTarget = null;
    }
  });
  tree.addEventListener("dragover", function(e){
    if(!rrDragSource) return;
    e.preventDefault();
    try{ e.dataTransfer.dropEffect = "move"; }catch(err){}
    if(reqDocDragOnDropLine(e)) return;
    var hit = rrHitInfo(e);
    var line = ensureRsDropLine();
    reqDocDragClearDropHighlight(tree);
    var target = null;
    if(hit && rrCanDrop(hit.node, hit.zone)){
      if(hit.zone === "into-cat"){
        target = { zone: "into-cat", catId: hit.catId };
        removeRsDropLine();
        hit.node.classList.add("drop-into");
      }else{
        target = { zone: hit.zone, docId: hit.node.dataset.reqdoc };
        if(hit.zone === "into"){
          removeRsDropLine();
          hit.node.classList.add("drop-into");
        }else{
          var container = hit.node.parentNode;
          if(hit.zone === "after") container.insertBefore(line, hit.node.nextSibling);
          else container.insertBefore(line, hit.node);
        }
      }
    }else if(!hit){
      var projHead = rrProjRootHit(e);
      if(projHead){
        target = { zone: "root", docId: null };
        removeRsDropLine();
        projHead.classList.add("drop-into");
      }else{
        removeRsDropLine();
      }
    }else{
      removeRsDropLine();
    }
    rrDropTarget = target;
  });
  tree.addEventListener("dragleave", function(e){
    if(!rrDragSource) return;
    var t = $("reqDocTree");
    if(t && !t.contains(e.relatedTarget)){
      removeRsDropLine();
      reqDocDragClearDropHighlight(t);
      rrDropTarget = null;
    }
  });
  tree.addEventListener("drop", function(e){
    if(!rrDragSource) return;
    e.preventDefault();
    rrDroppedInside = true;
    rrCommitReorder();
  });
}

/* ---------- 最近动态：空间内全部文档的创建/更新/流转记录 ---------- */

function reqDocFeedDayLabel(day){
  if(!day) return "更早";
  var today = new Date();
  var t = today.getFullYear() + "-" + pad2(today.getMonth() + 1) + "-" + pad2(today.getDate());
  var yest = new Date(today.getTime() - 86400000);
  var y = yest.getFullYear() + "-" + pad2(yest.getMonth() + 1) + "-" + pad2(yest.getDate());
  if(day === t) return "今天";
  if(day === y) return "昨天";
  return day.substring(5).replace("-", "月") + "日";
}
function reqDocFeedItemHTML(r){
  return '<button class="rf-item" type="button" data-rf-doc="' + esc(r.docId) + '" title="打开文档「' + esc(r.docTitle || "") + '」">' +
    '<span class="rf-actor">' + esc(r.actorName || "—") + '</span>' +
    '<span class="rf-detail">' + esc(r.detail || r.action || "") + '</span>' +
    '<span class="rf-doc">' + esc(r.docTitle || "已删除的文档") + '</span>' +
    '<span class="rf-time">' + esc(String(r.createdAt || "").substring(11, 16)) + '</span>' +
  '</button>';
}
function renderReqDocFeed(){
  var box = $("reqDocFeed");
  if(!box) return;
  var seq = ++feedSeq;
  box.innerHTML = '<div class="reqdoc-empty2">加载中…</div>';
  API.getAllPages("/api/req-docs/activities").then(function(rows){
    if(seq !== feedSeq) return;
    rows = rows || [];
    if(!rows.length){
      box.innerHTML = UI.emptyState({ icon:"inbox", compact:true, title:"还没有文档动态", text:"创建、编辑或流转文档后，这里会按时间汇总展示。" });
      return;
    }
    var groups = [], byDay = {};
    rows.forEach(function(r){
      var day = r.createdAt ? String(r.createdAt).substring(0, 10) : "";
      if(!byDay[day]){
        byDay[day] = { day: day, items: [] };
        groups.push(byDay[day]);
      }
      byDay[day].items.push(r);
    });
    box.innerHTML = groups.map(function(g){
      return '<div class="rf-day"><h4>' + esc(reqDocFeedDayLabel(g.day)) + '</h4>' +
        g.items.map(reqDocFeedItemHTML).join("") + '</div>';
    }).join("");
  }).catch(function(ex){
    if(seq !== feedSeq) return;
    box.innerHTML = UI.errorState(ex.message || "动态加载失败");
  });
}
/* ---------- 我的：最近访问（本机）+ 收藏（服务端，跨设备） ---------- */
var mineSeq = 0;
function renderReqDocMine(){
  var box = $("reqDocMine");
  if(!box) return;
  var seq = ++mineSeq;
  var recent = pruneReqRecent();
  var html = '<div class="rdm-sec"><div class="rdm-head">最近访问</div>';
  if(!recent.length){
    html += '<div class="rdm-empty">还没有阅读记录；在「阅读」里打开任意文档后会出现在这里</div>';
  }else{
    recent.slice(0, 10).forEach(function(r){
      var d = reqDocById(r.id);
      html += '<button class="rdm-row" type="button" data-rdm-open="' + esc(r.id) + '">'
        + '<span class="rdm-title">' + esc(r.title) + '</span>'
        + '<span class="rdm-meta">' + esc(d ? reqDocProjectName(d.reqId) : "") + '</span>'
        + '</button>';
    });
  }
  html += '</div><div class="rdm-sec"><div class="rdm-head">我的收藏</div>'
    + '<div class="rdm-note">只做书签，不发通知；需要文档更新提醒请打开文档点「关注」。</div>'
    + '<div id="rdmFavList"><div class="rdm-empty">加载中…</div></div></div>';
  box.innerHTML = html;
  API.get("/api/req-docs/favorites").then(function(res){
    if(seq !== mineSeq) return;
    var list = $("rdmFavList");
    if(!list) return;
    var items = res && res.items ? res.items : [];
    if(!items.length){
      list.innerHTML = '<div class="rdm-empty">还没有收藏；阅读文档时点正文右上角的星标即可收藏（收藏不通知，需要提醒请点「关注」）</div>';
      return;
    }
    list.innerHTML = items.map(function(v){
      return '<div class="rdm-row rdm-fav">'
        + '<button class="rdm-open" type="button" data-rdm-open="' + esc(v.id) + '">'
        + '<span class="rdm-title">' + esc(v.title || "未命名文档") + '</span>'
        + '<span class="rdm-meta">' + esc(reqDocProjectName(v.reqId)) + '</span>'
        + '</button>'
        + '<button class="rdm-unfav" type="button" data-rdm-unfav="' + esc(v.id) + '" title="取消收藏" aria-label="取消收藏">' + icon("close", 12) + '</button>'
        + '</div>';
    }).join("");
  }).catch(function(ex){
    if(seq !== mineSeq) return;
    var list = $("rdmFavList");
    if(list) list.innerHTML = '<div class="rdm-empty">' + esc(ex.message || "收藏加载失败") + '</div>';
  });
}
function openMineDoc(id){
  if(isReqDocEditing() && editingDocId !== id){
    toast("当前文档还有未保存的修改，请先保存或放弃后再打开其它文档", "warn");
    return;
  }
  rrdPendingHead = -1;
  rrdSkipRestore = false;
  rrdOpenDocSurface(id);
}
function unfavMineDoc(id){
  API.del("/api/req-docs/" + encodeURIComponent(id) + "/favorite").then(function(){
    toast("已取消收藏", "fs");
    renderReqDocMine();
  }).catch(function(ex){ toast(ex.message || "取消收藏失败", "bad"); });
}
/* ---------- 参与：跨文档汇总我评论过、被 @ 或回复过的讨论 ----------
   数据按讨论根评论分页；前端按文档聚组，同一文档跨页时合并到第一次出现的位置。
   可见范围由后端逐文档校验，这里不再过滤。 */
var involvedSeq = 0;
var involvedFilter = "all";
var involvedItems = [];
var involvedOffset = 0;
var involvedTotal = 0;
var involvedCounts = { all: 0, unresolved: 0, mentioned: 0 };
var involvedHasMore = false;
var involvedLoading = false;

function involvedFilterBarHTML(){
  return '<div class="rdi-bar">'
    + '<span class="rdi-filters" role="group" aria-label="参与讨论筛选">'
    +   '<button class="chip" type="button" data-rdi-filter="all" aria-pressed="true">全部<span class="n" data-rdi-count="all">0</span></button>'
    +   '<button class="chip" type="button" data-rdi-filter="unresolved" aria-pressed="false">未解决<span class="n" data-rdi-count="unresolved">0</span></button>'
    +   '<button class="chip" type="button" data-rdi-filter="mention" aria-pressed="false">@我<span class="n" data-rdi-count="mentioned">0</span></button>'
    + '</span>'
    + '<span class="rdi-hint" id="rdiHint"></span>'
    + '</div>'
    + '<div class="rdi-list" id="rdiList"></div>'
    + '<div class="rdi-more-wrap" id="rdiMoreWrap" hidden><button class="btn sm ghost" type="button" id="rdiMore">加载更多</button></div>';
}
function involvedQuoteText(s){
  s = String(s || "").replace(/\s+/g, " ").trim();
  if(!s) return "";
  var chars = Array.from(s);
  return chars.length > 60 ? chars.slice(0, 60).join("") + "…" : s;
}
function involvedThreadHTML(it){
  var tags = "";
  if(it.unresolved) tags += '<span class="rdi-tag is-unres">未解决</span>';
  else tags += '<span class="rdi-tag is-done">已解决</span>';
  if(it.mentionedMe) tags += '<span class="rdi-tag is-mention">@ 我</span>';
  var actors = it.actorNames || [];
  var actorText = actors.join("、") + (it.actorMore ? " 等" : "");
  var quote = involvedQuoteText(it.quoteText);
  return '<button class="rdi-row" type="button" data-rdi-open="' + esc(it.docId) + '" data-rdi-cmt="' + esc(it.latestCommentId) + '"'
    + ' title="打开文档并定位到这条讨论">'
    + avatarHTML(it.latestUserName || "—", "rdi-av")
    + '<span class="rdi-main">'
    +   '<span class="rdi-top">'
    +     '<b class="rdi-user">' + esc(it.latestUserName || "—") + '</b>'
    +     '<span class="rdi-time">' + esc(fmtTs(it.latestAt) || "—") + '</span>'
    +     tags
    +   '</span>'
    +   (quote ? '<span class="rdi-quote">' + esc(quote) + '</span>' : '')
    +   '<span class="rdi-body">' + esc(it.latestContent || "") + '</span>'
    +   '<span class="rdi-foot">'
    +     '<span>' + (it.replyCount > 0 ? it.replyCount + ' 条回复' : '暂无回复') + '</span>'
    +     (actorText ? '<span class="rdi-actors">参与：' + esc(actorText) + '</span>' : '')
    +   '</span>'
    + '</span>'
    + '</button>';
}
function involvedGroups(){
  var groups = [], byDoc = {};
  involvedItems.forEach(function(it){
    var g = byDoc[it.docId];
    if(!g){
      g = { docId: it.docId, docTitle: it.docTitle || "未命名文档", reqName: it.reqName || "", items: [], lastAt: "" };
      byDoc[it.docId] = g;
      groups.push(g);
    }
    g.items.push(it);
    if(!g.lastAt || String(it.latestAt || "") > String(g.lastAt)) g.lastAt = it.latestAt || "";
  });
  return groups;
}
function renderReqDocInvolvedList(){
  var list = $("rdiList");
  if(!list) return;
  var hint = $("rdiHint");
  if(hint) hint.textContent = involvedTotal ? "共 " + involvedTotal + " 条讨论" : "";
  var counts = { all: involvedCounts.all, unresolved: involvedCounts.unresolved, mentioned: involvedCounts.mentioned };
  Object.keys(counts).forEach(function(k){
    var el = document.querySelector('[data-rdi-count="' + k + '"]');
    if(el) el.textContent = counts[k] || 0;
  });
  var btns = document.querySelectorAll("#reqDocInvolved [data-rdi-filter]");
  for(var i = 0; i < btns.length; i++){
    btns[i].setAttribute("aria-pressed", btns[i].dataset.rdiFilter === involvedFilter ? "true" : "false");
  }
  var moreWrap = $("rdiMoreWrap"), more = $("rdiMore");
  if(moreWrap) moreWrap.hidden = !involvedHasMore;
  if(more){ more.disabled = involvedLoading; more.textContent = involvedLoading ? "加载中…" : "加载更多"; }
  if(!involvedItems.length){
    if(involvedLoading){
      list.innerHTML = '<div class="reqdoc-empty2">加载中…</div>';
    }else if(involvedFilter === "unresolved"){
      list.innerHTML = UI.emptyState({ icon:"check", compact:true, title:"没有未解决的讨论", text:"你参与的讨论都已标记为已解决。" });
    }else if(involvedFilter === "mention"){
      list.innerHTML = UI.emptyState({ icon:"comment", compact:true, title:"没有提到你的评论", text:"在文档讨论里被 @ 后，会汇总到这里。" });
    }else{
      list.innerHTML = UI.emptyState({ icon:"inbox", compact:true, title:"还没有参与过文档讨论", text:"在文档里评论、被 @ 或回复后，这里会跨文档汇总。" });
    }
    return;
  }
  list.innerHTML = involvedGroups().map(function(g){
    return '<div class="rdi-group">'
      + '<div class="rdi-doc">'
      +   '<b class="rdi-doc-title">' + esc(g.docTitle) + '</b>'
      +   (g.reqName ? '<span class="rdi-doc-proj">' + esc(g.reqName) + '</span>' : '')
      +   '<span class="rdi-doc-c">' + g.items.length + ' 条讨论</span>'
      +   '<span class="rdi-doc-time">最后回复 ' + esc(fmtTs(g.lastAt) || "—") + '</span>'
      + '</div>'
      + g.items.map(involvedThreadHTML).join("")
      + '</div>';
  }).join("");
}
function loadReqDocInvolved(reset){
  var box = $("reqDocInvolved");
  if(!box) return;
  if(reset){
    involvedItems = [];
    involvedOffset = 0;
    involvedTotal = 0;
    involvedHasMore = false;
  }
  var seq = ++involvedSeq;
  involvedLoading = true;
  var params = { offset: involvedOffset, limit: 20 };
  if(involvedFilter === "unresolved") params.unresolved = true;
  if(involvedFilter === "mention") params.mention = true;
  renderReqDocInvolvedList();
  API.get("/api/req-docs/involved-comments", params).then(function(page){
    if(seq !== involvedSeq) return;
    involvedLoading = false;
    page = page || {};
    var rows = page.items || [];
    involvedItems = involvedItems.concat(rows);
    involvedOffset = (page.offset || 0) + rows.length;
    involvedTotal = page.total || 0;
    involvedHasMore = !!page.hasMore;
    involvedCounts = {
      all: page.allCount || 0,
      unresolved: page.unresolvedCount || 0,
      mentioned: page.mentionedCount || 0
    };
    renderReqDocInvolvedList();
  }).catch(function(ex){
    if(seq !== involvedSeq) return;
    involvedLoading = false;
    var list = $("rdiList");
    if(list) list.innerHTML = UI.errorState(ex.message || "参与讨论加载失败");
    var moreWrap = $("rdiMoreWrap");
    if(moreWrap) moreWrap.hidden = true;
  });
}
function renderReqDocInvolved(){
  var box = $("reqDocInvolved");
  if(!box) return;
  box.innerHTML = involvedFilterBarHTML();
  loadReqDocInvolved(true);
}
function setReqDocInvolvedFilter(f){
  if(f !== "all" && f !== "unresolved" && f !== "mention") return;
  if(f === involvedFilter) return;
  involvedFilter = f;
  loadReqDocInvolved(true);
}
function reqDocParentCandidates(reqId, excludeId){
  var banned = excludeId ? reqDocDescendants(excludeId) : {};
  var scope = reqId || "";
  return reqDocList.filter(function(d){
    return (d.reqId || "") === scope && d.id !== excludeId && !banned[d.id];
  }).sort(reqDocSort);
}
/* 上级文档下拉：按 parentId 还原父子关系，DFS 排序并逐层缩进，避免不同层级的同名文档分不清 */
function parentOptionsHTML(list, emptyLabel){
  var byId = {};
  list.forEach(function(d){ byId[d.id] = d; });
  var kids = {}, roots = [];
  list.forEach(function(d){
    var pid = d.parentId || "";
    if(pid && pid !== d.id && byId[pid]) (kids[pid] = kids[pid] || []).push(d);
    else roots.push(d);
  });
  var out = '<option value="">' + esc(emptyLabel) + '</option>';
  (function walk(nodes, depth){
    nodes.slice().sort(reqDocSort).forEach(function(d){
      out += '<option value="' + esc(d.id) + '">' + "　".repeat(Math.min(depth, 6)) + esc(d.title) + '</option>';
      walk(kids[d.id] || [], depth + 1);
    });
  })(roots, 0);
  return out;
}
/* 分类子树 id 集合（含自身）：新建文档选分类后，上级文档只列该分类子树内的文档 */
function reqDocCatSubtreeIds(cid){
  var out = {}; out[cid] = true;
  var cats = docCategories || [], changed = true;
  while(changed){
    changed = false;
    cats.forEach(function(c){ if(!out[c.id] && out[c.parentId || ""]){ out[c.id] = true; changed = true; } });
  }
  return out;
}
/* 分类下拉：只列当前归属范围内的目录（项目按写权限、空间级按非查看者），树形缩进 */
function fillNewReqDocCategories(selected){
  var sel = $("newReqDocCategory");
  if(!sel) return;
  var reqFilter = $("newReqDocProject") ? ($("newReqDocProject").value || "") : "";
  var cats = roleReadOnly() ? [] : (docCategories || []).filter(function(c){ return (c.reqId || "") === reqFilter; });
  var opts = '<option value="">无分类（不放进目录）</option>';
  var byId = {}; cats.forEach(function(c){ byId[c.id] = c; });
  var kids = {}; cats.forEach(function(c){ var pid = c.parentId || ""; if(pid && byId[pid]) (kids[pid] = kids[pid] || []).push(c); });
  var roots = cats.filter(function(c){ var pid = c.parentId || ""; return !pid || !byId[pid]; });
  (function walk(nodes, depth){
    nodes.slice().sort(docCatSort).forEach(function(c){
      opts += '<option value="' + esc(c.id) + '"' + (c.id === selected ? " selected" : "") + '>' + "　".repeat(Math.min(depth, 6) + 1) + esc(c.name) + '</option>';
      walk(kids[c.id] || [], depth + 1);
    });
  })(roots, 0);
  sel.innerHTML = opts;
  sel.value = selected || "";
  if(sel.value !== (selected || "")) sel.value = "";
  if($("newReqDocCatAdd")) $("newReqDocCatAdd").hidden = roleReadOnly();
}
/* 新建文档时就地建分类：选中分类则建为其子分类，否则建在当前归属的顶层；建好直接选中 */
function beginQuickCreateNewDocCat(){
  var sel = $("newReqDocCategory");
  var row = sel && sel.parentNode;
  if(!row || $("newReqDocCatName")) return;
  var parent = sel.value ? docCatById(sel.value) : null;
  var scope = parent ? (parent.reqId || "") : ($("newReqDocProject") ? ($("newReqDocProject").value || "") : "");
  if(!reqDocCatManageable(scope)){
    toast(scope ? "你对该项目只有查看权限，无法维护分类" : "空间级分类仅空间主或管理员可维护", "warn");
    return;
  }
  reqDocCatNameInput({
    anchorEl: row, value: "",
    placeholder: (parent ? "在「" + parent.name + "」下新建子分类" : "在「" + reqDocProjectName(scope) + "」顶层新建分类") + "，回车创建 / Esc 取消",
    inputClass: "nd-cat-input",
    onCommit: function(name){
      API.post("/api/doc-categories", { reqId: scope, name: name, parentId: parent ? parent.id : "" }).then(function(created){
        toast("已创建分类「" + name + "」", "fs");
        if(parent) delete reqDocCollapsedCats[parent.id];
        invalidateDocCategories();
        return loadDocCategories(true).then(function(){
          var id = created && created.id;
          if(!id){
            var hit = (docCategories || []).filter(function(c){
              return (c.reqId || "") === scope && (c.parentId || "") === (parent ? parent.id : "") && c.name === name;
            })[0];
            id = hit ? hit.id : "";
          }
          fillNewReqDocCategories(id);
          syncNewReqDocProjFromCat();
          fillNewReqDocParents("");
          applyDocCatDefaultToNewDoc();
          syncNewReqDocPath();
        });
      }).catch(function(ex){ toast(ex.message || "创建分类失败", "bad"); });
    }
  });
  var input = row.nextSibling;
  if(input && input.classList && input.classList.contains("nd-cat-input")){
    input.id = "newReqDocCatName";
    /* 抽屉内 Esc 只取消输入，不能冒泡到全局把整个新建抽屉关掉 */
    input.addEventListener("keydown", function(e){ if(e.key === "Escape") e.stopPropagation(); });
  }
}
/* 项目下拉：可写项目 + 空间级（关联可选）；查看者无可写范围 */
function fillNewReqDocProjectOptions(selected){
  var proj = $("newReqDocProject");
  if(!proj) return;
  var prev = proj.value;
  function writableProjects(){
    return rt.reqList.filter(function(r){ return !r.archivedAt && canEditReq(r.id); }).map(function(r){
      return Object.assign({}, r, { access:"write" });
    });
  }
  var writable = writableProjects();
  var opts = "";
  if(!roleReadOnly()) opts += '<option value="">空间级（不挂项目）</option>';
  opts += projectOptionsHTML(writable);
  if(!opts) opts = '<option value="">（没有可写范围，无法新建文档）</option>';
  proj.innerHTML = opts;
  var cur = selected === undefined ? prev : selected;
  proj.value = cur || "";
  if(proj.value !== (cur || "")) proj.value = proj.options.length ? proj.options[0].value : "";
  if(!proj.__scopeSelector){
    proj.__scopeSelector = mountSingleScope(proj, {
      mode:"owner", allowNone:true, title:"文档归属",
      projects:writableProjects,
      isProjectDisabled:function(r){ return !!r.archivedAt || !canEditReq(r.id); }
    });
  }
  if(proj.__scopeSelector) syncNewReqDocProjectScopeLabel();
}
function syncNewReqDocProjectScopeLabel(){
  var proj = $("newReqDocProject");
  if(!proj || !proj.__scopeSelector) return;
  proj.__scopeSelector.sync();
  /* 原生 option 保留空间级文案与分类锁定的历史项目名 */
  var opt = proj.options[proj.selectedIndex];
  var text = opt && proj.__scopeSelector.trigger.querySelector(".scope-trigger-value");
  if(text) text.textContent = opt.text;
}
/* 选中分类后项目由分类带出并禁用；未选分类时项目可选（关联非必选） */
function syncNewReqDocProjFromCat(){
  var proj = $("newReqDocProject");
  if(!proj) return;
  var cid = $("newReqDocCategory") ? $("newReqDocCategory").value : "";
  if(cid){
    var c = docCatById(cid);
    var scope = c ? (c.reqId || "") : "";
    proj.innerHTML = scope
      ? '<option value="' + esc(scope) + '">' + esc(reqDocProjectName(scope)) + '</option>'
      : '<option value="">空间级（不挂项目）</option>';
    proj.value = scope;
    proj.disabled = true;
  }else{
    proj.disabled = false;
    fillNewReqDocProjectOptions();
  }
  syncNewReqDocProjectScopeLabel();
  /* disabled 属性观察器随后也会 sync，等它完成再恢复原生 option 文案 */
  Promise.resolve().then(syncNewReqDocProjectScopeLabel);
  syncNewReqDocPath();
}
function fillNewReqDocParents(selected){
  var sel = $("newReqDocParent");
  if(!sel) return;
  var cid = $("newReqDocCategory") ? $("newReqDocCategory").value : "";
  var proj = $("newReqDocProject") ? $("newReqDocProject").value : "";
  var cur = selected === undefined ? sel.value : selected;
  var list;
  if(cid){
    var sub = reqDocCatSubtreeIds(cid);
    list = reqDocList.filter(function(d){ return d.categoryId && sub[d.categoryId]; }).sort(reqDocSort);
    sel.innerHTML = parentOptionsHTML(list, "无（分类根）");
  }else{
    list = reqDocParentCandidates(proj || null, null);
    sel.innerHTML = parentOptionsHTML(list, proj ? "无（作为顶层文档）" : "无（空间级顶层）");
  }
  sel.disabled = !list.length;
  sel.value = cur || "";
  if(sel.value !== (cur || "")) sel.value = "";
  syncNewReqDocPath();
}
/* 位置摘要：归属 › 分类 › 上级，一眼看清文档会落到哪一层 */
function syncNewReqDocPath(){
  var el = $("newReqDocPath");
  if(!el) return;
  var reqId = $("newReqDocProject") ? ($("newReqDocProject").value || "") : "";
  var catSel = $("newReqDocCategory");
  var catLabel = "无分类";
  if(catSel && catSel.value && catSel.selectedIndex >= 0) catLabel = catSel.options[catSel.selectedIndex].text.replace(/^[\s\u3000]+/, "");
  var pSel = $("newReqDocParent");
  var parentLabel = "顶层";
  if(pSel && pSel.value && pSel.selectedIndex >= 0) parentLabel = pSel.options[pSel.selectedIndex].text.replace(/^[\s\u3000]+/, "");
  el.innerHTML = "位置：<b>" + [reqDocProjectName(reqId), catLabel, parentLabel].map(esc).join("</b><i>›</i><b>") + "</b>";
  syncNewReqDocCtx();
}
/* 新建弹窗头部：先说明落点、保存后的去向与唯一必填项 */
function syncNewReqDocCtx(){
  var el = $("newReqDocCtx");
  if(!el) return;
  var reqId = $("newReqDocProject") ? ($("newReqDocProject").value || "") : "";
  el.innerHTML = esc(reqId ? reqDocProjectName(reqId) : "空间级") + " · 保存后进入编辑 · <span class=\"sub-only\">只有名称必填</span>";
}
/* 名称输入行：Enter 提示与字数，和新建工作项的标题行同一套表达 */
function syncNewReqDocTitleCount(){
  var input = $("newReqDocTitle"), out = $("newReqDocTitleCount");
  if(!input || !out) return;
  out.textContent = (input.value || "").length + "/" + (input.maxLength > 0 ? input.maxLength : "");
}
function showNewReqDocError(show){
  var box = $("newReqDocErr"), input = $("newReqDocTitle");
  if(box) box.hidden = !show;
  if(input) input.classList.toggle("invalid", !!show);
}
/* 更多设置收起时也要能看到当前值：类型 + 可见范围 */
function syncNewReqDocMoreSum(){
  var el = $("newReqDocMoreSum");
  if(!el) return;
  var type = docTypeName($("newReqDocType") ? $("newReqDocType").value : "requirement");
  var vis = newReqDocVisValue();
  var visLabel = vis === "members"
    ? "指定 " + Object.keys(docVisPickerState("newDoc").sel).length + " 人"
    : docVisName(vis);
  el.textContent = "类型：" + type + " · 可见范围：" + visLabel;
}
function fillDocParentSelect(doc){
  var sel = $("reqDocParent");
  if(!sel) return;
  var list = reqDocParentCandidates(doc.reqId, doc.id);
  sel.innerHTML = parentOptionsHTML(list, "无（顶层文档）");
  sel.disabled = !list.length;
  sel.value = doc.parentId || "";
  if(sel.value !== (doc.parentId || "")) sel.value = "";
}
/* 编辑页分类下拉：仅列文档所在范围的分类（只读时禁用），可改归类或清空 */
function fillReqDocCategorySelect(doc){
  var sel = $("reqDocCategory");
  if(!sel) return;
  var scope = doc.reqId || "";
  var cats = (docCategories || []).filter(function(c){ return (c.reqId || "") === scope; });
  var byId = {}; cats.forEach(function(c){ byId[c.id] = c; });
  var kids = {}; cats.forEach(function(c){ var pid = c.parentId || ""; if(pid && byId[pid]) (kids[pid] = kids[pid] || []).push(c); });
  var roots = cats.filter(function(c){ var pid = c.parentId || ""; return !pid || !byId[pid]; });
  var opts = '<option value="">无分类</option>';
  (function walk(nodes, depth){
    nodes.slice().sort(docCatSort).forEach(function(c){
      opts += '<option value="' + esc(c.id) + '">' + "　".repeat(Math.min(depth, 6)) + esc(c.name) + '</option>';
      walk(kids[c.id] || [], depth + 1);
    });
  })(roots, 0);
  sel.innerHTML = opts;
  sel.value = doc.categoryId || "";
  if(sel.value !== (doc.categoryId || "")) sel.value = "";
  sel.disabled = reqDocReadOnly || !cats.length;
  ensureReqDocCatHint();
  syncReqDocCatDefaultHint();
}
/* 分类默认可见范围的只读提示：保存不会自动改本文档，避免误解为「换分类就改权限」 */
function ensureReqDocCatHint(){
  if($("reqDocCatDefaultHint")) return;
  var sel = $("reqDocCategory");
  var label = sel && sel.closest("label");
  if(!label) return;
  label.insertAdjacentHTML("afterend",
    '<div id="reqDocCatDefaultHint" hidden style="margin:-4px 0 8px;font-size:11.5px;line-height:1.5;color:var(--text-3);"></div>');
}
function syncReqDocCatDefaultHint(){
  var el = $("reqDocCatDefaultHint");
  if(!el) return;
  var cid = $("reqDocCategory") ? $("reqDocCategory").value : "";
  var c = cid ? docCatById(cid) : null;
  var v = c ? docVisOf(c) : "team";
  var parts = [];
  /* 分类改了但还没保存：明确提示保存动作，避免以为选中即生效 */
  if((cid || "") !== (editingMeta.categoryId || "")){
    parts.push(cid ? "点「保存」后移入分类「" + (c ? c.name : "所选分类") + "」" : "点「保存」后移出当前分类");
  }
  if(c && v !== "team"){
    var n = c.memberCount || 0;
    parts.push("该分类默认" + (v === "personal" ? "「仅自己」" : "「指定 " + n + " 人」")
      + "；保存文档不会自动改变本文档当前的可见范围");
  }
  if(!parts.length){ el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.textContent = parts.join("；");
}
var NEW_DOC_FORMAT_HINTS = {
  markdown: "Markdown：保存为 .md，阅读与老阅读都能直接编辑。",
  sheet: "表格：像 Excel 一样编辑，支持多工作表与单元格批注。",
  univer: "富文本：旧版 Univer 编辑器，仅在需要兼容旧格式时使用。"
};
/* 正文格式各有什么能干什么不能干，在选择处一行说清，不额外开说明弹窗 */
function syncNewReqDocFormatHint(){
  var sel = $("newReqDocFormat"), hint = $("newReqDocFormatHint");
  if(sel && hint) hint.textContent = NEW_DOC_FORMAT_HINTS[sel.value] || "";
}
/* 新建入口的格式选项跟随空间设置：关闭的格式不出现，富文本默认关闭 */
function syncNewReqDocFormatOptions(){
  var sel = $("newReqDocFormat");
  if(!sel) return [];
  var prev = sel.value;
  var allowed = docCreatableFormats();
  sel.disabled = !allowed.length;
  sel.innerHTML = allowed.map(function(f){
    /* 显示名称由空间设置决定（设置 → 新建文档格式），关闭的格式不出现 */
    return '<option value="' + f.key + '">' + esc(f.label || f.key) + '</option>';
  }).join("");
  if(!allowed.length) return allowed;
  var keep = prev && allowed.some(function(f){ return f.key === prev; });
  sel.value = keep ? prev : allowed[0].key;
  return allowed;
}
/* 所有格式都被关闭时，入口直接给出可执行的下一步，而不是让点提交才报错 */
function lockNewReqDocCreateIfNoFormat(){
  var sel = $("newReqDocFormat");
  var none = !sel || !sel.value || !docCreatableFormats().length;
  var ok = $("dlgNewReqDocOk");
  if(ok) ok.disabled = !!none;
  var hint = $("newReqDocFormatHint");
  if(none && hint) hint.textContent = "当前空间已在「设置 → 新建文档格式」关闭全部格式，请联系空间管理员开启。";
}
var newDocTemplateWanted = "";
function openNewReqDocDialog(reqId, opts){
  var sel = $("newReqDocProject");
  if(!sel) return;
  opts = opts || {};
  newDocTemplateWanted = opts.templateId || "";
  var writable = rt.reqList.filter(function(r){ return canEditReq(r.id); });
  var defProj = (reqId && canEditReq(reqId)) ? reqId : (writable.length ? writable[0].id : "");
  var preCat = opts.categoryId || "";
  var preCatObj = preCat ? docCatById(preCat) : null;
  if(preCatObj) defProj = preCatObj.reqId || "";
  fillNewReqDocProjectOptions(defProj);
  showNewReqDocError(false);
  if($("newReqDocTitle")) $("newReqDocTitle").value = "";
  syncNewReqDocTitleCount();
  syncNewReqDocFormatOptions();
  syncNewReqDocFormatHint();
  resetNewReqDocPreview();
  setNewReqDocSource("blank");
  fillDocTypeSelect("newReqDocType", "requirement");
  fillDocTemplateSelect();
  /* 归属先定，分类只列该范围的目录；分类再带出上级文档候选 */
  fillNewReqDocCategories(preCat);
  syncNewReqDocProjFromCat();
  fillNewReqDocParents(opts.parentId || "");
  if(!docCategoriesLoaded){
    loadDocCategories().then(function(){
      var pc = preCat ? docCatById(preCat) : null;
      fillNewReqDocProjectOptions(pc ? (pc.reqId || "") : defProj);
      fillNewReqDocCategories(preCat);
      syncNewReqDocProjFromCat();
      fillNewReqDocParents(opts.parentId || "");
      applyDocCatDefaultToNewDoc();
    });
  }
  setNewReqDocBusy(null);
  lockNewReqDocCreateIfNoFormat();
  ensureNewReqDocVisUI();
  resetNewReqDocVis();
  applyDocCatDefaultToNewDoc();
  if($("newReqDocMore")) $("newReqDocMore").open = true;
  UI.openModal($("dlgNewReqDoc"));
  if(opts.templateId) applyNewDocTemplate(opts.templateId);
  setTimeout(function(){ if($("newReqDocTitle")) $("newReqDocTitle").focus(); }, 40);
}
/* 模板中心「使用」：切到模板来源并选中指定模板；缓存未到货时先拉一次 */
function applyNewDocTemplate(id){
  if(!id) return;
  var use = function(list){
    docTemplatesCache = list || docTemplatesCache || [];
    var tpl = docTemplatesCache.filter(function(t){ return t.id === id; })[0];
    if(!tpl){ toast("模板不存在或已删除", "warn"); return; }
    var sel = $("newReqDocTemplate");
    if(sel) sel.value = tpl.id;
    setNewReqDocSource("template");
    applyDocTemplateToNewDoc();
  };
  if(docTemplatesCache && docTemplatesCache.length) use(docTemplatesCache);
  else API.get("/api/doc-templates").then(use).catch(function(){ toast("模板加载失败", "bad"); });
}
function fillDocTemplateSelect(){
  var sel = $("newReqDocTemplate");
  if(!sel) return;
  sel.innerHTML = '<option value="">空白文档</option>';
  var fill = function(list){
    docTemplatesCache = list;
    sel.innerHTML = '<option value="">空白文档</option>' + list.map(function(t){
      return '<option value="' + esc(t.id) + '">' + esc(t.name) + (t.builtin ? '（内置）' : '') + '</option>';
    }).join("");
    /* 模板异步到货时若已在「使用模板」模式：优先补选模板中心指定的模板，否则选第一套骨架 */
    var tplBtn = document.querySelector('#newReqDocSource [data-docsrc="template"][aria-pressed="true"]');
    if(!sel.value && newDocTemplateWanted && sel.querySelector('option[value="' + newDocTemplateWanted.replace(/"/g, '\\"') + '"]')){
      sel.value = newDocTemplateWanted;
      applyDocTemplateToNewDoc();
    }else if(tplBtn && !sel.value && sel.options.length > 1){
      sel.value = sel.options[1].value;
      applyDocTemplateToNewDoc();
    }
  };
  if(docTemplatesCache){ fill(docTemplatesCache); return; }
  API.get("/api/doc-templates").then(function(list){ fill(list || []); }).catch(function(){ /* 模板加载失败不阻塞新建 */ });
}
/* ---------- 文档模板管理：内置模板只读，自定义模板仅空间主 / 管理员可增删 ---------- */
function canManageDocTpl(){
  var role = currentRole();
  return role === "owner" || role === "admin";
}
var docTplEditingId = null;
var docTplFillSeq = 0;
function openDocTplDialog(){
  resetDocTplForm();
  if($("docTplSearch")) $("docTplSearch").value = "";
  if($("docTplAddBox")) $("docTplAddBox").hidden = !canManageDocTpl();
  UI.openModal($("dlgDocTpl"));
  loadDocTplManage();
}
function resetDocTplForm(){
  docTplEditingId = null;
  docTplFillSeq += 1;
  fillDocTypeSelect("docTplNewType", "requirement");
  if($("docTplNewName")) $("docTplNewName").value = "";
  if($("docTplNewFormat")) $("docTplNewFormat").value = "markdown";
  if($("docTplNewContent")){
    $("docTplNewContent").value = "";
    $("docTplNewContent").disabled = false;
  }
  if($("docTplFormTitle")) $("docTplFormTitle").textContent = "新建自定义模板";
  if($("docTplCancelEdit")) $("docTplCancelEdit").hidden = true;
  resetDocTplAddBtn();
}
function restoreDocTplAddBtn(){
  var btn = $("docTplAddBtn");
  if(!btn) return;
  btn.disabled = false;
  btn.textContent = docTplEditingId ? "保存修改" : "新建模板";
}
/* 存量富文本模板先转成 Markdown 再进编辑框，避免把 HTML 当 Markdown 存回去 */
function fillDocTplSkeleton(t){
  var seq = ++docTplFillSeq;
  var ta = $("docTplNewContent");
  if(!ta) return;
  if(t.format !== "html"){
    ta.value = t.content || "";
    ta.disabled = false;
    restoreDocTplAddBtn();
    return;
  }
  ta.value = "正在把存量富文本模板转成 Markdown…";
  ta.disabled = true;
  var btn = $("docTplAddBtn");
  if(btn){ btn.disabled = true; btn.textContent = "转换中…"; }
  htmlToMarkdownRich(t.content || "").then(function(md){
    if(seq !== docTplFillSeq) return;
    ta.value = md;
    ta.disabled = false;
    restoreDocTplAddBtn();
    toast("富文本模板已转为 Markdown，字体、颜色等样式按 Markdown 降级", "info");
  }).catch(function(){
    if(seq !== docTplFillSeq) return;
    ta.value = t.content || "";
    ta.disabled = false;
    restoreDocTplAddBtn();
    toast("富文本模板转换失败，请重试或改为手工整理正文", "warn");
  });
}
function loadDocTplManage(){
  var list = $("docTplList");
  if(!list) return;
  list.innerHTML = UI.skeletonRows(3);
  API.get("/api/doc-templates").then(function(rows){
    /* 与新建文档下拉共用同一份缓存：增删改后下拉立即同步 */
    docTemplatesCache = rows || [];
    renderDocTplManage();
  }).catch(function(ex){
    list.innerHTML = UI.errorState(ex.message || "模板加载失败");
  });
}
function docTplMatches(t, kw){
  if(!kw) return true;
  var text = (t.name || "") + " " + docTypeName(t.docType) + " " + ((t.format === "html") ? "富文本" : "Markdown");
  return text.toLowerCase().indexOf(kw) !== -1;
}
function renderDocTplManage(){
  var list = $("docTplList");
  if(!list) return;
  var all = docTemplatesCache || [];
  var builtinCount = all.filter(function(t){ return t.builtin; }).length;
  var sum = $("docTplSum");
  if(sum) sum.textContent = "共 " + all.length + " 套 · 内置 " + builtinCount + " / 自定义 " + (all.length - builtinCount);
  var kw = (($("docTplSearch") || {}).value || "").trim().toLowerCase();
  var rows = all.filter(function(t){ return docTplMatches(t, kw); });
  if(!rows.length){
    list.innerHTML = all.length
      ? UI.emptyState({ icon: "search", compact: true, title: "没有匹配的模板", text: "换个关键词，或清空搜索查看全部。" })
      : UI.colEmpty("暂无模板");
    return;
  }
  var canManage = canManageDocTpl();
  list.innerHTML = rows.map(function(t){
    var acts = '<button class="btn sm primary" type="button" data-doc-tpl-use>使用</button>' +
      '<button class="btn sm ghost" type="button" data-doc-tpl-prev aria-expanded="false">预览</button>';
    if(t.editable) acts += '<button class="btn sm ghost" type="button" data-doc-tpl-edit>编辑</button>';
    if(canManage) acts += '<button class="btn sm ghost" type="button" data-doc-tpl-copy>复制</button>';
    if(t.deletable) acts += '<button class="btn sm danger" type="button" data-doc-tpl-del>删除</button>';
    return '<div class="cfg-row doc-tpl-row" data-doc-tpl="' + esc(t.id) + '">' +
      '<span class="doc-tpl-name">' + esc(t.name) + (t.builtin ? '<span class="tag">内置</span>' : '') + '</span>' +
      '<span class="doc-tpl-meta">' + esc(docTypeName(t.docType)) + ' · ' + (t.format === "html" ? "富文本（套用时转 Markdown）" : "Markdown") + '</span>' +
      '<span class="doc-tpl-acts">' + acts + '</span>' +
      '</div>' +
      '<pre class="doc-tpl-skel" hidden>' + esc(t.content || "（空模板）") + '</pre>';
  }).join("");
}
function docTplById(id){
  return (docTemplatesCache || []).filter(function(t){ return t.id === id; })[0];
}
function useDocTpl(id){
  var t = docTplById(id);
  if(!t){ toast("模板不存在或已删除", "warn"); return; }
  UI.closeModal($("dlgDocTpl"));
  openNewReqDocDialog(reqDocReqFilter || undefined, { templateId: id });
}
function editDocTpl(id){
  var t = docTplById(id);
  if(!t || !t.editable){ toast("只有空间主 / 管理员可以编辑自定义模板", "warn"); return; }
  docTplEditingId = id;
  if($("docTplNewName")) $("docTplNewName").value = t.name || "";
  fillDocTypeSelect("docTplNewType", t.docType || "requirement");
  if($("docTplNewFormat")) $("docTplNewFormat").value = "markdown";
  fillDocTplSkeleton(t);
  if($("docTplFormTitle")) $("docTplFormTitle").textContent = "编辑模板「" + t.name + "」";
  if($("docTplCancelEdit")) $("docTplCancelEdit").hidden = false;
  if($("docTplAddBox")) $("docTplAddBox").hidden = false;
  if($("docTplAddBox")) $("docTplAddBox").scrollIntoView({ block: "nearest" });
}
function copyDocTpl(id){
  var t = docTplById(id);
  if(!t || !canManageDocTpl()){ toast("只有空间主 / 管理员可以新建模板", "warn"); return; }
  docTplEditingId = null;
  var name = (t.name || "模板") + " 副本";
  if(name.length > 20) name = name.slice(0, 20);
  if($("docTplNewName")) $("docTplNewName").value = name;
  fillDocTypeSelect("docTplNewType", t.docType || "requirement");
  if($("docTplNewFormat")) $("docTplNewFormat").value = "markdown";
  fillDocTplSkeleton(t);
  if($("docTplFormTitle")) $("docTplFormTitle").textContent = "新建自定义模板（复制自「" + t.name + "」）";
  if($("docTplCancelEdit")) $("docTplCancelEdit").hidden = false;
  /* 富文本模板正在转换时保留「转换中…」与禁用，别在这里抢回按钮态 */
  if(!$("docTplNewContent") || !$("docTplNewContent").disabled) resetDocTplAddBtn();
  if($("docTplAddBox")) $("docTplAddBox").hidden = false;
  if($("docTplNewName")) $("docTplNewName").focus();
}
function toggleDocTplSkel(btn){
  var row = btn.closest("[data-doc-tpl]");
  var pre = row && row.nextElementSibling;
  if(!pre || !pre.classList.contains("doc-tpl-skel")) return;
  var on = pre.hidden;
  pre.hidden = !on;
  btn.setAttribute("aria-expanded", on ? "true" : "false");
  btn.textContent = on ? "收起" : "预览";
}
function resetDocTplAddBtn(){
  var btn = $("docTplAddBtn");
  if(btn){ btn.disabled = false; btn.textContent = "新建模板"; }
}
function saveDocTpl(){
  if(!canManageDocTpl()){ toast("只有空间主 / 管理员可以维护模板", "warn"); return; }
  if($("docTplNewContent").disabled){ toast("正文还在转换成 Markdown，稍等一下再保存", "warn"); return; }
  var name = ($("docTplNewName").value || "").trim();
  if(!name){ toast("请填写模板名称", "warn"); $("docTplNewName").focus(); return; }
  var content = $("docTplNewContent").value || "";
  if(!content.trim()){ toast("请填写正文骨架", "warn"); $("docTplNewContent").focus(); return; }
  if(name.length > 20){ toast("模板名称不能超过 20 字", "warn"); $("docTplNewName").focus(); return; }
  var body = {
    name: name,
    docType: $("docTplNewType").value || "other",
    format: "markdown",
    content: content
  };
  var editing = docTplEditingId;
  var btn = $("docTplAddBtn");
  if(btn){ btn.disabled = true; btn.textContent = editing ? "保存中…" : "新建中…"; }
  var req = editing
    ? API.put("/api/doc-templates/" + encodeURIComponent(editing), body)
    : API.post("/api/doc-templates", body);
  req.then(function(){
    toast(editing ? "已保存模板「" + name + "」" : "已新建模板「" + name + "」", "fs");
    resetDocTplForm();
    if($("docTplAddBox")) $("docTplAddBox").hidden = !canManageDocTpl();
    loadDocTplManage();
  }).catch(function(ex){
    toast(ex.message || (editing ? "保存模板失败" : "新建模板失败"), "bad");
    resetDocTplAddBtn();
    if(btn) btn.textContent = editing ? "保存修改" : "新建模板";
  });
}
function deleteDocTpl(id){
  if(!canManageDocTpl()){ toast("只有空间主 / 管理员可以删除模板", "warn"); return; }
  var t = (docTemplatesCache || []).filter(function(x){ return x.id === id; })[0];
  if(!t || t.builtin) return;
  UI.showConfirm({
    title: "删除模板",
    msg: "删除后新建文档时不再出现「" + esc(t.name) + "」；已用该模板创建的文档不受影响。",
    okText: "删除"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/doc-templates/" + encodeURIComponent(id)).then(function(){
      toast("已删除模板「" + t.name + "」", "fs");
      loadDocTplManage();
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
function setNewReqDocSource(src){
  var source = src === "file" || src === "template" ? src : "blank";
  var btns = document.querySelectorAll("#newReqDocSource [data-docsrc]");
  for(var i = 0; i < btns.length; i++){
    btns[i].setAttribute("aria-pressed", btns[i].dataset.docsrc === source ? "true" : "false");
  }
  showEl($("newReqDocBlankBody"), source === "blank");
  showEl($("newReqDocTemplateBody"), source === "template");
  showEl($("newReqDocFileBody"), source === "file");
  if(source === "blank") resetNewReqDocPreview();
  if(source === "template"){
    var t = $("newReqDocTemplate");
    /* 快捷创建：进模板模式就预选第一套骨架，不让用户面对「模板：空白文档」 */
    if(t && !t.value && t.options.length > 1) t.value = t.options[1].value;
    applyDocTemplateToNewDoc();
  }
}
/* 模板自带类型与格式：选中即同步，省掉两处重复选择 */
function applyDocTemplateToNewDoc(){
  var sel = $("newReqDocTemplate");
  if(!sel || !sel.value || !docTemplatesCache) return;
  var tpl = docTemplatesCache.filter(function(t){ return t.id === sel.value; })[0];
  if(!tpl) return;
  if(tpl.docType && $("newReqDocType")) $("newReqDocType").value = tpl.docType;
  /* 模板统一按 Markdown 新建：存量富文本模板在提交时转成 Markdown */
  if($("newReqDocFormat")) $("newReqDocFormat").value = "markdown";
  syncNewReqDocFormatHint();
  syncNewReqDocMoreSum();
}
/* 按扩展名判断导入形态：word / markdown / html / excel */
function reqDocFileKind(name){
  var m = /\.([^.]+)$/.exec(String(name || ""));
  var ext = m ? m[1].toLowerCase() : "";
  if(ext === "docx" || ext === "doc") return "word";
  if(ext === "md" || ext === "markdown" || ext === "txt") return "markdown";
  if(ext === "html" || ext === "htm") return "html";
  if(ext === "xlsx") return "excel";
  return null;
}
var REQ_SHEET_FILE_MAX = 20 * 1024 * 1024;
function reqDocFileMax(){ return APP_LIMITS.uploadMaxBytes; }
function limitLabel(n){ return sizeLabel(n); }
/* 与服务端 CONTENT_MAX 对齐：Markdown / 富文本 / HTML 正文按字符数计，超限直接拒绝 */
var REQ_DOC_CONTENT_MAX = 12000000;
var REQ_DOC_CONTENT_HINT = "文档内容超过 12MB 上限，请压缩图片或拆分成多篇后再保存";
var REQ_DOC_FILE_HINT = "暂不支持该文件格式，请上传 Word、Markdown、TXT、HTML 或 Excel(.xlsx) 文件";
function readArrayBuffer(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onload = function(){ resolve(reader.result); };
    reader.onerror = function(){ reject(new Error("读取文件失败")); };
    reader.readAsArrayBuffer(file);
  });
}
function excelFileToSnapshot(file){
  return ensureExcelJs().then(function(){ return readArrayBuffer(file); })
    .then(function(buf){ return excelToSnapshot(buf, { filename: file.name.replace(/\.[^.]+$/, "") }); })
    .then(function(res){ return res.snapshot; });
}
function reqDocFileExt(name){
  var m = /\.([^.]+)$/.exec(String(name || ""));
  return m ? m[1].toLowerCase() : "";
}
/* 预览用沙箱文档：与阅读页排版接近，图片按容器宽度收缩 */
function docPreviewDocument(inner){
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>'
    + 'body{margin:0;padding:16px 20px;font:14px/1.75 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#1f2329;background:#fff;word-break:break-word;}'
    + 'img{max-width:100%;height:auto;}'
    + 'table{border-collapse:collapse;width:100%;margin:10px 0;}'
    + 'caption{text-align:left;font-weight:600;font-size:13px;color:#646a73;padding:2px 0 6px;}'
    + 'td,th{border:1px solid #dcdfe6;padding:6px 8px;font-size:13px;vertical-align:top;}'
    + 'td{white-space:pre-wrap;}'
    + 'th{background:#f5f7fa;text-align:left;}'
    + 'pre{background:#f6f8fa;padding:10px 12px;border-radius:6px;overflow:auto;white-space:pre-wrap;}'
    + 'h1,h2,h3,h4,h5,h6{margin:14px 0 8px;line-height:1.4;}'
    + 'blockquote{margin:8px 0;padding-left:12px;border-left:3px solid #dcdfe6;color:#646a73;}'
    + 'hr{border:0;border-top:1px solid #dcdfe6;margin:14px 0;}'
    + '</style></head><body>' + (inner || "") + '</body></html>';
}
function countDocImages(html){
  var m = String(html || "").match(/<img\b/gi);
  return m ? m.length : 0;
}
function docImportMetaText(file, label, html, extra){
  var imgs = countDocImages(html);
  var parts = [file.name, label, imgs ? ("含 " + imgs + " 张图片") : "无内嵌图片"];
  if(reqDocFileExt(file.name) === "doc"){
    parts.push("旧版 .doc 只能保留文字，建议另存为 .docx 再导入");
  }else if(reqDocFileExt(file.name) === "html" || reqDocFileExt(file.name) === "htm"){
    parts.push("脚本、外链样式与相对路径资源不会导入，交互需作为 HTML 附件预览");
  }
  if(extra) parts.push(extra);
  return parts.join(" · ");
}
/* Word 由服务端转 HTML（内嵌图片已转 data URL），返回清洗后的正文 */
function fetchWordImport(file){
  var fd = new FormData();
  fd.append("file", file);
  var url = API.url("/api/req-docs/import-word" +
    (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
  return fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers: { "X-XSRF-TOKEN": csrfCookie() },
    body: fd
  }).then(function(res){
    if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
    return res.json().catch(function(){ return null; });
  }).then(function(json){
    if(!json || json.code !== 0){ throw new Error((json && json.message) || "导入失败"); }
    return json.data || {};
  });
}
function showNewReqDocPreview(meta, html){
  /* 窄视口下元信息会单行省略，完整文案挂 title，别让文件名彻底看不到 */
  if($("newReqDocPreviewMeta")){
    $("newReqDocPreviewMeta").textContent = meta;
    $("newReqDocPreviewMeta").title = meta;
  }
  if($("newReqDocPreviewFrame")) $("newReqDocPreviewFrame").srcdoc = docPreviewDocument(html);
  if($("newReqDocPreview")) $("newReqDocPreview").hidden = false;
}
function resetNewReqDocPreview(){
  newReqDocParsed = null;
  newReqDocParseSeq++;
  if($("newReqDocFile")) $("newReqDocFile").value = "";
  if($("newReqDocPreview")) $("newReqDocPreview").hidden = true;
  if($("newReqDocPreviewFrame")) $("newReqDocPreviewFrame").removeAttribute("srcdoc");
}
/* 选文件后只解析成预览，不写库；点「新建并编辑」时才用这份内容建文档 */
function parseNewReqDocFile(file){
  var kind = reqDocFileKind(file.name);
  var seq = ++newReqDocParseSeq;
  var stale = function(){ return seq !== newReqDocParseSeq; };
  newReqDocParsed = null;
  if($("newReqDocPreview")) $("newReqDocPreview").hidden = true;
  if(!kind){
    return Promise.reject(new Error(REQ_DOC_FILE_HINT));
  }
  if(kind === "excel"){
    return excelFileToSnapshot(file).then(function(snap){
      if(stale()) return;
      var sheets = (snap.sheetOrder || []).length;
      newReqDocParsed = { file: file, kind: kind, content: JSON.stringify(snap), format: "sheet" };
      showNewReqDocPreview(file.name + " · Excel · " + sheets + " 个工作表（导入后保留样式与公式）",
        sheetSnapshotToHtml(snap));
    });
  }
  if(kind === "word"){
    return fetchWordImport(file).then(function(data){
      if(stale()) return;
      var html = data.content || "";
      if(!html) throw new Error("文档内容为空或无法识别");
      return htmlToMarkdownRich(html).then(function(md){
        if(stale()) return;
        newReqDocParsed = { file: file, kind: kind, content: md, format: "markdown" };
        showNewReqDocPreview(docImportMetaText(file, "Word → Markdown"
          + (data.warnings ? " · " + data.warnings : ""), html,
          "表格与图片保留，字体、颜色等样式按 Markdown 降级"), html);
      });
    });
  }
  var read = kind === "html" ? readHtmlFile(file) : readTextFile(file);
  return read.then(function(text){
    if(kind === "html"){
      return loadMarkdownLib().then(function(){
        if(stale()) return;
        return normalizeImportedHtml(text).then(function(html){
          if(stale()) return;
          var safe = window.DOMPurify.sanitize(html);
          return htmlToMarkdownRich(html).then(function(md){
            if(stale()) return;
            newReqDocParsed = { file: file, kind: kind, content: md, format: "markdown" };
            showNewReqDocPreview(docImportMetaText(file, "HTML → Markdown", safe,
              "表格与图片保留，样式按 Markdown 降级"), safe);
          });
        });
      });
    }
    if(reqDocFileExt(file.name) === "txt"){
      if(stale()) return;
      newReqDocParsed = { file: file, kind: kind, content: text, format: "markdown" };
      showNewReqDocPreview(docImportMetaText(file, "纯文本", ""), "<pre>" + esc(text) + "</pre>");
      return;
    }
    return loadMarkdownLib().then(function(){
      if(stale()) return;
      var html = "";
      try{ html = window.marked.parse(text, { gfm: true, breaks: false }); }catch(e){ html = ""; }
      var safe = window.DOMPurify.sanitize(html);
      newReqDocParsed = { file: file, kind: kind, content: text, format: "markdown" };
      showNewReqDocPreview(docImportMetaText(file, "Markdown", safe), safe);
    });
  });
}
function closeNewReqDocDialog(){
  showNewReqDocError(false);
  var d = $("dlgNewReqDoc");
  if(d) UI.closeModal(d);
}
/* 阅读页文末关联区的空态/失败态：一行灰字即可，不用编辑页那种虚线大框 */
function rrdRelNone(text, retry){
  return '<div class="rrd-rel-none">' + esc(text)
    + (retry ? ' <button class="link-btn" type="button" data-rrd-rel-retry>重试</button>' : "") + '</div>';
}
/* 关联清单渲染：编辑页与阅读页共用一套行，容器与空态由 opts 给；
   过期响应按容器上记录的 docId 判定，两个视图各自刷新互不覆盖。 */
function reqDocTaskRow(t){
  var status = t.boardColumn === "done" ? "已完成" : colName(t.boardColumn);
  return '<button class="req-expand-doc" type="button" data-reqdoc-task="' + esc(t.id) + '">'
    + '<span class="rd-title">' + typeBadgeHTML(t.itemType) + esc(t.title) + taskPublicationHTML(t) + '</span>'
    + '<span class="rd-meta">' + esc(status) + ' · ' + esc(t.owner || "未指派")
    + (t.dueDate ? ' · 截止 ' + esc(String(t.dueDate).substring(0, 10)) : '') + '</span></button>';
}
function loadReqDocTasks(id, opts){
  opts = opts || {};
  var list = opts.list || $("reqDocTaskList");
  var count = opts.count || $("reqDocTaskCount");
  if(!list || !id) return;
  var key = String(id);
  list.dataset.docId = key;
  list.innerHTML = '<div class="tl-empty">加载中…</div>';
  if(count) count.textContent = "";
  return API.getAllPages("/api/req-docs/" + encodeURIComponent(id) + "/tasks").then(function(tasks){
    if(list.dataset.docId !== key) return;
    if(count) count.textContent = (!opts.reader || tasks.length) ? "（" + tasks.length + "）" : "";
    if(!tasks.length){
      list.innerHTML = opts.reader ? rrdRelNone("还没有关联工作项")
        : UI.colEmpty("还没有关联工作项", "inbox", "可从当前文档直接新建");
      return;
    }
    list.innerHTML = tasks.map(reqDocTaskRow).join("");
  }).catch(function(ex){
    if(list.dataset.docId !== key) return;
    list.innerHTML = opts.reader ? rrdRelNone("关联工作项加载失败", true) : UI.errorState(ex.message || "关联工作项加载失败");
  });
}
function demandStatusName(st){
  if(st === "pass") return "已通过";
  if(st === "plan") return "已排期";
  if(st === "done") return "已完成";
  if(st === "closed") return "已关闭";
  if(st === "rej") return "已拒绝";
  if(st === "canceled" || st === "cancelled") return "已取消";
  return "待评审";
}
function loadReqDocDemands(id, opts){
  opts = opts || {};
  var list = opts.list || $("reqDocDemandList");
  var count = opts.count || $("reqDocDemandCount");
  if(!list || !id) return;
  var key = String(id);
  list.dataset.docId = key;
  list.innerHTML = '<div class="tl-empty">加载中…</div>';
  if(count) count.textContent = "";
  return API.getAllPages("/api/req-docs/" + encodeURIComponent(id) + "/demands").then(function(rows){
    if(list.dataset.docId !== key) return;
    rows = rows || [];
    if(count) count.textContent = rows.length ? "（" + rows.length + "）" : "";
    if(!rows.length){
      list.innerHTML = opts.reader ? rrdRelNone("还没有关联需求")
        : UI.colEmpty("还没有关联需求", "inbox", "到需求池打开需求详情，在「关联文档」里挑这份文档");
      return;
    }
    list.innerHTML = rows.map(function(d){
      return '<button class="req-expand-doc" type="button" data-doc-demand="' + esc(d.id) + '" title="查看需求详情">'
        + '<span class="rd-title">' + esc(d.title) + '</span>'
        + '<span class="rd-meta">' + esc(demandStatusName(d.status)) + ' · ' + esc(priName(d.priority)) + '</span></button>';
    }).join("");
  }).catch(function(ex){
    if(list.dataset.docId !== key) return;
    list.innerHTML = opts.reader ? rrdRelNone("关联需求加载失败", true) : UI.errorState(ex.message || "关联需求加载失败");
  });
}
function refreshReqDocTasksIfOpen(){
  var page = $("reqDocEditPage");
  if(editingDocId && page && !page.hidden) loadReqDocTasks(editingDocId);
}
/* 工作项的文档归属或完成状态变了：文档列表里的工作项计数要一起刷新 */
function refreshReqDocListIfOpen(){
  if(activeView !== "requirements") return;
  loadReqDocs(true);
}
/* SSE：文档视图不活跃时收到 reqdoc 变更，只记过期；进视图时由 enterRequirementsView 补拉 */
function markReqDocListStale(){
  reqDocServerStale = true;
}
function createReqDocTask(){
  if(reqDocReadOnly){ toast("你对该项目只有查看权限", "warn"); return; }
  ensureReqDocSaved(function(){
    if(!editingDocId) return;
    openTaskDrawer("backlog", null, { reqId: editingMeta.reqId, reqDocId: editingDocId });
  });
}
function setNewReqDocBusy(label){
  var ok = $("dlgNewReqDocOk");
  var only = $("dlgNewReqDocCreateOnly");
  if(only) only.disabled = !!label;
  if(!ok) return;
  ok.disabled = !!label;
  ok.textContent = label || "新建并编辑";
}
var docSnapshotSeq = 0;
/* HTML → Univer 快照：新建、导入、读时升级共用同一条转换路径 */
function univerSnapshotOfHtml(html){
  return docEditorDep().then(function(ed){
    return Promise.all([ed.ensureVendor(), loadDocUniverIO()]).then(function(){
      var unitId = "hg-doc-" + Date.now().toString(36) + (++docSnapshotSeq);
      /* 无尺寸的 <img> 先按原图补宽高，否则 Univer 会按 100×100 建图；
         转换后把部署前缀剥掉，快照入库仍然只存站内相对路径 */
      return ed.fitHtmlImageSizes(reqDocHtmlPadImg(html || "")).then(function(fitted){
        return reqDocSnapStrip(JSON.stringify(htmlToSnapshot(fitted, unitId)));
      });
    });
  });
}
/* 新建 / 导入内容归一化：Markdown 原样保存，HTML 转快照，表格保持原样 */
function contentToDocSnapshot(content, format){
  if(format === "markdown" || format === "sheet" || format === "univer"){
    return Promise.resolve({ content: content || "", format: format });
  }
  if(format === "html"){
    return univerSnapshotOfHtml(content).then(function(snap){ return { content: snap, format: "univer" }; });
  }
  return Promise.resolve({ content: content || "", format: "markdown" });
}
function submitNewReqDoc(keepList){
  var ok = $("dlgNewReqDocOk");
  if(ok && ok.disabled) return;
  showNewReqDocError(false);
  var categoryId = $("newReqDocCategory") ? $("newReqDocCategory").value : "";
  var reqId = $("newReqDocProject").value;   // 空 = 空间级（关联可选）
  var title = ($("newReqDocTitle").value || "").trim();
  if(reqId && !canEditReq(reqId)){ toast("你对该项目只有查看权限", "warn"); return; }
  if(!reqId && roleReadOnly()){ toast("你是只读成员，无法新建文档", "warn"); return; }
  if(categoryId){
    var cat = docCatById(categoryId);
    if(!cat){ toast("所选分类不存在，请刷新后重试", "warn"); return; }
    if((cat.reqId || "") !== (reqId || "")){ toast("文档归属项目须与所选分类一致", "warn"); return; }
  }
  var source = document.querySelector('#newReqDocSource [data-docsrc][aria-pressed="true"]');
  var sourceKind = source ? source.dataset.docsrc : "blank";
  var isFile = sourceKind === "file";
  var isTemplate = sourceKind === "template";
  var file = isFile && $("newReqDocFile") ? $("newReqDocFile").files[0] : null;
  if(isFile && !file){ toast("请选择要上传的文件", "warn"); return; }
  var fileLimit = file && reqDocFileKind(file.name) === "excel" ? REQ_SHEET_FILE_MAX : reqDocFileMax();
  if(file && file.size > fileLimit){
    toast("文件超过 " + limitLabel(fileLimit) + "，请拆分后再导入", "warn");
    return;
  }
  var kind = file ? reqDocFileKind(file.name) : null;
  if(isFile && !kind){ toast(REQ_DOC_FILE_HINT, "warn"); return; }
  if(!title && file) title = file.name.replace(/\.[^.]+$/, "");
  if(!title){
    showNewReqDocError(true);
    toast("请填写文档名称", "warn");
    $("newReqDocTitle").focus();
    return;
  }
  if(isTemplate && !(docTemplatesCache && $("newReqDocTemplate").value)){
    toast("模板还没加载好，请稍候或改用空白文档", "warn");
    return;
  }
  if(isFile && (!newReqDocParsed || newReqDocParsed.file !== file)){
    toast("文件尚未解析完成，请稍候或重新选择文件", "warn");
    return;
  }
  var format = $("newReqDocFormat") ? $("newReqDocFormat").value : "markdown";
  var content = "";
  var tpl = null;
  if(isFile){
    /* 预览时已经转换/清洗过，这里直接写入同一份内容，保证所见即所得 */
    format = newReqDocParsed.format;
    content = newReqDocParsed.content;
  }else if(isTemplate && $("newReqDocTemplate") && $("newReqDocTemplate").value && docTemplatesCache){
    var tplId = $("newReqDocTemplate").value;
    tpl = docTemplatesCache.filter(function(t){ return t.id === tplId; })[0];
    if(tpl){ content = tpl.content || ""; format = tpl.format || format; }
  }
  var parentId = $("newReqDocParent") ? $("newReqDocParent").value : "";
  var visibility = newReqDocVisValue();
  var memberIds = visibility === "members" ? Object.keys(docVisPickerState("newDoc").sel) : [];
  if(visibility === "members" && !memberIds.length){
    toast("「指定成员」至少要选一位成员", "warn");
    showEl($("newReqDocWhoField"), true);
    return;
  }
  setNewReqDocBusy(isFile ? "导入文档…" : "新建文档…");
  /* 存量富文本模板在新建时转成 Markdown，不再新建出旧格式；再把最终格式交给新建接口 */
  var prepare = Promise.resolve();
  if(isTemplate && tpl && format === "html"){
    prepare = htmlToMarkdownRich(content).then(function(md){
      content = md;
      format = "markdown";
    });
  }
  prepare = prepare.then(function(){
    if(format !== "markdown" && format !== "sheet" && format !== "univer"){
      throw new Error("请选择正文格式");
    }
    if(!docFormatEnabled(format)){
      throw new Error(format === "markdown"
        ? "当前空间已关闭文档新建，请在「设置 → 新建文档格式」中开启或改用其他格式"
        : format === "sheet"
          ? "当前空间已关闭表格新建，请在「设置 → 新建文档格式」中开启或改用其他格式"
          : "当前空间已关闭富文本新建，请在「设置 → 新建文档格式」中开启或改用其他格式");
    }
    return contentToDocSnapshot(content, format).then(function(res){
      content = res.content;
      format = res.format;
    });
  });
  prepare.then(function(){
    /* Univer 快照通常比 HTML 更大：转换后再检查，避免白等一次失败请求 */
    if(format !== "sheet" && content && content.length > REQ_DOC_CONTENT_MAX){
      throw new Error(REQ_DOC_CONTENT_HINT);
    }
    var memberRoles = visibility === "members" ? docVisRolesPayload("newDoc") : {};
    return API.post("/api/req-docs", {
      reqId: reqId || null, title: title, content: content, status: "draft",
      format: format, docType: ($("newReqDocType") && $("newReqDocType").value) || "requirement", parentId: parentId || null,
      categoryId: categoryId || "", visibility: visibility, memberIds: memberIds, memberRoles: memberRoles
    });
  })
    .then(function(doc){
      if(keepList){
        closeNewReqDocDialog();
        loadReqDocs(true);
        toast("已创建「" + doc.title + "」，留在列表", "fs");
        return;
      }
      if(isFile){
        finishNewReqDocImport(doc, file.name, format);
        return;
      }
      closeNewReqDocDialog();
      openReqDocAfterCreate(doc.id, format);
      toast("已创建「" + doc.title + "」，接着写正文", "fs");
    })
    .catch(function(ex){
      toast("新建文档失败：" + (ex.message || "网络异常"), "bad");
    })
    .then(function(){ setNewReqDocBusy(null); });
}
function readTextFile(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onload = function(){ resolve(String(reader.result || "")); };
    reader.onerror = function(){ reject(new Error("读取文件失败")); };
    reader.readAsText(file, "utf-8");
  });
}
/* HTML 文件常见 GBK/GB18030 导出：先看 BOM 与 <meta charset>，再按实际编码解码，
   否则本地导出的中文页面会整篇乱码。 */
function readHtmlFile(file){
  return docHtmlImportDep().then(function(m){
    return new Promise(function(resolve, reject){
      var reader = new FileReader();
      reader.onload = function(){
        try{ resolve(m.decodeHtmlBytes(reader.result)); }
        catch(e){ reject(new Error("读取文件失败")); }
      };
      reader.onerror = function(){ reject(new Error("读取文件失败")); };
      reader.readAsArrayBuffer(file);
    });
  });
}
function finishNewReqDocImport(doc, fileName, format){
  closeNewReqDocDialog();
  openReqDocAfterCreate(doc.id, format);
  toast("已导入「" + fileName + "」为" + docFormatLabel(format) + "，可直接在线编辑", "fs");
}
/* 新建 / 导入 / 复制后的落点：Markdown 与「点阅读页打开」走同一条路，落到阅读页的单一可编辑面
   （标题 + 正文 Vditor），表格与存量富文本仍进整页编辑页。以前一律进整页编辑页，
   Markdown 会停在源码分屏框里，要再从阅读页点一次才回到正常编辑面。 */
function openReqDocAfterCreate(id, format, listReady){
  if(docFormatOf(format) !== "markdown"){
    loadReqDocs(true);
    openReqDocEditor(id);
    return;
  }
  /* 先亮出阅读面（覆盖态不切页签），列表就绪后再落到正文 */
  rrdEnterOverlay();
  (listReady ? Promise.resolve() : loadReqDocs(true)).then(function(){
    if(activeView !== "requirements") return;
    rrdEnterOverlay();
    if(reqDocById(id)) loadReqDocSplitDoc(id);
    else toast("文档已创建，但目录还没刷新出来；稍后点目录里的这篇文档即可打开", "warn");
  });
}
function openReqDocEditor(id){
  var seq = ++reqDocOpenSeq;
  reqDocPendingNav = null;
  cancelMdPreview();
  closeReqFind();
  setReqDocHydrating(false);
  API.get("/api/req-docs/" + encodeURIComponent(id)).then(function(doc){
    if(seq !== reqDocOpenSeq) return;   // 连续点开多份：丢弃过期的响应
    var fmt0 = docFormatOf(doc.format);
    if(fmt0 === "univer" || fmt0 === "html") return loadDocUniverIO().then(function(){ return doc; });
    if(fmt0 === "sheet") return loadDocSheetEditor().then(function(){ return doc; });
    return doc;
  }).then(function(doc){
    if(!doc || seq !== reqDocOpenSeq) return;
    editingDocId = doc.id;
    recordReqDocRecent(doc);
    /* 换文档后成员可见范围可能不同，先丢弃上一份的候选 */
    if(reqDocCommentMention) reqDocCommentMention.reset();
    state.reqDocId = doc.id;
    reqDocDirty = false;
    editingMeta = {
      title: doc.title || "",
      reqId: doc.reqId || "",
      status: doc.status || "draft",
      format: docFormatOf(doc.format),
      docType: doc.docType || "other",
      parentId: doc.parentId || "",
      categoryId: doc.categoryId || "",
      publishedAt: doc.publishedAt || null,
      ownerUserId: doc.ownerUserId || "",
      owner: doc.owner || "",
      visibility: docVisOf(doc),
      following: !!doc.following,
      updatedAt: doc.updatedAt || ""
    };
    syncReqDocFollowBtn();
    /* 换文档：清掉上一份的自动保存计时、冲突锁定与失败提示，基线上移到服务器版本 */
    clearReqDocAutoTimers();
    reqDocAutoBlocked = false;
    reqDocAutoRetryDelay = 0;
    reqDocAutoErrorToasted = false;
    reqDocSessionSaved = false;
    reqDocLastSavedTs = Date.parse(doc.updatedAt) || 0;
    bindReqDocNetWatch();
    /* 先让编辑页可见，再创建编辑器：隐藏容器里量出来的宽高是 0 */
    if($("reqDocListPage")) $("reqDocListPage").hidden = true;
    if($("reqDocEditPage")) $("reqDocEditPage").hidden = false;
    document.body.classList.remove("doc-cmt-open");
    document.body.classList.remove("doc-reader-open");
    setReqDocCommentsOpen(false);
    reqDocReadOnly = !canEditDocBody(doc);
    reqDocCanComment = canCommentDoc(doc);
    reqDocOwnerLocked = !reqDocReadOnly && !canEditDoc(doc);
    if(docLeaseState.docId && docLeaseState.docId !== doc.id) docLeaseStop(true);
    if(!reqDocReadOnly) docLeaseEnsure(doc.id, doc);
    else docLeasePeek(doc.id, doc);
    fillReqDocEditor(doc);
    applyReqDocReadOnly(reqDocReadOnly);
    refreshReqDocPublishBtn();
    refreshReqDocShareBtn();
    syncReqDocPageHead();
    syncRrdDocTitle();
    setTocVisible(tocVisiblePref());
    activityUI.loadInto($("reqDocActivityList"), "/api/req-docs/" + encodeURIComponent(doc.id) + "/activities");
    loadReqDocTasks(doc.id);
    loadReqDocDemands(doc.id);
    setReqDocCommentQuote(null);
    reqDocLatestSel = null;
    setReqDocReplyTo(null);
    clearDocCommentFiles("editor");
    loadReqDocComments(doc.id);
    loadReqDocAttachments(doc.id);
    if(!reqDocReadOnly) setTimeout(function(){ checkDraftRecovery(doc.id); }, 500);
    /* 打开时停在顶部：目录高亮与滚动位置对齐 */
    try{ window.scrollTo(0, 0); }catch(e){ /* 忽略 */ }
    setTimeout(refreshTocActive, 60);
  }).catch(function(ex){ toast(ex.message || "文档加载失败", "bad"); });
}
function closeReqDocEditor(){
  docLeaseStop(true);
  cancelMdPreview();
  closeMdImageSizePanel();
  setReqDocHydrating(false);
  closeReqFind();
  disposeReqUniver();
  disposeReqSheet();
  reqDocUpgradedFrom = "";
  hideReqDocUpgradeNote();
  setReqDocCommentsOpen(false);
  if($("reqDocEditPage")) $("reqDocEditPage").hidden = true;
  if($("reqDocListPage")) $("reqDocListPage").hidden = false;
  document.body.classList.remove("reqdoc-editing");
  editingDocId = null;
  reqDocCanComment = false;
  syncRrdDocTitle();
  if(reqDocCommentMention) reqDocCommentMention.reset();
  clearDocCommentFiles("editor");
  reqDirtyReset();
  renderReqDocMode();
  /* 阅读视图里刚编辑过：右侧正文可能是旧的，重新拉一次 */
  if(reqDocReadMode() && splitDocId) loadReqDocSplitDoc(splitDocId);
}
function reqDirtyReset(){
  reqDocDirty = false;
  state.reqDocId = null;
  clearReqDocAutoTimers();
  reqDocAutoBlocked = false;
  reqDocAutoRetryDelay = 0;
  reqDocAutoErrorToasted = false;
  reqDocSessionSaved = false;
  reqDocLastSavedTs = 0;
  reqDocSaveState = "idle";
}
/* 关闭弹窗两种形态：dirty（有未保存修改，三选一）与 draft-clean（已保存但仍是草稿，问是否发布） */
var reqDocCloseMode = "dirty";
var reqDocCloseWait = false;
function openReqDocCloseDialog(mode){
  reqDocCloseMode = mode === "draft-clean" ? "draft-clean" : "dirty";
  var draftClean = reqDocCloseMode === "draft-clean";
  var dlg = $("dlgReqDocClose");
  if(!dlg) return;
  if($("dlgReqDocCloseTitle")) $("dlgReqDocCloseTitle").textContent = draftClean ? "这篇文档仍是草稿" : "有未保存的修改";
  if($("dlgReqDocCloseMsg")) $("dlgReqDocCloseMsg").textContent = draftClean
    ? "项目成员现在看不到它。是留在草稿继续编辑，还是现在发布？"
    : "关闭前要保存这次编辑吗？" + (editingMeta.publishedAt ? "" : "这篇文档仍是草稿。");
  if($("dlgReqDocCloseCancel")) $("dlgReqDocCloseCancel").textContent = draftClean ? "留在草稿" : "取消";
  if($("dlgReqDocCloseDiscard")) $("dlgReqDocCloseDiscard").hidden = draftClean;
  if($("dlgReqDocCloseSaveDraft")) $("dlgReqDocCloseSaveDraft").hidden = draftClean || !!editingMeta.publishedAt;
  if($("dlgReqDocCloseSave")) $("dlgReqDocCloseSave").textContent = (editingMeta.publishedAt && !draftClean) ? "保存并关闭" : "发布并关闭";
  UI.openModal(dlg);
}
function finishCloseReqDoc(){
  closeReqDocCloseDialog(true);
  closeReqDocEditor();
  continueReqDocRoute();
  runReqDocPendingNav();
}
function tryCloseReqDocEditor(nextView){
  /* 直接绑在 click 上时第一个参数是事件对象，只有路由守卫传的字符串才是目标视图 */
  if(typeof nextView === "string") reqDocPendingView = nextView;
  /* 自动保存还在路上：先等它落定再判断，否则弹窗里选「不保存」关掉后，
     已在途的保存仍会把改动写进服务端，用户以为丢掉了其实没丢 */
  if(reqDocSaving && reqDocSavePromise){
    if(reqDocCloseWait) return;
    var waitDocId = editingDocId;
    reqDocCloseWait = true;
    reqDocSavePromise.catch(function(){}).then(function(){
      reqDocCloseWait = false;
      if(editingDocId !== waitDocId) return;
      tryCloseReqDocEditor();
    });
    return;
  }
  if(reqDocDirty){ openReqDocCloseDialog("dirty"); return; }
  /* 干净但仍是草稿：关闭是作者认为「写完了」的时刻，兜底问一次是否发布 */
  if(editingDocId && !editingMeta.publishedAt && !reqDocReadOnly){
    openReqDocCloseDialog("draft-clean");
    return;
  }
  closeReqDocEditor(); continueReqDocRoute(); runReqDocPendingNav();
}
function closeReqDocCloseDialog(keepPending){
  if(!keepPending){ reqDocPendingView = null; reqDocPendingNav = null; }
  var d = $("dlgReqDocClose");
  if(d) UI.closeModal(d);
}
function continueReqDocRoute(){
  var to = reqDocPendingView;
  reqDocPendingView = null;
  if(to) window.dispatchEvent(new CustomEvent("ds:route-go", { detail: { view: to } }));
}
var aiSplitDrafts = [];
/* 确认台实例：编辑页与阅读页共用同一弹窗，重开时先销毁旧实例 */
var aiSplitBoard = null;
/* 候选加载序号：丢弃上一轮迟到的分类/需求/版本响应 */
var aiSplitOptSeq = 0;
/* 连续打开不同项目的拆分弹窗时，丢弃上一轮迟到的处理人候选，避免把 A 项目成员填进 B 项目 */
var aiSplitOwnerSeq = 0;
/* 关联需求/版本候选与处理人同理：按项目加载，迟到结果不能填进新一轮弹窗 */
var aiSplitAssocSeq = 0;
var SPLIT_ITEM_TYPES = ["task", "story", "bug"];
var SPLIT_SEVERITIES = ["blocker", "critical", "major", "minor"];
var aiBusy = false;
/* 本轮草稿的归属文档：编辑页和阅读页共用同一个确认弹窗，创建时以它为准而非当前编辑器 */
var aiSplitCtx = null;
function ensureReqDocSaved(fn){
  if(!reqDocDirty){ fn(); return; }
  saveReqDoc().then(function(doc){ if(doc) fn(); });
}
function aiBtnBusy(btn, busy, label){
  if(!btn) return;
  btn.disabled = busy;
  if(busy){
    if(!btn.dataset.html) btn.dataset.html = btn.innerHTML;
    var ico = btn.querySelector("[data-icon]");
    btn.innerHTML = (ico ? ico.outerHTML : "") + "&nbsp;" + esc(label || "处理中…");
  }else if(btn.dataset.html){
    btn.innerHTML = btn.dataset.html;
    delete btn.dataset.html;
  }
}
function reqDocEditAiSrc(){
  return {
    mode: "edit", docId: editingDocId, title: editingMeta.title, reqId: editingMeta.reqId,
    docType: editingMeta.docType, btn: $("reqDocAiBtn"), readOnly: reqDocReadOnly
  };
}
function runAiSplit(src){
  if(!src) src = reqDocEditAiSrc();
  if(!src.docId || aiBusy) return;
  if(src.readOnly){ toast("你对该项目只有查看权限", "warn"); return; }
  var start = function(){
    aiSplitCtx = src;
    aiBusy = true;
    aiBtnBusy(src.btn, true, "生成中…");
    AIProgress.run({
      title: "AI 拆成工作项",
      desc: "正在读「" + (src.title || "当前文档") + "」，拆成可执行的工作单元…",
      hint: "通常需要 20–60 秒，可以随时取消",
      errorText: aiErrMsg,
      request: function(signal){
        return API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(src.docId) + "/split", {}, signal);
      },
      onSuccess: function(d){
        aiSplitDrafts = d.tasks || [];
        renderAiSplit(d);
        UI.openModal($("dlgAiSplit"));
      }
    }).then(function(){
      aiBusy = false;
      aiBtnBusy(src.btn, false);
    });
  };
  /* 编辑页可能带着未保存的正文，先落库再拆；阅读页读到的就是已保存版本 */
  if(src.mode === "edit") ensureReqDocSaved(start); else start();
}
/* ==================== 目录重排：AI 提议 → 预览 → 应用 / 撤销 ==================== */
var reqDocTocProposal = null;
function reqDocTocKindName(k){
  return k === "merge" ? "合并" : (k === "level" ? "层级" : "移动");
}
function reqDocTocSectionsHTML(list, isAfter){
  var html = "";
  (list || []).forEach(function(s){
    var lvl = Math.max(1, Math.min(4, s.level || 2));
    var moved = isAfter && s.note && s.note.indexOf("移入") >= 0;
    html += '<div class="tocp-it l' + lvl + (moved ? " mv" : "") + '">'
      + '<span class="tt">' + esc(s.title || "（无标题）") + '</span>'
      + (s.note ? '<span class="nt">' + esc(s.note) + '</span>' : "")
      + '</div>';
  });
  return html || '<div class="tocp-empty">—</div>';
}
function renderReqDocToc(d){
  if(!$("dlgReqDocToc")) return;
  var ops = d.ops || [];
  $("dlgReqDocTocOps").innerHTML = ops.map(function(op){
    return '<div class="tocp-op"><span class="k">' + esc(reqDocTocKindName(op.kind)) + '</span>'
      + '<span>' + esc(op.detail || op.title || "") + '</span></div>';
  }).join("") || '<div class="tocp-op"><span>没有需要调整的结构</span></div>';
  if($("dlgReqDocTocOpsN")) $("dlgReqDocTocOpsN").textContent = ops.length ? "（" + ops.length + "）" : "";
  $("dlgReqDocTocBefore").innerHTML = reqDocTocSectionsHTML(d.before, false);
  $("dlgReqDocTocAfter").innerHTML = reqDocTocSectionsHTML(d.after, true);
  $("dlgReqDocTocUsage").textContent = d.usage ? aiUsageText(d.usage) : "";
  $("dlgReqDocTocApply").textContent = "应用移动（" + ops.length + " 块）";
  $("dlgReqDocTocApply").disabled = !ops.length;
  var preview = $("dlgReqDocTocPreview");
  if(!preview) return;
  if(d.format === "markdown"){
    preview.textContent = "预览加载中…";
    loadMarkdownLib().then(function(){
      if(!reqDocTocProposal || reqDocTocProposal !== d) return;
      var html = "";
      try{ html = window.marked.parse(d.content || "", { gfm: true, breaks: false }); }catch(e){ html = ""; }
      preview.innerHTML = window.DOMPurify ? window.DOMPurify.sanitize(html, REQ_DOC_SANITIZE_CFG) : "";
    }).catch(function(){ preview.textContent = d.content || ""; });
  }else{
    preview.innerHTML = window.DOMPurify ? window.DOMPurify.sanitize(d.content || "", REQ_DOC_SANITIZE_CFG) : "";
  }
}
function openReqDocToc(){
  if(aiBusy) return;
  if(!editingDocId){ toast("先打开一份文档", "warn"); return; }
  if(reqDocReadOnly){ toast("你对该文档没有编辑权限", "warn"); return; }
  if(isUniverDoc() || isSheetDoc()){ toast("在线文档与表格暂不支持目录重排", "warn"); return; }
  var src = reqDocEditAiSrc();
  var start = function(){
    aiBusy = true;
    aiBtnBusy($("reqDocAiBtn"), true, "整理中…");
    AIProgress.run({
      title: "AI 整理目录",
      desc: "正在读「" + (src.title || "当前文档") + "」的标题树，提出整块移动建议…",
      hint: "通常需要 10–30 秒；确认前不会写入正文",
      errorText: aiErrMsg,
      request: function(signal){
        return API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(src.docId) + "/toc", {}, signal);
      },
      onSuccess: function(d){
        if(!d || !(d.ops || []).length){
          toast("目录结构已经比较清楚，没有需要调整的地方", "fs");
          return;
        }
        if(editingDocId !== src.docId) return;
        reqDocTocProposal = d;
        renderReqDocToc(d);
        UI.openModal($("dlgReqDocToc"));
      }
    }).then(function(){
      aiBusy = false;
      aiBtnBusy($("reqDocAiBtn"), false);
    });
  };
  /* 正文有未保存修改：先落库，提议与保存历史都基于同一版 */
  ensureReqDocSaved(start);
}
function setReqDocTocContent(content){
  if(isMarkdownDoc()){
    var canvas = $("reqDocMdCanvas");
    if(!canvas) return false;
    canvas.value = content || "";
    renderMarkdownPreview();
    updateReqDocCount();
  }else{
    if(!reqEditor) return false;
    setReqEditorContents(content || "");
  }
  rebuildToc();
  markReqDocDirty();
  return true;
}
function applyReqDocToc(){
  var d = reqDocTocProposal;
  if(!d || !d.content) return;
  var docId = editingDocId;
  var baseline = currentReqDocContent();
  if(!setReqDocTocContent(d.content)){ toast("正文编辑器还没准备好，请稍后再试", "warn"); return; }
  reqDocTocProposal = null;
  UI.closeModal($("dlgReqDocToc"));
  saveReqDoc({ silent: true }).then(function(doc){
    if(!doc){ toast("目录已应用，但自动保存失败，请手动保存", "warn"); return; }
    if(editingDocId !== docId) return;
    UI.toastAction("目录已重排并保存", "撤销", function(){
      if(editingDocId !== docId){ toast("已切换文档，没有撤销", "warn"); return; }
      if(!setReqDocTocContent(baseline)) return;
      saveReqDoc({ silent: true }).then(function(saved){
        toast(saved ? "已撤销目录重排" : "已恢复正文，但保存失败，请手动保存", saved ? "fs" : "warn");
      });
    }, "fs", 10000);
  });
}
/* 用例归属文档所在项目：生成只读正文，创建时才校验项目写权限 */
function runAiCaseGen(src){
  if(!src) src = reqDocEditAiSrc();
  if(!src.docId || aiBusy) return;
  if(src.readOnly){ toast("你对该项目只有查看权限", "warn"); return; }
  if(!src.reqId){ toast("空间级文档不归属项目，无法创建测试用例", "warn"); return; }
  var start = function(){
    generateFromDoc({
      docId: src.docId,
      reqId: src.reqId,
      docTitle: src.title,
      docLabel: docTypeName(src.docType),
      reqName: reqNameById(src.reqId)
    });
  };
  if(src.mode === "edit") ensureReqDocSaved(start); else start();
}
function renderAiSplit(d){
  var ctx = aiSplitCtx || {};
  var proj = ctx.reqId ? reqNameById(ctx.reqId) : "";
  var hasDep = aiSplitDrafts.some(function(t){ return t.dependsOnIndex >= 0; });
  var msg = "「" + (d.reqDocTitle || ctx.title || "") + "」正文 " + (d.docChars || 0)
    + " 字，AI 拆出 " + aiSplitDrafts.length + " 条。勾选的会创建到"
    + (proj ? "「" + proj + "」" : "本项目") + "的待处理列并关联本文档，"
    + "标题、描述、类型、优先级、处理人、工时、日期、分类、版本"
    + (ctx.reqId ? "、关联需求" : "") + "和测试负责人都能直接改；没勾的不会创建"
    + (ctx.reqId ? "（关联需求只能选本项目）" : "") + (hasDep ? "；有依赖的两条都勾选时会自动连上依赖" : "") + "。";
  if(d.summary) msg += " " + d.summary;
  $("dlgAiSplitMsg").textContent = msg;
  $("aiSplitUsage").textContent = aiUsageText(d.usage);

  /* 处理人默认是自己，沿用旧口径；草稿里已指定则保留 */
  var seedOpts = defaultDraftOwnerOptions();
  var me = seedOpts.length ? seedOpts[0] : null;
  var drafts = aiSplitDrafts.map(function(t){
    if(t.ownerUserId || t.owner || !me) return t;
    var copy = {};
    for(var k in t){ if(Object.prototype.hasOwnProperty.call(t, k)) copy[k] = t[k]; }
    copy.ownerUserId = me.id;
    copy.owner = me.name;
    return copy;
  });
  if(aiSplitBoard){ aiSplitBoard.destroy(); aiSplitBoard = null; }
  aiSplitBoard = mountDraftBoard({
    kind: "task",
    root: $("aiSplitList"),
    drafts: drafts,
    context: {
      sourceTitle: d.reqDocTitle || ctx.title || "",
      sourceLabel: "文档正文",
      showDemand: !!ctx.reqId
    },
    options: {
      owners: seedOpts,
      testOwners: seedOpts,
      categories: splitCatOptions(ctx.reqId),
      versions: [],
      demands: []
    },
    onSelectionChange: syncAiSplitFoot
  });
  syncAiSplitFoot(aiSplitBoard ? aiSplitBoard.selectedCount() : 0);
  loadAiSplitOptions(ctx.reqId);
}
/* 分类候选按文档归属项目过滤；空间级文档没有项目，只留「不分类」 */
function splitCatOptions(reqId){
  return (rt.categoriesCache || []).filter(function(c){ return c.projectId === reqId; })
    .map(function(c){ return { id: c.id, name: c.name }; });
}
/* 处理人、分类、关联需求和版本候选晚到也没关系：到了就补进确认台，已改的值保留 */
function loadAiSplitOptions(reqId){
  var seq = ++aiSplitOptSeq;
  loadDraftOwnerOptions(reqId).then(function(opts){
    if(seq !== aiSplitOptSeq || !opts || !opts.length || !aiSplitBoard) return;
    aiSplitBoard.setOptions({ owners: opts, testOwners: opts });
  }).catch(function(){ /* 候选失败不挡创建 */ });
  if(!rt.categoriesCache || !rt.categoriesCache.length){
    /* 文档页不常驻分类缓存：直接取一次，失败就只留「不分类」 */
    API.get("/api/categories").then(function(list){
      rt.categoriesCache = list || [];
      if(seq !== aiSplitOptSeq || !aiSplitBoard) return;
      aiSplitBoard.setOptions({ categories: splitCatOptions(reqId) });
    }).catch(function(){ /* 同上 */ });
  }
  if(!reqId) return;
  loadSplitAssocOptions(reqId).then(function(opts){
    if(seq !== aiSplitOptSeq || !aiSplitBoard || !opts) return;
    aiSplitBoard.setOptions({
      demands: (opts.demands || []).map(function(o){ return { id: o.value, name: o.label }; }),
      versions: (opts.versions || []).map(function(o){ return { id: o.value, name: o.label }; })
    });
  }).catch(function(){ /* 关联候选失败不挡创建 */ });
}
/* 底部按钮跟随勾选数：0 条时禁用，避免提交空草稿 */
function syncAiSplitFoot(n){
  var btn = $("dlgAiSplitOk");
  if(!btn) return;
  var count = Number(n) || 0;
  btn.disabled = count === 0;
  btn.textContent = count ? "新建选中 " + count + " 个工作项" : "新建选中工作项";
}
/* 关闭确认台：连同草稿监听一起销毁，下次打开重新挂载 */
function closeAiSplit(){
  UI.closeModal($("dlgAiSplit"));
  if(aiSplitBoard){ aiSplitBoard.destroy(); aiSplitBoard = null; }
}
function splitTypeOptionsHTML(value){
  var cur = SPLIT_ITEM_TYPES.indexOf(value) >= 0 ? value : "task";
  return SPLIT_ITEM_TYPES.map(function(v){
    return '<option value="' + v + '"' + (v === cur ? " selected" : "") + '>' + esc(typeName(v)) + '</option>';
  }).join("");
}
/* 严重度只在类型为「缺陷」时显示，默认一般；其它类型不随创建提交 */
function splitSeverityOptionsHTML(value){
  var cur = SPLIT_SEVERITIES.indexOf(value) >= 0 ? value : "major";
  return SPLIT_SEVERITIES.map(function(v){
    return '<option value="' + v + '"' + (v === cur ? " selected" : "") + '>' + esc(SEVERITY_LABELS[v] || v) + '</option>';
  }).join("");
}
function splitAssocHeadHTML(label){
  return '<option value="">' + label + '</option>';
}
/* 关联需求/版本候选按文档所属项目加载；空间级文档没有项目，只留「不关联」 */
function loadSplitAssocOptions(reqId){
  if(!reqId) return Promise.resolve({ demands: [], versions: [] });
  return Promise.all([
    API.getAllPages("/api/demands", { reqId: reqId }).catch(function(){ return []; }),
    API.get("/api/versions", { reqId: reqId, includeCovering: 1 }).catch(function(){ return []; })
  ]).then(function(res){
    var demands = (res[0] || []).filter(function(d){
      /* 已关闭/已完成的需求不能再新建关联工作项（与服务端校验一致） */
      return ["closed", "done", "rej", "canceled"].indexOf(d.status) < 0;
    }).map(function(d){
      var label = d.title || "";
      if(d.demandNo) label += " · " + demandNoText(d.demandNo);
      /* 计划状态的需求带目标版本；工作项不选版本时后端会跟随它 */
      return { value: d.id, label: label, versionId: d.status === "plan" ? (d.versionId || "") : "" };
    });
    var versions = (res[1] || []).filter(function(v){ return !v.releasedAt && ["released", "closed", "canceled"].indexOf(v.status) < 0; })
      .map(function(v){ return { value: v.id, label: v.name }; });
    return { demands: demands, versions: versions };
  }).catch(function(){ return { demands: [], versions: [] }; });
}
function fillSplitAssocSelects(root, opts){
  if(!root) return;
  fillDemands(root.querySelectorAll("[data-demand]"), opts.demands);
  fillOne(root.querySelectorAll("[data-version]"), "不加入版本", opts.versions);
  function fillDemands(list, items){
    Array.prototype.slice.call(list).forEach(function(sel){
      var keep = sel.value;
      sel.innerHTML = splitAssocHeadHTML("不关联需求") + items.map(function(o){
        return '<option value="' + esc(o.value) + '" data-target-version="' + esc(o.versionId || "") + '">'
          + esc(o.label) + '</option>';
      }).join("");
      if(keep) sel.value = keep;
    });
  }
  function fillOne(list, head, items){
    Array.prototype.slice.call(list).forEach(function(sel){
      /* 候选回来前用户可能已经改过，保留当前选择 */
      var keep = sel.value;
      sel.innerHTML = splitAssocHeadHTML(head) + items.map(function(o){
        return '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>';
      }).join("");
      if(keep) sel.value = keep;
    });
  }
}
/* 选中的需求若带目标版本且工作项没选版本，就说明「不选=跟随需求版本」，避免和后端实际行为不一致 */
function syncSplitDemandHint(row){
  if(!row) return;
  var dem = row.querySelector("[data-demand]");
  var ver = row.querySelector("[data-version]");
  if(!dem || !ver || !ver.options.length) return;
  var opt = dem.options[dem.selectedIndex];
  var target = opt ? (opt.getAttribute("data-target-version") || "") : "";
  var head = ver.options[0];
  var label = "不加入版本";
  if(target && !ver.value){
    var match = Array.prototype.filter.call(ver.options, function(o){ return o.value === target; })[0];
    label = match ? "跟随需求版本（" + match.textContent + "）" : "跟随需求版本";
  }
  head.textContent = label;
}
function applyAiSplit(){
  var ctx = aiSplitCtx;
  if(!ctx || !ctx.docId){ toast("请先重新发起一次 AI 拆分", "warn"); return; }
  if(!aiSplitBoard){ toast("确认台还没准备好，请重新发起一次 AI 拆分", "warn"); return; }
  var picked = [];
  aiSplitBoard.getSelected().forEach(function(it){
    var title = String(it.title || "").trim();
    if(!title) return;
    picked.push({
      title: title,
      description: it.description || "",
      priority: it.priority || "P2",
      itemType: it.itemType || "task",
      severity: it.itemType === "bug" ? (it.severity || "major") : null,
      demandId: ctx.reqId && it.demandId ? it.demandId : null,
      versionId: it.versionId || null,
      owner: it.owner || null,
      ownerUserId: it.ownerUserId || null,
      estimateDays: it.estimateDays === "" || it.estimateDays == null ? null : Number(it.estimateDays),
      startDate: it.startDate || null,
      dueDate: it.dueDate || null,
      categoryId: it.categoryId || null,
      testOwner: it.testOwner || null,
      testOwnerUserId: it.testOwnerUserId || null,
      dependsOnIndex: it.dependsOnIndex == null ? -1 : it.dependsOnIndex,
      draftIndex: it.index
    });
  });
  if(!picked.length){ toast("至少选一条要创建的工作项", "warn"); return; }

  var btn = $("dlgAiSplitOk");
  btn.disabled = true;
  API.post("/api/ai/reqdoc/" + encodeURIComponent(ctx.docId) + "/tasks", { tasks: picked }).then(function(r){
    btn.disabled = false;
    UI.closeModal($("dlgAiSplit"));
    if(aiSplitBoard){ aiSplitBoard.destroy(); aiSplitBoard = null; }
    var msg = "已创建 " + r.created + " 个工作项";
    if(r.linked) msg += "，连上 " + r.linked + " 条依赖";
    if(r.skipped) msg += "，跳过 " + r.skipped + " 个本项目已有的同名项";
    msg += aiApplyFailText(r.failed, "个");
    toast(msg, r.failed && r.failed.length ? "warn" : "fs");
    /* 任务数变了：列表页的「任务/完成」计数要跟着动 */
    loadReqDocs(true).then(function(){
      if(ctx.mode !== "read") return;
      /* 阅读页正文不重渲染（会丢阅读位置），只就地补计数 */
      if(rrdDocDetail && rrdDocDetail.id === ctx.docId){
        rrdDocDetail.taskCount = (rrdDocDetail.taskCount || 0) + r.created;
        var meta = $("rrdMeta");
        if(meta) meta.innerHTML = rrdMetaParts(rrdDocDetail).join(" · ");
        if(r.created && rrdRelBoxLoaded(ctx.docId)) loadReqDocTasks(ctx.docId, { list: $("rrdRelTasks"), count: $("rrdRelTaskCount"), reader: true });
      }
      renderReqDocSplit();
    });
  }).catch(function(ex){
    btn.disabled = false;
    syncAiSplitFoot(aiSplitBoard ? aiSplitBoard.selectedCount() : 0);
    toast(aiErrMsg(ex && ex.message), "bad");
  });
}
function runAiAudit(src){
  if(!src) src = reqDocEditAiSrc();
  if(!src.docId || aiBusy) return;
  if(src.readOnly){ toast("你对该项目只有查看权限", "warn"); return; }
  var start = function(){
    aiBusy = true;
    aiBtnBusy(src.btn, true, "检查中…");
    AIProgress.run({
      title: "AI 检查完成度",
      desc: "正在对照「" + (src.title || "当前文档") + "」和关联工作项，找出还没覆盖的功能点…",
      hint: "文档越长耗时越久，可以随时取消",
      errorText: aiErrMsg,
      request: function(signal){
        return API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(src.docId) + "/audit", {}, signal);
      },
      onSuccess: function(d){
        renderAiAudit(d);
        UI.openModal($("dlgAiAudit"));
      }
    }).then(function(){
      aiBusy = false;
      aiBtnBusy(src.btn, false);
    });
  };
  if(src.mode === "edit") ensureReqDocSaved(start); else start();
}
function renderAiAudit(d){
  var V = { done: "已完成", mostly: "基本完成", partial: "做了一部分", not_started: "基本没开始" };
  /* 配色跟结论文字走同一套档位：done→绿 / mostly·partial→橙 / not_started→红 */
  var cls = d.verdict === "done" ? "good" : (d.verdict === "not_started" ? "bad" : "warn");
  var color = cls === "good" ? "var(--success)" : (cls === "warn" ? "var(--warning)" : "var(--danger)");

  $("dlgAiAuditTitle").textContent = "完成度检查 · " + (d.reqDocTitle || "");
  $("dlgAiAuditSummary").textContent = d.summary || "—";

  $("aiAuditScore").className = "ai-score " + cls;
  $("aiAuditScore").innerHTML =
    '<div class="big">' + d.coverage + '<small>%</small></div>' +
    '<div class="sc-main">' +
      '<div class="bar"><i style="width:' + Math.max(2, d.coverage) + '%;--c:' + color + '"></i></div>' +
      '<div class="sc-lbl">' + esc(V[d.verdict] || d.verdict) + ' · 共拆出 ' + d.totalPoints + ' 个功能点，按状态加权计算</div>' +
      '<div class="sc-cnt">已完成 ' + d.donePoints + ' · 进行中 ' + d.doingPoints
        + ' · 未开始 ' + d.todoPoints + ' · <b>缺工作项 ' + d.missingPoints + '</b></div>' +
    '</div>';

  var S = { done: "已完成", doing: "进行中", todo: "未开始", missing: "缺工作项" };
  /* 缺工作项的排最前面：那才是用户真正要动手的地方 */
  var order = { missing: 0, todo: 1, doing: 2, done: 3 };
  var pts = (d.points || []).slice().sort(function(a, b){
    return (order[a.status] == null ? 9 : order[a.status]) - (order[b.status] == null ? 9 : order[b.status]);
  });
  $("aiAuditList").innerHTML = pts.map(function(p){
    /* 状态同时进 class 与文案：只接受四个已知值，避免异常值破坏属性 */
    var st = S[p.status] ? p.status : "missing";
    return '<div class="ai-item' + (st === "missing" ? " miss" : "") + '">' +
      '<div class="ai-main">' +
        '<div class="ai-meta">' +
          '<span class="ai-tag ' + st + '">' + (S[st] || st) + '</span>' +
          (p.taskTitle ? '<span>对应工作项：' + esc(p.taskTitle) + '</span>' : '') +
        '</div>' +
        '<div style="font-size:13px;font-weight:600;color:var(--text);line-height:19px">' + esc(p.point) + '</div>' +
        (p.note ? '<div class="ai-reason">' + esc(p.note) + '</div>' : '') +
      '</div>' +
    '</div>';
  }).join("");

  var extra = d.nextStep ? "建议下一步：" + d.nextStep + "　·　" : "";
  $("aiAuditUsage").textContent = extra + aiUsageText(d.usage);
}
/* ---------- AI 选区处理：改写 / 缩写 / 解释 / 提为工作项 ----------
   只产出建议：点「替换」才写回编辑器，随后走正常保存 —— 保存时服务端自动留历史版本。
   选区由当前编辑器真实内容截取（富文本取 Range，Markdown 取 textarea 下标），
   服务端不再解析整篇文档，避免「选的是这段、模型看到的是那段」。 */

/* 与后端一致：选区最多 2000 字，超出给出提示而不是悄悄不弹 */
var RDA_MAX = 2000;
/* 划词 AI 与斜杠 AI 共用的动作表：label/desc 只影响入口展示，请求仍是同一端点 */
var RDA_AI_ACTIONS = [
  { id: "rewrite", label: "改写", desc: "更清楚" },
  { id: "shorten", label: "缩写", desc: "压到一半" },
  { id: "expand", label: "扩写", desc: "补全细节" },
  { id: "polish", label: "润色", desc: "只改表达" },
  { id: "continue", label: "续写", desc: "接着往下写" },
  { id: "acceptance", label: "补验收", desc: "可核对条件" },
  { id: "explain", label: "解释", desc: "这段在说什么" },
  { id: "summarize", label: "总结", desc: "提炼要点" },
  { id: "translate", label: "翻译", desc: "中英互译" },
  { id: "proofread", label: "校对", desc: "错别字与病句" }
];
var rdaBubble = null;
var rdaCard = null;
var rdaSel = null;
/* 发起请求时冻结的选区：卡片里的「原句」和「替换」都以它为准，
   避免卡片开着时又选了别处，替换落到新选区上 */
var rdaTarget = null;
var rdaResult = null;
var rdaBusy = false;
var rdaCtl = null;
var rdaAction = null;
/* 一句话要求（≤200 字）：随请求发给后端，作用于改写 / 缩写 / 扩写 */
var rdaInstruction = "";
/* 卡片是否处于「先写要求再生成」的初始态（还没有结果） */
var rdaCustom = false;
/* 请求序号：取消或重新发起后，旧请求晚到的结果直接丢弃 */
var rdaSeq = 0;
var rdaAnchor = { x: 0, y: 0 };

function rdaEnsureNodes(){
  if(rdaBubble) return;
  rdaBubble = document.createElement("div");
  rdaBubble.className = "rda-bubble";
  rdaBubble.hidden = true;
  rdaBubble.setAttribute("role", "toolbar");
  rdaBubble.setAttribute("aria-label", "AI 处理选中文字");
  rdaBubble.innerHTML = '<span class="rda-badge">' + icon("ai") + ' AI</span>'
    + '<button type="button" data-rda-act="rewrite">改写</button>'
    + '<button type="button" data-rda-act="shorten">缩写</button>'
    + '<button type="button" data-rda-act="expand">扩写</button>'
    + '<button type="button" data-rda-act="continue">续写</button>'
    + '<button type="button" data-rda-act="polish">润色</button>'
    + '<button type="button" data-rda-act="acceptance">验收</button>'
    + '<button type="button" data-rda-act="explain">解释</button>'
    + '<button type="button" data-rda-act="summarize">总结</button>'
    + '<button type="button" data-rda-act="translate">翻译</button>'
    + '<button type="button" data-rda-act="proofread">校对</button>'
    + '<button type="button" data-rda-act="custom">提要求</button>'
    + '<span class="rda-sep" aria-hidden="true"></span>'
    + '<button type="button" data-rda-act="to_task">提为工作项</button>';
  rdaBubble.addEventListener("mousedown", function(e){ e.preventDefault(); });
  rdaBubble.addEventListener("click", function(e){
    var btn = e.target.closest("[data-rda-act]");
    if(btn) rdaRun(btn.getAttribute("data-rda-act"));
  });

  rdaCard = document.createElement("div");
  rdaCard.className = "rda-card";
  rdaCard.hidden = true;
  rdaCard.setAttribute("role", "dialog");
  rdaCard.setAttribute("aria-label", "AI 建议");
  rdaCard.addEventListener("click", function(e){
    var btn = e.target.closest("[data-rda]");
    if(!btn) return;
    var act = btn.getAttribute("data-rda");
    /* 请求还在跑时关卡片要真的取消，否则结果回来会把卡片再弹出来 */
    if(act === "close"){ if(rdaBusy) rdaCancel(); else rdaHideCard(); return; }
    if(act === "cancel"){ rdaCancel(); return; }
    if(act === "retry"){ if(rdaAction) rdaRun(rdaAction, true); return; }
    if(act === "gen"){ rdaGenerateCustom(); return; }
    if(act === "copy"){ rdaCopy(); return; }
    if(act === "replace"){ rdaReplace(); return; }
    if(act === "insert"){ rdaInsert(); return; }
    if(act === "expand"){ rdaCard.classList.toggle("is-wide"); rdaPlaceCard(); }
  });
  /* 要求输入框里按 Enter 直接生成 / 重新生成，不必去点按钮 */
  rdaCard.addEventListener("keydown", function(e){
    /* 就地编辑里 Esc 还会触发「放弃修改」确认：卡片开着时只关卡片 */
    if(e.key === "Escape"){
      e.preventDefault();
      e.stopPropagation();
      if(rdaBusy) rdaCancel(); else rdaHideCard();
      return;
    }
    if(e.key !== "Enter" || !e.target || !e.target.classList || !e.target.classList.contains("rda-inst")) return;
    e.preventDefault();
    if(rdaBusy) return;
    if(rdaCustom && !rdaResult) rdaGenerateCustom();
    else if(rdaAction) rdaRun(rdaAction, true);
  });
  document.body.appendChild(rdaBubble);
  document.body.appendChild(rdaCard);
}

function rdaSelectionText(text){
  var t = String(text || "").replace(/\u200b/g, "").trim();
  return t;
}

/* SunEditor 有两种渲染模式：同文档 contenteditable div，或 iframe 内的 body。
   取正文根节点与它所属的 window/document，选区与坐标都按实际模式算。 */
function rdaEditorRoot(){
  if(!reqEditor || !reqEditor.core || !reqEditor.core.context) return null;
  var el = reqEditor.core.context.element;
  if(el.wysiwyg && el.wysiwyg.ownerDocument === document){
    return { node: el.wysiwyg, doc: document, win: window, frame: null };
  }
  var frame = el.wysiwygFrame;
  if(frame && frame.tagName === "IFRAME" && frame.contentDocument){
    return { node: frame.contentDocument.body, doc: frame.contentDocument, win: frame.contentWindow, frame: frame };
  }
  return null;
}

/* 富文本：选区、前后文与小节都从编辑器 DOM 现场取；Range 留到点「替换」时复用 */
function rdaCaptureRich(root){
  if(reqDocReadOnly || !editingDocId || rdaBusy){ rdaHideBubble(); return; }
  var sel = root.win.getSelection();
  if(!sel || !sel.rangeCount || sel.isCollapsed){ rdaHideBubble(); return; }
  var range = sel.getRangeAt(0);
  /* 同文档模式下监听挂在 document 上：只处理正文里的选区 */
  if(!root.node.contains(range.startContainer) || !root.node.contains(range.endContainer)){
    rdaHideBubble();
    return;
  }
  var text = rdaSelectionText(sel.toString());
  if(text.length < 4){ rdaHideBubble(); return; }
  if(text.length > RDA_MAX){ rdaHideBubble(); toast("选区最多 " + RDA_MAX + " 字，请分段处理", "warn"); return; }
  var body = root.node;
  var before = "", after = "";
  try{
    var pre = root.doc.createRange();
    pre.selectNodeContents(body);
    pre.setEnd(range.startContainer, range.startOffset);
    before = pre.toString().slice(-400);
    var post = root.doc.createRange();
    post.selectNodeContents(body);
    post.setStart(range.endContainer, range.endOffset);
    after = post.toString().slice(0, 400);
  }catch(e){ /* 选区跨界失败时上下文留空，不影响改写本身 */ }
  var rect = range.getBoundingClientRect();
  var base = root.frame ? root.frame.getBoundingClientRect() : { left: 0, top: 0 };
  rdaSel = {
    kind: "html", text: text, before: before, after: after,
    section: rdaSectionAt(body, range.startContainer), range: range
  };
  rdaInstruction = "";
  rdaAnchor = { x: base.left + rect.left + rect.width / 2, y: base.top + rect.top };
  rdaShowBubble();
}

function rdaSectionAt(body, node){
  var hs = body.querySelectorAll("h1,h2,h3,h4,h5,h6");
  var label = "";
  for(var i = 0; i < hs.length; i++){
    var pos = hs[i].compareDocumentPosition(node);
    if(pos & 4){ label = (hs[i].textContent || "").trim(); }
    else break;
  }
  return label.slice(0, 120);
}

/* Markdown：textarea 没有可视化选区矩形，气泡挂在鼠标位置 */
function rdaCaptureMd(ta, x, y){
  if(reqDocReadOnly || !editingDocId || rdaBusy){ rdaHideBubble(); return; }
  var start = ta.selectionStart, end = ta.selectionEnd;
  if(start == null || end == null || start === end){ rdaHideBubble(); return; }
  var text = rdaSelectionText(ta.value.slice(start, end));
  if(text.length < 4){ rdaHideBubble(); return; }
  if(text.length > RDA_MAX){ rdaHideBubble(); toast("选区最多 " + RDA_MAX + " 字，请分段处理", "warn"); return; }
  var caretLine = ta.value.slice(0, start).split("\n");
  var section = "";
  for(var i = caretLine.length - 1; i >= 0; i--){
    var m = /^(#{1,6})\s+(.+)$/.exec(caretLine[i]);
    if(m){ section = m[2].trim(); break; }
  }
  rdaSel = {
    kind: "md", text: text, before: ta.value.slice(Math.max(0, start - 400), start),
    after: ta.value.slice(end, end + 400), section: section.slice(0, 120),
    start: start, end: end
  };
  rdaInstruction = "";
  rdaAnchor = { x: x || 240, y: y || 200 };
  rdaShowBubble();
}

function rdaBindEditorSelection(){
  if(!reqEditor || !reqEditor.core) return;
  /* 编辑器刚创建时正文容器可能还没挂上：最多重试 10 次（约 2 秒），之后放弃。
     用闭包计数，避免把「已放弃」状态留给下一次创建。 */
  var attempt = function(left){
    var root = rdaEditorRoot();
    if(!root || !root.node){
      if(left > 0) setTimeout(function(){ attempt(left - 1); }, 200);
      return;
    }
    if(root.node.dataset.rdaBound) return;
    root.node.dataset.rdaBound = "1";
    var onUp = function(){ setTimeout(function(){ rdaCaptureRich(root); }, 0); };
    root.doc.addEventListener("mouseup", onUp);
    root.doc.addEventListener("keyup", function(e){ if(e.shiftKey) onUp(); });
    root.doc.addEventListener("scroll", rdaHideBubble, true);
    /* 点进代码块：显示语言标签；点别处收起 */
    root.doc.addEventListener("click", function(e){
      var pre = e.target && e.target.closest ? e.target.closest("pre") : null;
      if(pre && root.node.contains(pre)){
        showReqCodeChip(root, pre);
      }else{
        hideReqCodeChip();
      }
    });
    root.doc.addEventListener("scroll", hideReqCodeChip, true);
    /* 语言菜单点外部/按 Esc 收起 */
    document.addEventListener("mousedown", function(e){
      if(reqCodeMenuEl && !reqCodeMenuEl.contains(e.target)) closeReqCodeMenu();
    });
    document.addEventListener("keydown", function(e){
      if(e.key === "Escape" && reqCodeMenuEl) closeReqCodeMenu();
    });
  };
  attempt(10);
}

/* Ctrl/⌘+B 加粗、Ctrl/⌘+I 斜体：选中文字包裹记号；无选区时插入一对并把光标放进中间。
   setRangeText 走原生撤销栈；手动 dispatch input 触发脏标记与预览刷新 */
function rdaMdWrapMark(ta, mark){
  var s = ta.selectionStart, e = ta.selectionEnd;
  var sel = ta.value.slice(s, e);
  ta.setRangeText(mark + sel + mark, s, e, "end");
  ta.setSelectionRange(s + mark.length, s + mark.length + (sel ? sel.length : 0));
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
function rdaBindMdSelection(){
  var ta = $("reqDocMdCanvas");
  if(!ta || ta.dataset.rdaBound) return;
  ta.dataset.rdaBound = "1";
  ta.addEventListener("keydown", function(e){
    if(!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    var mark = e.key === "b" || e.key === "B" ? "**" : (e.key === "i" || e.key === "I" ? "*" : "");
    if(!mark) return;
    e.preventDefault();
    rdaMdWrapMark(ta, mark);
  });
  ta.addEventListener("mouseup", function(e){
    setTimeout(function(){ rdaCaptureMd(ta, e.clientX, e.clientY); }, 0);
  });
  ta.addEventListener("keyup", function(e){
    if(!e.shiftKey && e.key !== "Shift"){ rdaHideBubble(); return; }
    var r = ta.getBoundingClientRect();
    setTimeout(function(){ rdaCaptureMd(ta, r.left + r.width / 2, r.top + 28); }, 0);
  });
}

function rdaShowBubble(){
  rdaEnsureNodes();
  rdaBubble.hidden = false;
  var w = rdaBubble.offsetWidth, h = rdaBubble.offsetHeight;
  var x = Math.max(8, Math.min(window.innerWidth - w - 8, rdaAnchor.x - w / 2));
  var y = rdaAnchor.y - h - 8;
  if(y < 8) y = Math.min(window.innerHeight - h - 8, rdaAnchor.y + 22);
  rdaBubble.style.left = Math.round(x) + "px";
  rdaBubble.style.top = Math.round(y) + "px";
}

function rdaHideBubble(){
  if(rdaBubble) rdaBubble.hidden = true;
}

function rdaHideCard(){
  if(rdaCard) rdaCard.hidden = true;
  rdaResult = null;
  rdaAction = null;
  rdaTarget = null;
  rdaCustom = false;
  rdaInstruction = "";
}

function rdaPlaceCard(){
  if(!rdaCard || rdaCard.hidden) return;
  var w = rdaCard.offsetWidth, h = rdaCard.offsetHeight;
  var x = Math.max(8, Math.min(window.innerWidth - w - 8, rdaAnchor.x - w / 2));
  var y = rdaAnchor.y + 12;
  if(y + h > window.innerHeight - 8){
    y = rdaAnchor.y - h - 12;
    if(y < 8) y = Math.max(8, window.innerHeight - h - 8);
  }
  rdaCard.style.left = Math.round(x) + "px";
  rdaCard.style.top = Math.round(y) + "px";
}

function rdaDelta(d){
  var before = d.beforeChars || 0, after = d.afterChars || 0;
  if(!before) return "";
  var pct = Math.round((before - after) / before * 100);
  return before + " 字 → " + after + " 字" + (pct === 0 ? "" : (pct > 0 ? "（少 " + pct + "%）" : "（多 " + (-pct) + "%）"));
}

function rdaInstructionRow(){
  return '<div class="rda-block"><div class="rda-lbl">补充要求（选填，按 Enter 重新生成）</div>'
    + '<input class="rda-inst" type="text" maxlength="200" placeholder="例如：面向非技术读者、更简洁、语气更正式"></div>';
}

function rdaOpenCard(action, d, err){
  rdaEnsureNodes();
  rdaCard.hidden = false;
  rdaCustom = false;
  var title = action === "rewrite" ? (rdaInstruction ? "按要求改写建议" : "改写建议")
    : action === "shorten" ? "缩写建议"
    : action === "expand" ? "扩写建议"
    : action === "continue" ? "续写建议"
    : action === "polish" ? "润色建议"
    : action === "acceptance" ? "验收标准建议"
    : action === "summarize" ? "要点总结"
    : action === "translate" ? "翻译建议"
    : action === "proofread" ? "校对建议" : "这段在说什么";
  var head = '<div class="rda-head"><span class="rda-title">' + esc(title) + '</span>'
    + '<span class="rda-usage">' + (d && d.usage ? esc(aiUsageText(d.usage)) : "") + '</span>'
    + '<button class="rda-x" type="button" data-rda="close" aria-label="关闭">×</button></div>';

  if(err){
    rdaCard.innerHTML = head + '<div class="rda-body"><div class="rda-err">' + esc(err) + '</div></div>'
      + '<div class="rda-foot"><button type="button" class="btn sm" data-rda="retry">重试</button>'
      + '<button type="button" class="btn sm primary" data-rda="close">关闭</button></div>';
    rdaPlaceCard();
    return;
  }
  if(!d){
    var busyText = action === "explain" ? "正在读这段文字…"
      : action === "summarize" ? "正在提炼要点…"
      : action === "expand" ? "正在扩写这段文字…"
      : action === "continue" ? "正在顺着这段往下写…"
      : action === "polish" ? "正在润色这段文字…"
      : action === "acceptance" ? "正在补写验收标准…"
      : action === "translate" ? "正在翻译这段文字…"
      : action === "proofread" ? "正在校对这段文字…" : "正在生成建议…";
    rdaCard.innerHTML = head + '<div class="rda-body"><div class="rda-loading">'
      + '<span class="rda-dots" aria-hidden="true"><i></i><i></i><i></i></span>'
      + busyText + '</div></div>'
      + '<div class="rda-foot"><span class="rda-hint">通常需要 5–30 秒</span>'
      + '<button type="button" class="btn sm" data-rda="cancel">取消</button></div>';
    rdaPlaceCard();
    return;
  }

  var orig = '<div class="rda-block"><div class="rda-lbl">原句</div>'
    + '<div class="rda-orig">' + esc(rdaTarget ? rdaTarget.text : "") + '</div></div>';
  var body;
  if(action === "explain"){
    var notes = (d.notes || []).map(function(n){ return '<li>' + esc(n) + '</li>'; }).join("");
    body = orig + '<div class="rda-block"><div class="rda-lbl">解释</div>'
      + '<div class="rda-sug">' + esc(d.text || "") + '</div></div>'
      + (notes ? '<ul class="rda-notes">' + notes + '</ul>' : "");
  }else if(action === "summarize"){
    /* 总结是另一种读法：产出的要点不回写正文，只可复制或据要求重新生成 */
    body = orig + '<div class="rda-block"><div class="rda-lbl">要点</div>'
      + '<div class="rda-sug">' + esc(d.text || "") + '</div></div>'
      + rdaInstructionRow();
  }else{
    body = orig + '<div class="rda-block"><div class="rda-lbl">建议</div>'
      + '<div class="rda-sug">' + esc(d.text || "") + '</div></div>';
    /* 假设是模型补出来、原文没有依据的内容：只展示，不随「替换/插入」写回正文 */
    if(d.notes && d.notes.length){
      var noteLbl = action === "polish" ? "修改说明"
        : action === "proofread" ? "校对发现（不会写回正文）"
        : "待确认假设（不会写回正文）";
      var assume = d.notes.map(function(n){ return '<li>' + esc(n) + '</li>'; }).join("");
      body += '<div class="rda-block"><div class="rda-lbl">' + noteLbl + '</div>'
        + '<ul class="rda-notes">' + assume + '</ul></div>';
    }
    /* 看到建议后可以补一句要求再生成，不必重新选中 */
    body += rdaInstructionRow();
  }
  /* 解释 / 总结不改正文，字数变化没有意义，不显示 */
  var foot = '<div class="rda-foot">'
    + (action === "explain" || action === "summarize" ? "" : '<span class="rda-delta">' + esc(rdaDelta(d)) + '</span>')
    + '<span class="rda-spacer"></span>'
    + '<button type="button" class="btn sm" data-rda="retry">重新生成</button>'
    + '<button type="button" class="btn sm" data-rda="copy">复制</button>';
  if(action === "continue" || action === "acceptance"){
    foot += '<button type="button" class="btn sm primary" data-rda="insert">插入到下方</button>';
  }else if(action !== "explain" && action !== "summarize"){
    foot += '<button type="button" class="btn sm primary" data-rda="replace">替换</button>';
  }
  foot += '</div>';
  rdaCard.innerHTML = head + '<div class="rda-body">' + body + '</div>' + foot;
  rdaPlaceCard();
  var inst = rdaCard.querySelector(".rda-inst");
  if(inst) inst.value = rdaInstruction;
  var sug = rdaCard.querySelector(".rda-sug");
  if(sug) sug.scrollTop = 0;
}

/* 「提要求」：先写一句要求再生成；原文与选区此时冻结，后续替换仍落到这段 */
function rdaOpenCustom(){
  if(rdaBusy || !rdaSel || !rdaDocId()) return;
  rdaEnsureNodes();
  rdaTarget = rdaSel;
  rdaResult = null;
  rdaCustom = true;
  rdaInstruction = "";
  rdaHideBubble();
  rdaCard.hidden = false;
  var head = '<div class="rda-head"><span class="rda-title">按你的要求修改</span>'
    + '<span class="rda-usage"></span>'
    + '<button class="rda-x" type="button" data-rda="close" aria-label="关闭">×</button></div>';
  var body = '<div class="rda-block"><div class="rda-lbl">你的要求</div>'
    + '<input class="rda-inst" type="text" maxlength="200" placeholder="例如：改成三段、语气更正式、面向非技术读者"></div>'
    + '<div class="rda-block"><div class="rda-lbl">原句</div>'
    + '<div class="rda-orig">' + esc(rdaTarget.text) + '</div></div>';
  var foot = '<div class="rda-foot"><span class="rda-hint">最多 200 字</span><span class="rda-spacer"></span>'
    + '<button type="button" class="btn sm" data-rda="close">取消</button>'
    + '<button type="button" class="btn sm primary" data-rda="gen">生成建议</button></div>';
  rdaCard.innerHTML = head + '<div class="rda-body">' + body + '</div>' + foot;
  rdaPlaceCard();
  var inst = rdaCard.querySelector(".rda-inst");
  if(inst) inst.focus();
}

function rdaGenerateCustom(){
  if(rdaBusy || !rdaTarget) return;
  var inst = rdaCard && rdaCard.querySelector(".rda-inst");
  var v = inst ? String(inst.value || "").trim() : "";
  if(!v){ toast("先写一句要求，例如：改得更简洁", "warn"); if(inst) inst.focus(); return; }
  rdaInstruction = v.slice(0, 200);
  rdaRun("rewrite", true);
}

/* 建议卡跨表面复用：文档 id / 写回视图 / 保存与脏标记按当前表面取（独立编辑页或阅读就地编辑） */
function rdaDocId(){
  return editingDocId || (rrdInline ? rrdInline.id : "");
}
function rdaActiveView(target){
  return (target && target.view) || reqUniverView;
}
function rdaEnsureSaved(fn){
  if(editingDocId || !rrdInline){ ensureReqDocSaved(fn); return; }
  var st = rrdInline;
  if(st.conflict){ toast("请先处理文档保存冲突后再试", "warn"); return; }
  /* 就地编辑的内容本来就在编辑器里；提工作项只取选区文字，不要求先提交服务器 */
  if(st.saving && st.savePromise){ st.savePromise.then(function(){ if(rrdInline === st) fn(); }); return; }
  fn();
}
function rdaSelectionSplitSrc(){
  if(!editingDocId && rrdInline){
    var d = rrdInline.doc || rrdDocDetail || {};
    return {
      mode: "read", docId: rrdInline.id,
      title: (d && d.title) || rrdInline.titleValue || "",
      reqId: d && d.reqId, docType: d && d.docType,
      btn: null, readOnly: false
    };
  }
  return reqDocEditAiSrc();
}

function rdaRun(action, keepTarget){
  var s = keepTarget ? rdaTarget : rdaSel;
  var docId = rdaDocId();
  if(rdaBusy || !s || !docId) return;
  if(action === "to_task"){ rdaToTask(); return; }
  if(action === "custom"){ rdaOpenCustom(); return; }
  if(!keepTarget) rdaTarget = s;
  /* 重新生成 / 按 Enter：以卡片里当前的要求为准 */
  if(keepTarget && rdaCard && !rdaCard.hidden){
    var instEl = rdaCard.querySelector(".rda-inst");
    if(instEl) rdaInstruction = String(instEl.value || "").trim().slice(0, 200);
  }
  rdaBusy = true;
  rdaAction = action;
  rdaResult = null;
  rdaHideBubble();
  rdaOpenCard(action, null, null);
  var my = ++rdaSeq;
  rdaCtl = window.AbortController ? new AbortController() : null;
  var payload = {
    action: action,
    selection: s.text,
    before: s.before,
    after: s.after,
    section: s.section,
    format: s.kind === "md" || s.kind === "vditor" ? "markdown" : (s.kind === "univer" ? "univer" : "html")
  };
  if(rdaInstruction) payload.instruction = rdaInstruction;
  API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(docId) + "/selection",
    payload, rdaCtl ? rdaCtl.signal : null).then(function(d){
    if(my !== rdaSeq) return;
    rdaBusy = false;
    rdaCtl = null;
    rdaResult = d;
    rdaOpenCard(action, d, null);
  }).catch(function(ex){
    if(my !== rdaSeq) return;
    rdaBusy = false;
    rdaCtl = null;
    /* api.js 取消请求时抛 aborted/silent 的普通 Error，不是 AbortError */
    if(ex && (ex.aborted || ex.silent || ex.name === "AbortError" || ex.code === 499)){ return; }
    rdaOpenCard(action, null, aiErrMsg(ex && ex.message));
  });
}

function rdaCancel(){
  rdaSeq++;  /* 晚到的结果不再回填 */
  if(rdaCtl){ try{ rdaCtl.abort(); }catch(e){ /* 忽略 */ } }
  rdaBusy = false;
  rdaCtl = null;
  rdaHideCard();
}

function rdaCopy(){
  if(!rdaResult) return;
  var text = rdaResult.text || "";
  if(!text){ toast("没有可复制的内容", "warn"); return; }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){
      toast("已复制 AI 建议", "fs");
    }).catch(function(){ toast("复制失败，请手动选中后复制", "warn"); });
  }else{
    toast("当前浏览器不支持一键复制，请手动选中后复制", "warn");
  }
}

/* 建议文本按空行切段：单段直接插文本节点（继承选区原有格式），多段包 <p> 保留段落 */
function rdaTextToHtml(text){
  var parts = String(text || "").replace(/\r\n/g, "\n").split(/\n{2,}/).filter(function(s){ return s.trim(); });
  if(parts.length <= 1){
    return esc(parts[0] || "").replace(/\n/g, "<br>");
  }
  return parts.map(function(p){ return "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>"; }).join("");
}

function rdaApplyRich(text, target){
  var range = target && target.range;
  if(!range || !range.startContainer || !range.startContainer.isConnected
      || !range.endContainer || !range.endContainer.isConnected){
    toast("原文已被改动，请重新选中后再点替换", "warn");
    return false;
  }
  /* 卡片开着时正文可能被编辑过：偏移还在，但内容已经不是当初那段了 */
  if(rdaSelectionText(range.toString()) !== target.text){
    toast("原文已被改动，请重新选中后再点替换", "warn");
    return false;
  }
  try{
    reqEditor.core.setRange(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
    /* addToUndo=true：替换后 Ctrl/⌘+Z 能退回原文 */
    reqEditor.insertHTML(rdaTextToHtml(text), true, true, true);
  }catch(e){
    toast("替换失败，请重新选中后再试", "bad");
    return false;
  }
  return true;
}

function rdaApplyMd(text, target){
  var ta = $("reqDocMdCanvas");
  if(!ta || !target){ return false; }
  if(rdaSelectionText(ta.value.slice(target.start, target.end)) !== target.text){
    toast("原文已被改动，请重新选中后再点替换", "warn");
    return false;
  }
  ta.focus();
  ta.setSelectionRange(target.start, target.end);
  var ok = false;
  try{ ok = document.execCommand("insertText", false, text); }catch(e){ ok = false; }
  if(!ok){
    ta.setRangeText(text, target.start, target.end, "end");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  scheduleMdPreview();
  return true;
}

function rdaApplyUniver(text, target){
  var view = rdaActiveView(target);
  if(!view || typeof view.replaceRange !== "function"){ return false; }
  return view.replaceRange(target.start, target.end, target.text, text);
}

function rdaReplace(){
  var target = rdaTarget;
  if(!rdaResult || !target) return;
  var text = rdaResult.text || "";
  /* 贴回编辑器后按文档原有保存流程走：不静默提交，保存时服务端自动留历史版本 */
  var ok = target.kind === "md" ? rdaApplyMd(text, target)
    : (target.kind === "univer" || target.kind === "vditor") ? rdaApplyUniver(text, target)
    : rdaApplyRich(text, target);
  if(!ok){
    if(target.kind === "univer" || target.kind === "vditor") toast("原文已被改动，请重新选中后再点替换", "warn");
    return;
  }
  if(target.inline){ rrdInlineMarkDirty(); }
  else{ markReqDocDirty(); scheduleTocRebuild(); }
  rdaHideCard();
  rdaHideBubble();
  rdaSel = null;
  toast("已替换，点「完成」保存后可在「历史版本」里恢复原文", "fs");
}

/* 续写 / 补验收标准：不改原文，插到选区之后；验收标准另起一段，续写紧接原文 */
function rdaInsertRich(text, target, block){
  var range = target && target.range;
  if(!range || !range.startContainer || !range.endContainer
      || !range.startContainer.isConnected || !range.endContainer.isConnected){
    toast("原文已被改动，请重新选中后再试", "warn");
    return false;
  }
  if(rdaSelectionText(range.toString()) !== target.text){
    toast("原文已被改动，请重新选中后再试", "warn");
    return false;
  }
  try{
    var end = range.cloneRange();
    end.collapse(false);
    reqEditor.core.setRange(end.startContainer, end.startOffset, end.startContainer, end.startOffset);
    var html = block
      ? "<p>" + esc(text).replace(/\n/g, "<br>") + "</p>"
      : rdaTextToHtml(text);
    reqEditor.insertHTML(html, true, true, true);
  }catch(e){
    toast("插入失败，请重新选中后再试", "bad");
    return false;
  }
  return true;
}

function rdaInsertMd(text, target, block){
  var ta = $("reqDocMdCanvas");
  if(!ta || !target){ return false; }
  if(rdaSelectionText(ta.value.slice(target.start, target.end)) !== target.text){
    toast("原文已被改动，请重新选中后再试", "warn");
    return false;
  }
  var pos = target.end;
  var prefix = "";
  if(block){
    var before = ta.value.slice(0, pos);
    prefix = /\n\n$/.test(before) ? "" : (/\n$/.test(before) ? "\n" : "\n\n");
  }
  ta.focus();
  ta.setSelectionRange(pos, pos);
  var ins = prefix + text;
  var ok = false;
  try{ ok = document.execCommand("insertText", false, ins); }catch(e){ ok = false; }
  if(!ok){
    ta.setRangeText(ins, pos, pos, "end");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  scheduleMdPreview();
  return true;
}

/* 在线文档（Univer）：插到冻结偏移之后；斜杠续写/补验收把偏移提前记在 insertAt（空段落起点） */
function rdaInsertUniver(text, target, block){
  var view = rdaActiveView(target);
  if(!view || typeof view.insertTextAfter !== "function") return false;
  var at = target.insertAt != null ? target.insertAt : target.end;
  return view.insertTextAfter(at, text, !!block);
}

function rdaInsert(){
  var target = rdaTarget;
  if(!rdaResult || !target) return;
  var text = rdaResult.text || "";
  if(!text){ toast("没有可插入的内容", "warn"); return; }
  var block = rdaAction === "acceptance";
  var ok = target.kind === "md" ? rdaInsertMd(text, target, block)
    : (target.kind === "univer" || target.kind === "vditor") ? rdaInsertUniver(text, target, block)
    : rdaInsertRich(text, target, block);
  if(!ok){
    if(target.kind === "univer" || target.kind === "vditor") toast("插入失败，请重新选中后再试", "bad");
    return;
  }
  if(target.inline){ rrdInlineMarkDirty(); }
  else{ markReqDocDirty(); scheduleTocRebuild(); }
  rdaHideCard();
  rdaHideBubble();
  rdaSel = null;
  toast("已插入到选区下方，点「完成」保存后可在「历史版本」里恢复原文", "fs");
}

function rdaToTask(){
  if(rdaBusy || !rdaSel || !rdaDocId()) return;
  /* 空间级文档不属于任何项目，拆出来的工作项无处安放：先让人把归属项目补上 */
  var meta = (rrdInline && rrdInline.doc) || reqDocById(rdaDocId());
  if(meta && !meta.reqId){
    toast("这篇文档还没挂项目：先在文档信息里选归属项目，再提为工作项", "warn");
    return;
  }
  var s = rdaSel;
  rdaHideBubble();
  rdaEnsureSaved(function(){
    var docId = rdaDocId();
    if(!docId) return;
    AIProgress.run({
      title: "从选中文字提工作项",
      desc: "正在把选中的这段文字拆成可执行的工作项…",
      hint: "通常需要 20–60 秒，可以随时取消",
      errorText: aiErrMsg,
      request: function(signal){
        return API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(docId) + "/selection/tasks", {
          action: "to_task", selection: s.text, before: s.before, after: s.after,
          section: s.section, format: s.kind === "md" || s.kind === "vditor" ? "markdown" : (s.kind === "univer" ? "univer" : "html")
        }, signal);
      },
      onSuccess: function(d){
        aiSplitCtx = rdaSelectionSplitSrc();
        aiSplitDrafts = d.tasks || [];
        renderAiSplit(d);
        UI.openModal($("dlgAiSplit"));
        rdaHideCard();
        rdaSel = null;
      }
    });
  });
}

/* ---------- AI 文档摘要 / 提问 ----------
   摘要按章节分块生成，问答只检索本篇章节并接受引用回跳；两者都只读，不写正文。 */
var aiInsightCtx = null;
var aiInsightMode = "summary";
var aiInsightLast = null;
/* 本次摘要的补充要求：随请求发送，不落库；重新生成时沿用输入框当前内容 */
var aiInsightReqText = "";
var AI_INSIGHT_CHIPS = ["按章节组织要点", "结论更短，只留关键决定", "更侧重风险与约束", "补上遗漏的章节"];

function aiInsightRenderReq(goLabel){
  var root = $("aiInsightSummaryReq");
  if(!root) return;
  root.innerHTML = aiReqBoxHTML(aiInsightReqText, {
    chips: AI_INSIGHT_CHIPS,
    hint: "只调整摘要的组织方式与详略 · 留空直接生成",
    placeholder: "例如：结论更短，只保留关键决定；按章节组织要点",
    goLabel: goLabel || "生成摘要"
  });
  bindAiReq(root, function(v){
    aiInsightReqText = v;
    aiInsightRunSummary(v);
  });
}

function openAiDocInsight(src, mode, autoRun, question){
  if(!src || !src.docId) return;
  aiInsightCtx = src;
  aiInsightMode = mode === "ask" ? "ask" : "summary";
  aiInsightLast = null;
  aiInsightReqText = "";
  $("dlgAiInsightTitle").textContent = "AI 文档 · " + (src.title || "当前文档");
  $("aiInsightSummary").textContent = "—";
  $("aiInsightSummarySections").innerHTML = "";
  $("aiInsightAnswer").textContent = "—";
  $("aiInsightCitations").innerHTML = "";
  $("aiInsightUsage").textContent = "";
  $("aiInsightQuestion").value = question ? String(question) : "";
  $("aiInsightSummaryBtn").textContent = "生成摘要";
  aiInsightRenderReq("生成摘要");
  renderAiInsightMode();
  UI.openModal($("dlgAiInsight"));
  if(aiInsightMode === "ask"){
    var preset = String(question || "").trim();
    if(preset.length >= 2){
      setTimeout(aiInsightAsk, 40);
      return;
    }
    setTimeout(function(){ var q = $("aiInsightQuestion"); if(q) q.focus(); }, 40);
  }else if(autoRun){
    aiInsightRunSummary();
  }
}

function renderAiInsightMode(){
  var sum = aiInsightMode !== "ask";
  $("aiInsightSummaryPane").hidden = !sum;
  $("aiInsightAskPane").hidden = sum;
  var tabs = document.querySelectorAll("#aiInsightTabs [data-ai-insight-tab]");
  Array.prototype.forEach.call(tabs, function(t){
    var on = t.getAttribute("data-ai-insight-tab") === aiInsightMode;
    t.classList.toggle("on", on);
    t.setAttribute("aria-selected", on ? "true" : "false");
  });
  $("aiInsightCopy").textContent = sum ? "复制摘要" : "复制回答";
}

function aiInsightReady(fn){
  var ctx = aiInsightCtx;
  if(!ctx || !ctx.docId) return;
  if(ctx.mode === "edit") ensureReqDocSaved(fn);
  else fn();
}

function aiInsightRunSummary(instruction){
  var ctx = aiInsightCtx;
  if(!ctx || !ctx.docId) return;
  var requirement = typeof instruction === "string" ? instruction : aiReqValue($("aiInsightSummaryReq"));
  aiInsightReqText = requirement;
  aiInsightReady(function(){
    $("aiInsightSummary").innerHTML = '<div class="rda-loading"><span class="rda-dots" aria-hidden="true">'
      + '<i></i><i></i><i></i></span>正在按章节生成摘要…</div>';
    $("aiInsightSummarySections").innerHTML = "";
    $("aiInsightUsage").textContent = "";
    AIProgress.run({
      title: "生成文档摘要",
      desc: requirement
        ? "正在按要求（" + requirement + "）按章节分段总结「" + (ctx.title || "当前文档") + "」…"
        : "正在按章节分段总结「" + (ctx.title || "当前文档") + "」…",
      hint: "通常需要 20–90 秒，可以随时取消",
      errorText: aiErrMsg,
      request: function(signal){
        return API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(ctx.docId) + "/summary",
          requirement ? { instruction: requirement } : {}, signal);
      },
      onSuccess: function(d){
        aiInsightLast = d;
        $("aiInsightSummaryBtn").textContent = "重新生成";
        var go = document.querySelector("#aiInsightSummaryReq [data-ai-req-go]");
        if(go) go.textContent = "重新生成";
        $("aiInsightSummary").textContent = d.summary || "—";
        $("aiInsightSummarySections").innerHTML = (d.sections || []).map(function(s){
          return '<button type="button" class="ai-insight-cite" data-ai-insight-jump="' + (s.head == null ? -1 : s.head) + '"'
            + ' title="跳到该章节">' + esc(s.heading || "") + '</button>';
        }).join("");
        $("aiInsightUsage").textContent = aiUsageText(d.usage)
          + (d.truncated ? " · 正文较长，只覆盖了前若干章节" : "");
      },
      onError: function(){
        $("aiInsightSummary").textContent = "—";
      }
    });
  });
}

function aiInsightAsk(){
  var ctx = aiInsightCtx;
  if(!ctx || !ctx.docId) return;
  var qEl = $("aiInsightQuestion");
  var q = qEl ? String(qEl.value || "").trim() : "";
  if(q.length < 2){ toast("请填写问题，至少 2 个字", "warn"); if(qEl) qEl.focus(); return; }
  aiInsightReady(function(){
    $("aiInsightAnswer").innerHTML = '<div class="rda-loading"><span class="rda-dots" aria-hidden="true">'
      + '<i></i><i></i><i></i></span>正在文档里找依据并回答…</div>';
    $("aiInsightCitations").innerHTML = "";
    $("aiInsightUsage").textContent = "";
    AIProgress.run({
      title: "提问文档",
      desc: "正在「" + (ctx.title || "当前文档") + "」的章节里检索并回答…",
      hint: "通常需要 10–40 秒，可以随时取消",
      errorText: aiErrMsg,
      request: function(signal){
        return API.postWithSignal("/api/ai/reqdoc/" + encodeURIComponent(ctx.docId) + "/ask", { question: q }, signal);
      },
      onSuccess: function(d){
        aiInsightLast = d;
        $("aiInsightAnswer").textContent = d.answer || "—";
        $("aiInsightCitations").innerHTML = (d.citations || []).map(function(s){
          return '<button type="button" class="ai-insight-cite' + (s.quote ? " has-quote" : "") + '"'
            + ' data-ai-insight-jump="' + (s.head == null ? -1 : s.head) + '" title="跳到引用章节">'
            + '<span class="c-head">' + esc(s.heading || "") + '</span>'
            + (s.quote ? '<span class="c-quote">' + esc(s.quote) + '</span>' : "")
            + '</button>';
        }).join("");
        $("aiInsightUsage").textContent = aiUsageText(d.usage)
          + (d.matched ? " · 检索到 " + d.matched + " 个相关章节" : "");
      },
      onError: function(){
        $("aiInsightAnswer").textContent = "—";
      }
    });
  });
}

function aiInsightCopy(){
  var text = aiInsightLast
    ? (aiInsightMode === "ask" ? aiInsightLast.answer : aiInsightLast.summary)
    : "";
  if(!text){ toast("还没有可复制的内容", "warn"); return; }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){
      toast("已复制 AI 内容", "fs");
    }).catch(function(){ toast("复制失败，请手动选中后复制", "warn"); });
  }else{
    toast("当前浏览器不支持一键复制，请手动选中后复制", "warn");
  }
}

function aiInsightJump(head){
  var ctx = aiInsightCtx;
  if(!ctx || !ctx.docId) return;
  var id = ctx.docId;
  if(isReqDocEditing() && reqDocDirty){
    toast("当前文档还有未保存的修改，请先保存或放弃后再跳转章节", "warn");
    return;
  }
  UI.closeModal($("dlgAiInsight"));
  /* 编辑页盖在列表页上：先关掉编辑页，阅读页才能显示并定位到章节 */
  if(isReqDocEditing()) closeReqDocEditor();
  openReqDocSection(id, isNaN(head) ? -1 : head);
}

if($("dlgAiInsight")){
  $("dlgAiInsightX").addEventListener("click", function(){ UI.closeModal($("dlgAiInsight")); });
  $("dlgAiInsightClose").addEventListener("click", function(){ UI.closeModal($("dlgAiInsight")); });
  $("aiInsightCopy").addEventListener("click", aiInsightCopy);
  $("aiInsightSummaryBtn").addEventListener("click", aiInsightRunSummary);
  $("aiInsightAskBtn").addEventListener("click", aiInsightAsk);
  $("aiInsightQuestion").addEventListener("keydown", function(e){
    if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); aiInsightAsk(); }
  });
  $("dlgAiInsight").addEventListener("click", function(e){
    var tab = e.target.closest("[data-ai-insight-tab]");
    if(tab){ aiInsightMode = tab.getAttribute("data-ai-insight-tab"); renderAiInsightMode(); return; }
    var j = e.target.closest("[data-ai-insight-jump]");
    if(j){ aiInsightJump(parseInt(j.getAttribute("data-ai-insight-jump"), 10)); }
  });
}

if($("reqDocAiSplit")){
  /* 两个 AI 动作合成一个菜单（原型 EDIT-1）：入口保留在同一位置，点开再选动作 */
  if($("reqDocAiBtn")){
    $("reqDocAiBtn").addEventListener("click", function(){
      var menu = $("reqDocAiMenu");
      if(!menu) return;
      if(UI.popOpen(menu)){ UI.closeAllPops(); return; }
      UI.openPop(menu, this, { width: 190 });
    });
  }
  if($("reqDocAiMenu")){
    $("reqDocAiMenu").addEventListener("click", function(e){
      if(e.target.closest(".menu-item")) UI.closeAllPops();
    });
  }
  $("reqDocAiSplit").addEventListener("click", function(){ runAiSplit(); });
  $("reqDocAiAudit").addEventListener("click", function(){ runAiAudit(); });
  if($("reqDocAiCases")) $("reqDocAiCases").addEventListener("click", function(){ runAiCaseGen(); });
  /* 摘要 / 提问：先保存正文再请求，保证模型读到的是眼下这一版 */
  if($("reqDocAiSummary")) $("reqDocAiSummary").addEventListener("click", function(){
    openAiDocInsight(reqDocEditAiSrc(), "summary", true);
  });
  if($("reqDocAiAsk")) $("reqDocAiAsk").addEventListener("click", function(){
    openAiDocInsight(reqDocEditAiSrc(), "ask");
  });
  if($("reqDocAiToc")) $("reqDocAiToc").addEventListener("click", function(){ openReqDocToc(); });
  if($("dlgReqDocTocX")) $("dlgReqDocTocX").addEventListener("click", function(){ reqDocTocProposal = null; UI.closeModal($("dlgReqDocToc")); });
  if($("dlgReqDocTocCancel")) $("dlgReqDocTocCancel").addEventListener("click", function(){ reqDocTocProposal = null; UI.closeModal($("dlgReqDocToc")); });
  if($("dlgReqDocTocApply")) $("dlgReqDocTocApply").addEventListener("click", applyReqDocToc);
  $("dlgAiSplitCancel").addEventListener("click", function(){ closeAiSplit(); });
  $("dlgAiSplitX").addEventListener("click", function(){ closeAiSplit(); });
  $("dlgAiSplitOk").addEventListener("click", applyAiSplit);
  $("dlgAiAuditClose").addEventListener("click", function(){ UI.closeModal($("dlgAiAudit")); });
  $("dlgAiAuditX").addEventListener("click", function(){ UI.closeModal($("dlgAiAudit")); });
}
function loadMarkdownLib(){
  if(typeof window.marked !== "undefined" && window.DOMPurify) return Promise.resolve();
  if(mdLibPromise) return mdLibPromise;
  var loadScript = function(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(); };
      s.onerror = function(){ reject(new Error("Markdown 预览组件加载失败")); };
      document.head.appendChild(s);
    });
  };
  mdLibPromise = loadScript("vendor/markdown/marked.min.js")
    .then(function(){ return loadScript("vendor/markdown/purify.min.js"); })
    .catch(function(ex){ mdLibPromise = null; throw ex; });
  return mdLibPromise;
}
function rebuildMarkdownEditToc(src){
  var tokens = [];
  try{ tokens = window.marked.lexer(src || "", { gfm: true }) || []; }catch(e){ tokens = []; }
  var items = [];
  var collect = function(list){
    (list || []).forEach(function(t){
      if(!t) return;
      if(t.type === "heading"){
        var text = "";
        try{
          var tpl = document.createElement("template");
          tpl.innerHTML = window.marked.parseInline(t.text || "", { gfm: true });
          text = (tpl.content.textContent || "").replace(/\s+/g, " ").trim();
        }catch(e){ text = String(t.text || "").replace(/[\s*_~`]+/g, " ").trim(); }
        if(text) items.push({ anchor: "t" + items.length, level: t.depth || 1, text: text, depth: 0, parent: null, hasChild: false });
      }
      if(t.tokens) collect(t.tokens);
    });
  };
  collect(tokens);
  var stack = [];
  items.forEach(function(t){
    while(stack.length && stack[stack.length - 1].level >= t.level) stack.pop();
    t.depth = Math.min(stack.length, 3);
    t.parent = stack.length ? stack[stack.length - 1].anchor : null;
    stack.push(t);
  });
  var byAnchor = {};
  items.forEach(function(t){ byAnchor[t.anchor] = t; });
  items.forEach(function(t){ if(t.parent && byAnchor[t.parent]) byAnchor[t.parent].hasChild = true; });
  tocItems = items;
  renderToc();
}
/* 滚动比例：重渲染会清空预览的滚动位置，用它按新高度换算还原 */
function mdScrollRatio(el){
  if(!el) return 0;
  var max = el.scrollHeight - el.clientHeight;
  return max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0;
}
function applyMdPreviewScroll(ratio){
  var box = $("reqDocMdPreview");
  if(!box || mdMode === "edit" || !ratio) return;
  var max = box.scrollHeight - box.clientHeight;
  if(max > 0) box.scrollTop = ratio * max;
}
function renderMarkdownPreview(){
  var box = $("reqDocMdPreview");
  /* 只要编辑页打开就要渲染：isReqDocEditing 只代表有未保存修改，首屏打开时正文也得先画出来 */
  if(!box || !isReqDocEditorOpen()) return;
  /* 预览 DOM 即将整体替换，浮动尺寸条锚点失效 */
  closeMdImageSizePanel();
  var seq = ++mdPreviewSeq;
  loadMarkdownLib().then(function(){
    if(seq !== mdPreviewSeq || !isReqDocEditorOpen()) return;
    var canvas = $("reqDocMdCanvas");
    var src = canvas ? canvas.value : "";
    /* 纯编辑模式不渲染隐藏预览，只用词法令牌更新右侧大纲 */
    if(mdMode === "edit"){
      rebuildMarkdownEditToc(src);
      return;
    }
    /* 切到分屏时预览可能是旧的：跟随源码当前位置；其余重渲染保持预览原有位置，别跳回顶部 */
    var keepRatio = mdScrollRatio(box);
    if(mdAlignPreviewToEditor) keepRatio = mdScrollRatio(canvas);
    mdAlignPreviewToEditor = false;
    /* 预览是本地渲染，仍走 DOMPurify：文档内容可能来自导入文件。
       正文里的站内相对路径要补部署前缀，否则子路径部署下图片 404 */
    var html = "";
    try{ html = window.marked.parse(src, { gfm: true, breaks: false }); }catch(e){ html = ""; }
    box.innerHTML = window.DOMPurify.sanitize(reqDocHtmlPadImg(html), REQ_DOC_SANITIZE_CFG);
    var links = box.querySelectorAll("a[href]");
    for(var i = 0; i < links.length; i++){
      links[i].setAttribute("target", "_blank");
      links[i].setAttribute("rel", "noopener noreferrer");
    }
    /* 可写的 Markdown 文档：图片加点击调尺寸的悬停提示；链接内的图片点击是跳转，不给 */
    if(!reqDocReadOnly){
      var pimgs = box.querySelectorAll("img");
      for(var pi = 0; pi < pimgs.length; pi++){
        if(!pimgs[pi].closest("a")) pimgs[pi].classList.add("md-img-resize");
      }
    }
    decorateCodeBlocks(box);
    rebuildToc();
    applyMdPreviewScroll(keepRatio);
  }).catch(function(ex){
    if(seq !== mdPreviewSeq || !isReqDocEditorOpen()) return;
    box.innerHTML = '<div class="rt-empty">' + esc(ex.message || "Markdown 预览加载失败") + '</div>';
  });
}
function cancelMdPreview(){
  mdPreviewSeq++;
  if(mdRenderTimer){ clearTimeout(mdRenderTimer); mdRenderTimer = null; }
}
function scheduleMdPreview(){
  /* 让已开始的异步渲染失效，避免旧结果覆盖新输入 */
  mdPreviewSeq++;
  if(mdRenderTimer) clearTimeout(mdRenderTimer);
  if(!isReqDocEditorOpen()) return;
  mdRenderTimer = setTimeout(function(){ mdRenderTimer = null; renderMarkdownPreview(); }, 300);
}
/* 分屏滚动联动：源码与预览按滚动比例互相跟随；程序触发的一侧短暂忽略，避免来回抖动 */
var MD_SCROLL_SYNC_GUARD_MS = 80;
function bindMdScrollSync(){
  var ta = $("reqDocMdCanvas"), pv = $("reqDocMdPreview");
  if(!ta || !pv) return;
  var guardTa = 0, guardPv = 0;
  var panesJoined = function(){
    if(mdMode !== "split") return false;
    var a = ta.getBoundingClientRect(), b = pv.getBoundingClientRect();
    /* 窄屏下两栏改为上下堆叠，各自独立滚动，不联动 */
    return b.left >= a.right - 8 && b.bottom > a.top + 4;
  };
  var follow = function(src, dst){
    if(!panesJoined()) return;
    var max = dst.scrollHeight - dst.clientHeight;
    if(max <= 0) return;
    var ratio = mdScrollRatio(src);
    if(dst === pv) guardPv = Date.now() + MD_SCROLL_SYNC_GUARD_MS;
    else guardTa = Date.now() + MD_SCROLL_SYNC_GUARD_MS;
    dst.scrollTop = ratio * max;
  };
  ta.addEventListener("scroll", function(){
    if(Date.now() < guardTa) return;
    follow(ta, pv);
  }, { passive: true });
  pv.addEventListener("scroll", function(){
    refreshTocActive();
    if(Date.now() < guardPv) return;
    follow(pv, ta);
  }, { passive: true });
}
function setMdMode(mode, skipRender){
  var prevMode = mdMode;
  mdMode = mode === "edit" || mode === "preview" ? mode : "split";
  /* 纯编辑态看不到预览图，浮动尺寸条没有锚点 */
  if(mdMode === "edit") closeMdImageSizePanel();
  if(mdMode === "split" && prevMode !== "split") mdAlignPreviewToEditor = true;
  var split = $("reqDocMdSplit");
  if(split){
    split.classList.remove("md-edit", "md-split", "md-preview");
    split.classList.add("md-" + mdMode);
  }
  var btns = document.querySelectorAll("#reqDocMdSeg [data-md-mode]");
  for(var i = 0; i < btns.length; i++){
    btns[i].setAttribute("aria-pressed", btns[i].dataset.mdMode === mdMode ? "true" : "false");
  }
  try{ localStorage.setItem("ds.reqMdMode", mdMode); }catch(e){ /* 隐私模式忽略 */ }
  if(!skipRender && isReqDocEditorOpen()) renderMarkdownPreview();
  setTimeout(refreshTocActive, 30);
}
function setDocFormatUI(format){
  var md = format === "markdown";
  var univer = format === "univer";
  var sheet = format === "sheet";
  if(!md) closeMdImageSizePanel();
  /* 表格：编辑页按整宽排版并收起空大纲（样式见 .reqdoc-editpage.is-sheet） */
  var page = $("reqDocEditPage");
  if(page) page.classList.toggle("is-sheet", sheet);
  var tocBtn = $("reqDocTocToggle");
  if(tocBtn) tocBtn.hidden = sheet;
  showEl($("reqDocRichBody"), !md && !univer && !sheet);
  showEl($("reqDocMdBody"), md);
  showEl($("reqDocUniverBody"), univer);
  showEl($("reqDocSheetBody"), sheet);
  if(!univer) closeReqDocSlash();
  var badge = $("reqDocFormat");
  if(badge){
    showEl(badge, true);
    /* 对用户只有两种形态：文档（md / html / univer 都是同一种文档）与表格 */
    badge.textContent = sheet ? "表格" : "文档";
    badge.className = "reqdoc-fmt " + (sheet ? "sheet" : "doc");
  }
  var codeBtn = $("reqDocCodeBtn");
  if(codeBtn) codeBtn.style.display = (md || univer || sheet || reqDocReadOnly) ? "none" : "";
  var mdImgBtn = $("reqDocMdImage");
  if(mdImgBtn) mdImgBtn.style.display = (md && !reqDocReadOnly) ? "" : "none";
  /* 正文缩放与粘贴纯文本收进「文档信息」：按格式与权限整行显隐，不留失效控件 */
  syncReqDocInfoRows(format);
  var imp = $("reqDocImport"), exp = $("reqDocExport");
  if(imp) imp.title = sheet ? "导入 Excel（.xlsx）替换当前表格" : "导入 Word / Markdown / TXT / HTML / Excel 文件";
  if(exp){
    exp.title = md ? "导出为 Markdown 文件" : (sheet ? "导出为 Excel 文件（保留样式）" : "导出为 HTML 文件");
    exp.innerHTML = icon("download", 16)
      + (sheet ? "导出 Excel（.xlsx）" : (md ? "导出 Markdown" : "导出 HTML"));
  }
  /* 存量 Markdown 文档本身就能导出 .md，不再重复显示转换项 */
  var expMd = $("reqDocExportMd");
  if(expMd) showEl(expMd, !md && !sheet);
  var quoteBtn = $("reqDocCommentQuoteBtn");
  if(quoteBtn){
    quoteBtn.title = sheet ? "先在表格中选中单元格，再点这里引用为批注上下文" : "先在正文中选中内容，再点这里引用为批注上下文";
    quoteBtn.innerHTML = icon("quote", 13) + "&nbsp;" + (sheet ? "引用单元格" : "引用选中");
  }
  syncReqDocInsertMenu();
}
function fillMarkdownEditor(doc){
  if($("reqDocMdCanvas")) $("reqDocMdCanvas").value = doc.content || "";
  setMdMode(mdModePref(), true);
  updateReqDocCount();
  renderMarkdownPreview();
}
/* 存量文档读时升级提示条 */
function hideReqDocUpgradeNote(){
  var note = $("reqDocUpgradeNote");
  if(note) note.hidden = true;
}
function showReqDocUpgradeNote(from){
  var note = $("reqDocUpgradeNote");
  var text = $("reqDocUpgradeText");
  if(!note) return;
  if(text){
    var kind = from === "html" ? "HTML" : "Markdown";
    text.textContent = reqDocReadOnly
      ? "这篇 " + kind + " 文档已用新编辑器打开（只读）；升级会在保存时完成。"
      : "这篇 " + kind + " 文档已用新编辑器打开；首次保存后原文会自动存入历史版本，可随时恢复。";
  }
  note.hidden = false;
}
/* 转换失败时退回原编辑器：宁可样式旧，也不能打不开 */
function fallbackReqDocLegacy(doc, from){
  editingMeta.format = from;
  setDocFormatUI(from);
  reqDocUpgradedFrom = "";
  hideReqDocUpgradeNote();
  if(from === "markdown"){
    disposeReqUniver();
    fillMarkdownEditor(doc);
    toast("新编辑器加载失败，已用 Markdown 源码模式打开", "warn");
    return Promise.resolve(null);
  }
  return ensureEditor().then(function(ed){
    if(!ed || editingDocId !== doc.id) return null;
    setReqEditorContents(doc.content);
    updateReqDocCount();
    rebuildToc();
    applyReqDocReadOnly(reqDocReadOnly);
    toast("新编辑器加载失败，已用旧编辑器打开", "warn");
    return null;
  });
}
/* 读时升级：markdown / html 只在内存转成快照，不写库；首次保存才落库并自动留原文 */
function upgradeReqDocToUniver(doc){
  var from = docFormatOf(doc.format);
  var id = doc.id;
  /* 先切到文档视图再挂载：Univer 在隐藏容器里量出的宽高为 0，会排成空画布 */
  editingMeta.format = "univer";
  setDocFormatUI("univer");
  setReqDocHydrating(true);
  var prep;
  if(from === "markdown"){
    prep = loadMarkdownLib().then(function(){
      var html = "";
      try{ html = window.marked.parse(doc.content || "", { gfm: true, breaks: false }); }catch(e){ html = ""; }
      return html || plainTextToHtml(doc.content || "");
    });
  }else{
    prep = Promise.resolve(doc.content || "<p></p>");
  }
  var chain = prep.then(function(html){
    if(editingDocId !== id) return null;
    return mountReqUniver(null, reqDocHtmlPadImg(html));
  }).then(function(view){
    if(editingDocId !== id) return view;
    if(!view) return fallbackReqDocLegacy(doc, from);
    editingMeta.format = "univer";
    reqDocUpgradedFrom = from;
    setDocFormatUI("univer");
    applyReqDocReadOnly(reqDocReadOnly);
    showReqDocUpgradeNote(from);
    return view;
  }).catch(function(){
    if(editingDocId !== id) return null;
    return fallbackReqDocLegacy(doc, from);
  });
  reqDocUpgradePromise = chain;
  return chain;
}function fillReqDocEditor(doc, opts){
  var keepBody = !!(opts && opts.keepBody);
  var id = doc.id;
  editingMeta = {
    title: doc.title || "",
    reqId: doc.reqId || "",
    status: doc.status || "draft",
    format: docFormatOf(doc.format),
    docType: doc.docType || "other",
    parentId: doc.parentId || "",
    categoryId: doc.categoryId || "",
    /* 发布状态与作者必须随正文一起回填：否则打开/保存已发布文档后按钮误显示「发布」、分享提示「尚未发布」 */
    publishedAt: doc.publishedAt || null,
    ownerUserId: doc.ownerUserId || "",
    owner: doc.owner || editingMeta.owner || "",
    visibility: docVisOf(doc),
    memberIds: (doc.memberIds || []).slice(),
    memberRoles: doc.memberRoles ? Object.assign({}, doc.memberRoles) : null,
    following: doc.following != null ? !!doc.following : !!editingMeta.following,
    updatedAt: doc.updatedAt || ""
  };
  syncReqDocFollowBtn();
  refreshReqDocPublishBtn();
  refreshReqDocShareBtn();
  syncReqDocEditHead(doc);
  /* 编辑页 AI 菜单跟随能力注册表：空间级文档不显示「生成测试用例」，不可用项置灰并给出原因 */
  aiApplyCapabilities($("reqDocAiMenu"), {
    canWrite: !reqDocReadOnly,
    hasProject: !!editingMeta.reqId,
    onDone: syncReqDocAiVisibility
  });
  setDocFormatUI(editingMeta.format);
  fillDocTypeSelect("reqDocType", editingMeta.docType);
  fillDocParentSelect(doc);
  fillReqDocCategorySelect(doc);
  /* 分类还没加载过（深链/直接进编辑页）：先按空下拉打开，拿到目录后重填，避免只能选「无分类」 */
  if(!docCategoriesLoaded){
    loadDocCategories().then(function(){
      if(editingDocId !== id) return;
      fillReqDocCategorySelect(reqDocById(id) || doc);
      applyReqDocReadOnly(reqDocReadOnly);
    });
  }
  if(!keepBody){ reqDocUpgradedFrom = ""; reqDocUpgradePromise = null; hideReqDocUpgradeNote(); }
  if(isMarkdownDoc() && !keepBody){
    /* Markdown 文档保持源码编辑器与 Markdown 存储：不再读时升级成 Univer 快照 */
    disposeReqUniver();
    disposeReqSheet();
    reqEditorBaseline = null;
    fillMarkdownEditor(doc);
  }else if(isMarkdownDoc()){
    disposeReqUniver();
    disposeReqSheet();
    reqEditorBaseline = null;
  }else if(isUniverDoc()){
    disposeReqSheet();
    reqEditorBaseline = null;
    /* keepBody：刚保存完且正文未变，重挂会丢光标与滚动位置 */
    if(!keepBody){
      var snap = parseSnapshot(doc.content);
      mountReqUniver(snap, snap ? "" : (doc.content || ""));
    }
  }else if(isSheetDoc()){
    disposeReqUniver();
    reqEditorBaseline = null;
    /* 表格保存后同样保留当前视图，避免滚动位置与选区丢失 */
    if(!keepBody) mountReqSheet(parseSheetSnapshot(doc.sheetContent));
  }else if(!keepBody && editingMeta.format === "html"){
    /* 存量 HTML 文档：与 Markdown 一样读时升级，首次保存后转为快照 */
    reqEditorBaseline = null;
    upgradeReqDocToUniver(doc);
  }else if(reqEditor){
    disposeReqUniver();
    disposeReqSheet();
    if(!keepBody){
      setReqEditorContents(doc.content);
      updateReqDocCount();
      rebuildToc();
    }
  }else{
    disposeReqUniver();
    disposeReqSheet();
    /* 首次打开：编辑器按需下载，下载完再灌正文（期间用户切走就丢弃结果） */
    setReqDocHydrating(true);
    ensureEditor().then(function(ed){
      setReqDocHydrating(false);
      if(!ed || editingDocId !== id) return;
      setReqEditorContents(doc.content);
      updateReqDocCount();
      rebuildToc();
      applyReqDocReadOnly(reqDocReadOnly);
    }).catch(function(ex){
      setReqDocHydrating(false);
      toast(ex.message || "编辑器加载失败", "bad");
    });
  }
  reqDocDirty = false;
  refreshReqDocSavedText();
  /* 正文换人了：目录要跟着换（重建前先清掉旧的高亮） */
  tocActive = null;
  if(!keepBody) rebuildToc();
  applyReqDocReadOnly(reqDocReadOnly);
}
function fillReqDocProjectSelect(selected){
  var sel = $("reqDocProject");
  if(!sel) return;
  var cur = selected === undefined ? sel.value : selected;
  var list = rt.reqList.filter(function(r){ return !r.archivedAt || r.id === cur; });
  sel.innerHTML = '<option value="">选择项目</option>' + projectOptionsHTML(list, cur);
  if(cur) sel.value = cur;
}
var reqDocCountTimer = null;
/* ---------- 保存状态与自动保存 ----------
   平时只显示「已自动保存 · 14:32」，不占一个按钮；只在失败/冲突时把按钮递出来。
   自动保存 final=false，内联图片转存仍留给手动保存/关闭时的 final=true。 */
var REQ_DOC_AUTOSAVE_DELAY = 2500;
/* 连续输入时防抖会一直被推迟：最长 12s 强制落一次库 */
var REQ_DOC_AUTOSAVE_MAX = 12000;
function reqDocSavedClock(ts){
  var d = new Date(ts || Date.now());
  var p = function(n){ return (n < 10 ? "0" : "") + n; };
  var hm = p(d.getHours()) + ":" + p(d.getMinutes());
  var now = new Date();
  if(d.toDateString() !== now.toDateString()) hm = (d.getMonth() + 1) + "-" + d.getDate() + " " + hm;
  return hm;
}
function reqDocSaveStateLabel(){
  switch(reqDocSaveState){
    case "saved":
      return "已自动保存 · " + reqDocSavedClock(reqDocLastSavedTs);
    case "typing": return "有未保存的修改";
    case "restored": return "草稿已恢复 · 未保存到服务器";
    case "saving": return "保存中…";
    case "error": return "自动保存失败 · 自动重试中";
    case "offline": return "网络断开 · 恢复后自动保存";
    case "conflict": return "有他人修改 · 你的内容未覆盖";
    case "noTitle": return "填写标题后自动保存";
    case "readonly": return "只读 · 你对该项目只有查看权限";
    case "new": return "尚未保存";
    case "idle":
    default:
      return editingMeta.updatedAt ? "最后保存 " + fmtTs(editingMeta.updatedAt) : "尚未保存";
  }
}
function reqDocSaveBtnPlan(){
  if(reqDocReadOnly) return { show: false };
  if(reqDocSaveState === "conflict") return { show: true, label: "查看最新内容" };
  if(reqDocSaveState === "error" || reqDocSaveState === "offline") return { show: true, label: "重试保存" };
  /* 草稿恢复后不会自动保存：把保存按钮递出来，由用户确认内容后再落库 */
  if(reqDocSaveState === "restored") return { show: true, label: "保存" };
  if(reqDocSaveState === "noTitle" || reqDocSaveState === "new") return { show: true, label: "保存" };
  return { show: false };
}
function renderReqDocSaveState(){
  var el = $("reqDocSaved");
  if(el){
    el.classList.remove("is-saved", "is-dirty", "is-bad", "is-saving");
    if(reqDocSaveState === "error" || reqDocSaveState === "conflict") el.classList.add("is-bad");
    else if(reqDocSaveState === "saving") el.classList.add("is-saving");
    else if(reqDocSaveState === "saved" || reqDocSaveState === "readonly" || reqDocSaveState === "idle") el.classList.add("is-saved");
    else el.classList.add("is-dirty");
    el.textContent = reqDocSaveStateLabel();
  }
  var btn = $("reqDocSave");
  if(btn){
    var plan = reqDocSaveBtnPlan();
    btn.hidden = !plan.show;
    btn.textContent = plan.show ? plan.label : "保存";
  }
}
function setReqDocSaveState(state){
  reqDocSaveState = state;
  renderReqDocSaveState();
}
function clearReqDocAutoTimers(){
  if(reqDocAutoTimer){ clearTimeout(reqDocAutoTimer); reqDocAutoTimer = null; }
  if(reqDocAutoHardTimer){ clearTimeout(reqDocAutoHardTimer); reqDocAutoHardTimer = null; }
  if(reqDocAutoRetryTimer){ clearTimeout(reqDocAutoRetryTimer); reqDocAutoRetryTimer = null; }
}
function scheduleReqDocAutoSave(delay){
  if(reqDocReadOnly || reqDocAutoBlocked || !editingDocId) return;
  if(reqDocAutoTimer) clearTimeout(reqDocAutoTimer);
  reqDocAutoTimer = setTimeout(function(){
    reqDocAutoTimer = null;
    runReqDocAutoSave();
  }, delay === undefined ? REQ_DOC_AUTOSAVE_DELAY : delay);
  if(!reqDocAutoHardTimer){
    reqDocAutoHardTimer = setTimeout(function(){
      reqDocAutoHardTimer = null;
      runReqDocAutoSave();
    }, REQ_DOC_AUTOSAVE_MAX);
  }
}
function scheduleReqDocAutoRetry(){
  reqDocAutoRetryDelay = reqDocAutoRetryDelay ? Math.min(reqDocAutoRetryDelay * 2, 30000) : 5000;
  if(reqDocAutoRetryTimer) clearTimeout(reqDocAutoRetryTimer);
  reqDocAutoRetryTimer = setTimeout(function(){
    reqDocAutoRetryTimer = null;
    if(reqDocDirty && !reqDocAutoBlocked && !reqDocReadOnly) runReqDocAutoSave();
  }, reqDocAutoRetryDelay);
}
function runReqDocAutoSave(){
  if(reqDocReadOnly || reqDocAutoBlocked || reqDocSaving) return;
  if(reqDocAutoHardTimer){ clearTimeout(reqDocAutoHardTimer); reqDocAutoHardTimer = null; }
  if(!editingDocId || !reqDocDirty) return;
  /* 草稿恢复确认框还开着：先别落库，用户还没决定用哪一版 */
  if(reqDocDraftPromptDocId === editingDocId) return;
  if(!navigator.onLine){ setReqDocSaveState("offline"); return; }
  if(reqDocAutoRetryTimer){ clearTimeout(reqDocAutoRetryTimer); reqDocAutoRetryTimer = null; }
  saveReqDoc({ autosave: true });
}
function bindReqDocNetWatch(){
  if(reqDocNetBound) return;
  reqDocNetBound = true;
  window.addEventListener("online", function(){
    var st = rrdInline;
    if(st && st.offline && st.dirty && !st.conflict && !st.saving){
      st.offline = false;
      st.autoRetryDelay = 0;
      rrdInlineAutoSave();
    }
    if(!editingDocId || reqDocReadOnly) return;
    if(reqDocSaveState === "offline" || reqDocSaveState === "error"){
      reqDocAutoRetryDelay = 0;
      setReqDocSaveState("typing");
      scheduleReqDocAutoSave(300);
    }
  });
  window.addEventListener("offline", function(){
    var st = rrdInline;
    if(st && st.dirty && !st.conflict){ st.offline = true; rrdInlineRenderState(); }
    if(!editingDocId || reqDocReadOnly) return;
    if(reqDocDirty || reqDocSaving) setReqDocSaveState("offline");
  });
}
function markReqDocDirty(){
  if(reqDocReadOnly) return;
  /* 字数统计要遍历全文，按键期间合并到停顿后再算 */
  if(reqDocCountTimer) clearTimeout(reqDocCountTimer);
  reqDocCountTimer = setTimeout(function(){ reqDocCountTimer = null; updateReqDocCount(); }, 300);
  reqDocDirty = true;
  if(!reqDocAutoBlocked && reqDocSaveState !== "offline") setReqDocSaveState("typing");
  scheduleReqDocAutoSave();
  scheduleDraftSave();
}
function reqDocPlainText(){
  if(isMarkdownDoc()) return $("reqDocMdCanvas") ? $("reqDocMdCanvas").value : "";
  if(isUniverDoc()) return reqUniverView ? snapshotToText(reqUniverView.getSnapshot()) : "";
  if(isSheetDoc()) return reqSheetView ? sheetSnapshotText(reqSheetView.getSnapshot()) : "";
  return reqEditor ? reqEditor.getText() : "";
}
function updateReqDocCount(){
  var el = $("reqDocCount");
  if(!el) return;
  var n = reqDocPlainText().replace(/\s+/g, "").length;
  el.textContent = n ? (n + " 字") : "";
  /* 空文档没有字数：连前面的间隔点一起收掉，别让「· 文档信息」悬着 */
  var sep = el.nextElementSibling;
  if(sep && sep.classList.contains("reqdoc-docmeta-sep")) sep.hidden = !n;
}
/* 代码块语言：只写 class，不做语法高亮；阅读页/分享页按 class 显示标签。
   语言目录与 Univer 编辑器共用 code-view.js，避免两套表走岔。 */
var REQ_CODE_LANGS = CODE_LANGS;
function reqCodeLangName(v){
  return codeLangName(v);
}
function reqCodeLangOf(pre){
  if(!pre) return "";
  var code = pre.querySelector("code");
  var m = String(pre.className || "").match(/(?:^|\s)language-([A-Za-z0-9_+#.-]+)/)
    || String(code && code.className || "").match(/(?:^|\s)language-([A-Za-z0-9_+#.-]+)/);
  return m ? m[1].toLowerCase() : "";
}
function applyReqCodeLang(pre, lang){
  if(!pre) return;
  var code = pre.querySelector("code");
  [pre, code].forEach(function(el){
    if(!el) return;
    el.className = String(el.className || "").split(/\s+/).filter(function(c){
      return c && !/^language-/.test(c);
    }).join(" ");
  });
  if(lang){
    if(pre.classList) pre.classList.add("language-" + lang);
    if(code && code.classList) code.classList.add("language-" + lang);
  }
  markReqDocDirty();
  scheduleDraftSave();
  hideReqCodeChip();
  toast(lang ? ("代码块语言：" + reqCodeLangName(lang)) : "代码块已改为纯文本", "fs");
}
var reqCodeMenuEl = null;
function closeReqCodeMenu(){
  if(reqCodeMenuEl && reqCodeMenuEl.parentNode) reqCodeMenuEl.parentNode.removeChild(reqCodeMenuEl);
  reqCodeMenuEl = null;
}
/* 改当前代码块的语言：语言表对齐飞书全量，顶部搜索框过滤，当前语言打勾 */
function openReqCodeLangMenu(x, y, pre){
  closeReqCodeMenu();
  var menu = document.createElement("div");
  menu.className = "menu req-code-lang-menu";
  menu.setAttribute("role", "menu");
  var cur = reqCodeLangOf(pre);
  menu.innerHTML = '<div class="menu-title">代码块语言</div>'
    + '<label class="req-code-search"><span class="req-code-search-ic">' + icon("search", 13) + '</span>'
    + '<input type="text" placeholder="搜索语言" aria-label="搜索语言" autocomplete="off"></label>'
    + '<div class="req-code-list" role="presentation"></div>';
  var list = menu.querySelector(".req-code-list");
  function render(filter){
    var f = String(filter || "").trim().toLowerCase();
    var rows = REQ_CODE_LANGS.filter(function(l){
      return !f || l.name.toLowerCase().indexOf(f) >= 0 || l.v.indexOf(f) >= 0;
    });
    list.innerHTML = rows.length ? rows.map(function(l){
      var on = l.v === cur;
      return '<button type="button" class="menu-item' + (on ? " on" : "") + '" role="menuitemradio" aria-checked="' + (on ? "true" : "false") + '" data-req-lang="' + l.v + '">'
        + '<span>' + l.name + '</span>' + (on ? icon("check", 12) : "") + '</button>';
    }).join("") : '<div class="req-code-empty">没有匹配的语言</div>';
  }
  render("");
  document.body.appendChild(menu);
  var w = menu.offsetWidth, h = menu.offsetHeight;
  var left = Math.max(8, Math.min(x - w, window.innerWidth - w - 8));
  var top = Math.max(8, Math.min(y + 4, window.innerHeight - h - 8));
  menu.style.position = "fixed";
  menu.style.left = left + "px";
  menu.style.top = top + "px";
  menu.style.zIndex = "150";
  reqCodeMenuEl = menu;
  var onEl = list.querySelector(".menu-item.on");
  if(onEl){
    var lr = list.getBoundingClientRect(), rr = onEl.getBoundingClientRect();
    if(rr.top < lr.top || rr.bottom > lr.bottom) list.scrollTop += Math.round(rr.top - lr.top - 8);
  }
  var input = menu.querySelector("input");
  input.addEventListener("input", function(){ render(input.value); });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-req-lang]");
    if(!b) return;
    applyReqCodeLang(pre, b.getAttribute("data-req-lang"));
    closeReqCodeMenu();
  });
  setTimeout(function(){ try{ input.focus({ preventScroll: true }); }catch(e){ /* 忽略 */ } }, 0);
}
var reqCodeChipEl = null;
var reqCodeChipPre = null;
function hideReqCodeChip(){
  if(reqCodeChipEl) reqCodeChipEl.hidden = true;
  reqCodeChipPre = null;
}
/* 点进代码块时在块右上角显示语言标签，点标签即可改 */
function showReqCodeChip(root, pre){
  if(reqDocReadOnly || !pre) return;
  if(!reqCodeChipEl){
    reqCodeChipEl = document.createElement("button");
    reqCodeChipEl.type = "button";
    reqCodeChipEl.className = "req-code-lang-chip";
    reqCodeChipEl.setAttribute("aria-label", "设置代码块语言");
    document.body.appendChild(reqCodeChipEl);
    reqCodeChipEl.addEventListener("click", function(e){
      e.preventDefault();
      e.stopPropagation();
      if(!reqCodeChipPre) return;
      var r = reqCodeChipEl.getBoundingClientRect();
      openReqCodeLangMenu(r.right, r.bottom, reqCodeChipPre);
    });
  }
  reqCodeChipPre = pre;
  reqCodeChipEl.textContent = reqCodeLangName(reqCodeLangOf(pre));
  reqCodeChipEl.hidden = false;
  /* 贴在代码块右上角的外侧：pre 没有上内边距，放进去会盖住第一行代码 */
  var base = root && root.frame ? root.frame.getBoundingClientRect() : { left: 0, top: 0 };
  var rect = pre.getBoundingClientRect();
  var w = reqCodeChipEl.offsetWidth || 56;
  var left = base.left + rect.right - w;
  var top = base.top + rect.top - 24;
  reqCodeChipEl.style.left = Math.round(Math.max(8, Math.min(left, window.innerWidth - w - 8))) + "px";
  reqCodeChipEl.style.top = Math.round(Math.max(8, top)) + "px";
}
function openReqDocCodeMenu(){
  if(reqDocReadOnly){ toast("你对该文档没有编辑权限", "warn"); return; }
  /* 与飞书/企微一致：按钮直接落纯文本代码块，语言在块头部条里再换，不再先选语言 */
  insertReqDocCodeBlock("");
}
/* 插入代码块：选中文字时直接包成 <pre><code>，否则插入空块等用户粘贴 */
function insertReqDocCodeBlock(lang){
  if(reqDocReadOnly){ toast("你对该文档没有编辑权限", "warn"); return; }
  if(!reqEditor){ toast("编辑器还没准备好，请稍后再试", "warn"); return; }
  var picked = "";
  try{
    var root = rdaEditorRoot();
    var win = root ? root.win : window;
    var sel = win.getSelection();
    if(sel && !sel.isCollapsed && root && root.node.contains(sel.anchorNode)){
      picked = String(sel).replace(/\u200b/g, "");
    }
  }catch(e){ picked = ""; }
  var cls = lang ? ' class="language-' + esc(lang) + '"' : "";
  var html = '<pre' + cls + '><code' + cls + '>' + (picked ? esc(picked) : "<br>") + '</code></pre><p><br></p>';
  try{
    reqEditor.insertHTML(html, true, true, true);
  }catch(e){
    toast("插入代码块失败，请重试", "bad");
    return;
  }
  markReqDocDirty();
  scheduleDraftSave();
  scheduleTocRebuild();
  var tail = lang ? "（" + reqCodeLangName(lang) + "）" : "";
  toast(picked ? "已把选中文字包成代码块" + tail : "已插入代码块" + tail + "，可在其中粘贴代码", "fs");
}
function copyReqDoc(){
  var text = reqDocPlainText().trim();
  if(!text){ toast("正文是空的，没有可复制的内容", "warn"); return; }
  var ok = function(){ toast("已复制全文（" + text.length + " 字）", "fs"); };
  var fail = function(){
    /* 降级：选中正文后走 execCommand */
    var area = reqEditor && reqEditor.core ? reqEditor.core.getFrameElement && reqEditor.core.getFrameElement() : null;
    try{
      if(navigator.clipboard && navigator.clipboard.writeText){
        toast("复制失败，请手动选中后按 Ctrl+C", "warn");
      }else{
        toast("当前浏览器不支持一键复制，请手动选中后按 Ctrl+C", "warn");
      }
    }catch(e){ toast("复制失败，请手动选中后按 Ctrl+C", "warn"); }
  };
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(ok).catch(fail);
  }else{
    fail();
  }
}
var tocItems = [];
var tocCollapsed = {};
var tocActive = null;
var tocBuildTimer = null;

/* ---------- 文档评论 ---------- */

var reqDocCommentQuote = null;
var reqDocLatestSel = null;
var reqDocReplyTo = null;
/* 点击按钮会收走选区，所以先把正文内的最近一次选区存下来再取用 */
function rememberReqDocSelection(ev){
  /* 表格没有文本选区：记录当前单元格引用，供「引用选中」写成可定位的批注 */
  if(isSheetDoc()){
    var current = reqSheetView && typeof reqSheetView.getSelectionRef === "function" ? reqSheetView.getSelectionRef() : null;
    if(current) reqDocLatestSel = current;
    return;
  }
  /* Univer 是画布排版，window.getSelection 拿不到正文；改问编辑器的选区服务。
     只处理画布内的鼠标/键盘事件：getSelection 会序列化快照，频繁触发代价高 */
  if(isUniverDoc()){
    if(ev && ev.target && ev.target.nodeType === 1
      && !reqDocCanvasAreaOf(ev.target) && ev.target !== document.body
      && !(reqDocSelbar && reqDocSelbar.contains(ev.target))) return;
    var us = reqUniverView && typeof reqUniverView.getSelection === "function" ? reqUniverView.getSelection() : null;
    if(us) reqDocLatestSel = us.text.slice(0, 500);
    return;
  }
  var sel = window.getSelection();
  if(!sel || !sel.rangeCount) return;
  var page = $("reqDocEditPage");
  if(!page || page.hidden) return;
  var anchor = sel.anchorNode;
  if(!anchor || !page.contains(anchor)) return;
  var text = sel.toString().replace(/\s+/g, " ").trim();
  reqDocLatestSel = text ? text.slice(0, 500) : null;
}
function setReqDocCommentQuote(text){
  reqDocCommentQuote = text || null;
  var chip = $("reqDocCommentQuoteChip");
  var txt = $("reqDocCommentQuoteText");
  if(chip) chip.hidden = !reqDocCommentQuote;
  if(txt) txt.textContent = reqDocCommentQuote || "";
}
function quoteReqDocSelection(){
  if(isUniverDoc()){
    var us = reqUniverView && typeof reqUniverView.getSelection === "function" ? reqUniverView.getSelection() : null;
    var utext = us ? us.text : reqDocLatestSel;
    if(!utext){ toast("先在正文中选中内容，再点「引用选中」", "warn"); return; }
    setReqDocCommentQuote(utext);
    toast("已引用选中内容", "fs");
    return;
  }
  if(!reqDocLatestSel){
    toast(isSheetDoc() ? "先在表格中选中单元格，再点「引用选中」" : "先在正文中选中要引用的内容，再点「引用选中」", "warn");
    return;
  }
  setReqDocCommentQuote(reqDocLatestSel);
  toast(isSheetDoc() ? "已引用单元格 " + reqDocLatestSel : "已引用选中内容", "fs");
}

/* ---------- 编辑器画布：选区浮条 / 右键菜单 / ⌘⌥M 评论 ---------- */

var reqDocSelbar = null;
var reqDocSelSnap = null;
var reqDocCanvasMenu = null;
var reqDocCanvasPointer = null;
var reqDocCanvasBound = false;
/* 右键菜单作用到的 Univer 实例与可写状态：整页画布是 reqUniverView，
   阅读页就地编辑的画布是 rrdInline.view；打开菜单时定下来，点菜单时照它执行 */
var reqDocCanvasMenuView = null;
var reqDocCanvasMenuEditable = false;
/* 「插入多行…/插入多列…」的数量面板：菜单内换页，填完数量再落命令 */
var reqDocTblPanel = null;
/* 打开菜单时的入参：换页回来还要按同样的来源重画 */
var reqDocCanvasMenuOpts = null;

/* 选区动作的作用面：整页编辑打开时以整页为准，阅读页的就地实例可能还留在内存里 */
function reqDocSelInReader(){
  var page = $("reqDocEditPage");
  if(page && !page.hidden) return false;
  return !!rrdInline;
}
/* 浮条作用的编辑面：整页编辑用 reqUniverView，阅读页就地编辑用 rrdInline.view。
   两者动作、命令一致，只有评论 / 链接 / 引用的落点不同 */
function reqDocSelView(){
  if(!reqDocSelInReader() && reqUniverView) return reqUniverView;
  if(rrdInline && rrdInline.view) return rrdInline.view;
  return reqUniverView;
}
function reqDocSelEditable(){
  if(roleReadOnly()) return false;
  if(reqDocSelInReader()){
    /* 新阅读的富文本格式由 Vditor 自己的工具条负责；浮条只留评论 / AI / 链接 / 引用 */
    if(rrdInline.format === "markdown") return false;
    return true;
  }
  return !reqDocReadOnly;
}
/* Markdown 能表达的格式放进选区浮条：与 Vditor 工具条同一个命令口，不另造一套 */
function rrdVditorSelFormatOk(){
  return !!(rrdInline && rrdInline.format === "markdown" && rrdInline.view
    && rrdInline.view.kind === "vditor" && !roleReadOnly());
}
/* Markdown 选区当前的字号 / 颜色：Vditor 的样式是「属性名 → 值」 */
function rrdVditorInlineFmt(){
  var view = reqDocSelView();
  if(!view || view.kind !== "vditor" || typeof view.getInlineStyle !== "function") return null;
  var st = null;
  try{ st = view.getInlineStyle() || null; }catch(e){ st = null; }
  if(!st) return null;
  var out = {};
  var pt = parseFloat(st["font-size"] || "");
  if(isFinite(pt)) out.fontSize = pt;
  if(st.color) out.color = st.color;
  if(String(st["text-decoration"] || "").indexOf("underline") >= 0) out.underline = true;
  if(st["background-color"]) out.hl = st["background-color"];
  return out;
}
function reqDocSelCanComment(){
  return reqDocSelInReader() ? rrdCanComment : reqDocCanComment;
}
/* Markdown 就地编辑没有富文本格式组，但 AI 处理选中文字仍可用（写回走 Vditor 适配层） */
function reqDocSelAiOk(){
  if(reqDocSelEditable()) return true;
  return !!(rrdInline && rrdInline.format === "markdown" && rrdInline.view);
}

function reqDocSelbarEl(){
  if(reqDocSelbar) return reqDocSelbar;
  var b = document.createElement("div");
  b.className = "rde-selbar";
  b.id = "rdeSelbar";
  b.hidden = true;
  b.setAttribute("role", "toolbar");
  b.setAttribute("aria-label", "选中文字操作");
  b.addEventListener("mousedown", function(e){ e.preventDefault(); });
  b.addEventListener("click", function(e){
    var swatch = e.target.closest("[data-rde-color]");
    if(swatch){ reqDocSelApply("color", swatch.getAttribute("data-rde-color")); return; }
    var hl = e.target.closest("[data-rde-hl]");
    if(hl){ reqDocSelApply("hl", hl.getAttribute("data-rde-hl")); return; }
    var style = e.target.closest("[data-rde-style]");
    if(style){ reqDocSelApply("style", style.getAttribute("data-rde-style")); return; }
    var font = e.target.closest("[data-rde-font]");
    if(font){ reqDocSelApply("font", font.getAttribute("data-rde-font")); return; }
    var size = e.target.closest("[data-rde-size]");
    if(size){ reqDocSelApply("size", size.getAttribute("data-rde-size")); return; }
    var btn = e.target.closest("[data-rde-act]");
    if(!btn) return;
    var act = btn.getAttribute("data-rde-act");
    if(act === "style" || act === "color" || act === "hl" || act === "font" || act === "size"){ toggleReqDocSelPop(act, btn); return; }
    var snap = reqDocSelSnap;
    reqDocSelHide();
    if(snap) reqDocRunSelAct(act, snap);
  });
  document.body.appendChild(b);
  reqDocSelbar = b;
  return b;
}
function closeReqDocSelPops(){
  if(!reqDocSelbar) return;
  var pops = reqDocSelbar.querySelectorAll("[data-rde-pop]");
  for(var i = 0; i < pops.length; i++) pops[i].hidden = true;
}
/* 样式 / 颜色 / 高亮是浮条内的二级菜单：浮条不收起，选区保持住，方便连续调整 */
function toggleReqDocSelPop(kind, anchorBtn){
  var b = reqDocSelbarEl();
  var target = b.querySelector('[data-rde-pop="' + kind + '"]');
  if(!target) return;
  var show = target.hidden;
  closeReqDocSelPops();
  if(!show) return;
  target.hidden = false;
  target.classList.remove("is-up");
  var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var barRect = b.getBoundingClientRect();
  var btnRect = anchorBtn.getBoundingClientRect();
  /* 弹层是视口固定定位：窄屏浮条可横滑（overflow:auto），绝对定位挂在浮条里会被裁掉 */
  target.style.maxHeight = "";
  var pw = target.offsetWidth || 116;
  target.style.left = Math.round(Math.max(8, Math.min(btnRect.left, vw - pw - 8))) + "px";
  /* 先按「下方更宽裕」优先；上下都放不下时贴最近一侧并限高滚动，避免顶到视口外 */
  var h = target.offsetHeight;
  var below = vh - barRect.bottom - 10;
  var above = barRect.top - 10;
  var up = below < h && above >= below;
  var avail = up ? above : below;
  var mh = Math.min(h, Math.max(96, avail));
  if(mh < h) target.style.maxHeight = mh + "px";
  var top = up ? Math.max(8, barRect.top - 6 - mh) : Math.min(vh - mh - 8, barRect.bottom + 6);
  target.style.top = Math.round(Math.max(8, top)) + "px";
  target.classList.toggle("is-up", up);
}
function reqDocSelApply(kind, value){
  var snap = reqDocSelSnap;
  if(!snap || !snap.text) return;
  /* 字号 / 颜色 / 高亮在 Markdown 面也可用：走 Vditor 的样式接口，与工具条同一个口 */
  if(kind === "size" || kind === "color" || kind === "hl"){
    if(!reqDocSelEditable() && !rrdVditorSelFormatOk()) return;
  }else if(!reqDocSelEditable()) return;
  closeReqDocSelPops();
  reqDocRunSelAct(kind, snap, value);
}
function reqDocSelIconBtn(act, ic, title, on){
  return '<button type="button" class="rde-ib' + (on ? " is-on" : "") + '" data-rde-act="' + act + '" title="' + title
    + '" aria-label="' + title + '" aria-pressed="' + (on ? "true" : "false") + '"><span class="ic">' + icon(ic, 15) + '</span></button>';
}
var REQ_DOC_TEXT_COLORS = [
  { label: "默认", value: "", sw: "#101828" },
  { label: "红", value: "#D92D20", sw: "#D92D20" },
  { label: "橙", value: "#DC6803", sw: "#DC6803" },
  { label: "绿", value: "#067647", sw: "#067647" },
  { label: "蓝", value: "#175CD3", sw: "#175CD3" },
  { label: "紫", value: "#5925DC", sw: "#5925DC" },
  { label: "灰", value: "#475467", sw: "#475467" }
];
var REQ_DOC_HL_COLORS = [
  { label: "黄", value: "#FEF0C7", sw: "#FEF0C7" },
  { label: "蓝", value: "#D1E9FF", sw: "#D1E9FF" },
  { label: "绿", value: "#D1FADF", sw: "#D1FADF" },
  { label: "粉", value: "#FCE7F6", sw: "#FCE7F6" },
  { label: "灰", value: "#F2F4F7", sw: "#F2F4F7" },
  { label: "无", value: "", sw: "" }
];
/* 字体族：空值表示跟随文档主题默认字体栈；下拉里用自身字体渲染，方便直接看效果 */
var REQ_DOC_FONT_FAMILIES = [
  { label: "默认", value: "" },
  { label: "微软雅黑", short: "雅黑", value: '"Microsoft YaHei", "PingFang SC", "Helvetica Neue", Arial, sans-serif' },
  { label: "宋体", value: 'SimSun, "Songti SC", "Noto Serif SC", serif' },
  { label: "黑体", value: 'SimHei, "Heiti SC", "Noto Sans SC", sans-serif' },
  { label: "楷体", value: 'KaiTi, "Kaiti SC", STKaiti, serif' },
  { label: "Arial", value: 'Arial, Helvetica, sans-serif' },
  { label: "Times New Roman", short: "Times", value: '"Times New Roman", Times, serif' },
  { label: "Courier New", short: "Courier", value: '"Courier New", Consolas, monospace' }
];
/* 字号档位（pt）；「默认」档位取编辑器主题常量，不在这里写死 */
var REQ_DOC_FONT_SIZES = [9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32];
function reqDocPtText(pt){
  return String(Math.round(pt * 100) / 100);
}
function reqDocFontLabel(fmt, defs){
  var cur = fmt && fmt.fontFamily ? fmt.fontFamily : "";
  if(!cur || (defs && cur === defs.fontFamily)) return "默认";
  for(var i = 0; i < REQ_DOC_FONT_FAMILIES.length; i++){
    if(REQ_DOC_FONT_FAMILIES[i].value === cur) return REQ_DOC_FONT_FAMILIES[i].short || REQ_DOC_FONT_FAMILIES[i].label;
  }
  return "字体";
}
function reqDocFontSizeLabel(fmt){
  if(!fmt || typeof fmt.fontSize !== "number") return "默认";
  return reqDocPtText(fmt.fontSize);
}
function reqDocSelSwatchHTML(list, kind, cur){
  return list.map(function(c){
    var none = !c.value && kind === "hl";
    var on = !!(cur && c.value && String(cur).toLowerCase() === String(c.value).toLowerCase());
    return '<button type="button" class="rde-swatch' + (none ? " is-none" : "") + '" role="menuitemradio"'
      + ' aria-checked="' + (on ? "true" : "false") + '" data-rde-' + kind + '="' + c.value + '" title="' + c.label + '" aria-label="' + c.label + '"'
      + (c.sw ? ' style="--sw:' + c.sw + '"' : "") + '></button>';
  }).join("");
}
function reqDocSelFontPopHTML(fmt, defs){
  var cur = fmt && fmt.fontFamily ? fmt.fontFamily : "";
  if(cur && defs && cur === defs.fontFamily) cur = "";
  var items = REQ_DOC_FONT_FAMILIES.map(function(f){
    return '<button type="button" role="menuitemradio" aria-checked="' + (cur === f.value ? "true" : "false")
      + '" data-rde-font="' + esc(f.value) + '"'
      + (f.value ? ' style="font-family:' + esc(f.value) + '"' : "") + '>' + esc(f.label) + '</button>';
  }).join("");
  return '<div class="rde-pop rde-fontpop" data-rde-pop="font" role="menu" aria-label="字体" hidden>' + items + '</div>';
}
function reqDocSelSizePopHTML(fmt, defs, plain){
  var cur = fmt && typeof fmt.fontSize === "number" ? fmt.fontSize : null;
  var defPt = defs && typeof defs.fontSize === "number" ? defs.fontSize : null;
  var at = function(v){ return cur != null && Math.abs(cur - v) < 0.01 ? "true" : "false"; };
  var items = "";
  if(plain){
    /* Markdown 没有主题默认档：「默认」= 不写 font-size */
    items += '<button type="button" role="menuitemradio" aria-checked="' + (cur == null ? "true" : "false")
      + '" data-rde-size="" title="不设置字号">默认</button>';
  }else if(defPt != null){
    /* 正文未显式写 fs 时 cur 为 null，等同默认 */
    items += '<button type="button" role="menuitemradio" aria-checked="' + (cur == null ? "true" : at(defPt))
      + '" data-rde-size="' + defPt + '" title="默认正文 ' + reqDocPtText(defPt) + ' pt">默认</button>';
  }
  REQ_DOC_FONT_SIZES.forEach(function(v){
    if(defPt != null && Math.abs(v - defPt) < 0.01) return;
    items += '<button type="button" role="menuitemradio" aria-checked="' + at(v)
      + '" data-rde-size="' + v + '">' + reqDocPtText(v) + '</button>';
  });
  return '<div class="rde-pop rde-sizepop" data-rde-pop="size" role="menu" aria-label="字号" hidden>' + items + '</div>';
}
function reqDocSelPopsHTML(fmt, defs, opt){
  opt = opt || {};
  var cur = opt.color || "";
  var curHl = opt.hl || "";
  var style = fmt && typeof fmt.namedStyle === "number" ? fmt.namedStyle : 1;
  var styleBtn = function(value, label){
    return '<button type="button" role="menuitemradio" aria-checked="' + (style === value ? "true" : "false")
      + '" data-rde-style="' + value + '">' + label + '</button>';
  };
  return '<div class="rde-pop rde-stylepop" data-rde-pop="style" role="menu" aria-label="文字样式" hidden>'
      + styleBtn(1, "正文") + styleBtn(4, "标题 1") + styleBtn(5, "标题 2") + styleBtn(6, "标题 3")
      + '</div>'
    + reqDocSelFontPopHTML(fmt, defs)
    + reqDocSelSizePopHTML(fmt, defs, opt.plain)
    + '<div class="rde-pop rde-palette" data-rde-pop="color" role="menu" aria-label="文字颜色" hidden>'
      + reqDocSelSwatchHTML(REQ_DOC_TEXT_COLORS, "color", cur) + '</div>'
    + '<div class="rde-pop rde-palette" data-rde-pop="hl" role="menu" aria-label="背景高亮" hidden>'
      + reqDocSelSwatchHTML(REQ_DOC_HL_COLORS, "hl", curHl) + '</div>';
}
function reqDocSelbarHTML(){
  var view = reqDocSelView();
  var isMd = rrdVditorSelFormatOk();
  var fmt = null, defs = null;
  if(isMd){
    /* Markdown 面的字号 / 颜色由 Vditor 的样式接口给出 */
    fmt = rrdVditorInlineFmt();
  }else{
    fmt = view && typeof view.getInlineFormat === "function" && reqDocSelSnap
      ? view.getInlineFormat(reqDocSelSnap) : null;
    defs = view && typeof view.getTextDefaults === "function"
      ? view.getTextDefaults() : null;
  }
  var fontLabel = reqDocFontLabel(fmt, defs);
  var sizeLabel = reqDocFontSizeLabel(fmt);
  var html = "";
  if(reqDocSelEditable()){
    html += '<span class="rde-grp">'
      + '<button type="button" class="rde-ib rde-ib-wide" data-rde-act="style" title="文字样式" aria-label="文字样式" aria-haspopup="menu">T'
      + icon("caretDown", 9) + '</button>'
      + '<button type="button" class="rde-pickbtn" data-rde-act="font" title="字体：' + esc(fontLabel) + '" aria-label="字体" aria-haspopup="menu">'
      + '<span class="rde-pick-label">' + esc(fontLabel) + '</span>' + icon("caretDown", 9) + '</button>'
      + '<button type="button" class="rde-pickbtn" data-rde-act="size" title="字号：' + esc(sizeLabel) + ' pt" aria-label="字号" aria-haspopup="menu">'
      + '<span class="rde-pick-label">' + esc(sizeLabel) + '</span>' + icon("caretDown", 9) + '</button>'
      + '</span><span class="rde-sep"></span>'
      + '<span class="rde-grp">'
      + reqDocSelIconBtn("bold", "bold", "加粗", fmt && fmt.bold)
      + reqDocSelIconBtn("italic", "italic", "斜体", fmt && fmt.italic)
      + reqDocSelIconBtn("underline", "underline", "下划线", fmt && fmt.underline)
      + reqDocSelIconBtn("strike", "strike", "删除线", fmt && fmt.strike)
      + reqDocSelIconBtn("code", "codeInline", "行内代码", fmt && fmt.mono)
      + '</span><span class="rde-sep"></span>'
      + '<span class="rde-grp">'
      + '<button type="button" class="rde-ib" data-rde-act="color" title="文字颜色" aria-label="文字颜色" aria-haspopup="menu"><span class="rde-glyph-color">A</span></button>'
      + '<button type="button" class="rde-ib" data-rde-act="hl" title="背景高亮" aria-label="背景高亮" aria-haspopup="menu"><span class="rde-glyph-hl"></span></button>'
      + reqDocSelIconBtn("clear", "eraser", "清除格式")
      + '</span><span class="rde-sep"></span>'
      + '<span class="rde-grp">'
      + reqDocSelIconBtn("align-left", "alignLeft", "左对齐")
      + reqDocSelIconBtn("align-center", "alignCenter", "居中")
      + reqDocSelIconBtn("align-right", "alignRight", "右对齐")
      + '</span><span class="rde-sep"></span>'
      + reqDocSelIconBtn("addlink", "link", "插入链接");
  }else if(isMd){
    /* Markdown 只保留能无损存回的格式；字号与颜色存成 <span style="…">，与飞书一致 */
    html += '<span class="rde-grp">'
      + '<button type="button" class="rde-pickbtn" data-rde-act="size" title="字号：' + esc(sizeLabel) + '" aria-label="字号" aria-haspopup="menu">'
      + '<span class="rde-pick-label">' + esc(sizeLabel) + '</span>' + icon("caretDown", 9) + '</button>'
      + '<button type="button" class="rde-ib" data-rde-act="color" title="文字颜色" aria-label="文字颜色" aria-haspopup="menu"><span class="rde-glyph-color">A</span></button>'
      + '<button type="button" class="rde-ib" data-rde-act="hl" title="背景高亮" aria-label="背景高亮" aria-haspopup="menu"><span class="rde-glyph-hl"></span></button>'
      + '</span><span class="rde-sep"></span>'
      + '<span class="rde-grp">'
      + reqDocSelIconBtn("bold", "bold", "加粗")
      + reqDocSelIconBtn("italic", "italic", "斜体")
      + reqDocSelIconBtn("underline", "underline", "下划线", fmt && fmt.underline)
      + reqDocSelIconBtn("strike", "strike", "删除线")
      + reqDocSelIconBtn("code", "codeInline", "行内代码")
      + '</span><span class="rde-sep"></span>'
      + reqDocSelIconBtn("clear", "eraser", "清除格式")
      + '<span class="rde-sep"></span>'
      + reqDocSelIconBtn("addlink", "link", "插入链接");
  }
  if(reqDocSelAiOk()){
    if(html) html += '<span class="rde-sep"></span>';
    html += '<button type="button" data-rde-act="ai" class="rda-selbar-ai"><span class="ic">' + icon("ai", 14) + '</span>AI</button>';
  }
  if(reqDocSelCanComment()){
    html += '<button type="button" data-rde-act="comment"><span class="ic">' + icon("comment", 14) + '</span>评论</button>';
  }
  html += '<button type="button" data-rde-act="copy"><span class="ic">' + icon("copy", 14) + '</span>复制</button>';
  html += '<button type="button" data-rde-act="link"><span class="ic">' + icon("link", 14) + '</span>复制链接</button>';
  html += '<button type="button" data-rde-act="quote"><span class="ic">' + icon("quote", 14) + '</span>引用转发</button>';
  html += reqDocSelPopsHTML(fmt, defs, { plain: isMd, color: (fmt && fmt.color) || "", hl: (fmt && fmt.hl) || "" });
  return html;
}
/* 划词 AI 二级菜单：浮条位置会被隐藏，打开前先把锚点记下来 */
var reqDocSelAiEl = null;
var reqDocSelAiSnap = null;
/* 菜单来源：独立编辑页与阅读就地编辑共用同一套菜单，动作落到当前表面 */
var reqDocSelAiRunFn = null;
var reqDocSelbarAnchor = { x: 0, y: 0 };
function reqDocSelAiMenuHTML(){
  var items = RDA_AI_ACTIONS.map(function(a){
    return '<button type="button" class="rda-ai-item" data-rda-ai="' + a.id + '">'
      + '<b>' + esc(a.label) + '</b><small>' + esc(a.desc) + '</small></button>';
  }).join("");
  return '<div class="rda-ai-head"><span class="rda-ai-title">' + icon("ai", 14) + ' AI 处理选中文字</span>'
    + '<span class="rda-ai-sub">只出建议；替换或插入后才进正文</span>'
    + '<button type="button" class="rda-ai-x" data-rda-ai-close="1" aria-label="关闭" title="关闭">' + icon("close", 12) + '</button>'
    + '</div>'
    + '<div class="rda-ai-grid">' + items + '</div>'
    + '<div class="rda-ai-foot">'
    + '<button type="button" class="link-btn" data-rda-ai="custom">提要求</button>'
    + '<button type="button" class="link-btn" data-rda-ai="to_task">提为工作项</button>'
    + '</div>';
}
function reqDocSelAiElEnsure(){
  if(reqDocSelAiEl) return reqDocSelAiEl;
  var el = document.createElement("div");
  el.className = "rda-ai-menu";
  el.hidden = true;
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "AI 处理选中文字");
  el.addEventListener("mousedown", function(e){ e.preventDefault(); });
  el.addEventListener("click", function(e){
    if(e.target.closest("[data-rda-ai-close]")){ reqDocSelAiClose(); return; }
    var btn = e.target.closest("[data-rda-ai]");
    if(!btn) return;
    var act = btn.getAttribute("data-rda-ai");
    var snap = reqDocSelAiSnap;
    var run = reqDocSelAiRunFn || reqDocSelAiRun;
    reqDocSelAiClose();
    run(act, snap);
  });
  el.addEventListener("keydown", function(e){
    if(e.key !== "Escape") return;
    e.preventDefault();
    /* 就地编辑里 Esc 还会触发「放弃修改」确认：菜单开着时只关菜单 */
    e.stopPropagation();
    reqDocSelAiClose();
  });
  document.body.appendChild(el);
  reqDocSelAiEl = el;
  /* 菜单只在编辑器页有 host 级收起；就地编辑等其他面靠这里的全局退出来兜住 */
  document.addEventListener("mousedown", function(e){
    if(!reqDocSelAiEl || reqDocSelAiEl.hidden || reqDocSelAiEl.contains(e.target)) return;
    reqDocSelAiClose();
  }, true);
  /* 菜单自身在窄屏可滚动，滚自己的内容不算离开选区 */
  document.addEventListener("scroll", function(e){
    if(!reqDocSelAiEl || reqDocSelAiEl.hidden || reqDocSelAiEl.contains(e.target)) return;
    reqDocSelAiClose();
  }, true);
  window.addEventListener("resize", function(){
    if(reqDocSelAiEl && !reqDocSelAiEl.hidden) reqDocSelAiClose();
  });
  return el;
}
function reqDocSelAiClose(){
  if(reqDocSelAiEl) reqDocSelAiEl.hidden = true;
  reqDocSelAiSnap = null;
  reqDocSelAiRunFn = null;
}
function reqDocSelAiOpen(snap, x, y, runner){
  if(!snap || !snap.text) return;
  var el = reqDocSelAiElEnsure();
  el.innerHTML = reqDocSelAiMenuHTML();
  reqDocSelAiSnap = snap;
  reqDocSelAiRunFn = typeof runner === "function" ? runner : null;
  el.hidden = false;
  el.style.visibility = "hidden";
  var w = el.offsetWidth || 300, h = el.offsetHeight || 260;
  var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var left = Math.max(8, Math.min(x - w / 2, vw - w - 8));
  var top = y + 6;
  if(top + h > vh - 8) top = Math.max(8, y - h - 44);
  el.style.left = Math.round(left) + "px";
  el.style.top = Math.round(top) + "px";
  el.style.visibility = "";
  var first = el.querySelector("[data-rda-ai]");
  if(first) first.focus({ preventScroll: true });
}
/* 用冻结的选区偏移取上下文，交给既有建议卡；写回只发生在用户点「替换 / 插入」之后 */
function reqDocSelAiRun(act, snap){
  if(!snap || !snap.text || !reqUniverView) return;
  var cap = aiCapability("reqdoc.selection");
  if(cap && cap.available === false){ toast(cap.unavailableReason || "AI 选区处理当前不可用", "warn"); return; }
  var ctx = typeof reqUniverView.getSelectionContext === "function" ? reqUniverView.getSelectionContext(snap) : null;
  if(!ctx){ toast("选中的文字已失效，请重新选中", "warn"); return; }
  rdaSel = {
    kind: "univer", text: ctx.text, start: ctx.start, end: ctx.end,
    before: ctx.before, after: ctx.after, section: ctx.section
  };
  rdaInstruction = "";
  rdaAnchor = { x: reqDocSelbarAnchor.x || window.innerWidth / 2, y: reqDocSelbarAnchor.y || 160 };
  rdaRun(act);
}
/* 就地编辑：同一套动作，写回目标是阅读页的编辑器实例，替换/插入后走就地编辑的脏标记与本机暂存 */
function rrdSelAiRun(act, snap){
  var st = rrdInline;
  if(!snap || !snap.text || !st || !st.view) return;
  var cap = aiCapability("reqdoc.selection");
  if(cap && cap.available === false){ toast(cap.unavailableReason || "AI 选区处理当前不可用", "warn"); return; }
  var view = st.view;
  var ctx = typeof view.getSelectionContext === "function" ? view.getSelectionContext(snap) : null;
  if(!ctx){ toast("选中的文字已失效，请重新选中", "warn"); return; }
  rdaSel = {
    kind: view.kind === "vditor" ? "vditor" : "univer",
    text: ctx.text, start: ctx.start, end: ctx.end,
    before: ctx.before, after: ctx.after, section: ctx.section,
    view: view, inline: true
  };
  rdaInstruction = "";
  rdaAnchor = {
    x: (rrdSelAiPoint && rrdSelAiPoint.x) || window.innerWidth / 2,
    y: (rrdSelAiPoint && rrdSelAiPoint.y) || 160
  };
  rdaRun(act);
}
function reqDocSelHide(){
  if(reqDocSelbar) reqDocSelbar.hidden = true;
  reqDocSelSnap = null;
}
/* 浮条定位用的编辑面：整页编辑是 #reqDocUniverBody，阅读页就地编辑是 .univer-doc-host。
   两者都不可见（预热中的只读编辑器）时返回 null，退回视口夹取 */
function reqDocSelHost(){
  if(rrdInline && rrdInline.view && rrdInline.view.kind === "vditor" && rrdInline.view.el){
    var vr = rrdInline.view.el.getBoundingClientRect();
    if(vr.width > 0) return rrdInline.view.el;
  }
  var host = reqDocCanvasHost();
  if(host && host.getBoundingClientRect().width > 0) return host;
  var hosts = document.querySelectorAll(".univer-doc-host");
  for(var i = 0; i < hosts.length; i++){
    if(hosts[i].getBoundingClientRect().width > 0) return hosts[i];
  }
  return null;
}
function reqDocSelShow(snap, x, y){
  var b = reqDocSelbarEl();
  reqDocSelSnap = snap;
  /* 重建会把二级菜单收起：记住开着哪一项，重建后原样开回来，
     否则选区一刷新，用户刚点开的字号/颜色菜单就没了 */
  var openKind = "";
  var oldPops = b.querySelectorAll("[data-rde-pop]");
  for(var i = 0; i < oldPops.length; i++){
    if(!oldPops[i].hidden){ openKind = oldPops[i].getAttribute("data-rde-pop") || ""; break; }
  }
  b.innerHTML = reqDocSelbarHTML();
  b.hidden = false;
  b.style.visibility = "hidden";
  var w = b.offsetWidth || 240, h = b.offsetHeight || 34;
  var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var view = reqDocSelView();
  var rect = view && typeof view.getCaretRect === "function" ? view.getCaretRect() : null;
  var ax = rect ? rect.left : x;
  var ay = rect ? rect.top : y;
  /* 夹在编辑面内：选区靠左时浮条不该飘到左侧导航上（原先按视口夹，会贴到视口左缘） */
  var lo = 8, hi = vw - w - 8;
  var host = reqDocSelHost();
  if(host){
    var hr = host.getBoundingClientRect();
    lo = Math.max(lo, Math.round(hr.left) + 8);
    hi = Math.min(hi, Math.round(hr.right) - w - 8);
    if(hi < lo) hi = lo;
  }
  var left = Math.max(lo, Math.min(ax - w / 2, hi));
  left = Math.max(8, Math.min(left, vw - w - 8));
  /* 挂在选区上方；上方空间不足时翻到光标下方 */
  var top = ay - h - 10;
  if(top < 8) top = ay + 22;
  if(top + h > vh - 8) top = Math.max(8, vh - h - 8);
  b.style.left = Math.round(left) + "px";
  b.style.top = Math.round(top) + "px";
  b.style.visibility = "";
  reqDocSelbarAnchor = { x: left + w / 2, y: top + h };
  if(openKind){
    var anchor = b.querySelector('[data-rde-act="' + openKind + '"]');
    if(anchor) toggleReqDocSelPop(openKind, anchor);
  }
}
function reqDocCanvasHost(){ return $("reqDocUniverBody"); }
/* 菜单动作要聚焦的画布：阅读页就地编辑落在自己的挂载点上，整页编辑落在整页宿主 */
function reqDocMenuHost(){
  if(reqDocCanvasMenuView && reqDocCanvasMenuView !== reqUniverView){
    var body = $("reqDocReaderBody");
    var mount = body && body.querySelector(".rrd-inline-mount:not(.rrd-warm)");
    if(mount) return mount;
  }
  return reqDocCanvasHost();
}
function reqDocPointerInHost(x, y){
  var host = reqDocCanvasHost();
  if(!host) return false;
  var r = host.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}
/* 工具栏内的 mousedown/click 不算正文选区；画布与隐藏输入框都算 */
function reqDocCanvasAreaOf(el){
  if(!el || !el.closest) return false;
  var host = reqDocCanvasHost();
  if(!host || !host.contains(el)) return false;
  return !el.closest(".univer-toolbar-container,[data-u-comp='ribbon-toolbar'],[data-u-comp='workbench-skeleton-toolbar']");
}
function reqDocCanvasSelection(){
  if(!isUniverDoc() || !reqUniverView || typeof reqUniverView.getSelection !== "function") return null;
  return reqUniverView.getSelection();
}
function reqDocCanvasAfterSelection(show, sel){
  var x = reqDocCanvasPointer ? reqDocCanvasPointer.x : 0;
  var y = reqDocCanvasPointer ? reqDocCanvasPointer.y : 0;
  if(!reqDocPointerInHost(x, y)){
    var host = reqDocCanvasHost();
    if(host){
      var r = host.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + 120;
    }
  }
  var snap = sel || reqDocCanvasSelection();
  if(!snap){
    reqDocSelHide();
    /* 光标落在评论高亮里：把右侧对应评论滚出来（只在切换评论时触发） */
    var caret = reqUniverView && typeof reqUniverView.getCaret === "function" ? reqUniverView.getCaret() : null;
    var cid = caret && reqUniverView && typeof reqUniverView.commentAt === "function"
      ? reqUniverView.commentAt(caret.start) : "";
    if(cid){
      if(edCommentFocusId !== cid){ edCommentFocusId = cid; focusEdComment(cid); }
    }else{
      edCommentFocusId = "";
    }
    /* 没有选区时在光标行左侧挂段落条（+ / ⋮） */
    reqDocRailSync();
    return;
  }
  /* 跨格选中是表格结构操作：交给贴选区的「合并 / 拆分」浮条，不再叠文字浮条 */
  if(reqDocActionableTableCtx()){ reqDocSelHide(); reqDocRailHide(); return; }
  if(show !== false) reqDocSelShow(snap, x, y);
  reqDocRailHide();
}
/* 表格选区到了可操作的程度（多格或合并格）才返回上下文；单格返回 null */
function reqDocActionableTableCtx(){
  if(!reqUniverView || typeof reqUniverView.getTableContext !== "function") return null;
  var ctx = null;
  try{ ctx = reqUniverView.getTableContext(); }catch(e){ ctx = null; }
  return ctx && (ctx.cellCount > 1 || ctx.merged) ? ctx : null;
}
function ensureReqDocCanvasMenu(){
  if(reqDocCanvasMenu) return reqDocCanvasMenu;
  var el = document.createElement("div");
  el.className = "reqdoc-ctx rde-ctx";
  el.id = "rdeCtxMenu";
  el.hidden = true;
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "文档右键菜单");
  /* 数量输入框要能拿到焦点，其余区域按下时不抢正文选区 */
  el.addEventListener("mousedown", function(e){
    if(e.target && e.target.closest && e.target.closest("input")) return;
    e.preventDefault();
  });
  el.addEventListener("input", function(e){
    /* 数量输入框的值留到下一次开面板时用，别被重画冲掉 */
    var input = e.target.closest && e.target.closest('[data-rde-tc-in="count"]');
    if(input){
      if(!reqDocTblPanel) return;
      var n = Math.round(Number(input.value) || 0);
      if(n >= 1 && n <= 20) reqDocTblPanel.count = n;
      return;
    }
    var value = e.target.closest && e.target.closest('[data-rde-tc-in="value"]');
    if(value && reqDocTblPanel) reqDocTblPanel.value = value.value;
  });
  el.addEventListener("click", function(e){
    /* 筛选面板：切条件，面板保持打开 */
    var opBtn = e.target.closest("[data-rde-tc-op]");
    if(opBtn){
      var valInput = reqDocCanvasMenu.querySelector('[data-rde-tc-in="value"]');
      if(valInput && reqDocTblPanel) reqDocTblPanel.value = valInput.value;
      if(reqDocTblPanel) reqDocTblPanel.op = opBtn.getAttribute("data-rde-tc-op");
      reqDocCanvasMenuRender();
      return;
    }
    /* 数量面板：切位置、返回、插入。菜单不关，改完再落命令 */
    var sideBtn = e.target.closest("[data-rde-tc-side]");
    if(sideBtn){
      var cur = reqDocCanvasMenu.querySelector('[data-rde-tc-in="count"]');
      var cn = Math.round(Number(cur && cur.value) || 0);
      if(cn >= 1 && cn <= 20) reqDocTblPanel.count = cn;
      reqDocTblPanel.side = sideBtn.getAttribute("data-rde-tc-side");
      reqDocCanvasMenuRender();
      return;
    }
    var panelBtn = e.target.closest("[data-rde-tc]");
    if(panelBtn){
      var pact = panelBtn.getAttribute("data-rde-tc");
      if(pact === "back"){
        reqDocTblPanel = null;
        reqDocCanvasMenuRender();
        return;
      }
      if(pact === "insert"){
        var panel = reqDocTblPanel;
        var input = reqDocCanvasMenu.querySelector('[data-rde-tc-in="count"]');
        var n = Math.max(1, Math.min(20, Math.round(Number(input && input.value) || 1)));
        reqDocTblPanel = null;
        closeReqDocCanvasMenu();
        reqDocRunTableAct(panel.kind === "rows" ? "rowsMore" : "colsMore", n, panel.side);
        return;
      }
      if(pact === "filter-apply"){
        var fpanel = reqDocTblPanel;
        var fvalue = reqDocCanvasMenu.querySelector('[data-rde-tc-in="value"]');
        reqDocTblPanel = null;
        closeReqDocCanvasMenu();
        reqDocRunTableAct("filter", fvalue ? fvalue.value : "", fpanel ? fpanel.op : "eq");
        return;
      }
      return;
    }
    var btn = e.target.closest("[data-rde-cm]");
    if(!btn) return;
    var act = btn.getAttribute("data-rde-cm");
    var snap = reqDocSelSnap;
    /* 「插入多行…/插入多列…」：菜单内换到数量面板，菜单保持打开 */
    if(act === "rowsMore" || act === "colsMore"){
      reqDocTblPanel = { kind: act === "rowsMore" ? "rows" : "cols", side: act === "rowsMore" ? "below" : "right", count: 3 };
      reqDocCanvasMenuRender();
      return;
    }
    /* 「按此列筛选…」：菜单内换到筛选面板 */
    if(act === "filter"){
      reqDocTblPanel = { kind: "filter", op: "eq", value: "" };
      reqDocCanvasMenuRender();
      return;
    }
    closeReqDocCanvasMenu();
    if(act === "merge" || act === "split" || act === "tabletools"
      || act === "rowAbove" || act === "rowBelow" || act === "colLeft" || act === "colRight"
      || act === "rowDel" || act === "colDel" || act === "tableDel" || act === "clearCells"
      || act === "colEven" || act === "colFit" || act === "header"
      || act === "sortAsc" || act === "sortDesc"
      || act.indexOf("talign:") === 0){
      reqDocRunTableAct(act);
    }else if(act === "link" || act === "quote" || act === "comment"){
      if(snap) reqDocRunSelAct(act, snap);
    }else{
      reqDocRunCanvasCmd(act);
    }
  });
  document.body.appendChild(el);
  reqDocCanvasMenu = el;
  return el;
}
function closeReqDocCanvasMenu(){
  if(!reqDocCanvasMenu) return;
  reqDocCanvasMenu.classList.remove("open");
  reqDocCanvasMenu.hidden = true;
}
/* ---------- 段落条：光标所在行的左侧「+ / ⋮」 ----------
   画布没有 DOM 行元素，按光标行定位；+ 打开「/」菜单，⋮ 打开与右键一致的块菜单 */
var reqDocRailEl = null;
var reqDocRailCaret = null;
var reqDocRailTimer = 0;
/* 段落条作用面：整页/就地 Univer 是画布，新阅读就地编辑是 Vditor；两者共用同一个浮条 */
var reqDocRailSurface = "univer";
function vditorInlineRailable(){
  return !!(rrdInline && rrdInline.format === "markdown" && rrdInline.view
    && rrdInline.view.kind === "vditor" && !roleReadOnly());
}
function ensureReqDocRail(){
  if(reqDocRailEl) return reqDocRailEl;
  var el = document.createElement("div");
  el.className = "rde-rail";
  el.id = "rdeRail";
  el.hidden = true;
  el.setAttribute("role", "toolbar");
  el.setAttribute("aria-label", "当前段落操作");
  /* 按下不抢正文焦点：光标位置在同步时已记进 reqDocRailCaret */
  el.addEventListener("mousedown", function(e){ e.preventDefault(); });
  el.innerHTML =
    '<button type="button" data-rde-rail="insert" aria-label="在此处插入内容" title="插入内容">'
      + icon("plus", 14) + '</button>'
    + '<button type="button" data-rde-rail="menu" aria-label="段落操作" title="段落操作">'
      + '<svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">'
      + '<circle cx="7" cy="5" r="1.3"/><circle cx="13" cy="5" r="1.3"/>'
      + '<circle cx="7" cy="10" r="1.3"/><circle cx="13" cy="10" r="1.3"/>'
      + '<circle cx="7" cy="15" r="1.3"/><circle cx="13" cy="15" r="1.3"/></svg>'
    + '</button>';
  el.addEventListener("click", function(e){
    var btn = e.target.closest("[data-rde-rail]");
    if(!btn) return;
    var kind = btn.getAttribute("data-rde-rail");
    var caret = reqDocRailCaret;
    var r = el.getBoundingClientRect();
    if(kind === "insert" && reqDocRailSurface === "vditor" && rrdInline && rrdInline.view
      && typeof rrdInline.view.openTableMenu === "function" && rrdInline.view.openTableMenu()){
      reqDocRailHide();
      return;
    }
    if(kind === "menu" && reqDocRailSurface === "vditor"){
      var vblk = caret && caret.block;
      var vv = rrdInline && rrdInline.view;
      if(vblk && vblk.isConnected && vv && typeof vv.getBlockInfo === "function"){
        openReqDocVdBlockMenu(vblk, r.right + 6, r.top - 4);
      }
      reqDocRailHide();
      return;
    }
    if(reqDocRailSurface === "vditor") rrdInlineFocusBody();
    else reqDocEditorFocus();
    if(kind === "insert"){
      if(!caret) return;
      reqDocSlashCaret = { start: caret.start, block: caret.block || null };
      reqDocSlashSurface = reqDocRailSurface;
      openReqDocSlash(r.right + 6, r.top);
    }else{
      if(reqDocRailSurface === "vditor") return;
      openReqDocCanvasMenu(r.right + 6, r.top, { source: "rail", view: reqUniverView });
    }
    reqDocRailHide();
  });
  document.body.appendChild(el);
  reqDocRailEl = el;
  return el;
}
function reqDocRailHide(){
  if(reqDocRailTimer){ clearTimeout(reqDocRailTimer); reqDocRailTimer = 0; }
  if(reqDocRailEl) reqDocRailEl.hidden = true;
}
function reqDocRailSync(){
  if(reqDocRailTimer){ clearTimeout(reqDocRailTimer); reqDocRailTimer = 0; }
  if(vditorInlineRailable()){ reqDocRailSyncVditor(); return; }
  reqDocRailSurface = "univer";
  if(!isUniverDoc() || !reqUniverView || reqDocReadOnly || roleReadOnly() || editingMeta.format !== "univer"){
    reqDocRailHide(); return;
  }
  if(reqDocSlashOpen || (reqDocCanvasMenu && !reqDocCanvasMenu.hidden)){ reqDocRailHide(); return; }
  /* 有文字选区交给浮条；跨格选区交给表格浮条 */
  if(reqDocCanvasSelection()){ reqDocRailHide(); return; }
  if(reqDocActionableTableCtx()){ reqDocRailHide(); return; }
  var caret = typeof reqUniverView.getCaret === "function" ? reqUniverView.getCaret() : null;
  if(!caret || !caret.collapsed){ reqDocRailHide(); return; }
  var rect = typeof reqUniverView.getCaretRect === "function" ? reqUniverView.getCaretRect() : null;
  var host = reqDocCanvasHost();
  if(!rect || !host){ reqDocRailHide(); return; }
  var hr = host.getBoundingClientRect();
  /* 光标滚出画布可视区就收起，避免停在工具条或页脚上 */
  if(rect.top < hr.top + 2 || rect.top > hr.bottom - 8){ reqDocRailHide(); return; }
  reqDocRailPlace(caret.start, rect);
}
/* 新阅读就地编辑：Vditor 有真实 DOM 行，按折叠光标定位；选区交给浮条 */
function reqDocRailSyncVditor(){
  reqDocRailSurface = "vditor";
  var st = rrdInline;
  if(!st || !st.view || st.view.kind !== "vditor"){ reqDocRailHide(); return; }
  if(reqDocSlashOpen || (reqDocCanvasMenu && !reqDocCanvasMenu.hidden)){ reqDocRailHide(); return; }
  var sel = typeof st.view.getSelection === "function" ? st.view.getSelection() : null;
  if(sel && sel.text){ reqDocRailHide(); return; }
  var caret = typeof st.view.getCaret === "function" ? st.view.getCaret() : null;
  if(!caret || !caret.collapsed){ reqDocRailHide(); return; }
  var rect = typeof st.view.getCaretRect === "function" ? st.view.getCaretRect() : null;
  if(!rect){ reqDocRailHide(); return; }
  var host = st.view.el;
  if(!host){ reqDocRailHide(); return; }
  var hr = host.getBoundingClientRect();
  if(rect.top < hr.top + 2 || rect.top > hr.bottom - 8){ reqDocRailHide(); return; }
  reqDocRailPlace(caret.start, rect, caret.block || null);
}
function reqDocRailPlace(start, rect, block){
  var el = ensureReqDocRail();
  var menuBtn = el.querySelector('[data-rde-rail="menu"]');
  /* 新阅读与画布都能开块菜单：Vditor 的 ⋮ 打开上移/下移/复制/删除/转为 */
  if(menuBtn) menuBtn.style.display = "";
  reqDocRailCaret = { start: start, block: block || null };
  el.hidden = false;
  el.style.visibility = "hidden";
  var w = el.offsetWidth || 46, h = el.offsetHeight || 26;
  var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var left = rect.left - w - 8;
  if(left < 8) left = 8;
  if(left + w > vw - 8) left = vw - w - 8;
  var top = Math.max(8, Math.min(rect.top - 2, vh - h - 8));
  el.style.left = Math.round(left) + "px";
  el.style.top = Math.round(top) + "px";
  el.style.visibility = "";
}
/* ---------- 块手柄：Vditor 顶层块左侧悬停把手 + 块菜单 ----------
   Vditor 顶层块有真实 DOM；表格 / 代码块 / 高亮块只移动、复制、删除，嵌套列表按最外层块整体操作 */
var reqDocVdHandleEl = null;
var reqDocVdHandleBlock = null;
var reqDocVdHoverPt = null;
var reqDocVdHoverRaf = 0;
var reqDocVdBlockMenuEl = null;
var reqDocVdBlockMenuBlock = null;
function reqDocVdContentEl(){
  var st = rrdInline;
  if(!st || !st.view || st.view.kind !== "vditor" || !st.view.el) return null;
  return st.view.el.querySelector(".vditor-wysiwyg .vditor-reset")
    || st.view.el.querySelector(".vditor-reset");
}
function reqDocVdBlockChromeHide(){
  reqDocVdHandleHide();
  closeReqDocVdBlockMenu();
}
function reqDocVdHandleHide(){
  if(reqDocVdHandleEl) reqDocVdHandleEl.hidden = true;
  reqDocVdHandleBlock = null;
}
function ensureReqDocVdHandle(){
  if(reqDocVdHandleEl) return reqDocVdHandleEl;
  var el = document.createElement("button");
  el.type = "button";
  el.className = "rde-block-handle";
  el.id = "rdeBlockHandle";
  el.hidden = true;
  el.setAttribute("aria-label", "块操作");
  el.setAttribute("title", "块操作");
  el.innerHTML = icon("grip", 16);
  /* 按下不抢正文焦点；块操作由 adapter 按块恢复光标 */
  el.addEventListener("mousedown", function(e){ e.preventDefault(); });
  el.addEventListener("click", function(e){
    e.preventDefault();
    e.stopPropagation();
    var block = reqDocVdHandleBlock;
    if(!block || !block.isConnected) return;
    var r = el.getBoundingClientRect();
    openReqDocVdBlockMenu(block, r.right + 6, r.top - 4);
  });
  document.body.appendChild(el);
  reqDocVdHandleEl = el;
  return el;
}
function reqDocVdHandleShow(block){
  if(!block || !block.isConnected){ reqDocVdHandleHide(); return; }
  var el = ensureReqDocVdHandle();
  reqDocVdHandleBlock = block;
  el.hidden = false;
  el.style.visibility = "hidden";
  var w = el.offsetWidth || 24, h = el.offsetHeight || 26;
  var rect = block.getBoundingClientRect();
  var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var content = reqDocVdContentEl();
  var cr = content ? content.getBoundingClientRect() : null;
  if(rect.width < 1 || rect.height < 1 || (cr && (rect.bottom < cr.top || rect.top > cr.bottom))){
    reqDocVdHandleHide();
    return;
  }
  var left = rect.left - w - 6;
  if(left < 6) left = 6;
  if(left + w > vw - 8) left = vw - w - 8;
  var top = rect.top + 1;
  if(cr) top = Math.max(cr.top + 2, top);
  top = Math.max(6, Math.min(top, vh - h - 8));
  /* 光标行已有段落条（+ / ⋮）时不和它叠在一起 */
  if(reqDocRailEl && !reqDocRailEl.hidden){
    var rr = reqDocRailEl.getBoundingClientRect();
    var overlap = !(left + w <= rr.left || left >= rr.right || top + h <= rr.top || top >= rr.bottom);
    if(overlap){ reqDocVdHandleHide(); return; }
  }
  el.style.left = Math.round(left) + "px";
  el.style.top = Math.round(top) + "px";
  el.style.visibility = "";
}
function reqDocVdHoverMove(e){
  if(!vditorInlineRailable()){ reqDocVdHandleHide(); return; }
  reqDocVdHoverPt = { x: e.clientX, y: e.clientY };
  if(reqDocVdHoverRaf) return;
  reqDocVdHoverRaf = requestAnimationFrame(function(){
    reqDocVdHoverRaf = 0;
    var p = reqDocVdHoverPt;
    if(p) reqDocVdHoverApply(p.x, p.y);
  });
}
function reqDocVdHoverApply(x, y){
  if(!vditorInlineRailable() || reqDocSlashOpen){ reqDocVdHandleHide(); return; }
  if(reqDocVdBlockMenuEl && !reqDocVdBlockMenuEl.hidden) return;
  if((window.innerWidth || 1200) < 640){ reqDocVdHandleHide(); return; }
  var handle = reqDocVdHandleEl;
  if(handle && !handle.hidden){
    var hr = handle.getBoundingClientRect();
    if(x >= hr.left && x <= hr.right && y >= hr.top && y <= hr.bottom) return;
  }
  if(reqDocRailEl && !reqDocRailEl.hidden){
    var rr = reqDocRailEl.getBoundingClientRect();
    if(x >= rr.left && x <= rr.right && y >= rr.top && y <= rr.bottom){ reqDocVdHandleHide(); return; }
  }
  if(reqDocSelbar && !reqDocSelbar.hidden){ reqDocVdHandleHide(); return; }
  var content = reqDocVdContentEl();
  if(!content){ reqDocVdHandleHide(); return; }
  var block = null;
  var hit = document.elementFromPoint(x, y);
  if(hit && handle && (hit === handle || handle.contains(hit))) return;
  if(hit && content.contains(hit)){
    block = hit;
  }else if(hit && hit.closest){
    /* 代码块标题栏挂在 body 上，悬停它也算悬停代码块 */
    var cbar = hit.closest(".hg-vd-cbar");
    if(cbar && cbar.__hgBlock && content.contains(cbar.__hgBlock)) block = cbar.__hgBlock;
  }
  if(!block){
    /* 鼠标在左侧页边空白也认块：向右探一下命中正文或代码块标题栏 */
    var probe = document.elementFromPoint(Math.min((window.innerWidth || 1200) - 4, x + 30), y);
    if(probe && content.contains(probe)) block = probe;
    else if(probe && probe.closest){
      var pbar = probe.closest(".hg-vd-cbar");
      if(pbar && pbar.__hgBlock && content.contains(pbar.__hgBlock)) block = pbar.__hgBlock;
    }
  }
  if(block && block.nodeType !== 1) block = block.parentElement;
  while(block && block.parentNode && block.parentNode !== content) block = block.parentNode;
  if(!block || block === content || block.parentNode !== content){ reqDocVdHandleHide(); return; }
  reqDocVdHandleShow(block);
}
function reqDocVdConvertLabel(kind){
  return { p: "正文", h1: "标题 1", h2: "标题 2", h3: "标题 3", ul: "无序", ol: "有序", todo: "待办" }[kind] || kind;
}
function reqDocVdBlockMenuHTML(info){
  var html = "";
  if(info && info.converts && info.converts.length){
    html += '<div class="rde-cm-sec"><div class="rde-cm-label">转为</div><div class="rde-cm-row">';
    info.converts.forEach(function(k){
      var on = k === info.kind;
      html += '<button type="button" role="menuitemradio" data-rde-bm="conv:' + k + '" aria-checked="'
        + (on ? "true" : "false") + '"' + (on ? ' class="is-on"' : "") + '>' + reqDocVdConvertLabel(k) + '</button>';
    });
    html += '</div></div><div class="sep"></div>';
  }
  var item = function(act, ico, label, disabled, danger){
    return '<button type="button" role="menuitem" data-rde-bm="' + act + '"' + (disabled ? " disabled" : "")
      + (danger ? ' class="danger"' : "") + '><span class="ic">' + icon(ico, 14) + '</span>' + label + '</button>';
  };
  html += item("up", "up", "上移", !info || !info.canUp)
    + item("down", "down", "下移", !info || !info.canDown)
    + item("dup", "copy", "复制本块", false)
    + item("del", "trash", "删除本块", false, true);
  return html;
}
function ensureReqDocVdBlockMenu(){
  if(reqDocVdBlockMenuEl) return reqDocVdBlockMenuEl;
  var el = document.createElement("div");
  el.className = "reqdoc-ctx rde-ctx rde-block-menu";
  el.id = "rdeBlockMenu";
  el.hidden = true;
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "块操作");
  el.addEventListener("mousedown", function(e){ e.preventDefault(); });
  el.addEventListener("click", function(e){
    var btn = e.target.closest("[data-rde-bm]");
    if(!btn || btn.disabled) return;
    var act = btn.getAttribute("data-rde-bm");
    var block = reqDocVdBlockMenuBlock;
    closeReqDocVdBlockMenu();
    if(!block || !block.isConnected) return;
    var view = rrdInline && rrdInline.view;
    if(!view || typeof view.runBlockAction !== "function") return;
    var ok = act.indexOf("conv:") === 0
      ? view.runBlockAction(block, "convert", act.slice(5))
      : view.runBlockAction(block, act);
    if(ok){
      rrdVdToolbarSync(view);
      setTimeout(function(){ if(vditorInlineRailable()) reqDocRailSyncVditor(); }, 60);
    }else{
      toast("块操作失败，请重试", "warn");
    }
  });
  document.body.appendChild(el);
  reqDocVdBlockMenuEl = el;
  return el;
}
function reqDocVdBlockMenuPlace(el){
  if(!el) return;
  var w = el.offsetWidth || 200, h = el.offsetHeight || 160;
  var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var x = Number(el.dataset.x) || 0, y = Number(el.dataset.y) || 0;
  el.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
  el.style.top = Math.max(8, Math.min(y, vh - h - 8)) + "px";
}
function openReqDocVdBlockMenu(block, x, y){
  if(!vditorInlineRailable()) return;
  var view = rrdInline && rrdInline.view;
  if(!view || typeof view.getBlockInfo !== "function") return;
  var info = null;
  try{ info = view.getBlockInfo(block); }catch(e){ info = null; }
  if(!info || !info.block) return;
  var el = ensureReqDocVdBlockMenu();
  reqDocVdBlockMenuBlock = info.block;
  el.innerHTML = reqDocVdBlockMenuHTML(info);
  el.hidden = false;
  el.classList.add("open");
  el.dataset.x = String(Math.round(x));
  el.dataset.y = String(Math.round(y));
  reqDocVdBlockMenuPlace(el);
  reqDocVdHandleHide();
  reqDocRailHide();
}
function closeReqDocVdBlockMenu(){
  if(!reqDocVdBlockMenuEl) return;
  reqDocVdBlockMenuEl.classList.remove("open");
  reqDocVdBlockMenuEl.hidden = true;
  reqDocVdBlockMenuBlock = null;
}
/* 表格右键的数量面板：插入多行 / 多列，与 Word、飞书一致在菜单里填数量 */
function reqDocTblPanelHTML(){
  var kind = reqDocTblPanel.kind;
  var isRow = kind === "rows";
  var side = reqDocTblPanel.side;
  var sides = isRow
    ? [{ k: "above", t: "上方" }, { k: "below", t: "下方" }]
    : [{ k: "left", t: "左侧" }, { k: "right", t: "右侧" }];
  var head = isRow ? "插入多行" : "插入多列";
  var html = '<div class="ctx-head">' + head + '</div>'
    + '<div class="rde-cm-sec"><div class="rde-cm-label">' + (isRow ? "行数" : "列数") + '</div>'
    + '<div class="rde-cm-row"><input type="number" min="1" max="20" value="' + (reqDocTblPanel.count || 3)
    + '" data-rde-tc-in="count" class="rde-tc-input" aria-label="' + (isRow ? "行数" : "列数") + '"></div></div>'
    + '<div class="rde-cm-sec"><div class="rde-cm-label">插入位置</div><div class="rde-cm-row">';
  sides.forEach(function(s){
    html += '<button type="button" role="menuitemradio" data-rde-tc-side="' + s.k + '" aria-checked="'
      + (side === s.k ? "true" : "false") + '"' + (side === s.k ? ' class="is-on"' : "") + '>' + s.t + '</button>';
  });
  html += '</div></div>'
    + '<div class="rde-cm-row rde-tc-foot"><button type="button" data-rde-tc="back">返回</button>'
    + '<button type="button" data-rde-tc="insert" class="primary">插入</button></div>';
  return html;
}
/* 表格右键的筛选面板：按当前列挑行，条件与飞书表格对齐 */
function reqDocFilterPanelHTML(){
  var op = reqDocTblPanel.op || "eq";
  var chips = "";
  TABLE_FILTER_OPS.forEach(function(o){
    chips += '<button type="button" role="menuitemradio" data-rde-tc-op="' + o.k + '" aria-checked="'
      + (op === o.k ? "true" : "false") + '"' + (op === o.k ? ' class="is-on"' : "") + ">" + o.t + "</button>";
  });
  var needsValue = tableFilterNeedsValue(op);
  return '<div class="ctx-head">按当前列筛选</div>'
    + '<div class="rde-cm-sec"><div class="rde-cm-label">条件</div>'
    + '<div class="rde-cm-row rde-tc-wrap">' + chips + "</div></div>"
    + '<div class="rde-cm-sec"><div class="rde-cm-label">筛选值</div>'
    + '<div class="rde-cm-row"><input type="text" class="rde-tc-input" data-rde-tc-in="value" value="'
    + esc(reqDocTblPanel.value || "") + '"' + (needsValue ? "" : " disabled") + ' aria-label="筛选值"></div></div>'
    + '<div class="rde-cm-row rde-tc-foot"><button type="button" data-rde-tc="back">返回</button>'
    + '<button type="button" data-rde-tc="filter-apply" class="primary">筛选</button></div>';
}
/* 块菜单：段落条「⋮」与画布右键共用同一套条目；剪贴板只在右键出现 */
function reqDocBlockMenuHTML(opts){
  opts = opts || {};
  if(reqDocTblPanel) return reqDocTblPanel.kind === "filter" ? reqDocFilterPanelHTML() : reqDocTblPanelHTML();
  var view = opts.view || reqDocCanvasMenuView || reqUniverView;
  var writable = opts.editable != null ? !!opts.editable : (!reqDocReadOnly && !roleReadOnly());
  var snap = reqDocSelSnap;
  var hasText = !!(snap && snap.text);
  var tableCtx = null;
  try{ tableCtx = view && typeof view.getTableContext === "function" ? view.getTableContext() : null; }catch(e){ tableCtx = null; }
  var caret = view && typeof view.getCaret === "function" ? view.getCaret() : null;
  var fmt = view && caret && typeof view.getInlineFormat === "function"
    ? view.getInlineFormat({ start: caret.start, end: caret.end }) : null;
  var style = (fmt && fmt.namedStyle) || 1;
  var item = function(act, ico, label, disabled){
    return '<button type="button" role="menuitem" data-rde-cm="' + act + '"' + (disabled ? " disabled" : "")
      + '><span class="ic">' + icon(ico, 14) + '</span>' + label + '</button>';
  };
  var chip = function(act, label, on){
    return '<button type="button" role="menuitemradio" data-rde-cm="' + act + '" aria-checked="' + (on ? "true" : "false") + '"'
      + (on ? ' class="is-on"' : "") + '>' + label + '</button>';
  };
  var iconBtn = function(act, ico, label, on){
    return '<button type="button" data-rde-cm="' + act + '" aria-label="' + label + '" title="' + label + '"'
      + (on ? ' class="is-on"' : "") + '>' + icon(ico, 14) + '</button>';
  };
  var html = "";
  if(writable){
    if(opts.source !== "rail"){
      html += item("cut", "edit", "剪切", !hasText && !tableCtx) + item("copy", "copy", "复制", !hasText && !tableCtx)
        + item("paste", "clip", "粘贴", false) + item("selectall", "list", "全选", false)
        + '<div class="sep"></div>';
    }
    html += '<div class="rde-cm-sec"><div class="rde-cm-label">转为</div><div class="rde-cm-row">'
      + chip("style:1", "正文", style === 1) + chip("style:4", "标题 1", style === 4)
      + chip("style:5", "标题 2", style === 5) + chip("style:6", "标题 3", style === 6)
      + '</div></div>'
      + '<div class="rde-cm-sec"><div class="rde-cm-label">对齐</div><div class="rde-cm-row rde-cm-icons">'
      + iconBtn("palign:left", "alignLeft", "左对齐") + iconBtn("palign:center", "alignCenter", "居中")
      + iconBtn("palign:right", "alignRight", "右对齐")
      + '</div></div>'
      + '<div class="rde-cm-sec"><div class="rde-cm-label">列表</div><div class="rde-cm-row">'
      + chip("list:bullet", "无序", false) + chip("list:order", "有序", false) + chip("list:check", "待办", false)
      + '</div></div>'
      + '<div class="sep"></div>'
      + item("blockcopy", "copy", "复制本段", false) + item("delpara", "trash", "删除本段", false)
      + item("hr", "hr", "插入分割线", false);
    /* 光标在表格里时把结构操作放到右键，与 Word / 飞书一致；顶部面板保留为完整设置 */
    if(tableCtx){
      /* 多选时按实际覆盖范围写数量，避免用户以为只删一行/一列 */
      var rect = tableCtx.rect || {};
      var rowSpan = Math.max(1, (rect.r2 - rect.r1 + 1) || 1);
      var colSpan = Math.max(1, (rect.c2 - rect.c1 + 1) || 1);
      var rowDelLabel = rowSpan > 1 ? "删除所选 " + rowSpan + " 行" : "删除行";
      var colDelLabel = colSpan > 1 ? "删除所选 " + colSpan + " 列" : "删除列";
      html += '<div class="sep"></div>'
        + item("merge", "mergeCell", "合并单元格", tableCtx.cellCount < 2)
        + item("split", "splitCell", "拆分单元格", !tableCtx.merged)
        + item("tabletools", "table", "表格设置", false)
        + '<div class="sep"></div>'
        + item("talign:1", "alignLeft", "左对齐", false) + item("talign:2", "alignCenter", "居中", false)
        + item("talign:3", "alignRight", "右对齐", false)
        + item("colEven", "colEven", "列宽等分", false) + item("colFit", "colFit", "列宽按内容", false)
        + item("header", "headerRow", tableCtx.header ? "取消首行表头" : "设置首行表头", false)
        + '<div class="sep"></div>'
        + item("sortAsc", "up", "按此列升序", false)
        + item("sortDesc", "down", "按此列降序", false)
        + item("filter", "filter", "按此列筛选…", false)
        + '<div class="sep"></div>'
        + item("rowAbove", "plus", "上方插入行", false) + item("rowBelow", "plus", "下方插入行", false)
        + item("rowsMore", "plus", "插入多行…", false)
        + item("colLeft", "plus", "左侧插入列", false) + item("colRight", "plus", "右侧插入列", false)
        + item("colsMore", "plus", "插入多列…", false)
        + '<div class="sep"></div>'
        + item("clearCells", "eraser", tableCtx.cellCount > 1 ? "清空所选 " + tableCtx.cellCount + " 格" : "清空内容", false)
        + item("rowDel", "trash", rowDelLabel, false) + item("colDel", "trash", colDelLabel, false)
        + item("tableDel", "trash", "删除表格", false);
    }
    html += '<div class="sep"></div>';
  }else{
    html += item("copy", "copy", "复制", !hasText) + item("selectall", "list", "全选", false)
      + '<div class="sep"></div>';
  }
  html += item("link", "link", "复制选区链接", !hasText) + item("quote", "quote", "引用转发", !hasText);
  if(!roleReadOnly()) html += item("comment", "comment", "评论选中文字", !hasText);
  return html;
}
function openReqDocCanvasMenu(x, y, opts){
  opts = opts || {};
  var view = opts.view || reqUniverView;
  /* 菜单作用到哪个实例，打开时就定下来：整页画布与阅读页就地画布动作一致，落点不同 */
  reqDocCanvasMenuView = view;
  reqDocCanvasMenuEditable = opts.editable != null ? !!opts.editable : (!reqDocReadOnly && !roleReadOnly());
  reqDocTblPanel = null;
  reqDocCanvasMenuOpts = opts;
  var el = ensureReqDocCanvasMenu();
  reqDocSelSnap = view && typeof view.getSelection === "function" ? view.getSelection() : null;
  el.innerHTML = reqDocBlockMenuHTML(opts);
  el.hidden = false;
  el.classList.add("open");
  el.dataset.x = Math.round(x);
  el.dataset.y = Math.round(y);
  reqDocCanvasMenuPlace(el);
  reqDocRailHide();
}
/* 菜单换页后重新贴位置：条目数变了，高度和宽度都可能变 */
function reqDocCanvasMenuPlace(el){
  if(!el) return;
  var w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var x = Number(reqDocCanvasMenu && reqDocCanvasMenu.dataset.x) || 0;
  var y = Number(reqDocCanvasMenu && reqDocCanvasMenu.dataset.y) || 0;
  el.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
  el.style.top = Math.max(8, Math.min(y, vh - h - 8)) + "px";
}
/* 数量面板与主菜单之间来回切 */
function reqDocCanvasMenuRender(){
  if(!reqDocCanvasMenu) return;
  reqDocCanvasMenu.innerHTML = reqDocBlockMenuHTML(reqDocCanvasMenuOpts || {});
  reqDocCanvasMenuPlace(reqDocCanvasMenu);
}
function reqDocRunTableAct(act, count, side){
  var view = reqDocCanvasMenuView || reqUniverView;
  if(!view) return;
  try{
    if(act === "merge") view.mergeTableCells();
    else if(act === "split") view.splitTableCell();
    else if(act === "tabletools" && view.openTableTools) view.openTableTools();
    else if(act === "rowAbove") view.insertTableRow("above");
    else if(act === "rowBelow") view.insertTableRow("below");
    else if(act === "colLeft") view.insertTableColumn("left");
    else if(act === "colRight") view.insertTableColumn("right");
    else if(act === "rowsMore" && view.insertTableRows) view.insertTableRows(side === "above" ? "above" : "below", count);
    else if(act === "colsMore" && view.insertTableColumns) view.insertTableColumns(side === "left" ? "left" : "right", count);
    else if(act === "clearCells" && view.clearTableCells) view.clearTableCells();
    else if(act === "rowDel" && view.execute) view.execute("doc.table.delete-rows");
    else if(act === "colDel" && view.execute) view.execute("doc.table.delete-columns");
    else if(act === "tableDel" && view.execute) view.execute("doc.table.delete-table");
    else if(act.indexOf("talign:") === 0 && view.setTableTextAlign) view.setTableTextAlign(Number(act.slice(7)));
    else if(act === "colEven" && view.setTableColumns) view.setTableColumns("even");
    else if(act === "colFit" && view.setTableColumns) view.setTableColumns("fit");
    else if(act === "header" && view.toggleTableHeader) view.toggleTableHeader();
    else if(act === "sortAsc" && view.sortTableRows) view.sortTableRows("asc");
    else if(act === "sortDesc" && view.sortTableRows) view.sortTableRows("desc");
    else if(act === "filter" && view.filterTableRows) view.filterTableRows(side, count);
    if(view.tableToolsSync) view.tableToolsSync();
  }catch(e){ /* 表格命令失败不打断右键菜单 */ }
}
function reqDocRunCanvasCmd(act){
  var view = reqDocCanvasMenuView || reqUniverView;
  if(!view || typeof view.execute !== "function") return;
  var host = reqDocMenuHost();
  if(host){
    try{ var c = host.querySelector("canvas"); if(c) c.focus({ preventScroll: true }); }catch(e){ /* 焦点不影响选区 */ }
  }
  var map = {
    cut: "doc.command.cut",
    copy: "doc.command.copy",
    paste: "doc.command.paste",
    selectall: "doc.command.select-all",
    hr: "doc.command.horizontal-line",
    delpara: "doc.command.delete-current-paragraph",
    blockcopy: "doc.command.copy-current-paragraph"
  };
  var after = function(){
    /* 命令落库后光标行可能变化：重新贴一次段落条 */
    setTimeout(function(){ reqDocRailSync(); }, 60);
  };
  if(map[act]){ view.execute(map[act]); after(); return; }
  if(act.indexOf("style:") === 0){
    if(!reqDocCanvasMenuEditable) return;
    if(typeof view.setParagraphStyle === "function") view.setParagraphStyle(Number(act.slice(6)));
    after(); return;
  }
  if(act.indexOf("palign:") === 0){
    if(!reqDocCanvasMenuEditable) return;
    view.execute("doc.command.align-" + act.slice(7));
    after(); return;
  }
  if(act.indexOf("list:") === 0){
    if(!reqDocCanvasMenuEditable) return;
    var kind = act.slice(5);
    view.execute(kind === "order" ? "doc.command.order-list"
      : kind === "check" ? "doc.command.check-list" : "doc.command.bullet-list");
    after();
  }
}
/* 格式动作后选区仍在：整页编辑回读画布，就地编辑沿用阅读页画布，把浮条重新挂出来 */
function reqDocSelRefresh(){
  if(rrdInline && rrdInline.view){
    var snap = null;
    try{ snap = rrdInline.view.getSelection(); }catch(e){ snap = null; }
    /* 锚点用最初划选松手的位置，不能拿浮条自身底边续推，否则每执行一次动作就下移一截 */
    var pt = rrdSelPoint || { x: reqDocSelbarAnchor.x, y: reqDocSelbarAnchor.y };
    if(snap && snap.text) reqDocSelShow(snap, pt.x, pt.y);
    else reqDocSelHide();
    return;
  }
  reqDocCanvasAfterSelection(true);
}
function reqDocRunSelAct(act, snap, value){
  if(!snap || !snap.text) return;
  var view = reqDocSelView();
  /* 新阅读就地编辑：选区浮条上的格式转给 Vditor 命令，Markdown 保存口径不变 */
  if(view && view.kind === "vditor"){
    var vdCmd = { bold: "bold", italic: "italic", strike: "strike", code: "inline-code", addlink: "link" }[act];
    if(vdCmd){
      if(roleReadOnly()) return;
      if(typeof view.command === "function" && view.command(vdCmd)){
        rrdInlineMarkDirty();
        setTimeout(reqDocSelRefresh, 60);
      }else{
        toast("格式设置失败，请重试", "warn");
      }
      return;
    }
    if(act === "clear"){
      if(roleReadOnly()) return;
      if(typeof view.clearSelectionFormat === "function" && view.clearSelectionFormat()){
        rrdInlineMarkDirty();
        setTimeout(reqDocSelRefresh, 60);
      }else{
        toast("清除格式失败，请重试", "warn");
      }
      return;
    }
    if(act === "underline"){
      if(roleReadOnly()) return;
      if(typeof view.applyInlineStyle !== "function") return;
      var ust = rrdVdInlineStyle(view);
      var uon = String(ust["text-decoration"] || "").indexOf("underline") >= 0;
      if(view.applyInlineStyle("text-decoration", uon ? "" : "underline")){
        rrdInlineMarkDirty();
        rrdVdToolbarSync(view);
        setTimeout(reqDocSelRefresh, 60);
      }else{
        toast("格式设置失败，请重试", "warn");
      }
      return;
    }
    if(act === "size" || act === "color" || act === "hl"){
      if(roleReadOnly()) return;
      if(typeof view.applyInlineStyle !== "function") return;
      var prop = act === "size" ? "font-size" : (act === "hl" ? "background-color" : "color");
      var v = act === "size" ? (value ? value + "pt" : "") : String(value || "");
      if(view.applyInlineStyle(prop, v)){
        rrdInlineMarkDirty();
        rrdVdToolbarSync(view);
        setTimeout(reqDocSelRefresh, 60);
      }else{
        toast("格式设置失败，请重试", "warn");
      }
      return;
    }
  }
  if(act === "style"){
    if(!reqDocSelEditable()) return;
    if(view && typeof view.setParagraphStyle === "function"){
      view.setParagraphStyle(value).then(function(){
        setTimeout(reqDocSelRefresh, 40);
      });
    }
    return;
  }
  if(act === "color"){
    if(!reqDocSelEditable()) return;
    if(view && typeof view.setTextColor === "function"){
      view.setTextColor(value).then(function(){
        setTimeout(reqDocSelRefresh, 40);
      });
    }
    return;
  }
  if(act === "hl"){
    if(!reqDocSelEditable()) return;
    if(view && typeof view.setTextBackground === "function"){
      view.setTextBackground(value).then(function(){
        setTimeout(reqDocSelRefresh, 40);
      });
    }
    return;
  }
  if(act === "font"){
    if(!reqDocSelEditable()) return;
    if(view && typeof view.setFontFamily === "function"){
      view.setFontFamily(value).then(function(){
        setTimeout(reqDocSelRefresh, 40);
      });
    }
    return;
  }
  if(act === "size"){
    if(!reqDocSelEditable()) return;
    if(view && typeof view.setFontSize === "function"){
      view.setFontSize(value).then(function(){
        setTimeout(reqDocSelRefresh, 40);
      });
    }
    return;
  }
  if(act === "clear"){
    if(!reqDocSelEditable()) return;
    if(view && typeof view.clearInlineFormatAt === "function"){
      view.clearInlineFormatAt(snap).then(function(){
        setTimeout(reqDocSelRefresh, 60);
      });
    }
    return;
  }
  var fmtCmds = {
    bold: "doc.command.set-inline-format-bold",
    italic: "doc.command.set-inline-format-italic",
    underline: "doc.command.set-inline-format-underline",
    strike: "doc.command.set-inline-format-strikethrough",
    "align-left": "doc.command.align-left",
    "align-center": "doc.command.align-center",
    "align-right": "doc.command.align-right"
  };
  if(fmtCmds[act]){
    if(!reqDocSelEditable()) return;
    if(view && typeof view.execute === "function") view.execute(fmtCmds[act]);
    /* 格式切换后选区仍在：把浮条重新挂出来，方便连续加粗/对齐 */
    setTimeout(reqDocSelRefresh, 40);
    return;
  }
  if(act === "code"){
    if(!reqDocSelEditable()) return;
    if(view && typeof view.toggleInlineCode === "function"){
      view.toggleInlineCode(snap).then(function(){
        setTimeout(reqDocSelRefresh, 40);
      });
    }
    return;
  }
  if(act === "addlink"){
    if(!reqDocSelEditable()) return;
    UI.showPrompt({
      title: "插入链接",
      desc: "选中的文字会变成链接；只填域名会自动补 https://",
      label: "链接地址", maxLength: 500, okText: "插入链接"
    }).then(function(url){
      var href = String(url || "").trim();
      if(!href) return;
      if(!/^(https?:\/\/|mailto:)/i.test(href)) href = "https://" + href;
      var label = snap.text;
      var html = '<a href="' + esc(href) + '">' + esc(label) + '</a>';
      var ok = view && typeof view.replaceSelectionHtml === "function"
        ? view.replaceSelectionHtml(html, label) : false;
      if(!ok) toast("插入链接失败，请重试", "bad");
    });
    return;
  }
  if(act === "ai"){
    if(!reqDocSelAiOk()){ toast("只读状态不能使用 AI 改写", "warn"); return; }
    reqDocSelAiOpen(snap, reqDocSelbarAnchor.x, reqDocSelbarAnchor.y, rrdInline ? rrdSelAiRun : null);
    return;
  }
  if(act === "comment"){
    if(!reqDocSelCanComment()){ toast("你对该项目只有查看权限", "warn"); return; }
    if(reqDocSelInReader()){
      if(!rrdCommentsDocId) return;
      toggleRrdComments(true);
      setRrdQuote(snap.text, null);
      reqDocSelHide();
      var rta = $("rrdCommentInput");
      if(rta) rta.focus();
      return;
    }
    unfoldReqDocSection("comments");
    setReqDocCommentQuote(snap.text);
    setReqDocCommentsOpen(true, { focus: true });
    toast("已引用选中内容，写下评论即可", "fs");
    return;
  }
  if(act === "copy"){
    UI.copyText(snap.text, "已复制选中文字");
    return;
  }
  if(act === "link"){
    var docId = reqDocSelInReader() ? (rrdInline && rrdInline.id) : editingDocId;
    if(!docId){ toast("文档尚未保存，无法生成链接", "warn"); return; }
    UI.copyText(rrdDocSelLinkUrl(docId, snap.text), "已复制选区链接");
    return;
  }
  if(act === "quote"){
    var qid = reqDocSelInReader() ? (rrdInline && rrdInline.id) : editingDocId;
    var qtitle = reqDocSelInReader()
      ? ((rrdInline && rrdInline.doc && rrdInline.doc.title) || (rrdInline && rrdInline.titleValue) || "文档")
      : (editingMeta.title || "文档");
    var link = qid ? rrdDocSelLinkUrl(qid, snap.text) : "";
    var body = snap.text.split("\n").map(function(l){ return "> " + l; }).join("\n");
    UI.copyText(body + (link ? "\n\n—— 来自《" + qtitle + "》 " + link : ""),
      "引用已复制，可粘贴到消息里");
  }
}
function bindReqDocCanvasTools(){
  if(reqDocCanvasBound) return;
  var host = reqDocCanvasHost();
  if(!host) return;
  reqDocCanvasBound = true;
  host.addEventListener("mousedown", function(e){
    reqDocCanvasPointer = { x: e.clientX, y: e.clientY };
    reqDocSelHide();
    reqDocSelAiClose();
    closeReqDocCanvasMenu();
  });
  host.addEventListener("mouseup", function(e){
    if(e.button !== 0) return;
    reqDocCanvasPointer = { x: e.clientX, y: e.clientY };
    if(!reqDocCanvasAreaOf(e.target)) return;
    setTimeout(function(){ reqDocCanvasAfterSelection(true); }, 30);
  });
  host.addEventListener("contextmenu", function(e){
    if(!reqDocCanvasAreaOf(e.target)) return;
    /* 代码块里交给 Univer 的代码块菜单（改语言 / 复制代码块），站内菜单不抢 */
    if(reqUniverView && typeof reqUniverView.inCodeBlock === "function" && reqUniverView.inCodeBlock()) return;
    e.preventDefault();
    e.stopPropagation();
    reqDocCanvasPointer = { x: e.clientX, y: e.clientY };
    openReqDocCanvasMenu(e.clientX, e.clientY, { view: reqUniverView });
    /* Univer 的菜单是右键 pointerdown 触发的，已经弹在屏幕上了：收掉，只留站内这一层 */
    if(reqUniverView && typeof reqUniverView.hideNativeContextMenu === "function") reqUniverView.hideNativeContextMenu();
  });
  host.addEventListener("scroll", function(){ reqDocSelHide(); reqDocSelAiClose(); closeReqDocCanvasMenu(); reqDocRailHide(); }, true);
  /* ⌘⌥M / Ctrl+Alt+M 必须在 keydown 拦截：macOS 上 Option+M 会先插入字符 */
  document.addEventListener("keydown", function(e){
    if(!isUniverDoc() || !(e.metaKey || e.ctrlKey) || !e.altKey) return;
    if(e.code !== "KeyM" && String(e.key).toLowerCase() !== "m") return;
    if(!reqDocCanvasAreaOf(e.target) && e.target !== document.body) return;
    var snap = reqDocCanvasSelection();
    if(!snap) return;
    e.preventDefault();
    reqDocRunSelAct("comment", snap);
  });
  document.addEventListener("keyup", function(e){
    if(!isUniverDoc() || !reqDocCanvasHost()) return;
    if(e.key === "Escape"){ reqDocSelHide(); reqDocSelAiClose(); closeReqDocCanvasMenu(); reqDocRailHide(); return; }
    if(!reqDocCanvasAreaOf(e.target) && e.target !== document.body) return;
    if(e.shiftKey || /^Arrow/.test(e.key)){
      setTimeout(function(){ reqDocCanvasAfterSelection(true); }, 30);
    }else if(!e.metaKey && !e.ctrlKey && !e.altKey){
      /* 打字后光标行会移动：段落条跟着重新贴一次 */
      setTimeout(function(){ reqDocRailSync(); }, 40);
    }
  });
  document.addEventListener("mousedown", function(e){
    if(reqDocSelbar && !reqDocSelbar.hidden && !reqDocSelbar.contains(e.target)) reqDocSelHide();
    if(reqDocSelAiEl && !reqDocSelAiEl.hidden && !reqDocSelAiEl.contains(e.target)) reqDocSelAiClose();
    if(reqDocCanvasMenu && !reqDocCanvasMenu.hidden && !reqDocCanvasMenu.contains(e.target)) closeReqDocCanvasMenu();
    if(reqDocSlashEl && !reqDocSlashEl.hidden && !reqDocSlashEl.contains(e.target)) closeReqDocSlash();
    if(reqDocRailEl && !reqDocRailEl.hidden && !reqDocRailEl.contains(e.target)) reqDocRailHide();
  });
  window.addEventListener("resize", function(){ reqDocSelHide(); reqDocSelAiClose(); closeReqDocCanvasMenu(); closeReqDocSlash(); reqDocRailHide(); });
  /* 捕获阶段拦截「/」：任意光标位置都唤起快捷插入，「/」本身不落进正文 */
  document.addEventListener("keydown", onReqDocSlashKey, true);
}

/* ---------- 「/」快捷插入：任意位置唤起 + 菜单内搜索，键盘可达 ---------- */
var reqDocSlashEl = null;
var reqDocSlashIndex = 0;
var reqDocSlashOpen = false;
var reqDocSlashCaret = null;
var reqDocSlashAnchor = { x: 120, y: 120 };
/* 斜杠菜单作用面：整页/就地 Univer 用画布命令，新阅读就地编辑用 Vditor 命令 */
var reqDocSlashSurface = "univer";
function reqDocSlashView(){
  if(reqDocSlashSurface === "vditor"){
    return rrdInline && rrdInline.format === "markdown" ? rrdInline.view : null;
  }
  return reqUniverView;
}
/* 搜索词与过滤结果：任意位置输入「/」后直接在菜单里搜，不往正文落字符 */
var reqDocSlashQuery = "";
var reqDocSlashFiltered = [];
/* 打开菜单时算一次：上一段有没有内容，决定 AI 写作能不能用 */
var reqDocSlashSeed = true;
/* 斜杠在任意光标位置打开：AI 写作以「上一段」为素材，续写/补验收插进当前位置，其余替换上一段 */
var REQ_DOC_SLASH_AI_ITEMS = [
  { aiAction: "continue", label: "AI 续写", desc: "顺着上一段继续写，插入当前位置", py: "xx xuxie", en: "continue" },
  { aiAction: "expand", label: "AI 扩写上一段", desc: "把上一段展开得更完整", py: "kx kuoxie", en: "expand" },
  { aiAction: "polish", label: "AI 润色上一段", desc: "只改表达，不改事实", py: "rs runse", en: "polish" },
  { aiAction: "acceptance", label: "AI 补验收标准", desc: "按上一段生成可核对清单", py: "ys yanshou", en: "acceptance" },
  { aiAction: "translate", label: "AI 翻译上一段", desc: "中英互译，保留术语", py: "fy fanyi", en: "translate" }
];
var REQ_DOC_SLASH_FORMAT_ITEMS = [
  { cmd: "doc.command.h1-heading", label: "标题 1", desc: "大标题", badge: "H1", py: "bt1 biaoti", en: "h1 heading" },
  { cmd: "doc.command.h2-heading", label: "标题 2", desc: "二级标题", badge: "H2", py: "bt2 biaoti", en: "h2 heading" },
  { cmd: "doc.command.h3-heading", label: "标题 3", desc: "三级标题", badge: "H3", py: "bt3 biaoti", en: "h3 heading" },
  { cmd: "doc.command.bullet-list", label: "无序列表", desc: "项目符号列表", icon: "listUl", py: "wxlb wuxu liebiao", en: "bullet list" },
  { cmd: "doc.command.order-list", label: "有序列表", desc: "数字编号列表", icon: "listOl", py: "yxlb youxu liebiao", en: "ordered list" },
  { cmd: "doc.command.check-list", label: "待办事项", desc: "可勾选的清单", icon: "checklist", py: "db daiban todo", en: "todo checkbox" },
  { cmd: "doc.command.horizontal-line", label: "分割线", desc: "分隔上下内容", icon: "hr", py: "fgx fengexian", en: "divider hr" },
  { cmd: "doc.command.create-table", label: "表格", desc: "插入 3×3 表格", icon: "table", params: { rowCount: 3, colCount: 3 }, py: "bg biaoge", en: "table" }
];
/* 常用块：引用 / 代码 / 提示走 HTML 粘贴映射；图片、附件、站内引用接现有入口 */
var REQ_DOC_SLASH_INSERT_ITEMS = [
  { insert: "quote", label: "引用块", desc: "强调一段引言或结论", icon: "quote", py: "yyk yinyong", en: "quote" },
  { insert: "code", label: "代码块", desc: "等宽字体展示代码", icon: "codeBlock", py: "dmk daima", en: "code" },
  { insert: "callout", label: "高亮块", desc: "提示、说明、重要、注意或警示", icon: "note", py: "glk gaoliang", en: "highlight callout" },
  { insert: "image", label: "图片", desc: "上传并插入正文", icon: "image", py: "tp tupian", en: "image" },
  { insert: "attachment", label: "附件", desc: "上传并插入正文", icon: "clip", py: "fj fujian", en: "attachment" },
  { insert: "docref", label: "引用文档", desc: "插入站内文档链接", icon: "link", py: "yywd yinyongwendang", en: "doc link" }
];
var REQ_DOC_SLASH_ITEMS = REQ_DOC_SLASH_AI_ITEMS.concat(REQ_DOC_SLASH_FORMAT_ITEMS, REQ_DOC_SLASH_INSERT_ITEMS);
var REQ_DOC_SLASH_GROUPS = [
  { name: "AI 写作", items: REQ_DOC_SLASH_AI_ITEMS },
  { name: "格式", items: REQ_DOC_SLASH_FORMAT_ITEMS },
  { name: "插入", items: REQ_DOC_SLASH_INSERT_ITEMS }
];
/* 组收起状态记在本机：AI 组默认收起，别把格式/插入挤到屏外；搜索时始终全展开 */
var REQ_DOC_SLASH_FOLD_KEY = "ds.rdeSlashGrp.v1";
var REQ_DOC_SLASH_FOLD_DEFAULT = { "AI 写作": true };
function reqDocSlashFolds(){
  var f = Object.assign({}, REQ_DOC_SLASH_FOLD_DEFAULT);
  try{
    var saved = JSON.parse(localStorage.getItem(REQ_DOC_SLASH_FOLD_KEY) || "");
    if(saved && typeof saved === "object"){
      REQ_DOC_SLASH_GROUPS.forEach(function(g){
        if(g.name in saved) f[g.name] = !!saved[g.name];
      });
    }
  }catch(e){ /* 记忆损坏就回到默认 */ }
  return f;
}
function reqDocSlashSaveFolds(f){
  try{ localStorage.setItem(REQ_DOC_SLASH_FOLD_KEY, JSON.stringify(f)); }catch(e){ /* 存不了不影响使用 */ }
}
/* 中文名 / 拼音缩写 / 英文都能搜：全部包含，或拼音词前缀命中 */
function reqDocSlashMatch(item, q){
  if(!q) return true;
  var hay = (item.label + " " + (item.desc || "") + " " + (item.py || "") + " " + (item.en || "")).toLowerCase();
  if(hay.indexOf(q) >= 0) return true;
  return String(item.py || "").split(/\s+/).some(function(k){ return !!k && k.indexOf(q) === 0; });
}
function reqDocSlashSearchHTML(){
  return '<div class="rds-search"><span class="ic">' + icon("search", 14) + '</span>'
    + '<input type="text" autocomplete="off" spellcheck="false" aria-label="搜索插入块"'
    + ' placeholder="搜索：高亮 / glk / highlight" value="' + esc(reqDocSlashQuery) + '"></div>';
}
function reqDocSlashItemHTML(item, i, off){
  /* 旧 Univer 编辑器没有正文附件链接能力，仍只传到右侧附件区 */
  var desc = item.insert === "attachment" && reqDocSlashSurface !== "vditor"
    ? "上传到右侧附件区" : item.desc;
  var ico = item.aiAction
    ? '<span class="rds-ico rds-ico-ai">' + icon("ai", 16) + '</span>'
    : item.badge
      ? '<span class="rds-ico rds-ico-badge">' + item.badge + '</span>'
      : '<span class="rds-ico">' + icon(item.icon, 16) + '</span>';
  return '<button type="button" role="option" data-rds-i="' + i + '"'
    + (off ? ' class="is-off" aria-disabled="true"' : '')
    + ' aria-selected="' + (i === reqDocSlashIndex ? "true" : "false") + '">'
    + ico
    + '<span class="rds-text"><b>' + esc(item.label) + '</b><small>' + esc(desc) + '</small></span>'
    + '</button>';
}
function ensureReqDocSlash(){
  if(reqDocSlashEl) return reqDocSlashEl;
  var el = document.createElement("div");
  el.className = "rde-slash";
  el.id = "rdeSlashMenu";
  el.hidden = true;
  el.setAttribute("role", "listbox");
  el.setAttribute("aria-label", "快捷插入");
  /* 搜索框要能获焦，其余区域按下不抢走正文选区 */
  el.addEventListener("mousedown", function(e){
    if(e.target.closest && e.target.closest("input")) return;
    e.preventDefault();
  });
  el.addEventListener("input", function(e){
    if(!e.target || e.target.tagName !== "INPUT") return;
    reqDocSlashQuery = e.target.value;
    reqDocSlashIndex = 0;
    renderReqDocSlashResults();
  });
  el.addEventListener("click", function(e){
    var head = e.target.closest("[data-rds-fold]");
    if(head){
      var name = head.getAttribute("data-rds-fold");
      var f = reqDocSlashFolds();
      f[name] = !f[name];
      reqDocSlashSaveFolds(f);
      renderReqDocSlashResults();
      return;
    }
    var btn = e.target.closest("[data-rds-i]");
    if(!btn) return;
    runReqDocSlashItem(reqDocSlashFiltered[Number(btn.getAttribute("data-rds-i"))]);
  });
  document.body.appendChild(el);
  reqDocSlashEl = el;
  return el;
}
function renderReqDocSlashResults(){
  var el = ensureReqDocSlash();
  var box = el.querySelector(".rds-results");
  if(!box) return;
  var q = String(reqDocSlashQuery || "").trim().toLowerCase();
  var searching = !!q;
  var folds = searching ? {} : reqDocSlashFolds();
  reqDocSlashFiltered = reqDocSlashCollect(q, folds);
  if(!reqDocSlashFiltered.length && !searching){
    /* 组全收起时不给空屏：回退全展开，组头仍是出口 */
    folds = {};
    reqDocSlashFiltered = reqDocSlashCollect(q, folds);
  }
  if(reqDocSlashIndex >= reqDocSlashFiltered.length) reqDocSlashIndex = 0;
  var html = "", pos = 0;
  REQ_DOC_SLASH_GROUPS.forEach(function(group){
    var rows = "", count = 0;
    group.items.forEach(function(item){
      if(!reqDocSlashMatch(item, q)) return;
      count++;
      if(folds[group.name]) return;
      rows += reqDocSlashItemHTML(item, pos++, !reqDocSlashSeed && !!item.aiAction);
    });
    if(!count) return;
    var fold = !searching && !!folds[group.name];
    html += '<button type="button" class="rds-head' + (fold ? " is-fold" : "") + '"'
      + ' data-rds-fold="' + esc(group.name) + '"'
      + ' aria-expanded="' + (fold ? "false" : "true") + '"'
      + ' aria-label="' + esc(group.name) + '，' + count + ' 项' + (fold ? "，已收起" : "") + '">'
      + '<span class="rds-fold-ic">' + icon(fold ? "chevronRight" : "caretDown", 12) + '</span>'
      + esc(group.name)
      + '<span class="rds-fold-n">' + count + '</span>'
      + '</button>';
    if(!fold) html += '<div class="rds-list">' + rows + '</div>';
  });
  if(!html) html = '<div class="rds-empty">没有匹配的块，换个关键词试试</div>';
  box.innerHTML = html;
  reqDocSlashActive();
}
function reqDocSlashCollect(q, folds){
  var out = [];
  REQ_DOC_SLASH_GROUPS.forEach(function(group){
    if(folds[group.name]) return;
    group.items.forEach(function(item){
      if(reqDocSlashMatch(item, q)) out.push(item);
    });
  });
  return out;
}
function renderReqDocSlash(){
  var el = ensureReqDocSlash();
  el.innerHTML = reqDocSlashSearchHTML()
    + '<div class="rds-results"></div>'
    + '<div class="rds-foot">' + (reqDocSlashSeed ? "" : "先写一段内容，AI 写作才有素材 · ")
    + '↑↓ 选择 · Enter 执行 · Esc 关闭</div>';
  renderReqDocSlashResults();
}
function reqDocSlashActive(){
  if(!reqDocSlashEl) return;
  var btns = reqDocSlashEl.querySelectorAll("[data-rds-i]");
  for(var i = 0; i < btns.length; i++){
    var on = i === reqDocSlashIndex;
    btns[i].setAttribute("aria-selected", on ? "true" : "false");
    if(on && btns[i].scrollIntoView) btns[i].scrollIntoView({ block: "nearest" });
  }
}
function closeReqDocSlash(){
  reqDocSlashOpen = false;
  if(reqDocSlashEl) reqDocSlashEl.hidden = true;
}
function reqDocSlashComputeSeed(){
  var caret = reqDocSlashCaret;
  var view = reqDocSlashView();
  var prev = caret && view && typeof view.getParagraphBefore === "function"
    ? view.getParagraphBefore(caret.start) : null;
  reqDocSlashSeed = !!(prev && prev.text && String(prev.text).trim());
}
function openReqDocSlash(x, y, surface){
  reqDocRailHide();
  if(surface) reqDocSlashSurface = surface;
  reqDocSlashComputeSeed();
  reqDocSlashOpen = true;
  reqDocSlashAnchor = { x: x, y: y };
  reqDocSlashIndex = 0;
  reqDocSlashQuery = "";
  renderReqDocSlash();
  var el = reqDocSlashEl;
  el.hidden = false;
  el.style.visibility = "hidden";
  el.style.maxHeight = "";
  var w = el.offsetWidth || 280, h = el.offsetHeight || 360;
  var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var left = Math.max(8, Math.min(x, vw - w - 8));
  var roomBelow = vh - 8 - (y + 24);
  var roomAbove = y - 20 - 8;
  var top, maxH;
  if(h <= roomBelow){ top = y + 24; maxH = h; }
  else if(h <= roomAbove){ top = y - 12 - h; maxH = h; }
  else if(roomBelow >= roomAbove){ top = y + 24; maxH = Math.max(200, roomBelow); }
  else { maxH = Math.max(200, roomAbove); top = Math.max(8, y - 12 - maxH); }
  top = Math.max(8, Math.min(top, vh - 8 - Math.min(400, maxH)));
  el.style.maxHeight = Math.min(400, maxH) + "px";
  el.style.left = Math.round(left) + "px";
  el.style.top = Math.round(top) + "px";
  el.style.visibility = "";
  var input = el.querySelector(".rds-search input");
  if(input){
    setTimeout(function(){
      if(!reqDocSlashOpen || !input) return;
      try{ input.focus({ preventScroll: true }); }catch(e){ /* 焦点失败仍可用鼠标点选 */ }
    }, 20);
  }
}
/* 斜杠 AI：素材取当前光标之前最近的非空段落；替换类改上一段，续写/补验收插到当前光标 */
function reqDocSlashAi(action){
  var caret = reqDocSlashCaret;
  var view = reqDocSlashView();
  if(!caret || !view) return;
  var cap = aiCapability("reqdoc.selection");
  if(cap && cap.available === false){ toast(cap.unavailableReason || "AI 选区处理当前不可用", "warn"); return; }
  var prev = typeof view.getParagraphBefore === "function" ? view.getParagraphBefore(caret.start) : null;
  if(!prev || !prev.text){ toast("先写一句想接着处理的内容，再在下一行输入「/」", "warn"); return; }
  var ctx = typeof view.getSelectionContext === "function"
    ? view.getSelectionContext({ text: prev.text, start: prev.start, end: prev.end }) : null;
  if(!ctx){ toast("读不到上一段内容，请稍后再试", "warn"); return; }
  rdaSel = {
    kind: reqDocSlashSurface === "vditor" ? "vditor" : "univer",
    view: view,
    text: ctx.text, start: ctx.start, end: ctx.end,
    before: ctx.before, after: ctx.after, section: ctx.section,
    insertAt: caret.start
  };
  rdaInstruction = "";
  rdaAnchor = {
    x: reqDocCanvasPointer ? reqDocCanvasPointer.x : window.innerWidth / 2,
    y: reqDocCanvasPointer ? reqDocCanvasPointer.y : 160
  };
  rdaRun(action);
}
/* 斜杠插入块：引用/代码/提示走 HTML 粘贴管线映射成 Univer 块；图片/附件/引用文档接现有入口 */
function runReqDocSlashInsert(kind){
  if(reqDocSlashSurface === "vditor"){ runRrdSlashInsert(kind); return; }
  var at = reqDocSlashCaret && typeof reqDocSlashCaret.start === "number" ? reqDocSlashCaret.start : null;
  if(kind === "docref"){ openReqRefPicker(); return; }
  if(kind === "attachment"){
    var fi = $("reqDocAttachFile");
    if(fi) fi.click(); else toast("附件入口还没准备好，请稍后再试", "warn");
    return;
  }
  if(!reqUniverView) return;
  if(kind === "image"){
    var pick = document.createElement("input");
    pick.type = "file";
    pick.accept = "image/png,image/jpeg,image/gif,image/webp";
    pick.style.display = "none";
    document.body.appendChild(pick);
    pick.addEventListener("change", function(){
      var f = pick.files && pick.files[0];
      try{ pick.remove(); }catch(e){ /* 已移除 */ }
      if(!f) return;
      if(!reqUniverView || typeof reqUniverView.insertFilesAt !== "function"){
        toast("正文还没准备好，请稍后再试", "warn");
        return;
      }
      if(!reqUniverView.insertFilesAt(at, [f])) toast("插入图片失败，请重试", "bad");
      else markReqDocDirty();
    });
    pick.click();
    return;
  }
  var html = "", text = "";
  if(kind === "quote"){
    html = '<blockquote data-doc-type="quote" style="border-left:4px solid var(--border);margin:8px 0;padding:4px 0 4px 12px;">引用内容</blockquote>';
    text = "引用内容";
  }else if(kind === "code"){
    if(typeof reqUniverView.insertCodeBlock !== "function"){
      toast("插入失败：请先把光标放回正文再试", "warn");
      return;
    }
    /* 与飞书/企微一致：插入即纯文本块，语言在块头部条里再换，不先选语言 */
    if(!reqUniverView.insertCodeBlock(at, "")){
      toast("插入失败：请先把光标放回正文再试", "warn");
      return;
    }
    markReqDocDirty();
    return;
  }else if(kind === "callout"){
    rrdCalloutPickOpen(function(type){
      var spec = rrdCalloutSpec(type);
      if(!reqUniverView || typeof reqUniverView.insertHtmlAt !== "function") return;
      var html = '<aside data-doc-type="callout" role="note" style="background:' + spec.bg
        + ';border-left:4px solid ' + spec.border + ';padding:8px 12px;margin:8px 0;border-radius:4px;"><p>'
        + spec.placeholder + '</p></aside>';
      if(!reqUniverView.insertHtmlAt(at, html, spec.placeholder)){
        toast("插入失败：请先把光标放回正文再试", "warn");
        return;
      }
      markReqDocDirty();
    });
    return;
  }else{
    return;
  }
  if(!reqUniverView.insertHtmlAt || !reqUniverView.insertHtmlAt(at, html, text)){
    toast("插入失败：请先把光标放回正文再试", "warn");
    return;
  }
  markReqDocDirty();
}
/* ---------- 新阅读就地编辑的「/」：命令落到 Vditor 自己的工具条与 insertMD ---------- */
var RRD_SLASH_CMD = {
  "doc.command.h1-heading": ["heading", "h1"],
  "doc.command.h2-heading": ["heading", "h2"],
  "doc.command.h3-heading": ["heading", "h3"],
  "doc.command.bullet-list": ["list"],
  "doc.command.order-list": ["ordered-list"],
  "doc.command.check-list": ["check"],
  "doc.command.horizontal-line": ["line"],
  "doc.command.create-table": ["table"]
};
/* 就地编辑选「引用文档」：选择器会抢走焦点，把光标偏移先记下来 */
var rrdInlineRefCaret = null;
function rrdSlashCaretStart(){
  return reqDocSlashCaret && typeof reqDocSlashCaret.start === "number" ? reqDocSlashCaret.start : null;
}
/* 菜单里的搜索框会抢走焦点：执行前把折叠光标放回原偏移，命令才落在正文里 */
function rrdSlashRestoreCaret(view){
  var at = rrdSlashCaretStart();
  if(at != null && view && typeof view.setCaretAt === "function") view.setCaretAt(at);
  return at;
}
function runRrdSlashFormat(cmd){
  var st = rrdInline;
  var view = st && st.view;
  var spec = RRD_SLASH_CMD[cmd];
  if(!view || !spec) return;
  rrdSlashRestoreCaret(view);
  if(!view.command(spec[0], spec[1])){
    toast("插入失败：请先把光标放回正文再试", "warn");
    return;
  }
  rrdInlineMarkDirty();
}
function rrdSlashInsertMarkdown(md, kind){
  var st = rrdInline;
  var view = st && st.view;
  if(!view) return;
  var at = rrdSlashRestoreCaret(view);
  if(!view.insertMarkdown(md, at == null ? undefined : at)){
    toast("插入失败：请先把光标放回正文再试", "warn");
    return;
  }
  rrdInlineMarkDirty();
}
/* 高亮块（callout）：五类文案与导出用同一套色，选中类型后再插入 */
var RRD_CALLOUT_TYPES = [
  { type: "TIP", label: "提示", desc: "蓝 · 补充说明或建议", placeholder: "提示内容", border: "#0969da", bg: "#ddf4ff" },
  { type: "NOTE", label: "说明", desc: "灰 · 中性备注", placeholder: "说明内容", border: "#8f959e", bg: "#f7f8fa" },
  { type: "IMPORTANT", label: "重要", desc: "紫 · 关键结论", placeholder: "重要内容", border: "#8250df", bg: "#fbefff" },
  { type: "WARNING", label: "注意", desc: "黄 · 风险与前置条件", placeholder: "注意内容", border: "#d4a72c", bg: "#fff8c5" },
  { type: "CAUTION", label: "警示", desc: "红 · 严重后果或禁止项", placeholder: "警示内容", border: "#cf222e", bg: "#ffebe9" }
];
var rrdCalloutPickEl = null;
var rrdCalloutPickRun = null;
function rrdCalloutSpec(type){
  for(var i = 0; i < RRD_CALLOUT_TYPES.length; i++){
    if(RRD_CALLOUT_TYPES[i].type === type) return RRD_CALLOUT_TYPES[i];
  }
  return RRD_CALLOUT_TYPES[0];
}
function rrdCalloutPickClose(){
  if(rrdCalloutPickEl) rrdCalloutPickEl.hidden = true;
  rrdCalloutPickRun = null;
}
function rrdCalloutPickElGet(){
  if(rrdCalloutPickEl) return rrdCalloutPickEl;
  var el = document.createElement("div");
  el.className = "rde-toolpop is-callout";
  el.hidden = true;
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "选择高亮块类型");
  el.innerHTML = RRD_CALLOUT_TYPES.map(function(t){
    return '<button type="button" role="menuitem" data-rrd-callout="' + t.type + '">'
      + '<span class="rde-callout-dot" style="background:' + t.bg + ';border-color:' + t.border + '"></span>'
      + '<span class="rde-callout-txt"><b>' + t.label + '</b><small>' + t.desc + '</small></span></button>';
  }).join("");
  el.addEventListener("mousedown", function(e){ e.preventDefault(); });
  el.addEventListener("click", function(e){
    var b = e.target && e.target.closest ? e.target.closest("[data-rrd-callout]") : null;
    if(!b) return;
    var run = rrdCalloutPickRun;
    var type = b.getAttribute("data-rrd-callout");
    rrdCalloutPickClose();
    if(run) run(type);
  });
  document.addEventListener("mousedown", function(e){
    if(!rrdCalloutPickEl || rrdCalloutPickEl.hidden || rrdCalloutPickEl.contains(e.target)) return;
    rrdCalloutPickClose();
  }, true);
  document.addEventListener("keydown", function(e){
    if(!rrdCalloutPickEl || rrdCalloutPickEl.hidden || e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    rrdCalloutPickClose();
  }, true);
  document.body.appendChild(el);
  rrdCalloutPickEl = el;
  return el;
}
function rrdCalloutPickOpen(run){
  var el = rrdCalloutPickElGet();
  rrdCalloutPickRun = run;
  el.hidden = false;
  var w = el.offsetWidth || 220, h = el.offsetHeight || 220;
  var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  var x = reqDocSlashAnchor && typeof reqDocSlashAnchor.x === "number" ? reqDocSlashAnchor.x : 120;
  var y = reqDocSlashAnchor && typeof reqDocSlashAnchor.y === "number" ? reqDocSlashAnchor.y : 120;
  var left = Math.max(8, Math.min(x, vw - w - 8));
  var top = y + 24;
  if(top + h > vh - 8) top = Math.max(8, y - h - 12);
  el.style.left = Math.round(left) + "px";
  el.style.top = Math.round(top) + "px";
}
function rrdSlashAttachment(){
  var st = rrdInline;
  var view = st && st.view;
  if(!view) return;
  var at = rrdSlashRestoreCaret(view);
  /* 菜单打开时记下了所在段落：段尾偏移和下一段段首相同，必须带 block 才插得回原段之后 */
  var block = reqDocSlashCaret && reqDocSlashCaret.block;
  rrdVdAttachPick(view, at == null && !block ? null : { at: at, block: block || null });
}
function runRrdSlashInsert(kind){
  var st = rrdInline;
  var view = st && st.view;
  if(!view) return;
  if(kind === "docref"){
    rrdInlineRefCaret = rrdSlashCaretStart();
    openReqRefPicker();
    return;
  }
  if(kind === "attachment"){ rrdSlashAttachment(); return; }
  var at = rrdSlashCaretStart();
  if(kind === "image"){
    var pick = document.createElement("input");
    pick.type = "file";
    pick.accept = "image/png,image/jpeg,image/gif,image/webp";
    pick.style.display = "none";
    document.body.appendChild(pick);
    pick.addEventListener("change", function(){
      var f = pick.files && pick.files[0];
      try{ pick.remove(); }catch(e){ /* 已移除 */ }
      if(!f || !rrdInline || rrdInline !== st) return;
      reqDocUploadContentImage(f, st.id, true).then(function(img){
        if(!rrdInline || rrdInline !== st || !rrdInline.view) return;
        var alt = String(img.name || "图片").replace(/[\[\]]/g, "");
        if(!rrdInline.view.insertMarkdown("![" + alt + "](" + API.url(img.url) + ")", at == null ? undefined : at)){
          toast("插入图片失败，请重试", "bad");
          return;
        }
        rrdInlineMarkDirty();
      }).catch(function(ex){
        toast(ex && ex.message ? ex.message : "图片上传失败", "bad");
      });
    });
    pick.click();
    return;
  }
  if(kind === "code"){
    /* 与飞书/企微一致：插入即纯文本空块并把光标放进代码，语言进块后再换，不先选语言 */
    if(typeof view.insertCodeBlock === "function"){
      if(!view.insertCodeBlock(at == null ? undefined : at)){
        toast("插入失败：请先把光标放回正文再试", "warn");
      }
      return;
    }
    rrdSlashInsertMarkdown("```\n\n```");
    return;
  }
  if(kind === "quote"){ rrdSlashInsertMarkdown("> 引用内容"); return; }
  if(kind === "callout"){
    rrdCalloutPickOpen(function(type){
      if(!rrdInline || rrdInline !== st || !st.view) return;
      var spec = rrdCalloutSpec(type);
      rrdInlineFocusBody();
      rrdSlashInsertMarkdown("> [!" + spec.type + "]\n> " + spec.placeholder);
    });
    return;
  }
}
/* 关闭菜单/执行后把焦点还给正文：搜索框是真实输入框，收菜单时不能把焦点留在隐藏层 */
function reqDocEditorFocus(){
  var host = reqDocCanvasHost();
  if(!host) return;
  try{
    var input = host.querySelector("[data-u-comp='editor']") || host.querySelector("canvas");
    if(input) input.focus({ preventScroll: true });
  }catch(e){ /* 焦点不影响命令 */ }
}
function runReqDocSlashItem(item){
  if(!item) return;
  var vdSurface = reqDocSlashSurface === "vditor";
  closeReqDocSlash();
  if(vdSurface) rrdInlineFocusBody();
  else reqDocEditorFocus();
  if(item.aiAction){ reqDocSlashAi(item.aiAction); return; }
  if(item.insert){ runReqDocSlashInsert(item.insert); return; }
  if(vdSurface){ runRrdSlashFormat(item.cmd); return; }
  if(reqUniverView && typeof reqUniverView.execute === "function"){
    reqUniverView.execute(item.cmd, item.params);
  }
}
function onReqDocSlashKey(e){
  /* 老编辑页与阅读页可能各绑了一次 document 监听：同一按键只处理一遍 */
  if(e.__hgSlashKey) return;
  e.__hgSlashKey = true;
  var uniActive = isUniverDoc() && !!reqDocCanvasHost();
  var vdActive = vditorInlineRailable();
  if(!uniActive && !vdActive) return;
  if(reqDocVdBlockMenuEl && !reqDocVdBlockMenuEl.hidden && e.key === "Escape"){
    e.preventDefault();
    e.stopPropagation();
    closeReqDocVdBlockMenu();
    return;
  }
  if(reqDocSlashOpen){
    /* 输入法组词中的 Enter / 方向键交给输入法 */
    if(e.isComposing || e.keyCode === 229) return;
    if(e.key === "Escape"){
      e.preventDefault(); e.stopPropagation();
      closeReqDocSlash();
      if(reqDocSlashSurface === "vditor"){
        rrdSlashRestoreCaret(rrdInline && rrdInline.view);
        rrdInlineFocusBody();
      }else{
        reqDocEditorFocus();
      }
      return;
    }
    if(e.key === "ArrowDown" || e.key === "ArrowUp"){
      e.preventDefault(); e.stopPropagation();
      var n = reqDocSlashFiltered.length;
      if(!n) return;
      reqDocSlashIndex = (reqDocSlashIndex + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
      reqDocSlashActive();
      return;
    }
    if(e.key === "Enter" || e.key === "Tab"){
      e.preventDefault(); e.stopPropagation();
      runReqDocSlashItem(reqDocSlashFiltered[reqDocSlashIndex]);
      return;
    }
    return;
  }
  if(reqDocReadOnly || roleReadOnly()) return;
  if(e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  if(e.key !== "/" && e.code !== "Slash") return;
  var surface, view, host;
  if(vdActive){
    surface = "vditor"; view = rrdInline.view; host = view.el;
  }else if(uniActive){
    surface = "univer"; view = reqUniverView; host = reqDocCanvasHost();
  }else{
    return;
  }
  if(!host || !host.contains(e.target)) return;
  if(e.target.closest && e.target.closest(surface === "vditor"
    ? ".vditor-toolbar,.vditor-panel,.vditor-tip" : "[data-u-comp='ribbon-toolbar'],[data-u-comp='ribbon-header-menu']")) return;
  var caret = view && typeof view.getCaret === "function" ? view.getCaret() : null;
  /* 行首、空格后、正文中间都唤起；跨行选中时仍留给普通输入 */
  if(!caret || !caret.collapsed) return;
  e.preventDefault();
  e.stopPropagation();
  reqDocSlashSurface = surface;
  reqDocSlashCaret = { start: caret.start, block: caret.block || null };
  var rect = typeof view.getCaretRect === "function" ? view.getCaretRect() : null;
  var x, y;
  if(rect){
    x = rect.left;
    y = rect.top;
  }else if(surface === "univer" && reqDocCanvasPointer && reqDocPointerInHost(reqDocCanvasPointer.x, reqDocCanvasPointer.y)){
    x = reqDocCanvasPointer.x;
    y = reqDocCanvasPointer.y;
  }else{
    var r = host.getBoundingClientRect();
    x = r.left + r.width * 0.18;
    y = r.top + 80;
  }
  openReqDocSlash(x, y);
}

function setReqDocCommentsOpen(open, opts){
  var page = $("reqDocEditPage");
  if(!page) return;
  reqDocCommentsOpen = !!open;
  page.classList.toggle("cmts-open", reqDocCommentsOpen);
  /* 复用阅读页的浮层让位：评论侧栏展开时收起右下 AI 悬浮球，避免压住「发表评论」 */
  document.body.classList.toggle("doc-cmt-open", reqDocCommentsOpen);
  var btn = $("reqDocCommentsBtn");
  if(btn) btn.setAttribute("aria-pressed", reqDocCommentsOpen ? "true" : "false");
  if(reqDocCommentsOpen){
    var panel = $("reqDocCommentsPanel");
    if(panel) panel.classList.remove("folded");
    if(editingDocId && !edCommentRows.length) loadReqDocComments(editingDocId);
    if(opts && opts.focus) setTimeout(function(){ var ta = $("reqDocCommentInput"); if(ta) ta.focus(); }, 60);
  }
}
function syncReqDocCommentBadge(){
  var badge = $("reqDocCommentsBadge");
  var btn = $("reqDocCommentsBtn");
  var n = 0;
  edCommentRows.forEach(function(c){ if(c && !c.resolved) n++; });
  if(badge){
    badge.hidden = !n;
    badge.textContent = n > 99 ? "99+" : String(n);
  }
  if(btn){
    btn.title = n ? "评论（" + n + " 条未解决）" : "评论";
    btn.setAttribute("aria-label", n ? "评论（" + n + " 条未解决）" : "评论");
  }
}
function syncReqDocFollowBtn(){
  var btn = $("reqDocFollowBtn");
  if(!btn) return;
  var on = !!editingMeta.following;
  var tip = on ? "取消关注" : "关注：新评论与文档更新会在通知里提醒你";
  btn.classList.toggle("is-follow", on);
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  btn.setAttribute("data-tip", tip);
  btn.setAttribute("title", tip);
  btn.setAttribute("aria-label", on ? "取消关注" : "关注这篇文档");
}
function toggleReqDocFollow(){
  if(!editingDocId) return;
  var docId = editingDocId;
  var on = !editingMeta.following;
  (on ? API.put("/api/req-docs/" + encodeURIComponent(docId) + "/watch")
      : API.del("/api/req-docs/" + encodeURIComponent(docId) + "/watch"))
    .then(function(r){
      var val = r && r.following != null ? !!r.following : on;
      editingMeta.following = val;
      reqDocApplyFollowState(docId, val);
      syncReqDocFollowBtn();
      toast(val ? "已关注，新评论与文档更新会在通知里提醒你" : "已取消关注", "fs");
    })
    .catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
}
function loadReqDocComments(docId, opts){
  opts = opts || {};
  var list = $("reqDocCommentList");
  var count = $("reqDocCommentsCount");
  var form = $("reqDocCommentForm");
  if(!list) return;
  var sameDoc = edCommentRowsDocId === docId;
  if(!sameDoc){
    edCommentRowsDocId = docId;
    edCommentRows = [];
    cmtAiReset("editor");
  }
  syncReqDocCommentBadge();
  /* 同篇文档刷新不铺「加载中…」：innerHTML 重置会把滚动条弹回顶部，
     回复后整列跳回最上面；记锚点评论在视口内的位置，渲染完回填 */
  var keep = null;
  if(sameDoc && list.firstChild){
    var anchorId = opts.anchorId ? String(opts.anchorId) : null;
    var anchorEl = anchorId ? list.querySelector('[data-comment-id="' + (window.CSS && CSS.escape ? CSS.escape(anchorId) : anchorId) + '"]') : null;
    keep = {
      top: list.scrollTop,
      anchorId: anchorEl ? anchorId : null,
      anchorTop: anchorEl ? anchorEl.getBoundingClientRect().top - list.getBoundingClientRect().top : 0
    };
  }else{
    list.innerHTML = '<div class="reqdoc-comment-empty">加载中…</div>';
  }
  if(form) form.style.display = reqDocCanComment ? "" : "none";
  syncCmtAiSummaryBtn("editor");
  renderCmtAi("editor");
  API.getAllPages("/api/req-docs/" + encodeURIComponent(docId) + "/comments", {}).then(function(rows){
    if(editingDocId !== docId) return;
    edCommentRows = rows || [];
    /* 列表/目录角标按全量评论（含回复）更新，避免筛选后统计变少 */
    var sum = edCommentTreeCounts();
    reqDocApplyCommentCount(docId, sum.total, sum.unresolved);
    renderEdComments();
    if(keep){
      list.scrollTop = keep.top;
      if(keep.anchorId){
        var held = list.querySelector('[data-comment-id="' + (window.CSS && CSS.escape ? CSS.escape(keep.anchorId) : keep.anchorId) + '"]');
        if(held) list.scrollTop += (held.getBoundingClientRect().top - list.getBoundingClientRect().top) - keep.anchorTop;
      }
    }
  }).catch(function(ex){
    if(editingDocId !== docId) return;
    list.innerHTML = '<div class="reqdoc-comment-empty">' + esc(ex.message || "评论加载失败") + '</div>';
  });
}
/* 全量评论计数：总数与未解决数都含各层回复，用于文档列表角标 */
/* 全量评论计数：总数含各层回复；未解决只算顶层（回复随主评论解决），与 counts 接口口径一致 */
function edCommentTreeCounts(){
  var total = 0, unresolved = 0;
  function walk(c, top){
    if(!c) return;
    total++;
    if(top && !c.resolved) unresolved++;
    (c.replies || []).forEach(function(r){ walk(r, false); });
  }
  (edCommentRows || []).forEach(function(c){ walk(c, true); });
  return { total: total, unresolved: unresolved };
}
function edCommentFilterEmptyHTML(){
  if(edCommentFilter === "unresolved") return UI.colEmpty("没有未解决的评论", "check", "已解决的评论在「全部」里查看");
  if(edCommentFilter === "mine") return UI.colEmpty("没有提到你的评论", "user", "@你的评论会收在这里");
  return UI.colEmpty("还没有评论", "inbox");
}
function syncEdCommentFilterBar(counts){
  var bar = $("edcFilter");
  if(!bar) return;
  var btns = bar.querySelectorAll("[data-ed-cfilter]");
  for(var i = 0; i < btns.length; i++){
    var k = btns[i].getAttribute("data-ed-cfilter");
    btns[i].setAttribute("aria-pressed", k === edCommentFilter ? "true" : "false");
    var slot = btns[i].querySelector(".n");
    if(slot) slot.textContent = counts[k] ? String(counts[k]) : "";
  }
}
function setEdCommentFilter(f){
  var next = f === "all" || f === "mine" ? f : "unresolved";
  if(next === edCommentFilter) return;
  edCommentFilter = next;
  var list = $("reqDocCommentList");
  if(list) list.scrollTop = 0;
  renderEdComments();
}
function renderEdComments(){
  var list = $("reqDocCommentList");
  if(!list) return;
  var count = $("reqDocCommentsCount");
  if(count) count.textContent = edCommentRows.length ? "（" + edCommentRows.length + "）" : "";
  syncReqDocCommentBadge();
  var uid = rt.currentUser && rt.currentUser.id;
  var counts = { unresolved: 0, all: edCommentRows.length, mine: 0 };
  edCommentRows.forEach(function(c){
    if(!c.resolved) counts.unresolved++;
    if(rrdMentionedToMe(c, uid)) counts.mine++;
  });
  syncEdCommentFilterBar(counts);
  var keepTop = list.scrollTop;
  var setList = function(html){ list.innerHTML = html; list.scrollTop = keepTop; };
  var scope = edCommentFilter === "mine"
    ? edCommentRows.filter(function(c){ return rrdMentionedToMe(c, uid); })
    : (edCommentFilter === "unresolved" ? edCommentRows.filter(function(c){ return !c.resolved; }) : edCommentRows);
  if(!scope.length){
    setList(edCommentFilterEmptyHTML());
    syncReqDocCommentDecorations();
    return;
  }
  setList(scope.map(function(c){ return renderCommentThread(c); }).join(""));
  syncReqDocCommentDecorations();
}
/* 编辑态评论锚点：未解决且有引用原文的评论，在 Univer 正文里渲染成黄色高亮。
   同一段文字被多条评论引用时按出现顺序各占一处，避免高亮叠在一起。 */
function syncReqDocCommentDecorations(){
  if(!reqUniverView || typeof reqUniverView.setCommentDecorations !== "function") return;
  var items = [], used = Object.create(null);
  edCommentRows.forEach(function(c){
    if(!c || c.resolved || c.parentId || !c.quoteText) return;
    var hits = typeof reqUniverView.findQuoteHits === "function"
      ? (reqUniverView.findQuoteHits(c.quoteText) || []) : [];
    for(var i = 0; i < hits.length; i++){
      var key = hits[i].start + ":" + hits[i].end;
      if(used[key]) continue;
      used[key] = true;
      items.push({ id: c.id, start: hits[i].start, end: hits[i].end });
      break;
    }
  });
  reqUniverView.setCommentDecorations(items);
}
/* 点击正文高亮后，把右侧对应评论滚进视野并短暂描边 */
function focusEdComment(id){
  if(!id) return;
  var list = $("reqDocCommentList");
  if(!list) return;
  var sel = '[data-comment-id="' + (window.CSS && CSS.escape ? CSS.escape(String(id)) : String(id)) + '"]';
  var item = list.querySelector(sel);
  if(!item) return;
  var prev = list.querySelector(".reqdoc-comment-item.is-located");
  if(prev && prev !== item) prev.classList.remove("is-located");
  item.classList.add("is-located");
  try{ item.scrollIntoView({ block: "center", behavior: "smooth" }); }
  catch(e){ item.scrollIntoView(); }
  setTimeout(function(){ item.classList.remove("is-located"); }, 1800);
}
function renderCommentThread(c){
  return renderCommentItem(c, 0);
}
function renderCommentItem(c, depth){
  depth = depth || 0;
  var isReply = depth > 0;
  var resolvedBadge = c.resolved ? '<span class="reqdoc-resolved-badge">已解决</span>' : '';
  var taskLink = c.taskId ? '<a class="reqdoc-comment-tasklink" href="#" data-comment-task="' + esc(c.taskId) + '">已转工作项</a>' : '';
  var actions = '';
  if(!roleReadOnly()){
    actions = '<div class="reqdoc-comment-actions-r">';
    /* 多轮回复：任意层级都可再回复；解决/转工作项仍只在顶层，避免子树各自一套状态 */
    actions += '<button class="btn sm soft" type="button" data-reply-comment="' + esc(c.id) + '" data-reply-user="' + esc(c.userName || "") + '">回复</button>';
    if(!isReply) actions += '<button class="btn sm soft" type="button" data-resolve-comment="' + esc(c.id) + '" data-resolved="' + (c.resolved ? "1" : "0") + '">' + (c.resolved ? '重新打开' : '解决') + '</button>';
    if(!c.taskId) actions += '<button class="btn sm soft" type="button" data-totask-comment="' + esc(c.id) + '">转工作项</button>';
    if(c.deletable) actions += '<button class="btn sm danger" type="button" data-del-comment="1">删除</button>';
    actions += '</div>';
  }
  var html = '<div class="reqdoc-comment-item' + (isReply ? ' is-reply' : '') + (c.resolved ? ' is-resolved' : '') + '" data-comment-id="' + esc(c.id) + '">'
    + '<div class="reqdoc-comment-head">'
    +   '<span class="reqdoc-comment-user">' + esc(c.userName || "—") + '</span>'
    +   resolvedBadge + taskLink
    +   '<span class="reqdoc-comment-time">' + esc(fmtTs(c.createdAt) || "—") + '</span>'
    + '</div>'
    + (c.quoteText ? docQuoteHTML(c.quoteText, isSheetDoc(), c.id, true) : '')
    + '<div class="reqdoc-comment-body">' + esc(c.content) + '</div>'
    + rrdCommentAttachmentsHTML(c.attachments)
    + cmtAiSugHTML("editor", c)
    + actions
    + '</div>';
  var kids = c.replies || [];
  if(kids.length){
    html += '<div class="reqdoc-comment-replies' + (depth >= 1 ? ' is-deep' : '') + '">';
    kids.forEach(function(r){ html += renderCommentItem(r, depth + 1); });
    html += '</div>';
  }
  return html;
}
function setReqDocReplyTo(commentId, userName){
  reqDocReplyTo = commentId || null;
  var chip = $("reqDocCommentReplyChip");
  var txt = $("reqDocCommentReplyText");
  if(chip) chip.hidden = !reqDocReplyTo;
  if(txt) txt.textContent = userName || "";
  if(reqDocReplyTo && $("reqDocCommentInput")) $("reqDocCommentInput").focus();
}
function submitReqDocComment(){
  if(!editingDocId || !reqDocCanComment){
    toast(roleReadOnly() ? "查看者不能发表评论" : "你对此文档只有查看权限，不能评论或回复", "warn");
    return;
  }
  var ta = $("reqDocCommentInput");
  var content = (ta && ta.value || "").trim();
  var pending = docCommentFilesOf("editor").slice();
  /* 对齐阅读侧栏：只发附件也可以，正文用占位文案满足后端必填 */
  if(!content && !pending.length){ toast("评论内容不能为空", "warn"); if(ta) ta.focus(); return; }
  /* 评论里写「@AI助手 …」不落评论：交给助手按同一套写动作识别并确认，避免误发 */
  if(!pending.length && content.indexOf("@") >= 0){
    var ask = aiMentionAsk(content);
    if(ask !== null){
      if(!ask){ toast("在 @AI助手 后面写下要它做的事，例如「两小时后提醒我」", "warn"); if(ta) ta.focus(); return; }
      import("../core/assistant.js").then(function(a){
        if(!a.isAssistantEnabled()){ postReqDocComment(content, pending, ta); return; }
        if(a.isAssistantBusy()){ toast("问沙漏正在处理上一条，稍后再发；内容已保留", "warn"); return; }
        a.openAssistantWith(ask, { send: true });
        if(ta) ta.value = "";
        setReqDocCommentQuote(null);
        setReqDocReplyTo(null);
        cmtAiClearDraftTag("editor");
        toast("已交给问沙漏，请在面板里确认", "fs");
      }).catch(function(){ postReqDocComment(content, pending, ta); });
      return;
    }
  }
  postReqDocComment(content, pending, ta);
}
function postReqDocComment(content, pending, ta){
  if(!editingDocId) return;
  var btn = $("reqDocCommentSend");
  if(btn && btn.disabled) return;
  if(btn) btn.disabled = true;
  var docId = editingDocId;
  var body = { content: content || "上传了附件" };
  if(reqDocCommentQuote) body.quoteText = reqDocCommentQuote;
  if(reqDocReplyTo) body.parentId = reqDocReplyTo;
  var mentionIds = reqDocCommentMention ? reqDocCommentMention.idsInText(content) : [];
  if(mentionIds.length) body.mentionUserIds = mentionIds;
  /* 回复时锚到被回复的那条，发表后列表留在这条的位置，不跳回顶部 */
  var anchorCommentId = reqDocReplyTo || null;
  API.post("/api/req-docs/" + encodeURIComponent(docId) + "/comments", body).then(function(created){
    if(!created || !created.id) return 0;
    if(!anchorCommentId) anchorCommentId = created.id;
    if(!pending.length) return 0;
    return uploadDocCommentFiles(created.id, pending);
  }).then(function(failed){
    if(ta) ta.value = "";
    clearDocCommentFiles("editor");
    if(reqDocCommentMention){ reqDocCommentMention.close(); reqDocCommentMention.clearPicked(); }
    setReqDocCommentQuote(null);
    setReqDocReplyTo(null);
    cmtAiClearDraftTag("editor");
    if(failed) toast("评论已发表，" + failed + " 个附件上传失败", "warn");
    else if(pending.length) toast("评论已发表，附件已上传", "fs");
    loadReqDocComments(docId, { anchorId: anchorCommentId });
  }).catch(function(ex){ toast(ex.message || "评论发表失败", "bad"); })
  .then(function(){ if(btn) btn.disabled = false; });
}
function resolveReqDocComment(commentId, resolved){
  if(!editingDocId) return;
  API.put("/api/req-docs/" + encodeURIComponent(editingDocId) + "/comments/" + encodeURIComponent(commentId) + "/resolve",
    { resolved: !resolved }).then(function(){
    loadReqDocComments(editingDocId, { anchorId: commentId });
    toast(resolved ? "已重新打开" : "已标记为解决", "fs");
  }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
}
/* 编辑态评论按 id 找完整对象（含各层回复），删除前判断是否已转工作项 */
function edCommentById(commentId){
  var found = null;
  function walk(c){
    if(found) return;
    if(String(c.id) === String(commentId)){ found = c; return; }
    (c.replies || []).forEach(walk);
  }
  edCommentRows.forEach(walk);
  return found;
}
function commentToTask(commentId){
  if(!editingDocId) return;
  var docId = editingDocId;
  var docReqId = (editingMeta && editingMeta.reqId) || "";
  var visWarn = reqDocTaskVisWarn(editingMeta);
  function convert(projectId){
    var ask = projectId ? Promise.resolve(true)
      : UI.showConfirm({ title: "转为工作项", msg: "将这条评论转为待办工作项？"
          + (visWarn ? "<br><br>" + visWarn : ""), okText: "转为工作项" });
    ask.then(function(ok){
      if(!ok) return;
      var url = "/api/req-docs/" + encodeURIComponent(docId) + "/comments/" + encodeURIComponent(commentId) + "/to-task";
      if(projectId) url += "?reqId=" + encodeURIComponent(projectId);
      API.post(url)
        .then(function(task){
          loadReqDocComments(docId);
          toast("已创建工作项「" + (task.title || "") + "」", "fs");
        }).catch(function(ex){ toast(ex.message || "转工作项失败", "bad"); });
    });
  }
  if(docReqId) convert("");
  else openReqDocTaskProjectDialog(convert, visWarn);
}
function deleteReqDocComment(commentId){
  if(!editingDocId || !commentId) return;
  var c = edCommentById(commentId);
  var msg = c && c.taskId
    ? "这条评论已转为工作项，删除后不可恢复，与工作项的转项记录也将丢失。"
    : "确定删除这条评论？";
  UI.showConfirm({ title: "删除评论", msg: msg, okText: "删除评论", danger: true }).then(function(ok){
    if(!ok) return;
    API.del("/api/req-docs/" + encodeURIComponent(editingDocId) + "/comments/" + encodeURIComponent(commentId)).then(function(){
      loadReqDocComments(editingDocId);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}

/* ---------- 文档附件 ---------- */

function loadReqDocAttachments(docId, opts){
  opts = opts || {};
  var list = opts.list || $("reqDocAttachList");
  var count = opts.count || $("reqDocAttachCount");
  if(!list) return;
  if(!opts.reader){
    var uploadBtn = $("reqDocAttachUpload");
    var kit = $("reqDocAttachKit");
    if(uploadBtn) uploadBtn.style.display = roleReadOnly() ? "none" : "";
    if(kit) kit.style.display = roleReadOnly() ? "none" : "";
  }
  var key = String(docId);
  list.dataset.docId = key;
  list.innerHTML = '<div class="tl-empty">加载中…</div>';
  return API.getAllPages("/api/req-docs/" + encodeURIComponent(docId) + "/attachments").then(function(rows){
    if(list.dataset.docId !== key) return;
    rows = rows || [];
    list.__attList = rows;
    if(count) count.textContent = rows.length ? "（" + rows.length + "）" : "";
    if(!rows.length){ list.innerHTML = opts.reader ? rrdRelNone("暂无附件") : UI.colEmpty("暂无附件", "inbox"); return; }
    /* 阅读页附件可上传（能评论即可）、可删除（需可写）；编辑页沿用原来的可写判断 */
    list.innerHTML = '<div class="att-chips">' + rows.map(function(a){
      return attachmentChipHTML(a, { removable: opts.reader ? rrdCanWrite : !roleReadOnly() });
    }).join("") + '</div>';
  }).catch(function(){
    if(list.dataset.docId !== key) return;
    list.innerHTML = opts.reader ? rrdRelNone("附件加载失败", true) : UI.colEmpty("附件加载失败", "alertCircle");
  });
}
function refreshReqDocAttachList(docId, target){
  target = target || {};
  if(target.reader){
    /* 上传期间换了文档：容器已属于另一篇，不能把旧文档的附件灌进来 */
    if(String(splitDocId) !== String(docId)) return;
    loadReqDocAttachments(docId, { list: $("rrdRelAtts"), count: $("rrdRelAttCount"), reader: true });
    return;
  }
  if(String(editingDocId) !== String(docId)) return;
  loadReqDocAttachments(docId);
}
function uploadReqDocAttachments(files, target){
  target = target || {};
  var docId = target.docId || editingDocId;
  if(!docId || roleReadOnly() || !files || !files.length) return;
  var list = target.list || $("reqDocAttachList");
  var current = list && list.__attList ? list.__attList.length : 0;
  var res = validateFiles(files, current);
  reportRejected(res.rejected);
  if(!res.ok.length) return;
  var path = "/api/req-docs/" + encodeURIComponent(docId) + "/attachments";
  var done = 0, failed = 0;
  var chain = Promise.resolve();
  res.ok.forEach(function(f){
    chain = chain.then(function(){
      return uploadAttachment(path, f).then(function(){ done++; }, function(){ failed++; });
    });
  });
  chain.then(function(){
    refreshReqDocAttachList(docId, target);
    if(failed) toast("上传完成：" + done + " 成功，" + failed + " 失败", "warn");
    else toast(done > 1 ? "已上传 " + done + " 个附件" : "附件上传成功", "fs");
  });
}
function deleteReqDocAttachment(attachId, target){
  target = target || {};
  var docId = target.docId || editingDocId;
  if(!docId) return;
  UI.showConfirm({ title: "删除附件", msg: "确定删除这个附件？文件将不可恢复。", okText: "删除", danger: true }).then(function(ok){
    if(!ok) return;
    API.del("/api/attachments/" + encodeURIComponent(attachId)).then(function(){
      refreshReqDocAttachList(docId, target);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}

/* ---------- 打印 / 导出 PDF ---------- */

function printReqDoc(){
  if(!editingDocId) return;
  var bodyHtml;
  if(isMarkdownDoc()){
    var preview = $("reqDocMdPreview");
    bodyHtml = preview ? preview.innerHTML : "";
  }else if(isUniverDoc()){
    bodyHtml = reqUniverView ? reqDocHtmlPadImg(snapshotToHtml(reqUniverView.getSnapshot())) : "";
  }else if(isSheetDoc()){
    bodyHtml = reqSheetView ? sheetSnapshotToHtml(reqSheetView.getSnapshot()) : "";
  }else{
    bodyHtml = reqEditor ? reqEditor.getContents() : "";
  }
  if(!bodyHtml || !bodyHtml.trim()){ toast("正文为空，没有可打印的内容", "warn"); return; }
  var title = editingMeta.title || "文档";
  var win = window.open("", "_blank");
  if(!win){ toast("浏览器阻止了弹出窗口，请允许后重试", "warn"); return; }
  win.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title>'
    + '<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.7;font-size:14px;color:#222;}'
    + 'h1{font-size:22px;border-bottom:1px solid #ddd;padding-bottom:8px;}img{max-width:100%;}table{border-collapse:collapse;width:100%;}td,th{border:1px solid #ccc;padding:6px 8px;}'
    + '.code-copy{display:none;}'
    + '@media print{body{margin:0;max-width:none;}}</style></head><body>'
    + '<h1>' + esc(title) + '</h1>' + bodyHtml + '</body></html>');
  win.document.close();
  setTimeout(function(){ win.print(); }, 300);
}

/* ---------- 草稿自动保存与恢复 ---------- */

var reqDocDraftTimer = null;
function draftKey(docId){ return "hg.docDraft:" + docId; }
function fmtDraftClock(ts){
  var d = new Date(ts);
  var p = function(n){ return n < 10 ? "0" + n : String(n); };
  return p(d.getHours()) + ":" + p(d.getMinutes());
}
/* localStorage 每源约 5MB，内嵌图片的大正文存不下，序列化本身也拖慢编辑 */
var REQ_DOC_DRAFT_MAX_CHARS = 1500000;
var reqDocDraftSkipWarnedId = null;
/* 草稿恢复确认框还开着的时候，任何保存 / 草稿写入都不许动这份草稿：
   用户还没决定「恢复还是放弃」，先删或先覆盖都等于替他做了决定。 */
var reqDocDraftPromptDocId = null;
function warnReqDocDraftSkipped(){
  if(reqDocDraftSkipWarnedId === editingDocId) return;
  reqDocDraftSkipWarnedId = editingDocId;
  toast("正文较大（含图片），本机草稿已停用；请留意顶部自动保存状态", "warn");
}
function scheduleDraftSave(){
  if(reqDocDraftTimer) clearTimeout(reqDocDraftTimer);
  reqDocDraftTimer = setTimeout(function(){
    if(!editingDocId || reqDocReadOnly || !reqDocDirty) return;
    /* 恢复确认框还开着：不能拿当前正文盖掉用户那份草稿 */
    if(reqDocDraftPromptDocId === editingDocId) return;
    var key = draftKey(editingDocId);
    try{
      var content = getEditorContent();
      if(!content) return;
      if(content.length > REQ_DOC_DRAFT_MAX_CHARS){
        localStorage.removeItem(key);
        warnReqDocDraftSkipped();
        return;
      }
      var ts = Date.now();
      localStorage.setItem(key, JSON.stringify({ content: content, title: editingMeta.title || "", ts: ts, format: editingMeta.format }));
      var saved = $("reqDocSaved");
      if(saved && reqDocDirty){
        /* 只在本机落草稿后追加暂存时间，让用户看得见「丢了也没丢太多」 */
        var base = String(saved.textContent || "有未保存的修改").replace(/ · 本地暂存 \d{2}:\d{2}$/, "");
        saved.textContent = base + " · 本地暂存 " + fmtDraftClock(ts);
      }
    }catch(e){
      try{ localStorage.removeItem(key); }catch(e2){ /* 存储不可用 */ }
      warnReqDocDraftSkipped();
    }
  }, 3000);
}
/* 草稿正文前 N 字预览：让用户在确认框里就能判断「这是不是我要的那一版」，而不是恢复完才发现内容不对 */
var REQ_DOC_DRAFT_PREVIEW_CHARS = 80;
function draftPreviewText(draft){
  var raw = String((draft && draft.content) || "");
  var text = raw;
  try{
    if(draft && draft.format === "univer"){
      var snap = parseSnapshot(raw);
      if(snap) text = snapshotToText(snap);
    }else if(draft && draft.format === "sheet"){
      var sheetSnap = parseSheetSnapshot(raw);
      if(sheetSnap) text = sheetSnapshotText(sheetSnap);
    }
  }catch(e){ text = raw; }
  text = String(text || "").replace(/\s+/g, " ").trim();
  if(text.length > REQ_DOC_DRAFT_PREVIEW_CHARS) text = text.slice(0, REQ_DOC_DRAFT_PREVIEW_CHARS) + "…";
  return text;
}
/* 恢复草稿后先不自动保存：把正文交给用户确认，避免一恢复就把服务器上更新的内容顶掉。
   草稿本身留在 localStorage，直到用户真的保存（或主动放弃）才清。 */
function markReqDocDraftRestored(){
  if(reqDocReadOnly) return;
  clearReqDocAutoTimers();
  reqDocDirty = true;
  reqDocSaveState = "restored";
  renderReqDocSaveState();
  updateReqDocCount();
}
function checkDraftRecovery(docId){
  try{
    var raw = localStorage.getItem(draftKey(docId));
    if(!raw) return;
    var draft = JSON.parse(raw);
    if(!draft || !draft.content || Date.now() - draft.ts > 7 * 86400000){ localStorage.removeItem(draftKey(docId)); return; }
    var label = rrdDraftAgoLabel(draft.ts);
    /* 服务器版本比草稿新：恢复会顶掉别人（或自己在别处）刚保存的内容，必须让用户明确知道 */
    var serverTs = Date.parse(editingMeta.updatedAt) || reqDocLastSavedTs || 0;
    var serverNewer = serverTs > draft.ts;
    var preview = draftPreviewText(draft);
    var msg = "检测到 " + label + "（" + fmtDraftClock(draft.ts) + "）的自动保存草稿，是否恢复？"
      + (preview ? '<div class="draft-preview">' + esc(preview) + '</div>' : "")
      + (serverNewer
          ? '<div class="draft-warn">服务器版本更新于 ' + esc(fmtTs(editingMeta.updatedAt))
            + '，恢复草稿会覆盖它。覆盖前的版本仍可在「历史版本」里找回。</div>'
          : "")
      + "<div>恢复后不会自动保存：确认内容无误，再按 Ctrl/⌘+S 或点「保存」落库。</div>";
    reqDocDraftPromptDocId = docId;
    UI.showConfirm({
      title: serverNewer ? "服务器版本比草稿新" : "恢复未保存的草稿",
      msg: msg,
      okText: serverNewer ? "仍然恢复" : "恢复草稿",
      cancelText: "放弃"
    }).then(function(ok){
      reqDocDraftPromptDocId = null;
      if(!ok){ localStorage.removeItem(draftKey(docId)); return; }
      /* 草稿只在真正写进编辑器之后才删：编辑器没就绪 / 写入失败都要留着，刷新后还能再试 */
      Promise.resolve(reqDocUpgradePromise).then(function(){
        function afterRestore(){
          if(isUniverDoc() && !reqUniverView) return false;
          /* 草稿里带了未保存的标题（旧草稿没有该字段）：一并恢复，保存时随正文落库 */
          if(draft.title && draft.title !== editingMeta.title){
            var titleInput = $("reqDocTitle");
            if(titleInput && !titleInput.disabled){
              titleInput.value = draft.title;
              editingMeta.title = draft.title;
              syncRrdDocTitle();
              syncReqDocPageHead();
            }
          }
          markReqDocDraftRestored();
          toast("已恢复草稿，确认内容后按 Ctrl/⌘+S 保存", "fs");
          return true;
        }
        var draftFormat = draft.format || editingMeta.format;
        /* 旧版全页编辑把 Markdown 升级成了 Univer 快照：现在改回 Markdown 编辑器，
           快照草稿先转成 Markdown 再恢复，不能把 JSON 灌进源码框 */
        if(draftFormat === "univer" && isMarkdownDoc()){
          var snap = parseSnapshot(draft.content);
          if(!snap){
            localStorage.removeItem(draftKey(docId));
            toast("旧版草稿格式无法识别，已删除该草稿", "warn");
            return false;
          }
          /* Markdown 文档已不再读时升级，Univer 组件可能没加载：快照转 HTML 前先补齐 */
          return Promise.all([docEditorDep().then(function(ed){ return ed.ensureVendor(); }), loadDocUniverIO()]).then(function(){
            return htmlToMarkdown(snapshotToHtml(snap));
          }).then(function(md){
            md = String(md || "");
            var appPrefix = (location.origin || "") + (API.base || "");
            if(appPrefix) md = md.split(appPrefix).join("");
            if(!md.trim()) throw new Error("草稿转换后为空");
            return setEditorContent(md, "markdown");
          }).then(afterRestore);
        }
        if(draftFormat === "univer" && !isUniverDoc()){
          toast("新编辑器尚未就绪，草稿暂时无法恢复，请刷新后重试", "warn");
          return false;
        }
        /* 在线文档是异步挂载：要等挂载完成再置脏，否则会被 mountReqUniver 里的复位清掉 */
        return Promise.resolve(setEditorContent(draft.content, draftFormat)).then(afterRestore);
      }).then(function(restored){
        if(restored) localStorage.removeItem(draftKey(docId));
      }).catch(function(ex){
        toast((ex && ex.message) || "草稿恢复失败，草稿已保留，刷新后可重试", "bad");
      });
    }).catch(function(){
      /* 确认框本身出错：别让「待答复」标记一直挂着，否则草稿永远清不掉 */
      reqDocDraftPromptDocId = null;
    });
  }catch(e){ reqDocDraftPromptDocId = null; }
}
function clearDraftOnSave(docId){
  /* 确认框未答复前不删草稿：这次保存可能是挂载期的伪自动保存，删了用户就没得选了 */
  if(reqDocDraftPromptDocId === docId) return;
  try{ localStorage.removeItem(draftKey(docId)); }catch(e){ /* 忽略 */ }
}
function getEditorContent(){
  if(isUniverDoc()) return reqUniverView ? reqDocSnapStrip(JSON.stringify(reqUniverView.getSnapshot())) : "";
  if(isSheetDoc()) return reqSheetView ? reqDocSnapStrip(JSON.stringify(reqSheetView.getSnapshot())) : "";
  if(editingMeta.format === "html" && reqEditor) return reqEditor.getContents();
  var ta = $("reqDocMdCanvas");
  return ta ? ta.value : "";
}
function setEditorContent(content, format){
  if(isSheetDoc()){
    return mountReqSheet(format === "sheet" ? parseSheetSnapshot(content) : null);
  }
  if(isUniverDoc()){
    /* 草稿恢复：快照 JSON 直接重挂；旧格式草稿（Markdown / HTML）先转成正文再挂载 */
    if(format === "univer"){
      var snap = parseSnapshot(content);
      return mountReqUniver(snap, snap ? "" : "");
    }
    if(format === "markdown"){
      return loadMarkdownLib().then(function(){
        var html = "";
        try{ html = window.marked.parse(content || "", { gfm: true, breaks: false }); }catch(e){ html = ""; }
        return mountReqUniver(null, reqDocHtmlPadImg(html || plainTextToHtml(content || "")));
      });
    }
    return mountReqUniver(null, reqDocHtmlPadImg(content || ""));
  }
  if(format === "html" && reqEditor){ reqEditor.setContents(reqDocHtmlPadImg(content)); return; }
  var ta = $("reqDocMdCanvas");
  if(ta){ ta.value = content; renderMarkdownPreview(); }
}

/* ---------- 历史版本：列表、阅读、对比、恢复 ---------- */

var reqDocHistories = [];
var reqDocHistorySel = null;
var reqDocHistoryTarget = "current";
/* 历史弹窗与编辑器解耦：阅读模式也能打开；docId 记录目标文档，fromReader 决定恢复后回到哪里 */
var reqDocHistoryDocId = null;
var reqDocHistoryFromReader = false;
var reqDocHistoryCanRestore = true;
var reqDocHistoryCurrent = null;
var reqDocHistoryCurrentNo = 1;
var reqDocHistoryMode = "read";
var reqDocHistoryView = "split";
var reqDocHistoryShowAll = false;
var reqDocHistoryExpanded = {};
var reqDocHistoryHunk = 0;
var reqDocHistoryRows = null;
var reqDocHistoryRowsKey = "";
var reqDocHistorySeq = 0;
var reqDocHistoryLoadSeq = 0;
var reqDocHistoryDocs = {};
var reqDocHistoryPending = {};
var reqDocHistoryScrollTick = false;
/* 历史阅读态：评论只读回顾。评论本身挂在文档上、不随版本增删，
   这里按「该版本的时间点已存在」过滤，再用文本匹配在快照正文里找引用位置 */
var reqDocHistoryComments = null;
var reqDocHistoryCommentStates = Object.create(null);
var reqDocHistoryCommentCandidates = Object.create(null);
var reqDocHistoryCommentsOpen = true;

function reqDocHistoryFind(id){
  for(var i = 0; i < reqDocHistories.length; i++){
    if(reqDocHistories[i].id === id) return reqDocHistories[i];
  }
  return null;
}
function reqDocHistoryCurrentDoc(){
  if(!reqDocHistoryCurrent) return null;
  return {
    key: "current",
    title: reqDocHistoryCurrent.title,
    content: docBodyOf(reqDocHistoryCurrent),
    format: reqDocHistoryCurrent.format,
    versionNo: reqDocHistoryCurrentNo,
    savedBy: reqDocHistoryCurrent.owner || "",
    createdAt: reqDocHistoryCurrent.updatedAt || ""
  };
}
function reqDocHistoryDocSync(key){
  if(key === "current") return reqDocHistoryCurrentDoc();
  return reqDocHistoryDocs[key] || null;
}
function reqDocHistoryDoc(key){
  if(key === "current") return Promise.resolve(reqDocHistoryCurrentDoc());
  if(reqDocHistoryDocs[key]) return Promise.resolve(reqDocHistoryDocs[key]);
  if(reqDocHistoryPending[key]) return reqDocHistoryPending[key];
  var docId = reqDocHistoryDocId;
  var pending = API.get("/api/req-docs/" + encodeURIComponent(docId) + "/history/" + encodeURIComponent(key)).then(function(h){
    var doc = {
      key: key,
      id: h.id,
      versionNo: h.versionNo,
      title: h.title,
      content: h.format === "sheet" ? (h.sheetContent || "") : h.content,
      format: h.format,
      savedBy: h.savedBy,
      createdAt: h.createdAt
    };
    reqDocHistoryDocs[key] = doc;
    delete reqDocHistoryPending[key];
    return doc;
  }).catch(function(ex){
    delete reqDocHistoryPending[key];
    throw ex;
  });
  reqDocHistoryPending[key] = pending;
  return pending;
}

/* 历史版本子页（#/dochistory?doc=&version=&mode=&view=&target=）：
   原来 1080 居中双栏弹框；版本在 URL 里，刷新、分享、后退都回到同一版。
   默认按阅读态展示排版后的正文，要逐行看源码差异时再切「对比」。 */
function parseDocHistoryRoute(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  if((qi >= 0 ? raw.substring(0, qi) : raw) !== "dochistory") return null;
  var p = new URLSearchParams(qi >= 0 ? raw.substring(qi + 1) : "");
  return {
    doc: p.get("doc") || "",
    version: p.get("version") || "",
    target: p.get("target") || "current",
    mode: p.get("mode") === "compare" ? "compare" : "read",
    view: p.get("view") === "unified" ? "unified" : "split",
    from: p.get("from") === "read" ? "read" : "edit"
  };
}
function docHistoryHash(r){
  var h = "#/dochistory?doc=" + encodeURIComponent(r.doc || "");
  if(r.version) h += "&version=" + encodeURIComponent(r.version);
  if(r.target && r.target !== "current") h += "&target=" + encodeURIComponent(r.target);
  if(r.mode && r.mode !== "read") h += "&mode=" + r.mode;
  if(r.view && r.view !== "split") h += "&view=" + r.view;
  /* 从阅读视图进来的，返回时回到阅读分栏；写在链接里，刷新后才不会退到编辑页 */
  if(r.from === "read") h += "&from=read";
  return h;
}
/* 换版本只改地址栏、不压历史：后退回到文档，而不是在版本之间倒退 */
function syncDocHistoryHash(){
  if(activeView !== "dochistory" || !reqDocHistoryDocId) return;
  var h = docHistoryHash({
    doc: reqDocHistoryDocId,
    version: reqDocHistorySel || "",
    target: reqDocHistoryTarget,
    mode: reqDocHistoryMode,
    view: reqDocHistoryView,
    from: reqDocHistoryFromReader ? "read" : "edit"
  });
  if(window.location.hash === h) return;
  try{ history.replaceState(null, "", h); }catch(e){ /* 地址栏受限时页面仍可用 */ }
}
function docHistoryEmpty(msg){
  var list = $("reqDocHistoryList");
  if(list) list.innerHTML = '<div class="rh-empty">' + esc(msg) + '</div>';
  reqDocHistoryResetPane(msg);
  var nameEl = $("docHistoryDocName");
  if(nameEl) nameEl.textContent = "—";
  var projEl = $("docHistoryProject");
  if(projEl) projEl.textContent = "";
  syncDocHistoryPageHead();
}

function openReqDocHistory(docId, opts){
  docId = docId || editingDocId;
  if(!docId) return;
  opts = opts || {};
  reqDocHistoryDocId = docId;
  reqDocHistoryFromReader = !!opts.fromReader;
  reqDocHistoryCanRestore = opts.canRestore != null ? !!opts.canRestore : !(reqDocReadOnly);
  var h = docHistoryHash({
    doc: docId,
    mode: "read",
    view: window.innerWidth < 900 ? "unified" : "split",
    from: reqDocHistoryFromReader ? "read" : "edit"
  });
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("dochistory");
}

/* 返回文档：记住是从阅读视图还是编辑页打开的，回到同一处 */
/* 历史页头按原型 p-doc-history 收敛：标题写「历史与对比」，副标题交代文档、版本数与对比对象；
   返回与恢复收进页头动作，页内 dh-head 在桌面隐藏，手机仍保留返回条 */
function syncDocHistoryPageHead(){
  if(activeView !== "dochistory") return;
  var titleEl = $("pageTitleText"), sub = $("pageSub");
  var acts = $("pageActions"), nw = $("newWrap");
  var pill = $("pagePill");
  if(pill){ pill.hidden = true; pill.textContent = ""; }
  if(titleEl) titleEl.textContent = "历史与对比";
  var docTitle = reqDocHistoryCurrent ? (reqDocHistoryCurrent.title || "未命名文档") : "";
  var n = reqDocHistories.length;
  var baseEntry = reqDocHistorySel ? reqDocHistoryFind(reqDocHistorySel) : null;
  var targetEntry = reqDocHistoryTarget && reqDocHistoryTarget !== "current" ? reqDocHistoryFind(reqDocHistoryTarget) : null;
  var parts = [];
  if(docTitle) parts.push(docTitle);
  if(n) parts.push("共 " + n + " 个版本");
  if(baseEntry && reqDocHistoryMode === "compare"){
    var bLabel = "第 " + baseEntry.versionNo + " 版";
    var tLabel = targetEntry ? ("第 " + targetEntry.versionNo + " 版") : "当前";
    parts.push(bLabel + " → " + tLabel);
  }
  if(sub) sub.textContent = parts.join(" · ") || "历史版本的正文与修订";
  if(acts){
    if(isMobile()){
      acts.hidden = true;
      acts.innerHTML = "";
      acts.__docActs = "";
    }else{
      var baseNo = baseEntry ? baseEntry.versionNo : null;
      var canRestore = !!baseEntry && reqDocHistoryCanRestore && baseNo != null;
      var html = '<button class="btn" type="button" data-rdp-back>返回文档</button>'
        + (canRestore ? '<button class="btn primary" type="button" data-rdp-restore>恢复第 ' + esc(baseNo) + ' 版</button>' : "");
      if(acts.__docActs !== html || !acts.firstChild){
        acts.__docActs = html;
        acts.innerHTML = html;
      }
      acts.hidden = false;
    }
  }
  if(nw) nw.hidden = true;
}

function backFromDocHistory(){
  var docId = reqDocHistoryDocId, fromReader = reqDocHistoryFromReader;
  reqDocHistoryDocId = null;  if(!docId){ showView("requirements"); return; }
  var h = "#/requirements?doc=" + encodeURIComponent(docId);
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("requirements").then(function(){
    if(activeView !== "requirements") return;
    if(fromReader){
      /* 深链进页面会顺手打开编辑页；从阅读态来的要把它撤掉，回到阅读分栏。
         不能硬切老阅读：从新阅读去看历史再返回，要回到新阅读；
         原先是覆盖态打开的也继续覆盖在原页签上 */
      reqDocOpenSeq++;
      closeReqDocEditor();
      rrdOpenDocSurface(docId);
    }else if(!isReqDocEditing() || editingDocId !== docId){
      openReqDocEditor(docId);
    }
  });
}

/* 侧栏「文档 → 历史版本」是全局入口，URL 里不带 doc：当前正开着文档就接着看它的历史，
   返回时回到原处（阅读分栏 / 编辑页）。原来一律弹回文档列表，表现为「点了没反应」。
   路由切到 dochistory 之后 activeView 已经变了，现场状态读不出来，
   所以在路由切换前（ds:before-route）把阅读分栏 / 编辑页里的文档记成快照；
   快照只对「这次去历史页」有效：进历史页时取走，5 秒内没被取走（跳转被拦下或改走别的路）就作废。 */
var reqDocHistoryRouteSnap = null;
function rememberOpenDocForHistory(to){
  var editPage = $("reqDocEditPage");
  var open = null;
  if(editingDocId && editPage && !editPage.hidden) open = { id: editingDocId, fromReader: false };
  else if(splitDocId) open = { id: splitDocId, fromReader: true };
  reqDocHistoryRouteSnap = { to: to || "", doc: open, at: Date.now() };
}
window.addEventListener("ds:before-route", function(e){
  if(activeView !== "requirements") return;
  rememberOpenDocForHistory(e && e.detail ? e.detail.to : "");
});
function currentOpenDocIdForHistory(){
  var snap = reqDocHistoryRouteSnap;
  reqDocHistoryRouteSnap = null;
  if(snap && snap.to === "dochistory" && snap.doc && Date.now() - snap.at < 5000) return snap.doc;
  if(activeView !== "requirements") return null;
  var editPage = $("reqDocEditPage");
  if(editingDocId && editPage && !editPage.hidden) return { id: editingDocId, fromReader: false };
  if(splitDocId) return { id: splitDocId, fromReader: true };
  return null;
}

function enterDocHistoryView(){
  var route = parseDocHistoryRoute() || { doc:"", version:"", target:"current", mode:"read",
    view: window.innerWidth < 900 ? "unified" : "split", from:"edit" };
  var docId = route.doc;
  var open = currentOpenDocIdForHistory();  /* 无论用不用都取走快照，别留给下一次深链 */
  if(!docId && open){
    docId = open.id;
    route.from = open.fromReader ? "read" : "edit";
  }
  if(!docId) docId = reqDocHistoryDocId;
  if(!docId){
    /* 没有可恢复对象：说清历史版本按文档查看，别留下可点的「恢复此版本」 */
    toast("历史版本按文档查看：先打开一篇文档，再从文档的「更多 → 历史版本」进入", "fs");
    showView("requirements");
    return;
  }
  reqDocHistoryDocId = docId;
  reqDocHistoryFromReader = route.from === "read";
  var seq = ++reqDocHistorySeq;
  reqDocHistoryHistoriesReset();
  reqDocHistoryView = route.view;
  var nameEl = $("docHistoryDocName");
  if(nameEl) nameEl.textContent = "加载中…";
  var projEl = $("docHistoryProject");
  if(projEl) projEl.textContent = "";
  var list = $("reqDocHistoryList");
  if(list) list.innerHTML = '<div class="rh-empty">加载中…</div>';
  var count = $("reqDocHistoryCount");
  if(count) count.textContent = "";
  reqDocHistoryResetPane("加载中…");
  syncDocHistoryPageHead();
  Promise.all([
    API.getAllPages("/api/req-docs/" + encodeURIComponent(docId) + "/history"),
    API.get("/api/req-docs/" + encodeURIComponent(docId)),
    /* 评论拿不到不影响看历史：失败按空列表处理 */
    API.getAllPages("/api/req-docs/" + encodeURIComponent(docId) + "/comments").catch(function(){ return []; })
  ]).then(function(results){
    if(seq !== reqDocHistorySeq) return;
    var rows = results[0] || [];
    var doc = results[1] || null;
    reqDocHistoryComments = results[2] || [];
    rows.sort(function(a, b){ return (Number(b.versionNo) || 0) - (Number(a.versionNo) || 0); });
    reqDocHistories = rows;
    reqDocHistoryCurrent = doc;
    /* 直接进链接时没有编辑态可参考，权限按文档所属项目与负责人现算 */
    reqDocHistoryCanRestore = !!(doc && canEditDocBody(doc));
    var maxNo = 0;
    for(var i = 0; i < rows.length; i++) maxNo = Math.max(maxNo, Number(rows[i].versionNo) || 0);
    reqDocHistoryCurrentNo = maxNo + 1;
    if(nameEl) nameEl.textContent = doc ? (doc.title || "未命名文档") : "文档不可见";
    if(projEl){
      /* 受限成员的项目列表里没有项目集公共区容器项目，项目名回落到文档自带 reqName */
      var projName = doc && doc.reqId ? (reqNameById(doc.reqId) || doc.reqName || "") : "";
      projEl.textContent = projName ? " · " + projName : "";
    }
    reqDocHistorySel = null;
    for(var j = 0; j < rows.length; j++){
      if(rows[j].id === route.version) reqDocHistorySel = rows[j].id;
    }
    if(!reqDocHistorySel && rows.length) reqDocHistorySel = rows[0].id;
    reqDocHistoryTarget = "current";
    if(route.target !== "current"){
      for(var k = 0; k < rows.length; k++){
        if(rows[k].id === route.target) reqDocHistoryTarget = rows[k].id;
      }
    }
    reqDocHistoryMode = rows.length ? route.mode : "read";
    renderReqDocHistoryList();
    reqDocHistoryLoadAndRender(false);
    syncDocHistoryHash();
  }).catch(function(ex){
    if(seq !== reqDocHistorySeq) return;
    docHistoryEmpty(ex.message || "历史版本加载失败");
    if(nameEl) nameEl.textContent = "文档不可见";
  });
}

/* 同一子页内改地址栏（后退 / 手动改 hash）时对齐版本与视图 */
function refreshDocHistoryFromHash(){
  var route = parseDocHistoryRoute();
  if(!route) return;
  if(route.doc !== reqDocHistoryDocId){ enterDocHistoryView(); return; }
  reqDocHistoryFromReader = route.from === "read";
  if(route.mode !== reqDocHistoryMode){
    reqDocHistoryMode = route.mode;
    renderReqDocHistory(false);
  }
  if(route.view !== reqDocHistoryView){
    reqDocHistoryView = route.view;
    renderReqDocHistory(true);
  }
  if(route.version && route.version !== reqDocHistorySel){
    reqDocHistorySel = route.version;
    if(reqDocHistoryTarget === reqDocHistorySel) reqDocHistoryTarget = "current";
    reqDocHistoryExpanded = {};
    reqDocHistoryHunk = 0;
    renderReqDocHistoryList();
    reqDocHistoryLoadAndRender(false);
  }
}
function reqDocHistoryHistoriesReset(){
  reqDocHistories = [];
  reqDocHistorySel = null;
  reqDocHistoryTarget = "current";
  reqDocHistoryCurrent = null;
  reqDocHistoryCurrentNo = 1;
  reqDocHistoryMode = "read";
  reqDocHistoryShowAll = false;
  reqDocHistoryExpanded = {};
  reqDocHistoryHunk = 0;
  reqDocHistoryRows = null;
  reqDocHistoryRowsKey = "";
  reqDocHistoryDocs = {};
  reqDocHistoryPending = {};
  reqDocHistoryLoadSeq++;
  reqDocHistoryComments = null;
  reqDocHistoryCommentStates = Object.create(null);
  reqDocHistoryCommentCandidates = Object.create(null);
}
function reqDocHistoryShowPaneMessage(msg){
  ["reqDocHistoryDiffShell", "reqDocHistoryDiffFoot", "reqDocHistoryIdentical",
    "reqDocHistoryRead", "reqDocHistoryMetaDiff", "reqDocHistoryFmtNote"].forEach(function(id){
    var el = $(id);
    if(el) el.hidden = true;
  });
  var empty = $("reqDocHistoryEmpty");
  if(empty){
    empty.hidden = false;
    empty.innerHTML = msg ? esc(msg) : "";
  }
}
function reqDocHistoryResetPane(msg){
  var cmpBar = $("reqDocHistoryCmpBar");
  if(cmpBar) cmpBar.hidden = true;
  reqDocHistoryShowPaneMessage(msg);
  var title = $("reqDocHistoryVerTitle");
  if(title) title.textContent = "—";
  var who = $("reqDocHistoryWho");
  if(who) who.textContent = "";
}
function reqDocHistoryShowLoading(){
  reqDocHistoryResetPane("加载中…");
}
function reqDocHistoryLoadAndRender(preserveScroll){
  var loadId = ++reqDocHistoryLoadSeq;
  var baseKey = reqDocHistorySel;
  if(!baseKey){ renderReqDocHistory(preserveScroll); return; }
  var targetKey = reqDocHistoryTarget;
  var needs = [];
  if(!reqDocHistoryDocs[baseKey]) needs.push(reqDocHistoryDoc(baseKey));
  if(targetKey !== "current" && !reqDocHistoryDocs[targetKey]) needs.push(reqDocHistoryDoc(targetKey));
  if(needs.length) reqDocHistoryShowLoading();
  Promise.all(needs).then(function(){
    if(loadId !== reqDocHistoryLoadSeq) return;
    renderReqDocHistory(preserveScroll);
  }).catch(function(ex){
    if(loadId !== reqDocHistoryLoadSeq) return;
    reqDocHistoryResetPane(ex.message || "版本正文加载失败");
  });
}
function renderReqDocHistoryList(){
  var list = $("reqDocHistoryList");
  var count = $("reqDocHistoryCount");
  if(!list) return;
  if(!reqDocHistories.length){
    list.innerHTML = UI.colEmpty("还没有历史快照", "inbox", "保存正文后自动生成");
    if(count) count.textContent = "";
    syncDocHistoryPageHead();
    return;
  }
  if(count) count.textContent = reqDocHistories.length + " 版";
  list.innerHTML = reqDocHistories.map(function(h, i){
    return '<button class="rh-vrow' + (h.id === reqDocHistorySel ? ' active' : '') + '" type="button" data-history-id="' + esc(h.id) + '">'
      + '<span class="rh-vno">第 ' + esc(h.versionNo) + ' 版</span>'
      + (i === 0 ? '<span class="rh-vchip">最近快照</span>' : '')
      + '<span class="rh-vby">' + esc(h.savedBy || "—") + ' · ' + esc(fmtTs(h.createdAt) || "—") + '</span>'
      + '</button>';
  }).join("");
  syncDocHistoryPageHead();
}
function renderReqDocHistoryPreview(h, box, onReady){
  if(!box) return;
  if(h.format === "sheet"){
    var sheetSnap = parseSheetSnapshot(h.content);
    box.innerHTML = sheetSnap
      ? window.DOMPurify.sanitize(sheetSnapshotToHtml(sheetSnap))
      : '<div class="rh-empty">表格正文为空或无法解析</div>';
    if(onReady) onReady();
    return;
  }
  var prep = h.format === "univer"
    ? Promise.all([loadMarkdownLib(), loadDocUniverIO(), docEditorDep().then(function(ed){ return ed.ensureVendor(); })])
    : loadMarkdownLib();
  prep.then(function(){
    if(!box.isConnected) return;
    var html;
    if(h.format === "univer"){
      var snap = parseSnapshot(h.content);
      html = snap ? reqDocHtmlPadImg(snapshotToHtml(snap)) : "";
    }else if(h.format === "markdown"){
      try{ html = window.marked.parse(h.content || "", { gfm: true, breaks: false }); }catch(e){ html = ""; }
      html = reqDocHtmlPadImg(html);
    }else{
      html = reqDocHtmlPadImg(h.content || "");
    }
    box.innerHTML = window.DOMPurify.sanitize(html, REQ_DOC_SANITIZE_CFG);
    var links = box.querySelectorAll("a[href]");
    for(var i = 0; i < links.length; i++){
      links[i].setAttribute("target", "_blank");
      links[i].setAttribute("rel", "noopener noreferrer");
    }
    decorateCodeBlocks(box);
    if(onReady) onReady(false);
  }).catch(function(ex){
    box.innerHTML = '<div class="rh-empty">' + esc(ex.message || "预览组件加载失败") + '</div>';
    if(onReady) onReady(true);
  });
}
/* ---------- 历史版本的评论回顾（只读）----------
   评论挂在文档上、不随版本复制，所以历史版本里展示的是「该版本时间点已存在」的评论；
   引用高亮只按文本匹配快照正文（旧版本的字符偏移不可信），找不到就标失效，不猜位置 */
function reqDocHistoryCommentsAt(base){
  var all = reqDocHistoryComments || [];
  if(!base || base.key === "current" || !base.createdAt) return all;
  var cut = Date.parse(base.createdAt) || 0;
  if(!cut) return all;
  var filter = function(list){
    var out = [];
    (list || []).forEach(function(c){
      var t = c.createdAt ? (Date.parse(c.createdAt) || 0) : 0;
      if(t && t > cut) return;
      var copy = Object.assign({}, c);
      copy.replies = filter(c.replies);
      out.push(copy);
    });
    return out;
  };
  return filter(all);
}
function reqDocHistoryCommentCount(list){
  var n = 0;
  (list || []).forEach(function(c){ n += 1 + reqDocHistoryCommentCount(c.replies); });
  return n;
}
function reqDocHistoryCommentCard(c, depth, base){
  var isReply = depth > 0;
  var badge = c.resolved ? '<span class="reqdoc-resolved-badge">已解决</span>' : '';
  var quote = "";
  if(c.quoteText){
    var cands = reqDocHistoryCommentCandidates[c.id] || [];
    quote = docQuoteHTML(c.quoteText, base && base.format === "sheet", c.id, true,
      reqDocHistoryCommentStates[c.id],
      { pickAttr: "data-rh-quote-multi", locAttr: "data-rh-quote-comment", multiCount: cands.length });
  }
  return '<div class="reqdoc-comment-item rhc-item' + (isReply ? ' is-reply' : '') + (c.resolved ? ' is-resolved' : '') + '" data-rh-cmt-id="' + esc(c.id) + '">'
    + '<div class="reqdoc-comment-head">'
    +   '<span class="reqdoc-comment-user">' + esc(c.userName || "—") + '</span>'
    +   badge
    +   '<span class="reqdoc-comment-time">' + esc(fmtTs(c.createdAt) || "—") + '</span>'
    + '</div>'
    + quote
    + '<div class="reqdoc-comment-body">' + esc(c.content) + '</div>'
    + (c.attachments && c.attachments.length ? rrdCommentAttachmentsHTML(c.attachments) : '')
    + ((c.replies && c.replies.length)
      ? '<div class="reqdoc-comment-replies">' + c.replies.map(function(r){ return reqDocHistoryCommentCard(r, depth + 1, base); }).join("") + '</div>'
      : '')
    + '</div>';
}
function renderReqDocHistoryComments(base){
  var box = $("reqDocHistoryComments");
  if(!box) return;
  var list = reqDocHistoryCommentsAt(base);
  var n = reqDocHistoryCommentCount(list);
  var sub = base.key === "current"
    ? "当前全部评论"
    : "第 " + base.versionNo + " 版时已存在";
  var html = '<div class="rhc-head">'
    + '<b>评论' + (n ? '（' + n + '）' : '') + '</b>'
    + '<span class="rhc-sub">' + esc(sub) + ' · 只读</span>'
    + '</div>';
  if(!n){
    html += '<div class="rhc-empty">' + (base.key === "current" ? "这篇文档还没有评论。" : "这个版本时还没有评论。") + '</div>';
    box.innerHTML = html;
    return;
  }
  var sorted = list.slice().sort(function(a, b){
    var ta = a.createdAt ? (Date.parse(a.createdAt) || 0) : 0;
    var tb = b.createdAt ? (Date.parse(b.createdAt) || 0) : 0;
    return ta - tb;
  });
  html += '<div class="rhc-list">' + sorted.map(function(c){ return reqDocHistoryCommentCard(c, 0, base); }).join("") + '</div>';
  box.innerHTML = html;
}
function rhMarkSegment(node, s, e, ids){
  if(!node || !node.parentNode || !ids || !ids.length) return;
  var text = node.nodeValue || "";
  if(s < 0) s = 0;
  if(e > text.length) e = text.length;
  if(e <= s) return;
  var parent = node.parentNode;
  var mark = document.createElement("mark");
  mark.className = "rh-cmt";
  mark.dataset.rhCmt = ids.join(" ");
  mark.title = "查看此处的评论";
  mark.textContent = text.slice(s, e);
  if(e < text.length) parent.insertBefore(document.createTextNode(text.slice(e)), node.nextSibling);
  parent.insertBefore(mark, node.nextSibling);
  if(s > 0) node.nodeValue = text.slice(0, s);
  else parent.removeChild(node);
}
function reqDocHistoryApplyCommentHighlights(){
  var body = $("reqDocHistoryReadBody");
  reqDocHistoryCommentStates = Object.create(null);
  reqDocHistoryCommentCandidates = Object.create(null);
  if(!body) return;
  var old = body.querySelectorAll("mark.rh-cmt");
  if(old.length){
    old.forEach(function(m){ m.replaceWith(document.createTextNode(m.textContent)); });
    body.normalize();
  }
  var base = reqDocHistoryDocSync(reqDocHistorySel);
  var flat = [];
  (function walk(list){
    (list || []).forEach(function(c){
      var q = (c.quoteText || "").trim();
      if(q && !(base && base.format === "sheet" && looksLikeCellRef(q))) flat.push(c);
      walk(c.replies);
    });
  })(reqDocHistoryCommentsAt(base));
  if(!flat.length) return;
  var nodes = rrdBodyTextNodes(body);
  var joined = nodes.map(function(n){ return n.text; }).join("");
  var norm = "", normMap = [];
  for(var i = 0; i < joined.length; i++){
    if(!/\s/.test(joined.charAt(i))){ norm += joined.charAt(i); normMap.push(i); }
  }
  var groups = Object.create(null), order = [];
  flat.forEach(function(c){
    var q = c.quoteText.trim();
    var g = groups[q];
    if(!g){ g = groups[q] = { q: q, ids: [] }; order.push(g); }
    if(g.ids.indexOf(c.id) < 0) g.ids.push(c.id);
  });
  var used = [], heads = null;
  order.forEach(function(g){
    var avail = rrdQuoteOccurrences(joined, norm, normMap, g.q).filter(function(r){
      return !used.some(function(u){ return r.start < u.end && r.end > u.start; });
    });
    if(avail.length === 1){
      used.push({ start: avail[0].start, end: avail[0].end });
      g.range = avail[0];
      g.ids.forEach(function(id){ reqDocHistoryCommentStates[id] = "text"; });
      return;
    }
    if(!avail.length){
      g.ids.forEach(function(id){ reqDocHistoryCommentStates[id] = "missing"; });
      return;
    }
    if(!heads) heads = rrdHeadingStarts(body, nodes);
    g.ids.forEach(function(id){
      reqDocHistoryCommentStates[id] = "multi";
      reqDocHistoryCommentCandidates[id] = avail.map(function(r, i){
        return { start: r.start, end: r.end, label: rrdQuoteCandidateLabel(heads, joined, r, i, avail.length) };
      });
    });
  });
  var segments = [];
  order.forEach(function(g){
    if(g.range) rrdSegmentsForInterval(nodes, g.range.start, g.range.end, g.ids, segments, "text");
  });
  var byNode = [];
  segments.forEach(function(seg){
    var hit = null;
    for(var i = 0; i < byNode.length; i++){ if(byNode[i].node === seg.node){ hit = byNode[i]; break; } }
    if(!hit){ hit = { node: seg.node, segs: [] }; byNode.push(hit); }
    hit.segs.push(seg);
  });
  byNode.forEach(function(grp){
    grp.segs.sort(function(a, b){ return b.s - a.s; });
    grp.segs.forEach(function(seg){ rhMarkSegment(grp.node, seg.s, seg.e, seg.ids); });
  });
}
function reqDocHistoryToggleComments(open){
  reqDocHistoryCommentsOpen = open != null ? !!open : !reqDocHistoryCommentsOpen;
  var box = $("reqDocHistoryComments");
  if(box) box.hidden = !reqDocHistoryCommentsOpen;
  var btn = $("reqDocHistoryCommentsBtn");
  if(btn) btn.setAttribute("aria-pressed", reqDocHistoryCommentsOpen ? "true" : "false");
}
function reqDocHistoryShowComment(commentId){
  if(!commentId) return;
  reqDocHistoryToggleComments(true);
  var box = $("reqDocHistoryComments");
  if(!box) return;
  var card = box.querySelector('[data-rh-cmt-id="' + commentId + '"]');
  if(!card) return;
  card.scrollIntoView({ block: "nearest" });
  card.classList.add("flash");
  setTimeout(function(){ card.classList.remove("flash"); }, 1600);
}
function renderReqDocHistoryPickers(base, target){
  var baseSel = $("reqDocHistoryBase");
  var targetSel = $("reqDocHistoryTarget");
  var title = $("reqDocHistoryVerTitle");
  var who = $("reqDocHistoryWho");
  var restore = $("reqDocHistoryRestore");
  var modeSeg = $("reqDocHistoryModeSeg");
  if(modeSeg) modeSeg.hidden = !reqDocHistories.length;
  if(baseSel){
    baseSel.disabled = !reqDocHistories.length;
    baseSel.innerHTML = reqDocHistories.map(function(h){
      return '<option value="' + esc(h.id) + '"' + (h.id === reqDocHistorySel ? ' selected' : '') + '>第 '
        + esc(h.versionNo) + ' 版 · ' + esc(fmtTs(h.createdAt) || "—") + '</option>';
    }).join("");
  }
  if(targetSel){
    targetSel.disabled = !reqDocHistories.length;
    var options = '<option value="current"' + (reqDocHistoryTarget === "current" ? ' selected' : '') + '>当前 · 第 '
      + reqDocHistoryCurrentNo + ' 版</option>';
    options += reqDocHistories.map(function(h){
      return '<option value="' + esc(h.id) + '"' + (h.id === reqDocHistoryTarget ? ' selected' : '') + '>第 '
        + esc(h.versionNo) + ' 版 · ' + esc(fmtTs(h.createdAt) || "—") + '</option>';
    }).join("");
    targetSel.innerHTML = options;
  }
  if(title) title.textContent = base ? ("第 " + base.versionNo + " 版") : "—";
  if(who) who.textContent = base
    ? ((base.savedBy || "—") + " · " + (fmtTs(base.createdAt) || "—") + (base.key === "current" ? "（当前）" : ""))
    : "";
  if(restore){
    restore.style.display = (reqDocHistories.length && reqDocHistoryCanRestore) ? "" : "none";
    restore.textContent = base ? ("恢复第 " + base.versionNo + " 版") : "恢复此版本";
    restore.disabled = !base || base.key === "current";
  }
  var modeBtns = document.querySelectorAll("#reqDocHistoryModeSeg button");
  for(var i = 0; i < modeBtns.length; i++){
    modeBtns[i].setAttribute("aria-pressed", String(modeBtns[i].dataset.rhMode === reqDocHistoryMode));
  }
  var viewBtns = document.querySelectorAll("#reqDocHistoryViewSeg button");
  for(var j = 0; j < viewBtns.length; j++){
    viewBtns[j].setAttribute("aria-pressed", String(viewBtns[j].dataset.rhView === reqDocHistoryView));
  }
  var foldAll = $("reqDocHistoryFoldAll");
  if(foldAll){
    foldAll.textContent = reqDocHistoryShowAll ? "仅看差异" : "展开全部";
    foldAll.setAttribute("aria-pressed", String(!!reqDocHistoryShowAll));
  }
}
function reqDocHistorySegsHtml(segs, cls){
  return segs.map(function(seg){
    return seg.c ? '<mark class="' + cls + '">' + esc(seg.t) + '</mark>' : esc(seg.t);
  }).join("");
}
function renderReqDocHistoryMeta(base, target){
  var box = $("reqDocHistoryMetaDiff");
  if(!box) return;
  var a = String(base.title || "");
  var b = String(target.title || "");
  if(a === b){
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  var diff = textDiff.inlineDiff(a, b);
  if(!diff){
    box.innerHTML = '<span class="k">标题</span><span>' + esc(a || "（空）") + '</span><span>→</span><span>' + esc(b || "（空）") + '</span>';
    return;
  }
  box.innerHTML = '<span class="k">标题</span>'
    + '<span>' + reqDocHistorySegsHtml(diff.old, "old") + '</span>'
    + '<span>→</span>'
    + '<span>' + reqDocHistorySegsHtml(diff.new, "new") + '</span>';
}
function reqDocHistoryFormatLabel(format){
  if(format === "markdown") return "Markdown";
  if(format === "univer") return "在线文档";
  if(format === "sheet") return "表格";
  return "富文本";
}
/* 两侧正文格式不同时给出说明：此时按文字内容对比，排版记号差异不计入 */
function renderReqDocHistoryFormatNote(baseFormat, targetFormat){
  var box = $("reqDocHistoryFmtNote");
  if(!box) return;
  if(!baseFormat || !targetFormat || baseFormat === targetFormat){
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  box.innerHTML = '<span class="k">正文格式不同</span>'
    + '<span class="fmt">' + esc(reqDocHistoryFormatLabel(baseFormat)) + '</span>'
    + '<span>→</span>'
    + '<span class="fmt">' + esc(reqDocHistoryFormatLabel(targetFormat)) + '</span>'
    + '<span>已按文字内容对比，格式与排版差异不计</span>';
}
function reqDocHistorySplitRowHtml(r, hunkStart, hunkIndex){
  var oldSign = (r.type === "del" || r.type === "mod" || r.type === "deladd") ? "-" : "";
  var newSign = (r.type === "add" || r.type === "mod" || r.type === "deladd") ? "+" : "";
  var oldTxt = r.oldNo == null ? "" : (r.inline ? reqDocHistorySegsHtml(r.inline.old, "rh-mk-del") : esc(r.old));
  var newTxt = r.newNo == null ? "" : (r.inline ? reqDocHistorySegsHtml(r.inline.new, "rh-mk-add") : esc(r.new));
  return '<div class="rh-drow' + (textDiff.isChanged(r) ? ' changed' : '') + '"' + (hunkStart ? ' data-hunk="' + hunkIndex + '"' : '') + '>'
    + '<div class="rh-ln' + (r.oldNo == null ? ' blank' : '') + '">' + (r.oldNo == null ? '' : r.oldNo) + '</div>'
    + '<div class="rh-txt' + (oldSign ? ' delbg' : '') + (r.oldNo == null ? ' empty' : '') + '"><span class="sign">' + oldSign + '</span>' + oldTxt + '</div>'
    + '<div class="rh-ln' + (r.newNo == null ? ' blank' : '') + '">' + (r.newNo == null ? '' : r.newNo) + '</div>'
    + '<div class="rh-txt' + (newSign ? ' addbg' : '') + (r.newNo == null ? ' empty' : '') + '"><span class="sign">' + newSign + '</span>' + newTxt + '</div>'
    + '</div>';
}
function reqDocHistoryUnifiedRowHtml(r, hunkStart, hunkIndex){
  var out = "";
  if(r.type === "same"){
    return '<div class="rh-drow uni">'
      + '<div class="rh-ln">' + r.oldNo + '</div>'
      + '<div class="rh-ln">' + r.newNo + '</div>'
      + '<div class="rh-txt"><span class="sign"> </span>' + esc(r.old) + '</div>'
      + '</div>';
  }
  if(r.type === "del" || r.type === "mod" || r.type === "deladd"){
    out += '<div class="rh-drow uni changed"' + (hunkStart ? ' data-hunk="' + hunkIndex + '"' : '') + '>'
      + '<div class="rh-ln">' + (r.oldNo == null ? '' : r.oldNo) + '</div>'
      + '<div class="rh-ln blank"></div>'
      + '<div class="rh-txt delbg"><span class="sign">-</span>' + (r.inline ? reqDocHistorySegsHtml(r.inline.old, "rh-mk-del") : esc(r.old)) + '</div>'
      + '</div>';
    hunkStart = false;
  }
  if(r.type === "add" || r.type === "mod" || r.type === "deladd"){
    out += '<div class="rh-drow uni changed"' + (hunkStart ? ' data-hunk="' + hunkIndex + '"' : '') + '>'
      + '<div class="rh-ln blank"></div>'
      + '<div class="rh-ln">' + (r.newNo == null ? '' : r.newNo) + '</div>'
      + '<div class="rh-txt addbg"><span class="sign">+</span>' + (r.inline ? reqDocHistorySegsHtml(r.inline.new, "rh-mk-add") : esc(r.new)) + '</div>'
      + '</div>';
  }
  return out;
}
function reqDocHistoryFoldHtml(block){
  var olds = [], news = [];
  block.rows.forEach(function(row){
    if(row.oldNo != null) olds.push(row.oldNo);
    if(row.newNo != null) news.push(row.newNo);
  });
  var range = "";
  if(olds.length) range += "旧 " + Math.min.apply(null, olds) + "–" + Math.max.apply(null, olds);
  if(news.length) range += (range ? " / " : "") + "新 " + Math.min.apply(null, news) + "–" + Math.max.apply(null, news);
  return '<button class="rh-dfold" type="button" data-rh-fold="' + block.key + '">'
    + '<span class="chev">' + icon("chevronRight", 12) + '</span>展开 <b>' + block.rows.length + '</b> 行未改动'
    + '<span class="range">' + range + '</span></button>';
}
function reqDocHistoryHeadHtml(base, target){
  var targetLabel = target.key === "current"
    ? ("当前（第 " + target.versionNo + " 版）")
    : ("第 " + target.versionNo + " 版");
  if(reqDocHistoryView === "split"){
    return '<div class="rh-dhead">'
      + '<div class="dh-ln"></div>'
      + '<div class="dh-side">旧 · 第 ' + base.versionNo + ' 版 <span>' + esc(base.savedBy || "—") + ' · ' + esc(fmtTs(base.createdAt) || "—") + '</span></div>'
      + '<div class="dh-ln"></div>'
      + '<div class="dh-side">新 · ' + esc(targetLabel) + ' <span>' + esc(target.savedBy || "—") + ' · ' + esc(fmtTs(target.createdAt) || "—") + '</span></div>'
      + '</div>';
  }
  return '<div class="rh-dhead uni">'
    + '<div class="dh-ln"></div>'
    + '<div class="dh-ln"></div>'
    + '<div class="dh-side">旧 第 ' + base.versionNo + ' 版 → ' + esc(targetLabel) + '</div>'
    + '</div>';
}
function reqDocHistoryUpdateHunkLabel(){
  var wrap = $("reqDocHistoryDiff");
  var marks = wrap ? wrap.querySelectorAll("[data-hunk]") : [];
  var now = $("reqDocHistoryHunkNow");
  var all = $("reqDocHistoryHunkAll");
  if(now) now.textContent = marks.length ? (reqDocHistoryHunk + 1) : 0;
  if(all) all.textContent = marks.length;
  var prev = $("reqDocHistoryPrev");
  var next = $("reqDocHistoryNext");
  if(prev) prev.disabled = reqDocHistoryHunk <= 0;
  if(next) next.disabled = reqDocHistoryHunk >= marks.length - 1;
}
function reqDocHistoryBuildOverview(){
  var ovl = $("reqDocHistoryOvl");
  var wrap = $("reqDocHistoryDiff");
  if(!ovl || !wrap) return;
  ovl.innerHTML = "";
  var marks = wrap.querySelectorAll("[data-hunk]");
  var total = wrap.scrollHeight || 1;
  for(var i = 0; i < marks.length; i++){
    var row = marks[i];
    var dot = document.createElement("button");
    dot.type = "button";
    dot.className = "rh-ovmk";
    var add = row.querySelector(".rh-txt.addbg");
    var del = row.querySelector(".rh-txt.delbg");
    if(add && !del) dot.className += " add";
    else if(del && !add) dot.className += " del";
    dot.style.top = Math.max(0, Math.min(99.4, (row.offsetTop / total) * 100)) + "%";
    dot.setAttribute("aria-label", "跳到第 " + (i + 1) + " 处差异");
    dot.dataset.rhOv = String(i);
    ovl.appendChild(dot);
  }
}
function reqDocHistoryJumpHunk(delta){
  var wrap = $("reqDocHistoryDiff");
  if(!wrap) return;
  var marks = wrap.querySelectorAll("[data-hunk]");
  if(!marks.length) return;
  reqDocHistoryHunk = Math.max(0, Math.min(marks.length - 1, reqDocHistoryHunk + delta));
  marks[reqDocHistoryHunk].scrollIntoView({ block: "center", behavior: "smooth" });
  reqDocHistoryUpdateHunkLabel();
}
function reqDocHistoryEnsureHunkVisible(){
  var wrap = $("reqDocHistoryDiff");
  if(!wrap) return;
  var marks = wrap.querySelectorAll("[data-hunk]");
  if(!marks.length) return;
  var top = wrap.scrollTop + 70;
  var idx = 0;
  for(var i = 0; i < marks.length; i++){
    if(marks[i].offsetTop <= top) idx = i;
  }
  if(idx !== reqDocHistoryHunk){
    reqDocHistoryHunk = idx;
    reqDocHistoryUpdateHunkLabel();
  }
}
function renderReqDocHistory(preserveScroll){
  var readBox = $("reqDocHistoryRead");
  var diffShell = $("reqDocHistoryDiffShell");
  var diffFoot = $("reqDocHistoryDiffFoot");
  var identical = $("reqDocHistoryIdentical");
  var cmpBar = $("reqDocHistoryCmpBar");
  var metaBox = $("reqDocHistoryMetaDiff");
  var fmtNoteBox = $("reqDocHistoryFmtNote");
  var empty = $("reqDocHistoryEmpty");
  var statsBox = $("reqDocHistoryStats");
  var footStat = $("reqDocHistoryFootStat");
  var base = reqDocHistoryDocSync(reqDocHistorySel);
  var target = reqDocHistoryDocSync(reqDocHistoryTarget);
  if(!base && !reqDocHistories.length && reqDocHistoryCurrent){
    reqDocHistoryMode = "read";
    base = reqDocHistoryCurrentDoc();
    target = base;
  }
  if(!base){
    reqDocHistoryResetPane(reqDocHistories.length ? "版本内容加载失败" : "还没有历史快照：保存正文后自动生成");
    return;
  }
  if(!target) target = reqDocHistoryCurrentDoc();
  if(!target){
    reqDocHistoryResetPane("当前正文加载失败");
    return;
  }
  renderReqDocHistoryList();
  renderReqDocHistoryPickers(base, target);
  if(empty) empty.hidden = true;
  var readMode = reqDocHistoryMode === "read";
  var noHistory = !reqDocHistories.length;
  if(cmpBar) cmpBar.hidden = readMode || noHistory;
  if(diffShell) diffShell.hidden = readMode || noHistory;
  if(diffFoot) diffFoot.hidden = readMode || noHistory;
  if(identical) identical.hidden = true;
  if(metaBox) metaBox.hidden = true;
  if(fmtNoteBox) fmtNoteBox.hidden = true;
  if(readBox) readBox.hidden = !readMode;
  if(readMode){
    var readNote = base.key === "current"
      ? '正在阅读当前版本 · ' + esc(base.savedBy || "—") + ' · ' + esc(fmtTs(base.createdAt) || "—")
      : '正在阅读第 ' + base.versionNo + ' 版 · ' + esc(base.savedBy || "—") + ' · ' + esc(fmtTs(base.createdAt) || "—")
        + '（快照内容，不会影响当前正文）';
    var readCommentN = reqDocHistoryCommentCount(reqDocHistoryCommentsAt(base));
    readBox.innerHTML = '<div class="rh-read-note"><span class="rh-note-text">' + readNote + '</span>'
      + '<button class="btn ghost sm rhc-toggle" type="button" id="reqDocHistoryCommentsBtn" aria-pressed="'
      + (reqDocHistoryCommentsOpen ? "true" : "false") + '">评论' + (readCommentN ? '（' + readCommentN + '）' : '') + '</button></div>'
      + '<div class="rh-read-bodywrap">'
      + '<div class="rh-read-main"><div class="markdown-body" id="reqDocHistoryReadBody"></div></div>'
      + '<aside class="rh-read-cside" id="reqDocHistoryComments"' + (reqDocHistoryCommentsOpen ? '' : ' hidden')
      + ' aria-label="版本评论（只读）"></aside>'
      + '</div>';
    renderReqDocHistoryPreview(base, $("reqDocHistoryReadBody"), function(failed){
      /* 正文就绪后再算引用状态，评论卡的引用块才能一次渲染到位 */
      if(!failed) reqDocHistoryApplyCommentHighlights();
      renderReqDocHistoryComments(base);
    });
    return;
  }
  renderReqDocHistoryMeta(base, target);

  /* 两版正文格式不同（如 Markdown 文档升级成在线文档）：排版记号变了但文字没变，
     按各自格式逐行比会报出一堆假差异。这里两侧统一摊平成纯文本再比。 */
  var fmtBase = base.format || "";
  var fmtTarget = target.format || "";
  var crossFormat = !!fmtBase && !!fmtTarget && fmtBase !== fmtTarget;
  var oldLines = crossFormat ? textDiff.plainLines(base) : textDiff.docLines(base);
  var newLines = crossFormat ? textDiff.plainLines(target) : textDiff.docLines(target);
  renderReqDocHistoryFormatNote(crossFormat ? fmtBase : "", crossFormat ? fmtTarget : "");
  if(textDiff.tooLarge(oldLines, newLines)){
    reqDocHistoryShowPaneMessage("文档超过 " + textDiff.MAX_LINES + " 行，暂不支持结构化差异对比；可切到「阅读」逐版查看。");
    if(statsBox) statsBox.innerHTML = '<span class="hunks">文档过长</span>';
    if(footStat) footStat.textContent = "";
    return;
  }
  var key = (base.key || "current") + "|" + (target.key || "current");
  if(key !== reqDocHistoryRowsKey){
    reqDocHistoryRows = textDiff.buildRows(oldLines, newLines);
    reqDocHistoryRowsKey = key;
  }
  var rows = reqDocHistoryRows.rows;
  var stats = textDiff.rowStats(rows);
  if(!rows.some(textDiff.isChanged)){
    if(diffShell) diffShell.hidden = true;
    if(diffFoot) diffFoot.hidden = true;
    if(identical) identical.hidden = false;
    if(statsBox) statsBox.innerHTML = '<span class="add">+0</span><span class="del">−0</span><span class="hunks">无差异</span>';
    if(footStat) footStat.textContent = "+0 −0";
    return;
  }
  var blocks = textDiff.buildBlocks(rows, { showAll: reqDocHistoryShowAll });
  var prepared = textDiff.prepareBlocks(blocks, reqDocHistoryExpanded);
  if(statsBox){
    statsBox.innerHTML = '<span class="add">+' + stats.add + '</span><span class="del">−' + stats.del + '</span>'
      + '<span class="hunks">' + prepared.hunks + ' 处差异</span>';
  }
  if(footStat) footStat.textContent = '+' + stats.add + ' −' + stats.del;

  var wrap = $("reqDocHistoryDiff");
  if(!wrap) return;
  var scrollTop = preserveScroll ? wrap.scrollTop : 0;
  var html = reqDocHistoryHeadHtml(base, target);
  prepared.items.forEach(function(item){
    if(item.kind === "gap"){
      html += reqDocHistoryFoldHtml(item.block);
      return;
    }
    html += reqDocHistoryView === "split"
      ? reqDocHistorySplitRowHtml(item.row, item.hunkStart, item.hunkIndex)
      : reqDocHistoryUnifiedRowHtml(item.row, item.hunkStart, item.hunkIndex);
  });
  wrap.innerHTML = html;
  if(diffShell) diffShell.hidden = false;
  if(diffFoot) diffFoot.hidden = false;
  wrap.scrollTop = scrollTop;
  reqDocHistoryHunk = Math.max(0, Math.min(reqDocHistoryHunk, prepared.hunks - 1));
  reqDocHistoryUpdateHunkLabel();
  reqDocHistoryBuildOverview();
}
function restoreReqDocHistory(){
  if(!reqDocHistoryDocId || !reqDocHistorySel){ toast("先选择一个历史版本", "warn"); return; }
  if(!reqDocHistoryCanRestore){ toast("你对该项目只有查看权限", "warn"); return; }
  var entry = reqDocHistoryFind(reqDocHistorySel);
  if(!entry){ toast("先选择一个历史版本", "warn"); return; }
  var docId = reqDocHistoryDocId, historyId = reqDocHistorySel;
  var fromReader = reqDocHistoryFromReader;
  UI.showConfirm({
    title: "恢复历史版本",
    msg: "当前正文会先留一版快照，再替换为第 " + entry.versionNo + " 版的内容"
      + (fromReader ? "。" : "（未保存的修改会丢失）。") + "确定恢复？",
    okText: "恢复"
  }).then(function(ok){
    if(!ok) return;
    API.post("/api/req-docs/" + encodeURIComponent(docId) + "/restore", { historyId: historyId }).then(function(){
      toast("已恢复到第 " + entry.versionNo + " 版", "fs");
      loadReqDocs(true);
      backFromDocHistory();
    }).catch(function(ex){ toast(ex.message || "恢复失败", "bad"); });
  });
}

function reqTocRoot(){
  if(isMarkdownDoc()) return $("reqDocMdPreview");
  if(isUniverDoc()) return null;   // 在线文档直接从快照取标题，没有可查询的 DOM
  return document.querySelector(".reqdoc-editbody .sun-editor-editable");
}
function collectToc(){
  var root = reqTocRoot();
  var items = [];
  if(isSheetDoc()){
    /* 表格没有标题层级，大纲区留空提示，不按单元格内容生成 */
    tocItems = [];
    return;
  }
  if(isUniverDoc()){
    var heads = reqUniverView ? snapshotHeadings(reqUniverView.getSnapshot()) : [];
    heads.forEach(function(h, i){
      items.push({ anchor: "u" + i, level: h.level, text: h.text, depth: 0, parent: null, hasChild: false, startIndex: h.startIndex });
    });
  }else if(root){
    var hs = root.querySelectorAll("h1,h2,h3,h4,h5,h6");
    for(var i = 0; i < hs.length; i++){
      var el = hs[i];
      var lv = parseInt(el.tagName.charAt(1), 10) || 1;
      var text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if(!text) continue;
      var anchor = "t" + items.length;
      el.setAttribute("data-toc", anchor);
      items.push({ anchor: anchor, level: lv, text: text, depth: 0, parent: null, hasChild: false });
    }
  }
  /* 层级按"标题级别栈"算，不按级别差：H1 后面直接跟 H3 时不该多缩进两层 */
  var stack = [];
  items.forEach(function(t){
    while(stack.length && stack[stack.length - 1].level >= t.level) stack.pop();
    t.depth = Math.min(stack.length, 3);
    t.parent = stack.length ? stack[stack.length - 1].anchor : null;
    stack.push(t);
  });
  var byAnchor = {};
  items.forEach(function(t){ byAnchor[t.anchor] = t; });
  items.forEach(function(t){
    if(t.parent && byAnchor[t.parent]) byAnchor[t.parent].hasChild = true;
  });
  tocItems = items;
}
function renderToc(){
  var body = $("reqDocTocBody");
  if(!body) return;
  if(!tocItems.length){
    body.innerHTML = '<div class="rt-empty">'
      + (isSheetDoc() ? "表格文档没有大纲。" : "正文里用标题样式写几段（一级/二级标题），这里会自动生成大纲。")
      + '</div>';
    return;
  }
  /* 折叠：父项收起时，它的所有后代一起隐藏 */
  var hidden = {};
  tocItems.forEach(function(t){
    if(t.parent && (tocCollapsed[t.parent] || hidden[t.parent])) hidden[t.anchor] = true;
  });
  var html = "";
  tocItems.forEach(function(t){
    if(hidden[t.anchor]) return;
    var lv = Math.min(t.depth + 1, 4);
    var caret = t.hasChild
      ? '<span class="rt-caret' + (tocCollapsed[t.anchor] ? " collapsed" : "") + '" data-toc-fold="' + t.anchor + '">' + icon("chevronDown", 12) + '</span>'
      : '<span class="rt-caret"></span>';
    html += '<button class="rt-item rt-lv' + lv + (t.anchor === tocActive ? " active" : "") + '"' +
      ' type="button" data-toc-go="' + t.anchor + '" title="' + esc(t.text) + '">' +
      caret + '<span class="rt-text">' + esc(t.text) + '</span></button>';
  });
  body.innerHTML = html;
}
function rebuildToc(){
  collectToc();
  renderToc();
  refreshTocActive();
}
function scheduleTocRebuild(){
  if(tocBuildTimer) clearTimeout(tocBuildTimer);
  tocBuildTimer = setTimeout(function(){ tocBuildTimer = null; rebuildToc(); }, 400);
}
function markTocActive(anchor){
  if(!anchor || anchor === tocActive) return;
  tocActive = anchor;
  var body = $("reqDocTocBody");
  if(!body) return;
  var prev = body.querySelector(".rt-item.active");
  if(prev) prev.classList.remove("active");
  var next = body.querySelector('[data-toc-go="' + anchor + '"]');
  if(next) next.classList.add("active");
}
function reqScrollRoot(){
  var el = $("reqDocEditPage");
  while(el && el !== document.body && el !== document.documentElement){
    var cs = window.getComputedStyle(el);
    if(/(auto|scroll)/.test(cs.overflowY)) return el;
    el = el.parentElement;
  }
  return null;
}
function scrollToToc(anchor){
  if(isUniverDoc()){
    var hit = null;
    for(var i = 0; i < tocItems.length; i++) if(tocItems[i].anchor === anchor) hit = tocItems[i];
    if(hit && reqUniverView) reqUniverView.scrollToIndex(hit.startIndex);
    markTocActive(anchor);
    return;
  }
  var root = reqTocRoot();
  if(!root) return;
  var el = root.querySelector('[data-toc="' + anchor + '"]');
  if(!el) return;
  if(isMarkdownDoc() && mdMode === "edit"){
    /* 编辑态看不到预览：先切到分屏，等布局完成再滚动 */
    setMdMode("split");
    setTimeout(function(){ scrollToToc(anchor); }, 80);
    return;
  }
  var md = isMarkdownDoc();
  var bar = md ? null : ($("reqDocEditPage") ? $("reqDocEditPage").querySelector(".reqdoc-editbar") : null);
  var offset = md ? 14 : (bar ? bar.getBoundingClientRect().height : 0) + 40;
  var sc = md ? $("reqDocMdPreview") : reqScrollRoot();
  if(sc){
    var top = sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top - offset;
    if(top < 0) top = 0;
    try{ sc.scrollTo({ top: top, behavior: "smooth" }); }
    catch(e){ sc.scrollTop = top; }
  }else{
    var top2 = el.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop || 0) - offset;
    if(top2 < 0) top2 = 0;
    try{ window.scrollTo({ top: top2, behavior: "smooth" }); }
    catch(e){ window.scrollTo(0, top2); }
  }
  markTocActive(anchor);
}
function refreshTocActive(){
  if(!tocItems.length) return;
  var page = $("reqDocEditPage");
  if(!page || page.hidden) return;
  var root = reqTocRoot();
  if(!root) return;
  var md = isMarkdownDoc();
  if(md && mdMode === "edit") return;   // 编辑态预览不可见，滚动位置无意义
  var line = md ? (root.getBoundingClientRect().top + 24) : 96;   // 判定线：标题越过它就算"已经读到这一节"
  var cur = tocItems[0].anchor;
  for(var i = 0; i < tocItems.length; i++){
    var el = root.querySelector('[data-toc="' + tocItems[i].anchor + '"]');
    if(!el) continue;
    if(el.getBoundingClientRect().top <= line) cur = tocItems[i].anchor;
    else break;
  }
  markTocActive(cur);
}
function setTocVisible(on){
  var page = $("reqDocEditPage");
  if(!page) return;
  if(on) page.classList.remove("no-toc"); else page.classList.add("no-toc");
  try{ localStorage.setItem("ds.reqToc", on ? "1" : "0"); }catch(e){ /* 隐私模式忽略 */ }
}
function tocVisiblePref(){
  try{ return localStorage.getItem("ds.reqToc") !== "0"; }catch(e){ return true; }
}
function setReqDocSaving(on){
  reqDocSaving = !!on;
  var btn = $("reqDocSave");
  if(btn) btn.disabled = !!on;
}
function currentReqDocContent(){
  if(isMarkdownDoc()) return $("reqDocMdCanvas") ? $("reqDocMdCanvas").value : "";
  if(isUniverDoc()) return reqUniverView ? reqDocSnapStrip(JSON.stringify(reqUniverView.getSnapshot())) : "";
  if(isSheetDoc()) return reqSheetView ? reqDocSnapStrip(JSON.stringify(reqSheetView.getSnapshot())) : "";
  reqFindUnwrap();
  return reqEditor ? reqDocHtmlStripImg(reqEditor.getContents(true)) : "";
}
/* 409 时默认保留本地草稿；只有用户二次确认才加载服务器版本 */
function confirmReloadReqDoc(){
  var id = editingDocId;
  if(!id) return;
  UI.showConfirm({
    title: "加载服务器上的最新内容？",
    msg: "加载后会替换当前正文，<b>你本地未保存的修改会丢失</b>。建议先复制需要保留的内容。",
    okText: "加载最新内容",
    cancelText: "保留我的修改"
  }).then(function(ok){
    if(ok && editingDocId === id) openReqDocEditor(id);
  });
}
/* opts.silent：关闭链路的保存，成功后不弹「仍可发布」提示（由关闭弹窗决定后续动作）
   opts.autosave：停顿自动保存，不弹提示、不刷列表；final=false，图片转存留给手动保存 */
function saveReqDoc(opts){
  var auto = !!(opts && opts.autosave);
  var silent = !!(opts && opts.silent) || auto;
  if(reqDocReadOnly){
    if(!auto) toast("你对该项目只有查看权限", "warn");
    return Promise.resolve(null);
  }
  if(reqDocSaving) return reqDocSavePromise || Promise.resolve(null);
  /* 焦点还在标题框时直接点保存：以输入框当前值为准，不依赖 blur 已提交 */
  var titleInput = $("reqDocTitle");
  if(titleInput && !titleInput.disabled) editingMeta.title = titleInput.value;
  var title = (editingMeta.title || "").trim();
  var reqId = editingMeta.reqId;
  if(!title){
    if(auto) setReqDocSaveState("noTitle");
    else{
      toast("文档标题不能为空，请填写后再保存", "warn");
      if(titleInput) titleInput.focus();
    }
    return Promise.resolve(null);
  }
  var md = isMarkdownDoc();
  if(!md && isUniverDoc() && !reqUniverView){
    if(auto){ scheduleReqDocAutoSave(1500); return Promise.resolve(null); }
    toast("正文编辑器还在加载，请稍候再保存", "warn");
    return Promise.resolve(null);
  }
  if(!md && isSheetDoc() && !reqSheetView){
    if(auto){ scheduleReqDocAutoSave(1500); return Promise.resolve(null); }
    toast("表格编辑器还在加载，请稍候再保存", "warn");
    return Promise.resolve(null);
  }
  if(!md && !isUniverDoc() && !isSheetDoc() && !reqEditor){
    if(auto){ scheduleReqDocAutoSave(1500); return Promise.resolve(null); }
    toast("正文编辑器还在加载，请稍候再保存", "warn");
    return Promise.resolve(null);
  }
  var parentId = $("reqDocParent") ? $("reqDocParent").value : "";
  /* 下拉不可用时（分类还没加载 / 只读）不要拿它的空值覆盖：否则一次保存会把文档原分类清掉 */
  var catSelForSave = $("reqDocCategory");
  var categoryId = catSelForSave && !catSelForSave.disabled
    ? catSelForSave.value : (editingMeta.categoryId || "");
  var content = currentReqDocContent();
  var format = md ? "markdown" : (isUniverDoc() ? "univer" : (isSheetDoc() ? "sheet" : "html"));
  /* 表格有独立的 20MB / 单元格上限，其余正文与后端保持一致：超限先提示，不发请求 */
  if(format !== "sheet" && content && content.length > REQ_DOC_CONTENT_MAX){
    if(auto){
      reqDocAutoBlocked = true;
      setReqDocSaveState("error");
      if(!reqDocAutoErrorToasted){
        reqDocAutoErrorToasted = true;
        toast(REQ_DOC_CONTENT_HINT + "（自动保存已暂停，请精简后手动保存）", "warn");
      }
    }else{
      toast(REQ_DOC_CONTENT_HINT, "warn");
    }
    return Promise.resolve(null);
  }
  var body = {
    reqId: reqId || null,
    title: title,
    content: content,
    status: editingMeta.status || "draft",
    format: format,
    docType: $("reqDocType").value,
    parentId: parentId || null,
    categoryId: categoryId || "",
    updatedAt: editingMeta.updatedAt || null,
    /* 自动保存先落正文与标题；内联图片转附件只在 manual（final=true）时做。
       autosave 让服务端跳过历史/动态：本轮第一次保存仍按普通保存留一条历史 */
    autosave: auto && reqDocSessionSaved,
    final: !auto
  };
  var id = editingDocId;
  setReqDocSaveState("saving");
  setReqDocSaving(true);
  var p = id ? API.put("/api/req-docs/" + encodeURIComponent(id), body)
             : API.post("/api/req-docs", body);
  reqDocSavePromise = p.then(function(doc){
    /* 保存期间已切到别的文档：只刷新列表，不要回填到当前编辑页 */
    if(id && editingDocId !== doc.id){
      if(!auto) loadReqDocs(true);
      return doc;
    }
    editingDocId = doc.id;
    state.reqDocId = doc.id;
    editingMeta.updatedAt = doc.updatedAt || editingMeta.updatedAt;
    if(doc.publishedAt !== undefined) editingMeta.publishedAt = doc.publishedAt || null;
    /* 分类/归属可能随保存变化：即便用户还在输入（不走 fillReqDocEditor），元数据也要对齐服务器返回值 */
    editingMeta.categoryId = doc.categoryId || "";
    editingMeta.reqId = doc.reqId || "";
    syncReqDocCatDefaultHint();
    reqDocLastSavedTs = Date.parse(doc.updatedAt) || Date.now();
    reqDocSessionSaved = true;
    reqDocAutoRetryDelay = 0;
    reqDocAutoErrorToasted = false;
    /* 保存请求发出后用户继续输入：保留当前正文，只把基线推进到刚保存的版本 */
    var curTitleInput = $("reqDocTitle");
    var latestTitle = String((curTitleInput && !curTitleInput.disabled ? curTitleInput.value : editingMeta.title) || "").trim();
    if(currentReqDocContent() !== content || latestTitle !== title){
      reqDocDirty = true;
      setReqDocSaveState("typing");
      if(auto) scheduleReqDocAutoSave(800);
    }else{
      reqDocDirty = false;
      clearDraftOnSave(doc.id);
      if(auto) setReqDocSaveState("saved");
      else fillReqDocEditor(doc, { keepBody: true });
    }
    syncReqDocEditHead(doc);
    /* 升级后的首次保存已落库：提示条完成使命，原文已在历史版本里 */
    if(reqDocUpgradedFrom && docFormatOf(doc.format) === "univer"){
      reqDocUpgradedFrom = "";
      hideReqDocUpgradeNote();
    }
    refreshReqDocPublishBtn();
    syncReqDocPageHead();
    syncRrdDocTitle();
    if(auto){
      /* 自动保存不打断写作：只把内存里的列表项对齐，不重载列表与动态 */
      [reqDocList, reqDocSearchList].forEach(function(list){
        if(!list) return;
        for(var i = 0; i < list.length; i++){
          if(list[i].id !== doc.id) continue;
          list[i].title = doc.title || list[i].title;
          list[i].updatedAt = doc.updatedAt || list[i].updatedAt;
          list[i].format = doc.format || list[i].format;
          if(doc.publishedAt !== undefined) list[i].publishedAt = doc.publishedAt || null;
        }
      });
      return doc;
    }
    if(silent){
      /* 关闭链路的保存：成功后直接关闭，发布与否由关闭弹窗上的按钮决定 */
    }else if(editingMeta.publishedAt){
      toast("文档已保存", "fs");
    }else{
      /* 保存 ≠ 发布：不打断写作，但把「仍是草稿」和一次性「发布」动作一起递到手边。
         提示在屏幕上停留 8 秒，点的时候要确认还是这篇文档，避免发布到后来打开的文档 */
      UI.toastAction("已保存为草稿 · 项目成员暂不可见", "发布", function(){
        if(editingDocId !== doc.id){ toast("已切换文档，没有发布「" + (doc.title || "原文档") + "」", "warn"); return; }
        reqDocSetPublished(true);
      }, "fs", 8000);
    }
    loadReqDocs(true);
    activityUI.loadInto($("reqDocActivityList"), "/api/req-docs/" + encodeURIComponent(doc.id) + "/activities");
    return doc;
  }).catch(function(ex){
    if(ex && ex.code === 409){
      /* 冲突不覆盖本地：正文、dirty 状态都保持原样，由用户显式选择是否加载服务器版本 */
      reqDocAutoBlocked = true;
      setReqDocSaveState("conflict");
      if(!auto){
        reqDocAutoErrorToasted = true;
        UI.toastAction("保存冲突：文档已被他人修改，你的修改仍保留在编辑器中", "查看最新内容", confirmReloadReqDoc, "bad", 15000);
        return null;
      }
      if(reqDocAutoErrorToasted) return null;
      reqDocAutoErrorToasted = true;
      UI.toastAction("自动保存已暂停：文档已被他人修改，你的内容仍在编辑器中", "查看最新内容", confirmReloadReqDoc, "bad", 15000);
      return null;
    }
    if(auto){
      setReqDocSaveState(navigator.onLine ? "error" : "offline");
      if(!reqDocAutoErrorToasted){
        reqDocAutoErrorToasted = true;
        toast("自动保存失败，稍后自动重试；也可以点「重试保存」", "warn");
      }
      if(navigator.onLine) scheduleReqDocAutoRetry();
      return null;
    }
    /* 手动保存失败：把「重试保存」按钮递出来，避免正文停在未保存又找不到入口 */
    setReqDocSaveState(navigator.onLine ? "error" : "offline");
    toast(ex.message || "保存失败", "bad");
    return null;
  }).then(function(doc){
    reqDocSaving = false;
    reqDocSavePromise = null;
    setReqDocSaving(false);
    /* 手动保存/重试的成功路径会停在 saving：这里重新按 dirty 计算落回已保存；
       conflict / error 是显式结果，保留原状态不动 */
    if(reqDocSaveState === "saving") refreshReqDocSavedText();
    else renderReqDocSaveState();
    return doc;
  });
  return reqDocSavePromise;
}
function deleteReqDoc(){
  if(reqDocReadOnly){ toast("你对该项目只有查看权限", "warn"); return; }
  var id = editingDocId || state.reqDocId;
  if(!id){ toast("先打开一份已保存的文档", "warn"); return; }
  var d = reqDocById(id);
  if(d && !canEditDoc(d)){ toast("仅文档负责人或空间管理员可删除", "warn"); return; }
  UI.showConfirm({
    title: "删除文档",
    msg: "文档会移入回收站，" + APP_LIMITS.trashRetainDays + " 天内可恢复；期间工作项与需求池的关联保留。确定删除？",
    okText: "移到回收站"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/req-docs/" + encodeURIComponent(id)).then(function(){
      toast("已移入回收站");
      closeReqDocEditor();
      loadReqDocs(true);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
function importReqDoc(){
  if(reqDocReadOnly){ toast("你对该项目只有查看权限", "warn"); return; }
  var input = $("reqDocImportFile");
  if(input){
    input.accept = isSheetDoc() ? ".xlsx" : ".docx,.doc,.md,.markdown,.txt,.html,.htm,.xlsx";
    input.click();
  }
}
/* 新阅读「更多」→ 导入文件：正文写进正在看的画布，不落到编辑页 */
function importRrdDocBody(){
  if(!rrdInlineVditorView()){
    toast(rrdReadLocked ? "阅读已锁定，先解锁再导入" : "当前文档不可编辑，无法导入", "warn");
    return;
  }
  var input = $("reqDocImportFile");
  if(!input){ toast("导入入口还没就绪，请稍后再试", "warn"); return; }
  input.accept = ".docx,.doc,.md,.markdown,.txt,.html,.htm";
  input.click();
}
/* 编辑器导入：解析成预览弹窗，确认后才写入正文；取消则正文保持不变 */
var importPreviewConfirm = null;
function closeDocImportPreview(){
  importPreviewConfirm = null;
  if($("dlgDocImportPreview")) UI.closeModal($("dlgDocImportPreview"));
  if($("docImportPreviewFrame")) $("docImportPreviewFrame").removeAttribute("srcdoc");
}
function openDocImportPreview(file, html, label, onConfirm){
  importPreviewConfirm = onConfirm || null;
  if($("docImportPreviewMeta")) $("docImportPreviewMeta").textContent = docImportMetaText(file, label, html);
  if($("docImportPreviewFrame")) $("docImportPreviewFrame").srcdoc = docPreviewDocument(html);
  UI.openModal($("dlgDocImportPreview"));
}
function onReqDocImportFile(e){
  var input = e.target;
  var f = input.files && input.files[0];
  input.value = "";
  if(!f) return;
  var kind = reqDocFileKind(f.name);
  if(!kind){ toast(REQ_DOC_FILE_HINT, "warn"); return; }
  var limit = kind === "excel" ? REQ_SHEET_FILE_MAX : reqDocFileMax();
  if(f.size > limit){ toast("文件超过 " + limitLabel(limit) + "，请拆分后再导入", "warn"); return; }
  /* 新阅读是一个 Markdown 画布：导入一律整篇替换，不走编辑页的格式切换，
     也不能被模块级 editingMeta.format 的旧值带去隐藏的表格 / 在线文档 */
  if(rrdInlineVditorView()){
    if(kind === "excel"){ toast("当前文档是 Markdown；表格请新建表格文档后再导入 .xlsx", "warn"); return; }
    if(kind === "word"){
      toast("正在解析 Word 文档…", "info");
      fetchWordImport(f).then(function(data){
        var html = data.content || "";
        openDocImportPreview(f, html, "Word → 富文本" + (data.warnings ? " · " + data.warnings : ""), function(){
          applyImportedHtml(f.name, html);
        });
      }).catch(function(ex){ toast(ex.message || "导入失败", "bad"); });
      return;
    }
    var readInline = kind === "html" ? readHtmlFile(f) : readTextFile(f);
    readInline.then(function(text){
      if(kind === "html"){
        loadMarkdownLib().then(function(){
          return normalizeImportedHtml(text);
        }).then(function(html){
          openDocImportPreview(f, window.DOMPurify.sanitize(html), "HTML", function(){
            applyImportedText(f.name, html, "html");
          });
        }).catch(function(ex){ toast(ex.message || "预览组件加载失败", "bad"); });
        return;
      }
      if(reqDocFileExt(f.name) === "txt"){
        openDocImportPreview(f, "<pre>" + esc(text) + "</pre>", "纯文本", function(){
          applyImportedText(f.name, text, "markdown");
        });
        return;
      }
      loadMarkdownLib().then(function(){
        var html = "";
        try{ html = window.marked.parse(text, { gfm: true, breaks: false }); }catch(err){ html = ""; }
        openDocImportPreview(f, window.DOMPurify.sanitize(html), "Markdown", function(){
          applyImportedText(f.name, text, "markdown");
        });
      }).catch(function(ex){ toast(ex.message || "预览组件加载失败", "bad"); });
    }).catch(function(ex){ toast(ex.message || "读取文件失败", "bad"); });
    return;
  }
  if(reqDocReadOnly){ toast("你对该项目只有查看权限", "warn"); return; }
  if(kind === "excel"){
    toast("正在解析 Excel…", "info");
    excelFileToSnapshot(f).then(function(snap){
      openDocImportPreview(f, sheetSnapshotToHtml(snap),
        "Excel · " + (snap.sheetOrder || []).length + " 个工作表",
        function(){ applyImportedSheet(f.name, snap); });
    }).catch(function(ex){ toast(ex.message || "Excel 解析失败", "bad"); });
    return;
  }
  if(isUniverDoc()){
    importUniverFile(f, kind);
    return;
  }
  if(isSheetDoc()){
    toast("表格文档只能导入 Excel 文件（.xlsx）；文本请新建文档后导入", "warn");
    return;
  }
  if(kind === "word"){
    toast("正在解析 Word 文档…", "info");
    fetchWordImport(f).then(function(data){
      var html = data.content || "";
      openDocImportPreview(f, html, "Word → 富文本" + (data.warnings ? " · " + data.warnings : ""), function(){
        applyImportedHtml(f.name, html);
      });
    }).catch(function(ex){ toast(ex.message || "导入失败", "bad"); });
    return;
  }
  var read = kind === "html" ? readHtmlFile(f) : readTextFile(f);
  read.then(function(text){
    if(kind === "html"){
      loadMarkdownLib().then(function(){
        return normalizeImportedHtml(text);
      }).then(function(html){
        openDocImportPreview(f, window.DOMPurify.sanitize(html), "HTML", function(){
          applyImportedText(f.name, html, "html");
        });
      }).catch(function(ex){ toast(ex.message || "预览组件加载失败", "bad"); });
      return;
    }
    if(reqDocFileExt(f.name) === "txt"){
      openDocImportPreview(f, "<pre>" + esc(text) + "</pre>", "纯文本", function(){
        applyImportedText(f.name, text, "markdown");
      });
      return;
    }
    loadMarkdownLib().then(function(){
      var html = "";
      try{ html = window.marked.parse(text, { gfm: true, breaks: false }); }catch(err){ html = ""; }
      openDocImportPreview(f, window.DOMPurify.sanitize(html), "Markdown", function(){
        applyImportedText(f.name, text, "markdown");
      });
    }).catch(function(ex){ toast(ex.message || "预览组件加载失败", "bad"); });
  }).catch(function(ex){ toast(ex.message || "读取文件失败", "bad"); });
}
/* 在线文档导入：文件统一转成 HTML 后重挂编辑器（确认写入前的预览仍走同一套弹窗） */
function importUniverFile(f, kind){
  var preview = function(html, label, importHtml){
    openDocImportPreview(f, html, label, function(){ importUniverHtml(f.name, importHtml === undefined ? html : importHtml); });
  };
  if(kind === "word"){
    toast("正在解析 Word 文档…", "info");
    fetchWordImport(f).then(function(data){
      preview(data.content || "", "Word → 富文本" + (data.warnings ? " · " + data.warnings : ""));
    }).catch(function(ex){ toast(ex.message || "导入失败", "bad"); });
    return;
  }
  var read = kind === "html" ? readHtmlFile(f) : readTextFile(f);
  read.then(function(text){
    if(kind === "html"){
      loadMarkdownLib().then(function(){
        return normalizeImportedHtml(text);
      }).then(function(html){
        /* 预览走 DOMPurify，写入用归一化原件：与富文本导入保持同一份内容 */
        preview(window.DOMPurify.sanitize(html), "HTML", html);
      }).catch(function(ex){ toast(ex.message || "预览组件加载失败", "bad"); });
      return;
    }
    if(reqDocFileExt(f.name) === "txt"){
      /* 预览按白底等宽排版展示，写入正文按段落拆分（转换器不认裸 <pre>） */
      preview("<pre>" + esc(text) + "</pre>", "纯文本", plainTextToHtml(text));
      return;
    }
    loadMarkdownLib().then(function(){
      var html = "";
      try{ html = window.marked.parse(text, { gfm: true, breaks: false }); }catch(err){ html = ""; }
      preview(window.DOMPurify.sanitize(html), "Markdown");
    }).catch(function(ex){ toast(ex.message || "预览组件加载失败", "bad"); });
  }).catch(function(ex){ toast("读取文件失败", "bad"); });
}
function plainTextToHtml(text){
  return String(text || "").split(/\r?\n/).map(function(line){
    return "<p>" + esc(line) + "</p>";
  }).join("");
}
function importUniverHtml(name, html){
  return mountReqUniver(null, html).then(function(view){
    if(!view) return;
    markReqDocDirty();
    updateReqDocCount();
    toast("已导入「" + name + "」，可直接编辑，改动会自动保存", "fs");
  });
}
/* 导入 Excel：正文切到表格格式并挂载新快照（原正文会随保存被替换） */
function applyImportedSheet(name, snap){
  disposeReqUniver();
  editingMeta.format = "sheet";
  setDocFormatUI("sheet");
  return mountReqSheet(snap).then(function(view){
    if(!view) return;
    markReqDocDirty();
    updateReqDocCount();
    toast("已导入「" + name + "」为表格，可直接编辑，改动会自动保存", "fs");
  });
}
/* 新阅读就地编辑的 Vditor：导入要写进正在看的画布，不能落到隐藏的整页编辑器/旧文本框 */
function rrdInlineVditorView(){
  /* 只认可编辑的画布：锁定阅读或只读账号仍挂着只读实例，导入不能借它写正文 */
  if(!rrdInline || rrdReadLocked || !rrdInlineCanEdit(rrdInline.doc)) return null;
  return (rrdInline.format === "markdown" && rrdInline.view
    && rrdInline.view.kind === "vditor" && typeof rrdInline.view.importMarkdown === "function")
    ? rrdInline.view : null;
}
function rrdInlineApplyImport(view, name, md){
  if(!view || rrdInlineVditorView() !== view) return;
  var before = "";
  try{ before = view.getMarkdown(); }catch(e){ before = ""; }
  Promise.resolve(view.importMarkdown(md == null ? "" : String(md))).then(function(ok){
    if(!ok){ toast("导入失败，请重试", "bad"); return; }
    if(rrdInlineVditorView() !== view) return;
    rrdInlineMarkDirty();
    rebuildRrdToc();
    try{
      updateRrdDocStats(view.el.querySelector(".vditor-wysiwyg .vditor-reset") || view.el);
    }catch(e){ /* 字数统计失败不影响导入 */ }
    if(before !== null && before !== undefined && before !== ""){
      UI.toastAction("已导入「" + name + "」，正文已替换", "撤销", function(){
        if(rrdInlineVditorView() !== view) return;
        try{ view.setMarkdown(before); }catch(e){ return; }
        rrdInlineMarkDirty();
        rebuildRrdToc();
        try{
          updateRrdDocStats(view.el.querySelector(".vditor-wysiwyg .vditor-reset") || view.el);
        }catch(e){ /* 字数统计失败不影响撤销 */ }
      }, "fs");
      return;
    }
    toast("已导入「" + name + "」，正文已替换，可直接编辑；导入前的版本可在「历史版本」恢复", "fs");
  }).catch(function(ex){ toast(ex && ex.message ? ex.message : "导入失败", "bad"); });
}
/* 导入文本类文件：按文件类型切换文档格式，正文直接进入可编辑状态 */
function applyImportedText(name, text, format){
  var inlineView = rrdInlineVditorView();
  if(inlineView){
    if(format === "markdown"){
      rrdInlineApplyImport(inlineView, name, text);
    }else{
      htmlToMarkdownRich(text).then(function(md){
        rrdInlineApplyImport(inlineView, name, md);
      }).catch(function(ex){ toast(ex.message || "导入失败", "bad"); });
    }
    return;
  }
  if(isUniverDoc()){
    if(format === "markdown"){
      loadMarkdownLib().then(function(){
        var html = "";
        try{ html = window.marked.parse(text, { gfm: true, breaks: false }); }catch(e){ html = ""; }
        importUniverHtml(name, html);
      }).catch(function(ex){ toast(ex.message || "预览组件加载失败", "bad"); });
    }else{
      importUniverHtml(name, text);
    }
    return;
  }
  if(format === "markdown"){
    if(!isMarkdownDoc()){
      editingMeta.format = "markdown";
      setDocFormatUI("markdown");
    }
    if(!$("reqDocMdCanvas")) return;
    $("reqDocMdCanvas").value = text;
    markReqDocDirty();
    renderMarkdownPreview();
    rebuildToc();
    updateReqDocCount();
    toast("已导入「" + name + "」，已切换为 Markdown，可直接编辑", "fs");
    return;
  }
  if(!isMarkdownDoc()){
    var insert = function(){
      if(!reqEditor) return;
      setReqEditorContents(text);
      markReqDocDirty();
      rebuildToc();
      updateReqDocCount();
      toast("已导入「" + name + "」，可直接编辑", "fs");
    };
    if(reqEditor){ insert(); return; }
    ensureEditor().then(function(ed){ if(ed) insert(); })
      .catch(function(ex){ toast(ex.message || "编辑器加载失败", "bad"); });
    return;
  }
  /* 当前是 Markdown 文档：HTML 按 Markdown 降级写入，不再把文档切成旧富文本 */
  var importedDocId = editingDocId;
  htmlToMarkdownRich(text).then(function(md){
    if(editingDocId !== importedDocId || !isMarkdownDoc()) return;
    if(!$("reqDocMdCanvas")) return;
    $("reqDocMdCanvas").value = md;
    markReqDocDirty();
    renderMarkdownPreview();
    rebuildToc();
    updateReqDocCount();
    toast("已导入「" + name + "」，表格与图片保留，样式按 Markdown 降级", "fs");
  }).catch(function(ex){ toast(ex.message || "导入失败", "bad"); });
}
function applyImportedHtml(name, html){
  var inlineView = rrdInlineVditorView();
  if(inlineView){
    /* 新阅读画布是 Markdown：Word / HTML 先转成保留样式的 Markdown 再整篇替换 */
    htmlToMarkdownRich(html).then(function(md){
      rrdInlineApplyImport(inlineView, name, md);
    }).catch(function(ex){ toast(ex.message || "导入失败", "bad"); });
    return;
  }
  if(isUniverDoc()){
    importUniverHtml(name, html);
    return;
  }
  if(isMarkdownDoc()){
    /* 整页编辑页的 Markdown 文档同样统一转 Markdown，不切回旧富文本 */
    var importedDocId = editingDocId;
    htmlToMarkdownRich(html).then(function(md){
      if(editingDocId !== importedDocId || !isMarkdownDoc()) return;
      applyImportedText(name, md, "markdown");
      toast("已导入「" + name + "」，表格与图片保留，样式按 Markdown 降级", "fs");
    }).catch(function(ex){ toast(ex.message || "导入失败", "bad"); });
    return;
  }
  if(editingMeta.format !== "html"){
    editingMeta.format = "html";
    setDocFormatUI("html");
  }
  var apply = function(){
    if(!reqEditor) return;
    setReqEditorContents(html);
    markReqDocDirty();
    rebuildToc();
    updateReqDocCount();
    toast("已导入「" + name + "」，可直接编辑，改动会自动保存", "fs");
  };
  if(reqEditor){
    apply();
  }else{
    ensureEditor().then(function(ed){
      if(!ed || editingMeta.format !== "html") return;
      apply();
    }).catch(function(ex){ toast(ex.message || "编辑器加载失败", "bad"); });
  }
}
function exportSheetXlsx(snapshot, title){
  var name = (title || "表格").replace(/[\\/:*?"<>|]/g, "_") + ".xlsx";
  toast("正在生成 Excel…", "info");
  return snapshotToExcel(snapshot).then(function(bytes){
    downloadBlob(name, new Blob([bytes],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    toast("已导出 " + name, "fs");
  }).catch(function(ex){
    toast(ex.message || "导出 Excel 失败", "bad");
  });
}
function exportReqDoc(){
  if(isSheetDoc()){
    if(!reqSheetView){ toast("表格还在加载，请稍候再导出", "warn"); return; }
    exportSheetXlsx(reqSheetView.getSnapshot(), editingMeta.title || "表格");
    return;
  }
  var md = isMarkdownDoc();
  var univer = isUniverDoc();
  var text = md ? ($("reqDocMdCanvas") ? $("reqDocMdCanvas").value : "")
                : (univer ? (reqUniverView ? snapshotToHtml(reqUniverView.getSnapshot()) : "")
                          : (reqEditor ? reqEditor.getContents(true) : ""));
  var ext = md ? ".md" : ".html";
  var mime = md ? "text/markdown;charset=utf-8" : "text/html;charset=utf-8";
  var name = (editingMeta.title || "文档").replace(/[\\/:*?"<>|]/g, "_") + ext;
  /* 导出 HTML 要能脱离系统独立打开：补全地址（含应用上下文前缀）、还原标题、补文档骨架与最小样式 */
  var body = md ? (text || "") : toStandaloneHtml(text || "", editingMeta.title);
  var blob = new Blob([body], { type: mime });
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 0);
  toast("已导出 " + name + exportAttachHint(), "fs");
}
/* 编辑页「导出 Markdown」：Univer / 富文本走 HTML 转换，Markdown 文档直接复用原文导出 */
function exportReqDocMarkdown(){
  if(isSheetDoc()){ toast("表格请用「导出 Excel」", "warn"); return; }
  if(isMarkdownDoc()){ exportReqDoc(); return; }
  var html = isUniverDoc()
    ? (reqUniverView ? snapshotToHtml(reqUniverView.getSnapshot()) : "")
    : (reqEditor ? reqEditor.getContents(true) : "");
  if(!html){ toast("正文为空，没有可导出的内容", "warn"); return; }
  exportReqDocMarkdownFile(editingMeta.title || "文档", html)
    .catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
/* 附件是独立文件，不随 Markdown / HTML / Word 导出；导出成功时顺带说清 */
function exportAttachHint(){
  var page = $("reqDocEditPage");
  if(!page || page.hidden) return "";
  var list = $("reqDocAttachList");
  var n = list && list.__attList ? list.__attList.length : 0;
  return n ? "（附件 " + n + " 个需单独下载）" : "";
}
function exportReqDocFromReader(docId){
  var doc = reqDocById(docId);
  if(!doc){ toast("文档信息未加载", "bad"); return; }
  var seq = ++readerExportSeq;
  API.get("/api/req-docs/" + encodeURIComponent(docId)).then(function(full){
    if(seq !== readerExportSeq) return;
    if(full.format === "sheet"){
      var snap = parseSheetSnapshot(full.sheetContent);
      if(!snap){ toast("表格正文为空，没有可导出的内容", "warn"); return; }
      exportSheetXlsx(snap, full.title || "表格");
      return;
    }
    var md = full.format === "markdown";
    var toHtml = full.format === "univer"
      ? Promise.all([loadDocUniverIO(), docEditorDep().then(function(ed){ return ed.ensureVendor(); })]).then(function(){
          if(seq !== readerExportSeq) return null;
          var snap = parseSnapshot(full.content);
          return snap ? snapshotToHtml(snap) : "";
        })
      : Promise.resolve(full.content || "");
    return toHtml.then(function(text){
      if(text === null) return;
      var ext = md ? ".md" : ".html";
      var mime = md ? "text/markdown;charset=utf-8" : "text/html;charset=utf-8";
      var name = (full.title || "文档").replace(/[\\/:*?"<>|]/g, "_") + ext;
      /* 导出 HTML 要能脱离系统独立打开：补全地址（含应用上下文前缀）、还原标题、补文档骨架与最小样式 */
      var body = md ? text : toStandaloneHtml(text, full.title);
      var blob = new Blob([body], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 0);
      toast("已导出 " + name, "fs");
    });
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
/* Markdown 导出：Univer / 富文本正文转出时按内容降级（样式无法用 md 表达）；存量 Markdown 文档给原文 */
function exportReqDocMarkdownFile(title, html){
  return htmlToMarkdown(html).then(function(md){
    var name = (title || "文档").replace(/[\\/:*?"<>|]/g, "_") + ".md";
    downloadBlob(name, new Blob([md], { type: "text/markdown;charset=utf-8" }));
    toast("已导出 " + name + exportAttachHint(), "fs");
  });
}
function exportReqDocMarkdownFromReader(docId){
  var doc = reqDocById(docId);
  if(!doc){ toast("文档信息未加载", "bad"); return; }
  var seq = ++readerExportSeq;
  reqDocFullById(docId).then(function(full){
    if(seq !== readerExportSeq) return;
    if(full.format === "sheet"){ toast("表格请用「导出 Excel」", "warn"); return; }
    if(full.format === "markdown"){
      var name = (full.title || "文档").replace(/[\\/:*?"<>|]/g, "_") + ".md";
      downloadBlob(name, new Blob([full.content || ""], { type: "text/markdown;charset=utf-8" }));
      toast("已导出 " + name, "fs");
      return;
    }
    return reqDocFullToHtml(full).then(function(html){
      return exportReqDocMarkdownFile(full.title || "文档", html);
    });
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
/* Word 导出：Markdown 先用 marked 转 HTML，再交服务端用 POI 生成真实 .docx（含内嵌图片） */
function downloadBlob(filename, blob){
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 0);
}
function reqDocExportWordHTML(){
  if(isMarkdownDoc()){
    var src = $("reqDocMdCanvas") ? $("reqDocMdCanvas").value : "";
    return docVditorDep().then(function(v){ return v.markdownToExportHtml(src); }).then(function(html){
      if(html) return html;
      return loadMarkdownLib().then(function(){
        try{ return window.marked.parse(src, { gfm: true, breaks: false }); }
        catch(e){ return esc(src).replace(/\n/g, "<br>"); }
      });
    });
  }
  if(isUniverDoc()){
    return Promise.resolve(reqUniverView ? reqDocHtmlStripImg(snapshotToHtml(reqUniverView.getSnapshot())) : "");
  }
  if(isSheetDoc()){
    return Promise.resolve(reqSheetView ? sheetSnapshotToHtml(reqSheetView.getSnapshot()) : "");
  }
  return Promise.resolve(reqEditor ? reqDocHtmlStripImg(reqEditor.getContents(true)) : "");
}
/* 导出 Word 前把 webp 正文图转成 PNG data URL：JDK 的 ImageIO 不认 webp，
   原样写进 docx 会被标成 PNG 却打不开，尺寸也要退化成默认值。
   先用 HEAD 只看类型，只有 webp 才取图；长边收到 1600 内（Word 展示上限 600 宽），
   PNG 超过正文单图 3M 上限时先缩图，仍超再白底 JPEG 兜底；其它格式交给服务端内联。 */
function reqDocDocxSafeImages(html){
  var raw = String(html || "");
  if(!/<img\b/i.test(raw) || !/(data:image\/webp|\/api\/attachments\/)/i.test(raw)) return Promise.resolve(raw);
  var doc = new DOMParser().parseFromString("<body>" + raw + "</body>", "text/html");
  var box = doc.body;
  var MAX_SIDE = 1600;
  var MAX_CHARS = 2400000;
  var jobs = [];
  Array.prototype.forEach.call(box.querySelectorAll("img"), function(img){
    var src = img.getAttribute("src") || "";
    if(!src) return;
    var dataWebp = /^data:image\/webp(;|,)/i.test(src);
    if(/^data:image\//i.test(src) && !dataWebp) return;
    if(!dataWebp && !/\/api\/attachments\//.test(src)) return; /* 站外图片不代抓，服务端按 alt 占位 */
    var pick = dataWebp ? Promise.resolve(src) : fetch(API.url(src), {
      method: "HEAD", credentials: "same-origin"
    }).then(function(res){
      if(!res.ok) return null;
      var type = (res.headers.get("content-type") || "").toLowerCase();
      if(type.indexOf("image/webp") === -1) return null; /* 不是 webp：服务端会内联，不必再过一手 */
      return fetch(API.url(src), { credentials: "same-origin" }).then(function(r2){
        if(!r2.ok) throw new Error("取图失败");
        return r2.blob().then(function(blob){ return URL.createObjectURL(blob); });
      });
    });
    jobs.push(pick.then(function(src2){
      if(!src2) return;
      return new Promise(function(resolve){
        var im = new Image();
        var done = function(){
          if(String(src2).indexOf("blob:") === 0) URL.revokeObjectURL(src2);
          resolve();
        };
        im.onload = function(){
          try{
            var nw = im.naturalWidth || 1;
            var nh = im.naturalHeight || 1;
            var scale = Math.min(1, MAX_SIDE / Math.max(nw, nh));
            var c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(nw * scale));
            c.height = Math.max(1, Math.round(nh * scale));
            c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
            var png = c.toDataURL("image/png");
            /* 照片类 webp 转无损 PNG 可能很大：先等比缩，保住透明；仍超限再白底 JPEG */
            for(var i = 0; i < 3 && png.length > MAX_CHARS && c.width > 64 && c.height > 64; i++){
              var c2 = document.createElement("canvas");
              c2.width = Math.max(1, Math.round(c.width * 0.75));
              c2.height = Math.max(1, Math.round(c.height * 0.75));
              c2.getContext("2d").drawImage(c, 0, 0, c2.width, c2.height);
              c = c2;
              png = c.toDataURL("image/png");
            }
            if(png.length > MAX_CHARS){
              var c3 = document.createElement("canvas");
              c3.width = c.width;
              c3.height = c.height;
              var g = c3.getContext("2d");
              g.fillStyle = "#ffffff";
              g.fillRect(0, 0, c3.width, c3.height);
              g.drawImage(c, 0, 0);
              png = c3.toDataURL("image/jpeg", 0.9);
            }
            if(png.length <= MAX_CHARS) img.setAttribute("src", png);
          }catch(e){ /* 转不动就保留原图，导出继续 */ }
          done();
        };
        im.onerror = done;
        im.src = src2;
      });
    }).catch(function(){ /* 单图失败不阻断整篇导出 */ }));
  });
  return Promise.all(jobs).then(function(){ return box.innerHTML; });
}
function reqDocExportName(title, ext){
  var base = String(title || "文档").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim() || "文档";
  if(base.length > 80) base = base.slice(0, 80);
  return base + "." + ext;
}
/* 服务端导出：Word / PDF 共用同一条 POST 通道，返回文件名与字节，供单篇下载或批量装 ZIP */
function reqDocExportBinary(kind, title, html){
  var ext = kind === "pdf" ? "pdf" : "docx";
  var url = API.url("/api/req-docs/export-" + ext +
    (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
  return reqDocDocxSafeImages(html).then(function(safeHtml){
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": csrfCookie() },
      body: JSON.stringify({ title: title || "文档", html: safeHtml || "" })
    });
  }).then(function(res){
    if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
    if(!res.ok){
      return res.json().catch(function(){ return null; }).then(function(json){
        throw new Error((json && json.message) || "导出失败");
      });
    }
    return res.blob();
  }).then(function(blob){
    return blob.arrayBuffer().then(function(buf){
      return { name: reqDocExportName(title, ext), bytes: new Uint8Array(buf), type: blob.type || "" };
    });
  });
}
function reqDocSaveBinary(file, mime){
  downloadBlob(file.name, new Blob([file.bytes], { type: mime || file.type || "application/octet-stream" }));
}
function exportReqDocWordFrom(title, html){
  toast("正在生成 Word 文档…", "info");
  return reqDocExportBinary("docx", title, html).then(function(file){
    reqDocSaveBinary(file, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    toast("已导出 " + file.name + exportAttachHint(), "fs");
  });
}
function exportReqDocPdfFrom(title, html){
  toast("正在生成 PDF…", "info");
  return reqDocExportBinary("pdf", title, html).then(function(file){
    reqDocSaveBinary(file, "application/pdf");
    toast("已导出 " + file.name + exportAttachHint(), "fs");
  });
}
function exportReqDocWord(){
  reqDocExportWordHTML().then(function(html){
    return exportReqDocWordFrom(editingMeta.title || "文档", html);
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
function exportReqDocPdf(){
  reqDocExportWordHTML().then(function(html){
    return exportReqDocPdfFrom(editingMeta.title || "文档", html);
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
/* 已保存文档转 HTML：Markdown 走 marked，Univer / 表格转静态 HTML，其余富文本原样 */
function reqDocFullToHtml(full){
  if(full.format === "markdown"){
    return docVditorDep().then(function(v){ return v.markdownToExportHtml(full.content || ""); }).then(function(html){
      if(html) return html;
      return loadMarkdownLib().then(function(){
        try{ return window.marked.parse(full.content || "", { gfm: true, breaks: false }); }
        catch(e){ return esc(full.content || "").replace(/\n/g, "<br>"); }
      });
    });
  }
  if(full.format === "univer"){
    return Promise.all([loadDocUniverIO(), docEditorDep().then(function(ed){ return ed.ensureVendor(); })]).then(function(){
      var snap = parseSnapshot(full.content);
      return snap ? snapshotToHtml(snap) : "";
    });
  }
  if(full.format === "sheet"){
    var sheetSnap = parseSheetSnapshot(full.sheetContent);
    return Promise.resolve(sheetSnap ? sheetSnapshotToHtml(sheetSnap) : "");
  }
  return Promise.resolve(full.content || "");
}
function reqDocFullById(id){
  return API.get("/api/req-docs/" + encodeURIComponent(id));
}
function exportReqDocWordFromReader(docId){
  var doc = reqDocById(docId);
  if(!doc){ toast("文档信息未加载", "bad"); return; }
  reqDocFullById(docId).then(function(full){
    return reqDocFullToHtml(full).then(function(html){
      return exportReqDocWordFrom(full.title || "文档", html);
    });
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
function exportReqDocPdfFromReader(docId){
  var doc = reqDocById(docId);
  if(!doc){ toast("文档信息未加载", "bad"); return; }
  reqDocFullById(docId).then(function(full){
    return reqDocFullToHtml(full).then(function(html){
      return exportReqDocPdfFrom(full.title || "文档", html);
    });
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
/* ---------- 批量导出：勾选可见文档，逐篇生成 Word / PDF 后打包 ZIP ---------- */
var reqDocBatchSel = {};
var reqDocBatchBusy = false;
function openReqDocBatchDialog(){
  if(!reqDocsLoaded){ toast("文档还在加载，请稍候", "warn"); return; }
  var rows = reqDocVisibleRows();
  if(!rows.length){ toast("当前没有可导出的文档", "warn"); return; }
  reqDocBatchSel = {};
  if($("reqDocBatchAll")) $("reqDocBatchAll").checked = false;
  if($("reqDocBatchFormat") && !$("reqDocBatchFormat").value) $("reqDocBatchFormat").value = "docx";
  renderReqDocBatchList();
  UI.openModal($("dlgReqDocBatch"));
}
function reqDocBatchRows(){
  return reqDocVisibleRows().slice().sort(reqDocSort);
}
function renderReqDocBatchList(){
  var box = $("reqDocBatchList");
  if(!box) return;
  var rows = reqDocBatchRows();
  if(!rows.length){ box.innerHTML = '<div class="reqdoc-batch-empty">没有可导出的文档</div>'; updateReqDocBatchCount(); return; }
  box.innerHTML = rows.map(function(r){
    var meta = [docTypeName(r.docType), reqNameById(r.reqId) || "空间文档", r.publishedAt == null ? "草稿" : "已发布"];
    return '<label class="reqdoc-batch-item">' +
      '<input type="checkbox" data-batch-id="' + esc(r.id) + '"' + (reqDocBatchSel[r.id] ? " checked" : "") + ' />' +
      '<span class="rbi-main"><span class="rbi-title">' + esc(r.title || "（无标题）") + '</span>' +
      '<span class="rbi-meta">' + meta.filter(Boolean).map(esc).join(" · ") + '</span></span>' +
    '</label>';
  }).join("");
  updateReqDocBatchCount();
}
function updateReqDocBatchCount(){
  var rows = reqDocBatchRows();
  var n = rows.filter(function(r){ return reqDocBatchSel[r.id]; }).length;
  var el = $("reqDocBatchCount");
  if(el) el.textContent = "已选 " + n + " 篇";
  var all = $("reqDocBatchAll");
  if(all){ all.checked = n > 0 && n === rows.length; all.indeterminate = n > 0 && n < rows.length; }
  var ok = $("reqDocBatchOk");
  if(ok && !reqDocBatchBusy) ok.disabled = n === 0;
}
function reqDocBatchSetAll(on){
  reqDocBatchSel = {};
  if(on) reqDocBatchRows().forEach(function(r){ reqDocBatchSel[r.id] = true; });
  renderReqDocBatchList();
}
function reqDocBatchUniqueName(name, used){
  if(!used[name]){ used[name] = 1; return name; }
  var m = /^(.*?)(\.[^.]+)$/.exec(name);
  var base = m ? m[1] : name, ext = m ? m[2] : "";
  var i = 2;
  while(used[base + " (" + i + ")" + ext]) i++;
  var out = base + " (" + i + ")" + ext;
  used[out] = 1;
  return out;
}
function runReqDocBatchExport(){
  if(reqDocBatchBusy) return;
  var rows = reqDocBatchRows().filter(function(r){ return reqDocBatchSel[r.id]; });
  if(!rows.length){ toast("请先勾选要导出的文档", "warn"); return; }
  var kind = ($("reqDocBatchFormat") || {}).value === "pdf" ? "pdf" : "docx";
  reqDocBatchBusy = true;
  var okBtn = $("reqDocBatchOk");
  if(okBtn) okBtn.disabled = true;
  var files = [], used = {}, failed = [], step = 0;
  var next = function(){
    if(step >= rows.length){
      reqDocBatchBusy = false;
      if(okBtn){ okBtn.disabled = false; okBtn.textContent = "导出 ZIP"; }
      if(!files.length){
        updateReqDocBatchCount();
        toast("没有文档导出成功" + (failed.length ? "：" + failed.slice(0, 3).join("；") : ""), "bad");
        return;
      }
      var d = new Date();
      var zipName = "文档导出-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + ".zip";
      downloadBlob(zipName, buildZip(files));
      UI.closeModal($("dlgReqDocBatch"));
      toast("已导出 " + files.length + " 篇文档" + (failed.length ? "（" + failed.length + " 篇失败）" : ""),
        failed.length ? "warn" : "fs");
      return;
    }
    var r = rows[step++];
    if(okBtn) okBtn.textContent = "导出中 " + step + "/" + rows.length + "…";
    reqDocFullById(r.id).then(function(full){
      return reqDocFullToHtml(full).then(function(html){
        return reqDocExportBinary(kind, full.title || r.title || "文档", html);
      });
    }).then(function(file){
      files.push({ name: reqDocBatchUniqueName(file.name, used), data: file.bytes });
    }).catch(function(ex){
      failed.push((r.title || r.id) + "：" + (ex.message || "失败"));
    }).then(next);
  };
  next();
}
/* 保存状态文案：平时只显示「已自动保存 · 时间」；草稿/已发布由标题旁徽标表达，状态行不重复 */
function refreshReqDocSavedText(){
  if(reqDocReadOnly){ setReqDocSaveState("readonly"); return; }
  if(reqDocSaving){ setReqDocSaveState("saving"); return; }
  if(reqDocDirty){
    setReqDocSaveState(reqDocSaveState === "conflict" ? "conflict" : "typing");
    return;
  }
  reqDocLastSavedTs = reqDocLastSavedTs || Date.parse(editingMeta.updatedAt) || 0;
  if(editingDocId || reqDocLastSavedTs) setReqDocSaveState(reqDocLastSavedTs ? "saved" : "new");
  else setReqDocSaveState("idle");
}
/* 发布/收回发布：草稿仅作者与空间管理员可见，发布后按可见范围生效。
   页头只保留「已发布」徽标，发布 / 收回 / 可见范围都在「分享」面板内处理 */
function refreshReqDocPublishBtn(){
  var published = !!editingMeta.publishedAt;
  var chip = $("reqDocPubChip");
  if(chip) chip.hidden = !published;
  if(editingDocId){
    reqDocShareDocId = editingDocId;
    reqDocShareMeta = editingMeta;
    reqDocShareFromReader = false;
  }
  refreshReqDocShareBtn();
  refreshReqDocSharePanel();
}
function reqDocSetPublished(published){
  if(!editingDocId) return Promise.resolve(false);
  if(reqDocReadOnly){ toast("你对该项目只有查看权限", "warn"); return Promise.resolve(false); }
  var btns = ["reqDocPublish", "reqDocUnpublish"].map(function(id){ return $(id); }).filter(Boolean);
  btns.forEach(function(b){ b.disabled = true; });
  return API.put("/api/req-docs/" + encodeURIComponent(editingDocId) + "/publish", { published: !!published }).then(function(d){
    editingMeta.publishedAt = (d && d.publishedAt) || null;
    /* 收回发布后旧链接随之失效：面板里不再保留可复制的死链 */
    if(!published && $("reqDocShareUrl")){
      $("reqDocShareUrl").value = "";
      if($("reqDocShareCopy")){ $("reqDocShareCopy").textContent = "生成链接"; $("reqDocShareCopy").dataset.regen = ""; }
      if($("reqDocShareRevoke")) $("reqDocShareRevoke").hidden = true;
      if($("reqDocShareStatus")){ $("reqDocShareStatus").hidden = true; $("reqDocShareStatus").textContent = ""; }
    }
    refreshReqDocPublishBtn();
    refreshReqDocShareBtn();
    refreshReqDocSavedText();
    /* 搜索态下列表来自 reqDocSearchList，两处都要同步，否则徽标仍是「草稿」 */
    [reqDocList, reqDocSearchList].forEach(function(list){
      if(!list) return;
      for(var i = 0; i < list.length; i++){
        if(list[i].id === editingDocId) list[i].publishedAt = editingMeta.publishedAt;
      }
    });
    renderReqDocMode();
    var vis = docVisOf(editingMeta);
    toast(published ? (vis === "members" ? "已发布，仅指定成员可见"
      : vis === "personal" ? "已发布，仅负责人可见"
      : "已发布，项目成员现在可以查看；仍可继续编辑")
      : "已收回发布，文档转为草稿，原分享链接已失效", "fs");
    return true;
  }).catch(function(ex){ toast(ex.message || "操作失败", "bad"); return false; })
    .then(function(ok){
      btns.forEach(function(b){ b.disabled = false; });
      return ok;
    });
}
/* ---------- 文档通知成员 ---------- */

var reqDocNotifyEvent = "update";

/* 只发通知不改正文：单页内挑范围，负责人/管理员才看得到入口 */
function reqDocNotifyScopes(){
  var vis = docVisOf(editingMeta);
  var scopes = [];
  if(vis === "members"){
    scopes.push({ v: "members", name: "可见成员", desc: "只提醒当前可见名单里的成员" });
  }else if(!editingMeta.reqId){
    scopes.push({ v: "workspace", name: "空间成员", desc: "提醒本空间可查看该文档的成员" });
  }else{
    scopes.push({ v: "project", name: "项目成员", desc: "提醒项目内可查看该文档的成员" });
  }
  scopes.push({ v: "users", name: "指定成员", desc: "自己挑人，最多 50 人" });
  return scopes;
}
/* 附言上限与输入框 maxlength 同源，接近上限时提色提醒 */
function syncReqDocNotifyNoteCount(){
  var input = $("reqDocNotifyNote"), out = $("reqDocNotifyNoteCount");
  if(!input || !out) return;
  var max = input.maxLength > 0 ? input.maxLength : 100;
  var n = (input.value || "").length;
  out.textContent = n + "/" + max;
  out.classList.toggle("near", n >= max - 5);
}
function syncReqDocNotifyWho(){
  var el = document.querySelector('#reqDocNotifyScopes input[name="reqDocNotifyScope"]:checked');
  var field = $("reqDocNotifyWhoField");
  if(!field) return;
  var users = !!el && el.value === "users";
  field.hidden = !users;
  if(!users) return;
  var who = $("reqDocNotifyWho");
  docVisLoad("notify", editingMeta.reqId || "", who).then(function(){
    if(!who || field.hidden || docVisOf(editingMeta) !== "members") return;
    /* 指定成员可见的文档：名单外的人点开也看不到，候选只留可见名单，免得选了也不发 */
    var allow = {};
    (editingMeta.memberIds || []).forEach(function(uid){ allow[uid] = true; });
    var s = docVisPickerState("notify");
    var kept = s.options.filter(function(o){ return allow[o.id]; });
    if(kept.length === s.options.length) return;
    s.options = kept;
    docVisPaint("notify", who);
  });
}
function openReqDocNotify(opts){
  if(!editingDocId) return;
  if(!editingMeta.publishedAt){ toast("先发布文档，再通知成员", "warn"); return; }
  if(docVisOf(editingMeta) === "personal"){ toast("仅负责人可见的文档不需要通知其他成员", "warn"); return; }
  var dlg = $("dlgReqDocShare");
  if(!dlg) return;
  ensureDocVisStyles();
  reqDocNotifyEvent = (opts && opts.event) === "publish" ? "publish" : "update";
  var box = $("reqDocNotifyScopes");
  if(box) box.innerHTML = reqDocNotifyScopes().map(function(s, i){
    return '<label class="cs-vis-item"><input type="radio" name="reqDocNotifyScope" value="' + s.v + '"'
      + (i === 0 ? " checked" : "") + ' /><span><b>' + s.name + '</b><small>' + s.desc + '</small></span></label>';
  }).join("");
  var msg = $("reqDocNotifyMsg");
  if(msg) msg.textContent = (reqDocNotifyEvent === "publish" ? "文档已发布，" : "文档已更新，")
    + "选择要提醒的成员。通知只发站内消息；对方开启邮件后才会收到邮件。";
  var s = docVisPickerState("notify");
  s.sel = {};
  s.query = "";
  s.options = [];
  s.error = "";
  s.loading = false;
  s.reqId = null;
  s.seq++;
  var who = $("reqDocNotifyWho");
  if(who){
    who.innerHTML = docVisPickerHTML();
    bindDocVisPicker(who, "notify");
  }
  var whoField = $("reqDocNotifyWhoField");
  if(whoField) whoField.hidden = true;
  if($("reqDocNotifyNote")) $("reqDocNotifyNote").value = "";
  syncReqDocNotifyNoteCount();
  reqDocShareDocId = editingDocId;
  reqDocShareMeta = editingMeta;
  reqDocShareFromReader = false;
  reqDocNotifyReady = true;
  reqDocShareTab = "notify";
  refreshReqDocSharePanel();
  setReqDocShareTab("notify");
  UI.openModal(dlg, "#reqDocNotifySend");
}
function sendReqDocNotify(){
  var el = document.querySelector('#reqDocNotifyScopes input[name="reqDocNotifyScope"]:checked');
  var did = reqDocShareDocId || editingDocId;
  if(!el || !did) return;
  if(!reqDocNotifyReady){ toast("请先打开「通知」页签", "warn"); return; }
  var scope = el.value;
  var userIds = scope === "users" ? Object.keys(docVisPickerState("notify").sel) : null;
  if(scope === "users" && (!userIds || !userIds.length)){ toast("请选择要通知的成员", "warn"); return; }
  var btn = $("reqDocNotifySend");
  if(btn && btn.disabled) return;
  if(btn) btn.disabled = true;
  API.post("/api/req-docs/" + encodeURIComponent(did) + "/notify", {
    scope: scope,
    userIds: userIds,
    event: reqDocNotifyEvent,
    note: ($("reqDocNotifyNote") && $("reqDocNotifyNote").value || "").trim()
  }).then(function(res){
    reqDocNotifyReady = false;
    var panel = $("dlgReqDocShare");
    if(panel && panel.classList.contains("open")) UI.closeModal(panel);
    var sent = res && typeof res.sent === "number" ? res.sent : 0;
    var skipped = res && res.skipped ? res.skipped : 0;
    if(sent){
      toast("已通知 " + sent + " 人" + (skipped ? "，" + skipped + " 人刚刚已收到过" : ""), "fs");
    }else if(skipped){
      toast("这些成员刚刚已收到过该文档的通知，本次不重复发送", "warn");
    }else{
      toast("没有可通知的成员（可能都被个人通知设置关闭了）", "warn");
    }
  }).catch(function(ex){ toast(ex.message || "通知发送失败", "bad"); })
    .then(function(){ if(btn) btn.disabled = false; });
}

function reqDocShareUrl(token){
  if(location.protocol === "file:") return "share.html?token=" + token + "&kind=doc";
  return location.origin + API.appBase + "/share.html?token=" + encodeURIComponent(token) + "&kind=doc";
}
function reqDocFillShare(token){
  var input = $("reqDocShareUrl");
  if(!input) return;
  input.value = reqDocShareUrl(token);
  var btn = $("reqDocShareCopy");
  btn.textContent = "复制链接";
  btn.dataset.regen = "";
  $("reqDocShareRevoke").hidden = false;
}
function reqDocShareOpts(){
  var sel = $("reqDocShareDays");
  var days = sel ? parseInt(sel.value, 10) : APP_LIMITS.shareDays;
  var copyEl = $("reqDocShareAllowCopy");
  var pwdEl = $("reqDocSharePassword");
  var wmEl = $("reqDocShareWatermark");
  var mvEl = $("reqDocShareMaxVisits");
  var maxVisits = mvEl && mvEl.value ? parseInt(mvEl.value, 10) : null;
  return {
    days: days > 0 ? days : APP_LIMITS.shareDays,
    allowCopy: !copyEl || copyEl.checked,
    password: pwdEl && pwdEl.value.trim() ? pwdEl.value.trim() : null,
    watermark: wmEl && wmEl.value.trim() ? wmEl.value.trim() : null,
    maxVisits: maxVisits && maxVisits > 0 ? maxVisits : null
  };
}
/* 已有链接时改期限/复制权限不立刻生效，下一次点击改为「重新生成」 */
function reqDocShareTouched(){
  var input = $("reqDocShareUrl");
  var btn = $("reqDocShareCopy");
  if(!input || !btn || !input.value) return;
  btn.textContent = "重新生成链接";
  btn.dataset.regen = "1";
}
/* ---------- 分享面板：发布 / 链接 / 通知三个页签共用同一份文档上下文 ---------- */
var reqDocShareTab = "publish";
function reqDocShareTarget(){
  var did = reqDocShareDocId || editingDocId;
  var meta = reqDocShareMeta || (did && did === editingDocId ? editingMeta : null);
  if(!meta && did) meta = reqDocById(did);
  return { id: did || null, meta: meta || null };
}
/* 页签切换：目标页签被隐藏时退到第一个可见页签，避免出现空白面板 */
function setReqDocShareTab(name){
  var tabs = $("reqDocShareTabs");
  if(!tabs) return;
  var btns = tabs.querySelectorAll("[data-rds-tab]");
  var use = name, ok = false;
  for(var i = 0; i < btns.length; i++){
    if(btns[i].getAttribute("data-rds-tab") === use && !btns[i].hidden){ ok = true; break; }
  }
  if(!ok){
    for(var j = 0; j < btns.length; j++){
      if(!btns[j].hidden){ use = btns[j].getAttribute("data-rds-tab"); ok = true; break; }
    }
  }
  if(!ok) return;
  reqDocShareTab = use;
  for(var k = 0; k < btns.length; k++){
    var on = btns[k].getAttribute("data-rds-tab") === use;
    btns[k].setAttribute("aria-selected", on ? "true" : "false");
    btns[k].classList.toggle("on", on);
  }
  var panes = document.querySelectorAll("#dlgReqDocShare [data-rds-pane]");
  for(var p = 0; p < panes.length; p++){
    panes[p].hidden = panes[p].getAttribute("data-rds-pane") !== use;
  }
  var hint = $("reqDocShareHint");
  if(hint) hint.textContent = use === "publish"
    ? "发布后项目成员可见；收回发布会让已生成的链接同时失效。"
    : use === "notify"
      ? "通知只发站内消息；对方开启邮件后才会收到邮件。"
      : "外部链接只读，不含评论与历史；停止分享后旧链接立即失效。";
}
/* 面板的单一渲染入口：发布卡片、可见范围、链接可用性、页签可见性都从这里出 */
function refreshReqDocSharePanel(){
  var dlg = $("dlgReqDocShare");
  if(!dlg) return;
  var target = reqDocShareTarget();
  var meta = target.meta;
  if(!meta) return;
  var fromReader = reqDocShareFromReader;
  var published = !!meta.publishedAt;
  var vis = docVisOf(meta);
  var ro = !fromReader && (reqDocReadOnly || reqDocOwnerLocked);
  var titleEl = $("reqDocShareDocTitle");
  if(titleEl) titleEl.textContent = meta.title || "未命名文档";
  var card = dlg.querySelector(".rds-pubcard");
  if(card) card.classList.toggle("published", published);
  var ic = $("reqDocSharePubIc");
  if(ic) ic.innerHTML = icon(published ? "check" : "lock", 18);
  var pt = $("reqDocSharePubTitle");
  if(pt) pt.textContent = published ? "已发布" : "草稿";
  var mc = (meta.memberIds && meta.memberIds.length) || meta.memberCount || 0;
  var pd = $("reqDocSharePubDesc");
  if(pd) pd.textContent = !published
    ? "仅你与空间管理员可见，发布后其他人才能打开"
    : vis === "members" ? "仅可见名单中的成员可查看（" + mc + " 人）"
    : vis === "personal" ? "仅你与空间管理员可查看"
    : "项目成员可查看，按可见范围生效";
  var pub = $("reqDocPublish");
  if(pub) pub.hidden = published || ro;
  var un = $("reqDocUnpublish");
  if(un) un.hidden = !published || ro;
  var visEl = $("reqDocShareVis");
  if(visEl) visEl.textContent = published ? docVisName(vis) : "发布后按「" + docVisName(vis) + "」生效";
  var visBtn = $("reqDocShareVisBtn");
  if(visBtn) visBtn.hidden = !published || ro;
  var visTip = $("reqDocShareVisTip");
  if(visTip){
    visTip.textContent = !published
      ? "草稿不按可见范围控制；发布后按「团队共享 / 指定成员 / 仅自己」生效。"
      : vis === "team"
        ? "团队共享：项目成员可查看，也可以生成公开只读链接。"
        : vis === "members"
          ? "指定成员：仅勾选成员可见，不生成公开链接；需要对外分享时先改回团队共享。"
          : "仅自己：仅负责人与空间管理员可见，不生成公开链接。";
  }
  /* 链接页签：未发布或非团队共享时只给说明与跳转，表单不假装可用 */
  var linkable = published && vis === "team";
  var locked = $("reqDocShareLinkLocked");
  if(locked){
    locked.hidden = linkable;
    if(!linkable){
      locked.innerHTML = (!published
        ? "文档尚未发布，发布后才能生成只读链接。"
        : "当前可见范围为「" + docVisName(vis) + "」，公开链接会绕过名单；改回团队共享后才能生成。")
        + (fromReader ? "" : '<button class="link-btn" type="button" data-rds-goto="publish">去发布 / 调整</button>');
    }
  }
  var form = $("reqDocShareLinkForm");
  if(form) form.hidden = !linkable;
  /* 阅读页只保留链接；通知只在已发布、非「仅自己」且未锁定时出现 */
  var tp = dlg.querySelector('[data-rds-tab="publish"]');
  if(tp) tp.hidden = fromReader;
  var tn = dlg.querySelector('[data-rds-tab="notify"]');
  if(tn) tn.hidden = fromReader || !published || ro || vis === "personal";
  setReqDocShareTab(reqDocShareTab);
}
function openReqDocShare(docId, meta){
  var did = docId || editingDocId;
  if(!did) return;
  /* 阅读页权限气泡传入列表项：只能管链接，不显示发布 / 通知 */
  var fromReader = !!docId;
  var dm = meta || (fromReader
    ? (rrdDocDetail && rrdDocDetail.id === did ? rrdDocDetail : reqDocById(did))
    : editingMeta);
  if(!dm) return;
  if(fromReader){
    if(!canEditReq(dm.reqId)){ toast("你对该项目只有查看权限", "warn"); return; }
  }else if(reqDocReadOnly){
    toast("你对该项目只有查看权限", "warn"); return;
  }
  var dlg = $("dlgReqDocShare");
  if(!dlg){ toast("分享面板未加载", "bad"); return; }
  reqDocShareDocId = did;
  reqDocShareMeta = dm;
  reqDocShareFromReader = fromReader;
  reqDocNotifyReady = false;
  var daysSel = $("reqDocShareDays");
  if(daysSel) selectShareDays(daysSel);
  var copyEl = $("reqDocShareAllowCopy");
  if(copyEl) copyEl.checked = true;
  var pwdEl = $("reqDocSharePassword");
  if(pwdEl) pwdEl.value = "";
  var wmEl = $("reqDocShareWatermark");
  if(wmEl) wmEl.value = "";
  var mvEl = $("reqDocShareMaxVisits");
  if(mvEl) mvEl.value = "";
  var stEl = $("reqDocShareStatus");
  if(stEl){ stEl.hidden = true; stEl.textContent = ""; }
  $("reqDocShareUrl").value = "";
  $("reqDocShareCopy").textContent = "生成链接";
  $("reqDocShareCopy").dataset.regen = "";
  $("reqDocShareRevoke").hidden = true;
  reqDocShareTab = fromReader ? "link" : (dm.publishedAt && docVisOf(dm) === "team" ? "link" : "publish");
  refreshReqDocSharePanel();
  UI.openModal(dlg);
  if(!dm.publishedAt || docVisOf(dm) !== "team") return;
  API.get("/api/req-docs/" + encodeURIComponent(did) + "/share").then(function(s){
    if(!s || !s.token) return;
    reqDocFillShare(s.token);
    /* 已有链接回填它当前的复制权限与剩余天数，避免误以为改了选项就已生效 */
    if(copyEl) copyEl.checked = s.allowCopy !== false;
    if(wmEl) wmEl.value = s.watermarkText || "";
    if(mvEl) mvEl.value = s.maxVisits || "";
    if(stEl){
      var bits = [];
      if(s.passwordSet) bits.push("当前链接需要访问密码（重新生成时留空即取消）");
      if(s.maxVisits) bits.push("已访问 " + (s.visitCount || 0) + " / " + s.maxVisits + " 次");
      else if(s.visitCount) bits.push("已访问 " + s.visitCount + " 次");
      stEl.textContent = bits.join(" · ");
      stEl.hidden = bits.length === 0;
    }
    if(s.expiresAt && daysSel){
      var left = Math.ceil((new Date(String(s.expiresAt).replace(" ", "T")).getTime() - Date.now()) / 86400000);
      if(left > 0) daysSel.value = left <= 7 ? "7" : left <= 30 ? "30" : "90";
    }
  }).catch(function(){ /* 没有分享或没权限时保持“生成链接” */ });
}
function reqDocGenShare(){
  var did = reqDocShareDocId || editingDocId;
  if(!did){ toast("没有可分享的文档", "warn"); return Promise.resolve(null); }
  var opts = reqDocShareOpts();
  var input = $("reqDocShareUrl");
  var replacing = !!(input && input.value);
  var go = replacing
    ? UI.showConfirm({
        title: "重新生成链接",
        msg: "旧链接会立即失效，已经拿到旧链接的人无法再打开。",
        okText: "重新生成"
      })
    : Promise.resolve(true);
  return go.then(function(ok){
    if(!ok) return;
    return API.post("/api/req-docs/" + encodeURIComponent(did) + "/share", opts).then(function(s){
      reqDocFillShare(s.token);
      var pwdEl = $("reqDocSharePassword");
      if(pwdEl) pwdEl.value = "";
      var stEl = $("reqDocShareStatus");
      if(stEl){
        var bits = [];
        if(s && s.passwordSet) bits.push("当前链接需要访问密码");
        if(s && s.maxVisits) bits.push("已访问 " + (s.visitCount || 0) + " / " + s.maxVisits + " 次");
        stEl.textContent = bits.join(" · ");
        stEl.hidden = bits.length === 0;
      }
      toast("分享链接已生成（" + opts.days + " 天有效，"
        + (opts.allowCopy ? "可复制打印" : "仅可阅读")
        + (opts.password ? "，需密码" : "")
        + (opts.watermark ? "，带水印" : "")
        + (opts.maxVisits ? "，限 " + opts.maxVisits + " 次访问" : "") + "）", "fs");
    }).catch(function(ex){ toast("生成失败：" + (ex.message || "网络异常"), "bad"); });
  });
}
function reqDocCopyShare(){
  var input = $("reqDocShareUrl");
  if(!input) return;
  if(!input.value || $("reqDocShareCopy").dataset.regen === "1"){ reqDocGenShare(); return; }
  try{
    input.focus();
    input.select();
    input.setSelectionRange(0, input.value.length);
  }catch(e){ /* noop */ }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(input.value).then(function(){ toast("链接已复制", "fs"); },
      function(){ toast("复制失败，请手动选中复制", "bad"); });
    return;
  }
  var ok = false;
  try{ ok = document.execCommand("copy"); }catch(e2){ ok = false; }
  toast(ok ? "链接已复制" : "复制失败，请手动选中复制", ok ? "fs" : "bad");
}
function reqDocRevokeShare(){
  var did = reqDocShareDocId || editingDocId;
  if(!did){ toast("没有可停止的分享", "warn"); return; }
  UI.showConfirm({ title: "停止分享", msg: "停止后旧链接立即失效，查看者无法再打开。", okText: "停止分享" }).then(function(ok){
    if(!ok) return;
    API.del("/api/req-docs/" + encodeURIComponent(did) + "/share").then(function(){
      $("reqDocShareUrl").value = "";
      $("reqDocShareCopy").textContent = "生成链接";
      $("reqDocShareCopy").dataset.regen = "";
      $("reqDocShareRevoke").hidden = true;
      toast("已停止分享", "fs");
    }).catch(function(ex){ toast("操作失败：" + (ex.message || "网络异常"), "bad"); });
  });
}
/* ---------------- 文档回收站 ---------------- */
var reqDocTrashOffset = 0, reqDocTrashBusy = false;
function reqDocTrashDaysLeft(deletedAt){
  var t = new Date(String(deletedAt || "").replace(" ", "T")).getTime();
  if(!t || isNaN(t)) return 30;
  return Math.max(0, 30 - Math.floor((Date.now() - t) / 86400000));
}
function renderReqDocTrash(items, append){
  var box = $("reqDocTrashList");
  if(!box) return;
  if(!items.length && !append){
    box.innerHTML = '<div class="reqdoc-trash-empty">回收站是空的。删除的文档会在这里保留 ' + APP_LIMITS.trashRetainDays + ' 天。</div>';
    return;
  }
  var html = items.map(function(d){
    var left = reqDocTrashDaysLeft(d.deletedAt);
    /* 回收站行不带 reqName，受限成员靠 reqDocProjectName 的文档列表回退取项目名 */
    var proj = d.reqId ? reqDocProjectName(d.reqId) : "";
    var who = [proj || "未归属项目", d.owner || ""].filter(Boolean).join(" · ");
    return '<div class="trash-item" data-dtrash-row="' + esc(d.id) + '">' +
      '<span class="ti-main">' +
        '<span class="ti-t">' + esc(d.title || "未命名文档") + '</span>' +
        '<span class="ti-m' + (left <= 3 ? " urgent" : "") + '"><span>' +
          esc(who) + ' · 删除于 ' + esc(fmtTs(d.deletedAt)) + ' · ' +
          (left <= 3
            ? '<strong class="trash-soon">剩余 ' + left + ' 天，即将自动清理</strong>'
            : '剩余 ' + left + ' 天') +
        '</span></span>' +
      '</span>' +
      '<span class="ti-acts">' +
        '<button class="btn sm" type="button" data-dtrash-restore="' + esc(d.id) + '">恢复</button>' +
        '<button class="btn sm danger" type="button" data-dtrash-purge="' + esc(d.id) + '">彻底删除</button>' +
      '</span></div>';
  }).join("");
  if(append) box.insertAdjacentHTML("beforeend", html);
  else box.innerHTML = html;
}
function loadReqDocTrash(reset){
  if(reqDocTrashBusy) return;
  reqDocTrashBusy = true;
  if(reset) reqDocTrashOffset = 0;
  var box = $("reqDocTrashList");
  if(reset && box) box.innerHTML = '<div class="reqdoc-trash-empty">加载中…</div>';
  var more = $("reqDocTrashMore");
  if(more) more.disabled = true;
  API.get("/api/req-docs/trash", { offset: reqDocTrashOffset, limit: 50 }).then(function(page){
    var items = (page && page.items) || [];
    renderReqDocTrash(items, !reset);
    reqDocTrashOffset += items.length;
    if(more) more.hidden = !(page && page.hasMore);
  }).catch(function(ex){
    if(box && reset) box.innerHTML = '<div class="reqdoc-trash-empty">' + esc(ex.message || "加载失败") + '</div>';
    toast(ex.message || "回收站加载失败", "bad");
  }).then(function(){
    reqDocTrashBusy = false;
    if(more) more.disabled = false;
  });
}
function openReqDocTrash(){
  var dlg = $("dlgReqDocTrash");
  if(!dlg){ toast("回收站弹窗未加载", "bad"); return; }
  UI.openModal(dlg);
  loadReqDocTrash(true);
}
function reqDocTrashAction(e){
  var rs = e.target.closest("[data-dtrash-restore]");
  if(rs){
    var row = rs.closest("[data-dtrash-row]");
    var title = row && row.querySelector(".ti-t") ? row.querySelector(".ti-t").textContent : "";
    rs.disabled = true;
    API.post("/api/req-docs/" + encodeURIComponent(rs.dataset.dtrashRestore) + "/trash/restore", {}).then(function(){
      toast("已恢复" + (title ? "「" + title + "」" : "") + "，回到原项目与目录", "fs");
      loadReqDocTrash(true);
      loadReqDocs(true).then(function(){ renderReqDocMode(); });
    }).catch(function(ex){
      toast(ex.message || "恢复失败", "bad");
      rs.disabled = false;
    });
    return;
  }
  var pg = e.target.closest("[data-dtrash-purge]");
  if(!pg) return;
  var row2 = pg.closest("[data-dtrash-row]");
  var title2 = row2 && row2.querySelector(".ti-t") ? row2.querySelector(".ti-t").textContent : "";
  UI.showConfirm({
    title: "彻底删除",
    msg: "彻底删除后不可恢复：评论、历史与附件会一并清理，工作项上的关联也会解除。确定删除「" + esc(title2 || "") + "」？",
    okText: "彻底删除"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/req-docs/" + encodeURIComponent(pg.dataset.dtrashPurge) + "/trash").then(function(){
      toast("已彻底删除", "fs");
      loadReqDocTrash(true);
    }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
  });
}
/* 已在文档视图时直接执行，避免 showView 重进页面重新消费地址栏深链，
   把刚点开的文档又顶回地址栏里的旧文档（全局搜索章节直达 / 通知评论深链同受此保护） */
function openInRequirementsView(act){
  if(activeView === "requirements"){ act(); return Promise.resolve(true); }
  return showView("requirements").then(act);
}
/* 统一的「打开文档」入口：列表 / 看板 / 动态 / 深链 / 全局跳转都落到阅读页，
   与阅读页共用同一个底层编辑面（Markdown 在新阅读里就是唯一可编辑面；
   表格在阅读页点「编辑表格」、其余格式在正文就地编辑），不再各走一套编辑页。 */
function openReqDoc(id){
  if(!id) return Promise.resolve(false);
  if(isReqDocEditing() && editingDocId !== id){
    toast("当前文档还有未保存的修改，请先保存或放弃后再打开其它文档", "warn");
    return Promise.resolve(false);
  }
  var editOpen = !!($("reqDocEditPage") && !$("reqDocEditPage").hidden);
  /* 点的就是整页编辑器里正开着的这篇（未改动）：按最新内容重载，不来回切页 */
  if(editOpen && editingDocId === id){ openReqDocEditor(id); return Promise.resolve(true); }
  return openInRequirementsView(function(){
    if(activeView !== "requirements") return;
    /* 旧编辑页停在这篇（已保存）时先收起再进阅读，避免上下两套编辑器同时存在 */
    if(editOpen && $("reqDocEditPage") && !$("reqDocEditPage").hidden) finishCloseReqDoc();
    state.reqDocId = id;
    rrdPendingHead = -1;
    rrdSkipRestore = false;
    rrdOpenDocSurface(id);
  });
}
function openReqDocAndJump(id){ return openReqDoc(id); }
/* 通知深链：打开文档阅读模式，展开评论侧栏并（可选）高亮被通知的那条评论 */
function openReqDocComments(docId, commentId){
  if(isReqDocEditing() && editingDocId !== docId){
    toast("当前文档还有未保存的修改，请先保存或放弃后再打开其它文档", "warn");
    return Promise.resolve(false);
  }
  return openInRequirementsView(function(){
    if(activeView !== "requirements") return;
    state.reqDocId = docId;
    rrdPendingOpenComments = true;
    rrdFlashCommentId = commentId || null;
    /* 目标评论可能是已解决的：先把筛选放到「全部」并展开已解决组，否则高亮会落空 */
    rrdCommentFilter = "all";
    if(commentId) rrdResolvedOpen = true;
    rrdOpenDocSurface(docId);
  });
}
/* 章节直达（全局搜索的「文档 > 章节」命中）：阅读模式打开并滚动到第 headIndex 个标题 */
function openReqDocSection(id, headIndex){
  if(isReqDocEditing() && editingDocId !== id){
    toast("当前文档还有未保存的修改，请先保存或放弃后再打开其它文档", "warn");
    return Promise.resolve(false);
  }
  return openInRequirementsView(function(){
    if(activeView !== "requirements") return;
    rrdPendingHead = typeof headIndex === "number" && headIndex >= 0 ? headIndex : -1;
    rrdSkipRestore = false;
    rrdOpenDocSurface(id);
  });
}
/* 从工作项抽屉里看文档：同页跳转会连带收起抽屉、丢掉正在看的工作项，改在新标签页打开 */
function openReqDocInNewTab(id){
  if(!id) return;
  var url = window.location.origin + window.location.pathname
    + "#/requirements?doc=" + encodeURIComponent(id);
  var win = window.open(url, "_blank");
  /* 弹窗被浏览器拦下时退回同页跳转，至少不丢这次点击 */
  if(!win) openReqDocAndJump(id);
}
/* 深链 #/requirements?doc=<id>：新标签页落到文档正文，而不是文档列表 */
function docDeepLinkId(){
  var h = String(window.location.hash || "");
  var q = h.indexOf("?");
  if(q < 0) return "";
  var parts = h.substring(q + 1).split("&");
  for(var i = 0; i < parts.length; i++){
    var kv = parts[i].split("=");
    if(decodeURIComponent(kv[0]) === "doc") return decodeURIComponent(kv[1] || "");
  }
  return "";
}
/* 地址栏跟随阅读文档：切换/打开只替换当前历史项，后退仍回到进入文档前的页面 */
function syncReqDocReaderHash(){
  if(activeView !== "requirements" || !reqDocReadMode() || !splitDocId) return;
  var h = "#/requirements?doc=" + encodeURIComponent(splitDocId) + "&view=read";
  /* 深链附带的位置（h 标题序号 / q 选区文字）只属于链接里那一篇：同一篇保留下来，
     刷新、复制链接、后退都能复现；切到别的文档就丢掉，免得把旧位置套到新正文上 */
  if(docDeepLinkId() === splitDocId){
    ["h", "q"].forEach(function(k){
      var v = rrdHashParam(k);
      if(v) h += "&" + k + "=" + encodeURIComponent(v);
    });
  }
  if(window.location.hash === h) return;
  try{ history.replaceState(null, "", h); }catch(e){ /* 地址栏受限时页面仍可用 */ }
}
/* 关闭阅读器/切到其它展示方式：移除地址栏里的 doc，刷新不再强行打开上一篇 */
function clearReqDocReaderHash(){
  var h = String(window.location.hash || "");
  if(h.indexOf("#/requirements") !== 0) return;
  if(!docDeepLinkId()) return;
  try{ history.replaceState(null, "", "#/requirements"); }catch(e){ /* 忽略 */ }
}
/* 深链里的文档不在列表（已删除 / 换空间 / 无权查看）：给明确错误态与出口 */
function showRrdMissingDoc(){
  splitDocId = null;
  rrdDocDetail = null;
  rrdPendingHead = -1;
  disposeReqSheetReader();
  unmountRrdChrome();
  document.body.classList.remove("doc-cmt-open");
  document.body.classList.remove("doc-reader-open");
  var box = $("reqDocReader");
  if(box){
    box.innerHTML = '<div class="rrd-empty">'
      + '<div class="rrd-empty-title">文档不存在或无权查看</div>'
      + '<div class="rrd-empty-text">链接里的文档可能已被删除、移出了当前空间，或你的账号没有查看权限。</div>'
      + '<button class="btn sm" type="button" data-rrd-back-list style="margin-top:12px">返回文档列表</button>'
      + '</div>';
  }
  renderReqDocSplit();
  syncRrdDocTitle();
}
/* 同页改 hash / 后退前进：让阅读器对齐 ?doc= */
function refreshReqDocFromHash(){
  if(activeView !== "requirements") return;
  var id = docDeepLinkId();
  if(!id) return;
  /* 就地编辑 / 单一可编辑面开着时换成另一篇：交给切换流程补发保存再走，
     不能直接吞掉，否则 URL 变了正文和自动保存目标仍停在上一篇 */
  if(rrdInline){
    if(rrdInline.id !== id) loadReqDocSplitDoc(id);
    return;
  }
  if(splitDocId === id && reqDocReadMode()) return;
  var open = function(){
    if(activeView !== "requirements" || rrdInline) return;
    if(reqDocById(id)) rrdOpenDocSurface(id);
    else openReqDocAfterListMiss(id);
  };
  if(reqDocsLoaded && reqDocById(id)){ open(); return; }
  /* 列表里没有：先强制刷新一次，避免把刚新建 / 刚授权的文档当成不存在 */
  loadReqDocs(true).then(open, open);
}
/* 深链打开时列表可能仍在加载，或被并发的强制刷新按 seq 丢弃（旧列表查不到新文档）：
   先按 id 取详情确认，能取到就正常打开，只有详情也不存在/无权时才给错误态。
   否则用户会在刷新链接后偶发看到「文档不存在」，而左侧列表里明明有这篇。 */
function openReqDocAfterListMiss(id){
  if(!id || activeView !== "requirements" || rrdInline) return;
  /* 详情也取不到时要在可见处给错误态：先按覆盖态亮出阅读面（阅读页签下本就可见） */
  rrdEnterOverlay();
  API.get("/api/req-docs/" + encodeURIComponent(id)).then(function(){
    /* 等详情期间用户可能已切到别的文档/视图，别把旧链接的内容抢回来 */
    if(activeView !== "requirements" || rrdInline) return;
    if(docDeepLinkId() !== id) return;
    if(splitDocId === id) return;
    loadReqDocSplitDoc(id);
  }, function(){
    if(activeView !== "requirements" || rrdInline) return;
    if(docDeepLinkId() !== id) return;
    showRrdMissingDoc();
  });
}
function populateReqDocSelect(keep){
  var sel = $("iReqDoc");
  if(!sel) return;
  var reqId = $("iReq") ? $("iReq").value : "";
  var cur = (keep === undefined ? sel.value : keep) || "";
  var opts = reqDocList.slice();
  /* 已关联但不在可见列表（跨项目引用了自己看不到的文档、列表没加载完、文档已删）：
     留一个占位项保住原值，避免编辑保存时把关联悄悄清掉 */
  var orphan = !!cur && !opts.some(function(d){ return d.id === cur; });
  if(orphan){
    opts.push({ id:cur, reqId:reqId, title:"当前关联文档", docType:"other" });
  }
  sel.innerHTML = '<option value="">不关联</option>' + opts.map(function(d){
    return '<option value="' + esc(d.id) + '" data-req="' + esc(d.reqId || "") + '"' +
      ' data-set="' + esc(d.reqSetId || "") + '" data-container="' + esc(d.reqContainerKind || "") + '">' +
      esc(docTypeName(d.docType)) + ' · ' + esc(d.title) + '</option>';
  }).join("");
  var selected = null;
  for(var i = 0; i < opts.length; i++) if(opts[i].id === cur) selected = opts[i];
  sel.value = selected ? cur : "";
  sel.disabled = !!rt.drawerReadOnly;
  if(reqDocsLoaded) sel.setAttribute("data-ready", "1");
  else sel.removeAttribute("data-ready");
  var trigger = $("iReqDocPicker");
  var triggerText = $("iReqDocPickerText");
  if(trigger) trigger.disabled = !!rt.drawerReadOnly;
  if(triggerText){
    triggerText.textContent = selected ? selected.title : "搜索并选择文档";
    triggerText.classList.toggle("placeholder", !selected);
  }
  if(trigger) trigger.title = selected ? (selected.title + "\n" + reqDocProjectName(selected.reqId)) : "搜索全部可见文档";
  var hint = $("iReqDocHint");
  if(hint){
    var selectedProject = selected ? (rt.reqList || []).find(function(r){ return r.id === selected.reqId; }) : null;
    hint.textContent = rt.drawerReadOnly ? "只读项目不可修改关联文档"
      : (!reqDocsLoaded && cur ? "文档列表加载失败；现在保存会保留原关联"
        : (orphan ? "当前关联文档不在可见范围或已删除；保存会保留关联"
          : (selected ? ((selectedProject && selectedProject.containerKind) || selected.reqContainerKind ? "公共区 · " : "") +
              reqDocProjectName(selected.reqId) + " · " + docTypeName(selected.docType)
            : "集内文档只建立引用，不改变工作项所属项目；集外文档会提示切换")));
  }
  syncAssocViewBtns();
  syncAssocRead();
}
(function wireRequirementView(){
  /* 新建弹窗的可见范围字段由脚本注入（不改 index.html，避免与并行改动冲突） */
  ensureNewReqDocVisUI();
  /* 页签改名/隐藏：设置页改动即时同步到文档页；当前页签被隐藏时按约束回退 */
  applyReqDocTabPrefs();
  window.addEventListener("ds:doctabs", function(){
    applyReqDocTabPrefs();
    if(activeView === "requirements" && !docTabVisible(reqDocMode)) setReqDocMode(resolveDocTab(reqDocMode));
  });
  /* 正文缩放：阅读页头与编辑页工具栏各一处控件，统一事件委托（阅读页会重绘） */
  document.addEventListener("click", function(e){
    var zb = e.target.closest("#view-requirements [data-doc-zoom], #reqDocInfoMenu [data-doc-zoom]");
    if(!zb) return;
    var act = zb.dataset.docZoom;
    if(act === "out") zoomDocBy(-DOC_ZOOM_STEP);
    else if(act === "in") zoomDocBy(DOC_ZOOM_STEP);
    else resetDocZoom();
  });
  /* 版心宽度：按钮开合、预设、自定义滑杆、恢复默认；阅读工具条每次重绘都会重建，同样用委托 */
  document.addEventListener("click", function(e){
    if(e.target.closest("#view-requirements [data-doc-width-btn]")){
      var pop = $("rrdWidthPop");
      if(pop && !pop.hidden) closeDocWidthMenu(); else openDocWidthMenu();
      return;
    }
    var set = e.target.closest("#view-requirements [data-doc-width-set]");
    if(set){ setDocWidthPref(set.getAttribute("data-doc-width-set")); return; }
    if(e.target.closest("#view-requirements [data-doc-width-reset]")){ setDocWidthPref("auto"); return; }
    var wp = $("rrdWidthPop");
    if(wp && !wp.hidden && !e.target.closest(".dw-wrap")) closeDocWidthMenu();
  });
  document.addEventListener("input", function(e){
    var wr = e.target.closest("#view-requirements [data-doc-width-range]");
    if(!wr) return;
    setDocWidthCustom(parseInt(wr.value, 10));
  });
  /* 粘贴纯文本开关（本机偏好，富文本编辑器粘贴时生效） */
  refreshReqDocPastePlainUI();
  document.addEventListener("click", function(e){
    var b = e.target.closest("#reqDocPastePlain");
    if(!b) return;
    setReqDocPastePlain(!reqDocPastePlainPref());
    toast(reqDocPastePlainPref() ? "已开启：粘贴只保留纯文本" : "已关闭粘贴纯文本", "fs");
  });
  /* Ctrl/⌘ + 滚轮：在正文上直接缩放；不算浏览器页面缩放 */
  function docWheelHandler(e){
    if(!(e.ctrlKey || e.metaKey)) return;
    var t = e.target;
    if(!t || !t.closest) return;
    if(!t.closest("#reqDocReaderBody") && !t.closest("#reqDocRichBody") && !t.closest("#reqDocMdBody")) return;
    e.preventDefault();
    zoomDocBy(e.deltaY < 0 ? DOC_ZOOM_STEP : -DOC_ZOOM_STEP);
  }
  if($("reqDocReader")) $("reqDocReader").addEventListener("wheel", docWheelHandler, { passive: false });
  if($("reqDocEditPage")) $("reqDocEditPage").addEventListener("wheel", docWheelHandler, { passive: false });
  applyDocZoom();
  applyDocWidth();

  /* 阅读正文与历史版本图片点击放大：站内附件图与内联/外链图都能开灯箱；套了链接的图不拦，交给链接本身。
     弹框只落在正文区域，不遮住目录树与工具条 */
  document.addEventListener("click", function(e){
    var img = e.target.closest("#reqDocReaderBody img, #reqDocHistoryReadBody img");
    if(!img || img.closest("a")) return;
    var scope = img.closest("#reqDocReaderBody, #reqDocHistoryReadBody");
    if(!openImageElementPreview(img, scope)) return;
    e.preventDefault();
  });

  /* 编辑正文双击图片放大预览：单击仍用于选中图片与拖拽缩放 */
  document.addEventListener("dblclick", function(e){
    var img = e.target.closest("#reqDocEditPage .sun-editor-editable img");
    if(!img || img.closest("a")) return;
    var scope = img.closest("#reqDocEditPage .sun-editor-editable");
    if(!openImageElementPreview(img, scope)) return;
    e.preventDefault();
  });

  /* 代码块复制：阅读页 / Markdown 预览 / 历史版本预览共用 */
  document.addEventListener("click", function(e){
    var btn = e.target.closest("[data-code-copy]");
    if(!btn) return;
    var wrap = btn.closest(".code-block") || btn.closest(".code-modal-panel");
    var pre = wrap ? wrap.querySelector("pre") : null;
    if(!pre) return;
    var codeText = codeBlockText(pre);
    if(!codeText){ toast("代码块为空，暂无可复制内容", "warn"); return; }
    UI.copyText(codeText, "代码已复制");
    if(btn.__resetTimer) clearTimeout(btn.__resetTimer);
    btn.classList.add("is-copied");
    var label = btn.querySelector("span");
    if(label) label.textContent = "已复制";
    btn.__resetTimer = setTimeout(function(){
      btn.classList.remove("is-copied");
      if(label) label.textContent = "复制";
      btn.__resetTimer = null;
    }, 1600);
  });

  /* 代码块折叠：默认展开，点标题行收起；打印时另行展开（打印窗口不带折叠样式） */
  document.addEventListener("click", function(e){
    var btn = e.target.closest("[data-code-collapse]");
    if(!btn) return;
    var blk = btn.closest(".code-block");
    if(!blk) return;
    var collapsed = blk.classList.toggle("is-collapsed");
    btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
  });

  /* 代码块折行开关：一次切换作用于页面内所有代码块，偏好记在本机 */
  document.addEventListener("click", function(e){
    var btn = e.target.closest("[data-code-wrap]");
    if(!btn) return;
    e.preventDefault();
    toggleCodeWrap();
  });

  /* 大纲筛选框：阅读器会整块重绘，只能挂文档级委托 */
  document.addEventListener("input", function(e){
    var inp = e.target.closest("#rrdTocSearch");
    if(!inp) return;
    rrdTocQuery = String(inp.value || "").trim();
    renderRrdToc();
  });
  /* 阅读页「更多」菜单：点外面 / Esc 收起（菜单项点击由阅读器委托先处理） */
  document.addEventListener("click", function(e){
    var menu = $("rrdMoreMenu");
    if(menu && !menu.hidden
      && !e.target.closest("[data-rrd-more]") && !menu.contains(e.target)) closeRrdMore();
    var aiMenu = $("rrdAiMenu");
    if(aiMenu && !aiMenu.hidden
      && !e.target.closest("[data-rrd-ai]") && !aiMenu.contains(e.target)) closeRrdAiMenu();
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape"){ closeRrdMore(); closeRrdAiMenu(); closeDocWidthMenu(); }
  });

  /* 阅读大纲跟随滚动：滚动发生在 .view 容器里，用捕获阶段接住任意容器滚动 */
  document.addEventListener("scroll", scheduleRrdTocActive, true);
  window.addEventListener("resize", function(){ scheduleRrdTocActive(); applyDocWideState(); refreshDocWidthAvail(); });
  /* 应用内全屏不触发 resize（原生全屏会），编辑体高度与目录滚动位置要手动补一次 */
  window.addEventListener("ds:fullscreen", function(){
    rrdInlineSyncHeight();
    applyDocWideState();
    refreshDocWidthAvail();
    scheduleRrdTocActive();
  });
  /* 关标签页/刷新时把最后的阅读位置存下来（滚动里的 600ms 防抖可能来不及触发） */
  window.addEventListener("pagehide", function(){ saveRrdPosNow(); });

  /* 分类树右键菜单：点菜单外 / Esc / 滚动 时关闭（菜单项点击由菜单自身委托处理，先于此处） */
  document.addEventListener("click", function(e){
    if(reqDocCtxEl && reqDocCtxEl.classList.contains("open") && !e.target.closest(".reqdoc-ctx")) closeReqDocCtx();
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && reqDocCtxEl && reqDocCtxEl.classList.contains("open")) closeReqDocCtx();
  });
  window.addEventListener("scroll", function(){
    if(reqDocCtxEl && reqDocCtxEl.classList.contains("open")) closeReqDocCtx();
  }, true);

  var tree = $("reqDocTree");
  if(tree){
    tree.addEventListener("click", function(e){
      var t = e.target.closest("[data-toggle-proj]");
      if(t){ toggleReqProj(t.dataset.toggleProj); return; }
      /* 分类行：折叠 / 重命名 / 点行折叠。必须先于 .rr-rename 文档判断，
         因为分类重命名按钮也带 .rr-rename 类，否则会被文档重命名分支吞掉 */
      var cToggle = e.target.closest("[data-cat-toggle]");
      if(cToggle){ e.preventDefault(); toggleReqDocCat(cToggle.dataset.catToggle); return; }
      var cRename = e.target.closest("[data-cat-rename]");
      if(cRename){ e.preventDefault(); e.stopPropagation(); beginRenameDocCat(cRename.dataset.catRename); return; }
      var cRow = e.target.closest("[data-cat]");
      if(cRow){ toggleReqDocCat(cRow.dataset.cat); return; }
      var tc = e.target.closest("[data-toggle-doc]");
      if(tc){
        e.preventDefault();
        e.stopPropagation();
        reqDocCollapsedDocs[tc.dataset.toggleDoc] = !reqDocCollapsedDocs[tc.dataset.toggleDoc];
        renderReqDocTree();
        return;
      }
      if(e.target.closest(".rr-drag")) return;
      var rn = e.target.closest(".rr-rename");
      if(rn){
        var rrow = e.target.closest("[data-reqdoc]");
        if(rrow){
          reqDocBeginRename(rrow.dataset.reqdoc, {
            titleEl: rrow.querySelector(".rr-title"),
            hideEl: rrow,
            inputClass: "rr-rename-input" + (rrow.dataset.rrDepth ? " rd-depth" + Math.min(parseInt(rrow.dataset.rrDepth, 10) || 0, 4) : "")
          });
        }
        return;
      }
      var row = e.target.closest("[data-reqdoc]");
      if(row){ openReqDoc(row.dataset.reqdoc); }
    });
    initReqDocTreeDrag();
    tree.addEventListener("contextmenu", reqDocTreeContextMenu);
  }
  /* 列表 / 看板 / 阅读 / 动态：展示方式切换 */
  var rdModeBtns = document.querySelectorAll("#reqDocListPage [data-rdmode]");
  for(var mi = 0; mi < rdModeBtns.length; mi++){
    (function(btn){
      btn.addEventListener("click", function(){
        var m = btn.dataset.rdmode;
        setReqDocMode(m);
        if(!reqDocReadMode()) clearReqDocReaderHash();
      });
    })(rdModeBtns[mi]);
  }
  /* 文档快筛：全部 / 我负责的 / 我关注的；「草稿」「有未解决」属于状态筛选，与搜索同段 */
  var rdScopeBtns = document.querySelectorAll("#reqDocListPage [data-rdscope]");
  for(var si = 0; si < rdScopeBtns.length; si++){
    (function(btn){
      btn.addEventListener("click", function(){
        var next = btn.dataset.rdscope || "all";
        if(next === reqDocScope) return;
        reqDocScope = next;
        renderReqDocMode();
      });
    })(rdScopeBtns[si]);
  }
  if($("reqDocDraftChip")) $("reqDocDraftChip").addEventListener("click", function(){
    reqDocDraftOnly = !reqDocDraftOnly;
    syncReqDocScopeUI();
    renderReqDocMode();
  });
  if($("reqDocUnresolvedChip")) $("reqDocUnresolvedChip").addEventListener("click", function(){
    reqDocUnresolvedOnly = !reqDocUnresolvedOnly;
    syncReqDocScopeUI();
    renderReqDocMode();
  });
  /* 文档视图：保存/应用搜索、项目范围与展示方式的组合 */
  var rdViewsBtn = $("rdViewsBtn");
  if(rdViewsBtn && rdViewsMenuEl){
    rdViewsBtn.addEventListener("click", function(){
      if(UI.popOpen(rdViewsMenuEl)){ UI.closeAllPops(); return; }
      renderRdViewsMenu();
      UI.openPop(rdViewsMenuEl, rdViewsBtn, { align: "right", width: 260 });
      loadViews().then(renderRdViewsMenu);
    });
    rdViewsMenuEl.addEventListener("click", function(e){
      var ap = e.target.closest("[data-rd-view]");
      if(ap){
        for(var i = 0; i < rt.savedViews.length; i++){
          if(String(rt.savedViews[i].id) === String(ap.dataset.rdView)){
            applyRdView(rt.savedViews[i]);
            UI.closeAllPops();
            return;
          }
        }
        return;
      }
      var dl = e.target.closest("[data-rd-view-del]");
      if(dl){ deleteRdView(dl.dataset.rdViewDel); return; }
      if(e.target.closest("[data-rd-view-save]")){ UI.closeAllPops(); saveRdView(); }
    });
  }
  /* 看板：点卡片进编辑页；状态下拉兜底流转；拖拽卡片换列 */
  var kb = $("reqDocKanban");
  if(kb){
    kb.addEventListener("click", function(e){
      if(e.target.closest(".rk-status")) return;
      var card = e.target.closest("[data-rkdoc]");
      if(card) openReqDoc(card.dataset.rkdoc);
    });
    kb.addEventListener("change", function(e){
      var sel = e.target.closest("[data-rkstatus]");
      if(sel) reqDocChangeStatus(sel.dataset.rkstatus, sel.value);
    });
    kb.addEventListener("dragstart", function(e){
      var card = e.target.closest ? e.target.closest("[data-rkdoc]") : null;
      if(!card){ e.preventDefault(); return; }
      var d = reqDocById(card.dataset.rkdoc);
      if(!d || !canEditReq(d.reqId)){ e.preventDefault(); return; }
      draggingReqDocId = card.dataset.rkdoc;
      card.classList.add("dragging");
      try{
        e.dataTransfer.setData("text/plain", draggingReqDocId);
        e.dataTransfer.effectAllowed = "move";
      }catch(err){ /* 旧浏览器忽略 */ }
    });
    kb.addEventListener("dragend", function(e){
      draggingReqDocId = null;
      reqDocKanbanClearDrop();
      var card = e.target.closest ? e.target.closest("[data-rkdoc]") : null;
      if(card) card.classList.remove("dragging");
      renderReqDocKanban();
    });
    kb.addEventListener("dragover", function(e){
      if(!draggingReqDocId) return;
      var col = e.target.closest ? e.target.closest("[data-rkcol]") : null;
      if(!col) return;
      e.preventDefault();
      try{ e.dataTransfer.dropEffect = "move"; }catch(err){ /* 忽略 */ }
      reqDocKanbanClearDrop();
      col.classList.add("drop-active");
    });
    kb.addEventListener("drop", function(e){
      var col = e.target.closest ? e.target.closest("[data-rkcol]") : null;
      if(!col || !draggingReqDocId) return;
      e.preventDefault();
      var id = draggingReqDocId;
      draggingReqDocId = null;
      reqDocKanbanClearDrop();
      reqDocChangeStatus(id, col.dataset.rkcol);
    });
  }
  /* 阅读视图：左树选文档，右文阅读/编辑 */
  var st = $("reqDocSplitTree");
  if(st){
    st.addEventListener("click", function(e){
      /* 空间根行：整体展开/收起，不改变任何对象归属 */
      if(e.target.closest("[data-rsp-space]")){
        rspRootOpen = !rspRootOpen;
        renderReqDocSplit();
        return;
      }
      var setHead = e.target.closest("[data-rsp-set]");
      if(setHead){
        var setKey = setHead.getAttribute("data-rsp-set");
        rspSetOpen[setKey] = !(rspSetOpen[setKey] === undefined ? true : !!rspSetOpen[setKey]);
        renderReqDocSplit();
        return;
      }
      var proj = e.target.closest("[data-rs-proj]");
      if(proj){
        /* 搜索态命中的路径全部铺开，折叠动作等清空搜索后再接管 */
        if(rspTreeQ) return;
        reqCollapsed[proj.dataset.rsProj] = !reqCollapsed[proj.dataset.rsProj];
        renderReqDocSplit();
        return;
      }
      /* 分类行：折叠 / 重命名 / 点行折叠，先于 .rs-rename 文档判断（分类重命名也带 .rs-rename 类） */
      var scToggle = e.target.closest("[data-rs-cat-toggle]");
      if(scToggle){ if(rspTreeQ) return; e.preventDefault(); toggleReqDocCat(scToggle.dataset.rsCatToggle); return; }
      var scRename = e.target.closest("[data-cat-rename]");
      if(scRename){ e.preventDefault(); e.stopPropagation(); beginRenameDocCat(scRename.dataset.catRename); return; }
      var scRow = e.target.closest("[data-rs-cat]");
      if(scRow){ if(rspTreeQ) return; toggleReqDocCat(scRow.dataset.rsCat); return; }
      var caret = e.target.closest("[data-rs-toggle]");
      if(caret){
        if(rspTreeQ) return;
        reqDocCollapsedDocs[caret.dataset.rsToggle] = !reqDocCollapsedDocs[caret.dataset.rsToggle];
        renderReqDocSplit();
        return;
      }
      if(e.target.closest(".rs-drag")) return;
      var srn = e.target.closest(".rs-rename");
      if(srn){
        var snode = e.target.closest("[data-rs-doc]");
        if(snode){
          reqDocBeginRename(snode.dataset.rsDoc, {
            titleEl: snode.querySelector(".rs-title"),
            hideEl: snode,
            inputClass: "rs-rename-input" + (snode.dataset.rsDepth ? " rd-depth" + Math.min(parseInt(snode.dataset.rsDepth, 10) || 0, 4) : "")
          });
        }
        return;
      }
      var node = e.target.closest("[data-rs-doc]");
      if(node){
        loadReqDocSplitDoc(node.dataset.rsDoc);
        /* 窄屏选中文档后把目录折回去，正文直接进入视野（再点页头可随时展开） */
        if(rrdIsNarrow()) setRrdTreeFold(true, true);
      }
    });
    initReqDocSplitDrag();
    st.addEventListener("contextmenu", reqDocTreeContextMenu);
  }
  /* 底部控制条是列表的兄弟节点（不在左树内），委托必须单独挂，否则「全部展开/收起」点了没反应 */
  var stFoot = $("reqDocTreeFoot");
  if(stFoot){
    stFoot.addEventListener("click", function(e){
      if(e.target.closest("[data-rs-expand-all]")){ expandReqDocTreeAll(); return; }
      if(e.target.closest("[data-rs-collapse-all]")){ collapseReqDocTreeAll(); return; }
    });
  }
  var rd = $("reqDocReader"), split = $("reqDocSplit");
  /* 意图预热：鼠标移到阅读正文或「编辑」按钮上就开始建只读实例，不再等空闲窗口 */
  if(split){
    split.addEventListener("pointerover", function(e){
      if(rrdInline || rrdInlineWarm) return;
      var t = e.target;
      if(!t || !t.closest) return;
      if(t.closest("#reqDocReaderBody") || t.closest("[data-rrd-edit-inline]")) rrdInlineWarmKick();
    }, { passive: true });
  }
  /* 列表/看板行悬停：预取编辑器组件字节（不执行），点开文档与双击进编辑都更快 */
  var rdl = $("reqDocListPage");
  if(rdl){
    rdl.addEventListener("pointerover", function(e){
      var t = e.target;
      if(!t || !t.closest) return;
      if(t.closest("[data-reqdoc],[data-rkdoc],[data-rs-doc]")) rrdAssetPrefetchSoon();
    }, { passive: true });
  }
  /* 工具条已脱离正文放到顶部横条、大纲在左栏页签里，动作委托挂到分栏容器上统一收口 */
  if(split){
    /* 点顶部附件按钮前先留住正文光标：按钮会抢走焦点，选区丢了附件就插错位置 */
    split.addEventListener("mousedown", function(e){
      var ab = e.target.closest && e.target.closest("[data-rrd-attach-body]");
      if(!ab){ rrdVdAttachBarSnap = null; return; }
      var ast = rrdInline;
      rrdVdAttachBarSnap = ast && ast.view && ast.view.kind === "vditor" ? rrdVdAttachSnap(ast.view) : null;
      e.preventDefault();
    }, true);
    split.addEventListener("keydown", function(e){
      if(e.key !== "Enter" && e.key !== " ") return;
      if(!e.target.closest("[data-rrd-inline-retry]")) return;
      e.preventDefault();
      rrdInlineRetrySave();
    });
    split.addEventListener("change", function(e){
      var fi = e.target.closest && e.target.closest("#rrdRelAttFile");
      if(!fi) return;
      var docId = splitDocId;
      var files = Array.prototype.slice.call(fi.files || []);
      fi.value = "";
      if(docId) uploadReqDocAttachments(files, { reader: true, docId: docId, list: $("rrdRelAtts") });
    });
    split.addEventListener("click", function(e){
      /* 桌面：收起/展开整个目录面板；窄屏：页头按钮只折叠目录内容，正文保持在原位 */
      if(e.target.closest("[data-rsp-collapse],[data-rsp-rail]")){
        if(rrdIsNarrow()) toggleRrdTreeFold(); else toggleDocWide();
        return;
      }
      var tabBtn = e.target.closest("[data-rsp-tab]");
      if(tabBtn){
        if(rrdIsNarrow() && rrdTreeFolded) setRrdTreeFold(false, true);
        setRspTab(tabBtn.getAttribute("data-rsp-tab"));
        return;
      }
      /* 左侧目录树有自己的一套事件，不能重复处理 */
      if(e.target.closest("#reqDocSplitTree")) return;
      /* 评论卡片菜单：点外面先收起；再点「⋯」只切换当前这张卡 */
      if(!e.target.closest(".rrdc-cmenu") && !e.target.closest("[data-rrd-cmenu]")) closeRrdCommentMenus();
      var cmT = e.target.closest("[data-rrd-cmenu]");
      if(cmT){
        var cmId = cmT.getAttribute("data-rrd-cmenu");
        var cmEl = $("rrdcMenu-" + cmId);
        var cmOpen = !!(cmEl && cmEl.hidden);
        closeRrdCommentMenus(cmId);
        if(cmEl){
          cmEl.hidden = !cmOpen;
          cmT.setAttribute("aria-expanded", cmOpen ? "true" : "false");
        }
        return;
      }
      /* 单一可编辑面冲突：状态点就是「加载最新内容」入口 */
      var latest = e.target.closest("[data-rrd-inline-latest]");
      if(latest){ rrdInlineFinish(); return; }
      /* 顶部附件按钮：上传到当前文档附件区，并插到刚才记住的光标段落之后 */
      if(e.target.closest("[data-rrd-attach-body]")){
        var av = rrdInline && rrdInline.view;
        var asnap = rrdVdAttachBarSnap;
        rrdVdAttachBarSnap = null;
        if(!av || av.kind !== "vditor"){ toast("请先进入文档编辑状态", "warn"); return; }
        rrdVdAttachPick(av, asnap);
        return;
      }
      /* 待保存/失败/离线/已恢复草稿：点状态点立即保存 */
      if(e.target.closest("[data-rrd-inline-retry]")){ rrdInlineRetrySave(); return; }
      var ia = e.target.closest("[data-rrd-inline]");
      if(ia){
        if(ia.getAttribute("data-rrd-inline") === "done") rrdInlineFinish();
        else rrdInlineDiscard();
        return;
      }
      var nn = e.target.closest("[data-rrd-new]");
      if(nn){ var nb = $("reqDocNew"); if(nb) nb.click(); return; }
      var rpb = e.target.closest("[data-rrd-publish]");
      if(rpb){ publishRrdDoc(rpb.getAttribute("data-rrd-publish"), rpb); return; }
      var mb = e.target.closest("[data-rrd-more]");
      if(mb){
        var mm = $("rrdMoreMenu");
        if(mm){
          var willOpen = mm.hidden;
          mm.hidden = !willOpen;
          mb.setAttribute("aria-expanded", willOpen ? "true" : "false");
        }
        return;
      }
      var ra = e.target.closest("[data-rrd-act]");
      if(ra){
        var act = ra.dataset.rrdAct;
        closeRrdMore();
        if(act === "copy-body") copyRrdBody();
        else if(act === "copy-link") copyRrdLink();
        else if(act === "duplicate") reqDocDuplicate(splitDocId, false);
        else if(act === "rename"){
          var rdRenameDoc = reqDocById(splitDocId);
          if(rdRenameDoc && !canEditDocBody(rdRenameDoc)){ toast(docEditDeniedMsg(rdRenameDoc), "warn"); return; }
          reqDocBeginRename(splitDocId, {
            titleEl: document.querySelector("#reqDocReader .rrd-title-text"),
            inputClass: "rrd-rename-input"
          });
        }
        else if(act === "find") openRrdFind();
        else if(act === "import") importRrdDocBody();
        else if(act === "print") printRrdDoc();
        else if(act === "optimize-images") optimizeRrdDocImages();
        return;
      }
      var rf = e.target.closest("[data-rrd-fav]");
      if(rf){
        rrdToolbarTextSeen();
        closeRrdMore();
        var fid = rf.dataset.rrdFav;
        var favOn = rf.getAttribute("aria-pressed") !== "true";
        (favOn ? API.put("/api/req-docs/" + encodeURIComponent(fid) + "/favorite")
               : API.del("/api/req-docs/" + encodeURIComponent(fid) + "/favorite"))
          .then(function(){
            var tip = favOn ? "取消收藏；提醒由「关注」控制" : "收藏：只放进「我的收藏」，不发通知";
            rf.setAttribute("aria-pressed", favOn ? "true" : "false");
            rf.classList.toggle("is-fav", favOn);
            rf.setAttribute("data-tip", tip);
            rf.setAttribute("aria-label", favOn ? "取消收藏" : "收藏这篇文档（不发通知）");
            toast(favOn ? "已收藏，可在「我的」里找到；收藏不发通知，需要提醒请点「关注」" : "已取消收藏", "fs");
            if(reqDocMode === "mine") renderReqDocMine();
          })
          .catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
        return;
      }
      var rw = e.target.closest("[data-rrd-watch]");
      if(rw){
        closeRrdMore();
        var wid = rw.dataset.rrdWatch;
        var watchOn = rw.getAttribute("aria-pressed") !== "true";
        (watchOn ? API.put("/api/req-docs/" + encodeURIComponent(wid) + "/watch")
                 : API.del("/api/req-docs/" + encodeURIComponent(wid) + "/watch"))
          .then(function(r){
            var val = r && r.following != null ? !!r.following : watchOn;
            reqDocApplyFollowState(wid, val);
            var tip = val ? "取消关注" : "关注：新评论与文档更新会在通知里提醒你";
            rw.setAttribute("aria-pressed", val ? "true" : "false");
            rw.classList.toggle("is-follow", val);
            rw.setAttribute("data-tip", tip);
            rw.setAttribute("aria-label", val ? "取消关注" : "关注这篇文档");
            toast(val ? "已关注，新评论与文档更新会在通知里提醒你" : "已取消关注", "fs");
          })
          .catch(function(ex){ toast(ex.message || "操作失败", "bad"); });
        return;
      }
      var rlock = e.target.closest("[data-rrd-lock]");
      if(rlock){
        closeRrdMore();
        rrdReadLockSet(!rrdReadLocked);
        return;
      }
      var rrem = e.target.closest("[data-rrd-remind]");
      if(rrem){
        closeRrdMore();
        var rid = rrem.dataset.rrdRemind;
        var rdoc = reqDocById(rid) || {};
        import("../core/reminders.js").then(function(m){
          m.openReminderModal({ objectType: "doc", objectId: rid, objectTitle: rdoc.title || "这篇文档" });
        });
        return;
      }
      var ab = e.target.closest("[data-rrd-ai]");
      if(ab){
        var am = $("rrdAiMenu");
        if(am){
          var willOpenAi = am.hidden;
          am.hidden = !willOpenAi;
          ab.setAttribute("aria-expanded", willOpenAi ? "true" : "false");
        }
        return;
      }
      var aac = e.target.closest("[data-rrd-ai-act]");
      if(aac){
        closeRrdAiMenu();
        var rsrc = reqDocReaderSrc();
        if(!rsrc) return;
        if(aac.dataset.rrdAiAct === "summary") openAiDocInsight(rsrc, "summary", true);
        else if(aac.dataset.rrdAiAct === "ask") openAiDocInsight(rsrc, "ask");
        else if(aac.dataset.rrdAiAct === "search") searchDocsAcrossProject();
        else if(aac.dataset.rrdAiAct === "split") runAiSplit(rsrc);
        else if(aac.dataset.rrdAiAct === "cases") runAiCaseGen(rsrc);
        else if(aac.dataset.rrdAiAct === "toc") runDocToc(rsrc);
        else if(aac.dataset.rrdAiAct === "comment_summary") runDocCommentSummary(rsrc);
        else runAiAudit(rsrc);
        return;
      }
      var fb = e.target.closest("[data-rrd-find]");
      if(fb){
        var f = fb.dataset.rrdFind;
        if(f === "close") closeRrdFind();
        else if(f === "repl") rrdReplaceHit();
        else if(f === "replall") rrdReplaceAll();
        else rrdStepFind(f === "prev" ? -1 : 1);
        return;
      }
      if(e.target.closest("#rrdTocDepth")){ setRrdTocDepthOnly(!rrdTocDepthOnly); return; }
      var ro = e.target.closest("[data-rrd-open]");
      if(ro){
        rrdSkipRestore = true;
        rrdPendingHead = -1;
        loadReqDocSplitDoc(ro.dataset.rrdOpen);
        return;
      }
      var an = e.target.closest("[data-rrd-anchor]");
      if(an){
        e.preventDefault(); e.stopPropagation();
        UI.copyText(rrdDocLinkUrl(splitDocId, parseInt(an.dataset.rrdAnchor, 10)), "已复制本节链接");
        an.classList.add("is-copied");
        setTimeout(function(){ an.classList.remove("is-copied"); }, 1600);
        return;
      }
      var cex = e.target.closest("[data-code-expand]");
      if(cex){ openCodeFullscreen(cex.closest(".code-block")); return; }
      if(e.target.closest("#rrdTop")){ scrollRrdTop(); return; }
      var crumb = e.target.closest("[data-rrd-crumb]");
      if(crumb){ loadReqDocSplitDoc(crumb.dataset.rrdCrumb); return; }
      var b = e.target.closest("[data-rrd-edit]");
      if(b){
        var edd = reqDocById(b.dataset.rrdEdit);
        if(edd && !canEditDocBody(edd)){ toast(docEditDeniedMsg(edd), "warn"); return; }
        openReqDocEditor(b.dataset.rrdEdit); return;
      }
      if(e.target.closest("[data-rrd-edit-inline]")){
        if(!rrdInlineCanEdit(rrdDocDetail)){ toast("你对该文档没有编辑权限", "warn"); return; }
        rrdInlineEnter(); return;
      }
      if(e.target.closest("[data-rrd-empty-edit]")){
        /* 空态主操作直接进入就地编辑：不再依赖标题行的「编辑」，进入后保持标题可见 */
        if(!rrdInlineCanEdit(rrdDocDetail)){ toast("你对该文档没有编辑权限", "warn"); return; }
        rrdInlineEnter(null, { empty: true });
        return;
      }
      if(e.target.closest("[data-rrd-back-list]")){
        /* 深链失效时的出口：覆盖态直接回原页签；阅读页签回到文档列表 */
        splitDocId = null;
        rrdDocDetail = null;
        if(rrdOverlay && !reqDocTabReading()){
          rrdCloseOverlayToTab();
        }else{
          clearReqDocReaderHash();
          setReqDocMode("tree");
          renderReqDocSplit();
        }
        return;
      }
      var hb = e.target.closest("[data-rrd-history]");
      if(hb){
        closeRrdMore();
        openReqDocHistory(hb.dataset.rrdHistory, { fromReader: true, canRestore: hb.dataset.canRestore === "1" });
        return;
      }
      var exw = e.target.closest("[data-rrd-export-word]");
      if(exw){ closeRrdMore(); exportReqDocWordFromReader(exw.dataset.rrdExportWord); return; }
      var expdf = e.target.closest("[data-rrd-export-pdf]");
      if(expdf){ closeRrdMore(); exportReqDocPdfFromReader(expdf.dataset.rrdExportPdf); return; }
      var ex = e.target.closest("[data-rrd-export]");
      if(ex){ closeRrdMore(); exportReqDocFromReader(ex.dataset.rrdExport); return; }
      var exmd = e.target.closest("[data-rrd-export-md]");
      if(exmd){ closeRrdMore(); exportReqDocMarkdownFromReader(exmd.dataset.rrdExportMd); return; }
      var cb = e.target.closest("[data-rrd-comments]");
      if(cb){ rrdToolbarTextSeen(); toggleRrdComments(); return; }
      var pb = e.target.closest("[data-rrd-perm]");
      if(pb){ openRrdPermPop(pb.getAttribute("data-rrd-perm"), pb); return; }
      var ve = e.target.closest("[data-doc-vis-edit]");
      if(ve){ openDocVisDialog(ve.dataset.docVisEdit); return; }
      var rj = e.target.closest("[data-rrd-jump]");
      if(rj){ scrollRrdRel(rj.dataset.rrdJump); return; }
      var rtk = e.target.closest("#rrdRel [data-reqdoc-task]");
      if(rtk){ openTaskById(rtk.dataset.reqdocTask); return; }
      var rdm = e.target.closest("#rrdRel [data-doc-demand]");
      if(rdm){ openDemandDetailByIdLazy(rdm.dataset.docDemand); return; }
      var rlk = e.target.closest("#rrdRel [data-doc-link]");
      if(rlk){ openReqDocLinkTarget(rlk.dataset.docLink); return; }
      var rdl = e.target.closest("#rrdRel [data-att-download]");
      if(rdl){ window.open(downloadUrl(rdl.dataset.attDownload), "_blank", "noopener"); return; }
      var rop = e.target.closest("#rrdRel [data-att-open]");
      if(rop){
        e.preventDefault();
        var rlist = rop.closest(".rrd-rel-list");
        var ratt = ((rlist && rlist.__attList) || []).filter(function(a){ return a.id === rop.dataset.attOpen; })[0];
        if(ratt) openAttachment(ratt);
        return;
      }
      var rdel = e.target.closest("#rrdRel [data-att-del]");
      if(rdel){ deleteReqDocAttachment(rdel.dataset.attDel, { reader: true, docId: splitDocId }); return; }
      var rup = e.target.closest("#rrdRel [data-rrd-att-upload]");
      if(rup){
        if(!rrdCanComment){ toast(docCommentDeniedMsg(rrdDocDetail) + "或上传附件", "warn"); return; }
        var rfi = $("rrdRelAttFile");
        if(rfi) rfi.click();
        return;
      }
      var rretry = e.target.closest("#rrdRel [data-rrd-rel-retry]");
      if(rretry){ loadRrdRelLists(splitDocId, true); return; }

      var sh = e.target.closest(".perm-sec-head");
      if(sh){ var sec = sh.closest(".perm-sec"); if(sec) sec.classList.toggle("collapsed"); return; }
      var rtoc = e.target.closest("[data-rrd-toc]");
      if(rtoc){ setRrdTocVisible(rspTab !== "toc"); return; }
      if(e.target.closest("#rrdTocFold")){ setRrdTocVisible(false); return; }
      var tf = e.target.closest("[data-rtoc-fold]");
      if(tf){
        e.preventDefault(); e.stopPropagation();
        rrdTocCollapsed[tf.dataset.rtocFold] = !rrdTocCollapsed[tf.dataset.rtocFold];
        renderRrdToc();
        return;
      }
      var tg = e.target.closest("[data-rtoc-go]");
      if(tg){ e.preventDefault(); scrollToRrdToc(tg.dataset.rtocGo); return; }
      if(e.target.closest("#rrdCommentsX")){ toggleRrdComments(false); return; }
      if(e.target.closest("#rrdExpandBtn")){ rrdToggleCommentWidth(); return; }
      if(e.target.closest("#rrdAiSummaryBtn")){ runCmtAiSummary("reader"); return; }
      var aiEl = e.target.closest("[data-cmtai-scope]");
      if(aiEl && cmtAiHandleAction(aiEl)) return;
      var cf = e.target.closest("[data-rrd-cfilter]");
      if(cf){ setRrdCommentFilter(cf.getAttribute("data-rrd-cfilter")); return; }
      var cs = e.target.closest("[data-rrd-csort]");
      if(cs){ setRrdCommentSort(cs.getAttribute("data-rrd-csort")); return; }
      if(e.target.closest("[data-rrd-resolved-toggle]")){ rrdResolvedOpen = !rrdResolvedOpen; renderRrdComments(); return; }
      if(e.target.closest("[data-rrd-stale-toggle]")){ rrdStaleOpen = !rrdStaleOpen; renderRrdComments(); return; }
      var rvt = e.target.closest("[data-rrd-replies-toggle]");
      if(rvt){
        var tid = rvt.getAttribute("data-rrd-replies-toggle");
        rrdReplyThreadsOpen[tid] = !rrdReplyThreadsOpen[tid];
        renderRrdComments();
        return;
      }
      if(e.target.closest("#rrdCommentSend")){ submitRrdComment(); return; }
      /* 阅读侧栏评论附件：待传预览/移除 + 已发表图片灯箱与表格查看 */
      var dpv = e.target.closest("[data-doc-pending-prev]");
      if(dpv){
        var dpvRaw = dpv.getAttribute("data-doc-pending-scope");
        var dpvScope = dpvRaw === "editor" || dpvRaw === "reply" ? dpvRaw : "reader";
        var dpvFile = docCommentFilesOf(dpvScope)[Number(dpv.getAttribute("data-doc-pending-prev"))];
        if(dpvFile) openAttPreview({ file: dpvFile });
        return;
      }
      var drm = e.target.closest("[data-doc-pending-rm]");
      if(drm){
        var drmRaw = drm.getAttribute("data-doc-pending-scope");
        var drmScope = drmRaw === "editor" || drmRaw === "reply" ? drmRaw : "reader";
        var drmList = docCommentFilesOf(drmScope);
        var drmAt = Number(drm.getAttribute("data-doc-pending-rm"));
        docCommentRevokeThumb(drmList[drmAt]);
        drmList.splice(drmAt, 1);
        renderDocCommentFiles(drmScope);
        return;
      }
      if(e.target.closest("#rrdCommentAttach")){
        var rrdPick = $("rrdCommentFileInput");
        if(rrdPick) rrdPick.click();
        return;
      }
      var rpv = e.target.closest("#rrdComments [data-att-prev]");
      if(rpv){
        e.preventDefault();
        var rpvAtt = rrdFindCommentAtt(rpv.getAttribute("data-att-prev"));
        if(rpvAtt) openAttPreview({ attachment: rpvAtt });
        return;
      }
      var rps = e.target.closest("#rrdComments [data-att-sheet]");
      if(rps){
        e.preventDefault();
        var rpsAtt = rrdFindCommentAtt(rps.getAttribute("data-att-sheet"));
        if(!rpsAtt) return;
        import("../core/sheet-viewer.js").then(function(m){
          m.openSheet({ attachment: rpsAtt, canEdit: false });
        });
        return;
      }
      if(e.target.closest("#rrdQuoteClear")){ setRrdQuote(null); return; }
      if(e.target.closest("[data-rrd-reply-send]")){ submitRrdReply(); return; }
      if(e.target.closest("[data-rrd-reply-cancel]")){ cancelRrdReply(); return; }
      if(e.target.closest("[data-rrd-reply-attach]")){
        var rrdReplyPick = $("rrdReplyFileInput");
        if(rrdReplyPick) rrdReplyPick.click();
        return;
      }
      var rep = e.target.closest("[data-rrd-reply-comment]");
      if(rep){
        var repId = rep.dataset.rrdReplyComment;
        if(rrdReplyTo != null && String(rrdReplyTo) === String(repId)) cancelRrdReply();
        else setRrdReplyTo(repId, rep.dataset.rrdReplyUser);
        return;
      }
      var rrem = e.target.closest("[data-rrd-remind-comment]");
      if(rrem){
        closeRrdCommentMenus();
        if(rrdDocDetail && rrdDocDetail.id) openReminderModal({ objectType: "doc", objectId: rrdDocDetail.id, objectTitle: rrdDocDetail.title || "这篇文档" });
        return;
      }
      var rs = e.target.closest("[data-rrd-resolve-comment]");
      if(rs){ resolveRrdComment(rs.dataset.rrdResolveComment, rs.dataset.resolved === "1"); return; }
      var tt = e.target.closest("[data-rrd-totask-comment]");
      if(tt){ closeRrdCommentMenus(); rrdCommentToTask(tt.dataset.rrdTotaskComment); return; }
      var del = e.target.closest("[data-rrd-del-comment]");
      if(del){ closeRrdCommentMenus(); deleteRrdComment(del.dataset.rrdDelComment); return; }
      var rex = e.target.closest("[data-rrd-react-emoji]");
      if(rex){ toggleRrdReaction(rex.dataset.rrdReactComment, rex.dataset.rrdReactEmoji); return; }
      var radd = e.target.closest("[data-rrd-react-add]");
      if(radd){
        var shelf = $("rrdcShelf-" + radd.getAttribute("data-rrd-react-add"));
        if(shelf){
          shelf.hidden = !shelf.hidden;
          radd.setAttribute("aria-expanded", shelf.hidden ? "false" : "true");
        }
        return;
      }
      var editCmt = e.target.closest("[data-rrd-edit-comment]");
      if(editCmt){ closeRrdCommentMenus(); startRrdCommentEdit(editCmt.dataset.rrdEditComment); return; }
      var saveCmt = e.target.closest("[data-rrd-edit-save]");
      if(saveCmt){ saveRrdCommentEdit(saveCmt.dataset.rrdEditSave); return; }
      var cancelCmt = e.target.closest("[data-rrd-edit-cancel]");
      if(cancelCmt){ cancelRrdCommentEdit(); return; }
      var mk = e.target.closest("mark.rrd-hl");
      if(mk){
        var hlIds = String(mk.dataset.rrdHlComment || "").split(/\s+/).filter(Boolean);
        rrdFlashCommentId = hlIds[0] || null;
        /* 目标评论可能已解决（进折叠组）或不在当前筛选里：先让它可见再打开侧栏 */
        rrdRevealComment(rrdFlashCommentId);
        toggleRrdComments(true, "comments");
        return;
      }
      /* 编辑态评论条：点一条把画布选中到对应引用 */
      var iq = e.target.closest("[data-rrd-inline-quote]");
      if(iq){ locateRrdCommentQuote(iq.getAttribute("data-rrd-inline-quote")); return; }
      /* 多处同文的引用：不猜位置，先弹候选让用户选 */
      var qmulti = e.target.closest("[data-rrd-quote-multi]");
      if(qmulti){ rrdShowQuoteCandidates(qmulti.getAttribute("data-rrd-quote-multi"), qmulti); return; }
      /* 评论里的引用块：定位回正文的划线位置 */
      var qloc = e.target.closest(".reqdoc-comment-quote[data-rrd-quote-comment]");
      if(qloc){ locateRrdCommentQuote(qloc.dataset.rrdQuoteComment); return; }
      /* 表格评论的引用是单元格地址：点一下定位到对应单元格 */
      var cq = e.target.closest(".reqdoc-comment-quote.is-cellref");
      if(cq){
        var cellRef = (cq.textContent || "").trim();
        if(reqSheetReaderView && typeof reqSheetReaderView.selectRef === "function"){
          if(!reqSheetReaderView.selectRef(cellRef)) toast("该单元格引用已失效，可能工作表或区域已被删除", "warn");
        }
        hideRrdCellBubble();
      }
    });
  }
  if(rd){
    /* A：分隔条拖拽 / 双击复位 / 键盘调宽（拖动过程不落库，结束时记忆） */
    var rrdDrag = null;
    function rrdDragMove(e){
      if(!rrdDrag) return;
      rrdSetCommentWidth(rrdSnapCommentWidth(rrdDrag.w + (rrdDrag.x - e.clientX)), false, false);
    }
    function rrdDragEnd(){
      if(!rrdDrag) return;
      rrdDrag = null;
      document.removeEventListener("pointermove", rrdDragMove);
      document.removeEventListener("pointerup", rrdDragEnd);
      document.removeEventListener("pointercancel", rrdDragEnd);
      var rz = $("rrdResizer");
      if(rz) rz.classList.remove("dragging");
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      try{ localStorage.setItem("ds.rrdCommentWidth", String(rrdCommentWidth)); }catch(e){ /* 隐私模式忽略 */ }
    }
    rd.addEventListener("pointerdown", function(e){
      var rz = e.target.closest("#rrdResizer");
      if(!rz || (e.button != null && e.button !== 0)) return;
      rrdDrag = { x: e.clientX, w: rrdCommentWidth };
      rz.classList.add("dragging");
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("pointermove", rrdDragMove);
      document.addEventListener("pointerup", rrdDragEnd);
      document.addEventListener("pointercancel", rrdDragEnd);
      e.preventDefault();
    });
    rd.addEventListener("dblclick", function(e){
      if(!e.target.closest("#rrdResizer")) return;
      rrdSetCommentWidth(RRD_W_MIN, true, true);
    });
    /* 双击正文纯文本 → 直接进入就地编辑，并落回刚才阅读的段落（方案 A）。
       只在桌面、可编辑、非表格文档生效；编辑态内部双击不接，保留画布选词 */
    rd.addEventListener("dblclick", function(e){
      if(rrdInline) return;
      if(window.innerWidth <= 760) return;
      try{ if(window.matchMedia && !window.matchMedia("(pointer: fine)").matches) return; }catch(err){ /* 老浏览器忽略 */ }
      var body = $("reqDocReaderBody");
      if(!body || !body.contains(e.target)) return;
      if(rrdDblEditBlocked(e.target)) return;
      if(!rrdInlineCanEdit(rrdDocDetail)) return;
      hideRrdSelBubble();
      reqDocSelHide();
      rrdInlineEnter(rrdDblEditLanding(body, e.target));
    });
    rd.addEventListener("keydown", function(e){
      if(!e.target.closest("#rrdResizer")) return;
      var step = e.shiftKey ? 40 : 16;
      if(e.key === "ArrowLeft"){ rrdSetCommentWidth(rrdCommentWidth + step, false, true); e.preventDefault(); }
      else if(e.key === "ArrowRight"){ rrdSetCommentWidth(rrdCommentWidth - step, false, true); e.preventDefault(); }
      else if(e.key === "Home"){ rrdSetCommentWidth(RRD_W_MIN, false, true); e.preventDefault(); }
      else if(e.key === "End"){ rrdSetCommentWidth(RRD_W_MAX, false, true); e.preventDefault(); }
    });
    /* 文档内查找：输入即搜，Enter 下一处、Shift+Enter 上一处；替换框 Enter 替换当前、Esc 关闭 */
    rd.addEventListener("input", function(e){
      if(e.target && e.target.id === "rrdFindInput") rrdRunFind(e.target.value);
    });
    rd.addEventListener("keydown", function(e){
      var t = e.target;
      if(!t) return;
      if(t.id === "rrdFindInput"){
        if(e.key === "Enter"){ e.preventDefault(); rrdStepFind(e.shiftKey ? -1 : 1); }
        else if(e.key === "Escape"){ e.preventDefault(); closeRrdFind(); }
        return;
      }
      if(t.id === "rrdFindRepl"){
        if(e.key === "Enter"){ e.preventDefault(); rrdReplaceHit(); }
        else if(e.key === "Escape"){ e.preventDefault(); closeRrdFind(); }
      }
    });
    /* 划选正文后弹出「划线评论」气泡；延迟到 mouseup 之后等选区稳定 */
    rd.addEventListener("mouseup", function(e){
      if(rrdInline) return;
      if(!e.target.closest("#reqDocReaderBody")){ hideRrdSelBubble(); return; }
      setTimeout(maybeShowRrdSelBubble, 0);
    });
    document.addEventListener("mousedown", function(e){
      if(rrdSelBubble && !rrdSelBubble.contains(e.target)) hideRrdSelBubble();
      if(rrdCellBubble && !rrdCellBubble.contains(e.target)) hideRrdCellBubble();
      if(reqDocSelbar && !reqDocSelbar.hidden && !reqDocSelbar.contains(e.target)) reqDocSelHide();
      if(!e.target.closest(".rrdc-cmenu") && !e.target.closest("[data-rrd-cmenu]")) closeRrdCommentMenus();
    });
    document.addEventListener("scroll", function(e){
      hideRrdSelBubble();
      hideRrdCellBubble();
      /* 浮条内的二级菜单自己滚动时不算离开选区 */
      if(!(reqDocSelbar && reqDocSelbar.contains(e.target))) reqDocSelHide();
    }, true);
    document.addEventListener("keydown", function(e){
      if(e.key !== "Escape") return;
      hideRrdCellBubble();
      closeRrdCommentMenus();
      /* 就地编辑里 AI 菜单开着时，Esc 只收菜单，不弹「放弃这次修改」 */
      if(reqDocSelAiEl && !reqDocSelAiEl.hidden){ reqDocSelAiClose(); return; }
      /* 焦点在卡片外时 Esc 也要先关建议卡，不能直接弹「放弃这次修改」 */
      if(rdaCard && !rdaCard.hidden){ if(rdaBusy) rdaCancel(); else rdaHideCard(); return; }
      /* 格式浮条开着时 Esc 先收浮条 */
      if(reqDocSelbar && !reqDocSelbar.hidden){ reqDocSelHide(); return; }
      /* 单一可编辑面没有「放弃」：Esc 不丢改动，输入由失焦与自动保存接管 */
      if(rrdInline && !rrdInline.live) rrdInlineDiscard();
    });
  }
  /* 动态：点条目打开对应文档 */
  var fd = $("reqDocFeed");
  if(fd){
    fd.addEventListener("click", function(e){
      var item = e.target.closest("[data-rf-doc]");
      if(item) openReqDoc(item.dataset.rfDoc);
    });
  }
  /* 我的：点行进阅读模式，点 × 取消收藏 */
  var mineEl = $("reqDocMine");
  if(mineEl){
    mineEl.addEventListener("click", function(e){
      var un = e.target.closest("[data-rdm-unfav]");
      if(un){ e.stopPropagation(); unfavMineDoc(un.dataset.rdmUnfav); return; }
      var op = e.target.closest("[data-rdm-open]");
      if(op) openMineDoc(op.dataset.rdmOpen);
    });
  }
  /* 参与：筛选 / 加载更多 / 点讨论进阅读并定位到该条评论 */
  var involvedEl = $("reqDocInvolved");
  if(involvedEl){
    involvedEl.addEventListener("click", function(e){
      var f = e.target.closest("[data-rdi-filter]");
      if(f){ setReqDocInvolvedFilter(f.dataset.rdiFilter); return; }
      if(e.target.closest("#rdiMore")){
        if(!involvedLoading) loadReqDocInvolved(false);
        return;
      }
      var row = e.target.closest("[data-rdi-open]");
      if(row) openReqDocComments(row.dataset.rdiOpen, row.dataset.rdiCmt || null);
    });
  }
  if($("reqDocNew")) $("reqDocNew").addEventListener("click", function(){ openNewReqDocDialog(reqDocReqFilter || undefined); });
  if($("reqDocTplBtn")) $("reqDocTplBtn").addEventListener("click", openDocTplDialog);
  if($("reqDocBatchBtn")) $("reqDocBatchBtn").addEventListener("click", openReqDocBatchDialog);
  ["reqDocBatchX", "reqDocBatchCancel"].forEach(function(id){
    if($(id)) $(id).addEventListener("click", function(){ if(!reqDocBatchBusy) UI.closeModal($("dlgReqDocBatch")); });
  });
  if($("reqDocBatchAll")) $("reqDocBatchAll").addEventListener("change", function(){ reqDocBatchSetAll(this.checked); });
  if($("reqDocBatchList")) $("reqDocBatchList").addEventListener("change", function(e){
    var cb = e.target.closest("[data-batch-id]");
    if(!cb) return;
    if(cb.checked) reqDocBatchSel[cb.dataset.batchId] = true;
    else delete reqDocBatchSel[cb.dataset.batchId];
    updateReqDocBatchCount();
  });
  if($("reqDocBatchOk")) $("reqDocBatchOk").addEventListener("click", runReqDocBatchExport);
  if($("reqDocTrashBtn")) $("reqDocTrashBtn").addEventListener("click", openReqDocTrash);
  if($("reqDocTrashList")) $("reqDocTrashList").addEventListener("click", reqDocTrashAction);
  if($("reqDocTrashMore")) $("reqDocTrashMore").addEventListener("click", function(){ loadReqDocTrash(false); });
  ["reqDocTrashX", "reqDocTrashClose"].forEach(function(id){
    if($(id)) $(id).addEventListener("click", function(){ UI.closeModal($("dlgReqDocTrash")); });
  });
  /* 文档页头动作（与需求池共用 #pageActions，按自己的 data-* 分发） */
  if($("pageActions")) $("pageActions").addEventListener("click", function(e){
    if(e.target.closest("[data-rdp-tpl]")){
      openNewReqDocDialog(reqDocReqFilter || undefined);
      setNewReqDocSource("template");
      return;
    }
    if(e.target.closest("[data-rdp-new]")){ openNewReqDocDialog(reqDocReqFilter || undefined); return; }
    if(e.target.closest("[data-rdp-back]")){ backFromDocHistory(); return; }
    if(e.target.closest("[data-rdp-restore]")){
      var restore = $("reqDocHistoryRestore");
      if(restore) restore.click();
    }
  });
  if($("dlgDocTplX")) $("dlgDocTplX").addEventListener("click", function(){ UI.closeModal($("dlgDocTpl")); });
  if($("dlgDocTplClose")) $("dlgDocTplClose").addEventListener("click", function(){ UI.closeModal($("dlgDocTpl")); });
  if($("docTplAddBtn")) $("docTplAddBtn").addEventListener("click", saveDocTpl);
  if($("docTplCancelEdit")) $("docTplCancelEdit").addEventListener("click", function(){
    resetDocTplForm();
    if($("docTplAddBox")) $("docTplAddBox").hidden = !canManageDocTpl();
  });
  if($("docTplSearch")) $("docTplSearch").addEventListener("input", renderDocTplManage);
  if($("docTplList")) $("docTplList").addEventListener("click", function(e){
    var row = e.target.closest("[data-doc-tpl]");
    var id = row ? row.dataset.docTpl : "";
    if(e.target.closest("[data-doc-tpl-use]")){ useDocTpl(id); return; }
    var pv = e.target.closest("[data-doc-tpl-prev]");
    if(pv){ toggleDocTplSkel(pv); return; }
    if(e.target.closest("[data-doc-tpl-edit]")){ editDocTpl(id); return; }
    if(e.target.closest("[data-doc-tpl-copy]")){ copyDocTpl(id); return; }
    if(e.target.closest("[data-doc-tpl-del]")){ deleteDocTpl(id); return; }
    if(e.target.closest("[data-empty-action]")) loadDocTplManage();
  });
  if($("reqDocProjFilterClear")) $("reqDocProjFilterClear").addEventListener("click", function(){ setReqDocProjectFilter(null); });
  if($("reqDocLoadError")) $("reqDocLoadError").addEventListener("click", function(e){
    var btn = e.target.closest("[data-reqdoc-reload]");
    if(!btn || btn.disabled) return;
    btn.disabled = true;
    btn.textContent = "重试中…";
    fetchReqDocs(reqDocKeyword);
  });
  if($("dlgNewReqDocX")) $("dlgNewReqDocX").addEventListener("click", closeNewReqDocDialog);
  if($("dlgNewReqDocCancel")) $("dlgNewReqDocCancel").addEventListener("click", closeNewReqDocDialog);
  if($("dlgNewReqDocOk")) $("dlgNewReqDocOk").addEventListener("click", function(){ submitNewReqDoc(false); });
  if($("dlgNewReqDocCreateOnly")) $("dlgNewReqDocCreateOnly").addEventListener("click", function(){ submitNewReqDoc(true); });
  if($("dlgNewReqDoc")) UI.setModalSubmit($("dlgNewReqDoc"), function(){ submitNewReqDoc(false); });
  if($("newReqDocTitle")) $("newReqDocTitle").addEventListener("input", function(){
    syncNewReqDocTitleCount();
    if(this.value.trim()) showNewReqDocError(false);
  });
  if($("newReqDocErr")) $("newReqDocErr").addEventListener("click", function(e){
    if(!e.target.closest("button")) return;
    if($("newReqDocTitle")) $("newReqDocTitle").focus();
  });
  if($("newReqDocTitle")) $("newReqDocTitle").addEventListener("keydown", function(e){
    if(e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    submitNewReqDoc();
  });
  if($("newReqDocFormat")) $("newReqDocFormat").addEventListener("change", syncNewReqDocFormatHint);
  if($("newReqDocProject")) $("newReqDocProject").addEventListener("change", function(){
    /* 归属变了：分类只列新范围内的目录，上级文档候选同步重算 */
    fillNewReqDocCategories("");
    fillNewReqDocParents("");
    syncNewReqDocPath();
    /* 指定成员候选取「能看到该项目」的人；换项目后重新加载 */
    syncNewReqDocVis();
  });
  if($("newReqDocCategory")) $("newReqDocCategory").addEventListener("change", function(){
    /* 分类优先：选分类后带出归属项目（锁定），再按范围重填上级文档候选；可见范围按分类默认预填 */
    syncNewReqDocProjFromCat();
    fillNewReqDocParents("");
    applyDocCatDefaultToNewDoc();
    syncNewReqDocPath();
  });
  if($("newReqDocCatAdd")) $("newReqDocCatAdd").addEventListener("click", beginQuickCreateNewDocCat);
  var srcBtns = document.querySelectorAll("#newReqDocSource [data-docsrc]");
  for(var si = 0; si < srcBtns.length; si++){
    (function(btn){
      btn.addEventListener("click", function(){ setNewReqDocSource(btn.dataset.docsrc); });
    })(srcBtns[si]);
  }
  if($("newReqDocTemplate")) $("newReqDocTemplate").addEventListener("change", applyDocTemplateToNewDoc);
  /* 空间格式配置异步到货 / 他处改完：新建弹窗开着就按最新可选重排 */
  window.addEventListener("ds:docformats", function(){
    var dlg = $("dlgNewReqDoc");
    if(dlg && dlg.classList.contains("open")){
      syncNewReqDocFormatOptions();
      syncNewReqDocFormatHint();
      syncNewReqDocMoreSum();
      lockNewReqDocCreateIfNoFormat();
    }
  });
  if($("newReqDocType")) $("newReqDocType").addEventListener("change", syncNewReqDocMoreSum);
  if($("newReqDocFile")) $("newReqDocFile").addEventListener("change", function(){
    var f = this.files && this.files[0];
    if(!f){ resetNewReqDocPreview(); return; }
    var limit = reqDocFileKind(f.name) === "excel" ? REQ_SHEET_FILE_MAX : reqDocFileMax();
    if(f.size > limit){
      toast("文件超过 " + limitLabel(limit) + "，请拆分后再导入", "warn");
      resetNewReqDocPreview();
      return;
    }
    if(!($("newReqDocTitle").value || "").trim()){
      $("newReqDocTitle").value = f.name.replace(/\.[^.]+$/, "");
      syncNewReqDocTitleCount();
    }
    setNewReqDocBusy("解析文件…");
    parseNewReqDocFile(f).catch(function(ex){
      resetNewReqDocPreview();
      toast(ex.message || "文件解析失败", "bad");
    }).then(function(){ setNewReqDocBusy(null); });
  });
  if($("newReqDocPreviewReset")) $("newReqDocPreviewReset").addEventListener("click", function(){
    resetNewReqDocPreview();
    if($("newReqDocFile")) $("newReqDocFile").click();
  });
  if($("newReqDocTitle")){
    $("newReqDocTitle").addEventListener("keydown", function(e){
      if(e.key === "Enter"){ e.preventDefault(); submitNewReqDoc(); }
    });
  }
  if($("reqDocBack")) $("reqDocBack").addEventListener("click", tryCloseReqDocEditor);
  if($("reqDocCrumb")) $("reqDocCrumb").addEventListener("click", function(e){
    var c = e.target.closest("[data-reqdoc-crumb-cat]");
    if(c){ reqDocBackToLevel(editingMeta.reqId || "", c.dataset.reqdocCrumbCat); return; }
    var p = e.target.closest("[data-crumb-req]");
    if(p) reqDocBackToLevel(p.dataset.crumbReq || "", "");
  });
  if($("dlgReqDocCloseCancel")){
    $("dlgReqDocCloseCancel").addEventListener("click", function(){
      /* 草稿兜底弹窗里「留在草稿」= 不发布直接关；未保存弹窗里「取消」= 留在编辑器 */
      if(reqDocCloseMode === "draft-clean"){ finishCloseReqDoc(); return; }
      closeReqDocCloseDialog();
    });
  }
  if($("dlgReqDocCloseDiscard")){
    $("dlgReqDocCloseDiscard").addEventListener("click", function(){
      reqDocDirty = false;
      finishCloseReqDoc();
    });
  }
  if($("dlgReqDocCloseSaveDraft")){
    $("dlgReqDocCloseSaveDraft").addEventListener("click", function(){
      var btn = this;
      if(btn.disabled) return;
      btn.disabled = true;
      saveReqDoc({ silent: true }).then(function(doc){
        btn.disabled = false;
        if(!doc) return;   // 保存失败：保留弹窗与本地正文，用户可重试或放弃
        toast("已存为草稿并关闭（仅你可见）", "fs");
        finishCloseReqDoc();
      });
    });
  }
  if($("dlgReqDocCloseSave")){
    $("dlgReqDocCloseSave").addEventListener("click", function(){
      var btn = this;
      if(btn.disabled) return;
      btn.disabled = true;
      var done = function(){ btn.disabled = false; };
      if(reqDocCloseMode === "draft-clean"){
        reqDocSetPublished(true).then(function(ok){ done(); if(ok) finishCloseReqDoc(); });
        return;
      }
      saveReqDoc({ silent: true }).then(function(doc){
        if(!doc){ done(); return; }   // 保存失败：保留弹窗与本地正文，用户可重试或放弃
        if(editingMeta.publishedAt){ done(); toast("文档已保存", "fs"); finishCloseReqDoc(); return; }
        /* 草稿：先保存已成功，再发布；发布失败就留在弹窗，正文已落库不会丢 */
        reqDocSetPublished(true).then(function(ok){ done(); if(ok) finishCloseReqDoc(); });
      });
    });
  }
  if($("reqDocCopy")) $("reqDocCopy").addEventListener("click", copyReqDoc);
  if($("reqDocDuplicate")) $("reqDocDuplicate").addEventListener("click", function(){
    if(!editingDocId) return;
    reqDocDuplicate(editingDocId, true);
  });
  /* 插入类动作收进「更多」菜单：代码块与站内引用，按格式与权限显隐后由分隔线收口 */
  if($("reqDocCodeBtn")) $("reqDocCodeBtn").addEventListener("click", openReqDocCodeMenu);
  if($("reqDocRefBtn")) $("reqDocRefBtn").addEventListener("click", openReqRefPicker);
  /* 正文 hgdoc:// 站内协议：阅读 / 预览 / 编辑器里点击都走应用内跳转，不交给浏览器（协议本身无默认行为） */
  document.addEventListener("click", function(e){
    var a = e.target.closest && e.target.closest('a[href^="hgdoc://"]');
    if(!a) return;
    e.preventDefault();
    openReqDocLinkTarget(decodeURIComponent(a.getAttribute("href").slice("hgdoc://".length)));
  });
  /* 属性行收进「文档信息」：字数留在正文上方，分类/类型/上级与可见范围、设置进浮层 */
  if($("reqDocInfoBtn")){
    $("reqDocInfoBtn").addEventListener("click", function(){
      var menu = $("reqDocInfoMenu");
      if(!menu) return;
      if(UI.popOpen(menu)){ UI.closeAllPops(); return; }
      refreshReqDocInfoPop();
      syncReqDocInfoRows();
      UI.openPop(menu, this, { width: 322, align: "left", sheet: true });
    });
  }
  /* 低频操作收进“更多”：点开后保持与顶部工具栏相同的位置计算与关闭规则 */
  if($("reqDocMore")){
    $("reqDocMore").addEventListener("click", function(){
      var menu = $("reqDocMoreMenu");
      if(!menu) return;
      if(UI.popOpen(menu)){ UI.closeAllPops(); return; }
      UI.openPop(menu, this, { width: 188 });
    });
    if($("reqDocMoreMenu")) $("reqDocMoreMenu").addEventListener("click", function(e){
      if(e.target.closest(".menu-item")) UI.closeAllPops();
    });
  }
  if($("reqDocPublish")) $("reqDocPublish").addEventListener("click", function(){
    reqDocSetPublished(true).then(function(ok){
      /* 发布后顺手提醒成员；「仅自己」没有别人可通知，不弹空面板 */
      if(ok && docVisOf(editingMeta) !== "personal") openReqDocNotify({ event: "publish" });
    });
  });
  /* 顶部不再有格式工具条：撤销 / 重做在「更多」里给一个可点入口，键盘快捷键仍照常 */
  [["reqDocUndo", "univer.command.undo"], ["reqDocRedo", "univer.command.redo"]].forEach(function(pair){
    var b = $(pair[0]);
    if(!b) return;
    b.addEventListener("click", function(){
      if(!reqUniverView || typeof reqUniverView.execute !== "function") return;
      reqDocEditorFocus();
      reqUniverView.execute(pair[1]);
      setTimeout(function(){ reqDocRailSync(); }, 40);
    });
  });
  if($("reqDocUnpublish")) $("reqDocUnpublish").addEventListener("click", function(){ reqDocSetPublished(false); });
  if($("reqDocNotifyScopes")) $("reqDocNotifyScopes").addEventListener("change", syncReqDocNotifyWho);
  if($("reqDocNotifyNote")) $("reqDocNotifyNote").addEventListener("input", syncReqDocNotifyNoteCount);
  if($("reqDocNotifySend")) $("reqDocNotifySend").addEventListener("click", sendReqDocNotify);
  if($("reqDocShare")) $("reqDocShare").addEventListener("click", function(){ openReqDocShare(); });
  if($("reqDocShareTabs")) $("reqDocShareTabs").addEventListener("click", function(e){
    var b = e.target.closest("[data-rds-tab]");
    if(!b || b.hidden) return;
    var name = b.getAttribute("data-rds-tab");
    /* 直接点「通知」也要有范围和成员可选：首次进入时按当前文档填充 */
    if(name === "notify" && !reqDocNotifyReady){ openReqDocNotify({ event: "update" }); return; }
    setReqDocShareTab(name);
  });
  if($("dlgReqDocShare")) $("dlgReqDocShare").addEventListener("click", function(e){
    if(e.target.closest("[data-rds-x]")){ UI.closeModal($("dlgReqDocShare")); return; }
    if(e.target.closest("[data-rds-goto]")){ setReqDocShareTab("publish"); return; }
  });
  if($("reqDocShareVisBtn")) $("reqDocShareVisBtn").addEventListener("click", function(){
    var t = reqDocShareTarget();
    if(t.id) openDocVisDialog(t.id);
  });
  if($("reqDocShareCopy")) $("reqDocShareCopy").addEventListener("click", reqDocCopyShare);
  if($("reqDocShareDays")) $("reqDocShareDays").addEventListener("change", reqDocShareTouched);
  if($("reqDocShareAllowCopy")) $("reqDocShareAllowCopy").addEventListener("change", reqDocShareTouched);
  if($("reqDocSharePassword")) $("reqDocSharePassword").addEventListener("input", reqDocShareTouched);
  if($("reqDocShareWatermark")) $("reqDocShareWatermark").addEventListener("input", reqDocShareTouched);
  if($("reqDocShareMaxVisits")) $("reqDocShareMaxVisits").addEventListener("input", reqDocShareTouched);
  if($("reqDocShareRevoke")) $("reqDocShareRevoke").addEventListener("click", reqDocRevokeShare);
  if($("reqDocShareClose")) $("reqDocShareClose").addEventListener("click", function(){ UI.closeModal($("dlgReqDocShare")); });
  if($("reqDocHistory")) $("reqDocHistory").addEventListener("click", function(){ openReqDocHistory(); });
  if($("reqDocUpgradeDismiss")) $("reqDocUpgradeDismiss").addEventListener("click", hideReqDocUpgradeNote);
  if($("reqDocUpgradeHistory")) $("reqDocUpgradeHistory").addEventListener("click", function(){
    hideReqDocUpgradeNote();
    openReqDocHistory();
  });
  if($("docHistoryBack")) $("docHistoryBack").addEventListener("click", backFromDocHistory);
  if($("reqDocHistoryRestore")) $("reqDocHistoryRestore").addEventListener("click", restoreReqDocHistory);
  if($("reqDocHistoryList")){
    $("reqDocHistoryList").addEventListener("click", function(e){
      var r = e.target.closest("[data-history-id]");
      if(!r) return;
      var id = r.dataset.historyId;
      if(id === reqDocHistorySel) return;
      reqDocHistorySel = id;
      if(reqDocHistoryTarget === id) reqDocHistoryTarget = "current";
      reqDocHistoryExpanded = {};
      reqDocHistoryHunk = 0;
      renderReqDocHistoryList();
      reqDocHistoryLoadAndRender(false);
      syncDocHistoryHash();
    });
  }
  if($("reqDocHistoryRead")){
    $("reqDocHistoryRead").addEventListener("click", function(e){
      if(e.target.closest("#reqDocHistoryCommentsBtn")){ reqDocHistoryToggleComments(); return; }
      /* 多处同文：让用户在候选里选，不替用户猜位置 */
      var qm = e.target.closest("[data-rh-quote-multi]");
      if(qm){
        var mId = qm.getAttribute("data-rh-quote-multi");
        var items = reqDocHistoryCommentCandidates[mId] || [];
        rrdOpenQuotePicker("这段文字在快照中有 " + items.length + " 处，选择要定位的位置", items, qm, function(item){
          rrdFlashInterval(item.start, item.end, $("reqDocHistoryReadBody"));
        });
        return;
      }
      /* 评论里的引用块：在快照正文里滚到高亮处 */
      var ql = e.target.closest("[data-rh-quote-comment]");
      if(ql){
        var cId = ql.getAttribute("data-rh-quote-comment");
        var body = $("reqDocHistoryReadBody");
        var marks = body ? body.querySelectorAll('mark.rh-cmt[data-rh-cmt~="' + cId + '"]') : [];
        if(!marks.length){ toast("该版本正文里没有找到这段引用", "warn"); return; }
        rrdScrollToElement(marks[0]);
        for(var i = 0; i < marks.length; i++){
          (function(m){
            m.classList.remove("is-flash");
            void m.offsetWidth;
            m.classList.add("is-flash");
            setTimeout(function(){ m.classList.remove("is-flash"); }, 1600);
          })(marks[i]);
        }
        return;
      }
      /* 点正文高亮：跳到右侧对应评论 */
      var mk = e.target.closest("mark.rh-cmt");
      if(mk){
        var first = (mk.getAttribute("data-rh-cmt") || "").split(/\s+/)[0];
        reqDocHistoryShowComment(first);
      }
    });
  }
  if($("reqDocHistoryBase")){
    $("reqDocHistoryBase").addEventListener("change", function(){
      var id = this.value;
      if(!id) return;
      reqDocHistorySel = id;
      if(reqDocHistoryTarget === id) reqDocHistoryTarget = "current";
      reqDocHistoryExpanded = {};
      reqDocHistoryHunk = 0;
      renderReqDocHistoryList();
      reqDocHistoryLoadAndRender(false);
      syncDocHistoryHash();
    });
  }
  if($("reqDocHistoryTarget")){
    $("reqDocHistoryTarget").addEventListener("change", function(){
      reqDocHistoryTarget = this.value || "current";
      reqDocHistoryExpanded = {};
      reqDocHistoryHunk = 0;
      reqDocHistoryLoadAndRender(false);
      syncDocHistoryHash();
    });
  }
  if($("reqDocHistoryModeSeg")){
    $("reqDocHistoryModeSeg").addEventListener("click", function(e){
      var btn = e.target.closest("button[data-rh-mode]");
      if(!btn) return;
      var mode = btn.dataset.rhMode;
      if(mode === "compare" && !reqDocHistories.length) return;
      reqDocHistoryMode = mode;
      renderReqDocHistory(false);
      syncDocHistoryHash();
    });
  }
  if($("reqDocHistoryViewSeg")){
    $("reqDocHistoryViewSeg").addEventListener("click", function(e){
      var btn = e.target.closest("button[data-rh-view]");
      if(!btn) return;
      reqDocHistoryView = btn.dataset.rhView;
      reqDocHistoryHunk = 0;
      renderReqDocHistory(true);
      syncDocHistoryHash();
    });
  }
  if($("reqDocHistoryFoldAll")){
    $("reqDocHistoryFoldAll").addEventListener("click", function(){
      reqDocHistoryShowAll = !reqDocHistoryShowAll;
      reqDocHistoryExpanded = {};
      reqDocHistoryHunk = 0;
      renderReqDocHistory(true);
    });
  }
  if($("reqDocHistoryDiff")){
    $("reqDocHistoryDiff").addEventListener("click", function(e){
      var fold = e.target.closest("[data-rh-fold]");
      if(!fold) return;
      reqDocHistoryExpanded[fold.dataset.rhFold] = true;
      renderReqDocHistory(true);
    });
    $("reqDocHistoryDiff").addEventListener("scroll", function(){
      if(reqDocHistoryScrollTick) return;
      reqDocHistoryScrollTick = true;
      requestAnimationFrame(function(){
        reqDocHistoryScrollTick = false;
        reqDocHistoryEnsureHunkVisible();
      });
    });
  }
  if($("reqDocHistoryOvl")){
    $("reqDocHistoryOvl").addEventListener("click", function(e){
      var mark = e.target.closest("[data-rh-ov]");
      if(!mark) return;
      reqDocHistoryHunk = Number(mark.dataset.rhOv) || 0;
      var marks = $("reqDocHistoryDiff") ? $("reqDocHistoryDiff").querySelectorAll("[data-hunk]") : [];
      if(marks[reqDocHistoryHunk]) marks[reqDocHistoryHunk].scrollIntoView({ block: "center", behavior: "smooth" });
      reqDocHistoryUpdateHunkLabel();
    });
  }
  if($("reqDocHistoryPrev")) $("reqDocHistoryPrev").addEventListener("click", function(){ reqDocHistoryJumpHunk(-1); });
  if($("reqDocHistoryNext")) $("reqDocHistoryNext").addEventListener("click", function(){ reqDocHistoryJumpHunk(1); });
  if($("reqDocCommentSend")) $("reqDocCommentSend").addEventListener("click", submitReqDocComment);
  if($("reqDocCommentQuoteBtn")) $("reqDocCommentQuoteBtn").addEventListener("click", quoteReqDocSelection);
  /* 编辑页评论附件：截图粘贴 / 拖入评论框、点「附件」选择文件，待传清单即时回显 */
  if($("reqDocCommentAttach")) $("reqDocCommentAttach").addEventListener("click", function(){
    if(roleReadOnly()){ toast("查看者不能发表评论", "warn"); return; }
    var pick = $("reqDocCommentFileInput");
    if(pick) pick.click();
  });
  if($("reqDocCommentFileInput")){
    var reqDocCmtFile = $("reqDocCommentFileInput");
    reqDocCmtFile.setAttribute("accept", attachmentAccept());
    reqDocCmtFile.addEventListener("change", function(){
      var files = reqDocCmtFile.files ? Array.prototype.slice.call(reqDocCmtFile.files) : [];
      reqDocCmtFile.value = "";
      if(files.length) addDocCommentFiles("editor", files);
    });
  }
  if($("reqDocCommentForm")){
    bindFileDrop($("reqDocCommentForm"), function(files){ addDocCommentFiles("editor", files); },
      { paste: true, pasteTarget: $("reqDocCommentInput") || $("reqDocCommentForm") });
    $("reqDocCommentForm").addEventListener("click", function(e){
      var pv = e.target.closest("[data-doc-pending-prev]");
      if(pv){
        var pvFile = reqDocCommentFiles[Number(pv.getAttribute("data-doc-pending-prev"))];
        if(pvFile) openAttPreview({ file: pvFile });
        return;
      }
      var rm = e.target.closest("[data-doc-pending-rm]");
      if(rm){
        var rmAt = Number(rm.getAttribute("data-doc-pending-rm"));
        docCommentRevokeThumb(reqDocCommentFiles[rmAt]);
        reqDocCommentFiles.splice(rmAt, 1);
        renderDocCommentFiles("editor");
        return;
      }
    });
    renderDocCommentFiles("editor");
  }
  if($("reqDocCommentQuoteClear")) $("reqDocCommentQuoteClear").addEventListener("click", function(){ setReqDocCommentQuote(null); });
  if($("reqDocCommentReplyClear")) $("reqDocCommentReplyClear").addEventListener("click", function(){ setReqDocReplyTo(null); });
  if($("reqDocFollowBtn")) $("reqDocFollowBtn").addEventListener("click", toggleReqDocFollow);
  if($("edcFilter")) $("edcFilter").addEventListener("click", function(e){
    var btn = e.target.closest("[data-ed-cfilter]");
    if(btn) setEdCommentFilter(btn.getAttribute("data-ed-cfilter"));
  });
  if(!reqDocCommentsBound){
    reqDocCommentsBound = true;
    if($("reqDocCommentsBtn")) $("reqDocCommentsBtn").addEventListener("click", function(){ setReqDocCommentsOpen(!reqDocCommentsOpen); });
    if($("reqDocCommentsClose")) $("reqDocCommentsClose").addEventListener("click", function(){ setReqDocCommentsOpen(false); });
  }
  document.addEventListener("mouseup", rememberReqDocSelection);
  document.addEventListener("keyup", rememberReqDocSelection);
  rdaBindMdSelection();
  document.addEventListener("mousedown", function(e){
    if(!rdaBubble || rdaBubble.hidden) return;
    if(rdaBubble.contains(e.target)) return;
    rdaHideBubble();
  });
  window.addEventListener("scroll", function(){ rdaHideBubble(); }, true);
  window.addEventListener("resize", function(){ rdaHideBubble(); rdaPlaceCard(); });
  document.addEventListener("keydown", function(e){
    if(e.key !== "Escape") return;
    if(rdaCard && !rdaCard.hidden){ if(rdaBusy) rdaCancel(); else rdaHideCard(); return; }
    rdaHideBubble();
  });
  if($("reqDocCommentInput")){
    reqDocCommentMention = createMentionPicker($("reqDocCommentInput"), {
      canOpen: function(){ return !roleReadOnly() && !!editingDocId; },
      excludeUserId: function(){ return rt.currentUser && rt.currentUser.id; },
      loadMembers: function(){
        var docId = editingDocId;
        if(!docId) return Promise.reject(new Error("未打开文档"));
        return API.get("/api/req-docs/" + encodeURIComponent(docId) + "/mention-candidates");
      }
    });
    $("reqDocCommentInput").addEventListener("keydown", function(e){
      if(e.key === "Enter" && (e.ctrlKey || e.metaKey)){ submitReqDocComment(); }
    });
  }
  if($("reqDocCommentList")){
    $("reqDocCommentList").addEventListener("click", function(e){
      /* 表格评论的单元格引用：点一下把编辑器定位到对应单元格 */
      var cq = e.target.closest(".reqdoc-comment-quote.is-cellref");
      if(cq && isSheetDoc()){
        var cellRef = (cq.textContent || "").trim();
        if(reqSheetView && typeof reqSheetView.selectRef === "function"){
          if(!reqSheetView.selectRef(cellRef)) toast("该单元格引用已失效，可能工作表或区域已被删除", "warn");
        }
        return;
      }
      /* 富文本引用：点击定位到编辑器正文对应位置 */
      var qloc = e.target.closest(".reqdoc-comment-quote[data-rrd-quote-comment]");
      if(qloc){ locateEditDocQuote((qloc.textContent || "").trim()); return; }
      var ePv = e.target.closest("[data-att-prev]");
      if(ePv){
        e.preventDefault();
        openAttPreview({ attachment: docCommentAttFromEl(ePv, ePv.getAttribute("data-att-prev")) });
        return;
      }
      var eSh = e.target.closest("[data-att-sheet]");
      if(eSh){
        e.preventDefault();
        var eShAtt = docCommentAttFromEl(eSh, eSh.getAttribute("data-att-sheet"));
        import("../core/sheet-viewer.js").then(function(m){
          m.openSheet({ attachment: eShAtt, canEdit: false });
        });
        return;
      }
      var btn = e.target.closest("[data-del-comment]");
      if(btn){
        var item = btn.closest("[data-comment-id]");
        if(item) deleteReqDocComment(item.dataset.commentId);
        return;
      }
      var replyBtn = e.target.closest("[data-reply-comment]");
      if(replyBtn){ setReqDocReplyTo(replyBtn.dataset.replyComment, replyBtn.dataset.replyUser); return; }
      var resolveBtn = e.target.closest("[data-resolve-comment]");
      if(resolveBtn){ resolveReqDocComment(resolveBtn.dataset.resolveComment, resolveBtn.dataset.resolved === "1"); return; }
      var toTaskBtn = e.target.closest("[data-totask-comment]");
      if(toTaskBtn){ commentToTask(toTaskBtn.dataset.totaskComment); return; }
      var taskLink = e.target.closest("[data-comment-task]");
      if(taskLink){ e.preventDefault(); openTaskById(taskLink.dataset.commentTask); return; }
    });
  }
  /* 编辑页评论 AI：总结按钮、逐条建议/回复按钮走同一套 data-cmtai-scope 委托 */
  if($("reqDocAiSummaryBtn")) $("reqDocAiSummaryBtn").addEventListener("click", function(){ runCmtAiSummary("editor"); });
  if($("reqDocCommentsPanel")) $("reqDocCommentsPanel").addEventListener("click", function(e){
    var aiEl = e.target.closest("[data-cmtai-scope]");
    if(aiEl && cmtAiHandleAction(aiEl)) e.stopPropagation();
  });
  if($("reqDocCommentInput") && !$("reqDocCommentInput").__cmtAiBound){
    $("reqDocCommentInput").__cmtAiBound = true;
    $("reqDocCommentInput").addEventListener("input", function(){
      if(!this.value.trim()) cmtAiClearDraftTag("editor");
    });
  }
  /* 注册表晚于编辑页到达时补一次：按钮可用态、卡片、逐条建议 */
  if(!aiCapsSnapshot()){
    aiCapsReady(function(){
      if(!editingDocId) return;
      syncCmtAiSummaryBtn("editor");
      renderCmtAi("editor");
      if(edCommentRows.length) renderEdComments();
    });
  }
  if($("reqDocSave")){
    /* 平时按钮不出现；失败时是「重试保存」，冲突时是「查看最新内容」 */
    $("reqDocSave").addEventListener("click", function(){
      if(reqDocSaveState === "conflict"){ confirmReloadReqDoc(); return; }
      if(reqDocSaveState === "error" || reqDocSaveState === "offline"){
        reqDocAutoRetryDelay = 0;
        reqDocAutoErrorToasted = false;
      }
      saveReqDoc();
    });
  }
  if($("reqDocTitle")){
    var reqDocTitleInput = $("reqDocTitle");
    reqDocTitleInput.addEventListener("blur", commitReqDocTitle);
    reqDocTitleInput.addEventListener("keydown", function(e){
      if(e.isComposing || e.keyCode === 229) return;
      if(e.key === "Enter"){ e.preventDefault(); this.blur(); }
      else if(e.key === "Escape"){
        e.preventDefault();
        this.value = editingMeta.title || "";
        this.blur();
      }
    });
  }
  if($("reqDocDelete")) $("reqDocDelete").addEventListener("click", deleteReqDoc);
  if($("reqDocPrint")) $("reqDocPrint").addEventListener("click", printReqDoc);
  if($("reqDocAttachUpload")) $("reqDocAttachUpload").addEventListener("click", function(){ if($("reqDocAttachFile")) $("reqDocAttachFile").click(); });
  if($("reqDocAttachFile")) $("reqDocAttachFile").addEventListener("change", function(){ uploadReqDocAttachments(this.files); this.value = ""; });
  if($("reqDocAttachList")) $("reqDocAttachList").addEventListener("click", function(e){
    var del = e.target.closest("[data-att-del]");
    if(del){ deleteReqDocAttachment(del.dataset.attDel); return; }
    var dl = e.target.closest("[data-att-download]");
    if(dl){ window.open(downloadUrl(dl.dataset.attDownload), "_blank", "noopener"); return; }
    var op = e.target.closest("[data-att-open]");
    if(op){
      e.preventDefault();
      var rows = this.__attList || [];
      var att = rows.filter(function(a){ return a.id === op.dataset.attOpen; })[0];
      if(att) openAttachment(att);
    }
  });
  var rdDrop = $("reqDocAttachDrop");
  if(rdDrop){
    rdDrop.addEventListener("click", function(){ if(roleReadOnly()) return; var fi = $("reqDocAttachFile"); if(fi) fi.click(); });
    rdDrop.addEventListener("keydown", function(e){
      if(e.key === "Enter" || e.key === " "){ e.preventDefault(); if(!roleReadOnly()){ var fi = $("reqDocAttachFile"); if(fi) fi.click(); } }
    });
    bindFileDrop(rdDrop, uploadReqDocAttachments, { paste: true, pasteTarget: $("reqDocAttachPanel") });
  }
  if($("reqDocImport")) $("reqDocImport").addEventListener("click", importReqDoc);
  if($("reqDocExport")) $("reqDocExport").addEventListener("click", exportReqDoc);
  if($("reqDocExportWord")) $("reqDocExportWord").addEventListener("click", exportReqDocWord);
  if($("reqDocExportMd")) $("reqDocExportMd").addEventListener("click", exportReqDocMarkdown);
  if($("reqDocExportPdf")) $("reqDocExportPdf").addEventListener("click", exportReqDocPdf);
  if($("dlgDocImportPreviewOk")) $("dlgDocImportPreviewOk").addEventListener("click", function(){
    var run = importPreviewConfirm;
    closeDocImportPreview();
    if(run) run();
  });
  if($("dlgDocImportPreviewCancel")) $("dlgDocImportPreviewCancel").addEventListener("click", closeDocImportPreview);
  if($("dlgDocImportPreviewX")) $("dlgDocImportPreviewX").addEventListener("click", closeDocImportPreview);
  if($("reqDocImportFile")) $("reqDocImportFile").addEventListener("change", onReqDocImportFile);
  if($("reqDocParent")) $("reqDocParent").addEventListener("change", function(){ markReqDocDirty(); });
  $("reqDocType").addEventListener("change", markReqDocDirty);
  if($("reqDocCategory")) $("reqDocCategory").addEventListener("change", function(){
    markReqDocDirty();
    syncReqDocCatDefaultHint();
  });
  if($("reqDocMdSeg")){
    $("reqDocMdSeg").addEventListener("click", function(e){
      var b = e.target.closest("[data-md-mode]");
      if(b) setMdMode(b.dataset.mdMode);
    });
  }
  if($("reqDocMdCanvas")){
    $("reqDocMdCanvas").addEventListener("input", function(){
      markReqDocDirty();
      scheduleDraftSave();
      scheduleMdPreview();
    });
  }
  /* Markdown 插图：工具条选图 / 粘贴截图 / 拖入图片文件 */
  if($("reqDocMdImage")){
    $("reqDocMdImage").addEventListener("click", function(){
      if(reqDocReadOnly){ toast("你对该文档没有编辑权限", "warn"); return; }
      if($("reqDocMdImageFile")) $("reqDocMdImageFile").click();
    });
  }
  if($("reqDocMdImageFile")){
    $("reqDocMdImageFile").addEventListener("change", function(){
      var files = Array.prototype.slice.call(this.files || []);
      this.value = "";
      if(files.length) insertMdImages(files);
    });
  }
  if($("reqDocMdBody")){
    bindFileDrop($("reqDocMdBody"), insertMdImages, { paste: true, pasteTarget: $("reqDocMdCanvas") });
  }
  /* Markdown 预览点图调尺寸：只对可写的 Markdown 文档生效 */
  if($("reqDocMdPreview")){
    $("reqDocMdPreview").addEventListener("click", function(e){
      if(!isMarkdownDoc() || reqDocReadOnly) return;
      var img = e.target && e.target.closest ? e.target.closest("img") : null;
      if(!img || !this.contains(img) || img.closest("a")) return;
      openMdImageSizePanel(img);
    });
  }
  if(!document.body.dataset.reqdocImgPanelBound){
    document.body.dataset.reqdocImgPanelBound = "1";
    document.addEventListener("pointerdown", function(e){
      if(!mdImgPanel || mdImgPanel.hidden) return;
      if(mdImgPanel.contains(e.target)) return;
      /* 点另一张预览图由上面的 click 换锚点，这里不要先关 */
      if(e.target && e.target.closest && e.target.closest("#reqDocMdPreview img")) return;
      closeMdImageSizePanel();
    }, true);
    document.addEventListener("keydown", function(e){
      if((e.key === "Escape" || e.key === "Esc") && mdImgPanel && !mdImgPanel.hidden) closeMdImageSizePanel();
    });
    window.addEventListener("resize", closeMdImageSizePanel);
    /* 浮条是 fixed 定位：任意区域滚动后锚点就偏了，直接收掉 */
    document.addEventListener("scroll", closeMdImageSizePanel, true);
  }
  /* 编辑页查找替换：输入即扫、Enter 下一处 / Shift+Enter 上一处、替换框 Enter 替换当前 */
  (function(){
    var bar = $("reqFindBar");
    if(!bar || bar.dataset.reqFindBound) return;
    bar.dataset.reqFindBound = "1";
    bar.addEventListener("click", function(e){
      var b = e.target.closest("[data-req-find]");
      if(!b || b.disabled) return;
      var act = b.dataset.reqFind;
      if(act === "close") closeReqFind();
      else if(act === "prev") reqStepFind(-1);
      else if(act === "next") reqStepFind(1);
      else if(act === "repl") reqReplaceHit();
      else if(act === "replall") reqReplaceAll();
    });
    var fi = $("reqFindInput");
    if(fi){
      fi.addEventListener("input", function(){ reqRunFind(fi.value); });
      fi.addEventListener("keydown", function(e){
        if(e.key === "Enter"){ e.preventDefault(); reqStepFind(e.shiftKey ? -1 : 1); }
        else if(e.key === "Escape"){ e.preventDefault(); closeReqFind(); }
      });
    }
    var fr = $("reqFindRepl");
    if(fr){
      fr.addEventListener("keydown", function(e){
        if(e.key === "Enter"){ e.preventDefault(); reqReplaceHit(); }
        else if(e.key === "Escape"){ e.preventDefault(); closeReqFind(); }
      });
    }
  })();
  bindMdScrollSync();
  if($("reqDocAddTask")) $("reqDocAddTask").addEventListener("click", createReqDocTask);
  if($("reqDocTaskList")) $("reqDocTaskList").addEventListener("click", function(e){
    var task = e.target.closest("[data-reqdoc-task]");
    if(task) openTaskById(task.dataset.reqdocTask);
    var retry = e.target.closest("[data-empty-action]");
    if(retry && editingDocId) loadReqDocTasks(editingDocId);
  });
  if($("reqDocDemandList")) $("reqDocDemandList").addEventListener("click", function(e){
    var dem = e.target.closest("[data-doc-demand]");
    if(dem) openDemandDetailByIdLazy(dem.dataset.docDemand);
  });

  /* 大纲：工具条上的「大纲」按钮开关；面板标题栏的折叠按钮收起 */
  if($("reqDocTocToggle")){
    $("reqDocTocToggle").addEventListener("click", function(){
      var page = $("reqDocEditPage");
      setTocVisible(page ? page.classList.contains("no-toc") : true);
    });
  }
  /* 折叠按钮：收起大纲；再打开点工具条上的「大纲」按钮 */
  if($("reqDocTocFold")) $("reqDocTocFold").addEventListener("click", function(){ setTocVisible(false); });

  /* 信息分区折叠：关联需求 / 关联工作项 / 附件 / 文档评论，状态本地记忆 */
  (function(){
    var KEY = REQ_DOC_SEC_FOLD_KEY;
    function readState(){
      try{
        var s = JSON.parse(localStorage.getItem(KEY) || "{}");
        return s && typeof s === "object" ? s : {};
      }catch(e){ return {}; }
    }
    function apply(section, folded){
      section.classList.toggle("folded", folded);
      var btn = section.querySelector(".reqdoc-sec-fold");
      if(btn) btn.setAttribute("aria-expanded", String(!folded));
    }
    var state = readState();
    document.querySelectorAll("#reqDocEditPage section[data-sec]").forEach(function(section){
      var key = section.getAttribute("data-sec");
      apply(section, state[key] === true);
      var btn = section.querySelector(".reqdoc-sec-fold");
      if(!btn) return;
      btn.addEventListener("click", function(){
        var folded = !section.classList.contains("folded");
        apply(section, folded);
        var s = readState();
        s[key] = folded;
        try{ localStorage.setItem(KEY, JSON.stringify(s)); }catch(e){ /* 存不下就不记 */ }
      });
    });
  })();
  if($("reqDocTocBody")){
    $("reqDocTocBody").addEventListener("click", function(e){
      var f = e.target.closest("[data-toc-fold]");
      if(f){
        e.preventDefault(); e.stopPropagation();
        tocCollapsed[f.dataset.tocFold] = !tocCollapsed[f.dataset.tocFold];
        renderToc();
        return;
      }
      var g = e.target.closest("[data-toc-go]");
      if(g){ e.preventDefault(); scrollToToc(g.dataset.tocGo); }
    });
  }
  window.addEventListener("scroll", function(){ refreshTocActive(); }, { passive: true });
  window.addEventListener("resize", function(){ refreshTocActive(); });
  if($("reqDocSearch")){
    var reqDocSearchTimer = null;
    $("reqDocSearch").addEventListener("input", function(){
      clearTimeout(reqDocSearchTimer);
      reqDocSearchTimer = setTimeout(function(){
        reqDocKeyword = ($("reqDocSearch").value || "").trim();
        fetchReqDocs(reqDocKeyword);
      }, 280);
    });
  }
  /* 目录内搜索：只筛左侧树、不发接口；输入框不重建，防抖后按词重绘 */
  if($("reqDocTreeSearch")){
    var rspInput = $("reqDocTreeSearch");
    var rspSearchTimer = null;
    rspInput.addEventListener("input", function(){
      clearTimeout(rspSearchTimer);
      rspSearchTimer = setTimeout(function(){
        rspTreeQ = rspInput.value.trim().toLowerCase();
        renderReqDocSplit();
      }, 120);
    });
    rspInput.addEventListener("keydown", function(e){
      if(e.key === "Escape"){
        e.preventDefault();
        /* Esc 优先清词；空词时退出输入，避免误触上层「关闭阅读器」的 Esc 链路 */
        e.stopPropagation();
        if(rspTreeQ || rspInput.value) rspClearSearch();
        else rspInput.blur();
        return;
      }
      if(e.key === "Enter"){
        e.preventDefault();
        var firstId = rspFirstDocId(rspSearchView);
        if(firstId){ loadReqDocSplitDoc(firstId); rspInput.blur(); }
      }
    });
    var rspWrap = $("reqDocTreeSearchWrap");
    if(rspWrap) rspWrap.addEventListener("click", function(e){
      if(e.target.closest("[data-rsp-search-clear]")){ e.preventDefault(); rspClearSearch(); }
    });
  }
  /* 「/」聚焦目录搜索：阅读态、焦点不在输入控件内；大纲页签会先切回目录 */
  document.addEventListener("keydown", function(e){
    if(e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if(activeView !== "requirements" || isReqDocEditorOpen()) return;
    var t = e.target;
    if(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    var input = $("reqDocTreeSearch");
    if(!input || !input.offsetParent) return;
    if(rspTab !== "tree") setRspTab("tree");
    e.preventDefault();
    input.focus();
    try{ input.select(); }catch(err){ /* noop */ }
  });
  if($("iReq")) $("iReq").addEventListener("change", function(){ populateReqDocSelect(""); });

  /* 侧栏/路由切换：编辑页有未保存正文时先确认，保存或放弃后再继续跳转 */
  window.addEventListener("ds:before-route", function(e){
    if(activeView !== "requirements" || !isReqDocEditing()) return;
    e.preventDefault();
    tryCloseReqDocEditor(e.detail && e.detail.to);
  });
  /* 刷新/关闭标签页：正文有未提交修改时先落本机草稿，再用浏览器原生确认兜底 */
  window.addEventListener("beforeunload", function(e){
    var inlineDirty = !!(rrdInline && rrdInline.dirty);
    if(inlineDirty) rrdInlineWriteDraft();
    if(!inlineDirty && (!isReqDocEditing() || !reqDocDirty)) return;
    e.preventDefault();
    e.returnValue = "";
  });

  /* Esc：先关弹窗，再问是否保存并关闭编辑页 */
  document.addEventListener("keydown", function(e){
    if(e.key !== "Escape" || e.__dsEscHandled) return;
    if($("dlgReqDocClose") && $("dlgReqDocClose").classList.contains("open")){ closeReqDocCloseDialog(); return; }
    if($("dlgNewReqDoc") && $("dlgNewReqDoc").classList.contains("open")){ closeNewReqDocDialog(); return; }
    if(activeView === "dochistory"){ backFromDocHistory(); return; }
    if($("dlgReqDocShare") && $("dlgReqDocShare").classList.contains("open")){ UI.closeModal($("dlgReqDocShare")); return; }
    if($("dlgReqRefPick") && $("dlgReqRefPick").classList.contains("open")){ UI.closeModal($("dlgReqRefPick")); return; }
    if($("dlgReqDocTrash") && $("dlgReqDocTrash").classList.contains("open")){ UI.closeModal($("dlgReqDocTrash")); return; }
    if($("rrdFindBar") && !$("rrdFindBar").hidden){ closeRrdFind(); return; }
    if($("reqFindBar") && !$("reqFindBar").hidden){ closeReqFind(); return; }
    /* 评论抽屉排在弹窗/查找条之后：Esc 先关更上层的浮层，再收起抽屉，最后才是退出编辑页 */
    if(reqDocCommentsOpen){ setReqDocCommentsOpen(false); return; }
    if(activeView === "requirements" && $("reqDocEditPage") && !$("reqDocEditPage").hidden){ tryCloseReqDocEditor(); }
  });

  /* Ctrl/Cmd+F：编辑页打开时走编辑页查找替换，不弹浏览器原生查找条 */
  document.addEventListener("keydown", function(e){
    if(!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if(String(e.key).toLowerCase() !== "f") return;
    if(activeView !== "requirements" || !isReqDocEditorOpen()) return;
    var t = e.target;
    if(!t || !t.closest || !t.closest("#reqDocEditPage")) return;
    e.preventDefault();
    openReqFind();
  });

  /* Ctrl/Cmd+K：插入站内引用（仅富文本 / Markdown；表格自带超链接，在线文档无链接能力） */
  document.addEventListener("keydown", function(e){
    if(!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if(String(e.key).toLowerCase() !== "k") return;
    if(activeView !== "requirements" || !isReqDocEditorOpen()) return;
    if(isUniverDoc() || isSheetDoc()) return;
    var t = e.target;
    if(!t || !t.closest || !t.closest("#reqDocEditPage")) return;
    e.preventDefault();
    openReqRefPicker();
  });

  /* Ctrl/Cmd+F：阅读页走文档内查找，不弹浏览器原生查找条 */
  document.addEventListener("keydown", function(e){
    if(!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if(String(e.key).toLowerCase() !== "f") return;
    if(activeView !== "requirements" || isReqDocEditorOpen()) return;
    var t = e.target;
    if(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)){
      /* 单一可编辑面正文本身就是 contentEditable：Ctrl+F 仍打开站内查找条 */
      if(!(t.isContentEditable && t.closest && t.closest("#reqDocReaderBody"))) return;
    }
    /* 查找条默认 hidden，不能用它自身的可见性判断阅读态；以阅读正文是否在显示为准 */
    var bar = $("rrdFindBar"), body = $("reqDocReaderBody");
    if(!bar || !body || !body.offsetParent) return;
    e.preventDefault();
    openRrdFind();
  });

  /* 历史版本对比：n / p 在差异之间跳转（输入控件内不拦截） */
  document.addEventListener("keydown", function(e){
    if(e.metaKey || e.ctrlKey || e.altKey) return;
    if(activeView !== "dochistory") return;
    if(reqDocHistoryMode !== "compare") return;
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if(tag === "select" || tag === "input" || tag === "textarea") return;
    if(e.key === "n" || e.key === "N"){ e.preventDefault(); reqDocHistoryJumpHunk(1); }
    else if(e.key === "p" || e.key === "P"){ e.preventDefault(); reqDocHistoryJumpHunk(-1); }
  });

  /* 编辑器改成打开需求时按需加载，这里不再预初始化（首屏省下 2.5 MB） */

  /* Ctrl/Cmd+S 保存（SunEditor 内部会接管键盘，这里在文档级兜住）：
     整页编辑、阅读页就地编辑、只读阅读三种状态都要接住，浏览器的「网页另存为」一律不弹。
     用捕获阶段：Vditor 在正文里也可能吞掉键盘事件，冒泡到 document 就晚了 */
  document.addEventListener("keydown", function(e){
    if((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")){
      if(activeView !== "requirements") return;
      var editPage = $("reqDocEditPage");
      if(editPage && !editPage.hidden){
        e.preventDefault();
        saveReqDoc();
        return;
      }
      if(rrdInline){
        e.preventDefault();
        rrdInlineSaveNow();
        return;
      }
      if(document.body.classList.contains("doc-reader-open")){
        e.preventDefault();
        toast("当前是阅读模式，正文没有需要保存的修改", "fs");
      }
    }
  }, true);
})();

function ensureReqDocOptions(keep){
  var seq = rt.taskFormSeq;
  var reqId = $("iReq") ? $("iReq").value : "";
  function stillCurrent(){
    return seq === rt.taskFormSeq && (($("iReq") ? $("iReq").value : "") === reqId);
  }
  var run = function(){ if(stillCurrent()) populateReqDocSelect(keep || ""); };
  if(reqDocsLoaded) run();
  else loadReqDocs().then(run).catch(run);
}
/** 路由后退守卫：需求编辑页有未保存正文 */
function isReqDocEditing(){
  var page = document.getElementById("reqDocEditPage");
  return !!(page && !page.hidden && reqDocDirty);
}
/* ---------- 文档编辑占用租约（P1-4）：软约束，保存仍由乐观锁兜底 ---------- */
var docLeaseState = { docId:"", canEdit:false, mine:false, holder:null, acquiring:false, timer:0, retryTimer:0, dismissed:false };
function docLeaseMe(){ return rt.currentUser && rt.currentUser.id; }
function docLeaseCurrentDoc(docId){
  if(rrdDocDetail && rrdDocDetail.id === docId) return rrdDocDetail;
  return reqDocById(docId) || null;
}
function ensureDocLeaseStyles(){
  if(document.getElementById("docLeaseStyles")) return;
  var st = document.createElement("style");
  st.id = "docLeaseStyles";
  st.textContent =
    ".doc-lease-banner{display:flex;align-items:center;gap:8px;margin:0 0 10px;padding:8px 10px;border:1px solid var(--warning-border);"
    + "border-radius:var(--r-md);background:var(--warning-soft);color:var(--warning-fg);font-size:12.5px;line-height:1.5;}"
    + ".doc-lease-banner .doc-lease-ico{flex:0 0 auto;width:16px;height:16px;border-radius:50%;background:currentColor;color:var(--warning-fg);"
    + "display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;}"
    + ".doc-lease-banner .doc-lease-txt{flex:1 1 auto;min-width:0;}"
    + ".doc-lease-banner .doc-lease-acts{display:flex;align-items:center;gap:6px;flex:0 0 auto;}";
  document.head.appendChild(st);
}
function docLeaseHideBanner(){
  var el = $("docLeaseBanner");
  if(el && el.parentNode) el.parentNode.removeChild(el);
}
function docLeaseShowBanner(docId, holder, opts){
  opts = opts || {};
  ensureDocLeaseStyles();
  var name = (holder && (holder.userName || holder.displayName)) || "他人";
  var doc = docLeaseCurrentDoc(docId);
  var canTake = !!(doc && canEditDocBody(doc));
  var host = null;
  var editPage = $("reqDocEditPage");
  if(editPage && !editPage.hidden && editingDocId === docId) host = editPage;
  else {
    var reader = $("reqDocReader");
    host = reader && reader.querySelector(".rrd-main");
  }
  if(!host) return;
  docLeaseHideBanner();
  var el = document.createElement("div");
  el.id = "docLeaseBanner";
  el.className = "doc-lease-banner";
  el.setAttribute("role", "status");
  el.innerHTML = '<span class="doc-lease-ico" aria-hidden="true">!</span>'
    + '<span class="doc-lease-txt">「' + esc(name) + '」'
    + (opts.taken ? "已接管编辑，你继续保存可能与对方冲突" : "正在编辑这篇文档")
    + (canTake ? "；你可以只读查看或接管编辑" : "")
    + '</span>'
    + '<span class="doc-lease-acts">'
    + (canTake ? '<button class="btn sm soft" type="button" data-doc-lease-takeover>接管编辑</button>' : '')
    + '<button class="btn sm ghost" type="button" data-doc-lease-dismiss>收起</button>'
    + '</span>';
  host.insertBefore(el, host.firstChild);
  el.addEventListener("click", function(e){
    if(e.target.closest("[data-doc-lease-dismiss]")){
      docLeaseState.dismissed = true;
      docLeaseHideBanner();
      return;
    }
    if(e.target.closest("[data-doc-lease-takeover]")) docLeaseTakeover(docId, holder);
  });
}
function docLeaseStopHeartbeat(){
  if(docLeaseState.timer){ clearInterval(docLeaseState.timer); docLeaseState.timer = 0; }
  if(docLeaseState.retryTimer){ clearTimeout(docLeaseState.retryTimer); docLeaseState.retryTimer = 0; }
}
function docLeaseStop(release){
  var id = docLeaseState.docId;
  var mine = docLeaseState.mine;
  docLeaseStopHeartbeat();
  docLeaseHideBanner();
  docLeaseState = { docId:"", canEdit:false, mine:false, holder:null, acquiring:false, timer:0, retryTimer:0, dismissed:false };
  if(release && id && mine){
    API.del("/api/req-docs/" + encodeURIComponent(id) + "/edit-lease").catch(function(){ /* 过期后自动失效 */ });
  }
}
function docLeaseStartHeartbeat(docId){
  docLeaseStopHeartbeat();
  docLeaseState.timer = setInterval(function(){
    if(docLeaseState.docId !== docId || !docLeaseState.mine) return;
    API.post("/api/req-docs/" + encodeURIComponent(docId) + "/edit-lease",
      { clientId: window.DS_CLIENT_ID || "" }).then(function(res){
      if(docLeaseState.docId !== docId) return;
      if(res && res.acquired === false){
        docLeaseState.mine = false;
        docLeaseState.holder = res.holder || docLeaseState.holder;
        docLeaseShowBanner(docId, docLeaseState.holder, { taken:true });
      }
    }).catch(function(){ /* 网络抖动忽略，租约到期前继续重试 */ });
  }, 30000);
}
function docLeaseApplyGranted(docId, res){
  if(docLeaseState.docId !== docId) return;
  docLeaseState.acquiring = false;
  docLeaseState.mine = true;
  docLeaseState.holder = (res && (res.holder || res.lease)) || null;
  docLeaseState.dismissed = false;
  docLeaseHideBanner();
  docLeaseStartHeartbeat(docId);
}
function docLeaseEnsure(docId, doc){
  if(!docId) return;
  if(doc){
    var can = canEditDocBody(doc);
    if(docLeaseState.docId === docId && docLeaseState.canEdit === can && (docLeaseState.mine || docLeaseState.acquiring)) return;
    if(docLeaseState.docId && docLeaseState.docId !== docId) docLeaseStop(true);
    if(docLeaseState.docId === docId && !can && docLeaseState.mine) docLeaseStop(true);
    docLeaseState.docId = docId;
    docLeaseState.canEdit = can;
  } else if(!docLeaseState.canEdit) return;
  if(!docLeaseState.canEdit) return;
  if(docLeaseState.acquiring) return;
  if(docLeaseState.docId !== docId){
    if(docLeaseState.docId) docLeaseStop(true);
    docLeaseState.docId = docId;
  }
  docLeaseState.acquiring = true;
  API.post("/api/req-docs/" + encodeURIComponent(docId) + "/edit-lease",
    { clientId: window.DS_CLIENT_ID || "" }).then(function(res){
    if(docLeaseState.docId !== docId) return;
    if(res && res.acquired){
      docLeaseApplyGranted(docId, res);
      return;
    }
    docLeaseState.acquiring = false;
    docLeaseState.mine = false;
    docLeaseState.holder = (res && res.holder) || null;
    if(!docLeaseState.dismissed) docLeaseShowBanner(docId, docLeaseState.holder, {});
    if(!docLeaseState.retryTimer){
      docLeaseState.retryTimer = setTimeout(function(){
        docLeaseState.retryTimer = 0;
        if(docLeaseState.docId === docId && !docLeaseState.mine && !docLeaseState.acquiring) docLeaseEnsure(docId, null);
      }, 30000);
    }
  }).catch(function(){
    if(docLeaseState.docId === docId) docLeaseState.acquiring = false;
  });
}
/* 只读/未进入编辑时查询占用状态（不申请租约）：他人正在编辑就给出只读提示与接管入口 */
function docLeasePeek(docId, doc){
  if(!docId) return;
  if(docLeaseState.docId && docLeaseState.docId !== docId) docLeaseStop(true);
  API.get("/api/req-docs/" + encodeURIComponent(docId) + "/edit-lease").then(function(res){
    if(!res || !res.active || !res.holder) return;
    var stillOpen = (editingDocId === docId) || (splitDocId === docId && rrdDocDetail && rrdDocDetail.id === docId);
    if(!stillOpen) return;
    var me = docLeaseMe();
    if(res.mine || (me && res.holder.userId && String(res.holder.userId) === String(me))) return;
    if(docLeaseState.mine) return;
    docLeaseState.docId = docId;
    docLeaseState.canEdit = !!(doc && canEditDocBody(doc));
    docLeaseState.holder = res.holder;
    docLeaseShowBanner(docId, res.holder, {});
  }).catch(function(){ /* 状态查询失败不影响阅读 */ });
}
function docLeaseTakeover(docId, holder){
  if(!docId) return;
  API.post("/api/req-docs/" + encodeURIComponent(docId) + "/edit-lease/takeover",
    { clientId: window.DS_CLIENT_ID || "" }).then(function(res){
    if(docLeaseState.docId && docLeaseState.docId !== docId) docLeaseStop(true);
    if(!docLeaseState.docId) docLeaseState.docId = docId;
    docLeaseState.canEdit = true;
    if(res && res.acquired){
      docLeaseApplyGranted(docId, res);
      toast("已接管编辑", "fs");
    }else{
      docLeaseState.holder = (res && res.holder) || holder;
      docLeaseShowBanner(docId, docLeaseState.holder, {});
      toast((res && res.message) || "接管失败，请稍后重试", "warn");
    }
  }).catch(function(ex){ toast(ex.message || "接管失败", "bad"); });
}
/* SSE doclease：只回应当前打开的文档；他人占用时提示并允许接管，释放时收起提示 */
function notifyDocLease(docId, info){
  if(!docId || !info) return;
  var open = (editingDocId === docId) || (splitDocId === docId && rrdDocDetail && rrdDocDetail.id === docId);
  if(!open && docLeaseState.docId !== docId) return;
  var me = docLeaseMe();
  if(info.holderId && me && String(info.holderId) === String(me)) return;
  if(info.state === "released"){
    if(!docLeaseState.mine && (!docLeaseState.holder || String(docLeaseState.holder.userId) === String(info.holderId))){
      docLeaseState.holder = null;
      docLeaseHideBanner();
    }
    return;
  }
  if(info.state !== "editing") return;
  docLeaseState.mine = false;
  docLeaseState.acquiring = false;
  docLeaseState.holder = { userId: info.holderId, userName: info.holderName, expiresAt: info.expiresAt };
  docLeaseState.dismissed = false;
  docLeaseShowBanner(docId, docLeaseState.holder, { taken: !!docLeaseState.timer });
  docLeaseStopHeartbeat();
}
/**
 * SSE：正开着的这篇文档被他人改动。
 * 有未保存修改 → 只提示不覆盖，由用户决定加载对方版本；
 * 没有未保存修改 → 静默重载为最新内容。
 */
function notifyReqDocChanged(docId, actor){
  var who = actor ? ("「" + actor + "」") : "他人";
  if(editingDocId === docId){
    var page = document.getElementById("reqDocEditPage");
    if(page && !page.hidden){
      if(reqDocDirty){
        UI.toastAction("此文档刚被" + who + "修改，你的未保存内容基于旧版本", "查看最新内容", confirmReloadReqDoc, "warn", 12000);
        return;
      }
      openReqDocEditor(editingDocId);
      return;
    }
  }
  /* 新阅读 / live 编辑面：同样给最近编辑提示，不静默冲掉正在输入的内容 */
  if(splitDocId === docId && $("reqDocReader")){
    var dirty = !!(rrdInline && rrdInline.id === docId
      && (rrdInline.dirty || rrdInline.saving || rrdInline.conflict || rrdInline.restored));
    var reloadFresh = function(){
      if(splitDocId !== docId) return;
      if(rrdInline && rrdInline.id === docId){
        rrdInlineClearDraft(docId);
        rrdInlineExit(false, true);
      }
      loadReqDocSplitDoc(docId);
    };
    if(dirty){
      UI.toastAction("此文档刚被" + who + "修改，你的未保存内容基于旧版本", "查看最新内容", function(){
        if(!rrdInline || rrdInline.id !== docId) return;
        UI.showConfirm({
          title: "加载最新内容",
          msg: "服务器上已有他人保存的新版本。加载最新内容会放弃你本机这次未提交的修改（草稿也会删除）；暂不加载则保留本机内容。",
          okText: "加载最新内容", cancelText: "暂不加载"
        }).then(function(ok){ if(ok) reloadFresh(); });
      }, "warn", 12000);
      return;
    }
    UI.toastAction("文档刚被" + who + "修改", "查看最新内容", reloadFresh, "info", 10000);
  }
}

/* 助手上下文：当前打开的需求文档（阅读页取 splitDocId，编辑页取 editingDocId） */
function aiContextDoc(){
  if(editingDocId) return editingDocId;
  if(reqDocReadMode() && splitDocId) return splitDocId;
  return null;
}
/* 评论总结：复用页面评论区的总结卡片；编辑页与阅读页各有一套状态 */
function waitDocCmtSummary(docId, attempt){
  attempt = attempt || 0;
  if(rrdCommentsDocId === docId){ runCmtAiSummary("reader"); return; }
  if(attempt < 25){ setTimeout(function(){ waitDocCmtSummary(docId, attempt + 1); }, 120); return; }
  toast("评论还没加载完成，请稍后再试", "warn");
}
function runDocCommentSummary(src){
  var id = src.docId;
  if(editingDocId === id){ runCmtAiSummary("editor"); return; }
  if(rrdCommentsDocId === id){ runCmtAiSummary("reader"); return; }
  openReqDocComments(id).then(function(ok){
    if(ok === false) return;
    waitDocCmtSummary(id, 0);
  });
}
/* 目录整理：只在编辑页可用；阅读态先切到编辑页，再复用原整理流程与预览确认 */
function waitDocTocEditor(docId, attempt){
  attempt = attempt || 0;
  if(editingDocId === docId){ openReqDocToc(); return; }
  if(attempt < 30){ setTimeout(function(){ waitDocTocEditor(docId, attempt + 1); }, 120); return; }
  toast("文档还没准备好，请稍后再试", "warn");
}
function runDocToc(src){
  var id = src.docId;
  if(editingDocId === id){ openReqDocToc(); return; }
  openReqDocEditor(id);
  waitDocTocEditor(id, 0);
}
/* 过时修订：点击阅读页已有的「AI 修订草稿」入口，勾选确认逻辑保持原样 */
function pollDocStaleButton(docId, attempt){
  attempt = attempt || 0;
  var bar = document.getElementById("rrdStale");
  var btn = bar && bar.querySelector("[data-stale-ai]");
  if(bar && btn && !bar.hidden && bar.getAttribute("data-doc") === docId && !btn.disabled){
    btn.click();
    return;
  }
  if(attempt < 25){ setTimeout(function(){ pollDocStaleButton(docId, attempt + 1); }, 120); return; }
  API.get("/api/req-docs/" + encodeURIComponent(docId) + "/staleness").then(function(stale){
    if(stale && stale.stale) toast("关联内容有变更，但修订入口还没准备好，请刷新页面后重试", "warn");
    else toast((stale && stale.reason) || "关联内容没有需要修订的变更", "fs");
  }).catch(function(){ toast("暂时无法检查过时内容，请稍后重试", "warn"); });
}
function runDocRefreshAi(src){
  var id = src.docId;
  if(editingDocId === id){
    toast("修订过时内容请在阅读视图使用，保存并退出编辑后再试", "warn");
    return;
  }
  /* 就地编辑期间提示条已隐藏，这里也要拦住直调：它的应用动作会绕过「完成」直接写库 */
  if(rrdInline && rrdInline.id === id){
    toast("修订过时内容请先点「完成」或「放弃」退出编辑后再试", "warn");
    return;
  }
  if(splitDocId === id){ pollDocStaleButton(id, 0); return; }
  openReqDocSection(id, -1).then(function(ok){
    if(ok === false) return;
    pollDocStaleButton(id, 0);
  });
}

/* 跨文档检索：关键词由用户补完，走助手同一套只读检索链路（回答带文档与章节引用） */
function searchDocsAcrossProject(){
  import("../core/assistant.js").then(function(a){
    if(!a.isAssistantEnabled()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
    a.openAssistantWith("跨文档检索：", { replace: true });
  }).catch(function(){});
}

/* 助手动作卡执行文档能力：定位文档后走与页面按钮完全相同的链路（进度弹窗 → 草稿勾选 → 确认落库） */
function runDocAiCapability(capId, docId, question){
  var id = docId || aiContextDoc();
  if(!id){ toast("请先打开需求文档", "warn"); return false; }
  var src = null;
  if(editingDocId === id) src = reqDocEditAiSrc();
  else if(splitDocId === id) src = reqDocReaderSrc();
  if(!src){
    var doc = reqDocById(id) || {};
    src = { mode: "read", docId: id, title: reqDocNameById(id), reqId: doc.reqId, docType: doc.docType };
  }
  if(capId === "reqdoc.summary") openAiDocInsight(src, "summary", true);
  else if(capId === "reqdoc.ask") openAiDocInsight(src, "ask", false, question);
  else if(capId === "reqdoc.testcases") runAiCaseGen(src);
  else if(capId === "reqdoc.audit") runAiAudit(src);
  else if(capId === "reqdoc.comment_summary") runDocCommentSummary(src);
  else if(capId === "reqdoc.toc") runDocToc(src);
  else if(capId === "reqdoc.refresh") runDocRefreshAi(src);
  else runAiSplit(src);
  return true;
}

export { aiBtnBusy, aiContextDoc, aiErrMsg, aiUsageText, ensureReqDocOptions, enterDocHistoryView, enterRequirementsView, isReqDocEditing, loadReqDocs, markReqDocListStale, notifyDocLease, notifyReqDocChanged, openNewReqDocDialog, openReqDocAndJump, openReqDocComments, openReqDocInNewTab, openReqDocSection, populateReqDocSelect, refreshDocHistoryFromHash, refreshReqDocFromHash, refreshReqDocListIfOpen, refreshReqDocTasksIfOpen, reqDocDirty, reqDocList, reqDocNameById, reqDocStatusLabel, reqDocsError, reqDocsLoaded, runDocAiCapability, setReqDocProjectFilter, tryCloseReqDocEditor };
