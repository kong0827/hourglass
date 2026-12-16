-- ============================================================================
-- 218_req_doc_edit_mode.sql · 文档编辑权限（2026-12-16）
--
-- 背景：已发布文档在可见范围内默认所有可查看成员都能改正文；需要支持负责人把文档设为「仅可读」，
--       让团队共享 / 指定成员里的其他成员只能查看与评论，不能编辑正文、标题、状态或恢复历史。
-- 口径：edit_mode = editable（默认，可编辑）| readonly（仅可读）；
--       仅对已发布文档生效；草稿规则不变；文档负责人与空间 owner/admin 始终可编辑；
--       评论、分辨率等互动不受影响；仅负责人与空间管理员可调整。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/218_req_doc_edit_mode.sql
-- 可重复执行：列已存在时跳过；存量文档一律按默认值 editable 处理，不回填。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'edit_mode'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `requirement_doc` ADD COLUMN `edit_mode` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''editable'' COMMENT ''文档编辑权限：editable=可编辑 / readonly=仅可读（负责人与空间管理员豁免，仅对已发布生效）'' AFTER `visibility`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'requirement_doc.edit_mode' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'edit_mode';
