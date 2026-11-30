-- ============================================================================
-- 149_workspace_bug_close_access_scope.sql · 缺陷关闭改为空间可配置（2026-11-30）
--
-- 背景：缺陷（task.item_type='bug'）移到「已完成」原先只要求对该项目可写，
--       普通项目成员也能自行关闭缺陷。缺陷关闭应当由测试人员或管理者完成，
--       但不同团队对「测试人员」的口径不同，这里把口径做成空间级多选配置。
-- 取值：逗号分隔的身份集合，可选 owner / admin / project_test
--       · owner         空间主
--       · admin         管理员
--       · project_test  对该项目有测试或写权限的成员（已包含空间主、管理员）
--       默认 'owner,admin,project_test'，即空间主、管理员、项目测试人员可关闭缺陷。
-- 范围：只新增一列并给默认值，不回填业务数据；查看者永远无权。
--       只影响「把缺陷移到已完成」；取消完成、取消工作项、改其他列、编辑其他字段
--       仍按项目写权限，不读这一列。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/149_workspace_bug_close_access_scope.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

DROP PROCEDURE IF EXISTS hg_workspace_bug_close_access_scope;
DELIMITER $$
CREATE PROCEDURE hg_workspace_bug_close_access_scope()
BEGIN
  DECLARE col_count INT DEFAULT 0;
  SELECT COUNT(*) INTO col_count
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'workspace'
     AND column_name = 'bug_close_access_scope';
  IF col_count = 0 THEN
    ALTER TABLE `workspace`
      ADD COLUMN `bug_close_access_scope` VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
        NOT NULL DEFAULT 'owner,admin,project_test'
        COMMENT '可把缺陷（item_type=bug）移到已完成的身份：owner,admin,project_test'
        AFTER `publication_access_scope`;
  END IF;
END$$
DELIMITER ;

CALL hg_workspace_bug_close_access_scope();
DROP PROCEDURE hg_workspace_bug_close_access_scope;
