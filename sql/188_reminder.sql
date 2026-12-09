-- ============================================================================
-- 188_reminder.sql · 对象级定时提醒（2026-12-09）
--
-- 背景：需求 / 工作项 / 文档只能靠事件通知，无法临时指定「两小时后 / 明天 9 点」
--       提醒自己或某个有权限的同事。P1 只支持单次提醒。
-- 结构：
--   1) reminder：一条提醒 = 一个对象 + 一个触发时间 + 一个设置人。
--      object_title 存快照，对象删除后仍能在「我的提醒」里说明是哪条。
--      status：scheduled（待发送）/ sending（已被扫描线程租约领取）/
--              sent（已处理完）/ canceled（设置人取消或对象已删除）。
--      claim_token + claim_until 用于多实例部署时避免同一提醒被重复领取。
--   2) reminder_recipient：每个收件人一条，记录邮件开关与投递结果。
--      deliver_status：waiting / sent / skipped / failed；skipped 表示收件人失权或
--      已不在空间，不再重试；failed 留到下一轮扫描重试。
-- 范围：新增 2 张表；对象删除由扫描任务在触发时识别并取消，不侵入业务删除链路。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/188_reminder.sql
-- 可重复执行：表已存在时跳过；只建表，不回填。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `reminder` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '提醒ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `object_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象类型：demand|task|doc',
  `object_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象ID',
  `object_title` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象标题快照',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '对象所属项目；空间级文档为 NULL',
  `creator_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '设置人账号ID',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提醒备注（只出现在提醒文案里）',
  `fire_at` datetime NOT NULL COMMENT '触发时间（Asia/Shanghai）',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'scheduled' COMMENT 'scheduled|sending|sent|canceled',
  `attempts` int NOT NULL DEFAULT 0 COMMENT '已扫描次数；超过上限停止重试',
  `claim_token` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '租约令牌',
  `claim_until` datetime DEFAULT NULL COMMENT '租约到期时间',
  `sent_at` datetime DEFAULT NULL COMMENT '处理完成时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_reminder_due` (`status`,`fire_at`,`claim_until`),
  KEY `idx_reminder_creator` (`workspace_id`,`creator_id`,`status`,`fire_at`),
  KEY `idx_reminder_object` (`workspace_id`,`object_type`,`object_id`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='对象级定时提醒计划';

CREATE TABLE IF NOT EXISTS `reminder_recipient` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '自增ID',
  `reminder_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '提醒ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '收件人账号ID',
  `mail_enabled` tinyint NOT NULL DEFAULT 1 COMMENT '设置人是否勾选邮件；最终是否发信还看个人偏好',
  `deliver_status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'waiting' COMMENT 'waiting|sent|skipped|failed',
  `skip_reason` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '跳过原因（失权/退空间/对象已删除）',
  `delivered_at` datetime DEFAULT NULL COMMENT '投递完成时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reminder_recipient` (`reminder_id`,`user_id`),
  KEY `idx_reminder_recipient_user` (`user_id`,`deliver_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='定时提醒收件人与投递状态';

SELECT 'reminder' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder';

SELECT 'reminder_recipient' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder_recipient';
