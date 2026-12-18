/* ============================================================================
   生成自包含的静态预览稿：docs/preview/ui-preview.html
   把真实的 index.html + CSS + JS 内联成一个单文件，并注入 tools/preview/preview-mock.js
   的演示数据（不连后端也能看全套界面）。

   用法：node tools/preview/gen-preview.js
   ————————————————————————————————————————————————————————————————
   注意：
     · 预览稿只是"某一时刻的快照"，改完前端要重新跑一次命令才会同步；
     · 演示数据在 tools/preview/preview-mock.js 里改，比如让某一列塞满卡片来验证滚动；
     · 产物 docs/preview/ui-preview.html 体积较大（~450KB），不要手工编辑。
   ========================================================================== */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const STATIC = path.join(ROOT, "frontend");
const OUT = path.join(ROOT, "docs/preview/ui-preview.html");

/** 递归展开 @import，把多个 CSS 合成一份 */
function inlineCss(file) {
  let css = fs.readFileSync(file, "utf8");
  return css.replace(/@import\s+(?:url\()?\s*["']?([^"')]+)["']?\s*\)?\s*;/g, function (m, rel) {
    const p = path.join(path.dirname(file), rel.trim());
    return fs.existsSync(p) ? inlineCss(p) : m;
  });
}

let html = fs.readFileSync(path.join(STATIC, "index.html"), "utf8");

/* 运行时配置内联：预览稿是单文件，不能依赖同目录的 config.js */
const configSrc = fs.readFileSync(path.join(STATIC, "config.js"), "utf8");
html = html.replace(/<script src="config\.js"><\/script>/,
  function () { return "<script>\n" + configSrc + "\n</script>"; });

/* 1) 样式内联：按 view-css.js 的 CSS_ORDER 全量内联（含首屏外按需加载的视图样式），
      保证单文件预览稿脱离服务端也有完整样式 */
const viewCssSrc = fs.readFileSync(path.join(STATIC, "js/core/view-css.js"), "utf8");
const cssOrderMatch = viewCssSrc.match(/export const CSS_ORDER\s*=\s*(\[[\s\S]*?\]);/);
const CSS_ORDER = cssOrderMatch ? eval(cssOrderMatch[1]) : [];
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>\n?/g, "");
html = html.replace(/<script>if\(\(window\.innerWidth\|\|0\)<=1023\)document\.write[\s\S]*?<\/script>\n?/g, "");
const styleTags = CSS_ORDER.map(function (href) {
  const p = path.join(STATIC, href);
  return fs.existsSync(p) ? ("<style>\n" + inlineCss(p) + "\n</style>") : "";
}).filter(Boolean).join("\n");
html = html.replace("</head>", styleTags + "\n</head>");

/* 2) 原生 ES Module → 单文件预览包
   预览稿不能加载相对路径的模块（单文件、file:// 也能打开），因此按 import 图做一次
   "模块拼接"：静态 import/export 行剥掉，所有模块按依赖顺序放进同一个 IIFE。
   函数声明在同一作用域里会提升，循环引用与浏览器原生 ESM 表现一致。 */
const JS = path.join(STATIC, "js");

function listModules() {
  const out = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) {
        if (name !== "vendor") walk(p);
      } else if (name.endsWith(".js") && name !== "share.js") {
        /* share.js 是独立的分享页入口，不参与主页面预览包 */
        out.push(path.relative(JS, p).replace(/\\/g, "/"));
      }
    }
  })(JS);
  return out;
}

const modules = listModules();
const codeOf = new Map(modules.map(m => [m, fs.readFileSync(path.join(JS, m), "utf8")]));

