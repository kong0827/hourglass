# SQL 目录说明

沙漏的数据库结构只有一条“全新安装”入口和一条“已有库升级”入口，避免同时维护两套建库脚本。

## 1. 全新安装

只执行基线：

```bash
mysql -uroot -p --default-character-set=utf8mb4 < sql/baseline/01_schema_full.sql
```

基线包含当前全部 164 张表（含业务线索池与注册申请三表（`demand_lead` / `demand_lead_log` / `lead_registration`）、我发出的提及记录与收件人两表（`mention_record` / `mention_record_recipient`）、文档关注提示状态表（`req_doc_watch_prompt`）、AI 洞察处理记录与简报投递记录、AI 草稿架与 AI 操作台账、版本提测草稿、项目风险登记、版本提测单与收件人、版本成员手动名单、版本覆盖项目与发布覆盖项目、仓库关联项目、里程碑提醒与需求待确认稍后提醒、关联治理忽略与批次三表、团队周回顾草稿表、AI 能力域设置表、已部署交付闭环、跨版本计划关联、新成员默认不参与、成员公司/项目角色标注、成员职能标签选项、需求人工交付判定、版本终态、版本承诺基线、项目里程碑、交付说明、编号序列、用例—工作项追溯、用例目录层级 / 自定义分组（动态收录与指定成员可见）、文档分类树与空间级文档、子任务排序与团队共享 AI 配置、Git 仓库只读同步与分支别名、文档可见范围、工作项历史发布人工标记、需求池评论与需求提醒人、需求已完成主状态、项目集与项目拆分映射、需求评审人、测试计划执行人、发布准备与发布计划关注、交付说明分享访问明细、周五补记与未处理项承接、轻量自动化与定时报告订阅、工作项创建人、文档收藏、AI 用量日聚合、交付说明计划草稿、文档引用、发布计划分享、API 个人访问令牌、企业微信多企业免登与消息五表、企业微信群机器人表、项目风险登记表、版本提测单 / 收件人表、文档分享访问明细表、用例评论表、附件正文索引表、文档章节索引表、平台运行参数表、项目集级成员授权表与测试计划批量执行幂等两表、登录会话两表（`SPRING_SESSION` / `SPRING_SESSION_ATTRIBUTES`）、版本评论表（`version_comment`）、版本关注表（`version_watch`）、版本—文档显式关联表（`version_doc_link`）、文档关注表（`req_doc_watch`）、对象级定时提醒两表（`reminder` / `reminder_recipient`）、发布计划自动排期需求表（`version_release_plan_auto_demand`）、「我的工作」一键稍后表（`work_snooze`）、空间级执行环境候选表（`workspace_env_option`）、空间级字段候选字典表（`workspace_option`）、用例执行缺陷追溯关联表（`test_bug_link`）、后台导出任务表（`export_task`）、语义检索分块索引与索引状态两表（`ai_knowledge_chunk` / `ai_knowledge_index_state`）、CI / 自动化测试结果回传表（`ci_test_result`）、自然语言自动化规则表（`ai_automation_rule`））、索引与全文索引，执行后无需再跑根目录的增量脚本。**正常部署只用于新空库**：完整基线会重建表，不是幂等无损升级脚本，不得作为普通升级在已有数据的库上重跑。本轮交付闭环经用户单独明确授权，原 `hourglass` 46 表先受限备份并恢复验证，再 DROP / CREATE 为 52 表；原历史在备份中，不再原表在线保留，不回放 61/62、不迁移旧历史。认证 JDBC 与 `DB_NAME=hourglass`，`hourglass_20261110` 保留额外回退点；此授权不是默认部署删库许可，软件-only 回退不足，匹配 SQL 恢复另须单独授权。基线需要 `CREATE DATABASE` / `CREATE USER` / `GRANT` 权限，建议用 root 执行。应用账号固定为 `hourglass` @ `%`（允许外部连接），密码 `Dzqh@123456`；外部直连还需 MySQL `bind-address` 允许非本机连接并放行 3306。

AI 助手六表：`ai_agent_run` 保存持久计划、排队、取消与执行租约；`ai_agent_step` 保存步骤、结果、前后事实与幂等键；`ai_agent_policy` 保存总开关和每日调用/token 预算；`ai_agent_grant` 保存按动作与项目的确认/自动授权；`ai_agent_trigger` 保存定时与事件触发器；`ai_agent_preference` 保存用户显式偏好。

## 2. 已有库升级


既有已发布结构的升级按发布说明评估并按编号执行所需 `NN_*.sql` 增量脚本；可重复执行不等于无损，不能把完整基线或全部编号脚本当作安全重放方案。`deploy/deploy.sh` 的增量路径会检测改动过的脚本；本轮 A–E 不走已有库迁移，也不使用 `--sql-all` 重放旧脚本。

> 注意：`61_category_id.sql` 与 `62_category_project.sql` 是破坏性结构切换脚本，**不做历史回填**，会删除旧的空间级模块并清空工作项/需求的模块引用；已有真实数据的库不能据此直接升级。本轮原库重建属用户单独授权、先受限备份并恢复验证的操作，不回放这两个脚本、不迁移旧历史；原历史仅在备份中保留。

`63_delivery_release.sql` 的契约已随 A–E 部署，仅增列与创建五张表：`version_release_plan`、`version_release_plan_task`、`version_release`、`version_release_item`、`version_log`；新增需求计划日期 / revision、任务发布徽标及日志结构字段。已有 `version_task` 存任务当前 M:N 计划版本集合，`version_release_plan_task` 存独立计划的任务范围，不替代实际事件范围。本轮授权重建原库使用 52 表基线，不以 63 对旧库迁移；脚本不回填、不清空，不根据首版统计、旧版本状态或完成任务构造历史发布证据，旧记录缺失必须明确显示无正式证据。JSON 任务备份不是正式发布凭证；以上五表应随 MySQL 全库备份保留，恢复包含计划任务范围。

`65_release_plan_versions.sql` 只新增第六张发布相关表 `version_release_plan_version`（计划与版本的关联），并回填现有单版本计划；它不修改 `version_release` 实际事件，也不构造历史证据。一个计划由此可覆盖多个版本 / 项目，计划完成仍以全部包含版本的成功生产部署 / 重部署为准。

`66_project_access_assigned.sql` 新增 `workspace_member.project_access_mode`（`all` / `assigned`）与 `invite_project_grant` 表，并为 `assigned` 成员补齐 `project_member.access='none'` 种子行。存量成员默认 `all`，升级后可见范围不变；新成员与邀请加入者写 `assigned`，未显式授权的项目一律不可见。脚本只补缺，不覆盖已有 `write` / `read` / `none`。

`67_bug_regression_backfill.sql` 只为存量缺陷补齐缺失的回归状态：`test` / `testing` 补 `pending`，`done` 补 `passed`；已有值不动，`backlog` / `doing` 保持为空。此后回归状态由后端随列流转维护，完成与回归通过同时成立才算关闭。

`68_member_company_project_role.sql` 为 `workspace_member` 增 `company_name`，并创建 `project_member_role`（主键 `workspace_id + project_id + user_id`）。脚本幂等、只增结构、不回填历史；公司为空间级自由文本，项目角色为成员×项目的唯一主角色，两者仅展示，不参与鉴权。成员移出空间/项目、项目或空间删除时同事务清理角色行。

`78_version_end_state.sql` 为 `project_version` 增加 `ended_at` / `end_reason`，支持版本「关闭 / 取消」终态：关闭表示本轮交付结束但未发布，取消表示本轮作废；两者都必须记录原因，历史与工作项关联保留。取消版本不计入「已发布 / 进行中 / 计划中」节奏统计，关闭与取消版本都不能再加入发布计划或新增工作项。

`79_version_commitment.sql` 增加承诺基线：`project_version` 增 `commitment_at`（进入开发中时只写一次），新建 `version_commitment_task` 保存当时绑定的工作项、标题与预估。基线不随后续增删或改预估回写；版本统计只按当前绑定与基线做差集，旧版本没有快照时展示为空。表随项目/空间删除或任务数据整体清空一并清理。

`80_project_milestone.sql` 把里程碑从工作项布尔标记升级为项目级对象：新建 `project_milestone`（名称、达成方式 `version` / `tasks` / `manual`、目标日期、负责人、关键标记、版本或工作项条件、达成与取消信息、`revision`）、`project_milestone_task`（工作项条件引用）与 `project_milestone_log`（创建 / 改期 / 取消 / 达成 / 撤销日志）。脚本把存量 `task.is_milestone=1` 的工作项一次性映射为「人工确认」型迁移里程碑，但**不删除** `task.is_milestone` 列：旧客户端与旧甘特仍读取该标记。里程碑不进入工作项计数、预估与燃尽；表随项目 / 空间删除或任务数据整体清空一并清理。

