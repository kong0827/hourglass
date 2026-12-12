import { ToolError } from "./hourglass.js";

const workspace = {
  type: "string",
  description: "空间 ID；先调 list_workspaces 取得，必须显式传"
};
const offset = { type: "integer", minimum: 0, description: "分页偏移，默认 0" };
const limit = { type: "integer", minimum: 1, maximum: 100, description: "每页条数 1–100，默认 100" };

function need(args, name, label) {
  const value = args[name];
  if (value === undefined || value === null || String(value).trim() === "") {
    throw new ToolError(`缺少必填参数 ${name}${label ? `（${label}）` : ""}`);
  }
  return String(value).trim();
}

function numberOf(value, fallback) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function page(args) {
  return {
    offset: Math.max(0, Math.trunc(numberOf(args.offset, 0))),
    limit: Math.min(100, Math.max(1, Math.trunc(numberOf(args.limit, 100))))
  };
}

/** 只把调用方明确给出的筛选项带进 query string */
function pick(args, mapping) {
  const query = {};
  for (const [argument, parameter] of Object.entries(mapping)) {
    const value = args[argument];
    if (value === undefined || value === null || value === "") {
      continue;
    }
    query[parameter] = typeof value === "boolean" ? value : String(value);
  }
  return query;
}

/** 写请求体只带明确给出的字段，避免把 undefined 变成 "undefined" 或覆盖默认值 */
function compact(source) {
  const body = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }
    body[key] = value;
  }
  return body;
}

/** PUT 是全量覆盖：先把服务端现有值带上，再由调用方明确给出的字段覆盖 */
function copyFields(source, fields) {
  const body = {};
  for (const field of fields) {
    if (source && source[field] !== undefined && source[field] !== null) {
      body[field] = source[field];
    }
  }
  return body;
}

/** 参数名与字段名可能不同（如 description → desc），只映射调用方给出且非空的字段 */
function applyGiven(body, args, mapping) {
  for (const [argument, field] of Object.entries(mapping)) {
    const value = args[argument];
    if (value === undefined || value === null || value === "") {
      continue;
    }
    body[field] = value;
  }
  return body;
}

/* ===== 通用只读：覆盖专用工具未封装的页面查询 ===== */

const READ_DENY = [
  "/api/admin",
  "/api/auth/tokens",
  "/api/auth/password",
  "/api/backup",
  "/api/ai/",
  "/api/import",
  "/api/draft-images"
];

/** 不需要 workspace 的全局查询：空间在路径里，或本身就是跨空间聚合 */
const READ_GLOBAL = [
  "/api/workspaces",
  "/api/auth/me",
  "/api/meta",
  "/api/health",
  "/api/my-tasks",
  "/api/my-demands",
  "/api/my-running-timer",
  "/api/my-work",
  "/api/notifications"
];

function isGlobalRead(path) {
  const lower = path.toLowerCase();
  return READ_GLOBAL.some((prefix) => lower === prefix || lower.startsWith(prefix + "/"));
}

function isDeniedRead(path) {
  const lower = path.toLowerCase();
  const denied = READ_DENY.some((deny) =>
    deny.endsWith("/") ? lower.startsWith(deny) : lower === deny || lower.startsWith(deny + "/")
  );
  /* 导出与附件下载返回二进制，Agent 用不上，也避免大响应打满上下文 */
  return denied || /(^|\/)(export|download)(\.|\/|$)/.test(lower);
}

function readPath(args) {
  const path = need(args, "path", "接口路径");
  if (!/^\/api\/[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(path)) {
    throw new ToolError("path 必须以 /api/ 开头，只含字母、数字与 - _ . /，且不能带查询串");
  }
  if (isDeniedRead(path)) {
    throw new ToolError(`该路径不对外开放查询：${path}`);
  }
  return path;
}

function readQuery(args, path) {
  const workspaceId = args.workspaceId === undefined || args.workspaceId === null
    ? ""
    : String(args.workspaceId).trim();
  if (!workspaceId && !isGlobalRead(path)) {
    throw new ToolError("该路径需要 workspaceId（先用 list_workspaces 取空间 ID）");
  }
  const query = {};
  if (workspaceId) {
    query.workspace = workspaceId;
  }
  const extra = args.query;
  if (extra !== undefined && extra !== null) {
    if (typeof extra !== "object" || Array.isArray(extra)) {
      throw new ToolError("query 必须是对象，如 {\"status\":\"review\"}");
    }
    for (const [key, value] of Object.entries(extra)) {
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
        throw new ToolError(`非法查询参数名：${key}`);
      }
      if (key === "workspace") {
        throw new ToolError("请用 workspaceId 传空间，不要放进 query");
      }
      if (value === undefined || value === null || value === "") {
        continue;
      }
      if (Array.isArray(value)) {
        query[key] = value.map(String).join(",");
        continue;
      }
      if (typeof value === "object") {
        throw new ToolError(`查询参数 ${key} 只支持字符串、数字、布尔或字符串数组`);
      }
      query[key] = String(value);
    }
  }
  if (args.offset !== undefined) {
    query.offset = page(args).offset;
  }
  if (args.limit !== undefined) {
    query.limit = page(args).limit;
  }
  return query;
}

const BOARD_FILTERS = {
  q: "q",
  owners: "owners",
  pris: "pris",
  cats: "cats",
  reqs: "reqs",
  tags: "tags",
  types: "types",
  versions: "versions",
  columns: "columns",
  completion: "completion",
  due: "due",
  sort: "sort",
  open: "open"
};

