-- ============================================================================
-- 154_case_comment.sql · 用例评论 / @ 协作（2026-11-30）
--
-- 背景：用例评审与执行讨论需要就地协作，原先只能把问题写到需求评论或聊天里，
--       用例详情缺少「谁提了哪条修改意见」。评论与用例生命周期解耦：用例删除时
--       级联清理，执行历史不受影响。
-- 结构：与 task_comment 同构，主键外键换成 case_id；正文上限 2000，与评论 API 对齐。
-- 范围：新增 1 张表，基线表数 110 → 111。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/154_case_comment.sql
-- 可重复执行：表已存在时跳过。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `case_comment` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '评论ID',
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '所属用例ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `author_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '作者用户ID',
  `author_name` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '作者显示名快照',
  `content` varchar(2000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '评论正文',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发表时间',
  PRIMARY KEY (`id`),
  KEY `idx_case` (`case_id`,`id`),
  KEY `idx_ws` (`workspace_id`,`id`),
  KEY `idx_ws_case` (`workspace_id`,`case_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用例评论';
