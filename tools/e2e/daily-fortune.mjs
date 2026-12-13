/* 每日沙签 + 节日限定形态 E2E：真实 index.html markup + 真实 CSS + 真实 ESM，冻结本地时间
   运行：node tools/e2e/daily-fortune.mjs
   说明：同 sand-say.mjs，静态预览 + 同源 harness；本套打开沙签与摆件，验证三落点、四态、
        25 分钟专注、外观设置与节日形态自动/手动/趣味日切换。
   输出：PASS/FAIL 行；截图落 E2E_SHOT_DIR（默认 /tmp）。 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const FRONT = path.join(ROOT, "frontend");
const PORT = Number(process.env.E2E_FRONT_PORT || 8098);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9480);
const SHOT_DIR = process.env.E2E_SHOT_DIR || "/tmp";
const HARNESS = path.join(FRONT, "_df-harness.html");
const BASE = "http://127.0.0.1:" + PORT + "/hourglass";

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log((cond ? "  PASS " : "  FAIL ") + msg); if(!cond) failed++; };

const harness = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>每日沙签 harness</title></head>
<body data-view="mine">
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
  var dfc = doc.getElementById("dfCard");
  if(dfc) document.body.appendChild(document.importNode(dfc, true));
  ["taskDrawerMount", "overlaysMount"].forEach(function(id){
    var el = doc.getElementById(id);
    if(el) document.body.appendChild(document.importNode(el, true));
  });
  document.body.dataset.view = "mine";

  document.getElementById("viewTitle").textContent = "我的工作";
  document.getElementById("brandSub").textContent = "运营研发中心";
  document.getElementById("pageTitleText").textContent = "我的工作";
  document.getElementById("pageSub").textContent = "今天 3 项到期，其中 1 项被阻塞。";
  document.querySelector("#pageHead .ph-acts").style.display = "none";

  document.getElementById("view-mine").classList.add("on");
  document.getElementById("mineBrief").innerHTML =
    '<span class="mw-txt">今天 <strong>3</strong> 项到期，其中 <strong>1</strong> 项被阻塞；本周完成 11 / 21。</span>' +
    '<span class="mw-brief-meta"><span class="dot"></span>11-23 周一</span>';
  var tb = document.getElementById("mineToolbar");
  tb.hidden = false;
  document.getElementById("mineChips").innerHTML =
    '<button class="mw-chip" aria-pressed="true">分派给我 <b>9</b></button>' +
    '<button class="mw-chip" aria-pressed="false">全部 <b>21</b></button>';
  document.getElementById("mineBody").innerHTML =
    '<div class="card"><div style="padding:14px 16px;color:var(--text-3);font-size:12px">（harness 占位内容）</div></div>';

  var RealDate = Date;
  var frozen = null;
  class FakeDate extends RealDate {
    constructor(){
      if(arguments.length === 0 && frozen !== null) super(frozen);
      else super(...arguments);
    }
    static now(){ return frozen !== null ? frozen : RealDate.now(); }
  }
  window.Date = FakeDate;
  window.__setNow = function(y, m, d, h, mi){ frozen = new RealDate(y, m - 1, d, h, mi, 0, 0).getTime(); };
  window.__setNow(2026, 11, 23, 15, 20);
  window.__switch = function(which){
    document.querySelectorAll(".view.on").forEach(function(v){ v.classList.remove("on"); });
    document.getElementById("view-" + which).classList.add("on");
    document.body.dataset.view = which;
    var title = which === "profile" ? "个人设置" : "我的工作";
    document.getElementById("pageTitleText").textContent = title;
    document.getElementById("viewTitle").textContent = title;
    if(which === "profile"){
      if(window.__ss) window.__ss.mountSandSaySettings();
      if(window.__ornMount) window.__ornMount();
      if(window.__dfMount) window.__dfMount();
      document.getElementById("me-appearance").scrollIntoView({ block:"start" });
    }
  };
  window.__switch("mine");
  window.__focusDetail = null;
  window.addEventListener("ds:mine-focus", function(e){ window.__focusDetail = e.detail; });

  if(!localStorage.getItem("ds.sandSay.v1")) localStorage.setItem("ds.sandSay.v1", JSON.stringify({ on:true, offWork:"18:00", mode:"always" }));
  if(!localStorage.getItem("ds.ornament.v1")) localStorage.setItem("ds.ornament.v1", JSON.stringify({ on:true, pick:"classic", fest:"auto", fun:false }));

  var state = await import("./js/core/state.js");
  state.rt.currentUser = { id:"u-e2e", displayName:"测试用户", username:"e2e" };
  state.rt.currentWs = { id:"w1", name:"测试空间", type:"shared", myRole:"member" };
  state.rt.fortuneSignals = {
    pending:9, overdue:2, today:3, blocked:1, review:2, plans:1, milestones:1, projectCount:3, ready:true
  };
  window.__rt = state.rt;
  await import("./js/core/templates/index.js");

  var ss = await import("./js/core/sand-say.js");
  var orn = await import("./js/core/side-ornament.js");
  var df = await import("./js/core/daily-fortune.js");
  orn.initSideOrnament();
  orn.mountOrnamentSettings();
  ss.initSandSay();
  window.__ornMount = orn.mountOrnamentSettings;
  window.__dfMount = df.mountFortuneSettings;
  window.__ss = ss;
  window.__df = df;
  window.__orn = orn;
  window.__ssReady = true;
})();
</script>
</body>
</html>
`;

fs.writeFileSync(HARNESS, harness);

const server = spawn(process.execPath, [path.join(ROOT, "deploy/local/preview-server.js")], {
  cwd: ROOT,
  env: Object.assign({}, process.env, { FRONTEND_PORT:String(PORT), BACKEND_PORT:"59999" }),
  stdio: "ignore"
});
const chrome = spawn(process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--remote-debugging-port=" + CDP_PORT,
   "--user-data-dir=" + fs.mkdtempSync(path.join(os.tmpdir(), "df-e2e-")),
   "--no-first-run", "--window-size=1440,1000", "--disable-dev-shm-usage"], { stdio:"ignore" });

let ws;
const errors = [];
try{
  let up = false;
  for(let i = 0; i < 60 && !up; i++){
    try{
      const r = await fetch(BASE + "/index.html");
      up = r.ok;
    }catch(e){ await sleep(200); }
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
  await call("Emulation.setDeviceMetricsOverride", { width:1440, height:1000, deviceScaleFactor:1, mobile:false, screenWidth:1440, screenHeight:1000 });
  try{ await call("Page.bringToFront"); }catch(e){}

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
  const snap = () => evaluate(`(function(){
    var line=document.getElementById("mineSays"), slot=document.getElementById("sideOrnament"), bub=document.getElementById("sandBubble");
    var chip=document.getElementById("sandBubbleChip"), txt=document.getElementById("sandBubbleText"), card=document.getElementById("dfCard");
    return {
      lineHidden:line.hidden,
      lineText:line.textContent.replace(/\\s+/g," ").trim(),
      lineChips:[].map.call(line.querySelectorAll(".ss-chip"),function(c){return c.textContent.trim();}),
      isFortune:line.classList.contains("ss-line-fortune"),
      hasSeal:!!line.querySelector(".ss-seal"),
      hasFocus:!!line.querySelector(".ss-focus"),
      bubbleHidden:bub.hidden, bubbleShow:bub.classList.contains("show"),
      bubbleTitle:(document.getElementById("sandBubbleTitle")||{}).textContent||"",
      bubbleText:txt.textContent.replace(/\\s+/g," ").trim(),
      bubbleChip:chip.hidden?"":chip.textContent,
      cardHidden:card.hidden, cardShow:card.classList.contains("show"),
      cardText:card.textContent.replace(/\\s+/g," ").trim(),
      ornCls:slot.querySelector("svg")?slot.querySelector("svg").getAttribute("class"):"",
      focus:window.__df.focusState(),
      pref:localStorage.getItem("ds.fortune.v1")||""
    };
  })()`);
  const setNow = async (y, m, d, h, mi) => {
    await evaluate(`window.__setNow(${y},${m},${d},${h},${mi}); window.dispatchEvent(new Event("resize")); window.__ss.render(); true`);
    await sleep(120);
  };
  const shot = async (name, clip) => {
    const r = await call("Page.captureScreenshot", { format:"png", clip: Object.assign({ scale:1 }, clip), captureBeyondViewport:false });
    const file = path.join(SHOT_DIR, name);
    fs.writeFileSync(file, Buffer.from(r.data, "base64"));
    console.log("  截图 " + file);
  };

  console.log("每日沙签 E2E\n  地址：" + BASE + "/_df-harness.html");
  await call("Page.navigate", { url: BASE + "/_df-harness.html" });
  await waitFor("document.readyState==='complete' && window.__ssReady===true", "harness 初始化");

  /* ---------- 页头一行 ---------- */
  let s = await snap();
  check(s.lineHidden === false, "页头一行显示");
  check(s.isFortune === true && s.hasSeal, "页头使用每日沙签（签章）");
  check(s.lineText.indexOf("今日沙签") >= 0, "页头有「今日沙签」");
  check(s.lineText.indexOf("宜") >= 0 && s.lineText.indexOf("忌") >= 0, "页头有宜与忌");
  check(s.lineText.indexOf("被阻塞 1") >= 0, "个人句/标签带被阻塞 1");
  check(s.lineChips.join("|") === "被阻塞 1|待评审 2", "最多两个数据标签（实际 " + s.lineChips.join("|") + "）");
  check(s.lineText.indexOf("开始 25 分钟") >= 0, "未读时有 25 分钟入口");
  check(s.focus.active === false, "默认没有进行中的专注");
  const chipTags = await evaluate(`[].map.call(document.querySelectorAll("#mineSays .ss-chip"), function(c){
    return c.tagName + ":" + (c.getAttribute("data-chip") || "");
  }).join("|")`);
  check(chipTags === "BUTTON:blocked|BUTTON:review", "数据标签是按钮且带跳转键（实际 " + chipTags + "）");
  await evaluate(`document.querySelector('#mineSays [data-chip="review"]').click(); true`);
  check((await evaluate(`window.__focusDetail && window.__focusDetail.section`)) === "review", "点待评审跳到待办并定位评审分区");
  check((await snap()).isFortune === true, "点数据标签不把签标成已读");
  await evaluate(`document.querySelector('#mineSays [data-chip="blocked"]').click(); true`);
  check((await evaluate(`window.__focusDetail && window.__focusDetail.blocked`)) === true, "点阻塞带上只看阻塞");

  /* ---------- 气泡 ---------- */
  await evaluate(`document.getElementById("sideOrnament").click(); true`);
  await sleep(120);
  s = await snap();
  check(s.bubbleShow === true, "点击摆件固定气泡");
  check(s.bubbleTitle === "今日沙签", "气泡标题为今日沙签");
  check(s.bubbleChip === "11-23 周一", "气泡标签是日期与星期（实际 " + s.bubbleChip + "）");
  check(s.bubbleText.indexOf("宜") >= 0 && s.bubbleText.indexOf("忌") >= 0, "气泡显示宜忌");
  check(s.bubbleText.indexOf("1 项被阻塞") >= 0, "气泡带个人句");
  await evaluate(`document.getElementById("sideOrnament").click(); true`);

  /* ---------- 右下角轻卡 ---------- */
  await waitFor("!document.getElementById('dfCard').hidden", "右下角轻卡出现", 6000);
  await sleep(220);
  s = await snap();
  check(s.cardShow === true, "轻卡带出现动画");
  check(s.cardText.indexOf("今日沙签") >= 0 && s.cardText.indexOf("宜") >= 0, "轻卡显示今日沙签与宜");
  check(s.cardText.indexOf("开始 25 分钟") >= 0, "轻卡有 25 分钟按钮");
  await shot("df-mine-card.png", { x:0, y:0, width:1440, height:1000 });

  /* ---------- 未读 → 忽略 → 已读 → 展开 ---------- */
  await evaluate(`document.querySelector('#mineSays .ss-x').click(); true`);
  await sleep(280);
  s = await snap();
  check(s.isFortune === false, "忽略后页头不再显示沙签");
  check(s.lineText.indexOf("下午的沙，流得最慢") >= 0, "忽略后页头回到沙漏说");
  check(s.bubbleTitle === "沙漏说", "忽略后气泡回到沙漏说");
  check(s.cardHidden === true, "忽略后轻卡也不出现");

  await evaluate(`window.__df.resetFortune(); true`);
  await sleep(120);
  await evaluate(`document.getElementById("mineSays").click(); true`);
  await sleep(120);
  s = await snap();
  check(s.lineText.indexOf("已读") >= 0, "点整行后收成已读");
  check(s.hasFocus === false, "已读态不再占专注按钮");
  await evaluate(`document.querySelector('#mineSays [data-fortune="expand"]').click(); true`);
  await sleep(120);
  s = await snap();
  check(s.lineText.indexOf("忌") >= 0 && s.hasFocus === true, "点展开恢复完整签");

  /* ---------- 25 分钟专注 ---------- */
  await evaluate(`document.querySelector('#mineSays [data-fortune="focus"]').click(); true`);
  await sleep(150);
  s = await snap();
  check(s.focus.active === true && s.focus.mins === 25, "开始 25 分钟专注");
  check(s.lineText.indexOf("已读") >= 0, "专注后签收成已读");
  await evaluate(`document.querySelector('#mineSays [data-fortune="expand"]').click(); true`);
  await sleep(100);
  s = await snap();
  check(s.lineText.indexOf("专注 ") >= 0, "展开后显示专注倒计时");
  await evaluate(`document.querySelector('#mineSays [data-fortune="stopfocus"]').click(); true`);
  await sleep(120);
  s = await snap();
  check(s.focus.active === false, "点计时结束专注");

  /* ---------- 专注完成彩蛋 ---------- */
  await evaluate(`window.__df.resetFortune(); window.__ss.render(); true`);
  await sleep(120);
  await evaluate(`document.querySelector('#mineSays [data-fortune="focus"]').click(); true`);
  await sleep(200);
  check((await snap()).focus.active === true, "彩蛋：开始一次 25 分钟专注");
  await setNow(2026, 11, 23, 15, 50);
  await sleep(1500);
  s = await snap();
  check(s.focus.active === false, "彩蛋：到点自动结束专注");
  await evaluate(`document.getElementById("sideOrnament").classList.contains("ss-gold")`).then(v => {
    check(v === true, "彩蛋：专注完成时摆件金色高亮");
  });
  const toastText = () => evaluate(`[].map.call(document.querySelectorAll("#toastWrap .tmsg"), function(t){ return t.textContent; }).join("|")`);
  check((await toastText()).indexOf("鼓了个掌") >= 0, "彩蛋：完成提示换成鼓掌（实际 " + (await toastText()) + "）");
  check((await evaluate(`((JSON.parse(localStorage.getItem("ds.fortune.v1"))||{}).focusDone||{})["2026-11-23"]`)) === 1, "彩蛋：完成一次记一次");

  await evaluate(`(function(){
    var p = JSON.parse(localStorage.getItem("ds.fortune.v1")||"{}");
    p.focusDone = p.focusDone || {}; p.focusDone["2026-11-23"] = 3;
    localStorage.setItem("ds.fortune.v1", JSON.stringify(p));
    window.dispatchEvent(new StorageEvent("storage", { key:"ds.fortune.v1" }));
    return true;
  })()`);
  await sleep(150);
  await evaluate(`window.__df.startFocus(25); true`);
  await sleep(150);
  await setNow(2026, 11, 23, 16, 20);
  await sleep(1500);
  check((await toastText()).indexOf("今天可以收工了") >= 0, "彩蛋：第四个 25 分钟提示收工（实际 " + (await toastText()) + "）");
  check((await evaluate(`((JSON.parse(localStorage.getItem("ds.fortune.v1"))||{}).focusDone||{})["2026-11-23"]`)) === 4, "彩蛋：第四个也记账");

  /* ---------- 清零彩蛋 ---------- */
  await evaluate(`window.__rt.fortuneSignals = { pending:0, overdue:0, today:0, blocked:0, review:0, plans:0, milestones:0, projectCount:3, ready:true };
    window.dispatchEvent(new Event("fortune:signals")); true`);
  await sleep(350);
  s = await snap();
  check(await evaluate(`document.getElementById("sideOrnament").classList.contains("ss-zero")`), "彩蛋：待办清零时摆件躺平");
  check(s.bubbleShow === true, "彩蛋：清零时气泡主动出现");
  check(s.bubbleTitle === "今天没有待办", "彩蛋：清零气泡标题（实际 " + s.bubbleTitle + "）");
  check(s.bubbleChip === "躺平", "彩蛋：清零气泡标签是躺平");
  check(s.bubbleText.indexOf("沙子先躺一会儿") >= 0, "彩蛋：清零气泡文案");
  check((await evaluate(`(JSON.parse(localStorage.getItem("ds.fortune.v1"))||{}).zero`)) === "2026-11-23", "彩蛋：清零一天只触发一次");
  await shot("df-zero.png", { x:0, y:0, width:1440, height:1000 });
  await evaluate(`window.__rt.fortuneSignals = { pending:9, overdue:2, today:3, blocked:1, review:2, plans:1, milestones:1, projectCount:3, ready:true };
    window.dispatchEvent(new Event("fortune:signals")); true`);
  await sleep(200);

  /* ---------- 轻卡稍后 ---------- */
  await evaluate(`window.__df.resetFortune(); window.__ss.render(); true`);
  await sleep(1600);
  await waitFor("!document.getElementById('dfCard').hidden", "轻卡再次出现", 6000);
  await evaluate(`document.querySelector('#dfCard [data-df="later"]').click(); true`);
  await sleep(240);
  s = await snap();
  check(s.cardHidden === true, "轻卡点稍后收起");

  /* ---------- 外观设置 ---------- */
  await evaluate(`window.__switch("profile"); true`);
  await sleep(200);
  check(await evaluate(`document.getElementById("meFfOn").checked`), "设置：每日沙签默认开");
  check(await evaluate(`document.getElementById("meFfCard").checked`), "设置：右下角轻卡默认开");
  check((await evaluate(`document.getElementById("meFfPreview").textContent`)).indexOf("今日沙签") >= 0, "设置：预览显示今日沙签");
  await shot("df-settings.png", { x:0, y:0, width:1440, height:1000 });
  await evaluate(`document.getElementById("meFfOn").click(); true`);
  await sleep(140);
  check((await evaluate(`document.getElementById("meFfPreview").textContent`)).indexOf("已关闭") >= 0, "关闭后预览说明回到沙漏说");
  await evaluate(`document.getElementById("meFfOn").click(); true`);
  await sleep(140);

  /* ---------- 愚人节反转签 ---------- */
  await evaluate(`window.__switch("mine"); window.__df.resetFortune(); true`);
  await setNow(2026, 4, 1, 10, 0);
  await sleep(150);
  const foolPair = await evaluate(`(async function(){
    var M = await import("./js/core/fortune-model.js");
    var p = M.pairOfDate("2026-04-01");
    return { yi:p[0], ji:p[1], fool:M.isFoolDay("2026-04-01") };
  })()`);
  check(foolPair.fool === true && foolPair.yi && foolPair.ji, "愚人节：模型判定为反转日");
  s = await snap();
  check(s.lineText.indexOf("宜" + foolPair.yi) >= 0 && s.lineText.indexOf("忌" + foolPair.ji) >= 0,
    "愚人节：页头用对调后的宜忌（实际 " + s.lineText + "）");
  await evaluate(`window.dispatchEvent(new Event("fortune:signals")); true`);
  await sleep(260);
  s = await snap();
  check(s.cardText.indexOf("愚人节特别版") >= 0 && s.cardText.indexOf("宜忌互换") >= 0, "愚人节：轻卡带特别版说明");
  await shot("df-fool.png", { x:0, y:0, width:1440, height:1000 });
  await evaluate(`document.getElementById("sideOrnament").click(); true`);
  await sleep(140);
  s = await snap();
  check(s.bubbleTitle.indexOf("愚人节特别版") >= 0, "愚人节：气泡标题带特别版（实际 " + s.bubbleTitle + "）");
  check(s.bubbleText.indexOf("今天宜忌互换，别当真") >= 0, "愚人节：气泡说明宜忌互换");
  await evaluate(`document.getElementById("sideOrnament").click(); true`);
  await sleep(120);
  await evaluate(`document.getElementById("mineSays").click(); true`);
  await sleep(160);
  check((await toastText()).indexOf("你居然信了") >= 0, "愚人节：第一次读签被调侃（实际 " + (await toastText()) + "）");

  /* ---------- 中秋：自动换上 ---------- */
  await evaluate(`window.__switch("mine"); window.__df.resetFortune(); true`);
  await setNow(2026, 9, 25, 10, 0);
  s = await snap();
  check(s.ornCls.indexOf("fest-moon") >= 0, "中秋摆件换成月满形态（实际 " + s.ornCls + "）");
  check(s.lineChips.indexOf("今天中秋") >= 0, "中秋页头带节日标签（实际 " + s.lineChips.join("|") + "）");
  await evaluate(`document.getElementById("sideOrnament").click(); true`);
  await sleep(120);
  s = await snap();
  check(s.bubbleTitle === "今天中秋", "中秋气泡标题是今天中秋（实际 " + s.bubbleTitle + "）");
  check(s.bubbleChip === "月满沙漏", "中秋气泡标签是形态名");
  check(s.bubbleText.indexOf("节日过后自动换回") >= 0, "中秋气泡说明节后自动换回");
  await evaluate(`document.getElementById("sideOrnament").click(); true`);
  await shot("df-festival-moon.png", { x:0, y:0, width:1440, height:1000 });

  /* ---------- 次日恢复 ---------- */
  await setNow(2026, 9, 28, 10, 0);
  s = await snap();
  check(s.ornCls.indexOf("fest-") < 0, "中秋假期后恢复手选形态（实际 " + s.ornCls + "）");

  /* ---------- 节前预热 ---------- */
  await setNow(2026, 9, 21, 10, 0);
  s = await snap();
  check(s.ornCls.indexOf("fest-") < 0, "中秋前 4 天还不换形态（实际 " + s.ornCls + "）");
  await setNow(2026, 9, 22, 10, 0);
  s = await snap();
  check(s.ornCls.indexOf("fest-moon") >= 0, "中秋前 3 天换上月满形态（实际 " + s.ornCls + "）");
  check(s.lineChips.indexOf("中秋 3 天后") >= 0, "节前页头说 3 天后（实际 " + s.lineChips.join("|") + "）");
  await evaluate(`document.getElementById("sideOrnament").click(); true`);
  await sleep(120);
  s = await snap();
  check(s.bubbleTitle === "还有 3 天到中秋", "节前气泡标题带倒计时（实际 " + s.bubbleTitle + "）");
  check(s.bubbleText.indexOf("节日过后自动换回") >= 0, "节前气泡说明节后自动换回");
  await evaluate(`document.getElementById("sideOrnament").click(); true`);
  await shot("df-festival-pre.png", { x:0, y:0, width:1440, height:1000 });

  /* ---------- 设置：换回 / 换上 ---------- */
  await evaluate(`window.__switch("profile"); true`);
  await setNow(2026, 9, 25, 10, 0);
  check((await evaluate(`document.getElementById("meFestTitle").textContent`)) === "中秋 · 月满沙漏", "设置：节日卡显示月满沙漏");
  check((await evaluate(`document.getElementById("meFestTry").textContent`)) === "换回经典", "设置：当天可换回经典");
  await evaluate(`document.getElementById("meFestTry").click(); true`);
  await sleep(140);
  check((await evaluate(`document.querySelector("#sideOrnament svg").getAttribute("class")`)).indexOf("fest-") < 0, "换回后摆件回到经典");
  check((await evaluate(`document.getElementById("meFestTry").textContent`)) === "今天换上", "换回后按钮变成今天换上");
  check((await evaluate(`document.getElementById("meFestNote").textContent`)).indexOf("节日过后自动恢复") >= 0, "换回后说明整个假期保持经典");
  await evaluate(`document.getElementById("meFestTry").click(); true`);
  await sleep(140);
  check((await evaluate(`document.querySelector("#sideOrnament svg").getAttribute("class")`)).indexOf("fest-moon") >= 0, "再点今天换上恢复月满");

  /* ---------- 趣味日默认不换 ---------- */
  await setNow(2026, 10, 31, 10, 0);
  s = await snap();
  check(s.ornCls.indexOf("fest-") < 0, "万圣节默认不换（趣味日）");
  check((await evaluate(`document.getElementById("meFestNote").textContent`)).indexOf("趣味日") >= 0, "设置说明趣味日默认不换");
  await evaluate(`document.getElementById("meFestFun").click(); true`);
  await sleep(140);
  s = await snap();
  check(s.ornCls.indexOf("fest-halloween") >= 0, "勾选趣味日后换上南瓜形态");
  check((await evaluate(`document.getElementById("meFestTitle").textContent`)) === "万圣 · 南瓜沙漏", "设置：节日卡显示南瓜沙漏");

  /* ---------- 手动形态只提示 ---------- */
  await setNow(2026, 9, 25, 10, 0);
  await evaluate(`localStorage.setItem("ds.ornament.v1", JSON.stringify({on:true,pick:"jelly",fest:"auto",fun:true})); location.reload(); true`);
  await waitFor("document.readyState==='complete' && window.__ssReady===true", "手选形态后重载");
  await evaluate(`window.__setNow(2026,9,25,10,0); window.dispatchEvent(new Event("resize")); window.__ss.render(); window.__switch('profile'); true`);
  await sleep(220);
  check((await evaluate(`document.querySelector("#sideOrnament svg").getAttribute("class")`)).indexOf("fest-") < 0, "手选水母时不强制换成节日形态");
  check((await evaluate(`document.getElementById("meFestNote").textContent`)).indexOf("手动选了") >= 0, "设置提示手动形态只作提示");

  check(errors.length === 0, "页面无未捕获异常（" + errors.join(" | ").slice(0, 200) + "）");
}catch(e){
  failed++;
  console.log("  FAIL " + e.message);
  if(errors.length) console.log("  页面异常：" + errors.join(" | "));
}finally{
  try{ ws && ws.close(); }catch(e){}
  try{ fs.unlinkSync(HARNESS); }catch(e){}
  chrome.kill();
  server.kill();
}
console.log(failed ? "\n每日沙签 E2E 失败 " + failed + " 项" : "\n每日沙签 E2E 全部通过");
process.exit(failed ? 1 : 0);
