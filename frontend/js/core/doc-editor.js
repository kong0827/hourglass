/* core/doc-editor · Univer 文档编辑器/阅读器（vendor 懒加载，文档排版走 ESM Worker） */

import { API } from "./api.js";
import { icon } from "./icons.js";
import { copyToClipboard, toast } from "./ui.js";
import { CODE_LANGS, normalizeCodeLang, codeLangName } from "./code-view.js";
import { htmlToSnapshot, normalizeHtmlForUniver, normalizeSnapshotCodeFont, normalizeSnapshotNewlines, CODE_BLOCK_FONT, CODE_BLOCK_BG_HEX } from "./univer-doc-io.js";
import { tableSortOrder, tableMatchText } from "./doc-table-ops.js";
import { uiScriptUrl } from "./univer-ui-patch.js";

var VENDOR_BASE = API.url("/vendor/univer/");
var WORKER_URL = API.url("/vendor/univer/docs-layout-worker.js");
var CSS_FILES = ["css/design.css", "css/ui.css", "css/docs-ui.css", "css/drawing-ui.css", "css/docs-drawing-ui.css"];
/* 依赖顺序与官方 UMD 示例一致；sheets 相关包不加载（表格预览有自己的 loader）。
   正文图片依赖 drawing / docs-drawing 四件套，缺了画布只排文字、不画图。 */
var SCRIPT_FILES = [
  "rxjs.umd.min.js", "redi.js", "redi-react.js",
  "themes.js", "protocol.js", "core.js", "network.js", "rpc.js", "design.js",
  "engine-render.js", "drawing.js", "telemetry.js",
  "ui.js", "drawing-ui.js", "docs.js", "docs-ui.js", "docs-drawing.js", "docs-drawing-ui.js",
  "facade/core.js", "facade/docs.js", "facade/docs-ui.js",
  "locale/design.js", "locale/ui.js", "locale/docs-ui.js",
  "locale/drawing-ui.js", "locale/docs-drawing-ui.js"
];

var vendorPromise = null;
var hostSeq = 0;
var styleReady = false;
/* 右键「插入代码块」的菜单项 id 与命令 id 一致，菜单点击按 commandId 执行 */
var CODE_BLOCK_MENU_ID = "hg.doc.insert-code-block";
/* 「+」/斜杠插入菜单沿用 Univer 约定：菜单项 id 带 .below 时 docs-ui 先写好 insertRange，
   命令再按该落点插入（内建表格/图片同此路径），避免悬停「+」未点击时光标还停在旧位置 */
var CODE_BLOCK_BELOW_ID = "hg.doc.insert-code-block.below";
var CODE_LANG_MENU_ID = "hg.doc.code-block-lang";
var CODE_COPY_MENU_ID = "hg.doc.copy-code-block";
/* 代码块边界按键守卫：docs-ui 的快捷键在 window 捕获阶段直接执行删除命令，
   后注册的 keydown 拦不住，这里在 ShortcutService.dispatch 上按视图钩子做前置拦截 */
var codeBoundaryHooks = [];
var shortcutGuardReady = false;
function installShortcutGuard(){
  if(shortcutGuardReady) return true;
  var UI = window.UniverUi;
  var proto = UI && UI.ShortcutService && UI.ShortcutService.prototype;
  if(!proto || typeof proto.dispatch !== "function") return false;
  if(!proto.__hgBoundaryGuard){
    var orig = proto.dispatch;
    proto.dispatch = function(ev){
      if(ev && (ev.keyCode === 8 || ev.keyCode === 46) && !ev.ctrlKey && !ev.metaKey && !ev.altKey){
        for(var i = 0; i < codeBoundaryHooks.length; i++){
          var blocked = false;
          try{ blocked = codeBoundaryHooks[i](ev); }catch(e){ blocked = false; }
          if(blocked){
            /* 不往下派发删除命令，同时挡掉浏览器原生删除 */
            ev.preventDefault();
            return void 0;
          }
        }
      }
      return orig.apply(this, arguments);
    };
    proto.__hgBoundaryGuard = true;
  }
  shortcutGuardReady = true;
  return true;
}

/* ---- 飞书 / 企微文档视感：正文字号与标题阶梯 ----
   默认 Arial 11pt + H1 20pt 更接近 Word 富文本，观感偏「办公文档」。
   这里统一成 15px 正文、折合 25.5px 行高（见下方 lineSpacing 注释）、24 / 20 / 17 / 15 / 13px 标题阶梯。
   字号单位是 pt（1pt = 4/3px），间距单位是 px。 */
/* 与 --font-sans 同源：阅读态正文用它排版，编辑画布必须一致，
   否则临界行（如带西文数字的长段）会因字形宽度差一个字符而换行不同 */
var DOC_FONT_STACK = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif';
var DOC_BODY_PT = 11.25;
/* Univer MODERN 连续纸面的中号宽度，与阅读态正文列（908 + 居中留白）对齐 */
var DOC_PAGE_WIDTH = 960;
var DOC_NAMED_STYLE = {
  4: { fs: 18, bl: 1 },                    /* 标题1 24px */
  5: { fs: 15, bl: 1 },                    /* 标题2 20px */
  6: { fs: 12.75, bl: 1 },                 /* 标题3 17px */
  7: { fs: 11.4, bl: 1 },                  /* 标题4 15.2px */
  8: { fs: 10, bl: 1 },                    /* 标题5 13.3px */
  2: { fs: 22.5, bl: 1 },                  /* 文档标题 30px */
  3: { fs: 11.25, cl: { rgb: "#8F959E" } } /* 副标题 */
};
var DOC_NAMED_SPACE = {
  4: { spaceAbove: { v: 24 }, spaceBelow: { v: 6 } },
  5: { spaceAbove: { v: 18 }, spaceBelow: { v: 4 } },
  6: { spaceAbove: { v: 14 }, spaceBelow: { v: 3 } },
  7: { spaceAbove: { v: 12 }, spaceBelow: { v: 2 } },
  8: { spaceAbove: { v: 10 }, spaceBelow: { v: 2 } },
  1: { spaceAbove: { v: 0 }, spaceBelow: { v: 6 } },
  2: { spaceAbove: { v: 0 }, spaceBelow: { v: 8 } },
  3: { spaceAbove: { v: 0 }, spaceBelow: { v: 12 } }
};

/* 主线程的命令 / 剪贴板换算读 window.UniverCore 上这两张表，改运行时对象即可生效 */
function applyDocTheme(){
  var U = window.UniverCore;
  if(!U) return;
  try{
    if(U.DEFAULT_STYLES){
      U.DEFAULT_STYLES.ff = DOC_FONT_STACK;
      U.DEFAULT_STYLES.fs = DOC_BODY_PT;
    }
    if(U.NAMED_STYLE_MAP){
      Object.keys(DOC_NAMED_STYLE).forEach(function(k){
        U.NAMED_STYLE_MAP[k] = Object.assign({}, U.NAMED_STYLE_MAP[k] || {}, DOC_NAMED_STYLE[k]);
      });
    }
    if(U.NAMED_STYLE_SPACE_MAP){
      Object.keys(DOC_NAMED_SPACE).forEach(function(k){
        U.NAMED_STYLE_SPACE_MAP[k] = Object.assign({}, U.NAMED_STYLE_SPACE_MAP[k] || {}, DOC_NAMED_SPACE[k]);
      });
    }
  }catch(ex){ /* 版本差异：退回默认主题 */ }
}

/* 画布排版由 Worker 内的独立常量表决定，必须把 Worker 源码里的字号/间距表换掉。
   用 Blob 生成一次性地址，避免改动 vendor 原文件（升级 vendor 时这里会自然失效）。 */
var workerUrlPromise = null;
function patchWorkerSource(src){
  var block = "Uy = {\n"
    + "    4: { fs: 18, bl: 1 },\n"
    + "    5: { fs: 15, bl: 1 },\n"
    + "    6: { fs: 12.75, bl: 1 },\n"
    + "    7: { fs: 11.4, bl: 1 },\n"
    + "    8: { fs: 10, bl: 1 },\n"
    + "    1: null,\n"
    + "    2: { fs: 22.5, bl: 1 },\n"
    + "    3: { fs: 11.25, cl: { rgb: \"#8F959E\" } },\n"
    + "    0: null\n"
    + "  }, Ko = 1.64, Hu = {\n"
    + "    4: { spaceAbove: { v: 24 }, spaceBelow: { v: 6 } },\n"
    + "    5: { spaceAbove: { v: 18 }, spaceBelow: { v: 4 } },\n"
    + "    6: { spaceAbove: { v: 14 }, spaceBelow: { v: 3 } },\n"
    + "    7: { spaceAbove: { v: 12 }, spaceBelow: { v: 2 } },\n"
    + "    8: { spaceAbove: { v: 10 }, spaceBelow: { v: 2 } },\n"
    + "    1: { spaceAbove: { v: 0 }, spaceBelow: { v: 6 } },\n"
    + "    2: { spaceAbove: { v: 0 }, spaceBelow: { v: 8 } },\n"
    + "    3: { spaceAbove: { v: 0 }, spaceBelow: { v: 12 } },\n"
    + "    0: null\n"
    + "  },";
  var next = src.replace(/Uy = \{[\s\S]*?\n  \}, Ko = [\d.]+, Hu = \{[\s\S]*?\n  \},/, block);
  if(next === src) return null;
  next = next.replace('ff: "Arial",', "ff: " + JSON.stringify(DOC_FONT_STACK) + ",");
  next = next.replace(/(const Te = \{[\s\S]{0,400}?\n    fs: )11(,)/, "$1" + DOC_BODY_PT + "$2");
  return next;
}
function docsWorkerUrl(){
  if(workerUrlPromise) return workerUrlPromise;
  workerUrlPromise = fetch(WORKER_URL, { credentials: "same-origin" }).then(function(res){
    if(!res.ok) throw new Error("worker 源码加载失败");
    return res.text();
  }).then(function(src){
    var patched = patchWorkerSource(src);
    if(!patched) return WORKER_URL;
    return URL.createObjectURL(new Blob([patched], { type: "text/javascript" }));
  }).catch(function(){ return WORKER_URL; });
  return workerUrlPromise;
}

/** 预热排版 Worker 源码（6MB+）：阅读页空闲时调用，双击进编辑时不必现拉。
 *  失败静默（正式打开还会再试一次），返回 Promise 方便调用方按需等待。 */
export function prewarmDocWorker(){
  return docsWorkerUrl();
}

/** 文档列表/看板悬停时预取编辑器资产（只拉字节，不执行）：
 *  vendor 带 immutable 缓存头，命中后打开编辑或阅读预热都省一轮下载。
 *  与 ensureVendor 共用同一张字节表，正式加载时直接复用，不会重复请求。 */
export function prefetchDocEditorAssets(){
  try{
    if(window.UniverDocsFacade && window.UniverDocsUi && window.UniverCore) return;
    /* 触屏 / 窄屏不预取：一次悬停就拉 19MB 不值得，移动端点开时按需加载 */
    if(window.innerWidth <= 760) return;
    try{ if(window.matchMedia && !window.matchMedia("(pointer: fine)").matches) return; }catch(e){ /* 老浏览器忽略 */ }
    CSS_FILES.forEach(function(f){ fetchVendorBytes(f); });
    ["react.min.js", "react-dom.min.js"].concat(SCRIPT_FILES).forEach(function(f){ fetchVendorBytes(f); });
    docsWorkerUrl();
  }catch(e){ /* 预取失败静默，正式打开还会再拉一次 */ }
}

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

/* 加载进度：vendor 只加载一轮，加载层靠它显示阶段与已完成文件数。
   计数按「字节到位」（预取 resolve）算，执行顺序仍由 ensureVendor 串行保证。 */
var loadState = { active: false, phase: "", done: 0, total: 0, startedAt: 0 };
var loadListeners = [];
var loadCounted = Object.create(null);
function emitLoadProgress(patch){
  if(patch) Object.keys(patch).forEach(function(k){ loadState[k] = patch[k]; });
  var snap = Object.assign({}, loadState);
  loadListeners.slice().forEach(function(fn){ try{ fn(snap); }catch(e){ /* 订阅方异常不影响加载 */ } });
}
function countLoaded(key){
  if(loadCounted[key]) return;
  loadCounted[key] = 1;
  emitLoadProgress({ done: Math.min(loadState.total, loadState.done + 1) });
}
function finishLoad(done){
  if(!loadState.active && !loadState.phase) return;
  emitLoadProgress({ active: false, phase: "", done: done ? loadState.total : loadState.done });
}
/** 订阅编辑器加载进度：回调收到 { active, phase, done, total, startedAt }。
 *  订阅时立刻回调一次当前状态；返回取消订阅函数。 */
export function onEditorLoadProgress(fn){
  if(typeof fn !== "function") return function(){};
  loadListeners.push(fn);
  try{ fn(Object.assign({}, loadState)); }catch(e){ /* 订阅方异常不影响加载 */ }
  return function(){
    var i = loadListeners.indexOf(fn);
    if(i >= 0) loadListeners.splice(i, 1);
  };
}
function cancelLoadError(){
  var err = new Error("已取消加载");
  err.cancelled = true;
  return err;
}

/* vendor 预取：原来 31 个文件严格串行，同一时刻只用 1 条连接
   （慢链路实测单连接 15–25KB/s，整条链要几分钟）。这里先把字节并行拉进
   SW / HTTP 缓存，执行仍按依赖顺序：总字节不变，但能用满可用连接。 */
var vendorPrefetch = Object.create(null);
/* 原始字节请求单独一张表：列表悬停的预取只拉字节、不参与加载进度计数；
   ensureVendor 之后仍按自己的进度表逐项计数，不会因提前预取把进度条算乱 */
var vendorBytes = Object.create(null);
function fetchVendorBytes(file){
  if(vendorBytes[file]) return vendorBytes[file];
  /* 只把字节拉进 HTTP 缓存：解析完就丢引用，不把 19MB vendor 常驻内存 */
  vendorBytes[file] = fetch(VENDOR_BASE + file, { credentials: "same-origin" }).then(function(res){
    if(!res.ok) throw new Error("HTTP " + res.status);
    return res.arrayBuffer();
  }).then(function(){}, function(){ /* 预取失败静默，正式加载还会再拉一次 */ });
  return vendorBytes[file];
}
function prefetchVendor(file){
  if(vendorPrefetch[file]) return vendorPrefetch[file];
  vendorPrefetch[file] = fetchVendorBytes(file).then(function(){
    countLoaded("f:" + file);
  });
  return vendorPrefetch[file];
}

/** 文档编辑器 vendor 就绪（与 sheet-viewer 共用同一批 UMD 文件，已加载则直接返回）
 *  opts.worker：打开编辑器时并行预取排版 Worker 源码；新建/导入只做转换，不需要画布 */
export function ensureVendor(opts){
  if(vendorPromise) return vendorPromise;
  if(window.UniverDocsFacade && window.UniverDocsUi && window.UniverCore){ vendorPromise = Promise.resolve(); return vendorPromise; }
  var needWorker = !!(opts && opts.worker);
  loadCounted = Object.create(null);
  emitLoadProgress({
    active: true,
    phase: "正在下载编辑器",
    done: 0,
    total: SCRIPT_FILES.length + 2 + (needWorker ? 1 : 0),
    startedAt: Date.now()
  });
  /* CSS 之间没有依赖，并行插入，浏览器会同时下载 */
  var chain = Promise.all(CSS_FILES.map(function(f){ return loadTag("link", VENDOR_BASE + f); }));
  /* ui.js 运行时打补丁，源码先并行取，轮到时再用 Blob 执行 */
  var uiUrlReady = uiScriptUrl(VENDOR_BASE);
  prefetchVendor("react.min.js");
  prefetchVendor("react-dom.min.js");
  SCRIPT_FILES.forEach(function(f){ if(f !== "ui.js") prefetchVendor(f); });
  if(needWorker) docsWorkerUrl().then(function(){ countLoaded("worker"); });
  chain = chain.then(function(){ return prefetchVendor("react.min.js"); })
    .then(function(){ return loadTag("script", VENDOR_BASE + "react.min.js"); })
    .then(function(){ return prefetchVendor("react-dom.min.js"); })
    .then(function(){ return loadTag("script", VENDOR_BASE + "react-dom.min.js"); })
    .then(function(){
      /* React 18 UMD 不暴露 jsx/jsxs，Univer UMD 需要，用 createElement 桥接 */
      window.React.jsx = function(type, props, key){
        return React.createElement(type, key === undefined ? props : Object.assign({}, props, { key: key }));
      };
      window.React.jsxs = window.React.jsx;
    });
  SCRIPT_FILES.forEach(function(f){
    chain = chain.then(function(){
      if(f === "ui.js") return uiUrlReady.then(function(url){ countLoaded("ui"); return loadTag("script", url); });
      return prefetchVendor(f).then(function(){ return loadTag("script", VENDOR_BASE + f); });
    });
  });
  vendorPromise = chain.catch(function(ex){ vendorPromise = null; throw ex; });
  return vendorPromise;
}

function ensureStyle(){
  if(styleReady) return;
  styleReady = true;
  var style = document.createElement("style");
  style.textContent = [
    ".univer-doc-host{position:absolute;inset:0;}",
    /* 顶部只留站内一条工具条：Univer 自带 headerbar / ribbon 不再上屏，
       格式走选区浮条与「/」、块操作走段落条，编辑与阅读排版一致 */
    ".univer-doc-host [data-u-comp=\"headerbar\"],.univer-doc-host [data-u-comp=\"ribbon-toolbar\"],.univer-doc-host .univer-toolbar-container,.univer-doc-host [data-u-comp=\"workbench-skeleton-toolbar\"]{display:none !important;}",
    /* 站内已有协作浮条（评论 / 复制链接 / 引用转发），隐藏 Univer 自带的选区格式浮条避免双浮条 */
    "[data-doc-float-toolbar]{display:none !important;}",
    /* 左侧目录树 / 大纲已经提供导航：隐藏 Univer 页内的大纲入口，避免两条大纲重复 */
    ".univer-doc-host button[title=\"文档大纲\"],.univer-doc-host button[aria-label=\"文档大纲\"]{display:none !important;}",
    ".univer-doc-host .univer-render-canvas-container{background:transparent;}",
    /* 画布底由 Univer 按页色填充，编辑态统一压白才能得到无页缝的连续纸面 */
    ".univer-doc-host canvas{outline:none;background:#fff !important;}",
    /* 表格工具：光标进表格时右上角出现入口，面板浮在画布上 */
    ".univer-doc-readonly .hg-tablebar,.univer-doc-readonly .hg-tablepanel{display:none !important;}",
    ".hg-tablebar{position:absolute;top:46px;right:14px;z-index:9;}",
    ".hg-tablebar-btn{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border:1px solid #DFE3EA;border-radius:7px;background:#fff;color:#475467;font-size:12px;line-height:1;cursor:pointer;box-shadow:0 1px 2px rgba(16,24,40,.06);}",
    ".hg-tablebar-btn:hover{background:#F8F9FB;border-color:#CBD2DC;}",
    ".hg-tablebar-btn[aria-expanded=\"true\"]{background:#EEF4FF;border-color:#B7CDF7;color:#1D4ED8;}",
    ".hg-tb-ic{display:inline-flex;align-items:center;color:inherit;}",
    ".hg-tablepanel{position:absolute;top:80px;right:14px;z-index:10;width:292px;max-width:calc(100% - 28px);background:#fff;border:1px solid #E4E7EC;border-radius:10px;box-shadow:0 10px 30px rgba(16,24,40,.14);padding:10px;font-size:12px;color:#475467;overflow:auto;overscroll-behavior:contain;}",
    ".hg-tp-head{display:flex;align-items:center;gap:6px;padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid #F0F2F5;color:#344054;}",
    ".hg-tp-head b{font-size:12px;font-weight:600;}",
    ".hg-tp-head span{color:#98A2B3;font-size:11px;}",
    ".hg-tp-x{margin-left:auto;width:20px;height:20px;border:0;background:transparent;color:#98A2B3;font-size:15px;line-height:1;cursor:pointer;border-radius:5px;}",
    ".hg-tp-x:hover{background:#F2F3F5;color:#475467;}",
    ".hg-tp-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:8px;}",
    ".hg-tp-row:last-of-type{margin-bottom:0;}",
    ".hg-tp-wide{flex:1 1 0;height:26px;border:1px solid #DFE3EA;border-radius:6px;background:#fff;color:#475467;font-size:12px;cursor:pointer;}",
    ".hg-tp-wide:hover:not([disabled]){background:#F8F9FB;border-color:#CBD2DC;color:#344054;}",
    ".hg-tp-wide[disabled]{opacity:.45;cursor:not-allowed;}",
    ".hg-tp-num label{display:inline-flex;align-items:center;gap:4px;color:#667085;white-space:nowrap;}",
    ".hg-tp-num input{width:56px;height:24px;padding:0 6px;border:1px solid #DFE3EA;border-radius:6px;font-size:12px;color:#344054;}",
    ".hg-tp-num input:focus{outline:none;border-color:#8AB0F5;box-shadow:0 0 0 2px rgba(122,162,255,.18);}",
    ".hg-tp-label{color:#98A2B3;font-size:11px;margin-right:2px;}",
    ".hg-tp-shade{gap:5px;}",
    ".hg-tp-swatch{width:18px;height:18px;padding:0;border:1px solid #DCE0E6;border-radius:5px;background:#fff;color:#98A2B3;font-size:11px;line-height:1;cursor:pointer;}",
    ".hg-tp-swatch.is-on{box-shadow:0 0 0 2px #fff,0 0 0 3.5px #7AA2FF;}",
    ".hg-tp-color{width:24px;height:20px;padding:0;border:1px solid #DCE0E6;border-radius:5px;background:#fff;cursor:pointer;}",
    ".hg-tp-row button:not(.hg-tp-wide):not(.hg-tp-swatch):not(.hg-tp-x){height:24px;padding:0 8px;border:1px solid #DFE3EA;border-radius:6px;background:#fff;color:#475467;font-size:12px;cursor:pointer;}",
    ".hg-tp-row button:not(.hg-tp-wide):not(.hg-tp-swatch):not(.hg-tp-x):hover{background:#F8F9FB;border-color:#CBD2DC;}",
    ".hg-tp-row button.is-on{background:#EEF4FF;border-color:#B7CDF7;color:#1D4ED8;}",
    ".hg-tp-status{min-height:14px;margin-top:6px;color:#039855;font-size:11px;}",
    ".hg-tp-status:empty{display:none;}",
    ".hg-tp-foot{margin-top:6px;padding-top:7px;border-top:1px solid #F0F2F5;color:#B0B7C3;font-size:11px;line-height:1.45;}",
    /* 拖拽表线时的参考线：只画线不实时改快照，松手才落一次命令 */
    ".hg-drag-guide{position:absolute;z-index:9;background:#3370ff;border-radius:1px;pointer-events:none;}",
    ".hg-drag-guide[data-kind=\"col\"]{width:2px;}",
    ".hg-drag-guide[data-kind=\"row\"]{height:2px;}",
    /* 悬停在可拖表线上：先亮浅蓝提示能拖，按下后才换成深蓝参考线 */
    ".hg-drag-guide.is-hover{background:#B7CDF7;}",
    ".univer-doc-readonly .hg-drag-guide{display:none !important;}",
    /* 拖拽读数：参考线旁的小胶囊，拖动时实时显示列宽/行高 */
    ".hg-drag-tip{position:absolute;z-index:10;padding:2px 7px;border-radius:6px;background:#101828;color:#fff;font-size:11px;line-height:16px;white-space:nowrap;pointer-events:none;box-shadow:0 2px 6px rgba(16,24,40,.24);}",
    ".univer-doc-readonly .hg-drag-tip{display:none !important;}",
    ".univer-doc-host.hg-resize-col canvas{cursor:col-resize !important;}",
    ".univer-doc-host.hg-resize-row canvas{cursor:row-resize !important;}",
    /* 表格选区浮条：选中多格/合并格时贴着选区出现，只放合并与拆分 */
    ".univer-doc-readonly .hg-tablequick{display:none !important;}",
    ".hg-tablequick{position:absolute;z-index:10;display:inline-flex;align-items:center;gap:2px;padding:3px;background:#fff;border:1px solid #E4E7EC;border-radius:8px;box-shadow:0 6px 18px rgba(16,24,40,.16);}",
    ".hg-tablequick[hidden]{display:none;}",
    ".hg-tq-btn{display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:#475467;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;}",
    ".hg-tq-btn:hover:not([disabled]){background:#F2F3F5;color:#344054;}",
    ".hg-tq-btn[disabled]{opacity:.45;cursor:not-allowed;}",
    ".hg-tq-ic{display:inline-flex;align-items:center;color:inherit;}",
    ".hg-tq-sep{width:1px;height:14px;margin:0 2px;background:#E4E7EC;}",
    ".hg-tq-btn.is-on{background:#EEF4FF;color:#1D4ED8;}",
    ".hg-tq-btn[aria-expanded=\"true\"]{background:#EEF4FF;color:#1D4ED8;}",
    /* 浮条里的二级面板：底色/垂直对齐，贴浮条展开 */
    ".hg-tq-pop{position:absolute;top:calc(100% + 6px);left:0;z-index:11;display:flex;align-items:center;gap:5px;padding:6px;background:#fff;border:1px solid #E4E7EC;border-radius:8px;box-shadow:0 8px 22px rgba(16,24,40,.16);}",
    ".hg-tq-pop[hidden]{display:none;}",
    ".hg-tq-pop button{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px;border:1px solid #DFE3EA;border-radius:6px;background:#fff;color:#475467;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;}",
    ".hg-tq-pop button:hover{background:#F2F3F5;color:#344054;}",
    ".hg-tq-sw{width:20px;height:20px !important;padding:0 !important;border-radius:5px !important;}",
    ".hg-tq-sw-none{color:#98A2B3 !important;font-size:11px !important;}",
    ".hg-tq-color{display:inline-flex;align-items:center;justify-content:center;width:24px;height:20px;border:1px solid #DCE0E6;border-radius:5px;overflow:hidden;cursor:pointer;}",
    ".hg-tq-color input{width:30px;height:26px;border:0;padding:0;background:transparent;cursor:pointer;}",
    /* 代码块飞书式头部条：落在代码块顶部内边距里，不覆盖代码文字；缩放到内边距不够时改块上浮条 */
    ".univer-doc-readonly .hg-codebar,.univer-doc-readonly .hg-codebar-menu{display:none !important;}",
    ".hg-codebar{position:absolute;z-index:9;display:flex;align-items:center;gap:2px;height:24px;padding:0 6px 0 8px;box-sizing:border-box;pointer-events:none;color:#8F959E;}",
    ".hg-codebar[hidden]{display:none;}",
    ".hg-codebar.is-compact{background:#fff;border:1px solid #E4E7EC;border-radius:8px;box-shadow:0 4px 12px rgba(16,24,40,.12);padding:0 4px;}",
    ".hg-cb-label{display:inline-flex;align-items:center;gap:4px;font-size:12px;line-height:1;color:#8F959E;white-space:nowrap;}",
    ".hg-cb-sp{flex:1;}",
    ".hg-codebar button{pointer-events:auto;}",
    ".hg-cb-lang{display:inline-flex;align-items:center;gap:3px;height:22px;padding:0 6px;border:0;border-radius:5px;background:transparent;color:#646A73;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;}",
    ".hg-cb-lang:hover,.hg-cb-lang[aria-expanded=\"true\"]{background:rgba(31,35,41,.06);color:#1F2329;}",
    ".hg-cb-ic{display:inline-flex;color:currentColor;}",
    ".hg-cb-copy{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:0;border-radius:5px;background:transparent;color:#8F959E;cursor:pointer;}",
    ".hg-cb-copy:hover{background:rgba(31,35,41,.06);color:#646A73;}",
    ".hg-codebar-menu{position:absolute;z-index:12;width:236px;background:#fff;border:1px solid #E4E7EC;border-radius:8px;box-shadow:0 10px 30px rgba(16,24,40,.16);padding:6px;font-size:12px;color:#475467;}",
    ".hg-codebar-menu[hidden]{display:none;}",
    ".hg-cb-search{display:flex;align-items:center;gap:5px;height:28px;padding:0 8px;margin-bottom:4px;border-radius:6px;background:#F5F6F7;}",
    ".hg-cb-search .hg-cb-ic{color:#8F959E;}",
    ".hg-cb-search input{flex:1;min-width:0;border:0;background:transparent;font-size:12px;color:#1F2329;outline:none;}",
    ".hg-cb-list{max-height:252px;overflow:auto;overscroll-behavior:contain;}",
    ".hg-cb-item{display:flex;align-items:center;gap:6px;width:100%;height:28px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:#1F2329;font-size:12px;line-height:1;text-align:left;cursor:pointer;}",
    ".hg-cb-item:hover{background:#F2F3F5;}",
    ".hg-cb-item.is-on{color:#3370ff;}",
    ".hg-cb-item .hg-cb-ck{margin-left:auto;display:inline-flex;color:#3370ff;}",
    ".hg-cb-empty{padding:10px 8px;color:#98A2B3;font-size:12px;}"
  ].join("\n");
  document.head.appendChild(style);
}

function localePack(){
  var U = window.UniverCore;
  var zh = {};
  zh[U.LocaleType.ZH_CN] = U.mergeLocales(
    window.UniverDesignZhCN, window.UniverUiZhCN, window.UniverDocsUiZhCN,
    window.UniverDrawingUiZhCN, window.UniverDocsDrawingUiZhCN
  );
  return zh;
}

/** 执行 Univer UI 命令（查找替换面板由插件注册，不对外暴露 facade 方法） */
export function runUniverCommand(univer, id, params){
  try{
    var U = window.UniverCore;
    var injector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
    var commands = injector && U.ICommandService ? injector.get(U.ICommandService) : null;
    if(!commands) return false;
    Promise.resolve(commands.executeCommand(id, params)).catch(function(){ /* 插件未激活 */ });
    return true;
  }catch(ex){
    return false;
  }
}

/** 原生查找面板按「当前激活单元」定位，调用前把焦点送回画布 */
export function focusUniverCanvas(host){
  try{
    /* Univer 的渲染画布是 host 内的首个 canvas；1.3.0 没有稳定的类名 */
    var el = host.querySelector("canvas") || host.querySelector('[data-u-comp="workbench-layout"]');
    if(el && typeof el.focus === "function") el.focus({ preventScroll: true });
  }catch(ex){
    /* 版本差异时忽略 */
  }
}

/* 选区服务与命令服务都在 injector 上；取不到时按「无选区」处理 */
function getSelectionService(univer){
  var injector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
  var S = window.UniverDocs && window.UniverDocs.DocSelectionManagerService;
  return injector && S ? injector.get(S) : null;
}

/* dataStream 绝对偏移取纯文字：\r 为段落分隔，控制字符不进入引用文字 */
function rangeText(snapshot, start, end){
  var stream = snapshot && snapshot.body ? snapshot.body.dataStream : "";
  if(typeof stream !== "string" || !stream) return "";
  return stream.slice(start, end)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\r\n?/g, "\n")
    .trim();
}

