-- ============================================================================
-- 196_test_bug_link.sql · 导入缺陷的测试上下文关联（2026-12-11）
--
-- 背景：缺陷导入此前只能落到一个项目，无法说明「这条缺陷是在哪个计划、哪条用例上发现的」；
--       按版本执行用例后，测试报告与缺陷反查都只认执行流水转出的缺陷，导入缺陷成了孤岛。
-- 口径：导入缺陷可以带「关联用例 / 测试计划」，版本则写 task.found_version_id；
--       这里只补追溯关系，不伪造执行流水，轮次与待复测仍以真实执行为准。
--       用例/计划删除时由外键级联；工作项彻底删除或空间清空由 TaskCascade 显式清理。
-- 范围：新建 1 张表，不改 task / test_case / test_plan 结构。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/196_test_bug_link.sql
-- 可重复执行。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `test_bug_link` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '关联ID',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `req_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '缺陷所属项目ID（requirement.id）',
  `bug_task_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '缺陷工作项ID（task.id）',
  `case_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联用例ID（test_case.id），空=只关联计划或只带版本',
  `plan_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '关联测试计划ID（test_plan.id），空=未关联计划',
  `created_by_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '导入人账号ID',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '关联时间',
  PRIMARY KEY (`id`),
  KEY `idx_tbl_bug` (`workspace_id`,`bug_task_id`),
  KEY `idx_tbl_case` (`workspace_id`,`case_id`),
  KEY `idx_tbl_plan` (`workspace_id`,`plan_id`),
  CONSTRAINT `fk_tbl_case` FOREIGN KEY (`case_id`) REFERENCES `test_case` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tbl_plan` FOREIGN KEY (`plan_id`) REFERENCES `test_plan` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='导入缺陷 ↔ 测试用例/测试计划追溯关联';

SELECT 'test_bug_link' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'test_bug_link';
