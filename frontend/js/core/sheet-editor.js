/* core/sheet-editor · Univer 电子表格文档编辑器/阅读器（vendor 懒加载，含筛选/排序/条件格式/数据校验/超链接/查找替换） */

import { API } from "./api.js";
import { esc, toast, copyToClipboard } from "./ui.js";
import { createSheetMention } from "./sheet-mention.js";
import { openAttPreview, copyImageElement } from "./att-preview.js";
/* doc-editor 约 215KB，只有「查找替换」用得到：静态引入会让所有挂表格的页面
   （含文档目录）陪它一起下载编译，改为点开查找时再加载 */
import { uiScriptUrl } from "./univer-ui-patch.js";
import { sheetSnapshotText, sheetSnapshotToHtml } from "../lib/snapshot-text.js";
export { sheetSnapshotText, sheetSnapshotToHtml };

var VENDOR_BASE = API.url("/vendor/univer/");

var CSS_FILES = [
  "css/design.css", "css/ui.css", "css/docs-ui.css",
  "css/sheets-ui.css", "css/sheets-formula-ui.css", "css/sheets-numfmt-ui.css",
  "css/sheets-filter-ui.css", "css/sheets-sort-ui.css",
  "css/sheets-conditional-formatting-ui.css", "css/sheets-data-validation-ui.css",
  "css/sheets-hyper-link-ui.css", "css/drawing-ui.css",
  "css/docs-drawing-ui.css", "css/sheets-drawing-ui.css"
];

/* 依赖顺序与官方 UMD 示例一致；ok 用来判断上一个模块是否已由文档编辑器/附件预览加载过 */
var SCRIPTS = [
  ["react.min.js", function(){ return !!window.React; }],
  ["react-dom.min.js", function(){ return !!window.ReactDOM; }],
  ["rxjs.umd.min.js", function(){ return !!window.rxjs; }],
  ["redi.js", function(){ return !!window["@wendellhu/redi"]; }],
  ["redi-react.js", function(){ return !!window["@wendellhu/redi/react-bindings"]; }],
  ["themes.js", function(){ return !!window.UniverThemes; }],
  ["protocol.js", function(){ return !!window.UniverProtocol; }],
  ["core.js", function(){ return !!window.UniverCore; }],
  ["network.js", function(){ return !!window.UniverNetwork; }],
  ["rpc.js", function(){ return !!window.UniverRpc; }],
  ["design.js", function(){ return !!window.UniverDesign; }],
  ["engine-render.js", function(){ return !!window.UniverEngineRender; }],
  ["engine-formula.js", function(){ return !!window.UniverEngineFormula; }],
  ["drawing.js", function(){ return !!window.UniverDrawing; }],
  ["telemetry.js", function(){ return !!window.UniverTelemetry; }],
  ["ui.js", function(){ return !!window.UniverUi; }],
  ["drawing-ui.js", function(){ return !!window.UniverDrawingUi; }],
  ["docs.js", function(){ return !!window.UniverDocs; }],
  ["docs-ui.js", function(){ return !!window.UniverDocsUi; }],
  /* sheets-drawing UI 依赖 docs-drawing 插件（正文图片渲染公共层），先于 sheets 系列加载 */
  ["docs-drawing.js", function(){ return !!window.UniverDocsDrawing; }],
  ["sheets.js", function(){ return !!window.UniverSheets; }],
  ["sheets-ui.js", function(){ return !!window.UniverSheetsUi; }],
  ["sheets-formula.js", function(){ return !!window.UniverSheetsFormula; }],
  ["sheets-formula-ui.js", function(){ return !!window.UniverSheetsFormulaUi; }],
  ["sheets-numfmt.js", function(){ return !!window.UniverSheetsNumfmt; }],
  ["sheets-numfmt-ui.js", function(){ return !!window.UniverSheetsNumfmtUi; }],
  ["sheets-filter.js", function(){ return !!window.UniverSheetsFilter; }],
  ["sheets-filter-ui.js", function(){ return !!window.UniverSheetsFilterUi; }],
  ["sheets-sort.js", function(){ return !!window.UniverSheetsSort; }],
  ["sheets-sort-ui.js", function(){ return !!window.UniverSheetsSortUi; }],
  ["sheets-conditional-formatting.js", function(){ return !!window.UniverSheetsConditionalFormatting; }],
  ["sheets-conditional-formatting-ui.js", function(){ return !!window.UniverSheetsConditionalFormattingUi; }],
  ["data-validation.js", function(){ return !!window.UniverDataValidation; }],
  ["sheets-data-validation.js", function(){ return !!window.UniverSheetsDataValidation; }],
  ["sheets-data-validation-ui.js", function(){ return !!window.UniverSheetsDataValidationUi; }],
  ["sheets-hyper-link.js", function(){ return !!window.UniverSheetsHyperLink; }],
  ["sheets-hyper-link-ui.js", function(){ return !!window.UniverSheetsHyperLinkUi; }],
  ["find-replace.js", function(){ return !!window.UniverFindReplace; }],
  ["sheets-find-replace.js", function(){ return !!window.UniverSheetsFindReplace; }],
  /* 表格浮动图 / 单元格图（含剪贴板粘贴）：1.3.1 补齐了 1.3.0 包内缺失的核心 UMD */
  ["sheets-drawing.js", function(){ return !!window.UniverSheetsDrawing; }],
  ["sheets-drawing-ui.js", function(){ return !!window.UniverSheetsDrawingUi; }],
  ["facade/core.js", function(){ return !!(window.UniverCoreFacade && window.UniverCoreFacade.FUniver); }],
  ["facade/engine-formula.js", function(){ return !!window.UniverEngineFormulaFacade; }],
  /* 这四个包只扩展已有的 facade，没有独立全局名：用 sheets-ui facade 判断是否已由附件预览加载过 */
  ["facade/ui.js", function(){ return !!window.UniverSheetsUiFacade; }],
  ["facade/docs.js", function(){ return !!window.UniverDocsFacade; }],
  ["facade/docs-ui.js", function(){ return !!(window.UniverDocsFacade && window.UniverDocsUi); }],
  ["facade/sheets.js", function(){ return !!window.UniverSheetsFacade; }],
  ["facade/sheets-ui.js", function(){ return !!window.UniverSheetsUiFacade; }],
  ["facade/sheets-formula.js", function(){ return !!window.UniverSheetsUiFacade; }],
  ["facade/sheets-numfmt.js", function(){ return !!window.UniverSheetsUiFacade; }],
  ["locale/design.js", function(){ return !!window.UniverDesignZhCN; }],
  ["locale/ui.js", function(){ return !!window.UniverUiZhCN; }],
  ["locale/sheets.js", function(){ return !!window.UniverSheetsZhCN; }],
  ["locale/sheets-ui.js", function(){ return !!window.UniverSheetsUiZhCN; }],
  ["locale/docs-ui.js", function(){ return !!window.UniverDocsUiZhCN; }],
  ["locale/drawing-ui.js", function(){ return !!window.UniverDrawingUiZhCN; }],
  ["locale/sheets-formula-ui.js", function(){ return !!window.UniverSheetsFormulaUiZhCN; }],
  ["locale/sheets-numfmt-ui.js", function(){ return !!window.UniverSheetsNumfmtUiZhCN; }],
  ["locale/sheets-filter.js", function(){ return !!window.UniverSheetsFilterZhCN; }],
  ["locale/sheets-filter-ui.js", function(){ return !!window.UniverSheetsFilterUiZhCN; }],
  ["locale/sheets-sort-ui.js", function(){ return !!window.UniverSheetsSortUiZhCN; }],
  ["locale/sheets-conditional-formatting.js", function(){ return !!window.UniverSheetsConditionalFormattingZhCN; }],
  ["locale/sheets-conditional-formatting-ui.js", function(){ return !!window.UniverSheetsConditionalFormattingUiZhCN; }],
  ["locale/data-validation.js", function(){ return !!window.UniverDataValidationZhCN; }],
  ["locale/sheets-data-validation.js", function(){ return !!window.UniverSheetsDataValidationZhCN; }],
  ["locale/sheets-data-validation-ui.js", function(){ return !!window.UniverSheetsDataValidationUiZhCN; }],
  ["locale/sheets-hyper-link.js", function(){ return !!window.UniverSheetsHyperLinkZhCN; }],
  ["locale/sheets-hyper-link-ui.js", function(){ return !!window.UniverSheetsHyperLinkUiZhCN; }],
  ["locale/sheets-drawing-ui.js", function(){ return !!window.UniverSheetsDrawingUiZhCN; }],
  ["locale/find-replace.js", function(){ return !!window.UniverFindReplaceZhCN; }]
];

