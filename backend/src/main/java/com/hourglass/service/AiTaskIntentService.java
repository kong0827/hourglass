package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiTaskIntentRequest;
import com.hourglass.dto.AiTaskIntentResponse;
import com.hourglass.dto.AiUsage;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 一句话填工作项：把自然语言解析成工作项表单的标题、描述、优先级与计划日期。
 *
 * <p>底线同需求意图：只提取用户明确表达的信息，不编造日期或优先级；
 * 结果只回给表单，采用与否由用户决定。
 */
@Service
public class AiTaskIntentService {

    private static final int MAX_TEXT = 500;
    private static final int MAX_TITLE = 60;
    private static final int MAX_DESC = 2000;

    private static final Set<String> PRIORITIES = new HashSet<String>(
            Arrays.asList("P0", "P1", "P2", "P3"));

    /** 与需求意图同口径：单人 10 分钟内最多 20 次 */
    private static final long RATE_WINDOW_MS = 10L * 60L * 1000L;
    private static final int RATE_LIMIT = 20;
    private static final Map<String, long[]> RATE = new ConcurrentHashMap<String, long[]>();

    private final AiConfigService configService;
    private final AiClient client;
    private final ProjectAccessService projectAccess;
    private final ObjectMapper om = new ObjectMapper();

    public AiTaskIntentService(AiConfigService configService, AiClient client,
                               ProjectAccessService projectAccess) {
        this.configService = configService;
        this.client = client;
        this.projectAccess = projectAccess;
    }

    public AiTaskIntentResponse parse(String userId, String workspaceId, AiTaskIntentRequest req) {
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
            throw AppException.badRequest("先描述这个工作项再让 AI 填写");
        }
        AiConfig cfg = configService.resolve(userId, workspaceId);

        rateLimit(userId);
        AiClient.Reply reply = client.chat(cfg, systemPrompt(), userPrompt(text, req), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiTaskIntentResponse res = new AiTaskIntentResponse();
        res.setTitle(trim(root.path("title").asText(""), MAX_TITLE));
        res.setDescription(block(root.path("description").asText(""), MAX_DESC));
        res.setPriority(normalizePriority(root.path("priority").asText("")));
        res.setDueDate(normalizeDate(root.path("dueDate").asText("")));
        res.setNote(trim(root.path("note").asText(""), 160));
        res.setUsage(AiUsage.of(reply));

        if (res.getTitle().isEmpty() && res.getDescription().isEmpty()
                && res.getPriority().isEmpty() && res.getDueDate().isEmpty()) {
            throw new AppException(502, "AI 没有解析出可填入的字段，换一种说法再试");
        }
        return res;
    }

    private static String systemPrompt() {
        return "你是资深研发负责人，负责把用户的一句话工作项描述解析成工作项表单字段。\n"
                + "硬性要求：\n"
                + "1. 只提取用户明确表达的信息，绝不编造日期、优先级或完成标准。\n"
                + "2. title 不超过 60 字，动词开头、包含具体对象，写成一条可执行的工作项标题。\n"
                + "3. description 整理成 1–3 段中文，写清要做什么、实现方式或约束，可直接粘贴；不要 Markdown 代码围栏，不要以“描述：”开头。\n"
                + "4. priority 只能是 P0 / P1 / P2 / P3：用户明确说阻塞、紧急、必须做才给 P0/P1，明确说有空再做给 P3，否则留空。\n"
                + "5. dueDate 只在用户明确给出日期时输出 yyyy-MM-dd；不要从“月底”“下周”“这周”这类相对说法推断，不确定就留空。\n"
                + "6. 当前表单已有内容时：用户没有要求修改的字段留空，不要重复生成或改写；用户明确要求修改时才输出新值。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String userPrompt(String text, AiTaskIntentRequest req) {
        StringBuilder sb = new StringBuilder();
        sb.append("用户这句话：\n---\n").append(text).append("\n---\n");
        sb.append("\n当前表单内容（未填写的字段为空）：\n");
        sb.append("标题：").append(nz(req.getTitle())).append("\n");
        sb.append("描述：").append(nz(req.getDescription())).append("\n");
        sb.append("优先级：").append(nz(req.getPriority())).append("\n");
        sb.append("计划完成日期：").append(nz(req.getDueDate())).append("\n");
        return sb.append("请输出 JSON：{\"title\":\"\",\"description\":\"\",\"priority\":\"\","
                + "\"dueDate\":\"\",\"note\":\"\"}").toString();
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

    /** 描述保留分段：压成一行会丢掉「目标 / 约束」结构 */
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