/* 段落 startIndex 指向段落结束符（\r）本身，正文区间是「上一段结束符 + 1 ~ 本段结束符」 */
function paragraphsSorted(snapshot){
  var body = snapshot && snapshot.body;
  return (body && body.paragraphs ? body.paragraphs.slice() : [])
    .sort(function(a, b){ return a.startIndex - b.startIndex; });
}

function plainText(s){
  return String(s || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\r\n?/g, "\n");
}

/* ---- 表格结构解析 ----
   Univer 表格快照里 tableRows[].tableCells 是「满网格」：被合并覆盖的位置
   仍保留一个占位单元格（rowSpan/columnSpan 均为 0），真实单元格的 index
   就是网格列号。合并/拆分只改 tableSource 上的这些标记，不动 dataStream。 */
var DOC_TBL_TOKEN = { ROW: "\u001b", CELL: "\u001c", CELL_END: "\u001d" };
/* 行尾与表首表尾标记：dataStream 里一行是「行首 \u001b + 各单元格 + 行尾 \u000e」，
   整张表是「表首 \u001a + 各行 + 表尾 \u000f」。搬行就是搬这段连续字节。 */
var DOC_TBL_ROW_END = "\u000e";
var DOC_TBL_TABLE_START = "\u001a";
var DOC_TBL_TABLE_END = "\u000f";

function tableSourceOf(snapshot, tableId){
  var src = snapshot && snapshot.tableSource;
  return src && tableId ? src[tableId] : null;
}

function buildTableGrid(table){
  var rows = (table && table.tableRows) || [];
  var grid = [];
  var cols = 0;
  for(var r = 0; r < rows.length; r++){
    var row = rows[r] || {};
    var cells = row.tableCells || [];
    var base = row.gridBefore || 0;
    if(!grid[r]) grid[r] = [];
    for(var i = 0; i < cells.length; i++){
      var cell = cells[i] || {};
      var c = base + i;
      if(c + 1 > cols) cols = c + 1;
      /* 占位格的 span 为 0：该位置已被左上角的锚点单元格覆盖 */
      if(cell.rowSpan === 0 || cell.columnSpan === 0) continue;
      var rs = Math.max(1, cell.rowSpan || 1);
      var cs = Math.max(1, cell.columnSpan || 1);
      if(c + cs > cols) cols = c + cs;
      grid[r][c] = { r: r, c: c, rowSpan: rs, colSpan: cs, cell: cell };
      for(var dr = 0; dr < rs; dr++){
        var rr = r + dr;
        if(!grid[rr]) grid[rr] = [];
        for(var dc = 0; dc < cs; dc++){
          if(dr === 0 && dc === 0) continue;
          grid[rr][c + dc] = null;
        }
      }
    }
  }
  for(var y = 0; y < grid.length; y++){
    for(var x = 0; x < cols; x++){
      if(grid[y][x] === undefined) grid[y][x] = null;
    }
  }
  return { grid: grid, rows: rows.length, cols: cols };
}

/* 被覆盖位置回溯到左上角锚点：先找同一行的横向合并，再找上方行的纵向合并 */
function tableAnchorAt(model, row, col){
  var grid = model.grid;
  if(grid[row] && grid[row][col]) return grid[row][col];
  for(var x = col - 1; x >= 0; x--){
    var left = grid[row] && grid[row][x];
    if(left && x + left.colSpan > col) return left;
  }
  for(var y = row - 1; y >= 0; y--){
    var up = grid[y] && grid[y][col];
    if(up && y + up.rowSpan > row) return up;
  }
  return null;
}

/* 选区碰到已合并的单元格时，把矩形扩到完整格子，避免只覆盖半块合并 */
function tableExpandRect(model, r1, c1, r2, c2){
  var rect = {
    r1: Math.max(0, Math.min(r1, r2)), c1: Math.max(0, Math.min(c1, c2)),
    r2: Math.min(model.rows - 1, Math.max(r1, r2)), c2: Math.max(c1, c2)
  };
  for(var guard = 0; guard < 200; guard++){
    var changed = false;
    for(var r = rect.r1; r <= rect.r2; r++){
      for(var c = rect.c1; c <= rect.c2; c++){
        var a = tableAnchorAt(model, r, c);
        if(!a) continue;
        var nr = Math.min(rect.r1, a.r), nc = Math.min(rect.c1, a.c);
        var nr2 = Math.max(rect.r2, a.r + a.rowSpan - 1), nc2 = Math.max(rect.c2, a.c + a.colSpan - 1);
        if(nr !== rect.r1 || nc !== rect.c1 || nr2 !== rect.r2 || nc2 !== rect.c2){
          rect = { r1: nr, c1: nc, r2: nr2, c2: nc2 };
          changed = true;
        }
      }
    }
    if(!changed) break;
  }
  return rect;
}

/* 正文偏移 → 表格行列：按 dataStream 里的行/单元格令牌顺序数 */
function tableCellAtOffset(snapshot, offset){
  var body = snapshot && snapshot.body;
  var tables = (body && body.tables) || [];
  var stream = body && typeof body.dataStream === "string" ? body.dataStream : "";
  for(var i = 0; i < tables.length; i++){
    var t = tables[i];
    if(!t || typeof t.startIndex !== "number") continue;
    if(offset < t.startIndex || offset >= t.endIndex) continue;
    var row = -1, col = -1;
    var end = Math.min(t.endIndex, stream.length);
    for(var p = t.startIndex; p < end && p <= offset; p++){
      var ch = stream.charAt(p);
      if(ch === DOC_TBL_TOKEN.ROW){ row++; col = -1; }
      else if(ch === DOC_TBL_TOKEN.CELL){ col++; }
    }
    return { tableId: t.tableId, row: Math.max(0, row), col: Math.max(0, col) };
  }
  return null;
}

/* 遍历矩形内每个物理单元格（含被覆盖的占位格，拆分后仍保留原内容/属性） */
function tableEveryCell(table, rect, fn){
  for(var r = rect.r1; r <= rect.r2; r++){
    var row = table.tableRows[r];
    if(!row) continue;
    var cells = row.tableCells || [];
    var base = row.gridBefore || 0;
    for(var i = 0; i < cells.length; i++){
      var c = base + i;
      if(c < rect.c1 || c > rect.c2) continue;
      fn(cells[i], r, c);
    }
  }
}

function tableMergeMutate(table, rect){
  /* 先把矩形内所有合并拆开，再按新矩形合并，避免嵌套合并的锚点错位 */
  tableEveryCell(table, rect, function(cell){
    delete cell.rowSpan; delete cell.columnSpan;
  });
  var fresh = buildTableGrid(table);
  var anchor = tableAnchorAt(fresh, rect.r1, rect.c1);
  if(!anchor) return false;
  var rows = rect.r2 - rect.r1 + 1, cols = rect.c2 - rect.c1 + 1;
  if(rows > 1) anchor.cell.rowSpan = rows; else delete anchor.cell.rowSpan;
  if(cols > 1) anchor.cell.columnSpan = cols; else delete anchor.cell.columnSpan;
  tableEveryCell(table, rect, function(cell, r, c){
    if(r === anchor.r && c === anchor.c) return;
    cell.rowSpan = 0;
    cell.columnSpan = 0;
  });
  return true;
}

function tableSplitMutate(table, rect){
  var changed = false;
  tableEveryCell(table, rect, function(cell){
    if(cell.rowSpan || cell.columnSpan) changed = true;
    delete cell.rowSpan; delete cell.columnSpan;
  });
  return changed;
}

/* 列宽按「表格总宽不变」调整：目标列取指定值，其余列按比例收缩/放宽 */
function tableColumnWidthMutate(table, col, px){
  var cols = (table && table.tableColumns) || [];
  if(col < 0 || col >= cols.length) return false;
  var widths = [], total = 0;
  cols.forEach(function(def){
    var w = def && def.size && def.size.width && isFinite(def.size.width.v) ? def.size.width.v : 0;
    widths.push(w > 0 ? w : 0);
    total += w > 0 ? w : 0;
  });
  if(total <= 0){
    total = Math.max(60, px * cols.length);
    widths = widths.map(function(){ return total / cols.length; });
  }
  px = Math.max(20, Math.round(px));
  if(cols.length === 1){
    cols[0].size = { type: 1, width: { v: px } };
  }else{
    var target = Math.min(px, total - 20 * (cols.length - 1));
    var others = total - widths[col];
    var scale = others > 0 ? (total - target) / others : 1;
    cols.forEach(function(def, i){
      var w = i === col ? target : Math.max(20, Math.round(widths[i] * scale));
      def.size = { type: 1, width: { v: w } };
    });
  }
  var sum = 0;
  cols.forEach(function(def){ sum += def.size.width.v; });
  table.size = Object.assign({}, table.size, { type: 1, width: { v: sum } });
  return true;
}

/* 单元格文字区间：按 dataStream 里的行/单元格令牌扫出每个物理格的内容起止。
   合并格被覆盖的位置仍有令牌，行列号与满网格一致。 */
function tableCellRangeMap(snapshot, tableId){
  var body = snapshot && snapshot.body;
  var stream = body && typeof body.dataStream === "string" ? body.dataStream : "";
  if(!stream) return null;
  var meta = null;
  ((body && body.tables) || []).forEach(function(t){
    if(!meta && t && t.tableId === tableId) meta = t;
  });
  if(!meta) return null;
  var map = {}, row = -1, col = -1, cellStart = -1;
  var end = Math.min(meta.endIndex, stream.length);
  for(var p = meta.startIndex; p < end; p++){
    var ch = stream.charAt(p);
    if(ch === DOC_TBL_TOKEN.ROW){ row++; col = -1; }
    else if(ch === DOC_TBL_TOKEN.CELL){ col++; cellStart = p; }
    else if(ch === DOC_TBL_TOKEN.CELL_END && row >= 0 && col >= 0 && cellStart >= 0){
      map[row + "," + col] = { start: cellStart + 1, end: p };
    }
  }
  return map;
}

/* 水平对齐写在段落样式上：表格单元格的文字仍由 body.paragraphs 承载，
   只改命中矩形内各格段落的 horizontalAlign（1 左 / 2 中 / 3 右，0 清除）。 */
function tableAlignMutate(snapshot, tableId, rect, align){
  var map = tableCellRangeMap(snapshot, tableId);
  if(!map) return false;
  var paras = (snapshot.body && snapshot.body.paragraphs) || [];
  var hit = false;
  Object.keys(map).forEach(function(key){
    var parts = key.split(",");
    var r = Number(parts[0]), c = Number(parts[1]);
    if(r < rect.r1 || r > rect.r2 || c < rect.c1 || c > rect.c2) return;
    var range = map[key];
    paras.forEach(function(p){
      if(p.startIndex < range.start || p.startIndex > range.end) return;
      hit = true;
      var style = p.paragraphStyle || (p.paragraphStyle = {});
      if(align) style.horizontalAlign = align;
      else delete style.horizontalAlign;
    });
  });
  return hit;
}

var TABLE_HEADER_BG = "#F2F3F5";

/* 取消表头后空样式 run 会被归一化掉，textRuns 可能整个为空；
   再开表头必须先把正文补满 run 覆盖，否则没有可加粗的区间。 */
function tableFillRuns(body){
  var stream = body && typeof body.dataStream === "string" ? body.dataStream : "";
  if(!stream) return;
  var runs = (body.textRuns || []).slice().sort(function(a, b){ return a.st - b.st; });
  var filled = [], cursor = 0;
  runs.forEach(function(run){
    if(!run || typeof run.st !== "number" || typeof run.ed !== "number" || run.ed <= run.st) return;
    if(run.st > cursor) filled.push({ st: cursor, ed: run.st, ts: {} });
    filled.push(run);
    cursor = Math.max(cursor, run.ed);
  });
  if(cursor < stream.length) filled.push({ st: cursor, ed: stream.length, ts: {} });
  body.textRuns = filled;
}

/* 只改命中格子范围内那段 run 的样式：补覆盖后可能出现跨全文档的长 run，
   直接按 run 加粗会把正文一起加粗，必须先在格子边界处切开。 */
function tableStyleRuns(body, hits, on){
  var len = body.dataStream.length;
  var bounds = [0, len];
  hits.forEach(function(r){ bounds.push(r.start, r.end); });
  bounds = bounds.filter(function(v){ return v >= 0 && v <= len; })
    .sort(function(a, b){ return a - b; })
    .filter(function(v, i, arr){ return i === 0 || v !== arr[i - 1]; });
  var hitAt = function(st, ed){
    return hits.some(function(r){ return ed > r.start && st < r.end; });
  };
  var out = [];
  (body.textRuns || []).forEach(function(run){
    if(!run || typeof run.st !== "number" || typeof run.ed !== "number" || run.ed <= run.st) return;
    var pts = [run.st].concat(bounds.filter(function(b){ return b > run.st && b < run.ed; }), [run.ed]);
    for(var i = 0; i < pts.length - 1; i++){
      if(pts[i + 1] <= pts[i]) continue;
      var ts = Object.assign({}, run.ts || {});
      if(hitAt(pts[i], pts[i + 1])){
        if(on) ts.bl = 1;
        else delete ts.bl;
      }
      out.push({ st: pts[i], ed: pts[i + 1], ts: ts });
    }
  });
  body.textRuns = out;
}

/* 首行表头：加粗该行文字 + 给首行单元格上底色。做成普通格式而不是快照元数据，
   阅读态（convertBodyToHtml）和 Word 导出都能直接继承，来回转换也不丢。 */
function tableHeaderMutate(snapshot, tableId, on){
  var body = snapshot && snapshot.body;
  var table = tableSourceOf(snapshot, tableId);
  var map = tableCellRangeMap(snapshot, tableId);
  if(!body || !table || !map) return false;
  var row = (table.tableRows || [])[0];
  if(!row || !row.tableCells) return false;
  var hits = [];
  Object.keys(map).forEach(function(key){
    var parts = key.split(",");
    if(Number(parts[0]) !== 0) return;
    hits.push(map[key]);
  });
  if(!hits.length) return false;
  tableFillRuns(body);
  (row.tableCells || []).forEach(function(cell){
    if(!cell || cell.rowSpan === 0 || cell.columnSpan === 0) return;
    if(on) cell.backgroundColor = { rgb: TABLE_HEADER_BG };
    else if(cell.backgroundColor && String(cell.backgroundColor.rgb || "").toUpperCase() === TABLE_HEADER_BG) delete cell.backgroundColor;
  });
  tableStyleRuns(body, hits, on);
  return true;
}

function tableHasColumnHeader(table){
  var row = table && (table.tableRows || [])[0];
  if(!row || !row.tableCells) return false;
  return row.tableCells.some(function(cell){
    return cell && cell.backgroundColor
      && String(cell.backgroundColor.rgb || "").toUpperCase() === TABLE_HEADER_BG;
  });
}

/* 列宽统一：keep-total 前提下等分或按内容比例分。按内容时 CJK 按 2 个西文宽估。 */
function tableColumnWidthsMutate(table, snapshot, tableId, mode){
  var cols = (table && table.tableColumns) || [];
  if(!cols.length) return false;
  var total = 0;
  cols.forEach(function(def){
    var w = def && def.size && def.size.width && isFinite(def.size.width.v) ? def.size.width.v : 0;
    total += w > 0 ? w : 0;
  });
  if(total <= 0) total = 480;
  var widths = [];
  if(mode === "fit"){
    var map = tableCellRangeMap(snapshot, tableId);
    var stream = (snapshot.body && snapshot.body.dataStream) || "";
    var need = cols.map(function(){ return 0; });
    if(map){
      Object.keys(map).forEach(function(key){
        var parts = key.split(",");
        var c = Number(parts[1]);
        if(!(c >= 0 && c < need.length)) return;
        var text = plainText(stream.slice(map[key].start, map[key].end)).replace(/[\n\r]+/g, " ").trim();
        var units = 0;
        for(var i = 0; i < text.length; i++) units += text.charCodeAt(i) > 0x2e7f ? 2 : 1;
        var px = 20 + units * 6.5;
        if(px > need[c]) need[c] = px;
      });
    }
    var sum = need.reduce(function(a, b){ return a + b; }, 0);
    if(sum <= 0) need = cols.map(function(){ return 1; });
    sum = need.reduce(function(a, b){ return a + b; }, 0);
    var min = Math.min(56, total / cols.length);
    widths = need.map(function(px){ return Math.max(min, total * px / sum); });
    /* 夹到下限后可能超过总宽：超出的部分按比例从最宽列扣回来 */
    var over = widths.reduce(function(a, b){ return a + b; }, 0) - total;
    for(var guard = 0; over > 0.5 && guard < 40; guard++){
      var widest = 0;
      for(var wi = 1; wi < widths.length; wi++){ if(widths[wi] > widths[widest]) widest = wi; }
      if(widths[widest] <= min + 0.5) break;
      var take = Math.min(over, (widths[widest] - min) / 2);
      widths[widest] -= take;
      over -= take;
    }
  }else{
    widths = cols.map(function(){ return total / cols.length; });
  }
  var rounded = widths.map(function(w){ return Math.max(20, Math.round(w)); });
  var diff = Math.round(total) - rounded.reduce(function(a, b){ return a + b; }, 0);
  rounded[rounded.length - 1] = Math.max(20, rounded[rounded.length - 1] + diff);
  cols.forEach(function(def, i){
    def.size = { type: 1, width: { v: rounded[i] } };
  });
  table.size = Object.assign({}, table.size, { type: 1, width: { v: rounded.reduce(function(a, b){ return a + b; }, 0) } });
  return true;
}


/* ---- 表格排序 / 筛选（快照层）----
   画布里的表格正文在 dataStream 里，行是连续字节段。排序 = 换行序，
   筛选 = 删掉没命中的行段；两种操作都要把段落与文本 run 的偏移跟着搬。 */

/* 表内每一行在 dataStream 里的字节区间 */
function tableRowSegments(snapshot, tableId){
  var body = snapshot && snapshot.body;
  if(!body || typeof body.dataStream !== "string") return null;
  var meta = null;
  (body.tables || []).forEach(function(t){ if(t && t.tableId === tableId) meta = t; });
  if(!meta) return null;
  var stream = body.dataStream;
  var start = Math.max(0, meta.startIndex);
  var end = Math.min(meta.endIndex, stream.length);
  if(end <= start) return null;
  var rows = [];
  var rowStart = -1;
  for(var p = start; p < end; p++){
    var ch = stream.charAt(p);
    if(ch === DOC_TBL_TOKEN.ROW){ rowStart = p; continue; }
    if(ch === DOC_TBL_ROW_END && rowStart >= 0){
      rows.push({ start: rowStart, end: p + 1 });
      rowStart = -1;
    }
  }
  if(rowStart >= 0) rows.push({ start: rowStart, end: end });
  if(!rows.length) return null;
  return {
    meta: meta, rows: rows,
    head: rows[0].start,
    tail: rows[rows.length - 1].end,
    end: end
  };
}

/* 每格文字：按行列号取值，空白与换行压成空格 */
function tableCellTexts(snapshot, tableId){
  var map = tableCellRangeMap(snapshot, tableId);
  var stream = (snapshot && snapshot.body && snapshot.body.dataStream) || "";
  var out = {};
  if(!map) return out;
  Object.keys(map).forEach(function(key){
    var range = map[key];
    out[key] = plainText(stream.slice(range.start, range.end)).replace(/[\r\n]+/g, " ").trim();
  });
  return out;
}

/* 按给定行序重排表内各行：keep 是原行号数组（0 起）。
   段内偏移按行平移，表后偏移按差值平移，段落与文本 run 一起搬。 */
function tableRowsReorderMutate(snapshot, tableId, keep){
  var body = snapshot && snapshot.body;
  var seg = tableRowSegments(snapshot, tableId);
  var table = tableSourceOf(snapshot, tableId);
  if(!body || !seg || !table || !Array.isArray(table.tableRows)) return false;
  var rows = seg.rows;
  if(!keep || !keep.length || keep.length > rows.length) return false;
  var stream = body.dataStream;
  var parts = [];
  var spans = [];
  var cursor = seg.head;
  keep.forEach(function(i){
    var r = rows[i];
    if(!r) return;
    var len = r.end - r.start;
    parts.push(stream.slice(r.start, r.end));
    spans.push({ oldStart: r.start, oldEnd: r.end, newStart: cursor, newEnd: cursor + len });
    cursor += len;
  });
  if(parts.length !== keep.length) return false;
  var regionStart = seg.meta.startIndex;
  var regionEnd = seg.end;
  var newRegion = stream.slice(regionStart, seg.head) + parts.join("") + stream.slice(seg.tail, regionEnd);
  var delta = newRegion.length - (regionEnd - regionStart);
  /* 表前的正文不动，表尾之后的内容整体后移或前移 */
  spans.unshift({ oldStart: 0, oldEnd: regionStart, newStart: 0, newEnd: regionStart });
  spans.push({ oldStart: regionEnd, oldEnd: Infinity, newStart: regionEnd + delta, newEnd: Infinity });

  function mapPoint(x){
    if(x < regionStart) return x;
    for(var i = 0; i < spans.length; i++){
      var s = spans[i];
      if(x >= s.oldStart && x < s.oldEnd) return s.newStart + (x - s.oldStart);
    }
    return null;
  }
  function mapRange(st, ed){
    var out = [];
    spans.forEach(function(s){
      var a = Math.max(st, s.oldStart);
      var b = Math.min(ed, s.oldEnd);
      if(b <= a) return;
      out.push({ st: s.newStart + (a - s.oldStart), ed: s.newStart + (b - s.oldStart) });
    });
    return out;
  }

  body.dataStream = stream.slice(0, regionStart) + newRegion + stream.slice(regionEnd);
  /* 段落：落在被删行里的直接丢弃 */
  var paras = [];
  (body.paragraphs || []).forEach(function(p){
    if(!p || typeof p.startIndex !== "number") return;
    var at = mapPoint(p.startIndex);
    if(at === null) return;
    p.startIndex = at;
    paras.push(p);
  });
  body.paragraphs = paras.sort(function(a, b){ return a.startIndex - b.startIndex; });
  /* 文本 run：跨行的一段要按行边界切开 */
  var runs = [];
  (body.textRuns || []).forEach(function(run){
    if(!run || typeof run.st !== "number" || typeof run.ed !== "number") return;
    mapRange(run.st, run.ed).forEach(function(part){
      runs.push(Object.assign({}, run, { st: part.st, ed: part.ed }));
    });
  });
  body.textRuns = runs.sort(function(a, b){ return a.st - b.st; });
  (body.sectionBreaks || []).forEach(function(s){
    if(!s || typeof s.startIndex !== "number") return;
    var at = mapPoint(s.startIndex);
    if(at !== null) s.startIndex = at;
  });
  (body.customRanges || []).forEach(function(r){
    if(!r) return;
    if(typeof r.startIndex === "number"){
      var a = mapPoint(r.startIndex);
      if(a !== null) r.startIndex = a;
    }
    if(typeof r.endIndex === "number"){
      var b = mapPoint(r.endIndex);
      if(b !== null) r.endIndex = b;
    }
  });
  (body.customBlocks || []).forEach(function(b){
    if(!b || typeof b.startIndex !== "number") return;
    var at = mapPoint(b.startIndex);
    if(at !== null) b.startIndex = at;
  });
  (body.tables || []).forEach(function(t){
    if(!t) return;
    if(t.tableId === tableId){
      t.startIndex = regionStart;
      t.endIndex = regionStart + newRegion.length;
      return;
    }
    if(typeof t.startIndex === "number"){
      var a = mapPoint(t.startIndex);
      if(a !== null) t.startIndex = a;
    }
    if(typeof t.endIndex === "number"){
      var b = mapPoint(t.endIndex);
      if(b !== null) t.endIndex = b;
    }
  });
  /* 表格元数据：行对象跟着行一起换位 */
  var oldRows = table.tableRows || [];
  table.tableRows = keep.map(function(i){ return oldRows[i]; }).filter(Boolean);
  return true;
}

/* 排序：按列重排数据行，首行表头留在原位。返回保留的行号数组（null 表示不做） */
function tableSortOrderMutate(snapshot, tableId, col, dir){
  var seg = tableRowSegments(snapshot, tableId);
  if(!seg || seg.rows.length < 2) return null;
  var texts = tableCellTexts(snapshot, tableId);
  var rowIdx = [];
  var cells = [];
  for(var r = 1; r < seg.rows.length; r++){
    rowIdx.push(r);
    cells.push([texts[r + "," + col] || ""]);
  }
  var order = tableSortOrder(cells, 0, dir);
  return [0].concat(order.map(function(i){ return rowIdx[i]; }));
}

/* 筛选：只保留命中的数据行 */
function tableFilterOrderMutate(snapshot, tableId, col, op, value){
  var seg = tableRowSegments(snapshot, tableId);
  if(!seg || seg.rows.length < 2) return null;
  var texts = tableCellTexts(snapshot, tableId);
  var keep = [0];
  for(var r = 1; r < seg.rows.length; r++){
    if(tableMatchText(texts[r + "," + col] || "", op, value)) keep.push(r);
  }
  return keep;
}

/* 选区所在小节：取选区之前最近的标题段落 */
function sectionAtOffset(snapshot, offset){
  var body = snapshot && snapshot.body;
  var stream = body && typeof body.dataStream === "string" ? body.dataStream : "";
  var prevEnd = -1, label = "";
  paragraphsSorted(snapshot).forEach(function(p){
    var start = prevEnd + 1, end = p.startIndex;
    if(start >= offset) return;
    var named = p.paragraphStyle && p.paragraphStyle.namedStyleType;
    if(typeof named === "number" && named >= 4 && named <= 9){
      var text = plainText(stream.slice(start, end)).replace(/\s+/g, " ").trim();
      if(text) label = text;
    }
    prevEnd = end;
  });
  return label.slice(0, 120);
}

/* 光标之前最近的非空段落：斜杠 AI 写作以它为素材（空段落本身没有可续写的内容） */
function paragraphBeforeOffset(snapshot, offset){
  var body = snapshot && snapshot.body;
  var stream = body && typeof body.dataStream === "string" ? body.dataStream : "";
  var prevEnd = -1, found = null;
  paragraphsSorted(snapshot).forEach(function(p){
    var start = prevEnd + 1, end = p.startIndex;
    if(start >= offset) return;
    /* 零宽占位不算素材，但原文长度必须保留：AI 替换会用这里的绝对偏移回写 */
    var raw = stream.slice(start, end).replace(/[\u0000-\u001f]/g, "");
    var lead = raw.length - raw.replace(/^\s+/, "").length;
    var text = raw.replace(/\s+$/, "").slice(lead);
    if(text.replace(/[\u200b-\u200d\ufeff]/g, "").trim()) found = { start: start + lead, end: start + lead + text.length, text: text };
    prevEnd = end;
  });
  return found;
}

/* 光标所在段落：空段落判断与「/」快捷插入都依赖它 */
function paragraphAtOffset(snapshot, offset){
  var body = snapshot && snapshot.body;
  var stream = body && typeof body.dataStream === "string" ? body.dataStream : "";
  var paras = (body && body.paragraphs) || [];
  var hit = null, idx = -1;
  for(var i = 0; i < paras.length; i++){
    var p = paras[i];
    if(!p || typeof p.startIndex !== "number") continue;
    if(p.startIndex <= offset){ hit = p; idx = i; }
    else break;
  }
  if(!hit) return null;
  var next = idx + 1 < paras.length && typeof paras[idx + 1].startIndex === "number"
    ? paras[idx + 1].startIndex : stream.length;
  var raw = stream.slice(hit.startIndex, Math.max(hit.startIndex, next - 1))
    .replace(/[\u0000-\u001f]/g, "");
  return {
    startIndex: hit.startIndex, endIndex: next, text: raw, trimmed: raw.trim(),
    namedStyle: hit.paragraphStyle && typeof hit.paragraphStyle.namedStyleType === "number"
      ? hit.paragraphStyle.namedStyleType : 1
  };
}

/* 表格随版心自适应：对标飞书/语雀，新建表格默认铺满文字列。
   MODERN 版式左右留白取 vendor 默认 200/3，文字列宽 = 纸宽 − 2×留白。
   规则（既铺满默认表，也保住导入/手工排版的宽度）：
   1) 没有列宽信息 → 等分铺满；列宽近似相等（默认表）→ 按比例铺满；
   2) 已经超出文字列 → 按比例收窄，避免溢出；
   3) 已经等于文字列 → 原样保留宽度（只同步单元格尺寸），避免每次打开都重写快照；
   4) 比文字列窄且列宽有差异（Word 导入、用户拖拽/设宽过的表）→ 保留原宽度。
   列宽不小于 minWidth；收窄时从最宽的列逐列扣减，保证合计正好等于文字列。
   合并单元格的 cell.size 同步为跨度合计；行高保持 hRule=AUTO，内容多了自动撑开。 */
var DOC_TEXT_MARGIN = 200 / 3;
function fitSnapshotTables(snapshot){
  var tables = snapshot && snapshot.tableSource;
  if(!tables) return;
  var pageWidth = (snapshot.documentStyle && snapshot.documentStyle.pageSize && snapshot.documentStyle.pageSize.width) || DOC_PAGE_WIDTH;
  var target = Math.round(pageWidth - DOC_TEXT_MARGIN * 2);
  if(!(target > 120)) return;
  Object.keys(tables).forEach(function(tableId){
    var table = tables[tableId];
    if(!table || !Array.isArray(table.tableColumns) || !table.tableColumns.length) return;
    var cols = table.tableColumns;
    var count = cols.length;
    /* 列数多到每列不足 1px：保持原样，交给横向滚动，避免算出负宽度 */
    if(count > target) return;
    var widths = cols.map(function(col){
      var w = col && col.size && col.size.width && isFinite(col.size.width.v) ? col.size.width.v : 0;
      return w > 0 ? w : 0;
    });
    var total = widths.reduce(function(sum, w){ return sum + w; }, 0);
    var complete = widths.every(function(w){ return w > 0; });
    var same = complete && widths.every(function(w){ return Math.abs(w - widths[0]) <= 1; });
    /* 已经是版心宽，或比版心窄且列宽有差异（导入/自定义）：保留原宽度，只同步单元格尺寸 */
    var keepWidths = complete && total > 0 && (Math.abs(total - target) <= 1 || (total < target && !same));
    var minWidth = Math.max(1, Math.min(24, Math.floor(target / count)));
    var next = widths.slice();
    if(keepWidths){
      /* 原样保留 */
    }else if(total > 0){
      var scale = target / total, used = 0;
      for(var i = 0; i < next.length; i++){
        next[i] = Math.max(minWidth, Math.round(widths[i] * scale));
        used += next[i];
      }
      var diff = target - used;
      if(diff > 0){
        next[next.length - 1] += diff;
      }else if(diff < 0){
        /* 抬到最小宽后超出合计：从最宽的列依次扣减，仍不低于 minWidth */
        var need = -diff;
        while(need > 0){
          var widest = -1;
          for(var m = 0; m < next.length; m++){
            if(next[m] > minWidth && (widest < 0 || next[m] > next[widest])) widest = m;
          }
          if(widest < 0) break;
          var take = Math.min(need, next[widest] - minWidth);
          next[widest] -= take;
          need -= take;
        }
      }
    }else{
      var even = Math.floor(target / next.length);
      for(var j = 0; j < next.length; j++) next[j] = even;
      next[next.length - 1] += target - even * next.length;
    }
    for(var k = 0; k < cols.length; k++){
      cols[k].size = { type: 1, width: { v: next[k] } };
    }
    table.size = Object.assign({}, table.size, {
      type: 1,
      width: { v: next.reduce(function(sum, w){ return sum + w; }, 0) }
    });
    (table.tableRows || []).forEach(function(row){
      var cells = row && row.tableCells;
      if(!Array.isArray(cells)) return;
      var base = row.gridBefore || 0;
      for(var ci = 0; ci < cells.length; ci++){
        var cell = cells[ci];
        if(!cell || cell.rowSpan === 0 || cell.columnSpan === 0) continue;
        var span = Math.max(1, cell.columnSpan || 1), sum = 0;
        for(var c = base + ci; c < Math.min(next.length, base + ci + span); c++) sum += next[c];
        if(sum > 0) cell.size = { type: 1, width: { v: sum } };
      }
    });
  });
}