function importsOf(code) {
  const out = [];
  /* 用一条正则按源码顺序收集：具名导入与副作用导入（import "x";）交叉出现时，
     分两条正则遍历会把副作用导入全部排到后面，拼接顺序就不再等于真实 ESM 求值顺序
     （templates/index.js 必须早于 core/dom.js 就是靠这一点）。 */
  const re = /^\s*import\s+(?:[^;]*?from\s+)?"([^"]+)";/gm;
  let m;
  while ((m = re.exec(code))) out.push(m[1]);
  return out;
}
function resolve(from, spec) {
  const dir = path.posix.dirname(from);
  const parts = dir === "." ? [] : dir.split("/");
  for (const seg of spec.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

/* main.js 出发做 DFS；动态 import 的视图模块（没被静态引用）放到最后 */
const order = [];
const seen = new Set();
function visit(name) {
  if (seen.has(name) || !codeOf.has(name)) return;
  seen.add(name);
  for (const spec of importsOf(codeOf.get(name))) visit(resolve(name, spec));
  order.push(name);
}
/* 低频视图也要先访问依赖再入队，否则 manager-shared / list-preferences 可能晚于使用方执行 */
/* main.js 必须最先访问：它才对应真实 ESM 的求值顺序。若按目录序先走别的模块，
   format↔state 循环依赖会让 state.js（顶层就调 startOfDay）排到 lib/gantt-shared
   的 const GS 之前，整包直接 TDZ 报错 */
visit("main.js");
for (const m of modules) visit(m);

/* 依赖成环时（如 main→assistant→…→list→task-batch-ai→assistant），DFS 会让环内的
   被依赖方排到引用方之后：真实 ESM 里 import 绑定是活的，task-batch-ai 顶层不读取
   也没事；但预览包把它改成了 `var { x } = __NS[target]` 的即席解构，target 尚未注册
   就解构会直接抛 TypeError。对「目标排在自己后面」的 __NS 取用改为延迟赋值，并在目标
   模块注册后立刻回填。 */
const posOf = new Map(order.map(function (m, i) { return [m, i]; }));

/* 真实 ESM 每个文件一个作用域；平铺拼接会把各模块顶层的 const cache / render /
   statusName 等同名声明挤进同一作用域（const 重名直接 SyntaxError，函数重名则互相覆盖）。
   因此：被 import 引用的共享模块与低频视图各自包一层 IIFE，导出放进 __NS[路径]，
   依赖方从 __NS 解构取用；其余模块保持平铺（导出仍以原标识符对外可见）。 */
const LAZY_VIEWS = ["gantt", "projects", "requirements", "review", "analysis", "settings", "profile",
  "phase", "version", "demands", "portfolio", "project", "workload", "risks", "report", "testcases", "messages",
  /* 顶栏/侧栏角标预取会触发 branches 的动态 import，预览稿没有可 import 的文件路径 */
  "branches",
  /* release 顶层从 __NS 取 phase.js 的 mountReleaseWorkspace；不包一层会先于 phase 求值拿到 undefined */
  "release",
  /* 这些也是 router 里的懒加载视图，必须各自包一层作用域：delivery 顶层有 function $(sel,root)
     （querySelector 版），平铺会覆盖 core/dom 的 $(id)（getElementById 版），整包按 id 取元素全变 null；
     investment 顶层的 state / cache 也会与别的平铺模块重名。真实 ESM 各文件独立作用域，没有这个问题。 */
  "delivery", "investment", "workcolumn", "canceled", "tree", "chain", "trash",
  /* 周五补记顶层有 function bodyEl()，与 core/sheet-viewer 的 var bodyEl 同名；
     团队周回顾顶层有 render 等通用名。真实 ESM 各自独立作用域，平铺会互相覆盖 */
  "catchup", "review-team", "mine",
  /* record 顶层有 function wire / load，与 core/ui 的弹窗接线、core/nav-telemetry 的
     埋点读写同名：平铺后函数声明互相覆盖，开确认框和切页面都会抛错。
     同时它由 router 的 loadView("record") 加载，必须留在本清单里注册到 __HG_MODULES__ */
  "record",
  /* 引导页顶层有 var host 与 function render，与其它平铺视图同名；
     由 router 的 loadView("version-guide") 加载，必须注册到 __HG_MODULES__ */
  "version-guide",
  /* set-versions 顶层 var state = {setId,…}：平铺会在 core/state 之后重新赋值，
     全局筛选状态整个被换掉（列表页读 state.owners 直接抛错） */
  "set-versions",
  /* release-feed 顶层也有 state / versions / seq 等通用名，且由 router 的 loadView 懒加载 */
  "release-feed",
  /* 以下是 router.lazyEnter 懒加载视图，必须包一层作用域并注册到 __HG_MODULES__；
     health 顶层有 function bodyEl()，与 core/sheet-viewer 的 var bodyEl 同名，平铺后调用变非函数 */
  "health", "plan-wizard", "riskregister", "reminders"];
const WRAPPED = new Set(LAZY_VIEWS.map(function (n) { return "views/" + n + ".js"; })
  .concat(["core/list-preferences.js", "core/activity-ui.js", "views/manager-shared.js",
    /* view-loader 的 const cache 与 transitions.js 的 var cache 同名：
       平铺拼接会在同一作用域重复声明，真实 ESM 各自独立作用域 */
    "core/view-loader.js",
    /* fullscreen 的 init/enter/exit 与 search-palette 的 init 同名：平铺会让后者覆盖前者，
       预览稿里全屏按钮就成了死按钮（真实 ESM 各文件独立作用域，没有这个问题） */
    "core/fullscreen.js",
    /* assistant 顶层 var boot=null / history=[] / open 等：作为 main 的依赖先于 main 求值，
       会把 main.js 的 function boot 覆盖成 null，DOMContentLoaded 监听拿到 null，整站不启动 */
    "core/assistant.js",
    /* ai-entry 顶层有 st / ensureFab 等通用名，且与 assistant 互相引用，单独包一层作用域 */
    "core/ai-entry.js",
    /* 沙漏说顶层 function render 会覆盖 views/mine.js 的 render（平铺后后者先求值、前者
       函数声明仍然生效），holidays 的 HOLIDAYS 与通用函数名也会被后续模块遮住；
       两者都在既有平铺模块运行时被调用，必须各自包一层 */
    "core/sand-say.js", "core/holidays.js",
    /* 每日沙签的 render/init 与其它模块同名函数撞车，且顶层持有本地偏好；模型单独包一层 */
    "core/fortune-model.js", "core/daily-fortune.js",
    /* 侧栏摆件顶层 function defs 与 lib/caliber-help 的同名函数撞车：平铺后口径说明的版本
       覆盖摆件版，外观面板渲染 7 个形态时直接抛「defs is not a function」，面板空白。
       真实 ESM 各文件独立作用域，没有这个问题 */
    "core/side-ornament.js",
    /* 表情面板的 const PANEL_W 与日期下拉的 var PANEL_W 同名：平铺后整包 SyntaxError，
       预览稿完全不启动。真实 ESM 各文件独立作用域，没有这个问题 */
    "core/emoji-kit.js",
    /* 日期选择器顶层 buildPanel 与 select-picker / release-ai 的同名：平铺后后面模块的版本
       覆盖它，点日期输入直接抛 forEach of null，面板打不开。真实 ESM 各自独立作用域 */
    "core/date-picker.js",
    /* 这两个模块顶层各有一个自己的 var state，平铺后会覆盖 core/state 的全局筛选状态，
       所有筛选计数都开始读不存在的字段。真实 ESM 各文件独立作用域，没有这个问题 */
    "core/release-ai.js", "core/similar-hints.js",
    /* 同类问题：ai-doc-compose / ai-prd 顶层 var state = null，平铺后会覆盖 core/state
       的 state（同作用域后赋值），列表视图读 state.runningTimer 直接抛 null 错误 */
    "core/ai-doc-compose.js", "core/ai-prd.js",
    /* 导航埋点顶层 function load / save 与其它平铺模块同名：closeSegment 会调到别人的 load，
       切页面直接抛「route.versionId of undefined」。真实 ESM 各自独立作用域 */
    "core/nav-telemetry.js",
    /* no-autofill 顶层 function scan 与 ai-field 的同名：平铺后函数声明被 ai-field 版覆盖，
       no-autofill 模块初始化时调 scan(document) 实际跑进 ai-field.scan，此时 DAI 还在
       var 提升阶段尚未赋值，新建文档/版本/用例抽屉的 AI 入口注入直接抛错。
       真实 ESM 各文件独立作用域，没有这个问题 */
    "core/no-autofill.js",
    /* option-dict 顶层 var bound = [] 与 caliber-help 的 var bound = false 平铺同名：
       后执行的 caliber-help 把 bound 改成 false，任务抽屉渲染严重度时 bound.push 直接抛错，
       首次进入应用就中断。真实 ESM 各自独立作用域，没有这个问题 */
    "core/option-dict.js",
    /* ai-case 顶层 var board = null 会覆盖 core/dom 的 var board = 看板元素：
       预览里首屏画骨架时 board.classList 直接抛错，空间名停在「加载中」。真实 ESM 独立作用域 */
    "core/ai-case.js",
    /* ai-actions 的 apply/ready 在平铺作用域里会被其它模块的同名实现遮住，
       用例页顶层的 apply(...) 实际调用到别的函数（root 不是元素）而抛错。真实 ESM 独立作用域 */
    "core/ai-actions.js",
    /* 删除确认的 openDialog 与 core/ui 同名：平铺后会被后者覆盖，删除弹窗打不开 */
    "core/delete-task-dialog.js",
    /* AI 信任层 / 阶段 1 新增模块顶层有 state、$、render、loadBoard、onDocClick、
       seq、close、open、run、inject 等通用名，平铺后会覆盖 core/state 的全局状态、
       core/dom 的 $、views/board 的 render/loadBoard，首屏直接抛错或看板空白；
       真实 ESM 各文件独立作用域 */
    "core/governance.js", "core/demand-link-hint.js", "core/doc-formats.js",
    "core/ai-trust.js", "core/ai-stage1.js", "core/ai-progress.js", "core/ai-field.js",
    "core/ai-tour.js",
    /* lib/plan-doc、lib/delivery-doc 与 core/reminders 顶层也有 function typeName
       （分别是「工作项」「对象类型」版），平铺后会覆盖 lib/format 的 typeName，
       卡片上的「缺陷」徽标会错显成「工作项」 */
    "lib/plan-doc.js", "lib/delivery-doc.js", "core/reminders.js"]));

/** 收集模块的导出表：外部名 → 本地标识符（export { open as openSearchPalette }） */
function collectExports(code) {
  const exported = {};
  code.replace(/^\s*export\s*\{([\s\S]*?)\};\s*$/gm, function (m, inner) {
    inner.split(",").map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (part) {
      const alias = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (alias) exported[alias[2]] = alias[1];
      else exported[part] = part;
    });
    return m;
  });
  code.replace(/^export\s+(async\s+)?(function|const|var|let|class)\s+([A-Za-z_$][\w$]*)/gm,
    function (m, isAsync, kind, id) { exported[id] = id; return m; });
  return exported;
}
const exportsCache = new Map();
function exportsOf(name) {
  if (!exportsCache.has(name)) exportsCache.set(name, collectExports(codeOf.get(name) || ""));
  return exportsCache.get(name);
}

/** 剥掉 import/export 并记录导出名；依赖被包装模块时改为从 __NS 取 */
function transformModule(name, code, idx) {
  const current = idx === undefined ? -1 : idx;
  const isLate = function (target) {
    const p = posOf.get(target);
    return p === undefined ? true : p > current;
  };
  const lateTake = function (target, binding, access) {
    return "__LATE_DEP[" + JSON.stringify(target) + "] = __LATE_DEP[" + JSON.stringify(target) + "] || [];\n" +
      "__LATE_DEP[" + JSON.stringify(target) + "].push(function(){ " +
      binding + " = __NS[" + JSON.stringify(target) + "]" + access + "; });\n";
  };
  const exported = collectExports(code);
  code = code.replace(/^\s*export\s*\{([\s\S]*?)\};\s*$/gm, "");
  code = code.replace(/^export\s+(async\s+)?(function|const|var|let|class)\s+([A-Za-z_$][\w$]*)/gm,
    function (m, isAsync, kind, id) { return (isAsync || "") + kind + " " + id; });
  /* 副作用导入（import "x";）没有 from，必须单独剥掉，否则平铺后就是语法错误 */
  code = code.replace(/^\s*import\s+"([^"]+)";\s*$/gm, "");
  code = code.replace(/^\s*import\s+([^;]*?)\s+from\s+"([^"]+)";\s*$/gm, function (m, clause, spec) {
    const target = resolve(name, spec);
    clause = clause.trim();
    if (!WRAPPED.has(target)) {
      /* 平铺模块的声明本来就在外层作用域，跳过即可；但外部名与本地名不一致时
         （export { open as openSearchPalette }、import { init as x }）必须补别名，
         否则原文件里用的新名字未定义 */
      const braces = clause.match(/^\{([\s\S]*)\}$/);
      if (!braces) return "";
      const targetExports = exportsOf(target);
      return braces[1].split(",").map(function (x) { return x.trim(); }).filter(Boolean)
        .map(function (part) {
          const alias = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
          const external = alias ? alias[1] : part;
          const binding = alias ? alias[2] : part;
          const local = targetExports[external] || external;
          return binding === local ? "" : "var " + binding + " = " + local + ";";
        }).filter(Boolean).join(" ");
    }
    const ns = clause.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
    if (ns) {
      return isLate(target)
        ? "var " + ns[1] + ";\n" + lateTake(target, ns[1], "")
        : "var " + ns[1] + " = __NS[" + JSON.stringify(target) + "];";
    }
    const parts = clause.replace(/^\{|\}$/g, "").split(",").map(function (x) { return x.trim(); })
      .filter(Boolean).map(function (part) {
        const alias = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
        return { external: alias ? alias[1] : part, binding: alias ? alias[2] : part };
      });
    /* 用 var 而不是 const：多个平铺模块可能 import 同一个被包装模块的同一批名字，
       平铺到同一作用域后 const 会重复声明报错；var 重复声明只是再次赋值。 */
    if (isLate(target)) {
      return "var " + parts.map(function (p) { return p.binding; }).join(", ") + ";\n" +
        parts.map(function (p) {
          return lateTake(target, p.binding, "[" + JSON.stringify(p.external) + "]");
        }).join("");
    }
    return "var { " + parts.map(function (p) {
      return p.binding === p.external ? p.external : p.external + ": " + p.binding;
    }).join(", ") + " } = __NS[" + JSON.stringify(target) + "];";
  });
  /* 动态 import 在单文件预览里没有可加载路径，改成直接取已注册的命名空间 */
  code = code.replace(/import\(\s*"([^"]+)"\s*\)/g, function (m, spec) {
    const target = resolve(name, spec);
    return WRAPPED.has(target) ? "Promise.resolve(__NS[" + JSON.stringify(target) + "])" : m;
  });
  /* 单文件预览是普通 <script>，import.meta.url 直接跑会抛 SyntaxError；
     按模块在 frontend/js 下的相对路径换算回预览页面的绝对地址（预览位于 docs/preview/） */
  code = code.replace(/\bimport\.meta\.url\b/g, "new URL(" +
    JSON.stringify("../../frontend/js/" + name) + ", document.baseURI).href");
  return { code: code, exported: exported };
}

