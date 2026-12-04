/* AI 能力全量回归（真实模型，走本机后端 API）
 *
 * 覆盖 AiCapabilityRegistry 中登记的全部能力 + 配置连通性 + 能力视图 + 助手流式对话。
 * 只调用「生成 / 预览 / 建议」接口，不调用 apply（不落库），可反复执行。
 *
 * 用法：
 *   E2E_USER=admin E2E_PASS=admin123 E2E_WS=SXk01 \
 *   AI_REG_DOC=Dmwivc6mu59w3o3sj \
 *   AI_REG_PROJECT=Rmwe9xdrroxtb4ns3 \
 *   AI_REG_DEMAND=Dmwk0gg3rwq9f4c1a \
 *   AI_REG_VERSION=Vmwkdzu9q7a4dlyka \
 *   AI_REG_PLAN=RPmx00nsdhwn3xmpuj \
 *   AI_REG_TASK=Kmwiuxbryloazwse7,Kmwiv4foc5wvs2h4r \
 *   node tools/e2e/ai-full-regression.mjs
 *
 * 可选：E2E_BASE（默认 8081 前端反代）、AI_REG_OUT（报告路径）。
 * 账号需已配好可用的 AI Key；脚本不写 Key。
 */

import fs from "node:fs";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8080/hourglass").replace(/\/+$/, "");
const USER = process.env.E2E_USER || "admin";
const PASS = process.env.E2E_PASS || "admin123";
const WS = process.env.E2E_WS || "SXk01";
const PROJECT = process.env.AI_REG_PROJECT || "Rmwe9xdrroxtb4ns3";
const DOC = process.env.AI_REG_DOC || "Dmwivc6mu59w3o3sj";
const DEMAND = process.env.AI_REG_DEMAND || "Dmwk0gg3rwq9f4c1a";
const VERSION = process.env.AI_REG_VERSION || "Vmwkdzu9q7a4dlyka";
const PLAN = process.env.AI_REG_PLAN || "RPmx00nsdhwn3xmpuj";
/* 默认取与 DEMAND 同项目（沙漏）且未关联需求的工作项：治理归因需要有同项目候选需求 */
const TASKS = (process.env.AI_REG_TASK || "Kmwea4f5z8ucnqbdz,Kmwephwowx641j67r")
  .split(",").map(s => s.trim()).filter(Boolean);
const OUT = process.env.AI_REG_OUT || path.join("/tmp", "ai-full-regression-" + Date.now() + ".json");
const ONLY = process.env.AI_REG_ONLY ? new Set(process.env.AI_REG_ONLY.split(",")) : null;

const jar = new Map();
function cookieHeader() {
  return [...jar.entries()].map(([k, v]) => k + "=" + v).join("; ");
}
function absorb(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const line of raw) {
    const [pair] = line.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
  }
}
function xsrf() {
  return jar.get("XSRF-TOKEN") || "";
}

async function http(method, url, body, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (jar.size) headers.Cookie = cookieHeader();
  if (body !== undefined && !(body instanceof URLSearchParams)) headers["Content-Type"] = "application/json";
  if (method !== "GET" && !opts.noCsrf) headers["X-XSRF-TOKEN"] = xsrf();
  const res = await fetch(BASE + url, {
    method,
    headers,
    body: body === undefined ? undefined : (body instanceof URLSearchParams ? body : JSON.stringify(body)),
    redirect: "manual",
  });
  absorb(res);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* SSE 等非 JSON */ }
  return { status: res.status, text, json, headers: res.headers };
}

async function login() {
  await http("GET", "/login.html").catch(() => {});
  const form = new URLSearchParams({ username: USER, password: PASS });
  const r = await http("POST", "/api/auth/login", form);
  if (!r.json || r.json.code !== 0) throw new Error("登录失败：" + (r.json ? r.json.message : r.status));
}

function q(params) {
  const sp = new URLSearchParams({ workspace: WS });
  for (const [k, v] of Object.entries(params || {})) if (v != null && v !== "") sp.set(k, String(v));
  return "?" + sp.toString();
}

