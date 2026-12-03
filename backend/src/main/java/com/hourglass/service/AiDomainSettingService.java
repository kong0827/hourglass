package com.hourglass.service;

import com.hourglass.common.AiDomains;
import com.hourglass.common.AppException;
import com.hourglass.entity.AiDomainSetting;
import com.hourglass.mapper.AiDomainMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 团队 AI 能力域开关与授权档位。
 *
 * <p>设置是空间级共享的：只有空间主 / 管理员能改，普通成员按空间设置使用。
 * 没有记录的域等价于「开启 + 确认执行」，所以上线新表不改变任何既有行为。
 */
@Service
public class AiDomainSettingService {

    private final AiDomainMapper mapper;
    private final ProjectAccessService projectAccess;

    public AiDomainSettingService(AiDomainMapper mapper, ProjectAccessService projectAccess) {
        this.mapper = mapper;
        this.projectAccess = projectAccess;
    }

    public Map<String, Object> view(String userId, String workspaceId) {
        Map<String, AiDomainSetting> saved = load(workspaceId);
        List<Map<String, Object>> domains = new ArrayList<Map<String, Object>>();
        for (String id : AiDomains.ids()) {
            AiDomainSetting s = saved.get(id);
            Map<String, Object> row = new LinkedHashMap<String, Object>();
            row.put("domain", id);
            row.put("name", AiDomains.name(id));
            row.put("description", AiDomains.description(id));
            row.put("enabled", s == null || s.getEnabled() == null ? Boolean.TRUE : s.getEnabled());
            row.put("tier", s == null || s.getTier() == null ? AiDomains.TIER_CONFIRM : s.getTier());
            row.put("capabilityCount", AiDomains.capabilitiesOf(id).size());
            domains.add(row);
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("domains", domains);
        out.put("canManage", ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId)));
        return out;
    }

    /** 保存一批能力域设置；返回保存后的完整视图，前端直接重渲染。 */
    public Map<String, Object> save(String userId, String workspaceId, List<AiDomainSetting> rows) {
        if (!ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId))) {
            throw new AppException(403, "只有空间主或管理员可以调整 AI 能力域开关与授权档位");
        }
        if (rows == null || rows.isEmpty()) {
            throw AppException.badRequest("没有要保存的能力域");
        }
        for (AiDomainSetting s : rows) {
            if (s == null || !AiDomains.isValid(s.getDomain())) {
                throw AppException.badRequest("AI 能力域不合法");
            }
            if (!AiDomains.isValidTier(s.getTier())) {
                throw AppException.badRequest("授权档位不合法");
            }
            AiDomainSetting row = new AiDomainSetting();
            row.setWorkspaceId(workspaceId);
            row.setDomain(s.getDomain());
            row.setEnabled(s.getEnabled() == null ? Boolean.TRUE : s.getEnabled());
            row.setTier(s.getTier());
            row.setUpdatedBy(userId);
            row.setUpdatedAt(LocalDateTime.now());
            mapper.upsert(row);
        }
        return view(userId, workspaceId);
    }

    /** 域是否开启；未知或未配置的域按开启处理。 */
    public boolean isEnabled(String workspaceId, String domain) {
        if (domain == null) {
            return true;
        }
        AiDomainSetting s = load(workspaceId).get(domain);
        return s == null || s.getEnabled() == null || s.getEnabled();
    }

    /** 授权档位；未配置按 confirm 处理。 */
    public String tier(String workspaceId, String domain) {
        if (domain == null) {
            return AiDomains.TIER_CONFIRM;
        }
        AiDomainSetting s = load(workspaceId).get(domain);
        return s == null || s.getTier() == null ? AiDomains.TIER_CONFIRM : s.getTier();
    }

    /** 已关闭的域集合，供能力视图一次性覆盖可用性。 */
    public Set<String> disabledDomains(String workspaceId) {
        Map<String, AiDomainSetting> saved = load(workspaceId);
        Set<String> out = new HashSet<String>();
        for (String id : AiDomains.ids()) {
            AiDomainSetting s = saved.get(id);
            if (s != null && s.getEnabled() != null && !s.getEnabled()) {
                out.add(id);
            }
        }
        return out;
    }

    private Map<String, AiDomainSetting> load(String workspaceId) {
        Map<String, AiDomainSetting> map = new HashMap<String, AiDomainSetting>();
        for (AiDomainSetting s : mapper.selectByWorkspace(workspaceId)) {
            if (s != null && s.getDomain() != null) {
                map.put(s.getDomain(), s);
            }
        }
        return map;
    }
}
