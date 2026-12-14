import { esc } from "./ui.js";

export function cutScopeText(text, max){
  var s = String(text == null ? "" : text);
  var n = max || 18;
  return s.length > n ? s.slice(0, n) + "…" : s;
}

export function scopeChipHTML(opt){
  var o = opt || {};
  if(!o.kind && !o.text) return "";
  var title = o.title || ((o.kind ? o.kind + " " : "") + (o.text || ""));
  return '<button class="hg-scope-chip' + (o.cls ? " " + o.cls : "") + '" type="button"'
    + (o.attrs ? " " + o.attrs : "")
    + ' title="' + esc(title) + '">'
    + (o.kind ? esc(o.kind) + " " : "")
    + "<b>" + esc(cutScopeText(o.text, o.max)) + "</b>"
    + '<span class="hg-scope-x' + (o.xCls ? " " + o.xCls : "") + '" aria-hidden="true">×</span>'
    + "</button>";
}

export function scopeBarHTML(opt){
  var o = opt || {};
  var chips = (o.chips || []).filter(Boolean);
  if(!chips.length) return "";
  return '<div class="hg-scope-bar' + (o.cls ? " " + o.cls : "") + '"'
    + (o.id ? ' id="' + esc(o.id) + '"' : "")
    + ' role="group" aria-label="' + esc(o.ariaLabel || "当前浏览范围") + '"'
    + (o.attrs ? " " + o.attrs : "") + ">"
    + '<span class="hg-scope-label' + (o.labelCls ? " " + esc(o.labelCls) : "") + '">' + esc(o.label || "范围") + "</span>"
    + chips.join("")
    + (o.actions || "")
    + '<span class="hg-scope-grow' + (o.growCls ? " " + esc(o.growCls) : "") + '"></span>'
    + (o.right || "")
    + "</div>";
}
