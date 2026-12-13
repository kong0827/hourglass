# 沙漏 MCP 侧车（P0-2）

一个独立的 Node 进程，把沙漏的 HTTP 接口包成 MCP 工具，供 Qoder 等支持
Streamable HTTP 的客户端直接调用。侧车不直连数据库，只带一个个人访问令牌调用
后端 `/hourglass/api/**`；权限仍由后端按令牌所属账号复核。

- 传输：Streamable HTTP（无状态），默认 `http://127.0.0.1:8788/mcp`
- 工具：26 个只读工具 + 37 个写工具，见下表；另有通用只读 `read_api` 覆盖未单独封装的页面查询
- 令牌：`HG_API_TOKEN`（`hg_...`，在个人设置 → 访问令牌创建；写工具需要「读写」令牌）
- 防护：未设置 `HG_MCP_KEY` 时只接受本机回环请求；设置后所有调用方都必须带
  `Authorization: Bearer <HG_MCP_KEY>`。经 nginx 反代时源地址也是回环，**对外暴露必须设置 `HG_MCP_KEY`**。
- 边界：侧车工具集只映射受控 OpenAPI 白名单，与产品内 AI 助手的写意图是两套边界。助手新增的动作（如分支人工判定、从工作项转风险、甘特基线、发布准备）不会自动出现在 MCP 工具里；要对外开放需同时进 5.1 写白名单并在此新增工具。

## 启动

```bash
cd tools/mcp/hourglass-mcp
npm install                 # 只在首次或依赖变更时执行
HG_API_BASE=http://127.0.0.1:8080/hourglass \
HG_API_TOKEN=hg_xxx \
HG_MCP_KEY=换成足够长的随机串 \
npm start
```

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HG_API_BASE` | `http://127.0.0.1:8080/hourglass` | 后端根地址，必须含 context-path |
| `HG_API_TOKEN` | — | 必填，个人访问令牌 |
| `HG_MCP_HOST` | `127.0.0.1` | 监听地址；非回环时必须设置 `HG_MCP_KEY` |
| `HG_MCP_PORT` | `8788` | 监听端口 |
| `HG_MCP_PATH` | `/mcp` | MCP 路径 |
| `HG_MCP_KEY` | 空 | 调用侧车所需密钥；空=仅限本机回环 |
| `HG_TIMEOUT_MS` | `15000` | 单次后端请求超时 |

健康检查：`GET /health` → `{ok,service,version,tools}`（不含令牌）。

## 接入 Qoder

在 MCP 设置里新增一个 HTTP 服务器（字段以当前 Qoder 版本为准，下面是通用形态）：

```json
{
  "mcpServers": {
    "hourglass": {
      "url": "http://127.0.0.1:8788/mcp",
      "headers": { "Authorization": "Bearer 侧车的HG_MCP_KEY" }
    }
  }
}
```

工具描述里写死了两步约定：先 `list_workspaces`，再带 `workspaceId` 调其他工具
（落 HTTP 是 `?workspace=`；`my_tasks` 跨空间，不需要空间）。

## 工具清单

