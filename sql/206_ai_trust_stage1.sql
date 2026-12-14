-- ============================================================================
-- 206_ai_trust_stage1.sql · AI 信任层与阶段 1 能力（2026-12-14）
--
-- 背景：按《AI 智能化路线图》阶段 0 / 阶段 1 落地，补上生成物、会话与写操作
--       的服务器侧承载，避免只靠浏览器本机存储。
-- 口径：
--   ai_draft_item        AI 草稿架：生成物按对象+字段归组，保留多版本、采纳与反馈。
--   ai_assistant_session 助手会话：服务端保存基本历史（标题、消息 JSON）。
--   ai_action_ledger     AI 操作台账：记录每次确认写入的变更 diff、状态与是否可撤销。
--   version_test_draft   版本提测起草：按版本保存提测说明/测试重点/回归范围/收件人建议。
--       只新增表，不改已有表；台账 before/after 仅存低风险字段，不复制大段正文。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/206_ai_trust_stage1.sql
-- 可重复执行：CREATE TABLE IF NOT EXISTS。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `ai_draft_item` (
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
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_draft_user_latest` (`workspace_id`,`user_id`,`status`,`is_latest`,`updated_at`),
  KEY `idx_draft_group` (`workspace_id`,`user_id`,`group_key`,`version`),
  KEY `idx_draft_object` (`workspace_id`,`object_type`,`object_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 草稿架：生成物按对象字段归组多版本保存';

CREATE TABLE IF NOT EXISTS `ai_assistant_session` (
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

CREATE TABLE IF NOT EXISTS `ai_action_ledger` (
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

CREATE TABLE IF NOT EXISTS `version_test_draft` (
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

SELECT 'ai_trust_stage1' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('ai_draft_item','ai_assistant_session','ai_action_ledger','version_test_draft');
