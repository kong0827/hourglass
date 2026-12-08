package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiPrdResponse;
import com.hourglass.dto.TaskCoverageRow;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Task;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestCaseTaskMapper;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 需求文档草稿：六段模板、事实拼装、缺口与段级锁。 */
class AiPrdServiceTest {

    private final DemandService demandService = mock(DemandService.class);
    private final TaskMapper taskMapper = mock(TaskMapper.class);
    private final TestCaseTaskMapper caseTaskMapper = mock(TestCaseTaskMapper.class);
    private final TestCaseMapper caseMapper = mock(TestCaseMapper.class);
    private final RequirementDocMapper docMapper = mock(RequirementDocMapper.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiPrdService service = new AiPrdService(demandService, taskMapper, caseTaskMapper,
            caseMapper, docMapper, configService, client);

    @Test
    void sixSectionsAssembledWithFacts() {
        Demand d = demand("对账单导出");
        d.setDescription("财务月结需要按项目导出对账单。");
        d.setAcceptText("可选择项目\n导出内容与筛选一致");
        when(demandService.getVisible("W1", "U1", "D1")).thenReturn(d);

        List<Task> tasks = new ArrayList<Task>();
        tasks.add(task("T1", "导出接口", "doing", "张三"));
        tasks.add(task("T2", "乱码修复", "test", "李四"));
        tasks.add(task("T3", "权限校验", "done", "王五"));
        tasks.add(task("T4", "性能压测", "backlog", "赵六"));
        when(taskMapper.selectByDemand("W1", "D1")).thenReturn(tasks);
        when(caseTaskMapper.selectCoverageByDemand("W1", "D1")).thenReturn(Arrays.asList(
                coverage("T1", 2), coverage("T2", 0), coverage("T3", 1), coverage("T4", 0)));
        when(caseMapper.countByDemandRef("W1", "D1")).thenReturn(5);
        when(docMapper.countLinksByDemand("W1", "D1")).thenReturn(1);
        reply("{\"background\":\"月结窗口人工筛选耗时。\",\"solution\":\"异步任务 + 文件流下载。\","
                + "\"risks\":\"大项目导出耗时未评估。\",\"gaps\":[\"超时阈值未定\"]}");

        AiPrdResponse res = service.propose("U1", "W1", "D1", null, null);

        assertEquals("对账单导出 · 需求文档", res.getTitle());
        assertEquals("markdown", res.getFormat());
        assertEquals(6, res.getSections().size());
        assertEquals("background", res.getSections().get(0).getKey());
        assertEquals("背景与目标", res.getSections().get(0).getTitle());
        assertEquals("追溯与缺口", res.getSections().get(5).getTitle());
        assertTrue(res.getContent().startsWith("## 1 背景与目标"));
        assertTrue(res.getContent().contains("## 6 追溯与缺口"));

        AiPrdResponse.Section scope = res.getSections().get(1);
        assertTrue(scope.getContent().contains("- 导出接口（进行中 · 张三）"));
        assertTrue(scope.getContent().contains("其余 1 个关联工作项见追溯"));
        assertTrue(scope.getContent().contains("无用例"));

        AiPrdResponse.Section acceptance = res.getSections().get(3);
        assertTrue(acceptance.getContent().contains("- 可选择项目"));
        assertTrue(acceptance.getContent().contains("用例覆盖：2 / 4 个工作项已关联用例（共 5 条）"));

        AiPrdResponse.Section trace = res.getSections().get(5);
        assertTrue(trace.getContent().contains("工作项 4 · 用例 5 · 文档 1"));
        assertTrue(trace.getContent().contains("2 个工作项没有用例证据"));
        assertTrue(trace.getContent().contains("超时阈值未定"));

        assertEquals(4, res.getFacts().getTaskCount());
        assertEquals(5, res.getFacts().getCaseCount());
        assertEquals(1, res.getFacts().getDocCount());
        assertEquals(2, res.getFacts().getTaskWithoutCase());
        assertEquals(6, res.getUsage().getTotalTokens());
        assertFalse(res.getSections().get(0).isMissing());
    }

    @Test
    void missingDataWritesPlaceholderAndGaps() {
        Demand d = demand("请假审批");
        when(demandService.getVisible("W1", "U1", "D2")).thenReturn(d);
        when(taskMapper.selectByDemand("W1", "D2")).thenReturn(new ArrayList<Task>());
        when(caseTaskMapper.selectCoverageByDemand("W1", "D2")).thenReturn(new ArrayList<TaskCoverageRow>());
        when(caseMapper.countByDemandRef("W1", "D2")).thenReturn(0);
        when(docMapper.countLinksByDemand("W1", "D2")).thenReturn(0);
        reply("{\"background\":\"\",\"solution\":\"\",\"risks\":\"\",\"gaps\":[]}");

        AiPrdResponse res = service.propose("U1", "W1", "D2", null, null);

        assertTrue(res.getSections().get(0).isMissing());
        assertEquals("待补充。", res.getSections().get(0).getContent());
        assertTrue(res.getSections().get(1).isMissing());
        assertTrue(res.getSections().get(2).isMissing());
        assertTrue(res.getSections().get(3).isMissing());
        assertTrue(res.getSections().get(4).isMissing());
        assertFalse(res.getSections().get(5).isMissing());
        assertTrue(res.getGaps().contains("范围：需求还没有拆出工作项，范围待人工补充"));
        assertTrue(res.getGaps().contains("验收标准：需求没有验收标准和关联用例，需人工补充"));
        assertTrue(res.getSections().get(5).getContent().contains("暂无缺口") == false);
        assertTrue(res.getSections().get(5).getContent().contains("范围：需求还没有拆出工作项"));
    }

    @Test
    void lockedSectionIsVerbatimAndMarked() {
        Demand d = demand("对账单导出");
        when(demandService.getVisible("W1", "U1", "D1")).thenReturn(d);
        when(taskMapper.selectByDemand("W1", "D1")).thenReturn(new ArrayList<Task>());
        when(caseTaskMapper.selectCoverageByDemand("W1", "D1")).thenReturn(new ArrayList<TaskCoverageRow>());
        when(caseMapper.countByDemandRef("W1", "D1")).thenReturn(0);
        when(docMapper.countLinksByDemand("W1", "D1")).thenReturn(0);
        reply("{\"background\":\"模型写的背景\",\"solution\":\"做法\",\"risks\":\"\",\"gaps\":[]}");
        Map<String, String> locked = new LinkedHashMap<String, String>();
        locked.put("background", "人工改过的背景，不能被覆盖。");

        AiPrdResponse res = service.propose("U1", "W1", "D1", locked, null);

        AiPrdResponse.Section bg = res.getSections().get(0);
        assertTrue(bg.isLocked());
        assertEquals("人工改过的背景，不能被覆盖。", bg.getContent());
        assertFalse(bg.isMissing());
        assertTrue(res.getContent().contains("人工改过的背景，不能被覆盖。"));
        assertFalse(res.getContent().contains("模型写的背景"));
    }

    @Test
    void allLockedSkipsModel() {
        when(demandService.getVisible("W1", "U1", "D1")).thenReturn(demand("对账单导出"));
        when(taskMapper.selectByDemand("W1", "D1")).thenReturn(new ArrayList<Task>());
        when(caseTaskMapper.selectCoverageByDemand("W1", "D1")).thenReturn(new ArrayList<TaskCoverageRow>());
        when(caseMapper.countByDemandRef("W1", "D1")).thenReturn(0);
        when(docMapper.countLinksByDemand("W1", "D1")).thenReturn(0);
        Map<String, String> locked = new LinkedHashMap<String, String>();
        for (String k : AiPrdService.KEYS) locked.put(k, "锁定-" + k);

        AiPrdResponse res = service.propose("U1", "W1", "D1", locked, null);

        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
        assertNull(res.getUsage());
        for (AiPrdResponse.Section s : res.getSections()) {
            assertTrue(s.isLocked());
            assertEquals("锁定-" + s.getKey(), s.getContent());
        }
    }

    @Test
    void invalidJsonIsRejected() {
        when(demandService.getVisible("W1", "U1", "D1")).thenReturn(demand("对账单导出"));
        when(taskMapper.selectByDemand("W1", "D1")).thenReturn(new ArrayList<Task>());
        when(caseTaskMapper.selectCoverageByDemand("W1", "D1")).thenReturn(new ArrayList<TaskCoverageRow>());
        when(caseMapper.countByDemandRef("W1", "D1")).thenReturn(0);
        when(docMapper.countLinksByDemand("W1", "D1")).thenReturn(0);
        reply("这不是 JSON");

        AppException e = assertThrows(AppException.class, () -> service.propose("U1", "W1", "D1", null, null));
        assertEquals(502, e.getCode());
    }

    private Demand demand(String title) {
        Demand d = new Demand();
        d.setId("D1");
        d.setWorkspaceId("W1");
        d.setTitle(title);
        d.setDemandNo(132);
        return d;
    }

    private Task task(String id, String title, String column, String owner) {
        Task t = new Task();
        t.setId(id);
        t.setTitle(title);
        t.setBoardColumn(column);
        t.setOwner(owner);
        return t;
    }

    private TaskCoverageRow coverage(String taskId, int total) {
        TaskCoverageRow r = new TaskCoverageRow();
        r.setTaskId(taskId);
        r.setCaseTotal(total);
        return r;
    }

    private void reply(String content) {
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "test-model";
        r.promptTokens = 4;
        r.completionTokens = 2;
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean())).thenReturn(r);
    }
}