`81_delivery_note.sql` 新增一页式交付说明三张表：`delivery_note`（人工层与生成控制）、`delivery_note_snapshot`（导出瞬间的不可变聚合与正式编号）、`delivery_note_share`（快照级只读令牌）。数字实时来自版本、发布、测试与工时记录，脚本不回填、不构造历史交付证据；快照冻结后不再随业务数据变化，撤销分享只影响令牌，不修改快照本身。

`77_task_test_owner.sql` 增量补齐测试负责人：`task` 增加 `test_owner_user_id` / `test_owner`（测试负责人账号与显示名快照）和 `test_requested_at`（提测时间），并把 `test_started_at` / `test_finished_at` 从 DATE 提升为 DATETIME，新增 `(workspace_id, test_owner_user_id, board_column)` 索引。旧 DATE 值按当天 00:00 保留，不回填、不推断历史时刻；脚本只增结构，可重复执行。负责人仍表示开发责任人，测试负责人由流转与抽屉维护。

`64_task_test_flow.sql` 增量补齐测试流程：`task` 增加 `test_started_at` / `test_finished_at`，并为每个空间补「待测试」「测试中」两个内置列。新列插在「进行中」之后，同位置的自定义列按原相对顺序顺延；不回填历史测试时间，旧数据没有可靠记录时不伪造时间。执行时须带 `--default-character-set=utf8mb4`，否则列名中文会写成乱码。

`82_work_item_release_no.sql` 针对交付说明与发布快照里直接露出 32 位随机 ID、无法口头或跨系统引用的问题：`task` 增 `item_no`（展示 `WI-001`）、`version_release` 增 `release_no`（展示 `REL-001`），均为项目内顺序号，与 74 号用例编号同构。`task.req_id` 可空，另加生成列 `no_scope` 把「无项目」归到空串，唯一键才对无项目工作项生效；编号列可空，未取号行不参与唯一约束，脚本可先于后端上线执行。回填按创建时间（发布记录按实际发生时间）排序、只补空值，软删除行一并占号；换项目重新取号，改类型不换号。

`83_release_item_no.sql` 针对发布快照读取时 join 当前工作项、换项目后旧记录显示成新编号的问题：`version_release_item` 增 `task_item_no`，与 `title` / `owner_name` 一样在记录当时定格。存量快照按当前 `task.item_no` 回填（能拿到的最接近事实的编号），任务已彻底删除时留空、前端回退显示原 ID；脚本只增结构，可重复执行。

`88_case_task_traceability.sql` 新增 `test_case_task`（用例验证的工作项，多对多）并给 `test_plan_case` 增 `required`（发布必测）。用例仍只有一个主需求 `test_case.demand_id`，关联工作项必须属于该主需求；历史用例不回填关联，没有工作项链时按「需求级覆盖」展示。脚本幂等、不构造历史证据。

`89_release_test_check.sql` 给 `requirement` 增 `release_check_policy`（strict/standard/loose，默认 standard）。发布前检查按该策略区分阻断与提醒；只读取用例与计划结果，不改变任务状态，确认发布时把结论冻结进 `version_release.plan_snapshot.testEvidence`。

`92_case_creator_run_env.sql` 给 `test_case` 增 `created_by` / `created_by_user_id`（创建时写入、不随执行变化，区分「谁写的用例」与「谁执行的」），给 `test_case_run` 增 `environment`（执行环境，转缺陷时预填）。只增结构、幂等可重复执行；历史用例与执行记录不回填创建人/环境，旧数据没有可靠记录时不伪造。

`98_git_repo_sync.sql` 支持项目多仓库 Git 只读同步：新建 `project_repo`（仓库地址、GitLab 项目标识、默认目标分支、AES-GCM 令牌密文、导入策略 `recent90` / `all` / `manual`、启停与最近同步结果）与 `dev_branch_alias`（同一 SHA 的删旧建新识别为改名）；`dev_branch` 增远程事实（`remote_state` / `remote_head_*` / `last_seen_*`）、合并证据（`merged*` / `merge_evidence`）、人工判定（`decision*` / `decided_*`）、生命周期 `outcome`（open / done / canceled / ignored / pending）与 `pending_reason`、`sync_status`、`sync_error`，并用生成列 `owner_key` 把唯一键从 `uk_ws_req_name` 换成 `uk_ws_owner_name`（仓库分支按 repo 隔离、手工分支按项目隔离），新增 `idx_ws_outcome` / `idx_ws_repo_state`；`dev_branch_log` 增 `actor_type` 区分人工与系统同步。脚本幂等、只增结构，不物理删除分支、不回填历史提交事实；执行时须带 `--default-character-set=utf8mb4`。

`100_case_category_tree.sql` 把用例目录合并进项目目录：`category` 增 `parent_id`（同级同名唯一，名称上限放宽到 50），`test_module` 节点沿用原 id 迁入，顶层同名节点合并到任务 / 需求已在用的 `category` 并改写用例 `module_id` 与动态分组 `rule_json.moduleId`；`case_set` 增 `parent_id` 支持嵌套分组，`test_case` 增 `sort_order` 支持手动排序。`test_module` 表保留用于回滚，服务层不再读写；脚本幂等、不改编号与执行历史。

`101_doc_category_default_visibility.sql` 给文档分类加默认可见范围：`doc_category` 增 `visibility`（team / members / personal，默认 team）与 `member_ids`（逗号分隔的账号 ID，最多 50 人）。它只是默认值、不参与可见判定：新建文档挂在分类上且未显式指定可见范围时复制成文档自己的设置，之后每篇仍可单独调整；存量文档与把文档换到该分类都不会被自动改。不新建表、不需要级联清理或备份调整；脚本幂等，无需回填。

`102_task_publication_judgement.sql` 新增 `task_publication_judgement`（工作项历史发布人工标记）：`judged_state` 固定 `published`，记录生效日期、原因与标记人；追加式留痕，撤销后保留历史，`active_task_id` 生成列 + 唯一键保证同一工作项最多一条生效标记。它只补录从其他系统迁移、没有发布记录的历史事实，仅影响工作项徽标与「发布态」筛选；不写入 `version_release` / `version_release_item`，不改 `publicationState`，也不参与需求交付阶段派生、交付说明与版本统计。撤销后回落为「未发布」。脚本只建表，不回填、不推断历史标记；表随工作项或空间删除一并清理。

`103_demand_comment.sql` 新增 `demand_comment`（需求池评论）：一层回复、解决/重开、@提及、评论转工作项回链，能力口径与文档评论一致。评论随需求硬删除或空间清空一并清理；工作项被彻底删除时保留评论、只清 `task_id` 回链。脚本只建表，不回填；执行后完整基线为 77 张表（再接 104 为 78 张表）。

`104_demand_watch.sql` 新增 `demand_watch`（需求提醒人）：一条需求一份共享关注名单，主键 `(demand_id, user_id)`，`added_by` 记录是本人关注还是他人添加。名单只决定通知收件人，不参与权限判定；提交人始终默认接收通知，不写入名单。名单随需求硬删除、空间清空、导入覆盖、成员退出空间或账号删除一并清理；JSON 任务备份不携带关注关系，恢复后为空。脚本只建表，不回填；执行后完整基线为 78 张表。

`105_demand_done_status.sql` 为主状态机补「已完成 `done`」：`review → pass → plan → done`，`closed` 仍是异常终止；交付阶段改为在 `plan` / `done` 上的只读派生展示，完成不等于交付。脚本不新增表，只回填存量 `plan` 需求：有成功、生产、全量覆盖且未被后续回滚撤销的发布条目优先置 `done`，其次生效的人工交付判定（判定版本须等于当前目标版本），最后是「至少 1 个未删除工作项全部处于完成列且关联用例最新执行全部通过」；其余需求保持原状态。回填同时追加 `demand_log`（`action='complete'`），脚本幂等，执行后完整基线仍为 78 张表。

`106_project_set.sql` 是项目集与流程引擎拆分的单文件增量（结构 + 数据一次执行）：新增 `project_set` 与 `project_split_map` 两张表，给 `requirement` 加 `set_id` / `origin_category_id` / `container_kind` 及 `idx_ws_set`，给 `demand` 加 `version_name` 快照列；把流程引擎的 7 个一级分类升为项目、原项目改为容器「流程引擎-公共」，并按分类迁移工作项、需求、用例、用例集与完成归档。结构变更按 `information_schema` 判重，数据迁移以映射表判重、在单事务内执行，重复执行跳过；版本、发布、文档留在容器，`version_task` 与需求版本引用按 D9/D10 清理并留快照。迁移闸门按 7 个固定一级分类 ID 与「尚未拆分、新项目 ID 未占用」判断，不绑定决策时的任务 / 需求 / 用例条数，决策后正常新增的数据不会让拆分静默跳过。线上已是 78 表（102–104 已执行）时，本次按序执行 105 → 108；若仍是 75 表，先补 102–104。102–104 均为 `CREATE TABLE IF NOT EXISTS`，被部署脚本按改动重放也不会有副作用。全新安装只跑基线（已含本项目结果，共 80 张表）。

