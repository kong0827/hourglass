-- ============================================================================
-- 172_ai_domain_setting.sql · 团队 AI 能力域开关与授权档位
-- 只建表，不回填；表数 126 → 127。
--   ai_domain_setting  按空间记录 4 个能力域（草稿 / 成文 / 归因 / 治理）
--                      的开关与授权档位（只建议 / 确认执行）。
-- 没有记录即视为「开启 + 确认执行」，和既有行为完全一致；首次保存才落行。
-- 能力域只影响团队共享的 AI 面板，不改变个人 AI 配置与助手自身限流。
-- ============================================================================

CREATE TABLE IF NOT EXISTS `ai_domain_setting` (
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '空间ID',
  `domain` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'draft / compose / attribution / governance',
  `enabled` tinyint(1) NOT NULL DEFAULT '1' COMMENT '能力域是否开启；关闭后该域所有能力不可用',
  `tier` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'confirm' COMMENT 'suggest=只建议（只出草稿不写入） / confirm=确认执行',
  `updated_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近修改人用户ID',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近修改时间',
  PRIMARY KEY (`workspace_id`,`domain`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='团队 AI 能力域开关与授权档位';
