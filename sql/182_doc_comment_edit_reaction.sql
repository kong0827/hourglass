-- ============================================================================
-- 182_doc_comment_edit_reaction.sql · 文档评论编辑留痕 + 表情回应（2026-12-06）
--
-- 背景：评论需要「已编辑」标记与 emoji 回应；不新建表，直接扩 req_doc_comment。
--   1. edited_at：最近一次编辑时间，空=未编辑。
--   2. reactions：JSON 文本，emoji -> 账号 ID 数组。
-- 范围：req_doc_comment 新增 2 列，无数据回填。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/182_doc_comment_edit_reaction.sql
-- 可重复执行：列已存在时跳过对应 ALTER。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_comment' AND COLUMN_NAME = 'edited_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `req_doc_comment` ADD COLUMN `edited_at` datetime DEFAULT NULL COMMENT ''最近一次编辑时间（空=未编辑）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_comment' AND COLUMN_NAME = 'reactions'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `req_doc_comment` ADD COLUMN `reactions` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT ''表情回应 JSON：emoji -> 账号ID数组''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'req_doc_comment.edited_at' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_comment' AND COLUMN_NAME = 'edited_at';

SELECT 'req_doc_comment.reactions' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_comment' AND COLUMN_NAME = 'reactions';
