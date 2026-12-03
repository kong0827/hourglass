-- ============================================================================
-- 177_demand_confirm_snooze.sql · 需求「待确认」队列的稍后提醒（2026-12-03）
--
-- 背景：
--   需求主状态已由完成条件自动判定，工作项中间状态不弹窗询问。
--   新增按需求聚合的被动队列：工作项全部完成但用例未通过、已完成但缺目标版本、
--   目标版本已发布但缺发布证据。执行人可以把某条需求「稍后 7 天」，
--   到期后重新进入队列；稍后只影响本人，不改需求状态与交付证据。
--
-- 结构：
--   demand_confirm_snooze 按 (空间, 需求, 账号) 唯一，重复稍后只更新到期时间。
--
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/177_demand_confirm_snooze.sql
-- 可重复执行。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `demand_confirm_snooze` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '自增ID',
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `demand_id` varchar(32) NOT NULL COMMENT '需求ID（demand.id）',
  `user_id` varchar(32) NOT NULL COMMENT '稍后提醒的账号ID',
  `snoozed_until` datetime NOT NULL COMMENT '稍后到何时（到期后重新进入待确认）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_confirm_snooze` (`workspace_id`,`demand_id`,`user_id`),
  KEY `idx_snooze_user` (`workspace_id`,`user_id`,`snoozed_until`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='需求待确认队列的稍后提醒（按人记录，不改需求状态）';
