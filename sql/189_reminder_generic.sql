-- ============================================================================
-- 189_reminder_generic.sql · 提醒目标通用化 + 个人提醒（2026-12-09）
--
-- 背景：188 把提醒对象写死为 demand|task|doc，新增「版本 / 测试计划」等场景要改表、
--       改服务、改前端页签；同时「我只想随手记一条提醒」没有对应对象。
-- 变更：
--   1) object_id 允许为空：个人提醒（object_type='personal'）没有业务对象。
--   2) object_type 说明改为「personal 或已注册类型」；列宽不变（最长 test_plan=9）。
-- 范围：只改列约束与注释，不新增表、不回填。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/189_reminder_generic.sql
-- 可重复执行：列已可空时跳过 ALTER。
-- ============================================================================

USE hourglass;

SET @nullable := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder'
    AND COLUMN_NAME = 'object_id' AND IS_NULLABLE = 'YES'
);
SET @ddl := IF(@nullable = 0,
  'ALTER TABLE `reminder` MODIFY COLUMN `object_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''对象ID；个人提醒为空''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @typeCommented := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder'
    AND COLUMN_NAME = 'object_type' AND COLUMN_COMMENT LIKE '%personal%'
);
SET @ddl2 := IF(@typeCommented = 0,
  'ALTER TABLE `reminder` MODIFY COLUMN `object_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT ''目标类型：personal 或已注册类型（demand|task|doc|version|test_plan…）''',
  'SELECT 1');
PREPARE stmt FROM @ddl2;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'reminder.object_id' AS check_item, IS_NULLABLE AS nullable
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'object_id';
