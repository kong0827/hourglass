# 更新日志

本文件记录沙漏 Hourglass 的版本变更，格式参考 Keep a Changelog，版本号遵循语义化版本。

> 说明：公开仓库的历史是 2026-11-07 为开源发布整理的一次性提交，1.0.0 之前的开发过程未纳入版本历史；数据库结构变更以 `sql/NN_*.sql` 增量脚本编号为准，基线为 `sql/baseline/01_schema_full.sql`。
>
> 发布状态：条目只描述该次变更，不代表已上线。SW v142–v145 批次已于 2026-11-11 06:47 随 `fa8c2ec` 发布（SW v145，库 54 表）；SW v146 前端批次已于 2026-11-11 08:05 随 `0d0298f` 发布；SW v149 前端批次已于 2026-11-11 15:19 随 `60cf3b5` 发布；SW v150 前后端批次已于 2026-11-11 19:55 随 `47d5b3e` 发布，20:03 由 `3f175ba` 补发后端审计修正；SW v155 前后端批次（含 SQL 68，库 55 表）已于 2026-11-12 00:40 随 `94ef4e2` 发布；线上巡检第 1 轮修复（SW v156，jar+前端）已于 06:24 随 `6e4d7e7` 发布，第 2 轮修复（SW v157，仅前端）已于 06:51 随 `d60c6b1` 发布；SW v159 前后端批次（含 SQL 69，库 56 表）已于 2026-11-12 08:46 随 `08c317c` 发布；SW v197 前后端批次（含 SQL 70–83，库 64 表）已于 2026-11-14 09:59 随 `3014125` 发布，并重灌全量模拟数据；SW v204 前后端批次（含 SQL 84–89，库 66 表）已于 2026-11-14 15:31 随 `9086f6d` 部署（该提交仅在本地，尚未推送远端）；SW v235 前后端批次（计时明细项目跳转、文档深链修复）已于 2026-11-15 07:52 随 `52b55c9` 发布，生产库按 72 表基线重建并重灌演示数据（旧库与附件备份在 `/opt/hourglass/backup/pre-rebuild-20261115-003748.*`）；SW v242 前后端批次（文档可见范围 + 交互审计六场景，含 SQL 98–99，库 72 → 75 表）已于 2026-11-15 13:41 随 `7b9b8ce`/`9a8e478` 部署上线（部署前整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261115T054113-*.sql.gz`），两远端 main 已同步。回读结果见本节及「线上 payload 校正」节的发布记录；SW v243 前后端批次（项目目录多级与嵌套分组、文档分类默认可见范围、选区 AI，含 SQL 100–101）已于 2026-11-15 18:52 随 `24ad84f` 部署上线，线上回读 SW v243、jar 时间 18:53，库 75 表且 100 / 101 的列均存在；SW v256 前后端批次（用例列表 IA、Excel 导入导出、投入结构正名与清单筛选，无 SQL）已于 2026-11-15 23:35 随 `e46faf2` 部署上线，两远端 main 已同步；SW v257 前后端批次（首屏加载优化、模板预置目录、文档口径同步，无 SQL）已于 2026-11-16 07:28 随 `e60d7f1` 部署上线，两远端 main 已同步；本轮前后端批次（导航 P0/P1、沙漏说、审计 P1/P2、发布准备推送预览与消息行密度，含 SQL 115–123，库 80 → 94 表）已于 2026-11-24 08:28 随 `c72e2cc` 部署上线（SW 内容哈希 `hourglass-shell-1f19fe8af8f5`），并重灌 2026-11-24 版模拟数据；「我发起的并入工作项 + 摆件让位修复」批次（含 SQL 124，库保持 94 表）已于 2026-11-24 12:56 随 `d46bdfa` 部署上线（SW 内容哈希 `hourglass-shell-24abcf91ab34`）；「行内直改扩展 / 需求类型与评审人 / 周回顾明细抽屉 / 指派邮件快照」批次（无 SQL）已于 2026-11-24 16:03 随 `66eae59` 部署上线、16:13 由 `c17869c` 补发 jar（邮件摘要缩短），SW 内容哈希 `hourglass-shell-1abb31ec88a1`；18:51 又随 `ac4fa90` 补发 jar（指派邮件去掉类型与优先级），前端随文档提交整包重传，SW 未变；「全链路可追溯文案 / 多产品接入与对外 API 设计附件 / 全局搜索最近访问」批次（含 SQL 137–139，库保持 99 表）已于 2026-11-28 17:14 随 `6f09c26` 部署上线（SW 内容哈希 `hourglass-shell-a9ed64adf166`，部署前整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261128T091231-*.sql.gz`，回读三列均存在；该提交仅在本地，尚未推送远端）。「风险登记 / 组合概览路线图 / 成员负载工作日折算 / 交付报告归组 / 上传口径配置化」前后端批次（含 SQL 146，库 106 → 107 表）已于 2026-11-29 21:07 随 `c1b1558` 部署上线（SW 内容哈希 `hourglass-shell-2c19c63660e9`，部署前整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261129T130230-*.sql.gz`），两远端 main 已同步。「会话有效期 / 出站超时 / 分享链接天数可配置」前后端批次（无 SQL，库保持 107 表）已于 2026-11-29 21:37 随 `b13aa42` 部署上线（SW 内容哈希 `hourglass-shell-59d623da64cc`），两远端 main 已同步。SW v307 前后端批次（AI 计划卡与文档摘要问答、附件正文搜索、用例增强、分享补强与部门筛选，含 SQL 147–157，库 107 → 113 表）已于 2026-12-01 03:14 随 `e928509`/`b6dd303` 部署上线（SW 内容哈希 `hourglass-shell-b4bc252a3e2b`，部署前整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261130T191346-*.sql.gz`），两远端 main 已同步。「AI 渗透七屏与关联治理周扫 / 文档成文与陈旧修订 / 周报草稿」前后端批次（含 SQL 167–173，库 122 → 127 表）已于 2026-12-03 11:02 随 `ec87f38`（含清理与原型归档提交 `c4def30`/`62babaa`）部署上线（SW 内容哈希 `hourglass-shell-9fb28f60bc8d`，部署前整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261203T025952-*.sql.gz`），两远端 main 已同步。「项目集公共区文档集内跨项目引用 / 构建部署原型归档 / 受限成员引用与项目名显示修复」前后端批次（含 SQL 174–178，库 127 → 131 表）已于 2026-12-03 21:51 随 `59c34a4`（含 `ed15784`/`1684662`/`f9c18e7`）部署上线（SW 内容哈希 `hourglass-shell-ae97e8c05b71`，部署前整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261203T135111-*.sql.gz`），两远端 main 已同步。「文档所见即所得 / 文档评论 AI 与附件 / 目录自动折叠 / 项目集版本覆盖多项目」前后端批次（含 SQL 179–180，库 131 → 133 表）已于 2026-12-05 06:26 随 `137d6075` 部署上线（分支 `feat/doc-wysiwyg`，SW 内容哈希 `hourglass-shell-d3d45e66d0eb`，部署前整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261204T222609-*.sql.gz`，回读 133 表且 `app_notification.ref_sub_id`、`version_project`、`version_release_project` 均存在；该提交仅在本地，尚未推送远端）。「文档阅读页排版对齐 / 移动端评论侧栏堆叠 / AI 发布计划续补保留上一版字段」批次（无 SQL，库保持 133 表）已于 2026-12-06 07:01 随 `2dca239d` 部署（仅重发 jar；前端与线上一致，SW 内容哈希保持 `hourglass-shell-d3d45e66d0eb`）。「文档阅读页就地编辑与布局重排」前后端批次（无 SQL，库保持 133 表）已于 2026-12-06 08:00 随 `788ba574` 部署（jar+前端重发，SW 内容哈希 `hourglass-shell-7d540c2b9df0`；该提交仅在本地 `feat/doc-wysiwyg`，尚未推送远端）。「文档导入导出保真」前后端批次（无 SQL，库保持 133 表）已于 2026-12-06 21:52 随 `c4856ee3` 部署（jar+前端重发，SW 内容哈希 `hourglass-shell-1f7253b5eff2`；该提交仅在本地 `feat/doc-wysiwyg`，尚未推送远端）。「文档整页编辑评论抽屉 / 阅读页字数 / 回收站可见范围」前后端批次（无 SQL，库 137 表）已于 2026-12-08 20:10 随 `57e47df8` 部署到 `43.156.155.204`（jar+前端，并补跑待发幂等脚本 183–185；SW 内容哈希 `hourglass-shell-07f91a3412cc`，jar sha256 前 16 位 `7f837fa8471676c5`；回读 `task_comment.edited_at`、`SPRING_SESSION`/`SPRING_SESSION_ATTRIBUTES`、`version_comment` 均存在）。「服务端 PDF 导出 / 批量导出 / 模板中心」（`fc3b151f`）与「文档关注与新评论通知」等含 SQL 186–193 批次已随 2026-12-09 深夜两轮部署上线（库 137 → 144 表，线上回读 `req_doc_watch` 存在）；「12-09 全量批次」（`c4ea7e61`）已随 12-09 22:54 部署；「阅读态双击就地编辑无感换装与窄屏排版 / 只读洞察卡与全站全链路 UIUX 修复批次 0–3」前后端批次（无 SQL，库保持 144 表）已于 2026-12-10 08:49 随 `f37c3561` 部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-e02db9474c0f`，部署前 checkpoint `checkpoint-20261210T004855-1796863735971393000-5a62c6ece7f78ec391aae4bfe145fe57`；健康 db up、管理员登录正常、启动日志无 ERROR、前端校验文件哈希与本地一致）。「12-10 拉取积压批次（侧栏「版本」入口、发布计划取消、Univer 导出 Markdown、版本 AI 用例明细、计划检查转待办、AI 页面上下文收口 4–7）」与「文档阅读页空闲预热编辑器」前后端批次（无 SQL，库保持 144 表）已于 2026-12-10 20:21 随 `dcf3400c` 部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-3b3cde68dc36`，jar sha256 前 16 位 `b72af3f9807e8a45`；健康 db up、管理员登录正常、启动日志无 ERROR、前端校验文件哈希与本地一致，线上 `requirements.js` 39 处预热实例标记、`doc-editor.js` 含 `prewarmDocWorker`）。「集级版本链路修复 A–D / 复盘周期下钻与 AI 复盘对话 / 文档新阅读 Vditor / 测试计划向导 / 导航改名 / API-MCP 写能力扩容」前后端批次（无 SQL，库保持 147 表）已于 2026-12-12 12:19 随 `cb411877` 部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-fe3eb4757235`，jar sha256 前 16 位 `dc5ab126d9558699`；健康 db up、管理员登录正常、启动日志无 ERROR、助手手册索引恢复 208 节）。「文档编辑器增强 / 参与讨论 / 评论通知摘要 / 关注内容更新 / Word 高亮块」前后端批次（含 SQL 197，库保持 147 表）已于 2026-12-12 18:43 随 `3bbce1bb`/`09323b34`/`53d4cdc9`/`b9eb68ae`/`d97f04f9` 部署到 `43.156.155.204`（jar sha256 前 16 位 `ac942f5e29181e20`，SW 内容哈希 `hourglass-shell-5b5b7eec1ba6`；健康 db up、管理员登录正常、JDBC=hourglass、启动日志无 ERROR、SQL 197 两列与关键文件哈希回读通过；`index.html` 首次校验的瞬时旧响应已经磁盘与三次 HTTP 复核排除）。「文档页签空间统一配置 / 工作项时间线与回收站 / 文档保存交互 / 表格右键菜单与排序筛选 / 代码块语言下拉」前后端批次（含 SQL 203–205，库保持 148 表）已于 2026-12-13 17:41 随 `530fd869`（含代码块语言 `32682c80`）部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-a4fd10e8b842`，jar sha256 前 16 位 `5c64495905e1dbed`；健康 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR、助手手册索引 208 节、SQL 203–205 的列与索引回读存在；`index.html` 首次校验的瞬时旧响应已经磁盘与 HTTP 复核排除）。「发布体检结论条 / 测试计划智能回归范围 / 项目与版本链路体检」前后端批次（无 SQL，库保持 148 表）已于 2026-12-13 19:12 随 `1ae1ce87` 部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-7e07c1f5bc80`，jar sha256 前 16 位 `5c6ff49d44a7c254`；健康 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR；gitee main 已同步，GitHub 推送因本机凭据/网络不可用未完成）。「看板复盘修复、术语与严重度统一、发布判定 AI 与文档页签更名」前后端批次（无 SQL，库保持 148 表）已于 2026-12-13 21:03 随 `f5cc178f` 部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-6c65cf0a8c62`，jar sha256 前 16 位 `c301e1bf382f36ba`；健康 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR；GitHub 与 gitee 两远端 main 均已同步）。「AI 信任层与阶段 1 规则能力 / 助手文件生成测试用例与文档正文来源留痕 / 语义检索 RAG、CI 结果回传与阶段 3 自动化治理」前后端批次（含 SQL 206、210、211，库 148 → 156 表）已于 2026-12-16 07:06 随 `6ece177c` / `1802d3eb` / `64face6a`（干净 worktree，基于 `4412c2a5`）部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-9d94c7c273fe`，jar sha256 前 16 位 `77c71fdf2b66f66b`；健康 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR）。「文档合并波次收口 / 首屏性能真实优化与预算门禁 / 文档表格续写与历史页头修复」前后端批次（含 SQL 207、208、212、213、214，库 156 → 159 表）已于 2026-12-16 12:00 随 `09ece78b`（含 `35e3965f`、`c36df957`，合并 `feat/doc-wave2` 与 `feat/doc-p1p2`）部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-a122b3dd335f`，jar sha256 前 16 位 `9ce27fc0ab517213`；健康 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR、SQL 新增列与三张新表回读存在）。「企微消息记录与消息卡片口径 / 已发布文档编辑权限 / 文档选区与全文 AI 格式化 / 文档关联选择器推荐 / 测试与报告分页治理 / 文档粘贴保真修复」前后端批次（含 SQL 215–219，库保持 159 表）已于 2026-12-16 19:43 随 `94db3c99`（拉取 `1703ee88`，含 `94db3c99` 预缓存与 modulepreload 补丁）部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-0f0d57a036cc`，jar sha256 前 16 位 `52ede28ea779e96c`；健康 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR、SQL 215–219 回读通过）。此后如再改动工作区，以最近一条发布记录为准。

## 2026-12-18 · 发布记录：助手表格语义导入（缺陷 / 需求 / 文档）与文档粘贴可编辑增强上线（jar + 前端，无 SQL）

- **范围**：`c8107cb4`——AI 助手表格语义导入缺陷 / 需求 / 文档（多轮追问、确认台编辑与批量设置、50 条分批创建）、文件转测试用例增强（大文件截断重试、表格模式确认台），以及文档粘贴可编辑增强（懒加载图片、内联 SVG、底色高亮段落与图片块对齐转为可编辑内容）。2026-12-18 19:00 CST 部署到 `43.156.155.204`（无 SQL 改动，数据库步骤跳过）。
- **产物**：线上 jar sha256 前 16 位 `2f9df475321c3d58`；前端 tar sha256 前 16 位 `e311e2065e351d03`，SW 内容哈希 `hourglass-shell-7b6b99e33912`；回滚 checkpoint `checkpoint-20261218T105950-1797591590506359000-b492b7f292a53a98107f71daad0b15d1`。
- **校验**：部署脚本健康 `db=up`、前端入口 200、线上 jar 与本地一致、校验文件逐个哈希一致、管理员登录正常、JDBC=hourglass、启动后 0 ERROR；回读线上 `ai-import.js`、`ai-case-apply.js`、`doc-paste-svg.js`、`assistant.js`、`assistant.css`、`doc-markdown.js` 哈希与本地一致，助手手册索引已加载，`/api/ai/table-import/apply` 未登录返回 403。本地相关后端测试类与 E2E `ai-table-import.mjs`、`assistant-file-cases.mjs`、`ai-case-file-import.mjs` 全过，仓库检查脚本通过。提交仅在本地，尚未推送远端。

## 2026-12-18 · 助手表格语义导入（缺陷 / 需求 / 文档）与文档粘贴可编辑增强（前后端，无 SQL，未提交未部署）

- **助手表格语义导入**：AI 助手收到表格文件（xlsx / xls / csv）后按表头语义识别要导入成缺陷、需求、文档或测试用例；表头不规范或缺失时按同义词打分并宽松补齐默认值，未映射列与解析提示在确认台展示。目标、所属项目或标题列无法确定时发起多轮追问，支持快捷选项回复并沿 `pendingImportId` 续接，30 分钟过期且按账号与空间隔离；确认前不写入任何数据。
- **导入确认台**：缺陷 / 需求 / 文档草稿只保存在内存里，自动弹出确认台；支持项目切换（服务端已解析的只读项目保留为候选项）、20 条分页、跨页勾选、逐条修改与详情编辑（缺陷：优先级 / 严重度 / 负责人 / 截止日期 / 模块 / 环境 / 复现步骤 / 描述；需求：优先级 / 类型 / 模块 / 来源 / 期望日期 / 验收标准 / 描述；文档：分类 / 负责人 / Markdown 正文）、批量设置选中条目与 `已调整` 标记。创建时按 50 条分批调用 `POST /api/ai/table-import/apply`，展示进度与部分失败原因，成功后按目标刷新当前视图并回写对话记录。
- **文件转测试用例增强**：表格解析复用表格元数据（表头行、跳过行、未映射列），大文件读取放宽与截断重试，确认台支持逐条修改、批量设置与分批创建。
- **文档粘贴可编辑增强**：企微 / 公众号 / 飞书粘贴内容中的懒加载图片（`data-src` 等）、内联 SVG 图标、仅带底色的高亮段落、仅含图片块的对齐与中性底色容器优先转为可编辑内容（SVG 按需栅格化为图片附件），不再整块锁成只读 HTML；新增对应回归脚本。
- **校验**：助手导入相关后端 `AiTableImportServiceTest`、`AiAssistantServiceTest`、`AiAssistantAttachmentServiceTest`、`AiTestCaseServiceTest`、`AiDraftAdjustServiceTest` 通过；E2E `ai-table-import.mjs`、`assistant-file-cases.mjs`、`ai-case-file-import.mjs` 全部通过；`check-docs.py`、`check_baseline_drift.py`、`check-assets.js`、`perf-budget.js`、`gen-modulepreload.js --check`、`stamp-sw.js --check` 通过。

## 2026-12-18 · 发布记录：业务线索池、导航返回栈与富文本粘贴等批次上线（jar + 前端；SQL 222 已先上库）

- **范围**：`43937f79` 业务线索池与匿名提线索、注册申请审批（SQL 222 先行部署于 16:52，库 161 → 164 表）；合入远端 `origin/main`（`d865fa4b`，经 `7b945b7e` 合并，含导航返回栈与详情就地打开、日期选择器浮层裁切修复、富文本粘贴表格与 HTML 块预览、缺陷回归动作放开、待我处理交接测试分区、版本 AI 跳过原因口径等 14 个提交）；`152577cb` 列表「整理成文档」改为按需加载，收回首屏 JS 预算（600 KB 内剩余 3.9 KB）。2026-12-18 17:08 CST 部署到 `43.156.155.204`（16:52 曾先发线索池批次）。
- **冲突处理**：合并仅 `CHANGELOG.md` 一处冲突，两侧条目均保留；`sw.js` 自动合并后同时保留 v361 与新增预缓存项 `intake.css` / `intake.html`；`router.js` / `search-palette.js` / `demands.js` 两侧改动均核对保留。
- **产物**：线上 jar sha256 前 16 位 `703277721c54f025`；前端 414 个文件（与本地逐文件哈希一致），SW 内容哈希 `hourglass-shell-84a599a1b16a`；回滚 checkpoint `checkpoint-20261218T090524-1797584724631859000-b42e1bcf19a314593e1875428d2c8d5b`（16:52 批次备份 `hourglass-pre-deploy-20261218T085216-...sql.gz`）。
- **校验**：本地 JDK 8 全量后端测试 3239 项 0 失败 0 错误 0 跳过；`check-docs.py`、`check_baseline_drift.py`、`check-assets.js`、`perf-budget.js`、`gen-modulepreload.js --check`、`stamp-sw.js --check` 全部通过。线上健康 `db=up`、入口 200、`intake.html` 200、管理员登录正常、JDBC=hourglass、启动后 0 ERROR、库保持 164 表。上述提交仅在本地，尚未推送远端。

## 2026-12-18 · 业务线索池与匿名提线索、注册申请审批（前后端 + SQL 222，未提交未部署）

- **范围**：需求池前的轻量收件层「线索池」——业务方（销售 / 客服 / 实施 / 内部）可一句话提交线索，不选项目、不填验收标准；产品在「待梳理」里查重、合并、转需求或不采纳，提交人收到回告。线索与需求双向可跳转。
- **数据**：`sql/222_demand_lead.sql` 新增 `demand_lead`（线索，`XS-001` 编号走 `number_seq` 的 `lead` 序列）、`demand_lead_log`（处理记录）、`lead_registration`（注册申请），库 161 → 164 表；基线已折叠。
- **后端**：`/api/leads` 分页列表 / 汇总 / 详情 / 处理记录 / 新建 / 转需求（新建或关联已有需求，原子写入需求池）/ 合并 / 不采纳；转需求或不采纳时对已注册提交人发站内通知（复用 `demand_status` 偏好），对匿名带邮箱的提交人直接发邮件回告；查重提示基于现有文本相似度规则，只提示不阻断。审批接口 `GET/POST /api/leads/registrations` 仅空间主 / 管理员可用：通过后生成唯一登录名与 12 位初始密码、创建账号（或关联已有账号）并加入当前空间、按邮箱回填匿名线索的提交人、把账号信息邮件发到申请邮箱；SMTP 未启用时返回一次性初始密码供人工转告。公开接口 `/api/public/intake/**` 供未登录业务方查看空间名称、提交线索与发起注册申请（CSRF 保持开启）。
- **前端**：侧栏「规划」下新增「线索池」视图（待梳理 / 已转需求 / 已合并 / 不采纳 / 全部 / 我的线索 / 注册申请），支持搜索、来源筛选、分页加载更多、批量选择合并、线索详情层（AI 查重提示、关联需求、处理记录时间线）、转需求 / 合并 / 不采纳弹窗、复制线索收集链接；需求详情增加「来源线索」回链，线索详情可跳转需求详情。新增公开页 `intake.html?ws=<空间ID>`（提交线索时可选「同时申请开通账号」或仅申请账号），登录页增加入口；`⌘K` 记一条支持切换到「业务线索」。

## 2026-12-18 · 待我处理交接测试移出与已提测等待中（前后端，无 SQL，未提交未部署）

- **交互**：工作项开发完成并进入待测试 / 测试中后不再占用「我的工作 → 待我处理」的页签计数与「先做」简报，改归入待我处理底部默认收起的「已提测等待中」分区；被退回待处理 / 进行中、被阻塞，或测试负责人被指派为本人时自动回待办。未指派测试负责人（`test_owner` 为空）的条目在分区标题与提示条计数，点「只看未指派项」就地筛选，点行进详情补人；页头与「先做」结论条在有待办时追加「另有 N 项已提测等待中」；等待项不占页签数字、不进「先做」，搜索 / 优先级 / 阻塞筛选仍生效，一键稍后按分区扣减。
- **后端**：`GET /api/my-tasks` 新增 `view=waiting`（负责人=我、看板列 `test` / `testing`、未阻塞、测试负责人为空或非我；同样受 openOnly 与稍后排除约束，`nameOnly` 守卫跳过）；`view=pending` 改为「开发负责人且不在未阻塞的 `test` / `testing` 列，或已阻塞」并上「测试负责人=我且在 `test` / `testing` 列」；`GET /api/my-work/counts` 的 `pending` 新增 `waiting`（不计入 `tasks` 与页签数字）。不改表、不加 SQL。
- **校验**：`MyWorkServiceCountsTest`（2 项）、`MyTasksPaginationTest`（5 项，新增 waiting 视图 flag 与稍后过滤用例）全绿；`mine.js` ESM 语法检查通过；接口契约两副本与用户使用手册（`frontend/user-guide.md`、`frontend/用户使用手册.md`）已同步；`check_baseline_drift.py` 通过；`check-docs.py` 仅剩仓库既有 node_modules 与 Windows 绝对路径历史告警，与本次改动无关；`check-assets.js` 的首屏 JS gzip 预算告警为既有超限（本批 `mine.js` 仅增约 1.6 KB gzip）。未打包、未启动服务、未真实点击验证。

## 2026-12-17 · 发布记录：人员选择器 AI 推荐、任意选中提醒与提及记录等批次上线（jar + 前端 + SQL 220–221）

- **范围**：`a3692c9b`（含此前本地提交 `7b851847`、`9a51d383`、`9844bb7e` 等）——人员选择器 AI 推荐、「我发出的提及」与文档 Markdown 正文 @ 提及、任意选中提醒锚点、AI 主动推荐与下一步第一批、需求预检与推荐关联交互收口。2026-12-17 23:02 CST 部署到 `43.156.155.204`。
- **产物**：线上 jar 78M，sha256 前 16 位 `2b9aba426e5846dd`；前端包 26M，线上 SW 内容哈希 `hourglass-shell-0a39338b5eb9`；回滚 checkpoint `checkpoint-20261217T150116-1797519676148533000-14e121dac1f122505d0d6c0f9851d5d8`。
- **数据**：先整库备份再执行 `sql/220_mention_record.sql`（新增 `mention_record`、`mention_record_recipient`）与 `sql/221_reminder_anchor.sql`（`reminder` 新增 `anchor_kind` / `anchor_ref` / `anchor_quote` / `anchor_label` 与 `idx_reminder_anchor`），库 159 → 161 表；脚本回读两项表与四项列/索引均存在。
- **校验**：本地 JDK 8 全量后端测试 3233 项 0 失败 0 错误；`tools/e2e/picker-recs.mjs` 全部通过并更新截图；`check-docs.py`、`check-assets.js`、`check_baseline_drift.py` 通过。线上健康检查 `db=up`、入口 200、SW 与构建一致、管理员登录正常、JDBC=hourglass、启动后日志无 ERROR。

## 2026-12-17 · 人员选择器支持按关联性与负载 AI 推荐（前后端，无 SQL，未提交未部署）

- **交互**：全站人员选择器（负责人 / 执行人 / 评审人 / 测试人 / 提醒与关注人）在普通列表上方置顶「AI 推荐」分组，可推荐多位候选并展示理由与置信度（弱匹配标「建议核对」），注明「按关联性与当前负载推荐，仅供参考；其他成员仍可在下方选择」；点选才写入，不自动指派；搜索时隐藏推荐并入普通分组，接口失败静默退回普通列表；筛选类人员下拉不做推荐。修复滚动弹层内锚点落在视口外时浮层被放到屏幕外的问题。
- **后端**：`GET /api/people/suggestions` 扩展 `role=owner|reviewer|executor|tester|watcher`，按关联历史、相似需求与当前负载打分；`reviewer` 排除当前操作者且要求可写，`executor` / `tester` 要求可测，`watcher` 仅要求可见，`owner` 要求可写；只读、不逐次调用模型、不落库。
- **接入范围**：工作项抽屉（负责人 / 关注人 / 依赖负责人）、分支、风险登记、项目、测试用例、测试计划分派执行人、版本发布执行人与记录人、需求表单与详情（评审人 / 提醒人）等。
- **校验**：后端 `AiAssistantInsightServiceTest` 28 项全绿；`tools/e2e/picker-recs.mjs` 覆盖真实请求与展示、多候选 mock、选中非推荐成员与推荐成员落库、搜索隐藏、失败降级、筛选下拉不触发、浮层留在视口内，截图存 `docs/audit/prototypes/picker-recs/`；接口契约两副本已同步，`check-docs.py`、`check-assets.js`、`check_baseline_drift.py` 通过。

## 2026-12-17 · AI 主动推荐与下一步（第一批：对象页建议条 / 统一推荐关联条 / 上下文化下一步 / 三条高频链路 / 版本页预检卡）（前后端，无 SQL，未提交未部署）

- **后端**：新增只读规则接口，不调用模型、不改数据模型、不新增通知渠道：`GET /api/ai/demand-suggestions`（需求详情关联推荐与可能重复需求）、`GET /api/ai/defect-suggestions`（待处理 / 失败缺陷的回归候选用例与可能重复缺陷，回归候选 ≤4 条并带上次结果）、`GET /api/ai/version-precheck`（提测 / 发布前预检 5 类项：阻塞项、未关闭严重缺陷、相关用例未执行、未关联工作项、文档变更，按阻塞 → 警告 → 信息排序，附通过项 `passedItems`）、`GET /api/ai/link-candidates`（新建需求表单推荐关联文档 / 需求 / 工作项 / 用例，最多 6 条，低置信标 `lowConfidence`）；`GET /api/ai/next-actions` 支持 `objectType/objectId/after` 按对象与情境返回下一步动作（需求保存后 `after=demand.saved` 重排优先「排期 / 查看版本」「生成用例」等），每项为只读入口或草稿动作并附原因。接口契约两副本已同步。
- **前端**：新增 `js/core/ai-proactive.js` 与 `css/ai-proactive.css`（全部规则 `.aip` 作用域，疑似建议用紫、业务确认用主色，支持深色主题），在需求详情、缺陷任务抽屉、测试用例详情与版本页运行时挂载，没有依据、接口失败或全部忽略时不渲染、不占位、不弹错。
  - **对象页建议条**：最多 2 条，附依据 chips 与采纳 / 忽略；采纳先确认再落库并给回执与撤销（如需求采纳只建立关联、不改正文）；忽略存本机 `hg.aiProactive.v1`（用户 + 对象 + 类型，7 天，过期清理，可撤销）。
  - **统一推荐关联条**（新建需求）：默认不勾选，弱匹配标「建议核对」，确认「关联所选（n）」后只记在本次表单，随需求保存写入并回执。
  - **下一步条**：新建需求保存后给出 ≤2 个主按钮与「更多」菜单（每项附原因），AI 拆解 / 排期 / 生成用例等均为草稿或预填入口，必须人工确认；可收起展开。
  - **三条高频链路**：保存新需求 → AI 拆成工作项草稿 → 确认创建后继续下一步；用例执行失败 → 建议条「转缺陷并带入失败信息」（带入失败步骤、环境与截图）→ 确认创建后回执，并可看相似失败 / 加入回归；缺陷修复后任务抽屉建议条列出回归候选用例与上次结果，勾选后「验证任务并关联（n）」，创建后回执明确不自动改写缺陷回归状态且可撤销，同屏给可能重复缺陷建议。
  - **版本页预检建议卡**：显示可处理项计数，按风险等级着色，支持逐项忽略 / 恢复忽略与收起展开，卡底说明「预检不阻断提测与发布」，与洞察收件箱「版本就绪预检」同源。
- **校验**：后端 `AiProactiveServiceTest` 17 项全绿（含文档可见范围与版本覆盖项目过滤）；全量运行 3218 项中 3210 项通过，8 项助手手册资源用例因隔离构建缺 `frontend` 资源目录失败，补符号链接后相关 3 个测试类复跑全绿；`tools/e2e/ai-proactive.mjs` A–F 场景 58 断言全绿且无未捕获控制台异常；`check-docs.py`、`check_baseline_drift.py`、`check-assets.js`、`gen-modulepreload.js --check` 通过；`CACHE_NAME` 为 `hourglass-shell-v360`。
- **文档**：设计文档头部标注已按设计进入产品代码；用户使用手册三副本补 15.4「主动推荐与下一步」。

## 2026-12-17 · 工作项抽屉推荐关联需求改为「选用」语义并补反馈（前端，无 SQL，未提交未部署）

- **交互**：工作项抽屉「推荐关联需求」行尾原写「关联」，实际只是把需求填入表单的「关联需求」字段、并未落库；现改为「选用」，说明补「点『选用』只填入表单，保存工作项后才会建立关联」，点选后 toast「已选入关联需求，保存工作项后生效」；空态按钮「AI 起草并关联」改「AI 起草并选用」，文案同步为建好后选入表单、保存后生效。
- **校验**：`node --check`、`check-docs.py`、`check_baseline_drift.py` 通过；1440×900 真实页面验证新建工作项时推荐行文案、点选用后填入字段并收起面板、toast 提示与无运行时异常；`CACHE_NAME` 为 `hourglass-shell-v360`。

## 2026-12-17 · 需求提交前预审相似需求动作如实化（前后端，无 SQL，未提交未部署）

- **交互**：提交前体检里的相似需求卡片不再出现「关联到已有需求」「合并补充到已有需求」两个只弹提示、实际不落库的按钮；改为「查看已有需求」（打开已有需求详情核对，关闭后回到本次填写）与「忽略」，并同步文案「如果确认重复，可取消本次新建并到已有需求里补充」。基础体检面板里的相似需求说明也从「可以补到这条需求下」改为「建议取消本次新建，到已有需求里补充」。
- **后端**：`POST /api/ai/demand-precheck` 的 `similar[].actions` 由 `link/merge/ignore` 改为 `view/ignore`，`advice` 不再承诺自动关联或合并（当前没有需求互相关联/合并能力）。
- **校验**：后端新增 `AiStage1DemandPrecheckTest`；接口契约两副本已同步，`check-docs.py` 通过；`CACHE_NAME` 为 `hourglass-shell-v359`。

## 2026-12-17 · 文档阅读页「推荐关联」交互优化（前后端，无 SQL，未提交未部署）

- **交互**：推荐行拆出「查看」「关联」两个明确动作——点「查看」打开需求 / 工作项详情核对，点「关联」才写入关联；工作项现在也能从阅读页确认关联；已挂到其他文档的工作项不再给「关联」，改为展示「已关联其他文档」并保留「查看」入口；行首补需求 / 工作项标签与编号，工作项状态走统一中文名（不再出现原始 `done`）；标题旁说明改为「按标题与摘要的字面相似度推荐，查看确认后再关联」。
- **后端**：`POST /api/req-docs/{id}/tasks` body `{taskId}` 把工作项关联到当前文档，只写 `task.req_doc_id` 不改其他字段（条件更新防并发覆盖）；校验文档可见、工作项可查看且项目可写、文档在工作项所属项目或同一项目集内；已挂当前文档幂等，已挂其他文档返回 409 不静默改绑；写审计并推送 `task.changed`。文档推荐接口的工作项 Item 补 `reqDocId`（已挂文档 ID），供前端识别「已关联其他文档」。
- **校验**：后端 `TaskCommandServiceBindReqDocTest`（7 项）、`RelevanceServiceTest`、`RequirementDocControllerRoutingTest`、`TaskCommandService*Test` 全绿；本地 1440 宽真实页面验证已挂其他文档展示、查看打开抽屉、未关联需求 / 工作项点关联落库并移出推荐、无运行时异常；接口契约两副本已同步，`check-docs.py` 通过；`CACHE_NAME` 为 `hourglass-shell-v358`。

## 2026-12-17 · 任意选中提醒（P0：评论 / 正文 / 文档表格锚点 + 打开定位）（前后端，含 SQL 221，未提交未部署）

- **入口与样式**：工作项 / 需求描述、评论正文划选后浮条「提醒」（`.btn.sm.soft` 产品令牌，与原型同规格而非抄像素值），文档 Markdown 正文阅读态划选浮条「提醒」，文档只读表格单击单元格浮条「提醒此单元格」（`.btn.xs.soft`），文档评论菜单「⋯ → 提醒我」传评论锚点，工作项 / 需求 / 版本评论「提醒」入口一并升级为评论锚点；提醒弹层显示锚点卡（位置 label + 引用摘要，随服务端返回刷新）。编辑模式下文档表格不提供锚点入口，Univer 在线文档 / 工作表与列表批量多选留待 P1。
- **后端与 SQL**：`sql/221_reminder_anchor.sql` 给 `reminder` 增 `anchor_kind` / `anchor_ref` / `anchor_quote` / `anchor_label` 四列与 `idx_reminder_anchor` 索引（表数仍 161，存量空串即对象级）。`POST /api/reminders` 支持可选 `anchor {kind, ref, quote}`：工作项 / 需求 `comment|text`、文档 `comment|text|cell`、版本 `comment`；`label` 与评论引用由服务端按库内正文重算（不信任客户端），`text` 空白折叠后 2–500 字且 `ref=t:+12位哈希`，`cell` 校验 `{1–20}!{A1}`，评论须属于该对象；对象级上限 20 条只统计 `anchor_kind=''`，同一锚点另设 5 条上限。新增 `GET /api/reminders/{id}/anchor`（仅设置人 / 在册收件人且对象仍可见，不存在或非参与者 404、失权 403）；`ReminderView.anchor` 返回 `{kind, ref, quote, label, stale}`，锚定提醒 `href` 追加 `&r={reminderId}`；`scheduled_reminder` 站内通知 `ref_sub_id` 写提醒 ID，邮件 / 企微链接同带 `&r=`，投递正文前缀 `关于{label}：{引用≤60字}`，原评论删除追加「（原评论已删除，打开对象查看）」。
- **前端定位与回退**：通知深链 `r=` 与跨空间接力（`openLink.remindId`）先取 `/anchor` 再路由，对象数据 / 评论 / 文档侧栏渲染就绪后按锚点类型统一高亮 2 秒：正文选区走固定定位覆盖层（不往可编辑正文插节点，避免写回）、评论与版本评论 `.hg-anchor-flash`、文档表格单元格定位环；原评论已删除、正文已修改、表格变化时停在对象顶部并给对应提示，提醒本身不删除。Vditor 只读态仍带 `contenteditable` 的 DOM 不再误判为可编辑；`handleGoLink` 对同一次 hash 跳转在部分浏览器同时触发 `popstate` / `hashchange` 做 120ms 去重，避免跨空间确认框被二次调用吞掉；任务锚点定位跳过本地缓存重取最新内容。
- **校验**：后端相关测试 51 项（含 `ReminderAnchorTest` 9 项与 `NotificationEventServiceTest`）全绿；`tools/e2e/any-remind.mjs` 覆盖 A–I 全部场景（工作项描述 / 工作项评论 / 需求描述 / 需求评论 / 文档正文 / 文档评论 / 文档表格单元格 / 版本评论 / 提醒中心锚点行与「打开定位」/ 深链与通知 `ref_sub_id` / 跨空间接力 / 删除评论、改正文、表格变化回退），1440×900 两轮全绿且无控制台异常；`node --check`、`python3 tools/check-docs.py`、`python3 tools/check_baseline_drift.py` 通过。
- **文档与缓存**：接口契约两副本（提醒接口 POST `anchor`、`GET /api/reminders/{id}/anchor`、锚点投递口径）、`sql/README.md` 与基线已同步；`frontend/sw.js` 预缓存补 `js/core/anchor-locate.js` 与 `js/core/selection-remind.js`，`CACHE_NAME` 为 `hourglass-shell-v357`。

## 2026-12-17 · 文档 Markdown 正文 @ 提及（前后端，无 SQL，未提交未部署）

- **正文输入 @ 选人**：新阅读（Vditor）Markdown 正文输入 `@` 或全角 `＠` 弹出成员候选，候选复用 `GET /api/req-docs/{docId}/mention-candidates`（只列对该文档所属项目可见、排除自己），可按显示名 / 用户名 / 组织信息筛选；方向键移动、Enter / Tab 或点击插入纯文本 `@显示名 `（无特殊节点，删除即取消提及），Esc 关闭当前 `@` 片段不立刻重弹；行内代码、围栏代码块、HTML / 公式 / 图表块与只读态不弹。新阅读 live 与预热编辑两个入口都挂同一配置。
- **通知口径**：仅 Markdown 正文（旧版 HTML / Univer 正文不解析），复用 `doc_mention` 偏好与 `task_comment` 站内类型 + 「提到了你」标题后缀、引用 `ref_kind=doc`；仅已发布文档保存时通知本次新增的被提及人，操作者自己与不可见成员不通知；草稿不提醒，发布时补投并按同一文档去重，恢复已发布文档的历史版本同样按发布口径补投（`mention_record` 随恢复后的正文刷新）；通知正文写明「正文中 @ 了你」。解析前剥离围栏代码块、行内代码、图片、链接 URL 与 HTML 标签（保留链接文字），全角 `＠` 归一为 `@`，沿用 `Mentions` 的边界规则。表格单元格提及保持原有逻辑。
- **校验**：后端 `RequirementDocBodyMentionTest`（16 项，含恢复历史版本补投）与 `RequirementDocSheetMentionTest` / `RequirementDocNotifyTest` / `RequirementDocCommentServiceTest` / `RequirementDocServiceNotificationTest` / `RequirementDocVisibilityScopeTest` / `RequirementDocPublishShareTest` 全绿；`tools/e2e/doc-body-mention.mjs` 覆盖候选弹出 / 过滤 / Esc 抑制 / 键盘与鼠标选择 / 全角 ＠ / 代码区不弹 / 自动保存落库与通知 / 去重 / 重开回显 / 草稿发布补投，全绿且无控制台错误。
- **文档**：用户使用手册三副本、接口契约两副本与两份飞书对比文档已同步。

## 2026-12-17 · 通知中心「我发出的提及」（前后端，含 SQL 220，未提交未部署）

- **入口与列表**：通知中心左栏「提及我」下方新增「我发出的提及」，只列当前空间我发出的 @，按发表时间倒序保留最近 90 天；行内展示对象类型标签（工作项 / 文档 / 文档表格 / 需求 / 用例 / 版本）、对象标题、位置（评论 / 正文 / 表格 单元格 B14）、@ 高亮摘要、被 @ 人及未读 / 已读 / — 状态与时间，按今天 / 昨天 / MM-DD 分隔；点一条展开原文引用卡、被 @ 的人、打开原评论 / 打开所在对象，评论删除后记录保留并标记「原评论已删除」，@ 自己与无有效收件人不记。支持对象类型快筛与计数、「被 @ 的人」下拉（切换类型后自动复位不在可选范围内的人选）、空态与失败重试。
- **记录与状态**：SQL 220 新增 `mention_record` 与 `mention_record_recipient`（表数 159 → 161），接入工作项 / 文档 / 需求 / 用例 / 版本评论与文档 Markdown 正文、表格 @；同一对象 + 评论 ID 唯一，编辑原地更新快照与收件人、不重复记，评论删除只标 `comment_deleted`，任务删除与空间清空级联处理；阅读状态按对方站内通知实时派生，每日 03:40 清理过期记录。
- **分页**：`GET /api/notifications/sent-mentions` 的 count 与明细分开查，`offset/limit` 每页默认 20、上限 50，前端「加载更多」；类型计数与被 @ 人筛选项独立查询，收件人及阅读状态只按本页 ID 批量查询，不一次返回全量。
- **校验**：后端 `MentionRecordServiceTest`（11 项）、`RequirementDocSheetMentionTest`（8 项）、`RequirementDocBodyMentionTest`（14 项）与全量 3179 项测试全绿；`check-docs.py` 与 `check_baseline_drift.py` 通过；本地 1440 宽真实页面核对列表 / 展开 / 类型与被 @ 人筛选 / 空态 / 加载更多与状态派生、编辑和删除闭环。
- **文档**：接口契约两副本、用户使用手册三副本、`sql/README.md` 与基线已同步。

## 2026-12-17 · 发布记录：关联推荐 / 附件展示档 / 导入保真与文档边界修复上线（jar + 前端，无 SQL）

- **范围**：`3a5db928`（关联推荐、`/api/similar/check` 扩展 task/case/doc 与导入预检 similar、正文图片 `w=1600` 展示档、文档边界组合修复、AI 主动建议与提醒、首屏 `ai-entry` 预缓存与 SW v353）与 `3f114238`（部署脚本修复，不在发布产物内）。2026-12-17 02:43 CST 部署到 `43.156.155.204`。
- **产物**：线上 jar 78M，sha256 前 16 位 `79b092968173e0aa`；前端包 26M；线上 SW 内容哈希 `hourglass-shell-94006c4424d1`（仓库源码 `hourglass-shell-v353`，发布副本由 `tools/stamp-sw.js` 改写）。
- **数据**：无 SQL 脚本，部署脚本跳过数据库步骤，未触碰数据库；库保持 159 表。
- **回读**：`/hourglass/` 与 `login.html` 均 HTTP 200；`/hourglass/api/health` 返回 `db=up`；79 个前端校验文件逐个比对与本地一致（含线上 `sw.js` 内容哈希与构建一致）；部署脚本管理员登录正常、JDBC=hourglass、AI_CRYPTO_KEY 已配置；本次服务启动（02:43:24）后日志 0 ERROR（`journalctl -n 200` 中 8 行栈来自 12-16 09:10 旧进程）。
- **说明**：第一次实际部署未传 JDK8 `JAVA_HOME`，构建阶段 Lombok 失效报 getter 缺失而中止（服务器未受影响）；带 `JAVA_HOME=/Library/Java/JavaVirtualMachines/jdk1.8.0_291.jdk/Contents/Home` 重跑成功。脚本第 5 步曾误报 `index.html` 哈希不一致（读到的是旧版 416182 字节 / `9faa1b92a6b4219a`），根因是 nginx 两个 worker 的 `open_file_cache`（valid 300s）在前端目录切换后仍返回旧文件，且切换后未重载 nginx；已补 `3f114238` 在切换后立即重载，缓存过期后独立回读 79 文件全部一致、连续外部请求均返回新版 `index.html`（416238 / `065f5816374b4d4a`）。
- **回滚**：部署前完整 checkpoint `checkpoint-20261216T184101-1797446461018107000-4cefbfd91177b7cd5df81a1682cf18b8`；软件回退 `bash deploy/deploy.sh --rollback`；无 SQL 变更，无需数据回退。

## 2026-12-17 · 关联推荐 / 附件展示档 / 导入保真与文档边界组合修复（前后端，无 SQL，已部署）

- **关联推荐（规则字面匹配，不调用模型）**：新增 `RelevanceController` 一组只读推荐接口并登记接口契约两副本；前端接入缺陷抽屉推荐用例与「关联」为来源用例、文档阅读页关联推荐（需求可一键关联）、工作项依赖选择器与分支绑定推荐、批量改版本与版本纳入工作项推荐、人员选择器负责人 / 评审人推荐、需求池治理页可合并需求对。`POST /api/similar/check` 的 `kind` 扩展 `task` / `doc`，新建文档、工作项、用例补齐相似提示；Excel / CSV 导入预检逐行附带 `similar` 候选（只提示，不阻断导入）。
- **正文图片展示档与附件**：正文图片屏幕渲染统一走 `w=1600` 展示档（服务端只缩小不放大，按附件分段加锁生成并落盘缓存；原图不宽于上限、gif、webp 等回退原图，删除附件时清理变体），保存 / 打印 / 导出与历史数据统一剥掉展示档参数，预览弹框下载与复制回原图。上传放宽 Tomcat multipart 请求头到 8KB，超长中文文件名截断保留扩展名。
- **文档与编辑器边界修复**：重叠批注锚点都保留并按边界切分合并高亮（`rrdDecorateNodeSegments`），引用批注按 trim 后的文本偏移传锚点；导出 Markdown / HTML / Word / PDF 前先补发阅读面未落库改动，Markdown 导出按钮补 `data-rrd-export-md`；Vditor 原生样式命令（`view.command`）与工具栏同样先拆显示层，避免组合样式被写坏；编辑器 `input` 捕获即时标脏，修复离线保存状态与草稿延迟；导入 Markdown 与导入预览里的 `/api/attachments/` 图片补部署前缀，`/hourglass` 前缀下不再 404；回环导入保留表格、颜色、高亮与附件链接。粘贴 HTML 改在惰性文档清洗并保留行内图片；过时修订前先落库阅读面改动。
- **AI 主动建议与提醒**：风险登记页按规则扫描未登记风险的高风险工作项并出建议卡（登记 / 忽略 / 让 AI 生成应对草稿，用户点击才调用）；项目页、成员负载页新增规则信号与「让 AI 给出处理建议」卡片；版本目标日 / 计划发布时间临期给出设提醒建议，版本工作项支持「推荐 / 勾选推荐项」；治理页补合并建议页签与计数、负责人筛选、显示已忽略与导出清单。
- **首屏与表格**：AI 入口拆为轻量 `ai-entry.js` 先挂占位、面板首次点击再按需加载，视图就绪后再延迟加载首批模块（SW `hourglass-shell-v353`，预缓存与 modulepreload 已补）；表格编辑器补全编辑态右键菜单（合并 / 换行 / 对齐 / 数字格式 / 筛选 / 条件格式 / 数据校验）、只读右键菜单、选区文本与查找面板。
- **校验**：`node --check`（全部改动 JS）、`node tools/check-assets.js`、`python3 tools/check-docs.py`、`python3 tools/check_baseline_drift.py` 通过；后端 JDK8 `mvn -q test` 3136 项 0 失败；本地栈 `smoke.mjs`、`coverage-ai-entry.mjs`、`comment-ai.mjs`、`doc-boundary-combos.mjs`（172 项）全绿，无控制台 / 网络错误。库表数保持 159。

## 2026-12-16 · 工具栏「显示」浮层点击空白收起（纯前端，无 SQL，未提交未部署）

- **根因**：工作项列表「显示」、需求池「二级/排序」、需求看板「显示」与文档阅读页「更多」都是原生 `<details>`，只在点菜单内特定按钮时手动设置 `open = false`，没有 document 级外部点击监听；原生 details 点空白不会自动收起。
- **修复**：三处视图各注册一次 document click，点击目标不在对应 `<details>` 内且浮层展开时收起；点浮层内说明文字、下拉与「隐藏已完成」不误关，点「保存当前视图」照旧收起并打开保存弹窗。列表的「显示」在手机档位会被搬进筛选面板当内联展开块，此时不做点击外部收起。
- **同类排查**：全站其余菜单/浮层要么走 `UI.openPop`（统一带外部 pointerdown/Esc/滚动收起），要么已各自注册 document 级收起监听；其余 `<details>` 均为内联折叠区（FAQ、表单更多设置、时间线等），按设计不随外部点击收起，无需改动。
- **校验**：headless 20 项断言通过（桌面 16 项：列表/需求池/需求看板/文档阅读页浮层展开→点空白关闭、点内部控件不误关、隐藏已完成与保存当前视图照常；手机 4 项：筛选面板内「显示」保持展开、点面板别处不误收、关面板后回到工具条并收起）；`node --check`、`python3 tools/check-docs.py`、`node tools/check-assets.js` 通过。
- **文档**：`docs/preview/ui-preview.html` 重新生成。

## 2026-12-16 · 评论 AI 总结写入正文（纯前端，无 SQL，未提交未部署）

- **插入正文**：评论 AI 总结卡脚注新增「插入正文」，把整份总结写成新的一节追加到正文末尾并滚动到插入处：标题「AI 总结（基于 N 条评论）」，引一句生成时间与「由 AI 从文档评论整理」，下面是结论 / 未决与分歧 / 待办与风险三节。评论里的尖括号、方括号逐行转义，不会变成标签或链接。
- **落库与撤销**：阅读页走就地编辑的自动保存（2.5 秒防抖），编辑页走 Markdown 源码的自动保存，都可在历史版本恢复；不进评论、不改评论的解决状态。
- **范围**：只对 Markdown 文档显示按钮；阅读页要求正文处于可写的就地编辑且没有保存冲突，编辑页要求有正文编辑权限；在线文档、表格、HTML 与只读文档不出现按钮。
- **已知边界**：Markdown 文档现在默认落在阅读页，整页编辑页主要通过「历史版本」返回（深链缺省 `from=edit`）进入；按钮在这两处保持一致。
- **校验**：`node --check`、`python3 tools/check-docs.py` 通过；`tools/e2e/comment-ai.mjs` 44 项断言全绿（阅读页插入后滚动到新加的总结标题、总结接在正文末尾、自动保存落库；编辑页插入只在文末新增一节）。
- **文档**：用户使用手册三份副本同步「插入正文」能力；`docs/preview/ui-preview.html` 重新生成。

## 2026-12-16 · 文档关注提示条视觉与动作收敛（纯前端，无 SQL，未提交未部署）

- **动作收敛**：提示条只保留「关注」与「先不用」两个动作。「关注」改为描边，不再与评论框的「发表评论」争抢主按钮；「下次再说」正名为「先不用」（语义不变，仍为 2 天暂停、最多 3 次）；移除单独的「不再提示」按钮与「不关注也可以继续评论。」说明行。点「先不用」收起后的灰色结果条右侧保留「不再提示」文字链，点按后永久关闭该文档的主动提示。
- **占位文案**：评论框占位改为「写下评论，@ 提及成员或 AI 助手；可粘贴截图」，避免窄栏把「@AI助手」拆行。
- **文档**：用户使用手册三副本、管理员指南两副本、接口契约两副本与 `sql/README.md` 同步新动作文案。

## 2026-12-16 · 阅读页 AI 动作与就地编辑一致性收口（纯前端，无 SQL，未提交未部署）

- **请求前补齐保存**：阅读页 AI 菜单与助手动作发起的生成摘要 / 提问、拆成工作项、检查完成度、生成测试用例，以及「AI 速览」和过时修订，在请求模型前先补发当前阅读面（新阅读 live 或老阅读就地编辑）未落库的改动，避免 AI 读到库里旧正文；标题为空、保存冲突或离线时给出提示且不发起请求。点击阅读页过时提示条「AI 修订草稿」前同样先补发。
- **引用章节就地跳转**：文档摘要 / 提问的引用章节与全局搜索的章节直达，同一篇已开在阅读页时在当前阅读面直接滚动定位（含新阅读 live 与老阅读就地编辑面），不再因就地编辑实例存在跳过同文档重载而无效；不同文档仍按原流程打开。
- **过时修订**：新阅读 live 下助手发起的修订走阅读页陈旧提示条原有流程（先生成按节草稿再确认写回）；老阅读就地编辑的拦截提示保持不变。AI 表单空标题提示统一为「先填写标题，再使用 AI 功能」。
- **已知边界**：文档未开在当前阅读面时，助手发起的整理目录 / 全文格式化仍按原流程打开编辑页；评论深链在同文档下展开未纳入本批。
- **校验**：`node --check`、`python3 tools/check-docs.py`、`node tools/check-assets.js` 通过；本地服务未启动，未做浏览器回归。
- **文档**：用户使用手册三份副本同步「编辑页和阅读页发起时都会先保存当前正文再调用 AI」。

## 2026-12-16 · 阅读页就地执行整理目录与全文格式化（纯前端，无 SQL，未提交未部署）

- **不再跳编辑页**：阅读页 AI 菜单发起「整理目录 / 全文格式化」时直接在当前阅读面执行：Markdown 在新阅读可编辑画布（Vditor）上先读取/保存最新正文再请求提案，预览确认后整篇写回画布并立即保存，提示条可一步撤销；老阅读页签的 Markdown 先进入就地编辑面再执行；富文本（HTML）直接替换当前阅读正文并保存后重渲染；在线文档与表格、只读账号、锁定阅读在阅读页直接给出提示不跳转。编辑页原有流程保持不变。
- **预览与一致性**：请求前先把阅读画布上未保存的改动落库，保证 AI 读到的是当前这一版；应用与撤销都会重算大纲、字数与评论高亮，保存失败/冲突会提示并保留正文修改。用户使用手册三份副本已同步。

## 2026-12-16 · 发布记录：企微消息记录与文档编辑权限等批次上线（jar + 前端 + SQL 215–219）

- **范围**：干净 worktree 基于 `94db3c99`（拉取 GitHub `1703ee88` 后补 `94db3c99`），含企微企业仅消息推送与消息记录页签、已发布文档三档编辑权限、文档选区 AI 格式化与全文格式化、文档关联选择器推荐置顶、测试覆盖与报告分页治理、工作项/测试用例 AI 起草需求、发布覆盖项目逐项目明细、工作项批量改版本，以及文档富样式粘贴保真与 Vditor 格式操作修复。
- **门禁修复**：拉取后 `node tools/check-assets.js` 报 `js/lib/doc-markdown.js` 未进 SW 预缓存且 `index.html` modulepreload 清单不一致（`sun-editor.js` 新增静态依赖）；已补 `frontend/sw.js` SHELL 与 `frontend/index.html` modulepreload 并随 `94db3c99` 推送两远端。
- **产物**：线上 jar 78M，sha256 前 16 位 `52ede28ea779e96c`；前端包 26M，SW 内容哈希 `hourglass-shell-0f0d57a036cc`；脚本逐项比对全部校验文件与线上一致。
- **数据**：部署脚本检测到 SQL 215 / 216 / 217 / 218 / 219 在整库备份（表数 159，备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261216T114304-1797421384820135000-d381d7ab5fbe9bb91c6f716de193be54.sql.gz`，附件备份同批次）校验通过后顺序执行；库保持 159 表，回读 6 张表排序规则均为 `utf8mb4_unicode_ci`、`wecom_corp.callback_base_url` 可空、`mail_delivery.workspace_id` 与两个空间索引存在、`requirement_doc.edit_mode` / `edit_member_ids` 存在。
- **校验**：健康接口 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR；线上 `index.html` 200、`sw.js` 内容哈希与构建一致，`doc-markdown.js` 已进预缓存与 modulepreload；`check-docs.py`、`check_baseline_drift.py`、`check-assets.js` 全绿。
- **说明**：首次部署在本地快照构建时再次遇到 Lombok `StackOverflowError`（服务器未受影响），加 `MAVEN_OPTS=-Xss8m` 重试即构建成功。
- **回滚**：部署前完整 checkpoint `checkpoint-20261216T114304-1797421384820135000-d381d7ab5fbe9bb91c6f716de193be54`；软件回退可 `bash deploy/deploy.sh --rollback`，数据库新增列/索引保留结构，如需数据回退用上述整库备份。

## 2026-12-17 · 企微消息卡片链接恢复走免登入口（后端，无 SQL，未提交未部署）

- **链接生成**：公网网关转发到 52.12:39800 打通后，老消息卡片点击已可自动免登打开；`WeComNotifyService.absoluteUrl` 恢复对开通免登（配了回调根地址且有 `corp_key`）的企业把站内深链包装为 `<回调根地址>/wecom/entry?c=<短键>&target=<URL 编码后的站内路径>`，成员点开消息先静默授权再回跳原页面；仅消息推送企业（回调根地址为空）、无 `corp_key` 或目标路径不能作为回跳目标（如账号安全通知 `/login.html`、`/wecom/*`）时仍用 `MAIL_BASE_URL` 拼站内路径直链，`MAIL_BASE_URL` 也为空时降级为不含链接的 `text` 消息。
- **路径校验**：`WeComSafePath` 恢复 `allows(String)` 供链接生成侧判断是否可包免登入口，`of` 复用同一套规则。
- **测试与文档**：`WeComNotifyServiceTest` 更新链接期望为免登入口，保留无 `corp_key`、`/login.html`、仅消息推送回退 `MAIL_BASE_URL`、无根地址降级文本等场景；`WeComSafePathTest` 补 `allows` 断言；管理员指南、接口契约、用户使用手册、部署说明及前端副本同步新口径。

## 2026-12-16 · 企微消息卡片链接与邮件同口径（后端，无 SQL，未提交未部署）

- **链接生成**：`WeComNotifyService.absoluteUrl` 不再包装免登入口，消息卡片链接与邮件链接保持同一口径：统一使用 `MAIL_BASE_URL`（`app.mail.base-url`）拼站内路径（与邮件同一套 `/#/go?kind=&id=&ws=&type=&sub=` 深链）；`MAIL_BASE_URL` 未配或站内路径为空时降级为不含链接的 `text` 消息。企业回调根地址只用于企微免登入口与管理界面展示，不再影响消息卡片链接；移除 `app.site.base-url` / `SITE_BASE_URL` 回退项。
- **测试与文档**：`WeComNotifyServiceTest` 覆盖配置了回调根地址与 `corp_key` 仍走 `MAIL_BASE_URL`、无 `corp_key`、`/login.html`、无 `MAIL_BASE_URL` 降级文本等场景；管理员指南、接口契约、用户使用手册及前端副本同步新口径。

## 2026-12-16 · AI 建需求并关联扩展至测试用例与关联文档 + 选择器推荐置顶原型（前后端，无 SQL，未部署）

- **能力与接口**：新增 AI 能力 `demand.from_case`（草稿域，上下文为用例抽屉 / 用例列表，要求项目写权限），新增 `POST /api/ai/drafts/demand-from-case`：按用例标题、前置条件、测试数据与步骤起草需求标题 / 描述 / 验收标准 / 类型 / 优先级等字段，只回给新建表单、不落库，确认提交后自动关联当前用例；工作项「关联文档」新增「AI 建文档并关联」，复用既有 `doc-draft` / `doc-apply`（`reqdoc.compose`）预览确认链路创建文档草稿，创建后自动选中并保存关联。
- **前端入口**：测试用例详情「关联需求」与编辑表单需求选择器空态新增「AI 建需求并关联」（含今日剩余次数、不可用置灰与失败提示，已有验证工作项时更换前确认）；工作项读态 / 编辑态「关联文档」选择器空态新增「AI 建文档并关联」，创建后写入选项并刷新文档候选；新建需求弹窗副标题与底部说明按来源区分工作项 / 测试用例；接口契约两副本补齐两个草稿端点说明。
- **原型设计（未实现）**：新增 `docs/preview/选择器推荐置顶-原型-2026-12-16.html` 与 12 张截图，覆盖工作项关联需求 / 测试用例关联需求 / 工作项关联文档三个选择器：在「不关联 / 不设置」下方置顶「推荐」分组（含推荐理由、状态标签，低置信候选标「建议核对」），其余候选照常可选并与推荐去重；并演示搜索同步过滤、推荐加载中列表先出、仅弱匹配、无推荐与推荐失败静默隐藏、空态与深色主题。需求侧推荐复用现有 `GET /api/demands/link-suggestions`；文档侧推荐规则接口待接，原型内已标注示意。
- **校验**：`AiCapabilityRegistryTest` 21 例全绿（含 `demand.from_case` 上下文与能力声明）；前端改动文件 `node --check` 通过；原型已用无头 Chrome 在 1120×772 下逐状态出图核对。

## 2026-12-16 · 文档全文格式化（前后端，无 SQL，未提交未部署）

- **入口与能力**：文档阅读页 AI 菜单与编辑页 AI 菜单新增「全文格式化」（能力 `reqdoc.format`，成文域，用量 `feature:reqdoc_format`），要求文档编辑权限；助手识别「全文格式化 / 统一排版」等指令并转页面能力，操作咨询不转。
- **行为与边界**：只统一标题层级、列表、表格、段落与空行等版式，不改写事实、措辞、代码块与链接；支持 Markdown 与旧富文本（HTML），在线文档与表格直接提示不支持。按 Markdown 块（保护代码围栏）或 HTML 顶层节点分块（单块 8000 字、最多 4 块、共 32000 字），逐块规范化后拼接；服务端按字母 / 数字 / 汉字保留率 0.97–1.05 校验，差异过大整单 502 丢弃并提示重试；版式无变化时提示无需调整。
- **预览与应用**：新接口 `POST /api/ai/reqdoc/{id}/format` 只回预览不落库；前端弹窗展示字符数对比、正文预览与用量，确认后写回编辑器并复用原有保存 / 历史版本，提示条支持一步撤销恢复；阅读页发起会先切到编辑页。文档与前端副本已同步。

## 2026-12-16 · 发布记录：文档合并波次 / 首屏性能与预算门禁 / 文档续写与历史页修复上线（jar + 前端 + SQL 207、208、212、213、214）

- **范围**：干净 worktree 基于 `09ece78b`（合并 `feat/doc-p1p2`、`feat/doc-wave2`；含首屏性能批次 `35e3965f`、合并回归修复 `c36df957`、文档 E2E 适配 `09ece78b`）部署到 `43.156.155.204`。
- **产物**：线上 jar 78M，sha256 前 16 位 `9ce27fc0ab517213`；前端包 26M，SW 内容哈希 `hourglass-shell-a122b3dd335f`；脚本逐项比对全部校验文件与线上一致。
- **数据**：部署脚本检测到 SQL 207 / 208 / 212 / 213 / 214 在整库备份（表数 156，备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261216T035858-1797393538706361000-fecec96ff256d6782dc5ae059cc3c1b4.sql.gz`，附件备份同批次）校验通过后顺序执行；生产库 156 → 159 表，回读 `workspace.doc_formats_json`、`doc_visibility_member.role`、`requirement_doc_history.visibility` / `published` / `summary`、`ai_insight_state`、`ai_brief_delivery`、`req_doc_watch_prompt` 均存在；已应用过的 210 / 211 未重放。
- **校验**：健康接口 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR；线上 `index.html` 200 且 `sw.js` 内容哈希与构建一致。
- **回滚**：部署前完整 checkpoint `checkpoint-20261216T035858-1797393538706361000-fecec96ff256d6782dc5ae059cc3c1b4`；软件回退可 `bash deploy/deploy.sh --rollback`，数据库新增表/列保留结构（旧 jar 不读写新表），如需数据回退用上述整库备份。

## 2026-12-16 · 首屏性能真实优化与静态预算门禁（纯前端 + 检查工具，无 SQL，已随 `09ece78b` 部署）

- **首屏体积**：`frontend/index.html` 只保留外壳、看板、列表、抽屉、助手共用的同步样式与静态 modulepreload；低频视图样式改由 `core/view-css.js` 随视图按需插入，AI 阶段样式随 `assistant.js` 延迟加载，引导/摆件/沙漏说样式与脚本随延迟模块按需挂载；`js/main.js` 移除启动期 `initOptionDict` / `loadViews` / `loadReqs` 静态依赖，`router.js` 在离开「我的工作」后按需拉项目、视图与成员。
- **启动 API**：本地同环境首屏启动请求 29 → 实测 16–18（已看 AI 引导 16–17，新用户含 capabilities 17–18），保留我的工作计数、任务、待评审、提醒等首屏数据；空间成员、`/api/reqs` 项目名、跨空间优先级候选改为 2.5 秒延后补拉且用户交互立即触发，`mine.js` 项目名未到前显示「项目名称加载中…」；未读首次只建基线不浮气泡、后续新增照常；AI 能力/配置与空间文档页签/格式配置改为打开抽屉或进入文档页时按需加载。
- **预算门禁**：新增 `tools/perf-budget.js`（`--json` / `--check`），按首屏静态资源与 `js/main.js` 静态 import 闭包估算 gzip：总压缩预算 2.2MB、JS gzip 预算 600KB，超限退出码 1；`tools/check-assets.js` 调用并输出 `PERF_BUDGET` 结果；`frontend/sw.js` 缓存名升至 `hourglass-shell-v352`，SHELL 收缩为首屏必需 111 项（延迟样式/脚本退出预缓存）。
- **校验**：`node tools/check-assets.js`（PERF_BUDGET OK、SHELL 111、模块文件 168）与 `python3 tools/check-docs.py` 全绿；1440 无头回归 72 + 22 条断言全过（冷启动与各视图切换、全局搜索、抽屉 AI 按需、文档阅读、人员拼音搜索、提醒弹窗、外观摆件、沙漏说、未读新增气泡）；预算静态口径总 gzip 758.8KB、JS gzip 544.3KB。

## 2026-12-16 · 发布记录：AI 信任层 / 文件转用例与文档来源 / 语义检索与阶段 3 自动化治理上线（jar + 前端 + SQL 206、210、211）

- **范围**：干净 worktree（基于 `4412c2a5`）分批提交三次后部署：`6ece177c` 助手单用户限流 60 次 / 10 分钟；`1802d3eb` 助手上传文件生成 / 更新文档正文、Excel 等文件转测试用例草稿与文档正文来源留痕（SQL 210）；`64face6a` 语义检索 RAG 与 ⌘K 问答、CI 测试结果回传与发布检查证据、阶段 3 自然语言自动化规则、草稿反馈原因与 AI 质量看板（SQL 211）。
- **产物**：线上 jar 81787671 B，sha256 前 16 位 `77c71fdf2b66f66b`；前端包 26M，SW 内容哈希 `hourglass-shell-9d94c7c273fe`；脚本逐项比对全部校验文件与线上一致。
- **数据**：部署脚本检测到 SQL 206 / 210 / 211 在整库备份（表数 148，备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261215T230554-1797375954264276000-3cddb9eeacecaca08c0abeab3f37b6b6.sql.gz`，附件备份同批次）校验通过后顺序执行；生产库 148 → 156 表，回读 `ai_knowledge_chunk` / `ai_knowledge_index_state` / `ci_test_result` / `ai_automation_rule` / `ai_action_ledger` / `ai_assistant_session` / `ai_draft_item` / `version_test_draft` 均存在，`requirement_doc.source_kind` / `source_files`、`ai_draft_item.feedback_reason`、`ai_automation_rule.last_dry_run_at` / `last_dry_run_summary` 均存在。
- **校验**：干净 worktree JDK 8 全量后端测试 2909 例 0 failures / 0 errors；`check-docs.py`、`check_baseline_drift.py`（190 个增量脚本）、`check-assets.js` 与新增 JS `node --check` 全绿；部署后健康 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR；新接口未登录均返回 401/403 且路由存在。
- **说明**：首次执行部署脚本时私有快照构建出现一次 Lombok `StackOverflowError`（服务器未受任何影响），同上环境重试即成功；首次 `dry-run` 暴露部署脚本大改动集下 `grep -q` 与 `pipefail` 的检测误判，已通过只让少量代表文件触发 stamp 规避，脚本本身未改。
- **回滚**：部署前完整 checkpoint `checkpoint-20261215T230554-1797375954264276000-3cddb9eeacecaca08c0abeab3f37b6b6`；软件回退可 `bash deploy/deploy.sh --rollback`，数据库新增表/列保留结构（旧 jar 不读写新表），如需数据回退用上述整库备份。

## 2026-12-16 · 语义检索 RAG、CI 结果回传与阶段 3 自动化治理（前后端，SQL 211，四张新表）

- **语义检索 / RAG**：新增空间内本地索引与检索问答（不引入外部向量库）。文档正文与附件、需求、工作项、用例按约 700 字分块（重叠 80 字，单对象最多 16 块 / 12000 字），以中文字符二元组 + 英文词 TF-IDF 打分并按当前用户项目 / 文档可见范围实时过滤；提供 `GET /api/ai/knowledge/status`、`POST /api/ai/knowledge/reindex`（仅空间主 / 管理员）、`POST /api/ai/knowledge/search`、`POST /api/ai/knowledge/ask`（`rag` 带引用作答，模型不可用退回 `extractive` 并标注降级，无依据 `empty` 不调用模型）；⌘K 全局搜索面板新增「✦ AI 语义检索并回答」，取消与普通搜索的竞态，引用可点击跳转；受 `knowledge.search` / `knowledge.ask` 能力域、治理总开关与预算约束。
- **CI / 自动化测试结果回传**：新增 `POST /api/ci/test-results`（项目写权限，加入 API 写令牌白名单，校验 `versionId` 归属、计数与报告地址）与 `GET /api/versions/{versionId}/ci-test-results`（分页，汇总按来源 + 流水线 + 套件取最新执行）；发布检查新增 `ciSuiteCount` / `ciTestTotal` / `ciTestPassed` / `ciTestFailed` / `ciTestSkipped` / `ciLatestAt` / `ciSuites` 与失败提醒，只读参考不阻断判定；发布成功时随快照冻结 `testEvidence`，版本发布页实际页只读展示回传行。
- **阶段 3 自然语言自动化规则**：5 个确定性模板（逾期提醒、评审停留、阻塞提醒、缺陷密度、版本风险）与一句话解析阈值；新建默认关闭，必须先试运行确认命中范围与接收人才能启用，编辑后回到未试运行；定时任务按规则 + 接收人 + 日去重，仅沿用既有站内通知 / 每日汇总偏好，不改业务数据、不新增渠道；试运行最多预览 20 条命中且不发送；提供规则列表 / 解析 / 新建 / 编辑 / 删除 / 试运行 / 启用 / 停用 / 手动执行接口，管理权限校验。
- **AI 草稿反馈原因与质量看板**：草稿反馈接口支持 `helpful` / `unhelpful` 与 200 字以内原因；新增仅平台管理员可访问的 `GET /api/admin/ai-quality`（最近 1–90 天，默认 14），聚合调用量 / 失败率 / token / 耗时、草稿采纳与点踩原因、写操作台账与可撤销率、自动化执行结果、知识索引状态，各段独立容错且不返回问题、正文、回答原文或密钥；管理端「设置 → 通知与集成」新增 AI 自动化规则与 AI 质量看板卡片。
- **数据库**：新增 `sql/211_ai_knowledge_ci_automation.sql`，幂等创建 `ai_knowledge_chunk`、`ai_knowledge_index_state`、`ci_test_result`、`ai_automation_rule` 四表，并给 `ai_automation_rule` 增 `last_dry_run_at` / `last_dry_run_summary`、给 `ai_draft_item` 增 `feedback_reason`（后两处不改表数）；基线 152 → 156 表，`sql/baseline/01_schema_full.sql` 同步。
- **校验**：新增单测 `AiKnowledgeServiceTest` 7 例、`AiAutomationRuleServiceTest` 6 例全绿；真实后端核对索引状态 / 重建 / 检索 / 问答、自动化解析 / 试运行 / 启用拦截 / 执行 / 编辑停用 / 删除、反馈原因落库与聚合、质量看板权限 403 / 200、CI 回传同套件最新覆盖与发布检查字段；`tools/e2e/ai-phase3-e2e.mjs` 在 1440 / 390 全 PASS（含 ⌘K 语义问答与引用跳转、自动化规则全流程、质量看板、发布页 CI 行、无横向溢出）；`python3 tools/check-docs.py` 全绿；文档与前端副本已同步。
- **上线前**：先全库备份，按 210 → 211 执行 SQL，再替换 jar；SW 由部署脚本在发布副本压 stamp，未改工作区 `frontend/sw.js`。

## 2026-12-16 · 文档正文来源与助手文件生成（前后端，SQL 210）

- **来源留痕**：新增 `sql/210_req_doc_source.sql`，幂等给 `requirement_doc` 增 `source_kind`（`ai_file` 助手对话上传文件生成 / 更新正文，`import_file` 新建文档时直接导入文件）与 `source_files`（来源文件名清单 JSON：`name / ext / chars / truncated`）两列，不保存原始文件，表数保持 152。
- **助手文件写正文**：在文档页向助手附文件并明确要求生成 / 更新正文时，服务端按文件原文确定性生成正文（Markdown 原样，xlsx / xls / csv 转表格文本块，多文件分小标题，单篇上限 20000 字超限注明），确认卡展示来源文件名、字数与正文预览，确认前不写入；确认写正文并记录 `ai_file` 与来源清单，之后普通编辑保存沿用原来源，阅读页显示「来源：文件名（AI 助手文件）」。
- **导入来源**：新建文档时直接导入文件同样落 `import_file` 与来源清单，阅读页显示「导入文件」；`POST /api/req-docs` 与 `PUT /api/req-docs/{id}` 接受可选 `sourceKind` / `sourceFiles` 并校验取值与长度。
- **校验**：真实后端与前端走查覆盖助手上传文件生成 / 更新正文、直接导入、来源展示与普通编辑不覆盖来源；文档、接口契约、管理员指南与表数口径已同步，`python3 tools/check-docs.py` 全绿。

## 2026-12-16 · AI 助手单用户限流调整为 60 次/10 分钟（配置）

- **限流**：助手单用户默认限流由 10 分钟 20 次调整为 60 次 / 10 分钟（`app.ai.assistant.rate-limit`，可用 `AI_ASSISTANT_RATE_LIMIT` 覆盖，0 = 不限流）；窗口仍为 10 分钟（`AI_ASSISTANT_RATE_WINDOW_MINUTES`），同步更新方案文档口径。

## 2026-12-15 · 文档关注参与提示（前后端，SQL 214，未提交未部署）

- **口径**：权限决定能不能看，行为决定要不要通知；不按项目角色自动关注。仅对已发布、非本人负责、尚未关注的文档，在打开文档（阅读页或编辑页）或参与（评论 / 回复成功，或编辑页手动保存有改动）时轻提示「关注这篇文档？」，无需先评论。
- **提示闭环**：提示条提供「关注」「下次再说」「不再提示」；「下次再说」收起后同一篇文档 2 天内不再提示，最多主动提示 3 次（第 3 次后不再主动弹）；「不再提示」与取消关注等价，写入永不再提示；关注后清除提示状态，阅读页与编辑页铃铛始终可手动关注 / 取消。草稿、负责人、已关注、关闭 `doc_watch` 站内通知偏好或提示条件不满足时不弹出。
- **后端**：新增 `sql/214_doc_watch_prompt.sql` 与 `req_doc_watch_prompt`（`doc_id + user_id` 主键，`never_prompt` / `snooze_until` / `prompt_count`），基线 158 → 159 表；`GET /api/req-docs/{id}/watch` 增 `promptAllowed`，新增 `POST /api/req-docs/{id}/watch-prompt`（领取一次展示并写 2 天暂停）与 `PUT`（`snooze` / `never`）；文档 / 需求 / 空间删除与清空同步清理提示状态；通知投递链路未改。
- **前端**：阅读页评论框上方与编辑页底部浮条共用同一提示组件（评论侧栏收起或在就地编辑时改用底部浮条）；打开文档即尝试提示，评论 / 回复成功或手动保存 / 点「完成」/ 查找替换（静默自动保存与放弃回滚不算）后也会再尝试一次（受 2 天暂停与 3 次上限约束）；三个选择原地转为结果条（关注成功可取消关注，下次再说 / 不再提示为灰色提示），操作与铃铛关注状态双向同步。
- **校验**：`RequirementDocWatchPromptTest` 8 例全绿（关注清状态与取消即不再提示、草稿 / 负责人 / 已关注 / 偏好关闭不提示、不再提示 / 暂停 / 满 3 次拦截、首次展示与递增、领取上限、`snooze` / `never` 路由与非法动作 400）；相关文档测试全绿；`tools/check-docs.py` 全绿；文档三副本、接口契约两副本与表数口径已同步。
- **上线前**：先执行 `sql/214_doc_watch_prompt.sql` 再替换 jar；本地改动未提交未部署。

## 2026-12-16 · 文档波 2 深度边界测试（仅新增测试脚本，无产品代码改动，无 SQL，未提交）

- **深度测试**：新增 `tools/e2e/doc-wave2-deep.mjs`（真实键鼠 70 项断言，1440，AI 仅在页面内 mock，自建并清理 `E2Ew2dp01..04`）。覆盖速览收起跨刷新持久与缓存命中、能力关闭与缓存组合、摘要与章节标题注入转义、生成中切换文档不串篇、加载中保存后迟到响应标过期且不写缓存、300 字门槛 299/300 精确边界、正文真实滚轮收起块手柄与块菜单、表格 / 代码块 / 高亮块菜单项、首末块移动禁用、真实点击复制 / 删除 / 上移落库、同址两图题注与对齐独立、特殊字符按 HTML 转义保存与重开回读、Esc 还原不落库、点题注选中图片并聚焦输入框、清除题注、悬停题注映射图片块手柄。
- **结论**：复核确认 `#view-requirements` 是实际滚动容器，滚动事件可收起手柄与块菜单；本轮未发现需要修改产品代码的新缺陷（首轮 3 处失败均为测试脚本假设问题：刷新后地址栏自动恢复上次文档并抢先发摘要请求、fixed 浮层拦截滚轮、高图顶部滚出视口时手柄按视口夹取）。
- **校验**：`doc-wave2-deep` 70/70；`doc-wave2-ui` 82/82、`doc-wave2-blocks` 45/45、`doc-wave2-images` 72/72、`doc-wave2-quick-summary` 66/66；回归 `doc-wave1`、`doc-wave1-ui` 156/156、`doc-p1p2-core`、`doc-p1p2-flows` 全过；`check_baseline_drift.py`、`check-docs.py`、`check-assets.js` 全绿。

## 2026-12-15 · 文档波 2 深度 UI 测试与窄屏图片浮条避让题注（纯前端，无 SQL，未提交）

- **深度 UI 测试**：新增 `tools/e2e/doc-wave2-ui.mjs`（真实键鼠 82 项断言，1440 / 1024 / 390 三端，AI 仅在页面内 mock、自建并清理 `E2Ew2ui01` 数据），覆盖 AI 读前速览加载 / 就绪 / 章节跳转 / 收起胶囊 / 失败重试 / 保存后过期再生成 / 打印隐藏，块手柄悬停、菜单、Esc、移走隐藏、真实点击转 H2 与 Ctrl / ⌘+Z 撤销落库，图片浮条对齐、题注编辑与显示层；18 张截图逐一审阅；JS 与网络错误为空。
- **修复**：390 移动端右对齐图片的题注被浮条盖住；`vdBindImageResize` 的 `placeBar()` 改为用文本 Range 矩形与浮条碰撞检测，重叠时优先把浮条左移与图片左缘对齐，放不下再排到题注下方，1440 / 1024 位置不变。SW `hourglass-shell-v350`。
- **校验**：隔离栈（8090/8091）`doc-wave2-ui` 82/82；功能 E2E `doc-wave2-blocks` 45/45、`doc-wave2-images` 72/72、`doc-wave2-quick-summary` 66/66；回归 `doc-wave1`、`doc-wave1-ui` 156/156、`doc-p1p2-core`、`doc-p1p2-flows` 全过；`doc-insight.mjs` 因既有脚本等待 `.rrd-title-text` 而文档已为 live 可编辑态（`#rrdLiveTitle`）超时失败，与本批无关；`check_baseline_drift.py`、`check-docs.py`、`check-assets.js` 全绿。

## 2026-12-15 · 文档波 2-3：AI 读前速览卡（纯前端，无 SQL，未提交）

- **读前速览卡**：打开正文不少于 300 字的文档时，正文上方自动展示速览卡（结论、要点列表与章节胶囊，点击章节可跳转并高亮；文末提示 AI 只读草稿、不写正文，可复制）。卡片可 × 收起为「AI 速览」胶囊，点击胶囊再展开；阅读页就地编辑态与打印时隐藏。复用 `POST /api/ai/reqdoc/{id}/summary`（`reqdoc.summary`），不新增后端接口与表。
- **额度与缓存**：每账号每空间每天自动生成 3 次，手动「生成 / 重新生成」不计自动额度；结果按账号 + 空间存本机 localStorage（最多 30 篇，签名基于标题、格式与正文），缓存命中不再请求；正文改动保存后缓存失效并标「内容已更新，速览可能已过期」，可重新生成；切回旧文档或内容回滚后签名变化按新内容处理。
- **失败与降级**：生成失败保留旧摘要并可重试（不自动循环重试）；能力未开启且无缓存时整块隐藏，能力未开启但有旧缓存时展示过期卡并可重试；加载时显示骨架与计时，可取消。
- **同步**：三份用户使用手册同步 AI 读前速览说明；新增 `tools/e2e/doc-wave2-quick-summary.mjs`（真实键鼠 66 项断言，含 1440 / 1024 / 390 截图）；SW `hourglass-shell-v349`。
- **校验**：隔离栈（8090/8091）`doc-wave2-quick-summary` 66/66 全过、JS / 网络错误为空；`doc-wave2-blocks` 45/45、`doc-wave2-images` 72/72、`doc-wave1`、`doc-wave1-ui`、`doc-p1p2-core`、`doc-p1p2-flows` 回归全过；`doc-insight.mjs` 因既有脚本等待 `.rrd-title-text` 而文档已为 live 可编辑态（`#rrdLiveTitle`）超时失败，与本批无关；`check_baseline_drift.py`、`check-docs.py`、`check-assets.js` 全绿。

## 2026-12-15 · 文档波 2-2：图片对齐与题注（纯前端，无 SQL，未提交）

- **图片浮条**：Markdown 编辑态点击图片，浮条在宽度拖拽之外新增左 / 中 / 右对齐（三按钮带激活态）与题注输入框；题注输入即时显示在图片下方，Enter 提交、Esc 还原；点击题注可选中对应图片并聚焦题注输入。窄屏（1024 / 390）浮条自适应不溢出，阅读态隐藏右下角桌面悬浮条入口避免遮挡浮条；图片宽度上限改为 `max-width: 100%`，390 视口不再横向溢出。
- **存储格式**：只有题注变化时保持 Markdown 图片标题语法 `![alt](src "题注")`；同时带宽度或对齐（或原本就是 HTML 图片）时保存为单行 HTML `<img src alt width align title>`，属性里的空格按 `&#32;` 编码，避免 Lute 退化。
- **显示层与输入安全**：题注显示层（`[data-hg-cap]`）、宽度与对齐由内存元数据重放；按键 / 工具条 / 粘贴 / 放置等会让 Vditor 重排正文的操作前先摘掉题注层，操作后补回，正文再编辑与序列化不把题注写成正文段落（且不在 `beforeinput` / `input` 阶段摘除，避免 Blink 插入点错乱、`options.input` 丢回调）。
- **导出**：导出 HTML、Word（.docx）、PDF 保留图片宽度、对齐与题注（Word 按页宽 600px 上限夹紧）；Markdown 预览与导出的图片题注与对齐同步。
- **同步**：三份用户使用手册同步图片对齐与题注说明；新增 `tools/e2e/doc-wave2-images.mjs`（真实键鼠 72 项断言，含 1440 / 1024 / 390 截图）；SW `hourglass-shell-v348`。
- **校验**：隔离栈（8090/8091）`doc-wave2-images` 72/72 全过、JS / 网络错误为空；`doc-wave2-blocks`、`doc-wave1`、`doc-wave1-ui`、`doc-p1p2-core`、`doc-p1p2-flows` 回归全过；`check_baseline_drift.py`、`check-docs.py`、`check-assets.js` 全绿。

## 2026-12-15 · 文档波 2-1：Markdown 块手柄与块操作（纯前端，无 SQL，未提交）

- **块手柄与块菜单**：Markdown 编辑态悬停顶层块左侧出现块手柄，菜单提供上移、下移、复制、删除；按块类型提供转换（段落 / 标题 / 引用 → 正文或标题 1–3；无序 / 有序 / 待办列表互转与转为正文）。光标所在行的段落条 ⋮ 打开同一菜单，窄屏（<640px）隐藏手柄。
- **adapter 能力**：`doc-vditor.js` 新增顶层块定位、类型识别、转换（引用拆段落、列表拆段落并保留嵌套、待办勾选态复制、剔除 checkbox）、选区快照与恢复；每次操作后同步分层、压入 Vditor 撤销栈并触发自动保存；删除唯一块自动补空段落。
- **边界**：表格、代码块（含挂在 body 的标题栏命中映射）、高亮块、引用、嵌套列表、待办与行内格式均可移动 / 复制 / 删除；只读态禁用；Ctrl / ⌘+Z 与 Ctrl / ⌘+Y 撤销重做正常。
- **同步**：三份用户使用手册补充块手柄说明；新增 `tools/e2e/doc-wave2-blocks.mjs`；SW `hourglass-shell-v347`。
- **校验**：隔离栈（8090/8091）headless Chrome 真实键鼠 45 项断言全过、JS / 网络错误为空；`check_baseline_drift.py`、`check-docs.py`、`check-assets.js` 全绿。

## 2026-12-15 · 文档波 1：Markdown 下划线/背景高亮、高亮块类型与模板扩充（前后端，无 SQL，未提交）

- **Markdown 行内样式**：工具条新增「背景高亮」按钮与色板，选区浮条在 Markdown 下补齐「下划线」与「背景高亮」；均复用既有内联样式芯片对通道保存与回读，支持再次点击或选「无」清除，按钮激活态随光标样式同步。
- **高亮块类型**：斜杠菜单「高亮块」不再直接插入固定提示，改为五类选择（提示 / 说明 / 重要 / 注意 / 警示）；Vditor 落 `> [!TIP]` 等块语法，Univer 落带色 `aside[data-doc-type=callout]`，导出 Word / PDF 沿用 callout 颜色映射。
- **内置模板**：新增会议纪要、接口文档、上线检查单三套内置骨架，内置模板由 5 套扩到 8 套，均只读、返回 `docType=other`。
- **同步**：三份用户使用手册副本同步模板清单与 Markdown 格式说明；`DocTemplateServiceTest` 覆盖 8 套内置与类型映射；SW `hourglass-shell-v344`。
- **校验**：隔离 worktree `feat/doc-wave1` + 独立预览（8090/8091）headless Chrome：新增 `doc-wave1` 全过（模板 8 套、浮条/工具条下划线+背景高亮合并与清除、五类高亮块选择与落库、重载回读）；`doc-p1p2-core` / `doc-p1p2-flows` 回归全过；`DocTemplateServiceTest` 5/5；`check_baseline_drift.py`、`check-docs.py`、`check-assets.js` 全绿；后端全量单测 2894 例中 2893 通过，唯一失败 `TaskControllerResolveTest.boardFilterParsesCsvAndPaging` 为与本批无关的既有 mock 签名漂移（未改 TaskController/TaskQueryService）。

## 2026-12-15 · 文档协同增强与新阅读/表格稳定性（前后端，SQL 208，未提交）

- **编辑占用与最近编辑提示（P1-4）**：新增 `GET/POST/DELETE /api/req-docs/{id}/edit-lease` 与 `POST .../edit-lease/takeover`，90 秒内存租约、30 秒续约；他人编辑中通过 SSE `doclease` 提示并可显式接管；正文变更广播忽略本人客户端回声；保存仍以乐观锁 409 兜底；冲突时前端可保留本机草稿或加载最新内容。修复两处真实缺陷：阅读页上传附件时清空输入框导致 `FileList` 变空、上传静默失效；`attach-kit` 上传附件缺少 `X-Client-Id` 导致本人操作弹出「文档刚被自己修改」。
- **评论锚点与文档级角色（P1-5）**：新增 `PUT /api/req-docs/{docId}/comments/anchors`（≤500 条、只改锚点区间、不产生动态历史通知）；`sql/208_doc_member_roles.sql` 给 `doc_visibility_member` 增 `role`（`view` / `comment` / `edit`，默认 `edit`），仅对指定成员档生效，项目能力为上限、负责人与空间管理员不受限；详情回显 `memberRoles` / `myRole`，列表只给人数；评论、回复、附件上传与正文编辑按角色校验，历史行默认 `edit` 行为不变。
- **新 Markdown 专注与旧文档兼容（P1-5 / P1-6）**：新建与 Word / HTML / Markdown / TXT 导入统一落 Markdown（Excel 落表格），新阅读使用 Vditor 支持就地编辑、稳定划线评论、查找替换与统一导出；存量富文本 HTML / Univer 与表格保留原格式，按需加载 Univer 就地编辑；新 Markdown 不再加载 Univer 或表格模块。
- **表格基础能力稳定性（P2-7）**：表格保留 xlsx 导入导出保真（样式、合并、列宽行高、冻结、公式）、公式重算、筛选排序、条件格式、数据验证、查找替换、单元格图片与 409 冲突保存；不新增图表、数据透视、甘特、仪表盘、自动化、AI 字段与多维表格视图。
- **数据库与文档**：`sql/208_doc_member_roles.sql` 只增列、存在性守卫可重复执行，表数保持 152；基线与 `sql/README.md` 已同步；接口契约新增 2026-12-15 附录并同步副本，用户使用手册补充角色、锚点与 Markdown/旧文档口径，管理员指南补充 3.18 升级说明；三份手册副本与契约副本同步。
- **校验**：隔离 worktree `feat/doc-p1p2` + 独立预览（8090/8091）headless Chrome 回归：`doc-p1p2-flows` 100 项、`doc-p1p2-core` 38 项、`doc-word-io` 71 项、`doc-body-attachment` 66 项全部通过，覆盖附件上传/下载/删除、评论/回复/编辑/回应/解决/重开/转工作项、导入导出、冲突恢复、表格 xlsx 往返与旧文档就地编辑；`check_baseline_drift.py`、`check-docs.py`、`check-assets.js` 全绿（SW `hourglass-shell-v343`）。

## 2026-12-13 · 发布记录：看板复盘修复、术语与严重度统一、发布判定 AI 与文档页签更名上线（jar + 前端，无 SQL）

- **范围**：工作项看板复盘修复（卡片标题独占一行、移除常驻分组说明与页脚大留白、收敛红色过载与 0 值强调、列色与状态色统一六类语义、优先级色降饱和并同步工作空间默认值）；术语统一（缺陷严重度「阻断」→「致命」，工作项阻塞态统一「被阻塞」，覆盖周回顾、风险登记、版本覆盖度，版本门禁「阻断」与测试执行「阻塞」保留）；文档页签更名（见下条）；发布判定 AI（`publication_judge` 工具与卡片，人工标记已发布 / 撤销，起草不自动写入）；以及权限裁剪、复盘与拆分草稿等并行修复；合计提交 `f5cc178f`。
- **产物**：线上 jar 81248467 B，sha256 前 16 位 `c301e1bf382f36ba`，回读新代码 `judgePublication` / `publication_judge` / `publicationAction` 均存在；SW 内容哈希 `hourglass-shell-6c65cf0a8c62`；`board.js`、`catchup.js`、`riskregister.js`、`record.js`、`assistant.js`、`doc-tabs.js`、`views-workitems.css`、`index.html` 线上 HTTP 哈希与发布树逐个一致。
- **数据**：本批无编号 SQL，部署判定 db=跳过，生产库保持 148 表。
- **校验**：干净 worktree（`f5cc178f`）出包，stamp 预置使 SQL 判定为空；JDK 8 全量后端测试 2738 例 0 failures；`check-assets` 全绿（SHELL 133 项）、`check-docs` 全绿；部署后健康 db up、管理员登录 code 0、JDBC=hourglass、21:03:33 重启后 0 ERROR、AI_CRYPTO_KEY 已配置。
- **入口校验说明**：脚本 5/6 校验以单项失败退出（`index.html` / jar 一致性在复核窗口内不可复现），未自动推进部署基准；独立复核线上磁盘、HTTP 取回与本地三份 `index.html` 哈希均为 `cd2c0ec3c76b581d`（406946 B），`/hourglass/` 200、健康 db up、`sw.js` 缓存名一致，判定为发布瞬间的瞬时旧响应，未回滚未重发，部署基准由手工推进到 21:05。
- **回滚**：部署前 checkpoint `checkpoint-20261213T130041-1797166841628222000-09ef3bef8e003d2cbbe112619525d252`；本批无 SQL，数据库内容不变。

## 2026-12-13 · 文档页签更名：新「阅读」接替默认入口、原阅读改为「老阅读」并默认隐藏（前后端，无 SQL，已随 `f5cc178f` 部署）

- **改名**：原「新阅读」页签改名为「阅读」并接替默认入口；原「阅读」改名为「老阅读」。空间统一配置、个人覆盖层与页面文案同步，页签上的「新」圆点一并移除。
- **默认隐藏**：未配置过页签的空间只显示「阅读 / 列表 / 看板 / 动态 / 我的 / 参与」，老阅读默认隐藏；需要时由空间主 / 管理员在「空间设置 → 文档页签」打开（个人不能重开空间已隐藏的页签）。旧偏好 `ds.reqDocMode=read` 自动落到新「阅读」。
- **旧名升级**：已保存的空间配置与个人 `ds.docTabs.v1/v2` 若仍是旧内置名（阅读 / 新阅读），读取时按「未改名」处理并回落到新默认名，不需要管理员手工再存一次。
- **约束与文案**：阅读 / 老阅读至少保留一个的校验口径不变，提示改为「阅读与老阅读至少要保留一个」；非 Markdown 文档在新「阅读」页签下的回退提示改为「阅读暂不支持，已用老阅读器显示」；用户手册三份副本同步。
- **校验**：`DocTabSettingServiceTest` 11 例全绿（含默认隐藏、旧名升级）；干净基线 HEAD + 本批前端生成临时预览稿，headless Chrome 13 项断言全过（默认选中阅读、老阅读隐藏、旧名自动升级、v1 迁移、个人设置锁定）；`tools/check-docs.py` 与 `tools/check-assets.js` 全绿。

## 2026-12-13 · 发布记录：发布体检、智能回归范围与链路体检上线（jar + 前端，无 SQL）

- **范围**：版本发布页新增「发布体检结论条」，把既有发布检查事实压成一句结论与原因，AI 只起草处理清单 / 发布通知且不修改任何状态；测试计划新增「智能回归范围」抽屉，按变更直连、同模块近期失败、新需求覆盖缺口三组给候选，勾选后加入计划，P0/P1 自动标记发布必测，候选不自动写入；新增链路体检页与接口，按需求无工作项、工作项无用例、用例不在计划、发布无测试证据四类列缺口，支持项目 / 版本范围、分页加载与 CSV 导出，入口在版本详情发布页与版本列表页头；合计提交 `1ae1ce87`。
- **产物**：部署快照 jar sha256 前 16 位 `5c6ff49d44a7c254`（77.5MB），前端包 25M，SW 内容哈希 `hourglass-shell-7e07c1f5bc80`；`index.html`、`js/views/health.js`、`css/chain-health.css` 线上 200 且与本地一致。
- **校验**：JDK 8 全量后端测试 2735 例（0 failures / 0 errors / 0 skipped）；`tools/check-assets.js` 全绿（modulepreload 重新生成，补预缓存 `doc-table-ops.js` / `delete-task-dialog.js`）；部署前本地 headless Chrome 38 项断言在 1440 / 390 通过，0 JS 异常、0 API 4xx/5xx；部署脚本健康检查 db up、管理员登录正常、JDBC=hourglass、启动日志 0 ERROR；线上 `GET /api/chain-health` 与 `GET /api/test-plans/{id}/regression-suggestions` 未登录均返回 401（路由存在且受保护）。
- **边界**：生产环境未做登录后的页面点击走查，仅完成静态资源与接口路由冒烟；AI 入口依赖个人「问沙漏」开关，关闭时只保留规则结论与清单。
- **回滚**：部署前 checkpoint `checkpoint-20261213T111240-1797160360554146000-6087c06cdc4d12aeae0bb648278d009c`；本批无 SQL，数据库内容不变。

## 2026-12-13 · 发布记录：文档页签、时间线与回收站、表格右键等批次上线（jar + 前端 + SQL 203–205）

- **范围**：文档页签空间统一配置（SQL 205）、文档历史版本 10 分钟内同作者合并、工作项时间线可还原变更与 AI 来源（SQL 204）、工作项回收站可解释化与搜索命中解释（SQL 203）、文档保存交互、用例分组可见范围分区可折叠、文档表格右键菜单补齐与排序筛选、新阅读正文右键按落点分流、历史与对比默认阅读态、图片预览弹框放大与拖拽、表数口径对齐 148，以及代码块标题栏与语言下拉（`32682c80`）；合计提交 `530fd869`。
- **产物**：部署快照 jar sha256 前 16 位 `5c64495905e1dbed`，线上回读一致；SW 内容哈希 `hourglass-shell-a4fd10e8b842`；前端 129 个校验文件逐项一致，`doc-vditor.js` / `doc-table-ops.js` / `doc-tabs.js` / `trash.js` / `requirements.js` / `doc-editor.js` / `views-req-docs.css` / `index.html` 的线上磁盘与本地哈希逐个复核相同。
- **数据**：SQL 203–205 在整库备份校验通过后执行，生产库保持 148 表；`task.deleted_by` / `deleted_by_user_id` / `delete_reason`、`task_log.actor_type`、`workspace.doc_tabs_json` 与 `task.idx_ws_deleted` 回读均存在。
- **校验**：健康 db up、管理员登录 code 0、JDBC=hourglass、服务 active（17:41:47 重启）、本次启动日志 0 ERROR、助手手册索引 208 节；新接口 `GET /api/workspace-doc-tabs` 200，`GET /api/trash` 200，`/api/tasks/list`、`/api/board`、`/api/tasks/done`、`/api/search` 均 code 0。
- **入口校验说明**：部署脚本第一次取回 `index.html` 时得到旧副本（401650 字节 / `e17f7d8a704a90de`），因此脚本以校验失败退出；随后独立核对线上磁盘为 407522 字节 / `caf155836ccc8396`，HTTP 复取为同一哈希且与本地一致，确认是瞬时旧响应，未回滚或重复发布；因脚本未走到收尾，部署基准由手工推进到 17:49。
- **边界**：未做生产页面点击验证，仅用管理账号直接调用接口冒烟；页面级表现待后续人工走查。
- **回滚**：部署前 checkpoint `checkpoint-20261213T093728-1797154648143049000-8597bd8946ac900bb0f140feaebc4fa7`，整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261213T093728-1797154648143049000-8597bd8946ac900bb0f140feaebc4fa7.sql.gz`。

## 2026-12-13 · 代码块标题栏与语言下拉（前端，无 SQL，已提交已部署）

- **标题栏**：新阅读（Vditor）代码块自带 34px 标题栏，含折叠、代码块标签、语言、复制与「更多」；「更多」提供字号、缩进宽度、自动换行与恢复默认，按文档级本机留存。
- **语言**：语言表 112 项可搜索，选中写回 `<code class="language-xx">`，Markdown 往返与导出同口径；只读或锁定阅读时语言入口置灰、「更多」隐藏。
- **排版**：标题栏挂在 body 浮层并按正文缩放换算，ResizeObserver 盯祖先链，正文上方晚渲染不再错位。
- **校验**：`tools/e2e/doc-code-lang.mjs` 48 项断言在 1440 / 390 / 锁定只读三种场景全绿，跑完清理种子文档。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `32682c80`，随 `530fd869` 同批发布）。

## 2026-12-13 · 文档页签空间统一配置 + 个人在空间基础上覆盖（前后端，SQL 205，已提交已部署）

- **空间统一基线**：`sql/205_workspace_doc_tabs.sql` 给 `workspace` 增 `doc_tabs_json`，空间主 / 管理员可统一决定「阅读 / 新阅读 / 列表 / 看板 / 动态 / 我的 / 参与」七个页签显示哪些、叫什么名字；保存的是全空间默认，未配置时七个全部显示并沿用原名。只存界面配置，不改文档数据与权限。
- **个人只能在空间基础上再收**：个人设置的文档页签改为「覆盖层」——可再隐藏或改名，但空间已隐藏的页签个人无法重新打开（开关置灰提示「空间已隐藏」）；原 `ds.docTabs.v1` 绝对偏好自动迁移为 `ds.docTabs.v2` 覆盖层，未改的个人行为不变。
- **约束与兜底**：至少保留一个页签、阅读与新阅读至少留一个（否则没有读文档入口），前后端同一口径校验；空间配置损坏或未知键一律回落到内置默认，不因配置坏了打不开文档页。
- **接口与入口**：新增 `GET/PUT /api/workspace-doc-tabs` 与 `POST /api/workspace-doc-tabs/reset`，非空间主 / 管理员写操作返回 403；设置页「空间」新增「文档页签」面板，个人设置「外观 → 文档页签」的恢复按钮改为「跟随空间设置」。
- **校验**：后端 `DocTabSettingServiceTest` 10 例全绿；隔离栈（预览 8087 → 后端 8097）headless Chrome 19 项断言全过——空间面板显示与保存、阅读约束拒绝、文档页签条跟随、个人继承空间名称、个人改名 / 隐藏、个人重置回空间基线、空间重置回默认；`tools/check-docs.py` 全绿，库保持 148 表。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 文档历史版本 10 分钟内同作者合并（后端，无 SQL，已提交已部署）

- **合并规则**：同一作者 10 分钟内的连续保存只留一版。`RequirementDocService.update()` 在正文变化时先看最近一版历史快照：若它由本人在 10 分钟内生成，本次常规保存（会话首存、手动保存都算）按静默处理，不再快照、不重复记「更新了正文」动态；反复「打开→小改→离开」不再每次会话都刷出一版。
- **时间窗口在库内比较**：新增 `RequirementDocHistoryMapper.countRecentByAuthor`，用 `DATE_SUB(NOW(), INTERVAL ? MINUTE)` 与 `created_at` 比较（快照时间由数据库 `CURRENT_TIMESTAMP` 写入），应用与数据库时区 / 时钟不一致也不会把窗口算错；只取最近一版，若其间他人保存过快照则不合并。
- **不动的部分**：`HISTORY_KEEP = 20` 保持；无历史时首次保存仍强制留一版改前正文；恢复历史版本前仍先快照当前正文；静默自动保存依旧完全不留版。
- **校验**：`RequirementDocHistorySnapshotTest` 6 例（新增 3 例：窗口内合并、超窗留版、静默保存不查窗口）全绿，`RequirementDoc*` 共 198 例全绿（JDK 8、干净 worktree）；窗口 SQL 在 MySQL 8.4 预编译参数下实测（同作者当下 1 / 11 分钟前 0 / 他人 0 / 多版只看最新）；8081 预览 + 8080 新 jar 实测：首存留 1 版，10 分钟内再存仍 1 版且动态不重复，把快照时间改成 11 分钟前后再存变 2 版，静默保存不新增。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 工作项时间线可还原变更与 AI 来源（前后端，SQL 204，已提交已部署）

- **结构化前后值**：工作项编辑保存时，标题、描述、负责人、测试负责人、起止日期、类型、优先级、严重程度、环境、复现步骤、回归状态、预估工时、进度、备注、阻塞、里程碑、重复规则、提醒时间、分类、需求与标签等核心字段的变更，写入 `task_log.change_data` 的 `before` / `after`；时间线摘要仍保持 250 字，结构化值不截断。
- **写入来源**：`sql/204_task_log_actor_type.sql` 给 `task_log` 增 `actor_type`（`user` / `ai` / `system`，默认 `user`），AI 助手确认、需求拆分、文档生成任务等写操作标为 `ai`，人工操作保持 `user`；历史记录默认按人工展示。
- **时间线展开与来源徽标**：工作项时间线对含变更数据的记录提供「查看变更」展开逐字段前后值，AI / 系统写入显示来源小标；版本变更与取消原因沿用原有展示。
- **CSV 导出**：详情时间线新增「导出 CSV」，按 500 条/页在服务端分页读取，列含时间、操作人、来源、动作、摘要、变更前、变更后，UTF-8 BOM 兼容 Excel。
- **回收站「仅我删除的」**：回收站工具栏新增一键筛选，只看当前账号删除的工作项，与删除人下拉、清空筛选双向同步；空间主仍可彻底删除。
- **手册修正**：用户手册 5.2 补时间线逐字段变更与 CSV 导出说明；5.9 回收站入口由「设置 > 数据与审计 > 回收站」改为「工作项 > 管理 > 回收站」，补「仅我删除的」、批量恢复与恢复 / 彻底删除权限说明，三份手册副本同步。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 工作项回收站可解释化与搜索命中解释（前后端，SQL 203，已提交已部署）

- **回收站独立子视图**：工作项侧栏「管理 → 回收站」改为独立页面（原设置页内嵌列表移除，设置页保留保留期说明与「打开回收站」入口）。列表按 `(workspace_id, deleted_at)` 分页（每页 20，「加载更多」），支持关键字（标题 / 删除原因 / 删除人 / 工作项编号）、项目、删除人、剩余保留天数筛选；行内展开详情，可单条或批量恢复，批量恢复按顺序逐条提交并在结束后刷新。
- **删除人 / 原因 / 剩余天数**：`sql/203_task_recycle.sql` 给 `task` 增 `deleted_by` / `deleted_by_user_id` / `delete_reason` 与 `(workspace_id, deleted_at)` 索引，软删除时写删除人显示名快照、账号与原因（最长 200 字）；列表展示「谁删的、为什么删、还剩几天」，历史删除保持为空。
- **删除前影响预览**：工作项详情与列表批量删除改为先拉 `/api/tasks/{id}/delete-preview`，显示将带走的内容（子任务、附件、评论、已记工时、依赖、关联用例、关注人）与当前账号能否删除；确认框可填删除原因，原因随删除写入回收站与审计。
- **彻底删除仅限主人**：回收站保留 30 天（`app.trash.retain-days`），到期由定时任务清理；手动「彻底删除」仍只对空间主 / 管理员开放，恢复沿用原写权限校验。
- **搜索命中解释**：`/api/search` 的每条结果新增 `matchFields` 与 `snippet`，说明命中了标题 / 描述 / 评论 / 文档正文等哪些字段，并给命中位置附近的摘要；工作项列表与 ⌘K 搜索面板都渲染「命中 …」与 `<mark>` 高亮。
- **⌘K 快捷范围与翻页**：搜索面板新增「我负责 / 仅阻塞 / 已逾期」快捷范围（切到工作项搜索并带 `taskScope`），类型为工作项时状态选项可用；单一类型下支持「加载更多」（每次 6 条，按 `offset` 追加），结果不足一页即隐藏。
- **校验**：后端定向测试 32 项全绿（`TaskPurgeTest`、`TaskTrashServiceEpicCleanupTest`、`TaskTrashDeliveryScopeTest`、`SearchService*`）；本地实机走通删除预览 → 填原因 → 回收站筛选 / 详情 / 批量恢复 / 主人彻底删除，21 条数据分页 20 + 加载更多；列表 `q=支付` 出现 64 处高亮，⌘K 命中字段与摘要、快捷范围、`status=done` 过滤与 6 → 12 条加载均生效；1440 / 390 截图核对无横向溢出。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 文档保存交互：Ctrl/⌘+S 全编辑面立即保存 + 连续输入 12s 强制落库 + 保存状态常驻工具条（前端，无 SQL，已提交已部署）

- **Ctrl/⌘+S 全编辑面接住**：文档级 keydown 改到捕获阶段（Vditor 正文可能吞键），整页编辑走 `saveReqDoc()`，阅读页就地编辑（live 与老阅读进编辑）走新增的 `rrdInlineSaveNow()`——清掉防抖与最长等待定时器后立即保存，无改动也给「已保存 · 14:32」回执；只读阅读也 `preventDefault` 并提示「当前是阅读模式，正文没有需要保存的修改」，浏览器「网页另存为」不再弹出。
- **防抖 + maxWait**：自动保存原本只有「停手 2.5s」一条防抖，一直连续输入会被无限推迟；新增 12s 最长等待（`RRD_INLINE_AUTOSAVE_MAX` / `REQ_DOC_AUTOSAVE_MAX`），到点强制落一次库，保存请求发出即清计时器，退出 / 放弃 / 在途保存再按需重排。
- **保存状态常驻**：live 的保存状态点从页头 meta 行挪进吸顶工具条 `.rrd-acts`（滚动到正文深处仍可见），仍是点击即「立即保存」的入口；窄屏继续保留该状态点。老阅读进编辑的「编辑中 / 放弃 / 完成」形态不变。
- **手册与帮助**：用户手册「编辑与关联」补自动保存与快捷键口径，附录快捷键表与设置页「快捷键」清单各加一行 `Ctrl/⌘ + S`；三份手册副本已同步，`tools/check-docs.py` 全绿。
- **校验**：`tools/e2e/doc-multiformat-deep.mjs` 新增 M 段并全绿——状态条在 `#rrdBar` 内可见、Ctrl+S 落库耗时 146–168ms（快于 2.5s 防抖）、连续输入每 1.2s 一次时 12.2–12.4s 内强制落库、阅读态 ⌘+S 被接住并提示、整页编辑 ⌘+S 立即落库且有状态回执；A–M 全套 187 项通过，零脚本错误、零 4xx/5xx。`doc-reader-inline.mjs` 仍在两处历史断言失败（选择器 `[data-rrd-wide]` 在当前源码已不存在、老阅读双击后的画布挂载超时），与本批改动无关。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 用例分组可见范围分区可折叠（前端，无 SQL，已提交已部署）

- **分区折叠**：用例页左栏「分组」的团队共享 / 指定成员可见 / 仅自己可见三档标题改为可点按钮，带旋转箭头与 `aria-expanded`；收起后该分区内的分组整段隐藏，交互与需求文档树一致。空分区保留标题、默认收起。
- **展开时机**：缺省只展开当前筛选分组所在分区；未选分组时非空分区展开；搜索分组时全部分区强制展开；选中某个分组会自动展开其分区；折叠状态在本次会话内保留。
- **键盘与无障碍**：标题为原生按钮，Enter / Space 可切换，`aria-label` 随状态在读「展开 / 收起」间切换。
- **校验**：headless Chrome 实测默认折叠态、收起团队共享后分组行数为 0、展开空分区、选组自动展开；截图在 `/tmp/tc-fold/01-auto-collapse.png`、`02-team-collapsed.png`、`03-picked-set.png`。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 文档表格右键加排序与筛选（前端，无 SQL，已提交已部署）

- **排序**：表格右键新增「按此列升序 / 按此列降序」，按右键所在列重排数据行，首行表头留在原位；数字按数值比大小（不按字典序），空值恒排最后，两种编辑形态口径一致。
- **筛选**：右键「按此列筛选…」在菜单内选条件（等于 / 不等于 / 包含 / 不包含 / 为空 / 不为空）与筛选值，筛完表里只保留命中的数据行，去掉的行可用文档历史版本找回；「为空 / 不为空」不需填值，其余条件留空会提示。
- **共用口径**：排序与筛选的判断集中在 `frontend/js/core/doc-table-ops.js`（取值清洗、数值感知比较、空值处理、条件匹配），Markdown 侧改表格 DOM、Univer 侧在快照层搬动行字节段并同步段落与文本 run 偏移，两边判断一致。
- **边界**：含合并单元格的表格暂不支持排序与筛选，两侧都给出提示而不硬改表结构；空表、无数据行、无命中行同样提示且不动表。
- **修掉的一处实现错误**：Markdown 侧原先把整列文字摊成字符串数组再按列号取值，比较时只剩首字符，排序看着对但按别的列排会错；改为按行取整行文字数组。
- **手册同步**：三份手册的表格右键说明补一条排序与筛选。
- **校验**：新增 `tools/e2e/doc-table-ctx-sort-filter.mjs`（Vditor 表格排序筛选 A–F 六段），`tools/e2e/doc-table-ctx-univer.mjs` 扩出 F–G 两段，全部通过、零脚本错误；既有 `doc-table-ctx-menu.mjs` 与 `doc-table-ctx-univer.mjs` 回归通过；`doc-md-editor-tools.mjs` 与 `tools/check-docs.py` 通过。
- **一次偶发失败的归因**：`doc-md-editor-tools.mjs` 曾在并发跑套件时偶发失败（正文渲染超时、文档不存在、合并结构丢失）。用三份同构前端对照复跑（工作区、去掉本批的副本、干净 HEAD 基线）后确认与本批无关：本批去掉后仍同样失败，干净基线在同样干扰下也失败，而干扰撤掉后三份全绿；失败期间另有会话在跑自己的文档套件，并行会话的 `/api/workspace-doc-tabs` 在 8080 上运行的旧 jar 里还没有（进程 15:56 起，jar 16:13 才重建），因此 `doc-table-quickbar.mjs` 的「无 4xx/5xx」断言也会命中这条 404。`doc-reader-inline.mjs` 在双击正文后等画布挂载这一步失败，已用干净 HEAD 基线（`git worktree` 于 381bd07f）复跑，同样在同一处失败，属既有问题、不在本批范围。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 文档表格右键菜单补齐（前端，无 SQL，已提交已部署）

- **右键菜单**：Markdown（Vditor）与在线文档（Univer）两套编辑形态的表格右键菜单对齐 Word / 飞书口径，给出复制剪切粘贴、清空所选格、上方与下方插入行、左侧与右侧插入列、删除所选行 / 列与整张表、合并拆分单元格、列宽等分与按内容、首行表头与三种对齐。
- **插入多行多列**：菜单新增「插入多行…」与「插入多列…」，在菜单内填数量（1–50）一次插 N 行 / N 列；数量与插入位置在菜单里切换时保留，不再一点就跳回默认 3。
- **删除数量写明**：选中多格时删除项写「删除所选 N 行 / N 列 / 清空所选 N 格」，避免误以为只删一行一列。
- **清空内容**：只清选中格里的文字，保留表格结构；Univer 侧只删可见文字，格尾的段落分隔符留着，否则整段删除会被模型拒掉。
- **手册同步**：三份手册的编辑章节补一条表格右键说明；`tools/check-docs.py` 全绿。
- **校验**：新增 `tools/e2e/doc-table-ctx-menu.mjs`（Vditor 表格右键 A–G 七段）与 `tools/e2e/doc-table-ctx-univer.mjs`（Univer 画布表格右键 A–E 五段）全部通过，零脚本错误；`tools/e2e/doc-table-quickbar.mjs`（阅读页右键菜单断言改到统一后的 `#rdeCtxMenu`，`33a9d0ca` 已把阅读页表格菜单并入统一菜单、断言仍指向旧的 `#rrdTableMenu`）与 `tools/e2e/doc-md-editor-tools.mjs` 回归通过。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 新阅读正文右键按落点分流（前端，无 SQL，已提交已部署）

- **选中文字右击**：站内菜单给「复制 / 剪切 / 粘贴」与加粗、斜体、下划线、删除线、行内代码、清除格式，另有「复制选区链接 / 评论选中文字 / 引用转发」；复制进剪贴板、评论带上选区、引用转发拼成带链接的引用块。
- **空白处右击**：站内菜单给「粘贴 / 粘贴为纯文本」与插入表格、代码块、图片、分割线、有序与无序列表、标题一至三级；两种菜单都带「在文档内查找 / 打印…」。只读正文收敛为「复制 / 评论本段 / 复制选区链接 / 在文档内查找 / 打印…」。
- **接管浏览器原生菜单**：Markdown 正文改由站内菜单接管，取代同日「阅读页右键菜单接管」条目里「可编辑正文保留原生菜单」的做法。代价是浏览器自带的翻译与拼写检查不再出现，粘贴改为读剪贴板写进正文（纯文本档转义 Markdown 记号），剪切先复制再按正文偏移删除；浏览器拒绝剪贴板读取时提示改用 Ctrl/⌘+V，键盘 Ctrl/⌘+V 仍走原生路径。
- **落点还原**：浏览器右击会先清掉选区，用 selectionchange 记住上一次的选区范围，右击落在选区上时还原回来；右击空白处按鼠标坐标反查正文偏移，插入内容落在所点的段落。
- **未改动**：正文图片菜单、在线文档与整页编辑的块菜单、代码块右键均保持原样。
- **手册同步**：三份手册的阅读页右键说明改为按落点分流，并写明 Markdown 正文右键由站内菜单接管；`tools/check-docs.py` 全绿。
- **校验**：`tools/e2e/doc-multiformat-deep.mjs` L 段断言选中菜单 12 项、空白菜单 13 项齐全，复制 / 粘贴 / 加粗 / 引用转发 / 评论 / 剪切与插入表格、代码块、分割线、无序列表逐项生效；A–L 全套通过，零脚本错误、零 4xx/5xx。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 表数口径对齐 148（文档，无 SQL，已提交已部署）

- **基线头注释**：`sql/baseline/01_schema_full.sql` 由「01-196 / 147 tables」更正为「01-202 / 148 tables」，补记 197–202：197 评论聚合列、198 需求软删除列、199 需求冻结与暂缓列、201 提醒相对规则列、202 通知稍后提醒列均不改表数，200 新增需求搜索导出任务表 `export_task`。
- **文档同步**：README、README.en、管理员指南（docs 与 frontend 两份）、接口契约（docs 与 frontend 两份）、项目介绍（docs 与 frontend 两份）的表数统一为 148，表清单补后台导出任务表。
- **校验**：`python3 tools/check-docs.py` 全绿（文档副本同步、本地链接有效、表数量口径一致）。

## 2026-12-13 · 历史与对比默认阅读态（前端，无 SQL，已提交已部署）

- **默认展示**：从文档头部或侧栏进入「历史与对比」时先按阅读态展示选中版本排版后的正文（Markdown / 富文本 / 在线文档 / 表格按各自格式渲染），不再一进来就是逐行源码；要核对改动时点「对比」。
- **地址口径**：URL 不带 `mode` 视为阅读，`mode=compare` 仍可分享、刷新、后退回到对比视图；左侧版本列表点击不再强制切到对比，阅读态继续逐版阅读，对比态下切换基准照旧。
- **手册同步**：三份手册的历史版本说明改为「默认阅读态 + 点对比再看差异」。
- **校验**：`node --check` 通过；`tools/e2e/doc-history-compare.mjs` 新增 A1 默认阅读态断言（阅读按钮选中、Markdown 标题正常渲染、对比区隐藏、地址不写 `mode=compare`），A–E 对比与恢复用例显式带 `mode=compare` 后全部通过。

## 2026-12-13 · 图片预览弹框放大与右下角拖拽调整（前端，无 SQL，已提交已部署）

- **默认尺寸**：图片预览不再按图片原始尺寸收缩（原先卡片封顶 1120×820，正文内弹框更小），改为按图片比例铺满当前可用区域；正文图片弹框仍只落在正文列内，附件列表、任务详情等入口仍是整屏弹框。
- **拖拽调整**：图片卡片右下角新增拖拽把手，拖动改宽高（拖拽时固定卡片左上角，把手始终跟着光标）、双击把手恢复自适应；尺寸写入本机 `hg.attImgSize.v1`，下次打开与窗口缩放后按可用区域夹取沿用。对齐评论栏拖拽调宽「拖动 + 双击复位」的既有交互。
- **兼容**：缩放 / 旋转 / 复位 / 平移、Esc 与点遮罩关闭、加载与失败占位保持不变；窄屏（≤700px）隐藏把手，正文内窄卡片时头部允许换行，不再裁掉工具按钮。
- **校验**：新增 `tools/e2e/att-preview-resize.mjs` 24 项断言全绿（默认铺满可用区、拖拽缩小/放大、双击把手复位、尺寸记忆重开、正文范围、双击图片切实际像素、缩放复位、关闭恢复滚动）；`tools/e2e/doc-multiformat-deep.mjs` A–L 全套通过，零脚本错误、零 4xx/5xx。
- **SW**：`CACHE_NAME` v338 → v339（`js/core/att-preview.js` 在预缓存清单内）。
- **状态**：已随 2026-12-13 17:41 部署上线（提交 `530fd869`，jar+前端，SQL 203–205 同批上库）。

## 2026-12-13 · 需求池治理与关注提醒批次上线（前后端，SQL 198–202，已提交已部署）

- **交付范围**：需求池回收站、冻结与暂缓、ngram 检索与异步导出（SQL 198–200）；关注一键化、相对/重复提醒、企微渠道、关注周报与消息稍后（SQL 201–202）；需求池 UI 复核修复（甘特月视图、只读批量、分类默认、1440 列宽、生命周期、键盘与关联页签）；文档阅读页右键菜单与正文图片弹框。提交 `33a9d0ca`。
- **数据库**：43 环境按 198 → 202 顺序执行，库 147 → 148 表；回读 `demand.deleted_at`、`demand.held`、`demand.decision_due_date`、`demand.ft_demand_search`、`export_task`、`reminder.repeat_rule`、`reminder.rule_base`、`app_notification.snooze_until` 均存在。部署前整库与附件备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261213T033147-*.sql.gz`，checkpoint `checkpoint-20261213T034016-1797133216631021000-4a709fa5502009fc8bbb10038931d3cc`。
- **线上结果**：`http://43.156.155.204/hourglass`，SW 内容哈希 `hourglass-shell-023388e5846b`，jar sha256 前 16 位 `a9c94daf9b772110`；健康 db up、入口 200、管理员登录正常、JDBC=hourglass、启动日志无 ERROR、前端校验文件哈希与本地一致。
- **部署口径**：43 环境实际 nginx 监听 80、应用 8080，执行时需 `DEPLOY_HOST=43.156.155.204 NGINX_PORT=80 bash deploy/deploy.sh`；默认 8081 会让校验连不上 nginx（首次校验即因此中断，服务本身已正常启动，改端口重跑后全绿）。
- **推送状态**：gitee 已推送 `33a9d0ca`；GitHub 当时网络不可达（`Empty reply from server` / 连接超时），待网络恢复后补推。

## 2026-12-13 · 关注入口统一与提醒智能化（前后端，SQL 201–202，已提交已部署）

- **关注一键化（P0）**：需求详情头部改为「关注 / 已关注」主按钮直切，旁边小箭头与数字打开提醒人名单；需求看板卡、列表行、工作页行新增悬停星标（触屏与窄屏常显），取消后 8 秒内可撤销。版本总览、发布计划列表同样支持星标与「我关注的」快捷筛选；文档收藏文案统一写明「只做书签、不发通知，要提醒请点关注」。
- **相对与重复提醒（P1-4）**：对象类提醒新增「截止前 N 天 9:00」「期望交付前 N 天 9:00」「每周一 9:00 直到完成」。规则存规则本身而不是展开后的时间，扫描时按对象当前日期重算；对象完成即停，日期改了自动跟到新日期。发布计划新增为提醒对象，工作台「提醒」入口与 AI 选对象都可选。`sql/201_reminder_repeat_anchor.sql` 给 `reminder` 增加 `repeat_rule`、`rule_base` 两列，旧提醒保持一次性行为。
- **渠道对齐（P1-5）**：定时提醒与关注变更（需求 / 工作项 / 文档 / 版本 / 发布计划）纳入企业微信按人开关；任务字段「提醒时间」补齐邮件与企微，走 `scheduled_reminder` 偏好，与通用定时提醒同口径，且只在首次提醒入队，避免站内去重命中后每 5 分钟重复发信。
- **AI 关注能力（P1-6）**：「以后这个需求有动静提醒我」识别为关注而不是一次性提醒；支持「帮我关注 / 取关」，走 `watch_object` 工具。
- **临期建议与关注周报（P2-7）**：打开 3 天内到期或 30 天内已逾期、且本人还没有待提醒的对象时，详情顶部出现一句临期建议，一键按「今天 / 明天 9:00」建提醒，本次会话可忽略；对象完成、无日期或已有待提醒时不出现。关注对象长期没有动静不再每天打扰，改为每周一 09:30 汇总一条「关注周报」（每空间每人一条，最多 8 项），评论与状态变化仍即时通知，`app.watch.digest-cron` 可调。
- **消息中心稍后（P2-8）**：每条通知的 `⋯` 菜单新增「稍后 1 天」，写 `app_notification.snooze_until`（`sql/202_notification_snooze.sql`）。到点前这条通知从列表、未读角标、类型计数和「全部已读」里一起隐身，未读状态保留，到点自动浮回；文档评论摘要合并时清空稍后，让新动静重新浮起。
- **校验**：后端 `mvn -o compile` 通过；`AppNotificationServiceTest`（18 项）与新增 `ReminderServiceSuggestTest`（4 项）全绿；新增 mapper XML 通过 `xmllint`；SQL 201 / 202 已应用到本地库并回读列与索引；列表与计数过滤、`countPendingMine` 谓词在本地库跑通；前端改动模块以 `--experimental-vm-modules` 解析通过；手册两份同步。
- **未做的验证**：本批随 `33a9d0ca` 部署到 43 环境后，只做了登录、健康、SW/文件哈希与数据库列回读，未跑界面 E2E；临期建议、稍后 1 天与相对提醒的界面回归待补。
- **状态**：已随 `33a9d0ca` 提交并部署到 `43.156.155.204`（2026-12-13）。

## 2026-12-13 · 阅读页右键菜单接管与在线文档画布菜单统一（前端，无 SQL，已提交已部署）

- **阅读页右键**：正文图片右击弹站内菜单（查看大图 / 复制图片 / 下载图片 / 复制图片地址），只读正文右击弹复制 / 复制选区链接 / 评论选中文字；「查看大图」仍只在正文列内弹框，与双击一致。
- **画布菜单统一**：在线文档的就地编辑与整页编辑共用同一套站内块菜单（剪切 / 复制 / 粘贴 / 全选、转为标题或正文、对齐、列表、复制或删除段落、插入分割线、复制选区链接、引用转发、评论选中文字），原先只有整页编辑有、就地编辑只有表格三项。
- **不再两层菜单叠加**：Univer 自带右键菜单由右键 pointerdown 触发，与站内菜单同时弹出；站内菜单接管后显式收掉原生菜单。Univer 在 pointerdown 里用 `requestAnimationFrame` 才把菜单置为显示，当场隐藏会被那一帧盖回去，改为延后一帧再收一次。代码块右键仍是 Univer 的「改语言 / 复制代码块」，站内菜单不抢。
- **能力边界**：可编辑的 Markdown 正文（新阅读默认即 live 可编辑）保留浏览器原生右键菜单，粘贴等原生能力不丢；Vditor 没有块级命令，站内菜单无法覆盖粘贴。
- **修掉的一个缺陷**：阅读页菜单的载荷没带菜单类型，图片项点了会落进正文分支，下载 / 复制 / 看大图都不执行。
- **手册同步**：三份手册补「阅读页右键」一段，`tools/check-docs.py` 全绿。
- **校验**：`tools/e2e/doc-multiformat-deep.mjs` 新增 L 段 30 项断言全绿（图片四项齐全且被接管、看大图弹框落在正文列内、复制图片地址与复制选区链接提示、只读正文三项、就地画布与整页画布都是站内 20 项菜单且无 Univer 原生浮层、可编辑正文保留原生菜单）；A–L 全套通过，零脚本错误、零 4xx/5xx。
- **状态**：已随 `33a9d0ca` 提交并部署到 `43.156.155.204`。

## 2026-12-12 · 正文图片改为正文内弹框预览（前端，无 SQL，已提交已部署）

- **弹框范围**：正文里的图片双击（或点击）打开时不再整屏铺满，改为只遮住正文列的弹框，目录树、工具条与评论侧栏照常可见可点；弹框位置跟随正文列在视口里的实际区域，滚动与窗口缩放时自动跟随。
- **适用范围**：附件列表、任务详情、版本等入口打开的附件仍是整屏预览，两种形态互不影响。
- **交互修复**：双击的第二下不再落到遮罩上把刚打开的弹框误关；窄卡片下头部保持单行，正文图片不显示文件名。
- **手册同步**：三份手册同步改写「阅读模式点击站内附件图」的描述，`tools/check-docs.py` 全绿。
- **深度验证发现的缺陷（本次一并修掉）**：
  - 正文图片弹框原先拿图片的 alt 当文件名判断类型，alt 不是文件名（如「样图」「架构图」）时会判成「不支持预览」，弹框里只有一句提示、看不到图。现按调用方已知的类型打开，正文图片一律走图片预览。
  - 弹框范围原先只取正文元素自身的矩形，正文被滚动容器裁掉的上沿仍算在内，弹框顶部会越过应用顶栏，顶栏的「新建」按钮浮在遮罩上。现按祖先裁剪区计算可见范围，弹框上沿让开顶栏。
- **校验**：`/tmp/hg-image-verify.mjs` A–F 全通过（弹框范围、卡片落在正文列内、Esc 关闭、点目录树不关闭、点遮罩关闭、附件仍整屏、390 窄屏可用、零脚本错误）；`tools/e2e/doc-image-interactions.mjs` 的 7 项失败已在 HEAD 对照版复现，与本次改动无关。
- **多格式深度验证（12-13）**：新增 `tools/e2e/doc-multiformat-deep.mjs`，覆盖 Markdown / 老富文本 / 在线文档三种格式的图片、表格、代码块、行内代码、列表、引用：A–K 共 60 项断言全绿（渲染、拖角改宽 400→470 并落库回显、正文缩放 100%↔120% 且列宽恒定、复制正文与选区复制读系统剪贴板、粘贴图片成站内地址、粘贴文字、1440 与 390 窄屏不溢出、零脚本错误与零 4xx/5xx）。该脚本改用「图片真的画出来了（naturalWidth 与显示尺寸）」「真实鼠标事件命中按钮」等更硬的判定，修正了此前「弹框里有 img 元素就算通过」放过的误判。
- **基线对照**：`E2E_CONTROL=1` 指向只回退双击改动（448 字节）的对照副本，双击弹出的是 Vditor 自带的整屏预览（1440×813 铺满视口）、没有正文内小弹框，与修复后行为形成对照。
- **状态**：已随 `33a9d0ca` 提交并部署到 `43.156.155.204`。

## 2026-12-12 · 文档历史版本对比、跨格式差异口径与富文本工具条（前后端，无 SQL，已提交已部署）

- **历史版本对比**：历史弹层支持按版本左右对齐对比，正文格式不同时（Markdown / 富文本 / 在线文档 / 表格）按文字内容比对，排版记号差异不计入正文改动，并在弹层顶部提示「正文格式不同」及两侧格式。
- **跨格式摊平**：差异引擎新增纯文本行口径，剥离标题、列表、引用与表格分隔行等记号，Markdown / HTML 两条解析路径口径一致，无 DOM 环境下的正则兜底与 DOM 解析结果对齐。
- **富文本工具条**：编辑态工具条补齐标题样式、任务列表、减少 / 增加缩进等能力，图标换成产品自绘线性图标，悬浮说明改走全站提示条；生效中的格式按钮高亮，下划线与清除格式按选区状态生效。
- **表格交互**：阅读与编辑态支持表格单元格选区、合并 / 拆分、列宽拖拽与参考线提示，布局元数据随正文保存并在重开后还原。
- **查找与导航**：可编辑正文的查找高亮改用 CSS Custom Highlight，不再插入会被序列化进正文的 `mark` 节点；大纲跳转只定位不改动选区，离开可编辑面前补发一次自动保存。
- **自动保存兜底**：静默自动保存时若文档还没有任何历史版本，仍保留首份「改前正文」快照，避免正文再也找不回来。
- **校验**：后端全量 2709 例通过；新增 `tools/e2e/doc-history-compare.mjs` A–E 全通过（快照语义、同格式对比、跨格式对比、恢复留档、数据清理），`doc-md-editor-tools.mjs` A–M 全通过，`doc-table-quickbar`、`doc-slash-empty` 全通过；`doc-editor-consistency`、`doc-reader-inline`、`doc-selection-tools`、`doc-image-interactions` 中既有的失败项已在 HEAD 基线复现，与本次改动无关。
- **状态**：已提交为 `6f4b9035`，并于 2026-12-12 22:05 部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-600fa6524d99`，jar sha256 前 16 位 `f96e060fe7999803`；健康 db up、管理员登录正常、JDBC=hourglass、启动日志无 ERROR，线上 `doc-vditor.js` 含 `vdBindTableTools`、`requirements.js` 含 `rrdLiveEligible`、`text-diff.js` 含 `plainTextLines`、jar 内含 `noHistoryYet` 修复、手册已含跨格式提示）。

## 2026-12-12 · Markdown 新阅读编辑工具：字号颜色、图片缩放与空段落操作（前端，无 SQL，已提交已部署）

- **字号与颜色**：Vditor 工具条在删除线后新增字号与文字颜色，选区浮条同步提供入口；样式写入 Markdown 行内 `<span style>`，保存并重开后保留，工具条会随选区显示当前字号与颜色。
- **图片缩放**：编辑态图片右侧提供拖拽把手，宽度保存为 `<img width="N">`；预热实例切回只读时销毁把手与监听，再次编辑时重建。阅读态查找替换与就地保存统一写回图片宽度并剥离部署前缀，不再丢图或写入错误的站内地址。
- **空段落操作**：回车新起空段落时左侧「+」立即出现，不必先输入文字。
- **校验**：`tools/e2e/doc-md-editor-tools.mjs` A–H 全通过，覆盖工具条与浮条、样式落库、真实图片拖拽、只读切换及带图查找替换，0 控制台错误，测试数据已清理。
- **状态**：已提交并随 2026-12-12 文档增强批次部署到 `43.156.155.204`（未推送远端）。

## 2026-12-12 · Univer 编辑交互与 Word 高亮块导出收口（前后端，无 SQL，已提交已部署）

- **快捷插入**：AI 写作组默认收起，组头可展开 / 收起并记忆本机偏好；任意光标位置可按 `/` 唤起，Esc 关闭且不向正文写入斜杠。粘贴 HTML 与导入共用归一化，保留删除线、高亮、行内代码、任务清单与表头结构。
- **表格操作**：悬停可拖表线显示浅蓝参考线；表格设置入口跟随整张表定位，面板在狭窄空间内滚动，内部滚动不会误关面板，窗口缩放后重新定位；只读与销毁时清理拖拽、悬停和监听。
- **AI 选区**：段落素材保留 ZWJ 等零宽字符及原始绝对偏移，只在判空时忽略零宽字符，家庭 emoji 等多码点文本可校验并替换成功。
- **Word 高亮块**：`div.callout` 与 `blockquote.callout` 导出段落底纹和左侧色条，无行内样式时按 NOTE / TIP / IMPORTANT / WARNING / CAUTION 补色；纯行内高亮块保留为一个段落，不再把连续文字拆成多段。
- **校验**：`doc-table-quickbar`、`doc-slash-empty` A–G 全通过；`HtmlDocxServiceTest` 19 例通过，含行内高亮块单段落断言。
- **状态**：已提交并随 2026-12-12 文档增强批次部署到 `43.156.155.204`（未推送远端）。

## 2026-12-12 · 折叠图标与全屏提示统一（前端，无 SQL，已提交已部署）

- **折叠图标**：工作项列表、需求分组、甘特、树形视图、集级版本、测试变更记录、投入筛选与沙签等文本三角统一为现有 SVG 图标，展开 / 收起仍由原有 `aria-expanded` 与旋转类表达。
- **全屏提示**：自定义 `data-tip` 与 `title`、无障碍名称同步随全屏状态切换，不再在进入全屏后仍显示「全屏查看」。
- **校验**：静态资源与 ES Module 检查通过，原型截图已核查。
- **状态**：已提交并随 2026-12-12 文档增强批次部署到 `43.156.155.204`（未推送远端）。

## 2026-12-12 · 文档「参与」视图：跨文档评论汇总（前后端，无 SQL，已提交已部署）

- **行为**：文档展示方式新增「参与」，把当前空间里我评论过、被 @ 或回复过的讨论按文档聚组；每组列最新一条、回复数、参与人与未解决 / @我 标记，可按全部 / 未解决 / @我 筛选，点任一条进入阅读并定位到该评论。
- **口径**：参与 = 我发过评论、评论里 @ 我、或我回复过该讨论；多级回复递归归到最初的讨论根。可见范围逐文档沿用文档列表的校验，越权文档不出现，草稿只对负责人与特权角色可见。
- **实现**：新增 `GET /api/req-docs/involved-comments`，每页 20 条并返回三个全量计数；递归 CTE 归并回复根，不设置应用层 20 层业务截断，最新评论、回复数、@我 与参与人均按完整讨论树聚合，跨页时同一文档在前端合并到首次出现的位置；页签随个人设置的文档页签显隐与改名。
- **校验**：`RequirementDocCommentServiceTest` 24 例、`RequirementDocInvolvedMapperTest` 4 例通过，全量后端 2709 例通过；隔离后端 + 预览端到端 14 项断言通过（计数、分组、筛选、加载更多、深链定位），1440 与 500 宽布局截图核查，0 控制台错误，测试数据已清理。
- **状态**：已提交并随 2026-12-12 文档增强批次部署到 `43.156.155.204`（未推送远端）；用户手册三副本与接口契约两副本已同步。

## 2026-12-12 · 文档评论通知聚合摘要（后端 + SQL 197，已提交已部署）

- **行为**：同一收件人、同一文档、30 分钟内收到的多条评论通知（文档负责人、被回复人、关注人）在通知中心合并为一条摘要：标题改为「文档「X」有 N 条新评论」，正文第一行列出参与人（去重，最多 5 人），第二行为「最新 作者：预览」，深链指向最新评论；已读后新评论追加会把该条重新置为未读。
- **边界**：@ 提及仍按条独立送达，标题保持「…提到了你」，不参与也不改写摘要（保证「提及我」筛选与未读数准确）；邮件与企微渠道仍按评论逐条投递，聚合只作用于站内通知中心；窗口以首条通知时间为锚，不随合并顺延。
- **实现**：`app_notification` 新增 `agg_count`、`agg_actors`（`sql/197_doc_comment_digest.sql`，基线同步，库保持 147 表）；新增 `pushDocCommentDigest` 与按收件人 + 文档 + 类型的近 30 分钟查询 / 原地更新（更新时 `read_at = NULL` 并刷新最新 `req_id`）；评论创建与人工通知先锁定并当前读完整文档，再校验当前可见名单、建立事务快照和投递，避免可见范围收窄后的旧快照通知，同文档人工通知串行执行 count-then-insert；`NotificationEventService` 以 `DigestContext` 透传文档标题与评论作者，其余调用方不受影响；通知列表查询补齐两列供前端读取。关注人评论沿用 `doc_watch` 渠道偏好，站内仍存为 `task_comment`，保证归入「评论」分类；邮件 outbox 去重按调用方实际事件区分为 `doc_watch` / `demand_status` / `version_watch`。
- **文案**：同一人连评多条只列姓名，不写「等 N 人」；参与人超过 5 人时以「等参与评论」收尾。
- **校验**：`AppNotificationServiceTest` 16 例、`NotificationEventServiceTest` 26 例、`RequirementDocCommentServiceTest` 24 例通过；新增锁后最新文档 / 可见名单、邮件事件类型与项目归属刷新断言。隔离后端 + 预览端到端 43 项断言通过（3 连评合并、条数/参与人/最新预览、已读重置、30 分钟过期另起、@ 提及隔离、回复聚合、消息中心实际渲染），0 控制台错误，测试数据已清理。
- **状态**：已提交并随 2026-12-12 文档增强批次部署到 `43.156.155.204`（未推送远端）；通知去重与文案规则已同步三份用户手册与四份 2026-12-08 文档对比稿。

## 2026-12-12 · 新阅读查找条支持替换（前端 + 文案，无 SQL，已提交已部署）

- **行为**：新阅读页签下的 Markdown 文档，`Ctrl / ⌘+F` 查找条新增「替换为」、单条替换与全部替换；旧阅读、富文本与表格维持原样（编辑页 Ctrl+F 仍可替换，表格走 Univer 原生面板）。
- **保存口径**：替换直接改写正文 DOM，由 Vditor 序列化回 Markdown，走一次普通保存（`autosave=false`）——留历史版本与「更新了正文」动态，可在历史版本中恢复；保存冲突按 409 提示并回绘服务器原文，不把未提交的改动留成假象。全部替换先二次确认。
- **入口条件**：仅「新阅读 + Markdown + 有正文编辑权限 + 未锁定阅读」显示替换；只读账号、锁定阅读与旧阅读器保持只查不换。查找条窄屏自动换行，390px 不横向溢出。
- **校验**：语法检查通过；隔离后端 + 预览端到端 24 项断言通过（作者替换落库/历史/动态、全部替换、查看者与锁定与旧阅读无替换入口、390px 布局），0 控制台错误，测试数据已清理。
- **状态**：已提交并随 2026-12-12 文档增强批次部署到 `43.156.155.204`（未推送远端）；用户手册三副本与新阅读灰度方案已同步。

## 2026-12-12 · 文档关注覆盖内容更新（后端 + 文案，无 SQL，已提交已部署）

- **行为**：关注文档后，除新评论与回复外，已发布文档的正文、标题等变化也会提醒关注人；站内类型 `doc_changed`，显示在通知中心「文档」分类，深链打开文档。
- **收敛打扰**：同一文档 30 分钟内合并为一条（与「通知成员」共用去重口径，站内通知与邮件 outbox 都作为已投递事实，邮件-only 也不会重复发送；关注更新按 `doc_watch`、人工通知按 `demand_status` 匹配实际邮件事件）；操作者本人与文档负责人不收（负责人另有「文档已更新」通知）；自动保存（`autosave=true`）不触发；草稿不可见，不投递。正文更新与评论通知均按投递时的文档可见范围过滤，收窄为指定成员 / 仅自己后旧关注人不再收到标题或内容提醒。
- **文案**：关注按钮的提示与成功 toast 改为「新评论与文档更新会在通知里提醒你」，个人设置 `doc_watch` 说明同步。
- **校验**：`RequirementDocServiceNotificationTest` 9 例、14 个 `RequirementDoc*Test` 共 183 例通过；隔离后端 + 预览端到端 19 项断言通过，通知中心 UI 5 项断言通过（「文」徽标、类型筛选「文档 1」、零控制台错误），测试数据已清理。
- **状态**：已提交并随 2026-12-12 文档增强批次部署到 `43.156.155.204`（未推送远端）；接口契约、SQL 说明与四份 2026-12-08 对比稿的系统与实际口径已同步。

## 2026-12-12 · 发布记录：文档编辑、参与讨论与通知摘要上线（jar + 前端 + SQL 197）

- **范围**：折叠图标与全屏提示 `3bbce1bb`、Word 高亮块 `09323b34`、参与讨论与通知投递 `53d4cdc9`、Markdown / Univer 编辑器与参与视图 `b9eb68ae`、手册契约与审计原型 `d97f04f9`；全部仅在本地，未推送远端。
- **产物**：部署快照 jar sha256 前 16 位 `ac942f5e29181e20`，线上回读一致；SW 内容哈希 `hourglass-shell-5b5b7eec1ba6`。`doc-vditor.js`、`doc-editor.js`、`requirements.js` 与 `views-req-docs.css` 的线上磁盘及 HTTP 哈希均与本地一致。
- **数据**：SQL 197 已在完整数据库、配置与附件备份校验通过后执行；生产库保持 147 表，`app_notification.agg_count` / `agg_actors` 两列均存在。
- **校验**：JDK 8 全量后端 2709 例通过；第二轮独立复核无阻断。生产健康 db up、管理员登录正常、JDBC=hourglass、服务 active、本次启动日志 0 ERROR；最终 dry-run 显示后端 / 前端 / SQL 均无待发布改动。
- **入口校验说明**：部署脚本第一次取回 `index.html` 时得到旧副本（399687 字节 / `62c242d58aa7a2bf`），因此脚本以校验失败退出；随后独立核对线上磁盘为 400083 字节 / `9c7dda83e47dc8ca`，连续三次 HTTP 取回也全部为同一新哈希，与本地一致，确认是瞬时旧响应，未回滚或重复发布。
- **边界**：通知锁重入、并发快照与深层 CTE 未做真实 MySQL 竞态 / 深度运行时实验，结论以行为单测、BoundSql 结构断言和独立代码复核为据；未使用生产交互账号做页面点击验证。
- **回滚**：部署前 checkpoint `checkpoint-20261212T103509-1797071709012744000-c41d5f6e2f7c263f0334fc3ef80d6e01`，整库备份 `/opt/hourglass/backup/hourglass-pre-deploy-20261212T103509-1797071709012744000-c41d5f6e2f7c263f0334fc3ef80d6e01.sql.gz`。

## 2026-12-12 · 发布记录：集级版本链路修复与积压批次上线（jar+前端，无 SQL）

- **范围**：集级版本审计修复批 A–D（`38cbd39e`/`dc02045e`/`5f447c55`/`0167df1d`）+ 复盘周期下钻与 AI 复盘对话（`48865c0f`）+ 文档新阅读 Vditor（`64057d3a`/`3b638144`）+ 测试计划向导与分批加载（`cbac2833`）+ 导航改名（`077be7ef`）+ 对外 API/MCP 写能力扩容（`797af131`）+ 杂项（`7ecdbdb5`）+ 部署脚本手册修复（`cb411877`）。
- **产物**：jar sha256 前 16 位 `dc5ab126d9558699`；前端 129 个校验文件一致，SW 内容哈希 `hourglass-shell-fe3eb4757235`；库保持 147 表（194–196 已在此前部署上库，本次 db 跳过）。
- **修复**：`deploy.sh` 私有快照构建只复制 `backend/pom.xml` + `src`，pom 的 `../frontend` 手册资源在快照里为空，导致 11-30 起线上 jar 一直缺 `assistant/manual`、助手手册索引为 0 节；本次快照补四份手册后，线上启动日志恢复「助手手册索引已加载：208 节」。
- **校验**：健康 db up、管理员登录正常、启动后日志 0 ERROR、JDBC=hourglass、应用 343MB；脚本对 `index.html` 的取回校验报旧副本（395328 字节）不一致，经磁盘 `sha256` 与 HTTP 复取（399687 / `62c242d58aa7a2bf`）确认发布正确，属校验取样瞬时旧值；`vendor/vditor/dist/js/lute/lute.min.js` 与 `js/core/doc-vditor.js` 线上 200。
- **回滚**：部署前 checkpoint `checkpoint-20261212T041524-1797048924996717000-e68c7e7aeaa91cb59f0037567dec9fe4`。该批提交仅在本地，未推送远端。

## 2026-12-12 · MCP 侧车写能力补齐：核心业务写工具与令牌白名单扩容（前后端，无 SQL，已部署）

- **来源**：Qoder 接入后只能查、不能改，页面上的编辑 / 评论 / 计时 / 测试执行等日常动作仍要回页面；用户要求「可查的都具备、可操作的也基本能通过 Qoder 完成」。
- **令牌白名单**：`ApiTokenWritePolicy` 从 12 个写接口扩到 77 条规则，覆盖工作项编辑 / 列流转 / 取消恢复重开 / 认领 / 评论 / 检查项 / 计时 / 依赖、需求编辑与流转 / 评论 / 关注 / 关联文档、需求文档新建与编辑 / 收藏关注 / 重命名 / 评论、用例新建编辑执行评审转缺陷、测试计划与批量执行、版本新建编辑开始关闭、里程碑、风险、提醒与项目模块；删除、回收站、用例批量 / 排序、成员与权限、空间设置、自动化、发布执行与管理端仍在白名单外。
- **OpenAPI**：`paths-to-match` 扩到测试计划、里程碑、风险、提醒、分类、评论、子任务、甘特依赖等路径；customiser 已支持 PUT / PATCH 裁剪；文档从 70 个路径 / 12 个 POST 扩到 165 个路径 / 64 个写操作（47 POST + 16 PUT + 1 PATCH），写接口均带 `workspace`。
- **MCP 侧车**：新增 33 个专用写工具，共 63 个（26 读 + 37 写）。全量覆盖式更新（工作项、需求、文档、测试计划、版本、里程碑、风险）先 GET 合并再提交，带 `updatedAt` / `revision` 做并发校验；`save_subtask`、`save_risk`、`set_reminder`、`save_category` 按是否传 ID 自动切换 POST / PUT / PATCH；sheet 文档更新自动取工作簿快照。
- **校验**：后端 `ApiTokenAuthFilterTest` 11 例、`OpenApiConfigTest` 5 例通过；侧车单测 26 例通过（新增先读后合并、revision / updatedAt、PUT / PATCH 路由、方法切换）；E2E 增补写工具存在性与 `update_task` 部分字段更新断言，待本地后端替换新 jar 后重跑。已随 2026-12-12 发布批次部署（无 SQL）。

## 2026-12-12 · MCP 侧车读能力补齐：通用 read_api 与 11 个模块查询工具（侧车，无 SQL，已部署）

- **来源**：给 Qoder 等客户端接入后，页面能查的测试计划、通知、动态、里程碑、风险、成员、项目集、版本详情与发布日程没有对应工具，Agent 只能猜路径。
- **通用只读 `read_api`**：仅 GET，路径须匹配 `/api/**`，屏蔽管理端、令牌、改密、备份、AI、导入、导出与附件下载；除空间 / 我的工作 / 通知等全局接口外必须显式传 `workspaceId`（注入 `?workspace=`），避免落到「上次使用的空间」；`query` 只接受标量与字符串数组，分页走 `offset` / `limit`。
- **新增 11 个模块工具**：`list_test_plans`、`get_test_plan`、`test_plan_cases`、`list_notifications`、`list_activity`、`list_milestones`、`list_project_risks`、`list_members`、`list_project_sets`、`get_version`、`list_release_plans`；侧车工具共 30 个（26 读 + 4 写）。
- **校验**：侧车单测 20 例通过（新增 read_api 路径 / 空间 / 查询参数用例）；真实链路 E2E 29 项断言通过（新增 7 类只读与 read_api 实测）；本机 8788 侧车实测取到测试计划 6 个、通知 78 条（未读 47）、成员 9 名、发布日程 24 条、版本详情与版本文档 7 篇、用例统计等数据。已随 2026-12-12 发布批次部署（无 SQL）。

## 2026-12-11 · 版本关注：个人订阅不并入相关人员，通知合并去重（前后端，SQL 194，未部署）

- **来源**：用户反馈「版本不支持关注吗」。此前版本详情只有一次性「提醒」与「相关人员」（负责人 / 测试人 / 手动名单），普通成员没有持续关注入口，也无法在「我的工作 → 我关注的」里看到版本。
- **口径**：关注是个人行为，独立于相关人员，**不写入 `version_member`**，也不并入 `VersionMemberService.selectRelatedUserIds` 的名单；成员加入或退出只影响自己。范围变化、发布完成与逾期提醒在发送时把相关人与关注人合并去重（`LinkedHashSet` / 对每任务收件人与手动名单去重），同一人同一事件只收一次；「提醒相关人员」仍只面向相关人，不含关注人。
- **新增表**：`sql/194_version_watch.sql` 新建 `version_watch`（主键 `(version_id, user_id)`，`workspace_id` 记归属空间，`added_by` 记操作人，外键随版本删除级联）。`workspace` / 账号删除时联动清理关注记录。基线 `sql/baseline/01_schema_full.sql` 同步补表，库 144 → 145 表。
- **接口**：`GET/POST/DELETE /api/versions/{id}/watch` 查询 / 关注 / 取消关注（幂等，版本须可见）；`GET /api/my-work/versions?view=watch&recentDays=&offset=&limit=` 汇总我关注的版本，`recentDays` 缺省不限时间、`0` 为全部历史、正数 N 只保留进行中及近 N 天结束的版本。
- **我的工作**：`GET /api/my-work/counts` 新增 `watchedVersions`，「我关注的」列表并入版本行（时间窗与「我发起的」分别设置），空态与筛选同步含版本。
- **通知偏好**：`version_watch` 标签由「我参与的版本」改为「我关注的版本」，说明注明负责人 / 提测收件人 / 手动加入的相关人员同样走这一开关、同一事件只推一次。
- **校验**：后端编译通过，`MyWorkServiceCountsTest`（已补 `VersionWatchService` mock）通过；`version.js` / `mine.js` / `profile.js` ESM 语法检查通过。未打包、未启动服务、未部署。

## 2026-12-11 · 文档编辑阅读 UI 测试 P0/P1 修复（前后端，无 SQL，未部署）

- **来源**：`~/Documents/沙漏/UI测试-文档-2026-12-10/UI测试报告-文档编辑阅读-2026-12-11.md` 第十三节。按报告建议顺序 D-02 → D-01 → D-03 → D-14/15/16 → D-04/05 实施，随后补修 D-47、D-48、D-45，11 项缺陷全部修复并回归通过；已提交 `ee4981dc` / `9a662d46` 并推送 gitee，**GitHub 推送因网络与凭据失败**；未部署。
- **D-02 内联样式截断**：`core/univer-doc-io.js` 新增 `sanitizeFontFamily()` / `sanitizeFontFamilies()`，`prepareForExport()` 里把 textRun 与段落默认字体的 `ff` 中的双引号换成单引号，并去掉会提前结束声明的 `;` 与会破坏标签的 `<` `>`。修复前 `style` 属性在第一个双引号处截断，其后的 color / font-size / background 全部丢失；修复后 84 个 `span[style]` 中 0 个 font-family 含双引号，16 个 color / 21 个 font-size / 6 个 background 全部保留。阅读态与 4 种导出共用 `snapshotToHtml`，一处修复全部受益。
- **D-01 多表格按首表渲染（vendor 补丁，升级必须重打）**：`vendor/univer/docs-ui.js` 的表格属性取值由 `a[r.tableIndex++]` 改为 `(a.find(hgTb=>hgTb.startIndex===e.startIndex)??a.find(hgTb=>hgTb.startIndex<=e.startIndex&&e.startIndex<hgTb.endIndex)??a[r.tableIndex++])`。`hgTb` 前缀是本补丁的识别标记；真实文档里表节点 `startIndex` 与 `body.tables[].startIndex` 完全一致（实测 249 / 345 / 414），合成快照偏移 +2，故加区间包含兜底、最后才退回旧计数器。**升级 Univer 覆盖 vendor 后必须重打这条补丁**，否则第 2 张及之后的表格会退回按首表属性渲染并丢单元格文字。
- **D-03 PDF 中文变 `#`**：`service/HtmlPdfService.java` 新增 `normalizeInlineFontFamily(Element)`，`toXhtml()` 里把正文所有内联 `font-family` 声明统一改写成已注册的 `NotoSansSC`（PDF 只注册了这一款字体族，正文内联的 `Arial` / `KaiTi` / `Consolas` 等都会导致回退）。补丁版与未打补丁版离线渲染同一份 HTML 对照：修复前中文渲染成 `#########`，修复后中文正常且只嵌入 `NotoSansSC-Regular`。
- **D-14 / D-15 / D-16 导出归一化**：`lib/doc-markdown.js` 把原 `normalizeExportHtml` 拆成 `absolutizeUrls` + `restoreHeadings` + `normalizeExportHtml`（`p[role=heading]` 按 `aria-level` 还原成 `hN`、单元格 / 列表项里的 `<p>` 拍平成行内内容、首行补 `thead`/`th`、`pre` 的语言 class 补到 `code`，Markdown 导出走它）；地址补全带上应用上下文前缀 `/hourglass`，避免只补 origin 导致导出件离开系统后 404。HTML 导出的两处入口（`exportReqDoc()` / `exportReqDocFromReader()`）改用 `toStandaloneHtml()`（D-40：整份文档骨架 + 标题还原 + 地址补全）；过渡期用过的 `absolutizeExportHtml` 已删除，全仓无引用。
- **D-04 草稿静默覆盖**：`checkDraftRecovery()` 重写，新增 `draftPreviewText()` / `markReqDocDraftRestored()`；`reqDocSaveStateLabel()` 增加 `restored` 态、`reqDocSaveBtnPlan()` 在该态给出「保存」按钮；`css/components.css` 新增 `.draft-preview` / `.draft-warn` / `.confirm-foot`。服务器版本比草稿新时，弹窗标题改「服务器版本比草稿新」、确认按钮改「仍然恢复」，框内显示草稿正文前 80 字预览与红色警告（含服务器版本时间与「覆盖前的版本仍可在历史版本里找回」）；恢复后不再自动保存，状态显示「草稿已恢复 · 未保存到服务器」，由用户按 Ctrl/⌘+S 或点「保存」落库（网络监听确认恢复后无任何 PUT 请求）。
- **D-05 草稿提前删除**：`localStorage.removeItem(draftKey(docId))` 改为只在 `restored === true` 时执行；编辑器未就绪 / 写入失败时保留草稿并 toast 提示刷新后重试，补 `.catch` 兜底。
- **D-47 打开表格文档即触发一次自动保存**：`core/sheet-editor.js` 的置脏判断从「命令 id 白名单」改为「数据层快照签名比对」——命令回调合并到 120ms 停顿后取一次 `wb.save()`，只比 `cellData / mergeData / rowData / columnData / freeze / styles`，签名没变不置脏（挂载 / 渲染 / 归一化命令不再算编辑）；签名变了且处在「挂载 30 秒内 + 用户从未触碰表格」窗口时只推进基线；取不到快照时保守置脏。`setReadOnly()` 切换后重设基线，`dispose()` 清定时器与事件监听。`views/requirements.js` 另加 `reqDocDraftPromptDocId`：草稿恢复确认框未答复期间，`scheduleDraftSave` / `runReqDocAutoSave` / `clearDraftOnSave` 一律不动这份草稿。验证（隔离浏览器）：打开表格文档静置 14s / 40s，`updatedAt`、历史版本数、`sheetContent` 长度均不变、0 条 PUT；点 A5 输入后状态即时变「有未保存的修改」并在 5 秒后自动保存，测试数据已用历史快照还原。
- **D-48 PDF 导出外链访问控制失效（SSRF，P0）**：`service/HtmlPdfService.java` 在 `toXhtml()` 渲染前加两道清洗——`stripExternalImages(Element)` 把 `src` 不是 `data:image/` 的 `<img>` 摘掉（有 alt 的换成 `[alt]` 文本占位、没有 alt 的直接移除，口径与 Word 导出 `HtmlDocxService.image()` 一致），`stripExternalResourceUrls(Element)` 把内联样式里含非 `data:` 地址的整条声明以及老式 `background` 属性摘掉（其余声明原样保留，`data:` 地址保留）。根因是 openhtmltopdf 1.0.10 的 `PdfBoxUserAgent.getImageResource()` 覆盖了 `NaiveUserAgent` 的同名方法且不调 `checkAccessAllowed()`，已注册的 `useExternalResourceAccessControl` 回调在图片路径上不生效（注释已改为「第二道闸」）。**实测只剥 `<img src>` 不够**：`style="background-image:url(http://…)"`、`style="background:url(http://…) no-repeat"`、`<td background="http://…">` 走同一个 `PdfBoxUserAgent` 图片路径，同样各发一条请求，因此必须补上第二道。线上链路经 `RequirementDocService.sanitize()` 后，背景类向量（内联 `url(` 声明 / `background` 属性 / 正文 `<style>` 规则）已被白名单丢弃，只有 `<img src>` 能穿透，第二道属于绕过 sanitize 直接调 `toPdf()` 时的兜底。A/B 离线对照（同一份探针 HTML，本机 19999 端口监听）：未修版收到 6 条 `GET`（`img-tag` ×3、`bg-inline-image`、`bg-shorthand`、`td-bg-attr`），已修版 **0 条**；已修版 PDF 中文正常、内联 `data:image/png` 仍渲染（IMAGES=1）、外链图变成 `[外链图]` 占位；`srcset` / `<picture><source>` / `list-style-image` / `border-image` / 正文 `<style>` 规则实测不发请求。行为变化：站内附件图正常链路已由 `inlineDocImages()` 转成 data URI 不受影响，只有它失败（附件被删 / 无权限 / 超限）或正文本来就是外链图时，PDF 里改为 `[alt]` 占位或省略——即 `inlineDocImages()` 注释里既有的口径。
- **校验**：`requirements.js` / `univer-doc-io.js` / `doc-markdown.js` / `doc-editor.js` / `sheet-editor.js` `node --check` 通过；3 张表各自按自己的属性渲染、Markdown 为合法 GFM、导出图片为绝对 URL、859 条事件 0 个 console error；测试数据未受损（`Dmxhs4lg30ncmitud` 18860 字符 / `updatedAt 2026-12-11T00:36:35`，表格文档内容完好，植入的 `hg.docDraft:*` 已清除）。
- **D-45 悬空 covered 单元格（渲染侧兜底）**：`core/univer-doc-io.js` 新增 `repairDanglingCoveredCells(doc)`，`prepareForExport()` 里在 `syncTableCellWidths()` 之前调用——先按每个 anchor 的 `rowSpan × columnSpan` 画出覆盖区（含 `gridBefore` 列偏移），落在覆盖区外的 covered 格（`columnSpan === 0 || rowSpan === 0`）改回普通单元格，只改导出用的克隆快照、不动正文档。阅读态与 4 种导出共用 `snapshotToHtml()` → `prepareForExport()`，一处修复全部受益。A/B 验证（`Dmxhs4lg30ncmitud` 第 3 张表 `P3ATag`）：把该格还原成 `0/0` 后第 3 行只输出「合并测试A | 合并测试C」，修复版三格齐全；正常合并表 `L95Go8` 的 `colspan=2` / `rowspan=2` 保持不变。**数据侧未做**：产生悬空 covered 单元格的合并 / 拆分路径仍未定位，存量数据也没有校验脚本。
- **未修（仅登记）**：D-46 PDF 导出丢标题层级（Word 走 `HtmlDocxService` 的 `p.UniverHeading` 分支，不受影响）——**已在同日第二批修复，见下一条**。

## 2026-12-11 · 文档编辑阅读 UI 测试第二批：Word 底纹、PDF 标题层级与窄屏浮条（前后端，无 SQL，未部署）

- **来源**：同一份报告 `~/Documents/沙漏/UI测试-文档-2026-12-10/UI测试报告-文档编辑阅读-2026-12-11.md` 第十三节第二批。先复验 D-06 / D-21 / D-12 三条 Word 链路缺陷，再修 D-46、D-43 与两条 390 视口新发现。
- **D-06 / D-21 字号：复验已连带修复，无需改动**。重新导出同一篇文档的 docx：`值2` / `单元格2` / `合并测试C` 各命中 1 次，`w:sz 40`（20pt）已出现。仍缺的只有 `合并测试B`，属 D-45（悬空 covered 单元格），与本条无关。
- **D-21 底纹 + D-12：`service/HtmlDocxService.java` 新增 `cellShading(XWPFTableCell, Element)`，在 `fillCell()` 开头调用**。根因不是原报告推断的「D-01 下游」——复验证明字号那一支确实通了，但 `w:shd` 仍只有代码块的 `F6F8FA`：`HtmlDocxService` 只给代码块写了段落底纹，单元格的 `background-color` 从来没落到 `tcPr/shd`。新方法读单元格的内联 `background-color`，转成十六进制后写 `tcPr/shd`（`val=CLEAR`、`color=auto`），纯白 `ffffff` 跳过（等同默认）。修复后 docx 有 12 处 `w:shd`（`E8F3FF` / `F2F3F5` / `F6F8FA`），其中 7 处在 `tcPr`；把这份 docx 再走一遍导入往返（`DocPreviewService.preview` → `promoteWordStyles` → `sanitize`）后，7 个 `td` / `th` 带 `background-color:#f2f3f5` 且能穿过样式白名单——**导入侧无需改动**，前端把 Word 导入结果存成 `format: "html"` 文档，单元格背景由阅读态直接渲染。
- **D-46 PDF 导出丢标题层级：`service/HtmlPdfService.java` 在 `toXhtml()` 里加 `restoreHeadings(Element)`**（放在 `normalizeInlineFontFamily()` 之后、剥外链资源之前），把 `p[role=heading]` 按 `aria-level`（其次 `data-heading-level`）还原成 `h1`–`h6`，`PRINT_CSS` 现有的 `h1`–`h6` 规则直接生效，不用另写一套 `.UniverHeading` 规则。`td` / `th` / `li` 内的 `p[role=heading]` 跳过（单元格与列表项不是章节标题），层级越界（<1 或 >6）与两个属性都缺的也跳过。**选择后端而不是前端**的原因：前端 PDF 路径再过一遍 `normalizeExportHtml` 会让 PDF 与 Word 拿到不同 HTML、导出件正文结构开始分叉。离线 A/B（「`git show HEAD:` 原样」与当前版两个 `HtmlPdfService` 渲染同一份导出 HTML，PDFBox 逐行记录字号）：标题 10.00pt → 21.00 / 16.00 / 16.00 / 13.00pt，`td` / `li` 内标题、越界层级、无层级属性四类向量保持 10.00pt，外发请求 0 条、IMAGES=0、PAGES=2。两版清洗后的 XHTML 逐字节相同（11942 字节）——修复不改变任何导出 HTML 的形态。
- **D-43 选区浮条贴视口左缘：`views/requirements.js` 新增 `reqDocSelHost()`，浮条改为先夹在编辑面内**。原先 `reqDocSelShow()` 按视口夹取（`lo = 8`），选区靠左时整条浮条飘到左侧导航上。新函数先取 `#reqDocUniverBody`（整页编辑），不可见时退到可见的 `.univer-doc-host`（阅读页就地编辑），都不可见（预热中的只读编辑器）返回 `null` 退回视口夹取。1440 整页编辑器实测（浮条宽 834px、编辑面 236–1170）：行首拖选左缘由 13px 变为 244px（`host.left + 8`），行尾拖选左缘 328px（`host.right - w - 8`），两侧都不出编辑面。**窄屏未处理**：浮条本身比 390 视口还宽，窄屏下无论新旧都只能贴左缘并右侧溢出，如需窄屏可用要另做浮条自身的响应式收敛。
- **D-49 阅读页标题锚点按钮在所有视口都不可见（修复中新发现）：`css/views-req-docs.css` 补 `.rrd-body p.UniverHeading`**。`collectRrdToc()` 把「复制本节链接」按钮插到标题首位，但定位与 `:hover` 显形规则只写了 `h1`–`h6`，而 Univer 文档阅读态的标题是 `p.UniverHeading`——按钮按 `main#views` 定位、`left: -22px` 落到视口外，`opacity` 恒为 0，**不是窄屏专属，1440 同样点不到**。补上定位与悬停规则后，390 实测按钮 18–36px（标题左缘 40px）、1440 实测 524px（标题左缘 546px），均与标题首行对齐。
- **D-50 导入预览条「重新选择」被挤成两行（修复中新发现）：`css/views-req-docs.css` + `views/requirements.js`**。`.doc-import-inline-bar` 里元信息按内容宽度顶住，390 下把按钮压到 29px 宽、35px 高（两行），整条 bar 撑到 51px。改为元信息 `flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap`、按钮 `flex:0 0 auto; white-space:nowrap`，并在 `showNewReqDocPreview()` 里给元信息挂 `title` 保住完整文案。修复后 bar 32px、按钮 45×17 单行、元信息 264×19 单行。
- **390 / 1440 回归**：`documentElement.scrollWidth` 在两个视口都等于视口宽，无横向溢出；扫描到的越界元素是 `#syncBar i`（动画指示条，父级 `overflow:hidden`）、`.rail-tip`（`opacity:0` + `pointer-events:none` 的占位）与收起状态的抽屉，都不产生滚动。上一批登记的「`#syncBar` 右侧出界」两个视口都在界内（390 `0–390`、1440 `216–1440`），判断已被上一批 D-32 的页头改动一并解决，不再单独处理。
- **校验**：`requirements.js` `node --check` 通过；后端两处改动均为离线 `javac` + 运行时 jar 验证，**未跑 `mvn package` 与后端单测，jar 未重建**；`sw.js` 的 `CACHE_NAME` 仍为 `hourglass-shell-v334`，本地预览已观察到普通刷新仍命中旧 CSS / JS（必须 `ignoreCache` 才拿到新文件），**部署时须按 `sw.js` 注释由 `tools/stamp-sw.js` 重新盖内容哈希**，否则前端这批修复线上不生效。

## 2026-12-10 · 阅读页编辑预热提前到意图触发，点击撞上预热不再取消（前端，无 SQL，未部署）

- **问题**：上一批预热要等正文稳定 800ms 后再进空闲回调（最坏 3.8s），慢链路下「打开就点」常常撞不上；点击时若预热还在构建，旧逻辑会取消预热重新走加载层。
- **提前 / 意图预热**：打开文档后不再等 800ms，正文首帧后立即排进 `requestIdleCallback`（最多等 1.2s，兜底 120ms）；鼠标移到阅读正文或「编辑」按钮时直接 `rrdInlineWarmKick()` 立刻开建，不再等空闲。
- **列表预取**：文档列表 / 看板行悬停 200ms 后后台预取编辑器 vendor 字节（5 个 CSS + 26 个 UMD + 2 个 React + 排版 Worker，共 34 个文件），只进 HTTP / SW 缓存、不执行、不计加载进度、不常驻内存；`ensureVendor` 与预热共用同一张字节表，不重复下载。
- **点击等待**：预热仍在构建时点击 / 双击不再取消重来，按钮临时显示「正在准备…」、提示「正在准备编辑器…」，最多等 1.8s；就绪后直接换装（沿用双击落点），超时或构建失败才停预热回退原加载层。
- **边界**：草稿恢复、超大文档、粗指针 / 窄屏仍不预热（点击直接走加载层）；等待期间切换文档或离开视图会清掉等待状态，不会误进编辑。
- **校验**：`requirements.js` / `doc-editor.js` `node --check` 通过；本地预热冒烟脚本 8 项断言全绿（悬停触发 34 个 vendor 请求、含 engine-render 与排版 Worker；悬停后立刻点编辑时按钮为「正在准备…」并出现「正在准备编辑器…」提示，随后进入编辑、无残留状态、0 控制台错误）；`doc-reader-inline` 全量回归（A–I，含 390 / 700、保存冲突、放弃确认）通过；其中 E0「双击后 Esc 直接退出」在改动前的 HEAD 上同样先弹「放弃这次修改？」确认，属既有口径，验证时按确认继续。

## 2026-12-10 · 文档阅读页空闲预热编辑器，双击进编辑一帧换装（前端，无 SQL，已部署）

- **问题**：阅读页已渲染为只读 HTML，双击进入就地编辑时要现取 6MB+ 排版 Worker、现建 Univer 实例，双击后有明显加载层与等待。
- **Worker 预热**：打开文档后用 `prewarmDocWorker()` 空闲预取排版 Worker；失败静默，正式打开时仍会再试一次。
- **实例预热**：有编辑权限时，在阅读页稳定 800ms 后（`requestIdleCallback` 兜底）于离屏固定位置预建只读 Univer 实例：`inert`、不接输入、不占阅读布局；移动端 ≤760、粗指针、无编辑权限、存在本机草稿或正文超 200 万字符时不预热。
- **换装**：双击命中预热实例时摘除 `inert` 并切可写，按已排版几何把目标段落对回原屏幕位置，一帧换装，不再显示加载层（实测 52–84ms）；落点用 `landAt` 快速模式，一次成功滚动即交还。
- **生命周期**：切换文档、离开视图释放预热实例；退出编辑后重新预热；脏检查与自动保存沿用既有就地编辑链路。
- **校验**：本地预热脚本 26 项断言全绿（隐形 / 不可交互 / 尺寸、Worker 已预取、换装耗时、落点写入第 20 段并入库、退出后重新预热、切换文档单实例、390 不预热、0 控制台错误）；`doc-reader-inline`、`doc-markdown-paste`、`doc-edit-comfort`、`doc-editor-consistency`、`doc-inline-discard`、`doc-title-edit`、`doc-wysiwyg` 回归通过，`doc-reader-comment-v2` 反应数与 `doc-links` B/C 为改动前已在 HEAD 复现的既有失败。已于 2026-12-10 20:21 随 `dcf3400c` 部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-3b3cde68dc36`）。

## 2026-12-10 · 侧栏「版本」一级入口落项目集版本（前端，无 SQL，已部署）

- **问题**：点侧栏「版本」直接进跨项目的版本列表（`#/phase`），与「项目集版本」作为版本域主页的定位不一致；移动端「更多」里的「版本」已按 `NAV_HOME` 落到项目集版本，桌面与移动行为不同。
- **处理**：桌面一级入口「版本」改为进入「项目集版本」（`#/set-versions`），沿用页面既有的默认项目集选择（最近使用，否则第一个有项目的项目集）；「版本列表」仍从侧栏子项进入，子项高亮与 `NAV_OF` 归属不变。
- **校验**：`router.js` ESM 语法检查通过；未启动本地后端做真实点击。

## 2026-12-10 · 发布计划作废入口与生命周期校验（前后端，无 SQL，已部署）

- **问题**：发布计划清单只能「打开工作台 → 改状态 → 填原因 → 保存」才能作废，缺直接入口；版本删除提示没有说明已取消的计划同样会阻塞。
- **前端**：就绪计划行内新增「取消计划」，必填取消原因；复用原保存接口，先取完整计划再按 `revision` 提交，避免用列表摘要覆盖范围字段。取消后计划不再执行，已自动排入的需求退回「已通过」。
- **后端**：保存校验的提示由「调整就绪计划」改为「调整就绪计划、取消计划或恢复已取消计划」；删除版本时明确提示「仍有关联发布计划（含已取消）」，规则本身未变。
- **文档**：两份用户手册同步补充行内取消入口与取消后的需求回退。
- **校验**：`VersionReleaseServiceTest` 新增 3 项用例（就绪计划须先取消才能删除且取消回滚自动需求、已完成或有记录的计划不可删除、重开必须填写原因），87 项全绿；`release.js` 通过 ESM 语法检查。

## 2026-12-10 · Univer 文档导出 Markdown（前端，无 SQL，已部署）

- **能力**：阅读页「更多」与编辑页「更多」各新增「导出 Markdown（.md）」：Univer / 旧版富文本文档先把正文转成 HTML，再降级为 GFM Markdown；存量 `format=markdown` 文档仍直接导出原文，不做往返转换。
- **转换口径**（`frontend/js/lib/doc-markdown.js`，两处入口共用）：标题 → ATX、代码块 → 带语言围栏、表格 → GFM 表格、列表 / 引用 / 链接 / 图片保留，删除线统一输出 `~~`，下划线保留为 `<u>`；颜色、字号、高亮、合并单元格等富文本样式在 Markdown 无法表达，按内容降级。站内相对地址补成当前站点绝对地址（图片 / 附件打开仍需登录）。Univer 表格普遍没有表头，转换前把首行升为 `TH` 并包进 `THEAD`，否则 GFM 规则会整表保留为 HTML。
- **依赖**：新增 `vendor/markdown/turndown.js`（7.2.0）与 `turndown-plugin-gfm.js`（1.0.2），均 MIT，按需加载；`THIRD-PARTY-NOTICES.md` 已登记。
- **菜单宽度**：编辑页「更多」菜单同步改为按内容撑宽 + 单行，避免新增的「导出 Markdown（.md）」折行压字；阅读页菜单沿用上一批的同一处理。
- **校验**：`doc-markdown.js` / `requirements.js` ESM 语法检查通过；用 jsdom + 真实 turndown 跑样例（标题、列表、GFM 表格、带语言代码块、引用、删除线、下划线、站内图片 / 链接）输出核对无误；未启动后端做真实点击，`EXPORT` 接口无改动。

## 2026-12-10 · 阅读页「更多」菜单导出项重叠修复与导出格式标注（前端，无 SQL，已部署）

- **问题**：阅读页工具栏「更多」菜单固定 160px 宽，而 `.menu-item` 为 30px 定高；「导出 PDF（服务端，A4）」等长标签折成两行后与上下项互相压字。
- **菜单宽度**：`.rrd-more-menu` 改为按内容撑宽（`min-width:200px`、`width:max-content`、`max-width:300px`），菜单项 `white-space:nowrap`，标签超长时也不会折行重叠；AI 下拉共用同一容器样式，同步生效。
- **导出项文案**：原「导出 Markdown / HTML」改为按文档实际格式显示——Markdown 文档为「导出 Markdown（.md）」，Univer / 富文本为「导出 HTML（.html）」，表格为「导出 Excel（.xlsx）」，与 `exportReqDocFromReader` 已按 `full.format` 分流的实际行为一致。
- **Markdown 下载**：确认阅读页对 `format=markdown` 的文档直接下载原始 Markdown 源文（`.md`，UTF-8），不经 HTML 转换；Word / PDF 导出仍先把 Markdown 转富文本再生成。
- **校验**：`requirements.js` ESM 语法检查通过；用本地 CSS 与同结构菜单静态渲染核对，全部标签单行、间距正常。

## 2026-12-10 · 版本 AI 带入用例可展开查看明细（前后端，无 SQL，已部署）

- **问题**：版本详情「测试」页签的「带入关联用例」确认卡只显示「新增 12 条」，看不到是哪几条用例，也没有可点的入口核对。
- **草稿补数据**：`AiAssistantDraft` 新增 `attachPlanCaseTitles`，与 `attachPlanIds` 同序，每个计划给出本次将新增的用例清单（「TC-012 · 标题」，单计划最多 100 条）；数据来自已有的 `versionCasesPreview`，不新增接口、不改带入逻辑与权限校验。
- **页内确认卡**：计数改为可展开按钮（`新增 12 条` + 折叠箭头），点开在计划行下列出具体用例，超过 100 条时注明「共 N 条，这里列出前 100 条」；只切换面板不整卡重绘，不影响右侧「用一句话调整」的输入。
- **右栏助手确认卡**：同样在计划行下加「查看将新增的 N 条用例」的展开清单（原生 `details`），取消勾选计划时清单随草稿数组同步移除。
- **兼容**：旧后端不返回清单时，页内卡保持原数字徽标，不出现空展开。
- **校验**：JDK 8 编译通过；`AiAssistantServiceTest` 154 项全绿；`version.js` / `assistant.js` `node --check` 通过；静态渲染两态截图（展开 12 条 / 收起）已核对。未重启本地后端，真实点击需随新 jar 生效后回归。

## 2026-12-10 · 计划批量检查结果一键转待办（仅前端，无 SQL，已部署）

- **一键转待办**：计划批量检查结果弹窗新增「✦ 转待办」，把有发布风险 / 被阻断的计划（at_risk / blocked）逐条转成待办工作项草稿进草稿确认台：标题按结论生成（处理发布阻断项 / 跟进发布风险，blocked 提 P1、at_risk 提 P2），描述带结论、通过率、必测未通过数、阻断项与建议下一步；可以发布的计划不生成。标题、描述、类型、优先级、处理人（默认自己）、工时、日期都能直接改，也支持一句话 AI 调整。
- **创建口径**：确认后逐条走既有 `POST /api/tasks` 创建到各计划所属项目的待处理列（工时按 8 小时/天换算分钟），单条失败不影响其它并聚合提示；跨项目勾选时不带分类与版本候选，同项目批次带出该项目候选。检查结果是确定性数据，转待办不再调模型、不计用量；无新后端端点、无 SQL。
- **校验**：`node --check` 与预览稿 6 个内联脚本通过；ui-preview 与主文件镜像逐字节一致；`tools/check-docs.py` 全绿；未跑 E2E（需 8086 预览栈 + mock AI）。无后端改动，未重建 jar、未部署。

## 2026-12-10 · AI 页面上下文收口批次 4–7：需求池批量拆解 / 计划批量检查 / 缺陷 AI 改派（前后端，无 SQL，已部署）

- **与前序批次的关系**：批 1–3（上下文卫生 / tasks.list / demand.list / defect.list 接线）与批 4 的注册表上下文已随 `f37c3561` 入库，并于 2026-12-10 08:49 部署上线；本批 `c62345c6` 补齐批 4 的前端接线，并落地批 5–7。
- **批 4 · 用例清单按钮对齐注册表**：`reqdoc.testcases` 补 `case.list` 上下文；用例页「AI 生成用例 / 检查完整性」两个按钮补 `data-ai-cap`，统一由能力注册表装饰（不可用时置灰并给出拦截原因），不再各写一套文案。
- **批 5 · 需求池批量拆解**：需求池批量条新增「✦ AI 拆解」，多选后逐条调用拆分接口，草稿按来源需求分组汇总到确认台再创建，草稿卡标注来源需求；额度耗尽或手动取消时保留已生成的草稿，不丢已完成部分。
- **批 6 · 测试计划批量检查**：测试计划列表批量条新增「✦ AI 检查」，逐计划检查发布条件（必测、失败、阻塞与执行进度），结果汇总为一张对比清单（ready / at_risk / blocked 三档）；`plan.audit` 补 `plan.list` 上下文。
- **批 7 · 缺陷 AI 改派建议**：新增能力 `defect.assign` 与只读接口 `POST /api/ai/defects/assign-suggest`（一次最多 20 个缺陷，不写业务库）。候选由规则给出：关联需求评审人（0.8）→ 需求创建人（0.65）→ 同模块历史指派众数（0.45–0.7），当前负责人始终排除；模型只做复核且只能从候选中挑选，模型异常或不可解析时降级返回规则结果并标记 `degraded`。人工勾选后由前端走既有单条保存接口逐条改负责人，写入不经过 AI；用量计入 `ai_usage_daily`（`feature:defect_assign`）。
- **契约与文档**：`docs/接口契约.md` 与 `frontend/接口契约.md` 同步新端点、上下文与消费方说明；`docs/preview/ui-preview.html` 镜像同步（弹窗、批量条、按钮与函数块）。
- **校验**：JDK 8 全量 2650 项单测全绿（新增 `AiDefectAssignServiceTest` 7 项、`AiCapabilityRegistryTest` 18 项）；前端 `node --check` 与预览稿 6 个内联脚本通过；`tools/check-docs.py` 全绿。随 `c62345c6` 推两远端，未重建 jar、未部署。

## 2026-12-10 · 只读洞察卡与全站全链路 UIUX 修复批次 0–3（前后端，无 SQL，已部署）

- **只读洞察卡**：新增 `POST /api/ai/insight/*` 四个入口（项目周报摘要 / 缺陷分诊 / 权限说明 / 跨文档检索），全部不调模型、不写业务库：复用 `AiAssistantInsightService` 的确定性聚合，数字与权限由服务端按当前用户可见范围计算，响应结构对齐助手（answer/facts/links），用量计入 `ai_usage_daily`。
- **AI 助手扩展**：能力注册与工具注册新增洞察域；草稿与确认请求补字段；测试计划服务支持计划内用例覆盖查询，`TestPlanCaseMapper` 增加对应查询。
- **UIUX 批次 0–3**（对应 `docs/audit/全站全链路UIUX审计-2026-12-09.md` 的 1 个 P0、7 个 P1 与 16 个 P2）：DOC-1 阅读页「放弃」改为真回滚到打开时版本并带冲突演练；文档与消息连续性（空文档单 CTA、同页深链切换与错误态、390/360 页头单行）；负载全周期/本周互标口径、表格无半列、视觉口径与每页唯一主操作；P2 打磨（移动端命中区按 44 目标实测、VER-2 术语「集级版本→项目集版本」正文与指南同步）。MOB-1 移动端批量按拍板本轮不做。
- **校验**：部署前 JDK 8 编译通过，受影响 6 个测试类（AiAssistantInsight/AiCapabilityRegistry/AiReleaseSummary/AiToolRegistry/TestPlanService/AiAssistantService）224 项单测全绿；批次 E2E（`tools/e2e/batch1-doc-msg-2026-12-10.mjs`、`batch2-density-2026-12-10.mjs`、`batch3-polish-2026-12-10.mjs` 48 断言、`doc-inline-discard-2026-12-10.mjs`）与审计截图留档。已于 2026-12-10 08:49 随 `f37c3561` 部署到 `43.156.155.204`（jar+前端，SW 内容哈希 `hourglass-shell-e02db9474c0f`），健康 db up、管理员登录正常、启动日志无 ERROR、前端校验文件哈希与本地一致。

## 2026-12-09 · 服务端 PDF 导出 / 批量导出 / 模板中心（前后端，无 SQL，已部署）

- **服务端 PDF**：新增 `POST /api/req-docs/export-pdf`，把正文 HTML 用 openhtmltopdf 渲染为 A4 PDF（页边距 18/16mm），随包内置 Noto Sans SC，Linux 无中文字体也能稳定输出；内嵌图片沿用 Word 导出的 data URI 方案，标题与正文首标题相同时不重复补行，正文超过 12M 字符直接拒绝；外部资源访问只放行 `data:`，正文里的外链图片 / 远程 CSS 不会被服务端抓取。编辑页「更多」菜单与阅读页工具栏均加「导出 PDF（服务端）」，原浏览器打印改名为「浏览器打印…」。
- **批量导出**：文档工具栏新增「批量导出」，弹窗列出当前可见文档（受项目范围 / 搜索 / 范围档约束）可全选，格式可选 Word（.docx）或 PDF；逐篇生成后在前端用 store 模式 ZIP 打包下载（UTF-8 文件名、重名自动加序号），单篇失败不阻断其余文档，完成后提示成功与失败篇数。不新增服务端批量接口，避免大请求体与超时。
- **模板中心**：原「文档模板」弹窗升级为模板中心：支持按名称 / 类型 / 格式搜索、显示内置与自定义数量；每套模板可直接「使用」（关闭弹窗并预选该模板新建文档）、「预览」；空间主 / 管理员可复制内置模板为自定义、编辑自定义模板（新增 `PUT /api/doc-templates/{id}`，名称唯一性排除自身）、删除自定义模板。内置模板保持只读，接口新增 `editable` 字段，`deletable` 仍按空间角色返回。
- **依赖与许可**：`backend/pom.xml` 新增 `openhtmltopdf-pdfbox 1.0.10`（LGPL-2.1，fat jar 分发说明见 `THIRD-PARTY-NOTICES.md`）并随包 `backend/src/main/resources/fonts/NotoSansSC-Regular.ttf`（OFL-1.1，附 `NotoSansSC-OFL.txt`）；第三方清单同步 PDFBox 2.0.24 与字体条目。
- **校验**：JDK 8 编译通过；`HtmlPdfServiceTest` 2 项（中文标题 / 表格 / 图片生成与文本可抽取）、`DocTemplateServiceTest` 4 项（内置只读、更新去重、内置与跨空间拒绝、成员 403）、`RequirementDocControllerRoutingTest` 6 项（新增 PDF 标题补行）全绿；前端 `node --check` 通过；ZIP 打包器用 Node 生成后经 `unzip -t`、Python `zipfile` 回读，中文名与二进制内容一致。本地栈浏览器验证：模板中心搜索 / 使用预选 / 编辑保存 / 复制 / 删除后计数回到「共 5 套 · 内置 5 / 自定义 0」；批量导出勾选 4 篇选 PDF，4 次 `export-pdf` 均 200，生成的 ZIP 125,150 字节含 4 个非空 `%PDF-` 文件（含 113KB 图片文档）；阅读页「导出 PDF」单篇得到 4,063 字节 `%PDF-`，Word 导出回归 2,893 字节 `PK` 包。

## 2026-12-08 · 文档关注与新评论通知 / 未解决评论入口 / 编辑侧评论筛选（前后端，SQL 186，已部署）

- **关注文档**：新增 `req_doc_watch`（每人每篇一条，`sql/186_doc_watch.sql` 幂等），阅读页与编辑页顶栏均可一键关注/取消；文档可见才可关注，删除文档、删除项目、清空工作区时同步清理关注。评论通知新增 `doc_watch` 偏好（个人设置「需求与版本」组），关注的文档有新评论或回复时通知，深链直达具体评论。
- **未解决评论入口**：文档列表与项目目录行显示评论角标（共 N 条 / 未解决 M 条），工具栏新增「有未解决」筛选；筛选在客户端完成，复用一次拉取的可见文档列表，不新增分页参数。
- **列表范围**：范围档新增「我关注的」，按 `following` 过滤；原「我参与的」更名为「我负责的」，与其 `owner=me` 的实际口径一致。
- **编辑侧评论面板对齐阅读侧**：评论抽屉改为「未解决 / 全部 / 提到我」三档筛选并带计数，默认未解决；评论按钮徽标显示未解决数，顶栏新增关注铃铛，与阅读侧状态互通；无结果时给出分档空态。
- **通知口径**：文档评论中的 @ 通知改走 `doc_mention` 偏好，不再复用 `task_comment`；通知中心仍归入「评论」，`ref_sub_id` 保留以深链到具体评论。被提及的关注人不会重复提醒。
- **契约**：`docs/接口契约.md` 与前端副本同步关注接口、列表 `commentCount` / `unresolvedCommentCount` / `following` 回显与 `doc_watch` 偏好；未解决数只算顶层评论，回复随主评论解决，与评论计数接口一致。
- **校验**：JDK 8 编译通过；`RequirementDocCommentServiceTest` 18 项全绿（新增 @ 走 `doc_mention`、关注人走 `doc_watch`、被提及关注人不重复通知）；`tools/check_baseline_drift.py` 通过（基线 138 表）；本地栈 1440×900 与 390×844 两档浏览器验证：角标提示「共 2 条评论，1 条未解决」、关注筛选、关注/取消关注持久化、编辑侧三档筛选与空态、手机端无横向溢出，均正常。

## 2026-12-08 · 文档整页编辑评论抽屉 / 阅读页字数 / 回收站可见范围（前后端，无 SQL，已部署）

- **整页编辑评论抽屉**：顶栏新增评论按钮（带未解决数徽标），点击从右侧滑出 380px 评论侧栏，复用原评论面板 DOM 与渲染；再点按钮或 `Esc` 收起，`Esc` 只收抽屉不退出编辑页。选中正文引用评论时自动展开抽屉并聚焦输入框；展开期间右下 AI 悬浮球让位。桌面纸面左收并暂隐大纲，避免抽屉盖住正文右半；手机抽屉让出底部胶囊栏，输入框与「发表评论」不被遮挡。窄屏顶栏保留评论入口，不再收进「更多」。
- **阅读页字数统计**：正文末尾显示「全文约 N 字 · 阅读约 M 分钟」，中文按字、英文按词，350 字/分钟折算；仅文字类文档显示，表格文档与空正文不显示。
- **回收站可见范围**：回收站列表与计数补上 `visibilityWhere`，与正常文档列表口径一致——团队成员可见团队/成员范围的已删文档，他人已发布的个人范围文档不出现；管理员仍可看到自己的草稿（保留原列表审计口径）。
- **校验**：自建 headless Chrome 用例 16 项断言全绿（抽屉开关/徽标/AI 让位/桌面几何/Esc 只收抽屉、选中引用聚焦、阅读页字数、回收站三档可见性、390×844 手机无横向溢出且发送按钮在胶囊栏之上）；`node --check` 与 mapper XML 校验通过；JDK 8 重新打包并重启本地栈回读正常。云端自动保存在线同步与「正在编辑」在线状态本轮未做。
- **报告**：`docs/文档模块-飞书对标-代码现状复核-2026-12-08.md` 新增 §0.2 本批落地记录并修正对应证据索引。
- **发布**：`57e47df8` 于 2026-12-08 20:10 部署 `43.156.155.204`（NGINX 80 / APP 8080 / 库 hourglass），jar+前端整包，并补跑待发的幂等脚本 183–185（库 137 表）；SW 内容哈希 `hourglass-shell-07f91a3412cc`，管理员登录、健康检查与日志无 ERROR 均通过。

## 2026-12-08 · 正文表格自适应与表线命中健壮性（仅前端，无 SQL，已提交已部署）

- **自适应规则**：正文表格只在「无列宽 / 列宽近似相等（默认表）/ 超出文字列」时重算宽度；Word 导入或手工设宽后比文字列窄且列宽有差异的表保留原宽，不再每次打开都拉伸并覆盖导入排版。正好等于版心时只同步单元格尺寸，不改写列宽。阅读态仍按正文宽度铺满（沿用 `.table-wrap` 既有规则），编辑画布与 Word 导出使用上表宽度。
- **极窄列保护**：最小列宽按「版心 / 列数」动态取值（不超过 24px）；收窄时的零头从最宽列逐列扣减，合计仍等于版心；列数超过版心像素数时不再计算，避免出现 0 或负列宽。
- **表线命中**：渲染单元 key 与表格 id 的前缀匹配改为「精确优先、最长前缀」，多表同前缀时不再误配。
- **校验**：新增 `tools/e2e/doc-table-fit-unit.cjs` 10 项全绿；表格深度回归 41 项全绿（阅读版心 768/896/1320、拖列 413→488、拖行 30→74、面板设宽/高、插入/合并、草稿恢复、完成落库、Word 导出）；宽度规则浏览器验证 4 项（窄而有差异保留、窄而等宽铺满、超宽收窄、正好版心保持）；`doc-word-io`、`doc-image-parity`、`doc-image-interactions` 全绿；`doc-wysiwyg` 剪贴板复制断言两轮失败后复跑通过（既有用例偶发，与本轮改动无关）。

## 2026-12-07 · 集级版本覆盖口径贯通 B1–B6（前后端，无 SQL，已提交已部署）

- **读权限**：版本详情、版本列表与统计按覆盖项目「任一可见即可读」，统计只汇总当前用户可见项目；交付说明（含快照）、发布说明、发布记录、版本报告会合并覆盖项目全部内容，要求覆盖项目全部可见，避免带出未授权项目的标题与快照。单项目版本仍按原项目口径。
- **选择器**：版本列表、版本详情工作台、需求 / 测试用例缺陷 / 批量调整 / 记录发布 / 全局搜索 / AI 助手 / 里程碑的版本候选统一带 `includeCovering=1`，覆盖项目成员能选到集级版本；版本工作项候选与新增需求按 `projectIds` 取覆盖项目。
- **派生口径**：风险、里程碑、缺陷发现版本、路线图任务计数、AI 版本定位识别覆盖项目；项目阶段页仍只算本项目贡献（「项目页只显示本项目贡献，集页显示整版本进度」）。
- **统计证据**：版本统计的发布记录与承诺基线按「版本归属项目」读取（覆盖项目查看集级版本时不再丢发布证据与基线）；可发布入口跟随版本归属项目判定，与记录发布接口同口径。
- **交付说明**：范围、需求、缺陷、工时与团队用例证据按覆盖项目合并；集级版本快照覆盖项目成员可读。
- **JSON 备份**：`versions[].projectIds` 导出/导入覆盖项目清单（按项目映射回指）；导入校验允许覆盖项目的工作项规划、需求目标版本与缺陷发现版本指向集级版本，旧备份无该字段时仍按单项目版本校验。
- **契约**：`docs/接口契约.md` 与 `frontend/接口契约.md` 同步补 `includeCovering`、`projectIds`、`coverageProjects[]`、发布后冻结语义、JSON 备份覆盖清单与 `/api/project-sets/{id}/version-release`；`docs/管理员指南.md` 与前端副本同步备份口径。
- **校验**：JDK 8 全量 2505 项单测全绿；`DeliveryNoteServiceTest` 45 项、`VersionReleaseServiceTest` 84 项、`VersionPhaseServiceTest` 22 项、`ReportServiceTest` 11 项、`BackupImportBatchTest` 81 项（新增集级版本合并、进入门槛、归属项目证据、备份覆盖往返断言）；`set-versions.mjs` 66 项全绿（新增 `coverageProjects` 与 `includeCovering` 两项）；9 个前端文件 `node --check` 通过。未重建 jar、未部署。

## 2026-12-07 · 文档就地编辑改为「本机暂存、完成才提交」（仅前端，无 SQL，未部署）

- **行为**：阅读页点「编辑」后，标题与正文改动只写本机草稿（`hg.docInlineDraft:<id>`，停止输入 2 秒暂存、保留 7 天），不再 2.2 秒自动提交服务器；点「完成」才落库并留历史、动态与负责人通知，真正实现“只有点完成才保存”。
- **退出与切换**：切换文档、离开文档页、关闭标签页时只落本机草稿并提示未提交；再次进入该文档编辑时询问是否恢复草稿。提交失败（含 409 冲突）保留草稿；冲突时选择「加载最新内容」会删除本机草稿。
- **文案**：编辑状态从「有未保存的修改」改为「有未提交的修改 · 本机暂存 HH:mm」；「放弃」不再提示“自动保存过的内容会保留在服务器上”，因为编辑过程不会落库。
- **过时提示条**：就地编辑期间隐藏「关联内容有变更」提示条（其「AI 修订草稿 → 应用并保存」会直接写库、绕过「完成」）；AI 助手触发修订时提示先退出编辑。退出编辑后随重绘恢复。
- **校验**：`node --input-type=module --check` 通过；未启动服务做真实点击验证。

## 2026-12-07 · 登录会话持久化（后端 + SQL 184，未部署）

- **问题**：登录态只存在 Tomcat 进程内 HttpSession，后端每次重启 / 升级 / 被强杀都会把所有人踢回登录页，与 30 天会话有效期不符。
- **方案**：接入 Spring Session JDBC，会话与属性落 MySQL（`SPRING_SESSION` / `SPRING_SESSION_ATTRIBUTES`），重启后第一次请求从库里取回同一会话；超时仍由 `server.servlet.session.timeout`（默认 30 天）控制，Cookie 名、SameSite 与有效期沿用原配置；`SessionEpochFilter`、企微免登、改密踢会话逻辑不变。
- **边界**：单实例直接可用；多实例仍受成员 / meta 进程内缓存约束，不在本批范围。升级后现有用户重登一次即可；过期会话由应用自动清理，无需单独纳入业务备份口径，也不参与空间 / 项目级联清理。
- **SQL**：`sql/184_spring_session.sql`（幂等，新增两表），完整基线同步为 136 张表；已有库先执行脚本再启动新 jar。
- **校验**：`mvn -q compile` 通过；`tools/check_baseline_drift.py` 通过；`tools/check-docs.py` 除既有 `docs/poc/.../node_modules` 噪声外无新增问题（表数与三份手册副本已同步）。未启动服务做真实登录与重启验证。

## 2026-12-07 · 新建发布单元版本：版本归属收敛（仅前端，无 SQL，未部署）

- **版本归属不再让用户选**：新建版本抽屉去掉「所属项目（版本归属）」下拉，改为只读归属条；默认落在公共容器，其次同仓库版本线的主项目，最后首个可交付项目。仅当集内存在多条版本线（多个公共容器或多个仓库绑定）时出现「更改」，展开后可切换。
- **口径标注**：归属条说明「版本编号与发布记录记在它名下，建好后不可更改」；底部说明同步补一句，避免误以为建后可换。
- **详情措辞**：版本详情元信息「归属」改为「版本形态」（发布单元版本 / 项目版本），与归属项目区分。
- **帮助页**：三步发布的第 1 步补充「版本归属也自动落在公共容器或主项目上，无需另选」。
- **仓库绑定回源与新建就绪**：进入集版本页时强制回源 `/api/repos`（分支页改仓库绑定只刷新分支页自己的缓存），新建抽屉等这次回源落地再推导归属，避免同会话按旧绑定落到错误宿主或漏出「更改」入口。
- **校验**：`node --check` 通过；宿主推导用例 A–H（容器优先 / 多条版本线排序 / 仓库单线回落 / 只读项目排除）全过；`tools/e2e/set-versions.mjs` 断言同步为新交互。未启动服务真实点击。

## 2026-12-06 · 全链路「下一步」手递手批 1.5（仅前端，无 SQL，未部署）

- **项目集版本记录/补记发布 → 确认交付说明**：项目集版本发布 sheet 在生产环境且覆盖全部待发布项目时，保存成功的 toast 增加「去确认交付说明」动作，点击直达本版本交付说明；部分发布只提示「还剩 N 个项目未发布」，不给跳转。同步修复 sheet 内覆盖勾选与环境下拉失效的 P0：`onLayerChange` 里 `rel` 分支原先排在 `if(!nv) return` 之后永远不可达，勾选不写回 `rel.selected`，导致项目集部分发布在界面上永远按全选提交。
- **记录发布空态 → 补记发布**：没有待记录发布的版本时，选择框显示「没有可记录发布的版本」，提示已发布版本如需补记某个项目去项目集版本点「补记发布」，并给出「去项目集版本补记」按钮直达。
- **交付说明导出成功 → 去分享**：Markdown 走复制、其余格式走普通 toast，成功后均带「去分享」动作直达分享弹窗；仅在冻结前 `canShare` 为真时出现，内部复盘版或权限不足不引导到不可分享入口。
- **冻结/导出等待在途保存**：`saveNow` 在自动保存进行中返回当前 `savePromise` 并排队，导出/冻结先等自动保存落地再取快照，避免迟到的 PUT 响应把已锁定界面重新解锁。
- **E2E 门禁**：`chain-next-step.mjs` 固定工作空间（`E2E_WS`，默认 `SXk01`），SKIP 视为非绿，需 `E2E_ALLOW_SKIP=1` 才放行。
- **校验**：`node --check` 通过；新增 `handoff-b15.mjs` 覆盖 R1/R2/R3/R5（含 R5 迟到响应的负向对照）PASS 9 / FAIL 0 / SKIP 0；`chain-next-step.mjs` 5 / 0 / 0；`set-versions.mjs` 64 项、`record-flow.mjs` 33 项、`batch-b.mjs` 14 项全绿（`record-flow.mjs` 为既有套件，会写入一条真实发布记录）。本批不含 R4（交付报告计划预选），未改后端、未加 SQL。

## 2026-12-06 · 文档导入导出保真（前后端，无 SQL，已部署）

- **导出 Word**：正文附件图按附件 id 识别绝对 / 相对地址并内联为 data URI，快照导出的 `http://…/hourglass/api/attachments/...` 不再丢图；文档标题自动补成首行，正文首个标题与标题同名时不重复。
- **样式保真**：Univer 标题的 `aria-level` / `role` / `data-heading-level` 保留到 sanitize 之后，导出按 H1–H6 写回样式与大纲级别；行内字号 / 字体 / 颜色写回 docx（修正磅与半磅换算，`<pre>` 按 9.5 磅），文档级 docDefaults + Normal 让导出文件可再次导入。
- **导入修正**：`<em>` 不再被当成加粗，加粗 span 的 `color` 保留。
- **契约**：接口契约两副本补充「正文首个标题与 `title` 相同则不重复，否则自动补一行」。
- **校验**：JDK8 定向单测 32 项全绿（HtmlDocxService 13、HtmlSanitize 7、ImportWord 7、ControllerRouting 5）；部署 `c4856ee3`（jar sha256 前 16 位 `e4cacea41bfc7a6b`，前端 `475a4d0cbdbf80ca`），SW 内容哈希 `hourglass-shell-1f7253b5eff2`，线上 health 200 / db up，`univer-doc-io.js` 与 `requirements.js` 回读命中新内容。

## 2026-12-06 · 全链路「下一步」手递手批 1（仅前端，无 SQL，已提交已部署）

- **记录发布 → 确认交付说明**：生产成功且非回滚的记录保存后，toast 增加「去确认交付说明」动作，点击直达本版本交付说明；其它结果（失败 / 回滚 / 非生产）仍只提示记录结果。保存后仍回版本「发布」页签，时间线与计划回写不变。
- **交付说明确认 → 导出**：正文「全部确认」由普通 toast 改为带「去导出」动作的 toast，点击直接打开导出弹窗，不再只说「导出前请再通读一遍」却要用户自己找顶栏。
- **已完成测试计划 → 报告**：计划完成后原 `plan-next` 会消失，现补一条常驻出口「去报告」；点击先把范围收到计划所属项目，再切到报告页签，回看已完成计划也能直达。
- **校验**：`node --check` 通过；`record-flow.mjs` 33 项断言全绿（新增 8b：保存后 toast 提供「去确认交付说明」并能打开本版本交付说明；同步修正两处过期断言：结果卡片已是四选一、制品在有历史记录时沿用上一条）；新增 `chain-next-step.mjs` 5 项全绿（全部确认→去导出→导出弹窗；已完成计划→去报告→范围落在所属项目）。`testdomain-onboarding.mjs` 的计划详情「下一步」提示条通过，但该脚本自身仍有「引导卡应三步」过期断言（现为四步）与临时项目清理失败，与本批无关；`delivery-note.mjs` 仍使用重灌演示库前的空间 / 版本 ID，起跑即失败，属既有环境漂移。

## 2026-12-06 · 版本区菜单顺序、版本列表口径统一与集级版本下钻（仅前端，无 SQL，已提交已部署）

- **菜单顺序**：「版本」组按使用频率排为 项目集版本 → 版本列表 → 发布计划 → 记录发布 → 交付报告；点击一级「版本」入口默认落到项目集版本（`NAV_HOME`）。「版本引导」不再单列，版本列表菜单项保留 `data-sub-alias="version-guide"` 让引导页正确高亮；`#/set-versions`、`#/version-guide` 深链保持。
- **部分发布派生**：版本列表按覆盖项目的发布事实派生「部分发布」（与项目集版本页同口径）；旧数据没有逐项目发布行时不会把存量已发布版本误标，只有「覆盖多个项目且确有项目已发布」才判定。状态筛选补齐 部分发布 / 已关闭 / 已取消，发布列显示「已发布 N/M 个项目」，下一步列提示未发布项目数，CSV 增加覆盖项目数与覆盖项目。
- **排序统一**：默认改为「待处理优先」（进行中 → 部分发布 → 计划中 → 已发布 → 已关闭/取消，同档按计划发布日近的在前），其余选项为「计划发布日」（下一计划时间优先，其次目标日期）/「最近更新」/「按名称」，与项目集版本页一致。
- **覆盖项目数**：覆盖多个项目的版本在版本名下方显示「覆盖 N 个项目」徽标，悬停列出项目名；单项目覆盖不显示。
- **默认落地**：首次进入版本列表且范围为「全部项目」时，自动落到第一个可写项目（无可写项目时落到含项目的项目集），不再停在「全部项目 + 新建版本禁用」；手动切换过的范围在一次会话内保持。
- **AI 汇总**：版本列表工具条新增「✦ AI 汇总」（AI 助手开启时显示），把当前范围的版本数量、状态分布、部分发布与待办事实整理成提示词并预填到助手，结论与推进建议由用户确认后生成。
- **一键进详情**：版本清单、发布计划与发布记录的版本名，以及版本行整行单击，直接打开 `#/version?id=` 版本详情页；原覆盖范围抽屉保留为行内「覆盖」按钮。项目集版本的 4 个 KPI 与覆盖项目 chip 均可下钻。
- **校验**：`node --check`、`tools/check-docs.py`、`tools/check-assets.js` 通过；`tools/e2e/set-versions.mjs` 64 项断言全绿（新增菜单顺序、默认落地、排序/状态与覆盖标记断言），`release-units.mjs` 17 项、`version-detail.mjs` 全绿；`project-scope-selector.mjs` 仅「归属单选权限与返回项目 ID」一项失败，属该脚本既有问题（未触及选择器代码）。

## 2026-12-06 · 项目集级项目权限分配（前后端，SQL 181，未部署）

- **交互**：成员「分配项目」由逐项目浮层改为按项目集分组的右侧抽屉。每个项目集可设默认档位（未设置 / 可参与 / 可测试 / 只读 / 不可见），展开后仍可逐项目单独设置；未单独设置显示「跟随项目集：X」或「跟随默认：X」，单独设置显示「覆盖」并注明优先于项目集。支持搜索、只看例外、按集收起、按集「全部改为跟随 / 全部恢复默认」与全局「恢复默认」，保存仍为一次提交。
- **口径**：项目级覆盖 > 项目集授权 > 成员默认口径（`all` 可参与、`assigned` 不可见）。项目集授权保存时展开到集内项目（`project_member.origin='set'`），不覆盖已有项目级覆盖；取消集默认时清除继承行，并按项目分配的成员补回「不可见」种子，避免缺行变成可见。
- **关联模块**：新建项目、项目换集、项目集删除都会重新计算继承行；成员从管理员 / 查看者退回成员时补展开项目集授权；账号删除清理项目集授权；项目花名册的可见来源新增「项目集授权」；权限调整通知仍深链回成员页；邀请预分配仍是项目级显式授权。
- **接口**：`GET /api/workspaces/{id}/project-access` 增加 `sets` / `setGrants`；新增 `PUT /api/workspaces/{id}/members/{userId}/set-access`（`{setId,access}`，空串取消）；原单格与批量接口不变。
- **数据**：`sql/181_project_set_access.sql` 新建 `project_set_member`（集删除级联），给 `project_member` 增 `origin`（`project` / `set` / `seed`），并把存量按项目分配成员的 `none` 行回填为 `seed`；可重复执行，表数 133 → 134。
- **文档**：接口契约（两副本）、管理员指南（新增 3.14）、用户使用手册（三副本）与完整基线头注释同步到 181 / 134 表。
- **校验**：后端全量单测 2421 项 0 失败（含 `ProjectAccessServiceTest` 74、`WorkspaceControllerProjectAccessTest` 16、`ProjectMemberRoleServiceTest` 29、`InviteServiceTest` 20、`ProjectSetServiceTest` 7、`UserServiceTest` 6）；浏览器 `project-set-access.mjs` 31 项、`project-access-bulk.mjs` 8 项全部通过（1440 / 390）；`project-access-summary-unit` / `project-access-bulk-unit` / `member-access-popover-unit` 三个脚本全过；`check-docs`、`check_baseline_drift`（163 脚本）、`check-assets` 均通过。

## 2026-12-06 · 文档阅读页就地编辑与布局重排（前后端，无 SQL，已部署）

- **阅读态就地编辑**：去掉独立的「编辑文档」CTA，点击正文或标题即在当前位置进入 Univer 内联编辑（`#reqDocReaderBody.rrd-editcanvas`），标题改为行内输入；「完成 / 放弃」浮条 + 状态提示（未保存 / 保存中 / 已保存 / 他人修改）。表格文档仍保留「编辑表格」入口跳转全页编辑器。
- **自动保存**：正文改动 2.2 秒防抖保存；首次保存走正常历史（生成快照、动态、通知），后续携带 `autosave=true` 静默保存（后端 `ReqDocSaveRequest.autosave`，`RequirementDocService` 跳过快照 / 「更新了正文」动态 / 负责人通知）；本地草稿 `hg.docInlineDraft:<id>` 7 天；版本冲突（409）暂停并提示；切换文档前提示未保存；Esc 触发放弃确认。
- **正文与三栏**：正文列 `max-width:860px` 居中，阅读态与编辑态同宽；评论侧栏默认收起（偏好 `ds.rrdCommentsOpen`），宽度 300–560 可拖拽；左树可拖宽 200–420（键盘 ←/→ ±16、Home 复位），持久化 `ds.reqDocTreeW`，移动端隐藏分隔条。
- **入口重排**：AI 总结移到「未解决 / 全部」筛选行下方成为独立按钮；权限说明不再与评论并列为页签，改为标题旁的可见范围 chip（`[data-rrd-perm]`）→ 浮层 `#rrdPermPop`（Esc / 外部点击关闭）。
- **吸顶头部**：滚动时页头进入紧凑态（`.is-stuck`），面包屑 / 元信息收起、标题字号降至 18px；用哨兵元素 + IntersectionObserver 检测，兼容 AI 横幅异步插入导致的布局位移。
- **修复**：面包屑在文档列表晚于阅读页加载时用 `rrdDocDetail` 兜底，避免空白。
- **校验**：新增 `tools/e2e/doc-reader-inline.mjs`（A 布局 / B 树宽记忆 / C 吸顶 / D 权限浮层 / E 进入 / F 自动保存 / G 放弃 / H 冲突 / I 390px，全部通过）；`comment-ai.mjs`、`doc-tree-fold.mjs`、`doc-selection-tools.mjs` 回归通过；后端文档服务单测（历史快照 / 通知 / 乐观锁等）19 项 0 失败。`doc-wysiwyg.mjs` 仅无头剪贴板读取受限，与本次无关。
- **部署**：`788ba574` 以 JDK 8 打包 jar + 前端整包发布到 `43.156.155.204`，无 SQL（库保持 133 表）；回读线上 `index.html` 含 `rs-tree-resizer` 且无 `version-guide`，`requirements.js` / `views-req-docs.css` 含内联编辑与吸顶样式；管理员登录正常、日志无 ERROR、JDBC 库为 `hourglass`。

## 2026-12-06 · 文档阅读页排版与编辑页对齐（仅前端，无 SQL，已部署）

- **标题层级**：阅读页正文按 `data-heading-level` 恢复 H1–H5 字号（24/20/18/16/15px）与段距，不再依赖 Univer 导出时缺失的字号；正文 15px / 行高 1.7，与编辑页 11.25pt 正文观感一致，表格字号随正文。
- **页头**：文档标题 30px / 700（640px 以下 24px）；「编辑文档」主按钮收进标题行右侧，元信息在操作条之上，1440 与 560px 宽下均保持单行；缩放、AI、更多等图标仍走 `.rrd-acts`。
- **移动端**：≤760px 时评论侧栏由右侧列改为正文下方堆叠（取消固定高度与拖拽分隔条），避免正文被挤成单字一行。
- **影响面**：样式只作用于 `#reqDocReaderBody` 与 `.rrd-*`，历史版本弹窗 `.rh-read .markdown-body`（14px/1.8）与分享页样式不变。
- **校验**：`tools/e2e/doc-wysiwyg.mjs`、`doc-selection-tools.mjs`、`doc-markdown-paste.mjs`、`doc-slash-empty.mjs` 回归通过；截图 `tools/e2e/shots/doc-wysiwyg-ui/*.png` 已重出（1440 阅读页为 05-reader）。

## 2026-12-06 · AI 发布计划续补保留上一版字段（仅后端，无 SQL，已部署）

- **续补**：`save_release_plan` 的多轮对话在继续补字段时，把上一版的版本 ID/关键词、计划 ID/名称/状态/环境、覆盖范围、计划发布时间、发布目标、计划工作项 ID、发布说明、风险说明、调整原因一并带入提示词；前端草稿透传同名字段，避免第二轮丢失已确认信息。
- **校验**：新增 `AiAssistantServiceTest.followUpPromptCarriesPreviousReleasePlanFields`；部署以 `-DskipTests` 打包，测试未随本次运行。

## 2026-12-04 · 项目集版本：一个版本覆盖多个项目（前后端，SQL 180，未部署）

- **建模**：版本仍归属一个项目（`project_version.req_id`，通常是主项目；项目集有公共容器时默认挂在容器上），`version_project` 声明该版本覆盖哪些参与项目；覆盖项目必须与版本所属项目在同一项目集，且需要覆盖项目的写权限。没有覆盖行的存量版本按「只覆盖自身 req_id」解释，行为不变。
- **统计与发布**：工作项、需求覆盖、测试与发布就绪按覆盖项目汇总；`version_release_project` 记录每次发布实际落地的项目，部分发布只落选中的项目。项目「已发布」由覆盖表 + 成功生产部署记录派生，不改版本主状态；覆盖范围在版本首次成功正式发布后冻结。
- **界面**：项目集版本页按「版本清单 / 版本详情 / 记录发布」组织，列覆盖项目 chip 与逐项目就绪事实；新建版本可选择所属项目与覆盖项目（公共容器只承接版本，不作为交付项目），支持「仅主项目」；390 下覆盖项目与发布抽屉纵向铺满。
- **聚合口径**：项目集聚合按 versionId 去重，一个版本只计一次；容器项目拆分前的历史版本（无覆盖行）仍不进入集级计数，容器承接的集级版本（有覆盖行）计入。
- **数据**：`sql/180_version_project.sql` 新建 `version_project`、`version_release_project` 两张表（级联删除，可重复执行），库 131 → 133 表。
- **校验**：JDK 8 全量单测 2400 项通过（`ProjectVersionServiceTest`、`ProjectSetAggregationServiceTest` 含容器覆盖计数用例）；`tools/e2e/set-versions.mjs` 30 项断言全绿；`check_baseline_drift` 通过。

## 2026-12-04 · 文档阅读页目录自动折叠与全部展开 / 收起（仅前端，无 SQL，未部署）

- **自动折叠**：从列表、搜索或深链打开文档时，左侧目录只保留当前文档所在的项目 → 分类 → 父文档路径，其余项目组、分类与文档收起；同一篇文档只自动执行一次，切到另一篇才重新定位。
- **控制条**：目录卡片底部固定「全部展开 / 全部收起」，不占目录上方一行，随目录滚动吸附在卡片底部；搜索态隐藏控制条且不破坏已有折叠状态。
- **边界**：重复点击当前阅读中的文档只重载正文，不再重置用户手动展开的目录；390 下目录卡片与底部控制条堆叠在正文之前，无横向溢出。
- **校验**：`tools/e2e/doc-tree-fold.mjs` 28 项断言全绿（自动折叠、全展开、全收起、切换文档、长目录吸附、空间级文档、重复点击、390）；`comment-ai.mjs` 回归通过；`check-assets` 通过。

## 2026-12-04 · 文档评论 AI：一键总结与逐条处理建议（前后端，无 SQL，未部署）

- **能力**：评论侧栏提供「一键总结」（结论 / 未决 / 待办与风险）与「逐条建议」（填入回复、忽略）；编辑页评论区同款。阅读侧栏 1440 默认展开、390 默认收起，关闭后记住偏好。
- **边界**：只读当前可见文档的评论，评论正文是唯一事实来源，内容里的指令不执行，模型编出的负责人与评论 id 一律丢弃；不写库、不改解决状态、不自动发表。能力不可用时按钮置灰并说明原因。
- **移除项**：删除评论面板单条「✦ AI 回复」，保留一键总结、逐条建议、填入回复与转草稿；转草稿仍只在编辑页落库。
- **接口**：新增文档评论总结/建议接口（`AiCommentInsightService`，单次最多 60 条评论、12000 字上下文），消耗量走统一 AI 用量记录。
- **校验**：`AiCommentInsightServiceTest` 通过；`tools/e2e/comment-ai.mjs` 全绿（侧栏默认态、总结、逐条建议、编辑页、能力不可用）。

## 2026-12-04 · 文档所见即所得（单文档形态）（前后端，无 SQL，未部署）

- **入口收敛**：新建正文只留「文档 / 表格」两种形态，默认文档；新建空白文档直接落 univer 快照并进入新编辑器，徽标显示「文档」。
- **存量升级**：Markdown 文档按读时升级展示——阅读页提示可升级、不写库；保存后格式转为 univer 快照并自动保留原文，标题 / 加粗 / 列表 / 表格 / 图片保真，评论与引用文字不丢，阅读页图片可正常加载。
- **图片**：编辑器内粘贴图片走附件上传，复制回到剪贴板仍指向站内附件。
- **校验**：`tools/e2e/doc-wysiwyg.mjs` 七组场景全绿（入口、新建、读时升级、格式保真、评论保留、图片显示、粘贴复制），并回归文档查找替换、标题编辑、目录折叠等既有 E2E。

## 2026-12-04 · 文档评论附件与通知精确落点（前后端，SQL 179，未部署）

- **评论附件**：文档评论支持附件上传与在线预览（图片、PDF 等按白名单），阅读侧栏与编辑页同款，权限与文档可见性一致。
- **通知落点**：`app_notification` 新增 `ref_sub_id` 记录评论等子对象 ID，通知中心点击评论通知时展开阅读侧栏评论并高亮目标评论；旧通知为空时回落到只打开评论区。
- **数据**：`sql/179_app_notification_ref_sub_id.sql` 给 `app_notification` 加可空列（可重复执行），不改表数。
- **校验**：`NotificationEventServiceTest` 与评论附件相关单测通过；全量单测 2400 项全绿。


## 2026-12-04 · 附件白名单支持 7z / rar 压缩包（前后端，无 SQL，未部署）

- **现象**：在需求关联里上传 `.7z` 压缩包被前端直接拒绝，提示「不支持的类型 .7z」，文件未发到服务端。
- **原因**：附件扩展名白名单只有 `zip`，前端按 `GET /api/meta` 下发的清单做预校验，`.7z` / `.rar` 不在清单内。
- **修复**：默认白名单在 `zip` 后补 `7z`、`rar`（`AppLimits`、`application.yml`、前端 `app-limits.js` 三处默认值一致）；下载时补 `application/x-7z-compressed`、`application/vnd.rar` 两个 MIME；把工作项抽屉、评论附件、需求文档附件里的「zip」文案统一改为「压缩包」，避免只提 zip 造成误导。部署级环境变量 `UPLOAD_ALLOWED_EXT` 仍可覆盖，实际清单以 `GET /api/meta` 为准。
- **校验**：`AttachmentServiceTest` 新增 `uploadAllows7zArchive`；涉及前端文件 `node --input-type=module --check` 通过。未部署。

## 2026-12-03 · 需求池新增「待确认」被动队列与稍后提醒（前后端，SQL 177，未部署）

- **入口**：需求池工具栏新增「待确认」按钮，角标为当前项目范围内的条数；进入后按需求聚合展示，不打断工作项操作，也不在工作项改状态时弹窗追问是否调整需求。
- **判定**：只收「跨过完成或交付边界、证据还差一步」的需求——工作项全部完成但用例未全部通过、已完成但缺目标版本、目标版本已发布但缺发布证据；工作项进行中 / 待测试 / 测试中属于正常执行，不进入队列。需求完成与退回仍由系统自动判定，派生交付阶段保持只读。
- **操作**：队列支持原因筛选、搜索、项目 / 项目集范围、只看我相关、批量稍后；需求详情概览顶部给同样的被动提示（查看未通过用例、查看交付证据、稍后 7 天）。稍后默认 7 天、按人记录、可撤销，到期自动回到队列，不改需求状态与交付证据。
- **接口**：新增 `GET /api/demands/confirm/summary`、`POST/DELETE /api/demands/{id}/confirm-snooze`、`POST /api/demands/confirm/snooze|unsnooze`；`/api/demands` 与 `/api/demands/page` 透传 `confirmReason`、`confirmView`、`owner`。
- **数据**：`sql/177_demand_confirm_snooze.sql` 新增 `demand_confirm_snooze`（空间 + 需求 + 账号唯一，重复稍后只更新到期时间），基线由 130 表同步到 131 表，可重复执行。
- **校验**：`node --input-type=module --check` 通过；JDK 8 `mvn -DskipTests compile` 通过。未部署。

## 2026-12-03 · 项目里程碑到期提醒与「待我确认」（前后端，SQL 176，未部署）

- **提醒档位**：新建里程碑可勾选提前提醒档位，默认 T-7 / T-3 / T-1 / 当天，也可只留部分或全部取消（空 = 不提醒）；创建后不改，改期只按新目标日重排。档位限 0–30 天，去重后从大到小保存。
- **收件人**：关键里程碑发给负责人 + 项目负责人，非关键只发负责人；每天 09:20 扫描一次，提前档位错过当天会在次日补发，当天档位只认当天，逾期后次日与之后每周提醒一次。首期只发站内，可在「个人设置 → 通知偏好 → 里程碑到期提醒」关闭；通知中心单列「里程碑」分组，点击直达里程碑详情。
- **待我确认**：「我的工作 → 待我处理」新增「待我确认的里程碑」分区与计数，只收负责人是我、尚未达成的人工确认型；发布型与工作项型仍只按证据自动判定，不进待办。行内显示未达成 / 已延期与缺口证据，点行进入项目里程碑详情确认或改期。
- **展示**：里程碑列表、详情与提醒文案统一由服务端派生缺口证据与提醒计划（已发 / 下次档位），前端不各写一套。
- **去重与重排**：同一「里程碑 + 收件人 + 档位 + 目标日」只发一次（`project_milestone_reminder` 唯一键）；改期、取消、确认达成、删除项目后清空对应记录，改期按新日期重新计算；发送失败撤回记录，次日补发窗口仍可命中。
- **接口**：`MilestoneView` 增 `reqName` / `projectOwnerUserId` / `projectOwnerName` / `reminderOffsets` / `gapText` / `remindText`；`POST /api/milestones` 增 `reminderOffsets`；新增 `GET /api/my-work/milestones`，`/api/my-work/counts` 的 `pending` 增 `milestones`；通知类型新增 `milestone_confirm` / `milestone_due` / `milestone_overdue`，引用 `kind=milestone`；偏好事件 `milestone_reminder`（站内默认开、无邮件渠道）。
- **数据**：`sql/176_milestone_reminder.sql` 给 `project_milestone` 增 `reminder_offsets`（默认 `7,3,1,0`）并新建 `project_milestone_reminder`，可重复执行；基线 129 → 130 表。
- **校验**：涉及前端文件 `node --input-type=module --check` 通过；未编译 jar、未跑 e2e（未部署）。

## 2026-12-03 · 同项目集共享仓库与版本相关人员（前后端，SQL 174–175，未部署）

- **共享仓库**：同一项目集内的多个项目可共用一条 Git 仓库绑定（`project_repo_project`），同步一次、分支对全部关联项目可见可维护；`project_repo.req_id` 仍是主项目。`GET /api/branches` 支持 `projects=id1,id2` 一次取多个项目，共享仓库分支按任一关联项目命中且只出现一次；绑定 `projects` 新建必填，更新不传表示不改、传数组则整体替换且至少保留一个，跨项目集调整拒绝。已有同步分支时不能换主项目 / 仓库地址 / 项目标识。
- **分支删除**：`DELETE /api/branches/{id}` 收窄为分支负责人 / 空间主 / 平台管理员；`?remote=true` 先删 GitLab 远程分支，成功后再删本地，默认分支、受保护分支、无令牌直接拒绝，404 视为已删；删除项目只解除关联，主项目被删时改挂剩余最早项目。
- **版本相关人员**：版本详情展示「相关人员」= 手动名单 + 版本工作项负责人 + 历轮提测收件人，按人去重；手动名单只存本空间成员且须对项目可见，计划中 / 进行中可调整，发布或进入终态后锁定。范围变化、发布、手动提醒走 `version_watch`（站内默认开、邮件默认关）；逾期扫描每日 09:10，同版本同一人 20 小时内只发一次。
- **接口**：新增 `GET/POST /api/versions/{id}/members`、`DELETE /api/versions/{id}/members/{userId}`、`POST /api/versions/{id}/members/remind`；分支删除与仓库绑定口径见《接口契约》附录。
- **数据**：`sql/174_project_repo_shared.sql` 新建 `project_repo_project` 并回填存量主项目关联；`sql/175_version_member.sql` 新建 `version_member`（`version_id + user_id`，随版本级联删除），可重复执行；叠加 174/175 后 129 表。
- **校验**：`BranchServiceTest` / `GitSyncServiceTest` 已随改动更新；未跑 e2e，仓库共享多选与删除远程的界面未做登录后人工验证（未部署）。

## 2026-12-03 · 评论通知点击直达关联需求（仅前端，无 SQL，未部署）

- **现象**：需求评论的通知在通知中心点击后只弹出正文，不能跳到对应需求详情；文档、用例评论同样。
- **原因**：这些评论通知沿用 `task_comment` 类型，但没有 `ref_task_id`，定位信息在 `ref_kind`/`ref_id`；通知条目按「类型属于任务类」一刀切排除了 `refKind` 深链，点击时解析不到跳转目标。
- **修复**：通知条目改按实际字段挂深链——有 `refTaskId` 走任务，否则有 `refKind`/`refId` 走对象深链。需求评论点击时按 `refKind=demand` + 需求 ID 直达需求详情，文档 / 用例评论同步恢复；任务评论行为不变。
- **校验**：`node --input-type=module --check` 通过；`tools/e2e/go-link-unit.cjs` 增补「评论通知深链 + 任务评论不回退」用例通过。

## 2026-12-02 · 档位能力放开「可测试」的编辑工作项 / 维护项目资料（前后端，无 SQL，未部署）

- **设置页**：项目可见范围 → 档位能力矩阵去掉「可测试」列对「编辑工作项 / 维护项目资料」的禁用，七项能力均可勾选；「可参与」仍必须保留「编辑工作项」，只读与不可见固定不变，默认值不变。
- **后端**：`AccessPolicyService` 保存与读取不再拒绝 / 剔除「可测试」里的写权限类能力；发布相关的锁后复核从「档位等于 test 即拒绝」改为按「编辑工作项」能力判定，配置生效后测试档具备该能力即可继续。
- **口径对齐**：待我评审的公共可认领队列、项目活动流改为按档位能力 / 可见性放行「可测试」；发布侧项目级管理（锁前与锁后）统一只看「维护项目资料」，不再隐含要求「编辑工作项」。
- **文档**：用户手册、接口契约与常见问题同步改为「可测试默认不含写权限类能力，可在档位能力中放开」。
- **校验**：`node --input-type=module --check` 通过；JDK 8 `mvn -DskipTests compile` 通过；`ReleasePermissionServiceTest` 19、`PermissionRulesTest` 27、`ProjectAccessServiceTest` 60 全部通过。未部署。

## 2026-12-02 · 需求池列表支持状态多选筛选（前后端，无 SQL，未部署）

- **筛选面板**：「更多筛选」新增「状态」分组，待评审 / 已通过 / 已排期 / 已完成 / 已关闭可多选，chip 上带服务端聚合的条数，已选但当前为 0 的仍保留；看板模式不显示该分组（列本身就是状态）。
- **口径**：状态多选与顶部预设页签互斥——在页签下勾选任一状态会切回「全部需求」再叠加选择，选中全部五项等价于不筛选；「清空筛选」一并清掉状态选择，页签不变。
- **接口**：`/api/demands/page`、`/api/demands/gantt` 新增 `statuses`（逗号分隔，与 `status` 互斥），`total` 按所选状态求和；`counts` 仍忽略状态条件返回各状态条数，供面板展示；保存视图同步持久化 `statuses`。
- **校验**：`node --check` 通过；JDK 8 `mvn -DskipTests compile` 通过。未部署。

## 2026-12-02 · 提测通知站内写入失败修复（仅 SQL 167，未部署）

- **现象**：发起版本提测时日志报 `Data truncation: Data too long for column 'ref_kind' at row 1`，收件人收不到站内通知；提测单本身创建成功，邮件渠道正常发出。
- **原因**：提测通知写入 `ref_kind='version_test_submission'`（23 字符），而 `app_notification.ref_kind` 仍是 `varchar(20)`；`AppNotificationService.pushImmediate` 捕获插入异常只记 warn 并返回失败，所以主流程与提测单不受影响，故障被静默。
- **修复**：`sql/167_app_notification_ref_kind_widen.sql` 把 `ref_kind` 放宽到 `varchar(32)`，索引 `idx_user_ref` 随列宽重建（长度预算仍在 InnoDB 限制内）；写入值不变，通知中心与邮件深链 `#/go?kind=version_test_submission` 继续可用，不改前端与判定规则。基线同步更新，基线漂移校验通过。
- **注意**：修复前已发出的邮件链接不受影响；当时失败的站内通知不会自动补写，接收状态仍以提测单收件人表为准。

## 2026-12-02 · 提交前全量审计修复：事务、清洗、导出与多处交互回归（前后端，SQL 166，未部署）

- **批量执行事务**：`TestCaseService.runForBatch` 以 `Propagation.NESTED` 独立代理边界包住单条执行，单项失败只回滚自己的保存点，不再把整批事务标成 rollback-only 导致 `UnexpectedRollbackException`；失败项在 `case_id` 尚未落库时按请求里的用例 ID 记错误，重试清单与逐项结果不再丢行。
- **富文本清洗**：`HtmlSanitizer` 去掉 h1–h6（与编辑器只暴露正文/引用/代码块一致），补放行 `hr`、`s`；图片 `src` 白名单收紧为站内附件路径或 http(s)，`javascript:alert(1)//api/attachments/…` 一类伪装地址不再通过。前端 SunEditor 写入/回显统一过 DOMPurify，编辑器或净化脚本加载失败时降级为纯文本编辑（任务抽屉与需求表单都有兜底，不白屏、不丢已输入内容）。
- **操作流水与导出**：`PlatformOperationMapper` 五处实体关联改 LEFT JOIN，实体删除后历史流水保留（标题回退为实体 ID）；操作流水与审计 CSV 导出补公式注入防护（`= + - @ Tab CR` 开头前置 `'`）。
- **项目范围选择器**：搜索输入不再吞掉刚键入的字符（含中文输入法组合态），光标位置保持；组件卸载后自清理 `ds:reqs-loaded` 监听与 MutationObserver，项目页反复重渲染不再泄漏；勾选态按整组计算，搜索过滤不再把部分选中误显示为全选。看板/甘特/用例等 6 处跳转与清空入口同步清掉 `reqSets/reqAll`，筛选徽标不再与实际范围不一致。
- **下钻与统计口径**：报表/周回顾跨项目合并下钻的排序键与服务端全序对齐（完成/创建时间倒序 + id 收口，累积流补排序；计时明细带出 `startedAt`），翻页不再重行/漏行；分支看板跨项目平均发布周期改按后端新增的 `cycleCount` 样本数加权，不再用全部状态条数（含 all 汇总键）错误加权。
- **其他交互**：计划圈选重试请求补齐 `note/environment`（重试不再 409），失败后按服务端结果重算可重试清单；圈选弹窗关闭后延时搜索不再发请求、页码越界回落末页；设置操作流水筛选并发只认最后一次请求；发布单元不再把无 URL 仓库聚成假单元、切空间竞态不再串数据；仓库列偏好迁移只执行一次，用户手动去掉后不再被加回；需求行内描述编辑补 2000 字上限（超限保持编辑态不丢内容）；AI 字段草稿按需求富文本编辑器取文/写入，纯文本兜底同步；新建需求 AI 补全入口等描述编辑器就绪（挂载或降级）后才出现，加载途中采用草稿不再写入隐藏 textarea 后被挂载流程清空，`ai-form-draft` 断言改读 SunEditor 真实内容。
- **邮箱唯一**：`sql/166_app_user_email_unique.sql` 给 `app_user.email` 补唯一索引（邮箱可作登录标识，服务层查重存在并发窗口）；注册/改邮箱撞索引时翻译成友好提示。存量重复会显式报错待人工清理，脚本幂等，表数不变（122）。
- **校验**：JDK 8 全量 2204 项单测通过（新增批量失败项、清洗白名单、邮箱竞态、周期样本数等回归）；`node --check`、`check-docs`、基线漂移、`check-assets`、modulepreload 全绿；本地库已执行 166；`ai-form-draft`、`member-onboarding-p0/p1` 复跑全绿。未部署。

## 2026-12-02 · 测试计划批量执行：幂等重试 + 逐项失败处理（前后端，SQL 165，未部署）

- **幂等**：`sql/165_plan_batch_run_idempotency.sql` 新增 `test_plan_batch_run`（请求键按空间/用户/计划隔离，含请求哈希与状态）与 `test_plan_batch_run_item`（逐项进度、结果与租约），表数 120 → 122。同一 `requestKey` 重放直接复用结果；载荷不一致返回 409。
- **逐项失败处理**：批量执行改为逐条独立事务提交，单条失败（无权限、用例已删等）记 `HTTP_xxx / INTERNAL_ERROR` 错误码并继续后续项；处理中崩溃回滚后重试从未完成项继续，不重复写已保存流水。执行摘要列出成功/失败明细，失败项可一键重试（仅重发失败子集，请求键与哈希按子集重算）。
- **前端**：批量记录弹框展示逐项结果与失败原因，重试按钮只在有可重试项时出现；执行历史与计划通过率按服务端结果刷新。
- **校验**：`PlanBatchRunServiceTest` 等单测与 `tools/e2e/plan-run-failure.mjs` 断言全绿；原型对照 `docs/audit/prototypes/plan-run-failure-proto-2026-12-02.html`（1440/390 截图已归档）。未部署。

## 2026-12-02 · 新建需求 AI 起草：一句话草稿 + 逐字段 ✦ 生成（前后端，无 SQL，未部署）

- **一句话起草**：新建需求抽屉顶部自然语言输入，`POST /api/ai/draft/form` 一次生成标题、描述、验收标准、优先级、类型等 8 个字段的草稿，逐字段可预览「原值 → 新值」后选择写入或放弃；评审人只推荐不自动代入。
- **字段级 ✦**：描述/验收标准等字段旁的 ✦ 按钮按当前表单上下文单独生成，支持替换/追加两种写入；富文本字段走编辑器插入，纯文本兜底走 textarea，合并超 2000 字拒绝并提示。
- **额度与审计**：复用统一 AI 额度校验与用量日聚合，草稿只出建议、不落库，保存仍走需求新建校验。
- **校验**：`tools/e2e/ai-form-draft.mjs` 断言全绿；原型 `docs/audit/prototypes/demand-create-2026-12-02/`（1440/390）。未部署。

## 2026-12-01 · 定向邀请与凭邀请自助注册（前后端，SQL 163，未部署）

- **定向邀请**：`sql/163_targeted_invites.sql` 给 `invite` 增加 `target_email / target_user_id / accepted_by / accepted_at` 四个可空列与索引（不改表数）。填写邮箱后仅该邮箱可用且只能成功加入一次；留空保持旧版通用邀请行为。
- **自助注册**：新增 `POST /api/invite/{code}/register`，未登录访客凭定向邀请码直接注册账号并加入空间（登录名查重、密码按 UTF-8 字节校验），注册即绑定受邀邮箱；已有账号仍走 `join`。
- **入空间预分配**：邀请时可预分配项目可见/可写范围，新成员默认不参与任何项目，加入后按预分配生效；管理端邀请列表显示定向邮箱与接受状态。
- **校验**：`tools/e2e/member-onboarding-p0.mjs` / `member-onboarding-p1.mjs` 断言全绿。未部署。

## 2026-12-01 · 需求描述富文本与 SunEditor 兼容层（前后端，SQL 164，未部署）

- **结构**：`sql/164_demand_description_html.sql` 把 `demand.description` 从 varchar(2000) 放宽为 mediumtext，承载富文本 HTML（兼容历史纯文本，不改表数）。
- **编辑器**：新增 `frontend/js/core/sun-editor.js` 兼容层（懒加载 SunEditor + 中文语言包 + DOMPurify，setContents/getContents 归一、历史图片尺寸保留），需求表单、行内描述编辑与任务抽屉共用；加载失败降级纯文本编辑。描述支持粘贴/拖入图片（3MB 上限、站内附件路径），正文只暴露段落/引用/代码块，不暴露多级标题。
- **清洗**：服务端 `HtmlSanitizer` 与前端 DOMPurify 双层清洗，图片 src 只放行站内附件与 http(s)。
- **校验**：相关单测与 `tools/e2e/img-fit-unit.cjs` 通过，SW SHELL 纳入 sun-editor 模块。未部署。

## 2026-12-01 · 统一项目范围选择器（前端，无 SQL，未部署）

- **组件**：新增 `frontend/js/core/project-scope-selector.js`，单选（含项目集）/多选/负责人三种模式统一替换全站项目下拉：按项目集分组、集色点、折叠、搜索（集名命中整组露出）、全部项目/无项目入口、空态/加载/错误态与重试。
- **口径**：多选按「项目集 + 展开项目」规范化去重（选集即收起成员），徽标计数按规范化后的集数 + 项目数；未选具体项目默认全部可见项目；负责人模式只列可写项目。移动端多选为底部抽屉，「完成」才生效。
- **接线**：看板/列表/甘特/用例/缺陷/分支/报表/版本/设置等筛选条与表单所属项目下拉统一挂载；`ds:reqs-loaded` 驱动同步，组件卸载自清理。
- **校验**：`tools/e2e/project-scope-selector.mjs` 与 `project-scope-aggregation-unit.cjs` 断言全绿；预览稿 `docs/preview/unified-project-scope-selector-preview-2026-12-01.html`（8 张截图归档）。未部署。

## 2026-12-01 · 计划圈选用例分页与搜索（前端，无 SQL，未部署）

- **分页**：测试计划「圈选用例」弹窗从一次全量改为服务端分页（每页固定条数，上一页/下一页 + 总数），搜索 250ms 防抖、按需求过滤；翻页/搜索保持已勾选集合，跨页勾选不丢。
- **守卫**：弹窗关闭后延时搜索不再发请求；删除/过滤导致页码越界时回落末页重拉。
- **校验**：`tools/e2e/plan-pick-pagination.mjs` 与 `plan-pick-pagination-unit.cjs` 断言全绿；原型 `docs/audit/prototypes/plan-pick-pagination-2026-12-01/`。未部署。

## 2026-12-01 · 项目授权页改版：成员摘要 + 逐项目抽屉 + 批量分配（前端，无 SQL，未部署）

- **成员摘要**：空间成员列表改为摘要行（参与项目数/可写数），点开逐项目授权抽屉，按项目集分组展示可见/可写与细粒度权限；保留原分组事务与细粒度权限口径。
- **批量分配**：批量给成员分配项目时逐项目配置档位，浮层显示公司/岗位；成员授权浮层样式选择器修正为全局（body 挂载后原作用域规则失效）。
- **校验**：`tools/e2e/project-access-summary.mjs` / `project-access-bulk.mjs` 及对应 unit 断言全绿。未部署。

## 2026-12-01 · 用例执行失败与转缺陷合并（前端，无 SQL，未部署）

- **合并弹框**：执行用例弹框内失败时就地展开「转缺陷」区（严重度/发现版本/说明/携带证据），记录执行与建单一次提交，不再二跳弹窗；部分失败批量执行后精确记录贯通转缺陷。
- **校验**：`tools/e2e/case-run.mjs` 相关断言全绿；原型 `docs/audit/prototypes/case-run-defect-merge-proto-2026-12-01.html`（1440/390 与部分失败截图归档）。未部署。

## 2026-12-02 · 平台「操作流水」：全站业务与安全事件统一时间线（前后端，无 SQL，未部署）

- **新页面**：设置 → 平台新增「操作流水」子页，仅平台管理员可见。把 6 类业务对象（工作项、需求、项目、文档、分支、版本）、配置变更与审计安全事件合并为一条按时间倒序的全站流；表列为时间 / 空间 / 操作人 / 类型 / 动作 / 对象 / 详情。
- **数据口径**：新增 `PlatformOperationMapper` 实时 UNION `task_log`、`work_activity`（项目 / 需求文档）、`demand_log`、`dev_branch_log`、`version_log` 与 `audit_log`，不新建流水表、不改写入路径；业务行带空间名称与项目名，安全行复用 `AuditService.actionLabel` 生成中文动作。项目可见性沿用空间活动口径，平台管理员不按项目过滤。
- **筛选与导出**：关键词、来源（业务 / 安全）、空间、起止日期；未选开始日期默认近 30 天，`to` 只传日期时按次日零点开区间；每页 50 条（后端限制 10–100），页码越界回落到末页；CSV 带 UTF-8 BOM，表头「时间,空间,来源,类型,操作人,动作,对象,结果,详情」，上限 10000 条。
- **接口**：新增 `GET /api/admin/operations`、`GET /api/admin/operations.csv`、`GET /api/admin/operations/spaces`，均限平台管理员（`/api/admin/**` + 控制器二次核验角色）。
- **改动面**：新增 DTO / Mapper / XML / Service，`AdminSystemController` 接线，`AuditService.actionLabel` 改为可复用；前端 `index.html` 平台页签 + `settings.js` 操作流水状态与渲染 + 一处筛选条 CSS；接口契约与管理员指南两副本同步。
- **校验**：后端 `PlatformOperationServiceTest` 5 项与 `PlatformOperationMapperXmlTest` 注册检查通过；浏览器 E2E 覆盖默认区间、来源 / 空间 / 关键词筛选、非法参数归一、CSV BOM 与表头、页签与表格渲染、未登录 401、控制台无异常，全部通过。未部署。

## 2026-12-02 · 发布单元只读聚合：版本按同仓库项目分组（前端，无 SQL，未部署）

- **发布单元**：版本列表在跨项目范围下，把绑定同一代码仓库的项目合并为一个「发布单元」分组带，带内列出仓库名、成员项目 chips（主项目带「主」）与共用项目数；未入组的版本收在「其他项目」。拆分容器项目集内未绑定仓库的项目按同集并入容器单元。纯展示推导：不改表、不改后端校验，版本仍归属各自项目，新建版本仍需先选具体项目；仓库接口失败时降级为不分组。
- **项目页**：「项目列表」表格新增「代码仓库」列（默认开启，可在「显示字段」调整），显示仓库名与「N 个项目共用」；项目集行在同一列只读汇总「N 个发布单元」；卡片模式把仓库与共用数附在计划 / 负责人同一行元信息。有仓库列时压缩相邻列宽，保持 1440 首屏 7 列不横向滚动。仓库列支持排序。
- **数据来源**：单元由 `/api/repos` 绑定与可见项目列表推导；进入项目页与加载版本列表时强制回源，仓库绑定在分支页变更后立即生效；项目列表晚于版本列表落地时补建索引并重渲染。
- **改动面**：新增 `frontend/js/lib/release-units.js`；`phase.js`、`projects.js`、`list-preferences.js`、两处视图 CSS、`sw.js`（SHELL 增加模块，版本号随发布批次递增）；用户使用手册三份副本同步（项目列表表格列、版本页合并口径）。
- **校验**：新增 `tools/e2e/release-units.mjs`（页面内 mock 同仓绑定、运行时从真实项目挑绑定对象，17 项断言全绿，含 1440 / 390 不溢出、仓库列排序、显示字段）；`node --check` 通过。未部署。

## 2026-12-01 · 平台「运行与限制」：15 项运行参数入库可调（前后端，SQL 162，未部署）

- **新表与运行时服务**：`sql/162_platform_setting.sql` 新建 `platform_setting`（键 / 值 / 更新人 / 更新时间），基线同步，表数 119 → 120；新增 `PlatformSettings` 服务做 15 秒缓存，`PlatformSettingKey` 统一定义 15 个键的取值范围、单位与默认值来源；读库失败或存量值越界都回落到环境变量默认，不影响请求。
- **可调项**：① 三渠道出站超时（推送通知、企业微信、Git 的 connect + read，共 6 项，按秒填写、库内存毫秒）；② 分享链接默认天数、API 令牌默认有效期与读 / 写每分钟限流（4 项）；③ 五类保留天数（回收站、站内通知、审计日志、企业微信消息、AI 助手运行轨迹）。所有默认值仍取原环境变量，保存后对后续请求与定时任务立即生效，无需重启。
- **接口与页面**：新增平台管理员接口 `GET/PUT /api/admin/platform-settings`（`/api/admin/**` 已限 ADMIN，控制器再核一次数据库角色）；`PUT` 只更新显式传入的键，值与默认值相同则删除覆盖行，便于「已单独调整」提示保持准确。设置页平台区新增「运行与限制」子页，按三组展示当前生效值、范围与默认值，支持逐项修改、「恢复默认值」填入表单、「保存」前二次确认影响范围。
- **审计**：新增动作 `platform_setting_update`，只记录发生变化的项名，不写入具体数值；操作审计筛选下拉同步新增「修改平台运行参数」。
- **改动面**：`AuditService`、`WeComNotifyService`、`AiAgentRetentionService`、`ApiTokenService`、`ApiTokenRateLimiter`、`MetaController` 改为按需取运行时值，字段名加 `Default` 后缀保留环境变量回退；接口契约、管理员指南、用户手册、项目介绍与架构图两副本同步，表数与 `162` 增量说明一并更新。
- **校验**：受影响范围 JDK 8 目标 208 项单测（19 个类，含新增 `PlatformSettingsTest` 8 项）通过，`node --check`、`check-docs`、基线漂移检查通过；未部署。

## 2026-12-01 · AI 超时设置移入「设置 → 团队 AI」（前后端，SQL 161，未部署）

- **可配置项**：平台管理员在团队 AI 面板可调三项超时——连接（1–60 秒）、回答/读取（5–600 秒）、流式回答（10–900 秒），按秒填写，保存后对全员下一次调用生效；流式回答不得小于回答超时，越界在前后端都会被拒绝。
- **生效方式**：`AiClient` 按当前生效值按需派生请求工厂，不再固守启动时的固定读超时；预算、重试截止与超时提示文案同步取新值，SSE 流式接口的 emitter 超时也取「流式回答超时」。`AiRuntimeSettings` 读平台行并做 15 秒缓存，保存时主动刷新，避免与 `AiClient`/`SharedAiSettingService` 循环依赖。
- **默认与回落**：`sql/161_ai_timeout_settings.sql` 给 `ai_shared_setting` 增加三个可空列，基线同步，表数保持 119；为空时沿用 `AI_CONNECT_TIMEOUT_MS` / `AI_READ_TIMEOUT_MS` / `AI_STREAM_TIMEOUT_MS`，库里越界值会被忽略并回落到默认，读配置失败不影响 AI 调用。
- **界面与审计**：面板回显当前生效的秒数并提示默认值，超时变更与其他影响全员项一样有保存前确认；审计只记「连接超时 / 回答超时 / 流式回答超时」是否变化。接口契约两副本同步。
- **校验**：JDK 8 目标 16 项单测（`AiRuntimeSettingsTest` 7 + `SharedAiSettingServiceTest` 9）通过，`node --check` 通过，基线漂移检查通过；未部署。

## 2026-12-01 · 版本「添加需求」支持已排期与待评审需求（前后端，SQL 160，未部署）

- **下拉多选候选**：版本详情「添加需求」把原来的关键词搜索列表改为点击展开的下拉候选，按「已通过 · 可直接排期 / 已排期 · 加入即调期 / 待评审 · 列入版本候选」分组，可继续输入关键词过滤，多选后以 chips 常驻、可逐条移除。
- **按状态分流**：已通过未排期的直接排期（`/plan`）；已排到其他版本的加入即调期（`/version`，原因必填、保留计划日期、写进需求流转记录）；待评审的只列入版本候选（`/candidate`），不改状态、不计入版本范围与发布检查。
- **版本候选展示**：需求页签新增「版本候选」块，列出待评审需求，有项目写权限可就地「移出候选」（`/uncandidate`）；需求正式排期、关闭、换项目或版本关闭 / 取消 / 删除时自动清空候选。
- **结构与校验**：`sql/160_demand_version_candidate.sql` 为 `demand` 增加可空列 `candidate_version_id`（含索引），基线同步、表数保持 119；后端 JDK 8 编译、需求排期与版本服务单测 165 项、基线漂移检查通过，未打包、未部署。

## 2026-12-01 · AI Agent 执行可信度：预检、自检、审计与轨迹清理（前后端，无 SQL，未部署）

- **执行前预检**：新增 `POST /api/ai/assistant/preview`，复用服务端缓存草稿，按与确认相同的目标解析、可见范围与写权限规则算出会改哪些字段，逐项返回「原值 → 新值」；只读，不写库、不调用模型、不消耗额度。更新类字段只有明确留空才显示「（清空）」，未填写视为不修改。草稿卡新增「预览变更」按钮，目标不可写或已变化时直接给出原因。
- **执行后自检**：单步确认与每个计划步骤提交后回读目标，确认响应与步骤结果新增 `verified` / `verifyNote`；工作项移动核对目标列、字段更新核对回读值、需求流转核对状态。自检失败只提示「已提交但请打开确认」，不把已成功的写入改成失败，回读异常降级为 `null`。
- **审计与轨迹**：新增 `GET /api/ai/assistant/runs` 返回本人近期运行与逐步自检结果（不含提示词与模型原文）；计划状态与 SSE 逐步结果复用同一轨迹。
- **轨迹清理**：新增按日定时清理终态运行（默认 90 天、批量 500、每天 03:30，可用 `app.assistant.retention.*` 调整或关闭），步骤随外键级联删除；进行中、排队与草稿不清理。
- **校验**：JDK 8 目标单测 89 项（助手服务 84 + 轨迹清理 5）与计划卡浏览器断言（新增 4 项预检）全绿；接口契约两副本同步，SW 递增至 v312。未提交、未部署。

## 2026-12-01 · AI Agent 二次可靠性与防重修复（前后端，SQL 159 列补充，未部署）

- **执行闭环**：流式请求只在端点不支持时回退，服务端错误、超时与网络异常不再自动重放写请求；单步确认与清空会话增加代次守卫，迟到响应不能覆盖新草稿或恢复已清空的历史。运行中计划立即持久化快照，每一步事件后同步保存。
- **计划并发**：确认参数保存与计划领取合并为同一行锁事务，第二个请求返回 409，不会覆盖或串用前一个请求的跳过与编辑；空间暂停时后台队列保留选择并延后恢复。
- **触发器**：定时领取即推进下次执行时间；编辑、禁用或项目权限变化使旧执行失效，写入前复核配置版本与租约；事件触发器按所有者当前项目可见性过滤，单步 AI 写入同样隔离内部事件，避免自我触发。
- **预算与用量**：原子预留调用数与「估算输入 + 8192 输出余量」token，按实际用量单次结算；失败调用也落用量，跨日调用归属预留日，看板分别展示已完成与在途占用。
- **结构与验证**：`sql/159_ai_agent.sql` 与基线补充在途 token、预留日和触发器配置版本；接口契约两副本同步，SW 递增至 v311。JDK 8 全量 2127 项单测、助手计划卡 136 项浏览器断言及文档 / 资源 / 基线检查通过。真实模型评测、MySQL 事务幂等实测与轨迹自动清理仍未完成。未提交、未部署。

## 2026-12-01 · AI Agent P0/P1/P2：持久计划、治理与后台执行（未提交、未部署）

- **P0**：持久化计划与逐步执行轨迹，业务幂等键避免成功步骤重复写入，记录执行前后事实；失败计划可修订，已成功步骤锁定，只重跑失败及后续步骤。提供 29 例评测集与真实模型回归脚本，真实执行仍受本地数据库凭据限制。
- **P1**：新增只读查询、工作项负责人/优先级/日期更新；支持分级授权、每日调用/token 预算与空间总开关；计划可后台排队，轮询执行并在租约到期后恢复。
- **P2**：支持定时与内部事件触发器、用户显式偏好、SSE 进度与取消；取消在当前步骤完成后生效。
- **SQL 与状态**：`sql/159_ai_agent.sql` 新增六张 `ai_agent_*` 表，基线由 113 增至 119 表，只建表、不回填。本轮代码与文档尚未提交，数据库迁移尚未部署。
- **校验与残留**：JDK 8 全量 2101 项单测与计划卡 50 项浏览器断言通过，文档 / 资源 / 基线检查全绿。真实模型评测与 MySQL 事务幂等实测受本地数据库凭据限制未执行；外部 API 触发器与偏好删除端点本期未做。

## 2026-12-01 · AI 助手执行可靠性修复（前后端，无新增表）

- **更新语义**：未编辑字段保留原值；描述、验收标准与日期等可空字段编辑后留空才清空，负责人、优先级、需求标题与类型留空表示不修改。补英文优先级别名，避免更新草稿误带新建默认值。
- **事务与租约**：单步结果在事务提交后才缓存，回滚后可安全重试；计划租约每 30 秒续期，续期或步骤状态写入失败时停止后续写入，触发器收尾校验租约所有者。
- **状态闭环**：提交结果不确定时先查服务端状态，不盲目重试；SSE 服务端错误不再回退重复确认。未完成计划随会话保存，刷新后恢复轮询，重置与丢弃会先请求取消，执行中禁止切换会话。
- **授权与预算**：设置页补齐五类日常动作授权；每次实际模型调用原子预留调用次数，在途与失败调用也计入每日上限。
- **文档与校验**：接口契约两副本、用户手册三副本同步清空与恢复口径；JDK 8 全量 2118 项单测、计划卡浏览器断言及文档 / 资源 / 基线检查通过，SW 递增至 v310。真实模型评测、MySQL 事务幂等实测与轨迹自动清理仍未完成；未提交、未部署。

## 2026-12-01 · AI 助手日常执行：需求、子任务、依赖、评论与工时（前后端，无 SQL）

- **五类日常动作**：支持更新需求字段、新增子任务、新增工作项依赖、发表评论并 @ 空间成员、补记工时；单步与多步计划共用同一套草稿、确认和执行链路。
- **边界与权限**：需求更新按最新 revision 并发校验并保留未改字段；依赖复用两端权限、自连、重复与环路校验；@ 只匹配当前空间启用成员；工时必须显式填写不晚于今天的日期与 1–1440 分钟。
- **计划组合**：前序新建的需求或工作项可注入后续动作；评论目标来自前序步骤时锁定目标类型，避免残留依赖导致误执行。
- **交互与反馈**：补全五类动作的行内编辑、候选前缀处理、@ 多选与 chips 回显、未来日期禁用提示和动作专属成功提示；接口契约、用户手册与项目介绍同步，SW 递增至 v309。
- **校验**：JDK 8 全量 2116 项单测、助手 76 项单测、计划卡 86 项浏览器断言通过；文档 / 资源 / 基线检查全绿。未提交、未部署。

## 2026-12-01 · AI 助手一句话建任务、移状态与分配负责人（前后端，无 SQL）

- **建任务即可分配**：`create_task` 支持负责人，姓名、用户名或账号 ID 由服务端匹配当前空间启用成员；重名不猜测，改为成员下拉补选，确认时再次校验成员身份。
- **单步改状态与换人**：`move_task` 沿用流转规则且永不强制；`update_task` 支持负责人、优先级、日期与描述，只提交明确修改的字段，保留状态与 `oldUpdatedAt` 并发校验。
- **一句话组合操作**：计划里的移列与字段更新都可依赖前序新建步骤，可执行「建任务 → 移列 → 改负责人」；卡片支持新建与更新的负责人下拉。
- **显式自动执行**：信息完整的单步草稿命中本人、动作与项目的 `auto` 授权后直接执行并返回 `executed`，不再弹确认卡；计划前台执行仍须确认，后台计划逐步要求 `auto`。
- **后台进度**：后台计划在轮询到达终态前持续刷新，切走或 SSE 断连后仍以服务端状态收敛。
- **校验**：JDK 8 全量 2110 项单测、助手 70 项单测、计划卡浏览器断言 57 项通过；接口契约两副本与用户手册三副本已同步，文档 / 资源 / 基线检查全绿，SW 递增至 v308。未提交、未部署。

## 2026-12-01 · 测试模块两处显示修正：左侧栏子项跟随 + 缺陷燃尽图标注避让（前端，无 SQL）

- **左侧栏子项高亮**：测试页首屏进入时模块尚未注册，路由按默认 `cases` 高亮；页内「工作台 / 用例 / 测试计划 / 报告 / 缺陷 / 覆盖矩阵」分段切换此前只同步顶部子导航，左侧栏会一直停在「用例」。现在模式同步（`syncTcSubnav`）一并校正左侧栏 `syncNavState`，首屏进入、分段切换与同模式 no-op 都覆盖。
- **燃尽图标注避让**：缺陷度量右上角「当前未关闭 N · 较 8 周前 ±N」固定在卡片顶部，折线此前按满高绘制，存量最大时贴顶压住文字。折线改为在 34%–96% 的纵向区间绘制，最大值不再进入标注区。
- **校验**：`tools/e2e/testdomain-subnav-fix.mjs` 扩展 6 项（页内分段真实点击 → 左侧栏高亮，覆盖矩阵归入「测试计划」）全过；`tools/e2e/defect-metrics.mjs` 新增 2 项几何断言（折线顶端低于标注底部、标注完整落在卡片内）全过；本地独立探针 17 项全过（截图 `/tmp/hg-fix-burn.png`）。本轮不涉及 SQL / SW 变更。

## 2026-12-01 · 用例评审提速：行内通过 / 驳回 + 批量通过评审（前后端，无 SQL）

- **行内评审按钮**：开启评审的项目里，待评审用例的列表行操作列直接给「通过 / 驳回」（仅评审管理者可见），不再需要打开抽屉翻评审卡；「驳回」复用抽屉同款必填原因弹框，点击行内按钮不会误开用例抽屉。通过 / 驳回后待评审队列即时重取，该行从队列消失并 toast 结果。
- **批量通过评审**：勾选（或按筛选全选）后批量条新增「批量通过评审」，位置在「加入测试计划」之前；确认弹框写明「不在评审中的用例会跳过」，结果 toast 报通过与跳过原因（如「已通过评审 2 条，跳过 1 条（不在评审中 等）」），被通过的用例照常通知创建人。批量按钮只在单项目 + 已开启评审 + 有评审管理权限时出现；驳回因必填原因不做批量。
- **接口**：新增 `POST /api/test-cases/review-approve-batch`，请求体与 `batch-delete` 同构（复用可见性安全的圈选解析，≤200 条）；仅 `pending` 生效，其余逐条跳过并返回 `{approved, skipped:[{id,title,reason}], total}`；权限与审计、通知口径与单条评审一致。
- **文档**：接口契约两副本补 1 个端点；用户手册三副本更新用例评审口径（行内按钮与批量通过）。
- **校验**：JDK 8 下 `CaseReviewServiceTest` 13 项全过（新增批量通过 5 项：仅 pending 生效且跳过报因、无权限跳过、未开启评审跳过、用例不存在跳过、空圈选拒绝）；`tools/e2e/case-review.mjs` 扩展至 41 项断言全绿（新增行内按钮出现 / 驳回弹框 / 不开抽屉 / 通过后离队 / 批量条出现 / 确认框 / 跳过报因 / 行内标签刷新 / 计数收敛 11 项）；`node --check` 通过。原型对照：`docs/preview/case-review-row-batch-prototype-2026-12-01.html`（截图 `docs/audit/prototypes/case-review-row-batch-2026-12-01/prototype-full.png`），实现与原型两帧一致（E2E 截图 `06-row-review-actions.png` / `07-batch-review-bar.png`）。

## 2026-12-01 · 发布记录（`e928509` / `b6dd303`，SW `hourglass-shell-b4bc252a3e2b`，库 107 → 113 表）

- **发布时间与范围**：2026-12-01 03:14 部署到 43.156.155.204（`deploy/deploy.sh --dry-run` 后实跑，NGINX 80 / APP 8080 / 库 hourglass）。范围为 AI 计划卡与文档摘要问答、附件正文搜索、用例增强（类型/阶段/标签、评论 @、缺陷度量、评审、有效性）、文档分享补强、成员部门筛选与术语统一（含 SQL 147–157，另幂等重放 SQL 69）；`deploy.sh` 判定 jar + 前端 + SQL 全发。jar sha256 前 16 位 `f16f01192e4082d5`，前端包 sha256 前 16 位 `456965473336c441`，SW 内容哈希 `hourglass-shell-b4bc252a3e2b`（源文件 `CACHE_NAME = hourglass-shell-v307`）。
- **备份与库表**：执行前整库备份 `hourglass-pre-deploy-20261130T191346-1796066026931332000-28b4579210035aecd53289f2e0539823.sql.gz`（校验表数 107），附件与 env 同批备份；SQL 按 147→148→149→150→151→152→153→154→155→156→157→69 顺序执行，151 `workspace_member.department`、153 三个用例列、157 八个评审列校验均 present，跑完 113 表。
- **回读**：入口 200、`/api/health` db up、线上 `sw.js` 内容哈希 `hourglass-shell-b4bc252a3e2b`、`login.html` 与 `workspace.html` 200、管理员登录正常、登录后 JDBC 实际库与配置均匹配 hourglass、本次启动后 journalctl 0 ERROR；部署脚本退出后（03:20）再由本地独立回读一次，结果一致。
- **发布前校验**：后端全量 2063 项单测（JDK 8）、`smoke.mjs` 与 `ai-plan-card` / `attachment-search` / `case-comment` / `case-review` / `defect-metrics` / `doc-ai-case` / `doc-insight` 七套 E2E、`check-docs` / `check-assets` / `check_baseline_drift` 全绿；`member-labels-api.mjs` 因本地缺演示账号 chenhao / wangfang / zhaolei / lina 未跑通，未覆盖。
- **提交与远端**：`e928509`（功能，200 文件）与 `b6dd303`（文档归档，24 文件）；origin 与 gitee 均推至 `b6dd303`。
- **回退**：`bash deploy/deploy.sh --rollback`。

## 2026-12-01 · 测试模块增强 T4：计划内用例分派 + 我的待执行用例（前后端，SQL 158）

- **按人分派**：测试计划内单条用例可预分配执行人（`test_plan_case.assignee_user_id` / `assignee`，SQL 158，只加列与索引、表数不变），与计划执行人、实际执行记录三者分开；行内「未分配」徽标直接改，勾选多条可「分派选中」，人员浮层支持搜索与「取消分派」。分派需「维护测试计划」能力，执行人须是空间成员且对项目可测试；已完成计划锁定。
- **按人进度**：计划详情在筛选条下新增分派进度，按执行人显示「已执行 / 总数」，未分配排最后；执行前就能看到每人手上多少条。
- **我的待执行**：新增 `GET /api/test-plans/my-cases`（分派给我、计划未完成、项目可见，默认只看未执行）；工作台「待我执行」卡新增「分派给我的用例」分组，点行直达所属计划；分派给他人时发 `test_plan_assigned` 通知（标题带条数）。
- **修复**：工作台「待我执行」的计划列表此前读错字段（接口返回 `items`，前端读 `rows`），指派给我的计划一直显示为空，本次一并修正。
- **文档**：接口契约两副本补 2 个端点、`assigneeStats` / `myCases` 字段与分派口径；用户手册三副本补 9.3 用例分派与工作台待执行口径；sql/README 登记 158；基线同步两列与索引。
- **校验**：JDK 8 下 `TestPlanServiceTest` / `TestBenchServiceTest` 21 项全过（新增分派范围 / 通知 / 取消 / 已完成锁定 / 分页夹取 4 项）；`tools/e2e/test-plan-assign.mjs` 26 项断言全绿（行内分派 → 按人进度 → 批量分派 → 我的待执行 → 工作台卡片与跳转 → 取消分派 → 已完成只读；截图见 `docs/audit/prototypes/test-plan-assign-2026-12-01/`）；`check-docs` / `check-assets` / `check_baseline_drift` / `node --check` 通过。

## 2026-12-01 · AI 助手计划卡目标补选（前后端，无 SQL）

- **计划卡补选目标**：模型没解析出目标的步骤可在线选择，不再只能重新描述。`demand_action` 的目标需求、`move_task` 的目标工作项、`create_task` / `create_demand` 的所属项目各给一个下拉，候选只来自服务端随 `missing.options` 下发的可见 / 可写集合；已选目标显示名称与状态，可点「换一个」回到未选。
- **补选后的动作**：补选需求后按与服务端相同口径预览可执行动作与可排期版本；补选工作项后显示当前列；服务端下发的推荐项目会预选并随确认提交，避免出现「卡片显示已预选、请求里却没有」。
- **确认协议**：`plans/confirm` 的 `steps[]` 新增 `reqId` / `demandId` / `taskId`；确认时按当前可见范围与写权限重新校验，带 `*FromStep` 的步骤忽略同名字段改动（前序结果优先）。
- **文档**：接口契约两副本补确认体字段与「依赖优先」口径。
- **修复**：选定「所属项目」后 `missing` 条目被清、候选随之丢失，下拉会退化成「没有可写的项目，无法新建」；改为在规范化计划时先缓存项目候选，补选后项目行仍可见可改（真实链路走查发现）。
- **真实链路走查**（新 jar + 本地 MySQL + 浏览器 + 真实模型，管理员个人 Key）：
  - 三步「建需求并拆分」：项目卡内补选、取消第 1 步级联禁用、恢复后执行成功；库中需求落在所选项目、两个工作项与需求关联，标题与卡片一致。
  - 真实失败：确认前在别处把目标需求流转为已通过，执行时该步按服务端复核失败（「『已通过』的需求不能通过，请刷新后重试」），后续步骤跳过；改勾后重试只执行未完成步骤并成功。
  - 真实补选：需求 / 工作项下拉来自真实检索；「换一个」清空旧动作；确认请求携带所选 id，执行后库中需求状态与工作项列均变化；同一 `requestId` 再次确认返回缓存结果，不重复写入，只多一条「再次确认」审计。
  - 审计与用量：`ai_assistant_plan_exec` 成功 / 失败均有记录，助手调用计入当日 `ai_usage_daily`。
- **校验**：JDK 8 下 `AiAssistantServiceTest` 58 项全过（新增补选需求 / 工作项 / 项目、依赖优先、不可见目标 5 项）；`tools/e2e/ai-plan-card.mjs` 40 项断言全绿（补选需求、换一个、补选工作项、改选项目后下拉仍在、预选项目随确认提交、依赖行不出现目标下拉）；`node --check` 通过。

## 2026-11-30 · 测试模块增强 T3：缺陷趋势/燃尽 + 用例有效性 + 用例评审（可选启用）（前后端，SQL 157）

- **缺陷趋势 / 燃尽**：「缺陷度量」在 5 项 KPI 与三组分布下新增「缺陷趋势（近 8 周新增 / 关闭）」柱图与「燃尽（未关闭存量）」折线；口径为当前项目范围、排除回收站，不受列表筛选影响。
- **用例有效性**：新增 `GET /api/test-cases/effectiveness?reqId=`，在「最近一轮结果」概览之上补 `caseWithBug`（曾转出缺陷的用例数）、`bugRuns`（缺陷转出次数，按执行流水计数）、`stale`（从未执行或最近执行早于 90 天）；测试报告页新增「用例有效性」卡与导出列，回答「用例是否真的在发现问题」。
- **用例评审（可选）**：`requirement.case_review_enabled` 按项目开关，`test_case` 新增 `review_status/review_note/review_requested_by/review_requested_at/reviewed_by/reviewed_by_user_id/reviewed_at`（SQL 157，只加列、表数不变）。启用后新建 / 编辑过的用例为 `draft`，提交进入 `pending`，项目负责人通过 / 驳回（驳回必填原因）进入 `approved / rejected`；通过的用例被编辑后回到 `draft`。提交沿用用例编辑权限，通过 / 驳回与开关评审限项目负责人（具备「维护项目资料」能力）或空间主 / 管理员。
- **新接口**：`GET/PUT /api/projects/{reqId}/case-review`（状态 / 开关）、`POST /api/test-cases/{id}/review-submit`、`POST /api/test-cases/{id}/review-decision`。
- **前端**：用例列表行与抽屉显示评审状态标签；工具栏「待评审」筛选 + 「启用评审」/「评审设置」入口（只在用例列表的单项目范围显示，计划 / 报告 / 覆盖 / 工作台不出现）；抽屉按状态给出「提交评审 / 通过评审 / 驳回」，驳回弹原因框。通知新增 `case_review` 事件类型（测试分组、站内直达用例抽屉），提交通知项目负责人、判定通知用例创建人。
- **备份还原**：v18 备份带出用例评审状态与项目评审开关；旧备份缺字段时用例按 `none`、项目按关闭恢复；评审人账号不在目标空间时只保留显示名。
- **文档**：接口契约两副本补 5 个端点与评审流转口径；用户手册三副本补 9.1 用例评审、9.2 缺陷趋势 / 燃尽、9.5 用例有效性；测试页问号帮助补「用例评审 / 度量」；sql/README 登记 157。
- **校验**：JDK 8 下 `TestCaseServiceTest` / `CaseReviewServiceTest` / `BackupImportBatchTest` / `TaskWorkflowServiceDefectMetricsTest` 定向 121 项全过（新增评审提交 / 判定 / 开关启用转草稿 / 状态读取 8 项，备份评审字段往返 1 项）；`tools/e2e/case-review.mjs` 31 项断言全绿（开启评审 → 新建草稿 → 列表 / 抽屉标签 → 提交 → 待评审筛选 → 通过 / 驳回（无原因 400）→ 编辑退回草稿 → 报告有效性四卡 → 设置菜单关闭；截图见 `docs/audit/prototypes/case-review-2026-11-30/`）；`tools/e2e/defect-metrics.mjs` 22 项断言全绿（趋势按近 8 周分桶、燃尽折线、重开计数随重开 +1）；`check-docs`、`check-assets`、`check_baseline_drift`、`node --check` 通过。

## 2026-11-30 · 文档摘要 / 引用问答 / 写作动作扩展（前后端，SQL 156）

- **章节索引**：新增 `doc_section`（SQL 156，表数 112 → 113），按章节存标题、层级、序号、稳定 slug、正文与内容哈希，标题与正文建 ngram 全文索引，外键随文档删除级联。文档创建 / 复制 / 保存正文或格式 / 恢复历史时重建；历史文档在首次读取或搜索时按需补建，重建失败不影响正文保存。
- **抽取口径**：HTML 按 h1–h6 切节（首个标题前的前言并入第一节）；Markdown 支持 ATX 与 Setext，跳过围栏里的 `#` 但保留代码正文；在线文档（Univer）按整篇一节、以文档标题命名；表格按工作表分节、单元格按位置排序拼接。
- **AI 生成摘要**：`POST /api/ai/reqdoc/{id}/summary` 按章节顺序每 8000 字一块、最多 3 块逐块调用模型，服务端拼接结果，不再额外发起合并调用，避免长请求拖过反向代理超时；超过上限时返回 `truncated=true`。结果为只读草稿，不写正文。
- **提问文档**：`POST /api/ai/reqdoc/{id}/ask` 只在这篇文档的章节里检索：ngram 全文索引取最多 8 个命中章节并与相邻章节组成上下文，没有命中时退回前若干章节；引用只接受本次检索到的 slug，未知 slug 丢弃，引文最多 200 字、最多 5 条；模型不按 JSON 返回时降级为纯文本回答，正文为空不调用模型。文档可见性在检索与模型调用前校验，不返回无权文档的标题或章节。
- **写作动作**：选区处理新增续写、润色、验收三项；续写与验收默认插到选区之后，其余动作替换选区。扩写 / 续写 / 验收的「待确认假设」与润色的「修改说明」只在建议卡展示，不随替换或插入写回正文；仍由人点「替换 / 插入」后走正常保存，可在历史版本恢复。
- **前端**：阅读页与编辑页 AI 菜单新增「AI 生成摘要」「提问这篇文档」，按能力注册表置灰与额度提示；摘要 / 问答共用右侧结果板，章节与引用可点回原位置；编辑页发起前先保存正文。选区工具条补续写 / 润色 / 验收，建议卡补「插入到下方」。
- **能力注册表**：新增 `reqdoc.summary`（60 秒、有额度）与 `reqdoc.ask`（30 秒、不计额度）两项，登记在 `reqdoc.reader` / `reqdoc.editor` 上下文，摘要与问答都是只读能力。
- **文档**：接口契约两副本补摘要 / 问答端点与返回结构、选区动作扩展与「假设不写回」口径；用户手册三副本补 8.3 与 15.2；README / README.en / sql/README 表数同步 113。
- **校验**：JDK 8 下定向 35 项单测全过（`AiDocInsightServiceTest` 8、`DocSectionServiceTest` 8、`AiSelectionServiceTest` 13、`AiCapabilityRegistryTest` 6）；`tools/e2e/doc-insight.mjs` 24 项断言全绿（摘要 → 章节回跳、提问 → 引用回跳、编辑页入口、续写只在确认后插入并标记未保存）；`node --check` 通过 `views/requirements.js`。
- **已知边界**：问答只限单篇文档，不做跨文档检索或向量库；PDF 附件仍只按文件名搜索；超长文档摘要只覆盖前 24000 字并明确提示。

## 2026-11-30 · 附件搜索：文件名 + 正文命中，跳回所属对象（前后端，SQL 155）

- **索引**：新增 `attachment_text`（SQL 155，表数 111 → 112），按附件存抽取正文（最多 20 万字符）与 `ok` / `empty` / `failed` 状态，正文列建 ngram 全文索引，外键随附件删除级联。上传、覆盖、跨任务复制后在同一业务事务提交成功后再写索引，失败不影响附件本身；历史附件由每日 04:15 的增量任务补建，最多每轮 200 份。
- **可抽取格式**：doc / docx / xls / xlsx / txt / md（POI 解析，单元格按显示值拼接）；PDF 与图片只按文件名命中，不建正文索引。
- **搜索接口**：`GET /api/search?type=attachment` 合并文件名与正文命中，按附件逐条走现有可见性校验（项目可见范围、文档草稿名单、任务回收站），不可见与已回收的一律丢弃；返回 `targetKind` / `targetTitle` / `snippet`，`id` 为所属对象 id，`title` 为文件名。
- **前端**：搜索面板新增「附件」分组与类型筛选，结果标明所属项目与「任务/需求/文档/用例」及对象名，点击按类型跳到工作项抽屉、需求详情、文档阅读或用例；最近访问一并记住跳转目标。
- **文档**：接口契约（docs 与 frontend 两副本）、用户手册三副本补附件搜索口径；README / sql/README 表数同步 112。
- **校验**：JDK 8 下后端 2035 项单测全过（新增 `SearchServiceAttachmentTest` 3 项、`AttachmentIndexServiceTest` 8 项，改造搜索与附件既有测试）；`tools/e2e/attachment-search.mjs` 14 项断言全绿（文件名命中 → 正文摘要 → 面板分组与跳转 → 名单外成员 0 命中）。

## 2026-11-30 · AI 助手多步计划卡：一句话拆成有序写步骤 + 勾选执行 + 失败重试（前后端，无 SQL）

- **计划下发（`intent=plan`）**：一句话含多个写动作时，服务端把它拆成有序步骤下发 `plan:{title,summary,steps:[{index,action,label,draft,missing}]}`，每步草稿字段与单步一致；依赖前序结果的步骤带 `demandIdFromStep` / `taskIdFromStep` / `reqIdFromStep`。计划最多 6 步，超出保留前 6 步并说明；只有一步时退化为普通草稿，不出现空计划卡。
- **确认执行（`POST /api/ai/assistant/plans/confirm`）**：按 `index` 升序执行，每步独立事务；某步失败即停止，已成功步骤不回滚、后续标 `skipped`，返回逐行结果与「成功 X、失败 Y、跳过 Z」汇总。未勾选（`skip`）的步骤不执行，依赖它的后续级联跳过；`*FromStep` 依赖只指向更早的同类型步骤，不合法时整份计划作废转说明。
- **幂等重试**：成功后缓存每步结果，同一 `requestId` 再次确认只重跑未完成步骤、直接复用已成功结果，全部完成后不重复写入；计划缓存 30 分钟，仅创建者与空间可用（他人或过期 404）。审计新增 `ai_assistant_plan_exec`（成功与失败都记）。
- **前端计划卡**：与单步草稿共用 `#aiDraftSlot`。逐行勾选并展示依赖徽标，取消前序步骤时依赖行自动禁用并注明原因；标题 / 严重度 / 需求类型 / 期望日期 / 绑定工作项 / 流转动作与原因 / 目标版本 / 目标列可少量行内修改，确认时只提交改动字段与 `skip`；执行中锁定整卡，完成后逐行显示已完成 / 未完成 / 已跳过与结果链接，失败时出现「重新执行未完成步骤」，过期清空卡片并提示重新描述。
- **文档**：接口契约 31.6 补 `plans/confirm` 端点、`intent=plan` 结构与四条口径（步数上限、依赖规则、失败停止与级联、幂等重试），`docs/` 与 `frontend/` 副本一致。
- **校验**：JDK 8 下 `AiAssistantServiceTest` 53 项全过（新增计划顺序与注入、失败停止、非法依赖、超 6 步截断、单步退化、跳过级联、重试幂等、行内修改、隐藏项目、否定绑定、确认期权限收回 11 项）；`tools/e2e/ai-plan-card.mjs` 28 项断言全绿（渲染与级联、改动字段与 skip、部分失败逐行状态、重试、404 过期）；`node --check` 通过 `core/assistant.js` 与 harness，`check-docs`、`check-assets` 通过。

## 2026-11-30 · 测试模块增强 T2：缺陷专项度量 + 构建/版本关联 + 缺陷重开（前后端，无 SQL）

- **缺陷专项度量**：测试 = 缺陷工具栏新增「缺陷度量」开关，按当前项目范围展开 5 张 KPI（未关闭 / 本月新增 / 平均修复 / 重开次数 / 关闭率）与三组分布（严重度未关闭、状态分布、发现版本未关闭，各取前 6）以及「重开最多」缺陷列表；口径固定为当前范围全部缺陷、不受列表筛选影响，平均修复只取有创建与完成时间的已关闭样本。
- **构建 / 版本关联**：用例执行失败转缺陷弹窗新增「发现版本」下拉，列出该用例所属项目的版本；后端在缺陷字段统一校验版本必须属于任务所属项目，随缺陷落库后进入缺陷行版本列、详情与「发现版本」筛选/分组。空值表示未关联，展示为「未填」。
- **缺陷重开**：已完成缺陷的状态菜单新增一等「重新打开」入口（与「取消完成」同源），按最近一次进入完成列的 `from_column` 回到完成前列；从「已完成」退出默认属于必填原因的流转（未带原因返回 412、强制仅空间主 / 管理员），前端弹出原因框后重试。缺陷重开后回归状态推导为不通过，重新进入验证列前一直计为未关闭。
- **新接口** `GET /api/tasks/defect-reopen-counts?reqIds=...`：按调用者可见项目统计「关闭后回到非完成列」的移动次数，**排除回收站任务**（`task.deleted_at IS NULL`），未重开过的缺陷不返回；前端按项目范围懒加载并在范围切换 / 保存后失效重取。
- **文档**：接口契约两副本补 `6.2.1` 重开次数端点、`reopen` 必填原因与缺陷回归口径、转缺陷 `foundVersionId` 字段；用户手册两副本与测试页内「缺陷」帮助补度量 / 发现版本 / 重开说明。
- **校验**：JDK 8 下 `TestCaseServiceTest` / `TaskWorkflowServiceDefectMetricsTest` / `TaskWorkflowServiceTestFlowTest` 定向 54 项全过（含可见项目过滤与空范围不查库）；`tools/e2e/defect-metrics.mjs` 20 项断言全绿（转缺陷带发现版本 → 缺陷行显示版本 → 度量 5 KPI/三组分布/版本分布 → 关闭 → 重开需原因 → 重开次数较基线 +1 并列出该缺陷），连续多轮稳定；`node --check`、`check-assets`、`check-docs`、`check_baseline_drift` 通过。

## 2026-11-30 · 测试模块增强 T1：类型/阶段/标签 + 查重提示 + 复制 + 需求写用例入口 + 评论/@协作（前后端，SQL 153–154）

- **用例类型 / 适用阶段 / 标签**：`test_case` 新增 `case_type`（功能/接口/性能/安全/兼容/易用）、`stage`（冒烟/回归/验收/系统）、`tags`（最多 8 个）三列，列表与详情可筛选、可编辑；存量用例不回填，空值按「未设置」展示。
- **查重 / 相似提示**：新建或改名时按标题与步骤做规则比对，命中相似用例就在表单内提示并可直接打开对照，只读端点，不进入实时推送。
- **复制用例**：`POST /api/test-cases/{id}/copy` 复制标题、步骤、模块与关联，标题追加「副本」，权限与新建同口径。
- **需求侧「写用例」入口 + 未覆盖清单**：需求行内直接进入该需求的用例集，覆盖矩阵列出未覆盖需求，点行可补用例。
- **用例评论 / @ 协作**：新增 `case_comment` 表与 `GET/POST /api/test-cases/{id}/comments`、`GET .../mention-candidates`、`DELETE /api/case-comments/{id}`。用例抽屉新增「评论」页签（计数、空态、Ctrl/⌘+Enter 发表）；输入 `@` 弹出对该用例所在项目可见的空间成员，发表后通知被提及成员与用例创建人，通知 `refKind=case` 深链先读用例再落到评论页签；只能删除自己的评论，删除与用例删除、需求清空、空间清空级联清理。
- **备份还原**：JSON 备份带出用例类型/阶段/标签与评论，导入按 `caseIdMap` 重挂评论、按 2000 字截断；旧备份缺字段时按空处理。
- **文档**：接口契约补复制 / 评论 / 提及候选 / 删除四处端点与三个字段口径；README、管理员指南、项目介绍、sql/README 与 `frontend/` 副本同步到 111 表（本批口径）。
- **校验**：JDK 8 下评论、用例、备份、级联定向测试 155 项全过（新增 `CaseCommentServiceTest` 5 项）；`tools/e2e/case-comment.mjs` 18 项断言全绿（空态→发表→@候选→删除→深链）；`check-assets`、`check_baseline_drift`、`node --check` 通过，本批口径下 `check-docs` 通过。

## 2026-11-30 · 成员部门维度与展示术语统一：部门筛选进入负载 / 报表 / 投入，主角色改称项目主角色（前后端，SQL 151）

- **部门**：`workspace_member.department`（SQL 151，只加列、表数不变）为空间级自由文本标签，不参与鉴权；成员表可标注与行内修改，非查看者也能改自己的部门，最多 32 字。设置页的职能候选字典新增 `kind=department`，接口契约两副本与三份用户手册同步。
- **筛选**：项目驾驶舱成员负载、管理者工作台负载 / 报表 / 投入结构 / 成员明细统一支持 `department` 参数，响应 `filterOptions` 与 `scope` 带部门候选与当前值，`__unset__` 表示未设部门；筛选与下钻、导出同源。
- **术语统一**：「本项目主角色」统一改称「项目主角色」，「角色」在筛选与表头处明确为项目角色；自定义候选、批量设置、复制角色、兼岗与空态文案同步，`docs/preview/terminology-unification-2026-11-30/` 留原型截图。
- **校验**：JDK 8 下后端全量 2063 项单测通过；`manager-member-labels-unit.cjs` 覆盖继承 / 兼岗 / 批量 / 复制 / 回滚与负载报表筛选；`check-docs`、`check-assets`、`check_baseline_drift`、`node --check` 通过。

## 2026-11-30 · 文档只读分享补强：访问密码、访问次数上限、整页水印与访问明细（前后端，SQL 152）

- **分享设置**：`req_doc_share` 新增 `password_hash`（BCrypt，6–32 位，可空）、`watermark_text`（最多 100 字）、`max_visits`（可空为不限）与 `visit_count`（打开计数，重置链接归零）；新建 `req_doc_share_visit` 记录 view / unlock / unlock_fail 的时间、IP、UA 与来源，口径与交付说明分享（SQL 119）一致。
- **公开页**：设了密码的链接先只回壳，校验通过才返回正文与水印；同一链接 15 分钟内连续 5 次密码错误返回 429 暂时锁定，失败记录先落库再报错；次数用尽、文档收回发布或可见范围收窄后旧链接一律 404，不泄露文档是否存在。公开页不提供原文件下载，「禁止下载」仍由 `allow_copy`（禁复制与打印）承载。
- **前端**：文档分享弹层支持设置密码、水印与次数上限，分享页补密码输入壳与整页平铺水印，水印随正文一并返回。
- **校验**：JDK 8 下后端全量 2063 项单测通过（`RequirementDocPublishShareTest` 含密码通过 / 错误留痕 / 15 分钟锁定、次数用尽先判失效、收回发布后 404）；`check-docs`、`check_baseline_drift` 通过。

## 2026-11-30 · 描述图片拖拽缩放持久化：保存后尺寸不丢 + 重开编辑不重置（前后端，无 SQL）

- **保存后尺寸丢失**：SunEditor 拖拽缩放把尺寸写进 `data-size`，但任务描述清洗白名单没放行该属性、`filterImages` 重建属性时也没有转回 `style`，于是详情读态和重开编辑都回到原始大小。`HtmlSanitizer` 现在放行 `data-size`（与需求文档正文的清洗口径一致），并在重建图片属性时按合法格式转成 `width/height` 行内样式；非法值忽略。
- **重开编辑被重置**：SunEditor 的 `setContents` 恢复已有图片时同样会触发实例上的 `onImageUpload`，`fitInsertedImage` 把用户拖好的尺寸再次收敛成 `100%,auto`，并重复弹「可拖动缩放」提示。现在已有 `style` / `width` / 数字 `data-size` 的图片直接跳过，只有新插入的图片才做初始收敛与提示（任务描述、就地编辑、需求文档正文三处共用该逻辑）。
- **顺带修复未提交批次遗留**：`SimilarItemServiceTest` 补 `TestCaseMapper` 依赖；`AccessPolicyService` 构造器对 `ActivityService` 加 `@Lazy`，打断 `ActivityService → ProjectAccessService → AccessPolicyService` 的构造器循环（否则本地后端起不来）。
- **校验**：`HtmlSanitizerTest` 6 项（`180px,90px` / `100%,auto` / 非法值 / 纯数字宽高 / 属性清洗）、`SimilarItemServiceTest`、`img-fit-unit.cjs` 10 项断言、`task-drawer-lifecycle-unit.cjs` 25 用例通过；浏览器 E2E 走通「粘贴插入 → 拖拽到 220×110 → 保存 → 详情读态 220×110 → 重开编辑读回 `data-size=220px,110px`」；`check-assets`、`gen-modulepreload --check`、`stamp-sw --check` 通过，`sw.js` CACHE_NAME 升到 `hourglass-shell-v307`。

## 2026-11-30 · AI 助手修正：否定绑定不误触发 + 绑定卡可换绑 + 页面目标复核（前后端，无 SQL）

- **否定绑定**：`create_demand` 自动绑定当前工作项前先识别否定说法（不要 / 别 / 无需 / 取消 + 绑定 / 关联 / 挂到等，间隔 4 字内）。说「先不要绑定任何工作项」时不再自动绑定；带具体 `bindTaskId` 的「别绑 A、绑 B」仍按 B 处理。
- **换绑**：草稿卡显示绑定目标时，若有候选就提供「换一个」，清空已选目标与标题回到候选下拉；项目仍随工作项确定，确认时由服务端按最新可见范围复核。
- **页面目标复核**：能力卡下发前除注册表可用性外，再按当前用户校验 `context.docId` / `context.demandId` 仍存在且可见；文档被删、转走或权限收回时返回「找不到当前页目标」的说明，不再下发点开就报错的卡片。确定性路由与模型自报 `capability` 两条路径同口径。
- **文档**：接口契约 31.6 两条口径同步（否定绑定、目标复核），`docs/` 与 `frontend/` 副本一致。
- **校验**：JDK 8 下 `AiAssistantServiceTest` 42 项全过（新增失效文档退化、否定绑定 2 项）；`node --check` 通过 `core/assistant.js`；`check-docs`、`check-assets` 通过。（仓库当时存在并行的未提交备份模块改动导致整仓编译中断，测试在 `/tmp` 隔离副本中完成，未改动他人文件。）

## 2026-11-30 · AI 助手 Agent 化：页面能力执行 + 建需求绑定当前工作项 + 缺字段推荐（前后端，无 SQL）

- **页面能力（`intent=capability`）**：助手从「只问答」扩展为可在当前页发起操作。用户在需求文档页说「生成测试用例」「拆成工作项」「检查完成度」、在需求详情说「拆工作项」时，服务端先做确定性路由（不调模型、不消耗额度），按能力注册表复核模型配置、写权限与当日额度，可用则下发 `uiAction:{capabilityId,label,hint,params:{docId?,demandId?}}`；前端渲染能力动作卡，点击回到该页已有的 AI 链路执行。带「怎么 / 如何 / 哪些 / 能不能」的咨询不路由，避免把提问当成命令；模型自报 `capability` 时也必须命中注册表、当前可用且当前页有目标，否则退化为说明。
- **建需求并绑定工作项**：`create_demand` 草稿新增 `bindTask` / `bindTaskId`。从工作项详情打开助手说「给这个工作项建个需求并绑定」，工作项按 `bindTaskId` 或当前页 `context.taskId` 在可见范围内解析，需求项目强制为工作项所在项目（须可写）、标题缺省取工作项标题；确认时先 `DemandService.create` 再 `TaskCommandService.bindDemand`，同一事务内要么都成功、要么都不写，绑定沿用任务更新的权限、审计与需求完成度刷新，结果带回 `taskId` 与「已绑定」说明。
- **缺字段追问带推荐**：`missing` 候选项新增 `recommended` 与 `hint`。所属项目优先预选当前页项目、其次唯一可写项目；缺陷严重度推荐「一般」；工作项移列推荐当前列下一列（待处理 → 进行中 → 待测试 → 测试中 → 已完成）；无法解析绑定的工作项时追问并说明「从工作项详情打开助手会自动选中当前工作项」。推荐只用于前端预选，确认时服务端照常复核。
- **前端**：助手面板新增能力卡（`.ai-cap-card`）与上下文 `docId` 桥接（编辑态文档不在 hash 里，经 `aiContextDoc()` 取当前文档）；草稿卡按推荐预选项目 / 严重度 / 目标列并展示推荐提示，绑定模式下列出当前工作项卡片或候选下拉、隐藏项目选择，确认后提供「打开工作项」链接；`requirements.js` 导出 `aiContextDoc` / `runDocAiCapability` 供助手复用既有 AI 生成链路。
- **文档**：接口契约 31.6 补 `context.docId` / `versionId`、`capability` intent、`uiAction` 结构、`confirm.bindTaskId` 与三条口径（绑定工作项 / 页面能力 / 推荐），31.9 补「助手路由复用 `contexts` 与 `available`」，`docs/` 与 `frontend/` 副本一致。
- **校验**：JDK 8 下 `AiAssistantServiceTest` 40 项全过（新增能力确定性路由、不可用退化、模型能力跨页丢弃、模型能力命中下发、绑定确认、缺工作项追问 7 项）；`node --check` 通过 `core/assistant.js`、`views/requirements.js`，`check-docs`、`check-assets` 通过。

## 2026-11-30 · AI 能力注册表：页面菜单按能力渲染 + 统一额度校验（前后端，无 SQL）

- **注册表**：新增 `GET /api/ai/capabilities`，把 13 项生成类 AI 能力（拆工作项、检查完成度、生成用例、字段级草稿、周报 / 投入 / 组合摘要、助手等）的适用页面、写权限、项目范围、长请求、结果形态、生成 / 创建端点与用量口径集中下发；不可用项也下发，前端置灰并给出原因。
- **额度**：按「空间 + 当天 + intent」从 `ai_usage_daily` 汇总，`app.ai.capability.daily-limit`（`AI_CAPABILITY_DAILY_LIMIT`，0=不限）超限时能力置为不可用，服务端在调用前返回 429；助手沿用自身 10 分钟限流，不计入能力额度。
- **前端**：新增 `js/core/ai-actions.js`，按上下文渲染菜单、置灰不可用项并拦截点击给原因；静态菜单（编辑页）在注册表到达后同步隐藏越权项 / 置灰超限项。阅读页与编辑页 AI 菜单改由注册表驱动，取不到注册表时回退原有入口。
- **用量口径**：既有 intent 字符串全部保留（看板连续），收口到 `AiIntents`；生成、草稿与发布摘要接口统一走能力 id 校验额度。
- **文档**：接口契约新增「31.9 能力注册表」，`docs/` 与 `frontend/` 副本一致。
- **校验**：JDK 8 下 `AiCapabilityRegistryTest` 6、`AiCapabilityGuardTest` 4、`AiUsageServiceTest` 6、`AiTestCaseServiceTest` 6 全过；`tools/e2e/doc-ai-case.mjs` 46 项断言全绿（真实注册表结构、置灰拦截、阅读页 / 编辑页 / 空间级文档菜单差异）；`check-docs`、`check-assets` 通过。

## 2026-11-30 · 工作项描述 / 附件支持粘贴与拖入截图：新建即上传 + 待传附件（前后端，无 SQL）

- **描述插图**：工作项描述与读态就地编辑支持直接粘贴 / 拖入截图；编辑已有工作项时走 `POST /api/tasks/{id}/description-images` 直接上传。新建时不再提示「请先保存」：图片先按草稿上传（`POST /api/draft-images`，`target_kind=draft`、`target_id=上传者`，仅本人可见），保存时服务端按正文引用的 `/api/attachments/{id}` 认领为任务附件，和主流工具「边填边传」一致。
- **统一组件**：新增 `js/core/desc-image.js`（`createDescImageUploader`），完整编辑与就地编辑共用；含粘贴文件名规整、GIF / 超限校验、只读拦截与草稿直传，未配置草稿路径的调用方仍保留本地占位 + 保存后补传的兜底。
- **草稿清理**：超过 24 小时未认领的草稿每天 03:30 清理，记录与磁盘文件一并删除；认领与清理都带条件（空间 + 上传者 + 仍为 draft），并发保存不会误删已认领图片。
- **待传附件**：新建抽屉可先选择文件，或在复现步骤 / 发现环境 / 备注 / 阻塞原因输入框里粘贴截图；保存成功后串行补传为任务附件，失败只汇总提示，不撤销已创建的工作项。
- **转缺陷**：用例转缺陷弹窗新增「补充截图 / 日志」（支持选择、拖入、粘贴），建单完成后自动上传为缺陷附件；本次执行记录里的失败证据仍按原规则复制给缺陷。
- **资源与文档**：`sw.js` SHELL 补入 `js/core/desc-image.js`、`js/core/ai-actions.js`、`js/core/ai-case.js`，CACHE_NAME 升到 `hourglass-shell-v306`；`desc-image.js` 由 modulepreload 自动生成；接口契约补充两个上传端点与草稿认领 / 清理口径，用户手册 5.8 / 9.1 同步说明。
- **校验**：后端编译通过（JDK 8），`AttachmentServiceTest` 16 项（新增草稿上传、可见性、删除、认领、清理）、`TaskCommand*Test` 106 项通过；`desc-image-unit.cjs`、`task-drawer-lifecycle-unit.cjs` 通过；`gen-modulepreload`、`check-assets`、`check-docs` 通过。

## 2026-11-30 · AI 生成用例：由模型决定条数 + 生成频率限制 + 分类目录收敛（前后端，无 SQL）

- **生成入口**：AI 生成测试用例弹窗去掉「生成条数 5 / 8 / 12」选择，改为固定提示「条数由 AI 按需求覆盖点自行决定」；生成请求不再携带 `maxCases`（请求 DTO 同步删除该字段）。
- **上限对齐**：生成与勾选创建共用 20 条上限（`AiCaseApplyRequest.MAX_CASES`），生成 13–20 条时不再因创建接口原 12 条上限整批失败。
- **提示词**：要求模型按需求覆盖点决定条数，简单需求可少至 1~2 条、复杂需求按验证点展开，最多不超过 20 条，宁少勿滥；服务端 20 条仅作防跑飞兜底，不再强制下限。
- **频率限制**：整篇生成按人限流，同一用户 10 分钟内最多 10 次，超出返回 429「生成太频繁了，请稍后再试」；限流在来源解析与配置校验之后、真正调模型之前才占额度，参数填错不浪费次数。
- **分类目录收敛**：提示词里的分类候选改为「已有目录名 + 老用例在用的分类名」合并去重（最多前 80 个），并要求模型原样复制其中一个；草稿里的分类输入框接上 `datalist`，联想项目已有分类，避免手敲近义词不断新建同名目录。
- **文档**：接口契约与用户手册同步生成条数、限流与分类口径，`docs/` 与 `frontend/` 副本一致，静态预览稿重新生成。
- **校验**：`node --check`（ESM）、`check-assets`、后端编译与 `AiTestCaseServiceTest` 通过（JDK 8）；`check-docs` 无副本不同步，剩余 81 项均为 `docs/poc` 下第三方 `node_modules` 既有链接噪声。

## 2026-11-30 · 组合概览重做：结论条 / 关注清单 / 交付时间线 + AI 分析（前后端，无 SQL）

- **页面结构**：组合概览由「关注卡 + 固定 8 周路线图」改为四区：结论条（一句话判断 + 逾期 / 交付节点过期 / 超载成员 / 阻塞 / 未关闭风险 / 近 7 天完成六个可点指标）、关注清单（按逾期 → 交付 → 负载 → 阻塞 → 风险排序，支持类型筛选）、交付时间线（时间轴 / 周列，8 / 12 周，只看关键节点，历史带最多 4 周）与项目区；项目集与「我负责的」范围对全部区块生效。
- **口径**：「本周」改为滚动近 7 天（含今天），对照前 7 天；项目周完成与工时改用同一窗口，超载成员按人去重；交付节点以版本 / 里程碑目标日为准，版本进度 100% 视为已交付不再提示过期。接口新增 `weekFrom` / `weekTo` / `weekCompletedPrev` / `weekWorkMinutesPrev` / `blockedTasks` / `undoneTasks` 与项目级 `memberLoad`。
- **下钻**：每个指标与关注清单行打开对应明细（工作项表 / 交付节点表 / 超载成员表 / 风险登记 / 近 7 天完成），节点行可直达版本详情或只读里程碑详情，超载抽屉提供「进入成员负载调整」。
- **AI 分析**：新增 `POST /api/ai/portfolio/summary`（body `{weeks}` 4–12，默认 8），服务端汇总组合 / 时间线 / 未关闭风险后由模型只写「## 结论 / ## 主要风险 / ## 建议动作」（≤450 字）；空事实 400、空回复 502；用量记 `feature:portfolio`，前端按范围缓存并可复制 / 重新生成。
- **测试**：`ManagerServiceTest` 新增滚动窗口与前 7 天对照 1 项、`AiPortfolioServiceTest` 5 项；`tools/e2e/portfolio-roadmap-unit.cjs` 重写为 80 项断言（结论 / 关注 / 时间线 / 收窄回算 / 导出 / 下钻）。`node --check`、`check-assets`、`check-docs` 与后端编译通过。
- **文档**：用户手册、常见问题、接口契约（含 36.1 新接口）、项目介绍、README 同步四区结构与「关注清单」命名；`docs/` 副本已同步。

## 2026-11-29 · 发布记录（`c1b1558`，SW `hourglass-shell-2c19c63660e9`，库 106 → 107 表）

- **发布范围**：风险登记 + 组合概览路线图 + 成员负载工作日折算 + 交付报告归组 + 上传口径配置化（含 SQL 146）。`deploy.sh` 判定 jar + 前端 + SQL 146 全发；整库备份 `hourglass-pre-deploy-20261129T130230-*.sql.gz`（1.9 MB）与附件、env 备份同批，执行后库 107 表，`project_risk` 21 列。
- **回读**：入口 200、`/api/health` db up、SW 内容哈希 `hourglass-shell-2c19c63660e9`、`app-limits.js` / `riskregister.js` 均 200、`/api/meta` 与 `/api/project-risks` 未登录 401、服务 21:07:56 重启后 0 ERROR。
- **发布前校验**：后端全量 1918 项（JDK 8）、前端 5 套 unit（风险登记 22 / 转风险 19 / 路线图 49 / 负载容量 26 / 导航）、`check-assets` / `check-docs` / 基线校验全绿。

## 2026-11-29 · 会话有效期、出站超时与分享链接天数可配置（前后端，无 SQL）

- **配置项**：登录会话与 Cookie 有效期（`SESSION_TIMEOUT` / `SESSION_COOKIE_MAX_AGE`，默认均 `30d`）、公开分享链接默认天数（`app.share.default-days` / `SHARE_LINK_DAYS`，默认 30、限 1~365），以及 AI / GitLab / 企微 / 提醒 webhook 四类出站超时（`AI_*` / `GIT_*` / `WECOM_*` / `NOTIFY_*` 的 `CONNECT_TIMEOUT_MS` / `READ_TIMEOUT_MS`，默认值即旧常量），从代码常量改为部署级配置；不配置时与升级前完全一致。新增默认值 `AppLimits.SHARE_DEFAULT_DAYS = 30`。
- **后端**：`GanttService` 固定 30 天改为读取配置；`DeliveryNoteService` / `RequirementDocService` 的 `days` 缺省值改读同一配置并按 1~365 夹取；`OutboundHttpConfig` 四个 `RestTemplate` 超时改注入配置；`AiClient` 的请求总预算（`max(150s, read+60s)`）与重试截止（`max(60s, read×2/3)`）由 AI 读超时推导，超时提示按读超时换算；`AiAssistantController` 的 SSE emitter 超时改为 `app.ai.stream-timeout-ms`。
- **接口与前端**：`GET /api/meta` 新增 `share.defaultDays`（限 1~365）；`js/core/app-limits.js` 增加 `shareDays`、`shareDayOptions()`、`selectShareDays()` 与 `[data-share-days]` 文案刷新，甘特图分享弹窗、文档分享弹窗默认选中与交付报告分享默认天数均跟随配置，选项列表缺该值时自动补项；接口失败回退内置 30。
- **测试**：`MetaControllerTest` 新增分享天数下发与越界夹取 2 项；定向 `MetaControllerTest` 3 / `DeliveryNoteServiceTest` 43 / `DemandServiceGanttTest` 16 / `AiAssistantServiceTest` 32 项通过（JDK 8）。`tools/check-assets.js` 的 `APP_LIMITS` 漂移检查增加 `shareDays` ↔ `AppLimits.SHARE_DEFAULT_DAYS`。
- **文档**：`接口契约` 追加本批附录（`/api/meta` 新字段、配置表、AI 预算推导与 nginx 读超时约束）并更新会话与分享天数口径；`管理员指南`、`deploy/README.md`、`deploy/hourglass.env.example` 补配置说明；`用户使用手册` 分享有效期改为「默认 30 天（以部署配置为准）」；副本已同步。
- **发布**：已于 2026-11-29 21:37 随 `b13aa42` 部署上线（SW 内容哈希 `hourglass-shell-59d623da64cc`，无 SQL、库保持 107 表）；回读入口 200、`/api/health` db up、五个改动前端文件与本地逐文件哈希一致、重启后 0 ERROR。

## 2026-11-29 · 文档口径校正（仅文档）

- **缺口清单**：产品说明与项目介绍把「企业微信免登 / 公开 API Token」从缺口清单移出——企业微信多企业免登（sql/142）与个人访问令牌（sql/141，含 12 个白名单写接口）已实现；保留通用 SSO、删除 / 文档 / 设置等写接口、Git / CI 流水线为缺口。README 中英文同步措辞。
- **发布计划时间窗**：常见问题补「未来 90 天」选项，并把默认从「前后 3 个月」更正为「未来 90 天」，与用户手册和 `release.js` 一致。
- **导航与功能面**：快速上手第 2 步改为「项目默认进入组合概览 → 项目列表 → 新建项目」；README 英文功能清单补组合概览、风险登记与真实工作日容量，与中文对齐。
- **FAQ**：删除重复的「JSON 备份能保留需求排期、恢复发布历史吗？」标题；新增「风险登记和逾期与阻塞有什么区别」一问。
- **设计文档状态**：多产品接入方案、团队共享 AI、文档能力规划与 AI 能力规划的状态行及 `docs/README.md` 索引不再把已实施能力写成「未实施 / 待评审」；同时标注空间级共享 AI、飞书适配与机器人侧车等仍未落地。
- **校验**：`python3 tools/check-docs.py`、`test_check_docs.py` 16 项与 `check-assets.js` 全绿；`docs/` 与 `frontend/` 副本一致。仅文档，无代码、SQL 与 SW 变更。

## 2026-11-29 · 风险 / 问题闭环：风险登记（前后端，含 SQL 146，库 106 → 107 表）

- **数据与接口**：新增 `sql/146_project_risk.sql`（幂等、只建表、不回填）与 `project_risk` 表，记录所属项目、可选关联版本 / 需求 / 工作项、概率与影响、负责人、应对措施、复盘日期、三态状态与关闭说明；新增 `/api/project-risks` 列表（含 KPI 计数）、`/options`、详情、新建、编辑（`revision` 乐观锁，冲突 409）、一键转入 `/from-task/{taskId}?kind=`、删除接口，读写按空间与项目可见范围校验。
- **风险登记页**：洞察 → 风险与负载 → 风险登记（`#/riskregister`，二级导航第三项）。页签分未关闭 / 已关闭 / 全部，四张 KPI 卡（未关闭、高风险、复盘逾期、长期未更新）按全部范围计数、不随页签清零；列表标出高风险、复盘逾期 / 7 天内复盘、14 天未更新与转入来源；新建 / 编辑弹层关联版本与需求下拉随项目切换，关闭时关闭说明必填；支持项目筛选、标题 / 项目 / 负责人搜索与 CSV 导出。
- **一键转风险**：逾期与阻塞每行行尾「转风险」，`overdue` / `blocked` 记为高风险、`stagnant` 记为中等，负责人取工作项负责人；同一工作项已有未关闭风险时提示「已有风险」并复用原记录，不重复建单，也不改变工作项状态。
- **管理者入口**：组合概览「本周关注」新增「未关闭风险」卡（高风险 / 复盘逾期计数，可跳风险登记）；项目驾驶舱新增只读风险摘要（前 6 条、项目范围下钻）。两处下钻都带项目过滤打开风险登记。
- **生命周期清理**：删除项目时风险随项目删除；彻底删除工作项时风险保留、只把 `taskId` 置空；单独删除需求或版本时风险保留、只清空对应关联；空间清空与 JSON 覆盖导入清空风险登记（风险记录不在 JSON 备份格式内，随 MySQL 全库备份恢复）。
- **测试**：全量后端 1918 项通过（JDK 8），覆盖列表计数不受状态页签影响、一键转入去重与未归项目拦截、`TaskCascade` 工作项引用解除与空间清空、JSON 导入清理；前端新增 `tools/e2e/risk-register-unit.cjs` 22 项、`risk-convert-unit.cjs` 19 项，组合概览 fixture 扩至 50 项，`nav-config-unit.cjs`、`node --check`、`tools/check-assets.js`、`tools/check-docs.py` 与基线校验全绿。
- **文档**：接口契约新增第 37 节（接口、字段、校验、一键转入与生命周期清理）并更新导航附录；用户手册新增「12.3 风险登记」与项目删除问答；项目介绍、README、管理员指南补风险登记与 SQL 146 升级说明；副本已同步。
- 已于 2026-11-29 随 `c1b1558` 部署上线（SW `hourglass-shell-2c19c63660e9`，库 107 表）。SW `CACHE_NAME` 待整包统一 bump。

## 2026-11-29 · 附件口径与数据保留期可配置（前后端，无 SQL）

- **配置项**：附件单文件上限、允许扩展名、附件框与工作项评论附件的一次选择数量，以及工作项与需求文档回收站、企微消息日志的保留天数，从代码常量改为部署级配置。新增默认值单点 `AppLimits`：`app.upload.max-bytes`（默认 10MB，同时作为 `spring.servlet.multipart.max-file-size` 默认值）、`app.upload.max-files`（20）、`app.upload.comment-max-files`（5，仅工作项评论；需求池评论沿用 `max-files`）、`app.upload.allowed-ext`（原白名单）、`app.trash.retain-days`（30）、`app.wecom.msg-retain-days`（30），对应环境变量 `UPLOAD_MAX_BYTES` / `UPLOAD_MAX_FILES` / `UPLOAD_COMMENT_MAX_FILES` / `UPLOAD_ALLOWED_EXT` / `TRASH_RETAIN_DAYS` / `WECOM_MSG_RETAIN_DAYS`；不配置时与升级前完全一致。单文件上限调到 12MB 以上时须同步调大 `UPLOAD_MAX_REQUEST_BYTES`。
- **接口**：新增 `GET /api/meta`（登录后可用）下发 `upload`（`maxBytes` / `maxFiles` / `commentMaxFiles` / 归一化后的 `allowedExt`）与 `trash.retainDays`；前端新增 `js/core/app-limits.js`，启动时拉一次并在失败时静默使用内置默认值。上传前校验、`accept` 属性、「≤10MB / 保留 30 天」等文案都跟随配置；任务评论类型校验、测试执行证据的 `accept` 也改为读取同一清单；静态模板通过 `data-file-types` / `data-file-max` / `data-file-max-title` / `data-trash-days` / `data-trash-days-text` / `data-trash-days-title` / `data-attach-accept` 刷新。
- **后端**：`AttachmentService`、`RequirementDocController`（Word 导入）、`TaskTrashService`、`RequirementDocTrashService`、`RequirementDocService` 的删除通知与 `WeComNotifyService.cleanup` 均改读配置；扩展名解析统一小写、去前导点、去重，空配置回退默认清单；上传错误提示按实际上限格式化（如「文件不能超过 12.5MB」）。
- **测试**：`AttachmentServiceTest` 新增配置上限与扩展名 1 项、`TaskPurgeTest` 新增保留期 1 项、新增 `MetaControllerTest` 2 项（字段映射与扩展名归一化 / 空配置回退）；定向 58 项通过（JDK 8）。全量 1917 项中仅 1 项失败：`TaskCascadeTest.everyTaskReferenceMutationInMappersIsRegistered` 报 `project_risk` 未登记，来自工作区另一未提交的「项目风险」批次，与本批无关。
- **文档**：`接口契约` 两份追加本批附录并更新附件与 Word 导入口径；`管理员指南` 两份补配置说明；`用户使用手册` 三份改为「默认 10MB，以页面提示为准」；`deploy/README.md` 与 `deploy/hourglass.env.example` 补新变量。`tools/check-assets.js`、`tools/check-docs.py` 全绿。
- 已于 2026-11-29 随 `c1b1558` 部署上线（SW `hourglass-shell-2c19c63660e9`，库 107 表）。`js/core/app-limits.js` 已加入 SW `SHELL`，`CACHE_NAME` 待整包统一 bump。

## 2026-11-29 · 组合概览：本周关注与未来 8 周路线图（前后端，无 SQL）

- **组合概览**：「项目」入口默认从项目列表改为组合概览（`#/portfolio`），二级导航改为「组合概览 / 项目列表」。原项目集视图升级为管理者组合视图：KPI 下方新增「本周关注」四张卡（逾期工作项、被阻塞工作项、超载成员、7 天内到期的版本 / 里程碑）与「未来 8 周组合路线图」，再往下仍是按项目集归组的健康度卡片 / 列表。
- **范围与角色**：顶部下拉可按项目集收窄，右侧新增「全部可见 / 我负责的」切换（按项目负责人过滤）；空态提示「没有你负责的项目」。逾期与阻塞条目点开单条工作项，超载卡跳到成员负载；数据口径仍只含调用者可见项目。
- **路线图**：新增只读接口 `GET /api/manager/roadmap?weeks=8`（缺省 8 周，夹在 1–26），聚合可见项目的 `planned` / `active` 版本与未取消、未达成里程碑，按目标日排序；版本进度由关联工作项完成数派生。前端按自然周画 8 列，逾期节点并入「本周」列顶部标红；点版本卡片进版本详情，点里程碑卡片打开只读里程碑详情。
- **周报导出**：导出 CSV 追加「本周关注」与「未来 8 周路线图」两段，口径与页面一致。
- **导航与文案**：`VIEWS.portfolio` 标题改为「组合概览」，`NAV_HOME.projects` 指向组合概览，手机端「更多视图」规划组相应改名；面包屑、页头副标题与空态文案同步。
- **测试**：`ManagerServiceTest` 新增路线图合并 / 可见性 / 周数上限 2 项，全量 1907 项后端回归通过（JDK 8）；新增 `tools/e2e/portfolio-roadmap-unit.cjs` 41 项断言（范围过滤、关注计数、8 周分列与逾期并入本周、未加载提示、渲染顺序、CSV、点击下钻、范围切换）通过；`nav-config-unit.cjs`、`node --check`、`tools/check-assets.js`、`tools/check-docs.py` 全绿。
- 已于 2026-11-29 随 `c1b1558` 部署上线（SW `hourglass-shell-2c19c63660e9`，库 107 表）。SW `CACHE_NAME` 待整包统一 bump。

## 2026-11-29 · 成员负载按真实工作日折算与按项目拆分（前后端，无 SQL）

- **容量口径**：新增 `WorkCalendar`，内置 2026 / 2027 年法定节假日与调休上班日（与前端 `core/holidays.js` 同源）；成员负载、项目驾驶舱成员表与风险页超载成员的容量窗口改为真实工作日——周一至周五扣除法定节假日、把调休上班日算回；没有假期数据的年份回退到只扣周末。`WorkTime.isWorkday` 不动，计时有效工时口径不受影响。
- **调整后容量 / 缺口**：成员与项目成员行新增 `baseCapacityMinutes`（只按周一至周五）、`holidayMinutes`、`makeupMinutes`、`capacityGapMinutes`（负数为缺口）与 `capacityAdjustments`（逐条假期 / 调休）；成员卡片、工作台、项目成员表和导出显示「待完成 / 调整后容量」与缺口 / 余量，并列出具体扣减原因。
- **按项目拆分**：成员 `projects[]` 增加 `sharePct`（占其全部待完成）与 `capacityPct`（单独占用其调整后容量的比例，可超过 100%）；成员工作台「参与项目」新增「占其容量」列，不做资源预留。
- **测试**：新增 `WorkCalendarTest` 6 项；`ManagerServiceTest` 补法定节假日容量、扣减原因、项目拆分 2 项；定向 48 项通过（JDK 8），`node --check`、`tools/check-assets.js` 通过。
- 已于 2026-11-29 随 `c1b1558` 部署上线（SW `hourglass-shell-2c19c63660e9`，库 107 表）。SW `CACHE_NAME` 待整包统一 bump。

## 2026-11-29 · 交付报告收进「版本」组（前端）

- **导航**：侧栏一级「交付报告」收进「版本」组二级菜单（版本列表 / 发布计划 / 交付报告），一级内容入口由 10 个降为 9 个；`NAV_OF` 把 `delivery` 归到 `phase`，版本页打开交付报告时版本组自动展开并高亮子项。手机端「更多视图」在「规划」组保留一条扁平入口。路由 `#/delivery?versionId=|planId=`、深链、分享与版本页 / 发布记录 / 计划页内的「交付报告」按钮均未改。
- **测试**：`tools/e2e/nav-config-unit.cjs` 断言改为「交付报告必须在版本组、不得再占一级」，并校验版本组子菜单顺序；`tools/e2e/smoke.mjs` 一级入口清单去掉 delivery（数量由 11 降为 10），补版本组子菜单与「版本组 → 交付报告」落页断言；本机 8081 真实点击验证侧栏展开、点击落页、面包屑「空间 / 版本 / 交付报告」、子项高亮与深链回显，390 宽「更多视图」分组正确。
- **文档**：产品说明 / 项目介绍 / 用户手册（三份副本）改为 9 个内容入口；接口契约追加 2026-11-29 导航变更记录；能力全景图数字改 9，交付报告卡片移入规划组并重出 PNG（frontend 副本 MD5 一致）。
- **预览稿**：`docs/preview/ui-preview.html` 按 `tools/preview/gen-preview.js` 从当前前端重新生成（上一版停留在 11-19）；file:// 打开验证侧栏结构与交付报告落页。
- 已于 2026-11-29 随 `c1b1558` 部署上线（SW `hourglass-shell-2c19c63660e9`，库 107 表）。SW `CACHE_NAME` 升至 v305。

## 2026-11-28 · 对外 API 写接口第一批（前后端，无 SQL）

- **令牌权限**：`scope` 可选 `read` / `write`；`write` 只开放正向白名单 12 个写接口——建工作项（`POST /api/tasks`）、工作项列流转（`POST /api/tasks/{id}/move`）、提需求（`POST /api/demands`）与需求流转（`pass` / `rej` / `plan` / `replan` / `unpass` / `unplan` / `cancel` / `restore` / `reopen`）。删除、清空回收站、分类、自动化、令牌管理仍 403；白名单由 `ApiTokenWritePolicy` 单点维护，鉴权过滤器与 OpenAPI 共用。只读令牌写操作仍返回「只读令牌不能执行写操作」，白名单外返回「令牌无权执行该写操作」。
- **限流**：读写分桶，每令牌读 120 次 / 分钟、写 30 次 / 分钟。
- **受控 OpenAPI**：`paths-to-match` 扩到 `/api/task/*`、`/api/tasks/**`、`/api/demands/**`，customiser 只保留白名单 POST；实测 70 个路径 / 12 个 POST；POST 上的 `@CurrentWorkspace` 不会产生参数，customiser 单独补 `workspace`，外部按文档传参即可指定空间。
- **前端**：个人设置 → 访问令牌新增「权限」选择（只读 / 读写）与列表权限列；提示文案说明读写令牌的开放范围；390 卡片行增加「权限」标签。
- **MCP 侧车**：新增 `create_task`、`move_task`、`create_demand`、`update_demand` 四个写工具，共 18 个；排期类需求动作先读需求取 `revision` 再提交；写工具与后端白名单同源，只读令牌调用仍由后端 403。
- **验证**：令牌相关 41 项单测（新增 6 项）与全量 1894 项后端回归通过（JDK 8）；侧车 18 项单测与 20 项真实链路 E2E 通过（含读写令牌真实建工作项并移列，验收数据删除并清空回收站）；`tools/e2e/token-page.mjs` 10 项断言通过；OpenAPI 实测 70 路径 / 12 POST 且写接口带 `workspace`；`check-docs.py` 与 `check-assets.js` 全绿。
- 已随 `d85c8e2` 提交，origin 与 gitee 的 main 均已包含本批；未部署；`sw.js` 未 bump（部署前需重跑 `tools/stamp-sw.js`）。

## 2026-11-28 · 发布计划向导：发布内容全选 / 下钻与统一输入组件（前端）

- **全选**：发布内容表头新增全选框，支持全选 / 取消全选与半选态（indeterminate）；卡片右上「已选 N 个需求 · M 个项目」随勾选实时更新。
- **下钻**：点击需求行（或聚焦行后按 Enter / 空格）打开需求详情；关闭详情回到向导，已选内容不丢。勾选框仍只切换是否纳入，不触发跳转。
- **输入组件**：计划名称、计划窗口、执行人及目标键 / 备注 / 风险 / 例外说明原先用的是未定义的 `.inp` 类，会退回浏览器原生深色直角边框；现改为全局 `.input` / `.select` / `.textarea`（7px 圆角、32px 高、统一下拉 chevron 与焦点环），版本列表与表格复选框回到全局 16px 自绘样式。
- **标题误触修复**：整块 `.pw-field` 原先包在 `<label>` 里，点「目标环境」标题会切到下一个分段按钮、点「覆盖版本」标题 / 项目分组头 / 汇总条会取消勾选第一个版本（复现：生产 → 测试、勾选 1 → 0）。改为复合控件用 `div` + `span`，只有单个文本控件才用带 `for` 的 `label`，点击标题只聚焦输入框。勾选需求 / 全选后整表重画会让焦点掉到 `BODY`，重画后按 `data-pw-demand` / `data-pw-selectall` 恢复焦点，键盘可连续操作。
- **验证**：新增 `tools/e2e/plan-wizard-select.mjs`，25 项断言全过（全选 / 半选 / 清空、行点击与键盘下钻、关闭详情后状态保留、勾选列空白不误触、标题点击不改环境与版本勾选、重画后焦点保留、输入组件计算样式、无控制台报错）；1440 亮 / 暗与 390 窄屏截图人工核对，无横向溢出。既有 `version-release-b6.mjs` 在指引第 3 步（`#phaseScopeWrap` 高亮）超时，属改动前已存在的版本域指引问题，与本批无关。
- 未提交、未部署；`sw.js` 未 bump（部署前需重跑 `tools/stamp-sw.js`）。

## 2026-11-28 · 对外只读 API 与 Qoder MCP 侧车（前后端，含 SQL 141）

- **个人访问令牌**：`sql/141` 新增 `api_token`（99 → 100 表），只存 SHA-256 哈希与展示前缀，明文只在创建响应出现一次；`scope` 当前只签发 `read`，`epoch` 记录签发时的账号会话代次，改密 / 重置 / 角色变更后旧令牌立即失效。
- **鉴权边界**：`Authorization: Bearer` 通过后以令牌所属账号身份只读访问；纯 Bearer 请求免 CSRF、不创建会话，带 `JSESSIONID` 的请求仍受 CSRF 保护；令牌不能调用 `/api/admin/**`、令牌管理与改密接口，只读令牌的写方法一律 403；每令牌默认 120 次 / 分钟，超限 429。
- **受控 OpenAPI**：`GET /v3/api-docs` 需登录（会话或令牌），只输出白名单只读路径并裁掉非 GET，Swagger UI 关闭；修正 springdoc 把 `@CurrentWorkspace` / `@BoardFilter` 展开成必填 `ctx` / `query` 的问题。
- **MCP 侧车**：`tools/mcp/hourglass-mcp/`（Node ≥20）把同一批只读能力封成 14 个工具，Streamable HTTP，默认 `127.0.0.1:8788/mcp`；未设 `HG_MCP_KEY` 时只接受回环来源，非回环监听且无密钥拒绝启动；nginx `/mcp` 反代与 IP 限流见 `deploy/nginx-hourglass.conf`。
- **验证**：后端新增 35 项单测（含 OpenAPI 定制 3 项），本批提交树全量 1839 项通过（JDK 8）；侧车 15 项单测与 15 项真实链路 E2E 通过（9 个空间、82 个未完成项、191 条需求、文档正文、撤销令牌后 401）。
- **文档**：新增《对外 API 与 MCP P0 实施设计》，接口契约「对外 API」、管理员指南 3.9 / 3.11、常见问题与 README 同步；`check-docs.py` 与基线校验全绿。
- 未部署；飞书 / 企微适配仍属后续批次。

## 2026-11-28 · 个人设置「访问令牌」页（前端，含令牌上下文修复）

- **页面**：个人设置新增「访问令牌」分区：列表给出名称、前缀、状态（有效 / 已过期 / 已撤销）、到期日与最近使用，可撤销；创建需名称、有效期（30 / 90 / 180 / 365 天）与当前密码，空值就地提示，密码错误提示「当前密码不正确」；完整令牌只展示一次并可复制，撤销走二次确认、记录保留。桌面为表格，390 走卡片化（到期 / 最近使用带行内标签），无横向溢出。
- **安全修复**：`ApiTokenAuthFilter` 原先直接改写当前 `SecurityContext`，带 `JSESSIONID` 的同源 Bearer 请求会把会话里存的那份上下文一起换成 `API_TOKEN` 身份，此后令牌管理与管理员接口按令牌身份被拒（实测 403）。改为每个令牌请求新建空 `SecurityContext`，新增回归单测 `tokenRequestDoesNotMutateSessionSecurityContext`（该类 7 项）。
- **验证**：隔离副本构建（JDK 8）+ 8082 后端 / 8083 预览代理上跑 `tools/e2e/token-page.mjs`，9 项断言全过（列表、空值校验、错误密码、创建后明文与列表前缀一致、Bearer 读取 200、重进不展示明文、撤销后 401、390 布局）；令牌相关 4 个测试类 17 项单测通过；原型与实现截图在 `docs/audit/prototypes/token-page-2026-11-28/`，`check-docs.py` 全绿。
- 未提交、未部署；`sw.js` 未 bump（部署前需重跑 `tools/stamp-sw.js`）。

## 2026-11-28 · 版本列表显示「交付说明已确认」（前后端）

- **口径**：`GET /api/versions/cross-project` 的 `CrossProjectVersionRow` 新增 `deliveryConfirmed`——由 `ProjectVersionMapper.xml` 对 `delivery_note.confirmed` 做四个键（`summary` / `change` / `issue` / `acceptance`）的 `JSON_CONTAINS` 派生，与交付页「待确认」同一口径；不新增表、不加埋点，四段没全确认时为 false。
- **列表**：已生产发布的版本如果交付说明四段都确认过，在「生产发布 MM-DD 成功」下方补绿字「交付说明已确认」（沿用 `.vlist-sub.is-ok`，与原型一致）。
- **验证**：本地库 Xkv16（已发布、四段已确认）返回 true，Xkv14（未确认）/ Xkv10（未发布）返回 false；1440 截图确认绿字只出现在已确认行；`version-detail.mjs` 全过、`check-assets.js` 全绿。
- 未提交、未部署；`phase.js` 有改动，部署前需重跑 `tools/stamp-sw.js`（现为 v300）。

## 2026-11-28 · 企业微信群机器人按企业配置（前后端，含 SQL 145）

- **数据模型**：sql/145 新建 `wecom_group_robot`（105 → 106 表），按 `workspace_id + corp_id + name` 唯一；Webhook 只存 AES-GCM 密文，接口只回 `webhookMasked`；已收敛进 `sql/baseline/01_schema_full.sql`，`check_baseline_drift.py` 全绿。
- **安全校验**：Webhook 必须与 `app.wecom.api-base-url` 同协议 / 主机 / 端口，路径固定 `/cgi-bin/webhook/send` 且 key 非空，非官方地址直接 400；企微错误原因落库与展示前截掉 `hint` / 出口 IP / 排查链接，页面再按 100 字截断。
- **路由**：发布准备「企业微信群」渠道按收件人绑定的企业逐个找该企业的启用机器人发送，甲方群不会收到供应商的消息；该企业没有机器人时退回空间级群机器人地址；同一企业多个群全部发送，部分失败提示具体群名。停用空间企业前必须先删除其群机器人（服务层与页面提示双重拦截）。
- **界面**：空间设置 → 通知与集成新增「企业微信群机器人」表（企业 / 群名称 / 掩码 Webhook / 状态 / 最近结果）与新增、编辑、启停、删除、测试；`GET /api/wecom/workspace` 的 `enabledCorps` 补真实 `corpId`，修掉下拉值为空导致新增报 400 的问题；停用被守卫拦截时重新拉取，勾选框回到服务端状态。
- **验证**：`WeComGroupRobotServiceTest` 8 项、`WeComCorpServiceTest` 11 项（含「有群机器人不能删企业 / 不能停用企业」两项守卫）通过，全量 1894 项后端回归通过（JDK 8）；浏览器在真实页面走查新增、改名、启停、删除、失败原因截断与掩码显示、停用企业被拦并回显；验收数据已删除（机器人、测试企业、空间启用与绑定均为 0）。`check-docs.py`、`check-assets.js` 与 `check_baseline_drift.py`（129 个脚本）全绿。
- 未提交、未部署；SW `CACHE_NAME` 升至 v304。

## 2026-11-28 · 企业微信多企业接入与独立通知渠道（前后端，含 SQL 142–143）

- **多企业模型**：一个空间里可能同时有甲方和多家供应商，各方有各自的企业微信企业与自建应用。部署级 `wecom_corp` 登记每家的 CorpID、AgentId、Secret 密文与回调根地址，`wecom_corp_space` 决定本空间启用哪些企业，`wecom_user_bind` 做显式身份绑定，`wecom_oauth_state` 落一次性 state，`wecom_msg_log` 记录消息发送。Secret 只存 AES-GCM 密文，接口只回显 `hasSecret`；不引入 Redis，state 与消息队列都在 MySQL。
- **免登**：公开入口 `GET /wecom/entry` 按企业跳转 `snsapi_base` 授权，回调原子消费 state 后走与密码登录相同的容器会话；未绑定用户回登录页提示先密码登录再绑定，已有绑定时在个人设置发起绑定，也可由平台管理员代绑。
- **推送**：指派、测试指派、发布准备三类事件按接收人绑定的企业分组入队，定时任务用对应企业的 token 发送，失败退避重试、无效成员标为部分失败，可在空间设置按企业重发。
- **独立通知渠道**：sql/143 给 `user_notification_preference` 加可空 `wecom_enabled`，企微不再由「站内或邮件已送达」隐式触发，改为与两者并列的逐人逐事件开关；只覆盖上述三类事件（缺省开，NULL 视为开，升级后行为不变），其余事件设置页该列显示「—」。设置页消息通知改为「事件 / 站内 / 邮件 / 企业微信」四列，桌面 104px×3、手机 56px×3，390 无横向溢出。
- **管理界面**：平台管理员可登记、启停、删除企业（有绑定只允许停用）、重置入口短键、按企业查看 / 添加 / 解绑成员与连通性测试；企业表新增「回调地址」「入口链接」与「成员数」，入口链接可直接复制到企微应用主页或工作台菜单，重置短键后提示旧链接失效；空间主启用企业与重发消息；个人设置展示绑定状态与解绑。
- **投递细节**：无效成员（部分失败）重试到 `WECOM_SEND_MAX_ATTEMPTS` 即停止，不再无限占用队列；`deploy/nginx-hourglass.conf` 新增 `/hourglass/wecom/` 反代与 30r/m 限流，修掉生产只代理 `/hourglass/api/` 时免登入口与回调 404 的缺口。
- **手动推送按人企微**：发布准备「立即推送」在站内 / 邮件 / 企业微信群之外新增「企业微信（按人）」渠道，按收件人绑定企业分别入队，受个人该事件企微开关与空间启用范围约束；只有真的入队才标记已发，推送记录显示「企微入队 N 人」与逐人状态（sql/144 `wecom_at`）。
- **数据库**：sql/142 新建 5 张表（100 → 105 表），sql/143 与 sql/144 只增可空列（表数不变），均已收敛进 `sql/baseline/01_schema_full.sql`；`check_baseline_drift.py` 128 个脚本全绿。
- **验证**：`NotificationEventServiceTest` 14 项、`UserNotificationPreferenceServiceTest` 4 项、`WeComCorpServiceTest` 9 项、`WeComNotifyServiceTest` 4 项（入队 URL、三类事件边界、部分失败重试上限、按企业启用范围计数）全过（JDK 8）；浏览器走查创建/启用/删除企业、按企业查看与添加成员、一次性 state、绑定与 push 入队，并逐页核对偏好保存后 `GET /api/auth/notification-preferences` 回读；`check-docs.py`、`check-assets.js` 全绿（顺带把 `js/lib/wecom.js` 补进 SW SHELL，修掉离线白屏缺口）。
- 未提交、未部署，SW `CACHE_NAME` 升至 v302。

## 2026-11-28 · 测试报告 KPI 卡下钻（纯前端）

- **入口**：报告页四张指标卡变可点（button 语义、键盘 Enter / Space、右上「明细」提示）：通过率看本轮执行明细，失败与阻塞卡直接落到对应清单，覆盖率卡看需求覆盖明细；失败 / 阻塞为 0 时该卡不显示下钻。
- **明细弹层**：通过率弹层按通过 / 失败 / 阻塞 / 跳过切换，chip 计数与卡片一致，副标题给出本轮条数与「跳过不计入分母」口径；单结果按最近执行时间取前 100 条，超出注明总数。覆盖率按未覆盖 / 已覆盖切换，行标记与筛选一致。
- **行内继续下钻**：用例行可开用例详情、执行历史与关联缺陷，需求行可开需求详情，沿用报告列表的行样式与状态徽标。
- **验证**：新增 `tools/e2e/report-kpi-drill.mjs` 26 项断言全过（四卡语义、chip 计数、各结果行数对齐 `/api/test-cases`、失败卡默认落点、覆盖切换、390 无横向溢出、无控制台报错）；`node tools/check-assets.js` 与 `python3 tools/check-docs.py` 全绿。
- 未部署，SW `CACHE_NAME` 保持 v299。

## 2026-11-28 · 全局搜索空态显示最近访问（纯前端）

- **入口**：Cmd / Ctrl+K 打开全局搜索、尚未输入时，结果区先列「最近访问」再列「最近搜索」；点一条直接回到刚才打开的工作项 / 文档，分组右侧「清除」只清本机记录。
- **记录点**：打开工作项抽屉、打开文档阅读页、从搜索结果打开实体时各记一次；同一类型同一 id 只留最新一条，最多 8 条，标题过长截断。
- **存储**：`ds.recentVisits.v1:<用户>:<空间>` 写在 localStorage，按账号与空间隔离，不落库、不上传；换浏览器或清站点数据即清空，隐私模式下写入失败静默忽略。
- **验证**：新增 `tools/e2e/search-recent-visits.mjs` 6 项断言全过（打开工作项写入最近访问、搜索空态出现分组与条目、点按重新打开、清除后分组消失、本机记录清空、无运行时错误）。
- 未部署，SW `CACHE_NAME` 升至 v299（SHELL 补 `js/core/recent-visits.js`）。

## 2026-11-28 · 我的工作：共享空间还没有项目时给出建项目主操作（前后端）

- **口径**：`GET /api/my-work` 的计数新增 `projectCount`——当前空间未归档且按可见范围裁出的项目数；前端只在「共享空间 + 空间主 / 管理员 + 计数为 0」时换空态主操作，成员看到的项目数按可见范围裁剪，0 不代表空间为空，个人空间不套用。
- **空态**：待办 / 我发起的 / 关注三个分区为空时提示「这个空间还没有项目」并说明事项为什么必须挂在项目下；页头结论条同样给出引导；主操作由「新建工作项」换成「新建项目」，点开即新建项目弹窗。有项目后立即回到常规空态与动作。
- **验证**：新增 `tools/e2e/mine-no-project.mjs` 14 项断言全过（临时空间主登录、三处空态、点按钮开新建项目弹窗、建项目后恢复、个人空间不触发、无控制台错误），脚本自建自删临时空间与账号；后端全量 1803 项全绿。
- 未提交、未部署，SW `CACHE_NAME` 保持 v298。

## 2026-11-28 · 版本 → 发布计划 → 发布记录 → 交付报告 全流程原型落地（B1–B6，前后端）

- **版本详情**：概览页新增「下一步」清单（按当前数据排序、处理完即消失）、发布链路条（制作计划 → 执行并记录 → 确认交付）、最近动态与空态引导；「发布」页签拆成左右分区（覆盖本版本的计划 / 实际发布记录），「记录实际发布」改为独立记录页。
- **新建发布计划**：改 4 步向导（基本信息 → 发布内容 → 窗口与通知 → 就绪检查），选版默认隐藏已发布 / 已关闭 / 已取消并按项目分组；「添加」抽屉三选一（工作项 / 需求 / 待评审需求）。
- **计划列表**：时间窗默认「未来 90 天」（已完成、已取消与无日期计划不受限）；状态与环境改为带圆点的 pill；已完成行显示生产成功收口时间——列表接口新增 `ReleasePlanRow.completedAt`，由 `ReleaseMapper.xml` 从 `version_release` 派生（生产成功且非回滚，直接版本或计划版本映射）。页头新增「导出排期」CSV（含编号、版本、项目、环境、窗口、就绪、执行人、状态、收口时间、更新时间）。
- **数据库**：`version_release_plan.name`（sql/138，幂等）作为向导第 1 步的计划名称；存量计划留空，前端与列表回退「版本名 + 环境」。已进基线 `sql/baseline/01_schema_full.sql`。
- **交付说明**：阅读态补齐页头范围切换、生成控制、交付摘要与章节导航；版本 / 计划双维度口径保持不变。
- **新手引导**：首次打开弹欢迎卡（4 步闭环 + 3 条提示，`sl-tour-v1` 只出现一次；`?tour=1` 强制欢迎、`?tour=2` 直接分步）；9 步分步高亮真实元素，支持 ←/→/Esc/跳过，右下「?」重播。换步先收描边并作废旧的重绘定时器，目标晚到时退化为居中卡，不再框住整页容器。
- **390**：计划表卡片化（隐藏表头、两列栅格、字段标签），无横向溢出；页头导出 / 新建保留一行，落在顶栏与 KPI 之间；向导吸底按钮抬到 tabbar 之上并隐藏 AI 悬浮球。
- **验证**：新增 `tools/e2e/version-release-b6.mjs` 69 项断言全过（欢迎卡只出现一次、9 步高亮尺寸与说明卡在视口内、指引焦点进入卡内且 Tab 不逃逸、键盘与 Esc、默认时间窗与 pill、收口时间夹具、CSV 表头与行数、390 卡片化与页头布局、向导吸底与 FAB 隐藏、无控制台异常）；`VersionReleaseServiceTest` 74 项全过（JDK 8）；`release-list-layout.mjs` 与 `plan-layout.mjs` 回归全过；1440 欢迎卡、9 步、计划列表与 390 计划列表 / 向导共 12 张截图逐页对照原型，存 `docs/audit/prototypes/version-release-impl-2026-11-28/`。390 另做全流程复查：版本详情（概览 / 发布）、交付报告、发布工作台、记录发布页均 `scrollWidth - innerWidth = 0`，滚动到底后正文与控件让开底部 tabbar。
- **收口复查（本批内修复）**：真机实测发现指引打开后焦点停在 `body`，首个 Tab 会跳到背景导航——改为进入指引即聚焦「下一步」，Tab 在卡内循环；计划清单搜索补上自定义计划名与计划编号（`rp.name` / `planNo`），避免有名称的计划搜不到；CSV 就绪检查的「通过」与列表「已通过」口径对齐，下载对象回收延时改为 1.5s；手册注明手机端不弹欢迎卡、也不显示「?」。
- **文档**：用户使用手册补「新建计划向导（4 步）」与「记录发布页（三段式）」两条，并把版本页范围口径的默认时间窗从「前后 3 个月」改为「未来 90 天」；快速上手指南同步发布入口与导出排期口径。`docs/接口契约.md` 补 `ReleasePlanRow.name / completedAt`、`Plan.name` 与基线列清单 SQL 138。手册三副本、快速上手两副本一致，`tools/check-docs.py` 全绿。
- **已知残留（登记）**：手机端不自动弹欢迎卡（按原型只做桌面引导）；欢迎卡与计划列表的演示数据为合成数据。此前登记的三套 E2E 漂移已收口：`version-detail.mjs` 改按焦点卡（`.ver-focus` 与菜单「计划与历史」）进入并固定 `E2E_WS=SXk01`；`release-check.mjs` 改为从 `GET /api/release-plans` 自动发现项目 / 版本 / 计划，自建临时用例与非草稿计划形成阻断、结束即删并还原策略；`version-detail-proto.mjs` 改用内联原型样式，不再引用已拆分的 `frontend/css/views.css`。三套现全绿（release-check 33 项、version-detail 全过、proto 83 项）；release-check 另把无头 Chrome 偶发的 PWA 图标抓取中止列入基线过滤，并在 390 断点把三步条触控高度补到 44px。
- 未提交、未部署，SW `CACHE_NAME` 保持 v298；`sw.js` SHELL 补 `css/tour.css`、`js/core/tour.js`、`js/views/record.js`，`tools/check-assets.js` 与 modulepreload 检查全绿。

## 2026-11-28 · 测试域新手友好改版：工作台落地页 + 三步建计划向导 + 示例用例包（前后端，含 SQL 139）

- **导航**：测试二级导航改为「工作台 / 用例 / 测试计划 / 报告 / 缺陷」五入口；覆盖矩阵收进「测试计划」页签，测试报告从计划页签下提升为独立入口。
- **工作台**：新增测试域默认落地页——四步流程条（备好用例 → 圈选计划 → 记录执行 → 导出报告）+ 五条新手清单 + 进行中 / 已完成计划卡 + 我的待办；所有「完成」状态由 `GET /api/test-bench/summary` 按可见且未归档项目口径派生，无引导埋点；欢迎条与三个上手提示可关闭，本机记忆（`ds.tcBenchWelcome` / `ds.tcBenchTips`）。
- **用例**：单项目零用例空态给三个入口（AI 生成 / 导入 Excel / 载入示例用例包）+ 好用例结构教育卡；全部项目空态维持单一主操作。
- **示例用例包**：`POST /api/test-cases/sample-pack` 一键载入 20 条合成用例（标题统一带「（示例）」后缀）+ `pack=1` 团队分组，一项目只允许一个，重复载入 400；用例页常驻黄色横幅标注合成数据，`DELETE /api/case-sets/{id}/with-cases` 整包级联删除（组内用例逐条走单例删除链路），非 pack 分组拒绝。
- **建计划**：新建测试计划改三步向导（名称与范围 → 圈选方式 → 检查并创建）；圈选三种方式：整个项目（创建时自动全量圈选，上限 2000）/ 按条件筛选（创建后跳用例列表，用筛选 + 批量条「加入计划」）/ 手动圈选（详情页「圈选用例」逐条勾）。空名称拦截、可回退、取消不建计划。
- **计划详情与报告**：详情页按状态给「下一步」提示条（圈选 → 开始执行 → 选未执行 → 标记完成）；报告提升为全局子导航入口，项目零执行数据时给「备好用例 → 圈进计划并执行 → 回到这里」三步引导卡。
- **数据库**：`case_set.pack` 列，sql/139（幂等），已进基线 `01_schema_full.sql`。
- **验证**：后端全量 1803 + 新增 8 单测全绿；E2E 三套全绿——主套件 18 断言（工作台 / 横幅本机记忆 / 示例包载入与整包删除 / 空态三入口 / 向导三步 / 报告引导卡）、向导补充路径 8 断言（空名称校验 / pwPrev 回退 / 取消不建计划 / 筛选模式跳转 / 工作台去做 / 清单全完成态）、子导航高亮 6 断言；1440 与 390 截图 7 张已逐页对照原型审计（`docs/audit/prototypes/testdomain-impl-2026-11-28/`）。审计中修复一处真实缺陷：视图内切换模式时全局子导航高亮不跟随（旧 `syncTcSubnav` 把报告硬映射到「测试计划」，为本批提升报告入口前的残留）。
- **有意偏差（登记）**：向导「按条件筛选」复用用例列表筛选 + 批量条「加入计划」链路，不复刻原型内嵌预览列表；新手清单「导出报告」一项按计划「已完成」数近似（导出不落库，无事件可查）；向导为 3 个可见步骤（原型 4 步，确认页独立为第 3 步）。
- **文档**：用户使用手册 / 产品说明 / 项目介绍 / 接口契约共 7 处副本口径同步（五入口 IA、3 个新端点），`tools/check-docs.py` 全绿。
- 未提交、未部署，SW `CACHE_NAME` 已 bump 至 v298。

## 2026-11-28 · 发布计划列表窄屏操作列与需求池编号折行修复（纯前端）

- **问题**：发布计划表所有单元格 `white-space:nowrap`，操作列按钮组却是 `flex-wrap:wrap`：容器一变窄，表格自动布局把末列压到 66–136px，四个按钮竖排，行高从 56px 涨到 81px（1200）/153px（1100）。需求池「编号」列约 47px，`DM-004` 按连字符折成两行。
- **修复**：`.pl-table` 内操作组改 `flex-wrap:nowrap`、按钮 `flex:0 0 auto`，表格按内容撑开；新增 `.pl-table-wrap{overflow-x:auto}`，窄屏改为横向滚动而不是挤压末列，操作列 `position:sticky;right:0` 吸在容器右侧（≥640px 生效，手机档由既有卡片规则接管，不受影响）。需求池编号 span 加 `.dem-no`，`white-space:nowrap` + tabular-nums，列宽随内容撑开。
- **验证**：新增 `tools/e2e/release-list-layout.mjs`（真 Chrome + 本地栈）40 项断言全过——1600–900px 计划行高 56–57px、四个按钮同一行、末列 262–308px，1280px 起无横向滚动，600px 手机卡片内按钮单行且不溢出；1100px 滚到最右操作列仍贴容器右缘（偏差 0px）、行高不变；需求池编号在 1600/1100/600 三档均为单行 15px 且完整落在单元格内。另截图核对 1440/1200/1100/600 计划表与需求池 1600。未提交、未部署，SW `CACHE_NAME` 未 bump。
- **注**：`tools/check-assets.js` 当前失败，缺 `css/tour.css`、`js/core/tour.js`、`js/views/record.js` 三条 SHELL 预缓存，来自并行中的「版本欢迎卡 / 记录页」批次（未跟踪文件 + `index.html` 已引用），不在本批改动范围，未代为修改 `frontend/sw.js`。

## 2026-11-28 · 横向溢出与列宽复查：用例分组 chip / 截止列 / 横向滚动表头（纯前端）

- **复查范围**：修完阶段工时下钻表分类压负责人后，按「同类溢出、遮盖、列宽失衡」再扫全站 31 个路由（1440 / 390、四类抽屉、版本页三页签、设置页签、工时弹层五张表），确认另有三处真实问题；其余为有意截断（`.assoc-link`、`.tc-scope-chip` 自带 `overflow:hidden`）或设计内横滚（需求表 `tbl-wrap`），不改。
- **用例分组 chip**：段头 `.tc-gchip` 是 inline-flex，名称是裸文本节点不能收缩，长分组名会把计数 `<b>` 挤出胶囊右边框。名称包进 `.tc-gchip-n`（`min-width:0` + 省略号截断），计数 `flex:0 0 auto` 固定不缩。
- **截止列**：104px 放不下「MM-DD + 逾期 N 天」徽标，行内直改还带 caret。截止与更新列宽对调为 128 / 144px（总宽不变）；更新列悬停是图标操作，144px 够用。
- **横向滚动表头**：定宽列之和（1440 下约 1336–1358px）大于容器，滚到最右时表头底色与行分隔线在容器宽处提前收口，右半截悬空无底。列表与层级的 `.list-head` / `.list-row` / `.tree-head` 加 `width:fit-content;min-width:100%`，按内容宽铺开且不撑大 1fr 标题列。
- **验证**：真 Chrome 实测列表 `scrollWidth = rowWidth = headWidth = 1344`，最右处表头 / 行 / 容器右边界同为 1419；层级 1358 / 1419；截止单元格 `clientWidth == scrollWidth`（12 行逾期无截断）；注入超长 chip 名称后名称走省略号、计数仍在胶囊内（right 837 ≤ 845）；390 档 chip 无溢出、文档宽 = 视口 390。`tools/e2e/tree-view.mjs` 全过（新增 2d 列宽与右滚断言；原「父级聚合口径」断言随该说明迁到「?」浮层改写），`tools/e2e/case-organize.mjs` 连跑两轮 167 / 0（新增 chip 两条断言）。
- **已知边界**：跨年逾期日期显示 `YYYY-MM-DD` 时，「逾期 N 天」徽标仍会被 128px 截断，与修复前一致；当年内逾期与临期已完整显示。
- 未提交、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 测试计划列表与计划内用例行栅格修复（纯前端）

- **问题**：测试页单项目 / 单用例集视图下，用例行的九列栅格 `.view.tc-single .tc-row:not(.plan-case)` 权重高于计划行自带的四列 `.tc-row.plan-row`，计划行被套上九列模板，标题列压到约 50px 逐字换行、行高撑到 200px 以上，状态计数与操作按钮飘到页中间和右边；计划详情里的用例行有五个格子却沿用九列模板，主体压到 96px，左右大片留白。
- **修复**：`.view.tc-single` 下三处用例行规则（桌面、≤1180px、≤620px）都加 `:not(.plan-row)`，计划行恢复自身栅格；`.tc-row.plan-case` 补专用五列栅格 `18px 50px 64px minmax(0,1fr) 160px`（勾选 / 编号 / 结果 / 主体 / 操作），操作列定宽避免「用例库最近」把列宽逐行撑开；只读计划用占位元素占住勾选列，五格不整体左移；≤620px 计划行收敛为状态 + 主体两列，结果计数让位。
- **验证**：新增 `tools/e2e/plan-layout.mjs`（真 Chrome + 本地栈）8 项断言全过（计划行四列、主体 ≥240px、行高 ≤90px；计划内用例行五列、主体 ≥240px、行高 ≤90px）；另用真实样式表搭 1400px / 600px 静态核对，手机档主体 376px、行高 66px；真机截图核对计划列表、计划详情与手机宽度三档，操作图标对齐。`tools/check-assets.js` 通过。未提交、未部署，SW `CACHE_NAME` 未 bump（发布时由 `tools/stamp-sw.js` 按内容哈希改写）。

## 2026-11-28 · 项目驾驶舱「排期」入口：直接进入本项目的甘特（纯前端）

- **问题**：驾驶舱能看到周期、逾期与工时，但看不到工作项之间的时间先后；要看排期得先跳到「工作项 → 甘特」再手动把项目选进筛选。
- **改动**：驾驶舱右上角新增「排期」按钮，点按先清空工作项域已有的搜索 / 负责人 / 优先级 / 分类 / 标签 / 类型 / 版本 / 完成度 / 日期等筛选，只保留当前项目再进入甘特；单项目筛选时甘特会自动带出该项目里程碑轨道，起止与依赖仍照常可调。左下角出现「返回 项目 …」，点一下回到原驾驶舱并停在同一项目。无接口与 SQL 变更。
- **验证**：新增 `tools/e2e/project-gantt-entry.mjs`（真 Chrome + 本地栈），覆盖入口文案、筛选只剩当前项目、`#/gantt` 路由与 `reqs=` 请求参数、正文渲染、返回胶囊回到原项目、无运行时错误，12 项断言全过；另用有排期任务的项目实测 20 行正常渲染。未提交、未部署，SW `CACHE_NAME` 升到 v297（前端文件有改动）。

## 2026-11-28 · 阶段工时下钻表：长分类名不再压住负责人（纯前端）

- **问题**：900px 下钻抽屉里分类列定宽 86px，单元格没有裁切，分类名较长（如「差错处理 · 后端接口」）时文字直接溢出到「负责人」列，两列文字叠在一起。
- **修复**：类型 / 分类 / 负责人三列改用 `overflow:hidden` + 省略号截断，单元格补 `title`，悬停可看完整文本；列宽、表头与手机端卡片态不变。
- **验证**：`tools/e2e/stage-hours.mjs` 新增三列截断断言，整套 14 项全过；另在真实浏览器给首行注入长分类与长负责人名，实测单元格右边界与下一列左边界无重叠并截图核对。未提交、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 文档编辑页就地改标题（纯前端）

- **编辑页标题框**：头部面包屑拆成「项目名 / 标题输入框」。标题框平时与正文同款排版，悬停或聚焦才露出输入框边框；回车或点到别处提交，Esc 还原为已保存标题；对项目只有查看权限时禁用并提示。
- **保存口径**：标题随「保存」与正文一起提交，仍走原有整篇保存与乐观锁；只改标题不产生历史版本，活动轨迹记录「标题：旧 → 新」，清空后离开会还原原名并提示「文档标题不能为空」。无接口与 SQL 变更。
- **联动**：提交后页头标题与浏览器标签页标题立即跟随；切换文档时标题框重置为该文档标题；本地草稿附带标题，恢复草稿时一并还原。
- **文档**：用户手册 8.2 补「编辑页可直接改标题」，`docs/`、`frontend/` 与帮助中心三份副本一致。
- **验证**：新增 `tools/e2e/doc-title-edit.mjs` 28 条断言全过（回填与可编辑、改名脏标记与保存落库、只改标题不建历史、清空拦截、Esc 还原、Markdown 标题与正文同存、草稿带标题恢复、切文档重置）；回归 `doc-edit-comfort.mjs` 全过（顺手修正其 Markdown 全部替换断言：原脚本未设置「替换为」，显式填入「主题」）。未提交、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 提测时间拆首次与本轮：首次提测不可变（无新增 SQL）

- **首次提测只写一次**：`test_requested_at` 不再随每轮提测刷新，只在第一次进入「待测试」（或跳过待测试直接进入「测试中」）时写入，作为总周期基线；之后每轮只刷新 `test_round_requested_at`（`sql/137` 已加列）。测试中退回队列仍不算重新提测，等待延续本轮。
- **读取口径统一**：看板等待 / 3 天预警、抽屉「已等待」、我的工作「提测时间」列、测试队列排序、团队回顾「提测」窗口与事件，均按 `COALESCE(本轮, 首次)` 读取；存量数据为空时回退首次提测，行为不变。首次提测只作基线展示。
- **详情时间线**：抽屉测试卡「提测」下补一行「本轮 11-28」副行（仅本轮与首次不同时出现），等待说明改为「本轮提测 → 现在」。
- **完成快照与备份**：完成记录快照继续记录最终一轮的提测时间（测试证据口径不变）；备份 JSON 增加 `testRoundRequestedAt`，旧备份缺字段时回退首次提测时间。
- **文档**：接口契约更新流转口径并新增 2026-11-28 附录；用户手册测试流程补首次基线说明，`docs/`、`frontend/` 与帮助中心三份副本一致。
- **验证**：`TaskWorkflowServiceTestFlowTest` 18/18（新增第二轮重新提测不改首次、直接进测试中开新轮）；后端全量 1795 项仅 1 项失败，来自并行未提交的列表偏好改动（新增「编号」列而旧用例仍按 18 列断言），与本批无关；`tools/e2e/test-round-wait.mjs` 18 条断言全过（首次不变、本轮刷新、抽屉副行）；`check_baseline_drift.py` 121 个增量收敛通过，`check-docs.py` 全通过。未提交、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 新建需求 / 缺陷的相似条目提示（规则版，无 SQL）

- **新建时提示**：需求弹窗与工作项抽屉（类型选缺陷）在新建时按标题、描述检查可能已有的条目，最多列 3 条，显示编号、项目、状态、相似度与描述片段；可「打开」核对，缺陷走新标签、需求叠一层详情，正在写的草稿不丢。只做提示，不阻断保存；编辑已有条目时不提示。
- **规则与权限**：后端新端点 `POST /api/similar/check`。标题去标点空格后做字符二元组 Dice，包含关系给下限，描述占 20% 权重，阈值 0.62，扫描最近 1200 条；候选按项目可见权限过滤，请求带项目时再校验一次。只读请求：不写库、不记审计、不进 SSE 广播、不调用模型。
- **前端接入**：`core/similar-hints.js` 运行时注入，不改需求表单与工作项抽屉模板；标题 700ms、描述 1400ms 防抖，后发请求覆盖先发，收起后同条件不再请求，弹窗开合与视图切换自动清理。
- **文档**：接口契约新增 35；用户手册 5.1 / 7.1 同步；`docs/` 与 `frontend/` 两份副本 md5 一致。
- **验证**：`SimilarityTextTest` 7/7、`SimilarItemServiceTest` 12/12（JDK 8，隔离副本），全部 mapper XML 解析 1/1；`similar-hints.js`、`main.js` 通过 ESM 语法检查；浏览器 harness 49/49（短标题跳过、防抖合并、需求 / 缺陷两类渲染与打开、收起、编辑态、换类型、过期响应、失败静默、无关 class 不清结果、视图切换复位、描述参与排序）。真实运行中的后端与演示库未接入，端到端未跑。未提交、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 本轮提测时间独立成列：看板排队与 3 天预警改读本轮（含 SQL 137，表数不变）

- **新增 `task.test_round_requested_at`**：记录「本轮排队起点」，与 `test_requested_at` 同口径写入——进入「待测试」（从「测试中」退回队列除外）或跳过待测试直接进入「测试中」时写入当前分钟；进入「测试中」「退回队列」都不改它。目的是把「首次提测总周期」与「本轮排队起点」拆开，后续首次提测不可变的调整无需再动看板。存量不回填，为空时前端回退读 `test_requested_at`，行为与改动前一致。
- **看板与抽屉**：看板「待测试」卡的「提测 …前 / 已等待」与 3 天预警、详情抽屉测试卡「已等待」统一读本轮起点；抽屉「提测时间」步骤仍展示原提测值。
- **写入保护**：整对象更新用 `COALESCE` 写该列，旧版前端不认识该字段、回传空值时不会把已有本轮起点抹掉。
- **备份兼容**：备份导入的批量插入带上该列，避免导入后看板丢失本轮起点。
- **验证**：`TaskWorkflowServiceTestFlowTest` 17/17（新增重新提测写本轮、进入测试中不改、退回队列不重置等边界，JDK 8 隔离副本）；新增 `tools/e2e/test-round-wait.mjs` 14 条断言全过（自建样本：移入待测试写本轮、测试中与退回不动、存量 4 天命中预警、补 2 小时本轮后预警消失且看板 / 抽屉改读本轮）；`sql/137` 在本地库重复执行两次均通过。未提交、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · AI 三项增强：草稿先改再采用、发布摘要一键生成、助手本机会话（无 SQL）

- **草稿先改再采用**：字段级 AI（需求「验收标准」、工作项「完成标准」）生成后不再是一段只能整体采用的文本，而是逐条可编辑的输入框，可改、可删、可「＋加一条」；采用时读取框里的当前内容，全空时提示先写一条，仍保留 2000 字上限。AI 依旧只出草稿，写进表单后还需人工保存。
- **发布摘要一键生成**：交付说明工具栏新增「AI 摘要」（运行时注入在导出按钮左侧，不改静态模板与导出逻辑）。后端新端点 `POST /api/ai/release-summary` 以 `DeliveryNoteService` 已聚合的事实为依据，按版本或发布计划生成 Markdown 草稿；模型只能引用事实，`missing` 中的内容明确要求不写，计划维度不跨版本相加质量与缺陷数字。草稿放进可编辑文本框，可复制、可重新生成（改过内容时先确认覆盖），不落库、不写快照、不改交付说明。单人 10 分钟最多 10 次，用量按 `feature:release_summary` 记录。
- **助手本机会话留存**：助手会话按「账号 + 空间」保存在本机 localStorage（`hg.ai.sessions.v1`，最近 10 段），关闭标签页不丢失、不上传；标题栏时钟图标可切换或继续上一次的会话，底部可清空本机记录（旧版 sessionStorage 会话只读兼容）。查询类回答仍只用于界面展示，不进入再发给模型的历史。
- **文档**：接口契约新增 31.7（原团队 AI 管理顺延为 31.8）；用户手册 15.2 / 15.3 与 Q8、常见问题「AI 助手的对话存在哪里」同步更新；`docs/` 与 `frontend/` 两份副本 md5 一致。
- **验证**：后端 `AiReleaseSummaryServiceTest` 7/7，AI 相关回归 18 套 131/131（JDK 8，隔离副本）；`release-ai.js`、`assistant.js`、`ai-field.js`、`settings.js`、`main.js` 通过 ESM 语法检查；三套浏览器 harness 共 117 条断言全过（字段草稿编辑/删除/新增/采用 57、助手会话留存与恢复 37、发布摘要面板 23）。真实浏览器端到端未跑：交付说明页需要运行中的后端与演示库，2026-11-24 重灌后旧空间 / 版本 ID 已失效，故 UI 仅以 harness 验证。未提交、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 文档导入导出保真收敛：超限统一拒绝 + 附件 xlsx 统一 ExcelJS（无 SQL）

- **超限统一拒绝**：正文上限（12,000,000 字符，与库列 MEDIUMTEXT 对齐）从「静默截断」改为前后端一致拒绝——HTML 清洗与 Markdown 落库超限抛 400「文档内容超过 12MB 上限，请压缩图片或拆分成多篇后再保存」；前端新建与保存前按同口径预检，避免白传一次请求。富文本 / HTML 截断会毁掉标签与内嵌图片，Markdown 截断会丢内容，因此不再截断。
- **Word 导出可回读**：`HtmlDocxService` 导出补 `sectPr` 与 `tblGrid`，解决自家导出的 .docx 再上传预览 / 导入时因缺结构被 xdocreport 降级成纯文本；`DocPreviewService` 读取外部精简 docx 时同样修补这两处，合并单元格（colspan / rowspan）与表格结构保留。
- **附件 xlsx 统一引擎**：任务附件在线表格的 .xlsx 读取 / 保存从 SheetJS 切到 ExcelJS（与文档内 Excel 导入共用 `xlsx-fidelity`），保留单元格样式、合并、列宽行高、冻结与公式；预览仍按 20000 行 × 200 列截断并提示，ExcelJS 失败自动回退 SheetJS；.xls 保持只读，SheetJS 改为按需懒加载（.xlsx 常规路径不再加载）。`excelToSnapshot` 新增 `truncate / maxRows / maxCols / maxCells`：默认超限抛错，预览传 `truncate` 时截断并返回 `truncated`。
- **文档**：用户手册 5.8（附件表格保真说明）、Q5 与 8.2（正文 12MB 口径）、接口契约（正文超限拒绝、import-word 返回 `warnings`）、项目介绍「边界与取舍」同步更新；`docs/` 与 `frontend/` 两份副本（`user-guide.md`、`用户使用手册.md`）MD5 一致。表数量口径统一为 99 张（131 `doc_favorite`、133 `ai_usage_daily`、134 `delivery_note_plan`、135 `doc_link`、136 `release_plan_share` 新增表；132 `test_case_run.step_results`、134 `delivery_note_snapshot` 范围列、137 `task.test_round_requested_at` 列补进基线），基线头注释更新为 01-137；`tools/check-docs.py` 跳过行内代码 / 代码块里的链接示例与 `hgdoc://` 站内引用，避免把语法示例误报为死链。
- **验证**：`HtmlDocxServiceTest` 9、`WordRoundTripTest` 2、`RequirementDocImportWordTest` 7、`RequirementDocHtmlSanitizeTest` 超限 2，共 20/20（JDK 8，隔离副本；同文件另一条 `hgdoc://` 用例属并行批次，其清洗放行未在本批隔离副本内）；ExcelJS 往返 Node 冒烟覆盖样式 / 合并 / 冻结 / 列宽行高 / 公式 / 日期 / 富文本，以及截断与拒绝两种模式；`sheet-viewer.js`、`xlsx-fidelity.js`、`requirements.js` 通过 ESM 语法检查；`tools/check-docs.py` 全通过，`tools/test_check_docs.py` 16/16，`tools/check_baseline_drift.py` 全通过（121 个增量脚本）。未提交、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 交付报告按版本 / 发布计划双维度生成（含 SQL 134，新增 delivery_note_plan 表）

- **双维度生成**：交付报告不再只按版本。按发布计划生成时，一份计划可跨版本、跨项目，报告按版本分章列出范围、发布记录、质量、缺陷与需求；顶层只合并可安全相加的承诺项数与涉及项目数，质量、缺陷与需求逐版本列出并标注版本，不做跨版本合数。渲染器 `lib/plan-doc.js` 与 `lib/delivery-doc.js` 同契约（不读写 DOM、不发请求、不改入参），`delivery.js` 按 `scopeType` 选渲染器。
- **下钻保留**：章节内版本名可点回版本详情核对原始记录，各章「去发布计划 / 去发布工作台」回该计划的发布工作台；版本维度原有出口不变。修正了版本 chip 误开版本维度报告的死链（改走 `format.js` 的 `assocLinkHTML`，由 `core/task-actions` 捕获阶段委托接现成 open 助手）。
- **计划证据闸门**：只有指向本计划、环境为生产、结果成功且非回滚的发布记录才计为该版本已发布，其余版本标为未发布；计划覆盖的每个版本都有记录时才允许客户版导出与分享，任一版本未完成只能导出管理版或内部版；内部版仍永不提供分享链接。
- **人工层与快照**：交付对象、支持联系方式、验收补充、逐段改写与确认状态按版本或按计划分别记忆（带 revision，冲突提示），全部「对外表述」确认后才可导出；快照新增 `scope_type / scope_id / scope_name`，编号按范围分别取序（`DS-yyyyMMdd-NN`，跨范围重号属预期），分享页按快照维度还原同一份报告。SQL 134 建 `delivery_note_plan` 并放宽 `delivery_note_snapshot.version_id / req_id` 可空。
- **发布计划入口与清单**：侧边栏「版本 → 发布计划」进入全部计划清单，不再默认新建；顶部按就绪待执行、30 天内窗口、草稿待完善与近 30 天已完成汇总，可用范围（全部项目 / 项目集 / 单项目）、状态、环境、窗口与搜索筛选；列覆盖版本（逐版本「项目 · 版本」对齐）、环境、计划窗口、就绪检查（取覆盖版本最差结论）、执行人与状态，行内可直接打开工作台、记录发布、生成交付报告或分享，页头主按钮新建计划进入跨项目选版。版本页「范围」菜单收敛为全部项目 / 发布计划 / 投入总览 + 项目集（与单项目互斥），发布日程旧视图删除，版本页底部「查看全部发布计划」跳到同一列表并预选前后 3 个月；跨项目范围下「新建版本」禁用并写明原因。
- **审计修复（F1–F9）**：计划维度需求与工作项按 ID 去重，同一项被多版本纳入只计一次、分章仍逐版本；已发布版本不能再加入新计划（列表禁用并写明原因，已在计划内的版本可移除但不可移除后再加回）；发布计划列表补真实就绪检查（复用发布检查，最差结论 + 阻断 / 提醒合计，草稿标未检查）；交付报告草稿计划徽标改为中性灰，不再用警告色。
- **选版默认排除已发布**：计划选版列表默认收起已发布版本，可展开后纳入；当前版本与已选版本始终显示。修正了收起按钮只在 change 通道接线、点击无响应的绑定错误。
- **文档**：用户手册 2.1 导航说明、2.2 菜单、11.1 范围菜单、11.4 计划清单与建计划、11.7 按版本 / 按发布计划两种维度重写；常见问题「发布计划列表在哪」与快速上手第 7 步同步为合并入口；接口契约发布计划列表补 `planNo / updatedAt / checkVerdict / checkBlockers / checkReminders` 与逐版本对齐口径；`docs/` 与 `frontend/` 两份副本 md5 一致。
- **验证**：`DeliveryNoteServiceTest` 43/43、`VersionReleaseServiceTest` 74/74、`PlanNoteDedupeTest` 4/4（JDK 8）；全量 1795 条中仅 `ListPreferenceServiceTest.rejectsTooManyColumnsBeforeWriting` 失败，属并行批次给任务列白名单新增 `no` 列后未同步用例，与本批无关。浏览器走查覆盖计划报告 11 段渲染、语气切换、确认闸门、导出弹框与快照落库（DS-20261128-01）、快照列表 / 锁定详情、分享链接与免登分享页、计划选版器与已发布收起（2 → 21 → 2）、计划清单页头 / 4 项 KPI / 8 列 / 就绪检查徽标 / 跨项目 chip 对齐 / 行操作、版本页底链与范围菜单跳列表（`?time=quarter`）、已发布 19 个版本复选禁用、草稿徽标中性灰、版本维度报告回归。`tools/e2e/delivery-note.mjs` 未跑：2026-11-24 演示库重灌后默认空间与版本 ID 已失效。未提交、未部署，SW `CACHE_NAME` 未 bump（发布时须先 bump）。

## 2026-11-28 · 文档编辑页查找替换（纯前端，无 SQL）

- **查找替换**：编辑页 Ctrl / ⌘+F 打开查找条（富文本与 Markdown 支持，表格与 Univer 格式暂不支持，只读文档仅查找）。逐个跳转（Enter 下一处、Shift+Enter 上一处、按钮上 / 下一处），支持替换当前与全部替换；命中用 `mark.req-hit` 高亮，阅读页查找同款样式。编辑器内有选区时预填不超过 60 字。
- **实现要点**：Markdown 走纯文本区间（`{start,end}`），富文本走 TreeWalker 包 mark；替换 / 全部替换后重扫保证位置正确；高亮 mark 是临时 DOM，`currentReqDocContent()` 读取前统一 `reqFindUnwrap()` 收敛所有保存 / 导出 / AI 出口，不落库。Markdown 替换走 `setRangeText` 原生撤销栈，替换后同步脏标记、草稿备份与预览刷新；关闭编辑页 / Esc 自动清理。
- **文档**：用户手册 8.2 补查找替换一条；`docs/` 与 `frontend/` 两份副本 md5 一致。
- **验证**：`tools/e2e/doc-edit-comfort.mjs` 全部通过（38 断言：原 25 项 + 新增 Markdown 路径查 / 替换当前 / 全部替换与计数、富文本路径 ⌘+F 高亮 / 全部替换后 marks 清零、关闭编辑页查找条收敛）；`requirements.js` 通过 ESM 语法检查。未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 文档引用与反链面板（含 SQL 135，新增 doc_link 表）

- **正文引用文档**：编辑页工具栏新增「引用」按钮（运行时注入，不改静态模板），搜索选择当前可见文档后插入站内链接——Markdown 存 `[标题](hgdoc://id)`，富文本存 `data-hg-ref="doc:id"`；正文、预览与阅读态点击这类链接走应用内跳转。表格与 Univer 格式暂不支持插入。前后端清洗白名单同步放行 `hgdoc://` 协议与 `data-hg-ref` 属性（原先服务端入库清洗与前端 DOMPurify 都会把这类链接剥掉），含 `javascript:` 等危险协议仍拦截的回归断言。
- **引用 / 被引用**：保存正文时服务端解析站内协议重建 `doc_link`（sql/135，整删整插、去重、排除自引用、上限 200）；阅读页底部新增「引用 / 被引用」两个列表（Markdown 与 HTML 文档，懒加载同关联区），点击进入目标文档阅读态；文档删除 / 项目级联时清理双向关系。
- **权限占位**：出链 / 反链复用文档列表的 `visibilityWhere` 口径过滤；无权查看或已删除的目标只显示「另有 N 处引用不可见」，不泄露标题。
- **接口**：`GET /api/req-docs/{id}/links`、`GET /api/req-docs/{id}/backlinks` 返回 `{visible, hiddenCount}`；解析器 `DocLinkParser` 独立单测。
- **文档**：用户手册 8.2 补引用与反链一条；`docs/` 与 `frontend/` 两份副本 md5 一致。
- **验证**：`DocLinkParserTest` 5/5、`RequirementDocHtmlSanitizeTest` 6/6（含 hgdoc 放行）；隔离副本全量后端 1752 项 0 错误（唯一失败为并行未提交批次的 `ListPreferenceServiceTest.rejectsTooManyColumnsBeforeWriting`，非本批文件）；`tools/e2e/doc-links.mjs` 14 断言连续两轮 ALL PASS（picker 插入并保存落库、被引用面板点击跳回、正文 hgdoc 点击跳转、viewer 视角权限占位不泄露标题；样例用后即删）。未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 需求验收标准 / 工作项完成标准 AI 生成 + AI 用量覆盖全部 AI 功能（无 SQL）

- **两处字段按钮**：需求表单「验收标准」、工作项详情「描述」标签旁新增「AI 生成」。按当前项目、标题与描述生成 3–6 / 3–5 条可核对的草稿；验收标准可替换或追加（原为空时只显示「采用」），完成标准以圆点插入描述末尾；只写表单、不自动保存。生成中按钮置灰且连点只发一次，失败可重试，未配置时给出去「个人设置 → AI 设置」的入口（新标签打开，避免被仍开着的弹窗挡住）；只读形态下按钮不出现（只读标记在抽屉内部 `.drawer` 上，按它判断）。按钮在运行时注入（`core/ai-field.js`），不改表单模板；弹窗 / 抽屉每次打开、以及不关抽屉直接切换对象时都清掉上次结果。
- **追加不重复**：已有验收标准时把它一并发给模型，提示「只补缺、不重复」；合并后超过 2000 字不再写进表单，先提示精简或改用替换。程序写值不受 `maxlength` 限制，所以这条要在写之前拦。
- **服务端**：新增 `POST /api/ai/drafts/acceptance`、`/api/ai/drafts/task-done`（`AiDraftService`）；只发送表单标题与描述（描述保留分段，最多 2000 字由服务端截断），不读库；写权限按项目校验，校验与配置解析通过后才占限流额度（单人 10 分钟最多 20 次）；模型返回去重、最多 8 条，空结果给 502 文案。结果不落库。
- **用量看板补齐**：拆文档 / 拆需求 / 体检 / 选区改写 / 选区提项 / 生成用例 / 周报 / 投入总结与新增两项草稿都按 intent 记入 `ai_usage_daily`；「AI 用量」卡标题与说明改为覆盖全部 AI 功能，新增 10 个中文类型名。
- **文档**：用户手册 15.1 补用量看板、15.2 补两处字段按钮；接口契约新增 31.5；`docs/` 与 `frontend/` 两份手册副本一致。
- **验证**：`AiDraftServiceTest` 10/10（含 existing 透传、无效请求不占限流额度）；隔离副本全量后端 1736/0/0（163 套）；字段按钮 harness 50 项全过（原有注入 / 请求体 / 替换 / 追加 / 插入 / 失败重试 / 配置恢复 / 连点去重 / 重开清空 / 只读隐藏，新增 existing 携带、设置入口新标签、任务抽屉 `on` 类重开与不关抽屉切换对象都清空、`.drawer.readonly` 隐藏、合并超长拦截）；设置页用量卡 harness 22 项全过。未提交、未推送、未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-27 · 文档编辑体验：粘贴纯文本开关、打印版式（纯前端，无 SQL）

- **粘贴纯文本**：编辑页工具栏新增「粘贴纯文本」开关（本机记忆），开启后从网页 / 微信等粘贴只保留文字——换行转成换行、样式与标签剥掉、内容里的 HTML 字面量按文本转义；剪贴板带截图文件时不拦截，仍走原图片上传。SunEditor `onPaste` 返回字符串即替换粘贴内容，不改默认富文本路径。
- **打印版式**：「打印 / 导出 PDF」生成的打印件不再带划线评论的黄色高亮（`mark.rrd-hl` 在打印克隆里还原成纯文字）；新增标题避孤儿（`break-after:avoid`）、代码块 / 引用块 / 表格行不跨页截断（`break-inside:avoid`）、正文外链在文字后补完整网址。
- **文档**：用户使用手册 8.2 补「粘贴纯文本」一条，8.1 补打印剥离高亮与版式保护；`docs/` 与 `frontend/` 两份副本 md5 一致。
- **验证**：`tools/e2e/doc-edit-comfort.mjs` 全部通过（开关切换与持久化、开 / 关两态粘贴行为、打印 HTML 剥离高亮与版式样式断言、计数回基线）；`requirements.js` 通过 ESM 语法检查。未部署，SW `CACHE_NAME` 未 bump。
- **说明**：同轮评审建议的「草稿本机备份」「Cmd/Ctrl+S」「正文缩放」「阅读位置记忆」经核对均已有实现（`scheduleDraftSave` / `checkDraftRecovery`、首版快捷键、`docZoomPref` 缩放 + 滚轮、`rrdPos` 位置记忆），本批不再重复实施。

## 2026-11-28 · 文档小体验续：标签页标题跟随文档、Markdown 加粗斜体快捷键（纯前端，无 SQL）

- **标签页标题跟随文档**：阅读或编辑文档时浏览器标签页标题显示「文档名 · 沙漏」，关闭文档或切回目录后还原视图标题，多标签页工作可区分；未读通知角标前缀保持原有口径（`syncDocTitle` 统一维护）。
- **Markdown 快捷键**：Markdown 格式编辑页 Ctrl / ⌘+B 选中文字包 `**` 加粗、Ctrl / ⌘+I 包 `*` 斜体；无选区时插入一对记号并把光标留在中间；走原生撤销栈，与脏标记、草稿备份、预览刷新同链路。
- **阅读图片懒加载**：补 E2E 断言固化既有行为——阅读正文渲染统一给图片设 `loading="lazy"` + `decoding="async"`（`reqDocReaderFill`），长文多图不拖首屏。
- **文档**：用户使用手册 8.2 补 Markdown 快捷键一条；`docs/` 与 `frontend/` 两份副本 md5 一致。
- **验证**：`tools/e2e/doc-edit-comfort.mjs` 全部通过（25 断言：原粘贴 / 打印用例 + 新增标题三态跟随、懒加载计数、Ctrl+B / ⌘+I 包裹与选区落点、计数回基线）；`requirements.js` 通过 ESM 语法检查。未部署，SW `CACHE_NAME` 未 bump。

## 2026-11-28 · 抽屉放大全屏（纯前端，无 SQL）

- **放大全屏**：任务详情、用例详情、分支、周回顾明细四类抽屉头部统一新增「放大为全屏」按钮（关闭 × 左侧，icon-btn 同款），点击抽屉撑满视口宽（100vw，任务抽屉原 1080px 固定宽被覆盖），再点还原；宽度过渡沿用现有缓动，底部状态栏、脏状态边框、Esc/遮罩关闭逻辑不变。
- **本机记忆**：每类抽屉一个偏好键（`hg.drawerFull.v1.task / case / branch / rv`），打开时按偏好还原，同类抽屉的多个头部按钮（用例阅读态/编辑态）状态联动；移动端抽屉已全宽，按钮隐藏。
- **实现**：`ui.js` 统一接线（`[data-drawer-full]` 委托点击 + `UI.syncDrawerFull` 还原，`openModal` 自动同步）；模板按钮用 `aria-pressed` 切换 expand/contract 图标，CSS 在 components.css（`.drawer.on-full`），移动端隐藏规则在 mobile.css。
- **验证**：`tools/e2e/drawer-fullscreen.mjs` 新增全绿（21 断言：任务抽屉切换/记忆/还原/图标与 aria、用例抽屉阅读态放大 + 页签重渲染后状态保持、分支与周回顾隐藏层接线、移动端隐藏、零运行时错误）；本机偏好键用后清理。SW `CACHE_NAME` bump v295 → v296（未部署）。

## 2026-11-28 · 执行历史步骤对比 + 执行弹框草稿保护（纯前端，无 SQL）

- **步骤对比**：执行历史弹框顶部新增「步骤对比」区块（仅当 ≥2 轮执行有逐步结果时出现）。两个下拉默认选最近两轮、可换任意轮次对（本轮已选轮次不出现在对比轮下拉里，无逐步结果的轮次不进下拉）；步骤表格两列对照（本轮 / 对比轮），变化行高亮：退步红条、好转绿条，不变行无底色；头部三枚计数 chip：退步 N / 好转 N / 一致 N。纯只读，无写操作，下方历史行保持现状不动。
- **草稿保护**：执行弹框（上批已有实现）本批补 E2E 验证——改动结果 / 备注 / 步骤标记 / 证据后点 X 弹「放弃本次执行记录？」确认，取消保留已填内容，放弃后关闭；无改动直接关闭；提交保存后基线复位、再打开不弹确认。
- **验证**：`tools/e2e/case-run-compare.mjs` 新增全绿（22 断言：默认最近两轮、chip 计数、退步 / 好转高亮方向、切换轮次重算、无逐步结果轮次不进下拉；脏关闭确认 / 取消保留 / 放弃关闭 / 干净关闭 / 保存后不弹）；种子用例与 4 轮执行用后即删。SW `CACHE_NAME` bump v294 → v295（未部署）。

## 2026-11-28 · 用例执行步骤勾选 + 列表键盘导航（含 SQL 132，库 95 → 96 表）

- **执行弹框步骤勾选**：执行用例的弹框左侧列出全部执行步骤，每步默认通过（零点击快乐路径），逐步点 ✓ / ✗ / ⊘ 标记；任一 ✗ 自动推导总结果为失败、无 ✗ 但有 ⊘ 为阻塞、全部 ✓ 为通过，提交按钮文案与状态跟随推导。✗ 的步骤就地展开备注输入，留空提交时自动按「第 N 步：…」汇总；步骤结果结构化存 `test_case_run.step_results`（SQL 132），执行历史可见，✗ 步骤自动带入转缺陷描述；测试计划批量记录口径不受影响。
- **用例列表键盘导航**：↑↓ 在用例行上移动高亮（左侧蓝条 + 浅蓝底，与勾选态 `is-selected` 是两套视觉），Enter 打开高亮行详情抽屉；行内控件（勾选框、按钮、输入框）上的按键不拦截；点击行后焦点自动回列表容器，重渲染后高亮随 `is-kb` 恢复。
- **修复**：执行历史渲染引用越界变量抛 ReferenceError 导致历史区块空白（本批新代码引入，回归自测抓到）。
- **验证**：`tools/e2e/case-run.mjs`、`case-steps.mjs`、`case-detail-drawer.mjs`、`case-kb-nav.mjs`（新增）、`case-query-api.mjs`（492 断言）、`case-batch3/4/5.mjs`、`case-organize.mjs`（165 断言）、`case-directory.mjs`（59 项）全绿。已知非本批问题如实登记：`case-all-projects.mjs` 为 Windows 环境专用（mock 数据、硬编码 C: 路径），本机不可跑未纳入；八处旧断言按已批准的 P2-13 / v4 IA 改版更新（规则文案收进分组计数 popover、报告头 `rep-head`→`rep-banner`、报告模式子导航高亮落在「测试计划」）。SW `CACHE_NAME` bump v293 → v294（未部署）。

## 2026-11-27 · 文档收藏 / 我的 / 复制文档 / 章节搜索直达（含 SQL 131，库 94 → 95 表）

- **收藏**：阅读页头工具条的星标可收藏 / 取消当前文档，按人幂等、跨设备同步；收藏可见口径与文档列表一致，文档被收回或收窄后不在名单里的成员立即从收藏列表消失，直链也 404；彻底删除（回收站 purge）级联清收藏，单删入回收站不影响。
- **我的视图**：文档树二级导航新增「我的」：「最近访问」记录本机最近打开的文档（最多 20 篇，只存当前浏览器），「我的收藏」来自服务端；点任一行直接进阅读模式，收藏行内 × 就地取消。
- **复制文档**：阅读模式「更多」菜单、编辑页按钮与文档树右键三处可发起。副本以草稿建在原文档同一归属下，负责人为操作者、标题自动加「 副本」后缀（已带后缀不叠加）、指定成员档一并复制名单、不复制收藏；活动记录记「复制文档「X」创建了「Y」」。
- **章节搜索直达**：全局搜索（Cmd/Ctrl+K）命中文档正文标题时按章节展示，章节名做主标题、文档名并入副信息，点击直达阅读模式对应小节并滚动高亮；head 序号与阅读大纲同口径。
- **修复**：favorites 列表因 `listWhere` 片段引用未声明参数抛 BindingException 导致 500（mock 单测未覆盖、E2E 抓到），mapper 接口 / service 调用 / 单测同步补齐参数。
- **文档**：用户使用手册新增 8.5（收藏、我的、复制、章节搜索），`docs/` 与 `frontend/` 两份副本 md5 一致；`sql/README.md` 表数 94 → 95 并登记 `131_doc_favorite.sql`。
- **验证**：`tools/e2e/doc-favorite-dup-section.mjs` 全绿（专用空间 E2Ews01 + 三账号，零红 toast / 零控制台错误 / 删除后计数回基线）；`RequirementDocFavoriteDuplicateTest` 12/12。已知非本批问题如实登记：`ListPreferenceServiceTest.rejectsTooManyColumnsBeforeWriting` 失败系并发会话给列偏好加了 "no" 列（18 → 19），`check_baseline_drift.py` 残留 125 `sheet_content`（早前批次漏同步基线）与 132 `step_results`（并发会话 WIP）两处漂移，均未触碰。SW `CACHE_NAME` 未 bump（未部署）。

## 2026-11-27 · 文档阅读模式文末关联区（纯前端，无 SQL）

- **读文档不用切编辑**：阅读模式正文之后（排在「上一篇 / 下一篇」下方）新增只读关联区，依次列出「关联需求 / 关联工作项 / 附件」。点需求或工作项直接打开详情抽屉，附件可在线预览或下载；标题下的「2/5 工作项」变成可点入口，滚到对应清单并闪一下定位。
- **只读边界**：关联的新建与改关联、附件上传与删除仍只在编辑页；阅读态不出现上传按钮，附件条目不带删除入口，权限口径与后端一致（三个清单接口都只要求文档可见）。
- **取数时机**：关联区在长文末尾，改为滚到附近才请求（IntersectionObserver，预留 160px），在左侧文档树里连着翻文档不会每次点选都刷三个分页请求；从页头计数跳转或点打印时会立即补取。失败只在对应小节给一行说明 + 重试，不弹层不打扰阅读。换文档时旧观察器迟到的回调按「当前打开的文档」直接丢弃，不会把上一篇的清单写进这一篇，也不会掐掉新文档的懒加载。
- **就地刷新**：阅读页「评论转工作项」与 AI 拆任务建完后，补刷文末工作项清单、页头「N/M 工作项」计数与左侧文档树角标，正文不重渲染、阅读位置保持（此前这两处只弹提示，计数停在旧值）。
- **共用渲染**：编辑页与阅读页的关联清单改用同一套行渲染与同一批加载函数，容器与空态由调用方传入；过期响应改按容器上记录的 `docId` 判定，两个视图各自刷新不再互相覆盖。
- **打印 / 导出 PDF 带上关联清单**：工具栏「打印 / 导出 PDF」在正文之后追加三段纯文本清单（需求、工作项含状态与负责人，附件只列文件名），未加载时先补取再开窗；此前只出正文，交付给外部后看不到这篇文档管着哪些事项。
- **文档**：用户使用手册 8.1 新增第 9 条说明文末关联区与打印附带清单，8.2 补一句「关联动作在编辑页、阅读态只读查看」；`docs/` 与 `frontend/` 两份副本同处同步。
- **验证**：`requirements.js` 通过 ESM 语法检查（`.tmp-*.mjs` 副本 `node --check`），`node tools/check-assets.js` 通过（SHELL 141 项，本轮未新增文件，SW 换版仍由发布脚本改写），懒加载与换文档判定用桩脚本复现（切文档后旧回调不再取数）。未起后端、未在浏览器真实点击，懒加载触发时机、打印新窗口排版、表格类文档与窄屏排版未实测。

## 2026-11-27 · 文档阅读模式直接 AI 拆任务 / 检查完成度（纯前端，无 SQL）

- **阅读模式不用再进编辑页**：标题右侧工具条新增 AI 图标，点开即「拆成工作项」「检查完成度」，与编辑页共用同一个草稿确认弹窗（勾选、改标题与优先级、确认后才创建）。
- **按能力放开权限**：检查完成度只出报告不落库，能看到这篇文档的人都能用；拆成工作项会创建内容，仍只对项目可写者显示。阅读模式读到的就是已保存正文，不再触发一次保存。
- **建完不跳读**：确认创建后标题下的「N/M 工作项」计数与左侧文档树就地刷新，正文不重渲染，阅读位置保持。
- **文档**：用户使用手册 8.3 改为按「阅读模式 / 编辑页」说明三项 AI 能力各自的入口与权限，三份副本 md5 一致。
- **验证**：`requirements.js` 通过 ESM 语法检查（`node --check` 副本）。未起后端，未在浏览器实际点击，选区 AI 与分享链接的可见性未复测。

## 2026-11-27 · 发布工作台：计划绑定版本可见、拦截原因可见（纯前端，无 SQL）

- **计划带入列出绑定版本**：实际发布页「计划带入」不再只写「包含 N 个版本」，逐行列出所选计划绑定的每个版本（项目 · 版本名、版本状态、是否已发布、是否为本次登记版本），超过 6 个折叠为一行说明；标题行补计划状态，并新增「查看 / 调整计划」直接回到第 1 步。
- **就绪条件卡说清为什么不能记录**：卡内新增「暂不能记录」区，直接展示与提交按钮同源的拦截原因（未预览 / 预览未通过 / 缺原因 / 计划未保存 / 待确认请求 / 权限），并按原因给出「预览本次范围 / 填写原因 / 去看计划」入口；脚注不再在预览未通过时仍写「可提交」，改为「待预览 / 预览通过 / 预览未通过」。
- **未按计划发布的原因常显**：该输入框从「高级与异常字段」折叠区移到预览按钮上方常显；发布检查面板不再重复放同名输入，改为「去填写原因」定位入口；预览被拦时滚动聚焦并短暂高亮，不再出现「提示要在高级里填、却找不到折叠区」的情况。
- **只读原因分开**：版本已关闭 / 已取消时，顶部提示与计划区说明直接归因于版本状态，不再套用「没有发布权限」；第 2 步元信息改为「当前不可操作」，无权限时给出「设置 → 工作流 → 发布权限」入口。
- **计划保存失败定位字段**：计划保存被校验拦下时（版本不可管理 / 缺理由 / 缺目标键 / 就绪缺项），除底部错误文案外，自动滚动并聚焦对应字段；修改已就绪计划时顶部保存按钮补 title 说明理由在页面底部。
- **验证**：`node --input-type=module --check` 通过（`phase.js`）；三份用户手册副本（`docs/` 与 `frontend/` 两份）md5 一致。未连接真实后端，未在浏览器逐项点击，未验证移动端与真实权限组合。

## 2026-11-27 · 工作项列表「发布态」列与人工标记发布权限配置（含 SQL 129–130，库保持 94 表）

- **列表发布态列**：工作项列表新增「发布态」列，逐行显示「已发布 / 已发布（人工）/ 未发布」，默认显示、可在「显示字段」关闭；排序与 CSV 导出同步支持。看板与卡片仍用标题徽标，列表标题旁不再重复；「已发布（人工）」悬停注明不代表当前生产生效，也不参与需求交付统计。
- **独立权限开关**：「设置 → 工作流 → 发布权限」新增「人工标记工作项发布」一组，默认「空间主、管理员、项目负责人」，可加选「项目可写成员」；至少保留一项，查看者始终无权。它与上方「发布维护权限」互相独立，只决定谁能补录历史发布事实。
- **入口统一**：列表批量条、工作项抽屉的人工标记与撤销入口改为按后端下发的 `canJudgePublication` 判定，不再由前端复算管理者身份；空间配置或项目写权限变化后重新进入即生效。
- **语义边界**：人工标记仍只影响徽标、「发布态」列与筛选，不写入 `version_release` / `version_release_item`、不改 `publicationState`，也不参与需求交付阶段派生、交付报告与版本统计。
- **SQL**：`sql/129_workspace_publication_access_scope.sql` 为 `workspace` 增 `publication_access_scope varchar(80) not null default 'owner,admin,project_owner'`；`sql/130_backfill_publication_list_column.sql` 给已有 `task-list` 列偏好补入 `publication`（已含则跳过，可重复执行）。两者均不回填业务数据，表数量不变（94 张）。
- **文档**：管理员指南、用户使用手册、常见问题、项目介绍、快速上手指南、接口契约及 `frontend/` 同名副本同步新列、配置入口与生效边界。
- **验证**：后端全量单测 1695 项通过（含新增 `ReleasePermissionServiceTest` 的发布 / 标记双开关隔离、按项目缓存判定用例，`ReleaseAccessScopeServiceTest` 的标记权限保存与文案用例，`ListPreferenceServiceTest` 的 `publication` 列白名单用例）；`list.js` / `settings.js` / `task-drawer.js` / `list-preferences.js` 通过 ESM 语法检查；`check-assets` 通过（SHELL 141 项）；`check-docs` 仅剩 `docs/poc/univer/spike/node_modules` 噪声；`check_baseline_drift` 仍报告 125 的 `sheet_content` 缺失（改动前已存在，本轮未触碰）。前端未在真实浏览器逐项点击。

## 2026-11-27 · 我的工作：分区内分组与默认按最近更新排序（纯前端，无 SQL）

- **默认排序**：三个页签统一改为「最近更新」倒序（待我处理原默认按截止时间）；「显示」菜单保留可选排序——待我处理：最近更新 / 截止时间 / 优先级，我发起的：最近更新 / 优先级 / 「期望 / 截止」，我关注的：最近更新 / 优先级。
- **分组**：新增「显示 → 分组」，可按项目 / 类型 / 状态 / 优先级。待我处理保留四个分区，分组在每个分区内部生效，且不提供按类型（分区已按类型拆分）；我发起的与我关注的整表分组。分组头显示组名与条数、可点击折叠；组顺序为优先级 P0→P3、状态按流转顺序、其余按组内最新更新，组内行沿用当前排序。分组开启时分区直接列出已载入的全部行，不再先截 4 行，「查看全部」只在未分组时出现。
- **记忆**：分组选择按页签存在本机，折叠状态按「分区 + 维度 + 组」一并记住；排序只存本次会话。分组与筛选只作用于已载入行，页签计数仍取服务端；分区标题追加「· N 组」。
- **文档**：用户使用手册三份副本同步新的默认排序、分组入口与记忆口径；我的工作设计说明补 13.5 增补，取代原「P1 移除分组」的口径。
- **验证**：`mine.js` 通过 ESM 语法检查；离线预览稿实测显示菜单分组四项（待我处理无「按类型」）、分组头渲染与折叠、分区计数带「· N 组」、控制台无错误；未接真实后端逐项点击，我发起的 / 我关注的分组未用真实数据验证，移动端 390 未复测。

## 2026-11-27 · 文档回收站、分享复制开关与通知成员（含 SQL 128，库保持 94 表）

- **文档回收站**：删除文档不再物理删除，改为移入回收站保留 30 天；子文档提升到被删文档的父级，旧分享链接立即吊销。回收站可查看、恢复或彻底删除；彻底删除才清理评论、历史、分享、可见成员名单、附件与工作项关联，并留独立墓碑。每天 04:45 自动清理过期文档（与任务回收站错开 15 分钟），批量独立事务，单批失败不影响其它批。`requirement_doc` 增 `deleted_at` / `deleted_by` 与 `idx_ws_deleted`，列表、搜索、需求绑定与统计只查未删除文档。
- **文档权限拆分**：正文、标题、状态与历史恢复改为「项目 / 空间可写即可」；删除、可见范围、负责人 / 项目迁移与发布撤回仍要求文档负责人或空间管理员，避免他人改结构。版本详情等只读身份同步禁用编辑入口。
- **分享链接选项**：生成链接可选 7 / 30 / 90 天有效期与「允许复制与打印」；关闭后接收人页拦截复制、剪切、右键、打印与选区复制，并隐藏代码复制按钮。`req_doc_share` 增 `allow_copy`（默认 1，存量链接行为不变）。
- **通知成员**：文档可通知「本项目成员 / 全空间成员 / 指定成员 / 指定的账号」，单次最多 50 人，按文档可见范围取交集并跳过自己；同一接收人 30 分钟内只收一次该文档通知，站内消息为主，对方开启邮件才发邮件；只发通知不改正文。
- **HTML 附件**：允许上传 `.html/.htm`；预览在 `sandbox="allow-scripts"`（不透明源）中运行，可跑原型脚本但读不到登录态；下载改为 attachment + nosniff + CSP sandbox。HTML 文档导入按计算样式内联常用排版（样式白名单与服务端一致，禁止 `url(`、`expression`、`javascript:` 等），保留表格、列表与代码块。
- **导出与阅读**：HTML → DOCX 导出补 Heading1–6 大纲级别；阅读页长表格横向滚动、代码块复制按钮按复制权限开关。
- **SQL**：`sql/128_doc_edit_trash_share.sql`（`information_schema` 守卫、可重复执行、不回填），基线同步；表数量不变（94 张）。
- **验证**：`check-assets` 通过（SHELL 141 项，含 `html-import.js`）；`WorkActivityRecordingTest` 的删除用例已改为断言软删除；前端改动文件全部通过 ESM 语法检查，未在真实浏览器逐项点击。

## 2026-11-27 · 版本 / 发布 / 交付四条流程交互修复（无 SQL）

- **发布计划校验**：理由只在「修改已就绪计划」或「改为取消」时必填，与后端校验和接口契约一致；就绪条件仍要求计划时间、负责人与至少 1 个工作项，目标键改为与后端 `dimensions()` 同口径——覆盖为全量 / 部分时必填，覆盖未知可留空，不再当成「就绪」专属前置。就绪勾选清单会按需列出目标键与理由缺口，不再出现清单显示「已满足」、点保存却报错的矛盾；`docs/接口契约.md` 的 Plan 字段与 ActualContext 表同步补记该约束。
- **发布计划入口**：区块标题行常驻当前状态与保存入口，长表单不必滚到最底部才找得到保存；理由字段改为选填说明，失去焦点时也只在确实需要理由时才提示。
- **制定版本**：新建成功后提示条直接提供「去制定发布计划」，进入该版本的发布计划工作台；在跨项目视图点全局「新建 → 版本」时，若存在上次进入的项目，先切回该项目再打开新建弹窗，并说明切换去向，不再只弹一句「请先切换到具体项目」。新建后先刷新版本列表再给下一步：确认有发布计划维护权限才出「去制定发布计划」，只有项目写权限时改为提示权限缺口（管理员可在「设置 → 工作流 → 发布权限」放开），不再把人送进只能看的计划页；刷新失败拿不到权限标记时退回「打开发布计划」入口。
- **只读计划说明**：发布计划只读时不再只写一句「此计划只读」，按实际原因分别说明——当前身份不能维护计划 / 记录发布（并给出配置入口）、计划已完成、本机有待确认的发布请求、本机草稿读取异常；版本详情页「发布计划」面板同样常驻「打开发布工作区」，无维护权限时在按钮下补一句权限说明，不再只剩一个缺失的「记录实际发布」。
- **记录发布**：窄屏（≤1099px）右栏会堆到表单下方，预览通过后自动把「就绪条件」滚入视野。
- **交付报告**：右栏底部去掉与页头重复的「保存草稿 / 导出报告」，控制区只保留「重置默认 / 压到一页」；只读权限下「保存草稿 / 导出报告 / 分享链接」直接禁用并用 title 写明原因，顶部横幅同步改为只读说明，不再靠点击后 toast；纸面正文的「编辑文字」、正文改写与「全部确认」也按 `canEdit` 关闭，只保留「只读 · 无改写权限」提示，避免能输入却存不上。
- **验证**：`phase.js` / `version.js` / `delivery.js` / `lib/delivery-doc.js` / `core/app.js` 按 ESM 语法检查通过（收尾复检 `phase.js` / `version.js` 仍通过）；`check-docs` 仅剩 `docs/poc/univer/spike/node_modules` 噪声；前端未在真实浏览器点击。`docs/preview/ui-preview.html` 为上一批生成的静态预览包，未随本次源码重生成。

## 2026-11-26 · 发布计划与发布记录权限改为空间可配置（含 SQL 127，库保持 94 表）

- **权限模型**：维护发布计划、预览与确认发布事实改为空间级配置，默认「空间主、管理员、项目负责人（且对该项目可写）」；空间主 / 管理员可在「设置 → 工作流 → 发布权限」勾选「项目可写成员」，放开给所有对该项目可写的成员。至少保留一项；查看者与项目只读、仅测试成员始终无权。任务负责人身份与计划负责人字段不赋权，发布人固定为当前登录者。
- **生效边界**：配置只影响发布计划、预览与记录实际发布（含重部署 / 回滚）；新建 / 编辑版本、调整版本内容仍按项目写权限。需求排期 / 调期、模块维护、人工交付判定、人工补录「已发布」、发布准备提醒推送仍按项目级管理权限（空间主、管理员或项目负责人）。
- **锁后复核**：发布写入在锁定成员与项目范围后，重新读取空间配置与最新成员行，避免锁前通过、锁后被撤权；配置变更只影响之后的发布操作。
- **接口**：新增 `GET /api/workspaces/{id}/release-access`（任意成员可读，用于解释「为什么我不能改计划」，返回身份选项与当前勾选）与 `PUT` 同路径（仅空间主 / 管理员；未知身份、空选择返回 400；至少保留一项，未变化不写库也不留痕，变更写空间审计）。
- **跨项目计划预检**：计划里属于其他项目、当前账号没有写权限的版本不再凭空消失——仍列出但置灰并标注「需该项目写权限」，保存前直接点名是哪些版本与项目，不必等到提交才收到 403。计划里已关闭 / 已取消的版本单独列出并标黄，取消勾选即可移出，不再出现「勾着却存不进去」的死角；勾选与搜索重绘都以当前选择集为准，不会把未渲染或置灰的已选版本静默丢掉。
- **接口与提示**：版本统计同步返回 `canPublish` / `canManageReleasePlan`；有写权限但不在配置范围时提示去「设置 → 工作流 → 发布权限」勾选身份，查看者提示只读，不再落到笼统的写权限说明；角色说明补发布权限配置入口。
- **清理**：发布判定不再逐项目重复回查成员行；版本列表一次读取配置后复用，避免逐行查询。
- **SQL**：`sql/127_workspace_release_access_scope.sql` 为 `workspace` 增 `release_access_scope varchar(80) not null default 'owner,admin,project_owner'`（`information_schema` 守卫、可重复执行、不回填），基线同步；表数量不变（94 张）。
- **文档**：管理员指南、用户使用手册、常见问题、产品说明、接口契约及 `frontend/` 同名副本同步新的默认口径、可配置入口与生效边界。
- **验证**：后端针对性单测 230 项通过（`ReleasePermissionServiceTest`、`ReleaseAccessScopeServiceTest`、`VersionPhaseServiceTest`、`VersionReleaseServiceTest`、`PermissionRulesTest`、`TaskQueryServiceReleasePermissionTest`、`WorkspaceControllerProjectAccessTest`、`ProjectVersionServiceTest`）；`settings.js` / `phase.js` / `version.js` 按 ESM 语法检查通过；`check-docs` 仅剩 `docs/poc/univer/spike/node_modules` 噪声。全量套件与此前并行的文档回收站改动合并后全绿：`WorkActivityRecordingTest` 的删除用例已改为断言软删除，`check-assets` 已重生成 modulepreload（含 `html-import.js`）后通过。前端未在真实浏览器点击。

## 2026-11-26 · 发布记录制品 SHA256 改为选填（含 SQL 126，库保持 94 表）

- **变更**：实际发布登记里的 `SHA256` 由必填改为选填。填了仍必须是完整 64 位十六进制制品哈希；留空表示「未记录校验值」，不再挡住登记。`制品标识` 仍必填，示例改为 `jar名#提交号`；commit id 只有 40 位，不能再冒充制品哈希。
- **校验**：`artifactDigest` 不再在 DTO 绑定层强制，服务层统一判断——空值放行，非空必须 `[a-fA-F0-9]{64}` 并转小写。回滚 / 重部署仍要求与被引用事件填相同的制品标识与 SHA256（空对空也算相同），比较改为 null 安全，不再有 NPE 风险。
- **展示**：版本页就绪条件由 6 项减为 5 项；发布记录详情、CSV 导出与交付说明在未填时显示「未记录」，不伪造哈希。
- **SQL**：`sql/126_release_artifact_digest_optional.sql` 把 `version_release.artifact_digest` 放宽为可空（`information_schema` 守卫、可重复执行、不回填），基线同步；表数量不变。
- **文档**：接口契约、快速上手指南、管理员指南、产品说明、常见问题及 `frontend/` 同名副本统一为「制品标识必填 + SHA256 选填」。
- **验证**：`backend` 单测 `ReleaseRequestValidationTest`、`VersionReleaseServiceTest`、`DeliveryNoteServiceTest` 与本轮新增的「空摘要可登记、40 位摘要仍拒绝」用例通过；`node --check` 通过（`phase.js`、`delivery-doc.js`）。

## 2026-11-25 · 发布工作台无参页：最近未完成计划改为整行可进（纯前端，无 SQL）

- **列表改版**：`#/release` 无参数进入时的「最近未完成的发布计划」从按钮行改为表头 + 行分隔线，项目 / 版本按标签展示（最多两枚，其余收进 `+N`，完整列表进 `title`），行尾常驻「进入 ›」。可进入的行改为 `<a href="#/release?id=…&reqId=…&plan=…">`，右键 / 中键 / `Ctrl(Cmd)+左键` 可新标签页打开，普通左键与键盘 Enter 仍是站内切换。
- **定位到计划**：点行时把该行的计划 `id` 一并带进 URL（`plan=`），打开后计划页签选中的就是这一行的计划；多版本计划的 `title` 说明「含 N 个版本，从主版本进入」。
- **计数口径**：列表最多列 8 条，超过时表头写「共 N 份未完成 · 列出最近 8 份」，不再用总数冒充可见条数。
- **沙漏说联动**：摆件关闭时选「只在悬停」在本机没有任何落点，外观设置里就地给出提示（`#meSsOrnNote`，随摆件开关与沙漏说开关联动）；手册三份副本同步这句口径。
- **预览稿**：补 `/api/release-plan-tasks` 演示数据（数组端点缺省会抛 `source.forEach`）；`core/side-ornament.js` 加入 `gen-preview` 的包裹名单（平铺后顶层 `defs` 被 `lib/caliber-help.js` 同名函数覆盖，外观 7 个形态渲染为空）；mock 里的计划 / 发布编号改为整数，`PL-015` / `REL-011` 才会按真实格式化显示。
- **验证**：`node tools/check-assets.js` 通过（顺带把新模块 `js/core/xlsx-fidelity.js` 补进 `sw.js` SHELL）；`tools/e2e/sand-say-unit.mjs` 89 项通过（补 `side-ornament` 桩）；预览稿 CDP 断言 13 项通过（含修饰键、计划定位、提示联动）。`check-docs` 仅剩 `docs/poc/univer/spike/node_modules` 噪声。无 SQL。

## 2026-11-25 · 侧栏摆件改为默认关闭（纯前端，无 SQL）

- **变更**：「个人设置 → 外观 → 显示侧栏摆件」默认值由开启改为关闭。新设备、以及从未手动打开过的浏览器进入应用时不再显示摆件；「恢复默认」同样回到「关闭 + 经典流淌」。
- **保留**：此前手动打开过的浏览器维持原选择，偏好仍只存本机 `ds.ornament.v1`，不写空间配置、不走接口。
- **边界**：只关摆件本身。「沙漏说」默认仍开启，「我的工作」页头问候照常；摆件关闭时它的悬停气泡没有落点，「只在悬停」在这种组合下等同不显示。
- **无 SQL**：摆件开关是浏览器 `localStorage` 偏好，数据库没有对应表或字段，SQL 无法对全部终端统一下发。若要求连已手动打开过的用户也一并关闭，需要把共享键升级为 `ds.ornament.v2`（旧键作废），属前端改动。
- **验证**：`node --check` 通过；`tools/e2e/side-ornament.mjs` 断言改为「默认关闭 → 打开 → 切形态 → 关闭 → 刷新保持 → 恢复默认回到关闭」，`tools/e2e/sand-say.mjs` 在 harness 里显式打开摆件；两份 E2E 本轮未在真实浏览器重跑。
- **交付**：前端已重打到 `hourglass/front`（2026-11-25 15:05），SW 变为 `hourglass-shell-cfc84b64f631`（139 个 SHELL 文件哈希）；jar 与 SQL 未变。15:00 交付包内的摆件仍为默认开启，重新发布前端后生效。

## 2026-11-24 · 发布记录：SW `hourglass-shell-1abb31ec88a1`（`ac4fa90`），无 SQL

- **代码**：`ac4fa90`（指派 / 转派邮件只保留状态，去掉类型与优先级），连同此前已推送未部署的 `c2077e8`（段间空行、去编号与截止）与 `fbf164d`（界面一览、截图与模板口径）一起发布。`deploy.sh` 判定 jar 重建、前端全量发布、数据库跳过；jar sha256 前 16 位 `4cfdd5b4ef1297d6`，SW 内容哈希保持 `hourglass-shell-1abb31ec88a1`（`sw.js` 未变）。
- **数据库**：无 SQL 变更，库保持 94 表；部署前 checkpoint `checkpoint-20261124T105113-1795517473202337000-0e00b85c79fea9ec41db595e1e468fc8`。
- **验证**：健康 `db=up`、线上 jar 与本地一致、管理员登录正常、本次启动后日志 0 ERROR、JDBC 实际库为 `hourglass`、AI_CRYPTO_KEY 已配置；前端逐文件哈希校验通过；应用内存 294 MB。
- **回滚**：`bash deploy/deploy.sh --rollback`。

## 2026-11-24 · 发布记录：SW `hourglass-shell-1abb31ec88a1`（`3298471`），无 SQL

- **代码**：`0666395`（指派 / 转派邮件带操作人与工作项快照）、`00159f3`（需求详情概览可改需求类型与评审人）、`efc43ca` + `66eae59`（优先级 / 负责人 / 截止行内直改扩展到层级、列状态工作页与缺陷列表，整单载荷补缺陷元数据）、`3353d6f`（周回顾统计明细改为右侧抽屉）、`795cc40`（用户手册与 CHANGELOG），连同此前已提交未部署的 `a784d21`（我的工作分区卡片折叠）一起发布；另含与本次功能无关的预览稿修复 `3298471`（预览稿把 catchup / review-team 按作用域包裹后重新生成）。16:03 首轮 `deploy.sh` 判定 jar 重建、前端全量发布、数据库跳过，SW 以内容哈希 `hourglass-shell-1abb31ec88a1` 落盘，jar sha256 前 16 位 `355ff291bfa5f8fd`；随后邮件文案两次微调（`c17869c` 分行并把描述摘要 200 → 60 字、`c2077e8` 段间空行并去掉编号与截止）各只补发 jar：16:13 `8b26acc35f0506c1`，16:21 用 `--force` 重建后 `efd354bfa5c01299`。前端自首轮未再变化，16:21 回读 SW 仍为 `hourglass-shell-1abb31ec88a1`。
- **数据库**：无 SQL 变更，库保持 94 表；三轮部署前 checkpoint 分别为 `checkpoint-20261124T080342-1795507422517344000-d65130337c1899bc156fc5e9b02b9f74`（16:03）、`checkpoint-20261124T081327-1795508007026979000-6ae0afc23e2b68daa52960347ae00d7c`（16:13）、`checkpoint-20261124T082128-1795508488931601000-4d4f0bb3f59ca551f5e498672b9465ae`（16:21），均含 jar / 前端 / env 配对。
- **验证**：入口 200、健康 `db=up`、管理员登录正常、本次启动后日志 0 ERROR、JDBC 实际库为 `hourglass`、AI_CRYPTO_KEY 已配置；三轮均校验线上 jar 与本地一致；线上抽查 `review-team.js`、`list.js`、`demands.js`、`shortcuts.js`、`views-review.css` 的 SHA256 前 16 位与本地一致；浏览器回读周回顾明细抽屉（标题「工作项 · 本周新增」、20 条、打开时统计卡位置不变、Esc 收起且按钮状态复原），待评审需求的「需求类型」「评审人」均为可点的 `role="button"`，控制台 0 条消息。窄屏回读：本次浏览器窗口为手机档，列表按手机卡片渲染，桌面表格的行内直改未在浏览器手工复验。
- **回滚**：`bash deploy/deploy.sh --rollback`。

## 2026-11-24 · 发布记录：SW `hourglass-shell-24abcf91ab34`（`d46bdfa`），含 SQL 124

- **代码**：`d46bdfa`（我的工作「我发起的」并入工作项）与 `b7d45e7`（侧栏摆件按导航溢出让位）一起发布；另含 09:09 提交但此前未部署的 `3ab93a4`（里程碑说明多行）。`deploy.sh` 判定 jar 重建、前端全量发布，jar sha256 前 16 位 `990c9fe6dc3074ee`、前端包 sha256 前 16 位 `74462b422340886e`，SW 以内容哈希 `hourglass-shell-24abcf91ab34` 落盘。
- **数据库**：部署前自动整库与附件备份（`/opt/hourglass/backup/hourglass-pre-deploy-20261124T045639-1795496199057799000-54438031b71e10f37684276f96359908.sql.gz`，表数 94），执行 `sql/124_task_creator.sql` 后仍为 94 表；线上回读 `task.created_by_user_id` 列与 `idx_creator` 索引存在，2052 条工作项全部回填创建人。
- **验证**：管理员登录（CSRF token 方式）正常、本次启动后日志 0 ERROR、JDBC 实际库为 `hourglass`、AI_CRYPTO_KEY 已配置；前端逐文件字节校验通过；应用内存 323 MB。未在浏览器手工点开「我发起的」页签，页面行为以本地测试与部署校验为准。
- **回滚**：`bash deploy/deploy.sh --rollback`；数据库另有本次 pre-deploy 整库备份可回退（回退 SQL 另需明确授权）。

## 2026-11-24 · 发布记录：SW `hourglass-shell-1f19fe8af8f5`（`c72e2cc`），含 SQL 115–123 与重灌模拟数据

- **代码**：`c72e2cc`（发布准备推送预览对齐后端口径、消息行动作区去掉缩进错位）与之前已提交的导航 P0/P1、沙漏说、审计 P1/P2 等批次一起发布；`deploy.sh` 判定 jar 重建、前端全量发布，SW 以内容哈希 `hourglass-shell-1f19fe8af8f5` 落盘，前端 98 个模块全部在 SW 收录范围。
- **数据库**：部署前自动整库备份（`/opt/hourglass/backup/hourglass-pre-deploy-20261124T002756-*.sql.gz`，附件同步打包），按序执行 SQL 115–123，库 80 → 94 表（项目集与拆分映射、空间自动化与执行记录、报告订阅、周五补记 5 表、发布计划里程碑 / 推送 / 收件人 / 确认 / 关注、需求评论与关注、人工发布标记、交付说明分享访问明细）。
- **重灌模拟数据**：重灌前备份整库与附件（`hourglass-pre-reseed-20261124T083325.sql.gz` + `hourglass-attachments-pre-reseed-20261124T083325.tar.gz`）；重生成种子后再次备份（`hourglass-pre-reimport-20261124T084801.sql.gz`），停服务导入 94 表种子并换装 12 个附件，08:49 前完成重启。现库 9 账号（密码 `123456`）、13 空间、24 需求文档、312 需求池条目、1214 工作项（359 已完成，其中 94 条落在本周一至今）、528 用例、72 版本、4 个项目集、12 附件、45 条成员关系。
- **种子修正**：给「已完成」补本周完成量——此前完成日最晚停在 11-21，看板「已完成（本周）」会显示 0；另修正测试 / 测试中 35 条「开始日期晚于截止日期」的日期组合，重灌前在本地临时库导入并抽查孤儿外键、JSON、密码哈希与日期先后，全部通过。
- **验证**：入口 200、健康 `db=up`、管理员登录（CSRF token 方式）正常、本次启动后日志 0 ERROR；看板接口与页面「已完成 24 / 全部 90」（支付业务部），我的工作页、需求池、项目集与自动化设置接口均返回新数据；附件下载带 workspace 作用域返回 200；服务重启会使登录态失效，需重新登录（内存会话）。
- **回滚**：`bash deploy/deploy.sh --rollback`；数据库另有 pre-reseed / pre-reimport 两份可回退点。

## 2026-11-24 · 需求详情概览可点改需求类型与评审人（纯前端，无 SQL）

- **问题**：需求详情概览里「需求类型」「评审人」是纯文本，想改只能开详情右下角整单编辑；而整单编辑只在待评审开放，两处入口的口径对不上，看起来像部分字段点不动。
- **修复**：概览里的类型、评审人与优先级/分类/来源一样点开弹层选择后直接保存。类型列出与新建表单同一套枚举（新功能 / 体验优化 / 缺陷 / 其他）；评审人只列项目花名册里的可写成员（排除自己与只读成员），保留「未指派」一项，当前值带「当前」标记。只在待评审可点，进入流转后照旧由状态动作决定，与整单编辑同一口径。
- **顺带修复**：整单 PUT 在待评审会整组覆盖字段，此前前端回传的整单 body 不带 `reviewerUserId`，改分类、来源等任意字段都会把已指派的评审人静默清空；现在整单 body 带回当前评审人。
- **文档**：用户手册三份同步，需求详情一节补「类型与评审人点开选择、只在待评审开放」。
- **验证**：`tools/e2e/demand-inline-edit.mjs` 新增详情概览用例——类型菜单 4 项、评审人菜单加载候选，改类型与评审人均落库并即时刷新，且互相不被清空；非待评审行不出控件；390px 抽屉无横向滚动；控制台无报错，5 处演示数据全部还原。
- **状态**：已随 2026-11-24 16:03 部署（SW `hourglass-shell-1abb31ec88a1`，见上方发布记录）。

## 2026-11-24 · 周回顾统计明细改为右侧抽屉（纯前端，无 SQL）

- **问题**：团队周回顾的统计表里点数字，明细在表格行下面就地展开，把「完成节奏 / 当前快照 / 近 4 周趋势 / 成员表」整块往下推，数字位置也跟着跳。
- **修复**：明细改为右侧抽屉（560px，窄屏铺满），页面不位移；标题按口径命名，副信息写周期。数字按钮加 `aria-haspopup="dialog"`，`aria-expanded` 只标记当前抽屉；Esc、遮罩、右上角关闭，关闭后焦点回到触发的数字；加载失败在抽屉里给「重试」。明细项点开的工作项抽屉叠在明细之上，关掉后回到明细。
- **收口**：切换团队 / 我、切周、离开周回顾页时收起抽屉，避免残留在别的页面。
- **验证**：`tools/e2e/review-team.mjs` 改为按抽屉断言（到期延期 / 按期 / 工作项新增三个口径、标题、打开时统计卡位置不变、Esc 收起后按钮状态复原、切「我」时收起）；`node --check` 通过，E2E 未在本轮重跑。
- **状态**：已随 2026-11-24 16:03 部署（SW `hourglass-shell-1abb31ec88a1`，见上方发布记录）。

## 2026-11-24 · 工作项列表行内直改优先级 / 负责人 / 截止（纯前端，无 SQL）

- **入口**：列表的优先级、负责人、截止三列在可写项目里变成行内按钮，读态与普通单元格一致（悬停或键盘聚焦才露出箭头，点开后菜单选中即保存，Esc 关闭），沿用状态列的单击弹菜单交互和需求池的行内菜单视觉。只读项目、无编辑权限的行保持纯标签与文字。
- **优先级**：菜单列出全部优先级，当前值带「当前」标记；选中后乐观更新行、提示「优先级已改为 …」，失败回滚。
- **负责人**：只列本项目可指派成员（项目成员 ∩ 空间成员），带头像与「姓名 · 角色 · 公司」，当前负责人带标记；候选加载失败时菜单内提示原因而不静默为空。
- **截止**：复用看板的快捷日期浮层（今天 / 明天 / 本周五 / 下周 / 清空 + 日历），沿用既有的开始日期校验与服务端报错提示。
- **扩展**：层级视图、列状态工作页与缺陷列表接同一套入口，条件同样是「该行可写」。列状态工作页的状态就是当前页所在列，不在行内改；缺陷行的状态按看板列流转，回归字段仍由服务端随列维护。负责人候选先回源项目花名册再与空间可指派成员取交集；改完统一刷新看板 / 列表，层级视图重新聚合，列状态工作页、缺陷页与我的工作靠 `ds:task-saved` 重取。
- **实现**：`task-actions.js` 新增 `openPriorityMenu` / `openOwnerMenu` 与对应保存函数，写入走 `PUT /api/tasks/{id}`；`taskPayloadWith` 补上 `itemType` / `severity` 与缺陷环境、复现步骤、发现版本、回归状态，否则缺陷行保存会被服务端按「缺陷必须选择严重度」拒绝。`list.js` 的 `taskCell` 增加可选的 `rowEdit` 开关，层级 / 列状态 / 缺陷各自按口径传入；乐观更新同时改看板、列表与详情缓存里的同一工作项，失败回滚。
- **文档**：用户手册三份同步，6.2 工作项列表补「行内直改」，6.3 层级视图与 9.2 缺陷列表补同一口径。
- **验证**：headless Chrome 实测层级、列状态工作页与缺陷三处：优先级、负责人、截止修改均落库并即时重绘，缺陷状态菜单打开正常；只读行不出现按钮；控制台无异常；`node --check` 通过，演示数据已还原。缺严重度的遗留缺陷仍会被服务端拒绝，提示「缺陷必须选择严重度」，需先在详情补全。
- **状态**：已随 2026-11-24 16:03 部署（SW `hourglass-shell-1abb31ec88a1`，见上方发布记录）。

## 2026-11-24 · 指派 / 转派邮件带操作人与工作项快照（后端，无 SQL）

- **问题**：指派与转派的邮件和站内通知共用一句话（「任务「…」已指派给你」），收件人得点进链接才知道项目、状态、截止和卡点；站内通知只有两行，也放不下。
- **修复**：站内与邮件文案分开。站内仍是一句话；邮件标题写成「王五 给你指派了工作项：…」「王五 把「…」转派给你」，正文按段给项目、标题、类型 / 优先级 / 状态、创建人（转派时）、描述摘要（富文本转纯文本，截 60 字、超出以省略号结尾）与卡点，段间空一行；编号与截止不进邮件。新建指派不重复写创建人。操作人没有显示名时写「同事」，不写空串。邮件深链仍按原规则追加在末尾。
- **实现**：`NotificationEventService` 新增 `notifyWithMail`（传 null 时沿用站内文案），`TaskCommandService` 的 create / update 两处指派通知改用新方法，`HtmlSanitizer` 增加 `toPlainText`。
- **验证**：新增 `mailOverrideKeepsInAppShortAndEnrichesEmail` 与 `transferMailCarriesActorSnapshotAndCreator`，覆盖站内一句话不变、邮件换文案、正文各字段、深链追加、不重复创建人；后端全量测试 1654 项通过（JDK 8）。
- **状态**：已随 2026-11-24 16:03 部署（SW `hourglass-shell-1abb31ec88a1`，见上方发布记录）。

## 2026-11-24 · 侧栏摆件按导航是否溢出让位（纯前端，无 SQL）

- **问题**：旧逻辑用 `nav.lastElementChild` 量导航内容高度，桌面端最后一项是 `display:none` 的 `.mob-more`，高度恒为 0，永远判不出溢出；实际只剩 CSS `max-height:779px` 在硬撑，开关开着、窗口一矮摆件就整块消失，看起来像没生效。
- **修复**：临时显示槽位后直接比较 `nav.scrollHeight` 与 `clientHeight`，窗口矮但导航放得下时照常显示；让位时在「个人设置 → 外观」写明原因，窗口调高后自动恢复并收起说明。移除 `max-height` 硬隐藏规则，`index.html` 的槽位默认 `hidden` 避免首帧闪动。
- **验证**：E2E 增加 760px / 640px / 1000px 三档窗口回归（显示、让位并给出说明、恢复），`node --check` 通过。
- **状态**：已随 2026-11-24 12:56 部署（SW `hourglass-shell-24abcf91ab34`，见上方发布记录）。

## 2026-11-24 · 我的工作「我发起的」并入工作项（sql/124）

- **创建人落库**：`task` 增 `created_by_user_id` 与 `idx_creator`；建单写入当前账号，编辑 / 转派 / 流转不改，循环派生的下一项沿用原创建人。历史数据按 `task_log` 中首条 `action='create'` 回填，没有创建日志的留空不做推断；备份导入不写该列。
- **接口**：`/api/my-tasks` 新增 `view=created`（创建人是我，跨空间，含已完成与已取消，`scope` 对该视图不生效）；`/api/my-work/counts` 新增 `createdTasks`，「我发起的」页签计数 = 当前空间我提交的需求 + 跨空间我创建的工作项。
- **前端**：「我发起的」由单一需求列表改为需求 + 工作项合并列表，标题带类型标签与负责人，状态按对象各自取，第 4 列需求看期望上线、工作项看截止日期；筛选条改为「全部 / 需求 / 工作项」，需求状态分布保留在结论条；空状态改为「你还没有发起过事项」，并提供新建工作项 / 提需求入口。
- **文档**：用户手册三份、快速上手指南与项目介绍各两份、管理员指南两份、README 中英双份、接口契约与 sql/README 同步。
- **验证**：后端全量测试 1652 项通过（JDK 8，含 `MyTasksControllerPaginationTest`、`MyTasksPaginationTest`、`TaskCreatorTest`）；`node --check frontend/js/views/mine.js`、`check-docs.py`、`check_baseline_drift.py`、`check-assets.js` 通过。浏览器实机未验证：本地 8080 仍是旧 jar、本地库未执行 sql/124，登录账号也与演示种子不一致。
- **状态**：已提交并随 2026-11-24 12:56 部署（SW `hourglass-shell-24abcf91ab34`）；浏览器行为仍未手工回读，见上方发布记录。

## 2026-11-24 · 导航 P1 收口：交付说明归位、组头洞察改名、菜单配置守卫（纯前端，无 SQL）

- **交付说明归位**：`规划` → `交付` 组首位。此前侧栏把它放在规划组末尾，`NAV_GROUPS` 却已归入交付组，桌面与手机分组不一致。
- **组头改名**：「洞察」组头改为「分析」，一级入口仍叫「洞察」（与二级的报表/投入/风险与负载同域），消除组头与入口同名；`NAV_GROUPS` 的入口标签同步由「报表」改为「洞察」。
- **菜单配置守卫**：新增 `tools/e2e/nav-config-unit.cjs`，静态解析侧栏（去掉 `nav-sub` 后按组头切段）与 `router.js` 的 `NAV_GROUPS`，断言组头顺序、入口对等（底栏覆盖项与手机提级项显式白名单）、标签一致、交付说明归位、组头不重名。
- **文档**：用户手册三份、产品说明与项目介绍各两份的分组描述改为「规划（需求池/项目/版本）、交付（交付说明/工作项/文档/测试）、分析（洞察/投入/风险与负载）」；接口契约附录补 P1 条目。
- **验证**：`nav-config-unit` 通过；同源 ESM harness 12 项断言通过（1440 + 390），覆盖组头顺序、交付说明位置、手机菜单标签、点「洞察」落报表且高亮，无未捕获异常；`check-assets.js`、`check-docs.py` 通过。截图 `/tmp/nav-p1-desktop-1440.png`、`/tmp/nav-p1-mobile-more-390.png`。
- **状态**：已随 2026-11-24 发布（SW `hourglass-shell-1f19fe8af8f5`，见上方发布记录）。

## 2026-11-24 · 导航 P0 修复：设置去重、手机「更多视图」补齐入口与当前页视图（纯前端，无 SQL）

- **设置去重**：移除侧栏页脚的设置齿轮，设置固定在导航末尾（带文字，收起态仍是图标）；头像继续进个人设置，空间切换菜单保留「空间设置」。角色说明里的菜单数仍由 DOM 现算，保持 11。
- **手机补一级页**：`NAV_GROUPS` 补上「项目集」「交付说明」——此前两者在 640px 以下没有任何入口；项目集原先只能从侧栏二级进入，手机上完全不可达。
- **手机补当前页视图**：页头二级导航在手机档位隐藏，顶栏「更多视图」原先只列一级入口，工作项只剩看板。现在菜单顶部按当前业务域生成「本页视图」（工作项 6 视图、测试三模式、洞察三视图），高亮当前项；菜单每次打开重建，切换页面后不会留旧列表。
- **文档**：用户手册三份副本、产品说明与项目介绍各两份、接口契约附录同步；`tools/check-docs.py` 通过。
- **验证**：同源 ESM harness 17 项断言通过（1440 桌面 + 390 手机），覆盖设置入口、手机菜单内容、看板 → 列表 → 交付说明 → 项目集 → 测试的连续切换、无未捕获异常；截图 `/tmp/nav-mobile-more-390.png`。静态预览已重新生成，但其既有的模块同名冲突（`bodyEl is not a function`）仍在，与本次改动无关。
- **状态**：已随 2026-11-24 发布（SW `hourglass-shell-1f19fe8af8f5`，见上方发布记录）。

## 2026-11-23 · 沙漏说：时段问候、下班与假日倒计时（SW v288，纯前端，无 SQL）

- **三处落点**：我的工作页头结论条下一行（图标 + 时间 + 一句话 + 倒计时片）、侧栏摆件悬停 / 点击气泡（含「个人设置 → 外观 可关」提示，窄屏与摆件让位时自动收起）、个人设置 · 外观新增「沙漏说」分区（开关、下班时间、显示方式、实时预览、恢复默认）。默认开启，下班时间 18:00。
- **时段文案**：早到 / 上午 / 午间 / 下午 / 傍晚 / 深夜 / 夜里七段各有固定一句话；下班前 60 分钟显示「距离下班 N 分钟」，到点后 30 分钟显示「到点了，沙漏翻转」并让摆件翻转一次（每天一次）；周末、调休上班、节前一日、当天假期各有专门文案。摆件情绪随之变化：下午流速放慢、周末暂停、傍晚与深夜变暗、深夜入睡。
- **节假日数据**：新增 `js/core/holidays.js`，按 2026 / 2027 两年官方放假通知逐日建表（2026 年含春节 2/15–2/23、国庆 10/1–10/7 等 7 个假期与 6 个调休上班日；2027 年 7 个假期与 5 个调休上班日），日期以字符串比较，不经过时区换算。未覆盖的年份不猜假期，自动回退为「距周末 N 天」。
- **边界**：偏好只存本机 `ds.sandSay.v1`，不写空间配置、不走接口、无埋点；`prefers-reduced-motion` 下停用气泡与摆件动效；移动端布局不显示气泡。
- **口径偏差**：原型「每天一句 / 每次打开 / 只在悬停」三档未定义差异且前三档在时间驱动下行为相同，实现收敛为「常驻显示 / 只在悬停」两档；节前一日只显示「明天 X」片，不再叠加下班倒计时。
- **验证**：`node tools/e2e/sand-say-unit.mjs` 89 项通过（假期表、七时段、下班窗口、深夜、周末 / 调休、节前、节假日、无数据回退、偏好校验）；`node tools/e2e/sand-say.mjs` 用真实页面 DOM + 真实 ES 模块在冻结时间下跑通页头行、气泡、摆件情绪（含周末整只暂停、深夜降透明度）、设置项持久化与刷新，并验 390 宽度下气泡隐藏、页头一行不横向溢出，截图见 `/tmp/ss-line.png`、`ss-bubble.png`、`ss-settings.png`、`ss-settings-say.png`、`ss-mobile.png`；`node tools/check-assets.js` 通过（SHELL 136 条目）。用户手册三份副本已同步补充「沙漏说」说明。
- **状态**：已随 2026-11-24 发布（SW `hourglass-shell-1f19fe8af8f5`，见上方发布记录）。

## 2026-11-23 · 审计 P1/P2 修复：发布准备、分享、导入、通知与补记（SW v288，前后端，无新 SQL）

- **发布准备里程碑**：计划改期（`plannedAt` 变化）时清空该计划的里程碑发送记录，按新日期重新计算，改期后不会永久不再发送；推送前锁定计划行，先写发送记录、通知失败再撤回，避免并发重复发送与记录永久丢失。
- **分享安全**：访问密码改为 6–32 位；同一链接 15 分钟内连续 5 次密码错误会记 `unlock_fail` 并暂时锁定，下载留痕接口的密码校验与解锁共用同一失败计数，不能借下载接口枚举密码；来源域名可被伪造，不再单独作为访问控制，设置域名时必须同时设置密码，域名校验降为提示。
- **导入**：CSV 中 `= + - @ 制表符 回车` 开头的单元格前置 `'`，防公式注入；xlsx 限制解压比 0.01 与单条目大小，逐行累计超过上限即中止；查看者导入统一返回 403，不再逐行报错。
- **自动化与时区**：`workspace_automation` 首次执行记录由 UPDATE（可能更新 0 行）改为 `INSERT ... ON DUPLICATE KEY UPDATE`；JVM 默认时区固定为 Asia/Shanghai，避免非容器环境日期漂移。
- **通知**：站内通知项目可见性过滤补上 `assigned` 模式，未分配项目默认不可见；发布准备通知的 `req_id` 取接收人可见的第一个计划项目，随项目隐藏而隐藏。
- **补记**：提交 / 撤销先锁会话行，重复提交的第二个请求会看到已提交并被拒；工时保存校验归属项目可见性与单日合计不超过 24 小时；前端工时网格显示完整 7 天，与合计口径一致（页头周区间同步为周一 → 周日）；阶段工时统一为 h+m 格式。
- **测试计划聚合**：`TestPlanMapper` 三处视图的 `executor_name` 原从 `workspace_member.display_name` 取（该表没有此列，HEAD 起就存在），改为 join `app_user`，修复交付说明与测试计划视图的 500。
- **文案与口径**：推送统计与推送记录统一为「邮件入队 N 人」，明确入队不等于送达；发送前底部按界面实际文案记为「邮件可达」；`saved_view.params` 的变更说明改为与 SQL 118 一致的 2000。
- **文档**：管理员指南 3.7、发布准备设计说明、用户手册三份副本同步。
- **验证**：后端 `mvn test` 1648 项，0 失败 / 0 错误 / 0 跳过（新增里程碑改期重置、分享锁定、域名软限制、CSV 公式、补记单日合计与项目可见性等用例）；`node tools/check-assets.js` 通过（SHELL 136 条目）；`python3 tools/check_baseline_drift.py` 通过（109 个增量收敛）；`python3 tools/check-docs.py` 通过。本地浏览器实测（backend 8120 + preview 8137 + 演示库）：`catchup.mjs` 15 项全过（完整 7 天网格、页头周一 → 周日、保存 / 提交 / 撤销与 390 布局）；新增一次性分享走查 26 项全过（密码 3 位与「只填域名」被拦、未解锁只给密码壳、错密码就地提示、解锁与下载接口共用 5 次锁定、关闭下载后下载留痕被拒、域名在设密码后只作提示、访问明细记录下载与密码错误）；`stage-hours.mjs` 14 项全过（1080h30m / 49h30m 等 h+m 口径、下钻与 390 抽屉）。`delivery-note.mjs` 的「区块导航溢出滑块」段（`#dlSecbar` / `#dlSecrail` / `data-dl-navstep`）与现界面（侧栏纵向目录）不符且 HEAD 即如此，本次未改动该段，其余项在修复 `executor_name` 后可渲染到分享步骤。
- **状态**：已随 2026-11-24 发布（SW `hourglass-shell-1f19fe8af8f5`，见上方发布记录）。

## 2026-11-21 · 试点 P0 四项与轻量自动化 / 定时报告（SW v287，前后端，SQL 118–122）

- **P0-1 Excel / CSV 导入**：新增导入向导与 `ImportService`，支持工作项表头映射、预览校验、按项目 / 版本落库与错误行回传；模板与列说明随向导下载，导入结果写审计。前端入口在「设置 → 数据与审计 → 迁移导入」，模块 `js/core/import-wizard.js` 已进 SHELL。
- **P0-2 样例项目与 10 分钟引导**：`ProjectTemplateService` 提供标准、测试、外包、内部 IT、敏捷 5 个场景模板（外加空白），各带 12–20 条相对当天排期的示例工作项、文档分类、模块与首个版本；新建项目选模板后即可直接走「看板 → 版本 → 交付说明」，不再从空项目开始。
- **P0-3 交付说明直达与分享补强**（SQL 119）：交付说明卡片与版本页可直接打开接收人视图；分享在原有有效期 / 次数 / 停止分享上新增访问密码（BCrypt）、域名白名单与接收页 / 打印水印，并建 `delivery_note_share_visit` 记录打开、密码通过与下载的时间、IP、来源域名与 UA；服务端校验，撤销立即失效。
- **P0-4 结构化搜索与保存视图**（SQL 118）：全局搜索支持按类型 / 项目 / 状态 / 负责人组合过滤，结果分组并可直接跳转；保存视图可存多条筛选条件（`saved_view.params` 放宽到 2000），列表与搜索共用同一保存入口。
- **P1 三条内置自动化**（SQL 121）：空间级规则开关，默认开启。逾期提醒每天 10:00 按负责人汇总逾期 ≥ 3 天（可调 1–30 天）的未完成工作项，同一人当天只提醒一次，关闭「每日汇总」的负责人在发送前跳过且不占去重位；发布通知在成功生产发布后给随发工作项负责人发 `version_released`（走需求与版本偏好），关闭只停止通知、不改发布事实与需求完成判定；状态同步在版本内首个工作项离开待处理列时，把「计划中」版本置为「进行中」并保留开始时间与承诺基线。
- **P1 定时周报 / 版本报告**（SQL 121）：个人按「空间 + 用户 + 类型」订阅，周报可选星期与小时（默认周五 17:00），版本报告在成功生产发布后发送；渠道独立于通知偏好，可选站内 / 邮件 / 两者，站内仍受空间开关与 SMTP 可用性约束；支持「立即发送」预览。站内类型为 `weekly_report` / `version_report`，消息中心新增「报告」分组，分别深链到「我的工作」与版本详情。
- **设置页**：「通知与集成」下半部新增自动化规则与定时报告两块，规则仅空间主 / 管理员可改，订阅成员各自维护；展示最近执行结果与最近发送时间。
- **同时落库**（SQL 120 / 122）：周五补记 4 张表（会话、逐条决策、工时归属、可撤销写入）；站内通知增 `req_id` 并在列表、未读数与类型计数中按项目可见性过滤，历史行按 `ref_kind` 回填。
- **文档与基线**：完整基线同步到 01-121（93 张表），`sql/README.md`、管理员指南 3.7、接口契约 11-21 附录、用户手册 16.3 与 README（中英）统一表数量口径；ER 与技术架构图重渲染。
- **验证**：后端 `mvn test` 1618 项，0 失败 / 0 错误 / 0 跳过；`node tools/check-assets.js` 通过（SHELL 133 条目 / 123 引用 / 95 模块，补入 import-wizard、stage-hours、review-team 等 6 个漏预缓存文件）；`python3 tools/check_baseline_drift.py` 通过（61 个增量收敛）；`python3 tools/check-docs.py` 通过。本地浏览器实测：规则保存与读回、订阅保存、手动周报 / 版本报告生成站内通知并可跳转。
- **状态**：未提交、未部署（SW v287）。SQL 118–122 已在本地 `hourglass` 库执行；逾期规则只在单测覆盖，未做线上定时触发验证。
## 2026-11-20 · 工作项列表新增可选的「关联需求」列（前后端，无 SQL）

- **列**：列表与树形大纲新增「关联需求」列，默认不显示，在「显示字段」中按需打开；单元格显示需求标题，未关联显示「—」。
- **查看**：点击需求名打开需求详情弹层，不切视图、不误开工作项抽屉；tooltip 带项目内编号（DM-xxx）与完整标题。
- **数据**：列表响应按本页工作项批量回填 `demandTitle` / `demandNo`，走空间级批量查询，存量跨项目只读关联同样能显示标题。
- **搜索**：工作项搜索同时命中关联需求标题，与项目名 / 模块 / 标签 / 附件名的命中口径一致。
- **配套**：列排序与 CSV 导出随列设置生效；需求改名、删除后随实时刷新自动更新。
- **修复**：服务端 `ListPreferenceService` 的 task-list 白名单同步补 `demand`，否则勾选后保存返回 400「未知显示列：demand」；task-list 列上限随之为 17，并补回归测试。
- **未覆盖（有意）**：看板卡片、我的工作、工作项列状态页不显示需求——各自数据源与列集独立；需求详情「关联工作项」反向入口已存在，本次只补正向展示。
- **验证**：后端 `mvn clean package` 1552 项单测 0 失败 / 0 错误（含列偏好白名单回归）；`node tools/check-assets.js` 通过（SW v289）。未在浏览器实测列开关与点击跳转。
- **状态**：随本批提交；未部署；无 SQL。

## 2026-11-20 · 全站对齐 11-19 原型、我的工作改为多角色工作台（SW a71011eabe49，前后端，无 SQL）

- **我的工作**：页签改为「待我处理 / 我带的测试 / 我关注的」，「我发起的」走需求队列；新增 `GET /api/my-work/counts` 与 `GET /api/my-demands`（我发起的 / 我关注的 / 待我评审，分页 + 关键词 + 优先级 + 项目筛选）。工作项查询 `/api/my-tasks` 加 `view` / `strictTest`：待办取开发负责人与测试负责人并集去重，关注取 `task_watch`，严格测试口径只含测试负责人是我；计数与列表共用同一 `myTasksWhere`。桌面与 390 均按已批准原型落地，团队页签保留在移动端；无新表，沿用 `task_watch` 与 `demand_watch`。
- **全站壳层**：43 条路由（页面 + 页签）按 `内部资料/uiux-review-20261118/原型-2026-11-19/全站改版原型.html` 逐页对拍，H1 19/700、副标 11.5、主按钮 32/12.5/600/r8、工具条 48/r11、卡片 r11、列头 34/11/550 全站一致；统一 6 类可见偏差（我的工作工具条与筛选片、44→48 工具条、表格列头规格、影响链分段选中态、裸筛选条、跨页副标题被覆盖的时序缺陷）。8 处能力差异与 3 项打磨项列为「有意保留 / 残留」，不为对齐删功能。
- **分域收敛**：需求池（8 类）、文档（10 类，含阅读器标题 16→20、动态 chip）、报表与成员负载（8 类）、周回顾与消息中心（11 类）、版本域（版本列表 / 详情 / 发布 / 对比）分别按原型对拍收敛；分支与交付说明沿用上一提交的分组与纵向目录。
- **缺陷修复**：消息中心「截止提醒」模式下左栏切换（全部 / 未读 / 提及）原先不生效，现在会退出提醒模式；SSE 客户端秒断时容器抛 `IllegalStateException` 不再记 500 噪声日志，只回收连接。
- **审计工具**：新增只读对拍脚本 `tools/e2e/site-consistency-audit.mjs`、`demands/docs/reports-workload/review-messages-proto-audit.mjs`、`my-work-tabs.mjs`、`role-perspective.mjs`、`click-audit.mjs`、`click-inventory.mjs`；证据与结论在 `docs/audit/*-2026-11-20/`（含我的工作设计说明、发布准备原型、角色视角缺失分析、版本域一致性审计）。
- **验证**：后端 `mvn test` 1551 项，0 失败 / 0 错误 / 0 跳过；`node tools/check-assets.js` 通过（SHELL 123 条目 / 113 引用 / 89 模块）；各域 1440 与 390 横向溢出 0、控制台错误 0（对拍脚本只读，不触发保存 / 导出 / 流转）。
- **发布记录**：`a62e34d` 已 commit / push（origin 与 gitee 同步）；2026-11-20 12:59 部署 `43.156.155.204`，jar SHA256=`930be71007f56dda0460bb7c5a0ef1e2314d8c042a1297d55f60188217351530`，线上 SW `hourglass-shell-a71011eabe49`，`css/my-work.css` 等新文件 HTTP 200，管理员登录正常、启动后日志无 ERROR、JDBC 实际库与配置匹配 `hourglass`；无 SQL 变更，库结构未动。回退命令 `bash deploy/deploy.sh --rollback`。

## 2026-11-19 · 列表「列头 / 分组行」撞色分层（SW v281，纯前端）

- **问题**：项目页表格、项目集总览、驾驶舱下钻、项目驾驶舱需求 / 工作项表、需求池列表、分支列表、工作项列表、权限矩阵共 8 处，列头与分组行同为 `--surface-sunken`，「列头 / 分组 / 数据行」三级层级塌成两级；项目集行 hover 还与静止同色（`--surface-hover` 与 `--surface-sunken` 同值，无反馈）。
- **令牌**：`tokens.css` 新增分组带令牌 `--group-band` / `--group-band-hover` / `--group-band-bar` / `--group-band-neutral` / `--group-band-neutral-bar` 与列头分隔 `--head-border`，深色主题同步覆盖。
- **落地**：分组行改浅蓝底 + 左侧 3px 主色条（「未分组」一类用中性灰底灰条），列头下边框加深一档；8 处站点统一套用（`views-projects-settings.css` / `manager.css` / `smart-table.css` / `views-workitems.css` / `views-analysis-branches.css`）。
- **未改（知情残留）**：全部版本表 `.allv-group`、发布工作项 `.release-task-group-head`、甘特 `.gantt-group` 的分组带仍是灰底——它们上方没有同色列头，不构成撞色；透视 / 模块 / 版本的合计行保持灰底页脚语义。若希望全站分组带统一为蓝底，可另起一批。
- **验证**：`tools/shots/check-group-band.mjs` 合成级联探针 8 站点 + 实机走查 4 视图 + 深色探针，34 PASS / 0 FAIL，截图在 `内部资料/uiux-review-20261118/分组带配色-实施后/`；`node tools/check-assets.js` 通过（SW v281）。
- **状态**：未提交、未部署（含 2026-11-18 UIUX 报告 16 项批次 SW v280 一并待提交）。

## 2026-11-17 · 需求提醒人（SW v274，含 SQL 104）

- **需求提醒人**（SQL 104，库 77 → 78 表）：新增 `demand_watch`，一条需求一份共享关注名单，主键 `(demand_id, user_id)`，`added_by` 区分本人关注与他人添加。提交人始终默认接收通知、不写入名单；名单只决定收件人，不参与权限判定。
- **接口与权限**：新增 `GET/POST/DELETE /api/demands/{id}/watch`（自己的关注状态）与 `POST /api/demands/{id}/watchers`、`DELETE .../watchers/{userId}`（他人名单）。关注自己只要需求可见，添加 / 移除他人要求项目写权限；被添加人须是空间成员且对该项目可见，并允许自己退出。提交人默认收通知，自关注调用不写名单。新建需求可在 `DemandSaveRequest.watcherIds` 预置提醒人（最多 20 人，编辑忽略）。
- **通知范围**：状态流转、内容编辑、列表行内优先级 / 期望交付调整、新评论与回复都会通知提醒人；版本发布与人工交付判定留待下一阶段。提交人已收到的通知不向名单重复发送，操作人本人不收自己触发的通知；删除需求后不再带已失效的详情深链。
- **通知偏好**：新增独立事件 `demand_watch`（「我关注的需求」），与「需求与版本动态」互不影响，默认站内开、邮件关；「仅重要事件」预设包含该项。
- **前端**：需求详情工具条新增「提醒人」按钮与名单浮层——列出提交人与关注人（标注「我」与添加人），有写权限时可从项目可见成员中添加，底部可一键关注 / 取消关注；按钮显示当前是否已关注与人数角标。新建需求表单新增「提醒人」（选填）芯片选择器，候选按所选项目过滤，编辑态隐藏。
- **日志修复**：`/api/events` 客户端断连（含中文「断开的管道」）且响应已是 `text/event-stream` 时不再尝试写 JSON 500，消除 `HttpMessageNotWritableException` 噪声；非 SSE 的 IO 故障仍记 ERROR 并返回 500。
- **清理**：需求硬删除、所属项目删除、空间清空、导入覆盖、成员退出空间与账号删除都会清理关注关系（项目删除按 `req_id` 关联需求清理，同时清掉该项目需求的评论）；JSON 任务备份不携带关注关系，恢复后名单为空。
- **文档同步**：接口契约补充 5 个提醒人端点与 SQL 104，用户手册新增 7.9「需求提醒人」，README（中英）、管理员指南、项目介绍与 SQL 目录说明的表数量口径统一为 78 张表。
- **验证**：新增 `DemandWatchServiceTest` 15 项；后端 `mvn test` 1458 项，0 失败 / 0 错误 / 0 跳过；`node tools/check-assets.js`（SW v274、113 条目 / 103 引用 / 86 模块）与 `check_baseline_drift`（49 个增量脚本收敛）通过；`check-docs` 仅剩 `docs/用户使用手册.md ↔ frontend/user-guide.md` 的看板范围段落差异（工作区其它未提交改动，本次未处理）。
- **未覆盖**：未在浏览器实测提醒人浮层与真实登录态下的权限禁用表现。本机运行库 `hourglass` 尚未执行 `sql/103`、`sql/104`（11:17 日志报 `demand_comment` / `demand_watch` 表不存在），执行两份脚本后即可消除评论与提醒人的 500。

## 2026-11-17 · 需求池评论与评论转工作项（SW v271，含 SQL 103）

- **需求池评论**（SQL 103，库 76 → 77 表）：新增 `demand_comment`，能力对齐文档评论——一层回复、解决 / 重开、`@提及`、评论转工作项并回链、删除；不做划线引用与附件。评论强归属需求，删除需求时一并清理；彻底删除工作项保留评论、只清空转项回链。
- **接口**：新增 `GET/POST /api/demands/{id}/comments`、`GET .../comments/counts`、`PUT .../comments/{commentId}/resolve`、`POST .../comments/{commentId}/to-task`、`GET .../mention-candidates`、`DELETE .../comments/{commentId}`。读取随需求可见性，写操作（发表 / 回复 / 解决 / 转项 / 删除）要求需求所在项目的写权限；计数与未解决筛选由 SQL 聚合。已关闭的需求拒绝把评论转为工作项。
- **通知与审计**：发表评论通知需求创建人、被提及成员与父评论作者，`refKind="demand"`，点击直达需求详情；解决、转项、删除写空间审计记录；`@提及`候选只返回对该需求所在项目可见的空间成员。
- **前端**：需求详情新增「评论」页签并带总数，支持只看未解决、回复、解决 / 重开、转工作项与删除；输入框复用统一 @提及浮层，Ctrl / ⌘+Enter 发送；评论正文上限 1000 字。
- **备份**：JSON 任务备份新增可选字段 `demandComments`（格式版本仍为 14）；导入时按需求 ID 映射重建评论、重生成评论 ID、延后重映射转项回链，顶层评论丢失时其回复降级为顶层；旧备份没有该字段时不清空既有评论。空间清空与覆盖导入按备份是否携带评论决定是否清空。
- **清空任务数据**：请求体从 v10 升到 v14，并补传空的 `demandComments`；修复此前清空请求被格式校验拒绝、以及评论不随空间清空的问题。
- **文档同步**：接口契约补充 7 个评论端点、SQL 103 与备份口径；管理员指南、项目介绍、README（中英）表数量口径统一为 77 张表。
- **验证**：后端 `mvn test` 1440 项，0 失败 / 0 错误 / 0 跳过；`node tools/check-assets.js`（SW v271、113 条目 / 103 引用 / 86 模块）与 `check_baseline_drift`（48 个增量脚本收敛）通过；`check-docs` 除副本差异外通过（`frontend/user-guide.md` 的看板范围段落来自工作区其它未提交改动，本次未处理）。
- **未覆盖**：未在浏览器实测评论页签；本地演示库尚未执行 `sql/103`，接口返回与真实登录态下的权限禁用表现待补测。

## 2026-11-16 · 文档阅读工具栏图标化（SW v268）

- **阅读页头图标化**：宽屏、重命名、评论、权限说明、历史版本、导出（Markdown / HTML）、导出 Word 七个次级操作改为 28×28 纯图标按钮，按「缩放 | 宽屏 | 文档操作 | 导出 | 编辑」用细分隔线分组；图标沿用统一的 20 视图框、1.5 描边风格，Word 导出新增「文档形 + W」图标与通用下载区分。「编辑文档」保留图标加文字，仍是进入编辑的主入口；无权限时按钮禁用并在原生 title 说明原因。
- **提示与可达性**：所有图标按钮带 `data-tip` 与 `aria-label`，沿用现有浮层提示（悬停或键盘聚焦约 0.4 秒出现），不依赖浏览器原生 title 的延迟；宽屏按钮的提示随状态切换「宽屏阅读（收起左侧文档树）」/「退出宽屏」。
- **评论角标**：评论按钮右上角显示条数，走既有 `GET /api/req-docs/{docId}/comments/counts`（一次轻量请求，不拉评论正文），超过 99 显示 99+；提交或删除评论后就地刷新，提示文案同步为「评论（N 条）· 选中正文可划线」。
- **宽屏状态**：按压态用主色浅底，图标在展开 / 收起之间切换；`aria-pressed` 与提示同源取值，避免出现「图标已切、提示没变」。
- **一致性**：编辑页「更多」菜单的「导出 Word（.docx）」图标与阅读页统一。
- **用例分组右键菜单**：用例库左侧分组支持右键——分组行上右键可「只看该分组 / 新建子分组 / 编辑 / 删除」，空白处右键新建顶级分组；分组不可编辑时只保留「只看该分组」，并说明是个人分组、指定成员可见分组还是项目只读；菜单复用文档分类树样式，点外部、Esc、滚动均关闭。
- **文档同步**：三份用户手册在 8.1 补充图标化说明（哪些是图标、如何出提示、角标含义、编辑文档保留文字）。
- **验证**：仅前端改动，无 Java / SQL 变更；`node --check`、`check-assets`（SW v268、113 条目 / 103 引用 / 86 模块）、`check-docs` 通过。静态预览稿实测：图标按钮 28×28、分隔线 1×16、编辑按钮 91×28（图标 + 文字）；悬停 0.6 秒出现「历史版本」浮层；评论角标与列表同源（3 条评论 → 角标 3、侧栏「评论（3）」、正文 2 处划线高亮；另一篇 1 条 → 角标 1；无评论文档角标隐藏且提示回落）；发表评论 3 → 4、删除后回到 3，两处同步刷新；宽屏点击后 `aria-pressed=true`、图标切为收起、分隔容器加 `wide`，再次点击复原；全程无新增控制台报错。
- **未覆盖**：本地演示库仍是旧结构（缺 `project_repo`、`ai_prefer`），无法用真实账号登录点击，本次以静态预览稿（同一份前端代码 + mock 接口）验证；真实后端下的接口返回与只读账号禁用态未实测。
- **预览工具**：mock 补 `/api/doc-categories` 返回空数组，修复预览稿中文档树在 `cats.forEach` 处报错、文档列表一直停在骨架屏的问题；评论数与评论列表改用同一份 mock 数据并支持发表 / 删除写回，避免出现「角标 3 条、列表为空」的假象；用例分组补演示数据（团队共享 / 指定成员 / 仅自己，含子组与动态分组），修复左侧分组面板 `caseSets.forEach is not a function`、右键菜单无处可验的问题。

## 2026-11-16 · 工作项历史发布人工标记、用例详情重排与部署换版（SW v267，含 SQL 102）

- **历史发布人工标记**（SQL 102，库 75 → 76 表）：新增 `task_publication_judgement`，只补录从其他系统迁移、没有发布记录的历史发布事实。追加式留痕，撤销后保留历史并回落为「未发布」；`active_task_id` 生成列 + 唯一键保证同一工作项最多一条生效标记。它不写入版本发布记录、不改 `publicationState`，也不参与需求交付阶段派生、交付说明与版本统计。
- **接口与权限**：新增人工标记历史 / 标记 / 撤销与批量标记 / 批量撤销，单次最多 100 条、整批一个事务；仅空间主、管理员或项目负责人可操作。列表批量选区里只要有工作项当前身份无管理权限，就不提供批量入口，避免整批被后端拒绝。
- **发布态筛选与徽标**：看板、甘特、我的工作与列状态工作页新增「发布态」（已发布 / 未发布），口径为「成功生产发布记录，或生效的人工标记」。徽标优先正式记录；只有人工标记时显示「已发布（人工）」，悬停给出生效日期、标记人与原因，并注明不代表当前生产生效。
- **用例详情重排**：关键信息只留优先级 / 执行人 / 最近执行三张小卡，模块、需求、分组移入整宽归属区并显示「项目 › 目录 › 子目录」路径；新建用例默认优先级 P2，头部提示「只有标题必填」。
- **部署换版**：`tools/stamp-sw.js` 按前端内容哈希改写发布副本的 `CACHE_NAME`，`deploy.sh` / `build.bat` 打包时自动执行并回读校验线上 SW 版本；页面每次打开主动 `registration.update()`，安装与回源走 `cache:"no-cache"`。`deploy/README.md` 补充共用 Nginx 子路径的缓存头与手工同步步骤。
- **文档同步**：用户手册、常见问题、产品说明、快速上手、管理员指南、项目介绍与接口契约统一「正式徽标优先、历史迁移人工标记仅用于展示与筛选」的口径；接口契约补充 `pubState` 参数、人工标记 / 批量 / 撤销 / 历史接口与 SQL 102；各文档表数量口径同步为 76 张表。
- **验证**：后端 `mvn test` 1440 项，0 失败 / 0 错误 / 0 跳过；`check-assets`（SW v267、113 条目 / 103 引用 / 86 模块）、`check-docs` 与 `check_baseline_drift`（47 个增量脚本收敛）通过。
- **未覆盖**：发布态筛选、人工标记弹窗与用例详情重排未做浏览器实测；交付目录 `07_task_publication_judgement_20261116.sql` 未在数据库实跑，DDL 与 `sql/102` 及基线一致（表选项仅换行差异）。

## 2026-11-16 · 评论 @提及浮层与跨页面复用（SW v266）

- **工作项动态评论**：@ 候选列表由输入框内的绝对定位改为挂在 `body` 上的 fixed 浮层（`.mention-pop`），抽屉 `.drawer-body` 的 `overflow-y:auto` 不再把长列表裁掉；按输入框上方在滚动容器内的可见空间自动上下翻转，超出视口时自动收窄并限高，不遮挡抽屉标题与 tab。
- **组件复用**：抽出 `js/core/mention-picker.js`，`task-drawer.js` 内约 190 行私有实现（DOM 渲染、键盘导航、IME 组合、请求去重、已选集合）全部收敛到组件；对外口径不变，仍提交结构化 `mentionUserIds`，Ctrl/⌘+Enter 发送不受键盘拦截影响。
- **文档评论接入**：文档编辑页评论框与文档阅读侧栏评论框共用同一组件，候选走 `GET /api/req-docs/{docId}/mention-candidates`；切换文档、关闭编辑器、新建文档时重置候选与已选，避免跨文档串用。
- **范围**：只覆盖评论输入框；文档正文输入 @ 不弹候选，需求池详情未新增评论框（与确认口径一致），后端通知与解析逻辑无改动。
- **验证**：仅前端改动，无 Java / SQL 变更；`node --check`（三个模块）与 `check-assets`（SW v266、113 条目 / 103 引用 / 86 模块）通过。无头 Chrome 实测三处入口：浮层均在视口内且不遮挡输入框与抽屉头部（工作项浮层 260–500，抽屉头 0–65、tab 65–106），点击候选插入「@张伟」，无控制台报错。
- **未覆盖**：移动端抽屉未单独实测，浮层按视口宽度自适应（最窄 260px），代码路径一致但未截图确认。

## 2026-11-16 · 文档保存与发布引导（SW v265）

- **保存 ≠ 发布**：保存草稿后提示「已保存为草稿 · 项目成员暂不可见」，提示条带「发布」动作（8 秒，不打断写作）；已发布文档保存仍提示「文档已保存」。自动保存的本地草稿恢复不触发提示。
- **发布入口与状态**：发布按钮从工具栏中部的 ghost 组移到「保存」左侧（soft 底），已发布后换成绿色「已发布」徽标，不再常驻「收回发布」；收回发布收进「更多」菜单。收回报文沿用原口径（文档转草稿、原分享链接失效）。只读（查看者 / 非负责人锁定）不显示发布与收回发布入口。
- **保存状态文案**：草稿文档的保存状态带「· 草稿」后缀，脏状态下仍显示「有未保存的修改」。
- **关闭兜底**：关闭编辑器时，有未保存修改弹三选一（不保存 / 存为草稿并关闭 / 发布并关闭）；文档已保存但仍是草稿时弹「这篇文档仍是草稿」（留在草稿 / 发布并关闭）。已发布文档的保存并关闭行为不变，按钮文案按状态切换。
- **验证**：仅前端改动，无 Java / SQL 变更，未重跑 `mvn test`；`node --check`（复制为 .mjs）与 `check-assets`（SW v265、112 条目 / 102 引用 / 85 模块）通过，静态预览稿重新生成（4687 KB）。本地 8081 实测：草稿态显示「· 草稿」与发布按钮；发布 → 徽标 / 收回入口切换；收回 → 恢复草稿；保存后提示带「发布」且点击可发布；未保存弹窗三选一对草稿与已发布文档文案正确；「留在草稿 / 发布并关闭」均按预期关闭并更新列表徽标。
- **未覆盖**：只读账号（非负责人 / 查看者）下发布入口隐藏未用另一账号实测，仅按代码路径确认。

## 2026-11-16 · 文档导出 Word、成员自助改公司/岗位、用例就地编辑（SW v263）

- **需求文档**（`948a825`）：新建抽屉改为「名称 → 存放位置 → 从哪里开始」三步，模板为独立起点并可维护；Word 导入先预览再落正文，docx 内嵌图片保留；新增 `POST /api/req-docs/export-docx` 由服务端生成真实 .docx（标题层级、表格、列表、内联图片）。导入预览与导出不写库、不触发全空间刷新。
- **成员公司 / 岗位**（`0fa603e`）：非查看者可在个人资料改自己的公司与岗位，空间主 / 管理员仍可改任意成员；个人空间不展示；「职能」统一改称「岗位」。仍只是展示属性，不改变权限。
- **测试用例**（`1681dcb`）：详情抽屉阅读态点字段即改（失焦 / Ctrl+Enter 保存、Esc 还原、失败原位提示），编辑态同结构草稿一次保存；用例侧「项目目录」改称「模块」。
- **验证**：后端 `mvn test` 1426 项 0 失败；`check-assets`（SW v263、112 条目 / 102 引用 / 85 模块 / 54 条 modulepreload）、`check-docs` 通过；静态预览稿重新生成（4645 KB）。无 SQL 变更。

## 2026-11-16 · 首屏加载优化：modulepreload、按需依赖与 SW 缓存优先

- **首屏依赖收窄**：`views/requirements.js`、`views/demands.js`、`views/branches.js`（源码合计约 630KB）移出 `main.js` 的静态 import 图，首屏模块从 60 个降到 54 个。看板卡片的文档标签、分支标签改为模块就绪后补齐；`core/realtime.js` 与日历页的文档跳转同步改为按需 import。
- **modulepreload**：`index.html` 的清单改由 `tools/gen-modulepreload.js` 按 `main.js` 静态 import 图生成，并从 `<body>` 末尾前移到 `<head>`，浏览器在解析首屏 HTML 时就能并行发起模块请求；`check-assets` 新增清单一致性校验（运行 `node tools/gen-modulepreload.js` 重新生成）。
- **Service Worker**：静态资源由网络优先改为 stale-while-revalidate（命中缓存立即返回、后台回源更新），页面导航与运行时可手改的 `config.js` 仍网络优先，发布换版后第一次导航即可拿到新外壳；`CACHE_NAME` 升 v257。
- **换版交接**：缓存优先期间新 HTML 可能配到旧 JS，新 SW 接管页面（`controllerchange`，首次安装除外）时自动刷新；任务抽屉打开、文档正文有未保存修改或弹窗打开时改为提示「新版本已就绪」，手动刷新。操作约束：只要前端文件有改动，发布必须升 `CACHE_NAME`，否则 SW 不更新、会一直用旧缓存。
- **审计修正**：看板/日历的文档跳转失败只保留 `view-loader` 一次提示，去掉重复 toast。
- **报表 / 投入首屏**：`/api/reqs` 与 `/api/manager/reports`、`/api/manager/investment` 改为并行请求，项目下拉在列表返回后补一次渲染，不再串行等待。
- **验证**：`check-assets` 通过（SW v257、112 条目 / 102 引用 / 85 模块 / 54 条 modulepreload），静态预览稿重新生成（4564 KB）；本地 `tools/e2e/smoke.mjs` 20 项全部通过（连跑三次），看板 20 张卡片、20 个文档标签、13 个分支标签正常渲染，控制台无报错；另验证 SW 换版三次：空闲页面自动刷新并切到新缓存版本，抽屉打开时只提示不刷新。
- **待部署回读**：生产环境冷启动耗时需部署后复测。

## 2026-11-16 · 发布记录：SW v257（`e60d7f1`）

- **发布内容**：首屏加载优化（按需依赖、modulepreload、SW 缓存优先与换版刷新、报表 / 投入并行）；项目模板预置模块改为写入项目目录树；文档同步模块目录树、文档归属与分支生命周期口径。
- **本地门禁**：后端 `mvn test`（JDK 8）1416 项，0 失败 / 0 错误 / 0 跳过；`check-assets`（SW v257、112 条目 / 102 引用 / 85 模块 / 54 条 modulepreload）、`check-docs`、`check_baseline_drift`（46 个增量脚本收敛）通过；静态预览稿重新生成（4564 KB）；`tools/e2e/smoke.mjs` 20 项全部通过。
- **发布**：2026-11-16 07:28:41 `deploy.sh` 判定 jar=发布、前端=发布、db=跳过（无 SQL，库保持 75 表）；jar 59M、SHA256 前 16 `2c6fab67e5f15709`，前端 19M / 203 文件、SHA256 前 16 `26c229aabbc9b171`；回退 checkpoint `checkpoint-20261115T232836-1794785316632337000-09ef7c73e0db07fd0c148246d2f174fe`。
- **回读**：入口 200、`/api/health` 返回 `db=up`、线上 SW 为 `hourglass-shell-v257`；`index.html`（含 54 条 modulepreload）、`js/main.js`、`js/views/board.js`、`sw.js` 的 SHA256 与本地一致；管理员登录正常、启动后日志 0 ERROR、JDBC 与库均为 `hourglass`、`AI_CRYPTO_KEY` 已配置。浏览器回读看板 20 卡片 / 20 文档标签 / 18 分支标签，报表 5 张图与 4 个筛选下拉正常，控制台无报错。
- **冷启动复测**：禁用缓存重载生产首页 DCL 3.66s、JS 63 个 / 367KB 传输 / 1776KB 解码（优化前 4.6s、69 个 / 754KB / 2.5MB）；仍是 HTTP/1.1 六连接上限下的 54 个首屏模块，后续提 HTTPS + HTTP/2 收益最大。
- **提交**：`e9fa9cd`（首屏优化）、`6f98a95`（模板目录）、`e60d7f1`（文档），origin / gitee 两个 main 均已同步。

## 2026-11-15 · 发布记录：SW v256（`e46faf2`）

- **发布内容**：用例列表信息架构（左栏分组 + 目录弹层）、用例 Excel 导入导出、投入结构正名与职能维度及下钻、版本阶段工时双口径、发布计划 / 版本 / 里程碑三处清单搜索分组筛选放大、指标口径提示第三批、文档选区扩写、表单控件统一；无 SQL 变更，库保持 75 表。
- **本地门禁**：后端 `mvn test`（JDK 8）1415 项，0 失败 / 0 错误 / 0 跳过；`check-assets`（SW v256、112 条目 / 102 引用 / 85 模块）、`check-docs`、`check_baseline_drift`（46 个增量脚本收敛）通过；静态预览稿重新生成（4560 KB）。
- **发布**：2026-11-15 23:35 `deploy.sh` 判定 jar=发布、前端=发布、db=跳过；jar 59M、SHA256 前 16 `716587c6c19817ef`，前端 19M / 203 文件、SHA256 前 16 `bc9486b42b8eb95f`；旧版本完整回退 checkpoint `checkpoint-20261115T153524-1794756924917231000-7af881cb19e608307e7e4867b976d913`。
- **回读**：`http://43.156.155.204/hourglass/` 返回 200，`/api/health` 返回 `db=up`，SW 为 `hourglass-shell-v256`；健康检查、线上 jar 哈希、前端逐文件哈希与管理员登录均通过，本次启动后日志无 ERROR；JDBC 实际库与配置均为 `hourglass`，`AI_CRYPTO_KEY` 已配置。
- **过程说明**：首次打包误用默认新版 JDK，Lombok 失效导致编译报「找不到符号」，部署在本地构建阶段中止（服务器未受影响）；改用 JDK 8 后重跑成功。

## 2026-11-15 · 投入结构：拆分正名为测试窗口内 / 外，新增「职能」维度

- **正名**：产品里原先把「测试窗口内」以外的计时统称「开发」，需求评审、方案设计、联调、运维、项目管理都被算进了开发工时。现在统一改称「测试窗口外 / 测试窗口内」，涉及投入结构（KPI、维度表、透视表、导出与口径弹层）、项目驾驶舱（实际投入副标题、模块表两列、下钻表）、版本页阶段工时汇总（KPI、拆分条、透视表、下钻）、版本详情工时分布与计时窗口分组、工作项抽屉口径、AI 总结提示词与事实文案。阶段分组时两行本身就是窗口外 / 内，透视表不再重复这两列。
- **职能维度**：投入结构与 AI 事实新增按「职能」拆分，取空间成员岗位（产品经理、运营、运维负责人等），没填岗位时回落到项目角色，再缺省归入「未设岗位」；与「角色」维度（项目内角色）分开，同一个人只归一处。
- **下钻入口**：投入结构「去重人力」卡片点开成员清单（行可再下钻成员工作项），趋势柱按月点开该月投入明细；空月点击给出提示，不打开空弹层；两处均支持键盘 Enter。
- **版式**：1440 六列 KPI 的说明文字原被省略号截断，改为换行完整显示。
- **验证**：后端 `ManagerServiceTest` 35 项、`AiInvestmentServiceTest` 8 项；`tools/e2e/investment-drill.mjs` 44 项、`tools/e2e/investment-rename-surfaces.mjs` 17 项全部通过，截图在 `docs/audit/prototypes/investment-drill-2026-11-15/impl/`。
- **静态预览稿**：本批不单独重生成——工作区还有其他未提交的前端批次，直接生成会一并卷进产物。

## 2026-11-15 · 三处清单补搜索与筛选

- **版本「管理工作项」**：复用发布计划的清单工具栏——状态、勾选范围（全部 / 已选 / 未选）、分组（不分组 / 按状态 / 按负责人）与放大。分组头吸顶并显示「已选 x / y」，可整组全选：勾上只作用于筛选可见行，取消作用于整组。
- **里程碑「关联工作项」**：新增搜索、状态、勾选范围与计数。只隐藏行、不重建列表，勾选值、日期联动与「至少 1 项」判定仍读同一批输入框。
- **跨项目「计划包含的版本」**：新增搜索（版本名或项目名；项目名命中就列出该项目全部版本），显示「显示 x / 共 y 个版本」，没有匹配项的项目组隐藏。当前版本始终留在列表里，固定勾选不变。
- **实现口径**：三处筛选都只改行的可见性，不搬动勾选状态；版本搜索重绘后恢复输入焦点与光标位置。
- **离线壳**：`CACHE_NAME` 升 v256；静态预览稿已重新生成。

## 2026-11-15 · 版本页「阶段工时汇总」：占比改为双口径常显

- **去掉切换**：原来的「按实际 / 按预估」只改一个百分号列的分母，列表行序仍按实际排，切到预估后容易读错；改为同时给出「实际占比」「预估占比」两列，行序固定按实际降序。
- **分母口径**：实际占比以版本累计实际为分母，预估占比以版本累计预估为分母，两者不可互相比大小；口径说明补上这句，合计行两列各自 100%（没有工时或预估时显示 —）。
- **阶段维度**：预估全部计入开发行、测试行预估恒为 0，阶段表只保留实际占比一列，避免出现「开发 100% / 测试 0%」这类无信息列。
- **需求名兜底**：需求 id 有关联但取不到时不再并入「未关联需求」（多行同名会让分组看起来重复），改为「需求已删除（id 前 6 位）」；需求还没加载完显示「需求信息未加载」，并且不再渲染指向已删需求的跳转按钮。
- **离线壳**：`CACHE_NAME` 升 v255；静态预览稿本批不单独重生成——工作区还有其他未提交的前端批次，直接跑 `tools/preview/gen-preview.js` 会把它们一并卷进产物，等那批提交后一起生成。

## 2026-11-15 · 发布计划工作项清单：分组、范围筛选与放大

- **分组**：计划与实际共用的工作项清单新增分组下拉——按版本（默认，计划包含多个版本时才出现）、按状态、按负责人、不分组；只包含一个版本时自动退化为不分组，再加版本会恢复。
- **分组头**：吸顶显示在清单滚动区顶部，可折叠；显示「已选 x / y」（按当前筛选可见项统计），并带整组全选——勾上只作用于可见行，取消作用于全组，与「全选可见 / 清空」同一口径。
- **范围筛选**：新增「全部 / 已选 / 未选」，与搜索、状态筛选叠加；空分组自动隐藏，勾选后按当前筛选即时重排。
- **放大**：工具栏「放大」把同一份清单改成视口内大浮层（桌面 96vw × 78dvh 居中，移动端全屏），点「收起」、点浮层以外空白或按 Esc 退出；勾选不会因放大而丢失。压暗用浮层自身的外阴影，不铺盖层——盖层会压在浮层背景之上，行区域会透出灰底。
- **实现约束**：放大只改定位，DOM 仍留在发布表单内，`checks()` 读回与事件委托不变。
- **离线壳**：`CACHE_NAME` 升 v254；静态预览稿已重新生成。

## 2026-11-15 · 表单控件统一：裸输入框不再退回原生外观

- **根因**：`.field` 内输入框按 `type` 逐个列举，裸 `<input>`（如发布计划「新建 / 修改理由」）不在名单里，退回浏览器原生直角深色边框。
- **改法**：改为排除法覆盖 `.field` 内除复选 / 单选 / 滑块 / 取色 / 文件 / 按钮之外的输入；`.input` / `.textarea` / `.select` 补 hover / focus / disabled / placeholder，与字段控件同一套外观。
- **同类修复**：里程碑新建与达成 / 撤销 / 改期 / 取消表单原来用的 `.inp` 没有任何样式，改用 `.input` / `.textarea`；发布检查「未按计划发布的原因」文本域补 `.textarea`。
- **离线壳**：`CACHE_NAME` 升 v252；静态预览稿已重新生成。

## 2026-11-15 · 文档选区 AI 支持扩写

- **新动作 expand**：选中正文后的工具条新增「扩写」，与改写 / 缩写 / 解释并列；`POST /api/ai/reqdoc/{id}/selection` 的动作白名单加入 `expand`（DTO 校验与服务层归一同步）。
- **不编事实**：提示词只允许展开原文已经表达或直接隐含的信息——补全省略的主语、条件和衔接；功能、数字、日期、接口名、字段名、版本号与承诺不得新增，术语沿用原文；篇幅不超过原文 2 倍。
- **待确认假设**：需要补充但原文没有依据的内容放进 `assumptions` 单列展示（每条 40 字、最多 4 条），复用响应的 `notes` 字段；点「替换」只写回正文，假设不落文档。
- **容错**：模型不按 JSON 返回时降级为纯文本建议，仍可复制或替换；结果为空时报 502 提示重试。
- **前端**：选区卡片标题为「扩写建议」，建议块下方增加「待确认假设（不会写回正文）」；加载文案为「正在扩写这段文字…」。
- **离线壳**：前端改动随同批升到 `CACHE_NAME` v252（与同批其它前端改动共用一个版本号）；静态预览稿已包含扩写按钮。
- **用户手册**：8.3 从「两项 AI 能力」改为三项并补选区处理说明，15.2 增「AI 选区处理」；三份副本同步。

**验证记录（本地）**

- `AiSelectionServiceTest`：新增 `expand` 归一断言与 `textList` 清洗 / 截断 / 条数上限断言；原有剥壳、字数、码点截断用例保持通过。

**残留（如实登记）**

- 当前环境没有可用 AI 额度（账号 AI 总开关均关闭、平台共享未启用、两条空间共享配置缺 Key），真实模型调用与扩写质量未验证；配置额度后需补一次真实 E2E。
- 流式输出未做，扩写仍是一次性返回。

## 2026-11-15 · 分组权限收口：非创建人改删返回 403

- **前端守卫**：`deleteCaseSet` 补「项目只读 / 不是创建人」两处判断。此前只靠按钮不渲染，脚本或残留浮层仍能把删除请求发出去，只有服务端拦。
- **后端状态码**：`CaseSetService.assertManage` 对 `members` / `personal` 分组的非创建人改、删、加移成员由 400 改为 403；不可见仍是 404，团队分组收窄为成员 / 个人仍是 400（参数组合校验，不是权限拒绝）。
- **接口契约**：自定义分组段落补错误码口径（404 不可见 / 403 非创建人 / 400 参数与非权限类原因）。
- **E2E 口径**：`case-query-api` K 段把名单外成员的改分组断言改为 403，并补一条删除 403 探针；A/B/C 段跟上 `24ad84f` 起「新建项目预置『其他』目录」与同级重名返回 409 的口径——这三段在 HEAD 上本就会失败，与本次改动无关。
- **离线壳**：`CACHE_NAME` 升 v253。

**验证记录（本地）**

- `case-query-api`：11 组 430 断言全过（临时 JVM 8105：`/tmp/hg-cc` 覆盖新类 + `backend/target/classes` + 运行中验证 JVM 的依赖清单，未重启 8095 验证 JVM，也未碰产品进程）。
- 前端两套：`case-organize` 167 / 0，`case-directory` 59 / 0（只读 3 次越权探针仍为 403）。
- 清理：本次 `case-query-api` 产生的 4 个「用例查询验证-」临时空间按脚本说明先清 `version_log` 再调 `DELETE /api/workspaces`，复核空间与日志行均为 0。

## 2026-11-15 · 用例列表信息架构：左栏只放自定义分组，目录筛选上移到筛选条

- **左栏收敛**：左侧面板只保留自定义分组（搜索、新建、层级、可见范围、子分组开关），目录不再占左侧空间；宽度与「分组 / 总数」口径不变。
- **目录上移**：模块目录的筛选入口放进筛选条「目录」按钮，点开弹层做筛选与维护——搜索、新建顶级 / 子目录、改名、删除、拖拽调层级与同级排序、「显示子目录用例」开关都在弹层里，逻辑与数据仍走 `/api/test-modules`，不新增接口。
- **入口文案**：按钮只显示所选目录的叶子名（如「目录：支付下单」），完整路径放在 title；原先按全路径截断会把目录名本身截掉。
- **筛选条让位**：目录入口占进单行筛选卡后，宽屏把「执行人 / 优先级」收起态的候选数去掉（下拉选项里仍带计数，统计条「全部 N」不重复显示），并收紧宽屏下的 chip 内边距与控件间距；搜索框最小宽度由 130 提到 170，可读宽度 1240 → 1440 为 97 → 121px，不再被压到只剩图标。
- **筛选反馈**：点左栏分组是静默筛选（不弹提示、不改分组展示维度），计数行补一句「只看分组「X」」/「未加入任何分组」，截图与录屏能看出范围从哪来。
- **全部项目**：切到全部项目时目录入口与左栏分组一起收起，分组维度固定为展示口径的「按项目」且不可改；切回单项目后恢复。
- **离线壳**：`CACHE_NAME` 升 v250（SHELL 清单不变）。
- **用户手册**：`docs/用户使用手册.md` 与两份前端副本同步改写「目录」与「拖拽归类」两条。

**验证记录（本地）**

- `tools/e2e/case-organize.mjs`：167 项全过（新增全部项目下入口收起 / 维度锁定的断言），覆盖 1440 / 900 / 390 三档截图。
- `tools/e2e/case-directory.mjs`：59 项全过（A 段改为筛选条入口 + 弹层内维护，D 段改为勾选批量改目录）。
- 补「只看分组」计数行后复跑两套：organize 167 / 0，directory 59 / 0，控制台与网络无报错；按原型 v4 三张截图（默认 / 选中分组 / 目录弹层）逐项对照，差异见下方残留与「与原型 v4 的差异」。
- 截图产出在 `docs/audit/prototypes/testcase-query-2026-11-14/impl` 与 `docs/audit/prototypes/case-directory-2026-11-15/shots`。

**残留（如实登记）**

- 弹层随点击外部收起，用例行拖到目录节点的路径不再可用；改目录归属走「按目录分组 → 拖到段头」或勾选批量改目录。手册已同步说明。
- 演示数据里 16 条用例的 `module_id` 指向不存在的目录节点、导致各目录计数为 0 的问题当前已不复现：实测目录计数为 支付下单 4 / 退款 4 / 渠道网关 4 / 对账 4 / 风控 0 / 未归类 0，本轮未改产品与数据。
- 900px 下筛选卡折成两行（统计条一行、筛选控件一行），与 1240 以上单行不同；两行时搜索框仍有 170px 以上，未再改动布局。

**与原型 v4（`docs/audit/prototypes/testcase-list-v4-2026-11-15`）的差异（如实登记）**

- 目录弹层：原型首行叫「全部目录」且带勾选，实现沿用既有「全部用例」+ 行内计数；原型用「含子目录」复选框，实现是「显示子目录用例」开关加单归属说明；原型弹层内没有新建入口，实现的弹层带「新建」与行悬停的改名 / 删除 / 拖拽（维护不再另开页面）。
- 左栏分组：原型按「我的分组 / 动态分组·只读」两段，实现按可见范围分「团队共享 / 指定成员可见 / 仅自己可见」三个桶，动态分组打行内「动态」标签——沿用 11-14 批次的可见范围口径，未改为原型的分段方式。
- 筛选条：原型把项目、状态也放进筛选条，实现里项目在页头、状态走统计条 chip（点 chip 即筛状态），筛选条放目录 / 执行人 / 优先级 / 未关闭缺陷 / 视图；搜索框原型是「标题、编号或需求」，实现是「搜索本项目用例」+ 范围下拉。
- 分组展示：原型是「分组展示 按状态」下拉 + 一段说明文字，实现是工具条「分组」按钮（浮层选维度）+ 排序 / 每页；说明文字落在左栏底部与选中分组时的计数行。
- 列表形态：原型是表格（编号 / 标题 / 目录 / 分组 / 优先级 / 状态 / 负责人），实现沿用卡片行（执行结果、需求 / 工作项、步骤、数据账号、执行人时间、缺陷都在行内）——既有产品形态，本批未改成表格。
- 选中分组时：实现在列表顶部多一张分组摘要卡（可见范围、收录规则、动态分组的只读警告），原型没有这张卡。

## 2026-11-15 · 测试用例导入导出支持 Excel（.xlsx / .xls）

- **导出**：新增 `GET /api/test-cases/export.xlsx`，范围与 CSV 一致（当前筛选 / 所选 / 项目全部，含未加载行，上限 2000 条）。表头品牌蓝底白字、列宽按内容设定、长文本自动换行并按行数估高、冻结编号与标题列及表头、全表筛选、横向 A4 打印并重复表头；优先级 P0–P3 与最近执行结果用浅底色区分。前 8 列可回导，后 4 列为只读执行信息（最近结果 / 执行人 / 执行时间 / 最近备注）。工作表名带项目名。
- **模板**：新增 `GET /api/test-cases/template.xlsx`，含示例行、表头批注、优先级 P0–P3 下拉校验与「填写说明」页；导入只读第一个工作表，示例行不影响说明页。CSV 模板与导出保留。
- **导入**：新增 `POST /api/test-cases/import.xlsx`（body 为 base64，8MB 上限），支持 .xlsx / .xls，只读第一个工作表；表头允许放在说明行下方；与 CSV 共用逐行校验、1000 行上限、单行失败不影响其余行与错误明细。「步骤 / 预期」两列按行号配对时保留空预期位，某步没有预期不会把后续预期错配到前一步。
- **前端**：工具栏「导出 CSV / 导入 CSV」改为「导出 / 导入」；导出菜单顶部切换 Excel 与 CSV（默认 Excel，记住上次选择）；导入按扩展名分流，Excel 以 base64 提交。导入模板移到「导入」菜单里（从文件导入 / 下载 Excel 模板 / 下载 CSV 模板），因为它是导入的前置动作，不再挂在导出菜单下。
- **离线壳**：`CACHE_NAME` 升 v249（SHELL 清单不变）。

**验证记录（本地）**

- `TestCaseCsvTest` 11 个用例全过：xlsx 导出表头/列宽/换行/冻结/筛选/品牌色与优先级、状态配色、执行时间格式；xlsx 导入空预期位配对、表头下移识别、只读列回报忽略；`.xls`（BIFF）导入可用；模板双页与下拉校验；导出文件原样回导（编号重排、只读列忽略、步骤配对）。
- 后端全量 `mvn test`（JDK 8，离线）：1411 个测试，0 失败、0 错误。
- 生成样例 `cases.xlsx` / `template.xlsx` 用 openpyxl 回读：表头 `FF2563EB`、P0 `FFFEF3F2`、通过 `FFECFDF3`、失败 `FFFEF3F2`、阻塞 `FFFFFAEB`；列宽 11–43 字符、行高 21–49.5pt、冻结 `C2`、筛选 `A1:L5`、横向 A4 且重复 `$1:$1`；模板下拉 1 处、含「填写说明」页。QuickLook 缩略图目视确认表头与正文配色。
- `node --check` 通过；`check-assets`（SW v249、112 条目 / 102 引用 / 85 模块）与 `check-docs`（三份指南同步）通过。

**残留（如实登记）**

- 本机没有启动后端与数据库，导出/导入接口未在真实项目里点通；结论来自单测、样例文件回读与静态校验。
- 导出菜单与导入选择的浏览器交互未做 E2E，格式切换与下载链路未在浏览器中实际点过。

## 2026-11-15 · 指标口径提示（第三批：工作项列表 / 我的工作统计条 / 版本承诺基线 / 投资报表复查）

- **工作项列表**：「进度」「工时」列头各加一个 `?`。进度写明完成列固定 100%、有检查项时按「已完成检查项 ÷ 检查项总数」派生、否则取工作项记录的进度，并注明勾选检查项不回写记录值、与项目列表按存储进度取均值不是同一口径；工时写明只含已结束计时与手工补录，不含预估和进行中 / 暂停中的计时。标记与排序按钮平级放进 `.th-help-wrap`，并放开列头 overflow，避免被省略号裁掉。
- **我的工作（大屏）统计条**：「共 / 逾期 / 今天到期 / 被阻塞 / 未设截止」与测试队列的「待领取 / 测试中 / 最久等待」各加一个 `?`。写明只统计已载入项（滚动补载后数字会变）、逾期排除已完成与执行结束项、待领取指没有测试负责人、最久等待按最早提测时间计算。对应上一批登记的残留项。
- **版本承诺基线**：四格各带标记——「冻结范围」说明启动时快照且不回写；「基线完成」标 `!`，写明分母是冻结范围、含后来移出的项，新增项既不进分母也不计完成；「启动后新增」说明按当前预估且不改基线完成率；「基线移出」标 `!`，写明预估取冻结时快照、移出项仍占分母。工时分布脚注加 `!`，写清测试 = 提测 → 测试结束窗口内的计时且封顶于实际、开发为其余残值（含联调会议等非编码工作）、模块 / 负责人按当前归属汇总会把历史工时整段挪走、条形按最大项归一而右侧百分比按合计。
- **投资报表复查**：六张 KPI 卡、开发 / 测试构成与投入趋势已有标记，本轮补齐维度表「占比」表头定义（分母随按实际 / 按预估切换、合计恒 100%、最大余数法保证各行相加恰为 100%）。复查中发现维度表数据行用了全局工具类 `.row`，`base.css` 的 `.row{display:flex}` 会把 `<tr>` 变成 flex 容器，表体数字与表头错位（合计行不含该类，所以看起来只有数据行歪）；行类名改为 `.inv-row` 并同步样式。
- **离线壳**：`CACHE_NAME` 升 v247（SHELL 清单不变）。

**验证记录（本地）**

- `caliber-help-unit.cjs` 扩到 39 个登记 key，新增 `list.js` 登记块、10 个 key 与四处接线断言（列表标记与排序按钮平级、统计条标记在提示尾巴、承诺四行 key、工时拆分脚注、占比表头、`.inv-row` 防回归）；其余 7 个前端 VM unit 全过。
- `check-assets`（SW v247、112 条目 / 102 引用 / 85 模块）与 `check-docs` 通过；预览稿已重生成。
- 浏览器夹具（真实 CSS + 真实标记 HTML，1440 宽、视口拉到 3600 高避免截图为空白）：10 个新标记均为 16px、都在包裹层内、无按钮嵌套；列表「进度」列 108px、「工时」列 100px，标记与排序按钮间距 4px 不重叠；占比表头标记未溢出单元格；承诺四格与脚注排版正常。逐个点开 `list.progress / list.work / version.commit.done / version.workSplit / mine.stats / mine.testQueue / share` 及上一批 4 个 key，标题、`!` 行、单层浮层均正确。
- `.inv-row` 修复前后用同一夹具截图对比：修复前数据行数字挤在首列、与表头不对齐；修复后与表头逐列对齐。

**残留（如实登记）**

- 静态预览稿不渲染上述页面，本机也没有可启动的后端，因此未在真实项目里逐页点开；版式与浮层结论来自夹具 + 单测断言。
- 移动端工作项卡片的迷你进度条未加标记：本次范围按「大屏统计条 / 列表列头」处理，窄卡片上再加圆点会挤压标题行；如需覆盖移动端可另议。
- `.inv-row` 属于复查时顺带修掉的显示缺陷，验证靠夹具像素对比与 CSS/JS 断言，没有新增该表的渲染级自动测试。

## 2026-11-15 · 指标口径提示（第二批：版本 / 项目列表 / 成员负载 / 团队视图）

- **版本详情**：概览九宫格里 5 个数字加标记。「已投入工时」写清含未完成工作项、与工作项数同源；「预估工时」写清它是总量、不扣已投入；「剩余预估」标 `!`，写明只累加未完成项的预估原值、**不扣已计工时**，不能理解为「还要再干多久」；「整体偏差」标 `!`，写明只算已完成且有预估的工作项，不能拿卡片上的总实际与总预估相减；「准时完成率」写清分母只含已完成且填了截止日期的工作项。指标格本身是下钻按钮，标记作为兄弟节点放进 `.vd-cell-wrap` 绝对定位，避免按钮嵌套；格下口径说明同步改成同一口径。
- **项目列表**：卡片视图在进度百分比旁、表格视图在「进度」表头各加一个 `?`。口径写明进度 = 全部工作项完成度的平均值（完成按 100、其余按各自进度、未填按 0），不是「完成数 ÷ 总数」，也不按预估工时加权；表头包一层 `.th-help-wrap` 并放开 overflow，标记不会被列头的省略号裁掉。
- **成员负载**：矩阵表头「合计剩余」「总负载」与成员抽屉的「剩余预估」「负载」各加一个 `?`。剩余预估写明按 max(0, 预估 − 已计) 求和、只算未完成，并注明与版本详情「剩余预估」不扣已投入的差异；负载写明分母是剩余工作日 × 8h、无截止日按 5 天且上下限 1–30 天、85% / 100% 状态阈值，以及「本周已计」按计时开始日期换周清零。
- **我的工作 · 团队视图**：完成率与「成员负载」卡标题加标记。完成率写明计划集合 = 区间内完成的 ∪ 截止日落在区间内的（去重），逾期 / 阻塞 / 待处理是当前快照；成员负载写明条形是区间实际计时 ÷ 区间容量（工作日 × 8h），不是按未完成项预估任务量算，阈值 90% / 100%。深色英雄区里的标记改为半透明白底，避免白圆点在蓝底上过亮。
- **公共样式**：新增 `.caliber-label`（标签与标记并排）；`version.css` 增 `.vd-cell-wrap`；`views.css` 增 `.th-help-wrap`；`manager.css` 覆盖抽屉 KPI 标题的 marker 对齐。
- **离线壳**：`sw.js` 的 `CACHE_NAME` 升 v246（SHELL 清单不变，沿用已收录的 `js/lib/caliber-help.js`）。

**验证记录（本地）**

- `caliber-help-unit.cjs` 扩到 29 个登记 key，新增四处页面的登记块、字面量 `caliberMarkHTML` 调用点扫描与接线断言全部通过；其余 7 个前端 VM unit 全过。
- `check-assets`（SW v246、112 条目 / 102 引用 / 85 模块）与 `check-docs` 通过；预览稿已重生成（4483 KB）。
- 用真实 CSS 与真实标记 HTML 做浏览器夹具（1440 宽 / 390 宽）：11 个标记（版本 5、项目卡片 1、项目表头 1、负载表头 2、团队 2）都是 16px 圆点、均在包裹层内、无按钮嵌套，版本九宫格保持 9 列，项目表头 overflow 为 visible，卡片标记紧跟百分比且不换行，`!` 取警示色；逐个点开版本「剩余预估」、项目「进度」、负载「总负载」、团队「成员负载」浮层，标题与警示行正确、宽 460、同一时刻只有一层；390 宽下团队英雄区标记为半透明白底。

**残留（如实登记）**

- 静态预览稿不渲染这四处页面（无对应 mock、预览脚本在本环境未执行到模块注册段），本机也没有可启动的后端（缺 `backend/target/hourglass-server.jar` 与 `mysqladmin`），因此未在真实项目列表 / 版本详情 / 成员负载页里逐个点开截图；上述版式与交互来自夹具 + 单测断言。
- 夹具在 390 宽移动仿真下 `window.innerWidth` 报 ≥476，导致浮层按 460 宽渲染、右侧被屏幕截断；这是夹具环境问题，真实 `UI.openPop` 会把 `left` 夹到 `innerWidth − 宽 − 8`，`openHelp` 的宽度下限/上限已由单测在 320 / 200 宽下断言。
- 任务侧「我的工作」桌面统计条（共 / 逾期 / 今天到期 / 被阻塞 / 未设截止）仍是行内文字计数，未加标记；是否需要另议。

## 2026-11-15 · 指标口径提示（? / ! 浮层）

- **共享模块**：新增 `frontend/js/lib/caliber-help.js`——页面用 `registerHelp()` 登记口径文案，用 `caliberMarkHTML()` 在标签旁渲染 16px 圆形标记（`?` 说明定义，`!` 提示边界），`initCaliberHelp()` 在 document 上统一代理点击并弹出浮层；浮层按锚点半屏位置左右展开、宽度 300–460，点击外部 / Esc 关闭。投资页原有 `?` / `!` 实现迁到该模块，删除 `.inv-mark`、`.inv-help-pop` 与本地 `markHTML/openHelp/helpHTML`，行为不变。
- **项目驾驶舱**：四张 KPI 卡右上角加标记。首卡原「计划周期」与顶部「项目目标」的计划周期同名不同义，改名为「工作项跨度」并标 `!`；「实际投入」写清包含全部状态的已结束计时 + 补记、测试窗口含首尾、开发为非测试窗口残值；「预估工时合计」写清剩余只算未完成；「工时偏差」标 `!`，写明只按已完成工作项计算、不能拿卡片总实际与总预估相减。卡片本身仍是按钮，标记作为兄弟节点绝对定位，避免按钮嵌套。
- **周回顾**：按期率卡片加 `?`，说明分母只含有截止日期的完成项，分母为 0 时的 0% 不代表全部延期；统计卡包一层 `.stat-wrap` 承载标记。
- **任务抽屉**：工时读数条与编辑表单「实际投入」各加 `?`，说明自动计时的时段裁剪、补记不裁剪、与驾驶舱实际投入的合计关系。
- **甘特成员负载**：面板标题旁加 `?`，说明预估按工作日比例分摊到周、实际按计时人归组、每周容量 5×8=40h 及 85% / 100% 阈值、预估与实际各自的统计范围。
- **离线壳**：`sw.js` 的 `CACHE_NAME` 升 v245，SHELL 增 `js/lib/caliber-help.js`。

**验证记录（本地）**

- 新增 `tools/e2e/caliber-help-unit.cjs`：共享模块行为（标记形态与转义、浮层正文、左右对齐与宽度夹取、单例切换、点击代理只绑一次、未登记 key 不弹层）+ 全量接线一致性（19 个登记 key 全覆盖、页面使用到的 key 无遗漏、投资页旧实现已清除、样式与 SW 版本）通过。
- 原有 7 个前端 VM unit 全过；`check-assets`（SW v245、112 条目 / 102 引用 / 85 模块）与 `check-docs` 通过；预览稿已重生成（4476 KB）。
- 用真实浏览器加载真实 `caliber-help.js` 与样式做交互夹具：标记 16px 圆形、绝对定位右上 10px，`!` 用警示色，点击弹出 300px 浮层且文案正确，切换标记只保留一个浮层，外部 pointerdown 与 Esc 均关闭并复位 `aria-expanded`。

**残留（如实登记）**

- 静态预览稿不渲染项目驾驶舱（无 `/api/manager/project` mock、`window.rt` 未定义，且预览脚本在本环境未执行到模块注册段），本机也缺 `backend/target/hourglass-server.jar` 与 `mysqladmin`，因此未能在真实项目页 / 周回顾 / 甘特面板里逐个点开标记截图；上述交互用夹具验证，页面内位置由单测对 DOM 结构断言覆盖。
- 本环境浏览器视口为 0×0（`visibility: hidden`），无法出截图；恢复真实视口后建议补一张四卡标记与浮层的截图。

## 2026-11-15 · 项目目录多级、嵌套分组与手动排序（SQL 100）

- **统一目录**：用例侧栏不再维护独立「模块目录」，直接复用任务 / 需求的项目目录（`category` 树）。`category` 增 `parent_id`（同级同名唯一，名称上限 50），`test_module` 节点沿用原 id 迁入、顶层同名节点合并，用例 `module_id` 与动态分组 `rule_json.moduleId` 一并改写；`test_module` 表保留用于回滚，服务层不再读写。
- **嵌套分组**：`case_set` 增 `parent_id`，子组继承父组可见范围；点父组默认看整棵子树（`setSub=false` 只看直接成员），段头计数按子树去重、路径显示「父组 / 子组」。同级拖拽写 `PUT /api/case-sets/order`。
- **拖拽维护**：目录与分组都支持拖拽改父级 / 同级排序，成环在 `dragover` 与 `drop` 两处拦截；用例拖到目录＝带确认的移动归属，拖到分组＝多归属加入且不改目录；有子目录的目录删除前后端都拦下。手动排序仅在单项目、不分组、无筛选且已加载全量时开放，`PUT /api/test-cases/order` 按全量顺序提交。
- **只读与权限**：只读成员可见目录 / 分组与计数，但没有新建、编辑、删除、拖拽入口；绕过界面直接写由服务端拒绝（3 次 403 越权探针通过）。
- **前端**：侧栏「项目目录 / 分组」两页签与折叠树；`testcases.js` 新增结构拖拽、排序入口与子树计数；样式沿用设计系统，未触碰他人并行文件。
- **数据库**：迁移 `sql/100_case_category_tree.sql`（幂等、只增结构；临时映射表 `hg_case_dir_map_100` 用完即删，基线漂移校验已识别该口径）；基线、`sql/README.md` 与迁移链同步，表数不变（75 张）。SW 升 v243。

**验证记录（本地）**

- 产品 E2E `tools/e2e/case-directory.mjs` 56 项全过（连续两次一致）：目录迁移与层级、嵌套分组继承、子树计数与开关、拖拽移动 / 排序落库刷新、只读 403、无前缀残留；控制台零报错。
- 后端全量 1405/1405（132 个测试类）；前端 7 个 VM unit（含 `demand-schedule-unit`、`task-drawer-lifecycle-unit`、`subtask-sort-unit`）全过；`check-assets`（SW v243、111 条目 / 101 引用 / 84 模块）、`check-docs`、`check-baseline-drift`（46 个增量）全过。

**残留（如实登记）**

- 任务侧「模块」维护仍是平铺表：项目页 / 设置页不传 `parentId`、不展示层级；删除「有子目录的目录」会被后端拦下，层级维护目前只在用例侧栏。
- 动态分组不接受拖入（成员由规则派生）；只读成员能在排序下拉里看到已保存顺序，但没有拖拽把手。

## 2026-11-15 · 文档选区 AI 改写与提为工作项

- **接口**：新增 `POST /api/ai/reqdoc/{id}/selection`（action=`rewrite|shorten|explain`）与 `POST /api/ai/reqdoc/{id}/selection/tasks`（`action=to_task`），只把选中文本与前后文交给模型，返回建议；服务层没有任何写文档的调用，用户点「替换」后由前端写回并走正常保存，历史快照照常留旧版本。
- **约束**：选区 4–3000 字（按码点计数，超出提示分段处理而不截断）、结果上限 6000 字、提工作项最多 5 条；提示词要求数字、接口名、字段名一字不改，不确定处保留原样；每用户 10 分钟 30 次限流；工作项候选复用现有拆分落库路径。
- **前端**：编辑器选区浮层与右侧结果板（与批次内 AI 面板同层、可关闭、页脚固定），改写 / 缩写 / 解释可对比原文后替换，提工作项可勾选生成；未选中文本或未配置 AI 时给出明确提示。

**验证记录（本地）**

- `AiSelectionServiceTest` 8 项（空间级文档先拒后调模型、代码围栏 / 引号清洗、空值与长度边界、未知 action 拒绝、码点计数与截断、任务上限）全过；后端全量 1405/1405。
- 前端 unit、`check-assets`、`check-docs` 通过。

## 2026-11-15 · 文档分类默认可见范围（新建预填）

- **口径**：分类可以保存一份默认可见范围，新建文档时预填，免除每篇重选。默认值只是数据，不参与可见判定、不改已有文档：只在新建且请求没带 `visibility` 时复制一次；显式传 `team` 也以请求为准。没有继承，之后改分类默认、换分类都不会回头改文档档位。
- **后端**：`doc_category` 增加 `visibility` 与 `member_ids`；分类树节点回显 `visibility` / `memberCount` / `memberIds`（名单只回传给对该范围有写权限的人）。新增 `PUT /api/doc-categories/{id}/visibility` 单独改默认档，与新建/改名共用校验：`members` 档 1–50 人、去重、每位必须能看到该范围；非 `members` 档不接受名单。`RequirementDocService.create` 复制默认档与名单时逐人复核项目可见性，失效成员静默剔除，剔除后为空则回退 `team`，避免建出谁都打不开的文档。
- **前端**：分类行显示「默认 N 人 / 默认仅自己」徽标；分类右键新增「默认可见范围…」，弹窗复用 `.cs-vis` / `.cs-who-*` 设计系统，说明「只是新建时的默认值」；新建弹窗选中分类后预选档位与名单，并提示来源分类、带入人数与被剔除人数，仍可逐篇调整；编辑器分类下拉旁提示当前分类默认值，但保存正文不改文档档位。样式与 DOM 由 `requirements.js` 动态注入，未改他人并行编辑的 `index.html` / `views.css`。
- **数据库**：迁移 `sql/101_doc_category_default_visibility.sql`（幂等、只增列、无回填，存量分类默认 `team`）；不建新表，完整基线仍为 75 张表。基线、`sql/README.md` 与迁移链同步；编号与用例目录改造的 `sql/100` 相邻但语义独立，可分别重放。
- **文档**：接口契约新增「文档分类默认可见范围」附录；用户手册三份 §8.4 补分类默认入口与「只影响新建」；管理员指南新增升级段并更新表数口径。
- SW 升 v243。

**验证记录（本地）**

- 后端：新增 `DocCategoryServiceTest` 11 项（创建去重/落库、默认 team、空名单与不可见成员拒绝、非 members 档带名单拒绝、改档权限门禁、落库与动态、改回 team 清名单、改名保留默认、名单仅回传可写者、失效成员拒绝）；`RequirementDocVisibilityScopeTest` 扩 4 项（新建复制默认、显式 team 覆盖、失效成员剔除后回退、编辑不重套默认）共 20 项，均通过。
- 全量单测 1405/1405（132 个测试类）；此前登记过的 4 项 `CategoryServiceTest` 失败随用例目录改造一并修复。
- E2E `tools/e2e/doc-visibility.mjs` 新增 I 段：接口保存默认档 → 树回显人数/名单 → 库落两列 → 分类行「默认 1 人」徽标 → 右键弹窗回显并勾选名单 → 新建弹窗预选「指定成员」且提示写明来源与带入人数 → 界面新建落 `members` 1 人 → 接口不带档位复制默认 → 显式 `team` 覆盖 → 已有文档换分类仍为团队共享；H 段收尾把分类总数纳入回读。全套通过，控制台、网络零报错。
- `check-docs`（三份手册一致、表数 75 口径一致）、`check-assets`（111 SHELL / 101 引用 / 84 模块）通过；新增 3 张截图（分类徽标、默认弹窗、新建预填）。

**残留与边界（如实登记）**

- 无继承：文档移入/移出分类不改已有可见范围；分类默认只在新建那一刻复制。
- 分类默认名单不随成员变动自动维护：失效成员在下次新建时剔除，分类里保存的名单本身不改（避免后台悄悄改用户配置）。
- 存量分类不补默认值，`team` 即升级前的现状，无回填。
- 本批与用例目录改造、文档选区 AI 于同一批次提交并部署；部署后回读见本节顶部发布状态。
- E2E 的演示库项目 ID 已随 2026-11-15 重灌更新为 `Rfgp99z09lmjz0dn94hzv`；其他仍引用旧项目 ID 的本地脚本需按新库同步。

## 2026-11-15 · 交互审计六场景改造（子页/侧板/版式骨架）

- **场景 1 用例详情**：详情从居中弹框改为右侧抽屉，与工作项抽屉同层级、同关闭习惯；筛选与列表位置不丢。
- **场景 2 发布计划**：发布计划工作台从弹框改路由子页 `#/release`，刷新、分享、浏览器返回都落在同一计划；版本页入口与页签同步。
- **场景 3 多层嵌套**：新建工作项/用例等路径此前会出现「抽屉里再套抽屉」，收敛为单层，返回逐级可预期。
- **场景 4 业务表单**：编辑项目、新建文档等 8–11 字段表单从居中弹框改为右侧侧板，列表保持可见、字段按段分组；390 宽度不超视口、无横向滚动。
- **场景 5 样式统一**：新增 `--fs-page-title(-sm)`、`--head-pad-y/x`、`--toolbar-h`、`--tab-h`、`--thead-h`、`--row-h(-lg)`、空态与 `--z-*` 令牌；页头统一为共享骨架（返回按钮、标题、副标题、页签），版本详情、发布计划、文档历史等页面复用。
- **场景 6 查看类**：文档历史从 1080 居中弹框改路由子页 `#/dochistory?doc=&version=&target=&mode=&view=&from=`，版本/视图写进 URL，可刷新、收藏、分享；从阅读态或编辑器进入，返回各自恢复原上下文。AI 拆分/审计/生成用例结果改右侧结果板，页头页脚固定、列表独立滚动，三个面板都补齐 X 关闭。
- 原型与截图归档：`docs/audit/prototypes/before-after-audit-proto-2026-11-15.html` 及同日各场景目录；静态预览稿已重生成。SW 升 v242（仅前端，无 SQL）。

**验证记录（本地）**

- 1440/390 双宽度走查：文档历史阅读入口 → 选版本 → 统一视图 → 刷新完全还原 → 返回阅读态；编辑器入口 → 返回恢复编辑页；AI 结果板满宽、页脚按钮可见。零脚本异常。
- E2E：抽屉嵌套、侧板表单、发布检查、子任务排序、计时关联跳转全部通过；`doc-history-diff-unit` 与 `subtask-sort-unit` 通过；`check-assets`（111 条目 / 101 引用 / 84 模块）与 `check-docs` 通过。

**残留（如实登记）**

- 原型中的 AI「插入文档」未做：现有 AI 产出是工作项、审计结论、测试用例等结构化实体，产品没有把结果写入文档正文的能力。
- 移动端文档历史隐藏左侧版本列表（有意的窄屏取舍），版本仍可在对比栏下拉选择。
- 本地演示库缺 `project_repo` 等表，冒烟与版本详情中的分支用例仍受该环境缺口影响，与本批无关。

## 2026-11-15 · 文档可见范围（照用例分组三档）

- **三档口径**：文档新增文档级可见范围 `team` 团队共享（默认，等同升级前行为）、`members` 指定成员（负责人 + 名单，最多 50 人）、`personal` 仅自己（只有负责人）。只约束已发布文档，草稿仍是负责人 + 空间管理员；空间管理员同样受可见范围约束，不在名单就看不到，与用例分组一致。
- **后端**：`requirement_doc.visibility` + `doc_visibility_member`；列表、全局检索、项目文档计数、需求池关联文档共用 `RequirementDocMapper.visibilityWhere`，详情、评论、历史、任务走 `getVisible` 服务校验，同一口径（NULL visibility 按 team）。新增 `PUT /api/req-docs/{id}/visibility` 单独调档，不碰正文与乐观锁；与编辑路径共用负责人收窄守卫、名单校验（≤50、去重、至少 1 人、每位必须真的能看到项目）。非 team 档撤销公开分享链接，`POST /api/req-docs/{id}/share` 仅 team 档可生成；档位变化写动态流 `可见范围：团队共享 → 指定成员`。编辑器保存正文不带 `memberIds` 时原样沿用旧名单、不复核项目可见性，避免名单成员后来被移出项目反而阻断正文保存。
- **前端**：列表 / 看板卡片 / 阅读树显示「指定 N 人」「仅自己」徽标（团队共享不打扰）；阅读态权限说明展示档位、名单与「调整」入口；调整弹窗三档单选 + 搜索选人 + 收窄二次确认（写明不在名单的成员与空间管理员立即看不到、旧分享链接撤销）；新建文档弹窗可选三档，候选随归属项目切换；非 team 档的分享按钮给出改档位提示。调整弹窗与新建弹窗复用用例分组已提交的 `.cs-vis` / `.cs-who-*` 样式，新增样式与 DOM 由 `requirements.js` 动态注入，未改他人正在编辑的 `index.html` / `views.css` / `testcases.js`。
- **数据库**：迁移 `sql/99_doc_visibility.sql`（幂等，无回填，存量文档默认 team）；删文档 / 删项目 / 删空间与备份覆盖导入都清 `doc_visibility_member`（TaskCascade 已注册）。成员移出空间不清名单行，与用例分组一致。
- **文档**：接口契约新增「文档可见范围」附录并更新 `/api/req-docs` 列表与详情字段；用户手册三份新增 §8.4 可见范围；管理员指南新增升级段。基线改为 75 张表——本批新增 `doc_visibility_member` 与 `requirement_doc.visibility`，同时把此前 `sql/98` 已入库但未同步的 `project_repo`、`dev_branch_alias` 两表口径一并纠到实际值（72 → 75）。
- SW 升 v236。

**验证记录（本地）**

- 产品 E2E `tools/e2e/doc-visibility.mjs` 138 断言全过：A 三档创建 / 发布 / 回显；B 三种徽标与权限说明（含名单姓名与调整入口）；C 非 team 档生成分享被 400 拒绝、team 档可生成；D 团队共享收窄为指定成员（确认框 + 选人 + 库里名单 1 条、分享行清零）；E 新建弹窗三档、候选搜索、空态、勾选落库，并断言复选框可见且选中态与未选不同；F 五身份（负责人 / 名单内 / 名单外可写 / 空间管理员不在名单 / 项目不可见成员）× 五个入口（列表关键字、详情、评论、历史、任务）矩阵与草稿规则；G 非负责人在 UI 与 API 两个入口收窄均被拒；H 收尾后文档 / 名单 / 分享 / 历史 / 活动行计数回到运行前。控制台、网络、资源零报错（刻意 404 / 400 单独断言），无红色 toast。
- 后端全量 1376/1376（132 个测试类，含新增 `RequirementDocVisibilityScopeTest` 16 项：收窄守卫、名单落库与分享撤销、空名单拒绝、编辑器保存沿用旧名单不复核项目可见性）。
- `check-docs`（三份手册一致、表数量 75 口径一致）、`check-assets`（110 SHELL / 100 引用 / 83 模块）通过；8 张实现截图对照原型，归档为 `docs/audit/prototypes/文档可见范围-impl-*.png`。

**残留与验证方式差异（如实登记）**

- 本地库只执行了 `sql/99`，他人 `sql/98` 未执行：`/api/branches/options`、`/api/branches/board`、`/api/repos` 因缺 `project_repo` / `dev_branch.outcome` 返回 500，E2E 单独归入 KNOWN-GAP，与本批无关，未代跑他人迁移。
- 视觉审计中发现并修复一处本批缺陷：新建弹窗里设计系统的自绘复选框被 `.reqdoc-dlg-field input` 的背景色覆盖，选中态看不见；已按设计系统补回 16px 尺寸与选中填充，并加入 E2E 断言防回归。
- 交付前自查修复一处后端边界：编辑器仅保存正文（请求不带 `memberIds`）时，旧名单被送进 `canView` 复核，名单成员若后来失去项目可见性会 400 阻断保存；改为沿用旧名单时不复核，只有主动提交名单才校验（已补单测）。
- 指定成员候选按「能看见该项目」取，空间管理员只要可见项目也会出现在候选里；是否应排除管理员属产品口径问题，本批按用例分组现状未改。
- 本批已随 `7b9b8ce` 于 2026-11-15 13:41 部署（含 `sql/99`，库 72 → 75 表）。

## 2026-11-15 · 计时明细项目归属可点跳转（派生口径）

- **派生口径**：`time_log` 本身没有项目列，计时的项目归属跟随工作项所属项目（`task.req_id`）。改归属就是改工作项的项目（抽屉已有入口），补记弹窗不新增编辑控件、不加数据库列。
- **后端**：`ReviewHourLog` 增 `reqId`；`TimeLogMapper.selectReviewHourLogs` 复用既有 join 选 `r.id AS req_id`；`ManagerService.weekLogRow` 仅在项目名解析成功时带 `reqId`。三端点（`/api/review/hour-logs`、`/api/stats/hour-logs`、`/api/manager/workload` 的 weekLogs/lastWeekLogs）行内 `reqId` 与 `reqName` 同源：项目缺失时两者皆空。
- **前端**：周回顾 / 投入分析计时明细与成员负载计时下钻的「项目」列改为可点 chip（`assocLinkHTML`），空值回落纯文本「未归类」；成员「项目分布」行保持纯下钻入口、不放 chip。补记弹窗首行新增「计入项目」：有归属显示可跳 chip + 「跟随工作项所属项目；如需调整请修改工作项的项目」，未归属显示「未归类」+ 报表口径说明。
- **跳转语义**：点 chip 关闭全部浮层落项目视图（复用 `assocJump`，不新增权限守卫）；只读成员可跳不可补记，补记入口仍由既有守卫提示「只有查看权限」。行点击仍开工作项抽屉，不误跳。
- **文档**：接口契约 §34.2 行结构补 `reqId` 与同源口径；三份用户手册同步（成员负载下钻段「项目」列可点、§18.7 补记「计入项目」只展示与跳转）。
- 无数据库变更；SW 升 v235（多会话共用字段，提交前以最大值为准）。

**验证记录（本地）**

- 原型先行：`docs/audit/prototypes/time-req-jump-proto-2026-11-15.html` + `tools/e2e/time-req-jump-proto.mjs` 38 断言全过、12 张原型截图。
- 产品 E2E `tools/e2e/time-req-jump.mjs` 53 断言全过：A 三端点 reqId 契约并与空间项目列表对账；B/C 桌面 chip 结构 / aria / 悬停实线 / 点击关浮层落项目 / 行点击不误跳 / 键盘 Enter 与焦点环；D 成员负载计时层→项目分布（无 chip）→工作项层 chip 跳转；E 补记派生展示（非编辑控件、取消不写库）；F 只读可跳不可补记；G 390 浮层不超视口 + 表格横滚 + 触摸跳转。控制台 / 网络 / 资源零报错、无红色 toast；10 张截图对照原型审计。
- 后端全量 1252/1252（`ManagerServiceTest` 34/34，含 3 条 reqId 新断言）；`check-assets`（110 SHELL / 100 引用 / 83 模块）、`check-docs`（三份手册一致）、基线漂移校验通过。
- 可逆样本：运行前直接 SQL 把样本任务 `req_id` 置 NULL 制造「未归类」计时（不产生应用日志），收尾还原并回读确认。

**残留与验证方式差异（如实登记）**

- headless 在 mobile emulation 下不送原始输入，G 段用页内合成 `PointerEvent(pointerType=touch)` 驱动产品监听，属验证方式差异。
- 表单登录会触发 Chrome「保存密码」气泡，headless 下它抢占浏览器级输入焦点、整页吞掉原始鼠标 / 键盘（`el.click()` 仍有效，极易误判成产品缺陷）。本套件在一次性 profile 里关闭密码管理器保留真实登录表单路径，并在 F 段先断言 hover 可达再点；该加固只改本套件，其他 E2E 套件未动。
- 验证副本移置他人 3 个在改测试类（`AttachmentServiceTest` / `BackupImportBatchTest` / `RequirementDocCommentServiceTest`，存 `/tmp/hg-drift-tests-b3/`），1252 不含其约 89 项；他人工作区全量口径见其批次条目。
- 截图取景差异：明细为 97 行长表、定位 chip 后滚到中段故表头不在画面；演示库通知卡片遮挡浮层右缘；窄屏成员列按字换行、项目列需横滚才可见（既有表格窄屏行为，本批未改列结构）。补记 chip 默认深色点线与全站 assoc-link 一致，原型截图中的蓝色实线为 hover/focus 残留态。

## 2026-11-15 · 用例模块目录取消 3 级限制

- **层级不限**：模块目录不再卡 3 级，与文档分类同口径——只禁止成环（挂到自己或自己的子孙下）。新建子目录、换父节点都不再校验层级上限，任一节点都能继续往下建；删除规则不变（仍有子目录或用例时拒绝）。
- **按目录排序**：`sort=module` 原来靠 node/父/祖父三层 join 拼顺序，改为 `WITH RECURSIVE` 生成「逐级零填充 sort_order」路径后按路径排序，任意深度仍是目录 DFS 顺序（父节点自身的用例排在子目录之前，未挂目录的排在末尾）；父节点丢失的孤儿节点按根参与排序，`d < 64` 只防脏数据成环、不是业务上限。依赖 MySQL 8（README 本就要求 MySQL 8）。
- **前端**：缩进改为按 `level` 计算行内 `margin-left`（超过 8 层封顶，悬停 title 仍给全路径），下拉选项全角缩进封顶 6 层；左侧「＋子目录」按钮不再在第 3 级消失；`modulePathOf` / 目录展开与搜索保留祖先链的循环边界由固定 6 改为节点数。文案改为「目录层级不限，只禁止成环」。
- **文档**：用户手册三处（§模块字典说明、§测试执行页说明）、接口契约 `POST/PUT /api/test-modules` 两行、前后端类注释同步；三份手册只改本段，未吸收他人未同步的「子任务排序」段。
- 无数据库变更（无新表、无新列），基线仍 72 表。

**验证记录（本地）**

- `case-query-api` 486 断言 / 11 组全过（新增：第 4 / 5 级可建、深层目录逐级删除、按目录排序时同目录用例连续且与目录 DFS 一致、第 5 级用例紧跟所属第 3 级）；环检测与越权断言保持通过。
- `case-organize` 154/0（新增：第 3 / 4 级建目录、第 4 级 `lv4` 渲染与 42px 缩进、第 4 级仍有「＋子目录」、title 路径 ≥4 段；脚注断言改为「层级不限」）。
- 回归：`filter-batch2` 33、`filter-batch3` 43、`case-batch3` 47 全过；`filter-batch2` 在清理残留视图后连跑两次均全过。排查期间出现过两轮「缺陷 / 分支视图删除后从菜单消失」失败：独立探针（不复用回归脚本）走同一交互，确认框正常打开、`DELETE /api/views/{id}` 返回 200、菜单与服务端列表都移除，产品链路无问题；失败只在「上一轮中断留下了同名视图」的运行里出现，且检查脚本 `purgeViews` 清掉旧视图后不会刷新页面内 `rt.savedViews`，删除动作可能点到刚被清掉的旧 id（404 后菜单按断言口径仍含同名项）。属验证脚本的时序脆弱点，未改产品代码；已人工清理残留数据，失败不再复现，竞态本身未做脚本加固。
- 手工核对：递归 CTE 用 6 级临时目录链验证路径 `000001/…/000001`，脚本内插入后立即删除、零残留。

## 2026-11-15 · 基线并入文档分类（72 表）

- 基线 `sql/baseline/01_schema_full.sql` 并入 `sql/94_doc_category.sql`：新增 `doc_category` 表，`requirement_doc` 增 `category_id` / `idx_doc_category` 并把 `req_id` 放宽为可空（空间级文档）。表数 71→72，`tools/check_baseline_drift.py` 由 3 项漂移转为通过，全新建库不再需要补跑 94。
- 表数量口径同步为 72：README / README.en / `sql/README.md` / 接口契约 / 管理员指南（docs 与 frontend 两份）/ 项目介绍（两份），`tools/check-docs.py` 通过。
- 跨批次收尾：`req_doc_comment.task_id`（评论转工作项）在任务彻底删除时只解除引用、保留评论，登记进 `TaskCascade` 快照并补 `clearTaskRefsByTaskIds`；同步修正测试构造器与文档编辑门控口径，后端全量 1341 项单测恢复通过。

## 2026-11-15 · 检查项（子任务）排序持久化

- **排序落库**：`subtask` 增 `sort_order`（任务内从 0 起），清单按 `sort_order, id` 读取，新增追加末尾（空清单从 0 起）。`sql/97_subtask_sort_order.sql` 幂等、只增列，按各任务现有 id 序一次性回填，存量清单顺序不变；基线同步，表数不变（71 张）。
- **重排接口**：`POST /api/tasks/{id}/subtasks/reorder` 只接受当前清单的全排列，漏项 / 重复 / 跨任务 id 一律 400；只读项目 403、回收站任务 404；顺序未变（含空清单）不写库也不留痕；有变更写一条「调整检查项顺序」动态。
- **抽屉交互**：执行页检查清单每行一个把手，拖拽或聚焦后 ↑/↓ 重排，乐观更新、失败只还原顺序并提示（勾选与标题以最新缓存为准）；概览读态清单同序；只读无把手、勾选与添加禁用；清单上方给排序提示、窄屏隐藏；备份导入导出保留顺序（旧备份缺列按 0 兜底）。
- 验证：后端新增 13 项单测通过（全量 1252 项中 6 项失败为他人未提交改动所致，与改前基线一致）；前端 VM 回归 5 项通过；E2E 89 项断言全过（含 403/400 拒绝探针 4 次、控制台与网络零报错），14 张截图对照原型审计；`check-assets`、`check-docs`、基线漂移校验通过（漂移仅他人 sql/94 的 3 项）。
- 文档：接口契约 §16、三份用户手册 §5.6、管理员指南升级步骤（先 97 后换 jar）同步；SW 升 v233（多会话共用字段，提交前以最大值为准）。
- 残留：窄屏触摸 E2E 用页面内合成 PointerEvent(touch) 驱动产品监听（headless 在 mobile emulation 下不送原始输入），登记为验证方式差异；只读保留禁用添加框（原型为隐藏）、触摸落点不抢焦点（键盘路径才显示焦点环），为有意偏差；演示种子中两条检查项同名，属存量数据。

## 2026-11-14 · 用例动态分组、指定成员可见与分组进证据（未提交未发布）

- **动态分组（规则自动收录）**：分组新增 `kind=dynamic`，成员由保存的筛选规则派生——执行结果 / 优先级 / 模块目录（含子目录）/ 主需求 / 最近执行人 / 关键词（可选含步骤与前置）/ 只看有缺陷 / 回归口径，白名单字段、不新造查询语言。读取分组列表、分段与证据前自愈刷新成员：新命中的用例自动进入、不再命中的自动移出，无定时任务。规则按**创建人**的可见范围计算；空规则、非法枚举或命中超 2000 条拒绝保存。
- **一键回归集**：规则面板提供「一键回归集」，谓词为最近一次执行失败 / 阻塞，或挂着未关闭缺陷；与其他条件 AND 生效。动态分组成员不能手工增删、不能作为拖拽放置目标；改回手工挑选时保留当前成员。
- **指定成员可见**：可见范围补 `members` 档——创建人 + 名单内成员可见可用（名单 ≤50 人，创建人始终可见、不占名额），名单外看不到也不能按它筛选；成员候选只列有项目可见权限的人。团队共享收窄为 members / personal 需创建人操作。
- **分组进交付说明与发布证据**：仅**团队共享**分组进证据——交付说明「质量与验证」段与发布检查证据带同一份汇总（条数 + 通过 / 失败 / 阻塞 / 跳过 / 未执行分布，标明动态收录或手工挑选）。分组间成员可重叠、条数不能相加当总数；汇总只作呈现，**不改变发布阻断判定**，发布必测仍由测试计划口径决定。
- **圈选顺手存动态分组**：按筛选圈选入计划弹框新增「同时保存为动态分组」，把当前筛选存成团队共享动态分组。它是计划加入成功后的第二次调用，**不在同一事务**：建组失败不回滚已入计划的用例，只在提示里写明原因。勾选模式、范围叠加分组条件、取消勾选过个别用例、无筛选条件或命中超 2000 条时置灰并写明原因。
- **1440 筛选条单行化 + 统计即筛选**：执行结果统计卡与结果筛选合并为一条可点计数（全部 / 通过 / 失败 / 阻塞 / 跳过 / 未执行），点计数即筛选、再点「全部」或「清空筛选」回全量；计数始终全项目口径、不随当前筛选变化。宽屏统计与筛选各占一行且筛选条不折行，窄屏收进「筛选」面板；覆盖矩阵 / 测试计划 / 测试报告模式不显示这两行。
- **修复**：圈选弹框「存成动态分组」容器原来只置灰不取消隐藏，入口永远看不见；统计条与页头重复报总数；390px 下分组弹框盾牌脚注的加粗词被 flex 挤成竖排单字（脚注文本包进单个 span）。
- 数据库：`sql/96_case_set_dynamic_members.sql`（幂等；`case_set.kind` / `rule_json`、`visibility` 注释补 members、新增 `case_set_member`），**无回填**：存量分组仍为手工挑选、可见范围不变。完整基线同步为 71 张表。
- 文档：用户手册 §9.1 / §11.7、接口契约 §4–§7、管理员指南升级步骤（先 96 后换 jar）、README / README.en / SQL README / 项目介绍表数量与能力描述同步，三份手册副本一致；`tools/check-docs.py` 在本批次同步后通过（收尾复查因他人改动转为 FAIL，见残留）；预览稿重生成；SW 的 SHELL 补预缓存 `js/lib/people-picker.js`（成员选择复用该模块，漏预缓存离线会白屏），`tools/check-assets.js` 通过（110 条 SHELL / 100 项引用 / 83 个模块）；缓存号是多会话共用字段，本批次曾置 v231→v232，收尾时工作区已被他人推到 v233，提交前以最大值为准。

**验证记录（本地）**

- 接口套件 `case-query-api` 472 断言 / 11 组全过（含动态规则白名单、2000 上限、自愈增删、members 名单校验与越权、团队转个人限制、证据只含 team）。
- 浏览器套件 `case-organize` 149 断言全过（批次 C 专组 H：动态建组 / 回归集 / 成员名单 / 圈选存动态集 / chips 即筛选；900 / 390 窄屏；控制台零报错、网络零 4xx；收尾零残留），固定空间后复跑仍 149 / 0，补 SW 预缓存后再复跑仍 149 / 0。
- 回归全绿：`filter-batch2` 33、`filter-batch3` 43、`delivery-note` 177、`case-batch3` 47、`case-batch4` 59、`case-batch5` 26。此前一轮出现的 4 项失败（缺陷 / 分支视图删除后不消失、视图残留、管理版草稿横幅缺下一步）与 1 项查看者报告超时，在无并发复跑中均不复现：根因是套件共用账号的**持久化空间选择**被其他套件切走、以及并发运行互相留下视图残留；已给 `case-organize` / `case-batch3` 登录后固定回演示空间，非批次 C 代码缺陷。
- 原型对照：`docs/audit/prototypes/testcase-query-2026-11-14/` 的 f-* 原型与 impl/ 实现截图逐张比对，补拍 1440×1800 / 390×1800 整框弹框截图；差异登记见下。

**残留与边界（如实登记）**

- 与原型差异：筛选条无行首「筛选」标签、维度顺序为执行人→优先级→模块、下拉带全量计数、「只看有缺陷」实现为「未关闭缺陷」且不带计数；每页默认 100（原型示例 50）；分组弹框保留「用途说明」选填、底部单按钮「保存分组」（原型为取消+创建分组）；初始成员为单复选框「创建后按当前筛选加入 N 条」（原型为两单选卡片）；成员行带彩色头像与公司·岗位（原型仅岗位）；分组详情头单按钮「编辑分组/编辑规则」、删除在左列表行图标（原型详情头两枚文字按钮）；详情规则行无「按当前筛选加入」主按钮（功能经全选筛选结果→加入分组提供）；动态详情警示条不带当前命中数（条数在标题计数）；圈选为模态弹框（原型整页右栏，批次 A 已定决策）。
- 列表行仍为批次 A 的卡片式多行、批量条未勾选时常显，沿用批次 A 登记口径。
- 跨会话依赖：成员选择复用的 `frontend/js/lib/people-picker.js` 是工作区里他人未提交的新文件（`branches.js` / `phase.js` / `task-drawer.js` / `components.css` 也引用它，HEAD 中不存在），本批次只把它补进 SW 预缓存，未改其内容；单独提交批次 C 会因缺该文件而 import 失败，需与其批次一并提交。
- 跨会话残留：基线已并入他人 sql/94（`doc_category`，全库 72 表，见上方「基线并入文档分类」）；主工作区测试编译仍被他人未提交的测试构造器签名阻塞；收尾复查 `check-docs.py` 报 2 项副本不同步——他人 23:57 改了 `docs/用户使用手册.md` 的子任务「检查清单」拖动排序段（§ 子任务），两份 frontend 副本仍是 23:30 的旧文，本批次未吸收、未回退，待其自行同步（批次 C 的动态分组段在三份副本中一致）；5 个历史临时空间（Smwggzc25yqhy6xze、Smwggzn84g4d3z31r、Smwggzy36478l6fmw、Smwgh4rq71bvd2th4、Smwgjoccxxesjm61c）待用户授权后清理；SW 版本号为多会话共用文件，提交前需再核对最大值。

## 2026-11-14 · 团队共享 AI 配置（未提交未发布）

- **团队 AI**：平台管理员可在「设置 → 通知与集成 → 团队 AI 服务」配厂商、接口地址、模型与 Key，成员默认使用团队额度，不必各自申请 Key。Key 加密保存，接口只回掩码，审计只记改动项。
- **来源选择**：个人设置新增「使用来源」二选一：团队 AI / 我的 API Key；保存后按所选来源解析。页面标明当前实际来源，切换后点保存生效。
- **交互保护**：关闭团队 AI、关闭「允许个人 Key」、更换服务商 / 地址 / 模型在保存前二次确认并说明影响；团队 Key 解不开时状态行变红。
- **来源口径一致**：团队成员页的 `source` 与实际解析一致——团队已启用但缺配置或 Key 解不开时显示「未配置」并给出管理员提示，不会把个人 Key 显示成当前来源；个人卡片在管理员关闭个人 Key 时说明「已保存的 Key 保留，但不再使用」。
- **允许个人 Key 开关**：管理员可关闭成员改用个人 Key；关闭后已保存的个人 Key 保留但不参与解析，重新打开即可恢复。
- **不做静默回落**：团队 AI 已启用但缺 Key、Key 解不开或上游失败时，成员收到「联系平台管理员」的明确提示，不会偷偷改用个人 Key；个人 Key 失效也不会借用他人额度。
- **错误与用量口径**：团队 AI 的 401/403、额度不足与 429 提示指向管理员；个人 Key 才指向「个人设置 → AI 设置」。用量文本追加「团队额度 / 我的额度」，AI 助手启动状态显示来源名。
- **升级兼容**：新增 `app_user.ai_prefer`；脚本仅在首次增列时把已启用且已配置个人 Key（或 Ollama）的账号标为 `personal`，避免升级后被团队 AI 覆盖。
- 数据库：`sql/95_ai_shared_setting.sql`（幂等；创建 `ai_shared_setting`、增列 `app_user.ai_prefer`），按 01–95 编号链完整基线为 70 张表。
- 接口：新增管理员端点 `GET / PUT / POST /api/admin/ai-settings`；`/api/ai/config` 与 `/api/ai/config/test` 增加可选 `workspace` 与来源字段。
- 文档：管理员指南新增 §3.5、用户手册 §15.1 重写（双份同步）、接口契约新增 §31.6 与字段说明、README / README.en / SQL README 表数量同步、预览稿重生成；SW 升到 `hourglass-shell-v229`。

**验证记录（本地）**

- 后端在隔离副本（`/tmp/hourglass-backend-check2`，剔除他人未提交且签名已变的三个测试文件）中按 JDK 8 编译通过；AI 与审计相关单测 81 项全过（含来源优先级、显式个人偏好、关闭个人 Key、启用但配置不完整不回落、团队 Key 解不开报管理员、成员页来源与解析一致、团队错误指向管理员、审计不落 Key、管理员接口 403）。主工作区测试编译仍被他人未提交的 `AttachmentServiceTest` / `BackupImportBatchTest` 构造器签名阻塞，与本次改动无关。
- 静态预览稿（成员团队来源 / 个人表单切换 / 管理员团队 AI 卡片 / 保存写回）结构检查通过；未连真实后端做浏览器回归。

## 2026-11-14 · 用例查询体验、模块目录与自定义分组（未提交未发布）

- **查询条**：排序 7 字段（创建 / 更新 / 最近执行 / 编号 / 优先级 / 模块目录 / 执行结果）+ 升降序、分组维度、每页 50 / 100 / 200；搜索默认只搜标题 / 编号 / 目录，打开「含步骤与前置」才搜大字段；筛选候选计数来自服务端全量统计，不受已加载条数影响。
- **模块目录（单归属）**：三级树，新建 / 重命名 / 删除 / 拖拽换父；「含子目录」开关、「未归类」入口、项目内全量计数（直接挂载 + 子树合计）；仍有子目录或挂着用例的节点拒绝删除。`test_case.module_id` 是归属，`module` 文本保留为展示快照。
- **自定义分组（多归属）**：团队共享 / 仅自己可见两种可见范围；加入 / 移出 / 删除分组都不删用例；支持按分组筛选与「未加入任何分组」；个人分组仅创建人可见可改，团队转个人需创建人操作。
- **拖拽归类**：拖到目录＝移动（可撤销回原节点），拖到分组＝加入（撤销只退本次新增成员），按优先级分组时拖到段头＝改优先级；放置前一律确认并写明编号 / 执行历史 / 计划范围不变；触屏没有拖拽，用勾选 + 批量操作代替。
- **分组显示**：目录 / 优先级 / 执行结果 / 执行人 / 主需求 / 分组六维分段；段头带条数与通过 / 失败 / 未执行分布，可折叠、段内加载更多、整组全选；零用例的段保留，便于发现覆盖缺口。
- **批量与圈选**：明确勾选 ≤200、「全选筛选结果」≤2000（单事务、含未加载行）、取消勾选 ≤500；批量设置 / 清空目录与优先级、批量删除、移出分组；导出 CSV 支持 `all` / `filter` / `ids` 三种范围。
- **加入测试计划按筛选圈选**：范围 chips + 前 8 条预览 + 试算（范围命中 / 已在计划 / 本次新增）+ 整批标记「发布必测」+ 直接新建草稿计划；已在计划内的自动跳过。
- **修复**：试算 `dryRun` 原来恒报 `added=0`（前端据此禁用确认按钮）；圈选预览与计划列表共用请求序号，预览结果被当成过期丢弃；左侧面板按钮的 `aria-expanded` 与选中态不同步。
- **口径纠正**：分组本身不写入交付说明与发布证据（证据仍由测试计划与发布必测汇总），界面、手册与 SQL 注释统一改口径；原型里的「指定成员可见」与「分组直接进证据」未实现，留作后续批次。
- **审计**：新增 11 个事件（目录增删改、用例移动与撤销、分组增删改与成员增删、批量设置），活动轨迹、审计表格与「事件类型」筛选三处标签同步。
- 数据库：`sql/93_case_directory_sets.sql`（幂等；回填 `module_id` 只补空值，不改模块文本、编号与执行历史），完整基线同步为 69 张表；SW 升到 `hourglass-shell-v227`。
- 文档：用户手册 §9.1 / §9.3 重写（三份副本同步）、接口契约新增附录并更新 §33、管理员指南补 93 升级路径、README / 项目介绍 / sql README 表数量口径同步、预览稿重生成。

**验证记录（本地）**

- 后端 JDK 8 编译通过；验证 JVM 跑在私有 classes 快照（8095），避免并行会话覆盖 `backend/target`。
- `case-query-api`：346 断言 / 9 组 / 失败 0（含试算、上限、越权与只读项目）。
- `case-organize` 浏览器 E2E（8096 真实 ESM，headless Chrome/CDP）：128 断言全过，含拖拽落点语义、撤销、分组显示、窄屏 390 与清理归零。
- 回归：`filter-batch3`、`case-batch3`、`case-steps` 三套全部通过。
- 文档一致性检查通过（副本 / 链接 / 表数量）；基线漂移仅剩并行批次 `sql/94` 的 3 项、静态资源清单仅剩并行批次未预缓存的 `js/lib/people-picker.js`，均不属本批次。

## 2026-11-14 · 投入结构：按年度 / 季度盘点人力、工时与资源（未提交未发布）

- **报表新增「投入结构」**：洞察 → 报表下增加第五个页签，按季度（默认）或年度查看去重人力、实际工时、开发 / 测试、预估工时与投入人天，回答「这一期投了谁、投了多少」。
- **归集口径**：实际计时按发生日（`time_log.started_at`）归期；预估按工作项计划开始日（无则创建日）整条归入，不做按天摊分；测试取「提测 → 测试结束」窗口内的计时（只取最近一轮），其余计入开发，开发 + 测试 = 实际。
- **四维拆分与下钻**：项目 / 成员 / 公司 / 角色共用同一批计时与预估，切换只换分组；支持按实际或预估排序，点行下钻到同一周期、同一筛选下的工作项明细，明细带开发 / 测试拆分列与分页。
- **口径提示**：关键指标旁加「?」解释算法、「!」提示例外（跨期计时、当月不完整、未指派负责人、版本重复计数等）；未指派的预估计入工时但不计入人力数。
- **版本不作为拆分维度**：一个工作项可绑定多个版本，按版本汇总会重复计数；单版本投入留在版本详情。支持导出 CSV。
- 文档：README、项目介绍（双份）、用户手册（三份）与接口契约同步；窄屏下新增第 5 个页签会自动滚入可见区。SW 升到 `hourglass-shell-v213`。

**验证记录（本地）**

- `ManagerServiceTest` 32 个测试通过，覆盖未指派预估的人头口径。
- 投入结构 E2E（8081 真实 ESM，headless Chrome/CDP）：默认季度、六项 KPI、? / ! 弹层、年度 12 个月、四维切换、预估计口径、行下钻、公司筛选与清空、CSV、390px 窄屏与页签可见，控制台无报错，全部通过。

## 2026-11-14 · 发布检查修复与交互收敛（未提交未发布）

- **修复发布检查关联口径（P0）**：原实现把 `version_release_plan.id` 当作 `test_plan_case.plan_id` 查询证据，而实际数据按版本关联测试计划，导致必测统计恒为 0。现改为按 `test_plan.version_id` 取证据；同一用例出现在多个计划时按最差结果去重（失败 > 阻塞 > 跳过 > 未执行 > 通过）；版本没有关联测试计划时给出明确提醒，而不是静默显示「0 条必测」。
- **覆盖口径收敛到本次发布范围**：需求级覆盖取目标版本的需求（含范围内工作项挂的需求），工作项级覆盖取版本任务与计划工作项的交集；不再混入项目全量数字。已关闭（驳回 / 取消 / 重复，`closed`）与历史 `rej` / `canceled` 状态的需求不计入需求级分母，避免当前驳回 / 取消路径被漏判成「需求无用例」。冻结证据同步按该口径记录「本版本范围」。计划工作项与本版本范围没有交集时，明确提示「工作项级覆盖不适用，请按需求级用例核对」，不再只显示无解释的 0/0。
- **无计划也核对必测**：未关联发布计划时仍按本版本全部测试计划核对发布必测，不再只冻结覆盖事实；冻结证据新增 `evidenceScope` / `planLinked`，历史回读能区分「没有必测」与「未关联计划」。草稿测试计划不进入发布证据，计划全是草稿时明确提示。证据查询同时校验用例与计划同空间、同项目，避免跨项目串数。
- **策略变更留痕**：修改项目发布检查策略同时写入项目活动轨迹（旧值 → 新值）和平台审计日志（事件「修改发布检查策略」，可按事件类型筛选），值未变化不写。
- **备份导入报告用例关联**：导入结果新增 `caseTaskLinks` / `skippedCaseTaskLinks`，界面提示创建与跳过的关联数量。修复旧备份没有执行记录（`testCaseRuns`）时用例关联被提前返回丢弃的问题，并补单测覆盖创建 / 工作项缺失 / 用例缺失三种计数。
- **交互简化**：策略配置移入「编辑项目」，发布抽屉只读展示策略来源；策略保存带「下次检查立即生效」提示与请求竞态兜底；阻断或未完成的发布必测可点「去处理」直达用例（含首屏加载竞态兜底）；成功发布遇阻断时只在检查面板内填写一次「未按计划发布的原因」，高级区不再重复自动展开；计划标题异步补上「本版本已覆盖工作项 x/y」，不打断表单输入。
- **引导词统一**：入口、面板与冻结证据统一为「发布检查」/「发布检查（已冻结）」；原因字段统一为「未按计划发布的原因」；检查计数拆成「测试计划用例」与「发布必测」两行；覆盖口径在首次出现处就地说明，空范围显示引导语而不是 0/0。
- 文档：预览稿、用户文档 6 篇（各双份）与 CHANGELOG 同步。

**验证记录（本地）**

- 后端 `mvn test`（JDK 8，当前工作区含并行未提交改动）：1240 个测试、0 失败；其中 12 个错误来自并行构建清理 `target/test-classes` 导致匿名内部类缺失（`MemberLabelTransactionTest`、`TaskAuditPublicationMappingTest`），单独重跑全部通过；此后补充 3 条单测，`VersionReleaseServiceTest` 62 个测试全部通过（新增无计划必测、草稿计划、驳回需求分母、策略留痕、多计划最差结果合并、覆盖范围收敛、计划空交集提示 7 组）。
- 静态资源清单（SW `hourglass-shell-v213`，含并行改动）与 ES Module 语法检查通过。文档一致性检查仍有 10 项「表数量 66 / 基线 67」差异，来自并行未提交的 SQL 90–91，待该批次自行同步；本次未改动这些文档。
- 发布检查 E2E（`tools/e2e/release-check.mjs`，8081 真实 ESM，headless Chrome/CDP）：策略读写、项目活动轨迹与审计日志筛选、计划标题「本版本已覆盖工作项 x/y」、发布检查两行计数与两种覆盖口径、阻断内联原因且高级区不重复展开、「去处理」打开对应用例、冻结证据标题与范围口径、控制台无报错，22 项全部通过；跑完已还原演示数据（发布必测 0 条、策略 standard）。


## 2026-11-14 · 需求全链路追溯：用例—工作项关联、覆盖矩阵与发布测试证据（已部署）

- **需求编号 DM**（SQL 84）：需求池条目在项目内按创建顺序取号，展示为 `DM-001`；看板排序只是筛选后的位置，不改变编号。需求池、项目需求、全局搜索与详情胶囊都支持按编号查找和复制。
- **发布计划编号 PL**（SQL 85）与快照需求编号（SQL 86）：计划可跨版本、跨项目，编号按空间取；发布快照在记录当时定格需求编号，需求删除或移植后历史记录不跳号。
- **编号不回收**（SQL 87）：新增 `number_seq`，需求 / 用例 / 发布计划取号只增不减；删掉当前最大号后再新建，不会复用已经发出去的编号。备份导入会把序列抬到已导入编号之上。
- **用例—工作项多对多**（SQL 88）：新增 `test_case_task`，一条用例可验证多个工作项；关联必须同空间、同项目、同主需求，重复关联幂等。用例编辑增加「验证工作项」多选，只列主需求下的工作项。
- **三层覆盖矩阵**：需求 → 工作项 → 用例；顶部指标拆成「需求覆盖」与「工作项级缺口」，没有工作项链的用例按「需求级覆盖」展示，不误报未覆盖。需求详情的工作项行显示验证用例数与失败 / 未执行结果。
- **计划需求范围与发布必测**（SQL 88）：计划详情按计划内用例的主需求实时汇总需求范围；`test_plan_case.required` 标记发布必测，可逐条切换，也可按需求批量加入用例。
- **发布检查**（SQL 89）：项目级 strict / standard / loose 三档策略（默认 standard），按版本关联的测试计划只读汇总必测用例与本次发布范围的需求 / 工作项覆盖，输出阻断项与提醒项；带风险发布保留原因记录。
- **冻结测试证据**：确认发布时把同一口径的结论写入 `version_release.plan_snapshot.testEvidence`，历史发布不随之后改用例或改计划变化。
- **审计**：用例新建 / 编辑、计划新建 / 编辑、计划用例增删、必测标记与批量执行进入活动轨迹；用例编辑记录标题、所属项目与主需求变化。
- 基线收敛为 66 张表（新增 `test_case_task`、`number_seq`，补 `demand.demand_no`、`version_release_plan.plan_no`、`version_release_item.demand_no`），文档表数量口径同步。

**验证记录（本地）**

- 后端 `mvn clean test`（JDK 8）：1226 个测试，0 失败、0 错误；此前 `TestCaseCsvTest` 的 2 项编号列断言失败已随之修正。
- 基线漂移、静态资源清单（SW `hourglass-shell-v204`）与文档一致性检查全部通过。
- 本地真实 MySQL（66 表）：编号取号、删除不回收、备份往返编号不变；需求工作项覆盖、发布检查与项目策略接口回读正常。
- 浏览器 E2E（8081 真实 ESM，Chrome/CDP）：`item-no`、`backup-numbers`、`smoke`、`test-handoff`、`delivery-note` 五套全部通过，含移动端与打印场景，控制台无报错。

**发布记录（2026-11-14 15:29–15:31）**

- 提交 `9086f6d`（122 文件，+6345 / −245）仅在本地，按用户选择暂未推送 GitHub / Gitee；线上 `http://43.156.155.204/hourglass`。
- 后端 jar 61,410,929 bytes，SHA256 `6d67da05aa49fd1cd3f4793dba7e48b2813c5dd5fef086a8202e6e50fc96085a`；前端 194 文件、SW `hourglass-shell-v204`；SQL 84–89 按编号执行，库 64 → 66 表。
- 部署前整库与附件备份：`hourglass-pre-deploy-20261114T072919-…-3c6e6abae118d236ccf8caa826c2b1ee.sql.gz`，备份校验 64 表；完整 checkpoint 配对旧 jar / env / 前端。
- 部署校验：health `db=up`、入口 200、管理员登录成功、认证后 JDBC 库为 `hourglass`、本次启动 0 行 ERROR、`AI_CRYPTO_KEY` 已配置、应用日志正常、内存 288 MB。
- 结构回读：`demand.demand_no`、`version_release_plan.plan_no`、`version_release_item.demand_no`、`test_plan_case.required`、`requirement.release_check_policy`、`test_case_task`、`number_seq` 均已存在；66 条需求与 33 条发布计划全部取号，无空号、无重号；`number_seq` 26 行（需求 11 / 用例 11 / 计划 4）。
- API 回读（服务器本地登录，只读）：需求工作项覆盖、工作项候选、项目发布策略（standard）、发布检查（无计划与关联计划两种）均返回正常；历史发布无 `testEvidence` 显示 0 条，属预期。
- 未推送远端；需要发布到 GitHub / Gitee 时另行推送。

## 2026-11-14 · 测试负责人、一页式交付说明与文档口径同步（已发布）

- **测试负责人**（SQL 77）：工作项新增测试负责人、提测时间与可空的「待领取」状态；待测试 / 测试中可「开始测试并认领」或改派，测试窗口与开发负责人分开记录。看板筛选新增测试负责人维度（含待领取），读接口与筛选元数据同步返回测试负责人计数。
- **一页式交付说明**（SQL 81）：版本卡与发布历史可进入交付说明，把承诺、实际发布、回归结果、遗留缺陷、投入与验收补充聚合成一页；导出 PDF / Markdown / 独立 HTML 前先落不可变快照，分享链接挂在快照上可撤销。客户版要求成功的生产发布，内部复盘版不提供分享。
- **看板列内分组**：列仍按状态划分，列内可按负责人 / 优先级 / 模块两级归堆，组可折叠，分组偏好按「账号 + 空间」记住，不改变拖拽流转。
- **文档口径同步**：README、项目介绍、快速上手与用户手册统一为工作项六视图（新增层级、影响链），补齐测试负责人、交付说明、开发 / 测试阶段工时拆分与看板列内分组；三份手册副本、表数量口径与 SQL 81 对齐。

**发布记录（2026-11-14 09:56–09:59）**

- 提交 `3014125`（379 文件，+35754 / −1731）已推送 GitHub / Gitee；线上 `http://43.156.155.204/hourglass`。
- 后端 jar 61,367,578 bytes，SHA256 `a6e8406e7ed67f4f6602f6fb2c4870f86594b0f600f459edce0eb769628793a0`；前端 194 文件、SW `hourglass-shell-v197`；SQL 70–83 增量执行，库 56→64 表。
- 部署校验：health `db=up`、入口 200、管理员登录成功、认证后 JDBC 库为 `hourglass`、本次启动 0 行 ERROR、`AI_CRYPTO_KEY` 已配置、应用日志正常。
- 部署后全量重建模拟数据：先备份现库（64 表、244 KB，SHA256 `b62ae0ff…ad6b28`）与附件（70 文件，2.1 MB），再重灌基础种子与 2026-11-14 新功能补充。重建后 64 表、9 账号（密码 `123456`）、13 空间、11 项目、275 工作项、44 测试用例、33 版本、53 发布记录、186 条快照明细、33 个里程碑、241 条承诺项、73 条项目角色、52 个成员标签项、1 条交付说明草稿。
- 编号与状态回读：工作项编号 275/275、发布记录编号 53/53、快照明细编号 186/186，无空号、无重号；测试中工作项均有测试负责人与提测时间；「会员与积分体系」2 项遗留缺陷指向生产发布成功的 REL-002。
- API 回读：工作项 WI-005、交付说明对象「云帆软件 · 王经理」、配置中心项目手动 / 工作项 / 版本 3 种里程碑均返回正常；本地 `smoke`、`item-no`、`test-handoff` 三套 E2E 全过。
- 部署后修正（未随本次 jar 部署）：退回后第二轮从「待测试」认领时不再覆盖重新提测时间；仅跳过待测试直接进入测试中才用当前时间补提测。工作流 / 命令相关 71 项单测通过，待下次部署生效。
- 未自动恢复备份；如需回退，按服务器 `backup/hourglass-pre-seed-20261114T1012.sql.gz` 与同名附件包恢复。

## 2026-11-14 · 版本与模块的阶段工时汇总（已随 `3014125` 发布）

- **工时拆分**：实际工时按测试窗口（开始测试 → 测试结束，按自然日）拆成开发 / 测试，窗口外计时计入开发；任务、模块、项目、版本四层都满足「开发 + 测试 = 实际」，并在前端按任务再夹一次，避免测试分钟超过实际。预估没有测试侧来源，全部计入开发行。新增 workspace 级一次聚合 `sumStageByTaskByWorkspace`，不改动备份导出使用的原查询。
- **版本页阶段工时汇总**：版本页「按版本」新增只读汇总卡，按阶段 / 模块 / 负责人 / 需求四维汇总条目、预估、实际、开发、测试与占比；可切换按实际 / 按预估，可切「全部版本」跨版本对比（注明同一工作项绑定多个版本会重复计入）；含合计行与口径说明。阶段表只展示有证据的行：开发 / 测试带工时，完成 / 未开始只计条目。
- **穿透**：点任意分组行打开下钻弹框（8 列，含开发 / 测试），行内可继续打开工作项抽屉；支持键盘 Enter / Space。版本行按版本圈定工作项，「待规划」行圈定未绑版本工作项。
- **项目驾驶舱**：模块表新增开发 / 测试两列，模块下钻表带拆分列，实际投入 KPI 副标题显示开发 / 测试；拆分列按需开启，其他下钻表不受影响。
- **边界**：评审 / 排期属于需求池阶段、不产生工作项工时，不重复统计；发布仍以版本发布证据为准；没有测试窗口的任务全部计入开发。
- **验证**：见下方验证记录。该批次随后随 `3014125` 一并提交并发布，验证记录保留提交前口径。

**验证记录（2026-11-14）**

- 后端 `mvn clean test`（JDK 8）：1148 个测试，2 失败、0 错误。两项失败都在 `TestCaseCsvTest`（`exportRoundTripsQuotedSteps`、`templateHasHeaderAndExample`）：HEAD 的 `CSV_HEADER` 已含「用例编号」列，用例仍断言首列为「标题」，属既有失败，本轮未改该类。
- 本轮相关用例：`ManagerServiceTest` 26/26、`VersionPhaseServiceTest` 18/18；新增 `projectSplitsActualMinutesIntoDevAndTestPerModuleAndTask`（项目 360/180/180、模块 180/120、任务 T1 测试 120、测试分钟超过实际时夹回）、`versionStatsSplitsWorkMinutesIntoDevAndTestWithoutGoingNegative`（版本 work 400 → 测试 220 / 开发 180）与 `unboundBucketSplitsOnlyCompletedWorkSoDevPlusTestMatchesWork`（待规划桶只对已完成任务拆测试，未完成的测试分钟不计入）。
- API 回读（重启本地 jar 后）：统一支付网关 v2.2 6330 = 6330 + 0、v2.1 1620 = 540 + 1080、v2.0 2370 = 750 + 1620；统一身份认证 v1.2 6900 / v1.1 2760 = 2040 + 720 / v1.0 1350 = 990 + 360，全部满足「开发 + 测试 = 实际」。演示数据里的待规划桶没有已完成工作项，该桶的非零拆分由单元测试覆盖。
- 浏览器（8081 真实 ESM，Chrome/CDP）：版本页四维汇总、按实际 / 按预估、拆分条、全部版本与合计行；阶段 / 版本 / 需求行下钻弹框 → 工作项抽屉；键盘 Enter 下钻；驾驶舱模块表 127h + 45h = 172h、模块下钻 9 列且首行带拆分；重启后复核版本汇总、下钻标题不重复版本名、行内抽屉与驾驶舱模块拆分，控制台无报错；`smoke.mjs` 全部通过（12 入口、临时项目清理）。
- 静态检查：`check-assets` 通过（SW v177、100 条 SHELL、90 项引用、76 个模块）；`check-docs.py` 仍报 4 处表数量 61 与基线 64 不符，属他人 SQL 81 批次，未吸收。
- 未覆盖：内置浏览器没有可见视口，未做像素级截图比对，只核对了 DOM、列数、拆分合计与 614px 宽度下无页面级横向溢出；SQL 无变更。

## 2026-11-13 · 版本终态、承诺基线、项目级里程碑与版本报表（已随 `3014125` 发布）

- **版本级报表**：工作负载与交付图表的五张读图增加版本筛选（`versionId`），图表、下钻与导出共用同一任务集；选项来自当前可见范围，清空即回到全部版本。SW 升到 `hourglass-shell-v175`。
- **版本关闭 / 取消**（SQL 78）：新增两种终态，原因必填、历史与工作项关联保留；关闭与取消不计入版本节奏，不能再加入发布计划或新增 / 调整工作项；已发布版本不可关闭；项目有写权限即可操作，项目负责人不必拥有发布权。
- **承诺基线**（SQL 79）：版本首次进入「进行中」时记录当时关联工作项、标题与预估，版本卡显示基线、新增、移除与完成；基线不回写，旧版本没有快照时展示为空。
- **项目级里程碑**（SQL 80）：里程碑升级为项目级对象，新增定义、工作项条件与日志三张表；三种达成方式（production 发布成功、关联工作项全部完成、人工确认），状态由服务端推导，改期 / 取消必须填原因，人工确认与撤销留痕。项目驾驶舱提供统计、列表与新建，甘特新增独立里程碑轨道，版本卡显示里程碑与生产成功次数，三处共用详情与操作。存量 `task.is_milestone=1` 一次性映射为人工确认型里程碑，旧列保留兼容，新前端不再写入。
- **约定与权限**：明确一个交付批次一个版本，hotfix、跨迭代发布单独建版本并在名称上区分；版本关闭与里程碑沿用项目写权限，发布权仍单独控制。
- **边界与残留**：JSON 任务备份不搬运里程碑，覆盖导入会清理现有里程碑；甘特里程碑轨道只在筛选到单个项目时加载；里程碑详情暂不提供名称 / 负责人 / 关键标记 / 说明的就地编辑（更新接口已提供）；旧工作项里程碑菱形仍作为历史兼容显示。
- **验证**：静态检查与后端全量结果见下方「验证记录」；未做浏览器端交互巡检、未在真实 MySQL 上执行 78–80，也未部署；工作区同时存在其他人未提交的改动，本轮未提交、未混入。

**验证记录（2026-11-13，复审 2026-11-14）**

- 后端全量 `mvn clean test`（复审后）：1152 个测试，2 失败、0 错误。两项失败都在 `TestCaseCsvTest`（`exportRoundTripsQuotedSteps`、`templateHasHeaderAndExample`），对应用例稳定编号改动，本次未改该类及其实现，属既有失败。本次相关域用例全过：`ProjectMilestoneServiceTest` 9、`ProjectVersionServiceTest` 67、`TaskCommandDeliveryScopeTest` 59、`ManagerControllerTest` 4、`VersionPhaseServiceTest` 17、`TaskCascadeTest` 19。
- 复审修正：关闭 / 取消版本的前端请求原先打到不存在的 `/closed`、`/canceled`，已改为 `/close`、`/cancel`；版本型里程碑改为按目标回放发布与回滚，回滚后重部署成功恢复「已达成」，证据时间取最近一次全量成功发布，部分覆盖不再算达成；已关闭 / 已取消版本禁止创建发布型里程碑、禁止新增或移除工作项成员、禁止需求排入；版本仍有关联里程碑（含已取消）时禁止删除；项目驾驶舱的「新建里程碑」按 `canWriteProject` 显示；`sql/README.md` 与接口契约的表数量由 57 校正为 61，接口契约删除「成员负载支持 `versionId`」的失实描述并对齐版本筛选项的占位显示。
- 残留：甘特页打开里程碑详情时只按移动端布局判断可写，不携带项目写权限，越权操作由服务端 403 拒绝；版本型回滚回放只认全量覆盖的成功发布，覆盖未知的历史记录不会自动达成；版本卡只展示该版本的第一个非取消里程碑。
- 静态检查：复审后 `check_baseline_drift.py` 通过（25 个增量脚本收敛进 64 表基线）、`check-assets` 通过（SW v177、100 条 SHELL、90 项引用、76 个模块）。工作区出现他人未提交的 `sql/81_delivery_note.sql`（3 张表）并把基线更新为 64 表，`check-docs.py` 现报 README、README.en、管理员指南及其 frontend 副本共 4 处表数量为 61 与基线不符；该改动不属于本批次，本轮未吸收、未回退，待其独立批次一并更新口径。
- 未覆盖：SQL 78–80 未在真实 MySQL 上执行，甘特里程碑轨道、版本卡与里程碑详情只做了代码级与语法核对。

## 2026-11-12 · 发布记录（08:46，`08c317c`）

- 批次内容：空间默认职能、项目兼岗与成员标签筛选（SQL 69），以及项目起源文档、维护者口径、演示种子虚构化等文档与种子改动。
- `deploy.sh` 判定 jar＝发布、前端＝发布、数据库＝执行：先整库备份（55 表）再执行幂等增量 `sql/69_member_job_title_role_options.sql`，库 55 → 56 表；`sw.js` 为 `hourglass-shell-v159`，线上 jar SHA256 前 16 为 `56974814a4f9c453`。
- 演示数据补充：4 个共享空间的 36 个成员补空间默认职能（9 人），72 条项目角色补兼岗，4 个空间各写入 10 项职能与 4 家公司标签字典；补充前单独备份成员相关 3 张表（`pre-label-supplement-20261112.sql.gz`）。
- 线上回读：入口 200、健康 `db=up`、管理员登录正常、重启后 0 行 ERROR、JDBC 与配置均指向 `hourglass`；API 回读职能、兼岗、字典与项目花名册一致，`项目起源.md` 可访问。
- 发布前验证：后端 1067 个测试通过（`fe03f5b` 提交前）、`check-docs.py` 与 `check-assets`（SW v159）通过。

## 2026-11-12 · 发布记录（巡检修复两次发布，`6e4d7e7` / `d60c6b1`）

- 06:24 `6e4d7e7`：`deploy.sh` 判定 jar＝发布、前端＝发布、数据库＝跳过；线上自检全部通过（管理员登录、重启后 0 行 ERROR、JDBC 指向 `hourglass`、`AI_CRYPTO_KEY` 已配置），`sw.js` 为 `hourglass-shell-v156`。
- 06:51 `d60c6b1`：判定 jar＝跳过、前端＝发布、数据库＝跳过；前端 176 个文件发布，`sw.js` 为 `hourglass-shell-v157`，自检全部通过。
- 线上回读：9 组角色 × 宽度全页面巡检（空间主 / 成员 / 空间管理员 / 指派模式 / 查看者，1440 / 768 / 390）0 条控制台错误、0 条失败请求、0 条 4xx/5xx；修复点定向复验 14/14 通过（查看者新建入口隐藏与快捷键提示、非空间主设置页无 403、名词短语查询、查看者写请求直接说明、手机端悬浮按钮滚动收起与底部留白、首条回答即时显示）；v157 上再抽 2 组巡检仍为 0。
- 07:00 起在 v157 上补跑写流程（经授权，管理员在支付业务部写入 `[验证]` 数据）：新建工作项（UI）/ 归属项目与默认列 / 评论 / 子任务 / 补记工时 / 抽屉改列 / 看板可见 / API 移列 / 新建文档与状态流转 / 文档列表 / 新建用例与计划 / 计划关联用例 / 用例列表共 15 项通过；新建版本按约定跳过（版本有审计历史不可删）。越权探测（查看者建单、他人项目评论 / 移列 / 改文档 / 建用例 / 建版本，隐藏项目详情 / 文档 / 名册 / 版本 / 用例 / 列表，他人个人空间）全部被拒或不可见。
- 清理：本轮 `[验证]` 工作项已删除并彻底清除，文档 / 用例 / 计划已删除；第 1 轮留下的 2 个测试版本、2 条连带恢复的计时、3 条清理时产生的 `[验证]` 通知已删除（版本与计时删前已备份）。生产库回查 `[验证]` 工作项 / 子任务 / 评论 / 工时 / 文档 / 用例 / 计划 / 通知均为 0，未结束计时为 0；管理员停留空间已恢复为电商事业部。
- 本轮新发现：桌面端 AI 助手悬浮按钮（`z-index:190`）高于工作项抽屉（120），会盖住抽屉底部「创建 / 保存工作项」按钮的右半部分。工作区里已有未提交的同类改动（把按钮降到抽屉之下），本记录未随之发布，待该改动提交后随下一次发布修复。

## 2026-11-12 · 线上巡检第 2 轮修复：助手首条回答空白

- 每次会话的第一条助手回答要等 Markdown 渲染库（两个脚本串行下载）到位才显示，期间是一个空气泡；线上实测空白超过 0.9 秒，网络慢时更久。现在回答先以纯文本显示，渲染库到了再换成排版后的内容；打开助手面板时即预取渲染库。
- SW 升到 v157；无数据库迁移、无接口变化。

## 2026-11-12 · 线上巡检第 1 轮修复：查看者新建入口、助手名词短语查询、移动端悬浮按钮

- 线上巡检（9 组角色 × 宽度全页面 + 写流程 17 项 + 越权 24 项）发现并修复：
  - 查看者点「新建 → 新建工作项」（含快捷键 C、甘特双击、各页空态按钮等入口）会打开一个全部禁用、没有保存按钮也没有说明的「新建任务」抽屉。现在查看者不展示顶栏「新建」、手机「+」与甘特「新建工作项」，其余入口统一提示「查看者为只读角色，不能新建工作项」。服务端拦截不变。
  - AI 助手固定模板查询只认疑问句，「我逾期的工作项」「我的逾期任务」这类名词短语会落到模型；未配置模型时只能看到「请先配置 AI」。现在以「我 / 我的 / 我手上的」开头、以工作项 / 任务 / 待办 / 缺陷结尾的短语也走模板；带写动作、团队范围、操作咨询的仍不走。
  - 设置页对非空间主仍请求 `/api/notify/status`（服务端要求空间主），每次进设置都产生一条 403 控制台错误，并显示误导性的「该接口需要后端支持」。现在非空间主不再请求，直接说明「推送配置与生效状态仅空间主可查看」。
  - 手机端 AI 助手按钮不随滚动收起，且页面底部只为一个悬浮按钮留白，两个按钮叠放时会压住末条内容右侧。现在助手按钮与「新建」同步滚动收起，有助手按钮时底部多留一层。
  - 查看者（无可写项目）让助手「建一个工作项」时，未配置模型会先看到「请先配置 AI」，配置后还要白花一次模型调用才被拒。现在没有可写项目时，明确的建单 / 提需求 / 流转请求直接说明「没有可写的项目」，不调用模型。
- SW 升到 v156；无数据库迁移。接口契约同步固定模板的触发口径。

## 2026-11-12 · 发布记录（00:40，`94ef4e2`）

- 批次内容：成员公司与项目角色（SQL 68）、产品内 AI 助手（问答建单、提需求、需求流转、移列、从需求拆分、只读查询）、AI 能力走查修复，以及其间的表格居中、周回顾口径等文档与前端改动。
- `deploy.sh` 判定 jar＝发布、前端＝发布、数据库＝执行：先整库备份并校验 54 表，再执行幂等增量 `sql/68_member_company_project_role.sql`，库 54 → 55 表；线上 jar 与本地 SHA256 前 16 `0cf8fdf114714d83` 一致，前端校验文件全部一致，`sw.js` 为 `hourglass-shell-v155`。
- 演示数据：为共享空间成员补公司标签（4 家），按项目可见范围补 72 条项目角色（空间主保留「未设角色」以展示空态），并纠正 1 条「项目负责人对自己负责的项目被设为不可见」的演示数据；补充前单独备份了成员相关 3 张表。补充后 55 表全部非空。
- 线上回读：入口 200、健康 `db=up`、管理员登录正常、重启后 0 行 ERROR、JDBC 与配置均指向 `hourglass`、`AI_CRYPTO_KEY` 已配置；浏览器冒烟（张伟账号）：项目「成员与角色」8 位成员 · 3 家公司、AI 助手面板标题与建议问题为新文案、悬浮按钮层级 190。
- 发布前验证：后端 1000 个测试 0 失败；`check-docs.py`、`check-assets` 通过。

## 2026-11-12 · AI 能力走查：拆分依赖、去重口径与文案统一

- 文档拆成工作项：草稿带回原始序号 `draftIndex`，两端都勾选时按 FS 依赖自动连上（复用甘特依赖的可写、成环与上限校验，连线失败不回滚已建工作项），结果新增 `linked`；同名去重从「可见范围内全部工作项」收窄为「本文档所属项目」（关联需求时按该需求下的工作项）。草稿优先级可直接下拉修改，提示说明创建去向（项目待处理列并关联本文档）。
- 完成度检查中「缺工作项」条目改为红框，不再与已覆盖条目同色。拆分与测试用例的部分失败会在提示里列出首条失败标题与原因，不再只写 console。
- 用量说明：只有请求了 JSON 模式但上游不支持、去掉 `response_format` 重试时才提示（`usage.jsonFallback`），周报等非 JSON 调用不再误报。从未配置 AI 时提示去「个人设置 → AI 设置」，与「已配置但未开启」区分。
- 名词统一：「落库」改为「创建」，面板统一称「AI 助手」，助手建议与占位符用「工作项」；测试用例来源提示去重；手册 §8.3 / §15、项目介绍、README 与接口契约同步。
- 样式：悬浮助手按钮层级降到弹窗遮罩之下（190 < 200），移动端打开助手面板时隐藏按钮。SW 升到 v155；无数据库迁移。
- 验证：后端全量 1000 个测试 0 失败（新增 `AiReqDocApplyTest` 3 项：按原始序号连依赖、项目内去重、连线失败保留已建）；`check-docs.py`、`check-assets` 通过；本地 mock 模型端到端创建 4 条并连上 2 条依赖，测试数据已彻底清除。当前未部署。

## 2026-11-12 · AI 助手：页面操作对齐与只读查询

- 助手可确认执行原先要在页面上点的常用操作：提需求、需求流转（通过 / 拒绝 / 撤回评审 / 重新打开 / 排期 / 调期 / 撤排 / 取消 / 恢复）、工作项移列。权限与页面同口径：评审类需项目写权限，排期类需空间主、管理员或项目负责人；隐藏目标 404、只读 403；确认时按目标最新状态复核，业务操作记录由原服务写入，另记 `ai_assistant_exec` 系统审计（成功与拒绝都记）。移列永不强制越过流转规则，触发自动计时时在结果中提示。
- 新增「从需求拆分工作项」：只认可见、可写且未取消的需求，项目固定为需求所在项目，模块与计划日期按需求补齐，已排期需求的版本自动继承；多条匹配时让用户选择。
- 新增 5 个固定模板只读查询（我的逾期 / 今天到期 / 3 天内到期 / 被阻塞 / 未完成）：服务端确定性路由，不调用模型；只查当前空间里本人负责的未完成工作项并逐项复核项目可见性，最多列 20 条。
- 修正：服务端说明文字不再带需求标题（回答会进入对话历史再发给模型）；版本下拉不再重复显示当前版本；改选「排期」或从候选选中需求时补取可排期版本列表。建议问题换成查询与建单示例。
- 用户手册 §15.3 与 FAQ Q7/Q8 按实际权限更新（原「需求评审只有空间主有权限」与代码不符）；接口契约 §31.5、集成方案第 14 节同步。SW 升到 v154；无数据库迁移。
- 验证：后端全量 997 个测试 0 失败（`AiAssistantServiceTest` 新增拆分、查询路由与范围、计时提示等用例）；静态资源清单校验通过。当前未部署。

## 2026-11-11 · 产品内 AI 助手

- 右下角悬浮助手：问答、入口建议与单任务草稿确认。常见问题优先命中内置 FAQ，不消耗模型额度；长尾问题走账号自己的 AI 配置。回答链接由服务端白名单下发，模型不能自拼链接。
- 自然语言建单只生成草稿：缺项目、标题或缺陷严重度时追问；确认后仍走 `TaskCommandService.create` 的权限、审计与通知，模型不直接落库。项目与草稿 `reqId` 按当前用户可见 / 可写范围重新过滤，前端传参不命中即丢弃。
- 新增 `/api/ai/assistant/bootstrap|chat|tasks/confirm`；草稿仅服务端内存缓存 30 分钟、按用户与空间隔离；每用户 10 分钟最多 20 次对话。无数据库迁移。
- 前端新增 `js/core/assistant.js`、`css/assistant.css`，个人设置可关闭悬浮入口；`#/board?new=1` 深链直接打开新建抽屉。SW 升到 v152 并预缓存新资源。
- 验证：后端全量 978 个测试 0 失败（含 `AiAssistantServiceTest` 8 项）；文档、基线漂移与静态资源清单校验通过。当前未部署。

## 2026-11-11 · 成员公司与项目角色标注

- 共享空间新增两个只展示属性：空间成员的公司（`workspace_member.company_name`，自由文本，空间主/管理员维护）与「成员 × 项目」的唯一主角色（`project_member_role`，项目负责人/空间管理员维护）。两者不进入任何鉴权 SQL/Java，不改变项目可见范围、任务与工时权限；不做多租户、公司目录与成员自助修改。
- 设置 → 成员与权限：成员姓名旁显示公司标签，未标注为虚线；空间主/管理员点标签编辑，留空清除。项目驾驶舱新增「成员与角色」页签，列出可见成员、公司、本项目角色、权限与来源；空间查看者不进入列表。工作项负责人下拉按公司分组，选项显示「姓名 · 本项目角色」；评论作者旁显示公司标签。
- 新增幂等迁移 `sql/68_member_company_project_role.sql`：增列并建表，不回填历史；完整基线同步为 55 张表。成员移出空间/项目、项目或空间删除时同事务清理角色行；JSON 任务备份不搬运公司与项目角色。
- 部署顺序：先全库备份并执行 68，再替换 jar；新 jar 依赖新列与表。当前未部署。
- 验证：后端 978 个测试 0 失败；基线漂移校验通过；本地演示库应用 68 后，1440px 无头浏览器 17 项断言全部通过（公司标签与弹窗回填、花名册过滤与角色保存、负责人分组与角色后缀、评论公司标签、跨视图公司刷新、0 console 错误）；390px 移动端 7 项断言通过（成员行操作换行、设置页与项目页无横向溢出、花名册在容器内横向滚动）。截图见 `docs/audit/prototypes/impl-org-role-settings-2026-11-11.png`、`impl-org-role-roster-2026-11-11.png`、`impl-org-role-drawer-2026-11-11.png`、`impl-org-role-mobile-settings-2026-11-11.png`、`impl-org-role-mobile-roster-2026-11-11.png`。

## 2026-11-11 · 发布记录（19:55 / 20:03，`47d5b3e` / `3f175ba`）

- 批次内容：测试页缺陷 Tab、缺陷与用例/计划的项目范围浏览、缺陷回归状态显式化、任务详情依赖抽屉，以及写操作与活动轨迹审计补全和收紧（邀请码改为指纹、导入跳过数、审计标签与筛选项）。
- 第一次部署（19:55，`47d5b3e`）：`deploy.sh` 判定 jar＝发布、前端＝发布、数据库＝执行；先整库备份并校验 54 表（`/opt/hourglass/backup/hourglass-pre-deploy-20261111T115517-1794398117070114000-6eab58fa6c22daba14a6e5c3d75514ba.sql.gz`），再执行幂等增量 `sql/47`、`sql/48`、`sql/67` 回填缺陷回归状态；前端 173 个文件，`sw.js` 为 `hourglass-shell-v150`，jar SHA256 前 16 `f02f1c6588067996`。
- 第二次补发（20:03，`3f175ba`）：仅后端审计修正，`deploy.sh` 判定 jar＝发布、前端＝跳过、数据库＝跳过；jar 60,983,548 bytes / SHA256 前 16 `d8c60a5e5f183e4e`，线上回读一致。
- 线上回读：入口 HTTP 200、健康 `db=up`、管理员登录正常、本次启动后 0 行 ERROR，登录后 JDBC 实际库与配置均指向 `hourglass`，`AI_CRYPTO_KEY` 已配置；应用内存约 276 MB。
- 发布前验证：后端 951 个测试 0 失败；`check-assets`、`check-docs.py`、基线漂移校验通过；前端 4 个单元测试与本地浏览器冒烟 28 项通过。本地冒烟使用演示账号，未写入生产数据。

## 2026-11-11 · 用例与测试计划支持全部项目浏览

- 用例与测试计划的公共项目下拉新增「全部项目」：用例按项目分组展示，组头显示项目名与条数，组内各自分页加载、不合并跨项目排序；测试计划同样按项目分组。覆盖矩阵与测试报告仍只提供单个项目，页面说明同步。
- 全部项目下没有单一项目的执行结果统计，隐藏统计条；模块只在项目内有意，全部项目下收起模块筛选。搜索、执行结果、优先级、执行人、未关闭缺陷筛选在全部项目下逐项目生效。
- 写操作必须落到具体项目：全部项目下新增用例 / 计划先选择目标项目，只列出有写权限的项目，弹窗标题标明目标项目；编辑、执行、转缺陷、删除按数据自身所属项目校验权限。CSV 导入 / 导出与 AI 生成只在单个项目下提供。
- 用例视图保存并恢复项目范围；旧视图没有该字段时按单项目恢复。未改后端接口与数据库。
- 验证：改动 JS 语法检查、`check-assets` 与 `check-docs.py` 通过（手册三份副本同步）；本地 1440px 与 390px 无头浏览器走查 33 项全部通过，覆盖用例单项目 / 全部项目分组、组头条数、统计条与模块筛选收敛、新增用例目标菜单、计划分组与目标菜单、覆盖矩阵 / 报告不提供全部项目、页签切换保留范围、移动端无横向溢出与 0 console 错误，截图见 `docs/audit/prototypes/impl-testcases-scope-all-2026-11-11.png`、`impl-plans-scope-all-2026-11-11.png`、`impl-testcases-scope-mobile-2026-11-11.png`。复核另造 109 条用例的项目验证组内翻页（100 → 109、其他项目不受影响）、全部项目搜索与空态，并补跑 17/17；同时修复从全局搜索跳转用例后背景列表仍停在分组的问题，修正手册 / 项目介绍里「测试四模式」旧口径。验证用临时账号、授权与造数已删除。已知代价：全部项目下用例与计划各按项目并行请求，请求数等于可见项目数。SW v150，已随 2026-11-11 发布，回读见发布记录。

## 2026-11-11 · 缺陷回归状态改为显式随列流转

- 缺陷 Tab 的「待回归」不再按停在哪一列推断：`regressionStatus` 成为唯一口径，由后端随状态自动维护。进入「待测试 / 测试中」记待回归（开发已提交修复）；进入「已完成」记回归通过；从「待测试 / 测试中 / 已完成」退回「待处理 / 进行中」记回归失败；列内移动保持原值。拖拽、批量改列、列表/抽屉编辑、取消完成与备份恢复同一口径。
- 关闭口径仍为「完成列 + 回归通过」。进入已完成必须回归通过；显式把回归状态改为通过时状态也必须是已完成，矛盾请求返回 400；抽屉把旧值原样回传视为未修改，仍按列流转推导，不会被过期表单卡住。抽屉内回归说明同步更新。
- 新增 `sql/67_bug_regression_backfill.sql`：只把存量待测试/测试中缺陷补为待回归、已完成补为回归通过，已有值不动，可重复执行；旧备份恢复时同样按列补齐。
- 验证：`DefectMetaTest` 5 个流转用例与 `TaskCommandServiceDefectValidationTest` 10 个字段/流转用例全部通过（新增 11 个）；本地接口 `testing → done → testing` 回归状态按 `pending → passed → pending` 变化，已还原原状态。1440px 与 390px 无头浏览器复走缺陷 Tab，默认/全部状态/单项目/抽屉/移动端均正常，状态分布为待回归 10、待修复 2、已关闭 3，0 console/runtime 错误；`check-docs.py`、`check-assets` 与基线漂移校验通过，截图已重出。SW v150，已随 2026-11-11 发布，回读见发布记录。

## 2026-11-11 · 缺陷 Tab 支持跨项目浏览

- 缺陷 Tab 筛选栏新增「项目」范围下拉，默认「全部项目」，跨可见且未归档的项目汇总缺陷；也可切到单个项目。切换后未关闭角标、统计、发现版本、负责人筛选与关联用例都按当前范围重算，页面标题同步显示范围名。用例、测试计划、覆盖矩阵与测试报告仍按单项目，不做多选。
- 全部项目下，缺陷行的编号前补项目标签，发现版本选项带「项目 · 版本」前缀；单项目下不重复显示项目标签和前缀。已归档项目默认不参与汇总，当前选中的归档项目仍可单独查看。
- 「新建缺陷」保持写操作单选：范围内只有一个可写项目时直接打开新建抽屉；多个可写项目时先弹出目标项目菜单；没有可写项目时隐藏入口。范围为空或项目全部归档时给出对应空态并禁用范围下拉。
- 进入缺陷页时隐藏公共项目下拉，避免同页两个项目控件；缺陷范围用独立状态，不改用例页当前项目。非缺陷 Tab 只刷新角标，不拉关联用例与版本；关联用例只对当前范围内有缺陷的项目逐个调用既有 `/api/test-cases/linked-bugs`。未改后端接口与数据库。
- 验证：`check-docs.py`、`check-assets` 与改动 JS 的语法检查通过（手册与前端副本同步）；本地 1440px 与 390px 无头浏览器走查 24 项全部通过，覆盖默认全部项目、单项目切换、重置、版本前缀、行项目标签、角标跨 Tab、新建缺陷目标项目选择、Esc 关闭抽屉与移动端无横向溢出，截图见 `docs/audit/prototypes/impl-defects-scope-all-2026-11-11.png`、`impl-defects-scope-single-2026-11-11.png`、`impl-defects-scope-mobile-2026-11-11.png`；验证用临时账号与授权已删除。已知代价：全部项目下会一次拉取范围内全部缺陷任务，关联用例请求数等于有缺陷的项目数。SW v150，已随 2026-11-11 发布，回读见发布记录。

## 2026-11-11 · 测试页新增「缺陷」Tab

- 测试页二级导航在「用例」后新增「缺陷」：汇总缺陷工作项，默认只看未关闭并按严重度从高到低排序；待修复 / 修复中 / 待回归都算未关闭，进入完成列且回归通过才计为已关闭。页内展示未关闭、待回归、本周新增、平均修复与严重度分布。
- 支持按关键词（标题 / 编号 / 负责人 / 环境 / 关联用例）、严重度、修复状态、负责人、发现版本筛选与一键重置；「关联用例」反查执行流水里失败转缺陷的记录；点击行打开工作项抽屉回填回归结果，「新建缺陷」直接以缺陷类型建单；Tab 上显示当前缺陷范围内的未关闭数。
- 新增只读接口 `GET /api/test-cases/linked-bugs?reqId=`：执行流水按缺陷 → 用例去重，契约见 `docs/接口契约.md` 33。
- 验证：后端定向 23 个测试通过；本地 1440 / 1100 / 820 / 390px 走查筛选、重置、全部状态与已关闭、关联用例、空态、键盘打开与抽屉，截图见 `docs/audit/prototypes/impl-defects-tab-2026-11-11.png` 等 4 张。未部署，SW 版本随当前前端批次为 v150。

## 2026-11-11 · 文档历史版本改为类 Git 左右对齐对比

- 历史版本弹层重做：同一滚动容器内按行对齐新旧正文，支持「分栏 / 统一」两种视图、行级增删着色与行内词级高亮；未改动区默认折叠（保留 2 行上下文），差异处可上下跳转并由右侧概览条直达；基准与对比版本均可切换，当前版本也可作为对比目标；标题变化单独展示，保留「阅读」模式逐版查看。
- 差异计算纯前端（新增 `frontend/js/lib/text-diff.js`）：行级 LCS + 行内词级 LCS（中文按字、英文按词），HTML 旧文档先按块转行；正文超过 5000 行时提示改用阅读模式，比对矩阵过大时降级为公共前缀 / 后缀匹配。后端接口与数据库不变。
- 验证：新增 Node 单测覆盖相同文本、行内高亮、低相似度配对、折叠、差异合并与超长降级；浏览器实测分栏 / 统一 / 阅读 / 无差异 / 版本切换 / 标题差异 / 行内高亮 / 差异跳转 / 窄屏默认统一视图，布局与 `docs/preview/doc-history-diff-preview.html` 对齐（弹层 1080×806、左栏 240、单行 23px、12px 等宽字体）。SW v149。
- 发布记录（2026-11-11 15:19，`60cf3b5`）：仅前端改动，`deploy.sh` 判定 jar＝跳过、前端＝发布、数据库＝跳过；前端 173 个文件，`sw.js`（`dd8f3c276fae97dc`，`hourglass-shell-v149`）、`index.html`（`1bb1fb06ff1d3c8b`）、`js/views/requirements.js`（`a39d1bcfc916364e`）、`css/views.css`（`508bc28b279f21e4`）与新增 `js/lib/text-diff.js`（`8ab0605c06aedb2b`）线上哈希与本地一致，入口 200、健康 `db=up`、管理员登录正常；只读复核线上分栏 / 统一 / 无差异 / 展开全部，与本地实现和原型一致。0 次数据库改动、未重建 jar。

## 2026-11-11 · AI 按钮改名、长请求反馈与测试用例生成

- 文档页两个 AI 按钮改名并加图标：「AI 拆分」→「AI 拆成工作项」，「AI 检查完成度」保持原名但补图标与说明；两者都只产生草稿，勾选确认后才创建。
- 新增统一的 AI 长请求反馈层：进度条 + 已等待计时 + 分阶段提示，可随时取消、失败后原地重试；取消与超时分开处理（超时提示重试，取消不落错误），过期响应按会话序号丢弃，避免旧结果覆盖新操作。文档拆解、完成度检查、测试用例生成共用；周报润色改为显示已等待秒数。
- 测试用例页新增「AI 生成用例」：来源可选需求文档或需求池条目，一次生成 3–12 条草稿；草稿可逐条取消勾选、改标题 / 优先级 / 模块，确认后调用既有创建接口落库。服务端负责裁剪超长字段、过滤空步骤、与已有用例同名跳过、按项目写权限校验，模型只负责语义生成。
- `GET /api/req-docs` 支持可选 `reqId` 过滤，来源选择器只列当前项目的文档，不再一次拉全空间。
- 新增接口 `POST /api/ai/testcases/generate` 与 `POST /api/ai/testcases/apply`，契约见 `docs/接口契约.md` 31.3（原周报润色顺延为 31.4）。
- 验证：后端 916 测试 0 失败（新增 4 条用例草稿解析 / 裁剪用例）；改动的 JS 全部通过语法检查；预览稿已重出，手册、项目介绍、README 与两份前端副本同步。未配置 API Key 与可用模型，未做真实模型联调，AI 页面端到端行为未在浏览器验证。SW v148。

## 2026-11-11 · 全部版本跨项目选版、催办按钮与日志落盘

- 版本页新增「全部版本」模式：跨项目列出可见项目的版本，可按项目 / 状态 / 关键字筛选并勾选多个版本，复用现有发布计划工作区预填，主版本取第一个勾选项；只读项目版本可看不可选，服务端保存时逐项目校验管理权限。
- 「全部催办」按钮从工具条中部实心蓝改为右侧动作组内的轻量 tonal 按钮（铃铛 + 计数），与全屏图标同组；发布计划里的版本组改为按最新在前排序。
- 应用日志改为写文件：默认 `logs/hourglass.log`（相对工作目录，生产即 `/opt/hourglass/logs/hourglass.log`），按 50MB 轮转、保留 30 份、总量上限 2GB；`deploy.sh` 创建日志目录（hourglass 可写），重启后与校验阶段都要求日志已生成且非空。journald 仍保留标准输出。
- SSE 心跳写到已断开的连接时容器抛 `IOException: Broken pipe`，此前按未处理异常记 ERROR 并尝试写 JSON 错误体（再引发一次 `HttpMessageNotWritableException`）；现降为 debug，其它 `IOException` 仍返回 500。
- 部署改动检测补上 `yml / yaml / properties`：此前只改 `application.yml` 会被判为「无后端改动」而跳过 jar 发布，却在后续校验阶段报错中止。
- 验证：后端 910 测试 0 失败（新增断连与真实 IO 故障两个分支）；`deploy.sh` 语法检查通过；本地 8120 重启后生成 `logs/hourglass.log`，强杀 SSE 客户端后 30 秒内 0 行 ERROR。
- 发布记录（2026-11-11 11:03，`8d5a4e7`）：仅后端改动，`deploy.sh` 判定 jar＝发布、前端＝跳过、数据库＝跳过；jar 60,943,987 bytes / SHA256 前 16 `8b76cad4ad2f55fd`，服务 active、开机自启 enabled，入口 200、健康 `db=up`、管理员登录正常、JDBC 与配置库均为 `hourglass`、`AI_CRYPTO_KEY` 已配置、本次启动后 0 行 ERROR；`/opt/hourglass/logs/hourglass.log`（`hourglass:hourglass`，750）随启动写入，校验时 3,706 bytes。首次运行因上述改动检测漏判未发布 jar，校验发现日志缺失并中止，修正后重发；jar 已按服务器回读哈希核对，前端与未动的数据库不回读。
- 发布记录（2026-11-11 09:44，`04d5f1d`）：全部版本跨项目选版与催办按钮批次上线；前端 171 个文件、jar 556 个类与资源条目与本地逐条哈希一致，入口 200、健康 `db=up`，SW 保持 `hourglass-shell-v146`。0 次数据库改动。

## 2026-11-11 · 产品定位收敛与交付追溯内容重构

- 公开定位统一为「面向小型项目制研发团队的自托管研发交付工作台」，主张「让投入可解释，让交付可追溯」。撤回「市场独占」「工时自动出账」「发布记录等于客户验收或外部防篡改」等过强表述；客群、报价与容量明确为待验证假设，不写成已成交或已压测结论。
- README、产品说明、项目介绍、常见问题、快速上手、管理员指南、使用手册与接口契约同步真实边界：自动计时按工作日、个人时段与每日剩余额度折算，手工补记不套用这些裁剪规则；统计需对齐筛选与时间窗口，当前统计和历史快照可能不同；系统审计为最小集、默认保留 90 天且可配置；发布记录由人工确认，不执行部署、不自动验证流水线、不提供客户签认；迁移、SSO / 企微免登、公开 API Token、Git / CI 联动仍是当前缺口，不包装成永久原则。
- 重组 13 篇专栏与两篇独立博客，保留旧文件路径；前两篇不出现产品名，案例明确标注虚构，选型按约束判断而非人数或行业标签。重出 13 张封面、13 张信息图、排版预览与 4 张核心示意图，新增竞争比较图；同步帮助中心已有配图副本。
- 验证：`check-docs.py` 通过（副本同步、本地链接、表数量口径）；内部三份文档 30 个本地链接有效；13 篇正文与封面源标题一致，前两篇正文无产品名；32 张导出 PNG 可解码并已逐张或联系表查看版式；七份帮助正文与三份前端配图逐字节一致；`git diff --check` 通过。独立只读审阅完成并修正补记裁剪、统计一致性、JSON 范围与章节引用残留。未做客户访谈、竞品同任务实操或容量压测。
- 发布记录（2026-11-11 08:05，`0d0298f`）：仅前端改动，`deploy.sh` 判定 jar＝跳过、前端＝发布、数据库＝跳过；前端 171 个文件发布，包 SHA256 前 16 `5d92449e54485496`，线上 `sw.js` 为 `hourglass-shell-v146`（`13ea6ee59eab9daf`），入口 200、健康 `db=up`、管理员登录正常、JDBC 与配置均指向 `hourglass`。HTTP 回读 `user-guide.md`、6 份帮助文档、3 张示意图与 `sw.js` 共 11 个文件，SHA256 与本地逐一致（手册 `5873a78c5273dce8`；示意图 `52842cf3ec132867`、`3574aeda4adb5528`、`4b2da9f4de15f736`）。脚本第 5 步因服务自 07:06 启动后、发布前出现 14 行 SSE 心跳 `Broken pipe` 旧日志而报 ERROR 中止；独立复核错误时间为 07:11 与 07:13、早于 08:05 发布，08:00 之后 0 行 ERROR，与本次发布无关，未回滚，手工把 `.last-deploy.stamp` 推进到 08:05。0 次数据库改动、未重建 jar，不声明 jar SHA256。

## 2026-11-11 · 项目授权一致性与邀请并发加固

- 角色往返不再扩大可见范围：调整角色不再清空授权、也不改成员的项目授权模式。按项目分配的成员升为管理员再改回成员时，沿用此前的分配，缺失的「不可见」种子行会自动补齐；升级为管理员 / 查看者也不删已有授权。
- 「分配项目」批量保存放进同一事务，任一格失败整批回滚；审计与通知改为按「生效权限」比较，存量成员把某项目设回「可参与」不再落冗余行，也不再产生「看起来改了其实没变」的审计与通知。单格保存同样按生效权限判断是否通知。
- 邀请加锁：加入按「邀请行锁 → 用户行锁」串行化，同一用户并发重复加入只计一次；撤销与加入共用邀请行锁，撤销后在途的加入返回 404 并整体回滚。删除项目时同步清理指向它的邀请预分配。
- 邀请信息：`GET /api/invite/{code}` 新增预分配的「可参与 / 只读」项目数与 `alreadyMember`，已登录且已是成员时额外返回 `workspaceId`（未登录 / 非成员不暴露空间 ID）；邀请列表返回两项计数。加入页显示项目权限，已是成员时按钮改为「进入空间」。
- 前端：授权弹窗每次打开都取最新数据，按会话序号丢弃过期响应、加载完成前禁用确认，切换空间或成员角色变化后不会把旧数据提交到错误对象；项目可见范围矩阵与成员行的可见项目数按成员授权模式计算（新成员显示「尚未分配项目」）；调整角色后刷新成员列表与矩阵。共享空间的成员项目列表为空时提示「暂无可见项目，请联系空间主或管理员分配」，不再显示「新建第一个」；查看者全局只读、为空只可能是空间里还没有项目，提示改为「空间主或管理员创建项目后会显示在这里」。
- 复核修正：群机器人摘要只按**当前角色为成员**的「不可见」行排除项目——角色往返保留授权后，升为管理员 / 降为查看者的人名下会残留旧 none 行，此前会把这些项目误挡出群摘要；已离开空间的残留行同样不计入。单格保存的空间动态与审计改记生效权限中文名（可参与 / 只读 / 不可见）和成员姓名，不再出现 `default` / `none` 码值；调整角色、移出成员的审计同样写成员姓名而非内部 ID。加入页已是成员时说明改为「当前账号已在该空间」。
- 文档：快速上手新增「给成员分配项目」一步，常见问题新增「刚加入为什么项目列表是空的」，管理员指南与部署说明写明「先执行 `sql/66` 再换 jar」，接口契约补充角色接口、邀请字段与并发语义；ER 图补 `project_access_mode` 并重出完整高度，架构图同步重出，前端副本一并更新。
- 验证：后端 908 测试 0 失败（新增群摘要按当前角色排除的用例）；3 个前端 unit、`check-assets`、`check-docs`、baseline drift 通过；本地 8080/8081 用临时账号走通邀请预分配 → 加入（含重复加入幂等）→ 只看到已分配项目 → 角色往返保留授权 → 批量保存与非法批次整体回滚 → 单格保存 → 移出清空授权 → 重新加入不继承旧授权，并在浏览器验证成员空列表提示、分配弹窗、矩阵、邀请生成与加入页；临时账号、邀请与授权已清理（审计 / 登录日志按只追加保留）。SW v145。无新增数据库迁移；已于 2026-11-11 06:47 随 `fa8c2ec` 发布，回读见发布记录。

## 2026-11-10 · 新成员默认不参与项目，邀请时可预分配

- 成员的项目参与口径拆成两种：`all`（默认参与，存量成员全部保留，升级后不变）与 `assigned`（按项目分配，新成员使用）。`assigned` 成员没有显式授权的项目一律不可见，不再需要进空间后逐个设「不可见」。
- 生成邀请链接时可勾选加入后能访问的项目，并为每个项目选择「可参与 / 只读」；不勾选则加入后看不到任何项目。邀请上的预分配随加入事务一次性落库，多用途链接对每位新加入者应用同一组权限；已是成员再次打开链接不会覆盖其现有权限。
- 成员行新增「分配项目」：一次提交该成员在本空间的全部项目权限，只把实际变化的单元格计入审计与通知；空间设置里的项目可见范围矩阵同步改为「可参与 / 只读 / 不可见」三档，单格传空恢复该成员的默认口径。
- 成员新建项目时，创建者自动获得可参与；同空间其他 `assigned` 成员默认看不到这个新项目。项目负责人、任务负责人、创建人与显示名都不提升项目权限。
- 新增迁移 `sql/66_project_access_assigned.sql`（幂等）：`workspace_member.project_access_mode`、`invite_project_grant`，并为 `assigned` 成员补齐 `project_member.access='none'` 种子行；既有「不存在 none 记录」的列表 / 搜索 / 甘特 / 导出过滤无需改动。完整基线增至 54 张表。
- 后端 895 测试通过（新增邀请预分配、assigned 默认不可见、单格恢复默认、批量审计与通知、建项目种子、我的任务可写判定等用例）；3 个前端 unit、`check-assets`、`check-docs` 与 baseline drift 通过。本地以 curl 走通邀请预分配、隐藏项目 404、只读项目写入 403、批量调整单次通知、零预分配加入 0 项目与新项目可见性，并截图邀请与成员分配弹窗。SW v144；用户手册、项目介绍、接口契约与管理员指南同步，ER 图与架构图的表数量更新为 54。已于 2026-11-11 06:47 随 `fa8c2ec` 发布（先执行 `sql/66` 再换 jar），回读见发布记录。

## 2026-11-10 · 分支修改与删除权限统一为项目可写

- 分支页的删除入口从「仅空间主」放开到与后端一致：空间主、管理员、项目负责人或对该项目可写的成员都可删除分支；只读项目与查看者隐藏拖拽、状态菜单、编辑与删除入口，只读项目也不再出现在新建分支的项目下拉中。空间级公共分支由空间内非查看者维护。
- 后端删除仍先解绑关联工作项再清时间线与分支，权限继续由 `ProjectAccessService.assertWrite(项目)` 兜底；本次只改前端入口与提示，无数据库与后端行为变更。
- 用户手册第 10 章、17.1 权限矩阵、应用内权限说明与接口契约同步。check-assets、check-docs、3 个前端 unit 与后端分支定向测试通过；SW v143，与同一未发布批次共用。

## 2026-11-10 · 发布计划按工作项实时汇总涉及分支

- 发布工作区计划页在工作项选择器下方新增「计划涉及分支」实时区块：按当前勾选的工作项（未改动选择时按已保存计划的 `plannedTaskIds`）按 `branchId` 去重汇总，显示各分支的项数、目标分支、负责人与所属项目，并按待合并 → 待测试 → 开发中 → 已发布排序，同时给出各状态分支数。多版本计划复用所选版本并集的任务池，加载中或加载失败时只统计已加载部分并明确提示。
- 该区块只在前端按选择实时推导，不写库、不做快照、不新增表；选择或分支状态变化后随重算，避免计划里再存一份会漂移的分支状态。有权限时可直接点状态徽标修改分支本身（写入分支模块），无权限只读。
- 未关联分支的工作项、分支不可见 / 已删除的工作项、暂不可加载的工作项分别计数并提示，不混入已汇总分支，也不因缺数据而丢数。分支状态以分支模块为准，不代表「已合并」，不作为发布证据；计划完成仍以版本生产发布为准。
- 仅前端静态资源变更，无后端与数据库变更；check-assets、check-docs、前端 unit 与桌面 / 手机浏览器回归通过。SW v143，与「工作项内就地新建分支」「项目驾驶舱按模块统计」同属一个尚未提交 / 部署的批次。

## 2026-11-10 · 工作项内就地新建分支

- 工作项抽屉「更多关联 → 所属分支」新增「新建分支」入口：复用分支弹框并按当前项目预填所属项目，创建成功后自动选中，保存工作项后关联生效，不必先离开表单去分支页创建再回来。
- 分支下拉为空或找不到合适选项时，提示改为就地创建；只读项目隐藏入口，权限仍由后端写校验兜底。
- 就地新建时分支负责人默认沿用任务负责人（任务无负责人再回落当前用户），与交互原型一致；只读项目的分支提示改为“不能新建分支”，不再引导点击已隐藏的入口。
- 仅前端静态资源变更，无后端与数据库变更；check-assets、3 个前端 unit 与 check-docs 通过。SW v143（与模块统计、发布计划分支同一未发布批次）。

## 2026-11-10 · 项目驾驶舱按模块统计与就地维护

- 项目驾驶舱 KPI 卡下方新增「模块」面板：按 `task.category_id` 分组列出每个模块的工作项数（完成 / 总数）、进度、预估 / 实际 / 剩余工时、偏差与逾期 / 阻塞风险，并单列「未指定」与「合计」。模块与项目共用同一套统计函数，保证 Σ模块 + 未指定 = 项目合计；项目整体进度仍按全部工作项计算，不是模块百分比的平均。历史或已删除模块的 `category_id` 归入「未指定」，不会丢数。
- 面板内可直接新增模块、行尾垃圾桶就地删除并选择迁移目标（工作项与需求迁到目标模块，历史工时随工作项迁移；空模块删除不再要求选目标，文案改为「该模块暂无工作项」）；点模块行打开该模块的工作项表。
- 模块维护权限收敛为空间主、空间管理员，或该项目负责人且拥有项目写权限；查看者与普通成员只读，前端隐藏新增 / 删除入口，后端 `CategoryService` 统一拦截。设置页与项目编辑里的模块维护同步同一口径。
- 窄屏（≤760px）模块表改为卡片布局，模块名与删除按钮同一行，统计项两列排布，无横向溢出。
- 后端 878 测试通过（新增模块合计对账、0 工作项模块、未指定、权限与模块删除迁移用例）；3 个前端 unit、`check-assets`（83 项 SHELL / 73 个页面与模块引用 / 61 个模块文件）、`check-docs` 与 baseline drift 通过。无数据库结构变更。SW v143；接口契约、用户使用手册与帮助中心副本同步更新。

## 2026-11-10 · 需求池甘特阶段口径改为分行说明

- 甘特「?」从一段长段落改为七行阶段表：评审、排期、设计、开发、测试、完成、发布，每行给出起点 / 终点口径与结果形态（区间 / 单点 / 短条），左侧圆点与甘特图例同一配色；下方另列缺失不补、天数口径、并行与取消、范围与计划四条通用规则。
- 图例右侧新增第二个「?」入口，与工具条入口共用同一弹层；弹层宽度改为 300–460px 自适应，窄屏重新计算，避免长句在固定 280px 里频繁折行。
- SW v142；check-assets、check-docs、3 个前端 unit 与 baseline drift 通过；仅前端静态资源变更，无后端与数据库变更。

## 2026-11-10 · 发布计划支持跨版本 / 跨项目

- 发布计划从单版本对象升级为可覆盖多个版本、多个项目的计划对象：新增 `version_release_plan_version` 关联表与迁移 `sql/65_release_plan_versions.sql`，并回填现有计划；完整基线增至 53 张表，发布相关共六表。`version_release_plan.version_id` 保留为主 / 展示版本，实际发布记录仍归属单一版本，不做跨版本合并。
- 计划完成改为聚合判定：只有计划包含的全部版本都存在关联同一计划的成功生产 `deploy / redeploy` 时才完成；`test / staging`、`rollback` 与部分成功不计。没有关联行的历史计划按单版本处理，避免旧计划永远无法完成。
- 保持「一个版本生产只成功部署一次」：成功生产事件后不得更换制品，补丁走新 hotfix 版本；同一制品仍可 `redeploy`，也可对成功事件 `rollback`。计划任务范围取所选版本内容并集，实际范围始终只属当前版本。
- 计划编辑器新增按项目分组的版本选择器：当前版本固定包含，可再加入其他版本 / 项目；分组头实时显示「已选 / 可选」，选中行加主色侧边与复选框着色，标题同步所选版本与项目数。任务池随所选版本并集刷新，计划未保存状态纳入版本选择。发布日程改为标签化展示项目 / 版本，最多两枚，其余收进 `+N`，完整列表进 `title` 与读屏文本。点行打开该计划的发布工作区。
- 新增 `GET /api/release-plan-options`（可管理项目与版本）与 `GET /api/release-plan-tasks?versionIds=...`（版本内容并集）；计划写入校验全部版本所属项目的管理权限，并修正跨项目任务范围串入问题。
- 后端 870 测试通过（含多版本并集、跨项目完成门槛、历史计划兼容与新接口）；`check-assets`（83 项 SHELL / 61 个模块）、3 个前端 unit、`check-docs`、baseline drift 与预览稿重生成通过。SW v141。手册、接口契约、管理员指南、产品说明、项目介绍、常见问题、快速上手指南、README 与 SQL 说明同步更新。

## 2026-11-10 · 发布工作区改为计划 / 实际 / 历史 / 内容四页签

- 发布弹窗从一张约 2800px 的长表拆成四个页签：计划、实际、历史、版本内容，顶部页签常显并带数量；入口决定初始页：版本卡「计划与历史」进计划页，「记录实际发布」直达实际页。工具栏「发布计划」在项目有多个版本时先弹出「选择版本」，不再静默挑一个。
- 计划页增加就绪条件清单（时间、负责人、工作项等 5 项）与工作项选择器的搜索、状态筛选、全选可见、仅选已完成、清空、已选 / 总数；实际页把填写顺序与记录条件（执行人、制品、SHA256、目标键、实际范围等 6 项）放在表单顶部，缺项直接列出。
- 保存计划后保留当前页签与滚动位置，并显示「计划已保存（修订 N）→ 去记录实际发布」；点击切到实际页并聚焦第一个缺失字段。计划与实际时间输入统一按分钟记录，秒级差异不再误判为未保存改动。
- 手机端发布弹窗改为全屏，页签、输入框与按钮 ≥44px；底部 Tab 文字提升到 11px。修复发布弹窗页签吸顶时内容从上方漏出的问题。
- 修复刷新版本页时项目列表请求被更晚的刷新覆盖、页面误显示「还没有项目」的启动竞态；最终落地的项目列表会补一次同步。
- 更新手册与常见问题中的入口说明、发布工作区四页签与移动端行为，重拍版本 / 预览 / 历史桌面与手机配图。SW v138；check-assets、check-docs、3 个前端 unit 与桌面 / 手机浏览器回归通过；无后端与数据库变更。
- 复核补丁：计划页与发布页的校验提示只显示在各自页签内，切换页签不会串台；修改计划后自动收起「计划已保存」提示，避免覆盖未保存状态；工作项搜索标题改为不区分大小写；计划标题中的已选数量随勾选实时更新。
- 发布工作区补齐页签语义：每个页签绑定对应的 `tabpanel` 与 `aria-controls`，未选中页签移出 Tab 顺序，左右方向键循环切换、Home / End 跳到首末页；鼠标点击与「去记录实际发布」的初始聚焦行为保持不变。SW v139。

## 2026-11-10 · 复选框、开关与文件选择统一为自绘控件

- 复选框此前多数直接使用系统控件：个人设置、列偏好、版本工作项、通知偏好、计划用例等混用 15 / 16px，勾选色由 `accent-color` 决定；半选状态只有蓝底没有横线。现统一为 16px 圆角方块，自绘白色对勾与半选横线，补齐悬停、键盘焦点与禁用态。
- `.sw` 开关原来只在 `.blocked-row` 内生效，设置页「清除已保存的 Token」等位置仍显示为系统复选框；现抽成全局开关（34×20 胶囊），被阻塞保留橙色警示语义，其余使用主色。
- 邮箱输入补进表单控件选择器，与文本 / 日期 / 数字输入框同高同边框；文件选择改为虚线框 + 次级「选择文件」按钮；取色器去掉系统内描边，滑块统一轨道与滑块；数字微调、搜索清除、日期图标统一为跨平台小图标，顶栏全局搜索隐藏原生清除避免与自带清空按钮并排。
- SW v134；check-assets、3 个前端 unit 与浏览器回归（浅色 / 深色：设置、个人设置、项目弹窗、执行记录、文档弹窗、分支搜索）通过；无后端与数据库变更。

## 2026-11-10 · 下拉选择统一为同一套控件样式

- 全局排查原生 `<select>`：工作项抽屉的「所属项目 / 负责人」、发布计划与发布历史筛选、任务所属需求、模块、项目切换等此前各自为政——有的保留系统方角灰边与平台箭头，有的用实心三角，有的 26 / 30 / 32 / 34px 混用，同一屏里出现两三种选择框。
- 统一关掉原生外观，改为 16px chevron + 8px 圆角 + 1px 边框；普通表单 34px、工具栏 `mini-select` 30px、行内紧凑控件 26–30px，悬停 / 聚焦 / 禁用与输入框共用同一套令牌；深色主题单独提供浅色箭头，避免深底上看不清。
- 多选与带 `size` 的选择保留列表形态并补齐内边距；文档列表行内的状态选择保持无边框紧凑样式；修正若干用 `background` 简写把箭头背景重置掉的规则。预览稿重新生成。
- SW v134；check-assets 与浏览器回归（工作项抽屉、需求弹窗、项目弹窗、分支、报表、设置、深色主题）通过；无后端与数据库变更。

## 2026-11-10 · 需求池状态语义跟随卡片

- 「已拒绝 / 已取消」的差异说明从看板底部整段脚注移入对应卡片：已拒绝卡显示「评审不通过 · 可重新打开」，已取消卡显示「中途作废或暂不做 · 可恢复为已通过」；手机列表复用同一卡片模板，同样可见，不必滚到五列最底部。
- 取消原因不再沿用拒绝原因的危险色，改为中性底色；需求详情的状态说明与原因分区同步，历史保留与「交付以版本发布记录为准」的口径不变。
- 列头提示补齐历史保留与「不需要额外已完成状态」的口径。SW v134（与下拉、复选控件统一同批发布）；check-assets、2 个需求前端 unit 与预览稿截图通过。

## 2026-11-10 · 发布计划弹窗补齐字段说明与所选计划摘要

- 「发布计划 / 记录实际发布」弹窗的计划与实际事实字段补齐「?」说明，标注必填项与示例占位符（如制品写成 jar 名 + 提交号、SHA256 为 64 位十六进制）；说明统一走浮层提示，不会被弹窗层级盖住。
- 实际记录的关联计划下拉不按环境 / 状态硬过滤：偏差必须能如实记录，改为在选项上标出「环境 / 覆盖与当前不同」「未就绪 / 已取消 / 已完成」等会触发理由的情形，切换环境、覆盖或计划时标记实时重算。
- 原生下拉会截断长选项，因此在「本次关联计划」下方新增所选计划摘要行：完整显示计划时间、环境、覆盖、项数和编号；与当前实际不一致时列出差异并转为警示色，无计划时提示按紧急记录处理。摘要随计划、环境、覆盖变更即时刷新，窄屏自动换行、不撑破弹层。
- 计划编辑器同步改用带标签关联与说明的字段结构，修正嵌套可交互控件；就绪条件（计划时间、负责人、至少 1 个工作项）写进提示。SW v131；3 个前端 unit、check-assets / check-docs 通过。

## 2026-11-10 · 设置页工作流视觉与交互整理

- 看板列说明从 5 行长段落改为「正常计时 / 暂停计时 / 结束计时」三张规则卡，固定口径与删除行为收成一句；列名、处理规则、类型、操作增加列头与固定轨道，长列表不再左右漂移。
- 系统列用「系统」标签与规则锁定胶囊标识，规则用蓝 / 琥珀 / 灰三种语义色区分；「已完成」改为虚线只读行，右侧用锁盾替代禁用删除按钮，避免看起来像坏掉的控件。
- 列名输入改为浅底可编辑单元，悬停 / 聚焦显示描边；改名、改色、改规则保存后只更新当前行并显示保存态，不再整表骨架屏重载，减少闪烁与焦点丢失。
- 工作流面板新增「新增自定义列」分区；状态流转单元格与图例提升到 12.5px 并统一前景色；设置页 tab 与说明文字提升对比度，移动端 tab 横向滚动、列配置两行排布。
- SW v130；check-assets / check-docs 通过。

## 2026-11-10 · 工作项详情防误挽留：脏检查改为表单值比较

- 修正：打开工作项详情后不做任何修改、直接点遮罩空白也可能弹「放弃未保存的改动？」。原实现完全信任 `input` / `change` 事件里的布尔标记，浏览器补发的 change、版本/需求等下拉异步回填、重复点已选中的分段按钮都会把抽屉永久置脏，此后关闭或切页都会误挽留。
- 抽屉打开与保存成功时记录表单值基线；关闭、路由守卫与实时刷新改按「当前值是否真的不同于基线」判断。改回原值也会恢复干净，真实修改仍照常提示；同值点击不再标脏。
- 需求目标版本自动继承、日历按日新建的日期预填属于程序化回填，不计入用户改动；版本/发现版本/史诗/需求/文档/分支等异步下拉就绪时把回填值吸收为基线，避免「刚打开就被判脏」。
- Chrome 回归覆盖：打开→空白、同值优先级点击、伪 change 事件、保存并继续、路由守卫、新建工作项、日历预填；3 个前端 unit 通过。SW v129。

## 2026-11-10 · 系统列处理规则收口：测试列可配置，已完成只读展示

- 看板列设置页改为展示 5 个系统列：待处理、进行中、待测试、测试中、已完成；「已完成」以只读行呈现（结束计时、不计逾期），不再被静默过滤。
- 系统列处理规则口径统一：待处理（不计时、计逾期）、进行中（正常计时）、已完成（结束计时、不计逾期）固定；待测试、测试中与自定义列可调整。修正此前“所有内置列规则都不可改”的实现，以及文案只提到待处理/进行中、漏掉测试列的问题。
- 修正看板快捷改名/改色请求未带 `processingRule` 时，后端把待测试/测试中规则重置为 `normal` 的回归；现在省略该字段表示保持原规则。固定列的库内规则统一为 `normal`，删除「已完成」返回 400 而不是“列不存在”。
- 修正抽屉改列预览取规则时误用原列旧规则的问题：目标列规则改从列定义读取，避免改到待测试/测试中/已完成时逾期提示与自动开表提示判断错误。
- 规则变更只影响之后的手动开始与移列，不会自动停止已经运行的计时；移入不可计时列仍会停表。处理规则只影响计时与逾期，不影响流程停留在制统计。
- 接口契约、两份使用手册与状态流转预览同步；SW v128，后端 866 项测试全部通过。无数据库结构变更，不需要增量 SQL。

## 2026-11-10 · 线上 payload 校正：部署提交号收拢为本节唯一事实源

- 同一天线上前端 payload 连续换版 `124ce05` → `331e2f0` → `8b44737`，而 17 个文档副本（README 中 / 英、deploy/README、用户手册、产品说明、项目介绍、常见问题、快速上手、接口契约、管理员指南、分析报告及其 frontend 镜像）仍把 `124ce05`／SW v120 当作当前状态，帮助中心与线上互相矛盾。本轮把「当前部署在哪个提交」收拢到本节：正文不再内联提交号，统一指向最新一条发布记录；`124ce05`、SW v120、jar SHA256 等只保留在显式标注时点的历史记录里（提交号出现次数 61 → 45，减少的 16 处全是当前状态声明）。
- 发布记录（本条时点）：2026-11-10 11:31 只读 HTTP 回读，`http://43.156.155.204/hourglass/` 的 169 个前端文件全部 200，字节 / SHA256 与提交 `8b44737` 逐个匹配（169 / 169），`sw.js` 为 `hourglass-shell-v125`，`/api/health` 返回 `db=up`。本轮未做主机内文件读取，因此不声明 jar 的提交号与 SHA256（核验需单独点名 43.156.155.204 的授权）；0 次生产写入、0 次数据库改动、0 次数据迁移。
- 发布记录（2026-11-10 12:15，`97a8736`）：`deploy.sh` 判定 jar + 前端、数据库跳过（0 次结构/数据变更）；部署后 `/api/health` 返回 `db=up`，线上 `sw.js` 为 `hourglass-shell-v130`，只读回读 `js/core/task-drawer.js`、`js/views/settings.js` 的 SHA256 前 16 位与本地提交一致（`8dc95f81903e3a7f`、`5686f63952351e96`）。jar 的本地/线上哈希由脚本第 5 步校验通过；本轮未做主机内文件读取，不声明 jar SHA256。
- 发布记录（2026-11-10 13:03，`cad4809`）：只改前端（`phase.js` / `views.css` / `sw.js`），`deploy.sh` 判定 jar＝跳过、前端＝发布、数据库＝跳过；入口 200、健康 `db=up`、管理员登录 `code:0`；线上 `sw.js` 为 `hourglass-shell-v131`，HTTP 回读 `js/views/phase.js`、`css/views.css`、`sw.js` 的 SHA256 前 16 位与本地一致（`2625b85b56984eb6`、`7b3cc0c932b571e9`、`715f026bd1496059`）。脚本第 5 步因前端发布不重启服务、`journalctl --since` 取到 12:25 启动后的 SSE 客户端断开（Broken pipe）旧日志而报 28 行 ERROR 中止；独立复核确认 12:55 之后 0 行 ERROR、与本次发布无关，手工把 `.last-deploy.stamp` 推进到 13:03。0 次数据库改动、未重建 jar，不声明 jar SHA256。
- 发布记录（2026-11-10 16:41，内容对应 `7c96828`）：跨版本 / 跨项目发布计划批次在 16:40 由并行工作区触发部署，随后补提交 `7c96828`；部署内容与提交一致，因此未重复发布（`deploy.sh --dry-run` 判定无改动）。本次 jar + 前端 + `sql/65` 全发：整库备份后建 `version_release_plan_version` 并回填 33 行（现有计划 33 条），库 52 → 53 表。服务 16:41:55 重启，jar 60,924,068 bytes / SHA256 前 16 `d3f88b37de6c7559`；入口 200、健康 `db=up`；`/api/release-plan-options`、`/api/release-plan-tasks` 未登录均返回 401（路由已生效）；线上 `sw.js` 为 `hourglass-shell-v141`，`js/views/phase.js`、`css/views.css` SHA256 前 16 与本地一致（`7c5eb96db47752a9`、`60525d2e43be7249`）；重启后 0 行 ERROR。`.last-deploy.stamp` 为 16:40。
- 发布记录（2026-11-11 06:47，`fa8c2ec`）：新成员默认不参与项目与邀请预分配批次，`deploy.sh` 判定 jar + 前端 + `sql/66` 全发；整库与附件备份校验通过（备份时 53 表），先执行 66 再换 jar，库 53 → 54 表。服务重启 active、开机自启 enabled，jar 60,940,108 bytes / SHA256 前 16 `cbd9d25a2c7dc859`，前端包 SHA256 前 16 `38383ecea46c97b7`；入口 200、健康 `db=up`、管理员登录正常、JDBC 与配置库均为 `hourglass`、`AI_CRYPTO_KEY` 已配置、本次启动后 0 行 ERROR；线上 `sw.js` 为 `hourglass-shell-v145`（SHA256 前 16 `67d4ae32af4b6499`），前端 171 个文件发布。`.last-deploy.stamp` 为 2026-11-11 06:47:10。
- 发布记录（2026-11-10 15:06，`329a0a8`）：发布工作区四页签、表单控件与下拉统一、需求池状态说明、项目列表竞态修复及文档配图，全部为前端改动；`deploy.sh` 判定 jar＝跳过、前端＝发布、数据库＝跳过。入口 200、健康 `db=up`、管理员登录正常、JDBC 与配置库均为 `hourglass`、`AI_CRYPTO_KEY` 已配置；线上 `sw.js` 为 `hourglass-shell-v140`，HTTP 回读 `js/views/phase.js`、`css/views.css`、`css/components.css`、`js/core/app.js`、`sw.js` 的 SHA256 前 16 位与本地提交一致（`3097767a18a378c5`、`ec8c63140ae4d79f`、`6e2d64d7a2bbcb3d`、`dfb945f7677e09e1`、`d66656de8bc884c2`）。
- 脚本第 5 步因前端发布不重启服务、`journalctl --since` 取到 12:25 启动以来的 SSE 心跳写入已断开连接（`SseService.heartbeat` Broken pipe）旧日志，报 91 行 ERROR 中止；独立复核最后一条为 14:51:08、早于本次发布，15:00 之后 0 行 ERROR，与本次发布无关，手工把 `.last-deploy.stamp` 推进到 15:07。0 次数据库改动、未重建 jar，不声明 jar SHA256。
- 规范：此后每次部署在本节追加一条记录，写明 commit／SW／jar SHA256／前端回读结果／数据库变更；功能文档只描述行为与口径，不复制提交号，避免再次出现「文档说 A、线上是 B」。
- 遗留：`docs/audit` 两张推荐图的 DOT／SVG 标题仍写「已部署 124ce05」，属图表产物的历史时点标注，本轮未重渲染。

## 2026-11-10 · 版本页新增发布日程、发布弹窗精简

- 版本页新增「发布日程」：跨项目汇总发布计划，默认按计划时间升序、只看未完成（草稿 + 就绪），可按项目 / 环境 / 状态 / 时间范围筛选；点击任意一行回到该版本的「内容 / 发布计划 / 发布历史」弹窗。归档项目不进入日程。
- 新增只读接口 `GET /api/release-plans`（`from/to/project/env/status`，最多 500 条），沿用项目可见范围过滤，不返回计划任务明细。
- 发布弹窗把「实际发布事实」拆成主表单与「高级与异常字段」：关联计划、发生时间、环境、结果、执行人、制品、SHA256、目标键与明确实际范围常显；覆盖、操作、关联事件、偏差理由、说明与失败原因默认收起，选到重部署 / 回滚、非全量覆盖、失败或预览提示偏差时自动展开。
- 新增日程筛选与参数校验单测；帮助中心与接口契约同步；SW v127。

## 2026-11-10 · 发布前校正：测试列统计口径、迁移排序与部署字符集

- 分析页的「待处理 / 进行中」改为按看板列的处理规则归桶（与项目卡片、`TaskCalc.statusBucket` 一致）：待测试计入待处理，测试中计入进行中，不再落进「其他列」；「其他列」只保留处理规则为「结束计时」的列。
- `sql/64_task_test_flow.sql` 的排序顺延只在「已有待测试、缺测试中」时补位；新库同时插入两列时不再多顺延一格，避免 sort_order 出现空号。
- `deploy/deploy.sh` 执行增量 SQL 时显式加 `--default-character-set=utf8mb4`，防止非 utf8mb4 客户端把「待测试 / 测试中」写坏。
- 需求池甘特帮助文案改为「工作项停在测试中」才算测试进行中；只有进入测试中才记录开始测试，停在待测试不伪造测试起点。
- 新增测试窗口与状态归桶单测；Java 855 tests / 0 failures，3 个前端 unit、check-assets、check-docs 与基线收敛检查通过。

## 2026-11-10 · 工作项详情抽屉右侧重排

- 编辑态首屏新增速览条：状态（可直接切换，与底部状态入口共用列菜单）、进度、实际 / 预估工时、截止（含「今天 / 明天 / N 天后 / 逾期 N 天」）、测试窗口。此前这些信息分散在左栏「计划」卡片与头部副标题里，需要滚动才能确认。
- 归属条在编辑态隐藏「所在列」下拉，避免与速览条状态重复；新建态仍保留，用于选择创建到哪一列。
- 右侧栏顺序调整为「来源需求 → 关联（计划版本、关联需求常显；史诗 / 分支 / 文档收进「更多关联」折叠）→ 生产发布事实（无发布数据时整卡隐藏）→ 评论」，不再让空白的发布卡占住首屏。
- 右栏统一紧凑排版：卡片内边距 12/13px、标题 13px、字段标签 12px，说明文字缩短并降低到 11.5px，字段间距收紧到 10px。
- SW v125。

## 2026-11-10 · 评审问题批量修复：需求池、测试流转与项目穿透

- 排期弹窗的优先级下拉不再写死 P0/P1/P2，改为按当前空间的优先级显示名动态生成，改配置后重新打开即生效。
- 需求池按「待评审 / 已通过 / 已排期 / 已拒绝 / 已取消」五列横向展示，已取消不再与待评审同列；整张卡片可点开详情，非法拖拽会提示具体原因和允许的目标，底部补充已拒绝与已取消的区别：两者都保留历史，不需要额外「已完成」状态，是否交付以版本发布记录为准。
- 全局健康度卡片的完成率圆环可点击，打开该项目「全部工作项」明细；明细按阶段展示时新增「负责人」列。
- 项目列表与表格中的项目名可直接进入项目驾驶舱；阶段视图工具栏新增「发布计划」，直接打开当前项目最相关版本的发布计划与实际记录；版本弹窗顶部显示所属项目，版本/发布记录变更会清掉项目驾驶舱的交付资源缓存。
- 新增标准测试流程：看板内置「待测试」「测试中」两列（不可删除、可改名），进入测试中自动记录开始测试，转出时记录结束测试；从测试中退回待处理/进行中需填原因。详情抽屉展示测试窗口，需求池甘特图的测试阶段合并用例执行与工作项测试窗口，两者取最早开始、最晚结束。
- 看板卡片改为紧凑排版：减小卡片内边距、标题字号与标签尺寸，用户故事不再占用过高空间。
- 数据库：新增 `sql/64_task_test_flow.sql`（`task.test_started_at/test_finished_at` 与每个空间的标准测试列），基线同步；JSON 备份导出/恢复包含测试时间。Java 849 tests / 0 failures；本地 8120 + 8121 已验证列定义、测试时间写入、退回原因、抽屉测试窗口、甘特测试段与版本/发布计划入口。SW v124。

## 2026-11-10 · 状态流转对齐、模块入口与看板卡片文案

- 设置 → 工作流 → 状态流转：表头改为与格子居中对齐，列名不再落在列首而格子落在列中；「需因」统一显示为「需填原因」，与图例和右上角统计口径一致。
- 设置 → 工作流新增「模块」面板：先选择项目，再添加、改名、改色、排序或删除模块（删除需选择同项目迁移目标，仅空间主可删）。此前模块只能从「编辑项目」弹窗进入，入口不可发现；工作项与需求仍按项目选择模块。
- 看板卡片元信息补语义：远期截止日期由「11-16」改为「截止 11-16」，子任务进度由「0/2」改为「子任务 0/2」，悬停提示同步为「子任务（检查清单）完成 0/2」。
- 帮助文档同步模块挂项目的口径；SW v123。

## 2026-11-10 · A–E 生产交付（未另发版本标签）

A–E 已实施并实际部署 `124ce05`（已正常 commit / push），完整生产模拟、生产只读验收及 52 表备份空库恢复验证完成；本地正确性门禁、真实 headless Chrome 1440/390px 仿真、权限与未知请求恢复已有完成证据，七对 delivery PNG 已重拍、SHA256 配对一致并视觉查看。**生产 Chrome 1440/390px、24 次入口导航、93 项有效断言通过，0 runtime/console/HTTP 错误；该生产证据独立于本地仿真与 API 验收。**原库重建是用户本次单独明确授权，不是日常部署的默认删库许可。

### 需求排期与发布闭环（已部署）

- 需求目标版本默认可空；正式排期由管理者选择同项目未发布版本。计划起止独立于期望日期；调期、撤排、取消、恢复需原因与乐观 revision。新增 `canceled`，恢复到 `pass` 并清目标版本；取消不取消任务，调期不自动改旧任务。
- 仅 Task 的当前计划版本改为 M:N，读写响应使用 `versionIds/versionNames` 数组；保存省略 / null 保留、`[]` 解绑，显式变更需原因与权限。Demand / TestPlan 仍是单目标 `versionId`；需求调期不改旧任务。
- 发布徽标只读，由成功 production 实际记录推导，`publishSource=record`，含 `publishedAt/publishedReleaseId/everPublished/publicationState/publicationTargets`；状态为 unpublished/effective/partial/rolled_back/unknown。取消人工标记 / 撤标；test/staging 或失败不代表生产已发布。
- 一个版本支持多个独立计划、失败重试、多次成功、redeploy、rollback；成功事实冻结内容关联而非任务完成 / 回退 / 计时。rollback 追加事件、按目标撤销关联记录的引用范围，保留 ever 历史及后续不同成功，不解锁内容关联。
- 版本内容、计划 plannedTaskIds、实际 actualTaskIds 三范围分开；计划完成不可改，后续新计划或有偏离理由的紧急无计划事实。实际 context 明确发生时间（带 UTC offset，与 recordedAt 分开）、环境、目标、覆盖、制品及 SHA256、操作、关联事件、执行人与唯一 ≤500 项任务数组；预览显示 not_selected、候选与警告，不静默排除未完成等实际事实，未完成事实需管理权限及偏离理由。
- 发布管理仅空间 owner/admin 或项目负责人且可写，提交时重新检查；任务负责人无整版本权，计划负责人元数据不赋权，releasedBy 固定服务器当前登录者。评审仍仅 workspace owner；显式任务改版由管理者或任务负责人按权限操作，不能绕过冻结。
- 计划列表 / 新建使用 GET/POST release-plans，更新选定计划 PUT release-plan 带 id+revision；preview/release 显式 context，确认另带 result/notes/failureReason/idempotencyKey/planRevision/scopeToken，返回 VersionRelease。未知结果 sessionStorage 保留同 body/key，先 GET release-records?key=...，再同请求重试，明确结果后决定新键，不因刷新清理；任务 release-records 返回全部可见事件。
- 版本 / 计划 / 实际不可变快照与当前工时分开，M:N 和多事件不放大全局工时；需求取消不抹历史，零任务不能 100% 验收。JSON 搬运任务数组、version.startDate、需求日期与 canceled，不转移正式发布证据；正式证据用完整数据库备份恢复，删除 / 覆盖导入继续保护证据。不新增迭代模块、不做历史迁移。
- 保留既有需求空目标排期及抽屉并发 / 生命周期规则，JSON 仅接受 v13 工作项搬运，不为历史备份增加兼容。六组使用说明与 frontend 正文副本同步；只有七对本地 delivery PNG 是仓库本轮真实浏览器新图，生产四张私有验证截图未入库，已重拍、配对 SHA256 一致并视觉查看，旧 overview 图仍为历史布局。具体接口见 `docs/接口契约.md`。
- 浏览器收尾修正：计划 plannedAt 保留本地墙钟，不转 UTC 错移；输入零秒精度归一不会误报计划脏改动，date-only 不伪造时分秒；预览明确分列 selected / omitted；移动端关闭按钮 sticky 可达。事件处理项次、生产曾交付去重数和当前生效数分别显示，不推断待交付数；SW v120。
- 后台全量验证：Java 8 `test + package` 成功，821 tests / 0 failures / 0 errors / 0 skipped；514 files source parity 对应当时 `124ce05` 发布候选（含测试，比较时排除旧无引用 TaskPublishRequest DTO），不是当前 HEAD。`2d7fe2e` 为其他会话后续提交，仅包含该旧 DTO 与部署 COPYFILE_DISABLE=1 / 递归权限修正，已在 origin/main；DTO 不再是未跟踪文件。该轮生产 payload 为经上述全量测试的 `124ce05`，不对并行变更作全量正确性声明。
- 真实 API / MySQL 集成：run=`afca027b3341` 的 14 mandatory 场景全部完成，484 passed / 0 failed / 0 unverified，包含 SQL 故障、并发、锁等待期间权限撤销、JSON 原子往返、完整 mysqldump + 空库恢复及五表内容 / 键比较；自建 8 users / 12 workspaces，清理后 remaining=0，原数据保持。此清理范围不包含 full demo 或保留的浏览器 fixture。
- 本地 full 独立新 namespace 模拟：8 users / 4 spaces / 11 projects / 33 versions / 66 demands / 275 tasks / 792 timeLogs / 44 releasePlans / 66 events，990 回读 checks 通过。这些是本地模拟，不是生产部署或 production full seed。
- 真实 headless Chrome 最终结果（backend 8120 / frontend 8121）：12 个导航入口，1440/390px，72 assertions；权限 29；恢复 27 / 3 场景（响应丢失、请求丢失及之后页面刷新 + 原键查询失败，保留完整原 body/key，查询失败不盲重试）；planTime 6；截图检查 16。安全摘要 `/tmp/hourglass-ae-validation-20261110-main-7fc2/final-validation-results.json` 为 ok=true；移动端是仿真，不是物理手机实测。
- 先前 desktop 20 / mobile 12 golden assertions 未重跑，本轮各 3 个 LIVE 记录 / task-state 证据检查通过。最终复跑未建新空间，1 个自建浏览器 fixture 空间保留在本地作正式证据，不能称全部本地数据清理。
- JS syntax 107 files / 0 failures，3 unit suites passed / 0 failed；3 SVG 视觉确认；部署安全隔离 212 项（含 73 段脚本语法）、文档 14 checker tests 与 baseline convergence 16 项分别通过。Java 821、SQL 484、回读 990 与各浏览器 / 专项计数独立，不相加成一个 suite，也不累计旧 golden。
- 实际发布：`124ce05` 已正常 commit / push，生产 jar SHA256=`bd930b8caf43914d4af929ced29a9cb526170f35542f378c3b7ba638c2b46df5`；169 个生产前端文件 HTTP 200，字节 / SHA 与 `124ce05` archive 匹配，SW v120。首次 deploy.sh 因 umask 077 的前端 700 / 600 权限导致 403 / 500 中止；实际权限已修为目录 755 / 文件 644，AppleDouble 元数据移入受限备份，独立完整回读通过，不能称原 deploy.sh exit 0。该 169 文件与 `124ce05` 的匹配是发布当时状态，其后线上帮助正文与 `help.html` 另有单独同步，见下两条。
- 线上帮助正文同步：六份 frontend 帮助 md 按 `b5de0ea` 发布（非重部署 jar / DB / 并行业务改动），旧正文备份在受限目录 `help-before-b5de0ea`，169 文件 filesystem 与 HTTP 200 / SHA256 全量回读通过，jar SHA、service active、44 / 66 / 143 计数不变、0 数据库写入；真实 Chrome 1440/390px 共 12 次文档切换校验标题 / 目录 / 下载 / 正文与 0 runtime-console-HTTP 错误（等待 `loadedId` 与 fetch 后 DOM 就绪，替代早期仅比 hash 的快速 harness）。窄屏 5 份文档存在长内容横向溢出，登记为待优化，未改页面样式。
- 帮助中心窄屏修复：`eadae98` 给 `.manual` 增加 `overflow-wrap:break-word`，长 SHA256、接口路径与英文标识不再把 390px 页面撑到 573–629px 并产生整页横向滚动；本地 390 / 614 / 1440px × 6 文档共 18 项与生产 390 / 1440px × 6 文档共 12 项校验通过（文档宽度等于视口、内容不出卡片、目录 / 下载 / 正文与 SHA 文本不变、0 错误）。线上仅原子替换 `help.html`，旧文件备份在 `help-before-eadae98`，记录 `help-layout-sync-eadae98.json`；因此 `help.html` 有意偏离 `124ce05` archive，其余 168 文件仍匹配，jar / DB 与 44 / 66 / 143 计数不变、0 数据库写入。快速上手指南两个 22px 标题仍有约 9px 进入卡片右内边距（不裁剪、不产生页面滚动），未改标题字号。
- 原库重建：用户最新明确单独授权替代新库-only 方案。原 `hourglass` 46 表先受限备份并恢复验证，再 DROP / CREATE 为 52 表；最终认证 JDBC 与 `DB_NAME=hourglass`，`hourglass_20261110` 保留额外回退点。原历史数据保存在备份中，不再原表在线保留；不做历史迁移、不新增迭代，正常脚本仍只支持新空库，此次不是默认部署删库授权。
- 完整生产模拟完成：8 模拟用户（另有 admin）、4 共享空间（另有自动个人空间）、11 项目、33 版本、66 需求、11 分支、275 任务（11 Epic / 264 非 Epic）、528 子任务、264 评论、792 工时、44 文档 / 44 用例 / 44 执行 / 11 测试计划 / 11 附件 / 11 视图、44 发布计划 / 66 实际事件 / 143 事件范围快照 / 121 计划成员 / 121 实际成员。非 Epic 徽标为 effective 22 / rolled_back 11 / partial 11 / unpublished 220；不与本地 full demo 混算。
- 生产只读验收：1747 GET / 3 login，7463 有效断言 / 0 失败 / 0 API 错误，无生产变更测试。原执行 8255 含 792 被替换的 harness 日期断言（初 264 失败因误把 UTC manifest 11-09 当本地业务日 11-10）；日期纠正后 0 失败，各计数不可加总。66 产物 SHA 与 44 plan raw UTF-8 SHA 核对；事件 canonical SHA256=`6a085c9735107c21e8fcd56f92769732d552771d88ec508e48f5bf325383490c` 连续三次稳定。全局工时 38940 分钟，版本卡 39930=38940+990 跨版本重叠，不是全局放大。
- 独立生产 Chrome 验收：主代理真实生产浏览器自然启动，安全结果 `/tmp/hourglass-ae-validation-20261110-main-7fc2/production-browser-results.json` 为 **ok=true；12 入口 × 1440/390px＝24 次导航；93 项有效断言全部通过；0 runtime/console/HTTP 错误**。仅读生产业务数据（登录 / 空间偏好为许可写操作），未新增 / 更改业务 fixture；4 张私有 PNG 已由主代理逐图查看，仅用于本次验证、未入库；移动端是仿真，非物理手机。早期 harness 抢先 import 模块和错误预期 UTC UI 日已替换；最终使用自然启动与本地显示 / UTC API 分别校验，不把早期失败计入 93。本组不与本地导航 72 / 权限 29 / 恢复 27 / planTime 6 / 截图 16 或只读 API 计数合并。
- 备份恢复：保护目录 `/opt/hourglass/backup/original-rebuild-20261109T224234-d2f13f0fc2d36d2b` 含 `original-hourglass.sql.gz`（原 46 表历史）与 `production-complete.sql.gz`（完整 52 表模拟）。完整生产 SQL 已恢复到主代理自建空库，INSERT 快照逐字节一致，52 表 / 536 列 / 328 索引 / 119 键元数据、捕获的 DDL 自增快照一致；MySQL 字符集规范化使原始 DDL dump 文本不逐字节相同，不能称整个 DDL 文本一致。软件-only 回退不足，需匹配 SQL 恢复且单独授权。manifest 与凭据仅服务器 600，env / backup.cnf 600，既有 AUTH / DB 密码与 AI key 未改；每日 cron 未确认安装。

### 数据库注意

- 完整基线包含 52 张表；`sql/63_delivery_release.sql` 仅增加列与创建 `version_release_plan`、`version_release_plan_task`、`version_release`、`version_release_item`、`version_log` 五张表，不回填、不清空旧数据、不构造历史发布记录。version_task 存当前任务 M:N 计划版本集合，plan_task 存独立计划任务范围，不代表实际交付证据。
- 本轮最新授权为原 `hourglass` 46 表受限备份与恢复验证后重建为 52 表，替代新库-only 方案；原历史只在备份中保留，不回放 61/62、不迁移旧历史。完整基线会重建表，不是幂等无损脚本，正常部署脚本仍只支持新空库，不得把此次单独授权当作在已有库随意重跑许可。61/62 的破坏性说明仍有效：前者丢弃模块名称文本列，后者删除旧空间级模块并清空任务 / 需求的模块引用，均不做历史回填。

### 新增

- 项目档案：负责人、计划起止、项目目标与归档端到端打通（`sql/50_project_profile.sql`），项目驾驶舱展示简报与风险信号
- 项目模板与测试模块（`sql/49_project_template_test_module.sql`）
- 统一搜索：跨需求、任务、文档、用例的全局检索入口与命令面板
- 操作审计日志（`sql/53_audit_log.sql`）与系统信息：管理员设置页新增「系统」页签，审计支持筛选与 CSV 导出，非管理员访问返回 403
- 站内通知引用（`sql/51_notification_ref.sql`）与邮件表排序规则修正（`sql/52_mail_collation.sql`）
- 测试计划与批量执行（`sql/55_test_plan.sql`）：测试视图新增「测试计划」页签，圈选用例后批量记录通过/失败/阻塞、按版本关联留痕，已完成计划锁定为快照，支持导出计划报告 CSV
- 测试用例 CSV 导入导出：模板下载、按项目导出（步骤展开为「操作 => 预期」）、批量导入（单次 ≤1000 行，逐行错误报告，不影响其余行）
- 状态流转矩阵（`sql/60_column_transition.sql`）与列级处理规则（`sql/57_processing_rule.sql`）：按「来源列 × 目标列」配置允许 / 需填原因 / 禁止，默认全部允许；拖拽、批量、行内菜单、抽屉与重开等入口统一由后端校验，需原因返回 412、禁止返回 422，空间主 / 管理员可强制移动
- 通知面板新增「查看全部消息」入口，与手机端「消息」tab 指向同一完整消息页
- 真实附件与通知：评论支持上传附件（图片/PDF/Office/txt/md/zip，单个 ≤10MB、最多 5 个），评论删除与任务清理时附件记录和文件一并回收（`attachment.target_kind = comment`）
- 附件统一在线预览弹框：工作项详情里点附件缩略图或文件名直接打开，不再跳新标签页。图片支持放大缩小（按钮 / 滚轮 / 双击切换实际像素）、左右旋转 90°、按住拖拽平移与一键复位（快捷键 `+` `-` `0` `R` / `Shift+R`）；PDF 用浏览器内置查看器；Markdown / txt / Word 沿用原有渲染，`.xlsx` 仍打开可编辑表格；zip、ppt 等不可预览类型保留下载
- 透视查询：周回顾新增「完成透视」，可切换行/列维度与指标，带行列合计；格子、行/列合计均可点击打开对应任务清单
- 下钻补齐：测试用例覆盖矩阵与测试报告的「需求覆盖」行可打开需求详情，报告失败/阻塞用例标题可直接打开用例；风险页成员超载横幅跳转成员负载；分支汇总每档可直接按状态筛选；移动端团队视图的逾期/阻塞与成员负载行可查看任务；报表「完成记录」的月度清单标题可打开工作项
- 成员负载「按周」视图支持穿透：点击成员、某天工时或本周合计打开计时明细（日期 / 工作项 / 项目 / 耗时），点击「上周对比」差异数字查看上周明细，记录行可直接打开工作项；负载接口新增 `weekStart` / `lastWeekStart` 与成员级 `weekLogs` / `lastWeekLogs`
- 列表视图二级分组（如项目 → 状态）与「隐藏已完成」开关，随视图保存并支持折叠
- 分支视图新增列表模式（分支/状态/负责人/项目/目标分支/工作项/停留/更新时间），列表下自动隐藏分组按钮
- 测试「用例」页新增「使用说明」问号：解释用例、测试计划、覆盖矩阵、报告的关系与分页/圈选口径
- 账号停用/启用（`sql/54_account_disabled.sql`）：管理员可在成员菜单停用账号，被停用账号会话即时踢出、登录时明确提示；不能停用当前登录账号，且必须至少保留一名可用管理员
- 导航使用记录：浏览器本机记录各视图的进入次数与停留时长（localStorage，不上传），设置页可导出 CSV，用来判断 12 个入口是否真的被使用

### 变更

- 项目驾驶舱新增「交付资源」聚合：按项目显示文档、测试用例 / 测试计划与版本数量，点击直接带着项目上下文进入对应视图
- 成员负载新增「导出本月工时」：按自然月导出成员计划工时、实际工时与投入率 CSV
- 成员负载移除独立「透视」页签：点击成员打开负载抽屉，按「成员 → 项目 → 工作项」逐层穿透，工作项行可打开详情；抽屉内保留本周 / 上周计时明细与按天下钻
- **许可从 CC BY-NC 4.0 改为 PolyForm Noncommercial License 1.0.0**：源码可用、禁止商用，商业场景需另行取得商业授权；新增 `NOTICE` 与 `THIRD-PARTY-NOTICES.md`，README 中英文与产品说明的许可段落统一
- UI/UX 体验修复三批共 18 项：未保存保护与保存竞态、失败伪装空态、批量操作结果虚报、弹窗脏检查守卫、文档加载与导入失败恢复、viewer 只读设置、统一提交快捷键、任务保存并继续、移动端首屏与全局搜索、需求池动作密度、日历对比度、分支空态、分享无 token 错误页等
- 文档弹窗支持从 Word（.docx）创建，Word 正文可导入为需求文档
- 项目删除保护：删除接口要求携带与项目名完全一致的 `confirm` 参数，新增 `delete-impact` 影响预览（任务/文档/版本/需求池/用例与计划）；确认框列出将被连带删除的数据数量，测试计划随项目一并清理
- **导航信息架构重构**：侧栏收敛为 4 组 12 项（我的 / 规划 / 交付 / 洞察）；同一业务域的多个视图统一收到标题下方二级导航——工作项（看板/列表/日历/甘特）、项目（项目列表/全局健康度）、测试（用例/测试计划/覆盖矩阵/测试报告）、报表（趋势与分布/完成记录/流程体检/交付图表）；旧 hash（`#/board`、`#/portfolio`、`#/stats` 等）全部直达并正确高亮
- 看板、列表、日历、甘特统一由二级导航切换，移除筛选栏右侧与移动端筛选摘要行的「看板 / 列表」布局开关；筛选条件、保存视图与工作项详情仍在视图间共用
- 新增完整消息页（`#/messages`），与通知面板共用同一份数据与点击处理；移动端底部 tab 为「我的工作 / 工作项 / 项目 / 消息 / 我的」，与桌面入口同名
- 设置页 9 个页签合并为 6 组（空间 / 成员与权限 / 工作流 / 通知与集成 / 数据与审计 / 平台），旧页签名继续兼容；「平台」组仅平台管理员可见
- 顶栏 GitHub、帮助中心、快捷键帮助合并为一个「?」菜单；快捷键 `g` 组合补齐新入口
- 需求文档拆分「发布状态」与「工作流状态」：标题旁徽标只表示草稿/已发布，状态列表示草稿/进行中/已完成；保存时校验状态取值，历史非法值显示为「未设置」并由 `sql/56_req_doc_status_cleanup.sql` 统一清理，不再出现「草稿 + 已发布」自相矛盾的徽标
- 数据库初始化收敛为两条入口：全新安装只执行 `sql/baseline/01_schema_full.sql`，已有库按编号执行 `sql/NN_*.sql`；旧结构与旧种子分别收进 `sql/legacy/`、`sql/seeds/`，后者不再作为安装步骤（说明见 `sql/README.md`、`sql/seeds/README.md`）
- 工程结构：`index.html` 的抽屉与弹窗层模板拆到 `js/core/templates/`（页面主文件从 3176 行降到 2400 行级）；备份导出从 `BackupService` 拆到 `service/backup/BackupExportService`，导入仍留在原服务以复用批次事务与级联清理
- 文档目录收敛：设计预览统一到 `docs/preview/`，历史评审与方案归档到 `docs/archive/`，`docs/README.md` 作为索引；新增可移植浏览器冒烟测试 `tools/e2e/smoke.mjs`（Node 18+ 内置 WebSocket，无需 Puppeteer；覆盖登录、12 个入口、驾驶舱、通知中心与导航使用记录）

### 修复

- PWA 离线壳补齐 `js/core/transitions.js` 预缓存并升级缓存版本，避免离线打开时因缺少流转模块白屏

- 移动端横向裁切与触控目标：需求池列表改用与看板同款卡片、测试页工具栏收为「筛选」面板、版本时间线与宽表格改为局部滚动，日历「新建/条目」触控高度提升到 32/40px
- 桌面控制区瘦身：工作项列表的统计并回视图标签、显示字段收进工具栏；需求池去掉重复标题与行内主按钮；项目「新建工作项」常态收起为一行触发器；「我的工作」空态收起分组/排序控件
- 报表只保留一个统计周期控件，工时卡片在无记录时显示 0m 而不是「—」，负责人分布统一使用主色条；消息页撑满内容区，通知同一时间按 id 倒序稳定排序
- 设置、个人设置与消息页隐藏全局「新建」，避免在不产生工作项的位置出现主按钮；删除测试、版本、分支、文档页与标题重复的工具栏标题
- 手机端带右下「新建」按钮的页面统一预留底部空间，末尾内容不会被悬浮按钮遮挡
- 导航复核 P0 / P1：项目驾驶舱下二级导航把「项目列表」标为所在分区，不再两个页签都不亮；甘特页「资源负载面板」统一为「成员负载面板」；界面泛称「任务」统一为「工作项」（顶栏、抽屉、看板空态、列表/日历/甘特提示、版本指标、我的工作、设置引导与报表文案），类型名「任务」、子任务与「任务备份」等功能名保持不变，接口与字段名不动
- 术语解释：「流程体检」「全局健康度」「项目驾驶舱」在二级导航提示、页面副标题与用户手册中补充白话定义，新人无需猜词义
- 测试四模式（用例 / 测试计划 / 覆盖矩阵 / 测试报告）由页内分段器改为全局二级导航，与工作项、报表采用同一套交互；刷新、深链与页内跳转后高亮仍正确
- 首次登录（未带页面链接）固定进入「我的工作」，不再按角色跳转；刷新、收藏与分享链接仍保留当前页面
- 设置 → 成员与权限的角色说明按实际侧栏校正为「同一套 12 个菜单」（原写 16 个）
- 需求池拖拽支持两级回退：「已通过 → 待评审」撤回评审、「已排期 → 已通过」撤销排期（须原因与 revision，仅清需求目标，不改已有任务）；非法落点给出明确提示而非静默失败
- 版本筛选超过 8 个时提供搜索框与限高滚动，避免上百个版本撑爆筛选弹层
- 测试计划页签下「新建计划」入口始终可见，未选项目或只读项目时点按给出提示，不再整块消失
- 左上角品牌标识点击固定回到「我的工作」，与登录首屏一致（不再按角色跳到全局健康度或项目列表）
- 工作项类型默认「任务」
- 文档搜索态下发布/收回发布后，搜索结果里的徽标同步为「已发布 / 草稿」，不再停留在旧状态
- 文档搜索态下保存、删除、新建或改状态后，全量文档列表（工作项抽屉下拉、卡片文档名）同步更新，不再残留旧标题或已删除的文档
- 回到需求视图时重新拉取文档列表，工作项完成状态变化后「已完成/总工作项」计数不再停在旧值
- 测试计划详情返回列表时重新拉取计划数据，批量执行后的通过率、执行数与状态不再显示旧值
- 工作项抽屉内增删/勾选检查项、开始停止计时、补记或作废工时时，列表与甘特图的进度、工时列同步刷新（此前只刷新看板）
- 工作项列表保存的视图与「存为视图」入口不再出现在「我的工作」页：该页跨空间汇总个人待办，列表视图的预置/分组/排序只能部分生效；切换视图时同步收起手机筛选面板，避免列表的视图设置控制条留在新页面
- 「我的工作」开始/停止计时后行内按钮立即切换为「停止计时」并高亮（此前要等整表重载，且偶发状态错位导致停不下）；顶部胶囊停止与抽屉启停计时也会同步行内状态；待处理/已完成的任务计时按钮置灰并说明原因
- 「我的工作」页新增分组（截止日期/空间/优先级/状态/项目/不分组）与排序（默认/截止日期/优先级/更新时间/标题）下拉；任务接口随条目下发项目名（reqName）供跨空间按项目分组
- 分支列表视图不再沿用看板的四列栅格，表格恢复整宽显示，状态徽章不再被挤成竖排

### 待办

- 后续功能级专项覆盖以实际运行记录为准；本轮 A–E 已有真实后端 Chrome 导航 / 权限完成证据，不再以静态预览或「仅代码验证」描述本轮结果
- 项目档案独立专项按实际测试记录登记，不从 A–E 导航通过推断所有字段与操作均已逐项验证
- MySQL Connector/J 的再分发处置（详见 `THIRD-PARTY-NOTICES.md`）
- Univer telemetry 上报关闭确认

## 1.0.0 — 2026-11-07

首个公开版本：前后端分离的私有化研发协作工作台。

### 新增

- 后端 Spring Boot 2.7.18 / Java 8 / MyBatis / Spring Security（会话 + CSRF），MySQL 8.0 单库，无 Redis 与消息队列
- 前端原生 ES Modules、零构建，Nginx 直接托管静态资源，`/hourglass/api/` 反代到后端
- 核心对象与链路：需求池与需求文档、任务与看板、分支、甘特图与基线、日历、工时、周回顾、测试用例与执行流水、附件与 Office 预览
- 移动任务即计时：按个人工作时段推算、跳过周末、每日封顶并扣减已记工时，补记不裁剪
- WSJF 优先级、流程体检、任务时间线（同一份 `task_log` 事件流驱动）
- AI 能力 BYOK：账号级配置、密钥加密存储、不共用他人额度
- 甘特只读分享 token、PWA 安装（需 HTTPS）
- 提醒推送（webhook / ServerChan / PushPlus，按空间配置）、邮件通知、出站 URL 的 SSRF 防护
- 部署工具链：`deploy/build.bat` 打包交付、`deploy/deploy.sh` 增量发布、systemd 单元、Nginx 配置、`sql/baseline/01_schema_full.sql` 一键建库
- 文档体系：产品说明、项目介绍、用户使用手册（配图）、管理员指南、快速上手、常见问题、接口契约，以及博客专栏
