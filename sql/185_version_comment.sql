-- ============================================================================
-- 185_version_comment.sql · 版本评论（2026-12-08）
--
-- 背景：版本详情缺少就地讨论入口，评审意见只能散落在需求评论或聊天里。
-- 结构：与需求池评论同构（一层回复、解决/重开、@提及），去掉转工作项与附件；
--       额外记录 edited_at，支持作者编辑后显示「已编辑」。
-- 范围：新增 1 张表；评论随版本删除、项目删除或空间清空一并清理。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/185_version_comment.sql
-- 可重复执行：表已存在时跳过；只建表，不回填。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `version_comment` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID（project_version.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论人账号ID',
  `content` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论正文',
  `parent_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '父评论ID（一层回复；空=顶层评论）',
  `resolved_at` datetime DEFAULT NULL COMMENT '解决时间（空=未解决）',
  `resolved_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '解决人账号ID',
  `mentions` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '@提及账号ID JSON 数组',
  `edited_at` datetime DEFAULT NULL COMMENT '最近一次编辑时间（空=未编辑）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_version_created` (`workspace_id`,`version_id`,`created_at`),
  KEY `idx_version_parent` (`version_id`,`parent_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本评论（一层回复、解决、@提及）';

SELECT 'version_comment' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'version_comment';
