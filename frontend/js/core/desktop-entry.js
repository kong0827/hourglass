/* core/desktop-entry · 右下角「桌面悬浮条」下载入口
   悬浮条是本机运行的 Windows 小工具（HourglassDock.exe），不能随网页下发，
   这里只负责提供下载与两句使用说明。位置在 AI 助手按钮左侧，避开抽屉/弹窗层级；
   胶囊右上有直接关闭角标，面板里也有「隐藏 30 天」；隐藏只记 30 天，
   避免用户误点后再也找不到入口。 */

var HIDE_KEY = "ds.desktopEntry.hiddenAt";
var HIDE_DAYS = 30;
var EXE_HREF = "download/HourglassDock.exe";

var ICON =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M10 3.6v8"/><path d="m6.6 8.7 3.4 3.4 3.4-3.4"/>' +
  '<path d="M4.2 14.6v.7c0 .8.6 1.4 1.4 1.4h8.8c.8 0 1.4-.6 1.4-1.4v-.7"/></svg>';

function hiddenNow(){
  var at = 0;
  try{ at = parseInt(localStorage.getItem(HIDE_KEY) || "0", 10) || 0; }catch(e){ at = 0; }
  return at > 0 && Date.now() - at < HIDE_DAYS * 86400000;
}

export function initDesktopEntry(){
  if(hiddenNow()) return;
  if(document.getElementById("desktopEntry")) return;

  var wrap = document.createElement("div");
  wrap.id = "desktopEntry";
  wrap.className = "de-float";
  wrap.innerHTML =
    '<div class="de-chip-wrap">' +
      '<button type="button" class="de-chip" id="deChip" aria-expanded="false" ' +
        'aria-controls="dePanel" title="下载桌面悬浮条（Windows）">' +
        ICON + '<span>桌面悬浮条</span></button>' +
      '<button type="button" class="de-x-badge" id="deChipHide" title="隐藏 30 天" ' +
        'aria-label="隐藏桌面悬浮条入口 30 天">' +
        '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" ' +
        'stroke-linecap="round" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8"/></svg></button>' +
    '</div>' +
    '<div class="de-panel" id="dePanel" role="dialog" aria-label="桌面悬浮条" hidden>' +
      '<div class="de-head"><strong>桌面悬浮条</strong>' +
        '<button type="button" class="de-x" id="dePanelClose" aria-label="关闭">' +
          '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" ' +
          'stroke-linecap="round" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8"/></svg>' +
        '</button></div>' +
      '<p class="de-desc">在屏幕右侧贴边常驻，点一下直接打开沙漏；独立于浏览器，关掉网页也还在。</p>' +
      '<a class="de-dl" id="deDownload" href="' + EXE_HREF + '" download>' +
        '<span>下载 Windows 版</span><span class="de-size">约 1MB · 免安装</span></a>' +
      '<ul class="de-tips">' +
        '<li>首次运行按提示点「更多信息 → 仍要运行」。</li>' +
        '<li>浏览器提示「不常见文件」时点「保留」；右键悬浮条可勾「开机自启」。</li>' +
      '</ul>' +
      '<button type="button" class="de-hide" id="deHide">隐藏 30 天</button>' +
    '</div>';
  document.body.appendChild(wrap);

  var chip = wrap.querySelector("#deChip");
  var panel = wrap.querySelector("#dePanel");
  var closeBtn = wrap.querySelector("#dePanelClose");
  var hideBadge = wrap.querySelector("#deChipHide");

  function setOpen(open){
    panel.hidden = !open;
    chip.setAttribute("aria-expanded", String(open));
  }
  function isOpen(){ return !panel.hidden; }

  chip.addEventListener("click", function(){ setOpen(!isOpen()); });
  closeBtn.addEventListener("click", function(){ setOpen(false); chip.focus(); });
  /* 胶囊角标直接隐藏，与面板里「隐藏 30 天」同一份记忆；不用先开面板 */
  hideBadge.addEventListener("click", function(){
    try{ localStorage.setItem(HIDE_KEY, String(Date.now())); }catch(e){ /* 受限环境：只隐藏本次会话 */ }
    wrap.remove();
  });

  wrap.querySelector("#deHide").addEventListener("click", function(){
    try{ localStorage.setItem(HIDE_KEY, String(Date.now())); }catch(e){ /* 受限环境：只隐藏本次会话 */ }
    wrap.remove();
  });

  document.addEventListener("click", function(e){
    if(isOpen() && !wrap.contains(e.target)) setOpen(false);
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && isOpen()){ setOpen(false); chip.focus(); }
  });
  window.addEventListener("hashchange", function(){ setOpen(false); });
}
