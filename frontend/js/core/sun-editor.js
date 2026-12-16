import { API } from "./api.js";
import { normalizeRichHtmlForEditor } from "../lib/doc-markdown.js";

let libraryPromise = null;
const BUTTON_ALIASES = {
  formatBlock: "blockStyle",
  hiliteColor: "backgroundColor",
  horizontalRule: "hr",
  list_numbered: "list_numbered",
  list_bulleted: "list_bulleted"
};
const PLUGIN_NAMES = [
  "blockquote", "codeBlock", "list_bulleted", "list_numbered",
  "align", "font", "fontColor", "backgroundColor", "hr", "list", "table",
  "blockStyle", "lineHeight", "link", "image", "fontSize"
];
const imageUploadCallbacks = new WeakMap();
let purifyPromise = null;

/* 富文本入库前服务端已清洗，但历史数据可能仍带脚本/事件属性；
   编辑器 setContents 前必须再过一遍 DOMPurify，与只读渲染同口径 */
export function loadPurify() {
  if (window.DOMPurify) return Promise.resolve();
  if (purifyPromise) return purifyPromise;
  const tag = document.createElement("script");
  tag.src = API.appBase + "/vendor/markdown/purify.min.js";
  purifyPromise = inject(tag).catch(function(error) {
    purifyPromise = null;
    throw error;
  });
  return purifyPromise;
}

export function sanitizeEditorHTML(html) {
  if (!window.DOMPurify) return html;
  return window.DOMPurify.sanitize(html, {
    ADD_ATTR: ["contenteditable"],
    /* 站内文档引用 hgdoc:// 不在 DOMPurify 默认协议白名单里，与阅读端同口径放行 */
    ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|hgdoc|mailto|tel|callto|sms|cid|xmpp):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i
  });
}

/* 编辑器加载失败降级为纯文本编辑时用：HTML 转回可读文本，保留段落换行 */
export function editorFallbackText(value) {
  const text = value == null ? "" : String(value);
  if (!/<[a-z][\s\S]*>/i.test(text)) return text;
  const prepared = text.replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|pre)>/gi, "\n");
  const parsed = new DOMParser().parseFromString(prepared, "text/html");
  return (parsed.body.textContent || "").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

function editorEditable($) {
  const provider = $ && $.contextProvider;
  const frame = provider && provider.frameContext;
  if (frame && typeof frame.get === "function") return frame.get("wysiwyg");
  const context = provider && provider.context;
  return context && typeof context.get === "function" ? context.get("wysiwyg") : context && context.wysiwyg;
}

function inject(tag) {
  return new Promise(function(resolve, reject) {
    tag.onload = resolve;
    tag.onerror = function() {
      tag.remove();
      reject(new Error("富文本编辑器资源加载失败，请检查网络后重试"));
    };
    document.head.appendChild(tag);
  });
}

export function loadSunEditor() {
  if (window.SUNEDITOR && window.SUNEDITOR_LANG && window.SUNEDITOR_LANG.zh_cn) return Promise.resolve();
  if (libraryPromise) return libraryPromise;
  libraryPromise = Promise.resolve().then(function() {
    if (window.SUNEDITOR) return;
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = API.appBase + "/vendor/suneditor/suneditor.min.css";
    return inject(css).then(function() {
      const script = document.createElement("script");
      script.src = API.appBase + "/vendor/suneditor/suneditor.min.js";
      return inject(script);
    });
  }).then(function() {
    /* 清洗库与编辑器绑定加载：任一失败都走降级，绝不把未清洗 HTML 直插编辑器 */
    return loadPurify();
  }).then(function() {
    if (window.SUNEDITOR_LANG && window.SUNEDITOR_LANG.zh_cn) return;
    const lang = document.createElement("script");
    lang.src = API.appBase + "/vendor/suneditor/lang/zh_cn.js";
    return inject(lang);
  }).catch(function(error) {
    libraryPromise = null;
    throw error;
  });
  return libraryPromise;
}

function normalizeButtons(buttonList) {
  return buttonList.map(function(group) {
    return group.map(function(name) { return BUTTON_ALIASES[name] || name; });
  });
}

