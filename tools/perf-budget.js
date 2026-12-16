/* 首屏静态体积预算门禁（平台化与性能方案 · 2026-12-16）
 *
 * 口径（与 docs/一站式与平台化原型方案-2026-12-16.md 的预算验收一致）：
 *   - 目标设备：桌面 1440 首屏；移动端条件加载的 css/mobile.css 不计入本口径；
 *   - 首屏传输 = index.html + <head> 同步 <link rel="stylesheet"> + 本地 <script src>
 *                + js/main.js 的静态 import 闭包（同一套规则见 tools/gen-modulepreload.js）；
 *   - 压缩尺寸用 Node zlib.gzipSync 默认等级（约 gzip -6）按单文件估算，真实服务器可能略小；
 *   - 预算：总压缩 ≤ 2.2MB（1MB = 1024KB）、JS gzip ≤ 600KB（1KB = 1024 字节），任一项超限退出码 1；
 *   - 运行时口径（首屏 API ≤ 18、冷启动 P75 ≤ 3s）依赖真实浏览器采样，不在静态门禁里判断，
 *     由无头浏览器脚本复测（本批 1440 实测启动 API 16–18）。
 *
 * 用法：
 *   node tools/perf-budget.js          打印明细并校验（超预算退出码 1）
 *   node tools/perf-budget.js --json   输出 JSON（供 CI / 报告使用）
 *   node tools/perf-budget.js --check  仅校验（tools/check-assets.js 调用）
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const STATIC = path.join(ROOT, "frontend");
const INDEX = path.join(STATIC, "index.html");
const ENTRY = "js/main.js";

/* 预算：按 1024 进制，和文档里 MB/KB 的口径保持一致 */
const TOTAL_GZ_BUDGET = 2.2 * 1024 * 1024;
const JS_GZ_BUDGET = 600 * 1024;

function fileSize(rel) {
  const buf = fs.readFileSync(path.join(STATIC, rel));
  return { raw: buf.length, gz: zlib.gzipSync(buf).length };
}

/* 与 gen-modulepreload.js 相同的静态 import 闭包规则；动态 import() 不计入首屏 */
function collectJs(entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const rel = queue.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const file = path.join(STATIC, rel);
    if (!fs.existsSync(file)) continue;
    const code = fs.readFileSync(file, "utf8");
    for (const m of code.matchAll(/^\s*import\s+[^;]*?from\s+"([^"]+)"|^\s*import\s+"([^"]+)"/gm)) {
      const spec = m[1] || m[2];
      if (!spec.startsWith(".")) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
      if (path.posix.extname(target) !== ".js") continue;
      if (!seen.has(target)) queue.push(target);
    }
  }
  return [...seen].sort();
}

function pageAssets(html) {
  /* 先剥掉内联 <script>：条件加载 mobile.css 的 document.write 写在脚本里，不算桌面首屏 */
  const head = html.slice(0, html.indexOf("</head>") >= 0 ? html.indexOf("</head>") : html.length);
  const noInline = head.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, function (tag, attrs) {
    /* 带 src 的外链脚本标签保留（去正文），内联脚本整段去掉 */
    return /\bsrc\s*=/.test(attrs) ? "<script" + attrs + "></script>" : "";
  });
  const css = [];
  const js = [];
  for (const m of noInline.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi)) {
    if (/^https?:|^\/\//.test(m[1])) continue;
    css.push(m[1].split("?")[0]);
  }
  for (const m of noInline.matchAll(/<script\b[^>]*src="([^"]+)"/gi)) {
    if (/^https?:|^\/\//.test(m[1])) continue;
    js.push(m[1].split("?")[0]);
  }
  return { css, js };
}

function sum(list) {
  const out = { count: list.length, raw: 0, gz: 0, files: [] };
  for (const item of list) {
    const rel = typeof item === "string" ? item : item.rel;
    if (!fs.existsSync(path.join(STATIC, rel))) continue;
    const size = fileSize(rel);
    out.raw += size.raw;
    out.gz += size.gz;
    out.files.push({ file: rel, raw: size.raw, gz: size.gz });
  }
  return out;
}

