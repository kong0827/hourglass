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

    /** 工作项抽屉「AI 建需求并关联」：挂 task.drawer、归草稿域、需要项目写权限 */
    @Test
    void demandFromTaskIsDraftOnTaskDrawer() {
        AiCapability cap = AiCapabilityRegistry.find("demand.from_task");
        assertNotNull(cap);
        assertTrue(cap.getContexts().contains(AiCapabilityRegistry.CTX_TASK_DRAWER));
        assertEquals("/api/ai/drafts/demand-from-task", cap.getGenerateEndpoint());
        assertNull(cap.getApplyEndpoint(), "创建走原有需求保存接口，不设 apply 端点");
        assertTrue(cap.isRequiresWrite());
        assertTrue(cap.isRequiresProject());
        assertEquals(AiDomains.DRAFT, cap.getDomain());
        assertEquals("draft:demand_from_task", cap.getUsageIntent());
    }

    /** 测试用例「AI 建需求并关联」：挂 case.drawer / case.list、归草稿域、需要项目写权限 */
    @Test
    void demandFromCaseIsDraftOnCaseContexts() {
        AiCapability cap = AiCapabilityRegistry.find("demand.from_case");
        assertNotNull(cap);
        assertTrue(cap.getContexts().contains(AiCapabilityRegistry.CTX_CASE_DRAWER));
        assertTrue(cap.getContexts().contains(AiCapabilityRegistry.CTX_CASE_LIST));
        assertEquals("/api/ai/drafts/demand-from-case", cap.getGenerateEndpoint());
        assertNull(cap.getApplyEndpoint(), "创建走原有需求保存接口，不设 apply 端点");
        assertTrue(cap.isRequiresWrite());
        assertTrue(cap.isRequiresProject());
        assertEquals(AiDomains.DRAFT, cap.getDomain());
        assertEquals("draft:demand_from_case", cap.getUsageIntent());
    }

    @Test
    void unknownCapabilityFailsLoudly() {
        assertThrows(IllegalArgumentException.class, () -> AiCapabilityRegistry.find("reqdoc.missing"));
    }

    /** 上下文卫生：注册表声明的每个页面上下文都至少被一个能力挂载，能力也不得挂未声明的上下文 */
    @Test
    void everyDeclaredContextIsUsedBySomeCapability() {
        Set<String> declared = new HashSet<String>(Arrays.asList(
                AiCapabilityRegistry.CTX_REQDOC_READER, AiCapabilityRegistry.CTX_REQDOC_EDITOR,
                AiCapabilityRegistry.CTX_REQDOC_NEW, AiCapabilityRegistry.CTX_DEMAND_DETAIL,
                AiCapabilityRegistry.CTX_DEMAND_FORM, AiCapabilityRegistry.CTX_DEMAND_LIST,
                AiCapabilityRegistry.CTX_DEFECT_LIST, AiCapabilityRegistry.CTX_TASK_DRAWER,
                AiCapabilityRegistry.CTX_TASK_LIST, AiCapabilityRegistry.CTX_VERSION_DRAWER,
                AiCapabilityRegistry.CTX_CASE_DRAWER, AiCapabilityRegistry.CTX_CASE_LIST,
                AiCapabilityRegistry.CTX_PLAN_DETAIL, AiCapabilityRegistry.CTX_PLAN_LIST,
                AiCapabilityRegistry.CTX_RELEASE_DETAIL,
                AiCapabilityRegistry.CTX_REPORT_WEEKLY, AiCapabilityRegistry.CTX_REPORT_INVESTMENT,
                AiCapabilityRegistry.CTX_REPORT_PORTFOLIO, AiCapabilityRegistry.CTX_GOVERNANCE,
                AiCapabilityRegistry.CTX_MESSAGES,
                AiCapabilityRegistry.CTX_GLOBAL));
        Set<String> used = new HashSet<String>();
        for (AiCapability c : AiCapabilityRegistry.all()) {
            used.addAll(c.getContexts());
        }
        for (String ctx : declared) {
            assertTrue(used.contains(ctx), "上下文没有能力挂载：" + ctx);
        }
        Set<String> undeclared = new HashSet<String>(used);
        undeclared.removeAll(declared);
        assertTrue(undeclared.isEmpty(), "能力挂载了未声明的上下文：" + undeclared);
    }

    /** 治理建议只在治理入口出现；global 只留给助手这类真正的全页能力 */
    @Test
    void governanceHasItsOwnContextAndGlobalStaysAssistantOnly() {
        AiCapability gov = AiCapabilityRegistry.find("governance.attribute");
        assertTrue(gov.getContexts().contains(AiCapabilityRegistry.CTX_GOVERNANCE));
        assertFalse(gov.getContexts().contains(AiCapabilityRegistry.CTX_GLOBAL),
                "治理建议不应再挂在 global 上");
        assertTrue(AiCapabilityRegistry.find("assistant.chat")
                .getContexts().contains(AiCapabilityRegistry.CTX_GLOBAL));
    }

    /** 需求池列表行也能发起拆解与需求文档：与详情页共用同一批能力 */
    @Test
    void demandListRowsShareDetailCapabilities() {
        AiCapability split = AiCapabilityRegistry.find("demand.split");
        assertTrue(split.getContexts().contains(AiCapabilityRegistry.CTX_DEMAND_LIST),
                "需求池行菜单应能发起拆解");
        assertTrue(split.getContexts().contains(AiCapabilityRegistry.CTX_DEMAND_DETAIL));
        assertTrue(AiCapabilityRegistry.find("demand.prd")
                .getContexts().contains(AiCapabilityRegistry.CTX_DEMAND_LIST));
    }

    /** 缺陷清单有自己的分诊入口：bug.triage 必须挂在 defect.list 上，缺陷详情不另设上下文 */
    @Test
    void defectListGetsItsOwnTriageEntry() {
        assertTrue(AiCapabilityRegistry.find("bug.triage")
                .getContexts().contains(AiCapabilityRegistry.CTX_DEFECT_LIST),
                "缺陷清单应能发起分诊");
        assertTrue(AiCapabilityRegistry.find("bug.triage")
                .getContexts().contains(AiCapabilityRegistry.CTX_TASK_LIST));
    }

    /** 用例清单工具条的两个 AI 按钮：生成用例与完整性检查都必须挂在 case.list 上 */
    @Test
    void caseListToolbarEntriesFollowRegistry() {
        assertTrue(AiCapabilityRegistry.find("reqdoc.testcases")
                .getContexts().contains(AiCapabilityRegistry.CTX_CASE_LIST),
                "用例清单的「AI 生成用例」按钮应有上下文挂载");
        assertTrue(AiCapabilityRegistry.find("case.audit")
                .getContexts().contains(AiCapabilityRegistry.CTX_CASE_LIST));
    }

    /** 计划列表批量条也能发起发布条件检查：与计划详情共用 plan.audit，逐条调用 */
    @Test
    void planListGetsItsOwnBulkAuditEntry() {
        AiCapability audit = AiCapabilityRegistry.find("plan.audit");
        assertTrue(audit.getContexts().contains(AiCapabilityRegistry.CTX_PLAN_LIST),
                "计划列表批量条应能发起 AI 检查");
        assertTrue(audit.getContexts().contains(AiCapabilityRegistry.CTX_PLAN_DETAIL),
                "单计划检查仍走计划详情");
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

    /** 全文格式化：阅读页与编辑页都出，只出预览不设 apply 端点，归成文域 */
    @Test
    void docFormatOffersReaderAndEditorAndComposes() {
        AiCapability fmt = AiCapabilityRegistry.find("reqdoc.format");
        assertNotNull(fmt);
        assertTrue(fmt.getContexts().contains("reqdoc.reader"), "阅读页应能发起全文格式化");
        assertTrue(fmt.getContexts().contains("reqdoc.editor"));
        assertEquals("/api/ai/reqdoc/{id}/format", fmt.getGenerateEndpoint());
        assertNull(fmt.getApplyEndpoint(), "确认后走原有文档保存，不设 apply 端点");
        assertTrue(fmt.isRequiresWrite(), "写回正文需要编辑权限");
        assertEquals(AiDomains.COMPOSE, fmt.getDomain());
        assertEquals("feature:reqdoc_format", fmt.getUsageIntent());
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

    /** 缺陷改派建议：只读建议挂在缺陷清单批量条上；写入走既有单条保存，不设 apply 端点 */
    @Test
    void defectAssignIsReadOnlySuggestOnDefectList() {
        AiCapability cap = AiCapabilityRegistry.find("defect.assign");
        assertTrue(cap.getContexts().contains(AiCapabilityRegistry.CTX_DEFECT_LIST),
                "缺陷清单批量条应能发起 AI 改派建议");
        assertEquals("/api/ai/defects/assign-suggest", cap.getGenerateEndpoint());
        assertNull(cap.getApplyEndpoint(), "改派写入走既有工作项保存，不设 apply 端点");
        assertFalse(cap.isRequiresWrite(), "只给候选与理由，不直接改负责人");
        assertEquals(AiDomains.ATTRIBUTION, cap.getDomain());
        assertEquals("feature:defect_assign", cap.getUsageIntent());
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