`107_project_set_followup.sql` 是 106 之后的纯数据修正：清空拆分时从容器继承来的 `requirement.first_released_at`（子项目没有自己的成功生产发布，继承日期会让版本页「首版开发」恒为 0，等子项目真实首版发布后再标记），并为仍有未分组项目的空间补默认项目集「其他项目」、把 `set_id IS NULL` 的项目挂进去。全部变更在单事务内，按事实校验与 `(workspace_id, name)` 判重，可重复执行。

`108_demand_done_backfill.sql` 是「已完成 done」的回填与历史修复（纯数据，无结构变更），应在 105、106 之后执行：106 迁移了工作项 / 需求的所属项目并清空拆分需求的 `version_id`，完成证据随之变化。判定与 `DemandCompletionService.selectCompletionEvidence` 完全一致——成功生产发布条目、绑定当前目标版本的人工交付判定、或「至少 1 个未删除工作项全部完成且关联用例最新执行全部通过」——满足任一即 `plan → done`；`done` 但证据已全部失效则退回 `plan`（`done` 没有人工入口，与后端自动退回一致）；缺完成日志的历史数据补齐 `demand_log`。状态更新带原状态条件、日志只在同类动作缺失时补写，脚本幂等，执行后基线表数量不变。

`109_task_canceled.sql` 为工作项新增终态「已取消」。

`112_task_test_estimate.sql` 给 `task` 增加 `test_estimate_minutes`（测试预估，分钟，空=没估过）：成员负载的测试剩余 = max(0, 测试预估 − 测试窗口内已计工时)，只对测试负责人身份下的「待测试 / 测试中」项累加并并入该成员总负载；整体预估的含义与开发剩余不变，两者各自独立。只增可空列，不回填历史数据，执行后表数量不变。

`113_demand_reviewer.sql` 给 `demand` 增加可空列 `reviewer_user_id`（需求评审人）：指派后「待我评审」优先展示，空值仍进入公共可认领队列。只增可空列，不改状态机、不回填，执行后表数量不变。

`114_test_plan_executor.sql` 给 `test_plan` 增加可空列 `executor_user_id`（测试计划执行人）：空值不进入任何人的「待我执行」。只增可空列，不改执行记录，执行后表数量不变。

`115_release_prep.sql` 新增发布准备的 5 张表：`version_release_plan_watch`（计划关注人）、`version_release_plan_push`（推送批次）、`version_release_plan_push_recipient`（收件人与回执）、`version_release_plan_task_check`（逐项确认 / 风险）、`version_release_plan_milestone`（T-7 / T-3 / T-1 / T-0 发送记录）。关注独立于 `task_watch` / `demand_watch`，只在「我的工作 → 我的关注」统一展示；逐项确认不外键到计划任务行，计划保存删除重建时不会跟着丢。只建表，不回填；115–121 与 123 依次新增发布准备 5 表、交付说明访问明细 1 表、周五补记 4 表、自动化与报告订阅 3 表、周五补记承接 1 表，完整基线为 95 张表。

`116_release_prep_note.sql` 给 `version_release_plan_push` 增加 `note`（发送时选填的补充说明，最多 200 字）。说明随批次持久化，追加在固定事实句之后进入站内 / 邮件 / 群消息，不替换计划名、发布时间、行动句与深链；说明不同、收件人集合不同都视为新批次。依赖 115 先执行；只增可空列，执行后表数量不变。

`117_release_prep_push_group_result.sql` 给 `version_release_plan_push` 增加 `group_sent` / `group_error`，记录企业微信群这一批是否发送成功及失败原因；`NULL` 表示未选群渠道或历史批次未记录。群消息按空间群发送、不能按人回执，这两个字段只用于计划页和推送记录展示。依赖 115 先执行；只增可空列，不回填，执行后表数量不变。

`118_saved_view_params_length.sql` 把 `saved_view.params` 放宽到 `varchar(2000)`，让保存视图能存下多条筛选组合；不新增表、不回填。

`119_delivery_share_hardening.sql` 给交付说明分享加 `password_hash`（BCrypt 访问密码）、`allowed_domains`（域名白名单）与 `watermark_text`（接收页 / 打印水印），并新建 `delivery_note_share_visit` 记录每次打开、密码通过与下载的时间、IP、来源域名与 UA；只加列与建表，执行后 86 张表。

`120_catchup.sql` 新增周五补记 4 张表：`catchup_session`（按人按周的会话与计时）、`catchup_decision`（逐条确认 / 跳过 / 合并 / 编辑）、`catchup_time_alloc`（按项目与自然日的工时归属）、`catchup_write`（提交后 5 分钟内可撤销的写入台账）。补记只追加确认记录与工时，不自动改工作项状态；执行后 90 张表。

`121_automation_reports.sql` 新增 3 张表：`workspace_automation`（空间级三条内置规则开关与参数）、`automation_run`（同一空间 + 规则 + 对象 + 自然日去重并留最近结果）、`report_subscription`（个人周报 / 版本报告订阅的渠道、星期、小时与最近发送时间）。只建表、不改存量数据；执行后 93 张表。

`122_app_notification_req_id.sql` 给 `app_notification` 增加可空列 `req_id` 与索引 `idx_user_ws_req`：非任务通知写入时固化所属项目，列表、未读数与类型计数统一按它过滤项目可见性，项目被设为「不可见」后需求/文档等历史通知同步隐藏（`project_access` 权限调整告知除外，始终保留）。无法唯一归属一个项目的通知（如跨项目发布计划）保持空值、继续可见；历史行按 `ref_kind` 关联需求/文档/计划/分支/版本回填，关联不到的不误伤。脚本可重复执行，执行后表数量不变。

`123_catchup_carry.sql` 新增 `catchup_carry`：提交周五补记时把「未处理 / 跳过」的工作项快照到下周（`from_session_id` + `task_id` 唯一），下周草稿据此继续列出；撤销提交时按会话删除。只建表、不回填业务数据；执行后 95 张表。

`124_task_creator.sql` 给 `task` 增加可空列 `created_by_user_id` 与索引 `idx_creator`，记录建单人（「我的工作 → 我发起的」据此跨空间跟踪）。建单写入当前账号，编辑、转派与列流转不改；历史数据按 `task_log` 中每个任务首条 `action='create'` 的 `actor_id` 回填，没有创建日志的留空不做推断。脚本幂等，执行后表数量不变。

`126_release_artifact_digest_optional.sql` 把 `version_release.artifact_digest` 从 `NOT NULL` 放宽为可空：没有 CI / 制品库的团队可以留空表示「未记录校验值」，不再被 64 位哈希卡住。字段长度、历史值、发布判重与回滚的产物比较都不变；填写时后端仍强制 64 位十六进制，commit id 仍不能冒充制品哈希。脚本按 `information_schema` 判断可空性，已放开的库跳过，执行后表数量不变。

`127_workspace_release_access_scope.sql` 给 `workspace` 增加 `release_access_scope`，把「谁能维护发布计划与发布记录」做成空间级多选配置：`owner`（空间主）、`admin`（管理员）、`project_owner`（项目负责人且该项目可写）、`project_write`（该项目可写成员），逗号分隔，默认 `owner,admin,project_owner`，与调整前的管理者口径一致。只增列并给默认值、不回填；查看者始终无权；版本新建 / 编辑 / 内容调整仍按项目写权限，不读这一列。脚本按 `information_schema` 判断列是否存在，可重复执行，表数量不变。

`128_doc_edit_trash_share.sql` 给 `requirement_doc` 增加 `deleted_at` / `deleted_by` 与 `idx_ws_deleted`，让「删除文档」改为移入回收站（保留 30 天，可恢复 / 彻底删除）；正常列表、搜索与需求统计只查 `deleted_at IS NULL`。同时给 `req_doc_share` 增加 `allow_copy`（默认 1），分享链接可选择是否允许查看者复制与打印；有效期仍沿用 `expires_at`，不新增列。脚本按 `information_schema` 判断列 / 索引是否存在，可重复执行，表数量不变。

