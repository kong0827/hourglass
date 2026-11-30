-- ============================================================================
-- 151_workspace_member_department.sql · 成员部门（2026-11-30）
--
-- 背景：同一空间内需要按部门查看与筛选成员；部门与公司、岗位一样只是
--       空间级展示标签，不参与任何鉴权。
-- 取值：自由文本（与公司/岗位同一字典维护入口，可留空表示未设置）。
-- 范围：只新增一列；存量成员不回填。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/151_workspace_member_department.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace_member' AND COLUMN_NAME = 'department'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `workspace_member` ADD COLUMN `department` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''部门（空间级自由文本，仅展示，不参与鉴权）'' AFTER `job_title`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'workspace_member.department' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace_member' AND COLUMN_NAME = 'department';
