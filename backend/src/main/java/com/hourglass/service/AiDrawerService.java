package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiCaseIntentRequest;
import com.hourglass.dto.AiCaseIntentResponse;
import com.hourglass.dto.AiCaseStep;
import com.hourglass.dto.AiCaseStepsRequest;
import com.hourglass.dto.AiCaseStepsResponse;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDocIntentRequest;
import com.hourglass.dto.AiDocIntentResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.dto.AiVersionDescRequest;
import com.hourglass.dto.AiVersionDescResponse;
import com.hourglass.dto.AiVersionIntentRequest;
import com.hourglass.dto.AiVersionIntentResponse;
import com.hourglass.entity.Category;
import com.hourglass.mapper.CategoryMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 文档 / 版本 / 用例抽屉的 AI：一句话填表与版本说明、用例步骤草稿。
 *
 * <p>和需求、工作项意图同一条底线：只读当前表单与用户这句话，不编造日期、分类、
 * 优先级或系统能力；结果只回给表单，是否采用由用户决定。
 * 所有方法都先按项目写权限校验，再限流并调用模型。
 */
@Service
public class AiDrawerService {

    private static final int MAX_TEXT = 500;
    private static final int MAX_DOC_TITLE = 100;
    private static final int MAX_DOC_CATEGORY = 40;
    private static final int MAX_VERSION_NAME = 40;
    private static final int MAX_VERSION_DESC = 500;
    private static final int MAX_CASE_TITLE = 100;
    private static final int MAX_TAGS = 8;
    private static final int MAX_TAG = 16;
    private static final int MAX_PRECONDITION = 1000;
    private static final int MAX_STEPS = 8;
    private static final int MAX_ACTION = 200;
    private static final int MAX_EXPECTED = 500;

    private static final Set<String> DOC_TYPES = new HashSet<String>(
            Arrays.asList("requirement", "technical", "acceptance", "other"));
    /** 指定成员必须由用户选人，AI 只建议团队共享或仅自己 */
    private static final Set<String> DOC_VISIBILITY = new HashSet<String>(
            Arrays.asList("team", "personal"));
    private static final Set<String> PRIORITIES = new HashSet<String>(
            Arrays.asList("P0", "P1", "P2", "P3"));
    private static final Set<String> CASE_TYPES = new HashSet<String>(
            Arrays.asList("functional", "api", "perf", "security", "compat", "usability"));
    private static final Set<String> CASE_STAGES = new HashSet<String>(
            Arrays.asList("smoke", "regress", "accept", "system"));
    private static final Set<String> DESC_ACTIONS = new HashSet<String>(
            Arrays.asList("polish", "shorten", "expand"));

    /** 抽屉 AI 都很轻但按次计费：单人 10 分钟内最多 20 次 */
    private static final long RATE_WINDOW_MS = 10L * 60L * 1000L;
    private static final int RATE_LIMIT = 20;
    private static final Map<String, long[]> RATE = new ConcurrentHashMap<String, long[]>();

    private final AiConfigService configService;
    private final AiClient client;
    private final ProjectAccessService projectAccess;
    private final CategoryMapper categoryMapper;
    private final ObjectMapper om = new ObjectMapper();

    public AiDrawerService(AiConfigService configService, AiClient client,
                           ProjectAccessService projectAccess, CategoryMapper categoryMapper) {
        this.configService = configService;
        this.client = client;
        this.projectAccess = projectAccess;
        this.categoryMapper = categoryMapper;
    }

    public AiDocIntentResponse parseDoc(String userId, String workspaceId, AiDocIntentRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少解析内容");
        }
        String projectId = projectId(workspaceId, userId, req.getProjectId());
        String text = text(req.getText(), "先描述要建的文档再让 AI 填写");
        List<Category> categories = categoryMapper.selectByProject(workspaceId, projectId);
        AiConfig cfg = configService.resolve(userId, workspaceId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, docPrompt(), docUser(text, req, categories), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiDocIntentResponse res = new AiDocIntentResponse();
        res.setTitle(trim(root.path("title").asText(""), MAX_DOC_TITLE));
        res.setDocType(normalize(root.path("docType").asText(""), DOC_TYPES));
        res.setVisibility(normalize(root.path("visibility").asText(""), DOC_VISIBILITY));
        res.setNote(trim(root.path("note").asText(""), 160));
        res.setUsage(AiUsage.of(reply));

        Category category = matchCategory(categories, root.path("categoryName").asText(""));
        if (category != null) {
            res.setCategoryId(category.getId());
            res.setCategoryName(category.getName());
        }
        if (res.getTitle().isEmpty() && res.getCategoryId().isEmpty()
                && res.getDocType().isEmpty() && res.getVisibility().isEmpty()) {
            throw new AppException(502, "AI 没有解析出可填入的字段，换一种说法再试");
        }
        return res;
    }