export function imageUploadResult($, info, result) {
  const images = result && result.result || [];
  images.forEach(function(image, index) {
    const plugin = $.plugins.image;
    if (!plugin || typeof plugin.create !== "function") return;
    plugin.create(
      image.url,
      info.anchor || null,
      info.inputWidth || "",
      info.inputHeight || "",
      info.align || "left",
      { name: image.name || "image", size: image.size || 0 },
      info.alt || "",
      index === images.length - 1
    );
  });
  const callback = imageUploadCallbacks.get($);
  const editable = editorEditable($);
  if (!callback || !editable) return;
  images.forEach(function(image) {
    const target = Array.from(editable.querySelectorAll("img")).find(function(img) {
      return img.getAttribute("src") === image.url;
    });
    if (target) callback(target);
  });
}

function imageDimension(value) {
  const text = String(value || "").trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) return text + "px";
  return /^\d+(?:\.\d+)?(?:px|%)$/.test(text) ? text : "";
}

function legacyImageSize(img) {
  const attributes = [img.getAttribute("data-se-size"), img.getAttribute("data-size")];
  for (let i = 0; i < attributes.length; i++) {
    const parts = String(attributes[i] || "").split(",");
    const width = imageDimension(parts[0]);
    const height = imageDimension(parts[1]);
    if (width || height) return { width: width, height: height };
  }
  return {
    width: imageDimension(img.style.width) || imageDimension(img.getAttribute("width")),
    height: imageDimension(img.style.height) || imageDimension(img.getAttribute("height"))
  };
}

export function normalizeLegacyImages(html) {
  const parsed = new DOMParser().parseFromString(html || "", "text/html");
  parsed.querySelectorAll("img").forEach(function(img) {
    const size = legacyImageSize(img);
    if (size.width || size.height) {
      img.setAttribute("data-se-size", size.width + "," + size.height);
      img.setAttribute("data-size", size.width + "," + size.height);
      if (size.width) img.style.width = size.width;
      if (size.height) img.style.height = size.height;
    }

    let container = img.closest(".se-component");
    if (!container || !container.classList.contains("se-image-container")) {
      container = parsed.createElement("div");
      container.className = "se-component se-image-container __se__float-none";
      img.replaceWith(container);
    }
    container.classList.remove("se-component-selected", "se-figure-selected");

    let figure = Array.from(container.children).find(function(child) {
      return child.tagName === "FIGURE";
    });
    if (!figure) {
      figure = parsed.createElement("figure");
      container.insertBefore(figure, container.firstChild);
    }
    if (img.parentNode !== figure) figure.appendChild(img);
  });
  return parsed.body.innerHTML;
}

function syncLegacyImageSizes(html) {
  const parsed = new DOMParser().parseFromString(html || "", "text/html");
  parsed.querySelectorAll("img[data-se-size]").forEach(function(img) {
    img.setAttribute("data-size", img.getAttribute("data-se-size"));
  });
  return parsed.body.innerHTML;
}

function prepareEditorHTML(html) {
  return normalizeLegacyImages(sanitizeEditorHTML(normalizeRichHtmlForEditor(html)));
}

/* SunEditor 的 html.set 会对内容强制 clean，把外部富文本的行内样式洗掉；
   样式已由 normalizeRichHtmlForEditor 归一，这里按 set 的副作用顺序直接落 DOM */
function applyEditorContent(editor, html) {
  const $ = editor.$;
  const editable = editorEditable($);
  if (!editable || !$.ui || typeof $.ui.offCurrentController !== "function" ||
      !$.selection || typeof $.selection.removeRange !== "function") {
    $.html.set(html);
    return;
  }
  const frame = $.frameContext;
  if (frame && typeof frame.get === "function" && frame.get("isCodeView") &&
      $.viewer && typeof $.viewer._setCodeView === "function" &&
      $.html && typeof $.html._convertToCode === "function") {
    $.ui.offCurrentController();
    $.selection.removeRange();
    $.viewer._setCodeView($.html._convertToCode(html, false));
    return;
  }
  $.ui.offCurrentController();
  $.selection.removeRange();
  editable.innerHTML = html;
  if ($.pluginManager && typeof $.pluginManager.resetFileInfo === "function") {
    $.pluginManager.resetFileInfo();
  }
  if ($.history && typeof $.history.push === "function") $.history.push(false);
}

function pasteHTMLFromEvent(event) {
  const clipboard = event && event.clipboardData;
  if (!clipboard || typeof clipboard.getData !== "function") return "";
  let html = "";
  try { html = clipboard.getData("text/html") || ""; } catch (error) { return ""; }
  return /<[a-z][\s\S]*>/i.test(html) ? html : "";
}

function normalizedPasteFromEvent(event) {
  const html = pasteHTMLFromEvent(event);
  if (!html) return undefined;
  try {
    return prepareEditorHTML(html);
  } catch (error) {
    return undefined;
  }
}

