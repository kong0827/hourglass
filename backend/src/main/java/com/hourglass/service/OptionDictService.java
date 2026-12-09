package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.entity.WorkspaceOptionView;
import com.hourglass.mapper.WorkspaceOptionMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 空间级字段候选：文档类型 / 用例类型 / 适用阶段 / 缺陷严重度 / 需求类型。
 * 内置预设留在前端内置，这里只存团队额外添加的值；只做下拉建议，不参与鉴权。
 * 读取与新增对非查看者开放，清理入口只给空间主 / 管理员。
 */
@Service
public class OptionDictService {

    /** 与各字段列宽 varchar(16) 对齐，留出余量 */
    private static final int MAX_LENGTH = 12;
    private static final int MAX_OPTIONS = 100;

    private static final Map<String, String> KINDS = new LinkedHashMap<String, String>();
    static {
        KINDS.put("doc_type", "文档类型");
        KINDS.put("case_type", "用例类型");
        KINDS.put("case_stage", "适用阶段");
        KINDS.put("severity", "缺陷严重度");
        KINDS.put("demand_kind", "需求类型");
    }

    private final WorkspaceOptionMapper mapper;
    private final WorkspaceService workspaceService;
    private final ActivityService activityService;

    public OptionDictService(WorkspaceOptionMapper mapper, WorkspaceService workspaceService,
                             ActivityService activityService) {
        this.mapper = mapper;
        this.workspaceService = workspaceService;
        this.activityService = activityService;
    }

    public Map<String, List<String>> listAll(String userId, String workspaceId) {
        workspaceService.requireMember(userId, workspaceId);
        return loadAll(workspaceId);
    }

    @Transactional
    public Map<String, List<String>> add(String userId, String workspaceId, String rawKind, String rawName) {
        workspaceService.requireWriter(userId, workspaceId);
        String kind = normalizeKind(rawKind);
        String name = cleanName(rawName);
        List<String> current = mapper.selectNames(workspaceId, kind);
        if (current.contains(name)) {
            return loadAll(workspaceId);
        }
        if (current.size() >= MAX_OPTIONS) {
            throw AppException.badRequest(KINDS.get(kind) + "候选最多 " + MAX_OPTIONS + " 项，请先在空间设置里清理");
        }
        mapper.insert(workspaceId, kind, name, mapper.nextSortOrder(workspaceId, kind), userId);
        activityService.logConfig(workspaceId, userId, "新增" + KINDS.get(kind) + "候选「" + name + "」");
        return loadAll(workspaceId);
    }

    @Transactional
    public Map<String, List<String>> remove(String userId, String workspaceId, String rawKind, String rawName) {
        workspaceService.requireManager(userId, workspaceId);
        String kind = normalizeKind(rawKind);
        String name = cleanName(rawName);
        mapper.deleteByName(workspaceId, kind, name);
        activityService.logConfig(workspaceId, userId, "移除" + KINDS.get(kind) + "候选「" + name + "」");
        return loadAll(workspaceId);
    }

    private Map<String, List<String>> loadAll(String workspaceId) {
        Map<String, List<String>> out = new LinkedHashMap<String, List<String>>();
        for (String kind : KINDS.keySet()) {
            out.put(kind, new java.util.ArrayList<String>());
        }
        for (WorkspaceOptionView row : mapper.selectAll(workspaceId)) {
            List<String> list = out.get(row.getKind());
            if (list != null) {
                list.add(row.getName());
            }
        }
        return out;
    }

    static String normalizeKind(String raw) {
        String kind = raw == null ? "" : raw.trim();
        if (!KINDS.containsKey(kind)) {
            throw AppException.badRequest("未知的候选字段：" + kind);
        }
        return kind;
    }

    /** 写入前收敛空白：多空格、换行一律折叠成单个空格，超长截断。 */
    static String cleanName(String raw) {
        String name = raw == null ? "" : raw.replaceAll("\\s+", " ").trim();
        name = Texts.cut(name, MAX_LENGTH);
        if (name.isEmpty()) {
            throw AppException.badRequest("候选值不能为空");
        }
        return name;
    }
}
