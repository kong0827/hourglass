package com.hourglass.dto;

import com.hourglass.common.AiProviders;
import lombok.Data;

import java.util.List;

/** 平台管理员看到的团队 AI 配置；Key 只回掩码。 */
@Data
public class SharedAiSettingsView {

    private boolean enabled;
    private String provider;
    private String baseUrl;
    private String model;
    private boolean hasKey;
    /** 形如 sk-****a1b2，没配过为 null */
    private String apiKeyMasked;
    /** 密钥解不开时为 true：提示管理员重填（换过部署密钥会出现） */
    private boolean keyBroken;
    private boolean allowPersonal;
    /** 当前生效的三项超时（毫秒）；未单独配置时等于环境变量默认值 */
    private int connectTimeoutMs;
    private int readTimeoutMs;
    private int streamTimeoutMs;
    /** 环境变量默认值（毫秒），界面用来提示「当前值是否被单独调整过」 */
    private int defaultConnectTimeoutMs;
    private int defaultReadTimeoutMs;
    private int defaultStreamTimeoutMs;
    /** 一句话说明当前状态 */
    private String status;
    private String updatedBy;
    private String updatedAt;
    /** 可选厂商清单，由后端下发，前端不硬编码 */
    private List<AiProviders.Preset> presets;
}
