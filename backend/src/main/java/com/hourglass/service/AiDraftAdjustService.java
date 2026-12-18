package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiCaseStep;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDraftAdjustRequest;
import com.hourglass.dto.AiDraftAdjustResponse;
import com.hourglass.dto.AiUsage;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 确认台的自然语言调整：把「当前草稿 + 一句话要求」交给模型，只回字段补丁。
 *
 * <p>和拆分一样只改面前的草稿，不落库、不自动保存；用户看过「AI 改」标记后
 * 仍要手动点创建，最终写入走的还是原来的 apply 接口。
 *
 * <p>模型输出统一在服务端收口：字段白名单、枚举、日期、工时步进、
 * 候选 id 校验都在这里做，前端只负责把合法补丁合并到草稿上。
 */
@Service
public class AiDraftAdjustService {

    private static final int MAX_TITLE_TASK = 60;
    private static final int MAX_TITLE_CASE = 100;
    private static final int MAX_DESC = 1000;
    private static final int MAX_STEPS = 30;
    private static final int MAX_CHANGES = 35;
    /** 一次调整最多带多少条草稿：大表格草稿由前端只发勾选项并分批调整 */
    private static final int MAX_ITEMS = 60;
    /** 调整比整篇生成轻，但仍按人限流，避免连点把额度打空 */
    private static final long RATE_WINDOW_MS = 10L * 60L * 1000L;
    private static final int RATE_LIMIT = 30;
    private static final Map<String, long[]> RATE = new ConcurrentHashMap<String, long[]>();

    private static final List<String> PRIORITIES = Arrays.asList("P0", "P1", "P2", "P3");
    private static final List<String> ITEM_TYPES = Arrays.asList("task", "story", "bug");
    private static final List<String> SEVERITIES = Arrays.asList("blocker", "critical", "major", "minor");
    private static final List<String> CASE_TYPES = Arrays.asList(
            "functional", "api", "perf", "security", "compat", "usability");
    private static final List<String> STAGES = Arrays.asList("smoke", "regress", "accept", "system");

    private final AiConfigService configService;
    private final AiClient client;
    private final ObjectMapper om = new ObjectMapper();

    public AiDraftAdjustService(AiConfigService configService, AiClient client) {
        this.configService = configService;
        this.client = client;
    }

