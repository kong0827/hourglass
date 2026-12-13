/* 统一人员组件 E2E：真实 index.html + 真实 CSS + 真实 ESM，mock 后端返回公司/部门/岗位。
   覆盖：提醒弹窗收件人、新建项目初始成员、风险表单负责人浮层、原生人员筛选、多选人员浮层、删除人筛选。
   运行：node tools/e2e/people-unified.mjs
   输出：PASS/FAIL 行；截图落 E2E_SHOT_DIR（默认 /tmp）。 */
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const FRONT = path.join(ROOT, "frontend");
const PORT = Number(process.env.E2E_FRONT_PORT || 8099);
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 59998);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9481);
const SHOT_DIR = process.env.E2E_SHOT_DIR || "/tmp";
const HARNESS = path.join(FRONT, "_people-harness.html");
const BASE = "http://127.0.0.1:" + PORT + "/hourglass";

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log((cond ? "  PASS " : "  FAIL ") + msg); if(!cond) failed++; };

const MEMBERS = [
  { userId: "u-me", displayName: "孔祥金", username: "kongxiangjin", companyName: "沙漏科技", department: "产品研发中心", jobTitle: "产品负责人", role: "owner" },
  { userId: "u-2", displayName: "周劲松", username: "zhoujinsong", companyName: "沙漏科技", department: "后端组", jobTitle: "后端工程师", role: "member" },
  { userId: "u-3", displayName: "李欣", username: "lixin", companyName: "云启数据", department: "测试组", jobTitle: "测试负责人", role: "member" },
  { userId: "u-4", displayName: "王浩", username: "wanghao", companyName: "沙漏科技", department: "前端组", jobTitle: "前端工程师", role: "viewer" }
];

const mock = http.createServer((req, res) => {
  const u = new URL(req.url, "http://local");
  const p = u.pathname.replace(/^\/hourglass/, "");
  const send = data => {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ code: 0, data }));
  };
  if (p === "/api/reminders/candidates") {
    return send([
      { userId: "u-me", name: "孔祥金", company: "沙漏科技", department: "产品研发中心", role: "产品负责人", me: true },
      { userId: "u-2", name: "周劲松", company: "沙漏科技", department: "后端组", role: "后端工程师" },
      { userId: "u-3", name: "李欣", company: "云启数据", department: "测试组", role: "测试负责人" },
      { userId: "u-4", name: "王浩", company: "沙漏科技", department: "前端组", role: "前端工程师", disabled: true, reason: "无权查看该需求" }
    ]);
  }
  if (p === "/api/project-templates") return send([]);
  return send([]);
});

