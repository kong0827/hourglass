-- ============================================================================
-- 210_req_doc_source.sql · 文档正文来源留痕（2026-12-15）
--
-- 背景：助手对话上传文件生成文档正文、或新建文档时直接导入文件，需要能追到正文来自哪些文件；
--       只在文档上记录「来源类型 + 来源文件清单」，不保存原始文件，不改权限与列表口径。
-- 口径：source_kind = ai_file（助手对话文件生成/更新）| import_file（新建文档时直接导入）；
--       source_files 为 JSON 数组 [{name, ext, chars, truncated}]；人工创建或其他文档保持 NULL。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/210_req_doc_source.sql
-- 可重复执行：列已存在时跳过；只加列，不回填。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'source_kind'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `requirement_doc` ADD COLUMN `source_kind` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''正文来源类型：ai_file=助手上传文件生成/更新，import_file=新建时导入文件；空=人工创建或其他'' AFTER `owner_user_id`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'source_files'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `requirement_doc` ADD COLUMN `source_files` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''正文来源文件清单 JSON：name/ext/chars/truncated'' AFTER `source_kind`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'requirement_doc.source_kind' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'source_kind';
SELECT 'requirement_doc.source_files' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'requirement_doc' AND COLUMN_NAME = 'source_files';
