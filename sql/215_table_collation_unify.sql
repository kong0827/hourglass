-- ============================================================================
-- 215_table_collation_unify.sql · 收口未显式指定排序规则的表（2026-12-16）
--
-- 背景：MySQL 8 下 `DEFAULT CHARSET=utf8mb4` 不带 COLLATE 会落到 utf8mb4_0900_ai_ci，
--       与库里其余表的 utf8mb4_unicode_ci 混用后在跨表比较时报
--       ERROR 1267 Illegal mix of collations：
--         - mail_setting / mail_delivery：26 号脚本早期建表未带 COLLATE，
--           app_user.email = mail_delivery.recipient、mail_delivery.reference_id = task.id 报错
--           （52 号脚本已单独修过这两张表，此处统一收口）；
--         - delivery_note / delivery_note_snapshot / delivery_note_share / delivery_note_plan：
--           81 / 134 号脚本建表只写 DEFAULT CHARSET=utf8mb4，同样落到 0900_ai_ci。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/215_table_collation_unify.sql
-- 幂等：可重复执行；已是 utf8mb4_unicode_ci 的表 CONVERT 后无变化；表不存在时跳过。
-- ============================================================================

USE hourglass;

SET @s := (SELECT IF(COUNT(*) > 0,
  'ALTER TABLE `mail_setting` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', 'DO 0')
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mail_setting');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s := (SELECT IF(COUNT(*) > 0,
  'ALTER TABLE `mail_delivery` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', 'DO 0')
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mail_delivery');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s := (SELECT IF(COUNT(*) > 0,
  'ALTER TABLE `delivery_note` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', 'DO 0')
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_note');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s := (SELECT IF(COUNT(*) > 0,
  'ALTER TABLE `delivery_note_snapshot` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', 'DO 0')
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_note_snapshot');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s := (SELECT IF(COUNT(*) > 0,
  'ALTER TABLE `delivery_note_share` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', 'DO 0')
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_note_share');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s := (SELECT IF(COUNT(*) > 0,
  'ALTER TABLE `delivery_note_plan` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', 'DO 0')
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_note_plan');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SELECT TABLE_NAME, TABLE_COLLATION
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('mail_setting', 'mail_delivery', 'delivery_note',
                     'delivery_note_snapshot', 'delivery_note_share', 'delivery_note_plan')
ORDER BY TABLE_NAME;
