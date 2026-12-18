package com.hourglass.service;

import com.hourglass.common.Nos;
import com.hourglass.common.Texts;
import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.DemandQuery;
import com.hourglass.dto.ReqProgress;
import com.hourglass.dto.SearchHit;
import com.hourglass.dto.SearchQuery;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Task;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TestCaseMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 全局搜索：复用各模块已有的可见范围与检索口径，只做聚合与截断。
 * 结果按 项目 → 工作项 → 文档 → 需求 → 用例 排列，每类最多 limit 条。
 */
@Service
public class SearchService {

    private final TaskQueryService taskQueryService;
    private final RequirementService requirementService;
    private final DemandService demandService;
    private final RequirementDocMapper docMapper;
    private final TestCaseMapper caseMapper;
    private final ProjectAccessService projectAccess;
    private final AttachmentService attachmentService;

    public SearchService(TaskQueryService taskQueryService,
                         RequirementService requirementService,
                         DemandService demandService,
                         RequirementDocMapper docMapper,
                         TestCaseMapper caseMapper,
                         ProjectAccessService projectAccess,
                         AttachmentService attachmentService) {
        this.taskQueryService = taskQueryService;
        this.requirementService = requirementService;
        this.demandService = demandService;
        this.docMapper = docMapper;
        this.caseMapper = caseMapper;
        this.projectAccess = projectAccess;
        this.attachmentService = attachmentService;
    }

    public List<SearchHit> search(String workspaceId, String userId, String rawQuery, int limit) {
        SearchQuery query = new SearchQuery();
        query.setQ(rawQuery);
        query.setLimit(limit);
        return search(workspaceId, userId, query);
    }

