-- ============================================================================
-- 167_app_notification_ref_kind_widen.sql · 通知关联对象类型放宽到 32 字符（2026-12-02）
--
-- 背景：版本提测通知写入 ref_kind='version_test_submission'（23 字符），
--       而 app_notification.ref_kind 仍是 varchar(20)，严格模式下报
--       Data too long for column 'ref_kind'，站内通知写入被静默丢弃（邮件正常发出）。
-- 范围：仅放宽 app_notification.ref_kind 长度；不改写入值、不改判定规则、不回填数据。
--       索引 idx_user_ref (user_id, ref_kind, ref_id) 随列宽自动重建，长度预算仍在 InnoDB 限制内。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/167_app_notification_ref_kind_widen.sql
-- 可重复执行：当前长度已不小于 32 时跳过。执行后表数量不变。
-- ============================================================================

USE hourglass;

DROP PROCEDURE IF EXISTS hg_app_notification_ref_kind_len;
DELIMITER $$
CREATE PROCEDURE hg_app_notification_ref_kind_len()
BEGIN
  DECLARE current_len BIGINT DEFAULT NULL;
  SELECT CHARACTER_MAXIMUM_LENGTH INTO current_len
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'app_notification'
     AND column_name = 'ref_kind';
  IF current_len IS NOT NULL AND current_len < 32 THEN
    ALTER TABLE `app_notification`
      MODIFY COLUMN `ref_kind` VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
        DEFAULT NULL COMMENT '关联对象类型：demand/doc/branch/version/project/workspace/release_plan/version_test_submission';
  END IF;
END$$
DELIMITER ;

CALL hg_app_notification_ref_kind_len();
DROP PROCEDURE hg_app_notification_ref_kind_len;