const harness = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>统一人员组件 harness</title></head>
<body>
<script type="module">
(async function(){
  var res = await fetch("index.html", { cache:"no-store" });
  var text = await res.text();
  var doc = new DOMParser().parseFromString(text, "text/html");
  doc.querySelectorAll('link[rel="stylesheet"]').forEach(function(l){
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = l.getAttribute("href");
    document.head.appendChild(link);
  });
  var app = doc.querySelector(".app");
  app.querySelectorAll("script").forEach(function(s){ s.remove(); });
  document.body.appendChild(document.importNode(app, true));
  ["taskDrawerMount", "overlaysMount"].forEach(function(id){
    var el = doc.getElementById(id);
    if(el) document.body.appendChild(document.importNode(el, true));
  });

  var state = await import("./js/core/state.js");
  var rt = state.rt;
  rt.currentUser = { id:"u-me", displayName:"孔祥金", username:"kongxiangjin" };
  rt.currentWs = { id:"w1", name:"沙漏研发空间", type:"shared", myRole:"owner" };
  rt.wsMembersCache = ${JSON.stringify(MEMBERS)};
  rt.reqList = [{ id:"p1", name:"沙漏 · 研发协作", status:"active" }, { id:"p2", name:"企微集成", status:"active" }];
  rt.projectSets = [];
  rt.reqSets = [];
  window.CURRENT_WORKSPACE = "w1";
  document.body.dataset.view = "projects";

  await import("./js/core/templates/index.js");
  await import("./js/core/select-picker.js");

  window.__openReminders = async function(){
    var m = await import("./js/core/reminders.js");
    m.openReminderModal({ objectType:"demand", objectId:"d1", objectTitle:"企业微信免登与消息推送" });
    return true;
  };
  window.__openProject = async function(){
    var m = await import("./js/views/projects.js");
    m.openProjectDialog(null);
    return true;
  };
  window.__openRisk = async function(){
    var m = await import("./js/views/riskregister.js");
    m.openRiskForm(null);
    return true;
  };
  window.__openMultiPicker = async function(){
    var pp = await import("./js/lib/people-picker.js");
    var anchor = document.createElement("button");
    anchor.id = "e2eMultiAnchor";
    anchor.textContent = "选择成员";
    document.body.appendChild(anchor);
    window.__multiOut = { confirmed: null };
    pp.openPeoplePicker({
      anchor: anchor, multi: true, title: "提醒谁",
      options: ${JSON.stringify(MEMBERS)}.map(pp.memberToOption),
      selectedIds: ["u-2"], emptyText: "暂无可选成员",
      onConfirm: function(ids){ window.__multiOut.confirmed = ids; }
    });
    return true;
  };
  window.__openDeleter = function(){
    var sel = document.createElement("select");
    sel.id = "trashDeleter";
    sel.innerHTML = '<option value="">全部删除人</option>'
      + '<option value="u-2">周劲松</option><option value="u-3">李欣</option>';
    document.body.appendChild(sel);
    sel.dispatchEvent(new MouseEvent("mousedown", { bubbles:true }));
    return true;
  };
  window.__ready = true;
})();
</script>
</body>
</html>
`;

fs.writeFileSync(HARNESS, harness);
mock.listen(MOCK_PORT, "127.0.0.1");

const server = spawn(process.execPath, [path.join(ROOT, "deploy/local/preview-server.js")], {
  cwd: ROOT,
  env: Object.assign({}, process.env, { FRONTEND_PORT:String(PORT), BACKEND_PORT:String(MOCK_PORT) }),
  stdio: "ignore"
});
const chrome = spawn(process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--remote-debugging-port=" + CDP_PORT,
   "--user-data-dir=" + fs.mkdtempSync(path.join(os.tmpdir(), "people-e2e-")),
   "--no-first-run", "--window-size=1440,1000", "--disable-dev-shm-usage"], { stdio:"ignore" });

let ws;
const errors = [];
const cleanup = () => {
  try{ ws && ws.close(); }catch(e){}
  try{ chrome.kill("SIGKILL"); }catch(e){}
  try{ server.kill("SIGKILL"); }catch(e){}
  try{ mock.close(); }catch(e){}
  try{ fs.unlinkSync(HARNESS); }catch(e){}
};
try{
  let up = false;
  for(let i = 0; i < 60 && !up; i++){
    try{ up = (await fetch(BASE + "/index.html")).ok; }catch(e){ await sleep(200); }
  }
  if(!up) throw new Error("静态预览未就绪：" + BASE);

  let version = null;
  for(let i = 0; i < 50 && !version; i++){
    try{ version = await (await fetch("http://127.0.0.1:" + CDP_PORT + "/json/version")).json(); }catch(e){ await sleep(200); }
  }
  if(!version) throw new Error("Chrome CDP 未就绪");
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", ev => {
    const msg = JSON.parse(ev.data);
    if(msg.id && pending.has(msg.id)){
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
      return;
    }
    if(msg.method === "Runtime.exceptionThrown") errors.push((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const i = ++id;
    const payload = { id:i, method, params };
    if(sessionId) payload.sessionId = sessionId;
    pending.set(i, { resolve, reject });
    ws.send(JSON.stringify(payload));
  });
  const target = await send("Target.createTarget", { url:"about:blank" });
  const attached = await send("Target.attachToTarget", { targetId:target.targetId, flatten:true });
  const sessionId = attached.sessionId;
  const call = (m, p) => send(m, p, sessionId);
  for(const d of ["Page", "Runtime", "Network"]) await call(`${d}.enable`);
  try{ await call("Network.setBypassServiceWorker", { bypass:true }); }catch(e){}
  try{ await call("Network.setCacheDisabled", { cacheDisabled:true }); }catch(e){}
  const viewport = async (w, h, mobile) => {
    await call("Emulation.setDeviceMetricsOverride", { width:w, height:h, deviceScaleFactor:1, mobile:!!mobile, screenWidth:w, screenHeight:h });
    await sleep(120);
  };
  await viewport(1440, 1000, false);

  const evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression:expr, awaitPromise:true, returnByValue:true, userGesture:true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await evaluate(expr); if(last) return last; }catch(e){ last = e.message; }
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const shot = async name => {
    const r = await call("Page.captureScreenshot", { format:"png", captureBeyondViewport:false });
    const file = path.join(SHOT_DIR, name);
    fs.writeFileSync(file, Buffer.from(r.data, "base64"));
    console.log("  截图 " + file);
  };

  console.log("统一人员组件 E2E\n  地址：" + BASE + "/_people-harness.html");
  await call("Page.navigate", { url: BASE + "/_people-harness.html" });
  await waitFor("document.readyState==='complete' && window.__ready===true", "harness 初始化");

  /* ---------- 1. 提醒弹窗收件人 ---------- */
  await evaluate("window.__openReminders()");
  await waitFor("document.querySelector('.reminder-layer .rm-member')", "提醒弹窗收件人");
  let rows = await evaluate(`[].map.call(document.querySelectorAll(".reminder-layer .rm-member"), function(r){
    return {
      name:(r.querySelector(".pp-opt-name .nm")||{}).textContent||"",
      role:(r.querySelector(".pp-opt-name .role")||{}).textContent||"",
      sub:(r.querySelector(".pp-opt-sub")||{}).textContent||"",
      avatar:!!r.querySelector(".avatar"),
      disabled:r.classList.contains("is-disabled"),
      reason:(r.querySelector(".rm-member-why")||{}).textContent||"",
      me:!!r.querySelector(".rm-me")
    };
  })`);
  check(rows.length === 4, "提醒：候选 4 人（实际 " + rows.length + "）");
  check(rows.every(r => r.avatar), "提醒：每行都有头像");
  check(rows.every(r => !!r.role && r.role !== "未设岗位"), "提醒：每行都有岗位");
  check(rows.every(r => r.sub.indexOf("·") > 0), "提醒：每行副行是「公司 · 部门」");
  check(rows[0].sub.indexOf("沙漏科技") === 0 && rows[0].sub.indexOf("产品研发中心") > 0, "提醒：第一行公司/部门正确（" + rows[0].sub + "）");
  check(rows[0].me === true, "提醒：本人有「我」标记");
  check(rows[3].disabled === true && rows[3].reason.indexOf("无权") >= 0, "提醒：无权成员禁用并注明原因");
  await shot("people-reminders-1440.png");

  await viewport(390, 844, true);
  await shot("people-reminders-390.png");
  await viewport(1440, 1000, false);
  await evaluate(`document.querySelector(".reminder-layer [data-rm-x]").click(); true`);
  await sleep(150);

  /* ---------- 2. 新建项目初始成员 ---------- */
  await evaluate("window.__openProject()");
  await waitFor("!document.getElementById('dlgProject').hidden && document.querySelector('.proj-member-row')", "新建项目成员列表");
  rows = await evaluate(`[].map.call(document.querySelectorAll(".proj-member-row"), function(r){
    return {
      name:(r.querySelector(".pp-opt-name .nm")||{}).textContent||"",
      role:(r.querySelector(".pp-opt-name .role")||{}).textContent||"",
      sub:(r.querySelector(".pp-opt-sub")||{}).textContent||"",
      avatar:!!r.querySelector(".avatar"),
      viewer:!!r.querySelector(".proj-member-role")
    };
  })`);
  check(rows.length === 3, "项目：排除本人后 3 名可选成员（实际 " + rows.length + "）");
  check(rows.every(r => r.avatar), "项目：每行都有头像");
  check(rows.every(r => !!r.role && r.role !== "未设岗位"), "项目：每行都有岗位");
  check(rows.every(r => r.sub.indexOf("·") > 0), "项目：每行副行是「公司 · 部门」");
  check(rows.some(r => r.sub.indexOf("云启数据") === 0), "项目：跨公司成员带公司名");
  check(rows.some(r => r.viewer), "项目：查看者保留「查看者」标记");
  const ownerBtn = await evaluate(`(function(){
    var b=document.getElementById("rOwnerBtn");
    return b ? { hidden:!!b.closest("[hidden]"), text:(b.textContent||"").replace(/\\s+/g," ").trim() } : null;
  })()`);
  check(ownerBtn && ownerBtn.text.indexOf("未指定") >= 0, "项目：负责人按钮显示未指定");
  await shot("people-project-1440.png");
  await viewport(390, 844, true);
  await shot("people-project-390.png");
  await viewport(1440, 1000, false);
  await evaluate(`document.getElementById("dlgProject").querySelector('[data-req-cancel], .sheet-head [data-close], [data-proj-cancel]') ? (document.getElementById("dlgProject").querySelector('[data-req-cancel]')||{}).click() : true; document.querySelectorAll(".modal-layer").forEach(function(l){ l.classList.remove("open"); l.hidden = false; }); true`);
  await sleep(150);

  /* ---------- 3. 风险表单负责人浮层 ---------- */
  await evaluate("window.__openRisk()");
  await waitFor("document.querySelector('.rk-form [data-rk-owner-btn]')", "风险表单负责人按钮");
  await shot("people-risk-1440.png");
  await evaluate(`document.querySelector('.rk-form [data-rk-owner-btn]').click(); true`);
  await waitFor("document.querySelectorAll('.people-picker .pp-opt').length", "负责人浮层选项");
  const opts = await evaluate(`[].map.call(document.querySelectorAll(".people-picker .pp-opt"), function(o){
    return {
      name:(o.querySelector(".pp-opt-name .nm")||{}).textContent||"",
      role:(o.querySelector(".pp-opt-name .role")||{}).textContent||"",
      sub:(o.querySelector(".pp-opt-sub")||{}).textContent||"",
      avatar:!!o.querySelector(".avatar")
    };
  })`);
  check(opts.length === 4, "风险负责人：浮层列出 4 人（实际 " + opts.length + "）");
  check(opts.every(o => o.avatar), "风险负责人：选项都有头像");
  check(opts.every(o => !!o.role && o.role !== "未设岗位"), "风险负责人：选项都有岗位");
  const groups = await evaluate(`[].map.call(document.querySelectorAll(".people-picker .pp-group"), function(g){
    return (g.textContent || "").replace(/\\s+/g, " ").trim();
  })`);
  check(groups.some(t => t.indexOf("沙漏科技") >= 0) && groups.some(t => t.indexOf("云启数据") >= 0), "风险负责人：公司分组可见（" + groups.join(" | ") + "）");
  check(opts.some(o => o.sub.indexOf("后端组") >= 0) && opts.some(o => o.sub.indexOf("测试组") >= 0), "风险负责人：分组行显示部门");
  await shot("people-risk-picker-1440.png");
  await viewport(390, 844, true);
  await shot("people-risk-picker-390.png");
  await viewport(1440, 1000, false);
  await evaluate(`document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles:true })); document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles:true })); document.querySelectorAll(".modal-layer").forEach(function(l){ l.classList.remove("open"); l.hidden = false; }); true`);
  await sleep(250);

  /* ---------- 4. 原生人员筛选下拉统一接管 ---------- */
  await evaluate(`(function(){
    document.querySelectorAll(".view").forEach(function(v){ v.classList.remove("on"); });
    document.getElementById("view-branches").classList.add("on");
    var sel = document.getElementById("branchOwnerFilter");
    sel.innerHTML = '<option value="">全部负责人</option>'
      + '<option value="u-2" data-name="周劲松">周劲松（3）</option>'
      + '<option value="u-3" data-name="李欣">李欣（2）</option>'
      + '<option value="__none__">未指派（1）</option>';
    return true;
  })()`);
  await evaluate(`document.getElementById("branchOwnerFilter").dispatchEvent(new MouseEvent("mousedown", { bubbles:true })); true`);
  await waitFor("document.querySelectorAll('.people-picker .pp-opt').length", "筛选下拉打开人员浮层");
  const fopts = await evaluate(`[].map.call(document.querySelectorAll(".people-picker .pp-opt"), function(o){
    return {
      name:(o.querySelector(".pp-opt-name .nm")||{}).textContent||"",
      role:(o.querySelector(".pp-opt-name .role")||{}).textContent||"",
      sub:(o.querySelector(".pp-opt-sub")||{}).textContent||"",
      plain:o.classList.contains("plain")
    };
  })`);
  check(fopts.some(o => o.name === "周劲松"), "筛选：成员姓名已去掉计数后缀");
  const fgroups = await evaluate(`[].map.call(document.querySelectorAll(".people-picker .pp-group"), function(g){ return (g.textContent || "").replace(/\\s+/g, " ").trim(); })`);
  check(fopts.some(o => o.name === "周劲松" && o.role === "后端工程师" && o.sub.indexOf("后端组") >= 0), "筛选：成员行带岗位与部门");
  check(fgroups.some(t => t.indexOf("沙漏科技") >= 0) && fgroups.some(t => t.indexOf("云启数据") >= 0), "筛选：公司分组可见（" + fgroups.join(" | ") + "）");
  check(fopts.some(o => o.plain && o.name === "未指派"), "筛选：未指派为纯文本项，不编造公司/部门");
  check((await evaluate(`document.querySelectorAll(".select-pop").length`)) === 0, "筛选：未落回原生自绘下拉");
  await shot("people-filter-1440.png");
  await evaluate(`document.querySelector('.people-picker [data-pick="u-2"]').click(); true`);
  await sleep(120);
  check((await evaluate(`document.getElementById("branchOwnerFilter").value`)) === "u-2", "筛选：选择后写回原 select 并触发筛选");

  /* ---------- 5. 非人员下拉不被接管 ---------- */
  await evaluate(`document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles:true })); document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles:true })); true`);
  await sleep(150);
  await evaluate("window.__openProject()");
  await waitFor("!document.getElementById('dlgProject').hidden && document.querySelector('.proj-member-row')", "项目弹窗重新打开");
  await evaluate(`(function(){
    document.querySelector(".proj-member-row [data-member-toggle]").click();
    return true;
  })()`);
  await sleep(120);
  await evaluate(`(function(){
    var sel = document.querySelector(".proj-member-row [data-member-access]");
    if(sel){ sel.disabled = false; sel.dispatchEvent(new MouseEvent("mousedown", { bubbles:true })); }
    return true;
  })()`);
  await sleep(200);
  check((await evaluate(`document.querySelectorAll(".people-picker").length`)) === 0, "项目权限下拉不弹人员浮层");
  check((await evaluate(`document.querySelectorAll(".select-pop").length`)) === 1, "项目权限下拉仍走普通自绘下拉");

  /* ---------- 6. 多选人员浮层（AI 草稿的提醒谁 / 指定成员 / 提醒成员共用） ---------- */
  await evaluate(`document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles:true })); true`);
  await sleep(150);
  await evaluate("window.__openMultiPicker()");
  await waitFor("document.querySelector('.people-picker.is-multi .pp-opt')", "多选人员浮层");
  const mopts = await evaluate(`[].map.call(document.querySelectorAll(".people-picker .pp-opt"), function(o){
    return {
      id:o.dataset.pick,
      name:(o.querySelector(".pp-opt-name .nm")||{}).textContent||"",
      role:(o.querySelector(".pp-opt-name .role")||{}).textContent||"",
      sub:(o.querySelector(".pp-opt-sub")||{}).textContent||"",
      on:!!(o.querySelector(".pp-box") && o.querySelector(".pp-box").classList.contains("on")),
      avatar:!!o.querySelector(".avatar")
    };
  })`);
  check(mopts.length === 4, "多选：列出 4 人（实际 " + mopts.length + "）");
  check(mopts.every(o => o.avatar), "多选：每行都有头像");
  check(mopts.every(o => !!o.role && o.role !== "未设岗位"), "多选：每行都有岗位");
  check(mopts.every(o => o.sub.indexOf("未设部门") < 0), "多选：分组行副行显示部门");
  check(mopts.filter(o => o.on).length === 1 && mopts.some(o => o.id === "u-2" && o.on), "多选：初始勾选由 selectedIds 决定");
  check((await evaluate(`(document.querySelector(".people-picker [data-pp-count]")||{}).textContent`)) === "已选 1 人", "多选：底部显示已选 1 人");
  check((await evaluate(`document.querySelectorAll(".people-picker .pp-check").length`)) === 0, "多选：不显示单选的「当前」标记");
  await shot("people-multi-1440.png");
  await evaluate(`document.querySelector('.people-picker [data-pick="u-3"]').click(); true`);
  await sleep(120);
  check((await evaluate(`(document.querySelector(".people-picker [data-pp-count]")||{}).textContent`)) === "已选 2 人", "多选：点行只切换勾选并更新计数");
  check((await evaluate(`document.querySelectorAll(".people-picker").length`)) === 1, "多选：点行不关闭浮层");
  check((await evaluate(`!!document.querySelector('.people-picker [data-pick="u-3"] .pp-box.on')`)) === true, "多选：新勾选行显示勾选框");
  check((await evaluate(`(document.querySelector('.people-picker [data-pick="__clear_multi__"] span:last-child')||{}).textContent||""`)).indexOf("2 人") >= 0, "多选：清空行人数随勾选同步");
  await viewport(390, 844, true);
  await shot("people-multi-390.png");
  await viewport(1440, 1000, false);
  await evaluate(`document.querySelector(".people-picker [data-pp-ok]").click(); true`);
  await sleep(120);
  check(JSON.stringify(await evaluate("window.__multiOut.confirmed")) === JSON.stringify(["u-2", "u-3"]), "多选：确定后按候选顺序回传 ids");
  check((await evaluate(`document.querySelectorAll(".people-picker").length`)) === 0, "多选：确定后关闭浮层");

  /* ---------- 7. 删除人筛选下拉（deleter）也走统一人员浮层 ---------- */
  await evaluate("window.__openDeleter()");
  await waitFor("document.querySelectorAll('.people-picker .pp-opt').length", "删除人筛选打开人员浮层");
  const dopts = await evaluate(`[].map.call(document.querySelectorAll(".people-picker .pp-opt"), function(o){
    return {
      name:(o.querySelector(".pp-opt-name .nm")||{}).textContent||"",
      role:(o.querySelector(".pp-opt-name .role")||{}).textContent||"",
      sub:(o.querySelector(".pp-opt-sub")||{}).textContent||"",
      plain:o.classList.contains("plain")
    };
  })`);
  check(dopts.some(o => o.name === "周劲松" && o.role === "后端工程师"), "删除人：成员行带岗位");
  check(dopts.some(o => o.name === "周劲松" && o.sub.indexOf("后端组") >= 0), "删除人：成员行带部门");
  check((await evaluate(`(document.querySelector(".people-picker .pp-clear")||{}).textContent || ""`)).indexOf("全部删除人") >= 0, "删除人：清空项沿用「全部删除人」");
  check(dopts.every(o => !o.plain), "删除人：成员行都来自空间成员，无纯文本占位");
  await shot("people-deleter-1440.png");
  await evaluate(`document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles:true })); true`);
  await sleep(150);

  check(errors.length === 0, "运行期无异常" + (errors.length ? "：" + errors.slice(0, 3).join(" | ") : ""));
} catch (e) {
  console.log("  FAIL " + e.message);
  failed++;
} finally {
  cleanup();
}
console.log(failed ? ("\\n失败 " + failed + " 项") : "\\n全部通过");
process.exit(failed ? 1 : 0);
