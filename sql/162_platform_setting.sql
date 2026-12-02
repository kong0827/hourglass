-- ============================================================================
-- 162_platform_setting.sql · 平台运行参数可在设置页配置（2026-12-01）
--
-- 背景：出站超时（推送 / 企微 / Git）、公开分享默认天数、对外 API 令牌默认有效期与
--       读写限流、五类数据保留天数此前只能改环境变量再重启。这里统一落一张键值表，
--       平台管理员在「设置→平台→运行与限制」里改，保存即生效（15 秒内全量刷新）。
-- 口径：只存平台级（全进程）参数；环境变量仍是默认值，表里没写的键回退到环境变量。
--       值是字符串，按 key 约定的单位解析（毫秒 / 天 / 次每分钟）。
-- 范围：新增 platform_setting 一张表，基线 119 → 120 表。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/162_platform_setting.sql
-- 可重复执行：表已存在时跳过；不清空既有值。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `platform_setting` (
  `setting_key` varchar(64) NOT NULL COMMENT '参数键，如 notify.connect-timeout-ms',
  `setting_value` varchar(255) NOT NULL COMMENT '参数值（字符串），按 key 约定解析',
  `updated_by` varchar(64) DEFAULT NULL COMMENT '最近修改人显示名',
  `updated_at` datetime DEFAULT NULL COMMENT '最近修改时间',
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='平台级运行参数（覆盖环境变量默认值）';

SELECT 'platform_setting' AS check_item, COUNT(*) AS present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'platform_setting';
