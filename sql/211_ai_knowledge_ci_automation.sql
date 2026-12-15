-- ============================================================================
-- 211_ai_knowledge_ci_automation.sql · 语义检索索引、CI 结果回传与 AI 自动化规则（2026-12-15）
--
-- 背景：阶段 2 后段把自动化测试结果接进发布证据链；阶段 3 需要跨对象语义检索（本地索引，
--       不引入向量库）、可试运行的自然语言自动化规则，以及草稿反馈原因用于质量看板。
-- 口径：
--   ai_knowledge_chunk      空间内可见对象的检索分块（文档/需求/工作项/用例），按需重建；source_kind 沿用对象自身权限，检索时再按当前用户过滤
--   ai_knowledge_index_state 每个空间一行索引状态（最近构建时间、块数、错误）
--   ci_test_result          CI/自动化测试结果回传（按版本归集，进入发布检查证据）
--   ai_automation_rule      自然语言自动化规则（模板 + 参数，默认停用，先试运行再启用）
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/211_ai_knowledge_ci_automation.sql
-- 可重复执行：CREATE TABLE IF NOT EXISTS；新增列先查 information_schema。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `ai_knowledge_chunk` (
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

CREATE TABLE IF NOT EXISTS `ai_knowledge_index_state` (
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

CREATE TABLE IF NOT EXISTS `ci_test_result` (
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

CREATE TABLE IF NOT EXISTS `ai_automation_rule` (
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

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_automation_rule' AND COLUMN_NAME = 'last_dry_run_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `ai_automation_rule` ADD COLUMN `last_dry_run_at` datetime DEFAULT NULL COMMENT ''最近一次试运行时间'' AFTER `last_summary`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_automation_rule' AND COLUMN_NAME = 'last_dry_run_summary'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `ai_automation_rule` ADD COLUMN `last_dry_run_summary` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''最近一次试运行摘要'' AFTER `last_dry_run_at`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_draft_item' AND COLUMN_NAME = 'feedback_reason'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `ai_draft_item` ADD COLUMN `feedback_reason` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''反馈原因（点踩/点赞时附带的简短说明）'' AFTER `feedback`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'ai_knowledge_chunk' AS check_item, COUNT(*) AS exists_flag FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_knowledge_chunk'
UNION ALL
SELECT 'ai_knowledge_index_state', COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_knowledge_index_state'
UNION ALL
SELECT 'ci_test_result', COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ci_test_result'
UNION ALL
SELECT 'ai_automation_rule', COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_automation_rule'
UNION ALL
SELECT 'ai_draft_item.feedback_reason', COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_draft_item' AND COLUMN_NAME = 'feedback_reason'
UNION ALL
SELECT 'ai_automation_rule.last_dry_run_at', COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_automation_rule' AND COLUMN_NAME = 'last_dry_run_at';
