-- ============================================================================
-- 193_workspace_option.sql · 空间级字段候选字典（2026-12-09）
--
-- 背景：文档类型、用例类型、适用阶段、缺陷严重度、需求类型此前都是前端写死的
--       固定枚举，团队口径不同只能改代码。改为空间级字典：内置预设仍在，
--       任何写成员可在控件里「＋ 新增」，空间主 / 管理员可在设置页清理。
-- 结构：workspace_option（workspace_id + kind + name 唯一）。kind 取值：
--       doc_type 文档类型 / case_type 用例类型 / case_stage 适用阶段 /
--       severity 缺陷严重度 / demand_kind 需求类型。
--       name 最长 12 字，与既有字段列宽（varchar(16)）对齐。
-- 范围：只做候选建议，不参与鉴权；不迁移历史值，不回填；删除候选不影响已落库数据。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/193_workspace_option.sql
-- 可重复执行：表已存在时跳过；只建表，不回填。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `workspace_option` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `kind` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '字段：doc_type/case_type/case_stage/severity/demand_kind',
  `name` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '候选值（≤12 字，与各字段列宽一致）',
  `sort_order` int NOT NULL DEFAULT 0 COMMENT '展示顺序（新增追加到末尾）',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '首次添加人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`workspace_id`,`kind`,`name`),
  KEY `idx_workspace_option_sort` (`workspace_id`,`kind`,`sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='空间级字段候选字典，不参与鉴权';

SELECT 'workspace_option' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspace_option';