| 工具 | 后端接口 | 关键参数 |
| --- | --- | --- |
| `list_workspaces` | `GET /api/workspaces` | — |
| `list_projects` | `GET /api/projects` | 分页 |
| `query_tasks` | `GET /api/tasks/list` | q、owners、pris、tags、types、versions、due、sort、open、分页 |
| `get_task` | `GET /api/task/{id}` | taskId |
| `task_logs` | `GET /api/tasks/{id}/logs` | taskId、分页 |
| `list_demands` | `GET /api/demands` | projectId、status、q、pris、kinds、versionId、分页 |
| `get_demand` | `GET /api/demands/{id}` | demandId |
| `demand_tasks` | `GET /api/demands/{id}/tasks` | demandId、分页 |
| `list_docs` | `GET /api/req-docs` | projectId、categoryId、keyword、spaceOnly、分页 |
| `get_doc` | `GET /api/req-docs/{id}` | docId，返回 HTML 正文 |
| `list_test_cases` | `GET /api/test-cases` | projectId（必填）、status、moduleId、pri、q、排序、分页 |
| `list_versions` | `GET /api/versions` | projectId（必填） |
| `my_tasks` | `GET /api/my-tasks` | view、scope、q、分页 |
| `search` | `GET /api/search` | q、type、limit |
| `read_api` | 任意白名单 `GET /api/**` | path、workspaceId、query、分页；仅 GET，导出 / 附件下载 / AI / 管理端不可用 |
| `list_test_plans` | `GET /api/test-plans` | projectId（必填）、versionId、分页 |
| `get_test_plan` | `GET /api/test-plans/{id}` | testPlanId |
| `test_plan_cases` | `GET /api/test-plans/{id}/cases` | testPlanId、分页 |
| `list_notifications` | `GET /api/notifications` | workspaceId（可选）、filter、分页 |
| `list_activity` | `GET /api/activity` | type、action、actor、from、to、q、分页 |
| `list_milestones` | `GET /api/milestones` | projectId（必填） |
| `list_project_risks` | `GET /api/project-risks` | projectId、status、ownerUserId |
| `list_members` | `GET /api/workspaces/{id}/members` | workspaceId |
| `list_project_sets` | `GET /api/project-sets` | workspaceId |
| `get_version` | `GET /api/versions/{id}` | versionId |
| `list_release_plans` | `GET /api/release-plans` | from、to、projectId、env、status |
| `create_task` | `POST /api/tasks` | title、projectId、itemType、priority、severity、owner、日期；固定建到待处理列 |
| `move_task` | `POST /api/tasks/{id}/move` | taskId、column、reason |
| `update_task` | `PUT /api/tasks/{id}` | 先 GET 合并再提交，带 oldUpdatedAt；标题 / 描述 / 负责人 / 分类 / 日期 / 需求 / 文档 / 版本 / 标签 / 阻塞等 |
| `add_task_comment` | `POST /api/tasks/{id}/comments` | taskId、content、mentionUserIds |
| `log_task_time` | `POST /api/tasks/{id}/timer/{start\|stop\|manual}` | taskId、action；manual 另需 date、minutes |
| `save_subtask` | `POST /api/tasks/{id}/subtasks` 或 `PUT /api/subtasks/{id}` | taskId、title；传 subtaskId 为编辑 |
| `add_dependency` | `POST /api/gantt/deps` | fromTaskId、toTaskId、depType、lagDays |
| `task_action` | `POST /api/tasks/{id}/{cancel\|uncancel\|reopen\|test-claim}` | taskId、action、reason、note |
| `create_demand` | `POST /api/demands` | title、projectId、itemKind、priority、expectDate、acceptText |
| `update_demand` | `POST /api/demands/{id}/{action}` | demandId、action、note；排期类可带 versionId / 计划日期并自动取 revision |
| `update_demand_fields` | `PUT /api/demands/{id}` | 先 GET 合并再提交，带 revision；标题 / 描述 / 项目 / 来源 / 优先级 / 分类 / 日期 / 验收 / WSJF / 评审人 |
| `add_demand_comment` | `POST /api/demands/{id}/comments` | demandId、content、parentId、mentionUserIds |
| `attach_demand_doc` | `POST /api/demands/{id}/docs` | demandId、docId |
| `create_doc` | `POST /api/req-docs` | title、projectId、format、content、status、visibility |
| `update_doc` | `PUT /api/req-docs/{id}` | 先 GET 合并再提交，带 updatedAt；sheet 自动取工作簿快照 |
| `add_doc_comment` | `POST /api/req-docs/{id}/comments` | docId、content、quoteText / quoteStart / quoteEnd、parentId |
| `create_test_case` | `POST /api/test-cases` | title、projectId、demandId、steps、tags、taskIds |
| `update_test_case` | `PUT /api/test-cases/{id}` | 先 GET 合并再提交；步骤与关联工作项可按需替换 |
| `run_test_case` | `POST /api/test-cases/{id}/runs` | caseId、status、note、environment、planId |
| `file_case_defect` | `POST /api/test-cases/{id}/defect` | caseId、runId、severity、title、foundVersionId |
| `review_test_case` | `POST /api/test-cases/{id}/{review-submit\|review-decision}` | caseId、action（submit / approve / reject）、note |
| `create_test_plan` | `POST /api/test-plans` | name、projectId、versionId、计划时间、executorUserId |
| `update_test_plan` | `PUT /api/test-plans/{id}` | 先 GET 合并再提交，带 updatedAt |
| `set_test_plan_status` | `PUT /api/test-plans/{id}/status` | testPlanId、status；从 done 回退需 reason |
| `add_test_plan_cases` | `POST /api/test-plans/{id}/cases` | testPlanId、caseIds |
| `assign_test_plan_cases` | `POST /api/test-plans/{id}/cases/assign` | testPlanId、caseIds、assigneeUserId |
| `run_test_plan` | `POST /api/test-plans/{id}/runs` | testPlanId、caseIds、status、requestKey（幂等） |
| `create_version` | `POST /api/versions` | name、projectId、日期、taskIds、projectIds |
| `update_version` | `PUT /api/versions/{id}` | 先 GET 合并再提交，带 revision |
| `version_action` | `POST /api/versions/{id}/{start\|close}` | versionId、action；close 需 reason |
| `attach_version_doc` | `POST /api/versions/{id}/docs` | versionId、docId |
| `create_milestone` | `POST /api/milestones` | kind、projectId、versionId / taskIds、targetDate |
| `update_milestone` | `PUT /api/milestones/{id}` | 先 GET 合并再提交，带 revision |
| `milestone_action` | `POST /api/milestones/{id}/{reschedule\|achieve\|revoke}` | milestoneId、action、targetDate / reason |
| `save_risk` | `POST /api/project-risks` 或 `PUT /api/project-risks/{id}` | riskId 为空为新建；编辑先 GET 合并并带 revision |
| `set_reminder` | `POST /api/reminders` 或 `PATCH /api/reminders/{id}` | reminderId 为空为新建；编辑可改时间 / 说明 / 收件人 |
| `save_category` | `POST /api/categories` 或 `PUT /api/categories/{id}` | categoryId 为空为新建（需 projectId）；编辑先读模块清单合并 |

