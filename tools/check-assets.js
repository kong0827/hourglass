/* 静态资源清单检查（CODE-5 / F-LOAD-3 配套）
   1) sw.js 的 SHELL 里每个路径是否真实存在；
   2) 页面引用的 js/css 是否都在预缓存清单里（漏一个，离线就会白屏）；
   3) 页面入口的 ES Module 静态 import 闭包是否完整（首屏图漏模块会离线报错；
      低频视图走运行时缓存，不要求进 SHELL）；
   4) CACHE_NAME 是否带版本号；
   5) 每个 ES Module 的语法是否可通过（CI 冒烟，不需要浏览器环境）；
   6) index.html 的 modulepreload 清单是否与 main.js 首屏 import 图一致；
   7) 前端限制默认值（js/core/app-limits.js）是否与后端 AppLimits 常量一致；
   8) 首屏静态传输体积是否在预算内（tools/perf-budget.js，超预算失败）。
   用法：node tools/check-assets.js */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const STATIC = path.join(ROOT, "frontend");
const sw = fs.readFileSync(path.join(STATIC, "sw.js"), "utf8");

const cacheMatch = sw.match(/var CACHE_NAME\s*=\s*"([^"]+)"/);
if (!cacheMatch) fail("sw.js 里找不到 CACHE_NAME");
const cacheName = cacheMatch[1];
if (!/-v\d+$/.test(cacheName)) fail("CACHE_NAME 缺少版本后缀：" + cacheName);