`129_workspace_publication_access_scope.sql` 给 `workspace` 增加 `publication_access_scope`，把「谁能人工标记工作项发布状态」做成空间级多选配置：`owner`（空间主）、`admin`（管理员）、`project_owner`（项目负责人且该项目可写）、`project_write`（该项目可写成员），逗号分隔，默认 `owner,admin,project_owner`，与调整前的管理者口径一致。只增列并给默认值、不回填；人工标记仍只影响徽标与「发布态」筛选，不写发布记录、不进交付统计。脚本按 `information_schema` 判断列是否存在，可重复执行，表数量不变。

`130_backfill_publication_list_column.sql` 给已有列表列偏好补入「发布态」列：工作项列表新增 `publication` 并进入默认列集，但默认值只对新用户生效；这里只对 `view_key='task-list'` 且尚未包含 `publication` 的行追加该列（优先插到 `updatedAt` 之前），不动结构、不动业务数据。已包含该列的行跳过，可重复执行；用户后续在「显示字段」里主动隐藏后不会再次补回。

`131_doc_favorite.sql` 新增 `doc_favorite`（`workspace_id` + `user_id` + `doc_id` 唯一，按人记录文档收藏时间）：阅读页头星标收藏 / 取消收藏幂等写入，「我的」视图的收藏段与收藏可见口径跟文档列表一致（收回或收窄后立即消失）；文档彻底删除（回收站 purge）时级联清收藏，单删入回收站不影响。只建表、不回填，执行后 95 张表。

`140_demand_proposed_date.sql` 给 `demand` 增加可空列 `proposed_date`（业务提出日期）：业务侧没有账号、需求由产品/项目成员代录，`created_at` 只说明录入时刻，这一列回答业务何时第一次提出。只到日、可空、不回填存量（没有可靠记录时保持空），不参与甘特阶段、WSJF 与排序；服务端校验不能晚于今天。只增可空列，执行后表数量不变。

`141_api_token.sql` 新增 `api_token`：对外 API 个人访问令牌只存 SHA-256 哈希与展示前缀，明文令牌仅在创建响应里出现一次；`scope` 分 `read` / `write`（`write` 只开放建工作项、工作项列流转、提需求与需求流转），`epoch` 记录签发时的 `app_user.session_version`，改密码 / 重置 / 角色变更后旧令牌自动失效；`expires_at` 与 `revoked_at` 控制有效期与撤销。只建表、不回填，执行后 100 张表。

`142_wecom.sql` 新增 5 张表支持「一个空间多家企业微信」：`wecom_corp` 登记部署级企业（CorpID、AgentId、Secret 密文、该企业可信域名下的回调根地址、入口短键）、`wecom_corp_space` 记录空间启用了哪些企业、`wecom_user_bind` 保存 `(corp_id, wecom_userid)` 与本地账号的绑定、`wecom_oauth_state` 落一次性 state、`wecom_msg_log` 按企业记录待发/已发/失败消息。Secret 只存 AES-GCM 密文，明文不入库；不引入 Redis，state 与消息队列都在 MySQL。只建表、不回填，执行后 105 张表。

`143_notification_wecom.sql` 给 `user_notification_preference` 增加可空列 `wecom_enabled`，把企业微信做成与站内、邮件并列的独立通知渠道：逐人逐事件开关，只对指派、测试指派、版本提测、发布准备四类生效，其余事件写 NULL；NULL 视为开启，升级后存量用户行为不变（原先「站内或邮件送达后再推企微」）。只增可空列、不回填，执行后表数量不变。

`144_release_push_wecom.sql` 给 `version_release_plan_push_recipient` 增加可空列 `wecom_at`：发布准备的「立即推送」新增按人企业微信渠道，给按绑定企业成功入队的收件人记时间，NULL 表示本批未走企微。只增可空列、不回填，执行后表数量不变。

`145_wecom_group_robot.sql` 新增 `wecom_group_robot`：按空间与企业登记群机器人（`workspace_id` + `corp_id` + `name` 唯一），Webhook 只接受与企业微信接口同源、路径为 `/cgi-bin/webhook/send` 且带 `key` 的地址，保存 AES-GCM 密文，接口只回显掩码；发布准备推送按收件人绑定的企业筛选机器人，只发到相关企业的群，没有任何机器人时回退到空间级群机器人。CorpID 必须是本空间已启用的企业，删除企业或停用空间企业前会校验机器人引用。只建表、不回填，执行后 106 张表。

`146_project_risk.sql` 新增 `project_risk`：轻量风险 / 问题登记，关联项目、版本、需求与工作项，记录描述、概率 / 影响、负责人、应对措施、复盘日期、状态与关闭说明；可从逾期 / 阻塞 / 停滞信号一键转入，不评分、不走审批流。只建表、不回填，执行后 107 张表。

`147_version_test_submission.sql` 新增 `version_test_submission` 与 `version_test_submission_recipient`：版本级提测每发一轮写一张主表（单号、轮次、发起人、渠道、范围快照 `scope_task_ids`、附言），收件人表逐人记录通知对象、`pending` / `received` 接收状态与接收时间、是否至少投递出一个渠道；范围快照发出即冻结，接收进度实时按收件人表统计，不在主表冗余。只建表、不回填，执行后 109 张表；不改变 `task` 的看板列与 `test_round_requested_at`。

`148_version_released_backfill.sql` 是数据脚本，把历史版本补到「已发布」：正式成功 = 生产 + 成功 + 部署/重部署，与发布计划自动完成、内容只读同一口径；只推进 `planned` / `active`，已关闭、已取消不覆盖，`released_at` 只补空值（已有发布日不改），每补一个版本写一条 `version_log`（`action='release'`，已有同类日志则跳过），交付记录里能看到「版本标记为已发布 · 发布日」。状态更新带原状态条件、日志按缺失补写，可重复执行；不改表结构，执行后表数量不变。新版本由发布确认事务自动收口，本脚本只处理存量。

`149_workspace_bug_close_access_scope.sql` 给 `workspace` 增加 `bug_close_access_scope`，把「谁能把缺陷（`task.item_type='bug'`）移到「已完成」」做成空间级多选配置：`owner`（空间主）、`admin`（管理员）、`project_test`（对该项目有测试或写权限的成员，已包含空间主与管理员），逗号分隔，默认 `owner,admin,project_test`。只影响进入已完成这一动作；取消完成、取消工作项、改其他列与编辑其他字段仍按项目写权限，查看者始终无权。只增列并给默认值、不回填；脚本按 `information_schema` 判断列是否存在，可重复执行，表数量不变。

`110_task_comment_content_length.sql` 只把 `task_comment.content` 从 `VARCHAR(500)` 放宽到 `VARCHAR(2000)`，让工作项评论能贴下错误日志与会议结论；不新增字段、不回填、不改权限与通知口径。后端截断上限与抽屉输入框 `maxlength` 同步为 2000。脚本按 `information_schema` 判断当前长度，已达标即跳过，可重复执行；执行后表数量不变。

`152_doc_share_hardening.sql` 给 `req_doc_share` 增加可空列 `password_hash`（BCrypt 访问密码）、`watermark_text`（公开页与打印水印）、`max_visits`（访问次数上限）与默认 0 的 `visit_count`（已打开次数），并新增 `req_doc_share_visit` 记录每次打开 / 密码通过 / 密码失败的 IP、UA、来源与时间，用于次数统计与短密码失败锁定；口径与交付说明分享（119）一致。文档公开页无原文件下载，「禁止下载」仍由 `allow_copy`（禁复制 / 打印）承载。只加列、只建表、不回填，可重复执行，执行后 110 张表。

`153_case_assets.sql` 给 `test_case` 增加 `case_type`、`stage`、`tags` 三列；`154_case_comment.sql` 新增用例评论表 `case_comment`，执行后 111 张表。

`155_attachment_text.sql` 新增 `attachment_text`：按附件存抽取出的正文（`content_text`，最多 20 万字符）、扩展名、`ok` / `empty` / `failed` 状态与索引时间，正文列建 ngram 全文索引；主键即附件 id，外键随附件删除级联。只建表、不回填，历史附件由每日凌晨增量补建（doc / docx / xls / xlsx / txt / md，PDF 不抽取）；可重复执行，执行后 112 张表。

`156_doc_section.sql` 新增 `doc_section`：按章节存标题层级、序号、稳定 slug、正文与内容哈希，供文档摘要按章节分块、提问按章节检索与引用回跳；标题与正文建 ngram 全文索引，外键随文档删除级联。文档创建 / 复制 / 保存正文或格式 / 恢复历史时重建，历史文档在首次读取或搜索时按需补建；只建表、不回填，执行后 113 张表。

`157_case_review.sql` 给 `requirement` 增加 `case_review_enabled`（按项目开关用例评审，默认 0），给 `test_case` 增加 `review_status` / `review_note` / `review_requested_by` / `review_requested_at` / `reviewed_by` / `reviewed_by_user_id` / `reviewed_at` 七列，承载「草稿 → 评审中 → 通过 / 驳回」的评审状态、意见与流转留痕；历史用例 `review_status` 取默认 `none`（等同未启用）。只加列、不新增表、不回填，可重复执行，执行后仍为 113 张表。

