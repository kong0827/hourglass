package com.hourglass.service;

import com.hourglass.dto.CompletionPageResponse;
import com.hourglass.dto.CompletionSummary;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.TaskCompletionRecord;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskCompletionRecordMapper;
import com.hourglass.mapper.TimeLogMapper;
import org.junit.jupiter.api.Test;

import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 完成快照的「关联文档」标题：跨项目引用时按文档所属项目可见性收口，口径与文档列表一致。 */
class TaskCompletionServiceDocVisibilityTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final TaskCompletionRecordMapper records = mock(TaskCompletionRecordMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final TaskPublicationService publications = mock(TaskPublicationService.class);
    private final TaskCompletionService service = new TaskCompletionService(records, mock(TimeLogMapper.class),
            reqs, docs, mock(WorkspaceMetaCache.class), access, publications);

    @Test
    void docTitleFromInvisibleProjectIsHidden() {
        stubPage();
        when(access.canViewDocProject(eq(WS), eq(USER), any())).thenReturn(false);

        CompletionPageResponse page = service.page(WS, USER, YearMonth.of(2026, 12), 0, 100);

        assertEquals(1, page.getItems().size());
        assertNull(page.getItems().get(0).getReqDocId());
        assertNull(page.getItems().get(0).getReqDocTitle());
    }

    @Test
    void docTitleFromVisibleProjectIsKept() {
        stubPage();
        when(access.canViewDocProject(eq(WS), eq(USER), any())).thenReturn(true);

        CompletionPageResponse page = service.page(WS, USER, YearMonth.of(2026, 12), 0, 100);

        assertEquals("D1", page.getItems().get(0).getReqDocId());
        assertEquals("跨项目文档", page.getItems().get(0).getReqDocTitle());
    }

    private void stubPage() {
        CompletionSummary summary = new CompletionSummary();
        summary.setTotal(1);
        when(records.summaryByRange(anyString(), any(), any(), any(), any())).thenReturn(summary);
        TaskCompletionRecord record = new TaskCompletionRecord();
        record.setTaskId("T1");
        record.setReqDocId("D1");
        record.setReqDocTitle("跨项目文档");
        List<TaskCompletionRecord> items = new ArrayList<TaskCompletionRecord>();
        items.add(record);
        when(records.selectPageByRange(anyString(), any(), any(), any(), any(), anyInt(), anyInt()))
                .thenReturn(items);
        when(publications.facts(anyString(), any())).thenReturn(new TaskPublicationService.PublicationFacts());

        RequirementDoc doc = new RequirementDoc();
        doc.setId("D1");
        doc.setWorkspaceId(WS);
        doc.setReqId("R2");
        when(docs.selectById("D1")).thenReturn(doc);
        Requirement project = new Requirement();
        project.setId("R2");
        project.setWorkspaceId(WS);
        when(reqs.selectById("R2")).thenReturn(project);
    }
}
