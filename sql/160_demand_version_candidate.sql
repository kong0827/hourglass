-- ============================================================================
-- 160_demand_version_candidate.sql · 版本需求候选（2026-12-01）
--
-- 背景：版本「添加需求」只允许已评审通过且未排期的需求，待评审需求无法提前
--       挂到版本上，排期人只能等评审结束再回头找。这里给需求加一列意向版本：
--         demand.candidate_version_id = 该项目内某个未发布版本
-- 口径：候选只是「打算放进这个版本」，不改主状态、不计入已排需求、不参与发布
--       检查与交付统计；评审通过并正式排期后（status=plan）清空，需求关闭时
--       也清空。已排期需求换版本仍走调期（原因必填），不写这一列。
-- 范围：只给 demand 加一列与一个索引，不新增表。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/160_demand_version_candidate.sql
-- 可重复执行：列 / 索引已存在时跳过。
-- ============================================================================

USE hourglass;

-- demand.candidate_version_id
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'candidate_version_id'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `demand` ADD COLUMN `candidate_version_id` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT ''版本候选：待评审需求被列入的意向版本（project_version.id）；评审通过并正式排期后清空'' AFTER `version_name`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- idx_demand_candidate
SET @idx_exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND INDEX_NAME = 'idx_demand_candidate'
);
SET @ddl := IF(@idx_exists = 0,
  'ALTER TABLE `demand` ADD KEY `idx_demand_candidate` (`workspace_id`,`candidate_version_id`)',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'demand.candidate_version_id' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND COLUMN_NAME = 'candidate_version_id'
UNION ALL
SELECT 'demand.idx_demand_candidate', COUNT(*) FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'demand' AND INDEX_NAME = 'idx_demand_candidate';
