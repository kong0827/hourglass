/* core/sheet-editor · Univer 电子表格文档编辑器/阅读器（vendor 懒加载，含筛选/排序/条件格式/数据校验/超链接/查找替换） */

import { API } from "./api.js";
import { esc } from "./ui.js";
import { createSheetMention } from "./sheet-mention.js";
/* doc-editor 约 215KB，只有「查找替换」用得到：静态引入会让所有挂表格的页面
   （含文档目录）陪它一起下载编译，改为点开查找时再加载 */
import { uiScriptUrl } from "./univer-ui-patch.js";

var VENDOR_BASE = API.url("/vendor/univer/");

var CSS_FILES = [
  "css/design.css", "css/ui.css", "css/docs-ui.css",
  "css/sheets-ui.css", "css/sheets-formula-ui.css", "css/sheets-numfmt-ui.css",
  "css/sheets-filter-ui.css", "css/sheets-sort-ui.css",
  "css/sheets-conditional-formatting-ui.css", "css/sheets-data-validation-ui.css",
  "css/sheets-hyper-link-ui.css", "css/sheets-drawing-ui.css"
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
    window.UniverDocsUiZhCN, window.UniverSheetsFormulaUiZhCN, window.UniverSheetsNumfmtUiZhCN,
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

/**
 * 在 container 内挂载一个 Univer 工作簿视图。
 * opts: { container, snapshot, readOnly, onDirty, mention, onUploadImage }
 * mention（可选，仅编辑态）: { canOpen, excludeUserId, loadMembers } —— 单元格内 @提及候选
 * onUploadImage（可选，仅编辑态）: function(file) → Promise<{url}> —— 粘贴图片先上传站内附件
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
  try{
    var findCtl = window.UniverSheetsFindReplace && window.UniverSheetsFindReplace.SheetsFindReplaceController;
    var injector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
    if(findCtl && injector) injector.get(findCtl);
  }catch(e){ /* 版本差异时退回插件自带的 onSteady 注册 */ }

  /* 粘贴 / 插入图片：默认 saveImage 返回 base64，整张表会被撑大且无法复用附件。
     编辑态把上传入口换成站内附件，快照里只存 URL（与富文本正文图片同口径） */
  if(!opts.readOnly && typeof opts.onUploadImage === "function"){
    try{
      var imgInjector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
      var UC = window.UniverCore;
      var imageIo = imgInjector && UC && UC.IImageIoService ? imgInjector.get(UC.IImageIoService) : null;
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
    var cmdInjector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
    var UC = window.UniverCore;
    var cmdService = cmdInjector && UC && UC.ICommandService ? cmdInjector.get(UC.ICommandService) : null;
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
    getSelectionRef: function(){
      try{
        var ws = wb.getActiveSheet();
        if(!ws) return null;
        var sel = typeof ws.getSelection === "function" ? ws.getSelection() : null;
        var range = sel && typeof sel.getActiveRange === "function" ? sel.getActiveRange() : null;
        if(!range) return null;
        return quoteSheetName(ws.getSheetName()) + "!" + rangeToA1(range.getRange());
      }catch(ex){ return null; }
    },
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
      host.classList.toggle("univer-sheet-readonly", !!on);
      return Promise.resolve(setWorkbookMode(wb, !!on)).then(function(res){
        /* 权限切换本身不是用户编辑：切换后重设基线，别把模式切换当成改动 */
        lastSig = sheetDataSig();
        return res;
      });
    },
    /* 查找替换：用 Univer 原生面板，范围覆盖当前工作表 / 整个工作簿 */
    openFind: function(){
      return import("./doc-editor.js").then(function(m){
        m.focusUniverCanvas(host);
        return m.runUniverCommand(univer, "ui.operation.open-find-dialog");
      });
    },
    dispose: function(){
      if(disposed) return;
      disposed = true;
      if(mention){ try{ mention.dispose(); }catch(e){ /* 忽略 */ } }
      mention = null;
      if(dirtyTimer){ clearTimeout(dirtyTimer); dirtyTimer = null; }
      userInputEvents.forEach(function(ev){ container.removeEventListener(ev, noteUserInput, true); });
      if(dirtySub){
        if(typeof dirtySub === "function"){ try{ dirtySub(); }catch(e){ /* 忽略 */ } }
        else if(typeof dirtySub.dispose === "function"){ try{ dirtySub.dispose(); }catch(e){ /* 忽略 */ } }
      }
      try{ univer.dispose(); }catch(e){ /* 忽略 */ }
      container.innerHTML = "";
    }
  };
}

