-- ============================================================================
-- 222_demand_lead.sql · 业务线索池与注册申请（2026-12-18）
--
-- 背景：业务方（销售 / 客服 / 实施 / 内部）常在需求池之外零散地提问题、提诉求；
--       直接进需求池要求选项目、填验收标准，门槛高、也难查重。现在加一层轻量收件层
--       「线索池」：先收到线索，由产品在「待梳理」里查重、合并、转需求或不采纳，
--       转出的需求与需求池同一套编号与详情页，并双向可跳转。
-- 表：
--   demand_lead       线索：title / description / scene / 来源与客户 / 提交人（可匿名，
--                     可带邮箱）/ 状态（triage 待梳理 | converted 已转需求 | merged 已合并
--                     | rejected 不采纳）/ linked_demand_id / merged_into_id / 不采纳原因；
--                     lead_no 为空间内自增号（number_seq kind = lead），展示为 XS-001
--   demand_lead_log   线索处理记录：create / convert / merge / reject，含操作者与摘要
--   lead_registration 未注册业务方的账号注册申请：pending / approved / rejected，
--                     审批通过后生成账号与初始密码并邮件回告（mail_sent 记录投递结果）
-- 范围：新增 3 张表，不回填；表数由 161 增至 164。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/222_demand_lead.sql
-- 可重复执行：表已存在时跳过。
-- 先执行 221 再执行 222，然后启动新 jar。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `demand_lead` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '线索ID（L + 随机串）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `lead_no` int NOT NULL COMMENT '空间内线索序号：展示为 XS-001（number_seq kind = lead）',
  `title` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '线索标题（业务方原话）',
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '补充说明',
  `scene` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '使用场景',
  `source_type` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '内部' COMMENT '来源：销售 / 客服 / 实施 / 内部',
  `source_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '来源人',
  `customer` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '客户 / 提出方',
  `submitter_user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交人账号ID（匿名提交为空，审批通过后按邮箱回填）',
  `submitter_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '提交人显示名',
  `submitter_email` varchar(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交人邮箱（匿名提交用于回告）',
  `submitter_role` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '提交人角色 / 岗位',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'triage' COMMENT '状态：triage 待梳理 / converted 已转需求 / merged 已合并 / rejected 不采纳',
  `linked_demand_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '转出或关联到的需求ID',
  `merged_into_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '被合并到的目标线索ID',
  `reject_reason` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '不采纳原因分类',
  `reject_note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '不采纳说明',
  `created_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '记录人账号ID（匿名提交为空）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_demand_lead_no` (`workspace_id`,`lead_no`),
  KEY `idx_lead_ws_status` (`workspace_id`,`status`,`created_at`),
  KEY `idx_lead_ws_created` (`workspace_id`,`created_at`),
  KEY `idx_lead_submitter` (`workspace_id`,`submitter_user_id`),
  KEY `idx_lead_demand` (`workspace_id`,`linked_demand_id`),
  KEY `idx_lead_email` (`workspace_id`,`submitter_email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='业务线索池（需求池前的轻量收件层）';

CREATE TABLE IF NOT EXISTS `demand_lead_log` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT COMMENT '主键',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '归属空间ID',
  `lead_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '线索ID',
  `action` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '动作：create / convert / merge / reject',
  `actor_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '操作者账号ID（匿名提交为空）',
  `actor_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '操作者显示名',
  `detail` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '' COMMENT '处理摘要',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (`id`),
  KEY `idx_lead_log_lead` (`workspace_id`,`lead_id`,`id`),
  KEY `idx_lead_log_time` (`workspace_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='线索处理记录';

CREATE TABLE IF NOT EXISTS `lead_registration` (
  `id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申请ID（R + 随机串）',
  `workspace_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申请加入的空间ID',
  `name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申请人姓名',
  `email` varchar(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '申请邮箱（审批结果与账号信息发往此邮箱）',
  `note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '申请说明（公司 / 岗位 / 来意）',
  `lead_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '随线索提交时的线索ID',
  `status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending' COMMENT '状态：pending 待审批 / approved 已通过 / rejected 已拒绝',
  `user_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '通过后创建的账号ID（或命中的已有账号ID）',
  `username` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '通过后生成的登录名',
  `handled_by` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '审批人账号ID',
  `handled_by_name` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '审批人显示名',
  `handled_at` datetime DEFAULT NULL COMMENT '审批时间',
  `handle_note` varchar(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '审批说明（拒绝原因等）',
  `mail_sent` tinyint(1) NOT NULL DEFAULT 0 COMMENT '账号信息邮件是否已入队：1=已发（或已由邮件系统接收）',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '申请时间',
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_lead_reg_ws_status` (`workspace_id`,`status`,`created_at`),
  KEY `idx_lead_reg_email` (`workspace_id`,`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='业务方账号注册申请（线索收集页匿名提交）';

SELECT 'demand_lead' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand_lead';

SELECT 'demand_lead_log' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand_lead_log';

SELECT 'lead_registration' AS check_item, COUNT(*) AS rows_present
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lead_registration';
