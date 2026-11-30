package com.hourglass.common;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/** 有效角色与职能码的共享口径：项目角色覆盖岗位，关键词分类保持周回顾原规则。 */
class MemberLabelRulesTest {

    @Test
    void projectRoleOverridesJobTitleAndTrims() {
        assertEquals("业务接口人", MemberLabelRules.effectiveRole(" 业务接口人 ", "后端开发"));
        assertEquals("后端开发", MemberLabelRules.effectiveRole("  ", " 后端开发 "));
        assertNull(MemberLabelRules.effectiveRole(null, "  "));
    }

    @Test
    void roleSourceExplainsWhyMemberIsVisible() {
        assertEquals("project", MemberLabelRules.roleSource("项目经理", "后端开发"));
        assertEquals("workspace", MemberLabelRules.roleSource(null, "后端开发"));
        assertEquals("unset", MemberLabelRules.roleSource(" ", null));
    }

    @Test
    void roleCodeKeepsFunctionFirstThenLead() {
        assertEquals("pm", MemberLabelRules.roleCode("产品经理"));
        assertEquals("test", MemberLabelRules.roleCode("测试经理"));
        assertEquals("design", MemberLabelRules.roleCode("交互设计"));
        assertEquals("dev", MemberLabelRules.roleCode("后端开发"));
        assertEquals("lead", MemberLabelRules.roleCode("技术负责人"));
        assertEquals("lead", MemberLabelRules.roleCode("项目经理"));
        assertEquals("pm", MemberLabelRules.roleCode("PM"));
        assertEquals("other", MemberLabelRules.roleCode("业务接口人"));
        assertEquals("other", MemberLabelRules.roleCode(null));
    }
}
