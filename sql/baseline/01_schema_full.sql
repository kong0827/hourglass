-- ============================================================================
-- sql/baseline/01_schema_full.sql · 沙漏 Hourglass 完整基线 DDL（MySQL 8，utf8mb4）
-- Updated 2026-12-18: full schema after migrations 01-222 (164 tables；107/108/130 为数据回填、110/116/117/118/122/124/126/127/128/129/132/137/138/139/140/143/144/152/153 为列变更，均不改表数；123 新增周五补记承接表、131 新增文档收藏表、133 新增 AI 用量日聚合表、134 新增交付说明计划草稿表并扩展快照范围列、135 新增文档引用表、136 新增发布计划分享表、141 新增 API 个人访问令牌表、142 新增企业微信多企业免登与消息 5 张表、146 新增项目风险登记表、145 新增企业微信群机器人表、147 新增版本提测单与收件人 2 张表、152 新增文档分享访问明细表；138 发布计划名称列、139 用例集示例包标记列、140 需求业务提出日期列、143 通知企微开关列、144 发布准备按人企微入队时间列、152 文档分享密码/水印/次数列、153 用例类型/适用阶段/标签列；154 新增用例评论表；155 新增附件正文索引表、156 新增文档章节索引表、157 新增用例评审列（不改表数）；158 新增测试计划用例分派列（不改表数）；159 新增 AI 助手运行、步骤轨迹、治理策略、分级授权、触发器与显式偏好六表；161 增加团队 AI 超时三列（不改表数）、162 新增平台运行参数表；163 邀请增加定向邮箱/账号与接受记录列（不改表数）、164 需求描述放宽为 mediumtext 富文本（不改表数）、165 新增测试计划批量执行幂等两表、166 账号邮箱唯一索引（不改表数）、167 通知引用类型放宽到 32 字符（不改表数）、168 文档评论引用字符区间锚点列（不改表数）、169 个人 AI 启用默认列（不改表数）、170 新增关联治理忽略与批次 3 张表、171 新增团队周回顾草稿表、172 新增 AI 能力域设置表、173 增加关联治理周扫四列（不改表数）、174 新增仓库关联项目表、175 新增版本成员手动名单表、176 新增里程碑提醒档位列与提醒去重表、177 新增需求待确认稍后提醒表；178 放宽发布制品摘要为可空、179 通知增加文档评论落点子对象列（均不改表数）；180 新增版本覆盖项目与发布实际覆盖项目两表；181 新增项目集级成员授权表（`project_set_member`）；182 给文档评论增编辑时间与表情回应列（不改表数）；183 新增登录会话两表（`SPRING_SESSION` / `SPRING_SESSION_ATTRIBUTES`）；185 新增版本评论表（`version_comment`）；186 新增文档关注表（`req_doc_watch`）；188 新增对象级定时提醒两表（`reminder` / `reminder_recipient`）；189 提醒目标通用化与个人提醒（不新增表）；190 新增发布计划自动排期需求表（`version_release_plan_auto_demand`）；191 新增「我的工作」一键稍后表（`work_snooze`）；192 新增空间级执行环境候选表（`workspace_env_option`）；193 新增空间级字段候选字典表（`workspace_option`）；194 新增版本关注表（`version_watch`）；195 新增版本—文档显式关联表（`version_doc_link`）、196 新增用例执行缺陷追溯关联表（`test_bug_link`）、197 给站内通知增加评论聚合两列、198 需求改为可恢复软删除、199 给需求增冻结与暂缓列、200 新增需求搜索导出任务表（`export_task`）、201 定时提醒增加相对规则列、202 给通知增稍后提醒列、203 给工作项增删除人与删除原因列及回收站分页索引、204 给任务时间线增写入来源列、205 给空间增文档页签配置 JSON 列、206 新增 AI 草稿架、助手会话、AI 操作台账、版本提测起草 4 表、207 新增 AI 洞察处理记录与简报投递记录 2 表（`ai_insight_state` / `ai_brief_delivery`）、208 给文档历史快照增可见范围 / 发布态 / 变更摘要三列（不改表数）、209 新增文档关注提示状态表（`req_doc_watch_prompt`）、210 给文档增正文来源类型与来源文件清单两列（不改表数），除 200/209 外均不改表数，表数增至 155；211 新增语义检索索引、索引状态、CI 结果回传与自然语言自动化规则四表（`ai_knowledge_chunk` / `ai_knowledge_index_state` / `ci_test_result` / `ai_automation_rule`）并给 `ai_draft_item` 增反馈原因列（`feedback_reason`，不改表数），表数增至 159；220 新增「我发出的提及」记录与收件人两表（`mention_record` / `mention_record_recipient`），表数增至 161；222 新增业务线索池与注册申请三表（`demand_lead` / `demand_lead_log` / `lead_registration`），表数增至 164）。
--
-- 完整结构与 sql/01-70、71-89 增量链等效（含 64 测试流程、65 计划-版本关联、66 新成员默认不参与、68 成员公司与项目角色标注、69 成员职能与标签选项、70 项目手动排序、71 富文本描述、74 用例编号、76 需求人工交付判定、77 测试负责人、78 版本终态、79 承诺基线、80 项目里程碑、81 交付说明、82 工作项编号、83 发布条目编号、84 需求编号、85 发布计划编号、86 快照需求编号、87 编号序列、88 用例-工作项追溯、89 发布测试检查策略、93 模块目录层级与用例集、94 文档分类树与空间级文档、95 团队共享 AI 配置、96 动态分组与指定成员可见、97 子任务排序、98 项目多仓库 Git 只读同步、99 文档可见范围、100 用例目录合并与嵌套分组、101 文档分类默认可见范围、102 工作项历史发布人工标记、103 需求池评论、104 需求关注人、105 需求已完成主状态、106 项目集与项目拆分、109 工作项终态已取消、110 评论正文放宽 2000 字、113 需求评审人、114 测试计划执行人、115 发布准备与计划关注、116 推送补充说明、117 企业微信群发送结果、118 保存视图参数放宽、119 交付说明分享补强、120 周五补记、121 轻量自动化与定时报告、123 周五补记未处理项承接、124 工作项创建人、125 文档表格格式、126 发布制品摘要选填、127 发布维护权限范围、128 文档回收站与分享复制开关、129 人工标记发布的空间可配置、130 已有列偏好补入发布态列、131 文档收藏、132 用例执行逐步结果、133 AI 用量日聚合、134 交付说明按发布计划生成、135 文档引用与反链、136 发布计划只读分享、137 本轮提测时间、140 需求业务提出日期、141 API 个人访问令牌、142 企业微信多企业免登与消息五表、145 企业微信群机器人、146 项目风险登记、147 版本提测单与收件人、148 版本已发布事实回填、149 缺陷关闭权限列、150 项目档位能力列、151 成员部门列、152 文档分享密码与访问明细、153 用例类型/适用阶段/标签列、154 用例评论表、155 附件正文索引、156 文档章节索引、157 用例评审列、158 测试计划用例分派列、159 AI 助手六表、161 团队 AI 超时三列、162 平台运行参数表、163 定向邀请列、164 需求描述富文本、165 测试计划批量执行幂等两表、166 账号邮箱唯一索引、167 通知引用类型放宽到 32 字符、168 文档评论引用字符区间锚点列、170 关联治理三表、171 周回顾草稿表、172 AI 能力域设置表、173 关联治理周扫四列、174 仓库关联项目表、175 版本成员手动名单表、176 里程碑提醒档位与去重表、177 需求待确认稍后提醒表、178 发布制品摘要可空、179 通知子对象落点列、180 版本覆盖项目与发布实际覆盖项目两表、181 项目集级成员授权表、182 文档评论编辑时间与表情回应列、183 登录会话落库两表、192 空间级执行环境候选表、193 空间级字段候选字典表、194 版本关注表、207 空间新建文档格式配置列、210 文档正文来源两列、211 语义检索与 CI 回传及自动化规则四表）；不包含历史业务数据回填。
-- 全新部署执行本文件即可，无需再跑 sql/ 目录；已有库的日常升级仍使用 sql/ 增量脚本。
-- 可重复执行（DROP TABLE IF EXISTS + CREATE TABLE）。
-- ⚠ 本文件含 USE hourglass 与 DROP TABLE，只适用于目标库就是 hourglass 的全新部署。
--   在已有同名库的机器上做验证，必须先把下方 USE 行改成临时库名，否则会清空现有库表。
-- 执行（需 root 或具 CREATE USER / GRANT 权限的账号）：
--   mysql -uroot -p --default-character-set=utf8mb4 < sql/baseline/01_schema_full.sql
-- ============================================================================

-- 0. 建库 + 应用账号
CREATE DATABASE IF NOT EXISTS hourglass DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 应用账号：host '%' 允许外部连接，库内全部权限（增删改查、建表/改表/删表、视图、触发器、导入导出等）。
-- 账号固定为 hourglass / Dzqh@123456；脚本重跑会把该账号密码重置为此值。
-- 外部直连还需 MySQL 服务的 bind-address 非 127.0.0.1，且防火墙放行 3306。
CREATE USER IF NOT EXISTS 'hourglass'@'%' IDENTIFIED BY 'Dzqh@123456';
ALTER USER 'hourglass'@'%' IDENTIFIED BY 'Dzqh@123456';
-- 库级授权：ALL PRIVILEGES 覆盖增删改查、建表/改表/删表、索引、视图、触发器、存储过程与事件等
GRANT ALL PRIVILEGES ON `hourglass`.* TO 'hourglass'@'%';
FLUSH PRIVILEGES;
-- 执行后回显该账号的实际授权，确认可访问 hourglass 库
SHOW GRANTS FOR 'hourglass'@'%';

USE hourglass;
/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
DROP TABLE IF EXISTS `ai_shared_setting`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_shared_setting` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `scope` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'platform / workspace',
  `scope_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '0' COMMENT 'platform 固定为 0；workspace 存空间 ID',
  `provider` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'AI 厂商；空=未配置',
  `base_url` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'API 基址（不含 /chat/completions）',
  `model` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '模型名',
  `api_key` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'API Key（AES-GCM 加密，v1: 前缀）',
  `enabled` tinyint(1) NOT NULL DEFAULT '0' COMMENT '是否启用该作用域的共享 AI',
  `allow_personal` tinyint(1) NOT NULL DEFAULT '1' COMMENT '是否允许成员改用个人 Key（仅 platform 行生效）',
  `connect_timeout_ms` int DEFAULT NULL COMMENT 'AI 连接超时（毫秒），NULL=沿用环境变量默认',
  `read_timeout_ms` int DEFAULT NULL COMMENT 'AI 回答/读取超时（毫秒），NULL=沿用环境变量默认',
  `stream_timeout_ms` int DEFAULT NULL COMMENT 'AI 流式回答超时（毫秒），NULL=沿用环境变量默认',
  `updated_by` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近修改人显示名',
  `updated_at` datetime DEFAULT NULL COMMENT '最近修改时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_shared_scope` (`scope`,`scope_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='团队 / 空间共享 AI 配置（密钥加密存储）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_usage_daily`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_usage_daily` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `day` date NOT NULL COMMENT '统计日期（服务器本地时区）',
  `intent` varchar(48) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '回答类型：answer / query:xxx / create_task / error 等',
  `calls` int NOT NULL DEFAULT '0' COMMENT '调用次数',
  `failures` int NOT NULL DEFAULT '0' COMMENT '失败次数',
  `prompt_tokens` bigint NOT NULL DEFAULT '0' COMMENT '输入 token 合计',
  `completion_tokens` bigint NOT NULL DEFAULT '0' COMMENT '输出 token 合计',
  `total_ms` bigint NOT NULL DEFAULT '0' COMMENT '端到端耗时合计（毫秒）',
  PRIMARY KEY (`workspace_id`,`day`,`intent`),
  KEY `idx_ai_usage_day` (`day`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 助手用量日聚合（不存问题原文）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `api_token`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `api_token` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '令牌ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属账号ID',
  `name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用户起的名字',
  `prefix` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '展示前缀，如 hg_9f3a2c1b',
  `token_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'SHA-256(完整令牌) 十六进制',
  `scope` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'read' COMMENT 'read|write',
  `epoch` bigint NOT NULL COMMENT '签发时 app_user.session_version',
  `expires_at` datetime DEFAULT NULL COMMENT '为空表示不过期',
  `last_used_at` datetime DEFAULT NULL COMMENT '最近使用，按 5 分钟节流回写',
  `revoked_at` datetime DEFAULT NULL COMMENT '撤销时间',
  `created_at` datetime NOT NULL COMMENT '创建时间',
  `created_ip` varchar(64) DEFAULT NULL COMMENT '创建来源 IP',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_api_token_hash` (`token_hash`),
  KEY `idx_api_token_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='对外 API 个人访问令牌';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `app_notification`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `app_notification` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '通知ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '收件人用户ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '来源空间ID',
  `type` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '类型：task_remind/task_due/task_assigned/task_comment',
  `title` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标题',
  `body` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '正文',
  `ref_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联任务ID（点击直达）',
  `ref_kind` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联对象类型：demand/doc/branch/version/project/workspace/release_plan/version_test_submission',
  `ref_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联对象 ID（非任务通知深链）',
  `ref_sub_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联子对象ID（如文档评论ID，供通知精确落点）',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '通知对应业务对象所属项目ID（空=不按项目过滤）',
  `read_at` datetime DEFAULT NULL COMMENT '已读时间，空=未读',
  `snooze_until` datetime DEFAULT NULL COMMENT '稍后到何时：到点前不出现在列表与各类计数（未读状态保留）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '产生时间',
  `agg_count` int NOT NULL DEFAULT '0' COMMENT '聚合条数：0=普通通知，N>=2=窗口内合并的评论数',
  `agg_actors` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '聚合参与人显示名，逗号分隔，最多 5 个',
  PRIMARY KEY (`id`),
  KEY `idx_user_unread` (`user_id`,`read_at`,`id`),
  KEY `idx_user_ws` (`user_id`,`workspace_id`,`id`),
  KEY `idx_ws_ref` (`workspace_id`,`ref_task_id`),
  KEY `idx_user_ref_type` (`user_id`,`ref_task_id`,`type`,`created_at`),
  KEY `idx_user_ref` (`user_id`,`ref_kind`,`ref_id`),
  KEY `idx_user_ws_req` (`user_id`,`workspace_id`,`req_id`),
  KEY `idx_user_snooze` (`user_id`,`snooze_until`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='应用内通知';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `app_user`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `app_user` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用户ID',
  `username` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '登录名',
  `password_hash` varchar(72) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'bcrypt 密码哈希',
  `display_name` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '显示名（负责人默认值）',
  `email` varchar(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '个人事件邮件收件地址',
  `role` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'user' COMMENT '角色：admin/user（只管账号）',
  `disabled` tinyint(1) NOT NULL DEFAULT '0' COMMENT '1=账号已停用：不可登录、会话即刻失效；历史数据与负责人引用保留',
  `session_version` bigint NOT NULL DEFAULT '1' COMMENT '账号级会话代次；密码/角色变更时递增，旧会话失效',
  `work_start_hour` tinyint NOT NULL DEFAULT '9' COMMENT '每天几点开始计入工时（0-23）',
  `work_end_hour` tinyint NOT NULL DEFAULT '18' COMMENT '每天几点之后不再计入（1-24，24=当天24:00）',
  `work_max_hours` tinyint NOT NULL DEFAULT '8' COMMENT '每人每天最多计入几小时（1-24）',
  `ai_provider` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'AI 厂商：deepseek/qwen/moonshot/zhipu/hunyuan/openai/ollama/custom',
  `ai_base_url` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'API 基址（不含 /chat/completions）',
  `ai_model` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '模型名，如 deepseek-chat',
  `ai_api_key` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'API Key（AES-GCM 加密，v1: 前缀）',
  `ai_enabled` tinyint(1) NOT NULL DEFAULT '1' COMMENT '是否启用个人 AI（关闭时不发任何请求）',
  `ai_prefer` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'AI 来源偏好：NULL/auto=团队优先，personal=只用个人 Key',
  `last_workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '上次使用的空间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_username` (`username`),
  UNIQUE KEY `uk_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `attachment`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attachment` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '附件ID',
  `target_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属目标ID（任务/需求池需求）',
  `target_kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'task' COMMENT '目标类型：task任务/demand需求池需求/case_run执行记录/comment任务评论/doc文档',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `filename` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '原始文件名',
  `content_type` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'MIME 类型',
  `size` bigint NOT NULL DEFAULT '0' COMMENT '字节数',
  `stored_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '磁盘文件名',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '上传时间',
  PRIMARY KEY (`id`),
  KEY `idx_target` (`target_id`),
  KEY `idx_ws_target` (`workspace_id`,`target_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务附件';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `attachment_text`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attachment_text` (
  `attachment_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '附件ID（attachment.id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `ext` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '抽取扩展名：doc/docx/xls/xlsx/txt/md',
  `content_text` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '抽取出的纯文本（入库前截断）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ok' COMMENT 'ok=已索引 / empty=无文本 / failed=抽取失败',
  `indexed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近一次抽取时间',
  PRIMARY KEY (`attachment_id`),
  KEY `idx_at_ws` (`workspace_id`),
  FULLTEXT KEY `ft_at_content` (`content_text`) /*!50100 WITH PARSER `ngram` */,
  CONSTRAINT `fk_at_attachment` FOREIGN KEY (`attachment_id`) REFERENCES `attachment` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='附件正文索引（全局搜索用）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `audit_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `audit_log` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '日志ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '归属空间ID；登录等系统事件为空',
  `actor_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人用户ID；登录失败等场景可空',
  `actor_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人显示名/尝试账号快照',
  `action` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '动作：login/login_fail/logout/export/import/clear/role_change/member_add/member_remove/workspace_delete/project_delete/user_create/user_update/user_delete/password_reset',
  `target_type` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '对象类型：auth/user/workspace/member/project/data',
  `target_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '对象ID',
  `target_name` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '对象名称快照',
  `result` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'success' COMMENT 'success/fail',
  `detail` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '变更摘要（不记录密码/Token）',
  `ip` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '来源IP',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发生时间',
  PRIMARY KEY (`id`),
  KEY `idx_ws_id` (`workspace_id`,`id`),
  KEY `idx_ws_created` (`workspace_id`,`created_at`),
  KEY `idx_actor` (`actor_id`,`id`),
  KEY `idx_action_time` (`action`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=370 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='系统审计日志（安全事件最小集）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `board_column`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `board_column` (
  `id` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '列ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `name` varchar(12) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '列名',
  `color` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#8a8578' COMMENT '列颜色',
  `processing_rule` varchar(12) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'normal' COMMENT '处理规则：normal/waiting/ended',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '排序',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`workspace_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='看板列配置（每个空间一套）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `column_transition`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `column_transition` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `from_column` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '来源列ID',
  `to_column` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '目标列ID',
  `rule` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '流转规则：allow/reason/deny',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`workspace_id`,`from_column`,`to_column`),
  KEY `idx_ws_to` (`workspace_id`,`to_column`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='看板列状态流转规则（每空间一份）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `case_set`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `case_set` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例集ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement.id）',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '父分组ID（case_set.id），空串=顶级；子组继承父组可见范围',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '同级手动排序序号（小在前）',
  `name` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分组名称',
  `note` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '用途说明（这批用例服务于哪次测试目的）',
  `visibility` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'team' COMMENT 'team=团队共享（进证据）/members=指定成员可见（不进证据）/personal=仅自己可见（不进证据）',
  `kind` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'manual' COMMENT 'manual=手工挑选 / dynamic=按规则自动收录',
  `rule_json` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '动态分组收录规则（白名单字段 JSON），manual 为 NULL',
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT 'personal/members 时为创建人账号ID；team 为空串',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人显示名',
  `created_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `pack` tinyint(1) NOT NULL DEFAULT '0' COMMENT '示例包标记：1=示例用例包（可整包级联删除，见 sql/139）',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_set_parent_name` (`workspace_id`,`req_id`,`visibility`,`owner_user_id`,`parent_id`,`name`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`),
  KEY `idx_ws_req_parent` (`workspace_id`,`req_id`,`parent_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用例集（自定义分组，多归属；引用用例不复制；可嵌套）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `case_set_item`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `case_set_item` (
  `set_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例集ID（case_set.id）',
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例ID（test_case.id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `created_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '加入分组的账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入时间',
  PRIMARY KEY (`set_id`,`case_id`),
  KEY `idx_ws_case` (`workspace_id`,`case_id`),
  KEY `idx_ws_set` (`workspace_id`,`set_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用例集成员（引用；删除分组不删除用例）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `case_set_member`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `case_set_member` (
  `set_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例集ID（case_set.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '可见成员账号ID（workspace_member.user_id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入名单时间',
  PRIMARY KEY (`set_id`,`user_id`),
  KEY `idx_ws_user` (`workspace_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用例集指定可见成员（visibility=members 时生效）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `case_comment`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `case_comment` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '评论ID',
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属用例ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `author_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '作者用户ID',
  `author_name` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '作者显示名快照',
  `content` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论正文',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发表时间',
  PRIMARY KEY (`id`),
  KEY `idx_case` (`case_id`,`id`),
  KEY `idx_ws` (`workspace_id`,`id`),
  KEY `idx_ws_case` (`workspace_id`,`case_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用例评论';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `category`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `category` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '模块ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement.id）',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '父目录ID（category.id），空串=顶级',
  `name` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '目录名（同级不重名）',
  `color` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#8a8578' COMMENT '颜色',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '排序',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_proj_parent_name` (`workspace_id`,`project_id`,`parent_id`,`name`),
  KEY `idx_ws_proj_parent` (`workspace_id`,`project_id`,`parent_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目目录树（任务、需求、用例共用；单归属，不限层级）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement 表）',
  `demand_no` int DEFAULT NULL COMMENT '项目内需求编号（顺序分配，展示为 DM-001；空=尚未取号）',
  `title` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求标题',
  `description` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '需求描述（富文本 HTML，兼容历史纯文本）',
  `source` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '来源（谁提的，如「财务 · 刘」）',
  `proposed_date` date DEFAULT NULL COMMENT '业务提出日期（业务第一次提出这件事的日期；空=未记录）',
  `item_kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '新功能' COMMENT '类型：新功能/体验优化/缺陷/其他',
  `category_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '模块ID（category.id，空=未指定）',
  `priority` varchar(4) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'P2' COMMENT '优先级 P0/P1/P2/P3',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'review' COMMENT '主状态机：review待评审/pass已通过/plan已排期/done已完成/closed已关闭（完成≠交付）',
  `close_reason` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关闭原因：rej评审不通过/cancel中途取消/dup重复需求/defer暂缓待复核',
  `close_stage` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关闭前主状态：review/pass/plan/done',
  `expect_date` date DEFAULT NULL COMMENT '期望交付时间',
  `planned_start` date DEFAULT NULL,
  `planned_end` date DEFAULT NULL,
  `revision` bigint NOT NULL DEFAULT 0,
  `accept_text` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '验收标准',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '目标版本（project_version，排期时选择）',
  `version_name` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '历史目标版本名快照（版本留容器后清 version_id 时保留）',
  `candidate_version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '版本候选：待评审需求被列入的意向版本（project_version.id）；评审通过并正式排期后清空',
  `review_note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '评审备注（通过理由/拒绝原因/排期说明）',
  `wsjf_business` tinyint unsigned DEFAULT NULL COMMENT 'WSJF·业务价值 0-10',
  `wsjf_urgency` tinyint unsigned DEFAULT NULL COMMENT 'WSJF·时间紧迫度 0-10',
  `wsjf_risk` tinyint unsigned DEFAULT NULL COMMENT 'WSJF·风险降低/机会 0-10',
  `wsjf_effort` tinyint unsigned DEFAULT NULL COMMENT 'WSJF·工作量 0-10（分母，需 ≥1）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交人账号ID',
  `reviewer_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '评审人账号ID（空=未指派，进入公共可认领队列）',
  `sort_rank` int NOT NULL DEFAULT 0 COMMENT '同一主状态内的手动顺序（看板拖拽排序；0=未排序）',
  `held` tinyint NOT NULL DEFAULT 0 COMMENT '是否冻结：1=冻结（正交标记，不改主状态）',
  `hold_reason` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '冻结原因',
  `hold_until` date DEFAULT NULL COMMENT '预计恢复日期（仅提醒，不自动解冻）',
  `held_by` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '冻结人显示名快照',
  `held_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '冻结人账号ID',
  `held_at` datetime DEFAULT NULL COMMENT '冻结时间',
  `decision_due_date` date DEFAULT NULL COMMENT '暂缓复核日期（close_reason=defer 时使用）',
  `deleted_at` datetime DEFAULT NULL COMMENT '移入回收站时间（NULL=未删除）',
  `deleted_by` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '删除人显示名快照',
  `deleted_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '删除人账号ID',
  `delete_reason` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '删除原因（写入审计与回收站）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_demand_no` (`workspace_id`,`req_id`,`demand_no`),
  KEY `idx_ws_status` (`workspace_id`,`status`),
  KEY `idx_ws_reviewer` (`workspace_id`,`reviewer_user_id`,`status`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`),
  KEY `idx_ws_category_id` (`workspace_id`,`category_id`),
  KEY `idx_demand_candidate` (`workspace_id`,`candidate_version_id`),
  KEY `idx_version` (`version_id`),
  KEY `idx_ws_held` (`workspace_id`,`held`,`status`),
  KEY `idx_ws_deleted` (`workspace_id`,`deleted_at`),
  KEY `idx_ws_status_updated` (`workspace_id`,`status`,`updated_at`),
  FULLTEXT KEY `ft_demand_search` (`title`,`description`,`source`) /*!50100 WITH PARSER `ngram` */
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求池（主状态机：评审/通过/排期/完成，关闭为异常终止）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand_comment`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand_comment` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求ID（demand.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论人账号ID',
  `content` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论正文',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '父评论ID（一层回复；空=顶层评论）',
  `resolved_at` datetime DEFAULT NULL COMMENT '解决时间（空=未解决）',
  `resolved_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '解决人账号ID',
  `mentions` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '@提及账号ID JSON 数组',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '由评论转出的工作项ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_demand_created` (`workspace_id`,`demand_id`,`created_at`),
  KEY `idx_demand_parent` (`demand_id`,`parent_id`),
  KEY `idx_task` (`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求池评论（一层回复、解决、@提及、转工作项）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand_confirm_snooze`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand_confirm_snooze` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '自增ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求ID（demand.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '稍后提醒的账号ID',
  `snoozed_until` datetime NOT NULL COMMENT '稍后到何时（到期后重新进入待确认）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_confirm_snooze` (`workspace_id`,`demand_id`,`user_id`),
  KEY `idx_snooze_user` (`workspace_id`,`user_id`,`snoozed_until`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求待确认队列的稍后提醒（按人记录，不改需求状态）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand_watch`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand_watch` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求ID（demand.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关注人账号ID',
  `added_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '添加人账号ID（本人关注时为自己）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关注时间',
  PRIMARY KEY (`demand_id`,`user_id`),
  KEY `idx_dw_user` (`user_id`,`workspace_id`),
  KEY `idx_dw_ws_demand` (`workspace_id`,`demand_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求关注人（多个提醒人）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand_delivery_judgement`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand_delivery_judgement` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '人工判定记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求ID（demand.id）',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '判定时的目标版本快照；需求换版本后旧判定不再生效',
  `judged_stage` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '人工判定阶段：donePending已完成待发布/delivered已交付',
  `effective_on` date NOT NULL COMMENT '判定生效日期；已交付时作为实际交付日期',
  `judge_reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '人工判定原因',
  `judged_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '判定人账号ID',
  `judged_by_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '判定人名称快照',
  `judged_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '判定时间',
  `revoked_at` datetime(6) DEFAULT NULL COMMENT '撤销时间；为空表示当前生效',
  `revoked_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '撤销人账号ID',
  `revoked_by_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '撤销人名称快照',
  `revoke_reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '撤销原因',
  `active_demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    GENERATED ALWAYS AS (CASE WHEN `revoked_at` IS NULL THEN `demand_id` ELSE NULL END) STORED
    COMMENT '生效判定归一化键；撤销后为NULL',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_demand_active_judgement` (`workspace_id`,`active_demand_id`),
  KEY `idx_demand_judgement_history` (`workspace_id`,`demand_id`,`judged_at`,`id`),
  CONSTRAINT `chk_demand_judgement_stage`
    CHECK (`judged_stage` IN ('donePending','delivered')),
  CONSTRAINT `chk_demand_judgement_revoke`
    CHECK (
      (`revoked_at` IS NULL AND `revoked_by_user_id` IS NULL
        AND `revoked_by_name` IS NULL AND `revoke_reason` IS NULL)
      OR
      (`revoked_at` IS NOT NULL AND `revoked_by_user_id` IS NOT NULL
        AND `revoked_by_name` IS NOT NULL AND `revoke_reason` IS NOT NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求人工交付判定（追加式，撤销后保留历史）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand_doc_link`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand_doc_link` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求池需求ID（demand.id）',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '建立关联的账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关联时间',
  PRIMARY KEY (`workspace_id`,`demand_id`,`doc_id`),
  KEY `idx_ddl_doc` (`workspace_id`,`doc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求池需求 ↔ 文档关联';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand_log` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求ID',
  `action` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '动作：create/pass/rej/plan/replan/unplan/cancel/restore/reopen/complete/auto_reopen/judge_delivery/revoke_delivery_judgement/update',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '备注（拒绝原因/排期说明等）',
  `change_data` json DEFAULT NULL,
  `operator` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '操作时间',
  PRIMARY KEY (`id`),
  KEY `idx_ws_demand` (`workspace_id`,`demand_id`)
) ENGINE=InnoDB AUTO_INCREMENT=496 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求流转日志';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `export_task`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `export_task` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '导出任务ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '发起人账号ID',
  `scope` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'demand' COMMENT '导出对象：demand',
  `format` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'csv' COMMENT '文件格式：csv',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'queued' COMMENT 'queued/running/success/failed/canceled',
  `query_json` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '查询条件快照（用于重跑与审计）',
  `query_label` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '条件摘要（展示在任务卡）',
  `total` int NOT NULL DEFAULT 0 COMMENT '预计总条数',
  `processed` int NOT NULL DEFAULT 0 COMMENT '已处理条数',
  `file_name` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '下载文件名',
  `file_path` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '服务端文件路径',
  `error` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '失败原因',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `started_at` datetime DEFAULT NULL COMMENT '开始执行时间',
  `finished_at` datetime DEFAULT NULL COMMENT '完成/失败/取消时间',
  PRIMARY KEY (`id`),
  KEY `idx_export_user` (`workspace_id`,`user_id`,`created_at`),
  KEY `idx_export_status` (`status`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='后台导出任务：进度、文件与条件快照';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `dev_branch`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `dev_branch` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分支ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID（requirement.id），空=空间级公共分支',
  `req_key` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS (ifnull(`req_id`,_utf8mb4'')) STORED COMMENT '唯一性归一化：空间级分支用空串代替 NULL',
  `repo_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '来源仓库ID（project_repo.id），空=手工/空间级',
  `source` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'manual' COMMENT '来源：manual 手工 / git 同步',
  `name` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分支名（如 feature/login，允许 / . - _ 等字符）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'dev' COMMENT '状态：dev=开发中 / testing=待测试 / merging=待合并 / released=已发布',
  `owner` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人显示名',
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人账号ID',
  `target_branch` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '目标分支（要合到哪，如 main / release/1.2）',
  `note` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '备注',
  `remote_state` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '远程状态：active 存在 / deleted 已删除；人工分支为空',
  `remote_head_sha` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '远程 HEAD 提交 SHA',
  `remote_head_at` datetime DEFAULT NULL COMMENT '远程 HEAD 提交时间',
  `remote_head_author` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '远程 HEAD 提交作者',
  `last_seen_at` datetime DEFAULT NULL COMMENT '最近一次在远程列表中看到的时间',
  `last_seen_head_sha` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近一次看到时的 HEAD SHA（改名识别用）',
  `merged` tinyint(1) NOT NULL DEFAULT '0' COMMENT '是否有已合并 MR 证据',
  `merged_into` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '合并目标分支',
  `merged_at` datetime DEFAULT NULL COMMENT '合并时间',
  `merge_evidence` varchar(300) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '合并证据（MR 编号/目标/链接摘要）',
  `decision` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '人工判定：done / canceled / ignored；空=未判定',
  `decision_reason` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '人工判定理由（取消/忽略必填，≤32 字）',
  `decision_note` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '人工判定备注',
  `decided_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '判定人账号ID',
  `decided_at` datetime DEFAULT NULL COMMENT '判定时间',
  `outcome` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'open' COMMENT '生命周期：open / done / canceled / ignored / pending',
  `pending_reason` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '待确认原因：disappeared / closed_new_commit / name_conflict',
  `sync_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近同步状态：ok / error',
  `sync_error` varchar(300) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近同步失败原因',
  `owner_key` varchar(96) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS (ifnull(`repo_id`, concat('m:', ifnull(`req_id`, '')))) STORED COMMENT '唯一性归一化：仓库分支用 repo_id，手工分支用 m:req_id',
  `dev_at` datetime DEFAULT NULL COMMENT '进入「开发中」的时间',
  `test_at` datetime DEFAULT NULL COMMENT '进入「待测试」的时间',
  `merge_at` datetime DEFAULT NULL COMMENT '进入「待合并」的时间',
  `released_at` datetime DEFAULT NULL COMMENT '进入「已发布」的时间（发布周期 = released_at - created_at）',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '同状态内的排序',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_owner_name` (`workspace_id`,`owner_key`,`name`),
  KEY `idx_ws_status` (`workspace_id`,`status`),
  KEY `idx_ws_updated` (`workspace_id`,`updated_at`),
  KEY `idx_branch_req` (`workspace_id`,`req_id`),
  KEY `idx_ws_outcome` (`workspace_id`,`outcome`),
  KEY `idx_ws_repo_state` (`workspace_id`,`repo_id`,`remote_state`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='分支（空间级分支池，可归属项目）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `dev_branch_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `dev_branch_log` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '日志ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `branch_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分支ID',
  `action` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '动作：create / status / update',
  `from_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '变更前状态（create 时为空）',
  `to_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '变更后状态',
  `detail` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '补充说明（状态备注 / 改了哪些字段）',
  `actor_name` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人显示名',
  `actor_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人账号ID',
  `actor_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'user' COMMENT '操作来源：user 人工 / system 同步',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '操作时间',
  PRIMARY KEY (`id`),
  KEY `idx_branch` (`branch_id`,`created_at`),
  KEY `idx_ws` (`workspace_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='分支状态变更记录（时间线）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_repo`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_repo` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '仓库绑定ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement.id）',
  `name` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '仓库显示名',
  `provider` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'gitlab' COMMENT '仓库服务：gitlab',
  `repo_url` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'GitLab 站点地址（如 https://gitlab.example.com）',
  `project_ref` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'GitLab 项目标识：数字ID 或 group/project 路径',
  `default_target` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '默认目标分支（同步时排除，不导入）',
  `token_cipher` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '访问令牌密文（AES-GCM，复用 AiCrypto）',
  `import_policy` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'recent90' COMMENT '首次导入策略：recent90 / all / manual',
  `sync_enabled` tinyint(1) NOT NULL DEFAULT '1' COMMENT '是否参与定时同步',
  `last_sync_at` datetime DEFAULT NULL COMMENT '最近一次同步开始时间',
  `last_sync_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近同步结果：ok / error',
  `last_sync_error` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近同步失败原因（不含令牌）',
  `last_sync_summary` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近同步摘要（分支/合并/待确认数量）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '绑定人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_repo` (`workspace_id`,`repo_url`,`project_ref`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`),
  KEY `idx_ws_sync` (`workspace_id`,`sync_enabled`,`last_sync_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目仓库绑定（GitLab 只读同步）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_repo_project`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_repo_project` (
  `repo_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '仓库绑定ID（project_repo.id）',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联项目ID（requirement.id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关联时间',
  PRIMARY KEY (`repo_id`,`project_id`),
  KEY `idx_prp_workspace_project` (`workspace_id`,`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='仓库关联项目（同项目集内共用一次 Git 同步）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_set`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_set` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目集ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `name` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目集名称',
  `description` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '说明',
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人账号ID',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active' COMMENT '状态：active/done/hold',
  `planned_start` date DEFAULT NULL COMMENT '计划开始日',
  `planned_end` date DEFAULT NULL COMMENT '计划结束日',
  `archived_at` datetime DEFAULT NULL COMMENT '归档时间（NULL=未归档）',
  `color` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#8a8578' COMMENT '标识色',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '空间内排序',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_set_name` (`workspace_id`,`name`),
  KEY `idx_ws_sort` (`workspace_id`,`sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目集';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_set_member`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_set_member` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `set_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目集ID（project_set.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '成员账号ID',
  `access` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目集默认：write/test/read/none',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`workspace_id`,`set_id`,`user_id`),
  KEY `idx_psm_user` (`workspace_id`,`user_id`),
  CONSTRAINT `fk_psm_set` FOREIGN KEY (`set_id`) REFERENCES `project_set` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目集级成员授权（未设置=跟随成员默认口径）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_split_map`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_split_map` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '主键',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `old_project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '拆分前项目ID',
  `old_category_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '拆分来源分类ID',
  `new_project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '新项目ID',
  `new_category_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '新项目根分类ID（沿用原分类ID）',
  `action` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'split / container',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_old_category` (`workspace_id`,`old_project_id`,`old_category_id`,`action`),
  KEY `idx_new_project` (`new_project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目拆分映射（幂等、旧链接跳转、回滚核对）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `dev_branch_alias`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `dev_branch_alias` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '改名记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `repo_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '来源仓库ID',
  `branch_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分支ID（改名后）',
  `old_name` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '旧分支名',
  `new_name` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '新分支名',
  `detected_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '识别时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_repo_old_name` (`workspace_id`,`repo_id`,`old_name`),
  KEY `idx_alias_branch` (`branch_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='分支改名识别记录';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `gantt_share`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `gantt_share` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间',
  `token` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分享令牌（URL 参数）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `expires_at` datetime DEFAULT NULL COMMENT '过期时间（空=长期有效）',
  PRIMARY KEY (`workspace_id`),
  UNIQUE KEY `uk_token` (`token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='甘特图只读分享';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `invite`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invite` (
  `id` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '邀请码（10 位大写字母数字）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '创建人用户ID',
  `target_email` varchar(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '定向受邀邮箱，NULL=通用邀请',
  `target_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建时匹配到的已有账号ID，NULL=尚无账号',
  `expires_at` datetime NOT NULL COMMENT '过期时间',
  `used_count` int NOT NULL DEFAULT '0' COMMENT '已通过该链接加入的人数',
  `accepted_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '实际加入的账号ID',
  `accepted_at` datetime DEFAULT NULL COMMENT '加入完成时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  KEY `idx_ws` (`workspace_id`),
  KEY `idx_ws_target` (`workspace_id`,`target_email`),
  KEY `idx_target_user` (`target_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间邀请链接';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `invite_project_grant`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invite_project_grant` (
  `invite_id` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '邀请码',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目ID（requirement.id）',
  `access` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '预分配权限：write/read',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`invite_id`,`project_id`),
  KEY `idx_ipg_ws` (`workspace_id`),
  KEY `idx_ipg_project` (`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='邀请链接预分配的项目权限';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mail_delivery`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `mail_delivery` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属空间ID；账号级邮件（如账号安全通知）为空',
  `recipient` varchar(254) NOT NULL,
  `subject` varchar(255) NOT NULL,
  `body` text,
  `event_type` varchar(32) NOT NULL,
  `reference_id` varchar(32) DEFAULT NULL COMMENT '任务或需求 ID',
  `status` varchar(16) NOT NULL DEFAULT 'pending' COMMENT 'pending/sent/failed',
  `attempts` int NOT NULL DEFAULT '0' COMMENT '已尝试次数，最多 3',
  `next_attempt_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_error` varchar(1000) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `sent_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_mail_delivery_due` (`status`,`next_attempt_at`,`id`),
  KEY `idx_mail_delivery_reference` (`event_type`,`reference_id`),
  KEY `idx_mail_delivery_workspace` (`workspace_id`,`created_at`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='事件邮件持久化 outbox';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mail_setting`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `mail_setting` (
  `id` tinyint NOT NULL DEFAULT '1' COMMENT '固定为 1，全局单行',
  `enabled` tinyint(1) NOT NULL DEFAULT '0',
  `host` varchar(255) DEFAULT NULL,
  `port` int DEFAULT '587',
  `username` varchar(254) DEFAULT NULL,
  `password` varchar(512) DEFAULT NULL COMMENT 'AES-GCM 密文，v1: 前缀',
  `from_email` varchar(254) DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `chk_mail_setting_singleton` CHECK ((`id` = 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='全局 SMTP 配置';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `number_seq`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `number_seq` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'demand / case / plan',
  `scope_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '项目ID；空间级序列（计划）为空串',
  `next_no` int NOT NULL DEFAULT '0' COMMENT '下一个可发的编号',
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`workspace_id`,`kind`,`scope_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='人类可读编号序列：只增不减，删除行不回收编号';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_member`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_member` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目ID（requirement.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '成员账号ID',
  `access` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '可见范围：none/read/write（历史 pm/dev/qa 归一为默认参与）',
  `origin` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'project' COMMENT '授权来源：project=项目级覆盖 / set=项目集继承 / seed=不可见种子',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`workspace_id`,`project_id`,`user_id`),
  KEY `idx_pm_user` (`workspace_id`,`user_id`),
  KEY `idx_pm_project` (`workspace_id`,`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目级成员可见范围';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_member_role`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_member_role` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目ID（requirement.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '成员账号ID',
  `role_title` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目角色展示标签（不参与鉴权）',
  `secondary_role_titles` json DEFAULT NULL COMMENT '项目兼岗职能数组（仅展示，不参与鉴权）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`workspace_id`,`project_id`,`user_id`),
  KEY `idx_pmr_user` (`workspace_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目角色展示标签，不参与鉴权';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_version`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_version` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID',
  `name` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本名称',
  `description` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '版本说明与发布摘要',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'planned' COMMENT 'planned/active/released/closed/canceled',
  `start_date` date DEFAULT NULL COMMENT '计划开始日期',
  `target_date` date DEFAULT NULL COMMENT '计划发布日期',
  `released_at` datetime DEFAULT NULL COMMENT '实际发布日期（补录日期按当日零点保存）',
  `ended_at` datetime DEFAULT NULL COMMENT '关闭或取消时间',
  `end_reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关闭或取消原因',
  `commitment_at` datetime DEFAULT NULL COMMENT '开始开发时的承诺基线快照时间',
  `revision` bigint NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_req_version_name` (`req_id`,`name`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目版本';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_project`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_project` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID（project_version.id）',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '参与项目ID（requirement.id）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入覆盖范围时间',
  PRIMARY KEY (`workspace_id`,`version_id`,`project_id`),
  KEY `idx_vp_project` (`workspace_id`,`project_id`),
  CONSTRAINT `fk_vp_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vp_project` FOREIGN KEY (`project_id`) REFERENCES `requirement` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本覆盖项目（空=仅覆盖版本自身所属项目）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_commitment_task`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_commitment_task` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `task_title` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `estimate_minutes` int DEFAULT NULL,
  PRIMARY KEY (`workspace_id`,`version_id`,`task_id`),
  KEY `idx_ws_version` (`workspace_id`,`version_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本承诺基线任务快照';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_milestone`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_milestone` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'version/tasks/manual',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `target_date` date NOT NULL,
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `is_key` tinyint(1) NOT NULL DEFAULT '1',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reminder_offsets` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '7,3,1,0' COMMENT '提前提醒档位（天，逗号分隔；0=当天；空=不提醒）',
  `achieved_at` datetime DEFAULT NULL COMMENT '仅人工确认写入；自动型由条件实时推导',
  `achieved_note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `confirmed_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `canceled_at` datetime DEFAULT NULL,
  `cancel_reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `revision` bigint NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`),
  KEY `idx_ws_version` (`workspace_id`,`version_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目级里程碑';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_milestone_task`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_milestone_task` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `milestone_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`workspace_id`,`milestone_id`,`task_id`),
  KEY `idx_ws_milestone` (`workspace_id`,`milestone_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='工作项型里程碑达成条件';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_milestone_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_milestone_log` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `milestone_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `action` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `detail` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `operator_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ws_milestone` (`workspace_id`,`milestone_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='里程碑动态';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_milestone_reminder`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_milestone_reminder` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '自增ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `milestone_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '里程碑ID（project_milestone.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '收件人账号ID',
  `slot` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '提醒档位：T-7/T-3/T-1/T-0/OD1/OD8…',
  `target_date` date NOT NULL COMMENT '发送时的目标日期快照；改期后按新日期重新计算',
  `sent_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发送时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pm_reminder` (`workspace_id`,`milestone_id`,`user_id`,`slot`,`target_date`),
  KEY `idx_pm_reminder_user` (`workspace_id`,`user_id`,`sent_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='里程碑提醒发送去重记录';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `project_risk`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_risk` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '风险ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement.id）',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联版本ID',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联需求ID',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联 / 来源工作项ID',
  `title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '风险标题',
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '描述与影响',
  `probability` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'medium' COMMENT 'low/medium/high',
  `impact` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'medium' COMMENT 'low/medium/high',
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人账号ID',
  `response` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '应对措施',
  `review_date` date DEFAULT NULL COMMENT '复盘日期',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'open' COMMENT 'open/monitoring/closed',
  `close_note` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关闭说明（关闭时必填）',
  `source` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'manual' COMMENT 'manual/overdue/blocked/stagnant',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人账号ID',
  `closed_at` datetime DEFAULT NULL COMMENT '关闭时间',
  `revision` bigint NOT NULL DEFAULT '0' COMMENT '并发版本号',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_ws_req_status` (`workspace_id`,`req_id`,`status`),
  KEY `idx_ws_review` (`workspace_id`,`review_date`),
  KEY `idx_ws_task` (`workspace_id`,`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目风险 / 问题登记';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `req_doc_comment`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `req_doc_comment` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论人账号ID',
  `content` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论正文',
  `quote_text` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '引用的正文片段（批注上下文）',
  `quote_start` int DEFAULT NULL COMMENT '引用片段在阅读正文中的起始字符偏移（含前导空白修正）',
  `quote_end` int DEFAULT NULL COMMENT '引用片段在阅读正文中的结束字符偏移（不含）',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '父评论ID（一层回复；空=顶层评论）',
  `resolved_at` datetime DEFAULT NULL COMMENT '解决时间（空=未解决）',
  `resolved_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '解决人账号ID',
  `mentions` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '@提及账号ID JSON 数组',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '由评论转出的工作项ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `edited_at` datetime DEFAULT NULL COMMENT '最近一次编辑时间（空=未编辑）',
  `reactions` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '表情回应 JSON：emoji -> 账号ID数组',
  PRIMARY KEY (`id`),
  KEY `idx_doc_created` (`doc_id`,`created_at`),
  KEY `idx_doc_parent` (`doc_id`,`parent_id`),
  KEY `idx_doc_resolved` (`doc_id`,`resolved_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档评论';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `req_doc_share`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `req_doc_share` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `token` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分享令牌（URL 参数）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `expires_at` datetime DEFAULT NULL COMMENT '过期时间（空=长期有效）',
  `allow_copy` tinyint(1) NOT NULL DEFAULT '1' COMMENT '1=允许复制与打印 / 0=仅在线阅读',
  `password_hash` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '访问密码（BCrypt）；空=免密',
  `watermark_text` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '公开页与打印水印；空=无水印',
  `max_visits` int DEFAULT NULL COMMENT '访问次数上限；空=不限',
  `visit_count` int NOT NULL DEFAULT '0' COMMENT '已打开次数（含密码通过）',
  PRIMARY KEY (`workspace_id`,`doc_id`),
  UNIQUE KEY `uk_token` (`token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求文档只读分享';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `req_doc_share_visit`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `req_doc_share_visit` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '访问记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `share_token` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分享令牌',
  `action` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'view' COMMENT 'view=打开 unlock=密码通过 unlock_fail=密码错误',
  `ip` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `user_agent` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `referer` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `domain` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_rdsv_doc` (`workspace_id`,`doc_id`,`created_at`),
  KEY `idx_rdsv_token` (`share_token`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档只读分享访问明细';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `doc_visibility_member`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `doc_visibility_member` (
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '可见成员账号ID（workspace_member.user_id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `role` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'edit' COMMENT '文档内角色：view 只读 / comment 可评论 / edit 可编辑',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入名单时间',
  PRIMARY KEY (`doc_id`,`user_id`),
  KEY `idx_ws_user` (`workspace_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档指定可见成员（visibility=members 时生效）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `doc_favorite`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `doc_favorite` (
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '收藏人账号ID（workspace_member.user_id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '收藏时间',
  PRIMARY KEY (`doc_id`,`user_id`),
  KEY `idx_ws_user` (`workspace_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档收藏（每人每篇一条）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `req_doc_watch`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `req_doc_watch` (
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关注人账号ID（workspace_member.user_id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关注时间',
  PRIMARY KEY (`doc_id`,`user_id`),
  KEY `idx_rds_user_created` (`workspace_id`,`user_id`,`created_at`),
  KEY `idx_rds_ws_doc` (`workspace_id`,`doc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档关注（每人每篇一条，决定新评论通知）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `req_doc_watch_prompt`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `req_doc_watch_prompt` (
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '被提示人账号ID（workspace_member.user_id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `never_prompt` tinyint(1) NOT NULL DEFAULT 0 COMMENT '永不再主动提示：1=是（选过不再提示或取消关注）',
  `snooze_until` datetime DEFAULT NULL COMMENT '暂停提示截止时间；为空表示不暂停',
  `prompt_count` int NOT NULL DEFAULT 0 COMMENT '已展示提示次数（最多 3 次）',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近更新时间',
  PRIMARY KEY (`doc_id`,`user_id`),
  KEY `idx_rdwp_user` (`workspace_id`,`user_id`),
  KEY `idx_rdwp_ws_doc` (`workspace_id`,`doc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档关注提示状态（每人每篇一条，控制提示频率与不再提示）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `doc_link`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `doc_link` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `from_doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '引用方文档ID（requirement_doc.id）',
  `to_doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '被引用文档ID',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '建立引用的账号',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '建立时间',
  PRIMARY KEY (`workspace_id`,`from_doc_id`,`to_doc_id`),
  KEY `idx_backlinks` (`workspace_id`,`to_doc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档间引用关系（保存正文时按 hgdoc:// 解析重建）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `doc_category`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `doc_category` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分类ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '所属项目ID（requirement.id）；空串=空间级分类',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '父分类ID（doc_category.id）；空串=顶级',
  `name` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分类名称',
  `visibility` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'team' COMMENT '分类默认可见范围：team=团队共享 / members=指定成员 / personal=仅自己（仅新建文档时套用）',
  `member_ids` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '分类默认指定成员账号ID，逗号分隔（仅新建文档时复制）',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '同级排序（小的在前）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_req_parent_name` (`workspace_id`,`req_id`,`parent_id`,`name`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档分类树（单归属归类；req_id 空串=空间级，不限层级）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `doc_template`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `doc_template` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '模板ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `name` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '模板名称',
  `doc_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'other' COMMENT '适用文档分类',
  `format` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'markdown' COMMENT '正文格式：html / markdown',
  `content` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '模板正文骨架',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_name` (`workspace_id`,`name`),
  KEY `idx_ws` (`workspace_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档自定义模板（内置模板在代码中）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `requirement`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `requirement` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `set_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目集（project_set.id），空=未分组',
  `origin_category_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '由哪个一级分类升格而来',
  `container_kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '容器项目标记：split_container=拆分后的公共容器',
  `name` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目名称',
  `description` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '项目描述',
  `objective` varchar(400) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '项目目标（一句话，驾驶舱展示）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active' COMMENT '状态：active/done/hold',
  `release_check_policy` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'standard' COMMENT '发布前测试检查：strict 严格 / standard 标准 / loose 宽松',
  `case_review_enabled` tinyint NOT NULL DEFAULT '0' COMMENT '启用用例评审：1=启用，0=关闭（默认）',
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '项目负责人（app_user.id）',
  `planned_start` date DEFAULT NULL COMMENT '计划开始日',
  `planned_end` date DEFAULT NULL COMMENT '计划结束日',
  `first_released_at` date DEFAULT NULL COMMENT '首版上线日（空=未上线，全部投入归入首版开发）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `archived_at` datetime DEFAULT NULL COMMENT '归档时间（NULL=未归档）',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '项目手动排序（空间内升序，0 起）',
  PRIMARY KEY (`id`),
  KEY `idx_ws` (`workspace_id`),
  KEY `idx_ws_owner` (`workspace_id`,`owner_user_id`),
  KEY `idx_ws_sort` (`workspace_id`,`sort_order`),
  KEY `idx_ws_set` (`workspace_id`,`set_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目（原需求）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `requirement_doc`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `requirement_doc` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID（requirement.id）；NULL=空间级文档',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '父文档ID（同项目内层级，空=根文档）',
  `category_id` varchar(32) DEFAULT NULL COMMENT '所属分类ID（doc_category.id）；NULL=未分类',
  `title` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '需求标题',
  `doc_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'other' COMMENT '文档分类：requirement 需求文档 / technical 技术方案 / acceptance 测试验收 / other 其他',
  `content` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '需求正文（清洗后的 HTML）',
  `sheet_content` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '表格正文（Univer 工作簿快照 JSON；format=sheet 时使用）',
  `format` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'html' COMMENT '正文格式：html 富文本 / markdown / univer / sheet',
  `content_brief` varchar(400) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '纯文本摘要（列表用）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft' COMMENT '状态：draft/active/done',
  `published_at` datetime DEFAULT NULL COMMENT '发布时间（空=草稿，仅作者与空间管理员可见）',
  `visibility` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'team' COMMENT 'team=团队共享 / members=指定成员可见 / personal=仅自己（仅对已发布生效）',
  `edit_mode` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'editable' COMMENT '文档编辑权限：editable=可编辑 / readonly=仅可读 / partial=部分成员可编辑（负责人与空间管理员豁免，仅对已发布生效）',
  `edit_member_ids` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '部分可编辑成员账号ID（逗号分隔，仅 edit_mode=partial 生效）',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '同级排序（小的在前）',
  `owner` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人显示名',
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人账号ID',
  `source_kind` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '正文来源类型：ai_file=助手对话上传文件生成/更新，import_file=新建时导入文件；空=人工创建或其他',
  `source_files` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '正文来源文件清单 JSON：name/ext/chars/truncated',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `deleted_at` datetime DEFAULT NULL COMMENT '移入回收站时间；NULL=正常',
  `deleted_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '删除人账号ID',
  PRIMARY KEY (`id`),
  KEY `idx_ws` (`workspace_id`),
  KEY `idx_req` (`req_id`),
  KEY `idx_ws_updated` (`workspace_id`,`updated_at`),
  KEY `idx_ws_deleted` (`workspace_id`,`deleted_at`),
  KEY `idx_doc_parent` (`workspace_id`,`req_id`,`parent_id`),
  KEY `idx_doc_category` (`workspace_id`,`category_id`),
  FULLTEXT KEY `ft_doc_fulltext` (`title`,`content_brief`,`content`) /*!50100 WITH PARSER `ngram` */ 
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求（项目下的需求文档）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `doc_section`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `doc_section` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '章节ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `slug` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '稳定锚点',
  `heading` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '章节标题',
  `level` tinyint NOT NULL DEFAULT '1' COMMENT '标题级别 1–6',
  `sort_order` int NOT NULL DEFAULT '1' COMMENT '文档内顺序，从 1 开始',
  `text` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '该节纯文本',
  `content_hash` char(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标题+正文哈希',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ds_doc_slug` (`doc_id`,`slug`),
  KEY `idx_ds_doc` (`doc_id`,`sort_order`),
  KEY `idx_ds_ws` (`workspace_id`),
  FULLTEXT KEY `ft_ds_text` (`heading`,`text`) /*!50100 WITH PARSER `ngram` */,
  CONSTRAINT `fk_ds_doc` FOREIGN KEY (`doc_id`) REFERENCES `requirement_doc` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档章节索引（摘要 / 问答用）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `requirement_doc_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `requirement_doc_history` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '快照ID',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `version_no` int NOT NULL COMMENT '同一文档内从 1 递增的版本号',
  `title` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '快照时的文档标题',
  `content` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '快照时的正文（与 requirement_doc.content 同口径）',
  `sheet_content` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '快照时的表格正文（与 requirement_doc.sheet_content 同口径）',
  `format` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'markdown' COMMENT '正文格式：html / markdown / univer / sheet',
  `saved_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '保存人显示名',
  `saved_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '保存人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '快照时间',
  `visibility` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '快照时可见范围（team / members / personal；NULL=存量快照未记录）',
  `published` tinyint(1) DEFAULT NULL COMMENT '快照时是否已发布：1=已发布，0=草稿；NULL=存量快照未记录',
  `summary` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '相对上一版快照的变更摘要 JSON（title / body / visibility / published / initial / reason）',
  PRIMARY KEY (`id`),
  KEY `idx_history_doc` (`doc_id`,`version_no`),
  KEY `idx_history_ws` (`workspace_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档历史快照（查看与恢复旧版本）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `saved_view`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `saved_view` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '视图ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属用户ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `name` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '视图名称',
  `params` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '筛选参数 JSON',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  KEY `idx_user_ws` (`user_id`,`workspace_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='保存的筛选视图';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `subtask`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `subtask` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '子任务ID',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属任务ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `title` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '子任务内容',
  `done` tinyint(1) NOT NULL DEFAULT '0' COMMENT '是否完成',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '清单内排序序号（小在前）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_task` (`task_id`,`id`),
  KEY `idx_ws_task` (`workspace_id`,`task_id`,`done`)
) ENGINE=InnoDB AUTO_INCREMENT=1957 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='子任务（检查清单）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `tag`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tag` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标签ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `name` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标签名',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_name` (`workspace_id`,`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='标签（按空间唯一）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务ID（沿用前端生成的字符串ID）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `title` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标题',
  `description` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '描述（支持富文本 HTML）',
  `item_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'task' COMMENT '工作项类型：story用户故事/task任务/bug缺陷/epic史诗',
  `item_no` int DEFAULT NULL COMMENT '项目内工作项编号（顺序分配，展示为 WI-001；空=尚未取号）',
  `no_scope` varchar(32) GENERATED ALWAYS AS (coalesce(`req_id`,'')) STORED COMMENT '编号作用域：项目ID，无项目归空串（唯一键用，不参与写入）',
  `epic_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属史诗（Epic）任务ID（item_type=epic 时为空）',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联需求池需求ID（demand 表）',
  `severity` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '缺陷严重度：blocker阻断/critical严重/major一般/minor轻微',
  `environment` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '缺陷发现环境（浏览器/版本/设备等）',
  `reproduce_steps` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '缺陷复现步骤',
  `found_version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '缺陷发现版本ID（project_version）',
  `regression_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '回归状态：pending待回归/passed通过/failed不通过',
  `priority` varchar(4) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'P2' COMMENT '优先级 P0/P1/P2/P3',
  `owner` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '我' COMMENT '负责人（显示名文本，历史兼容）',
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人账号ID（空=按显示名文本兼容）',
  `created_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人账号ID（空=历史数据无创建日志，不做推断）',
  `category_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '模块ID（category.id）',
  `board_column` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'backlog' COMMENT '看板列 id',
  `start_date` date DEFAULT NULL COMMENT '开始日期（空=只在截止日出现在日历上）',
  `due_date` date DEFAULT NULL COMMENT '截止日期',
  `gantt_start` date GENERATED ALWAYS AS (least(coalesce(`start_date`,`due_date`),coalesce(`due_date`,`start_date`))) STORED COMMENT '有效开始日（min(start,due)，甘特区间索引用）',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID（requirement 表）',
  `req_doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联需求ID（requirement_doc）',
  `branch_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联分支ID（dev_branch）',
  `progress` tinyint unsigned NOT NULL DEFAULT '0' COMMENT '进度 0-100',
  `is_milestone` tinyint(1) NOT NULL DEFAULT '0' COMMENT '里程碑（单日节点）',
  `estimate_minutes` int DEFAULT NULL COMMENT '预估耗时（分钟，空=没估过）',
  `is_blocked` tinyint(1) NOT NULL DEFAULT '0' COMMENT '是否被阻塞（卡点）',
  `blocked_reason` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '卡点原因（卡在什么上/等谁）',
  `blocked_by_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '等待的任务ID（可选的依赖关系）',
  `note` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '进度备注',
  `completed_at` datetime DEFAULT NULL COMMENT '完成时间（分钟级；历史日期为当日 00:00）',
  `test_owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '测试负责人账号ID；空=待领取',
  `test_owner` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '测试负责人显示名快照',
  `test_requested_at` datetime DEFAULT NULL COMMENT '进入待测试 / 新一轮直接开始测试的提测时间',
  `test_round_requested_at` datetime DEFAULT NULL COMMENT '本轮提测时间：进入待测试（退回队列除外）或直接进测试中时写入；空回退 test_requested_at',
  `test_started_at` datetime DEFAULT NULL COMMENT '进入测试中的时间（新一轮测试重新记录）',
  `test_finished_at` datetime DEFAULT NULL COMMENT '离开测试中的时间：测试通过或退回',
  `test_estimate_minutes` int DEFAULT NULL COMMENT '测试预估（分钟，空=没估过）',
  `published_at` date DEFAULT NULL,
  `publish_source` varchar(16) DEFAULT NULL,
  `published_release_id` varchar(32) DEFAULT NULL,
  `recur_type` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '循环：daily/weekly/monthly，空为不循环',
  `recur_next_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '循环派生的下一次任务ID（重复完成时复用，防重复生成）',
  `remind_at` datetime DEFAULT NULL COMMENT '任务级提醒时间',
  `remind_target` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'owner' COMMENT '提醒谁：owner / owner+admin',
  `remind_sent` tinyint(1) NOT NULL DEFAULT '0' COMMENT '提醒是否已推送',
  `deleted_at` datetime DEFAULT NULL COMMENT '软删除时间（回收站），空为正常',
  `deleted_by` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '删除人显示名快照',
  `deleted_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '删除人账号ID',
  `delete_reason` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '删除原因（写入审计与回收站）',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '列内排序序号',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  `gantt_end` date GENERATED ALWAYS AS (greatest(coalesce(`start_date`,`due_date`),coalesce(`due_date`,`start_date`))) STORED COMMENT '有效截止日（max(start,due)，甘特区间索引用）',
  `cancel_reason` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '取消原因码：not_do/dup/deferred/design',
  `cancel_from` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '取消前所在列 id（恢复目标）',
  `canceled_at` datetime DEFAULT NULL COMMENT '取消时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_task_release_workspace` (`id`,`workspace_id`),
  UNIQUE KEY `uk_task_item_no` (`workspace_id`,`no_scope`,`item_no`),
  KEY `idx_ws` (`workspace_id`),
  KEY `idx_board` (`workspace_id`,`board_column`,`sort_order`),
  KEY `idx_req` (`req_id`),
  KEY `idx_req_doc` (`req_doc_id`),
  KEY `idx_due` (`due_date`),
  KEY `idx_deleted` (`deleted_at`),
  KEY `idx_ws_deleted` (`workspace_id`,`deleted_at`),
  KEY `idx_remind` (`remind_at`,`remind_sent`),
  KEY `idx_owner_user` (`owner_user_id`,`workspace_id`),
  KEY `idx_creator` (`created_by_user_id`),
  KEY `idx_ws_test_owner` (`workspace_id`,`test_owner_user_id`,`board_column`),
  KEY `idx_blocked` (`workspace_id`,`is_blocked`),
  KEY `idx_branch` (`branch_id`),
  KEY `idx_gantt_range` (`workspace_id`,`deleted_at`,`gantt_start`,`gantt_end`,`id`),
  KEY `idx_ws_due` (`workspace_id`,`due_date`),
  KEY `idx_ws_reqdoc_board` (`workspace_id`,`req_doc_id`,`board_column`),
  KEY `idx_ws_done_completed` (`workspace_id`,`board_column`,`completed_at`),
  KEY `idx_ws_updated` (`workspace_id`,`updated_at`),
  KEY `idx_ws_created_at` (`workspace_id`,`created_at`),
  KEY `idx_ws_estimate` (`workspace_id`,`estimate_minutes`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`),
  KEY `idx_remind_scan` (`remind_sent`,`remind_at`),
  KEY `idx_ws_type` (`workspace_id`,`item_type`),
  KEY `idx_epic` (`epic_id`),
  KEY `idx_demand` (`demand_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_baseline`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_baseline` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务ID',
  `start_date` date DEFAULT NULL COMMENT '基线开始日期',
  `due_date` date DEFAULT NULL COMMENT '基线截止日期',
  `captured_at` datetime NOT NULL COMMENT '快照时间',
  PRIMARY KEY (`workspace_id`,`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='甘特图基线快照';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_comment`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_comment` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '评论ID',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属任务ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `author_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '作者用户ID',
  `author_name` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '作者显示名快照',
  `content` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论正文',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发表时间',
  `edited_at` datetime DEFAULT NULL COMMENT '最近一次编辑时间（空=未编辑）',
  PRIMARY KEY (`id`),
  KEY `idx_task` (`task_id`,`id`),
  KEY `idx_ws` (`workspace_id`,`id`),
  KEY `idx_ws_task` (`workspace_id`,`task_id`)
) ENGINE=InnoDB AUTO_INCREMENT=142 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务评论';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_completion_record`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_completion_record` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务ID（任务删除后仍保留）',
  `title` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务名称（完成时快照）',
  `description` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '任务详情（完成时快照）',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '归属项目ID',
  `req_name` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '归属项目名称（冗余，防改名失真）',
  `req_doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联需求ID（requirement_doc）',
  `req_doc_title` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '需求名称（完成时快照）',
  `owner` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人（完成时快照）',
  `owner_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '负责人账号ID',
  `test_owner_user_id` varchar(32) DEFAULT NULL COMMENT '测试负责人账号ID；空=未指派',
  `test_owner` varchar(32) DEFAULT NULL COMMENT '测试负责人显示名快照',
  `test_requested_at` datetime DEFAULT NULL COMMENT '提测时间',
  `test_started_at` datetime DEFAULT NULL COMMENT '开始测试时间',
  `test_finished_at` datetime DEFAULT NULL COMMENT '结束测试时间',
  `category` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '分类',
  `priority` varchar(3) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '优先级 P0-P3',
  `start_date` date DEFAULT NULL COMMENT '任务开始日期',
  `completed_at` datetime NOT NULL COMMENT '完成时间（分钟级；历史日期为当日 00:00）',
  `first_started_at` datetime DEFAULT NULL COMMENT '首次计时开始时间',
  `last_ended_at` datetime DEFAULT NULL COMMENT '最后一次计时结束时间',
  `total_minutes` int NOT NULL DEFAULT '0' COMMENT '总耗时（分钟，每天 8h / 跳过周末）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '归档时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_task` (`workspace_id`,`task_id`),
  KEY `idx_ws_completed` (`workspace_id`,`completed_at`)
) ENGINE=InnoDB AUTO_INCREMENT=1429 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务完成快照（月度统计用）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_dependency`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_dependency` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '依赖ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间',
  `from_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '前驱任务（先做）',
  `to_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '后继任务（后做）',
  `dep_type` varchar(2) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'FS' COMMENT 'FS/SS/FF/SF',
  `lag_days` int NOT NULL DEFAULT '0' COMMENT '滞后天数（可为负）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_edge` (`from_task_id`,`to_task_id`),
  KEY `idx_ws` (`workspace_id`),
  KEY `idx_to` (`to_task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务依赖（甘特图）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_log` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '日志ID',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `actor_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人用户ID（历史数据可空）',
  `actor_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'user' COMMENT '写入来源：user / ai / system',
  `action` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '动作：create/update/move/delete/restore/undo',
  `detail` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '变更摘要',
  `change_data` json DEFAULT NULL,
  `from_column` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '移动前所在看板列 id（仅 action=move 且跨列时非空）',
  `to_column` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '移动后所在看板列 id（仅 action=move 且跨列时非空）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发生时间',
  PRIMARY KEY (`id`),
  KEY `idx_task` (`task_id`,`id`),
  KEY `idx_ws` (`workspace_id`,`id`),
  KEY `idx_ws_action_time` (`workspace_id`,`action`,`created_at`),
  KEY `idx_ws_created` (`workspace_id`,`created_at`),
  KEY `idx_ws_task_created` (`workspace_id`,`task_id`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=1696 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务操作日志（时间线）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_publication_judgement`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_publication_judgement` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '人工标记记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '工作项ID（task.id）',
  `judged_state` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '人工标记状态：published已发布',
  `effective_on` date NOT NULL COMMENT '标记生效日期；历史迁移时填写实际发布时间',
  `judge_reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '人工标记原因（迁移来源、无发布记录说明）',
  `judged_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标记人账号ID',
  `judged_by_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标记人名称快照',
  `judged_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '标记时间',
  `revoked_at` datetime(6) DEFAULT NULL COMMENT '撤销时间；为空表示当前生效',
  `revoked_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '撤销人账号ID',
  `revoked_by_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '撤销人名称快照',
  `revoke_reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '撤销原因',
  `active_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    GENERATED ALWAYS AS (CASE WHEN `revoked_at` IS NULL THEN `task_id` ELSE NULL END) STORED
    COMMENT '生效标记归一化键；撤销后为NULL',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_task_active_judgement` (`workspace_id`,`active_task_id`),
  KEY `idx_task_judgement_history` (`workspace_id`,`task_id`,`judged_at`,`id`),
  CONSTRAINT `chk_task_judgement_state`
    CHECK (`judged_state` IN ('published')),
  CONSTRAINT `chk_task_judgement_revoke`
    CHECK (
      (`revoked_at` IS NULL AND `revoked_by_user_id` IS NULL
        AND `revoked_by_name` IS NULL AND `revoke_reason` IS NULL)
      OR
      (`revoked_at` IS NOT NULL AND `revoked_by_user_id` IS NOT NULL
        AND `revoked_by_name` IS NOT NULL AND `revoke_reason` IS NOT NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='工作项历史发布人工标记（追加式，撤销后保留历史；不作为生产发布证据）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_tag`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_tag` (
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务ID',
  `tag_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标签ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  PRIMARY KEY (`task_id`,`tag_id`),
  KEY `idx_tag` (`tag_id`),
  KEY `idx_ws_task` (`workspace_id`,`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务-标签关联';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_watch`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_watch` (
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关注人用户ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关注时间',
  PRIMARY KEY (`task_id`,`user_id`),
  KEY `idx_watch_user` (`user_id`,`workspace_id`),
  KEY `idx_watch_ws_task` (`workspace_id`,`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务关注人';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_case`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_case` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement.id）',
  `demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联需求ID（demand.id，选填）',
  `case_no` int NOT NULL DEFAULT '0' COMMENT '项目内用例编号（顺序分配，展示为 TC-001）',
  `title` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例标题',
  `precondition` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '前置条件',
  `test_data` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '测试数据（账号/金额/边界值等）',
  `module` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '功能模块（自由填写，筛选用）',
  `module_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属目录节点ID（category.id）；module 为展示快照',
  `priority` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '优先级档位：P0/P1/P2/P3，空=未设置',
  `case_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '用例类型：functional/api/perf/security/compat/usability，空=未设置',
  `stage` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '适用阶段：smoke/regress/accept/system，空=不限定',
  `tags` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '用例标签 JSON 数组文本（最多 8 个，每个 ≤16 字）',
  `steps` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '执行步骤 JSON：[{"action":"操作","expected":"预期结果"}]',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '手动排序序号（项目内递增，小在前）',
  `latest_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近执行结果：passed/failed/blocked/skipped，空=未执行',
  `latest_note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近执行备注',
  `latest_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近执行人显示名',
  `latest_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近执行人账号ID',
  `latest_at` datetime DEFAULT NULL COMMENT '最近执行时间',
  `latest_bug_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近失败转出的缺陷任务ID',
  `review_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'none' COMMENT '评审状态：none未启用/draft草稿/pending评审中/approved通过/rejected驳回',
  `review_note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '评审意见（驳回原因等）',
  `review_requested_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交评审人显示名',
  `review_requested_at` datetime DEFAULT NULL COMMENT '提交评审时间',
  `reviewed_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '评审人显示名',
  `reviewed_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '评审人账号ID',
  `reviewed_at` datetime DEFAULT NULL COMMENT '评审时间',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人显示名（创建时写入，不随执行变化）',
  `created_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人账号ID（app_user.id）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_case_no` (`workspace_id`,`req_id`,`case_no`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`),
  KEY `idx_ws_req_module` (`workspace_id`,`req_id`,`module_id`),
  KEY `idx_ws_req_sort` (`workspace_id`,`req_id`,`sort_order`),
  KEY `idx_demand` (`demand_id`),
  KEY `idx_bug` (`latest_bug_task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='测试用例（项目下，展示最近一轮执行结果）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_case_run`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_case_run` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '执行记录ID',
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例ID（test_case.id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '执行结果：passed/failed/blocked/skipped',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '执行备注（失败原因等）',
  `step_results` mediumtext COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '逐步执行结果 JSON：[{"idx":1,"status":"passed|failed|blocked","note":""}]，空=未逐步勾选',
  `environment` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '执行环境（浏览器/版本/设备，转缺陷时预填）',
  `bug_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '由本次失败转出的缺陷任务ID',
  `plan_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属测试计划ID（计划批量执行时写入；空=单用例执行）',
  `executed_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '执行人显示名',
  `executed_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '执行人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '执行时间',
  PRIMARY KEY (`id`),
  KEY `idx_case` (`case_id`,`id`),
  KEY `idx_ws` (`workspace_id`),
  KEY `idx_plan` (`plan_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用例执行流水（每次执行一行）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_module`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_module` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '模块ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement.id）',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '父目录ID（test_module.id），空串=顶级',
  `name` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '模块名',
  `sort_order` int NOT NULL DEFAULT '0' COMMENT '排序（小的在前）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_req_parent_name` (`workspace_id`,`req_id`,`parent_id`,`name`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`),
  KEY `idx_ws_req_parent` (`workspace_id`,`req_id`,`parent_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目测试模块目录（模板预置 + 手动维护，最多 3 级）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_plan`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_plan` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '计划ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement.id）',
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '计划名称',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联版本ID（project_version.id，选填）',
  `planned_start` date DEFAULT NULL COMMENT '计划开始日',
  `planned_end` date DEFAULT NULL COMMENT '计划结束日',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft' COMMENT '状态：draft/running/done',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '说明/范围',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人显示名',
  `created_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人账号ID',
  `executor_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '执行人账号ID（空=未指派，不进「待我执行」）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`),
  KEY `idx_ws_status` (`workspace_id`,`status`),
  KEY `idx_ws_executor` (`workspace_id`,`executor_user_id`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='测试计划（项目下的回归/迭代容器）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_plan_case`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_plan_case` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联ID',
  `plan_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属计划ID（test_plan.id）',
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例ID（test_case.id）',
  `result` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '计划内最近结果：passed/failed/blocked/skipped，空=未执行',
  `required` tinyint(1) NOT NULL DEFAULT '0' COMMENT '发布必测：1=发布检查必须执行并通过',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '计划内执行备注',
  `executed_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '计划内执行人显示名',
  `executed_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '计划内执行人账号ID',
  `executed_at` datetime DEFAULT NULL COMMENT '计划内执行时间',
  `assignee_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '预分配执行人账号ID（空=未分配）',
  `assignee` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '预分配执行人显示名快照',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入计划时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_plan_case` (`plan_id`,`case_id`),
  KEY `idx_case` (`case_id`),
  KEY `idx_plan_assignee` (`plan_id`,`assignee_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='测试计划圈选用例（含计划内最近结果）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_bug_link`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_bug_link` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '缺陷所属项目ID（requirement.id）',
  `bug_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '缺陷工作项ID（task.id）',
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联用例ID（test_case.id），空=只关联计划或只带版本',
  `plan_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联测试计划ID（test_plan.id），空=未关联计划',
  `created_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '导入人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关联时间',
  PRIMARY KEY (`id`),
  KEY `idx_tbl_bug` (`workspace_id`,`bug_task_id`),
  KEY `idx_tbl_case` (`workspace_id`,`case_id`),
  KEY `idx_tbl_plan` (`workspace_id`,`plan_id`),
  CONSTRAINT `fk_tbl_case` FOREIGN KEY (`case_id`) REFERENCES `test_case` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tbl_plan` FOREIGN KEY (`plan_id`) REFERENCES `test_plan` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='导入缺陷 ↔ 测试用例/测试计划追溯关联';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_case_task`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_case_task` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用例ID（test_case.id）',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '工作项ID（task.id）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '建立关联的账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '建立关联时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_case_task` (`case_id`,`task_id`),
  KEY `idx_ws_case` (`workspace_id`,`case_id`),
  KEY `idx_ws_task` (`workspace_id`,`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用例验证的工作项（多对多；工作项须与用例主需求一致）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `time_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `time_log` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '记录ID',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '计时人（个人计时）',
  `started_at` datetime NOT NULL COMMENT '开始时间',
  `ended_at` datetime DEFAULT NULL COMMENT '结束时间',
  `minutes` int DEFAULT NULL COMMENT '时长（分钟）',
  `origin` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'timer' COMMENT '记录来源：timer=计时器，manual=手工补记',
  `note` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '手工补记备注',
  PRIMARY KEY (`id`),
  KEY `idx_task` (`task_id`,`ended_at`),
  KEY `idx_ws` (`workspace_id`,`ended_at`),
  KEY `idx_user_timer` (`user_id`,`ended_at`),
  KEY `idx_ws_started` (`workspace_id`,`started_at`),
  KEY `idx_user_started` (`user_id`,`started_at`),
  KEY `idx_ws_task_started` (`workspace_id`,`task_id`,`started_at`)
) ENGINE=InnoDB AUTO_INCREMENT=3676 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='工时记录';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `user_list_preference`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_list_preference` (
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '用户ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `view_key` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '视图：task-list/project-list',
  `view_mode` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '视图模式：table/card',
  `columns_json` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '显示列紧凑JSON数组',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`user_id`,`workspace_id`,`view_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户列表视图与显示列偏好';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `user_notification_preference`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_notification_preference` (
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `event_type` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'task_assigned/task_updated/task_comment/demand_status',
  `in_app_enabled` tinyint(1) NOT NULL DEFAULT '1',
  `email_enabled` tinyint(1) NOT NULL DEFAULT '0',
  `wecom_enabled` tinyint(1) DEFAULT NULL COMMENT '企业微信应用消息：仅指派/测试指派/发布准备使用；NULL 视为默认开启',
  PRIMARY KEY (`user_id`,`event_type`),
  CONSTRAINT `fk_unp_user` FOREIGN KEY (`user_id`) REFERENCES `app_user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='个人事件通知偏好';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_task`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_task` (
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '任务ID，显式多版本规划关联',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关联时间',
  PRIMARY KEY (`workspace_id`,`task_id`,`version_id`),
  KEY `idx_version` (`workspace_id`,`version_id`,`task_id`),
  KEY `idx_task` (`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本任务关联';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `work_activity`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `work_activity` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `entity_type` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '实体类型：project/requirement_doc',
  `entity_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '实体ID',
  `actor_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人用户ID',
  `actor_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人显示名快照',
  `action` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'create/update/first_release',
  `detail` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '变更摘要（正文不保存HTML）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  KEY `idx_ws_entity_id` (`workspace_id`,`entity_type`,`entity_id`,`id`)
) ENGINE=InnoDB AUTO_INCREMENT=370 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='业务实体活动轨迹';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `workspace`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workspace` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID（个人空间为 W+用户ID）',
  `name` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间名称',
  `type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'shared' COMMENT 'personal/shared',
  `notify_webhook` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '空间推送 webhook（群机器人）',
  `notify_channel` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'webhook/serverchan/pushplus，空=跟随全局 NOTIFY_TYPE',
  `notify_enabled` tinyint(1) DEFAULT NULL COMMENT '空间推送开关：NULL=跟随全局，1=开，0=关',
  `notify_in_app_enabled` tinyint(1) DEFAULT NULL,
  `notify_token` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'Server酱 SendKey / PushPlus token（空=用全局）',
  `notify_last_at` datetime DEFAULT NULL COMMENT '上次推送尝试时间',
  `notify_last_status` varchar(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'success / failed:原因',
  `release_access_scope` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'owner,admin,project_owner' COMMENT '可维护发布计划与发布记录的身份：owner,admin,project_owner,project_write',
  `publication_access_scope` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'owner,admin,project_owner' COMMENT '可人工标记工作项发布状态的身份：owner,admin,project_owner,project_write',
  `bug_close_access_scope` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'owner,admin,project_test' COMMENT '可把缺陷（item_type=bug）移到已完成的身份：owner,admin,project_test',
  `access_policy` varchar(1024) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '项目权限档位能力覆盖（JSON：tier → capability 数组；空=默认）',
  `doc_tabs_json` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '全空间文档页签显示与名称（JSON；空=全部显示并用默认名）',
  `doc_formats_json` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '新建文档可选的正文格式与名称（JSON；空=默认名，Markdown/表格开、富文本关）',
  `gov_scan_enabled` tinyint(1) NOT NULL DEFAULT '1' COMMENT '关联治理周扫开关：1=开，0=关',
  `gov_scan_next_at` datetime DEFAULT NULL COMMENT '关联治理周扫下次执行时间；NULL=尚未排期',
  `gov_scan_last_at` datetime DEFAULT NULL COMMENT '关联治理周扫上次完成时间',
  `gov_scan_last_counts` varchar(255) DEFAULT NULL COMMENT '上次周扫三类缺口计数（JSON）',
  `owner_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间主用户ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_owner` (`owner_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `workspace_member`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workspace_member` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '成员用户ID',
  `role` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'member' COMMENT '空间角色：owner/admin/member/viewer',
  `project_access_mode` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'all' COMMENT '项目参与模式：all=默认参与；assigned=按项目分配',
  `company_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '公司名称（空间级自由文本，仅展示，不参与鉴权）',
  `job_title` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '空间默认职能（仅展示，不参与鉴权）',
  `department` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '部门（空间级自由文本，仅展示，不参与鉴权）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入时间',
  PRIMARY KEY (`workspace_id`,`user_id`),
  KEY `idx_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间成员';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `workspace_env_option`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workspace_env_option` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '候选值（浏览器 / 版本 / 设备 / 环境口径，不参与鉴权）',
  `sort_order` int NOT NULL DEFAULT 0 COMMENT '展示顺序（新增追加到末尾）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '首次添加人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`workspace_id`,`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间级执行环境候选字典，不参与鉴权';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `workspace_member_label_option`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workspace_member_label_option` (
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `kind` varchar(16) NOT NULL COMMENT 'role / company / department',
  `title` varchar(64) NOT NULL COMMENT '展示选项（不参与鉴权）',
  `sort_order` int NOT NULL DEFAULT 0,
  PRIMARY KEY (`workspace_id`,`kind`,`title`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间成员职能、公司与部门选项字典，不参与鉴权';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `workspace_option`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workspace_option` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `kind` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '字段：doc_type/case_type/case_stage/severity/demand_kind',
  `name` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '候选值（≤12 字，与各字段列宽一致）',
  `sort_order` int NOT NULL DEFAULT 0 COMMENT '展示顺序（新增追加到末尾）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '首次添加人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`workspace_id`,`kind`,`name`),
  KEY `idx_workspace_option_sort` (`workspace_id`,`kind`,`sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间级字段候选字典，不参与鉴权';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `workspace_priority`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `workspace_priority` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '配置ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `code` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '固定档位：P0/P1/P2/P3',
  `name` varchar(12) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '显示名',
  `color` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '显示颜色 #RRGGBB',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_code` (`workspace_id`,`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='优先级显示配置（按空间，未配置档位用内置默认）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_release_plan_version`;
DROP TABLE IF EXISTS `release_plan_share`;
DROP TABLE IF EXISTS `version_release_plan`;
CREATE TABLE `version_release_plan` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `version_id` varchar(32) NOT NULL,
  `plan_no` int DEFAULT NULL COMMENT '空间内发布计划编号（顺序分配，展示为 PL-001；空=尚未取号）',
  `name` varchar(120) DEFAULT NULL COMMENT '计划名称：给人读的窗口名；空时前端回退为「版本名 + 环境」',
  `planned_at` datetime DEFAULT NULL,
  `owner_user_id` varchar(32) DEFAULT NULL,
  `notes` varchar(2000) DEFAULT NULL,
  `risks` varchar(1000) DEFAULT NULL,
  `status` varchar(16) NOT NULL DEFAULT 'draft',
  `revision` bigint NOT NULL DEFAULT 0,
  `scope_token` varchar(64) DEFAULT NULL,
  `environment` varchar(16) NOT NULL,
  `target_keys` json NOT NULL,
  `coverage` varchar(16) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_plan_workspace` (`id`,`workspace_id`),
  UNIQUE KEY `uk_plan_no` (`workspace_id`,`plan_no`),
  KEY `idx_plan_version` (`workspace_id`,`version_id`),
  KEY `idx_plan_workspace` (`workspace_id`,`status`),
  CONSTRAINT `fk_plan_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE `release_plan_share` (
  `workspace_id` varchar(32) NOT NULL,
  `plan_id` varchar(32) NOT NULL,
  `token` varchar(64) NOT NULL,
  `created_by` varchar(32) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `revoked_at` datetime DEFAULT NULL COMMENT '非空=已停止分享，旧链接立即失效',
  PRIMARY KEY (`workspace_id`, `plan_id`),
  UNIQUE KEY `uk_rps_token` (`token`),
  CONSTRAINT `fk_rps_plan` FOREIGN KEY (`plan_id`, `workspace_id`)
    REFERENCES `version_release_plan` (`id`, `workspace_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布计划只读分享链接（一计划一条，撤销即失效）';
DROP TABLE IF EXISTS `version_release_plan_watch`;
CREATE TABLE `version_release_plan_watch` (
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `plan_id` varchar(32) NOT NULL COMMENT '发布计划ID',
  `user_id` varchar(32) NOT NULL COMMENT '关注人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关注时间',
  PRIMARY KEY (`plan_id`, `user_id`),
  KEY `idx_rpw_user` (`user_id`, `workspace_id`),
  KEY `idx_rpw_plan` (`workspace_id`, `plan_id`),
  CONSTRAINT `fk_rpw_plan` FOREIGN KEY (`plan_id`, `workspace_id`)
    REFERENCES `version_release_plan` (`id`, `workspace_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布计划关注人';
DROP TABLE IF EXISTS `version_release_plan_push`;
CREATE TABLE `version_release_plan_push` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `plan_id` varchar(32) NOT NULL,
  `scope` varchar(16) NOT NULL COMMENT 'all / owners / custom',
  `sender_id` varchar(32) NOT NULL,
  `only_unconfirmed` tinyint(1) NOT NULL DEFAULT '0',
  `channels` json NOT NULL,
  `note` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '发送时的补充说明（选填，最多200字）',
  `recipient_count` int NOT NULL DEFAULT '0',
  `group_sent` tinyint(1) DEFAULT NULL COMMENT '企业微信群是否发送成功：1成功 / 0失败 / NULL未选群或历史未记录',
  `group_error` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '企业微信群未发送原因（最多200字）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_rpp_plan` (`workspace_id`, `plan_id`, `created_at`),
  CONSTRAINT `fk_rpp_plan` FOREIGN KEY (`plan_id`, `workspace_id`)
    REFERENCES `version_release_plan` (`id`, `workspace_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布准备推送批次';
DROP TABLE IF EXISTS `version_release_plan_push_recipient`;
CREATE TABLE `version_release_plan_push_recipient` (
  `push_id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `user_id` varchar(32) NOT NULL,
  `in_app_at` datetime DEFAULT NULL,
  `email_at` datetime DEFAULT NULL,
  `wecom_at` datetime DEFAULT NULL COMMENT '按人企业微信入队时间；NULL 表示本批未走企微',
  `acked_at` datetime DEFAULT NULL COMMENT '回执时间；回执只表示收到本次提醒',
  PRIMARY KEY (`push_id`, `user_id`),
  KEY `idx_rppr_user` (`workspace_id`, `user_id`, `acked_at`),
  CONSTRAINT `fk_rppr_push` FOREIGN KEY (`push_id`)
    REFERENCES `version_release_plan_push` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布准备推送收件人与回执';
DROP TABLE IF EXISTS `version_release_plan_task_check`;
CREATE TABLE `version_release_plan_task_check` (
  `workspace_id` varchar(32) NOT NULL,
  `plan_id` varchar(32) NOT NULL,
  `task_id` varchar(32) NOT NULL,
  `user_id` varchar(32) NOT NULL COMMENT '工作项负责人',
  `state` varchar(8) NOT NULL COMMENT 'ok / risk',
  `note` varchar(500) DEFAULT NULL COMMENT '风险说明',
  `scope_token` varchar(64) DEFAULT NULL COMMENT '确认时的计划范围 token',
  `planned_at_snapshot` datetime DEFAULT NULL COMMENT '确认时的计划时间，用于判断时间提前',
  `checked_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`plan_id`, `task_id`, `user_id`),
  KEY `idx_rptc_user` (`workspace_id`, `user_id`, `checked_at`),
  CONSTRAINT `fk_rptc_plan` FOREIGN KEY (`plan_id`, `workspace_id`)
    REFERENCES `version_release_plan` (`id`, `workspace_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布准备逐项确认';
DROP TABLE IF EXISTS `version_release_plan_milestone`;
CREATE TABLE `version_release_plan_milestone` (
  `workspace_id` varchar(32) NOT NULL,
  `plan_id` varchar(32) NOT NULL,
  `user_id` varchar(32) NOT NULL,
  `milestone` varchar(8) NOT NULL COMMENT 'T-7 / T-3 / T-1 / T-0',
  `sent_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_rpm_plan_user_milestone` (`plan_id`, `user_id`, `milestone`),
  KEY `idx_rpm_plan` (`workspace_id`, `plan_id`),
  CONSTRAINT `fk_rpm_plan` FOREIGN KEY (`plan_id`, `workspace_id`)
    REFERENCES `version_release_plan` (`id`, `workspace_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布准备里程碑发送记录';
DROP TABLE IF EXISTS `version_release_plan_version`;
CREATE TABLE `version_release_plan_version` (
  `workspace_id` varchar(32) NOT NULL,
  `plan_id` varchar(32) NOT NULL,
  `version_id` varchar(32) NOT NULL,
  `req_id` varchar(32) NOT NULL,
  PRIMARY KEY (`plan_id`,`version_id`),
  KEY `idx_plan_version_scope` (`workspace_id`,`version_id`),
  KEY `idx_plan_version_project` (`workspace_id`,`req_id`),
  CONSTRAINT `fk_plan_version_plan` FOREIGN KEY (`plan_id`,`workspace_id`) REFERENCES `version_release_plan` (`id`,`workspace_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_plan_version_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布计划包含的版本（多版本/多项目）';
DROP TABLE IF EXISTS `version_release_plan_task`;
CREATE TABLE `version_release_plan_task` (
  `workspace_id` varchar(32) NOT NULL,
  `plan_id` varchar(32) NOT NULL,
  `task_id` varchar(32) NOT NULL,
  PRIMARY KEY (`plan_id`,`task_id`),
  KEY `idx_plan_task_workspace` (`task_id`,`workspace_id`),
  CONSTRAINT `fk_plan_task_plan` FOREIGN KEY (`plan_id`,`workspace_id`) REFERENCES `version_release_plan` (`id`,`workspace_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_plan_task_task` FOREIGN KEY (`task_id`,`workspace_id`) REFERENCES `task` (`id`,`workspace_id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `version_release_plan_auto_demand`;
CREATE TABLE `version_release_plan_auto_demand` (
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `plan_id` varchar(32) NOT NULL COMMENT '发布计划ID',
  `demand_id` varchar(32) NOT NULL COMMENT '自动排期的需求ID',
  `version_id` varchar(32) NOT NULL COMMENT '自动排期时排入的版本；回退时仅当需求仍指向该版本才撤销',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '记录时间',
  PRIMARY KEY (`plan_id`,`demand_id`),
  KEY `idx_vrpad_demand` (`workspace_id`,`demand_id`),
  CONSTRAINT `fk_vrpad_plan` FOREIGN KEY (`plan_id`,`workspace_id`) REFERENCES `version_release_plan` (`id`,`workspace_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vrpad_demand` FOREIGN KEY (`demand_id`) REFERENCES `demand` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布计划自动排期需求追踪（取消/删除/重开时精确回退）';
DROP TABLE IF EXISTS `version_release`;
CREATE TABLE `version_release` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `req_id` varchar(32) NOT NULL,
  `release_no` int DEFAULT NULL COMMENT '项目内发布记录编号（顺序分配，展示为 REL-001；空=尚未取号）',
  `version_id` varchar(32) NOT NULL,
  `plan_id` varchar(32) DEFAULT NULL,
  `plan_revision` bigint DEFAULT NULL,
  `occurred_at` datetime(6) NOT NULL,
  `environment` varchar(16) NOT NULL,
  `target_keys` json NOT NULL,
  `coverage` varchar(16) NOT NULL,
  `artifact_ref` varchar(500) DEFAULT NULL,
  `artifact_digest` varchar(64) DEFAULT NULL,
  `operation` varchar(16) NOT NULL,
  `related_release_id` varchar(32) DEFAULT NULL,
  `executor_user_id` varchar(32) NOT NULL,
  `executor_name` varchar(50) NOT NULL,
  `deviation_reason` varchar(1000) DEFAULT NULL,
  `result` varchar(8) NOT NULL,
  `published_on` date DEFAULT NULL,
  `recorded_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `released_by` varchar(32) NOT NULL,
  `released_by_name` varchar(50) NOT NULL,
  `version_name` varchar(40) NOT NULL,
  `project_name` varchar(40) NOT NULL,
  `notes` varchar(2000) DEFAULT NULL,
  `failure_reason` varchar(1000) DEFAULT NULL,
  `published_count` int NOT NULL DEFAULT 0,
  `excluded_count` int NOT NULL DEFAULT 0,
  `idempotency_key` varchar(64) NOT NULL,
  `request_hash` varchar(64) NOT NULL,
  `plan_snapshot` json NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_release_workspace` (`id`,`workspace_id`),
  UNIQUE KEY `uk_release_request` (`workspace_id`,`version_id`,`idempotency_key`),
  UNIQUE KEY `uk_release_no` (`workspace_id`,`req_id`,`release_no`),
  KEY `idx_release_project` (`workspace_id`,`req_id`,`occurred_at`),
  CONSTRAINT `fk_release_plan` FOREIGN KEY (`plan_id`,`workspace_id`) REFERENCES `version_release_plan` (`id`,`workspace_id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_release_related` FOREIGN KEY (`related_release_id`,`workspace_id`) REFERENCES `version_release` (`id`,`workspace_id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_release_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_release_project` FOREIGN KEY (`req_id`) REFERENCES `requirement` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `version_release_project`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_release_project` (
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `release_id` varchar(32) NOT NULL COMMENT '发布记录ID（version_release.id）',
  `version_id` varchar(32) NOT NULL COMMENT '版本ID（冗余，便于按版本汇总）',
  `project_id` varchar(32) NOT NULL COMMENT '本次实际发布的项目ID（requirement.id）',
  PRIMARY KEY (`workspace_id`,`release_id`,`project_id`),
  KEY `idx_vrp_version` (`workspace_id`,`version_id`,`project_id`),
  CONSTRAINT `fk_vrp_release` FOREIGN KEY (`release_id`,`workspace_id`) REFERENCES `version_release` (`id`,`workspace_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vrp_project` FOREIGN KEY (`project_id`) REFERENCES `requirement` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布记录实际覆盖项目';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_release_item`;
CREATE TABLE `version_release_item` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `workspace_id` varchar(32) NOT NULL,
  `release_id` varchar(32) NOT NULL,
  `task_id` varchar(32) NOT NULL,
  `task_item_no` int DEFAULT NULL COMMENT '快照时的工作项编号（展示为 WI-001；空=任务已彻底删除）',
  `title` varchar(60) NOT NULL,
  `item_type` varchar(16) NOT NULL,
  `owner_user_id` varchar(32) DEFAULT NULL,
  `owner_name` varchar(32) DEFAULT NULL,
  `demand_id` varchar(32) DEFAULT NULL,
  `demand_no` int DEFAULT NULL COMMENT '快照时的需求编号（展示为 DM-001；空=需求已删除或尚未取号）',
  `demand_title` varchar(80) DEFAULT NULL,
  `target_version_id` varchar(32) DEFAULT NULL,
  `target_version_name` varchar(40) DEFAULT NULL,
  `board_column` varchar(32) DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL COMMENT '快照时的工作项完成时间（分钟级）',
  `disposition` varchar(24) NOT NULL,
  `reason` varchar(1000) DEFAULT NULL,
  `content_summary` varchar(2000) DEFAULT NULL,
  `work_minutes` int NOT NULL DEFAULT 0,
  `estimate_minutes` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_release_task` (`release_id`,`task_id`),
  KEY `idx_release_task_history` (`workspace_id`,`task_id`),
  KEY `idx_release_demand` (`workspace_id`,`demand_id`),
  CONSTRAINT `fk_release_item_record` FOREIGN KEY (`release_id`,`workspace_id`) REFERENCES `version_release` (`id`,`workspace_id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `version_log`;
CREATE TABLE `version_log` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `workspace_id` varchar(32) NOT NULL,
  `version_id` varchar(32) NOT NULL,
  `action` varchar(32) NOT NULL,
  `actor_id` varchar(32) NOT NULL,
  `reason` varchar(500) DEFAULT NULL,
  `change_data` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_version_log` (`workspace_id`,`version_id`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `delivery_note`;
CREATE TABLE `delivery_note` (
  `workspace_id` varchar(32) NOT NULL,
  `version_id` varchar(32) NOT NULL,
  `req_id` varchar(32) NOT NULL,
  `audience` varchar(120) DEFAULT NULL COMMENT '交付对象（客户/验收方），首次确认后按版本记忆',
  `support_contact` varchar(200) DEFAULT NULL COMMENT '对外支持联系方式',
  `options` json DEFAULT NULL COMMENT '生成控制：语气/范围/粒度/证据密度/排版',
  `narratives` json DEFAULT NULL COMMENT '人工改写的叙述文字，key=区块字段',
  `confirmed` json DEFAULT NULL COMMENT '已确认的待确认项 key 列表',
  `acceptance` varchar(1000) DEFAULT NULL COMMENT '验收结论补充说明',
  `updated_by` varchar(32) DEFAULT NULL,
  `revision` bigint NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`workspace_id`,`version_id`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='交付说明草稿与生成控制（按版本记忆）';
DROP TABLE IF EXISTS `delivery_note_plan`;
CREATE TABLE `delivery_note_plan` (
  `workspace_id` varchar(32) NOT NULL,
  `plan_id` varchar(32) NOT NULL,
  `audience` varchar(120) DEFAULT NULL COMMENT '交付对象（客户/验收方）',
  `support_contact` varchar(200) DEFAULT NULL COMMENT '对外支持联系方式',
  `options` json DEFAULT NULL COMMENT '生成控制：语气/范围/证据密度/排版',
  `narratives` json DEFAULT NULL COMMENT '人工改写的叙述文字，key=区块字段',
  `confirmed` json DEFAULT NULL COMMENT '已确认的待确认项 key 列表',
  `acceptance` varchar(1000) DEFAULT NULL COMMENT '验收结论补充说明（人工填写，选填）',
  `updated_by` varchar(32) DEFAULT NULL,
  `revision` bigint NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`workspace_id`, `plan_id`),
  KEY `idx_dnp_plan` (`workspace_id`, `plan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='交付说明草稿与生成控制（按发布计划记忆）';
DROP TABLE IF EXISTS `delivery_note_snapshot`;
CREATE TABLE `delivery_note_snapshot` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `scope_type` varchar(16) NOT NULL DEFAULT 'version' COMMENT 'version / plan',
  `scope_id` varchar(32) NOT NULL COMMENT '版本ID或计划ID，与 scope_type 成对',
  `scope_name` varchar(200) DEFAULT NULL COMMENT '冻结时的范围名称，便于列表与审计',
  `version_id` varchar(32) DEFAULT NULL,
  `req_id` varchar(32) DEFAULT NULL,
  `release_id` varchar(32) DEFAULT NULL COMMENT '取哪条发布记录；空=未确认发布的内部草稿',
  `seq` int NOT NULL COMMENT '同一版本内第几次导出，从 1 起',
  `doc_no` varchar(40) NOT NULL COMMENT '对外编号 DS-YYYYMMDD-NN',
  `tone` varchar(16) NOT NULL COMMENT 'customer / manager / internal',
  `title` varchar(200) NOT NULL,
  `payload` mediumtext NOT NULL COMMENT '导出瞬间的完整聚合 JSON',
  `content_hash` char(64) NOT NULL COMMENT 'payload 的 SHA-256',
  `created_by` varchar(32) DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ws_scope_seq` (`workspace_id`,`scope_type`,`scope_id`,`seq`),
  KEY `idx_ws_scope` (`workspace_id`,`scope_type`,`scope_id`,`created_at`),
  KEY `idx_ws_req` (`workspace_id`,`req_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='交付说明不可变快照';
DROP TABLE IF EXISTS `delivery_note_share`;
CREATE TABLE `delivery_note_share` (
  `workspace_id` varchar(32) NOT NULL,
  `snapshot_id` varchar(32) NOT NULL,
  `token` varchar(32) NOT NULL,
  `allow_download` tinyint(1) NOT NULL DEFAULT '1' COMMENT '接收人是否可下载 PDF',
  `password_hash` varchar(100) DEFAULT NULL COMMENT '访问密码（BCrypt）',
  `allowed_domains` varchar(500) DEFAULT NULL COMMENT '域名白名单，逗号分隔；空=不限制',
  `watermark_text` varchar(100) DEFAULT NULL COMMENT '接收人页水印文字',
  `view_count` int NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` datetime DEFAULT NULL COMMENT '空=长期有效',
  PRIMARY KEY (`workspace_id`,`snapshot_id`),
  UNIQUE KEY `uk_token` (`token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='交付说明快照只读分享';
DROP TABLE IF EXISTS `delivery_note_share_visit`;
CREATE TABLE `delivery_note_share_visit` (
  `id` varchar(32) NOT NULL COMMENT '访问记录ID',
  `workspace_id` varchar(32) NOT NULL,
  `snapshot_id` varchar(32) NOT NULL,
  `share_token` varchar(64) NOT NULL,
  `action` varchar(16) NOT NULL DEFAULT 'view' COMMENT 'view=打开 unlock=密码通过 download=下载',
  `ip` varchar(64) DEFAULT NULL,
  `user_agent` varchar(255) DEFAULT NULL,
  `referer` varchar(255) DEFAULT NULL,
  `domain` varchar(100) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_dnsv_snapshot` (`workspace_id`,`snapshot_id`,`created_at`),
  KEY `idx_dnsv_token` (`share_token`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='交付说明分享访问明细';
DROP TABLE IF EXISTS `catchup_session`;
CREATE TABLE `catchup_session` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '会话ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '补记人',
  `week_start` date NOT NULL COMMENT '本周周一（自然日）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft' COMMENT 'draft 草稿 / submitted 已提交 / skipped 本周跳过',
  `started_at` datetime DEFAULT NULL COMMENT '开始补记时间（计时起点）',
  `submitted_at` datetime DEFAULT NULL COMMENT '提交时间（撤销窗口起点）',
  `undone_at` datetime DEFAULT NULL COMMENT '最近一次撤销时间',
  `elapsed_seconds` int NOT NULL DEFAULT '0' COMMENT '本次补记用时（秒，提交时结算）',
  `no_other_risk` tinyint(1) NOT NULL DEFAULT '0' COMMENT '已确认本周无其他已知风险',
  `review_json` text COMMENT '提交时的周回顾快照',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_catchup_week` (`workspace_id`,`user_id`,`week_start`),
  KEY `idx_catchup_user_week` (`user_id`,`week_start`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='周五补记会话';
DROP TABLE IF EXISTS `catchup_decision`;
CREATE TABLE `catchup_decision` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `session_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '会话ID（catchup_session.id）',
  `draft_key` varchar(96) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '草稿键：task:<id> / risk:<kind>:<id>',
  `kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'work 工作项 / risk 风险',
  `action` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'accept/skip/merge/edit/answer/confirm/record/ignore/unblock/link',
  `answer` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '低置信回答或编辑后的状态',
  `title` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '编辑后的标题快照',
  `payload_json` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '附加说明（备注等）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_catchup_decision` (`session_id`,`draft_key`),
  KEY `idx_catchup_decision_session` (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='周五补记逐条决策';
DROP TABLE IF EXISTS `catchup_time_alloc`;
CREATE TABLE `catchup_time_alloc` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `session_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '会话ID',
  `row_key` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属行：req:<项目ID> / unassigned',
  `day` date NOT NULL COMMENT '归属自然日',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '项目ID；空=内部/其他',
  `minutes` int NOT NULL DEFAULT '0' COMMENT '归属分钟数',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_catchup_alloc` (`session_id`,`row_key`,`day`),
  KEY `idx_catchup_alloc_session` (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='周五补记工时归属';
DROP TABLE IF EXISTS `catchup_write`;
CREATE TABLE `catchup_write` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `session_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '会话ID',
  `write_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'task_log 时间线 / blocked 阻塞字段 / time_alloc 工时归属',
  `ref_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '写入对象ID（task_log.id / task.id / catchup_time_alloc.id）',
  `prev_json` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写前快照（撤销用）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_catchup_write_session` (`session_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='周五补记可撤销写入台账';
DROP TABLE IF EXISTS `catchup_carry`;
CREATE TABLE `catchup_carry` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `from_session_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '产生承接的本周会话',
  `to_week_start` date NOT NULL COMMENT '承接到的周一',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `item_no` int DEFAULT NULL,
  `title` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `project_name` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `type_label` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status_label` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `minutes` int NOT NULL DEFAULT '0' COMMENT '快照时的本周计时，仅用于展示',
  `reason` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'pending / skipped',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_carry_session_task` (`from_session_id`,`task_id`),
  KEY `idx_carry_week` (`to_week_start`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='周五补记未处理项承接';
DROP TABLE IF EXISTS `workspace_automation`;
CREATE TABLE `workspace_automation` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `rule_key` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '规则键：overdue_reminder/release_notify/status_sync',
  `enabled` tinyint(1) NOT NULL DEFAULT '1' COMMENT '是否启用',
  `config_json` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '规则参数（如逾期天数）',
  `last_run_at` datetime DEFAULT NULL COMMENT '最近一次执行时间',
  `last_status` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近一次执行结果摘要',
  `updated_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最后修改人',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`workspace_id`,`rule_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间级自动化规则';
DROP TABLE IF EXISTS `automation_run`;
CREATE TABLE `automation_run` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `rule_key` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '规则键',
  `target_key` varchar(96) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '去重对象键，如 owner:<userId>',
  `run_date` date NOT NULL COMMENT '执行自然日',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'sent' COMMENT 'sent/skipped',
  `message` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '执行说明',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_automation_run` (`workspace_id`,`rule_key`,`target_key`,`run_date`),
  KEY `idx_automation_run_date` (`workspace_id`,`rule_key`,`run_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='自动化规则去重与执行记录';
DROP TABLE IF EXISTS `report_subscription`;
CREATE TABLE `report_subscription` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '订阅ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '订阅人',
  `report_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'weekly 周报 / version 版本报告',
  `enabled` tinyint(1) NOT NULL DEFAULT '0' COMMENT '是否订阅',
  `channels` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'inapp' COMMENT 'inapp/email/both',
  `weekday` tinyint NOT NULL DEFAULT '5' COMMENT '周报发送星期：1=周一…7=周日',
  `send_hour` tinyint NOT NULL DEFAULT '17' COMMENT '周报发送小时（0-23）',
  `last_sent_at` datetime DEFAULT NULL COMMENT '最近一次发送时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_report_subscription` (`workspace_id`,`user_id`,`report_type`),
  KEY `idx_report_subscription_type` (`report_type`,`enabled`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='定时周报/版本报告订阅';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wecom_corp`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wecom_corp` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '企业配置ID',
  `corp_key` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '入口短键（不可猜测，可重置）',
  `corp_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '企业 CorpID（OAuth appid）',
  `corp_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '企业显示名',
  `agent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '自建应用 AgentId',
  `secret_cipher` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '应用 Secret 密文（AES-GCM，v1: 前缀）',
  `callback_base_url` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '该企业可信域名下的沙漏根地址，如 https://pm.corp.com/hourglass；为空表示仅消息推送（不开免登、自助绑定与入口短链）',
  `auth_mode` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'self_built' COMMENT 'self_built=自建应用；agent=代开发（预留）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active' COMMENT 'active/disabled',
  `remark` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '备注（如密钥托管方式/环境变量名）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '登记人',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_wecom_corp_key` (`corp_key`),
  UNIQUE KEY `uk_wecom_corp_id` (`corp_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='企业微信企业配置（一个部署多家）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wecom_corp_space`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wecom_corp_space` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `corp_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '企业 CorpID',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '启用人',
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`workspace_id`,`corp_id`),
  KEY `idx_wecom_corp_space_corp` (`corp_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间启用的企业微信企业';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wecom_user_bind`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wecom_user_bind` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '绑定ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '本地账号ID',
  `corp_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '企业 CorpID',
  `wecom_userid` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '企微成员 UserID（统一小写）',
  `bind_source` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'admin/self',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active' COMMENT 'active/disabled',
  `bound_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人',
  `bound_at` datetime NOT NULL,
  `last_login_at` datetime DEFAULT NULL COMMENT '最近一次企微登录',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_wecom_bind_corp_user` (`corp_id`,`wecom_userid`),
  UNIQUE KEY `uk_wecom_bind_user_corp` (`user_id`,`corp_id`),
  KEY `idx_wecom_bind_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='企微成员与本地账号绑定（按企业隔离）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wecom_oauth_state`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wecom_oauth_state` (
  `state` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '一次性随机串（[A-Za-z0-9]）',
  `purpose` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'login/bind',
  `corp_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '发起授权的企业',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'bind 用途：发起绑定的本地账号',
  `target` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '回跳站内路径',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '入口所在空间（可选）',
  `expires_at` datetime NOT NULL,
  `consumed_at` datetime DEFAULT NULL COMMENT '消费时间；非空即已用',
  `client_ip` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`state`),
  KEY `idx_wecom_state_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='企微 OAuth 一次性 state';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wecom_msg_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wecom_msg_log` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '日志ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '空间ID',
  `corp_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '企业 CorpID',
  `agent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '应用 AgentId',
  `event_type` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '事件类型',
  `touser_text` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '接收 userid（截断留痕）',
  `msgtype` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'textcard 等',
  `title` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '消息标题',
  `payload_json` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '重试用请求体',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'success/partial/failed',
  `errcode` int DEFAULT NULL,
  `errmsg` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `invaliduser` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '无效/无权限成员',
  `msgid` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `attempts` int NOT NULL DEFAULT '1' COMMENT '已尝试次数',
  `next_retry_at` datetime DEFAULT NULL COMMENT '下次重试时间；空表示不重试',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_wecom_msg_corp_created` (`corp_id`,`created_at`),
  KEY `idx_wecom_msg_status_retry` (`status`,`next_retry_at`),
  KEY `idx_wecom_msg_workspace_created` (`workspace_id`,`created_at`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='企业微信应用消息发送日志';;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wecom_group_robot`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wecom_group_robot` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '群机器人配置ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `corp_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属企业 CorpID（本空间已启用）',
  `name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '群名称，便于区分',
  `webhook_cipher` varchar(1024) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '群机器人 Webhook 密文（AES-GCM，v1: 前缀）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active' COMMENT 'active/disabled',
  `last_sent_at` datetime DEFAULT NULL COMMENT '最近一次发送时间',
  `last_result` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近一次发送结果摘要',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_wecom_group_robot_name` (`workspace_id`,`corp_id`,`name`),
  KEY `idx_wecom_group_robot_ws` (`workspace_id`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间按企业配置的企业微信群机器人';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_test_submission`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_test_submission` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '提测单ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID（project_version.id）',
  `submission_no` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '单号：TS-yyyyMMdd-NN，空间内唯一',
  `round_no` int NOT NULL COMMENT '版本内轮次：1,2,3…，同版本递增',
  `note` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '补充说明，随通知一并发出',
  `channels` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '渠道开关快照：inapp/mail/wecom 以逗号分隔；空串=仅留痕不发送',
  `scope_task_ids` json NOT NULL COMMENT '范围快照：发出时勾选的工作项ID清单，冻结不回写',
  `scope_count` int NOT NULL DEFAULT '0' COMMENT '范围快照条数（与 scope_task_ids 长度一致）',
  `created_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '发起人账号ID',
  `created_by_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '发起人显示名快照',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发起时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_vts_no` (`workspace_id`,`submission_no`),
  UNIQUE KEY `uk_vts_round` (`version_id`,`round_no`),
  KEY `idx_vts_version` (`workspace_id`,`version_id`,`created_at`),
  CONSTRAINT `fk_vts_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本提测单（每轮一张，范围快照冻结）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_test_submission_recipient`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_test_submission_recipient` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '收件人行ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `submission_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '提测单ID（version_test_submission.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '接收人账号ID',
  `user_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '接收人显示名快照',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending' COMMENT '接收状态：pending 未接收 / received 已接收',
  `received_at` datetime DEFAULT NULL COMMENT '接收时间；空=未接收',
  `delivered` tinyint(1) NOT NULL DEFAULT '0' COMMENT '通知是否至少投递出一个渠道（站内写入或邮件入队或企微入队）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入本单时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_vtsr_user` (`submission_id`,`user_id`),
  KEY `idx_vtsr_user` (`workspace_id`,`user_id`,`status`),
  CONSTRAINT `fk_vtsr_submission` FOREIGN KEY (`submission_id`) REFERENCES `version_test_submission` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='提测单收件人与接收回执';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_member`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_member` (
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID（project_version.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '成员账号ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `added_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '加入操作人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入时间',
  PRIMARY KEY (`version_id`,`user_id`),
  KEY `idx_vm_workspace_user` (`workspace_id`,`user_id`),
  KEY `idx_vm_version` (`version_id`,`created_at`),
  CONSTRAINT `fk_vm_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本相关人员手动名单（负责人/测试人仍实时派生）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_watch`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_watch` (
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID（project_version.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关注人账号ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `added_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关注操作人账号ID（自关注时为自己）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关注时间',
  PRIMARY KEY (`version_id`,`user_id`),
  KEY `idx_vw_workspace_user` (`workspace_id`,`user_id`),
  KEY `idx_vw_version` (`version_id`,`created_at`),
  CONSTRAINT `fk_vw_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本关注人（独立于相关人员，通知时合并去重）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_doc_link`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_doc_link` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID（project_version.id）',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '建立关联的账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关联时间',
  PRIMARY KEY (`workspace_id`,`version_id`,`doc_id`),
  KEY `idx_vdl_doc` (`workspace_id`,`doc_id`),
  KEY `idx_vdl_version` (`version_id`,`created_at`),
  CONSTRAINT `fk_vdl_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vdl_doc` FOREIGN KEY (`doc_id`) REFERENCES `requirement_doc` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本 ↔ 文档显式关联（派生文档仍由需求/工作项推导）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_agent_run`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_agent_run` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `user_id` varchar(32) NOT NULL,
  `parent_run_id` varchar(32) DEFAULT NULL,
  `run_key` varchar(64) NOT NULL,
  `title` varchar(120) NOT NULL,
  `summary` varchar(500) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `version` int NOT NULL DEFAULT '1',
  `cancel_requested` tinyint(1) NOT NULL DEFAULT '0',
  `skip_json` mediumtext,
  `edits_json` mediumtext,
  `locked_by` varchar(64) DEFAULT NULL,
  `locked_until` datetime DEFAULT NULL,
  `last_error` varchar(500) DEFAULT NULL,
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  `started_at` datetime DEFAULT NULL,
  `finished_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_agent_run_key` (`workspace_id`,`user_id`,`run_key`),
  KEY `idx_ai_agent_run_dispatch` (`status`,`locked_until`,`updated_at`),
  KEY `idx_ai_agent_run_user` (`workspace_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `ai_agent_step`;
CREATE TABLE `ai_agent_step` (
  `id` varchar(32) NOT NULL,
  `run_id` varchar(32) NOT NULL,
  `version` int NOT NULL DEFAULT '1',
  `step_no` int NOT NULL,
  `action` varchar(32) NOT NULL,
  `label` varchar(200) DEFAULT NULL,
  `step_json` mediumtext NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `message` varchar(1000) DEFAULT NULL,
  `result_json` mediumtext,
  `before_json` mediumtext,
  `after_json` mediumtext,
  `idempotency_key` varchar(160) NOT NULL,
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_agent_step_no` (`run_id`,`version`,`step_no`),
  UNIQUE KEY `uk_ai_agent_step_idem` (`idempotency_key`),
  KEY `idx_ai_agent_step_status` (`run_id`,`version`,`status`),
  CONSTRAINT `fk_ai_agent_step_run` FOREIGN KEY (`run_id`) REFERENCES `ai_agent_run` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `ai_agent_policy`;
CREATE TABLE `ai_agent_policy` (
  `workspace_id` varchar(32) NOT NULL,
  `kill_switch` tinyint(1) NOT NULL DEFAULT '0',
  `daily_call_budget` int NOT NULL DEFAULT '100',
  `daily_token_budget` int NOT NULL DEFAULT '200000',
  `reserved_calls` int NOT NULL DEFAULT '0',
  `reserved_tokens` bigint NOT NULL DEFAULT '0',
  `reservation_day` date DEFAULT NULL,
  `updated_by` varchar(32) DEFAULT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`workspace_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `ai_agent_grant`;
CREATE TABLE `ai_agent_grant` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `user_id` varchar(32) NOT NULL,
  `action` varchar(32) NOT NULL,
  `project_id` varchar(32) NOT NULL DEFAULT '',
  `mode` varchar(16) NOT NULL DEFAULT 'confirm',
  `enabled` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_agent_grant` (`workspace_id`,`user_id`,`action`,`project_id`),
  KEY `idx_ai_agent_grant_user` (`workspace_id`,`user_id`,`enabled`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `ai_agent_trigger`;
CREATE TABLE `ai_agent_trigger` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `owner_user_id` varchar(32) NOT NULL,
  `trigger_key` varchar(64) NOT NULL,
  `name` varchar(120) NOT NULL,
  `trigger_type` varchar(16) NOT NULL,
  `schedule_cron` varchar(64) DEFAULT NULL,
  `event_type` varchar(64) DEFAULT NULL,
  `prompt` text NOT NULL,
  `project_id` varchar(32) DEFAULT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT '1',
  `config_version` int NOT NULL DEFAULT '1',
  `last_run_at` datetime DEFAULT NULL,
  `next_run_at` datetime DEFAULT NULL,
  `last_result` varchar(500) DEFAULT NULL,
  `locked_by` varchar(64) DEFAULT NULL,
  `locked_until` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_agent_trigger_key` (`workspace_id`,`trigger_key`),
  KEY `idx_ai_agent_trigger_due` (`enabled`,`trigger_type`,`next_run_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
DROP TABLE IF EXISTS `ai_agent_preference`;
CREATE TABLE `ai_agent_preference` (
  `workspace_id` varchar(32) NOT NULL,
  `user_id` varchar(32) NOT NULL,
  `pref_key` varchar(64) NOT NULL,
  `pref_value` varchar(1000) NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`workspace_id`,`user_id`,`pref_key`),
  KEY `idx_ai_agent_pref_user` (`workspace_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `platform_setting`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `platform_setting` (
  `setting_key` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '参数键，如 notify.connect-timeout-ms',
  `setting_value` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '参数值（字符串），按 key 约定解析',
  `updated_by` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近修改人显示名',
  `updated_at` datetime DEFAULT NULL COMMENT '最近修改时间',
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='平台级运行参数（覆盖环境变量默认值）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_plan_batch_run`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_plan_batch_run` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `plan_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `request_key` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `state` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'processing',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_plan_batch_request` (`workspace_id`,`user_id`,`plan_id`,`request_key`),
  KEY `idx_plan_batch_plan` (`plan_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='测试计划批量执行请求（幂等键与状态）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `test_plan_batch_run_item`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `test_plan_batch_run_item` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `batch_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `item_index` int NOT NULL,
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `state` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',
  `outcome` varchar(16) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `status` varchar(16) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `run_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `error_code` varchar(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `message` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lease_until` datetime DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_plan_batch_item` (`batch_id`,`item_index`),
  KEY `idx_plan_batch_item_state` (`batch_id`,`state`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='测试计划批量执行逐项进度与结果';
/*!40101 SET character_set_client = @saved_cs_client */;

DROP TABLE IF EXISTS `governance_ignore`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `governance_ignore` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `kind` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'task_unlinked / demand_no_task / demand_no_doc',
  `target_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '工作项或需求ID',
  `reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '忽略原因',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`workspace_id`,`kind`,`target_id`),
  KEY `idx_gov_ignore_created` (`workspace_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='关联治理忽略名单';
/*!40101 SET character_set_client = @saved_cs_client */;

DROP TABLE IF EXISTS `governance_batch`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `governance_batch` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '批次ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '确认人',
  `batch_no` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对外批次号 GOV-MMdd-HHmmss',
  `item_count` int NOT NULL DEFAULT 0 COMMENT '写入条数',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '写入时间',
  `undone_at` datetime DEFAULT NULL COMMENT '撤销时间，空=未撤销',
  PRIMARY KEY (`id`),
  KEY `idx_gov_batch_ws` (`workspace_id`,`created_at`),
  KEY `idx_gov_batch_user` (`workspace_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='关联治理批量写入批次';
/*!40101 SET character_set_client = @saved_cs_client */;

DROP TABLE IF EXISTS `governance_batch_item`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `governance_batch_item` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `batch_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '批次ID',
  `target_type` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'task',
  `target_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '工作项ID',
  `field` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'demand_id / owner',
  `before_value` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写入前值',
  `before_label` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写入前展示名',
  `after_value` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写入后值',
  `after_label` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写入后展示名',
  PRIMARY KEY (`id`),
  KEY `idx_gov_item_batch` (`batch_id`),
  KEY `idx_gov_item_target` (`target_type`,`target_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='关联治理批量写入逐项前后值';
/*!40101 SET character_set_client = @saved_cs_client */;

DROP TABLE IF EXISTS `review_weekly_draft`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `review_weekly_draft` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '项目ID；空串=全空间周回顾',
  `week_start` date NOT NULL COMMENT '周一日期，周的唯一标识',
  `summary` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '本周总结（人编辑后保存）',
  `next_focus` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '下周关注点（人编辑后保存）',
  `updated_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近保存人用户ID',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近保存时间',
  PRIMARY KEY (`workspace_id`,`req_id`,`week_start`),
  KEY `idx_weekly_draft_ws` (`workspace_id`,`week_start`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='团队周回顾草稿（按周保存的总结与下周关注点）';
/*!40101 SET character_set_client = @saved_cs_client */;

DROP TABLE IF EXISTS `ai_domain_setting`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_domain_setting` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `domain` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'draft / compose / attribution / governance',
  `enabled` tinyint(1) NOT NULL DEFAULT '1' COMMENT '能力域是否开启；关闭后该域所有能力不可用',
  `tier` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'confirm' COMMENT 'suggest=只建议（只出草稿不写入） / confirm=确认执行',
  `updated_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近修改人用户ID',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近修改时间',
  PRIMARY KEY (`workspace_id`,`domain`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='团队 AI 能力域开关与授权档位';
/*!40101 SET character_set_client = @saved_cs_client */;

DROP TABLE IF EXISTS `SPRING_SESSION`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `SPRING_SESSION` (
  `PRIMARY_ID` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '会话主键（UUID）',
  `SESSION_ID` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '对外会话ID（Cookie 中的值）',
  `CREATION_TIME` bigint NOT NULL COMMENT '创建时间（毫秒时间戳）',
  `LAST_ACCESS_TIME` bigint NOT NULL COMMENT '最近访问时间（毫秒时间戳）',
  `MAX_INACTIVE_INTERVAL` int NOT NULL COMMENT '最大空闲秒数；0 表示永不过期',
  `EXPIRY_TIME` bigint NOT NULL COMMENT '过期时间（毫秒时间戳）',
  `PRINCIPAL_NAME` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '登录账号名（按人排查 / 清理用）',
  PRIMARY KEY (`PRIMARY_ID`),
  UNIQUE KEY `SPRING_SESSION_IX1` (`SESSION_ID`),
  KEY `SPRING_SESSION_IX2` (`EXPIRY_TIME`),
  KEY `SPRING_SESSION_IX3` (`PRINCIPAL_NAME`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='登录会话（Spring Session JDBC）';
/*!40101 SET character_set_client = @saved_cs_client */;

DROP TABLE IF EXISTS `SPRING_SESSION_ATTRIBUTES`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `SPRING_SESSION_ATTRIBUTES` (
  `SESSION_PRIMARY_ID` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '所属会话（SPRING_SESSION.PRIMARY_ID）',
  `ATTRIBUTE_NAME` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '属性名，如 SPRING_SECURITY_CONTEXT / hourglass.sessionEpoch',
  `ATTRIBUTE_BYTES` blob NOT NULL COMMENT 'Java 序列化后的属性值',
  PRIMARY KEY (`SESSION_PRIMARY_ID`,`ATTRIBUTE_NAME`),
  CONSTRAINT `SPRING_SESSION_ATTRIBUTES_FK` FOREIGN KEY (`SESSION_PRIMARY_ID`) REFERENCES `SPRING_SESSION` (`PRIMARY_ID`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='登录会话属性（Spring Session JDBC）';
/*!40101 SET character_set_client = @saved_cs_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_comment` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID（project_version.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论人账号ID',
  `content` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论正文',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '父评论ID（一层回复；空=顶层评论）',
  `resolved_at` datetime DEFAULT NULL COMMENT '解决时间（空=未解决）',
  `resolved_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '解决人账号ID',
  `mentions` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '@提及账号ID JSON 数组',
  `edited_at` datetime DEFAULT NULL COMMENT '最近一次编辑时间（空=未编辑）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_version_created` (`workspace_id`,`version_id`,`created_at`),
  KEY `idx_version_parent` (`version_id`,`parent_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本评论（一层回复、解决、@提及）';
/*!40101 SET character_set_client = @saved_cs_client */;
CREATE TABLE `reminder` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '提醒ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `object_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '目标类型：personal 或已注册类型（demand|task|doc|version|test_plan…）',
  `object_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '对象ID；个人提醒为空',
  `object_title` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象标题快照',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '对象所属项目；空间级文档为 NULL',
  `creator_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '设置人账号ID',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提醒备注（只出现在提醒文案里）',
  `repeat_rule` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '相对规则：weekly:1@09:00 / due:1@09:00 / expect:3@09:00',
  `rule_base` date DEFAULT NULL COMMENT '相对规则的基准日快照（截止/期望交付日期）',
  `anchor_kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '锚点类型：空=对象级；comment|text|cell|field',
  `anchor_ref` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '锚点定位值：评论ID / t:哈希 / 表序号!A1 / 字段名',
  `anchor_quote` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '引用快照（评论正文/选中文字/单元格摘要）',
  `anchor_label` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '锚点展示文案快照',
  `fire_at` datetime NOT NULL COMMENT '触发时间（Asia/Shanghai）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'scheduled' COMMENT 'scheduled|sending|sent|canceled',
  `attempts` int NOT NULL DEFAULT 0 COMMENT '已扫描次数；超过上限停止重试',
  `claim_token` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '租约令牌',
  `claim_until` datetime DEFAULT NULL COMMENT '租约到期时间',
  `sent_at` datetime DEFAULT NULL COMMENT '处理完成时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_reminder_due` (`status`,`fire_at`,`claim_until`),
  KEY `idx_reminder_creator` (`workspace_id`,`creator_id`,`status`,`fire_at`),
  KEY `idx_reminder_object` (`workspace_id`,`object_type`,`object_id`,`status`),
  KEY `idx_reminder_anchor` (`workspace_id`,`object_type`,`object_id`,`anchor_kind`,`anchor_ref`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='对象级定时提醒计划';
/*!40101 SET character_set_client = @saved_cs_client */;
CREATE TABLE `reminder_recipient` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '自增ID',
  `reminder_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '提醒ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '收件人账号ID',
  `mail_enabled` tinyint NOT NULL DEFAULT 1 COMMENT '设置人是否勾选邮件；最终是否发信还看个人偏好',
  `deliver_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'waiting' COMMENT 'waiting|sent|skipped|failed',
  `skip_reason` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '跳过原因（失权/退空间/对象已删除）',
  `delivered_at` datetime DEFAULT NULL COMMENT '投递完成时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reminder_recipient` (`reminder_id`,`user_id`),
  KEY `idx_reminder_recipient_user` (`user_id`,`deliver_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='定时提醒收件人与投递状态';
/*!40101 SET character_set_client = @saved_cs_client */;
CREATE TABLE `work_snooze` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '稍后记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '稍后的账号ID',
  `object_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象类型：task|demand|test_plan|milestone',
  `object_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象ID',
  `object_title` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象标题快照',
  `project_name` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '项目名快照；跨空间任务用于提示归属',
  `snooze_until` datetime NOT NULL COMMENT '稍后到何时（到点自动回到待我处理）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_work_snooze` (`workspace_id`,`user_id`,`object_type`,`object_id`),
  KEY `idx_work_snooze_user` (`user_id`,`snooze_until`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='我的工作：按人一键稍后的待办';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_draft_item`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_draft_item` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '草稿ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '创建人账号ID',
  `group_key` varchar(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归组键：objectType:objectId:field',
  `object_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象类型：demand|task|doc|testplan|version|general',
  `object_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '对象ID；无对象时为空串',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID（requirement.id）',
  `field` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '生成字段：description|acceptText|doc_body|defect_note 等',
  `title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '草稿标题',
  `content` mediumtext COMMENT '生成内容（原文）',
  `meta_json` text COMMENT '附加信息 JSON（来源、要求、关联对象等）',
  `source` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'assistant' COMMENT '来源：assistant|field|capability|stage1',
  `model` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '生成模型（如记录）',
  `duration_ms` int DEFAULT NULL COMMENT '生成耗时（毫秒）',
  `prompt_tokens` int DEFAULT NULL COMMENT '输入 token',
  `completion_tokens` int DEFAULT NULL COMMENT '输出 token',
  `version` int NOT NULL DEFAULT 1 COMMENT '同一组内版本号，从 1 递增',
  `is_latest` tinyint NOT NULL DEFAULT 1 COMMENT '是否组内最新版本，列表只取最新',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active' COMMENT 'active|archived|deleted',
  `adopted` tinyint NOT NULL DEFAULT 0 COMMENT '是否被插入/采纳：0 否 1 是',
  `feedback` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '反馈：helpful|unhelpful|NULL',
  `feedback_reason` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '反馈原因（点踩/点赞时附带的简短说明）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_draft_user_latest` (`workspace_id`,`user_id`,`status`,`is_latest`,`updated_at`),
  KEY `idx_draft_group` (`workspace_id`,`user_id`,`group_key`,`version`),
  KEY `idx_draft_object` (`workspace_id`,`object_type`,`object_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 草稿架：生成物按对象字段归组多版本保存';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_assistant_session`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_assistant_session` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '会话ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属账号ID',
  `title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '新对话' COMMENT '会话标题',
  `messages` mediumtext COMMENT '消息列表 JSON（只存摘要与可见文本）',
  `message_count` int NOT NULL DEFAULT 0 COMMENT '消息条数',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_session_user` (`workspace_id`,`user_id`,`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 助手服务端会话（基本历史）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_action_ledger`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_action_ledger` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '台账记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '操作人账号ID',
  `user_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人显示名快照',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '目标所属项目ID',
  `action` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'AI 动作：update_task|update_demand|create_task 等',
  `action_name` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '动作展示名',
  `target_type` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '目标类型：task|demand|doc|case|version|...',
  `target_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '目标对象ID',
  `target_title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '目标标题快照',
  `summary` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '结果说明',
  `before_json` mediumtext COMMENT '变更前字段值 JSON（仅低风险标量字段）',
  `after_json` mediumtext COMMENT '变更后字段值 JSON',
  `diff_json` mediumtext COMMENT '变更行 JSON 数组（field/label/before/after）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'applied' COMMENT 'applied|failed|undone|undo_failed',
  `undoable` tinyint NOT NULL DEFAULT 0 COMMENT '确认后是否可一键撤销：1 是 0 否',
  `undo_reason` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '不可撤销原因',
  `request_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'AI 草稿凭据 requestId',
  `source` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'assistant' COMMENT '来源：assistant|plan|stage1',
  `error_message` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '失败原因',
  `undone_at` datetime DEFAULT NULL COMMENT '撤销时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '确认执行时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_ledger_ws_time` (`workspace_id`,`created_at`),
  KEY `idx_ledger_user_time` (`workspace_id`,`user_id`,`created_at`),
  KEY `idx_ledger_project_time` (`workspace_id`,`project_id`,`created_at`),
  KEY `idx_ledger_target` (`workspace_id`,`target_type`,`target_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 写操作台账：变更 diff、状态与可撤销性';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `version_test_draft`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `version_test_draft` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '提测起草ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID',
  `note` mediumtext COMMENT '提测说明',
  `focus` mediumtext COMMENT '测试重点',
  `regression` mediumtext COMMENT '回归范围',
  `recipients_json` text COMMENT '收件人建议 JSON 数组（userId/name/reason）',
  `scope_json` text COMMENT '起草依据快照 JSON（范围工作项/模块/变更统计）',
  `source` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ai' COMMENT '来源：ai|manual',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '起草人账号ID',
  `created_by_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '起草人显示名快照',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_test_draft_version` (`workspace_id`,`version_id`,`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本提测单 AI 起草内容（可编辑后再发起提测）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_insight_state`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_insight_state` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '处理人账号ID',
  `insight_key` varchar(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '洞察去重键：kind:objectId',
  `kind` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '洞察类型：version_readiness|duplicate_defects|risk_suggestion|review_stale',
  `target_type` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '对象类型：version|task|demand',
  `target_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '对象ID',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID',
  `title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '洞察标题快照',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ignored' COMMENT '处理结果：ignored|snoozed|converted',
  `snooze_until` date DEFAULT NULL COMMENT '稍后到哪一天（含当天不再出现）',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '转任务生成的工作项ID',
  `note` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '处理说明',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_insight_state` (`workspace_id`,`user_id`,`insight_key`),
  KEY `idx_insight_state_user` (`workspace_id`,`user_id`,`status`,`snooze_until`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 洞察处理记录：忽略/稍后/转任务';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_brief_delivery`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_brief_delivery` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '投递记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '订阅人账号ID',
  `channel` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '渠道：inApp|email|wecom',
  `frequency` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '频率：daily|weekly',
  `period_key` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '周期键：daily:yyyy-MM-dd / weekly:yyyy-Www',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending' COMMENT '状态：pending|delivered|skipped|failed',
  `item_count` int NOT NULL DEFAULT 0 COMMENT '简报纳入的事项数',
  `detail` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '说明或失败原因',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_brief_delivery` (`workspace_id`,`user_id`,`channel`,`frequency`,`period_key`),
  KEY `idx_brief_delivery_user_time` (`workspace_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 简报订阅投递记录（去重与每日上限）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_knowledge_chunk`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_knowledge_chunk` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '分块ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `object_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象类型：doc|demand|task|case',
  `object_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象ID',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID（requirement.id）',
  `title` varchar(300) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '对象标题',
  `href` varchar(300) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '前端跳转地址',
  `chunk_index` int NOT NULL DEFAULT 0 COMMENT '对象内分块序号',
  `content` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '分块正文（纯文本）',
  `char_count` int NOT NULL DEFAULT 0 COMMENT '分块字符数',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  KEY `idx_knowledge_ws` (`workspace_id`),
  KEY `idx_knowledge_object` (`workspace_id`,`object_type`,`object_id`),
  KEY `idx_knowledge_project` (`workspace_id`,`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 语义检索分块索引';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_knowledge_index_state`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_knowledge_index_state` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'idle' COMMENT '状态：idle|running|ready|failed',
  `source_count` int NOT NULL DEFAULT 0 COMMENT '纳入索引的对象数',
  `chunk_count` int NOT NULL DEFAULT 0 COMMENT '索引分块数',
  `last_built_at` datetime DEFAULT NULL COMMENT '最近一次构建完成时间',
  `last_duration_ms` int NOT NULL DEFAULT 0 COMMENT '最近一次构建耗时（毫秒）',
  `last_message` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '说明或失败原因',
  `triggered_by` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近一次触发人',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`workspace_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 语义检索索引状态';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ci_test_result`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ci_test_result` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '结果ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属项目ID（requirement.id）',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '归集的版本ID（project_version.id）',
  `source` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'generic' COMMENT '来源：jenkins|gitlab|github|generic',
  `pipeline_name` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '流水线/任务名称',
  `build_no` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '构建号',
  `commit_branch` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '分支',
  `commit_sha` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交 SHA',
  `suite_name` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'default' COMMENT '测试套件名',
  `total` int NOT NULL DEFAULT 0 COMMENT '用例总数',
  `passed` int NOT NULL DEFAULT 0 COMMENT '通过数',
  `failed` int NOT NULL DEFAULT 0 COMMENT '失败数',
  `skipped` int NOT NULL DEFAULT 0 COMMENT '跳过数',
  `duration_ms` bigint NOT NULL DEFAULT 0 COMMENT '执行耗时（毫秒）',
  `report_url` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '报告链接（http/https）',
  `artifact_ref` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '制品引用（路径/标识）',
  `artifact_digest` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '制品摘要（sha256 等）',
  `executed_at` datetime NOT NULL COMMENT '执行时间',
  `created_by` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '回传人账号ID',
  `created_by_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '回传人名称',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  KEY `idx_ci_result_ws_time` (`workspace_id`,`executed_at`),
  KEY `idx_ci_result_version` (`workspace_id`,`version_id`,`executed_at`),
  KEY `idx_ci_result_project` (`workspace_id`,`project_id`,`executed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='CI/自动化测试结果回传';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_automation_rule`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_automation_rule` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '规则ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '规则名称',
  `template_key` varchar(48) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '模板键：overdue_nudge|review_stale_nudge|blocked_notice|defect_density_watch|version_risk_notice',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '限定项目ID（可空=全部可见项目）',
  `nl_text` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '自然语言描述原文',
  `params_json` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '模板参数 JSON',
  `enabled` tinyint(1) NOT NULL DEFAULT 0 COMMENT '是否启用；0=仅保存，需试运行后手动开启',
  `created_by` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人账号ID',
  `created_by_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '创建人名称',
  `last_run_at` datetime DEFAULT NULL COMMENT '最近一次执行时间',
  `last_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近一次执行结果：sent|no_match|skipped|failed',
  `last_summary` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近一次执行摘要',
  `last_dry_run_at` datetime DEFAULT NULL COMMENT '最近一次试运行时间',
  `last_dry_run_summary` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近一次试运行摘要',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_ai_auto_rule_ws` (`workspace_id`,`enabled`),
  KEY `idx_ai_auto_rule_template` (`workspace_id`,`template_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 自动化规则（模板+参数，可试运行）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mention_record`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `mention_record` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '提及记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `actor_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '发送者账号ID（我）',
  `kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象类型：task/doc/sheet/demand/case/version',
  `ref_kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联对象类型：task/doc/demand/case/version',
  `ref_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联对象ID（工作项/文档/需求/用例/版本）',
  `ref_sub_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '评论ID；文档正文/表格为空串',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID',
  `object_title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '对象标题快照',
  `location` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '位置：评论 / 正文 / 表格 单元格 B14',
  `content` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '正文快照（编辑后更新为最新内容）',
  `comment_deleted` tinyint(1) NOT NULL DEFAULT 0 COMMENT '原评论是否已删除：1=已删除（保留记录）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发表时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mr_ref` (`workspace_id`,`ref_kind`,`ref_id`,`ref_sub_id`),
  KEY `idx_mr_actor_time` (`workspace_id`,`actor_id`,`created_at`,`id`),
  KEY `idx_mr_actor_kind_time` (`workspace_id`,`actor_id`,`kind`,`created_at`,`id`),
  KEY `idx_mr_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='我发出的 @ 提及记录（评论 / 文档正文）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `mention_record_recipient`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `mention_record_recipient` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '主键',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `mention_id` bigint unsigned NOT NULL COMMENT 'mention_record.id',
  `recipient_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '被 @ 人账号ID',
  `recipient_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '被 @ 人显示名快照',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mrr_mention_recipient` (`mention_id`,`recipient_id`),
  KEY `idx_mrr_ws_recipient` (`workspace_id`,`recipient_id`,`mention_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='我发出的 @ 提及的被 @ 人';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand_lead`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand_lead` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '线索ID（L + 随机串）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `lead_no` int NOT NULL COMMENT '空间内线索序号：展示为 XS-001（number_seq kind = lead）',
  `title` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '线索标题（业务方原话）',
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '补充说明',
  `scene` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '使用场景',
  `source_type` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '内部' COMMENT '来源：销售 / 客服 / 实施 / 内部',
  `source_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '来源人',
  `customer` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '客户 / 提出方',
  `submitter_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交人账号ID（匿名提交为空，审批通过后按邮箱回填）',
  `submitter_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '提交人显示名',
  `submitter_email` varchar(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交人邮箱（匿名提交用于回告）',
  `submitter_role` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交人角色 / 岗位',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'triage' COMMENT '状态：triage 待梳理 / converted 已转需求 / merged 已合并 / rejected 不采纳',
  `linked_demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '转出或关联到的需求ID',
  `merged_into_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '被合并到的目标线索ID',
  `reject_reason` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '不采纳原因分类',
  `reject_note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '不采纳说明',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '记录人账号ID（匿名提交为空）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_demand_lead_no` (`workspace_id`,`lead_no`),
  KEY `idx_lead_ws_status` (`workspace_id`,`status`,`created_at`),
  KEY `idx_lead_ws_created` (`workspace_id`,`created_at`),
  KEY `idx_lead_submitter` (`workspace_id`,`submitter_user_id`),
  KEY `idx_lead_demand` (`workspace_id`,`linked_demand_id`),
  KEY `idx_lead_email` (`workspace_id`,`submitter_email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='业务线索池（需求池前的轻量收件层）';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `demand_lead_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `demand_lead_log` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '主键',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `lead_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '线索ID',
  `action` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '动作：create / convert / merge / reject',
  `actor_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作者账号ID（匿名提交为空）',
  `actor_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '操作者显示名',
  `detail` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '处理摘要',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  KEY `idx_lead_log_lead` (`workspace_id`,`lead_id`,`id`),
  KEY `idx_lead_log_time` (`workspace_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='线索处理记录';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `lead_registration`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lead_registration` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申请ID（R + 随机串）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申请加入的空间ID',
  `name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申请人姓名',
  `email` varchar(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申请邮箱（审批结果与账号信息发往此邮箱）',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '申请说明（公司 / 岗位 / 来意）',
  `lead_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '随线索提交时的线索ID',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending' COMMENT '状态：pending 待审批 / approved 已通过 / rejected 已拒绝',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '通过后创建的账号ID（或命中的已有账号ID）',
  `username` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '通过后生成的登录名',
  `handled_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '审批人账号ID',
  `handled_by_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '审批人显示名',
  `handled_at` datetime DEFAULT NULL COMMENT '审批时间',
  `handle_note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '审批说明（拒绝原因等）',
  `mail_sent` tinyint(1) NOT NULL DEFAULT 0 COMMENT '账号信息邮件是否已入队：1=已发（或已由邮件系统接收）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '申请时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_lead_reg_ws_status` (`workspace_id`,`status`,`created_at`),
  KEY `idx_lead_reg_email` (`workspace_id`,`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='业务方账号注册申请（线索收集页匿名提交）';
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

