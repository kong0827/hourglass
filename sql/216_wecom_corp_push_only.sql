-- ============================================================================
-- 216_wecom_corp_push_only.sql · 企业微信企业支持仅消息推送模式（2026-12-16）
--
-- 背景：没有企微免登需求（或暂时拿不到该企业可信域名）时，企业登记仍被
--       「回调根地址」必填卡住，无法只接收应用消息推送。
-- 范围：放宽 wecom_corp.callback_base_url 为可空；为空即「仅消息推送」——
--       不开免登、自助绑定与入口短链，成员由管理员录入企微 UserID；
--       消息卡片链接回退全局站点地址（SITE_BASE_URL / MAIL_BASE_URL），
--       两者都为空时只发不含链接的文本消息。
--       不改字段长度、不回填存量企业（原回调根地址保持不变）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/216_wecom_corp_push_only.sql
-- 可重复执行：当前列已允许 NULL 时跳过。
-- ============================================================================

USE hourglass;

DROP PROCEDURE IF EXISTS hg_wecom_corp_callback_optional;
DELIMITER $$
CREATE PROCEDURE hg_wecom_corp_callback_optional()
BEGIN
  DECLARE nullable_flag VARCHAR(3) DEFAULT NULL;
  SELECT IS_NULLABLE INTO nullable_flag
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'wecom_corp'
     AND column_name = 'callback_base_url';
  IF nullable_flag = 'NO' THEN
    ALTER TABLE `wecom_corp`
      MODIFY `callback_base_url` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL
      COMMENT '该企业可信域名下的沙漏根地址，如 https://pm.corp.com/hourglass；为空表示仅消息推送（不开免登、自助绑定与入口短链）';
  END IF;
END$$
DELIMITER ;

CALL hg_wecom_corp_callback_optional();
DROP PROCEDURE hg_wecom_corp_callback_optional;

SELECT 'wecom_corp.callback_base_url' AS check_item, IS_NULLABLE AS is_nullable
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'wecom_corp'
  AND column_name = 'callback_base_url';
