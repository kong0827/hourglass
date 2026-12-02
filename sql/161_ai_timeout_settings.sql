-- ============================================================================
-- 161_ai_timeout_settings.sql · 团队 AI 出站超时可在设置页配置（2026-12-01）
--
-- 背景：AI 出站超时此前只能改环境变量 AI_CONNECT_TIMEOUT_MS / AI_READ_TIMEOUT_MS /
--       AI_STREAM_TIMEOUT_MS 再重启。这里把三项超时落库，平台管理员可在
--       「设置→通知与集成→团队 AI」里直接改，保存后即时生效，无需重启。
-- 口径：列可空；NULL 表示沿用环境变量默认值（应用读取时回退）。
--       仅 platform 行（scope=platform, scope_id=0）生效；单位毫秒。
-- 范围：只给 ai_shared_setting 加三列，不新增表（基线表数仍为 119）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/161_ai_timeout_settings.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

-- ai_shared_setting.connect_timeout_ms
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_shared_setting' AND COLUMN_NAME = 'connect_timeout_ms'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `ai_shared_setting` ADD COLUMN `connect_timeout_ms` int DEFAULT NULL COMMENT ''AI 连接超时（毫秒），NULL=沿用环境变量默认'' AFTER `allow_personal`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ai_shared_setting.read_timeout_ms
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_shared_setting' AND COLUMN_NAME = 'read_timeout_ms'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `ai_shared_setting` ADD COLUMN `read_timeout_ms` int DEFAULT NULL COMMENT ''AI 回答/读取超时（毫秒），NULL=沿用环境变量默认'' AFTER `connect_timeout_ms`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ai_shared_setting.stream_timeout_ms
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_shared_setting' AND COLUMN_NAME = 'stream_timeout_ms'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `ai_shared_setting` ADD COLUMN `stream_timeout_ms` int DEFAULT NULL COMMENT ''AI 流式回答超时（毫秒），NULL=沿用环境变量默认'' AFTER `read_timeout_ms`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'ai_shared_setting.connect_timeout_ms' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_shared_setting' AND COLUMN_NAME = 'connect_timeout_ms'
UNION ALL
SELECT 'ai_shared_setting.read_timeout_ms', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_shared_setting' AND COLUMN_NAME = 'read_timeout_ms'
UNION ALL
SELECT 'ai_shared_setting.stream_timeout_ms', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_shared_setting' AND COLUMN_NAME = 'stream_timeout_ms';