var vendorPromise = null;
var hostSeq = 0;

function loadTag(tag, url){
  return new Promise(function(resolve, reject){
    var el = document.createElement(tag);
    if(tag === "link"){ el.rel = "stylesheet"; el.href = url; }
    else el.src = url;
    el.onload = function(){ resolve(); };
    el.onerror = function(){ reject(new Error("加载失败：" + url)); };
    document.head.appendChild(el);
  });
}

function ensureVendor(){
  if(vendorPromise) return vendorPromise;
  var chain = Promise.resolve();
  CSS_FILES.forEach(function(f){ chain = chain.then(function(){ return loadTag("link", VENDOR_BASE + f); }); });
  SCRIPTS.forEach(function(item){
    chain = chain.then(function(){
      if(item[1]()) return null;
      var load = item[0] === "ui.js"
        ? uiScriptUrl(VENDOR_BASE).then(function(url){ return loadTag("script", url); })
        : loadTag("script", VENDOR_BASE + item[0]);
      return load.then(function(){
        /* React 18 UMD 不暴露 jsx/jsxs，Univer UMD 需要，用 createElement 桥接 */
        if(window.React && !window.React.jsx){
          window.React.jsx = function(type, props, key){
            return React.createElement(type, key === undefined ? props : Object.assign({}, props, { key: key }));
          };
          window.React.jsxs = window.React.jsx;
        }
      });
    });
  });
  vendorPromise = chain.catch(function(ex){ vendorPromise = null; throw ex; });
  return vendorPromise;
}

function localePack(){
  var U = window.UniverCore;
  var packs = [
    window.UniverDesignZhCN, window.UniverUiZhCN, window.UniverSheetsZhCN, window.UniverSheetsUiZhCN,
    window.UniverDocsUiZhCN, window.UniverDrawingUiZhCN, window.UniverSheetsFormulaUiZhCN,
    window.UniverSheetsNumfmtUiZhCN,
    window.UniverSheetsFilterZhCN, window.UniverSheetsFilterUiZhCN, window.UniverSheetsSortUiZhCN,
    window.UniverSheetsConditionalFormattingZhCN, window.UniverSheetsConditionalFormattingUiZhCN,
    window.UniverDataValidationZhCN, window.UniverSheetsDataValidationZhCN,
    window.UniverSheetsDataValidationUiZhCN, window.UniverSheetsHyperLinkZhCN,
    window.UniverSheetsHyperLinkUiZhCN, window.UniverSheetsDrawingUiZhCN,
    window.UniverFindReplaceZhCN
  ].filter(Boolean);
  var zh = {};
  zh[U.LocaleType.ZH_CN] = U.mergeLocales.apply(U, packs);
  return zh;
}

function registerPlugin(univer, pkg, cls){
  if(!pkg || !pkg[cls]) return;
  univer.registerPlugin(pkg[cls]);
}

function createUniver(hostId, opts){
  var U = window.UniverCore;
  var univer = new U.Univer({ locale: U.LocaleType.ZH_CN, locales: localePack() });
  univer.registerPlugin(window.UniverEngineRender.UniverRenderEnginePlugin);
  univer.registerPlugin(window.UniverEngineFormula.UniverFormulaEnginePlugin);
  /* 只读阅读态不渲染头部（工具条/公式栏）：样式里给 header 加 display:none
     会把表格画布压成 0 高，网格一片空白 */
  var uiConfig = { container: hostId };
  if(opts && opts.readOnly) uiConfig.header = false;
  univer.registerPlugin(window.UniverUi.UniverUIPlugin, uiConfig);
  /* 图片（粘贴/插入）走 drawing 服务：sheets-drawing 依赖 UniverDrawingPlugin，
     UI 插件又依赖 drawing-ui / docs-drawing，按依赖顺序注册 */
  registerPlugin(univer, window.UniverDrawing, "UniverDrawingPlugin");
  registerPlugin(univer, window.UniverDrawingUi, "UniverDrawingUIPlugin");
  univer.registerPlugin(window.UniverDocs.UniverDocsPlugin);
  univer.registerPlugin(window.UniverDocsUi.UniverDocsUIPlugin);
  registerPlugin(univer, window.UniverDocsDrawing, "UniverDocsDrawingPlugin");
  univer.registerPlugin(window.UniverSheets.UniverSheetsPlugin);
  univer.registerPlugin(window.UniverSheetsUi.UniverSheetsUIPlugin);
  registerPlugin(univer, window.UniverSheetsDrawing, "UniverSheetsDrawingPlugin");
  registerPlugin(univer, window.UniverSheetsDrawingUi, "UniverSheetsDrawingUIPlugin");
  univer.registerPlugin(window.UniverSheetsFormula.UniverSheetsFormulaPlugin, {
    initialFormulaComputing: window.UniverSheetsFormula.CalculationMode.FORCED
  });
  univer.registerPlugin(window.UniverSheetsFormulaUi.UniverSheetsFormulaUIPlugin);
  univer.registerPlugin(window.UniverSheetsNumfmt.UniverSheetsNumfmtPlugin);
  univer.registerPlugin(window.UniverSheetsNumfmtUi.UniverSheetsNumfmtUIPlugin);
  /* 筛选 → 排序 → 条件格式 → 数据校验 → 超链接 → 查找替换，UI 包必须跟在对应功能包后面 */
  registerPlugin(univer, window.UniverSheetsFilter, "UniverSheetsFilterPlugin");
  registerPlugin(univer, window.UniverSheetsFilterUi, "UniverSheetsFilterUIPlugin");
  registerPlugin(univer, window.UniverSheetsSort, "UniverSheetsSortPlugin");
  registerPlugin(univer, window.UniverSheetsSortUi, "UniverSheetsSortUIPlugin");
  registerPlugin(univer, window.UniverSheetsConditionalFormatting, "UniverSheetsConditionalFormattingPlugin");
  registerPlugin(univer, window.UniverSheetsConditionalFormattingUi, "UniverSheetsConditionalFormattingUIPlugin");
  registerPlugin(univer, window.UniverDataValidation, "UniverDataValidationPlugin");
  registerPlugin(univer, window.UniverSheetsDataValidation, "UniverSheetsDataValidationPlugin");
  registerPlugin(univer, window.UniverSheetsDataValidationUi, "UniverSheetsDataValidationUIPlugin");
  registerPlugin(univer, window.UniverSheetsHyperLink, "UniverSheetsHyperLinkPlugin");
  registerPlugin(univer, window.UniverSheetsHyperLinkUi, "UniverSheetsHyperLinkUIPlugin");
  registerPlugin(univer, window.UniverFindReplace, "UniverFindReplacePlugin");
  registerPlugin(univer, window.UniverSheetsFindReplace, "UniverSheetsFindReplacePlugin");
  return univer;
}