export function createSunEditor(target, options) {
  const plugins = {};
  PLUGIN_NAMES.forEach(function(name) {
    const plugin = window.SUNEDITOR.plugins && window.SUNEDITOR.plugins[name];
    if (plugin) plugins[name] = plugin;
  });
  const next = Object.assign({}, options, {
    lang: window.SUNEDITOR_LANG.zh_cn,
    plugins: plugins,
    buttonList: normalizeButtons(options.buttonList || []),
    mode: "classic",
    height: "auto",
    resizingBar: false,
    statusbar: false,
    charCounter: false,
    v2Migration: true,
    image: Object.assign({}, options.image, {
      canResize: true,
      showHeightInput: true,
      uploadSizeLimit: 3 * 1024 * 1024
    }),
    blockStyle: Object.assign({}, options.blockStyle, options.formats ? { items: options.formats } : {}),
    events: Object.assign({}, options.events)
  });
  delete next.formats;
  delete next.showPathLabel;
  delete next.imageUploadSizeLimit;

  const editorTarget = typeof target === "string" && !/^[#.[]/.test(target) ? "#" + target : target;
  const editor = window.SUNEDITOR.create(editorTarget, next);
  const root = typeof editorTarget === "string" ? document.querySelector(editorTarget)
    : target && target.querySelector ? target.querySelector(".sun-editor") : null;
  const getEditable = function() {
    return root && root.querySelector(".sun-editor-editable") || editorEditable(editor.$) || null;
  };
  const getFrame = function() { return getEditable(); };

  Object.defineProperties(editor, {
    setContents: { value: function(html) {
      const parsed = new DOMParser().parseFromString(html || "", "text/html");
      const headStyles = Array.prototype.slice.call(parsed.head.querySelectorAll("style")).map(function(el) {
        return el.outerHTML;
      }).join("");
      const frame = parsed.body.firstElementChild;
      const content = frame && frame.classList.contains("sun-editor-editable") ? frame.innerHTML : parsed.body.innerHTML;
      applyEditorContent(editor, prepareEditorHTML(headStyles + content));
    } },
    getContents: { value: function(withFrame) {
      const html = withFrame ? editor.$.html.get({ withFrame: true }) : editor.$.html.get();
      return syncLegacyImageSizes(html);
    } },
    insertHTML: { value: function(html) {
      editor.$.html.insert(prepareEditorHTML(html), { skipCleaning: true });
    } },
    getText: { value: function() {
      const editable = getEditable();
      return editable ? editable.textContent || "" : "";
    } },
    disable: { value: function() { editor.$.ui.disable(); } },
    enable: { value: function() { editor.$.ui.enable(); } },
    core: { value: {
      get context() { return { element: { wysiwyg: getEditable(), wysiwygFrame: null } }; },
      getFrameElement: getFrame,
      setRange: function(startCon, startOff, endCon, endOff) {
        return editor.$.selection.setRange(startCon, startOff, endCon, endOff);
      }
    } }
  });
  return editor;
}

export function bindEditorEvents(editor, handlers) {
  handlers = handlers || {};
  Object.keys(handlers).forEach(function(name) {
    let handler = handlers[name];
    if (name === "onPaste") return;
    if (name === "onImageUploadBefore") {
      handler = function(params) {
        if (!params || !params.info) return false;
        return handlers.onImageUploadBefore(params.info, params.handler, editor.$);
      };
    } else if (name === "onImageUpload") {
      imageUploadCallbacks.set(editor.$, handlers.onImageUpload);
      handler = function(params) {
        (params && params.infoList || []).forEach(function(info) {
          if (info.element) handlers.onImageUpload(info.element);
        });
      };
    }
    if (name === "onImageUpload") editor.events.onFileManagerAction = handler;
    else editor.events[name] = handler;
  });
  /* 粘贴的 HTML 先过富样式归一：调用方返回字符串（如纯文本偏好）优先，否则归一后的 HTML 覆盖 SunEditor 清洗结果 */
  editor.events.onPaste = function(params) {
    const event = params && params.event ? params.event : params;
    if (typeof handlers.onPaste !== "function") return normalizedPasteFromEvent(event);
    const custom = handlers.onPaste(event);
    if (custom && typeof custom.then === "function") {
      return custom.then(function(result) {
        if (result === false) return false;
        if (typeof result === "string") return result;
        return normalizedPasteFromEvent(event);
      });
    }
    if (custom === false) return false;
    if (typeof custom === "string") return custom;
    return normalizedPasteFromEvent(event);
  };
}
