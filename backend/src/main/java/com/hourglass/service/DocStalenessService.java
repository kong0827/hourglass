package com.hourglass.service;

import com.hourglass.common.Consts;
import com.hourglass.dto.AiDocStalenessResponse;
import com.hourglass.dto.StaleDemandRow;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TaskMapper;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * 文档陈旧检测：文档更新后，关联需求或工作项又发生变化时给出提示。
 *
 * <p>零模型：只比较时间戳。
 * <ul>
 *   <li>需求：文档更新后新关联，或需求本身在文档更新后被修改；</li>
 *   <li>工作项：文档更新后新增、修改（含取消）、删除（含回收站）。</li>
 * </ul>
 * 检测只读，不写库；「忽略本次」由前端把签名记在本机，服务端不做已读状态。
 */
@Service
public class DocStalenessService {

    private static final int MAX_ITEMS = 50;
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final RequirementDocService docService;
    private final RequirementDocMapper docMapper;
    private final TaskMapper taskMapper;

    public DocStalenessService(RequirementDocService docService, RequirementDocMapper docMapper,
                               TaskMapper taskMapper) {
        this.docService = docService;
        this.docMapper = docMapper;
        this.taskMapper = taskMapper;
    }

    public AiDocStalenessResponse check(String userId, String workspaceId, String docId) {
        RequirementDoc doc = docService.getVisible(workspaceId, userId, docId);
        return evaluate(workspaceId, doc);
    }

    /** 规则比较：调用方已完成可见性校验。 */
    public AiDocStalenessResponse evaluate(String workspaceId, RequirementDoc doc) {
        AiDocStalenessResponse res = new AiDocStalenessResponse();
        res.setDocId(doc.getId());
        LocalDateTime base = doc.getUpdatedAt() != null ? doc.getUpdatedAt() : doc.getCreatedAt();
        if (base == null) {
            return res;
        }
        res.setBaseUpdatedAt(base.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));

        List<Change> changes = new ArrayList<Change>();

        for (StaleDemandRow d : docMapper.selectDemandsForStaleness(workspaceId, doc.getId())) {
            if (d.getLinkedAt() != null && d.getLinkedAt().isAfter(base)) {
                changes.add(new Change("demand_linked", d.getId(), d.getTitle(),
                        "文档更新后关联了这条需求", d.getLinkedAt()));
            } else if (d.getUpdatedAt() != null && d.getUpdatedAt().isAfter(base)) {
                changes.add(new Change("demand_updated", d.getId(), d.getTitle(),
                        "需求在文档更新后被修改", d.getUpdatedAt()));
            }
        }

        for (Task t : taskMapper.selectByReqDocForStaleness(workspaceId, doc.getId())) {
            LocalDateTime created = t.getCreatedAt();
            LocalDateTime updated = t.getUpdatedAt();
            LocalDateTime deleted = t.getDeletedAt();
            if (deleted != null && deleted.isAfter(base)) {
                changes.add(new Change("task_removed", t.getId(), t.getTitle(),
                        "文档更新后移入回收站", deleted));
            } else if (deleted != null) {
                continue;
            } else if (created != null && created.isAfter(base)) {
                changes.add(new Change("task_added", t.getId(), t.getTitle(),
                        "文档更新后新增的工作项", created));
            } else if (updated != null && updated.isAfter(base)) {
                String status = Consts.columnName(t.getBoardColumn());
                changes.add(new Change("task_updated", t.getId(), t.getTitle(),
                        "工作项在文档更新后修改（当前「" + status + "」）", updated));
            }
        }

        if (changes.isEmpty()) {
            return res;
        }
        Collections.sort(changes, new Comparator<Change>() {
            @Override
            public int compare(Change a, Change b) {
                return b.at.compareTo(a.at);
            }
        });

        int demandCount = 0;
        int added = 0;
        int updatedCount = 0;
        int removed = 0;
        for (Change c : changes) {
            if (c.kind.startsWith("demand_")) {
                demandCount++;
            } else if ("task_added".equals(c.kind)) {
                added++;
            } else if ("task_updated".equals(c.kind)) {
                updatedCount++;
            } else if ("task_removed".equals(c.kind)) {
                removed++;
            }
        }
        AiDocStalenessResponse.Counts counts = res.getCounts();
        counts.setDemands(demandCount);
        counts.setTasksAdded(added);
        counts.setTasksUpdated(updatedCount);
        counts.setTasksRemoved(removed);

        List<String> parts = new ArrayList<String>();
        if (demandCount > 0) parts.add("需求变更 " + demandCount + " 项");
        if (added > 0) parts.add("工作项新增 " + added + " 项");
        if (updatedCount > 0) parts.add("工作项修改 " + updatedCount + " 项");
        if (removed > 0) parts.add("工作项删除 " + removed + " 项");
        res.setSummary("文档更新后：" + join(parts));
        res.setStale(true);

        StringBuilder sig = new StringBuilder();
        for (Change c : changes) {
            sig.append(c.kind).append('|').append(c.id).append('|')
                    .append(c.at == null ? "" : c.at.toString()).append('\n');
        }
        res.setSignature(md5(sig.toString()));

        int limit = Math.min(changes.size(), MAX_ITEMS);
        for (int i = 0; i < limit; i++) {
            Change c = changes.get(i);
            AiDocStalenessResponse.Item item = new AiDocStalenessResponse.Item();
            item.setKind(c.kind);
            item.setId(c.id);
            item.setTitle(c.title);
            item.setDetail(c.detail);
            item.setAt(c.at == null ? "" : c.at.format(TIME));
            res.getItems().add(item);
        }
        return res;
    }

    private static String join(List<String> parts) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            if (i > 0) {
                sb.append("、");
            }
            sb.append(parts.get(i));
        }
        return sb.toString();
    }

    private static String md5(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] digest = md.digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(text.hashCode());
        }
    }

    private static class Change {
        final String kind;
        final String id;
        final String title;
        final String detail;
        final LocalDateTime at;

        Change(String kind, String id, String title, String detail, LocalDateTime at) {
            this.kind = kind;
            this.id = id;
            this.title = title;
            this.detail = detail;
            this.at = at == null ? LocalDateTime.MIN : at;
        }
    }
}
