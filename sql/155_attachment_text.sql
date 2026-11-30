-- ============================================================================
-- 155_attachment_text.sql · 附件正文索引（2026-11-30）
--
-- 全局搜索从「只认文件名」扩到「文件名 + doc/docx/xls/xlsx/txt/md 正文」。
-- attachment 本身不存正文（sql/legacy/01_schema.sql 的 attachment 只有 filename /
-- content_type / size / stored_name），这里单独建索引表，抽取结果只留在本库，不外发。
--
--   attachment_id  附件主键，随附件删除级联清理（FK ON DELETE CASCADE），无需业务侧补删
--   workspace_id   归属空间，检索先按空间收窄再逐条做可见性判定
--   ext            抽取时的扩展名，仅作排查标记
--   content_text   抽取出的纯文本（入库前截断，避免超长）；FULLTEXT ngram 与文档搜索同口径
--   status         ok=已索引 / empty=无文本 / failed=抽取失败；检索只认 ok
--   indexed_at     最近一次抽取时间
--
-- 图片 / pdf / 压缩包等不加索引行，夜间回填按扩展名过滤，不做无效重试。
-- 执行：mysql -u hourglass -p --default-character-set=utf8mb4 hourglass < sql/155_attachment_text.sql
-- 可重复执行；只建表、不回填（存量附件由夜间回填补齐）；执行后 111 → 112 张表。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `attachment_text` (
  `attachment_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '附件ID（attachment.id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `ext` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '抽取扩展名：doc/docx/xls/xlsx/txt/md',
  `content_text` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '抽取出的纯文本（入库前截断）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ok' COMMENT 'ok=已索引 / empty=无文本 / failed=抽取失败',
  `indexed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近一次抽取时间',
  PRIMARY KEY (`attachment_id`),
  KEY `idx_at_ws` (`workspace_id`),
  FULLTEXT KEY `ft_at_content` (`content_text`) /*!50100 WITH PARSER `ngram` */,
  CONSTRAINT `fk_at_attachment` FOREIGN KEY (`attachment_id`) REFERENCES `attachment` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='附件正文索引（全局搜索用）';
