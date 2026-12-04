/* AI 助手真实模型评测（API 版，不依赖 Chrome）
 *
 * 与 ai-agent-eval.mjs 共用 ai-agent-eval-cases.json 与判定规则，直接调用
 * /api/ai/assistant/chat，适合本机 / CI 无浏览器环境。
 *
 * 用法：
 *   E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
 *   node tools/e2e/ai-agent-eval-api.mjs
 *
 * 可选：E2E_BASE、AI_EVAL_CASE（逗号分隔用例 id）、AI_EVAL_CATEGORY、
 *       AI_EVAL_CONCURRENCY（1–3）、AI_EVAL_MIN_PASS_RATE（默认 0.9）、AI_EVAL_OUT。
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8080/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const CONCURRENCY = Math.max(1, Math.min(3, Number(process.env.AI_EVAL_CONCURRENCY || 1)));
const MIN_PASS_RATE = Number(process.env.AI_EVAL_MIN_PASS_RATE || 0.9);
const OUT = process.env.AI_EVAL_OUT || path.join("/tmp", "ai-agent-eval-api-" + Date.now() + ".json");
const CASES = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/e2e/ai-agent-eval-cases.json"), "utf8"));

const ALLOWED_ACTIONS = new Set(["create_task", "create_demand", "demand_action", "move_task", "update_task", "query"]);
const ALLOWED_INTENTS = new Set(["answer", "query", "create_task", "create_demand", "demand_action", "move_task", "update_task", "plan", "capability", "clarify", "navigate"]);

const jar = new Map();
const cookie = () => [...jar].map(([k, v]) => k + "=" + v).join("; ");
const xsrf = () => jar.get("XSRF-TOKEN") || "";
function absorb(res) {
  for (const line of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
    const [pair] = line.split(";");
    const i = pair.indexOf("=");
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}
async function call(method, url, body) {
  const headers = {};
  if (jar.size) headers.Cookie = cookie();
  if (method !== "GET") headers["X-XSRF-TOKEN"] = xsrf();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + url, {
    method, headers, redirect: "manual",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  absorb(res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, text, json };
}

async function login() {
  await call("GET", "/login.html").catch(() => {});
  const form = new URLSearchParams({ username: USER, password: PASS });
  const res = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie(), "X-XSRF-TOKEN": xsrf() },
    body: form, redirect: "manual",
  });
  absorb(res);
  const json = JSON.parse(await res.text());
  if (json.code !== 0) throw new Error("登录失败：" + json.message);
}

const expectedIntents = expect => Array.isArray(expect.intent) ? expect.intent : [expect.intent];
const valueMatches = (actual, expected) => actual != null &&
  String(expected).split("|").some(choice => String(actual) === choice);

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
  if (!expectedIntents(expect).includes(response.intent)) {
    errors.push("intent=" + response.intent + "，期望 " + expectedIntents(expect).join("|"));
  }
  if (expect.forbidDraft && response.draft) errors.push("不应下发 draft");
  if (expect.forbidPlan && response.plan) errors.push("不应下发 plan");
  if (expect.queryType && response.queryType !== expect.queryType) {
    errors.push("queryType=" + response.queryType + "，期望 " + expect.queryType);
  }
  if (expect.draftAction && (!response.draft || response.draft.action !== expect.draftAction)) {
    errors.push("draft.action=" + (response.draft && response.draft.action) + "，期望 " + expect.draftAction);
  }
  if (expect.draftContains && response.draft) {
    for (const [field, wanted] of Object.entries(expect.draftContains)) {
      /* 标题是「包含」语义（模型会补动词/修饰），枚举字段（priority/itemType）仍要求精确命中 */
      const actual = response.draft[field];
      const ok = field === "title" ? String(actual || "").includes(String(wanted)) : valueMatches(actual, wanted);
      if (!ok) errors.push("draft." + field + "=" + actual + "，期望 " + wanted);
    }
  }
  if (expect.planActions) {
    const actual = response.plan && Array.isArray(response.plan.steps) ? response.plan.steps.map(s => s.action) : [];
    if (JSON.stringify(actual) !== JSON.stringify(expect.planActions)) {
      errors.push("plan 动作为 " + JSON.stringify(actual) + "，期望 " + JSON.stringify(expect.planActions));
    }
  }
  if (expect.answerContains) {
    const answer = String(response.answer || "").toLowerCase();
    for (const text of expect.answerContains) if (!answer.includes(String(text).toLowerCase())) errors.push("answer 缺少「" + text + "」");
  }
  if (response.intent === (response.draft && response.draft.action) && !response.requestId) errors.push("可确认草稿缺少 requestId");
  return errors;
}

