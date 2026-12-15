package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Collections;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 自然语言自动化规则：意图识别、参数校验与启用前必须试运行（不依赖数据库） */
class AiAutomationRuleServiceTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final AiAutomationRuleService service = new AiAutomationRuleService(jdbc, new ObjectMapper(),
            mock(WorkspaceService.class), mock(ProjectAccessService.class), mock(AutomationSettingsService.class),
            mock(NotificationEventService.class), mock(UserNotificationPreferenceService.class));

    @Test
    void parseRecognizesFiveTemplatesAndExtractsNumbers() {
        Map<String, Object> overdue = service.parse("当工作项逾期超过 5 天还没完成时，提醒负责人");
        assertEquals(AiAutomationRuleService.T_OVERDUE, overdue.get("templateKey"));
        assertEquals(5, ((Map<?, ?>) overdue.get("params")).get("days"));
        assertEquals("逾期升级提醒（5 天）", overdue.get("suggestedName"));

        Map<String, Object> review = service.parse("需求待评审超过 2 天还没处理时，提醒评审人");
        assertEquals(AiAutomationRuleService.T_REVIEW_STALE, review.get("templateKey"));
        assertEquals(2, ((Map<?, ?>) review.get("params")).get("days"));

        Map<String, Object> blocked = service.parse("工作项被阻塞超过 3 天时通知负责人");
        assertEquals(AiAutomationRuleService.T_BLOCKED, blocked.get("templateKey"));
        assertEquals(3, ((Map<?, ?>) blocked.get("params")).get("days"));

        Map<String, Object> defect = service.parse("近 7 天新增缺陷超过 5 个且比前 7 天增长 80% 时，提醒项目负责人");
        assertEquals(AiAutomationRuleService.T_DEFECT_DENSITY, defect.get("templateKey"));
        assertEquals(5, ((Map<?, ?>) defect.get("params")).get("minCount"));
        assertEquals(80, ((Map<?, ?>) defect.get("params")).get("growthPct"));

        Map<String, Object> version = service.parse("版本 10 天内到期且还有高优工作项时，提醒项目负责人");
        assertEquals(AiAutomationRuleService.T_VERSION_RISK, version.get("templateKey"));
        assertEquals(10, ((Map<?, ?>) version.get("params")).get("days"));
    }

    @Test
    void parseFallsBackToDefaultsAndClampsOutOfRangeNumbers() {
        Map<String, Object> plain = service.parse("工作项逾期了就提醒负责人");
        assertEquals(3, ((Map<?, ?>) plain.get("params")).get("days"));
        Map<String, Object> huge = service.parse("工作项逾期超过 999 天时提醒");
        assertEquals(60, ((Map<?, ?>) huge.get("params")).get("days"));
    }

    @Test
    void parseRejectsEmptyOrUnknownIntent() {
        assertEquals(400, assertThrows(AppException.class, () -> service.parse("  ")).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.parse("帮我写一段周报")).getCode());
    }

    @Test
    void createValidatesTemplateAndParamsBeforeWriting() {
        assertEquals(400, assertThrows(AppException.class,
                () -> service.create("U1", "W1", Collections.singletonMap("templateKey", "nope"))).getCode());
        Map<String, Object> params = Collections.<String, Object>singletonMap("days", 0);
        Map<String, Object> body = new java.util.LinkedHashMap<String, Object>();
        body.put("templateKey", AiAutomationRuleService.T_OVERDUE);
        body.put("params", params);
        assertEquals(400, assertThrows(AppException.class, () -> service.create("U1", "W1", body)).getCode());
    }

    @Test
    void enableRequiresDryRunRecorded() {
        java.util.Map<String, Object> row = new java.util.HashMap<String, Object>();
        row.put("id", "R1");
        row.put("template_key", AiAutomationRuleService.T_OVERDUE);
        row.put("name", "逾期提醒");
        row.put("params_json", "{\"days\":3}");
        row.put("enabled", 0);
        row.put("last_dry_run_at", null);
        when(jdbc.queryForList(anyString(), (Object) any(), (Object) any()))
                .thenReturn(java.util.Collections.singletonList(row));
        AppException error = assertThrows(AppException.class,
                () -> service.enable("U1", "W1", "R1"));
        assertEquals(400, error.getCode());
    }

    @Test
    void runRefusesRuleNotEnabled() {
        java.util.Map<String, Object> row = new java.util.HashMap<String, Object>();
        row.put("id", "R1");
        row.put("template_key", AiAutomationRuleService.T_OVERDUE);
        row.put("name", "逾期提醒");
        row.put("params_json", "{\"days\":3}");
        row.put("enabled", 0);
        when(jdbc.queryForList(anyString(), (Object) any(), (Object) any()))
                .thenReturn(java.util.Collections.singletonList(row));
        assertEquals(400, assertThrows(AppException.class, () -> service.run("U1", "W1", "R1")).getCode());
    }
}
