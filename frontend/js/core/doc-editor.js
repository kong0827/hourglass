/* core/doc-editor · Univer 文档编辑器/阅读器（vendor 懒加载，文档排版走 ESM Worker） */

import { API } from "./api.js";
import { icon } from "./icons.js";

var VENDOR_BASE = API.url("/vendor/univer/");
var WORKER_URL = API.url("/vendor/univer/docs-layout-worker.js");
var CSS_FILES = ["css/design.css", "css/ui.css", "css/docs-ui.css", "css/drawing-ui.css", "css/docs-drawing-ui.css"];
/* 依赖顺序与官方 UMD 示例一致；sheets 相关包不加载（表格预览有自己的 loader） */
var SCRIPT_FILES = [
  "rxjs.umd.min.js", "redi.js", "redi-react.js",
  "themes.js", "protocol.js", "core.js", "network.js", "rpc.js", "design.js",
  "engine-render.js", "drawing.js", "telemetry.js",
  "ui.js", "docs.js", "docs-ui.js",
  "drawing-ui.js", "docs-drawing.js", "docs-drawing-ui.js",
  "facade/core.js", "facade/docs.js", "facade/docs-ui.js",
  "locale/design.js", "locale/ui.js", "locale/docs-ui.js",
  "locale/drawing-ui.js", "locale/docs-drawing-ui.js"
];

var vendorPromise = null;
var hostSeq = 0;
var styleReady = false;

/* ---- 飞书 / 企微文档视感：正文字号与标题阶梯 ----
   默认 Arial 11pt + H1 20pt 更接近 Word 富文本，观感偏「办公文档」。
   这里统一成 15px 正文、1.7 倍行距、24 / 20 / 17 / 15 / 13px 标题阶梯。
   字号单位是 pt（1pt = 4/3px），间距单位是 px。 */
var DOC_FONT_STACK = '-apple-system, "PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif';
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
    + "  }, Ko = 1.7, Hu = {\n"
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

/** 文档编辑器 vendor 就绪（与 sheet-viewer 共用同一批 UMD 文件，已加载则直接返回） */
export function ensureVendor(){
  if(vendorPromise) return vendorPromise;
  if(window.UniverDocsFacade && window.UniverDocsUi && window.UniverCore){ vendorPromise = Promise.resolve(); return vendorPromise; }
  var chain = Promise.resolve();
  CSS_FILES.forEach(function(f){ chain = chain.then(function(){ return loadTag("link", VENDOR_BASE + f); }); });
  chain = chain.then(function(){ return loadTag("script", VENDOR_BASE + "react.min.js"); })
    .then(function(){ return loadTag("script", VENDOR_BASE + "react-dom.min.js"); })
    .then(function(){
      /* React 18 UMD 不暴露 jsx/jsxs，Univer UMD 需要，用 createElement 桥接 */
      window.React.jsx = function(type, props, key){
        return React.createElement(type, key === undefined ? props : Object.assign({}, props, { key: key }));
      };
      window.React.jsxs = window.React.jsx;
    });
  SCRIPT_FILES.forEach(function(f){ chain = chain.then(function(){ return loadTag("script", VENDOR_BASE + f); }); });
  vendorPromise = chain.catch(function(ex){ vendorPromise = null; throw ex; });
  return vendorPromise;
}

