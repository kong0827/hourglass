-- ============================================================================
-- 174_project_repo_shared.sql · 同一项目集内多项目共用 Git 仓库（2026-12-03）
--
-- 背景：一个项目集下的多个项目常共用同一 GitLab 仓库。原模型 project_repo.req_id
--       单项目归属 + uk_ws_repo 唯一键，只能绑一次，第二个项目无法关联。
-- 口径：仓库绑定仍是一条（一次同步）；新增关联表记录「这个仓库服务于哪些项目」。
--       project_repo.req_id 保留为「主项目」：新建同步分支的默认归属、列表主项目展示。
--       关联项目必须同属一个项目集（无项目集的项目只能单选），由服务端校验。
-- 范围：只增表 + 存量回填，不改 project_repo 结构与唯一键，不删除任何分支。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/174_project_repo_shared.sql
-- 可重复执行。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `project_repo_project` (
  `repo_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '仓库绑定ID（project_repo.id）',
  `project_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联项目ID（requirement.id）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关联时间',
  PRIMARY KEY (`repo_id`,`project_id`),
  KEY `idx_prp_workspace_project` (`workspace_id`,`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='仓库关联项目（同项目集内共用一次 Git 同步）';

-- 存量：每个仓库按其原所属项目补一条关联，保证升级后可见性与权限口径不变。
INSERT INTO `project_repo_project` (`repo_id`, `project_id`, `workspace_id`, `created_at`)
SELECT r.`id`, r.`req_id`, r.`workspace_id`, r.`created_at`
FROM `project_repo` r
WHERE NOT EXISTS (
  SELECT 1 FROM `project_repo_project` p
  WHERE p.`repo_id` = r.`id` AND p.`project_id` = r.`req_id`
);

SELECT 'project_repo_project' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'project_repo_project'
UNION ALL
SELECT 'repo_without_link', COUNT(*)
FROM `project_repo` r
WHERE NOT EXISTS (SELECT 1 FROM `project_repo_project` p WHERE p.`repo_id` = r.`id`);
