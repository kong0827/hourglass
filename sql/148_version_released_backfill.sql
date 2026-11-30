-- ============================================================================
-- 148_version_released_backfill.sql · 版本「已发布」事实回填（2026-11-30）
--
-- 背景：此前没有任何产品路径把版本写成 released——正式生产发布只完成发布计划、
--       锁定内容，版本自身始终停在「进行中」。升级后由发布确认事务自动收口，
--       本脚本把历史数据补到同一状态，并为每个回填版本补一条版本日志，
--       交付记录里能看到「版本标记为已发布 · 发布日」。
-- 口径：正式成功 = result='success' AND environment='production'
--                   AND operation IN ('deploy','redeploy')，与计划自动完成、
--       内容只读一致；只推进 status IN ('planned','active') 的版本，
--       已关闭 / 已取消不覆盖；released_at 只补空值，已有发布日不改。
-- 日志：每个回填版本补一条 action='release'（已有 release / version_release
--       日志的跳过），actor 取该版本首次正式成功发布记录的 released_by，
--       change_data 里写旧状态、发布日与首条发布记录。
-- 幂等：状态更新带原状态条件，日志只在同类动作缺失时补写，可重复执行。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/148_version_released_backfill.sql
-- ============================================================================

USE hourglass;

DROP TEMPORARY TABLE IF EXISTS tmp_148_released;
CREATE TEMPORARY TABLE tmp_148_released (
  id varchar(32) NOT NULL,
  workspace_id varchar(32) NOT NULL,
  old_status varchar(20) NOT NULL,
  released_on date NOT NULL,
  release_id varchar(32) NOT NULL,
  release_no int DEFAULT NULL,
  released_by varchar(32) NOT NULL,
  PRIMARY KEY (id)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 每个版本取首条正式成功发布记录：发布日缺失时按发生日，顺序再按 occurred_at、id 兜底
INSERT INTO tmp_148_released (id, workspace_id, old_status, released_on, release_id, release_no, released_by)
SELECT v.id, v.workspace_id, v.status, r.released_on, r.id, r.release_no, r.released_by
FROM project_version v
JOIN (
  SELECT workspace_id, version_id, released_on, id, release_no, released_by,
         ROW_NUMBER() OVER (PARTITION BY workspace_id, version_id
                            ORDER BY released_on, occurred_at, id) AS rn
  FROM (
    SELECT workspace_id, version_id, id, release_no, released_by, occurred_at,
           COALESCE(published_on, DATE(occurred_at)) AS released_on
    FROM version_release
    WHERE result = 'success' AND environment = 'production'
      AND operation IN ('deploy', 'redeploy')
  ) s
) r ON r.workspace_id = v.workspace_id AND r.version_id = v.id AND r.rn = 1
WHERE v.status IN ('planned', 'active');

-- 先补日志再改状态：日志里的 before 仍是回填前的状态
INSERT INTO version_log (workspace_id, version_id, action, actor_id, reason, change_data)
SELECT t.workspace_id, t.id, 'release', t.released_by, NULL,
       JSON_OBJECT(
         'before', JSON_OBJECT('status', t.old_status),
         'after', JSON_OBJECT(
           'status', 'released',
           'releasedAt', DATE_FORMAT(t.released_on, '%Y-%m-%d'),
           'releaseId', t.release_id,
           'releaseNo', t.release_no))
FROM tmp_148_released t
WHERE NOT EXISTS (
  SELECT 1 FROM version_log l
  WHERE l.workspace_id = t.workspace_id AND l.version_id = t.id
    AND l.action IN ('release', 'version_release'));

UPDATE project_version v
JOIN tmp_148_released t ON t.workspace_id = v.workspace_id AND t.id = v.id
SET v.status = 'released',
    v.released_at = COALESCE(v.released_at, CAST(t.released_on AS DATETIME)),
    v.revision = v.revision + 1,
    v.updated_at = NOW()
WHERE v.status IN ('planned', 'active');

DROP TEMPORARY TABLE IF EXISTS tmp_148_released;