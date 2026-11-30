-- ============================================================================
-- 153_case_assets.sql · 用例资产增强（类型 / 适用阶段 / 标签）（2026-11-30）
--
-- 背景：用例需要按「验证维度、执行阶段、业务主题」分类，才能支撑筛选、统计
--       与冒烟集/回归集。三个字段都可空，存量用例不回填，前端有默认值。
-- 取值：
--   case_type  功能 functional / 接口 api / 性能 perf / 安全 security / 兼容 compat / 易用 usability
--   stage      冒烟 smoke / 回归 regress / 验收 accept / 系统 system（空=不限定）
--   tags       自由标签 JSON 数组文本（最多 8 个、每个 ≤16 字），用例级标签，不并入工作项标签云
-- 范围：只给 test_case 加三列，不新增表（基线表数不变）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/153_case_assets.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

-- case_type
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'case_type'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `case_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''用例类型：functional/api/perf/security/compat/usability，空=未设置'' AFTER `priority`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- stage
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'stage'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `stage` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''适用阶段：smoke/regress/accept/system，空=不限定'' AFTER `case_type`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- tags
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'tags'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `tags` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''用例标签 JSON 数组文本（最多 8 个，每个 ≤16 字）'' AFTER `stage`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'test_case.case_type' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'case_type'
UNION ALL
SELECT 'test_case.stage', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'stage'
UNION ALL
SELECT 'test_case.tags', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'tags';
