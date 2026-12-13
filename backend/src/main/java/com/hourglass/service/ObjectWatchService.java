package com.hourglass.service;

import com.hourglass.common.Texts;
import org.springframework.stereotype.Service;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 关注/取关的统一入口：把需求、工作项、文档、版本、发布计划五套既有 watch 服务收成一个门面。
 * 助手只依赖这一个 Bean，避免为了一个「关注」把四条 watch 服务都塞进构造函数。
 * 各服务内部仍做可见性校验与幂等写入，这里只做类型归一与参数顺序抹平。
 */
@Service
public class ObjectWatchService {

    public static final String DEMAND = "demand";
    public static final String TASK = "task";
    public static final String DOC = "doc";
    public static final String VERSION = "version";
    public static final String RELEASE_PLAN = "release_plan";

    private static final Set<String> TYPES = new LinkedHashSet<String>(Arrays.asList(
            DEMAND, TASK, DOC, VERSION, RELEASE_PLAN));

    private final DemandWatchService demandWatchService;
    private final TaskWatchService taskWatchService;
    private final VersionWatchService versionWatchService;
    private final ReleasePrepService releasePrepService;
    private final RequirementDocService docService;

    public ObjectWatchService(DemandWatchService demandWatchService,
                              TaskWatchService taskWatchService,
                              VersionWatchService versionWatchService,
                              ReleasePrepService releasePrepService,
                              RequirementDocService docService) {
        this.demandWatchService = demandWatchService;
        this.taskWatchService = taskWatchService;
        this.versionWatchService = versionWatchService;
        this.releasePrepService = releasePrepService;
        this.docService = docService;
    }

    /** 类型归一：接受中英文与常见别名；不支持的类型返回 null */
    public static String normalizeType(String raw) {
        String v = Texts.trimToNull(raw);
        if (v == null) {
            return null;
        }
        String lower = v.toLowerCase(Locale.ROOT);
        if (DEMAND.equals(lower) || "需求".equals(v)) {
            return DEMAND;
        }
        if (TASK.equals(lower) || "工作项".equals(v) || "任务".equals(v)) {
            return TASK;
        }
        if (DOC.equals(lower) || "document".equals(lower) || "文档".equals(v)) {
            return DOC;
        }
        if (VERSION.equals(lower) || "版本".equals(v)) {
            return VERSION;
        }
        if (RELEASE_PLAN.equals(lower) || "发布计划".equals(v) || "releaseplan".equals(lower)) {
            return RELEASE_PLAN;
        }
        return null;
    }

    public static String typeLabel(String type) {
        if (DEMAND.equals(type)) {
            return "需求";
        }
        if (TASK.equals(type)) {
            return "工作项";
        }
        if (DOC.equals(type)) {
            return "文档";
        }
        if (VERSION.equals(type)) {
            return "版本";
        }
        if (RELEASE_PLAN.equals(type)) {
            return "发布计划";
        }
        return "对象";
    }

    public static boolean supports(String type) {
        return type != null && TYPES.contains(type);
    }

    /**
     * 关注或取关，返回操作后的关注态。
     * 各服务的参数顺序不一致（版本是 workspaceId 在前），统一在这里对齐。
     */
    public boolean setWatched(String workspaceId, String userId, String type, String objectId, boolean watch) {
        if (!supports(type) || Texts.trimToNull(objectId) == null) {
            return false;
        }
        if (DEMAND.equals(type)) {
            Map<String, Object> res = watch ? demandWatchService.watch(userId, workspaceId, objectId)
                    : demandWatchService.unwatch(userId, workspaceId, objectId);
            return Boolean.TRUE.equals(res.get("watching"));
        }
        if (TASK.equals(type)) {
            Map<String, Object> res = watch ? taskWatchService.watch(userId, workspaceId, objectId)
                    : taskWatchService.unwatch(userId, workspaceId, objectId);
            return Boolean.TRUE.equals(res.get("watching"));
        }
        if (VERSION.equals(type)) {
            Map<String, Object> res = watch ? versionWatchService.watch(workspaceId, userId, objectId)
                    : versionWatchService.unwatch(workspaceId, userId, objectId);
            return Boolean.TRUE.equals(res.get("watching"));
        }
        if (RELEASE_PLAN.equals(type)) {
            Map<String, Object> res = watch ? releasePrepService.watch(userId, workspaceId, objectId)
                    : releasePrepService.unwatch(userId, workspaceId, objectId);
            return Boolean.TRUE.equals(res.get("watching"));
        }
        return docService.setWatch(workspaceId, userId, objectId, watch);
    }
}
