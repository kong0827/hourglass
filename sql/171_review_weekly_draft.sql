-- ============================================================================
-- 171_review_weekly_draft.sql · 团队周回顾草稿（2026-12-03）
--
-- 背景：团队周回顾页新增「AI 起草」，按本周流转 / 测试 / 文档统计生成总结段
--       与下周关注点，人编辑后保存。草稿按「空间 + 项目(可为空) + 周一日期」唯一，
--       同一周重复保存覆盖，不新增业务事实。
--
-- 口径：只存人保存后的文本；数字仍以周回顾实时统计为准，不落快照。
--       req_id 用空串表示空间级草稿，避免 MySQL 唯一键对 NULL 不去重。
-- 范围：新增 review_weekly_draft 一张表，基线 125 → 126 表。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/171_review_weekly_draft.sql
-- 可重复执行：表已存在时跳过；不清空既有草稿。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `review_weekly_draft` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '项目ID；空串=全空间周回顾',
  `week_start` date NOT NULL COMMENT '周一日期，周的唯一标识',
  `summary` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '本周总结（人编辑后保存）',
  `next_focus` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '下周关注点（人编辑后保存）',
  `updated_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近保存人用户ID',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近保存时间',
  PRIMARY KEY (`workspace_id`,`req_id`,`week_start`),
  KEY `idx_weekly_draft_ws` (`workspace_id`,`week_start`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='团队周回顾草稿（按周保存的总结与下周关注点）';

SELECT 'review_weekly_draft' AS check_item, COUNT(*) AS present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'review_weekly_draft';