/* ---------- 快照 → 纯文本（字数、复制、历史对比共用） ---------- */

function cellTextOf(cell){
  if(!cell) return "";
  if(cell.p && cell.p.body && typeof cell.p.body.dataStream === "string") return cell.p.body.dataStream;
  if(cell.v === undefined || cell.v === null) return "";
  if(typeof cell.v === "boolean") return cell.v ? "TRUE" : "FALSE";
  return String(cell.v);
}

export function sheetSnapshotText(snapshot){
  if(!snapshot) return "";
  var out = [];
  (snapshot.sheetOrder || []).forEach(function(sheetId){
    var ss = (snapshot.sheets || {})[sheetId];
    if(!ss) return;
    out.push(ss.name || "");
    var cellData = ss.cellData || {};
    Object.keys(cellData).forEach(function(rKey){
      var row = cellData[rKey] || {};
      var line = [];
      Object.keys(row).sort(function(a, b){ return a - b; }).forEach(function(cKey){
        var text = cellTextOf(row[cKey]);
        if(text !== "") line.push(text);
      });
      if(line.length) out.push(line.join("\t"));
    });
  });
  return out.join("\n");
}

/* ---------- 快照 → 简单 HTML 表格（打印、Word 导出、历史预览） ---------- */

function styleOfCell(snapshot, cell){
  if(!cell || !cell.s) return null;
  if(typeof cell.s === "object") return cell.s;
  return (snapshot.styles || {})[cell.s] || null;
}

export function sheetSnapshotToHtml(snapshot){
  if(!snapshot) return "";
  var parts = [];
  (snapshot.sheetOrder || []).forEach(function(sheetId){
    var ss = (snapshot.sheets || {})[sheetId];
    if(!ss) return;
    if(ss.hidden === 2) return;
    var cellData = ss.cellData || {};
    var covered = {}, spans = {};
    (ss.mergeData || []).forEach(function(range){
      if(!range) return;
      var sr = range.startRow, sc = range.startColumn, er = range.endRow, ec = range.endColumn;
      for(var r = sr; r <= er; r++){
        for(var c = sc; c <= ec; c++){
          if(r === sr && c === sc) continue;
          covered[r + "," + c] = true;
        }
      }
      spans[sr + "," + sc] = { rows: er - sr + 1, cols: ec - sc + 1 };
    });
    var rowKeys = Object.keys(cellData).map(Number);
    var maxRow = rowKeys.length ? Math.max.apply(null, rowKeys) : -1;
    var maxCol = -1;
    rowKeys.forEach(function(r){
      Object.keys(cellData[r] || {}).forEach(function(c){ maxCol = Math.max(maxCol, +c); });
    });
    var html = ['<table class="sheet-doc-table"><caption>' + esc(ss.name || "") + '</caption>'];
    for(var r = 0; r <= maxRow; r++){
      html.push("<tr>");
      for(var c = 0; c <= maxCol; c++){
        if(covered[r + "," + c]) continue;
        var cell = (cellData[r] || {})[c];
        var style = styleOfCell(snapshot, cell);
        var attrs = "";
        var span = spans[r + "," + c];
        if(span){
          if(span.rows > 1) attrs += ' rowspan="' + span.rows + '"';
          if(span.cols > 1) attrs += ' colspan="' + span.cols + '"';
        }
        var css = [];
        if(style){
          if(style.bg && style.bg.rgb) css.push("background:" + style.bg.rgb);
          if(style.cl && style.cl.rgb) css.push("color:" + style.cl.rgb);
          if(style.bl) css.push("font-weight:700");
          if(style.it) css.push("font-style:italic");
          if(style.fs) css.push("font-size:" + style.fs + "px");
          if(style.ht === 2) css.push("text-align:center");
          else if(style.ht === 3) css.push("text-align:right");
          else if(style.ht === 1) css.push("text-align:left");
        }
        if(css.length) attrs += ' style="' + css.join(";") + '"';
        html.push("<td" + attrs + ">" + esc(cellTextOf(cell)) + "</td>");
      }
      html.push("</tr>");
    }
    html.push("</table>");
    parts.push(html.join(""));
  });
  return parts.join("");
}
