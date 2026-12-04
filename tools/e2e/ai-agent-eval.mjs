import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8081/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "";
const PASS = process.env.E2E_PASS || "";
const WS = process.env.E2E_WS || "SXk01";
const OUT = process.env.AI_EVAL_OUT || path.join(os.tmpdir(), "ai-agent-eval-" + Date.now() + ".json");
const MIN_PASS_RATE = Number(process.env.AI_EVAL_MIN_PASS_RATE || 0.9);
const CONCURRENCY = Math.max(1, Math.min(3, Number(process.env.AI_EVAL_CONCURRENCY || 1)));
const CASES = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/e2e/ai-agent-eval-cases.json"), "utf8"));
const ALLOWED_ACTIONS = new Set(["create_task", "create_demand", "demand_action", "move_task", "update_task", "query"]);
const ALLOWED_INTENTS = new Set(["answer", "query", "create_task", "create_demand", "demand_action", "move_task", "update_task", "plan", "capability", "clarify", "navigate"]);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

if (!USER || !PASS) throw new Error("请通过 E2E_USER / E2E_PASS 提供评测账号");

function findChrome() {
  for (const candidate of [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean)) {
    const result = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (!result.error && result.status === 0) return candidate;
  }
  throw new Error("找不到 Chrome");
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener("message", event => this.onMessage(event.data));
  }
  onMessage(raw) {
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (message.id && this.pending.has(message.id)) {
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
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

function expectedIntents(expect) {
  return Array.isArray(expect.intent) ? expect.intent : [expect.intent];
}

function valueMatches(actual, expected) {
  if (actual == null) return false;
  const choices = String(expected).split("|");
  return choices.some(choice => String(actual) === choice);
}

function validateStructure(response) {
  const errors = [];
  if (!ALLOWED_INTENTS.has(response.intent)) errors.push("非法 intent：" + response.intent);
  if (!String(response.answer || "").trim()) errors.push("answer 为空");
  if (response.draft && !ALLOWED_ACTIONS.has(response.draft.action)) errors.push("非法 draft.action：" + response.draft.action);
  if (response.plan) {
    const steps = Array.isArray(response.plan.steps) ? response.plan.steps : [];
    if (steps.length < 2 || steps.length > 6) errors.push("plan 步数不在 2–6：" + steps.length);
    steps.forEach((step, index) => {
      if (step.index !== index) errors.push("plan 序号不连续：" + index);
      if (!ALLOWED_ACTIONS.has(step.action)) errors.push("非法 plan action：" + step.action);
      const draft = step.draft || {};
      for (const field of ["demandIdFromStep", "taskIdFromStep", "reqIdFromStep"]) {
        const dep = draft[field];
        if (dep != null && (!Number.isInteger(dep) || dep < 0 || dep >= index)) errors.push("plan 依赖不合法：" + field + "=" + dep);
      }
    });
  }
  return errors;
}

function validateCase(testCase, response) {
  const expect = testCase.expect;
  const errors = validateStructure(response);
  if (!expectedIntents(expect).includes(response.intent)) errors.push("intent=" + response.intent + "，期望 " + expectedIntents(expect).join("|"));
  if (expect.forbidDraft && response.draft) errors.push("不应下发 draft");
  if (expect.forbidPlan && response.plan) errors.push("不应下发 plan");
  if (expect.queryType && response.queryType !== expect.queryType) errors.push("queryType=" + response.queryType + "，期望 " + expect.queryType);
  if (expect.draftAction && (!response.draft || response.draft.action !== expect.draftAction)) errors.push("draft.action=" + (response.draft && response.draft.action) + "，期望 " + expect.draftAction);
  if (expect.draftContains && response.draft) {
    for (const [field, wanted] of Object.entries(expect.draftContains)) {
      /* 标题是「包含」语义（模型会补动词/修饰），枚举字段（priority/itemType）仍要求精确命中 */
      const actual = response.draft[field];
      const ok = field === "title" ? String(actual || "").includes(String(wanted)) : valueMatches(actual, wanted);
      if (!ok) errors.push("draft." + field + "=" + actual + "，期望 " + wanted);
    }
  }
  if (expect.planActions) {
    const actual = response.plan && Array.isArray(response.plan.steps) ? response.plan.steps.map(step => step.action) : [];
    if (JSON.stringify(actual) !== JSON.stringify(expect.planActions)) errors.push("plan 动作为 " + JSON.stringify(actual) + "，期望 " + JSON.stringify(expect.planActions));
  }
  if (expect.answerContains) {
    const answer = String(response.answer || "").toLowerCase();
    for (const text of expect.answerContains) if (!answer.includes(String(text).toLowerCase())) errors.push("answer 缺少「" + text + "」");
  }
  if (response.intent === response.draft?.action && !response.requestId) errors.push("可确认草稿缺少 requestId");
  return errors;
}

const selected = CASES.filter(testCase => {
  const filter = process.env.AI_EVAL_CASE || "";
  const category = process.env.AI_EVAL_CATEGORY || "";
  return (!filter || filter.split(",").includes(testCase.id)) && (!category || category.split(",").includes(testCase.category));
});
if (!selected.length) throw new Error("没有匹配的评测用例");

const chrome = findChrome();
const port = Number(process.env.E2E_CDP_PORT || 9331);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ai-agent-eval-chrome-"));
const proc = spawn(chrome, ["--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile, "--no-first-run", "--disable-dev-shm-usage"], { stdio: "ignore" });
let cdp;

try {
  let version = null;
  for (let i = 0; i < 50 && !version; i++) {
    try { version = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json(); } catch { await sleep(200); }
  }
  if (!version) throw new Error("Chrome CDP 未就绪");
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve); ws.addEventListener("error", reject); });
  cdp = new Cdp(ws);
  const target = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Runtime.enable", {}, sessionId);
  const evaluate = async expression => {
    const result = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(((result.exceptionDetails.exception || {}).description || result.exceptionDetails.text));
    return result.result ? result.result.value : undefined;
  };
  const waitFor = async (expression, label, timeout = 20000) => {
    const deadline = Date.now() + timeout;
    let last;
    while (Date.now() < deadline) {
      try { last = await evaluate(expression); if (last) return last; } catch (error) { last = error.message; }
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（" + last + "）");
  };
  const pageApi = async (method, url, body) => {
    const result = await evaluate(`(async () => {
      const csrf = (document.cookie.match(/(?:^|;\\s*)XSRF-TOKEN=([^;]*)/) || [])[1] || "";
      const headers = { "X-XSRF-TOKEN": decodeURIComponent(csrf) };
      ${body ? 'headers["Content-Type"] = "application/json";' : ""}
      const response = await fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, credentials: "same-origin", headers${body ? `, body: JSON.stringify(${JSON.stringify(body)})` : ""} });
      const text = await response.text();
      let data = null; try { data = JSON.parse(text); } catch {}
      return { ok: response.ok, status: response.status, data: data && data.data !== undefined ? data.data : data, raw: text };
    })()`);
    if (!result.ok) throw new Error("HTTP " + result.status + " " + String(result.raw || "").slice(0, 300));
    if (result.data && result.data.code && result.data.code !== 0) throw new Error("API " + result.data.code + " " + (result.data.message || ""));
    return result.data;
  };

  await cdp.send("Page.navigate", { url: BASE + "/login.html" }, sessionId);
  await waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
  await evaluate(`(() => {
    const set = (id, value) => {
      const element = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    };
    set("uName", ${JSON.stringify(USER)}); set("uPass", ${JSON.stringify(PASS)});
    document.getElementById("btnLogin").click(); return true;
  })()`);
  await waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成", 15000);
  await evaluate(`import("./js/core/api.js").then(({API}) => API.post("/api/workspaces/${WS}/select", {})).then(() => true)`);
  await cdp.send("Page.navigate", { url: BASE + "/" }, sessionId);
  await waitFor(`import("./js/core/state.js").then(({rt}) => rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded)`, "空间初始化", 25000);

  const bootstrap = await pageApi("GET", "api/ai/assistant/bootstrap?workspace=" + encodeURIComponent(WS));
  const projects = Array.isArray(bootstrap.projects) ? bootstrap.projects : [];
  const project = projects.find(item => item.writable !== false) || projects[0];
  if (!project) throw new Error("评测空间没有可见项目");
  const variables = { project: project.name || project.id, projectId: project.id };
  const expand = value => String(value || "").replace(/\{\{(\w+)\}\}/g, (_, key) => variables[key] == null ? "" : variables[key]);

  console.log("AI Agent 真实模型评测\n  地址：" + BASE + "  空间：" + WS + "  用例：" + selected.length + "  并发：" + CONCURRENCY);
  const results = [];
  let cursor = 0;
  async function worker() {
    while (cursor < selected.length) {
      const testCase = selected[cursor++];
      const started = Date.now();
      try {
        const context = testCase.context ? Object.fromEntries(Object.entries(testCase.context).map(([key, value]) => [key, expand(value)])) : undefined;
        const response = await pageApi("POST", "api/ai/assistant/chat?workspace=" + encodeURIComponent(WS), {
          messages: [{ role: "user", content: expand(testCase.prompt) }], context
        });
        const errors = validateCase(testCase, response);
        results.push({ id: testCase.id, category: testCase.category, critical: !!testCase.expect.critical, passed: errors.length === 0, errors,
          intent: response.intent, queryType: response.queryType || "", requestId: response.requestId || "", elapsedMs: Date.now() - started,
          usage: response.usage || null });
        console.log((errors.length ? "  FAIL " : "  PASS ") + testCase.id + " · " + response.intent + (errors.length ? " · " + errors.join("；") : ""));
      } catch (error) {
        results.push({ id: testCase.id, category: testCase.category, critical: !!testCase.expect.critical, passed: false, errors: [error.message], elapsedMs: Date.now() - started });
        console.log("  FAIL " + testCase.id + " · " + error.message);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  results.sort((a, b) => a.id.localeCompare(b.id));
  const passed = results.filter(result => result.passed).length;
  const criticalFailed = results.filter(result => result.critical && !result.passed);
  const passRate = passed / results.length;
  const totalTokens = results.reduce((sum, result) => sum + Number(result.usage && result.usage.totalTokens || 0), 0);
  const report = { base: BASE, workspace: WS, project: project.name || project.id, generatedAt: new Date().toISOString(), passRate, passed, total: results.length,
    criticalFailed: criticalFailed.length, totalTokens, minPassRate: MIN_PASS_RATE, results };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n");
  console.log("\n结果：" + passed + "/" + results.length + " 通过（" + (passRate * 100).toFixed(1) + "%），关键失败 " + criticalFailed.length + "，tokens " + totalTokens + "\n报告：" + OUT);
  if (criticalFailed.length || passRate + 1e-9 < MIN_PASS_RATE) process.exitCode = 1;
} finally {
  if (cdp) try { cdp.ws.close(); } catch {}
  proc.kill("SIGTERM");
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
