/* 一次性脚本：拉取文档图片扩展 UMD（drawing-ui / docs-drawing / docs-drawing-ui）与语言包到 frontend/vendor/univer */
import fs from "node:fs";
import path from "node:path";

const V = "1.3.0";
const OUT = "D:/project/hourglass/frontend/vendor/univer";
const U = (pkg, file) => `https://unpkg.com/@univerjs/${pkg}@${V}/lib/umd/${file}`;
const UROOT = (pkg, file) => `https://unpkg.com/@univerjs/${pkg}@${V}/lib/${file}`;

const FILES = [
  ["drawing-ui.js", U("drawing-ui", "index.js")],
  ["locale/drawing-ui.js", U("drawing-ui", "locale/zh-CN.js")],
  ["css/drawing-ui.css", UROOT("drawing-ui", "index.css")],
  ["docs-drawing.js", U("docs-drawing", "index.js")],
  ["locale/docs-drawing.js", U("docs-drawing", "locale/zh-CN.js")],
  ["docs-drawing-ui.js", U("docs-drawing-ui", "index.js")],
  ["locale/docs-drawing-ui.js", U("docs-drawing-ui", "locale/zh-CN.js")],
  ["css/docs-drawing-ui.css", UROOT("docs-drawing-ui", "index.css")]
];

for (const [name, url] of FILES) {
  const out = path.resolve(OUT, name);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    const res = await fetch(url, { redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(out, buf);
    console.log("OK  ", name, `${(buf.length / 1024).toFixed(0)}KB`);
  } catch (e) {
    console.log("MISS", name, url, "-", e.message);
  }
}
