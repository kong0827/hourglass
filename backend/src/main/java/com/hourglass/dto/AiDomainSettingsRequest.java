package com.hourglass.dto;

import com.hourglass.entity.AiDomainSetting;
import lombok.Data;

import java.util.List;

/** 团队 AI 能力域批量保存请求：一次提交若干域的开关与授权档位。 */
@Data
public class AiDomainSettingsRequest {
    private List<AiDomainSetting> domains;
}
