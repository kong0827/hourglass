/* lib/doc-markdown · 文档 HTML → Markdown（阅读页与编辑页导出共用） */

var turndownPromise = null;

function loadTurndown(){
  if(window.TurndownService && window.turndownPluginGfm) return Promise.resolve();
  if(turndownPromise) return turndownPromise;
  var loadScript = function(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(); };
      s.onerror = function(){ reject(new Error("Markdown 导出组件加载失败")); };
      document.head.appendChild(s);
    });
  };
  turndownPromise = loadScript("vendor/markdown/turndown.js")
    .then(function(){ return loadScript("vendor/markdown/turndown-plugin-gfm.js"); })
    .catch(function(ex){ turndownPromise = null; throw ex; });
  return turndownPromise;
}

/* 转换前的 DOM 归一化：
   1) 站内相对地址补成绝对地址，导出的 .md 离开系统后图片 / 附件链接仍可定位（需登录）；
   2) GFM 表格规则只认 THEAD / TH 或首行全为 TH 的表头，Univer 与 Word 的表格通常没有，
      把首行单元格复制成 TH 并包进 THEAD，否则整张表会原样留下 HTML；
   3) 代码语言挂在 <pre> 上，Turndown 读的是 <code>，把 class 补到 <code> 才能输出 ```js。 */
function normalizeExportHtml(html){
  var box = document.createElement("div");
  box.innerHTML = String(html || "");
  var origin = location.origin || "";
  var absolutize = function(el, attr){
    var v = el.getAttribute(attr) || "";
    if(/^\/(?!\/)/.test(v)) el.setAttribute(attr, origin + v);
  };
  box.querySelectorAll("img[src]").forEach(function(el){ absolutize(el, "src"); });
  box.querySelectorAll("a[href]").forEach(function(el){ absolutize(el, "href"); });
  box.querySelectorAll("table").forEach(function(table){
    var first = table.querySelector("tr");
    if(!first || first.querySelector("th")) return;
    var tr = document.createElement("tr");
    Array.prototype.forEach.call(first.children, function(cell){
      var th = document.createElement("th");
      th.innerHTML = cell.innerHTML;
      var align = cell.getAttribute("align");
      if(align) th.setAttribute("align", align);
      tr.appendChild(th);
    });
    var thead = document.createElement("thead");
    thead.appendChild(tr);
    if(first.parentNode) first.parentNode.removeChild(first);
    table.insertBefore(thead, table.firstChild);
  });
  box.querySelectorAll("pre > code").forEach(function(code){
    var pre = code.parentNode;
    if(!/\blanguage-/.test(code.className) && /\blanguage-/.test(pre.className)){
      code.className = pre.className;
    }
  });
  return box.innerHTML;
}

/* 富文本样式（颜色、字号、高亮、合并单元格）无法用 Markdown 表达，按内容降级 */
export function htmlToMarkdown(html){
  return loadTurndown().then(function(){
    var td = new window.TurndownService({
      headingStyle: "atx",
      hr: "---",
      bulletListMarker: "-",
      codeBlockStyle: "fenced",
      fence: "```",
      emDelimiter: "*",
      strongDelimiter: "**",
      linkStyle: "inlined"
    });
    window.turndownPluginGfm.gfm(td);
    /* gfm 插件自带单波浪线删除线，多数渲染器按 GFM 规范需要 ~~ */
    td.addRule("strikethrough", {
      filter: ["del", "s", "strike"],
      replacement: function(content){ return "~~" + content + "~~"; }
    });
    td.addRule("underline", {
      filter: "u",
      replacement: function(content){ return "<u>" + content + "</u>"; }
    });
    var md = td.turndown(normalizeExportHtml(html));
    return md.replace(/\n{3,}/g, "\n\n").trim() + "\n";
  });
}
