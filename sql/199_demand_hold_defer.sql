-- ============================================================================
-- 199_demand_hold_defer.sql · 需求冻结与暂缓（2026-12-13）
--
-- 背景：需求池只有「关闭」一种退出方式。等外部条件的需求被迫关闭后无法区分
--       「暂缓待复核」；而临时无法推进的需求又不想关闭，只能挂在原列里装作正常。
-- 口径：
--   冻结是正交标记，不新增主状态：仍留在原列，只是暂停编辑、排期与自动流转；
--     held / hold_reason / hold_until / held_by / held_at 记录冻结事实。
--   暂缓是真的关闭：closed + close_reason='defer'，并写 decision_due_date
--     作为复核日期；到期后由界面提示复核，不自动恢复。
-- 范围：只给 demand 扩六列并加冻结筛选索引，不新建表、不回填历史。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/199_demand_hold_defer.sql
-- 可重复执行：列/索引已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'held'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `held` tinyint NOT NULL DEFAULT 0 COMMENT ''是否冻结：1=冻结（正交标记，不改主状态）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'hold_reason'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `hold_reason` varchar(200) DEFAULT NULL COMMENT ''冻结原因''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'hold_until'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `hold_until` date DEFAULT NULL COMMENT ''预计恢复日期（仅提醒，不自动解冻）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'held_by'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `held_by` varchar(40) DEFAULT NULL COMMENT ''冻结人显示名快照''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'held_by_user_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `held_by_user_id` varchar(32) DEFAULT NULL COMMENT ''冻结人账号ID''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'held_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `held_at` datetime DEFAULT NULL COMMENT ''冻结时间''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'decision_due_date'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `decision_due_date` date DEFAULT NULL COMMENT ''暂缓复核日期（close_reason=defer 时使用）''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND INDEX_NAME = 'idx_ws_held'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `demand` ADD KEY `idx_ws_held` (`workspace_id`, `held`, `status`)',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'demand.held' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'held';

SELECT 'demand.decision_due_date' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'decision_due_date';
