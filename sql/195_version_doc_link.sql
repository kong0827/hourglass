-- ============================================================================
-- 195_version_doc_link.sql · 版本级文档关联（2026-12-11）
--
-- 背景：版本详情的关联文档一直只由「需求排入版本」与「工作项引用」两条关系推导，
--       技术方案、上线清单这类不属于单条需求或工作项的交付文档没有挂载入口。
-- 口径：显式关联只补「派生不出来」的文档，不改变文档本身的项目归属；
--       文档仍归 requirement_doc.req_id 的项目，版本只保存引用关系。
--       只有当文档所属项目属于版本覆盖范围（宿主 + 集级覆盖）时才能关联；
--       文档可见范围仍按文档自身设置校验，关联不会扩大阅读权限。
--       推导文档与显式关联在列表里合并去重，显式关联优先标记为「手动挂载」。
-- 清理：版本删除由外键级联；文档软删除后联表过滤不再展示，硬删除由外键级联。
-- 范围：新建 1 张表，不改 project_version / requirement_doc 结构。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/195_version_doc_link.sql
-- 可重复执行。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `version_doc_link` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '版本ID（project_version.id）',
  `doc_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '建立关联的账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关联时间',
  PRIMARY KEY (`workspace_id`,`version_id`,`doc_id`),
  KEY `idx_vdl_doc` (`workspace_id`,`doc_id`),
  KEY `idx_vdl_version` (`version_id`,`created_at`),
  CONSTRAINT `fk_vdl_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vdl_doc` FOREIGN KEY (`doc_id`) REFERENCES `requirement_doc` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本 ↔ 文档显式关联（派生文档仍由需求/工作项推导）';

SELECT 'version_doc_link' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'version_doc_link';
