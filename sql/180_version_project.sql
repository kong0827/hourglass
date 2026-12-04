-- ============================================================================
-- 180_version_project.sql · 版本覆盖项目（项目集级版本，2026-12-04）
--
-- 背景：一个产品版本通常由项目集下的多个项目共同交付，按项目逐个建版本
--       再拼发布计划过于繁琐，也看不出「这一版整体是否就绪」。
-- 口径：版本仍归属一个项目（project_version.req_id，通常是主项目或拆分容器），
--       本表声明该版本覆盖哪些参与项目；工作项、需求、测试与发布统计按覆盖
--       项目汇总。没有覆盖行的存量版本按「只覆盖自身 req_id」解释，行为不变。
--       覆盖范围在版本首次成功正式发布后冻结，不再接受调整。
-- 范围：新建 1 张表，不改 project_version 结构。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/180_version_project.sql
-- 可重复执行。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `version_project` (
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `version_id` varchar(32) NOT NULL COMMENT '版本ID（project_version.id）',
  `project_id` varchar(32) NOT NULL COMMENT '参与项目ID（requirement.id）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入覆盖范围时间',
  PRIMARY KEY (`workspace_id`,`version_id`,`project_id`),
  KEY `idx_vp_project` (`workspace_id`,`project_id`),
  CONSTRAINT `fk_vp_version` FOREIGN KEY (`version_id`) REFERENCES `project_version` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vp_project` FOREIGN KEY (`project_id`) REFERENCES `requirement` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='版本覆盖项目（空=仅覆盖版本自身所属项目）';

-- 单次发布记录实际覆盖的项目：集级版本部分发布时只落选中的项目；
-- 项目「已发布」状态由本表 + 成功生产部署记录派生，不改 project_version 主状态。
CREATE TABLE IF NOT EXISTS `version_release_project` (
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `release_id` varchar(32) NOT NULL COMMENT '发布记录ID（version_release.id）',
  `version_id` varchar(32) NOT NULL COMMENT '版本ID（冗余，便于按版本汇总）',
  `project_id` varchar(32) NOT NULL COMMENT '本次实际发布的项目ID（requirement.id）',
  PRIMARY KEY (`workspace_id`,`release_id`,`project_id`),
  KEY `idx_vrp_version` (`workspace_id`,`version_id`,`project_id`),
  CONSTRAINT `fk_vrp_release` FOREIGN KEY (`release_id`,`workspace_id`) REFERENCES `version_release` (`id`,`workspace_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vrp_project` FOREIGN KEY (`project_id`) REFERENCES `requirement` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布记录实际覆盖项目';

SELECT 'version_project' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('version_project', 'version_release_project')
GROUP BY TABLE_NAME;
