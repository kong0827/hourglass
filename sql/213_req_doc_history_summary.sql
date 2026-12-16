-- ============================================================================
-- 213_req_doc_history_summary.sql · 文档历史快照属性与变更摘要（2026-12-15）
--
-- 背景：历史版本页要在列表里展示「这一版改了什么」，并支持阅读态按
--       「显示更改」高亮本版相对上一版的新增 / 修改 / 删除与属性变化。
--       列表接口不取正文，属性与摘要须随快照一并落库，避免列表逐版拉全文。
-- 口径：快照仍记录「保存前」的文档状态，三条新列描述这份快照自身：
--   visibility：快照时的可见范围（team / members / personal；NULL=存量快照）
--   published ：快照时是否已发布（1=已发布，0=草稿；NULL=存量快照）
--   summary   ：相对上一版快照的变更摘要 JSON（title / body / visibility /
--               published / initial / reason），由保存时一次算好，仅用于展示。
-- 范围：只给 requirement_doc_history 扩三列，不新建表、不回填历史数据；
--       存量快照三列为 NULL，页面按无摘要降级展示。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/213_req_doc_history_summary.sql
-- 可重复执行：列已存在时跳过 ALTER。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc_history' AND COLUMN_NAME = 'visibility'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `requirement_doc_history` ADD COLUMN `visibility` varchar(16) DEFAULT NULL COMMENT ''快照时可见范围（team / members / personal；NULL=存量快照未记录）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc_history' AND COLUMN_NAME = 'published'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `requirement_doc_history` ADD COLUMN `published` tinyint(1) DEFAULT NULL COMMENT ''快照时是否已发布：1=已发布，0=草稿；NULL=存量快照未记录''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc_history' AND COLUMN_NAME = 'summary'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `requirement_doc_history` ADD COLUMN `summary` text COMMENT ''相对上一版快照的变更摘要 JSON（title / body / visibility / published / initial / reason）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'requirement_doc_history.visibility' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc_history' AND COLUMN_NAME = 'visibility';

SELECT 'requirement_doc_history.published' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc_history' AND COLUMN_NAME = 'published';

SELECT 'requirement_doc_history.summary' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc_history' AND COLUMN_NAME = 'summary';