    public AiVersionIntentResponse parseVersion(String userId, String workspaceId, AiVersionIntentRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少解析内容");
        }
        projectId(workspaceId, userId, req.getProjectId());
        String text = text(req.getText(), "先描述这个版本再让 AI 填写");
        AiConfig cfg = configService.resolve(userId, workspaceId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, versionPrompt(), versionUser(text, req), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiVersionIntentResponse res = new AiVersionIntentResponse();
        res.setName(trim(root.path("name").asText(""), MAX_VERSION_NAME));
        res.setDescription(block(root.path("description").asText(""), MAX_VERSION_DESC));
        res.setStartDate(normalizeDate(root.path("startDate").asText("")));
        res.setTargetDate(normalizeDate(root.path("targetDate").asText("")));
        res.setNote(trim(root.path("note").asText(""), 160));
        res.setUsage(AiUsage.of(reply));

        if (res.getName().isEmpty() && res.getDescription().isEmpty()
                && res.getStartDate().isEmpty() && res.getTargetDate().isEmpty()) {
            throw new AppException(502, "AI 没有解析出可填入的字段，换一种说法再试");
        }
        return res;
    }

    public AiCaseIntentResponse parseCase(String userId, String workspaceId, AiCaseIntentRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少解析内容");
        }
        projectId(workspaceId, userId, req.getProjectId());
        String text = text(req.getText(), "先描述这条用例再让 AI 填写");
        AiConfig cfg = configService.resolve(userId, workspaceId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, casePrompt(), caseUser(text, req), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiCaseIntentResponse res = new AiCaseIntentResponse();
        res.setTitle(trim(root.path("title").asText(""), MAX_CASE_TITLE));
        res.setPriority(normalizeUpperCase(root.path("priority").asText(""), PRIORITIES));
        res.setCaseType(normalize(root.path("caseType").asText(""), CASE_TYPES));
        res.setStage(normalize(root.path("stage").asText(""), CASE_STAGES));
        res.setTags(tags(root.path("tags").asText("")));
        res.setPrecondition(block(root.path("precondition").asText(""), MAX_PRECONDITION));
        res.setNote(trim(root.path("note").asText(""), 160));
        res.setUsage(AiUsage.of(reply));

        if (res.getTitle().isEmpty() && res.getPriority().isEmpty() && res.getCaseType().isEmpty()
                && res.getStage().isEmpty() && res.getTags().isEmpty() && res.getPrecondition().isEmpty()) {
            throw new AppException(502, "AI 没有解析出可填入的字段，换一种说法再试");
        }
        return res;
    }

    public AiVersionDescResponse versionDesc(String userId, String workspaceId, AiVersionDescRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少改写内容");
        }
        projectId(workspaceId, userId, req.getProjectId());
        String name = trim(req.getName(), MAX_VERSION_NAME);
        if (name.isEmpty()) {
            throw AppException.badRequest("先填写版本名称再让 AI 改写说明");
        }
        String current = block(req.getCurrent(), 2000);
        if (current.isEmpty()) {
            throw AppException.badRequest("先写一两句版本说明，再让 AI 润色或精简");
        }
        String action = normalize(req.getAction(), DESC_ACTIONS);
        if (action.isEmpty()) {
            action = "polish";
        }
        AiConfig cfg = configService.resolve(userId, workspaceId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, descPrompt(action), descUser(name, current), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiVersionDescResponse res = new AiVersionDescResponse();
        res.setDescription(block(root.path("description").asText(""), MAX_VERSION_DESC));
        res.setNote(trim(root.path("note").asText(""), 160));
        res.setUsage(AiUsage.of(reply));
        if (res.getDescription().isEmpty()) {
            throw new AppException(502, "AI 没有生成可用的版本说明，补充一点信息再试");
        }
        return res;
    }