`158_test_plan_case_assignee.sql` 给 `test_plan_case` 增加 `assignee_user_id` / `assignee` 两列与 `idx_plan_assignee (plan_id, assignee_user_id)`：把计划内用例预先分给某人，与实际执行人 `executed_by` 分开保存；历史行留空表示未分配。只加列与索引、不新增表、不回填，可重复执行，执行后仍为 113 张表。

`159_ai_agent.sql` 新增 `ai_agent_run`（持久计划、版本、取消、后台排队与租约）、`ai_agent_step`（步骤状态、结果、before/after 事实与业务幂等键）、`ai_agent_policy`（空间总开关与每日调用/token 预算）、`ai_agent_grant`（按动作与项目的确认/自动授权）、`ai_agent_trigger`（定时与事件触发器）、`ai_agent_preference`（用户显式偏好）六表，支持后台执行、失败修订、查询与字段更新、治理和显式偏好。只建表、不回填、不推断历史，可重复执行；执行后为 119 张表。

`160_demand_version_candidate.sql` 给 `demand` 增加可空列 `candidate_version_id`（版本候选）与索引 `idx_demand_candidate`：版本「添加需求」的待评审需求先记一个意向版本，不改主状态、不计入已排需求、不参与发布检查与交付统计；评审通过并正式排期（`status=plan`）或需求关闭时清空，已排期需求换版本仍走调期且原因必填，不写这一列。版本关闭 / 取消 / 删除时一并清空指向它的候选。只增可空列与索引、不回填，可重复执行，执行后表数量不变（仍 119 张表）。

`161_ai_timeout_settings.sql` 给 `ai_shared_setting` 增加三个可空列 `connect_timeout_ms` / `read_timeout_ms` / `stream_timeout_ms`，承载团队 AI 的连接、回答与流式回答超时；为空时沿用 `AI_CONNECT_TIMEOUT_MS` / `AI_READ_TIMEOUT_MS` / `AI_STREAM_TIMEOUT_MS`。只增可空列、不回填，可重复执行，表数量不变（仍 119 张表）。

`162_platform_setting.sql` 新增 `platform_setting`（键值、修改人与修改时间），承载平台运行参数：出站超时、分享链接与 API 令牌默认值、API 限流与五类数据保留天数。页面未保存的项沿用环境变量默认值，改回默认值时删除覆盖行。只建表、不回填，可重复执行，执行后为 120 张表。

`163_targeted_invites.sql` 给 `invite` 增加 `target_email` / `target_user_id` / `accepted_by` / `accepted_at`，以及 `idx_ws_target` / `idx_target_user`：定向邀请绑定邮箱、只接受一次并记录实际加入者；无账号可凭有效邀请自助注册。只增可空列与索引、不回填，可重复执行，表数量不变（仍 120 张表）。已有库先执行本脚本，再启动新 jar。

`164_demand_description_html.sql` 把 `demand.description` 从 varchar(2000) 放宽为 mediumtext，承载需求描述富文本 HTML（兼容历史纯文本）。只改列类型、不回填，可重复执行，表数量不变（仍 120 张表）。

`165_plan_batch_run_idempotency.sql` 新增 `test_plan_batch_run`（请求键按空间 / 用户 / 计划隔离，含请求哈希与状态）与 `test_plan_batch_run_item`（逐项进度、结果与租约）：批量执行每个用例的执行流水与逐项结果同事务提交，处理中崩溃回滚后重试从未完成项继续，不重复写已保存的流水。只建表、不回填，可重复执行，执行后为 122 张表。

`166_app_user_email_unique.sql` 给 `app_user.email` 补唯一索引 `uk_email`：邮箱可作登录标识，此前只有服务层查重，并发注册/改邮箱可能写入重复值，导致邮箱登录静默命中最早注册的账号。NULL 不参与唯一约束；存量若有重复邮箱，脚本显式报错并列出重复值，需人工清理后重跑。可重复执行，表数量不变（仍 122 张表）。

`167_app_notification_ref_kind_widen.sql` 只把 `app_notification.ref_kind` 从 `VARCHAR(20)` 放宽到 `VARCHAR(32)`：版本提测通知写入的 `version_test_submission` 有 23 个字符，超出原列宽后站内通知写入失败并被静默丢弃（邮件不受影响）。不改写入值、不改判定规则、不回填数据；索引 `idx_user_ref` 随列宽重建，长度预算仍在 InnoDB 限制内。可按当前列宽判断跳过，可重复执行，执行后表数量不变（仍 122 张表）。已有库先执行本脚本，再启动新 jar。

`170_governance.sql` 新增 `governance_ignore`（按 `kind + target_id` 唯一，记录被忽略的治理缺口）、`governance_batch`（一次归因写入的批次与操作人）与 `governance_batch_item`（逐项旧值快照与结果）：需求与工作项的关联建议经人工确认后整批写入，撤销按批次还原并在数据已变化时跳过。只建表、不回填，可重复执行；叠加随后的 171、172 两表后为 127 张表。

`171_review_weekly_draft.sql` 新增 `review_weekly_draft`（按「空间 + 项目 + 周一日期」唯一）：团队周回顾页的「AI 起草」把人编辑后的本周总结与下周关注点按周保存，同一周重复保存覆盖。只存人确认后的文本，数字仍以周回顾实时统计为准、不落快照；`req_id` 用空串表示空间级草稿。只建表、不回填，可重复执行，执行后为 126 张表。

`172_ai_domain_setting.sql` 新增 `ai_domain_setting`（按「空间 + 能力域」唯一）：记录团队 AI 面板四个能力域（草稿 / 成文 / 归因 / 治理）的开启状态与授权档位（只建议 / 确认执行）。无记录即视为开启且确认执行，与既有行为一致，首次保存才落行。只建表、不回填，可重复执行，执行后为 127 张表。

`173_governance_scan.sql` 给 `workspace` 增加 `gov_scan_enabled` / `gov_scan_next_at` / `gov_scan_last_at` / `gov_scan_last_counts`：关联治理周扫默认开启，下次执行时间初始为空时只排期、不立即扫描（避免升级后补发历史通知），扫描完成后记录上次时间与三类缺口计数。只增列（时间与计数可空）、不回填，可重复执行，表数量不变（仍 127 张表）。已有库先执行本脚本，再启动新 jar。

`174_project_repo_shared.sql` 新增 `project_repo_project`（仓库绑定与关联项目，按 `repo_id + project_id` 唯一）并幂等回填存量仓库的主项目关联：同一项目集内的多个项目共用一条仓库绑定与一次 Git 同步，分支对关联项目都可见、可维护；`project_repo.req_id` 仍保留为主项目（新建同步分支的默认归属与列表展示），关联项目须同属一个项目集。只建表 + 回填、不改 `project_repo` 结构与唯一键，可重复执行，执行后为 128 张表。

`175_version_member.sql` 新增 `version_member`（版本相关人员手动名单，按 `version_id + user_id` 唯一）：只存手动加入的人，负责人与提测收件人仍由业务数据实时派生；范围变化、发布与逾期提醒按三者并集投递，成员退出空间时清理。只建表、不回填，可重复执行，执行后为 129 张表。已有库先执行本脚本，再启动新 jar。

`176_milestone_reminder.sql` 给 `project_milestone` 增加 `reminder_offsets`（提前提醒档位，逗号分隔天数，默认 `7,3,1,0`，0 为当天，空串为不提醒；限 0–30 天、去重后从大到小），并新建 `project_milestone_reminder`（按 `workspace_id + milestone_id + user_id + slot + target_date` 唯一，保证同一档位同一天只发一次，发送失败撤回记录）。只增列与建表、不回填历史，可重复执行，执行后为 130 张表。已有库先执行本脚本，再启动新 jar。

`177_demand_confirm_snooze.sql` 新增 `demand_confirm_snooze`（需求「待确认」队列的稍后提醒，按 `workspace_id + demand_id + user_id` 唯一，重复稍后只更新到期时间）：稍后只影响本人，到期后重新进入队列，不改需求状态与交付证据。只建表、不回填，可重复执行，执行后为 131 张表。已有库先执行本脚本，再启动新 jar。

`178_release_artifact_ref_optional.sql` 把 `version_release.artifact_ref` 从 `NOT NULL` 放宽为可空：没有 CI / 制品库或临时补录时，记录人可以留空表示「未记录制品标识」，不再被卡住。同一版本已有成功生产事件时，更换制品由后端返回非阻断提示，由记录人确认事实，不再直接拒绝；发布判重、回滚与重部署对制品的比较口径不变。脚本按 `information_schema` 判断可空性，已放开的库跳过，执行后表数量不变。已有库先执行本脚本，再启动新 jar。

