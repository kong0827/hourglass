/* img-fit 真实源码回归：已带尺寸的图（重开编辑器时 SunEditor 也会触发 onImageUpload）
   不能被再次收敛，否则用户拖好的尺寸每次打开都被重置。 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../..");
const source = fs.readFileSync(path.join(root, "frontend/js/core/img-fit.js"), "utf8");
const body = source
  .slice(source.indexOf("var MAX_EDGE"), source.lastIndexOf("export {"))
  .replace(/export function /g, "function ");
assert.ok(body.includes("function fitInsertedImage"), "img-fit 源码边界失配");

const notices = [];
const context = vm.createContext({
  URL: { createObjectURL: () => "blob:x", revokeObjectURL: () => {} },
  toast: msg => notices.push(msg)
});
vm.runInContext(body, context, { filename: "img-fit.js (real source)" });

function fakeImg(opts) {
  const attrs = Object.assign({}, opts.attrs || {});
  const img = {
    tagName: "IMG",
    style: {},
    complete: true,
    naturalWidth: opts.nw,
    naturalHeight: opts.nh,
    parentElement: { clientWidth: opts.maxW || 300 },
    getAttribute: k => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = v; },
    addEventListener: () => {}
  };
  return img;
}

/* 新图：未超宽 → 原尺寸 */
const fresh = fakeImg({ nw: 200, nh: 100 });
assert.equal(context.fitInsertedImage(fresh, null), true, "新图应视为首次插入");
assert.equal(fresh.style.width, "200px");
assert.equal(fresh.getAttribute("data-size"), "200px,100px");
assert.equal(fresh.getAttribute("data-se-size"), "200px,100px");

/* 新图：超宽 → 100% + auto */
const wide = fakeImg({ nw: 400, nh: 200, maxW: 300 });
assert.equal(context.fitInsertedImage(wide, null), true);
assert.equal(wide.style.width, "100%");
assert.equal(wide.getAttribute("data-size"), "100%,auto");
assert.equal(wide.getAttribute("data-se-size"), "100%,auto");

/* v3 原生尺寸属性同样视为已保存尺寸 */
const v3Saved = fakeImg({ nw: 400, nh: 200, attrs: { "data-se-size": "220px,110px" } });
assert.equal(context.fitInsertedImage(v3Saved, null), false, "v3 已存尺寸必须跳过");

/* 已存尺寸（style 宽高）→ 不动、也不提示 */
const saved = fakeImg({ nw: 400, nh: 200, attrs: { style: "width:220px;height:110px;" } });
saved.style.width = "220px";
saved.style.height = "110px";
assert.equal(context.fitInsertedImage(saved, null), false, "已存尺寸的图必须跳过");
assert.equal(saved.style.width, "220px", "已存尺寸不能被重置");

/* 已存尺寸（只有 width 属性）→ 跳过 */
const legacy = fakeImg({ nw: 400, nh: 200, attrs: { width: "220" } });
assert.equal(context.fitInsertedImage(legacy, null), false);

/* SunEditor 恢复时会补 data-size=","：视为无尺寸，照常收敛 */
const placeholder = fakeImg({ nw: 200, nh: 100, attrs: { "data-size": "," } });
assert.equal(context.fitInsertedImage(placeholder, null), true);
assert.equal(placeholder.style.width, "200px");

/* 非图片节点直接忽略 */
assert.equal(context.fitInsertedImage({ tagName: "DIV" }, null), false);

/* 一次性提示 */
context.notifyResizeHint();
context.notifyResizeHint();
assert.equal(notices.length, 1, "缩放提示只弹一次");

console.log("img-fit-unit PASS (" + 13 + " assertions)");