    /**
     * 带范围的全局搜索：关键词可以为空，只给项目 / 版本 / 类型 / 状态 / 负责人 / 日期也行。
     * 每个实体只应用自己支持的维度，不支持的维度直接忽略。
     */
    public List<SearchHit> search(String workspaceId, String userId, SearchQuery raw) {
        SearchQuery query = normalize(raw);
        String q = Texts.trimToNull(query.getQ());
        if (q == null && !query.hasScope()) {
            return Collections.emptyList();
        }
        int per = Math.max(1, Math.min(query.getLimit(), 10));
        int offset = Math.max(0, query.getOffset());
        String needle = q == null ? null : q.toLowerCase();
        List<SearchHit> hits = new ArrayList<SearchHit>();

        List<ReqProgress> projects = requirementService.list(workspaceId, userId);
        Map<String, String> projectNames = new HashMap<String, String>();
        for (ReqProgress p : projects) {
            projectNames.put(p.getId(), p.getName());
        }
        if (wants(query, "project")) {
            hits.addAll(projectHits(projects, query, needle, per, offset));
        }

        if (wants(query, "task")) {
            BoardQuery tq = new BoardQuery();
            tq.setQ(q);
            if (query.getReqId() != null) tq.getReqs().add(query.getReqId());
            if (query.getVersionId() != null) tq.getVersions().add(query.getVersionId());
            if (query.getStatus() != null) tq.getColumns().add(query.getStatus());
            if (query.getOwner() != null) tq.getOwners().add(query.getOwner());
            /* 快捷范围（我负责 / 阻塞 / 逾期）只作用于工作项，复用列表同一套下推条件 */
            if ("mine".equals(query.getTaskScope())) tq.getOwners().add(userId);
            if ("blocked".equals(query.getTaskScope())) tq.setBlocked(true);
            if ("overdue".equals(query.getTaskScope())) tq.setDue("over");
            tq.setDueFrom(parseDate(query.getFrom()));
            tq.setDueTo(parseDate(query.getTo()));
            TaskListResponse tasks = taskQueryService.list(workspaceId, userId, tq, "updated", offset, per);
            for (Task t : tasks.getItems()) {
                SearchHit h = new SearchHit();
                h.setType("task");
                h.setId(t.getId());
                h.setTitle(t.getTitle());
                h.setReqId(t.getReqId());
                h.setReqName(projectNames.get(t.getReqId()));
                h.setStatus(t.getBoardColumn());
                h.setExtra(taskExtra(t));
                h.setSnippet(t.getSearchSnippet());
                h.setMatchFields(t.getMatchFields() == null
                        ? new ArrayList<String>() : t.getMatchFields());
                h.setUpdatedAt(t.getUpdatedAt());
                hits.add(h);
            }
        }

        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        /* 文档草稿的可见口径与文档列表一致：仅作者本人与空间 owner/admin 能搜到 */
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        if (wants(query, "doc")) {
            List<SearchHit> docHits = docMapper.searchFiltered(workspaceId, viewerId, userId, seeAllDrafts,
                    RequirementDocService.likePattern(q), query.getReqId(), query.getStatus(), query.getOwner(),
                    query.getFrom(), query.getTo(), per, offset);
            for (SearchHit h : docHits) {
                h.setSnippet(snippetAround(h.getSnippet(), q));
                annotateDocHit(h, needle);
            }
            hits.addAll(docHits);
            /* 章节级命中：在命中文档的标题里再找一轮，给全局搜索「文档 > 章节」直达入口。
               只覆盖 html / markdown；在线文档快照与表格不提取（口径见 DocHeadings）。
               分页续取时不再重复追加章节入口。 */
            if (needle != null && offset == 0) {
                hits.addAll(docSectionHits(docHits, needle));
            }
        }

        if (wants(query, "demand")) {
            DemandQuery dq = new DemandQuery();
            dq.setQ(q);
            dq.setReqId(query.getReqId());
            dq.setVersionId(query.getVersionId());
            dq.setStatus(query.getStatus());
            dq.setOwner(query.getOwner());
            dq.setExpectFrom(parseDate(query.getFrom()));
            dq.setExpectTo(parseDate(query.getTo()));
            dq.setOffset(offset);
            dq.setLimit(per);
            DemandPage demands = demandService.page(workspaceId, userId, dq);
            for (Demand d : demands.getItems()) {
                SearchHit h = new SearchHit();
                h.setType("demand");
                h.setId(d.getId());
                h.setTitle(d.getTitle());
                h.setReqId(d.getReqId());
                h.setReqName(projectNames.get(d.getReqId()));
                h.setStatus(d.getStatus());
                h.setExtra(d.getItemKind());
                annotateDemandHit(h, d, q);
                h.setUpdatedAt(d.getUpdatedAt());
                hits.add(h);
            }
        }

        if (wants(query, "case")) {
            String caseStatus = "untested".equals(query.getStatus()) ? "__untested" : query.getStatus();
            List<SearchHit> caseHits = caseMapper.searchFiltered(workspaceId, viewerId, q, Nos.parseCase(q),
                    query.getReqId(), caseStatus, query.getOwner(), query.getFrom(), query.getTo(), per, offset);
            for (SearchHit h : caseHits) {
                h.setExtra(caseExtra(h));
                annotateCaseHit(h, q, needle);
            }
            hits.addAll(caseHits);
        }

        if (wants(query, "attachment") && q != null) {
            hits.addAll(attachmentHits(workspaceId, userId, query, q, projectNames, per, offset));
        }

        Collections.sort(hits, new Comparator<SearchHit>() {
            @Override
            public int compare(SearchHit a, SearchHit b) {
                int byType = typeOrder(a.getType()) - typeOrder(b.getType());
                if (byType != 0) {
                    return byType;
                }
                /* 同类内按更新时间倒序，最近动过的先出现 */
                if (a.getUpdatedAt() == null && b.getUpdatedAt() == null) return 0;
                if (a.getUpdatedAt() == null) return 1;
                if (b.getUpdatedAt() == null) return -1;
                return b.getUpdatedAt().compareTo(a.getUpdatedAt());
            }
        });
        return hits;
    }

    /** 类型为空表示「全部」；指定类型后只查该类，避免无关查询。 */
    private static boolean wants(SearchQuery query, String type) {
        return query.getType() == null || type.equals(query.getType());
    }