function ensureStyle(){
  if(styleReady) return;
  styleReady = true;
  var style = document.createElement("style");
  style.textContent = [
    ".univer-doc-host{position:absolute;inset:0;}",
    /* 单行工具栏：38 高、24 按钮、组内 2px、组间细分隔，紧贴页头 meta 行 */
    ".univer-doc-host [data-u-comp=\"headerbar\"]{background:transparent;border-bottom:1px solid #EDEFF3;}",
    ".univer-doc-host [data-u-comp=\"ribbon-toolbar\"]{min-height:38px;height:38px;padding:0 2px;gap:0;background:var(--surface,#fff);border-bottom:1px solid #F0F2F5;}",
    ".univer-doc-host [data-u-comp=\"ribbon-toolbar\"] > .univer-grid{gap:2px;padding:0 4px;}",
    ".univer-doc-host [data-u-comp=\"ribbon-toolbar\"] button{border-radius:6px;color:#475467;}",
    ".univer-doc-host [data-u-comp=\"ribbon-toolbar\"] button:hover{background:#F2F3F5;}",
    ".univer-doc-host [data-u-comp=\"ribbon-toolbar\"] button[disabled]{color:#C0C4CC;}",
    ".univer-doc-host [data-u-comp=\"ribbon-toolbar\"] [data-u-command=\"doc.command.paste-special\"]{gap:5px;padding:0 5px;color:#475467;font-size:12px;}",
    ".univer-doc-host [data-u-comp=\"ribbon-toolbar\"] .univer-toolbar-selector-trigger{opacity:.65;}",
    ".univer-toolbar-container,.univer-doc-host [data-u-comp=\"workbench-skeleton-toolbar\"],.univer-doc-host [data-u-comp=\"ribbon-toolbar\"]{position:sticky;top:0;z-index:5;}",
    ".univer-doc-readonly .univer-toolbar-container,.univer-doc-readonly [data-u-comp=\"workbench-skeleton-toolbar\"],.univer-doc-readonly [data-u-comp=\"ribbon-toolbar\"],.univer-doc-readonly [data-u-comp=\"headerbar\"]{display:none;}",
    /* 站内已有协作浮条（评论 / 复制链接 / 引用转发），隐藏 Univer 自带的选区格式浮条避免双浮条 */
    "[data-doc-float-toolbar]{display:none !important;}",
    ".univer-doc-host .univer-render-canvas-container{background:transparent;}",
    /* 画布底由 Univer 按页色填充，编辑态统一压白才能得到无页缝的连续纸面 */
    ".univer-doc-host canvas{outline:none;background:#fff !important;}",
    /* 表格工具条：光标进入表格时浮在当前行上方，补 simple ribbon 缺失的行列操作。
       挂在 body 上（position:fixed）：Univer 的 React 根会重渲染 host 子节点，挂在 host 里会被清掉 */
    ".udoc-table-bar{position:fixed;left:-9999px;top:-9999px;z-index:50;display:flex;align-items:center;height:32px;padding:0 4px;background:#fff;border:1px solid #E4E6EB;border-radius:8px;box-shadow:0 6px 16px rgba(31,35,41,.10),0 1px 3px rgba(31,35,41,.08);}",
    ".udoc-table-bar[hidden]{display:none;}",
    ".udoc-tb-btn{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px;border:0;border-radius:6px;background:transparent;color:#475467;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;}",
    ".udoc-tb-btn:hover{background:#F2F3F5;}",
    ".udoc-tb-btn.is-danger{color:#CF1322;}",
    ".udoc-tb-btn.is-danger:hover{background:#FFF1F0;}",
    ".udoc-tb-ic{display:inline-flex;color:#8F959E;}",
    ".udoc-tb-btn:hover .udoc-tb-ic{color:inherit;}",
    ".udoc-tb-ic svg{width:14px;height:14px;display:block;}",
    ".udoc-tb-sep{width:1px;height:16px;background:#EEF0F3;margin:0 3px;}"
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
    var raw = stream.slice(start, end).replace(/[\u0000-\u001f]/g, "");
    var lead = raw.length - raw.replace(/^\s+/, "").length;
    var text = raw.replace(/\s+$/, "").slice(lead);
    if(text) found = { start: start + lead, end: start + lead + text.length, text: text };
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
  return { startIndex: hit.startIndex, endIndex: next, text: raw, trimmed: raw.trim() };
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

/**
 * 在 container 内挂载一个 Univer 文档视图。
 * opts: { container, snapshot, html, readOnly, title, onDirty }
 * snapshot 为空时用 html 现场转换（旧 html 正文与导入文件走同一入口）
 * 返回 handle：save/getSnapshot/getText/setReadOnly/scrollToIndex/getSelection/execute/dispose
 */
export async function openDocView(opts){
  await ensureVendor();
  ensureStyle();
  applyDocTheme();
  var workerUrl = await docsWorkerUrl();
  var U = window.UniverCore;
  var container = opts.container;
  if(!container) throw new Error("缺少文档容器");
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
  try{
    univer.registerPlugin(window.UniverEngineRender.UniverRenderEnginePlugin);
    /* 飞书式单行工具栏：不渲染「开始 / 插入 / 视图」页签，所有按钮并到一行 */
    univer.registerPlugin(window.UniverUi.UniverUIPlugin, {
      container: hostId,
      headerMenu: false,
      ribbonType: "simple",
      footer: false
    });
    univer.registerPlugin(window.UniverDocs.UniverDocsPlugin);
    /* 页面按容器宽度等比缩放：不再出现横向滚动条，窄窗口自动缩小，接近飞书/企微的自适应纸面 */
    univer.registerPlugin(window.UniverDocsUi.UniverDocsUIPlugin, {
      fitToWidth: { mode: "fit-width", target: "container", container: hostId, paddingX: 0, align: "start", minScale: 0.35, maxScale: 1 }
    });
    /* 文档图片（浮动/内联 drawing）渲染由 docs-drawing-ui 提供；
       没有这三个插件时正文只排版、不绘制图片 */
    univer.registerPlugin(window.UniverDrawing.UniverDrawingPlugin);
    univer.registerPlugin(window.UniverDrawingUi.UniverDrawingUIPlugin);
    univer.registerPlugin(window.UniverDocsDrawing.UniverDocsDrawingPlugin);
    univer.registerPlugin(window.UniverDocsDrawingUi.UniverDocsDrawingUIPlugin);
    univer.registerPlugin(window.UniverDocs.UniverDocsLayoutWorkerPlugin, {
      workerFactory: function(){ return new Worker(workerUrl, { type: "module" }); }
    });
    api = window.UniverCoreFacade.FUniver.newAPI(univer);
    var unitId = "hg-doc-" + Date.now().toString(36) + "-" + (++hostSeq);
    var snapshot = opts.snapshot
      ? Object.assign({}, opts.snapshot)
      : window.UniverDocsUi.convertClipboardHtmlToDocumentData(opts.html || "<p></p>", unitId);
    snapshot.id = unitId;
    snapshot.title = opts.title || "文档";
    /* 版式统一：连续纸面（MODERN）；正文 1.7 倍行距，顶边距收窄，页首留白交给页面内标题块 */
    try{
      var ds = snapshot.documentStyle || (snapshot.documentStyle = {});
      ds.marginTop = 12;
      ds.documentFlavor = 1;
      /* 旧快照 / 导入文档常带 794 窄纸：fit-width 受 maxScale=1 限制不会放大，
         纸面会在 960 画布里左对齐并空出右侧一列，这里把纸面拉到与阅读态正文列同宽 */
      if(ds.pageSize && ds.pageSize.width && ds.pageSize.width < DOC_PAGE_WIDTH){
        ds.pageSize.width = DOC_PAGE_WIDTH;
      }
      ds.defaultParagraphStyle = Object.assign({}, ds.defaultParagraphStyle, { lineSpacing: 1.7 });
    }catch(e){ /* 结构差异忽略 */ }
    /* 新建/导入/草稿恢复的快照 id 与当前文档不同：drawings 里的 unitId 同步改掉，否则图片可能不渲染 */
    try{
      var drawings = snapshot.drawings || (snapshot.body && snapshot.body.drawings);
      if(drawings) Object.keys(drawings).forEach(function(k){
        if(drawings[k]){
          drawings[k].unitId = unitId;
          drawings[k].subUnitId = unitId;
        }
      });
      /* HTML 转换器只产出 drawings、不产出 drawingsOrder；渲染器以 drawingsOrder.length>0 作为
         「本页有图片要画」的开关，不补齐则图片位置被布局占住却始终画不出来（Word 导入图片全空白） */
      if(drawings && Object.keys(drawings).length){
        var order = Array.isArray(snapshot.drawingsOrder) ? snapshot.drawingsOrder.slice() : [];
        Object.keys(drawings).forEach(function(k){ if(order.indexOf(k) < 0) order.push(k); });
        snapshot.drawingsOrder = order;
        /* docs-drawing 插件通过 DOC_DRAWING_PLUGIN 资源项把图片注册进图片管理器；
           旧快照只有顶层 drawings（顶部字段仅供布局），缺资源项时图片永远不绘制。
           这里按插件的 toJson 格式补齐，打开后保存即可持久化。 */
        var resources = Array.isArray(snapshot.resources) ? snapshot.resources.slice() : [];
        var payload = JSON.stringify({ data: drawings, order: order });
        var replaced = false;
        for(var r = 0; r < resources.length; r++){
          if(resources[r] && resources[r].name === "DOC_DRAWING_PLUGIN"){
            resources[r] = { name: "DOC_DRAWING_PLUGIN", data: payload };
            replaced = true;
          }
        }
        if(!replaced) resources.push({ name: "DOC_DRAWING_PLUGIN", data: payload });
        snapshot.resources = resources;
      }
    }catch(e){ /* 结构差异忽略 */ }
    api.createDocument(snapshot);
    var doc = api.getDocument(unitId);
    if(!doc) throw new Error("文档初始化失败");
    flattenDocCanvas(univer, unitId);
    /* Univer 自带的选区格式浮条与站内协作浮条重叠：样式里隐藏自带浮条，格式仍可在顶部工具栏使用 */
    /* 粘贴图片：交给业务层上传到站内附件，快照里只存 URL（避免 base64 撑爆正文体积） */
    if(typeof opts.onPasteImage === "function"){
      try{
        var injector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
        clip = injector && window.UniverDocsUi.IDocClipboardService
          ? injector.get(window.UniverDocsUi.IDocClipboardService) : null;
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
            var mdHtml = markdownToHtml(text);
            return clip.legacyPaste({ html: mdHtml || "", text: text, files: [], unitId: unitId });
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
    throw ex;
  }

  var dirtySub = null;
  if(!opts.readOnly && typeof opts.onDirty === "function"){
    /* 实例本身没有 onCommandExecuted，命令（含 rich-text-editing 变更）在 ICommandService 上；
       旧写法 typeof univer.onCommandExecuted 恒为 undefined，正文改动不会置脏 */
    var cmdInjector = typeof univer.__getInjector === "function" ? univer.__getInjector() : null;
    var cmdService = cmdInjector && U.ICommandService ? cmdInjector.get(U.ICommandService) : null;
    if(cmdService && typeof cmdService.onCommandExecuted === "function"){
      dirtySub = cmdService.onCommandExecuted(function(command){
        var id = command && command.id ? String(command.id) : "";
        /* 选区/光标/滚动/页眉页脚页码刷新等非正文修改命令不算脏；
           refresh-header-footer-fields 会在打开文档后自动触发，不能当成用户编辑 */
        if(/selection|Selection|select-all|select-word|move-selection|cursor|Cursor|focus|Focus|scroll|Scroll|refresh|Refresh|header-footer|HeaderFooter|set-zoom-ratio/.test(id)) return;
        opts.onDirty();
      });
    }
  }

  /* 表格工具条：simple ribbon 只保留基础格式命令，表格没有行列入口。
     光标进入表格时在行上方浮一条，覆盖插入/删除行列与删除整表；
     「是否在表格内」用文档模型的 body.tables 区间判断，命令仍走 ICommandService。 */
  var tableBar = null, tableRaf = 0;
  var selContainerId = "univer-doc-selection-container-" + unitId;
  function tableAtCaret(){
    try{
      var svc = getSelectionService(univer);
      var active = svc && typeof svc.getActiveTextRange === "function" ? svc.getActiveTextRange() : null;
      if(!active || typeof active.startOffset !== "number") return null;
      var body = typeof doc.getBody === "function" ? doc.getBody() : null;
      var tables = body && body.tables ? body.tables : null;
      if(!tables || !tables.length) return null;
      var off = active.startOffset;
      for(var i = 0; i < tables.length; i++){
        var t = tables[i];
        if(t && typeof t.startIndex === "number" && off > t.startIndex && off < t.endIndex) return t;
      }
    }catch(ex){ /* 版本差异按不在表格内处理 */ }
    return null;
  }
  function placeTableBar(){
    if(!tableBar || tableBar.hidden) return;
    try{
      var cont = document.getElementById(selContainerId);
      var caret = cont && cont.firstElementChild;
      var cr = caret ? caret.getBoundingClientRect() : null;
      if(cr && (cr.bottom < 0 || cr.top > window.innerHeight)){
        tableBar.hidden = true;
        return;
      }
      var bw = tableBar.offsetWidth || 320;
      /* 块手柄（paragraph-menu）贴在表格左缘：优先让它做水平锚点，工具条从表格左缘开始；
         手柄只在悬停时出现，取不到时退回「以光标行为中心」 */
      var pm = document.querySelector('[data-u-comp="paragraph-menu"]');
      var pmRect = pm && pm.offsetParent ? pm.getBoundingClientRect() : null;
      var left = cr ? cr.left - bw / 2 : window.innerWidth - bw - 16;
      if(pmRect && pmRect.width > 0 && Math.abs(pmRect.top - (cr ? cr.top : pmRect.top)) < 40){
        left = pmRect.right + 10;
      }
      var top = cr ? cr.top - 44 : 10;
      left = Math.max(8, Math.min(left, window.innerWidth - bw - 8));
      tableBar.style.left = Math.round(left) + "px";
      tableBar.style.top = Math.round(Math.max(6, top)) + "px";
    }catch(ex){ /* 布置失败保持原位 */ }
  }
  function refreshTableBar(){
    if(disposed || !tableBar) return;
    if(!tableAtCaret()){ tableBar.hidden = true; return; }
    tableBar.hidden = false;
    placeTableBar();
  }
  function scheduleTableBar(){
    if(tableRaf) return;
    tableRaf = window.requestAnimationFrame(function(){ tableRaf = 0; refreshTableBar(); });
  }
  function onTableBarUp(ev){
    if(!tableBar) return;
    var t = ev.target;
    if(tableBar.contains(t)) return;
    if(host.contains(t) || (t && typeof t.closest === "function" && t.closest("#" + selContainerId))){
      scheduleTableBar();
      return;
    }
    if(!tableBar.hidden) tableBar.hidden = true;
  }
  if(!opts.readOnly){
    tableBar = document.createElement("div");
    tableBar.className = "udoc-table-bar";
    tableBar.hidden = true;
    var tbBtn = function(act, ic, label, danger){
      return '<button type="button" class="udoc-tb-btn' + (danger ? " is-danger" : "") + '" data-tbl="' + act + '">' +
        (ic ? '<span class="udoc-tb-ic">' + icon(ic, 14) + "</span>" : "") + label + "</button>";
    };
    tableBar.innerHTML =
      tbBtn("row-before", "up", "上方插行") +
      tbBtn("row-after", "down", "下方插行") +
      tbBtn("col-before", "left", "左侧插列") +
      tbBtn("col-after", "right", "右侧插列") +
      '<span class="udoc-tb-sep"></span>' +
      tbBtn("row-del", "minus", "删除行") +
      tbBtn("col-del", "minus", "删除列") +
      '<span class="udoc-tb-sep"></span>' +
      tbBtn("table-del", "trash", "删除表格", true);
    /* 按住工具条不抢画布焦点，选区保持在原单元格 */
    tableBar.addEventListener("mousedown", function(ev){ ev.preventDefault(); });
    tableBar.addEventListener("click", function(ev){
      var b = ev.target && ev.target.closest ? ev.target.closest("[data-tbl]") : null;
      if(!b) return;
      var act = b.getAttribute("data-tbl");
      var id = "", params;
      if(act === "row-before"){ id = "doc.command.table-insert-row"; params = { position: 0 }; }
      else if(act === "row-after"){ id = "doc.command.table-insert-row"; params = { position: 1 }; }
      else if(act === "col-before"){ id = "doc.command.table-insert-column"; params = { position: 0 }; }
      else if(act === "col-after"){ id = "doc.command.table-insert-column"; params = { position: 1 }; }
      else if(act === "row-del"){ id = "doc.table.delete-rows"; }
      else if(act === "col-del"){ id = "doc.table.delete-columns"; }
      else if(act === "table-del"){ id = "doc.table.delete-table"; }
      if(!id) return;
      runUniverCommand(univer, id, params);
      window.setTimeout(refreshTableBar, 120);
    });
    document.body.appendChild(tableBar);
    document.addEventListener("mouseup", onTableBarUp, true);
    document.addEventListener("keyup", scheduleTableBar, true);
    document.addEventListener("scroll", scheduleTableBar, true);
  }

  var disposed = false;
  return {
    getSnapshot: function(){ return doc.save(); },
    getText: function(){
      var snap = doc.save();
      var stream = snap && snap.body ? snap.body.dataStream : "";
      return typeof stream === "string" ? stream : "";
    },
    save: function(){ return doc.save(); },
    setReadOnly: function(on){
      host.classList.toggle("univer-doc-readonly", !!on);
      var perm = typeof doc.getPermission === "function" ? doc.getPermission() : null;
      if(perm && typeof perm.setReadOnly === "function") return on ? perm.setReadOnly() : perm.setEditable();
      return Promise.resolve();
    },
    scrollToIndex: function(index){
      /* setSelection(start, end)：只传一个参数时 endOffset 为 undefined，折叠选区不成立 */
      try{ doc.setSelection(index, index); }catch(e){ /* 版本差异时忽略跳转 */ }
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
       先按段内精确匹配，跨段或空白不同再在全量文本里忽略空白重找；
       approxStart 是阅读态记录的字符偏移，多处命中时用来挑最近的一处。 */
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
      return true;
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
    /* 光标位置 + 所在段落：空段落是「/」快捷插入的前置条件 */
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
    /* 执行 Univer 内置命令（复制/粘贴/全选/删除段落等），失败返回 false */
    execute: function(id, params){
      return runUniverCommand(univer, id, params);
    },
    /* 容器宽度变化后重算 fit-to-width：Univer 自身只在窗口 resize 时刷新，
       收起目录/评论等纯布局变化不会触发，画布会停在旧宽度 */
    refit: function(){
      return runUniverCommand(univer, "doc.operation.set-zoom-ratio", { zoomRatio: 1, unitId: unitId });
    },
    dispose: function(){
      if(disposed) return;
      disposed = true;
      if(tableBar){
        document.removeEventListener("mouseup", onTableBarUp, true);
        document.removeEventListener("keyup", scheduleTableBar, true);
        document.removeEventListener("scroll", scheduleTableBar, true);
        if(tableRaf){ window.cancelAnimationFrame(tableRaf); tableRaf = 0; }
        if(tableBar.parentNode) tableBar.parentNode.removeChild(tableBar);
        tableBar = null;
      }
      if(clipHook){
        if(typeof clipHook === "function"){ try{ clipHook(); }catch(e){ /* 忽略 */ } }
        else if(typeof clipHook.dispose === "function"){ try{ clipHook.dispose(); }catch(e){ /* 忽略 */ } }
      }
      if(pasteCleanup){ try{ pasteCleanup(); }catch(e){ /* 忽略 */ } }
      if(dirtySub){
        if(typeof dirtySub === "function"){ try{ dirtySub(); }catch(e){ /* 忽略 */ } }
        else if(typeof dirtySub.dispose === "function"){ try{ dirtySub.dispose(); }catch(e){ /* 忽略 */ } }
      }
      try{ univer.dispose(); }catch(e){ /* 忽略 */ }
      container.innerHTML = "";
    }
  };
}
