-- ============================================================================
-- 166_app_user_email_unique.sql · 账号邮箱唯一索引（2026-12-02）
-- 邮箱可作登录标识（登录名查不到时按邮箱取账号），此前只有服务层查重，
-- 并发注册/改邮箱仍可能写入重复值，导致邮箱登录静默命中最早注册的账号。
-- 补数据库级唯一索引兜底；NULL/空串不参与唯一约束（MySQL 唯一索引允许多个 NULL，
-- 空串在写入口已归一为 NULL）。
--
-- MySQL 8；幂等，可被 deploy.sh --sql-all 重复执行。表数量不变。
-- 若存量库已有重复邮箱，本脚本会显式报错并列出重复值，需人工确认后清理再重跑。
-- ============================================================================

USE hourglass;

-- 存量重复检查：有重复则 SIGNAL 报错，不静默改数据
SET @dup := (SELECT GROUP_CONCAT(CONCAT(email, ' x', c) SEPARATOR '; ')
             FROM (SELECT email, COUNT(*) c FROM app_user
                   WHERE email IS NOT NULL GROUP BY email HAVING c > 1) d);
SET @s := IF(@dup IS NULL, 'DO 0',
  CONCAT('SIGNAL SQLSTATE ''45000'' SET MESSAGE_TEXT = ''app_user 存在重复邮箱，请先人工清理：', @dup, ''''));
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @x := (SELECT COUNT(*) FROM information_schema.STATISTICS
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_user' AND INDEX_NAME = 'uk_email');
SET @s := IF(@x = 0,
  'ALTER TABLE app_user ADD UNIQUE KEY uk_email (email)',
  'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;