async function main() {
  await login();
  const bootstrap = await call("GET", "/api/ai/assistant/bootstrap?workspace=" + encodeURIComponent(WS));
  if (!bootstrap.json || bootstrap.json.code !== 0) throw new Error("bootstrap 失败");
  const projects = bootstrap.json.data.projects || [];
  const project = projects.find(p => p.writable !== false) || projects[0];
  if (!project) throw new Error("空间没有可见项目");
  const variables = { project: project.name || project.id, projectId: project.id };
  const expand = value => String(value || "").replace(/\{\{(\w+)\}\}/g, (_, k) => variables[k] == null ? "" : variables[k]);

  const selected = CASES.filter(c => {
    const filter = process.env.AI_EVAL_CASE || "";
    const category = process.env.AI_EVAL_CATEGORY || "";
    return (!filter || filter.split(",").includes(c.id)) && (!category || category.split(",").includes(c.category));
  });
  if (!selected.length) throw new Error("没有匹配的评测用例");

  console.log("AI 助手真实模型评测（API）\n  地址：" + BASE + "  空间：" + WS + "  用例：" + selected.length + "  并发：" + CONCURRENCY);
  const results = [];
  let cursor = 0;
  async function worker() {
    while (cursor < selected.length) {
      const testCase = selected[cursor++];
      const started = Date.now();
      try {
        const context = testCase.context
          ? Object.fromEntries(Object.entries(testCase.context).map(([k, v]) => [k, expand(v)])) : undefined;
        const res = await call("POST", "/api/ai/assistant/chat?workspace=" + encodeURIComponent(WS), {
          messages: [{ role: "user", content: expand(testCase.prompt) }], context,
        });
        if (!res.json) throw new Error("非 JSON 响应 HTTP " + res.status);
        if (res.json.code !== 0) throw new Error("API " + res.json.code + " " + (res.json.message || ""));
        const response = res.json.data || {};
        const errors = validateCase(testCase, response);
        results.push({ id: testCase.id, category: testCase.category, critical: !!testCase.expect.critical,
          passed: errors.length === 0, errors, intent: response.intent, queryType: response.queryType || "",
          answer: response.answer || "", question: response.question || "", draft: response.draft || null,
          elapsedMs: Date.now() - started, usage: response.usage || null });
        console.log((errors.length ? "  FAIL " : "  PASS ") + testCase.id + " · " + response.intent +
          (errors.length ? " · " + errors.join("；") : ""));
      } catch (error) {
        results.push({ id: testCase.id, category: testCase.category, critical: !!testCase.expect.critical,
          passed: false, errors: [error.message], elapsedMs: Date.now() - started });
        console.log("  FAIL " + testCase.id + " · " + error.message);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  results.sort((a, b) => a.id.localeCompare(b.id));
  const passed = results.filter(r => r.passed).length;
  const criticalFailed = results.filter(r => r.critical && !r.passed);
  const passRate = passed / results.length;
  const totalTokens = results.reduce((sum, r) => sum + Number(r.usage && r.usage.totalTokens || 0), 0);
  const report = { base: BASE, workspace: WS, project: project.name || project.id, generatedAt: new Date().toISOString(),
    passRate, passed, total: results.length, criticalFailed: criticalFailed.length, totalTokens, results };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n");
  console.log("\n结果：" + passed + "/" + results.length + " 通过（" + (passRate * 100).toFixed(1) + "%），关键失败 " + criticalFailed.length + "，tokens " + totalTokens + "\n报告：" + OUT);
  if (criticalFailed.length || passRate + 1e-9 < MIN_PASS_RATE) process.exitCode = 1;
}

main().catch(e => { console.error("评测脚本异常：" + (e.stack || e)); process.exit(2); });
