-- AI 自主助手：持久化运行、步骤轨迹、分级授权、预算、触发器与显式偏好。
-- 只新增结构，不回填、不推断历史；已有库按编号执行，新空库只跑完整基线。

CREATE TABLE IF NOT EXISTS `ai_agent_run` (
  `id` varchar(32) NOT NULL COMMENT '运行ID，同时作为计划凭据',
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间',
  `user_id` varchar(32) NOT NULL COMMENT '发起账号',
  `parent_run_id` varchar(32) DEFAULT NULL COMMENT '失败改版时的上一版运行',
  `run_key` varchar(64) NOT NULL COMMENT '业务幂等键',
  `title` varchar(120) NOT NULL,
  `summary` varchar(500) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'draft' COMMENT 'draft/queued/running/completed/failed/canceled',
  `version` int NOT NULL DEFAULT '1' COMMENT '计划版本',
  `cancel_requested` tinyint(1) NOT NULL DEFAULT '0' COMMENT '已请求取消，当前单步完成后生效',
  `skip_json` mediumtext COMMENT '本次确认跳过的步骤序号',
  `edits_json` mediumtext COMMENT '本次确认的行内修改',
  `locked_by` varchar(64) DEFAULT NULL COMMENT '执行租约持有者',
  `locked_until` datetime DEFAULT NULL COMMENT '执行租约到期时间',
  `last_error` varchar(500) DEFAULT NULL,
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  `started_at` datetime DEFAULT NULL,
  `finished_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_agent_run_key` (`workspace_id`,`user_id`,`run_key`),
  KEY `idx_ai_agent_run_dispatch` (`status`,`locked_until`,`updated_at`),
  KEY `idx_ai_agent_run_user` (`workspace_id`,`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 助手自主运行与计划';

CREATE TABLE IF NOT EXISTS `ai_agent_step` (
  `id` varchar(32) NOT NULL,
  `run_id` varchar(32) NOT NULL,
  `version` int NOT NULL DEFAULT '1',
  `step_no` int NOT NULL COMMENT '从0开始的步骤序号',
  `action` varchar(32) NOT NULL,
  `label` varchar(200) DEFAULT NULL,
  `step_json` mediumtext NOT NULL COMMENT '服务端规范化后的完整步骤快照',
  `status` varchar(20) NOT NULL DEFAULT 'pending' COMMENT 'pending/running/ok/failed/skipped/canceled',
  `message` varchar(1000) DEFAULT NULL,
  `result_json` mediumtext COMMENT '执行结果',
  `before_json` mediumtext COMMENT '执行前事实快照',
  `after_json` mediumtext COMMENT '执行后事实快照',
  `idempotency_key` varchar(160) NOT NULL COMMENT '确定性业务幂等键',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_agent_step_no` (`run_id`,`version`,`step_no`),
  UNIQUE KEY `uk_ai_agent_step_idem` (`idempotency_key`),
  KEY `idx_ai_agent_step_status` (`run_id`,`version`,`status`),
  CONSTRAINT `fk_ai_agent_step_run` FOREIGN KEY (`run_id`) REFERENCES `ai_agent_run` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 助手计划步骤与执行轨迹';

CREATE TABLE IF NOT EXISTS `ai_agent_policy` (
  `workspace_id` varchar(32) NOT NULL,
  `kill_switch` tinyint(1) NOT NULL DEFAULT '0' COMMENT '空间级紧急停止开关',
  `daily_call_budget` int NOT NULL DEFAULT '100' COMMENT '每日模型调用预算，0表示不限制',
  `daily_token_budget` int NOT NULL DEFAULT '200000' COMMENT '每日token预算，0表示不限制',
  `reserved_calls` int NOT NULL DEFAULT '0' COMMENT '当天在途调用数，完成后结算',
  `reserved_tokens` bigint NOT NULL DEFAULT '0' COMMENT '当天在途调用预留的 token 数',
  `reservation_day` date DEFAULT NULL COMMENT '调用预留计数所属日期',
  `updated_by` varchar(32) DEFAULT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`workspace_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 助手空间级治理策略';

CREATE TABLE IF NOT EXISTS `ai_agent_grant` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `user_id` varchar(32) NOT NULL,
  `action` varchar(32) NOT NULL COMMENT 'create_task/create_demand/demand_action/move_task/update_task/update_demand/add_subtask/add_dependency/add_comment/log_time/query',
  `project_id` varchar(32) NOT NULL DEFAULT '' COMMENT '空串表示全部可见项目',
  `mode` varchar(16) NOT NULL DEFAULT 'confirm' COMMENT 'confirm/auto',
  `enabled` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_agent_grant` (`workspace_id`,`user_id`,`action`,`project_id`),
  KEY `idx_ai_agent_grant_user` (`workspace_id`,`user_id`,`enabled`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 助手分级自主授权';

CREATE TABLE IF NOT EXISTS `ai_agent_trigger` (
  `id` varchar(32) NOT NULL,
  `workspace_id` varchar(32) NOT NULL,
  `owner_user_id` varchar(32) NOT NULL,
  `trigger_key` varchar(64) NOT NULL,
  `name` varchar(120) NOT NULL,
  `trigger_type` varchar(16) NOT NULL COMMENT 'schedule/event',
  `schedule_cron` varchar(64) DEFAULT NULL COMMENT '五段或六段Spring cron',
  `event_type` varchar(64) DEFAULT NULL COMMENT '领域事件类型',
  `prompt` text NOT NULL COMMENT '触发时交给模型的指令',
  `project_id` varchar(32) DEFAULT NULL COMMENT '限定项目，空表示按用户可见范围',
  `enabled` tinyint(1) NOT NULL DEFAULT '1',
  `config_version` int NOT NULL DEFAULT '1' COMMENT '配置版本，编辑或禁用后旧执行者失效',
  `last_run_at` datetime DEFAULT NULL,
  `next_run_at` datetime DEFAULT NULL,
  `last_result` varchar(500) DEFAULT NULL,
  `locked_by` varchar(64) DEFAULT NULL COMMENT '触发器执行租约持有者',
  `locked_until` datetime DEFAULT NULL COMMENT '触发器执行租约到期时间',
  `created_at` datetime NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_agent_trigger_key` (`workspace_id`,`trigger_key`),
  KEY `idx_ai_agent_trigger_due` (`enabled`,`trigger_type`,`next_run_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 助手定时与事件触发器';

CREATE TABLE IF NOT EXISTS `ai_agent_preference` (
  `workspace_id` varchar(32) NOT NULL,
  `user_id` varchar(32) NOT NULL,
  `pref_key` varchar(64) NOT NULL,
  `pref_value` varchar(1000) NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`workspace_id`,`user_id`,`pref_key`),
  KEY `idx_ai_agent_pref_user` (`workspace_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI 助手用户显式偏好';
