-- ============================================================================
-- 198_demand_recycle.sql · 需求回收站（2026-12-13）
--
-- 背景：删除需求是硬删除，误删后只能靠整库备份找回；关联工作项、用例与文档
--       还会被一起解绑，代价远高于「这条需求不要了」本身。
-- 口径：删除改为软删除——只标记 deleted_at / deleted_by / delete_reason，
--       关联工作项、用例、文档、评论与关注全部保留；30 天内可恢复，
--       到期由后端定时任务物理清理（彻底删除仅空间主/管理员可执行）。
-- 范围：只给 demand 扩四列并加回收站索引，不新建表、不回填历史。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/198_demand_recycle.sql
-- 可重复执行：列/索引已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'deleted_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `deleted_at` datetime DEFAULT NULL COMMENT ''移入回收站时间（NULL=未删除）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'deleted_by'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `deleted_by` varchar(40) DEFAULT NULL COMMENT ''删除人显示名快照''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'deleted_by_user_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `deleted_by_user_id` varchar(32) DEFAULT NULL COMMENT ''删除人账号ID''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'delete_reason'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `delete_reason` varchar(200) DEFAULT NULL COMMENT ''删除原因（写入审计与回收站）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND INDEX_NAME = 'idx_ws_deleted'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `demand` ADD KEY `idx_ws_deleted` (`workspace_id`, `deleted_at`)',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'demand.deleted_at' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'deleted_at';

SELECT 'demand.idx_ws_deleted' AS check_item, COUNT(*) AS rows_present
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND INDEX_NAME = 'idx_ws_deleted';