const chunks = order.map(function (m, i) {
  const t = transformModule(m, codeOf.get(m) || "", i);
  /* gantt-shared 内部也有 startOfDay / addDays / iso 等同名函数：单独包一层作用域，
     否则拼接后与 lib/format 的同名函数互相覆盖（真实 ESM 各自有独立作用域，没有这个问题）。 */
  if (m === "lib/gantt-shared.js") {
    return "/* ---- " + m + " ---- */\nconst GS = (function(){\n" + t.code + "\nreturn GS;\n})();";
  }
  if (WRAPPED.has(m)) {
    const props = Object.keys(t.exported).map(function (k) { return k + ": " + t.exported[k]; });
    /* 本模块注册后，回填先前因成环排到它前面的引用方绑定 */
    return "/* ---- " + m + " ---- */\n__NS[" + JSON.stringify(m) + "] = (function(){\n" + t.code +
      "\nreturn {" + props.join(", ") + "};\n})();\n" +
      "if (__LATE_DEP[" + JSON.stringify(m) + "]) { __LATE_DEP[" + JSON.stringify(m) +
      "].splice(0).forEach(function(f){ f(); }); }";
  }
  return "/* ---- " + m + " ---- */\n" + t.code;
}).join("\n");

/* 低频视图在预览稿里没有可 import 的文件路径：把它们的导出注册到 window.__HG_MODULES__，
   core/view-loader 会优先从这里同步取模块（真实部署仍然走原生 dynamic import）。
   注册必须在模块代码之后执行，否则拿不到 IIFE 的返回值。 */
