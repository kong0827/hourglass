package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiReleaseFixRequest;
import com.hourglass.dto.AiReleaseFixResponse;
import com.hourglass.dto.AiUsage;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 发布表单 AI 修正：报错后按当前表单与候选清单给出可确认的字段修正。
 *
 * <p>安全边界刻意收得很窄：只允许改表单里的选择项与制品信息，且值必须来自前端传入的候选
 * 或固定枚举；发生时间、执行人、失败原因、偏差理由、工作项勾选一律不碰。
 * 结果只回给表单，用户勾选确认后由页面改本地状态，仍然由用户自己保存。
 */
@Service
public class AiReleaseFixService {

    public static final String MODE_RECORD = "record";
    public static final String MODE_WORKBENCH = "workbench";

    private static final Set<String> ENVIRONMENTS = set("test", "staging", "production");
    private static final Set<String> RESULTS_RECORD = set("success", "failed", "rollback", "redeploy");
    private static final Set<String> RESULTS_WORKBENCH = set("success", "failed");
    private static final Set<String> OPERATIONS = set("deploy", "redeploy", "rollback");
    private static final Set<String> COVERAGES = set("full", "partial", "unknown");

    private static final Set<String> FIELDS_RECORD = set(
            "planId", "environment", "result", "relatedReleaseId", "artifactRef");
    private static final Set<String> FIELDS_WORKBENCH = set(
            "planId", "environment", "result", "operation", "coverage",
            "relatedReleaseId", "targetKeys", "artifactRef", "artifactDigest");

    private static final int MAX_CHANGES = 6;
    private static final int MAX_REASON = 120;
    private static final int MAX_NOTE = 160;
    private static final int MAX_LIST = 40;

    private static final long RATE_WINDOW_MS = 10L * 60L * 1000L;
    private static final int RATE_LIMIT = 20;
    private static final Map<String, long[]> RATE = new ConcurrentHashMap<String, long[]>();

    private final AiConfigService configService;
    private final AiClient client;
    private final ProjectAccessService projectAccess;
    private final ObjectMapper om = new ObjectMapper();

    public AiReleaseFixService(AiConfigService configService, AiClient client, ProjectAccessService projectAccess) {
        this.configService = configService;
        this.client = client;
        this.projectAccess = projectAccess;
    }

    public AiReleaseFixResponse generate(String userId, String workspaceId, AiReleaseFixRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少修正内容");
        }
        String mode = trim(req.getMode(), 16).toLowerCase(Locale.ROOT);
        if (!MODE_RECORD.equals(mode) && !MODE_WORKBENCH.equals(mode)) {
            throw AppException.badRequest("不支持的修正场景");
        }
        String projectId = trim(req.getProjectId(), 32);
        if (projectId.isEmpty()) {
            throw AppException.badRequest("先选择所属项目再让 AI 修正");
        }
        /* AI 只给表单建议，但改的是发布事实的录入值，仍按项目写权限拦 */
        projectAccess.assertWrite(workspaceId, userId, projectId);

        String error = block(req.getError(), 1000);
        if (error.isEmpty()) {
            throw AppException.badRequest("缺少需要修正的报错");
        }
        AiConfig cfg = configService.resolve(userId, workspaceId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, systemPrompt(mode), userPrompt(mode, req, error), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiReleaseFixResponse res = new AiReleaseFixResponse();
        res.setMode(mode);
        res.setChanges(sanitize(mode, req, root.path("changes")));
        res.setNote(note(root.path("note").asText(""), res.getChanges()));
        res.setUsage(AiUsage.of(reply));
        return res;
    }

    /* ==================== 清洗 ==================== */