    /**
     * 附件命中：文件名与正文（attachment_text）合并后逐条做可见性判定，
     * 不可见 / 目标在回收站 / 不属于请求项目的直接丢弃，保证越权数为 0。
     */
    private List<SearchHit> attachmentHits(String workspaceId, String userId, SearchQuery query, String q,
                                           Map<String, String> projectNames, int per, int offset) {
        List<SearchHit> out = new ArrayList<SearchHit>();
        /* 文件名与正文是两个来源，合并后可见性逐条判定；按可见结果计数跳过已展示部分 */
        int fetch = Math.max(per * 3, per + offset * 2);
        List<AttachmentService.SearchCandidate> candidates =
                attachmentService.searchCandidates(workspaceId, q, Math.min(400, fetch));
        LocalDate from = parseDate(query.getFrom());
        LocalDate to = parseDate(query.getTo());
        int accepted = 0;
        for (AttachmentService.SearchCandidate c : candidates) {
            if (out.size() >= per) {
                break;
            }
            AttachmentService.TargetRef ref = attachmentService.visibleTarget(workspaceId, userId, c.attachment);
            if (ref == null || ref.recycled || !"task".equals(ref.kind) && !"demand".equals(ref.kind)
                    && !"doc".equals(ref.kind) && !"case".equals(ref.kind)) {
                continue;
            }
            if (query.getReqId() != null && !query.getReqId().equals(ref.reqId)) {
                continue;
            }
            LocalDate created = c.attachment.getCreatedAt() == null ? null : c.attachment.getCreatedAt().toLocalDate();
            if (!within(created, from, to)) {
                continue;
            }
            if (accepted++ < offset) {
                continue;
            }
            SearchHit h = new SearchHit();
            String filename = c.attachment.getFilename();
            boolean nameHit = filename != null && !filename.isEmpty()
                    && filename.toLowerCase().contains(q.toLowerCase());
            h.getMatchFields().add(nameHit ? "文件名" : "附件内容");
            h.setType("attachment");
            /* id 用所属对象 id：点击直接打开该任务/需求/文档/用例，最近访问也能复用 */
            h.setId(ref.id);
            h.setTitle(c.attachment.getFilename());
            h.setReqId(ref.reqId);
            h.setReqName(projectNames.get(ref.reqId));
            h.setTargetKind(ref.kind);
            h.setTargetTitle(ref.title);
            h.setExtra(targetKindLabel(ref.kind));
            h.setSnippet(snippetAround(c.matchedText, q));
            h.setUpdatedAt(c.attachment.getCreatedAt());
            out.add(h);
        }
        return out;
    }

    private static String targetKindLabel(String kind) {
        if ("task".equals(kind)) return "任务附件";
        if ("demand".equals(kind)) return "需求附件";
        if ("doc".equals(kind)) return "文档附件";
        if ("case".equals(kind)) return "用例附件";
        return "附件";
    }

    /**
     * 章节级命中：在已命中的文档里按标题再找一轮（大小写不敏感的包含匹配）。
     * 每篇最多 2 节、全部最多 5 节，避免整屏被同一篇的章节刷屏；
     * head 是标题在全文里的序号，前端用 ?h= 深链直达。
     */
    private List<SearchHit> docSectionHits(List<SearchHit> docHits, String lowerNeedle) {
        List<SearchHit> out = new ArrayList<SearchHit>();
        int cap = 5;
        for (SearchHit docHit : docHits) {
            if (out.size() >= cap) {
                break;
            }
            List<String> headings;
            try {
                headings = DocHeadings.of(docMapper.selectById(docHit.getId()));
            } catch (Exception ignored) {
                continue;
            }
            int perDoc = 0;
            for (int i = 0; i < headings.size() && perDoc < 2 && out.size() < cap; i++) {
                String text = headings.get(i);
                if (!text.toLowerCase().contains(lowerNeedle)) {
                    continue;
                }
                SearchHit h = new SearchHit();
                h.setType("doc");
                h.setId(docHit.getId());
                h.setTitle(docHit.getTitle());
                h.setReqId(docHit.getReqId());
                h.setReqName(docHit.getReqName());
                h.setStatus(docHit.getStatus());
                h.setExtra(docHit.getExtra());
                h.setSection(text);
                h.setHead(i);
                h.setUpdatedAt(docHit.getUpdatedAt());
                out.add(h);
                perDoc++;
            }
        }
        return out;
    }

