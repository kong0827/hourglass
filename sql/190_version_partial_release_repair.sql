-- ============================================================================
-- 190_version_partial_release_repair.sql · 版本收口改为「按覆盖范围全量交付」+ 计划自动排期追踪（2026-12-09）
--
-- 背景：此前任一正式生产发布成功就把版本标记为「已发布」并冻结内容，项目集版本只发布
--       部分覆盖项目时，剩余项目再也无法补发。现口径改为：
--         已发布 ⇔ 覆盖范围内每个项目都有一条仍生效的正式生产发布条目（回滚撤销的不算）。
-- 变更：
--   1) 新建 version_release_plan_auto_demand：记录计划就绪时自动排期的需求，
--      计划取消 / 删除 / 重开时只回退仍指向原版本、状态仍为「已排期」的需求。
--   2) 修数据：把历史「部分发布」但覆盖不全的版本退回进行中（清空发布日），
--      这些版本重新可编辑、可补发；覆盖全的版本保持已发布。
--   3) 修数据：把已完成但计划内版本不再全量交付的发布计划重开为「就绪」。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/190_version_partial_release_repair.sql
-- 可重复执行：建表用 IF NOT EXISTS；修数据以当前状态为条件，二次执行为空操作。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `version_release_plan_auto_demand` (
  `workspace_id` varchar(32) NOT NULL COMMENT '归属空间ID',
  `plan_id` varchar(32) NOT NULL COMMENT '发布计划ID',
  `demand_id` varchar(32) NOT NULL COMMENT '自动排期的需求ID',
  `version_id` varchar(32) NOT NULL COMMENT '自动排期时排入的版本；回退时仅当需求仍指向该版本才撤销',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '记录时间',
  PRIMARY KEY (`plan_id`, `demand_id`),
  KEY `idx_vrpad_demand` (`workspace_id`, `demand_id`),
  CONSTRAINT `fk_vrpad_plan` FOREIGN KEY (`plan_id`, `workspace_id`)
    REFERENCES `version_release_plan` (`id`, `workspace_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vrpad_demand` FOREIGN KEY (`demand_id`)
    REFERENCES `demand` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发布计划自动排期需求追踪（取消/删除/重开时精确回退）';

-- 生效口径与 DemandMapper.xml effectivePublishedItemCond 一致：
-- success + production + deploy/redeploy + disposition='published'，且该工作项未被后续回滚撤销。
DROP TEMPORARY TABLE IF EXISTS tmp_v190_partial_versions;
CREATE TEMPORARY TABLE tmp_v190_partial_versions (
  version_id varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (version_id)
);

INSERT INTO tmp_v190_partial_versions (version_id)
SELECT cov.version_id
FROM (
  SELECT vp.workspace_id, vp.version_id, vp.project_id FROM version_project vp
  UNION
  SELECT pv.workspace_id, pv.id AS version_id, pv.req_id AS project_id FROM project_version pv
   WHERE NOT EXISTS (SELECT 1 FROM version_project x
                      WHERE x.workspace_id = pv.workspace_id AND x.version_id = pv.id)
) cov
INNER JOIN project_version v ON v.workspace_id = cov.workspace_id AND v.id = cov.version_id
WHERE v.status = 'released'
  AND NOT EXISTS (
    SELECT 1 FROM version_release vr
    INNER JOIN version_release_item i ON i.workspace_id = vr.workspace_id AND i.release_id = vr.id
    INNER JOIN task t ON t.workspace_id = i.workspace_id AND t.id = i.task_id
    WHERE vr.workspace_id = cov.workspace_id AND vr.version_id = cov.version_id
      AND vr.result = 'success' AND vr.environment = 'production' AND vr.operation IN ('deploy', 'redeploy')
      AND i.disposition = 'published' AND t.req_id = cov.project_id
      AND NOT EXISTS (SELECT 1 FROM version_release rb
        INNER JOIN version_release_item ri ON ri.workspace_id = rb.workspace_id AND ri.release_id = rb.id
        WHERE rb.workspace_id = vr.workspace_id AND rb.related_release_id = vr.id
          AND rb.result = 'success' AND rb.environment = 'production' AND rb.operation = 'rollback'
          AND ri.task_id = i.task_id)
  )
GROUP BY cov.version_id;

UPDATE project_version pv
INNER JOIN tmp_v190_partial_versions t ON t.version_id = pv.id
SET pv.status = 'active', pv.released_at = NULL,
    pv.revision = pv.revision + 1, pv.updated_at = NOW()
WHERE pv.status = 'released';

-- 计划内版本（无显式关联行时回落到计划的 version_id）按同一口径判断是否仍全量交付。
DROP TEMPORARY TABLE IF EXISTS tmp_v190_reopen_plans;
CREATE TEMPORARY TABLE tmp_v190_reopen_plans (
  plan_id varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (plan_id)
);

INSERT INTO tmp_v190_reopen_plans (plan_id)
SELECT DISTINCT p.id
FROM version_release_plan p
INNER JOIN (
  SELECT workspace_id, plan_id, version_id FROM version_release_plan_version
  UNION
  SELECT pl.workspace_id, pl.id AS plan_id, pl.version_id FROM version_release_plan pl
   WHERE NOT EXISTS (SELECT 1 FROM version_release_plan_version x
                      WHERE x.workspace_id = pl.workspace_id AND x.plan_id = pl.id)
) pv ON pv.workspace_id = p.workspace_id AND pv.plan_id = p.id
WHERE p.status = 'completed'
  AND EXISTS (
    SELECT 1
    FROM (
      SELECT vp.workspace_id, vp.version_id, vp.project_id FROM version_project vp
      UNION
      SELECT v.workspace_id, v.id AS version_id, v.req_id AS project_id FROM project_version v
       WHERE NOT EXISTS (SELECT 1 FROM version_project x
                          WHERE x.workspace_id = v.workspace_id AND x.version_id = v.id)
    ) cov
    WHERE cov.workspace_id = pv.workspace_id AND cov.version_id = pv.version_id
      AND NOT EXISTS (
        SELECT 1 FROM version_release vr
        INNER JOIN version_release_item i ON i.workspace_id = vr.workspace_id AND i.release_id = vr.id
        INNER JOIN task t ON t.workspace_id = i.workspace_id AND t.id = i.task_id
        WHERE vr.workspace_id = cov.workspace_id AND vr.version_id = cov.version_id
          AND vr.result = 'success' AND vr.environment = 'production' AND vr.operation IN ('deploy', 'redeploy')
          AND i.disposition = 'published' AND t.req_id = cov.project_id
          AND NOT EXISTS (SELECT 1 FROM version_release rb
            INNER JOIN version_release_item ri ON ri.workspace_id = rb.workspace_id AND ri.release_id = rb.id
            WHERE rb.workspace_id = vr.workspace_id AND rb.related_release_id = vr.id
              AND rb.result = 'success' AND rb.environment = 'production' AND rb.operation = 'rollback'
              AND ri.task_id = i.task_id)
      )
  );

UPDATE version_release_plan p
INNER JOIN tmp_v190_reopen_plans t ON t.plan_id = p.id
SET p.status = 'ready', p.revision = p.revision + 1, p.updated_at = NOW()
WHERE p.status = 'completed';

SELECT 'reverted_partial_versions' AS check_item, COUNT(*) AS cnt FROM tmp_v190_partial_versions
UNION ALL
SELECT 'reopened_plans', COUNT(*) FROM tmp_v190_reopen_plans;

DROP TEMPORARY TABLE IF EXISTS tmp_v190_partial_versions;
DROP TEMPORARY TABLE IF EXISTS tmp_v190_reopen_plans;
