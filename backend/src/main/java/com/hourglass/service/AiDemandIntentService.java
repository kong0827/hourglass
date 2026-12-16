package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDemandFromCaseRequest;
import com.hourglass.dto.AiDemandFromTaskRequest;
import com.hourglass.dto.AiDemandIntentRequest;
import com.hourglass.dto.AiDemandIntentResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.Category;
import com.hourglass.mapper.CategoryMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 一句话填需求：把自然语言解析成需求表单的字段草稿。
 *
 * <p>和字段级草稿同一条底线：只读当前表单与用户这句话，不编造日期、来源、分类或优先级；
 * 结果只回给表单，采用与否由用户决定。分类只匹配项目里已有的分类，不新建。
 */
@Service
public class AiDemandIntentService {

    private static final int MAX_TEXT = 500;
    private static final int MAX_TITLE = 80;
    private static final int MAX_DESC = 2000;
    private static final int MAX_TASK_TITLE = 200;
    private static final int MAX_TASK_DESC = 4000;
    private static final int MAX_HINT = 500;
    private static final int MAX_SOURCE = 40;
    private static final int MAX_CATEGORY = 40;

    private static final Set<String> KINDS = new HashSet<String>(
            Arrays.asList("新功能", "体验优化", "缺陷", "其他"));
    private static final Set<String> PRIORITIES = new HashSet<String>(
            Arrays.asList("P0", "P1", "P2", "P3"));

    /** 一句话解析很轻但按次计费：单人 10 分钟内最多 20 次 */
    private static final long RATE_WINDOW_MS = 10L * 60L * 1000L;
    private static final int RATE_LIMIT = 20;
    private static final Map<String, long[]> RATE = new ConcurrentHashMap<String, long[]>();

    private final AiConfigService configService;
    private final AiClient client;
    private final ProjectAccessService projectAccess;
    private final CategoryMapper categoryMapper;
    private final ObjectMapper om = new ObjectMapper();

    public AiDemandIntentService(AiConfigService configService, AiClient client,
                                 ProjectAccessService projectAccess, CategoryMapper categoryMapper) {
        this.configService = configService;
        this.client = client;
        this.projectAccess = projectAccess;
        this.categoryMapper = categoryMapper;
    }

    public AiDemandIntentResponse parse(String userId, String workspaceId, AiDemandIntentRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少解析内容");
        }
        String projectId = trim(req.getProjectId(), 32);
        if (projectId.isEmpty()) {
            throw AppException.badRequest("先选择所属项目再让 AI 填写");
        }
        projectAccess.assertWrite(workspaceId, userId, projectId);

        String text = trim(req.getText(), MAX_TEXT);
        if (text.isEmpty()) {
            throw AppException.badRequest("先输入一句话再让 AI 填写");
        }
        AiConfig cfg = configService.resolve(userId, workspaceId);
        List<Category> categories = categoryMapper.selectByProject(workspaceId, projectId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, systemPrompt(), userPrompt(text, req, categories), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiDemandIntentResponse res = new AiDemandIntentResponse();
        res.setTitle(trim(root.path("title").asText(""), MAX_TITLE));
        res.setDescription(block(root.path("description").asText(""), MAX_DESC));
        res.setAcceptance(block(root.path("acceptance").asText(""), MAX_DESC));
        res.setItemKind(normalizeKind(root.path("itemKind").asText("")));
        res.setPriority(normalizePriority(root.path("priority").asText("")));
        res.setExpectDate(normalizeDate(root.path("expectDate").asText("")));
        res.setSource(trim(root.path("source").asText(""), MAX_SOURCE));
        res.setNote(trim(root.path("note").asText(""), 160));
        res.setUsage(AiUsage.of(reply));

        Category category = matchCategory(categories, root.path("categoryName").asText(""));
        if (category != null) {
            res.setCategoryId(category.getId());
            res.setCategoryName(category.getName());
        }

        if (res.getTitle().isEmpty() && res.getDescription().isEmpty() && res.getAcceptance().isEmpty()
                && res.getItemKind().isEmpty() && res.getPriority().isEmpty() && res.getExpectDate().isEmpty()
                && res.getSource().isEmpty() && res.getCategoryId().isEmpty()) {
            throw new AppException(502, "AI 没有解析出可填入的字段，换一种说法再试");
        }
        return res;
    }

