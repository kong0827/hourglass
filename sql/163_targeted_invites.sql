-- ============================================================================
-- 163_targeted_invites.sql · 定向邀请与凭邀请自助注册（2026-12-01）
--
-- 口径：target_email 为空时保持旧版通用邀请行为；填写后仅该邮箱可使用，
--       且只能成功加入一次。accepted_by / accepted_at 用于列表追踪，不回填历史。
-- 范围：只给 invite 增加四个可空列与两个索引，不新增表（基线仍为 120 表）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/163_targeted_invites.sql
-- 可重复执行：列 / 索引已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND COLUMN_NAME = 'target_email'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `invite` ADD COLUMN `target_email` varchar(254) DEFAULT NULL COMMENT ''定向受邀邮箱，NULL=通用邀请'' AFTER `created_by`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND COLUMN_NAME = 'target_user_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `invite` ADD COLUMN `target_user_id` varchar(32) DEFAULT NULL COMMENT ''创建时匹配到的已有账号ID，NULL=尚无账号'' AFTER `target_email`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND COLUMN_NAME = 'accepted_by'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `invite` ADD COLUMN `accepted_by` varchar(32) DEFAULT NULL COMMENT ''实际加入的账号ID'' AFTER `used_count`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND COLUMN_NAME = 'accepted_at'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `invite` ADD COLUMN `accepted_at` datetime DEFAULT NULL COMMENT ''加入完成时间'' AFTER `accepted_by`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND INDEX_NAME = 'idx_ws_target'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `invite` ADD KEY `idx_ws_target` (`workspace_id`, `target_email`)',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND INDEX_NAME = 'idx_target_user'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `invite` ADD KEY `idx_target_user` (`target_user_id`)',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'invite.target_email' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND COLUMN_NAME = 'target_email'
UNION ALL
SELECT 'invite.target_user_id', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND COLUMN_NAME = 'target_user_id'
UNION ALL
SELECT 'invite.accepted_by', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND COLUMN_NAME = 'accepted_by'
UNION ALL
SELECT 'invite.accepted_at', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invite' AND COLUMN_NAME = 'accepted_at';
