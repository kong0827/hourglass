package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.AiCapability;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * 能力额度校验：按 ai_usage_daily 的当日成功调用次数判断，超限直接拒绝。
 *
 * <p>默认 0 = 不限额，保持既有行为；管理员按部署配置统一调整。
 * 这只是调用前的粗校验（并发下可能略微超出），真正的成本护栏仍是 AiClient 的并发槽。
 */
@Service
public class AiCapabilityGuard {

    private final AiUsageService usageService;

    @Value("${app.ai.capability.daily-limit:0}")
    private int dailyLimit;

    public AiCapabilityGuard(AiUsageService usageService) {
        this.usageService = usageService;
    }

    public void check(String workspaceId, String capabilityId) {
        if (dailyLimit <= 0) {
            return;
        }
        AiCapability cap = AiCapabilityRegistry.find(capabilityId);
        if (cap.getUsageIntent() == null) {
            return;
        }
        int used = usageService.callsToday(workspaceId, cap.getUsageIntent());
        if (used >= dailyLimit) {
            throw AppException.tooManyRequests("「" + cap.getName() + "」今日 AI 次数已用完（"
                    + dailyLimit + " 次），明天再试或联系管理员调整额度");
        }
    }
}
