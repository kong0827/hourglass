package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AiReadiness;
import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDocComposeApplyRequest;
import com.hourglass.dto.AiDocComposeApplyResponse;
import com.hourglass.dto.AiDocComposeRequest;
import com.hourglass.dto.AiDocComposeResponse;
import com.hourglass.dto.DemandSaveRequest;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.entity.Category;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DocumentType;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import org.jsoup.Jsoup;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 工作项 → 文档草稿：按模块聚章，只回预览；人确认后建文档草稿。
 *
 * <p>四条硬约束（改之前先读）：
 * <ol>
 *   <li><b>只回预览，不落库。</b>确认保存走 {@code /api/ai/tasks/doc-apply}，
 *       落成 <code>req_doc</code> 草稿，历史版本与撤销复用既有链路。</li>
 *   <li><b>工作项必须同项目且可写。</b>跨项目、无项目、只读项目直接拒绝；
 *       单次最多 {@value #MAX_TASKS} 个，与列表批量条上限一致。</li>
 *   <li><b>按模块聚章，不发明章节。</b>章节由 category 决定，未指定归「未归类」；
 *       模型只润色标题 / 章节导语 / 需求草稿，失败或未配置模型时静默退回规则结果。</li>
 *   <li><b>反推需求可选。</b>只有请求里明确给了需求标题才创建需求，并把选中工作项回填
 *       {@code demand_id}；需求编号与可见范围走现有新建校验。</li>
 * </ol>
 */
@Service
public class AiDocComposeService {

    static final int MAX_TASKS = 20;
    static final int MAX_DOC_TITLE = 100;
    static final int MAX_DEMAND_TITLE = 80;
    static final int MAX_DOC_CONTENT = 200000;
    static final int EXCERPT_CHARS = 160;
    static final int MAX_LEAD_CHARS = 140;

    private static final String SYSTEM = "你是中文产品文档编辑，负责把一组工作项按模块整理成需求文档草稿。\n"
            + "硬性要求：\n"
            + "1. 只使用输入给出的项目、模块与工作项标题，不发明工作项、模块或数字。\n"
            + "2. 只输出标题、每章一句导语与需求草稿，不改写工作项标题；导语写这一章要解决什么，60 字以内。\n"
            + "3. 文档标题不超过 30 字；需求标题不超过 40 字，需求说明只写范围与来源，不编造验收标准。\n"
            + "4. 只输出 JSON，不要解释文字：{\"title\":\"\",\"chapters\":[{\"categoryId\":\"\",\"lead\":\"\"}],"
            + "\"demandTitle\":\"\",\"demandSummary\":\"\"}。\n"
            + "5. categoryId 必须来自输入；没有把握就给空字符串。";

    private final TaskMapper taskMapper;
    private final CategoryService categoryService;
    private final RequirementMapper requirementMapper;
    private final ProjectAccessService projectAccess;
    private final RequirementDocService docService;
    private final DemandService demandService;
    private final TaskCommandService taskService;
    private final AiConfigService configService;
    private final AiClient client;
    private final ObjectMapper om = new ObjectMapper();

    public AiDocComposeService(TaskMapper taskMapper, CategoryService categoryService,
                               RequirementMapper requirementMapper, ProjectAccessService projectAccess,
                               RequirementDocService docService, DemandService demandService,
                               TaskCommandService taskService, AiConfigService configService, AiClient client) {
        this.taskMapper = taskMapper;
        this.categoryService = categoryService;
        this.requirementMapper = requirementMapper;
        this.projectAccess = projectAccess;
        this.docService = docService;
        this.demandService = demandService;
        this.taskService = taskService;
        this.configService = configService;
        this.client = client;
    }

    public AiDocComposeResponse propose(String userId, String workspaceId, AiDocComposeRequest req) {
        List<Task> tasks = loadTasks(userId, workspaceId, req == null ? null : req.getTaskIds());
        String reqId = tasks.get(0).getReqId();
        Requirement project = requireProject(workspaceId, reqId);
        projectAccess.assertWrite(workspaceId, userId, reqId);

        Map<String, String> categoryNames = new LinkedHashMap<String, String>();
        for (Category c : categoryService.list(workspaceId, reqId)) {
            categoryNames.put(c.getId(), c.getName());
        }
        Map<String, List<Task>> grouped = groupByCategory(tasks, categoryNames);

        String title = clean(req == null ? null : req.getTitle());
        if (title == null) {
            title = safe(project.getName()) + " · 工作项整理";
        }
        if (title.length() > MAX_DOC_TITLE) {
            title = title.substring(0, MAX_DOC_TITLE);
        }

        AiDocComposeResponse res = new AiDocComposeResponse();
        res.setReqId(reqId);
        res.setProjectName(safe(project.getName()));
        res.setTitle(title);
        res.getFacts().setTaskCount(tasks.size());
        res.getFacts().setGroupCount(grouped.size());

        Map<String, String> leads = new LinkedHashMap<String, String>();
        String modelTitle = null;
        String modelDemandTitle = null;
        String modelDemandSummary = null;
        try {
            if (AiReadiness.ready(configService.view(userId, workspaceId))) {
                AiConfig cfg = configService.resolve(userId, workspaceId);
                AiClient.Reply reply = client.chat(cfg, SYSTEM,
                        buildPrompt(project, grouped, categoryNames), true);
                res.setUsage(com.hourglass.dto.AiUsage.of(reply));
                JsonNode root = parse(reply.content);
                if (root != null) {
                    res.setSource("model");
                    String t = clean(text(root.path("title")));
                    if (t != null && t.length() <= 30) {
                        modelTitle = t;
                    }
                    JsonNode chapters = root.path("chapters");
                    if (chapters.isArray()) {
                        for (JsonNode ch : chapters) {
                            String cid = clean(text(ch.path("categoryId")));
                            String lead = clean(text(ch.path("lead")));
                            if (cid != null && categoryNames.containsKey(cid) && lead != null) {
                                leads.put(cid, cut(lead, MAX_LEAD_CHARS));
                            }
                        }
                    }
                    modelDemandTitle = clean(text(root.path("demandTitle")));
                    modelDemandSummary = clean(text(root.path("demandSummary")));
                }
            }
        } catch (RuntimeException ignored) {
            /* 模型不可用 / 返回异常：保留规则结果，预览照常可用 */
        }
        if (modelTitle != null) {
            title = safe(project.getName()) + " · " + modelTitle;
            res.setTitle(cut(title, MAX_DOC_TITLE));
        }

        for (Map.Entry<String, List<Task>> e : grouped.entrySet()) {
            String key = e.getKey();
            String name = key == null ? "未归类工作项" : categoryNames.get(key);
            AiDocComposeResponse.Group g = new AiDocComposeResponse.Group();
            g.setCategoryId(key);
            g.setName(name == null ? "未归类工作项" : name);
            g.setLead(leads.containsKey(key) ? leads.get(key) : "");
            for (Task t : e.getValue()) {
                AiDocComposeResponse.Item item = new AiDocComposeResponse.Item();
                item.setId(t.getId());
                item.setItemNo(t.getItemNo() == null ? null : String.valueOf(t.getItemNo()));
                item.setTitle(safe(t.getTitle()));
                item.setColumnName(Consts.columnName(t.getBoardColumn()));
                item.setOwner(clean(t.getOwner()));
                item.setPriority(clean(t.getPriority()));
                item.setExcerpt(excerpt(t));
                g.getTasks().add(item);
            }
            res.getGroups().add(g);
        }

        res.setContent(buildMarkdown(res));
        res.setDemandDraft(demandDraft(res, modelDemandTitle, modelDemandSummary));
        return res;
    }

    public AiDocComposeApplyResponse apply(String userId, String workspaceId, AiDocComposeApplyRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少保存内容");
        }
        String reqId = clean(req.getReqId());
        if (reqId == null) {
            throw AppException.badRequest("请先选择文档所属项目");
        }
        List<Task> tasks = loadTasks(userId, workspaceId, req.getTaskIds());
        for (Task t : tasks) {
            if (!reqId.equals(t.getReqId())) {
                throw AppException.badRequest("所选工作项不属于同一项目");
            }
        }
        Requirement project = requireProject(workspaceId, reqId);
        projectAccess.assertWriteForUpdate(workspaceId, userId, reqId);

        String title = clean(req.getTitle());
        if (title == null) {
            throw AppException.badRequest("文档标题不能为空");
        }
        if (title.length() > MAX_DOC_TITLE) {
            throw AppException.badRequest("文档标题最多 " + MAX_DOC_TITLE + " 字");
        }
        String content = req.getContent();
        if (content == null || content.trim().isEmpty()) {
            throw AppException.badRequest("文档正文为空，请重新生成");
        }
        if (content.length() > MAX_DOC_CONTENT) {
            throw AppException.badRequest("文档正文过长，请精简后再保存");
        }
        String docType = clean(req.getDocType());
        if (docType != null && DocumentType.parse(docType) == null) {
            throw AppException.badRequest("文档分类不合法");
        }
        String demandTitle = clean(req.getDemandTitle());
        if (demandTitle != null && demandTitle.length() > MAX_DEMAND_TITLE) {
            throw AppException.badRequest("需求标题最多 " + MAX_DEMAND_TITLE + " 字");
        }
        String demandDescription = req.getDemandDescription();
        if (demandDescription != null && demandDescription.length() > MAX_DOC_CONTENT) {
            throw AppException.badRequest("需求描述过长");
        }

        ReqDocSaveRequest save = new ReqDocSaveRequest();
        save.setReqId(reqId);
        save.setTitle(title);
        save.setContent(content);
        save.setFormat("markdown");
        save.setStatus("draft");
        save.setDocType(docType == null ? DocumentType.REQUIREMENT.getCode() : docType);
        RequirementDoc doc = docService.create(userId, workspaceId, save);

        AiDocComposeApplyResponse out = new AiDocComposeApplyResponse();
        AiDocComposeApplyResponse.Doc docView = new AiDocComposeApplyResponse.Doc();
        docView.setId(doc.getId());
        docView.setTitle(doc.getTitle());
        docView.setReqId(doc.getReqId());
        docView.setStatus(doc.getStatus());
        out.setDoc(docView);

        if (demandTitle == null) {
            return out;
        }
        DemandSaveRequest demandReq = new DemandSaveRequest();
        demandReq.setReqId(reqId);
        demandReq.setTitle(demandTitle);
        demandReq.setDescription(demandDescription);
        Demand demand = demandService.create(userId, workspaceId, demandReq);
        docService.linkDemand(workspaceId, demand.getId(), doc.getId(), userId);

        AiDocComposeApplyResponse.Demand demandView = new AiDocComposeApplyResponse.Demand();
        demandView.setId(demand.getId());
        demandView.setTitle(demand.getTitle());
        demandView.setDemandNo(demand.getDemandNo());
        out.setDemand(demandView);
        for (Task t : tasks) {
            try {
                taskService.bindDemand(userId, workspaceId, t.getId(), demand.getId());
                out.setLinked(out.getLinked() + 1);
            } catch (RuntimeException e) {
                out.getFailed().add(new AiDocComposeApplyResponse.Failure(
                        t.getId(), t.getTitle(), e.getMessage()));
            }
        }
        return out;
    }

    private List<Task> loadTasks(String userId, String workspaceId, List<String> rawIds) {
        List<String> ids = new ArrayList<String>();
        Set<String> seen = new LinkedHashSet<String>();
        if (rawIds != null) {
            for (String id : rawIds) {
                String v = clean(id);
                if (v != null && seen.add(v)) {
                    ids.add(v);
                }
            }
        }
        if (ids.isEmpty()) {
            throw AppException.badRequest("请先勾选工作项");
        }
        if (ids.size() > MAX_TASKS) {
            throw AppException.badRequest("单次最多整理 " + MAX_TASKS + " 个工作项，请减少选择");
        }
        List<Task> tasks = taskMapper.selectByIdsInWorkspace(workspaceId, ids);
        if (tasks.size() != ids.size()) {
            throw AppException.notFound("部分工作项不存在或已被删除，请刷新后重试");
        }
        String reqId = tasks.get(0).getReqId();
        if (reqId == null || reqId.trim().isEmpty()) {
            throw AppException.badRequest("工作项还没有所属项目，先归档到项目再整理成文档");
        }
        for (Task t : tasks) {
            if (!reqId.equals(t.getReqId())) {
                throw AppException.badRequest("只能整理同一项目下的工作项");
            }
            projectAccess.assertViewTask(workspaceId, userId, t);
        }
        return tasks;
    }

    private Requirement requireProject(String workspaceId, String reqId) {
        Requirement r = requirementMapper.selectById(reqId);
        if (r == null || !workspaceId.equals(r.getWorkspaceId()) || r.getArchivedAt() != null) {
            throw AppException.notFound("项目不存在或已归档");
        }
        return r;
    }

    /** 按模块聚章；模块顺序沿用分类清单顺序，未指定放最后 */
    private static Map<String, List<Task>> groupByCategory(List<Task> tasks, Map<String, String> names) {
        Map<String, List<Task>> out = new LinkedHashMap<String, List<Task>>();
        for (String id : names.keySet()) {
            out.put(id, new ArrayList<Task>());
        }
        List<Task> unassigned = new ArrayList<Task>();
        for (Task t : tasks) {
            String cid = clean(t.getCategoryId());
            if (cid != null && names.containsKey(cid)) {
                out.get(cid).add(t);
            } else {
                unassigned.add(t);
            }
        }
        List<String> empty = new ArrayList<String>();
        for (Map.Entry<String, List<Task>> e : out.entrySet()) {
            if (e.getValue().isEmpty()) {
                empty.add(e.getKey());
            }
        }
        for (String id : empty) {
            out.remove(id);
        }
        if (!unassigned.isEmpty()) {
            out.put(null, unassigned);
        }
        return out;
    }

    private static String buildMarkdown(AiDocComposeResponse res) {
        StringBuilder sb = new StringBuilder();
        sb.append("# ").append(res.getTitle()).append("\n\n");
        sb.append("> 由 ").append(res.getFacts().getTaskCount()).append(" 个工作项自动整理，按模块聚成 ")
                .append(res.getFacts().getGroupCount()).append(" 章；保存后为草稿，可继续编辑。\n");
        int no = 0;
        for (AiDocComposeResponse.Group g : res.getGroups()) {
            sb.append("\n## ").append(++no).append(' ').append(g.getName()).append("\n\n");
            if (g.getLead() != null && !g.getLead().isEmpty()) {
                sb.append(g.getLead()).append("\n\n");
            }
            for (AiDocComposeResponse.Item item : g.getTasks()) {
                sb.append("- **").append(item.getTitle()).append("**");
                List<String> meta = new ArrayList<String>();
                if (item.getColumnName() != null) meta.add(item.getColumnName());
                meta.add(item.getOwner() == null ? "未指派" : item.getOwner());
                if (item.getPriority() != null) meta.add(item.getPriority());
                sb.append("（").append(join(meta, " · ")).append("）");
                String excerpt = item.getExcerpt();
                if (excerpt != null && !excerpt.isEmpty()) {
                    sb.append("\n  ").append(excerpt);
                }
                sb.append('\n');
            }
        }
        return sb.toString().trim() + "\n";
    }

    private AiDocComposeResponse.DemandDraft demandDraft(AiDocComposeResponse res,
                                                         String modelTitle, String modelSummary) {
        AiDocComposeResponse.DemandDraft draft = new AiDocComposeResponse.DemandDraft();
        String title = modelTitle;
        if (title == null || title.length() > 40) {
            String first = res.getGroups().isEmpty() ? "" : res.getGroups().get(0).getName();
            title = res.getProjectName() + (first.isEmpty() ? " 需求" : " · " + first);
        }
        draft.setTitle(cut(title, MAX_DEMAND_TITLE));

        StringBuilder sb = new StringBuilder();
        if (modelSummary != null) {
            sb.append(modelSummary).append("\n\n");
        }
        sb.append("## 来源\n由「").append(res.getProjectName()).append("」的 ")
                .append(res.getFacts().getTaskCount()).append(" 个工作项整理反推。\n\n## 范围\n");
        for (AiDocComposeResponse.Group g : res.getGroups()) {
            List<String> titles = new ArrayList<String>();
            for (AiDocComposeResponse.Item item : g.getTasks()) {
                titles.add("「" + item.getTitle() + "」");
            }
            sb.append("- ").append(g.getName()).append("：").append(join(titles, "、")).append('\n');
        }
        sb.append("\n## 说明\n提交前请补充背景、验收标准与优先级；本需求由 AI 草稿反推，人工确认后生效。\n");
        draft.setDescription(sb.toString());
        return draft;
    }

    private static String buildPrompt(Requirement project, Map<String, List<Task>> grouped,
                                      Map<String, String> names) {
        StringBuilder sb = new StringBuilder();
        sb.append("项目：").append(safe(project.getName())).append('\n');
        sb.append("模块与工作项：\n");
        for (Map.Entry<String, List<Task>> e : grouped.entrySet()) {
            String name = e.getKey() == null ? "未归类工作项" : names.get(e.getKey());
            sb.append("categoryId=").append(e.getKey() == null ? "" : e.getKey())
                    .append(" 模块：").append(name == null ? "未归类工作项" : name).append('\n');
            for (Task t : e.getValue()) {
                sb.append("- ").append(cut(safe(t.getTitle()), 80)).append('\n');
            }
        }
        sb.append("\n请输出 JSON：{\"title\":\"\",\"chapters\":[],\"demandTitle\":\"\",\"demandSummary\":\"\"}");
        return sb.toString();
    }

    private JsonNode parse(String raw) {
        if (raw == null) {
            return null;
        }
        int start = raw.indexOf('{');
        int end = raw.lastIndexOf('}');
        if (start < 0 || end <= start) {
            return null;
        }
        try {
            return om.readTree(raw.substring(start, end + 1));
        } catch (Exception e) {
            return null;
        }
    }

    /** 工作项正文摘要：去 HTML、压缩空白，只用于给文档补充可读上下文 */
    private static String excerpt(Task t) {
        String raw = t.getDescription();
        if (raw == null || raw.trim().isEmpty()) {
            return "";
        }
        String text = raw.indexOf('<') >= 0 ? Jsoup.parseBodyFragment(raw).text() : raw;
        text = text.replaceAll("\\s+", " ").trim();
        if (text.isEmpty() || text.equals(safe(t.getTitle()))) {
            return "";
        }
        return text.length() <= EXCERPT_CHARS ? text : text.substring(0, EXCERPT_CHARS) + "…";
    }

    private static String text(JsonNode node) {
        return node == null || node.isMissingNode() || node.isNull() ? null : node.asText();
    }

    private static String join(List<String> parts, String sep) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            if (i > 0) {
                sb.append(sep);
            }
            sb.append(parts.get(i));
        }
        return sb.toString();
    }

    private static String clean(String s) {
        if (s == null) {
            return null;
        }
        String v = s.trim();
        return v.isEmpty() ? null : v;
    }

    private static String safe(String s) {
        return s == null ? "" : s.trim();
    }

    private static String cut(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() <= max ? s : s.substring(0, max);
    }
}