/* 编辑纸面宽度对齐容器：Univer 的 fit-width 会把 960 宽纸面等比缩到容器宽
   （1440 窗口下约 0.93，H2 20px 变 18.7px），字号和阅读态对不上。
   MODERN 版式的左右留白是固定 66.67（不认 marginLeft/Right），所以直接把纸面宽度
   设成容器宽，缩放比保持 1，字号与阅读态一致。纸面窄到「留白 + 最宽表格」放不下，
   或窄屏（<700）按比例缩放更好看时，退回 960 纸面交给 fit-width 等比缩小。 */
var DOC_MIN_FIT_HOST = 700;
function snapshotMaxTableWidth(snapshot){
  var tables = snapshot && snapshot.tableSource, max = 0;
  if(!tables) return max;
  Object.keys(tables).forEach(function(id){
    var t = tables[id];
    var w = t && t.size && t.size.width && isFinite(t.size.width.v) ? t.size.width.v : 0;
    if(w > max) max = w;
  });
  return max;
}
function fitEditorPageToHost(container, tableW, gutter, minWidth){
  var hostW = 0;
  try{ hostW = Math.floor(container.getBoundingClientRect().width || 0); }catch(e){ hostW = 0; }
  var floor = typeof minWidth === "number" ? minWidth : DOC_MIN_FIT_HOST;
  var minHost = Math.max(floor, Math.ceil(DOC_TEXT_MARGIN + (tableW || 0)) + 1);
  if(hostW < minHost) return null;
  /* gutter 是防横向滚动条的安全余量；就地编辑要和阅读态同一文字列宽，纸面正好铺满容器 */
  var pad = typeof gutter === "number" ? gutter : 12;
  return { width: Math.min(hostW - pad, DOC_PAGE_WIDTH) };
}

/* 飞书式连续纸面：Univer 默认会画页边框和正文区四角标记，
   编辑态样式下这些属于多余装饰，统一置透明，纸面交给外层白底。 */
function flattenDocCanvas(univer, unitId){
  var tries = 0;
  function findBg(){
    var inj = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
    var RDS = window.UniverDocsUi && window.UniverDocsUi.DocsRenderService;
    var rds = inj && RDS ? inj.get(RDS) : null;
    var rm = rds && rds._renderManagerService;
    var ru = rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
    if(!ru) return null;
    var ctx = ru._renderContext || ru._context;
    var comps = (ctx && ctx.components) || ru.components;
    return comps && typeof comps.get === "function" ? comps.get("__Document_Render_Background__") : null;
  }
  function apply(){
    try{
      var bg = findBg();
      if(bg && typeof bg.setFillColors === "function"){
        /* 布局完成时 Univer 会再同步一次页色，包一层保证始终透明 */
        if(!bg.__hgFlat){
          bg.__hgFlat = true;
          var orig = bg.setFillColors.bind(bg);
          bg.setFillColors = function(){
            return orig("transparent", "transparent", "transparent", "transparent");
          };
          bg.makeDirty && bg.makeDirty(true);
        }
        return true;
      }
    }catch(ex){ /* 版本差异忽略 */ }
    return false;
  }
  if(apply()) return;
  var timer = setInterval(function(){
    if(apply() || ++tries > 30) clearInterval(timer);
  }, 100);
}

/* ---- 纯文本 Markdown 粘贴 ----
   企微/飞书文档「复制为 Markdown」后直接 ⌘V，剪贴板里没有 text/html，
   Univer 只会按纯文本插入。这里识别常见 Markdown 结构，先转 HTML 再走
   Univer 自己的粘贴管线，标题/列表/引用/代码/表格与富文本粘贴同等还原。 */
var markedPromise = null;

function ensureMarked(){
  if(window.marked) return Promise.resolve(window.marked);
  if(markedPromise) return markedPromise;
  markedPromise = loadTag("script", API.url("/vendor/markdown/marked.min.js"))
    .then(function(){ return window.marked; })
    .catch(function(ex){ markedPromise = null; throw ex; });
  return markedPromise;
}

/* 只在出现明确结构时转换，避免把普通多行文本误判成 Markdown。
   标题、围栏代码、表格、分隔线、多行列表、引用记强信号；
   链接、加粗、行内代码等单独出现时不够，需要组合命中。 */
function looksLikeMarkdown(text){
  var lines = String(text || "").split(/\r?\n/);
  var strong = 0, inline = 0, fence = false;
  for(var i = 0; i < lines.length && i < 500; i++){
    var ln = lines[i];
    if(/^\s*```/.test(ln)){ strong += 2; fence = !fence; continue; }
    if(fence) continue;
    if(!ln.trim()) continue;
    if(/^\s{0,3}#{1,6}\s+\S/.test(ln)){ strong += 2; continue; }
    if(/^\s{0,3}>\s+\S/.test(ln)){ strong++; continue; }
    if(/^\s{0,3}(?:[-*+]|\d{1,3}[.)])\s+\S/.test(ln)){ strong++; continue; }
    if(/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(ln)){ strong++; continue; }
    if(/^\s*\|.*\|\s*$/.test(ln) && /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(lines[i + 1] || "")){ strong += 2; continue; }
    if(/!\[[^\]]*\]\([^)\s]+/.test(ln)){ strong++; continue; }
    if(/\[[^\]]+\]\([^)\s]+\)/.test(ln)){ inline++; continue; }
    if(/\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`/.test(ln)) inline++;
  }
  return strong >= 2 || inline >= 2 || (strong >= 1 && inline >= 1);
}

function markdownToHtml(text){
  try{
    return window.marked ? window.marked.parse(text, { gfm: true, breaks: false }) : "";
  }catch(ex){
    return "";
  }
}

/* 围栏语言常用全称/别名（```javascript、```bash、```c++），先映射到目录里的稳定值，
   目录里没有的按纯文本处理，避免脏值进快照 */
var MD_LANG_ALIAS = {
  javascript: "js", jsx: "js", typescript: "ts", tsx: "ts", node: "js",
  bash: "shell", sh: "shell", zsh: "shell", console: "shell",
  py: "python", python3: "python", golang: "go",
  "c++": "cpp", "c#": "csharp", cs: "csharp", objc: "objectivec", "objective-c": "objectivec",
  yml: "yaml", htm: "html", html5: "html", xhtml: "html", svg: "xml",
  mysql: "sql", postgres: "pgsql", postgresql: "pgsql", mssql: "sql",
  md: "markdown", make: "makefile", docker: "dockerfile", ps1: "powershell",
  plaintext: "", plain: "", text: "", txt: ""
};
function resolveMarkdownLang(v){
  var key = String(v || "").trim().toLowerCase();
  if(!key) return "";
  if(Object.prototype.hasOwnProperty.call(MD_LANG_ALIAS, key)) return normalizeCodeLang(MD_LANG_ALIAS[key]);
  return normalizeCodeLang(key);
}

/* 围栏代码块交给 Univer 前做两件事：
   1) 取出 language-xx（Univer 转换器会丢弃 <code> 的 class，语言随后写回 blockRanges）；
   2) 去掉围栏内容末尾的格式换行，否则块内会多出一个空段落（重开时表现为尾部多一行空行）。
   其余节点原样返回，标题/列表/表格仍由 Univer 自己的管线还原。 */
