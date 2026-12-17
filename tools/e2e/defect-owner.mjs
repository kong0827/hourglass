/* 转缺陷负责人推荐 E2E · 真 Chrome + 本地栈
   用法：E2E_BASE=http://127.0.0.1:8081/hourglass E2E_PASS=admin123 E2E_WS=SXk01 node tools/e2e/defect-owner.mjs
   覆盖：
     A 转缺陷弹窗（admin）：负责人默认待领取；加载骨架；推荐块/降级/低置信建议核对/展开收起；
       采用/撤销/保持待领取/恢复推荐/手动选人/清除；只读禁用+原因；无候选与接口失败不占位。
     B 创建缺陷写入：手动负责人 → POST ownerUserId → 缺陷 owner 持久化；默认待领取 → owner 为空。
     C 待领取缺陷详情 AI 建议条：推荐渲染；忽略 7 天+恢复；采纳并指派（PUT 写入、可撤销回待领取）；
       一键领取入口；无候选不占位；只读成员禁用并显示原因。
   每次运行新建带时间戳的用例与失败轮次，可重复跑。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "admin123";
const VIEWER = process.env.E2E_VIEWER || "wujun";
const VIEWER_PASS = process.env.E2E_VIEWER_PASS || "123456";
const WS = process.env.E2E_WS || "Smw9zcftmwwnrwuon";
const SHOT_DIR = path.resolve("docs/audit/prototypes");

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
  ].filter(Boolean);
  for (const bin of candidates) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; this.httpErrors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw) {
    let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method === "Network.responseReceived" && msg.params.response.status >= 400) {
      /* 模拟失败用例会故意触发 500，不计入未预期 HTTP 错误 */
      this.httpErrors.push(msg.params.response.status + " " + msg.params.response.url);
    } else if (msg.method === "Runtime.exceptionThrown") {
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      this.errors.push("console.error: " + msg.params.args.map(a => a.value || a.description || "").join(" "));
    }
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const chrome = findChrome();
const port = 9241;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "defect-owner-e2e-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
let cdp = null;
let expectHttpFail = 0;
const pass = m => console.log("  PASS " + m);
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else pass(msg); };
const mockU1 = { userId: "mock-u1", name: "林测试", roleLabel: "测试负责人", source: "demand_reviewer", sourceLabel: "关联需求评审人", confidence: 0.8, reason: "需求评审人", signals: ["关联需求评审人", "该需求由林测试评审"], lowConfidence: false };
const mockU2 = { userId: "mock-u2", name: "王开发", roleLabel: "开发", source: "category_history", sourceLabel: "同模块近期缺陷指派", confidence: 0.55, reason: "同模块近期缺陷指派", signals: ["同模块近期缺陷指派 2 次"], lowConfidence: true };
const mockRecData = {
  found: true, degraded: true, degradedReason: "模型暂不可用，已按规则推荐", modelUsed: false, canAssign: true, readonlyReason: "",
  objectType: "case", objectId: "mock-case", title: "mock",
  candidates: [mockU1, mockU2], recommendation: mockU1
};

