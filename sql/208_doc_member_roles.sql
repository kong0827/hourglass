-- ============================================================================
-- 208_doc_member_roles.sql · 文档指定成员的角色（2026-12-15）
--
-- 背景：文档可见范围选「指定成员」时，原先成员只有可见/可写由项目权限决定，
--       无法单独把某篇文档设为只读或仅可评论。
-- 口径：给 doc_visibility_member 增 role（view / comment / edit，默认 edit），
--       只对 visibility=members 的文档生效；历史行默认 edit，升级后行为不变。
--       文档负责人与空间管理员仍可编辑；未指定成员时退回项目权限口径。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/208_doc_member_roles.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'doc_visibility_member' AND COLUMN_NAME = 'role'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `doc_visibility_member` ADD COLUMN `role` varchar(16) NOT NULL DEFAULT ''edit'' COMMENT ''文档内角色：view 只读 / comment 可评论 / edit 可编辑'' AFTER `workspace_id`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'doc_visibility_member.role' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'doc_visibility_member' AND COLUMN_NAME = 'role';
