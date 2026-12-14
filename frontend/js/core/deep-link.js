import { UI } from "./ui.js";

/* 全站深链的统一入口：基址按当前页面推导，hash 只拼视图与参数 */
export function deepLinkBase(){
  if(window.location.protocol === "file:") return String(window.location.href).split("#")[0];
  return window.location.origin + window.location.pathname;
}

export function deepLinkHash(view, params){
  var q = [];
  var o = params || {};
  Object.keys(o).forEach(function(k){
    var v = o[k];
    if(v === undefined || v === null || v === "") return;
    q.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(v)));
  });
  return "#/" + view + (q.length ? "?" + q.join("&") : "");
}

export function deepLink(view, params){
  return deepLinkBase() + deepLinkHash(view, params);
}

export function copyDeepLink(url, okMsg){
  if(!url) return false;
  UI.copyText(url, okMsg || "已复制链接", "复制失败，请手动复制");
  return true;
}