async function api(method, url, body) {
  const t0 = Date.now();
  const r = await http(method, url, body);
  const ms = Date.now() - t0;
  if (!r.json) return { ok: false, ms, error: "非 JSON 响应（HTTP " + r.status + "）：" + r.text.slice(0, 160) };
  if (r.json.code !== 0) return { ok: false, ms, error: r.json.message || ("code=" + r.json.code) };
  return { ok: true, ms, data: r.json.data };
}

/* ---------------- 结果与校验 ---------------- */

const results = [];
function record(name, group, r, validate, opts = {}) {
  let pass = r.ok;
  let detail = r.ok ? "" : r.error;
  if (pass && validate) {
    const err = validate(r.data);
    if (err) { pass = false; detail = err; }
  }
  if (!pass && opts.allowBusiness && /没有(任何)?工作记录|没有素材|暂无|未配置|不适用/.test(String(detail))) {
    results.push({ name, group, result: "skip", ms: r.ms, detail });
    return;
  }
  results.push({ name, group, result: pass ? "pass" : "fail", ms: r.ms, detail });
  const icon = pass ? "PASS" : (results[results.length - 1].result === "skip" ? "SKIP" : "FAIL");
  console.log(`[${icon}] ${name}  ${r.ms}ms${detail ? "  " + detail : ""}`);
}

const nonEmpty = (v, label) => (v == null || String(v).trim() === "") ? `${label} 为空` : null;
const need = (data, keys) => {
  if (!data || typeof data !== "object") return "data 为空";
  for (const k of keys) {
    if (data[k] == null || (typeof data[k] === "string" && !data[k].trim())) return `缺少字段 ${k}`;
  }
  return null;
};
const needArr = (data, k, min = 1) => {
  const err = need(data, [k]);
  if (err) return err;
  return Array.isArray(data[k]) && data[k].length >= min ? null : `${k} 少于 ${min} 条`;
};

/* ---------------- 用例 ---------------- */

const selectionText = "登录后进入资金管理页面，选择日期区间，点击查询按钮，页面展示资金明细列表。";

