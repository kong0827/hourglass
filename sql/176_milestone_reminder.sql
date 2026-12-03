-- ============================================================================
-- 176_milestone_reminder.sql · 里程碑到期提醒（2026-12-03）
--
-- 背景：
--   里程碑到期后此前不会提醒，也不会进入个人待办。按 2026-12-03 拍板：
--   关键里程碑提醒负责人 + 项目负责人；非关键只提醒负责人；
--   首期只开站内；只有人工确认型进入「待我处理」。
--
-- 结构：
--   1) project_milestone 增加 reminder_offsets：提前提醒档位，逗号分隔天数。
--      默认 7,3,1,0；0 表示目标日当天。空串表示不提醒。
--   2) project_milestone_reminder：按 (里程碑, 收件人, 档位, 目标日快照) 去重，
--      保证同一天同一档位只发一次；改期后目标日变化，新日期重新计算。
--      发送失败时服务端会撤回记录，次日补发窗口仍可命中。
--
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/176_milestone_reminder.sql
-- 可重复执行。
-- ============================================================================

USE hourglass;

-- ---------------------------------------------------------------------------
-- 1) 里程碑提醒档位
-- ---------------------------------------------------------------------------
SET @s := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `project_milestone` ADD COLUMN `reminder_offsets` varchar(32) NOT NULL DEFAULT ''7,3,1,0'' COMMENT ''提前提醒档位（天，逗号分隔；0=当天；空=不提醒）'' AFTER `note`',
  'DO 0')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'project_milestone' AND COLUMN_NAME = 'reminder_offsets');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

-- ---------------------------------------------------------------------------
-- 2) 提醒发送去重表
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `project_milestone_reminder` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '自增ID',
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `milestone_id` varchar(32) NOT NULL COMMENT '里程碑ID（project_milestone.id）',
  `user_id` varchar(32) NOT NULL COMMENT '收件人账号ID',
  `slot` varchar(16) NOT NULL COMMENT '提醒档位：T-7/T-3/T-1/T-0/OD1/OD8…',
  `target_date` date NOT NULL COMMENT '发送时的目标日期快照；改期后按新日期重新计算',
  `sent_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发送时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pm_reminder` (`workspace_id`,`milestone_id`,`user_id`,`slot`,`target_date`),
  KEY `idx_pm_reminder_user` (`workspace_id`,`user_id`,`sent_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='里程碑提醒发送去重记录';

SELECT 'project_milestone.reminder_offsets' AS check_item, COUNT(*) AS columns_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'project_milestone' AND COLUMN_NAME = 'reminder_offsets';

SELECT 'project_milestone_reminder' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'project_milestone_reminder';
