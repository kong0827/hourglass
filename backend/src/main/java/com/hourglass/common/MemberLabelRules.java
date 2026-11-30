package com.hourglass.common;

/**
 * 成员展示标签的唯一解析口径：项目角色覆盖空间岗位，兼岗合并，职能码由角色文字推断。
 *
 * <p>花名册、管理视图与周回顾共用这里的规则，避免三处各写一份后语义漂移。
 * 这些标签只用于展示与筛选，不参与鉴权。</p>
 */
public final class MemberLabelRules {

    private MemberLabelRules() {
    }

    /** 项目角色优先；没有覆盖时沿用空间岗位；都为空返回 null。 */
    public static String effectiveRole(String projectRole, String jobTitle) {
        String role = Texts.trimToNull(projectRole);
        return role != null ? role : Texts.trimToNull(jobTitle);
    }

    /** project / workspace / unset，用于解释有效角色来自哪里。 */
    public static String roleSource(String projectRole, String jobTitle) {
        if (Texts.trimToNull(projectRole) != null) {
            return "project";
        }
        return Texts.trimToNull(jobTitle) != null ? "workspace" : "unset";
    }

    /**
     * 自由文本角色 → 职能码（lead/test/design/pm/dev/other）。
     * 规则与周回顾原实现一致；调整关键词会改变历史周期的职能筛选结果，需单独立项。
     */
    public static String roleCode(String title) {
        String t = title == null ? "" : title.toLowerCase();
        /* 职能优先：产品经理归产品、测试经理归测试；「负责人 / 主管」才是管理口径。
           先把明确的职能词判完，再把「经理」当兜底，避免产品经理被吞进负责人。 */
        if (t.contains("负责") || t.contains("主管") || t.contains("lead")) {
            return "lead";
        }
        if (t.contains("测试") || t.contains("qa") || t.contains("质量")) {
            return "test";
        }
        if (t.contains("设计") || t.contains("ui") || t.contains("ux") || t.contains("交互")) {
            return "design";
        }
        if (t.contains("产品") || t.contains("需求") || t.contains("pm") || t.contains("运营")) {
            return "pm";
        }
        if (t.contains("开发") || t.contains("研发") || t.contains("前端") || t.contains("后端")
                || t.contains("技术") || t.contains("工程") || t.contains("dev")) {
            return "dev";
        }
        if (t.contains("经理")) {
            return "lead";
        }
        return "other";
    }
}