    private static SearchQuery normalize(SearchQuery raw) {
        SearchQuery q = new SearchQuery();
        if (raw != null) {
            q.setQ(Texts.trimToNull(raw.getQ()));
            q.setType(oneOf(raw.getType(), "project", "task", "doc", "demand", "case", "attachment"));
            q.setReqId(Texts.trimToNull(raw.getReqId()));
            q.setVersionId(Texts.trimToNull(raw.getVersionId()));
            q.setStatus(Texts.trimToNull(raw.getStatus()));
            q.setOwner(Texts.trimToNull(raw.getOwner()));
            q.setFrom(Texts.trimToNull(raw.getFrom()));
            q.setTo(Texts.trimToNull(raw.getTo()));
            q.setTaskScope(oneOf(raw.getTaskScope(), "mine", "blocked", "overdue"));
            q.setOffset(Math.max(0, raw.getOffset()));
            q.setLimit(raw.getLimit());
        }
        /* 起止填反时按同一维度对调，避免得到空结果却看不出原因 */
        if (q.getFrom() != null && q.getTo() != null && q.getFrom().compareTo(q.getTo()) > 0) {
            String tmp = q.getFrom();
            q.setFrom(q.getTo());
            q.setTo(tmp);
        }
        return q;
    }

    private static String oneOf(String value, String... allowed) {
        String v = Texts.trimToNull(value);
        if (v == null) {
            return null;
        }
        for (String item : allowed) {
            if (item.equals(v)) {
                return v;
            }
        }
        return null;
    }

    private static LocalDate parseDate(String value) {
        String v = Texts.trimToNull(value);
        if (v == null) {
            return null;
        }
        try {
            return LocalDate.parse(v);
        } catch (Exception e) {
            return null;
        }
    }

    private static List<SearchHit> projectHits(List<ReqProgress> projects, SearchQuery query,
                                               String needle, int per, int offset) {
        List<SearchHit> out = new ArrayList<SearchHit>();
        LocalDate from = parseDate(query.getFrom());
        LocalDate to = parseDate(query.getTo());
        int matched = 0;
        for (ReqProgress p : projects) {
            if (out.size() >= per) {
                break;
            }
            boolean titleHit = contains(p.getName(), needle);
            boolean descHit = contains(p.getDescription(), needle);
            boolean goalHit = contains(p.getObjective(), needle);
            if (needle != null && !titleHit && !descHit && !goalHit) {
                continue;
            }
            if (query.getReqId() != null && !query.getReqId().equals(p.getId())) {
                continue;
            }
            if (query.getStatus() != null && !query.getStatus().equals(p.getStatus())) {
                continue;
            }
            if (query.getOwner() != null && !query.getOwner().equals(p.getOwnerUserId())
                    && !query.getOwner().equals(p.getOwnerName())) {
                continue;
            }
            if (!within(p.getPlannedEnd(), from, to)) {
                continue;
            }
            if (matched++ < offset) {
                continue;
            }
            SearchHit h = new SearchHit();
            h.setType("project");
            h.setId(p.getId());
            h.setTitle(p.getName());
            h.setStatus(p.getStatus());
            h.setExtra(p.getArchivedAt() == null ? "项目" : "项目 · 已归档");
            if (titleHit) h.getMatchFields().add("项目名");
            if (descHit) {
                h.getMatchFields().add("项目描述");
                if (h.getSnippet() == null) h.setSnippet(snippetAround(p.getDescription(), query.getQ()));
            }
            if (goalHit) h.getMatchFields().add("项目目标");
            h.setUpdatedAt(p.getUpdatedAt());
            out.add(h);
        }
        return out;
    }

    private static boolean within(LocalDate value, LocalDate from, LocalDate to) {
        if (from == null && to == null) {
            return true;
        }
        if (value == null) {
            return false;
        }
        if (from != null && value.isBefore(from)) {
            return false;
        }
        return to == null || !value.isAfter(to);
    }

