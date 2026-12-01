/* core/emoji-kit · 富文本工具条表情按钮
   SunEditor 2.47 没有内置 emoji 命令：这里在工具条里插一个自定义按钮，
   弹出常用表情面板，选中后插到当前光标处（保留撤销栈）。 */

const EMOJIS = [
  "😀", "😄", "😁", "😆", "😅", "😂", "🙂", "😉", "😍", "😘",
  "😎", "🤔", "😐", "😴", "😭", "😤", "😡", "👍", "👎", "👏",
  "🙏", "💪", "👌", "✌️", "🎉", "🔥", "💡", "✅", "❌", "⚠️",
  "⭐", "❤️", "💯", "🚀", "📌", "📝", "⏰", "🔍", "📎", "🎯"
];

const SMILE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="5.9" cy="6.5" r=".9"/><circle cx="10.1" cy="6.5" r=".9"/><path d="M5.3 9.3c.7 1.2 1.6 1.8 2.7 1.8s2-.6 2.7-1.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
const PANEL_W = 268;

let panel = null, panelRoot = null, savedRange = null, savedEditable = null;

function closePanel(){
  if(panel) panel.remove();
  panel = null;
  panelRoot = null;
  savedRange = null;
  savedEditable = null;
  document.removeEventListener("mousedown", onDocDown, true);
  document.removeEventListener("keydown", onDocKey, true);
  window.removeEventListener("scroll", closePanel, true);
}

function onDocDown(e){
  if(panel && !panel.contains(e.target)) closePanel();
}

function onDocKey(e){
  if(e.key === "Escape") closePanel();
}

function insertEmoji(ch, editor){
  const editable = savedEditable;
  let inserted = false;
  if(editable){
    editable.focus();
    const sel = window.getSelection();
    if(savedRange && editable.contains(savedRange.commonAncestorContainer)){
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }
    try{ inserted = document.execCommand("insertText", false, ch); }catch(e){ inserted = false; }
  }
  if(!inserted && editor && editor.insertHTML) editor.insertHTML(ch);
}

function buildPanel(editor){
  const el = document.createElement("div");
  el.className = "se-emoji-panel";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "插入表情");
  const grid = document.createElement("div");
  grid.className = "se-emoji-grid";
  EMOJIS.forEach(function(ch){
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = ch;
    b.setAttribute("aria-label", ch);
    /* 面板按钮按下时不抢编辑器焦点，否则选区丢失 */
    b.addEventListener("mousedown", function(e){ e.preventDefault(); });
    b.addEventListener("click", function(){
      insertEmoji(ch, editor);
      closePanel();
    });
    grid.appendChild(b);
  });
  el.appendChild(grid);
  return el;
}

function togglePanel(btn, root, editor){
  if(panel && panelRoot === root){ closePanel(); return; }
  closePanel();
  savedEditable = root.querySelector(".sun-editor-editable");
  const sel = window.getSelection();
  savedRange = (savedEditable && sel && sel.rangeCount && savedEditable.contains(sel.getRangeAt(0).commonAncestorContainer))
    ? sel.getRangeAt(0).cloneRange()
    : null;

  panel = buildPanel(editor);
  panelRoot = root;
  document.body.appendChild(panel);

  const r = btn.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.left, window.innerWidth - PANEL_W - 8));
  let top = r.bottom + 6;
  panel.style.left = left + "px";
  panel.style.top = top + "px";
  const ph = panel.offsetHeight;
  if(top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
  panel.style.top = top + "px";

  document.addEventListener("mousedown", onDocDown, true);
  document.addEventListener("keydown", onDocKey, true);
  /* 面板用 fixed 定位，滚动后会漂开，直接收起 */
  window.addEventListener("scroll", closePanel, true);
}

/* SUNEDITOR.create(host) 之后原始 textarea 保留在 .sun-editor 之前，
   编辑器根节点 id 固定为 suneditor_<host id> */
function rootOf(hostEl){
  if(!hostEl) return null;
  if(hostEl.id){
    const byId = document.getElementById("suneditor_" + hostEl.id);
    if(byId) return byId;
  }
  const sib = hostEl.nextElementSibling;
  return sib && sib.classList && sib.classList.contains("sun-editor") ? sib : null;
}

export function attachEmojiButton(hostEl, editor){
  const root = rootOf(hostEl);
  if(!root || root.querySelector(".se-emoji-module")) return;
  const tray = root.querySelector(".se-toolbar .se-btn-tray");
  if(!tray) return;

  const mod = document.createElement("div");
  mod.className = "se-btn-module se-btn-module-border se-emoji-module";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "se-btn se-tooltip";
  btn.setAttribute("aria-label", "插入表情");
  btn.setAttribute("title", "插入表情");
  btn.innerHTML = SMILE_SVG + '<span class="se-tooltip-inner"><span class="se-tooltip-text">插入表情</span></span>';
  mod.appendChild(btn);
  btn.addEventListener("mousedown", function(e){ e.preventDefault(); });
  btn.addEventListener("click", function(e){
    e.preventDefault();
    e.stopPropagation();
    /* disable() 只把可编辑区设为 contenteditable=false（不挂 se-read-only），
       源码视图另加 se-read-only；两种信号都视为只读，避免只读态还能弹出表情面板 */
    const editable = root.querySelector(".sun-editor-editable");
    if(editable && (editable.getAttribute("contenteditable") === "false" || editable.classList.contains("se-read-only"))) return;
    togglePanel(btn, root, editor);
  });

  /* 跟随图片按钮之后，与 PingCode 的分组顺序一致；补一个分隔线保持等距分组 */
  const sepHTML = '<div class="se-toolbar-separator-vertical"></div>';
  const imgBtn = tray.querySelector('[data-command="image"]');
  const imgMod = imgBtn ? imgBtn.closest(".se-btn-module") : null;
  if(imgMod && imgMod.nextElementSibling && imgMod.nextElementSibling.classList.contains("se-toolbar-separator-vertical")){
    imgMod.nextElementSibling.insertAdjacentElement("afterend", mod);
    mod.insertAdjacentHTML("afterend", sepHTML);
  } else if(imgMod){
    imgMod.insertAdjacentHTML("afterend", sepHTML);
    imgMod.nextElementSibling.insertAdjacentElement("afterend", mod);
  } else {
    tray.insertAdjacentHTML("beforeend", sepHTML);
    tray.appendChild(mod);
  }
}
