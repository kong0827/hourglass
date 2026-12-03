package com.hourglass.service;

import com.hourglass.dto.AiDocStalenessResponse;
import com.hourglass.dto.StaleDemandRow;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TaskMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 陈旧检测：只比时间戳，需求与工作项的新增 / 修改 / 删除分别计数。 */
class DocStalenessServiceTest {

    private static final LocalDateTime BASE = LocalDateTime.of(2026, 12, 1, 10, 0);

    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final RequirementDocMapper docMapper = mock(RequirementDocMapper.class);
    private final TaskMapper taskMapper = mock(TaskMapper.class);

    private final DocStalenessService service =
            new DocStalenessService(docService, docMapper, taskMapper);

    @Test
    void countsChangesAfterDocumentUpdate() {
        RequirementDoc doc = doc();
        when(docMapper.selectDemandsForStaleness("W1", "D1")).thenReturn(Arrays.asList(
                demand("MD1", "对账中心", null, BASE.plusMinutes(5), "20"),
                demand("MD2", "报表", BASE.minusDays(1), BASE.plusHours(1), "21"),
                demand("MD3", "旧需求", BASE.minusHours(1), null, "22")));
        when(taskMapper.selectByReqDocForStaleness("W1", "D1")).thenReturn(Arrays.asList(
                task("T1", "新增项", BASE.plusMinutes(30), null, null),
                task("T2", "修改项", null, BASE.plusMinutes(40), null),
                task("T3", "删掉的", null, BASE.plusHours(2), BASE.plusMinutes(50)),
                task("T4", "更早删除", null, null, BASE.minusHours(3)),
                task("T5", "更早修改", null, BASE.minusMinutes(10), null)));

        AiDocStalenessResponse res = service.evaluate("W1", doc);

        assertTrue(res.isStale());
        assertEquals(2, res.getCounts().getDemands());
        assertEquals(1, res.getCounts().getTasksAdded());
        assertEquals(1, res.getCounts().getTasksUpdated());
        assertEquals(1, res.getCounts().getTasksRemoved());
        assertEquals(5, res.getItems().size());
        assertNotNull(res.getSignature());
        assertEquals(32, res.getSignature().length());
        assertTrue(res.getSummary().contains("需求变更 2 项"));
        assertTrue(res.getSummary().contains("工作项删除 1 项"));
        /* 按时间倒序：需求修改（11:00）最前 */
        assertEquals("MD2", res.getItems().get(0).getId());
        assertEquals("demand_updated", res.getItems().get(0).getKind());
        assertEquals("2026-12-01 10:50", res.getItems().get(1).getAt());
        assertEquals("task_removed", res.getItems().get(1).getKind());
    }

    @Test
    void deletedTaskOnlyCountsAsRemoved() {
        RequirementDoc doc = doc();
        when(docMapper.selectDemandsForStaleness("W1", "D1")).thenReturn(Collections.emptyList());
        when(taskMapper.selectByReqDocForStaleness("W1", "D1")).thenReturn(Collections.singletonList(
                task("T9", "先改后删", null, BASE.plusMinutes(20), BASE.plusMinutes(10))));

        AiDocStalenessResponse res = service.evaluate("W1", doc);

        assertEquals(1, res.getCounts().getTasksRemoved());
        assertEquals(0, res.getCounts().getTasksUpdated());
        assertEquals("task_removed", res.getItems().get(0).getKind());
    }

    @Test
    void noChangesIsNotStale() {
        RequirementDoc doc = doc();
        when(docMapper.selectDemandsForStaleness("W1", "D1")).thenReturn(Collections.singletonList(
                demand("MD1", "老需求", BASE.minusDays(2), BASE.minusDays(2), "20")));
        when(taskMapper.selectByReqDocForStaleness("W1", "D1")).thenReturn(Collections.singletonList(
                task("T1", "老工作项", BASE.minusHours(2), BASE.minusHours(2), null)));

        AiDocStalenessResponse res = service.evaluate("W1", doc);

        assertFalse(res.isStale());
        assertNull(res.getSignature());
        assertTrue(res.getItems().isEmpty());
        assertEquals("2026-12-01 10:00:00", res.getBaseUpdatedAt());
    }

    private static RequirementDoc doc() {
        RequirementDoc d = new RequirementDoc();
        d.setId("D1");
        d.setUpdatedAt(BASE);
        return d;
    }

    private static StaleDemandRow demand(String id, String title, LocalDateTime linkedAt,
                                         LocalDateTime updatedAt, String status) {
        StaleDemandRow row = new StaleDemandRow();
        row.setId(id);
        row.setTitle(title);
        row.setLinkedAt(linkedAt);
        row.setUpdatedAt(updatedAt);
        row.setStatus(status);
        return row;
    }

    private static Task task(String id, String title, LocalDateTime createdAt,
                             LocalDateTime updatedAt, LocalDateTime deletedAt) {
        Task t = new Task();
        t.setId(id);
        t.setTitle(title);
        t.setBoardColumn("doing");
        t.setCreatedAt(createdAt);
        t.setUpdatedAt(updatedAt);
        t.setDeletedAt(deletedAt);
        return t;
    }
}
