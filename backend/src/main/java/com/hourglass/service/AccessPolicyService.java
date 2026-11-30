package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.dto.AccessPolicyDto;
import com.hourglass.mapper.WorkspaceMapper;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 项目权限档位能力：把「可参与 / 可测试 / 只读 / 不可见」各自能做什么下沉为空间级配置。
 *
 * <p>只配置 write / test 两档；read 恒为「仅查看」，none 恒为「无能力」。
 * 未配置或配置损坏时一律回落到内置默认，默认值与改造前代码口径完全一致。
 * 规则：可参与必须保留「编辑工作项」，可测试不允许「编辑工作项 / 维护项目资料」，
 * 避免通过配置把测试专岗放大成项目写权限。</p>
 */
@Service
public class AccessPolicyService {

    public static final String CAP_EDIT_WORKITEM = "edit_workitem";
    public static final String CAP_MANAGE_PROJECT = "manage_project";
    public static final String CAP_MANAGE_CASE = "manage_case";
    public static final String CAP_EXECUTE_CASE = "execute_case";
    public static final String CAP_MANAGE_TEST_PLAN = "manage_test_plan";
    public static final String CAP_FILE_DEFECT = "file_defect";
    public static final String CAP_CLAIM_TEST = "claim_test";

    private static final List<String> TIERS = Collections.unmodifiableList(java.util.Arrays.asList(
            ProjectAccessService.ACCESS_WRITE, ProjectAccessService.ACCESS_TEST,
            ProjectAccessService.ACCESS_READ, ProjectAccessService.ACCESS_NONE));
    private static final Map<String, String> TIER_LABELS;
    private static final Map<String, String> CAP_LABELS;
    private static final Map<String, String> CAP_DESCRIPTIONS;
    private static final List<String> CAP_ORDER;
    private static final Map<String, List<String>> DEFAULTS;

    /** 配置变更后多实例最多滞后这么久；本实例保存时立即失效 */
    private static final long CACHE_TTL_MS = 30_000L;

    static {
        Map<String, String> tierLabels = new LinkedHashMap<String, String>();
        tierLabels.put(ProjectAccessService.ACCESS_WRITE, "可参与");
        tierLabels.put(ProjectAccessService.ACCESS_TEST, "可测试");
        tierLabels.put(ProjectAccessService.ACCESS_READ, "只读");
        tierLabels.put(ProjectAccessService.ACCESS_NONE, "不可见");
        TIER_LABELS = Collections.unmodifiableMap(tierLabels);

        Map<String, String> labels = new LinkedHashMap<String, String>();
        labels.put(CAP_EDIT_WORKITEM, "编辑工作项");
        labels.put(CAP_MANAGE_PROJECT, "维护项目资料");
        labels.put(CAP_MANAGE_CASE, "维护测试用例");
        labels.put(CAP_EXECUTE_CASE, "执行用例");
        labels.put(CAP_MANAGE_TEST_PLAN, "维护测试计划");
        labels.put(CAP_FILE_DEFECT, "提交缺陷");
        labels.put(CAP_CLAIM_TEST, "认领测试");
        CAP_LABELS = Collections.unmodifiableMap(labels);
        CAP_ORDER = Collections.unmodifiableList(new ArrayList<String>(labels.keySet()));

        Map<String, String> descriptions = new LinkedHashMap<String, String>();
        descriptions.put(CAP_EDIT_WORKITEM, "新建、编辑、流转工作项，维护分类与标签");
        descriptions.put(CAP_MANAGE_PROJECT, "修改项目信息、删除分类、调整项目成员授权，以及需求排期 / 交付判定、发布检查策略");
        descriptions.put(CAP_MANAGE_CASE, "新建、编辑、删除与导入测试用例");
        descriptions.put(CAP_EXECUTE_CASE, "记录用例执行结果、上传失败证据");
        descriptions.put(CAP_MANAGE_TEST_PLAN, "新建/编辑测试计划、圈选用例、标记必测、删除计划");
        descriptions.put(CAP_FILE_DEFECT, "新建缺陷，以及用例执行失败后转缺陷");
        descriptions.put(CAP_CLAIM_TEST, "认领「测试中」工作项的测试负责人");
        CAP_DESCRIPTIONS = Collections.unmodifiableMap(descriptions);

        Map<String, List<String>> defaults = new LinkedHashMap<String, List<String>>();
        defaults.put(ProjectAccessService.ACCESS_WRITE, unmodifiable(new ArrayList<String>(CAP_ORDER)));
        defaults.put(ProjectAccessService.ACCESS_TEST, unmodifiable(java.util.Arrays.asList(
                CAP_EXECUTE_CASE, CAP_MANAGE_TEST_PLAN, CAP_FILE_DEFECT, CAP_CLAIM_TEST)));
        defaults.put(ProjectAccessService.ACCESS_READ, unmodifiable(new ArrayList<String>()));
        defaults.put(ProjectAccessService.ACCESS_NONE, unmodifiable(new ArrayList<String>()));
        DEFAULTS = Collections.unmodifiableMap(defaults);
    }