    private List<AiReleaseFixResponse.Change> sanitize(String mode, AiReleaseFixRequest req, JsonNode arr) {
        Set<String> allowed = MODE_RECORD.equals(mode) ? FIELDS_RECORD : FIELDS_WORKBENCH;
        Raw raw = rawChanges(arr, allowed);
        Ctx c = new Ctx(mode, req, raw.reasons);
        List<AiReleaseFixResponse.Change> out = new ArrayList<AiReleaseFixResponse.Change>();

        /* 环境 / 结果 / 操作互相牵连（引用事件必须同环境、回滚必须成功事件），先定有效值再逐项校验 */
        String env = pick(raw.values.get("environment"), ENVIRONMENTS, c.draftEnv, ENVIRONMENTS);
        String result = pick(raw.values.get("result"), c.results, c.draftResult, c.results);
        String operation = pick(raw.values.get("operation"), OPERATIONS, c.draftOperation, OPERATIONS);

        if (raw.values.containsKey("planId")) {
            addIfChanged(out, "planId", "关联计划", c.draftPlanId,
                    planValue(c, raw.values.get("planId")), c);
        }
        if (raw.values.containsKey("environment")) {
            addIfChanged(out, "environment", "实际环境", c.draftEnv, env, c);
        }
        if (raw.values.containsKey("result")) {
            addIfChanged(out, "result", "实际结果", c.draftResult, result, c);
        }
        if (MODE_WORKBENCH.equals(mode)) {
            if (raw.values.containsKey("operation")) {
                addIfChanged(out, "operation", "操作", c.draftOperation, operation, c);
            }
            if (raw.values.containsKey("coverage")) {
                String coverage = pick(raw.values.get("coverage"), COVERAGES, c.draftCoverage, COVERAGES);
                addIfChanged(out, "coverage", "实际覆盖", c.draftCoverage, coverage, c);
            }
        }
        if (raw.values.containsKey("relatedReleaseId")) {
            addIfChanged(out, "relatedReleaseId", "关联正式事件", c.draftRelatedId,
                    relatedValue(c, raw.values.get("relatedReleaseId"), env, operation, result), c);
        }
        if (MODE_WORKBENCH.equals(mode) && raw.values.containsKey("targetKeys")) {
            addIfChanged(out, "targetKeys", "实际目标键", c.draftTargetKeys,
                    targetKeysValue(c, raw.values.get("targetKeys")), c);
        }
        if (raw.values.containsKey("artifactRef")) {
            addIfChanged(out, "artifactRef", "制品标识", c.draftArtifactRef,
                    artifactRefValue(c, raw.values.get("artifactRef")), c);
        }
        if (MODE_WORKBENCH.equals(mode) && raw.values.containsKey("artifactDigest")) {
            addIfChanged(out, "artifactDigest", "SHA256", c.draftArtifactDigest,
                    digestValue(c, raw.values.get("artifactDigest")), c);
        }
        return out;
    }

    private void addIfChanged(List<AiReleaseFixResponse.Change> out, String field, String label,
                              String from, String to, Ctx c) {
        if (out.size() >= MAX_CHANGES) {
            return;
        }
        String next = to == null ? "" : to.trim();
        String current = from == null ? "" : from.trim();
        if (next.equals(current)) {
            return;
        }
        AiReleaseFixResponse.Change ch = new AiReleaseFixResponse.Change();
        ch.setField(field);
        ch.setLabel(label);
        ch.setFrom(current);
        ch.setFromLabel(labelFor(field, current, c));
        ch.setTo(next);
        ch.setToLabel(labelFor(field, next, c));
        String reason = c.reasons.get(field);
        ch.setReason(reason == null ? "" : trim(reason, MAX_REASON));
        out.add(ch);
    }

    private String labelFor(String field, String value, Ctx c) {
        if ("planId".equals(field)) return planLabel(c, value);
        if ("environment".equals(field)) return envName(value);
        if ("result".equals(field)) return c.resultName(value);
        if ("operation".equals(field)) return opName(value);
        if ("coverage".equals(field)) return coverageName(value);
        if ("relatedReleaseId".equals(field)) return eventLabel(c, value);
        if ("targetKeys".equals(field)) return keysLabel(value);
        return value == null ? "" : value;
    }

