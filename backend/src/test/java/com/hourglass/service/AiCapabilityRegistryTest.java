package com.hourglass.service;

import com.hourglass.common.AiDomains;
import com.hourglass.dto.AiCapabilitiesView;
import com.hourglass.dto.AiCapability;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 能力注册表：定义完整性与按权限 / 额度组装视图 */
class AiCapabilityRegistryTest {

    @Test
    void specsHaveUniqueIdsAndCompleteMetadata() {
        Set<String> ids = new HashSet<String>();
        for (AiCapability c : AiCapabilityRegistry.all()) {
            assertTrue(ids.add(c.getId()), "id 重复：" + c.getId());
            assertNotNull(c.getName());
            assertNotNull(c.getGenerateEndpoint());
            assertFalse(c.getContexts().isEmpty(), "缺少页面上下文：" + c.getId());
            assertFalse(c.getResultKind() == null || c.getResultKind().trim().isEmpty(), "缺少产出类型：" + c.getId());
            if (c.isRequiresWrite()) {
                assertTrue(c.getUsageIntent() != null, "写类能力应计入用量：" + c.getId());
            }
            if (!"assistant.chat".equals(c.getId())) {
                assertNotNull(c.getDomain(), "缺少能力域：" + c.getId());
            }
        }
        /* 文档页三个入口必须都在，避免后续改名把菜单弄空 */
        assertNotNull(AiCapabilityRegistry.find("reqdoc.split"));
        assertNotNull(AiCapabilityRegistry.find("reqdoc.audit"));
        assertNotNull(AiCapabilityRegistry.find("reqdoc.testcases"));
        assertEquals("/api/ai/testcases/apply",
                AiCapabilityRegistry.find("reqdoc.testcases").getApplyEndpoint());
        AiCapability formDraft = AiCapabilityRegistry.find("field.form_draft");
        assertEquals("/api/ai/drafts/form", formDraft.getGenerateEndpoint());
        assertEquals("draft:form", formDraft.getUsageIntent());
        assertTrue(formDraft.isRequiresWrite());
        assertTrue(formDraft.isRequiresProject());
        assertTrue(formDraft.getContexts().contains("demand.form"));
        assertTrue(formDraft.getContexts().contains("task.drawer"));
    }

    @Test
    void unknownCapabilityFailsLoudly() {
        assertThrows(IllegalArgumentException.class, () -> AiCapabilityRegistry.find("reqdoc.missing"));
    }

    /** 阅读页 AI 菜单：目录整理与评论总结在阅读态也要出，选区动作覆盖总结 */
    @Test
    void docReaderMenuOffersTocAndCommentSummary() {
        AiCapability toc = AiCapabilityRegistry.find("reqdoc.toc");
        assertTrue(toc.getContexts().contains("reqdoc.reader"), "阅读页应能发起整理目录");
        assertTrue(toc.getContexts().contains("reqdoc.editor"));
        AiCapability comments = AiCapabilityRegistry.find("reqdoc.comment_summary");
        assertTrue(comments.getContexts().contains("reqdoc.reader"));
        assertTrue(comments.getContexts().contains("reqdoc.editor"));
        assertTrue(AiCapabilityRegistry.find("reqdoc.selection").getSummary().contains("总结"));
    }

    /** 用例清单的完整性检查：只读、按项目、与文档完成度同属归因域 */
    @Test
    void caseAuditIsReadOnlyProjectScoped() {
        AiCapability audit = AiCapabilityRegistry.find("case.audit");
        assertTrue(audit.getContexts().contains(AiCapabilityRegistry.CTX_CASE_LIST));
        assertEquals("/api/ai/test-cases/audit", audit.getGenerateEndpoint());
        assertNull(audit.getApplyEndpoint());
        assertFalse(audit.isRequiresWrite(), "只给结论与建议，不改数据");
        assertTrue(audit.isRequiresProject());
        assertEquals(AiDomains.ATTRIBUTION, audit.getDomain());
        assertEquals("feature:case_audit", audit.getUsageIntent());
    }

    @Test
    void planAuditIsReadOnlyPlanScoped() {
        AiCapability audit = AiCapabilityRegistry.find("plan.audit");
        assertTrue(audit.getContexts().contains(AiCapabilityRegistry.CTX_PLAN_DETAIL));
        assertEquals("/api/ai/test-plans/audit", audit.getGenerateEndpoint());
        assertNull(audit.getApplyEndpoint());
        assertFalse(audit.isRequiresWrite(), "只给发布前结论与建议，不改计划");
        assertTrue(audit.isRequiresProject());
        assertEquals(AiDomains.ATTRIBUTION, audit.getDomain());
        assertEquals("feature:plan_audit", audit.getUsageIntent());
    }

    @Test
    void domainMappingMatchesRegisteredCapabilities() {
        Set<String> registered = new HashSet<String>();
        for (AiCapability c : AiCapabilityRegistry.all()) {
            registered.add(c.getId());
        }
        for (String id : AiDomains.mappedCapabilityIds()) {
            assertTrue(registered.contains(id), "能力域映射了未注册的能力：" + id);
        }
        assertNull(AiDomains.domainOf("assistant.chat"), "助手是复合能力，不参与域开关");
    }

