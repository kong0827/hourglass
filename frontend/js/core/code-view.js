/* 代码块只读展示：把 pre 里的源码拆成逐行 DOM（行号交给 CSS counter），顺带做轻量语法高亮。
   只服务阅读页 / 分享页等 HTML 渲染面；Univer 编辑器画布不走这里，导出/打印也不依赖本文件。 */

var KW = {
  sql: "select from where and or not null is in like between exists insert into values update set delete create table drop alter add column primary key foreign references default constraint unique index view join left right inner outer full cross on group by order having limit offset union all distinct as case when then else end asc desc count sum avg min max if begin commit rollback database use show describe explain with recursive over partition window int integer bigint varchar char text date datetime timestamp decimal number boolean blob convert cast coalesce nvl truncate merge true false",
  yaml: "true false null yes no on off",
  json: "true false null",
  js: "var let const function return if else for while do switch case break continue new this class extends super import export from async await try catch finally throw typeof instanceof in of delete void yield null undefined true false nan infinity interface type enum implements public private protected readonly static as namespace declare abstract get set require module exports console",
  java: "public private protected class interface enum extends implements import package static final void int long double float boolean char byte short new return if else for while do switch case break continue try catch finally throw throws this super null true false instanceof abstract synchronized volatile transient native default record var assert",
  python: "def class return if elif else for while break continue pass import from as try except finally raise with lambda global nonlocal assert del yield async await none true false and or not in is",
  shell: "if then else elif fi for while until do done case esac function in select time break continue return exit export local readonly shift source alias echo cd pwd set unset trap test",
  go: "package import func return var const type struct interface map chan go defer select switch case default if else for range break continue fallthrough goto true false nil int int64 string bool byte error make new len cap append copy delete panic recover",
  cpp: "int char bool float double void long short signed unsigned const static extern inline virtual override class struct union enum namespace using template typename public private protected new delete return if else for while do switch case break continue goto try catch throw this nullptr true false auto constexpr noexcept operator sizeof typedef friend mutable explicit static_cast dynamic_cast const_cast reinterpret_cast"
};
var KW_SETS = {};
function kwSet(lang) {
  if (!KW[lang]) return null;
  if (!KW_SETS[lang]) {
    var set = {};
    KW[lang].split(/\s+/).forEach(function (w) { if (w) set[w] = 1; });
    KW_SETS[lang] = set;
  }
  return KW_SETS[lang];
}

var LANG_ALIAS = {
  javascript: "js", jsx: "js", typescript: "ts", tsx: "ts",
  py: "python", bash: "shell", sh: "shell", zsh: "shell",
  c: "cpp", "c++": "cpp", csharp: "cpp", cs: "cpp",
  html: "html", xhtml: "html", xml: "xml", svg: "xml"
};

var CFG = {
  sql: { line: ["--"], block: [["/*", "*/"]], quotes: ["'", '"'], kw: "sql", ci: true },
  yaml: { line: ["#"], quotes: ["'", '"'], kw: "yaml", yamlKey: true },
  properties: { line: ["#", "!"], quotes: ["'", '"'], propsKey: true },
  json: { quotes: ['"'], kw: "json" },
  js: { line: ["//"], block: [["/*", "*/"]], quotes: ["'", '"', "`"], kw: "js" },
  ts: { line: ["//"], block: [["/*", "*/"]], quotes: ["'", '"', "`"], kw: "js" },
  java: { line: ["//"], block: [["/*", "*/"]], quotes: ["'", '"'], kw: "java" },
  python: { line: ["#"], quotes: ["'", '"'], kw: "python" },
  shell: { line: ["#"], quotes: ["'", '"'], kw: "shell", hashNeedsSpace: true },
  go: { line: ["//"], block: [["/*", "*/"]], quotes: ["'", '"', "`"], kw: "go" },
  cpp: { line: ["//"], block: [["/*", "*/"]], quotes: ["'", '"'], kw: "cpp" },
  css: { block: [["/*", "*/"]], quotes: ["'", '"'] },
  html: { tag: true },
  xml: { tag: true }
};