    private static Raw rawChanges(JsonNode arr, Set<String> allowed) {
        Raw raw = new Raw();
        if (!arr.isArray()) {
            return raw;
        }
        for (JsonNode n : arr) {
            String field = n.path("field").asText("").trim();
            String to = n.path("to").isTextual() ? n.path("to").asText("") : "";
            String reason = trim(n.path("reason").asText(""), MAX_REASON);
            if (field.isEmpty() || !allowed.contains(field) || raw.values.containsKey(field)) {
                continue;
            }
            raw.values.put(field, to);
            raw.reasons.put(field, reason);
        }
        return raw;
    }

    private static final class Raw {
        final Map<String, String> values = new LinkedHashMap<String, String>();
        final Map<String, String> reasons = new LinkedHashMap<String, String>();
    }

    private static final class Ctx {
        final Set<String> results;
        final Map<String, AiReleaseFixRequest.Plan> plans = new LinkedHashMap<String, AiReleaseFixRequest.Plan>();
        final Map<String, AiReleaseFixRequest.Event> events = new LinkedHashMap<String, AiReleaseFixRequest.Event>();
        final Map<String, String> reasons;
        final String draftPlanId;
        final String draftEnv;
        final String draftResult;
        final String draftOperation;
        final String draftCoverage;
        final String draftRelatedId;
        final String draftTargetKeys;
        final String draftArtifactRef;
        final String draftArtifactDigest;

        Ctx(String mode, AiReleaseFixRequest req, Map<String, String> reasons) {
            this.results = MODE_RECORD.equals(mode) ? RESULTS_RECORD : RESULTS_WORKBENCH;
            this.reasons = reasons;
            if (req.getPlans() != null) {
                for (AiReleaseFixRequest.Plan p : req.getPlans()) {
                    if (p != null && !blank(p.getId()) && !plans.containsKey(p.getId().trim())) {
                        plans.put(p.getId().trim(), p);
                    }
                }
            }
            if (req.getEvents() != null) {
                for (AiReleaseFixRequest.Event e : req.getEvents()) {
                    if (e != null && !blank(e.getId()) && !events.containsKey(e.getId().trim())) {
                        events.put(e.getId().trim(), e);
                    }
                }
            }
            AiReleaseFixRequest.Draft d = req.getDraft() == null ? new AiReleaseFixRequest.Draft() : req.getDraft();
            this.draftPlanId = trim(d.getPlanId(), 32);
            this.draftEnv = pick(trim(d.getEnvironment(), 16), ENVIRONMENTS, "production", ENVIRONMENTS);
            this.draftResult = pick(trim(d.getResult(), 16), results, "success", results);
            this.draftOperation = pick(trim(d.getOperation(), 16), OPERATIONS, "deploy", OPERATIONS);
            this.draftCoverage = pick(trim(d.getCoverage(), 16), COVERAGES, "full", COVERAGES);
            this.draftRelatedId = trim(d.getRelatedReleaseId(), 32);
            List<String> keys = normalizeKeys(d.getTargetKeys());
            this.draftTargetKeys = keys.isEmpty() ? "" : join(keys);
            this.draftArtifactRef = trim(d.getArtifactRef(), 500);
            this.draftArtifactDigest = lower(trim(d.getArtifactDigest(), 64));
        }

        String resultName(String value) {
            if ("success".equals(value)) return "成功";
            if ("failed".equals(value)) return "失败";
            if ("rollback".equals(value)) return "回滚";
            if ("redeploy".equals(value)) return "重部署";
            return value == null ? "" : value;
        }
    }

    /* ==================== 字段级校验 ==================== */

    private String planValue(Ctx c, String raw) {
        String id = trim(raw, 32);
        if (id.isEmpty()) {
            return "";
        }
        AiReleaseFixRequest.Plan p = c.plans.get(id);
        if (p == null) {
            return c.draftPlanId;
        }
        /* 已完成 / 已取消计划不可复用；允许保持原值以免把无意义变更当成修正 */
        String status = lower(trim(p.getStatus(), 16));
        if (("completed".equals(status) || "canceled".equals(status)) && !id.equals(c.draftPlanId)) {
            return c.draftPlanId;
        }
        return id;
    }