    public AiDraftAdjustResponse adjust(String userId, String workspaceId, AiDraftAdjustRequest req) {
        boolean caseKind = "case".equals(req.getKind());
        boolean attrKind = "attr".equals(req.getKind());
        if (req.getItems() == null || req.getItems().isEmpty()) {
            throw AppException.badRequest("没有可调整的草稿");
        }
        if (req.getItems().size() > MAX_ITEMS) {
            throw AppException.badRequest("一次最多调整 " + MAX_ITEMS + " 条草稿，请勾选少量后分批调整");
        }
        /* 先在内存里做一个 index 索引，回包只认请求里的下标 */
        Map<Integer, AiDraftAdjustRequest.Item> byIndex = new HashMap<Integer, AiDraftAdjustRequest.Item>();
        for (AiDraftAdjustRequest.Item item : req.getItems()) {
            if (item != null && item.getIndex() != null) {
                byIndex.put(item.getIndex(), item);
            }
        }
        if (byIndex.isEmpty()) {
            throw AppException.badRequest("没有可调整的草稿");
        }

        AiConfig cfg = configService.resolve(userId, workspaceId);
        String system = attrKind ? attrSystem() : (caseKind ? caseSystem() : taskSystem());
        String prompt = buildPrompt(req, caseKind, attrKind);
        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, system, prompt, true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiDraftAdjustResponse res = new AiDraftAdjustResponse();
        res.setUsage(AiUsage.of(reply));
        res.setReply(trimLine(root.path("reply").asText(""), 160));

        JsonNode arr = root.path("changes");
        if (!arr.isArray()) {
            throw new AppException(502, "AI 返回的结构里没有 changes 数组，请重试");
        }
        Map<String, AiDraftAdjustRequest.Option> owners = optionsById(req, true, false, false, false);
        Map<String, AiDraftAdjustRequest.Option> testOwners = optionsById(req, false, true, false, false);
        Map<String, AiDraftAdjustRequest.Option> categories = optionsById(req, false, false, true, false);
        Map<String, AiDraftAdjustRequest.Option> versions = optionsById(req, false, false, false, true);
        Map<String, AiDraftAdjustRequest.Option> demands = optionsById(req, false, false, false, false);

        Set<Integer> seen = new HashSet<Integer>();
        for (JsonNode node : arr) {
            if (res.getChanges().size() >= MAX_CHANGES) {
                break;
            }
            AiDraftAdjustResponse.Change change = new AiDraftAdjustResponse.Change();
            if (node.path("add").isObject()) {
                if (attrKind) {
                    /* 归因确认台不增删工作项：只改关联与负责人 */
                    continue;
                }
                Map<String, Object> add = caseKind
                        ? cleanCase(node.path("add"), null, true)
                        : cleanTask(node.path("add"), null, true, owners, testOwners, categories, versions, demands);
                if (!add.isEmpty()) {
                    change.setAdd(add);
                    res.getChanges().add(change);
                }
                continue;
            }
            int index = node.path("index").asInt(-1);
            AiDraftAdjustRequest.Item item = byIndex.get(index);
            if (item == null) {
                continue;
            }
            change.setIndex(index);
            if (node.path("remove").asBoolean(false)) {
                if (attrKind) {
                    continue;
                }
                change.setRemove(Boolean.TRUE);
                res.getChanges().add(change);
                continue;
            }
            JsonNode fields = node.path("fields");
            if (!fields.isObject()) {
                continue;
            }
            Map<String, Object> cleaned = attrKind
                    ? cleanAttr(fields, item, owners)
                    : (caseKind
                        ? cleanCase(fields, item, false)
                        : cleanTask(fields, item, false, owners, testOwners, categories, versions, demands));
            if (cleaned.isEmpty()) {
                continue;
            }
            change.setFields(cleaned);
            if (seen.add(index)) {
                res.getChanges().add(change);
            }
        }
        if (res.getChanges().isEmpty()) {
            throw new AppException(502, "AI 没有给出可用的调整，换个说法再试一次");
        }
        return res;
    }

    /* ---------- 提示词 ---------- */

    private static String taskSystem() {
        return "你在「AI 拆解确认台」里按用户的一句话要求，修改一批工作项草稿。\n"
                + "规则：\n"
                + "1. 只改用户明确要求改的字段和草稿，不要顺手润色没提到的内容，不要改变草稿条数。\n"
                + "2. 草稿用 index 标识（从 0 开始）；一条草稿要改多个字段时放进同一个 fields 对象。\n"
                + "3. 用户要求删除某条时输出 remove:true；要求补充新草稿时输出 add 对象。\n"
                + "4. 处理人、测试负责人、分类、版本、关联需求只能使用候选清单里的 id，禁止编造 id。\n"
                + "5. 优先级只能是 P0/P1/P2/P3；类型只能是 task/story/bug；严重度只能是 blocker/critical/major/minor。\n"
                + "6. 预计工时按天，0.5 的整数倍，范围 0.5~21；日期用 yyyy-MM-dd。\n"
                + "7. 要求本身做不到或有歧义时，不要瞎猜：changes 里可以只做能确定的部分，并在 reply 里说明。\n"
                + "8. 每处修改都应能在 reply 里用一句话概括，例如「第 2 条改为缺陷并由张伟处理」。\n"
                + "只输出 JSON，不要任何解释文字。\n"
                + "输出结构：{\"reply\":\"一句话说明改了什么\",\"changes\":[{\"index\":0,\"fields\":{\"priority\":\"P1\"}},"
                + "{\"index\":2,\"remove\":true},{\"add\":{\"title\":\"新工作项\",\"itemType\":\"task\",\"priority\":\"P2\"}}]}";
    }

