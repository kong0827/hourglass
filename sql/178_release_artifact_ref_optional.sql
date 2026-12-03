-- ============================================================================
-- 178_release_artifact_ref_optional.sql · 发布记录制品标识改为选填（2026-12-03）
--
-- 背景：没有 CI / 制品库或临时补录时，记录人拿不到可识别的制品名，
--       强制填写会让真实发布事实无法登记；同一版本更换制品改为预检提示，
--       由记录人确认，而不是数据库层直接拒绝。
-- 范围：仅放宽 version_release.artifact_ref 的 NOT NULL；不改字段长度、
--       不回填、不改历史记录值，也不改变发布判重与回滚 / 重部署的产物比较语义。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/178_release_artifact_ref_optional.sql
-- 可重复执行：当前列已允许 NULL 时跳过。
-- ============================================================================

USE hourglass;

DROP PROCEDURE IF EXISTS hg_release_artifact_ref_optional;
DELIMITER $$
CREATE PROCEDURE hg_release_artifact_ref_optional()
BEGIN
  DECLARE nullable_flag VARCHAR(3) DEFAULT NULL;
  SELECT IS_NULLABLE INTO nullable_flag
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'version_release'
     AND column_name = 'artifact_ref';
  IF nullable_flag = 'NO' THEN
    ALTER TABLE `version_release`
      MODIFY `artifact_ref` VARCHAR(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL;
  END IF;
END$$
DELIMITER ;

CALL hg_release_artifact_ref_optional();
DROP PROCEDURE hg_release_artifact_ref_optional;
