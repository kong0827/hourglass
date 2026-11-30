-- ============================================================================
-- 147_version_test_submission.sql · 版本提测单（2026-11-30）
--
-- 背景：版本级提测需要回答四个问题——哪一轮提测纳入了哪些工作项、谁发起的、
--       通知了谁、谁还没接收。只靠通知记录答不出来，因此落两张表：
--         version_test_submission            主表：轮次、发起人、附言、渠道、范围快照
--         version_test_submission_recipient  收件人表：接收人、接收状态与时间、投递结果
-- 口径：范围快照在发出时冻结（scope_task_ids），之后版本再绑定工作项也不回写本单；
--       接收进度由收件人表实时算出，不在主表冗余计数。
--       本表不写工作项状态与看板列，也不存测试结论——那些仍由 task.board_column
--       与用例执行记录回答；提测单与接收状态不参与发布卡点。
-- 幂等：可重复执行。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/147_version_test_submission.sql
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `version_test_submission` (
  `id` varchar(32) NOT NULL COMMENT '提测单ID',
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) NOT NULL COMMENT '所属项目ID',
  `version_id` varchar(32) NOT NULL COMMENT '版本ID（project_version.id）',
  `submission_no` varchar(32) NOT NULL COMMENT '单号：TS-yyyyMMdd-NN，空间内唯一',
  `round_no` int NOT NULL COMMENT '版本内轮次：1,2,3…，同版本递增',
  `note` varchar(1000) DEFAULT NULL COMMENT '补充说明，随通知一并发出',
  `channels` varchar(32) NOT NULL COMMENT '渠道开关快照：inapp/mail/wecom 以逗号分隔；空串=仅留痕不发送',
  `scope_task_ids` json NOT NULL COMMENT '范围快照：发出时勾选的工作项ID清单，冻结不回写',
  `scope_count` int NOT NULL DEFAULT '0' COMMENT '范围快照条数（与 scope_task_ids 长度一致）',
  `created_by_user_id` varchar(32) NOT NULL COMMENT '发起人账号ID',
  `created_by_name` varchar(64) NOT NULL COMMENT '发起人显示名快照',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发起时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_vts_no` (`workspace_id`,`submission_no`),
  UNIQUE KEY `uk_vts_round` (`version_id`,`round_no`),
  KEY `idx_vts_version` (`workspace_id`,`version_id`,`created_at`),
  CONSTRAINT `fk_vts_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本提测单（每轮一张，范围快照冻结）';

CREATE TABLE IF NOT EXISTS `version_test_submission_recipient` (
  `id` varchar(32) NOT NULL COMMENT '收件人行ID',
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `submission_id` varchar(32) NOT NULL COMMENT '提测单ID（version_test_submission.id）',
  `user_id` varchar(32) NOT NULL COMMENT '接收人账号ID',
  `user_name` varchar(64) NOT NULL COMMENT '接收人显示名快照',
  `status` varchar(16) NOT NULL DEFAULT 'pending' COMMENT '接收状态：pending 未接收 / received 已接收',
  `received_at` datetime DEFAULT NULL COMMENT '接收时间；空=未接收',
  `delivered` tinyint(1) NOT NULL DEFAULT '0' COMMENT '通知是否至少投递出一个渠道（站内写入或邮件入队或企微入队）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入本单时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_vtsr_user` (`submission_id`,`user_id`),
  KEY `idx_vtsr_user` (`workspace_id`,`user_id`,`status`),
  CONSTRAINT `fk_vtsr_submission` FOREIGN KEY (`submission_id`) REFERENCES `version_test_submission` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='提测单收件人与接收回执';