`179_app_notification_ref_sub_id.sql` 给 `app_notification` 增加可空的 `ref_sub_id`（关联子对象，如文档评论ID），供通知精确落到评论位置；按 `information_schema` 判断列是否存在，已存在则跳过，执行后表数量不变。已有库先执行本脚本，再启动新 jar。

`180_version_project.sql` 新建 `version_project`（版本覆盖项目，主键 `workspace_id + version_id + project_id`）与 `version_release_project`（发布记录实际覆盖项目，主键 `workspace_id + release_id + project_id`）：一个版本可覆盖项目集下多个项目，工作项/需求按覆盖项目汇总；空覆盖行的存量版本仍按「只覆盖自身所属项目」解释。只建表、不回填，可重复执行，执行后为 133 张表。已有库先执行本脚本，再启动新 jar。

`181_project_set_access.sql` 新建 `project_set_member`（成员 × 项目集默认权限，未设置=跟随成员默认口径），并给 `project_member` 增加 `origin`（project=项目级覆盖 / set=项目集继承 / seed=不可见种子）：项目集授权在保存、项目新建、项目换集、项目集删除时物化到 `project_member`，既有可见范围 SQL 无需改动；项目级覆盖优先级最高。首次执行会把 assigned 成员的 `none` 行回填为 seed；列已存在时跳过建列与回填。执行后为 134 张表。已有库先执行本脚本，再启动新 jar。

`182_doc_comment_edit_reaction.sql` 给文档评论补编辑留痕与表情回应：`req_doc_comment` 增 `edited_at`（最近一次编辑时间，空=未编辑）与 `reactions`（JSON：emoji → 账号 ID 数组）。表情回应只记录谁点的，不新建表、不改回复层级；编辑仅作者本人可做，仍要求当前项目可交互。存量评论两列均为空，不推断历史编辑；执行后表数量不变。

`183_task_comment_edit.sql` 给工作项评论补编辑留痕：`task_comment` 增 `edited_at`（最近一次编辑时间，空=未编辑）。编辑仅作者本人可做，仍要求当前项目可交互；编辑不重新通知被提及人。存量评论该列为空，列表继续按未编辑展示；执行后表数量不变。

`184_spring_session.sql` 新增 `SPRING_SESSION` 与 `SPRING_SESSION_ATTRIBUTES` 两表（Spring Session JDBC 官方 MySQL 结构，只补字符集与注释），把登录会话从 Tomcat 进程内存改为落 MySQL：后端重启、升级或被强杀后登录态仍保留，不再把所有人踢回登录页；会话超时继续由 `server.servlet.session.timeout`（默认 30 天）控制，过期行由应用每分钟清理。会话属短生命周期数据，无需单独纳入业务备份口径、不参与空间 / 项目级联清理；升级后现有用户重登一次即可，不回填旧会话。脚本幂等，执行后为 136 张表。已有库先执行本脚本，再启动新 jar。

`186_doc_watch.sql` 新增 `req_doc_watch`（文档关注：每人每篇一条，主键 `doc_id + user_id`）：关注与收藏分开，收藏是书签，关注决定新评论的通知收件人；评论创建时除 @提及、负责人与回复对象外，再向关注人投递通知（偏好项 `doc_watch`）。2026-12-12 起已发布文档的正文/标题等更新也按同一偏好通知关注人（30 分钟内合并，自动保存不触发，无结构变更）。文档删除 / 移入回收站、项目删除、空间清空时一并清理关注关系。只建表、不回填，可重复执行，执行后为 138 张表。已有库先执行本脚本，再启动新 jar。

`188_reminder.sql` 新增对象级定时提醒两表：`reminder`（一条提醒 = 一个对象 + 一个触发时间 + 一个设置人，`status` 为 scheduled/sending/sent/canceled，`claim_token`/`claim_until` 供多实例扫描时租约防重复领取）与 `reminder_recipient`（每个收件人一条，记录邮件开关与投递结果，失权/退空间/对象删除记为 skipped）。只建表、不回填；对象删除由扫描任务在触发时识别并取消，不侵入业务删除链路。可重复执行，执行后为 140 张表。已有库先执行本脚本，再启动新 jar。

`189_reminder_generic.sql` 把提醒目标通用化并支持个人提醒：`reminder.object_id` 允许为空（`object_type='personal'` 的个人提醒没有业务对象），只改列约束与注释，不新增表，表数仍为 140。

`190_version_partial_release_repair.sql` 让版本收口按覆盖范围全量交付，并新建 `version_release_plan_auto_demand`（记录计划就绪时自动排期的需求，计划取消 / 删除 / 重开时仅回退仍指向原版本、状态仍为「已排期」的需求）：已发布 ⇔ 覆盖范围内每个项目都有一条仍生效的正式生产发布条目，历史「部分发布」但覆盖不全的版本退回进行中，覆盖不全的已完成计划重开为就绪。建表用 `IF NOT EXISTS`、修数据以当前状态为条件，可重复执行，执行后为 141 张表。已有库先执行本脚本，再启动新 jar。

`191_work_snooze.sql` 新增 `work_snooze`（「我的工作」一键稍后：按 `workspace_id + user_id + object_type + object_id` 唯一，重复稍后只更新到期时间）：稍后只影响本人待我处理队列，`snooze_until > NOW()` 期间从工作项 / 待评审需求 / 测试计划 / 里程碑队列隐藏，到点自动回来，默认不发通知，不设扫描任务；`object_title` / `project_name` 存快照供「已稍后」面板展示。只建表、不回填，可重复执行，执行后为 142 张表。已有库先执行本脚本，再启动新 jar。

`192_workspace_env_option.sql` 新增 `workspace_env_option`（空间级执行环境候选：按 `workspace_id + name` 唯一，`sort_order` 决定下拉顺序，`name` 最多 120 字）：存放成员在执行结果 / 缺陷「执行环境 / 发现环境」下拉里显式「＋ 新增」的候选值，全空间共享；内置常见浏览器 / 系统预设由前端提供，不入表也不可删。成员（查看者以外）可新增，空间主 / 管理员在「设置 → 成员与角色 → 管理执行环境候选」删除；删除只影响候选建议，不改历史执行记录文本，也不参与鉴权与统计。空间清空 / 删除时一并清理。只建表、不回填，可重复执行，执行后为 143 张表。已有库先执行本脚本，再启动新 jar。

`193_workspace_option.sql` 新增 `workspace_option`（空间级字段候选字典：按 `workspace_id + kind + name` 唯一，`kind` 取 doc_type / case_type / case_stage / severity / demand_kind，`sort_order` 决定下拉顺序，`name` 最多 12 字）：存放成员在文档类型、用例类型、适用阶段、缺陷严重度、需求类型下拉里显式「＋ 新增」的候选值，全空间共享；内置预设仍由前端提供，不入表也不可删。成员（查看者以外）可新增，空间主 / 管理员在「设置 → 工作流 → 字段候选」删除；删除只影响候选建议，不改历史数据文本，也不参与鉴权与统计。空间清空 / 删除时一并清理。只建表、不回填，可重复执行，执行后为 144 张表。已有库先执行本脚本，再启动新 jar。

`194_version_watch.sql` 新增 `version_watch`（版本关注人：主键 `(version_id, user_id)`，`workspace_id` 记归属空间，`added_by` 记操作人）：让普通成员在版本详情页自行「关注 / 取消关注」，关注的版本进入「我的工作 → 我关注的」。关注人独立于「相关人员」，**不写入 `version_member`**，也不并入 `selectRelatedUserIds` 的名单；范围变化、发布、逾期通知在发送时把相关人与关注人合并去重，同一人只收一次，关注人不会因关注而在版本成员里重复出现。「提醒相关人员」仍只面向相关人员，不含关注人。版本删除由外键级联清理，成员退出空间、账号删除由服务端联动清理。只建表、不回填，可重复执行，执行后为 145 张表。已有库先执行本脚本，再启动新 jar。

`195_version_doc_link.sql` 新增 `version_doc_link`（版本—文档显式关联：主键 `(workspace_id, version_id, doc_id)`，`created_by` 记操作人）：版本详情的文档页签在原有「需求排入版本 / 工作项引用」派生文档之外，允许把技术方案、上线清单这类不挂单条需求的项目文档手动挂到版本上。文档本身仍归所属项目（`requirement_doc.req_id`），版本只保存引用；只能关联版本覆盖项目（宿主 + 集级覆盖）内且当前查看人可见的文档，关联不会扩大阅读权限。列表合并去重，显式关联优先显示为「手动挂载」。版本或文档删除由外键级联清理，可重复执行，执行后为 146 张表。