    private final WorkspaceMapper workspaceMapper;
    private final ActivityService activityService;
    private final ObjectMapper json;
    private final Map<String, Cached> cache = new ConcurrentHashMap<String, Cached>();

    /* ActivityService 反向依赖 ProjectAccessService，直接注入会形成启动期构造器环；
       @Lazy 推迟到首次写审计日志时再取，打断循环 */
    public AccessPolicyService(WorkspaceMapper workspaceMapper, @Lazy ActivityService activityService,
                               ObjectMapper json) {
        this.workspaceMapper = workspaceMapper;
        this.activityService = activityService;
        this.json = json;
    }

    /** 当前生效值；缺失或损坏一律回默认。返回副本，调用方不要修改。 */
    public Map<String, List<String>> effective(String workspaceId) {
        if (workspaceId == null) {
            return copy(DEFAULTS);
        }
        long now = System.currentTimeMillis();
        Cached hit = cache.get(workspaceId);
        if (hit != null && now - hit.at <= CACHE_TTL_MS) {
            return hit.value;
        }
        Map<String, List<String>> parsed = parse(workspaceMapper.selectAccessPolicy(workspaceId));
        cache.put(workspaceId, new Cached(now, parsed));
        return parsed;
    }

    /** 某档位是否具备指定能力；read/none 恒 false。 */
    public boolean allows(String workspaceId, String access, String capability) {
        if (!ProjectAccessService.ACCESS_WRITE.equals(access) && !ProjectAccessService.ACCESS_TEST.equals(access)) {
            return false;
        }
        List<String> caps = effective(workspaceId).get(access);
        return caps != null && caps.contains(capability);
    }

    /** 单测/降级口径：未注入配置服务时按内置默认判定。 */
    public static boolean defaultsAllow(String access, String capability) {
        String tier = ProjectAccessService.normalizeAccess(access);
        if (tier.isEmpty()) {
            /* pm/dev/qa 与空值都是历史「默认参与」 */
            tier = ProjectAccessService.ACCESS_WRITE;
        }
        List<String> caps = DEFAULTS.get(tier);
        return caps != null && caps.contains(capability);
    }

    public static String label(String capability) {
        String label = CAP_LABELS.get(capability);
        return label == null ? capability : label;
    }

    public List<String> capabilities(String workspaceId, String access) {
        List<String> caps = effective(workspaceId).get(access);
        return caps == null ? new ArrayList<String>() : new ArrayList<String>(caps);
    }

    public AccessPolicyDto view(String workspaceId) {
        AccessPolicyDto dto = new AccessPolicyDto();
        dto.setTiers(copy(effective(workspaceId)));
        dto.setDefaults(copy(DEFAULTS));
        List<AccessPolicyDto.Tier> tiers = new ArrayList<AccessPolicyDto.Tier>();
        for (String tier : TIERS) {
            tiers.add(new AccessPolicyDto.Tier(tier, TIER_LABELS.get(tier)));
        }
        dto.setTierOptions(tiers);
        List<AccessPolicyDto.Option> options = new ArrayList<AccessPolicyDto.Option>();
        for (String cap : CAP_ORDER) {
            options.add(new AccessPolicyDto.Option(cap, CAP_LABELS.get(cap), CAP_DESCRIPTIONS.get(cap)));
        }
        dto.setOptions(options);
        return dto;
    }

    /** 保存 write/test 两档；read/none 恒为空，不落库也不接受非法值。 */
    @Transactional
    public Map<String, List<String>> save(String workspaceId, Map<String, List<String>> tiers, String operatorId) {
        if (tiers == null) {
            throw AppException.badRequest("请提交档位能力配置");
        }
        List<String> write = normalize(tiers.get(ProjectAccessService.ACCESS_WRITE), ProjectAccessService.ACCESS_WRITE);
        List<String> test = normalize(tiers.get(ProjectAccessService.ACCESS_TEST), ProjectAccessService.ACCESS_TEST);
        Map<String, List<String>> next = new LinkedHashMap<String, List<String>>();
        next.put(ProjectAccessService.ACCESS_WRITE, write);
        next.put(ProjectAccessService.ACCESS_TEST, test);
        next.put(ProjectAccessService.ACCESS_READ, unmodifiable(new ArrayList<String>()));
        next.put(ProjectAccessService.ACCESS_NONE, unmodifiable(new ArrayList<String>()));
        Map<String, List<String>> before = effective(workspaceId);
        if (before.equals(next)) {
            return copy(next);
        }
        workspaceMapper.updateAccessPolicy(workspaceId, encode(write, test));
        cache.remove(workspaceId);
        activityService.logConfig(workspaceId, operatorId,
                "更新项目档位能力：可参与 " + text(write) + "；可测试 " + text(test));
        return copy(next);
    }