    /** 按编号搜到时要能看出命中理由：编号排在负责人前；未取号保持原样 */
    private static String taskExtra(Task t) {
        String no = Nos.workItem(t.getItemNo());
        if (no.isEmpty()) {
            return t.getOwner();
        }
        String owner = Texts.trimToNull(t.getOwner());
        return owner == null ? no : no + " · " + owner;
    }

    /** 文档命中字段：标题 / 正文；正文摘要已在 SQL 截好窗口 */
    private static void annotateDocHit(SearchHit h, String needle) {
        if (needle == null) {
            return;
        }
        if (contains(h.getTitle(), needle)) {
            h.getMatchFields().add("标题");
        }
        if (contains(h.getSnippet(), needle)) {
            h.getMatchFields().add("正文");
        } else if (!h.getMatchFields().contains("标题")) {
            /* 全文检索可能同义命中（摘要窗口里未必保留关键词），仍按正文解释 */
            h.getMatchFields().add("正文");
        }
    }

    private static void annotateDemandHit(SearchHit h, Demand d, String q) {
        String needle = q == null ? null : q.toLowerCase();
        if (needle == null) {
            return;
        }
        if (contains(d.getTitle(), needle)) h.getMatchFields().add("标题");
        if (contains(d.getDescription(), needle)) {
            h.getMatchFields().add("描述");
            h.setSnippet(snippetAround(d.getDescription(), q));
        }
        if (contains(d.getSource(), needle)) {
            h.getMatchFields().add("来源");
            if (h.getSnippet() == null) h.setSnippet(snippetAround(d.getSource(), q));
        }
        Integer no = Nos.parseDemand(q);
        if (no != null && no.equals(d.getDemandNo())) h.getMatchFields().add("编号");
    }

    private static void annotateCaseHit(SearchHit h, String q, String needle) {
        if (needle == null) {
            return;
        }
        if (contains(h.getTitle(), needle)) h.getMatchFields().add("标题");
        if (contains(h.getExtra(), needle)) h.getMatchFields().add("模块");
        if (h.getSnippet() != null) {
            h.getMatchFields().add("前置条件");
            h.setSnippet(snippetAround(h.getSnippet(), q));
        }
        if (h.getCaseNo() != null && h.getCaseNo().equals(Nos.parseCase(q))) h.getMatchFields().add("编号");
    }

    /** 用例命中理由与工作项同口径：编号在前、模块在后；未取号保持原样 */
    private static String caseExtra(SearchHit h) {
        String no = Nos.testCase(h.getCaseNo());
        if (no.isEmpty()) {
            return h.getExtra();
        }
        String module = Texts.trimToNull(h.getExtra());
        return module == null ? no : no + " · " + module;
    }

    private static int typeOrder(String type) {
        if ("project".equals(type)) return 0;
        if ("task".equals(type)) return 1;
        if ("doc".equals(type)) return 2;
        if ("attachment".equals(type)) return 3;
        if ("demand".equals(type)) return 4;
        return 5;
    }

    private static boolean contains(String value, String lowerNeedle) {
        return value != null && value.toLowerCase().contains(lowerNeedle);
    }

    /** 围绕关键词截取摘要窗口（前后各 30 字符），超出部分用省略号标记 */
    private static String snippetAround(String brief, String q) {
        if (brief == null || brief.isEmpty()) {
            return null;
        }
        if (q == null) {
            return brief.length() <= 80 ? brief : brief.substring(0, 80) + "…";
        }
        String lower = brief.toLowerCase();
        int idx = lower.indexOf(q.toLowerCase());
        if (idx < 0) {
            return brief.length() <= 80 ? brief : brief.substring(0, 80) + "…";
        }
        int start = Math.max(0, idx - 30);
        int end = Math.min(brief.length(), idx + q.length() + 30);
        StringBuilder sb = new StringBuilder();
        if (start > 0) sb.append("…");
        sb.append(brief, start, end);
        if (end < brief.length()) sb.append("…");
        return sb.toString();
    }
}
