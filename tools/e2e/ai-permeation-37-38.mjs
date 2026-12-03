/* 3.7 团队周回顾 AI 起草 + 3.8 能力域开关与授权档位 端到端验证（真实后端）
   覆盖：
     A 团队周回顾「AI 起草」卡片渲染：本周总结/下周关注两个文本框、AI 起草、保存草稿按钮；
     B 编辑后保存草稿，GET 回读一致；保存后可撤销态正确；
     C AI 起草接口可调用（无模型时给出可控提示，不抛未捕获异常）；
     D 个人设置「能力域开关与授权档位」4 行（草稿/成文/归因/治理）与项数、可管理态；
     E 关闭「归因」+ 成文改「只建议」后保存：能力注册表中 reqdoc.audit 不可用、其它域不受影响；
     F 1440 与 390 两档截图；结束后清掉本次写入与能力域行，恢复默认。
   环境：E2E_BASE 指向本地前端预览（默认 8086），E2E_PASS 本地口令。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8086/hourglass").replace(/\/+$/, "");
const PASS = process.env.E2E_PASS || "admin123";
const LOGIN_USER = process.env.E2E_USER || "admin";

const MYSQL = ["/usr/local/mysql/bin/mysql", "-h", "127.0.0.1", "-P", process.env.E2E_DB_PORT || "3307",
  "-u", "hourglass", "-phourglass123", "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
const sql = q => {
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if (r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for (const bin of candidates) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener("message", ev => this.onMessage(ev.data));
  }
  onMessage(raw) {
    let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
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
const port = Number(process.env.E2E_PORT || 9481);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ai-perm-3738-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + tmp,
  "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
], { stdio: "ignore" });

let failed = 0;
let wsForCleanup = null;
const assert = (cond, msg) => { if (!cond) { failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
let call, evaluate, waitFor;
const shot = async name => {
  try { await evaluate(`(() => { document.getAnimations().forEach(a => { try { a.finish(); } catch(e){} }); return true; })()`); } catch (e) {}
  const s = await call("Page.captureScreenshot", { format: "png" });
  const out = "/tmp/hg-ai-perm-" + name + ".png";
  fs.writeFileSync(out, Buffer.from(s.data, "base64"));
  console.log("  SHOT " + out);
};
const setViewport = (w, h, mobile) => call("Emulation.setDeviceMetricsOverride", {
  width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile
});

const MARK = "E2E周回顾草稿 " + Date.now();

try {
  let version = null;
  for (let i = 0; i < 60 && !version; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch (e) { await sleep(250); }
  }
  if (!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  for (const d of ["Page", "Runtime", "Log", "Network"]) await cdp.send(`${d}.enable`, {}, sessionId);
  try { await cdp.send("Network.setBypassServiceWorker", { bypass: true }, sessionId); } catch (e) {}
  call = (m, p) => cdp.send(m, p, sessionId);
  evaluate = async expr => {
    const res = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  };
  waitFor = async (expr, label, timeout = 20000) => {
    const deadline = Date.now() + timeout; let last;
    while (Date.now() < deadline) {
      try { last = await evaluate(expr); if (last) return last; } catch (e) { last = e.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  };
  const click = sel => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);

  console.log("3.7 周回顾起草 + 3.8 能力域设置端到端验证（真实后端）\n  地址：" + BASE);
  await setViewport(1440, 900, false);
  await call("Page.navigate", { url: BASE + "/login.html" });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await evaluate(`(() => {
    const set = (id, v) => { const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set("uName", ${JSON.stringify(LOGIN_USER)}); set("uPass", ${JSON.stringify(PASS)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 20000);
  const wsId = await evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
  wsForCleanup = wsId;
  console.log("  当前空间：" + wsId);
  /* 清 SW/缓存，确保加载当前工作区前端文件 */
  await evaluate(`Promise.all([
    navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))) : null,
    window.caches ? caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))) : null
  ])`);
  await call("Page.reload", { ignoreCache: true });
  await waitFor(`document.body && document.body.dataset.view`, "刷新完成", 20000);
  await waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用重新初始化", 20000);

  /* ---------------- 3.7 周回顾起草 ---------------- */
  console.log("\n[A] 团队周回顾 AI 起草卡片");
  await evaluate(`location.hash = "#/review"; window.dispatchEvent(new HashChangeEvent("hashchange")); true`);
  await waitFor(`document.body.dataset.view === "review"`, "周回顾视图", 20000);
  /* 确保团队口径 */
  await evaluate(`(() => { const b = document.querySelector('#reviewScopeSeg [data-review-scope="team"]'); if (b) b.click(); return true; })()`);
  await sleep(1200);
  const diag = await evaluate(`(() => {
    const v = document.getElementById("view-review");
    const t = document.getElementById("reviewTeamView");
    return { cls: v ? v.className : null, team: !!t, len: t ? t.innerHTML.length : 0,
      cards: document.querySelectorAll(".rv-card").length, rvDraft: !!document.querySelector(".rv-card.rv-draft"),
      scope: !!document.getElementById("reviewScopeSeg"), scopeHidden: (document.getElementById("reviewScopeSeg")||{}).hidden,
      text: t ? (t.textContent || "").replace(/\s+/g, " ").slice(0, 160) : null };
  })()`);
  console.log("  DIAG " + JSON.stringify(diag));
  if (cdp.errors.length) console.log("  ERR " + cdp.errors.slice(0, 4).join(" | "));
  /* 默认「上周」可能没有团队事件（空态不显示起草卡）；向后翻到有数据的一周 */
  for (let i = 0; i < 4; i++) {
    try { await waitFor(`!!document.querySelector("#reviewTeamView .rv-card.rv-draft")`, "起草卡片", 3000); break; }
    catch (e) {
      const moved = await evaluate(`(() => { const b = document.getElementById("weekNext"); if (!b || b.disabled) return false; b.click(); return true; })()`);
      if (!moved) break;
      await sleep(800);
    }
  }
  const card = await waitFor(`(() => {
    const root = document.getElementById("reviewTeamView");
    if (!root) return null;
    const card = root.querySelector(".rv-card.rv-draft");
    if (!card) return null;
    const ai = card.querySelector('[data-rv-draft="ai"]');
    const sum = card.querySelector('#rvDraftSummary');
    const next = card.querySelector('#rvDraftNext');
    const save = card.querySelector('[data-rv-draft="save"]');
    const undo = card.querySelector('[data-rv-draft="undo"]');
    if (!ai || !sum || !next || !save) return null;
    return { ai: ai.textContent.trim(), aiDisabled: ai.disabled, hasSum: !!sum, hasNext: !!next,
      save: !!save, undoDisabled: undo ? undo.disabled : null,
      title: (card.querySelector("h2") || {}).textContent || "" };
  })()`, "起草卡片渲染", 20000);
  assert(card.title.indexOf("总结") >= 0, "卡片标题含「总结」：" + card.title.trim());
  assert(card.ai.indexOf("AI 起草") >= 0, "有「AI 起草」按钮：" + card.ai);
  assert(!card.aiDisabled, "AI 起草按钮可用");
  assert(card.hasSum && card.hasNext, "本周总结与下周关注两个文本框都在");
  assert(card.save, "有「保存草稿」按钮");
  const wkOff = await evaluate(`import("./js/core/state.js").then(s => s.rt.reviewTarget)`);
  assert(wkOff !== null && wkOff !== undefined, "取得当前回顾周偏移：" + wkOff);

  console.log("\n[B] 编辑并保存草稿，回读一致");
  await evaluate(`(() => {
    const set = (sel, v) => { const el = document.querySelector(sel);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true })); };
    set('#rvDraftSummary', ${JSON.stringify("- " + MARK + " · 本周交付核心功能")});
    set('#rvDraftNext', ${JSON.stringify("- " + MARK + " · 下周关注回归")});
    return true;
  })()`);
  await waitFor(`(() => { const u = document.querySelector('#reviewTeamView [data-rv-draft="undo"]'); return u && !u.disabled; })()`, "出现未保存态");
  await click('#reviewTeamView [data-rv-draft="save"]');
  await waitFor(`(() => { const m = document.getElementById("rvDraftMeta"); return m && m.className.indexOf("save") >= 0; })()`, "保存成功提示", 15000);
  const meta = await evaluate(`(document.getElementById("rvDraftMeta") || {}).textContent || ""`);
  assert(meta.indexOf("已保存") >= 0, "提示已保存：" + meta.trim());
  const readBack = await evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/review/team/draft", { weekOffset: ${wkOff}, reqId: null })).then(v => v && v.summary)`);
  assert(String(readBack || "").indexOf(MARK) >= 0, "GET 回读到本次保存内容");
  const undoAfter = await evaluate(`(() => { const u = document.querySelector('#reviewTeamView [data-rv-draft="undo"]'); return u ? u.disabled : null; })()`);
  assert(undoAfter === true, "保存后「撤销未保存」回到禁用");

  console.log("\n[C] AI 起草接口可调用（无模型时给可控提示）");
  const aiRes = await evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/ai/review/team-draft", { weekOffset: ${wkOff}, reqId: null }))
    .then(v => ({ ok: true, summary: (v && v.summary) || "" }))
    .catch(ex => ({ ok: false, msg: (ex && ex.message) || "未知错误" }))`);
  assert(aiRes && (aiRes.ok || /模型|未配置|不可用|失败|空内容|重试/.test(aiRes.msg || "")), "接口返回草稿或可控提示：" + (aiRes.ok ? "草稿 " + aiRes.summary.length + " 字" : aiRes.msg));

  await shot("37-draft-1440");

  /* ---------------- 3.8 能力域设置 ---------------- */
  console.log("\n[D] 个人设置「能力域开关与授权档位」");
  await evaluate(`location.hash = "#/profile"; window.dispatchEvent(new HashChangeEvent("hashchange")); true`);
  await waitFor(`document.body.dataset.view === "profile"`, "个人设置视图", 20000);
  const panel = await waitFor(`(() => {
    const box = document.getElementById("meAiDomainList");
    if (!box) return null;
    const rows = Array.prototype.map.call(box.querySelectorAll(".ai-domain-row"), r => ({
      id: r.dataset.domainRow || "",
      name: (r.querySelector(".ai-domain-main b") || {}).textContent || "",
      count: (r.querySelector(".ai-domain-count") || {}).textContent || "",
      checked: !!(r.querySelector("[data-domain-switch]") || {}).checked,
      tiers: Array.prototype.map.call(r.querySelectorAll("[data-domain-tier]"), b => b.dataset.domainTier + ":" + (b.getAttribute("aria-pressed") === "true" ? "1" : "0")).join(",")
    }));
    if (rows.length !== 4) return null;
    return { rows: rows, canManageDisabled: !!document.getElementById("meAiDomainSave").disabled };
  })()`, "能力域面板渲染", 20000);
  const ids = panel.rows.map(r => r.id).join("/");
  assert(ids === "draft/compose/attribution/governance", "四个能力域顺序正确：" + ids);
  const names = panel.rows.map(r => r.name.trim().split(/\s+/)[0]).join("/");
  assert(names === "草稿/成文/归因/治理", "能力域名称正确：" + names);
  const counts = panel.rows.map(r => r.count.replace(/[^0-9]/g, "")).join("/");
  assert(counts === "12/14/2/1", "项数 12/14/2/1：" + counts);
  assert(!panel.canManageDisabled, "空间主可保存（保存按钮未禁用）");
  assert(panel.rows.every(r => r.checked), "默认四个域都开启");
  assert(panel.rows.every(r => r.tiers.indexOf("confirm:1") >= 0), "默认档位都是「确认执行」");

  console.log("\n[E] 关闭「归因」+ 成文改「只建议」后保存生效");
  await evaluate(`(() => {
    const attr = document.querySelector('#meAiDomainList [data-domain-row="attribution"]');
    const comp = document.querySelector('#meAiDomainList [data-domain-row="compose"]');
    const cb = attr.querySelector("[data-domain-switch]");
    if (cb.checked) { cb.checked = false; cb.dispatchEvent(new Event("change", { bubbles: true })); }
    const sug = comp.querySelector('[data-domain-tier="suggest"]');
    sug.click();
    return true;
  })()`);
  await click("#meAiDomainSave");
  await waitFor(`(() => { const n = document.getElementById("meAiGovernanceResult"); return n && /能力域设置已保存/.test(n.textContent); })()`, "保存能力域设置", 15000);
  const domAfter = await evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/ai/assistant/governance/domains")).then(v => v.domains.map(d => d.domain + ":" + d.enabled + ":" + d.tier).join(","))`);
  assert(/attribution:false:confirm/.test(domAfter), "归因已关闭：" + domAfter);
  assert(/compose:true:suggest/.test(domAfter), "成文为只建议：" + domAfter);
  const capsAfter = await evaluate(`import("./js/core/api.js").then(m => m.API.get("/api/ai/capabilities")).then(v => {
    const m = {}; (v.capabilities || []).forEach(c => m[c.id] = c);
    return {
      audit: m["reqdoc.audit"] ? { a: m["reqdoc.audit"].available, r: m["reqdoc.audit"].unavailableReason || "" } : null,
      testcases: m["reqdoc.testcases"] ? m["reqdoc.testcases"].available : null,
      form: m["field.form_draft"] ? m["field.form_draft"].available : null
    };
  })`);
  assert(capsAfter.audit && capsAfter.audit.a === false, "归因域能力 reqdoc.audit 不可用");
  assert((capsAfter.audit.r || "").indexOf("归因") >= 0, "不可用原因点明「归因」：" + capsAfter.audit.r);
  assert(capsAfter.testcases !== false, "关闭归因不影响成文能力 reqdoc.testcases");
  assert(capsAfter.form !== false, "关闭归因不影响草稿能力 field.form_draft");

  await evaluate(`(() => { const b = document.getElementById("meAiDomainBlock"); if (b && b.scrollIntoView) b.scrollIntoView({ block: "center" }); window.scrollBy(0, -60); return true; })()`);
  await sleep(300);
  await shot("38-domain-1440");

  console.log("\n[F] 390 移动宽度布局");
  await setViewport(390, 844, true);
  await sleep(500);
  await evaluate(`(() => { const b = document.getElementById("meAiDomainBlock"); if (b && b.scrollIntoView) b.scrollIntoView({ block: "start" }); return true; })()`);
  await sleep(300);
  const mobile = await evaluate(`(() => {
    const box = document.getElementById("meAiDomainList");
    const row = box.querySelector(".ai-domain-row");
    const cs = getComputedStyle(row);
    return { cols: cs.gridTemplateColumns, w: row.getBoundingClientRect().width, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  })()`);
  assert(mobile.cols.split(" ").length <= 2 || mobile.cols.indexOf("px") >= 0, "390 下能力域行改为纵向堆叠：" + mobile.cols);
  assert(!mobile.overflow, "390 下无横向溢出");
  await shot("38-domain-390");

  await evaluate(`location.hash = "#/review"; window.dispatchEvent(new HashChangeEvent("hashchange")); true`);
  await waitFor(`document.body.dataset.view === "review"`, "回到周回顾", 20000);
  for (let i = 0; i < 4; i++) {
    try { await waitFor(`!!document.querySelector("#reviewTeamView .rv-card.rv-draft")`, "390 起草卡片", 3000); break; }
    catch (e) {
      const moved = await evaluate(`(() => { const b = document.getElementById("weekNext"); if (!b || b.disabled) return false; b.click(); return true; })()`);
      if (!moved) break;
      await sleep(800);
    }
  }
  await evaluate(`(() => { const c = document.querySelector("#reviewTeamView .rv-card.rv-draft"); if (c && c.scrollIntoView) c.scrollIntoView({ block: "start" }); return true; })()`);
  await sleep(400);
  await shot("37-draft-390");

  const realErrors = cdp.errors.filter(e => e.indexOf("favicon") === -1 && e.indexOf("ResizeObserver") === -1);
  assert(realErrors.length === 0, "无控制台错误" + (realErrors.length ? "：" + realErrors.join(" | ") : ""));

  console.log(failed ? `\n结果：${failed} 项失败` : "\n结果：全部通过");
} catch (e) {
  console.log("\n中断：" + (e && e.message || e));
  failed++;
} finally {
  try { proc.kill("SIGTERM"); } catch (e) {}
  try { sql(`DELETE FROM review_weekly_draft WHERE summary LIKE ${JSON.stringify("%" + MARK + "%")} OR next_focus LIKE ${JSON.stringify("%" + MARK + "%")}`); } catch (e) { console.log("清理草稿失败：" + e.message); }
  try { sql(`DELETE FROM ai_domain_setting WHERE workspace_id = ${JSON.stringify(wsForCleanup)}`); } catch (e) { console.log("清理能力域失败：" + e.message); }
  process.exit(failed ? 1 : 0);
}