const registry = LAZY_VIEWS.map(function (name) {
  return "window.__HG_MODULES__[" + JSON.stringify(name) + "] = __NS[" +
    JSON.stringify("views/" + name + ".js") + "];";
}).join("\n");

const bundle = "window.__HG_MODULES__ = window.__HG_MODULES__ || {};\nvar __NS = {};\nvar __LATE_DEP = {};\n" +
  chunks + "\n" + registry;

const MOCK = fs.readFileSync(path.join(__dirname, "preview-mock.js"), "utf8");
/* 阅读视图 / Markdown 预览按需加载 vendor/markdown/*（相对路径）：单文件预览下
   404，这里直接内联，loadMarkdownLib 见 window.marked 已存在会立即返回 */
const mdLibs = ["marked.min.js", "purify.min.js"].map(function (f) {
  return "<script>\n" + fs.readFileSync(path.join(STATIC, "vendor", "markdown", f), "utf8") + "\n</" + "script>";
}).join("\n");
html = html.replace(/<link[^>]*rel="modulepreload"[^>]*>/g, "");
/* ⚠️ 替换内容必须走函数形式：minified 代码里有 $& / $' 之类的串，字符串替换会当成
  特殊模式展开，把内联脚本炸掉 */
html = html.replace(/<script[^>]*type="module"[^>]*src="js\/main\.js"[^>]*><\/script>/,
  function () {
    return "<script>\n" + MOCK + "\n</" + "script>\n" + mdLibs +
      "\n<script>\n(function(){\"use strict\";\n" + bundle + "\n})();\n</" + "script>";
  });