function cfgOf(lang) {
  var key = LANG_ALIAS[lang] || lang;
  return CFG[key] || null;
}

/* HTML/XML 标签段：标签名与属性值着色，尖括号、属性名保持正文色 */
function tagTokens(seg, out) {
  var i = 0, n = seg.length, nameDone = false;
  while (i < n) {
    var ch = seg.charAt(i);
    if (ch === "<" || ch === ">" || ch === "/" || ch === "!" || ch === "?") {
      out.push({ c: "", v: ch }); i++; continue;
    }
    if (ch === '"' || ch === "'") {
      var j = i + 1;
      while (j < n) {
        var c2 = seg.charAt(j);
        if (c2 === "\\") { j += 2; continue; }
        if (c2 === ch) { j++; break; }
        j++;
      }
      out.push({ c: "str", v: seg.slice(i, j) }); i = j; continue;
    }
    if (!nameDone && /[A-Za-z]/.test(ch)) {
      var m = i + 1;
      while (m < n && /[A-Za-z0-9_:.-]/.test(seg.charAt(m))) m++;
      out.push({ c: "tag", v: seg.slice(i, m) }); nameDone = true; i = m; continue;
    }
    out.push({ c: "", v: ch }); i++;
  }
}

function tokenize(text, lang) {
  var cfg = cfgOf(lang);
  if (!cfg) return null;
  var kw = cfg.kw ? kwSet(cfg.kw) : null;
  var out = [], i = 0, n = text.length, lineOnlyWs = true;
  function plain(v) {
    var last = out[out.length - 1];
    if (last && !last.c) last.v += v;
    else out.push({ c: "", v: v });
  }
  while (i < n) {
    var ch = text.charAt(i);
    if (ch === "\n") { plain("\n"); i++; lineOnlyWs = true; continue; }
    if (ch === " " || ch === "\t") { plain(ch); i++; continue; }
    if (cfg.block) {
      var hit = null;
      for (var b = 0; b < cfg.block.length; b++) {
        if (text.startsWith(cfg.block[b][0], i)) { hit = cfg.block[b]; break; }
      }
      if (hit) {
        var closeAt = text.indexOf(hit[1], i + hit[0].length);
        var bEnd = closeAt < 0 ? n : closeAt + hit[1].length;
        out.push({ c: "com", v: text.slice(i, bEnd) });
        i = bEnd; lineOnlyWs = false; continue;
      }
    }
    if (cfg.line) {
      var lc = null;
      for (var l = 0; l < cfg.line.length; l++) {
        var lp = cfg.line[l];
        if (!text.startsWith(lp, i)) continue;
        /* # 与 ! 只在行首或空白之后才算注释：shell 的 $#、属性值里的 ! 不误判 */
        if ((lp === "#" || lp === "!") && !(lineOnlyWs || /\s/.test(text.charAt(i - 1)))) continue;
        lc = lp; break;
      }
      if (lc) {
        var nl = text.indexOf("\n", i);
        var lEnd = nl < 0 ? n : nl;
        out.push({ c: "com", v: text.slice(i, lEnd) });
        i = lEnd; lineOnlyWs = false; continue;
      }
    }
    if (cfg.quotes && cfg.quotes.indexOf(ch) >= 0) {
      var q = ch, j = i + 1, multi = (q === "`");
      while (j < n) {
        var c2 = text.charAt(j);
        if (c2 === "\\") { j += 2; continue; }
        if (c2 === q) { j++; break; }
        if (c2 === "\n" && !multi) break;
        j++;
      }
      out.push({ c: "str", v: text.slice(i, j) });
      i = j; lineOnlyWs = false; continue;
    }
    if (/[0-9]/.test(ch)) {
      var dm = i + 1;
      while (dm < n && /[0-9A-Za-z_.]/.test(text.charAt(dm))) dm++;
      out.push({ c: "num", v: text.slice(i, dm) });
      i = dm; lineOnlyWs = false; continue;
    }
    if (/[A-Za-z_$@]/.test(ch)) {
      var im = i + 1;
      while (im < n && /[A-Za-z0-9_$]/.test(text.charAt(im))) im++;
      var word = text.slice(i, im);
      var cls = "";
      if (kw && kw[(cfg.ci ? word.toLowerCase() : word)]) cls = "kw";
      else if (cfg.yamlKey && lineOnlyWs) {
        var r1 = im;
        while (r1 < n && (text.charAt(r1) === " " || text.charAt(r1) === "\t")) r1++;
        if (text.charAt(r1) === ":" && text.charAt(r1 + 1) !== ":") cls = "key";
      } else if (cfg.propsKey && lineOnlyWs) {
        var r2 = im;
        while (r2 < n && (text.charAt(r2) === " " || text.charAt(r2) === "\t")) r2++;
        if (text.charAt(r2) === "=" || text.charAt(r2) === ":") cls = "key";
      }
      out.push({ c: cls, v: word });
      i = im; lineOnlyWs = false; continue;
    }
    if (cfg.tag && ch === "<") {
      if (text.startsWith("<!--", i)) {
        var ce = text.indexOf("-->", i + 4);
        var cEnd = ce < 0 ? n : ce + 3;
        out.push({ c: "com", v: text.slice(i, cEnd) });
        i = cEnd; lineOnlyWs = false; continue;
      }
      if (/[A-Za-z/!?]/.test(text.charAt(i + 1))) {
        var ge = text.indexOf(">", i + 1);
        var gEnd = ge < 0 ? n : ge + 1;
        tagTokens(text.slice(i, gEnd), out);
        i = gEnd; lineOnlyWs = false; continue;
      }
    }
    plain(ch); i++; lineOnlyWs = false;
  }
  return out;
}

