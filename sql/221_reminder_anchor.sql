-- ============================================================================
-- 221_reminder_anchor.sql · 定时提醒支持对象内锚点（2026-12-17）
--
-- 背景：提醒此前只挂在对象上（评论、工作项、需求、文档、版本），收件人点开后还要
--       自己翻到那条评论或那段文字。现在支持「任意选中即可提醒」：一条提醒 = 对象 +
--       可选锚点，锚点只是对象内一个位置的快照，不单独立表、不改变提醒类型体系。
-- 口径：
--   anchor_kind  空串 = 对象级（存量行无需回填，行为不变）；comment | text | cell | field
--   anchor_ref   评论ID（统一按字符串存；task_comment 自增 bigint 也转字符串）/
--                t:12位哈希（选中文字去重与同锚点计数）/ {表序号}!{A1}（文档表格单元格）/ 字段名
--   anchor_quote 引用快照：评论正文 / 选中文字 / 单元格摘要，空白折叠后 ≤500 字
--   anchor_label 锚点展示文案快照（≤120 字），由服务端按规则生成
--   只有对象级提醒计入原「同一对象最多 20 条」上限，同一锚点另设上限 5 条。
-- 范围：只给 reminder 增四列与一个索引，不新建表、不回填；表数不变（仍 161 张表）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/221_reminder_anchor.sql
-- 可重复执行：列/索引已存在时跳过 ALTER。
-- 先执行 220 再执行 221，然后启动新 jar。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'anchor_kind'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `reminder` ADD COLUMN `anchor_kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' COMMENT ''锚点类型：空=对象级；comment|text|cell|field'' AFTER `rule_base`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'anchor_ref'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `reminder` ADD COLUMN `anchor_ref` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''锚点定位值：评论ID / t:哈希 / 表序号!A1 / 字段名'' AFTER `anchor_kind`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'anchor_quote'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `reminder` ADD COLUMN `anchor_quote` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''引用快照（评论正文/选中文字/单元格摘要）'' AFTER `anchor_ref`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'anchor_label'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `reminder` ADD COLUMN `anchor_label` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''锚点展示文案快照'' AFTER `anchor_quote`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND INDEX_NAME = 'idx_reminder_anchor'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `reminder` ADD KEY `idx_reminder_anchor` (`workspace_id`,`object_type`,`object_id`,`anchor_kind`,`anchor_ref`,`status`)',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'reminder.anchor_kind' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'anchor_kind';

SELECT 'reminder.anchor_ref' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'anchor_ref';

SELECT 'reminder.anchor_quote' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'anchor_quote';

SELECT 'reminder.anchor_label' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND COLUMN_NAME = 'anchor_label';

SELECT 'reminder.idx_reminder_anchor' AS check_item, COUNT(*) AS rows_present
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder' AND INDEX_NAME = 'idx_reminder_anchor';