    private static String caseSystem() {
        return "你在「AI 用例确认台」里按用户的一句话要求，修改一批测试用例草稿。\n"
                + "规则：\n"
                + "1. 只改用户明确要求改的字段和草稿，不要顺手重写没提到的步骤或预期，不要改变草稿条数。\n"
                + "2. 草稿用 index 标识（从 0 开始）；一条草稿要改多个字段时放进同一个 fields 对象。\n"
                + "3. 用户要求删除某条时输出 remove:true；要求补充新用例时输出 add 对象。\n"
                + "4. 步骤必须是 [{action, expected}] 数组，action 写具体操作，expected 写可观察结果；"
                + "用户只让改某一步时，把整组步骤按修改后的内容完整返回。\n"
                + "5. 优先级只能是 P0/P1/P2/P3；用例类型只能是 functional/api/perf/security/compat/usability；"
                + "阶段只能是 smoke/regress/accept/system。\n"
                + "6. 分类只能从候选分类名里原样挑一个；确实都不合适时给一个不超过 10 字的新名字。\n"
                + "7. 要求本身做不到或有歧义时，不要瞎猜：changes 里可以只做能确定的部分，并在 reply 里说明。\n"
                + "8. 每处修改都应能在 reply 里用一句话概括。\n"
                + "只输出 JSON，不要任何解释文字。\n"
                + "输出结构：{\"reply\":\"一句话说明改了什么\",\"changes\":[{\"index\":0,\"fields\":{\"priority\":\"P1\"}},"
                + "{\"index\":2,\"remove\":true},{\"add\":{\"title\":\"新用例\",\"priority\":\"P2\",\"steps\":[{\"action\":\"\",\"expected\":\"\"}]}}]}";
    }

    private static String attrSystem() {
        return "你在「关联归因确认台」里按用户的一句话要求，调整一批工作项到需求的关联建议。\n"
                + "规则：\n"
                + "1. 只改用户明确要求的工作项，不要改标题，不要增删工作项。\n"
                + "2. 每条工作项只能关联它自己的候选需求；demandId 必须来自该条的候选清单，禁止编造。\n"
                + "3. 用户要求调整负责人时，ownerUserId 只能使用候选人员清单里的 id。\n"
                + "4. 用户要求某条保持未关联时，输出 demandId 为空字符串；要求不动负责人时不要输出 ownerUserId。\n"
                + "5. 要求本身做不到或有歧义时，只做能确定的部分，并在 reply 里说明。\n"
                + "6. 每处修改都应能在 reply 里用一句话概括，例如「第 1、3 条关联到登录改造」。\n"
                + "只输出 JSON，不要任何解释文字。\n"
                + "输出结构：{\"reply\":\"一句话说明改了什么\",\"changes\":[{\"index\":0,\"fields\":{\"demandId\":\"d1\"}},"
                + "{\"index\":1,\"fields\":{\"demandId\":\"\",\"ownerUserId\":\"u2\"}}]}";
    }

    private String buildPrompt(AiDraftAdjustRequest req, boolean caseKind, boolean attrKind) {
        StringBuilder u = new StringBuilder();
        u.append("要调整的是：").append(attrKind ? "工作项关联归因建议" : (caseKind ? "测试用例草稿" : "工作项草稿")).append("\n");
        String source = trimLine(req.getSourceTitle(), 200);
        if (!source.isEmpty()) {
            u.append("来源：").append(source).append("\n");
        }
        u.append("用户要求：").append(trimLine(req.getText(), 500)).append("\n\n");
        u.append(attrKind ? "当前工作项与候选需求（JSON）：\n" : "当前草稿（JSON）：\n");
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        for (AiDraftAdjustRequest.Item it : req.getItems()) {
            if (it == null || it.getIndex() == null) {
                continue;
            }
            items.add(attrKind ? compactAttr(it) : (caseKind ? compactCase(it) : compactTask(it)));
        }
        try {
            u.append(om.writeValueAsString(items)).append("\n");
        } catch (Exception e) {
            throw new AppException(500, "草稿内容序列化失败，请重试");
        }
        AiDraftAdjustRequest.Options opt = req.getOptions();
        if (opt != null) {
            u.append("\n候选值（id 与名称）：\n");
            appendOptions(u, "处理人", opt.getOwners());
            appendOptions(u, "测试负责人", opt.getTestOwners());
            appendOptions(u, "分类", opt.getCategories());
            appendOptions(u, "版本", opt.getVersions());
            appendOptions(u, "关联需求", opt.getDemands());
            if (caseKind && opt.getModules() != null && !opt.getModules().isEmpty()) {
                u.append("- 已有分类名：").append(String.join("、", opt.getModules())).append("\n");
            }
        }
        u.append("\n请只输出 JSON 补丁。");
        return u.toString();
    }