const shellMatch = sw.match(/var SHELL\s*=\s*\[([\s\S]*?)\];/);
if (!shellMatch) fail("sw.js 里找不到 SHELL 清单");
const shell = [...shellMatch[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
/* SHELL 使用相对路径（相对 sw.js 所在目录），统一成以 / 开头的逻辑路径做比对 */
const shellSet = new Set(shell.map(url => "/" + url.replace(/^\.\//, "").replace(/^\//, "")));

const missing = [];
for (const url of shell) {
  const rel = url.replace(/^\.\//, "");
  if (!rel) continue;
  if (!fs.existsSync(path.join(STATIC, rel))) missing.push(url);
}

const pages = ["index.html", "share.html", "login.html", "join.html", "intake.html"];
const referenced = new Set();
for (const page of pages) {
  const file = path.join(STATIC, page);
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, "utf8");
  for (const m of html.matchAll(/<(?:script|link)[^>]*(?:src|href)="([^"]+)"/g)) {
    const ref = m[1].split("?")[0];
    if (!/\.(js|css)$/.test(ref)) continue;
    if (/^https?:|^\/?vendor\//.test(ref)) continue;   // 第三方 vendor 运行时缓存
    referenced.add("/" + ref.replace(/^\.?\//, ""));
  }
}

/* ES Module 静态 import 递归（相对路径按文件所在目录解析）。
   只要求「页面入口脚本」的静态闭包必须预缓存；低频视图是动态 import，
   首次打开时由 SW 的运行时缓存落盘，离线可用范围按「已访问过」算。 */
const moduleFiles = [];
const jsRoot = path.join(STATIC, "js");
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) {
      if (name !== "vendor") walk(p);
    } else if (name.endsWith(".js")) {
      moduleFiles.push(path.relative(STATIC, p).replace(/\\/g, "/"));
    }
  }
})(jsRoot);

const moduleUrl = rel => "/" + rel;
const entryModules = [...referenced]
    .filter(ref => ref.endsWith(".js"))
    .map(ref => ref.replace(/^\//, ""));
const importQueue = [...entryModules];
const seenModules = new Set();
while (importQueue.length) {
  const rel = importQueue.pop();
  if (seenModules.has(rel)) continue;
  seenModules.add(rel);
  const file = path.join(STATIC, rel);
  if (!fs.existsSync(file)) continue;
  referenced.add(moduleUrl(rel));
  const code = fs.readFileSync(file, "utf8");
  for (const m of code.matchAll(/^\s*import\s+[^;]*?from\s+"([^"]+)"|^\s*import\s+"([^"]+)"/gm)) {
    const spec = m[1] || m[2];
    if (!spec.startsWith(".")) continue;   // 远程 / bare specifier 不处理
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
    if (!seenModules.has(target)) importQueue.push(target);
  }
}

const notPrecached = [...referenced].filter(ref => !shellSet.has(ref));

const syntaxErrors = [];
for (const rel of moduleFiles) {
  const code = fs.readFileSync(path.join(STATIC, rel), "utf8");
  const res = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: code });
  if (res.status !== 0) {
    const detail = String(res.stderr || "").trim().split("\n").slice(0, 4).join("\n");
    syntaxErrors.push(rel + "\n" + detail);
  }
}
/* sw.js 语法错误会让整个 SW 装不上（页面还照常在线，但离线与换版全失效） */
{
  const res = spawnSync(process.execPath, ["--check", path.join(STATIC, "sw.js")]);
  if (res.status !== 0) {
    const detail = String(res.stderr || "").trim().split("\n").slice(0, 4).join("\n");
    syntaxErrors.push("sw.js\n" + detail);
  }
}

console.log("CACHE_NAME: " + cacheName);
console.log("SHELL entries: " + shell.length + ", 页面/模块引用: " + referenced.size + ", 模块文件: " + moduleFiles.length);
if (missing.length) fail("SHELL 里这些文件不存在：\n  " + missing.join("\n  "));
if (notPrecached.length) fail("被引用但未预缓存（离线会白屏）：\n  " + notPrecached.join("\n  "));
if (shellSet.has("/js/app.js")) fail("SHELL 仍引用已拆分的 /js/app.js");
if (syntaxErrors.length) fail("以下模块语法错误：\n" + syntaxErrors.join("\n\n"));

const preload = spawnSync(process.execPath, [path.join(__dirname, "gen-modulepreload.js"), "--check"], { encoding: "utf8" });
if (preload.status !== 0) fail(String(preload.stderr || preload.stdout || "modulepreload 校验失败").trim());
/* 首屏体积预算：超出预算必须在检查流程里失败（明细见 tools/perf-budget.js） */
const budget = spawnSync(process.execPath, [path.join(__dirname, "perf-budget.js"), "--check"], { encoding: "utf8" });
if (budget.status !== 0) fail(String(budget.stderr || budget.stdout || "首屏体积预算校验失败").trim());
console.log("PERF_BUDGET: " + String(budget.stdout || "").trim().split("\n").pop());
checkLimitDefaults();
console.log("APP_LIMITS: 与后端 AppLimits 默认值一致");
console.log("OK：静态资源清单完整（含 ES Module import 图、语法与 modulepreload）");

/* 前端 app-limits.js 是 /api/meta 失败时的兜底，只能与后端常量手工同步；
   任一侧单独修改都会让离线 / 降级态与正常态口径不同，必须在这里拦下来。 */
function checkLimitDefaults() {
  const fe = fs.readFileSync(path.join(STATIC, "js/core/app-limits.js"), "utf8");
  const be = fs.readFileSync(path.join(ROOT, "backend/src/main/java/com/hourglass/common/AppLimits.java"), "utf8");

  const feNum = name => {
    const m = fe.match(new RegExp(name + ":\\s*([0-9][0-9\\s*]*?)\\s*(?:,|\\})"));
    if (!m) fail("app-limits.js 里找不到默认值 " + name);
    return evalLimitNumber(m[1], "app-limits.js " + name);
  };
  const beNum = name => {
    const m = be.match(new RegExp(name + "\\s*=\\s*([0-9][0-9\\s*Ll]*?)\\s*;"));
    if (!m) fail("AppLimits.java 里找不到常量 " + name);
    return evalLimitNumber(m[1], "AppLimits.java " + name);
  };

  const feExtMatch = fe.match(/attachAllowedExt:\s*\[([\s\S]*?)\]/);
  if (!feExtMatch) fail("app-limits.js 里找不到默认值 attachAllowedExt");
  const feExt = [...feExtMatch[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);

  const beExtMatch = be.match(/UPLOAD_ALLOWED_EXT\s*=\s*([\s\S]*?);/);
  if (!beExtMatch) fail("AppLimits.java 里找不到常量 UPLOAD_ALLOWED_EXT");
  const beExt = [...beExtMatch[1].matchAll(/"([^"]*)"/g)].map(m => m[1]).join("").split(",").filter(Boolean);

  const drift = [];
  const cmp = (feLabel, beLabel, feVal, beVal) => {
    if (String(feVal) !== String(beVal)) drift.push("  " + feLabel + " = " + feVal + "，但 " + beLabel + " = " + beVal);
  };
  cmp("app-limits.uploadMaxBytes", "AppLimits.UPLOAD_MAX_BYTES", feNum("uploadMaxBytes"), beNum("UPLOAD_MAX_BYTES"));
  cmp("app-limits.uploadMaxFiles", "AppLimits.UPLOAD_MAX_FILES", feNum("uploadMaxFiles"), beNum("UPLOAD_MAX_FILES"));
  cmp("app-limits.commentMaxFiles", "AppLimits.UPLOAD_COMMENT_MAX_FILES", feNum("commentMaxFiles"), beNum("UPLOAD_COMMENT_MAX_FILES"));
  cmp("app-limits.trashRetainDays", "AppLimits.TRASH_RETAIN_DAYS", feNum("trashRetainDays"), beNum("TRASH_RETAIN_DAYS"));
  cmp("app-limits.shareDays", "AppLimits.SHARE_DEFAULT_DAYS", feNum("shareDays"), beNum("SHARE_DEFAULT_DAYS"));
  cmp("app-limits.attachAllowedExt", "AppLimits.UPLOAD_ALLOWED_EXT", feExt.join(","), beExt.join(","));
  if (drift.length) {
    fail("前后端限制默认值不一致（改一处须同步另一处）：\n" + drift.join("\n"));
  }
}

function evalLimitNumber(expr, label) {
  let value = 1;
  for (const part of expr.replace(/[Ll]/g, "").split("*")) {
    const n = Number(part.trim());
    if (!Number.isFinite(n) || n < 0) fail(label + " 不是可解析的数字表达式：" + expr.trim());
    value *= n;
  }
  return value;
}

function fail(msg) {
  console.error("FAIL: " + msg);
  process.exit(1);
}
