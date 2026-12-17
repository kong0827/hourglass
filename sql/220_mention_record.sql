-- ============================================================================
-- 220_mention_record.sql · 「我发出的提及」记录与收件人两表（2026-12-17）
--
-- 背景：通知中心新增「我发出的提及」，用来回看我发表过的 @ 提及与被 @ 人的阅读状态。
-- 口径：mention_record 按「一次评论 / 一篇文档正文」保存一条快照
--       （workspace_id + ref_kind + ref_id + ref_sub_id 唯一），编辑评论或文档正文时更新正文与收件人，
--       不重复记一条；删除评论只标记 comment_deleted 保留记录。
--       mention_record_recipient 保存被 @ 的人（通知范围内的空间成员），
--       未读 / 已读在查询时按 app_notification 的 read_at 实时派生，不在本表冗余。
--       kind 区分工作项 / 文档 / 文档表格 / 需求 / 用例 / 版本，状态查询按 ref_kind + ref_id + ref_sub_id 关联通知。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/220_mention_record.sql
-- 可重复执行（CREATE TABLE IF NOT EXISTS）；只建表、不回填历史提及，不改已有表结构。
-- 先执行 219 再执行 220，然后启动新 jar。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `mention_record` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '提及记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `actor_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '发送者账号ID（我）',
  `kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象类型：task/doc/sheet/demand/case/version',
  `ref_kind` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联对象类型：task/doc/demand/case/version',
  `ref_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联对象ID（工作项/文档/需求/用例/版本）',
  `ref_sub_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '评论ID；文档正文/表格为空串',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID',
  `object_title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '对象标题快照',
  `location` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '位置：评论 / 正文 / 表格 单元格 B14',
  `content` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '正文快照（编辑后更新为最新内容）',
  `comment_deleted` tinyint(1) NOT NULL DEFAULT 0 COMMENT '原评论是否已删除：1=已删除（保留记录）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发表时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mr_ref` (`workspace_id`,`ref_kind`,`ref_id`,`ref_sub_id`),
  KEY `idx_mr_actor_time` (`workspace_id`,`actor_id`,`created_at`,`id`),
  KEY `idx_mr_actor_kind_time` (`workspace_id`,`actor_id`,`kind`,`created_at`,`id`),
  KEY `idx_mr_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='我发出的 @ 提及记录（评论 / 文档正文）';

CREATE TABLE IF NOT EXISTS `mention_record_recipient` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '主键',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `mention_id` bigint unsigned NOT NULL COMMENT 'mention_record.id',
  `recipient_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '被 @ 人账号ID',
  `recipient_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '被 @ 人显示名快照',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mrr_mention_recipient` (`mention_id`,`recipient_id`),
  KEY `idx_mrr_ws_recipient` (`workspace_id`,`recipient_id`,`mention_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='我发出的 @ 提及的被 @ 人';

SELECT 'mention_record' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mention_record'
UNION ALL
SELECT 'mention_record_recipient' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mention_record_recipient';
