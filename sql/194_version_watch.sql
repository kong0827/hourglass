-- ============================================================================
-- 194_version_watch.sql · 版本关注人（2026-12-11）
--
-- 背景：版本详情只有「提醒」（一次性对象提醒）与「相关人员」（负责人/测试人/
--       手动名单），普通成员没有持续关注一个版本的入口，也无法在「我的工作 →
--       我关注的」里看到版本。
-- 口径：关注人独立于「相关人员」：不写入 version_member，也不参与
--       selectRelatedUserIds 的并集；通知在发送时与相关人合并去重，避免同一人
--       因两种关系收到两遍。关注属个人行为，加入/退出都只影响自己。
-- 清理：版本删除由外键级联；成员退出空间、账号删除由服务端清理。
-- 范围：新建 1 张表，不改 project_version / version_member 结构。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/194_version_watch.sql
-- 可重复执行。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `version_watch` (
  `version_id` varchar(32) NOT NULL COMMENT '版本ID（project_version.id）',
  `user_id` varchar(32) NOT NULL COMMENT '关注人账号ID',
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `added_by` varchar(32) DEFAULT NULL COMMENT '关注操作人账号ID（自关注时为自己）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关注时间',
  PRIMARY KEY (`version_id`,`user_id`),
  KEY `idx_vw_workspace_user` (`workspace_id`,`user_id`),
  KEY `idx_vw_version` (`version_id`,`created_at`),
  CONSTRAINT `fk_vw_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本关注人（独立于相关人员，通知时合并去重）';

SELECT 'version_watch' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'version_watch';