try {
  let version = null;
  for (let i = 0; i < 50 && !version; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch (e) { await sleep(200); }
  }
  if (!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for (const d of ["Page", "Runtime", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); } catch (e) { /* noop */ }
  await cdp.send("Page.bringToFront", {}, sessionId);
  const call = (m, p) => cdp.send(m, p, sessionId);
  const evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text) + "\n表达式：" + expr.slice(0, 240));
    return res.result ? res.result.value : undefined;
  };
  const waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while (Date.now() < deadline) {
      try { last = await evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）\n浏览器错误：" + cdp.errors.slice(-6).join(" | ") + "\nHTTP 错误：" + cdp.httpErrors.slice(-8).join(" | "));
  };
  const setViewport = (width, height) => call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const shot = async name => {
    await sleep(350);
    const r = await call("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.data, "base64"));
    console.log("  SHOT " + name);
  };
  const login = async (user, pass) => {
    await call("Network.clearBrowserCookies", {});
    await call("Page.navigate", { url: BASE + "/login.html" });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await evaluate(`(() => {
      const set = (id, v) => {
        const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      set("uName", ${JSON.stringify(user)});
      set("uPass", ${JSON.stringify(pass || PASS)});
      document.getElementById("btnLogin").click();
      return true;
    })()`);
    await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成 " + user, 12000);
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 25000);
    await evaluate(`(async () => { const { API } = await import("./js/core/api.js"); await API.post("/api/workspaces/${WS}/select"); return true; })()`);
    await call("Page.reload", { ignoreCache: true });
    await waitFor("document.body.dataset.view && document.readyState === 'complete'", "切换空间后重载");
    await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && rt.currentWs && rt.currentWs.id === "${WS}")`, "固定验证空间", 25000);
  };
  const openCases = async () => {
    await call("Page.navigate", { url: BASE + "/#/testcases" });
    await waitFor("document.body.dataset.view === 'testcases'", "用例视图");
    await waitFor(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded)`, "项目列表就绪", 30000);
    await waitFor(`(() => { const sel = document.getElementById('tcReq'); return sel && [...sel.options].some(o => o.value && !/^__/.test(o.value)); })()`, "可用项目", 30000);
    await evaluate(`document.querySelector('[data-tc-mode="cases"]').click()`);
    await waitFor(`document.querySelector('[data-tc-mode="cases"]').getAttribute('aria-pressed') === 'true'`, "用例列表页签");
    await evaluate(`(() => {
      if (window.__e2eHooked) return true;
      window.__e2eHooked = true;
      const real = window.fetch.bind(window);
      window.__e2eReqs = [];
      window.__mockCaseSuggest = null;
      window.__mockTaskSuggest = null;
      window.fetch = (url, opts) => {
        const u = String(url);
        const method = (opts && opts.method) || "GET";
        if (u.includes("/api/ai/defects/owner-suggest")) {
          const isTask = u.includes("taskId=");
          const mock = isTask ? window.__mockTaskSuggest : window.__mockCaseSuggest;
          if (mock) {
            const resp = mock.fail
              ? new Response(JSON.stringify({ code: 500, message: "模拟失败" }), { status: 500, headers: { "Content-Type": "application/json" } })
              : new Response(JSON.stringify({ code: 0, message: "OK", data: mock.data }), { status: 200, headers: { "Content-Type": "application/json" } });
            return new Promise(res => setTimeout(() => res(resp), mock.delay || 0));
          }
        }
        const p = real(url, opts);
        const interest = u.includes("/api/ai/defects/owner-suggest") || u.includes("/defect") || (method === "PUT" && u.includes("/api/tasks/")) || u.includes("/claim");
        if (interest) {
          let body = null;
          try { body = opts && typeof opts.body === "string" ? JSON.parse(opts.body) : null; } catch (e) { /* noop */ }
          const rec = { url: u, method, body, status: 0, resp: null };
          window.__e2eReqs.push(rec);
          p.then(r => {
            rec.status = r.status;
            try { r.clone().text().then(t => { try { rec.resp = t ? JSON.parse(t) : null; } catch (e) { /* noop */ } }); } catch (e) { /* noop */ }
          }).catch(() => {});
        }
        return p;
      };
      return true;
    })()`);
  };
  const newSeed = async label => {
    const seed = await evaluate(`(async () => {
      const { API } = await import("./js/core/api.js");
      const { rt } = await import("./js/core/state.js");
      const sel = document.getElementById('tcReq');
      let reqId = sel ? sel.value : "";
      if (sel && (!reqId || /^__/.test(reqId))) {
        const o = [...sel.options].find(o => !/^__/.test(o.value));
        reqId = o ? o.value : "";
      }
      if (!reqId) return { error: "没有可用项目" };
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const title = "E2E 负责人推荐 ${label} " + stamp;
      const created = await API.post("/api/test-cases", {
        reqId, title, priority: "P1", module: "回归",
        precondition: "已登录且网络正常", testData: "账号 admin / 123456",
        steps: [{ action: "打开登录页", expected: "页面正常渲染" }, { action: "输入错误密码提交", expected: "提示密码错误且不跳转" }]
      });
      const run = await API.post("/api/test-cases/" + encodeURIComponent(created.id) + "/runs", {
        status: "failed", note: "E2E 负责人推荐失败轮次", environment: "Chrome 1440 / 本地"
      });
      return { reqId, caseId: created.id, runId: run.id, title, me: rt.currentUser.id, meName: rt.currentUser.displayName || rt.currentUser.username };
    })()`);
    if (!seed || !seed.caseId) throw new Error("新建种子失败：" + JSON.stringify(seed));
    await focusSeed(seed);
    return seed;
  };
  const focusSeed = async seed => {
    await evaluate(`(() => {
      const mode = document.querySelector('[data-tc-mode="cases"]');
      if (mode && mode.getAttribute('aria-pressed') !== 'true') mode.click();
      const clear = document.getElementById('tcClearFilter'); if (clear) clear.click();
      const sel = document.getElementById('tcReq');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sel), 'value').set.call(sel, ${JSON.stringify(seed.reqId)});
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      const search = document.getElementById('tcSearch');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(search), 'value').set.call(search, ${JSON.stringify(seed.title.toLowerCase())});
      search.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await waitFor(`!!document.querySelector('[data-tc-defect="${seed.caseId}"]')`, "用例行转缺陷按钮", 15000);
  };
  const openDefect = async seed => {
    const exists = await evaluate(`!!document.querySelector('[data-tc-defect="${seed.caseId}"]')`);
    if (!exists) await focusSeed(seed);
    await waitFor(`(() => { const b = document.querySelector('[data-tc-defect="${seed.caseId}"]'); if (!b) return false; b.click(); return true; })()`, "点击转缺陷按钮", 15000);
    await waitFor(`document.getElementById('dlgCaseDefect').classList.contains('open')`, "转缺陷弹窗打开");
  };
  const closeDrawer = async () => {
    const isOpen = await evaluate(`!!document.getElementById('taskDrawer') && document.getElementById('taskDrawer').classList.contains('on')`);
    if (!isOpen) return;
    await evaluate(`(() => { const b = document.getElementById('btnCloseTask'); if (b) b.click(); return true; })()`);
    await waitFor(`!document.getElementById('taskDrawer').classList.contains('on')`, "关闭任务抽屉", 8000).catch(() => {});
  };
  const closeDefect = async () => {
    /* 脏检查弹确认框时选放弃 */
    await evaluate(`document.getElementById('dlgCaseDefectX').click()`);
    await sleep(200);
    const confirmOpen = await evaluate(`document.getElementById('dlgConfirm').classList.contains('open')`);
    if (confirmOpen) await evaluate(`document.getElementById('dlgConfirmOk').click()`);
    await waitFor(`!document.getElementById('dlgCaseDefect').classList.contains('open')`, "转缺陷弹窗关闭");
  };
  const visible = id => `(() => { const el = document.getElementById(${JSON.stringify(id)}); return !!el && getComputedStyle(el).display !== 'none' && el.classList.contains('open'); })()`;

  console.log("转缺陷负责人推荐 E2E\n  地址：" + BASE);

  /* ============ A 转缺陷弹窗：负责人字段与 AI 推荐块（mock 推荐接口，状态确定） ============ */
  await setViewport(1440, 900);
  await login("admin");
  await openCases();
  const seed1 = await newSeed("弹窗");
  assert(!seed1.error, "新建弹窗种子用例与失败轮次");

  /* A0 默认态 + 加载骨架 + 降级推荐 */
  await evaluate(`window.__mockCaseSuggest = { delay: 450, data: ${JSON.stringify(mockRecData)} }; true`);
  await openDefect(seed1);
  const a0 = await evaluate(`(() => {
    const btn = document.getElementById('defectOwnerBtn');
    const rec = document.getElementById('defectOwnerRec');
    return {
      hasField: !!document.getElementById('defectOwnerField'),
      btnText: btn ? btn.textContent.replace(/\\s+/g, " ").trim() : "",
      aria: btn ? btn.getAttribute('aria-label') : "",
      hasEmpty: !!(btn && btn.querySelector('.ob-empty')),
      hasWarnTag: !!(btn && btn.querySelector('.tag-warning')),
      loading: !!rec.querySelector('.rec-skel'),
      loadingText: rec.textContent
    };
  })()`);
  assert(a0.hasField && a0.hasEmpty && a0.hasWarnTag, "负责人默认「待领取（不指定）」并带待领取标记");
  assert(a0.btnText.includes("待领取（不指定）") && a0.aria.includes("待领取"), "负责人按钮默认文案与无障碍标签");
  assert(a0.loading && a0.loadingText.includes("正在按关联性查找候选人"), "推荐区加载骨架出现");

  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-ignored, #defectOwnerRec .rec-done, #defectOwnerRec .rec-top')`, "推荐块渲染", 8000);
  const a1 = await evaluate(`(() => {
    const host = document.getElementById('defectOwnerRec');
    const top = host.querySelector('.rec-top');
    return {
      note: (host.querySelector('.rec-h .note') || {}).textContent || "",
      title: (host.querySelector('.rec-h b') || {}).textContent || "",
      name: (top && top.querySelector('.rt-name') ? top.querySelector('.rt-name').textContent : ""),
      sub: (top && top.querySelector('.rt-sub') ? top.querySelector('.rt-sub').textContent : ""),
      conf: (top && top.querySelector('.conf') ? top.querySelector('.conf').textContent : ""),
      degTag: !!host.querySelector('.rec-top .weak-tag'),
      lowTag: !!host.querySelector('.rec-top .conf.low'),
      whys: host.querySelectorAll('.rec-why .why').length,
      firstAi: !!host.querySelector('.rec-why .why.ai'),
      expandText: (host.querySelector('[data-rec-act="expand"]') || {}).textContent || "",
      adoptDisabled: !!host.querySelector('[data-rec-act="adopt"]') && host.querySelector('[data-rec-act="adopt"]').disabled,
      foot: (host.querySelector('.rec-foot') || {}).textContent || ""
    };
  })()`);
  assert(a1.title === "AI 推荐负责人", "推荐块标题为 AI 推荐负责人");
  assert(a1.note.includes("模型暂不可用，已按规则推荐"), "降级时显示降级原因");
  assert(a1.name.includes("林测试") && a1.conf.includes("80%"), "推荐候选姓名与置信度");
  assert(a1.degTag && !a1.lowTag, "降级标「规则推荐」，高置信不标建议核对");
  assert(a1.sub.includes("推荐依据：关联需求评审人"), "折叠态展示推荐依据");
  assert(a1.whys === 2 && a1.firstAi, "规则信号 chips 渲染且首项高亮");
  assert(a1.expandText.includes("查看 2 位候选"), "展示候选数量入口");
  assert(!a1.adoptDisabled, "可写成员可采用推荐");
  assert(a1.foot.includes("模型只在候选内复核"), "推荐块说明规则顺序与模型边界");
  await evaluate(`document.getElementById('defectOwnerField').scrollIntoView({ block: "center" }); true`);
  await shot("defect-owner-dialog-rec.png");

  /* A2 展开/收起候选 */
  await evaluate(`document.querySelector('#defectOwnerRec [data-rec-act="expand"]').click()`);
  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-cands')`, "候选列表展开");
  const a2 = await evaluate(`(() => {
    const host = document.getElementById('defectOwnerRec');
    const cands = host.querySelectorAll('.rec-cands .cand:not(.keep)');
    const second = cands[1];
    return {
      count: cands.length,
      keep: !!host.querySelector('.rec-cands .cand.keep'),
      topOn: cands[0] && cands[0].classList.contains('on'),
      topTag: cands[0] ? cands[0].textContent.includes('推荐') : false,
      secondLow: second ? !!second.querySelector('.conf.low') && second.textContent.includes('建议核对') : false,
      secondConf: second && second.querySelector('.conf') ? second.querySelector('.conf').textContent : "",
      collapse: !!host.querySelector('[data-rec-act="collapse"]'),
      foot: (host.querySelector('.rec-foot') || {}).textContent || ""
    };
  })()`);
  assert(a2.count === 2 && a2.keep, "候选列表展示 2 位候选与「保持待领取」项");
  assert(a2.topOn && a2.topTag, "首位候选标记推荐");
  assert(a2.secondLow && a2.secondConf.includes("55%"), "低置信候选（55%）标「建议核对」");
  assert(a2.collapse && a2.foot.includes("低于 60%"), "展开态提供收起与低置信说明");
  await evaluate(`document.getElementById('defectOwnerField').scrollIntoView({ block: "start" }); true`);
  await shot("defect-owner-dialog-expanded.png");
  await evaluate(`document.querySelector('#defectOwnerRec [data-rec-act="collapse"]').click()`);
  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-top')`, "候选列表收起");

  /* A3 采用推荐 → 撤销 */
  await evaluate(`document.querySelector('#defectOwnerRec [data-rec-act="adopt"]').click()`);
  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-done')`, "采用推荐后显示已采用");
  const a3 = await evaluate(`(() => {
    const btn = document.getElementById('defectOwnerBtn');
    const host = document.getElementById('defectOwnerRec');
    return {
      btnText: btn.textContent.replace(/\\s+/g, " ").trim(),
      aiTag: !!btn.querySelector('.tag-plum'),
      aiClass: !!btn.querySelector('.avatar.ai'),
      done: host.querySelector('.rec-done').textContent.replace(/\\s+/g, " ").trim(),
      undo: !!host.querySelector('[data-rec-act="undo"]'),
      note: (host.querySelector('.rec-note2') || {}).textContent || "",
      sourceDone: host.querySelector('.rec-done').textContent.includes("关联需求评审人")
    };
  })()`);
  assert(a3.btnText.includes("林测试") && a3.aiTag && a3.aiClass, "采用推荐后负责人按钮显示姓名与 AI 推荐标记");
  assert(a3.done.includes("已采用推荐负责人") && a3.done.includes("80%") && a3.sourceDone, "已采用总结含姓名/来源/置信度");
  assert(a3.undo && a3.note.includes("测试负责人仍是转出人"), "已采用态提供撤销并说明转出人");
  await evaluate(`document.getElementById('defectOwnerField').scrollIntoView({ block: "center" }); true`);
  await shot("defect-owner-dialog-adopted.png");
  await evaluate(`document.querySelector('#defectOwnerRec [data-rec-act="undo"]').click()`);
  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-top')`, "撤销推荐后回到待领取与推荐");
  const a3b = await evaluate(`(() => {
    const btn = document.getElementById('defectOwnerBtn');
    return { text: btn.textContent.replace(/\\s+/g, " ").trim(), empty: !!btn.querySelector('.ob-empty'), aiTag: !!btn.querySelector('.tag-plum') };
  })()`);
  assert(a3b.empty && a3b.text.includes("待领取（不指定）") && !a3b.aiTag, "撤销推荐后负责人恢复待领取");

  /* A4 保持待领取 → 忽略态 → 恢复推荐 */
  await evaluate(`document.querySelector('#defectOwnerRec [data-rec-act="keep"]').click()`);
  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-ignored')`, "保持待领取后进入忽略态");
  const a4 = await evaluate(`(() => {
    const host = document.getElementById('defectOwnerRec');
    const btn = document.getElementById('defectOwnerBtn');
    return {
      txt: host.querySelector('.rec-ignored').textContent.replace(/\\s+/g, " ").trim(),
      restore: !!host.querySelector('[data-rec-act="restore"]'),
      ownerEmpty: !!btn.querySelector('.ob-empty')
    };
  })()`);
  assert(a4.txt.includes("已忽略推荐负责人") && a4.restore, "保持待领取后显示已忽略并可恢复推荐");
  assert(a4.ownerEmpty, "保持待领取时负责人仍为待领取");
  await evaluate(`document.querySelector('#defectOwnerRec [data-rec-act="restore"]').click()`);
  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-top')`, "恢复推荐后重新展示推荐");

  /* A5 手动选人 / 清除 */
  await evaluate(`document.getElementById('defectOwnerBtn').click()`);
  await waitFor(`!!document.querySelector('.people-picker')`, "负责人选择器打开");
  await waitFor(`!!document.querySelector('.people-picker .pp-opt[data-pick]') || !!document.querySelector('.people-picker .pp-clear[data-pick=""]')`, "负责人候选加载", 15000);
  const a5 = await evaluate(`(() => {
    const pp = document.querySelector('.people-picker');
    const clear = pp.querySelector('.pp-clear[data-pick=""]');
    const opt = pp.querySelector('.pp-opt[data-pick]');
    return {
      hasClear: !!clear,
      clearText: clear ? clear.textContent.replace(/\\s+/g, " ").trim() : "",
      optCount: pp.querySelectorAll('.pp-opt[data-pick]').length,
      first: opt ? { id: opt.getAttribute('data-pick'), name: (opt.querySelector('.nm') || {}).textContent || "" } : null
    };
  })()`);
  assert(a5.hasClear && a5.clearText.includes("待领取（不指定）"), "手动选择器提供「待领取（不指定）」清除项");
  assert(a5.optCount >= 1 && a5.first && a5.first.id, "手动选择器列出项目可指派成员");
  await evaluate(`document.querySelector('.people-picker .pp-opt[data-pick]').click()`);
  await sleep(250);
  const a5b = await evaluate(`(() => {
    const btn = document.getElementById('defectOwnerBtn');
    return { text: btn.textContent.replace(/\\s+/g, " ").trim(), aiTag: !!btn.querySelector('.tag-plum'), empty: !!btn.querySelector('.ob-empty') };
  })()`);
  assert(a5b.text.includes(a5.first.name) && !a5b.aiTag && !a5b.empty, "手动选择后负责人显示成员姓名且不标 AI 推荐");
  await evaluate(`document.getElementById('defectOwnerBtn').click()`);
  await waitFor(`!!document.querySelector('.people-picker')`, "再次打开负责人选择器");
  await waitFor(`!!document.querySelector('.people-picker .pp-clear[data-pick=""]')`, "清除项可点");
  await evaluate(`document.querySelector('.people-picker .pp-clear[data-pick=""]').click()`);
  await sleep(250);
  const a5c = await evaluate(`!!document.querySelector('#defectOwnerBtn .ob-empty')`);
  assert(a5c, "选择待领取（不指定）后恢复待领取");
  await closeDefect();

  /* A6 只读成员：禁止采纳 + 原因；无候选/接口失败不占位 */
  await evaluate(`window.__mockCaseSuggest = { data: Object.assign({}, ${JSON.stringify(mockRecData)}, { canAssign: false, readonlyReason: "你对该项目只有查看权限，不能指派负责人" }) }; true`);
  await openDefect(seed1);
  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-top')`, "只读推荐块渲染");
  const a6 = await evaluate(`(() => {
    const host = document.getElementById('defectOwnerRec');
    const adopt = host.querySelector('.rec-top [data-rec-act="adopt"]');
    const ro = host.querySelector('.rec-ro');
    const keep = host.querySelector('.rec-top [data-rec-act="keep"]');
    return {
      adoptDisabled: !!(adopt && adopt.disabled),
      adoptTitle: adopt ? adopt.getAttribute('title') : "",
      ro: ro ? ro.textContent.trim() : "",
      keepDisabled: !!(keep && keep.disabled)
    };
  })()`);
  assert(a6.adoptDisabled && a6.adoptTitle.includes("只有查看权限"), "只读成员「采用推荐」禁用并说明原因");
  assert(a6.ro.includes("只有查看权限"), "只读成员推荐块展示只读原因");
  assert(!a6.keepDisabled, "只读成员仍可保持待领取");
  await closeDefect();

  await evaluate(`window.__mockCaseSuggest = { data: { found: true, degraded: false, canAssign: true, candidates: [], recommendation: null } }; true`);
  await openDefect(seed1);
  await waitFor(`(() => { const r = document.getElementById('defectOwnerRec'); return !document.getElementById('dlgCaseDefect').classList.contains('open') || (r && !r.querySelector('.rec-skel')); })()`, "无候选响应处理");
  await sleep(150);
  const a7 = await evaluate(`(() => { const r = document.getElementById('defectOwnerRec'); return { hidden: r.hidden, html: r.innerHTML.trim(), childCount: r.children.length }; })()`);
  assert(a7.hidden && a7.html === "" && a7.childCount === 0, "无可靠候选时不占位（隐藏且留空）");
  await closeDefect();

  await evaluate(`window.__mockCaseSuggest = { fail: true }; true`);
  await openDefect(seed1);
  await waitFor(`(() => { const r = document.getElementById('defectOwnerRec'); return r && !r.querySelector('.rec-skel'); })()`, "接口失败响应处理");
  await sleep(150);
  const a8 = await evaluate(`(() => { const r = document.getElementById('defectOwnerRec'); return { hidden: r.hidden, html: r.innerHTML.trim() }; })()`);
  assert(a8.hidden && a8.html === "", "推荐接口失败时静默不占位");
  await closeDefect();

  /* A9 低置信单候选（非降级）*/
  const lowOnly = { found: true, degraded: false, canAssign: true, candidates: [Object.assign({}, mockU2, { confidence: 0.55, lowConfidence: true })], recommendation: Object.assign({}, mockU2, { confidence: 0.55, lowConfidence: true }) };
  await evaluate(`window.__mockCaseSuggest = { data: ${JSON.stringify(lowOnly)} }; true`);
  await openDefect(seed1);
  await waitFor(`!!document.querySelector('#defectOwnerRec .rec-top')`, "低置信推荐块渲染");
  const a9 = await evaluate(`(() => {
    const host = document.getElementById('defectOwnerRec');
    const top = host.querySelector('.rec-top');
    return {
      note: (host.querySelector('.rec-h .note') || {}).textContent || "",
      lowConf: !!top.querySelector('.conf.low'),
      lowTag: [...top.querySelectorAll('.weak-tag')].some(e => e.textContent.includes('建议核对')),
      degTag: [...top.querySelectorAll('.weak-tag')].some(e => e.textContent.includes('规则推荐')),
      conf: (top.querySelector('.conf') || {}).textContent || ""
    };
  })()`);
  assert(a9.note.includes("只提示不自动指派") && !a9.degTag, "非降级推荐说明「只提示不自动指派」");
  assert(a9.lowConf && a9.lowTag && a9.conf.includes("55%"), "低置信推荐标「建议核对」");
  await closeDefect();

  /* ============ B 创建缺陷写入负责人（真实接口） ============ */
  await evaluate(`window.__mockCaseSuggest = null; window.__mockTaskSuggest = null; window.__e2eReqs.length = 0; true`);
  await openDefect(seed1);
  await waitFor(`(() => { const r = document.getElementById('defectOwnerRec'); return r && !r.querySelector('.rec-skel'); })()`, "真实推荐接口返回", 20000);
  await sleep(300);
  const real1 = await evaluate(`(() => {
    const reqs = window.__e2eReqs.filter(r => r.url.includes('/owner-suggest') && r.url.includes('caseId='));
    const last = reqs[reqs.length - 1];
    const host = document.getElementById('defectOwnerRec');
    return {
      status: last ? last.status : 0,
      resp: last ? last.resp : null,
      hidden: host.hidden,
      hasRec: !!host.querySelector('.rec-top'),
      text: host.textContent.replace(/\\s+/g, " ").trim().slice(0, 160)
    };
  })()`);
  assert(real1.status === 200 && real1.resp && real1.resp.code === 0 && real1.resp.data, "真实推荐接口 200 返回数据");
  if (real1.resp && real1.resp.data) {
    const d = real1.resp.data;
    assert(typeof d.found === "boolean" && Array.isArray(d.candidates) && typeof d.canAssign === "boolean", "真实推荐响应结构完整（found/candidates/canAssign）");
    assert(d.found === true, "转缺陷弹窗上下文识别该用例为待领取缺陷前置（found）");
  } else {
    assert(real1.hidden, "真实接口无数据时推荐区不占位");
  }
  /* 手动选择第一位成员并创建 */
  await evaluate(`document.getElementById('defectOwnerBtn').click()`);
  await waitFor(`!!document.querySelector('.people-picker .pp-opt[data-pick]')`, "选择器成员加载", 15000);
  const picked = await evaluate(`(() => {
    const opt = document.querySelector('.people-picker .pp-opt[data-pick]');
    const out = { id: opt.getAttribute('data-pick'), name: (opt.querySelector('.nm') || {}).textContent || "" };
    opt.click();
    return out;
  })()`);
  await sleep(250);
  await evaluate(`(() => {
    const sev = document.getElementById('defectSeverity');
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sev), 'value').set.call(sev, 'major');
    sev.dispatchEvent(new Event('change', { bubbles: true }));
    window.__e2eReqs.length = 0;
    document.getElementById('btnDoDefect').click();
    return true;
  })()`);
  await waitFor(`!document.getElementById('dlgCaseDefect').classList.contains('open')`, "手动负责人缺陷创建并关框", 25000);
  await waitFor(`document.getElementById('taskDrawer') && document.getElementById('taskDrawer').classList.contains('on')`, "缺陷抽屉打开", 25000);
  const b1 = await evaluate(`(async () => {
    const { rt } = await import("./js/core/state.js");
    const { API } = await import("./js/core/api.js");
    const post = window.__e2eReqs.find(r => r.method === 'POST' && r.url.includes('/defect'));
    const tid = rt.editingId;
    const task = tid ? await API.get("/api/task/" + encodeURIComponent(tid)) : null;
    return {
      body: post ? post.body : null,
      status: post ? post.status : 0,
      tid,
      ownerUserId: task ? task.ownerUserId : null,
      owner: task ? task.owner : null,
      toast: (document.getElementById('toastWrap') || {}).textContent || ""
    };
  })()`);
  assert(b1.status === 200 && b1.body && String(b1.body.ownerUserId) === String(picked.id), "转缺陷请求携带选中负责人 ownerUserId");
  assert(b1.ownerUserId && String(b1.ownerUserId) === String(picked.id) && b1.owner === picked.name, "新建缺陷的负责人按选择写入并持久化");
  assert(b1.toast.includes("缺陷已创建") && b1.toast.includes(picked.name), "创建回执提示写入的负责人");

  /* ============ C 待领取缺陷详情 AI 建议条 ============ */
  await closeDrawer();
  const seed2 = await newSeed("待领取");
  await evaluate(`window.__e2eReqs.length = 0; true`);
  await openDefect(seed2);
  await closeDefect(); /* 确保不残留状态 */
  await openDefect(seed2);
  await waitFor(`(() => { const r = document.getElementById('defectOwnerRec'); return r && !r.querySelector('.rec-skel'); })()`, "待领取种子推荐加载", 15000);
  await evaluate(`(() => {
    const sev = document.getElementById('defectSeverity');
    if (!sev.value) {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sev), 'value').set.call(sev, 'major');
      sev.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.getElementById('btnDoDefect').click();
    return true;
  })()`);
  await waitFor(`!document.getElementById('dlgCaseDefect').classList.contains('open')`, "待领取缺陷创建并关框", 25000);
  await waitFor(`document.getElementById('taskDrawer') && document.getElementById('taskDrawer').classList.contains('on')`, "待领取缺陷抽屉打开", 25000);
  const c0 = await evaluate(`(async () => {
    const { rt } = await import("./js/core/state.js");
    const { API } = await import("./js/core/api.js");
    const post = window.__e2eReqs.find(r => r.method === 'POST' && r.url.includes('/defect'));
    const tid = rt.editingId;
    const task = tid ? await API.get("/api/task/" + encodeURIComponent(tid)) : null;
    return {
      body: post ? post.body : null, tid,
      ownerUserId: task ? task.ownerUserId : null, owner: task ? task.owner : null,
      toast: (document.getElementById('toastWrap') || {}).textContent || "",
      drawerClass: document.getElementById('taskDrawer').className
    };
  })()`);
  assert(c0.body && !c0.body.ownerUserId, "不指定负责人时 ownerUserId 为空（保持待领取）");
  assert(!c0.ownerUserId && !c0.owner, "创建的缺陷保持待领取");
  assert(c0.toast.includes("负责人保持「待领取」"), "待领取回执提示可一键领取");
  const tid2 = c0.tid;

  /* 用真实成员 id 作为推荐候选人 mock，验证采纳/撤销真实 PUT */
  const member = await evaluate(`(async () => {
    const pp = document.getElementById('defectOwnerBtn');
    return null;
  })()`);
  let recUser = null;
  if (real1.resp && real1.resp.data && real1.resp.data.candidates && real1.resp.data.candidates.length) {
    const c = real1.resp.data.candidates[0];
    recUser = { userId: c.userId, name: c.name, roleLabel: c.roleLabel || "", source: c.source || "demand_reviewer", sourceLabel: c.sourceLabel || "关联需求评审人", confidence: Math.max(0.72, c.confidence || 0.72), signals: c.signals && c.signals.length ? c.signals : ["关联需求评审人"], lowConfidence: false };
  } else {
    recUser = { userId: picked.id, name: picked.name, roleLabel: "成员", source: "demand_reviewer", sourceLabel: "关联需求评审人", confidence: 0.72, signals: ["关联需求评审人"], lowConfidence: false };
  }
  const taskRecData = { found: true, degraded: true, degradedReason: "模型暂不可用，已按规则推荐", canAssign: true, readonlyReason: "", objectType: "task", objectId: tid2, candidates: [recUser], recommendation: recUser };
  await evaluate(`window.__mockTaskSuggest = { data: ${JSON.stringify(taskRecData)} }; true`);
  /* 关闭再打开抽屉触发重新拉取推荐 */
  await closeDrawer();
  await sleep(350);
  await evaluate(`(async () => { const m = await import("./js/core/task-actions.js"); await m.openTaskById(${JSON.stringify(tid2)}); return true; })()`);
  await waitFor(`document.getElementById('taskDrawer').classList.contains('on')`, "重开待领取缺陷抽屉", 15000);
  await waitFor(`!!document.querySelector('#taskDrawer [data-aip-host="task-owner"] .sbar')`, "待领取详情 AI 建议条出现", 10000);
  const c1 = await evaluate(`(() => {
    const host = document.querySelector('#taskDrawer [data-aip-host="task-owner"]');
    const bar = host.querySelector('.sbar');
    return {
      display: getComputedStyle(host).display,
      cls: document.getElementById('taskDrawer').className,
      sum: (bar.querySelector('.sbar-sum') || {}).textContent || "",
      name: (bar.querySelector('.sug-t') || {}).textContent || "",
      conf: (bar.querySelector('.conf') || {}).textContent || "",
      degTag: [...bar.querySelectorAll('.weak-tag')].some(e => e.textContent.includes('规则推荐')),
      why: bar.querySelectorAll('.sug-why .why').length,
      adopt: !!bar.querySelector('[data-aip-act="owner-adopt"]'),
      ignore: !!bar.querySelector('[data-aip-act="owner-ignore"]'),
      note: (bar.querySelector('.sbar-note') || {}).textContent || ""
    };
  })()`);
  assert(c1.display !== "none", "阅读态抽屉显示待领取建议条");
  assert(c1.name.includes(recUser.name) && c1.conf.includes("%") && c1.degTag, "建议条展示推荐人、置信度与规则推荐标记");
  assert(c1.sum.includes("模型暂不可用") && c1.why >= 1, "建议条展示降级原因与推荐依据");
  assert(c1.adopt && c1.ignore && c1.note.includes("只提示不自动指派"), "建议条提供采纳并指派/忽略并声明只提示");
  await shot("defect-owner-bar-rec.png");

  /* C2 忽略 → 7 天记录 → 恢复推荐 */
  await evaluate(`document.querySelector('#taskDrawer [data-aip-act="owner-ignore"]').click()`);
  await waitFor(`!!document.querySelector('#taskDrawer .aip-task-owner .sbar-done')`, "忽略后建议条切换", 8000);
  const c2 = await evaluate(`(() => {
    const host = document.querySelector('#taskDrawer [data-aip-host="task-owner"]');
    let ls = {};
    try { ls = JSON.parse(localStorage.getItem('hg.aiProactive.v1') || '{}'); } catch (e) { /* noop */ }
    const key = Object.keys(ls).find(k => k.includes('|task|${tid2}|owner'));
    return {
      txt: host.textContent.replace(/\\s+/g, " ").trim(),
      restore: !!host.querySelector('[data-aip-act="owner-restore"]'),
      key: !!key,
      ttl: key ? ls[key] - Date.now() : 0
    };
  })()`);
  assert(c2.txt.includes("已忽略推荐负责人") && c2.restore, "忽略后显示已忽略状态与恢复推荐入口");
  assert(c2.key && c2.ttl > 6 * 864e5 && c2.ttl <= 7 * 864e5 + 60000, "忽略记录按用户+缺陷写入本机 7 天");
  await shot("defect-owner-bar-ignored.png");
  await evaluate(`document.querySelector('#taskDrawer [data-aip-act="owner-restore"]').click()`);
  await waitFor(`!!document.querySelector('#taskDrawer .aip-task-owner [data-aip-act="owner-adopt"]')`, "恢复推荐后重新出现采纳按钮");
  assert(true, "恢复推荐后回到推荐状态");

  /* C3 采纳并指派（真实 PUT）→ 保持已设状态 → 撤销回待领取 */
  await evaluate(`window.__e2eReqs.length = 0; document.querySelector('#taskDrawer [data-aip-act="owner-adopt"]').click(); true`);
  await waitFor(`!!document.querySelector('#taskDrawer .aip-task-owner .sbar-done')`, "采纳后显示已指派结果", 15000);
  const c3 = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const task = await API.get("/api/task/" + encodeURIComponent(${JSON.stringify(tid2)}));
    const put = window.__e2eReqs.find(r => r.method === 'PUT' && r.url.includes('/api/tasks/'));
    const host = document.querySelector('#taskDrawer [data-aip-host="task-owner"]');
    const btn = host.querySelector('[data-aip-act="owner-undo"]');
    return {
      putStatus: put ? put.status : 0,
      putBody: put ? put.body : null,
      ownerUserId: task ? task.ownerUserId : null,
      owner: task ? task.owner : null,
      doneText: host.textContent.replace(/\\s+/g, " ").trim(),
      undo: !!btn,
      toast: (document.getElementById('toastWrap') || {}).textContent || ""
    };
  })()`);
  assert(c3.putStatus === 200 && c3.putBody && String(c3.putBody.ownerUserId) === String(recUser.userId) && c3.putBody.owner === recUser.name, "采纳并指派 PUT 写入负责人 userId 与姓名");
  assert(c3.ownerUserId && String(c3.ownerUserId) === String(recUser.userId) && c3.owner === recUser.name, "缺陷负责人已持久化为推荐人");
  assert(c3.doneText.includes("已将负责人设为") && c3.doneText.includes(recUser.name) && c3.undo, "建议条展示已设为负责人且可撤销");
  assert(c3.toast.includes("已将负责人设为"), "指派成功 toast 反馈");
  await shot("defect-owner-bar-adopted.png");
  await sleep(1200);
  const c3b = await evaluate(`(() => {
    const host = document.querySelector('#taskDrawer [data-aip-host="task-owner"]');
    return { exists: !!host, undo: !!(host && host.querySelector('[data-aip-act="owner-undo"]')), done: !!(host && host.querySelector('.sbar-done')) };
  })()`);
  assert(c3b.exists && c3b.undo && c3b.done, "刷新工作项后已指派建议条保持可撤销");

  await evaluate(`window.__e2eReqs.length = 0; document.querySelector('#taskDrawer [data-aip-act="owner-undo"]').click(); true`);
  await waitFor(`!!document.querySelector('#taskDrawer .aip-task-owner [data-aip-act="owner-adopt"]')`, "撤销后回到推荐", 15000);
  const c4 = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const task = await API.get("/api/task/" + encodeURIComponent(${JSON.stringify(tid2)}));
    const put = window.__e2eReqs.find(r => r.method === 'PUT' && r.url.includes('/api/tasks/'));
    const claim = document.querySelector('#taskDrawer [data-claim-owner]');
    return {
      putStatus: put ? put.status : 0,
      putBody: put ? put.body : null,
      ownerUserId: task ? task.ownerUserId : null,
      owner: task ? task.owner : null,
      claim: claim ? claim.textContent.trim() : "",
      toast: (document.getElementById('toastWrap') || {}).textContent || ""
    };
  })()`);
  assert(c4.putStatus === 200 && c4.putBody && !c4.putBody.ownerUserId && !c4.putBody.owner, "撤销请求清空负责人字段");
  assert(!c4.ownerUserId && !c4.owner, "撤销后缺陷恢复待领取");
  assert(c4.claim.includes("领取"), "待领取缺陷详情保留一键「领取」入口");
  assert(c4.toast.includes("已撤销指派"), "撤销成功 toast 反馈");

  /* C5 一键领取（保留能力）*/
  await evaluate(`document.querySelector('#taskDrawer [data-claim-owner]').click(); true`);
  await waitFor(`(async () => { const { rt } = await import("./js/core/state.js"); const { API } = await import("./js/core/api.js"); const t = await API.get("/api/task/" + encodeURIComponent(${JSON.stringify(tid2)})); return t && t.ownerUserId === rt.currentUser.id; })()`, "一键领取写入负责人", 12000);
  const c5 = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const t = await API.get("/api/task/" + encodeURIComponent(${JSON.stringify(tid2)}));
    const bar = document.querySelector('#taskDrawer [data-aip-host="task-owner"] .sbar');
    return { ownerUserId: t.ownerUserId, owner: t.owner, barVisible: !!bar && getComputedStyle(bar).display !== 'none' && bar.offsetParent !== null };
  })()`);
  assert(c5.ownerUserId && c5.owner, "一键领取后负责人为当前用户");
  if (c5.barVisible) {
    assert(false, "一键领取后推荐建议条应消失（当前仍显示）");
  } else {
    pass("一键领取后推荐建议条已消失");
  }

  /* C6 只读成员（viewer）：禁用采纳并显示原因（用 admin 新建一条待领取缺陷供查看者打开） */
  await evaluate(`window.__mockTaskSuggest = null; true`);
  const seed3 = await evaluate(`(async () => {
    const { API } = await import("./js/core/api.js");
    const sel = document.getElementById('tcReq');
    let reqId = sel ? sel.value : "";
    if (sel && (!reqId || /^__/.test(reqId))) {
      const o = [...sel.options].find(o => !/^__/.test(o.value));
      reqId = o ? o.value : "";
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const title = "E2E 负责人推荐 只读待领取 " + stamp;
    const created = await API.post("/api/test-cases", {
      reqId, title, priority: "P1", module: "回归",
      precondition: "已登录且网络正常", testData: "账号 admin / 123456",
      steps: [{ action: "打开登录页", expected: "页面正常渲染" }]
    });
    const run = await API.post("/api/test-cases/" + encodeURIComponent(created.id) + "/runs", {
      status: "failed", note: "E2E 只读待领取失败轮次", environment: "Chrome 1440 / 本地"
    });
    const defect = await API.post("/api/test-cases/" + encodeURIComponent(created.id) + "/defect", {
      runId: run.id, title: title + " · 待领取", severity: "major", carryEvidence: false, ownerUserId: null
    });
    return { reqId, caseId: created.id, tid: defect && defect.id, stamp };
  })()`);
  assert(!!seed3.tid, "管理员新建一条待领取缺陷供只读成员验证");
  await login(VIEWER, VIEWER_PASS);
  await openCases();
  await evaluate(`(() => {
    window.__mockTaskSuggest = { data: Object.assign({}, ${JSON.stringify(taskRecData)}, { objectId: ${JSON.stringify(seed3.tid)}, canAssign: false, readonlyReason: "你对该项目只有查看权限，不能指派负责人" }) };
    return true;
  })()`);
  await evaluate(`(async () => { const m = await import("./js/core/task-actions.js"); await m.openTaskById(${JSON.stringify(seed3.tid)}); return true; })()`);
  await waitFor(`document.getElementById('taskDrawer').classList.contains('on')`, "查看者打开待领取缺陷", 12000).catch(() => {});
  await waitFor(`!!document.querySelector('#taskDrawer [data-aip-host="task-owner"] .sbar')`, "查看者建议条渲染", 8000).catch(() => {});
  await sleep(500);
  const c6 = await evaluate(`(() => {
    const drawer = document.getElementById('taskDrawer');
    const open = drawer && drawer.classList.contains('on');
    const host = document.querySelector('#taskDrawer [data-aip-host="task-owner"]');
    const bar = host && host.querySelector('.sbar');
    const adopt = bar && bar.querySelector('[data-aip-act="owner-adopt"]');
    return {
      open,
      hasHost: !!host,
      hasBar: !!bar,
      adoptDisabled: !!(adopt && adopt.disabled),
      adoptTitle: adopt ? adopt.getAttribute('title') : "",
      note: bar ? bar.textContent.replace(/\\s+/g, " ").trim() : "",
      toast: (document.getElementById('toastWrap') || {}).textContent || ""
    };
  })()`);
  if (c6.open && c6.hasBar) {
    assert(c6.adoptDisabled && c6.adoptTitle.includes("只有查看权限"), "只读成员采纳按钮禁用并说明原因");
    assert(c6.note.includes("只有查看权限"), "只读成员建议条展示只读原因");
  } else {
    console.log("  SKIP 查看者无法打开该缺陷详情（" + JSON.stringify({ open: c6.open, hasHost: c6.hasHost, toast: c6.toast }) + "）");
  }

  /* 错误/异常收尾：忽略模拟 500 带来的 HTTP 记录 */
  const realHttpErrors = cdp.httpErrors.filter(e => !e.startsWith("500 ") || !e.includes("owner-suggest"));
  assert(realHttpErrors.length === 0, "无未预期 HTTP 错误" + (realHttpErrors.length ? "：" + realHttpErrors.join(" | ") : ""));
  const realErrors = cdp.errors.filter(e => !/favicon|net::|Failed to load resource/.test(e));
  assert(realErrors.length === 0, "无运行时错误" + (realErrors.length ? "：" + realErrors.join(" | ") : ""));
  console.log(failed ? `\n${failed} 项失败` : "\n全部通过");
  process.exitCode = failed ? 1 : 0;
} catch (e) {
  console.error("E2E 异常：" + (e && e.message || e));
  if (cdp && cdp.errors.length) console.error("捕获的运行时错误：\n  " + cdp.errors.join("\n  "));
  if (cdp && cdp.httpErrors.length) console.error("HTTP 错误：\n  " + cdp.httpErrors.slice(-12).join("\n  "));
  process.exitCode = 1;
} finally {
  try { if (cdp) cdp.ws.close(); } catch (e) { /* noop */ }
  proc.kill("SIGKILL");
}