async function runCases() {
  const cases = [];

  cases.push({
    name: "reqdoc.split 拆成工作项", group: "文档",
    run: () => api("POST", "/api/ai/reqdoc/" + DOC + "/split" + q({ maxTasks: 6 })),
    validate: d => needArr(d, "tasks"),
  });
  cases.push({
    name: "reqdoc.audit 检查完成度", group: "文档",
    run: () => api("POST", "/api/ai/reqdoc/" + DOC + "/audit" + q()),
    validate: d => need(d, ["verdict", "summary"]) || (Array.isArray(d.points) ? null : "points 不是数组"),
  });
  cases.push({
    name: "reqdoc.summary 生成摘要", group: "文档",
    run: () => api("POST", "/api/ai/reqdoc/" + DOC + "/summary" + q()),
    validate: d => nonEmpty(d.summary, "summary"),
  });
  cases.push({
    name: "reqdoc.ask 提问文档", group: "文档",
    run: () => api("POST", "/api/ai/reqdoc/" + DOC + "/ask" + q(), { question: "这个流程的发起条件是什么？" }),
    validate: d => nonEmpty(d.answer, "answer"),
  });
  cases.push({
    name: "reqdoc.selection 选区改写", group: "文档",
    run: () => api("POST", "/api/ai/reqdoc/" + DOC + "/selection" + q(),
      { action: "polish", selection: selectionText }),
    validate: d => nonEmpty(d.text, "text"),
  });
  cases.push({
    name: "reqdoc.selection_tasks 选区提工作项", group: "文档",
    run: () => api("POST", "/api/ai/reqdoc/" + DOC + "/selection/tasks" + q(),
      { action: "to_task", selection: selectionText }),
    validate: d => needArr(d, "tasks"),
  });
  cases.push({
    name: "reqdoc.toc 整理目录", group: "文档",
    run: () => api("POST", "/api/ai/reqdoc/" + DOC + "/toc" + q()),
    /* 模型可以判断「原样也合法」，ops 为空是允许的，只要返回了可对照的章节树 */
    validate: d => needArr(d, "before"),
  });
  cases.push({
    name: "reqdoc.refresh 修订过时内容", group: "文档",
    run: () => api("POST", "/api/ai/reqdoc/" + DOC + "/refresh" + q()),
    validate: d => need(d, ["docId", "title"]),
    allowBusiness: true,
  });
  cases.push({
    name: "reqdoc.testcases 生成测试用例", group: "文档",
    run: () => api("POST", "/api/ai/testcases/generate" + q(), { source: "doc", sourceId: DOC }),
    validate: d => needArr(d, "cases"),
  });
  cases.push({
    name: "reqdoc.compose 工作项整理成文档", group: "工作项",
    run: () => api("POST", "/api/ai/tasks/doc-draft" + q(), { taskIds: TASKS }),
    validate: d => nonEmpty(d.content, "content"),
  });
  cases.push({
    name: "demand.split 需求拆成工作项", group: "需求",
    run: () => api("POST", "/api/ai/demands/" + DEMAND + "/split" + q({ maxTasks: 6 })),
    validate: d => needArr(d, "tasks"),
  });
  cases.push({
    name: "demand.prd 生成需求文档", group: "需求",
    run: () => api("POST", "/api/ai/demands/" + DEMAND + "/prd" + q(), {}),
    validate: d => nonEmpty(d.content, "content"),
  });
  cases.push({
    name: "demand.intent 一句话填需求", group: "需求",
    run: () => api("POST", "/api/ai/drafts/demand-intent" + q(),
      { projectId: PROJECT, text: "支持按客户维度导出资金流水，需要包含日期筛选和汇总金额" }),
    validate: d => nonEmpty(d.title, "title"),
  });
  cases.push({
    name: "task.intent 一句话填工作项", group: "工作项",
    run: () => api("POST", "/api/ai/drafts/task-intent" + q(),
      { projectId: PROJECT, text: "周五前把登录页的验证码改成滑块验证" }),
    validate: d => nonEmpty(d.title, "title"),
  });
  cases.push({
    name: "doc.intent 一句话新建文档", group: "文档",
    run: () => api("POST", "/api/ai/drafts/doc-intent" + q(),
      { projectId: PROJECT, text: "新建一篇资金流水导出的操作手册，研发和测试可见" }),
    validate: d => nonEmpty(d.title, "title"),
  });
  cases.push({
    name: "version.intent 一句话新建版本", group: "版本",
    run: () => api("POST", "/api/ai/drafts/version-intent" + q(),
      { projectId: PROJECT, text: "下个版本 V1.3，主要做资金流水导出和性能优化，12 月 20 日发布" }),
    validate: d => nonEmpty(d.name, "name"),
  });
  cases.push({
    name: "version.desc 改写版本说明", group: "版本",
    run: () => api("POST", "/api/ai/drafts/version-desc" + q(),
      { projectId: PROJECT, name: "V1.3", action: "polish", current: "新增资金流水导出,优化查询性能" }),
    validate: d => nonEmpty(d.description, "description"),
  });
  cases.push({
    name: "case.intent 一句话新建用例", group: "测试",
    run: () => api("POST", "/api/ai/drafts/case-intent" + q(),
      { projectId: PROJECT, text: "验证资金流水导出支持按日期区间筛选，导出文件为 Excel" }),
    validate: d => nonEmpty(d.title, "title"),
  });
  cases.push({
    name: "case.steps 生成执行步骤", group: "测试",
    run: () => api("POST", "/api/ai/drafts/case-steps" + q(),
      { projectId: PROJECT, title: "资金流水导出", precondition: "已登录且有资金查询权限", count: 5 }),
    validate: d => needArr(d, "steps"),
  });
  cases.push({
    name: "field.acceptance 验收标准草稿", group: "字段",
    run: () => api("POST", "/api/ai/drafts/acceptance" + q(),
      { projectId: PROJECT, title: "支持资金流水导出", description: "按日期区间筛选后导出 Excel" }),
    validate: d => needArr(d, "items"),
  });
  cases.push({
    name: "field.task_done 完成标准草稿", group: "字段",
    run: () => api("POST", "/api/ai/drafts/task-done" + q(),
      { projectId: PROJECT, title: "接入导出接口", description: "前端对接后端导出接口并处理超时" }),
    validate: d => needArr(d, "items"),
  });
  cases.push({
    name: "field.form_draft AI 补全表单", group: "字段",
    run: () => api("POST", "/api/ai/drafts/form" + q(),
      { projectId: PROJECT, entityType: "task", title: "接入导出接口" }),
    validate: d => nonEmpty(d.description, "description") || nonEmpty(d.completion, "completion"),
  });
  cases.push({
    name: "release.summary 版本发布说明", group: "发布",
    run: () => api("POST", "/api/ai/release-summary" + q(),
      { scopeType: "version", scopeId: VERSION }),
    validate: d => nonEmpty(d.markdown, "markdown"),
  });
  cases.push({
    name: "release.summary 计划发布说明", group: "发布",
    run: () => api("POST", "/api/ai/release-summary" + q(),
      { scopeType: "plan", scopeId: PLAN }),
    validate: d => nonEmpty(d.markdown, "markdown"),
    allowBusiness: true,
  });
  cases.push({
    name: "release.fix 修正发布表单", group: "发布",
    run: () => api("POST", "/api/ai/release-fix" + q(),
      { projectId: PROJECT, mode: "record", versionName: "V1.2", error: "发布环境未选择，且版本名称与所属项目不匹配" }),
    validate: d => (Array.isArray(d.changes) && d.changes.length ? null : "changes 为空"),
  });
  cases.push({
    name: "report.weekly 润色周报", group: "报表",
    run: () => api("POST", "/api/ai/review/polish" + q(), { weekOffset: -1 }),
    validate: d => nonEmpty(d.report, "report"),
    allowBusiness: true,
  });
  cases.push({
    name: "report.team_draft 起草周回顾", group: "报表",
    run: () => api("POST", "/api/ai/review/team-draft" + q(), { weekOffset: -1 }),
    validate: d => nonEmpty(d.summary, "summary") || nonEmpty(d.nextFocus, "nextFocus"),
    allowBusiness: true,
  });
  const today = new Date();
  const from = new Date(today.getTime() - 29 * 86400000);
  const iso = d => d.toISOString().slice(0, 10);
  cases.push({
    name: "report.investment 投入总结", group: "报表",
    run: () => api("POST", "/api/ai/investment/summary" + q(), { from: iso(from), to: iso(today) }),
    validate: d => nonEmpty(d.report, "report"),
    allowBusiness: true,
  });
  cases.push({
    name: "report.portfolio 组合分析", group: "报表",
    run: () => api("POST", "/api/ai/portfolio/summary" + q(), {}),
    validate: d => nonEmpty(d.report, "report"),
    allowBusiness: true,
  });
  cases.push({
    name: "governance.attribute 关联归因建议", group: "治理",
    run: () => api("POST", "/api/governance/suggest" + q(),
      { taskIds: TASKS }),
    validate: d => (Array.isArray(d.items) ? (d.items.length ? null : "items 为空") : null),
    allowBusiness: true,
  });
  cases.push({
    name: "describe.continue 描述续写", group: "字段",
    run: () => api("POST", "/api/ai/describe/continue" + q(),
      { kind: "task", id: TASKS[0], field: "description", before: "点击导出按钮后，系统需要" }),
    validate: d => (d.degraded ? "静默降级，未返回续写" : null),
    allowBusiness: false,
  });

  for (const c of cases) {
    if (ONLY && !ONLY.has(c.name)) continue;
    let r;
    try { r = await c.run(); } catch (e) { r = { ok: false, ms: 0, error: String(e.message || e) }; }
    record(c.name, c.group, r, c.validate, { allowBusiness: c.allowBusiness });
    await new Promise(res => setTimeout(res, 300));
  }
}

