-- ============================================================================
-- 156_doc_section.sql · 文档章节索引（2026-11-30）
--
-- 为「文档摘要」与「按文档提问」建章节级索引：保存文档时按当前正文重建该文档的
-- 章节行，AI 摘要分块、问答检索与引用都读这张表，不再每次扫全文。
--
--   doc_id        所属文档，随文档彻底删除级联清理（FK ON DELETE CASCADE）；回收站里的
--                 文档行还在，索引也保留，恢复后无需重建
--   slug          章节稳定锚点：标题不变时保存后沿用旧 slug；引用只认本表已有的 slug
--   heading       章节标题（无标题正文用文档标题占位）
--   level         1–6；html 取 h1–h6，markdown 取 # 级别，Setext 按 1 / 2
--   sort_order    文档内顺序，从 1 开始；阅读大纲的 ?h= 序号为 sort_order - 1
--   text          该节纯文本（标题之后的正文），检索与喂模型都用它
--   content_hash  标题 + 正文的哈希，排查「内容没变却重建」时用
--
-- 在线文档（univer 快照只有 dataStream，没有标题样式）与表格（按工作表名分节）
-- 的抽取口径见 DocSectionService；抽不出正文时不落行，不阻断保存。
-- 执行：mysql -u hourglass -p --default-character-set=utf8mb4 hourglass < sql/156_doc_section.sql
-- 可重复执行；只建表、不回填（打开或保存文档时按需重建）；执行后 112 → 113 张表。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `doc_section` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '章节ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `slug` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '稳定锚点',
  `heading` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '章节标题',
  `level` tinyint NOT NULL DEFAULT '1' COMMENT '标题级别 1–6',
  `sort_order` int NOT NULL DEFAULT '1' COMMENT '文档内顺序，从 1 开始',
  `text` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '该节纯文本',
  `content_hash` char(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '标题+正文哈希',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ds_doc_slug` (`doc_id`,`slug`),
  KEY `idx_ds_doc` (`doc_id`,`sort_order`),
  KEY `idx_ds_ws` (`workspace_id`),
  FULLTEXT KEY `ft_ds_text` (`heading`,`text`) /*!50100 WITH PARSER `ngram` */,
  CONSTRAINT `fk_ds_doc` FOREIGN KEY (`doc_id`) REFERENCES `requirement_doc` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档章节索引（摘要 / 问答用）';
