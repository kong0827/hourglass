/* 文档粘贴三源保真深度验证：Markdown / 企业微信文档 / 飞书文档
   覆盖：不同来源的剪贴板负载（纯文本 Markdown、Markdown 渲染 HTML、企微富样式 HTML、飞书富样式 HTML）
        多类型内容（标题/段落/行内样式/颜色/高亮/字号/字体/对齐/列表/待办/代码块/表格合并/图片/链接/引用/分割线/分栏/折叠/高亮块/提及/附件）
        显示保真、可编辑（键入/删除/撤销）、保存→重新打开→再编辑不丢内容与格式。
   运行前需 8081 预览 + 8080 后端 + 3307 MySQL 在线。
   数据：E2Ews01 + e2eowner，文档标题前缀 E2EPaste3，脚本自建并清理。
   环境变量：SHOT_DIR 截图输出目录；ONLY=A,B,C,D 只跑指定分段。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const WS = "E2Ews01";
const OWNER = "e2eowner";
const OWNER_ID = "Ue2eowner01";
const PASS = process.env.E2E_PASS || "hourglassdemo";
const REQ_ID = "E2Epaste3req01";
const REQ_NAME = "E2EPaste3三源粘贴项目";
const T_PREFIX = "E2EPaste3";
const SHOT_DIR = process.env.SHOT_DIR || "/tmp/hg-paste3-shots";
const EVID_DIR = process.env.EVID_DIR || "/tmp/hg-paste3-evidence";
const ONLY = (process.env.ONLY || "").split(",").map(s => s.trim()).filter(Boolean);
const EDITOR = "#reqDocReaderBody .vditor-wysiwyg .vditor-reset";
const ATT_DIR = process.env.ATTACH_DIR || "/tmp/hg-doc-p1p2-attachments";
const MYSQL = ["/usr/local/mysql/bin/mysql", "--no-defaults", "-h", "127.0.0.1", "-P", "3307",
  "-u", "hourglass", "-phourglass123", "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOT_DIR, { recursive: true });
fs.mkdirSync(EVID_DIR, { recursive: true });

function mysql(q){
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
}
let curSection = "";
let failed = 0, passed = 0;
const failures = [];
const assert = (cond, msg) => {
  if(!cond){ failed++; failures.push({ section: curSection, msg }); console.log("  FAIL " + msg); }
  else { passed++; console.log("  PASS " + msg); }
};
const section = t => { curSection = t; console.log("\n== " + t + " =="); };
const info = (msg, v) => console.log("  INFO " + msg + (v === undefined ? "" : " " + (typeof v === "string" ? v : JSON.stringify(v))));

/* ---------- PNG / fixture 素材 ---------- */
function crc32(buf){
  let crc = 0xFFFFFFFF;
  for(let n = 0; n < buf.length; n++){
    let c = (crc ^ buf[n]) & 0xFF;
    for(let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data){
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function makePng(w, h){
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for(let y = 0; y < h; y++){
    const off = y * (w * 3 + 1);
    raw[off] = 0;
    for(let x = 0; x < w; x++){
      const p = off + 1 + x * 3;
      const inBox = x > w * 0.25 && x < w * 0.75 && y > h * 0.25 && y < h * 0.75;
      raw[p] = inBox ? 250 : 37;
      raw[p + 1] = inBox ? 250 : 69;
      raw[p + 2] = inBox ? 250 : 211;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}
const pngBuf = makePng(240, 160);
const pngB64 = pngBuf.toString("base64");
const rgb = hex => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };

/* ---------- 夹具：四个来源的剪贴板负载 ---------- */
const MD_PLAIN = [
  "# MD标题一级 P-MD-01",
  "",
  "## MD标题二级 P-MD-02",
  "",
  "段落一包含 **粗体MD**、*斜体MD*、~~删除线MD~~、`行内代码MD` 和 [链接MD](https://example.com/md-link \"链接标题\")。",
  "",
  "> 引用第一行 P-MD-QUOTE",
  "> 引用第二行",
  "",
  "- 无序项一 P-MD-UL1",
  "  - 嵌套项二 P-MD-UL2",
  "    - 深层项三 P-MD-UL3",
  "- 无序项四",
  "1. 有序项一 P-MD-OL1",
  "2. 有序项二",
  "- [x] 已完成任务 P-MD-TASK1",
  "- [ ] 未完成任务 P-MD-TASK2",
  "",
  "```js",
  "function mdPaste(a, b) {",
  "  return a + b;",
  "}",
  "```",
  "",
  "| 姓名 | 分数 | 备注 |",
  "| --- | --- | --- |",
  "| 甲 | 90 | **优秀** |",
  "| 乙 | 80 | `合格` |",
  "",
  "---",
  "",
  "<u>下划线MD</u> <mark>高亮MD</mark> <font color=\"#D92D20\">红字MD</font>",
  "",
  "换行符测试：第一行<br>第二行",
  ""
].join("\n");

const MD_HTML = [
  "<!--StartFragment-->",
  '<meta charset="utf-8">',
  "<h1>HTML标题一 P-MDH-01</h1>",
  "<h2>HTML标题二 P-MDH-02</h2>",
  "<p>段落含 <strong>粗体HTML</strong> <em>斜体HTML</em> <del>删除线HTML</del> <code>行内代码HTML</code> <a href=\"https://example.com/html-link\" title=\"HTML链接标题\">链接HTML</a></p>",
  "<blockquote><p>引用段落 P-MDH-QUOTE</p></blockquote>",
  "<ul>",
  "<li>普通列表 P-MDH-UL1</li>",
  '<li class="task-list-item"><input type="checkbox" checked disabled> 已完成 P-MDH-TASK1</li>',
  '<li class="task-list-item"><input type="checkbox" disabled> 未完成 P-MDH-TASK2</li>',
  "</ul>",
  '<ol start="3"><li>第三项 P-MDH-OL3</li><li>第四项</li></ol>',
  '<pre><code class="language-python">def md_html(x):\n    return x * 2\n</code></pre>',
  "<table>",
  "<thead><tr><th>列一</th><th>列二</th></tr></thead>",
  "<tbody><tr><td>A1</td><td><strong>B1</strong></td></tr><tr><td>A2</td><td><a href=\"https://example.com/cell\">C2</a></td></tr></tbody>",
  "</table>",
  "<hr>",
  "<p>行内格式：<u>下划线HTML</u> <mark>高亮HTML</mark> <sub>下标HTML</sub> <sup>上标HTML</sup> <s>删除HTML</s> <br>换行后文字</p>",
  `<p><img src="data:image/png;base64,${pngB64}" alt="HTML图 P-MDH-IMG" width="120" height="80"></p>`,
  "<!--EndFragment-->"
].join("\n");
const MD_HTML_PLAIN = "HTML标题一 P-MDH-01\nHTML标题二 P-MDH-02\n段落含 粗体HTML 斜体HTML 删除线HTML 行内代码HTML 链接HTML\n引用段落 P-MDH-QUOTE\n普通列表 P-MDH-UL1\n已完成 P-MDH-TASK1\n未完成 P-MDH-TASK2\n第三项 P-MDH-OL3\n第四项\ndef md_html(x): return x * 2\n列一 列二 A1 B1 A2 C2\n行内格式：下划线HTML 高亮HTML 下标HTML 上标HTML 删除HTML 换行后文字";

const WECOM_HTML = [
  '<meta charset="utf-8">',
  "<style>",
  ".wc-doc{font-family:\"PingFang SC\",\"Microsoft YaHei\",sans-serif;font-size:14px;color:#1F2329;line-height:1.7;}",
  ".wc-title{font-size:24px;color:#175CD3;font-weight:700;}",
  ".wc-h2{font-size:18px;font-weight:600;color:#101828;}",
  ".wc-red{color:#D92D20;}",
  ".wc-hl{background-color:#FEF0C7;}",
  ".wc-table{border-collapse:collapse;}",
  ".wc-table td,.wc-table th{border:1px solid #D0D5DD;padding:6px;font-size:10.5pt;}",
  ".wc-table th{background-color:#F2F4F7;font-weight:600;text-align:left;}",
  ".wc-quote{border-left:3px solid #98A2B3;padding-left:10px;color:#475467;}",
  ".wc-list li{margin-bottom:4px;}",
  "p.wc-pad{padding:4px 0;}",
  "</style>",
  '<div class="wc-doc">',
  '<h1 class="wc-title">企微文档标题 P-WC-01</h1>',
  '<h2 class="wc-h2">二级标题 P-WC-02</h2>',
  '<p>段落：<span class="wc-red" style="font-weight:bold">企微红字加粗</span>、<em>企微斜体</em>、<u>企微下划线</u>、<s>企微删除线</s>、<span class="wc-hl">企微黄色高亮</span>、<font color="#067647">企微绿字</font>、<span style="font-size:18px">企微大字18px</span>、<span style="font-family:\'Courier New\'">等宽字体</span>。</p>',
  '<p style="text-align:center">居中对齐段落 P-WC-CENTER</p>',
  '<p style="text-align:right">右对齐段落 P-WC-RIGHT</p>',
  '<blockquote class="wc-quote">企微引用块 P-WC-QUOTE</blockquote>',
  '<ul class="wc-list"><li>企微无序一 P-WC-UL1<ul><li>企微嵌套无序二 P-WC-UL2</li></ul></li><li>企微无序三</li></ul>',
  "<ol><li>企微有序一 P-WC-OL1</li><li>企微有序二</li></ol>",
  '<ul class="wc-todo"><li><input type="checkbox" checked disabled> 企微已完成待办 P-WC-TODO1</li><li><input type="checkbox" disabled> 企微未完成待办 P-WC-TODO2</li></ul>',
  '<pre><code class="language-javascript">function wecomDoc(x) {\n  return x * 3;\n}</code></pre>',
  '<table class="wc-table" border="1" cellspacing="0" cellpadding="6">',
  '<colgroup><col style="width:120px"><col style="width:90px"><col style="width:150px"></colgroup>',
  "<tbody>",
  '<tr><th>项目</th><th>数量</th><th style="background-color:#D1E9FF">备注</th></tr>',
  '<tr><td rowspan="2" style="background-color:#F2F4F7">合并行 P-WC-MERGE</td><td style="text-align:right;color:#D92D20">3</td><td><strong>正常</strong></td></tr>',
  '<tr><td>4</td><td><span style="color:#175CD3">第二行</span></td></tr>',
  '<tr><td colspan="2" style="text-align:center">合并列 P-WC-COLSPAN2</td><td>末格</td></tr>',
  "</tbody></table>",
  `<p><img src="data:image/png;base64,${pngB64}" alt="企微图 P-WC-IMG" width="120" height="80"></p>`,
  '<p>链接：<a href="https://work.weixin.qq.com/">企微文档链接</a> 与 <a href="https://example.com/file.pdf">附件文件.pdf</a></p>',
  "<hr>",
  '<p><span style="background-color:#F2F4F7;color:#344054">@张三</span> 提到你 P-WC-MENTION</p>',
  '<div style="display:flex;gap:12px"><div style="flex:1;background-color:#F9FAFB;padding:8px">企微分栏左 P-WC-COL-L</div><div style="flex:1;background-color:#F9FAFB;padding:8px">企微分栏右 P-WC-COL-R</div></div>',
  "</div>"
].join("\n");
const WECOM_PLAIN = "企微文档标题 P-WC-01\n二级标题 P-WC-02\n段落：企微红字加粗、企微斜体、企微下划线、企微删除线、企微黄色高亮、企微绿字、企微大字18px、等宽字体。\n居中对齐段落 P-WC-CENTER\n右对齐段落 P-WC-RIGHT\n企微引用块 P-WC-QUOTE\n企微无序一 P-WC-UL1 企微嵌套无序二 P-WC-UL2 企微无序三\n企微有序一 P-WC-OL1 企微有序二\n企微已完成待办 P-WC-TODO1 企微未完成待办 P-WC-TODO2\nfunction wecomDoc(x) { return x * 3; }\n项目 数量 备注 合并行 P-WC-MERGE 3 正常 4 第二行 合并列 P-WC-COLSPAN2 末格\n企微图 P-WC-IMG\n链接：企微文档链接 与 附件文件.pdf\n@张三 提到你 P-WC-MENTION\n企微分栏左 P-WC-COL-L 企微分栏右 P-WC-COL-R";

const FEISHU_HTML = [
  '<meta charset="utf-8">',
  "<style>",
  ".lark-doc{font-family:\"PingFang SC\",\"Microsoft YaHei\",sans-serif;color:#1F2329;font-size:15px;line-height:1.7;}",
  ".lark-doc-title{font-size:26px;font-weight:700;color:#1F2329;}",
  ".lark-doc-h2{font-size:20px;font-weight:600;}",
  ".lark-doc-h3{font-size:17px;font-weight:600;}",
  ".lark-code-inline{background-color:#F2F3F5;color:#D83931;padding:2px 4px;border-radius:3px;font-family:Menlo,Consolas,monospace;}",
  ".lark-link{color:#3370FF;text-decoration:none;}",
  ".lark-mention{color:#3370FF;background-color:#EBF1FF;padding:0 4px;border-radius:3px;}",
  ".lark-hl{background-color:#FFF3C4;}",
  ".lark-callout{background-color:#F0F4FF;border-left:4px solid #3370FF;padding:10px 14px;border-radius:6px;}",
  ".lark-quote{border-left:3px solid #D0D3D6;color:#646A73;padding-left:12px;margin:10px 0;}",
  ".lark-table{border-collapse:collapse;width:100%;}",
  ".lark-table td,.lark-table th{border:1px solid #DEE0E3;padding:8px 10px;vertical-align:middle;}",
  ".lark-table th{background-color:#F5F6F7;font-weight:600;}",
  "</style>",
  '<div class="lark-doc">',
  '<h1 class="lark-doc-title">飞书文档标题 P-FS-01</h1>',
  '<h2 class="lark-doc-h2">飞书标题二 P-FS-02</h2>',
  '<h3 class="lark-doc-h3">飞书标题三 P-FS-03</h3>',
  '<p>飞书正文：<span style="font-weight:bold;color:#D83931">红字粗体</span> <em>斜体</em> <u>下划线</u> <s>删除线</s> <code class="lark-code-inline">inlineCode()</code> <span class="lark-mention">@张三</span> <span class="lark-hl">黄色高亮</span> <a class="lark-link" href="https://www.feishu.cn/">飞书链接</a></p>',
  '<p>字号：<span style="font-size:20px">20px飞书文字</span> 颜色：<span style="color:#00B96B">绿色文字</span></p>',
  '<p style="text-align:center">飞书居中对齐 P-FS-CENTER</p>',
  '<blockquote class="lark-quote"><p>飞书引用段落 P-FS-QUOTE</p></blockquote>',
  '<div class="lark-callout"><div><strong>💡 提示</strong></div><div>飞书高亮块内容 P-FS-CALLOUT</div></div>',
  "<ul><li>飞书无序一 P-FS-UL1<ul><li>飞书嵌套二 P-FS-UL2</li></ul></li><li>飞书无序三</li></ul>",
  "<ol><li>飞书有序一 P-FS-OL1</li><li>飞书有序二</li></ol>",
  '<ul><li><input type="checkbox" checked disabled> 飞书已完成待办 P-FS-TODO1</li><li><input type="checkbox" disabled> 飞书未完成待办 P-FS-TODO2</li></ul>',
  '<pre><code class="language-typescript">function feishuPaste(name: string): string {\n  return "hi " + name;\n}</code></pre>',
  '<table class="lark-table"><colgroup><col width="140"><col width="100"><col width="180"></colgroup><thead><tr><th>负责人</th><th>状态</th><th>说明</th></tr></thead><tbody>',
  '<tr><td rowspan="2" style="background-color:#F5F6F7">张三 P-FS-MERGE</td><td style="color:#00B96B;text-align:center">已完成</td><td><strong>第一行</strong></td></tr>',
  '<tr><td style="text-align:center">进行中</td><td><span style="color:#D83931">风险</span></td></tr>',
  '<tr><td colspan="2" style="background-color:#FFF7E8">合计 P-FS-COLSPAN2</td><td>2 项</td></tr>',
  "</tbody></table>",
  "<hr>",
  `<p><img src="data:image/png;base64,${pngB64}" alt="飞书图 P-FS-IMG" width="140" height="90"></p>`,
  '<div class="lark-columns" style="display:flex;gap:12px"><div style="flex:1;background-color:#F7F8FA;padding:8px">分栏左 P-FS-COL-L</div><div style="flex:1;background-color:#F7F8FA;padding:8px">分栏右 P-FS-COL-R</div></div>',
  "<details open><summary>折叠块标题 P-FS-TOGGLE</summary><p>折叠块内容 P-FS-TOGGLE-BODY</p></details>",
  '<div class="bookmark"><a href="https://www.feishu.cn/product/docs">飞书云文档 P-FS-BOOKMARK</a><div>文档协作平台 P-FS-BOOKMARK-DESC</div></div>',
  '<p>文件附件：<a href="https://example.com/feishu-spec.pdf">飞书需求文档.pdf</a></p>',
  "</div>"
].join("\n");
const FEISHU_PLAIN = "飞书文档标题 P-FS-01\n飞书标题二 P-FS-02\n飞书标题三 P-FS-03\n飞书正文：红字粗体 斜体 下划线 删除线 inlineCode() @张三 黄色高亮 飞书链接\n字号：20px飞书文字 颜色：绿色文字\n飞书居中对齐 P-FS-CENTER\n飞书引用段落 P-FS-QUOTE\n💡 提示 飞书高亮块内容 P-FS-CALLOUT\n飞书无序一 P-FS-UL1 飞书嵌套二 P-FS-UL2 飞书无序三\n飞书有序一 P-FS-OL1 飞书有序二\n飞书已完成待办 P-FS-TODO1 飞书未完成待办 P-FS-TODO2\nfunction feishuPaste(name: string): string { return \"hi \" + name; }\n负责人 状态 说明 张三 P-FS-MERGE 已完成 第一行 进行中 风险 合计 P-FS-COLSPAN2 2 项\n飞书图 P-FS-IMG\n分栏左 P-FS-COL-L 分栏右 P-FS-COL-R\n折叠块标题 P-FS-TOGGLE 折叠块内容 P-FS-TOGGLE-BODY\n飞书云文档 P-FS-BOOKMARK 文档协作平台 P-FS-BOOKMARK-DESC\n文件附件：飞书需求文档.pdf";

/* ---------- API / 数据 ---------- */
function makeApi(origin, user, pass){
  const cookies = new Map();
  const cookieHeader = () => Array.from(cookies.entries()).map(([k, v]) => k + "=" + v).join("; ");
  const xsrf = () => decodeURIComponent(cookies.get("XSRF-TOKEN") || "");
  async function raw(method, p, body, opts = {}){
    const headers = Object.assign({ "Accept": "application/json" }, opts.headers || {});
    if(cookies.size) headers["Cookie"] = cookieHeader();
    if(method !== "GET") headers["X-XSRF-TOKEN"] = xsrf();
    let payload = body;
    if(body != null && !opts.form && !(body instanceof FormData)){
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(origin + p, { method, headers, body: payload, redirect: "manual" });
    const sc = typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie() : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")] : []);
    for(const line of sc){
      const pair = String(line).split(";")[0];
      const i = pair.indexOf("=");
      if(i > 0) cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    const text = await res.text();
    let json = null;
    try{ json = JSON.parse(text); }catch(e){ /* 非 JSON */ }
    return { res, json, text };
  }
  async function req(method, p, body, opts = {}){
    const { res, json, text } = await raw(method, p, body, opts);
    if(json && json.code !== 0 && json.code !== undefined){
      throw new Error((opts.label || (method + " " + p)) + " 失败：" + (json.message || text.slice(0, 120)));
    }
    if(!res.ok) throw new Error((opts.label || (method + " " + p)) + " HTTP " + res.status + " " + text.slice(0, 120));
    return json && json.data !== undefined ? json.data : json;
  }
  async function login(){
    await req("GET", "/api/health");
    return req("POST", "/api/auth/login",
      "username=" + encodeURIComponent(user) + "&password=" + encodeURIComponent(pass),
      { form: true, headers: { "Content-Type": "application/x-www-form-urlencoded" }, label: "登录 " + user });
  }
  return { req, raw, login, cookies };
}

function cleanup(extraDocIds = []){
  const docs = mysql(`SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE '${T_PREFIX}%'`)
    .split("\n").map(s => s.trim()).filter(Boolean);
  for(const id of extraDocIds) if(id && !docs.includes(id)) docs.push(id);
  if(docs.length){
    const docIn = docs.map(id => `'${id}'`).join(",");
    const cmtIds = mysql(`SELECT id FROM req_doc_comment WHERE doc_id IN (${docIn})`).split("\n").map(s => s.trim()).filter(Boolean);
    const cmtIn = cmtIds.length ? cmtIds.map(id => `'${id}'`).join(",") : "";
    const attRows = mysql(`SELECT id, stored_name FROM attachment WHERE (target_kind='doc' AND target_id IN (${docIn}))${cmtIn ? ` OR (target_kind='doc_comment' AND target_id IN (${cmtIn}))` : ""}`).split("\n").filter(Boolean);
    if(attRows.length){
      const ids = attRows.map(r => r.split("\t")[0]).filter(Boolean);
      mysql(`DELETE FROM attachment WHERE id IN (${ids.map(id => `'${id}'`).join(",")})`);
      for(const row of attRows){
        const name = row.split("\t")[1];
        if(name){ try{ fs.rmSync(path.join(ATT_DIR, name), { force: true }); }catch(e){} }
      }
    }
    mysql(`DELETE FROM work_activity WHERE entity_id IN (${docIn})${cmtIn ? ` OR entity_id IN (${cmtIn})` : ""}`);
    if(cmtIn) mysql(`DELETE FROM req_doc_comment WHERE id IN (${cmtIn})`);
    mysql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${docIn})`);
    mysql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${docIn})`);
    mysql(`DELETE FROM requirement_doc WHERE id IN (${docIn})`);
  }
  mysql(`DELETE FROM requirement WHERE id='${REQ_ID}'`);
}

function baseDocMd(anchor){
  return [
    "# 三源粘贴验证样张",
    "",
    `锚点段落：在这段之后粘贴外部内容。 ${anchor}`,
    "",
    `尾部段落：粘贴内容之后保留的结束标记 TAIL-${anchor}。`,
    ""
  ].join("\n");
}

async function main(){
  cleanup();
  const api = makeApi(BASE, OWNER, PASS);
  await api.login();
  await api.req("POST", "/api/workspaces/" + WS + "/select", {});
  mysql(`INSERT INTO requirement (id, workspace_id, name, description, status, release_check_policy, case_review_enabled, owner_user_id, sort_order)
    VALUES ('${REQ_ID}', '${WS}', '${REQ_NAME}', '三源粘贴保真 UI 验证临时项目', 'active', 'standard', 0, '${OWNER_ID}', 98)`);

  const docIds = [];
  async function createDoc(title, md){
    const created = await api.req("POST", "/api/req-docs", {
      reqId: REQ_ID, title, docType: "other", content: md, format: "markdown", status: "active"
    });
    const id = created.id;
    docIds.push(id);
    await api.req("PUT", `/api/req-docs/${id}?workspace=${WS}`, {
      title, content: md, format: "markdown", reqId: REQ_ID, updatedAt: created.updatedAt
    });
    await api.req("PUT", `/api/req-docs/${id}/publish?workspace=${WS}`, { published: true });
    return id;
  }

  const b = new Browser("p3");
  await b.start();

  async function toasts(){
    return b.evaluate(`Array.from(document.querySelectorAll("#toastWrap .toast")).map(e => e.textContent.trim())`);
  }
  async function mustClick(sel){
    const ok = await b.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
    if(!ok) throw new Error("找不到可点击元素：" + sel);
  }
  async function getSaved(id){
    const d = await api.req("GET", `/api/req-docs/${id}?workspace=${WS}`);
    if(d && typeof d === "object" && typeof d.content === "string") return d;
    return { content: String(d && d.doc ? d.doc.content || "" : d || "") };
  }
  async function inlineState(){
    return b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); if(!c) return null;
      return { cls: c.className, text: c.textContent.trim() }; })()`);
  }
  async function saveNow(label, expect){
    await b.pressKey("s", "KeyS", 4);
    const deadline = Date.now() + 12000;
    let last = "", ok = false;
    while(Date.now() < deadline){
      const st = await b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); return c ? c.className + "|" + c.textContent.trim() : ""; })()`);
      last = st;
      if(st.indexOf("is-saved") >= 0){
        if(!expect){ ok = true; break; }
        const id = CURRENT_DOC;
        const d = await getSaved(id);
        if(d.content.indexOf(expect) >= 0){ ok = true; break; }
        await sleep(200);
        continue;
      }
      if(st.indexOf("is-dirty") >= 0 && Date.now() > deadline - 6000) await b.click("#rrdInlineState");
      await sleep(150);
    }
    if(!ok){
      let cur = "";
      try{ const d = await getSaved(CURRENT_DOC); cur = String(d.content || "").slice(-200); }catch(e){ cur = "读回失败 " + e.message; }
      throw new Error("保存未完成：" + label + "（状态：" + last + "，期望包含 " + JSON.stringify(expect) + "，服务端尾部：" + JSON.stringify(cur) + "）");
    }
    await sleep(250);
  }
  async function editorText(){
    return b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); return r ? r.innerText : ""; })()`);
  }
  let CURRENT_DOC = "";
  let CURRENT_TITLE = "";

  async function openDoc(id, title){
    CURRENT_DOC = id; CURRENT_TITLE = title;
    const deadline = Date.now() + 30000;
    while(true){
      try{
        await b.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
        await b.waitFor(`(() => { const t = document.querySelector(".rrd-title-text");
          const i = document.getElementById("rrdLiveTitle");
          return (t && t.textContent === ${JSON.stringify(title)}) || (i && i.value === ${JSON.stringify(title)}); })()`, "打开文档 " + title, Math.min(9000, Math.max(1500, deadline - Date.now())));
        await b.waitFor(`!!document.querySelector(${JSON.stringify(EDITOR)})`, "正文编辑器", Math.min(9000, Math.max(1500, deadline - Date.now())));
        break;
      }catch(e){
        if(Date.now() > deadline) throw e;
        await sleep(500);
      }
    }
    await b.sleep(700);
  }
  async function reloadDoc(id, title){
    await b.evaluate(`(() => { window.__hgReloadMark = 1; return true; })()`);
    await b.call("Page.reload", { ignoreCache: true });
    await b.waitFor(`!window.__hgReloadMark && document.readyState === 'complete' && !!document.body && !!document.body.dataset.view`, "刷新后页面", 30000);
    await b.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "刷新后状态", 30000);
    const view = await b.evaluate(`document.body.dataset.view || ""`);
    if(view !== "requirements"){
      await b.evaluate(`import("./js/core/router.js").then(m => m.showView("requirements")); true`);
      await b.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 15000);
    }
    await b.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.reqsLoaded)`, "文档视图项目列表", 20000);
    await openDoc(id, title);
  }
  async function dispatchPaste(opts){
    return b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return { error: "no-root" };
      const dt = new DataTransfer();
      const html = ${JSON.stringify(opts.html || "")};
      const plain = ${JSON.stringify(opts.plain || "")};
      if(html) dt.setData("text/html", html);
      if(plain) dt.setData("text/plain", plain);
      const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
      try{ Object.defineProperty(ev, "clipboardData", { value: dt }); }catch(e){}
      root.dispatchEvent(ev);
      return { prevented: ev.defaultPrevented, htmlLen: html.length, plainLen: plain.length };
    })()`);
  }
  async function placeCaretAfter(text, occ = 0){
    let lastDiag = null;
    for(let attempt = 0; attempt < 3; attempt++){
      const VIS = `(host) => {
        if(!host) return false;
        if(host.closest("code[data-type='html-inline']")) return false;
        if(host.closest(".vditor-wysiwyg__pre")) return false;
        return true;
      }`;
      const found = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(EDITOR)});
        if(!root) return "no-root";
        const vis = ${VIS};
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n, hit = 0, target = null, idx = -1;
        while((n = walker.nextNode())){
          if(!vis(n.parentElement)) continue;
          let from = 0, i;
          while((i = n.textContent.indexOf(${JSON.stringify(text)}, from)) >= 0){
            const end = i + ${JSON.stringify(text)}.length;
            let rc = null;
            try{ const r = document.createRange(); r.setStart(n, end - 1); r.setEnd(n, end); rc = r.getBoundingClientRect(); }catch(e){}
            if(!rc || !rc.width || !rc.height){ from = i + 1; continue; }
            if(hit === ${occ}){ target = n; idx = i; break; }
            hit++; from = i + 1;
          }
          if(target) break;
        }
        if(!target) return "not-found";
        const host = target.parentElement;
        if(host && host.scrollIntoView) host.scrollIntoView({ block: "center", inline: "nearest" });
        return "ok";
      })()`);
      if(found !== "ok") throw new Error("定位文本失败：" + text + " -> " + found);
      await sleep(280);
      const pos = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(EDITOR)});
        const vis = ${VIS};
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n, hit = 0, target = null, idx = -1;
        while((n = walker.nextNode())){
          if(!vis(n.parentElement)) continue;
          let from = 0, i;
          while((i = n.textContent.indexOf(${JSON.stringify(text)}, from)) >= 0){
            const end = i + ${JSON.stringify(text)}.length;
            let rc = null;
            try{ const r = document.createRange(); r.setStart(n, end - 1); r.setEnd(n, end); rc = r.getBoundingClientRect(); }catch(e){}
            if(!rc || !rc.width || !rc.height){ from = i + 1; continue; }
            if(hit === ${occ}){ target = n; idx = i; break; }
            hit++; from = i + 1;
          }
          if(target) break;
        }
        if(!target) return { error: "not-found" };
        const end = idx + ${JSON.stringify(text)}.length;
        const r = document.createRange();
        r.setStart(target, end - 1); r.setEnd(target, end);
        const rect = r.getBoundingClientRect();
        if(!rect || !rect.width) return { error: "no-rect" };
        const x = rect.right - Math.min(2, rect.width / 3), y = rect.top + rect.height / 2;
        return { x, y };
      })()`);
      if(!pos || pos.error) throw new Error("定位光标失败：" + text + " -> " + JSON.stringify(pos));
      await b.clickAt(pos.x, pos.y);
      await sleep(260);
      const selOk = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(EDITOR)});
        const sel = window.getSelection();
        if(!root || !sel || !sel.rangeCount) return false;
        const node = sel.anchorNode;
        const inEditor = node && (root.contains(node) || root.contains(node.parentElement));
        const active = document.activeElement;
        const activeIn = active && (active === root || root.contains(active) || (active.closest && active.closest(".vditor-wysiwyg")));
        return !!(inEditor && activeIn);
      })()`);
      if(selOk) return pos;
      lastDiag = { pos, selOk };
      await sleep(200);
    }
    throw new Error("光标未能落入正文：" + text + " -> " + JSON.stringify(lastDiag));
  }
  /* 取某个 token 所在位置的渲染信息（可见文本节点优先，排除 HTML 块源码副本） */
  async function inspectToken(token, occ = 0){
    return b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return { missing: true, reason: "no-root" };
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n, matches = [];
      while((n = walker.nextNode())){
        const t = n.textContent || "";
        let from = 0, i;
        while((i = t.indexOf(${JSON.stringify(token)}, from)) >= 0){ matches.push(n); from = i + 1; }
      }
      const vis = matches.filter(x => {
        const p = x.parentElement;
        if(!p) return false;
        if(p.closest("code[data-type='html-inline']")) return false;
        if(p.closest(".vditor-wysiwyg__pre") && !p.closest(".vditor-wysiwyg__preview")) return false;
        const pre = p.closest("pre");
        if(pre && !pre.classList.contains("vditor-wysiwyg__preview") && pre.closest(".vditor-wysiwyg__block")) return false;
        try{
          const r = document.createRange(); r.selectNodeContents(x);
          const rc = r.getBoundingClientRect();
          if(!rc.width && !rc.height) return false;
        }catch(e){}
        return true;
      });
      const pool = vis.length ? vis : matches;
      const target = pool[${occ}] || null;
      if(!target) return { missing: true, count: matches.length };
      const el = target.parentElement;
      const cs = getComputedStyle(el);
      let bgEl = el, bg = cs.backgroundColor;
      while(bgEl && (bg === "rgba(0, 0, 0, 0)" || bg === "transparent")){
        if(bgEl === root) break;
        bgEl = bgEl.parentElement;
        if(bgEl) bg = getComputedStyle(bgEl).backgroundColor;
      }
      const styleEl = el.closest("span[data-hg-style], span[style]");
      let block = el;
      while(block && block !== root && !/^(P|DIV|H[1-6]|LI|BLOCKQUOTE|TD|TH|PRE)$/.test(block.tagName)) block = block.parentElement;
      const a = el.closest("a");
      const code = el.closest("code");
      const pre = el.closest("pre");
      const table = el.closest("table");
      return {
        missing: false, count: matches.length, tag: el.tagName, cls: String(el.className || "").slice(0, 80),
        ownStyle: el.getAttribute("style") || "", styleSpan: styleEl ? (styleEl.getAttribute("style") || "") : "",
        color: cs.color, backgroundColor: bg, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
        textDecoration: cs.textDecorationLine || cs.textDecoration, fontStyle: cs.fontStyle,
        fontFamily: cs.fontFamily, textAlign: block ? getComputedStyle(block).textAlign : "",
        blockTag: block ? block.tagName : "", href: a ? a.getAttribute("href") : "",
        inCode: !!code, inPre: !!pre, inTable: !!table
      };
    })()`);
  }
  async function domSummary(){
    return b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return null;
      const txt = el => (el ? el.innerText : "");
      const clean = s => String(s == null ? "" : s).replace(/\u200b/g, "").trim();
      const allText = txt(root);
      const q = (sel) => Array.from(root.querySelectorAll(sel));
      const visibleTexts = (sel) => q(sel).filter(el => !el.closest(".vditor-wysiwyg__pre") || el.closest(".vditor-wysiwyg__preview"))
        .map(el => ({ tag: el.tagName, text: txt(el).trim().slice(0, 80), cls: String(el.className || "").slice(0, 60), style: el.getAttribute("style") || "" }));
      const imgs = q("img").map(img => ({
        alt: img.getAttribute("alt") || "", src: (img.getAttribute("src") || "").slice(0, 120),
        attrW: img.getAttribute("width") || "", attrH: img.getAttribute("height") || "",
        rectW: Math.round(img.getBoundingClientRect().width), rectH: Math.round(img.getBoundingClientRect().height),
        loaded: img.complete && img.naturalWidth > 0
      }));
      const tables = q("table").map(t => ({
        text: txt(t).replace(/\\s+/g, " ").trim().slice(0, 120),
        rows: t.querySelectorAll("tr").length,
        cells: t.querySelectorAll("td,th").length,
        merges: Array.from(t.querySelectorAll("td,th")).filter(c => c.rowSpan > 1 || c.colSpan > 1)
          .map(c => ({ text: txt(c).trim().slice(0, 30), rs: c.rowSpan, cs: c.colSpan })),
        styleSpan: t.getAttribute("style") || "",
        cols: Array.from(t.querySelectorAll("col")).map(c => c.getAttribute("style") || c.getAttribute("width") || ""),
        cellSample: Array.from(t.querySelectorAll("td,th")).slice(0, 8).map(c => ({
          text: txt(c).trim().slice(0, 20), bg: getComputedStyle(c).backgroundColor, align: getComputedStyle(c).textAlign,
          color: getComputedStyle(c).color
        }))
      }));
      const codeBlocks = q(".vditor-wysiwyg__block[data-type='code-block'], pre").map(c => ({
        text: c.innerText.replace(/\\s+/g, " ").trim().slice(0, 120),
        cls: String(c.className || "").slice(0, 80),
        lang: (c.querySelector("[class*=language-]") || {}).className || (c.getAttribute("data-lang") || "")
      })).filter((x, i, arr) => x.text && arr.findIndex(y => y.text === x.text) === i);
      return {
        text: allText,
        h: [1,2,3,4,5,6].map(i => q("h" + i).map(e => clean(txt(e)).slice(0, 60))).flat(),
        strong: q("strong, b").map(e => txt(e).trim().slice(0, 40)).filter(Boolean).slice(0, 10),
        em: q("em, i").map(e => txt(e).trim().slice(0, 40)).filter(Boolean).slice(0, 10),
        del: q("del, s, strike").map(e => txt(e).trim().slice(0, 40)).filter(Boolean).slice(0, 10),
        inlineCode: q("code").filter(c => !c.closest(".vditor-wysiwyg__pre, .vditor-wysiwyg__preview") && c.getAttribute("data-type") !== "html-inline")
          .map(e => String(e.textContent || "").replace(/\u200b/g, "").trim().slice(0, 40)).filter(Boolean).slice(0, 10),
        codeDebug: q("code").slice(0, 16).map(c => ({ dt: c.getAttribute("data-type"), marker: c.getAttribute("data-marker"), inPre: !!c.closest("pre"), pc: (c.closest("pre") || {}).className || "", t: String(c.textContent || "").slice(0, 24) })),
        links: q("a").map(a => ({ text: txt(a).trim().slice(0, 40), href: a.getAttribute("href") || "", title: a.getAttribute("title") || "" })).slice(0, 10),
        imgs, tables, codeBlocks,
        lists: { ul: q("ul").length, ol: q("ol").length, li: q("li").length },
        checkboxes: q("input[type=checkbox]").map(c => ({ checked: c.checked || c.hasAttribute("checked"), disabled: c.disabled || c.hasAttribute("disabled") })),
        blockquotes: q("blockquote").map(e => clean(txt(e)).slice(0, 80)),
        hrs: q("hr").length,
        details: q("details").length,
        styleSpans: visibleTexts("span[data-hg-style]").slice(0, 30),
        htmlBlocks: q(".vditor-wysiwyg__block[data-type='html-block']").length,
        rawHtmlVisible: /<\\/?[a-z][a-z0-9]*[^>]*>/i.test(allText) ? allText.match(/<\\/?[a-z][a-z0-9]*[^>]*>/i)[0] : "",
        renderError: /not found render function|kramdown|IAL|\\(:|\\)\\{:/i.test(allText) ? allText.slice(0, 200) : ""
      };
    })()`);
  }
  async function shot(name){
    try{ await b.evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
    const s = await b.call("Page.captureScreenshot", { format: "png" });
    const out = path.join(SHOT_DIR, name + ".png");
    fs.writeFileSync(out, Buffer.from(s.data, "base64"));
    console.log("  SHOT " + out);
  }
  async function scrollEditorBottom(){
    await b.evaluate(`(() => { const w = document.querySelector("#reqDocReaderWrap, #reqDocReaderBody, .rrd-scroll, .rd-scroll"); if(w) w.scrollTop = w.scrollHeight;
      window.scrollTo(0, document.body.scrollHeight); return true; })()`);
    await b.sleep(300);
  }
  async function saveShotSummary(name){
    const s = await domSummary();
    fs.writeFileSync(path.join(EVID_DIR, name + ".json"), JSON.stringify(s, null, 2));
    return s;
  }
  /* 编辑验证：在 token 后键入一段文字，保存刷新后确认原内容与新文字都在 */
  async function editThenPersist(docId, title, anchorToken, typed){
    await placeCaretAfter(anchorToken);
    await b.sleep(200);
    await b.typeText(typed);
    await b.sleep(350);
    const typedVisible = (await editorText()).indexOf(typed.trim()) >= 0;
    assert(typedVisible, "粘贴内容中可直接键入文字（" + typed.trim() + "）");
    await saveNow("编辑后保存", typed.trim());
    const db = await getSaved(docId);
    assert(db.content.indexOf(typed.trim()) >= 0, "编辑后的文字落库");
    await reloadDoc(docId, title);
    const after = await editorText();
    assert(after.indexOf(typed.trim()) >= 0, "刷新后编辑文字仍在");
    return after;
  }

  async function ensureApp(){
    let ok = false;
    try{ ok = await b.evaluate(`!!(document.body && document.body.dataset.view && location.pathname.indexOf("/login") < 0)`); }catch(e){}
    if(!ok) await b.login(OWNER, PASS);
    const view = await b.evaluate(`document.body.dataset.view || ""`).catch(() => "");
    if(view !== "requirements"){
      await b.evaluate(`import("./js/core/router.js").then(m => m.showView("requirements")); true`);
    }
    await b.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 15000);
    await b.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.reqsLoaded)`, "文档列表", 20000);
  }
  async function openNewDoc(title, anchor){
    const id = await createDoc(title, baseDocMd(anchor));
    await ensureApp();
    await openDoc(id, title);
    await placeCaretAfter(`锚点段落：在这段之后粘贴外部内容。 ${anchor}`);
    return id;
  }
  async function waitPasted(marker, label){
    await b.waitFor(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); if(!r) return false; if(r.textContent.indexOf(${JSON.stringify(marker)}) >= 0) return true; return Array.from(r.querySelectorAll("img")).some(i => (i.getAttribute("alt") || "").indexOf(${JSON.stringify(marker)}) >= 0); })()`, label || ("粘贴内容 " + marker), 15000);
    await b.sleep(1800);
  }
  async function waitImages(){
    try{
      await b.waitFor(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); if(!r) return false; const imgs = Array.from(r.querySelectorAll("img")); return imgs.length > 0 && imgs.every(i => i.complete && i.naturalWidth > 0); })()`, "粘贴图片加载", 18000);
    }catch(e){ console.log("  INFO waitImages 超时：" + e.message); }
    await b.sleep(300);
  }
  async function nestedListOf(token){
    return b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const lis = Array.from(root.querySelectorAll("li")).filter(x => x.textContent.indexOf(${JSON.stringify(token)}) >= 0); const li = lis[lis.length - 1]; return li ? (li.parentElement.closest("li") ? "nested" : "flat") : "missing"; })()`);
  }
  async function codeLangOf(token){
    return b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); if(!root) return ""; const blk = Array.from(root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block'], pre")).find(x => x.textContent.indexOf(${JSON.stringify(token)}) >= 0); if(!blk) return ""; const c = blk.querySelector("[class*=language-]"); return ((c && c.className) || "") + "|" + (blk.getAttribute("data-lang") || "") + "|" + (blk.getAttribute("class") || ""); })()`);
  }
  async function breakBlockInfo(marker){
    return b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); if(!root) return null; const el = Array.from(root.querySelectorAll("p,div")).find(x => x.textContent.indexOf(${JSON.stringify(marker)}) >= 0); if(!el) return null; return { html: el.innerHTML.slice(0, 400), text: el.innerText, hasBr: !!el.querySelector("br") }; })()`);
  }
  async function cellInfo(text){
    return b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); if(!root) return null; const c = Array.from(root.querySelectorAll("td,th")).find(x => (x.innerText || "").indexOf(${JSON.stringify(text)}) >= 0); if(!c) return null; const cs = getComputedStyle(c); return { tag: c.tagName, bg: cs.backgroundColor, color: cs.color, align: cs.textAlign, rs: c.rowSpan, cs: c.colSpan, text: (c.innerText || "").trim().slice(0, 30) }; })()`);
  }
  async function tokenTag(token){
    return b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); if(!root) return null; const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while((n = w.nextNode())){ if((n.textContent || "").indexOf(${JSON.stringify(token)}) >= 0 && n.parentElement && !n.parentElement.closest(".vditor-wysiwyg__pre, code[data-type='html-inline']")){ const el = n.parentElement; const cs = getComputedStyle(el); return { tag: el.tagName, va: cs.verticalAlign, textDecoration: cs.textDecorationLine, html: el.outerHTML.slice(0, 160) }; } } return null; })()`);
  }
  async function sideBySide(tokenL, tokenR){
    return b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return { missing: true };
      const rectOf = (t) => {
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        while((n = w.nextNode())){
          const i = (n.textContent || "").indexOf(t);
          if(i >= 0){
            const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + t.length);
            const b = r.getBoundingClientRect();
            if(b.width || b.height) return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height };
          }
        }
        return null;
      };
      const a = rectOf(${JSON.stringify(tokenL)}), b = rectOf(${JSON.stringify(tokenR)});
      if(!a || !b) return { missing: true, a: !!a, b: !!b };
      const sameRow = Math.abs(a.top - b.top) < 12 && a.right <= b.left + 4;
      return { a, b, sameRow };
    })()`);
  }

  try{
    /* ================= A. Markdown 源码（纯文本粘贴） ================= */
    if(!ONLY.length || ONLY.includes("A")){
      section("A Markdown 源码纯文本粘贴（标题/行内/列表/待办/代码块/表格/引用/HTML标签）");
      const title = T_PREFIX + " Markdown源码粘贴";
      const anchor = "ANCHOR-MD";
      const id = await createDoc(title, baseDocMd(anchor));
      await b.login(OWNER, PASS);
      await b.evaluate(`import("./js/core/router.js").then(m => m.showView("requirements")); true`);
      await b.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 15000);
      await b.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.reqsLoaded)`, "文档列表", 20000);
      await openDoc(id, title);
      await placeCaretAfter(anchor);
      const pinfo = await dispatchPaste({ plain: MD_PLAIN });
      info("paste dispatch", pinfo);
      await b.waitFor(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); return r && r.innerText.indexOf("换行符测试") >= 0; })()`, "MD 内容进入正文", 12000);
      await b.sleep(700);
      await shot("A1-md-plain-pasted");
      const s1 = await saveShotSummary("A1-md-plain-dom");
      fs.writeFileSync(path.join(EVID_DIR, "A1-md-plain-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
      info("summary", { h: s1.h, strong: s1.strong, em: s1.em, del: s1.del, inlineCode: s1.inlineCode, links: s1.links, lists: s1.lists, checkboxes: s1.checkboxes, blockquotes: s1.blockquotes, hrs: s1.hrs, codeBlocks: s1.codeBlocks, rawHtmlVisible: s1.rawHtmlVisible, renderError: s1.renderError });
      assert(s1.h.includes("MD标题一级 P-MD-01") && s1.h.includes("MD标题二级 P-MD-02"), "标题 h1/h2 保留：" + JSON.stringify(s1.h));
      assert(s1.strong.some(x => x.indexOf("粗体MD") >= 0), "粗体保留");
      assert(s1.em.some(x => x.indexOf("斜体MD") >= 0), "斜体保留");
      assert(s1.del.some(x => x.indexOf("删除线MD") >= 0), "删除线保留");
      assert(s1.inlineCode.some(x => x.indexOf("行内代码MD") >= 0), "行内代码保留");
      assert(s1.links.some(x => x.href.indexOf("https://example.com/md-link") >= 0), "链接 href 保留：" + JSON.stringify(s1.links));
      assert(s1.blockquotes.some(x => x.indexOf("引用第一行 P-MD-QUOTE") >= 0), "引用块保留");
      assert(s1.lists.ul >= 2 && s1.lists.ol >= 1, "无序/有序列表存在：" + JSON.stringify(s1.lists));
      const nestedUl = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const lis = Array.from(root.querySelectorAll("li")).filter(x => x.textContent.indexOf("嵌套项二") >= 0); const li = lis[lis.length - 1]; return li ? (li.parentElement.closest("li") ? "nested" : "flat") : "missing"; })()`);
      info("嵌套列表", nestedUl);
      assert(nestedUl === "nested", "嵌套列表层级保留");
      assert(s1.checkboxes.length === 2 && s1.checkboxes.some(c => c.checked) && s1.checkboxes.some(c => !c.checked), "任务清单勾选态保留：" + JSON.stringify(s1.checkboxes));
      assert(s1.codeBlocks.some(c => c.text.indexOf("function mdPaste") >= 0), "代码块保留：" + JSON.stringify(s1.codeBlocks));
      const codeLang = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const b = Array.from(root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block'], pre")).find(x => x.textContent.indexOf("function mdPaste") >= 0); if(!b) return ""; return (b.querySelector("[class*=language-]") || {}).className || b.getAttribute("data-lang") || (b.getAttribute("class") || ""); })()`);
      info("代码块语言", codeLang);
      assert(/language-js|lang.*js/i.test(codeLang), "代码块语言 js 保留：" + codeLang);
      assert(s1.tables.length >= 1 && s1.tables[0].rows === 3 && s1.tables[0].cells === 9, "Markdown 表格 3 行 9 格：" + JSON.stringify(s1.tables[0] && { rows: s1.tables[0].rows, cells: s1.tables[0].cells }));
      assert(s1.tables.length >= 1 && s1.tables[0].text.indexOf("优秀") >= 0 && s1.tables[0].text.indexOf("合格") >= 0, "表格单元格内容保留");
      assert(s1.hrs >= 1, "分割线保留");
      assert(s1.rawHtmlVisible === "", "正文无裸露 HTML 标签：" + s1.rawHtmlVisible);
      assert(s1.renderError === "", "无 Vditor 渲染错误文本：" + s1.renderError);
      const u1 = await inspectToken("下划线MD");
      const m1 = await inspectToken("高亮MD");
      const f1 = await inspectToken("红字MD");
      info("MD HTML tags", { u: u1, m: m1, f: f1 });
      assert(!u1.missing && /underline/.test(u1.textDecoration), "Markdown 内 <u> 变下划线");
      assert(!m1.missing && m1.backgroundColor !== "rgba(0, 0, 0, 0)" && m1.backgroundColor !== "transparent", "Markdown 内 <mark> 变高亮底色：" + (m1 && m1.backgroundColor));
      assert(!f1.missing && f1.color === rgb("#D92D20"), "Markdown 内 <font color> 变红色：" + (f1 && f1.color));
      const brText = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const el = Array.from(root.querySelectorAll("p,div")).find(x => x.textContent.indexOf("换行符测试") >= 0); return el ? { html: el.innerHTML.slice(0, 300), text: el.innerText, hasBr: !!el.querySelector("br") } : null; })()`);
      info("br 文本", brText);
      assert(!!brText && brText.text.indexOf("第一行") >= 0 && brText.text.indexOf("第二行") >= 0, "硬换行 <br> 前后两行内容都在");
      assert(!!brText && (brText.hasBr || /第一行[^\S\n]*\n[^\S\n]*第二行/.test(brText.text)), "硬换行 <br> 形成真实换行（粘贴态）");

      await saveNow("MD 粘贴后保存", "换行符测试");
      const db1 = await getSaved(id);
      fs.writeFileSync(path.join(EVID_DIR, "A1-md-plain-saved.md"), db1.content || "");
      info("DB markdown head", (db1.content || "").slice(0, 900));
      assert(db1.content.indexOf("P-MD-01") >= 0 && db1.content.indexOf("P-MD-TASK1") >= 0, "MD 粘贴内容写回服务端");
      assert(db1.content.indexOf("<u>") < 0 && db1.content.indexOf("<mark>") < 0, "MD 内 HTML 标签已归一并写回");
      await reloadDoc(id, title);
      await shot("A2-md-plain-reloaded");
      const s2 = await saveShotSummary("A2-md-plain-reloaded-dom");
      fs.writeFileSync(path.join(EVID_DIR, "A2-md-plain-reloaded-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
      assert(s2.text.indexOf("P-MD-01") >= 0 && s2.text.indexOf("P-MD-QUOTE") >= 0 && s2.text.indexOf("P-MD-UL3") >= 0 && s2.text.indexOf("P-MD-TASK2") >= 0, "刷新后 MD 各块内容齐全");
      assert(s2.h.includes("MD标题一级 P-MD-01") && s2.checkboxes.length === 2 && s2.hrs >= 1, "刷新后标题/待办/分割线仍在");
      assert(s2.tables.length >= 1 && s2.tables[0].rows === 3, "刷新后表格仍在");
      assert(s2.codeBlocks.some(c => c.text.indexOf("function mdPaste") >= 0), "刷新后代码块仍在");
      const u2 = await inspectToken("下划线MD");
      const m2 = await inspectToken("高亮MD");
      const f2 = await inspectToken("红字MD");
      assert(/underline/.test(u2.textDecoration || ""), "刷新后下划线仍在");
      assert(m2.backgroundColor !== "rgba(0, 0, 0, 0)" && m2.backgroundColor !== "transparent", "刷新后高亮仍在");
      assert(f2.color === rgb("#D92D20"), "刷新后红字仍在");
      await editThenPersist(id, title, "锚点段落：在这段之后粘贴外部内容。 ANCHOR-MD", " EDIT-MD-OK");
    }

    /* ================= B. Markdown 渲染 HTML（浏览器复制 Markdown 预览） ================= */
    if(!ONLY.length || ONLY.includes("B")){
      section("B Markdown 渲染 HTML 粘贴（标题/行内/任务/有序起点/代码块/表格/图片/HTML 标签/换行）");
      const title = T_PREFIX + " Markdown渲染HTML粘贴";
      const anchor = "ANCHOR-MDH";
      const id = await openNewDoc(title, anchor);
      const pinfo = await dispatchPaste({ html: MD_HTML, plain: MD_HTML_PLAIN });
      info("paste dispatch", pinfo);
      assert(!!pinfo && pinfo.prevented === true, "富 HTML 走自研转换通道（preventDefault）");
      await waitPasted("P-MDH-IMG", "MD HTML 内容进入正文");
      await waitImages();
      await shot("B1-md-html-pasted");
      const s1 = await saveShotSummary("B1-md-html-dom");
      fs.writeFileSync(path.join(EVID_DIR, "B1-md-html-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
      info("summary", { h: s1.h, strong: s1.strong, em: s1.em, del: s1.del, inlineCode: s1.inlineCode, links: s1.links, lists: s1.lists, checkboxes: s1.checkboxes, blockquotes: s1.blockquotes, hrs: s1.hrs, codeBlocks: s1.codeBlocks, imgs: s1.imgs, tables: s1.tables, rawHtmlVisible: s1.rawHtmlVisible, renderError: s1.renderError });
      assert(s1.h.includes("HTML标题一 P-MDH-01") && s1.h.includes("HTML标题二 P-MDH-02"), "标题 h1/h2 保留：" + JSON.stringify(s1.h));
      assert(s1.strong.some(x => x.indexOf("粗体HTML") >= 0), "粗体保留");
      assert(s1.em.some(x => x.indexOf("斜体HTML") >= 0), "斜体保留");
      assert(s1.del.some(x => x.indexOf("删除线HTML") >= 0), "删除线保留");
      assert(s1.inlineCode.some(x => x.indexOf("行内代码HTML") >= 0), "行内代码保留：" + JSON.stringify(s1.inlineCode));
      const linkH = s1.links.find(l => l.href.indexOf("/html-link") >= 0);
      assert(!!linkH && linkH.title === "HTML链接标题", "链接 href 与 title 保留：" + JSON.stringify(s1.links));
      assert(s1.blockquotes.some(x => x.indexOf("引用段落 P-MDH-QUOTE") >= 0), "引用块保留");
      assert(s1.lists.ul >= 1 && s1.lists.ol >= 1, "无序/有序列表存在：" + JSON.stringify(s1.lists));
      assert(s1.checkboxes.length === 2 && s1.checkboxes.some(c => c.checked) && s1.checkboxes.some(c => !c.checked), "任务清单勾选态保留：" + JSON.stringify(s1.checkboxes));
      const olInfo = await b.evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(EDITOR)} + " ol")).map(o => ({ start: o.getAttribute("start") || "", first: (o.querySelector("li") ? o.querySelector("li").innerText.trim().slice(0, 20) : "") }))`);
      info("ol", olInfo);
      assert(olInfo.some(o => o.start === "3"), "有序列表 start=3 保留：" + JSON.stringify(olInfo));
      assert(s1.codeBlocks.some(c => c.text.indexOf("def md_html") >= 0), "代码块保留");
      const bLang = await codeLangOf("def md_html");
      info("代码块语言", bLang);
      assert(/language-python|lang.*python/i.test(bLang), "代码块语言 python 保留：" + bLang);
      assert(s1.tables.length >= 1 && s1.tables[0].rows === 3 && s1.tables[0].cells === 6, "HTML 表格 3 行 6 格（含表头）：" + JSON.stringify(s1.tables[0] && { rows: s1.tables[0].rows, cells: s1.tables[0].cells }));
      assert(s1.tables.length >= 1 && s1.tables[0].text.indexOf("A1") >= 0 && s1.tables[0].text.indexOf("B1") >= 0 && s1.tables[0].text.indexOf("C2") >= 0, "表格单元格内容保留");
      assert(s1.links.some(l => l.href.indexOf("/cell") >= 0), "表格内链接 href 保留");
      assert(s1.hrs >= 1, "分割线保留");
      const u1 = await inspectToken("下划线HTML");
      const mk1 = await inspectToken("高亮HTML");
      info("HTML inline styles", { u: u1, mark: mk1 });
      assert(!u1.missing && /underline/.test(u1.textDecoration || ""), "下划线保留：" + (u1 && u1.textDecoration));
      assert(!mk1.missing && mk1.backgroundColor !== "rgba(0, 0, 0, 0)" && mk1.backgroundColor !== "transparent", "高亮底色保留：" + (mk1 && mk1.backgroundColor));
      const subSup = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const out = {}; for(const t of ["下标HTML", "上标HTML"]){ const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while((n = w.nextNode())){ if((n.textContent || "").indexOf(t) >= 0){ const el = n.parentElement; out[t] = { tag: el.tagName, va: getComputedStyle(el).verticalAlign, html: el.outerHTML.slice(0, 160) }; break; } } } return out; })()`);
      info("sub/sup", subSup);
      assert(/SUP|super/i.test(((subSup["上标HTML"] || {}).tag || "") + "|" + ((subSup["上标HTML"] || {}).va || "")), "上标保留：" + JSON.stringify(subSup["上标HTML"]));
      assert(/SUB|sub/i.test(((subSup["下标HTML"] || {}).tag || "") + "|" + ((subSup["下标HTML"] || {}).va || "")), "下标保留：" + JSON.stringify(subSup["下标HTML"]));
      const brB = await breakBlockInfo("行内格式");
      info("br 文本", brB);
      assert(!!brB && brB.text.indexOf("删除HTML") >= 0 && brB.text.indexOf("换行后文字") >= 0, "行内格式与换行后文字都在");
      assert(!!brB && (brB.hasBr || /删除HTML[^\S\n]*\n[^\S\n]*换行后文字/.test(brB.text)), "br 形成真实换行");
      const imgB = s1.imgs.find(i => i.alt.indexOf("P-MDH-IMG") >= 0);
      assert(!!imgB && imgB.loaded && imgB.rectW >= 100 && imgB.rectW <= 160, "图片加载并保留宽度(120)：" + JSON.stringify(imgB));
      assert(!!imgB && !/^data:/.test(imgB.src) && /attachment/i.test(imgB.src), "data: 图片已转附件地址：" + (imgB && imgB.src));
      assert(s1.renderError === "", "无 Vditor 渲染错误文本：" + s1.renderError);

      await saveNow("MD HTML 粘贴后保存", "P-MDH-IMG");
      const db1 = await getSaved(id);
      fs.writeFileSync(path.join(EVID_DIR, "B1-md-html-saved.md"), db1.content || "");
      info("DB markdown head", (db1.content || "").slice(0, 1200));
      assert(db1.content.indexOf("P-MDH-01") >= 0 && db1.content.indexOf("P-MDH-TASK1") >= 0, "MD HTML 内容写回服务端");
      assert(!/data:image\//.test(db1.content), "保存后的 Markdown 不含 data:image 内联死链");
      assert(db1.content.indexOf("<u>") < 0, "Markdown 内 <u> 标签已归一写回");
      await reloadDoc(id, title);
      await waitImages();
      await shot("B2-md-html-reloaded");
      const s2 = await saveShotSummary("B2-md-html-reloaded-dom");
      fs.writeFileSync(path.join(EVID_DIR, "B2-md-html-reloaded-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
      assert(s2.text.indexOf("P-MDH-01") >= 0 && s2.text.indexOf("P-MDH-TASK2") >= 0 && s2.text.indexOf("A1") >= 0, "刷新后各块内容齐全");
      assert(s2.h.includes("HTML标题一 P-MDH-01") && s2.checkboxes.length === 2 && s2.tables.length >= 1 && s2.tables[0].rows === 3 && s2.codeBlocks.some(c => c.text.indexOf("def md_html") >= 0), "刷新后标题/待办/表格/代码块仍在");
      const imgB2 = s2.imgs.find(i => i.alt.indexOf("P-MDH-IMG") >= 0);
      assert(!!imgB2 && imgB2.loaded && imgB2.rectW >= 100 && imgB2.rectW <= 160, "刷新后图片仍加载且宽度保留：" + JSON.stringify(imgB2));
      const u2 = await inspectToken("下划线HTML");
      const mk2 = await inspectToken("高亮HTML");
      assert(/underline/.test(u2.textDecoration || ""), "刷新后下划线仍在");
      assert(mk2.backgroundColor !== "rgba(0, 0, 0, 0)" && mk2.backgroundColor !== "transparent", "刷新后高亮仍在");
      await editThenPersist(id, title, `锚点段落：在这段之后粘贴外部内容。 ${anchor}`, " EDIT-MDH-OK");
    }

    /* ================= C. 企业微信文档富样式 HTML ================= */
    if(!ONLY.length || ONLY.includes("C")){
      section("C 企业微信文档富样式 HTML 粘贴（样式表 class/颜色/字号/对齐/列表/待办/代码块/合并表格/图片/提及/分栏）");
      const title = T_PREFIX + " 企微文档粘贴";
      const anchor = "ANCHOR-WC";
      const id = await openNewDoc(title, anchor);
      const pinfo = await dispatchPaste({ html: WECOM_HTML, plain: WECOM_PLAIN });
      info("paste dispatch", pinfo);
      assert(!!pinfo && pinfo.prevented === true, "企微富样式 HTML 走自研转换通道（preventDefault）");
      await waitPasted("P-WC-01", "企微内容进入正文");
      await waitImages();
      await shot("C1-wecom-pasted");
      const s1 = await saveShotSummary("C1-wecom-dom");
      fs.writeFileSync(path.join(EVID_DIR, "C1-wecom-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
      info("summary", { h: s1.h, strong: s1.strong, em: s1.em, del: s1.del, inlineCode: s1.inlineCode, links: s1.links, lists: s1.lists, checkboxes: s1.checkboxes, blockquotes: s1.blockquotes, hrs: s1.hrs, codeBlocks: s1.codeBlocks, imgs: s1.imgs, tables: s1.tables, styleSpans: s1.styleSpans.slice(0, 12), rawHtmlVisible: s1.rawHtmlVisible, renderError: s1.renderError });
      assert(s1.h.includes("企微文档标题 P-WC-01") && s1.h.some(x => x.indexOf("二级标题 P-WC-02") >= 0), "标题 h1/h2 保留：" + JSON.stringify(s1.h));
      const h1 = await inspectToken("企微文档标题 P-WC-01");
      info("h1 style", h1);
      assert(!!h1 && !h1.missing && h1.color === rgb("#175CD3"), "h1 class 颜色 #175CD3 保留：" + (h1 && h1.color));
      assert(!!h1 && !h1.missing && parseFloat(h1.fontSize) >= 23 && parseFloat(h1.fontSize) <= 25, "h1 class 字号 24px 保留：" + (h1 && h1.fontSize));
      assert(!!h1 && !h1.missing && Number(h1.fontWeight) >= 600, "h1 class 加粗保留：" + (h1 && h1.fontWeight));
      const red = await inspectToken("企微红字加粗");
      info("red bold", red);
      assert(!!red && !red.missing && red.color === rgb("#D92D20") && Number(red.fontWeight) >= 600, "class+内联：红字加粗保留：" + JSON.stringify(red && { color: red.color, weight: red.fontWeight }));
      const emC = await inspectToken("企微斜体");
      assert(!!emC && !emC.missing && emC.fontStyle === "italic", "斜体保留：" + (emC && emC.fontStyle));
      const uC = await inspectToken("企微下划线");
      assert(!!uC && !uC.missing && /underline/.test(uC.textDecoration || ""), "下划线保留：" + (uC && uC.textDecoration));
      const sC = await inspectToken("企微删除线");
      assert(!!sC && !sC.missing && /line-through/.test(sC.textDecoration || ""), "删除线保留：" + (sC && sC.textDecoration));
      const hlC = await inspectToken("企微黄色高亮");
      assert(!!hlC && !hlC.missing && hlC.backgroundColor !== "rgba(0, 0, 0, 0)" && hlC.backgroundColor !== "transparent", "高亮底色保留：" + (hlC && hlC.backgroundColor));
      const greenC = await inspectToken("企微绿字");
      assert(!!greenC && !greenC.missing && greenC.color === rgb("#067647"), "font color 绿字保留：" + (greenC && greenC.color));
      const bigC = await inspectToken("企微大字18px");
      assert(!!bigC && !bigC.missing && parseFloat(bigC.fontSize) === 18, "字号 18px 保留：" + (bigC && bigC.fontSize));
      const monoC = await inspectToken("等宽字体");
      assert(!!monoC && !monoC.missing && /courier/i.test(monoC.fontFamily || ""), "字体 Courier New 保留：" + (monoC && monoC.fontFamily));
      const centerC = await inspectToken("居中对齐段落 P-WC-CENTER");
      const rightC = await inspectToken("右对齐段落 P-WC-RIGHT");
      info("align", { center: centerC && { ta: centerC.textAlign, tag: centerC.blockTag }, right: rightC && { ta: rightC.textAlign, tag: rightC.blockTag } });
      assert(!!centerC && !centerC.missing && centerC.textAlign === "center", "居中对齐保留：" + (centerC && centerC.textAlign));
      assert(!!rightC && !rightC.missing && rightC.textAlign === "right", "右对齐保留：" + (rightC && rightC.textAlign));
      assert(s1.blockquotes.some(x => x.indexOf("企微引用块 P-WC-QUOTE") >= 0), "引用块保留");
      const nestedC = await nestedListOf("企微嵌套无序二 P-WC-UL2");
      assert(nestedC === "nested", "嵌套无序列表层级保留：" + nestedC);
      assert(s1.lists.ol >= 1 && s1.text.indexOf("企微有序一 P-WC-OL1") >= 0, "有序列表保留");
      assert(s1.checkboxes.length === 2 && s1.checkboxes.some(c => c.checked) && s1.checkboxes.some(c => !c.checked), "待办勾选态保留：" + JSON.stringify(s1.checkboxes));
      assert(s1.codeBlocks.some(c => c.text.indexOf("function wecomDoc") >= 0), "代码块保留");
      const cLang = await codeLangOf("function wecomDoc");
      info("代码块语言", cLang);
      assert(/language-javascript|lang.*javascript/i.test(cLang), "代码块语言 javascript 保留：" + cLang);
      assert(s1.tables.length >= 1 && s1.tables[0].rows === 4, "企微表格 4 行：" + JSON.stringify(s1.tables[0] && { rows: s1.tables[0].rows, cells: s1.tables[0].cells }));
      const mergesC = (s1.tables[0] && s1.tables[0].merges) || [];
      assert(mergesC.some(m => m.text.indexOf("P-WC-MERGE") >= 0 && m.rs === 2), "rowspan=2 合并行保留：" + JSON.stringify(mergesC));
      assert(mergesC.some(m => m.text.indexOf("P-WC-COLSPAN2") >= 0 && m.cs === 2), "colspan=2 合并列保留：" + JSON.stringify(mergesC));
      const colsC = (s1.tables[0] && s1.tables[0].cols) || [];
      info("colgroup", colsC);
      assert(colsC.length >= 3 && colsC.join(" ").indexOf("120px") >= 0 && colsC.join(" ").indexOf("150px") >= 0, "表格列宽 colgroup 保留：" + JSON.stringify(colsC));
      const thNote = await cellInfo("备注");
      const mergeCell = await cellInfo("P-WC-MERGE");
      const numCell = await cellInfo("P-WC-MERGE");
      const redCell = await cellInfo("3");
      const blueCell = await inspectToken("第二行");
      const spanCell = await cellInfo("P-WC-COLSPAN2");
      info("table cells", { thNote, mergeCell, redCell, blueCell, spanCell });
      assert(!!thNote && thNote.bg === rgb("#D1E9FF"), "表头单元格背景色 #D1E9FF 保留：" + (thNote && thNote.bg));
      assert(!!mergeCell && mergeCell.bg === rgb("#F2F4F7") && mergeCell.rs === 2, "合并行单元格背景色与 rowspan 保留：" + JSON.stringify(mergeCell && { bg: mergeCell.bg, rs: mergeCell.rs }));
      assert(!!redCell && redCell.color === rgb("#D92D20") && redCell.align === "right", "数字单元格红字+右对齐保留：" + JSON.stringify(redCell && { color: redCell.color, align: redCell.align }));
      assert(!!blueCell && !blueCell.missing && blueCell.color === rgb("#175CD3"), "表格内文字色 #175CD3 保留：" + (blueCell && blueCell.color));
      assert(!!spanCell && spanCell.cs === 2 && spanCell.align === "center", "合并列单元格 colspan+居中保留：" + JSON.stringify(spanCell && { cs: spanCell.cs, align: spanCell.align }));
      const imgC = s1.imgs.find(i => i.alt.indexOf("P-WC-IMG") >= 0);
      const imgChipC = await b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); const c = Array.from(r.querySelectorAll("code[data-type='html-inline']")).find(x => x.textContent.indexOf("<img") >= 0); return c ? { text: c.textContent.replace(/\u200b/g, "").slice(0, 140), display: getComputedStyle(c).display } : null; })()`);
      info("img", s1.imgs);
      info("img chip", imgChipC);
      assert(!!imgC && imgC.loaded && imgC.rectW >= 100 && imgC.rectW <= 140, "企微图片加载并保留宽度(120)：" + JSON.stringify(imgC || s1.imgs));
      assert(s1.links.some(l => l.href.indexOf("work.weixin.qq.com") >= 0) && s1.links.some(l => l.href.indexOf("file.pdf") >= 0), "链接与附件链接 href 保留：" + JSON.stringify(s1.links));
      assert(s1.hrs >= 1, "分割线保留");
      const mentionC = await inspectToken("@张三");
      info("mention", mentionC);
      assert(!!mentionC && !mentionC.missing && mentionC.backgroundColor === rgb("#F2F4F7") && mentionC.color === rgb("#344054"), "@提及样式保留：" + JSON.stringify(mentionC && { bg: mentionC.backgroundColor, color: mentionC.color }));
      assert(s1.text.indexOf("企微分栏左 P-WC-COL-L") >= 0 && s1.text.indexOf("企微分栏右 P-WC-COL-R") >= 0, "分栏两侧内容都在");
      const flexC = await sideBySide("企微分栏左 P-WC-COL-L", "企微分栏右 P-WC-COL-R");
      info("分栏布局", flexC);
      assert(!!flexC && flexC.sameRow === true, "flex 分栏保持左右并排：" + JSON.stringify(flexC));
      assert(s1.rawHtmlVisible === "", "正文不出现可见 HTML 源码副本：" + s1.rawHtmlVisible);
      assert(s1.renderError === "", "无 Vditor 渲染错误文本：" + s1.renderError);

      await saveNow("企微粘贴后保存", "P-WC-COLSPAN2");
      const db1 = await getSaved(id);
      fs.writeFileSync(path.join(EVID_DIR, "C1-wecom-saved.md"), db1.content || "");
      info("DB markdown head", (db1.content || "").slice(0, 1400));
      assert(db1.content.indexOf("P-WC-01") >= 0 && db1.content.indexOf("P-WC-MERGE") >= 0 && db1.content.indexOf("P-WC-MENTION") >= 0, "企微内容写回服务端");
      assert(!/data:image\//.test(db1.content), "保存后的 Markdown 不含 data:image 内联死链");
      assert(/rowspan|colspan|hg-table/i.test(db1.content), "合并表格信息落入服务端存储");
      await reloadDoc(id, title);
      await waitImages();
      await shot("C2-wecom-reloaded");
      const s2 = await saveShotSummary("C2-wecom-reloaded-dom");
      fs.writeFileSync(path.join(EVID_DIR, "C2-wecom-reloaded-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
      assert(s2.text.indexOf("P-WC-01") >= 0 && s2.text.indexOf("P-WC-MENTION") >= 0 && s2.text.indexOf("P-WC-COLSPAN2") >= 0, "刷新后企微各块内容齐全");
      const h1r = await inspectToken("企微文档标题 P-WC-01");
      assert(!!h1r && !h1r.missing && h1r.color === rgb("#175CD3"), "刷新后 h1 颜色保留：" + (h1r && h1r.color));
      const redR = await inspectToken("企微红字加粗");
      assert(!!redR && !redR.missing && redR.color === rgb("#D92D20") && Number(redR.fontWeight) >= 600, "刷新后红字加粗保留");
      const hlR = await inspectToken("企微黄色高亮");
      assert(!!hlR && !hlR.missing && hlR.backgroundColor !== "rgba(0, 0, 0, 0)" && hlR.backgroundColor !== "transparent", "刷新后高亮保留");
      const centerR = await inspectToken("居中对齐段落 P-WC-CENTER");
      assert(!!centerR && !centerR.missing && centerR.textAlign === "center", "刷新后居中对齐保留");
      const t2 = s2.tables[0] || {};
      const m2 = t2.merges || [];
      assert(t2.rows === 4 && m2.some(m => m.rs === 2) && m2.some(m => m.cs === 2), "刷新后合并表格行列与合并保留：" + JSON.stringify({ rows: t2.rows, merges: m2 }));
      const thNoteR = await cellInfo("备注");
      const redCellR = await cellInfo("P-WC-MERGE");
      assert(!!thNoteR && thNoteR.bg === rgb("#D1E9FF"), "刷新后表头背景色保留：" + (thNoteR && thNoteR.bg));
      assert(!!redCellR && redCellR.bg === rgb("#F2F4F7") && redCellR.rs === 2, "刷新后合并单元格背景与合并保留：" + JSON.stringify(redCellR && { bg: redCellR.bg, rs: redCellR.rs }));
      const imgC2 = s2.imgs.find(i => i.alt.indexOf("P-WC-IMG") >= 0);
      assert(!!imgC2 && imgC2.loaded && imgC2.rectW >= 100 && imgC2.rectW <= 140, "刷新后企微图片仍加载且宽度保留：" + JSON.stringify(imgC2 || s2.imgs));
      assert(s2.checkboxes.length === 2 && s2.codeBlocks.some(c => c.text.indexOf("function wecomDoc") >= 0), "刷新后待办与代码块仍在");
      await editThenPersist(id, title, `锚点段落：在这段之后粘贴外部内容。 ${anchor}`, " EDIT-WC-OK");
    }

    /* ================= D. 飞书文档富样式 HTML ================= */
    if(!ONLY.length || ONLY.includes("D")){
      section("D 飞书文档富样式 HTML 粘贴（标题/行内/提及/高亮/引用/高亮块/列表/待办/代码块/合并表格/图片/分栏/折叠/书签）");
      const title = T_PREFIX + " 飞书文档粘贴";
      const anchor = "ANCHOR-FS";
      const id = await openNewDoc(title, anchor);
      const pinfo = await dispatchPaste({ html: FEISHU_HTML, plain: FEISHU_PLAIN });
      info("paste dispatch", pinfo);
      assert(!!pinfo && pinfo.prevented === true, "飞书富样式 HTML 走自研转换通道（preventDefault）");
      await waitPasted("P-FS-01", "飞书内容进入正文");
      await waitImages();
      await shot("D1-feishu-pasted");
      const s1 = await saveShotSummary("D1-feishu-dom");
      fs.writeFileSync(path.join(EVID_DIR, "D1-feishu-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
      info("summary", { h: s1.h, strong: s1.strong, em: s1.em, del: s1.del, inlineCode: s1.inlineCode, links: s1.links, lists: s1.lists, checkboxes: s1.checkboxes, blockquotes: s1.blockquotes, hrs: s1.hrs, details: s1.details, codeBlocks: s1.codeBlocks, imgs: s1.imgs, tables: s1.tables, styleSpans: s1.styleSpans.slice(0, 10), rawHtmlVisible: s1.rawHtmlVisible, renderError: s1.renderError });
      assert(s1.h.some(x => x.indexOf("飞书文档标题 P-FS-01") >= 0) && s1.h.some(x => x.indexOf("飞书标题二 P-FS-02") >= 0) && s1.h.some(x => x.indexOf("飞书标题三 P-FS-03") >= 0), "标题 h1/h2/h3 保留：" + JSON.stringify(s1.h));
      const h1d = await inspectToken("飞书文档标题 P-FS-01");
      info("h1 style", h1d);
      assert(!!h1d && !h1d.missing && h1d.color === rgb("#1F2329") && parseFloat(h1d.fontSize) >= 25, "h1 class 字号/颜色保留：" + (h1d && { fs: h1d.fontSize, color: h1d.color }));
      const redD = await inspectToken("红字粗体");
      assert(!!redD && !redD.missing && redD.color === rgb("#D83931") && Number(redD.fontWeight) >= 600, "红字粗体保留：" + (redD && { color: redD.color, weight: redD.fontWeight }));
      const emD = await inspectToken("斜体");
      assert(!!emD && !emD.missing && emD.fontStyle === "italic", "斜体保留：" + (emD && emD.fontStyle));
      const uD = await inspectToken("下划线");
      assert(!!uD && !uD.missing && /underline/.test(uD.textDecoration || ""), "下划线保留：" + (uD && uD.textDecoration));
      const sD = await inspectToken("删除线");
      assert(!!sD && !sD.missing && /line-through/.test(sD.textDecoration || ""), "删除线保留：" + (sD && sD.textDecoration));
      const codeD = await inspectToken("inlineCode()");
      info("inline code", codeD);
      assert(!!codeD && !codeD.missing && codeD.inCode === true, "行内代码内容保留：" + (codeD && codeD.tag));
      assert(!!codeD && !codeD.missing && codeD.color === rgb("#D83931") && codeD.backgroundColor === rgb("#F2F3F5"), "行内代码样式（灰底红字）保留：" + (codeD && { color: codeD.color, bg: codeD.backgroundColor }));
      const mentionD = await inspectToken("@张三");
      info("mention", mentionD);
      assert(!!mentionD && !mentionD.missing && mentionD.color === rgb("#3370FF") && mentionD.backgroundColor === rgb("#EBF1FF"), "@提及样式保留：" + (mentionD && { color: mentionD.color, bg: mentionD.backgroundColor }));
      const hlD = await inspectToken("黄色高亮");
      info("highlight", hlD);
      assert(!!hlD && !hlD.missing && hlD.backgroundColor === rgb("#FFF3C4"), "高亮底色 #FFF3C4 保留：" + (hlD && hlD.backgroundColor));
      const linkD = s1.links.find(l => l.href.indexOf("feishu.cn") >= 0);
      assert(!!linkD, "链接 href 保留：" + JSON.stringify(s1.links));
      const linkStyleD = await inspectToken("飞书链接");
      info("link style", linkStyleD);
      assert(!!linkStyleD && !linkStyleD.missing && linkStyleD.color === rgb("#3370FF"), "链接颜色 #3370FF 保留：" + (linkStyleD && linkStyleD.color));
      const bigD = await inspectToken("20px飞书文字");
      assert(!!bigD && !bigD.missing && parseFloat(bigD.fontSize) === 20, "字号 20px 保留：" + (bigD && bigD.fontSize));
      const greenD = await inspectToken("绿色文字");
      assert(!!greenD && !greenD.missing && greenD.color === rgb("#00B96B"), "绿色文字 #00B96B 保留：" + (greenD && greenD.color));
      const centerD = await inspectToken("飞书居中对齐 P-FS-CENTER");
      info("align", centerD && { ta: centerD.textAlign, tag: centerD.blockTag });
      assert(!!centerD && !centerD.missing && centerD.textAlign === "center", "居中对齐保留：" + (centerD && centerD.textAlign));
      assert(s1.blockquotes.some(x => x.indexOf("飞书引用段落 P-FS-QUOTE") >= 0), "引用块保留");
      const calloutD = await inspectToken("飞书高亮块内容 P-FS-CALLOUT");
      info("callout", calloutD);
      assert(s1.text.indexOf("💡 提示") >= 0 && s1.text.indexOf("飞书高亮块内容 P-FS-CALLOUT") >= 0, "高亮块文字内容都在");
      assert(!!calloutD && !calloutD.missing && calloutD.backgroundColor === rgb("#F0F4FF"), "高亮块背景色 #F0F4FF 保留：" + (calloutD && calloutD.backgroundColor));
      const nestedD = await nestedListOf("飞书嵌套二 P-FS-UL2");
      assert(nestedD === "nested", "嵌套无序列表层级保留：" + nestedD);
      assert(s1.lists.ol >= 1 && s1.text.indexOf("飞书有序一 P-FS-OL1") >= 0, "有序列表保留");
      assert(s1.checkboxes.length === 2 && s1.checkboxes.some(c => c.checked) && s1.checkboxes.some(c => !c.checked), "待办勾选态保留：" + JSON.stringify(s1.checkboxes));
      assert(s1.codeBlocks.some(c => c.text.indexOf("function feishuPaste") >= 0), "代码块保留");
      const dLang = await codeLangOf("function feishuPaste");
      info("代码块语言", dLang);
      assert(/language-typescript|lang.*typescript/i.test(dLang), "代码块语言 typescript 保留：" + dLang);
      assert(s1.tables.length >= 1 && s1.tables[0].rows === 4, "飞书表格 4 行：" + JSON.stringify(s1.tables[0] && { rows: s1.tables[0].rows, cells: s1.tables[0].cells }));
      const mergesD = (s1.tables[0] && s1.tables[0].merges) || [];
      assert(mergesD.some(m => m.text.indexOf("P-FS-MERGE") >= 0 && m.rs === 2), "rowspan=2 合并行保留：" + JSON.stringify(mergesD));
      assert(mergesD.some(m => m.text.indexOf("P-FS-COLSPAN2") >= 0 && m.cs === 2), "colspan=2 合并列保留：" + JSON.stringify(mergesD));
      const colsD = (s1.tables[0] && s1.tables[0].cols) || [];
      info("colgroup", colsD);
      assert(colsD.length >= 3 && colsD.join(" ").indexOf("140px") >= 0 && colsD.join(" ").indexOf("180px") >= 0, "表格列宽保留：" + JSON.stringify(colsD));
      const thStatus = await cellInfo("状态");
      const mergeD = await cellInfo("P-FS-MERGE");
      const spanD = await cellInfo("P-FS-COLSPAN2");
      const greenCell = (s1.tables[0] && s1.tables[0].cellSample || []).find(c => c.text.indexOf("已完成") >= 0);
      const redCellD = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const c = Array.from(root.querySelectorAll("td,th")).find(x => (x.innerText || "").indexOf("风险") >= 0); if(!c) return null; const sp = c.querySelector("span") || c; const st = getComputedStyle(sp); return { text: (c.innerText || "").trim().slice(0, 20), color: st.color, tag: sp.tagName }; })()`);
      info("table cells", { thStatus, mergeD, spanD, greenCell, redCellD });
      assert(!!thStatus && thStatus.bg === rgb("#F5F6F7"), "表头背景色 #F5F6F7 保留：" + (thStatus && thStatus.bg));
      assert(!!mergeD && mergeD.bg === rgb("#F5F6F7") && mergeD.rs === 2, "合并行单元格背景与 rowspan 保留：" + JSON.stringify(mergeD && { bg: mergeD.bg, rs: mergeD.rs }));
      assert(!!greenCell && greenCell.color === rgb("#00B96B") && greenCell.align === "center", "表格内绿字+居中保留：" + JSON.stringify(greenCell));
      assert(!!redCellD && redCellD.color === rgb("#D83931"), "表格内风险红字保留：" + (redCellD && redCellD.color));
      assert(!!spanD && spanD.cs === 2 && spanD.bg === rgb("#FFF7E8"), "合并列单元格 colspan+背景 #FFF7E8 保留：" + JSON.stringify(spanD && { cs: spanD.cs, bg: spanD.bg }));
      assert(s1.hrs >= 1, "分割线保留");
      const imgD = s1.imgs.find(i => i.alt.indexOf("P-FS-IMG") >= 0);
      const imgChipD = await b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); const c = Array.from(r.querySelectorAll("code[data-type='html-inline']")).find(x => x.textContent.indexOf("<img") >= 0); return c ? { text: c.textContent.replace(/\\u200b/g, "").slice(0, 140), display: getComputedStyle(c).display } : null; })()`);
      info("img", s1.imgs); info("img chip", imgChipD);
      assert(!!imgD && imgD.loaded && imgD.rectW >= 120 && imgD.rectW <= 160, "飞书图片加载并保留宽度(140)：" + JSON.stringify(imgD || s1.imgs));
      assert(s1.text.indexOf("分栏左 P-FS-COL-L") >= 0 && s1.text.indexOf("分栏右 P-FS-COL-R") >= 0, "分栏两侧内容都在");
      const flexD = await sideBySide("分栏左 P-FS-COL-L", "分栏右 P-FS-COL-R");
      info("分栏布局", flexD);
      assert(!!flexD && flexD.sameRow === true, "flex 分栏保持左右并排：" + JSON.stringify(flexD));
      assert(s1.text.indexOf("折叠块标题 P-FS-TOGGLE") >= 0 && s1.text.indexOf("折叠块内容 P-FS-TOGGLE-BODY") >= 0, "折叠块标题与内容都在");
      assert(s1.details >= 1, "折叠块 details 结构保留：" + s1.details);
      assert(s1.text.indexOf("飞书云文档 P-FS-BOOKMARK") >= 0 && s1.text.indexOf("P-FS-BOOKMARK-DESC") >= 0, "书签卡片文字都在");
      assert(s1.links.some(l => l.href.indexOf("feishu.cn/product/docs") >= 0) && s1.links.some(l => l.href.indexOf("feishu-spec.pdf") >= 0), "书签链接与附件链接 href 保留：" + JSON.stringify(s1.links));
      assert(s1.rawHtmlVisible === "", "正文不出现可见 HTML 源码副本：" + s1.rawHtmlVisible);
      assert(s1.renderError === "", "无 Vditor 渲染错误文本：" + s1.renderError);

      await saveNow("飞书粘贴后保存", "P-FS-COLSPAN2");
      const db1 = await getSaved(id);
      fs.writeFileSync(path.join(EVID_DIR, "D1-feishu-saved.md"), db1.content || "");
      info("DB markdown head", (db1.content || "").slice(0, 1400));
      assert(db1.content.indexOf("P-FS-01") >= 0 && db1.content.indexOf("P-FS-MERGE") >= 0 && db1.content.indexOf("P-FS-CALLOUT") >= 0, "飞书内容写回服务端");
      assert(!/data:image\//.test(db1.content), "保存后的 Markdown 不含 data:image 内联死链");
      assert(/rowspan|colspan|hg-table/i.test(db1.content), "合并表格信息落入服务端存储");
      await reloadDoc(id, title);
      await waitImages();
      await shot("D2-feishu-reloaded");
      const s2 = await saveShotSummary("D2-feishu-reloaded-dom");
      fs.writeFileSync(path.join(EVID_DIR, "D2-feishu-reloaded-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
      assert(s2.text.indexOf("P-FS-01") >= 0 && s2.text.indexOf("P-FS-CALLOUT") >= 0 && s2.text.indexOf("P-FS-COLSPAN2") >= 0, "刷新后飞书各块内容齐全");
      const h1r = await inspectToken("飞书文档标题 P-FS-01");
      info("reload h1", h1r && { color: h1r.color, fs: h1r.fontSize, tag: h1r.tag });
      assert(!!h1r && !h1r.missing && h1r.color === rgb("#1F2329") && parseFloat(h1r.fontSize) >= 25, "刷新后 h1 字号/颜色保留：" + JSON.stringify(h1r && { color: h1r.color, fs: h1r.fontSize }));
      const redR = await inspectToken("红字粗体");
      assert(!!redR && !redR.missing && redR.color === rgb("#D83931"), "刷新后红字保留：" + (redR && redR.color));
      const hlR = await inspectToken("黄色高亮");
      assert(!!hlR && !hlR.missing && hlR.backgroundColor === rgb("#FFF3C4"), "刷新后高亮保留：" + (hlR && hlR.backgroundColor));
      const mentionR = await inspectToken("@张三");
      assert(!!mentionR && !mentionR.missing && mentionR.color === rgb("#3370FF") && mentionR.backgroundColor === rgb("#EBF1FF"), "刷新后提及样式保留");
      const centerR = await inspectToken("飞书居中对齐 P-FS-CENTER");
      assert(!!centerR && !centerR.missing && centerR.textAlign === "center", "刷新后居中对齐保留：" + (centerR && centerR.textAlign));
      const t2 = s2.tables[0] || {};
      const m2 = t2.merges || [];
      assert(t2.rows === 4 && m2.some(m => m.rs === 2) && m2.some(m => m.cs === 2), "刷新后合并表格行列与合并保留：" + JSON.stringify({ rows: t2.rows, merges: m2 }));
      const thStatusR = await cellInfo("状态");
      assert(!!thStatusR && thStatusR.bg === rgb("#F5F6F7"), "刷新后表头背景色保留：" + (thStatusR && thStatusR.bg));
      const spanR = await cellInfo("P-FS-COLSPAN2");
      assert(!!spanR && spanR.bg === rgb("#FFF7E8") && spanR.cs === 2, "刷新后合并列背景与合并保留：" + JSON.stringify(spanR && { bg: spanR.bg, cs: spanR.cs }));
      const imgD2 = s2.imgs.find(i => i.alt.indexOf("P-FS-IMG") >= 0);
      assert(!!imgD2 && imgD2.loaded && imgD2.rectW >= 120 && imgD2.rectW <= 160, "刷新后飞书图片仍加载且宽度保留：" + JSON.stringify(imgD2 || s2.imgs));
      assert(s2.checkboxes.length === 2 && s2.codeBlocks.some(c => c.text.indexOf("function feishuPaste") >= 0), "刷新后待办与代码块仍在");
      await editThenPersist(id, title, `锚点段落：在这段之后粘贴外部内容。 ${anchor}`, " EDIT-FS-OK");
    }

    /* ================= E. 综合编辑闭环（段落中段/删除/撤销/表格单元格/列表项/二次粘贴） ================= */
    if(!ONLY.length || ONLY.includes("E")){
      section("E 综合编辑闭环（中段插入/删除/撤销/表格单元格/列表项/二次粘贴/保存刷新再编辑）");
      const title = T_PREFIX + " 编辑闭环";
      const anchor = "ANCHOR-EDIT";
      const id = await openNewDoc(title, anchor);
      const pinfo = await dispatchPaste({ html: WECOM_HTML, plain: WECOM_PLAIN });
      info("paste dispatch", pinfo);
      await waitPasted("P-WC-01", "企微内容进入正文");
      await waitImages();
      await saveNow("E 粘贴后保存", "P-WC-COLSPAN2");
      await reloadDoc(id, title);
      await shot("E0-edit-baseline-reloaded");
      const baseText = await editorText();
      assert(baseText.indexOf("P-WC-01") >= 0 && baseText.indexOf("企微红字加粗") >= 0 && baseText.indexOf("ANCHOR-EDIT") >= 0 && baseText.indexOf("TAIL-ANCHOR-EDIT") >= 0, "基线：粘贴内容+锚点+尾部齐全");

      /* E1 段落中间插入：在「段落：」之后键入，不吞前后文字 */
      await placeCaretAfter("段落：", 1);
      await b.sleep(200);
      await b.typeText("MID-EDIT-1");
      await b.sleep(400);
      const t1 = await editorText();
      const i1 = t1.indexOf("MID-EDIT-1");
      info("E1 around", i1 >= 0 ? t1.slice(Math.max(0, i1 - 30), i1 + 60) : t1.slice(0, 120));
      const midOk = /段落：MID-EDIT-1\s*企微红字加粗/.test(t1);
      assert(midOk, "段落中段插入文字且前后文字未被吞");
      await saveNow("E1 保存", "MID-EDIT-1");
      await reloadDoc(id, title);
      const t1r = await editorText();
      assert(/段落：MID-EDIT-1\s*企微红字加粗/.test(t1r), "刷新后中段插入文字与上下文仍在");

      /* E2 删除与撤销 */
      await placeCaretAfter("企微斜体");
      await b.sleep(200);
      await b.typeText(" TMPDEL");
      await b.sleep(300);
      assert((await editorText()).indexOf("TMPDEL") >= 0, "键入 TMPDEL 可见");
      for(let k = 0; k < 7; k++){ await b.pressKey("Backspace", "Backspace"); await b.sleep(50); }
      await b.sleep(300);
      const t2b = await editorText();
      assert(t2b.indexOf("TMPDEL") < 0 && t2b.indexOf("企微斜体") >= 0, "Backspace 删除键入文字且原文保留");
      await placeCaretAfter("企微斜体");
      await b.sleep(200);
      await b.typeText(" UNDO-ME");
      await b.sleep(1000);
      assert((await editorText()).indexOf("UNDO-ME") >= 0, "键入 UNDO-ME 可见");
      await b.pressKey("z", "KeyZ", 2); await b.sleep(700);
      let t2c = await editorText();
      if(t2c.indexOf("UNDO-ME") >= 0){ await b.pressKey("z", "KeyZ", 4); await b.sleep(700); t2c = await editorText(); }
      info("undo result", { still: t2c.indexOf("UNDO-ME") >= 0, anchor: t2c.indexOf("ANCHOR-EDIT") >= 0, paste: t2c.indexOf("P-WC-COLSPAN2") >= 0 });
      assert(t2c.indexOf("UNDO-ME") < 0, "Ctrl/Cmd+Z 撤销键入文字");
      assert(t2c.indexOf("企微斜体") >= 0 && t2c.indexOf("ANCHOR-EDIT") >= 0 && t2c.indexOf("P-WC-COLSPAN2") >= 0, "撤销后正文与粘贴内容未损坏");
      await saveNow("E2 保存", "P-WC-COLSPAN2");
      await reloadDoc(id, title);
      const t2r = await editorText();
      assert(t2r.indexOf("UNDO-ME") < 0 && t2r.indexOf("企微斜体") >= 0 && t2r.indexOf("ANCHOR-EDIT") >= 0, "刷新后删除/撤销结果与正文保持正确");

      /* E3 表格单元格编辑：a) 原生 GFM 表格（Markdown 纯文本粘贴） b) 合并表格（企微，HTML 块） */
      try{
        const titleG = T_PREFIX + " GFM表格编辑";
        const idG = await openNewDoc(titleG, "ANCHOR-TBL");
        await dispatchPaste({ html: "", plain: MD_PLAIN });
        await waitPasted("P-MD-01", "Markdown 纯文本进入正文");
        await placeCaretAfter("90");
        await b.sleep(250);
        await b.typeText("EDIT-TD");
        await b.sleep(350);
        const tg = await editorText();
        const ig = tg.indexOf("EDIT-TD");
        info("gfm cell edit", { has: ig >= 0, around: ig >= 0 ? tg.slice(Math.max(0, ig - 30), ig + 30) : tg.slice(0, 120) });
        assert(ig >= 0 && /90\s*EDIT-TD/.test(tg), "GFM 表格单元格内可直接键入");
        await saveNow("E3-GFM 保存", "EDIT-TD");
        await reloadDoc(idG, titleG);
        const tg2 = await editorText();
        assert(tg2.indexOf("EDIT-TD") >= 0, "GFM 表格单元格编辑保存刷新后仍在");
        const sg2 = await domSummary();
        assert(sg2.tables.length >= 1 && sg2.tables[0].rows === 3, "GFM 表格编辑后刷新行数仍为 3：" + JSON.stringify(sg2.tables.map(t => t.rows)));
      }catch(e){ assert(false, "GFM 表格单元格编辑：步骤异常 " + e.message); }

      try{
        const titleB = T_PREFIX + " 合并表格编辑";
        const idB = await openNewDoc(titleB, "ANCHOR-MERGE");
        await dispatchPaste({ html: WECOM_HTML, plain: WECOM_PLAIN });
        await waitPasted("P-WC-01", "企微内容进入正文");
        await waitImages();
        const tblStru = await b.evaluate(`(() => {
          const root = document.querySelector(${JSON.stringify(EDITOR)});
          const t = root.querySelector("table");
          if(!t) return { table: false };
          const host = t.closest(".vditor-wysiwyg__block");
          const prev = t.closest(".vditor-wysiwyg__preview");
          const pre = host ? host.querySelector("pre:not(.vditor-wysiwyg__preview)") : null;
          return { table: true, inHtmlBlock: !!host, inPreview: !!prev, previewCE: prev ? prev.getAttribute("contenteditable") : null, sourcePreDisplay: pre ? getComputedStyle(pre).display : null, rootCE: root.getAttribute("contenteditable") };
        })()`);
        info("wecom merge table structure", tblStru);
        /* 预览态源码 pre 默认隐藏（H-04）；点击预览展开源码后再改单元格文本（html-block 走源码编辑） */
        const prevHit = await b.evaluate(`(() => {
          const root = document.querySelector(${JSON.stringify(EDITOR)});
          const prev = Array.from(root.querySelectorAll(".vditor-wysiwyg__preview")).find(x => x.textContent.indexOf("P-WC-MERGE") >= 0);
          if(!prev) return null;
          const cell = Array.from(prev.querySelectorAll("td,th")).find(c => c.textContent.indexOf("P-WC-MERGE") >= 0) || prev;
          cell.scrollIntoView({ block: "center", inline: "nearest" });
          const r = cell.getBoundingClientRect();
          return { x: r.left + Math.min(24, r.width / 2), y: r.top + Math.min(14, r.height / 2) };
        })()`);
        info("prevHit", prevHit);
        if(prevHit) await b.clickAt(prevHit.x, prevHit.y);
        await b.sleep(500);
        const srcShown = await b.evaluate(`(() => {
          const root = document.querySelector(${JSON.stringify(EDITOR)});
          const t = root.querySelector("table");
          const host = t && t.closest(".vditor-wysiwyg__block");
          const pre = host ? host.querySelector("pre:not(.vditor-wysiwyg__preview)") : null;
          const sel = window.getSelection();
          return { disp: pre ? getComputedStyle(pre).display : "", attr: pre ? pre.getAttribute("style") : null, sel: sel && sel.anchorNode ? (sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement.tagName : sel.anchorNode.tagName) : "", selText: sel ? String(sel).slice(0, 40) : "" };
        })()`);
        info("merge source after preview click", srcShown);
        await placeCaretAfter("P-WC-MERGE");
        await b.sleep(250);
        await b.typeText(" CELL-EDIT");
        await b.sleep(350);
        const tc = await editorText();
        const diag2 = await b.evaluate(`(() => {
          const root = document.querySelector(${JSON.stringify(EDITOR)});
          const sel = window.getSelection();
          let selHost = null;
          if(sel && sel.anchorNode){
            const el = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
            selHost = el ? { tag: el.tagName, cls: String(el.className || "").slice(0, 60), inPreview: !!el.closest(".vditor-wysiwyg__preview"), inBlock: !!el.closest(".vditor-wysiwyg__block"), inInline: !!el.closest("code[data-type='html-inline']"), text: (el.textContent || "").slice(0, 60) } : null;
          }
          const t = root.querySelector("table");
          const cellTxt = t ? Array.from(t.querySelectorAll("td,th")).map(c => (c.innerText || "").trim().slice(0, 24)) : [];
          return { selHost, cellTxt, active: document.activeElement ? document.activeElement.tagName + "." + String(document.activeElement.className || "").slice(0, 40) : null };
        })()`);
        info("merge cell edit diag", diag2);
        const cellTxtOk = (diag2.cellTxt || []).some(c => c.indexOf("CELL-EDIT") >= 0);
        assert(tc.indexOf("CELL-EDIT") >= 0 && cellTxtOk, "合并表格（HTML 块）单元格内可直接键入且落在单元格：" + JSON.stringify({ sel: diag2.selHost, cells: (diag2.cellTxt || []).slice(0, 8) }));
        if(tc.indexOf("CELL-EDIT") >= 0 && cellTxtOk){
          await saveNow("E3 合并表格保存", "CELL-EDIT");
          await reloadDoc(idB, titleB);
          const t3 = (await domSummary()).tables[0] || {};
          assert(String(t3.rows) === "4", "合并表格单元格编辑保存刷新后仍为 4 行：" + JSON.stringify({ rows: t3.rows, merges: t3.merges }));
        }
      }catch(e){ assert(false, "合并表格（HTML 块）单元格编辑：步骤异常 " + e.message); }

      /* E4 列表项内编辑 */
      try{
        await reloadDoc(id, title);
        await placeCaretAfter("企微无序三");
        await b.sleep(200);
        await b.typeText(" LIST-EDIT");
        await b.sleep(300);
        const tl = await editorText();
        assert(tl.indexOf("企微无序三 LIST-EDIT") >= 0, "列表项内可直接键入");
        await saveNow("E4 保存", "LIST-EDIT");
        await reloadDoc(id, title);
        const nl = await nestedListOf("企微嵌套无序二 P-WC-UL2");
        const tl2 = await editorText();
        assert(tl2.indexOf("LIST-EDIT") >= 0 && tl2.indexOf("企微无序三") >= 0, "刷新后列表项编辑文字仍在");
        assert(nl === "nested", "列表项编辑后刷新嵌套层级仍保留：" + nl);
      }catch(e){ assert(false, "列表项编辑：步骤异常 " + e.message); }

      /* E5 连续第二次粘贴：两批内容都在、不重复、锚点尾部保留 */
      try{
        await reloadDoc(id, title);
        await placeCaretAfter("锚点段落：在这段之后粘贴外部内容。 ANCHOR-EDIT");
        await b.sleep(200);
        const p2 = await dispatchPaste({ html: '<p style="text-align:right">第二次粘贴 <strong>SECOND-PASTE</strong></p>', plain: "第二次粘贴 SECOND-PASTE" });
        info("second paste", p2);
        await waitPasted("SECOND-PASTE", "第二次粘贴进入正文");
        const t5 = await editorText();
        assert(t5.indexOf("P-WC-01") >= 0 && t5.indexOf("SECOND-PASTE") >= 0, "连续第二次粘贴后两批内容都在");
        const cnt = (t5.match(/P-WC-MERGE/g) || []).length;
        assert(cnt === 1, "两次粘贴后首批内容未重复（P-WC-MERGE 出现 " + cnt + " 次）");
        await saveNow("E5 保存", "SECOND-PASTE");
        const db5 = await getSaved(id);
        const dbCnt = (String(db5.content || "").match(/P-WC-MERGE/g) || []).length;
        assert(dbCnt === 1, "落库 Markdown 中首批内容未重复（" + dbCnt + " 次）");
        await reloadDoc(id, title);
        const s5 = await saveShotSummary("E5-after-second-paste-dom");
        fs.writeFileSync(path.join(EVID_DIR, "E5-after-second-paste-dom.html"), await b.evaluate(`document.querySelector(${JSON.stringify(EDITOR)}).innerHTML`));
        await shot("E5-after-second-paste");
        assert(s5.text.indexOf("SECOND-PASTE") >= 0 && s5.text.indexOf("P-WC-01") >= 0 && s5.text.indexOf("ANCHOR-EDIT") >= 0 && s5.text.indexOf("TAIL-ANCHOR-EDIT") >= 0, "刷新后两次粘贴内容与锚点尾部齐全");
        assert(s5.renderError === "", "综合编辑后无渲染错误文本");
      }catch(e){ assert(false, "二次粘贴：步骤异常 " + e.message); }
    }
  } catch(e){
    failed++;
    failures.push({ section: curSection, msg: "EXCEPTION " + e.message });
    console.log("  EXCEPTION " + e.stack);
  } finally {
    console.log("\n=== RESULT === passed=" + passed + " failed=" + failed);
    if(failures.length) console.log(JSON.stringify(failures, null, 2));
    fs.writeFileSync(path.join(EVID_DIR, "result.json"), JSON.stringify({ passed, failed, failures }, null, 2));
    b.stop();
    cleanup(docIds);
  }
}

/* ---------- CDP 浏览器 ---------- */
function findChrome(){
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
class Browser {
  constructor(name){
    this.name = name;
    this.port = Number(process.env.E2E_PORT || 9580) + (Browser.seq++);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-p3-" + name + "-"));
    this.proc = spawn(findChrome(), [
      "--headless=new", "--remote-debugging-port=" + this.port, "--user-data-dir=" + this.tmp,
      "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars",
      "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"
    ], { stdio: "ignore" });
    this.errors = [];
    this.id = 0;
    this.pending = new Map();
  }
  async start(){
    let ver = null;
    for(let i = 0; i < 60 && !ver; i++){
      try{ ver = await (await fetch(`http://127.0.0.1:${this.port}/json/version`)).json(); }
      catch(e){ await sleep(250); }
    }
    if(!ver) throw new Error("Chrome CDP 未就绪");
    this.ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((res, rej) => { this.ws.addEventListener("open", res); this.ws.addEventListener("error", rej); });
    this.ws.addEventListener("message", ev => this.onMessage(ev.data));
    try{
      await this.send("Browser.grantPermissions", {
        origin: new URL(BASE).origin,
        permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"]
      });
    }catch(e){ /* 无剪贴板授权时由页面提示 */ }
    const target = await this.send("Target.createTarget", { url: "about:blank" });
    const attached = await this.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    this.sid = attached.sessionId;
    for(const d of ["Page", "Runtime", "Log", "Network", "DOM"]) await this.send(`${d}.enable`, {}, this.sid);
    try{ await this.send("Emulation.setFocusEmulationEnabled", { enabled: true }, this.sid); }catch(e){}
    try{ await this.call("Page.bringToFront"); }catch(e){}
    try{ await this.send("Network.setBypassServiceWorker", { bypass: true }, this.sid); }catch(e){}
    return this;
  }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Page.javascriptDialogOpening"){
      this.send("Page.handleJavaScriptDialog", { accept: true }, msg.sessionId).catch(() => {});
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text) && !/Plugin version mismatch/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  call(method, params = {}){ return this.send(method, params, this.sid); }
  async evaluate(expr){
    const res = await this.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  }
  async waitFor(expr, label, timeout = 20000){
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await this.evaluate(expr); if(last) return last; }
      catch(e){ last = e.message; }
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  }
  async mouseMove(x, y){
    await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
  }
  async clickAt(x, y, button = "left"){
    const buttonMask = button === "right" ? 2 : 1;
    await this.mouseMove(x, y);
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons: buttonMask, clickCount: 1 });
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: 1 });
  }
  async typeText(text){ await this.call("Input.insertText", { text }); }
  async pressKey(key, code, modifiers = 0){
    const vk = { s: 83, f: 70, y: 89, Escape: 27, Enter: 13, Backspace: 8, Tab: 9, "/": 191, z: 90, a: 65, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 }[key] || 0;
    await this.call("Input.dispatchKeyEvent", { type: "keyDown", key, code: code || "", modifiers, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await this.call("Input.dispatchKeyEvent", { type: "keyUp", key, code: code || "", modifiers, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
  async click(sel){
    return this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
  }
  async login(user, pass){
    await this.call("Page.navigate", { url: BASE + "/login.html" });
    await this.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await this.evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pass)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await this.waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成");
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 25000);
    const curWs = await this.evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await this.evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await this.call("Page.navigate", { url: BASE + "/" });
      await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "切换空间", 25000);
    }
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "应用初始化", 25000);
    await this.sleep(700);
  }
  async sleep(ms){ await new Promise(r => setTimeout(r, ms)); }
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}
Browser.seq = 0;

main().catch(e => { console.error(e); process.exit(1); });
