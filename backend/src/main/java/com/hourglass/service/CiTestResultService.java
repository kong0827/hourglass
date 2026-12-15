package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * CI / 自动化测试结果回传：轻量接入外部流水线，把最近一次各套件的通过/失败数带进发布检查证据链。
 *
 * <p>不引入完整构建部署系统：只做结果上报与按版本查询；同一套件多次回传时按执行时间取最新一条，
 * 避免重复上报把失败数累加。写操作走项目写权限与 API 令牌白名单，读操作按版本覆盖项目的可见范围过滤。
 */
@Service
public class CiTestResultService {

    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final int MAX_ROWS = 2000;
    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 100;

    private final JdbcTemplate jdbc;
    private final WorkspaceService workspaceService;
    private final ProjectAccessService projectAccess;

    public CiTestResultService(JdbcTemplate jdbc, WorkspaceService workspaceService,
                               ProjectAccessService projectAccess) {
        this.jdbc = jdbc;
        this.workspaceService = workspaceService;
        this.projectAccess = projectAccess;
    }

    // ==================== 回传 ====================

    public Map<String, Object> submit(String userId, String workspaceId, Map<String, Object> body) {
        workspaceService.requireMember(userId, workspaceId);
        Map<String, Object> b = body == null ? Collections.<String, Object>emptyMap() : body;
        String projectId = trim(b.get("projectId"));
        if (projectId == null) {
            throw AppException.badRequest("缺少项目 ID（projectId）");
        }
        Integer projectCount = jdbc.queryForObject(
                "select count(*) from requirement where id = ? and workspace_id = ?", Integer.class,
                projectId, workspaceId);
        if (projectCount == null || projectCount == 0) {
            throw AppException.notFound("项目不存在或不属于当前空间");
        }
        projectAccess.assertWrite(workspaceId, userId, projectId);

        String versionId = trim(b.get("versionId"));
        if (versionId != null) {
            Integer versionCount = jdbc.queryForObject(
                    "select count(*) from project_version v where v.id = ? and v.workspace_id = ? and (v.req_id = ? "
                            + "or exists (select 1 from version_project vp where vp.workspace_id = v.workspace_id "
                            + "and vp.version_id = v.id and vp.project_id = ?))",
                    Integer.class, versionId, workspaceId, projectId, projectId);
            if (versionCount == null || versionCount == 0) {
                throw AppException.badRequest("版本不存在或不属于该项目（versionId=" + versionId + "）");
            }
        }

        int passed = nonNegativeInt(b.get("passed"), "passed");
        int failed = nonNegativeInt(b.get("failed"), "failed");
        int skipped = nonNegativeInt(b.get("skipped"), "skipped");
        int total = nonNegativeInt(b.get("total"), "total");
        int sum = passed + failed + skipped;
        if (total == 0) {
            if (sum == 0) {
                throw AppException.badRequest("用例总数不能为 0");
            }
            total = sum;
        } else if (sum > total) {
            throw AppException.badRequest("用例总数（" + total + "）不能小于通过 + 失败 + 跳过之和（" + sum + "）");
        }
        long durationMs = nonNegativeLong(b.get("durationMs"), "durationMs");
        String reportUrl = trim(b.get("reportUrl"));
        if (reportUrl != null) {
            if (reportUrl.length() > 1000) {
                throw AppException.badRequest("报告链接过长（最多 1000 字符）");
            }
            String lower = reportUrl.toLowerCase(java.util.Locale.ROOT);
            if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
                throw AppException.badRequest("报告链接只支持 http:// 或 https://");
            }
        }
        LocalDateTime executedAt = parseDateTime(b.get("executedAt"));
        String source = trim(b.get("source"));
        source = source == null ? "generic" : cut(source.toLowerCase(java.util.Locale.ROOT), 32);
        String suiteName = trim(b.get("suiteName"));
        suiteName = suiteName == null ? "default" : cut(suiteName, 200);
        String id = Ids.gen("ci");
        String username = usernameOf(userId);
        LocalDateTime now = LocalDateTime.now();
        jdbc.update("insert into ci_test_result (id, workspace_id, project_id, version_id, source, pipeline_name, "
                        + "build_no, commit_branch, commit_sha, suite_name, total, passed, failed, skipped, duration_ms, "
                        + "report_url, artifact_ref, artifact_digest, executed_at, created_by, created_by_name, "
                        + "created_at) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                id, workspaceId, projectId, versionId, source, cut(trim(b.get("pipelineName")), 200),
                cut(trim(b.get("buildNo")), 100), cut(trim(b.get("commitBranch")), 200),
                cut(trim(b.get("commitSha")), 80), suiteName, total, passed, failed, skipped, durationMs,
                reportUrl, cut(trim(b.get("artifactRef")), 500), cut(trim(b.get("artifactDigest")), 128),
                Timestamp.valueOf(executedAt), userId, username, Timestamp.valueOf(now));
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select * from ci_test_result where id = ? and workspace_id = ?", id, workspaceId);
        Map<String, Object> out = rows.isEmpty() ? new LinkedHashMap<String, Object>() : rowMap(rows.get(0));
        out.put("ok", Boolean.TRUE);
        return out;
    }

    // ==================== 按版本查询与摘要 ====================

    public Map<String, Object> listByVersion(String userId, String workspaceId, String versionId,
                                             int offset, int limit) {
        workspaceService.requireMember(userId, workspaceId);
        List<String> coverage = versionCoverage(workspaceId, versionId);
        if (coverage.isEmpty()) {
            throw AppException.notFound("版本不存在");
        }
        if (!projectAccess.canViewAny(workspaceId, userId, coverage)) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select * from ci_test_result where workspace_id = ? and version_id = ? "
                        + "order by executed_at desc, created_at desc limit " + MAX_ROWS, workspaceId, versionId);
        List<Map<String, Object>> visible = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> r : rows) {
            String pid = str(r.get("project_id"));
            if (projectAccess.canView(workspaceId, userId, pid)) {
                visible.add(r);
            }
        }
        int off = Math.max(0, offset);
        int lim = limit <= 0 ? DEFAULT_LIMIT : Math.min(limit, MAX_LIMIT);
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        for (int i = off; i < visible.size() && items.size() < lim; i++) {
            items.add(rowMap(visible.get(i)));
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("versionId", versionId);
        out.put("items", items);
        out.put("total", visible.size());
        out.put("offset", off);
        out.put("limit", lim);
        out.put("summary", summarizeRaw(visible));
        out.put("hasMore", off + items.size() < visible.size());
        return out;
    }

    /** 发布检查用：按版本汇总各套件最新结果；没有任何回传时返回 null。 */
    public Map<String, Object> summaryForVersion(String workspaceId, String versionId) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select * from ci_test_result where workspace_id = ? and version_id = ? "
                            + "order by executed_at desc, created_at desc limit " + MAX_ROWS, workspaceId, versionId);
            if (rows.isEmpty()) {
                return null;
            }
            return summarizeRaw(rows);
        } catch (RuntimeException e) {
            return null;
        }
    }

    private List<String> versionCoverage(String workspaceId, String versionId) {
        List<Map<String, Object>> versions = jdbc.queryForList(
                "select req_id from project_version where id = ? and workspace_id = ?", versionId, workspaceId);
        if (versions.isEmpty()) {
            return Collections.emptyList();
        }
        List<String> projects = new ArrayList<String>();
        String reqId = str(versions.get(0).get("req_id"));
        if (reqId != null) {
            projects.add(reqId);
        }
        List<Map<String, Object>> covered = jdbc.queryForList(
                "select project_id from version_project where workspace_id = ? and version_id = ?",
                workspaceId, versionId);
        for (Map<String, Object> r : covered) {
            String pid = str(r.get("project_id"));
            if (pid != null && !projects.contains(pid)) {
                projects.add(pid);
            }
        }
        return projects;
    }

    /**
     * 同一来源 + 流水线 + 套件只取最新一条进入汇总，避免重复回传把失败数累加。
     * rows 需已按执行时间倒序。
     */
    private Map<String, Object> summarizeRaw(List<Map<String, Object>> rows) {
        java.util.Set<String> seen = new java.util.HashSet<String>();
        int total = 0, passed = 0, failed = 0, skipped = 0;
        String latestAt = null;
        List<Map<String, Object>> suites = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> r : rows) {
            String key = str(r.get("source")) + "|" + str(r.get("pipeline_name")) + "|" + str(r.get("suite_name"));
            if (!seen.add(key)) {
                continue;
            }
            int t = nzInt(r.get("total"));
            int p = nzInt(r.get("passed"));
            int f = nzInt(r.get("failed"));
            int s = nzInt(r.get("skipped"));
            total += t;
            passed += p;
            failed += f;
            skipped += s;
            String at = dt(r.get("executed_at"));
            if (latestAt == null && at != null) {
                latestAt = at;
            }
            if (suites.size() < 20) {
                Map<String, Object> suite = new LinkedHashMap<String, Object>();
                suite.put("suiteName", str(r.get("suite_name")));
                suite.put("source", str(r.get("source")));
                suite.put("pipelineName", str(r.get("pipeline_name")));
                suite.put("buildNo", str(r.get("build_no")));
                suite.put("commitBranch", str(r.get("commit_branch")));
                suite.put("commitSha", str(r.get("commit_sha")));
                suite.put("total", t);
                suite.put("passed", p);
                suite.put("failed", f);
                suite.put("skipped", s);
                suite.put("durationMs", nzLong(r.get("duration_ms")));
                suite.put("executedAt", at);
                suite.put("reportUrl", str(r.get("report_url")));
                suite.put("projectId", str(r.get("project_id")));
                suites.add(suite);
            }
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("suiteCount", seen.size());
        out.put("total", total);
        out.put("passed", passed);
        out.put("failed", failed);
        out.put("skipped", skipped);
        out.put("latestAt", latestAt);
        out.put("status", failed > 0 ? "failed" : (total > 0 ? "passed" : "unknown"));
        out.put("suites", suites);
        return out;
    }

    private Map<String, Object> rowMap(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", str(r.get("id")));
        m.put("projectId", str(r.get("project_id")));
        m.put("versionId", str(r.get("version_id")));
        m.put("source", str(r.get("source")));
        m.put("pipelineName", str(r.get("pipeline_name")));
        m.put("buildNo", str(r.get("build_no")));
        m.put("commitBranch", str(r.get("commit_branch")));
        m.put("commitSha", str(r.get("commit_sha")));
        m.put("suiteName", str(r.get("suite_name")));
        m.put("total", nzInt(r.get("total")));
        m.put("passed", nzInt(r.get("passed")));
        m.put("failed", nzInt(r.get("failed")));
        m.put("skipped", nzInt(r.get("skipped")));
        m.put("durationMs", nzLong(r.get("duration_ms")));
        m.put("reportUrl", str(r.get("report_url")));
        m.put("artifactRef", str(r.get("artifact_ref")));
        m.put("artifactDigest", str(r.get("artifact_digest")));
        m.put("executedAt", dt(r.get("executed_at")));
        m.put("createdBy", str(r.get("created_by")));
        m.put("createdByName", str(r.get("created_by_name")));
        m.put("createdAt", dt(r.get("created_at")));
        return m;
    }

    private String usernameOf(String userId) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select username from app_user where id = ?", userId);
            return rows.isEmpty() ? null : str(rows.get(0).get("username"));
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static int nonNegativeInt(Object o, String field) {
        if (o == null) {
            return 0;
        }
        int v;
        try {
            v = o instanceof Number ? ((Number) o).intValue() : Integer.parseInt(String.valueOf(o).trim());
        } catch (NumberFormatException e) {
            throw AppException.badRequest(field + " 必须是非负整数");
        }
        if (v < 0) {
            throw AppException.badRequest(field + " 必须是非负整数");
        }
        return v;
    }

    private static long nonNegativeLong(Object o, String field) {
        if (o == null) {
            return 0L;
        }
        long v;
        try {
            v = o instanceof Number ? ((Number) o).longValue() : Long.parseLong(String.valueOf(o).trim());
        } catch (NumberFormatException e) {
            throw AppException.badRequest(field + " 必须是非负整数");
        }
        if (v < 0) {
            throw AppException.badRequest(field + " 必须是非负整数");
        }
        return v;
    }

    private static LocalDateTime parseDateTime(Object o) {
        String s = trim(o);
        if (s == null) {
            return LocalDateTime.now();
        }
        try {
            return LocalDateTime.parse(s.replace(' ', 'T'));
        } catch (DateTimeParseException ignored) {
            /* 继续尝试其他格式 */
        }
        try {
            return OffsetDateTime.parse(s).toLocalDateTime();
        } catch (DateTimeParseException ignored) {
            /* 继续尝试其他格式 */
        }
        try {
            return LocalDateTime.ofInstant(Instant.parse(s), ZoneId.systemDefault());
        } catch (DateTimeParseException ignored) {
            /* 继续尝试其他格式 */
        }
        try {
            return LocalDate.parse(s).atStartOfDay();
        } catch (DateTimeParseException ignored) {
            /* 落到默认失败提示 */
        }
        throw AppException.badRequest("executedAt 时间格式不合法，支持 yyyy-MM-dd HH:mm:ss / ISO-8601");
    }

    private static String trim(Object o) {
        if (o == null) {
            return null;
        }
        String s = String.valueOf(o).trim();
        return s.isEmpty() ? null : s;
    }

    private static String cut(String s, int max) {
        if (s == null) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static int nzInt(Object o) {
        if (o instanceof Number) {
            return ((Number) o).intValue();
        }
        try {
            return o == null ? 0 : Integer.parseInt(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static long nzLong(Object o) {
        if (o instanceof Number) {
            return ((Number) o).longValue();
        }
        try {
            return o == null ? 0L : Long.parseLong(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private static String dt(Object o) {
        if (o == null) {
            return null;
        }
        if (o instanceof Timestamp) {
            return ((Timestamp) o).toLocalDateTime().format(DT);
        }
        if (o instanceof LocalDateTime) {
            return ((LocalDateTime) o).format(DT);
        }
        return String.valueOf(o);
    }
}
