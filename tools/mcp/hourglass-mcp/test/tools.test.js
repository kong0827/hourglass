import assert from "node:assert/strict";
import test from "node:test";

import { TOOL_SPECS, findTool, runTool } from "../src/tools.js";
import { ToolError } from "../src/hourglass.js";

test("工具清单：63 个、名称唯一、schema 为 object", () => {
  assert.equal(TOOL_SPECS.length, 63);
  const names = TOOL_SPECS.map((spec) => spec.name);
  assert.equal(new Set(names).size, names.length);
  for (const spec of TOOL_SPECS) {
    assert.equal(spec.inputSchema.type, "object");
    assert.ok(spec.description.length > 10);
  }
});

test("除全局查询外都必须显式传 workspaceId", () => {
  const globals = new Set(["list_workspaces", "my_tasks", "read_api", "list_notifications"]);
  for (const spec of TOOL_SPECS) {
    if (globals.has(spec.name)) {
      continue;
    }
    assert.equal(spec.inputSchema.required[0], "workspaceId", spec.name);
    assert.throws(() => spec.build({}), ToolError, spec.name);
  }
});

test("read_api 只放行 GET 白名单路径并强制空间", () => {
  const read = findTool("read_api");
  assert.deepEqual(read.build({ path: "/api/tasks/T1/comments", workspaceId: "W1", limit: 20 }), {
    path: "/api/tasks/T1/comments",
    query: { workspace: "W1", limit: 20 }
  });
  assert.deepEqual(read.build({ path: "/api/notifications" }).query, {});
  assert.deepEqual(read.build({ path: "/api/workspaces/W1/members" }).query, {});
  assert.throws(() => read.build({ path: "/api/test-plans" }), /需要 workspaceId/);
  assert.throws(() => read.build({ path: "/api/admin/users", workspaceId: "W1" }), /不对外开放/);
  assert.throws(() => read.build({ path: "/api/ai/chat", workspaceId: "W1" }), /不对外开放/);
  assert.throws(() => read.build({ path: "/api/test-cases/export.csv", workspaceId: "W1" }), /不对外开放/);
  assert.throws(() => read.build({ path: "/api/tasks/list?q=x", workspaceId: "W1" }), /不能带查询串|必须以/);
  const query = read.build({
    path: "/api/tasks/list",
    workspaceId: "W1",
    query: { tags: ["a", "b"], open: true, n: 2 }
  }).query;
  assert.equal(query.tags, "a,b");
  assert.equal(query.open, "true");
  assert.equal(query.n, "2");
  assert.throws(
    () => read.build({ path: "/api/tasks/list", workspaceId: "W1", query: { workspace: "W2" } }),
    /workspaceId/
  );
});

test("模块查询工具映射", () => {
  assert.deepEqual(findTool("list_test_plans").build({ workspaceId: "W1", projectId: "P1" }).query, {
    workspace: "W1",
    reqId: "P1",
    offset: 0,
    limit: 100
  });
  assert.equal(
    findTool("get_test_plan").build({ workspaceId: "W1", testPlanId: "TP/1" }).path,
    "/api/test-plans/TP%2F1"
  );
  assert.equal(findTool("list_members").build({ workspaceId: "W1" }).path, "/api/workspaces/W1/members");
  assert.deepEqual(findTool("list_release_plans").build({ workspaceId: "W1", projectId: "P1" }).query, {
    workspace: "W1",
    project: "P1"
  });
});

test("workspaceId 映射为 workspace，limit 封顶 100、offset 不为负", () => {
  const tasks = findTool("query_tasks").build({
    workspaceId: "W1",
    limit: 500,
    offset: -3,
    open: true,
    q: "登录",
    unknown: "ignored"
  });
  assert.equal(tasks.path, "/api/tasks/list");
  assert.deepEqual(tasks.query, {
    workspace: "W1",
    q: "登录",
    open: true,
    offset: 0,
    limit: 100
  });
});

test("项目 ID 映射到 reqId，路径参数做 URL 编码", () => {
  assert.deepEqual(findTool("list_versions").build({ workspaceId: "W1", projectId: "P/1" }).query, {
    workspace: "W1",
    reqId: "P/1"
  });
  assert.equal(findTool("get_task").build({ workspaceId: "W1", taskId: "T 1" }).path, "/api/task/T%201");
  assert.equal(findTool("get_doc").build({ workspaceId: "W1", docId: "D1" }).path, "/api/req-docs/D1");
  assert.throws(() => findTool("get_doc").build({ workspaceId: "W1" }), /缺少必填参数 docId/);
});

