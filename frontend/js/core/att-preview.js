/* core/att-preview · 附件在线预览弹框
   图片：灯箱舞台，默认按可用区域适配大小，右下角可拖拽调整、双击恢复自适应（尺寸本机记忆），
   支持放大缩小（按钮/滚轮/双击）、左右旋转 90°、复位、放大后拖拽平移；
   PDF：浏览器内置查看器（沙箱 iframe 里插件不渲染，所以单独用无 sandbox 的 frame）；
   md/txt/doc/docx：marked + DOMPurify / 纯文本 / 服务端转 HTML 放入沙箱 iframe；
   xlsx/xls 不在此处，走 core/sheet-viewer.js 的 Univer 表格。 */

import { icon } from "./icons.js";
import { API } from "./api.js";
import { decodeHtmlBytes } from "./html-import.js";

var rootEl = null, headName = null, headMeta = null, bodyEl = null, toolsEl = null, zoomEl = null;
var frameEl = null, pdfEl = null, imgEl = null, stageEl = null, textEl = null, statusEl = null;
var gripEl = null;
var current = null; /* { attachment, kind } */
var cardEl = null;
var customSize = null; /* 用户拖拽过的卡片尺寸 {w,h}，本机记忆；null = 跟随图片自适应 */
var cardPinned = null; /* 拖拽后固定的左上角（相对弹框内容区），重开/复位时清空回居中 */
var SIZE_KEY = "hg.attImgSize.v1";
var MIN_CARD_W = 280, MIN_CARD_H = 200;
var mdLibPromise = null;
var localUrl = null; /* 本地待上传文件的 objectURL，关闭预览时释放 */
var scopeEl = null; /* 正文弹框的范围容器：正文里的图只在正文区域弹框，不遮整屏 */
var scopeSyncOn = false;
var openedAt = 0; /* 本次打开的时刻：用于忽略打开瞬间的遮罩点击 */

/* 图片变换：scale 以「适配窗口」为 1 倍，tx/ty 为屏幕位移（px） */
var MIN_ZOOM = 0.2, MAX_ZOOM = 8, WHEEL_STEP = 1.15, BTN_STEP = 1.25;
var view = { scale: 1, rot: 0, tx: 0, ty: 0 };
var animTimer = null;

var IMAGE_RE = /\.(jpe?g|png|gif|webp|bmp|svg)$/i;
var PDF_RE = /\.pdf$/i;
var HTML_RE = /\.html?$/i;
var DOC_RE = /\.(md|markdown|txt|docx?)$/i;
var LOCAL_TEXT_RE = /\.(md|markdown|txt)$/i;

/** 附件的预览方式：image / pdf / html / doc / none（xlsx/xls 由 sheet-viewer 处理） */
function kindOf(filename){
  var f = String(filename || "");
  if(IMAGE_RE.test(f)) return "image";
  if(PDF_RE.test(f)) return "pdf";
  if(HTML_RE.test(f)) return "html";
  if(DOC_RE.test(f)) return "doc";
  return "none";
}

/** 是否支持在线预览（xlsx/xls 走 sheet-viewer，不在这里） */
function previewable(filename){
  return kindOf(filename) !== "none";
}

/** 待上传文件能否本地预览：图片/PDF/HTML/md/txt 直接读文件；docx、xlsx 需发送后由服务端转换 */
function localPreviewable(filename){
  var f = String(filename || "");
  var kind = kindOf(f);
  return kind === "image" || kind === "pdf" || kind === "html"
    || (kind === "doc" && LOCAL_TEXT_RE.test(f));
}

function releaseLocalUrl(){
  if(!localUrl) return;
  try{ window.URL.revokeObjectURL(localUrl); }catch(e){ /* 已释放或浏览器不支持 */ }
  localUrl = null;
}

function readLocalText(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onload = function(){ resolve(String(reader.result || "")); };
    reader.onerror = function(){ reject(new Error("读取本地文件失败")); };
    reader.readAsText(file, "utf-8");
  });
}

function readLocalBytes(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onload = function(){ resolve(new Uint8Array(reader.result || new ArrayBuffer(0))); };
    reader.onerror = function(){ reject(new Error("读取本地文件失败")); };
    reader.readAsArrayBuffer(file);
  });
}