    private static void appendOptions(StringBuilder u, String label, List<AiDraftAdjustRequest.Option> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        u.append("- ").append(label).append("：");
        int shown = Math.min(list.size(), 40);
        for (int i = 0; i < shown; i++) {
            AiDraftAdjustRequest.Option o = list.get(i);
            if (o == null || o.getId() == null) {
                continue;
            }
            if (i > 0) {
                u.append("、");
            }
            u.append(o.getId()).append("=").append(o.getName() == null ? "" : o.getName());
        }
        if (list.size() > shown) {
            u.append("（共 ").append(list.size()).append(" 个，以上为前 ").append(shown).append(" 个）");
        }
        u.append("\n");
    }

    private static Map<String, Object> compactTask(AiDraftAdjustRequest.Item it) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("index", it.getIndex());
        put(m, "title", it.getTitle());
        put(m, "description", cut(it.getDescription(), 300));
        put(m, "itemType", it.getItemType());
        put(m, "priority", it.getPriority());
        if (it.getOwnerUserId() != null || it.getOwner() != null) {
            m.put("ownerUserId", nvl(it.getOwnerUserId()));
            m.put("owner", nvl(it.getOwner()));
        }
        m.put("estimateDays", it.getEstimateDays());
        put(m, "startDate", it.getStartDate());
        put(m, "dueDate", it.getDueDate());
        if (it.getCategoryId() != null || it.getCategoryName() != null) {
            m.put("categoryId", nvl(it.getCategoryId()));
            m.put("categoryName", nvl(it.getCategoryName()));
        }
        if (it.getTestOwnerUserId() != null || it.getTestOwner() != null) {
            m.put("testOwnerUserId", nvl(it.getTestOwnerUserId()));
            m.put("testOwner", nvl(it.getTestOwner()));
        }
        if (it.getDemandId() != null || it.getDemandTitle() != null) {
            m.put("demandId", nvl(it.getDemandId()));
            m.put("demandTitle", nvl(it.getDemandTitle()));
        }
        if (it.getVersionId() != null || it.getVersionName() != null) {
            m.put("versionId", nvl(it.getVersionId()));
            m.put("versionName", nvl(it.getVersionName()));
        }
        put(m, "severity", it.getSeverity());
        m.put("dependsOnIndex", it.getDependsOnIndex() == null ? -1 : it.getDependsOnIndex());
        return m;
    }

    private static Map<String, Object> compactCase(AiDraftAdjustRequest.Item it) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("index", it.getIndex());
        put(m, "title", it.getTitle());
        put(m, "module", it.getModule());
        put(m, "priority", it.getPriority());
        put(m, "caseType", it.getCaseType());
        put(m, "stage", it.getStage());
        put(m, "precondition", cut(it.getPrecondition(), 300));
        put(m, "testData", cut(it.getTestData(), 200));
        if (it.getSteps() != null && !it.getSteps().isEmpty()) {
            List<Map<String, Object>> steps = new ArrayList<Map<String, Object>>();
            for (AiCaseStep s : it.getSteps()) {
                if (s == null) {
                    continue;
                }
                Map<String, Object> sm = new LinkedHashMap<String, Object>();
                sm.put("action", cut(s.getAction(), 200));
                sm.put("expected", cut(s.getExpected(), 200));
                steps.add(sm);
            }
            m.put("steps", steps);
        }
        return m;
    }

    private static Map<String, Object> compactAttr(AiDraftAdjustRequest.Item it) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("index", it.getIndex());
        put(m, "title", cut(it.getTitle(), 100));
        put(m, "projectName", it.getProjectName());
        m.put("demandId", nvl(it.getDemandId()));
        put(m, "demandTitle", it.getDemandTitle());
        m.put("ownerUserId", nvl(it.getOwnerUserId()));
        put(m, "owner", it.getOwner());
        List<Map<String, Object>> cands = new ArrayList<Map<String, Object>>();
        if (it.getCandidates() != null) {
            for (AiDraftAdjustRequest.Option c : it.getCandidates()) {
                if (c == null || c.getId() == null) {
                    continue;
                }
                Map<String, Object> cm = new LinkedHashMap<String, Object>();
                cm.put("demandId", c.getId());
                cm.put("title", cut(c.getName(), 100));
                cands.add(cm);
                if (cands.size() >= 10) {
                    break;
                }
            }
        }
        m.put("candidates", cands);
        return m;
    }

    /* ---------- 补丁清洗 ---------- */

    private Map<String, Object> cleanTask(JsonNode fields, AiDraftAdjustRequest.Item item, boolean adding,
                                          Map<String, AiDraftAdjustRequest.Option> owners,
                                          Map<String, AiDraftAdjustRequest.Option> testOwners,
                                          Map<String, AiDraftAdjustRequest.Option> categories,
                                          Map<String, AiDraftAdjustRequest.Option> versions,
                                          Map<String, AiDraftAdjustRequest.Option> demands) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        if (fields.has("title")) {
            String t = trimLine(fields.path("title").asText(""), MAX_TITLE_TASK);
            if (!t.isEmpty()) {
                out.put("title", t);
            }
        }
        if (fields.has("description")) {
            out.put("description", trimText(fields.path("description").asText(""), MAX_DESC));
        }
        if (fields.has("itemType")) {
            String v = lower(fields.path("itemType").asText(""));
            if (ITEM_TYPES.contains(v)) {
                out.put("itemType", v);
            }
        }
        if (fields.has("priority")) {
            String p = normalizePriority(fields.path("priority").asText(""));
            if (p != null) {
                out.put("priority", p);
            }
        }
        if (fields.has("ownerUserId")) {
            String id = fields.path("ownerUserId").asText("");
            AiDraftAdjustRequest.Option o = owners.get(id);
            if (o != null) {
                out.put("ownerUserId", o.getId());
                out.put("owner", o.getName());
            }
        }
        if (fields.has("estimateDays")) {
            Double d = parseDays(fields.get("estimateDays"));
            if (d != null) {
                out.put("estimateDays", d);
            }
        }
        if (fields.has("startDate")) {
            String v = isoDate(fields.path("startDate").asText(""));
            if (v != null) {
                out.put("startDate", v);
            }
        }
        if (fields.has("dueDate")) {
            String v = isoDate(fields.path("dueDate").asText(""));
            if (v != null) {
                out.put("dueDate", v);
            }
        }
        if (fields.has("categoryId")) {
            AiDraftAdjustRequest.Option o = categories.get(fields.path("categoryId").asText(""));
            if (o != null) {
                out.put("categoryId", o.getId());
                out.put("categoryName", o.getName());
            }
        }
        if (fields.has("testOwnerUserId")) {
            AiDraftAdjustRequest.Option o = testOwners.get(fields.path("testOwnerUserId").asText(""));
            if (o != null) {
                out.put("testOwnerUserId", o.getId());
                out.put("testOwner", o.getName());
            }
        }
        if (fields.has("demandId")) {
            AiDraftAdjustRequest.Option o = demands.get(fields.path("demandId").asText(""));
            if (o != null) {
                out.put("demandId", o.getId());
                out.put("demandTitle", o.getName());
            }
        }
        if (fields.has("versionId")) {
            AiDraftAdjustRequest.Option o = versions.get(fields.path("versionId").asText(""));
            if (o != null) {
                out.put("versionId", o.getId());
                out.put("versionName", o.getName());
            }
        }
        if (fields.has("severity")) {
            String v = lower(fields.path("severity").asText(""));
            if (SEVERITIES.contains(v)) {
                out.put("severity", v);
            }
        }
        if (fields.has("dependsOnIndex")) {
            JsonNode n = fields.get("dependsOnIndex");
            if (n != null && n.canConvertToInt()) {
                int d = n.asInt(-1);
                if (d >= -1 && d <= 29 && (item == null || d == -1 || d != item.getIndex())) {
                    out.put("dependsOnIndex", d);
                }
            }
        }
        if (adding) {
            if (!out.containsKey("title")) {
                return new LinkedHashMap<String, Object>();
            }
            if (!out.containsKey("itemType")) {
                out.put("itemType", "task");
            }
            if (!out.containsKey("priority")) {
                out.put("priority", "P2");
            }
            if (!out.containsKey("dependsOnIndex")) {
                out.put("dependsOnIndex", -1);
            }
        }
        return out;
    }

    private Map<String, Object> cleanCase(JsonNode fields, AiDraftAdjustRequest.Item item, boolean adding) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        if (fields.has("title")) {
            String t = trimLine(fields.path("title").asText(""), MAX_TITLE_CASE);
            if (!t.isEmpty()) {
                out.put("title", t);
            }
        }
        if (fields.has("module")) {
            out.put("module", trimLine(fields.path("module").asText(""), 50));
        }
        if (fields.has("priority")) {
            String p = normalizePriority(fields.path("priority").asText(""));
            if (p != null) {
                out.put("priority", p);
            }
        }
        if (fields.has("caseType")) {
            String v = lower(fields.path("caseType").asText(""));
            out.put("caseType", CASE_TYPES.contains(v) ? v : "");
        }
        if (fields.has("stage")) {
            String v = lower(fields.path("stage").asText(""));
            out.put("stage", STAGES.contains(v) ? v : "");
        }
        if (fields.has("precondition")) {
            out.put("precondition", trimText(fields.path("precondition").asText(""), MAX_DESC));
        }
        if (fields.has("testData")) {
            out.put("testData", trimText(fields.path("testData").asText(""), MAX_DESC));
        }
        if (fields.has("steps")) {
            List<Map<String, Object>> steps = cleanSteps(fields.get("steps"));
            if (!steps.isEmpty()) {
                out.put("steps", steps);
            }
        }
        if (adding) {
            if (!out.containsKey("title")) {
                return new LinkedHashMap<String, Object>();
            }
            if (!out.containsKey("priority")) {
                out.put("priority", "P2");
            }
        }
        return out;
    }

    private Map<String, Object> cleanAttr(JsonNode fields, AiDraftAdjustRequest.Item item,
                                          Map<String, AiDraftAdjustRequest.Option> owners) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        if (fields.has("demandId")) {
            String id = fields.path("demandId").asText("").trim();
            if (id.isEmpty()) {
                /* 用户明确要求保持未关联 */
                out.put("demandId", "");
            } else {
                AiDraftAdjustRequest.Option hit = null;
                if (item.getCandidates() != null) {
                    for (AiDraftAdjustRequest.Option c : item.getCandidates()) {
                        if (c != null && id.equals(c.getId())) {
                            hit = c;
                            break;
                        }
                    }
                }
                if (hit != null) {
                    out.put("demandId", hit.getId());
                    out.put("demandTitle", hit.getName());
                }
            }
        }
        if (fields.has("ownerUserId")) {
            String id = fields.path("ownerUserId").asText("").trim();
            if (id.isEmpty()) {
                out.put("ownerUserId", "");
            } else {
                AiDraftAdjustRequest.Option o = owners.get(id);
                if (o != null) {
                    out.put("ownerUserId", o.getId());
                    out.put("owner", o.getName());
                }
            }
        }
        return out;
    }

    private static List<Map<String, Object>> cleanSteps(JsonNode arr) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        if (arr == null || !arr.isArray()) {
            return out;
        }
        for (JsonNode n : arr) {
            if (out.size() >= MAX_STEPS || !n.isObject()) {
                break;
            }
            String action = trimText(n.path("action").asText(""), 200);
            String expected = trimText(n.path("expected").asText(""), 500);
            if (action.isEmpty() && expected.isEmpty()) {
                continue;
            }
            Map<String, Object> step = new LinkedHashMap<String, Object>();
            step.put("action", action);
            step.put("expected", expected);
            out.add(step);
        }
        return out;
    }

    private static Map<String, AiDraftAdjustRequest.Option> optionsById(AiDraftAdjustRequest req,
                                                                        boolean owners,
                                                                        boolean testOwners,
                                                                        boolean categories,
                                                                        boolean versions) {
        Map<String, AiDraftAdjustRequest.Option> map = new HashMap<String, AiDraftAdjustRequest.Option>();
        AiDraftAdjustRequest.Options opt = req.getOptions();
        if (opt == null) {
            return map;
        }
        List<AiDraftAdjustRequest.Option> source = owners ? opt.getOwners()
                : testOwners ? opt.getTestOwners()
                : categories ? opt.getCategories()
                : versions ? opt.getVersions()
                : opt.getDemands();
        if (source == null) {
            return map;
        }
        for (AiDraftAdjustRequest.Option o : source) {
            if (o != null && o.getId() != null) {
                map.put(o.getId(), o);
            }
        }
        return map;
    }

    /* ---------- 兜底工具 ---------- */

    static String normalizePriority(String value) {
        String s = value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
        if (PRIORITIES.contains(s)) {
            return s;
        }
        if (s.contains("0") || s.contains("紧急") || s.contains("最高")) {
            return "P0";
        }
        if (s.contains("1") || s.contains("高")) {
            return "P1";
        }
        if (s.contains("3") || s.contains("低")) {
            return "P3";
        }
        if (s.contains("2") || s.contains("中")) {
            return "P2";
        }
        return null;
    }

    private static Double parseDays(JsonNode n) {
        double d;
        if (n == null) {
            return null;
        }
        if (n.isNumber()) {
            d = n.asDouble();
        } else {
            try {
                d = Double.parseDouble(n.asText("").trim().replace("天", ""));
            } catch (NumberFormatException e) {
                return null;
            }
        }
        if (d < 0) {
            return null;
        }
        d = Math.min(d, 21.0);
        return Math.round(d * 2.0) / 2.0;
    }

    private static String isoDate(String value) {
        String s = value == null ? "" : value.trim();
        if (s.isEmpty()) {
            return "";
        }
        try {
            return LocalDate.parse(s).toString();
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static void put(Map<String, Object> m, String key, String value) {
        if (value != null && !value.trim().isEmpty()) {
            m.put(key, value.trim());
        }
    }

    private static String nvl(String s) {
        return s == null ? "" : s;
    }

    private static String lower(String s) {
        return s == null ? "" : s.trim().toLowerCase(Locale.ROOT);
    }

    private static String cut(String s, int max) {
        String t = trimText(s, max);
        return t;
    }

    /** 单行字段：折叠空白，避免标题里出现换行把卡片撑开 */
    private static String trimLine(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.replaceAll("\\s+", " ").trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    /** 多行字段：保留换行，只去掉首尾空白 */
    private static String trimText(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.trim();
        return t.length() > max ? t.substring(0, max) : t;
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
                throw new AppException(429, "调整太频繁了，请稍后再试");
            }
            slot[1]++;
        }
    }
}