`limit` 在工具层封顶 100；工具返回后端 `data` 字段的 JSON，错误信息直接可读
（401 令牌失效、403 越权、404 不存在或无权、429 限流）。

写工具覆盖工作项编辑 / 评论 / 工时 / 检查项 / 依赖 / 终态动作、需求字段与流转 / 评论 / 挂文档、
文档新建与编辑 / 评论、用例新建 / 编辑 / 执行 / 转缺陷 / 评审、测试计划、版本、里程碑、风险、
提醒与模块；需要「读写」令牌。删除、回收站清理、成员与权限、空间设置、自动化、发布执行
与管理端仍在白名单外，令牌调用会 403。

## 部署

生产建议用 systemd 管进程（`HG_MCP_KEY` 写进环境文件，权限 600）：

```ini
[Unit]
Description=Hourglass MCP sidecar
After=network.target hourglass.service

[Service]
WorkingDirectory=/opt/hourglass/tools/mcp/hourglass-mcp
EnvironmentFile=/etc/hourglass/mcp.env
ExecStart=/usr/bin/node src/server.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

nginx 反代 `location = /mcp` 到 `127.0.0.1:8788`，关掉缓冲（响应可能是 SSE 流），
再按 IP 限流；侧车自身不存业务权限，令牌级限流与写白名单由后端兜底。示例见 `deploy/nginx-hourglass.conf`。

## 测试

```bash
npm test        # 26 例：参数映射、read_api 路径与空间校验、写工具请求体与先读后合并、错误口径、鉴权、MCP 握手与调用
npm run e2e     # 真实链路：登录 → 建只读/读写令牌 → 侧车 → 列空间/查任务/读文档 →
                #            只读写 403、读写写工具到业务校验 → 撤销后 401
```

E2E 需要本地后端已启动，默认 `admin/admin123`，可用 `HG_E2E_USER` / `HG_E2E_PASS` /
`HG_E2E_BASE` / `HG_E2E_MCP_PORT` 覆盖；跑完会撤销本次令牌（失败时也会清理）。