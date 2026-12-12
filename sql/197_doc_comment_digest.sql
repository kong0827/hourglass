-- ============================================================================
-- 197_doc_comment_digest.sql · 文档评论通知聚合摘要（2026-12-12）
--
-- 背景：一篇文档讨论热烈时，关注人/负责人/回复对象会按条收到「有新评论」，
--       通知中心被同一文档刷屏，后来的人与内容反而被淹没。
-- 口径：同一收件人 + 同一文档 + 30 分钟内 的非 @ 提及评论通知合并为一条：
--       标题显示条数，正文显示参与人与最新一条，深链落到最新评论；合并后
--       重置为未读。@ 提及始终单条（「提及我」依赖标题后缀，不能被合并改写）。
-- 范围：只给 app_notification 扩两列，不新建表、不回填历史数据。
--   agg_count：聚合条数，0=普通通知，N>=2=窗口内合并的评论数（首条写 1）。
--   agg_actors：参与人显示名，逗号分隔，最多保留 5 个。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/197_doc_comment_digest.sql
-- 可重复执行：列已存在时跳过 ALTER。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND COLUMN_NAME = 'agg_count'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `app_notification` ADD COLUMN `agg_count` int NOT NULL DEFAULT 0 COMMENT ''聚合条数：0=普通通知，N>=2=窗口内合并的评论数''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND COLUMN_NAME = 'agg_actors'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `app_notification` ADD COLUMN `agg_actors` varchar(512) DEFAULT NULL COMMENT ''聚合参与人显示名，逗号分隔，最多 5 个''',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'app_notification.agg_count' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND COLUMN_NAME = 'agg_count';

SELECT 'app_notification.agg_actors' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_notification' AND COLUMN_NAME = 'agg_actors';
