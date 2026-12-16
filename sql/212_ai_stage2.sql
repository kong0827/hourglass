-- ============================================================================
-- 212_ai_stage2.sql · AI 阶段 2 主动发现与简报订阅（2026-12-15）
--
-- 背景：按《AI 智能化路线图》阶段 2 落地洞察收件箱与定时简报订阅。
-- 口径：
--   ai_insight_state   洞察处理记录：按 workspace + user + insight_key 保存忽略/稍后/转任务，
--                       只记录人的决定，不保存模型原文，也不作为第二套通知中心。
--   ai_brief_delivery  简报订阅投递记录：按用户 + 渠道 + 频率 + 周期去重，记录送达/跳过结果，
--                       用于避免同一周期重复推送与统计每日提醒上限。
--       只新增表，不改已有表；个人偏好仍存 ai_agent_preference。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/212_ai_stage2.sql
-- 可重复执行：CREATE TABLE IF NOT EXISTS。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `ai_insight_state` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '处理人账号ID',
  `insight_key` varchar(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '洞察去重键：kind:objectId',
  `kind` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '洞察类型：version_readiness|duplicate_defects|risk_suggestion|review_stale',
  `target_type` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '对象类型：version|task|demand',
  `target_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '对象ID',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '所属项目ID',
  `title` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '洞察标题快照',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ignored' COMMENT '处理结果：ignored|snoozed|converted',
  `snooze_until` date DEFAULT NULL COMMENT '稍后到哪一天（含当天不再出现）',
  `task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '转任务生成的工作项ID',
  `note` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '处理说明',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_insight_state` (`workspace_id`,`user_id`,`insight_key`),
  KEY `idx_insight_state_user` (`workspace_id`,`user_id`,`status`,`snooze_until`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 洞察处理记录：忽略/稍后/转任务';

CREATE TABLE IF NOT EXISTS `ai_brief_delivery` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '投递记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '订阅人账号ID',
  `channel` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '渠道：inApp|email|wecom',
  `frequency` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '频率：daily|weekly',
  `period_key` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '周期键：daily:yyyy-MM-dd / weekly:yyyy-Www',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending' COMMENT '状态：pending|delivered|skipped|failed',
  `item_count` int NOT NULL DEFAULT 0 COMMENT '简报纳入的事项数',
  `detail` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '说明或失败原因',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_brief_delivery` (`workspace_id`,`user_id`,`channel`,`frequency`,`period_key`),
  KEY `idx_brief_delivery_user_time` (`workspace_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 简报订阅投递记录（去重与每日上限）';
