-- ============================================================================
-- 152_doc_share_hardening.sql · 文档只读分享补强（2026-11-30）
--
-- 在原有「有效期 / 允许复制与打印」之上补充：
--   password_hash   访问密码（BCrypt，可空；空=免密）
--   watermark_text  公开页与打印水印文字（可空；空=无水印）
--   max_visits      访问次数上限（可空；空=不限）
--   visit_count     已打开次数（默认 0；重新生成链接时归零）
-- 另建访问明细表 req_doc_share_visit，记录每次打开 / 密码通过 / 密码失败，
-- 用于次数统计与短密码暴力枚举的失败锁定。
--
-- 口径与 119_delivery_share_hardening.sql（交付说明分享）保持一致；文档公开页本身
-- 不提供原文件下载，「禁止下载」等价于「禁止打印 / 另存 / 整页复制」，仍由 allow_copy 控制。
--
-- 执行：mysql -u hourglass -p --default-character-set=utf8mb4 hourglass < sql/152_doc_share_hardening.sql
-- 可重复执行；只加列与建表，不改存量数据；执行后 109 → 110 张表。
-- ============================================================================

USE hourglass;

SET @s := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `req_doc_share` ADD COLUMN `password_hash` varchar(100) NULL COMMENT ''访问密码（BCrypt）；空=免密'' AFTER `allow_copy`',
  'DO 0')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_share' AND COLUMN_NAME = 'password_hash');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `req_doc_share` ADD COLUMN `watermark_text` varchar(100) NULL COMMENT ''公开页与打印水印；空=无水印'' AFTER `password_hash`',
  'DO 0')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_share' AND COLUMN_NAME = 'watermark_text');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `req_doc_share` ADD COLUMN `max_visits` int NULL COMMENT ''访问次数上限；空=不限'' AFTER `watermark_text`',
  'DO 0')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_share' AND COLUMN_NAME = 'max_visits');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `req_doc_share` ADD COLUMN `visit_count` int NOT NULL DEFAULT 0 COMMENT ''已打开次数（含密码通过）'' AFTER `max_visits`',
  'DO 0')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_share' AND COLUMN_NAME = 'visit_count');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

CREATE TABLE IF NOT EXISTS `req_doc_share_visit` (
  `id` varchar(32) NOT NULL COMMENT '访问记录ID',
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间',
  `doc_id` varchar(32) NOT NULL COMMENT '文档ID（requirement_doc.id）',
  `share_token` varchar(32) NOT NULL COMMENT '分享令牌',
  `action` varchar(16) NOT NULL DEFAULT 'view' COMMENT 'view=打开 unlock=密码通过 unlock_fail=密码错误',
  `ip` varchar(64) DEFAULT NULL,
  `user_agent` varchar(255) DEFAULT NULL,
  `referer` varchar(255) DEFAULT NULL,
  `domain` varchar(100) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_rdsv_doc` (`workspace_id`, `doc_id`, `created_at`),
  KEY `idx_rdsv_token` (`share_token`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档只读分享访问明细';