    public AiCaseStepsResponse caseSteps(String userId, String workspaceId, AiCaseStepsRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少生成内容");
        }
        projectId(workspaceId, userId, req.getProjectId());
        String title = trim(req.getTitle(), MAX_CASE_TITLE);
        if (title.isEmpty()) {
            throw AppException.badRequest("先填写用例标题再让 AI 生成步骤");
        }
        String precondition = block(req.getPrecondition(), MAX_PRECONDITION);
        String existing = block(req.getExisting(), 2000);
        int count = req.getCount() == null ? 6 : Math.max(1, Math.min(MAX_STEPS, req.getCount()));
        AiConfig cfg = configService.resolve(userId, workspaceId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, stepsPrompt(count), stepsUser(title, precondition, existing), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiCaseStepsResponse res = new AiCaseStepsResponse();
        res.setSteps(readSteps(root.path("steps")));
        res.setNote(trim(root.path("note").asText(""), 160));
        res.setUsage(AiUsage.of(reply));
        if (res.getSteps().isEmpty()) {
            throw new AppException(502, "AI 没有生成可用的步骤，补充一点测试范围再试");
        }
        return res;
    }

    private String projectId(String workspaceId, String userId, String raw) {
        String projectId = trim(raw, 32);
        if (projectId.isEmpty()) {
            throw AppException.badRequest("先选择所属项目再让 AI 填写");
        }
        projectAccess.assertWrite(workspaceId, userId, projectId);
        return projectId;
    }

    private String text(String raw, String emptyMsg) {
        String text = trim(raw, MAX_TEXT);
        if (text.isEmpty()) {
            throw AppException.badRequest(emptyMsg);
        }
        return text;
    }

    private static String docPrompt() {
        return "你是资深产品经理与文档负责人，负责把用户的一句话解析成新建文档表单字段。\n"
                + "硬性要求：\n"
                + "1. 只提取用户明确表达的信息，绝不编造分类、文档类型或可见范围。\n"
                + "2. title 不超过 100 字，写成名词性短语，包含主题与文档形态（如技术方案、验收说明）。\n"
                + "3. categoryName 只在用户明确提到模块、分类或功能域时填写一个词，必须来自当前项目已有分类；不确定就留空。\n"
                + "4. docType 只能是 requirement / technical / acceptance / other；判断不了就留空。\n"
                + "5. visibility 只能是 team（团队共享）或 personal（仅自己）；用户提到指定成员时留空，并在 note 说明需要手动选人。\n"
                + "6. 当前表单已有内容时：用户没有要求修改的字段留空，不要重复生成或改写；用户明确要求修改时才输出新值。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String docUser(String text, AiDocIntentRequest req, List<Category> categories) {
        StringBuilder sb = new StringBuilder();
        sb.append("用户这句话：\n---\n").append(text).append("\n---\n");
        sb.append("\n当前表单内容（未填写的字段为空）：\n");
        sb.append("文档名称：").append(nz(req.getTitle())).append("\n");
        sb.append("分类：").append(nz(req.getCategoryName())).append("\n");
        sb.append("文档类型：").append(nz(req.getDocType())).append("\n");
        sb.append("可见范围：").append(nz(req.getVisibility())).append("\n");
        sb.append("\n项目已有分类（categoryName 只能从这里原样挑一个）：");
        if (categories == null || categories.isEmpty()) {
            sb.append("（无，categoryName 留空）");
        } else {
            int n = 0;
            for (Category c : categories) {
                if (c == null || c.getName() == null || c.getName().trim().isEmpty()) {
                    continue;
                }
                if (n > 0) {
                    sb.append("、");
                }
                sb.append(c.getName().trim());
                if (++n >= 80) {
                    break;
                }
            }
        }
        sb.append("\n");
        return sb.append("请输出 JSON：{\"title\":\"\",\"categoryName\":\"\",\"docType\":\"\","
                + "\"visibility\":\"\",\"note\":\"\"}").toString();
    }

