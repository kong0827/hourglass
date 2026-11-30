-- ============================================================================
-- 158_test_plan_case_assignee.sql · 计划内用例分派执行人（2026-12-01）
--
-- 背景：计划级执行人只能表达「谁负责这个计划」，多人协作时无法把计划内用例
--       拆给不同测试同学。给 test_plan_case 增加预分配执行人，执行结果仍由
--       executed_by / executed_by_user_id 记录实际执行人，两者互不覆盖。
-- 取值：
--   assignee_user_id  预分配执行人账号ID（空 = 未分配，不进个人待执行清单）
--   assignee          预分配执行人显示名快照（成员改名不回写历史）
-- 范围：只给 test_plan_case 加列与索引，不新增表（基线表数仍为 113）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/158_test_plan_case_assignee.sql
-- 可重复执行：列 / 索引已存在时跳过。
-- ============================================================================

USE hourglass;

-- test_plan_case.assignee_user_id
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_plan_case' AND COLUMN_NAME = 'assignee_user_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_plan_case` ADD COLUMN `assignee_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''预分配执行人账号ID（空=未分配）'' AFTER `executed_at`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- test_plan_case.assignee
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_plan_case' AND COLUMN_NAME = 'assignee'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_plan_case` ADD COLUMN `assignee` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''预分配执行人显示名快照'' AFTER `assignee_user_id`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 个人待执行：按计划 + 执行人过滤
SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_plan_case' AND INDEX_NAME = 'idx_plan_assignee'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `test_plan_case` ADD KEY `idx_plan_assignee` (`plan_id`,`assignee_user_id`)',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'test_plan_case.assignee_user_id' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_plan_case' AND COLUMN_NAME = 'assignee_user_id'
UNION ALL
SELECT 'test_plan_case.assignee', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_plan_case' AND COLUMN_NAME = 'assignee'
UNION ALL
SELECT 'test_plan_case.idx_plan_assignee', COUNT(*) FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_plan_case' AND INDEX_NAME = 'idx_plan_assignee';
