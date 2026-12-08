-- ============================================================================
-- 186_doc_watch.sql · 文档关注（2026-12-08）
--
-- 背景：文档评论缺少「订阅」入口，参与讨论的人只能靠被 @ 或自己回来看。
-- 结构：每人每篇文档一条关注记录，仅本人关注 / 取消关注；关注与收藏（doc_favorite）
--       分开：收藏是书签，关注决定新评论的通知收件人。
-- 范围：新增 1 张表；文档删除 / 移入回收站、项目删除、空间清空时一并清理。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/186_doc_watch.sql
-- 可重复执行：表已存在时跳过；只建表，不回填。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `req_doc_watch` (
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关注人账号ID（workspace_member.user_id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关注时间',
  PRIMARY KEY (`doc_id`,`user_id`),
  KEY `idx_rds_user_created` (`workspace_id`,`user_id`,`created_at`),
  KEY `idx_rds_ws_doc` (`workspace_id`,`doc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档关注（每人每篇一条，决定新评论通知）';