    private static String versionPrompt() {
        return "你是资深研发负责人，负责把用户的一句话解析成新建版本表单字段。\n"
                + "硬性要求：\n"
                + "1. 只提取用户明确表达的信息，绝不编造版本名称、日期或交付内容。\n"
                + "2. name 不超过 40 字，保留用户给出的版本号或批次名；用户没说就留空。\n"
                + "3. description 整理成 1–3 段中文，写清这一版交付什么、面向谁；不要 Markdown 代码围栏，不要以“说明：”开头。\n"
                + "4. startDate / targetDate 只在用户明确给出日期时输出 yyyy-MM-dd；不要从“月底”“下周”这类相对说法推断，不确定就留空。\n"
                + "5. 当前表单已有内容时：用户没有要求修改的字段留空，不要重复生成或改写。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String versionUser(String text, AiVersionIntentRequest req) {
        StringBuilder sb = new StringBuilder();
        sb.append("用户这句话：\n---\n").append(text).append("\n---\n");
        sb.append("\n当前表单内容（未填写的字段为空）：\n");
        sb.append("版本名称：").append(nz(req.getName())).append("\n");
        sb.append("版本说明：").append(nz(req.getDescription())).append("\n");
        sb.append("计划开始日期：").append(nz(req.getStartDate())).append("\n");
        sb.append("目标发布日期：").append(nz(req.getTargetDate())).append("\n");
        return sb.append("请输出 JSON：{\"name\":\"\",\"description\":\"\",\"startDate\":\"\","
                + "\"targetDate\":\"\",\"note\":\"\"}").toString();
    }

    private static String casePrompt() {
        return "你是资深测试负责人，负责把用户的一句话解析成新建测试用例表单字段。\n"
                + "硬性要求：\n"
                + "1. 只提取用户明确表达的信息，绝不编造系统模块、接口或业务规则。\n"
                + "2. title 不超过 100 字，按「对象 + 条件 + 预期」写成一条可执行的用例标题。\n"
                + "3. priority 只能是 P0 / P1 / P2 / P3：用户明确说阻塞、核心、必须回归才给 P0/P1，明确说边缘、有空再测给 P3，否则留空。\n"
                + "4. caseType 只能是 functional / api / perf / security / compat / usability；判断不了就留空。\n"
                + "5. stage 只能是 smoke / regress / accept / system；判断不了就留空（表示不限定）。\n"
                + "6. tags 只在用户明确给出主题词时输出，最多 8 个、用空格分隔、每个不超过 16 字。\n"
                + "7. precondition 只在用户明确给出数据准备或环境要求时填写，不超过 1000 字。\n"
                + "8. 当前表单已有内容时：用户没有要求修改的字段留空，不要重复生成或改写。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String caseUser(String text, AiCaseIntentRequest req) {
        StringBuilder sb = new StringBuilder();
        sb.append("用户这句话：\n---\n").append(text).append("\n---\n");
        sb.append("\n当前表单内容（未填写的字段为空）：\n");
        sb.append("用例标题：").append(nz(req.getTitle())).append("\n");
        sb.append("优先级：").append(nz(req.getPriority())).append("\n");
        sb.append("用例类型：").append(nz(req.getCaseType())).append("\n");
        sb.append("适用阶段：").append(nz(req.getStage())).append("\n");
        sb.append("标签：").append(nz(req.getTags())).append("\n");
        sb.append("前置条件：").append(nz(req.getPrecondition())).append("\n");
        return sb.append("请输出 JSON：{\"title\":\"\",\"priority\":\"\",\"caseType\":\"\","
                + "\"stage\":\"\",\"tags\":\"\",\"precondition\":\"\",\"note\":\"\"}").toString();
    }

    private static String descPrompt(String action) {
        StringBuilder sb = new StringBuilder();
        sb.append("你是资深版本负责人，负责改写一个版本的说明。\n")
                .append("硬性要求：\n")
                .append("1. 只依据给出的版本名称与当前说明，绝不新增未提及的功能、模块或日期。\n")
                .append("2. 保留当前说明里的全部事实；没有把握的内容不要写。\n")
                .append("3. 输出直接可粘贴的中文段落，不要 Markdown 代码围栏，不要以“说明：”开头，不超过 500 字。\n");
        if ("shorten".equals(action)) {
            sb.append("4. 本次目标是精简：压成 1 段、不超过 120 字，只留交付目标与关键范围。\n");
        } else if ("expand".equals(action)) {
            sb.append("4. 本次目标是扩写：在事实不变的前提下展开成 2–3 段，补上范围与影响的表述，但不要编造具体功能。\n");
        } else {
            sb.append("4. 本次目标是润色：改成通顺、结构清楚的 1–3 段，不改变原意。\n");
        }
        return sb.append("只输出 JSON，不要任何解释文字。").toString();
    }

