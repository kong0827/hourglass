-- ============================================================================
-- 150_access_capability.sql · 项目权限档位能力可配置（2026-11-30）
--
-- 背景：可参与 / 可测试 / 只读 / 不可见 四档原先在代码里写死能力，测试同学
-- 无法按团队差异调整（例如是否允许「可测试」维护用例）。
-- 本次把「档位 → 能力」的映射下沉为空间级配置：
--   * 只存与内置默认不同的覆盖；空值/脏值一律回落到默认（等于改动前行为）。
--   * 「不可见」「只读」保持固定：分别没有任何能力、只有查看能力，不参与配置。
--   * 「可参与」必须保留 edit_workitem；「可测试」默认不含写权限类能力，
--     可由空间主 / 管理员按团队情况放开 edit_workitem / manage_project。
--
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/150_access_capability.sql
-- 可重复执行；只加列，不回填数据。须先执行 149_workspace_bug_close_access_scope.sql。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'access_policy'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `workspace` ADD COLUMN `access_policy` varchar(1024) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''项目权限档位能力覆盖（JSON：tier → capability 数组；空=默认）'' AFTER `bug_close_access_scope`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
