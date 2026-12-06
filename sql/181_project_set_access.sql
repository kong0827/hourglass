-- ============================================================================
-- 181_project_set_access.sql · 项目集级成员授权（2026-12-06）
--
-- 背景：项目可见范围只能逐个成员 × 逐个项目配置，项目集下十几个项目要点很多次。
-- 口径：
--   1. 新增 project_set_member：成员 × 项目集 的默认权限（write/test/read/none）。
--      「未设置」不落行，表示继续跟随成员默认口径（all→可参与，assigned→不可见）。
--   2. project_member 增加 origin 标记来源：
--        project = 项目级覆盖（优先级最高）
--        set     = 由项目集授权物化而来（保存时展开到集内项目）
--        seed    = 按项目分配成员的「不可见」种子（不是显式覆盖）
--      项目级覆盖 > 项目集授权 > 成员默认口径。
--   3. 项目集授权在保存 / 项目新建 / 项目换集 / 项目集删除时物化到 project_member，
--      既有可见范围 SQL 无需改动；物化不会覆盖 origin='project' 的行。
--   4. 存量 assigned 成员的 access='none' 行回填为 seed，后续项目集授权可覆盖；
--      存量 write/read/test 行保持 project（视为此前的人工覆盖）。
-- 范围：新增 1 张表、project_member 新增 1 列；首次执行回填数据。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/181_project_set_access.sql
-- 可重复执行：列已存在时跳过建列与回填，不会把后续人工覆盖再次改成 seed。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `project_set_member` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `set_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目集ID（project_set.id）',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '成员账号ID',
  `access` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '项目集默认：write/test/read/none',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`workspace_id`,`set_id`,`user_id`),
  KEY `idx_psm_user` (`workspace_id`,`user_id`),
  CONSTRAINT `fk_psm_set` FOREIGN KEY (`set_id`) REFERENCES `project_set` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目集级成员授权（未设置=跟随成员默认口径）';

-- project_member.origin：只在首次升级时添加并回填，重复执行不重复回填
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'project_member' AND COLUMN_NAME = 'origin'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `project_member` ADD COLUMN `origin` varchar(8) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''project'' COMMENT ''授权来源：project=项目级覆盖 / set=项目集继承 / seed=不可见种子'' AFTER `access`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 首次升级：assigned 成员的 none 行本来就是自动种子，标记出来允许项目集授权覆盖
SET @backfill := IF(@col_exists = 0,
  'UPDATE project_member pm
     JOIN workspace_member m
       ON m.workspace_id = pm.workspace_id AND m.user_id = pm.user_id
      SET pm.origin = ''seed''
    WHERE pm.origin = ''project''
      AND pm.access = ''none''
      AND m.project_access_mode = ''assigned''
      AND m.role = ''member''',
  'SELECT 1');
PREPARE stmt FROM @backfill;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT 'project_set_member' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'project_set_member';

SELECT 'project_member.origin' AS check_item, COUNT(*) AS rows_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'project_member' AND COLUMN_NAME = 'origin';