    private String relatedValue(Ctx c, String raw, String env, String operation, String result) {
        String id = trim(raw, 32);
        if (id.isEmpty()) {
            return "";
        }
        AiReleaseFixRequest.Event e = c.events.get(id);
        if (e == null) {
            return c.draftRelatedId;
        }
        if (!env.equals(lower(trim(e.getEnvironment(), 16)))) {
            return c.draftRelatedId;
        }
        /* 回滚 / 重部署只能引用成功事件；其它结果不构成有效引用 */
        boolean needsSuccess = "rollback".equals(operation) || "rollback".equals(result) || "redeploy".equals(result);
        String eventResult = lower(trim(e.getResult(), 16));
        if (needsSuccess && !"success".equals(eventResult)) {
            return c.draftRelatedId;
        }
        if ("rollback".equals(lower(trim(e.getOperation(), 16)))) {
            return c.draftRelatedId;
        }
        return id;
    }

    /** 目标键只能是某个计划或历史事件的原样清单，避免模型拼出并不存在的部署目标 */
    private String targetKeysValue(Ctx c, String raw) {
        List<String> keys = normalizeKeys(raw);
        if (keys.isEmpty()) {
            return "";
        }
        Set<String> want = new HashSet<String>(keys);
        for (AiReleaseFixRequest.Plan p : c.plans.values()) {
            List<String> candidate = normalizeKeys(p.getTargetKeys());
            if (new HashSet<String>(candidate).equals(want)) {
                return join(candidate);
            }
        }
        for (AiReleaseFixRequest.Event e : c.events.values()) {
            List<String> candidate = normalizeKeys(e.getTargetKeys());
            if (new HashSet<String>(candidate).equals(want)) {
                return join(candidate);
            }
        }
        return c.draftTargetKeys;
    }

    private String artifactRefValue(Ctx c, String raw) {
        String value = trim(raw, 500);
        if (value.isEmpty()) {
            return "";
        }
        for (AiReleaseFixRequest.Event e : c.events.values()) {
            if (value.equals(trim(e.getArtifactRef(), 500))) {
                return value;
            }
        }
        return c.draftArtifactRef;
    }

    private String digestValue(Ctx c, String raw) {
        String value = lower(trim(raw, 64));
        if (value.isEmpty()) {
            return "";
        }
        for (AiReleaseFixRequest.Event e : c.events.values()) {
            if (value.equals(lower(trim(e.getArtifactDigest(), 64)))) {
                return value;
            }
        }
        return c.draftArtifactDigest;
    }

    private static String planLabel(Ctx c, String id) {
        if (blank(id)) {
            return "未关联计划";
        }
        AiReleaseFixRequest.Plan p = c.plans.get(id);
        return p == null || blank(p.getName()) ? "#" + id : p.getName().trim();
    }

    private static String eventLabel(Ctx c, String id) {
        if (blank(id)) {
            return "未关联事件";
        }
        AiReleaseFixRequest.Event e = c.events.get(id);
        return e == null || blank(e.getLabel()) ? "#" + id : e.getLabel().trim();
    }

    private static String keysLabel(String keys) {
        List<String> list = normalizeKeys(keys);
        return list.isEmpty() ? "空" : join(list).replace("\n", " / ");
    }

    private static String envName(String value) {
        if ("test".equals(value)) return "测试";
        if ("staging".equals(value)) return "预发布";
        if ("production".equals(value)) return "生产";
        return value == null ? "" : value;
    }

    private static String opName(String value) {
        if ("deploy".equals(value)) return "部署";
        if ("redeploy".equals(value)) return "重部署";
        if ("rollback".equals(value)) return "回滚";
        return value == null ? "" : value;
    }

    private static String coverageName(String value) {
        if ("full".equals(value)) return "全量";
        if ("partial".equals(value)) return "部分";
        if ("unknown".equals(value)) return "覆盖未知";
        return value == null ? "" : value;
    }

    /* ==================== 提示词 ==================== */

