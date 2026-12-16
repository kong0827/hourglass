-- ============================================================================
-- 219_req_doc_edit_editors.sql · 文档部分可编辑成员名单（2026-12-16）
--
-- 背景：编辑权限除「所有人可编辑 / 所有成员仅可读」外，还需支持「部分成员可编辑」：
--       只让名单内的成员编辑正文，其他可见成员保持可读可评论。
-- 口径：requirement_doc.edit_member_ids 保存逗号分隔的成员账号 ID，仅在 edit_mode='partial' 时生效；
--       负责人与空间 owner/admin 始终豁免；1–50 人，必须在项目可见范围内，
--       可见范围为 members 档时还必须在指定可见成员名单内；其他编辑权限档位保存时清空该列。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/219_req_doc_edit_editors.sql
-- 可重复执行：列已存在时跳过；存量文档为空串，不回填。
-- 先执行 218 再执行 219，然后启动新 jar。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'edit_member_ids'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `requirement_doc` ADD COLUMN `edit_member_ids` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' COMMENT ''部分可编辑成员账号ID（逗号分隔，仅 edit_mode=partial 生效）'' AFTER `edit_mode`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'requirement_doc.edit_mode' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'edit_mode'
UNION ALL
SELECT 'requirement_doc.edit_member_ids' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'edit_member_ids';