async function runAssistant() {
  if (ONLY && !ONLY.has("assistant.chat 流式问答")) return;
  const t0 = Date.now();
  const res = await fetch(BASE + "/api/ai/assistant/chat/stream" + q(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader(),
      "X-XSRF-TOKEN": xsrf(),
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      messages: [{ role: "user", content: "这个项目现在还有哪些没完成的工作项？" }],
      context: { projectId: PROJECT, view: "tasks" },
    }),
  });
  const text = await res.text();
  const ms = Date.now() - t0;
  const events = [...text.matchAll(/^event:(.+)$/gm)].map(m => m[1].trim());
  const finalLine = [...text.matchAll(/^data:(.*)$/gm)]
    .map(m => m[1].trim()).filter(Boolean).reverse()
    .find(t => t.startsWith("{")) || "";
  let data = null;
  try { data = JSON.parse(finalLine); } catch { /* ignore */ }
  const fail = (msg) => results.push({ name: "assistant.chat 流式问答", group: "助手", result: "fail", ms, detail: msg });
  if (!res.ok) return fail("HTTP " + res.status);
  if (!events.includes("open")) return fail("缺少 open 事件");
  if (!events.includes("final")) return fail("缺少 final 事件");
  if (!data) return fail("final 不是 JSON：" + text.slice(0, 160));
  const err = need(data, ["intent", "answer"]);
  results.push({ name: "assistant.chat 流式问答", group: "助手", result: err ? "fail" : "pass", ms,
    detail: (err ? err : "") + " intent=" + data.intent });
  console.log(`[${err ? "FAIL" : "PASS"}] assistant.chat 流式问答  ${ms}ms intent=${data.intent}${err ? "  " + err : ""}`);
}

