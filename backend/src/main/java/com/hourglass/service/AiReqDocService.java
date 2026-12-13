package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.common.AuditSourceContext;
import com.hourglass.common.DefectMeta;
import com.hourglass.dto.AiApplyResult;
import com.hourglass.dto.AiAuditResponse;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiSplitResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.dto.GanttDepRequest;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.Demand;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.mapper.TaskMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * AI 辅助文档：拆成任务草稿、体检完成度。
 *
 * <p>三条原则（改这里之前先读一遍）：
 * <ol>
 *   <li><b>AI 只做语义，程序做判定。</b>模型负责"读懂文档、拆成点、找对应任务"，
 *       覆盖率、结论、优先级合法值全部由服务端算 —— 让模型直接打分给不出可解释的数字。</li>
 *   <li><b>AI 产出永不直接落库。</b>拆分结果是草稿，用户勾选确认后才创建任务。</li>
 *   <li><b>只用调用者自己的额度。</b>配置从 {@link AiConfigService#resolve} 取，
 *       没配就直接报错，绝不回落到任何公共 key。</li>
 * </ol>
 */
@Service
public class AiReqDocService {

    /** 喂给模型的正文上限：再长就截断，避免一次调用烧掉用户太多额度 */
    private static final int MAX_DOC_CHARS = 12000;
    /** few-shot 用同项目已完成任务的标题，太多反而干扰 */
    private static final int FEW_SHOT_LIMIT = 8;
    private static final int MAX_DRAFT_TASKS = 15;

    private final RequirementDocService docService;
    private final TaskMapper taskMapper;
    private final AiConfigService configService;
    private final AiClient client;
    private final TaskCommandService taskService;
    private final ProjectAccessService projectAccess;
    private final GanttService ganttService;
    private final DemandService demandService;
    private final ObjectMapper om = new ObjectMapper();

    public AiReqDocService(RequirementDocService docService, TaskMapper taskMapper,
                           AiConfigService configService, AiClient client, TaskCommandService taskService,
                           ProjectAccessService projectAccess, GanttService ganttService,
                           DemandService demandService) {
        this.docService = docService;
        this.taskMapper = taskMapper;
        this.configService = configService;
        this.client = client;
        this.taskService = taskService;
        this.projectAccess = projectAccess;
        this.ganttService = ganttService;
        this.demandService = demandService;
    }

    // ==================== 拆分成任务草稿 ====================

    public AiSplitResponse split(String userId, String workspaceId, String docId, Integer maxTasks) {
        AiConfig cfg = configService.resolve(userId, workspaceId);
        RequirementDoc doc = docService.getVisible(workspaceId, userId, docId);
        String text = docText(doc);
        if (text.trim().isEmpty()) {
            throw AppException.badRequest("文档正文还是空的，先写点内容再拆");
        }

        String fewShot = fewShotTitles(workspaceId, doc);
        boolean truncated = text.length() > MAX_DOC_CHARS;
        String body = truncated ? text.substring(0, MAX_DOC_CHARS) : text;

        int cap = maxTasks == null ? 8 : Math.max(1, Math.min(maxTasks, MAX_DRAFT_TASKS));

        String system = "你是资深软件工程师，负责把一份中文文档拆成可执行的任务清单。\n"
                + "硬性要求：\n"
                + "1. 只拆文档里明确写了的内容，绝不补充文档没提到的功能。文档没写清的地方不要臆造。\n"
                + "2. 每个任务是一个能在一个工作日内完成的工作单元（0.5~2 天）。粒度太大就拆开，太小就合并。\n"
                + "3. 标题不超过 30 个字，动词开头，必须包含具体对象（例：\"实现次席出金接口的幂等校验\"）。"
                + "禁止\"优化\"\"完善\"\"处理\"这类没有信息量的写法。\n"
                + "4. 按依赖顺序排列：前置任务在前，用 dependsOnIndex 指向它直接依赖的任务下标（无依赖填 -1）。\n"
                + "5. priority 按文档里的紧迫程度判断：P0 阻塞主流程，P1 核心功能，P2 常规，P3 可选。\n"
                + "6. description 写清\"做什么 + 怎么算完成\"，不超过 80 字。\n"
                + "7. 任务数量控制在 3~" + cap + " 个，宁少勿滥。\n"
                + "只输出 JSON，不要任何解释文字。";

        StringBuilder u = new StringBuilder();
        u.append("文档标题：").append(doc.getTitle()).append("\n");
        if (truncated) {
            u.append("（正文过长，以下只保留了前 ").append(MAX_DOC_CHARS).append(" 字）\n");
        }
        u.append("\n文档正文：\n---\n").append(body).append("\n---\n");
        if (!fewShot.isEmpty()) {
            u.append("\n项目里已有的任务标题（只用来参考命名风格，不要照抄，也不要重复它们）：\n")
                    .append(fewShot);
        }
        u.append("\n请输出 JSON：{\"tasks\":[{\"title\":\"\",\"description\":\"\",\"priority\":\"P2\","
                + "\"dependsOnIndex\":-1,\"reason\":\"\"}]}");

        AiClient.Reply reply = client.chat(cfg, system, u.toString(), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiSplitResponse res = new AiSplitResponse();
        res.setReqDocId(docId);
        res.setReqDocTitle(doc.getTitle());
        res.setDocChars(text.length());
        res.setUsage(AiUsage.of(reply));

        JsonNode arr = root.path("tasks");
        if (!arr.isArray()) {
            throw new AppException(502, "AI 返回的结构里没有 tasks 数组，请重试");
        }
        int idx = 0;
        Set<String> seen = new HashSet<String>();
        for (JsonNode n : arr) {
            if (idx >= MAX_DRAFT_TASKS) {
                break;
            }
            String title = trim(n.path("title").asText(""), 60);
            if (title.isEmpty() || !seen.add(title)) {
                continue;
            }
            AiSplitResponse.DraftTask t = new AiSplitResponse.DraftTask();
            t.setTitle(title);
            t.setDescription(trim(n.path("description").asText(""), 200));
            t.setPriority(normalizePriority(n.path("priority").asText("")));
            int dep = n.path("dependsOnIndex").asInt(-1);
            t.setDependsOnIndex(dep >= 0 && dep < MAX_DRAFT_TASKS ? dep : -1);
            t.setReason(trim(n.path("reason").asText(""), 120));
            res.getTasks().add(t);
            idx++;
        }
        if (res.getTasks().isEmpty()) {
            throw new AppException(502, "AI 没有拆出任何任务，可能是正文信息太少，补充细节后再试");
        }
        return res;
    }

    /** 同项目下已有任务标题，给模型学命名风格；SQL 只取该项目的前 N 条 */
    private String fewShotTitles(String workspaceId, RequirementDoc doc) {
        if (doc.getReqId() == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (String title : taskMapper.selectTitlesByReq(workspaceId, doc.getReqId(), FEW_SHOT_LIMIT)) {
            if (title == null || title.trim().isEmpty()) {
                continue;
            }
            sb.append("- ").append(title.trim()).append("\n");
        }
        return sb.toString();
    }

    /**
     * 文档关联的工作项：跨项目引用后同一文档下可能挂着其他项目的任务，
     * 按查看者的项目可见范围过滤后再喂给模型/回显，避免泄露无权查看的任务标题。
     */
    private List<Task> visibleDocTasks(String workspaceId, String userId, String docId) {
        List<Task> all = taskMapper.selectByReqDoc(workspaceId, docId);
        if (all == null || all.isEmpty()) {
            return Collections.emptyList();
        }
        Map<String, Boolean> byProject = new LinkedHashMap<>();
        List<Task> out = new java.util.ArrayList<>();
        for (Task t : all) {
            String reqId = t.getReqId();
            String key = reqId == null ? "" : reqId;
            Boolean ok = byProject.get(key);
            if (ok == null) {
                ok = projectAccess.canView(workspaceId, userId, reqId);
                byProject.put(key, ok);
            }
            if (ok) {
                out.add(t);
            }
        }
        return out;
    }

    // ==================== 完成度体检 ====================

    public AiAuditResponse audit(String userId, String workspaceId, String docId) {
        AiConfig cfg = configService.resolve(userId, workspaceId);
        RequirementDoc doc = docService.getVisible(workspaceId, userId, docId);
        String text = docText(doc);
        if (text.trim().isEmpty()) {
            throw AppException.badRequest("文档正文还是空的，没有可检查的内容");
        }

        List<Task> mine = visibleDocTasks(workspaceId, userId, docId);

        String body = text.length() > MAX_DOC_CHARS ? text.substring(0, MAX_DOC_CHARS) : text;
        StringBuilder taskList = new StringBuilder();
        if (mine.isEmpty()) {
            taskList.append("（这份文档还没有关联工作项）\n");
        } else {
            for (int i = 0; i < mine.size(); i++) {
                Task t = mine.get(i);
                taskList.append(i + 1).append(". [").append(statusLabel(t)).append("] ")
                        .append(t.getTitle());
                String d = t.getDescription();
                if (d != null && !d.trim().isEmpty()) {
                    taskList.append(" —— ").append(trim(d, 120));
                }
                taskList.append("\n");
            }
        }

        String system = "你是资深研发负责人，负责审计\"文档中的工作是否真的做完了\"。\n"
                + "方法：\n"
                + "1. 把文档正文拆成若干「可验证的功能点」——每个点都必须能被回答\"做了还是没做\"。"
                + "典型颗粒度：一个接口、一个字段、一条业务规则、一种异常处理、一个页面元素。\n"
                + "2. 对每个功能点，在给定任务里找覆盖它的任务。判断依据是任务标题+描述+状态，不要只看关键词像不像。\n"
                + "3. 任务确实覆盖了这个点才 covered=true。有任务但没做完，status 记 doing 或 todo。\n"
                + "4. 找不到对应任务的，status=missing —— 这是最重要的输出，不要为了让结果好看而放过。\n"
                + "5. 不要臆造文档里没有的功能点，也不要因为任务数量多就认为已经覆盖。\n"
                + "status 只能用这四个值：done / doing / todo / missing。\n"
                + "只输出 JSON，不要任何解释文字。";

        StringBuilder u = new StringBuilder();
        u.append("文档标题：").append(doc.getTitle()).append("\n");
        u.append("\n文档正文：\n---\n").append(body).append("\n---\n");
        u.append("\n该文档关联的工作项（共 ").append(mine.size()).append(" 条）：\n").append(taskList);
        u.append("\n请输出 JSON：{\"summary\":\"一句话结论\",\"nextStep\":\"下一步最该做什么\","
                + "\"points\":[{\"point\":\"\",\"covered\":true,\"taskTitle\":\"\","
                + "\"status\":\"done\",\"note\":\"\"}]}");

        AiClient.Reply reply = client.chat(cfg, system, u.toString(), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiAuditResponse res = new AiAuditResponse();
        res.setReqDocId(docId);
        res.setReqDocTitle(doc.getTitle());
        res.setSummary(trim(root.path("summary").asText(""), 200));
        res.setNextStep(trim(root.path("nextStep").asText(""), 200));
        res.setUsage(AiUsage.of(reply));

        for (Task t : mine) {
            AiAuditResponse.TaskBrief b = new AiAuditResponse.TaskBrief();
            b.setId(t.getId());
            b.setTitle(t.getTitle());
            b.setColumn(t.getBoardColumn());
            b.setProgress(t.getProgress() == null ? 0 : t.getProgress());
            b.setDone("done".equals(t.getBoardColumn()));
            res.getTasks().add(b);
        }

        JsonNode pts = root.path("points");
        if (!pts.isArray()) {
            throw new AppException(502, "AI 返回的结构里没有 points 数组，请重试");
        }
        for (JsonNode n : pts) {
            String p = trim(n.path("point").asText(""), 120);
            if (p.isEmpty()) {
                continue;
            }
            AiAuditResponse.Point pt = new AiAuditResponse.Point();
            pt.setPoint(p);
            String st = normalizeStatus(n.path("status").asText(""), n.path("covered").asBoolean(false));
            pt.setStatus(st);
            pt.setCovered(!"missing".equals(st));
            pt.setTaskTitle(trim(n.path("taskTitle").asText(""), 60));
            pt.setNote(trim(n.path("note").asText(""), 120));
            res.getPoints().add(pt);
        }
        if (res.getPoints().isEmpty()) {
            throw new AppException(502, "AI 没有拆出任何功能点，请补充文档细节后再试");
        }

        /* ---- 分数与结论由程序算，不用模型给的口径 ---- */
        int done = 0, doing = 0, todo = 0, missing = 0;
        for (AiAuditResponse.Point pt : res.getPoints()) {
            if ("done".equals(pt.getStatus())) done++;
            else if ("doing".equals(pt.getStatus())) doing++;
            else if ("todo".equals(pt.getStatus())) todo++;
            else missing++;
        }
        int total = res.getPoints().size();
        double score = done * 1.0 + doing * 0.6 + todo * 0.3;
        int coverage = (int) Math.round(score / total * 100);

        res.setTotalPoints(total);
        res.setDonePoints(done);
        res.setDoingPoints(doing);
        res.setTodoPoints(todo);
        res.setMissingPoints(missing);
        res.setCoverage(coverage);
        res.setVerdict(verdictOf(coverage, missing, total));
        return res;
    }

    /** 结论只由覆盖率与缺失点数推导：有 missing 就永远不可能是"做完了" */
    static String verdictOf(int coverage, int missing, int total) {
        if (total == 0) {
            return "not_started";
        }
        if (coverage >= 95 && missing == 0) {
            return "done";
        }
        if (coverage >= 70) {
            return "mostly";
        }
        if (coverage >= 30) {
            return "partial";
        }
        return "not_started";
    }

    // ==================== 草稿落库 ====================

    public AiApplyResult applyTasks(String userId, String workspaceId, String docId,
                                    List<AiSplitResponse.DraftTask> drafts) {
        if (drafts == null || drafts.isEmpty()) {
            throw AppException.badRequest("没有选中的任务");
        }
        if (drafts.size() > 15) {
            throw AppException.badRequest("每次最多创建 15 个任务");
        }
        RequirementDoc doc = docService.getVisible(workspaceId, userId, docId);
        /* 同名去重只在本项目内：别的项目里也叫「联调」不该被跳过 */
        Set<String> titles = new HashSet<String>();
        List<String> existing = doc.getReqId() == null
                ? taskMapper.selectTitles(workspaceId, projectAccess.viewerScope(workspaceId, userId))
                : taskMapper.selectTitlesByReq(workspaceId, doc.getReqId(), Integer.MAX_VALUE);
        for (String title : existing) {
            if (title != null) {
                titles.add(title.trim());
            }
        }

        AiApplyResult out = new AiApplyResult();
        Map<Integer, String> createdByIndex = new LinkedHashMap<Integer, String>();
        Map<String, Integer> dependsOn = new LinkedHashMap<String, Integer>();
        for (int pos = 0; pos < drafts.size(); pos++) {
            AiSplitResponse.DraftTask d = drafts.get(pos);
            String title = trim(d.getTitle(), 60);
            if (title.isEmpty()) {
                continue;
            }
            if (!titles.add(title)) {
                out.setSkipped(out.getSkipped() + 1);
                continue;
            }
            try {
                TaskSaveRequest req = new TaskSaveRequest();
                req.setTitle(title);
                req.setDescription(trim(d.getDescription(), 1000));
                req.setPriority(normalizePriority(d.getPriority()));
                String owner = trim(d.getOwner(), 32);
                req.setOwner(owner.isEmpty() ? null : owner);
                String ownerUserId = trim(d.getOwnerUserId(), 32);
                req.setOwnerUserId(ownerUserId.isEmpty() ? null : ownerUserId);
                req.setBoardColumn("backlog");
                req.setReqId(doc.getReqId());
                req.setReqDocId(docId);
                req.setProgress(0);
                req.setStartDate(draftDate(d.getStartDate()));
                req.setDueDate(draftDate(d.getDueDate()));
                req.setEstimateMinutes(minutesOfDays(d.getEstimateDays()));
                String categoryId = trim(d.getCategoryId(), 32);
                if (!categoryId.isEmpty()) {
                    req.setCategoryId(categoryId);
                }
                String testOwnerUserId = trim(d.getTestOwnerUserId(), 32);
                if (!testOwnerUserId.isEmpty()) {
                    req.setTestOwnerUserId(testOwnerUserId);
                    req.setTestOwner(trim(d.getTestOwner(), 32));
                }
                req.setItemType(normalizeItemType(d.getItemType()));
                if ("bug".equals(req.getItemType())) {
                    /* 缺陷必须带严重度；拆分卡片默认「一般」，模型草稿缺省时也按一般兜底 */
                    String severity = trim(d.getSeverity(), 16);
                    if (severity.isEmpty()) {
                        severity = DefectMeta.SEVERITY_MAJOR;
                    } else if (!DefectMeta.isSeverity(severity)) {
                        throw AppException.badRequest("缺陷严重度不合法");
                    }
                    req.setSeverity(severity);
                }
                String demandId = trim(d.getDemandId(), 32);
                if (!demandId.isEmpty()) {
                    /* 关联需求必须可见且与文档同项目：由这里复核，避免把跨项目需求带进工作项 */
                    if (doc.getReqId() == null) {
                        throw AppException.badRequest("空间级文档不能关联需求");
                    }
                    Demand demand;
                    try {
                        demand = demandService.getVisible(workspaceId, userId, demandId);
                    } catch (AppException e) {
                        demand = null;
                    }
                    if (demand == null) {
                        throw AppException.badRequest("需求不存在或你没有访问权限");
                    }
                    if (!doc.getReqId().equals(demand.getReqId())) {
                        throw AppException.badRequest("只能关联同项目的需求");
                    }
                    req.setDemandId(demand.getId());
                }
                String versionId = trim(d.getVersionId(), 32);
                if (!versionId.isEmpty()) {
                    req.setVersionIds(Collections.singletonList(versionId));
                }
                Task t;
                String previousSource = AuditSourceContext.enter(AuditSourceContext.AI);
                try {
                    t = taskService.create(userId, workspaceId, req);
                } finally {
                    AuditSourceContext.exit(previousSource);
                }
                out.setCreated(out.getCreated() + 1);
                createdByIndex.put(d.getDraftIndex() == null ? pos : d.getDraftIndex(), t.getId());
                if (d.getDependsOnIndex() >= 0) {
                    dependsOn.put(t.getId(), d.getDependsOnIndex());
                }
            } catch (Exception e) {
                out.getFailed().add(new AiApplyResult.Item(title, e.getMessage()));
            }
        }
        /* 前置项也被选中并创建成功时才连线；连线失败（成环、达上限）不影响已建的工作项 */
        for (Map.Entry<String, Integer> e : dependsOn.entrySet()) {
            String from = createdByIndex.get(e.getValue());
            if (from == null || from.equals(e.getKey())) {
                continue;
            }
            try {
                GanttDepRequest dep = new GanttDepRequest();
                dep.setFromTaskId(from);
                dep.setToTaskId(e.getKey());
                dep.setDepType("FS");
                ganttService.createDep(workspaceId, userId, dep);
                out.setLinked(out.getLinked() + 1);
            } catch (AppException ignored) {
                // 依赖是附加信息，工作项本身已创建成功
            }
        }
        return out;
    }

    // ==================== 工具 ====================

    /** Markdown 正文本身就是纯文本，直接给模型；Univer 快照取 dataStream；HTML 文档先抽纯文本 */
    static String docText(RequirementDoc doc) {
        String content = doc.getContent();
        if ("markdown".equals(doc.getFormat())) {
            return content == null ? "" : content;
        }
        if ("univer".equals(doc.getFormat())) {
            try {
                JsonNode root = RequirementDocService.parseUniverSnapshot(content);
                if (root == null) {
                    return "";
                }
                return root.path("body").path("dataStream").asText("")
                        .replaceAll("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f]", " ")
                        .replace('\r', '\n')
                        .replaceAll("\n{3,}", "\n\n")
                        .trim();
            } catch (AppException e) {
                return "";
            }
        }
        if ("sheet".equals(doc.getFormat())) {
            /* 表格没有可编辑的线性正文，给模型一份工作表名与首批文字即可 */
            String excerpt = RequirementDocService.excerptOfSheet(doc.getSheetContent());
            return excerpt == null ? "" : excerpt;
        }
        return htmlToText(content);
    }

    /**
     * 富文本转纯文本。直接 {@code text()} 会把整张表格压成一行，
     * 模型就看不出"字段/规则"的边界了 —— 所以这里保留段落、标题、列表和表格行。
     */
    static String htmlToText(String html) {
        if (html == null || html.trim().isEmpty()) {
            return "";
        }
        Document d = Jsoup.parse(html);
        d.select("script,style").remove();
        d.select("br").append("\\n");
        d.select("p").prepend("\\n\\n");
        d.select("li").prepend("\\n- ");
        d.select("h1,h2,h3,h4,h5,h6").prepend("\\n\\n## ");
        for (Element tr : d.select("tr")) {
            StringBuilder cells = new StringBuilder("\\n");
            for (Element td : tr.select("td,th")) {
                String txt = td.text().trim();
                if (!txt.isEmpty()) {
                    cells.append(txt).append(" | ");
                }
            }
            tr.prepend(cells.toString());
        }
        return d.text().replace("\\n", "\n").replaceAll("\n{3,}", "\n\n").trim();
    }

    /** 拆分确认里的类型只收工作项类型；空或未知按 task，避免把任意字符串写进看板 */
    static String normalizeItemType(String t) {
        String v = t == null ? "" : t.trim().toLowerCase(Locale.ROOT);
        if (v.equals("bug") || v.equals("story") || v.equals("epic")) {
            return v;
        }
        return "task";
    }

    static String normalizePriority(String p) {        String s = p == null ? "" : p.trim().toUpperCase(Locale.ROOT);
        if (s.equals("P0") || s.equals("P1") || s.equals("P2") || s.equals("P3")) {
            return s;
        }
        /* 模型有时会写 高/中/低 或 priority 数字，统一收口到 P0-P3 */
        String low = p == null ? "" : p.trim().toLowerCase(Locale.ROOT);
        if (low.equals("urgent") || low.equals("high") || low.equals("高") || low.equals("紧急")) {
            return "P0";
        }
        if (low.equals("medium") || low.equals("中") || low.equals("normal")) {
            return "P2";
        }
        if (low.equals("low") || low.equals("低")) {
            return "P3";
        }
        return "P2";
    }

    /** 确认弹窗按「天」改工时；0.5 天一步，落库换算成分钟，上限与手动新建一致（一周） */
    static Integer minutesOfDays(Double days) {
        if (days == null || days <= 0) {
            return null;
        }
        int minutes = (int) Math.round(Math.min(days, 21.0) * 480);
        return minutes <= 0 ? null : Math.min(minutes, 10080);
    }

    /** 草稿里的日期只接受 yyyy-MM-dd；写错就当作没填，创建时回落需求计划 */
    static LocalDate draftDate(String value) {
        String s = value == null ? "" : value.trim();
        if (s.isEmpty()) {
            return null;
        }
        try {
            return LocalDate.parse(s);
        } catch (RuntimeException e) {
            return null;
        }
    }

    static String normalizeStatus(String status, boolean covered) {
        String s = status == null ? "" : status.trim().toLowerCase(Locale.ROOT);
        if (s.equals("done") || s.equals("completed") || s.equals("已完成") || s.equals("完成")) {
            return "done";
        }
        if (s.equals("doing") || s.equals("in_progress") || s.equals("inprogress")
                || s.equals("partial") || s.equals("进行中") || s.equals("部分完成")) {
            return "doing";
        }
        if (s.equals("todo") || s.equals("pending") || s.equals("待处理") || s.equals("未开始")) {
            return "todo";
        }
        if (s.equals("missing") || s.equals("none") || s.equals("缺失") || s.equals("未覆盖")) {
            return "missing";
        }
        /* 没给状态就看 covered：这是模型最容易漏填的字段 */
        return covered ? "done" : "missing";
    }

    private static String statusLabel(Task t) {
        if ("done".equals(t.getBoardColumn())) {
            return "已完成";
        }
        int p = t.getProgress() == null ? 0 : t.getProgress();
        if ("backlog".equals(t.getBoardColumn())) {
            return p > 0 ? "待处理 " + p + "%" : "待处理";
        }
        return p > 0 ? "进行中 " + p + "%" : "进行中";
    }

    private static String trim(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.replaceAll("\\s+", " ").trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    /** 供 Controller 组装响应，避免把 Task 实体整块吐出去 */
    public Map<String, Object> brief(Task t) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", t.getId());
        m.put("title", t.getTitle());
        return m;
    }
}