    private static String descUser(String name, String current) {
        return "版本名称：" + name + "\n"
                + "当前说明：\n---\n" + current + "\n---\n"
                + "请输出 JSON：{\"description\":\"\",\"note\":\"\"}";
    }

    private static String stepsPrompt(int count) {
        return "你是资深测试工程师，负责为一条测试用例编写执行步骤。\n"
                + "硬性要求：\n"
                + "1. 只依据给出的用例标题与前置条件，不编造未提及的系统模块、接口或业务规则。\n"
                + "2. 生成 " + count + " 步左右（1–" + MAX_STEPS + " 步），按真实操作顺序推进，每步只做一件事。\n"
                + "3. action 不超过 200 字，写清操作对象与动作；expected 不超过 500 字，写可观察的结果（页面变化、提示、数据状态）。\n"
                + "4. 最后一步要能直接验证标题里的预期；信息不足时给保守的通用步骤，并在 note 说明还需要补充什么。\n"
                + "5. 若给出了已有步骤，只补充缺失部分，不要重复已有操作。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String stepsUser(String title, String precondition, String existing) {
        StringBuilder sb = new StringBuilder();
        sb.append("用例标题：").append(title).append("\n");
        sb.append("前置条件：\n---\n").append(precondition.isEmpty() ? "（未填写）" : precondition).append("\n---\n");
        if (!existing.isEmpty()) {
            sb.append("已有步骤（不要重复）：\n---\n").append(existing).append("\n---\n");
        }
        return sb.append("请输出 JSON：{\"steps\":[{\"action\":\"\",\"expected\":\"\"}],\"note\":\"\"}").toString();
    }

    private static List<AiCaseStep> readSteps(JsonNode arr) {
        List<AiCaseStep> out = new ArrayList<AiCaseStep>();
        if (!arr.isArray()) {
            return out;
        }
        for (JsonNode n : arr) {
            String action = trim(n.path("action").asText(""), MAX_ACTION);
            String expected = trim(n.path("expected").asText(""), MAX_EXPECTED);
            if (action.isEmpty()) {
                continue;
            }
            AiCaseStep step = new AiCaseStep();
            step.setAction(action);
            step.setExpected(expected);
            out.add(step);
            if (out.size() >= MAX_STEPS) {
                break;
            }
        }
        return out;
    }

    private static Category matchCategory(List<Category> categories, String name) {
        String wanted = trim(name, MAX_DOC_CATEGORY);
        if (wanted.isEmpty() || categories == null) {
            return null;
        }
        for (Category c : categories) {
            if (c != null && c.getName() != null
                    && c.getName().trim().toLowerCase(Locale.ROOT).equals(wanted.toLowerCase(Locale.ROOT))) {
                return c;
            }
        }
        return null;
    }

    private static String tags(String raw) {
        if (raw == null) {
            return "";
        }
        Set<String> seen = new HashSet<String>();
        StringBuilder sb = new StringBuilder();
        int n = 0;
        for (String part : raw.split("[\\s,，、;；]+")) {
            String tag = part.trim();
            if (tag.isEmpty()) {
                continue;
            }
            tag = tag.length() > MAX_TAG ? tag.substring(0, MAX_TAG) : tag;
            if (!seen.add(tag)) {
                continue;
            }
            if (n > 0) {
                sb.append(" ");
            }
            sb.append(tag);
            if (++n >= MAX_TAGS) {
                break;
            }
        }
        return sb.toString();
    }

    private static String normalize(String raw, Set<String> allowed) {
        String v = trim(raw, 16);
        return allowed.contains(v) ? v : "";
    }

    private static String normalizeUpperCase(String raw, Set<String> allowed) {
        String v = trim(raw, 8).toUpperCase(Locale.ROOT);
        return allowed.contains(v) ? v : "";
    }

    private static String normalizeDate(String raw) {
        String v = trim(raw, 10);
        if (!v.matches("\\d{4}-\\d{2}-\\d{2}")) {
            return "";
        }
        try {
            int year = LocalDate.parse(v).getYear();
            return year >= 2000 && year <= 2100 ? v : "";
        } catch (RuntimeException e) {
            return "";
        }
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
                throw new AppException(429, "生成太频繁了，请稍后再试");
            }
            slot[1]++;
        }
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }

    private static String trim(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.replaceAll("\\s+", " ").trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    /** 描述保留分段：压成一行会丢掉「范围 / 影响」结构 */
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
