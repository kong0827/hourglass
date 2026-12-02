-- ============================================================================
-- 169_ai_enabled_default.sql · AI 设置默认启用（2026-12-02）
--
-- 背景：「我的 → AI 设置」的「启用 AI」由 sql/12 建列时是 DEFAULT 0，新账号注册后
--       AI 能力默认不可用，需要每人自己勾选。本次改为默认启用：
--       1) 列默认值改为 1，之后新建账号自动启用；
--       2) 存量账号统一置 ai_enabled = 1。
--
-- 影响：该开关只决定是否发起 AI 请求，不改「使用来源」（ai_prefer，NULL=团队优先）
--       和已保存的个人 Key；团队 AI 未配置时仍走现有报错路径，不会静默换来源。
--       注意：原先主动关闭 AI 的账号也会被重新打开，本脚本不做区分。如需保留
--       各人的原选择，执行前先备份：
--       CREATE TABLE app_user_ai_enabled_bak_20261202 AS
--         SELECT id, ai_enabled FROM app_user;
--
-- 回滚：UPDATE app_user SET ai_enabled = 0;   -- 慎用：会把所有人的开关一起关掉
--       ALTER TABLE app_user MODIFY COLUMN ai_enabled TINYINT(1) NOT NULL DEFAULT 0
--         COMMENT '是否启用个人 AI（关闭时不发任何请求）';
--
-- 设计原则：纯增量、幂等、可重复执行。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/169_ai_enabled_default.sql
-- ============================================================================

USE hourglass;

-- 1. 新账号默认启用：默认值已是 1 时跳过
SET @cur := (SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_user'
               AND COLUMN_NAME = 'ai_enabled');
SET @s := IF(@cur IS NULL OR @cur <> '1',
  'ALTER TABLE app_user MODIFY COLUMN ai_enabled TINYINT(1) NOT NULL DEFAULT 1
     COMMENT ''是否启用个人 AI（关闭时不发任何请求）''',
  'DO 0');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

-- 2. 存量账号统一启用；不改 updated_at，避免把设置迁移误记成用户活跃时间
UPDATE app_user SET ai_enabled = 1 WHERE ai_enabled = 0;

-- ---------------------------------------------------------------------------
-- 自检：默认值应为 1，剩余未启用数应为 0
-- ---------------------------------------------------------------------------
SELECT COLUMN_DEFAULT AS ai_enabled_default
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_user'
  AND COLUMN_NAME = 'ai_enabled';

SELECT COUNT(*) AS still_disabled FROM app_user WHERE ai_enabled = 0;