/* 口径弹层里的状态机图：预览稿落在 docs/preview 下，相对路径 diagrams/… 会 404，
   这里把 frontend/diagrams 下被引用的 PNG 转成 data URI 内联；产品代码仍走相对路径。 */
html = html.replace(/(["'])diagrams\/([A-Za-z0-9._-]+\.png)\1/g, function (m, q, file) {
  var p = path.join(STATIC, "diagrams", file);
  if (!fs.existsSync(p)) return m;
  return q + "data:image/png;base64," + fs.readFileSync(p).toString("base64") + q;
});

/* 3) 底部说明条
   ⚠️ 不能用 html.replace("</body>", …)：replace 只换第一个匹配，而 SunEditor 的
   代码视图模板里自带 "</body>\n</html>" 字符串（出现在真正的 </body> 之前），
   横幅会被注入进 JS 字符串中间，把编辑器脚本炸出 SyntaxError。
   必须拼接「最后一个 </body>」。 */
html = html.replace("<body", '<body data-preview="1"');
const banner = [
  '<div style="position:fixed;left:0;right:0;bottom:var(--app-foot-h,26px);z-index:99999;display:flex;align-items:center;gap:10px;',
  'padding:8px 14px;background:#1B2430;color:#E8EEF6;font:12.5px/1.5 -apple-system,BlinkMacSystemFont,',
  '\'Segoe UI\',\'Microsoft YaHei\',sans-serif;box-shadow:0 -2px 12px rgba(0,0,0,.18)">',
  '<strong style="font-weight:700">静态预览稿</strong>',
  '<span style="opacity:.82">真实 CSS/JS 快照 + 演示数据，不连后端。',
  '可看：①看板「待处理」列 8 张卡片（列内滚动、卡片不被压扁）；',
  '②「需求」编辑页的 SunEditor（表格/无边框整页书写）；',
  '③「周回顾」的「进行中」与「本周完成」。</span>',
  '<span style="margin-left:auto;opacity:.62">' + new Date().toISOString().slice(0, 16).replace("T", " ") + "</span>",
  "</div>"
].join("");
const bodyClose = html.lastIndexOf("</body>");
html = html.slice(0, bodyClose) + banner + "\n</body>" + html.slice(bodyClose + "</body>".length);

fs.writeFileSync(OUT, html, "utf8");
console.log("已生成 " + OUT + "  （" + Math.round(Buffer.byteLength(html, "utf8") / 1024) + " KB）");