async function runMeta() {
  if (!ONLY || ONLY.has("config.test")) {
    const r = await api("POST", "/api/ai/config/test" + q());
    record("config.test 连通性", "配置", r, d => need(d, ["ok", "model", "reply"]));
  }
  if (!ONLY || ONLY.has("capabilities")) {
    const r = await api("GET", "/api/ai/capabilities" + q());
    record("capabilities 能力视图", "配置", r, d => {
      if (!Array.isArray(d.capabilities) || !d.capabilities.length) return "capabilities 为空";
      const bad = d.capabilities.filter(c => !c.id || typeof c.available !== "boolean");
      return bad.length ? "能力项缺少 id/available" : null;
    });
  }
  if (!ONLY || ONLY.has("bootstrap")) {
    const r = await api("GET", "/api/ai/assistant/bootstrap" + q());
    record("assistant.bootstrap 助手引导", "助手", r, d => need(d, ["suggestions"]));
  }
}

async function main() {
  await login();
  console.log("== 登录成功，开始 AI 全量回归 ==");
  await runMeta();
  await runCases();
  await runAssistant();

  const summary = results.reduce((m, r) => { m[r.result] = (m[r.result] || 0) + 1; return m; }, {});
  const total = results.length;
  console.log("\n== 汇总 ==");
  console.log(JSON.stringify(summary), "总计", total);
  const fails = results.filter(r => r.result === "fail");
  if (fails.length) {
    console.log("\n失败明细：");
    for (const f of fails) console.log("- " + f.name + "：" + f.detail);
  }
  fs.writeFileSync(OUT, JSON.stringify({ base: BASE, workspace: WS, at: new Date().toISOString(), summary, results }, null, 2));
  console.log("\n报告：" + OUT);
  if (fails.length) process.exitCode = 1;
}

main().catch(e => { console.error("回归脚本异常：" + (e.stack || e)); process.exit(2); });