/* 跨行 token（块注释、模板串）按 \n 拆进各行；末尾空行丢掉，避免多画一行 */
function splitTokens(tokens) {
  var lines = [[]];
  for (var t = 0; t < tokens.length; t++) {
    var tok = tokens[t];
    var parts = String(tok.v).split("\n");
    for (var k = 0; k < parts.length; k++) {
      if (k > 0) lines.push([]);
      if (parts[k]) lines[lines.length - 1].push({ c: tok.c, v: parts[k] });
    }
  }
  if (lines.length && !lines[lines.length - 1].length) lines.pop();
  return lines;
}

/* 原地重建 pre 的代码内容并返回纯文本；调用方负责头部（折叠、语言、按钮） */
export function renderCodeLines(pre, lang) {
  if (!pre) return "";
  var code = pre.querySelector("code");
  if (!code) {
    code = document.createElement("code");
    while (pre.firstChild) code.appendChild(pre.firstChild);
    pre.appendChild(code);
  }
  var text = String(code.textContent || "").replace(/\r\n?/g, "\n");
  if (!text) return "";
  var tokens = tokenize(text, lang);
  var lines = tokens ? splitTokens(tokens) : splitTokens([{ c: "", v: text }]);
  var frag = document.createDocumentFragment();
  for (var i = 0; i < lines.length; i++) {
    var row = document.createElement("span");
    row.className = "code-line" + (lines[i].length ? "" : " is-empty");
    for (var t = 0; t < lines[i].length; t++) {
      var tok = lines[i][t];
      if (tok.c) {
        var sp = document.createElement("span");
        sp.className = "tok-" + tok.c;
        sp.textContent = tok.v;
        row.appendChild(sp);
      } else {
        row.appendChild(document.createTextNode(tok.v));
      }
    }
    frag.appendChild(row);
    /* 行间换行放在行外：flex 容器里纯空白文本不渲染，但 textContent 复制仍然保留换行 */
    if (i < lines.length - 1) frag.appendChild(document.createTextNode("\n"));
  }
  while (code.firstChild) code.removeChild(code.firstChild);
  code.appendChild(frag);
  return text;
}
