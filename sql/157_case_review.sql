-- ============================================================================
-- 157_case_review.sql · 用例评审（可选启用）（2026-11-30）
--
-- 背景：用例是执行与追责的依据，团队可选开启「先评审后执行」。评审按项目开关，
--       关闭时用例行为完全不变（review_status 保持 none，前端不展示评审控件）。
-- 取值：
--   requirement.case_review_enabled  1=启用 / 0=关闭（默认）
--   test_case.review_status          none 未启用/历史 / draft 草稿 / pending 评审中 / approved 通过 / rejected 驳回
-- 流转：
--   draft|rejected|none --提交--> pending --通过--> approved
--                                      --驳回（必填原因）--> rejected
--   启用评审时新建用例默认 draft；用例内容被编辑后退回 draft 需重新提交。
--   通过 / 驳回只允许项目负责人或空间管理；提交沿用用例编辑权限。
-- 范围：只给 requirement、test_case 加列，不新增表（基线表数不变）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/157_case_review.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

-- requirement.case_review_enabled
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement' AND COLUMN_NAME = 'case_review_enabled'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `requirement` ADD COLUMN `case_review_enabled` tinyint NOT NULL DEFAULT 0 COMMENT ''启用用例评审：1=启用，0=关闭（默认）'' AFTER `release_check_policy`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- test_case.review_status
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'review_status'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `review_status` varchar(16) NOT NULL DEFAULT ''none'' COMMENT ''评审状态：none未启用/draft草稿/pending评审中/approved通过/rejected驳回'' AFTER `latest_bug_task_id`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- test_case.review_note
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'review_note'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `review_note` varchar(500) DEFAULT NULL COMMENT ''评审意见（驳回原因等）'' AFTER `review_status`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- test_case.review_requested_by
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'review_requested_by'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `review_requested_by` varchar(32) DEFAULT NULL COMMENT ''提交评审人显示名'' AFTER `review_note`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- test_case.review_requested_at
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'review_requested_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `review_requested_at` datetime DEFAULT NULL COMMENT ''提交评审时间'' AFTER `review_requested_by`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- test_case.reviewed_by
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'reviewed_by'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `reviewed_by` varchar(32) DEFAULT NULL COMMENT ''评审人显示名'' AFTER `review_requested_at`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- test_case.reviewed_by_user_id
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'reviewed_by_user_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `reviewed_by_user_id` varchar(32) DEFAULT NULL COMMENT ''评审人账号ID'' AFTER `reviewed_by`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- test_case.reviewed_at
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'reviewed_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `test_case` ADD COLUMN `reviewed_at` datetime DEFAULT NULL COMMENT ''评审时间'' AFTER `reviewed_by_user_id`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'requirement.case_review_enabled' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement' AND COLUMN_NAME = 'case_review_enabled'
UNION ALL
SELECT 'test_case.review_status', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'review_status'
UNION ALL
SELECT 'test_case.review_note', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'review_note'
UNION ALL
SELECT 'test_case.review_requested_by', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'review_requested_by'
UNION ALL
SELECT 'test_case.review_requested_at', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'review_requested_at'
UNION ALL
SELECT 'test_case.reviewed_by', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'reviewed_by'
UNION ALL
SELECT 'test_case.reviewed_by_user_id', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'reviewed_by_user_id'
UNION ALL
SELECT 'test_case.reviewed_at', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_case' AND COLUMN_NAME = 'reviewed_at';