/* 1.3.0 的 FWorkbook 没有 setReadOnly，只读走工作簿权限（viewer / editor） */
function setWorkbookMode(wb, readOnly){
  if(typeof wb.setReadOnly === "function" && typeof wb.setEditable === "function"){
    return readOnly ? wb.setReadOnly() : wb.setEditable();
  }
  var perm = typeof wb.getWorkbookPermission === "function" ? wb.getWorkbookPermission() : null;
  if(!perm || typeof perm.setReadOnly !== "function"){
    throw new Error("当前表格版本不支持只读模式");
  }
  return readOnly ? perm.setReadOnly() : perm.setEditable();
}

/* ---------- 单元格引用（评论/批注锚点）：Sheet1!B3 / 'My Sheet'!B3:C5 ---------- */

function colToName(idx){
  var s = "";
  var n = idx + 1;
  while(n > 0){
    var m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function rangeToA1(range){
  var a = colToName(range.startColumn) + (range.startRow + 1);
  var b = colToName(range.endColumn) + (range.endRow + 1);
  return a === b ? a : a + ":" + b;
}

/* 表名含空白或特殊字符时按 Excel 规则加单引号，否则引用串解析会歧义 */
function quoteSheetName(name){
  var s = String(name || "");
  return /^[A-Za-z0-9_\u4e00-\u9fa5.]+$/.test(s) ? s : "'" + s.replace(/'/g, "''") + "'";
}

/**
 * 解析单元格引用。返回 { sheetName, a1 }；不是单元格引用时返回 null。
 * 供评论侧判断「这条引用能不能定位到单元格」，不依赖 Univer 实例。
 */
export function parseCellRef(ref){
  var s = String(ref || "").trim();
  var bang = s.lastIndexOf("!");
  if(bang <= 0) return null;
  var sheetName = s.slice(0, bang).trim();
  var a1 = s.slice(bang + 1).trim();
  if(sheetName.charAt(0) === "'" && sheetName.charAt(sheetName.length - 1) === "'"){
    sheetName = sheetName.slice(1, -1).replace(/''/g, "'");
  }
  if(!/^[A-Za-z]+[0-9]+(:[A-Za-z]+[0-9]+)?$/.test(a1)) return null;
  return { sheetName: sheetName, a1: a1 };
}

/* ---------- 表格图片预览 / 右键菜单 ---------- */

var SHEET_IMG_MENU_STYLE_ID = "hgSheetImgMenuStyle";
var sheetImgMenuEl = null;
var sheetImgMenuOff = null;

function previewSpecOfImageSrc(src){
  var s = String(src || "");
  if(!s) return null;
  var m = s.match(/\/api\/attachments\/([A-Za-z0-9_-]+)\/(?:download|thumb|preview)/);
  if(m) return { attachment: { id: m[1], filename: "图片.png" } };
  if(/^(?:data:image\/|blob:|https?:\/\/)/i.test(s)) return { src: s, filename: "图片.png" };
  return null;
}

/* 表格内图片（单元格图 / 浮动图）点开大图：站内附件走附件 id，其余按地址显示 */
function openSheetImagePreview(src, scope){
  var spec = previewSpecOfImageSrc(src);
  if(!spec) return false;
  openAttPreview({
    attachment: spec.attachment,
    src: spec.src,
    filename: spec.filename,
    kind: "image",
    scope: scope
  });
  return true;
}

function copySheetImage(src){
  var img = document.createElement("img");
  img.setAttribute("src", src);
  img.setAttribute("alt", "图片.png");
  copyImageElement(img).then(function(mode){
    toast(mode === "url" ? "图片地址已复制" : "图片已复制", "fs");
  }).catch(function(ex){
    toast(ex && ex.message ? ex.message : "复制图片失败", "bad");
  });
}

function ensureSheetImageMenuStyle(){
  if(document.getElementById(SHEET_IMG_MENU_STYLE_ID)) return;
  var st = document.createElement("style");
  st.id = SHEET_IMG_MENU_STYLE_ID;
  st.textContent =
    ".hg-sheet-imgmenu{position:fixed;z-index:420;min-width:148px;padding:4px;border:1px solid var(--border);" +
    "border-radius:var(--r-md);background:var(--surface);box-shadow:var(--shadow-md);}" +
    ".hg-sheet-imgmenu button{display:flex;align-items:center;width:100%;height:30px;padding:0 10px;border:0;" +
    "border-radius:var(--r-xs);background:none;color:var(--text);font:inherit;font-size:12px;text-align:left;cursor:pointer;}" +
    ".hg-sheet-imgmenu button:hover{background:var(--surface-hover);}" +
    ".hg-sheet-imgmenu button.danger{color:var(--danger);}" +
    ".hg-sheet-imgmenu-sep{height:1px;margin:4px 6px;background:var(--border);}";
  document.head.appendChild(st);
}

function closeSheetImageMenu(){
  if(sheetImgMenuOff){ try{ sheetImgMenuOff(); }catch(e){ /* 忽略 */ } sheetImgMenuOff = null; }
  if(sheetImgMenuEl && sheetImgMenuEl.parentNode) sheetImgMenuEl.parentNode.removeChild(sheetImgMenuEl);
  sheetImgMenuEl = null;
}

function openSheetImageMenu(x, y, items){
  closeSheetImageMenu();
  ensureSheetImageMenuStyle();
  var el = document.createElement("div");
  el.className = "hg-sheet-imgmenu";
  el.setAttribute("role", "menu");
  items.forEach(function(it){
    if(it.sep){
      var sep = document.createElement("div");
      sep.className = "hg-sheet-imgmenu-sep";
      el.appendChild(sep);
      return;
    }
    var btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = it.label;
    if(it.danger) btn.className = "danger";
    btn.addEventListener("click", function(){ closeSheetImageMenu(); it.onClick(); });
    el.appendChild(btn);
  });
  el.style.left = "0px";
  el.style.top = "0px";
  document.body.appendChild(el);
  var w = el.offsetWidth, h = el.offsetHeight;
  var vw = window.innerWidth || document.documentElement.clientWidth;
  var vh = window.innerHeight || document.documentElement.clientHeight;
  el.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
  el.style.top = Math.max(8, Math.min(y, vh - h - 8)) + "px";
  sheetImgMenuEl = el;
  var onDown = function(ev){
    if(el && ev.target && el.contains(ev.target)) return;
    closeSheetImageMenu();
  };
  var onKey = function(ev){ if(ev.key === "Escape") closeSheetImageMenu(); };
  var onClose = function(){ closeSheetImageMenu(); };
  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", onClose);
  window.addEventListener("resize", onClose);
  sheetImgMenuOff = function(){
    window.removeEventListener("pointerdown", onDown, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onClose);
    window.removeEventListener("resize", onClose);
  };
}

/**
 * 在 container 内挂载一个 Univer 工作簿视图。
 * opts: { container, snapshot, readOnly, onDirty, mention, onUploadImage, onComment, canComment }
 * mention（可选，仅编辑态）: { canOpen, excludeUserId, loadMembers } —— 单元格内 @提及候选
 * onUploadImage（可选，仅编辑态）: function(file) → Promise<{url}> —— 粘贴图片先上传站内附件
 * onComment（可选，只读态）: function(ref) —— 右键「添加单元格批注」，ref 为 Sheet1!B3 引用
 * canComment（可选）: function() → boolean —— 当前是否允许批注，决定菜单项显隐
 * 返回 handle：getSnapshot/getText/setReadOnly/dispose
 */
export async function openSheetView(opts){
  await ensureVendor();
  var U = window.UniverCore;
  var container = opts.container;
  if(!container) throw new Error("缺少表格容器");
  /* 必须用独立 id：若复用容器自身 id，Univer 的 getElementById 会命中外层容器，
     直接把外层 innerHTML 清空，内层 .univer-sheet-host 包装（含只读类）会被销毁 */
  var hostId = "univerSheetHost" + (++hostSeq);
  container.innerHTML = '<div class="univer-sheet-host' + (opts.readOnly ? " univer-sheet-readonly" : "") + '"></div>';
  var host = container.firstChild;
  host.id = hostId;

  var univer = createUniver(hostId, opts);
  var wb = null;
  try{
    var api = window.UniverCoreFacade.FUniver.newAPI(univer);
    api.createWorkbook(opts.snapshot);
    wb = api.getActiveWorkbook();
    if(!wb) throw new Error("表格初始化失败");
    if(opts.readOnly) await setWorkbookMode(wb, true);
  }catch(ex){
    try{ univer.dispose(); }catch(e){ /* 忽略 */ }
    throw ex;
  }

  /* 表格查找替换 provider 挂在插件的 onSteady，要等约 3 秒才注册；
     提前取一次控制器，让打开表格后立刻能 Ctrl+F（控制器本身幂等） */
  var injector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
  var UC = window.UniverCore;
  var ER = window.UniverEngineRender;
  try{
    var findCtl = window.UniverSheetsFindReplace && window.UniverSheetsFindReplace.SheetsFindReplaceController;
    if(findCtl && injector) injector.get(findCtl);
  }catch(e){ /* 版本差异时退回插件自带的 onSteady 注册 */ }

  /* 粘贴 / 插入图片：默认 saveImage 返回 base64，整张表会被撑大且无法复用附件。
     编辑态把上传入口换成站内附件，快照里只存 URL（与富文本正文图片同口径） */
  if(!opts.readOnly && typeof opts.onUploadImage === "function"){
    try{
      var imageIo = injector && UC && UC.IImageIoService ? injector.get(UC.IImageIoService) : null;
      if(imageIo && typeof imageIo.saveImage === "function"){
        imageIo.saveImage = function(file){
          return Promise.resolve(opts.onUploadImage(file)).then(function(img){
            if(!img || !img.url) throw new Error("图片上传失败");
            return {
              imageId: UC.generateRandomId(6),
              imageSourceType: UC.ImageSourceType.URL,
              source: img.url,
              /* 尺寸测量用同一地址，URL 图片无需再存一份 base64 */
              base64Cache: img.url,
              status: UC.ImageUploadStatusType.SUCCUSS
            };
          });
        };
      }
    }catch(ex){ /* 版本差异：退回编辑器自带的 base64 粘贴 */ }
  }

  function currentRenderUnit(){
    try{
      var rm = injector && ER && ER.IRenderManagerService ? injector.get(ER.IRenderManagerService) : null;
      var is = injector && UC && UC.IUniverInstanceService ? injector.get(UC.IUniverInstanceService) : null;
      if(!rm || !is || !ER || typeof ER.getCurrentTypeOfRenderer !== "function") return null;
      return ER.getCurrentTypeOfRenderer(UC.UniverInstanceType.UNIVER_SHEET, is, rm);
    }catch(e){ return null; }
  }

  /* 命中坐标处的图片：浮动图优先（叠在单元格之上），其次单元格图片 */
  function imageAtEvent(ev){
    if(!ev || !ev.target || ev.target.tagName !== "CANVAS" || !host.contains(ev.target)) return null;
    try{
      var x = ev.offsetX, y = ev.offsetY;
      var ru = currentRenderUnit();
      var scene = ru && ru.scene;
      if(!scene) return null;
      var DSUI = window.UniverSheetsDrawingUi;
      if(DSUI && DSUI.SheetDrawingHitTestService){
        var hitSvc = injector.get(DSUI.SheetDrawingHitTestService);
        var fh = hitSvc && typeof hitSvc.hitTestCurrentSheet === "function" ? hitSvc.hitTestCurrentSheet(x, y) : null;
        var fd = fh && fh.drawing;
        if(fd) return { kind: "float", source: fd.source || "" };
      }
      var skMgr = ru.with && window.UniverSheetsUi && window.UniverSheetsUi.SheetSkeletonManagerService
        ? ru.with(window.UniverSheetsUi.SheetSkeletonManagerService) : null;
      var sk = skMgr && typeof skMgr.getCurrentSkeleton === "function" ? skMgr.getCurrentSkeleton() : null;
      if(!sk) return null;
      var vp = scene.getCoordRelativeToViewport(ER.Vector2.FromArray([x, y]));
      var scroll = scene.getScrollXYInfoByViewport(vp);
      var scale = scene.getAncestorScale();
      var cell = sk.getCellWithCoordByOffset(vp.x, vp.y, scale.scaleX, scale.scaleY, scroll);
      if(!cell) return null;
      var range = cell.isMerged && cell.mergeInfo
        ? { startRow: cell.mergeInfo.startRow, endRow: cell.mergeInfo.endRow,
            startColumn: cell.mergeInfo.startColumn, endColumn: cell.mergeInfo.endColumn }
        : { startRow: cell.actualRow, endRow: cell.actualRow,
            startColumn: cell.actualColumn, endColumn: cell.actualColumn };
      var is = injector.get(UC.IUniverInstanceService);
      var unit = is && is.getCurrentUnitOfType(UC.UniverInstanceType.UNIVER_SHEET);
      var ws = unit && unit.getActiveSheet();
      var raw = ws && typeof ws.getCellRaw === "function" ? ws.getCellRaw(range.startRow, range.startColumn) : null;
      var doc = raw && raw.p;
      if(!doc || !window.UniverSheets || typeof window.UniverSheets.isCellImage !== "function" || !window.UniverSheets.isCellImage(doc)) return null;
      var order = doc.drawingsOrder || [];
      var drawing = order.length && doc.drawings ? doc.drawings[order[0]] : null;
      if(!drawing || !drawing.source) return null;
      return {
        kind: "cell", source: drawing.source,
        unitId: unit.getUnitId(), subUnitId: ws.getSheetId(), range: range
      };
    }catch(e){ return null; }
  }

  var readOnlyNow = !!opts.readOnly;
  var readOnly$ = null;

  /* 主网格视口内的单元格命中（行/列表头、滚动条不算） */
  function gridCellAtEvent(ev){
    if(!ev || !ev.target || ev.target.tagName !== "CANVAS" || !host.contains(ev.target)) return null;
    try{
      var ru = currentRenderUnit();
      var scene = ru && ru.scene;
      if(!scene) return null;
      var vp = scene.getActiveViewportByCoord(ER.Vector2.FromArray([ev.offsetX, ev.offsetY]));
      if(!vp || !vp.viewportKey || vp.viewportKey.indexOf("viewMain") !== 0) return null;
      var skMgr = ru.with && window.UniverSheetsUi && window.UniverSheetsUi.SheetSkeletonManagerService
        ? ru.with(window.UniverSheetsUi.SheetSkeletonManagerService) : null;
      var sk = skMgr && typeof skMgr.getCurrentSkeleton === "function" ? skMgr.getCurrentSkeleton() : null;
      if(!sk) return null;
      var coord = scene.getCoordRelativeToViewport(ER.Vector2.FromArray([ev.offsetX, ev.offsetY]));
      var scroll = scene.getScrollXYInfoByViewport(coord, vp);
      var scale = scene.getAncestorScale();
      var cell = sk.getCellWithCoordByOffset(coord.x, coord.y, scale.scaleX, scale.scaleY, scroll);
      if(!cell) return null;
      return { row: cell.actualRow, col: cell.actualColumn };
    }catch(e){ return null; }
  }

  /* 右键落在现有选区外时先选中该格，与原生命令对选区的预期一致 */
  function ensureCellSelected(cell){
    if(!cell) return;
    try{
      var ws = wb.getActiveSheet();
      if(!ws) return;
      var sel = typeof ws.getSelection === "function" ? ws.getSelection() : null;
      var ar = sel && typeof sel.getActiveRange === "function" ? sel.getActiveRange() : null;
      var r = ar && typeof ar.getRange === "function" ? ar.getRange() : null;
      if(r && cell.row >= r.startRow && cell.row <= r.endRow && cell.col >= r.startColumn && cell.col <= r.endColumn) return;
      var rg = ws.getRange(cell.row, cell.col);
      if(rg && typeof rg.activate === "function") rg.activate();
    }catch(e){ /* 选区更新失败不影响菜单 */ }
  }

  function currentSelectionRef(){
    try{
      var ws = wb.getActiveSheet();
      if(!ws) return null;
      var sel = typeof ws.getSelection === "function" ? ws.getSelection() : null;
      var range = sel && typeof sel.getActiveRange === "function" ? sel.getActiveRange() : null;
      if(!range) return null;
      return quoteSheetName(ws.getSheetName()) + "!" + rangeToA1(range.getRange());
    }catch(ex){ return null; }
  }

  function selectionDisplayText(){
    try{
      var ws = wb.getActiveSheet();
      if(!ws) return "";
      var sel = typeof ws.getSelection === "function" ? ws.getSelection() : null;
      var ar = sel && typeof sel.getActiveRange === "function" ? sel.getActiveRange() : null;
      if(!ar) return "";
      var matrix = typeof ar.getDisplayValues === "function" ? ar.getDisplayValues() : ar.getValues();
      var out = [];
      (matrix || []).forEach(function(row){
        var cells = (row || []).map(function(v){
          if(v == null) return "";
          if(typeof v === "object" && v.body && typeof v.body.dataStream === "string") return v.body.dataStream;
          return String(v);
        });
        while(cells.length && cells[cells.length - 1] === "") cells.pop();
        out.push(cells.join("\t"));
      });
      while(out.length && out[out.length - 1] === "") out.pop();
      return out.join("\n");
    }catch(e){ return ""; }
  }

  function openFindPanel(){
    return import("./doc-editor.js").then(function(m){
      m.focusUniverCanvas(host);
      return m.runUniverCommand(univer, "ui.operation.open-find-dialog");
    });
  }

  /* 只读阅读态的右键菜单：Univer 原生菜单在只读下大多是禁用项，改为自绘精简菜单 */
  function openReadonlyMenu(x, y, hit){
    var items = [];
    if(hit && hit.source){
      var src = hit.source;
      items.push({ label: "查看大图", onClick: function(){ openSheetImagePreview(src, container); } });
      items.push({ label: "复制图片", onClick: function(){ copySheetImage(src); } });
      items.push({ sep: true });
    }
    items.push({
      label: "复制选区文本",
      onClick: function(){
        var text = selectionDisplayText();
        if(!text){ toast("选区没有可复制的文本", "warn"); return; }
        copyToClipboard(text, "已复制选区文本");
      }
    });
    items.push({
      label: "全选",
      onClick: function(){
        try{
          if(cmdService && typeof cmdService.executeCommand === "function"){
            cmdService.executeCommand("sheet.command.select-all", { expandToGapFirst: false, loop: false });
          }
        }catch(e){ /* 命令不可用时不处理 */ }
      }
    });
    items.push({
      label: "查找",
      onClick: function(){
        var p = openFindPanel();
        if(p && typeof p.catch === "function"){
          p.catch(function(){ toast("查找面板打开失败", "bad"); });
        }
      }
    });
    var canComment = typeof opts.onComment === "function"
      && (typeof opts.canComment !== "function" || opts.canComment());
    if(canComment){
      items.push({ sep: true });
      items.push({
        label: "添加单元格批注",
        onClick: function(){
          var ref = currentSelectionRef();
          if(!ref){ toast("未选中单元格", "warn"); return; }
          try{ opts.onComment(ref); }catch(e){ /* 由调用方提示 */ }
        }
      });
    }
    openSheetImageMenu(x, y, items);
  }

  /* 编辑态：把合并/换行/对齐/数字格式/筛选/条件格式/数据校验补进 Univer 原生右键菜单 */
  function installEditContextMenu(){
    try{
      var UI = window.UniverUi;
      var menus = injector && UI && UI.IMenuManagerService ? injector.get(UI.IMenuManagerService) : null;
      if(!menus || typeof menus.mergeMenu !== "function") return;
      var posMain = (UI.ContextMenuPosition && UI.ContextMenuPosition.MAIN_AREA) || "contextMenu.mainArea";
      var groupFormat = (UI.ContextMenuGroup && UI.ContextMenuGroup.FORMAT) || "contextMenu.format";
      var groupData = (UI.ContextMenuGroup && UI.ContextMenuGroup.DATA) || "contextMenu.data";
      var rx = window.rxjs;
      if(rx && typeof rx.BehaviorSubject === "function" && !readOnly$){
        readOnly$ = new rx.BehaviorSubject(readOnlyNow);
      }

      function hiddenWhenReadOnly(item){
        if(readOnly$) item.hidden$ = readOnly$;
        return item;
      }

      function selectionStyleParams(value){
        try{
          var ws = wb.getActiveSheet();
          if(!ws) return null;
          var sel = typeof ws.getSelection === "function" ? ws.getSelection() : null;
          var ar = sel && typeof sel.getActiveRange === "function" ? sel.getActiveRange() : null;
          var r = ar && typeof ar.getRange === "function" ? ar.getRange() : null;
          if(!r) return null;
          var out = {
            unitId: wb.getId(),
            subUnitId: ws.getSheetId(),
            range: {
              startRow: r.startRow, endRow: r.endRow,
              startColumn: r.startColumn, endColumn: r.endColumn,
              rangeType: r.rangeType == null ? 0 : r.rangeType
            }
          };
          if(value !== undefined) out.value = value;
          return out;
        }catch(e){ return null; }
      }

      function buttonCfg(order, key, cmdId, title, paramsFn){
        return {
          order: order,
          menuItemFactory: function(){
            var item = hiddenWhenReadOnly({
              id: key,
              commandId: cmdId,
              type: UI.MenuItemType.BUTTON,
              title: title
            });
            if(paramsFn){
              item.params = function(){
                try{ return paramsFn() || {}; }catch(e){ return {}; }
              };
            }
            return item;
          }
        };
      }

      function submenuCfg(order, key, title, children){
        var cfg = {
          order: order,
          menuItemFactory: function(){
            return hiddenWhenReadOnly({
              id: key,
              type: UI.MenuItemType.SUBITEMS,
              title: title
            });
          }
        };
        Object.keys(children).forEach(function(k){ cfg[k] = children[k]; });
        return cfg;
      }

      var P = "hg.sheet.ctx.";
      var styleValue = function(v){ return function(){ return selectionStyleParams(v); }; };

      var mergeMenuCfg = {};
      mergeMenuCfg[P + "merge.all"] = buttonCfg(0, P + "merge.all", "sheet.command.add-worksheet-merge-all", "全部合并");
      mergeMenuCfg[P + "merge.vertical"] = buttonCfg(1, P + "merge.vertical", "sheet.command.add-worksheet-merge-vertical", "垂直合并");
      mergeMenuCfg[P + "merge.horizontal"] = buttonCfg(2, P + "merge.horizontal", "sheet.command.add-worksheet-merge-horizontal", "水平合并");
      mergeMenuCfg[P + "merge.cancel"] = buttonCfg(3, P + "merge.cancel", "sheet.command.remove-worksheet-merge", "取消合并");

      var halignCfg = {};
      halignCfg[P + "halign.left"] = buttonCfg(0, P + "halign.left", "sheet.command.set-horizontal-text-align", "左对齐", styleValue(1));
      halignCfg[P + "halign.center"] = buttonCfg(1, P + "halign.center", "sheet.command.set-horizontal-text-align", "居中对齐", styleValue(2));
      halignCfg[P + "halign.right"] = buttonCfg(2, P + "halign.right", "sheet.command.set-horizontal-text-align", "右对齐", styleValue(3));

      var valignCfg = {};
      valignCfg[P + "valign.top"] = buttonCfg(0, P + "valign.top", "sheet.command.set-vertical-text-align", "顶部对齐", styleValue(1));
      valignCfg[P + "valign.middle"] = buttonCfg(1, P + "valign.middle", "sheet.command.set-vertical-text-align", "垂直居中", styleValue(2));
      valignCfg[P + "valign.bottom"] = buttonCfg(2, P + "valign.bottom", "sheet.command.set-vertical-text-align", "底部对齐", styleValue(3));

      var cfCfg = {};
      cfCfg[P + "cf.manage"] = buttonCfg(0, P + "cf.manage", "sheet.operation.open.conditional.formatting.panel", "管理规则", function(){ return { value: 2 }; });
      cfCfg[P + "cf.create"] = buttonCfg(1, P + "cf.create", "sheet.operation.open.conditional.formatting.panel", "新建规则", function(){ return { value: 1 }; });
      cfCfg[P + "cf.clear"] = buttonCfg(2, P + "cf.clear", "sheet.operation.open.conditional.formatting.panel", "清除所选区域规则", function(){ return { value: 9 }; });

      var formatCfg = {};
      formatCfg[P + "numfmt"] = buttonCfg(4, P + "numfmt", "sheet.operation.open.numfmt.panel", "数字格式");
      formatCfg[P + "merge"] = submenuCfg(5, P + "merge", "合并单元格", mergeMenuCfg);
      formatCfg[P + "wrap"] = buttonCfg(6, P + "wrap", "sheet.command.set-text-wrap", "自动换行", function(){
        var p = selectionStyleParams();
        if(!p) return null;
        var ws = wb.getActiveSheet();
        var sel = ws && typeof ws.getSelection === "function" ? ws.getSelection() : null;
        var ar = sel && typeof sel.getActiveRange === "function" ? sel.getActiveRange() : null;
        var cur = ar && typeof ar.getWrapStrategy === "function" ? ar.getWrapStrategy() : 1;
        p.value = cur === 3 ? 1 : 3;
        return p;
      });
      formatCfg[P + "halign"] = submenuCfg(7, P + "halign", "水平对齐", halignCfg);
      formatCfg[P + "valign"] = submenuCfg(8, P + "valign", "垂直对齐", valignCfg);

      var dataCfg = {};
      dataCfg[P + "filter"] = buttonCfg(1, P + "filter", "sheet.command.smart-toggle-filter", "筛选");
      dataCfg[P + "filter.clear"] = buttonCfg(2, P + "filter.clear", "sheet.command.remove-sheet-filter", "清除筛选");
      dataCfg[P + "cf"] = submenuCfg(3, P + "cf", "条件格式", cfCfg);
      /* 原生 toggle 命令在 1.3.1 里 open() 后立即判定 isOpen 又关掉；直接走 open 并传非空参数 */
      dataCfg[P + "dv"] = buttonCfg(4, P + "dv", "data-validation.operation.open-validation-panel", "数据校验", function(){ return {}; });

      var patch = {};
      patch[posMain] = {};
      patch[posMain][groupFormat] = formatCfg;
      patch[posMain][groupData] = dataCfg;
      menus.mergeMenu(patch);
    }catch(ex){ /* 版本差异导致菜单结构不兼容时退回原生右键菜单 */ }
  }
  installEditContextMenu();

  /* 粘贴图片默认落为当前单元格的单元格图片（按格宽高等比缩放，行列尺寸变化时随格重排）；
     一次粘贴多张时保留原生浮动图（同一格放不下多张）；工具栏「浮动图片」入口不带 files，仍插浮动图 */
  var pasteCellSub = null;
  var cmdService = injector && UC && UC.ICommandService ? injector.get(UC.ICommandService) : null;
  if(!opts.readOnly && cmdService && typeof cmdService.beforeCommandExecuted === "function"){
    try{
      var DSUI = window.UniverSheetsDrawingUi;
      var floatCmdId = DSUI && DSUI.InsertFloatImageCommand ? DSUI.InsertFloatImageCommand.id : "sheet.command.insert-float-image";
      pasteCellSub = cmdService.beforeCommandExecuted(function(command){
        if(!command || command.id !== floatCmdId) return;
        var params = command.params;
        var files = params && params.files;
        if(!files || files.length !== 1) return;
        var ru = currentRenderUnit();
        var ctrl = ru && DSUI && DSUI.SheetDrawingUpdateController && ru.with
          ? ru.with(DSUI.SheetDrawingUpdateController) : null;
        if(!ctrl || typeof ctrl.insertCellImageByFile !== "function") return;
        params.files = [];
        Promise.resolve(ctrl.insertCellImageByFile(files[0])).catch(function(){ /* 上传失败时 onUploadImage 已提示 */ });
      });
    }catch(ex){ pasteCellSub = null; }
  }

  function onImagePreviewClick(ev){
    if(!readOnlyNow) return;
    var hit = imageAtEvent(ev);
    if(!hit || !openSheetImagePreview(hit.source, container)) return;
    ev.preventDefault();
    ev.stopPropagation();
  }
  function onImagePreviewDblClick(ev){
    if(readOnlyNow) return;
    var hit = imageAtEvent(ev);
    if(!hit || !openSheetImagePreview(hit.source, container)) return;
    /* 拦在画布之前，阻止 Univer 双击进入单元格编辑 */
    ev.preventDefault();
    ev.stopPropagation();
  }
  var pendingCellMenu = null;
  var pendingReadonlyMenu = null;
  function onImagePointerDown(ev){
    if(ev.button !== 2){ pendingCellMenu = null; pendingReadonlyMenu = null; return; }
    if(readOnlyNow){
      var cell = gridCellAtEvent(ev);
      if(!cell){ pendingReadonlyMenu = null; return; }
      /* 只读态：拦下 Univer 原生右键（pointerdown 触发），右键落在选区外先改选该格 */
      pendingReadonlyMenu = { cell: cell, hit: imageAtEvent(ev) };
      ensureCellSelected(cell);
      ev.stopPropagation();
      return;
    }
    pendingReadonlyMenu = null;
    var hit = imageAtEvent(ev);
    if(!hit || hit.kind !== "cell"){ pendingCellMenu = null; return; }
    /* 只截单元格图片：浮动图右键仍交给 Univer 原生菜单（裁剪/翻转/排列/组合等） */
    pendingCellMenu = hit;
    ev.stopPropagation();
  }
  function onImageContextMenu(ev){
    if(readOnlyNow){
      var rmenu = pendingReadonlyMenu;
      pendingReadonlyMenu = null;
      if(!rmenu){
        var rcell = gridCellAtEvent(ev);
        if(!rcell) return;
        ensureCellSelected(rcell);
        rmenu = { cell: rcell, hit: imageAtEvent(ev) };
      }
      ev.preventDefault();
      ev.stopPropagation();
      openReadonlyMenu(ev.clientX, ev.clientY, rmenu.hit);
      return;
    }
    var hit = pendingCellMenu || imageAtEvent(ev);
    pendingCellMenu = null;
    if(!hit || hit.kind !== "cell") return;
    ev.preventDefault();
    ev.stopPropagation();
    var items = [
      { label: "查看大图", onClick: function(){ openSheetImagePreview(hit.source, container); } },
      { label: "复制图片", onClick: function(){ copySheetImage(hit.source); } },
      {
        label: "删除图片", danger: true,
        onClick: function(){
          try{
            if(!cmdService || !window.UniverSheets || !window.UniverSheets.ClearSelectionContentCommand) return;
            cmdService.executeCommand(window.UniverSheets.ClearSelectionContentCommand.id, {
              unitId: hit.unitId, subUnitId: hit.subUnitId, ranges: [hit.range]
            });
          }catch(e){ /* 命令失败时保留单元格内容 */ }
        }
      }
    ];
    openSheetImageMenu(ev.clientX, ev.clientY, items);
  }
  container.addEventListener("click", onImagePreviewClick, true);
  container.addEventListener("dblclick", onImagePreviewDblClick, true);
  container.addEventListener("pointerdown", onImagePointerDown, true);
  container.addEventListener("contextmenu", onImageContextMenu, true);

  var dirtySub = null;
  var dirtyTimer = null;
  var userInputEvents = ["pointerdown", "mousedown", "keydown", "paste", "beforeinput", "input", "compositionend"];
  var noteUserInput = function(){ userTouched = true; };
  /* 挂载期噪声窗口：这段时间内、用户还没碰过表格时，快照变化只更新基线、不置脏。
     Univer 挂载后会跑一批初始化 / 归一化命令（渲染、设快照、补默认值、公式重算），
     旧写法一律置脏，结果是「打开表格文档就自动保存一次」，还会顺手清掉本机草稿。 */
  var MOUNT_NOISE_MS = 30000;
  var mountAt = Date.now();
  var userTouched = false;
  var lastSig = null;
  /* 只比数据层：选区 / 滚动 / 视图状态本来就不进快照，再排除掉也省得将来 save() 带上别的易变字段 */
  function sheetDataSig(){
    try{
      var snap = wb.save();
      var sheets = (snap && snap.sheets) || {};
      /* 1.3.1 的浮动图/背景图存在工作簿 resources（SHEET_DRAWING_PLUGIN 等）里，
         挂在快照顶层而不进单元格数据，漏掉会「贴了图但不置脏」 */
      var parts = [JSON.stringify((snap && snap.styles) || {}), JSON.stringify((snap && snap.resources) || [])];
      Object.keys(sheets).sort().forEach(function(id){
        var s = sheets[id] || {};
        parts.push(id, String(s.name || ""),
          JSON.stringify(s.cellData || {}), JSON.stringify(s.mergeData || {}),
          JSON.stringify(s.rowData || {}), JSON.stringify(s.columnData || {}),
          JSON.stringify(s.freeze || {}),
          /* 浮动图 / 单元格图 / 背景图不在单元格数据里，漏掉会「贴了图但不置脏」 */
          JSON.stringify(s.drawings || {}), JSON.stringify(s.drawingsOrder || []),
          JSON.stringify(s.backgroundImage || null));
      });
      return parts.join("\u0001");
    }catch(e){ return null; }
  }
  if(!opts.readOnly && typeof opts.onDirty === "function"){
    /* 实例本身没有 onCommandExecuted：命令事件在 ICommandService 上，旧写法恒为 undefined（改动不置脏） */
    if(cmdService && typeof cmdService.onCommandExecuted === "function"){
      userInputEvents.forEach(function(ev){ container.addEventListener(ev, noteUserInput, true); });
      lastSig = sheetDataSig();
      dirtySub = cmdService.onCommandExecuted(function(command){
        var id = command && command.id ? String(command.id) : "";
        if(/selection|Selection|cursor|Cursor|focus|Focus|scroll|Scroll|activate|Activate|hover|Hover/.test(id)) return;
        /* 命令是批量来的（一次输入可能触发多条），合并到停顿后再比一次快照 */
        if(dirtyTimer) clearTimeout(dirtyTimer);
        dirtyTimer = setTimeout(function(){
          dirtyTimer = null;
          var sig = sheetDataSig();
          if(sig === null){ opts.onDirty(); return; } /* 取不到快照时保守置脏，不能漏掉真实改动 */
          if(sig === lastSig) return;                  /* 数据没变：挂载 / 渲染命令，不算用户编辑 */
          var mountNoise = !userTouched && Date.now() - mountAt < MOUNT_NOISE_MS;
          lastSig = sig;
          if(mountNoise) return;
          opts.onDirty();
        }, 120);
      });
    }
  }

  var mention = null;
  if(!opts.readOnly && opts.mention){
    try{
      mention = createSheetMention({
        container: container,
        /* 1.3.0 的 Univer 实例只暴露 __getInjector()，没有公开 getInjector() */
        getInjector: function(){
          try{
            if(typeof univer.__getInjector === "function") return univer.__getInjector();
            if(typeof univer.getInjector === "function") return univer.getInjector();
            return api && api._injector ? api._injector : null;
          }catch(e){ return null; }
        },
        canOpen: opts.mention.canOpen,
        excludeUserId: opts.mention.excludeUserId,
        loadMembers: opts.mention.loadMembers
      });
    }catch(ex){ mention = null; }
  }

  var disposed = false;
  return {
    getSnapshot: function(){ return wb.save(); },
    getText: function(){ return sheetSnapshotText(wb.save()); },
    /* 当前选区引用：Sheet1!B3 或 Sheet1!B3:C5；无选区/异常时返回 null */
    getSelectionRef: function(){ return currentSelectionRef(); },
    /* 按引用定位：切到目标工作表、选中区域并滚动到可见位置 */
    selectRef: function(ref){
      var parsed = parseCellRef(ref);
      if(!parsed) return false;
      try{
        var ws = parsed.sheetName && typeof wb.getSheetByName === "function" ? wb.getSheetByName(parsed.sheetName) : wb.getActiveSheet();
        if(!ws) return false;
        if(typeof ws.activate === "function") ws.activate();
        var range = ws.getRange(parsed.a1);
        if(!range) return false;
        range.activate();
        if(typeof ws.scrollToCell === "function") ws.scrollToCell(range.getRow(), range.getColumn());
        return true;
      }catch(ex){ return false; }
    },
    setReadOnly: function(on){
      readOnlyNow = !!on;
      if(readOnly$ && typeof readOnly$.next === "function") readOnly$.next(readOnlyNow);
      host.classList.toggle("univer-sheet-readonly", readOnlyNow);
      closeSheetImageMenu();
      return Promise.resolve(setWorkbookMode(wb, readOnlyNow)).then(function(res){
        /* 权限切换本身不是用户编辑：切换后重设基线，别把模式切换当成改动 */
        lastSig = sheetDataSig();
        return res;
      });
    },
    /* 查找替换：用 Univer 原生面板，范围覆盖当前工作表 / 整个工作簿 */
    openFind: function(){ return openFindPanel(); },
    dispose: function(){
      if(disposed) return;
      disposed = true;
      if(mention){ try{ mention.dispose(); }catch(e){ /* 忽略 */ } }
      mention = null;
      if(dirtyTimer){ clearTimeout(dirtyTimer); dirtyTimer = null; }
      userInputEvents.forEach(function(ev){ container.removeEventListener(ev, noteUserInput, true); });
      container.removeEventListener("click", onImagePreviewClick, true);
      container.removeEventListener("dblclick", onImagePreviewDblClick, true);
      container.removeEventListener("pointerdown", onImagePointerDown, true);
      container.removeEventListener("contextmenu", onImageContextMenu, true);
      pendingCellMenu = null;
      pendingReadonlyMenu = null;
      closeSheetImageMenu();
      if(readOnly$ && typeof readOnly$.complete === "function"){ try{ readOnly$.complete(); }catch(e){ /* 忽略 */ } }
      readOnly$ = null;
      if(pasteCellSub){
        if(typeof pasteCellSub === "function"){ try{ pasteCellSub(); }catch(e){ /* 忽略 */ } }
        else if(typeof pasteCellSub.dispose === "function"){ try{ pasteCellSub.dispose(); }catch(e){ /* 忽略 */ } }
      }
      pasteCellSub = null;
      if(dirtySub){
        if(typeof dirtySub === "function"){ try{ dirtySub(); }catch(e){ /* 忽略 */ } }
        else if(typeof dirtySub.dispose === "function"){ try{ dirtySub.dispose(); }catch(e){ /* 忽略 */ } }
      }
      try{ univer.dispose(); }catch(e){ /* 忽略 */ }
      /* 迟到的旧视图可能落在已被新的挂载复用的容器上：只清自己那层 host，别把新画布一起抹掉 */
      if(host && host.parentNode === container) container.innerHTML = "";
    }
  };
}