function prepareMarkdownCodeBlocks(html){
  var langs = [], texts = [];
  try{
    var root = document.createElement("div");
    root.innerHTML = html || "";
    Array.prototype.forEach.call(root.querySelectorAll("pre"), function(pre){
      var code = pre.querySelector("code") || pre;
      var cls = String((code.getAttribute && code.getAttribute("class")) || pre.getAttribute("class") || "");
      var m = /(?:^|\s)language-([A-Za-z0-9_+#.-]+)/.exec(cls);
      langs.push(m ? m[1] : "");
      var last = code.lastChild;
      while(last && last.nodeType === 3 && !last.nodeValue){
        code.removeChild(last);
        last = code.lastChild;
      }
      if(last && last.nodeType === 3){
        last.nodeValue = last.nodeValue.replace(/\r\n?/g, "\n").replace(/\n$/, "");
      }
      texts.push(code.textContent);
    });
    return { html: root.innerHTML, langs: langs, texts: texts };
  }catch(ex){
    return { html: html, langs: langs, texts: texts };
  }
}

var imgSizeCache = {};
function loadImageSize(src){
  if(!src) return Promise.resolve(null);
  if(Object.prototype.hasOwnProperty.call(imgSizeCache, src)) return imgSizeCache[src];
  var task = new Promise(function(resolve){
    var timer = setTimeout(function(){ resolve(null); }, 3000);
    var probe = new Image();
    probe.onload = function(){
      clearTimeout(timer);
      var ok = probe.naturalWidth > 0 && probe.naturalHeight > 0;
      resolve(ok ? { w: probe.naturalWidth, h: probe.naturalHeight } : null);
    };
    probe.onerror = function(){ clearTimeout(timer); resolve(null); };
    try{ probe.src = src; }catch(e){ clearTimeout(timer); resolve(null); }
  });
  imgSizeCache[src] = task;
  return task;
}

function imgCssPx(value, unit){
  var n = parseFloat(value);
  if(!isFinite(n) || n <= 0) return 0;
  /* pt 与 CSS 像素按 96dpi 换算，与浏览器渲染 Word 图的视觉效果一致 */
  return /^pt$/i.test(unit || "") ? n * 4 / 3 : n;
}

/** 读取 img 上已有的尺寸声明，优先级：data-size → 行内 style → width/height 属性 → 快照导出数据 */
function imgDeclaredSize(img){
  var w = 0, h = 0;
  var m = /^\s*([\d.]+)px?\s*,\s*([\d.]+)px?\s*$/i.exec(img.getAttribute("data-size") || "");
  if(m){ w = parseFloat(m[1]); h = parseFloat(m[2]); }
  var style = img.getAttribute("style") || "";
  if(!(w > 0)){
    var sw = /(?:^|;)\s*width\s*:\s*([\d.]+)\s*(px|pt)?\s*(?=;|$)/i.exec(style);
    if(sw) w = imgCssPx(sw[1], sw[2]);
  }
  if(!(h > 0)){
    var sh = /(?:^|;)\s*height\s*:\s*([\d.]+)\s*(px|pt)?\s*(?=;|$)/i.exec(style);
    if(sh) h = imgCssPx(sh[1], sh[2]);
  }
  if(!(w > 0)) w = parseInt(img.getAttribute("width") || "", 10) || 0;
  if(!(h > 0)) h = parseInt(img.getAttribute("height") || "", 10) || 0;
  if(!(w > 0)) w = parseFloat(img.getAttribute("data-doc-transform-width") || "") || 0;
  if(!(h > 0)) h = parseFloat(img.getAttribute("data-doc-transform-height") || "") || 0;
  if(!(w > 0)) w = parseFloat(img.getAttribute("data-width") || "") || 0;
  if(!(h > 0)) h = parseFloat(img.getAttribute("data-height") || "") || 0;
  return { w: w, h: h };
}

function fitImageElement(img){
  var size = imgDeclaredSize(img);
  var w = size.w, h = size.h;
  var apply = function(dw, dh){
    if(dw > 0) img.setAttribute("width", String(Math.max(1, Math.round(dw))));
    if(dh > 0) img.setAttribute("height", String(Math.max(1, Math.round(dh))));
  };
  if(w > 0 && h > 0){
    apply(w, h);
    return Promise.resolve();
  }
  /* 缺少一维或完全没有尺寸时才探测原图：Univer 导入对无尺寸图按 100×100 建图，
     宽高只给一个时另一维也固定 100，必须补成成对数值 */
  return loadImageSize(img.getAttribute("src") || "").then(function(nat){
    var ratio = nat ? nat.h / nat.w : 0.75;
    if(w > 0){
      apply(w, w * ratio);
    }else if(h > 0){
      apply(h / ratio, h);
    }else{
      var base = nat ? nat.w : 0;
      /* 与 Univer 粘贴同口径：宽取原图像素、上限 500；读不到尺寸用 480×360 兜底 */
      var width = base > 0 ? Math.min(500, base) : 480;
      apply(width, width * ratio);
    }
  });
}

/**
 * HTML 导入 Univer 前补齐图片宽高。Word/旧富文本里的 <img> 常常只有 src，
 * Univer 会按 100×100 建图：阅读页按原图像素正常显示，编辑态却缩成小图。
 * 返回补好 width/height 属性的 HTML；读不到原图时给保守尺寸，保证不退回 100×100。
 */
export function fitHtmlImageSizes(html){
  if(!html || html.indexOf("<img") < 0) return Promise.resolve(html);
  var doc;
  try{
    doc = new DOMParser().parseFromString('<div id="hg-imgsize-root">' + html + "</div>", "text/html");
  }catch(e){
    return Promise.resolve(html);
  }
  var root = doc.getElementById("hg-imgsize-root");
  if(!root) return Promise.resolve(html);
  var imgs = Array.prototype.slice.call(root.querySelectorAll("img"));
  if(!imgs.length) return Promise.resolve(html);
  return Promise.all(imgs.map(fitImageElement)).then(function(){
    return root.innerHTML;
  });
}

/**
 * 在 container 内挂载一个 Univer 文档视图。
 * opts: { container, snapshot, html, readOnly, title, onDirty }
 * snapshot 为空时用 html 现场转换（旧 html 正文与导入文件走同一入口）
 * 返回 handle：save/getSnapshot/getText/setReadOnly/scrollToIndex/getSelection/execute/dispose
 */
export async function openDocView(opts){
  function cancelled(){
    return !!(opts && typeof opts.isCancelled === "function" && opts.isCancelled());
  }
  /* vendor 已被其它入口加载过时，也要为本次 Worker 取源开一轮进度 */
  if(!loadState.active){
    emitLoadProgress({ active: true, phase: "正在准备编辑器", done: 0, total: 1, startedAt: Date.now() });
  }
  await ensureVendor({ worker: true });
  /* 等 vendor 期间用户可能已退出编辑：此时不能再往容器里写画布，
     否则会把已经恢复的阅读内容覆盖成一张空白的旧编辑器 */
  if(cancelled()) throw cancelLoadError();
  ensureStyle();
  applyDocTheme();
  if(loadState.active) emitLoadProgress({ phase: "正在准备文档排版" });
  var workerUrl = await docsWorkerUrl();
  countLoaded("worker");
  if(cancelled()) throw cancelLoadError();
  var U = window.UniverCore;
  var container = opts.container;
  if(!container) throw new Error("缺少文档容器");
  if(cancelled()) throw cancelLoadError();
  /* 必须用独立 id：若复用容器自身 id，Univer 的 getElementById 会命中外层容器，
     直接把外层 innerHTML 清空，内层 .univer-doc-host 包装（含只读类）会被销毁 */
  var hostId = "univerDocHost" + (++hostSeq);
  container.innerHTML = '<div class="univer-doc-host' + (opts.readOnly ? " univer-doc-readonly" : "") + '"></div>';
  var host = container.firstChild;
  host.id = hostId;

  var univer = new U.Univer({ locale: U.LocaleType.ZH_CN, locales: localePack() });
  var api = null;
  var clipHook = null;
  var clip = null;
  var pasteCleanup = null;
  var linkSub = null;
  var codeBlockCmdDisp = null;
  var codeBlockMenuDone = false;
  var codeBoundaryHook = null;
  var codeBoundaryDone = false;
  var codeCtxCleanup = null;
  var codeBarPool = [];
  var codeBarMenuEl = null;
  var codeBarMenuBlockId = "";
  var codeBarTimer = null;
  var codeBarRaf = 0;
  var codeBarBound = false;
  var codeBarCleanup = null;
  var decoratedCommentIds = [];
  /* 评论高亮是视图装饰：不落库、不置脏，保存时从快照里剔掉 */
  var decoratingComments = false;
  var decorationMuteUntil = 0;
  /* 纸面按当前容器宽对齐（视图级），保存时还原快照里的规范纸面（见 cleanSnapshot） */
  var pageGeometry = null;
  var MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
  try{
    univer.registerPlugin(window.UniverEngineRender.UniverRenderEnginePlugin);
    /* 飞书式单行工具栏：不渲染「开始 / 插入 / 视图」页签，所有按钮并到一行 */
    univer.registerPlugin(window.UniverUi.UniverUIPlugin, {
      container: hostId,
      headerMenu: false,
      ribbonType: "simple",
      footer: false
    });
    /* 正文图片 / 附件图走 drawing 服务；必须先于文档插件注册，否则画布只排文字不画图 */
    if(window.UniverDrawing && window.UniverDrawing.UniverDrawingPlugin){
      univer.registerPlugin(window.UniverDrawing.UniverDrawingPlugin);
    }
    if(window.UniverDrawingUi && window.UniverDrawingUi.UniverDrawingUIPlugin){
      univer.registerPlugin(window.UniverDrawingUi.UniverDrawingUIPlugin);
    }
    univer.registerPlugin(window.UniverDocs.UniverDocsPlugin);
    /* 页面按容器宽度等比缩放：不再出现横向滚动条，窄窗口自动缩小，接近飞书/企微的自适应纸面 */
    univer.registerPlugin(window.UniverDocsUi.UniverDocsUIPlugin, {
      fitToWidth: { mode: "fit-width", target: "container", container: hostId, paddingX: 0, align: "start", minScale: 0.35, maxScale: 1 }
    });
    /* 文档正文里的图片：docs-drawing 把正文 drawing 接到画布渲染，少了它图片只占位不上屏 */
    if(window.UniverDocsDrawing && window.UniverDocsDrawing.UniverDocsDrawingPlugin){
      univer.registerPlugin(window.UniverDocsDrawing.UniverDocsDrawingPlugin);
    }
    if(window.UniverDocsDrawingUi && window.UniverDocsDrawingUi.UniverDocsDrawingUIPlugin){
      univer.registerPlugin(window.UniverDocsDrawingUi.UniverDocsDrawingUIPlugin);
    }
    univer.registerPlugin(window.UniverDocs.UniverDocsLayoutWorkerPlugin, {
      workerFactory: function(){ return new Worker(workerUrl, { type: "module" }); }
    });
    api = window.UniverCoreFacade.FUniver.newAPI(univer);
    var unitId = "hg-doc-" + Date.now().toString(36) + "-" + (++hostSeq);
    var snapshot = opts.snapshot
      ? normalizeSnapshotCodeFont(normalizeSnapshotNewlines(Object.assign({}, opts.snapshot)))
      : htmlToSnapshot(await fitHtmlImageSizes(opts.html || "<p></p>"), unitId);
    snapshot.id = unitId;
    snapshot.title = opts.title || "文档";
    /* 连续纸面：Univer 的 documentFlavor 1=TRADITIONAL（Word 式 A4 分页）、2=MODERN（Notion 式连续）。
       分页版式会在页尾留白并把跨页表格断开，页缝又被下方 CSS 压成白色，看起来就是表格中间平白断掉；
       这里统一用 MODERN，正文 1.7 倍行距，顶边距收窄，页首留白交给页面内标题块 */
    try{
      var ds = snapshot.documentStyle || (snapshot.documentStyle = {});
      ds.marginTop = 12;
      ds.documentFlavor = 2;
      /* 旧快照 / 导入文档常带 794 窄纸：fit-width 受 maxScale=1 限制不会放大，
         纸面会在 960 画布里左对齐并空出右侧一列，这里把纸面拉到与阅读态正文列同宽 */
      if(ds.pageSize && ds.pageSize.width && ds.pageSize.width < DOC_PAGE_WIDTH){
        ds.pageSize.width = DOC_PAGE_WIDTH;
      }
      /* 段距与阅读态 .markdown-body p 的 margin:10px 对齐：默认段后 12 会让整篇比阅读态
         每段多 2px，长文累计偏移一屏、双击落点虽已锚定，通读时仍能看出节奏不同。
         行距 1.64 不是随意值：Univer 的倍数乘的是字体自然行高，1.7 实测 26.5px，
         调到 1.64 才落到阅读态 CSS line-height:1.7 的 25.5px。 */
      ds.defaultParagraphStyle = Object.assign({}, ds.defaultParagraphStyle,
        { lineSpacing: 1.64, spaceAbove: { v: 0 }, spaceBelow: { v: 10 } });
      /* 表格先按规范纸面（960）定宽，再按容器改纸面：版心宽度与字号保持一致 */
      fitSnapshotTables(snapshot);
      /* 就地编辑把纸面压到容器宽（正文顶满、15px 字号不变）；窄屏也不退回 960 缩放 */
      var fitted = fitEditorPageToHost(container, snapshotMaxTableWidth(snapshot),
        typeof opts.bodyInset === "number" ? 0 : 12,
        typeof opts.bodyInset === "number" ? 320 : undefined);
      pageGeometry = {
        canonical: { pageSize: ds.pageSize ? Object.assign({}, ds.pageSize) : null },
        fitted: fitted
      };
      if(fitted){
        /* HTML 转出来的快照没有 documentStyle.pageSize：按 MODERN 默认纸（960×A4 高）补上 */
        ds.pageSize = Object.assign({ width: DOC_PAGE_WIDTH, height: 1124 }, ds.pageSize || {}, { width: fitted.width });
      }
    }catch(e){ /* 结构差异忽略 */ }
    /* 新建/导入/草稿恢复的快照 id 与当前文档不同：drawings 里的 unitId 同步改掉，否则图片可能不渲染 */
    try{
      var drawings = snapshot.drawings || (snapshot.body && snapshot.body.drawings);
      if(drawings) Object.keys(drawings).forEach(function(k){
        var item = drawings[k];
        if(!item) return;
        item.unitId = unitId;
        item.subUnitId = unitId;
        /* HTML 转换经常把站内附件地址也标成 BASE64，渲染器会按 base64 解码失败而不画图 */
        var src = String(item.source || "");
        var dataLike = /^data:/i.test(src);
        if(!dataLike && /^[A-Za-z0-9+/=\s]+$/.test(src.slice(0, 64)) && src.length > 256) dataLike = true;
        item.imageSourceType = dataLike
          ? ((U.ImageSourceType && U.ImageSourceType.BASE64) || "BASE64")
          : ((U.ImageSourceType && U.ImageSourceType.URL) || "URL");
      });
      /* HTML 转快照时 drawingsOrder 可能为空：画布只按 order 取图，补齐后图片才会画出来 */
      if(drawings){
        var order = Array.isArray(snapshot.drawingsOrder) ? snapshot.drawingsOrder.slice() : [];
        Object.keys(drawings).forEach(function(k){ if(order.indexOf(k) < 0) order.push(k); });
        snapshot.drawingsOrder = order.filter(function(k){ return !!drawings[k]; });
        /* 正文图片由 docs-drawing 插件按「插件资源」装载：快照 resources 里没有这项，
           插件就只把图当占位、不注册到画布，编辑态永远看不到图。 */
        if(snapshot.drawingsOrder.length){
          var resources = Array.isArray(snapshot.resources) ? snapshot.resources.filter(function(r){
            return !r || r.name !== "DOC_DRAWING_PLUGIN";
          }) : [];
          resources.push({
            name: "DOC_DRAWING_PLUGIN",
            data: JSON.stringify({ data: drawings, order: snapshot.drawingsOrder })
          });
          snapshot.resources = resources;
        }
      }
    }catch(e){ /* 结构差异忽略 */ }
    if(loadState.active) emitLoadProgress({ phase: "正在渲染正文" });
    api.createDocument(snapshot);
    var doc = api.getDocument(unitId);
    if(!doc) throw new Error("文档初始化失败");
    flattenDocCanvas(univer, unitId);
    /* 快照里若残留旧评论装饰，先纳入跟踪，下一次同步会把失效的删掉 */
    try{
      var initDecos = doc.save();
      ((initDecos && initDecos.body && initDecos.body.customDecorations) || []).forEach(function(d){
        var did = String(d && d.id || "");
        if(did.indexOf("hgcmt-") === 0) decoratedCommentIds.push(did.slice(6));
      });
    }catch(e){ /* 结构差异忽略 */ }
    /* Univer 自带的选区格式浮条与站内浮条（格式 / 评论 / 链接 / 引用）重叠：
       样式里隐藏自带浮条，格式统一走站内选区浮条 */
    /* 粘贴图片：交给业务层上传到站内附件，快照里只存 URL（避免 base64 撑爆正文体积） */
    if(typeof opts.onPasteImage === "function"){
      try{
        var clipInjector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
        clip = clipInjector && window.UniverDocsUi.IDocClipboardService
          ? clipInjector.get(window.UniverDocsUi.IDocClipboardService) : null;
        if(clip && typeof clip.addClipboardHook === "function"){
          clipHook = clip.addClipboardHook({
            onBeforePasteImage: function(file){
              return Promise.resolve(opts.onPasteImage(file)).then(function(img){
                if(!img || !img.url) return null;
                return { source: img.url, imageSourceType: U.ImageSourceType.URL };
              }).catch(function(){ return null; });
            }
          });
        }
      }catch(ex){ /* 版本差异：退回编辑器自带的 base64 粘贴 */ }
    }
    /* 纯文本 Markdown 粘贴：只拦截没有 text/html 来源的剪贴板，富文本粘贴不受影响 */
    if(!opts.readOnly){
      ensureMarked().catch(function(){ /* 预加载失败时不做拦截，退回纯文本粘贴 */ });
      if(!clip){
        try{
          var mdInjector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
          clip = mdInjector && window.UniverDocsUi.IDocClipboardService
            ? mdInjector.get(window.UniverDocsUi.IDocClipboardService) : null;
        }catch(ex){ clip = null; }
      }
      if(clip && typeof clip.legacyPaste === "function"){
        /* 粘贴落在 Univer 的离屏选区容器里，它可能挂在 host 之外，必须在 document 上过滤本单元的容器 */
        var selContainerId = "univer-doc-selection-container-" + unitId;
        var onPasteMarkdown = function(ev){
          var target = ev.target;
          if(!target || typeof target.closest !== "function" || !target.closest("#" + selContainerId)) return;
          var cd = ev.clipboardData;
          if(!cd) return;
          var html = "", text = "";
          try{ html = cd.getData("text/html") || ""; }catch(e){ /* 部分浏览器不让读 */ }
          if(html.trim()) return;
          try{ text = cd.getData("text/plain") || ""; }catch(e){ return; }
          if(!text || text.length > 200000 || !looksLikeMarkdown(text)) return;
          /* 必须在事件里同步截断，Univer 的隐藏输入框随后会按纯文本处理 */
          ev.preventDefault();
          ev.stopPropagation();
          var deliver = function(){
            var prepared = prepareMarkdownCodeBlocks(markdownToHtml(text) || "");
            var prevIds = [];
            if(prepared.langs.length){
              try{ prevIds = codeRangesOf(doc.save()).map(function(r){ return r.blockId; }); }
              catch(e){ /* 拿不到按新块处理 */ }
            }
            /* 与导入路径同一套归一：em/删除线/高亮/行内代码/任务清单/表头粗体
               都要先换成 Univer 剪贴板认得的等价结构，否则粘贴结果会变形 */
            var run = clip.legacyPaste({ html: normalizeHtmlForUniver(prepared.html || ""), text: text, files: [], unitId: unitId });
            if(prepared.langs.length){
              /* 围栏代码在快照里是「一个段落 + 原文 LF」，粘贴落定后按重开口径归一 */
              Promise.resolve(run).then(function(){
                queuePasteCodeFix(prevIds, prepared.langs, prepared.texts);
              }, function(){ /* 插入失败：用户可以重按一次粘贴 */ });
            }
            return run;
          };
          var run = window.marked ? deliver() : ensureMarked().then(deliver, function(){
            /* 转换库没加载成功：退回普通纯文本粘贴，至少不吞掉内容 */
            return clip.legacyPaste({ html: "", text: text, files: [], unitId: unitId });
          });
          run.catch(function(){ /* 插入失败：用户可以重按一次粘贴 */ });
        };
        document.addEventListener("paste", onPasteMarkdown, true);
        pasteCleanup = function(){ document.removeEventListener("paste", onPasteMarkdown, true); };
      }
      /* 富文本剪贴板里的 <pre>（飞书/IDE/网页代码块）走 Univer 原管线，
         落进快照后和 Markdown 围栏是同一种坏结构，这里不拦截默认粘贴，只做粘贴后归一 */
      var rawSelContainerId = "univer-doc-selection-container-" + unitId;
      var onPastePreFix = function(ev){
        var target = ev.target;
        if(!target || typeof target.closest !== "function" || !target.closest("#" + rawSelContainerId)) return;
        var cd = ev.clipboardData;
        if(!cd) return;
        var html = "";
        try{ html = cd.getData("text/html") || ""; }catch(e){ return; }
        if(!/<pre[\s>]/i.test(html)) return;
        /* 原生粘贴由 Univer 异步处理，晚一拍再开始核对，避免在粘贴 mutation 落定前替换快照 */
        setTimeout(function(){ queuePasteCodeFix(null, [], []); }, 120);
      };
      document.addEventListener("paste", onPastePreFix, true);
      var cleanupMarkdownPaste = pasteCleanup;
      pasteCleanup = function(){
        if(cleanupMarkdownPaste) cleanupMarkdownPaste();
        document.removeEventListener("paste", onPastePreFix, true);
      };
    }
    /* 1.3.0 的 FDocument 没有 setReadOnly，只读走文档权限（getPermission）；
       取不到也只降级为「可见但未禁写」，不能回滚挂载——否则正文空白，只读用户连划词都无从谈起 */
    if(opts.readOnly){
      try{
        var docPerm = typeof doc.getPermission === "function" ? doc.getPermission() : null;
        if(docPerm && typeof docPerm.setReadOnly === "function") await docPerm.setReadOnly();
      }catch(ex){ /* 只读增强失败：保留正文可看 */ }
    }
  }catch(ex){
    try{ univer.dispose(); }catch(e){ /* 忽略 */ }
    finishLoad(false);
    throw ex;
  }

  var dirtySub = null;

  function injector(){
    return typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
  }
  function execAsync(id, params){
    try{
      var inj = injector();
      var cmds = inj && U.ICommandService ? inj.get(U.ICommandService) : null;
      if(!cmds) return Promise.resolve(false);
      /* 命令 handler 返回 false 时 executeCommand 也会解析成 false，不能一律当成功 */
      return Promise.resolve(cmds.executeCommand(id, params)).then(function(res){ return res !== false; }, function(){ return false; });
    }catch(ex){
      return Promise.resolve(false);
    }
  }
  /* 同步执行命令：表格结构改动要立刻知道成功与否，走 ICommandService.syncExecuteCommand */
  function execSync(id, params){
    try{
      var inj = injector();
      var cmds = inj && U.ICommandService ? inj.get(U.ICommandService) : null;
      if(!cmds) return false;
      return !!cmds.syncExecuteCommand(id, params);
    }catch(ex){
      return false;
    }
  }

  /* ---- 表格：选区解析 + 快照替换 ----
     合并/拆分/列宽/单元格属性只改 snapshot.tableSource，正文流不变；
     统一走 doc.command-replace-snapshot（RichTextEditingMutation，可撤销）。 */
  /* 选区服务与命令服务都在 injector 上；取不到时按「无选区」处理 */
  function tableRenderSelection(){
    try{
      var injector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
      var R = window.UniverEngineRender, UI = window.UniverDocsUi;
      if(!injector || !R || !R.IRenderManagerService || !UI || !UI.DocSelectionRenderService) return null;
      var rm = injector.get(R.IRenderManagerService);
      var unit = rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
      return unit && typeof unit.with === "function" ? unit.with(UI.DocSelectionRenderService) : null;
    }catch(ex){ return null; }
  }
  /* 拖选跨行时 Univer 会按行拆成多条 rect range，这里合并成同一张表的包围矩形 */
  function rectUnion(rects){
    var tableId = "", out = null;
    for(var i = 0; i < (rects ? rects.length : 0); i++){
      var rr = rects[i];
      if(!rr || !rr.tableId || typeof rr.startRow !== "number") continue;
      if(!tableId) tableId = rr.tableId;
      if(rr.tableId !== tableId) continue;
      if(!out) out = { tableId: tableId, r1: rr.startRow, c1: rr.startColumn, r2: rr.endRow, c2: rr.endColumn };
      else{
        out.r1 = Math.min(out.r1, rr.startRow); out.c1 = Math.min(out.c1, rr.startColumn);
        out.r2 = Math.max(out.r2, rr.endRow); out.c2 = Math.max(out.c2, rr.endColumn);
      }
    }
    return out;
  }
  function tableSelectionRect(snapshot){
    var svc = getSelectionService(univer);
    var param = { unitId: unitId, subUnitId: unitId };
    var renderSvc = null;
    try{
      var rects = svc && typeof svc.getRectRanges === "function" ? svc.getRectRanges(param) : null;
      var hit = rectUnion(rects);
      if(hit) return hit;
    }catch(ex){ /* 版本差异：退回文本选区 */ }
    /* 选区管理器只收录编辑器同步过的选区；程序化 setSelection 只写渲染层，这里补一次读取 */
    try{
      renderSvc = tableRenderSelection();
      var rrects = renderSvc && typeof renderSvc.getAllRectRanges === "function" ? renderSvc.getAllRectRanges() : null;
      var rhit = rectUnion(rrects);
      if(rhit) return rhit;
    }catch(ex){ /* 渲染服务不可用 */ }
    var offsets = [];
    try{
      var ranges = svc && typeof svc.getTextRanges === "function" ? (svc.getTextRanges(param) || []) : [];
      ranges.forEach(function(rg){
        if(rg && typeof rg.startOffset === "number") offsets.push(rg.startOffset, rg.endOffset);
      });
      var active = svc && typeof svc.getActiveTextRange === "function" ? svc.getActiveTextRange() : null;
      if(active && typeof active.startOffset === "number") offsets.push(active.startOffset, active.endOffset);
    }catch(ex){ offsets = []; }
    if(!offsets.length){
      try{
        if(!renderSvc) renderSvc = tableRenderSelection();
        var tranges = renderSvc && typeof renderSvc.getAllTextRanges === "function" ? (renderSvc.getAllTextRanges() || []) : [];
        tranges.forEach(function(rg){
          if(rg && typeof rg.startOffset === "number") offsets.push(rg.startOffset, rg.endOffset);
        });
      }catch(ex){ /* 渲染服务不可用 */ }
    }
    if(!offsets.length) return null;
    var start = tableCellAtOffset(snapshot, Math.min.apply(null, offsets));
    var end = tableCellAtOffset(snapshot, Math.max.apply(null, offsets));
    if(!start || !end || start.tableId !== end.tableId) return null;
    return { tableId: start.tableId, r1: start.row, c1: start.col, r2: end.row, c2: end.col };
  }
  function tableContextFrom(snapshot, tableId, rectHint){
    var table = tableSourceOf(snapshot, tableId);
    if(!table) return null;
    var model = buildTableGrid(table);
    if(!model.rows || !model.cols) return null;
    var rect = tableExpandRect(model, rectHint.r1, rectHint.c1, rectHint.r2, rectHint.c2);
    var anchor = tableAnchorAt(model, rect.r1, rect.c1);
    if(!anchor) return null;
    var col = table.tableColumns && table.tableColumns[anchor.c];
    var row = table.tableRows[anchor.r];
    var cell = anchor.cell || {};
    var textAlign = 0;
    var rangeMap = tableCellRangeMap(snapshot, tableId);
    var cellRange = rangeMap && rangeMap[anchor.r + "," + anchor.c];
    if(cellRange){
      ((snapshot.body && snapshot.body.paragraphs) || []).forEach(function(p){
        if(p.startIndex < cellRange.start || p.startIndex > cellRange.end) return;
        var ha = p.paragraphStyle && p.paragraphStyle.horizontalAlign;
        if(ha) textAlign = ha;
      });
    }
    return {
      tableId: tableId,
      snapshot: snapshot,
      table: table,
      model: model,
      rect: rect,
      anchor: anchor,
      row: anchor.r,
      col: anchor.c,
      cellCount: (rect.r2 - rect.r1 + 1) * (rect.c2 - rect.c1 + 1),
      merged: anchor.rowSpan > 1 || anchor.colSpan > 1,
      colWidth: col && col.size && col.size.width ? Math.round(col.size.width.v) : 0,
      rowHeight: row && row.trHeight && row.trHeight.val ? Math.round(row.trHeight.val.v) : 0,
      background: cell.backgroundColor && cell.backgroundColor.rgb ? cell.backgroundColor.rgb : "",
      vAlign: typeof cell.vAlign === "number" ? cell.vAlign : 0,
      textAlign: textAlign,
      header: tableHasColumnHeader(table)
    };
  }
  function tableContextNow(){
    var snap;
    try{ snap = doc.save(); }catch(ex){ return null; }
    var sel = tableSelectionRect(snap);
    if(!sel) return null;
    return tableContextFrom(snap, sel.tableId, sel);
  }
  /* 合并/拆分后换快照会清掉选区：面板还开着时用修改前的矩形续接，避免浮层自己关掉 */
  function tableUiCtx(){
    var ctx = tableContextNow();
    if(ctx){ if(tableUi) tableUi.last = { tableId: ctx.tableId, rect: ctx.rect }; return ctx; }
    if(tableUi && tableUi.open && tableUi.last){
      var snap;
      try{ snap = doc.save(); }catch(e){ return null; }
      var fb = tableContextFrom(snap, tableUi.last.tableId, tableUi.last.rect);
      if(fb) return fb;
      tableUi.last = null;
    }
    return null;
  }
  function applyTableEdit(mutator, panelAction){
    if(opts.readOnly || tableUiReadOnly) return false;
    var ctx = tableContextNow();
    if(!ctx && panelAction) ctx = tableUiCtx();
    if(!ctx) return false;
    if(mutator(ctx.table, ctx.rect, ctx.anchor, ctx) === false) return false;
    var ok = execSync("doc.command-replace-snapshot", { unitId: unitId, snapshot: ctx.snapshot });
    if(ok && tableUi && tableUi.open) tableUi.last = { tableId: ctx.tableId, rect: ctx.rect };
    return ok;
  }
  function tableMerge(panelAction){
    return applyTableEdit(function(table, rect){
      if((rect.r2 - rect.r1 + 1) * (rect.c2 - rect.c1 + 1) < 2) return false;
      return tableMergeMutate(table, rect);
    }, panelAction);
  }
  function tableSplit(panelAction){
    return applyTableEdit(function(table, rect, anchor){
      if(!(anchor.rowSpan > 1 || anchor.colSpan > 1)) return false;
      return tableSplitMutate(table, {
        r1: anchor.r, c1: anchor.c,
        r2: anchor.r + anchor.rowSpan - 1, c2: anchor.c + anchor.colSpan - 1
      });
    }, panelAction);
  }
  function tableColWidth(px, panelAction){
    px = Number(px);
    if(!isFinite(px) || px <= 0) return false;
    return applyTableEdit(function(table, rect, anchor){
      return tableColumnWidthMutate(table, anchor.c, px);
    }, panelAction);
  }
  function tableRowHeight(px, panelAction){
    px = Number(px);
    if(!isFinite(px) || px <= 0) return false;
    return applyTableEdit(function(table, rect){
      var h = Math.max(16, Math.min(1200, Math.round(px)));
      for(var r = rect.r1; r <= rect.r2; r++){
        var row = table.tableRows[r];
        if(!row) continue;
        /* AT_LEAST：内容更高时自动撑开，避免长文本被裁切 */
        row.trHeight = { val: { v: h }, hRule: (U.TableRowHeightRule && U.TableRowHeightRule.AT_LEAST) || 1 };
      }
      return true;
    }, panelAction);
  }
  function tableCellProps(props, panelAction){
    props = props || {};
    var hasBg = Object.prototype.hasOwnProperty.call(props, "background");
    var hasVa = Object.prototype.hasOwnProperty.call(props, "vAlign");
    /* 只接受 #hex / rgb(a)，避免任意字符串拼进导出 HTML 的 style */
    var bg = hasBg ? String(props.background || "").trim() : "";
    if(bg && !/^#(?:[0-9a-f]{3,8})$/i.test(bg) && !/^rgba?\(\s*[\d.,%\s]+\)$/i.test(bg)) bg = "";
    var va = hasVa && (props.vAlign === 2 || props.vAlign === 3 || props.vAlign === 4) ? props.vAlign : 0;
    return applyTableEdit(function(table, rect){
      tableEveryCell(table, rect, function(cell){
        if(hasBg){
          if(bg) cell.backgroundColor = { rgb: bg };
          else delete cell.backgroundColor;
        }
        if(hasVa){
          if(va) cell.vAlign = va;
          else delete cell.vAlign;
        }
      });
      return true;
    }, panelAction);
  }
  function tableAlign(align, panelAction){
    align = align === 2 || align === 3 ? align : (align === 1 ? 1 : 0);
    return applyTableEdit(function(table, rect, anchor, ctx){
      return tableAlignMutate(ctx.snapshot, ctx.tableId, rect, align);
    }, panelAction);
  }
  function tableHeader(on, panelAction){
    return applyTableEdit(function(table, rect, anchor, ctx){
      return tableHeaderMutate(ctx.snapshot, ctx.tableId, on !== false);
    }, panelAction);
  }
  function tableColumnEven(mode, panelAction){
    return applyTableEdit(function(table, rect, anchor, ctx){
      return tableColumnWidthsMutate(table, ctx.snapshot, ctx.tableId, mode === "fit" ? "fit" : "even");
    }, panelAction);
  }
  function tableInsert(kind){
    var map = {
      rowAbove: "doc.command.table-insert-row-above",
      rowBelow: "doc.command.table-insert-row-bellow",
      colLeft: "doc.command.table-insert-column-left",
      colRight: "doc.command.table-insert-column-right"
    };
    return map[kind] ? execAsync(map[kind], {}) : Promise.resolve(false);
  }
  /* 一次插多行 / 多列：Univer 的插入命令一次只加一行或一列，
     按数量串行执行，每步都走官方命令，插入结果仍是可撤销的一串操作 */
  function tableInsertMany(kind, count){
    var n = Math.max(1, Math.min(20, Math.round(Number(count) || 0)));
    var map = {
      rowAbove: "doc.command.table-insert-row-above",
      rowBelow: "doc.command.table-insert-row-bellow",
      colLeft: "doc.command.table-insert-column-left",
      colRight: "doc.command.table-insert-column-right"
    };
    var id = map[kind];
    if(!id) return Promise.resolve(false);
    var chain = Promise.resolve(true);
    for(var i = 0; i < n; i++){
      chain = chain.then(function(){ return execAsync(id, {}); });
    }
    return chain;
  }
  /* 清空选中格的内容：按格子的正文区间倒序删除，先删后面的免得前面偏移 */
  function tableClearCells(){
    var ctx = tableContextNow();
    if(!ctx) return false;
    var map = tableCellRangeMap(ctx.snapshot, ctx.tableId);
    if(!map) return false;
    var stream = (ctx.snapshot.body && ctx.snapshot.body.dataStream) || "";
    var rect = ctx.rect || {};
    var hits = [];
    Object.keys(map).forEach(function(key){
      var parts = key.split(",");
      var r = Number(parts[0]), c = Number(parts[1]);
      if(r < rect.r1 || r > rect.r2 || c < rect.c1 || c > rect.c2) return;
      var range = map[key];
      if(!range || range.end <= range.start) return;
      /* 格尾的换行是段落分隔符：连它一起删会被 Univer 整段拒绝，只删可见文字 */
      var end = range.end;
      while(end > range.start && /[\r\n]/.test(stream.charAt(end - 1))) end--;
      if(end > range.start) hits.push({ start: range.start, end: end });
    });
    if(!hits.length) return true;
    hits.sort(function(a, b){ return b.start - a.start; });
    var ok = true;
    hits.forEach(function(range){
      try{
        if(doc.deleteRange({ startOffset: range.start, endOffset: range.end, segmentId: "" }) === false) ok = false;
      }catch(ex){ ok = false; }
    });
    /* 直接改文档模型不会触发命令事件：手动置脏，否则自动保存收不到这次改动 */
    if(ok && typeof opts.onDirty === "function") opts.onDirty();
    return ok;
  }

  /* 合并格跨行跨列，搬行会把合并结构拆散：这类表不参与排序与筛选 */
  function tableHasMerge(model){
    var grid = (model && model.grid) || [];
    for(var r = 0; r < grid.length; r++){
      var line = grid[r] || [];
      for(var c = 0; c < line.length; c++){
        var cell = line[c];
        if(cell && (cell.rowSpan > 1 || cell.colSpan > 1)) return true;
      }
    }
    return false;
  }
  /* 排序：按当前列重排数据行，首行表头留在原位 */
  function tableSortRows(dir){
    var ctx = tableContextNow();
    if(!ctx) return false;
    if(tableHasMerge(ctx.model)){ toast("含合并单元格的表格暂不支持排序", "warn"); return false; }
    var keep = tableSortOrderMutate(ctx.snapshot, ctx.tableId, ctx.col, dir);
    if(!keep){ toast("表格没有可排序的数据行", "warn"); return false; }
    if(!tableRowsReorderMutate(ctx.snapshot, ctx.tableId, keep)) return false;
    return execSync("doc.command-replace-snapshot", { unitId: unitId, snapshot: ctx.snapshot });
  }
  /* 筛选：按当前列只保留命中的数据行 */
  function tableFilterRows(op, value){
    var ctx = tableContextNow();
    if(!ctx) return false;
    if(tableHasMerge(ctx.model)){ toast("含合并单元格的表格暂不支持筛选", "warn"); return false; }
    var keep = tableFilterOrderMutate(ctx.snapshot, ctx.tableId, ctx.col, op, value);
    if(!keep){ toast("表格没有可筛选的数据行", "warn"); return false; }
    if(keep.length <= 1){ toast("没有符合条件的数据行", "warn"); return false; }
    var seg = tableRowSegments(ctx.snapshot, ctx.tableId);
    if(seg && keep.length === seg.rows.length){ toast("所有数据行都符合条件，无需筛选", "warn"); return false; }
    if(!tableRowsReorderMutate(ctx.snapshot, ctx.tableId, keep)) return false;
    return execSync("doc.command-replace-snapshot", { unitId: unitId, snapshot: ctx.snapshot });
  }

  /* ---- 表线拖拽：列宽 / 行高 ----
     Univer 编辑画布没有 Word 式的边框拖拽。几何数据取自渲染单元的表格事件服务
     （tableBounds / findTableCellBound，scene 坐标），按画布祖先缩放与 docs 偏移
     换算成 client 坐标；拖动过程只画一条参考线，松手才发一次
     doc.command-replace-snapshot，保证一次拖拽 = 一次可撤销操作。 */
  var TABLE_LINE_TOL = 4;
  var TABLE_COL_MIN = 24;
  var TABLE_ROW_MIN = 16;
  var TABLE_SIZE_MAX = 2000;
  var tableDrag = null;
  var tableHoverKind = "";
  var tableHoverRaf = 0;
  var tableHoverPt = null;
  var tableGuide = null;

  /* 表格几何服务是渲染单元级依赖（名字被压缩过，按能力探测），取不到就不启用拖拽 */
  function tableGeomService(ru){
    var found = null;
    try{
      var dep = ru && ru._dependencyService;
      if(!dep || !dep._resolved || typeof dep._resolved.forEach !== "function") return null;
      dep._resolved.forEach(function(v){
        if(!found && v && typeof v.findTableCellBound === "function") found = v;
      });
    }catch(ex){ return null; }
    return found;
  }

  /* scene 坐标 → client 坐标。
     注意与文本区光标的换算不同：表格几何（tableBounds / findTableCellBound）返回的是
     含页边距的绝对 scene 坐标，docsLeft/docsTop 已计入，不能再叠加，
     否则命中线与参考线会整体偏离真实边框（实测纵向偏 20×缩放 ≈ 15px）。 */
  function tableClientMapper(ru){
    try{
      var ctx = ru && (ru._renderContext || ru._context);
      var scene = ctx && ctx.scene, engine = ctx && ctx.engine;
      if(!scene || !engine) return null;
      var canvas = typeof engine.getCanvasElement === "function" ? engine.getCanvasElement() : null;
      if(!canvas) return null;
      var canvasRect = canvas.getBoundingClientRect();
      var styleWidth = parseFloat(canvas.style.width) || canvasRect.width || 1;
      var ratio = canvasRect.width ? canvasRect.width / styleWidth : 1;
      var scaleX = 1, scaleY = 1;
      try{
        var scale = scene.getAncestorScale();
        if(scale){ scaleX = scale.scaleX || 1; scaleY = scale.scaleY || 1; }
      }catch(ex){ /* 默认 1 倍 */ }
      var scrollX = 0, scrollY = 0;
      try{
        var viewport = scene.getViewport("viewMain");
        if(viewport){
          scrollX = viewport.viewportScrollX || 0;
          scrollY = viewport.viewportScrollY || 0;
        }
      }catch(ex){ /* 默认无滚动 */ }
      return function(x, y){
        return {
          x: (x - scrollX) * scaleX * ratio + canvasRect.left,
          y: (y - scrollY) * scaleY * ratio + canvasRect.top
        };
      };
    }catch(ex){
      return null;
    }
  }

  /* 合并单元格处没有实体线：用锚点回溯比较，指定行/列时只看指针所在的那一行/列 */
  function tableVerticalBorderAt(model, i, row){
    if(row != null){
      var a = tableAnchorAt(model, row, i - 1), b = tableAnchorAt(model, row, i);
      return !!(a && b && a !== b);
    }
    for(var r = 0; r < model.rows; r++){
      if(tableVerticalBorderAt(model, i, r)) return true;
    }
    return false;
  }
  function tableHorizontalBorderAt(model, b, col){
    if(col != null){
      var top = tableAnchorAt(model, b - 1, col), bottom = tableAnchorAt(model, b, col);
      return !!(top && bottom && top !== bottom);
    }
    for(var c = 0; c < model.cols; c++){
      if(tableHorizontalBorderAt(model, b, c)) return true;
    }
    return false;
  }

  /* 命中检测：返回 {kind:"col"|"row", ...}，含参考线端点与列宽/行高起点 */
  function tableLineHit(clientX, clientY){
    var inj = injector();
    var UI = window.UniverDocsUi;
    var rds = inj && UI && UI.DocsRenderService ? inj.get(UI.DocsRenderService) : null;
    var rm = rds && rds._renderManagerService;
    var ru = rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
    if(!ru) return null;
    var svc = tableGeomService(ru);
    if(!svc) return null;
    var bounds = null;
    try{ bounds = svc.tableBounds; }catch(ex){ return null; }
    if(!bounds || typeof bounds.forEach !== "function" || !bounds.size) return null;
    var toClient = tableClientMapper(ru);
    if(!toClient) return null;
    var cpsX = (toClient(100, 0).x - toClient(0, 0).x) / 100;
    var cpsY = (toClient(0, 100).y - toClient(0, 0).y) / 100;
    if(!(cpsX > 0) || !(cpsY > 0)) return null;
    var snap = null;
    try{ snap = doc.save(); }catch(ex){ return null; }
    var hit = null;
    bounds.forEach(function(info, key){
      if(hit || !info || !info.rect) return;
      var topLeft = toClient(info.rect.left, info.rect.top);
      var bottomRight = toClient(info.rect.right, info.rect.bottom);
      if(clientX < topLeft.x - TABLE_LINE_TOL || clientX > bottomRight.x + TABLE_LINE_TOL) return;
      if(clientY < topLeft.y - TABLE_LINE_TOL || clientY > bottomRight.y + TABLE_LINE_TOL) return;
      var tableId = "";
      ((snap.body && snap.body.tables) || []).forEach(function(t){
        var tid = t && t.tableId;
        if(!tid) return;
        var keyStr = String(key);
        /* 渲染单元的 key 可能带表格 id 前缀：精确匹配优先，否则取最长的前缀，避免短 id 抢匹配 */
        if(keyStr === tid){ tableId = tid; return; }
        if(tableId.length < tid.length && keyStr.indexOf(tid) === 0) tableId = tid;
      });
      if(!tableId) return;
      var table = tableSourceOf(snap, tableId);
      var model = table && buildTableGrid(table);
      if(!model || !model.rows || !model.cols) return;
      var widths = (table.tableColumns || []).map(function(def){
        return def && def.size && def.size.width && isFinite(def.size.width.v) ? def.size.width.v : 0;
      });
      var total = 0;
      widths.forEach(function(w){ total += w; });
      if(total <= 0) return;
      var xs = [info.rect.left];
      var acc = 0;
      for(var ci = 0; ci < model.cols; ci++){
        acc += widths[ci] || 0;
        xs.push(info.rect.left + (info.rect.right - info.rect.left) * (acc / total));
      }
      /* 行边界取相邻两行内容框夹缝的中点，跟行高设置（trHeight 不含边框差）一致 */
      var rowTops = [], rowBottoms = [];
      for(var r = 0; r < model.rows; r++){
        for(var c = 0; c < model.cols; c++){
          var anchor = model.grid[r] && model.grid[r][c];
          if(!anchor) continue;
          var cellRect = null;
          try{ cellRect = svc.findTableCellBound(key, r, c); }catch(ex){ cellRect = null; }
          if(!cellRect || !cellRect.rect) continue;
          if(rowTops[r] === undefined || cellRect.rect.top < rowTops[r]) rowTops[r] = cellRect.rect.top;
          var lastRow = r + anchor.rowSpan - 1;
          if(rowBottoms[lastRow] === undefined || cellRect.rect.bottom > rowBottoms[lastRow]) rowBottoms[lastRow] = cellRect.rect.bottom;
        }
      }
      var ys = [info.rect.top];
      for(var rb = 1; rb < model.rows; rb++){
        ys.push(rowTops[rb] !== undefined && rowBottoms[rb - 1] !== undefined
          ? (rowTops[rb] + rowBottoms[rb - 1]) / 2
          : ys[rb - 1] + 24);
      }
      ys.push(info.rect.bottom);
      var xsClient = [], ysClient = [];
      for(var xi = 0; xi < xs.length; xi++) xsClient.push(toClient(xs[xi], info.rect.top).x);
      for(var yi = 0; yi < ys.length; yi++) ysClient.push(toClient(info.rect.left, ys[yi]).y);
      /* 指针可能落在行/列边界上，两侧都算作候选 */
      function bandsAt(vals, coord){
        var out = [];
        for(var bi = 0; bi < vals.length - 1; bi++){
          if(coord >= vals[bi] - TABLE_LINE_TOL && coord <= vals[bi + 1] + TABLE_LINE_TOL) out.push(bi);
        }
        return out;
      }
      function borderExistsAt(list, test){
        for(var li = 0; li < list.length; li++){
          if(test(list[li])) return true;
        }
        return false;
      }
      /* 角上同时靠近横竖两条线时优先列线 */
      for(var vi = 1; vi <= model.cols; vi++){
        var lineX = xsClient[vi];
        if(Math.abs(clientX - lineX) > TABLE_LINE_TOL) continue;
        if(vi < model.cols && !borderExistsAt(bandsAt(ysClient, clientY), function(row){
          return tableVerticalBorderAt(model, vi, row);
        })) continue;
        hit = {
          kind: "col", tableId: tableId, index: vi,
          lineClient: lineX, cps: cpsX,
          guideTop: topLeft.y, guideBottom: bottomRight.y,
          widths: widths,
          startLeft: widths[vi - 1] || 0,
          startRight: vi < model.cols ? (widths[vi] || 0) : 0
        };
        return;
      }
      for(var hi = 1; hi < model.rows; hi++){
        var lineY = ysClient[hi];
        if(Math.abs(clientY - lineY) > TABLE_LINE_TOL) continue;
        if(!borderExistsAt(bandsAt(xsClient, clientX), function(col){
          return tableHorizontalBorderAt(model, hi, col);
        })) continue;
        hit = {
          kind: "row", tableId: tableId, index: hi,
          lineClient: lineY, cps: cpsY,
          guideLeft: topLeft.x, guideRight: bottomRight.x,
          startHeight: ys[hi] - ys[hi - 1]
        };
        return;
      }
    });
    return hit;
  }

  /* 选区矩形的 client 坐标：浮条要贴着被选中的格子出现。
     几何服务按渲染单元的 key 找表，key 可能是表格 id 或带前缀，取最长前缀匹配。 */
  function tableRectClient(ctx){
    try{
      var inj = injector();
      var UI = window.UniverDocsUi;
      var rds = inj && UI && UI.DocsRenderService ? inj.get(UI.DocsRenderService) : null;
      var rm = rds && rds._renderManagerService;
      var ru = rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
      if(!ru || !ctx || !ctx.tableId) return null;
      var svc = tableGeomService(ru);
      var toClient = tableClientMapper(ru);
      if(!svc || !toClient) return null;
      var bounds = null;
      try{ bounds = svc.tableBounds; }catch(ex){ return null; }
      if(!bounds || typeof bounds.forEach !== "function") return null;
      var key = null;
      bounds.forEach(function(info, k){
        if(key != null) return;
        var ks = String(k);
        if(ks === ctx.tableId || ks.indexOf(ctx.tableId) === 0) key = k;
      });
      if(key == null) return null;
      var anchor = tableAnchorAt(ctx.model, ctx.rect.r1, ctx.rect.c1);
      if(!anchor) return null;
      var tl = svc.findTableCellBound(key, anchor.r, anchor.c);
      var endAnchor = tableAnchorAt(ctx.model, ctx.rect.r2, ctx.rect.c2) || anchor;
      var br = svc.findTableCellBound(key, endAnchor.r, endAnchor.c);
      if(!tl || !tl.rect) return null;
      var bottomRight = br && br.rect ? br.rect : tl.rect;
      var a = toClient(tl.rect.left, tl.rect.top);
      var b = toClient(bottomRight.right, bottomRight.bottom);
      return { left: a.x, top: a.y, right: b.x, bottom: b.y };
    }catch(ex){ return null; }
  }

  /* 整张表的 client 矩形：表格设置入口贴表的右上角（跟表走），不贴选区 */
  function tableFullRectClient(ctx){
    try{
      var inj = injector();
      var UI = window.UniverDocsUi;
      var rds = inj && UI && UI.DocsRenderService ? inj.get(UI.DocsRenderService) : null;
      var rm = rds && rds._renderManagerService;
      var ru = rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
      if(!ru || !ctx || !ctx.tableId) return null;
      var svc = tableGeomService(ru);
      var toClient = tableClientMapper(ru);
      if(!svc || !toClient) return null;
      var rect = null;
      try{
        svc.tableBounds.forEach(function(info, k){
          if(rect) return;
          var ks = String(k);
          if(ks === ctx.tableId || ks.indexOf(ctx.tableId) === 0) rect = info && info.rect;
        });
      }catch(ex){ return null; }
      if(!rect) return null;
      var a = toClient(rect.left, rect.top);
      var b = toClient(rect.right, rect.bottom);
      return { left: a.x, top: a.y, right: b.x, bottom: b.y };
    }catch(ex){ return null; }
  }

  function tableGuideEl(){
    if(tableGuide && tableGuide.parentNode === host) return tableGuide;
    tableGuide = document.createElement("div");
    tableGuide.className = "hg-drag-guide";
    tableGuide.hidden = true;
    host.appendChild(tableGuide);
    return tableGuide;
  }
  function tableHideGuide(){
    if(tableGuide) tableGuide.hidden = true;
    tableHideTip();
  }
  /* 悬停高亮线：光标停在可拖表线上时先亮一条浅蓝，提示「这里能拖」；开拖后换成深蓝参考线 */
  var tableHoverGuide = null;
  function tableHoverGuideEl(){
    if(tableHoverGuide && tableHoverGuide.parentNode === host) return tableHoverGuide;
    tableHoverGuide = document.createElement("div");
    tableHoverGuide.className = "hg-drag-guide is-hover";
    tableHoverGuide.hidden = true;
    host.appendChild(tableHoverGuide);
    return tableHoverGuide;
  }
  function tableHideHoverGuide(){
    if(tableHoverGuide) tableHoverGuide.hidden = true;
  }
  function tablePlaceHoverGuide(hit){
    var el = tableHoverGuideEl();
    var hostRect = host.getBoundingClientRect();
    el.hidden = false;
    el.setAttribute("data-kind", hit.kind);
    /* 元素复用两条轴：先清掉另一轴的行内尺寸，防止沿用上次拖拽的宽/高变成一大块 */
    if(hit.kind === "col"){
      el.style.width = "";
      el.style.left = Math.round(hit.lineClient - hostRect.left) + "px";
      el.style.top = Math.round(hit.guideTop - hostRect.top) + "px";
      el.style.height = Math.max(1, Math.round(hit.guideBottom - hit.guideTop)) + "px";
    }else{
      el.style.height = "";
      el.style.top = Math.round(hit.lineClient - hostRect.top) + "px";
      el.style.left = Math.round(hit.guideLeft - hostRect.left) + "px";
      el.style.width = Math.max(1, Math.round(hit.guideRight - hit.guideLeft)) + "px";
    }
  }
  var tableTip = null;
  function tableTipEl(){
    if(tableTip && tableTip.parentNode === host) return tableTip;
    tableTip = document.createElement("div");
    tableTip.className = "hg-drag-tip";
    tableTip.hidden = true;
    host.appendChild(tableTip);
    return tableTip;
  }
  function tableHideTip(){
    if(tableTip) tableTip.hidden = true;
  }
  function tablePlaceTip(drag, hostRect){
    var size = drag.kind === "col"
      ? (drag.newLeft != null ? drag.newLeft : drag.startLeft)
      : (drag.newHeight != null ? drag.newHeight : drag.startHeight);
    if(!(size > 0)){ tableHideTip(); return; }
    var el = tableTipEl();
    el.textContent = (drag.kind === "col" ? "列宽 " : "行高 ") + Math.round(size) + " px";
    el.hidden = false;
    var hostW = hostRect.width || host.clientWidth || 0;
    var tipW = el.offsetWidth || 70;
    var left, top;
    if(drag.pointerX != null && drag.pointerY != null){
      /* 读数跟着指针走：右上偏移，靠边时自动收回 */
      left = Math.round(drag.pointerX - hostRect.left) + 14;
      top = Math.round(drag.pointerY - hostRect.top) - 34;
    }else if(drag.kind === "col"){
      left = Math.round(drag.guideClient - hostRect.left) + 10;
      top = Math.round(drag.guideTop - hostRect.top) + 6;
    }else{
      left = Math.round(drag.guideLeft - hostRect.left) + 8;
      top = Math.round(drag.guideClient - hostRect.top) - 26;
    }
    if(hostW > tipW + 16) left = Math.max(4, Math.min(left, hostW - tipW - 8));
    el.style.left = Math.max(4, left) + "px";
    el.style.top = Math.max(4, top) + "px";
  }
  function tablePlaceGuide(drag){
    var el = tableGuideEl();
    var hostRect = host.getBoundingClientRect();
    el.hidden = false;
    el.setAttribute("data-kind", drag.kind);
    /* 参考线元素复用：每次清掉另一条轴的行内尺寸，否则会沿用上次拖拽的宽/高变成一大块蓝色 */
    if(drag.kind === "col"){
      el.style.width = "";
      el.style.left = Math.round(drag.guideClient - hostRect.left) + "px";
      el.style.top = Math.round(drag.guideTop - hostRect.top) + "px";
      el.style.height = Math.max(1, Math.round(drag.guideBottom - drag.guideTop)) + "px";
    }else{
      el.style.height = "";
      el.style.top = Math.round(drag.guideClient - hostRect.top) + "px";
      el.style.left = Math.round(drag.guideLeft - hostRect.left) + "px";
      el.style.width = Math.max(1, Math.round(drag.guideRight - drag.guideLeft)) + "px";
    }
    tablePlaceTip(drag, hostRect);
  }
  function tableSetResizeCursor(kind){
    if(tableHoverKind === kind) return;
    tableHoverKind = kind;
    host.classList.toggle("hg-resize-col", kind === "col");
    host.classList.toggle("hg-resize-row", kind === "row");
  }
  function tableClearResizeCursor(){
    if(!tableHoverKind) return;
    tableHoverKind = "";
    host.classList.remove("hg-resize-col");
    host.classList.remove("hg-resize-row");
  }

  function tableDragMove(e){
    if(!tableDrag) return;
    e.preventDefault();
    e.stopPropagation();
    tableDrag.pointerX = e.clientX;
    tableDrag.pointerY = e.clientY;
    if(tableDrag.kind === "col"){
      var delta = (e.clientX - tableDrag.startX) / tableDrag.cps;
      var max = tableDrag.startRight > 0
        ? tableDrag.startLeft + tableDrag.startRight - TABLE_COL_MIN
        : TABLE_SIZE_MAX;
      tableDrag.newLeft = Math.round(Math.min(max, Math.max(TABLE_COL_MIN, tableDrag.startLeft + delta)));
      tableDrag.guideClient = tableDrag.lineClient + (tableDrag.newLeft - tableDrag.startLeft) * tableDrag.cps;
    }else{
      var dy = (e.clientY - tableDrag.startY) / tableDrag.cps;
      tableDrag.newHeight = Math.round(Math.min(TABLE_SIZE_MAX, Math.max(TABLE_ROW_MIN, tableDrag.startHeight + dy)));
      tableDrag.guideClient = tableDrag.lineClient + (tableDrag.newHeight - tableDrag.startHeight) * tableDrag.cps;
    }
    tablePlaceGuide(tableDrag);
  }
  function tableDragDetach(){
    document.removeEventListener("pointermove", tableDragMove, true);
    document.removeEventListener("pointerup", tableDragEnd, true);
    document.removeEventListener("pointercancel", tableDragCancel, true);
    document.removeEventListener("keydown", tableDragKey, true);
  }
  function tableDragEnd(e){
    if(!tableDrag) return;
    var drag = tableDrag;
    tableDrag = null;
    tableDragDetach();
    tableHideGuide();
    tableClearResizeCursor();
    if(e){ e.preventDefault(); e.stopPropagation(); }
    var changed = drag.kind === "col"
      ? drag.newLeft != null && drag.newLeft !== drag.startLeft
      : drag.newHeight != null && Math.abs(drag.newHeight - drag.startHeight) >= 1;
    if(changed) tableApplyLineSize(drag);
  }
  function tableDragCancel(){
    if(!tableDrag) return;
    tableDrag = null;
    tableDragDetach();
    tableHideGuide();
    tableClearResizeCursor();
  }
  function tableDragKey(e){
    if(e.key === "Escape"){
      e.preventDefault();
      tableDragCancel();
    }
  }
  function tableApplyLineSize(drag){
    if(opts.readOnly || tableUiReadOnly) return false;
    var snap;
    try{ snap = doc.save(); }catch(ex){ return false; }
    var table = tableSourceOf(snap, drag.tableId);
    if(!table) return false;
    if(drag.kind === "col"){
      var cols = table.tableColumns || [];
      var leftCol = cols[drag.index - 1];
      if(!leftCol) return false;
      leftCol.size = { type: 1, width: { v: drag.newLeft } };
      if(drag.startRight > 0 && cols[drag.index]){
        /* 相邻两列互让：拖动只改这两列，表格总宽保持不变 */
        cols[drag.index].size = {
          type: 1,
          width: { v: Math.max(TABLE_COL_MIN, drag.startLeft + drag.startRight - drag.newLeft) }
        };
      }
      var sum = 0;
      cols.forEach(function(def){
        sum += def && def.size && def.size.width && isFinite(def.size.width.v) ? def.size.width.v : 0;
      });
      table.size = Object.assign({}, table.size, { type: 1, width: { v: sum } });
    }else{
      var row = (table.tableRows || [])[drag.index - 1];
      if(!row) return false;
      row.trHeight = { val: { v: drag.newHeight }, hRule: (U.TableRowHeightRule && U.TableRowHeightRule.AT_LEAST) || 1 };
    }
    var ok = execSync("doc.command-replace-snapshot", { unitId: unitId, snapshot: snap });
    if(ok) scheduleTableSync();
    return ok;
  }

  function tableHoverMove(e){
    if(tableDrag || tableUiReadOnly || opts.readOnly) return;
    if(e.pointerType === "touch") return;
    if(e.target && typeof e.target.closest === "function"
      && e.target.closest(".hg-tablebar,.hg-tablepanel")){
      tableClearResizeCursor();
      tableHideHoverGuide();
      return;
    }
    tableHoverPt = { x: e.clientX, y: e.clientY };
    if(tableHoverRaf) return;
    tableHoverRaf = window.requestAnimationFrame(function(){
      tableHoverRaf = 0;
      var pt = tableHoverPt;
      if(!pt || tableDrag || tableUiReadOnly) return;
      var hit = null;
      try{ hit = tableLineHit(pt.x, pt.y); }catch(ex){ hit = null; }
      if(hit){
        tableSetResizeCursor(hit.kind);
        tablePlaceHoverGuide(hit);
      }else{
        tableClearResizeCursor();
        tableHideHoverGuide();
      }
    });
  }
  function tableDragStart(e){
    if(tableDrag || e.button !== 0 || tableUiReadOnly || opts.readOnly) return;
    if(e.target && typeof e.target.closest === "function"
      && e.target.closest(".hg-tablebar,.hg-tablepanel")) return;
    var hit = null;
    try{ hit = tableLineHit(e.clientX, e.clientY); }catch(ex){ hit = null; }
    if(!hit) return;
    e.preventDefault();
    e.stopPropagation();
    tableDrag = {
      kind: hit.kind, tableId: hit.tableId, index: hit.index,
      cps: hit.cps, lineClient: hit.lineClient,
      guideTop: hit.guideTop, guideBottom: hit.guideBottom,
      guideLeft: hit.guideLeft, guideRight: hit.guideRight,
      startX: e.clientX, startY: e.clientY,
      pointerX: e.clientX, pointerY: e.clientY,
      startLeft: hit.startLeft, startRight: hit.startRight, startHeight: hit.startHeight,
      newLeft: null, newHeight: null, guideClient: hit.lineClient
    };
    tableSetResizeCursor(hit.kind);
    tableHideHoverGuide();
    tablePlaceGuide(tableDrag);
    document.addEventListener("pointermove", tableDragMove, true);
    document.addEventListener("pointerup", tableDragEnd, true);
    document.addEventListener("pointercancel", tableDragCancel, true);
    document.addEventListener("keydown", tableDragKey, true);
  }
  host.addEventListener("pointermove", tableHoverMove, true);
  host.addEventListener("pointerdown", tableDragStart, true);
  host.addEventListener("pointerleave", function(){
    tableCancelHover();
    tableClearResizeCursor();
    tableHideHoverGuide();
  });
  host.addEventListener("scroll", function(){
    tableCancelHover();
    tableClearResizeCursor();
    tableHideHoverGuide();
  }, true);

  function tableCancelHover(){
    tableHoverPt = null;
    if(tableHoverRaf){ window.cancelAnimationFrame(tableHoverRaf); tableHoverRaf = 0; }
  }

  /* ---- 表格工具浮层：光标进入表格时右上角出现「表格」入口 ---- */
  var tableUi = null;
  var tableSyncTimer = 0;
  var tableUiDisposed = false;
  var tableUiReadOnly = !!opts.readOnly;
  function tableUiEls(){
    if(tableUi) return tableUi;
    var bar = document.createElement("div");
    bar.className = "hg-tablebar";
    bar.hidden = true;
    bar.innerHTML = '<button type="button" class="hg-tablebar-btn" aria-expanded="false" aria-haspopup="true"'
      + ' title="表格设置：合并与拆分、行列插入删除、列宽行高、底色与对齐"'
      + ' aria-label="打开表格设置面板">'
      + '<span class="hg-tb-ic">' + icon("table", 14) + '</span>表格设置</button>';
    var panel = document.createElement("div");
    panel.className = "hg-tablepanel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "表格工具");
    host.appendChild(bar);
    host.appendChild(panel);
    bar.addEventListener("mousedown", function(e){ e.preventDefault(); });
    bar.addEventListener("click", function(e){
      if(e.target.closest(".hg-tablebar-btn")) tableUiToggle();
    });
    /* 面板里的按钮不抢画布焦点；输入框需要正常聚焦 */
    panel.addEventListener("mousedown", function(e){
      if(!e.target.closest("input")) e.preventDefault();
    });
    panel.addEventListener("click", function(e){
      var btn = e.target.closest("[data-hg-tb]");
      if(btn) tableUiAction(btn.getAttribute("data-hg-tb"));
    });
    panel.addEventListener("keydown", function(e){
      if(e.key !== "Enter") return;
      var input = e.target.closest("input");
      if(!input) return;
      e.preventDefault();
      tableUiAction(input.getAttribute("data-hg-tb-in"));
    });
    tableUi = { bar: bar, panel: panel, open: false, ctx: null };
    return tableUi;
  }
  function tableUiToggle(){
    var ui = tableUiEls();
    if(!ui.ctx){ tableUiSync(); }
    ui.open = !ui.open;
    ui.panel.hidden = !ui.open;
    ui.bar.querySelector(".hg-tablebar-btn").setAttribute("aria-expanded", ui.open ? "true" : "false");
    if(ui.open) tableUiRender();
    tableUiPlace();
  }
  /* 入口跟表走：贴当前表格右上角（拿不到几何时留在 CSS 默认的画布右上角）；
     以 client 坐标算位置（画布宿主可能高过视口，页底一起算），再换回宿主坐标落样式 */
  function tableUiPlace(){
    var ui = tableUi;
    if(!ui || ui.bar.hidden || !ui.ctx || tableUiReadOnly) return;
    var rect = tableFullRectClient(ui.ctx);
    if(!rect) return;
    var hostRect = host.getBoundingClientRect();
    var vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
    var bw = ui.bar.offsetWidth || 96, bh = ui.bar.offsetHeight || 30;
    var low = Math.max(4, hostRect.top + 4);
    var high = Math.min(hostRect.bottom - bh - 4, vh - bh - 4);
    var leftC = rect.right - bw;
    var topC = rect.top - bh - 6;
    if(topC < low) topC = rect.bottom + 6;
    leftC = Math.max(Math.max(6, hostRect.left + 6), Math.min(leftC, Math.min(hostRect.right - 6, vw - 8) - bw));
    topC = Math.max(low, Math.min(topC, Math.max(low, high)));
    ui.bar.style.right = "auto";
    ui.bar.style.left = Math.round(leftC - hostRect.left) + "px";
    ui.bar.style.top = Math.round(topC - hostRect.top) + "px";
    if(!ui.open) return;
    var pw = ui.panel.offsetWidth || 292;
    var ph = ui.panel.offsetHeight || 320;
    if(ui.panel.style.maxHeight){ ui.panel.style.maxHeight = ""; ph = ui.panel.offsetHeight || 320; }
    var pl = Math.max(Math.max(6, hostRect.left + 6), Math.min(leftC + bw - pw, Math.min(hostRect.right - 6, vw - 8) - pw));
    /* 下面放得下就贴入口下方；上下都不够时取空间大的一侧，超出部分面板内滚动 */
    var ptC = topC + bh + 6;
    var below = Math.min(hostRect.bottom, vh) - 4 - ptC;
    var above = topC - 6 - low;
    var maxH;
    if(below >= ph || below >= above){
      maxH = below;
    }else{
      ptC = Math.max(low, topC - ph - 6);
      maxH = topC - 6 - ptC;
    }
    if(ph > maxH) ui.panel.style.maxHeight = Math.max(160, Math.round(maxH)) + "px";
    else ui.panel.style.maxHeight = "";
    ui.panel.style.right = "auto";
    ui.panel.style.left = Math.round(pl - hostRect.left) + "px";
    ui.panel.style.top = Math.round(ptC - hostRect.top) + "px";
  }
  function tableUiClose(){
    if(!tableUi) return;
    tableUi.open = false;
    tableUi.last = null;
    tableUi.sig = "";
    tableUi.panel.hidden = true;
    tableUi.bar.querySelector(".hg-tablebar-btn").setAttribute("aria-expanded", "false");
  }
  function tableUiStatus(msg){
    if(!tableUi) return;
    var el = tableUi.panel.querySelector(".hg-tp-status");
    if(el) el.textContent = msg || "";
  }
  function tableUiRender(){
    if(!tableUi || !tableUi.open) return;
    var ctx = tableUi.ctx = tableUiCtx();
    var panel = tableUi.panel;
    if(!ctx){
      tableUiClose();
      return;
    }
    tableUi.sig = tableUiSig(ctx);
    panel.hidden = false;
    var shades = [
      { v: "", n: "无" }, { v: "#F2F3F5", n: "灰" }, { v: "#FFF7E6", n: "橙" },
      { v: "#E8F3FF", n: "蓝" }, { v: "#EAF7EE", n: "绿" }, { v: "#FFECEC", n: "红" }
    ];
    var vAligns = [{ v: 2, n: "顶端" }, { v: 3, n: "居中" }, { v: 4, n: "底端" }];
    var html = '<div class="hg-tp-head"><b>表格设置</b>'
      + '<span>第 ' + (ctx.rect.r1 + 1) + ' 行 · 第 ' + (ctx.rect.c1 + 1) + ' 列'
      + (ctx.merged ? ' · 已合并' : '')
      + (ctx.cellCount > 1 ? ' · 已选 ' + ctx.cellCount + ' 格' : '') + '</span>'
      + '<button type="button" class="hg-tp-x" data-hg-tb="close" aria-label="关闭表格工具">×</button></div>'
      + '<div class="hg-tp-row">'
      + '<button type="button" class="hg-tp-wide" data-hg-tb="merge"' + (ctx.cellCount < 2 ? ' disabled' : '') + '>合并单元格</button>'
      + '<button type="button" class="hg-tp-wide" data-hg-tb="split"' + (ctx.merged ? '' : ' disabled') + '>拆分单元格</button>'
      + '</div>'
      + '<div class="hg-tp-row hg-tp-num">'
      + '<label>列宽 <input type="number" min="20" max="1200" step="10" value="' + (ctx.colWidth || '') + '" data-hg-tb-in="colw" aria-label="列宽（像素）"> px</label>'
      + '<label>行高 <input type="number" min="16" max="1200" step="2" value="' + (ctx.rowHeight || '') + '" data-hg-tb-in="rowh" aria-label="行高（像素）"> px</label>'
      + '</div>'
      + '<div class="hg-tp-row hg-tp-shade"><span class="hg-tp-label">底纹</span>'
      + shades.map(function(s){
          var on = (s.v || '') === (ctx.background || '');
          return '<button type="button" class="hg-tp-swatch' + (on ? ' is-on' : '') + '" data-hg-tb="shade:'
            + s.v + '" title="' + s.n + '" aria-label="' + s.n + '底纹"'
            + (s.v ? ' style="background:' + s.v + '"' : '') + '>' + (s.v ? '' : '×') + '</button>';
        }).join('')
      + '<input type="color" class="hg-tp-color" value="' + (ctx.background || '#FFF7E6') + '" data-hg-tb-in="color" aria-label="自定义底纹颜色">'
      + '</div>'
      + '<div class="hg-tp-row"><span class="hg-tp-label">水平</span>'
      + [1, 2, 3].map(function(a){
          var n = a === 1 ? '左' : (a === 2 ? '中' : '右');
          return '<button type="button" data-hg-tb="align:' + a + '"' + (ctx.textAlign === a ? ' class="is-on"' : '') + '>' + n + '</button>';
        }).join('')
      + '</div>'
      + '<div class="hg-tp-row"><span class="hg-tp-label">垂直</span>'
      + vAligns.map(function(v){
          return '<button type="button" data-hg-tb="valign:' + v.v + '"' + (ctx.vAlign === v.v ? ' class="is-on"' : '') + '>' + v.n + '</button>';
        }).join('')
      + '</div>'
      + '<div class="hg-tp-row"><span class="hg-tp-label">列宽</span>'
      + '<button type="button" data-hg-tb="colEven" title="保持表格总宽，各列等宽">等分</button>'
      + '<button type="button" data-hg-tb="colFit" title="按每列文字量分配宽度，总宽不变">按内容自适应</button>'
      + '</div>'
      + '<div class="hg-tp-row"><span class="hg-tp-label">表头</span>'
      + '<button type="button" data-hg-tb="header"' + (ctx.header ? ' class="is-on"' : '') + ' title="首行加粗并加底色，阅读态同样生效">首行表头</button>'
      + '</div>'
      + '<div class="hg-tp-row"><span class="hg-tp-label">插入</span>'
      + '<button type="button" data-hg-tb="rowAbove">上方行</button><button type="button" data-hg-tb="rowBelow">下方行</button>'
      + '<button type="button" data-hg-tb="colLeft">左侧列</button><button type="button" data-hg-tb="colRight">右侧列</button>'
      + '</div>'
      + '<div class="hg-tp-row"><span class="hg-tp-label">删除</span>'
      + '<button type="button" data-hg-tb="rowDel">删除行</button><button type="button" data-hg-tb="colDel">删除列</button>'
      + '<button type="button" data-hg-tb="tableDel" style="color:#CF1322;">删除整表</button>'
      + '</div>'
      + '<div class="hg-tp-status" aria-live="polite"></div>'
      + '<div class="hg-tp-foot">拖选或按住 Shift 选中多格后可合并；拆分后原有内容会恢复</div>';
    panel.innerHTML = html;
  }
  function tableUiAfter(ok, msg){
    if(!tableUi) return;
    tableUiRender();
    tableUiStatus(msg || (ok ? '已更新' : '操作未生效'));
  }
  function tableUiAction(act){
    if(!act) return;
    if(act === "close"){ tableUiClose(); return; }
    if(act === "merge"){
      var okMerge = tableMerge(true);
      tableUiAfter(okMerge, okMerge ? '已合并所选单元格' : '请先选中两个以上单元格');
      return;
    }
    if(act === "split"){
      var okSplit = tableSplit(true);
      tableUiAfter(okSplit, okSplit ? '已拆分单元格' : '当前单元格没有合并');
      return;
    }
    if(act === "colw" || act === "rowh"){
      var input = tableUi.panel.querySelector('[data-hg-tb-in="' + act + '"]');
      var val = input ? Number(input.value) : NaN;
      if(!isFinite(val) || val <= 0){ tableUiStatus('请输入有效的像素值'); return; }
      var okNum = act === "colw" ? tableColWidth(val, true) : tableRowHeight(val, true);
      tableUiAfter(okNum, okNum ? (act === "colw" ? '列宽已更新' : '行高已更新') : '调整失败');
      return;
    }
    if(act === "color"){
      var color = tableUi.panel.querySelector('[data-hg-tb-in="color"]');
      var okColor = !!color && tableCellProps({ background: color.value }, true);
      tableUiAfter(okColor, okColor ? '底纹已更新' : '底纹设置失败');
      return;
    }
    if(act.indexOf("shade:") === 0){
      var okShade = tableCellProps({ background: act.slice(6) }, true);
      tableUiAfter(okShade, okShade ? '底纹已更新' : '底纹设置失败');
      return;
    }
    if(act.indexOf("valign:") === 0){
      var okVa = tableCellProps({ vAlign: Number(act.slice(7)) }, true);
      tableUiAfter(okVa, okVa ? '对齐已更新' : '对齐设置失败');
      return;
    }
    if(act.indexOf("align:") === 0){
      var okAlign = tableAlign(Number(act.slice(6)), true);
      tableUiAfter(okAlign, okAlign ? '水平对齐已更新' : '对齐设置失败');
      return;
    }
    if(act === "colEven" || act === "colFit"){
      var okCols = tableColumnEven(act === "colFit" ? "fit" : "even", true);
      tableUiAfter(okCols, okCols ? (act === "colFit" ? '已按内容分配列宽' : '列宽已等分') : '列宽调整失败');
      return;
    }
    if(act === "header"){
      var curCtx = tableUi.ctx || tableContextNow();
      var okHead = curCtx ? tableHeader(!curCtx.header, true) : false;
      tableUiAfter(okHead, okHead ? (curCtx && curCtx.header ? '已取消首行表头' : '已标记首行表头') : '表头设置失败');
      return;
    }
    if(act === "rowAbove" || act === "rowBelow" || act === "colLeft" || act === "colRight"){
      tableInsert(act).then(function(ok){
        tableUiAfter(ok, ok ? '已插入' + (act === "rowAbove" ? '上方行' : act === "rowBelow" ? '下方行' : act === "colLeft" ? '左侧列' : '右侧列') : '插入失败');
      });
      return;
    }
    if(act === "rowDel" || act === "colDel" || act === "tableDel"){
      var delId = act === "rowDel" ? "doc.table.delete-rows"
        : act === "colDel" ? "doc.table.delete-columns" : "doc.table.delete-table";
      var okDel = runUniverCommand(univer, delId);
      window.setTimeout(tableUiSync, 120);
      tableUiStatus(okDel ? '已删除' : '删除失败');
    }
  }
  /* 上下文签名：选区/单元格属性没变时不重绘，避免打字时把输入框重建掉 */
  function tableUiSig(ctx){
    if(!ctx) return "";
    return [ctx.tableId, ctx.rect.r1, ctx.rect.c1, ctx.rect.r2, ctx.rect.c2,
      ctx.cellCount, ctx.merged ? 1 : 0, ctx.colWidth, ctx.rowHeight,
      ctx.background || "", ctx.vAlign || 0, ctx.textAlign || 0, ctx.header ? 1 : 0].join("|");
  }
  function tableUiSync(){
    if(tableUiDisposed || tableUiReadOnly) return;
    var ui = tableUiEls();
    var ctx = tableUiCtx();
    ui.ctx = ctx;
    ui.bar.hidden = !ctx;
    if(!ctx){
      tableUiClose();
      tableQuickHide();
      return;
    }
    if(ui.open && tableUiSig(ctx) !== ui.sig) tableUiRender();
    tableUiPlace();
    /* 面板开着时不再叠一条浮条；面板关闭时浮条跟随真实选区（不用 last 兜底） */
    if(ui.open) tableQuickHide();
    else tableQuickSync(tableContextNow());
  }
  /* ---- 表格选区浮条：多格/合并格选中后贴着选区出现 ---- */
  var tableQuick = null;
  var tableQuickSig = "";
  /* 右键菜单打开期间抑制浮条：菜单外的命令面板更完整，浮条叠在菜单后只是噪点 */
  var tableQuickHold = false;
  var tableQuickPopKind = "";
  function tableQuickEl(){
    if(tableQuick && tableQuick.parentNode === host) return tableQuick;
    var el = document.createElement("div");
    el.className = "hg-tablequick";
    el.hidden = true;
    el.setAttribute("role", "toolbar");
    el.setAttribute("aria-label", "表格选区操作");
    /* 数字/取色控件要能拿到焦点，其余区域按下时不夺焦点（保住画布选区） */
    el.addEventListener("mousedown", function(e){
      if(e.target && e.target.closest && e.target.closest("input,label")) return;
      e.preventDefault();
    });
    el.addEventListener("click", function(e){
      var pick = e.target && e.target.closest ? e.target.closest("[data-hg-tq-pop]") : null;
      if(pick){ tableQuickPick(pick.getAttribute("data-hg-tq-pop")); return; }
      var btn = e.target && e.target.closest ? e.target.closest("[data-hg-tq]") : null;
      if(!btn || btn.disabled) return;
      var act = btn.getAttribute("data-hg-tq");
      if(act === "bg" || act === "va"){ tableQuickPopToggle(act); return; }
      tableQuickRun(act, btn.getAttribute("data-hg-tq-v"));
    });
    el.addEventListener("change", function(e){
      var input = e.target && e.target.closest ? e.target.closest("[data-hg-tq-custom]") : null;
      if(!input || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(input.value)) return;
      tableQuickPick("bg:" + input.value);
    });
    host.appendChild(el);
    tableQuick = el;
    return el;
  }
  function tableQuickHide(){
    if(tableQuick){
      tableQuick.hidden = true;
      var pop = tableQuick.querySelector(".hg-tq-pop");
      if(pop) pop.hidden = true;
      tableQuick.querySelectorAll('[aria-expanded="true"]').forEach(function(b){
        b.setAttribute("aria-expanded", "false");
      });
    }
    tableQuickSig = "";
    tableQuickPopKind = "";
  }
  function tableQuickHTML(ctx){
    /* 点选合并格时选区通常就是整个合并范围，按“合并单格”给操作，而不是当成多格 */
    var anchor = ctx.anchor || {};
    var spanRows = anchor.rowSpan || 1, spanCols = anchor.colSpan || 1;
    var wholeMerged = ctx.merged
      && ctx.rect.r1 === ctx.anchor.r && ctx.rect.c1 === ctx.anchor.c
      && ctx.rect.r2 === ctx.anchor.r + spanRows - 1
      && ctx.rect.c2 === ctx.anchor.c + spanCols - 1;
    var multi = ctx.cellCount > 1 && !wholeMerged;
    var btn = function(act, ico, label, extra, val){
      return '<button type="button" class="hg-tq-btn" data-hg-tq="' + act + '"'
        + (val != null ? ' data-hg-tq-v="' + val + '"' : "")
        + (extra || "") + ' title="' + label + '">'
        + '<span class="hg-tq-ic">' + icon(ico, 13) + '</span>' + label + '</button>';
    };
    var html = "";
    if(multi){
      html += btn("merge", "mergeCell", "合并", ctx.cellCount < 2 ? " disabled" : "")
        + (ctx.merged ? btn("split", "splitCell", "拆分") : "")
        + '<span class="hg-tq-sep" aria-hidden="true"></span>'
        + btn("align", "alignLeft", "左对齐", "", 1)
        + btn("align", "alignCenter", "居中", "", 2)
        + btn("align", "alignRight", "右对齐", "", 3)
        + '<span class="hg-tq-sep" aria-hidden="true"></span>'
        + btn("bg", "fill", "背景色");
    }else{
      /* 合并后的单格：拆分 / 背景 / 垂直对齐 */
      html += btn("split", "splitCell", "拆分")
        + '<span class="hg-tq-sep" aria-hidden="true"></span>'
        + btn("bg", "fill", "背景")
        + btn("va", "vAlignCenter", "垂直对齐");
    }
    return html + '<div class="hg-tq-pop" role="menu" hidden></div>';
  }
  function tableQuickPopHTML(kind){
    if(kind === "bg"){
      var shades = [
        { v: "", n: "无底色" }, { v: "#F2F3F5", n: "灰色" }, { v: "#FFF7E6", n: "橙色" },
        { v: "#E8F3FF", n: "蓝色" }, { v: "#EAF7EE", n: "绿色" }, { v: "#FFECEC", n: "红色" }
      ];
      return shades.map(function(sh){
        return sh.v
          ? '<button type="button" class="hg-tq-sw" data-hg-tq-pop="bg:' + sh.v + '" title="' + sh.n + '" aria-label="' + sh.n + '" style="background:' + sh.v + '"></button>'
          : '<button type="button" class="hg-tq-sw hg-tq-sw-none" data-hg-tq-pop="bg:" title="无底色" aria-label="无底色">无</button>';
      }).join("")
        + '<label class="hg-tq-color" title="自定义颜色"><input type="color" value="#FFF7E6" data-hg-tq-custom aria-label="自定义底色"></label>';
    }
    return '<button type="button" data-hg-tq-pop="va:2">' + icon("vAlignTop", 13) + '顶端</button>'
      + '<button type="button" data-hg-tq-pop="va:3">' + icon("vAlignCenter", 13) + '居中</button>'
      + '<button type="button" data-hg-tq-pop="va:4">' + icon("vAlignBottom", 13) + '底端</button>'
      + '<button type="button" data-hg-tq-pop="va:0">默认</button>';
  }
  function tableQuickPopToggle(kind){
    if(!tableQuick) return;
    var pop = tableQuick.querySelector(".hg-tq-pop");
    if(!pop) return;
    if(tableQuickPopKind === kind && !pop.hidden){
      pop.hidden = true;
      tableQuickPopKind = "";
      var same = tableQuick.querySelector('[data-hg-tq="' + kind + '"]');
      if(same) same.setAttribute("aria-expanded", "false");
      return;
    }
    tableQuick.querySelectorAll('[aria-expanded="true"]').forEach(function(b){
      b.setAttribute("aria-expanded", "false");
    });
    tableQuickPopKind = kind;
    pop.innerHTML = tableQuickPopHTML(kind);
    pop.hidden = false;
    var barBtn = tableQuick.querySelector('[data-hg-tq="' + kind + '"]');
    if(barBtn) barBtn.setAttribute("aria-expanded", "true");
    /* 贴边翻转：下方放不下就翻到浮条上方，横向超出就右对齐 */
    var w = pop.offsetWidth || 150, h = pop.offsetHeight || 34;
    var barTop = parseFloat(tableQuick.style.top) || 0;
    var barLeft = parseFloat(tableQuick.style.left) || 0;
    var hostRect = host.getBoundingClientRect();
    pop.style.top = (barTop + h + 12 < hostRect.height) ? "calc(100% + 6px)" : (-(h + 6)) + "px";
    pop.style.left = "0";
    if(barLeft + w > hostRect.width - 6){
      pop.style.left = Math.min(0, hostRect.width - 6 - w - barLeft) + "px";
    }
  }
  function tableQuickPick(spec){
    var idx = String(spec || "").indexOf(":");
    if(idx < 0) return;
    var kind = spec.slice(0, idx), val = spec.slice(idx + 1);
    var ok = false;
    if(kind === "bg") ok = tableCellProps({ background: val });
    else if(kind === "va") ok = tableCellProps({ vAlign: Number(val) });
    if(!ok) return;
    tableQuickHide();
    clearTimeout(tableSyncTimer);
    tableSyncTimer = setTimeout(tableUiSync, 60);
    if(tableUi && tableUi.open) tableUiRender();
  }
  function tableQuickRun(act, val){
    var ok = false;
    if(act === "merge") ok = tableMerge(true);
    else if(act === "split") ok = tableSplit(true);
    else if(act === "align") ok = tableAlign(Number(val));
    tableQuickHide();
    clearTimeout(tableSyncTimer);
    tableSyncTimer = setTimeout(tableUiSync, 60);
    if(tableUi && tableUi.open){
      var labels = { merge: "已合并所选单元格", split: "已拆分单元格", align: "对齐已更新" };
      tableUiAfter(ok, ok ? labels[act] : (act === "merge" ? "请先选中两个以上单元格" : "操作未生效"));
    }
  }
  function tableQuickSync(ctx){
    if(tableUiDisposed || tableUiReadOnly || opts.readOnly || tableQuickHold){ tableQuickHide(); return; }
    if(!ctx || !(ctx.cellCount > 1 || ctx.merged)){ tableQuickHide(); return; }
    var rect = tableRectClient(ctx);
    if(!rect){ tableQuickHide(); return; }
    var el = tableQuickEl();
    var sig = [ctx.tableId, ctx.rect.r1, ctx.rect.c1, ctx.rect.r2, ctx.rect.c2, ctx.cellCount, ctx.merged ? 1 : 0].join("|");
    if(sig !== tableQuickSig){
      tableQuickSig = sig;
      tableQuickPopKind = "";
      el.innerHTML = tableQuickHTML(ctx);
    }
    var hostRect = host.getBoundingClientRect();
    el.hidden = false;
    el.style.visibility = "hidden";
    var w = el.offsetWidth || 150, h = el.offsetHeight || 30;
    var left = rect.left - hostRect.left + ((rect.right - rect.left) - w) / 2;
    var top = rect.top - hostRect.top - h - 8;
    if(top < 4) top = rect.bottom - hostRect.top + 8;
    left = Math.max(6, Math.min(left, hostRect.width - w - 6));
    top = Math.max(4, Math.min(top, hostRect.height - h - 4));
    el.style.left = Math.round(left) + "px";
    el.style.top = Math.round(top) + "px";
    el.style.visibility = "";
  }
  /* 浮层自身的事件（点按钮、在数字框里打字）不触发同步：
     重绘会替换输入框、丢掉焦点和已输入内容 */
  function scheduleTableSync(e){
    if(tableUiDisposed || tableUiReadOnly) return;
    if(e && e.target && typeof e.target.closest === "function"
      && e.target.closest(".hg-tablebar,.hg-tablepanel,.hg-tablequick")) return;
    clearTimeout(tableSyncTimer);
    tableSyncTimer = setTimeout(tableUiSync, 90);
  }
  function tableUiEsc(e){
    if(e.key !== "Escape") return;
    if(tableQuick) tableQuick.hidden = true;
    if(tableUi && tableUi.open) tableUiClose();
  }
  function tableUiHostScroll(e){
    tableQuickHide();
    /* scroll 会向上冒到捕获监听：面板内部滚动不能把自己的设置面板关掉 */
    if(!e || !e.target || typeof e.target.closest !== "function" || !e.target.closest(".hg-tablepanel")) tableUiClose();
    tableUiPlace();
  }
  function tableUiWindowResize(){
    tableQuickHide();
    tableUiPlace();
  }
  if(opts.tableTools !== false){
    host.addEventListener("mouseup", scheduleTableSync);
    host.addEventListener("keyup", scheduleTableSync);
    host.addEventListener("mousedown", function(e){
      if(!e.target.closest) return;
      tableQuickHold = false;
      if(e.target.closest(".hg-tablebar") || e.target.closest(".hg-tablepanel")) return;
      if(!e.target.closest(".hg-tablequick")) tableQuickHide();
      tableUiClose();
    }, true);
    host.addEventListener("contextmenu", function(){
      tableQuickHold = true;
      tableQuickHide();
    }, true);
    host.addEventListener("scroll", tableUiHostScroll, true);
    window.addEventListener("resize", tableUiWindowResize);
    document.addEventListener("keydown", tableUiEsc);
    scheduleTableSync();
  }


  /* 按引用文字找位置：先段内精确匹配，跨段/空白不同再在全量文本里忽略空白重找 */
  function quoteHits(text){
    var q = String(text || "").replace(/\s+/g, " ").trim();
    if(!q) return [];
    var hits = [];
    try{
      doc.getParagraphs().forEach(function(p){
        (p.findAllText(q, { matchCase: false }) || []).forEach(function(range){
          var rg = range.getRange();
          hits.push({ start: rg.startOffset, end: rg.endOffset });
        });
      });
    }catch(ex){ /* 版本差异 */ }
    if(hits.length) return hits;
    var full = "";
    try{
      var snap = doc.save();
      full = snap && snap.body && typeof snap.body.dataStream === "string" ? snap.body.dataStream : "";
    }catch(ex){ full = ""; }
    if(!full) return hits;
    var norm = "", map = [], prevSpace = false;
    for(var k = 0; k < full.length; k++){
      var ch = full.charAt(k);
      if(/\s/.test(ch)){
        if(norm.length === 0 || prevSpace) continue;
        norm += " "; map.push(k); prevSpace = true;
      }else{
        norm += ch; map.push(k); prevSpace = false;
      }
    }
    var nq = q.replace(/\s+/g, "");
    var idx = nq ? norm.indexOf(nq) : -1;
    if(idx >= 0) hits.push({ start: map[idx], end: map[idx + nq.length - 1] + 1 });
    return hits;
  }
  /* 评论高亮只存在于编辑器视图：导出/保存前剔除，避免锚点写进正文后与评论数据两套真相 */
  function cleanSnapshot(snap){
    var out = snap;
    try{
      var body = out && out.body;
      var list = body && body.customDecorations;
      if(Array.isArray(list)){
        var kept = list.filter(function(d){
          return !(d && typeof d.id === "string" && d.id.indexOf("hgcmt-") === 0);
        });
        if(kept.length !== list.length){
          out = Object.assign({}, out);
          out.body = Object.assign({}, body, { customDecorations: kept });
        }
      }
    }catch(ex){ /* 结构差异按原样返回 */ }
    try{
      /* DOC_DRAWING_PLUGIN 只是载入时的图纸资源：打开文档时按 drawings 现拼即可。
         存回快照会让 drawings 在正文里重复一份（老文档连 base64 也翻倍），这里去掉。 */
      if(out && Array.isArray(out.resources) && out.resources.some(function(r){
        return r && r.name === "DOC_DRAWING_PLUGIN";
      })){
        out = Object.assign({}, out);
        out.resources = out.resources.filter(function(r){
          return !r || r.name !== "DOC_DRAWING_PLUGIN";
        });
      }
    }catch(ex){ /* 结构差异忽略 */ }
    try{
      /* 代码块浅灰底纹只用于编辑态观感：阅读/分享/Word 导出各有代码块样式，
         保存前去掉代码块段落的这层底纹，避免在其它产出里重复。
         只剔除代码块范围内、且等于编辑器底色的段落底纹，正文里用户自设的底纹不动。 */
      var cbody = out && out.body;
      if(cbody && Array.isArray(cbody.blockRanges) && Array.isArray(cbody.paragraphs)){
        var codeRanges = cbody.blockRanges.filter(function(r){ return r && r.blockType === "code"; });
        var stripped = false;
        var paras = cbody.paragraphs.map(function(p){
          var sh = p && p.paragraphStyle && p.paragraphStyle.shading;
          if(!sh || !sh.backgroundColor || sh.backgroundColor.rgb !== CODE_BLOCK_BG_HEX) return p;
          var inCode = codeRanges.some(function(r){
            return p.startIndex > r.startIndex && p.startIndex < r.endIndex;
          });
          if(!inCode) return p;
          stripped = true;
          var ps = Object.assign({}, p.paragraphStyle);
          delete ps.shading;
          return Object.assign({}, p, { paragraphStyle: ps });
        });
        if(stripped){
          out = Object.assign({}, out);
          out.body = Object.assign({}, cbody, { paragraphs: paras });
        }
      }
    }catch(ex){ /* 结构差异忽略 */ }
    try{
      /* 纸面按容器宽做的视图级调整不落库：保存时还原打开时的规范纸面 */
      var fittedPage = pageGeometry && pageGeometry.fitted;
      if(fittedPage && out){
        var canonPage = pageGeometry.canonical.pageSize;
        if(out === snap) out = Object.assign({}, out);
        var style = out.documentStyle ? Object.assign({}, out.documentStyle) : {};
        if(canonPage) style.pageSize = Object.assign({}, canonPage);
        else delete style.pageSize;
        out.documentStyle = style;
      }
    }catch(ex){ /* 结构差异忽略 */ }
    return out;
  }
  /* 粘贴落点：offset 有值时先把光标移过去，再走 Univer 自己的 HTML/图片管线 */
  function pastePayload(offset, payload){
    if(!clip || typeof clip.legacyPaste !== "function") return false;
    try{
      if(typeof offset === "number"){
        try{ doc.setSelection(offset, offset); }catch(e){ /* 版本差异 */ }
      }
      try{
        var canvas = host.querySelector("canvas");
        if(canvas && typeof canvas.focus === "function") canvas.focus({ preventScroll: true });
      }catch(e){ /* 焦点不影响粘贴 */ }
      var data = Object.assign({ unitId: unitId, html: "", text: "", files: [] }, payload || {});
      Promise.resolve(clip.legacyPaste(data)).catch(function(){ /* 粘贴失败由调用方提示 */ });
      return true;
    }catch(ex){
      return false;
    }
  }
  /* ---- 代码块：右键/斜杠插入，画布无底框，插入后补等宽 + 整宽浅灰底纹 ---- */
  function codeBlockHtml(){
    return '<p><br></p><pre data-doc-type="code-block" style="font-family:Consolas,\'Courier New\',monospace;'
      + 'background:#f6f8fa;padding:12px;border-radius:6px;white-space:pre-wrap;"><code>代码</code></pre>';
  }
  /* 代码块补样式：画布不认 <pre> 的背景，这里落成等宽字体 + 段落级浅灰底纹（按行整宽铺开） */
  function caretOffset(){
    try{
      var svc = getSelectionService(univer);
      var active = svc && typeof svc.getActiveTextRange === "function" ? svc.getActiveTextRange() : null;
      if(active && typeof active.startOffset === "number") return active.startOffset;
    }catch(e){ /* 取不到光标 */ }
    return null;
  }
  function codeRangesOf(snap){
    var body = snap && snap.body;
    return ((body && body.blockRanges) || []).filter(function(r){ return r && r.blockType === "code"; });
  }
  /* 光标所在的代码块；strict 时不回退到「最后一个代码块」，给右键菜单判断可见性用 */
  function codeRangeStrict(snap){
    var caret = caretOffset();
    if(typeof caret !== "number") return null;
    return codeRangesOf(snap).filter(function(r){
      return caret >= r.startIndex && caret <= r.endIndex;
    })[0] || null;
  }
  function codeRangeAtCaret(snap){
    var hit = codeRangeStrict(snap);
    if(hit) return hit;
    var ranges = codeRangesOf(snap);
    return ranges.length ? ranges[ranges.length - 1] : null;
  }
  /* 代码块纯文本：块区间两端是 \u0010 / \u0011 标记位，块尾还有一个段落结束符 \r */
  function codeBlockTextOf(snap, range){
    var stream = snap && snap.body ? snap.body.dataStream : "";
    if(!range || typeof stream !== "string") return "";
    return stream.slice(range.startIndex + 1, range.endIndex)
      .replace(/\r+$/, "")
      .replace(/\r\n?/g, "\n");
  }
  /* 光标在代码块边界上按 Delete/Backspace 时，Univer 会把块标记 \u0010/\u0011 或
     块旁边的段落结束符 \r 当普通字符删掉：文字被挤出块外、块退化成空壳。
     块内普通换行合并（行首 Backspace / 行尾 Delete）不受影响，只拦结构性删除。 */
  function codeBoundaryProtected(snap, index){
    if(!snap || !snap.body || typeof index !== "number" || index < 0) return false;
    var stream = snap.body.dataStream;
    if(typeof stream !== "string" || index >= stream.length) return false;
    var ch = stream.charAt(index);
    if(ch !== "\u0010" && ch !== "\u0011" && ch !== "\r") return false;
    return codeRangesOf(snap).some(function(r){
      if(index === r.startIndex || index === r.endIndex) return true;
      /* 块前/块后的段落结束符、块内最后一行结束符：删掉都会把块与相邻段落并成一段 */
      return ch === "\r" && (index === r.startIndex - 1 || index === r.endIndex - 1 || index === r.endIndex + 1);
    });
  }
  /* 只在光标贴着代码块边界、且删除会吃掉块标记/相邻段落符时返回 true */
  function codeBoundaryEventHit(ev){
    if(opts.readOnly || disposed) return false;
    var target = ev.target;
    if(!target || typeof target.closest !== "function") return false;
    var uid = unitId;
    var inEditor = !!target.closest("#univer-doc-selection-container-" + uid);
    if(!uid || !inEditor) return false;
    var caret = null;
    try{
      var svc = getSelectionService(univer);
      var active = svc && typeof svc.getActiveTextRange === "function" ? svc.getActiveTextRange() : null;
      if(active && typeof active.startOffset === "number" && active.startOffset === active.endOffset) caret = active.startOffset;
    }catch(e){ caret = null; }
    if(typeof caret !== "number") return false;
    var snap;
    try{ snap = doc.save(); }catch(e){ return false; }
    return codeBoundaryProtected(snap, ev.keyCode === 8 ? caret - 1 : caret);
  }
  function registerCodeBoundaryGuard(){
    if(opts.readOnly || disposed || codeBoundaryDone) return;
    if(!installShortcutGuard()) return;
    var hook = function(ev){ return codeBoundaryEventHit(ev); };
    codeBoundaryHooks.push(hook);
    codeBoundaryHook = hook;
    codeBoundaryDone = true;
  }
  /* 代码块语言写回 blockRanges[].codeLang：只改元数据，走可撤销的快照替换 */
  function setCodeLangById(blockId, lang){
    var norm = normalizeCodeLang(lang);
    var snap;
    try{ snap = doc.save(); }catch(e){ return false; }
    var ranges = codeRangesOf(snap);
    var range = blockId ? ranges.filter(function(r){ return r.blockId === blockId; })[0] : codeRangeStrict(snap);
    if(!range) return false;
    if(String(range.codeLang || "") === norm) return true;
    var sel = null;
    try{
      var svc = getSelectionService(univer);
      var active = svc && typeof svc.getActiveTextRange === "function" ? svc.getActiveTextRange() : null;
      if(active && typeof active.startOffset === "number"){
        sel = { start: active.startOffset, end: typeof active.endOffset === "number" ? active.endOffset : active.startOffset };
      }
    }catch(e){ /* 选区恢复失败不影响写入 */ }
    var next = Object.assign({}, snap);
    next.body = Object.assign({}, snap.body, {
      blockRanges: snap.body.blockRanges.map(function(r){
        return r === range ? Object.assign({}, r, { codeLang: norm }) : r;
      })
    });
    var ok = execSync("doc.command-replace-snapshot", { unitId: unitId, snapshot: next });
    if(ok && sel){
      try{ doc.setSelection(sel.start, sel.end); }catch(e){ /* 选区恢复失败不影响写入 */ }
    }
    if(ok) scheduleCodeBarSync();
    return ok;
  }
  /* 底纹是否已落到块内全部段落（块区间两端是标记位，段落 \r 只落在两者之间） */
  function codeBlockShaded(snap, range){
    var inside = ((snap && snap.body && snap.body.paragraphs) || []).filter(function(p){
      return p && typeof p.startIndex === "number"
        && p.startIndex > range.startIndex && p.startIndex < range.endIndex;
    });
    if(!inside.length) return false;
    return inside.every(function(p){
      var sh = p.paragraphStyle && p.paragraphStyle.shading;
      return !!(sh && sh.backgroundColor && sh.backgroundColor.rgb === CODE_BLOCK_BG_HEX);
    });
  }
  /* 粘贴落定后样式可能被模型重建冲掉，按块 id 重试几次直到底纹生效 */
  function shadeCodeBlock(blockId, left){
    left = typeof left === "number" ? left : 3;
    var snap;
    try{ snap = doc.save(); }catch(e){ return; }
    var body = snap && snap.body;
    if(!body || !Array.isArray(body.blockRanges)) return;
    var ranges = body.blockRanges.filter(function(r){ return r && r.blockType === "code"; });
    var range = (blockId && ranges.filter(function(r){ return r.blockId === blockId; })[0])
      || codeRangeAtCaret(snap);
    if(!range) return;
    var marks = (body.paragraphs || []).filter(function(p){
      return p && typeof p.startIndex === "number"
        && p.startIndex > range.startIndex && p.startIndex < range.endIndex;
    }).map(function(p){ return p.startIndex; });
    var start = range.startIndex + 1;
    var end = marks.length ? Math.max.apply(null, marks) : range.endIndex - 1;
    if(codeBlockShaded(snap, range)){
      try{ doc.setSelection(end, end); }catch(e){ /* 光标复位失败不影响内容 */ }
      return;
    }
    if(end <= start) return;
    try{ doc.setSelection(start, end); }catch(e){ return; }
    execAsync("doc.command.set-inline-format-font-family", { value: CODE_BLOCK_FONT })
      .then(function(){
        return execAsync("doc-paragraph-setting.command", {
          paragraph: { shading: { backgroundColor: { rgb: CODE_BLOCK_BG_HEX } } }
        });
      })
      .then(function(){
        if(left > 0) setTimeout(function(){ shadeCodeBlock(blockId, left - 1); }, 250);
        else{ try{ doc.setSelection(end, end); }catch(e){ /* 光标复位失败不影响内容 */ } }
      });
  }
  /* ---- 粘贴进来的代码块：一个段落 + 原文 LF ----
     Univer 的 HTML 转换把 <pre> 的 textContent 整段塞进一个段落，换行保留为 `\n`；
     而 `\n` 在 dataStream 里是分节符：画布会画出整行空行、块顶留白，snapshotToHtml 直接产空串。
     这里复用打开文档时的归一（LF 拆 `\r` 段落 + 等宽/浅灰底），并把围栏语言写回 codeLang，
     让存库结构直接等于「保存后重开」的结构。只处理含裸 LF 的块与本次新增的块。 */
  function codeBlockNeedsFix(snap){
    var stream = snap && snap.body && typeof snap.body.dataStream === "string" ? snap.body.dataStream : "";
    if(!stream) return false;
    return codeRangesOf(snap).some(function(r){
      return stream.slice(r.startIndex + 1, r.endIndex).indexOf("\n") >= 0;
    });
  }
  function fixPastedCodeBlocks(prevIds, langs, texts){
    var snap;
    try{ snap = doc.save(); }catch(e){ return false; }
    prevIds = prevIds || [];
    langs = langs || [];
    texts = texts || [];
    var ranges = codeRangesOf(snap).slice().sort(function(a, b){ return a.startIndex - b.startIndex; });
    var assign = {}, langDirty = false;
    if(texts.length){
      /* 按块内文本认领本次粘贴的围栏：不依赖 blockId 生成顺序，粘贴在文中间也准 */
      var used = {};
      ranges.forEach(function(r){
        if(prevIds.indexOf(r.blockId) >= 0) return;
        var text = codeBlockTextOf(snap, r);
        for(var i = 0; i < texts.length; i++){
          if(used[i] || texts[i] !== text) continue;
          used[i] = 1;
          var lang = resolveMarkdownLang(langs[i]);
          if(lang && lang !== normalizeCodeLang(r.codeLang)){ assign[r.blockId] = lang; langDirty = true; }
          break;
        }
      });
    }
    var structural = codeBlockNeedsFix(snap);
    if(!structural && !langDirty) return false;
    var sel = null;
    try{
      var svc = getSelectionService(univer);
      var active = svc && typeof svc.getActiveTextRange === "function" ? svc.getActiveTextRange() : null;
      if(active && typeof active.startOffset === "number"){
        sel = { start: active.startOffset, end: typeof active.endOffset === "number" ? active.endOffset : active.startOffset };
      }
    }catch(e){ /* 选区恢复失败不影响写入 */ }
    var next = normalizeSnapshotCodeFont(normalizeSnapshotNewlines(snap));
    if(langDirty){
      next = Object.assign({}, next, {
        body: Object.assign({}, next.body, {
          blockRanges: next.body.blockRanges.map(function(r){
            return assign[r.blockId] ? Object.assign({}, r, { codeLang: assign[r.blockId] }) : r;
          })
        })
      });
    }
    var ok = execSync("doc.command-replace-snapshot", { unitId: unitId, snapshot: next });
    if(ok && sel){
      /* 段落记录是新增的，dataStream 长度不变，原偏移仍然有效 */
      try{ doc.setSelection(sel.start, sel.end); }catch(e){ /* 选区恢复失败不影响写入 */ }
    }
    if(ok) scheduleCodeBarSync();
    return ok;
  }
  /* 粘贴管线分几拍落 mutation：按短间隔轮询，连续两次没有可修内容即收手 */
  var pasteFixTimer = 0;
  function queuePasteCodeFix(prevIds, langs, texts){
    if(pasteFixTimer){ clearTimeout(pasteFixTimer); pasteFixTimer = 0; }
    var tries = 0, clean = 0;
    var step = function(){
      pasteFixTimer = 0;
      if(disposed) return;
      var changed = fixPastedCodeBlocks(prevIds, langs, texts);
      clean = changed ? 0 : clean + 1;
      if(clean >= 3 || ++tries >= 12) return;
      pasteFixTimer = setTimeout(step, changed ? 200 : 150);
    };
    pasteFixTimer = setTimeout(step, 30);
  }
  /* 「+」插入菜单的落点：docs-ui 在打开菜单时写 insertRange，与内建表格/图片共用同一服务 */
  function consumeInsertOffset(){
    try{
      var inj = injector();
      var Svc = window.UniverDocs && window.UniverDocs.DocContentInsertService;
      var svc = inj && Svc ? inj.get(Svc) : null;
      var range = svc && typeof svc.consumeInsertRange === "function" ? svc.consumeInsertRange(unitId) : null;
      return range && typeof range.startOffset === "number" ? range.startOffset : null;
    }catch(e){ return null; }
  }
  function pasteCodeBlock(offset, lang){
    if(!clip){
      try{
        var inj = injector();
        clip = inj && window.UniverDocsUi.IDocClipboardService ? inj.get(window.UniverDocsUi.IDocClipboardService) : null;
      }catch(e){ clip = null; }
    }
    if(!clip || typeof clip.legacyPaste !== "function") return false;
    var picked = normalizeCodeLang(lang);
    try{
      if(typeof offset === "number"){
        try{ doc.setSelection(offset, offset); }catch(e){ /* 版本差异 */ }
      }
      try{
        var canvas = host.querySelector("canvas");
        if(canvas && typeof canvas.focus === "function") canvas.focus({ preventScroll: true });
      }catch(e){ /* 焦点不影响粘贴 */ }
      var prevIds = [];
      try{
        var pre = doc.save();
        prevIds = (((pre && pre.body && pre.body.blockRanges) || [])).filter(function(r){
          return r && r.blockType === "code";
        }).map(function(r){ return r.blockId; });
      }catch(e){ /* 拿不到就按光标定位新块 */ }
      Promise.resolve(clip.legacyPaste({ unitId: unitId, html: codeBlockHtml(), text: "代码", files: [] }))
        .then(function(){
          setTimeout(function(){
            var newId = null;
            try{
              var post = doc.save();
              var added = (((post && post.body && post.body.blockRanges) || [])).filter(function(r){
                return r && r.blockType === "code" && prevIds.indexOf(r.blockId) < 0;
              })[0];
              if(added) newId = added.blockId;
            }catch(e){ /* 按光标定位 */ }
            /* 先写语言再上底纹：语言替换是同步快照操作，底纹命令随后落在同一段文本上 */
            if(picked) setCodeLangById(newId, picked);
            shadeCodeBlock(newId);
            scheduleCodeBarSync();
          }, 30);
        })
        .catch(function(){ /* 粘贴失败由调用方提示 */ });
      return true;
    }catch(ex){
      return false;
    }
  }
  /* ---- 代码块头部条（飞书样式）：代码块可见时在块顶内边距里放一条「代码块 · 语言 · 复制」，
     语言按钮弹全量可搜索列表；画布不支持的折叠入口不做 ---- */
  var CODE_BAR_H = 24;
  var codeBarState = null;
  function docRenderUnit(){
    var inj = injector();
    var Rm = window.UniverEngineRender && window.UniverEngineRender.IRenderManagerService;
    var rm = inj && Rm ? inj.get(Rm) : null;
    return rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
  }
  /* 代码块段落几何：findParagraphBoundsInRange 给出每段 rect 与首行 rect；
     多段块取最小 top / 最大 bottom，首段首行与块顶的差就是顶部内边距 */
  function codeBlockClientRect(range){
    var ru = docRenderUnit();
    var EvSvc = window.UniverDocsUi && window.UniverDocsUi.DocEventManagerService;
    if(!ru || !EvSvc || typeof ru.with !== "function" || !range) return null;
    var ev = null;
    try{ ev = ru.with(EvSvc); }catch(e){ return null; }
    if(!ev || typeof ev.findParagraphBoundsInRange !== "function") return null;
    var bounds = null;
    try{ bounds = ev.findParagraphBoundsInRange(range.startIndex, range.endIndex); }catch(e){ return null; }
    if(!bounds || !bounds.length) return null;
    var toClient = tableClientMapper(ru);
    if(!toClient) return null;
    var top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity, first = null;
    bounds.forEach(function(b){
      var r = b && b.rect;
      if(!r || typeof r.top !== "number") return;
      if(r.top < top){ top = r.top; first = b; }
      if(r.bottom > bottom) bottom = r.bottom;
      if(typeof r.left === "number" && r.left < left) left = r.left;
      if(typeof r.right === "number" && r.right > right) right = r.right;
    });
    if(!first || !isFinite(top)) return null;
    var tl = toClient(left, top);
    var br = toClient(right, bottom);
    var padTop = 0;
    var fl = first.firstLine;
    if(fl && typeof fl.top === "number"){
      var flc = toClient(first.rect.left, fl.top);
      padTop = Math.max(0, flc.y - tl.y);
    }
    return { left: tl.x, top: tl.y, width: Math.max(0, br.x - tl.x), height: Math.max(0, br.y - tl.y), padTop: padTop };
  }
  function codeBarCreate(){
    var el = document.createElement("div");
    el.className = "hg-codebar";
    el.hidden = true;
    el.innerHTML = '<span class="hg-cb-label"><span class="hg-cb-ic">' + icon("codeBlock", 13) + '</span>代码块</span>'
      + '<span class="hg-cb-sp"></span>'
      + '<button type="button" class="hg-cb-lang" aria-haspopup="menu" aria-expanded="false" title="选择代码块语言">'
      + '<span class="hg-cb-lang-name"></span><span class="hg-cb-ic">' + icon("caretDown", 12) + '</span></button>'
      + '<button type="button" class="hg-cb-copy" title="复制" aria-label="复制代码">' + icon("copy", 14) + '</button>';
    /* 按下不夺画布焦点；按钮自己处理点击 */
    el.addEventListener("mousedown", function(e){ e.preventDefault(); });
    el.addEventListener("click", function(e){
      var blockId = el.getAttribute("data-hg-cb-block") || "";
      var target = e.target && e.target.closest ? e.target : null;
      if(target && target.closest(".hg-cb-lang")){
        var btn = target.closest(".hg-cb-lang");
        codeBarMenuOpen(blockId, btn.getBoundingClientRect());
        return;
      }
      if(target && target.closest(".hg-cb-copy")) codeBarCopy(blockId);
    });
    host.appendChild(el);
    codeBarPool.push(el);
    return el;
  }
  function codeBarCopy(blockId){
    var snap;
    try{ snap = doc.save(); }catch(e){ return; }
    var range = codeRangesOf(snap).filter(function(r){ return r.blockId === blockId; })[0];
    var text = codeBlockTextOf(snap, range);
    if(!text){ toast("代码块为空，暂无可复制内容", "warn"); return; }
    copyToClipboard(text, "代码已复制");
  }
  function codeBarMenuClose(){
    if(codeBarMenuEl) codeBarMenuEl.hidden = true;
    codeBarMenuBlockId = "";
    codeBarPool.forEach(function(el){
      var b = el.querySelector(".hg-cb-lang");
      if(b) b.setAttribute("aria-expanded", "false");
    });
  }
  function codeBarMenuRender(filter){
    var el = codeBarMenuEl;
    if(!el) return;
    var list = el.querySelector(".hg-cb-list");
    var f = String(filter || "").trim().toLowerCase();
    var range = null;
    try{
      range = codeRangesOf(doc.save()).filter(function(r){ return r.blockId === codeBarMenuBlockId; })[0] || null;
    }catch(e){ range = null; }
    var cur = range ? normalizeCodeLang(range.codeLang) : "";
    var rows = CODE_LANGS.filter(function(l){
      return !f || l.name.toLowerCase().indexOf(f) >= 0 || l.v.indexOf(f) >= 0;
    });
    list.innerHTML = rows.length ? rows.map(function(l){
      var on = l.v === cur;
      return '<button type="button" class="hg-cb-item' + (on ? " is-on" : "") + '" data-hg-cb-lang="' + l.v + '" role="menuitemradio" aria-checked="' + (on ? "true" : "false") + '">'
        + '<span>' + l.name + '</span>'
        + (on ? '<span class="hg-cb-ck">' + icon("check", 13) + '</span>' : "")
        + '</button>';
    }).join("") : '<div class="hg-cb-empty">没有匹配的语言</div>';
    codeBarMenuRevealCurrent();
  }
  /* 当前语言滚到列表可视区；菜单隐藏时量不到几何，放到摆放完成后再调一次 */
  function codeBarMenuRevealCurrent(){
    var el = codeBarMenuEl;
    if(!el || el.hidden) return;
    var list = el.querySelector(".hg-cb-list");
    var onEl = list && list.querySelector(".is-on");
    if(!onEl) return;
    var lr = list.getBoundingClientRect(), rr = onEl.getBoundingClientRect();
    if(rr.top < lr.top || rr.bottom > lr.bottom) list.scrollTop += Math.round(rr.top - lr.top - 8);
  }
  function codeBarMenuEnsure(){
    if(codeBarMenuEl && codeBarMenuEl.parentNode === host) return codeBarMenuEl;
    var el = document.createElement("div");
    el.className = "hg-codebar-menu";
    el.hidden = true;
    el.innerHTML = '<div class="hg-cb-search"><span class="hg-cb-ic">' + icon("search", 13) + '</span>'
      + '<input type="text" placeholder="搜索语言" aria-label="搜索语言" autocomplete="off"></div>'
      + '<div class="hg-cb-list" role="menu"></div>';
    el.addEventListener("mousedown", function(e){
      if(e.target && e.target.tagName === "INPUT") return;
      e.preventDefault();
    });
    var input = el.querySelector("input");
    input.addEventListener("input", function(){ codeBarMenuRender(input.value); });
    input.addEventListener("keydown", function(e){
      if(e.key === "Escape"){ e.stopPropagation(); codeBarMenuClose(); }
    });
    el.addEventListener("click", function(e){
      var item = e.target && e.target.closest ? e.target.closest("[data-hg-cb-lang]") : null;
      if(!item) return;
      var blockId = codeBarMenuBlockId;
      var v = item.getAttribute("data-hg-cb-lang") || "";
      codeBarMenuClose();
      if(blockId && setCodeLangById(blockId, v)) codeBarSync();
    });
    host.appendChild(el);
    codeBarMenuEl = el;
    return el;
  }
  function codeBarMenuPlace(anchorRect){
    var el = codeBarMenuEl;
    if(!el || !anchorRect) return;
    el.style.visibility = "hidden";
    el.hidden = false;
    var hostRect = host.getBoundingClientRect();
    var w = el.offsetWidth || 236, h = el.offsetHeight || 300;
    var left = (anchorRect.right - hostRect.left) - w;
    left = Math.max(6, Math.min(left, hostRect.width - w - 6));
    var top = anchorRect.bottom - hostRect.top + 4;
    if(top + h > hostRect.height - 4) top = Math.max(4, anchorRect.top - hostRect.top - h - 4);
    el.style.left = Math.round(left) + "px";
    el.style.top = Math.round(top) + "px";
    el.style.visibility = "";
  }
  function codeBarMenuOpen(blockId, anchorRect){
    if(opts.readOnly || tableUiReadOnly || disposed) return;
    var el = codeBarMenuEnsure();
    if(!el.hidden && codeBarMenuBlockId === blockId){ codeBarMenuClose(); return; }
    codeBarMenuBlockId = blockId;
    var input = el.querySelector("input");
    input.value = "";
    codeBarMenuRender("");
    codeBarMenuPlace(anchorRect);
    codeBarMenuRevealCurrent();
    codeBarPool.forEach(function(bar){
      var b = bar.querySelector(".hg-cb-lang");
      if(b) b.setAttribute("aria-expanded", bar.getAttribute("data-hg-cb-block") === blockId ? "true" : "false");
    });
    setTimeout(function(){
      try{ input.focus({ preventScroll: true }); }catch(e){ /* 忽略 */ }
    }, 0);
  }
  /* 右键菜单「代码块语言」：菜单点击关闭后按当前代码块定位再弹语言列表 */
  function openCodeLangPicker(){
    if(opts.readOnly || tableUiReadOnly || disposed) return false;
    codeBarSync(true);
    var snap;
    try{ snap = doc.save(); }catch(e){ return false; }
    var range = codeRangeStrict(snap);
    if(!range) return false;
    var bar = codeBarPool.filter(function(b){
      return !b.hidden && b.getAttribute("data-hg-cb-block") === range.blockId;
    })[0];
    if(bar){
      var btn = bar.querySelector(".hg-cb-lang");
      codeBarMenuOpen(range.blockId, btn.getBoundingClientRect());
      return true;
    }
    var rect = codeBlockClientRect(range);
    if(!rect) return false;
    codeBarMenuOpen(range.blockId, { left: rect.left, top: rect.top, right: rect.left + 120, bottom: rect.top + CODE_BAR_H });
    return true;
  }
  function codeBarHideAll(){
    codeBarPool.forEach(function(el){ el.hidden = true; });
    codeBarMenuClose();
  }
  /* 位置层：滚动时只按缓存的块区间重算位置，不再取快照；语言菜单跟随所属块，块不可见才收起 */
  function codeBarLayout(){
    if(!codeBarState || !codeBarState.ranges.length){ codeBarHideAll(); return; }
    var hostRect = host.getBoundingClientRect();
    var used = 0;
    codeBarState.ranges.forEach(function(range){
      var rect = codeBlockClientRect(range);
      if(!rect || rect.width < 120) return;
      var relTop = rect.top - hostRect.top, relBottom = relTop + rect.height;
      if(relBottom < 0 || relTop > hostRect.height) return;
      var el = codeBarPool[used] || codeBarCreate();
      used++;
      el.hidden = false;
      el.setAttribute("data-hg-cb-block", range.blockId);
      var name = codeLangName(range.codeLang);
      if(el._lang !== name){
        el._lang = name;
        var span = el.querySelector(".hg-cb-lang-name");
        if(span) span.textContent = name;
      }
      var compact = rect.padTop < CODE_BAR_H + 2;
      el.classList.toggle("is-compact", compact);
      if(compact){
        el.style.width = "auto";
        el.style.left = Math.round(Math.max(6, rect.left - hostRect.left)) + "px";
        var top = relTop - CODE_BAR_H - 6;
        if(top < 4) top = relTop + 2;
        el.style.top = Math.round(Math.min(top, hostRect.height - CODE_BAR_H - 4)) + "px";
      }else{
        var innerTop = relTop + Math.max(0, (rect.padTop - CODE_BAR_H) / 2);
        el.style.width = Math.round(rect.width) + "px";
        el.style.left = Math.round(rect.left - hostRect.left) + "px";
        el.style.top = Math.round(Math.max(relTop, Math.min(innerTop, relBottom - CODE_BAR_H))) + "px";
      }
    });
    for(var i = used; i < codeBarPool.length; i++) codeBarPool[i].hidden = true;
    /* 语言菜单已打开时跟随所属块的按钮重新定位；块滚出视口才收起 */
    if(codeBarMenuBlockId && codeBarMenuEl && !codeBarMenuEl.hidden){
      var openBar = codeBarPool.filter(function(b){
        return !b.hidden && b.getAttribute("data-hg-cb-block") === codeBarMenuBlockId;
      })[0];
      if(openBar) codeBarMenuPlace(openBar.querySelector(".hg-cb-lang").getBoundingClientRect());
      else codeBarMenuClose();
    }
  }
  function codeBarSync(refresh){
    if(disposed || opts.readOnly || tableUiReadOnly){ codeBarHideAll(); return; }
    if(refresh !== false){
      try{
        codeBarState = { ranges: codeRangesOf(doc.save()) };
      }catch(e){ codeBarState = null; }
    }
    codeBarLayout();
  }
  function scheduleCodeBarSync(){
    if(disposed || opts.readOnly || tableUiReadOnly) return;
    clearTimeout(codeBarTimer);
    codeBarTimer = setTimeout(function(){ codeBarSync(true); }, 90);
  }
  function scheduleCodeBarScroll(){
    if(disposed || opts.readOnly || tableUiReadOnly) return;
    if(codeBarRaf) return;
    codeBarRaf = requestAnimationFrame(function(){ codeBarRaf = 0; codeBarSync(false); });
  }
  function bindCodeBar(){
    if(codeBarBound || opts.readOnly || disposed) return;
    codeBarBound = true;
    var onDocDown = function(e){
      if(!codeBarMenuEl || codeBarMenuEl.hidden) return;
      if(e.target && e.target.closest && (e.target.closest(".hg-codebar-menu") || e.target.closest(".hg-codebar"))) return;
      codeBarMenuClose();
    };
    var onDocKey = function(e){
      if(e.key === "Escape" && codeBarMenuEl && !codeBarMenuEl.hidden) codeBarMenuClose();
    };
    /* 画布滚动收起语言菜单；菜单内部列表滚动不算画布滚动 */
    var onHostScroll = function(e){
      if(e && e.target && e.target.closest && e.target.closest(".hg-codebar-menu")) return;
      if(codeBarMenuEl && !codeBarMenuEl.hidden) codeBarMenuClose();
      scheduleCodeBarScroll();
    };
    host.addEventListener("mouseup", scheduleCodeBarSync);
    host.addEventListener("keyup", scheduleCodeBarSync);
    host.addEventListener("scroll", onHostScroll, true);
    window.addEventListener("resize", scheduleCodeBarScroll);
    document.addEventListener("mousedown", onDocDown, true);
    document.addEventListener("keydown", onDocKey);
    codeBarCleanup = function(){
      host.removeEventListener("mouseup", scheduleCodeBarSync);
      host.removeEventListener("keyup", scheduleCodeBarSync);
      host.removeEventListener("scroll", onHostScroll, true);
      window.removeEventListener("resize", scheduleCodeBarScroll);
      document.removeEventListener("mousedown", onDocDown, true);
      document.removeEventListener("keydown", onDocKey);
    };
    scheduleCodeBarSync();
  }
  /* 右键代码块：插入（先选语言）/ 改语言 / 复制。
     Univer 菜单的父项 id 就是子菜单配置对象的键，语言列表作为同级兄弟键挂在父配置下，
     展开时 getMenuByPositionKey(父 id) 只会取到语言项，父项本身不会出现在自己的子菜单里。 */
  function registerCodeBlockMenu(){
    if(opts.readOnly || codeBlockMenuDone || disposed) return;
    var inj = injector();
    var cmds = inj && U.ICommandService ? inj.get(U.ICommandService) : null;
    var menus = inj && window.UniverUi && window.UniverUi.IMenuManagerService
      ? inj.get(window.UniverUi.IMenuManagerService) : null;
    if(!cmds || !menus) return;
    function has(id){
      return typeof cmds.hasCommand === "function" && cmds.hasCommand(id);
    }
    function inCode(){
      try{ return !!codeRangeStrict(doc.save()); }catch(e){ return false; }
    }
    function hiddenUnlessInCode(){
      var rx = window.rxjs;
      return rx && typeof rx.of === "function" ? rx.of(!inCode()) : undefined;
    }
    if(!has(CODE_BLOCK_MENU_ID)){
      var disp = cmds.registerCommand({
        id: CODE_BLOCK_MENU_ID,
        type: U.CommandType.COMMAND,
        /* CommandService 通过 injector.invoke 调用：第一个参数是 accessor，命令参数在第二个 */
        handler: function(accessor, params){
          return pasteCodeBlock(caretOffset(), params && params.lang);
        }
      });
      if(disp) codeBlockCmdDisp = disp;
    }
    if(!has(CODE_BLOCK_BELOW_ID)){
      cmds.registerCommand({
        id: CODE_BLOCK_BELOW_ID,
        type: U.CommandType.COMMAND,
        handler: function(){
          var off = consumeInsertOffset();
          return pasteCodeBlock(typeof off === "number" ? off : caretOffset());
        }
      });
    }
    if(!has(CODE_LANG_MENU_ID)){
      cmds.registerCommand({
        id: CODE_LANG_MENU_ID,
        type: U.CommandType.COMMAND,
        /* 语言列表统一走画布浮层的可搜索菜单（与头部条同一个选择器） */
        handler: function(accessor, params){
          if(params && params.lang) return setCodeLangById(null, params.lang);
          return openCodeLangPicker();
        }
      });
    }
    if(!has(CODE_COPY_MENU_ID)){
      cmds.registerCommand({
        id: CODE_COPY_MENU_ID,
        type: U.CommandType.COMMAND,
        handler: function(){
          var snap;
          try{ snap = doc.save(); }catch(e){ return false; }
          var text = codeBlockTextOf(snap, codeRangeStrict(snap));
          if(!text) return false;
          copyToClipboard(text, "代码已复制");
          return true;
        }
      });
    }
    try{
      var UI = window.UniverUi;
      /* 运行时 ContextMenuPosition 枚举未暴露 PARAGRAPH，节点键是字面量 contextMenu.paragraph */
      var posParagraph = UI.ContextMenuPosition.PARAGRAPH || "contextMenu.paragraph";
      var posMain = UI.ContextMenuPosition.MAIN_AREA || "contextMenu.mainArea";
      var groupLayout = UI.ContextMenuGroup.LAYOUT || "contextMenu.layout";
      /* 插入代码块直接落纯文本块，语言进块后在头部条/语言菜单里换（与飞书一致） */
      var insertCfg = {
        order: 2,
        menuItemFactory: function(){
          return { id: CODE_BLOCK_MENU_ID, commandId: CODE_BLOCK_MENU_ID, type: UI.MenuItemType.BUTTON, title: "插入代码块" };
        }
      };
      var langCfg = {
        order: 3,
        menuItemFactory: function(){
          return {
            id: CODE_LANG_MENU_ID,
            commandId: CODE_LANG_MENU_ID,
            type: UI.MenuItemType.BUTTON,
            title: "代码块语言",
            hidden$: hiddenUnlessInCode()
          };
        }
      };
      var copyCfg = {
        order: 4,
        menuItemFactory: function(){
          return {
            id: CODE_COPY_MENU_ID,
            commandId: CODE_COPY_MENU_ID,
            type: UI.MenuItemType.BUTTON,
            title: "复制代码块",
            hidden$: hiddenUnlessInCode()
          };
        }
      };
      var layout = {};
      layout[CODE_BLOCK_MENU_ID] = insertCfg;
      layout[CODE_LANG_MENU_ID] = langCfg;
      layout[CODE_COPY_MENU_ID] = copyCfg;
      var patch = {};
      patch[posParagraph] = {};
      patch[posParagraph][groupLayout] = layout;
      patch[posMain] = {};
      patch[posMain][groupLayout] = layout;
      menus.mergeMenu(patch);
      /* 供应商图标表没有 CodeBlockIcon（仅作为块类型字符串用），菜单行会是空图标；
         这里补一个描边图标，块级代码块的图标也沿用同一个 */
      try{
        var iconMgr = inj.get(UI.IconManager);
        if(iconMgr && typeof iconMgr.register === "function" && !iconMgr.has("CodeBlockIcon") && window.React){
          var React = window.React;
          iconMgr.register("CodeBlockIcon", React.forwardRef(function(props, ref){
            var svgProps = Object.assign({}, props, {
              ref: ref,
              xmlns: "http://www.w3.org/2000/svg",
              viewBox: "0 0 16 16",
              width: "1em",
              height: "1em",
              fill: "none",
              stroke: "currentColor",
              strokeWidth: 1.3,
              strokeLinecap: "round",
              strokeLinejoin: "round"
            });
            return React.createElement("svg", svgProps,
              React.createElement("path", { d: "M5.6 5 2.8 8l2.8 3" }),
              React.createElement("path", { d: "M10.4 5l2.8 3-2.8 3" }),
              React.createElement("path", { d: "M9 3 7 13" }));
          }));
        }
      }catch(e){ /* 图标注册失败不影响菜单 */ }
      /* 「+」与斜杠的插入面板（doc.menu.paragraph-t.insert，飞书/企微同为块级插入区），
         以及非空段落的「在下方插入」子菜单；排在表格/图片/图形之前（对齐两家习惯） */
      var plusItem = {
        order: -1,
        menuItemFactory: function(){
          return {
            id: CODE_BLOCK_BELOW_ID,
            commandId: CODE_BLOCK_BELOW_ID,
            type: UI.MenuItemType.BUTTON,
            icon: "CodeBlockIcon",
            title: "插入代码块"
          };
        }
      };
      var plusInsert = {};
      plusInsert[CODE_BLOCK_BELOW_ID] = plusItem;
      var plusPatch = {};
      plusPatch["doc.menu.paragraph-t.insert"] = { insert: plusInsert };
      plusPatch["doc.menu.paragraph-t.insert-below"] = { insert: plusInsert };
      menus.mergeMenu(plusPatch);
    }catch(ex){ /* 菜单结构差异时至少保留斜杠入口 */ }
    codeBlockMenuDone = true;
  }
  /* Univer 在选区落在代码块内时会先吞掉自带的右键菜单（docs-ui 的 pointerdown 提前 return），
     而「改语言 / 复制」只在这个状态下才有意义：这里补弹一次，复用同一套菜单项。 */
  function bindCodeContextMenu(){
    if(opts.readOnly || codeCtxCleanup || disposed) return;
    var UI = window.UniverUi;
    if(!UI || !UI.IContextMenuService || !UI.ContextMenuPosition) return;
    var onCtx = function(ev){
      if(ev.button !== 2) return;
      var inCode = false;
      try{ inCode = !!codeRangeStrict(doc.save()); }catch(e){ inCode = false; }
      if(!inCode) return;
      ev.preventDefault();
      ev.stopPropagation();
      try{
        var inj = injector();
        var cm = inj && inj.get(UI.IContextMenuService);
        if(cm && typeof cm.triggerContextMenu === "function"){
          cm.triggerContextMenu(
            { clientX: ev.clientX, clientY: ev.clientY, stopPropagation: function(){} },
            UI.ContextMenuPosition.MAIN_AREA || "contextMenu.mainArea",
            { unitId: unitId }
          );
        }
      }catch(e){ /* 菜单服务缺失时不影响编辑 */ }
    };
    host.addEventListener("contextmenu", onCtx);
    codeCtxCleanup = function(){
      try{ host.removeEventListener("contextmenu", onCtx); }catch(e){ /* 忽略 */ }
    };
  }
  /* 超链接点击：站内深链交给业务层跳转，外链新窗口打开。
     DocEventManagerService 依赖渲染单元上下文，画布挂载前取不到：
     先试一次，渲染完成后按帧重试，拿到服务再订阅 */
  function bindLinkClicks(){
    if(linkSub || disposed) return;
    var EvSvc = window.UniverDocsUi && window.UniverDocsUi.DocEventManagerService;
    var evInjector = injector();
    if(!EvSvc || !evInjector) return;
    var ev = null;
    try{ ev = evInjector.get(EvSvc); }catch(e){ ev = null; }
    if(!ev && window.UniverEngineRender && window.UniverEngineRender.IRenderManagerService){
      try{
        var evRm = evInjector.get(window.UniverEngineRender.IRenderManagerService);
        var evUnit = evRm && typeof evRm.getRenderUnitById === "function" ? evRm.getRenderUnitById(unitId) : null;
        ev = evUnit && typeof evUnit.with === "function" ? evUnit.with(EvSvc) : null;
      }catch(e){ ev = null; }
    }
    if(!ev || !ev.clickCustomRanges$ || typeof ev.clickCustomRanges$.subscribe !== "function") return;
    linkSub = ev.clickCustomRanges$.subscribe(function(evt){
      var range = evt && evt.range;
      var url = range && range.properties ? range.properties.url : "";
      if(!url) return;
      if(/^hgdoc:\/\//i.test(url)){
        var docRefId = url.replace(/^hgdoc:\/\//i, "");
        if(docRefId && typeof opts.onOpenDocRef === "function") opts.onOpenDocRef(docRefId);
        return;
      }
      if(/#\/requirements\?/.test(url)){
        var m = /[#?&]doc=([A-Za-z0-9_-]{1,64})/.exec(url);
        if(m && typeof opts.onOpenDocRef === "function"){ opts.onOpenDocRef(m[1]); return; }
      }
      if(/^(?:https?:\/\/|mailto:)/i.test(url)) window.open(url, "_blank", "noopener");
    });
  }
  bindLinkClicks();
  [60, 400, 1500].forEach(function(ms){ setTimeout(bindLinkClicks, ms); });

  if(!opts.readOnly && typeof opts.onDirty === "function"){
    /* 实例本身没有 onCommandExecuted，命令（含 rich-text-editing 变更）在 ICommandService 上；
       旧写法 typeof univer.onCommandExecuted 恒为 undefined，正文改动不会置脏 */
    var cmdInjector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
    var cmdService = cmdInjector && U.ICommandService ? cmdInjector.get(U.ICommandService) : null;
    if(cmdService && typeof cmdService.onCommandExecuted === "function"){
      dirtySub = cmdService.onCommandExecuted(function(command){
        var id = command && command.id ? String(command.id) : "";
        /* 评论高亮是视图装饰，不是用户编辑 */
        if(decoratingComments || Date.now() < decorationMuteUntil) return;
        /* 选区/光标/滚动/页眉页脚页码刷新等非正文修改命令不算脏；
           refresh-header-footer-fields 会在打开文档后自动触发，不能当成用户编辑；
           set-permission 来自保存后重新应用可写状态，同样不是正文修改 */
        if(/selection|Selection|select-all|select-word|move-selection|cursor|Cursor|focus|Focus|scroll|Scroll|refresh|Refresh|header-footer|HeaderFooter|set-zoom-ratio|set-permission/.test(id)){
          /* 缩放/重排会改变代码块几何，头部条需要重新对位 */
          if(/set-zoom-ratio|refresh|Refresh|header-footer|HeaderFooter/.test(id)) scheduleCodeBarSync();
          return;
        }
        opts.onDirty();
        scheduleCodeBarSync();
      });
    }
  }

  /* 把文档视口滚到指定偏移所在段落。paragraphBounds 是旧版骨架按段首索引缓存的
     场景坐标，滚动位直接吃它的 rect.top（与 Univer 自身目录跳转同一套算法）。
     段落几何要等首帧排版后才建好，取不到时返回 false，调用方可稍后重试。 */
  function revealParagraph(index){
    try{
      var inj = injector();
      var UI = window.UniverDocsUi;
      if(!inj || !UI || !UI.DocsRenderService) return false;
      var rds = inj.get(UI.DocsRenderService);
      var rm = rds && rds._renderManagerService;
      var ru = rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
      if(!ru) return false;
      /* 段落几何挂在选区渲染服务上（与表格命中同一份）：直接按索引取，表格内段落也能拿到 */
      var geom = tableGeomService(ru);
      var best = null;
      if(geom && typeof geom.findParagraphBoundByIndex === "function"){
        best = geom.findParagraphBoundByIndex(index) || null;
      }
      if(!best && geom && geom.paragraphBounds && typeof geom.paragraphBounds.get === "function"){
        var bounds = geom.paragraphBounds;
        best = bounds.get(index) || null;
        var bestKey = index;
        if(!best){
          bounds.forEach(function(v, k){
            if(typeof k === "number" && k <= index && (!best || k > bestKey)){ best = v; bestKey = k; }
          });
        }
      }
      if(!best) return false;
      var rect = best.rect || (best.rects && best.rects[0]) || null;
      if(!rect || typeof rect.top !== "number") return false;
      var ctx = (geom && geom._context) || ru._renderContext || ru._context;
      var scene = ctx && ctx.scene;
      var vp = scene && typeof scene.getViewport === "function" ? scene.getViewport("viewMain") : null;
      if(!vp || typeof vp.scrollToViewportPos !== "function") return false;
      var want = Math.max(0, rect.top - 12);
      vp.scrollToViewportPos({ viewportScrollY: want });
      /* 首帧视口还没建好时调用会被静默忽略：回读确认真的滚到位，没动就让调用方稍后重试 */
      var now = typeof vp.viewportScrollY === "number" ? vp.viewportScrollY : -1;
      return now >= 0 && Math.abs(now - want) < 2;
    }catch(e){
      return false;
    }
  }

  /* 纸面顶部有一段不属于正文的页边留白（页与页之间的 gap、首段的段前距），
     Univer 大纲入口就浮在那条带里。阅读→编辑切换时把视口滚到已排版的第一个段落，
     正文直接贴到页头下方；用户往上滚仍能看到纸面顶部。首帧几何未就绪时返回 false，调用方重试 */
  function revealFirstParagraph(){
    try{
      var inj = injector();
      var UI = window.UniverDocsUi;
      if(!inj || !UI || !UI.DocsRenderService) return false;
      var rds = inj.get(UI.DocsRenderService);
      var rm = rds && rds._renderManagerService;
      var ru = rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
      if(!ru) return false;
      var geom = tableGeomService(ru);
      if(!geom) return false;
      if(typeof geom._buildParagraphBounds === "function") geom._buildParagraphBounds();
      var bounds = geom._paragraphBounds || geom.paragraphBounds;
      if(!bounds || typeof bounds.forEach !== "function") return false;
      var best = null, bestKey = null;
      bounds.forEach(function(v, k){
        if(typeof k !== "number") return;
        if(bestKey === null || k < bestKey){ bestKey = k; best = v; }
      });
      if(!best) return false;
      var rect = best.rect || (best.rects && best.rects[0]) || null;
      if(!rect || typeof rect.top !== "number") return false;
      var ctx = (geom && geom._context) || ru._renderContext || ru._context;
      var scene = ctx && ctx.scene;
      var vp = scene && typeof scene.getViewport === "function" ? scene.getViewport("viewMain") : null;
      if(!vp || typeof vp.scrollToViewportPos !== "function") return false;
      var want = Math.max(0, rect.top - 12);
      vp.scrollToViewportPos({ viewportScrollY: want });
      var now = typeof vp.viewportScrollY === "number" ? vp.viewportScrollY : -1;
      return now >= 0 && Math.abs(now - want) < 2;
    }catch(e){
      return false;
    }
  }

  function renderUnitNow(){
    try{
      var inj = injector();
      var UI = window.UniverDocsUi;
      if(!inj || !UI || !UI.DocsRenderService) return null;
      var rds = inj.get(UI.DocsRenderService);
      var rm = rds && rds._renderManagerService;
      return rm && typeof rm.getRenderUnitById === "function" ? rm.getRenderUnitById(unitId) : null;
    }catch(e){
      return null;
    }
  }
  /* 渲染视图（带 _scheduleLayout 的那个）挂在渲染单元的依赖服务里，名字被压缩过，按能力探测 */
  function renderViewNow(ru){
    var found = null;
    try{
      var dep = ru && ru._dependencyService;
      if(dep && dep._resolved && typeof dep._resolved.forEach === "function"){
        dep._resolved.forEach(function(v){
          if(!found && v && typeof v._scheduleLayout === "function") found = v;
        });
      }
    }catch(e){ /* 版本差异 */ }
    return found;
  }
  /* 段落几何用段落末偏移做键（1.3.0 的 skeleton 行 startIndex 指向段尾），
     精确按偏移取不到，必须找「区间包含该偏移」的条目；退回 <= 最近键会拿到上一段，
     双击进编辑时画布就会整体上移一段 */
  function paragraphBoundAt(ru, index){
    var geom = tableGeomService(ru);
    if(!geom) return null;
    var best = null;
    try{
      if(typeof geom.findParagraphBoundByIndex === "function"){
        var exact = geom.findParagraphBoundByIndex(index) || null;
        var eps = exact && typeof exact.paragraphStart === "number" ? exact.paragraphStart : -1;
        var epe = exact && typeof exact.paragraphEnd === "number" ? exact.paragraphEnd : Infinity;
        if(exact && eps <= index && index <= epe) best = exact;
      }
      if(!best){
        if(typeof geom._buildParagraphBounds === "function") geom._buildParagraphBounds();
        var bounds = geom._paragraphBounds || geom.paragraphBounds;
        if(bounds && typeof bounds.forEach === "function"){
          var prevKey = null, nextKey = null, prev = null, next = null;
          bounds.forEach(function(v, k){
            if(typeof k !== "number") return;
            var ps = typeof v.paragraphStart === "number" ? v.paragraphStart : k;
            var pe = typeof v.paragraphEnd === "number" ? v.paragraphEnd : k;
            if(ps <= index && index <= pe){ best = v; return; }
            if(k <= index && (prevKey === null || k > prevKey)){ prevKey = k; prev = v; }
            if(k >= index && (nextKey === null || k < nextKey)){ nextKey = k; next = v; }
          });
          if(!best) best = next || prev;
        }
      }
    }catch(e){ return null; }
    if(!best) return null;
    var rect = best.rect || (best.rects && best.rects[0]) || null;
    return rect && typeof rect.top === "number" ? { rect: rect, geom: geom } : null;
  }
  /* 让偏移所在段落的段首停在屏幕 Y：scene→client 的换算与表格命中同一套（含缩放与像素比）。
     阅读态双击进编辑时用它把刚才那一段留在原位置，而不是一律滚到画布顶部 */
  function scrollParagraphToScreenY(ru, index, screenY, canvasTop){
    var hit = paragraphBoundAt(ru, index);
    if(!hit || typeof screenY !== "number") return false;
    var scene = null, canvas = null;
    try{
      scene = (hit.geom && hit.geom._context && hit.geom._context.scene) || (ru && (ru._renderContext || ru._context) && (ru._renderContext || ru._context).scene);
      canvas = host.querySelector("canvas");
    }catch(e){ return false; }
    var vp = scene && typeof scene.getViewport === "function" ? scene.getViewport("viewMain") : null;
    if(!vp || typeof vp.scrollToViewportPos !== "function" || !canvas) return false;
    var cr = canvas.getBoundingClientRect();
    var styleW = parseFloat(canvas.style.width) || 0;
    var ratio = styleW && cr.width ? cr.width / styleW : 1;
    var scaleY = 1;
    try{
      var sc = scene.getAncestorScale && scene.getAncestorScale();
      if(sc && sc.scaleY) scaleY = sc.scaleY;
    }catch(e){ /* 默认 1 倍 */ }
    var unit = (scaleY || 1) * (ratio || 1);
    /* 换装前画布还挂在离屏位置：用调用方给的「换装后画布屏幕顶」换算，别拿当前 rect */
    var top = typeof canvasTop === "number" ? canvasTop : cr.top;
    var want = Math.max(0, hit.rect.top - (screenY - top) / unit);
    vp.scrollToViewportPos({ viewportScrollY: want });
    /* 首帧视口没建好时调用会被静默忽略：回读确认有实际滚动，没动就让调用方重试 */
    var now = typeof vp.viewportScrollY === "number" ? vp.viewportScrollY : -1;
    return now >= 0 && (Math.abs(now - want) < 2 || now > 0);
  }
  function nextFrame(){
    return new Promise(function(resolve){
      if(typeof requestAnimationFrame !== "function"){ setTimeout(resolve, 16); return; }
      requestAnimationFrame(function(){ resolve(); });
    });
  }
  function viewportMain(ru){
    var geom = tableGeomService(ru || renderUnitNow());
    var scene = geom && geom._context && geom._context.scene;
    return scene && typeof scene.getViewport === "function" ? scene.getViewport("viewMain") : null;
  }
  /* MODERN 版式的左右留白只认布局参数（documentStyle 里的左右页边距无效）：桌面包默认 66.67，
     阅读态正文左右各 24。就地编辑把留白注入每次排版，纸面宽度与缩放不变，文字列与阅读态同起点同宽 */
  function applyBodyInset(inset){
    var view = renderViewNow(renderUnitNow());
    if(!view) return false;
    if(view.__hgBodyInset !== inset){
      view.__hgBodyInset = inset;
      if(!view.__hgInsetLayout) view.__hgInsetLayout = view._scheduleLayout;
      var orig = view.__hgInsetLayout;
      view._scheduleLayout = function(unit, skeleton, options, foreground, deferred){
        /* 移动端插件自己也会写这两个字段：已有值时跟随它的读数 */
        var next = Object.assign({}, options || {});
        if(next.modernHorizontalMargin == null) next.modernHorizontalMargin = view.__hgBodyInset;
        return orig.call(this, unit, skeleton, next, foreground, deferred);
      };
    }
    return true;
  }
  function bodyInsetApplied(inset){
    var ru = renderUnitNow();
    var geom = ru && tableGeomService(ru);
    if(!geom) return false;
    try{
      if(typeof geom._buildParagraphBounds === "function") geom._buildParagraphBounds();
      var bounds = geom._paragraphBounds || geom.paragraphBounds;
      if(!bounds || typeof bounds.forEach !== "function") return false;
      var ok = false;
      bounds.forEach(function(v){
        if(ok) return;
        var r = v && (v.rect || (v.rects && v.rects[0]));
        if(r && Math.abs(r.left - inset) < 1.5) ok = true;
      });
      return ok;
    }catch(e){ return false; }
  }
  function relayoutBodyInset(){
    var view = renderViewNow(renderUnitNow());
    if(!view) return false;
    try{
      var skelSvc = view._docSkeletonManagerService;
      var skel = skelSvc && typeof skelSvc.getSkeleton === "function" ? skelSvc.getSkeleton() : null;
      if(skel){
        view._scheduleLayout(unitId, skel, { reason: "initial" });
        return true;
      }
    }catch(e){ /* 版本差异 */ }
    try{
      if(typeof view._latestLayoutRestart === "function"){ view._latestLayoutRestart(); return true; }
    }catch(e){ /* 忽略 */ }
    return false;
  }
  /* 排版是异步的：等段落几何真的带上新留白再交还视图，调用方换装时文字列已经稳定 */
  function waitBodyInset(inset){
    return new Promise(function(resolve){
      var started = Date.now();
      function tick(){
        if(bodyInsetApplied(inset)){ resolve(true); return; }
        if(Date.now() - started > 2000){ resolve(false); return; }
        setTimeout(tick, 50);
      }
      (function boot(){
        if(applyBodyInset(inset)){
          relayoutBodyInset();
          setTimeout(tick, 30);
          return;
        }
        if(Date.now() - started > 2000){ resolve(false); return; }
        setTimeout(boot, 30);
      })();
    });
  }

  var disposed = false;
  registerCodeBlockMenu();
  registerCodeBoundaryGuard();
  bindCodeContextMenu();
  bindCodeBar();
  setTimeout(function(){
    if(disposed) return;
    registerCodeBlockMenu();
    registerCodeBoundaryGuard();
  }, 300);
  finishLoad(true);
  /* 就地编辑传了 bodyInset：等左右留白排进正文再交还视图，换装时文字列已经按阅读态排好 */
  if(typeof opts.bodyInset === "number" && isFinite(opts.bodyInset) && opts.bodyInset >= 0){
    await waitBodyInset(opts.bodyInset);
  }
  return {
    getSnapshot: function(){ return cleanSnapshot(doc.save()); },
    getText: function(){
      var snap = doc.save();
      var stream = snap && snap.body ? snap.body.dataStream : "";
      return typeof stream === "string" ? stream : "";
    },
    save: function(){ return cleanSnapshot(doc.save()); },
    setReadOnly: function(on){
      host.classList.toggle("univer-doc-readonly", !!on);
      tableUiReadOnly = !!on;
      if(on){
        tableUiClose();
        tableQuickHide();
        if(tableUi) tableUi.bar.hidden = true;
        tableDragCancel();
        tableCancelHover();
        tableHideGuide();
        tableHideHoverGuide();
        tableClearResizeCursor();
        codeBarHideAll();
      }else{
        scheduleTableSync();
        scheduleCodeBarSync();
      }
      /* 文档级的可写权限在 permission facade 上（FDocument 本身没有 setReadOnly） */
      var perm = typeof doc.getPermission === "function" ? doc.getPermission() : null;
      if(!perm) return false;
      var p = on ? perm.setReadOnly() : perm.setEditable(true);
      return p && typeof p.catch === "function" ? p.catch(function(){ return false; }) : p;
    },
    scrollToIndex: function(index){
      /* setSelection(start, end)：只传一个参数时 endOffset 为 undefined，折叠选区不成立 */
      try{ doc.setSelection(index, index); }catch(e){ /* 版本差异时忽略跳转 */ }
      /* 选区只移动光标，画布不会跟着滚动：双击/查找定位会停在原处（表现为回到正文最上面） */
      return revealParagraph(index);
    },
    /* 与 scrollToIndex 相同，但让段落停在屏幕 Y：阅读态双击进编辑时保持原阅读位置 */
    scrollToIndexAt: function(index, screenY){
      try{ doc.setSelection(index, index); }catch(e){ /* 版本差异时忽略跳转 */ }
      if(typeof screenY !== "number") return revealParagraph(index);
      return scrollParagraphToScreenY(renderUnitNow(), index, screenY);
    },
    /* 换装前落点：借编辑器自己的「滚到选区」把目标段落带进已排版区域（走骨架与分页，
       不会像直接跳视口那样留下未排版的空档），再按段落实几何微调到原屏幕 Y。
       这里不设置选区，避免编辑器为让光标可见反复抢视口 */
    landAt: function(index, screenY, canvasTop, opts){
      var ctrl = null;
      try{
        var dep = renderUnitNow() && renderUnitNow()._dependencyService;
        if(dep && dep._resolved && typeof dep._resolved.forEach === "function"){
          dep._resolved.forEach(function(v){
            if(!ctrl && v && typeof v.scrollToRange === "function" && typeof v._cancelPendingSelectionScroll === "function") ctrl = v;
          });
        }
      }catch(e){ ctrl = null; }
      if(ctrl){
        try{
          ctrl._cancelPendingSelectionScroll();
          ctrl.scrollToRange({ startOffset: index, endOffset: index });
        }catch(e){ /* 版本差异时退化为直接滚视口 */ }
      }
      /* quick：画布已排版稳定（阅读页预热实例），滚到位就直接交还，不为一帧落点再等 300ms */
      var quick = !!(opts && opts.quick);
      var round = 0, ok = false;
      var step = function(){
        round++;
        ok = scrollParagraphToScreenY(renderUnitNow(), index, screenY, canvasTop);
        if(ok && quick) return Promise.resolve(true);
        if(round >= 4) return Promise.resolve(ok);
        return new Promise(function(resolve){ setTimeout(resolve, 100); }).then(step);
      };
      return nextFrame().then(function(){ return nextFrame().then(step); });
    },
    /* 滚到正文首段：跳过纸面顶部的空白页边，正文直接贴在页头下方（不改光标） */
    scrollToStart: function(){
      return revealFirstParagraph();
    },
    /* 查找替换：1.3.0 文档没有内置查找，按段落 findAllText 取绝对偏移，setSelection 滚动定位 */
    findHits: function(query){
      var hits = [];
      var q = String(query || "");
      if(!q) return hits;
      try{
        doc.getParagraphs().forEach(function(p){
          (p.findAllText(q, { matchCase: false }) || []).forEach(function(range){
            var rg = range.getRange();
            hits.push({ start: rg.startOffset, end: rg.endOffset, range: range });
          });
        });
      }catch(ex){ /* 版本差异时按无结果处理 */ }
      return hits;
    },
    selectHit: function(hit){
      try{ doc.setSelection(hit.start, hit.end); }catch(ex){ /* 忽略定位失败 */ }
    },
    /* 按一段引用文字定位并选中：只读画布/编辑器都能用。
       先按段内精确匹配；跨段（引用含换行）时把正文和引用都压掉空白再找；
       approxStart 是阅读态记录的字符偏移，多处命中时用来挑最近的一处。
       返回 { start, end }，调用方可直接渲染选区浮条，不必回读选区服务。 */
    locateText: function(text, approxStart){
      var q = String(text || "").replace(/\s+/g, " ").trim();
      if(!q) return false;
      var start = -1, end = -1;
      var hits = [];
      try{ hits = this.findHits(q); }catch(ex){ hits = []; }
      if(hits.length){
        var best = hits[0];
        if(typeof approxStart === "number" && !isNaN(approxStart)){
          var gap = Math.abs(best.start - approxStart);
          for(var i = 1; i < hits.length; i++){
            var g = Math.abs(hits[i].start - approxStart);
            if(g < gap){ gap = g; best = hits[i]; }
          }
        }
        start = best.start; end = best.end;
      }else{
        var full = "";
        try{ full = this.getText(); }catch(ex){ full = ""; }
        var sq = "", map = [];
        for(var k = 0; k < full.length; k++){
          var ch = full.charAt(k);
          if(/\s/.test(ch)) continue;
          sq += ch; map.push(k);
        }
        var nq = q.replace(/\s+/g, "");
        var idx = nq ? sq.indexOf(nq) : -1;
        if(idx >= 0){
          start = map[idx];
          end = map[idx + nq.length - 1] + 1;
        }
      }
      if(start < 0 || end <= start) return false;
      try{ doc.setSelection(start, end); }catch(ex){ return false; }
      try{
        var canvas = host.querySelector("canvas");
        if(canvas && typeof canvas.focus === "function") canvas.focus();
      }catch(ex){ /* 版本差异时忽略聚焦 */ }
      return { start: start, end: end };
    },
    replaceHit: function(hit, text){
      try{ hit.range.setText(String(text == null ? "" : text)); }catch(ex){ /* 忽略 */ }
    },
    /* 从后往前替换：前面命中的偏移不受后段长度变化影响 */
    replaceAllHits: function(hits, text){
      var n = 0;
      for(var i = hits.length - 1; i >= 0; i--){
        try{ hits[i].range.setText(String(text == null ? "" : text)); n++; }catch(ex){ /* 单条失败跳过 */ }
      }
      return n;
    },
    /* 当前选区（绝对偏移 + 纯文字）：自定义选区浮条 / 右键菜单 / 评论引用都用它 */
    getSelection: function(){
      try{
        var svc = getSelectionService(univer);
        if(!svc) return null;
        /* 全选/跨块选择是多个 TEXT 选区，active 只覆盖其中一块，必须取整个列表 */
        var ranges = [];
        if(typeof svc.getTextRanges === "function"){
          var all = svc.getTextRanges({ unitId: unitId, subUnitId: unitId });
          if(all && all.length) ranges = all.slice();
        }
        try{
          var active = typeof svc.getActiveTextRange === "function" ? svc.getActiveTextRange() : null;
          if(active && !ranges.some(function(r){
            return r.startOffset === active.startOffset && r.endOffset === active.endOffset;
          })) ranges.push(active);
        }catch(e){ /* 无激活选区 */ }
        var start = -1, end = -1;
        for(var i = 0; i < ranges.length; i++){
          var r = ranges[i];
          if(!r || typeof r.startOffset !== "number" || typeof r.endOffset !== "number") continue;
          if(r.endOffset <= r.startOffset) continue;
          if(start < 0 || r.startOffset < start) start = r.startOffset;
          if(r.endOffset > end) end = r.endOffset;
        }
        if(start < 0) return null;
        var text = rangeText(doc.save(), start, end);
        if(!text) return null;
        return { text: text, start: start, end: end };
      }catch(ex){
        return null;
      }
    },
    /* 光标位置 + 所在段落：浮条定位与「/」素材判断都依赖它 */
    getCaret: function(){
      try{
        var svc = getSelectionService(univer);
        var active = svc && typeof svc.getActiveTextRange === "function" ? svc.getActiveTextRange() : null;
        if(!active || typeof active.startOffset !== "number") return null;
        var snap = doc.save();
        return {
          start: active.startOffset,
          end: active.endOffset,
          collapsed: active.startOffset === active.endOffset,
          paragraph: paragraphAtOffset(snap, active.startOffset)
        };
      }catch(ex){
        return null;
      }
    },
    /* 光标在视口里的位置：Univer 把隐藏输入框定位在活动端，
       读 selection container 就能把自定义浮条挂到文字旁边，不用猜鼠标坐标 */
    getCaretRect: function(){
      try{
        var el = document.getElementById("univer-doc-selection-container-" + unitId);
        if(!el) return null;
        var r = el.getBoundingClientRect();
        if(!r || (!r.left && !r.top)) return null;
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }catch(ex){
        return null;
      }
    },
    /* 选区起点处的行内/段落样式：浮条显示激活态、清除格式只关掉已开的项 */
    getInlineFormat: function(sel){
      try{
        var at = sel && typeof sel.start === "number" ? sel.start : 0;
        var snap = doc.save();
        var runs = (snap.body && snap.body.textRuns) || [];
        var ts = null;
        for(var i = 0; i < runs.length; i++){
          var r = runs[i];
          if(r && at >= r.st && at < r.ed){ ts = r.ts || {}; break; }
        }
        ts = ts || {};
        var para = paragraphAtOffset(snap, at);
        return {
          bold: ts.bl === 1,
          italic: ts.it === 1,
          underline: !!(ts.ul && ts.ul.s === 1),
          strike: !!(ts.st && ts.st.s === 1),
          color: ts.cl && ts.cl.rgb ? String(ts.cl.rgb) : "",
          background: ts.bg && ts.bg.rgb ? String(ts.bg.rgb) : "",
          mono: ts.ff === MONO_FONT,
          fontFamily: ts.ff || "",
          fontSize: typeof ts.fs === "number" ? ts.fs : null,
          namedStyle: para && typeof para.namedStyle === "number" ? para.namedStyle : 1
        };
      }catch(ex){
        return null;
      }
    },
    setTextColor: function(value){
      return value
        ? execAsync("doc.command.set-inline-format-text-color", { value: value })
        : execAsync("doc.command.reset-inline-format-text-color");
    },
    setTextBackground: function(value){
      return value
        ? execAsync("doc.command.set-inline-format-text-background-color", { value: value })
        : execAsync("doc.command.reset-inline-format-text-background-color");
    },
    /* 字体族：value 传 CSS font-family 串；空值回落到文档默认字体栈 */
    setFontFamily: function(value){
      return execAsync("doc.command.set-inline-format-font-family", { value: value || DOC_FONT_STACK });
    },
    /* 字号：Univer 命令与快照都用 pt；非正数直接拒绝，避免写坏样式 */
    setFontSize: function(value){
      var n = Number(value);
      if(!(n > 0)) return Promise.resolve(false);
      return execAsync("doc.command.set-inline-format-fontsize", { value: n });
    },
    /* 悬浮菜单展示「默认」档位用：与主题常量同源，不在页面里另写魔数 */
    getTextDefaults: function(){
      return { fontFamily: DOC_FONT_STACK, fontSize: DOC_BODY_PT };
    },
    /* value 用 Univer 的 namedStyleType：1 正文 / 4-6 标题 1-3 */
    setParagraphStyle: function(value){
      var map = {
        1: "doc.command.normal-text-heading",
        4: "doc.command.h1-heading",
        5: "doc.command.h2-heading",
        6: "doc.command.h3-heading"
      };
      return map[value] ? execAsync(map[value]) : Promise.resolve(false);
    },
    /* 清除格式：Univer 没有聚合命令，按样式逐项处理。
       加粗/斜体/下划线/删除线是 toggle 命令，混排选区盲切会把样式反过来打开，
       所以只在选中范围内「每一段都带该样式」时才关闭；颜色/背景/等宽是显式设置，有就重置。 */
    clearInlineFormatAt: function(sel){
      var snap = doc.save();
      var start = sel && typeof sel.start === "number" ? sel.start : 0;
      var end = sel && typeof sel.end === "number" && sel.end > start ? sel.end : start;
      var runs = (snap.body && snap.body.textRuns) || [];
      var covering = function(pred){
        var any = false;
        for(var i = 0; i < runs.length; i++){
          var r = runs[i];
          if(!r || r.ed <= start || r.st >= end) continue;
          any = true;
          if(!pred(r.ts || {})) return false;
        }
        return any;
      };
      var anyRun = function(pred){
        for(var i = 0; i < runs.length; i++){
          var r = runs[i];
          if(!r || r.ed <= start || r.st >= end) continue;
          if(pred(r.ts || {})) return true;
        }
        return false;
      };
      var steps = [];
      if(covering(function(ts){ return ts.bl === 1; })) steps.push(["doc.command.set-inline-format-bold"]);
      if(covering(function(ts){ return ts.it === 1; })) steps.push(["doc.command.set-inline-format-italic"]);
      if(covering(function(ts){ return !!(ts.ul && ts.ul.s === 1); })) steps.push(["doc.command.set-inline-format-underline"]);
      if(covering(function(ts){ return !!(ts.st && ts.st.s === 1); })) steps.push(["doc.command.set-inline-format-strikethrough"]);
      if(anyRun(function(ts){ return !!(ts.cl && ts.cl.rgb); })) steps.push(["doc.command.reset-inline-format-text-color"]);
      if(anyRun(function(ts){ return !!(ts.bg && ts.bg.rgb); })) steps.push(["doc.command.reset-inline-format-text-background-color"]);
      if(anyRun(function(ts){ return ts.ff === MONO_FONT; })) steps.push(["doc.command.set-inline-format-font-family", { value: DOC_FONT_STACK }]);
      return steps.reduce(function(p, step){
        return p.then(function(){ return execAsync(step[0], step[1]); });
      }, Promise.resolve(true));
    },
    /* 选区上下文：给 AI 建议卡补前文 / 后文 / 所在小节，只读快照，不改正文 */
    getSelectionContext: function(sel){
      if(!sel || typeof sel.start !== "number" || typeof sel.end !== "number") return null;
      var snap;
      try{ snap = doc.save(); }catch(ex){ return null; }
      var stream = snap && snap.body && typeof snap.body.dataStream === "string" ? snap.body.dataStream : "";
      return {
        text: sel.text,
        start: sel.start,
        end: sel.end,
        before: plainText(stream.slice(Math.max(0, sel.start - 400), sel.start)),
        after: plainText(stream.slice(sel.end, sel.end + 400)),
        section: sectionAtOffset(snap, sel.start)
      };
    },
    /* 光标所在段落之前的非空段落：斜杠 AI 写作的素材来源 */
    getParagraphBefore: function(offset){
      try{ return paragraphBeforeOffset(doc.save(), offset); }catch(ex){ return null; }
    },
    /* 用建议替换 [start,end)：先核对这段仍是发起请求时的原文，避免卡片开着时内容被改 */
    replaceRange: function(start, end, expected, text){
      try{
        if(expected != null && rangeText(doc.save(), start, end) !== String(expected).trim()) return false;
        if(end > start){
          var removed = doc.deleteRange({ startOffset: start, endOffset: end, segmentId: "" });
          if(removed === false) return false;
        }
        var out = String(text == null ? "" : text).replace(/\r\n?/g, "\n").replace(/\n/g, "\r");
        if(out) doc.insertText(start, out, "");
        return true;
      }catch(ex){
        return false;
      }
    },
    /* 在光标/偏移处插入建议文本；block=true 时另起一段（验收清单用） */
    insertTextAfter: function(offset, text, block){
      try{
        var out = String(text == null ? "" : text).replace(/\r\n?/g, "\n").replace(/\n/g, "\r");
        if(!out) return false;
        doc.insertText(offset, (block ? "\r" : "") + out, "");
        return true;
      }catch(ex){
        return false;
      }
    },
    /* 在指定偏移插入 HTML（站内引用/引用块/代码块等），走 Univer 自带粘贴管线保留结构 */
    insertHtmlAt: function(offset, html, text){
      return pastePayload(offset, { html: html || "", text: text || "" });
    },
    /* 插入代码块：统一走 <pre> 粘贴 + 等宽浅灰底，斜杠菜单与右键共用；lang 写入 blockRanges 供阅读/分享回显 */
    insertCodeBlock: function(offset, lang){
      return pasteCodeBlock(typeof offset === "number" ? offset : undefined, lang);
    },
    /* 改当前光标所在代码块的语言（测试/外部入口用，右键菜单走同名命令） */
    setCodeBlockLang: function(lang){
      return setCodeLangById(null, lang);
    },
    /* 替换当前选区为 HTML：选区浮条「插入链接」使用 */
    replaceSelectionHtml: function(html, text){
      return pastePayload(undefined, { html: html || "", text: text || "" });
    },
    /* 在指定偏移插入本地文件：图片走 onPasteImage 上传后落 drawing */
    insertFilesAt: function(offset, files){
      return pastePayload(offset, { files: files || [] });
    },
    /* 行内代码：Univer 没有原生命令，用等宽字体 + 浅底模拟；再次点击恢复正文样式 */
    toggleInlineCode: function(sel){
      if(!sel || typeof sel.start !== "number" || typeof sel.end !== "number" || sel.end <= sel.start){
        return Promise.resolve(false);
      }
      var active = false;
      try{
        var snap = doc.save();
        var runs = (snap.body && snap.body.textRuns) || [];
        for(var i = 0; i < runs.length; i++){
          var r = runs[i];
          if(sel.start >= r.st && sel.start < r.ed){
            active = !!(r.ts && r.ts.ff === MONO_FONT);
            break;
          }
        }
      }catch(ex){ /* 读不到按未套用处理 */ }
      var first = execAsync("doc.command.set-inline-format-font-family",
        { value: active ? DOC_FONT_STACK : MONO_FONT });
      return first.then(function(){
        return active
          ? execAsync("doc.command.reset-inline-format-text-background-color")
          : execAsync("doc.command.set-inline-format-text-background-color", { value: "#F2F3F5" });
      });
    },
    /* 评论锚点：未解决评论渲染为 Univer COMMENT 装饰，编辑态可见可点 */
    setCommentDecorations: function(list){
      var ui = window.UniverDocsUi;
      if(!ui || typeof ui.addCustomDecorationFactory !== "function") return false;
      var inj = injector();
      var cmds = inj && U.ICommandService ? inj.get(U.ICommandService) : null;
      if(!cmds) return false;
      var wanted = {}, nextIds = [];
      (list || []).forEach(function(item){
        if(!item || !item.id || typeof item.start !== "number" || typeof item.end !== "number") return;
        if(item.end <= item.start) return;
        wanted[item.id] = item;
        nextIds.push(item.id);
      });
      decoratingComments = true;
      try{
        decoratedCommentIds.forEach(function(id){
          if(wanted[id]) return;
          try{
            var del = ui.deleteCustomDecorationFactory(inj, { unitId: unitId, id: "hgcmt-" + id });
            if(del) cmds.syncExecuteCommand(del.id, del.params);
          }catch(e){ /* 版本差异 */ }
        });
        (list || []).forEach(function(item){
          if(!wanted[item.id]) return;
          try{
            /* 先删后加：同一评论重新同步时不叠出多段装饰 */
            var old = ui.deleteCustomDecorationFactory(inj, { unitId: unitId, id: "hgcmt-" + item.id });
            if(old) cmds.syncExecuteCommand(old.id, old.params);
            var add = ui.addCustomDecorationFactory({
              unitId: unitId,
              ranges: [{ startOffset: item.start, endOffset: item.end }],
              id: "hgcmt-" + item.id,
              type: U.CustomDecorationType.COMMENT
            });
            if(add) cmds.syncExecuteCommand(add.id, add.params);
          }catch(e){ /* 版本差异 */ }
        });
      }finally{
        decoratingComments = false;
        decorationMuteUntil = Date.now() + 80;
      }
      decoratedCommentIds = nextIds;
      return true;
    },
    /* 光标落在评论装饰里时返回评论 id（点击正文高亮打开对应评论） */
    commentAt: function(offset){
      if(typeof offset !== "number") return "";
      try{
        var snap = doc.save();
        var list = (snap.body && snap.body.customDecorations) || [];
        for(var i = 0; i < list.length; i++){
          var d = list[i];
          if(!d || d.type !== U.CustomDecorationType.COMMENT) continue;
          if(offset < d.startIndex || offset > d.endIndex) continue;
          var id = String(d.id || "");
          if(id.indexOf("hgcmt-") === 0) return id.slice(6);
        }
      }catch(ex){ /* 版本差异 */ }
      return "";
    },
    /* 供业务层按评论引用原文找锚点范围 */
    findQuoteHits: quoteHits,
    /* ---- 表格工具：选区落在表格内时才有返回，业务层据此判断能否操作 ---- */
    getTableContext: function(){
      if(opts.readOnly || tableUiReadOnly) return null;
      var ctx = tableContextNow();
      if(!ctx) return null;
      return {
        tableId: ctx.tableId, row: ctx.row, col: ctx.col,
        rect: ctx.rect, cellCount: ctx.cellCount, merged: ctx.merged,
        colWidth: ctx.colWidth, rowHeight: ctx.rowHeight,
        background: ctx.background, vAlign: ctx.vAlign,
        textAlign: ctx.textAlign, header: ctx.header
      };
    },
    mergeTableCells: function(){ return tableMerge(); },
    splitTableCell: function(){ return tableSplit(); },
    setTableTextAlign: function(align){ return tableAlign(align); },
    toggleTableHeader: function(){
      var ctx = tableContextNow();
      if(!ctx) return false;
      return tableHeader(!tableHasColumnHeader(ctx.table));
    },
    setTableColumns: function(mode){ return tableColumnEven(mode); },
    /* 打开右上角表格面板：右键菜单「表格设置」用，选区仍能保持 */
    openTableTools: function(){
      if(opts.readOnly || tableUiReadOnly) return false;
      var ui = tableUiEls();
      tableUiSync();
      if(!ui.ctx) return false;
      if(!ui.open) tableUiToggle();
      else tableUiRender();
      tableQuickHide();
      return true;
    },
    setTableColumnWidth: function(px){ return tableColWidth(px); },
    setTableRowHeight: function(px){ return tableRowHeight(px); },
    setTableCellProps: function(props){ return tableCellProps(props); },
    insertTableRow: function(where){ return tableInsert(where === "above" ? "rowAbove" : "rowBelow"); },
    insertTableColumn: function(where){ return tableInsert(where === "left" ? "colLeft" : "colRight"); },
    /* 右键菜单「插入多行…/插入多列…」：按数量连续插入 */
    insertTableRows: function(where, count){ return tableInsertMany(where === "above" ? "rowAbove" : "rowBelow", count); },
    insertTableColumns: function(where, count){ return tableInsertMany(where === "left" ? "colLeft" : "colRight", count); },
    /* 右键菜单「清空内容」：清掉选中格里的文字，留表格结构 */
    clearTableCells: function(){ return tableClearCells(); },
    /* 右键菜单「按此列升序 / 降序 / 筛选…」：与飞书表格同口径 */
    sortTableRows: function(dir){ return tableSortRows(dir); },
    filterTableRows: function(op, value){ return tableFilterRows(op, value); },
    tableToolsSync: function(){ scheduleTableSync(); },
    /* 执行 Univer 内置命令（复制/粘贴/全选/删除段落等），失败返回 false */
    execute: function(id, params){
      return runUniverCommand(univer, id, params);
    },
    /* 收掉 Univer 自带的右键菜单：它的菜单是右键 pointerdown 触发的，
       站内菜单接管后要显式关掉，避免两层菜单叠在屏幕上。
       Univer 在 pointerdown 里用 requestAnimationFrame 才把菜单置为显示，
       当场隐藏会被那一帧的显示盖回去，延后一帧再收一次 */
    hideNativeContextMenu: function(){
      try{
        var ui = window.UniverUi;
        if(!ui || !ui.IContextMenuService) return false;
        var inj = injector();
        var cm = inj ? inj.get(ui.IContextMenuService) : null;
        if(!cm || typeof cm.hideContextMenu !== "function") return false;
        var hide = function(){ try{ cm.hideContextMenu(); }catch(ex){ /* 已关闭 */ } };
        hide();
        if(typeof requestAnimationFrame === "function") requestAnimationFrame(hide);
        setTimeout(hide, 80);
        return true;
      }catch(ex){ return false; }
    },
    /* 光标在代码块里：右键由 Univer 的代码块菜单接管（改语言 / 复制代码块），站内菜单不抢 */
    inCodeBlock: function(){
      try{ return !!codeRangeStrict(doc.save()); }catch(ex){ return false; }
    },
    /* 容器宽度变化后重算 fit-to-width：Univer 自身只在窗口 resize 时刷新，
       收起目录/评论等纯布局变化不会触发，画布会停在旧宽度 */
    refit: function(){
      return runUniverCommand(univer, "doc.operation.set-zoom-ratio", { zoomRatio: 1, unitId: unitId });
    },
    dispose: function(){
      if(disposed) return;
      disposed = true;
      tableUiDisposed = true;
      tableQuickHide();
      tableDragCancel();
      tableCancelHover();
      clearTimeout(tableSyncTimer);
      if(codeBoundaryHook){
        var hookIndex = codeBoundaryHooks.indexOf(codeBoundaryHook);
        if(hookIndex >= 0) codeBoundaryHooks.splice(hookIndex, 1);
        codeBoundaryHook = null;
      }
      clearTimeout(codeBarTimer);
      if(codeBarRaf){ cancelAnimationFrame(codeBarRaf); codeBarRaf = 0; }
      if(codeBarCleanup){ try{ codeBarCleanup(); }catch(e){ /* 忽略 */ } codeBarCleanup = null; }
      document.removeEventListener("keydown", tableUiEsc);
      window.removeEventListener("resize", tableUiWindowResize);
      if(clipHook){
        if(typeof clipHook === "function"){ try{ clipHook(); }catch(e){ /* 忽略 */ } }
        else if(typeof clipHook.dispose === "function"){ try{ clipHook.dispose(); }catch(e){ /* 忽略 */ } }
      }
      if(pasteCleanup){ try{ pasteCleanup(); }catch(e){ /* 忽略 */ } }
      if(codeCtxCleanup){ try{ codeCtxCleanup(); }catch(e){ /* 忽略 */ } }
      if(codeBlockCmdDisp){
        if(typeof codeBlockCmdDisp.dispose === "function"){ try{ codeBlockCmdDisp.dispose(); }catch(e){ /* 忽略 */ } }
        codeBlockCmdDisp = null;
      }
      if(dirtySub){
        if(typeof dirtySub === "function"){ try{ dirtySub(); }catch(e){ /* 忽略 */ } }
        else if(typeof dirtySub.dispose === "function"){ try{ dirtySub.dispose(); }catch(e){ /* 忽略 */ } }
      }
      if(linkSub){
        if(typeof linkSub.unsubscribe === "function"){ try{ linkSub.unsubscribe(); }catch(e){ /* 忽略 */ } }
        else if(typeof linkSub.dispose === "function"){ try{ linkSub.dispose(); }catch(e){ /* 忽略 */ } }
      }
      try{ univer.dispose(); }catch(e){ /* 忽略 */ }
      /* 迟到的旧视图可能落在已被别的文档/阅读态复用的容器上：只清自己那层 host */
      if(host && host.parentNode === container) container.innerHTML = "";
    }
  };
}
