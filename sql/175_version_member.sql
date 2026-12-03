-- ============================================================================
-- 175_version_member.sql · 版本相关人员手动名单（2026-12-03）
--
-- 背景：版本页的「参与成员」原先由前端从已绑定工作项的负责人文本去重推导，
--       只能看不能管；测试收件人等关心版本的人也不在名单里，发布/逾期提醒
--       无法覆盖到他们。
-- 口径：本表只存「手动加入」的人；负责人、测试收件人仍由业务数据实时派生，
--       不落库、不冗余，避免两处名单不一致。
--       手动名单限本空间成员，加入时校验其对该版本所属项目可见；
--       成员退出空间时由服务端清理（同 task_watch / demand_watch 口径）。
-- 范围：新建 1 张表，不改 project_version 结构。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/175_version_member.sql
-- 可重复执行。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `version_member` (
  `version_id` varchar(32) NOT NULL COMMENT '版本ID（project_version.id）',
  `user_id` varchar(32) NOT NULL COMMENT '成员账号ID',
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `added_by` varchar(32) DEFAULT NULL COMMENT '加入操作人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入时间',
  PRIMARY KEY (`version_id`,`user_id`),
  KEY `idx_vm_workspace_user` (`workspace_id`,`user_id`),
  KEY `idx_vm_version` (`version_id`,`created_at`),
  CONSTRAINT `fk_vm_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本相关人员手动名单（负责人/测试人仍实时派生）';

SELECT 'version_member' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'version_member';