`196_test_bug_link.sql` 新增 `test_bug_link`（用例执行缺陷追溯关联：`bug_task_id` 指向缺陷工作项，`case_id` / `plan_id` 均可空，`workspace_id` / `req_id` 记归属，`created_by_user_id` 记导入操作人）：迁移导入缺陷时可带上关联用例与测试计划，用于执行结果、版本质量与交付报告的追溯；它**不写入 `test_case_run`**，不伪造执行轮次，待复测仍由执行结果派生。用例或计划删除由外键级联清理，缺陷删除与空间清空由服务端级联清理。只建表、不回填，可重复执行，执行后为 147 张表。已有库先执行本脚本，再启动新 jar。
`197_doc_comment_digest.sql` 给 `app_notification` 增加 `agg_count`（int，0=普通通知，N>=2=窗口内合并的文档评论数）与 `agg_actors`（varchar(512)，去重参与人显示名，最多 5 个）两列：同一收件人 + 同一文档 30 分钟内的评论通知在通知中心原地合并为一条摘要，标题带条数、正文带参与人与最新一条，合并时把 `read_at` 置空重新提醒；@ 提及通知标题固定以「提到了你」结尾，不参与合并。只增列、不回填，可重复执行，执行后仍为 147 张表。已有库先执行本脚本，再启动新 jar。

不要执行 `sql/legacy/` 与 `sql/seeds/` 下的文件；前者只保留旧版本结构用于追溯，后者是旧结构的演示种子。

## 3. 基线漂移校验

发布前运行：

```bash
python3 tools/check_baseline_drift.py
```

它会把根目录所有增量脚本里的表、列、索引与 `sql/baseline/01_schema_full.sql` 对照，避免“基线漏列、首次请求 500”。

## 4. 演示数据

`sql/seeds/` 下的种子脚本生成于模块改为项目级之前，包含旧的 `task.category` / 空间级 `category` 写法，**不能直接导入当前基线**。当前推荐：

- 本地起空库后，用后端启动引导的 `admin` 账号在界面创建项目与数据；
- 本地独立 namespace full 模拟与 990 回读已通过，独立于本次已完成的完整生产模拟（8 模拟用户／4 共享空间／11 项目／33 版本／66 需求／275 任务／44 计划／66 事件，另有 admin 与自动个人空间）。生产只读 1747 GET／3 login，7463 有效断言零失败／零 API 错误；完整生产 52 表 SQL 空库恢复验证已完成，生产 Chrome 1440/390px、24 次入口导航、93 项有效断言通过，0 runtime/console/HTTP 错误。详细规模、计数与 DDL 比较边界见 [`CHANGELOG.md`](../CHANGELOG.md)；本轮不从旧种子回放 61/62，不迁移旧历史。

不要把 `sql/seeds/` 当作当前全新安装步骤。各文件来源与状态见 [`seeds/README.md`](seeds/README.md)。

`198_demand_recycle.sql` 把需求删除改为软删除：`demand` 增 `deleted_at` / `deleted_by` / `deleted_by_user_id` / `delete_reason` 与 `(workspace_id, deleted_at)` 索引，删除只打标记，关联工作项、用例、文档、评论与关注全部保留；30 天内可由创建人、项目可写成员或空间管理员恢复，到期由后端定时任务与空间主/管理员手动「彻底删除」执行原级联清理。只增列与索引、不回填，可重复执行，执行后仍为 147 张表。

`199_demand_hold_defer.sql` 给 `demand` 增冻结与暂缓字段：`held` / `hold_reason` / `hold_until` / `held_by` / `held_by_user_id` / `held_at` 与 `decision_due_date`，并加 `(workspace_id, held, status)` 索引。冻结是正交标记，不改主状态与看板列位置，只暂停编辑、排期与自动完成；暂缓是关闭原因 `defer`，记录复核日期，不自动恢复。只增列与索引、不回填，可重复执行，执行后仍为 147 张表。

`200_demand_search_export.sql` 为万级需求池补检索与异步导出：给 `demand` 建 `ngram` 全文索引 `ft_demand_search(title, description, source)` 与 `(workspace_id, status, updated_at)` 索引；新建 `export_task` 记录后台导出的条件快照、进度、文件与失败原因，文件落 `data/exports`，前端轮询进度并可取消/下载。只增索引与表、不回填，可重复执行，执行后为 148 张表。已有库先执行 198 → 199 → 200，再启动新 jar。

`201_reminder_repeat_anchor.sql` 给 `reminder` 增 `repeat_rule` / `rule_base` 两列：定时提醒除一次性绝对时间外，可存 `weekly:1@09:00`（每周一 9:00 直到完成）、`due:1@09:00`（截止前 1 天）、`expect:3@09:00`（期望交付前 3 天）这类规则本身；服务端扫描时按对象当前日期重算，对象完成即停，日期调整自动跟随，`rule_base` 存创建时的基准日快照。只增列、不回填，旧提醒保持一次性行为，可重复执行，执行后仍为 148 张表。

`202_notification_snooze.sql` 给 `app_notification` 增 `snooze_until`：非空且未到点时，该条通知不进消息列表、未读角标、类型计数与「全部已读」，到点后原样浮回并保留原未读状态，等于再提醒一次。稍后只隐藏单条（文档评论聚合按一条处理），不改对象或任务本身的截止日期。只增列与索引、不回填，历史通知为 NULL 行为不变，可重复执行，执行后仍为 148 张表。

`203_task_recycle.sql` 给 `task` 增 `deleted_by` / `deleted_by_user_id` / `delete_reason` 三列与 `(workspace_id, deleted_at)` 回收站分页索引：工作项软删除时记下删除人显示名、账号与原因，回收站可按项目、删除人、保留天数与关键字筛选，并在删除确认里预览「删掉后会带走什么」。不改删除与恢复语义、不回填历史，可重复执行，执行后仍为 148 张表。已有库先执行 203，再启动新 jar。

`204_task_log_actor_type.sql` 给 `task_log` 增 `actor_type`（`user` / `ai` / `system`，默认 `user`）：工作项编辑写结构化 `change_data`（标题、描述、负责人、日期、标签等核心字段的变更前后值）时一并记录写入来源，AI 助手、需求拆分与文档生成任务的写入标为 `ai`，系统任务标为 `system`，人工操作保持 `user`。只增列、不回填历史、可重复执行，执行后仍为 148 张表。

`206_ai_trust_stage1.sql` 新增 AI 信任层与阶段 1 四表：`ai_draft_item`（AI 结果草稿架：按 `workspace_id + user_id + group_key + version` 保存正文、来源动作、关联对象与采纳标记，删除为软标记并保留版本历史）、`ai_assistant_session`（助手会话服务端备份，按用户与空间隔离，支持换设备恢复）、`ai_action_ledger`（AI 写操作台账：动作、对象、写入前后字段快照、字段 diff、状态 applied/undone/failed、可撤销与原因、来源与错误信息）、`version_test_draft`（提测单草稿历史：版本范围、收件人、说明/重点/回归、来源 ai/manual）；同时给 `app_user` 之外不新增列。只建表、不回填，表数由 148 增至 152。

`207_workspace_doc_formats.sql` 给 `workspace` 增加可空列 `doc_formats_json`，保存空间级新建文档格式启停与显示名称；默认开启 Markdown 和表格、关闭旧富文本（Univer），导入与模板统一落 Markdown。只影响新建入口，不改存量文档，不新增表，执行后仍为 152 张表；存在性守卫可重复执行，必须先于包含该功能的新版 jar 启动。

`208_doc_member_roles.sql` 给 `doc_visibility_member` 增加 `role`（`view` / `comment` / `edit`，默认 `edit`）：仅对可见范围为「指定成员」的文档生效，用于单独设置某篇文档的只读、可评论或可编辑；历史行默认 `edit` 行为不变，文档负责人与空间管理员仍可编辑，未指定成员时退回项目权限口径。只增列、不回填，存在性守卫可重复执行，执行后仍为 159 张表；已有库先执行本脚本，再启动新 jar。

`210_req_doc_source.sql` 给 `requirement_doc` 增 `source_kind`（`ai_file` 助手对话上传文件生成 / 更新正文，`import_file` 新建文档时直接导入文件；空表示人工创建或其他）与 `source_files`（来源文件名清单 JSON：`name / ext / chars / truncated`）两列：用于记录文档正文由导入文件或 AI 助手文件生成，不保存原始文件本身；普通编辑保存不覆盖来源，新建文档直接导入与助手写入正文时落来源。只增列、不回填（存量文档为 NULL 按人工创建处理）、可重复执行，执行后仍为 152 张表。已有库先执行本脚本，再启动新 jar。

