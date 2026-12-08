/* Univer 0.9.0 ribbon「更多」浮层的运行时修补（不改 vendor 原文件，升级 vendor 后特征消失即自动回退）。
   原实现用隐藏分组数组的引用比较记录展开状态（p = 当时的数组 === 当前数组），
   ribbon 任何一次重排（窗口/字体/滚动条引起重新测量）都会重建数组，面板在打开后自动收起。
   这里把判断换成稳定布尔值，只有真正的关闭动作（点外部 / Esc / 分组不再溢出）才收起。 */
var uiUrlPromise = null;

export function uiScriptUrl(base){
  if(uiUrlPromise) return uiUrlPromise;
  var url = base + "ui.js";
  uiUrlPromise = fetch(url, { credentials: "same-origin" }).then(function(res){
    if(!res.ok) throw new Error("ui 源码加载失败");
    return res.text();
  }).then(function(src){
    var patched = src.replace("p=d===e", "p=!!d&&e.length>0");
    if(patched === src) return url;
    window.__hgRibbonOverflowPatched = true;
    return URL.createObjectURL(new Blob([patched], { type: "text/javascript" }));
  }).catch(function(){ return url; });
  return uiUrlPromise;
}
