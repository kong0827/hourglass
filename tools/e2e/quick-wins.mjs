/* 快速收益三件套（2026-12-09）：
   1) 我的工作 · 一键稍后（⋯ → 稍后档位 → 已稍后面板 → 提前恢复 / toast 撤销）
   2) 快速记录（⌘K 一句话 → 个人提醒 → 再记一条 / 去我的提醒；顶栏入口与搜索模式）
   3) 提醒入口（通知 ⋯ 菜单、需求评论「提醒我」）

   用法：
     E2E_BASE=http://127.0.0.1:8094/hourglass E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
       node tools/e2e/quick-wins.mjs
   数据相关段落缺失时记 SKIP；确实只想冒烟时用 E2E_ALLOW_SKIP=1 放行。 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8094/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const ALLOW_SKIP = process.env.E2E_ALLOW_SKIP === "1";
const SHOTS = process.env.E2E_SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "hourglass-quick-wins-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  for (const bin of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium", "google-chrome", "chromium"].filter(Boolean)) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome / Chromium，请用 CHROME_BIN 指定路径");
}

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener("message", ev => this.on(ev.data));
  }
  on(raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id); this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      return;
    }
    if (m.method === "Runtime.exceptionThrown") this.errors.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") this.errors.push(m.params.args.map(a => a.value || a.description || "").join(" "));
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

let passed = 0, failed = 0, skipped = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log("  PASS " + msg); } else { failed++; console.log("  FAIL " + msg); } };
const skip = msg => { skipped++; console.log("  SKIP " + msg); };
const note = msg => console.log("  INFO " + msg);

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  console.log("快速收益三件套 E2E\n  地址：" + BASE + "\n  截图：" + SHOTS);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hg-quick-wins-"));
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  const createdReminderIds = [];
  try {
    const portFile = path.join(profile, "DevToolsActivePort");
    let port = null;
    for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]); } catch (e) { await sleep(100); } }
    let version;
    for (let i = 0; i < 80 && !version; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) version = await r.json(); } catch (e) { await sleep(200); } }
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
    const cdp = new Cdp(ws);
    const target = await cdp.send("Target.createTarget", { url: "about:blank" });
    const sid = (await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
    for (const d of ["Page", "Runtime", "Log"]) await cdp.send(d + ".enable", {}, sid);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sid).catch(() => {});
    const call = (m, p) => cdp.send(m, p, sid);
    const ev = async expr => {
      const r = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
      return r.result ? r.result.value : undefined;
    };
    const waitFor = async (expr, label, timeout = 25000) => {
      const end = Date.now() + timeout; let last;
      while (Date.now() < end) { try { last = await ev(expr); if (last) return last; } catch (e) { last = e.message; } await sleep(150); }
      throw new Error("timeout " + label + " " + JSON.stringify(last));
    };
    const shot = async name => { await sleep(300); const r = await call("Page.captureScreenshot", { format: "png", fromSurface: true }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, "base64")); console.log("  SHOT " + name); };
    const visible = sel => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); return !!el && !el.hidden && el.getClientRects().length > 0; })()`;
    const text = sel => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.innerText.replace(/\\s+/g, " ").trim() : ""; })()`;
    const typeInto = async (sel, val) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(val)});
      el.dispatchEvent(new Event("input", { bubbles: true })); return el.value; })()`);
    const key = async (k, mods = 0, code = "", vk = 0) => {
      await call("Input.dispatchKeyEvent", { type: "rawKeyDown", modifiers: mods, key: k, code: code || k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await call("Input.dispatchKeyEvent", { type: "keyUp", modifiers: mods, key: k, code: code || k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    };

    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await ev(`(() => { const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
      document.getElementById("btnLogin").click(); return true; })()`);
    await waitFor("!location.pathname.endsWith('login.html')", "登录完成", 30000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 30000);
    await ev(`(async () => { const { API } = await import("./js/core/api.js");
      await API.post("/api/workspaces/" + ${JSON.stringify(WS)} + "/select", {}); return true; })()`);
    await call("Page.reload");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "固定空间 " + WS, 30000);

    /* 记录发出去的稍后请求体，失败时能看清到底存了哪一条 */
    await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const orig = API.post; window.__snoozeBodies = [];
      API.post = function(p, b) { if (String(p).indexOf("/api/work-snooze") === 0) window.__snoozeBodies.push(b); return orig.call(API, p, b); };
      return true; })()`);

    /* ================= 1. 我的工作 · 一键稍后 ================= */
    console.log("\n[1] 我的工作 · 一键稍后");
    await ev(`(async () => { const { showView } = await import("./js/core/router.js"); await showView("mine"); return true; })()`);
    await waitFor(`document.body.dataset.view === "mine" && !!document.querySelector("#view-mine [data-more-row]")`, "待我处理列表", 30000);
    /* 清掉本机上一轮可能残留的稍后记录，保证断言从干净状态出发 */
    await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const r = await API.get("/api/work-snooze");
      for (const x of (r.items || [])) await API.del("/api/work-snooze/" + encodeURIComponent(x.id));
      return true; })()`);
    await sleep(400);
    const row = await ev(`(() => { const btn = document.querySelector("#view-mine [data-more-row]");
      const r = btn.closest(".mw-row");
      return { id: r.getAttribute("data-id"), kind: r.getAttribute("data-open"), title: r.getAttribute("data-title"), key: btn.getAttribute("data-more-row") }; })()`);
    note("选中行：" + row.kind + " / " + row.title);
    await ev(`document.querySelector(${JSON.stringify('#view-mine [data-more-row="' + row.key + '"]')}).click(); true`);
    await waitFor(visible(".mw-row-menu"), "行更多菜单");
    const menu = await ev(`(() => { const m = document.querySelector(".mw-row-menu");
      return { labels: Array.from(m.querySelectorAll(".menu-item")).map(b => b.innerText.replace(/\\s+/g, " ").trim()),
        presets: m.querySelectorAll('[data-mwact="snooze"]').length, remind: !!m.querySelector('[data-mwact="remind"]') }; })()`);
    ok(menu.presets >= 3, "菜单包含 3+ 个稍后档位（实际 " + menu.presets + "）");
    ok(menu.labels.some(t => /1 小时后/.test(t)) && menu.labels.some(t => /明天早上/.test(t)) && menu.labels.some(t => /下周一/.test(t)), "档位名称与原型一致");
    ok(menu.labels.some(t => /打开详情/.test(t)) && menu.labels.some(t => /复制链接/.test(t)), "原有「打开详情 / 复制链接」未被挤掉");
    await shot("qw-snooze-menu-1440.png");

    await ev(`document.querySelector(".mw-row-menu [data-mwact='snooze']").click(); true`);
    await waitFor(`!document.querySelector("#view-mine .mw-row[data-id='${row.id}']")`, "行从待处理消失", 10000);
    try {
      await waitFor(`!!document.querySelector("#view-mine .mw-snooze-panel")`, "已稍后面板", 10000);
    } catch (e) {
      note("稍后失败调试：" + JSON.stringify(await ev(`({ toasts: Array.from(document.querySelectorAll("#toastWrap .toast")).map(t => t.innerText.replace(/\\s+/g, " ")),
        panel: !!document.querySelector("#view-mine .mw-snooze-panel"), bodies: window.__snoozeBodies || [] })`)) + " row=" + JSON.stringify(row));
      throw e;
    }
    const panel = await ev(`(() => { const p = document.querySelector("#view-mine .mw-snooze-panel");
      return { text: p.innerText.replace(/\\s+/g, " ").trim(), restore: !!p.querySelector("[data-sn-restore]"),
        remind: !!p.querySelector("[data-sn-remind]") }; })()`);
    ok(panel.text.indexOf(row.title) >= 0, "已稍后面板出现该条目：" + row.title);
    ok(panel.restore && panel.remind, "面板提供「提前恢复」与「改为提醒」");
    ok(/默认不额外发通知/.test(panel.text), "面板说明到点回来且默认不通知");
    ok(await ev(`/到点会回到「今天」/.test(document.getElementById("toastWrap").innerText)`), "稍后提示说明到点会回到今天");
    const snoozeRows = await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const r = await API.get("/api/work-snooze", { _: Date.now() });
      return (r.items || []).map(x => ({ id: x.id, objectId: x.objectId, until: x.snoozeUntil })); })()`);
    if (!snoozeRows.some(x => x.objectId === row.id)) {
      note("稍后调试：row=" + JSON.stringify(row) + " bodies=" + JSON.stringify(await ev(`window.__snoozeBodies || []`))
        + " panel=" + JSON.stringify(await ev(text("#view-mine .mw-snooze-panel")))
        + " toasts=" + JSON.stringify(await ev(`Array.from(document.querySelectorAll("#toastWrap .toast")).map(t => t.innerText.replace(/\\s+/g, " "))`)));
    }
    ok(snoozeRows.some(x => x.objectId === row.id), "服务端已记录稍后（工作区隔离）");
    await shot("qw-snooze-panel-1440.png");

    await ev(`document.querySelector("#view-mine [data-sn-restore]").click(); true`);
    await waitFor(`!document.querySelector("#view-mine .mw-snooze-panel")`, "提前恢复后面板收起", 10000);
    await waitFor(`!!document.querySelector("#view-mine .mw-row[data-id='${row.id}']")`, "行回到待处理", 12000);
    ok(true, "「提前恢复」后条目回到待我处理队列");
    const afterRestore = await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const r = await API.get("/api/work-snooze", { _: Date.now() }); return (r.items || []).length; })()`);
    ok(afterRestore === 0, "恢复后服务端稍后记录已清空");

    /* toast 撤销：再稍后一次，点 toast 上的「撤销」 */
    /* 上一轮「提前恢复」前的撤销 toast 有 8 秒窗口，先清干净，避免误点旧 toast 的撤销 */
    await ev(`document.querySelectorAll("#toastWrap .toast .tclose").forEach(b => b.click()); true`);
    await sleep(300);
    await ev(`document.querySelector(${JSON.stringify('#view-mine [data-more-row="' + row.key + '"]')}).click(); true`);
    await waitFor(visible(".mw-row-menu"), "行更多菜单（第二次）");
    await ev(`document.querySelector(".mw-row-menu [data-mwact='snooze']").click(); true`);
    await waitFor(`!!document.querySelector("#toastWrap .toast .tact") && /撤销/.test(document.querySelector("#toastWrap .toast .tact").innerText)`, "撤销 toast", 10000);
    ok(true, "稍后成功提示带「撤销」");
    await ev(`(() => { const btns = document.querySelectorAll("#toastWrap .toast .tact");
      btns[btns.length - 1].click(); return true; })()`);
    await waitFor(`!document.querySelector("#view-mine .mw-snooze-panel")`, "撤销后面板收起", 12000);
    const afterUndo = await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const r = await API.get("/api/work-snooze", { _: Date.now() });
      return { n: (r.items || []).length, items: (r.items || []).map(x => ({ id: x.id, objectId: x.objectId })) }; })()`);
    if (afterUndo.n) {
      note("撤销后残留调试：items=" + JSON.stringify(afterUndo.items)
        + " toasts=" + JSON.stringify(await ev(`Array.from(document.querySelectorAll("#toastWrap .toast")).map(t => t.innerText.replace(/\\s+/g, " "))`))
        + " bodies=" + JSON.stringify(await ev(`window.__snoozeBodies || []`)));
    }
    ok(afterUndo.n === 0, "toast「撤销」同时清掉服务端记录");

    /* ================= 2. 快速记录 ⌘K ================= */
    console.log("\n[2] 全局快速记录");
    {
      await key("k", 4, "KeyK", 75);
      let opened = false;
      try {
        await waitFor(`document.getElementById("dlgSearch").classList.contains("open") && !document.getElementById("paletteCapture").hidden`, "⌘K 打开记录面板", 4000);
        opened = true;
      } catch (e) { /* 某些 headless 环境 Meta 修饰键不生效，退回合成事件 */ }
      if (!opened) {
        await ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true, cancelable: true })); true`);
        await waitFor(`document.getElementById("dlgSearch").classList.contains("open") && !document.getElementById("paletteCapture").hidden`, "合成 ⌘K 打开记录面板", 5000);
        note("CDP Meta 修饰键未触发，使用合成键盘事件验证快捷键绑定");
      }
      ok(true, "⌘K 默认落在「记一条」模式");
      ok((await ev(`document.getElementById("paletteInput").placeholder`)) === "记一条，或搜需求、工作项、文档…", "记录模式占位文案正确");
      ok(await ev(visible("#paletteFootCapture")), "记录模式显示保存/再记一条脚注");
      ok(!(await ev(visible("#paletteFootSearch"))), "搜索脚注在记录模式隐藏");
      ok(await ev(`!!document.getElementById("btnQuickCapture")`), "顶栏「⌘K 记一条」入口存在");
      await shot("qw-capture-empty-1440.png");

      await ev(`Array.from(document.querySelectorAll("#capExamples [data-ex]")).find(b => /下周一/.test(b.getAttribute("data-ex"))).click(); true`);
      const parsed = await ev(`(() => ({ bar: document.getElementById("parseBar").innerText.replace(/\\s+/g, " ").trim(),
        preview: document.getElementById("capPreview").innerText.replace(/\\s+/g, " ").trim() }))()`);
      ok(/09:00/.test(parsed.bar) && /(下周一|月 \d+ 日)/.test(parsed.bar), "识别出下周一 09:00：" + parsed.bar);
      ok(/提醒 张三/.test(parsed.bar), "识别出提醒对象张三");
      ok(/看支付回调文档/.test(parsed.preview), "预览标题去掉时间与提醒人：" + parsed.preview);
      await shot("qw-capture-parsed-1440.png");

      await ev(`document.getElementById("paletteInput").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); true`);
      await waitFor(`!document.getElementById("capSuccess").hidden && /看支付回调文档/.test(document.getElementById("capSuccess").innerText)`, "成功卡片", 12000);
      ok(true, "Enter 保存并显示成功卡片");
      const doneChrome = await ev(`(() => ({
        modeHidden: document.getElementById("paletteModes").hidden,
        capDone: document.getElementById("dlgSearch").classList.contains("cap-done"),
        inputHidden: getComputedStyle(document.querySelector("#dlgSearch .palette-input")).display === "none",
        width: Math.round(document.querySelector("#dlgSearch .palette-sheet").getBoundingClientRect().width) }))()`);
      ok(doneChrome.modeHidden && doneChrome.inputHidden && doneChrome.capDone, "成功态收起输入行与模式行，只留结果卡");
      ok(doneChrome.width <= 580, "成功卡收窄到 560 宽（实际 " + doneChrome.width + "）");
      const first = await ev(`(async () => { const { API } = await import("./js/core/api.js");
        const r = await API.get("/api/reminders", { scope: "created", status: "scheduled", limit: 100 });
        return (r.items || []).filter(x => (x.objectTitle || x.title) === "看支付回调文档").map(x => x.id); })()`);
      ok(first.length > 0, "个人提醒已落库（服务端可查）");
      createdReminderIds.push(...first);
      await shot("qw-capture-success-1440.png");

      await ev(`document.querySelector("#capSuccess [data-cap-again]").click(); true`);
      await waitFor(`document.getElementById("capSuccess").hidden && document.getElementById("paletteInput").value === "" && getComputedStyle(document.querySelector("#dlgSearch .palette-input")).display !== "none"`, "再记一条复位", 8000);
      ok(true, "「再记一条」清空输入并回到记录态");

      await typeInto("#paletteInput", "记一条 把发布检查清单补完");
      const defBar = await ev(`document.getElementById("parseBar").innerText.replace(/\\s+/g, " ").trim()`);
      ok(/18:00（默认）/.test(defBar), "未写时间时默认今天 18:00：" + defBar);
      await ev(`document.getElementById("paletteInput").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); true`);
      await waitFor(`!document.getElementById("capSuccess").hidden && /把发布检查清单补完/.test(document.getElementById("capSuccess").innerText)`, "第二条成功卡片", 12000);
      const second = await ev(`(async () => { const { API } = await import("./js/core/api.js");
        const r = await API.get("/api/reminders", { scope: "created", status: "scheduled", limit: 100 });
        return (r.items || []).filter(x => (x.objectTitle || x.title) === "把发布检查清单补完").map(x => x.id); })()`);
      ok(second.length > 0, "第二条个人提醒已落库");
      createdReminderIds.push(...second);

      await ev(`document.querySelector("#capSuccess [data-cap-go]").click(); true`);
      await waitFor(`document.body.dataset.view === "reminders" && !!document.querySelector("#view-reminders .rm-row")`, "跳到我的提醒", 20000);
      const rmText = await ev(text("#view-reminders"));
      ok(/把发布检查清单补完/.test(rmText), "「去我的提醒」能看到刚记的提醒");
      await shot("qw-capture-reminders-1440.png");

      /* 顶栏入口与搜索模式仍可用 */
      await ev(`document.getElementById("btnQuickCapture").click(); true`);
      await waitFor(`document.getElementById("dlgSearch").classList.contains("open") && !document.getElementById("paletteCapture").hidden`, "顶栏入口打开记录", 8000);
      ok(true, "顶栏「⌘K 记一条」同样打开记录模式");
      await ev(`document.querySelector('#paletteModes [data-pmode="search"]').click(); true`);
      await waitFor(`document.getElementById("paletteInput").placeholder === "搜索项目、工作项、文档、需求、用例" && document.getElementById("paletteCapture").hidden`, "切到搜索模式", 6000);
      await typeInto("#paletteInput", "发布");
      await waitFor(`document.querySelectorAll("#paletteResults .palette-item").length > 0`, "搜索有结果", 15000);
      ok(true, "同一面板切到「搜索」后仍能全局搜索");
      await shot("qw-search-mode-1440.png");
      await ev(`document.getElementById("paletteInput").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); true`);
      await waitFor(`!document.getElementById("dlgSearch").classList.contains("open")`, "搜索面板关闭", 6000);
    }

    /* ================= 3. 提醒入口 · 通知 ================= */
    console.log("\n[3] 通知 ⋯ 菜单提醒");
    await ev(`document.getElementById("btnAlert").click(); true`);
    await waitFor(`(() => { const p = document.getElementById("alertPanel"); return p && !p.hidden && p.querySelectorAll("[data-apn-row]").length > 0; })()`, "通知中心列表", 20000);
    const apnCount = await ev(`document.querySelectorAll("#alertPanel .apn-more").length`);
    if (!apnCount) {
      skip("当前通知没有可操作对象（无 ⋯ 入口）");
      await ev(`document.getElementById("btnAlert").click(); true`);
    } else {
      await ev(`document.querySelector("#alertPanel .apn-more").click(); true`);
      await waitFor(`document.querySelectorAll("body > .menu:not(.alert-panel) [data-nact]").length > 0`, "通知菜单", 8000);
      const nact = await ev(`(() => Array.from(document.querySelectorAll("body > .menu:not(.alert-panel) .menu-item")).map(b => ({ act: b.getAttribute("data-nact"), txt: b.innerText.trim() })).filter(x => x.act))()`);
      ok(nact.length > 0, "通知 ⋯ 菜单有动作：" + nact.map(x => x.txt).join(" / "));
      /* 通知面板是菜单的父浮层：打开菜单不能把面板一起收掉，否则菜单会飘在视口中间 */
      const stay = await ev(`(() => { const p = document.getElementById("alertPanel"); const m = document.querySelector("body > .menu:not(.alert-panel)");
        if(!p || p.hidden || !m) return null;
        const pr = p.getBoundingClientRect(), mr = m.getBoundingClientRect();
        return { open: !p.hidden, overlap: mr.right > pr.left && mr.left < pr.right && mr.bottom > pr.top && mr.top < pr.bottom }; })()`);
      ok(!!stay && stay.open, "打开 ⋯ 菜单时通知面板保持展开");
      ok(!!stay && stay.overlap, "菜单贴在通知面板的行旁边（未飘到视口中间）");
      ok(nact.some(x => x.act === "read") || nact.some(x => x.act === "remind"), "菜单包含「标记已读」或「提醒我」");
      await shot("qw-notice-menu-1440.png");
      if (nact.some(x => x.act === "read")) {
        await ev(`document.querySelector("body > .menu:not(.alert-panel) [data-nact='read']").click(); true`);
        await waitFor(`!document.querySelector("body > .menu:not(.alert-panel)")`, "标记已读后菜单收起", 6000);
        ok(await ev(`(() => { const p = document.getElementById("alertPanel"); return !!p && !p.hidden; })()`), "标记已读后面板留在原位可继续看下一条");
      }
      /* 首行不一定有可提醒对象（治理/成员类通知没有目标）：逐行找一条带「提醒我」的，
         找到就验证浮层定位，找不到才记 SKIP */
      const closeAllPops = async () => {
        await ev(`import("./js/core/ui.js").then(m => { m.UI.closeAllPops(); return true; })`);
        await sleep(250);
      };
      const ensurePanel = async () => {
        const open = await ev(`(() => { const p = document.getElementById("alertPanel"); return !!p && !p.hidden; })()`);
        if (open) return;
        await ev(`document.getElementById("btnAlert").click(); true`);
        await waitFor(`(() => { const p = document.getElementById("alertPanel"); return !!p && !p.hidden && p.querySelectorAll("[data-apn-row]").length > 0; })()`, "通知面板（重新打开）", 10000);
      };
      const menuTotal = await ev(`document.querySelectorAll("#alertPanel .apn-more").length`);
      let remindFound = false;
      for (let i = 0; i < menuTotal && !remindFound; i++) {
        await closeAllPops();
        await ensurePanel();
        const clicked = await ev(`(() => { const btns = document.querySelectorAll("#alertPanel .apn-more"); if(!btns[${i}]) return false; btns[${i}].click(); return true; })()`);
        if (!clicked) continue;
        let acts = [];
        try {
          await waitFor(`document.querySelectorAll("body > .menu:not(.alert-panel) [data-nact]").length > 0`, "通知菜单#" + i, 6000);
          acts = await ev(`(() => Array.from(document.querySelectorAll("body > .menu:not(.alert-panel) .menu-item")).map(b => b.getAttribute("data-nact")))()`) || [];
        } catch (e) { continue; }
        if (acts.indexOf("remind") < 0) continue;
        remindFound = true;
        note("第 " + (i + 1) + " 条通知带「提醒我」：" + acts.join(" / "));
        await ev(`document.querySelector("body > .menu:not(.alert-panel) [data-nact='remind']").click(); true`);
        await waitFor(`!!document.querySelector(".reminder-layer.open")`, "提醒浮层", 8000);
        const head = await ev(text(".reminder-layer.open .sheet-head"));
        ok(/提醒/.test(head), "通知「提醒我」打开对象提醒浮层：" + head);
        await ev(`document.querySelector(".reminder-layer.open [data-rm-x]").click(); true`);
        await waitFor(`!document.querySelector(".reminder-layer.open")`, "提醒浮层关闭", 6000);
      }
      if (!remindFound) skip("通知列表里没有带可提醒对象的行（未出现「提醒我」）");
      await closeAllPops();
      await ensurePanel();
      await ev(`document.getElementById("btnAlert").click(); true`);
    }

    /* ================= 4. 提醒入口 · 需求评论 ================= */
    console.log("\n[4] 需求评论「提醒我」");
    const demand = await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const rows = await API.getAllPages("/api/demands");
      for (let i = 0; i < (rows || []).length; i += 8) {
        const batch = rows.slice(i, i + 8);
        const got = await Promise.all(batch.map(d => API.getAllPages("/api/demands/" + encodeURIComponent(d.id) + "/comments")
          .then(c => c && c.length ? { id: d.id, title: d.title, comments: c.length } : null).catch(() => null)));
        const hit = got.find(Boolean);
        if (hit) return hit;
      }
      return null; })()`);
    if (!demand) {
      skip("演示库前 15 个需求都没有评论，跳过评论提醒入口");
    } else {
      note("需求 " + demand.title + "（" + demand.comments + " 条评论）");
      await ev(`import("./js/views/demands.js").then(m => m.openDemandDetailById(${JSON.stringify(demand.id)}))`);
      await waitFor(`!!document.querySelector('[data-dem-tab="comments"]')`, "需求详情", 20000);
      await ev(`document.querySelector('[data-dem-tab="comments"]').click(); true`);
      await waitFor(`!!document.querySelector("#demCommentList [data-dem-comment-remind]")`, "评论提醒入口", 15000);
      ok(true, "评论行出现「提醒我」入口");
      await shot("qw-demand-comment-remind-1440.png");
      await ev(`document.querySelector("#demCommentList [data-dem-comment-remind]").click(); true`);
      await waitFor(`!!document.querySelector(".reminder-layer.open")`, "评论提醒浮层", 8000);
      const head = await ev(text(".reminder-layer.open .sheet-head"));
      ok(/提醒/.test(head) && /需求/.test(head), "评论「提醒我」定位到父需求：" + head);
      await ev(`document.querySelector(".reminder-layer.open [data-rm-x]").click(); true`);
      await waitFor(`!document.querySelector(".reminder-layer.open")`, "评论提醒浮层关闭", 6000);
      await ev(`document.querySelector("[data-dem-close], .drawer-layer.on [data-close], .drawer-layer.on .icon-btn[aria-label='关闭']") &&
        document.querySelector("[data-dem-close], .drawer-layer.on [data-close], .drawer-layer.on .icon-btn[aria-label='关闭']").click(); true`).catch(() => {});
    }

    /* 移动端：⌘K 记录面板仍可用（底部保存按钮） */
    console.log("\n[5] 移动端快速记录");
    await ev(`document.querySelectorAll(".drawer-layer.on [data-dem-close], .drawer-layer.on .icon-btn").forEach(b => { if (b.closest(".drawer-layer.on")) b.click(); }); true`);
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(500);
    await ev(`document.getElementById("btnMobSearch") ? document.getElementById("btnMobSearch").click() : document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true })); true`);
    await waitFor(`document.getElementById("dlgSearch").classList.contains("open")`, "移动端搜索面板", 8000);
    await ev(`document.querySelector('#paletteModes [data-pmode="capture"]').click(); true`);
    await waitFor(`!document.getElementById("paletteCapture").hidden && !document.getElementById("paletteFootCapture").hidden`, "移动端记录态", 6000);
    await typeInto("#paletteInput", "明天下午三点提醒我问张三要测试报告");
    const mobParse = await ev(`document.getElementById("parseBar").innerText.replace(/\\s+/g, " ").trim()`);
    ok(/明天 15:00/.test(mobParse) && /提醒 我/.test(mobParse), "移动端识别时间/对象：" + mobParse);
    ok(await ev(`(() => { const b = document.getElementById("capSave"); return !!b && getComputedStyle(b).display !== "none" && b.getBoundingClientRect().width > 0; })()`), "移动端底部保存按钮可见");
    await shot("qw-capture-mobile-390.png");
    await ev(`document.querySelector('#dlgSearch [aria-label="关闭"], #dlgSearch [data-close]') && document.querySelector('#dlgSearch [aria-label="关闭"], #dlgSearch [data-close]').click(); true`).catch(() => {});
    await ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);

    /* 清理：提醒与稍后都只删本轮测试建的／残留的 */
    await ev(`(async () => { const { API } = await import("./js/core/api.js");
      const r = await API.get("/api/work-snooze", { _: Date.now() });
      for (const x of (r.items || [])) await API.del("/api/work-snooze/" + encodeURIComponent(x.id));
      return true; })()`).catch(() => {});
    for (const id of createdReminderIds) {
      try { await ev(`(async () => { const { API } = await import("./js/core/api.js"); await API.del("/api/reminders/" + ${JSON.stringify(id)}); return true; })()`); } catch (e) { /* 清理失败不影响结论 */ }
    }

    if (cdp.errors.length) note("console 错误：" + JSON.stringify(cdp.errors.filter(x => !/favicon/i.test(x)).slice(0, 6)));
    console.log("\n结果：PASS " + passed + " / FAIL " + failed + " / SKIP " + skipped
      + (skipped && !ALLOW_SKIP ? "（SKIP 视为未通过；E2E_ALLOW_SKIP=1 可放行）" : ""));
    if (failed || (skipped && !ALLOW_SKIP)) process.exitCode = 1;
  } finally {
    try { child.kill(); } catch (e) { }
  }
}
main().catch(e => { console.error("FAIL " + e.message); process.exitCode = 1; });
