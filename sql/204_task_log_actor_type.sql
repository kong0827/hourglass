-- ============================================================================
-- 204_task_log_actor_type.sql · 工作项时间线区分写入来源（2026-12-13）
--
-- 背景：AI 助手与人工编辑都走同一个 TaskCommandService.update，task_log 只有
--       actor_id，事后无法分辨「这条改动是人做的还是 AI 做的」。
-- 口径：给 task_log 增 actor_type（user / ai / system），默认 user；历史日志
--       一律按 user 处理，不回填。来源由审计上下文透传，不改变操作人 actor_id。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/204_task_log_actor_type.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task_log' AND COLUMN_NAME = 'actor_type'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `task_log` ADD COLUMN `actor_type` varchar(16) NOT NULL DEFAULT ''user'' COMMENT ''写入来源：user / ai / system'' AFTER `actor_id`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'task_log.actor_type' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'task_log' AND COLUMN_NAME = 'actor_type';
