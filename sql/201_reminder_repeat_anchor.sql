-- ============================================================================
-- 201_reminder_repeat_anchor.sql · 定时提醒相对规则与每周重复（2026-12-13）
--
-- 背景：188 的定时提醒只支持一次性绝对时间。成员更常说的是「截止前一天提醒」
--       「期望交付前 3 天」「每周一 9:00 直到完成」，每次手动换算日期既麻烦，
--       对象日期一改，提醒也不会跟着动。
-- 口径：
--   repeat_rule 存规则而不是展开后的时间，服务端在扫描时按对象当前日期重算：
--     weekly:1@09:00   每周一 9:00，直到对象完成（个人提醒直到取消）
--     due:1@09:00      对象截止/计划完成日期前 1 天的 9:00（一次性）
--     expect:3@09:00   对象期望交付日期前 3 天的 9:00（一次性）
--   rule_base 存创建/上次重算时的基准日期（截止或期望交付），用于识别对象日期
--   是否变化；变化后在扫描时改穿到新日期，已过则顺延到下一次可触发时间。
-- 范围：只给 reminder 增两列，不新建表、不回填；已有提醒 repeat_rule 为 NULL，
--       行为与升级前完全一致（一次性绝对时间）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/201_reminder_repeat_anchor.sql
-- 可重复执行：列已存在时跳过 ALTER。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'repeat_rule'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `reminder` ADD COLUMN `repeat_rule` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''相对规则：weekly:1@09:00 / due:1@09:00 / expect:3@09:00'' AFTER `note`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'rule_base'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `reminder` ADD COLUMN `rule_base` date DEFAULT NULL COMMENT ''相对规则的基准日快照（截止/期望交付日期）'' AFTER `repeat_rule`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'reminder.repeat_rule' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'repeat_rule';

SELECT 'reminder.rule_base' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'rule_base';
