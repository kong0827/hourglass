-- ============================================================================
-- 217_message_record_workspace.sql · 消息记录按空间归属与分页索引（2026-12-16）
--
-- 背景：设置页新增「消息记录」独立页签，把企业微信应用消息与事件邮件放在一起
--       按空间分页查看；wecom_msg_log 已有 workspace_id，mail_delivery 没有，
--       且两张表都缺按空间 + 时间排序的索引。
-- 范围：只给 mail_delivery 增可空列 workspace_id（账号级邮件为空，如账号安全通知），
--       并给 mail_delivery / wecom_msg_log 各增一个 (workspace_id, created_at, id)
--       查询索引；不回填存量行（历史邮件不归属任何空间、不出现在消息记录页）。
--       不改表数（仍 159 张表）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/217_message_record_workspace.sql
-- 可重复执行：列/索引已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mail_delivery' AND COLUMN_NAME = 'workspace_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `mail_delivery` ADD COLUMN `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''所属空间ID；账号级邮件（如账号安全通知）为空'' AFTER `id`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mail_delivery' AND INDEX_NAME = 'idx_mail_delivery_workspace'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `mail_delivery` ADD INDEX `idx_mail_delivery_workspace` (`workspace_id`, `created_at`, `id`)',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'wecom_msg_log' AND INDEX_NAME = 'idx_wecom_msg_workspace_created'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `wecom_msg_log` ADD INDEX `idx_wecom_msg_workspace_created` (`workspace_id`, `created_at`, `id`)',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'mail_delivery.workspace_id' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mail_delivery' AND COLUMN_NAME = 'workspace_id';
