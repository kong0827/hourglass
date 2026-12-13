-- ============================================================================
-- 200_demand_search_export.sql · 万级检索与异步导出（2026-12-13）
--
-- 背景：需求池到万级后，标题/描述/来源的 LIKE '%词%' 全表扫描让搜索变慢；
--       一次导出全部结果又会长时间占用请求线程，页面只能干等。
-- 口径：
--   1) 给 demand 建 ngram 全文索引，中文按 2 字切分；短词与编号仍走原条件。
--   2) 补 (workspace_id, status, updated_at) 组合索引，支撑状态 + 最近更新排序。
--   3) export_task 记录后台导出：排队/运行/成功/失败/取消、进度、文件与查询条件
--      快照；文件落 data/exports，30 天后随记录清理。
-- 范围：只增索引与 1 张表，不改业务表结构、不回填历史。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/200_demand_search_export.sql
-- 可重复执行：索引/表已存在时跳过。
-- ============================================================================

USE hourglass;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND INDEX_NAME = 'ft_demand_search'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `demand` ADD FULLTEXT KEY `ft_demand_search` (`title`, `description`, `source`) WITH PARSER ngram',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND INDEX_NAME = 'idx_ws_status_updated'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `demand` ADD KEY `idx_ws_status_updated` (`workspace_id`, `status`, `updated_at`)',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS `export_task` (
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
  KEY `idx_export_user` (`workspace_id`, `user_id`, `created_at`),
  KEY `idx_export_status` (`status`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='后台导出任务：进度、文件与条件快照';

SELECT 'demand.ft_demand_search' AS check_item, COUNT(*) AS rows_present
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND INDEX_NAME = 'ft_demand_search';

SELECT 'export_task' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'export_task';
