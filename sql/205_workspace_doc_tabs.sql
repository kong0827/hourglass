-- ============================================================================
-- 205_workspace_doc_tabs.sql · 空间级文档页签显示与名称（2026-12-13）
--
-- 背景：文档页的「阅读 / 新阅读 / 列表 / 看板 / 动态 / 我的 / 参与」原先只有
--       本机个人偏好（localStorage），管理员无法统一收起或改名。
-- 口径：给 workspace 增 doc_tabs_json（全空间默认，空间主 / 管理员可改），
--       个人仍可在全局基础上再隐藏或改名；全局隐藏的页签个人不能重新打开。
--       只存界面配置，不改任何文档数据与权限。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/205_workspace_doc_tabs.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'doc_tabs_json'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `workspace` ADD COLUMN `doc_tabs_json` varchar(2000) DEFAULT NULL COMMENT ''全空间文档页签显示与名称（JSON；空=全部显示并用默认名）'' AFTER `access_policy`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'workspace.doc_tabs_json' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace' AND COLUMN_NAME = 'doc_tabs_json';
