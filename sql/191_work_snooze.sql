-- ============================================================================
-- 191_work_snooze.sql · 「我的工作」一键稍后（2026-12-09）
--
-- 背景：待办里有些事今天确实做不了，但删掉又不甘心、留着手又痒。稍后是
--       「现在别烦我，到点再回到视野」：从待我处理队列里消失，到点自动回来，
--       默认不额外发通知；与「设为提醒」共用同一套时间选择，但两者互不替代。
-- 结构：
--   work_snooze 按 (空间, 账号, 对象类型, 对象ID) 唯一，重复稍后只更新到期时间。
--   object_type：task | demand | test_plan | milestone。
--   object_title / project_name 存快照：对象删除后「已稍后」面板仍能说明是哪条。
--   到期判定直接比较 snooze_until > NOW()，不设扫描任务：
--   列表查询自动把已到期条目放回，过期行在本人下次读取时顺手清理。
-- 范围：新增 1 张表，不改业务表结构；只影响本人队列，不改对象状态与通知。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/191_work_snooze.sql
-- 可重复执行：表已存在时跳过；只建表，不回填。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `work_snooze` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '稍后记录ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象归属空间ID',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '稍后的账号ID',
  `object_type` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象类型：task|demand|test_plan|milestone',
  `object_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象ID',
  `object_title` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '对象标题快照',
  `project_name` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '项目名快照；跨空间任务用于提示归属',
  `snooze_until` datetime NOT NULL COMMENT '稍后到何时（到点自动回到待我处理）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_work_snooze` (`workspace_id`,`user_id`,`object_type`,`object_id`),
  KEY `idx_work_snooze_user` (`user_id`,`snooze_until`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='我的工作：按人一键稍后的待办';

SELECT 'work_snooze' AS check_item, COUNT(*) AS tables_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'work_snooze';
