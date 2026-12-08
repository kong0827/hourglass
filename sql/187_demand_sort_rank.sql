-- ============================================================================
-- 187_demand_sort_rank.sql · 需求池手动排序（2026-12-08）
--
-- 背景：看板只能按优先级/创建时间排，无法把「本周要做的这几条」拖到前面；
--       列表排序也缺一个与看板一致的手动顺序。
-- 结构：只扩 demand 一列，不新建表、不回填数据。
--   sort_rank：同一主状态内的手动顺序（1 起）；0 = 未手动排序，回落到优先级/创建时间。
-- 口径：看板始终按 sort_rank 优先、未排序在后；列表「手动排序」与其同口径。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/187_demand_sort_rank.sql
-- 可重复执行：列已存在时跳过 ALTER。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'sort_rank'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `sort_rank` int NOT NULL DEFAULT 0 COMMENT ''同一主状态内的手动顺序（看板拖拽排序；0=未排序）'' AFTER `reviewer_user_id`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'demand.sort_rank' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'sort_rank';
