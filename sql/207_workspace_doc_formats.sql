-- ============================================================================
-- 207_workspace_doc_formats.sql · 空间级新建文档正文格式启停与名称（2026-12-15）
--
-- 背景：新建文档入口原先始终提供 Markdown / 表格 / 富文本（Univer）三种格式，
--       富文本为旧格式，继续新建会让存量旧编辑器长期存在。
-- 口径：给 workspace 增 doc_formats_json（全空间默认，空间主 / 管理员可改）；
--       默认 Markdown 与表格开启、富文本（univer）关闭；名称留空即用默认名；
--       导入与模板统一落 Markdown。
--       只影响新建入口的格式选项，不改任何已存在文档的格式与数据。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/207_workspace_doc_formats.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'doc_formats_json'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `workspace` ADD COLUMN `doc_formats_json` varchar(500) DEFAULT NULL COMMENT ''新建文档可选的正文格式与名称（JSON；空=默认名，Markdown/表格开、富文本关）'' AFTER `doc_tabs_json`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'workspace.doc_formats_json' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'doc_formats_json';