    /** 空间删除/清空后调用，避免缓存残留。 */
    public void evict(String workspaceId) {
        if (workspaceId != null) {
            cache.remove(workspaceId);
        }
    }

    private List<String> normalize(List<String> raw, String tier) {
        Set<String> picked = new LinkedHashSet<String>();
        if (raw != null) {
            for (String value : raw) {
                String cap = value == null ? "" : value.trim();
                if (cap.isEmpty()) {
                    continue;
                }
                if (!CAP_LABELS.containsKey(cap)) {
                    throw AppException.badRequest("档位能力包含未知项：" + cap);
                }
                picked.add(cap);
            }
        }
        if (ProjectAccessService.ACCESS_WRITE.equals(tier) && !picked.contains(CAP_EDIT_WORKITEM)) {
            throw AppException.badRequest("「可参与」必须保留「编辑工作项」");
        }
        if (ProjectAccessService.ACCESS_TEST.equals(tier)
                && (picked.contains(CAP_EDIT_WORKITEM) || picked.contains(CAP_MANAGE_PROJECT))) {
            throw AppException.badRequest("「可测试」不能包含「编辑工作项」或「维护项目资料」；需要这些能力请授予「可参与」");
        }
        List<String> ordered = new ArrayList<String>();
        for (String cap : CAP_ORDER) {
            if (picked.contains(cap)) {
                ordered.add(cap);
            }
        }
        return unmodifiable(ordered);
    }

    private Map<String, List<String>> parse(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return copy(DEFAULTS);
        }
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> obj = json.readValue(raw, Map.class);
            List<String> write = parseCaps(obj.get(ProjectAccessService.ACCESS_WRITE));
            List<String> test = parseCaps(obj.get(ProjectAccessService.ACCESS_TEST));
            /* 存量/手写数据兜底：可参与必须可编辑；可测试剔除写权限类能力 */
            if (!write.contains(CAP_EDIT_WORKITEM)) {
                write.add(0, CAP_EDIT_WORKITEM);
            }
            test.remove(CAP_EDIT_WORKITEM);
            test.remove(CAP_MANAGE_PROJECT);
            Map<String, List<String>> out = new LinkedHashMap<String, List<String>>();
            out.put(ProjectAccessService.ACCESS_WRITE, unmodifiable(write));
            out.put(ProjectAccessService.ACCESS_TEST, unmodifiable(test));
            out.put(ProjectAccessService.ACCESS_READ, unmodifiable(new ArrayList<String>()));
            out.put(ProjectAccessService.ACCESS_NONE, unmodifiable(new ArrayList<String>()));
            return out;
        } catch (Exception ignored) {
            return copy(DEFAULTS);
        }
    }

    @SuppressWarnings("unchecked")
    private List<String> parseCaps(Object value) {
        Set<String> picked = new LinkedHashSet<String>();
        if (value instanceof List) {
            for (Object item : (List<Object>) value) {
                String cap = item == null ? "" : String.valueOf(item).trim();
                if (CAP_LABELS.containsKey(cap)) {
                    picked.add(cap);
                }
            }
        }
        List<String> ordered = new ArrayList<String>();
        for (String cap : CAP_ORDER) {
            if (picked.contains(cap)) {
                ordered.add(cap);
            }
        }
        return ordered;
    }

    private String encode(List<String> write, List<String> test) {
        Map<String, List<String>> out = new LinkedHashMap<String, List<String>>();
        out.put(ProjectAccessService.ACCESS_WRITE, write);
        out.put(ProjectAccessService.ACCESS_TEST, test);
        try {
            return json.writeValueAsString(out);
        } catch (Exception e) {
            throw new AppException(500, "档位能力保存失败");
        }
    }

    private static String text(List<String> caps) {
        if (caps.isEmpty()) {
            return "（无）";
        }
        List<String> labels = new ArrayList<String>();
        for (String cap : caps) {
            labels.add(CAP_LABELS.get(cap));
        }
        return "[" + String.join("、", labels) + "]";
    }

    private static Map<String, List<String>> copy(Map<String, List<String>> source) {
        Map<String, List<String>> out = new LinkedHashMap<String, List<String>>();
        for (String tier : TIERS) {
            List<String> caps = source.get(tier);
            out.put(tier, unmodifiable(caps == null ? new ArrayList<String>() : new ArrayList<String>(caps)));
        }
        return out;
    }

    private static List<String> unmodifiable(List<String> list) {
        return Collections.unmodifiableList(list);
    }

    private static final class Cached {
        private final long at;
        private final Map<String, List<String>> value;

        private Cached(long at, Map<String, List<String>> value) {
            this.at = at;
            this.value = value;
        }
    }
}