`211_ai_knowledge_ci_automation.sql` 新增四张表并增三列：`ai_knowledge_chunk`（语义检索分块：按对象类型 / 对象 ID / 项目 / 空间保存正文分块、序号与词项 TF-IDF 索引，查询时按权限过滤）、`ai_knowledge_index_state`（索引构建状态：单空间一行，记录来源数、分块数、最近构建时间与耗时）、`ci_test_result`（CI / 自动化测试结果回传：项目、可选版本、来源 / 流水线 / 套件名、总数与通过 / 失败 / 跳过数、报告地址与执行时间，用于版本发布检查只读参考与发布时冻结快照）、`ai_automation_rule`（自然语言自动化规则：空间、名称、模板类型、阈值 JSON、接收人与执行状态 / 最近试运行摘要与时间）；另给 `ai_automation_rule` 增 `last_dry_run_at` / `last_dry_run_summary`（用于强制先试运行再启用与编辑后重置）、给 `ai_draft_item` 增 `feedback_reason`（点踩原因，200 字以内）。只建表与增列、不回填，可重复执行，表数由 152 增至 156。已有库先按 210 → 211 顺序执行，再启动新 jar。

`212_ai_stage2.sql` 新增 AI 阶段 2 两表：`ai_insight_state`（洞察处理记录：按 `workspace_id + user_id + insight_key` 唯一，保存忽略 / 稍后 / 转任务状态、稍后截止日、转出的工作项 ID 与说明；只记录人的决定，不保存模型原文，也不作为第二套通知中心）与 `ai_brief_delivery`（简报订阅投递记录：按 `workspace_id + user_id + channel + frequency + period_key` 唯一，记录 `pending / delivered / skipped / failed`、入简报事项数与说明，用于同一周期重复投递去重与每日提醒上限统计）。只建表、不回填，个人偏好仍存 `ai_agent_preference`；表数由 156 增至 158。已有库按 211 → 212 顺序执行，再启动新 jar。

`213_req_doc_history_summary.sql` 给 `requirement_doc_history` 增 `visibility`（快照时可见范围）、`published`（快照时是否已发布）与 `summary`（相对上一版快照的变更摘要 JSON）三列：仅用于历史版本列表展示本版改了什么与阅读态按「显示更改」高亮新增 / 修改 / 删除，由保存时一次算好；存量快照三列为 NULL 并按无摘要降级展示。只增列、不回填、可重复执行，执行后仍为 158 张表。

`214_doc_watch_prompt.sql` 新增 `req_doc_watch_prompt`（文档关注参与提示状态：每人每篇一条，主键 `doc_id + user_id`）：记录 `never_prompt`（选过不再提示或取消过关注）、`snooze_until`（选「先不用」后 2 天内不再提示）与 `prompt_count`（最多主动提示 3 次），由后端在参与（评论 / 回复 / 手动保存）后领取并展示轻提示；关注后清除该行、取消关注写入永不再提示。关注关系仍存 `req_doc_watch`，本表只控提示频率，不影响通知收件人。只建表、不回填、可重复执行，表数由 158 增至 159。已有库按 213 → 214 顺序执行，再启动新 jar。

`215_table_collation_unify.sql` 把早期建表未显式写 `COLLATE` 而落到 `utf8mb4_0900_ai_ci` 的六张表统一转为 `utf8mb4_unicode_ci`：`mail_setting` / `mail_delivery`（26 号脚本，早期基线亦如此；`app_user.email = mail_delivery.recipient` 等关联报 `ERROR 1267`，如 `countRecentDocNotify`）、`delivery_note` / `delivery_note_snapshot` / `delivery_note_share`（81 号脚本）与 `delivery_note_plan`（134 号脚本）。只做 `CONVERT TO CHARACTER SET`，幂等、不改表数（仍 159 张表）；表不存在时跳过；`81` / `134` 与基线已同步显式写 `COLLATE=utf8mb4_unicode_ci`，`check_baseline_drift.py` 增加门禁，后续增量漏写 COLLATE 会直接报错。

`216_wecom_corp_push_only.sql` 放宽 `wecom_corp.callback_base_url` 为可空：留空即「仅消息推送」，该企业不开企微免登、自助绑定与入口短链，成员由平台管理员在「成员」里录入企微 UserID，应用消息照常发送。消息卡片跳转链接与邮件同口径使用 `MAIL_BASE_URL`，未配时降级为不含链接的文本消息。不回填存量登记（原回调地址不变），不改表数（仍 159 张表）；列已可空时跳过。已有库先执行本脚本，再启动新 jar。

`217_message_record_workspace.sql` 给 `mail_delivery` 增可空列 `workspace_id`（所属空间 ID；账号安全通知等账号级邮件为空）并给 `mail_delivery` / `wecom_msg_log` 各增 `(workspace_id, created_at, id)` 索引，供设置页「消息记录」按空间合并分页查询企微消息与事件邮件。只增列与索引、不回填存量行（历史邮件不归属任何空间、不出现在消息记录页），不改表数（仍 159 张表）；列/索引已存在时跳过。已有库先执行本脚本，再启动新 jar。

`218_req_doc_edit_mode.sql` 给 `requirement_doc` 增 `edit_mode`（`editable` 可编辑 / `readonly` 仅可读，默认 `editable`；后续 219 扩展 `partial` 部分成员可编辑）：文档负责人或空间管理员 / 空间主可在调整可见范围时一并设置，对已发布文档生效；设为仅可读后，非负责人、非空间管理员即使项目可写也只能查看与评论，不能编辑正文、标题、状态或恢复历史，草稿不受影响。只增列、不回填存量（默认 `editable` 与升级前一致），存在性守卫可重复执行，不改表数（仍 159 张表）。已有库先执行本脚本，再启动新 jar。

`219_req_doc_edit_editors.sql` 给 `requirement_doc` 增 `edit_member_ids`（逗号分隔的成员账号 ID，默认空串）：配合 `edit_mode='partial'` 支持「部分成员可编辑」，仅名单内成员可编辑正文，其他可见成员保持可读可评论；负责人与空间管理员始终豁免，名单 1–50 人且须在项目可见范围内，可见范围为指定成员档时还须在可见名单内。只增列、不回填、存在性守卫可重复执行，不改表数（仍 159 张表）；先执行 218 再执行本脚本，再启动新 jar。

`220_mention_record.sql` 新增「我发出的提及」两表：`mention_record`（我发出的 @ 提及记录：按 `workspace_id + ref_kind + ref_id + ref_sub_id` 唯一保存一次评论或一篇文档正文的快照，编辑后更新正文与收件人、不重复记一条，评论删除只标记 `comment_deleted` 保留记录；`kind` 区分工作项 / 文档 / 文档表格 / 需求 / 用例 / 版本）与 `mention_record_recipient`（被 @ 人及其显示名快照，未读 / 已读在查询时按 `app_notification` 实时派生）。只建表、不回填历史提及、可重复执行，表数由 159 增至 161；已有库先执行 219 → 220，再启动新 jar。

`221_reminder_anchor.sql` 给 `reminder` 增 `anchor_kind` / `anchor_ref` / `anchor_quote` / `anchor_label` 四列与索引 `idx_reminder_anchor`（`workspace_id, object_type, object_id, anchor_kind, anchor_ref, status`）：定时提醒除对象级外支持对象内锚点——`comment`（评论 ID，统一按字符串存）、`text`（选中文字，`ref` 为 `t:` + 12 位哈希）、`cell`（文档表格 `{表序号}!{A1}`），`field` 预留；引用与展示文案为服务端落库的短快照。只增列与索引、不回填存量（`anchor_kind=''` 即对象级，行为不变），存在性守卫可重复执行，表数不变（仍 161 张表）；同一对象上限 20 条只统计对象级，同一锚点另设 5 条上限。已有库先执行 221，再启动新 jar。

`222_demand_lead.sql` 新增业务线索池与注册申请三表：`demand_lead`（线索：标题 / 补充说明 / 场景 / 来源与客户 / 提交人（可匿名带邮箱）/ 状态 `triage` 待梳理、`converted` 已转需求、`merged` 已合并、`rejected` 不采纳 / 关联需求 `linked_demand_id` / 合并目标 `merged_into_id` / 不采纳原因；`lead_no` 走 `number_seq` 的 `lead` 序列，展示为 `XS-001`）、`demand_lead_log`（线索处理记录：create / convert / merge / reject，含操作者与摘要）、`lead_registration`（未注册业务方的账号注册申请：`pending` / `approved` / `rejected`，通过后生成登录名与初始密码并邮件回告，`mail_sent` 记录投递结果）。只建表、不回填，可重复执行，表数由 161 增至 164；已有库先执行 222，再启动新 jar。
