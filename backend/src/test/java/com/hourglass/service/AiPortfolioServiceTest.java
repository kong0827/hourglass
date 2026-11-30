package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiPortfolioSummaryRequest;
import com.hourglass.dto.AiPortfolioSummaryResponse;
import com.hourglass.dto.ProjectRiskView;
import com.hourglass.dto.RoadmapEntry;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 组合 AI 分析：数字服务端算好、超载按人去重、没数据不调模型、只回纯 Markdown。
 */
class AiPortfolioServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final ManagerService managerService = mock(ManagerService.class);
    private final ProjectRiskService riskService = mock(ProjectRiskService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);
    private final AiPortfolioService service = new AiPortfolioService(
            managerService, riskService, configService, client);

    @Test
    void emptyPortfolioDoesNotCallModel() {
        prime(emptyData(), roadmap(new ArrayList<RoadmapEntry>()), risks(new ArrayList<ProjectRiskView>()));
        AppException error = assertThrows(AppException.class,
                () -> service.summarize(USER, WS, null));
        assertEquals(400, error.getCode());
        verifyNoInteractions(client);
    }

    @Test
    void happyPathCleansReportAndReportsSourceCounts() {
        prime(data(), roadmap(entries()), risks(riskItems()));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(false)))
                .thenReturn(reply("```markdown\n好的，以下是组合分析：\n## 结论\n组合整体可控。\n"
                        + "## 主要风险\n- v1 已过期\n## 建议动作\n- 确认 v1 发布\n```"));

        AiPortfolioSummaryResponse res = service.summarize(USER, WS, null);

        /* 缺省 8 周原样传给路线图，数字仍由 ManagerService 计算 */
        verify(managerService).roadmap(eq(WS), eq(USER), eq(8));
        assertTrue(res.getReport().startsWith("## 结论"), "围栏与客套开场都要被清洗掉");
        assertFalse(res.getReport().contains("```"));
        assertFalse(res.getReport().contains("好的"));
        assertEquals("2026-11-30", res.getToday());

        assertEquals("deepseek-chat", res.getUsage().getModel());
        assertEquals(150, res.getUsage().getTotalTokens());

        AiPortfolioSummaryResponse.Source src = res.getSource();
        assertEquals(2, src.getProjects());
        assertEquals(1, src.getActiveProjects());
        assertEquals(4, src.getUndone());
        assertEquals(2, src.getOverdue());
        assertEquals(3, src.getNodes());
        assertEquals(1, src.getOverdueNodes());
        assertEquals(1, src.getDueSoonNodes());
        assertEquals(1, src.getOverloaded());
        assertEquals(1, src.getBlocked());
        assertEquals(1, src.getRisks());
        assertFalse(src.isTruncated());
        assertTrue(src.getChars() > 0);
    }

    @Test
    void requestWeeksIsClampedToTwelve() {
        prime(data(), roadmap(entries()), risks(riskItems()));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(false)))
                .thenReturn(reply("## 结论\n略"));
        AiPortfolioSummaryRequest req = new AiPortfolioSummaryRequest();
        req.setWeeks(20);

        service.summarize(USER, WS, req);

        verify(managerService).roadmap(eq(WS), eq(USER), eq(12));
    }

    @Test
    void factsCarryServerNumbersAndDedupeOverloadByPerson() {
        prime(data(), roadmap(entries()), risks(riskItems()));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(false)))
                .thenReturn(reply("## 结论\n略"));

        service.summarize(USER, WS, null);

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), eq(false));
        String facts = prompt.getValue();
        assertTrue(facts.contains("统计窗口：2026-11-24 — 2026-11-30（近 7 天）"));
        assertTrue(facts.contains("项目：2 个（进行中 1）"));
        assertTrue(facts.contains("未关闭风险：1 条"));
        assertTrue(facts.contains("超载成员：1 人（按人去重）"));
        /* 同一人在两个项目超载只出现一次，项目与剩余工时合并 */
        assertTrue(facts.contains("Alice：项目甲 130%、项目乙 120%；剩余 6 小时"));
        assertTrue(facts.contains("版本「v1」 — 项目甲，目标日 2026-11-20，已逾期 10 天"));
        assertTrue(facts.contains("里程碑「联调完成」 — 项目甲，目标日 2026-12-02"));
        assertTrue(facts.contains("登录页改版 — 项目甲，截止 2026-11-01，逾期 29 天，负责人 Alice"));
        assertTrue(facts.contains("复盘 2026-11-25（已过期）"));
    }

    @Test
    void emptyModelReplyThrows502() {
        prime(data(), roadmap(entries()), risks(riskItems()));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(false)))
                .thenReturn(reply("   "));
        AppException error = assertThrows(AppException.class,
                () -> service.summarize(USER, WS, null));
        assertEquals(502, error.getCode());
    }

    // ==================== 夹具 ====================

    private void prime(Map<String, Object> data, Map<String, Object> roadmap, Map<String, Object> risks) {
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(managerService.portfolio(WS, USER)).thenReturn(data);
        when(managerService.roadmap(eq(WS), eq(USER), anyInt())).thenReturn(roadmap);
        when(riskService.list(eq(WS), eq(USER), isNull(), eq("active"), isNull())).thenReturn(risks);
    }

    private static Map<String, Object> data() {
        Map<String, Object> kpis = new LinkedHashMap<String, Object>();
        kpis.put("activeProjects", 1);
        kpis.put("overdueTasks", 2);
        kpis.put("blockedTasks", 1);
        kpis.put("undoneTasks", 4);
        kpis.put("weekFrom", "2026-11-24");
        kpis.put("weekTo", "2026-11-30");
        kpis.put("weekCompleted", 3);
        kpis.put("weekCompletedPrev", 1);
        kpis.put("weekWorkMinutes", 480);
        kpis.put("weekWorkMinutesPrev", 240);

        Map<String, Object> project = new LinkedHashMap<String, Object>();
        project.put("reqId", "R1");
        project.put("name", "项目甲");
        project.put("status", "active");
        project.put("total", 10);
        project.put("done", 6);
        project.put("progressPct", 60);
        project.put("overdue", 2);
        project.put("blocked", 1);
        project.put("overloadedMembers", 1);
        project.put("weekCompleted", 3);
        project.put("weekWorkMinutes", 480);
        project.put("stagnantDays", 0);
        project.put("memberLoad", new ArrayList<Map<String, Object>>(Arrays.asList(
                load("u:1", "Alice", 130, 240, 3, true),
                load("u:2", "Bob", 80, 60, 1, false))));

        Map<String, Object> project2 = new LinkedHashMap<String, Object>();
        project2.put("reqId", "R2");
        project2.put("name", "项目乙");
        project2.put("status", "active");
        project2.put("total", 4);
        project2.put("done", 1);
        project2.put("progressPct", 25);
        project2.put("overdue", 0);
        project2.put("blocked", 0);
        project2.put("overloadedMembers", 1);
        project2.put("weekCompleted", 0);
        project2.put("weekWorkMinutes", 60);
        project2.put("stagnantDays", 3);
        project2.put("memberLoad", new ArrayList<Map<String, Object>>(Arrays.asList(
                load("u:1", "Alice", 120, 120, 2, true))));

        Map<String, Object> t1 = task("T1", "登录页改版", "R1", "项目甲", "doing", false, "2026-11-01", "Alice");
        Map<String, Object> t2 = task("T2", "接口联调", "R1", "项目甲", "doing", true, "2026-11-10", "Bob");
        Map<String, Object> t3 = task("T3", "文档补全", "R1", "项目甲", "doing", false, "2026-12-20", "Bob");
        Map<String, Object> t4 = task("T4", "已完成的旧任务", "R1", "项目甲", "done", false, "2026-11-01", "Alice");

        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("today", "2026-11-30");
        data.put("kpis", kpis);
        data.put("projects", new ArrayList<Map<String, Object>>(Arrays.asList(project, project2)));
        data.put("tasks", new ArrayList<Map<String, Object>>(Arrays.asList(t1, t2, t3, t4)));
        return data;
    }

    private static Map<String, Object> emptyData() {
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("today", "2026-11-30");
        data.put("kpis", new LinkedHashMap<String, Object>());
        data.put("projects", new ArrayList<Map<String, Object>>());
        data.put("tasks", new ArrayList<Map<String, Object>>());
        return data;
    }

    private static Map<String, Object> roadmap(List<RoadmapEntry> entries) {
        Map<String, Object> map = new LinkedHashMap<String, Object>();
        map.put("today", LocalDate.parse("2026-11-30"));
        map.put("entries", entries);
        return map;
    }

    private static List<RoadmapEntry> entries() {
        RoadmapEntry version = new RoadmapEntry();
        version.setType("version");
        version.setId("V1");
        version.setReqId("R1");
        version.setProjectName("项目甲");
        version.setTitle("v1");
        version.setTargetDate(LocalDate.parse("2026-11-20"));
        version.setProgressPct(60);
        version.setKeyMilestone(Boolean.FALSE);

        RoadmapEntry soon = new RoadmapEntry();
        soon.setType("milestone");
        soon.setId("M1");
        soon.setReqId("R1");
        soon.setProjectName("项目甲");
        soon.setTitle("联调完成");
        soon.setTargetDate(LocalDate.parse("2026-12-02"));
        soon.setKeyMilestone(Boolean.TRUE);

        RoadmapEntry later = new RoadmapEntry();
        later.setType("version");
        later.setId("V2");
        later.setReqId("R1");
        later.setProjectName("项目甲");
        later.setTitle("v2");
        later.setTargetDate(LocalDate.parse("2027-01-15"));
        later.setProgressPct(0);

        return new ArrayList<RoadmapEntry>(Arrays.asList(version, soon, later));
    }

    private static Map<String, Object> risks(List<ProjectRiskView> items) {
        Map<String, Object> map = new LinkedHashMap<String, Object>();
        map.put("items", items);
        return map;
    }

    private static List<ProjectRiskView> riskItems() {
        ProjectRiskView risk = new ProjectRiskView();
        risk.setId("K1");
        risk.setReqId("R1");
        risk.setProjectName("项目甲");
        risk.setTitle("发布窗口冲突");
        risk.setProbability("high");
        risk.setImpact("medium");
        risk.setOwnerName("Alice");
        risk.setReviewDate(LocalDate.parse("2026-11-25"));
        risk.setReviewOverdue(true);
        risk.setStatus("monitoring");
        return new ArrayList<ProjectRiskView>(Arrays.asList(risk));
    }

    private static Map<String, Object> load(String key, String name, int pct, int remaining,
                                            int taskCount, boolean overloaded) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("key", key);
        m.put("name", name);
        m.put("loadPct", pct);
        m.put("remainingMinutes", remaining);
        m.put("taskCount", taskCount);
        m.put("overloaded", overloaded);
        return m;
    }

    private static Map<String, Object> task(String id, String title, String reqId, String reqName,
                                            String column, boolean blocked, String dueDate, String owner) {
        Map<String, Object> t = new LinkedHashMap<String, Object>();
        t.put("id", id);
        t.put("title", title);
        t.put("reqId", reqId);
        t.put("reqName", reqName);
        t.put("boardColumn", column);
        t.put("blocked", blocked);
        t.put("dueDate", dueDate);
        t.put("owner", owner);
        return t;
    }

    private static AiConfig config() {
        AiConfig c = new AiConfig();
        c.setProvider("deepseek");
        c.setBaseUrl("https://api.deepseek.com/v1");
        c.setModel("deepseek-chat");
        c.setApiKey("sk-test");
        return c;
    }

    private static AiClient.Reply reply(String content) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "deepseek-chat";
        r.promptTokens = 100;
        r.completionTokens = 50;
        r.jsonModeUsed = false;
        return r;
    }
}