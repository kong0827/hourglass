package com.hourglass.common;

import com.hourglass.dto.AiConfigView;

/** AI 配置是否可用：助手与能力注册表共用同一判定，避免「菜单说能用、请求说没配置」。 */
public final class AiReadiness {

    public static boolean ready(AiConfigView cfg) {
        if (cfg == null || !cfg.isEnabled()) {
            return false;
        }
        if ("team".equals(cfg.getSource()) || "workspace".equals(cfg.getSource())) {
            return true;
        }
        if (!"personal".equals(cfg.getSource()) || cfg.isKeyBroken()) {
            return false;
        }
        boolean hasKey = cfg.isHasKey() || "ollama".equals(cfg.getProvider());
        return hasKey && notBlank(cfg.getBaseUrl()) && notBlank(cfg.getModel());
    }

    private static boolean notBlank(String s) {
        return s != null && !s.trim().isEmpty();
    }

    private AiReadiness() {
    }
}