    @Test
    void assembleOverlaysDisabledDomains() {
        Set<String> disabled = new HashSet<String>(Arrays.asList(AiDomains.ATTRIBUTION));

        AiCapabilitiesView v = AiCapabilityRegistry.assemble(AiCapabilityRegistry.all(), true, "正常",
                "team", "团队 AI", "owner", true, new HashMap<String, Integer>(), 0, disabled);

        AiCapability audit = byId(v, "reqdoc.audit");
        assertFalse(audit.isAvailable(), "关闭的域不应可用");
        assertTrue(audit.getUnavailableReason().contains("归因"));

        AiCapability draft = byId(v, "field.form_draft");
        assertTrue(draft.isAvailable(), "未关闭的草稿域仍可用");
        assertEquals(AiDomains.DRAFT, draft.getDomain());

        AiCapability cases = byId(v, "reqdoc.testcases");
        assertTrue(cases.isAvailable(), "未关闭的成文域仍可用");
        assertEquals(AiDomains.COMPOSE, cases.getDomain());

        AiCapability assistant = byId(v, "assistant.chat");
        assertNull(assistant.getDomain(), "助手不参与域开关");
        assertTrue(assistant.isAvailable());
    }

    @Test
    void assembleMarksEverythingAvailableWithoutLimits() {
        AiCapabilitiesView v = AiCapabilityRegistry.assemble(AiCapabilityRegistry.all(), true, "正常",
                "team", "团队 AI", "member", true, new HashMap<String, Integer>(), 0);

        assertTrue(v.isAiReady());
        assertTrue(v.isCanWriteAnyProject());
        for (AiCapability c : v.getCapabilities()) {
            assertTrue(c.isAvailable(), "应可用：" + c.getId());
            assertNull(c.getUnavailableReason());
            assertNull(c.getDailyLimit(), "默认不限额：" + c.getId());
            assertNull(c.getRemainingToday());
        }
    }

    @Test
    void assembleBlocksWhenAiMissing() {
        AiCapabilitiesView v = AiCapabilityRegistry.assemble(AiCapabilityRegistry.all(), false, "未配置 AI",
                "none", "未配置", "member", true, new HashMap<String, Integer>(), 0);

        for (AiCapability c : v.getCapabilities()) {
            assertFalse(c.isAvailable(), "AI 不可用时不应可用：" + c.getId());
            assertEquals("未配置 AI", c.getUnavailableReason());
        }
    }

    @Test
    void assembleBlocksWriteCapabilitiesForReadOnlyMember() {
        AiCapabilitiesView v = AiCapabilityRegistry.assemble(AiCapabilityRegistry.all(), true, "正常",
                "team", "团队 AI", "member", false, new HashMap<String, Integer>(), 0);

        for (AiCapability c : v.getCapabilities()) {
            if (c.isRequiresWrite()) {
                assertFalse(c.isAvailable(), "只读用户不应可用：" + c.getId());
                assertEquals("当前空间没有你可写的项目", c.getUnavailableReason());
            } else {
                assertTrue(c.isAvailable(), "只读能力仍应可用：" + c.getId());
            }
        }
    }

    @Test
    void assembleAppliesDailyLimitByUsageIntent() {
        Map<String, Integer> used = new HashMap<String, Integer>();
        used.put("feature:testcase_gen", 3);
        used.put("feature:reqdoc_split", 1);

        AiCapabilitiesView v = AiCapabilityRegistry.assemble(AiCapabilityRegistry.all(), true, "正常",
                "team", "团队 AI", "owner", true, used, 3);

        AiCapability cases = byId(v, "reqdoc.testcases");
        assertEquals(Integer.valueOf(3), cases.getDailyLimit());
        assertEquals(Integer.valueOf(3), cases.getUsedToday());
        assertEquals(Integer.valueOf(0), cases.getRemainingToday());
        assertFalse(cases.isAvailable());
        assertTrue(cases.getUnavailableReason().contains("今日 AI 次数已用完"));

        AiCapability split = byId(v, "reqdoc.split");
        assertEquals(Integer.valueOf(1), split.getUsedToday());
        assertEquals(Integer.valueOf(2), split.getRemainingToday());
        assertTrue(split.isAvailable());

        AiCapability assistant = byId(v, "assistant.chat");
        assertNull(assistant.getDailyLimit(), "助手走独立限流，不计能力额度");
        assertNull(assistant.getUsedToday());
        assertTrue(assistant.isAvailable());
    }

    private static AiCapability byId(AiCapabilitiesView v, String id) {
        List<AiCapability> list = v.getCapabilities();
        for (AiCapability c : list) {
            if (id.equals(c.getId())) {
                return c;
            }
        }
        throw new AssertionError("没有这个能力：" + id);
    }
}