test("runTool 用后端 data 的 JSON 文本返回", async () => {
  const client = {
    get: async (path, query) => ({ path, query, items: [{ id: "T1", title: "登录" }] })
  };
  const text = await runTool(findTool("query_tasks"), { workspaceId: "W1", limit: 1 }, client);
  const parsed = JSON.parse(text);
  assert.equal(parsed.path, "/api/tasks/list");
  assert.equal(parsed.query.workspace, "W1");
  assert.equal(parsed.query.limit, 1);
  assert.deepEqual(parsed.items, [{ id: "T1", title: "登录" }]);
});

test("写工具标 POST，请求体只带显式给出的字段", () => {
  const create = findTool("create_task");
  assert.equal(create.method, "POST");
  const request = create.build({ workspaceId: "W1", title: "登录页改版", priority: "P1", unknown: "ignored" });
  assert.equal(request.path, "/api/tasks");
  assert.deepEqual(request.query, { workspace: "W1" });
  assert.equal(request.body.title, "登录页改版");
  assert.equal(request.body.priority, "P1");
  assert.equal(request.body.boardColumn, "backlog");
  assert.equal(request.body.description, undefined);
  assert.equal(request.body.unknown, undefined);
  assert.throws(() => create.build({ workspaceId: "W1" }), /缺少必填参数 title/);

  const move = findTool("move_task").build({ workspaceId: "W1", taskId: "T/1", column: "doing", reason: "开始" });
  assert.equal(move.path, "/api/tasks/T%2F1/move");
  assert.deepEqual(move.body, { column: "doing", reason: "开始", force: false, autoTimer: true, autoResume: true });

  const demand = findTool("create_demand").build({ workspaceId: "W1", title: "对账", projectId: "P1" });
  assert.equal(demand.path, "/api/demands");
  assert.deepEqual(demand.body, { reqId: "P1", title: "对账" });
});

test("runTool 对写工具走 post；排期动作先读 revision", async () => {
  const calls = [];
  const client = {
    get: async (path, query) => {
      calls.push(["GET", path, query]);
      return { id: "D1", revision: 7 };
    },
    post: async (path, query, body) => {
      calls.push(["POST", path, query, body]);
      return { id: "D1", status: "plan" };
    }
  };

  const planned = JSON.parse(await runTool(findTool("update_demand"),
    { workspaceId: "W1", demandId: "D1", action: "plan" }, client));
  assert.equal(planned.status, "plan");
  assert.deepEqual(calls[0], ["GET", "/api/demands/D1", { workspace: "W1" }]);
  assert.deepEqual(calls[1], ["POST", "/api/demands/D1/plan", { workspace: "W1" }, { revision: 7 }]);

  calls.length = 0;
  await runTool(findTool("update_demand"),
    { workspaceId: "W1", demandId: "D1", action: "pass", note: "通过" }, client);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ["POST", "/api/demands/D1/pass", { workspace: "W1" }, { note: "通过" }]);

  calls.length = 0;
  await runTool(findTool("create_task"), { workspaceId: "W1", title: "登录页改版" }, client);
  assert.equal(calls[0][0], "POST");
  assert.equal(calls[0][1], "/api/tasks");
  assert.equal(calls[0][3].title, "登录页改版");
});
test("update_task 先读后合并，PUT 带 oldUpdatedAt 并保留未改字段", async () => {
  const calls = [];
  const client = {
    get: async (path, query) => {
      calls.push(["GET", path, query]);
      return { id: "T1", title: "旧标题", description: "旧描述", priority: "P2", owner: "小明", updatedAt: "2026-12-12T09:00:00" };
    },
    put: async (path, query, body) => {
      calls.push(["PUT", path, query, body]);
      return { id: "T1", title: body.title };
    }
  };

  await runTool(findTool("update_task"),
    { workspaceId: "W1", taskId: "T1", title: "新标题", ownerUserId: "U2" }, client);

  assert.deepEqual(calls[0], ["GET", "/api/task/T1", { workspace: "W1" }]);
  assert.equal(calls[1][0], "PUT");
  assert.equal(calls[1][1], "/api/tasks/T1");
  assert.equal(calls[1][3].title, "新标题");
  assert.equal(calls[1][3].description, "旧描述");
  assert.equal(calls[1][3].priority, "P2");
  assert.equal(calls[1][3].owner, "小明");
  assert.equal(calls[1][3].ownerUserId, "U2");
  assert.equal(calls[1][3].oldUpdatedAt, "2026-12-12T09:00:00");
});

test("update_demand_fields 合并 revision 后 PUT", async () => {
  const calls = [];
  const client = {
    get: async () => ({ id: "D1", reqId: "P1", title: "对账", revision: 4 }),
    put: async (path, query, body) => {
      calls.push(["PUT", path, query, body]);
      return body;
    }
  };

  await runTool(findTool("update_demand_fields"),
    { workspaceId: "W1", demandId: "D1", title: "对账 v2", wsjfEffort: 3 }, client);

  assert.equal(calls[0][1], "/api/demands/D1");
  assert.equal(calls[0][3].title, "对账 v2");
  assert.equal(calls[0][3].reqId, "P1");
  assert.equal(calls[0][3].wsjfEffort, 3);
  assert.equal(calls[0][3].revision, 4);
});

