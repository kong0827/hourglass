/* 粘贴内容里的 SVG 图标栅格化（飞书 / 网页复制 / data:image/svg+xml）：
   编辑器图片白名单不收 svg，清洗前先画进 canvas 转 PNG data URL，后续走图片附件上传通道。
   只在粘贴内容含 SVG 时按需动态加载，不进首屏静态闭包。 */
function svgIconSize(svg){
  function dim(value){
    var m = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i.exec(String(value || ""));
    return m ? Math.round(parseFloat(m[1])) : 0;
  }
  var w = dim(svg.getAttribute("width"));
  var h = dim(svg.getAttribute("height"));
  var style = String(svg.getAttribute("style") || "");
  if(!w){
    var mw = /(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?)px/i.exec(style);
    if(mw) w = Math.round(parseFloat(mw[1]));
  }
  if(!h){
    var mh = /(?:^|;)\s*height\s*:\s*(\d+(?:\.\d+)?)px/i.exec(style);
    if(mh) h = Math.round(parseFloat(mh[1]));
  }
  var vb = /^\s*(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)\s*$/.exec(String(svg.getAttribute("viewBox") || ""));
  if((!w || !h) && vb){
    var vw = parseFloat(vb[3]), vh = parseFloat(vb[4]);
    if(vw > 0 && vh > 0){
      if(!w && !h){ w = Math.round(vw); h = Math.round(vh); }
      else if(!w) w = Math.round(h * vw / vh);
      else if(!h) h = Math.round(w * vh / vw);
    }
  }
  if(!(w > 0) && !(h > 0)){ w = 16; h = 16; }
  if(!(w > 0)) w = Math.round(h);
  if(!(h > 0)) h = Math.round(w);
  return { width: Math.max(8, Math.min(512, w)), height: Math.max(8, Math.min(512, h)) };
}
function cleanSvgForRaster(svg){
  var clone = svg.cloneNode(true);
  var drop = "script,foreignObject,iframe,object,embed,image,animate,animateMotion,animateTransform,set,handler";
  Array.prototype.slice.call(clone.querySelectorAll(drop)).forEach(function(el){
    if(el.parentNode) el.parentNode.removeChild(el);
  });
  Array.prototype.slice.call(clone.querySelectorAll("*")).forEach(function(el){
    Array.prototype.slice.call(el.attributes).forEach(function(attr){
      var name = attr.name.toLowerCase();
      if(name.indexOf("on") === 0){
        el.removeAttribute(attr.name);
        return;
      }
      if(name === "href" || name === "xlink:href"){
        var v = String(attr.value || "").trim();
        if(v.charAt(0) !== "#") el.removeAttribute(attr.name);
        return;
      }
      if(name === "style" && /url\s*\(/i.test(String(attr.value || ""))) el.removeAttribute(attr.name);
    });
  });
  if(!clone.getAttribute("xmlns")) clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  try{ return new XMLSerializer().serializeToString(clone); }catch(e){ return ""; }
}
function rasterizeSvgIcon(svg, width, height, singleScale){
  return new Promise(function(resolve){
    var text = cleanSvgForRaster(svg);
    if(!text){ resolve(""); return; }
    var img = new Image();
    var settled = false;
    var timer = setTimeout(function(){ if(settled) return; settled = true; resolve(""); }, 1200);
    img.onload = function(){
      if(settled) return;
      settled = true;
      clearTimeout(timer);
      try{
        var scale = singleScale ? 1 : Math.min(2, Math.max(1, Math.ceil(window.devicePixelRatio || 1)));
        if(width * scale > 1024 || height * scale > 1024) scale = Math.min(1024 / width, 1024 / height);
        scale = Math.max(1, scale);
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        var ctx = canvas.getContext("2d");
        if(!ctx){ resolve(""); return; }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/png"));
      }catch(e){ resolve(""); }
    };
    img.onerror = function(){ if(settled) return; settled = true; clearTimeout(timer); resolve(""); };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text);
  });
}
function svgDataUrlMarkup(url){
  var m = /^data:image\/svg\+xml([^,]*),(.*)$/i.exec(String(url || "").trim());
  if(!m) return "";
  try{
    if(/;base64/i.test(m[1] || "")){
      var bin = atob(String(m[2] || "").replace(/\s+/g, ""));
      var bytes = new Uint8Array(bin.length);
      for(var i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      if(typeof TextDecoder === "function") return new TextDecoder("utf-8").decode(bytes);
      return bin;
    }
    return decodeURIComponent(m[2] || "");
  }catch(e){ return ""; }
}
/* 行内图标在 Markdown 里拿不到宽高属性，只能按 1x 栅格，自然尺寸才和原图标一致 */
function svgNodeInlineContext(node){
  if(node.closest && node.closest("a")) return true;
  var block = node.closest ? node.closest("p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,pre") : null;
  if(!block) return false;
  if(block.querySelectorAll("img,svg").length > 1) return true;
  var clone = block.cloneNode(true);
  Array.prototype.slice.call(clone.querySelectorAll("img,svg")).forEach(function(x){
    if(x.parentNode) x.parentNode.removeChild(x);
  });
  if(String(clone.textContent || "").replace(/[\s\u00a0\u200b]+/g, "") !== "") return true;
  return false;
}
export async function rasterizePastedSvgs(box, imageSize){
  /* <img src="data:image/svg+xml,...">：同样是矢量图标，编辑器图片白名单不收 svg，先栅格成 PNG */
  var svgImgs = Array.prototype.slice.call(box.querySelectorAll("img")).filter(function(img){
    return /^\s*data:image\/svg\+xml/i.test(String(img.getAttribute("src") || ""));
  });
  for(var s = 0; s < svgImgs.length && s < 40; s += 1){
    var iconImg = svgImgs[s];
    if(!iconImg.parentNode) continue;
    var markup = svgDataUrlMarkup(iconImg.getAttribute("src"));
    var parsed = null;
    try{
      parsed = markup ? new DOMParser().parseFromString(markup, "image/svg+xml").documentElement : null;
    }catch(e){ parsed = null; }
    var iconData = "";
    var iconSize = imageSize(iconImg);
    if(parsed && parsed.nodeName && parsed.nodeName.toLowerCase() === "svg"){
      var boxSize = svgIconSize(parsed);
      if(!iconSize.width) iconSize.width = boxSize.width;
      if(!iconSize.height) iconSize.height = boxSize.height;
      iconData = await rasterizeSvgIcon(parsed, iconSize.width, iconSize.height, svgNodeInlineContext(iconImg));
    }
    if(!iconImg.parentNode) continue;
    if(!iconData){ iconImg.parentNode.removeChild(iconImg); continue; }
    iconImg.setAttribute("src", iconData);
    if(!iconImg.getAttribute("width")) iconImg.setAttribute("width", String(iconSize.width));
    if(!iconImg.getAttribute("height")) iconImg.setAttribute("height", String(iconSize.height));
  }
  var svgs = Array.prototype.slice.call(box.querySelectorAll("svg")).filter(function(svg){
    return !(svg.parentElement && svg.parentElement.closest && svg.parentElement.closest("svg"));
  });
  if(!svgs.length) return;
  for(var i = 0; i < svgs.length && i < 40; i += 1){
    var svg = svgs[i];
    if(!svg.parentNode) continue;
    var size = svgIconSize(svg);
    var dataUrl = await rasterizeSvgIcon(svg, size.width, size.height, svgNodeInlineContext(svg));
    if(!svg.parentNode) continue;
    if(!dataUrl){ svg.parentNode.removeChild(svg); continue; }
    var img = svg.ownerDocument.createElement("img");
    img.setAttribute("src", dataUrl);
    img.setAttribute("width", String(size.width));
    img.setAttribute("height", String(size.height));
    img.setAttribute("alt", "");
    svg.parentNode.replaceChild(img, svg);
  }
}
