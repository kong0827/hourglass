/* core/app-limits · 运行时限制：登录后从 /api/meta 取一次，前端不再写死 10MB / 30 天。
 *
 * 默认值与后端 AppLimits 保持一致，接口失败时回退默认值，功能不因 meta 失败而不可用。
 * 静态模板里的占位用 data-file-max / data-file-max-title 标记，load 后统一改写。
 */
import { API } from "./api.js";

export var APP_LIMITS = {
  uploadMaxBytes: 10 * 1024 * 1024,
  uploadMaxFiles: 20,
  commentMaxFiles: 5,
  attachAllowedExt: ["jpg", "jpeg", "png", "gif", "webp", "pdf", "txt", "md", "html", "htm", "zip",
    "xlsx", "doc", "docx", "xls", "ppt", "pptx"],
  trashRetainDays: 30
};

var loading = null;

function positiveInt(v) {
  var n = Number(v);
  return isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function loadAppLimits() {
  if (loading) return loading;
  loading = API.get("/api/meta").then(function (m) {
    var up = m && m.upload;
    if (up) {
      if (positiveInt(up.maxBytes)) APP_LIMITS.uploadMaxBytes = positiveInt(up.maxBytes);
      if (positiveInt(up.maxFiles)) APP_LIMITS.uploadMaxFiles = positiveInt(up.maxFiles);
      if (positiveInt(up.commentMaxFiles)) APP_LIMITS.commentMaxFiles = positiveInt(up.commentMaxFiles);
      if (Array.isArray(up.allowedExt) && up.allowedExt.length) {
        APP_LIMITS.attachAllowedExt = up.allowedExt.map(function (e) {
          return String(e || "").toLowerCase().replace(/^\./, "");
        }).filter(Boolean);
      }
    }
    if (m && m.trash && positiveInt(m.trash.retainDays)) {
      APP_LIMITS.trashRetainDays = positiveInt(m.trash.retainDays);
    }
    applyDynamicLabels();
    return APP_LIMITS;
  }).catch(function () {
    return APP_LIMITS;
  });
  return loading;
}

export function fmtBytes(n) {
  if (!n && n !== 0) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}

/** 与后端 AppLimits.sizeLabel 一致：10MB / 12.5MB / 512KB / 123B（无空格） */
export function sizeLabel(n) {
  return fmtBytes(n).replace(/\.0 /, " ").replace(/\s+/g, "");
}

/** 文件上限的可读标签，如 10MB */
export function maxSizeLabel() {
  return sizeLabel(APP_LIMITS.uploadMaxBytes);
}

/** input[accept] 用的扩展名列表 */
export function attachmentAccept() {
  return APP_LIMITS.attachAllowedExt.map(function (e) { return "." + e; }).join(",");
}

/** 把静态模板里的 10MB / 30 天占位改成当前配置值 */
export function applyDynamicLabels(root) {
  var scope = root || document;
  var size = maxSizeLabel();
  var days = APP_LIMITS.trashRetainDays;
  var nodes = scope.querySelectorAll("[data-file-max]");
  for (var i = 0; i < nodes.length; i++) nodes[i].textContent = size;
  var typeNodes = scope.querySelectorAll("[data-file-types]");
  for (var t = 0; t < typeNodes.length; t++) {
    typeNodes[t].textContent = APP_LIMITS.attachAllowedExt.join("/");
  }
  var titled = scope.querySelectorAll("[data-file-max-title]");
  for (var j = 0; j < titled.length; j++) {
    titled[j].title = String(titled[j].getAttribute("data-file-max-title") || "")
      .replace("{size}", size);
  }
  var dayNodes = scope.querySelectorAll("[data-trash-days]");
  for (var k = 0; k < dayNodes.length; k++) dayNodes[k].textContent = days;
  var dayTexts = scope.querySelectorAll("[data-trash-days-text]");
  for (var d = 0; d < dayTexts.length; d++) {
    dayTexts[d].textContent = String(dayTexts[d].getAttribute("data-trash-days-text") || "")
      .replace("{days}", days);
  }
  var dayTitles = scope.querySelectorAll("[data-trash-days-title]");
  for (var e = 0; e < dayTitles.length; e++) {
    dayTitles[e].title = String(dayTitles[e].getAttribute("data-trash-days-title") || "")
      .replace("{days}", days);
  }
  var accepts = scope.querySelectorAll("[data-attach-accept]");
  for (var a = 0; a < accepts.length; a++) accepts[a].setAttribute("accept", attachmentAccept());
}