    private static String systemPrompt(String mode) {
        boolean record = MODE_RECORD.equals(mode);
        StringBuilder sb = new StringBuilder();
        sb.append("你是发布记录校对助手：用户正在填写「已经发生」的发布事实，提交时被系统校验拦下。\n")
                .append("你的任务是在给定候选与枚举内，指出最可能造成报错、且可以安全自动修正的字段。\n")
                .append("硬性要求：\n")
                .append("1. 只能修改这些字段：")
                .append(record ? "planId、environment、result、relatedReleaseId、artifactRef"
                        : "planId、environment、result、operation、coverage、relatedReleaseId、targetKeys、artifactRef、artifactDigest")
                .append("。发生时间、执行人、失败原因、偏差理由、工作项勾选、说明一律不准输出。\n")
                .append("2. planId 与 relatedReleaseId 只能从候选里选，或输出空字符串；不得编造 ID。\n")
                .append("3. environment 只能是 test / staging / production；")
                .append(record ? "result 只能是 success / failed / rollback / redeploy"
                        : "result 只能是 success / failed")
                .append("；operation 只能是 deploy / redeploy / rollback；coverage 只能是 full / partial / unknown。\n")
                .append("4. targetKeys 只能原样复制某个计划或事件的目标键（一行一个），或输出空字符串。\n")
                .append("5. 制品与 SHA256 只能清空，或原样复制某个事件的值；不得编造。\n")
                .append("6. 只改与报错直接相关的最小字段，最多 6 项；不确定就不要改。\n")
                .append("7. 每项给一句不超过 40 字的中文原因，说明为什么这样改能解决报错。\n")
                .append("只输出 JSON，不要任何解释文字：{\"changes\":[{\"field\":\"\",\"to\":\"\",\"reason\":\"\"}],\"note\":\"\"}");
        return sb.toString();
    }

    private static String userPrompt(String mode, AiReleaseFixRequest req, String error) {
        AiReleaseFixRequest.Draft d = req.getDraft() == null ? new AiReleaseFixRequest.Draft() : req.getDraft();
        StringBuilder sb = new StringBuilder();
        sb.append("场景：").append(MODE_RECORD.equals(mode) ? "发布记录页" : "版本发布工作台").append("\n")
                .append("版本：").append(trim(req.getVersionName(), 200)).append("\n")
                .append("提交时的报错：\n---\n").append(error).append("\n---\n")
                .append("当前表单：\n")
                .append("planId=").append(trim(d.getPlanId(), 32)).append("\n")
                .append("environment=").append(trim(d.getEnvironment(), 16)).append("\n")
                .append("result=").append(trim(d.getResult(), 16)).append("\n")
                .append("operation=").append(trim(d.getOperation(), 16)).append("\n")
                .append("coverage=").append(trim(d.getCoverage(), 16)).append("\n")
                .append("relatedReleaseId=").append(trim(d.getRelatedReleaseId(), 32)).append("\n")
                .append("targetKeys=").append(blank(d.getTargetKeys()) ? "" : join(normalizeKeys(d.getTargetKeys()))).append("\n")
                .append("artifactRef=").append(trim(d.getArtifactRef(), 500)).append("\n")
                .append("artifactDigest=").append(trim(d.getArtifactDigest(), 64)).append("\n---\n");

        sb.append("可选发布计划（planId 只能取这里的 id，或空字符串）：\n");
        int n = 0;
        for (AiReleaseFixRequest.Plan p : safe(req.getPlans())) {
            if (p == null || blank(p.getId()) || n++ >= MAX_LIST) continue;
            sb.append("- id=").append(p.getId().trim())
                    .append(" | 名称=").append(nz(p.getName()))
                    .append(" | 环境=").append(nz(p.getEnvironment()))
                    .append(" | 覆盖=").append(nz(p.getCoverage()))
                    .append(" | 状态=").append(nz(p.getStatus()))
                    .append(" | 目标键=").append(blank(p.getTargetKeys()) ? "" : join(normalizeKeys(p.getTargetKeys())).replace("\n", "|"))
                    .append(" | 计划时间=").append(nz(p.getPlannedAt()))
                    .append("\n");
        }
        sb.append("可引用历史事件（relatedReleaseId 只能取这里的 id，或空字符串）：\n");
        n = 0;
        for (AiReleaseFixRequest.Event e : safe(req.getEvents())) {
            if (e == null || blank(e.getId()) || n++ >= MAX_LIST) continue;
            sb.append("- id=").append(e.getId().trim())
                    .append(" | 编号=").append(nz(e.getLabel()))
                    .append(" | 结果=").append(nz(e.getResult()))
                    .append(" | 环境=").append(nz(e.getEnvironment()))
                    .append(" | 操作=").append(nz(e.getOperation()))
                    .append(" | 目标键=").append(blank(e.getTargetKeys()) ? "" : join(normalizeKeys(e.getTargetKeys())).replace("\n", "|"))
                    .append(" | 制品=").append(nz(e.getArtifactRef()))
                    .append(" | SHA=").append(nz(e.getArtifactDigest()))
                    .append(" | 时间=").append(nz(e.getOccurredAt()))
                    .append("\n");
        }
        sb.append("当前成员（只读参考，不得修改执行人）：");
        n = 0;
        for (AiReleaseFixRequest.Member m : safe(req.getMembers())) {
            if (m == null || blank(m.getId()) || n++ >= MAX_LIST) continue;
            sb.append(" ").append(m.getId().trim()).append("=").append(nz(m.getName())).append(";");
        }
        sb.append("\n请输出 JSON：{\"changes\":[{\"field\":\"\",\"to\":\"\",\"reason\":\"\"}],\"note\":\"\"}");
        return sb.toString();
    }

