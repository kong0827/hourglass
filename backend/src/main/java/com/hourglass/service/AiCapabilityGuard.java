package com.hourglass.service;

import com.hourglass.common.AiDomains;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiCapability;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * 能力额度与能力域校验。
 *
 * <p>校验分两步：先看能力域是否在本空间开启（团队 AI 面板的开关），
 * 再按 ai_usage_daily 的当日成功调用次数判断额度。超限直接拒绝。
 *
 * <p>默认 0 = 不限额，保持既有行为；管理员按部署配置统一调整。
 * 这只是调用前的粗校验（并发下可能略微超出），真正的成本护栏仍是 AiClient 的并发槽。
 */
@Service
public class AiCapabilityGuard {

    private final AiUsageService usageService;
    private final AiDomainSettingService domainSettings;

    @Value("${app.ai.capability.daily-limit:0}")
    private int dailyLimit;

    public AiCapabilityGuard(AiUsageService usageService, AiDomainSettingService domainSettings) {
        this.usageService = usageService;
        this.domainSettings = domainSettings;
    }

    /** 生成草稿前的校验：能力域开启 + 当日额度。 */
    public void check(String workspaceId, String capabilityId) {
        AiCapability cap = AiCapabilityRegistry.find(capabilityId);
        assertDomainEnabled(workspaceId, cap);
        if (dailyLimit <= 0) {
            return;
        }
        if (cap.getUsageIntent() == null) {
            return;
        }
        int used = usageService.callsToday(workspaceId, cap.getUsageIntent());
        if (used >= dailyLimit) {
            throw AppException.tooManyRequests("「" + cap.getName() + "」今日 AI 次数已用完（"
                    + dailyLimit + " 次），明天再试或联系管理员调整额度");
        }
    }

    /** 把草稿写入前的校验：能力域关闭或只建议档位都不允许写入。不涉及落库的能力直接放行。 */
    public void checkApply(String workspaceId, String capabilityId) {
        AiCapability cap = AiCapabilityRegistry.find(capabilityId);
        if (cap.getApplyEndpoint() == null || cap.getDomain() == null) {
            return;
        }
        assertDomainEnabled(workspaceId, cap);
        if (AiDomains.TIER_SUGGEST.equals(domainSettings.tier(workspaceId, cap.getDomain()))) {
            throw new AppException(403, "「" + AiDomains.name(cap.getDomain())
                    + "」当前为只建议档位，不会直接写入；请在 AI 设置改为「确认执行」，或改用人工操作");
        }
    }

    /** 仅校验能力域开关，供不需要额度的只读/落库路径复用。 */
    public void assertDomainEnabled(String workspaceId, AiCapability cap) {
        if (cap.getDomain() != null && !domainSettings.isEnabled(workspaceId, cap.getDomain())) {
            throw new AppException(403, "「" + AiDomains.name(cap.getDomain())
                    + "」能力已在本空间关闭，联系空间管理员开启");
        }
    }
}
