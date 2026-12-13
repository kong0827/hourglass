-- ============================================================================
-- 202_notification_snooze.sql · 消息中心「稍后 1 天 / 再提醒」（2026-12-13）
--
-- 背景：站内通知只能标记已读或打开对象，没有「现在没空，明天再提我一次」；
--       成员在消息中心看到一条不急的通知，只能读完就忘，回头又想不起来。
-- 口径：
--   app_notification 增 snooze_until：非空且未到点时，该条不进列表、未读角标、
--   类型计数与「全部已读」；到点后自动浮回，保留原未读状态，等于再提醒一次。
--   稍后只隐藏单条（聚合评论按一条处理），不改对象或任务本身的截止日期。
-- 范围：只加一列一索引，不回填；历史通知 snooze_until 为 NULL，行为不变。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/202_notification_snooze.sql
-- 可重复执行：列/索引已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND COLUMN_NAME = 'snooze_until'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `app_notification` ADD COLUMN `snooze_until` datetime DEFAULT NULL COMMENT ''稍后提醒到点时间；到点前不显示，到点后原样浮回'' AFTER `read_at`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND INDEX_NAME = 'idx_user_snooze'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `app_notification` ADD INDEX `idx_user_snooze` (`user_id`, `snooze_until`)',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'app_notification.snooze_until' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND COLUMN_NAME = 'snooze_until';