export const TOOL_SPECS = [
  {
    name: "list_workspaces",
    description: "列出当前令牌账号可见的空间（含个人空间与共享空间、我的角色）。其他工具的第一步。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    build: () => ({ path: "/api/workspaces", query: {} })
  },
  {
    name: "list_projects",
    description:
      "列出空间内的项目（产品里的「项目 / 需求容器」，含任务数、完成数与平均进度）。项目 ID 可传给 list_demands、list_docs、list_test_cases、list_versions 的 projectId。",
    inputSchema: {
      type: "object",
      properties: { workspaceId: workspace, offset, limit },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/projects",
      query: { workspace: need(args, "workspaceId"), ...page(args) }
    })
  },
  {
    name: "query_tasks",
    description:
      "按条件查询工作项（story / task / bug / epic），返回分页列表与总数。owners / pris / tags 等为逗号分隔的显示名或代码；sort 取 due / priority / updated / column；open=true 只看未完成。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        q: { type: "string", description: "关键字（标题或编号，支持 WI-001 / wi1 / 纯数字）" },
        owners: { type: "string", description: "负责人显示名，逗号分隔" },
        pris: { type: "string", description: "优先级，逗号分隔" },
        cats: { type: "string", description: "分类 ID，逗号分隔" },
        reqs: { type: "string", description: "项目 ID，逗号分隔；__none 表示未归类" },
        tags: { type: "string", description: "标签名，逗号分隔，命中任意一个即匹配" },
        types: { type: "string", description: "类型 story/task/bug/epic，逗号分隔" },
        versions: { type: "string", description: "影响版本 ID，逗号分隔；__none 表示待规划" },
        columns: { type: "string", description: "看板列（状态）ID，逗号分隔" },
        completion: { type: "string", enum: ["open", "done"], description: "完成情况；不传为全部" },
        due: { type: "string", enum: ["over", "today", "soon"], description: "逾期 / 今天到期 / 即将到期" },
        sort: { type: "string", enum: ["due", "priority", "updated", "column"], description: "排序字段" },
        open: { type: "boolean", description: "true=只看未完成" },
        offset,
        limit
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/tasks/list",
      query: { workspace: need(args, "workspaceId"), ...pick(args, BOARD_FILTERS), ...page(args) }
    })
  },
  {
    name: "get_task",
    description: "读取单个工作项详情（任务、缺陷或需求拆解），不存在或无权限统一返回 404。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        taskId: { type: "string", description: "工作项 ID（不是 WI 编号）" }
      },
      required: ["workspaceId", "taskId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/task/${encodeURIComponent(need(args, "taskId", "工作项 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    })
  },
  {
    name: "task_logs",
    description: "读取工作项的操作时间线（含操作人、动作与时间），按时间倒序分页。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        taskId: { type: "string", description: "工作项 ID" },
        offset,
        limit
      },
      required: ["workspaceId", "taskId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/tasks/${encodeURIComponent(need(args, "taskId", "工作项 ID"))}/logs`,
      query: { workspace: need(args, "workspaceId"), ...page(args) }
    })
  },
  {
    name: "list_demands",
    description:
      "需求池分页查询。projectId 限某个项目，status 按主状态过滤，kinds 区分需求类型，q 搜标题/正文。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "项目 ID（后端参数 reqId），只查该项目下的需求" },
        status: { type: "string", description: "主状态代码，不传为全部" },
        q: { type: "string", description: "关键字" },
        pris: { type: "string", description: "优先级，逗号分隔" },
        kinds: { type: "string", description: "需求类型，逗号分隔" },
        cats: { type: "string", description: "分类 ID，逗号分隔" },
        deliveryStage: { type: "string", description: "交付阶段" },
        versionId: { type: "string", description: "版本 ID" },
        offset,
        limit
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/demands",
      query: {
        workspace: need(args, "workspaceId"),
        ...pick(args, {
          projectId: "reqId",
          status: "status",
          q: "q",
          pris: "pris",
          kinds: "kinds",
          cats: "cats",
          deliveryStage: "deliveryStage",
          versionId: "versionId"
        }),
        ...page(args)
      }
    })
  },
  {
    name: "get_demand",
    description: "读取单条需求详情（状态、优先级、负责人、期望上线、评审与交付字段）。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        demandId: { type: "string", description: "需求 ID" }
      },
      required: ["workspaceId", "demandId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/demands/${encodeURIComponent(need(args, "demandId", "需求 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    })
  },
  {
    name: "demand_tasks",
    description: "需求详情里的关联工作项（分页）。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        demandId: { type: "string", description: "需求 ID" },
        offset,
        limit
      },
      required: ["workspaceId", "demandId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/demands/${encodeURIComponent(need(args, "demandId", "需求 ID"))}/tasks`,
      query: { workspace: need(args, "workspaceId"), ...page(args) }
    })
  },
  {
    name: "list_docs",
    description:
      "需求文档列表（标题、所属项目、关联任务数、正文摘要，不含完整正文）。keyword 搜标题与正文。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "项目 ID（后端参数 reqId）" },
        categoryId: { type: "string", description: "分类 ID" },
        spaceOnly: { type: "boolean", description: "true=只看不挂项目的空间级文档" },
        keyword: { type: "string", description: "标题 / 正文关键字" },
        offset,
        limit
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/req-docs",
      query: {
        workspace: need(args, "workspaceId"),
        ...pick(args, {
          projectId: "reqId",
          categoryId: "categoryId",
          spaceOnly: "spaceOnly",
          keyword: "keyword"
        }),
        ...page(args)
      }
    })
  },
  {
    name: "get_doc",
    description: "读取需求文档详情，返回含 HTML 正文的完整文档；表格类文档正文是工作簿快照 JSON 字符串。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        docId: { type: "string", description: "文档 ID" }
      },
      required: ["workspaceId", "docId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/req-docs/${encodeURIComponent(need(args, "docId", "文档 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    })
  },
  {
    name: "list_test_cases",
    description:
      "测试用例分页查询，必须先选项目。status 取 passed / failed / blocked / skipped / __untested；moduleId 为分类目录节点，moduleSub=true 含子分类；q 默认只搜标题/编号/模块，searchWide 才搜步骤等大字段。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "项目 ID（后端参数 reqId），必填" },
        status: {
          type: "string",
          enum: ["passed", "failed", "blocked", "skipped", "__untested"],
          description: "执行状态"
        },
        moduleId: { type: "string", description: "分类目录节点 ID；__none 表示未归类" },
        moduleSub: { type: "boolean", description: "true=含子分类用例" },
        pri: { type: "string", description: "优先级" },
        owner: { type: "string", description: "最近执行人显示名" },
        demandId: { type: "string", description: "关联需求 ID；__none 表示未关联" },
        setId: { type: "string", description: "用例集 ID；__none 表示未加入分组" },
        q: { type: "string", description: "关键字（标题 / 编号 / 模块）" },
        searchWide: { type: "boolean", description: "true=搜索范围含前置条件、步骤等大字段" },
        sort: {
          type: "string",
          enum: ["created", "updated", "executed", "no", "pri", "module", "status", "manual"],
          description: "排序字段，默认 created"
        },
        sortDir: { type: "string", enum: ["asc", "desc"], description: "默认 desc" },
        offset,
        limit
      },
      required: ["workspaceId", "projectId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/test-cases",
      query: {
        workspace: need(args, "workspaceId"),
        reqId: need(args, "projectId", "项目 ID"),
        ...pick(args, {
          status: "status",
          moduleId: "moduleId",
          moduleSub: "moduleSub",
          pri: "pri",
          owner: "owner",
          demandId: "demandId",
          setId: "setId",
          q: "q",
          searchWide: "searchWide",
          sort: "sort",
          sortDir: "sortDir"
        }),
        ...page(args)
      }
    })
  },
  {
    name: "list_versions",
    description: "列出某个项目下的版本（状态、计划与实际发布时间等）。必须先有 projectId。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "项目 ID（后端参数 reqId），必填" }
      },
      required: ["workspaceId", "projectId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/versions",
      query: { workspace: need(args, "workspaceId"), reqId: need(args, "projectId", "项目 ID") }
    })
  },
  {
    name: "my_tasks",
    description:
      "「我的工作」工作项，跨空间聚合，不按当前空间过滤。view 取 dev（待我开发）/ test（待我测试）/ created（我发起）/ watched（我关注）；scope=all 含已完成与已取消。",
    inputSchema: {
      type: "object",
      properties: {
        view: { type: "string", enum: ["dev", "test", "created", "watched"], description: "视图" },
        scope: { type: "string", enum: ["all"], description: "all=含已完成与已取消" },
        q: { type: "string", description: "关键字" },
        offset,
        limit
      },
      additionalProperties: false
    },
    build: (args) => ({ path: "/api/my-tasks", query: { ...pick(args, { view: "view", scope: "scope", q: "q" }), ...page(args) } })
  },
  {
    name: "search",
    description: "当前空间内的全局搜索（工作项、需求、文档、用例等），返回命中摘要与跳转所需 ID。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        q: { type: "string", description: "搜索词" },
        type: { type: "string", description: "限定结果类型，不传为全部" },
        limit
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/search",
      query: { workspace: need(args, "workspaceId"), ...pick(args, { q: "q", type: "type" }), limit: page(args).limit }
    })
  },
  {
    name: "read_api",
    description:
      "通用只读查询：传后端 REST 路径与查询参数，返回 data 的 JSON（仅 GET）。用于专用工具未覆盖的页面数据，" +
      "如 /api/test-plans、/api/notifications、/api/activity、/api/workspaces/{id}/members、/api/project-risks。" +
      "path 不能带查询串；除空间 / 我的工作 / 通知等全局接口外必须传 workspaceId（会注入 ?workspace=）；" +
      "分页用 offset / limit。导出、附件下载、AI、导入与后台接口不可用。",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "以 /api/ 开头的路径，可含 ID，如 /api/tasks/{id}/comments" },
        workspaceId: { type: "string", description: "空间 ID；除全局查询外必填" },
        query: { type: "object", description: "查询参数对象，如 {\"reqId\":\"...\",\"status\":\"review\"}；数组传字符串数组" },
        offset,
        limit
      },
      required: ["path"],
      additionalProperties: false
    },
    build: (args) => {
      const path = readPath(args);
      return { path, query: readQuery(args, path) };
    }
  },
  {
    name: "list_test_plans",
    description: "测试计划列表（必须先选项目）。返回计划名、状态、用例数、通过率与关联版本。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "项目 ID（后端参数 reqId），必填" },
        versionId: { type: "string", description: "版本 ID，可选" },
        offset,
        limit
      },
      required: ["workspaceId", "projectId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/test-plans",
      query: {
        workspace: need(args, "workspaceId"),
        reqId: need(args, "projectId", "项目 ID"),
        ...pick(args, { versionId: "versionId" }),
        ...page(args)
      }
    })
  },
  {
    name: "get_test_plan",
    description: "测试计划详情（含通过率等汇总）；计划内用例用 test_plan_cases 分页读取。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        testPlanId: { type: "string", description: "测试计划 ID" }
      },
      required: ["workspaceId", "testPlanId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-plans/${encodeURIComponent(need(args, "testPlanId", "测试计划 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    })
  },
  {
    name: "test_plan_cases",
    description: "测试计划内的用例分页（含执行状态与执行人）。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        testPlanId: { type: "string", description: "测试计划 ID" },
        offset,
        limit
      },
      required: ["workspaceId", "testPlanId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-plans/${encodeURIComponent(need(args, "testPlanId", "测试计划 ID"))}/cases`,
      query: { workspace: need(args, "workspaceId"), ...page(args) }
    })
  },
  {
    name: "list_notifications",
    description: "我的站内通知（可按空间过滤）。filter 为通知类型筛选；不传 workspaceId 则跨空间。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "空间 ID，可选；不传返回全部空间" },
        filter: { type: "string", description: "通知类型筛选，不传为全部" },
        offset,
        limit
      },
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/notifications",
      query: { ...pick(args, { workspaceId: "workspace", filter: "filter" }), ...page(args) }
    })
  },
  {
    name: "list_activity",
    description: "空间动态流：可按对象类型、动作、操作人、日期区间与关键字筛选。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        type: { type: "string", description: "对象类型，如 task / demand / doc" },
        action: { type: "string", description: "动作代码" },
        actor: { type: "string", description: "操作人账号 ID" },
        from: { type: "string", description: "开始日期 yyyy-MM-dd" },
        to: { type: "string", description: "结束日期 yyyy-MM-dd" },
        q: { type: "string", description: "关键字" },
        offset,
        limit
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/activity",
      query: {
        workspace: need(args, "workspaceId"),
        ...pick(args, { type: "type", action: "action", actor: "actor", from: "from", to: "to", q: "q" }),
        ...page(args)
      }
    })
  },
  {
    name: "list_milestones",
    description: "项目里程碑列表（版本型 / 工作项型 / 手工型，含目标日期与负责人）。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "项目 ID（后端参数 reqId），必填" }
      },
      required: ["workspaceId", "projectId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/milestones",
      query: { workspace: need(args, "workspaceId"), reqId: need(args, "projectId", "项目 ID") }
    })
  },
  {
    name: "list_project_risks",
    description: "项目风险登记列表，可按项目、状态与负责人过滤。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "项目 ID（后端参数 reqId），可选" },
        status: { type: "string", description: "风险状态，不传为全部" },
        ownerUserId: { type: "string", description: "负责人账号 ID，可选" }
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/project-risks",
      query: {
        workspace: need(args, "workspaceId"),
        ...pick(args, { projectId: "reqId", status: "status", ownerUserId: "ownerUserId" })
      }
    })
  },
  {
    name: "list_members",
    description: "空间成员列表（含角色与公司 / 部门等展示信息）。",
    inputSchema: {
      type: "object",
      properties: { workspaceId: workspace },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/workspaces/${encodeURIComponent(need(args, "workspaceId", "空间 ID"))}/members`,
      query: {}
    })
  },
  {
    name: "list_project_sets",
    description: "项目集列表（项目分组及其下属项目）。",
    inputSchema: {
      type: "object",
      properties: { workspaceId: workspace },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/project-sets",
      query: { workspace: need(args, "workspaceId") }
    })
  },
  {
    name: "get_version",
    description: "单个版本详情（状态、计划 / 实际发布时间、覆盖项目与说明）。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        versionId: { type: "string", description: "版本 ID" }
      },
      required: ["workspaceId", "versionId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/versions/${encodeURIComponent(need(args, "versionId", "版本 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    })
  },
  {
    name: "list_release_plans",
    description: "跨项目发布日程 / 发布计划（可按日期区间、项目、环境与状态筛选）。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        from: { type: "string", description: "计划时间下界 yyyy-MM-dd" },
        to: { type: "string", description: "计划时间上界 yyyy-MM-dd" },
        projectId: { type: "string", description: "项目 ID（后端参数 project）" },
        env: { type: "string", description: "环境" },
        status: { type: "string", description: "发布状态" }
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/release-plans",
      query: {
        workspace: need(args, "workspaceId"),
        ...pick(args, { from: "from", to: "to", projectId: "project", env: "env", status: "status" })
      }
    })
  },
  {
    name: "create_task",
    method: "POST",
    description:
      "新建工作项（story / task / bug / epic），固定落在「待处理」列，之后用 move_task 流转。需要读写令牌；只读令牌会 403。itemType=bug 时必须给 severity。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        title: { type: "string", description: "标题，60 字以内" },
        description: { type: "string", description: "描述正文" },
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId）" },
        itemType: { type: "string", enum: ["story", "task", "bug", "epic"], description: "默认 task" },
        priority: { type: "string", enum: ["P0", "P1", "P2", "P3"], description: "默认 P2" },
        severity: {
          type: "string",
          enum: ["blocker", "critical", "major", "minor"],
          description: "缺陷严重度；itemType=bug 时必填"
        },
        owner: { type: "string", description: "负责人显示名（须是空间成员）" },
        categoryId: { type: "string", description: "分类 / 模块 ID" },
        startDate: { type: "string", description: "开始日期 yyyy-MM-dd" },
        dueDate: { type: "string", description: "截止日期 yyyy-MM-dd" },
        estimateMinutes: { type: "integer", minimum: 0, maximum: 10080, description: "预估分钟数" },
        tags: { type: "array", items: { type: "string" }, maxItems: 8, description: "标签，最多 8 个" }
      },
      required: ["workspaceId", "title"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/tasks",
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        title: need(args, "title", "标题"),
        description: args.description,
        reqId: args.projectId,
        itemType: args.itemType,
        priority: args.priority,
        severity: args.severity,
        owner: args.owner,
        categoryId: args.categoryId,
        startDate: args.startDate,
        dueDate: args.dueDate,
        estimateMinutes: args.estimateMinutes,
        tags: args.tags,
        boardColumn: "backlog",
        progress: 0
      })
    })
  },
  {
    name: "move_task",
    method: "POST",
    description:
      "把工作项移动到目标列（看板列 ID）。流转矩阵与权限由后端校验，禁止的流转会被拒绝；不强制、不越权。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        taskId: { type: "string", description: "工作项 ID" },
        column: { type: "string", description: "目标列 ID（内置 backlog/doing/test/testing/done 或自定义列）" },
        reason: { type: "string", description: "移动说明，部分流转必填" }
      },
      required: ["workspaceId", "taskId", "column"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/tasks/${encodeURIComponent(need(args, "taskId", "工作项 ID"))}/move`,
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        column: need(args, "column", "目标列"),
        reason: args.reason,
        force: false,
        autoTimer: true,
        autoResume: true
      })
    })
  },
  {
    name: "create_demand",
    method: "POST",
    description:
      "提交需求到需求池（状态从「待评审」开始）。需要读写令牌；项目必须可见且可写。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        title: { type: "string", description: "需求标题，80 字以内" },
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId），必填" },
        description: { type: "string", description: "需求描述" },
        itemKind: { type: "string", enum: ["新功能", "体验优化", "缺陷", "其他"], description: "需求类型" },
        priority: { type: "string", enum: ["P0", "P1", "P2", "P3"], description: "优先级" },
        source: { type: "string", description: "来源，如「财务 · 刘」" },
        expectDate: { type: "string", description: "期望交付日期 yyyy-MM-dd" },
        acceptText: { type: "string", description: "验收标准" }
      },
      required: ["workspaceId", "title", "projectId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/demands",
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        reqId: need(args, "projectId", "项目 ID"),
        title: need(args, "title", "需求标题"),
        description: args.description,
        itemKind: args.itemKind,
        priority: args.priority,
        source: args.source,
        expectDate: args.expectDate,
        acceptText: args.acceptText
      })
    })
  },
  {
    name: "update_demand",
    method: "POST",
    description:
      "需求流转：pass 评审通过 / rej 驳回 / plan 排期 / replan 调整排期 / unpass 撤销通过 / unplan 撤销排期 / cancel 取消 / restore 恢复 / reopen 重新打开。需要读写令牌；rej / replan / unplan / cancel / restore 必须给 note。排期类动作会自动读取最新 revision 再做 CAS。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        demandId: { type: "string", description: "需求 ID" },
        action: {
          type: "string",
          enum: ["pass", "rej", "plan", "replan", "unpass", "unplan", "cancel", "restore", "reopen"],
          description: "流转动作"
        },
        note: { type: "string", description: "原因 / 说明；rej、replan、unplan、cancel、restore 必填" },
        versionId: { type: "string", description: "目标版本 ID；plan / replan 使用" },
        plannedStart: { type: "string", description: "计划开始日期 yyyy-MM-dd；plan / replan 使用" },
        plannedEnd: { type: "string", description: "计划结束日期 yyyy-MM-dd；plan / replan 使用" },
        priority: { type: "string", enum: ["P0", "P1", "P2", "P3"], description: "优先级；plan 时可一并调整" },
        expectDate: { type: "string", description: "期望交付日期 yyyy-MM-dd；plan 时可一并调整" }
      },
      required: ["workspaceId", "demandId", "action"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/demands/${encodeURIComponent(need(args, "demandId", "需求 ID"))}/${encodeURIComponent(need(args, "action", "流转动作"))}`,
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        note: args.note,
        versionId: args.versionId,
        plannedStart: args.plannedStart,
        plannedEnd: args.plannedEnd,
        priority: args.priority,
        expectDate: args.expectDate
      })
    }),
    /* 排期类动作要求 revision；先读一次详情，避免调用方必须先 get_demand */
    prepare: async (args, client, request) => {
      if (["plan", "replan", "unplan", "cancel", "restore"].indexOf(args.action) >= 0) {
        const demand = await client.get(`/api/demands/${encodeURIComponent(args.demandId)}`, {
          workspace: args.workspaceId
        });
        if (demand && demand.revision !== undefined && demand.revision !== null) {
          request.body.revision = demand.revision;
        }
      }
      return request;
    }
  },
  {
    name: "update_task",
    method: "PUT",
    description:
      "编辑工作项（标题、描述、负责人、优先级、类型、严重度、日期、分类、关联需求 / 文档、标签、预估、里程碑、阻塞等）。" +
      "工具会先读一次当前工作项再合并提交，未传的字段保持原值，并带上 updatedAt 做并发校验；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        taskId: { type: "string", description: "工作项 ID" },
        title: { type: "string", description: "标题，60 字以内；不传保持原值" },
        description: { type: "string", description: "描述正文" },
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId）" },
        priority: { type: "string", enum: ["P0", "P1", "P2", "P3"], description: "优先级" },
        owner: { type: "string", description: "负责人显示名（须是空间成员）" },
        ownerUserId: { type: "string", description: "负责人账号 ID；与 owner 二选一" },
        testOwner: { type: "string", description: "测试负责人显示名" },
        testOwnerUserId: { type: "string", description: "测试负责人账号 ID" },
        categoryId: { type: "string", description: "分类 / 模块 ID" },
        boardColumn: { type: "string", description: "看板列 ID；优先用 move_task 做流转" },
        startDate: { type: "string", description: "开始日期 yyyy-MM-dd" },
        dueDate: { type: "string", description: "截止日期 yyyy-MM-dd" },
        reqDocId: { type: "string", description: "关联文档 ID" },
        branchId: { type: "string", description: "关联分支 ID" },
        itemType: { type: "string", enum: ["story", "task", "bug", "epic"], description: "工作项类型" },
        severity: {
          type: "string",
          enum: ["blocker", "critical", "major", "minor"],
          description: "缺陷严重度"
        },
        environment: { type: "string", description: "发现环境（缺陷）" },
        reproduceSteps: { type: "string", description: "复现步骤（缺陷）" },
        foundVersionId: { type: "string", description: "发现版本 ID（缺陷）" },
        regressionStatus: { type: "string", description: "回归状态（缺陷）" },
        epicId: { type: "string", description: "所属史诗 ID" },
        demandId: { type: "string", description: "关联需求 ID" },
        versionIds: { type: "array", items: { type: "string" }, description: "影响版本 ID；传空数组表示清空，不传保持原值" },
        versionChangeReason: { type: "string", description: "改动版本时的原因（移除 / 替换已有版本或偏离需求目标版本时必填）" },
        progress: { type: "integer", minimum: 0, maximum: 100, description: "进度 0–100" },
        isMilestone: { type: "boolean", description: "是否里程碑工作项" },
        estimateMinutes: { type: "integer", minimum: 0, maximum: 10080, description: "预估分钟数" },
        testEstimateMinutes: { type: "integer", minimum: 0, maximum: 10080, description: "测试预估分钟数" },
        note: { type: "string", description: "进度备注，80 字以内" },
        remindAt: { type: "string", description: "提醒时间 yyyy-MM-ddTHH:mm:ss" },
        remindTarget: { type: "string", description: "提醒对象" },
        blocked: { type: "boolean", description: "是否被阻塞" },
        blockedReason: { type: "string", description: "卡点原因" },
        blockedByTaskId: { type: "string", description: "等待的工作项 ID" },
        tags: { type: "array", items: { type: "string" }, maxItems: 8, description: "标签，最多 8 个；传空数组表示清空" }
      },
      required: ["workspaceId", "taskId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/tasks/${encodeURIComponent(need(args, "taskId", "工作项 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    }),
    prepare: async (args, client, request) => {
      const task = await client.get(`/api/task/${encodeURIComponent(args.taskId)}`, {
        workspace: args.workspaceId
      });
      const body = copyFields(task, [
        "title", "description", "priority", "owner", "ownerUserId", "testOwner", "testOwnerUserId",
        "categoryId", "boardColumn", "startDate", "dueDate", "reqId", "reqDocId", "branchId",
        "itemType", "severity", "environment", "reproduceSteps", "foundVersionId", "regressionStatus",
        "epicId", "demandId", "progress", "isMilestone", "estimateMinutes", "testEstimateMinutes",
        "note", "remindAt", "remindTarget", "blocked", "blockedReason", "blockedByTaskId", "tags"
      ]);
      applyGiven(body, args, {
        title: "title",
        description: "description",
        priority: "priority",
        owner: "owner",
        ownerUserId: "ownerUserId",
        testOwner: "testOwner",
        testOwnerUserId: "testOwnerUserId",
        categoryId: "categoryId",
        boardColumn: "boardColumn",
        startDate: "startDate",
        dueDate: "dueDate",
        projectId: "reqId",
        reqDocId: "reqDocId",
        branchId: "branchId",
        itemType: "itemType",
        severity: "severity",
        environment: "environment",
        reproduceSteps: "reproduceSteps",
        foundVersionId: "foundVersionId",
        regressionStatus: "regressionStatus",
        epicId: "epicId",
        demandId: "demandId",
        versionIds: "versionIds",
        versionChangeReason: "versionChangeReason",
        progress: "progress",
        isMilestone: "isMilestone",
        estimateMinutes: "estimateMinutes",
        testEstimateMinutes: "testEstimateMinutes",
        note: "note",
        remindAt: "remindAt",
        remindTarget: "remindTarget",
        blocked: "blocked",
        blockedReason: "blockedReason",
        blockedByTaskId: "blockedByTaskId",
        tags: "tags"
      });
      body.oldUpdatedAt = task.updatedAt;
      if (!body.title) {
        throw new ToolError("缺少必填参数 title（工作项标题）");
      }
      request.body = body;
      return request;
    }
  },
  {
    name: "add_task_comment",
    method: "POST",
    description: "在工作项下追加评论，可 @ 成员。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        taskId: { type: "string", description: "工作项 ID" },
        content: { type: "string", description: "评论内容，2000 字以内" },
        mentionUserIds: { type: "array", items: { type: "string" }, maxItems: 20, description: "被提及的账号 ID" }
      },
      required: ["workspaceId", "taskId", "content"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/tasks/${encodeURIComponent(need(args, "taskId", "工作项 ID"))}/comments`,
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        content: need(args, "content", "评论内容"),
        mentionUserIds: args.mentionUserIds
      })
    })
  },
  {
    name: "log_task_time",
    method: "POST",
    description:
      "工作项计时：start 开始计时 / stop 停止计时 / manual 手工补记工时。同一人同时只保留一条进行中的计时；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        taskId: { type: "string", description: "工作项 ID" },
        action: { type: "string", enum: ["start", "stop", "manual"], description: "计时动作" },
        date: { type: "string", description: "补记日期 yyyy-MM-dd；action=manual 必填" },
        minutes: { type: "integer", minimum: 1, maximum: 10080, description: "补记分钟数；action=manual 必填" },
        note: { type: "string", description: "补记说明" },
        forUserId: { type: "string", description: "代谁补记（空间成员账号 ID）；不传为自己" }
      },
      required: ["workspaceId", "taskId", "action"],
      additionalProperties: false
    },
    build: (args) => {
      const action = need(args, "action", "计时动作");
      if (["start", "stop", "manual"].indexOf(action) < 0) {
        throw new ToolError("action 只能是 start / stop / manual");
      }
      const taskPath = `/api/tasks/${encodeURIComponent(need(args, "taskId", "工作项 ID"))}/timer`;
      if (action === "manual") {
        const date = need(args, "date", "补记日期");
        const minutes = numberOf(args.minutes, 0);
        if (minutes <= 0) {
          throw new ToolError("action=manual 时必须给 minutes（正整数）");
        }
        return {
          path: `${taskPath}/manual`,
          query: {
            workspace: need(args, "workspaceId"),
            date,
            minutes: Math.trunc(minutes),
            ...pick(args, { note: "note", forUserId: "forUserId" })
          }
        };
      }
      return { path: `${taskPath}/${action}`, query: { workspace: need(args, "workspaceId") } };
    }
  },
  {
    name: "save_subtask",
    method: "POST",
    description:
      "新增或编辑工作项下的检查项（子任务）。不传 subtaskId 为新增，传 subtaskId 为编辑；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        taskId: { type: "string", description: "工作项 ID（新增时必填）" },
        subtaskId: { type: "string", description: "子任务 ID；传了表示编辑" },
        title: { type: "string", description: "子任务内容，60 字以内" },
        done: { type: "boolean", description: "是否已完成" }
      },
      required: ["workspaceId", "title"],
      additionalProperties: false
    },
    build: (args) => {
      const body = compact({ title: need(args, "title", "子任务内容"), done: args.done });
      if (args.subtaskId !== undefined && args.subtaskId !== null && String(args.subtaskId).trim() !== "") {
        return {
          method: "PUT",
          path: `/api/subtasks/${encodeURIComponent(String(args.subtaskId).trim())}`,
          query: { workspace: need(args, "workspaceId") },
          body
        };
      }
      return {
        path: `/api/tasks/${encodeURIComponent(need(args, "taskId", "工作项 ID"))}/subtasks`,
        query: { workspace: need(args, "workspaceId") },
        body
      };
    }
  },
  {
    name: "add_dependency",
    method: "POST",
    description:
      "给工作项加一条前置 / 后置依赖（甘特图连线）。fromTaskId 是前驱，toTaskId 是后继；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        fromTaskId: { type: "string", description: "前驱工作项 ID" },
        toTaskId: { type: "string", description: "后继工作项 ID" },
        depType: { type: "string", enum: ["FS", "SS", "FF", "SF"], description: "依赖类型，默认 FS" },
        lagDays: { type: "integer", minimum: -365, maximum: 365, description: "滞后天数，默认 0" }
      },
      required: ["workspaceId", "fromTaskId", "toTaskId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/gantt/deps",
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        fromTaskId: need(args, "fromTaskId", "前驱工作项 ID"),
        toTaskId: need(args, "toTaskId", "后继工作项 ID"),
        depType: args.depType || "FS",
        lagDays: args.lagDays === undefined || args.lagDays === null ? 0 : Math.trunc(numberOf(args.lagDays, 0))
      })
    })
  },
  {
    name: "task_action",
    method: "POST",
    description:
      "工作项终态动作：cancel 取消（原因 not_do / dup / deferred / design + 说明必填）/ uncancel 恢复已取消（说明必填）/ " +
      "reopen 取消完成 / claim_test 认领测试负责人。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        taskId: { type: "string", description: "工作项 ID" },
        action: { type: "string", enum: ["cancel", "uncancel", "reopen", "claim_test"], description: "动作" },
        reason: {
          type: "string",
          enum: ["not_do", "dup", "deferred", "design"],
          description: "取消原因；action=cancel 必填"
        },
        note: { type: "string", description: "说明；cancel 必填，uncancel 必填" },
        reopenReason: { type: "string", description: "取消完成的原因；action=reopen 可选" }
      },
      required: ["workspaceId", "taskId", "action"],
      additionalProperties: false
    },
    build: (args) => {
      const action = need(args, "action", "动作");
      const suffix = { cancel: "cancel", uncancel: "uncancel", reopen: "reopen", claim_test: "test-claim" }[action];
      if (!suffix) {
        throw new ToolError("action 只能是 cancel / uncancel / reopen / claim_test");
      }
      let body = {};
      if (action === "cancel") {
        const reason = need(args, "reason", "取消原因");
        if (["not_do", "dup", "deferred", "design"].indexOf(reason) < 0) {
          throw new ToolError("取消原因只能是 not_do / dup / deferred / design");
        }
        body = { reason, note: need(args, "note", "取消说明") };
      } else if (action === "uncancel") {
        body = { note: need(args, "note", "恢复说明") };
      } else if (action === "reopen") {
        body = compact({ reason: args.reopenReason });
      }
      return {
        path: `/api/tasks/${encodeURIComponent(need(args, "taskId", "工作项 ID"))}/${suffix}`,
        query: { workspace: need(args, "workspaceId") },
        body
      };
    }
  },
  {
    name: "update_demand_fields",
    method: "PUT",
    description:
      "编辑需求字段（标题、描述、项目、来源、类型、优先级、分类、期望 / 计划日期、验收标准、WSJF、评审人）。" +
      "工具先读当前需求再合并提交，并带上 revision 做并发校验；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        demandId: { type: "string", description: "需求 ID" },
        title: { type: "string", description: "需求标题，80 字以内" },
        description: { type: "string", description: "需求描述" },
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId）" },
        source: { type: "string", description: "来源，40 字以内" },
        proposedDate: { type: "string", description: "提出日期 yyyy-MM-dd" },
        itemKind: { type: "string", description: "需求类型，如 新功能 / 体验优化 / 缺陷 / 其他" },
        priority: { type: "string", enum: ["P0", "P1", "P2", "P3"], description: "优先级" },
        categoryId: { type: "string", description: "分类 / 模块 ID" },
        expectDate: { type: "string", description: "期望交付日期 yyyy-MM-dd" },
        plannedStart: { type: "string", description: "计划开始日期 yyyy-MM-dd" },
        plannedEnd: { type: "string", description: "计划结束日期 yyyy-MM-dd" },
        acceptText: { type: "string", description: "验收标准" },
        wsjfBusiness: { type: "integer", minimum: 0, description: "WSJF 业务价值" },
        wsjfUrgency: { type: "integer", minimum: 0, description: "WSJF 时间紧迫度" },
        wsjfRisk: { type: "integer", minimum: 0, description: "WSJF 风险降低 / 机会" },
        wsjfEffort: { type: "integer", minimum: 1, description: "WSJF 工作量" },
        reviewerUserId: { type: "string", description: "评审人账号 ID；传空串表示取消指派" }
      },
      required: ["workspaceId", "demandId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/demands/${encodeURIComponent(need(args, "demandId", "需求 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    }),
    prepare: async (args, client, request) => {
      const demand = await client.get(`/api/demands/${encodeURIComponent(args.demandId)}`, {
        workspace: args.workspaceId
      });
      const body = copyFields(demand, [
        "reqId", "title", "description", "source", "proposedDate", "itemKind", "categoryId", "priority",
        "expectDate", "plannedStart", "plannedEnd", "acceptText", "wsjfBusiness", "wsjfUrgency",
        "wsjfRisk", "wsjfEffort", "reviewerUserId"
      ]);
      applyGiven(body, args, {
        title: "title",
        description: "description",
        projectId: "reqId",
        source: "source",
        proposedDate: "proposedDate",
        itemKind: "itemKind",
        priority: "priority",
        categoryId: "categoryId",
        expectDate: "expectDate",
        plannedStart: "plannedStart",
        plannedEnd: "plannedEnd",
        acceptText: "acceptText",
        wsjfBusiness: "wsjfBusiness",
        wsjfUrgency: "wsjfUrgency",
        wsjfRisk: "wsjfRisk",
        wsjfEffort: "wsjfEffort",
        reviewerUserId: "reviewerUserId"
      });
      if (!body.reqId) {
        throw new ToolError("缺少需求所属项目（projectId）");
      }
      if (!body.title) {
        throw new ToolError("缺少必填参数 title（需求标题）");
      }
      body.revision = demand.revision === undefined || demand.revision === null ? 0 : demand.revision;
      request.body = body;
      return request;
    }
  },
  {
    name: "add_demand_comment",
    method: "POST",
    description: "在需求下追加评论，可回复与 @ 成员。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        demandId: { type: "string", description: "需求 ID" },
        content: { type: "string", description: "评论内容，1000 字以内" },
        parentId: { type: "string", description: "父评论 ID，回复时传" },
        mentionUserIds: { type: "array", items: { type: "string" }, description: "被提及的账号 ID" }
      },
      required: ["workspaceId", "demandId", "content"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/demands/${encodeURIComponent(need(args, "demandId", "需求 ID"))}/comments`,
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        content: need(args, "content", "评论内容"),
        parentId: args.parentId,
        mentionUserIds: args.mentionUserIds
      })
    })
  },
  {
    name: "attach_demand_doc",
    method: "POST",
    description: "把需求文档挂到需求详情（只建立关联，不改文档正文）。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        demandId: { type: "string", description: "需求 ID" },
        docId: { type: "string", description: "需求文档 ID" }
      },
      required: ["workspaceId", "demandId", "docId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/demands/${encodeURIComponent(need(args, "demandId", "需求 ID"))}/docs`,
      query: { workspace: need(args, "workspaceId") },
      body: { docId: need(args, "docId", "需求文档 ID") }
    })
  },
  {
    name: "create_doc",
    method: "POST",
    description:
      "新建需求文档（草稿）。format 取 markdown / html / univer / sheet；reqId 为空表示空间级文档。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        title: { type: "string", description: "文档标题，100 字以内" },
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId）" },
        docType: { type: "string", description: "文档分类代码" },
        categoryId: { type: "string", description: "文档目录分类 ID" },
        parentId: { type: "string", description: "上级文档 ID" },
        content: { type: "string", description: "正文；sheet 格式为工作簿快照 JSON" },
        format: { type: "string", enum: ["markdown", "html", "univer", "sheet"], description: "正文格式，默认 markdown" },
        status: { type: "string", enum: ["draft", "active", "done"], description: "文档状态，默认 draft" },
        visibility: { type: "string", enum: ["team", "members", "personal"], description: "可见范围，默认 team" },
        memberIds: { type: "array", items: { type: "string" }, description: "可见成员账号 ID（visibility=members 时）" }
      },
      required: ["workspaceId", "title"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/req-docs",
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        reqId: args.projectId,
        title: need(args, "title", "文档标题"),
        docType: args.docType,
        categoryId: args.categoryId,
        parentId: args.parentId,
        content: args.content,
        format: args.format,
        status: args.status,
        visibility: args.visibility,
        memberIds: args.memberIds
      })
    })
  },
  {
    name: "update_doc",
    method: "PUT",
    description:
      "编辑需求文档正文或属性。工具先读当前文档再合并提交，未传字段保持原值，并带 updatedAt 做并发校验；" +
      "sheet 格式正文自动取工作簿快照；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        docId: { type: "string", description: "文档 ID" },
        title: { type: "string", description: "标题，100 字以内" },
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId）；传空串表示空间级" },
        docType: { type: "string", description: "文档分类代码" },
        categoryId: { type: "string", description: "文档目录分类 ID" },
        parentId: { type: "string", description: "上级文档 ID" },
        content: { type: "string", description: "正文；sheet 格式为工作簿快照 JSON" },
        format: { type: "string", enum: ["markdown", "html", "univer", "sheet"], description: "正文格式" },
        status: { type: "string", enum: ["draft", "active", "done"], description: "文档状态" },
        visibility: { type: "string", enum: ["team", "members", "personal"], description: "可见范围" },
        memberIds: { type: "array", items: { type: "string" }, description: "可见成员账号 ID" }
      },
      required: ["workspaceId", "docId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/req-docs/${encodeURIComponent(need(args, "docId", "文档 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    }),
    prepare: async (args, client, request) => {
      const doc = await client.get(`/api/req-docs/${encodeURIComponent(args.docId)}`, {
        workspace: args.workspaceId
      });
      const format = args.format === undefined || args.format === null ? doc.format : args.format;
      const body = copyFields(doc, [
        "reqId", "title", "docType", "categoryId", "parentId", "format", "status", "visibility", "owner"
      ]);
      body.content = format === "sheet" ? doc.sheetContent : doc.content;
      if (Array.isArray(doc.memberIds)) {
        body.memberIds = doc.memberIds;
      }
      applyGiven(body, args, {
        title: "title",
        projectId: "reqId",
        docType: "docType",
        categoryId: "categoryId",
        parentId: "parentId",
        content: "content",
        format: "format",
        status: "status",
        visibility: "visibility",
        memberIds: "memberIds"
      });
      body.updatedAt = doc.updatedAt;
      if (!body.title) {
        throw new ToolError("缺少必填参数 title（文档标题）");
      }
      request.body = body;
      return request;
    }
  },
  {
    name: "add_doc_comment",
    method: "POST",
    description: "在需求文档下追加评论，可带划线引用、回复与 @ 成员。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        docId: { type: "string", description: "文档 ID" },
        content: { type: "string", description: "评论内容，1000 字以内" },
        quoteText: { type: "string", description: "划线引用片段，500 字以内" },
        quoteStart: { type: "integer", minimum: 0, description: "引用起点" },
        quoteEnd: { type: "integer", minimum: 0, description: "引用终点" },
        parentId: { type: "string", description: "父评论 ID" },
        mentionUserIds: { type: "array", items: { type: "string" }, description: "被提及的账号 ID" }
      },
      required: ["workspaceId", "docId", "content"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/req-docs/${encodeURIComponent(need(args, "docId", "文档 ID"))}/comments`,
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        content: need(args, "content", "评论内容"),
        quoteText: args.quoteText,
        quoteStart: args.quoteStart,
        quoteEnd: args.quoteEnd,
        parentId: args.parentId,
        mentionUserIds: args.mentionUserIds
      })
    })
  },
  {
    name: "create_test_case",
    method: "POST",
    description:
      "新建测试用例（可带步骤、标签与关联工作项）。必须先选项目；关联工作项时建议同时给 demandId。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId），必填" },
        demandId: { type: "string", description: "关联需求 ID" },
        title: { type: "string", description: "用例标题，100 字以内" },
        precondition: { type: "string", description: "前置条件，1000 字以内" },
        testData: { type: "string", description: "测试数据，1000 字以内" },
        module: { type: "string", description: "分类名称，50 字以内" },
        moduleId: { type: "string", description: "目录节点 ID" },
        priority: { type: "string", description: "优先级，如 P0 / P1 / P2 / P3" },
        caseType: { type: "string", description: "用例类型，如 功能 / 接口 / 性能" },
        stage: { type: "string", description: "适用阶段" },
        tags: { type: "array", items: { type: "string" }, maxItems: 8, description: "标签" },
        steps: {
          type: "array",
          maxItems: 30,
          description: "步骤列表",
          items: {
            type: "object",
            properties: {
              action: { type: "string", description: "操作，200 字以内" },
              expected: { type: "string", description: "预期结果，500 字以内" }
            },
            additionalProperties: false
          }
        },
        taskIds: { type: "array", items: { type: "string" }, maxItems: 100, description: "关联工作项 ID" }
      },
      required: ["workspaceId", "projectId", "title"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/test-cases",
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        reqId: need(args, "projectId", "项目 ID"),
        demandId: args.demandId,
        title: need(args, "title", "用例标题"),
        precondition: args.precondition,
        testData: args.testData,
        module: args.module,
        moduleId: args.moduleId,
        priority: args.priority,
        caseType: args.caseType,
        stage: args.stage,
        tags: args.tags,
        steps: args.steps,
        taskIds: args.taskIds
      })
    })
  },
  {
    name: "update_test_case",
    method: "PUT",
    description:
      "编辑测试用例。工具先读当前用例再合并提交，未传字段保持原值；需要读写令牌。执行结果请用 run_test_case，不走这里。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        caseId: { type: "string", description: "用例 ID" },
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId）" },
        demandId: { type: "string", description: "关联需求 ID" },
        title: { type: "string", description: "用例标题，100 字以内" },
        precondition: { type: "string", description: "前置条件" },
        testData: { type: "string", description: "测试数据" },
        module: { type: "string", description: "分类名称" },
        moduleId: { type: "string", description: "目录节点 ID" },
        priority: { type: "string", description: "优先级" },
        caseType: { type: "string", description: "用例类型" },
        stage: { type: "string", description: "适用阶段" },
        tags: { type: "array", items: { type: "string" }, maxItems: 8, description: "标签" },
        steps: {
          type: "array",
          maxItems: 30,
          description: "步骤列表；传空数组表示清空",
          items: {
            type: "object",
            properties: {
              action: { type: "string", description: "操作" },
              expected: { type: "string", description: "预期结果" }
            },
            additionalProperties: false
          }
        },
        taskIds: { type: "array", items: { type: "string" }, maxItems: 100, description: "关联工作项 ID；传空数组表示清空" }
      },
      required: ["workspaceId", "caseId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-cases/${encodeURIComponent(need(args, "caseId", "用例 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    }),
    prepare: async (args, client, request) => {
      const testCase = await client.get(`/api/test-cases/${encodeURIComponent(args.caseId)}`, {
        workspace: args.workspaceId
      });
      const body = copyFields(testCase, [
        "reqId", "demandId", "title", "precondition", "testData", "module", "moduleId",
        "priority", "caseType", "stage", "tags", "steps"
      ]);
      if (Array.isArray(testCase.tasks)) {
        body.taskIds = testCase.tasks.map((task) => task.taskId).filter(Boolean);
      }
      applyGiven(body, args, {
        projectId: "reqId",
        demandId: "demandId",
        title: "title",
        precondition: "precondition",
        testData: "testData",
        module: "module",
        moduleId: "moduleId",
        priority: "priority",
        caseType: "caseType",
        stage: "stage",
        tags: "tags",
        steps: "steps",
        taskIds: "taskIds"
      });
      if (!body.reqId) {
        throw new ToolError("缺少用例所属项目（projectId）");
      }
      if (!body.title) {
        throw new ToolError("缺少必填参数 title（用例标题）");
      }
      request.body = body;
      return request;
    }
  },
  {
    name: "run_test_case",
    method: "POST",
    description: "记录一次用例执行结果（passed / failed / blocked / skipped），可带备注与环境。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        caseId: { type: "string", description: "用例 ID" },
        status: { type: "string", enum: ["passed", "failed", "blocked", "skipped"], description: "执行结果" },
        note: { type: "string", description: "备注，500 字以内" },
        environment: { type: "string", description: "执行环境，120 字以内" },
        planId: { type: "string", description: "测试计划 ID；在计划内执行时传" }
      },
      required: ["workspaceId", "caseId", "status"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-cases/${encodeURIComponent(need(args, "caseId", "用例 ID"))}/runs`,
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        status: need(args, "status", "执行结果"),
        note: args.note,
        environment: args.environment,
        planId: args.planId
      })
    })
  },
  {
    name: "file_case_defect",
    method: "POST",
    description:
      "把一次失败的用例执行转成缺陷工作项，并回填用例的缺陷引用。runId 取该用例的执行记录。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        caseId: { type: "string", description: "用例 ID" },
        runId: { type: "string", description: "执行记录 ID" },
        severity: {
          type: "string",
          enum: ["blocker", "critical", "major", "minor"],
          description: "缺陷严重度"
        },
        title: { type: "string", description: "缺陷标题，60 字以内" },
        environment: { type: "string", description: "发现环境，120 字以内" },
        foundVersionId: { type: "string", description: "发现版本 ID" },
        note: { type: "string", description: "补充说明，500 字以内" },
        carryEvidence: { type: "boolean", description: "是否带上执行证据" }
      },
      required: ["workspaceId", "caseId", "runId", "severity"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-cases/${encodeURIComponent(need(args, "caseId", "用例 ID"))}/defect`,
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        runId: need(args, "runId", "执行记录 ID"),
        severity: need(args, "severity", "缺陷严重度"),
        title: args.title,
        environment: args.environment,
        foundVersionId: args.foundVersionId,
        note: args.note,
        carryEvidence: args.carryEvidence
      })
    })
  },
  {
    name: "review_test_case",
    method: "POST",
    description:
      "用例评审：submit 提交评审 / approve 通过 / reject 驳回（驳回必须给 note）。需要读写令牌与项目测试管理权限。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        caseId: { type: "string", description: "用例 ID" },
        action: { type: "string", enum: ["submit", "approve", "reject"], description: "评审动作" },
        note: { type: "string", description: "评审说明；reject 必填" }
      },
      required: ["workspaceId", "caseId", "action"],
      additionalProperties: false
    },
    build: (args) => {
      const action = need(args, "action", "评审动作");
      const casePath = `/api/test-cases/${encodeURIComponent(need(args, "caseId", "用例 ID"))}`;
      if (action === "submit") {
        return { path: `${casePath}/review-submit`, query: { workspace: need(args, "workspaceId") }, body: {} };
      }
      if (action !== "approve" && action !== "reject") {
        throw new ToolError("action 只能是 submit / approve / reject");
      }
      if (action === "reject" && (args.note === undefined || String(args.note).trim() === "")) {
        throw new ToolError("驳回用例时必须给 note");
      }
      return {
        path: `${casePath}/review-decision`,
        query: { workspace: need(args, "workspaceId") },
        body: compact({ action, note: args.note })
      };
    }
  },
  {
    name: "create_test_plan",
    method: "POST",
    description: "新建测试计划（项目内，可选关联版本、计划时间与执行人）。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId），必填" },
        name: { type: "string", description: "计划名称，100 字以内" },
        versionId: { type: "string", description: "关联版本 ID" },
        plannedStart: { type: "string", description: "计划开始日期 yyyy-MM-dd" },
        plannedEnd: { type: "string", description: "计划结束日期 yyyy-MM-dd" },
        status: { type: "string", enum: ["draft", "running", "done"], description: "计划状态，默认 draft" },
        note: { type: "string", description: "说明，500 字以内" },
        executorUserId: { type: "string", description: "执行人账号 ID" }
      },
      required: ["workspaceId", "projectId", "name"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/test-plans",
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        reqId: need(args, "projectId", "项目 ID"),
        name: need(args, "name", "计划名称"),
        versionId: args.versionId,
        plannedStart: args.plannedStart,
        plannedEnd: args.plannedEnd,
        status: args.status,
        note: args.note,
        executorUserId: args.executorUserId
      })
    })
  },
  {
    name: "update_test_plan",
    method: "PUT",
    description:
      "编辑测试计划（名称、关联版本、计划时间、说明、执行人）。工具先读当前计划再合并提交，并带 updatedAt 做并发校验；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        testPlanId: { type: "string", description: "测试计划 ID" },
        name: { type: "string", description: "计划名称，100 字以内" },
        versionId: { type: "string", description: "关联版本 ID；传空串表示解除" },
        plannedStart: { type: "string", description: "计划开始日期 yyyy-MM-dd" },
        plannedEnd: { type: "string", description: "计划结束日期 yyyy-MM-dd" },
        note: { type: "string", description: "说明，500 字以内" },
        executorUserId: { type: "string", description: "执行人账号 ID" }
      },
      required: ["workspaceId", "testPlanId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-plans/${encodeURIComponent(need(args, "testPlanId", "测试计划 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    }),
    prepare: async (args, client, request) => {
      const detail = await client.get(`/api/test-plans/${encodeURIComponent(args.testPlanId)}`, {
        workspace: args.workspaceId
      });
      const plan = detail && detail.plan ? detail.plan : detail;
      const body = copyFields(plan, [
        "reqId", "name", "versionId", "plannedStart", "plannedEnd", "note", "executorUserId"
      ]);
      applyGiven(body, args, {
        name: "name",
        versionId: "versionId",
        plannedStart: "plannedStart",
        plannedEnd: "plannedEnd",
        note: "note",
        executorUserId: "executorUserId"
      });
      body.updatedAt = plan.updatedAt;
      if (!body.name) {
        throw new ToolError("缺少必填参数 name（计划名称）");
      }
      request.body = body;
      return request;
    }
  },
  {
    name: "set_test_plan_status",
    method: "PUT",
    description: "流转测试计划状态（draft / running / done）；从已完成回退必须给 reason。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        testPlanId: { type: "string", description: "测试计划 ID" },
        status: { type: "string", enum: ["draft", "running", "done"], description: "目标状态" },
        reason: { type: "string", description: "回退原因；从 done 回退时必填" }
      },
      required: ["workspaceId", "testPlanId", "status"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-plans/${encodeURIComponent(need(args, "testPlanId", "测试计划 ID"))}/status`,
      query: {
        workspace: need(args, "workspaceId"),
        status: need(args, "status", "目标状态"),
        ...pick(args, { reason: "reason" })
      }
    })
  },
  {
    name: "add_test_plan_cases",
    method: "POST",
    description: "把用例加入测试计划（已在计划内的静默跳过）。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        testPlanId: { type: "string", description: "测试计划 ID" },
        caseIds: { type: "array", items: { type: "string" }, description: "用例 ID 列表" }
      },
      required: ["workspaceId", "testPlanId", "caseIds"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-plans/${encodeURIComponent(need(args, "testPlanId", "测试计划 ID"))}/cases`,
      query: { workspace: need(args, "workspaceId") },
      body: { caseIds: args.caseIds }
    })
  },
  {
    name: "assign_test_plan_cases",
    method: "POST",
    description: "把计划内一批用例预分派给同一执行人。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        testPlanId: { type: "string", description: "测试计划 ID" },
        caseIds: { type: "array", items: { type: "string" }, maxItems: 200, description: "用例 ID 列表" },
        assigneeUserId: { type: "string", description: "执行人账号 ID" }
      },
      required: ["workspaceId", "testPlanId", "caseIds", "assigneeUserId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-plans/${encodeURIComponent(need(args, "testPlanId", "测试计划 ID"))}/cases/assign`,
      query: { workspace: need(args, "workspaceId") },
      body: { caseIds: args.caseIds, assigneeUserId: need(args, "assigneeUserId", "执行人账号 ID") }
    })
  },
  {
    name: "run_test_plan",
    method: "POST",
    description:
      "批量录入计划内用例的执行结果（passed / failed / blocked）。允许部分成功；requestKey 用于重试幂等，建议用 16–64 位字母数字。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        testPlanId: { type: "string", description: "测试计划 ID" },
        caseIds: { type: "array", items: { type: "string" }, description: "用例 ID 列表" },
        status: { type: "string", enum: ["passed", "failed", "blocked"], description: "执行结果" },
        note: { type: "string", description: "备注，500 字以内" },
        environment: { type: "string", description: "执行环境，120 字以内" },
        requestKey: { type: "string", description: "幂等请求凭据，16–64 位字母数字、- 或 _" }
      },
      required: ["workspaceId", "testPlanId", "caseIds", "status"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/test-plans/${encodeURIComponent(need(args, "testPlanId", "测试计划 ID"))}/runs`,
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        caseIds: args.caseIds,
        status: need(args, "status", "执行结果"),
        note: args.note,
        environment: args.environment,
        requestKey: args.requestKey
      })
    })
  },
  {
    name: "create_version",
    method: "POST",
    description: "新建项目版本（可选计划起止日期、关联工作项与覆盖项目）。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId），必填" },
        name: { type: "string", description: "版本名称，40 字以内" },
        description: { type: "string", description: "版本说明，500 字以内" },
        status: { type: "string", enum: ["planned", "active"], description: "初始状态，默认 planned" },
        startDate: { type: "string", description: "计划开始日期 yyyy-MM-dd" },
        targetDate: { type: "string", description: "目标发布日期 yyyy-MM-dd" },
        taskIds: { type: "array", items: { type: "string" }, maxItems: 500, description: "关联工作项 ID" },
        projectIds: { type: "array", items: { type: "string" }, maxItems: 100, description: "覆盖项目 ID（集级版本）" }
      },
      required: ["workspaceId", "projectId", "name"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/versions",
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        reqId: need(args, "projectId", "项目 ID"),
        name: need(args, "name", "版本名称"),
        description: args.description,
        status: args.status,
        startDate: args.startDate,
        targetDate: args.targetDate,
        taskIds: args.taskIds,
        projectIds: args.projectIds
      })
    })
  },
  {
    name: "update_version",
    method: "PUT",
    description:
      "编辑版本（名称、说明、状态、计划起止日期）。工具先读当前版本再合并提交，并带 revision 做并发校验；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        versionId: { type: "string", description: "版本 ID" },
        name: { type: "string", description: "版本名称，40 字以内" },
        description: { type: "string", description: "版本说明，500 字以内" },
        status: { type: "string", enum: ["planned", "active"], description: "版本状态" },
        startDate: { type: "string", description: "计划开始日期 yyyy-MM-dd" },
        targetDate: { type: "string", description: "目标发布日期 yyyy-MM-dd" }
      },
      required: ["workspaceId", "versionId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/versions/${encodeURIComponent(need(args, "versionId", "版本 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    }),
    prepare: async (args, client, request) => {
      const version = await client.get(`/api/versions/${encodeURIComponent(args.versionId)}`, {
        workspace: args.workspaceId
      });
      const body = copyFields(version, ["reqId", "name", "description", "status", "startDate", "targetDate"]);
      applyGiven(body, args, {
        name: "name",
        description: "description",
        status: "status",
        startDate: "startDate",
        targetDate: "targetDate"
      });
      body.revision = version.revision === undefined || version.revision === null ? 0 : version.revision;
      if (!body.reqId) {
        throw new ToolError("缺少版本所属项目（reqId）");
      }
      if (!body.name) {
        throw new ToolError("缺少必填参数 name（版本名称）");
      }
      request.body = body;
      return request;
    }
  },
  {
    name: "version_action",
    method: "POST",
    description: "版本动作：start 开始开发 / close 关闭版本（关闭必须给 reason）。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        versionId: { type: "string", description: "版本 ID" },
        action: { type: "string", enum: ["start", "close"], description: "动作" },
        reason: { type: "string", description: "关闭原因，500 字以内；action=close 必填" }
      },
      required: ["workspaceId", "versionId", "action"],
      additionalProperties: false
    },
    build: (args) => {
      const action = need(args, "action", "动作");
      if (action !== "start" && action !== "close") {
        throw new ToolError("action 只能是 start / close");
      }
      const body = action === "close" ? { reason: need(args, "reason", "关闭原因") } : {};
      return {
        path: `/api/versions/${encodeURIComponent(need(args, "versionId", "版本 ID"))}/${action}`,
        query: { workspace: need(args, "workspaceId") },
        body
      };
    }
  },
  {
    name: "attach_version_doc",
    method: "POST",
    description: "把需求文档显式挂到版本详情（补充派生不出来的交付文档）。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        versionId: { type: "string", description: "版本 ID" },
        docId: { type: "string", description: "需求文档 ID" }
      },
      required: ["workspaceId", "versionId", "docId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/versions/${encodeURIComponent(need(args, "versionId", "版本 ID"))}/docs`,
      query: { workspace: need(args, "workspaceId") },
      body: { docId: need(args, "docId", "需求文档 ID") }
    })
  },
  {
    name: "create_milestone",
    method: "POST",
    description:
      "新建里程碑。kind=version 关联版本 / tasks 关联一组工作项 / manual 手工；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId），必填" },
        kind: { type: "string", enum: ["version", "tasks", "manual"], description: "里程碑类型" },
        name: { type: "string", description: "名称，120 字以内" },
        versionId: { type: "string", description: "关联版本 ID（kind=version）" },
        taskIds: { type: "array", items: { type: "string" }, description: "关联工作项 ID（kind=tasks）" },
        targetDate: { type: "string", description: "目标日期 yyyy-MM-dd" },
        ownerUserId: { type: "string", description: "负责人账号 ID" },
        keyMilestone: { type: "boolean", description: "是否关键里程碑" },
        reminderOffsets: {
          type: "array",
          items: { type: "integer" },
          description: "提前提醒天数，如 [7,1]"
        },
        note: { type: "string", description: "说明，500 字以内" }
      },
      required: ["workspaceId", "projectId", "kind"],
      additionalProperties: false
    },
    build: (args) => ({
      path: "/api/milestones",
      query: { workspace: need(args, "workspaceId") },
      body: compact({
        reqId: need(args, "projectId", "项目 ID"),
        kind: need(args, "kind", "里程碑类型"),
        name: args.name,
        versionId: args.versionId,
        taskIds: args.taskIds,
        targetDate: args.targetDate,
        ownerUserId: args.ownerUserId,
        keyMilestone: args.keyMilestone,
        reminderOffsets: args.reminderOffsets,
        note: args.note
      })
    })
  },
  {
    name: "update_milestone",
    method: "PUT",
    description:
      "编辑里程碑的名称、负责人、关键标记与说明（日期请用 milestone_action 的 reschedule）。" +
      "工具先读当前里程碑再合并提交，并带 revision 做并发校验；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        milestoneId: { type: "string", description: "里程碑 ID" },
        name: { type: "string", description: "名称，120 字以内" },
        ownerUserId: { type: "string", description: "负责人账号 ID" },
        keyMilestone: { type: "boolean", description: "是否关键里程碑" },
        note: { type: "string", description: "说明，500 字以内" }
      },
      required: ["workspaceId", "milestoneId"],
      additionalProperties: false
    },
    build: (args) => ({
      path: `/api/milestones/${encodeURIComponent(need(args, "milestoneId", "里程碑 ID"))}`,
      query: { workspace: need(args, "workspaceId") }
    }),
    prepare: async (args, client, request) => {
      const milestone = await client.get(`/api/milestones/${encodeURIComponent(args.milestoneId)}`, {
        workspace: args.workspaceId
      });
      const body = copyFields(milestone, ["name", "ownerUserId", "keyMilestone", "note"]);
      applyGiven(body, args, {
        name: "name",
        ownerUserId: "ownerUserId",
        keyMilestone: "keyMilestone",
        note: "note"
      });
      body.revision = milestone.revision === undefined || milestone.revision === null ? 0 : milestone.revision;
      request.body = body;
      return request;
    }
  },
  {
    name: "milestone_action",
    method: "POST",
    description:
      "里程碑动作：reschedule 改期（targetDate 必填）/ achieve 达成 / revoke 撤销达成。需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        milestoneId: { type: "string", description: "里程碑 ID" },
        action: { type: "string", enum: ["reschedule", "achieve", "revoke"], description: "动作" },
        targetDate: { type: "string", description: "新目标日期 yyyy-MM-dd；reschedule 必填" },
        reason: { type: "string", description: "原因，500 字以内" },
        note: { type: "string", description: "说明，500 字以内" }
      },
      required: ["workspaceId", "milestoneId", "action"],
      additionalProperties: false
    },
    build: (args) => {
      const action = need(args, "action", "动作");
      if (["reschedule", "achieve", "revoke"].indexOf(action) < 0) {
        throw new ToolError("action 只能是 reschedule / achieve / revoke");
      }
      if (action === "reschedule") {
        need(args, "targetDate", "新目标日期");
      }
      return {
        path: `/api/milestones/${encodeURIComponent(need(args, "milestoneId", "里程碑 ID"))}/${action}`,
        query: { workspace: need(args, "workspaceId") }
      };
    },
    prepare: async (args, client, request) => {
      const milestone = await client.get(`/api/milestones/${encodeURIComponent(args.milestoneId)}`, {
        workspace: args.workspaceId
      });
      request.body = compact({
        targetDate: args.targetDate,
        reason: args.reason,
        note: args.note,
        revision: milestone.revision === undefined || milestone.revision === null ? 0 : milestone.revision
      });
      return request;
    }
  },
  {
    name: "save_risk",
    method: "POST",
    description:
      "登记或编辑项目风险。不传 riskId 为新建（标题、概率、影响必填）；传 riskId 为编辑，" +
      "工具会先读当前风险再合并提交并带 revision 校验；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        riskId: { type: "string", description: "风险 ID；传了表示编辑" },
        projectId: { type: "string", description: "所属项目 ID（后端参数 reqId）" },
        title: { type: "string", description: "风险标题，200 字以内" },
        description: { type: "string", description: "风险描述" },
        probability: { type: "string", enum: ["low", "medium", "high"], description: "发生概率" },
        impact: { type: "string", enum: ["low", "medium", "high"], description: "影响程度" },
        versionId: { type: "string", description: "关联版本 ID" },
        demandId: { type: "string", description: "关联需求 ID" },
        taskId: { type: "string", description: "关联工作项 ID" },
        ownerUserId: { type: "string", description: "负责人账号 ID" },
        response: { type: "string", description: "应对措施" },
        reviewDate: { type: "string", description: "复查日期 yyyy-MM-dd" },
        status: { type: "string", enum: ["open", "monitoring", "closed"], description: "风险状态" },
        closeNote: { type: "string", description: "关闭说明；status=closed 必填" }
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => {
      if (args.riskId !== undefined && args.riskId !== null && String(args.riskId).trim() !== "") {
        return {
          method: "PUT",
          path: `/api/project-risks/${encodeURIComponent(String(args.riskId).trim())}`,
          query: { workspace: need(args, "workspaceId") }
        };
      }
      return {
        path: "/api/project-risks",
        query: { workspace: need(args, "workspaceId") },
        body: compact({
          reqId: need(args, "projectId", "项目 ID"),
          title: need(args, "title", "风险标题"),
          description: args.description,
          probability: need(args, "probability", "发生概率"),
          impact: need(args, "impact", "影响程度"),
          versionId: args.versionId,
          demandId: args.demandId,
          taskId: args.taskId,
          ownerUserId: args.ownerUserId,
          response: args.response,
          reviewDate: args.reviewDate,
          status: args.status,
          closeNote: args.closeNote
        })
      };
    },
    prepare: async (args, client, request) => {
      const riskId = args.riskId === undefined || args.riskId === null ? "" : String(args.riskId).trim();
      if (!riskId) {
        return request;
      }
      const risk = await client.get(`/api/project-risks/${encodeURIComponent(riskId)}`, {
        workspace: args.workspaceId
      });
      const body = copyFields(risk, [
        "reqId", "title", "description", "probability", "impact", "versionId", "demandId",
        "taskId", "ownerUserId", "response", "reviewDate", "status", "closeNote"
      ]);
      applyGiven(body, args, {
        projectId: "reqId",
        title: "title",
        description: "description",
        probability: "probability",
        impact: "impact",
        versionId: "versionId",
        demandId: "demandId",
        taskId: "taskId",
        ownerUserId: "ownerUserId",
        response: "response",
        reviewDate: "reviewDate",
        status: "status",
        closeNote: "closeNote"
      });
      body.revision = risk.revision === undefined || risk.revision === null ? 0 : risk.revision;
      if (!body.reqId || !body.title || !body.probability || !body.impact) {
        throw new ToolError("编辑风险需要 reqId、title、probability、impact，请刷新后重试");
      }
      request.body = body;
      return request;
    }
  },
  {
    name: "set_reminder",
    method: "POST",
    description:
      "设置提醒（对象类型 + 对象 ID + 提醒时间 + 收件人）；传 reminderId 时改为调整提醒时间 / 说明 / 收件人。" +
      "需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        reminderId: { type: "string", description: "提醒 ID；传了表示调整已有提醒" },
        objectType: { type: "string", description: "对象类型，如 task / demand / doc" },
        objectId: { type: "string", description: "对象 ID" },
        title: { type: "string", description: "提醒标题，120 字以内" },
        fireAt: { type: "string", description: "提醒时间 yyyy-MM-ddTHH:mm:ss" },
        recipientIds: { type: "array", items: { type: "string" }, maxItems: 20, description: "收件人账号 ID" },
        note: { type: "string", description: "备注，200 字以内" }
      },
      required: ["workspaceId"],
      additionalProperties: false
    },
    build: (args) => {
      if (args.reminderId !== undefined && args.reminderId !== null && String(args.reminderId).trim() !== "") {
        return {
          method: "PATCH",
          path: `/api/reminders/${encodeURIComponent(String(args.reminderId).trim())}`,
          query: { workspace: need(args, "workspaceId") },
          body: compact({ fireAt: args.fireAt, note: args.note, recipientIds: args.recipientIds })
        };
      }
      return {
        path: "/api/reminders",
        query: { workspace: need(args, "workspaceId") },
        body: compact({
          objectType: args.objectType,
          objectId: args.objectId,
          title: args.title,
          fireAt: need(args, "fireAt", "提醒时间"),
          recipientIds: args.recipientIds,
          note: args.note
        })
      };
    }
  },
  {
    name: "save_category",
    method: "POST",
    description:
      "新建或编辑项目模块（分类）。不传 categoryId 为新建（projectId 与名称必填）；传 categoryId 为编辑，" +
      "工具会先读模块清单再合并名称 / 上级 / 颜色；需要读写令牌。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: workspace,
        projectId: { type: "string", description: "所属项目 ID（后端参数 project），新建必填" },
        categoryId: { type: "string", description: "模块 ID；传了表示编辑" },
        name: { type: "string", description: "模块名称，50 字以内" },
        parentId: { type: "string", description: "上级模块 ID" },
        color: { type: "string", description: "颜色值，如 #4E7CF6" }
      },
      required: ["workspaceId", "name"],
      additionalProperties: false
    },
    build: (args) => {
      if (args.categoryId !== undefined && args.categoryId !== null && String(args.categoryId).trim() !== "") {
        return {
          method: "PUT",
          path: `/api/categories/${encodeURIComponent(String(args.categoryId).trim())}`,
          query: { workspace: need(args, "workspaceId") }
        };
      }
      const projectId = need(args, "projectId", "项目 ID");
      return {
        path: "/api/categories",
        query: { workspace: need(args, "workspaceId"), project: projectId },
        body: compact({
          name: need(args, "name", "模块名称"),
          parentId: args.parentId,
          color: args.color
        })
      };
    },
    prepare: async (args, client, request) => {
      const categoryId = args.categoryId === undefined || args.categoryId === null
        ? ""
        : String(args.categoryId).trim();
      if (!categoryId) {
        return request;
      }
      const categories = await client.get("/api/categories", {
        workspace: args.workspaceId,
        project: args.projectId
      });
      const current = Array.isArray(categories) ? categories.find((item) => item.id === categoryId) : null;
      const body = copyFields(current, ["name", "parentId", "color"]);
      applyGiven(body, args, { name: "name", parentId: "parentId", color: "color" });
      if (!body.name) {
        throw new ToolError("缺少必填参数 name（模块名称）");
      }
      request.body = body;
      return request;
    }
  }
];

const BY_NAME = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]));

export function findTool(name) {
  return BY_NAME.get(name);
}

/** 执行一个工具，返回给 MCP 客户端的文本（后端 data 字段的 JSON） */
export async function runTool(spec, args, client) {
  let request = spec.build(args || {});
  if (spec.prepare) {
    request = (await spec.prepare(args || {}, client, request)) || request;
  }
  const method = String(request.method || spec.method || "GET").toUpperCase();
  const query = request.query || {};
  const body = request.body || {};
  let data;
  if (method === "POST") {
    data = await client.post(request.path, query, body);
  } else if (method === "PUT") {
    data = await client.put(request.path, query, body);
  } else if (method === "PATCH") {
    data = await client.patch(request.path, query, body);
  } else {
    data = await client.get(request.path, query);
  }
  return JSON.stringify(data, null, 2);
}