    private static <T> List<T> safe(List<T> list) {
        return list == null ? new ArrayList<T>() : list;
    }

    private static String note(String modelNote, List<AiReleaseFixResponse.Change> changes) {
        if (!changes.isEmpty()) {
            return trim(modelNote, MAX_NOTE);
        }
        String fallback = "没有可安全自动修正的字段，请按报错提示人工调整";
        String given = trim(modelNote, MAX_NOTE);
        return given.isEmpty() ? fallback : given;
    }

    /* ==================== 基础工具 ==================== */

    private static Set<String> set(String... values) {
        return new HashSet<String>(Arrays.asList(values));
    }

    private static String pick(String value, Set<String> allowed, String fallback, Set<String> fallbackSet) {
        String v = lower(trim(value, 16));
        if (allowed.contains(v)) {
            return v;
        }
        String f = lower(trim(fallback, 16));
        return fallbackSet.contains(f) ? f : first(fallbackSet);
    }

    private static String first(Set<String> values) {
        for (String s : values) {
            return s;
        }
        return "";
    }

    private static List<String> normalizeKeys(String text) {
        List<String> out = new ArrayList<String>();
        if (text == null) {
            return out;
        }
        for (String line : text.split("\\r?\\n")) {
            String key = line.trim();
            if (!key.isEmpty() && !out.contains(key)) {
                out.add(key);
            }
        }
        return out;
    }

    private static String join(List<String> keys) {
        StringBuilder sb = new StringBuilder();
        for (String k : keys) {
            if (sb.length() > 0) sb.append("\n");
            sb.append(k);
        }
        return sb.toString();
    }

    private static void rateLimit(String userId) {
        long now = System.currentTimeMillis();
        synchronized (RATE) {
            long[] slot = RATE.get(userId);
            if (slot == null || now - slot[0] >= RATE_WINDOW_MS) {
                RATE.put(userId, new long[]{now, 1L});
                return;
            }
            if (slot[1] >= RATE_LIMIT) {
                throw new AppException(429, "AI 修正太频繁了，请稍后再试");
            }
            slot[1]++;
        }
    }

    private static boolean blank(String s) {
        return s == null || s.trim().isEmpty();
    }

    private static String nz(String s) {
        return s == null ? "" : s.trim();
    }

    private static String lower(String s) {
        return s == null ? "" : s.toLowerCase(Locale.ROOT);
    }

    private static String trim(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.replaceAll("\\s+", " ").trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    /** 报错可能带换行；保留段落，压掉多余空行 */
    private static String block(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.replaceAll("[\\t\\x0B\\f\\r]+", " ")
                .replaceAll(" *\\n *", "\n")
                .replaceAll("\\n{3,}", "\n\n")
                .trim();
        return t.length() > max ? t.substring(0, max) : t;
    }
}
