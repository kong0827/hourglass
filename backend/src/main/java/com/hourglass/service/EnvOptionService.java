package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.mapper.WorkspaceEnvOptionMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 空间级执行环境候选：团队成员共享的下拉建议。
 * 读取与新增对所有非查看者开放（测试执行时会不断出现新的浏览器 / 设备组合），
 * 清理入口只在空间主 / 管理员，避免候选被随手删掉。
 */
@Service
public class EnvOptionService {

    /** 与执行环境输入框 maxlength 一致 */
    private static final int MAX_LENGTH = 120;
    private static final int MAX_OPTIONS = 200;

    private final WorkspaceEnvOptionMapper mapper;
    private final WorkspaceService workspaceService;
    private final ActivityService activityService;

    public EnvOptionService(WorkspaceEnvOptionMapper mapper, WorkspaceService workspaceService,
                            ActivityService activityService) {
        this.mapper = mapper;
        this.workspaceService = workspaceService;
        this.activityService = activityService;
    }

    public List<String> list(String userId, String workspaceId) {
        workspaceService.requireMember(userId, workspaceId);
        return mapper.selectNames(workspaceId);
    }

    @Transactional
    public List<String> add(String userId, String workspaceId, String rawName) {
        workspaceService.requireWriter(userId, workspaceId);
        String name = cleanName(rawName);
        List<String> current = mapper.selectNames(workspaceId);
        if (current.contains(name)) {
            return current;
        }
        if (current.size() >= MAX_OPTIONS) {
            throw AppException.badRequest("执行环境候选最多 " + MAX_OPTIONS + " 项，请先在空间设置里清理");
        }
        mapper.insert(workspaceId, name, mapper.nextSortOrder(workspaceId), userId);
        activityService.logConfig(workspaceId, userId, "新增执行环境候选「" + name + "」");
        return mapper.selectNames(workspaceId);
    }

    @Transactional
    public List<String> remove(String userId, String workspaceId, String rawName) {
        workspaceService.requireManager(userId, workspaceId);
        String name = cleanName(rawName);
        mapper.deleteByName(workspaceId, name);
        activityService.logConfig(workspaceId, userId, "移除执行环境候选「" + name + "」");
        return mapper.selectNames(workspaceId);
    }

    /** 写入前收敛空白：多空格、换行一律折叠成单个空格，超长截断。 */
    static String cleanName(String raw) {
        String name = raw == null ? "" : raw.replaceAll("\\s+", " ").trim();
        name = Texts.cut(name, MAX_LENGTH);
        if (name.isEmpty()) {
            throw AppException.badRequest("执行环境不能为空");
        }
        return name;
    }
}
