-- ============================================================================
-- 192_workspace_env_option.sql · 空间级执行环境候选字典（2026-12-09）
--
-- 背景：执行环境 / 发现环境 / 工作项环境此前只是输入框预设（前端 12 条硬编码）
--       + 本机最近使用，既不能团队共享，也无法维护。改为空间级字典：
--       任何写成员可在下拉里「+ 新增」，空间主 / 管理员可在设置页清理。
-- 结构：workspace_env_option（按 workspace_id + name 唯一，name 最长 120 字，
--       与执行环境输入框 maxlength 一致）。不参与鉴权，只做候选建议；
--       下拉仍允许自由输入，未被采纳的值不会自动入库。
-- 范围：新增 1 张表；不迁移历史执行记录里的 environment 文本，不回填。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/192_workspace_env_option.sql
-- 可重复执行：表已存在时跳过；只建表，不回填。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `workspace_env_option` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '候选值（浏览器 / 版本 / 设备 / 环境口径，不参与鉴权）',
  `sort_order` int NOT NULL DEFAULT 0 COMMENT '展示顺序（新增追加到末尾）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '首次添加人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`workspace_id`,`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间级执行环境候选字典，不参与鉴权';

SELECT 'workspace_env_option' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace_env_option';