test("update_doc 合并正文与状态，sheet 取工作簿快照", async () => {
  const calls = [];
  const client = {
    get: async () => ({
      id: "R1", reqId: "P1", title: "方案", format: "sheet", status: "active",
      visibility: "team", memberIds: ["U1"], sheetContent: "{\"sheet\":1}", updatedAt: "2026-12-12T08:00:00"
    }),
    put: async (path, query, body) => {
      calls.push(["PUT", path, query, body]);
      return body;
    }
  };

  await runTool(findTool("update_doc"), { workspaceId: "W1", docId: "R1", title: "方案 v2" }, client);

  assert.equal(calls[0][3].title, "方案 v2");
  assert.equal(calls[0][3].status, "active");
  assert.equal(calls[0][3].content, "{\"sheet\":1}");
  assert.deepEqual(calls[0][3].memberIds, ["U1"]);
  assert.equal(calls[0][3].updatedAt, "2026-12-12T08:00:00");
});

test("测试计划状态走 PUT 查询参数", async () => {
  const client = {
    put: async (path, query) => ({ path, query })
  };
  const result = JSON.parse(await runTool(findTool("set_test_plan_status"),
    { workspaceId: "W1", testPlanId: "TP1", status: "done", reason: "完成" }, client));
  assert.equal(result.path, "/api/test-plans/TP1/status");
  assert.deepEqual(result.query, { workspace: "W1", status: "done", reason: "完成" });
});

test("save_subtask / save_risk / set_reminder / save_category 按新建或编辑切换方法", () => {
  const createSub = findTool("save_subtask").build({ workspaceId: "W1", taskId: "T1", title: "检查" });
  assert.equal(createSub.method, undefined);
  assert.equal(createSub.path, "/api/tasks/T1/subtasks");
  const editSub = findTool("save_subtask").build({ workspaceId: "W1", subtaskId: "S1", title: "检查", done: true });
  assert.equal(editSub.method, "PUT");
  assert.equal(editSub.path, "/api/subtasks/S1");

  const createRisk = findTool("save_risk").build({
    workspaceId: "W1", projectId: "P1", title: "风险", probability: "high", impact: "medium"
  });
  assert.equal(createRisk.method, undefined);
  assert.equal(createRisk.path, "/api/project-risks");
  assert.equal(findTool("save_risk").build({ workspaceId: "W1", riskId: "K1" }).method, "PUT");

  assert.equal(findTool("set_reminder").build({ workspaceId: "W1", fireAt: "2026-12-12T09:00:00" }).path, "/api/reminders");
  assert.equal(findTool("set_reminder").build({ workspaceId: "W1", reminderId: "M1" }).method, "PATCH");

  const createCategory = findTool("save_category").build({ workspaceId: "W1", projectId: "P1", name: "登录" });
  assert.deepEqual(createCategory.query, { workspace: "W1", project: "P1" });
  const editCategory = findTool("save_category").build({ workspaceId: "W1", categoryId: "G1", name: "登录" });
  assert.equal(editCategory.method, "PUT");
  assert.deepEqual(editCategory.query, { workspace: "W1" });
  assert.throws(() => findTool("save_category").build({ workspaceId: "W1", name: "登录" }), /projectId/);
});

test("save_risk 编辑先读 revision，set_reminder 编辑走 PATCH", async () => {
  const calls = [];
  const client = {
    get: async (path, query) => {
      calls.push(["GET", path, query]);
      return { id: "K1", reqId: "P1", title: "风险", probability: "low", impact: "low", status: "open", revision: 2 };
    },
    put: async (path, query, body) => {
      calls.push(["PUT", path, query, body]);
      return body;
    },
    patch: async (path, query, body) => {
      calls.push(["PATCH", path, query, body]);
      return body;
    }
  };

  await runTool(findTool("save_risk"), { workspaceId: "W1", riskId: "K1", probability: "high" }, client);
  assert.deepEqual(calls[0], ["GET", "/api/project-risks/K1", { workspace: "W1" }]);
  assert.equal(calls[1][0], "PUT");
  assert.equal(calls[1][3].probability, "high");
  assert.equal(calls[1][3].title, "风险");
  assert.equal(calls[1][3].revision, 2);

  calls.length = 0;
  await runTool(findTool("set_reminder"),
    { workspaceId: "W1", reminderId: "M1", fireAt: "2026-12-12T10:00:00" }, client);
  assert.deepEqual(calls[0], ["PATCH", "/api/reminders/M1", { workspace: "W1" }, { fireAt: "2026-12-12T10:00:00" }]);
});
