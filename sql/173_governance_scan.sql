-- ============================================================================
-- 173_governance_scan.sql · 关联治理周扫（空间级开关与调度状态）
--
-- 背景：需求与工作项的关联缺口需要每周固定扫描一次，结果通知空间主与管理员，
--       而不是自动写入。扫描本身是纯 SQL（零模型），只统计三类缺口数量。
-- 口径：默认开启；next_at 为空表示尚未排期，调度器第一次遇到只排下一次周一 09:00，
--       不立即扫描，避免升级后给所有空间补发一轮历史通知。
-- 范围：只给 workspace 加四列，不新增表（基线表数仍为 127）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/173_governance_scan.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'gov_scan_enabled'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `workspace` ADD COLUMN `gov_scan_enabled` tinyint(1) NOT NULL DEFAULT ''1'' COMMENT ''关联治理周扫开关：1=开，0=关'' AFTER `access_policy`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'gov_scan_next_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `workspace` ADD COLUMN `gov_scan_next_at` datetime DEFAULT NULL COMMENT ''关联治理周扫下次执行时间；NULL=尚未排期'' AFTER `gov_scan_enabled`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'gov_scan_last_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `workspace` ADD COLUMN `gov_scan_last_at` datetime DEFAULT NULL COMMENT ''关联治理周扫上次完成时间'' AFTER `gov_scan_next_at`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'gov_scan_last_counts'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `workspace` ADD COLUMN `gov_scan_last_counts` varchar(255) DEFAULT NULL COMMENT ''上次周扫三类缺口计数（JSON）'' AFTER `gov_scan_last_at`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'workspace.gov_scan_enabled' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'gov_scan_enabled'
UNION ALL
SELECT 'workspace.gov_scan_next_at', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'gov_scan_next_at'
UNION ALL
SELECT 'workspace.gov_scan_last_at', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'gov_scan_last_at'
UNION ALL
SELECT 'workspace.gov_scan_last_counts', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'gov_scan_last_counts';