function kb(n) { return (n / 1024).toFixed(1) + " KB"; }

function main() {
  const html = fs.readFileSync(INDEX, "utf8");
  const page = pageAssets(html);
  const htmlSize = fileSize("index.html");
  const css = sum(page.css);
  const entryJs = collectJs(ENTRY);
  /* 首屏 JS = 入口静态闭包 + 页面上直接同步加载的本地脚本（如 config.js），去重 */
  const jsSet = new Set(entryJs);
  page.js.forEach(function (rel) { if (rel !== "index.html") jsSet.add(rel); });
  const js = sum([...jsSet].sort());
  const total = {
    raw: htmlSize.raw + css.raw + js.raw,
    gz: htmlSize.gz + css.gz + js.gz,
    count: 1 + css.count + js.count
  };
  const overTotal = total.gz > TOTAL_GZ_BUDGET;
  const overJs = js.gz > JS_GZ_BUDGET;
  const ok = !overTotal && !overJs;

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({
      ok: ok,
      html: { file: "index.html", raw: htmlSize.raw, gz: htmlSize.gz },
      css: { count: css.count, raw: css.raw, gz: css.gz, files: css.files },
      js: { count: js.count, raw: js.raw, gz: js.gz, files: js.files },
      total: total,
      budget: { totalGz: TOTAL_GZ_BUDGET, jsGz: JS_GZ_BUDGET },
      overTotal: overTotal,
      overJs: overJs
    }, null, 2));
    process.exit(ok ? 0 : 1);
  }

  console.log("首屏体积预算检查（桌面 1440 · HTML + 同步 CSS + JS 静态 import 闭包 · gzip -6 估算）");
  console.log("  HTML  " + "1".padStart(3) + " 个  " + kb(htmlSize.raw).padStart(10) + " raw / " + kb(htmlSize.gz).padStart(9) + " gz");
  console.log("  CSS   " + String(css.count).padStart(3) + " 个  " + kb(css.raw).padStart(10) + " raw / " + kb(css.gz).padStart(9) + " gz");
  console.log("  JS    " + String(js.count).padStart(3) + " 个  " + kb(js.raw).padStart(10) + " raw / " + kb(js.gz).padStart(9) + " gz");
  console.log("  合计  " + String(total.count).padStart(3) + " 个  " + kb(total.raw).padStart(10) + " raw / " + kb(total.gz).padStart(9) + " gz");
  const top = css.files.concat(js.files).sort(function (a, b) { return b.gz - a.gz; }).slice(0, 5);
  console.log("  最大 5 项 gz：" + top.map(function (f) { return f.file + " " + kb(f.gz); }).join("、"));
  console.log("  预算：首屏总压缩 ≤ " + kb(TOTAL_GZ_BUDGET) + " → " + (overTotal ? "FAIL（超出 " + kb(total.gz - TOTAL_GZ_BUDGET) + "）" : "OK（剩余 " + kb(TOTAL_GZ_BUDGET - total.gz) + "）"));
  console.log("  预算：JS gzip ≤ " + kb(JS_GZ_BUDGET) + " → " + (overJs ? "FAIL（超出 " + kb(js.gz - JS_GZ_BUDGET) + "）" : "OK（剩余 " + kb(JS_GZ_BUDGET - js.gz) + "）"));
  console.log("  运行时口径（非静态门禁）：首屏 API ≤ 18、冷启动 P75 ≤ 3s，需用 headless 实测采样");

  if (process.argv.includes("--check")) {
    if (ok) console.log("OK：首屏体积预算通过");
    else console.error("FAIL：首屏体积超出预算（超预算须在 CI 中失败）");
    process.exit(ok ? 0 : 1);
  }
  if (!ok) process.exit(1);
}

main();
