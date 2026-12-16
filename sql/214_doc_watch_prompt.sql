-- ============================================================================
-- 214_doc_watch_prompt.sql · 文档关注提示状态（2026-12-15）
--
-- 背景：参与文档（评论 / 回复 / 手动编辑保存）且尚未关注的成员，在操作成功后
--       轻提示一次是否关注；需要按「文档 + 人」记录稍后提醒、已提示次数与永不再提示。
-- 结构：每人每篇一条状态；prompt_count 记录已展示次数（最多 3 次），
--       snooze_until 为暂停提示截止时间（每次展示或点「下次再说」后 2 天），
--       never_prompt=1 表示不再主动提示（选过「不再提示」或取消关注）。
-- 范围：新增 1 张表；不改通知 / 关注表结构；文档删除 / 移入回收站、项目删除、
--       空间清空时一并清理。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/214_doc_watch_prompt.sql
-- 可重复执行：表已存在时跳过；只建表，不回填。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `req_doc_watch_prompt` (
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '被提示人账号ID（workspace_member.user_id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `never_prompt` tinyint(1) NOT NULL DEFAULT 0 COMMENT '永不再主动提示：1=是（选过不再提示或取消关注）',
  `snooze_until` datetime DEFAULT NULL COMMENT '暂停提示截止时间；为空表示不暂停',
  `prompt_count` int NOT NULL DEFAULT 0 COMMENT '已展示提示次数（最多 3 次）',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近更新时间',
  PRIMARY KEY (`doc_id`,`user_id`),
  KEY `idx_rdwp_user` (`workspace_id`,`user_id`),
  KEY `idx_rdwp_ws_doc` (`workspace_id`,`doc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档关注提示状态（每人每篇一条，控制提示频率与不再提示）';