function downloadUrl(id){
  return API.url("/api/attachments/" + encodeURIComponent(id) + "/download" +
    (window.CURRENT_WORKSPACE ? ("?workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)) : ""));
}

function previewUrl(id){
  return "/api/attachments/" + encodeURIComponent(id) + "/preview";
}

function loadScript(src){
  return new Promise(function(resolve, reject){
    var s = document.createElement("script");
    s.src = src;
    s.onload = function(){ resolve(); };
    s.onerror = function(){ reject(new Error("预览组件加载失败")); };
    document.head.appendChild(s);
  });
}

function ensureMarkdownLib(){
  if(typeof window.marked !== "undefined" && window.DOMPurify) return Promise.resolve();
  if(mdLibPromise) return mdLibPromise;
  /* 与 sheet-viewer 一致：经 API.url 补应用根路径，避免页面 URL 无尾斜杠时相对路径解析到 /vendor */
  mdLibPromise = loadScript(API.url("/vendor/markdown/marked.min.js"))
    .then(function(){ return loadScript(API.url("/vendor/markdown/purify.min.js")); })
    .catch(function(ex){ mdLibPromise = null; throw ex; });
  return mdLibPromise;
}

function ensureDom(){
  if(rootEl) return;
  var style = document.createElement("style");
  style.textContent = [
    ".att-modal{position:fixed;inset:0;z-index:320;display:flex;align-items:center;justify-content:center;padding:32px 24px;background:var(--scrim);}",
    ".att-modal[hidden]{display:none;}",
    /* 预览卡片：居中、有上限尺寸，四周留出遮罩；小屏再退回整屏 */
    ".att-modal-card{display:flex;flex-direction:column;width:min(1120px,100%);height:min(820px,100%);min-height:0;background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);box-shadow:var(--shadow-xl);overflow:hidden;animation:ds-sheet-in var(--dur-slow) var(--ease-out) both;}",
    /* 图片预览：卡片宽高由 JS 按图片比例与可用区域算，右下角可拖拽调整 */
    ".att-modal.is-image .att-modal-card{position:relative;min-width:min(280px,100%);min-height:200px;}",
    ".att-modal.is-image .att-modal-head{flex-wrap:wrap;row-gap:6px;min-height:48px;box-sizing:border-box;}",
    ".att-modal.is-image .att-modal-head .ap-meta,.att-modal.is-image .att-modal-head .ap-sp{display:none;}",
    ".att-modal.is-image .att-modal-head .ap-name{flex:1 1 auto;min-width:0;}",
    ".att-modal.is-image .att-modal-head .ap-dl{margin-left:auto;}",
    ".att-modal.is-image .att-modal-body{flex:1 1 auto;min-height:0;}",
    ".att-modal.is-image .att-img-stage{position:absolute;inset:0;padding:12px;}",
    ".att-modal.is-image .att-img-stage img{width:100%;height:100%;object-fit:contain;}",
    /* 右下角拖拽把手：拖动改弹框大小，双击回到自适应 */
    ".att-resize-grip{display:none;}",
    ".att-modal.is-image .att-resize-grip{display:block;position:absolute;right:0;bottom:0;width:22px;height:22px;z-index:6;cursor:nwse-resize;touch-action:none;}",
    ".att-resize-grip::after,.att-resize-grip::before{content:'';position:absolute;right:5px;bottom:5px;border-right:2px solid var(--text-3);border-bottom:2px solid var(--text-3);border-radius:0 0 2px 0;opacity:.55;}",
    ".att-resize-grip::after{width:10px;height:10px;}",
    ".att-resize-grip::before{right:9px;bottom:9px;width:4px;height:4px;}",
    ".att-resize-grip:hover::after,.att-resize-grip:hover::before,.att-resize-grip.dragging::after,.att-resize-grip.dragging::before{opacity:.95;}",
    ".att-resize-grip:hover{background:var(--surface-hover);}",
    ".att-modal.is-image.is-loading .att-resize-grip,.att-modal.is-image.is-img-error .att-resize-grip{display:none;}",
    ".att-modal.is-resizing,.att-modal.is-resizing *{cursor:nwse-resize;user-select:none;}",
    /* 拖拽时卡片固定左上角，只改宽高；否则居中布局会让把手跑离光标 */
    ".att-modal.is-image .att-modal-card.is-pinned{position:absolute;margin:0;}",
    /* 加载中/加载失败时用一块小卡片占位，不要先撑出整屏空卡片 */
    ".att-modal.is-image.is-loading .att-modal-card,.att-modal.is-image.is-img-error .att-modal-card{width:min(520px,100%);height:auto;}",
    ".att-modal.is-image.is-loading .att-modal-body,.att-modal.is-image.is-img-error .att-modal-body{height:160px;}",
    /* 正文弹框：贴在正文区域上（left/top/width/height 由 JS 按正文可见区给），
       遮罩只盖正文，目录树与工具条照常可见可用 */
    ".att-modal.is-scoped{position:fixed;inset:auto;padding:20px;background:var(--scrim);}",
    ".att-modal.is-scoped .att-modal-card{max-width:100%;max-height:100%;}",
    ".att-modal.is-scoped .att-img-stage img{max-width:100%;max-height:100%;}",
    /* 头部在窄卡片里换行会折成三行，这里保持单行；正文图片的文件名意义不大，直接不显示 */
    ".att-modal.is-scoped .att-modal-head{flex-wrap:nowrap;}",
    /* 图片卡片可以拖窄：工具条放不下时允许换行，不要裁掉按钮 */
    ".att-modal.is-scoped.is-image .att-modal-head{flex-wrap:wrap;}",
    ".att-modal.is-scoped .att-modal-head .ap-name{display:none;}",
    "@media (max-width:700px){.att-modal{padding:12px;}.att-modal-card{max-width:100%;max-height:100%;}.att-modal-head .ap-meta{display:none;}.att-modal.is-image .att-resize-grip{display:none;}}",
    ".att-modal-head{display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--border);background:var(--surface);}",
    ".att-modal-head .ap-name{font-weight:600;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    ".att-modal-head .ap-meta{font-size:12px;color:var(--text-2);white-space:nowrap;}",
    ".att-modal-head .ap-sp{flex:1;}",
    /* 图片工具栏：缩小 / 百分比 / 放大 / 左转 / 右转 / 复位，仅图片预览时出现 */
    ".att-modal-head .ap-tools{display:flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--border);border-radius:var(--r-pill);background:var(--bg);}",
    ".att-modal-head .ap-tools[hidden]{display:none;}",
    ".ap-tool{width:26px;height:26px;display:grid;place-items:center;border:0;border-radius:var(--r-xs);background:none;color:var(--text-2);cursor:pointer;}",
    ".ap-tool:hover{background:var(--surface-hover);color:var(--text);}",
    ".ap-tool:disabled{opacity:.4;cursor:default;background:none;color:var(--text-3);}",
    ".ap-zoom{min-width:46px;text-align:center;font-size:12px;color:var(--text-2);font-variant-numeric:tabular-nums;cursor:pointer;user-select:none;}",
    ".ap-zoom:hover{color:var(--text);}",
    ".att-modal-body{flex:1;position:relative;min-height:0;background:var(--bg);}",
    ".att-modal-body iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff;}",
    /* 图片舞台：overflow 裁掉放大后的溢出部分，平移靠 transform 位移 */
    ".att-img-stage{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:20px;overflow:hidden;cursor:grab;touch-action:none;}",
    ".att-img-stage.dragging{cursor:grabbing;}",
    ".att-img-stage img{max-width:100%;max-height:100%;object-fit:contain;user-select:none;-webkit-user-drag:none;box-shadow:var(--shadow-md);transform-origin:center center;}",
    ".att-img-stage img.ap-anim{transition:transform .16s ease;}",
    ".att-modal-status{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font-size:13px;color:var(--text-2);white-space:pre-wrap;}",
    ".att-md-body{position:absolute;inset:0;overflow:auto;padding:28px 40px;background:var(--surface);color:var(--text);font-size:14px;line-height:1.75;}",
    ".att-md-body h1,.att-md-body h2,.att-md-body h3,.att-md-body h4{margin:1.2em 0 .5em;line-height:1.35;}",
    ".att-md-body h1{font-size:1.5em;border-bottom:1px solid var(--border);padding-bottom:.3em;}",
    ".att-md-body h2{font-size:1.3em;}.att-md-body h3{font-size:1.15em;}",
    ".att-md-body p{margin:.6em 0;}",
    ".att-md-body ul,.att-md-body ol{padding-left:1.6em;margin:.6em 0;}",
    ".att-md-body pre{background:var(--bg);border:1px solid var(--border);border-radius:var(--r-md);padding:12px 14px;overflow:auto;}",
    ".att-md-body code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em;}",
    ".att-md-body pre code{background:none;border:0;padding:0;}",
    ".att-md-body code:not(pre code){background:var(--bg);border:1px solid var(--border);border-radius:4px;padding:1px 5px;}",
    ".att-md-body blockquote{margin:.8em 0;padding:.2em 1em;border-left:3px solid var(--border);color:var(--text-2);}",
    ".att-md-body table{border-collapse:collapse;margin:.8em 0;max-width:100%;display:block;overflow:auto;}",
    ".att-md-body th,.att-md-body td{border:1px solid var(--border);padding:6px 12px;text-align:left;}",
    ".att-md-body th{background:var(--bg);}",
    ".att-md-body img{max-width:100%;}",
    ".att-md-body hr{border:0;border-top:1px solid var(--border);margin:1.4em 0;}",
    ".att-plain-body{position:absolute;inset:0;overflow:auto;padding:28px 40px;background:var(--surface);color:var(--text);font-size:13px;line-height:1.7;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Menlo,Consolas,monospace;}"
  ].join("\n");
  document.head.appendChild(style);

  rootEl = document.createElement("div");
  rootEl.className = "att-modal";
  rootEl.hidden = true;
  rootEl.setAttribute("role", "dialog");
  rootEl.setAttribute("aria-modal", "true");
  rootEl.setAttribute("aria-label", "附件预览");
  rootEl.innerHTML =
    '<div class="att-modal-card">' +
    '<div class="att-modal-head">' +
      '<span class="ap-name"></span>' +
      '<span class="ap-meta"></span>' +
      '<span class="ap-sp"></span>' +
      '<span class="ap-tools" hidden>' +
        '<button type="button" class="ap-tool ap-zoom-out" title="缩小（-）" aria-label="缩小">' + icon("zoomOut", 15) + '</button>' +
        '<span class="ap-zoom" title="恢复适配窗口">100%</span>' +
        '<button type="button" class="ap-tool ap-zoom-in" title="放大（+）" aria-label="放大">' + icon("zoomIn", 15) + '</button>' +
        '<button type="button" class="ap-tool ap-rot-l" title="向左旋转 90°（Shift+R）" aria-label="向左旋转">' + icon("rotateLeft", 15) + '</button>' +
        '<button type="button" class="ap-tool ap-rot-r" title="向右旋转 90°（R）" aria-label="向右旋转">' + icon("rotateRight", 15) + '</button>' +
        '<button type="button" class="ap-tool ap-reset" title="复位（0）" aria-label="复位">' + icon("refresh", 15) + '</button>' +
      '</span>' +
      '<button type="button" class="btn sm ap-dl" title="下载原文件"></button>' +
      '<button type="button" class="btn sm ap-close" title="关闭（Esc）"></button>' +
    '</div>' +
    '<div class="att-modal-body">' +
      '<iframe hidden sandbox=""></iframe>' +
      '<iframe class="ap-pdf" hidden></iframe>' +
      '<div class="att-img-stage" hidden><img alt="" draggable="false" /></div>' +
      '<div class="att-md-body" hidden></div>' +
      '<div class="att-plain-body" hidden></div>' +
      '<div class="att-modal-status" hidden></div>' +
    '</div>' +
    '<span class="att-resize-grip" title="拖动调整预览大小，双击恢复自适应" aria-hidden="true"></span>' +
    '</div>';
  document.body.appendChild(rootEl);

  headName = rootEl.querySelector(".ap-name");
  headMeta = rootEl.querySelector(".ap-meta");
  toolsEl = rootEl.querySelector(".ap-tools");
  zoomEl = rootEl.querySelector(".ap-zoom");
  bodyEl = rootEl.querySelector(".att-modal-body");
  frameEl = rootEl.querySelector("iframe:not(.ap-pdf)");
  pdfEl = rootEl.querySelector(".ap-pdf");
  stageEl = rootEl.querySelector(".att-img-stage");
  imgEl = stageEl.querySelector("img");
  textEl = rootEl.querySelector(".att-md-body");
  statusEl = rootEl.querySelector(".att-modal-status");
  cardEl = rootEl.querySelector(".att-modal-card");
  gripEl = rootEl.querySelector(".att-resize-grip");
  customSize = readSavedSize();

  rootEl.querySelector(".ap-dl").innerHTML = icon("download", 14) + " 下载";
  rootEl.querySelector(".ap-close").innerHTML = icon("close", 14) + " 关闭";
  rootEl.querySelector(".ap-dl").addEventListener("click", function(){
    if(current) window.open(downloadUrl(current.attachment.id), "_blank", "noopener");
  });
  rootEl.querySelector(".ap-close").addEventListener("click", closeAttPreview);
  /* 点遮罩关闭：只认「从遮罩上按下再抬起」，避免拖拽图片滑出卡片时误关 */
  var downOnScrim = false;
  rootEl.addEventListener("pointerdown", function(e){ downOnScrim = e.target === rootEl; });
  rootEl.addEventListener("click", function(e){
    /* 刚打开的一小段时间内不认遮罩点击：双击图片时第二击会落在遮罩上，否则弹框开了又被自己关掉 */
    if(downOnScrim && e.target === rootEl && Date.now() - openedAt > 500) closeAttPreview();
    downOnScrim = false;
  });

  rootEl.querySelector(".ap-zoom-out").addEventListener("click", function(){ zoomBy(1 / BTN_STEP, true); });
  rootEl.querySelector(".ap-zoom-in").addEventListener("click", function(){ zoomBy(BTN_STEP, true); });
  rootEl.querySelector(".ap-rot-l").addEventListener("click", function(){ rotateBy(-90); });
  rootEl.querySelector(".ap-rot-r").addEventListener("click", function(){ rotateBy(90); });
  rootEl.querySelector(".ap-reset").addEventListener("click", resetView);
  zoomEl.addEventListener("click", resetView);

  /* 滚轮缩放；双击在「适配窗口」与「实际像素」之间切换 */
  stageEl.addEventListener("wheel", function(e){
    if(!isImageMode()) return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP, false);
  }, { passive: false });
  stageEl.addEventListener("dblclick", function(e){
    if(!isImageMode()) return;
    e.preventDefault();
    toggleActual();
  });
  bindPan();
  bindResize();

  document.addEventListener("keydown", function(e){
    if(rootEl.hidden) return;
    if(e.key === "Escape"){ e.stopPropagation(); closeAttPreview(); return; }
    if(!isImageMode() || e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target;
    if(t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || "")) return;
    if(e.key === "+" || e.key === "="){ e.preventDefault(); zoomBy(BTN_STEP, true); }
    else if(e.key === "-" || e.key === "_"){ e.preventDefault(); zoomBy(1 / BTN_STEP, true); }
    else if(e.key === "0"){ e.preventDefault(); resetView(); }
    else if(e.key === "r" || e.key === "R"){ e.preventDefault(); rotateBy(e.shiftKey ? -90 : 90); }
  }, true);

  /* 窗口尺寸变化后图片可用区域也变了：重算卡片贴合尺寸 */
  var fitRaf = null;
  window.addEventListener("resize", function(){
    if(rootEl.hidden || !current || current.kind !== "image") return;
    if(fitRaf) cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(fitImageCard);
  });
}

function isImageMode(){
  return !!current && current.kind === "image" && !!rootEl && !rootEl.hidden;
}

/** 正文元素真正可见的那一块：被祖先 overflow 裁掉的部分用户看不见，弹框不该盖上去 */
function visibleRect(el){
  var r = el.getBoundingClientRect();
  var box = { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  var p = el.parentElement;
  while(p && p !== document.body && p !== document.documentElement){
    if(getComputedStyle(p).overflow !== "visible"){
      var pr = p.getBoundingClientRect();
      box.top = Math.max(box.top, pr.top);
      box.bottom = Math.min(box.bottom, pr.bottom);
      box.left = Math.max(box.left, pr.left);
      box.right = Math.min(box.right, pr.right);
    }
    p = p.parentElement;
  }
  return box;
}

/** 正文弹框的范围：正文可见区与视口求交；正文太短或太窄时补一块够用的地方 */
function scopeBox(){
  if(!scopeEl || !scopeEl.isConnected) return null;
  var r = visibleRect(scopeEl);
  var vw = document.documentElement.clientWidth || window.innerWidth;
  var vh = window.innerHeight;
  var top = Math.max(0, r.top), bottom = Math.min(vh, r.bottom);
  var left = Math.max(0, r.left), right = Math.min(vw, r.right);
  if(bottom - top < 320){
    var mid = Math.max(0, Math.min(vh, r.top + r.height / 2));
    top = Math.max(0, mid - 160);
    bottom = Math.min(vh, top + 320);
    top = Math.max(0, bottom - 320);
  }
  if(right - left < 280){
    left = Math.max(0, Math.min(vw - 280, r.left));
    right = Math.min(vw, left + 280);
  }
  if(right - left < 40 || bottom - top < 40) return null;
  return { left: left, top: top, width: right - left, height: bottom - top };
}

/** 把弹框贴到正文区域：遮罩只覆盖正文，弹框居中落在正文上 */
function applyScopeBox(){
  if(!rootEl) return;
  var box = scopeBox();
  if(!box){
    rootEl.classList.remove("is-scoped");
    rootEl.style.left = ""; rootEl.style.top = ""; rootEl.style.width = ""; rootEl.style.height = "";
    return;
  }
  rootEl.classList.add("is-scoped");
  rootEl.style.left = Math.round(box.left) + "px";
  rootEl.style.top = Math.round(box.top) + "px";
  rootEl.style.width = Math.round(box.width) + "px";
  rootEl.style.height = Math.round(box.height) + "px";
}

var scopeRaf = null;
function onScopeChange(){
  if(!rootEl || rootEl.hidden || !scopeEl) return;
  if(scopeRaf) cancelAnimationFrame(scopeRaf);
  scopeRaf = requestAnimationFrame(function(){
    scopeRaf = null;
    applyScopeBox();
    fitImageCard();
  });
}
function bindScopeSync(){
  if(scopeSyncOn) return;
  scopeSyncOn = true;
  window.addEventListener("scroll", onScopeChange, true);
  window.addEventListener("resize", onScopeChange);
}
function unbindScopeSync(){
  if(!scopeSyncOn) return;
  scopeSyncOn = false;
  window.removeEventListener("scroll", onScopeChange, true);
  window.removeEventListener("resize", onScopeChange);
}

/** 按住拖动平移：放大或旋转后看图的其他部位；缩放回 1 倍时自动归位 */
function bindPan(){
  var dragging = false, startX = 0, startY = 0, baseX = 0, baseY = 0;
  stageEl.addEventListener("pointerdown", function(e){
    if(!isImageMode() || e.button !== 0) return;
    dragging = true;
    startX = e.clientX; startY = e.clientY;
    baseX = view.tx; baseY = view.ty;
    stageEl.classList.add("dragging");
    try{ stageEl.setPointerCapture(e.pointerId); }catch(err){ /* 不支持指针捕获时降级为不可拖拽 */ }
    e.preventDefault();
  });
  stageEl.addEventListener("pointermove", function(e){
    if(!dragging) return;
    view.tx = baseX + (e.clientX - startX);
    view.ty = baseY + (e.clientY - startY);
    applyView(false);
  });
  function end(e){
    if(!dragging) return;
    dragging = false;
    stageEl.classList.remove("dragging");
    try{ stageEl.releasePointerCapture(e.pointerId); }catch(err){ /* 同上 */ }
  }
  stageEl.addEventListener("pointerup", end);
  stageEl.addEventListener("pointercancel", end);
}

/* ---------- 图片视图状态 ---------- */

function applyView(animate){
  if(view.scale <= 1.001){ view.tx = 0; view.ty = 0; }
  imgEl.style.transform = "translate(" + view.tx + "px," + view.ty + "px) rotate(" + view.rot + "deg) scale(" + view.scale + ")";
  zoomEl.textContent = Math.round(view.scale * 100) + "%";
  rootEl.querySelector(".ap-zoom-out").disabled = view.scale <= MIN_ZOOM + 0.001;
  rootEl.querySelector(".ap-zoom-in").disabled = view.scale >= MAX_ZOOM - 0.001;
  if(!animate) return;
  imgEl.classList.add("ap-anim");
  clearTimeout(animTimer);
  animTimer = setTimeout(function(){ imgEl.classList.remove("ap-anim"); }, 190);
}

function zoomBy(factor, animate){
  var next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.scale * factor));
  if(Math.abs(next - view.scale) < 0.0001) return;
  view.scale = next;
  applyView(animate);
}

function rotateBy(deg){
  view.rot = (view.rot + deg + 36000) % 360;
  applyView(true);
}

function resetView(){
  view.scale = 1; view.rot = 0; view.tx = 0; view.ty = 0;
  applyView(true);
}

/** 无动画复位：打开与关闭时用，避免复位过程被看到 */
function resetSilently(){
  view.scale = 1; view.rot = 0; view.tx = 0; view.ty = 0;
  imgEl.style.transform = "";
  zoomEl.textContent = "100%";
  rootEl.querySelector(".ap-zoom-out").disabled = false;
  rootEl.querySelector(".ap-zoom-in").disabled = false;
}

function clampNum(v, min, max){ return Math.max(min, Math.min(max, v)); }

function readSavedSize(){
  try{
    var raw = window.localStorage.getItem(SIZE_KEY);
    if(!raw) return null;
    var o = JSON.parse(raw);
    var w = Number(o && o.w), h = Number(o && o.h);
    if(w >= MIN_CARD_W && h >= MIN_CARD_H) return { w: w, h: h };
  }catch(e){ /* 存储不可用或内容损坏：按自适应处理 */ }
  return null;
}

function saveSize(w, h){
  try{ window.localStorage.setItem(SIZE_KEY, JSON.stringify({ w: Math.round(w), h: Math.round(h) })); }
  catch(e){ /* 隐私模式等不允许写入：本次会话内仍然生效 */ }
}

function clearSavedSize(){
  try{ window.localStorage.removeItem(SIZE_KEY); }catch(e){ /* 同上 */ }
}

/** 弹框里去掉内边距后真正能放卡片的区域（正文弹框按正文区域算，全屏弹框按视口算） */
function contentBox(){
  var r = rootEl.getBoundingClientRect();
  var cs = getComputedStyle(rootEl);
  var w = r.width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  var h = r.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
  return { w: Math.max(0, w), h: Math.max(0, h) };
}

function resetImageFit(){
  if(!rootEl) return;
  cardPinned = null;
  cardEl.classList.remove("is-pinned");
  cardEl.style.left = "";
  cardEl.style.top = "";
  cardEl.style.width = "";
  cardEl.style.height = "";
  imgEl.style.maxHeight = "";
  imgEl.style.maxWidth = "";
}

/** 图片模式：默认按图片比例适配可用区域（不再按原始尺寸收缩）；用户拖拽过则沿用记忆尺寸 */
function fitImageCard(){
  if(!current || current.kind !== "image" || !rootEl || rootEl.hidden) return;
  resetImageFit();
  if(!imgEl.naturalWidth) return;
  var head = rootEl.querySelector(".att-modal-head");
  var avail = contentBox();
  if(!avail.w || !avail.h) return;
  if(customSize){
    cardEl.style.width = Math.round(clampNum(customSize.w, MIN_CARD_W, avail.w)) + "px";
    cardEl.style.height = Math.round(clampNum(customSize.h, MIN_CARD_H, avail.h)) + "px";
    return;
  }
  /* 图片舞台 padding 12px、卡片边框 1px，去掉后才是图片能占的宽高 */
  var stagePad = 24, border = 2;
  var imgW = Math.max(80, avail.w - stagePad - border);
  var headH = head.offsetHeight || 48;
  var imgH = Math.max(80, avail.h - headH - stagePad - border);
  /* 小图最多放大到 2 倍，避免一张小图标铺满整屏 */
  var scale = Math.min(imgW / imgEl.naturalWidth, imgH / imgEl.naturalHeight, 2);
  var w = Math.round(imgEl.naturalWidth * scale) + stagePad + border;
  cardEl.style.width = Math.max(MIN_CARD_W, Math.min(avail.w, w)) + "px";
  head.offsetHeight; /* 先按宽度重排一次，头部换行后高度才是准的 */
  headH = head.offsetHeight || 48;
  var h = Math.round(imgEl.naturalHeight * scale) + stagePad + headH + border;
  cardEl.style.height = Math.max(MIN_CARD_H, Math.min(avail.h, h)) + "px";
}

/** 右下角拖拽调整卡片大小；双击把手恢复自适应 */
function bindResize(){
  var dragging = false, sx = 0, sy = 0, bw = 0, bh = 0;
  gripEl.addEventListener("pointerdown", function(e){
    if(!isImageMode() || e.button !== 0) return;
    e.stopPropagation();
    var r = cardEl.getBoundingClientRect();
    dragging = true; sx = e.clientX; sy = e.clientY; bw = r.width; bh = r.height;
    /* 先把卡片钉在当前位置再改尺寸：居中布局下拖右下角，左右两边会一起动、把手跟不上光标。
       绝对定位的 left/top 以弹框的 padding 外沿为原点，所以用 border 边距换算，别减 padding */
    var rootRect = rootEl.getBoundingClientRect();
    var cs = getComputedStyle(rootEl);
    var padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    var padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0;
    var left = clampNum(r.left - rootRect.left, padL, Math.max(padL, rootRect.width - padR - r.width));
    var top = clampNum(r.top - rootRect.top, padT, Math.max(padT, rootRect.height - padB - r.height));
    cardPinned = { left: left, top: top,
      availW: Math.max(1, rootRect.width - padR - left),
      availH: Math.max(1, rootRect.height - padB - top) };
    cardEl.style.left = left + "px";
    cardEl.style.top = top + "px";
    cardEl.classList.add("is-pinned");
    gripEl.classList.add("dragging");
    rootEl.classList.add("is-resizing");
    try{ gripEl.setPointerCapture(e.pointerId); }catch(err){ /* 不支持指针捕获时降级 */ }
  });
  gripEl.addEventListener("pointermove", function(e){
    if(!dragging) return;
    var maxW = cardPinned ? cardPinned.availW : bw;
    var maxH = cardPinned ? cardPinned.availH : bh;
    var w = clampNum(bw + e.clientX - sx, Math.min(MIN_CARD_W, maxW), maxW);
    var h = clampNum(bh + e.clientY - sy, Math.min(MIN_CARD_H, maxH), maxH);
    cardEl.style.width = Math.round(w) + "px";
    cardEl.style.height = Math.round(h) + "px";
  });
  function end(e){
    if(!dragging) return;
    dragging = false;
    gripEl.classList.remove("dragging");
    rootEl.classList.remove("is-resizing");
    try{ gripEl.releasePointerCapture(e.pointerId); }catch(err){ /* 同上 */ }
    var r = cardEl.getBoundingClientRect();
    customSize = { w: r.width, h: r.height };
    saveSize(r.width, r.height);
  }
  gripEl.addEventListener("pointerup", end);
  gripEl.addEventListener("pointercancel", end);
  gripEl.addEventListener("dblclick", function(e){
    e.preventDefault();
    e.stopPropagation();
    customSize = null;
    clearSavedSize();
    fitImageCard();
  });
}

/** 双击：适配窗口与实际像素切换。
    舞台里的图片是 contain 铺满，clientWidth 不一定等于图片实际显示宽度，
    先按短边换算出当前适配倍率，再取其倒数得到「实际像素」需要的缩放。 */
function toggleActual(){
  if(view.scale > 1.001 || view.rot !== 0){ resetView(); return; }
  var boxW = imgEl.clientWidth || 0, boxH = imgEl.clientHeight || 0;
  var natW = imgEl.naturalWidth || 0, natH = imgEl.naturalHeight || 0;
  if(!boxW || !boxH || !natW || !natH) return;
  var fitScale = Math.min(boxW / natW, boxH / natH);
  var actual = fitScale > 0 ? 1 / fitScale : 1;
  view.scale = Math.min(MAX_ZOOM, Math.max(1.05, actual));
  applyView(true);
}

function showImage(att, src){
  resetSilently();
  toolsEl.hidden = false;
  stageEl.hidden = false;
  headMeta.textContent = "图片";
  imgEl.onload = function(){
    rootEl.classList.remove("is-loading");
    setStatus(null);
    headMeta.textContent = "图片 · " + imgEl.naturalWidth + "×" + imgEl.naturalHeight;
    applyView(false);
    fitImageCard();
  };
  imgEl.onerror = function(){
    rootEl.classList.remove("is-loading");
    rootEl.classList.add("is-img-error");
    stageEl.hidden = true;
    toolsEl.hidden = true;
    setStatus("图片预览加载失败，可下载后本地打开");
  };
  imgEl.src = src || downloadUrl(att.id);
}

function setStatus(text){
  if(!text){ statusEl.hidden = true; statusEl.textContent = ""; return; }
  statusEl.hidden = false;
  statusEl.textContent = text;
}

function hideBody(){
  frameEl.hidden = true;
  pdfEl.hidden = true;
  stageEl.hidden = true;
  textEl.hidden = true;
  var plain = rootEl.querySelector(".att-plain-body");
  plain.hidden = true;
  toolsEl.hidden = true;
}

function fetchText(url){
  return fetch(url, { credentials: "same-origin" }).then(function(res){
    if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
    if(!res.ok) throw new Error("下载附件失败（HTTP " + res.status + "）");
    return res.text();
  });
}

function fetchBytes(url){
  return fetch(url, { credentials: "same-origin" }).then(function(res){
    if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
    if(!res.ok) throw new Error("下载附件失败（HTTP " + res.status + "）");
    return res.arrayBuffer();
  });
}

/* HTML 附件是不可信内容：外层 iframe 用 sandbox="allow-scripts"（不透明源），
   脚本能跑出原型交互，但读不到应用页面、Cookie 与登录态；这里只去掉会自动跳转的 meta 与 base，
   样式、脚本与图片原样保留。 */
function htmlDocForPreview(html){
  var text = String(html || "");
  try{
    var doc = new DOMParser().parseFromString(text, "text/html");
    var bad = doc.querySelectorAll("meta[http-equiv], base");
    for(var i = bad.length - 1; i >= 0; i -= 1){
      if(bad[i].parentNode) bad[i].parentNode.removeChild(bad[i]);
    }
    return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
  }catch(e){
    return text;
  }
}

function showHtmlDocument(html){
  frameEl.hidden = false;
  frameEl.srcdoc = htmlDocForPreview(html);
  setStatus(null);
}

function showMarkdown(src){
  ensureMarkdownLib().then(function(){
    /* 渲染结果走 DOMPurify：附件内容可能来自他人上传的文件 */
    var html = "";
    try{ html = window.marked.parse(src, { gfm: true, breaks: false }); }catch(e){ html = ""; }
    textEl.innerHTML = window.DOMPurify.sanitize(html);
    var links = textEl.querySelectorAll("a[href]");
    for(var i = 0; i < links.length; i++){
      links[i].setAttribute("target", "_blank");
      links[i].setAttribute("rel", "noopener noreferrer");
    }
    setStatus(null);
  }).catch(function(ex){
    setStatus(ex.message || "Markdown 预览加载失败");
  });
}

function showPlain(src){
  var plain = rootEl.querySelector(".att-plain-body");
  plain.textContent = src;
  setStatus(null);
}

/** 服务端已按扩展名过滤，输出放进无脚本权限的沙箱 iframe，再补一层基础排版 */
function showDocHtml(html){
  var inject = "<style>body{font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;"
    + "color:#1f2329;background:#fff;padding:28px 40px;line-height:1.75;max-width:920px;margin:0 auto;}"
    + "img{max-width:100%;}td,th{border:1px solid #d0d3d9;padding:6px 10px;}"
    + "table{border-collapse:collapse;}</style>";
  var doc = html;
  if(/<\/head>/i.test(doc)){
    doc = doc.replace(/<\/head>/i, inject + "</head>");
  }else{
    doc = "<html><head><meta charset=\"utf-8\">" + inject + "</head><body>" + doc + "</body></html>";
  }
  frameEl.srcdoc = doc;
  setStatus(null);
}

function showDocPreview(att){
  API.get(previewUrl(att.id)).then(function(res){
    if(res && res.warnings && headMeta){
      /* 转换时被省略的矢量图等告警：头部只显短句，完整原因放 title */
      headMeta.textContent = "Word 文档 · 部分图形未显示";
      headMeta.title = res.warnings;
    }
    if(res && res.type === "html"){
      frameEl.hidden = false;
      showDocHtml(res.content || "");
    }else if(res && res.type === "text"){
      var plain = rootEl.querySelector(".att-plain-body");
      plain.hidden = false;
      showPlain(res.content || "");
    }else{
      throw new Error("预览响应格式不正确");
    }
  }).catch(function(ex){
    setStatus(ex.message || "预览加载失败，可下载后本地打开");
  });
}

/** attachment: {id, filename, size}；file 用于预览尚未上传的本地文件，不请求服务端；
    src 用于正文里没有附件 id 的内联图（data:/blob:/外链），直接按地址显示 */
function openAttPreview(opts){
  var file = opts && opts.file;
  var directSrc = opts && opts.src;
  var scope = opts && opts.scope;
  var forcedKind = opts && opts.kind;
  var att = file
    ? { filename: file.name || "附件", size: file.size }
    : (opts && opts.attachment);
  if(!att && directSrc) att = { filename: (opts && opts.filename) || "图片.png" };
  if(!att || (!att.id && !file && !directSrc)) return;
  ensureDom();
  releaseLocalUrl();
  resetImageFit();
  /* 调用方已经知道这是什么类型时按调用方的来：
     正文里的 <img> 靠 alt 文字判断不出是不是图片（alt 常是「样图」这种没有扩展名的说明） */
  var kind = forcedKind || kindOf(att.filename);
  current = { attachment: att, kind: kind };
  rootEl.classList.toggle("is-image", kind === "image");
  rootEl.classList.toggle("is-loading", kind === "image");
  rootEl.classList.remove("is-img-error");
  headName.textContent = att.filename || "附件预览";
  headMeta.textContent = "加载中…";
  headMeta.removeAttribute("title");
  rootEl.querySelector(".ap-dl").hidden = !att.id;
  hideBody();
  setStatus("正在加载预览…");
  resetSilently();
  scopeEl = (scope && scope.isConnected) ? scope : null;
  applyScopeBox();
  if(scopeEl) bindScopeSync(); else unbindScopeSync();
  openedAt = Date.now();
  rootEl.hidden = false;
  document.body.style.overflow = "hidden";
  if(file) localUrl = window.URL.createObjectURL(file);

  var ext = (String(att.filename || "").split(".").pop() || "").toLowerCase();
  if(kind === "image"){
    showImage(att, localUrl || directSrc);
  }else if(kind === "pdf"){
    pdfEl.hidden = false;
    headMeta.textContent = "PDF";
    setStatus(null);
    pdfEl.src = localUrl || downloadUrl(att.id);
  }else if(kind === "html"){
    frameEl.hidden = false;
    /* 原型 HTML 要跑自身脚本：只给 allow-scripts，不加 allow-same-origin */
    frameEl.setAttribute("sandbox", "allow-scripts");
    headMeta.textContent = "HTML";
    var htmlBytes = file ? readLocalBytes(file) : fetchBytes(downloadUrl(att.id));
    htmlBytes.then(function(buf){
      showHtmlDocument(decodeHtmlBytes(buf));
    }).catch(function(ex){
      setStatus(ex.message || "预览加载失败，可下载后本地打开");
    });
  }else if(kind === "doc" && (ext === "md" || ext === "markdown")){
    textEl.hidden = false;
    headMeta.textContent = "Markdown";
    (file ? readLocalText(file) : fetchText(downloadUrl(att.id))).then(showMarkdown).catch(function(ex){
      setStatus(ex.message || "预览加载失败");
    });
  }else if(kind === "doc" && ext === "txt"){
    var plain = rootEl.querySelector(".att-plain-body");
    plain.hidden = false;
    headMeta.textContent = "文本";
    (file ? readLocalText(file) : fetchText(downloadUrl(att.id))).then(showPlain).catch(function(ex){
      setStatus(ex.message || "预览加载失败");
    });
  }else if(kind === "doc"){
    if(file){
      setStatus("Word 文档需要发送后由服务端转换预览");
      return;
    }
    frameEl.hidden = false;
    frameEl.setAttribute("sandbox", "");
    headMeta.textContent = "Word 文档";
    showDocPreview(att);
  }else{
    setStatus("该文件类型暂不支持在线预览，请下载后用本地应用打开");
  }
}

function closeAttPreview(){
  if(!rootEl || rootEl.hidden) return;
  rootEl.hidden = true;
  current = null;
  scopeEl = null;
  unbindScopeSync();
  rootEl.classList.remove("is-image", "is-loading", "is-img-error", "is-scoped");
  rootEl.style.left = ""; rootEl.style.top = ""; rootEl.style.width = ""; rootEl.style.height = "";
  resetImageFit();
  toolsEl.hidden = true;
  frameEl.removeAttribute("srcdoc");
  pdfEl.removeAttribute("src");
  imgEl.onload = null;
  imgEl.onerror = null;
  imgEl.removeAttribute("src");
  resetSilently();
  textEl.innerHTML = "";
  var plain = rootEl.querySelector(".att-plain-body");
  plain.textContent = "";
  setStatus(null);
  releaseLocalUrl();
  document.body.style.overflow = "";
}

/**
 * 正文图片点击/双击的统一入口：站内附件走 id，历史内联图（data:/blob:）与外链图直接用地址。
 * scope 传正文容器时，弹框只落在正文区域（不遮整屏）。
 * 返回 true 表示已打开预览，调用方据此决定是否继续处理（如进入编辑态）。
 */
function openImageElementPreview(img, scope){
  if(!img) return false;
  var src = String(img.getAttribute("src") || "");
  if(!src) return false;
  var name = img.getAttribute("data-file-name") || img.getAttribute("alt") || "图片.png";
  var m = src.match(/\/api\/attachments\/([A-Za-z0-9_-]+)\/(?:download|thumb|preview)/);
  if(m){
    openAttPreview({ attachment: { id: m[1], filename: name }, scope: scope, kind: "image" });
    return true;
  }
  if(/^(?:data:image\/|blob:|https?:\/\/)/i.test(src)){
    openAttPreview({ src: src, filename: /\.(?:jpe?g|png|gif|webp|bmp|svg)$/i.test(name) ? name : "图片.png",
      scope: scope, kind: "image" });
    return true;
  }
  return false;
}

/**
 * 正文图片的下载地址：站内相对地址补应用根路径；data/blob 原样用。
 */
/* 正文图片可能带展示档参数 ?w=（屏幕省流量用）：下载/复制要回原图 */
function originalImageUrl(src){
  return String(src || "").replace(/(\/api\/attachments\/[A-Za-z0-9_-]+\/download)(\?[^"')\s]*)?/g,
    function(m, base, q){
      if(!q || !/(?:^|[?&])w=\d+/.test(q)) return m;
      var keep = q.slice(1).split("&").filter(function(p){ return p && !/^w=\d+$/.test(p); });
      return base + (keep.length ? "?" + keep.join("&") : "");
    });
}
function imageElementUrl(img){
  if(!img) return "";
  var src = String(img.currentSrc || img.getAttribute("src") || "");
  if(!src) return "";
  if(/^(?:data:|blob:)/i.test(src)) return src;
  return API.url(originalImageUrl(src));
}
/** 下载时的文件名：取正文里的文件名或替代文字，没有就按图片.png */
function imageElementName(img){
  var name = "";
  try{ name = String(img.getAttribute("data-file-name") || img.getAttribute("alt") || ""); }catch(e){ name = ""; }
  name = name.trim();
  if(!name) return "图片.png";
  if(!/\.[A-Za-z0-9]{2,4}$/.test(name)) name += ".png";
  return name;
}
function imageElementBlob(img){
  var url = imageElementUrl(img);
  if(!url) return Promise.reject(new Error("图片地址无效"));
  return fetch(url, { credentials: "same-origin" }).then(function(res){
    if(!res.ok) throw new Error("图片读取失败");
    return res.blob();
  });
}
/* 剪贴板只收 PNG：其它格式先过一遍 canvas 转成 PNG */
function imageBlobAsPng(blob){
  if(blob.type === "image/png") return Promise.resolve(blob);
  return new Promise(function(resolve, reject){
    var url = URL.createObjectURL(blob);
    var im = new Image();
    im.onload = function(){
      try{
        var c = document.createElement("canvas");
        c.width = im.naturalWidth || im.width || 1;
        c.height = im.naturalHeight || im.height || 1;
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        c.toBlob(function(b){
          URL.revokeObjectURL(url);
          if(b) resolve(b); else reject(new Error("图片转换失败"));
        }, "image/png");
      }catch(e){ URL.revokeObjectURL(url); reject(e); }
    };
    im.onerror = function(){ URL.revokeObjectURL(url); reject(new Error("图片读取失败")); };
    im.src = url;
  });
}
/**
 * 下载正文里的图片：附件接口是 inline 语义，window.open 只会开预览，
 * 真下载要走 fetch → blob → <a download>。
 */
function downloadImageElement(img){
  return imageElementBlob(img).then(function(blob){
    var name = imageElementName(img);
    var href = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = href;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(href); }, 5000);
    return name;
  });
}
/**
 * 复制正文里的图片到剪贴板。浏览器不支持图片剪贴板时退回复制图片地址。
 * 返回 "image" 表示复制的是图片，"url" 表示复制的是地址。
 */
function copyImageElement(img){
  var url = imageElementUrl(img);
  return imageElementBlob(img).then(imageBlobAsPng).then(function(blob){
    if(!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === "undefined")
      throw new Error("NO_IMAGE_CLIPBOARD");
    return navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  }).then(function(){ return "image"; }, function(err){
    if(err && err.message === "NO_IMAGE_CLIPBOARD"){
      if(!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("当前浏览器不支持复制图片");
      return navigator.clipboard.writeText(url).then(function(){ return "url"; });
    }
    throw err;
  });
}

export { openAttPreview, closeAttPreview, previewable, kindOf, localPreviewable, openImageElementPreview,
  downloadImageElement, copyImageElement };
