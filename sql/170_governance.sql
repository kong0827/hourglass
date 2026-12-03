-- ============================================================================
-- 170_governance.sql · 关联治理：忽略名单 + 批量归因批次（可撤销）
-- 只建表，不回填；表数 122 → 125。
--   governance_ignore     人工「不再提示」的清单项（工作项无需求 / 需求无工作项 / 需求无文档）
--   governance_batch      一次人工确认的批量归因，一次写入一行批次号
--   governance_batch_item 批次内逐项前后值，撤销时按值漂移跳过
-- 忽略只影响治理清单的展示，不改变工作项与需求本身。
-- ============================================================================

CREATE TABLE IF NOT EXISTS `governance_ignore` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `kind` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'task_unlinked / demand_no_task / demand_no_doc',
  `target_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '工作项或需求ID',
  `reason` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '忽略原因',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作人',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`workspace_id`,`kind`,`target_id`),
  KEY `idx_gov_ignore_created` (`workspace_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='关联治理忽略名单';

CREATE TABLE IF NOT EXISTS `governance_batch` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '批次ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '确认人',
  `batch_no` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对外批次号 GOV-MMdd-HHmmss',
  `item_count` int NOT NULL DEFAULT 0 COMMENT '写入条数',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '写入时间',
  `undone_at` datetime DEFAULT NULL COMMENT '撤销时间，空=未撤销',
  PRIMARY KEY (`id`),
  KEY `idx_gov_batch_ws` (`workspace_id`,`created_at`),
  KEY `idx_gov_batch_user` (`workspace_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='关联治理批量写入批次';

CREATE TABLE IF NOT EXISTS `governance_batch_item` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `batch_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '批次ID',
  `target_type` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'task',
  `target_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '工作项ID',
  `field` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'demand_id / owner',
  `before_value` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写入前值',
  `before_label` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写入前展示名',
  `after_value` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写入后值',
  `after_label` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '写入后展示名',
  PRIMARY KEY (`id`),
  KEY `idx_gov_item_batch` (`batch_id`),
  KEY `idx_gov_item_target` (`target_type`,`target_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='关联治理批量写入逐项前后值';
