package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiContinueRequest;
import com.hourglass.dto.AiContinueResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Task;
import com.hourglass.mapper.TaskMapper;
import org.springframework.stereotype.Service;

/**
 * 描述续写补全：停顿或 Ctrl+Space 时只给一句灰字续写，不自动保存。
 *
 * <p>三条约束：
 * <ol>
 *   <li><b>静默降级。</b>上游失败、内容不可用、草稿太短，一律返回空续写，
 *       前端不出条、不打断输入；调用方不需要区分失败原因。</li>
 *   <li><b>只续写不代写。</b>模型只能接在光标后说下一句，不得改写已写内容，
 *       也不得引入输入里没有的数字、人名与结论。</li>
 *   <li><b>不落库。</b>采纳由前端插入编辑器，保存仍走原有表单提交。</li>
 * </ol>
 */
@Service
public class AiDescribeContinueService {

    /** 光标前文本上限：太长只取尾部，续写只关心最近的上下文 */
    static final int BEFORE_CHARS = 1200;
    /** 光标后文本上限：只用于避免与已写内容重复 */
    static final int AFTER_CHARS = 300;
    /** 草稿总长（去空白）少于这个数不调模型：没有上下文时续写只会是套话 */
    static final int MIN_DRAFT_CHARS = 4;
    /** 续写输出上限（字符） */
    static final int MAX_CONTINUE_CHARS = 80;

    private static final String SYSTEM = "你是中文产品文档写作助手，只接着光标处续写一句，不改写已写内容。\n"
            + "硬性要求：\n"
            + "1. 续写 15~60 个字，与原文同一语气；补完这一句就停，不要展开成段。\n"
            + "2. 不得重复光标前已写的内容，不得与光标后的内容冲突。\n"
            + "3. 不引入原文没有的数字、人名、日期、结论；信息不足就写得概括。\n"
            + "4. 如果无法自然续写，返回空字符串，不要硬凑。\n"
            + "5. 只输出 JSON，不要解释：{\"continuation\":\"\"}";

    private final DemandService demandService;
    private final TaskMapper taskMapper;
    private final AiConfigService configService;
    private final AiClient client;
    private final ObjectMapper om = new ObjectMapper();

    public AiDescribeContinueService(DemandService demandService, TaskMapper taskMapper,
                                     AiConfigService configService, AiClient client) {
        this.demandService = demandService;
        this.taskMapper = taskMapper;
        this.configService = configService;
        this.client = client;
    }

    public AiContinueResponse continueText(String userId, String workspaceId, AiContinueRequest req) {
        AiContinueResponse out = new AiContinueResponse();
        String kind = req.getKind() == null ? "" : req.getKind().trim();
        String field = req.getField() == null ? "" : req.getField().trim();
        if (req.getId() == null || req.getId().trim().isEmpty()) {
            throw AppException.badRequest("缺少对象 ID");
        }
        if (!"demand".equals(kind) && !"task".equals(kind)) {
            throw AppException.badRequest("不支持的续写对象");
        }
        if ("demand".equals(kind) && !"description".equals(field) && !"acceptText".equals(field)) {
            throw AppException.badRequest("不支持的续写字段");
        }
        if ("task".equals(kind) && !"description".equals(field)) {
            throw AppException.badRequest("不支持的续写字段");
        }

        /* 权限与可见性以数据库里的对象为准；草稿文本只当作上下文，不作为可信数据 */
        String title;
        if ("demand".equals(kind)) {
            Demand demand = demandService.getVisible(workspaceId, userId, req.getId());
            title = demand.getTitle();
        } else {
            Task task = taskMapper.selectByIdInMyWorkspaces(req.getId(), userId);
            if (task == null || !workspaceId.equals(task.getWorkspaceId())) {
                throw AppException.notFound("工作项不存在或无权查看");
            }
            title = task.getTitle();
        }

        String before = req.getBefore() == null ? "" : req.getBefore();
        String after = req.getAfter() == null ? "" : req.getAfter();
        if ((before + after).replaceAll("\\s", "").length() < MIN_DRAFT_CHARS) {
            return out;
        }

        AiConfig cfg;
        try {
            cfg = configService.resolve(userId, workspaceId);
        } catch (RuntimeException e) {
            /* 未配置 / 开关关闭也按静默降级处理，不打断输入 */
            out.setDegraded(true);
            return out;
        }
        String userPrompt = buildPrompt(kind, field, title, before, after);
        try {
            AiClient.Reply reply = client.chat(cfg, SYSTEM, userPrompt, true);
            out.setUsage(AiUsage.of(reply));
            out.setContinuation(sanitize(parse(reply.content), before, after));
        } catch (RuntimeException e) {
            /* 静默降级：上游超时 / 返回坏 JSON 都不打断输入 */
            out.setContinuation("");
            out.setDegraded(true);
        }
        return out;
    }

    private String buildPrompt(String kind, String field, String title, String before, String after) {
        StringBuilder u = new StringBuilder();
        u.append("对象：").append("demand".equals(kind) ? "需求" : "工作项").append("\n");
        u.append("标题：").append(title == null ? "" : title).append("\n");
        u.append("字段：").append("acceptText".equals(field) ? "验收标准" : "描述").append("\n");
        String b = before.length() > BEFORE_CHARS ? before.substring(before.length() - BEFORE_CHARS) : before;
        String a = after.length() > AFTER_CHARS ? after.substring(0, AFTER_CHARS) : after;
        u.append("\n光标前已写：\n---\n").append(b).append("\n---\n");
        u.append("\n光标后已写（不要冲突）：\n---\n").append(a).append("\n---\n");
        u.append("\n请输出 JSON：{\"continuation\":\"\"}");
        return u.toString();
    }

    private String parse(String content) {
        String text = content == null ? "" : content.trim();
        if (text.startsWith("```")) {
            int nl = text.indexOf('\n');
            if (nl >= 0) text = text.substring(nl + 1);
            int fence = text.lastIndexOf("```");
            if (fence >= 0) text = text.substring(0, fence);
            text = text.trim();
        }
        if (text.isEmpty()) return "";
        try {
            JsonNode root = om.readTree(text);
            JsonNode node = root == null ? null : root.get("continuation");
            return node == null || node.isNull() ? "" : node.asText("");
        } catch (Exception e) {
            /* 模型只回了一句话而没有 JSON：当作纯文本续写，仍然会被清洗与截断 */
            return text;
        }
    }

    /** 去换行、引号与首尾空白；与已写内容重复或过长直接丢弃 */
    private String sanitize(String raw, String before, String after) {
        String s = raw == null ? "" : raw.replaceAll("\\s+", " ").trim();
        s = s.replaceAll("^[\"'“”‘’]+|[\"'“”‘’]+$", "").trim();
        s = s.replaceAll("^[，。；：、,.;:!?！？\\s]+", "");
        if (s.isEmpty()) return "";
        if (s.length() > MAX_CONTINUE_CHARS) s = s.substring(0, MAX_CONTINUE_CHARS);
        String trimmedBefore = before == null ? "" : before.trim();
        if (trimmedBefore.endsWith(s)) return "";
        String trimmedAfter = after == null ? "" : after.trim();
        if (!trimmedAfter.isEmpty() && trimmedAfter.startsWith(s)) return "";
        return s;
    }
}
