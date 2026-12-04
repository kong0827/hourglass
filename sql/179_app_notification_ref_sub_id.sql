-- ============================================================================
-- 179_app_notification_ref_sub_id.sql · 通知精确落点子 ID（2026-12-04）
--
-- 背景：文档评论类通知只带 ref_id=文档ID，点开只能落到文档，无法定位到具体评论。
-- 口径：新增 ref_sub_id 存「被通知对象内的子对象 ID」（如 req_doc_comment.id），
--       通知中心点击时据此展开阅读侧栏评论并高亮对应评论；旧通知为空，回落为只打开评论区。
-- 范围：只给 app_notification 加一列，不改表数与索引。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/179_app_notification_ref_sub_id.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND COLUMN_NAME = 'ref_sub_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `app_notification` ADD COLUMN `ref_sub_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''关联子对象ID（如文档评论ID，供通知精确落点）'' AFTER `ref_id`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'app_notification.ref_sub_id' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND COLUMN_NAME = 'ref_sub_id';
