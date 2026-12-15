package com.hourglass.service;

import com.hourglass.dto.AiToolSpec;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 工具注册表结构回归：保证存量动作/查询都在册，且计划白名单与 auto 集合由注册表派生不漂移。
 * 新增模块时这套断言会自动覆盖到新 id。
 */
class AiToolRegistryTest {

    private static final List<String> WRITES = Arrays.asList(
            "create_task", "create_demand", "demand_action", "move_task", "update_task", "update_demand",
            "add_subtask", "add_dependency", "add_comment", "log_time", "create_version");

    /* 测试计划（B1）为确认制写动作：不进多步计划白名单、不参与 auto 授权 */
    private static final List<String> GUARDED_WRITES = Arrays.asList(
            "create_test_plan", "set_test_plan_status", "add_test_plan_cases", "assign_test_plan_cases",
            "remove_test_plan_cases", "copy_test_plan",
            "update_doc", "update_case", "update_version", "version_action", "set_branch_status",
            "create_demand_tasks");

    private static final List<String> READS = Arrays.asList(
            "my_work", "project_health", "version_progress", "demand_trace", "release_readiness",
            "team_load", "demand_gaps", "change_log",
            "test_plan_progress", "test_coverage", "branch_progress", "risk_register", "review_week",
            "access_explain", "project_digest", "bug_triage", "doc_search", "demand_assign_suggest");

    @Test
    void writeToolsAreRegistered() {
        for (String id : WRITES) {
            AiToolSpec s = AiToolRegistry.find(id);
            assertEquals(AiToolSpec.Kind.WRITE, s.getKind(), id);
            assertTrue(s.isSupportsPlan(), id + " 应支持多步计划");
        }
    }

    @Test
    void readToolsAreRegistered() {
        for (String id : READS) {
            AiToolSpec s = AiToolRegistry.find(id);
            assertEquals(AiToolSpec.Kind.READ, s.getKind(), id);
            assertFalse(s.isSupportsPlan(), id + " 只读查询不进多步计划");
        }
    }

    @Test
    void planActionsCoverAllWritesPlusQuery() {
        List<String> plan = AiToolRegistry.planActions();
        assertTrue(plan.contains("query"), "计划白名单必须包含只读 query");
        for (String id : WRITES) {
            assertTrue(plan.contains(id), "计划白名单缺写动作：" + id);
        }
    }

    @Test
    void autoActionsAreExactlyTheWrites() {
        Set<String> writes = new HashSet<String>(WRITES);
        assertEquals(writes, AiToolRegistry.autoActions());
    }

    @Test
    void promptSectionsDescribeRegisteredTools() {
        String writeSection = AiToolRegistry.promptWriteSection();
        String readSection = AiToolRegistry.promptReadSection();
        assertFalse(writeSection.isEmpty());
        assertFalse(readSection.isEmpty());
        for (String id : WRITES) {
            assertTrue(writeSection.contains(id), "写段缺动作：" + id);
        }
        for (String id : READS) {
            assertTrue(readSection.contains(id), "读段缺查询：" + id);
        }
        /* 迁移提示词时最容易漏掉的几句关键约束 */
        assertTrue(writeSection.contains("不要猜 ID"));
        assertTrue(writeSection.contains("不要编造 demandId"));
        assertTrue(writeSection.contains("targetColumn 用列名"));
    }

    @Test
    void guardedWriteToolsAreRegisteredButExcludedFromPlanAndAuto() {
        List<String> plan = AiToolRegistry.planActions();
        Set<String> auto = AiToolRegistry.autoActions();
        String writeSection = AiToolRegistry.promptWriteSection();
        for (String id : GUARDED_WRITES) {
            AiToolSpec s = AiToolRegistry.find(id);
            assertEquals(AiToolSpec.Kind.WRITE, s.getKind(), id);
            assertEquals(AiToolSpec.ConfirmPolicy.CONFIRM_ONLY, s.getConfirm(), id + " 必须逐次确认");
            assertFalse(s.isSupportsPlan(), id + " 不进多步计划");
            assertFalse(plan.contains(id), "计划白名单不应包含：" + id);
            assertFalse(auto.contains(id), "auto 授权不应包含：" + id);
            assertTrue(writeSection.contains(id), "写段缺动作：" + id);
        }
    }

    @Test
    void writeIntentPatternCoversAllWrites() {
        String pattern = AiToolRegistry.writeIntentPattern();
        for (String id : WRITES) {
            assertTrue(("|" + pattern + "|").contains("|" + id + "|"), "intent 枚举缺：" + id);
        }
        for (String id : GUARDED_WRITES) {
            assertTrue(("|" + pattern + "|").contains("|" + id + "|"), "intent 枚举缺：" + id);
        }
    }

    @Test
    void batchUpdateIsPlannableButNeverAuto() {
        AiToolSpec s = AiToolRegistry.find("batch_update_tasks");
        assertEquals(AiToolSpec.Kind.WRITE, s.getKind());
        assertEquals(AiToolSpec.ConfirmPolicy.CONFIRM_ONLY, s.getConfirm(), "批量调整必须逐次确认");
        assertTrue(s.isSupportsPlan(), "批量调整要能出现在多步计划里");
        assertTrue(AiToolRegistry.planActions().contains("batch_update_tasks"));
        assertFalse(AiToolRegistry.autoActions().contains("batch_update_tasks"), "不允许转为后台自动执行");
        assertTrue(AiToolRegistry.promptWriteSection().contains("batch_update_tasks"));
        assertTrue(AiToolRegistry.writeIntentPattern().contains("batch_update_tasks"));
    }

    @Test
    void versionScopedReadToolsExposeOptionalVersionArg() {
        for (String id : Arrays.asList("demand_gaps", "test_plan_progress", "test_coverage")) {
            AiToolSpec s = AiToolRegistry.find(id);
            AiToolSpec.Param version = null;
            for (AiToolSpec.Param p : s.getParams()) {
                if ("version".equals(p.getName())) {
                    version = p;
                }
            }
            assertFalse(version == null, id + " 应暴露 version 参数");
            assertFalse(version.isRequired(), id + " 的 version 必须可选，项目口径仍可单独使用");
        }
        assertTrue(AiToolRegistry.promptReadSection().contains("demand_gaps"));
        assertTrue(AiToolRegistry.promptReadSection().contains("test_coverage"));
    }

    @Test
    void idsAreUniqueAndNonBlank() {
        Set<String> seen = new HashSet<String>();
        for (AiToolSpec s : AiToolRegistry.all()) {
            assertFalse(s.getId() == null || s.getId().trim().isEmpty(), "存在空 id");
            assertTrue(seen.add(s.getId()), "id 重复：" + s.getId());
        }
    }
}
