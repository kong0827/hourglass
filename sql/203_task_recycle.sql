-- ============================================================================
-- 203_task_recycle.sql · 工作项回收站可解释化（2026-12-13）
--
-- 背景：工作项早已是软删除，但回收站只记 deleted_at，无法回答「谁删的、
--       为什么删」；需求池已补 deleted_by / delete_reason，工作项仍缺失。
-- 口径：只给 task 增三列（删除人显示名、删除人账号、删除原因），并补
--       (workspace_id, deleted_at) 回收站分页索引；不改删除语义、不回填历史。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/203_task_recycle.sql
-- 可重复执行：列/索引已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task' AND COLUMN_NAME = 'deleted_by'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `task` ADD COLUMN `deleted_by` varchar(40) DEFAULT NULL COMMENT ''删除人显示名快照''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task' AND COLUMN_NAME = 'deleted_by_user_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `task` ADD COLUMN `deleted_by_user_id` varchar(32) DEFAULT NULL COMMENT ''删除人账号ID''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task' AND COLUMN_NAME = 'delete_reason'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `task` ADD COLUMN `delete_reason` varchar(200) DEFAULT NULL COMMENT ''删除原因（写入审计与回收站）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task' AND INDEX_NAME = 'idx_ws_deleted'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `task` ADD KEY `idx_ws_deleted` (`workspace_id`, `deleted_at`)',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'task.deleted_by' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task' AND COLUMN_NAME = 'deleted_by';

SELECT 'task.idx_ws_deleted' AS check_item, COUNT(*) AS rows_present
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task' AND INDEX_NAME = 'idx_ws_deleted';
