-- ============================================================================
-- 183_task_comment_edit.sql · 工作项评论编辑留痕（2026-12-07）
--
-- 背景：评论需要像文档评论一样支持作者本人修改，并显示「已编辑」；
--       只扩 task_comment 一列，不新建表、不回填数据。
--   edited_at：最近一次编辑时间，空=未编辑。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/183_task_comment_edit.sql
-- 可重复执行：列已存在时跳过 ALTER。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task_comment' AND COLUMN_NAME = 'edited_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `task_comment` ADD COLUMN `edited_at` datetime DEFAULT NULL COMMENT ''最近一次编辑时间（空=未编辑）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'task_comment.edited_at' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task_comment' AND COLUMN_NAME = 'edited_at';