    /** 按工作项起草关联需求：只读工作项标题/描述与搜索补充词，不落库，字段回给新建表单确认 */
    public AiDemandIntentResponse draftFromTask(String userId, String workspaceId, AiDemandFromTaskRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少工作项内容");
        }
        String projectId = trim(req.getProjectId(), 32);
        if (projectId.isEmpty()) {
            throw AppException.badRequest("先选择所属项目再让 AI 起草需求");
        }
        projectAccess.assertWrite(workspaceId, userId, projectId);

        String taskTitle = trim(req.getTitle(), MAX_TASK_TITLE);
        if (taskTitle.isEmpty()) {
            throw AppException.badRequest("先填写工作项标题再让 AI 起草需求");
        }
        String taskDesc = block(req.getDescription(), MAX_TASK_DESC);
        String hint = trim(req.getHint(), MAX_HINT);
        AiConfig cfg = configService.resolve(userId, workspaceId);
        List<Category> categories = categoryMapper.selectByProject(workspaceId, projectId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, taskSystemPrompt(),
                taskUserPrompt(taskTitle, taskDesc, hint, categories), true);
        return buildDraft(reply, taskTitle, categories);
    }

    /** 按测试用例起草关联需求：只读用例标题/前置条件/步骤与搜索补充词，不落库，字段回给新建表单确认 */
    public AiDemandIntentResponse draftFromCase(String userId, String workspaceId, AiDemandFromCaseRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少测试用例内容");
        }
        String projectId = trim(req.getProjectId(), 32);
        if (projectId.isEmpty()) {
            throw AppException.badRequest("先选择所属项目再让 AI 起草需求");
        }
        projectAccess.assertWrite(workspaceId, userId, projectId);

        String caseTitle = trim(req.getTitle(), MAX_TASK_TITLE);
        if (caseTitle.isEmpty()) {
            throw AppException.badRequest("先填写测试用例标题再让 AI 起草需求");
        }
        String precondition = block(req.getPrecondition(), MAX_TASK_DESC);
        String steps = block(req.getSteps(), MAX_TASK_DESC);
        String hint = trim(req.getHint(), MAX_HINT);
        AiConfig cfg = configService.resolve(userId, workspaceId);
        List<Category> categories = categoryMapper.selectByProject(workspaceId, projectId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, caseSystemPrompt(),
                caseUserPrompt(caseTitle, precondition, steps, hint, categories), true);
        return buildDraft(reply, caseTitle, categories);
    }

    /** 工作项 / 测试用例起草共用：解析模型 JSON，标题缺失时退回来源标题，分类只匹配已有分类 */
    private AiDemandIntentResponse buildDraft(AiClient.Reply reply, String sourceTitle, List<Category> categories) {
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiDemandIntentResponse res = new AiDemandIntentResponse();
        String aiTitle = trim(root.path("title").asText(""), MAX_TITLE);
        res.setTitle(aiTitle.isEmpty() ? sourceTitle : aiTitle);
        res.setDescription(block(root.path("description").asText(""), MAX_DESC));
        res.setAcceptance(block(root.path("acceptance").asText(""), MAX_DESC));
        res.setItemKind(normalizeKind(root.path("itemKind").asText("")));
        res.setPriority(normalizePriority(root.path("priority").asText("")));
        res.setNote(trim(root.path("note").asText(""), 160));
        res.setUsage(AiUsage.of(reply));

        Category category = matchCategory(categories, root.path("categoryName").asText(""));
        if (category != null) {
            res.setCategoryId(category.getId());
            res.setCategoryName(category.getName());
        }

        if (aiTitle.isEmpty() && res.getDescription().isEmpty() && res.getAcceptance().isEmpty()
                && res.getItemKind().isEmpty() && res.getPriority().isEmpty() && category == null) {
            throw new AppException(502, "AI 没有起草出可用的需求内容，换一种方式再试");
        }
        return res;
    }

    private static String systemPrompt() {
        return "你是资深产品经理，负责把用户的一句话需求解析成需求池表单字段。\n"
                + "硬性要求：\n"
                + "1. 只提取用户明确表达的信息，绝不编造日期、来源、分类、优先级或业务规则。\n"
                + "2. title 不超过 80 字，动词开头、包含具体对象，写成一条可执行的需求标题。\n"
                + "3. description 整理成 1–3 段中文，写清背景、用户场景与期望结果，可直接粘贴；不要 Markdown 代码围栏，不要以“描述：”开头。\n"
                + "4. acceptance 输出 3–6 条可验证的验收标准，每条一行、不超过 40 字；用户没有给出可核对目标时留空字符串。\n"
                + "5. itemKind 只能是 新功能 / 体验优化 / 缺陷 / 其他；判断不了就留空。\n"
                + "6. priority 只能是 P0 / P1 / P2 / P3：用户明确说阻塞、紧急、必须做才给 P0/P1，明确说有空再做给 P3，否则留空。\n"
                + "7. expectDate 只在用户明确给出日期时输出 yyyy-MM-dd；不要从“月底”“下周”这类相对说法推断，不确定就留空。\n"
                + "8. source 只在用户说出提出人、部门或渠道时填写，不超过 40 字。\n"
                + "9. categoryName 只在用户明确提到模块、分类或功能域时填写一个词，必须来自当前项目已有分类；不确定就留空。\n"
                + "10. 当前表单已有内容时：用户没有要求修改的字段留空，不要重复生成或改写；用户明确要求修改时才输出新值。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String userPrompt(String text, AiDemandIntentRequest req, List<Category> categories) {
        StringBuilder sb = new StringBuilder();
        sb.append("用户这句话：\n---\n").append(text).append("\n---\n");
        sb.append("\n当前表单内容（未填写的字段为空）：\n");
        sb.append("标题：").append(nz(req.getTitle())).append("\n");
        sb.append("描述：").append(nz(req.getDescription())).append("\n");
        sb.append("验收标准：").append(nz(req.getAcceptText())).append("\n");
        sb.append("需求类型：").append(nz(req.getItemKind())).append("\n");
        sb.append("优先级：").append(nz(req.getPriority())).append("\n");
        sb.append("期望交付日期：").append(nz(req.getExpectDate())).append("\n");
        sb.append("来源：").append(nz(req.getSource())).append("\n");
        sb.append("分类：").append(nz(req.getCategoryName())).append("\n");
        sb.append("\n项目已有分类（categoryName 只能从这里原样挑一个）：");
        appendCategories(sb, categories);
        sb.append("\n");
        return sb.append("请输出 JSON：{\"title\":\"\",\"description\":\"\",\"acceptance\":\"\","
                + "\"itemKind\":\"\",\"priority\":\"\",\"expectDate\":\"\",\"source\":\"\","
                + "\"categoryName\":\"\",\"note\":\"\"}").toString();
    }

    private static String taskSystemPrompt() {
        return "你是资深产品经理，负责根据一条已有的工作项起草关联需求池的需求草稿。\n"
                + "硬性要求：\n"
                + "1. 只依据工作项标题、描述与补充线索整理，不编造业务规则、数字、日期、来源或负责人；信息不足时用通用但克制的表述。\n"
                + "2. title 不超过 80 字，动词开头、包含具体对象，写清这条需求要达成什么；不要加“需求：”前缀。\n"
                + "3. description 整理成 1–3 段中文，写清背景、使用场景与期望结果，可直接粘贴；不要 Markdown 代码围栏，不要以“描述：”开头。\n"
                + "4. acceptance 输出 3–6 条可验证的验收标准，每条一行、不超过 40 字；工作项是缺陷时包含复现与验证口径。\n"
                + "5. itemKind 只能是 新功能 / 体验优化 / 缺陷 / 其他，按内容选择最贴近的一项。\n"
                + "6. priority 只能是 P0 / P1 / P2 / P3：只有工作项明确体现阻塞、紧急或明确低优先级时才填，否则留空。\n"
                + "7. categoryName 必须来自当前项目已有分类，不确定就留空。\n"
                + "8. note 用一句话说明起草依据或需要用户确认的假设，不超过 60 字。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String taskUserPrompt(String title, String description, String hint, List<Category> categories) {
        StringBuilder sb = new StringBuilder();
        sb.append("工作项标题：\n---\n").append(title).append("\n---\n");
        sb.append("工作项描述：\n---\n").append(description.isEmpty() ? "（无）" : description).append("\n---\n");
        if (!hint.isEmpty()) {
            sb.append("补充线索（用户在关联需求搜索框里输入的内容，可选参考，不需要原样放进标题）：\n---\n")
                    .append(hint).append("\n---\n");
        }
        sb.append("\n项目已有分类（categoryName 只能从这里原样挑一个）：");
        appendCategories(sb, categories);
        sb.append("\n");
        return sb.append("请输出 JSON：{\"title\":\"\",\"description\":\"\",\"acceptance\":\"\","
                + "\"itemKind\":\"\",\"priority\":\"\",\"categoryName\":\"\",\"note\":\"\"}").toString();
    }

    private static String caseSystemPrompt() {
        return "你是资深产品经理，负责根据一条已有的测试用例起草关联需求池的需求草稿。\n"
                + "硬性要求：\n"
                + "1. 只依据测试用例标题、前置条件、执行步骤与补充线索整理，不编造业务规则、数字、日期、来源或负责人；信息不足时用通用但克制的表述。\n"
                + "2. title 不超过 80 字，动词开头、包含具体对象，写清这条需求要达成什么；不要加“需求：”前缀。\n"
                + "3. description 整理成 1–3 段中文，写清被测场景、期望行为与价值，可直接粘贴；不要 Markdown 代码围栏，不要以“描述：”开头。\n"
                + "4. acceptance 输出 3–6 条可验证的验收标准，每条一行、不超过 40 字；优先吸收用例步骤里的关键断言。\n"
                + "5. itemKind 只能是 新功能 / 体验优化 / 缺陷 / 其他，按内容选择最贴近的一项。\n"
                + "6. priority 只能是 P0 / P1 / P2 / P3：只有用例明确体现阻塞、紧急或明确低优先级时才填，否则留空。\n"
                + "7. categoryName 必须来自当前项目已有分类，不确定就留空。\n"
                + "8. note 用一句话说明起草依据或需要用户确认的假设，不超过 60 字。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String caseUserPrompt(String title, String precondition, String steps, String hint,
                                         List<Category> categories) {
        StringBuilder sb = new StringBuilder();
        sb.append("测试用例标题：\n---\n").append(title).append("\n---\n");
        sb.append("前置条件：\n---\n").append(precondition.isEmpty() ? "（无）" : precondition).append("\n---\n");
        sb.append("执行步骤与预期：\n---\n").append(steps.isEmpty() ? "（无）" : steps).append("\n---\n");
        if (!hint.isEmpty()) {
            sb.append("补充线索（用户在关联需求搜索框里输入的内容，可选参考，不需要原样放进标题）：\n---\n")
                    .append(hint).append("\n---\n");
        }
        sb.append("\n项目已有分类（categoryName 只能从这里原样挑一个）：");
        appendCategories(sb, categories);
        sb.append("\n");
        return sb.append("请输出 JSON：{\"title\":\"\",\"description\":\"\",\"acceptance\":\"\","
                + "\"itemKind\":\"\",\"priority\":\"\",\"categoryName\":\"\",\"note\":\"\"}").toString();
    }

    private static void appendCategories(StringBuilder sb, List<Category> categories) {
        if (categories == null || categories.isEmpty()) {
            sb.append("（无，categoryName 留空）");
            return;
        }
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

    private static Category matchCategory(List<Category> categories, String name) {
        String wanted = trim(name, MAX_CATEGORY);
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

    private static String normalizeKind(String raw) {
        String v = trim(raw, 16);
        return KINDS.contains(v) ? v : "";
    }

    private static String normalizePriority(String raw) {
        String v = trim(raw, 8).toUpperCase(Locale.ROOT);
        return PRIORITIES.contains(v) ? v : "";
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

    /** 描述保留分段：压成一行会丢掉「背景 / 期望」结构 */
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
